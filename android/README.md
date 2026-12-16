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

## Not wired yet
- **OpenVPN engine (ics-openvpn).** No official Maven artifact exists; integrate
  as a Gradle module (git submodule of `schwabe/ics-openvpn` → include its
  `:main`, or a locally built AAR) and delegate the tunnel from
  `BootyBayVpnService`. See the TODO in `app/build.gradle.kts`.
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
