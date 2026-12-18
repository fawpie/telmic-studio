package com.telmic.studio

import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.SocketTimeoutException

data class DiscoveredPc(
    val hostName: String,
    val ip: String,
    val tcpPort: Int,
)

object LanDiscovery {
    private const val DISCOVERY_PORT = 47824

    fun discover(timeoutMs: Int = 1600): DiscoveredPc? {
        var socket: DatagramSocket? = null
        return try {
            socket = DatagramSocket()
            socket.broadcast = true
            socket.soTimeout = timeoutMs

            val msg = "TELMIC_DISCOVER".toByteArray(Charsets.UTF_8)
            val broadcastAddr = InetAddress.getByName("255.255.255.255")
            socket.send(DatagramPacket(msg, msg.size, broadcastAddr, DISCOVERY_PORT))

            val buf = ByteArray(1024)
            val resp = DatagramPacket(buf, buf.size)
            socket.receive(resp)

            val jsonStr = String(resp.data, 0, resp.length, Charsets.UTF_8)
            val obj = JSONObject(jsonStr)
            val host = obj.optString("host", "TelMic PC")
            val port = obj.optInt("tcpPort", 47823)
            val ipsArr = obj.optJSONArray("ips")
            val ip = if (ipsArr != null && ipsArr.length() > 0) {
                ipsArr.optString(0, resp.address.hostAddress ?: "")
            } else {
                resp.address.hostAddress ?: ""
            }
            if (ip.isNotBlank()) DiscoveredPc(host, ip, port) else null
        } catch (_: SocketTimeoutException) {
            null
        } catch (_: Exception) {
            null
        } finally {
            try { socket?.close() } catch (_: Exception) {}
        }
    }
}
