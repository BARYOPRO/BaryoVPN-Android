package expo.modules.baryovpnnative

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build

class BaryoBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val supportedActions = setOf(
      Intent.ACTION_BOOT_COMPLETED,
      Intent.ACTION_USER_UNLOCKED,
      Intent.ACTION_MY_PACKAGE_REPLACED,
      Intent.ACTION_TIME_CHANGED,
      Intent.ACTION_TIMEZONE_CHANGED,
      Intent.ACTION_DATE_CHANGED,
      "com.htc.intent.action.QUICKBOOT_POWERON",
      "com.huawei.intent.action.QUICKBOOT_POWERON",
    )
    if (intent.action !in supportedActions) return
    val store = SecureConfigStore(context)
    if (SmartPauseController.reconcile(context)) return
    // Re-register both alarms and immediately align the VPN with the new
    // local-time window. If scheduling is invalid or exact-alarm permission
    // was revoked, reconcileCurrentWindow disables the incomplete schedule.
    // A boot/manual-start path may continue only after that failure is handled.
    if (ScheduleController.reconcileCurrentWindow(context)) return
    if (store.get(BaryoVpnService.KEY_STOP_LATCH) == "true") return
    if (store.get(BaryoVpnService.KEY_BOOT_ENABLED) != "true") return
    val config = store.get(BaryoVpnService.KEY_BOOT_CONFIG)
    val options = store.get(BaryoVpnService.KEY_BOOT_OPTIONS)
    if (config.isNullOrBlank() || options.isNullOrBlank()) {
      VpnRuntime.addLog("warn", "Start on boot is enabled but no valid saved profile is available")
      return
    }
    val serviceIntent = Intent(context, BaryoVpnService::class.java).apply {
      action = BaryoVpnService.ACTION_CONNECT
      putExtra(BaryoVpnService.EXTRA_XRAY_CONFIG, config)
      putExtra(BaryoVpnService.EXTRA_OPTIONS, options)
    }
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(serviceIntent)
      else context.startService(serviceIntent)
    } catch (error: Exception) {
      VpnRuntime.addLog("error", "Android blocked Start on boot: ${error.javaClass.simpleName}")
    }
  }
}
