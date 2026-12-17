package com.bootybay.vpn

import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.time.Instant

/**
 * Free server sources — the Kotlin twin of desktop/src-tauri/src/sources.rs.
 *
 * 1. VPN Gate live API (~100 relays online now; also gives the shared profile).
 * 2. VPN Gate rolling pool on GitHub (github.com/GeorgeXie2333/vpngate-list-mirror,
 *    MIT): relays whose full VPN session was verified in the last 24 h.
 * 3. Riseup VPN: free, no account, anonymous client certificates.
 *
 * Every VPN Gate relay ships the same profile body; only proto/remote differ.
 */
data class Server(
    val id: String,
    val provider: String,
    val country: String,
    val countryCode: String,
    val city: String?,
    val ip: String,
    val port: Int,
    val proto: String,
    val speedMbps: Double,
    val pingMs: Long?,
    val sessions: Long,
    val score: Long,
    val live: Boolean,
    var verified: Boolean,
    val source: String,
) {
    fun toJson(): JSONObject = JSONObject()
        .put("id", id).put("provider", provider).put("country", country)
        .put("countryCode", countryCode).put("city", city ?: JSONObject.NULL)
        .put("ip", ip).put("port", port).put("proto", proto).put("speedMbps", speedMbps)
        .put("pingMs", pingMs ?: JSONObject.NULL).put("sessions", sessions).put("score", score)
        .put("live", live).put("verified", verified).put("source", source)
}

object Sources {
    private const val VPNGATE_API = "http://www.vpngate.net/api/iphone/"
    private val POOL_URLS = listOf(
        "https://raw.githubusercontent.com/GeorgeXie2333/vpngate-list-mirror/main/pool/servers.json",
        "https://cdn.jsdelivr.net/gh/GeorgeXie2333/vpngate-list-mirror@main/pool/servers.json",
    )
    private const val POOL_BASE = "https://raw.githubusercontent.com/GeorgeXie2333/vpngate-list-mirror/main/"
    private const val RISEUP_EIP = "https://api.black.riseup.net/3/config/eip-service.json"
    private const val RISEUP_CERT = "https://api.black.riseup.net/3/cert"
    private const val RISEUP_CA = "https://black.riseup.net/ca.crt"
    private const val RISEUP_CA_SHA256 = "825fe0695d0134e7b7c80dd624cf33780d8e5e7fbd782ca0c8a87e24e108b468"

    @Volatile var servers: Map<String, Server> = emptyMap()
        private set
    @Volatile var vpngateTemplate: String? = null
        private set

    private fun http(url: String, method: String = "GET"): String {
        val c = URL(url).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 12_000
        c.readTimeout = 40_000
        c.setRequestProperty("User-Agent", "BootyBay-VPN/0.2 (+https://github.com/Succuby/bootybay)")
        try {
            if (c.responseCode !in 200..299) throw IllegalStateException("HTTP ${c.responseCode}")
            return c.inputStream.bufferedReader().use { it.readText() }
        } finally {
            c.disconnect()
        }
    }

    private fun b64(s: String): String = try {
        String(Base64.decode(s.filter { !it.isWhitespace() }, Base64.DEFAULT))
    } catch (_: Exception) { "" }

    fun template(ovpn: String): String = ovpn.lines().filterNot {
        val t = it.trimStart().lowercase()
        t.startsWith("proto ") || t.startsWith("remote ")
    }.joinToString("\n")

    private fun readRemote(ovpn: String): Triple<String, Int, String>? {
        var proto = "udp"
        var remote: Pair<String, Int>? = null
        for (raw in ovpn.lines()) {
            val l = raw.trim().lowercase()
            if (l.startsWith("proto ")) proto = if ("tcp" in l) "tcp" else "udp"
            else if (l.startsWith("remote ") && remote == null) {
                val p = l.split(Regex("\\s+"))
                remote = (p.getOrNull(1) ?: return null) to (p.getOrNull(2)?.toIntOrNull() ?: 1194)
                p.getOrNull(3)?.let { proto = if ("tcp" in it) "tcp" else "udp" }
            }
        }
        return remote?.let { Triple(it.first, it.second, proto) }
    }

    private fun round1(x: Double) = Math.round(x * 10.0) / 10.0

    private fun fetchLive(): Pair<List<Server>, String?> {
        val body = http(VPNGATE_API)
        var tpl: String? = null
        val out = mutableListOf<Server>()
        for (line in body.lines()) {
            if (line.isBlank() || line.startsWith("*") || line.startsWith("#")) continue
            val c = line.trimEnd().split(",")
            if (c.size < 15) continue
            val ovpn = b64(c.last())
            val (host, port, proto) = readRemote(ovpn) ?: continue
            if (tpl == null && "<ca>" in ovpn) tpl = template(ovpn)
            val score = c[2].trim().toLongOrNull() ?: 0
            if (score <= 0) continue
            val ping = c[3].trim().toLongOrNull() ?: 0
            out += Server(
                "vg:$host:$port", "vpngate", c[5], c[6].uppercase(), null, host, port, proto,
                round1((c[4].trim().toDoubleOrNull() ?: 0.0) / 1e6), ping.takeIf { it > 0 },
                c[7].trim().toLongOrNull() ?: 0, score, true, false, "VPN Gate live list",
            )
        }
        return out to tpl
    }

    private fun num(o: JSONObject, k: String): Double = when (val v = o.opt(k)) {
        is Number -> v.toDouble()
        is String -> v.trim().toDoubleOrNull() ?: 0.0
        else -> 0.0
    }

    private fun fetchPool(): Pair<List<Server>, String?> {
        var err: Exception? = null
        for (url in POOL_URLS) {
            try {
                val list = JSONObject(http(url)).getJSONArray("servers")
                val now = Instant.now().epochSecond
                val out = mutableListOf<Server>()
                var tplPath: String? = null
                for (i in 0 until list.length()) {
                    val s = list.getJSONObject(i)
                    val probe = s.optJSONObject("vpn_probe") ?: continue
                    if (probe.optString("status") != "verified") continue
                    val ok = runCatching { Instant.parse(probe.optString("last_success_at")).epochSecond }
                        .getOrNull()?.let { now - it < 24 * 3600 } ?: false
                    if (!ok) continue
                    val t = s.optJSONArray("probe_targets")?.optJSONObject(0) ?: continue
                    val ip = t.optString("ip")
                    if (ip.isEmpty()) continue
                    val port = num(t, "port").toInt().takeIf { it > 0 } ?: continue
                    if (tplPath == null) tplPath = s.optJSONObject("config")?.optString("path")
                    out += Server(
                        "vg:$ip:$port", "vpngate", s.optString("country_name"),
                        s.optString("country_code").uppercase(), null, ip, port,
                        probe.optString("protocol", "tcp"), round1(num(s, "speed_bps") / 1e6),
                        num(s, "ping_ms").toLong().takeIf { it > 0 }, num(s, "num_vpn_sessions").toLong(),
                        num(s, "score").toLong(), false, true,
                        "VPN Gate pool (GitHub mirror, verified < 24 h)",
                    )
                }
                return out to tplPath
            } catch (e: Exception) {
                err = e
            }
        }
        throw err ?: IllegalStateException("pool unavailable")
    }

    private fun fetchRiseup(): List<Server> {
        val v = JSONObject(http(RISEUP_EIP))
        val locs = v.optJSONObject("locations") ?: JSONObject()
        val out = mutableListOf<Server>()
        val gws = v.getJSONArray("gateways")
        for (i in 0 until gws.length()) {
            val g = gws.getJSONObject(i)
            val ip = g.optString("ip_address")
            val loc = g.optString("location")
            val transports = g.optJSONObject("capabilities")?.optJSONArray("transport") ?: JSONArray()
            val openvpn = (0 until transports.length()).any { transports.getJSONObject(it).optString("type") == "openvpn" }
            if (ip.isEmpty() || !openvpn) continue
            val cc = locs.optJSONObject(loc)?.optString("country_code").orEmpty().uppercase()
            out += Server(
                "rv:${g.optString("host")}", "riseup", cc, cc, loc, ip, 1194, "udp",
                0.0, null, 0, 0, true, false, "Riseup VPN (anonymous, no account)",
            )
        }
        return out
    }

    /** All sources in parallel; returns the JSON catalog the web UI expects. */
    suspend fun fetchAll(): JSONObject = withContext(Dispatchers.IO) {
        coroutineScope {
            val live = async { runCatching { fetchLive() } }
            val pool = async { runCatching { fetchPool() } }
            val riseup = async { runCatching { fetchRiseup() } }
            val all = LinkedHashMap<String, Server>()
            val reports = JSONArray()
            fun report(name: String, ok: Boolean, count: Int, note: String) =
                reports.put(JSONObject().put("name", name).put("ok", ok).put("count", count).put("note", note))

            var tpl: String? = null
            live.await().fold({ (list, t) ->
                tpl = t
                list.forEach { all[it.id] = it }
                report("VPN Gate live list", true, list.size, "vpngate.net, online right now")
            }, { report("VPN Gate live list", false, 0, it.message ?: "failed") })

            pool.await().fold({ (list, path) ->
                var added = 0
                for (s in list) {
                    val existing = all[s.id]
                    if (existing != null) existing.verified = true else { all[s.id] = s; added++ }
                }
                if (tpl == null && path != null) {
                    tpl = runCatching {
                        val o = b64(JSONObject(http(POOL_BASE + path)).getString("openvpn_config_base64"))
                        if ("<ca>" in o) template(o) else null
                    }.getOrNull()
                }
                report("VPN Gate pool (GitHub)", true, added, "github.com/GeorgeXie2333/vpngate-list-mirror, verified < 24 h")
            }, { report("VPN Gate pool (GitHub)", false, 0, it.message ?: "failed") })

            riseup.await().fold({ list ->
                list.forEach { all[it.id] = it }
                report("Riseup VPN", true, list.size, "riseup.net, anonymous, no account")
            }, { report("Riseup VPN", false, 0, it.message ?: "failed") })

            if (tpl == null) all.values.removeAll { it.provider == "vpngate" }
            if (all.isEmpty()) throw IllegalStateException("No source answered.")
            if (tpl != null) vpngateTemplate = tpl
            servers = all
            JSONObject()
                .put("servers", JSONArray().apply { all.values.forEach { put(it.toJson()) } })
                .put("sources", reports)
        }
    }

    private fun pem(text: String, kind: String): String? {
        val b = "-----BEGIN $kind-----"
        val e = "-----END $kind-----"
        val a = text.indexOf(b).takeIf { it >= 0 } ?: return null
        val z = text.indexOf(e, a).takeIf { it >= 0 } ?: return null
        return text.substring(a, z + e.length)
    }

    /** Full OpenVPN profile for a server (Riseup fetches a fresh anonymous cert). */
    suspend fun profile(s: Server, stealth: Boolean): String = withContext(Dispatchers.IO) {
        val base = if (s.provider == "riseup") {
            val ca = pem(http(RISEUP_CA), "CERTIFICATE") ?: error("Riseup CA: no certificate")
            val der = Base64.decode(ca.lines().filterNot { it.startsWith("-----") }.joinToString(""), Base64.DEFAULT)
            val sha = MessageDigest.getInstance("SHA-256").digest(der).joinToString("") { "%02x".format(it) }
            if (sha != RISEUP_CA_SHA256) error("Riseup CA fingerprint mismatch — refusing to connect.")
            val kc = http(RISEUP_CERT, "POST")
            val key = pem(kc, "RSA PRIVATE KEY") ?: pem(kc, "PRIVATE KEY") ?: error("Riseup: no key")
            val cert = pem(kc, "CERTIFICATE") ?: error("Riseup: no cert")
            val udp = "remote ${s.ip} 1194 udp\n"
            val tcp = "remote ${s.ip} 80 tcp\nremote ${s.ip} 53 tcp\n"
            "client\ndev tun\n${if (stealth) tcp + udp else udp + tcp}nobind\npersist-key\n" +
                "cipher AES-256-GCM\ndata-ciphers AES-256-GCM\nauth SHA512\n" +
                "tls-cipher TLS-ECDHE-ECDSA-WITH-AES-256-GCM-SHA384\ntls-version-min 1.2\n" +
                "keepalive 10 30\n<ca>\n$ca\n</ca>\n<cert>\n$cert\n</cert>\n<key>\n$key\n</key>\n"
        } else {
            val tpl = vpngateTemplate ?: error("No VPN Gate profile loaded — refresh the list.")
            "proto ${s.proto}\nremote ${s.ip} ${s.port}\n$tpl"
        }
        sanitize(base) + "\n# --- BootyBay ---\nremote-cert-tls server\nconnect-timeout 12\n" +
            "connect-retry-max 1\nserver-poll-timeout 12\nhand-window 20\nverb 3\n"
    }

    /** Drop comments and script-running directives; keep inline blocks verbatim. */
    private fun sanitize(profile: String): String {
        val deny = setOf(
            "up", "down", "script-security", "plugin", "route-up", "route-pre-down", "ipchange",
            "tls-verify", "learn-address", "client-connect", "client-disconnect",
            "auth-user-pass-verify", "management", "log", "log-append", "config", "verb",
            "windows-driver", "dev-node",
        )
        var inline = false
        return profile.lines().mapNotNull { l ->
            val t = l.trim()
            when {
                t.startsWith("<") -> { inline = !t.startsWith("</"); t }
                inline -> t
                t.isEmpty() || t.startsWith("#") || t.startsWith(";") -> null
                t.split(Regex("\\s+")).first().lowercase() in deny -> null
                else -> t
            }
        }.joinToString("\n")
    }
}
