# @bootybay/core

Platform-neutral ingestion of the **VPN Gate** public relay pool — the free
location source behind BootyBay (no VPS, no accounts). The Windows client and
the Android app both consume this shape (ported to Kotlin on Android).

## What it does
1. Fetches the live CSV from the VPN Gate API (`http://www.vpngate.net/api/iphone/`).
2. Parses each relay row (country, speed, ping, sessions, score).
3. Decodes the base64 OpenVPN profile into a ready-to-use `.ovpn`.
4. Reads the transport (prefers OpenVPN **TCP/443** for stealth — see PRD §5).
5. Drops dead relays, filters to valid profiles, sorts **fastest-first**.

## Run the live smoke test
Needs only Node ≥ 22.6 (uses `--experimental-strip-types`; no install required):

```powershell
cd "D:\claude app\Booty Bay\core"
npm run fetch
```

Optional type-check (installs dev deps):

```powershell
npm install
npm run typecheck
```

## API
- `fetchLocations(opts?)` → `Promise<Location[]>` — live, cleaned, sorted.
- `parseVpnGateCsv(body)` / `toLocation(server)` / `decodeOvpn(b64)` / `readProto(ovpn)` — building blocks.

See [`src/types.ts`](src/types.ts) for `Location` / `VpnGateServer`.

## Honest caveats (surfaced, not hidden)
VPN Gate relays are volunteer-run: speeds vary, many are in JP/KR, servers drop
without warning, and VPN Gate logs connect/disconnect events. The UI shows
speed/ping so users pick good ones and falls back when a relay dies.
