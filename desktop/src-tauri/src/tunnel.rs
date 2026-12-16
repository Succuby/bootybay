//! BootyBay tunnel control — spawns the bundled OpenVPN engine against a
//! decoded VPN Gate profile and reports status to the UI via Tauri events.
//!
//! Elevation note (A1, v1): creating the Wintun adapter and adding routes needs
//! Administrator rights. BootyBay currently spawns openvpn.exe as a child, so
//! the app must itself run elevated (Run as administrator). The planned polish
//! is OpenVPN's interactive service so the one consent happens at install time
//! (PRD §1) — tracked as a follow-up.
//!
//! Stop is currently a hard kill; a graceful SIGTERM via the management
//! interface (clean route/DNS teardown) is a follow-up.

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

/// Holds the running OpenVPN process (if any). Managed by Tauri as app state.
#[derive(Default)]
pub struct TunnelState {
    child: Mutex<Option<Child>>,
}

#[derive(Serialize, Clone)]
struct StatusEvent {
    /// "connecting" | "connected" | "disconnected" | "error"
    state: String,
    message: String,
}

fn emit_status(app: &AppHandle, state: &str, message: impl Into<String>) {
    let _ = app.emit(
        "tunnel://status",
        StatusEvent { state: state.to_string(), message: message.into() },
    );
}

/// Locate the bundled OpenVPN dir: resource dir in a packaged app, else the
/// dev checkout (`src-tauri/vendor/openvpn`).
fn openvpn_dir(app: &AppHandle) -> PathBuf {
    if let Ok(res) = app.path().resource_dir() {
        let p = res.join("vendor").join("openvpn");
        if p.join("openvpn.exe").exists() {
            return p;
        }
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("vendor").join("openvpn")
}

/// Write the decoded profile to a temp file, forcing the Wintun driver (not
/// DCO, which needs a separate kernel driver) and a parseable verbosity.
fn write_temp_config(id: &str, ovpn: &str) -> std::io::Result<PathBuf> {
    let dir = std::env::temp_dir().join("bootybay");
    std::fs::create_dir_all(&dir)?;
    let safe: String = id
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    let path = dir.join(format!("{safe}.ovpn"));
    let augmented = format!(
        "{ovpn}\n# --- BootyBay overrides ---\nwindows-driver wintun\ndisable-dco\nverb 3\n"
    );
    std::fs::write(&path, augmented)?;
    Ok(path)
}

fn stop_child(state: &TunnelState) {
    if let Some(mut child) = state.child.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

fn handle_log_line(app: &AppHandle, line: &str) {
    let _ = app.emit("tunnel://log", line.to_string());
    if line.contains("Initialization Sequence Completed") {
        emit_status(app, "connected", "Tunnel up — sailing under a false flag.");
    } else if line.contains("AUTH_FAILED") {
        emit_status(app, "error", "Relay rejected the connection (AUTH_FAILED).");
    } else if line.contains("Cannot open TUN/TAP")
        || line.contains("wintun")
            && (line.contains("Access is denied") || line.contains("error"))
    {
        emit_status(
            app,
            "error",
            "Could not open the tunnel adapter — run BootyBay as administrator.",
        );
    } else if line.contains("Exiting due to fatal error") {
        emit_status(app, "error", "OpenVPN exited with a fatal error (see log).");
    }
}

pub fn connect(
    app: &AppHandle,
    state: &TunnelState,
    id: String,
    ovpn: String,
) -> Result<(), String> {
    stop_child(state); // only one tunnel at a time

    let dir = openvpn_dir(app);
    let exe = dir.join("openvpn.exe");
    if !exe.exists() {
        return Err(format!(
            "OpenVPN engine missing at {}. Run desktop/scripts/fetch-vendor.ps1.",
            exe.display()
        ));
    }
    let cfg = write_temp_config(&id, &ovpn).map_err(|e| format!("could not write config: {e}"))?;

    emit_status(app, "connecting", format!("Setting sail to {id}…"));

    let mut cmd = Command::new(&exe);
    cmd.arg("--config")
        .arg(&cfg)
        .current_dir(&dir) // resolve wintun.dll + OpenSSL DLLs beside the exe
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().map_err(|e| format!("failed to launch OpenVPN: {e}"))?;

    if let Some(out) = child.stdout.take() {
        let app = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(out).lines().map_while(Result::ok) {
                handle_log_line(&app, &line);
            }
        });
    }
    if let Some(err) = child.stderr.take() {
        let app = app.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(err).lines().map_while(Result::ok) {
                handle_log_line(&app, &line);
            }
        });
    }

    *state.child.lock().unwrap() = Some(child);
    Ok(())
}

pub fn disconnect(app: &AppHandle, state: &TunnelState) -> Result<(), String> {
    stop_child(state);
    emit_status(app, "disconnected", "Disconnected.");
    Ok(())
}

// Tauri command wrappers ----------------------------------------------------

#[tauri::command]
pub fn tunnel_connect(
    app: AppHandle,
    state: State<'_, TunnelState>,
    id: String,
    ovpn_config: String,
) -> Result<(), String> {
    connect(&app, &state, id, ovpn_config)
}

#[tauri::command]
pub fn tunnel_disconnect(app: AppHandle, state: State<'_, TunnelState>) -> Result<(), String> {
    disconnect(&app, &state)
}
