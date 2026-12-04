package expo.modules.baryovpnnative

import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

internal data class ConnectivityProbeResult(
  val success: Boolean,
  val status: Int?,
  val elapsedMs: Long,
  val endpoint: String,
  val error: String? = null,
)

/** HTTP reachability probe with a small, bounded fallback for the stock Google 204 check. */
internal object ConnectivityProbe {
  private data class Target(val url: URL, val expectedStatus: Int)
  private val cancellationGeneration = AtomicLong(0L)
  private val activeConnections = ConcurrentHashMap.newKeySet<HttpURLConnection>()

  fun beginCancellationToken(): Long = cancellationGeneration.get()

  fun isCancelled(token: Long): Boolean = cancellationGeneration.get() != token

  fun cancelAll() {
    cancellationGeneration.incrementAndGet()
    activeConnections.toList().forEach { connection ->
      runCatching { connection.disconnect() }
    }
    activeConnections.clear()
  }

  fun run(
    requestedUrl: String,
    expectedStatus: Int,
    timeoutMs: Int,
    openConnection: (URL) -> HttpURLConnection,
    isCancelled: () -> Boolean = { false },
  ): ConnectivityProbeResult {
    require(requestedUrl.startsWith("https://", ignoreCase = true) || requestedUrl.startsWith("http://", ignoreCase = true)) {
      "Ping URL must use HTTP or HTTPS."
    }
    require(expectedStatus in 100..599) { "Expected HTTP status must be between 100 and 599." }

    val requested = URL(requestedUrl)
    val targets = buildList {
      add(Target(requested, expectedStatus))
      if (isStockGoogle204(requested, expectedStatus)) {
        // Google connectivity checks can be filtered or redirected on some
        // carriers. Keep the user-configured check first, then try independent
        // HTTPS endpoints with their documented status codes.
        add(Target(URL("https://cp.cloudflare.com/generate_204"), 204))
        add(Target(URL("https://www.cloudflare.com/cdn-cgi/trace"), 200))
      }
    }

    val startedAt = System.nanoTime()
    var lastStatus: Int? = null
    var lastError: String? = null
    targets.forEachIndexed { index, target ->
      if (isCancelled()) {
        return ConnectivityProbeResult(false, lastStatus, 0L, target.url.host, "Ping cancelled")
      }
      val elapsedBeforeAttempt = (System.nanoTime() - startedAt) / 1_000_000L
      val remaining = (timeoutMs.coerceAtLeast(500) - elapsedBeforeAttempt).coerceAtLeast(1L)
      val attemptsLeft = (targets.size - index).coerceAtLeast(1)
      val attemptTimeout = (remaining / attemptsLeft).coerceIn(500L, timeoutMs.coerceAtLeast(500).toLong()).toInt()
      var connection: HttpURLConnection? = null
      try {
        connection = openConnection(target.url)
        activeConnections.add(connection)
        if (isCancelled()) {
          connection.disconnect()
          return ConnectivityProbeResult(false, lastStatus, 0L, target.url.host, "Ping cancelled")
        }
        connection.requestMethod = "GET"
        connection.connectTimeout = attemptTimeout
        connection.readTimeout = attemptTimeout
        connection.instanceFollowRedirects = true
        connection.useCaches = false
        val status = connection.responseCode
        lastStatus = status
        if (status == target.expectedStatus) {
          return ConnectivityProbeResult(
            success = true,
            status = status,
            elapsedMs = (System.nanoTime() - startedAt) / 1_000_000L,
            endpoint = target.url.host,
          )
        }
        lastError = "Expected HTTP ${target.expectedStatus}, received HTTP $status"
      } catch (error: Throwable) {
        lastError = error.message ?: error.javaClass.simpleName
      } finally {
        connection?.let { activeConnections.remove(it) }
        connection?.disconnect()
      }
    }
    return ConnectivityProbeResult(
      success = false,
      status = lastStatus,
      elapsedMs = (System.nanoTime() - startedAt) / 1_000_000L,
      endpoint = targets.lastOrNull()?.url?.host ?: requested.host,
      error = lastError ?: "Connectivity probe failed",
    )
  }

  private fun isStockGoogle204(url: URL, expectedStatus: Int): Boolean {
    if (expectedStatus != 204) return false
    val host = url.host.lowercase()
    val path = url.path.trimEnd('/').lowercase()
    return host in setOf("www.google.com", "google.com", "connectivitycheck.gstatic.com") &&
      path in setOf("/gen_204", "/generate_204")
  }
}
