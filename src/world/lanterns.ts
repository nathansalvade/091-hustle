import type { Road } from './data';

type P = readonly [number, number];
/** Apertura di una facciata: centro, misure e normale. */
export interface Opening { x: number; y: number; z: number; w: number; h: number; nx: number; nz: number }
type Placed = [number, number, number, number];

const LIT = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'pedestrian']), WALK = new Set(['living_street', 'pedestrian']);
/** Passo fra due luci e distanza da un lampione mappato, in metri. */
const STEP = 23, APART = 19, CELL = 10;

/** Caselle per trovare in fretta cio' che sta vicino. */
class Grid<T> {
  private readonly cells = new Map<string, T[]>();
  private key(x: number, z: number) { return `${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`; }
  put(x: number, z: number, v: T) { const k = this.key(x, z), l = this.cells.get(k); if (l) l.push(v); else this.cells.set(k, [v]); }
  near(x: number, z: number, r: number) { const n = Math.ceil(r / CELL), out: T[] = []; for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) out.push(...this.cells.get(this.key(x + i * CELL, z + j * CELL)) ?? []); return out; }
}

/**
 * Illuminazione dove OpenStreetMap non ne segna: lanterne a muro sulle facciate vere e, dove una facciata non c'e', pali sul bordo.
 * Posizioni approssimate: colmano vie che di notte sarebbero buie, senza spostare i lampioni mappati.
 */
export function lanterns(o: { roads: readonly Road[]; lamps: readonly P[]; prints: readonly (readonly P[])[]; openings: readonly Opening[]; /** vetrine: posizione e verso */ shops: readonly { x: number; z: number; face?: P }[]; floor: (x: number, z: number) => number; /** vero dove un palo non puo' stare */ busy: (x: number, z: number) => boolean }) {
  const walls = new Grid<readonly [P, P]>(), holes = new Grid<Opening>(), lights = new Grid<P>(), wall: Placed[] = [], pole: Placed[] = [];
  for (const p of o.prints) p.forEach((a, i) => { const b = p[(i + 1) % p.length], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL) || 1; for (let k = 0; k <= n; k++) walls.put(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, [a, b]); });
  for (const h of o.openings) holes.put(h.x, h.z, h);
  for (const l of o.lamps) lights.put(l[0], l[1], l);
  const dark = (x: number, z: number, r = APART) => lights.near(x, z, r).every(([a, b]) => Math.hypot(a - x, b - z) > r);
  /** Primo muro incontrato da un punto in una direzione: posizione e normale verso chi guarda. */
  const face = (x: number, z: number, dx: number, dz: number, reach: number) => {
    let best = reach, n: P | null = null, ends: P = [0, 0];
    for (const [[ax, az], [bx, bz]] of walls.near(x + dx * reach / 2, z + dz * reach / 2, reach / 2 + CELL)) {
      const ex = bx - ax, ez = bz - az, det = dx * ez - dz * ex; if (Math.abs(det) < 1e-6) continue;
      const t = ((ax - x) * ez - (az - z) * ex) / det, s = ((ax - x) * dz - (az - z) * dx) / det;
      if (t < 0.5 || t > best || s < 0 || s > 1) continue;
      const l = Math.hypot(ex, ez), k = Math.sign(dx * ez - dz * ex); best = t; n = [-ez / l * k, ex / l * k]; ends = k > 0 ? [-s * l, (1 - s) * l] : [-(1 - s) * l, s * l];
    }
    return n && { x: x + dx * best, z: z + dz * best, n, ends };
  };
  /** Posto libero sulla facciata, fra le finestre: il muro deve salire almeno fin li'. */
  const hang = (f: { x: number; z: number; n: P; /** quanto muro c'e' ai due lati */ ends: P }): boolean => {
    const [nx, nz] = f.n, tx = nz, tz = -nx, ground = o.floor(f.x + nx * 1.2, f.z + nz * 1.2);
    const on = holes.near(f.x, f.z, 14).filter((h) => h.nx * nx + h.nz * nz > 0.96 && Math.abs((h.x - f.x) * nx + (h.z - f.z) * nz) < 0.5);
    for (const up of [5.2, 4.7, 5.7, 6.2]) for (const slide of [0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8, 2.6, -2.6, 3.4, -3.4]) {
      const x = f.x + tx * slide, z = f.z + tz * slide, y = ground + up, side = (h: Opening) => Math.abs((h.x - x) * tx + (h.z - z) * tz);
      if (slide < f.ends[0] + 0.5 || slide > f.ends[1] - 0.5 || !on.some((h) => h.y > y - 0.4 && side(h) < 8) || on.some((h) => side(h) < h.w + 0.35 && Math.abs(h.y - y) < h.h / 2 + 0.6) || !dark(x, z, 14)) continue;
      wall.push([x, y, z, Math.atan2(nx, nz)]); lights.put(x, z, [x, z]); return true;
    }
    return false;
  };
  const carriage = new Grid<readonly [P, P, number]>();
  for (const r of o.roads) if (!r.u && !WALK.has(r.k) && !['footway', 'steps', 'path', 'cycleway', 'track'].includes(r.k)) for (let i = 1; i < r.p.length; i++) { const [a, b] = [r.p[i - 1], r.p[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL) || 1; for (let k = 0; k <= n; k++) carriage.put(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, [a, b, r.w]); }
  const onRoad = (x: number, z: number) => carriage.near(x, z, CELL).some(([a, b, w]) => { const u = b[0] - a[0], v = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * u + (z - a[1]) * v) / (u * u + v * v || 1))); return Math.hypot(x - a[0] - u * t, z - a[1] - v * t) < w / 2 + 0.35; });
  let flip = 1;
  for (const walk of [true, false]) for (const r of o.roads) {
    if (r.u || !LIT.has(r.k) || WALK.has(r.k) !== walk) continue;
    let run = STEP / 2;
    for (let i = 1; i < r.p.length; i++) {
      const [ax, az] = r.p[i - 1], [bx, bz] = r.p[i], l = Math.hypot(bx - ax, bz - az); if (l < 0.1) continue;
      const ex = (bx - ax) / l, ez = (bz - az) / l;
      for (; run < l; run += STEP) {
        const x = ax + ex * run, z = az + ez * run, reach = walk ? 24 : r.w / 2 + 8; flip = -flip;
        // sulle piazze le lanterne stanno su tutti e due i lati, lungo le strade si alternano
        let done = false;
        for (const s of [flip, -flip]) { if (done && !walk) break; const f = face(x, z, -ez * s, ex * s, reach); if (f && dark(f.x, f.z, 15) && hang(f)) done = true; }
        if (done || walk || !dark(x, z, 25)) continue;
        for (const s of [flip, -flip]) {
          const d = r.w / 2 + 0.55, px = x - ez * s * d, pz = z + ex * s * d; if (onRoad(px, pz) || o.busy(px, pz)) continue;
          pole.push([px, o.floor(px, pz), pz, Math.atan2(ez * s, -ex * s)]); lights.put(px, pz, [px, pz]); break;
        }
      }
      run -= l;
    }
  }
  // piazze larghe e portici: la lanterna sta sulla facciata davanti alle vetrine rimaste al buio
  for (const s of o.shops) if (s.face && dark(s.x, s.z, 16)) { const [nx, nz] = s.face, f = face(s.x + nx * 11, s.z + nz * 11, -nx, -nz, 12); if (f && f.n[0] * nx + f.n[1] * nz > 0.9 && dark(f.x, f.z, 15)) hang(f); }
  return { wall, pole };
}
