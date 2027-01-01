import RAPIER from '@dimforge/rapier3d-compat';
import type { Solid } from '../world/buildings';
import type { HeightTile } from '../world/heights';

export { RAPIER };

/** Mondo fisico: il terreno, gli edifici e gli ostacoli sono corpi fissi creati dalla stessa geometria visibile. */
export class Physics {
  readonly world: RAPIER.World;
  readonly ground: RAPIER.RigidBody;
  static readonly STEP = 1 / 60;
  /** Ostacoli che non fermano la sfera della telecamera: sottili (tronchi, pali) o invisibili (limite del lago). */
  private readonly thin = new Set<number>();

  private readonly ramps = new Set<number>();

  static async create() { await RAPIER.init(); return new Physics(); }

  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = Physics.STEP;
    // Dopo ogni passo Rapier rilegge tutti i collider per registrare quelli nati da corpi molli: qui non ce ne sono, e con 17.000
    // collider fissi costava piu' della simulazione. Quelli creati con le funzioni normali si registrano da soli.
    (this.world as unknown as { mapNewSoftBodies(): void }).mapNewSoftBodies = () => {};
    this.ground = this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  }

  /** Se c'e', annota i collider creati: chi li ha chiesti potra' toglierli tutti insieme. */
  private log: RAPIER.Collider[] | null = null;
  private add(d: RAPIER.ColliderDesc) { const c = this.world.createCollider(d.setFriction(0.9), this.ground); this.log?.push(c); return c; }

  /** Esegue `make` e restituisce gli ostacoli fissi che ha creato, per `drop`. */
  batch(make: () => void): RAPIER.Collider[] { const l: RAPIER.Collider[] = this.log = []; try { make(); } finally { this.log = null; } return l; }
  /** Toglie dal mondo ostacoli creati con `batch`. */
  drop(list: RAPIER.Collider[]) {
    for (const c of list.splice(0)) { this.thin.delete(c.handle); this.ramps.delete(c.handle); this.world.removeCollider(c, false); }
  }

  /** Griglia di quote a passo `step`: `at` da' la quota di colonna (da ovest) e riga (da nord). */
  grid(n: number, step: number, x0: number, z0: number, at: (c: number, r: number) => number) {
    const h = new Float32Array((n + 1) * (n + 1)), side = n * step;
    for (let c = 0; c <= n; c++) for (let r = 0; r <= n; r++) h[c * (n + 1) + r] = at(c, r);
    this.add(RAPIER.ColliderDesc.heightfield(n, n, h, { x: side, y: 1, z: side }).setTranslation(x0 + side / 2, 0, z0 + side / 2));
  }

  heightfield(t: HeightTile) {
    this.grid(t.size, 1, t.x0, t.z0, (c, r) => t.node(c, r));
  }

  /** `unseen`: rampa invisibile che addolcisce i cordoli. */
  mesh(s: Solid, unseen = false) { const c = this.add(RAPIER.ColliderDesc.trimesh(s.positions, s.indices)); if (unseen) this.ramps.add(c.handle); }

  cylinder(x: number, y: number, z: number, r: number, h: number) {
    const c = this.add(RAPIER.ColliderDesc.cylinder(h / 2, r).setTranslation(x, y + h / 2, z));
    if (r <= 0.5) this.thin.add(c.handle);
  }

  ball(x: number, y: number, z: number, r: number) { this.add(RAPIER.ColliderDesc.ball(r).setTranslation(x, y, z)); }

  /** Un corpo mobile che la telecamera attraversa: un'auto di passaggio non la fa sobbalzare. */
  pass(c: RAPIER.Collider) { this.thin.add(c.handle); }

  /** Dimentica collider tolti dal mondo: i loro numeri si riusano. */
  forget(handles: Iterable<number>) { for (const h of handles) this.thin.delete(h); }

  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0) {
    return this.add(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }));
  }

  /** Parete tra due punti, spessa `t`, da y0 a y1. `unseen`: ferma chi gioca ma non la telecamera dell'auto. */
  wall(a: readonly [number, number], b: readonly [number, number], y0: number, y1: number, t: number, unseen = false) {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
    if (l < 0.01) return;
    const c = this.box((a[0] + b[0]) / 2, (y0 + y1) / 2, (a[1] + b[1]) / 2, l / 2 + t / 2, (y1 - y0) / 2, t / 2, -Math.atan2(dz, dx));
    if (unseen) this.thin.add(c.handle);
  }

  /** Distanza libera lungo una direzione (per telecamera e punti di uscita). */
  ray(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, max: number, skip?: RAPIER.RigidBody): number | null {
    const hit = this.world.castRay(new RAPIER.Ray(o, d), max, true, undefined, undefined, undefined, skip);
    return hit ? hit.timeOfImpact : null;
  }

  /** Quota del suolo che si vede vicino al punto dato: senza le rampe invisibili dei cordoli, senza auto e pali. `y` se li' vicino non c'e'. */
  surface(x: number, y: number, z: number): number {
    const hit = this.world.castRay(new RAPIER.Ray({ x, y: y + 0.3, z }, { x: 0, y: -1, z: 0 }), 0.6, true, undefined, undefined, undefined, undefined, (c) => c.parent()?.handle === this.ground.handle && !this.ramps.has(c.handle) && !this.thin.has(c.handle));
    return hit && hit.timeOfImpact > 0 ? y + 0.3 - hit.timeOfImpact : y;
  }

  /**
   * Quanto puo' arretrare la telecamera da `o` lungo `d` senza entrare in muri, tetti o terreno: una sfera, non un raggio,
   * cosi' nemmeno i bordi dell'inquadratura attraversano le pareti radenti.
   */
  clearance(o: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, max: number, skip?: RAPIER.RigidBody): number {
    const seen = (c: RAPIER.Collider) => !this.thin.has(c.handle), none = { x: 0, y: 0, z: 0, w: 1 };
    for (const r of [0.3, 0.2]) { // 0,2 m coprono gli angoli del piano di taglio vicino
      const hit = this.world.castShape(o, none, d, new RAPIER.Ball(r), 0, max, true, undefined, undefined, undefined, skip, seen);
      if (!hit) return max;
      if (hit.time_of_impact > 0) return hit.time_of_impact;
    }
    return 0; // il punto di partenza tocca gia' una parete
  }

  /** Vero se una capsula in piedi ci sta senza toccare nulla, a parte `skip` e `omit`. */
  free(x: number, y: number, z: number, skip?: RAPIER.RigidBody, omit?: ReadonlySet<number>) {
    const shape = new RAPIER.Capsule(0.5, 0.3);
    return !this.world.intersectionWithShape({ x, y: y + 0.95, z }, { x: 0, y: 0, z: 0, w: 1 }, shape, undefined, undefined, undefined, skip, omit && ((c) => !omit.has(c.handle)));
  }
}
