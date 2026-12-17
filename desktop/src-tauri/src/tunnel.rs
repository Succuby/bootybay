//! BootyBay tunnel control.
//!
//! ## Why v0.1 sat at "connecting" forever
//! v0.1 spawned a bare `openvpn.exe`. Relays handshake fine, but at `open_tun`
//! OpenVPN 2.6 stops with *"Wintun requires SYSTEM privileges and therefore
//! should be used with interactive service"* — even "Run as administrator" is
//! not enough. The UI never saw the exit (it only matched lower-case "wintun"
//! and had no exit watcher), so it stayed on "connecting".
//!
//! ## How it works now
//! The installer installs OpenVPN's **Interactive Service** (`openvpnserv.exe`,
//! runs as SYSTEM). BootyBay — unprivileged — asks it over the named pipe
//! `\\.\pipe\openvpn\service` to start `openvpn.exe` as the current user; the
//! service does the privileged parts (adapter, routes, DNS). Status comes back
//! over OpenVPN's **management interface** on 127.0.0.1 (password protected),
//! which also gives a graceful `signal SIGTERM` stop.
//!
//! Every connect has a watchdog: no tunnel after [`CONNECT_TIMEOUT`] → stop and
//! report a retryable error, so the UI can sail on to the next relay.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::engine;

pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(40);
const PIPE: &str = r"\\.\pipe\openvpn\service";

#[derive(Default)]
pub struct TunnelState {
    epoch: AtomicU64,
    session: Mutex<Option<Session>>,
    /// Wintun adapter missing/busy once → use TAP for later connects.
    pub prefer_tap: AtomicBool,
}

struct Session {
    epoch: u64,
    mgmt: Option<TcpStream>,
    pid: u32,
    user_stop: Arc<AtomicBool>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct StatusEvent {
    /// "connecting" | "connected" | "disconnected" | "error"
    pub state: String,
    pub message: String,
    /// OpenVPN state name (TCP_CONNECT, WAIT, AUTH, GET_CONFIG, ASSIGN_IP,
    /// ADD_ROUTES, CONNECTED, RECONNECTING) when known.
    pub stage: Option<String>,
    /// A different relay may well work (dead relay, timeout, TLS failure).
    pub retryable: bool,
    /// Problem with the local engine (service missing) rather than the relay.
    pub engine: bool,
    pub local_ip: Option<String>,
    pub remote_ip: Option<String>,
    pub server_id: String,
    /// Why it failed: "auth" | "tls" | "unreachable" | "adapter" | "timeout" |
    /// "closed" | "engine" | "control".
    pub reason: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct BytesEvent {
    bytes_in: u64,
    bytes_out: u64,
}

struct Ev {
    app: AppHandle,
    server_id: String,
}

impl Ev {
    fn status(&self, state: &str, message: impl Into<String>, stage: Option<&str>) {
        self.full(state, message, stage, false, false, None, None);
    }
    #[allow(clippy::too_many_arguments)]
    fn full(
        &self,
        state: &str,
        message: impl Into<String>,
        stage: Option<&str>,
        retryable: bool,
        engine: bool,
        local_ip: Option<String>,
        remote_ip: Option<String>,
    ) {
        let _ = self.app.emit(
            "tunnel://status",
            StatusEvent {
                state: state.into(),
                message: message.into(),
                stage: stage.map(String::from),
                retryable,
                engine,
                local_ip,
                remote_ip,
                server_id: self.server_id.clone(),
                reason: None,
            },
        );
    }
    /// A failed voyage, with a machine-readable reason for the UI's failover.
    fn fail(&self, message: impl Into<String>, retryable: bool, engine: bool, reason: &str) {
        let _ = self.app.emit(
            "tunnel://status",
            StatusEvent {
                state: "error".into(),
                message: message.into(),
                stage: None,
                retryable,
                engine,
                local_ip: None,
                remote_ip: None,
                server_id: self.server_id.clone(),
                reason: Some(reason.into()),
            },
        );
    }
    fn log(&self, line: &str) {
        let _ = self.app.emit("tunnel://log", line.to_string());
    }
}

/// Options we add to every profile. Later options win in OpenVPN, so these go
/// after the provider's profile.
///
/// The adapter is always pinned with `dev-node` to BootyBay's own adapter:
/// without it OpenVPN grabs *any* Wintun adapter on the system — e.g.
/// Tailscale's, which is busy ("Register ring buffers failed … already
/// completed"). Wintun is never used unpinned; TAP is the fallback.
fn overrides(prefer_tap: bool) -> String {
    let (has_wintun, has_tap) = engine::adapters();
    let use_tap = prefer_tap || !has_wintun;
    let (driver, node) = if use_tap {
        ("tap-windows6", has_tap.then_some(engine::ADAPTER_TAP))
    } else {
        ("wintun", Some(engine::ADAPTER_WINTUN))
    };
    let dev_node = node.map(|n| format!("dev-node \"{n}\"\n")).unwrap_or_default();
    format!(
        "\n# --- BootyBay ---\nwindows-driver {driver}\n{dev_node}remote-cert-tls server\n\
connect-timeout 12\nconnect-retry-max 1\nserver-poll-timeout 12\nhand-window 20\n\
block-outside-dns\nverb 3\n"
    )
}

/// Drop comments and directives that could run programs or fight our
/// management channel. Inline blocks (<ca> … </ca>) are kept verbatim.
fn sanitize(profile: &str) -> String {
    const DENY: [&str; 19] = [
        "dev-node",
        "up", "down", "script-security", "plugin", "route-up", "route-pre-down", "ipchange",
        "tls-verify", "learn-address", "client-connect", "client-disconnect",
        "auth-user-pass-verify", "management", "log", "log-append", "config", "verb",
        "windows-driver",
    ];
    let mut inline = false;
    let mut out = Vec::new();
    for l in profile.lines() {
        let t = l.trim();
        if t.starts_with('<') {
            inline = !t.starts_with("</");
            out.push(t);
            continue;
        }
        if inline {
            out.push(t);
            continue;
        }
        if t.is_empty() || t.starts_with('#') || t.starts_with(';') {
            continue;
        }
        let word = t.split_whitespace().next().unwrap_or("").to_lowercase();
        if !DENY.contains(&word.as_str()) {
            out.push(t);
        }
    }
    out.join("\n")
}

fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

fn random_password() -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    let mut out = String::new();
    for i in 0..3u64 {
        let mut h = RandomState::new().build_hasher();
        h.write_u64(i);
        h.write_u128(
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0),
        );
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out
}

pub fn log_path() -> PathBuf {
    let dir = std::env::temp_dir().join("bootybay");
    let _ = std::fs::create_dir_all(&dir);
    dir.join("openvpn.log")
}

/// Ask the Interactive Service to start openvpn.exe. Returns its PID and the
/// pipe (kept open for the life of the tunnel).
fn start_via_service(
    workdir: &str,
    options: &str,
    stdin: &str,
) -> Result<(u32, std::fs::File), String> {
    let mut pipe = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(PIPE)
        .map_err(|e| format!("The OpenVPN service is not reachable ({e})."))?;

    let mut msg: Vec<u16> = Vec::new();
    for part in [workdir, options, stdin] {
        msg.extend(part.encode_utf16());
        msg.push(0);
    }
    let bytes: Vec<u8> = msg.iter().flat_map(|w| w.to_le_bytes()).collect();
    pipe.write_all(&bytes).map_err(|e| format!("service pipe write: {e}"))?;

    let mut buf = vec![0u8; 4096];
    let n = pipe.read(&mut buf).map_err(|e| format!("service pipe read: {e}"))?;
    let words: Vec<u16> = buf[..n]
        .chunks_exact(2)
        .map(|c| u16::from_le_bytes([c[0], c[1]]))
        .collect();
    let reply = String::from_utf16_lossy(&words);
    let mut lines = reply.split('\n');
    let code = lines.next().unwrap_or("").trim().to_string();
    let second = lines.next().unwrap_or("").trim().to_string();
    let third = lines.next().unwrap_or("").trim().to_string();
    if code == "0x00000000" {
        let pid = u32::from_str_radix(second.trim_start_matches("0x"), 16).unwrap_or(0);
        Ok((pid, pipe))
    } else {
        Err(format!(
            "The OpenVPN service refused to start the tunnel: {second} {third} ({code})"
        ))
    }
}

pub fn hidden(program: &str) -> std::process::Command {
    #[allow(unused_mut)]
    let mut cmd = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    cmd
}

fn kill_pid(pid: u32) {
    if pid != 0 {
        let _ = hidden("taskkill").args(["/PID", &pid.to_string(), "/F"]).output();
    }
}

/// Stop whatever is running: graceful SIGTERM first, hard kill as backup.
fn stop_session(state: &TunnelState, user: bool) {
    let taken = state.session.lock().unwrap().take();
    if let Some(mut s) = taken {
        if user {
            s.user_stop.store(true, Ordering::SeqCst);
        }
        let graceful = s
            .mgmt
            .as_mut()
            .map(|m| m.write_all(b"signal SIGTERM\n").is_ok())
            .unwrap_or(false);
        let pid = s.pid;
        std::thread::spawn(move || {
            if graceful {
                // Give OpenVPN time to remove routes/DNS cleanly.
                std::thread::sleep(Duration::from_secs(6));
            }
            kill_pid(pid);
        });
    }
}

/// Start a tunnel for `profile`. Returns at once; progress arrives as
/// `tunnel://status` events.
pub fn connect(
    app: &AppHandle,
    state: &Arc<TunnelState>,
    server_id: String,
    profile: String,
) -> Result<(), String> {
    stop_session(state, false);
    let epoch = state.epoch.fetch_add(1, Ordering::SeqCst) + 1;
    let ev = Ev { app: app.clone(), server_id: server_id.clone() };

    let dir = engine::profile_dir()?;
    let safe: String = server_id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    let cfg = dir.join(format!("{safe}.ovpn"));
    let body = format!(
        "{}{}",
        sanitize(&profile),
        overrides(state.prefer_tap.load(Ordering::SeqCst))
    );
    std::fs::write(&cfg, body)
        .map_err(|e| format!("Could not write the profile to {}: {e}", cfg.display()))?;

    let port = free_port().map_err(|e| e.to_string())?;
    let password = random_password();
    let options = format!(
        "--config \"{}\" --management 127.0.0.1 {port} stdin --management-hold --log \"{}\"",
        cfg.display(),
        log_path().display()
    );

    ev.status("connecting", "Hoisting the sails…", Some("START"));
    let user_stop = Arc::new(AtomicBool::new(false));
    *state.session.lock().unwrap() =
        Some(Session { epoch, mgmt: None, pid: 0, user_stop: user_stop.clone() });

    let state = state.clone();
    let workdir = dir.display().to_string();
    std::thread::spawn(move || {
        run_session(ev, state, epoch, workdir, options, password, port, user_stop);
    });
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn run_session(
    ev: Ev,
    state: Arc<TunnelState>,
    epoch: u64,
    workdir: String,
    options: String,
    password: String,
    port: u16,
    user_stop: Arc<AtomicBool>,
) {
    let current = |state: &TunnelState| state.epoch.load(Ordering::SeqCst) == epoch;

    let (pid, _pipe) = match start_via_service(&workdir, &options, &format!("{password}\n")) {
        Ok(v) => v,
        Err(e) => {
            if current(&state) {
                *state.session.lock().unwrap() = None;
                ev.fail(e, false, true, "engine");
            }
            return;
        }
    };

    // Attach to the management interface (OpenVPN needs a moment to open it).
    let started = Instant::now();
    let stream = loop {
        match TcpStream::connect(("127.0.0.1", port)) {
            Ok(s) => break s,
            Err(_) if started.elapsed() < Duration::from_secs(10) => {
                std::thread::sleep(Duration::from_millis(200))
            }
            Err(e) => {
                kill_pid(pid);
                if current(&state) {
                    *state.session.lock().unwrap() = None;
                    ev.fail(
                        format!(
                            "OpenVPN started but its control channel never opened ({e}). Log: {}",
                            log_path().display()
                        ),
                        true,
                        false,
                        "control",
                    );
                }
                return;
            }
        }
    };
    let Ok(mut writer) = stream.try_clone() else { return };
    let _ = writer.write_all(
        format!("{password}\nstate on\nbytecount 2\nlog on all\nhold release\n").as_bytes(),
    );
    {
        let mut g = state.session.lock().unwrap();
        match g.as_mut() {
            Some(s) if s.epoch == epoch => {
                s.pid = pid;
                s.mgmt = writer.try_clone().ok();
            }
            _ => {
                // Superseded while starting: stop this one.
                let _ = writer.write_all(b"signal SIGTERM\n");
                return;
            }
        }
    }

    // Watchdog.
    let connected = Arc::new(AtomicBool::new(false));
    let timed_out = Arc::new(AtomicBool::new(false));
    {
        let (connected, timed_out, state) = (connected.clone(), timed_out.clone(), state.clone());
        let mut w = writer.try_clone().ok();
        std::thread::spawn(move || {
            std::thread::sleep(CONNECT_TIMEOUT);
            if !connected.load(Ordering::SeqCst) && state.epoch.load(Ordering::SeqCst) == epoch {
                timed_out.store(true, Ordering::SeqCst);
                if let Some(w) = w.as_mut() {
                    let _ = w.write_all(b"signal SIGTERM\n");
                }
                std::thread::sleep(Duration::from_secs(6));
                kill_pid(pid);
            }
        });
    }

    let mut last_error: Option<(String, bool, &'static str)> = None; // (message, retryable, reason)
    for line in BufReader::new(stream).lines() {
        let Ok(line) = line else { break };
        if !current(&state) {
            break;
        }
        if let Some(rest) = line.strip_prefix(">STATE:") {
            // unix,NAME,desc,local_ip,remote_ip,remote_port,...
            let f: Vec<&str> = rest.split(',').collect();
            let name = f.get(1).copied().unwrap_or("");
            let desc = f.get(2).copied().unwrap_or("");
            match name {
                "CONNECTED" => {
                    connected.store(true, Ordering::SeqCst);
                    let msg = if desc == "SUCCESS" {
                        "Tunnel up — sailing under a false flag."
                    } else {
                        "Tunnel up, but some routes failed — not all traffic may use it."
                    };
                    ev.full(
                        "connected",
                        msg,
                        Some("CONNECTED"),
                        false,
                        false,
                        f.get(3).map(|s| s.to_string()),
                        f.get(4).map(|s| s.to_string()),
                    );
                }
                "EXITING" => {}
                "RECONNECTING" => {
                    connected.store(false, Ordering::SeqCst);
                    ev.status(
                        "connecting",
                        format!("Lost the wind ({desc}) — reconnecting…"),
                        Some(name),
                    );
                }
                other => ev.status("connecting", stage_text(other), Some(other)),
            }
        } else if let Some(rest) = line.strip_prefix(">BYTECOUNT:") {
            let mut it = rest.split(',');
            let bytes_in = it.next().and_then(|v| v.trim().parse().ok()).unwrap_or(0);
            let bytes_out = it.next().and_then(|v| v.trim().parse().ok()).unwrap_or(0);
            let _ = ev.app.emit("tunnel://bytes", BytesEvent { bytes_in, bytes_out });
        } else if let Some(rest) = line.strip_prefix(">LOG:") {
            // unix,flags,message
            let msg = rest.splitn(3, ',').nth(2).unwrap_or(rest);
            ev.log(msg);
            if let Some((text, retry, reason)) = classify(msg) {
                if reason == "adapter" {
                    state.prefer_tap.store(true, Ordering::SeqCst);
                }
                last_error = Some((text, retry, reason));
            }
        } else if let Some(rest) = line.strip_prefix(">FATAL:") {
            ev.log(rest);
            last_error.get_or_insert((format!("OpenVPN stopped: {rest}"), true, "closed"));
        } else if line.starts_with(">HOLD:") {
            let _ = writer.write_all(b"hold release\n");
        }
    }

    // OpenVPN exited (management closed).
    if !current(&state) {
        return;
    }
    {
        let mut g = state.session.lock().unwrap();
        if g.as_ref().map(|s| s.epoch) == Some(epoch) {
            *g = None;
        }
    }
    if user_stop.load(Ordering::SeqCst) {
        ev.status("disconnected", "Anchors down — disconnected.", None);
    } else if timed_out.load(Ordering::SeqCst) {
        ev.fail(
            format!("No tunnel after {} s — this relay isn't answering.", CONNECT_TIMEOUT.as_secs()),
            true,
            false,
            "timeout",
        );
    } else if let Some((msg, retry, reason)) = last_error {
        ev.fail(msg, retry, false, reason);
    } else if connected.load(Ordering::SeqCst) {
        ev.fail("The relay closed the tunnel.", true, false, "closed");
    } else {
        ev.fail("The relay could not be reached.", true, false, "unreachable");
    }
}

fn stage_text(stage: &str) -> String {
    match stage {
        "RESOLVE" => "Reading the stars…",
        "TCP_CONNECT" => "Rowing out to the relay…",
        "WAIT" => "Hailing the relay…",
        "AUTH" => "Exchanging secret signals…",
        "GET_CONFIG" => "Receiving sailing orders…",
        "ASSIGN_IP" => "Raising our colours…",
        "ADD_ROUTES" => "Charting the routes…",
        _ => "Under way…",
    }
    .to_string()
}

/// (message, retryable, reason)
fn classify(msg: &str) -> Option<(String, bool, &'static str)> {
    let m = msg.to_lowercase();
    if m.contains("auth_failed") {
        return Some((
            "The relay refused us (AUTH_FAILED) — it is full or busy.".into(),
            true,
            "auth",
        ));
    }
    if m.contains("tls key negotiation failed")
        || m.contains("tls handshake failed")
        || m.contains("certificate verify failed")
        || m.contains("tls_error")
    {
        return Some(("The handshake with the relay failed.".into(), true, "tls"));
    }
    if m.contains("connection refused")
        || m.contains("connection timed out")
        || m.contains("network is unreachable")
    {
        return Some(("The relay is not answering.".into(), true, "unreachable"));
    }
    if m.contains("all tap-windows adapters")
        || m.contains("all wintun adapters")
        || m.contains("no wintun adapter")
        || m.contains("register ring buffers failed")
        || m.contains("cannot open tun")
        || m.contains("requires system privileges")
    {
        return Some((
            "The tunnel adapter was busy — switching to the spare adapter.".into(),
            true,
            "adapter",
        ));
    }
    None
}

pub fn disconnect(state: &TunnelState) {
    stop_session(state, true);
}

/// Stop the tunnel when the app quits.
pub fn shutdown(state: &TunnelState) {
    state.epoch.fetch_add(1, Ordering::SeqCst);
    let taken = state.session.lock().unwrap().take();
    if let Some(mut s) = taken {
        if let Some(m) = s.mgmt.as_mut() {
            let _ = m.write_all(b"signal SIGTERM\n");
        }
        std::thread::sleep(Duration::from_millis(2500));
        kill_pid(s.pid);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sanitize_drops_scripts_keeps_inline() {
        let p = "client\nup evil.bat\nscript-security 2\n<ca>\nup not-a-directive\n</ca>\n# comment\nverb 9\nremote 1.2.3.4 443";
        let s = sanitize(p);
        assert!(s.contains("client"));
        assert!(!s.contains("evil.bat"));
        assert!(!s.contains("script-security"));
        assert!(s.contains("up not-a-directive"));
        assert!(!s.contains("comment"));
        assert!(!s.contains("verb 9"));
        assert!(s.contains("remote 1.2.3.4 443"));
    }
}
