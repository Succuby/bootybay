package com.bootybay.vpn

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.net.Uri
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import de.blinkt.openvpn.api.IOpenVPNAPIService
import de.blinkt.openvpn.api.IOpenVPNStatusCallback
import org.json.JSONObject

/**
 * Tunnel engine on Android = "OpenVPN for Android" (de.blinkt.openvpn, Arne
 * Schwabe's open-source ics-openvpn app, free on F-Droid / Google Play),
 * driven through its public remote-control API (AIDL). BootyBay supplies the
 * server list and the profile; that app runs the tunnel and reports status.
 *
 * Status events mirror the desktop's `tunnel://status` so the shared web UI
 * (ship, flag, failover) works unchanged.
 */
class Engine(
    private val activity: MainActivity,
    private val emit: (String, JSONObject) -> Unit,
) {
    companion object {
        const val PKG = "de.blinkt.openvpn"
        private const val ACTION = "de.blinkt.openvpn.api.IOpenVPNAPIService"
        private const val TIMEOUT_MS = 40_000L
        private val STAGES = setOf(
            "RESOLVE", "TCP_CONNECT", "WAIT", "AUTH", "GET_CONFIG", "ASSIGN_IP", "ADD_ROUTES",
        )
    }

    private var api: IOpenVPNAPIService? = null
    private var callbackRegistered = false
    private val main = Handler(Looper.getMainLooper())

    // current voyage
    private var serverId: String = ""
    private var pendingProfile: String? = null
    private var active = false
    private var connected = false
    private var userStop = false
    private var lastError: Pair<String, String>? = null // (message, reason)
    private var watchdog: Runnable? = null
    private var startedAt = 0L

    fun installed(): Boolean = try {
        activity.packageManager.getPackageInfo(PKG, 0)
        true
    } catch (_: Exception) {
        false
    }

    fun status(): JSONObject {
        val ok = installed()
        return JSONObject()
            .put("installed", ok)
            .put("service", if (api != null) "running" else if (ok) "stopped" else "missing")
            .put("profileDirOk", true)
            .put("ready", ok)
            .put(
                "detail",
                if (ok) "Engine ready."
                else "BootyBay tunnels through the free, open-source \"OpenVPN for Android\" app — install it first.",
            )
            .put("fixLabel", "Get OpenVPN for Android")
    }

    /** Open the engine's store page (Play Store, else F-Droid in a browser). */
    fun openStore() {
        val market = Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$PKG"))
        val fdroid = Intent(Intent.ACTION_VIEW, Uri.parse("https://f-droid.org/packages/$PKG/"))
        main.post {
            try {
                activity.startActivity(market)
            } catch (_: Exception) {
                activity.startActivity(fdroid)
            }
        }
    }

    private val conn = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, binder: IBinder?) {
            api = IOpenVPNAPIService.Stub.asInterface(binder)
            callbackRegistered = false
            if (pendingProfile != null) main.post { continueStart() }
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            api = null
            callbackRegistered = false
        }
    }

    fun bind() {
        if (api != null || !installed()) return
        val i = Intent(ACTION).setPackage(PKG)
        activity.bindService(i, conn, Context.BIND_AUTO_CREATE)
    }

    fun unbind() {
        try {
            if (callbackRegistered) api?.unregisterStatusCallback(callback)
        } catch (_: Exception) {}
        try {
            activity.unbindService(conn)
        } catch (_: Exception) {}
        api = null
    }

    fun connect(id: String, profile: String) {
        if (!installed()) error("Install \"OpenVPN for Android\" first (button at the top).")
        serverId = id
        pendingProfile = profile
        active = true
        connected = false
        userStop = false
        lastError = null
        status("connecting", "Hoisting the sails…", "START")
        main.post { if (api == null) bind() else continueStart() }
    }

    /** Permission steps, then start. Re-entered after each consent screen. */
    fun continueStart() {
        val a = api ?: return bind()
        val profile = pendingProfile ?: return
        try {
            a.prepare(activity.packageName)?.let {
                activity.askPermission(it)
                return
            }
            a.prepareVPNService()?.let {
                activity.askPermission(it)
                return
            }
            if (!callbackRegistered) {
                a.registerStatusCallback(callback)
                callbackRegistered = true
            }
            pendingProfile = null
            startedAt = android.os.SystemClock.elapsedRealtime()
            a.startVPN(profile)
            armWatchdog()
        } catch (e: Exception) {
            fail("OpenVPN for Android refused: ${e.message}", retryable = false, engine = true, reason = "engine")
        }
    }

    fun onPermission(granted: Boolean) {
        if (granted) continueStart()
        else fail("Permission was not granted — BootyBay can't start the tunnel.", false, true, "engine")
    }

    fun disconnect() {
        userStop = true
        pendingProfile = null
        clearWatchdog()
        try {
            api?.disconnect()
        } catch (_: Exception) {}
        if (!connected && active) {
            active = false
            status("disconnected", "Anchors down — disconnected.", null)
        }
    }

    private fun armWatchdog() {
        clearWatchdog()
        val r = Runnable {
            if (active && !connected) {
                lastError = "No tunnel after 40 s — this relay isn't answering." to "timeout"
                try {
                    api?.disconnect()
                } catch (_: Exception) {}
                finish()
            }
        }
        watchdog = r
        main.postDelayed(r, TIMEOUT_MS)
    }

    private fun clearWatchdog() {
        watchdog?.let { main.removeCallbacks(it) }
        watchdog = null
    }

    private val callback = object : IOpenVPNStatusCallback.Stub() {
        override fun newStatus(uuid: String?, state: String?, message: String?, level: String?) {
            main.post { onState(state.orEmpty(), message.orEmpty()) }
        }
    }

    private fun onState(state: String, message: String) {
        if (!active) return
        emit("tunnel://log", JSONObject().put("line", "$state $message"))
        when (state) {
            "CONNECTED" -> {
                connected = true
                clearWatchdog()
                val localIp = message.split(",").getOrNull(1)?.takeIf { it.isNotBlank() }
                status("connected", "Tunnel up — sailing under a false flag.", "CONNECTED", localIp = localIp)
            }
            "AUTH_FAILED" -> lastError = "The relay refused us (AUTH_FAILED) — it is full or busy." to "auth"
            // a late NOPROCESS from the previous relay can land just after a failover start
            "NOPROCESS" -> if (android.os.SystemClock.elapsedRealtime() - startedAt > 2500) finish()
            "RECONNECTING" -> if (connected) {
                connected = false
                status("connecting", "Lost the wind — reconnecting…", "RECONNECTING")
            }
            "NONETWORK" -> status("connecting", "Waiting for a network…", null)
            "USER_VPN_PERMISSION", "USER_VPN_PASSWORD" -> status("connecting", "Waiting for your OK…", null)
            else -> if (state in STAGES) status("connecting", stageText(state), state)
        }
    }

    /** OpenVPN ended: decide what to tell the UI. */
    private fun finish() {
        if (!active) return
        active = false
        clearWatchdog()
        val wasUp = connected
        connected = false
        when {
            userStop -> status("disconnected", "Anchors down — disconnected.", null)
            lastError != null -> fail(lastError!!.first, true, false, lastError!!.second)
            wasUp -> fail("The relay closed the tunnel.", true, false, "closed")
            else -> fail("The relay could not be reached.", true, false, "unreachable")
        }
    }

    private fun stageText(s: String) = when (s) {
        "RESOLVE" -> "Reading the stars…"
        "TCP_CONNECT" -> "Rowing out to the relay…"
        "WAIT" -> "Hailing the relay…"
        "AUTH" -> "Exchanging secret signals…"
        "GET_CONFIG" -> "Receiving sailing orders…"
        "ASSIGN_IP" -> "Raising our colours…"
        "ADD_ROUTES" -> "Charting the routes…"
        else -> "Under way…"
    }

    private fun status(state: String, message: String, stage: String?, localIp: String? = null) {
        emit(
            "tunnel://status",
            JSONObject()
                .put("state", state).put("message", message)
                .put("stage", stage ?: JSONObject.NULL)
                .put("retryable", false).put("engine", false)
                .put("localIp", localIp ?: JSONObject.NULL).put("remoteIp", JSONObject.NULL)
                .put("serverId", serverId).put("reason", JSONObject.NULL),
        )
    }

    private fun fail(message: String, retryable: Boolean, engine: Boolean, reason: String) {
        active = false
        clearWatchdog()
        emit(
            "tunnel://status",
            JSONObject()
                .put("state", "error").put("message", message).put("stage", JSONObject.NULL)
                .put("retryable", retryable).put("engine", engine)
                .put("localIp", JSONObject.NULL).put("remoteIp", JSONObject.NULL)
                .put("serverId", serverId).put("reason", reason),
        )
    }
}
