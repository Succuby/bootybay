// Builds the BootyBay app icon (galleon on a parchment compass disc) as an
// HTML page from the same artwork the app uses (src/art.ts). Render it to a
// 1024px PNG with a headless browser, then run `npx tauri icon <png>`.
//   node scripts/make-icon.mjs <outdir>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const art = fs.readFileSync(path.join(here, "..", "src", "art.ts"), "utf8");
const pick = (name) => {
  const start = art.indexOf(`export const ${name} = /* svg */ \``);
  const body = art.indexOf("`", start) + 1;
  return art.slice(body, art.indexOf("`;", body));
};
const defs = pick("DEFS");
const ship = pick("SHIP");

const rays = Array.from({ length: 16 }, (_, i) => {
  const a = (i * Math.PI) / 8;
  return `<line x1="512" y1="512" x2="${512 + Math.cos(a) * 700}" y2="${512 + Math.sin(a) * 700}"/>`;
}).join("");

const html = `<!doctype html><html><body style="margin:0;background:transparent">
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">${defs}
<defs>
  <radialGradient id="disc" cx="50%" cy="42%" r="60%">
    <stop offset="0" stop-color="#f6ecd2"/><stop offset="0.75" stop-color="#e6d3a6"/><stop offset="1" stop-color="#c9ad74"/>
  </radialGradient>
  <linearGradient id="seaI" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#9fb39a"/><stop offset="1" stop-color="#7d9479"/>
  </linearGradient>
  <clipPath id="c"><circle cx="512" cy="512" r="452"/></clipPath>
</defs>
<circle cx="512" cy="512" r="500" fill="#3b2716"/>
<circle cx="512" cy="512" r="478" fill="url(#disc)"/>
<g clip-path="url(#c)">
  <g stroke="#6b5238" stroke-opacity=".35" stroke-width="3">${rays}</g>
  <rect x="0" y="655" width="1024" height="400" fill="url(#seaI)"/>
  <g transform="translate(520,668) scale(5.6)">${ship}</g>
</g>
<circle cx="512" cy="512" r="462" fill="none" stroke="#3b2716" stroke-width="6" stroke-dasharray="28 10 6 10"/>
</svg></body></html>`;

const out = process.argv[2] ?? ".";
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, "icon.html"), html);
console.log(path.join(out, "icon.html"));
