package expo.modules.baryovpnnative

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class GatewaySocketSamplerTest {
  @Test
  fun countsEstablishedSessionsAndGroupsClientAddressesByPort() {
    val root = Files.createTempDirectory("gateway-sockets").toFile()
    try {
      File(root, "tcp").writeText(
        """  sl  local_address rem_address   st
           0: 020000C0:1F90 0A0000C0:C350 01 00000000:00000000 00:00000000 00000000 1000 0 1
           1: 020000C0:1F90 0A0000C0:C351 01 00000000:00000000 00:00000000 00000000 1000 0 2
           2: 020000C0:1F90 0B0000C0:C352 02 00000000:00000000 00:00000000 00000000 1000 0 3
           3: 020000C0:1F91 0C0000C0:C353 01 00000000:00000000 00:00000000 00000000 1000 0 4
        """.trimIndent(),
      )
      File(root, "tcp6").writeText("  sl  local_address rem_address   st\n")

      val result = GatewaySocketSampler.sample(setOf(8080, 8081), root)

      assertTrue(result.available)
      assertFalse(result.partial)
      assertEquals(listOf("IPv4 TCP", "IPv6 TCP"), result.familiesRead)
      assertEquals(3, result.activeConnections)
      assertEquals(listOf("192.0.0.10", "192.0.0.12"), result.clientAddresses)
      assertEquals(mapOf(8080 to 2, 8081 to 1), result.sessionsByPort)
      assertEquals(
        mapOf(8080 to listOf("192.0.0.10"), 8081 to listOf("192.0.0.12")),
        result.clientAddressesByPort,
      )
    } finally {
      root.deleteRecursively()
    }
  }

  @Test
  fun returnsARealZeroOnlyWhenBothSocketTablesWereRead() {
    val root = Files.createTempDirectory("gateway-empty-sockets").toFile()
    try {
      File(root, "tcp").writeText("  sl  local_address rem_address   st\n")
      File(root, "tcp6").writeText("  sl  local_address rem_address   st\n")

      val result = GatewaySocketSampler.sample(setOf(8080), root)

      assertTrue(result.available)
      assertFalse(result.partial)
      assertEquals(0, result.activeConnections)
      assertEquals(mapOf(8080 to 0), result.sessionsByPort)
      assertTrue(result.clientAddresses.isEmpty())
    } finally {
      root.deleteRecursively()
    }
  }

  @Test
  fun reportsPartialReadableFamilyAndDoesNotPretendItIsComplete() {
    val root = Files.createTempDirectory("gateway-partial-sockets").toFile()
    try {
      File(root, "tcp").writeText("  sl  local_address rem_address   st\n")

      val result = GatewaySocketSampler.sample(setOf(8080), root)

      assertTrue(result.available)
      assertTrue(result.partial)
      assertEquals(0, result.activeConnections)
      assertEquals(listOf("IPv4 TCP"), result.familiesRead)
      assertTrue(result.issue?.contains("tcp6") == true)
      assertEquals(0, result.sessionsByPort[8080])
    } finally {
      root.deleteRecursively()
    }
  }

  @Test
  fun reportsUnavailableInsteadOfZeroWhenNeitherTableCanBeRead() {
    val root = Files.createTempDirectory("gateway-incomplete-sockets").toFile()
    try {
      val result = GatewaySocketSampler.sample(setOf(8080), root)

      assertFalse(result.available)
      assertNull(result.activeConnections)
      assertTrue(result.issue?.contains("tcp") == true)
      assertTrue(result.sessionsByPort.isEmpty())
    } finally {
      root.deleteRecursively()
    }
  }

  @Test
  fun marksSamplePartialWhenEstablishedMonitoredRowCannotBeParsed() {
    val root = Files.createTempDirectory("gateway-malformed-sockets").toFile()
    try {
      File(root, "tcp").writeText(
        """  sl  local_address rem_address   st
           0: 020000C0:1F90 not-an-address:C350 01 00000000:00000000 00:00000000 00000000 1000 0 1
        """.trimIndent(),
      )
      File(root, "tcp6").writeText("  sl  local_address rem_address   st\n")

      val result = GatewaySocketSampler.sample(setOf(8080), root)

      assertTrue(result.available)
      assertTrue(result.partial)
      assertEquals(0, result.activeConnections)
      assertTrue(result.issue?.contains("malformed established row") == true)
      assertEquals(0, result.sessionsByPort[8080])
    } finally {
      root.deleteRecursively()
    }
  }
}
