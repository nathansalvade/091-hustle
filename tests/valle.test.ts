import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { HeightMap, HeightTile } from '../src/world/heights';
import { Tubes, type Gallery } from '../src/world/region/tubes';
import { undelta, type Meta, type Typed } from '../src/world/region/pack';
import { LandMap, type LandData, type Place } from '../src/ui/landmap';
import { distanceTo } from '../src/ui/minimap';
import type { MapData, WorldMeta } from '../src/world/data';

const file = (p: string) => readFileSync(new URL(`../public/data/${p}`, import.meta.url));
const read = <T>(p: string) => JSON.parse(file(p).toString()) as T;
interface Index { tasselli: [number, number, number][]; gallerie: Gallery[]; ponti: number[][]; luoghi: Place[]; bacino: { y: number; p: number[] } }
const index = read<Index>('regione/indice.json'), data = read<LandData>('regione/mappa.json'), land = new LandMap(data, index.luoghi, null), tubes = new Tubes(index.gallerie);
const meta = read<WorldMeta>('world.json'), town = read<MapData>('map.json'), city = new HeightMap(meta.tileSize);
for (const [ix, iz] of meta.tiles) { const b = file(`ground/${ix}_${iz}.bin`); city.add(new HeightTile(ix, iz, meta.tileSize, new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)))); }

const SIZE = 250, W = SIZE + 3, CLASS = { u1: Uint8Array, i1: Int8Array, u2: Uint16Array, i2: Int16Array, u4: Uint32Array, f4: Float32Array };
interface Tile { meta: Meta; get: (name: string) => Typed | null; h: Uint16Array }
const cache = new Map<string, Tile | null>();
/** Stessa lettura di `pack.ts`, senza le immagini. */
function tile(ix: number, iz: number): Tile | null {
  const key = `${ix}_${iz}`; if (cache.has(key)) return cache.get(key)!;
  if (!existsSync(new URL(`../public/data/regione/t/${key}.pak`, import.meta.url))) { cache.set(key, null); return null; }
  const raw = file(`regione/t/${key}.pak`), n = raw.readUInt32LE(4), head = JSON.parse(raw.toString('utf8', 8, 8 + n)) as Meta & { s: [string, keyof typeof CLASS, number, number][]; z: number };
  const bin = inflateSync(raw.subarray(8 + n, 8 + n + head.z)), all = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length);
  const get = (name: string) => { const s = head.s.find((q) => q[0] === name); return s ? new CLASS[s[1]](all as ArrayBuffer, s[2], s[3]).slice() : null; };
  const t = { meta: head, get, h: undelta(get('h') as Uint16Array, W) }; cache.set(key, t); return t;
}
const node = (t: Tile, c: number, r: number) => t.meta.b + t.h[(r + 1) * W + c + 1] / 100;
/** Quota del terreno, in citta' o fuori; null dove non c'e' dettaglio. */
function ground(x: number, z: number) {
  const a = city.at(x, z); if (a !== null) return a;
  const ix = Math.floor(x / SIZE), iz = Math.floor(-z / SIZE), t = tile(ix, iz); if (!t) return null;
  return node(t, Math.round(x - ix * SIZE), Math.round(z + (iz + 1) * SIZE));
}
const DRIVE = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'service']);
const VILLAGES = ['Minusio', 'Tenero', 'Gordola', 'Vogorno', 'Corippo', 'Lavertezzo', 'Brione Verzasca', 'Gerra Verzasca', 'Frasco', 'Sonogno'];

/** Rete delle strade percorribili, citta' compresa: nodi ogni vertice, uniti se distano meno di 4 m. */
function network() {
  const nodes: [number, number][] = [], cells = new Map<string, number[]>(), links: number[][] = [];
  const id = (x: number, z: number) => {
    const c = Math.floor(x / 4), d = Math.floor(z / 4);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of cells.get(`${c + i}:${d + j}`) ?? []) if (Math.hypot(nodes[k][0] - x, nodes[k][1] - z) < 4) return k;
    nodes.push([x, z]); links.push([]); const key = `${c}:${d}`; cells.set(key, [...(cells.get(key) ?? []), nodes.length - 1]); return nodes.length - 1;
  };
  const way = (p: [number, number][]) => { let last = -1; for (let i = 0; i < p.length; i++) { const steps = i ? Math.ceil(Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) / 3) || 1 : 1; for (let s = i ? 1 : steps; s <= steps; s++) { const t = s / steps, k = i ? id(p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t) : id(...p[0]); if (last >= 0 && k !== last) { links[last].push(k); links[k].push(last); } last = k; } } };
  for (const r of town.roads) if (DRIVE.has(r.k)) way(r.p);
  for (const v of data.vie) if (DRIVE.has(v[0])) { const p: [number, number][] = []; for (let i = 0; i < v[5].length; i += 2) p.push([v[5][i] / 2, v[5][i + 1] / 2]); way(p); }
  return { nodes, links };
}

describe('dalla citta\' a Sonogno', () => {
  it('ci sono tutti i paesi, con le coordinate vere e dentro la mappa', () => {
    const { x0, z0, w, h } = land.area;
    for (const n of ['Locarno', ...VILLAGES]) { const p = index.luoghi.find((q) => q[0] === n); expect(p, n).toBeDefined(); expect(p![1] > x0 && p![1] < x0 + w && p![2] > z0 && p![2] < z0 + h, n).toBe(true); expect(land.place(p![1], p![2])).toBe(n); expect(land.near(p![1], p![2]).length, n).toBeGreaterThan(0); expect(ground(p![1], p![2]), n).not.toBeNull(); }
    const at = (n: string) => index.luoghi.find((q) => q[0] === n)!; // Sonogno: 2703737 / 1134104, a 918 m circa
    expect(Math.hypot(at('Sonogno')[1] + 1263, at('Sonogno')[2] + 20104)).toBeLessThan(150); expect(Math.abs(ground(at('Sonogno')[1], at('Sonogno')[2])! + 193 - 918)).toBeLessThan(12);
  });

  it('una sola rete di strade porta dalla partenza a ogni paese', () => {
    const { nodes, links } = network(), nearest = (x: number, z: number) => nodes.reduce((b, n, i) => { const d = Math.hypot(n[0] - x, n[1] - z); return d < b[1] ? [i, d] : b; }, [0, 1e9])[0], seen = new Uint8Array(nodes.length), queue = [nearest(0, 0)];
    seen[queue[0]] = 1; while (queue.length) for (const k of links[queue.pop()!]) if (!seen[k]) { seen[k] = 1; queue.push(k); }
    for (const n of VILLAGES) { const [, x, z] = index.luoghi.find((q) => q[0] === n)!; const d = nodes.reduce((b, q, i) => seen[i] ? Math.min(b, Math.hypot(q[0] - x, q[1] - z)) : b, 1e9); expect(d, n).toBeLessThan(150); }
  });

  it('i tasselli combaciano fra loro e con la citta\'', () => {
    let worst = 0, seam = 0;
    for (const [ix, iz] of index.tasselli) {
      const t = tile(ix, iz)!, east = tile(ix + 1, iz), south = tile(ix, iz - 1);
      for (let k = 0; k <= SIZE; k++) { if (east) worst = Math.max(worst, Math.abs(node(t, SIZE, k) - node(east, 0, k))); if (south) worst = Math.max(worst, Math.abs(node(t, k, SIZE) - node(south, k, 0))); }
      for (let k = 1; k < SIZE; k++) for (const [c, r] of [[0, k], [SIZE, k], [k, 0], [k, SIZE]]) { const x = ix * SIZE + c, z = -(iz + 1) * SIZE + r, a = city.at(x, z); if (a !== null) seam = Math.max(seam, Math.abs(a - node(t, c, r))); }
    }
    expect(worst).toBeLessThan(0.03); expect(seam).toBeLessThan(0.12);
  });

  it('lungo la cantonale della valle non ci sono scalini, tranne sui ponti e in galleria', () => {
    const jumps: string[] = [];
    for (const v of data.vie) if (['trunk', 'primary', 'secondary', 'tertiary'].includes(v[0]) && !v[3] && !v[4]) {
      let last: number | null = null; const p = v[5];
      for (let i = 2; i < p.length; i += 2) { const [ax, az, bx, bz] = [p[i - 2] / 2, p[i - 1] / 2, p[i] / 2, p[i + 1] / 2], n = Math.ceil(Math.hypot(bx - ax, bz - az)) || 1; for (let s = 0; s <= n; s++) { const x = ax + (bx - ax) * s / n, z = az + (bz - az) * s / n, y = ground(x, z), over = index.ponti.some(([a, b, c, d, w]) => distanceTo([[a, b], [c, d]], x, z) < w + 6) || index.gallerie.some((g) => distanceTo(g.p.map((q) => [q[0], q[2]]), x, z) < g.w + 8); if (y !== null && last !== null && !over && Math.abs(y - last) > 0.6) jumps.push(`${v[2]} ${Math.round(x)},${Math.round(z)}: ${(y - last).toFixed(2)}`); last = over ? null : y; } }
    }
    expect(jumps).toEqual([]);
  });

  it('il fiume scende da Sonogno al lago artificiale e resta sotto i paesi', () => {
    /** Pelo dell'acqua piu' basso nel chilometro quadrato attorno a un paese. */
    const level = (n: string) => { const [, x, z] = index.luoghi.find((q) => q[0] === n)!; let low = Infinity; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const t = tile(Math.floor(x / SIZE) + i, Math.floor(-z / SIZE) + j), a = t?.get('acqua') as Uint16Array | null; if (a) { undelta(a, W); for (const v of a) if (v) low = Math.min(low, t!.meta.b + v / 100); } } return low; };
    const l = ['Sonogno', 'Frasco', 'Gerra Verzasca', 'Brione Verzasca', 'Lavertezzo'].map(level);
    for (let i = 1; i < l.length; i++) expect(l[i]).toBeLessThan(l[i - 1]);
    expect(l.at(-1)!).toBeGreaterThan(index.bacino.y); for (const [i, n] of ['Sonogno', 'Frasco', 'Gerra Verzasca', 'Brione Verzasca', 'Lavertezzo'].entries()) { const [, x, z] = index.luoghi.find((q) => q[0] === n)!; expect(ground(x, z)!, n).toBeGreaterThan(l[i]); }
  });

  it('diga e Ponte dei Salti stanno al loro posto, alla quota vera', () => {
    /** Quote dei vertici di muratura a meno di `r` metri da un punto LV95. */
    const near = (e: number, n: number, r: number) => { const x = e - 2705000, z = 1114000 - n, ys: number[] = []; for (const [ix, iz] of index.tasselli) { if (Math.abs(ix * SIZE + 125 - x) > 125 + r || Math.abs(-iz * SIZE - 125 - z) > 125 + r) continue; const t = tile(ix, iz)!, p = t.get('muri.p'), m = t.meta.m?.muri; if (p && m) for (let i = 0; i < p.length; i += 4) if (Math.hypot(m[0] + p[i] / 32767 * m[3] - x, m[2] + p[i + 2] / 32767 * m[3] - z) < r) ys.push(m[1] + p[i + 1] / 32767 * m[3] + 193); } return ys; };
    const dam = near(2708807, 1116901, 225), arch = near(2707732, 1124136, 24);
    expect(Math.max(...dam)).toBeGreaterThan(472); expect(Math.max(...dam)).toBeLessThan(490); expect(Math.min(...dam)).toBeLessThan(300); // centro dell'arco, corona a 473,4 m
    expect(Math.max(...arch)).toBeGreaterThan(541); expect(Math.max(...arch)).toBeLessThan(548); expect(index.bacino.y + 193).toBeCloseTo(455.1, 1);
  });

  it('le case hanno la base nel terreno, anche sui pendii', () => {
    let homes = 0, high = 0;
    for (const [ix, iz, rings] of data.case) {
      const t = tile(ix, iz), p = t?.get('walls.p'), m = t?.meta.m?.walls; if (!t || !p || !m) continue;
      const pts: number[][] = []; for (let i = 0; i < p.length; i += 4) pts.push([m[0] + p[i] / 32767 * m[3], m[1] + p[i + 1] / 32767 * m[3], m[2] + p[i + 2] / 32767 * m[3]]);
      for (const ring of rings) {
        const xs = ring.filter((_, i) => i % 2 === 0).map((v) => v / 2), zs = ring.filter((_, i) => i % 2).map((v) => v / 2), a = Math.min(...xs) - 0.6, b = Math.max(...xs) + 0.6, c = Math.min(...zs) - 0.6, d = Math.max(...zs) + 0.6; let low = Infinity, soil = Infinity;
        for (const q of pts) if (q[0] > a && q[0] < b && q[2] > c && q[2] < d) low = Math.min(low, q[1]);
        if (low === Infinity) continue; for (let i = 0; i < xs.length; i++) soil = Math.min(soil, ground(xs[i], zs[i]) ?? Infinity);
        homes++; if (low > soil + 0.4) high++;
      }
    }
    expect(homes).toBeGreaterThan(5000); expect(high / homes).toBeLessThan(0.005);
  });

  it('dentro le gallerie c\'e\' un piano su cui stare, sopra c\'e\' il monte', () => {
    for (const g of index.gallerie) { const [x, y, z] = g.p[g.p.length >> 1]; expect(Math.abs(tubes.floor(x, y + 1, z)! - y)).toBeLessThan(0.35); expect(tubes.floor(x, y + 40, z)).toBeNull(); }
  });
});
