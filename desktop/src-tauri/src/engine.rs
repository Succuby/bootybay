//! The tunnel engine = the official OpenVPN Community MSI, installed silently
//! by the BootyBay installer with only: OpenVPN core + Interactive Service +
//! TAP-Windows6 / Wintun drivers (no OpenVPN GUI).
//!
//! BootyBay itself never runs elevated. Profiles go in
//! `<OpenVPN config_dir>\BootyBay`, a folder the installer makes writable for
//! local Users. The Interactive Service only accepts `--config` files under its
//! `config_dir` from non-admin callers, which is why profiles live there.
//!
//! [`repair`] re-runs the same install from inside the app (one UAC prompt the
//! user answers) — for people who installed v0.1, or if the service broke.

use std::path::PathBuf;

use serde::Serialize;
use tauri::{AppHandle, Manager};
use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ, KEY_WOW64_64KEY};
use winreg::RegKey;

use crate::tunnel::hidden;

const SERVICE: &str = "OpenVPNServiceInteractive";
/// BootyBay's own adapters, created at install with OpenVPN's tapctl. Using
/// our own (pinned with `dev-node`) keeps OpenVPN off adapters that belong to
/// other apps — Tailscale and WireGuard also use Wintun.
pub const ADAPTER_WINTUN: &str = "BootyBay";
pub const ADAPTER_TAP: &str = "BootyBay TAP";

/// (BootyBay Wintun adapter present, BootyBay TAP adapter present)
pub fn adapters() -> (bool, bool) {
    let out = hidden("netsh")
        .args(["interface", "show", "interface"])
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
        .unwrap_or_default();
    // Columns: Admin State, State, Type, Interface Name (name is the rest of the line).
    let names: Vec<String> = out
        .lines()
        .filter_map(|l| {
            let parts: Vec<&str> = l.split_whitespace().collect();
            (parts.len() >= 4).then(|| parts[3..].join(" "))
        })
        .collect();
    (
        names.iter().any(|n| n == ADAPTER_WINTUN),
        names.iter().any(|n| n == ADAPTER_TAP),
    )
}

/// v0.1 spawned openvpn.exe from the per-user install and could leave it
/// running forever. Stop any such orphans (only that old path — never other
/// OpenVPN processes).
pub fn kill_v01_orphans() {
    let script = r#"$old = Join-Path $env:LOCALAPPDATA 'BootyBay'
Get-CimInstance Win32_Process -Filter "Name='openvpn.exe'" |
  Where-Object { $_.ExecutablePath -and $_.ExecutablePath -like "$old\*" } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"#;
    let _ = hidden("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script])
        .output();
}
pub const MSI_FEATURES: &str =
    "ADDLOCAL=OpenVPN,OpenVPN.Service,Drivers,Drivers.TAPWindows6,Drivers.Wintun";

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    /// OpenVPN registry key + openvpn.exe present.
    pub installed: bool,
    /// "running" | "stopped" | "missing"
    pub service: String,
    /// BootyBay profile folder exists and we can write to it.
    pub profile_dir_ok: bool,
    pub version: Option<String>,
    pub ready: bool,
    pub detail: String,
}

fn openvpn_key() -> Option<RegKey> {
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey_with_flags("SOFTWARE\\OpenVPN", KEY_READ | KEY_WOW64_64KEY)
        .ok()
}

fn config_dir() -> Option<PathBuf> {
    let key = openvpn_key()?;
    if let Ok(dir) = key.get_value::<String, _>("config_dir") {
        if !dir.is_empty() {
            return Some(PathBuf::from(dir));
        }
    }
    let base: String = key.get_value("").ok()?;
    Some(PathBuf::from(base).join("config"))
}

/// Where BootyBay writes profiles. Errors if the engine isn't set up.
pub fn profile_dir() -> Result<PathBuf, String> {
    let dir = config_dir()
        .ok_or("The OpenVPN engine is not installed. Use \"Install engine\" (one admin prompt).")?
        .join("BootyBay");
    if !dir.is_dir() {
        return Err(
            "BootyBay's profile folder is missing. Use \"Repair engine\" (one admin prompt)."
                .into(),
        );
    }
    let probe = dir.join(".write-test");
    std::fs::write(&probe, b"ok").map_err(|_| {
        "BootyBay can't write its profile folder. Use \"Repair engine\" (one admin prompt)."
            .to_string()
    })?;
    let _ = std::fs::remove_file(probe);
    Ok(dir)
}

fn service_state() -> String {
    let out = hidden("sc").args(["query", SERVICE]).output();
    match out {
        Ok(o) => {
            let s = String::from_utf8_lossy(&o.stdout).to_uppercase();
            if s.contains("RUNNING") {
                "running".into()
            } else if s.contains("STATE") {
                "stopped".into()
            } else {
                "missing".into()
            }
        }
        Err(_) => "missing".into(),
    }
}

pub fn status() -> EngineStatus {
    let key = openvpn_key();
    let exe_ok = key
        .as_ref()
        .and_then(|k| k.get_value::<String, _>("exe_path").ok())
        .map(|p| PathBuf::from(p).exists())
        .unwrap_or(false);
    let version = key
        .as_ref()
        .and_then(|k| k.get_value::<String, _>("version").ok());
    let installed = key.is_some() && exe_ok;
    let service = service_state();
    let profile_dir_ok = profile_dir().is_ok();
    let (has_wintun, has_tap) = adapters();
    let ready = installed && service == "running" && profile_dir_ok && (has_wintun || has_tap);
    let detail = if ready {
        "Engine ready.".to_string()
    } else if !installed {
        "The tunnel engine (OpenVPN service) is not installed yet.".to_string()
    } else if service != "running" {
        format!("The OpenVPN Interactive Service is {service}.")
    } else if !profile_dir_ok {
        "BootyBay's profile folder needs setting up.".to_string()
    } else {
        "BootyBay needs its own tunnel adapter (so it doesn't clash with Tailscale or other VPNs)."
            .to_string()
    };
    EngineStatus { installed, service, profile_dir_ok, version, ready, detail }
}

fn msi_path(app: &AppHandle) -> PathBuf {
    if let Ok(res) = app.path().resource_dir() {
        let p = res.join("vendor").join("engine").join("openvpn.msi");
        if p.exists() {
            return p;
        }
    }
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("vendor")
        .join("engine")
        .join("openvpn.msi")
}

fn ps_quote(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// Install / repair the engine. Shows one UAC prompt (answered by the user).
pub fn repair(app: &AppHandle) -> Result<EngineStatus, String> {
    let msi = msi_path(app);
    if !msi.exists() {
        return Err(format!("Engine installer missing at {}", msi.display()));
    }
    // Runs elevated.
    let script = format!(
        r#"$ErrorActionPreference = 'Continue'
$msi = {msi}
$sig = Get-AuthenticodeSignature $msi
if ($sig.Status -ne 'Valid') {{ exit 90 }}
$haveOvpn = Test-Path 'HKLM:\SOFTWARE\OpenVPN'
if (-not $haveOvpn -or -not (Get-Service {svc} -ErrorAction SilentlyContinue)) {{
  $p = Start-Process msiexec.exe -ArgumentList @('/i', ('"' + $msi + '"'), '/qn', '/norestart', '{features}') -Wait -PassThru
  if ($p.ExitCode -ne 0 -and $p.ExitCode -ne 3010) {{ exit $p.ExitCode }}
}}
$cfg = (Get-ItemProperty 'HKLM:\SOFTWARE\OpenVPN').config_dir
if (-not $cfg) {{ $cfg = Join-Path (Get-ItemProperty 'HKLM:\SOFTWARE\OpenVPN').'(default)' 'config' }}
$d = Join-Path $cfg 'BootyBay'
New-Item -ItemType Directory -Force -Path $d | Out-Null
icacls $d /grant '*S-1-5-32-545:(OI)(CI)M' | Out-Null
$base = (Get-ItemProperty 'HKLM:\SOFTWARE\OpenVPN').'(default)'
$tapctl = Join-Path $base 'bin\tapctl.exe'
if (-not (Get-NetAdapter -Name '{wintun}' -ErrorAction SilentlyContinue)) {{ & $tapctl create --hwid wintun --name '{wintun}' | Out-Null }}
if (-not (Get-NetAdapter -Name '{tap}' -ErrorAction SilentlyContinue)) {{ & $tapctl create --hwid 'root\tap0901' --name '{tap}' | Out-Null }}
Set-Service {svc} -StartupType Automatic
Start-Service {svc}
exit 0
"#,
        wintun = ADAPTER_WINTUN,
        tap = ADAPTER_TAP,
        msi = ps_quote(&msi.display().to_string()),
        svc = SERVICE,
        features = MSI_FEATURES,
    );
    let encoded = {
        use base64::Engine as _;
        let utf16: Vec<u8> = script.encode_utf16().flat_map(|w| w.to_le_bytes()).collect();
        base64::engine::general_purpose::STANDARD.encode(utf16)
    };
    let launcher = format!(
        "try {{ $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden \
-ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','{encoded}'; exit $p.ExitCode }} \
catch {{ exit 1223 }}"
    );
    let out = hidden("powershell.exe")
        .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", &launcher])
        .output()
        .map_err(|e| format!("could not start the installer: {e}"))?;
    match out.status.code() {
        Some(0) => Ok(status()),
        Some(1223) => Err("The admin prompt was cancelled — nothing changed.".into()),
        Some(90) => Err("The bundled OpenVPN installer failed its signature check.".into()),
        Some(1618) => Err("Another installation is running. Try again in a minute.".into()),
        Some(c) => Err(format!("The engine install failed (code {c}).")),
        None => Err("The engine install was interrupted.".into()),
    }
}
