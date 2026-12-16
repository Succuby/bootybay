# Third-party notices

BootyBay is distributed under the **GNU General Public License v3.0 or later**
(see [`LICENSE`](LICENSE)). It is assembled from and/or bundles the components
below. Each remains under its own licence; its copyright belongs to its authors.
When BootyBay is distributed, corresponding source for its GPL components is
offered as the GPL requires.

| Component | Upstream | Licence | Role in BootyBay |
|---|---|---|---|
| OpenVPN (community client / openvpn3) | https://openvpn.net / github.com/OpenVPN | GPL-2.0 | VPN connection engine |
| Wintun | https://www.wintun.net | GPL-2.0 (with linking exception) | Windows TUN driver |
| Amnezia (`amnezia-client`, AmneziaWG) | https://github.com/amnezia-vpn | GPL-3.0 | Client/UX patterns, optional obfuscation, optional self-host node |
| ics-openvpn (Android OpenVPN library) | https://github.com/schwabe/ics-openvpn | GPL-2.0 | Android tunnel (planned) |
| VPN Gate relay pool + CSV API | https://www.vpngate.net | Public academic service | Free location list |

> **Trademarks.** "OpenVPN", "Amnezia", "Wintun", "VPN Gate", and "SoftEther" are
> the marks of their respective owners. BootyBay is an independent project and is
> not endorsed by or affiliated with any of them.

> **VPN Gate.** The relay pool is operated by the University of Tsukuba as an
> academic experiment. Its servers are volunteer-run and its policy logs
> connect/disconnect events. BootyBay surfaces this to users (see README caveats).

These notices will be kept in step as components are actually vendored into the
Windows and Android builds.
