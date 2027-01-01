import { mapLabel } from '../world/names';
import type { MapData, PropsData, Road, WorldMeta } from '../world/data';
import type { LandMap } from './landmap';

const S = 2; // pixel per metro della mappa prerenderizzata
export const DRIVE = new Set(['trunk', 'trunk_link', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service']);

/** Distanza di un punto da una spezzata. */
export function distanceTo(p: [number, number][], x: number, z: number) {
  let best = Infinity;
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

/** Nome della via piu' vicina, con preferenza per quelle su cui ci si trova. */
export function streetAt(roads: Road[], x: number, z: number, max = 18): string {
  let name = '', best = max;
  for (const r of roads) {
    if (!r.n || r.u) continue;
    const d = distanceTo(r.p, x, z) - r.w / 2;
    if (d < best) { best = d; name = r.n; }
  }
  return name;
}

interface Bounds { x0: number; z0: number; w: number; h: number }

export class Minimap {
  /** Tutto il territorio, e la parte di citta' disegnata a mano. */
  readonly bounds: Bounds;
  private readonly city: Bounds;
  private readonly base = document.createElement('canvas');
  constructor(meta: WorldMeta, private readonly map: MapData, private readonly props: PropsData, private readonly prints: [number, number][][], private readonly out: LandMap) {
    this.bounds = out.area;
    const a = meta.area, o = meta.origin, b = this.city = { x0: a.eMin - o.e, z0: -(a.nMax - o.n), w: a.eMax - a.eMin, h: a.nMax - a.nMin };
    this.base.width = b.w * S; this.base.height = b.h * S;
    const g = this.base.getContext('2d')!;
    g.setTransform(S, 0, 0, S, -b.x0 * S, -b.z0 * S);
    this.land(g); this.names(g, 6, b, map.roads);
  }

  /** Disegno vettoriale della citta', in metri: la tela decide la scala. */
  private land(g: CanvasRenderingContext2D) {
    const { map, props, prints, city: b } = this;
    g.save(); g.beginPath(); g.rect(b.x0, b.z0, b.w, b.h); g.clip();
    const path = (p: [number, number][]) => { g.beginPath(); p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); };
    g.fillStyle = '#8fc3dc'; map.lake.forEach((p) => { path(p); g.fill(); });
    g.fillStyle = '#b9ad98'; map.decks.forEach((d) => { path(d.o); g.fill(); });
    g.lineCap = g.lineJoin = 'round';
    const roads = map.roads.filter((r) => !r.u);
    for (const pass of [0, 1]) for (const r of roads) {
      const drive = DRIVE.has(r.k);
      g.strokeStyle = pass ? (drive ? (r.k === 'primary' ? '#ffd98a' : '#ffffff') : r.k === 'pedestrian' ? '#f3e7d4' : '#f0eee6') : drive ? '#a9a698' : '#c9c5b6';
      g.lineWidth = r.w + (pass ? 0 : 1.4);
      path(r.p); g.stroke();
    }
    g.fillStyle = '#c3b3a2'; g.strokeStyle = '#9c8c7c'; g.lineWidth = 0.4;
    prints.forEach((p) => { path(p); g.closePath(); g.fill(); g.stroke(); });
    g.strokeStyle = '#55524c'; g.lineWidth = 1.2; props.rails.forEach((r) => { path(r); g.stroke(); });
    g.restore();
  }

  /** Nomi di vie e luoghi alti `t` metri: chi non trova posto aspetta che si ingrandisca. */
  private names(g: CanvasRenderingContext2D, t: number, v: Bounds, roads: Road[], places = false) {
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const taken: [number, number, number][] = [], within = (x: number, z: number) => x > v.x0 && x < v.x0 + v.w && z > v.z0 && z < v.z0 + v.h;
    /** Una scritta occupa una fila di dischi: due scritte non si toccano, nemmeno in diagonale. */
    const place = (x: number, z: number, a: number, w: number) => {
      const n = Math.max(1, Math.round(w / t / 0.9)), l = Array.from({ length: n }, (_, i) => { const s = n === 1 ? 0 : ((i / (n - 1)) - 0.5) * (w - t); return [x + Math.cos(a) * s, z + Math.sin(a) * s, t * 0.72] as [number, number, number]; });
      if (l.some(([x1, z1, r]) => taken.some(([x2, z2, q]) => Math.hypot(x1 - x2, z1 - z2) < r + q))) return false;
      taken.push(...l); return true;
    };
    // prima i paesi, dal piu' importante; ingrandendo lasciano il posto alle vie
    if (places) for (const [name, x, z, rank] of this.out.places) {
      const s = t * (rank === 3 ? 1.45 : rank === 2 ? 1.25 : 1); if (!within(x, z)) continue;
      g.font = `700 ${s}px Jost, 'Segoe UI', system-ui, sans-serif`; if (!place(x, z, 0, g.measureText(name).width * 1.05)) continue;
      g.lineWidth = s * 0.32; g.strokeStyle = '#ffffffe8'; g.strokeText(name, x, z); g.fillStyle = '#14202b'; g.fillText(name, x, z);
    }
    const put: [string, number, number][] = [], len = (r: Road) => r.p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - r.p[i - 1][0], q[1] - r.p[i - 1][1]) : 0), 0);
    g.font = `600 ${t}px Jost, 'Segoe UI', system-ui, sans-serif`;
    for (const [r, l] of roads.filter((r) => r.n && !r.u).map((r) => [r, len(r)] as const).sort((a, b) => b[1] - a[1])) {
      const w = g.measureText(r.n).width; if (l < w * 0.8) continue;
      let best = 0, k = 1;
      for (let i = 1; i < r.p.length; i++) { const d = Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]); if (d > best) { best = d; k = i; } }
      const [a, b] = [r.p[k - 1], r.p[k]], x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
      if (!within(x, z)) continue;
      if (put.some(([n, px, pz]) => n === r.n && Math.hypot(px - x, pz - z) < t * 27)) continue;
      let q = Math.atan2(b[1] - a[1], b[0] - a[0]); if (Math.cos(q) < 0) q += Math.PI;
      if (!place(x, z, q, w)) continue;
      put.push([r.n, x, z]);
      g.save(); g.translate(x, z); g.rotate(q); g.lineWidth = t * 0.27; g.strokeStyle = '#ffffffd8'; g.strokeText(r.n, 0, 0); g.fillStyle = '#2f2c28'; g.fillText(r.n, 0, 0); g.restore();
    }
    g.font = `700 ${t * 1.08}px Jost, 'Segoe UI', system-ui, sans-serif`; g.lineWidth = t * 0.32; g.strokeStyle = '#ffffffe0'; g.fillStyle = '#7a2b1c';
    const seen = new Set<string>();
    for (const [name, x, z] of this.props.labels) {
      const n = mapLabel(name); if (seen.has(n) || !within(x, z) || x > this.city.x0 + this.city.w || t > 40) continue;
      const s = n.length > 28 ? `${n.slice(0, 26)}…` : n; if (!place(x, z, 0, g.measureText(s).width)) continue;
      seen.add(n); g.strokeText(s, x, z); g.fillText(s, x, z);
    }
  }

  /** Foglio della mappa grande: `k` pixel per metro, `d` densita' dello schermo. */
  sheet(c: HTMLCanvasElement, x: number, z: number, k: number, d: number) {
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#cfd6c4'; g.fillRect(0, 0, c.width, c.height);
    g.setTransform(k, 0, 0, k, c.width / 2 - x * k, c.height / 2 - z * k);
    const w = c.width / k, h = c.height / k, v = { x0: x - w / 2, z0: z - h / 2, w, h };
    this.out.paint(g, v, k / d); if (k / d > 0.12) this.land(g); else this.out.paint(g, this.city, k / d, this.map.roads);
    this.names(g, (13 * d) / k, v, [...this.map.roads, ...this.out.within(v)], true);
  }

  /** Minimappa centrata su chi gioca, larga `metres`. `look`: direzione della telecamera, disegnata come un cono davanti alla freccia. */
  draw(c: HTMLCanvasElement, x: number, z: number, yaw: number, metres: number, cars: { x: number; z: number }[], look: number | null = null, bus: { x: number; z: number } | null = null) {
    const g = c.getContext('2d')!, w = c.width, h = c.height, k = w / metres, b = this.city;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#cfd6c4'; g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    g.setTransform(k, 0, 0, k, w / 2 - x * k, h / 2 - z * k);
    const v = { x0: x - metres / 2, z0: z - (metres * h) / w / 2, w: metres, h: (metres * h) / w };
    this.out.tiles(g, v, (t, r) => this.names(t, 6, r, this.out.within(r)));
    if (v.x0 < b.x0 + b.w && v.x0 + v.w > b.x0 && v.z0 < b.z0 + b.h && v.z0 + v.h > b.z0) g.drawImage(this.base, b.x0, b.z0, b.w, b.h);
    // i simboli seguono la tela, non lo schermo: restano della stessa grandezza a ogni zoom
    this.marks(g, w / 2 - x * k, h / 2 - z * k, k, w / 200, { x, z, yaw }, cars, look, bus);
  }

  /** Auto e freccia di chi gioca; `size`: pixel per unita' di simbolo. */
  marks(g: CanvasRenderingContext2D, ox: number, oz: number, k: number, size: number, me: { x: number; z: number; yaw: number }, cars: { x: number; z: number }[], look: number | null = null, bus: { x: number; z: number } | null = null) {
    const px = size / k;
    g.setTransform(k, 0, 0, k, ox, oz); g.lineJoin = 'round';
    g.fillStyle = '#1f6fb2'; g.strokeStyle = '#fff'; g.lineWidth = 1.2 * px;
    for (const a of cars) { g.beginPath(); g.arc(a.x, a.z, 3.2 * px, 0, 7); g.fill(); g.stroke(); }
    if (bus) { // l'autobus della linea 1
      const s = 5.4 * px; g.fillStyle = '#e8a81c'; g.beginPath(); g.roundRect(bus.x - s, bus.z - s, s * 2, s * 2, 1.8 * px); g.fill(); g.stroke();
      g.fillStyle = '#14202b'; g.font = `700 ${8.6 * px}px Jost, 'Segoe UI', sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('1', bus.x, bus.z + 0.5 * px);
    }
    g.translate(me.x, me.z);
    if (look !== null) { // dove guarda la telecamera, che in auto e' libera dalla direzione di marcia
      const f = g.createRadialGradient(0, 0, 0, 0, 0, 46 * px); f.addColorStop(0, '#07192a66'); f.addColorStop(1, '#07192a00');
      g.save(); g.rotate(-look); g.fillStyle = f; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 46 * px, -Math.PI / 2 - 0.62, -Math.PI / 2 + 0.62); g.closePath(); g.fill(); g.restore();
    }
    g.rotate(-me.yaw);
    g.beginPath(); g.moveTo(0, -9 * px); g.lineTo(6 * px, 7 * px); g.lineTo(0, 4 * px); g.lineTo(-6 * px, 7 * px); g.closePath();
    g.fillStyle = '#d3202a'; g.strokeStyle = '#fff'; g.lineWidth = 3 * px; g.stroke(); g.fill();
  }

  /** Vie attorno a un punto, di citta' e di fuori. */
  near(x: number, z: number): Road[] { const b = this.city, m = 40; return x > b.x0 - m && x < b.x0 + b.w + m && z > b.z0 - m && z < b.z0 + b.h + m ? [...this.map.roads, ...this.out.near(x, z)] : this.out.near(x, z); }
  street(x: number, z: number) { return streetAt(this.near(x, z), x, z) || this.out.place(x, z); }
}
