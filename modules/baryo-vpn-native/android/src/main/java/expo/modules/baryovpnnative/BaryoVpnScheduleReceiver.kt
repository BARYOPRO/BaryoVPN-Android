package expo.modules.baryovpnnative

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import java.util.Calendar

/** Receives daily on/off alarms and keeps scheduling independent from the JS app. */
class BaryoVpnScheduleReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent?) {
    runCatching {
      val action = intent?.action
      if (action == ACTION_SMART_PAUSE_RESUME) {
        SmartPauseController.resume(context)
        return@runCatching
      }
      if (action !in setOf(ACTION_SCHEDULE_ON, ACTION_SCHEDULE_OFF)) return@runCatching
      val retryCount = intent?.getIntExtra(EXTRA_RETRY_COUNT, 0) ?: 0

      val store = SecureConfigStore(context)
      if (store.get(KEY_SCHEDULE_ENABLED) != "true") return@runCatching

      // A delayed alarm must never apply the opposite side of the current window.
      // This protects against inexact delivery, OEM alarm batching and a device
      // waking after the configured boundary.
      val withinWindow = ScheduleController.isWithinCurrentWindow(context)
      if (action == ACTION_SCHEDULE_ON && !withinWindow) {
        VpnRuntime.addLog("warn", "Ignoring a late VPN schedule ON alarm outside the protected window")
        ScheduleController.scheduleNext(context)
        return@runCatching
      }
      if (action == ACTION_SCHEDULE_OFF && withinWindow) {
        VpnRuntime.addLog("warn", "Ignoring a late VPN schedule OFF alarm inside the protected window")
        ScheduleController.scheduleNext(context)
        return@runCatching
      }

      if (action == ACTION_SCHEDULE_OFF) {
        VpnRuntime.addLog("info", "Daily VPN schedule: protected window ended; VPN paused")
        val serviceIntent = Intent(context, BaryoVpnService::class.java).apply {
          this.action = BaryoVpnService.ACTION_SCHEDULE_OFF
        }
        val started = runCatching { context.startForegroundServiceCompat(serviceIntent) }
          .onFailure {
            VpnRuntime.addLog("error", "VPN schedule could not stop the Android service: ${it.javaClass.simpleName}")
          }.isSuccess
        if (started) ScheduleController.scheduleNext(context)
        else ScheduleController.scheduleServiceRetry(context, ACTION_SCHEDULE_OFF, retryCount)
        return@runCatching
      }

      val serviceIntent = Intent(context, BaryoVpnService::class.java).apply {
        this.action = BaryoVpnService.ACTION_SCHEDULE_ON
        putExtra(BaryoVpnService.EXTRA_XRAY_CONFIG, store.get(BaryoVpnService.KEY_SCHEDULE_CONFIG))
        putExtra(BaryoVpnService.EXTRA_OPTIONS, store.get(BaryoVpnService.KEY_SCHEDULE_OPTIONS))
      }
      val started = runCatching { context.startForegroundServiceCompat(serviceIntent) }
        .onFailure {
          VpnRuntime.addLog("error", "VPN schedule could not start the Android service: ${it.javaClass.simpleName}")
        }.isSuccess
      if (started) ScheduleController.scheduleNext(context)
      else ScheduleController.scheduleServiceRetry(context, ACTION_SCHEDULE_ON, retryCount)
    }.onFailure {
      // BroadcastReceiver exceptions can kill the process and, on some OEMs,
      // repeatedly redeliver the same alarm. Convert every unexpected failure
      // into a logged, disabled schedule instead.
      VpnRuntime.addLog("error", "VPN schedule receiver failed safely: ${it.javaClass.simpleName}")
      ScheduleController.disableAfterFailure(context, "receiver exception")
    }
  }

  companion object {
    const val ACTION_SCHEDULE_ON = "expo.modules.baryovpnnative.SCHEDULE_ALARM_ON"
    const val ACTION_SCHEDULE_OFF = "expo.modules.baryovpnnative.SCHEDULE_ALARM_OFF"
    const val ACTION_SMART_PAUSE_RESUME = "expo.modules.baryovpnnative.SMART_PAUSE_RESUME"
    const val ACTION_SMART_PAUSE_START = "expo.modules.baryovpnnative.SMART_PAUSE_START"
    const val KEY_SCHEDULE_ENABLED = "schedule.enabled"
    const val KEY_SMART_PAUSE_RESUME_AT = "smart.pause.resume.at"
    const val KEY_SMART_PAUSE_CONFIG = "smart.pause.config"
    const val KEY_SMART_PAUSE_OPTIONS = "smart.pause.options"
    const val EXTRA_RETRY_COUNT = "scheduleRetryCount"
  }
}

object SmartPauseController {
  private const val REQUEST = 7399

  fun configure(context: Context, resumeAt: Long, config: String, options: String) {
    require(resumeAt > System.currentTimeMillis()) { "Smart Pause resume time must be in the future" }
    require(ScheduleController.canScheduleExactAlarms(context)) {
      "Exact alarm permission is required for Smart Pause. Allow Alarms & reminders for Baryo VPN, then try again."
    }
    val store = SecureConfigStore(context)
    cancelAlarm(context)
    store.put(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_RESUME_AT, resumeAt.toString())
    store.put(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_CONFIG, config)
    store.put(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_OPTIONS, options)
    try {
      val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        ?: error("Android AlarmManager is unavailable")
      val intent = Intent(context, BaryoVpnScheduleReceiver::class.java).setAction(BaryoVpnScheduleReceiver.ACTION_SMART_PAUSE_RESUME)
      val pending = PendingIntent.getBroadcast(context, REQUEST, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val showIntent = launchIntent?.let {
        PendingIntent.getActivity(context, REQUEST + 10000, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
      }
      if (showIntent != null) alarm.setAlarmClock(AlarmManager.AlarmClockInfo(resumeAt, showIntent), pending)
      else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, resumeAt, pending)
      else alarm.setExact(AlarmManager.RTC_WAKEUP, resumeAt, pending)
      val pauseIntent = Intent(context, BaryoVpnService::class.java).setAction(BaryoVpnService.ACTION_SMART_PAUSE_START)
      context.startForegroundServiceCompat(pauseIntent)
      VpnRuntime.addLog("info", "Smart Pause resume alarm armed for $resumeAt")
    } catch (error: Throwable) {
      disable(context)
      throw error
    }
  }

  fun disable(context: Context) {
    cancelAlarm(context)
    val store = SecureConfigStore(context)
    store.delete(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_RESUME_AT)
    store.delete(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_CONFIG)
    store.delete(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_OPTIONS)
  }

  /** Cancel a live pause and immediately hand the saved runtime back to the service. */
  fun cancel(context: Context) {
    val store = SecureConfigStore(context)
    val resumeAt = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_RESUME_AT)
      ?.toLongOrNull() ?: 0L
    val config = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_CONFIG)
    val options = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_OPTIONS)
    disable(context)
    if (resumeAt <= 0L || config.isNullOrBlank() || options.isNullOrBlank()) return
    val serviceIntent = Intent(context, BaryoVpnService::class.java).apply {
      action = BaryoVpnService.ACTION_SMART_PAUSE_RESUME
      putExtra(BaryoVpnService.EXTRA_XRAY_CONFIG, config)
      putExtra(BaryoVpnService.EXTRA_OPTIONS, options)
    }
    runCatching { context.startForegroundServiceCompat(serviceIntent) }
      .onFailure { VpnRuntime.addLog("error", "Smart Pause cancellation could not resume VPN: ${it.javaClass.simpleName}") }
  }

  fun reconcile(context: Context): Boolean {
    val store = SecureConfigStore(context)
    val resumeAt = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_RESUME_AT)?.toLongOrNull() ?: return false
    if (resumeAt <= System.currentTimeMillis()) {
      resume(context)
      return true
    }
    return runCatching {
      val config = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_CONFIG) ?: error("Smart Pause config missing")
      val options = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_OPTIONS) ?: error("Smart Pause options missing")
      configure(context, resumeAt, config, options)
      true
    }.getOrElse {
      disable(context)
      false
    }
  }

  fun resume(context: Context) {
    val store = SecureConfigStore(context)
    val resumeAt = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_RESUME_AT)?.toLongOrNull() ?: return
    if (resumeAt > System.currentTimeMillis()) return
    val config = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_CONFIG)
    val options = store.get(BaryoVpnScheduleReceiver.KEY_SMART_PAUSE_OPTIONS)
    disable(context)
    if (config.isNullOrBlank() || options.isNullOrBlank()) {
      VpnRuntime.addLog("error", "Smart Pause expired but the saved VPN profile was unavailable")
      return
    }
    val serviceIntent = Intent(context, BaryoVpnService::class.java).apply {
      action = BaryoVpnService.ACTION_SMART_PAUSE_RESUME
      putExtra(BaryoVpnService.EXTRA_XRAY_CONFIG, config)
      putExtra(BaryoVpnService.EXTRA_OPTIONS, options)
    }
    runCatching { context.startForegroundServiceCompat(serviceIntent) }
      .onFailure { VpnRuntime.addLog("error", "Smart Pause could not resume VPN: ${it.javaClass.simpleName}") }
  }

  private fun cancelAlarm(context: Context) {
    val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    val intent = Intent(context, BaryoVpnScheduleReceiver::class.java).setAction(BaryoVpnScheduleReceiver.ACTION_SMART_PAUSE_RESUME)
    val pending = PendingIntent.getBroadcast(context, REQUEST, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    alarm.cancel(pending)
    pending.cancel()
  }
}

private fun Context.startForegroundServiceCompat(intent: Intent) {
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent) else startService(intent)
}

object ScheduleController {
  private const val REQUEST_ON = 7311
  private const val REQUEST_OFF = 7312

  fun canScheduleExactAlarms(context: Context): Boolean = runCatching {
    Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
      (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()
  }.getOrDefault(false)

  fun configure(
    context: Context,
    enabled: Boolean,
    onMinutes: Int,
    offMinutes: Int,
    config: String?,
    options: String?,
  ) {
    if (!enabled) {
      disable(context)
      return
    }
    require(onMinutes in 0..1439 && offMinutes in 0..1439) {
      "Schedule times must be within one day"
    }
    require(onMinutes != offMinutes) {
      "VPN schedule ON and OFF times must be different"
    }
    require(!config.isNullOrBlank() && !options.isNullOrBlank()) {
      "A saved profile is required before enabling the VPN schedule"
    }
    require(canScheduleExactAlarms(context)) {
      "Exact alarm permission is required for reliable VPN scheduling. Allow Alarms & reminders for Baryo VPN, then enable the schedule again."
    }

    val store = SecureConfigStore(context)
    try {
      // Start from a clean pair. If either registration fails, scheduleNext()
      // cancels both and clears the enabled state before returning false.
      cancel(context)
      store.put(BaryoVpnService.KEY_SCHEDULE_CONFIG, config)
      store.put(BaryoVpnService.KEY_SCHEDULE_OPTIONS, options)
      store.put(KEY_SCHEDULE_ON_MINUTES, onMinutes.toString())
      store.put(KEY_SCHEDULE_OFF_MINUTES, offMinutes.toString())
      store.put(BaryoVpnScheduleReceiver.KEY_SCHEDULE_ENABLED, "true")
      check(scheduleNext(context)) {
        "VPN schedule could not register both exact alarms; scheduling was disabled"
      }

      // Enabling or editing a schedule should immediately reconcile the current
      // state rather than waiting up to one day for the next alarm boundary.
      applyCurrentWindow(context, onMinutes, offMinutes, store)
      VpnRuntime.addLog("info", "Daily VPN schedule armed: ON and OFF alarms registered in the device timezone")
    } catch (error: Throwable) {
      disableAfterFailure(context, "configure failed: ${error.javaClass.simpleName}")
      throw error
    }
  }

  fun disable(context: Context) {
    disableAfterFailure(context, "disabled by user")
  }

  /**
   * Re-registers both alarms and applies the current window immediately.
   * Returns true only while a valid schedule remains enabled.
   */
  fun reconcileCurrentWindow(context: Context): Boolean {
    val store = SecureConfigStore(context)
    if (store.get(BaryoVpnScheduleReceiver.KEY_SCHEDULE_ENABLED) != "true") return false
    val on = store.get(KEY_SCHEDULE_ON_MINUTES)?.toIntOrNull()
    val off = store.get(KEY_SCHEDULE_OFF_MINUTES)?.toIntOrNull()
    if (on == null || off == null || on !in 0..1439 || off !in 0..1439 || on == off) {
      disableAfterFailure(context, "invalid persisted schedule window")
      return false
    }
    if (!canScheduleExactAlarms(context)) {
      disableAfterFailure(context, "exact alarm permission unavailable")
      return false
    }
    if (!scheduleNext(context)) return false
    applyCurrentWindow(context, on, off, store)
    return store.get(BaryoVpnScheduleReceiver.KEY_SCHEDULE_ENABLED) == "true"
  }

  /** Re-registers the next pair without ever leaving a half-armed schedule. */
  fun scheduleNext(context: Context): Boolean {
    val store = SecureConfigStore(context)
    if (store.get(BaryoVpnScheduleReceiver.KEY_SCHEDULE_ENABLED) != "true") return false
    val on = store.get(KEY_SCHEDULE_ON_MINUTES)?.toIntOrNull()
    val off = store.get(KEY_SCHEDULE_OFF_MINUTES)?.toIntOrNull()
    if (on == null || off == null || on !in 0..1439 || off !in 0..1439 || on == off) {
      disableAfterFailure(context, "invalid persisted alarm times")
      return false
    }
    if (!canScheduleExactAlarms(context)) {
      disableAfterFailure(context, "exact alarm permission revoked")
      return false
    }

    return try {
      cancel(context)
      scheduleAlarm(context, BaryoVpnScheduleReceiver.ACTION_SCHEDULE_ON, on, REQUEST_ON)
      VpnRuntime.addLog("info", "VPN schedule ON alarm registered successfully")
      scheduleAlarm(context, BaryoVpnScheduleReceiver.ACTION_SCHEDULE_OFF, off, REQUEST_OFF)
      VpnRuntime.addLog("info", "VPN schedule OFF alarm registered successfully")
      true
    } catch (error: Throwable) {
      // The first alarm may already be registered. Always cancel both, clear
      // the persisted enabled flag and prevent future receiver execution.
      cancel(context)
      disableStateOnly(context)
      VpnRuntime.addLog("error", "VPN schedule alarm registration failed; both alarms were cancelled (${error.javaClass.simpleName})")
      false
    }
  }

  /**
   * Exact alarms can wake the receiver while Android still briefly rejects a
   * foreground-service start, especially after Doze, reboot or OEM policy
   * transitions. Retry quickly instead of waiting for the next day.
   */
  fun scheduleServiceRetry(context: Context, action: String, retryCount: Int) {
    if (retryCount >= MAX_SERVICE_RETRIES) {
      VpnRuntime.addLog("error", "VPN schedule service start failed after $MAX_SERVICE_RETRIES retries; restoring the next daily alarm")
      scheduleNext(context)
      return
    }
    runCatching {
      val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        ?: error("Android AlarmManager is unavailable")
      val requestCode = if (action == BaryoVpnScheduleReceiver.ACTION_SCHEDULE_ON) REQUEST_ON else REQUEST_OFF
      val retryIntent = Intent(context, BaryoVpnScheduleReceiver::class.java)
        .setAction(action)
        .putExtra(BaryoVpnScheduleReceiver.EXTRA_RETRY_COUNT, retryCount + 1)
      val pending = PendingIntent.getBroadcast(
        context,
        requestCode,
        retryIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
      val retryAt = System.currentTimeMillis() + SERVICE_RETRY_DELAY_MS
      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val showIntent = launchIntent?.let {
        PendingIntent.getActivity(
          context,
          requestCode + 10_000,
          it,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      }
      if (showIntent != null) {
        alarm.setAlarmClock(AlarmManager.AlarmClockInfo(retryAt, showIntent), pending)
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, retryAt, pending)
      } else {
        alarm.setExact(AlarmManager.RTC_WAKEUP, retryAt, pending)
      }
      VpnRuntime.addLog("warn", "VPN schedule service retry ${retryCount + 1}/$MAX_SERVICE_RETRIES armed for ${SERVICE_RETRY_DELAY_MS / 1000}s")
    }.onFailure {
      disableAfterFailure(context, "could not arm service retry: ${it.javaClass.simpleName}")
    }
  }

  fun isWithinCurrentWindow(context: Context, nowMillis: Long = System.currentTimeMillis()): Boolean {
    val store = SecureConfigStore(context)
    val on = store.get(KEY_SCHEDULE_ON_MINUTES)?.toIntOrNull() ?: return false
    val off = store.get(KEY_SCHEDULE_OFF_MINUTES)?.toIntOrNull() ?: return false
    return isWithinWindow(nowMillis, on, off)
  }

  internal fun isWithinWindow(nowMillis: Long, onMinutes: Int, offMinutes: Int): Boolean {
    val now = Calendar.getInstance().apply { timeInMillis = nowMillis }
    val current = now.get(Calendar.HOUR_OF_DAY) * 60 + now.get(Calendar.MINUTE)
    return if (onMinutes < offMinutes) current >= onMinutes && current < offMinutes
    else current >= onMinutes || current < offMinutes
  }

  internal fun disableAfterFailure(context: Context, reason: String) {
    runCatching { cancel(context) }
      .onFailure { VpnRuntime.addLog("error", "VPN schedule alarm cancellation also failed: ${it.javaClass.simpleName}") }
    disableStateOnly(context)
    VpnRuntime.addLog("error", "VPN scheduling disabled safely: $reason")
  }

  private fun applyCurrentWindow(
    context: Context,
    onMinutes: Int,
    offMinutes: Int,
    store: SecureConfigStore,
  ) {
    val inWindow = isWithinWindow(System.currentTimeMillis(), onMinutes, offMinutes)
    val serviceIntent = if (inWindow) {
      Intent(context, BaryoVpnService::class.java).apply {
        action = BaryoVpnService.ACTION_SCHEDULE_ON
        putExtra(BaryoVpnService.EXTRA_XRAY_CONFIG, store.get(BaryoVpnService.KEY_SCHEDULE_CONFIG))
        putExtra(BaryoVpnService.EXTRA_OPTIONS, store.get(BaryoVpnService.KEY_SCHEDULE_OPTIONS))
      }
    } else {
      Intent(context, BaryoVpnService::class.java).apply {
        action = BaryoVpnService.ACTION_SCHEDULE_OFF
      }
    }
    val started = runCatching { context.startForegroundServiceCompat(serviceIntent) }
      .onFailure { VpnRuntime.addLog("error", "Could not reconcile the current VPN schedule window: ${it.javaClass.simpleName}") }
      .isSuccess
    if (!started) {
      scheduleServiceRetry(
        context,
        if (inWindow) BaryoVpnScheduleReceiver.ACTION_SCHEDULE_ON else BaryoVpnScheduleReceiver.ACTION_SCHEDULE_OFF,
        0,
      )
    }
  }

  private fun scheduleAlarm(context: Context, action: String, minutes: Int, requestCode: Int) {
    val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
      ?: error("Android AlarmManager is unavailable")
    val intent = Intent(context, BaryoVpnScheduleReceiver::class.java).setAction(action)
    val pending = PendingIntent.getBroadcast(
      context,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val now = Calendar.getInstance()
    val next = Calendar.getInstance().apply {
      set(Calendar.HOUR_OF_DAY, minutes / 60)
      set(Calendar.MINUTE, minutes % 60)
      set(Calendar.SECOND, 0)
      set(Calendar.MILLISECOND, 0)
      if (!after(now)) add(Calendar.DAY_OF_YEAR, 1)
    }
    val millis = next.timeInMillis
    try {
      // This is a user-requested, wall-clock VPN action. AlarmClock alarms are
      // the strongest Android alarm class: they wake the device from Doze and
      // are not deferred like ordinary background work. Keep exact-alarm
      // permission validation above so the failure is explicit to the user.
      val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val showIntent = launchIntent?.let {
        PendingIntent.getActivity(
          context,
          requestCode + 10_000,
          it,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
      }
      if (showIntent != null) {
        alarm.setAlarmClock(AlarmManager.AlarmClockInfo(millis, showIntent), pending)
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        alarm.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, millis, pending)
      } else {
        alarm.setExact(AlarmManager.RTC_WAKEUP, millis, pending)
      }
      VpnRuntime.addLog("info", "${action} alarm armed as wake-from-idle alarm for ${next.time}")
    } catch (error: SecurityException) {
      VpnRuntime.addLog("error", "Exact alarm permission was revoked while registering $action (${error.javaClass.simpleName})")
      throw error
    } catch (error: Throwable) {
      VpnRuntime.addLog("error", "Could not register $action alarm (${error.javaClass.simpleName})")
      throw error
    }
  }

  private fun cancel(context: Context) {
    val alarm = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
    listOf(
      BaryoVpnScheduleReceiver.ACTION_SCHEDULE_ON to REQUEST_ON,
      BaryoVpnScheduleReceiver.ACTION_SCHEDULE_OFF to REQUEST_OFF,
    ).forEach { (action, request) ->
      runCatching {
        val intent = Intent(context, BaryoVpnScheduleReceiver::class.java).setAction(action)
        val pending = PendingIntent.getBroadcast(
          context,
          request,
          intent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        alarm.cancel(pending)
        pending.cancel()
      }.onFailure {
        VpnRuntime.addLog("warn", "Could not cancel $action alarm: ${it.javaClass.simpleName}")
      }
    }
  }

  private fun disableStateOnly(context: Context) {
    val store = SecureConfigStore(context)
    runCatching {
      store.delete(BaryoVpnService.KEY_SCHEDULE_CONFIG)
      store.delete(BaryoVpnService.KEY_SCHEDULE_OPTIONS)
      store.delete(KEY_SCHEDULE_ON_MINUTES)
      store.delete(KEY_SCHEDULE_OFF_MINUTES)
      store.put(BaryoVpnScheduleReceiver.KEY_SCHEDULE_ENABLED, "false")
    }.onFailure {
      VpnRuntime.addLog("error", "Could not persist disabled VPN schedule state: ${it.javaClass.simpleName}")
    }
  }

  private const val KEY_SCHEDULE_ON_MINUTES = BaryoVpnService.KEY_SCHEDULE_ON_MINUTES
  private const val KEY_SCHEDULE_OFF_MINUTES = BaryoVpnService.KEY_SCHEDULE_OFF_MINUTES
  private const val SERVICE_RETRY_DELAY_MS = 15_000L
  private const val MAX_SERVICE_RETRIES = 8
}
