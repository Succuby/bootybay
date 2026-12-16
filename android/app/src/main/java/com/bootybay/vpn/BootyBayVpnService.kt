package com.bootybay.vpn

import android.content.Intent
import android.net.VpnService
import android.os.ParcelFileDescriptor
import android.util.Log

/**
 * BootyBay tunnel service.
 *
 * SKELETON: the OpenVPN engine (ics-openvpn, Q-ANDROID-BASE) is not wired in
 * yet — see the TODO in app/build.gradle.kts. For now this shows the
 * VpnService lifecycle and where the decoded `.ovpn` profile will be handed to
 * the engine, which will build the tunnel (routes/DNS/MTU/keepalive) via the
 * [VpnService.Builder] and own the [ParcelFileDescriptor].
 */
class BootyBayVpnService : VpnService() {

    private var tunnel: ParcelFileDescriptor? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_DISCONNECT -> {
                stopTunnel()
                stopSelf()
                return START_NOT_STICKY
            }
            else -> {
                val ovpn = intent?.getStringExtra(EXTRA_OVPN_CONFIG).orEmpty()
                val name = intent?.getStringExtra(EXTRA_LOCATION_NAME) ?: "location"
                Log.i(TAG, "Connect requested → $name (${ovpn.length} bytes of OpenVPN config)")
                // TODO: pass `ovpn` to the ics-openvpn engine; it will call
                // Builder().addAddress/addRoute/addDnsServer/setMtu/establish()
                // and manage the session. Stealth policy (PRD §5) prefers the
                // TCP/443 profile when the relay offers one.
                return START_STICKY
            }
        }
    }

    private fun stopTunnel() {
        tunnel?.close()
        tunnel = null
    }

    override fun onDestroy() {
        stopTunnel()
        super.onDestroy()
    }

    companion object {
        private const val TAG = "BootyBayVpn"
        const val EXTRA_OVPN_CONFIG = "com.bootybay.vpn.OVPN_CONFIG"
        const val EXTRA_LOCATION_NAME = "com.bootybay.vpn.LOCATION_NAME"
        const val ACTION_DISCONNECT = "com.bootybay.vpn.DISCONNECT"
    }
}
