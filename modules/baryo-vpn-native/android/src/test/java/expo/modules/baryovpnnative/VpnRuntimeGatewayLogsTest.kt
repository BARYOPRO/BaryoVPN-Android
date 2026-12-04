package expo.modules.baryovpnnative

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class VpnRuntimeGatewayLogsTest {
  @Test
  fun recordsGatewayStateChangesWithoutLoggingEveryPollOrPeerAddresses() {
    VpnRuntime.sampleGatewayStats(false, emptyMap(), GatewaySocketSnapshot(available = false))
    VpnRuntime.clearLogs()

    val empty = GatewaySocketSnapshot(
      available = true,
      activeConnections = 0,
      sessionsByPort = mapOf(10808 to 0, 8080 to 0),
      clientAddressesByPort = mapOf(10808 to emptyList(), 8080 to emptyList()),
      familiesRead = listOf("IPv4 TCP", "IPv6 TCP"),
    )
    VpnRuntime.sampleGatewayStats(true, emptyMap(), empty)
    VpnRuntime.sampleGatewayStats(true, emptyMap(), empty)

    val oneClient = empty.copy(
      activeConnections = 1,
      clientAddresses = listOf("192.0.2.45"),
      sessionsByPort = mapOf(10808 to 1, 8080 to 0),
      clientAddressesByPort = mapOf(10808 to listOf("192.0.2.45"), 8080 to emptyList()),
    )
    VpnRuntime.sampleGatewayStats(true, mapOf("socks-in" to longArrayOf(10, 20)), oneClient)

    val messages = VpnRuntime.getLogs().mapNotNull { it["message"] as? String }
    assertEquals(1, messages.count { it.contains("Listener monitoring started") })
    assertEquals(2, messages.count { it.contains("Observed") && it.contains("established TCP sessions") })
    assertEquals(1, messages.count { it.contains("traffic counters became available") })
    assertFalse(messages.any { it.contains("192.0.2.45") })

    VpnRuntime.sampleGatewayStats(false, emptyMap(), GatewaySocketSnapshot(available = false))
    val stoppedMessages = VpnRuntime.getLogs().mapNotNull { it["message"] as? String }
    assertTrue(stoppedMessages.any { it.contains("Listener monitoring stopped") })
  }

  @Test
  fun logsUnavailableSocketSamplingAsUnavailableRatherThanZero() {
    VpnRuntime.sampleGatewayStats(false, emptyMap(), GatewaySocketSnapshot(available = false))
    VpnRuntime.clearLogs()
    VpnRuntime.sampleGatewayStats(
      true,
      emptyMap(),
      GatewaySocketSnapshot(available = false, issue = "Android does not expose the tcp socket table to this app"),
    )

    val messages = VpnRuntime.getLogs().mapNotNull { it["message"] as? String }
    assertTrue(messages.any { it.contains("sampling unavailable") && it.contains("tcp socket table") })
    assertFalse(messages.any { it.contains("Observed 0 established TCP sessions") })
  }

  @Test
  fun trafficCountersAreAvailableOnlyWhenCurrentSampleHasAValidCounter() {
    VpnRuntime.sampleGatewayStats(false, emptyMap(), GatewaySocketSnapshot(available = false))
    VpnRuntime.sampleGatewayStats(
      true,
      mapOf("http-in" to longArrayOf()),
      GatewaySocketSnapshot(available = false),
      sampledAt = 100L,
    )
    var snapshot = VpnRuntime.snapshot()
    assertEquals(false, snapshot["gatewayTrafficAvailable"])
    assertEquals(0L, snapshot["gatewayTrafficSampledAt"])

    VpnRuntime.sampleGatewayStats(
      true,
      mapOf("http-in" to longArrayOf(XrayInterop.MAX_EXACT_JS_COUNTER + 1L)),
      GatewaySocketSnapshot(available = false),
      sampledAt = 200L,
    )
    snapshot = VpnRuntime.snapshot()
    assertEquals(false, snapshot["gatewayTrafficAvailable"])
    assertEquals(0L, snapshot["gatewayTrafficSampledAt"])

    VpnRuntime.sampleGatewayStats(
      true,
      mapOf("socks-in" to longArrayOf(XrayInterop.MAX_EXACT_JS_COUNTER, XrayInterop.MAX_EXACT_JS_COUNTER)),
      GatewaySocketSnapshot(available = false),
      sampledAt = 300L,
    )
    assertEquals(true, VpnRuntime.snapshot()["gatewayTrafficAvailable"])

    VpnRuntime.sampleGatewayStats(
      true,
      mapOf("socks-in" to longArrayOf(1L, 1L)),
      GatewaySocketSnapshot(available = false),
      sampledAt = 400L,
    )
    snapshot = VpnRuntime.snapshot()
    assertEquals(false, snapshot["gatewayTrafficAvailable"])
    assertEquals(0L, snapshot["gatewayTrafficSampledAt"])
  }
}
