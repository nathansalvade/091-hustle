import { mapLabel } from '../world/names';
import type { MapData, PropsData, Road, WorldMeta } from '../world/data';

const S = 2; // pixel per metro della mappa prerenderizzata
const DRIVE = new Set(['trunk', 'trunk_link', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'service']);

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

export class Minimap {
  private readonly base = document.createElement('canvas');
  private readonly x0: number;
  private readonly z0: number;
  constructor(meta: WorldMeta, private readonly map: MapData, props: PropsData, prints: [number, number][][]) {
    const a = meta.area, o = meta.origin;
    this.x0 = a.eMin - o.e; this.z0 = -(a.nMax - o.n);
    this.base.width = (a.eMax - a.eMin) * S; this.base.height = (a.nMax - a.nMin) * S;
    const g = this.base.getContext('2d')!;
    g.fillStyle = '#dfe3d2'; g.fillRect(0, 0, this.base.width, this.base.height);
    g.setTransform(S, 0, 0, S, -this.x0 * S, -this.z0 * S);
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
    this.names(g, roads);
    g.textAlign = 'center'; g.font = 'bold 7px system-ui, sans-serif'; g.lineWidth = 2; g.strokeStyle = '#ffffffdd'; g.fillStyle = '#7a2b1c';
    const seen: string[] = [];
    for (const [name, x, z] of props.labels) { const n = mapLabel(name); if (seen.includes(n)) continue; seen.push(n); const t = n.length > 28 ? `${n.slice(0, 26)}…` : n; g.strokeText(t, x, z); g.fillText(t, x, z); }
  }

  private names(g: CanvasRenderingContext2D, roads: Road[]) {
    g.font = '600 6px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    const put: [string, number, number][] = [];
    const len = (r: Road) => r.p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - r.p[i - 1][0], q[1] - r.p[i - 1][1]) : 0), 0);
    for (const r of [...roads].sort((a, b) => len(b) - len(a))) {
      if (!r.n || len(r) < g.measureText(r.n).width * 0.8) continue;
      let best = 0, k = 1;
      for (let i = 1; i < r.p.length; i++) { const l = Math.hypot(r.p[i][0] - r.p[i - 1][0], r.p[i][1] - r.p[i - 1][1]); if (l > best) { best = l; k = i; } }
      const [a, b] = [r.p[k - 1], r.p[k]], x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2;
      if (put.some(([n, px, pz]) => Math.hypot(px - x, pz - z) < (n === r.n ? 160 : 16))) continue;
      put.push([r.n, x, z]);
      let t = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (Math.cos(t) < 0) t += Math.PI;
      g.save(); g.translate(x, z); g.rotate(t); g.lineWidth = 1.6; g.strokeStyle = '#ffffffcc'; g.strokeText(r.n, 0, 0); g.fillStyle = '#2f2c28'; g.fillText(r.n, 0, 0); g.restore();
    }
  }

  /** `look`: direzione della telecamera, disegnata come un cono davanti alla freccia. */
  draw(c: HTMLCanvasElement, x: number, z: number, yaw: number, metres: number, cars: { x: number; z: number }[], fit = false, look: number | null = null) {
    const g = c.getContext('2d')!, w = c.width, h = c.height;
    const k = fit ? Math.min(w / this.base.width, h / this.base.height) * S : w / metres;
    const cx = fit ? this.x0 + this.base.width / S / 2 : x, cz = fit ? this.z0 + this.base.height / S / 2 : z;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#cfd6c4'; g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    g.setTransform(k, 0, 0, k, w / 2 - cx * k, h / 2 - cz * k);
    g.drawImage(this.base, this.x0, this.z0, this.base.width / S, this.base.height / S);
    // sulla minimappa i simboli seguono la tela, non lo schermo: restano della stessa grandezza a ogni zoom
    const px = (fit ? devicePixelRatio * 1.5 : w / 200) / k;
    g.fillStyle = '#1f6fb2'; g.strokeStyle = '#fff'; g.lineWidth = 1.2 * px;
    for (const a of cars) { g.beginPath(); g.arc(a.x, a.z, 3.2 * px, 0, 7); g.fill(); g.stroke(); }
    g.translate(x, z);
    if (look !== null) { // dove guarda la telecamera, che in auto e' libera dalla direzione di marcia
      const f = g.createRadialGradient(0, 0, 0, 0, 0, 46 * px); f.addColorStop(0, '#07192a66'); f.addColorStop(1, '#07192a00');
      g.save(); g.rotate(-look); g.fillStyle = f; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 46 * px, -Math.PI / 2 - 0.62, -Math.PI / 2 + 0.62); g.closePath(); g.fill(); g.restore();
    }
    g.rotate(-yaw);
    g.beginPath(); g.moveTo(0, -9 * px); g.lineTo(6 * px, 7 * px); g.lineTo(0, 4 * px); g.lineTo(-6 * px, 7 * px); g.closePath();
    g.fillStyle = '#d3202a'; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.lineWidth = 3 * px; g.stroke(); g.fill();
  }

  get roads() { return this.map.roads; }
}
