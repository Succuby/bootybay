// One UI, three hosts:
//   windows — Tauri (invoke / listen)
//   android — WebView bridge (window.BootyBayAndroid, see android MainActivity.kt)
//   preview — a plain browser: sample data, simulated voyages
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";

type AndroidBridge = { call(id: string, command: string, argsJson: string): void };
type W = Window & {
  __TAURI_INTERNALS__?: unknown;
  BootyBayAndroid?: AndroidBridge;
  __bbResolve?: (id: string, ok: boolean, json: string) => void;
  __bbEmit?: (event: string, json: string) => void;
};
const w = window as W;

export const inTauri = typeof w.__TAURI_INTERNALS__ !== "undefined";
export const inAndroid = typeof w.BootyBayAndroid !== "undefined";
export const native = inTauri || inAndroid;
export const platform: "windows" | "android" | "preview" = inTauri ? "windows" : inAndroid ? "android" : "preview";

const pending = new Map<string, { res: (v: unknown) => void; rej: (e: unknown) => void }>();
const listeners = new Map<string, ((payload: unknown) => void)[]>();
let seq = 0;

w.__bbResolve = (id, ok, json) => {
  const p = pending.get(id);
  if (!p) return;
  pending.delete(id);
  let value: unknown = null;
  try {
    value = JSON.parse(json);
  } catch {
    value = json;
  }
  if (ok) p.res(value);
  else p.rej(value);
};
w.__bbEmit = (event, json) => {
  let payload: unknown = null;
  try {
    payload = JSON.parse(json);
  } catch {
    payload = json;
  }
  for (const f of listeners.get(event) ?? []) f(payload);
};

export function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (inTauri) return invoke<T>(command, args);
  if (inAndroid) {
    return new Promise<T>((res, rej) => {
      const id = `c${++seq}`;
      pending.set(id, { res: res as (v: unknown) => void, rej });
      w.BootyBayAndroid!.call(id, command, JSON.stringify(args));
    });
  }
  return Promise.reject(new Error(`${command}: not available in preview`));
}

export function on<T>(event: string, f: (payload: T) => void): void {
  if (inTauri) {
    void listen<T>(event, (e) => f(e.payload));
    return;
  }
  const list = listeners.get(event) ?? [];
  list.push(f as (p: unknown) => void);
  listeners.set(event, list);
}
