//! Free server sources, merged into one list for the map.
//!
//! 1. **VPN Gate live API** (vpngate.net/api/iphone) — ~100 volunteer relays
//!    that are online right now. Also gives us the shared OpenVPN profile body.
//! 2. **VPN Gate rolling pool** (github.com/GeorgeXie2333/vpngate-list-mirror,
//!    MIT) — hourly GitHub Actions snapshots kept for 7 days (~5,000 relays),
//!    each test-connected by the mirror. We keep only relays whose full OpenVPN
//!    session was *verified* in the last 24 h (~1,000, ~40 countries).
//! 3. **Riseup VPN** (riseup.net, LEAP platform, open source) — free, no
//!    account: anonymous client certificates from its public API.
//!
//! Every VPN Gate relay ships the same profile body (same CA + generic client
//! cert); only the `proto` and `remote` lines differ. So relays from the pool
//! are connected by putting their address into that shared body.

use base64::{engine::general_purpose, Engine as _};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashSet;
use std::time::Duration;

pub const VPNGATE_API: &str = "http://www.vpngate.net/api/iphone/";
const POOL_URLS: [&str; 2] = [
    "https://raw.githubusercontent.com/GeorgeXie2333/vpngate-list-mirror/main/pool/servers.json",
    "https://cdn.jsdelivr.net/gh/GeorgeXie2333/vpngate-list-mirror@main/pool/servers.json",
];
const POOL_CONFIG_BASE: &str =
    "https://raw.githubusercontent.com/GeorgeXie2333/vpngate-list-mirror/main/";
pub const RISEUP_EIP: &str = "https://api.black.riseup.net/3/config/eip-service.json";
pub const RISEUP_CERT: &str = "https://api.black.riseup.net/3/cert";
pub const RISEUP_CA: &str = "https://black.riseup.net/ca.crt";
/// SHA-256 of Riseup's CA (DER), as published in black.riseup.net/provider.json.
pub const RISEUP_CA_SHA256: &str =
    "825fe0695d0134e7b7c80dd624cf33780d8e5e7fbd782ca0c8a87e24e108b468";

/// One connectable server, as the UI shows it.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Server {
    pub id: String,
    /// "vpngate" | "riseup"
    pub provider: String,
    pub country: String,
    pub country_code: String,
    pub city: Option<String>,
    pub ip: String,
    pub port: u32,
    /// "tcp" | "udp"
    pub proto: String,
    pub speed_mbps: f64,
    pub ping_ms: Option<i64>,
    pub sessions: i64,
    pub score: i64,
    /// Seen in the live VPN Gate list right now.
    pub live: bool,
    /// Full VPN session verified by the GitHub mirror in the last 24 h.
    pub verified: bool,
    /// Where it came from, for the UI's source line.
    pub source: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SourceReport {
    pub name: String,
    pub ok: bool,
    pub count: usize,
    pub note: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Catalog {
    pub servers: Vec<Server>,
    pub sources: Vec<SourceReport>,
}

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent("BootyBay-VPN/0.2 (+https://github.com/Succuby/bootybay)")
        .timeout(Duration::from_secs(40))
        .connect_timeout(Duration::from_secs(12))
        .build()
        .expect("http client")
}

pub fn decode_b64(s: &str) -> String {
    let clean: String = s.chars().filter(|c| !c.is_whitespace()).collect();
    match general_purpose::STANDARD.decode(clean.as_bytes()) {
        Ok(bytes) => String::from_utf8_lossy(&bytes).into_owned(),
        Err(_) => String::new(),
    }
}

/// Read `proto` / `remote host port [proto]` from a profile.
fn read_remote(ovpn: &str) -> Option<(String, u32, String)> {
    let mut proto = String::from("udp");
    let mut remote: Option<(String, u32)> = None;
    for raw in ovpn.lines() {
        let line = raw.trim().to_lowercase();
        if let Some(rest) = line.strip_prefix("proto ") {
            proto = if rest.contains("tcp") { "tcp".into() } else { "udp".into() };
        } else if line.starts_with("remote ") && remote.is_none() {
            let parts: Vec<&str> = line.split_whitespace().collect();
            let host = parts.get(1)?.to_string();
            let port = parts.get(2).and_then(|v| v.parse().ok()).unwrap_or(1194);
            if let Some(p) = parts.get(3) {
                proto = if p.contains("tcp") { "tcp".into() } else { "udp".into() };
            }
            remote = Some((host, port));
        }
    }
    remote.map(|(h, p)| (h, p, proto))
}

/// The shared VPN Gate profile with `proto`/`remote` lines removed; those are
/// re-added per relay by [`vpngate_profile`].
pub fn vpngate_template(ovpn: &str) -> String {
    ovpn.lines()
        .filter(|l| {
            let t = l.trim_start().to_lowercase();
            !(t.starts_with("proto ") || t.starts_with("remote "))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn vpngate_profile(template: &str, s: &Server) -> String {
    format!("proto {}\nremote {} {}\n{}", s.proto, s.ip, s.port, template)
}

fn num(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(0.0),
        Value::String(s) => s.trim().parse().unwrap_or(0.0),
        _ => 0.0,
    }
}

fn round1(x: f64) -> f64 {
    (x * 10.0).round() / 10.0
}

// --- 1. VPN Gate live API -------------------------------------------------------

/// Returns (servers, template body).
async fn fetch_vpngate_live() -> Result<(Vec<Server>, Option<String>), String> {
    let body = client()
        .get(VPNGATE_API)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .error_for_status()
        .map_err(|e| e.to_string())?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    let mut template = None;
    for raw in body.lines() {
        let line = raw.trim_end();
        if line.is_empty() || line.starts_with('*') || line.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = line.split(',').collect();
        if cols.len() < 15 {
            continue;
        }
        let ovpn = decode_b64(cols[cols.len() - 1]);
        let Some((host, port, proto)) = read_remote(&ovpn) else { continue };
        if template.is_none() && ovpn.contains("<ca>") {
            template = Some(vpngate_template(&ovpn));
        }
        let score: i64 = cols[2].trim().parse().unwrap_or(0);
        if score <= 0 {
            continue;
        }
        let ping: i64 = cols[3].trim().parse().unwrap_or(0);
        let speed: f64 = cols[4].trim().parse().unwrap_or(0.0);
        out.push(Server {
            id: format!("vg:{host}:{port}"),
            provider: "vpngate".into(),
            country: cols[5].to_string(),
            country_code: cols[6].to_uppercase(),
            city: None,
            ip: host,
            port,
            proto,
            speed_mbps: round1(speed / 1e6),
            ping_ms: (ping > 0).then_some(ping),
            sessions: cols[7].trim().parse().unwrap_or(0),
            score,
            live: true,
            verified: false,
            source: "VPN Gate live list".into(),
        });
    }
    Ok((out, template))
}

// --- 2. VPN Gate rolling pool on GitHub ------------------------------------------

/// Returns (verified servers, path of one config file usable as a template).
async fn fetch_vpngate_pool() -> Result<(Vec<Server>, Option<String>), String> {
    let mut last_err = String::new();
    let mut doc: Option<Value> = None;
    for url in POOL_URLS {
        match client().get(url).send().await {
            Ok(r) if r.status().is_success() => match r.json::<Value>().await {
                Ok(v) => {
                    doc = Some(v);
                    break;
                }
                Err(e) => last_err = e.to_string(),
            },
            Ok(r) => last_err = format!("HTTP {}", r.status()),
            Err(e) => last_err = e.to_string(),
        }
    }
    let doc = doc.ok_or(last_err)?;
    let list = doc["servers"].as_array().ok_or("pool: no servers array")?;
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);

    let mut out = Vec::new();
    let mut template_path = None;
    for s in list {
        let probe = &s["vpn_probe"];
        if probe["status"].as_str() != Some("verified") {
            continue;
        }
        let fresh = probe["last_success_at"]
            .as_str()
            .and_then(parse_iso_secs)
            .map(|t| now - t < 24 * 3600)
            .unwrap_or(false);
        if !fresh {
            continue;
        }
        let Some(target) = s["probe_targets"].as_array().and_then(|a| a.first()) else { continue };
        let Some(ip) = target["ip"].as_str() else { continue };
        let port = num(&target["port"]) as u32;
        if port == 0 {
            continue;
        }
        let proto = probe["protocol"].as_str().unwrap_or("tcp").to_string();
        if template_path.is_none() {
            template_path = s["config"]["path"].as_str().map(String::from);
        }
        out.push(Server {
            id: format!("vg:{ip}:{port}"),
            provider: "vpngate".into(),
            country: s["country_name"].as_str().unwrap_or("").to_string(),
            country_code: s["country_code"].as_str().unwrap_or("").to_uppercase(),
            city: None,
            ip: ip.to_string(),
            port,
            proto,
            speed_mbps: round1(num(&s["speed_bps"]) / 1e6),
            ping_ms: Some(num(&s["ping_ms"]) as i64).filter(|p| *p > 0),
            sessions: num(&s["num_vpn_sessions"]) as i64,
            score: num(&s["score"]) as i64,
            live: false,
            verified: true,
            source: "VPN Gate pool (GitHub mirror, verified < 24 h)".into(),
        });
    }
    Ok((out, template_path))
}

/// Minimal "2026-12-16T14:18:15.035Z" -> unix seconds (UTC only).
fn parse_iso_secs(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if b.len() < 19 {
        return None;
    }
    let p = |a: usize, n: usize| s.get(a..a + n)?.parse::<i64>().ok();
    let (y, mo, d, h, mi, se) = (p(0, 4)?, p(5, 2)?, p(8, 2)?, p(11, 2)?, p(14, 2)?, p(17, 2)?);
    // days from civil (Howard Hinnant)
    let y2 = if mo <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let mp = (mo + 9) % 12;
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(days * 86400 + h * 3600 + mi * 60 + se)
}

async fn fetch_pool_template(path: &str) -> Option<String> {
    let v: Value = client()
        .get(format!("{POOL_CONFIG_BASE}{path}"))
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let ovpn = decode_b64(v["openvpn_config_base64"].as_str()?);
    ovpn.contains("<ca>").then(|| vpngate_template(&ovpn))
}

// --- 3. Riseup ----------------------------------------------------------------------

async fn fetch_riseup() -> Result<Vec<Server>, String> {
    let v: Value = client()
        .get(RISEUP_EIP)
        .send()
        .await
        .map_err(|e| e.to_string())?
        .json()
        .await
        .map_err(|e| e.to_string())?;
    let locations = &v["locations"];
    let mut out = Vec::new();
    for g in v["gateways"].as_array().ok_or("riseup: no gateways")? {
        let ip = g["ip_address"].as_str().unwrap_or_default();
        let host = g["host"].as_str().unwrap_or_default();
        let loc = g["location"].as_str().unwrap_or_default();
        let has_openvpn = g["capabilities"]["transport"]
            .as_array()
            .map(|t| t.iter().any(|x| x["type"] == "openvpn"))
            .unwrap_or(false);
        if ip.is_empty() || !has_openvpn {
            continue;
        }
        let cc = locations[loc]["country_code"].as_str().unwrap_or("").to_uppercase();
        out.push(Server {
            id: format!("rv:{host}"),
            provider: "riseup".into(),
            country: country_name(&cc).unwrap_or(loc).to_string(),
            country_code: cc,
            city: Some(loc.to_string()),
            ip: ip.to_string(),
            port: 1194,
            proto: "udp".into(),
            speed_mbps: 0.0,
            ping_ms: None,
            sessions: 0,
            score: 0,
            live: true,
            verified: false,
            source: "Riseup VPN (anonymous, no account)".into(),
        });
    }
    Ok(out)
}

fn country_name(cc: &str) -> Option<&'static str> {
    Some(match cc {
        "US" => "United States",
        "FR" => "France",
        "NL" => "Netherlands",
        "CA" => "Canada",
        "DE" => "Germany",
        "GB" => "United Kingdom",
        _ => return None,
    })
}

/// Fetch every source in parallel. A failing source is reported, not fatal.
/// Returns the catalog plus the VPN Gate template body (if any source gave one).
pub async fn fetch_all() -> (Catalog, Option<String>) {
    let (live, pool, riseup) =
        tokio::join!(fetch_vpngate_live(), fetch_vpngate_pool(), fetch_riseup());

    let mut servers: Vec<Server> = Vec::new();
    let mut sources = Vec::new();
    let mut template = None;
    let mut seen: HashSet<String> = HashSet::new();

    match live {
        Ok((list, t)) => {
            sources.push(SourceReport {
                name: "VPN Gate live list".into(),
                ok: true,
                count: list.len(),
                note: "vpngate.net, online right now".into(),
            });
            template = t;
            for s in list {
                seen.insert(s.id.clone());
                servers.push(s);
            }
        }
        Err(e) => sources.push(SourceReport {
            name: "VPN Gate live list".into(),
            ok: false,
            count: 0,
            note: e,
        }),
    }
    match pool {
        Ok((list, tpath)) => {
            let mut added = 0;
            for s in list {
                if let Some(existing) = servers.iter_mut().find(|x| x.id == s.id) {
                    existing.verified = true;
                    continue;
                }
                if seen.insert(s.id.clone()) {
                    servers.push(s);
                    added += 1;
                }
            }
            if template.is_none() {
                if let Some(p) = tpath {
                    template = fetch_pool_template(&p).await;
                }
            }
            sources.push(SourceReport {
                name: "VPN Gate pool (GitHub)".into(),
                ok: true,
                count: added,
                note: "github.com/GeorgeXie2333/vpngate-list-mirror, verified < 24 h".into(),
            });
        }
        Err(e) => sources.push(SourceReport {
            name: "VPN Gate pool (GitHub)".into(),
            ok: false,
            count: 0,
            note: e,
        }),
    }
    match riseup {
        Ok(list) => {
            sources.push(SourceReport {
                name: "Riseup VPN".into(),
                ok: true,
                count: list.len(),
                note: "riseup.net, anonymous, no account".into(),
            });
            servers.extend(list);
        }
        Err(e) => sources.push(SourceReport {
            name: "Riseup VPN".into(),
            ok: false,
            count: 0,
            note: e,
        }),
    }

    // VPN Gate relays are only connectable with a template body.
    if template.is_none() {
        servers.retain(|s| s.provider != "vpngate");
    }
    (Catalog { servers, sources }, template)
}

// --- Riseup profile ---------------------------------------------------------------

fn pem_block<'a>(text: &'a str, kind: &str) -> Option<&'a str> {
    let begin = format!("-----BEGIN {kind}-----");
    let end = format!("-----END {kind}-----");
    let a = text.find(&begin)?;
    let b = text[a..].find(&end)? + a + end.len();
    Some(&text[a..b])
}

fn sha256_hex(data: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(data).iter().map(|b| format!("{b:02x}")).collect()
}

/// Fetch Riseup's CA (pinned by fingerprint) and a fresh anonymous client
/// certificate, and build a full profile. `stealth` puts TCP remotes first.
pub async fn riseup_profile(s: &Server, stealth: bool) -> Result<String, String> {
    let c = client();
    let ca = c
        .get(RISEUP_CA)
        .send()
        .await
        .map_err(|e| format!("Riseup CA: {e}"))?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    let ca_pem = pem_block(&ca, "CERTIFICATE").ok_or("Riseup CA: no certificate")?;
    let der_b64: String = ca_pem
        .lines()
        .filter(|l| !l.starts_with("-----"))
        .collect::<String>();
    let der = general_purpose::STANDARD
        .decode(der_b64.trim())
        .map_err(|_| "Riseup CA: bad base64")?;
    if sha256_hex(&der) != RISEUP_CA_SHA256 {
        return Err("Riseup CA fingerprint mismatch — refusing to connect.".into());
    }
    let kc = c
        .post(RISEUP_CERT)
        .send()
        .await
        .map_err(|e| format!("Riseup certificate: {e}"))?
        .text()
        .await
        .map_err(|e| e.to_string())?;
    let key = pem_block(&kc, "RSA PRIVATE KEY")
        .or_else(|| pem_block(&kc, "PRIVATE KEY"))
        .ok_or("Riseup certificate: no key")?;
    let cert = pem_block(&kc, "CERTIFICATE").ok_or("Riseup certificate: no cert")?;

    let udp = format!("remote {} 1194 udp\n", s.ip);
    let tcp = format!("remote {} 80 tcp\nremote {} 53 tcp\n", s.ip, s.ip);
    let remotes = if stealth { format!("{tcp}{udp}") } else { format!("{udp}{tcp}") };
    Ok(format!(
        "client\ndev tun\n{remotes}nobind\npersist-key\nremote-cert-tls server\n\
cipher AES-256-GCM\ndata-ciphers AES-256-GCM\nauth SHA512\n\
tls-cipher TLS-ECDHE-ECDSA-WITH-AES-256-GCM-SHA384\ntls-version-min 1.2\n\
keepalive 10 30\n<ca>\n{ca_pem}\n</ca>\n<cert>\n{cert}\n</cert>\n<key>\n{key}\n</key>\n"
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Live network check: `cargo test live_sources -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn live_sources() {
        let (cat, tpl) = tauri::async_runtime::block_on(fetch_all());
        for s in &cat.sources {
            println!("{:<28} ok={} count={} {}", s.name, s.ok, s.count, s.note);
        }
        let mut cc: std::collections::BTreeSet<&str> = Default::default();
        for s in &cat.servers { cc.insert(&s.country_code); }
        println!("total={} countries={} template={}", cat.servers.len(), cc.len(), tpl.as_ref().map(|t| t.len()).unwrap_or(0));
        let r = cat.servers.iter().find(|s| s.provider == "riseup").unwrap();
        let prof = tauri::async_runtime::block_on(riseup_profile(r, false)).unwrap();
        println!("riseup profile ok, {} bytes", prof.len());
        assert!(cat.servers.len() > 200);
    }

    #[test]
    fn iso() {
        assert_eq!(parse_iso_secs("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_iso_secs("2026-12-16T14:18:15.035Z"), Some(1797430695));
    }
}
