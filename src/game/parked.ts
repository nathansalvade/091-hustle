import * as THREE from 'three';
import { kit } from './carmodel';
import { Herd } from './herd';
import { CARS, TYPES, type CarType } from './carspec';
import type { Physics, RAPIER } from './physics';
import { random } from '../world/detail';
import { touch, type Print } from './bumps';

export interface Spot { x: number; y: number; z: number; yaw: number; type: CarType; color: number }
interface Still extends Spot { m: THREE.Matrix4; body: RAPIER.Collider; /** tassello a cui appartiene */ key: string }

/** Posizione e direzione. */
type Place = readonly [number, number, number, number];

/** Quota di stalli occupati. */
const FULL = 0.46;
/** Posto per le auto in sosta fuori citta', per modello. */
const AWAY = 500;
/** Modelli in sosta, con le quote cumulate. */
const MIX: readonly (readonly [CarType, number])[] = [['berlina', 0.3], ['compatta', 0.57], ['utilitaria', 0.68], ['suv', 0.88], ['furgone', 0.975], ['supercar', 1]];

const seed = (key: string) => [...key].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Auto in sosta negli stalli e nei parcheggi senza stalli segnati: ferme e leggere finche' qualcuno non sale; allora diventano auto vere. */
export class Parked {
  readonly group = new THREE.Group();
  private list: Still[] = [];
  private herds: Herd[] = [];
  private readonly last = new THREE.Vector2(1e9, 0);
  private readonly blocks = new Map<string, { stalls: readonly Place[]; lots: readonly Place[] }>();

  constructor(private readonly ph: Physics, private readonly stalls: readonly Place[], private readonly lots: readonly Place[], private readonly height: (x: number, z: number) => number,
    private readonly slope: (x: number, z: number) => THREE.Vector3, private readonly taken: readonly (readonly [number, number, ...unknown[]])[]) {
    this.fill();
  }

  /** Prepara le istanze: vuole le forme gia' caricate. */
  async show() {
    this.herds = await Promise.all(TYPES.map(async (t) => new Herd(await kit(t), this.stalls.length + this.lots.length + AWAY, CARS[t].half.x * 2 + 0.55, CARS[t].half.z * 2 + 0.45)));
    this.group.add(...this.herds.map((h) => h.group)); this.last.set(1e9, 0);
  }

  /** Riempie gli stalli sempre allo stesso modo. */
  fill() {
    for (const c of this.list) this.ph.world.removeCollider(c.body, false);
    this.list = [];
    this.occupy('citta', this.stalls, this.lots, 77);
    for (const [key, b] of this.blocks) this.occupy(key, b.stalls, b.lots, seed(key));
  }

  /** Aggiunge gli stalli di un tassello appena arrivato, o lo libera quando si allontana. */
  add(key: string, stalls: readonly Place[], lots: readonly Place[]) { this.remove(key); if (!stalls.length && !lots.length) return; this.blocks.set(key, { stalls, lots }); this.occupy(key, stalls, lots, seed(key)); }
  remove(key: string) {
    if (!this.blocks.delete(key)) return;
    this.list = this.list.filter((c) => { if (c.key !== key) return true; this.ph.world.removeCollider(c.body, false); return false; }); this.last.set(1e9, 0);
  }

  private occupy(key: string, stalls: readonly Place[], lots: readonly Place[], start: number) {
    const r = random(start);
    for (const [i, [x, , z, yaw0]] of [...stalls, ...lots].entries()) {
      const busy = r() < FULL || i >= stalls.length, k = r(), turn = r() < 0.35 ? Math.PI : 0, dx = (r() - 0.5) * 0.24, dz = (r() - 0.5) * 0.36, tilt = (r() - 0.5) * 0.05, tint = Math.floor(r() * 6);
      if (!busy || this.taken.some(([a, b]) => Math.hypot(a - x, b - z) < 5)) continue;
      const type = MIX.find(([, q]) => k < q)![0], yaw = yaw0 + turn + tilt, px = x + Math.cos(yaw0) * dx + Math.sin(yaw0) * dz, pz = z - Math.sin(yaw0) * dx + Math.cos(yaw0) * dz, y = this.height(px, pz);
      this.list.push(this.still(type, CARS[type].colors[tint], px, y, pz, yaw, key));
    }
    this.last.set(1e9, 0);
  }

  get count() { return this.list.length; }
  /** Stalli segnati in cui non c'e' nessuno. */
  empty() { return this.stalls.filter(([x, , z]) => !this.list.some((c) => Math.hypot(c.x - x, c.z - z) < 2) && !this.taken.some(([a, b]) => Math.hypot(a - x, b - z) < 5)); }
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

  /** Auto in sosta toccate o quasi da un veicolo. */
  touched(p: Print, gap: number): Spot | null { return this.list.find((c) => Math.abs(c.x - p.x) < 7 && Math.abs(c.z - p.z) < 7 && touch(p, { x: c.x, z: c.z, yaw: c.yaw, hx: CARS[c.type].half.x, hz: CARS[c.type].half.z }, gap)) ?? null; }
  /** Rimette fra le auto in sosta una che era diventata vera, dove si trova adesso. */
  put(type: CarType, color: number, x: number, z: number, yaw: number) { this.list.push(this.still(type, color, x, this.height(x, z), z, yaw)); this.last.set(1e9, 0); }
  private still(type: CarType, color: number, x: number, y: number, z: number, yaw: number, key = 'citta'): Still {
    const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion().setFromUnitVectors(up, this.slope(x, z)).multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw)), h = CARS[type].half, c = CARS[type].cabin;
    const body = this.ph.box(x, y + (0.25 + h.y1 + c.y) / 2 + 0.1, z, h.x, (h.y1 + c.y - 0.25) / 2 + 0.1, h.z, yaw);
    return { x, y, z, yaw, type, color, m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)), body, key };
  }

  view(sees: (x: number, y: number, z: number, r: number) => boolean) { for (const h of this.herds) h.view(sees); }
  update(x: number, z: number, far: number) {
    if (Math.hypot(this.last.x - x, this.last.y - z) < 5) return;
    this.last.set(x, z);
    this.herds.forEach((h, t) => h.update(this.list.filter((c) => c.type === TYPES[t]), x, z, far));
  }
}
