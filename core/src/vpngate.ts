// BootyBay — VPN Gate public relay pool ingestion.
//
// VPN Gate (University of Tsukuba / SoftEther project) publishes a live CSV of
// thousands of volunteer OpenVPN relays, each carrying a base64 .ovpn profile.
// This module fetches that list, parses it, decodes the profiles, and turns it
// into the Location list the pirate-map UI shows. No accounts, no VPS.
//
// API: http://www.vpngate.net/api/iphone/  (plain HTTP by design)
// Reference format (header line, prefixed with '#'):
//   #HostName,IP,Score,Ping,Speed,CountryLong,CountryShort,NumVpnSessions,
//    Uptime,TotalUsers,TotalTraffic,Owner,Message,OpenVPN_ConfigData_Base64

import type { Location, VpnGateServer, VpnProto } from "./types.ts";

export const VPNGATE_API = "http://www.vpngate.net/api/iphone/";

/** Fixed column order of the VPN Gate CSV (the base64 config is always last). */
const COLUMNS = [
  "HostName", "IP", "Score", "Ping", "Speed", "CountryLong", "CountryShort",
  "NumVpnSessions", "Uptime", "TotalUsers", "TotalTraffic", "Owner", "Message",
  "OpenVPN_ConfigData_Base64",
] as const;

const num = (v: string | undefined): number => {
  const n = Number((v ?? "").trim());
  return Number.isFinite(n) ? n : 0;
};

/**
 * Parse the raw CSV body into server rows.
 * The feed brackets the table with '*vpn_servers' / '*' marker lines and a
 * '#'-prefixed header. The config column never contains commas (base64), so it
 * is always the last field; any stray commas in Message are folded back in.
 */
export function parseVpnGateCsv(body: string): VpnGateServer[] {
  const out: VpnGateServer[] = [];
  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    if (!line || line.startsWith("*") || line.startsWith("#")) continue;
    const cols = line.split(",");
    if (cols.length < COLUMNS.length) continue; // malformed / short row

    const config = cols[cols.length - 1] ?? "";
    // columns 0..11 are fixed; Message (12) may hold commas; config is last.
    const message = cols.slice(12, cols.length - 1).join(",");

    const server: VpnGateServer = {
      hostName: cols[0] ?? "",
      ip: cols[1] ?? "",
      score: num(cols[2]),
      ping: num(cols[3]),
      speed: num(cols[4]),
      countryLong: cols[5] ?? "",
      countryShort: cols[6] ?? "",
      numVpnSessions: num(cols[7]),
      uptime: num(cols[8]),
      totalUsers: num(cols[9]),
      totalTraffic: num(cols[10]),
      owner: cols[11] ?? "",
      message,
      openVpnConfigBase64: config,
    };
    if (server.hostName && server.openVpnConfigBase64) out.push(server);
  }
  return out;
}

/** Decode a base64 .ovpn blob to text (Node Buffer, else atob fallback). */
export function decodeOvpn(base64: string): string {
  const clean = base64.replace(/\s+/g, "");
  if (typeof Buffer !== "undefined") return Buffer.from(clean, "base64").toString("utf8");
  // Browser/WebView fallback.
  const bin = atob(clean);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder("utf-8").decode(bytes);
}

/** Pull the transport + remote port out of a decoded .ovpn profile. */
export function readProto(ovpn: string): { proto: VpnProto; port: number | null } {
  let proto: VpnProto = "unknown";
  let port: number | null = null;
  for (const l of ovpn.split(/\r?\n/)) {
    const line = l.trim().toLowerCase();
    if (line.startsWith("proto ")) {
      if (line.includes("tcp")) proto = "tcp";
      else if (line.includes("udp")) proto = "udp";
    } else if (line.startsWith("remote ")) {
      // "remote <host> <port> [proto]"
      const parts = line.split(/\s+/);
      if (parts[2]) { const p = Number(parts[2]); if (Number.isFinite(p)) port = p; }
      if (parts[3] === "tcp") proto = "tcp";
      else if (parts[3] === "udp") proto = "udp";
    }
  }
  return { proto, port };
}

const bitsToMbps = (bits: number): number => Math.round((bits / 1_000_000) * 10) / 10;

/** Turn a raw server row into the UI-facing Location (decodes its profile). */
export function toLocation(s: VpnGateServer): Location {
  const ovpnConfig = decodeOvpn(s.openVpnConfigBase64);
  const { proto, port } = readProto(ovpnConfig);
  return {
    id: s.hostName,
    country: s.countryLong,
    countryCode: s.countryShort,
    ip: s.ip,
    speedMbps: bitsToMbps(s.speed),
    pingMs: s.ping > 0 ? s.ping : null,
    sessions: s.numVpnSessions,
    score: s.score,
    ovpnConfig,
    proto,
    port,
  };
}

export interface FetchOptions {
  /** Drop relays whose score is 0 (VPN Gate's "dead" marker). Default true. */
  dropDead?: boolean;
  /** Only keep relays whose decoded profile actually has a remote. Default true. */
  requireValidConfig?: boolean;
  /** Cap the number of locations returned (after sorting). Default: no cap. */
  limit?: number;
  /** Override the endpoint (tests/mirrors). */
  endpoint?: string;
  /** Fetch timeout in ms. Default 15000. */
  timeoutMs?: number;
}

/** Sort fastest-first (A5: fastest surfaced first), stable on ties by lower ping. */
export function sortByFastest(a: Location, b: Location): number {
  if (b.speedMbps !== a.speedMbps) return b.speedMbps - a.speedMbps;
  const ap = a.pingMs ?? Infinity, bp = b.pingMs ?? Infinity;
  return ap - bp;
}

/** Fetch the live pool and return a clean, sorted Location list. */
export async function fetchLocations(opts: FetchOptions = {}): Promise<Location[]> {
  const {
    dropDead = true,
    requireValidConfig = true,
    limit,
    endpoint = VPNGATE_API,
    timeoutMs = 15_000,
  } = opts;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let body: string;
  try {
    const res = await fetch(endpoint, {
      signal: ctrl.signal,
      headers: { "User-Agent": "BootyBay-VPN/0.1 (+https://bootybay.quest)" },
    });
    if (!res.ok) throw new Error(`VPN Gate API returned HTTP ${res.status}`);
    body = await res.text();
  } finally {
    clearTimeout(timer);
  }

  let locations = parseVpnGateCsv(body).map(toLocation);
  if (dropDead) locations = locations.filter((l) => l.score > 0);
  if (requireValidConfig) locations = locations.filter((l) => /^remote\s+\S+/im.test(l.ovpnConfig));
  locations.sort(sortByFastest);
  if (limit && limit > 0) locations = locations.slice(0, limit);
  return locations;
}
