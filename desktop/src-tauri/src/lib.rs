// BootyBay desktop — Tauri backend.
//
// sources: free server lists (VPN Gate live + GitHub pool, Riseup)
// engine:  OpenVPN Interactive Service status / one-prompt install
// tunnel:  start/stop tunnels through that service, stream status events
//
// The WebView calls these commands via `invoke()` and listens for
// `tunnel://status`, `tunnel://log` and `tunnel://bytes` events.

mod engine;
mod sources;
mod tunnel;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use sources::{Catalog, Server};
use tauri::{Manager, State};

#[derive(Default)]
struct AppState {
    servers: Mutex<HashMap<String, Server>>,
    vpngate_template: Mutex<Option<String>>,
    tunnel: Arc<tunnel::TunnelState>,
}

/// Fetch every free source and return the merged list.
#[tauri::command]
async fn fetch_servers(state: State<'_, AppState>) -> Result<Catalog, String> {
    let (catalog, template) = sources::fetch_all().await;
    if catalog.servers.is_empty() {
        let why: Vec<String> = catalog
            .sources
            .iter()
            .map(|s| format!("{}: {}", s.name, s.note))
            .collect();
        return Err(format!("No source answered. {}", why.join(" · ")));
    }
    if template.is_some() {
        *state.vpngate_template.lock().unwrap() = template;
    }
    let mut map = state.servers.lock().unwrap();
    map.clear();
    for s in &catalog.servers {
        map.insert(s.id.clone(), s.clone());
    }
    Ok(catalog)
}

#[tauri::command]
async fn engine_status() -> Result<engine::EngineStatus, String> {
    tauri::async_runtime::spawn_blocking(engine::status)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn repair_engine(app: tauri::AppHandle) -> Result<engine::EngineStatus, String> {
    tauri::async_runtime::spawn_blocking(move || engine::repair(&app))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn tunnel_connect(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    server_id: String,
    stealth: bool,
) -> Result<(), String> {
    let server = state
        .servers
        .lock()
        .unwrap()
        .get(&server_id)
        .cloned()
        .ok_or("That port is no longer on the chart — refresh the list.")?;
    let profile = match server.provider.as_str() {
        "riseup" => sources::riseup_profile(&server, stealth).await?,
        _ => {
            let template = state
                .vpngate_template
                .lock()
                .unwrap()
                .clone()
                .ok_or("No VPN Gate profile loaded — refresh the list.")?;
            sources::vpngate_profile(&template, &server)
        }
    };
    tunnel::connect(&app, &state.tunnel, server_id, profile)
}

#[tauri::command]
fn tunnel_disconnect(state: State<'_, AppState>) {
    tunnel::disconnect(&state.tunnel);
}

#[tauri::command]
fn log_file() -> String {
    tunnel::log_path().display().to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .setup(|_| {
            std::thread::spawn(engine::kill_v01_orphans);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fetch_servers,
            engine_status,
            repair_engine,
            tunnel_connect,
            tunnel_disconnect,
            log_file
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                let state = app.state::<AppState>();
                tunnel::shutdown(&state.tunnel);
            }
        });
}
