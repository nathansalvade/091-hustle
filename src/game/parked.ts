import * as THREE from 'three';
import { still } from './carmodel';
import { CARS, TYPES, type CarType } from './carspec';
import type { Physics, RAPIER } from './physics';
import { random } from '../world/detail';

export interface Spot { x: number; y: number; z: number; yaw: number; type: CarType; color: number }
interface Still extends Spot { m: THREE.Matrix4; body: RAPIER.Collider }

/** Posizione e direzione. */
type Place = readonly [number, number, number, number];

/** Quota di stalli occupati. */
const FULL = 0.46, CLOSE = 42;

/** Auto in sosta negli stalli e nei parcheggi senza stalli segnati: ferme e leggere finche' qualcuno non sale; allora diventano auto vere. */
export class Parked {
  readonly group = new THREE.Group();
  private list: Still[] = [];
  private readonly sets = TYPES.map((t) => ({ kit: still(t), meshes: [] as THREE.InstancedMesh[] }));
  private readonly last = new THREE.Vector2(1e9, 0);

  constructor(private readonly ph: Physics, private readonly stalls: readonly Place[], private readonly lots: readonly Place[], private readonly height: (x: number, z: number) => number,
    private readonly slope: (x: number, z: number) => THREE.Vector3, private readonly taken: readonly (readonly [number, number, ...unknown[]])[]) {
    for (const s of this.sets) {
      const { kit } = s, n = this.stalls.length + this.lots.length, flat = new THREE.PlaneGeometry(2.35, 5).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
      const make = (g: THREE.BufferGeometry, m: THREE.Material, cast: boolean) => { const o = new THREE.InstancedMesh(g, m, n); o.count = 0; o.frustumCulled = false; o.castShadow = cast; o.receiveShadow = m !== kit.shade; this.group.add(o); s.meshes.push(o); return o; };
      for (const g of [kit.near, kit.far]) make(g, kit.paint, true).setColorAt(0, new THREE.Color(1, 1, 1));
      make(kit.nearWheels, kit.dark, false); make(kit.farWheels, kit.dark, false); make(flat, kit.shade, false);
    }
    this.fill();
  }

  /** Riempie gli stalli sempre allo stesso modo. */
  fill() {
    for (const c of this.list) this.ph.world.removeCollider(c.body, false);
    this.list = [];
    const r = random(77), up = new THREE.Vector3(0, 1, 0);
    for (const [i, [x, , z, yaw0]] of [...this.stalls, ...this.lots].entries()) {
      const busy = r() < FULL || i >= this.stalls.length, k = r(), turn = r() < 0.35 ? Math.PI : 0, dx = (r() - 0.5) * 0.24, dz = (r() - 0.5) * 0.36, tilt = (r() - 0.5) * 0.05, tint = Math.floor(r() * 6);
      if (!busy || this.taken.some(([a, b]) => Math.hypot(a - x, b - z) < 5)) continue;
      const type: CarType = k < 0.53 ? 'berlina' : k < 0.975 ? 'suv' : 'supercar', yaw = yaw0 + turn + tilt, px = x + Math.cos(yaw0) * dx + Math.sin(yaw0) * dz, pz = z - Math.sin(yaw0) * dx + Math.cos(yaw0) * dz, y = this.height(px, pz);
      const q = new THREE.Quaternion().setFromUnitVectors(up, this.slope(px, pz)).multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw)), h = CARS[type].half, c = CARS[type].cabin;
      const body = this.ph.box(px, y + (0.25 + h.y1 + c.y) / 2 + 0.1, pz, h.x, (h.y1 + c.y - 0.25) / 2 + 0.1, h.z, yaw);
      this.list.push({ x: px, y, z: pz, yaw, type, color: CARS[type].colors[tint], m: new THREE.Matrix4().compose(new THREE.Vector3(px, y, pz), q, new THREE.Vector3(1, 1, 1)), body });
    }
    this.last.set(1e9, 0);
  }

  get count() { return this.list.length; }
  /** Auto in sosta piu' vicina entro `reach` metri. */
  near(p: THREE.Vector3, reach: number): Spot | null {
    let best: Still | null = null, d = reach;
    for (const c of this.list) { const l = Math.hypot(c.x - p.x, c.z - p.z); if (l < d && Math.abs(c.y - p.y) < 2) { d = l; best = c; } }
    return best;
  }
  /** Toglie l'auto dallo stallo: chi chiama mette al suo posto quella vera. */
  take(s: Spot) {
    const c = s as Still;
    this.ph.world.removeCollider(c.body, false); this.list = this.list.filter((k) => k !== c); this.last.set(1e9, 0);
  }

  update(x: number, z: number, far: number) {
    if (Math.hypot(this.last.x - x, this.last.y - z) < 5) return;
    this.last.set(x, z);
    const color = new THREE.Color();
    this.sets.forEach((s, t) => {
      const [near, low, nw, lw, shade] = s.meshes; let a = 0, b = 0;
      for (const c of this.list) {
        if (c.type !== TYPES[t]) continue;
        const d = Math.hypot(c.x - x, c.z - z);
        if (d > far) continue;
        color.set(c.color);
        if (d < CLOSE) { near.setMatrixAt(a, c.m); near.setColorAt(a, color); nw.setMatrixAt(a, c.m); shade.setMatrixAt(a++, c.m); } else { low.setMatrixAt(b, c.m); low.setColorAt(b, color); lw.setMatrixAt(b++, c.m); }
      }
      near.count = nw.count = shade.count = a; low.count = lw.count = b;
      for (const m of s.meshes) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    });
  }
}
