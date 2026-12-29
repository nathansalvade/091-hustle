import * as THREE from 'three';
import { random } from '../world/detail';
import type { Road } from '../world/data';
import { kit } from './carmodel';
import { Herd, type Resting } from './herd';
import type { Physics } from './physics';

type Place = readonly [number, number, number, number];
type Kind = 'scooter' | 'moto' | 'autobus';
const TONE: Record<Kind, number[]> = { scooter: [0x7fb0a6, 0xa52a24, 0xe9e4d2, 0x2b3038, 0x6f8fae], moto: [0x7c1f1c, 0x1f2a3a, 0x20242a, 0x3f5a3e], autobus: [0x1d5fae] };
const SIZE: Record<Kind, [number, number, number]> = { scooter: [0.32, 0.55, 0.85], moto: [0.36, 0.55, 0.98], autobus: [1.28, 1.5, 5.8] };

/** Due ruote negli stalli rimasti vuoti e autobus alle fermate: fermi, con il loro ingombro. */
export class Standing {
  readonly group = new THREE.Group();
  readonly list: Record<Kind, (Resting & { y: number; yaw: number })[]> = { scooter: [], moto: [], autobus: [] };
  private herds: [Kind, Herd][] = []; private readonly last = new THREE.Vector2(1e9, 0);

  constructor(private readonly ph: Physics, private readonly height: (x: number, z: number) => number, private readonly slope: (x: number, z: number) => THREE.Vector3) {}

  private put(kind: Kind, x: number, z: number, yaw: number, lean: number, tone: number) {
    const y = this.height(x, z), [w, h, l] = SIZE[kind], q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.slope(x, z)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, lean, 'YXZ')));
    this.ph.box(x, y + h + (kind === 'autobus' ? 0.3 : 0), z, w, h, l, yaw);
    this.list[kind].push({ x, y, z, yaw, color: TONE[kind][tone % TONE[kind].length], m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)) });
  }
  /** Moto e scooter: uno stallo vuoto ogni tanto ne ospita tre, affiancati. */
  bikes(empty: readonly Place[]) {
    const r = random(311);
    for (const [x, , z, yaw] of empty) {
      if (r() > 0.075) continue;
      const n = 2 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * 0.86, along = -0.9 + r() * 0.3; this.put(r() < 0.68 ? 'scooter' : 'moto', x + Math.cos(yaw) * o + Math.sin(yaw) * along, z - Math.sin(yaw) * o + Math.cos(yaw) * along, yaw + (r() - 0.5) * 0.16, 0.09, Math.floor(r() * 9)); }
    }
  }
  /** Un autobus fermo dove la strada accanto alla fermata e' larga almeno 9 m, cosi' le auto passano ancora: corsia di destra, muso nel verso di marcia. */
  buses(stops: readonly Place[], roads: readonly Road[], most = 4) {
    for (const [x, , z] of stops) {
      if (this.list.autobus.length >= most) break;
      let best = 12, at: [number, number, number, number] | null = null;
      for (const r of roads) if (!r.u && r.w >= 9 && ['primary', 'secondary', 'tertiary'].includes(r.k)) for (let i = 1; i < r.p.length; i++) {
        const [ax, az] = r.p[i - 1], [bx, bz] = r.p[i], l = Math.hypot(bx - ax, bz - az); if (l < 9.5) continue;
        const ex = (bx - ax) / l, ez = (bz - az) / l, t = Math.max(4.7, Math.min(l - 4.7, (x - ax) * ex + (z - az) * ez)), px = ax + ex * t, pz = az + ez * t, d = Math.hypot(px - x, pz - z);
        if (d < best) { best = d; const s = (x - px) * -ez + (z - pz) * ex > 0 ? 1 : -1, o = r.w / 2 - 1.5; at = [px - ez * o * s, pz + ex * o * s, Math.atan2(-ex * s, -ez * s), r.w]; }
      }
      if (!at) continue;
      const [px, pz, yaw] = at, y = this.height(px, pz), clear = [-5, -2.5, 0, 2.5, 5].every((k) => [-0.8, 0.8].every((s) => { const qx = px + Math.sin(yaw) * k + Math.cos(yaw) * s, qz = pz + Math.cos(yaw) * k - Math.sin(yaw) * s; return Math.abs(this.height(qx, qz) - y) < 0.7 && this.ph.free(qx, this.height(qx, qz), qz); }));
      if (clear && this.list.autobus.every((b) => Math.hypot(b.x - px, b.z - pz) > 60)) this.put('autobus', px, pz, yaw, 0, 0);
    }
  }
  async show() {
    const w: Record<Kind, [number, number]> = { scooter: [0.8, 1.9], moto: [0.85, 2.1], autobus: [3, 12.2] };
    for (const k of Object.keys(this.list) as Kind[]) if (this.list[k].length) this.herds.push([k, new Herd(await kit(k), this.list[k].length, ...w[k])]);
    this.group.add(...this.herds.map(([, h]) => h.group));
  }
  view(sees: (x: number, y: number, z: number, r: number) => boolean) { for (const [, h] of this.herds) h.view(sees); }
  update(x: number, z: number, far: number) {
    if (Math.hypot(this.last.x - x, this.last.y - z) < 4) return; this.last.set(x, z);
    for (const [k, h] of this.herds) h.update(this.list[k], x, z, k === 'autobus' ? far * 1.6 : far * 0.7);
  }
}
