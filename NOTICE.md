# Third-party notices

BootyBay's own source code is licensed under the **MIT License** (see
[`LICENSE`](LICENSE)). It uses, bundles or talks to the components below; each
keeps its own licence, and its copyright belongs to its authors.

| Component | Upstream | Licence | Role in BootyBay |
|---|---|---|---|
| OpenVPN Community (official signed MSI: openvpn.exe, Interactive Service, tapctl, TAP-Windows6 + Wintun drivers) | https://openvpn.net · https://github.com/OpenVPN/openvpn | GPL-2.0 | Windows tunnel engine. Shipped unmodified as a separate program inside the installer and installed with its own installer; source at the upstream link. |
| OpenVPN for Android (de.blinkt.openvpn) | https://github.com/schwabe/ics-openvpn | GPL-2.0 (app); the remote-control API files are exempt from the GPL | Android tunnel engine — a separate app the user installs. BootyBay only includes its API definition files (`android/app/src/main/aidl/de/blinkt/openvpn/api`, `APIVpnProfile.java`), which their author exempts from the GPLv2. |
| VPN Gate relay pool + CSV API | https://www.vpngate.net | Public academic service | Free server list (live) |
| vpngate-list-mirror (rolling verified pool) | https://github.com/GeorgeXie2333/vpngate-list-mirror | MIT | ~1,000 extra VPN Gate relays verified in the last 24 h |
| Riseup VPN (LEAP platform) | https://riseup.net/vpn | Free service, open-source software | Free anonymous gateways (no account) |
| Natural Earth via world-atlas | https://github.com/topojson/world-atlas | Public domain / ISC | World map shapes |
| d3-geo, d3-zoom, d3-selection, d3-transition, topojson-client | https://d3js.org | ISC | Map drawing and zoom |
| flag-icons | https://github.com/lipis/flag-icons | MIT | Country flags |
| i18n-iso-countries | https://github.com/michaelwittig/node-i18n-iso-countries | MIT | Country names and ISO codes |
| Tauri | https://tauri.app | MIT / Apache-2.0 | Windows app shell |

> **Trademarks.** "OpenVPN", "Wintun", "VPN Gate", "Riseup", and "SoftEther" are
> the marks of their respective owners. BootyBay is an independent project and is
> not endorsed by or affiliated with any of them.

> **VPN Gate.** The relay pool is operated by the University of Tsukuba as an
> academic experiment. Its servers are volunteer-run and its policy logs
> connect/disconnect events. BootyBay surfaces this to users (see README caveats).
