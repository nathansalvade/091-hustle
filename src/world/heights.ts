/** Altezze del terreno di un tassello: nodi ogni metro con 1 m di bordo, centimetri sopra quota origine - 20 m. */
export class HeightTile {
  readonly n: number;
  constructor(readonly ix: number, readonly iz: number, readonly size: number, private readonly raw: Uint16Array) {
    this.n = size + 3;
    if (raw.length !== this.n * this.n) throw new Error(`Tassello ${ix}_${iz}: dimensione inattesa ${raw.length}`);
  }
  get x0() { return this.ix * this.size; }
  /** bordo nord (z minima) */
  get z0() { return -(this.iz + 1) * this.size; }
  /** c, r: indici in metri da ovest e da nord, ammessi da -1 a size+1 */
  node(c: number, r: number): number { return this.raw[(r + 1) * this.n + c + 1] / 100 - 20; }
}

export class HeightMap {
  private readonly tiles = new Map<string, HeightTile>();
  constructor(readonly size: number) {}
  add(t: HeightTile) { this.tiles.set(`${t.ix}_${t.iz}`, t); }
  all() { return [...this.tiles.values()]; }
  tileAt(x: number, z: number) { return this.tiles.get(`${Math.floor(x / this.size)}_${Math.floor(-z / this.size)}`); }
  /** Quota interpolata, oppure null fuori dall'area. */
  at(x: number, z: number): number | null {
    const t = this.tileAt(x, z);
    if (!t) return null;
    const fx = x - t.x0, fz = z - t.z0;
    const c = Math.min(Math.floor(fx), this.size - 1), r = Math.min(Math.floor(fz), this.size - 1);
    const u = fx - c, v = fz - r;
    return (t.node(c, r) * (1 - u) + t.node(c + 1, r) * u) * (1 - v) + (t.node(c, r + 1) * (1 - u) + t.node(c + 1, r + 1) * u) * v;
  }
}
