package com.bootybay.vpn

import android.annotation.SuppressLint
import android.content.Intent
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * BootyBay on Android: the same chart UI as Windows (desktop/dist, bundled
 * into assets/web) in a WebView, with a small bridge for the native work —
 * fetching servers (Sources) and running tunnels (Engine).
 *
 * JS → Kotlin: window.BootyBayAndroid.call(id, command, argsJson)
 * Kotlin → JS: window.__bbResolve(id, ok, json) and window.__bbEmit(event, json)
 */
class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private lateinit var engine: Engine

    private val permission =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            engine.onPermission(it.resultCode == RESULT_OK)
        }

    fun askPermission(intent: Intent) = permission.launch(intent)

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        engine = Engine(this) { event, payload -> emit(event, payload) }

        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        web = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            setBackgroundColor(0xFFA9B79F.toInt())
            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                    assets.shouldInterceptRequest(request.url)
            }
            addJavascriptInterface(Bridge(), "BootyBayAndroid")
            loadUrl("https://appassets.androidplatform.net/assets/web/index.html")
        }
        // Android 15+ draws edge-to-edge: keep the page clear of the status and nav
        // bars. WebView ignores its own padding, so pad a container around it.
        val root = android.widget.FrameLayout(this).apply {
            setBackgroundColor(0xFF3B2716.toInt())
            addView(web)
        }
        setContentView(root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        engine.bind()
    }

    override fun onResume() {
        super.onResume()
        engine.bind()
        // back from the store / a consent screen: let the page re-check the engine
        emit("engine://changed", JSONObject())
    }

    override fun onDestroy() {
        engine.unbind()
        web.destroy()
        super.onDestroy()
    }

    private fun js(code: String) = runOnUiThread { web.evaluateJavascript(code, null) }

    fun emit(event: String, payload: JSONObject) =
        js("window.__bbEmit && window.__bbEmit(${JSONObject.quote(event)}, ${JSONObject.quote(payload.toString())})")

    private fun resolve(id: String, ok: Boolean, json: String) =
        js("window.__bbResolve(${JSONObject.quote(id)}, $ok, ${JSONObject.quote(json)})")

    inner class Bridge {
        @JavascriptInterface
        fun call(id: String, command: String, argsJson: String) {
            lifecycleScope.launch {
                try {
                    val args = runCatching { JSONObject(argsJson) }.getOrDefault(JSONObject())
                    val result: String = when (command) {
                        "fetch_servers" -> Sources.fetchAll().toString()
                        "engine_status" -> engine.status().toString()
                        "repair_engine" -> {
                            engine.openStore()
                            engine.status().toString()
                        }
                        "tunnel_connect" -> {
                            val sid = args.getString("serverId")
                            val server = Sources.servers[sid]
                                ?: error("That port is no longer on the chart — refresh the list.")
                            engine.connect(sid, Sources.profile(server, args.optBoolean("stealth", true)))
                            "null"
                        }
                        "tunnel_disconnect" -> {
                            engine.disconnect()
                            "null"
                        }
                        "log_file" -> JSONObject.quote("Status from OpenVPN for Android")
                        else -> error("unknown command $command")
                    }
                    resolve(id, true, result)
                } catch (e: Exception) {
                    resolve(id, false, JSONObject.quote(e.message ?: e.toString()))
                }
            }
        }
    }
}
