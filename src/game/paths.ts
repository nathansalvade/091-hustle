import type { Road } from '../world/data';

/** Punto della rete: dove si cammina o si pedala. `cross`: il tratto attraversa una carreggiata. */
export interface Node { x: number; z: number; links: Link[] }
export interface Link { to: number; cross: boolean; /** null finche' nessuno l'ha provato */ open: boolean | null }

type P = readonly [number, number];
const DRIVE = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street']), WALK = new Set(['footway', 'pedestrian', 'living_street', 'path']);
const STEP = 7, CELL = 12;

class Net {
  readonly nodes: Node[] = [];
  private readonly cells = new Map<string, number[]>();
  private key(x: number, z: number) { return `${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`; }
  near(x: number, z: number, r: number) {
    const out: number[] = [];
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const k of this.cells.get(this.key(x + i * CELL, z + j * CELL)) ?? []) if (Math.hypot(this.nodes[k].x - x, this.nodes[k].z - z) < r) out.push(k);
    return out;
  }
  add(x: number, z: number, merge = 0.3) {
    const old = this.near(x, z, merge)[0]; if (old !== undefined) return old;
    const i = this.nodes.push({ x, z, links: [] }) - 1, k = this.key(x, z), c = this.cells.get(k); if (c) c.push(i); else this.cells.set(k, [i]);
    return i;
  }
  link(a: number, b: number, cross = false) {
    if (a === b || this.nodes[a].links.some((l) => l.to === b)) return;
    this.nodes[a].links.push({ to: b, cross, open: null }); this.nodes[b].links.push({ to: a, cross, open: null });
  }
}

/** Spezzata con un punto almeno ogni STEP metri, spostata di `off` metri a destra del verso. */
function trace(p: readonly P[], off: number): P[] {
  const out: P[] = [];
  for (let i = 1; i < p.length; i++) {
    const [ax, az] = p[i - 1], [bx, bz] = p[i], l = Math.hypot(bx - ax, bz - az); if (l < 0.05) continue;
    const nx = -(bz - az) / l * off, nz = (bx - ax) / l * off, n = Math.max(1, Math.ceil(l / STEP));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) out.push([ax + (bx - ax) * k / n + nx, az + (bz - az) * k / n + nz]);
  }
  return out;
}

const cuts = (a: P, b: P, c: P, d: P) => { const o = (p: P, q: P, r: P) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };

/**
 * Rete pedonale: vie e vialetti della mappa piu' i marciapiedi ai lati delle strade. Si passa da un lato all'altro
 * solo vicino alle strisce (`crossings`) o nelle strade a traffico lento. `raised` e `lane` dicono dove valgono i marciapiedi e le vie a piedi.
 */
export function walkways(roads: readonly Road[], crossings: readonly (readonly number[])[], raised: (x: number, z: number) => boolean, lane: (x: number, z: number) => boolean = () => true): Node[] {
  const net = new Net(), drive = roads.filter((r) => !r.u && DRIVE.has(r.k) && r.k !== 'living_street'), segs = new Map<string, { a: P; b: P; slow: boolean }[]>();
  for (const r of drive) for (let i = 1; i < r.p.length; i++) {
    const a = r.p[i - 1], b = r.p[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / CELL)), done = new Set<string>();
    for (let k = 0; k <= n; k++) { const key = `${Math.floor((a[0] + (b[0] - a[0]) * k / n) / CELL)}_${Math.floor((a[1] + (b[1] - a[1]) * k / n) / CELL)}`; if (done.has(key)) continue; done.add(key); const s = { a, b, slow: r.k === 'residential' || r.k === 'unclassified' }, l = segs.get(key); if (l) l.push(s); else segs.set(key, [s]); }
  }
  const stripes = crossings.map((c) => [c[0], c[2]] as const);
  /** 0: nessuna carreggiata in mezzo; 1: si attraversa in un punto adatto; 2: no. */
  const between = (a: P, b: P) => {
    let r = 0; const x = Math.floor((a[0] + b[0]) / 2 / CELL), z = Math.floor((a[1] + b[1]) / 2 / CELL);
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const s of segs.get(`${x + i}_${z + j}`) ?? []) if (cuts(a, b, s.a, s.b)) r = Math.max(r, s.slow || stripes.some((c) => Math.hypot(c[0] - (a[0] + b[0]) / 2, c[1] - (a[1] + b[1]) / 2) < 9) ? 1 : 2);
    return r;
  };
  const ends: number[] = [], line = (p: P[], keep: (x: number, z: number) => boolean) => {
    let last = -1; p.forEach(([x, z]) => { if (!keep(x, z)) { if (last >= 0) ends.push(last); last = -1; return; } const n = net.add(x, z); if (last >= 0) { const v = between([net.nodes[last].x, net.nodes[last].z], [x, z]); if (v < 2) net.link(last, n, v > 0); } else ends.push(n); last = n; }); if (last >= 0) ends.push(last);
  };
  for (const r of roads) if (!r.u && WALK.has(r.k)) line(trace(r.p, 0), lane);
  for (const r of drive) for (const s of [-1, 1]) line(trace(r.p, s * (r.w / 2 + 0.95)), raised);
  // capi vicini: angoli fra marciapiedi e sbocchi dei vialetti
  const join = (k: number, reach: number) => { const a = net.nodes[k]; for (const o of net.near(a.x, a.z, reach)) if (o !== k) { const v = between([a.x, a.z], [net.nodes[o].x, net.nodes[o].z]); if (v < 2) net.link(k, o, v > 0); } };
  for (const k of new Set(ends)) join(k, 6);
  for (const [x, z] of stripes) { const l = net.near(x, z, 9); for (const a of l) for (const b of l) if (a < b) { const p = net.nodes[a], q = net.nodes[b]; if (Math.hypot(p.x - q.x, p.z - q.z) < 14 && between([p.x, p.z], [q.x, q.z]) === 1) net.link(a, b, true); } }
  return net.nodes;
}

/** Rete in una forma che passa da un filo di esecuzione all'altro senza copie: punti e collegamenti (da, a, attraversa). */
export interface Flat { xz: Float32Array; links: Int32Array }
export function flatten(nodes: readonly Node[]): Flat {
  const links: number[] = []; nodes.forEach((n, i) => { for (const l of n.links) links.push(i, l.to, l.cross ? 1 : 0); });
  return { xz: Float32Array.from(nodes.flatMap((n) => [n.x, n.z])), links: Int32Array.from(links) };
}
export function unfold(f: Flat): Node[] {
  const out: Node[] = Array.from({ length: f.xz.length / 2 }, (_, i) => ({ x: f.xz[i * 2], z: f.xz[i * 2 + 1], links: [] }));
  for (let i = 0; i < f.links.length; i += 3) out[f.links[i]].links.push({ to: f.links[i + 1], cross: !!f.links[i + 2], open: null });
  return out;
}

/** Rete pedonale dei paesi: solo fra le case (`homes`, centri degli edifici) e fuori dal riquadro `skip`, gia' coperto dalla citta'. */
export function villages(roads: readonly Road[], homes: Float32Array, skip: readonly [number, number, number, number]): Node[] {
  const R = 45, cells = new Map<string, number>(), key = (x: number, z: number) => `${Math.floor(x / R)}_${Math.floor(z / R)}`;
  for (let i = 0; i < homes.length; i += 2) { const k = key(homes[i], homes[i + 1]); cells.set(k, (cells.get(k) ?? 0) + 1); }
  const lived = (x: number, z: number) => { let n = 0; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) n += cells.get(key(x + i * R, z + j * R)) ?? 0; return n > 5 && !(x > skip[0] && z > skip[1] && x < skip[2] && z < skip[3]); };
  return walkways(roads, [], lived, lived);
}

/** Rete delle strade per chi pedala: linea di mezzeria, la corsia la sceglie chi la percorre. */
export function lanes(roads: readonly Road[]): Node[] {
  const net = new Net(), keep = new Set([...DRIVE, 'cycleway']);
  for (const r of roads) if (!r.u && keep.has(r.k) && r.k !== 'primary') { let last = -1; for (const [x, z] of trace(r.p, 0)) { const n = net.add(x, z, 0.4); if (last >= 0) net.link(last, n); last = n; } }
  return net.nodes;
}

/** Punti della rete lontani dalle carreggiate: piazze, vialetti, parchi. */
export function quiet(nodes: readonly Node[], roads: readonly Road[], gap = 4.5): Set<Node> {
  const out = new Set(nodes), cells = new Map<string, Node[]>(), key = (x: number, z: number) => `${Math.floor(x / CELL)}_${Math.floor(z / CELL)}`;
  for (const n of nodes) { const k = key(n.x, n.z), l = cells.get(k); if (l) l.push(n); else cells.set(k, [n]); }
  for (const r of roads) if (!r.u && DRIVE.has(r.k) && r.k !== 'living_street') for (const [x, z] of trace(r.p, 0)) {
    const far = r.w / 2 + gap + STEP / 2; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const n of cells.get(key(x + i * CELL, z + j * CELL)) ?? []) if (Math.hypot(n.x - x, n.z - z) < far) out.delete(n);
  }
  return out;
}
