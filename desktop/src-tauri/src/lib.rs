// BootyBay desktop — Tauri backend.
//
// Privileged / networked work lives here in Rust: fetching the VPN Gate pool
// and (later) bringing up the OpenVPN + Wintun tunnel. The WebView frontend
// calls these commands via `invoke()`.

mod vpngate;

use vpngate::Location;

/// Fetch the live VPN Gate location list, cleaned and sorted fastest-first.
#[tauri::command]
async fn fetch_locations(limit: Option<usize>) -> Result<Vec<Location>, String> {
    vpngate::fetch_locations(limit)
        .await
        .map_err(|e| e.to_string())
}

/// Connect to a location.
///
/// STUB: the OpenVPN engine + Wintun driver are not bundled yet (plan A1/A4).
/// For now this just confirms the selection so the UI flow (ship sails, flag
/// plants) can be built and demoed end-to-end against real data.
#[tauri::command]
fn connect(id: String) -> Result<String, String> {
    Ok(format!(
        "Selected relay {id}. Tunnel engine (OpenVPN + Wintun) not bundled yet — see plan A1/A4."
    ))
}

/// Disconnect the current tunnel. STUB until the engine is bundled.
#[tauri::command]
fn disconnect() -> Result<String, String> {
    Ok("Disconnected.".to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            fetch_locations,
            connect,
            disconnect
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
