# BootyBay for Android (`com.bootybay.vpn`)

The same chart UI as the Windows app, running in a WebView, with a small native
bridge:

| File | Role |
|---|---|
| `MainActivity.kt` | WebView host (`WebViewAssetLoader` serves `assets/web`), JS bridge `window.BootyBayAndroid` |
| `Sources.kt` | Free servers: VPN Gate live list + GitHub verified pool + Riseup (port of `desktop/src-tauri/src/sources.rs`) |
| `Engine.kt` | Tunnels via **OpenVPN for Android** (`de.blinkt.openvpn`) and its public remote-control API |
| `aidl/de/blinkt/openvpn/api/*` | That API's definition files (exempt from the GPL by their author) |

## Why OpenVPN for Android
Building an OpenVPN engine into the APK means compiling OpenVPN + OpenSSL with
the NDK. Instead, BootyBay drives the free, open-source OpenVPN for Android app
(F-Droid / Google Play) through the API it publishes for exactly this: BootyBay
picks the server and builds the profile, that app runs the tunnel and reports
its state back. On first start BootyBay offers a button to install it.

## Build
```
cd ../desktop && npm install && npm run build      # the shared web UI -> desktop/dist
cd ../android && gradle assembleDebug              # copies desktop/dist into the APK
```
Output: `app/build/outputs/apk/debug/app-debug.apk`.
