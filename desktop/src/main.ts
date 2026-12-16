import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

/** Mirrors the Rust `Location` (serde camelCase) and `core/src/types.ts`. */
interface Location {
  id: string;
  country: string;
  countryCode: string;
  ip: string;
  speedMbps: number;
  pingMs: number | null;
  sessions: number;
  score: number;
  ovpnConfig: string;
  proto: "tcp" | "udp" | "unknown";
  port: number | null;
}

interface StatusEvent {
  state: "connecting" | "connected" | "disconnected" | "error";
  message: string;
}

const inTauri =
  typeof (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ !== "undefined";

let locations: Location[] = [];
let connectedId: string | null = null;
let pendingId: string | null = null;

const $ = <T extends HTMLElement>(sel: string): T => document.querySelector(sel) as T;

function setStatus(text: string, kind: "idle" | "busy" | "up" | "error" = "idle"): void {
  const el = $("#status");
  el.textContent = text;
  el.dataset.kind = kind;
}

function flagRegional(code: string): string {
  if (!/^[A-Za-z]{2}$/.test(code)) return "🏴";
  const A = 0x1f1e6;
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => A + c.charCodeAt(0) - 65));
}

function buttonLabel(id: string): string {
  if (id === connectedId) return "Disconnect";
  if (id === pendingId) return "Connecting…";
  return "Connect";
}

function render(): void {
  const ul = $("#locations");
  if (locations.length === 0) {
    ul.innerHTML = `<li class="empty">No ports on the chart yet.</li>`;
    return;
  }
  ul.innerHTML = "";
  for (const l of locations) {
    const li = document.createElement("li");
    li.className = "row" + (l.id === connectedId ? " connected" : "");
    const transport =
      l.proto === "tcp" && l.port === 443
        ? `<span class="stealth-badge" title="OpenVPN TCP/443 — stealthiest VPN Gate offers">TCP/443 ⚓</span>`
        : `${l.proto}${l.port ? "/" + l.port : ""}`;
    li.innerHTML = `
      <span class="col-country"><span class="rflag">${flagRegional(l.countryCode)}</span> ${l.country || l.countryCode}</span>
      <span class="col-speed">${l.speedMbps.toFixed(1)} Mbps</span>
      <span class="col-ping">${l.pingMs == null ? "—" : l.pingMs + " ms"}</span>
      <span class="col-proto">${transport}</span>
      <span class="col-act"></span>`;
    const btn = document.createElement("button");
    btn.className = "btn btn-sm";
    btn.textContent = buttonLabel(l.id);
    btn.disabled = pendingId != null && l.id !== connectedId && l.id !== pendingId;
    btn.addEventListener("click", () => (l.id === connectedId ? disconnect() : connect(l)));
    li.querySelector(".col-act")!.appendChild(btn);
    ul.appendChild(li);
  }
}

async function loadLocations(): Promise<void> {
  if (!inTauri) {
    setStatus("Preview only — run `npm run tauri dev` to load live relays.", "error");
    $("#locations").innerHTML =
      `<li class="empty">The live VPN Gate list loads through the Rust backend.<br/>Start the app with <code>npm run tauri dev</code>.</li>`;
    return;
  }
  setStatus("Hauling in the charts…", "busy");
  try {
    locations = await invoke<Location[]>("fetch_locations", { limit: 80 });
    setStatus(`${locations.length} free ports charted — pick one and set sail.`, "idle");
    render();
  } catch (e) {
    setStatus(`Couldn't reach VPN Gate: ${String(e)}`, "error");
  }
}

async function connect(l: Location): Promise<void> {
  pendingId = l.id;
  $("#ship").classList.add("sailing");
  setStatus(`Setting sail to ${l.country || l.countryCode}…`, "busy");
  render();
  try {
    await invoke("tunnel_connect", { id: l.id, ovpnConfig: l.ovpnConfig });
    // Final state (connected / error) arrives via the tunnel://status event.
  } catch (e) {
    pendingId = null;
    $("#ship").classList.remove("sailing");
    setStatus(`Failed to start tunnel: ${String(e)}`, "error");
    render();
  }
}

async function disconnect(): Promise<void> {
  try {
    await invoke("tunnel_disconnect");
  } catch (e) {
    setStatus(`Failed to disconnect: ${String(e)}`, "error");
  }
}

function applyStatus(s: StatusEvent): void {
  const kind =
    s.state === "connected" ? "up" : s.state === "error" ? "error" : s.state === "connecting" ? "busy" : "idle";
  setStatus(s.message, kind);
  if (s.state === "connected") {
    connectedId = pendingId;
    pendingId = null;
    $("#flag").classList.add("planted");
  } else if (s.state === "disconnected" || s.state === "error") {
    connectedId = null;
    pendingId = null;
    $("#flag").classList.remove("planted");
    $("#ship").classList.remove("sailing");
  }
  render();
}

function sortByStealthThenSpeed(a: Location, b: Location): number {
  const s = (l: Location) => (l.proto === "tcp" && l.port === 443 ? 1 : 0);
  if ($("#stealth").matches(":checked") && s(a) !== s(b)) return s(b) - s(a);
  return b.speedMbps - a.speedMbps;
}

window.addEventListener("DOMContentLoaded", () => {
  $("#refresh").addEventListener("click", loadLocations);
  $("#fastest").addEventListener("click", () => {
    const pick = [...locations].sort(sortByStealthThenSpeed)[0];
    if (pick) connect(pick);
  });
  if (inTauri) {
    listen<StatusEvent>("tunnel://status", (e) => applyStatus(e.payload));
  }
  loadLocations();
});
