import { call, native, on, platform } from "./platform";
import { WorldChart, type Port } from "./map";
import { CITY_COORDS, countryAnchor, countryName, flagUrl, homePort, type LonLat } from "./geo";

/** Mirrors Rust `sources::Server`. */
interface Server {
  id: string;
  provider: "vpngate" | "riseup";
  country: string;
  countryCode: string;
  city: string | null;
  ip: string;
  port: number;
  proto: "tcp" | "udp";
  speedMbps: number;
  pingMs: number | null;
  sessions: number;
  score: number;
  live: boolean;
  verified: boolean;
  source: string;
}
interface SourceReport { name: string; ok: boolean; count: number; note: string }
interface Catalog { servers: Server[]; sources: SourceReport[] }
interface StatusEvent {
  state: "connecting" | "connected" | "disconnected" | "error";
  message: string;
  stage: string | null;
  retryable: boolean;
  engine: boolean;
  localIp: string | null;
  remoteIp: string | null;
  serverId: string;
  reason?: string | null;
}
interface EngineStatus { installed: boolean; service: string; profileDirOk: boolean; ready: boolean; detail: string; fixLabel?: string }

const $ = <T extends HTMLElement = HTMLElement>(sel: string): T => document.querySelector(sel) as T;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const MAX_TRIES = 5;
const STAGES = ["START", "TCP_CONNECT", "WAIT", "AUTH", "GET_CONFIG", "ASSIGN_IP", "ADD_ROUTES", "CONNECTED"];
const STAGE_PROGRESS: Record<string, number> = {
  START: 0.06, RESOLVE: 0.1, TCP_CONNECT: 0.2, WAIT: 0.32, AUTH: 0.46, GET_CONFIG: 0.62,
  ASSIGN_IP: 0.76, ADD_ROUTES: 0.88, CONNECTED: 1,
};

// ---- state ---------------------------------------------------------------------
let servers: Server[] = [];
let loading = false;
let provider: "all" | "vpngate" | "riseup" = "all";
let openCountry: string | null = null;
let engineReady = !native;
let voyage: {
  countryCode: string;
  label: string;
  tried: Set<string>;
  current: Server;
  attempts: number;
  /** /24 networks already tried, and ones that refused us (AUTH_FAILED). */
  triedNets: Set<string>;
  badNets: Set<string>;
  adapterRetried: boolean;
} | null = null;
let connected: Server | null = null;
let connectedAt = 0;
const logLines: string[] = [];

const chart = new WorldChart(document.querySelector("#chart") as SVGSVGElement, homePort());
chart.onPortClick = (p) => openCountryRow(p.countryCode, true);

// ---- helpers -----------------------------------------------------------------------
const stealthOn = () => $<HTMLInputElement>("#stealth").checked;
const isStealth = (s: Server) => s.proto === "tcp" && (s.port === 443 || s.port === 80);

function rank(a: Server, b: Server): number {
  if (stealthOn() && isStealth(a) !== isStealth(b)) return isStealth(a) ? -1 : 1;
  if (a.live !== b.live) return a.live ? -1 : 1;
  if (a.verified !== b.verified) return a.verified ? -1 : 1;
  if (b.speedMbps !== a.speedMbps) return b.speedMbps - a.speedMbps;
  return (a.pingMs ?? 9999) - (b.pingMs ?? 9999);
}

function serverAt(s: Server): LonLat | null {
  if (s.city && CITY_COORDS[s.city]) return CITY_COORDS[s.city];
  return countryAnchor(s.countryCode);
}

function displayCountry(cc: string, fallback = ""): string {
  return countryName(cc, fallback);
}

function visible(): Server[] {
  const q = $<HTMLInputElement>("#search").value.trim().toLowerCase();
  return servers.filter((s) => {
    if (provider !== "all" && s.provider !== provider) return false;
    if (!q) return true;
    return (
      displayCountry(s.countryCode, s.country).toLowerCase().includes(q) ||
      s.country.toLowerCase().includes(q) ||
      s.countryCode.toLowerCase() === q ||
      (s.city ?? "").toLowerCase().includes(q)
    );
  });
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function toast(msg: string, ms = 4200): void {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  clearTimeout((toast as unknown as { h?: number }).h);
  (toast as unknown as { h?: number }).h = window.setTimeout(() => t.classList.add("hidden"), ms);
}

function setCard(state: "idle" | "busy" | "up" | "error", word: string, msg: string): void {
  $("#status-card").dataset.state = state;
  $(".voyage").dataset.state = state;
  $("#state-word").textContent = word;
  $("#status").textContent = msg;
  $("#fastest").classList.toggle("hidden", state === "busy" || state === "up");
  $("#anchor").classList.toggle("hidden", !(state === "busy" || state === "up"));
  $("#anchor").textContent = state === "busy" ? "Abandon voyage" : "Drop anchor";
}

function setStage(stage: string | null): void {
  const idx = stage ? STAGES.indexOf(stage === "RESOLVE" ? "START" : stage) : -1;
  document.querySelectorAll<HTMLLIElement>("#stages li").forEach((li, i) => {
    li.classList.toggle("done", idx >= 0 && i < idx);
    li.classList.toggle("now", idx >= 0 && i === idx && stage !== "CONNECTED");
    if (stage === "CONNECTED") li.classList.add("done");
  });
}

function setFacts(s: Server | null, ip: string | null = null): void {
  $("#f-port").textContent = s ? `${s.city ? s.city + ", " : ""}${displayCountry(s.countryCode, s.country)}` : "—";
  $("#f-relay").textContent = s ? `${s.ip}:${s.port}/${s.proto}` : "—";
  $("#f-ip").textContent = ip ?? "—";
  if (!s) $("#f-bytes").textContent = "—";
}

function addLog(line: string): void {
  logLines.push(line);
  if (logLines.length > 400) logLines.splice(0, logLines.length - 400);
  const pre = $("#loglines");
  if (!$("#log").classList.contains("hidden")) {
    pre.textContent = logLines.join("\n");
    pre.scrollTop = pre.scrollHeight;
  }
}

// ---- rendering ---------------------------------------------------------------------
function renderPorts(): void {
  const list = visible();
  const byKey = new Map<string, Port>();
  for (const s of list) {
    const isRiseup = s.provider === "riseup";
    const key = isRiseup ? `riseup:${s.city}` : s.countryCode;
    const at = serverAt(s);
    if (!at) continue;
    const p = byKey.get(key);
    if (p) p.count++;
    else
      byKey.set(key, {
        key,
        countryCode: s.countryCode,
        label: isRiseup ? `${s.city} (Riseup)` : displayCountry(s.countryCode, s.country),
        at,
        count: 1,
        kind: isRiseup ? "riseup" : "vpngate",
      });
  }
  chart.setPorts([...byKey.values()]);
}

function renderList(): void {
  const list = visible();
  const groups = new Map<string, Server[]>();
  for (const s of list) {
    const g = groups.get(s.countryCode) ?? [];
    g.push(s);
    groups.set(s.countryCode, g);
  }
  const rows = [...groups.entries()].sort((a, b) => b[1].length - a[1].length);
  const ul = $("#countries");
  ul.innerHTML = "";
  if (rows.length === 0) {
    ul.innerHTML = `<li class="more">${servers.length ? "No port matches that search." : "No ports charted yet."}</li>`;
    return;
  }
  for (const [cc, group] of rows) {
    group.sort(rank);
    const best = group[0];
    const li = document.createElement("li");
    const flag = flagUrl(cc);
    const providers = new Set(group.map((s) => s.provider));
    const here = connected && connected.countryCode === cc;
    li.innerHTML = `
      <div class="crow${openCountry === cc ? " open" : ""}" data-cc="${cc}">
        ${flag ? `<img src="${flag}" alt="" />` : `<span class="noflag"></span>`}
        <div>
          <div class="cname">${esc(displayCountry(cc, best.country))}</div>
          <div class="cmeta">${esc(
            [
              best.speedMbps ? `best ${best.speedMbps.toFixed(0)} Mbps` : "",
              best.pingMs ? `${best.pingMs} ms` : "",
              providers.has("riseup") ? "Riseup" : "",
            ].filter(Boolean).join(" · "),
          )}</div>
        </div>
        <span class="ccount${here ? " here" : ""}">${group.length}</span>
      </div>`;
    li.querySelector(".crow")!.addEventListener("click", () => openCountryRow(cc, false));
    if (openCountry === cc) li.appendChild(serverList(group));
    ul.appendChild(li);
  }
}

function serverList(group: Server[]): HTMLElement {
  const ul = document.createElement("ul");
  ul.className = "servers";
  const busy = voyage !== null;
  const first = document.createElement("li");
  first.className = "srow";
  first.innerHTML = `<span class="sinfo">Best first. BootyBay tries the next one if a relay doesn't answer.</span>`;
  const go = document.createElement("button");
  go.className = "btn btn-gold btn-sm";
  go.textContent = "Sail here";
  go.disabled = busy;
  go.addEventListener("click", () => sailTo(group[0]));
  first.appendChild(go);
  ul.appendChild(first);

  const LIMIT = 25;
  for (const s of group.slice(0, LIMIT)) {
    const li = document.createElement("li");
    li.className = "srow" + (connected?.id === s.id ? " current" : "");
    const tags = [
      isStealth(s) ? `<span class="tag tag-stealth">stealth</span>` : "",
      s.live ? `<span class="tag tag-live">live</span>` : "",
      s.verified ? `<span class="tag tag-ok">verified</span>` : "",
    ].join("");
    const name = s.provider === "riseup" ? `Riseup · ${s.city}` : `${s.ip}`;
    const info = [
      s.speedMbps ? `${s.speedMbps.toFixed(0)} Mbps` : null,
      s.pingMs ? `${s.pingMs} ms` : null,
      s.provider === "riseup" ? "udp 1194 / tcp 80" : `${s.proto}/${s.port}`,
    ].filter(Boolean).join(" · ");
    li.innerHTML = `<div><div class="sname">${esc(name)}${tags}</div><div class="sinfo">${esc(info)}</div></div>`;
    const b = document.createElement("button");
    b.className = "btn btn-sm";
    if (connected?.id === s.id) {
      b.textContent = "Leave";
      b.addEventListener("click", disconnect);
    } else {
      b.textContent = voyage?.current.id === s.id ? "Sailing…" : "Connect";
      b.disabled = busy;
      b.addEventListener("click", () => sailTo(s, true));
    }
    li.appendChild(b);
    ul.appendChild(li);
  }
  if (group.length > LIMIT) {
    const more = document.createElement("li");
    more.className = "more";
    more.textContent = `…and ${group.length - LIMIT} more relays (used automatically as back-ups).`;
    ul.appendChild(more);
  }
  return ul;
}

function openCountryRow(cc: string, fromMap: boolean): void {
  openCountry = openCountry === cc && !fromMap ? null : cc;
  renderList();
  chart.select(openCountry ? (servers.some((s) => s.countryCode === cc && s.provider === "vpngate") ? cc : `riseup:${servers.find((s) => s.countryCode === cc)?.city}`) : null);
  if (openCountry) {
    const at = countryAnchor(cc);
    if (at && !voyage && !connected) chart.focus(at, 2.6);
    document.querySelector(`.crow[data-cc="${cc}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

function render(): void {
  renderPorts();
  renderList();
}

function renderSummary(cat: Catalog): void {
  const countries = new Set(cat.servers.map((s) => s.countryCode)).size;
  $("#summary").textContent = `${cat.servers.length.toLocaleString()} free servers in ${countries} countries`;
  $("#sources").innerHTML = cat.sources
    .map((s) => `<div class="${s.ok ? "" : "bad"}">${s.ok ? "✓" : "✗"} ${esc(s.name)}: ${s.ok ? s.count.toLocaleString() : esc(s.note)}</div>`)
    .join("");
}

// ---- data --------------------------------------------------------------------------
async function loadServers(): Promise<void> {
  $("#summary").textContent = "Hauling in the charts from VPN Gate, GitHub and Riseup…";
  loading = true;
  try {
    const cat = native ? await call<Catalog>("fetch_servers") : mockCatalog();
    servers = cat.servers;
    renderSummary(cat);
    render();
    if (!voyage && !connected) setCard("idle", "In harbour", "Pick a port on the chart, or sail to the fastest.");
  } catch (e) {
    $("#summary").textContent = "The charts could not be fetched.";
    setCard("error", "Fog", `Couldn't load servers: ${String(e)}`);
  } finally {
    loading = false;
  }
}

async function checkEngine(): Promise<void> {
  if (!native) return;
  try {
    const st = await call<EngineStatus>("engine_status");
    engineReady = st.ready;
    $("#engine").classList.toggle("hidden", st.ready);
    $("#engine-text").textContent = platform === "windows" ? `${st.detail} It needs one admin prompt, once.` : st.detail;
    $("#engine-fix").textContent = st.fixLabel ?? (st.installed ? "Repair engine" : "Install engine");
  } catch (e) {
    console.warn(e);
  }
}

async function repairEngine(): Promise<void> {
  const btn = $<HTMLButtonElement>("#engine-fix");
  btn.disabled = true;
  btn.textContent = platform === "android" ? "Opening the store…" : "Answer the admin prompt…";
  try {
    await call<EngineStatus>("repair_engine");
    if (platform === "windows") toast("Tunnel engine installed. Ready to sail.");
  } catch (e) {
    toast(String(e), 7000);
  } finally {
    btn.disabled = false;
    await checkEngine();
  }
}

// ---- voyage ------------------------------------------------------------------------
async function sailTo(s: Server, exact = false): Promise<void> {
  if (!engineReady) {
    toast("Install the tunnel engine first (button at the top).");
    $("#engine").animate([{ transform: "scale(1)" }, { transform: "scale(1.04)" }, { transform: "scale(1)" }], 400);
    return;
  }
  if (connected) {
    // switching ports: leave quietly first
    connected = null;
    chart.strike();
    if (native) await call("tunnel_disconnect");
  }
  const label = s.provider === "riseup" ? `${s.city}` : displayCountry(s.countryCode, s.country);
  voyage = {
    countryCode: s.countryCode, label, tried: new Set(), current: s, attempts: 0,
    triedNets: new Set(), badNets: new Set(), adapterRetried: false,
  };
  void exact;
  const at = serverAt(s);
  if (at) chart.setSail(at);
  launch(s);
}

async function launch(s: Server): Promise<void> {
  if (!voyage) return;
  voyage.current = s;
  voyage.tried.add(s.id);
  voyage.triedNets.add(net24(s.ip));
  voyage.attempts++;
  const n = voyage.attempts;
  setFacts(s);
  setStage("START");
  setCard("busy", "Under way", `Setting sail for ${voyage.label}${n > 1 ? ` (relay ${n} of ${MAX_TRIES})` : ""}…`);
  chart.advance(STAGE_PROGRESS.START);
  render();
  try {
    if (native) await call("tunnel_connect", { serverId: s.id, stealth: stealthOn() });
    else mockConnect(s);
  } catch (e) {
    onStatus({ state: "error", message: String(e), stage: null, retryable: false, engine: true, localIp: null, remoteIp: null, serverId: s.id });
  }
}

/** Relays in one /24 usually belong to one operator (e.g. VPN Gate's own
 *  219.100.37.x cluster) and share limits, so spread retries across them. */
function net24(ip: string): string {
  return ip.split(".").slice(0, 3).join(".");
}

function nextCandidate(): Server | null {
  if (!voyage) return null;
  const v = voyage;
  const same = servers
    .filter((s) => s.countryCode === v.countryCode && !v.tried.has(s.id) && !v.badNets.has(net24(s.ip)))
    .sort((a, b) => {
      const fa = v.triedNets.has(net24(a.ip)) ? 1 : 0;
      const fb = v.triedNets.has(net24(b.ip)) ? 1 : 0;
      return fa - fb || rank(a, b);
    });
  return same[0] ?? null;
}

function onStatus(ev: StatusEvent): void {
  if (voyage && ev.serverId !== voyage.current.id && ev.state !== "disconnected") return;
  if (ev.stage) setStage(ev.stage);

  if (ev.state === "connecting" && voyage) {
    setCard("busy", "Under way", ev.message);
    if (ev.stage && STAGE_PROGRESS[ev.stage]) chart.advance(STAGE_PROGRESS[ev.stage]);
  } else if (ev.state === "connected" && voyage) {
    connected = voyage.current;
    connectedAt = Date.now();
    const label = voyage.label;
    voyage = null;
    setCard("up", "Landfall!", ev.message);
    setFacts(connected, ev.localIp);
    chart.arrive(flagUrl(connected.countryCode), label);
    render();
  } else if (ev.state === "error") {
    if (voyage && ev.reason === "adapter" && !voyage.adapterRetried) {
      // our side, not the relay's: same relay again on the spare adapter
      voyage.adapterRetried = true;
      voyage.attempts--;
      toast(ev.message);
      addLog(`[BootyBay] ${ev.message} -> retrying ${voyage.current.ip}:${voyage.current.port} on the spare adapter`);
      launch(voyage.current);
      return;
    }
    if (voyage && ev.reason === "auth") voyage.badNets.add(net24(voyage.current.ip));
    if (voyage && ev.retryable && voyage.attempts < MAX_TRIES) {
      const next = nextCandidate();
      if (next) {
        toast(`${ev.message} Trying another relay in ${voyage.label}…`);
        addLog(`[BootyBay] ${ev.message} -> next relay ${next.ip}:${next.port}`);
        launch(next);
        return;
      }
    }
    const where = voyage?.label;
    voyage = null;
    connected = null;
    chart.turnBack();
    setStage(null);
    setFacts(null);
    setCard("error", ev.engine ? "Engine trouble" : "Turned back", where ? `${ev.message} (gave up on ${where})` : ev.message);
    if (ev.engine) checkEngine();
    render();
  } else if (ev.state === "disconnected") {
    voyage = null;
    connected = null;
    chart.strike();
    setStage(null);
    setFacts(null);
    setCard("idle", "In harbour", ev.message);
    render();
  }
}

async function disconnect(): Promise<void> {
  if (!voyage && !connected) return;
  setCard("busy", "Striking colours", "Dropping anchor…");
  if (native) await call("tunnel_disconnect");
  else onStatus({ state: "disconnected", message: "Anchors down — disconnected.", stage: null, retryable: false, engine: false, localIp: null, remoteIp: null, serverId: "" });
}

function sailFastest(): void {
  const pool = visible().filter((s) => s.provider === "vpngate").sort(rank);
  const pick = pool[0] ?? visible()[0];
  if (pick) sailTo(pick);
  else toast(loading ? "Still hauling in the charts — one moment…" : "No ports charted yet.");
}

setInterval(() => {
  if (connected) {
    const s = Math.floor((Date.now() - connectedAt) / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    $("#timer").textContent = `${h ? h + ":" : ""}${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  } else $("#timer").textContent = "";
}, 1000);

// ---- preview mode (plain browser, no Tauri): fake data, simulated voyage ---------------
function mockCatalog(): Catalog {
  const rows: [string, string, number, number][] = [
    ["JP", "Japan", 40, 220], ["KR", "Korea Republic of", 38, 180], ["US", "United States", 29, 140],
    ["TH", "Thailand", 31, 90], ["VN", "Viet Nam", 23, 70], ["RU", "Russian Federation", 20, 60],
    ["NL", "Netherlands", 4, 95], ["AU", "Australia", 5, 50], ["RO", "Romania", 2, 120], ["BR", "Brazil", 3, 40],
    ["GB", "United Kingdom", 2, 88], ["IN", "India", 3, 35], ["CA", "Canada", 2, 75], ["DE", "Germany", 1, 66],
  ];
  const list: Server[] = [];
  let n = 0;
  for (const [cc, name, count, speed] of rows)
    for (let i = 0; i < count; i++)
      list.push({
        id: `vg:10.0.${n}.${i}:443`, provider: "vpngate", country: name, countryCode: cc, city: null,
        ip: `203.0.${n++ % 250}.${i + 1}`, port: i % 3 ? 1194 : 443, proto: i % 2 ? "udp" : "tcp",
        speedMbps: Math.max(5, speed - i * 3), pingMs: 10 + i, sessions: i, score: 1000 - i,
        live: i < 3, verified: i % 2 === 0, source: "preview",
      });
  for (const [city, cc] of [["Paris", "FR"], ["Amsterdam", "NL"], ["Montreal", "CA"], ["Miami", "US"], ["Seattle", "US"]])
    list.push({
      id: `rv:${city}`, provider: "riseup", country: cc, countryCode: cc, city, ip: "198.51.100.7", port: 1194,
      proto: "udp", speedMbps: 0, pingMs: null, sessions: 0, score: 0, live: true, verified: false, source: "preview",
    });
  return {
    servers: list,
    sources: [
      { name: "VPN Gate live list", ok: true, count: 96, note: "" },
      { name: "VPN Gate pool (GitHub)", ok: true, count: list.length - 101, note: "" },
      { name: "Riseup VPN", ok: true, count: 5, note: "" },
    ],
  };
}

function mockConnect(s: Server): void {
  const fail = (window as unknown as { mockFail?: boolean }).mockFail;
  const steps = ["TCP_CONNECT", "WAIT", "AUTH", "GET_CONFIG", "ASSIGN_IP", "ADD_ROUTES"];
  steps.forEach((st, i) =>
    setTimeout(() => {
      if (voyage?.current.id !== s.id) return;
      onStatus({ state: "connecting", message: `Preview: ${st}`, stage: st, retryable: false, engine: false, localIp: null, remoteIp: null, serverId: s.id });
    }, 700 * (i + 1)),
  );
  setTimeout(() => {
    if (voyage?.current.id !== s.id) return;
    if (fail) onStatus({ state: "error", message: "The relay is not answering.", stage: null, retryable: true, engine: false, localIp: null, remoteIp: null, serverId: s.id });
    else onStatus({ state: "connected", message: "Tunnel up — sailing under a false flag.", stage: "CONNECTED", retryable: false, engine: false, localIp: "10.211.1.17", remoteIp: s.ip, serverId: s.id });
  }, 700 * (steps.length + 1));
}

// ---- wiring -------------------------------------------------------------------------
window.addEventListener("DOMContentLoaded", async () => {
  $("#refresh").addEventListener("click", loadServers);
  $("#fastest").addEventListener("click", sailFastest);
  $("#anchor").addEventListener("click", disconnect);
  $("#engine-fix").addEventListener("click", repairEngine);
  $("#search").addEventListener("input", () => render());
  $("#stealth").addEventListener("change", () => renderList());
  document.querySelectorAll<HTMLButtonElement>("#providers .chip").forEach((b) =>
    b.addEventListener("click", () => {
      provider = b.dataset.p as typeof provider;
      document.querySelectorAll("#providers .chip").forEach((c) => c.classList.toggle("on", c === b));
      render();
    }),
  );
  $("#logbtn").addEventListener("click", async () => {
    $("#log").classList.toggle("hidden");
    $("#loglines").textContent = logLines.join("\n") || "(nothing logged yet)";
    if (native) $("#logpath").textContent = await call<string>("log_file");
  });
  $("#logclose").addEventListener("click", () => $("#log").classList.add("hidden"));

  if (native) {
    on<StatusEvent>("tunnel://status", onStatus);
    on<string | { line: string }>("tunnel://log", (p) => addLog(typeof p === "string" ? p : p.line));
    on<{ bytesIn: number; bytesOut: number }>("tunnel://bytes", (p) => {
      $("#f-bytes").textContent = `↓ ${fmtBytes(p.bytesIn)} ↑ ${fmtBytes(p.bytesOut)}`;
    });
    on("engine://changed", () => void checkEngine());
  }
  document.body.dataset.platform = platform;
  setCard("idle", "In harbour", "Charting the free seas…");
  await checkEngine();
  await loadServers();
});
