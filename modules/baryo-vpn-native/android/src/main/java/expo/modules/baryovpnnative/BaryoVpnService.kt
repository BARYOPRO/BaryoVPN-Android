package expo.modules.baryovpnnative

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.LinkProperties
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import libXray.DialerController
import libXray.LibXray
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.Future
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.atomic.AtomicBoolean
import java.util.UUID

class BaryoVpnService : VpnService(), DialerController {
  private val worker = Executors.newSingleThreadExecutor()
  private val stopSignalExecutor = Executors.newSingleThreadExecutor { task ->
    Thread(task, "BaryoVpnStopSignal").apply { isDaemon = true }
  }
  private val mainHandler = Handler(Looper.getMainLooper())
  private val sampler = Executors.newSingleThreadScheduledExecutor()
  // The sampler and health worker must never query /debug/vars concurrently;
  // concurrent local requests can make an otherwise healthy metrics endpoint
  // appear unavailable on slower phones.
  private val metricsReadLock = Any()
  // A DNS resolver may ignore interruption after a timeout. Bound this lane
  // so repeated health failures cannot accumulate resolver threads.
  private val dnsProbeExecutor = ThreadPoolExecutor(
    1,
    1,
    0L,
    TimeUnit.MILLISECONDS,
    ArrayBlockingQueue(1),
    ThreadPoolExecutor.AbortPolicy(),
  )
  private var trafficJob: ScheduledFuture<*>? = null
  private var reconnectJob: ScheduledFuture<*>? = null
  private var networkRecoveryJob: ScheduledFuture<*>? = null
  private var networkChangeJob: ScheduledFuture<*>? = null
  private var healthJob: ScheduledFuture<*>? = null
  private var startTimeoutJob: ScheduledFuture<*>? = null
  private var scheduledStartRetryJob: ScheduledFuture<*>? = null
  @Volatile private var tunnel: ParcelFileDescriptor? = null
  @Volatile private var stopRequested = false
  @Volatile private var explicitStopPending = false
  private var autoReconnect = false
  private var killSwitch = false
  private var runtimeMode = "vpn"
  // Anti-Lag intentionally permits no automatic core, TUN or DNS restart
  // while live traffic is active; recovery is bounded and transfer-aware.
  // The reconnect gate remains: if (autoReconnect && !antiLagMode && !stopRequested)
  // only the non-Anti-Lag path may schedule a core retry.
  private var reconnectAttempts = 0
  private var recoveryAttempts = 0
  @Volatile private var lastRecoveryAt = 0L
  private var fallbackChain = JSONArray()
  private var networkRecoveryPending = false
  private var healthFailures = 0
  private var dnsFailures = 0
  private var deferredRecoveryReason: String? = null
  private var deferredDnsRecovery = false
  private var trafficFallbackLogged = false
  private val healthCheckQueued = AtomicBoolean(false)
  @Volatile private var autoConnectionRecovery = true
  @Volatile private var autoDnsRecovery = true
  @Volatile private var antiLagMode = true
  @Volatile private var batterySaverMode = true
  @Volatile private var stabilityGuard = true
  @Volatile private var scheduledStart = false
  @Volatile private var smartPauseActive = false
  private var scheduledStartAttempts = 0
  @Volatile private var networkTransitionActive = false
  private val recoveryInProgress = AtomicBoolean(false)
  @Volatile private var autoNetworkSwitching = true
  @Volatile private var probeUrl = "https://www.google.com/gen_204"
  @Volatile private var probeExpectedStatus = 204
  @Volatile private var networkCallbackRegistered = false
  private var observedNetwork: Network? = null
  @Volatile private var observedNetworkLabel = "None"
  private val lifecycleGeneration = java.util.concurrent.atomic.AtomicLong(0L)
  private val recoverySession = java.util.concurrent.atomic.AtomicLong(0L)
  private val lifecycleLock = Any()
  @Volatile private var latestNetworkHandle = -1L
  // Android may deliver frequent capability/link callbacks for the same
  // physical network. Rebinding the identical Network repeatedly can make the
  // system reevaluate the VPN's underlying transport and visibly flap the
  // mobile-data indicator. Only publish a real underlying-network transition.
  @Volatile private var boundUnderlyingNetwork: Network? = null
  @Volatile private var gatewayPorts: Set<Int> = emptySet()
  private val networkCallback = object : ConnectivityManager.NetworkCallback() {
    override fun onAvailable(network: Network) { observedNetwork = network; bindUnderlyingNetwork(network); queueNetworkEvaluation("available") }
    override fun onLost(network: Network) { if (observedNetwork == network) observedNetwork = null; queueNetworkEvaluation("lost") }
    override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) { observedNetwork = network; bindUnderlyingNetwork(network); queueNetworkEvaluation("capabilities changed") }
    override fun onLinkPropertiesChanged(network: Network, linkProperties: LinkProperties) = queueNetworkEvaluation("link properties changed")
  }

  fun persistBreadcrumb(stage: String, detail: String = "") {
    VpnRuntime.persistBreadcrumb(this, stage, detail)
  }
  // A second ACTION_CONNECT must not interrupt native startup or race the VPN/TUN owner.
  private val startInProgress = AtomicBoolean(false)
  private val secureStore by lazy { SecureConfigStore(this) }
  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    VpnRuntime.persistBreadcrumb(this, "service-received", intent?.action ?: "null")
    when (intent?.action) {
      ACTION_SMART_PAUSE_START -> {
        if (!tryEnterForeground("Pausing VPN")) return START_NOT_STICKY
        if (smartPauseActive) {
          updateNotification("VPN paused temporarily")
          return START_STICKY
        }
        if (VpnRuntime.snapshot()["state"] != "connected") return START_NOT_STICKY
        smartPauseActive = true
        cancelReconnect()
        trafficJob?.cancel(true)
        trafficJob = null
        networkRecoveryJob?.cancel(true)
        networkRecoveryJob = null
        healthJob?.cancel(true)
        healthJob = null
        unregisterNetworkCallback()
        // Publish feedback before JNI stopXray: some OEMs take a noticeable
        // moment to return from the native stop call.
        updateNotification("Pausing VPN…")
        worker.execute {
          runCatching { XrayInterop.invoke("stopXray") }
          VpnRuntime.addLog("info", "Smart Pause active: VPN runtime is sleeping until the scheduled resume")
          updateNotification("VPN paused temporarily")
        }
        return START_STICKY
      }
      ACTION_STOP -> {
        synchronized(lifecycleLock) {
          stopRequested = true
          scheduledStart = false
          scheduledStartRetryJob?.cancel(false)
          scheduledStartRetryJob = null
          lifecycleGeneration.incrementAndGet()
          recoverySession.incrementAndGet()
          closeTunnelLocked()
          VpnRuntime.markStopping()
        }
        // Keep stop handling short on Android's main thread. The TUN descriptor
        // is closed immediately; keystore access and the synchronous libXray
        // stop signal run on a dedicated background executor.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          // stopVpnAsync uses startForegroundService on Android O+ so this
          // service also works when the app is backgrounded. Satisfy Android's
          // foreground-service deadline even for a stale notification action.
          tryEnterForeground("Stopping")
        }
        runCatching { stopForeground(STOP_FOREGROUND_REMOVE) }
        runCatching {
          (getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager)
            .cancel(NOTIFICATION_ID)
        }
        cancelReconnect()
        if (!explicitStopPending) {
          explicitStopPending = true
          enqueueExplicitStopCleanup()
        }
        return START_NOT_STICKY
      }
      ACTION_SCHEDULE_OFF -> {
        synchronized(lifecycleLock) {
          stopRequested = true
          scheduledStart = false
          scheduledStartRetryJob?.cancel(false)
          scheduledStartRetryJob = null
          lifecycleGeneration.incrementAndGet()
          recoverySession.incrementAndGet()
          closeTunnelLocked()
          VpnRuntime.markStopping()
        }
        cancelReconnect()
        // Publish OFF immediately, then serialize teardown with startup on the
        // same worker so Xray/TUN cannot be closed concurrently with a start.
        tryEnterForeground("Scheduled pause")
        worker.execute {
          VpnRuntime.addLog("info", "Daily VPN schedule: protected window ended; VPN paused")
          runCatching { XrayInterop.invoke("stopXray") }
          closeTunnel()
          stopRuntime(clearPersisted = false)
          stopForeground(STOP_FOREGROUND_REMOVE)
          stopSelf()
        }
        return START_NOT_STICKY
      }
      ACTION_SCHEDULE_ON, ACTION_SMART_PAUSE_RESUME, ACTION_CONNECT, null -> {
        // Enter the foreground before any encrypted storage reads. Keystore
        // startup can be slow on some devices and Android's FGS deadline must
        // not depend on it.
        if (!tryEnterForeground("Connecting")) {
          VpnRuntime.markError("Android did not allow the VPN foreground service to start")
          stopSelf(startId)
          return START_NOT_STICKY
        }
        if (explicitStopPending) {
          VpnRuntime.addLog("warn", "Start request rejected because explicit VPN cleanup is still running")
          updateNotification("VPN is still stopping")
          stopForeground(STOP_FOREGROUND_REMOVE)
          return START_NOT_STICKY
        }
        if (intent?.action == ACTION_SCHEDULE_ON || intent?.action == ACTION_SMART_PAUSE_RESUME) {
          smartPauseActive = false
          scheduledStart = true
          scheduledStartAttempts = 0
          scheduledStartRetryJob?.cancel(false)
          scheduledStartRetryJob = null
        } else {
          scheduledStart = false
        }
        cancelReconnect()
        if (!startInProgress.compareAndSet(false, true)) {
          VpnRuntime.addLog("warn", "Ignoring duplicate Start while the VPN runtime is initializing")
          updateNotification("Start already in progress")
          return START_STICKY
        }
        val requestIntent = intent
        val observedGeneration = lifecycleGeneration.get()
        try {
          worker.execute {
            var startGeneration: Long? = null
            val requestGeneration = observedGeneration
          try {
            if (!isGenerationCurrent(requestGeneration)) return@execute
            val explicitStart = requestIntent?.getBooleanExtra(EXTRA_EXPLICIT_START, false) == true
            val startToken = requestIntent?.getStringExtra(EXTRA_START_TOKEN)
            if (requestIntent?.action == ACTION_SCHEDULE_ON || requestIntent?.action == ACTION_SMART_PAUSE_RESUME) {
              secureStore.delete(KEY_STOP_LATCH)
              secureStore.delete(KEY_STOPPED_START_TOKEN)
            }
            val stopLatched = secureStore.get(KEY_STOP_LATCH) == "true"
            val stoppedToken = secureStore.get(KEY_STOPPED_START_TOKEN)
            val isNewExplicitStart = explicitStart && !startToken.isNullOrBlank() && startToken != stoppedToken
            if (stopLatched && !isNewExplicitStart && requestIntent?.action != ACTION_SCHEDULE_ON && requestIntent?.action != ACTION_SMART_PAUSE_RESUME) {
              VpnRuntime.addLog("info", "Ignoring stale Android service redelivery after an explicit user stop")
              mainHandler.post { stopSelf(startId) }
              return@execute
            }
            if (isNewExplicitStart) {
              secureStore.delete(KEY_STOP_LATCH)
              secureStore.delete(KEY_STOPPED_START_TOKEN)
            }
            val config = requestIntent?.getStringExtra(EXTRA_XRAY_CONFIG) ?: secureStore.get(KEY_ACTIVE_CONFIG)
            val options = requestIntent?.getStringExtra(EXTRA_OPTIONS) ?: secureStore.get(KEY_ACTIVE_OPTIONS)
            val fallback = requestIntent?.getStringExtra(EXTRA_FALLBACK_CHAIN)
            if (config.isNullOrBlank() || options.isNullOrBlank()) {
              mainHandler.post { stopSelf(startId) }
              return@execute
            }
            val acceptedGeneration = synchronized(lifecycleLock) {
              if (lifecycleGeneration.get() != requestGeneration || explicitStopPending) null
              else {
                recoverySession.incrementAndGet()
                stopRequested = false
                lifecycleGeneration.incrementAndGet()
              }
            } ?: return@execute
            startGeneration = acceptedGeneration
            VpnRuntime.persistBreadcrumb(this, "service-starting")
            secureStore.put(KEY_ACTIVE_CONFIG, config)
            secureStore.put(KEY_ACTIVE_OPTIONS, options)
            secureStore.put(KEY_ACTIVE_START_TOKEN, startToken ?: UUID.randomUUID().toString())
            fallbackChain = runCatching { JSONArray(fallback ?: secureStore.get(KEY_ACTIVE_FALLBACK) ?: "[]") }.getOrDefault(JSONArray())
            secureStore.put(KEY_ACTIVE_FALLBACK, fallbackChain.toString())
            if (!isLifecycleCurrent(acceptedGeneration)) return@execute
            startRuntime(config, options, acceptedGeneration)
            startTimeoutJob?.cancel(false)
            startTimeoutJob = sampler.schedule({
              if (isLifecycleCurrent(acceptedGeneration) && VpnRuntime.snapshot()["state"] == "connecting") {
                VpnRuntime.addLog("error", "Xray startup timed out before the runtime became connected")
                closeTunnel()
                VpnRuntime.markError("Xray startup timed out; no connection was established")
                updateNotification("Connection failed · Xray startup timed out")
              }
            }, START_TIMEOUT_SECONDS, TimeUnit.SECONDS)
          } catch (error: Throwable) {
            // Protect the Executor boundary as well as startRuntime's internal path.
            // A failure before startRuntime reaches its inner cleanup block must
            // not leave a stale TUN, callback, DNS override or native core alive.
            val generation = startGeneration ?: requestGeneration
            if (isLifecycleCurrent(generation)) {
              runCatching { stopRuntime(clearPersisted = false, updateState = false) }
              VpnRuntime.markError(error.message ?: "Unable to start the VPN core")
              updateNotification("Connection failed · runtime error")
            } else closeTunnel()
          } finally {
            startInProgress.set(false)
            val generation = startGeneration ?: requestGeneration
            if (scheduledStart && isLifecycleCurrent(generation) && VpnRuntime.snapshot()["state"] != "connected") {
              scheduleScheduledStartRetry(generation)
            }
          }
          }
        } catch (error: Throwable) {
          startInProgress.set(false)
          if (!stopRequested) {
            VpnRuntime.markError(error.message ?: "Unable to queue VPN startup")
            updateNotification("Connection failed · runtime error")
          }
        }
      }
    }
    // Keep the active foreground VPN eligible for Android service recreation.
    // Explicit ACTION_STOP returns START_NOT_STICKY above and is protected by
    // KEY_STOP_LATCH, so this does not turn a user stop into an auto-start.
    return START_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    val generation = lifecycleGeneration.get()
    runCatching {
      worker.execute {
        if (isLifecycleCurrent(generation) && secureStore.get(KEY_ACTIVE_CONFIG) != null)
          VpnRuntime.addLog("info", "Baryo protected runtime remains active after the interface was removed from Recents")
      }
    }
    super.onTaskRemoved(rootIntent)
  }

  private fun startRuntime(configText: String, optionsText: String, generation: Long) {
    if (!isLifecycleCurrent(generation)) return
    // A fresh service start has no active Xray core to stop. Avoid a blocking
    // JNI stop round-trip on every connection; still perform the full cleanup
    // when a previous runtime is actually active or still stopping.
    stopRuntime(
      clearPersisted = false,
      updateState = false,
      stopXrayCore = VpnRuntime.isActive(),
    )
    if (!isLifecycleCurrent(generation)) return
    val options = JSONObject(optionsText)
      val profileName = options.optString("profileName", "Baryo VPN")
      val requestedEngine = options.optString("engine", "xray")
      probeUrl = options.optString("pingUrl", "https://www.google.com/gen_204")
      probeExpectedStatus = options.optInt("pingExpectedStatus", 204).coerceIn(100, 599)
      autoNetworkSwitching = options.optBoolean("autoNetworkSwitching", true)
      runtimeMode = options.optString("mode", "vpn")
      if (runtimeMode == "vpn" && autoNetworkSwitching) registerNetworkCallback()
      if (!hasUsableInternet()) {
        if (runtimeMode == "vpn" && autoNetworkSwitching) {
          networkRecoveryPending = true
          networkTransitionActive = true
          VpnRuntime.markError("No internet connection is available. Waiting for Wi-Fi or mobile data.")
          VpnRuntime.addLog("warn", "Start entered waiting state because internet is unavailable")
          updateNotification("Waiting for internet")
          return
        }
        throw IllegalStateException("No internet connection is available. Connect to Wi-Fi or mobile data with internet access, then try again.")
      }
      VpnRuntime.markConnecting(profileName, this)
    updateNotification("Connecting")
    try {
      autoReconnect = options.optBoolean("autoReconnect", true)
      autoNetworkSwitching = options.optBoolean("autoNetworkSwitching", true)
      autoConnectionRecovery = options.optBoolean("autoConnectionRecovery", true)
      autoDnsRecovery = options.optBoolean("autoDnsRecovery", true)
      antiLagMode = options.optBoolean("antiLagMode", true)
      batterySaverMode = options.optBoolean("batterySaverMode", true)
      stabilityGuard = options.optBoolean("stabilityGuard", true)
      probeUrl = options.optString("pingUrl", "https://www.google.com/gen_204")
      probeExpectedStatus = options.optInt("pingExpectedStatus", 204).coerceIn(100, 599)
      if (antiLagMode) VpnRuntime.addLog("info", "[STABILITY] Anti-Lag mode active: recovery is conservative, bounded and paused during active transfers")
      if (stabilityGuard) VpnRuntime.addLog("info", "[STABILITY] Traffic Continuity Guard active: deferred repairs resume after active transfers settle")
      killSwitch = options.optBoolean("killSwitch", false)
      runtimeMode = options.optString("mode", "vpn")
      val engine = requestedEngine
      if (engine != "xray") throw IllegalStateException("Only the Xray engine is supported in Baryo VPN Android")
      VpnRuntime.persistBreadcrumb(this, "runtime-starting", "xray")
      val networkPolicy = options.optString("networkPolicy", "all")
      if (!networkAllowed(networkPolicy)) throw IllegalStateException("Profile network rule does not allow the current Android network")
      val mode = runtimeMode
      val runtimeLabel = if (mode == "proxy") "Local proxy" else "VPN"
      LibXray.registerDialerController(this)
      LibXray.registerListenerController(this)
      val config = JSONObject(configText)
      gatewayPorts = if (mode == "vpn") {
        val inbounds = config.optJSONArray("inbounds") ?: JSONArray()
        (0 until inbounds.length()).mapNotNull { index ->
          val inbound = inbounds.optJSONObject(index) ?: return@mapNotNull null
          if (inbound.optString("tag") !in setOf("socks-in", "http-in")) return@mapNotNull null
          inbound.optInt("port", -1).takeIf { it in 1..65535 }
        }.toSet()
      } else emptySet()
      if (mode == "vpn") {
        val descriptor = establishTun(options)
        if (!publishTunnel(descriptor, generation)) return
        val env = config.optJSONObject("env") ?: JSONObject()
        env.put("xray.tun.fd", descriptor.fd.toString())
        config.put("env", env)
      }
      val dns = options.optString("dnsServer", "1.1.1.1")
      try {
        LibXray.setDNS(this, dnsEndpoint(dns))
      } catch (error: Exception) {
        VpnRuntime.addLog("warn", "DNS resolver setup failed: ${error.message}")
      }
      // libXray v26.11.9 exposes runXray with xrayJson through Invoke API v3.
      // The TUN descriptor is already inserted into the root env before this call.
      val response = runXrayWithPortRecovery(config, generation)
      if (!isLifecycleCurrent(generation)) {
        closeTunnel()
        return
      }
      if (!response.optBoolean("success", false)) {
        val detail = response.optString("error", "Xray refused the configuration")
        throw IllegalStateException(if (mode == "proxy") "Local Proxy could not start: $detail. Check that no other app is using ports 10808 or 8080, then stop and start again." else detail)
      }
      if (!isLifecycleCurrent(generation)) {
        closeTunnel()
        return
      }
      if (!markConnectedIfCurrent(generation, profileName)) {
        closeTunnel()
        return
      }
      scheduledStartRetryJob?.cancel(false)
      scheduledStartRetryJob = null
      scheduledStartAttempts = 0
      VpnRuntime.clearBreadcrumb(this)
      reconnectAttempts = 0
      recoveryAttempts = 0
      lastRecoveryAt = 0L
      cancelReconnect()
      updateNotification("$runtimeLabel connected · $profileName")
      startSampling()
    } catch (error: Throwable) {
      if (!isLifecycleCurrent(generation)) {
        closeTunnel()
        return
      }
      // Keep every Xray failure inside the worker boundary so the Activity remains alive.
      val keepBlockingTunnel = killSwitch && runtimeMode == "vpn" && tunnel != null && !stopRequested
      if (!keepBlockingTunnel) {
        closeTunnel()
        try { LibXray.resetDNS() } catch (_: Exception) { }
      }
      val message = if (keepBlockingTunnel) "Kill Switch active · traffic blocked until the VPN reconnects" else (error.message ?: "Unable to start the VPN core")
      VpnRuntime.markError(message)
      updateNotification(if (keepBlockingTunnel) "Kill Switch active · traffic blocked" else "Connection failed")
      if (!stopRequested && runtimeMode == "vpn" && autoNetworkSwitching && !hasUsableInternet()) {
        networkRecoveryPending = true
        networkTransitionActive = true
        VpnRuntime.addLog("warn", "Start failed while internet was unavailable; network recovery callback remains armed")
        updateNotification("Waiting for internet")
      }
      if (isLifecycleCurrent(generation) && startNextFallback(generation)) return
      if (autoReconnect && isLifecycleCurrent(generation)) scheduleReconnect(generation)
    }
  }

  /**
   * libXray stopXray is asynchronous on some Android builds. A rapid mode
   * switch can therefore leave 8080/10808 in TIME_WAIT or owned by the old
   * runtime while the new config is already being started. Retry only for a
   * listener/bind failure; never mask a real configuration or outbound error.
   */
  private fun runXrayWithPortRecovery(config: JSONObject, generation: Long): JSONObject {
    val payload = JSONObject().put("xrayJson", config.toString())
    var response = XrayInterop.invoke("runXray", payload)
    if (response.optBoolean("success", false)) return response
    val error = response.optString("error", "").lowercase()
    val bindFailure = error.contains("bind") || error.contains("listen") || error.contains("address already in use") || error.contains("failed to listen")
    if (!bindFailure) return response
    for (delay in longArrayOf(250L, 500L, 900L)) {
      if (!isLifecycleCurrent(generation)) return response
      try { XrayInterop.invoke("stopXray") } catch (_: Exception) { }
      if (!interruptibleDelay(delay)) return response
      response = XrayInterop.invoke("runXray", payload)
      if (response.optBoolean("success", false)) return response
    }
    return response
  }

  private fun establishTun(options: JSONObject): ParcelFileDescriptor {
    val dns = options.optString("dnsServer", "1.1.1.1")
    val backupDns = options.optString("backupDnsServer", "8.8.8.8")
    val mtu = options.optInt("mtu", 1500).coerceIn(1280, 9000)
    val useIpv4 = options.optBoolean("ipv4", true)
    val useIpv6 = options.optBoolean("ipv6", true)
    val strictLeakProtection = options.optBoolean("strictLeakProtection", true)
    if (!useIpv4 && !useIpv6) throw IllegalArgumentException("At least one IP stack must be enabled")
    val builder = Builder()
      .setSession("Baryo VPN")
      .setMtu(mtu)
      .addDnsServer(dns)
    if (backupDns.isNotBlank() && backupDns != dns) builder.addDnsServer(backupDns)
    if (useIpv4) builder.addAddress("10.8.0.2", 32).addRoute("0.0.0.0", 0)

    if (!strictLeakProtection && options.optBoolean("allowBypass", false)) builder.allowBypass()
    if (options.optBoolean("killSwitch", false)) builder.setBlocking(true)

    val appRoutingMode = options.optString("appRoutingMode", "all")
    val appPackages = options.optJSONArray("appPackages") ?: JSONArray()
    val ghostMode = options.optBoolean("ghostMode", false)
    val ghostBlockStun = options.optBoolean("ghostBlockStun", false)
    val webrtcPrivacyGuard = options.optBoolean("webrtcPrivacyGuard", false)
    if (appRoutingMode !in setOf("all", "allowlist", "denylist")) {
      throw IllegalArgumentException("Unsupported app routing mode: $appRoutingMode")
    }
    val requestedPackages = (0 until appPackages.length())
      .map { appPackages.optString(it).trim() }
      .filter { it.isNotEmpty() }
      .distinct()
    val packagePattern = Regex("^[A-Za-z][A-Za-z0-9_]*(\\.[A-Za-z0-9_]+)+$")
    val invalidPackages = requestedPackages.filter { packageName ->
      !packagePattern.matches(packageName) || runCatching { packageManager.getApplicationInfo(packageName, 0) }.isFailure
    }
    val validPackages = requestedPackages - invalidPackages.toSet()
    if (invalidPackages.isNotEmpty()) VpnRuntime.addLog("warn", "Ignored unavailable app package(s): ${invalidPackages.joinToString()}")
    VpnRuntime.addLog(
      "info",
      "VPN policy effective: mode=$appRoutingMode, packages=${requestedPackages.size}, valid=${validPackages.size}, ghost=$ghostMode, stunBlock=$ghostBlockStun, webrtcGuard=$webrtcPrivacyGuard, killSwitch=${options.optBoolean("killSwitch", false)}, strict=${options.optBoolean("strictLeakProtection", true)}",
    )
    if (appRoutingMode == "allowlist") {
      if (validPackages.isEmpty()) throw IllegalArgumentException("No selected installed apps are available for VPN allowlist mode")
      validPackages.forEach { packageName ->
        runCatching { builder.addAllowedApplication(packageName) }
          .getOrElse { throw IllegalArgumentException("Could not add $packageName to VPN allowlist", it) }
      }
      VpnRuntime.addLog("info", "VPN allowlist applied: ${validPackages.size} installed app(s)")
    } else if (appRoutingMode == "denylist") {
      validPackages.forEach { packageName ->
        runCatching { builder.addDisallowedApplication(packageName) }
          .getOrElse { throw IllegalArgumentException("Could not add $packageName to VPN denylist", it) }
      }
      VpnRuntime.addLog("info", "VPN denylist applied: ${validPackages.size} installed app(s)")
    }

    if (useIpv6) {
      builder
        .addAddress("fd42:4242:4242::2", 128)
        .addRoute("::", 0)
    }
    val descriptor = builder.establish() ?: throw IllegalStateException("Android did not establish the VPN interface")
    bindUnderlyingNetwork(selectUnderlyingNetwork())
    return descriptor
  }

  /** Keeps Android's VPN transport pinned to the real Wi-Fi/mobile network, never to the VPN itself. */
  private fun selectUnderlyingNetwork(): Network? {
    val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    fun isUnderlying(network: Network): Boolean {
      val capabilities = manager.getNetworkCapabilities(network) ?: return false
      return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
        !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
    }
    // During VPN handover Android may temporarily expose the VPN as activeNetwork
    // or return null. Prefer callback/active candidates, then scan all transports.
    val candidates = buildList {
      observedNetwork?.let(::add)
      manager.activeNetwork?.let(::add)
      addAll(manager.allNetworks.asList())
    }
    return candidates.distinct().firstOrNull(::isUnderlying)
  }

  private fun bindUnderlyingNetwork(network: Network?) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.LOLLIPOP) return
    if (boundUnderlyingNetwork == network) return
    runCatching {
      setUnderlyingNetworks(network?.let { arrayOf(it) })
      boundUnderlyingNetwork = network
    }.onFailure {
      VpnRuntime.addLog("warn", "Wi-Fi/mobile transport binding unavailable: ${it.message ?: "Android rejected the underlying network"}")
    }
  }

  private fun sampleTrafficOnce() {
    if (VpnRuntime.snapshot()["state"] != "connected") return
    val metricsRead = readProtectedTrafficMetrics()
    val xrayCounters = metricsRead.counters
    if (xrayCounters != null) {
      VpnRuntime.sampleTraffic(xrayCounters[0], xrayCounters[1], "xray-inbound", this)
    } else if (!trafficFallbackLogged) {
      VpnRuntime.addLog("warn", "Session traffic counters are unavailable: ${metricsRead.issue ?: "Xray did not return counters"}. Rates remain blank rather than showing device-wide totals.")
      trafficFallbackLogged = true
    }
    if (runtimeMode == "vpn" && gatewayPorts.isNotEmpty()) {
      VpnRuntime.sampleGatewayStats(
        configured = true,
        inboundCounters = metricsRead.inboundCounters,
        sockets = GatewaySocketSampler.sample(gatewayPorts),
      )
    } else {
      VpnRuntime.sampleGatewayStats(false, emptyMap(), GatewaySocketSnapshot(available = false))
    }
  }

  private fun startSampling() {
    smartPauseActive = false
    trafficJob?.cancel(true)
    networkRecoveryJob?.cancel(true)
    networkRecoveryPending = false
    healthFailures = 0
    dnsFailures = 0
    deferredRecoveryReason = null
    deferredDnsRecovery = false
    trafficFallbackLogged = false
    if (autoNetworkSwitching) registerNetworkCallback()
    // Keep live telemetry useful without competing with the VPN worker during
    // high-bandwidth playback. The tunnel itself is never throttled: this only
    // changes how often diagnostic counters are sampled and rendered. Respect
    // Android's system Battery Saver even when the in-app toggle is off.
    val lowPowerMode = batterySaverMode || isSystemPowerSaverEnabled()
    // Telemetry is not the tunnel itself. Keep the counters responsive even
    // in saver mode so the UI does not remain in MEASURING for several ticks.
    val trafficIntervalMs = if (lowPowerMode) 1500L else 1000L
    val networkInterval = if (lowPowerMode) 10L else NETWORK_WATCH_INTERVAL_SECONDS
    val healthInitial = if (lowPowerMode) 25L else HEALTH_CHECK_INITIAL_SECONDS
    val healthInterval = if (lowPowerMode) 30L else HEALTH_CHECK_INTERVAL_SECONDS
    // Do not make Home wait for the first fixed-delay tick. Xray may already
    // have counters immediately after startup, and a short retry covers the
    // small window while the local stats endpoint is becoming ready.
    sampler.execute {
      runScheduledSafely("Initial traffic sampler") {
        sampleTrafficOnce()
        if (VpnRuntime.snapshot()["trafficAvailable"] != true) {
          Thread.sleep(250L)
          sampleTrafficOnce()
        }
      }
    }
    trafficJob = sampler.scheduleWithFixedDelay({
      runScheduledSafely("Traffic sampler") {
        sampleTrafficOnce()
      }
    }, trafficIntervalMs, trafficIntervalMs, TimeUnit.MILLISECONDS)
    networkRecoveryJob = sampler.scheduleWithFixedDelay({
      runScheduledSafely("Network watcher") {
      if (stopRequested || runtimeMode != "vpn" || VpnRuntime.snapshot()["state"] != "connected" || networkRecoveryPending || hasActiveTransfer()) return@scheduleWithFixedDelay
      if (!hasUsableInternet()) {
        networkRecoveryPending = true
        networkTransitionActive = true
        VpnRuntime.addLog("warn", "Internet connection lost; preserving the active VPN snapshot while waiting for network recovery")
        updateNotification("Waiting for internet")
      }
      }
    }, networkInterval, networkInterval, TimeUnit.SECONDS)
    if (autoConnectionRecovery) {
      healthJob = sampler.scheduleWithFixedDelay({
        runScheduledSafely("Health scheduler") {
        if (stopRequested || runtimeMode != "vpn" || VpnRuntime.snapshot()["state"] != "connected" || networkTransitionActive || networkRecoveryPending || recoveryInProgress.get() || !healthCheckQueued.compareAndSet(false, true)) return@scheduleWithFixedDelay
        worker.execute {
          runCatching { runHealthCheck() }
            .onFailure { error -> VpnRuntime.addLog("error", "Health check recovered from ${error.javaClass.simpleName}") }
        }
        }
      }, healthInitial, healthInterval, TimeUnit.SECONDS)
    }
  }

  private fun isSystemPowerSaverEnabled(): Boolean = runCatching {
    val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP && powerManager.isPowerSaveMode
  }.getOrDefault(false)

  private fun runHealthCheck() {
    try {
      if (stopRequested || runtimeMode != "vpn" || VpnRuntime.snapshot()["state"] != "connected" || networkTransitionActive || networkRecoveryPending || recoveryInProgress.get()) return
      // Do not create competing HTTPS/DNS traffic while media is actively
      // arriving. A stalled path naturally becomes eligible again after the
      // active-transfer grace window expires, while healthy video playback is
      // left entirely alone by the recovery lane.
      if (hasActiveTransfer()) {
        healthFailures = 0
        dnsFailures = 0
        return
      }
      if (stabilityGuard && !hasActiveTransfer()) {
        deferredRecoveryReason?.let { reason ->
          deferredRecoveryReason = null
          requestRecovery("$reason (transfer settled)")
          return
        }
        if (deferredDnsRecovery) {
          deferredDnsRecovery = false
          requestDnsRecovery()
          return
        }
      }
      // At this point there has been no recent downstream activity, so the
      // bounded probe can safely validate a possibly stalled data path.
      // The health lane must use the same protected metrics socket as the live
      // sampler. An unprotected localhost request can be captured by the TUN,
      // look like a dead data path, and trigger a needless recovery during real
      // traffic.
      val metrics = readProtectedTrafficMetrics().counters
      val healthy = hasUsableInternet() && probeDataPath()
      if (metrics == null && !trafficFallbackLogged) {
        VpnRuntime.addLog("warn", "[STABILITY] Traffic counters unavailable; using HTTPS data-path result only")
        trafficFallbackLogged = true
      }
      healthFailures = if (healthy) 0 else healthFailures + 1
      if (healthFailures >= HEALTH_FAILURE_THRESHOLD) {
        healthFailures = 0
        requestRecovery("connection health check failed")
        return
      }
      // Do not use Android's InetAddress resolver as a proxy for Xray DNS.
      // It can wait for roughly three seconds and may resolve outside the
      // tunnel, causing false DNS failures and disruptive resolver mutation.
      // The protected HTTPS data-path probe above already exercises the real
      // application path, so a healthy path must be left untouched.
      dnsFailures = 0
    } finally {
      healthCheckQueued.set(false)
    }
  }

  private fun hasValidatedNetwork(): Boolean {
    val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = selectUnderlyingNetwork() ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
      (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) &&
      (Build.VERSION.SDK_INT < Build.VERSION_CODES.P || capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_SUSPENDED))
  }

  /**
   * Start eligibility must not depend on Google's validation probe. Captive
   * portals, carrier DNS and regional filtering can leave a usable Wi-Fi/mobile
   * path unvalidated even though Xray can connect through it. Data-path probes
   * remain responsible for post-connect health checks.
   */
  private fun hasUsableInternet(): Boolean {
    val network = selectUnderlyingNetwork() ?: return false
    val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    if (!capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) return false
    return Build.VERSION.SDK_INT < Build.VERSION_CODES.P || capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_SUSPENDED)
  }

  private fun probeUnderlyingNetwork(network: Network): Boolean {
    if (!probeUrl.startsWith("https://") && !probeUrl.startsWith("http://")) return false
    return try {
      ConnectivityProbe.run(
        probeUrl,
        probeExpectedStatus,
        FAST_NETWORK_PROBE_TIMEOUT_MS,
        openConnection = { target -> network.openConnection(target) as java.net.HttpURLConnection },
      ).success
    } catch (_: Throwable) {
      false
    }
  }

  private fun describeActiveNetwork(): String {
    val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = selectUnderlyingNetwork() ?: return "No underlying Wi-Fi or mobile network"
    val capabilities = manager.getNetworkCapabilities(network) ?: return "Unknown"
    val type = when {
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "Mobile"
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "Ethernet"
      capabilities.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH) -> "Bluetooth"
      else -> "Other"
    }
    val properties = manager.getLinkProperties(network)
    val ipv4 = properties?.linkAddresses?.any { it.address.address.size == 4 } == true
    val ipv6 = properties?.linkAddresses?.any { it.address.address.size == 16 && !it.address.isLinkLocalAddress } == true
    val validation = if (hasValidatedNetwork()) "validated" else "unvalidated"
    return "$type · $validation · ${if (ipv4) "IPv4" else "no IPv4"}/${if (ipv6) "IPv6" else "no IPv6"}"
  }

  private fun registerNetworkCallback() {
    if (networkCallbackRegistered) return
    val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    try {
      manager.registerDefaultNetworkCallback(networkCallback)
      networkCallbackRegistered = true
      observedNetwork = manager.activeNetwork
      observedNetworkLabel = describeActiveNetwork()
    } catch (error: Exception) {
      VpnRuntime.addLog("warn", "Auto Network Switching callback unavailable: ${error.message}")
    }
  }

  private fun unregisterNetworkCallback() {
    if (!networkCallbackRegistered) return
    val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    runCatching { manager.unregisterNetworkCallback(networkCallback) }
    networkCallbackRegistered = false
    observedNetwork = null
    observedNetworkLabel = "None"
    networkChangeJob?.cancel(false)
    networkChangeJob = null
  }

  /** Coalesces rapid Wi-Fi/mobile/capability callbacks into one evaluation. */
  private fun queueNetworkEvaluation(reason: String) {
    if (!autoNetworkSwitching || stopRequested || runtimeMode != "vpn") return
    networkChangeJob?.cancel(false)
    networkChangeJob = sampler.schedule({
      val runtimeState = VpnRuntime.snapshot()["state"] as? String
      if (stopRequested || runtimeState !in setOf("connected", "error", "connecting")) return@schedule
      val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val current = manager.activeNetwork
      val changed = current != observedNetwork
      latestNetworkHandle = current?.networkHandle ?: -1L
      if (changed) recoverySession.incrementAndGet()
      val previousLabel = observedNetworkLabel
      val currentLabel = describeActiveNetwork()
      observedNetwork = current
      observedNetworkLabel = currentLabel
      if (!hasUsableInternet()) {
        networkRecoveryPending = true
        networkTransitionActive = true
        updateNotification("Waiting for internet")
        VpnRuntime.addLog("warn", "Network changed: $previousLabel → $currentLabel; underlying internet path is not ready yet")
        return@schedule
      }
      networkTransitionActive = false
      val runtimeNeedsRecovery = runtimeState == "error" || runtimeState == "connecting"
      if (!networkRecoveryPending && !runtimeNeedsRecovery) {
        VpnRuntime.addLog("info", if (changed) "Network changed: $previousLabel → $currentLabel; VPN tunnel remains active" else "Network revalidated ($currentLabel); VPN tunnel remains active")
        return@schedule
      }
      networkRecoveryPending = true
      updateNotification("Recovering network connection")
      worker.execute { recoverAfterNetworkChange() }
    }, NETWORK_DEBOUNCE_MS, TimeUnit.MILLISECONDS)
  }

  private fun requestRecovery(reason: String) {
    if (stopRequested || !autoConnectionRecovery || networkTransitionActive || networkRecoveryPending) return
    if (hasActiveTransfer()) {
      if (stabilityGuard) {
        deferredRecoveryReason = reason
        VpnRuntime.addLog("info", "[STABILITY] Recovery deferred while traffic is active; it will resume after transfer settles")
      }
      return
    }
    if (!tryAcquireRecovery("AutoRecovery")) return
    val generation = lifecycleGeneration.get()
    val session = recoverySession.get()
    worker.execute {
      try {
        if (!recoveryStillValid(generation, session) || VpnRuntime.snapshot()["state"] != "connected") return@execute
        if (!hasUsableInternet()) {
          VpnRuntime.addLog("warn", "[AutoRecovery] Waiting for the underlying internet path before recovery")
          return@execute
        }
        VpnRuntime.addLog("warn", "[AutoRecovery] $reason; starting progressive recovery")
        val delay = 400L * (1L shl recoveryAttempts.coerceAtMost(3))
        if (!interruptibleDelay(delay) || !recoveryStillValid(generation, session)) return@execute
        if (hasUsableInternet() && probeDataPath()) {
          VpnRuntime.addLog("info", "[AutoRecovery] Recovery level 1 successful")
          recoveryAttempts = 0
          return@execute
        }
        recoveryAttempts += 1
        lastRecoveryAt = System.currentTimeMillis()
        if (recoveryAttempts > MAX_AUTO_RECOVERY_ATTEMPTS) {
          VpnRuntime.addLog("error", "[AutoRecovery] Retry limit reached; preserving current tunnel state")
          return@execute
        }
        val config = secureStore.get(KEY_ACTIVE_CONFIG) ?: return@execute
        val options = secureStore.get(KEY_ACTIVE_OPTIONS) ?: return@execute
        VpnRuntime.addLog("warn", "[AutoRecovery] Reinitializing the current VPN core")
        stopRuntime(clearPersisted = false, updateState = false)
        if (recoveryStillValid(generation, session)) startRuntime(config, options, generation)
      } finally {
        recoveryInProgress.set(false)
      }
    }
  }

  private fun readProtectedTrafficMetrics(): TrafficMetricsRead =
    synchronized(metricsReadLock) {
      XrayInterop.readTrafficMetrics(runtimeMode, ::protect)
    }

  /** Retained for explicit diagnostics only; never used for automatic repair. */
  private fun probeDns(): Boolean {
    val future: Future<Boolean> = try {
      dnsProbeExecutor.submit<Boolean> {
        runCatching { java.net.InetAddress.getAllByName("example.com").isNotEmpty() }.getOrDefault(false)
      }
    } catch (_: java.util.concurrent.RejectedExecutionException) {
      return false
    }
    return runCatching { future.get(DNS_PROBE_TIMEOUT_SECONDS, TimeUnit.SECONDS) }
      .getOrDefault(false)
      .also { if (!it) future.cancel(true) }
  }

  /** Proves the application data path; Connected/TUN state alone is never health success. */
  private fun probeDataPath(): Boolean {
    if (!probeUrl.startsWith("https://") && !probeUrl.startsWith("http://")) return false
    return try {
      val probe = ConnectivityProbe.run(
        probeUrl,
        probeExpectedStatus,
        DATA_PATH_PROBE_TIMEOUT_MS.toInt(),
        openConnection = { target -> target.openConnection() as java.net.HttpURLConnection },
      )
      val detail = "[STABILITY] Data-path probe ${if (probe.success) "HTTP ${probe.status} via ${probe.endpoint}" else "unavailable (${probe.error})"} in ${probe.elapsedMs}ms"
      VpnRuntime.addLog(if (probe.success) "info" else "warn", detail)
      probe.success
    } catch (error: Throwable) {
      // Connection resets and short-lived pipe closures are normal for a health
      // probe; they are not application errors and must not pollute Activity.
      VpnRuntime.addLog("info", "[STABILITY] Data-path probe unavailable: ${error.message ?: error.javaClass.simpleName}")
      false
    }
  }

  private fun tryAcquireRecovery(kind: String): Boolean {
    val now = System.currentTimeMillis()
    if (!recoveryInProgress.compareAndSet(false, true)) {
      VpnRuntime.addLog("info", "[$kind] Recovery already in progress")
      return false
    }
    if (now - lastRecoveryAt < RECOVERY_COOLDOWN_MS) {
      VpnRuntime.addLog("info", "[$kind] Recovery cooldown active")
      recoveryInProgress.set(false)
      return false
    }
    if (recoveryAttempts >= MAX_AUTO_RECOVERY_ATTEMPTS) {
      VpnRuntime.addLog("warn", "[$kind] Recovery retry limit reached")
      recoveryInProgress.set(false)
      return false
    }
    return true
  }

  /** Repairs only the resolver. The shared recovery lock prevents VPN recovery races. */
  private fun requestDnsRecovery() {
    if (stopRequested || !autoDnsRecovery || networkTransitionActive || networkRecoveryPending) return
    if (hasActiveTransfer()) {
      if (stabilityGuard) {
        deferredDnsRecovery = true
        VpnRuntime.addLog("info", "[STABILITY] DNS repair deferred while traffic is active; the tunnel remains untouched")
      }
      return
    }
    if (!tryAcquireRecovery("AutoDNS")) return
    worker.execute {
      try {
        if (stopRequested || VpnRuntime.snapshot()["state"] != "connected" || !hasUsableInternet()) return@execute
        VpnRuntime.addLog("warn", "[AutoDNS] DNS resolution failed; attempting DNS-only recovery")
        val options = secureStore.get(KEY_ACTIVE_OPTIONS)?.let { runCatching { JSONObject(it) }.getOrNull() } ?: return@execute
        val primary = options.optString("dnsServer", "1.1.1.1")
        val backup = options.optString("backupDnsServer", "8.8.8.8")
        val candidates = listOf(primary, backup).distinct()
        for ((index, candidate) in candidates.withIndex()) {
          if (stopRequested) return@execute
          if (index > 0) VpnRuntime.addLog("info", "[AutoDNS] Trying configured fallback resolver")
          runCatching { LibXray.setDNS(this, dnsEndpoint(candidate)) }
          if (!interruptibleDelay(DNS_RECHECK_DELAY_MS)) return@execute
          if (probeDns()) {
            VpnRuntime.addLog("info", "[AutoDNS] DNS recovery successful; VPN/TUN was kept alive")
            recoveryAttempts = 0
            lastRecoveryAt = System.currentTimeMillis()
            return@execute
          }
        }
        recoveryAttempts += 1
        lastRecoveryAt = System.currentTimeMillis()
        runCatching { LibXray.setDNS(this, dnsEndpoint(primary)) }
        VpnRuntime.addLog("warn", "[AutoDNS] DNS recovery failed; preserving the primary user resolver")
      } finally {
        recoveryInProgress.set(false)
      }
    }
  }

  /** A live transfer gets priority over automatic repairs to prevent download stalls. */
  private fun hasActiveTransfer(): Boolean {
    val snapshot = VpnRuntime.snapshot()
    val activeAt = (snapshot["activeTrafficAt"] as? Number)?.toLong() ?: 0L
    return activeAt > 0L && System.currentTimeMillis() - activeAt <= ACTIVE_TRANSFER_GRACE_MS
  }

  private fun recoverAfterNetworkChange() {
    val runtimeState = VpnRuntime.snapshot()["state"] as? String
    if (stopRequested || !autoNetworkSwitching || !networkRecoveryPending || runtimeState !in setOf("connected", "error", "connecting") || hasActiveTransfer()) return
    if (!tryAcquireRecovery("AutoNetworkSwitching")) return
    val generation = lifecycleGeneration.get()
    val session = recoverySession.incrementAndGet()
    try {
    if (!recoveryStillValid(generation, session) || !waitForUsableInternet(generation, session)) return
    val config = secureStore.get(KEY_ACTIVE_CONFIG) ?: return
    val options = secureStore.get(KEY_ACTIVE_OPTIONS) ?: return
    val network = selectUnderlyingNetwork() ?: return
    latestNetworkHandle = network.networkHandle
    bindUnderlyingNetwork(network)
    VpnRuntime.addLog("info", "Network restored; rebound VPN to ${describeActiveNetwork()}")
    if (!interruptibleDelay(NETWORK_PROBE_SETTLE_MS)) return
    if (!recoveryStillValid(generation, session)) return
    if (probeDataPath()) {
      networkRecoveryPending = false
      networkTransitionActive = false
      reconnectAttempts = 0
      recoveryAttempts = 0
      lastRecoveryAt = System.currentTimeMillis()
      VpnRuntime.addLog("info", "Network recovery succeeded without restarting the VPN core")
      updateNotification("VPN connected · network recovered")
      return
    }
    if (!recoveryStillValid(generation, session)) return
    VpnRuntime.addLog("warn", "Network rebind probe failed; performing one controlled VPN restart")
    stopRuntime(clearPersisted = false, updateState = false)
      if (recoveryStillValid(generation, session)) startRuntime(config, options, generation)
    if (recoveryStillValid(generation, session) && VpnRuntime.snapshot()["state"] == "connected") {
      networkRecoveryPending = false
      networkTransitionActive = false
      recoveryAttempts = 0
      lastRecoveryAt = System.currentTimeMillis()
      VpnRuntime.addLog("info", "Network recovery succeeded after one controlled restart")
    }
    } finally {
      recoveryInProgress.set(false)
    }
  }

  private fun recoveryStillValid(generation: Long, session: Long): Boolean =
    !stopRequested && lifecycleGeneration.get() == generation && recoverySession.get() == session

  /** Keeps stop and revoke responsive while recovery waits between probes. */
  private fun interruptibleDelay(milliseconds: Long): Boolean {
    var remaining = milliseconds
    while (remaining > 0L) {
      if (stopRequested || Thread.currentThread().isInterrupted) return false
      val slice = minOf(remaining, 100L)
      try {
        Thread.sleep(slice)
      } catch (_: InterruptedException) {
        Thread.currentThread().interrupt()
        return false
      }
      remaining -= slice
    }
    return !stopRequested && !Thread.currentThread().isInterrupted
  }

  private inline fun runScheduledSafely(label: String, block: () -> Unit) {
    try {
      block()
    } catch (error: Throwable) {
      if (!stopRequested) {
        VpnRuntime.addLog("error", "$label recovered from ${error.javaClass.simpleName}")
      }
    }
  }

  private fun waitForUsableInternet(generation: Long, session: Long): Boolean {
    repeat(NETWORK_VALIDATION_ATTEMPTS) {
      if (!recoveryStillValid(generation, session)) return false
      if (hasUsableInternet()) return true
      if (!interruptibleDelay(NETWORK_VALIDATION_RETRY_MS)) return false
    }
    VpnRuntime.addLog("warn", "Network recovery paused; the underlying internet path is not ready yet")
    updateNotification("Waiting for internet")
    return false
  }

  private fun scheduleReconnect(generation: Long) {
    if (!isLifecycleCurrent(generation) || secureStore.get(KEY_STOP_LATCH) == "true") return
    reconnectJob?.cancel(false)
    if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      VpnRuntime.addLog("error", "Connection stopped after $MAX_RECONNECT_ATTEMPTS failed recovery attempts")
      updateNotification("Connection stopped · tap Start to retry")
      if (!(killSwitch && runtimeMode == "vpn" && tunnel != null)) stopRuntime(clearPersisted = false)
      return
    }
    val delaySeconds = 2L shl reconnectAttempts.coerceAtMost(4)
    reconnectAttempts += 1
    VpnRuntime.addLog("warn", "Core stopped; retry $reconnectAttempts/$MAX_RECONNECT_ATTEMPTS in ${delaySeconds}s")
    reconnectJob = sampler.schedule({
      if (!isLifecycleCurrent(generation)) return@schedule
      val config = secureStore.get(KEY_ACTIVE_CONFIG) ?: return@schedule
      val options = secureStore.get(KEY_ACTIVE_OPTIONS) ?: return@schedule
      // Never run Xray/TUN startup on the scheduler thread. Queue it behind
      // the same worker used by ACTION_STOP, so Stop cannot race a retry.
      if (isLifecycleCurrent(generation) && secureStore.get(KEY_STOP_LATCH) != "true") {
        worker.execute {
          if (isLifecycleCurrent(generation) && secureStore.get(KEY_STOP_LATCH) != "true") {
            fallbackChain = runCatching { JSONArray(secureStore.get(KEY_ACTIVE_FALLBACK) ?: "[]") }.getOrDefault(JSONArray())
            startRuntime(config, options, generation)
          }
        }
      }
    }, delaySeconds, TimeUnit.SECONDS)
  }

  private fun cancelReconnect() {
    reconnectJob?.cancel(false)
    reconnectJob = null
  }

  /**
   * Scheduler alarms must tolerate a brief Android/network wake-up race.
   * Anti-Lag intentionally avoids generic reconnect loops, so the scheduler
   * gets its own small, bounded retry window while the app UI is closed.
   */
  private fun scheduleScheduledStartRetry(generation: Long) {
    if (!scheduledStart || !isLifecycleCurrent(generation) || scheduledStartRetryJob?.isDone == false) return
    scheduledStartAttempts += 1
    val attempt = scheduledStartAttempts
    scheduledStartRetryJob = sampler.schedule({
      if (!isLifecycleCurrent(generation) || !scheduledStart) return@schedule
      val config = secureStore.get(KEY_SCHEDULE_CONFIG) ?: secureStore.get(KEY_ACTIVE_CONFIG) ?: return@schedule
      val options = secureStore.get(KEY_SCHEDULE_OPTIONS) ?: secureStore.get(KEY_ACTIVE_OPTIONS) ?: return@schedule
      worker.execute {
        if (!isLifecycleCurrent(generation) || !scheduledStart || !startInProgress.compareAndSet(false, true)) return@execute
        try {
          VpnRuntime.addLog("info", "Scheduled VPN start retry $attempt; waiting for Android/network readiness")
          startRuntime(config, options, generation)
        } finally {
          startInProgress.set(false)
          if (scheduledStart && isLifecycleCurrent(generation) && VpnRuntime.snapshot()["state"] != "connected") {
            scheduleScheduledStartRetry(generation)
          }
        }
      }
    }, SCHEDULED_START_RETRY_DELAY_SECONDS, TimeUnit.SECONDS)
  }

  /** Called only after a startRuntime exception; tests and pings never invoke this path. */
  private fun startNextFallback(generation: Long): Boolean {
    while (fallbackChain.length() > 0) {
      if (!isLifecycleCurrent(generation)) return false
      val candidate = fallbackChain.optJSONObject(0)
      fallbackChain.remove(0)
      secureStore.put(KEY_ACTIVE_FALLBACK, fallbackChain.toString())
      val config = candidate?.optString("config").orEmpty()
      val options = candidate?.optString("options").orEmpty()
      if (config.isBlank() || options.isBlank()) continue
      VpnRuntime.addLog("warn", "Primary runtime failed; trying the next configured fallback profile")
      secureStore.put(KEY_ACTIVE_CONFIG, config)
      secureStore.put(KEY_ACTIVE_OPTIONS, options)
      startRuntime(config, options, generation)
      return true
    }
    return false
  }

  private fun enqueueExplicitStopCleanup() {
    val task = Runnable {
      try {
        runCatching { secureStore.put(KEY_STOP_LATCH, "true") }
        runCatching {
          secureStore.put(
            KEY_STOPPED_START_TOKEN,
            secureStore.get(KEY_ACTIVE_START_TOKEN).orEmpty(),
          )
        }
        cancelReconnect()

        // Queue serialized cleanup before invoking the potentially blocking JNI
        // stop call. This also wakes a start already running on the worker.
        val cleanup = runCatching {
          worker.submit {
            stopRuntime(
              clearPersisted = true,
              updateState = false,
              stopXrayCore = false,
              stopService = false,
            )
          }
        }.getOrNull()

        runCatching { XrayInterop.invoke("stopXray") }
          .onFailure { VpnRuntime.addLog("warn", "libXray stop signal failed after the TUN was closed") }

        if (cleanup != null) {
          runCatching { cleanup.get() }
            .onFailure { VpnRuntime.addLog("warn", "VPN cleanup did not finish cleanly") }
        } else {
          runCatching {
            stopRuntime(
              clearPersisted = true,
              updateState = false,
              stopXrayCore = false,
              stopService = false,
            )
          }
        }
      } finally {
        mainHandler.post {
          VpnRuntime.markDisconnected()
          explicitStopPending = false
          stopSelf()
        }
      }
    }

    try {
      stopSignalExecutor.execute(task)
    } catch (_: java.util.concurrent.RejectedExecutionException) {
      Thread(task, "BaryoVpnStopSignalFallback").apply { isDaemon = true }.start()
    }
  }

  private fun stopRuntime(
    clearPersisted: Boolean,
    updateState: Boolean = true,
    stopXrayCore: Boolean = true,
    stopService: Boolean = true,
  ) {
    startTimeoutJob?.cancel(false)
    startTimeoutJob = null
    trafficJob?.cancel(true)
    trafficJob = null
    gatewayPorts = emptySet()
    networkRecoveryJob?.cancel(true)
    networkRecoveryJob = null
    healthJob?.cancel(true)
    healthJob = null
    unregisterNetworkCallback()
    networkTransitionActive = false
    networkRecoveryPending = false
    if (stopXrayCore) try { XrayInterop.invoke("stopXray") } catch (_: Exception) { }
    try { LibXray.resetDNS() } catch (_: Exception) { }
    // Flush the final bounded traffic batch before the service and TUN disappear.
    VpnRuntime.flushTrafficTotals(this)
    runCatching { setUnderlyingNetworks(null) }
    boundUnderlyingNetwork = null
    closeTunnel()
    if (clearPersisted) {
      secureStore.delete(KEY_ACTIVE_CONFIG)
      secureStore.delete(KEY_ACTIVE_OPTIONS)
      secureStore.delete(KEY_ACTIVE_FALLBACK)
      // Keep KEY_STOP_LATCH after teardown. An old queued ACTION_CONNECT or a
      // service redelivery must remain blocked until the user explicitly taps
      // Start, which is the only path that clears the latch.
    }
    if (updateState) VpnRuntime.markDisconnected()
    if (clearPersisted && stopService) {
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
    }
  }

  private fun isGenerationCurrent(generation: Long): Boolean =
    lifecycleGeneration.get() == generation

  private fun isLifecycleCurrent(generation: Long): Boolean =
    !stopRequested && isGenerationCurrent(generation)

  private fun publishTunnel(descriptor: ParcelFileDescriptor, generation: Long): Boolean {
    val accepted = synchronized(lifecycleLock) {
      if (stopRequested || lifecycleGeneration.get() != generation) false
      else {
        tunnel = descriptor
        true
      }
    }
    if (!accepted) runCatching { descriptor.close() }
    return accepted
  }

  private fun markConnectedIfCurrent(generation: Long, profileName: String): Boolean =
    synchronized(lifecycleLock) {
      if (stopRequested || lifecycleGeneration.get() != generation) false
      else {
        VpnRuntime.markConnected(profileName, "xray-inbound", this)
        true
      }
    }

  private fun closeTunnel() {
    synchronized(lifecycleLock) { closeTunnelLocked() }
  }

  private fun closeTunnelLocked() {
    try { tunnel?.close() } catch (_: Exception) { }
    tunnel = null
  }

  private fun networkAllowed(policy: String): Boolean {
    if (policy == "all" || policy == "manual") return true
    val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val network = selectUnderlyingNetwork() ?: return false
    val capabilities = manager.getNetworkCapabilities(network) ?: return false
    return when (policy) {
      "wifi-only" -> capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
      "mobile-only" -> capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
      else -> true
    }
  }

  private fun dnsEndpoint(server: String): String {
    return when {
      server.startsWith("[") && server.contains("]:" ) -> server
      server.contains(":") && server.count { it == ':' } == 1 -> server
      server.contains(":") -> "[$server]:53"
      else -> "$server:53"
    }
  }

  override fun protectFd(fd: Long): Boolean = protect(fd.toInt())

  override fun onRevoke() {
    stopRequested = true
    lifecycleGeneration.incrementAndGet()
    recoverySession.incrementAndGet()
    cancelReconnect()
    runCatching { worker.execute { stopRuntime(clearPersisted = true) } }
      .onFailure { runCatching { stopRuntime(clearPersisted = true) } }
    super.onRevoke()
  }

  override fun onDestroy() {
    // Do not touch the encrypted store on Android's service/main thread.
    // Keystore I/O can block long enough to trigger an ANR on slower devices.
    val wasRunning = !stopRequested && VpnRuntime.isActive()
    // Invalidate every queued recovery before cleanup. Persisted configuration is
    // intentionally retained so Android may later restore the protected service.
    stopRequested = true
    lifecycleGeneration.incrementAndGet()
    recoverySession.incrementAndGet()
    cancelReconnect()
    startTimeoutJob?.cancel(false)
    startTimeoutJob = null
    scheduledStartRetryJob?.cancel(false)
    scheduledStartRetryJob = null
    trafficJob?.cancel(true)
    trafficJob = null
    networkRecoveryJob?.cancel(true)
    networkRecoveryJob = null
    healthJob?.cancel(true)
    healthJob = null
    networkChangeJob?.cancel(false)
    networkChangeJob = null
    unregisterNetworkCallback()
    runCatching {
      worker.execute {
        if (wasRunning && secureStore.get(KEY_ACTIVE_CONFIG) != null) {
          VpnRuntime.addLog("warn", "Android is recreating the protected VPN service")
        }
        stopRuntime(clearPersisted = false)
      }
    }
      .onFailure { runCatching { stopRuntime(clearPersisted = false) } }
    worker.shutdown()
    stopSignalExecutor.shutdown()
    sampler.shutdown()
    dnsProbeExecutor.shutdownNow()
    super.onDestroy()
  }

  /**
   * Android 12+ may reject foreground promotion when a service was started
   * from a restricted background state or when the device rejects its FGS
   * declaration. Keep that platform exception inside the service boundary so
   * a denied start becomes a recoverable VPN error instead of a process crash.
   */
  private fun tryEnterForeground(content: String): Boolean = runCatching {
    startForeground(NOTIFICATION_ID, notification(content))
    true
  }.getOrElse { error ->
    VpnRuntime.persistBreadcrumb(this, "foreground-start-failed", error.message ?: error.javaClass.simpleName)
    VpnRuntime.addLog("error", "Android rejected VPN foreground service start: ${error.message ?: error.javaClass.simpleName}")
    false
  }

  private fun notification(content: String): Notification {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Baryo VPN connection", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Live VPN connection and protection status"
          setShowBadge(false)
        },
      )
    }
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
    val pendingIntent = PendingIntent.getActivity(
      this,
      0,
      launchIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
    val stopServiceIntent = Intent(this, BaryoVpnService::class.java).apply {
      action = ACTION_STOP
      setPackage(packageName)
    }
    val stopIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      PendingIntent.getForegroundService(
        this,
        1,
        stopServiceIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    } else {
      PendingIntent.getService(
        this,
        1,
        stopServiceIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }
    return builder
      .setSmallIcon(android.R.drawable.stat_sys_warning)
      .setColor(0xFF635BFF.toInt())
      .setContentTitle("Baryo VPN")
      .setContentText(content)
      .setStyle(NotificationCompat.BigTextStyle().bigText(content))
      .setContentIntent(pendingIntent)
      .setCategory(Notification.CATEGORY_SERVICE)
      .setOnlyAlertOnce(true)
      .addAction(0, "Stop", stopIntent)
      .setOngoing(true)
      .build()
  }

  private fun updateNotification(content: String) {
    runCatching {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.notify(NOTIFICATION_ID, notification(content))
    }.onFailure { error ->
      VpnRuntime.addLog("warn", "Notification update skipped safely: ${error.javaClass.simpleName}")
    }
  }

  companion object {
    const val ACTION_CONNECT = "expo.modules.baryovpnnative.CONNECT"
    const val ACTION_STOP = "expo.modules.baryovpnnative.STOP"
    const val ACTION_SCHEDULE_ON = "expo.modules.baryovpnnative.SCHEDULE_ON"
    const val ACTION_SCHEDULE_OFF = "expo.modules.baryovpnnative.SCHEDULE_OFF"
    const val ACTION_SMART_PAUSE_START = "expo.modules.baryovpnnative.SMART_PAUSE_START"
    const val ACTION_SMART_PAUSE_RESUME = "expo.modules.baryovpnnative.SMART_PAUSE_RESUME"
    const val EXTRA_XRAY_CONFIG = "xrayConfig"
    const val EXTRA_OPTIONS = "options"
    const val EXTRA_FALLBACK_CHAIN = "fallbackChain"
    const val EXTRA_EXPLICIT_START = "explicitStart"
    const val EXTRA_START_TOKEN = "startToken"
    const val KEY_ACTIVE_CONFIG = "active.config"
    const val KEY_ACTIVE_OPTIONS = "active.options"
    const val KEY_ACTIVE_FALLBACK = "active.fallback"
    const val KEY_STOP_LATCH = "stop.latch"
    const val KEY_ACTIVE_START_TOKEN = "active.start.token"
    const val KEY_STOPPED_START_TOKEN = "stopped.start.token"
    const val KEY_BOOT_CONFIG = "boot.config"
    const val KEY_BOOT_OPTIONS = "boot.options"
    const val KEY_BOOT_ENABLED = "boot.enabled"
    const val KEY_SCHEDULE_CONFIG = "schedule.config"
    const val KEY_SCHEDULE_OPTIONS = "schedule.options"
    const val KEY_SCHEDULE_ON_MINUTES = "schedule.on.minutes"
    const val KEY_SCHEDULE_OFF_MINUTES = "schedule.off.minutes"
    private const val MAX_RECONNECT_ATTEMPTS = 5
    // The OFF alarm is the stop boundary. Do not give up after a short fixed
    // number of attempts while Android is still waking the network.
    private const val SCHEDULED_START_RETRY_DELAY_SECONDS = 15L
    private const val NETWORK_DEBOUNCE_MS = 1500L
    private const val HEALTH_CHECK_INITIAL_SECONDS = 12L
    private const val HEALTH_CHECK_INTERVAL_SECONDS = 15L
    private const val TRAFFIC_SAMPLE_INTERVAL_SECONDS = 2L
    private const val NETWORK_WATCH_INTERVAL_SECONDS = 5L
    // Require consecutive failures so a filtered probe or a short mobile handover
    // cannot restart a healthy tunnel. Recovery remains bounded by cooldown and
    // MAX_AUTO_RECOVERY_ATTEMPTS.
    private const val HEALTH_FAILURE_THRESHOLD = 3
    private const val DNS_FAILURE_THRESHOLD = 3
    private const val DNS_PROBE_TIMEOUT_SECONDS = 1L
    private const val DNS_RECHECK_DELAY_MS = 250L
    private const val ACTIVE_TRANSFER_GRACE_MS = 20_000L
    private const val RECOVERY_COOLDOWN_MS = 30_000L
    private const val MAX_AUTO_RECOVERY_ATTEMPTS = 5
    private const val DATA_PATH_PROBE_TIMEOUT_MS = 5_000L
    private const val NETWORK_PROBE_SETTLE_MS = 1_500L
    private const val NETWORK_VALIDATION_RETRY_MS = 1_000L
    private const val NETWORK_VALIDATION_ATTEMPTS = 3
    private const val FAST_NETWORK_PROBE_TIMEOUT_MS = 1_500
    private const val START_TIMEOUT_SECONDS = 20L
    private const val CHANNEL_ID = "baryo_vpn_status"
    private const val NOTIFICATION_ID = 7342
  }
}
