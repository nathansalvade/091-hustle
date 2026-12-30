import type { Print } from './bumps';

/** Tracciato di un verso della linea: un punto al metro per l'asse anteriore, e a che metro sono le fermate. */
export interface Track { punti: number[][]; fermate: { nome: string; s: number }[] }
/** Misure dell'autobus: passo, distanza dell'asse anteriore dal centro, mezza larghezza e mezza lunghezza. */
export const COACH = { base: 6, front: 3.15, half: { x: 1.28, z: 5.85 } } as const;
/** Limite in citta', accelerazione laterale in curva e frenata di servizio. */
const TOP = 11.2, SIDE = 1.15, BRAKE = 1.0;

export interface Pose { x: number; z: number; yaw: number; y: number; pitch: number; /** angolo delle ruote davanti */ steer: number }
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Un verso della linea, gia' calcolato metro per metro: dove sta la carrozza (l'asse posteriore insegue quello anteriore e taglia le curve,
 * come in un autobus vero), quanto si puo' correre e da che parte si svolta.
 */
export class Route {
  readonly length: number;
  readonly poses: Pose[] = [];
  /** Velocita' massima a ogni metro, gia' ridotta in vista delle curve. */
  readonly limit: number[];
  /** Svolta in arrivo a ogni metro: -1 sinistra, 1 destra. */
  readonly turn: number[];
  readonly stops: readonly { nome: string; s: number }[];
  constructor(readonly name: string, t: Track, height: (x: number, z: number) => number) {
    const p = t.punti, n = p.length, at = (i: number) => p[Math.max(0, Math.min(n - 1, i))], raw: [number, number][] = [];
    this.length = n - 1; this.stops = t.fermate;
    const [ax, az] = p[0], [bx, bz] = p[3], l = Math.hypot(bx - ax, bz - az); let rx = ax - (bx - ax) / l * COACH.base, rz = az - (bz - az) / l * COACH.base;
    for (const [x, z] of p) {
      const dx = x - rx, dz = z - rz, d = Math.hypot(dx, dz), ex = dx / d, ez = dz / d; rx = x - ex * COACH.base; rz = z - ez * COACH.base; raw.push([height(x, z), height(rx, rz)]);
      this.poses.push({ x: x - ex * COACH.front, z: z - ez * COACH.front, yaw: Math.atan2(-ex, -ez), y: 0, pitch: 0, steer: 0 });
    }
    // cordoli e giunte del terreno non arrivano alla carrozza: le quote si mediano su cinque metri
    const mean = (i: number, k: 0 | 1) => { let s = 0; for (let j = -2; j <= 2; j++) s += raw[Math.max(0, Math.min(n - 1, i + j))][k]; return s / 5; };
    const head = p.map((_, i) => { const a = at(i - 1), b = at(i + 1); return Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])); });
    this.poses.forEach((q, i) => { const f = mean(i, 0), b = mean(i, 1); q.y = b + (f - b) * (COACH.base - COACH.front) / COACH.base; q.pitch = Math.atan2(f - b, COACH.base); q.steer = Math.max(-0.75, Math.min(0.75, wrap(head[i] - q.yaw))); });
    const bend = head.map((_, i) => { const a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3); return Math.abs(wrap(head[b] - head[a])) / (b - a); });
    // in curva resta lento finche' anche la coda e' passata
    const v = head.map((_, i) => { let k = 0; for (let j = 0; j <= 5; j++) k = Math.max(k, bend[Math.max(0, i - j)]); return Math.min(TOP, Math.sqrt(SIDE / Math.max(0.0005, k))); });
    for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * BRAKE)); this.limit = v;
    this.turn = head.map((_, i) => { const a = wrap(head[Math.min(n - 1, i + 24)] - head[Math.max(0, i - 2)]); return Math.abs(a) < 0.6 ? 0 : a > 0 ? -1 : 1; });
  }
  /** Posa della carrozza con l'asse anteriore al metro `s`. */
  pose(s: number, out: Pose = { x: 0, z: 0, yaw: 0, y: 0, pitch: 0, steer: 0 }): Pose {
    const k = Math.max(0, Math.min(this.length, s)), i = Math.min(this.length - 1, Math.floor(k)), u = k - i, a = this.poses[i], b = this.poses[i + 1], m = (p: number, q: number) => p + (q - p) * u;
    out.x = m(a.x, b.x); out.z = m(a.z, b.z); out.yaw = a.yaw + wrap(b.yaw - a.yaw) * u; out.y = m(a.y, b.y); out.pitch = m(a.pitch, b.pitch); out.steer = m(a.steer, b.steer); return out;
  }
  speed(s: number) { const i = Math.max(0, Math.min(this.length - 1, Math.floor(s))); return this.limit[i] + (this.limit[i + 1] - this.limit[i]) * Math.max(0, Math.min(1, s - i)); }
  /** Ingombro della carrozza al metro `s`, piu' largo e lungo di `gap`. */
  print(s: number, gap = 0): Print { const p = this.pose(s); return { x: p.x, z: p.z, yaw: p.yaw, hx: COACH.half.x + gap, hz: COACH.half.z + gap }; }
}
