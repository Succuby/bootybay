package com.bootybay.vpn

import android.content.Intent
import android.net.VpnService
import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.bootybay.vpn.databinding.ActivityMainBinding
import kotlinx.coroutines.launch

/**
 * BootyBay home: pull the live free-location list and show it. Connecting is
 * stubbed until the OpenVPN engine lands (BootyBayVpnService), but the one-time
 * system VPN consent flow (VpnService.prepare) is wired so the UX is in place.
 */
class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private var locations: List<Location> = emptyList()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)
        binding.refresh.setOnClickListener { loadLocations() }
        loadLocations()
    }

    private fun loadLocations() {
        binding.status.text = getString(R.string.loading)
        lifecycleScope.launch {
            try {
                locations = VpnGate.fetchLocations(limit = 60)
                binding.status.text = getString(R.string.ports_charted, locations.size)
                binding.list.text = locations.joinToString("\n") { l ->
                    val transport =
                        if (l.proto == "tcp" && l.port == 443) "⚓ TCP/443"
                        else "${l.proto}/${l.port ?: "?"}"
                    val ping = l.pingMs?.let { ", $it ms" } ?: ""
                    "🏴 ${l.country.ifEmpty { l.countryCode }} — " +
                        "%.1f Mbps$ping · $transport".format(l.speedMbps)
                }
            } catch (e: Exception) {
                binding.status.text = getString(R.string.error_fmt, e.message ?: "unknown")
            }
        }
    }

    /** One-time system VPN consent; required before a VpnService can run. */
    private fun ensureVpnConsentThenConnect(location: Location) {
        val prepare = VpnService.prepare(this)
        if (prepare != null) {
            vpnConsent.launch(prepare)
            pending = location
        } else {
            startTunnel(location)
        }
    }

    private var pending: Location? = null
    private val vpnConsent =
        registerForActivityResult(androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult()) { result ->
            if (result.resultCode == RESULT_OK) pending?.let { startTunnel(it) }
            pending = null
        }

    private fun startTunnel(location: Location) {
        val intent = Intent(this, BootyBayVpnService::class.java).apply {
            putExtra(BootyBayVpnService.EXTRA_OVPN_CONFIG, location.ovpnConfig)
            putExtra(BootyBayVpnService.EXTRA_LOCATION_NAME, location.country.ifEmpty { location.countryCode })
        }
        startService(intent)
    }
}
