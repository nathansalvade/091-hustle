import RAPIER from '@dimforge/rapier3d-compat';
import type { Solid } from '../world/buildings';
import type { HeightTile } from '../world/heights';

export { RAPIER };

/** Mondo fisico: il terreno, gli edifici e gli ostacoli sono corpi fissi creati dalla stessa geometria visibile. */
export class Physics {
  readonly world: RAPIER.World;
  readonly ground: RAPIER.RigidBody;
  static readonly STEP = 1 / 60;

  static async create() { await RAPIER.init(); return new Physics(); }

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = Physics.STEP;
    this.ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  }

  private add(d: RAPIER.ColliderDesc) { return this.world.createCollider(d.setFriction(0.9), this.ground); }

  heightfield(t: HeightTile) {
    const n = t.size, h = new Float32Array((n + 1) * (n + 1));
    for (let c = 0; c <= n; c++) for (let r = 0; r <= n; r++) h[c * (n + 1) + r] = t.node(c, r);
    this.add(RAPIER.ColliderDesc.heightfield(n, n, h, { x: n, y: 1, z: n }).setTranslation(t.x0 + n / 2, 0, t.z0 + n / 2));
  }

  mesh(s: Solid) { this.add(RAPIER.ColliderDesc.trimesh(s.positions, s.indices)); }

  cylinder(x: number, y: number, z: number, r: number, h: number) {
    this.add(RAPIER.ColliderDesc.cylinder(h / 2, r).setTranslation(x, y + h / 2, z));
  }

  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0) {
    this.add(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }));
  }

  /** Parete tra due punti, spessa `t`, da y0 a y1. */
  wall(a: readonly [number, number], b: readonly [number, number], y0: number, y1: number, t: number) {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    if (l > 0.01) this.box((a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2, l / 2 + t / 2, (y1 - y0) / 2, t / 2, -Math.atan2(dz, dx));
  }

  /** Distanza libera lungo una direzione (per telecamera e punti di uscita). */
  ray(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, max: number, skip?: RAPIER.RigidBody): number | null {
    const hit = this.world.castRay(new RAPIER.Ray(o, d), max, true, undefined, undefined, undefined, skip);
    return hit ? hit.timeOfImpact : null;
  }

  /** Vero se una capsula in piedi ci sta senza toccare nulla. */
  free(x: number, y: number, z: number, skip?: RAPIER.RigidBody) {
    const shape = new RAPIER.Capsule(0.5, 0.3);
    return !this.world.intersectionWithShape({ x, y: y + 0.95, z }, { x: 0, y: 0, z: 0, w: 1 }, shape, undefined, undefined, undefined, skip);
  }
}
