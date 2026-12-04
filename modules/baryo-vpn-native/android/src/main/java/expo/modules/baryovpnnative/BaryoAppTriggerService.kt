package expo.modules.baryovpnnative

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.usage.UsageStats
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * User-opt-in foreground controller for App Trigger mode.
 * Android's VpnService allow/deny lists control traffic routing, while this
 * controller controls whether the tunnel exists at all based on the foreground app.
 */
class BaryoAppTriggerService : android.app.Service() {
  private val executor = Executors.newSingleThreadScheduledExecutor()
  private var monitor: ScheduledFuture<*>? = null
  private var config: String? = null
  private var options: String? = null
  private var vpnStarted = false
  private var foregroundReady = false
  private val store by lazy { SecureConfigStore(this) }

  override fun onCreate() {
    super.onCreate()
    createChannel()
    foregroundReady = runCatching {
      startForeground(NOTIFICATION_ID, notification("Waiting for a selected app"))
      true
    }.getOrElse { error ->
      VpnRuntime.persistBreadcrumb(
        this,
        "app-trigger-foreground-start-failed",
        error.message ?: error.javaClass.simpleName,
      )
      VpnRuntime.addLog(
        "error",
        "Android rejected App Trigger foreground start: ${error.message ?: error.javaClass.simpleName}",
      )
      stopSelf()
      false
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (!foregroundReady) return START_NOT_STICKY
    when (intent?.action) {
      ACTION_STOP -> {
        stopMonitoring(stopVpn = true)
        return START_NOT_STICKY
      }
      ACTION_CONFIGURE -> {
        config = intent.getStringExtra(EXTRA_CONFIG)
        options = intent.getStringExtra(EXTRA_OPTIONS)
        store.put(KEY_ENABLED, "true")
        startMonitoring()
      }
      else -> {
        config = config ?: store.get(KEY_CONFIG)
        options = options ?: store.get(KEY_OPTIONS)
        if (config.isNullOrBlank() || options.isNullOrBlank()) {
          stopSelf()
          return START_NOT_STICKY
        }
        startMonitoring()
      }
    }
    return START_STICKY
  }

  private fun startMonitoring() {
    val configValue = config?.takeIf { it.isNotBlank() } ?: return
    val optionsValue = options?.takeIf { it.isNotBlank() } ?: return
    store.put(KEY_CONFIG, configValue)
    store.put(KEY_OPTIONS, optionsValue)
    monitor?.cancel(false)
    val saverMode = runCatching { JSONObject(optionsValue).optBoolean("batterySaverMode", true) }.getOrDefault(true)
    val pollMs = if (saverMode) BATTERY_SAVER_POLL_MS else POLL_MS
    monitor = executor.scheduleAtFixedRate({ evaluate(configValue, optionsValue) }, 0, pollMs, TimeUnit.MILLISECONDS)
    updateNotification("Waiting for a selected app")
  }

  private fun evaluate(configValue: String, optionsValue: String) {
    runCatching { evaluateUnsafe(configValue, optionsValue) }
      .onFailure { error ->
        VpnRuntime.addLog("error", "App Trigger monitoring recovered from ${error.javaClass.simpleName}")
        updateNotification("App Trigger temporarily unavailable")
      }
  }

  private fun evaluateUnsafe(configValue: String, optionsValue: String) {
    if (!hasUsageAccess()) {
      updateNotification("Usage Access permission required")
      return
    }
    val optionsJson = runCatching { JSONObject(optionsValue) }.getOrNull() ?: return
    val selected = readPackages(optionsJson.optJSONArray("appPackages"))
    if (optionsJson.optString("appRoutingMode", "all") != "allowlist" || selected.isEmpty()) {
      updateNotification("Select at least one app for App Trigger")
      return
    }
    val foreground = foregroundPackage()
    val target = foreground != null && selected.contains(foreground)
    val runtimeState = VpnRuntime.snapshot()["state"] as? String
    val runtimeActive = runtimeState == "connected" || runtimeState == "connecting"
    if (target) {
      // A manual Start may have happened while the trigger service was alive.
      // Adopt that runtime instead of issuing a competing Start request.
      if (runtimeActive) vpnStarted = true
      if (!vpnStarted && VpnService.prepare(this) == null) {
        val connect = Intent(this, BaryoVpnService::class.java).apply {
          action = BaryoVpnService.ACTION_CONNECT
          putExtra(BaryoVpnService.EXTRA_EXPLICIT_START, true)
          putExtra(BaryoVpnService.EXTRA_START_TOKEN, UUID.randomUUID().toString())
          putExtra(BaryoVpnService.EXTRA_XRAY_CONFIG, configValue)
          putExtra(BaryoVpnService.EXTRA_OPTIONS, optionsValue)
          putExtra(BaryoVpnService.EXTRA_FALLBACK_CHAIN, "[]")
        }
        runCatching {
          if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(connect) else startService(connect)
          vpnStarted = true
          updateNotification("VPN active · ${foreground.substringAfterLast('.')}")
          VpnRuntime.addLog("info", "App Trigger started VPN for $foreground")
        }
      }
    } else if (vpnStarted || runtimeActive) {
      runCatching { startService(Intent(this, BaryoVpnService::class.java).apply { action = BaryoVpnService.ACTION_STOP }) }
      vpnStarted = false
      updateNotification("Waiting for a selected app")
      VpnRuntime.addLog("info", "App Trigger stopped VPN immediately outside selected apps (including manual runtime)")
    }
  }

  private fun foregroundPackage(): String? {
    val manager = getSystemService(Context.USAGE_STATS_SERVICE) as UsageStatsManager
    val end = System.currentTimeMillis()
    val events = manager.queryEvents(end - 120_000L, end)
    val event = android.app.usage.UsageEvents.Event()
    var current: String? = null
    while (events.hasNextEvent()) {
      events.getNextEvent(event)
      if (event.eventType == android.app.usage.UsageEvents.Event.ACTIVITY_RESUMED ||
        event.eventType == android.app.usage.UsageEvents.Event.MOVE_TO_FOREGROUND) {
        current = event.packageName
      }
    }
    return current?.takeIf { it != packageName }
  }

  private fun hasUsageAccess(): Boolean {
    val manager = getSystemService(Context.APP_OPS_SERVICE) as android.app.AppOpsManager
    val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      manager.unsafeCheckOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), packageName)
    } else {
      @Suppress("DEPRECATION") manager.checkOpNoThrow(android.app.AppOpsManager.OPSTR_GET_USAGE_STATS, android.os.Process.myUid(), packageName)
    }
    return mode == android.app.AppOpsManager.MODE_ALLOWED
  }

  private fun readPackages(array: JSONArray?): Set<String> = buildSet {
    if (array != null) for (index in 0 until array.length()) array.optString(index).trim().takeIf { it.isNotEmpty() }?.let(::add)
  }

  private fun stopMonitoring(stopVpn: Boolean) {
    monitor?.cancel(true)
    monitor = null
    if (stopVpn) runCatching { startService(Intent(this, BaryoVpnService::class.java).apply { action = BaryoVpnService.ACTION_STOP }) }
    vpnStarted = false
    store.delete(KEY_ENABLED)
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun createChannel() {
    runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel(CHANNEL_ID, "Baryo App Trigger", NotificationManager.IMPORTANCE_LOW))
      }
    }.onFailure { error -> VpnRuntime.addLog("warn", "App Trigger channel setup skipped safely: ${error.javaClass.simpleName}") }
  }

  private fun notification(content: String): Notification {
    val launch = packageManager.getLaunchIntentForPackage(packageName)
    val pending = PendingIntent.getActivity(this, 20, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
      .setContentTitle("Baryo App Trigger")
      .setContentText(content)
      .setContentIntent(pending)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .build()
  }

  private fun updateNotification(content: String) {
    runCatching {
      getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, notification(content))
    }.onFailure { error ->
      VpnRuntime.addLog("warn", "App Trigger notification skipped safely: ${error.javaClass.simpleName}")
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    monitor?.cancel(true)
    executor.shutdownNow()
    super.onDestroy()
  }

  companion object {
    const val ACTION_CONFIGURE = "expo.modules.baryovpnnative.APP_TRIGGER_CONFIGURE"
    const val ACTION_STOP = "expo.modules.baryovpnnative.APP_TRIGGER_STOP"
    const val EXTRA_CONFIG = "xrayConfig"
    const val EXTRA_OPTIONS = "options"
    const val KEY_ENABLED = "app.trigger.enabled"
    const val KEY_CONFIG = "app.trigger.config"
    const val KEY_OPTIONS = "app.trigger.options"
    private const val CHANNEL_ID = "baryo_app_trigger"
    private const val NOTIFICATION_ID = 7343
    // App Trigger is opt-in. It remains responsive in normal mode, while the
    // battery-aware profile avoids frequent UsageStats queries when idle.
    private const val POLL_MS = 2000L
    private const val BATTERY_SAVER_POLL_MS = 5000L
  }
}
