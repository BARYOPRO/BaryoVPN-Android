import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("Android VPN background lifecycle contract", () => {
  it("declares a non-task-bound foreground VPN service", () => {
    const manifest = read(
      "modules/baryo-vpn-native/android/src/main/AndroidManifest.xml",
    );
    expect(manifest).toContain('android:foregroundServiceType="specialUse"');
    expect(manifest).toContain('android:stopWithTask="false"');
    expect(manifest).toContain("android.permission.ACCESS_NETWORK_STATE");
    expect(manifest).toContain("REQUEST_IGNORE_BATTERY_OPTIMIZATIONS");
  });

  it("contains App Trigger foreground-promotion failures on restricted OEMs", () => {
    const trigger = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoAppTriggerService.kt",
    );
    expect(trigger).toContain("private var foregroundReady = false");
    expect(trigger).toContain("foregroundReady = runCatching {");
    expect(trigger).toContain('"app-trigger-foreground-start-failed"');
    expect(trigger).toContain("if (!foregroundReady) return START_NOT_STICKY");
  });

  it("registers ssconf deep links and refreshes Outline dynamic keys before Connect", () => {
    const manifest = read("android/app/src/main/AndroidManifest.xml");
    const plugin = read("plugins/withAndroidReleaseBuildFixes.js");
    const provider = read("lib/vpn/VpnProvider.tsx");
    expect(manifest).toContain('android:scheme="ssconf"');
    expect(plugin).toContain('"ssconf"');
    expect(provider).toContain("outlineSourceFromOutbound(storedOutbound)");
    expect(provider).toContain("fetchOutlineAccessKey(outlineSource)");
    expect(provider).toContain("Outline dynamic key refresh");
  });

  it("uses the Hotspot switch for one-step VPN start and a private local address", () => {
    const screen = read("app/hotspot.tsx");
    const native = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnNativeModule.kt",
    );
    expect(screen).toContain("await connect(targetMode,");
    expect(screen).not.toContain(">Connect BaryoVPN<");
    expect(native).toContain("localWifiOrHotspotAddress()");
    expect(native).toContain("isSiteLocalAddress");
    expect(native).toContain('"wifiConnected" to physical.any');
    expect(native).toContain('"mobileConnected" to physical.any');
    expect(native).toContain('activeIsVpn -> "unknown"');
    expect(native).not.toContain("candidates.firstOrNull");
    expect(native).toContain("Events(NETWORK_STATE_CHANGED_EVENT)");
    expect(native).toContain("registerNetworkCallback(");
    expect(native).toContain('"underlyingTransport" to');
    expect(screen).toContain('addListener(\n        "networkStateChanged"');
    expect(screen).toContain("HTTP + HTTPS");
    expect(screen).toContain("HTTP CONNECT");
  });

  it("serializes Gateway changes and restores the previous active mode after failure", () => {
    const screen = read("app/hotspot.tsx");
    expect(screen).toContain("const gatewayOperationInFlight = useRef(false)");
    expect(screen).toContain("if (gatewayOperationInFlight.current) return;");
    expect(screen).toContain(
      "hotspotGatewayEnabled: settings.hotspotGatewayEnabled === true",
    );
    expect(screen).toContain("let disconnectAttempted = false");
    expect(screen).toContain("BaryoVpnNative.getStatus()");
    expect(screen).toContain("if (wasActive && nativeStopConfirmed)");
    expect(screen).toContain("await connect(previousMode, {");
    expect(screen).toContain("settingsOverride: previousSettings");
    expect(screen).toContain("Saved settings could not be restored");
    expect(screen).toContain(
      "Android did not confirm that the previous tunnel stopped",
    );
    expect(screen).toContain(
      "It was not restarted to avoid overlapping VPN services",
    );
    expect(screen).not.toContain('if (wasActive && previousMode === "proxy")');
  });

  it("ends failed network checks, invalidates stale requests and explains proxy exposure", () => {
    const screen = read("app/hotspot.tsx");
    const presentation = read("lib/hotspot/presentation.ts");
    expect(screen).toContain("Promise.resolve()");
    expect(screen).toContain("screenActive.current = false");
    expect(screen).toContain("networkRevision.current += 1");
    expect(screen).toContain("setNetworkLoading(false)");
    expect(screen).toContain("QUICK SETUP · 4 STEPS");
    expect(screen).toContain("No proxy password or TLS is set");
    expect(screen).toContain("removeClippedSubviews={false}");
    expect(presentation).toContain("Network status unavailable");
  });

  it("keeps the live service independent from the task, recovers after recreation, and blocks restart after Stop", () => {
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(service).toContain("return START_STICKY");
    expect(service).toContain(
      "Explicit ACTION_STOP returns START_NOT_STICKY above",
    );
    expect(service).toContain('const val KEY_STOP_LATCH = "stop.latch"');
    expect(service).toContain('const val EXTRA_START_TOKEN = "startToken"');
    expect(service).toContain(
      'const val KEY_STOPPED_START_TOKEN = "stopped.start.token"',
    );
    expect(service).toContain(
      "val isNewExplicitStart = explicitStart && !startToken.isNullOrBlank() && startToken != stoppedToken",
    );
    expect(service).toContain(
      "if (stopLatched && !isNewExplicitStart && requestIntent?.action != ACTION_SCHEDULE_ON && requestIntent?.action != ACTION_SMART_PAUSE_RESUME)",
    );
    expect(service).toContain("VpnRuntime.markStopping()");
    expect(service).toContain(
      "private fun isLifecycleCurrent(generation: Long)",
    );
    expect(service).toContain(
      "private fun publishTunnel(descriptor: ParcelFileDescriptor, generation: Long): Boolean",
    );
    expect(service).toContain('secureStore.put(KEY_STOP_LATCH, "true")');
    expect(service).toContain(
      "if (stopLatched && !isNewExplicitStart && requestIntent?.action != ACTION_SCHEDULE_ON && requestIntent?.action != ACTION_SMART_PAUSE_RESUME)",
    );
    expect(service).toContain("// Keep KEY_STOP_LATCH after teardown.");
    expect(service).toContain("override fun onTaskRemoved");
    expect(service).toContain("KEY_ACTIVE_CONFIG");
    expect(service).toContain("ACTION_STOP ->");
    expect(service).toContain("override fun onDestroy()");
    expect(service).toContain(
      "Android is recreating the protected VPN service",
    );
    expect(service).toContain(
      "A failure before startRuntime reaches its inner cleanup block must",
    );
    expect(service).toContain(
      "runCatching { stopRuntime(clearPersisted = false, updateState = false) }",
    );
    expect(service).toContain(
      "if (wasRunning && secureStore.get(KEY_ACTIVE_CONFIG) != null)",
    );
    expect(service).toContain("worker.execute {");
    expect(service).toContain("stopRuntime(clearPersisted = false)");
    const nativeModule = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnNativeModule.kt",
    );
    expect(nativeModule).toContain(
      "putExtra(BaryoVpnService.EXTRA_START_TOKEN, UUID.randomUUID().toString())",
    );
  });

  it("dispatches Start and Stop outside the serialized ping queue and waits for native teardown", () => {
    const nativeModule = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnNativeModule.kt",
    );
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    const provider = read("lib/vpn/VpnProvider.tsx");
    const runtime = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/VpnRuntime.kt",
    );
    expect(nativeModule).toMatch(
      /AsyncFunction\("startVpnAsync"[\s\S]*?\.runOnQueue\(Queues\.MAIN\)/,
    );
    expect(nativeModule).toMatch(
      /AsyncFunction\("stopVpnAsync"[\s\S]*?\.runOnQueue\(Queues\.MAIN\)/,
    );
    expect(provider).toContain("await waitForNativeStopCompletion()");
    expect(provider).toContain('state: "disconnecting"');
    expect(runtime).toContain('"stopPending" to stopPending');
    expect(service).toContain("VpnRuntime.markDisconnected()");
  });

  it("keeps telemetry state responsive and makes LIVE versus MEASURING explicit", () => {
    const runtime = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/VpnRuntime.kt",
    );
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    const provider = read("lib/vpn/VpnProvider.tsx");
    const dashboard = read("components/dashboard-view.tsx");
    expect(runtime).toContain("TRAFFIC_SAMPLE_STALE_MS = 4_500L");
    expect(service).toContain(
      "trafficIntervalMs = if (lowPowerMode) 1500L else 1000L",
    );
    expect(service).toContain("Thread.sleep(250L)");
    expect(provider).toContain("live ? 1000 : 2500");
    expect(dashboard).toContain("const telemetryLabel = trafficRateLive");
    expect(dashboard).toContain(
      "accessibilityLabel={`Traffic telemetry ${telemetryLabel.toLowerCase()}`}",
    );
  });

  it("recovers the active runtime after a transient Wi-Fi/mobile network switch", () => {
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(service).toContain(
      'runtimeState !in setOf("connected", "error", "connecting")',
    );
    expect(service).toContain(
      'val runtimeNeedsRecovery = runtimeState == "error" || runtimeState == "connecting"',
    );
    expect(service).toContain(
      "if (!networkRecoveryPending && !runtimeNeedsRecovery)",
    );
    expect(service).toContain("networkRecoveryPending = true");
    expect(service).toContain(
      'runtimeState !in setOf("connected", "error", "connecting") || hasActiveTransfer()',
    );
    expect(service).toContain("Network restored; rebound VPN to");
    expect(service).toContain(
      "stopRuntime(clearPersisted = false, updateState = false)",
    );
    expect(service).toContain(
      "private fun recoveryStillValid(generation: Long, session: Long)",
    );
    expect(service).toContain(
      "private fun waitForUsableInternet(generation: Long, session: Long)",
    );
    expect(service).toContain("private fun hasUsableInternet(): Boolean");
    expect(service).toContain(
      "private fun probeUnderlyingNetwork(network: Network): Boolean",
    );
    expect(service).toContain("NETWORK_PROBE_SETTLE_MS");
    expect(service).toContain(
      "Network recovery succeeded without restarting the VPN core",
    );
    expect(service).toContain("if (changed) recoverySession.incrementAndGet()");
    expect(service).toContain("lifecycleGeneration.incrementAndGet()");
    expect(service).toContain(
      "preserving the active VPN snapshot while waiting for network recovery",
    );
  });

  it("translates the alarm event into the service Start action", () => {
    const receiver = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnScheduleReceiver.kt",
    );
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(receiver).toContain("action = BaryoVpnService.ACTION_SCHEDULE_ON");
    expect(receiver).toContain(
      'const val ACTION_SCHEDULE_ON = "expo.modules.baryovpnnative.SCHEDULE_ALARM_ON"',
    );
    expect(service).toContain(
      "ACTION_SCHEDULE_ON, ACTION_SMART_PAUSE_RESUME, ACTION_CONNECT, null ->",
    );
    expect(receiver).toContain("ScheduleController.scheduleNext(context)");
    expect(receiver).toContain(
      "Daily VPN schedule armed: ON and OFF alarms registered in the device timezone",
    );
    expect(receiver).toContain("applyCurrentWindow(context");
    expect(receiver).toContain("action = BaryoVpnService.ACTION_SCHEDULE_OFF");
    expect(service).toContain("ACTION_SCHEDULE_OFF ->");
    expect(service).not.toContain("emergencyStopExecutor");
    expect(service).toContain(
      "same worker so Xray/TUN cannot be closed concurrently",
    );
    expect(service).toContain("VpnRuntime.markDisconnected()");
    expect(service).toContain('runCatching { XrayInterop.invoke("stopXray") }');
    expect(service).toContain("stopForeground(STOP_FOREGROUND_REMOVE)");
    expect(service).toContain("stopSelf()");
    expect(service).toContain("return START_NOT_STICKY");
    expect(service).toContain("scheduleScheduledStartRetry(generation: Long)");
    expect(service).toContain("The OFF alarm is the stop boundary");
    expect(service).toContain("Scheduled VPN start retry $attempt;");
    expect(service).toContain("SCHEDULED_START_RETRY_DELAY_SECONDS = 15L");
  });

  it("keeps VPN Scheduler enabled with exact-alarm and boundary safeguards", () => {
    const receiver = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnScheduleReceiver.kt",
    );
    const settings = read("app/(tabs)/settings.tsx");
    const manifest = read(
      "modules/baryo-vpn-native/android/src/main/AndroidManifest.xml",
    );
    expect(receiver).not.toContain("SCHEDULER_DISABLED");
    expect(receiver).toContain("canScheduleExactAlarms");
    expect(receiver).toContain("Ignoring a late VPN schedule ON alarm");
    expect(receiver).toContain("Ignoring a late VPN schedule OFF alarm");
    expect(receiver).toContain("applyCurrentWindow");
    expect(settings).not.toContain("schedulerDisabled");
    expect(settings).toContain("canScheduleExactAlarmsAsync");
    expect(settings).toContain("openScheduleExactAlarmSettingsAsync");
    expect(manifest).toContain("android.intent.action.TIMEZONE_CHANGED");
    expect(manifest).toContain("android.intent.action.TIME_SET");
  });

  it("rejects an unusable schedule window and never silently downgrades exact alarms", () => {
    const receiver = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnScheduleReceiver.kt",
    );
    expect(receiver).toContain("require(onMinutes != offMinutes)");
    expect(receiver).toContain("Exact alarm permission is required");
    expect(receiver).toContain("setExactAndAllowWhileIdle");
    expect(receiver).toContain("Exact alarm permission was revoked");
  });

  it("pauses the active runtime without disconnecting and resumes from the exact alarm", () => {
    const receiver = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnScheduleReceiver.kt",
    );
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    const provider = read("lib/vpn/VpnProvider.tsx");
    const smartPauseStart = provider.indexOf("const startSmartPause =");
    const smartPauseEnd = provider.indexOf(
      "// This ref is set only by an explicit user selection",
      smartPauseStart,
    );
    const smartPauseProvider = provider.slice(smartPauseStart, smartPauseEnd);
    expect(receiver).toContain("ACTION_SMART_PAUSE_START");
    expect(receiver).toContain(
      "setAction(BaryoVpnService.ACTION_SMART_PAUSE_START)",
    );
    expect(receiver).toContain(
      "action = BaryoVpnService.ACTION_SMART_PAUSE_RESUME",
    );
    expect(service).toContain("ACTION_SMART_PAUSE_START ->");
    expect(service).toContain('tryEnterForeground("Pausing VPN")');
    expect(service).toContain("if (smartPauseActive)");
    expect(service).toContain('updateNotification("Pausing VPN…")');
    expect(service).toContain("smartPauseActive = true");
    expect(service).toContain('XrayInterop.invoke("stopXray")');
    expect(service).toContain("return START_STICKY");
    expect(service).toContain(
      'const val ACTION_SMART_PAUSE_START = "expo.modules.baryovpnnative.SMART_PAUSE_START"',
    );
    expect(smartPauseProvider).toContain("canScheduleExactAlarmsAsync");
    expect(smartPauseProvider).toContain("openScheduleExactAlarmSettingsAsync");
    expect(smartPauseProvider).toContain("configureSmartPauseAsync");
    expect(smartPauseProvider).toContain(
      "if (smartPauseOperation.current) return",
    );
    expect(smartPauseProvider).not.toContain("await disconnect()");
  });

  it("cancels Smart Pause by restoring the saved VPN runtime instead of leaving it stopped", () => {
    const receiver = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnScheduleReceiver.kt",
    );
    const nativeModule = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnNativeModule.kt",
    );
    const provider = read("lib/vpn/VpnProvider.tsx");
    expect(receiver).toContain("fun cancel(context: Context)");
    expect(receiver).toContain("Smart Pause cancellation could not resume VPN");
    expect(receiver).toContain(
      "action = BaryoVpnService.ACTION_SMART_PAUSE_RESUME",
    );
    expect(nativeModule).toContain("SmartPauseController.cancel(context)");
    expect(provider).toContain("if (smartPauseOperation.current) return");
    expect(provider).toContain("BaryoVpnNative.cancelSmartPauseAsync()");
  });

  it("rolls back both alarms and reconciles immediately after clock or timezone changes", () => {
    const receiver = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnScheduleReceiver.kt",
    );
    const boot = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoBootReceiver.kt",
    );
    expect(receiver).toContain(
      "fun reconcileCurrentWindow(context: Context): Boolean",
    );
    expect(receiver).toContain("VPN schedule ON alarm registered successfully");
    expect(receiver).toContain(
      "VPN schedule OFF alarm registered successfully",
    );
    expect(receiver).toContain("both alarms were cancelled");
    expect(receiver).toContain("scheduleServiceRetry");
    expect(receiver).toContain("SERVICE_RETRY_DELAY_MS = 15_000L");
    expect(receiver).toContain("MAX_SERVICE_RETRIES = 8");
    expect(receiver).toContain(
      "alarm.setAlarmClock(AlarmManager.AlarmClockInfo(millis, showIntent), pending)",
    );
    expect(receiver).toContain("wake-from-idle alarm");
    expect(receiver).toContain("disableAfterFailure(context");
    expect(receiver).toContain("runCatching {");
    expect(boot).toContain(
      "ScheduleController.reconcileCurrentWindow(context)",
    );
    expect(boot).toContain("Intent.ACTION_TIMEZONE_CHANGED");
    expect(boot).toContain("Intent.ACTION_DATE_CHANGED");
  });

  it("arms recovery when Start fails offline so internet return does not require an app restart", () => {
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(service).toContain(
      'if (runtimeMode == "vpn" && autoNetworkSwitching) registerNetworkCallback()',
    );
    expect(service).toContain(
      "Start failed while internet was unavailable; network recovery callback remains armed",
    );
    expect(service).toContain(
      "Start entered waiting state because internet is unavailable",
    );
    expect(service).toContain('updateNotification("Waiting for internet")');
    expect(service).toContain("networkRecoveryPending = true");
    expect(service).toContain(
      'runtimeNeedsRecovery = runtimeState == "error" || runtimeState == "connecting"',
    );
    expect(service).toContain(
      "if (recoveryStillValid(generation, session)) startRuntime(config, options, generation)",
    );
    expect(service).toContain("FAST_NETWORK_PROBE_TIMEOUT_MS");
  });

  it("discovers installed user and system packages instead of launcher activities only", () => {
    const manifest = read(
      "modules/baryo-vpn-native/android/src/main/AndroidManifest.xml",
    );
    const module = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnNativeModule.kt",
    );
    expect(manifest).toContain("QUERY_ALL_PACKAGES");
    expect(module).toContain("getInstalledApplications");
    expect(module).toContain("FLAG_SYSTEM");
    expect(module).not.toContain("queryIntentActivities(launchIntent");
  });

  it("does not fail the VPN because a previously selected app was removed", () => {
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(service).toContain(
      "val validPackages = requestedPackages - invalidPackages.toSet()",
    );
    expect(service).toContain("Ignored unavailable app package(s)");
    expect(service).toContain(
      "if (validPackages.isEmpty()) throw IllegalArgumentException",
    );
  });
  it("rebuilds the active runtime when Ghost or WebRTC policy changes", () => {
    const provider = read("lib/vpn/VpnProvider.tsx");
    const builder = read("lib/vpn/config-builder.ts");
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(provider).toContain("effectivePrivacyChanged");
    expect(provider).toContain("shouldReapplyRuntimePolicy");
    expect(provider).toContain("routingChanged || effectivePrivacyChanged");
    expect(builder).toContain(
      "ghostBlockStun: settings.ghostBlockStun === true",
    );
    expect(builder).toContain(
      "webrtcPrivacyGuard: settings.webrtcPrivacyGuard === true",
    );
    expect(service).toContain("VPN policy effective:");
    expect(service).toContain("stunBlock=$ghostBlockStun");
  });

  it("uses the configured HTTP endpoint for Health without blocking Start", () => {
    const provider = read("lib/vpn/VpnProvider.tsx");
    expect(provider).toContain("validateConfigAsync(config)");
    expect(provider).toContain(
      "Health is based on the user-configured HTTP endpoint and expected status.",
    );
    expect(provider).toMatch(
      /await\s+BaryoVpnNative\.startVpnAsync\(\s*runtimeConfig,\s*options,\s*fallbackPayload,?\s*\)/,
    );
    expect(
      read(
        "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
      ),
    ).toContain(
      "Primary runtime failed; trying the next configured fallback profile",
    );
    expect(provider).toMatch(
      /if\s*\(activeSettings\.mode\s*===\s*["']vpn["']\)/,
    );
    expect(provider).toMatch(
      /connect:\s*\(\s*modeOverride\?:\s*VpnSettings\["mode"\],\s*options\?:\s*\{\s*settingsOverride\?:\s*Partial<VpnSettings>\s*\}\s*,?\s*\)\s*=>\s*Promise<void>/,
    );
    expect(provider).toContain("BaryoVpnNative.pingActiveAsync");
    expect(provider).toMatch(
      /BaryoVpnNative\.pingActiveAsync\(\s*settings\.pingUrl,\s*settings\.pingExpectedStatus,\s*4,\s*settings\.mode,?\s*\)/,
    );
    expect(
      read(
        "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnNativeModule.kt",
      ),
    ).toContain('AsyncFunction("pingActiveAsync")');
    expect(
      read(
        "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
      ),
    ).toContain('VpnRuntime.markConnected(profileName, "xray-inbound", this)');
    expect(
      read(
        "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
      ),
    ).toContain("XrayInterop.readTrafficMetrics(runtimeMode, ::protect)");
    expect(
      read(
        "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
      ),
    ).toContain("val metrics = readProtectedTrafficMetrics().counters");
    expect(
      read(
        "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/VpnRuntime.kt",
      ),
    ).toContain(
      'fun sampleTraffic(rx: Long, tx: Long, source: String = "xray-inbound"',
    );
    expect(
      read(
        "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/VpnRuntime.kt",
      ),
    ).toContain("if (baselineRx < 0L || rx < previousRx || tx < previousTx)");
    const nativeModule = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnNativeModule.kt",
    );
    expect(nativeModule).toContain('if (tag == "socks-in")');
    expect(nativeModule).toContain('if (tag == "http-in")');
    expect(nativeModule).toContain("java.net.ServerSocket(0)");
    expect(nativeModule).toContain('AsyncFunction("pingActiveAsync")');
    expect(nativeModule).toContain(
      "The active VPN session ended before the test started",
    );
    expect(nativeModule).not.toContain(
      'throw IllegalStateException("The active VPN session is not connected")',
    );
    expect(provider).toContain("resolvePingRoute(");
    expect(provider).toContain("statusRef.current.state");
    expect(provider).toContain("selectedIdRef.current");
    expect(provider).toContain('if (route === "blocked")');
    expect(provider).not.toContain(
      'const isActiveSession = status.state === "connected"',
    );
    expect(nativeModule).toContain(
      'VpnRuntime.snapshot()["state"] != "connected"',
    );
    expect(nativeModule).toContain(
      'Function("getStatus") {\n      VpnRuntime.snapshot(appContext.reactContext)',
    );
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(service).toContain(
      "registerDefaultNetworkCallback(networkCallback)",
    );
    expect(service).toContain("onLinkPropertiesChanged");
    expect(service).toContain("NETWORK_DEBOUNCE_MS");
    expect(service).toContain("unregisterNetworkCallback(networkCallback)");
    expect(service).toContain("Network restored; rebound VPN to");
    expect(service).toContain("autoConnectionRecovery");
    expect(service).toContain("recoveryInProgress.compareAndSet(false, true)");
    expect(service).toContain("HEALTH_FAILURE_THRESHOLD");
    expect(service).toContain("Recovery already in progress");
    expect(read("app/(tabs)/settings.tsx")).toContain(
      "Auto Connection Recovery",
    );
    expect(service).toContain("autoDnsRecovery");
    expect(service).toContain("requestDnsRecovery()");
    expect(service).toContain(
      "[AutoDNS] DNS recovery successful; VPN/TUN was kept alive",
    );
    expect(service).toContain("DNS_FAILURE_THRESHOLD");
    expect(read("app/(tabs)/settings.tsx")).toContain("Auto DNS Recovery");
    expect(service).toContain("activeTrafficAt");
    expect(service).toContain("hasActiveTransfer()");
    expect(service).toContain("ACTIVE_TRANSFER_GRACE_MS");
    expect(
      read(
        "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/VpnRuntime.kt",
      ),
    ).toContain("if (rxDelta > 0L) activeTrafficAt = wallNow");
    expect(service).toContain("setUnderlyingNetworks");
    expect(service).toContain("selectUnderlyingNetwork");
    expect(service).toContain("TRANSPORT_VPN");
    expect(service).toContain("backupDnsServer");
    expect(service).toContain("antiLagMode");
    expect(service).toContain("no automatic core, TUN or DNS restart");
    expect(service).toContain(
      "if (autoReconnect && !antiLagMode && !stopRequested)",
    );
    expect(read("app/(tabs)/settings.tsx")).toContain(
      "Anti-Lag · Uninterrupted Traffic",
    );
    expect(
      read(
        "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/VpnRuntime.kt",
      ),
    ).toMatch(/formatLog[\s\S]*unknown[\s\S]*unspecified/);
    expect(read("lib/vpn/VpnProvider.tsx")).toContain(
      "BaryoVpnNative.pingActiveAsync",
    );
    const home = read("components/dashboard-view.tsx");
    expect(home).toContain("function SessionClock");
    expect(home).toContain("setInterval(() => setNow(Date.now()), 1000)");
    const servers = read("app/(tabs)/servers.tsx");
    expect(servers).toContain("Share.share");
    expect(servers).toContain('from "react-native-qrcode-svg"');
    expect(servers).toContain("<QRCode");
    expect(servers).toContain("qrPayload");
    expect(servers).toContain("SUBSCRIPTION USAGE");
    expect(servers).toContain("usageSource?.quota");
    expect(servers).toContain("Subscription-Userinfo");
    // The chart only ever receives real native samples.
    expect(read("components/dashboard-view.tsx")).toContain(
      "Measured from Xray's tunnel counters. Nothing is estimated.",
    );
    const trigger = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoAppTriggerService.kt",
    );
    expect(trigger).toContain("UsageStatsManager");
    expect(trigger).toContain("ACTION_CONNECT");
    expect(trigger).toContain("ACTION_STOP");
    expect(trigger).toContain("queryEvents");
    expect(trigger).toContain(
      'val runtimeActive = runtimeState == "connected" || runtimeState == "connecting"',
    );
    expect(trigger).toContain("including manual runtime");
    expect(read("app/app-routing.tsx")).toContain(
      "Auto-connect for selected apps",
    );
    expect(read("components/dashboard-view.tsx")).toContain('"Start VPN"');
    expect(read("components/dashboard-view.tsx")).toContain('"Stop VPN"');
    expect(
      read("modules/baryo-vpn-native/android/src/main/AndroidManifest.xml"),
    ).toContain("PACKAGE_USAGE_STATS");
    expect(nativeModule).not.toContain(
      'if (inbound.optString("tag") != "http-in") pingInbounds.put(inbound)',
    );
  });

  it("allows only local Xray metrics cleartext and keeps external cleartext blocked", () => {
    const security = read(
      "android/app/src/main/res/xml/network_security_config.xml",
    );
    expect(security).toContain(
      '<base-config cleartextTrafficPermitted="false" />',
    );
    expect(security).toContain(
      '<domain includeSubdomains="false">localhost</domain>',
    );
    expect(security).toContain(
      '<domain includeSubdomains="false">127.0.0.1</domain>',
    );
    const manifest = read("android/app/src/main/AndroidManifest.xml");
    expect(manifest).toContain(
      'android:networkSecurityConfig="@xml/network_security_config"',
    );
    const interop = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/XrayInterop.kt",
    );
    expect(interop).toContain('private const val METRICS_HOST = "127.0.0.1"');
    expect(interop).toContain("GET /debug/vars HTTP/1.1");
    expect(interop).toContain("protectSocket");
    expect(interop).toContain('root.optJSONObject("stats")');
    expect(interop).toContain('stats.optJSONObject("inbound")');
    expect(interop).toContain("inbound.optJSONObject(tag)");
  });

  it("does not gate startup on validated-network or Google probe state", () => {
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(service).toContain("Start eligibility must not depend on Google");
    expect(service).toContain("NET_CAPABILITY_INTERNET");
    expect(service).not.toContain("return probeUnderlyingNetwork(network)");
  });

  it("closes the TUN immediately and dispatches blocking stop work off the main thread", () => {
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    const stopStart = service.indexOf("ACTION_STOP ->");
    const stopEnd = service.indexOf("ACTION_SCHEDULE_OFF ->", stopStart);
    const stopHandler = service.slice(stopStart, stopEnd);
    expect(stopHandler).toContain("closeTunnelLocked()");
    expect(stopHandler).toContain("VpnRuntime.markStopping()");
    expect(stopHandler).toContain("enqueueExplicitStopCleanup()");
    expect(stopHandler).not.toContain('XrayInterop.invoke("stopXray")');
    expect(stopHandler).not.toContain("secureStore.put(KEY_STOP_LATCH");
    expect(service).toContain("stopSignalExecutor.execute(task)");
    expect(service).toContain("stopXrayCore = false");
    expect(service).toContain("explicitStopPending");
    const cleanupStart = service.indexOf(
      "private fun enqueueExplicitStopCleanup()",
    );
    const cleanupEnd = service.indexOf(
      "private fun stopRuntime(",
      cleanupStart,
    );
    const cleanup = service.slice(cleanupStart, cleanupEnd);
    expect(cleanup.indexOf("cleanup.get()")).toBeLessThan(
      cleanup.indexOf("VpnRuntime.markDisconnected()"),
    );
  });
  it("uses libXray Invoke API v3 and the xrayJson payload contract", () => {
    const interop = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/XrayInterop.kt",
    );
    const module = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnNativeModule.kt",
    );
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(interop).toContain("private const val API_VERSION = 3");
    expect(module).toContain(
      'invoke("testXray", JSONObject().put("xrayJson", xrayConfig))',
    );
    expect(module).toContain(
      'invoke("runXray", JSONObject().put("xrayJson", pingConfig.toString()))',
    );
    expect(service).toContain(
      'JSONObject().put("xrayJson", config.toString())',
    );
    expect(service).toContain('XrayInterop.invoke("runXray", payload)');
    expect(module + service).not.toContain("runXrayFromJson");
    expect(module + service).not.toContain('"configPath"');
    expect(module + service).not.toContain('"configJSON"');
  });

  it("follows redirects and uses a bounded fallback for the stock Google 204 ping", () => {
    const probe = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/ConnectivityProbe.kt",
    );
    const nativeModule = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnNativeModule.kt",
    );
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    expect(probe).toContain("connection.instanceFollowRedirects = true");
    expect(probe).toContain("https://cp.cloudflare.com/generate_204");
    expect(probe).toContain("isStockGoogle204");
    expect(nativeModule).toContain(
      "ConnectivityProbe.run(url, expectedStatus, timeout,",
    );
    expect(service).toContain("ConnectivityProbe.run(");
    expect(service).toContain("probeUrl");
    expect(service).toContain("probeExpectedStatus");
  });

  it("reports why live Xray counters are unavailable and keeps the diagnostics close button safe-area aware", () => {
    const interop = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/XrayInterop.kt",
    );
    const service = read(
      "modules/baryo-vpn-native/android/src/main/java/expo/modules/baryovpnnative/BaryoVpnService.kt",
    );
    const home = read("app/(tabs)/index.tsx");
    const dashboard = read("components/dashboard-view.tsx");
    expect(interop).toContain("METRICS_TIMEOUT_MS = 1800");
    expect(interop).toContain("Xray is running but has no counters yet");
    expect(service).toContain("metricsRead.issue");
    expect(home).toContain("useSafeAreaInsets");
    expect(home).toContain("paddingBottom: Math.max(insets.bottom + 10, 18)");
    expect(home).toContain("paddingBottom: Math.max(insets.bottom + 16, 26)");
    expect(home).toContain("style={StyleSheet.absoluteFill}");
    expect(home).toContain('accessibilityLabel="Close quick diagnostics"');
    expect(dashboard).toContain("Local Proxy is not system-wide");
  });
});
