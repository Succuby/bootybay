// BootyBay desktop — Tauri backend.
//
// Networked / privileged work lives here in Rust: fetching the VPN Gate pool
// (vpngate) and driving the bundled OpenVPN engine (tunnel). The WebView
// frontend calls these commands via `invoke()` and listens for
// `tunnel://status` / `tunnel://log` events.

mod tunnel;
mod vpngate;

use vpngate::Location;

/// Fetch the live VPN Gate location list, cleaned and sorted fastest-first.
#[tauri::command]
async fn fetch_locations(limit: Option<usize>) -> Result<Vec<Location>, String> {
    vpngate::fetch_locations(limit)
        .await
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(tunnel::TunnelState::default())
        .invoke_handler(tauri::generate_handler![
            fetch_locations,
            tunnel::tunnel_connect,
            tunnel::tunnel_disconnect
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
