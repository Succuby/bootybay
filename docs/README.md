# BootyBay docs

The **canonical specification** is PRD v3, kept in the Mastermind planning hub
(not duplicated here, to avoid drift):

- **Spec:** `D:\Mastermind\Planning\bootybay\PRD.md` (v3, 2026-12-16)
- **Live plan / milestones:** `D:\Mastermind\Planning\bootybay\PLAN.md`
- **Original dropped PRD (reference only):** `D:\Mastermind\Planning\bootybay\SOURCE-PRD.md`

## One-paragraph summary
BootyBay is a free VPN client for Windows and Android. You install it with one
double-click (progress bar), open it, pick a location from a live list, and
connect — nothing else. Locations are free, pulled live from the VPN Gate public
relay pool via its CSV API. The engine is OpenVPN (+ Wintun on Windows); the app
reuses Amnezia materials for UX, optional obfuscation, and an optional self-host
node. Stealth is on by default (per-location policy). The UI is an 1900 pirate
map with a sailing ship and a skull-and-crossbones flag. Licence: MIT (BootyBay code); see NOTICE.md.

## Build tracks
- **A — Windows one-click client** (the headline): installer + progress bar,
  OpenVPN engine + Wintun bundled, VPN Gate list → map/list UI → pick + connect.
- **B — Android APK**: same flow via `VpnService` + bundled OpenVPN library.
- **C — Optional extras**: obfuscation toggle, self-host node as a location, Runner Mode.
- **D — Polish & verify**: list refresh/failover, fastest-sort, split tunnel, MTU, leak + speed tests.

## Website
The landing/download site (`bootybay.quest`, Cloudflare Pages + R2) is tracked in
PLAN.md and is **deferred** until the Windows client and APK exist.
