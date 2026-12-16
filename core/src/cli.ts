// BootyBay core — live smoke test / dev CLI.
//
//   npm run fetch           fetch the live VPN Gate pool and summarise it
//   npm run fetch -- 20     limit to the top 20 fastest
//
// This proves the free-location source works end-to-end: fetch → parse →
// decode .ovpn → sort. It talks to the real VPN Gate API over the network.

import { fetchLocations } from "./vpngate.ts";

const limitArg = process.argv[2] ? Number(process.argv[2]) : 15;
const limit = Number.isFinite(limitArg) && limitArg > 0 ? limitArg : 15;

function fmtPing(ms: number | null): string {
  return ms == null ? "   ?" : `${String(ms).padStart(4)}`;
}

async function main(): Promise<void> {
  const t0 = Date.now();
  process.stdout.write("Fetching VPN Gate free relay pool …\n");

  // Fetch the whole pool first (no limit) so we can report the true size.
  const all = await fetchLocations();
  const top = all.slice(0, limit);
  const elapsed = ((Date.now() - t0) / 1000).toFixed(1);

  const byCountry = new Map<string, number>();
  for (const l of all) byCountry.set(l.countryCode, (byCountry.get(l.countryCode) ?? 0) + 1);
  const countries = [...byCountry.entries()].sort((a, b) => b[1] - a[1]);

  const tcp443 = all.filter((l) => l.proto === "tcp" && l.port === 443).length;

  process.stdout.write(
    `\nLive relays: ${all.length}  across ${countries.length} countries  (${elapsed}s)\n`,
  );
  process.stdout.write(
    `Stealth-capable now (OpenVPN TCP/443): ${tcp443}\n`,
  );
  process.stdout.write(
    `Top countries: ${countries.slice(0, 8).map(([c, n]) => `${c}:${n}`).join("  ")}\n\n`,
  );

  process.stdout.write(`Top ${top.length} fastest locations:\n`);
  process.stdout.write("  #  Country           Speed    Ping  Proto/Port   Host\n");
  process.stdout.write("  -  ----------------  -------  ----  -----------  --------------------\n");
  top.forEach((l, i) => {
    const row =
      `  ${String(i + 1).padStart(2)} ` +
      ` ${(l.country || l.countryCode).slice(0, 16).padEnd(16)} ` +
      ` ${(l.speedMbps.toFixed(1) + " Mbps").padStart(9)} ` +
      ` ${fmtPing(l.pingMs)}  ` +
      ` ${(l.proto + (l.port ? "/" + l.port : "")).padEnd(11)} ` +
      ` ${l.id.slice(0, 20)}`;
    process.stdout.write(row + "\n");
  });

  // Sanity: the fastest profile should be a real, usable .ovpn.
  const sample = top[0];
  if (sample) {
    const ok = /^client/im.test(sample.ovpnConfig) && /^remote\s+\S+/im.test(sample.ovpnConfig);
    process.stdout.write(
      `\nProfile sanity (fastest relay ${sample.id}): ` +
        `${ok ? "OK" : "SUSPECT"} — ${sample.ovpnConfig.split(/\r?\n/).length} lines, ` +
        `${sample.ovpnConfig.length} bytes\n`,
    );
  }
}

main().catch((err) => {
  process.stderr.write(`\nFAILED: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
