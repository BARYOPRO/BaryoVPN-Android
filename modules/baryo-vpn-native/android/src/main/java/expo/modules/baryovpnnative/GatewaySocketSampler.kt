package expo.modules.baryovpnnative

import java.io.File
import java.net.Inet6Address
import java.net.InetAddress

internal data class GatewaySocketSnapshot(
  val available: Boolean,
  val activeConnections: Int? = null,
  val clientAddresses: List<String> = emptyList(),
  val sessionsByPort: Map<Int, Int> = emptyMap(),
  val clientAddressesByPort: Map<Int, List<String>> = emptyMap(),
  val partial: Boolean = false,
  val familiesRead: List<String> = emptyList(),
  val sampledAt: Long = System.currentTimeMillis(),
  val issue: String? = null,
)

/**
 * Reads established TCP sockets terminating at Xray's configured HTTP/SOCKS
 * listener ports. Each available kernel table is reported independently; a
 * partial sample is never presented as a complete device/session count.
 */
internal object GatewaySocketSampler {
  fun sample(ports: Set<Int>, procRoot: File = File("/proc/self/net")): GatewaySocketSnapshot {
    if (ports.isEmpty()) {
      return GatewaySocketSnapshot(available = false, issue = "Gateway listeners are not configured")
    }

    val socketRows = mutableListOf<Pair<Int, String>>()
    val familiesRead = mutableListOf<String>()
    val issues = mutableListOf<String>()

    listOf("tcp", "tcp6").forEach { table ->
      val file = File(procRoot, table)
      if (!file.isFile || !file.canRead()) {
        issues += "Android does not expose the $table socket table to this app"
        return@forEach
      }

      val tableRows = mutableListOf<Pair<Int, String>>()
      var malformedEstablishedRows = 0
      try {
        file.useLines { lines ->
          lines.drop(1).forEach row@{ line ->
            if (line.isBlank()) return@row
            val columns = line.trim().split(Regex("\\s+"))
            if (columns.size < 4) {
              malformedEstablishedRows += 1
              return@row
            }
            if (columns[3] != "01") return@row
            val local = columns[1].split(':')
            val remote = columns[2].split(':')
            if (local.size != 2) {
              malformedEstablishedRows += 1
              return@row
            }
            val localPort = local[1].toIntOrNull(16)
            if (localPort == null) {
              malformedEstablishedRows += 1
              return@row
            }
            if (localPort !in ports) return@row
            if (remote.size != 2) {
              malformedEstablishedRows += 1
              return@row
            }
            val address = decodeAddress(remote[0], table == "tcp6")
            if (address == null) {
              malformedEstablishedRows += 1
              return@row
            }
            val ip = InetAddress.getByAddress(address)
            if (ip.isAnyLocalAddress || ip.isLoopbackAddress || ip.isMulticastAddress) return@row
            val rawAddress = if (ip is Inet6Address) ip.address else null
            val mappedIpv4 = rawAddress != null &&
              rawAddress.take(10).all { it == 0.toByte() } &&
              rawAddress[10] == 0xff.toByte() && rawAddress[11] == 0xff.toByte()
            val normalizedAddress = if (mappedIpv4) {
              InetAddress.getByAddress(rawAddress!!.copyOfRange(12, 16))
            } else ip
            val normalized = normalizedAddress.hostAddress ?: return@row
            tableRows.add(localPort to normalized)
          }
        }
        socketRows.addAll(tableRows)
        familiesRead += if (table == "tcp") "IPv4 TCP" else "IPv6 TCP"
        if (malformedEstablishedRows > 0) {
          issues += "Skipped $malformedEstablishedRows malformed established row(s) in the $table socket table"
        }
      } catch (error: Throwable) {
        issues += "Could not read the $table socket table: ${error.message?.take(120) ?: "read failed"}"
      }
    }

    if (familiesRead.isEmpty()) {
      return GatewaySocketSnapshot(
        available = false,
        issue = issues.joinToString("; ").take(180).ifBlank { "Android could not read active Gateway sockets" },
      )
    }

    val rowsByPort = socketRows.groupBy { it.first }
    val sessionsByPort = ports.sorted().associateWith { port -> rowsByPort[port]?.size ?: 0 }
    val addressesByPort = ports.sorted().associateWith { port ->
      rowsByPort[port].orEmpty().map { it.second }.distinct().sorted()
    }
    return GatewaySocketSnapshot(
      available = true,
      activeConnections = socketRows.size,
      clientAddresses = socketRows.map { it.second }.distinct().sorted(),
      sessionsByPort = sessionsByPort,
      clientAddressesByPort = addressesByPort,
      partial = issues.isNotEmpty(),
      familiesRead = familiesRead,
      issue = issues.joinToString("; ").take(180).takeIf { it.isNotBlank() },
    )
  }

  private fun decodeAddress(value: String, ipv6: Boolean): ByteArray? {
    val expectedLength = if (ipv6) 32 else 8
    if (value.length != expectedLength || !value.matches(Regex("[0-9a-fA-F]+"))) return null
    val bytes = value.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    if (!ipv6) return bytes.reversedArray()
    // Linux prints tcp6 words in host byte order; reverse each 32-bit word.
    for (offset in 0 until bytes.size step 4) {
      val a = bytes[offset]
      val b = bytes[offset + 1]
      bytes[offset] = bytes[offset + 3]
      bytes[offset + 1] = bytes[offset + 2]
      bytes[offset + 2] = b
      bytes[offset + 3] = a
    }
    return bytes
  }
}
