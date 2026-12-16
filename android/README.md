# BootyBay — Android (`com.bootybay.vpn`)

Native Kotlin app (arm64-v8a) that uses Android's `VpnService`, with the
OpenVPN engine to be provided by an **ics-openvpn-derived** library
(Q-ANDROID-BASE, resolved 2026-12-16). Install = open the APK, one permission tap.

## What's here (early skeleton)
- `VpnGate.kt` — Kotlin port of the VPN Gate ingestion (fetch → parse → decode
  `.ovpn` → read transport → drop dead → sort fastest-first). Mirrors
  `../core/src/vpngate.ts` and `../desktop/src-tauri/src/vpngate.rs`.
- `MainActivity.kt` — pulls the live list and shows it; wires the one-time
  system VPN consent (`VpnService.prepare`) → start the tunnel service.
- `BootyBayVpnService.kt` — `VpnService` lifecycle skeleton; marks where the
  decoded profile is handed to the OpenVPN engine.
- Gradle (Kotlin DSL) + version catalog + manifest + minimal Material3 UI.

## OpenVPN engine (B1, in progress)
`schwabe/ics-openvpn` is now vendored as a git submodule at
[`ics-openvpn/`](ics-openvpn/) (with its native submodules: openssl, openvpn,
openvpn3, mbedtls, lz4, asio). Two things remain to make Connect tunnel:

1. **Build the native engine.** ics-openvpn compiles OpenVPN + OpenSSL from C
   via the NDK (cmake + swig + perl). It builds cleanly on **Linux**; on Windows
   it's painful and this PC currently lacks the NDK/cmake and has no working WSL.
   **Recommended path: a GitHub Actions (Linux) build** that produces the APK as
   a CI artifact — reproducible, no local native toolchain needed.
2. **Consume it.** ics-openvpn's `:main` is an *application* module, so it can't
   be a plain `implementation(project(...))` dependency. Either add a thin
   library shim around it, or build its APK/AAR in CI. Then delegate from
   `BootyBayVpnService` using `de.blinkt.openvpn` (`ConfigParser` → `VpnProfile`
   → `VPNLaunchHelper.startOpenVpn`).
- **Launcher icon.** Uses the Android default for now; the pirate logo
  (`../assets/bootybay-logo.png`) comes later via Asset Studio / mipmaps.
- Pirate-map UI (ship/flag) — currently a plain list; the map comes with the engine.

## Build (needs toolchain not yet installed)
Requires a JDK 17 and the Android SDK (via Android Studio, or `sdkmanager`).
The Gradle **wrapper jar** is not committed — generate it once with
`gradle wrapper` or by opening the project in Android Studio, then:

```powershell
cd "D:\claude app\Booty Bay\android"
.\gradlew.bat assembleDebug      # → app/build/outputs/apk/debug/app-debug.apk
```

Release APKs must be signed (`*.keystore` is git-ignored; never commit it).
