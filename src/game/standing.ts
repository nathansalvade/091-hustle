import * as THREE from 'three';
import { random } from '../world/detail';
import { kit } from './carmodel';
import { Herd, type Resting } from './herd';
import type { Physics } from './physics';

type Place = readonly [number, number, number, number];
type Kind = 'scooter' | 'moto';
const TONE: Record<Kind, number[]> = { scooter: [0x7fb0a6, 0xa52a24, 0xe9e4d2, 0x2b3038, 0x6f8fae], moto: [0x7c1f1c, 0x1f2a3a, 0x20242a, 0x3f5a3e] };
const SIZE: Record<Kind, [number, number, number]> = { scooter: [0.32, 0.55, 0.85], moto: [0.36, 0.55, 0.98] };

/** Due ruote negli stalli rimasti vuoti: ferme, con il loro ingombro. */
export class Standing {
  readonly group = new THREE.Group();
  readonly list: Record<Kind, (Resting & { y: number; yaw: number })[]> = { scooter: [], moto: [] };
  private herds: [Kind, Herd][] = []; private readonly last = new THREE.Vector2(1e9, 0);

  constructor(private readonly ph: Physics, private readonly height: (x: number, z: number) => number, private readonly slope: (x: number, z: number) => THREE.Vector3) {}

  private put(kind: Kind, x: number, z: number, yaw: number, lean: number, tone: number) {
    const y = this.height(x, z), [w, h, l] = SIZE[kind], q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.slope(x, z)).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, lean, 'YXZ')));
    this.ph.box(x, y + h, z, w, h, l, yaw);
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
  async show() {
    const w: Record<Kind, [number, number]> = { scooter: [0.8, 1.9], moto: [0.85, 2.1] };
    for (const k of Object.keys(this.list) as Kind[]) if (this.list[k].length) this.herds.push([k, new Herd(await kit(k), this.list[k].length, ...w[k])]);
    this.group.add(...this.herds.map(([, h]) => h.group));
  }
  view(sees: (x: number, y: number, z: number, r: number) => boolean) { for (const [, h] of this.herds) h.view(sees); }
  update(x: number, z: number, far: number) {
    if (Math.hypot(this.last.x - x, this.last.y - z) < 4) return; this.last.set(x, z);
    for (const [k, h] of this.herds) h.update(this.list[k], x, z, far * 0.7);
  }
}
