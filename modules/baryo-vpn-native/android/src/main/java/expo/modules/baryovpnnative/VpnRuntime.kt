package expo.modules.baryovpnnative

import android.content.Context
import android.os.SystemClock
import java.util.ArrayDeque

internal object VpnRuntime {
  private const val MAX_LOG_LINES = 240
  private const val TRAFFIC_PREFS = "baryo_traffic_totals"
  private const val TOTAL_DOWNLOAD = "total.download.bytes"
  private const val TOTAL_UPLOAD = "total.upload.bytes"
  private const val TOTALS_PERSIST_INTERVAL_MS = 15_000L
  private const val TOTALS_PERSIST_BYTES = 256L * 1024L
  // A stale counter must leave LIVE quickly, but not flicker between samples.
  // The sampler runs at 1-1.5s, so 4.5s gives a responsive state transition
  // while tolerating one delayed Android/OEM scheduler tick.
  private const val TRAFFIC_SAMPLE_STALE_MS = 4_500L
  private val lock = Any()
  private val logs = ArrayDeque<Map<String, Any>>()

  @Volatile private var state = "disconnected"
  @Volatile private var stopPending = false
  @Volatile private var profileName = ""
  @Volatile private var error = ""
  @Volatile private var startedAt = 0L
  @Volatile private var downloadBytes = 0L
  @Volatile private var uploadBytes = 0L
  @Volatile private var downloadRate = 0L
  @Volatile private var uploadRate = 0L
  @Volatile private var totalDownloadBytes = 0L
  @Volatile private var totalUploadBytes = 0L
  @Volatile private var trafficSessionId = ""
  @Volatile private var trafficSampledAt = 0L
  @Volatile private var trafficAvailable = false
  @Volatile private var trafficRateReady = false
  @Volatile private var trafficSource = "unavailable"
  @Volatile private var activeTrafficAt = 0L
  @Volatile private var logRevision = 0L
  @Volatile private var gatewayConfigured = false
  @Volatile private var gatewayConnectionsAvailable = false
  @Volatile private var gatewayActiveConnections: Int? = null
  @Volatile private var gatewayClientAddresses: List<String> = emptyList()
  @Volatile private var gatewaySessionsByPort: Map<String, Int> = emptyMap()
  @Volatile private var gatewayClientAddressesByPort: Map<String, List<String>> = emptyMap()
  @Volatile private var gatewaySocketPartial = false
  @Volatile private var gatewaySocketFamilies: List<String> = emptyList()
  @Volatile private var gatewaySocketSampledAt = 0L
  @Volatile private var gatewaySocketIssue = ""
  @Volatile private var gatewaySocketLogKey = ""
  @Volatile private var gatewayTrafficLogKey = ""
  @Volatile private var gatewayHttpDownlinkBytes: Long? = null
  @Volatile private var gatewayHttpUplinkBytes: Long? = null
  @Volatile private var gatewaySocksDownlinkBytes: Long? = null
  @Volatile private var gatewaySocksUplinkBytes: Long? = null
  @Volatile private var gatewayTrafficSampledAt = 0L
  @Volatile private var lastGatewayHttpDownlinkRaw: Long? = null
  @Volatile private var lastGatewayHttpUplinkRaw: Long? = null
  @Volatile private var lastGatewaySocksDownlinkRaw: Long? = null
  @Volatile private var lastGatewaySocksUplinkRaw: Long? = null

  private var baselineRx = -1L
  private var baselineTx = -1L
  private var previousRx = -1L
  private var previousTx = -1L
  private var sampledAtMono = 0L
  @Volatile private var totalsLoaded = false
  private var lastTotalsPersistedAt = 0L
  private var lastPersistedDownloadBytes = 0L
  private var lastPersistedUploadBytes = 0L

  /** Reads only the volatile runtime state; it never touches disk or keystore. */
  fun isActive(): Boolean = state == "connecting" || state == "connected" || state == "disconnecting"

  fun markConnecting(name: String, context: Context? = null) {
    loadTotals(context)
    resetTraffic()
    clearGatewayStats()
    stopPending = false
    state = "connecting"
    profileName = name
    error = ""
    addLog("info", "Starting protected connection")
  }

  fun markConnected(name: String, trafficSourceName: String, context: Context? = null) {
    loadTotals(context)
    resetTraffic()
    stopPending = false
    trafficSource = trafficSourceName
    trafficAvailable = false
    trafficRateReady = false
    state = "connected"
    profileName = name
    error = ""
    startedAt = System.currentTimeMillis()
    trafficSessionId = "session-${System.nanoTime()}"
    addLog("info", "Connection established; waiting for first Xray traffic sample")
  }

  fun markStopping() {
    stopPending = true
    state = "disconnecting"
    error = ""
    startedAt = 0L
    resetTraffic()
    addLog("info", "Stopping protected connection")
  }

  fun markDisconnected(reason: String = "") {
    stopPending = false
    state = "disconnected"
    error = reason
    startedAt = 0L
    resetTraffic()
    clearGatewayStats()
    if (reason.isNotBlank()) addLog("warn", reason)
  }

  fun markError(message: String) {
    stopPending = false
    state = "error"
    error = sanitize(message)
    startedAt = 0L
    resetTraffic()
    clearGatewayStats()
    addLog("error", error)
  }

  /**
   * Records real, monotonically increasing Xray inbound counters.
   * rx is Xray downlink and tx is Xray uplink. No synthetic increments exist.
   */
  fun sampleTraffic(rx: Long, tx: Long, source: String = "xray-inbound", context: Context? = null) {
    if (state != "connected" || rx < 0L || tx < 0L) return
    loadTotals(context)
    val wallNow = System.currentTimeMillis()
    val monoNow = SystemClock.elapsedRealtime()
    if (baselineRx < 0L || rx < previousRx || tx < previousTx) {
      // Xray was restarted/reset. Rebase without emitting a negative delta or spike.
      baselineRx = rx
      baselineTx = tx
      previousRx = rx
      previousTx = tx
      sampledAtMono = monoNow
      downloadRate = 0L
      uploadRate = 0L
      trafficSampledAt = wallNow
      trafficSource = source
      trafficAvailable = true
      trafficRateReady = false
      return
    }
    val elapsedMs = (monoNow - sampledAtMono).coerceIn(1L, 10_000L)
    val rxDelta = rx - previousRx
    val txDelta = tx - previousTx
    // Only downstream bytes prove that the remote data path is returning data.
    // Upload-only traffic can continue while an outbound connection is stalled;
    // treating it as an active transfer would suppress health recovery forever.
    if (rxDelta > 0L) activeTrafficAt = wallNow
    downloadBytes = safeDelta(rx, baselineRx)
    uploadBytes = safeDelta(tx, baselineTx)
    downloadRate = safeRate(rxDelta, elapsedMs)
    uploadRate = safeRate(txDelta, elapsedMs)
    totalDownloadBytes = saturatingAdd(totalDownloadBytes, rxDelta)
    totalUploadBytes = saturatingAdd(totalUploadBytes, txDelta)
    persistTotalsIfNeeded(context, wallNow)
    previousRx = rx
    previousTx = tx
    sampledAtMono = monoNow
    trafficSampledAt = wallNow
    trafficSource = source
    trafficAvailable = true
    trafficRateReady = true
  }

  fun snapshot(context: Context? = null): Map<String, Any> {
    // Totals are persisted independently of the active VPN session. Load them
    // for every status read so the dashboard can show lifetime totals while
    // disconnected as well as during a live session.
    loadTotals(context)
    val trafficFresh = trafficAvailable &&
      trafficSampledAt > 0L &&
      System.currentTimeMillis() - trafficSampledAt <= TRAFFIC_SAMPLE_STALE_MS
    val result = mutableMapOf<String, Any>(
    "state" to state,
    "stopPending" to stopPending,
    "profileName" to profileName,
    "error" to error,
    "startedAt" to startedAt,
    "downloadBytes" to downloadBytes,
    "uploadBytes" to uploadBytes,
    "downloadRate" to downloadRate,
    "uploadRate" to uploadRate,
    "totalDownloadBytes" to totalDownloadBytes,
    "totalUploadBytes" to totalUploadBytes,
    "trafficSessionId" to trafficSessionId,
    "trafficSampledAt" to trafficSampledAt,
    "trafficAvailable" to trafficFresh,
    "trafficRateReady" to (trafficFresh && trafficRateReady),
    "trafficSource" to trafficSource,
    "logRevision" to logRevision,
    "activeTrafficAt" to activeTrafficAt,
    )
    result["gatewayConfigured"] = gatewayConfigured
    result["gatewayConnectionsAvailable"] = gatewayConnectionsAvailable
    gatewayActiveConnections?.let { result["gatewayActiveConnections"] = it }
    result["gatewayClientAddresses"] = gatewayClientAddresses
    result["gatewaySessionsByPort"] = gatewaySessionsByPort
    result["gatewayClientAddressesByPort"] = gatewayClientAddressesByPort
    result["gatewaySocketPartial"] = gatewaySocketPartial
    result["gatewaySocketFamilies"] = gatewaySocketFamilies
    result["gatewaySocketSampledAt"] = gatewaySocketSampledAt
    if (gatewaySocketIssue.isNotBlank()) result["gatewaySocketIssue"] = gatewaySocketIssue
    gatewayHttpDownlinkBytes?.let { result["gatewayHttpDownlinkBytes"] = it }
    gatewayHttpUplinkBytes?.let { result["gatewayHttpUplinkBytes"] = it }
    gatewaySocksDownlinkBytes?.let { result["gatewaySocksDownlinkBytes"] = it }
    gatewaySocksUplinkBytes?.let { result["gatewaySocksUplinkBytes"] = it }
    result["gatewayTrafficAvailable"] = gatewayTrafficSampledAt > 0L
    result["gatewayTrafficSampledAt"] = gatewayTrafficSampledAt
    return result
  }

  fun sampleGatewayStats(
    configured: Boolean,
    inboundCounters: Map<String, LongArray>,
    sockets: GatewaySocketSnapshot,
    sampledAt: Long = System.currentTimeMillis(),
  ) {
    if (!configured) {
      clearGatewayStats()
      return
    }
    if (!gatewayConfigured) addLog("info", "[GATEWAY] Listener monitoring started")
    gatewayConfigured = true
    gatewayConnectionsAvailable = sockets.available
    gatewayActiveConnections = if (sockets.available) sockets.activeConnections else null
    gatewayClientAddresses = if (sockets.available) sockets.clientAddresses.toList() else emptyList()
    gatewaySessionsByPort = if (sockets.available) {
      sockets.sessionsByPort.mapKeys { it.key.toString() }
    } else emptyMap()
    gatewayClientAddressesByPort = if (sockets.available) {
      sockets.clientAddressesByPort.mapKeys { it.key.toString() }.mapValues { it.value.toList() }
    } else emptyMap()
    gatewaySocketPartial = sockets.available && sockets.partial
    gatewaySocketFamilies = if (sockets.available) sockets.familiesRead.toList() else emptyList()
    gatewaySocketSampledAt = if (sockets.available) sockets.sampledAt else 0L
    gatewaySocketIssue = sockets.issue.orEmpty()

    val socketLogKey = if (!sockets.available) {
      "unavailable:${sockets.issue.orEmpty()}"
    } else {
      "${sockets.partial}:${sockets.familiesRead.sorted()}:${sockets.sessionsByPort.toSortedMap()}:" +
        "${sockets.clientAddressesByPort.mapValues { it.value.distinct().size }.toSortedMap()}:${sockets.issue.orEmpty()}"
    }
    if (socketLogKey != gatewaySocketLogKey) {
      val message = if (!sockets.available) {
        "[GATEWAY] TCP session and peer-IP sampling unavailable: ${sockets.issue ?: "Android did not expose the socket tables"}"
      } else {
        val byPort = sockets.sessionsByPort.toSortedMap().entries.joinToString { "${it.key}:${it.value}" }
        val sampleKind = if (sockets.partial) {
          "partial sample from ${sockets.familiesRead.joinToString()}"
        } else "complete TCP-table sample"
        "[GATEWAY] Observed ${sockets.activeConnections ?: 0} established TCP sessions by port [$byPort] across ${sockets.clientAddresses.distinct().size} peer IPs ($sampleKind)"
      }
      addLog(if (!sockets.available || sockets.partial) "warn" else "info", message)
      gatewaySocketLogKey = socketLogKey
    }

    val http = inboundCounters["http-in"]
    val socks = inboundCounters["socks-in"]
    var validTrafficCounterSample = false
    http?.getOrNull(0)?.let { raw ->
      accumulateGatewayCounter(raw, lastGatewayHttpDownlinkRaw, gatewayHttpDownlinkBytes)?.let { value ->
        gatewayHttpDownlinkBytes = value
        lastGatewayHttpDownlinkRaw = raw
        validTrafficCounterSample = true
      }
    }
    http?.getOrNull(1)?.let { raw ->
      accumulateGatewayCounter(raw, lastGatewayHttpUplinkRaw, gatewayHttpUplinkBytes)?.let { value ->
        gatewayHttpUplinkBytes = value
        lastGatewayHttpUplinkRaw = raw
        validTrafficCounterSample = true
      }
    }
    socks?.getOrNull(0)?.let { raw ->
      accumulateGatewayCounter(raw, lastGatewaySocksDownlinkRaw, gatewaySocksDownlinkBytes)?.let { value ->
        gatewaySocksDownlinkBytes = value
        lastGatewaySocksDownlinkRaw = raw
        validTrafficCounterSample = true
      }
    }
    socks?.getOrNull(1)?.let { raw ->
      accumulateGatewayCounter(raw, lastGatewaySocksUplinkRaw, gatewaySocksUplinkBytes)?.let { value ->
        gatewaySocksUplinkBytes = value
        lastGatewaySocksUplinkRaw = raw
        validTrafficCounterSample = true
      }
    }
    val trafficCountersAvailable = validTrafficCounterSample
    val trafficLogKey = if (trafficCountersAvailable) "available" else "unavailable"
    if (trafficLogKey != gatewayTrafficLogKey) {
      addLog(
        if (trafficCountersAvailable) "info" else "warn",
        if (trafficCountersAvailable) {
          "[GATEWAY] HTTP/SOCKS inbound traffic counters became available"
        } else {
          "[GATEWAY] HTTP/SOCKS inbound traffic counters are unavailable"
        },
      )
      gatewayTrafficLogKey = trafficLogKey
    }
    gatewayTrafficSampledAt = if (trafficCountersAvailable) sampledAt else 0L
  }

  private fun accumulateGatewayCounter(raw: Long, previousRaw: Long?, accumulated: Long?): Long? {
    if (raw !in 0L..XrayInterop.MAX_EXACT_JS_COUNTER) return null
    if (accumulated == null || previousRaw == null) return raw
    val delta = if (raw >= previousRaw) raw - previousRaw else raw
    if (delta > XrayInterop.MAX_EXACT_JS_COUNTER - accumulated) return null
    return accumulated + delta
  }

  private fun clearGatewayStats() {
    val wasConfigured = gatewayConfigured
    if (wasConfigured) addLog("info", "[GATEWAY] Listener monitoring stopped or reconfigured")
    gatewayConfigured = false
    gatewayConnectionsAvailable = false
    gatewayActiveConnections = null
    gatewayClientAddresses = emptyList()
    gatewaySessionsByPort = emptyMap()
    gatewayClientAddressesByPort = emptyMap()
    gatewaySocketPartial = false
    gatewaySocketFamilies = emptyList()
    gatewaySocketSampledAt = 0L
    gatewaySocketIssue = ""
    gatewaySocketLogKey = ""
    gatewayTrafficLogKey = ""
    gatewayHttpDownlinkBytes = null
    gatewayHttpUplinkBytes = null
    gatewaySocksDownlinkBytes = null
    gatewaySocksUplinkBytes = null
    gatewayTrafficSampledAt = 0L
    lastGatewayHttpDownlinkRaw = null
    lastGatewayHttpUplinkRaw = null
    lastGatewaySocksDownlinkRaw = null
    lastGatewaySocksUplinkRaw = null
  }

  fun addLog(level: String, message: String) {
    val entry = mapOf(
      "id" to System.nanoTime().toString(),
      "timestamp" to System.currentTimeMillis(),
      "level" to level,
      "message" to formatLog(message),
    )
    synchronized(lock) {
      while (logs.size >= MAX_LOG_LINES) logs.removeFirst()
      logs.addLast(entry)
      logRevision += 1
    }
  }

  fun getLogs(): List<Map<String, Any>> = synchronized(lock) { logs.toList().asReversed() }

  fun persistBreadcrumb(context: Context, stage: String, detail: String = "") {
    val safeStage = stage.take(80)
    val safeDetail = sanitize(detail).take(180)
    context.getSharedPreferences("baryo_runtime", Context.MODE_PRIVATE)
      .edit().putLong("breadcrumb.time", System.currentTimeMillis()).putString("breadcrumb.stage", safeStage).putString("breadcrumb.detail", safeDetail).apply()
  }

  fun persistedBreadcrumb(context: Context): Map<String, Any>? {
    val prefs = context.getSharedPreferences("baryo_runtime", Context.MODE_PRIVATE)
    val stage = prefs.getString("breadcrumb.stage", null) ?: return null
    return mapOf("id" to "persisted-breadcrumb-${prefs.getLong("breadcrumb.time", 0L)}", "timestamp" to prefs.getLong("breadcrumb.time", 0L), "level" to "info", "message" to "Previous startup breadcrumb: $stage${prefs.getString("breadcrumb.detail", "").orEmpty().takeIf { it.isNotBlank() }?.let { " · $it" }.orEmpty()}")
  }

  fun clearBreadcrumb(context: Context) {
    context.getSharedPreferences("baryo_runtime", Context.MODE_PRIVATE).edit().remove("breadcrumb.time").remove("breadcrumb.stage").remove("breadcrumb.detail").apply()
  }

  fun clearLogs() = synchronized(lock) {
    logs.clear()
    logRevision += 1
  }

  private fun loadTotals(context: Context?) {
    if (totalsLoaded || context == null) return
    synchronized(this) {
      if (totalsLoaded) return
      val prefs = context.getSharedPreferences(TRAFFIC_PREFS, Context.MODE_PRIVATE)
      totalDownloadBytes = prefs.getLong(TOTAL_DOWNLOAD, 0L).coerceAtLeast(0L)
      totalUploadBytes = prefs.getLong(TOTAL_UPLOAD, 0L).coerceAtLeast(0L)
      lastPersistedDownloadBytes = totalDownloadBytes
      lastPersistedUploadBytes = totalUploadBytes
      lastTotalsPersistedAt = System.currentTimeMillis()
      totalsLoaded = true
    }
  }

  private fun persistTotalsIfNeeded(context: Context?, now: Long) {
    if (context == null) return
    val bytesSinceLastWrite = (totalDownloadBytes - lastPersistedDownloadBytes).coerceAtLeast(0L) +
      (totalUploadBytes - lastPersistedUploadBytes).coerceAtLeast(0L)
    if (now - lastTotalsPersistedAt < TOTALS_PERSIST_INTERVAL_MS && bytesSinceLastWrite < TOTALS_PERSIST_BYTES) return
    persistTotals(context, now)
  }

  fun flushTrafficTotals(context: Context?) = persistTotals(context, System.currentTimeMillis())

  private fun persistTotals(context: Context?, now: Long = System.currentTimeMillis()) {
    if (context == null) return
    context.getSharedPreferences(TRAFFIC_PREFS, Context.MODE_PRIVATE).edit()
      .putLong(TOTAL_DOWNLOAD, totalDownloadBytes)
      .putLong(TOTAL_UPLOAD, totalUploadBytes)
      .apply()
    lastPersistedDownloadBytes = totalDownloadBytes
    lastPersistedUploadBytes = totalUploadBytes
    lastTotalsPersistedAt = now
  }

  private fun resetTraffic() {
    downloadBytes = 0L
    uploadBytes = 0L
    downloadRate = 0L
    uploadRate = 0L
    trafficSessionId = ""
    trafficSampledAt = 0L
    trafficAvailable = false
    trafficRateReady = false
    trafficSource = "unavailable"
    activeTrafficAt = 0L
    baselineRx = -1L
    baselineTx = -1L
    previousRx = -1L
    previousTx = -1L
    sampledAtMono = 0L
  }

  private fun safeDelta(current: Long, baseline: Long): Long = if (current >= baseline) current - baseline else 0L

  private fun safeRate(delta: Long, elapsedMs: Long): Long {
    if (delta <= 0L) return 0L
    return if (delta > Long.MAX_VALUE / 1000L) Long.MAX_VALUE / elapsedMs else (delta * 1000L) / elapsedMs
  }

  private fun saturatingAdd(left: Long, right: Long): Long = if (right <= 0L || Long.MAX_VALUE - left < right) Long.MAX_VALUE else left + right

  private fun sanitize(value: String): String {
    return value.replace(Regex("(?i)(password|uuid|privatekey|publickey|secret|token|id)\\s*[=:]\\s*[^,\\s]+"), "$1=[redacted]")
      .replace(Regex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"), "[redacted-uuid]").take(500)
  }

  private fun formatLog(value: String): String {
    val safe = sanitize(value).replace(Regex("(?i)\\bunknown\\b"), "unspecified")
    if (safe.startsWith("[")) return safe
    val category = when {
      safe.contains("DNS", ignoreCase = true) -> "DNS"
      safe.contains("network", ignoreCase = true) -> "NETWORK"
      safe.contains("Xray", ignoreCase = true) || safe.contains("core", ignoreCase = true) -> "CORE"
      safe.contains("TUN", ignoreCase = true) || safe.contains("VPN", ignoreCase = true) -> "VPN"
      safe.contains("reconnect", ignoreCase = true) || safe.contains("recovery", ignoreCase = true) -> "RECOVERY"
      else -> "SERVICE"
    }
    return "[$category] $safe"
  }
}
