// Geography helpers: world shapes (Natural Earth via world-atlas, public
// domain), ISO code mapping, country anchor points, flags, and a home port.

import { feature } from "topojson-client";
import type { Topology, GeometryCollection } from "topojson-specification";
import type { Feature, FeatureCollection, Geometry, Polygon, MultiPolygon } from "geojson";
import { geoArea, geoCentroid } from "d3-geo";
import countries from "i18n-iso-countries";
import en from "i18n-iso-countries/langs/en.json";
import world50 from "world-atlas/countries-50m.json";

countries.registerLocale(en);

export type LonLat = [number, number];

export interface CountryShape {
  numeric: number;
  alpha2: string | null;
  name: string;
  feature: Feature<Geometry>;
}

const topo = world50 as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
const fc = feature(topo, topo.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>;

export const shapes: CountryShape[] = fc.features
  .filter((f) => f.id !== "010") // Antarctica: no ports there
  .map((f) => {
    const numeric = parseInt(String(f.id ?? "-1"), 10);
    const a2 = Number.isFinite(numeric) ? countries.numericToAlpha2(String(numeric).padStart(3, "0")) : undefined;
    return { numeric, alpha2: a2 ?? null, name: f.properties?.name ?? "", feature: f as Feature<Geometry> };
  });

const byAlpha2 = new Map<string, CountryShape>();
for (const s of shapes) if (s.alpha2) byAlpha2.set(s.alpha2, s);

/** Hand-placed anchors where the shape centroid would land somewhere odd. */
const ANCHOR_OVERRIDES: Record<string, LonLat> = {
  US: [-98.5, 39.5],
  CA: [-100, 56],
  RU: [55, 58], // western Russia, where the relays are
  FR: [2.4, 46.6],
  NO: [9.5, 61],
  NL: [5.3, 52.2],
  GB: [-1.8, 52.8],
  JP: [138.5, 36.2],
  ID: [110.5, -7.2],
  HK: [114.17, 22.32],
  SG: [103.82, 1.35],
  MO: [113.55, 22.17],
  TW: [121, 23.7],
  KR: [127.8, 36.4],
  CL: [-71, -33],
  NZ: [174.5, -40.5],
  MY: [102, 3.8],
  PH: [121.5, 14.5],
  VN: [106, 16.5],
};

/** Riseup gateways sit in known cities. */
export const CITY_COORDS: Record<string, LonLat> = {
  Paris: [2.35, 48.86],
  Amsterdam: [4.9, 52.37],
  Montreal: [-73.57, 45.5],
  Miami: [-80.19, 25.76],
  Seattle: [-122.33, 47.61],
  "New York City": [-74.0, 40.71],
  "New York": [-74.0, 40.71],
};

function largestPolygonCentroid(f: Feature<Geometry>): LonLat {
  const g = f.geometry;
  if (g.type === "MultiPolygon") {
    let best: Feature<Polygon> | null = null;
    let bestArea = -1;
    for (const coords of (g as MultiPolygon).coordinates) {
      const p: Feature<Polygon> = { type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates: coords } };
      const a = geoArea(p);
      if (a > bestArea) {
        bestArea = a;
        best = p;
      }
    }
    if (best) return geoCentroid(best) as LonLat;
  }
  return geoCentroid(f) as LonLat;
}

const anchorCache = new Map<string, LonLat | null>();
export function countryAnchor(alpha2: string): LonLat | null {
  const cc = alpha2.toUpperCase();
  if (anchorCache.has(cc)) return anchorCache.get(cc)!;
  let p: LonLat | null = ANCHOR_OVERRIDES[cc] ?? null;
  if (!p) {
    const s = byAlpha2.get(cc);
    if (s) p = largestPolygonCentroid(s.feature);
  }
  anchorCache.set(cc, p);
  return p;
}

export function countryName(alpha2: string, fallback = ""): string {
  return countries.getName(alpha2.toUpperCase(), "en", { select: "alias" }) || fallback || alpha2;
}

// Flags (flag-icons, MIT): every 4x3 SVG becomes a bundled asset URL.
const flagFiles = import.meta.glob("/node_modules/flag-icons/flags/4x3/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;
const flagByCode = new Map<string, string>();
for (const [path, url] of Object.entries(flagFiles)) {
  const m = path.match(/\/([a-z0-9-]+)\.svg$/);
  if (m) flagByCode.set(m[1], url);
}
export function flagUrl(alpha2: string): string | null {
  return flagByCode.get(alpha2.toLowerCase()) ?? null;
}

/**
 * Home port: a rough guess from the system time zone (no network lookup —
 * nothing leaves the machine). Only used as the ship's starting point.
 */
const TZ_HOME: Record<string, LonLat> = {
  "Europe/Bucharest": [26.1, 44.43],
  "Europe/London": [-0.13, 51.5],
  "Europe/Paris": [2.35, 48.86],
  "Europe/Berlin": [13.4, 52.52],
  "Europe/Madrid": [-3.7, 40.42],
  "Europe/Rome": [12.5, 41.9],
  "Europe/Amsterdam": [4.9, 52.37],
  "Europe/Warsaw": [21.0, 52.23],
  "Europe/Kyiv": [30.52, 50.45],
  "Europe/Kiev": [30.52, 50.45],
  "Europe/Moscow": [37.62, 55.75],
  "Europe/Istanbul": [28.98, 41.0],
  "Europe/Athens": [23.73, 37.98],
  "Europe/Chisinau": [28.86, 47.0],
  "Europe/Budapest": [19.04, 47.5],
  "Europe/Sofia": [23.32, 42.7],
  "Europe/Vienna": [16.37, 48.21],
  "Europe/Stockholm": [18.07, 59.33],
  "Europe/Lisbon": [-9.14, 38.72],
  "America/New_York": [-74.0, 40.71],
  "America/Chicago": [-87.63, 41.88],
  "America/Denver": [-104.99, 39.74],
  "America/Los_Angeles": [-118.24, 34.05],
  "America/Toronto": [-79.38, 43.65],
  "America/Sao_Paulo": [-46.63, -23.55],
  "America/Mexico_City": [-99.13, 19.43],
  "Asia/Tokyo": [139.69, 35.69],
  "Asia/Seoul": [126.98, 37.57],
  "Asia/Shanghai": [121.47, 31.23],
  "Asia/Kolkata": [72.88, 19.08],
  "Asia/Dubai": [55.27, 25.2],
  "Asia/Singapore": [103.82, 1.35],
  "Asia/Bangkok": [100.5, 13.75],
  "Australia/Sydney": [151.21, -33.87],
  "Africa/Cairo": [31.24, 30.04],
  "Africa/Johannesburg": [28.05, -26.2],
};
const TZ_REGION: Record<string, LonLat> = {
  Europe: [15, 50],
  America: [-90, 38],
  Asia: [100, 30],
  Africa: [20, 5],
  Australia: [135, -25],
  Pacific: [175, -40],
  Atlantic: [-25, 38],
  Indian: [70, -10],
};
export function homePort(): LonLat {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  return TZ_HOME[tz] ?? TZ_REGION[tz.split("/")[0]] ?? [26.1, 44.43];
}
