package expo.modules.baryovpnnative

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.VpnService
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.net.Inet4Address
import java.util.zip.ZipFile
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Queues
import androidx.core.content.ContextCompat
import libXray.LibXray
import org.json.JSONArray
import org.json.JSONObject
import java.net.NetworkInterface
import java.util.Collections
import java.util.Locale
import java.util.UUID

private const val STANDALONE_PING_DISCONNECT_TIMEOUT_MS = 3_000L

/**
 * The JS status can become disconnected one render before the native stop
 * transaction finishes. A standalone Xray test must wait for that transaction,
 * but must never race a still-running VPN service.
 */
private fun awaitStandalonePingReady(): Boolean {
  val state = VpnRuntime.snapshot()["state"]?.toString()
  if (state == "disconnected") return true
  if (state != "disconnecting") return false
  val deadline = System.currentTimeMillis() + STANDALONE_PING_DISCONNECT_TIMEOUT_MS
  while (System.currentTimeMillis() < deadline) {
    if (VpnRuntime.snapshot()["state"]?.toString() == "disconnected") return true
    Thread.sleep(50L)
  }
  return VpnRuntime.snapshot()["state"]?.toString() == "disconnected"
}

class BaryoVpnNativeModule : Module() {
  private var permissionPromise: Promise? = null
  private var observedConnectivityManager: ConnectivityManager? = null
  private var observedNetworkCallback: ConnectivityManager.NetworkCallback? = null
  private val networkEventHandler = Handler(Looper.getMainLooper())
  private var networkEventRunnable: Runnable? = null
  private var lastNetworkSnapshotJson: String? = null

  override fun definition() = ModuleDefinition {
    Name("BaryoVpnNative")
    Events(NETWORK_STATE_CHANGED_EVENT)
    OnStartObserving(NETWORK_STATE_CHANGED_EVENT) { startNetworkStateMonitoring() }
    OnStopObserving(NETWORK_STATE_CHANGED_EVENT) { stopNetworkStateMonitoring() }

    AsyncFunction("requestPermissionAsync") { promise: Promise ->
      val context = appContext.reactContext
      val activity = appContext.activityProvider?.currentActivity
      if (context == null || activity == null) {
        promise.reject("E_ACTIVITY_UNAVAILABLE", "Baryo VPN needs an active Android screen to request VPN permission", null)
        return@AsyncFunction
      }
      val permissionIntent = VpnService.prepare(context)
      if (permissionIntent == null) {
        promise.resolve(mapOf("granted" to true))
      } else {
        if (permissionPromise != null) {
          promise.reject("E_PERMISSION_REQUEST_PENDING", "A VPN permission request is already in progress", null)
          return@AsyncFunction
        }
        permissionPromise = promise
        activity.startActivityForResult(permissionIntent, VPN_PERMISSION_REQUEST)
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getActiveNetworkTypeAsync") {
      val context = requireNotNull(appContext.reactContext) { "Android application context is unavailable" }
      val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val network = manager.activeNetwork ?: return@AsyncFunction "none"
      val capabilities = manager.getNetworkCapabilities(network) ?: return@AsyncFunction "none"
      when {
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile"
        else -> "other"
      }
    }

    AsyncFunction("getNetworkStateAsync") {
      val context = requireNotNull(appContext.reactContext) { "Android application context is unavailable" }
      val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      networkStateSnapshot(manager)
    }

    AsyncFunction("getLocalNetworkAddressAsync") {
      localWifiOrHotspotAddress()
    }

    AsyncFunction("openTetheringSettingsAsync") {
      val context = requireNotNull(appContext.reactContext) { "Android application context is unavailable" }
      val intent = Intent(Settings.ACTION_WIRELESS_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      context.startActivity(intent)
    }

    AsyncFunction("getIncomingConfigAsync") {
      val context = requireNotNull(appContext.reactContext) { "Android application context is unavailable" }
      val prefs = context.getSharedPreferences("baryo_external_intent", Context.MODE_PRIVATE)
      val rawUri = prefs.getString("uri", null) ?: return@AsyncFunction null
      val type = prefs.getString("type", null)
      val value = try {
        val uri = Uri.parse(rawUri)
        val scheme = uri.scheme?.lowercase()
        if (scheme == "content" || scheme == "file") {
          context.contentResolver.openInputStream(uri)?.use { stream ->
            val output = ByteArrayOutputStream()
            val buffer = ByteArray(8192)
            var total = 0
            while (true) {
              val count = stream.read(buffer)
              if (count < 0) break
              total += count
              if (total > MAX_EXTERNAL_CONFIG_BYTES) throw IllegalArgumentException("Configuration file exceeds the 2 MB import limit")
              output.write(buffer, 0, count)
            }
            output.toByteArray().toString(Charsets.UTF_8)
          } ?: throw IllegalArgumentException("Android could not read the selected configuration file")
        } else if (scheme == "manusbaryovpnandroid") {
          // Telegram/Expo can wrap a provider URI in the app scheme. Preserve
          // the provider path as a final fallback; ContentResolver handles the
          // normal content:// form above.
          val provider = rawUri.substringAfter("://")
          "content://$provider"
        } else rawUri
      } finally {
        prefs.edit().remove("uri").remove("type").apply()
      }
      mapOf("value" to value, "mimeType" to type)
    }

    AsyncFunction("hasIncomingConfigAsync") {
      val context = requireNotNull(appContext.reactContext) { "Android application context is unavailable" }
      context.getSharedPreferences("baryo_external_intent", Context.MODE_PRIVATE).contains("uri")
    }

    AsyncFunction("configureSubscriptionRefreshAsync") { enabled: Boolean, intervalMinutes: Int, wifiOnly: Boolean, sources: String ->
      val context = requireNotNull(appContext.reactContext) { "Android application context is unavailable" }
      SubscriptionRefreshWorker.configure(context, enabled, intervalMinutes.toLong(), wifiOnly, sources)
      mapOf("accepted" to true, "minimumIntervalMinutes" to 15)
    }

    AsyncFunction("getScheduledSubscriptionRefreshAsync") { sourceId: String ->
      val store = SecureConfigStore(requireNotNull(appContext.reactContext))
      val payload = store.get("${SubscriptionRefreshWorker.KEY_PAYLOAD_PREFIX}$sourceId") ?: return@AsyncFunction null
      val metadata = store.get("${SubscriptionRefreshWorker.KEY_META_PREFIX}$sourceId") ?: "{}"
      JSONObject().put("payload", payload).put("metadata", JSONObject(metadata)).toString()
    }

    AsyncFunction("acknowledgeScheduledSubscriptionRefreshAsync") { sourceId: String ->
      val store = SecureConfigStore(requireNotNull(appContext.reactContext))
      store.delete("${SubscriptionRefreshWorker.KEY_PAYLOAD_PREFIX}$sourceId")
      store.delete("${SubscriptionRefreshWorker.KEY_META_PREFIX}$sourceId")
    }

    AsyncFunction("encryptBackupAsync") { plaintext: String, password: String -> BackupCrypto.encrypt(plaintext, password) }

    AsyncFunction("decryptBackupAsync") { encoded: String, password: String -> BackupCrypto.decrypt(encoded, password) }

    AsyncFunction("getInstalledAppsAsync") {
      val context = requireNotNull(appContext.reactContext) { "Android application context is unavailable" }
      val packageManager = context.packageManager
      val installed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        packageManager.getInstalledApplications(PackageManager.ApplicationInfoFlags.of(PackageManager.GET_META_DATA.toLong()))
      } else {
        @Suppress("DEPRECATION")
        packageManager.getInstalledApplications(PackageManager.GET_META_DATA)
      }
      installed
        .asSequence()
        .filter { info -> info.packageName != context.packageName && info.enabled }
        .distinctBy { info -> info.packageName }
        .map { info ->
          val label = runCatching { packageManager.getApplicationLabel(info).toString() }
            .getOrDefault(info.packageName)
            .ifBlank { info.packageName }
          mapOf(
            "packageName" to info.packageName,
            "label" to label,
            "isSystem" to ((info.flags and android.content.pm.ApplicationInfo.FLAG_SYSTEM) != 0),
            "enabled" to info.enabled,
          )
        }
        .sortedWith(compareByDescending<Map<String, Any>> { app -> app["isSystem"] as Boolean }.thenBy { app -> (app["label"] as String).lowercase() })
        .toList()
    }

    AsyncFunction("testDnsResolversAsync") { serversJson: String, timeoutMs: Int ->
      val servers = JSONArray(serversJson)
      val timeout = timeoutMs.coerceIn(500, 8000)
      val results = JSONArray()
      for (index in 0 until servers.length()) {
        val server = servers.optString(index).trim()
        val result = JSONObject().put("server", server)
        val started = System.nanoTime()
        try {
          require(Regex("^\\d{1,3}(?:\\.\\d{1,3}){3}$").matches(server)) { "IPv4 address required" }
          require(server.split('.').all { it.toInt() in 0..255 }) { "Invalid IPv4 address" }
          val id = (System.nanoTime() and 0xffff).toInt()
          val query = ByteArrayOutputStream().apply {
            write((id shr 8) and 0xff); write(id and 0xff)
            write(1); write(0); write(0); write(1); write(0); write(0); write(0); write(0); write(0); write(0)
            "example.com".split('.').forEach { label -> write(label.length); write(label.toByteArray()) }
            write(0); write(0); write(1); write(0); write(1)
          }.toByteArray()
          java.net.DatagramSocket().use { socket ->
            socket.soTimeout = timeout
            socket.connect(java.net.InetSocketAddress(server, 53))
            socket.send(java.net.DatagramPacket(query, query.size))
            val response = ByteArray(512)
            val packet = java.net.DatagramPacket(response, response.size)
            socket.receive(packet)
            val responseId = ((response[0].toInt() and 0xff) shl 8) or (response[1].toInt() and 0xff)
            val flags = ((response[2].toInt() and 0xff) shl 8) or (response[3].toInt() and 0xff)
            val rcode = flags and 0x0f
            require(responseId == id) { "Mismatched DNS response" }
            require((flags and 0x8000) != 0) { "Not a DNS response" }
            result.put("success", rcode == 0).put("rcode", rcode)
            if (rcode != 0) result.put("error", "DNS response code $rcode")
          }
        } catch (error: Throwable) {
          result.put("success", false).put("error", error.message ?: error.javaClass.simpleName)
        }
        result.put("latencyMs", (System.nanoTime() - started) / 1_000_000L)
        results.put(result)
      }
      results.toString()
    }

    AsyncFunction("startVpnAsync") { xrayConfig: String, options: String, fallbackChain: String? ->
      VpnRuntime.persistBreadcrumb(requireNotNull(appContext.reactContext), "start-request")
      val context = requireNotNull(appContext.reactContext) { "Android application context is unavailable" }
      VpnRuntime.persistBreadcrumb(context, "intent-build")
      val intent = Intent(context, BaryoVpnService::class.java).apply {
        action = BaryoVpnService.ACTION_CONNECT
        putExtra(BaryoVpnService.EXTRA_EXPLICIT_START, true)
        putExtra(BaryoVpnService.EXTRA_START_TOKEN, UUID.randomUUID().toString())
        putExtra(BaryoVpnService.EXTRA_XRAY_CONFIG, xrayConfig)
        putExtra(BaryoVpnService.EXTRA_OPTIONS, options)
        putExtra(BaryoVpnService.EXTRA_FALLBACK_CHAIN, fallbackChain ?: "[]")
      }
      try {
        VpnRuntime.persistBreadcrumb(context, "intent-dispatch")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
        else context.startService(intent)
        VpnRuntime.persistBreadcrumb(context, "intent-accepted")
        mapOf("accepted" to true)
      } catch (error: Throwable) {
        VpnRuntime.persistBreadcrumb(context, "intent-dispatch-failed", error.message ?: error.javaClass.simpleName)
        throw IllegalStateException("Android could not start the VPN service: ${error.message ?: error.javaClass.simpleName}")
      }
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("stopVpnAsync") {
      val context = requireNotNull(appContext.reactContext) { "Android application context is unavailable" }
      val intent = Intent(context, BaryoVpnService::class.java).apply {
        action = BaryoVpnService.ACTION_STOP
        setPackage(context.packageName)
      }
      try {
        // STOP is not a foreground-service start request. Using startService
        // avoids asking Android to promote a service that is being stopped and
        // prevents ForegroundServiceStartNotAllowedException on OEM ROMs.
        context.startService(intent)
      } catch (error: Throwable) {
        VpnRuntime.persistBreadcrumb(context, "stop-dispatch-failed", error.message ?: error.javaClass.simpleName)
        throw IllegalStateException("Android could not stop the VPN service: ${error.message ?: error.javaClass.simpleName}")
      }
      mapOf("accepted" to true)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("validateConfigAsync") { xrayConfig: String ->
      XrayInterop.invoke("testXray", JSONObject().put("xrayJson", xrayConfig)).toString()
    }

    AsyncFunction("testProfileAsync") { xrayConfig: String ->
      if (VpnRuntime.snapshot()["state"] != "disconnected")
        throw IllegalStateException("Disconnect before running a standalone server test")
      XrayInterop.invoke("testXray", JSONObject().put("xrayJson", xrayConfig)).toString()
    }

    AsyncFunction("pingProfileAsync") { xrayConfig: String, url: String, expectedStatus: Int, timeoutSeconds: Int ->
      if (!awaitStandalonePingReady()) {
        throw IllegalStateException(
          "Disconnect before running a standalone server test; the VPN is still active or stopping",
        )
      }
      val timeout = timeoutSeconds.coerceIn(2, 30) * 1000
      val pingToken = ConnectivityProbe.beginCancellationToken()
      val result = JSONObject()
      try {
        val pingConfig = JSONObject(xrayConfig)
        val originalInbounds = pingConfig.optJSONArray("inbounds") ?: JSONArray()
        val pingInbounds = JSONArray()
        val temporarySocksPort = findFreeLocalPort()
        var temporaryHttpPort = findFreeLocalPort()
        if (temporaryHttpPort == temporarySocksPort) temporaryHttpPort = findFreeLocalPort()
        for (index in 0 until originalInbounds.length()) {
          val inbound = originalInbounds.optJSONObject(index) ?: continue
          val tag = inbound.optString("tag")
          if (tag == "socks-in") inbound.put("listen", "127.0.0.1").put("port", temporarySocksPort)
          if (tag == "http-in") inbound.put("listen", "127.0.0.1").put("port", temporaryHttpPort)
          pingInbounds.put(inbound)
        }
        pingConfig.put("inbounds", pingInbounds)
        runCatching { XrayInterop.invoke("stopXray") }
        Thread.sleep(180)
        val started = XrayInterop.invoke("runXray", JSONObject().put("xrayJson", pingConfig.toString()))
        if (!started.optBoolean("success", false)) throw IllegalStateException(started.optString("error", "Xray refused the test configuration"))
        Thread.sleep(120)
        val proxy = java.net.Proxy(java.net.Proxy.Type.SOCKS, java.net.InetSocketAddress("127.0.0.1", temporarySocksPort))
        val probe = ConnectivityProbe.run(url, expectedStatus, timeout, { target ->
          target.openConnection(proxy) as java.net.HttpURLConnection
        }, isCancelled = { ConnectivityProbe.isCancelled(pingToken) })
        result.put("success", probe.success).put("data", JSONObject().put("delay", probe.elapsedMs).put("status", probe.status ?: JSONObject.NULL).put("endpoint", probe.endpoint))
        if (!probe.success) result.put("error", probe.error ?: "Connectivity probe failed")
      } catch (error: Throwable) {
        result.put("success", false).put("data", JSONObject()).put("error", error.message ?: error.javaClass.simpleName)
      } finally {
        runCatching { XrayInterop.invoke("stopXray") }
      }
      result.toString()
    }

    AsyncFunction("pingActiveAsync") { url: String, expectedStatus: Int, timeoutSeconds: Int, mode: String? ->
      // JS and native teardown can cross between the preflight check and this
      // function. Return the probe contract instead of rejecting the Expo
      // Promise with an uncaught lifecycle exception.
      if (VpnRuntime.snapshot()["state"] != "connected") {
        return@AsyncFunction JSONObject()
          .put("success", false)
          .put("data", JSONObject())
          .put("error", "The active VPN session ended before the test started")
          .toString()
      }
      val timeout = timeoutSeconds.coerceIn(2, 30) * 1000
      val pingToken = ConnectivityProbe.beginCancellationToken()
      val result = JSONObject()
      try {
        val proxy = if (mode == "proxy") {
          val proxy = java.net.Proxy(java.net.Proxy.Type.SOCKS, java.net.InetSocketAddress("127.0.0.1", 10808))
          proxy
        } else null
        val probe = ConnectivityProbe.run(url, expectedStatus, timeout, { target ->
          (if (proxy == null) target.openConnection() else target.openConnection(proxy)) as java.net.HttpURLConnection
        }, isCancelled = { ConnectivityProbe.isCancelled(pingToken) })
        result.put("success", probe.success).put("data", JSONObject().put("delay", probe.elapsedMs).put("status", probe.status ?: JSONObject.NULL).put("endpoint", probe.endpoint))
        if (!probe.success) result.put("error", probe.error ?: "Connectivity probe failed")
      } catch (error: Throwable) {
        result.put("success", false).put("data", JSONObject()).put("error", error.message ?: error.javaClass.simpleName)
      }
      result.toString()
    }

    // Synchronous by design: it only flips a token and disconnects the active
    // HttpURLConnection, so the UI does not wait behind the ping worker queue.
    Function("cancelPing") {
      ConnectivityProbe.cancelAll()
    }

    AsyncFunction("saveSecretAsync") { key: String, value: String ->
      SecureConfigStore(requireNotNull(appContext.reactContext)).put("profile.$key", value)
    }

    AsyncFunction("saveSecretsBatchAsync") { entriesJson: String ->
      val entries = JSONArray(entriesJson)
      val batch = ArrayList<Pair<String, String>>(entries.length())
      for (index in 0 until entries.length()) {
        val entry = entries.getJSONObject(index)
        val key = entry.getString("key").trim()
        require(key.isNotEmpty()) { "Encrypted profile key cannot be empty." }
        batch += "profile.$key" to entry.getString("value")
      }
      if (batch.isNotEmpty()) {
        SecureConfigStore(requireNotNull(appContext.reactContext)).putBatch(batch)
      }
    }

    AsyncFunction("getSecretAsync") { key: String ->
      SecureConfigStore(requireNotNull(appContext.reactContext)).get("profile.$key")
    }

    AsyncFunction("deleteSecretAsync") { key: String ->
      SecureConfigStore(requireNotNull(appContext.reactContext)).delete("profile.$key")
    }

    AsyncFunction("setStartOnBootAsync") { enabled: Boolean, xrayConfig: String?, options: String? ->
      val store = SecureConfigStore(requireNotNull(appContext.reactContext))
      if (!enabled) {
        store.delete(BaryoVpnService.KEY_BOOT_ENABLED)
        store.delete(BaryoVpnService.KEY_BOOT_CONFIG)
        store.delete(BaryoVpnService.KEY_BOOT_OPTIONS)
      } else {
        val savedConfig = xrayConfig?.takeIf { it.isNotBlank() } ?: store.get(BaryoVpnService.KEY_BOOT_CONFIG)
        val savedOptions = options?.takeIf { it.isNotBlank() } ?: store.get(BaryoVpnService.KEY_BOOT_OPTIONS)
        require(!savedConfig.isNullOrBlank() && !savedOptions.isNullOrBlank()) { "A saved profile and runtime options are required before enabling Start on boot" }
        store.put(BaryoVpnService.KEY_BOOT_CONFIG, savedConfig)
        store.put(BaryoVpnService.KEY_BOOT_OPTIONS, savedOptions)
        store.put(BaryoVpnService.KEY_BOOT_ENABLED, "true")
      }
    }

    AsyncFunction("configureAppTriggerAsync") { enabled: Boolean, xrayConfig: String?, options: String? ->
      val context = requireNotNull(appContext.reactContext)
      if (!enabled) {
        try {
          context.startService(Intent(context, BaryoAppTriggerService::class.java).apply { action = BaryoAppTriggerService.ACTION_STOP })
        } catch (error: Throwable) {
          throw IllegalStateException("Android could not stop App Trigger: ${error.message ?: error.javaClass.simpleName}")
        }
        return@AsyncFunction mapOf("accepted" to true)
      }
      require(!xrayConfig.isNullOrBlank() && !options.isNullOrBlank()) { "A saved profile and runtime options are required before enabling App Trigger" }
      val intent = Intent(context, BaryoAppTriggerService::class.java).apply {
        action = BaryoAppTriggerService.ACTION_CONFIGURE
        putExtra(BaryoAppTriggerService.EXTRA_CONFIG, xrayConfig)
        putExtra(BaryoAppTriggerService.EXTRA_OPTIONS, options)
      }
      try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent) else context.startService(intent)
      } catch (error: Throwable) {
        VpnRuntime.persistBreadcrumb(context, "app-trigger-dispatch-failed", error.message ?: error.javaClass.simpleName)
        throw IllegalStateException("Android could not start App Trigger: ${error.message ?: error.javaClass.simpleName}")
      }
      mapOf("accepted" to true)
    }

    AsyncFunction("openAppUsageSettingsAsync") {
      val context = requireNotNull(appContext.reactContext)
      context.startActivity(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    AsyncFunction("configureVpnScheduleAsync") { enabled: Boolean, onMinutes: Int, offMinutes: Int, xrayConfig: String?, options: String? ->
      val context = requireNotNull(appContext.reactContext)
      ScheduleController.configure(context, enabled, onMinutes, offMinutes, xrayConfig, options)
      mapOf("accepted" to true)
    }
    AsyncFunction("configureSmartPauseAsync") { resumeAt: Long, xrayConfig: String, options: String ->
      val context = requireNotNull(appContext.reactContext)
      SmartPauseController.configure(context, resumeAt, xrayConfig, options)
      mapOf("accepted" to true)
    }
    AsyncFunction("cancelSmartPauseAsync") {
      val context = requireNotNull(appContext.reactContext)
      SmartPauseController.cancel(context)
      mapOf("accepted" to true)
    }
    AsyncFunction("getSmartPauseAsync") {
      val store = SecureConfigStore(requireNotNull(appContext.reactContext))
      val resumeAt = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_RESUME_AT)?.toLongOrNull() ?: 0L
      mapOf("active" to (resumeAt > System.currentTimeMillis()), "resumeAt" to resumeAt)
    }
    AsyncFunction("canScheduleExactAlarmsAsync") {
      val context = requireNotNull(appContext.reactContext)
      ScheduleController.canScheduleExactAlarms(context)
    }
    AsyncFunction("openScheduleExactAlarmSettingsAsync") {
      val context = requireNotNull(appContext.reactContext)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).apply {
          data = Uri.parse("package:${context.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent)
      }
    }

    AsyncFunction("openAndroidVpnSettingsAsync") {
      val context = requireNotNull(appContext.reactContext)
      context.startActivity(Intent(Settings.ACTION_VPN_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }

    AsyncFunction("openApkInstallerAsync") { contentUri: String ->
      val context = requireNotNull(appContext.reactContext)
      val uri = Uri.parse(contentUri)
      require(uri.scheme == "content") { "APK installer requires a secure content URI" }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
        !context.packageManager.canRequestPackageInstalls()
      ) {
        val settingsIntent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
          data = Uri.parse("package:${context.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(settingsIntent)
        return@AsyncFunction mapOf(
          "accepted" to false,
          "requiresUnknownSources" to true,
        )
      }

      val installIntent = Intent(Intent.ACTION_INSTALL_PACKAGE).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addCategory(Intent.CATEGORY_DEFAULT)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
        putExtra(Intent.EXTRA_NOT_UNKNOWN_SOURCE, true)
        clipData = ClipData.newRawUri("BaryoVPN APK", uri)
      }
      val viewIntent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(uri, "application/vnd.android.package-archive")
        addCategory(Intent.CATEGORY_DEFAULT)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        addFlags(Intent.FLAG_GRANT_PREFIX_URI_PERMISSION)
        clipData = ClipData.newRawUri("BaryoVPN APK", uri)
      }
      val intent = listOf(installIntent, viewIntent).firstOrNull { candidate ->
        context.packageManager.queryIntentActivities(
          candidate,
          PackageManager.MATCH_DEFAULT_ONLY,
        ).isNotEmpty()
      } ?: throw IllegalStateException(
        "Android could not find an APK installer for this file"
      )
      val installers = context.packageManager.queryIntentActivities(
        intent,
        PackageManager.MATCH_DEFAULT_ONLY,
      )
      installers.forEach { resolveInfo ->
        context.grantUriPermission(
          resolveInfo.activityInfo.packageName,
          uri,
          Intent.FLAG_GRANT_READ_URI_PERMISSION,
        )
      }
      context.startActivity(intent)
      mapOf("accepted" to true)
    }

    AsyncFunction("sha256FileAsync") { fileUri: String ->
      val context = requireNotNull(appContext.reactContext)
      val uri = Uri.parse(fileUri)
      require(uri.scheme == "content" || uri.scheme == "file") {
        "File integrity check requires a local content or file URI"
      }
      val digest = MessageDigest.getInstance("SHA-256")
      val input = if (uri.scheme == "content") {
        context.contentResolver.openInputStream(uri)
      } else {
        java.io.FileInputStream(requireNotNull(uri.path))
      } ?: throw IllegalStateException("Unable to read downloaded APK")
      input.use { stream ->
        val buffer = ByteArray(64 * 1024)
        while (true) {
          val count = stream.read(buffer)
          if (count < 0) break
          if (count > 0) digest.update(buffer, 0, count)
        }
      }
      digest.digest().joinToString("") { byte -> "%02x".format(byte) }
    }

    AsyncFunction("requestBatteryOptimizationExemptionAsync") {
      val context = requireNotNull(appContext.reactContext)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        if (!powerManager.isIgnoringBatteryOptimizations(context.packageName)) {
          val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:${context.packageName}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          context.startActivity(intent)
        }
      }
      mapOf("accepted" to true)
    }

    AsyncFunction("showUpdateNotificationAsync") { version: String, body: String ->
      val context = requireNotNull(appContext.reactContext)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
        ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) !=
        PackageManager.PERMISSION_GRANTED
      ) {
        appContext.activityProvider?.currentActivity?.requestPermissions(
          arrayOf(Manifest.permission.POST_NOTIFICATIONS),
          UPDATE_NOTIFICATION_PERMISSION_REQUEST,
        )
        return@AsyncFunction mapOf(
          "posted" to false,
          "notificationsPermissionRequired" to true,
        )
      }

      val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        manager.createNotificationChannel(
          NotificationChannel(
            UPDATE_CHANNEL_ID,
            "BaryoVPN updates",
            NotificationManager.IMPORTANCE_DEFAULT,
          ).apply {
            description = "New BaryoVPN releases and security updates"
            enableLights(true)
            lightColor = Color.parseColor(UPDATE_ACCENT)
            setShowBadge(true)
          },
        )
      }

      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)?.apply {
        flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        putExtra("baryo_open_update", true)
      }
      val pendingIntent = launchIntent?.let {
        PendingIntent.getActivity(
          context,
          UPDATE_NOTIFICATION_REQUEST,
          it,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      }
      val iconId = context.resources.getIdentifier(
        "ic_notification_update",
        "drawable",
        context.packageName,
      ).takeIf { it != 0 } ?: android.R.drawable.stat_sys_download_done
      val message = body.ifBlank { "A new BaryoVPN release is ready to review." }
      val notificationBuilder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        Notification.Builder(context, UPDATE_CHANNEL_ID)
      } else {
        Notification.Builder(context)
      }
      val notification = notificationBuilder
        .setSmallIcon(iconId)
        .setColor(Color.parseColor(UPDATE_ACCENT))
        .setContentTitle("BaryoVPN $version update available")
        .setContentText(message)
        .setStyle(Notification.BigTextStyle().bigText(message))
        .setAutoCancel(true)
        .setShowWhen(true)
        .setOnlyAlertOnce(false)
        .apply { if (pendingIntent != null) setContentIntent(pendingIntent) }
        .build()
      manager.notify(UPDATE_NOTIFICATION_ID, notification)
      mapOf("posted" to true, "notificationsPermissionRequired" to false)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("getInstalledApkInfoAsync") {
      val context = requireNotNull(appContext.reactContext)
      val sourceDir = context.applicationInfo.sourceDir
      val apkAbis = runCatching {
        ZipFile(sourceDir).use { zip ->
          zip.entries().asSequence()
            .map { it.name }
            .filter { it.startsWith("lib/") }
            .mapNotNull { it.removePrefix("lib/").substringBefore('/') }
            .filter { it.isNotBlank() }
            .distinct()
            .sorted()
            .toList()
        }
      }.getOrDefault(emptyList())
      mapOf(
        "apkAbis" to apkAbis,
        "deviceAbis" to Build.SUPPORTED_ABIS.toList(),
        "device64Abis" to Build.SUPPORTED_64_BIT_ABIS.toList(),
        "apkSizeBytes" to java.io.File(sourceDir).length(),
      )
    }

    AsyncFunction("getDeviceDiagnosticsAsync") {
      val context = requireNotNull(appContext.reactContext)
      val store = SecureConfigStore(context)
      val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      val bootEnabled = store.get(BaryoVpnService.KEY_BOOT_ENABLED) == "true"
      val bootConfigReady = !store.get(BaryoVpnService.KEY_BOOT_CONFIG).isNullOrBlank()
      val bootOptionsReady = !store.get(BaryoVpnService.KEY_BOOT_OPTIONS).isNullOrBlank()
      mapOf(
        "manufacturer" to Build.MANUFACTURER,
        "model" to Build.MODEL,
        "androidVersion" to Build.VERSION.RELEASE,
        "apiLevel" to Build.VERSION.SDK_INT,
        "vpnPermissionGranted" to (VpnService.prepare(context) == null),
        "notificationsEnabled" to notificationManager.areNotificationsEnabled(),
        "batteryOptimizationIgnored" to (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || powerManager.isIgnoringBatteryOptimizations(context.packageName)),
        "startOnBootEnabled" to bootEnabled,
        "bootProfileReady" to (bootEnabled && bootConfigReady && bootOptionsReady),
      )
    }

    Function("getStatus") {
      VpnRuntime.snapshot(appContext.reactContext)
    }
    Function("getLogs") {
      val context = requireNotNull(appContext.reactContext)
      val persisted = VpnRuntime.persistedBreadcrumb(context)
      if (persisted == null) VpnRuntime.getLogs() else listOf(persisted) + VpnRuntime.getLogs()
    }
    Function("clearLogs") {
      val context = requireNotNull(appContext.reactContext)
      VpnRuntime.clearLogs()
      VpnRuntime.clearBreadcrumb(context)
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode == VPN_PERMISSION_REQUEST) {
        val granted = payload.resultCode == Activity.RESULT_OK
        // Clear before settlement so activity teardown cannot complete the same
        // permission request twice.
        val pending = permissionPromise
        permissionPromise = null
        pending?.resolve(mapOf("granted" to granted))
      }
    }

    OnDestroy {
      // A destroyed Activity/module cannot return a result. Settling the promise
      // releases the JS single-flight connection guard and leaves retry in the
      // user's control instead of creating an indefinitely pending connect.
      val pending = permissionPromise
      permissionPromise = null
      pending?.reject("E_PERMISSION_REQUEST_CANCELLED", "Android VPN permission request was cancelled. Try again.", null)
    }
  }

  private fun findFreeLocalPort(): Int = java.net.ServerSocket(0).use { it.localPort }

  @Synchronized
  private fun startNetworkStateMonitoring() {
    if (observedNetworkCallback != null) return
    val context = appContext.reactContext ?: return
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
    val callback = object : ConnectivityManager.NetworkCallback() {
      override fun onAvailable(network: Network) {
        scheduleNetworkStateBroadcast(manager)
      }

      override fun onLost(network: Network) {
        scheduleNetworkStateBroadcast(manager)
      }

      override fun onCapabilitiesChanged(network: Network, networkCapabilities: NetworkCapabilities) {
        scheduleNetworkStateBroadcast(manager)
      }

      override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) {
        scheduleNetworkStateBroadcast(manager)
      }
    }
    observedConnectivityManager = manager
    observedNetworkCallback = callback
    runCatching {
      manager.registerNetworkCallback(
        NetworkRequest.Builder()
          .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
          .build(),
        callback,
      )
    }.onSuccess {
      scheduleNetworkStateBroadcast(manager)
    }.onFailure {
      observedConnectivityManager = null
      observedNetworkCallback = null
    }
  }

  @Synchronized
  private fun stopNetworkStateMonitoring() {
    val manager = observedConnectivityManager
    val callback = observedNetworkCallback
    observedConnectivityManager = null
    observedNetworkCallback = null
    networkEventRunnable?.let(networkEventHandler::removeCallbacks)
    networkEventRunnable = null
    lastNetworkSnapshotJson = null
    if (manager != null && callback != null) {
      runCatching { manager.unregisterNetworkCallback(callback) }
    }
  }

  @Synchronized
  private fun scheduleNetworkStateBroadcast(manager: ConnectivityManager) {
    if (observedNetworkCallback == null || observedConnectivityManager !== manager) return
    if (networkEventRunnable != null) return
    val runnable = Runnable {
      synchronized(this) { networkEventRunnable = null }
      if (observedNetworkCallback == null || observedConnectivityManager !== manager) return@Runnable
      val snapshot = runCatching { networkStateSnapshot(manager) }.getOrNull() ?: return@Runnable
      val signature = JSONObject(snapshot).toString()
      val changed = synchronized(this) {
        if (signature == lastNetworkSnapshotJson) false
        else {
          lastNetworkSnapshotJson = signature
          true
        }
      }
      if (changed) sendEvent(NETWORK_STATE_CHANGED_EVENT, snapshot)
    }
    networkEventRunnable = runnable
    networkEventHandler.postDelayed(runnable, NETWORK_EVENT_DEBOUNCE_MS)
  }

  private fun networkStateSnapshot(manager: ConnectivityManager): Map<String, Any> {
    val active = manager.activeNetwork?.let { manager.getNetworkCapabilities(it) }
    val physical = physicalNetworkCapabilities(manager)
    val activeIsVpn = active?.hasTransport(NetworkCapabilities.TRANSPORT_VPN) == true
    val underlying = active?.takeUnless {
      it.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
    }
    return mapOf(
      "connected" to (active?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true ||
        physical.any { it.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) }),
      "validated" to (active?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true ||
        physical.any { it.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) }),
      "transport" to (networkTransport(active) ?: if (active == null) "none" else "other"),
      "underlyingTransport" to (networkTransport(underlying) ?: when {
        active == null -> "none"
        activeIsVpn -> "unknown"
        else -> "other"
      }),
      "wifiConnected" to physical.any { it.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) },
      "mobileConnected" to physical.any { it.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) },
      "ethernetConnected" to physical.any { it.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) },
      "localAddress" to (localWifiOrHotspotAddress() ?: ""),
    )
  }

  private fun physicalNetworkCapabilities(manager: ConnectivityManager): List<NetworkCapabilities> =
    manager.allNetworks.mapNotNull { network ->
    manager.getNetworkCapabilities(network)?.takeUnless {
      it.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
    }
  }

  private fun networkTransport(capabilities: NetworkCapabilities?): String? = when {
    capabilities?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true -> "wifi"
    capabilities?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true -> "mobile"
    capabilities?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true -> "ethernet"
    else -> null
  }

  private fun localWifiOrHotspotAddress(): String? = runCatching {
    val candidates = Collections.list(NetworkInterface.getNetworkInterfaces())
      .flatMap { networkInterface ->
        runCatching {
          val name = networkInterface.name.lowercase(Locale.ROOT)
          val excludedPrefixes = listOf(
            "tun", "ppp", "rmnet", "ccmni", "pdp", "wwan", "cell", "ipsec",
            "wg", "utun", "clat", "dummy", "lo", "veth", "tap",
          )
          val excluded = excludedPrefixes.any(name::startsWith)
          if (excluded || !networkInterface.isUp || networkInterface.isLoopback) {
            emptyList()
          } else {
            val priority = when {
              name.startsWith("ap") || name.startsWith("swlan") ||
                name.startsWith("softap") -> 0
              name.startsWith("wlan") -> 1
              name.startsWith("bridge") || name.startsWith("br") ||
                name.startsWith("eth") || name.startsWith("en") -> 2
              else -> 3
            }
            Collections.list(networkInterface.inetAddresses)
              .filterIsInstance<Inet4Address>()
              .filter { it.isSiteLocalAddress && !it.isLoopbackAddress && !it.isLinkLocalAddress }
              .map { address -> priority to address.hostAddress }
          }
        }.getOrDefault(emptyList())
      }
    candidates.minByOrNull { it.first }?.second
  }.getOrNull()

  companion object {
    private const val NETWORK_STATE_CHANGED_EVENT = "networkStateChanged"
    private const val NETWORK_EVENT_DEBOUNCE_MS = 140L
    private const val MAX_EXTERNAL_CONFIG_BYTES = 2 * 1024 * 1024
    private const val VPN_PERMISSION_REQUEST = 9824
    private const val UPDATE_NOTIFICATION_REQUEST = 9825
    private const val UPDATE_NOTIFICATION_PERMISSION_REQUEST = 9826
    private const val UPDATE_NOTIFICATION_ID = 2901
    private const val UPDATE_CHANNEL_ID = "baryo_updates"
    private const val UPDATE_ACCENT = "#58F2D5"
  }
}
