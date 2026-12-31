/** Altezze del terreno di un tassello: nodi ogni metro con 1 m di bordo, centimetri sopra `base` (in citta' quota origine - 20 m). */
export class HeightTile {
  readonly n: number;
  /** Superficie sopra gli scavi: strada, prato e marciapiedi stanno su una soletta. */
  top: Uint16Array | null = null;
  open: ((x: number, z: number) => boolean) | null = null;
  constructor(readonly ix: number, readonly iz: number, readonly size: number, private readonly raw: Uint16Array, private readonly base = -20) {
    this.n = size + 3;
    if (raw.length !== this.n * this.n) throw new Error(`Tassello ${ix}_${iz}: dimensione inattesa ${raw.length}`);
  }
  get x0() { return this.ix * this.size; }
  /** bordo nord (z minima) */
  get z0() { return -(this.iz + 1) * this.size; }
  /** c, r: indici in metri da ovest e da nord, ammessi da -1 a size+1 */
  node(c: number, r: number): number { return this.raw[(r + 1) * this.n + c + 1] / 100 + this.base; }
  copy() { return this.raw.slice(); }
  /** Quota della superficie di sopra; uguale a `node` dove non c'e' scavo. */
  upper(c: number, r: number): number { return (this.top ?? this.raw)[(r + 1) * this.n + c + 1] / 100 + this.base; }
  /** Vero se sotto la cella c'e' uno scavo. */
  dug(c: number, r: number): boolean {
    const t = this.top, i = (r + 1) * this.n + c + 1;
    return !!t && (t[i] !== this.raw[i] || t[i + 1] !== this.raw[i + 1] || t[i + this.n] !== this.raw[i + this.n] || t[i + this.n + 1] !== this.raw[i + this.n + 1]);
  }
  /** Corregge le quote nodo per nodo; bordo compreso, cosi' i tasselli continuano a combaciare. Vero se qualcosa e' cambiato. */
  edit(f: (x: number, z: number, h: number) => number): boolean {
    let changed = false;
    for (let r = -1; r <= this.size + 1; r++) for (let c = -1; c <= this.size + 1; c++) {
      const h = this.node(c, r), k = f(this.x0 + c, this.z0 + r, h);
      if (k !== h) { this.raw[(r + 1) * this.n + c + 1] = Math.round((k - this.base) * 100); changed = true; }
    }
    return changed;
  }
}

export class HeightMap {
  private readonly tiles = new Map<string, HeightTile>();
  constructor(readonly size: number) {}
  add(t: HeightTile) { this.tiles.set(`${t.ix}_${t.iz}`, t); }
  remove(t: HeightTile) { this.tiles.delete(`${t.ix}_${t.iz}`); }
  /** Rilievo piu' largo, usato dove il tassello dettagliato non e' caricato. */
  coarse: (x: number, z: number) => number | null = () => null;
  all() { return [...this.tiles.values()]; }
  tileAt(x: number, z: number) { return this.tiles.get(`${Math.floor(x / this.size)}_${Math.floor(-z / this.size)}`); }
  /** Quota sulla maglia da 1 m, con la stessa diagonale dei triangoli disegnati; dove manca il tassello vale il rilievo largo, null se non c'e' neppure quello. Sopra gli scavi coperti vale la strada, non il fondo. */
  at(x: number, z: number): number | null {
    const t = this.tileAt(x, z);
    if (!t) return this.coarse(x, z);
    const fx = x - t.x0, fz = z - t.z0;
    const c = Math.min(Math.floor(fx), this.size - 1), r = Math.min(Math.floor(fz), this.size - 1);
    const q = t.dug(c, r) && !t.open!(x, z) ? (i: number, j: number) => t.upper(i, j) : (i: number, j: number) => t.node(i, j);
    const u = fx - c, v = fz - r, e = q(c + 1, r), s = q(c, r + 1);
    if (u + v <= 1) { const o = q(c, r); return o + u * (e - o) + v * (s - o); }
    const o = q(c + 1, r + 1);
    return o + (1 - u) * (s - o) + (1 - v) * (e - o);
  }
}
