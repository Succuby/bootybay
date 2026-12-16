<!-- BootyBay logo goes here: assets/bootybay-logo.png -->

# 🏴‍☠️ BootyBay — One-Click Free VPN

**Double-click. Watch a progress bar. Open it. Pick a location. Connect.** That's
the whole thing. No accounts, no config, no setup — for you or anyone you share
it with.

BootyBay is a **free VPN client** for **Windows** and **Android**, wrapped in an
1900 pirate-map UI: a parchment chart, a pirate ship that sails to your chosen
port, and a skull-and-crossbones flag planted when the tunnel is up.

## Why it's free
The locations come from the **VPN Gate public relay pool** — thousands of
volunteer OpenVPN relays across many countries, run by the University of Tsukuba
/ SoftEther project. No VPS, no cloud bill, no self-hosting required. BootyBay
fetches that live list, decodes each server's OpenVPN profile, and shows them as
a plain list by country and speed.

## How it's built
Assembled from existing, proven parts rather than a VPN written from scratch:

| Piece | Reused from | Role |
|---|---|---|
| Connection engine | **OpenVPN** (community client / openvpn3) | Talks to VPN Gate relays |
| Network driver | **Wintun** (Windows) | The tunnel interface |
| Client UX / obfuscation / self-host | **Amnezia** (`amnezia-client`) | Optional DPI-resistance + optional own node |
| Android tunnel | `VpnService` + OpenVPN library (ics-openvpn-derived) | APK |
| Free locations | **VPN Gate** CSV API | The location list |

Because it reuses OpenVPN (GPLv2) and Amnezia (GPLv3), **BootyBay is GPLv3** —
itself free and open-source. See [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md).

## Stealth by default
BootyBay connects in the stealthiest mode available with zero setup. Because
obfuscation needs *both ends* to speak it, the policy is per-location:
- **VPN Gate relays** (third-party): best-available stealth — prefer OpenVPN over
  **TCP/443** (HTTPS-like), TLS modes over plain UDP.
- **Your own node** (optional self-host): full **AmneziaWG** junk-packet obfuscation.

One "off for max speed" switch; on is the default.

## Status
🚧 Early scaffold. Working today:
- [`core/`](core/) — **VPN Gate ingestion** (fetch → parse → decode `.ovpn` →
  stealth-aware sort). Runs live against the real API: `cd core && npm run fetch`.

Next up: Windows one-click client, then the Android APK. Live checklist lives in
the project plan (`D:\Mastermind\Planning\bootybay\PLAN.md`); the canonical spec
is PRD v3 (see [`docs/`](docs/)).

## Repository layout
```
Booty Bay/
├─ core/       VPN Gate ingestion (TypeScript, platform-neutral)   ← works now
├─ desktop/    Windows one-click client                            ← next
├─ android/    BootyBay.apk (com.bootybay.vpn)                     ← next
├─ assets/     logo + map art
└─ docs/       spec pointers
```

## ⚠️ Honest caveats
VPN Gate relays are volunteer-run — speeds vary, many are in Japan/Korea, servers
drop without warning, and VPN Gate's policy **logs connect/disconnect events**.
BootyBay surfaces speed/ping so you pick good ones and reconnects when a relay
dies. It is a convenience/geo-unblocking tool built on a public pool, not a
no-logs privacy guarantee.

---
*BootyBay is free software under the GNU GPL v3. It reuses OpenVPN and Amnezia;
all trademarks belong to their owners. Use VPN software in accordance with your
local laws.*
