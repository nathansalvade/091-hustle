/** Galleria: asse sul piano stradale, mezza larghezza e altezza. */
export interface Gallery { p: [number, number, number][]; w: number; h: number }

/** Le gallerie percorribili: servono a sapere che sotto il monte si puo' stare. */
export class Tubes {
  private readonly boxes: { g: Gallery; x0: number; x1: number; z0: number; z1: number }[];
  constructor(readonly list: Gallery[]) {
    this.boxes = list.map((g) => { const xs = g.p.map((q) => q[0]), zs = g.p.map((q) => q[2]); return { g, x0: Math.min(...xs) - g.w - 1, x1: Math.max(...xs) + g.w + 1, z0: Math.min(...zs) - g.w - 1, z1: Math.max(...zs) + g.w + 1 }; });
  }

  /** Piano della galleria in cui si trova un punto, o null se non e' in galleria. */
  floor(x: number, y: number, z: number): number | null {
    for (const { g, x0, x1, z0, z1 } of this.boxes) {
      if (x < x0 || x > x1 || z < z0 || z > z1) continue;
      for (let i = 1; i < g.p.length; i++) {
        const a = g.p[i - 1], b = g.p[i], dx = b[0] - a[0], dz = b[2] - a[2], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(a[0] + dx * t - x, a[2] + dz * t - z) > g.w + 0.8) continue;
        const f = a[1] + (b[1] - a[1]) * t;
        if (y > f - 6 && y < f + g.h + 2) return f;
      }
    }
    return null;
  }
}
