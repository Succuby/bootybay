// BootyBay — core data model for the free-location pool.
// These types are platform-neutral: the Windows client and the Android app
// both consume the same shape (ported to Kotlin on Android).

/** One raw row from the VPN Gate CSV API (http://www.vpngate.net/api/iphone/). */
export interface VpnGateServer {
  hostName: string;
  ip: string;
  /** VPN Gate's internal quality score (higher = better). 0 ⇒ treat as dead. */
  score: number;
  /** Round-trip latency in ms (0 or negative ⇒ unknown). */
  ping: number;
  /** Measured throughput in bits/second. */
  speed: number;
  countryLong: string;
  /** ISO 3166-1 alpha-2, e.g. "JP". */
  countryShort: string;
  numVpnSessions: number;
  /** Uptime in ms. */
  uptime: number;
  totalUsers: number;
  totalTraffic: number;
  owner: string;
  message: string;
  /** Base64-encoded, ready-to-use OpenVPN (.ovpn) profile. */
  openVpnConfigBase64: string;
}

export type VpnProto = "tcp" | "udp" | "unknown";

/** A connectable location as the UI shows it (decoded + enriched). */
export interface Location {
  /** Stable-ish id for this relay (its VPN Gate hostname). */
  id: string;
  country: string;
  /** ISO 3166-1 alpha-2. */
  countryCode: string;
  ip: string;
  /** Throughput in Mbit/s, derived from the raw bits/sec. */
  speedMbps: number;
  /** Latency in ms (null when unknown). */
  pingMs: number | null;
  sessions: number;
  score: number;
  /** Decoded OpenVPN profile text (the .ovpn file contents). */
  ovpnConfig: string;
  /** Transport the profile uses — stealth policy (A5) prefers tcp/443. */
  proto: VpnProto;
  /** Remote port parsed from the profile (null when not found). */
  port: number | null;
}
