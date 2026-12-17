// The world chart: an antique sea chart drawn with d3-geo, port markers,
// zoom/pan, the galleon's voyage and the planted flag.

import { geoGraticule10, geoNaturalEarth1, geoPath, type GeoProjection } from "d3-geo";
import { select, type Selection } from "d3-selection";
import { zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from "d3-zoom";
import "d3-transition";
import { COMPASS, DEFS, SHIP, flagMarkup } from "./art";
import { shapes, type LonLat } from "./geo";

export interface Port {
  key: string; // country code, or "riseup:<city>"
  countryCode: string;
  label: string;
  at: LonLat;
  count: number;
  kind: "vpngate" | "riseup" | "mixed";
}

const NS = "http://www.w3.org/2000/svg";
const FLAG_SCALE = 1.6;

export class WorldChart {
  private svg: Selection<SVGSVGElement, unknown, null, undefined>;
  private world!: Selection<SVGGElement, unknown, null, undefined>;
  private markersG!: Selection<SVGGElement, unknown, null, undefined>;
  private voyageG!: Selection<SVGGElement, unknown, null, undefined>;
  private flagsG!: Selection<SVGGElement, unknown, null, undefined>;
  private projection!: GeoProjection;
  private zoomer!: ZoomBehavior<SVGSVGElement, unknown>;
  private k = 1;
  private ready = false;
  /** centre of the visible map area (between the cards) */
  private view: [number, number] = [0, 0];
  private t: ZoomTransform = zoomIdentity;
  private w = 0;
  private h = 0;

  private ports: Port[] = [];
  private selected: string | null = null;
  onPortClick: (p: Port) => void = () => {};

  // voyage state
  private from: LonLat | null = null;
  private to: LonLat | null = null;
  private progress = 0;
  private target = 0;
  private turningBack = false;
  private routeEl: SVGPathElement | null = null;
  private wakeEl: SVGPathElement | null = null;
  private shipEl: SVGGElement | null = null;
  private routeLen = 0;
  private facingLeft = false;
  private arrived: (() => void) | null = null;
  private planted: { at: LonLat; flag: string | null; label: string } | null = null;
  private home: LonLat;

  constructor(el: SVGSVGElement, home: LonLat) {
    this.svg = select(el);
    this.home = home;
    this.build();
    this.layout();
    new ResizeObserver(() => this.layout()).observe(el);
    requestAnimationFrame(this.tick);
  }

  // ----- drawing --------------------------------------------------------------

  private build(): void {
    const svg = this.svg;
    svg.html(DEFS);
    svg.append("rect").attr("class", "sea").attr("width", "100%").attr("height", "100%").attr("fill", "url(#g-sea)");
    this.world = svg.append("g").attr("class", "world");
    svg.append("rect").attr("class", "grain").attr("width", "100%").attr("height", "100%")
      .attr("filter", "url(#f-paper)").attr("pointer-events", "none");
    svg.append("rect").attr("class", "vignette").attr("width", "100%").attr("height", "100%")
      .attr("fill", "url(#g-vignette)").attr("pointer-events", "none");
    svg.append("g").attr("class", "compass-wrap").html(COMPASS);
    svg.append("rect").attr("class", "frame").attr("pointer-events", "none");
    svg.append("rect").attr("class", "frame-inner").attr("pointer-events", "none");

    this.zoomer = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 9])
      .on("zoom", (e: { transform: ZoomTransform }) => this.applyZoom(e.transform));
    svg.call(this.zoomer).on("dblclick.zoom", null);
  }

  private layout(): void {
    const el = this.svg.node()!;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (!w || !h || (w === this.w && h === this.h)) return;
    this.w = w;
    this.h = h;
    this.ready = true;

    // keep the world clear of the cards: ports panel on the left (desktop) or
    // the status card above / ports sheet below (phone)
    const mobile = w < 760;
    const left = mobile ? 8 : w > 900 ? 372 : 24;
    const right = mobile ? 8 : 24;
    const top = mobile ? 178 : 70;
    const bottom = mobile ? Math.round(h * 0.36) + 80 : 84;
    this.view = [(left + w - right) / 2, (top + h - bottom) / 2];
    this.projection = geoNaturalEarth1().fitExtent(
      [[left, top], [w - right, h - bottom]],
      { type: "Sphere" },
    );
    const path = geoPath(this.projection);
    this.world.selectAll("*").remove();

    const ocean = this.world.append("g").attr("class", "ocean");
    ocean.append("path").attr("class", "sphere").attr("d", path({ type: "Sphere" })!);
    ocean.append("path").attr("class", "graticule").attr("d", path(geoGraticule10())!);
    // rhumb lines from two wind roses, like an old portolan chart
    const rhumbs = ocean.append("g").attr("class", "rhumbs");
    for (const c of [[-30, 25], [80, 10]] as LonLat[]) {
      const p = this.projection(c)!;
      for (let a = 0; a < 360; a += 22.5) {
        const r = Math.max(w, h);
        rhumbs.append("line").attr("x1", p[0]).attr("y1", p[1])
          .attr("x2", p[0] + Math.cos((a * Math.PI) / 180) * r)
          .attr("y2", p[1] + Math.sin((a * Math.PI) / 180) * r);
      }
    }

    const land = this.world.append("g").attr("class", "land").attr("filter", "url(#f-ink)");
    land.selectAll("path")
      .data(shapes)
      .join("path")
      .attr("class", "country")
      .attr("data-cc", (d) => d.alpha2 ?? "")
      .attr("d", (d) => path(d.feature) ?? "");

    this.voyageG = this.world.append("g").attr("class", "voyage");
    this.markersG = this.world.append("g").attr("class", "markers");
    this.flagsG = this.world.append("g").attr("class", "flags");

    // frame + compass
    this.svg.select(".frame").attr("x", 6).attr("y", 6).attr("width", w - 12).attr("height", h - 12);
    this.svg.select(".frame-inner").attr("x", 12).attr("y", 12).attr("width", w - 24).attr("height", h - 24);
    this.svg.select(".compass-wrap").attr("transform", `translate(${w - 90},${h - 120})`);

    this.zoomer.extent([[0, 0], [w, h]]).translateExtent([[0, 0], [w, h]]);
    this.renderPorts();
    this.renderFlag(false);
    if (this.from && this.to) this.buildRoute(this.from, this.to, false);
    this.svg.call(this.zoomer.transform, zoomIdentity);
  }

  private applyZoom(t: ZoomTransform): void {
    this.k = t.k;
    this.t = t;
    this.world.attr("transform", t.toString());
    this.world.select(".land").attr("stroke-width", 0.6 / t.k);
    this.world.selectAll<SVGGElement, Port>(".port").attr("transform", (d) => this.placeAt(d.at));
    this.world.selectAll<SVGGElement, unknown>(".flag-pin").attr("transform", function () {
      return (this as SVGGElement).dataset.pos + ` scale(${FLAG_SCALE / t.k})`;
    });
    if (this.routeEl) {
      this.routeEl.style.strokeWidth = String(1.6 / t.k);
      this.wakeEl!.style.strokeWidth = String(2.2 / t.k);
      this.routeEl.style.strokeDasharray = `${3 / t.k} ${5 / t.k}`;
    }
    this.placeShip();
  }

  private px(p: LonLat): [number, number] {
    return (this.projection(p) as [number, number]) ?? [0, 0];
  }

  private placeAt(at: LonLat): string {
    const [x, y] = this.px(at);
    return `translate(${x},${y}) scale(${1 / this.k})`;
  }

  // ----- ports ----------------------------------------------------------------

  setPorts(ports: Port[]): void {
    this.ports = ports;
    this.renderPorts();
  }

  select(key: string | null): void {
    this.selected = key;
    this.markersG?.selectAll<SVGGElement, Port>(".port").classed("selected", (d) => d.key === key);
    const cc = this.ports.find((p) => p.key === key)?.countryCode ?? null;
    this.world?.selectAll<SVGPathElement, { alpha2: string | null }>(".country")
      .classed("chosen", (d) => !!cc && d.alpha2 === cc);
  }

  private renderPorts(): void {
    if (!this.markersG || !this.projection) return;
    const lit = new Set(this.ports.map((p) => p.countryCode));
    this.world.selectAll<SVGPathElement, { alpha2: string | null }>(".country")
      .classed("has-ports", (d) => !!d.alpha2 && lit.has(d.alpha2));

    const sorted = [...this.ports].sort((a, b) => b.count - a.count);
    const g = this.markersG
      .selectAll<SVGGElement, Port>(".port")
      .data(sorted, (d) => d.key)
      .join((enter) => {
        const e = enter.append("g").attr("class", (d) => `port port-${d.kind}`);
        e.append("circle").attr("class", "ring");
        e.append("circle").attr("class", "dot");
        e.append("text").attr("class", "count").attr("text-anchor", "middle").attr("dy", "0.35em");
        e.append("title");
        return e;
      });
    g.attr("transform", (d) => this.placeAt(d.at))
      .classed("selected", (d) => d.key === this.selected)
      .on("click", (ev: MouseEvent, d) => {
        ev.stopPropagation();
        this.onPortClick(d);
      });
    const r = (d: Port) => (d.kind === "riseup" ? 7 : Math.min(16, 7 + Math.log2(d.count + 1) * 1.6));
    g.select(".ring").attr("r", (d) => r(d) + 3.5);
    g.select(".dot").attr("r", r);
    g.select(".count").text((d) => (d.kind === "riseup" ? "R" : String(d.count)));
    g.select("title").text((d) => `${d.label} — ${d.count} server${d.count === 1 ? "" : "s"}`);
  }

  focus(at: LonLat, scale = 3): void {
    const [x, y] = this.px(at);
    const t = zoomIdentity.translate(this.view[0], this.view[1]).scale(scale).translate(-x, -y);
    this.svg.transition().duration(900).call(this.zoomer.transform, t);
  }

  private frame(a: LonLat, b: LonLat): void {
    const [x1, y1] = this.px(a);
    const [x2, y2] = this.px(b);
    const pad = 160;
    const dx = Math.abs(x2 - x1) + pad;
    const dy = Math.abs(y2 - y1) + pad;
    const k = Math.max(1, Math.min(5, 0.9 / Math.max(dx / this.w, dy / this.h)));
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const t = zoomIdentity.translate(this.view[0], this.view[1]).scale(k).translate(-cx, -cy);
    this.svg.transition().duration(1100).call(this.zoomer.transform, t);
  }

  resetView(): void {
    this.svg.transition().duration(800).call(this.zoomer.transform, zoomIdentity);
  }

  // ----- voyage ---------------------------------------------------------------

  /** Start sailing to `to`. Continues from wherever the ship is now. */
  setSail(to: LonLat): void {
    let from: LonLat =
      this.shipEl && this.routeEl && this.ready ? this.currentLonLat() ?? this.home : this.planted?.at ?? this.home;
    this.removeFlag();
    if (this.ready) {
      // a port next door still deserves a voyage: set out from ~12° away
      const [ax, ay] = this.px(from);
      const [bx, by] = this.px(to);
      if (Math.hypot(bx - ax, by - ay) < 70) from = [to[0] - 11, to[1] - 5];
    }
    this.from = from;
    this.to = to;
    this.progress = 0;
    this.target = 0.04;
    this.turningBack = false;
    this.arrived = null;
    if (!this.ready) return; // drawn by layout() once the chart has a size
    this.buildRoute(from, to, true);
    this.frame(from, to);
  }

  /** Move the ship toward `fraction` of the route (0…1). */
  advance(fraction: number): void {
    this.target = Math.max(this.target, Math.min(0.97, fraction));
  }

  /** Reach port, then plant the flag. */
  arrive(flag: string | null, label: string): void {
    if (!this.to) return;
    const at = this.to;
    this.target = 1;
    this.arrived = () => {
      this.planted = { at, flag, label };
      this.renderFlag(true);
    };
  }

  /** Voyage failed: sail back toward the start and fade out. */
  turnBack(): void {
    this.turningBack = true;
    this.target = 0;
    this.arrived = null;
  }

  /** Disconnected: strike the flag, ship goes home. */
  strike(): void {
    this.removeFlag();
    this.planted = null;
    this.clearVoyage();
  }

  private clearVoyage(): void {
    this.voyageG?.selectAll("*").remove();
    this.routeEl = this.wakeEl = null;
    this.shipEl = null;
    this.from = this.to = null;
  }

  private currentLonLat(): LonLat | null {
    if (!this.routeEl || !this.projection.invert) return null;
    const pt = this.routeEl.getPointAtLength(this.routeLen * this.progress);
    return (this.projection.invert([pt.x, pt.y]) as LonLat) ?? null;
  }

  private buildRoute(from: LonLat, to: LonLat, fresh: boolean): void {
    const [x1, y1] = this.px(from);
    const [x2, y2] = this.px(to);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy) || 1;
    // gentle arc, bowed toward the equator side like a sailing route
    const bow = Math.min(120, dist * 0.22) * (y1 + y2 < this.h ? 1 : -1);
    const cx = (x1 + x2) / 2 - (dy / dist) * bow * Math.sign(dx || 1);
    const cy = (y1 + y2) / 2 + (Math.abs(dx) / dist) * bow;
    const d = `M${x1},${y1} Q${cx},${cy} ${x2},${y2}`;

    this.voyageG.selectAll("*").remove();
    const route = document.createElementNS(NS, "path");
    route.setAttribute("class", "route");
    route.setAttribute("d", d);
    const wake = document.createElementNS(NS, "path");
    wake.setAttribute("class", "wake");
    wake.setAttribute("d", d);
    const ship = document.createElementNS(NS, "g");
    ship.setAttribute("class", "ship");
    const inner = document.createElementNS(NS, "g");
    inner.setAttribute("class", "ship-inner");
    inner.innerHTML = SHIP;
    ship.appendChild(inner);
    this.voyageG.node()!.append(route, wake, ship);
    this.routeEl = route;
    this.wakeEl = wake;
    this.shipEl = ship;
    this.routeLen = route.getTotalLength();
    if (fresh) ship.classList.add("launch");
    this.applyZoom(this.t);
  }

  private placeShip(): void {
    if (!this.shipEl || !this.routeEl) return;
    // moor a little offshore so the planted flag stays in view
    const L = Math.max(1, this.routeLen - Math.min(this.routeLen * 0.35, 46 / this.k));
    const p = Math.max(0, Math.min(1, this.progress));
    const pt = this.routeEl.getPointAtLength(L * p);
    const ahead = this.routeEl.getPointAtLength(Math.min(L, L * p + 2));
    const behind = this.routeEl.getPointAtLength(Math.max(0, L * p - 2));
    const dirX = this.turningBack ? behind.x - pt.x : ahead.x - pt.x;
    if (Math.abs(dirX) > 0.05) this.facingLeft = dirX < 0;
    const s = 0.56 / this.k;
    const flip = this.facingLeft ? -1 : 1;
    this.shipEl.setAttribute("transform", `translate(${pt.x},${pt.y}) scale(${s * flip},${s})`);
    this.wakeEl!.style.strokeDasharray = `${L * p} ${L + 10}`;
  }

  private lastTick = 0;
  private tick = (now: number): void => {
    // time-based, so throttled frames (hidden window) don't stall the voyage
    const dt = this.lastTick ? Math.min(0.25, (now - this.lastTick) / 1000) : 0;
    this.lastTick = now;
    if (this.shipEl && dt > 0) {
      const before = this.progress;
      const gap = this.target - this.progress;
      if (this.turningBack) {
        this.progress = Math.max(0, this.progress - 0.55 * dt);
        if (this.progress <= 0.001) {
          this.shipEl.classList.add("sunk");
          setTimeout(() => this.turningBack && this.clearVoyage(), 900);
        }
      } else if (gap > 0.0005) {
        // ease toward the stage target; at least 4 %/s so it never crawls
        this.progress += Math.min(gap, Math.max(0.04 * dt, gap * (1 - Math.exp(-1.8 * dt))));
      } else if (this.target < 1) {
        // creep while waiting for the next stage, never more than 2.5 % past it
        this.progress = Math.min(this.target + 0.025, this.progress + 0.006 * dt);
      }
      if (this.progress !== before) this.placeShip();
      if (this.arrived && this.progress >= 0.999) {
        const done = this.arrived;
        this.arrived = null;
        this.progress = 1;
        this.placeShip();
        this.shipEl.classList.add("moored");
        done();
      }
    }
    requestAnimationFrame(this.tick);
  };

  // ----- flag -----------------------------------------------------------------

  private removeFlag(): void {
    this.flagsG?.selectAll(".flag-pin.current").remove();
  }

  private renderFlag(animate: boolean): void {
    if (!this.flagsG || !this.planted) return;
    this.removeFlag();
    const [x, y] = this.px(this.planted.at);
    const g = this.flagsG.append("g")
      .attr("class", "flag-pin current" + (animate ? " animate" : ""))
      .attr("data-pos", `translate(${x},${y})`)
      .attr("transform", `translate(${x},${y}) scale(${FLAG_SCALE / this.k})`);
    g.html(flagMarkup(this.planted.flag, this.planted.label));
  }
}
