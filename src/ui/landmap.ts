import { dataUrl } from '../world/data';
import type { Road } from '../world/data';
import { DRIVE, distanceTo } from './minimap';

export interface Area { x0: number; z0: number; w: number; h: number }
/** Mappa fuori citta': coordinate in mezzi metri, una lista piatta per ogni figura. */
export interface LandData { /** parte percorribile */ area: [number, number, number, number]; /** riquadro dello sfondo ombreggiato, piu' largo */ sfondo: [number, number, number, number]; vie: [string, number, string, number, number, number[]][]; ferrovia: number[][]; laghi: number[][]; fiumi: number[][]; case: [number, number, number[][]][] }
export type Place = [name: string, x: number, z: number, rank: number];
interface Shape { p: number[]; x0: number; x1: number; z0: number; z1: number }

const CELL = 250, SHEET = 500, S = 1.5, KEEP = 14;
const MAJOR = new Set(['trunk', 'primary', 'secondary', 'tertiary']);
const shape = (p: number[]): Shape => { let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity]; for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i] / 2); x1 = Math.max(x1, p[i] / 2); z0 = Math.min(z0, p[i + 1] / 2); z1 = Math.max(z1, p[i + 1] / 2); } return { p, x0, x1, z0, z1 }; };
const meets = (s: Shape, a: Area, m = 10) => s.x1 > a.x0 - m && s.x0 < a.x0 + a.w + m && s.z1 > a.z0 - m && s.z0 < a.z0 + a.h + m;

/** Disegno e ricerca delle vie nel territorio attorno alla citta'. */
export class LandMap {
  readonly area: Area;
  private readonly back: [number, number, number, number];
  private readonly roads: { r: Road; s: Shape }[];
  private readonly cells = new Map<string, Road[]>();
  private readonly homes = new Map<string, number[][]>();
  private readonly lakes: Shape[]; private readonly rivers: Shape[]; private readonly rails: Shape[];
  private readonly sheets = new Map<string, HTMLCanvasElement>();

  constructor(d: LandData, readonly places: Place[], private readonly relief: CanvasImageSource | null) {
    const [x0, z0, w, h] = d.area; this.area = { x0, z0, w, h }; this.back = d.sfondo;
    this.lakes = d.laghi.map(shape); this.rivers = d.fiumi.map(shape); this.rails = d.ferrovia.map(shape);
    this.roads = d.vie.map(([k, width, n, u, , p]) => { const pts: [number, number][] = []; for (let i = 0; i < p.length; i += 2) pts.push([p[i] / 2, p[i + 1] / 2]); return { r: { w: width, k, n, u, o: '', p: pts } as Road, s: shape(p) }; });
    this.open = this.roads.filter((q, i) => !q.r.u && !d.vie[i][4]).map((q) => q.r);
    for (const { r } of this.roads) {
      const seen = new Set<string>();
      for (let i = 1; i < r.p.length; i++) { const [a, b] = [r.p[i - 1], r.p[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 60) || 1; for (let t = 0; t <= n; t++) seen.add(this.key(a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n)); }
      for (const k of seen) { let l = this.cells.get(k); if (!l) this.cells.set(k, l = []); l.push(r); }
    }
    for (const [ix, iz, rings] of d.case) this.homes.set(`${ix}:${-iz - 1}`, rings);
  }

  static async open(places: Place[]) {
    const [d, relief] = await Promise.all([
      fetch(dataUrl('regione/mappa.json')).then((r) => r.json() as Promise<LandData>),
      fetch(dataUrl('regione/mappa.webp')).then((r) => r.blob()).then((b) => createImageBitmap(b)),
    ]);
    return new LandMap(d, places, relief);
  }

  /** Vie all'aperto, senza ponti ne' gallerie: dove si puo' camminare. */
  readonly open: Road[];
  /** Centri degli edifici, x e z di seguito. */
  centres() { const out: number[] = []; for (const l of this.homes.values()) for (const p of l) { let x = 0, z = 0; for (let i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; } out.push(x / p.length, z / p.length); } return Float32Array.from(out); }
  /** Edifici in circa 750 m di lato: quanto e' abitato il luogo. */
  lived(x: number, z: number) { let n = 0; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) n += this.homes.get(this.key(x + i * CELL, z + j * CELL))?.length ?? 0; return n; }

  private key(x: number, z: number) { return `${Math.floor(x / CELL)}:${Math.floor(z / CELL)}`; }
  /** Vie che passano entro 250 m circa. */
  near(x: number, z: number): Road[] {
    const out = new Set<Road>(); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const r of this.cells.get(this.key(x + (i * CELL) / 2, z + (j * CELL) / 2)) ?? []) out.add(r);
    return [...out];
  }
  within(a: Area): Road[] { return this.roads.filter((r) => r.r.n && meets(r.s, a)).map((r) => r.r); }
  /** Paese in cui ci si trova, per quando non c'e' una via con un nome. */
  place(x: number, z: number, max = 900) { let name = '', best = max; for (const [n, px, pz] of this.places) { const d = Math.hypot(px - x, pz - z); if (d < best) { best = d; name = n; } } return name; }
  /** Distanza dalla riva del lago piu' vicina, fino a `max`. */
  shore(x: number, z: number, max = 400) { let best = max; for (const l of this.lakes) if (meets(l, { x0: x, z0: z, w: 0, h: 0 }, best)) { const p: [number, number][] = []; for (let i = 0; i < l.p.length; i += 2) p.push([l.p[i] / 2, l.p[i + 1] / 2]); best = Math.min(best, distanceTo(p, x, z)); } return best; }
  homesAt(x: number, z: number): [number, number][][] { return (this.homes.get(this.key(x, z)) ?? []).map((p) => { const o: [number, number][] = []; for (let i = 0; i < p.length; i += 2) o.push([p[i] / 2, p[i + 1] / 2]); return o; }); }

  /** Disegna una porzione in metri; `k` e' la scala in pixel per metro e decide quanti particolari servono. */
  paint(g: CanvasRenderingContext2D, a: Area, k: number, only?: Road[]) {
    const path = (p: number[]) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) if (i) g.lineTo(p[i] / 2, p[i + 1] / 2); else g.moveTo(p[0] / 2, p[1] / 2); };
    const line = (p: [number, number][]) => { g.beginPath(); p.forEach(([x, z], i) => (i ? g.lineTo(x, z) : g.moveTo(x, z))); };
    if (!only) {
      if (this.relief) { g.imageSmoothingEnabled = true; g.drawImage(this.relief, ...this.back); }
      g.fillStyle = '#a5d0e2'; for (const s of this.rivers) if (meets(s, a)) { path(s.p); g.fill(); }
      g.fillStyle = '#8fc3dc'; for (const s of this.lakes) if (meets(s, a)) { path(s.p); g.fill(); }
      if (k > 0.3) { g.fillStyle = '#c3b3a2'; g.strokeStyle = '#9c8c7c'; g.lineWidth = 0.4; for (let x = Math.floor(a.x0 / CELL); x <= Math.floor((a.x0 + a.w) / CELL); x++) for (let z = Math.floor(a.z0 / CELL); z <= Math.floor((a.z0 + a.h) / CELL); z++) for (const p of this.homes.get(`${x}:${z}`) ?? []) { path(p); g.closePath(); g.fill(); if (k > 0.8) g.stroke(); } }
    }
    g.lineCap = g.lineJoin = 'round';
    const list = only ?? this.roads.filter((r) => meets(r.s, a)).map((r) => r.r), show = list.filter((r) => !r.u && (k > 0.45 || MAJOR.has(r.k) || (k > 0.12 && DRIVE.has(r.k) && r.k !== 'service') || (k > 0.25 && r.k === 'service')));
    // da lontano le strade principali restano leggibili: uno spessore minimo in pixel
    for (const pass of [0, 1]) for (const r of show) {
      const drive = DRIVE.has(r.k), wide = Math.max(r.w, (MAJOR.has(r.k) ? 2.4 : 1) / k);
      g.strokeStyle = pass ? (drive ? (r.k === 'primary' || r.k === 'trunk' ? '#ffd98a' : r.k === 'secondary' || (r.k === 'tertiary' && k < 0.3) ? '#ffeec2' : '#ffffff') : '#f0eee6') : drive ? '#a9a698' : '#c9c5b6';
      g.lineWidth = wide + (pass ? 0 : Math.max(1.4, Math.min(3, 1 / k) * 1.2)); line(r.p); g.stroke();
    }
    if (!only) { g.strokeStyle = '#55524c'; g.lineWidth = Math.max(1.2, 1 / k); for (const s of this.rails) if (meets(s, a)) { path(s.p); g.stroke(); } }
  }

  /** Per la minimappa: fogli da 500 m gia' disegnati, al massimo uno nuovo per fotogramma. */
  tiles(g: CanvasRenderingContext2D, a: Area, names: (g: CanvasRenderingContext2D, a: Area) => void) {
    let made = false;
    for (let i = Math.floor(a.x0 / SHEET); i <= Math.floor((a.x0 + a.w) / SHEET); i++) for (let j = Math.floor(a.z0 / SHEET); j <= Math.floor((a.z0 + a.h) / SHEET); j++) {
      const key = `${i}:${j}`, r = { x0: i * SHEET, z0: j * SHEET, w: SHEET, h: SHEET };
      let c = this.sheets.get(key);
      if (!c && !made) {
        made = true; c = this.sheets.size >= KEEP ? this.sheets.get([...this.sheets.keys()][0])! : document.createElement('canvas');
        if (this.sheets.size >= KEEP) this.sheets.delete([...this.sheets.keys()][0]);
        c.width = c.height = SHEET * S; const t = c.getContext('2d')!; t.setTransform(S, 0, 0, S, -r.x0 * S, -r.z0 * S); this.paint(t, r, S); names(t, r);
      }
      if (!c) continue;
      this.sheets.delete(key); this.sheets.set(key, c); // l'ultimo usato in fondo
      g.drawImage(c, r.x0, r.z0, r.w, r.h);
    }
  }
}
