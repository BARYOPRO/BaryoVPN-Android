package expo.modules.baryovpnnative

import android.content.Context
import libXray.LibXray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.math.BigDecimal
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.charset.StandardCharsets

data class TrafficMetricsRead(
  val counters: LongArray?,
  val issue: String? = null,
  val inboundCounters: Map<String, LongArray> = emptyMap(),
)

/**
 * Interop for the bundled libXray runtime.
 *
 * Traffic is read from Xray's documented metrics endpoint. The metrics socket
 * must be protected from the Android VPN before it connects to localhost;
 * otherwise Android can route the service's own diagnostics request into the
 * TUN and the endpoint appears unavailable while the VPN is active.
 */
internal object XrayInterop {
  private const val API_VERSION = 3
  private const val METRICS_HOST = "127.0.0.1"
  private const val METRICS_PORT = 49227
  private const val METRICS_TIMEOUT_MS = 1800
  internal const val MAX_EXACT_JS_COUNTER = 9_007_199_254_740_991L

  fun invoke(method: String, payload: JSONObject = JSONObject()): JSONObject {
    val request = JSONObject()
      .put("apiVersion", API_VERSION)
      .put("method", method)
      .put("payload", payload)
    return JSONObject(LibXray.invoke(request.toString()))
  }

  /** Returns [downlink, uplink] for the Xray inbound boundary only. */
  fun queryTrafficMetrics(mode: String, protectSocket: ((Socket) -> Boolean)? = null): LongArray? =
    readTrafficMetrics(mode, protectSocket).counters

  /**
   * Reads real inbound counters and returns a credential-free diagnostic when
   * the local Xray endpoint is not ready or does not expose the active tag.
   */
  fun readTrafficMetrics(mode: String, protectSocket: ((Socket) -> Boolean)? = null): TrafficMetricsRead {
    val inboundTags = if (mode == "proxy") listOf("socks-in", "http-in") else listOf("tun-in")
    var socket: Socket? = null
    return try {
      socket = Socket()
      socket.soTimeout = METRICS_TIMEOUT_MS
      if (protectSocket != null && !protectSocket.invoke(socket)) {
        return TrafficMetricsRead(null, "Android did not protect the local Xray metrics socket")
      }
      socket.connect(InetSocketAddress(METRICS_HOST, METRICS_PORT), METRICS_TIMEOUT_MS)
      socket.getOutputStream().apply {
        write("GET /debug/vars HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\nAccept: application/json\r\n\r\n".toByteArray(StandardCharsets.US_ASCII))
        flush()
      }
      val response = socket.getInputStream().readBytes().toString(StandardCharsets.UTF_8)
      val separator = response.indexOf("\r\n\r\n")
      if (separator < 0) return TrafficMetricsRead(null, "Xray metrics returned an incomplete HTTP response")
      val headers = response.substring(0, separator)
      val statusLine = headers.substringBefore("\r\n")
      val status = Regex("^HTTP/\\d(?:\\.\\d)?\\s+(\\d{3})").find(statusLine)?.groupValues?.getOrNull(1)?.toIntOrNull()
      if (status == null || status !in 200..299) return TrafficMetricsRead(null, "Xray metrics endpoint returned HTTP ${status ?: "unknown"}")
      val rawBody = response.substring(separator + 4)
      val body = if (headers.contains("transfer-encoding: chunked", ignoreCase = true)) decodeChunked(rawBody) else rawBody
      val root = try {
        JSONObject(body)
      } catch (_: Throwable) {
        return TrafficMetricsRead(null, "Xray metrics returned invalid JSON")
      }
      val inboundCounters = mutableMapOf<String, LongArray>()
      listOf("socks-in", "http-in").forEach { tag ->
        val down = counter(root, tag, "downlink")
        val up = counter(root, tag, "uplink")
        if (down != null && up != null) inboundCounters[tag] = longArrayOf(down, up)
      }
      var downlink = 0L
      var uplink = 0L
      var found = false
      var usedOutboundDownlink = false
      var usedOutboundUplink = false
      for (tag in inboundTags) {
        // Some libXray builds expose one direction at the inbound boundary and
        // the other at the outbound boundary. Use only real counters as fallback.
        val inboundDown = counter(root, tag, "downlink")
        val inboundUp = counter(root, tag, "uplink")
        val down = inboundDown?.takeIf { it > 0L } ?: if (!usedOutboundDownlink) {
          usedOutboundDownlink = true
          outboundCounter(root, "proxy", "downlink")
        } else null
        val up = inboundUp?.takeIf { it > 0L } ?: if (!usedOutboundUplink) {
          usedOutboundUplink = true
          outboundCounter(root, "proxy", "uplink")
        } else null
        if (down != null) { downlink = saturatingAdd(downlink, down); found = true }
        if (up != null) { uplink = saturatingAdd(uplink, up); found = true }
      }
      if (found) TrafficMetricsRead(longArrayOf(downlink, uplink), inboundCounters = inboundCounters)
      else TrafficMetricsRead(
        null,
        "Xray is running but has no counters yet for ${inboundTags.joinToString()}",
        inboundCounters,
      )
    } catch (error: Throwable) {
      val detail = when (error) {
        is java.net.ConnectException -> "local Xray metrics endpoint is not listening"
        is java.net.SocketTimeoutException -> "local Xray metrics request timed out"
        else -> "local Xray metrics request failed (${error.javaClass.simpleName})"
      }
      TrafficMetricsRead(null, detail)
    } finally {
      runCatching { socket?.close() }
    }
  }

  private fun decodeChunked(value: String): String {
    val output = ByteArrayOutputStream()
    var cursor = 0
    while (cursor < value.length) {
      val lineEnd = value.indexOf("\r\n", cursor)
      if (lineEnd < 0) break
      val size = value.substring(cursor, lineEnd).trim().toIntOrNull(16) ?: break
      cursor = lineEnd + 2
      if (size == 0) break
      val end = (cursor + size).coerceAtMost(value.length)
      output.write(value.substring(cursor, end).toByteArray(StandardCharsets.UTF_8))
      cursor = end + 2
    }
    return output.toString(StandardCharsets.UTF_8.name())
  }

  private fun nestedCounter(root: JSONObject, tag: String, direction: String): Long? {
    val stats = root.optJSONObject("stats") ?: return null
    val inbound = stats.optJSONObject("inbound") ?: return null
    val counter = inbound.optJSONObject(tag) ?: return null
    return parseCounter(counter.opt(direction))
  }

  private fun counter(root: JSONObject, tag: String, direction: String): Long? {
    val key = "inbound>>>$tag>>>traffic>>>$direction"
    // Xray releases have returned this endpoint in both forms over time:
    // stats.inbound.<tag>.<direction> and stats[flat-key]. Support both
    // inside stats, then retain the older root-level flat-key compatibility.
    return nestedCounter(root, tag, direction)
      ?: root.optJSONObject("stats")?.let { flatCounter(it, key) }
      ?: flatCounter(root, key)
  }

  private fun outboundCounter(root: JSONObject, tag: String, direction: String): Long? {
    val key = "outbound>>>$tag>>>traffic>>>$direction"
    val nested = root.optJSONObject("stats")
      ?.optJSONObject("outbound")
      ?.optJSONObject(tag)
      ?.opt(direction)
    return parseCounter(nested)
      ?: root.optJSONObject("stats")?.let { flatCounter(it, key) }
      ?: flatCounter(root, key)
  }

  private fun flatCounter(root: JSONObject, key: String): Long? {
    if (!root.has(key) || root.isNull(key)) return null
    return parseCounter(root.opt(key))
  }

  /**
   * React Native transports Kotlin Long values as JavaScript numbers. Reject
   * overflow, non-integers, and values outside JS's exact integer range instead
   * of allowing Number.toLong() to saturate them to Long.MAX_VALUE.
   */
  internal fun parseCounter(value: Any?): Long? {
    val raw = when (value) {
      is Number -> value.toString()
      is String -> value.trim()
      else -> return null
    }
    val exact = runCatching { BigDecimal(raw).longValueExact() }.getOrNull() ?: return null
    return exact.takeIf { it in 0L..MAX_EXACT_JS_COUNTER }
  }

  private fun saturatingAdd(left: Long, right: Long): Long =
    if (Long.MAX_VALUE - left < right) Long.MAX_VALUE else left + right

  fun <T> withTemporaryConfig(context: Context, configJson: String, action: (File) -> T): T {
    val directory = File(context.cacheDir, "baryo-xray").apply { mkdirs() }
    val configFile = File.createTempFile("config-", ".json", directory)
    try {
      configFile.writeText(configJson, StandardCharsets.UTF_8)
      return action(configFile)
    } finally {
      configFile.delete()
    }
  }
}
