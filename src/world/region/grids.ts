/** Maglie regolari dell'espansione, costruite fuori dal filo principale: terreno, paesaggio, acqua corrente. */

export interface Grid { pos: Float32Array; nor: Int8Array; uv: Float32Array; can: Uint8Array | null }
export interface Flow { pos: Float32Array; /** profondita' in metri, direzione della corrente (x, z), pendenza */ flow: Float32Array; idx: Uint32Array }

export const SIZE = 250, SPAN = SIZE + 3;

/**
 * Griglia quadrata con una gonna sul bordo. `h(i, j)` da' la quota del nodo (colonna da ovest, riga da nord), da -1 a k+1;
 * `can` l'altezza della chioma, che lo shader alza solo da lontano.
 */
export function grid(k: number, step: number, skirt: number, x0: number, z0: number, h: (i: number, j: number) => number, can: ((i: number, j: number) => number) | null): Grid {
  const w = k + 3, pos = new Float32Array(w * w * 3), nor = new Int8Array(w * w * 4), uv = new Float32Array(w * w * 2), top = can && new Uint8Array(w * w);
  for (let j = 0, o = 0; j < w; j++) for (let i = 0; i < w; i++, o++) {
    const c = Math.min(Math.max(i - 1, 0), k), r = Math.min(Math.max(j - 1, 0), k), edge = i === 0 || j === 0 || i === w - 1 || j === w - 1;
    pos[o * 3] = x0 + c * step; pos[o * 3 + 1] = h(c, r) - (edge ? skirt : 0); pos[o * 3 + 2] = z0 + r * step;
    const nx = h(c - 1, r) - h(c + 1, r), nz = h(c, r - 1) - h(c, r + 1), l = 127 / Math.hypot(nx, 2 * step, nz);
    nor[o * 4] = nx * l; nor[o * 4 + 1] = 2 * step * l; nor[o * 4 + 2] = nz * l;
    uv[o * 2] = c / k; uv[o * 2 + 1] = r / k;
    if (top && !edge) top[o] = can!(c, r);
  }
  return { pos, nor, uv, can: top };
}

/** Triangoli della griglia divisi in parti: `parts` x `parts` blocchi, ognuno con la sua fetta di indici. `stride` salta i nodi. */
export function blocks(k: number, parts: number, stride: number): Uint16Array[] | Uint32Array[] {
  const w = k + 3, side = k / parts, Kind = w * w > 65535 ? Uint32Array : Uint16Array, out: (Uint16Array | Uint32Array)[] = [];
  for (let b = 0; b < parts * parts; b++) {
    const bx = b % parts, bz = Math.floor(b / parts), a: number[] = [];
    // nodi interni: la colonna 0 della griglia e' la gonna
    const cols: number[] = [], rows: number[] = [];
    if (bx === 0) cols.push(0);
    for (let i = bx * side; i <= (bx + 1) * side; i += stride) cols.push(i + 1);
    if (bx === parts - 1) cols.push(w - 1);
    if (bz === 0) rows.push(0);
    for (let j = bz * side; j <= (bz + 1) * side; j += stride) rows.push(j + 1);
    if (bz === parts - 1) rows.push(w - 1);
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < cols.length - 1; i++) {
      const o = rows[j] * w + cols[i], e = rows[j] * w + cols[i + 1], s = rows[j + 1] * w + cols[i], d = rows[j + 1] * w + cols[i + 1];
      a.push(o, s, e, e, s, d);
    }
    out.push(Kind.from(a));
  }
  return out as Uint16Array[] | Uint32Array[];
}

/** Indici della maglia da 1 m senza le celle forate dagli imbocchi delle gallerie. */
export function pierced(holes: Uint16Array): Uint32Array {
  const w = SPAN, cut = new Set(holes), a = new Uint32Array((w - 1) * (w - 1) * 6);
  let q = 0;
  for (let j = 0; j < w - 1; j++) for (let i = 0; i < w - 1; i++) {
    const c = i - 1, r = j - 1;
    if (c >= 0 && r >= 0 && c < SIZE && r < SIZE && cut.has(r * SIZE + c)) continue;
    const o = j * w + i;
    a.set([o, o + w, o + 1, o + 1, o + w, o + w + 1], q); q += 6;
  }
  return a.slice(0, q);
}

/** Pelo dell'acqua corrente: celle da 1 m dove almeno un nodo e' bagnato. `still`: quota del lago artificiale, che ha la sua superficie. */
export function river(level: Uint16Array, ang: Uint8Array, h: Uint16Array, base: number, x0: number, z0: number, still: number): Flow | null {
  const w = SPAN, id = new Int32Array(w * w).fill(-1), pos: number[] = [], flow: number[] = [], idx: number[] = [], own = Math.round((still - base) * 100);
  const wet = (o: number) => level[o] > 0 && Math.abs(level[o] - own) > 3;
  const node = (o: number) => {
    if (id[o] >= 0) return id[o];
    const c = (o % w) - 1, r = Math.floor(o / w) - 1;
    let y = level[o];
    if (!wet(o)) { let n = 0; y = 0; for (const d of [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1]) if (o + d >= 0 && o + d < w * w && wet(o + d)) { y += level[o + d]; n++; } y = n ? y / n : h[o]; }
    let a = ang[o]; if (!a) for (const d of [-1, 1, -w, w]) a ||= ang[o + d] ?? 0;
    const t = a ? ((a - 1) / 254) * Math.PI * 2 - Math.PI : 0, u = a ? Math.cos(t) : 0, v = a ? -Math.sin(t) : 0;
    // pendenza lungo la corrente, su 3 m: dove l'acqua scende, schiuma
    const at = (i: number, j: number) => { const q = (Math.min(w - 1, Math.max(0, r + 1 + j))) * w + Math.min(w - 1, Math.max(0, c + 1 + i)); return wet(q) ? level[q] : y; };
    const fall = Math.max(0, at(-Math.round(u * 3), -Math.round(v * 3)) - at(Math.round(u * 3), Math.round(v * 3))) / 600;
    id[o] = pos.length / 3; pos.push(x0 + c, base + y / 100, z0 + r); flow.push((y - h[o]) / 100, u, v, fall);
    return id[o];
  };
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    const o = (r + 1) * w + c + 1, q = [o, o + 1, o + w, o + w + 1];
    if (!q.some(wet)) continue;
    // sotto terra non serve disegnarla
    if (q.every((k) => h[k] > level[k] + 25)) continue;
    const [a, b, d, e] = q.map(node); idx.push(a, d, b, b, d, e);
  }
  return idx.length ? { pos: Float32Array.from(pos), flow: Float32Array.from(flow), idx: Uint32Array.from(idx) } : null;
}
