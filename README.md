# 🏴‍☠️ BootyBay — One-Click Free VPN

**Install. Pick a port on the chart. Set sail.** No accounts, no config, no fees.

BootyBay is a free VPN client for **Windows** and **Android**, dressed as an
antique sea chart: a hand-drawn galleon sails to the country you pick as the
connection comes up, and plants that country's flag when the tunnel is live.

## Downloads
Grab the latest from [Releases](https://github.com/Succuby/bootybay/releases):

- **Windows** — `BootyBay-Setup.exe`. One admin prompt at install; after that
  BootyBay never needs admin again.
- **Android** — `BootyBay.apk` (sideload). Tunnels run through the free,
  open-source **OpenVPN for Android** app
  ([F-Droid](https://f-droid.org/packages/de.blinkt.openvpn/) /
  [Google Play](https://play.google.com/store/apps/details?id=de.blinkt.openvpn));
  BootyBay links you to it on first start.

## Where the free servers come from (~1,100 servers, ~38 countries)
| Source | What it adds |
|---|---|
| [VPN Gate](https://www.vpngate.net) live list | ~100 volunteer relays online right now |
| [vpngate-list-mirror](https://github.com/GeorgeXie2333/vpngate-list-mirror) (MIT) | ~1,000 more VPN Gate relays whose full VPN session was verified in the last 24 h |
| [Riseup VPN](https://riseup.net/vpn) | Anonymous gateways in Paris, Amsterdam, Montreal, Miami, Seattle — no account |

## How it works
**Windows** (Tauri: Rust + WebView2). The installer silently installs the
official, signed **OpenVPN Community** engine with its Interactive Service and
creates BootyBay's own tunnel adapters ("BootyBay" Wintun + "BootyBay TAP"),
so it never clashes with Tailscale, WireGuard or other VPNs. The app stays
unprivileged: it asks the service to start the tunnel and follows it over
OpenVPN's password-protected management interface.

**Android** (Kotlin + WebView). The same chart UI, with a native bridge for
fetching servers and driving OpenVPN for Android through its public
remote-control API.

**Both:** profiles are sanitised (no scripts), servers are certificate-checked,
a 40 s watchdog drops dead relays, and failover tries up to 5 relays in the
same country, skipping operators that refuse ("AUTH_FAILED").

## Repository layout
```
Booty Bay/
├─ desktop/    Windows app (Tauri). The web UI in desktop/src is shared with Android.
│  ├─ src/            chart UI (TypeScript, d3-geo)
│  ├─ src-tauri/      Rust backend: sources, engine, tunnel; NSIS installer hooks
│  └─ scripts/        fetch-vendor.ps1 (downloads the signed OpenVPN MSI), make-icon.mjs
├─ android/    Android app (com.bootybay.vpn): WebView + Sources.kt + Engine.kt
├─ core/       early platform-neutral VPN Gate ingestion (TypeScript)
└─ docs/
```

## Build
- **Windows:** `cd desktop && npm install && powershell scripts/fetch-vendor.ps1 && npm run tauri build`
- **Android:** `cd desktop && npm run build`, then `cd android && gradle assembleDebug`
  (the build copies `desktop/dist` into the APK).

## ⚠️ Honest caveats
VPN Gate relays are volunteer-run: speeds vary, many are in Japan/Korea, servers
drop without warning, and VPN Gate's policy **logs connect/disconnect events**.
BootyBay is a convenience / geo-unblocking tool built on public pools, not a
no-logs privacy guarantee. Use VPN software in line with your local laws.

## License
BootyBay's own code is under the [MIT License](LICENSE). Third-party components
(OpenVPN, Wintun, map data, flags…) keep their own licenses — see
[`NOTICE.md`](NOTICE.md). All trademarks belong to their owners.
