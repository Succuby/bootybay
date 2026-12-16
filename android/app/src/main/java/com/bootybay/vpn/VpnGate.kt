package com.bootybay.vpn

import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL

/** A connectable location (Kotlin port of core/src/types.ts & vpngate.rs). */
data class Location(
    val id: String,
    val country: String,
    val countryCode: String,
    val ip: String,
    val speedMbps: Double,
    val pingMs: Int?,
    val sessions: Long,
    val score: Long,
    val ovpnConfig: String,
    val proto: String, // "tcp" | "udp" | "unknown"
    val port: Int?,
)

/**
 * Ingestion of the VPN Gate public relay pool — the free location source.
 * Fetch CSV → parse → decode base64 .ovpn → read transport → drop dead →
 * sort fastest-first. No accounts, no VPS.
 */
object VpnGate {
    private const val API = "http://www.vpngate.net/api/iphone/"

    suspend fun fetchLocations(limit: Int? = null): List<Location> = withContext(Dispatchers.IO) {
        val body = httpGet(API)
        var locs = parseCsv(body).filter { l ->
            l.score > 0 && l.ovpnConfig.lineSequence().any { it.trimStart().lowercase().startsWith("remote ") }
        }.sortedWith(
            compareByDescending<Location> { it.speedMbps }.thenBy { it.pingMs ?: Int.MAX_VALUE },
        )
        if (limit != null) locs = locs.take(limit)
        locs
    }

    fun parseCsv(body: String): List<Location> {
        val out = ArrayList<Location>()
        for (raw in body.split('\n')) {
            val line = raw.trimEnd()
            if (line.isEmpty() || line.startsWith("*") || line.startsWith("#")) continue
            val cols = line.split(',')
            if (cols.size < 14) continue
            val host = cols[0]
            val configB64 = cols.last()
            if (host.isEmpty() || configB64.isEmpty()) continue

            val ovpn = decodeB64(configB64)
            val (proto, port) = readProto(ovpn)
            val speedBits = cols[4].trim().toDoubleOrNull() ?: 0.0
            val ping = cols[3].trim().toIntOrNull() ?: 0
            out.add(
                Location(
                    id = host,
                    country = cols[5],
                    countryCode = cols[6],
                    ip = cols[1],
                    speedMbps = Math.round(speedBits / 1_000_000.0 * 10.0) / 10.0,
                    pingMs = if (ping > 0) ping else null,
                    sessions = cols[7].trim().toLongOrNull() ?: 0,
                    score = cols[2].trim().toLongOrNull() ?: 0,
                    ovpnConfig = ovpn,
                    proto = proto,
                    port = port,
                ),
            )
        }
        return out
    }

    private fun decodeB64(s: String): String = try {
        String(Base64.decode(s.filter { !it.isWhitespace() }, Base64.DEFAULT))
    } catch (e: Exception) {
        ""
    }

    private fun readProto(ovpn: String): Pair<String, Int?> {
        var proto = "unknown"
        var port: Int? = null
        for (raw in ovpn.split('\n')) {
            val line = raw.trim().lowercase()
            if (line.startsWith("proto ")) {
                if (line.contains("tcp")) proto = "tcp" else if (line.contains("udp")) proto = "udp"
            } else if (line.startsWith("remote ")) {
                val parts = line.split(Regex("\\s+"))
                if (parts.size >= 3) parts[2].toIntOrNull()?.let { port = it }
                if (parts.size >= 4) {
                    if (parts[3] == "tcp") proto = "tcp" else if (parts[3] == "udp") proto = "udp"
                }
            }
        }
        return Pair(proto, port)
    }

    private fun httpGet(urlStr: String): String {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 15_000
            readTimeout = 15_000
            setRequestProperty("User-Agent", "BootyBay-VPN/0.1 (+https://bootybay.quest)")
        }
        try {
            return conn.inputStream.bufferedReader().use { it.readText() }
        } finally {
            conn.disconnect()
        }
    }
}
