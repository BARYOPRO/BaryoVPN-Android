package expo.modules.baryovpnnative

import android.content.Context
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

/** Downloads enabled subscriptions only. It never opens a TUN, starts BaryoVpnService, or logs URLs/config content. */
class SubscriptionRefreshWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
  override fun doWork(): Result {
    val store = SecureConfigStore(applicationContext)
    val sources = store.get(KEY_SOURCES) ?: return Result.success()
    val entries = runCatching { JSONArray(sources) }.getOrElse { return Result.failure() }
    var succeeded = 0
    var failed = 0
    for (index in 0 until entries.length()) {
      val source = entries.optJSONObject(index) ?: continue
      val id = source.optString("id").takeIf { it.isNotBlank() } ?: continue
      val url = source.optString("url").takeIf { it.startsWith("http://") || it.startsWith("https://") } ?: continue
      try {
        val payload = download(url)
        store.put("$KEY_PAYLOAD_PREFIX$id", payload)
        store.put("$KEY_META_PREFIX$id", JSONObject().put("updatedAt", System.currentTimeMillis()).put("success", true).toString())
        succeeded += 1
      } catch (error: Exception) {
        // Store only an error class; endpoints and config data must not be emitted from background work.
        store.put("$KEY_META_PREFIX$id", JSONObject().put("updatedAt", System.currentTimeMillis()).put("success", false).put("error", error.javaClass.simpleName).toString())
        failed += 1
      }
    }
    return when {
      succeeded > 0 -> Result.success()
      failed > 0 -> Result.retry()
      else -> Result.success()
    }
  }

  private fun download(source: String): String {
    val connection = (URL(source).openConnection() as HttpURLConnection).apply {
      connectTimeout = 15_000
      readTimeout = 20_000
      instanceFollowRedirects = true
      requestMethod = "GET"
      setRequestProperty("User-Agent", "BaryoVPN/Android Subscription Refresh")
    }
    try {
      require(connection.responseCode in 200..299) { "Http${connection.responseCode}" }
      require(connection.contentLength <= MAX_BYTES) { "ResponseTooLarge" }
      BufferedInputStream(connection.inputStream).use { input ->
        val output = ByteArray(MAX_BYTES + 1)
        var total = 0
        while (total <= MAX_BYTES) {
          val count = input.read(output, total, output.size - total)
          if (count < 0) break
          total += count
          if (total == output.size) throw IllegalStateException("ResponseTooLarge")
        }
        return output.copyOf(total).toString(Charsets.UTF_8).takeIf { it.isNotBlank() } ?: throw IllegalStateException("EmptyResponse")
      }
    } finally { connection.disconnect() }
  }

  companion object {
    private const val UNIQUE_WORK_NAME = "baryo.subscription.refresh"
    internal const val KEY_SOURCES = "subscription.refresh.sources"
    internal const val KEY_PAYLOAD_PREFIX = "subscription.refresh.payload."
    internal const val KEY_META_PREFIX = "subscription.refresh.meta."
    // Keep background refreshes within the same safety limit as the JS parser.
    private const val MAX_BYTES = 2 * 1024 * 1024

    fun configure(context: Context, enabled: Boolean, intervalMinutes: Long, wifiOnly: Boolean, sources: String) {
      val manager = WorkManager.getInstance(context)
      val store = SecureConfigStore(context)
      if (!enabled || sources == "[]") {
        manager.cancelUniqueWork(UNIQUE_WORK_NAME)
        store.delete(KEY_SOURCES)
        return
      }
      store.put(KEY_SOURCES, sources)
      val constraints = Constraints.Builder().setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED).build()
      val request = PeriodicWorkRequestBuilder<SubscriptionRefreshWorker>(maxOf(15L, intervalMinutes), TimeUnit.MINUTES).setConstraints(constraints).build()
      manager.enqueueUniquePeriodicWork(UNIQUE_WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, request)
    }
  }
}
