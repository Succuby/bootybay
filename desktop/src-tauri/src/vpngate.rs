//! VPN Gate public relay pool ingestion (Rust port of `core/src/vpngate.ts`).
//!
//! Fetches the live CSV of volunteer OpenVPN relays, parses each row, decodes
//! the base64 `.ovpn` profile, reads the transport (stealth policy prefers
//! TCP/443), drops dead relays, and sorts fastest-first. No accounts, no VPS.

use base64::{engine::general_purpose, Engine as _};
use serde::Serialize;
use std::cmp::Ordering;

pub const VPNGATE_API: &str = "http://www.vpngate.net/api/iphone/";

/// A connectable location as the UI shows it (decoded + enriched).
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Location {
    pub id: String,
    pub country: String,
    pub country_code: String,
    pub ip: String,
    pub speed_mbps: f64,
    pub ping_ms: Option<i64>,
    pub sessions: i64,
    pub score: i64,
    /// Decoded OpenVPN profile text.
    pub ovpn_config: String,
    /// "tcp" | "udp" | "unknown".
    pub proto: String,
    pub port: Option<u32>,
}

fn decode_b64(s: &str) -> String {
    let clean: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    match general_purpose::STANDARD.decode(clean.as_bytes()) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(_) => String::new(),
    }
}

fn read_proto(ovpn: &str) -> (String, Option<u32>) {
    let mut proto = "unknown".to_string();
    let mut port: Option<u32> = None;
    for raw in ovpn.lines() {
        let line = raw.trim().to_lowercase();
        if let Some(rest) = line.strip_prefix("proto ") {
            if rest.contains("tcp") {
                proto = "tcp".into();
            } else if rest.contains("udp") {
                proto = "udp".into();
            }
        } else if line.starts_with("remote ") {
            let parts: Vec<&str> = line.split_whitespace().collect();
            if let Some(p) = parts.get(2).and_then(|v| v.parse::<u32>().ok()) {
                port = Some(p);
            }
            match parts.get(3) {
                Some(&"tcp") => proto = "tcp".into(),
                Some(&"udp") => proto = "udp".into(),
                _ => {}
            }
        }
    }
    (proto, port)
}

fn parse_num<T: std::str::FromStr + Default>(s: &str) -> T {
    s.trim().parse::<T>().unwrap_or_default()
}

/// Parse the raw CSV body into locations (config column is always last).
pub fn parse_csv(body: &str) -> Vec<Location> {
    let mut out = Vec::new();
    for raw in body.lines() {
        let line = raw.trim_end();
        if line.is_empty() || line.starts_with('*') || line.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = line.split(',').collect();
        if cols.len() < 14 {
            continue;
        }
        let host = cols[0];
        let config_b64 = cols[cols.len() - 1];
        if host.is_empty() || config_b64.is_empty() {
            continue;
        }
        let ovpn = decode_b64(config_b64);
        let (proto, port) = read_proto(&ovpn);
        let speed_bits: f64 = parse_num(cols[4]);
        let ping: i64 = parse_num(cols[3]);
        out.push(Location {
            id: host.to_string(),
            country: cols[5].to_string(),
            country_code: cols[6].to_string(),
            ip: cols[1].to_string(),
            speed_mbps: ((speed_bits / 1_000_000.0) * 10.0).round() / 10.0,
            ping_ms: if ping > 0 { Some(ping) } else { None },
            sessions: parse_num(cols[7]),
            score: parse_num(cols[2]),
            ovpn_config: ovpn,
            proto,
            port,
        });
    }
    out
}

fn cmp_fastest(a: &Location, b: &Location) -> Ordering {
    b.speed_mbps
        .partial_cmp(&a.speed_mbps)
        .unwrap_or(Ordering::Equal)
        .then_with(|| {
            let ap = a.ping_ms.unwrap_or(i64::MAX);
            let bp = b.ping_ms.unwrap_or(i64::MAX);
            ap.cmp(&bp)
        })
}

/// Fetch the live pool and return a clean, sorted list of locations.
pub async fn fetch_locations(
    limit: Option<usize>,
) -> Result<Vec<Location>, Box<dyn std::error::Error + Send + Sync>> {
    let client = reqwest::Client::builder()
        .user_agent("BootyBay-VPN/0.1 (+https://bootybay.quest)")
        .build()?;
    let body = client.get(VPNGATE_API).send().await?.error_for_status()?.text().await?;

    let mut locs = parse_csv(&body);
    locs.retain(|l| {
        l.score > 0
            && l.ovpn_config
                .lines()
                .any(|ln| ln.trim_start().to_lowercase().starts_with("remote "))
    });
    locs.sort_by(cmp_fastest);
    if let Some(n) = limit {
        locs.truncate(n);
    }
    Ok(locs)
}
