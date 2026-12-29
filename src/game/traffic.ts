import * as THREE from 'three';
import { random } from '../world/detail';
import type { Road } from '../world/data';
import { CARS, type CarSpec, type CarType } from './carspec';
import { CarModel, RIDE, SAG } from './carmodel';
import { Car } from './car';
import type { Mover, View, Walker } from './crowd';
import { Figure } from './figure';
import { look, type Look } from './folk';
import { sit } from './gait';
import { RAPIER, type Physics } from './physics';
import { clamp } from './shape';
import type { Actions } from './input';
import type { Sight } from './sight';

/** Nessun comando. */
const REST: Actions = { x: 0, y: 0, lookX: 0, lookY: 0, gas: 0, brake: 0, handbrake: false, run: false, jump: false, use: false, view: false, map: false, pause: false, reset: false, horn: false, time: 0, zoom: 0 };
/** Velocita' di crociera per tipo di strada, m/s. */
const CRUISE: Record<string, number> = { primary: 12.2, secondary: 11, tertiary: 10, residential: 8, unclassified: 8 };
const RANK: Record<string, number> = { primary: 3, secondary: 2, tertiary: 2 };
/** Tratto percorribile in un verso solo. `off`: distanza della corsia dalla mezzeria, a destra. */
export interface Lane { a: number; b: number; ax: number; az: number; ex: number; ez: number; len: number; off: number; cruise: number; rank: number; back: number; next: number[] }
export interface Knot { x: number; z: number; /** vie che ci arrivano */ ways: number }

/**
 * Rete delle corsie dalle vie della mappa, con i sensi unici. Restano solo i tratti da cui si puo' proseguire per sempre
 * senza inversioni: nessuna auto finisce in un vicolo cieco o al bordo della zona.
 */
export function network(roads: readonly Road[], closed: (x: number, z: number) => boolean) {
  const knots: Knot[] = [], at = new Map<string, number>(), lanes: Lane[] = [], out: number[][] = [], near: Set<number>[] = [];
  const knot = ([x, z]: readonly [number, number]) => { const k = `${x.toFixed(1)}_${z.toFixed(1)}`; let i = at.get(k); if (i === undefined) { i = knots.push({ x, z, ways: 0 }) - 1; at.set(k, i); out.push([]); near.push(new Set()); } return i; };
  for (const r of roads) if (!r.u && r.k in CRUISE && r.w >= 3) for (let i = 1; i < r.p.length; i++) {
    const p = r.p[i - 1], q = r.p[i], len = Math.hypot(q[0] - p[0], q[1] - p[1]); if (len < 0.2 || closed(...p) || closed(...q)) continue;
    const a = knot(p), b = knot(q), both = r.o !== 'yes' && r.o !== '-1', make = (a: number, b: number) => { const A = knots[a], B = knots[b]; out[a].push(lanes.length); return lanes.push({ a, b, ax: A.x, az: A.z, ex: (B.x - A.x) / len, ez: (B.z - A.z) / len, len, off: both ? Math.max(1.05, r.w / 4) : 0, cruise: CRUISE[r.k], rank: RANK[r.k] ?? 1, back: -1, next: [] }) - 1; };
    near[a].add(b); near[b].add(a);
    if (both) { const f = make(a, b), g = make(b, a); lanes[f].back = g; lanes[g].back = f; } else if (r.o === '-1') make(b, a); else make(a, b);
  }
  knots.forEach((k, i) => { k.ways = near[i].size; });
  /** Toglie i tratti chiusi e quelli che portano solo li'. */
  const prune = (shut: ReadonlySet<number>) => {
    const dead = new Set(shut); let again = true;
    while (again) { again = false; lanes.forEach((l, i) => { if (dead.has(i)) return; l.next = out[l.b].filter((n) => n !== l.back && !dead.has(n) && l.ex * lanes[n].ex + l.ez * lanes[n].ez > -0.45); if (!l.next.length) { dead.add(i); again = true; } }); }
    return lanes.map((_, i) => i).filter((i) => !dead.has(i));
  };
  return { knots, lanes, prune };
}

export interface Unit extends Mover { type: CarType; spec: CarSpec; model: CarModel; body: RAPIER.RigidBody; collider: RAPIER.Collider; position: THREE.Vector3; yaw: number; speed: number; path: number[]; s: number; steer: number; tilt: number; roll: number; spin: number[]; stuck: number; horn: number; claim: number; live: boolean; driver: Figure | null; beam: THREE.Mesh; /** auto vera, con sospensioni e peso, dopo che qualcuno l'ha urtata */ car: Car | null; calm: number; /** corsia verso cui sta manovrando dopo un urto, e da quanto */ home: number; tried: number; back: number }
interface Block { x: number; z: number; r: number; v: number; ux: number; uz: number; unit: Unit | null; solid: boolean }

/** Alone dei fari sull'asfalto: un velo chiaro davanti all'auto, senza luci vere. */
export const POOL = (() => { const n = 64, d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = (x / (n - 1)) * 2 - 1, v = y / (n - 1), w = 0.28 + v * 0.72; d.set([255, 238, 205, 255 * Math.max(0, 1 - (u / w) ** 2) ** 1.5 * Math.sin(Math.min(1, v * 6) * Math.PI / 2) * (1 - v) ** 2.2], (y * n + x) * 4); } const t = new THREE.DataTexture(d, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; })();

/** Traffico leggero: poche auto che girano sulle strade vere, tengono la destra, danno la precedenza e si fermano per chiunque. */
export class Traffic {
  readonly group = new THREE.Group();
  readonly units: Unit[] = [];
  limit = 0;
  /** Altre persone davanti a cui fermarsi, in piedi o a terra. */
  posts: readonly { pos: THREE.Vector3; speed: number }[] = [];
  /** L'autobus: si cede il passo a tutto lo spazio che sta per occupare. */
  bus: { mover: Mover; sweep: () => { x: number; z: number; yaw: number }[] } | null = null;
  /** Un'auto ferma da troppo dietro a chi gioca suona: distanza e lato. */
  onHorn: (x: number, z: number) => void = () => {};
  readonly net: ReturnType<typeof network>;
  private open: number[] = []; private ready = false;
  private readonly r = random(311); private readonly beamMat = new THREE.MeshBasicMaterial({ map: POOL, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  constructor(private readonly ph: Physics, roads: readonly Road[], private readonly height: (x: number, z: number) => number, closed: (x: number, z: number) => boolean, private readonly sight: Sight) { this.net = network(roads, closed); }

  /** Prova ogni corsia con la sagoma di un'auto: dove c'e' qualcosa si sposta di poco, altrimenti non si passa. */
  survey(coach: readonly { x: number; z: number; yaw: number }[] = []) {
    const box = new RAPIER.Cuboid(0.9, 0.35, 1.7), shut = new Set<number>(), { lanes } = this.net;
    lanes.forEach((l, i) => {
      const q = { x: 0, y: Math.sin(Math.atan2(-l.ex, -l.ez) / 2), z: 0, w: Math.cos(Math.atan2(-l.ex, -l.ez) / 2) }, n = Math.max(1, Math.ceil(l.len / 2.5));
      const clear = (off: number) => { let h = NaN; for (let k = 0; k <= n; k++) { const s = l.len * k / n, x = l.ax + l.ex * s - l.ez * off, z = l.az + l.ez * s + l.ex * off, y = this.height(x, z); if (Math.abs(y - h) > 0.9 || this.ph.world.intersectionWithShape({ x, y: y + 1.05, z }, q, box, RAPIER.QueryFilterFlags.EXCLUDE_DYNAMIC | RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC)) return false; h = y; } return true; };
      const off = [0, -0.35, 0.35, -0.7, 0.7].map((d) => l.off + d).find((o) => (l.back < 0 || o >= 0.95) && clear(o)); if (off === undefined) { shut.add(i); return; } l.off = off;
      // dove l'autobus riempie la strada e viene incontro, le auto girano da un'altra parte
      if (coach.length && l.len > 6) { let bad = 0; const m = Math.ceil(l.len / 3); for (let k = 0; k <= m; k++) { const s = l.len * k / m, x = l.ax + l.ex * s - l.ez * off, z = l.az + l.ez * s + l.ex * off; if (coach.some((p) => Math.abs(p.x - x) < 3 && Math.abs(p.z - z) < 3 && -Math.sin(p.yaw) * l.ex - Math.cos(p.yaw) * l.ez < -0.7 && Math.abs(-(p.x - x) * l.ez + (p.z - z) * l.ex) < 2.3)) bad++; } if (bad > (m + 1) * 0.6) { shut.add(i); this.narrow.push(i); } }
    });
    this.open = this.net.prune(shut); this.ready = true;
  }
  /** Tratti lasciati all'autobus. */
  readonly narrow: number[] = [];
  /** Toglie un'auto che blocca l'autobus, se nessuno la vede. */
  yield(u: Unit) { if (u.car || this.sight.sees(u.position.x, u.position.y + 1, u.position.z, 2.4)) return false; this.drop(u); return true; }
  /** Metri di corsie percorribili. */
  get length() { return this.open.reduce((s, i) => s + this.net.lanes[i].len, 0); }

  async load(names: readonly string[]) {
    const types: CarType[] = ['compatta', 'berlina', 'suv', 'utilitaria', 'furgone', 'compatta', 'berlina', 'suv', 'supercar', 'compatta'], looks: Look[] = await Promise.all(names.map(look));
    const pool = new THREE.PlaneGeometry(6.4, 13).rotateX(-Math.PI / 2).translate(0, 0, -6.5);
    types.forEach((type, i) => {
      const spec = CARS[type] as CarSpec, model = new CarModel(type, i * 3 + 1), h = spec.half, body = this.ph.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -60 - i * 5, 0));
      const collider = this.ph.world.createCollider(RAPIER.ColliderDesc.roundCuboid(h.x - 0.1, (h.y1 + 0.35 - h.y0) / 2 - 0.1, h.z - 0.1, 0.1).setTranslation(0, (h.y0 + h.y1 + 0.35) / 2 - RIDE, 0).setFriction(0.2), body); collider.setEnabled(false); this.ph.pass(collider);
      const driver = new Figure(looks[i % looks.length]); model.driver.add(driver.g); if (h.x < 0.7) driver.g.scale.setScalar(0.88); sit(driver, 0, spec.cabin.y < 0.2 ? 1 : spec.seat[1] < 0.4 ? 0.35 : 0, spec.floor - spec.seat[1]);
      const beam = new THREE.Mesh(pool, this.beamMat); beam.position.set(0, 0.06 - RIDE, -h.z); beam.renderOrder = 1; model.group.add(beam); model.group.visible = false; model.group.rotation.order = 'YXZ'; this.group.add(model.group);
      this.units.push({ type, spec, model, body, collider, position: new THREE.Vector3(), yaw: 0, speed: 0, path: [], s: 0, steer: 0, tilt: 0, roll: 0, spin: [0, 0, 0, 0], stuck: 0, horn: 0, claim: -1, live: false, driver, beam, mild: true, car: null, calm: 0, home: -1, tried: 0, back: 0 });
    });
  }

  private point(u: Unit, d: number, out: { x: number; z: number; ex: number; ez: number }) {
    let s = u.s + d, k = 0; const { lanes } = this.net; while (k < u.path.length - 1 && s > lanes[u.path[k]].len) { s -= lanes[u.path[k]].len; k++; }
    const l = lanes[u.path[k]]; s = Math.min(s, l.len); out.x = l.ax + l.ex * s - l.ez * l.off; out.z = l.az + l.ez * s + l.ex * l.off; out.ex = l.ex; out.ez = l.ez; return out;
  }
  private extend(u: Unit) {
    const { lanes } = this.net; let len = -u.s; for (const i of u.path) len += lanes[i].len;
    while (len < 60) { const l = lanes[u.path.at(-1)!], w = l.next.map((n) => (0.12 + Math.max(0, l.ex * lanes[n].ex + l.ez * lanes[n].ez)) * lanes[n].rank); let k = this.r() * w.reduce((a, b) => a + b, 0), to = l.next[0]; for (let i = 0; i < w.length; i++) { k -= w[i]; if (k <= 0) { to = l.next[i]; break; } } u.path.push(to); len += lanes[to].len; }
  }
  /** Auto urtate: chi muove la fisica le fa avanzare come quelle vere. */
  readonly wrecks: Car[] = [];
  /** Un'auto del traffico sta per essere colpita: smette di seguire la corsia e diventa un'auto vera, con il suo peso e la sua velocita'. */
  loosen(u: Unit) {
    if (u.car) { u.car.start(); return; }
    u.collider.setEnabled(false); u.body.setTranslation({ x: 0, y: -60, z: 0 }, true);
    const { x, y, z } = u.position, H = this.height, up = new THREE.Vector3(H(x - 1, z) - H(x + 1, z), 2, H(x, z - 1) - H(x, z + 1)).normalize(), c = u.car = new Car(this.ph, x, y, z, u.yaw, up, 0, u.type, u.model);
    c.start(); c.body.setLinvel({ x: -Math.sin(u.yaw) * u.speed, y: 0, z: -Math.cos(u.yaw) * u.speed }, true); u.claim = u.home = -1; u.calm = u.tried = u.back = 0; this.wrecks.push(c);
  }
  private tidy(u: Unit) { if (!u.car) return; this.wrecks.splice(this.wrecks.indexOf(u.car), 1); u.car.remove(true); u.car = null; }
  /** Dopo l'urto: chi guida aspetta un momento, poi riprende la corsia se e' ancora sulle ruote e girato dalla parte giusta. */
  private recover(u: Unit, dt: number) {
    const c = u.car!; u.position.set(c.position.x, c.position.y - RIDE, c.position.z); u.yaw = c.yaw; u.speed = Math.abs(c.speed);
    u.calm = u.speed < 0.2 ? u.calm + dt : u.home < 0 ? 0 : u.calm; if (u.calm < 3) return;
    const { lanes } = this.net, fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw), upright = new THREE.Vector3(0, 1, 0).applyQuaternion(c.group.quaternion).y > 0.9; let best = 0.75, to = -1;
    if (upright) for (const i of this.open) {
      const l = lanes[i], s = (u.position.x - l.ax) * l.ex + (u.position.z - l.az) * l.ez, off = Math.abs(-(u.position.x - l.ax) * l.ez + (u.position.z - l.az) * l.ex - l.off);
      if (s >= 0 && s <= l.len && l.ex * fx + l.ez * fz > 0.95 && off < best) { best = off; to = i; }
    }
    if (to >= 0) { const l = lanes[to]; this.tidy(u); u.path = [to]; u.s = (u.position.x - l.ax) * l.ex + (u.position.z - l.az) * l.ez; u.stuck = u.tilt = u.roll = u.steer = 0; u.home = -1; u.collider.setEnabled(true); this.extend(u); return; }
    // di traverso o fuori corsia: si sceglie la corsia piu' comoda e ci si torna guidando
    if (upright && u.home < 0 && u.tried < 30) { let cost = 11; for (const i of this.open) { const l = lanes[i], s = clamp((u.position.x - l.ax) * l.ex + (u.position.z - l.az) * l.ez, 0, l.len), k = Math.hypot(l.ax + l.ex * s - l.ez * l.off - u.position.x, l.az + l.ez * s + l.ex * l.off - u.position.z) + 3.5 * (1 - l.ex * fx - l.ez * fz); if (k < cost) { cost = k; u.home = i; } } if (u.home >= 0) c.start(); }
    if (u.home >= 0) { u.tried += dt; if (u.tried > 30) u.home = -1; }
    if (u.home < 0 && u.calm > 6 && !this.sight.sees(u.position.x, u.position.y + 1, u.position.z, 2.4)) this.drop(u);
  }
  /** Comandi di chi manovra per tornare in corsia: piano, con la retromarcia quando davanti e' chiuso o l'angolo e' troppo. */
  helm(c: Car, dt: number): Actions | null {
    const u = this.units.find((k) => k.car === c); if (!u || u.home < 0) return null;
    const l = this.net.lanes[u.home], p = c.position, s = (p.x - l.ax) * l.ex + (p.z - l.az) * l.ez + 6.5, tx = l.ax + l.ex * s - l.ez * l.off - p.x, tz = l.az + l.ez * s + l.ex * l.off - p.z, e = Math.atan2(-tx, -tz) - c.yaw, err = Math.atan2(Math.sin(e), Math.cos(e));
    const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), clear = (k: number, far: number) => { for (const w of [-0.6, 0.6]) if (this.ph.ray({ x: p.x - fz * w, y: p.y + 0.1, z: p.z + fx * w }, { x: fx * k, y: 0, z: fz * k }, u.spec.half.z + far, c.body) !== null) return false; return true; };
    u.back = Math.max(0, u.back - dt); if (u.back <= 0 && (Math.abs(err) > 1.15 || !clear(1, 1.4)) && clear(-1, 1.2)) u.back = 1.7;
    const rev = u.back > 0, go = Math.abs(c.speed) < 2.4, shut = rev ? !clear(-1, 0.7) : !clear(1, 1); if (rev && shut) u.back = 0;
    return { ...REST, x: clamp(-err * 1.7 * (rev ? -1 : 1), -1, 1), gas: rev || shut || !go ? 0 : 0.35, brake: rev && !shut && go ? 0.45 : 0, handbrake: shut };
  }
  private drop(u: Unit) { this.tidy(u); u.model.mend(); u.live = false; u.home = -1; u.claim = -1; u.model.group.visible = false; u.collider.setEnabled(false); u.body.setTranslation({ x: 0, y: -60, z: 0 }, true); }
  clear() { this.units.forEach((u) => this.drop(u)); }

  private enter(u: Unit, v: View, first: boolean) {
    const { lanes } = this.net;
    for (let t = 0; t < 14; t++) {
      const i = this.open[Math.floor(this.r() * this.open.length)], l = lanes[i]; if (!l) return; const s = l.len * this.r(), x = l.ax + l.ex * s - l.ez * l.off, z = l.az + l.ez * s + l.ex * l.off, d = Math.hypot(x - v.x, z - v.z);
      if (d < (first ? 30 : 55) || d > 190 || this.units.some((o) => o.live && Math.hypot(o.position.x - x, o.position.z - z) < 16) || v.cars.some((c) => Math.hypot(c.position.x - x, c.position.z - z) < 10) || (this.bus && Math.hypot(this.bus.mover.position.x - x, this.bus.mover.position.z - z) < 24)) continue;
      const y = this.height(x, z); if (!first && this.sight.sees(x, y + 1, z, 2.4)) continue;
      Object.assign(u, { path: [i], s, live: true, speed: l.cruise * 0.7, yaw: Math.atan2(-l.ex, -l.ez), stuck: 0, horn: 0, claim: -1, steer: 0, tilt: 0, roll: 0 }); u.position.set(x, y, z); this.extend(u); u.collider.setEnabled(true); u.body.setTranslation({ x, y: y + RIDE, z }, true); return;
    }
  }

  /** Tutte le auto in circolazione, per chi controlla i contatti. */
  get live() { return this.units.filter((u) => u.live); }

  update(dt: number, v: View, walkers: readonly Walker[], riders: readonly { pos: THREE.Vector3; yaw: number; speed: number; live: boolean }[], night: number, fresh = false) {
    if (!this.ready || !this.units.length) return;
    this.beamMat.opacity = night * 0.42;
    const max = Math.min(this.limit, this.units.length); let live = 0;
    for (const u of this.units) if (u.live) { const d = Math.hypot(u.position.x - v.x, u.position.z - v.z); live++; if (d > 240 || this.limit === 0 || (live > max && !this.sight.sees(u.position.x, u.position.y + 1, u.position.z, 2.4))) { this.drop(u); live--; } }
    if (dt > 0) for (const u of this.units) if (u.live && u.car) this.recover(u, dt);
    if (dt > 0) for (const u of this.units) { if (live >= max) break; if (!u.live) { this.enter(u, v, fresh); if (u.live) live++; if (!fresh) break; } }
    if (dt > 0) {
      const h = Math.min(dt, 0.1), on = this.units.filter((u) => u.live).sort((a, b) => this.net.lanes[b.path[0]].rank - this.net.lanes[a.path[0]].rank), blocks = this.blocks(v, walkers, riders, on);
      for (const u of on) if (!u.car) this.go(u, h, blocks, on, v);
    }
    for (const u of this.units) if (u.live) { if (u.car) { u.model.group.visible = true; u.beam.visible = night > 0.15; } else this.show(u, night); }
  }

  /** Tutto cio' davanti a cui ci si ferma, come cerchi a terra. */
  private blocks(v: View, walkers: readonly Walker[], riders: readonly { pos: THREE.Vector3; yaw: number; speed: number; live: boolean }[], on: readonly Unit[]) {
    const out: Block[] = [], add = (x: number, z: number, r: number, yaw: number, speed: number, unit: Unit | null = null, solid = false) => out.push({ x, z, r, v: speed, ux: -Math.sin(yaw), uz: -Math.cos(yaw), unit, solid });
    const long = (c: Mover, unit: Unit | null) => { const l = c.spec.half.z - 0.9; for (const k of [-l, 0, l]) add(c.position.x - Math.sin(c.yaw) * k, c.position.z - Math.cos(c.yaw) * k, 0.95, c.yaw, c.speed, unit, true); };
    for (const u of on) long(u, u);
    if (this.bus) { const { mover: m } = this.bus, h = m.spec.half; for (let k = 0.9 - h.z; k < h.z; k += 1.6) add(m.position.x - Math.sin(m.yaw) * k, m.position.z - Math.cos(m.yaw) * k, h.x, m.yaw, m.speed, null, true); for (const p of this.bus.sweep()) for (const k of [-3, 0, 3, 5]) add(p.x - Math.sin(p.yaw) * k, p.z - Math.cos(p.yaw) * k, h.x - 0.1, p.yaw, m.speed, null, true); }
    for (const c of v.cars) { long(c, null); if (Math.abs(c.speed) > 2) for (const t of [0.6, 1.2]) add(c.position.x - Math.sin(c.yaw) * c.speed * t, c.position.z - Math.cos(c.yaw) * c.speed * t, 1, c.yaw, c.speed); }
    if (v.player?.model.g.visible) { const p = v.player; add(p.pos.x, p.pos.z, 0.5, p.yaw, 0); }
    // chi aspetta sul bordo conta come se fosse gia' sulle strisce: lo si lascia passare
    for (const w of walkers) { if (w.seat) continue; const ahead = w.mood === 'aspetta' ? 2.4 : w.speed * 0.9; add(w.pos.x, w.pos.z, 0.35, w.yaw, 0); if (ahead > 0.3) add(w.pos.x - Math.sin(w.yaw) * ahead, w.pos.z - Math.cos(w.yaw) * ahead, 0.35, w.yaw, 0); }
    for (const p of this.posts) add(p.pos.x, p.pos.z, 0.45, 0, 0);
    for (const b of riders) if (b.live) add(b.pos.x, b.pos.z, 0.5, b.yaw, b.speed);
    return out;
  }

  private readonly a = { x: 0, z: 0, ex: 0, ez: 0 };
  private go(u: Unit, dt: number, blocks: readonly Block[], on: readonly Unit[], v: View) {
    const { lanes, knots } = this.net, a = this.a, here = lanes[u.path[0]]; let want = here.cruise;
    // curve: si arriva gia' piano, quanto basta per tre metri al secondo quadrato di fianco
    const reach = 7 + u.speed * 1.3 + u.speed * u.speed / 5; let far = here.len - u.s;
    for (let k = 1; k < u.path.length && far < reach + 8; k++) {
      let turn = 0, span = 0; for (let j = k; j < u.path.length && span < 9; j++) { const p = lanes[u.path[j - 1]], q = lanes[u.path[j]]; turn += Math.atan2(p.ex * q.ez - p.ez * q.ex, p.ex * q.ex + p.ez * q.ez); span += q.len; }
      if (Math.abs(turn) > 0.12) want = Math.min(want, Math.sqrt(3 * 9 / Math.abs(turn) + 4.4 * Math.max(0, far - 3)));
      const l = lanes[u.path[k]]; want = Math.min(want, Math.sqrt(l.cruise ** 2 + 4.4 * Math.max(0, far)));
      // incroci: uno alla volta, prima chi viene dalla strada piu' importante
      const n = knots[l.a];
      if (n.ways > 2 && far < reach && u.claim !== l.a) {
        const held = on.some((o) => o !== u && o.claim >= 0 && Math.hypot(knots[o.claim].x - n.x, knots[o.claim].z - n.z) < 11 && !(lanes[o.path[0]].b === here.b && o.path[1] === u.path[1])), you = far > 5 && v.cars.some((c) => { const dx = n.x - c.position.x, dz = n.z - c.position.z, d = Math.hypot(dx, dz); return Math.abs(c.speed) > 1.5 && d < 20 && d > 2 && (-Math.sin(c.yaw) * dx - Math.cos(c.yaw) * dz) / d * Math.sign(c.speed) > 0.5 && (-Math.sin(c.yaw) * here.ex - Math.cos(c.yaw) * here.ez) < 0.7; });
        if (!held && !you) { if (u.claim < 0 || Math.hypot(knots[u.claim].x - u.position.x, knots[u.claim].z - u.position.z) > 9) u.claim = l.a; }
        else if (far > 2.5) want = Math.min(want, Math.sqrt(6 * Math.max(0, far - 7)));
      }
      far += l.len;
    }
    if (u.claim >= 0) { const n = knots[u.claim], dx = n.x - u.position.x, dz = n.z - u.position.z; if (Math.hypot(dx, dz) > 9 && -Math.sin(u.yaw) * dx - Math.cos(u.yaw) * dz < 0) u.claim = -1; }

    // ostacoli lungo il percorso vero, non in linea retta: in curva non ci si ferma per chi sta sul marciapiede di fronte
    const nose = u.spec.half.z, half = u.spec.half.x, near = blocks.filter((b) => b.unit !== u && Math.hypot(b.x - u.position.x, b.z - u.position.z) < reach + 8); let by: Block | null = null;
    // subito davanti al muso conta lo spazio vero, qualunque sia il percorso
    for (const b of near) { const x = b.x - u.position.x, z = b.z - u.position.z, along = x * -Math.sin(u.yaw) + z * -Math.cos(u.yaw), side = Math.abs(x * Math.cos(u.yaw) - z * Math.sin(u.yaw)); if (along > 0 && along < nose + b.r + 0.7 && side < half + b.r * 0.6) { want = 0; by = b; } }
    if (near.length) for (let d = 1; d < reach + 4 && !by; d += 1.4) {
      this.point(u, d, a);
      for (const b of near) {
        const face = b.ux * a.ex + b.uz * a.ez, wide = half + b.r + (b.solid ? (face < -0.3 ? -0.15 : 0.2) : 0.25); if (Math.hypot(b.x - a.x, b.z - a.z) > wide) continue;
        if ((b.x - u.position.x) * -Math.sin(u.yaw) + (b.z - u.position.z) * -Math.cos(u.yaw) < 0) continue;
        const gap = d - nose - 1.3 - b.r * 0.5, along = Math.max(0, b.v * face); want = Math.min(want, gap <= 0 ? 0 : Math.sqrt(6 * gap + along * along)); by = b; break;
      }
    }
    u.speed += clamp(want - u.speed, -(want < 0.1 ? 7.5 : 5) * dt, 2.1 * dt); if (u.speed < 0.05 && want < 0.3) u.speed = 0;
    // fermi da molto: un colpo di clacson a chi gioca; se nessuno guarda, l'auto riparte altrove
    u.stuck = u.speed < 0.3 ? u.stuck + dt : 0; u.horn -= dt;
    const mine = by && !by.unit && (v.player?.model.g.visible ? Math.hypot(by.x - v.player.pos.x, by.z - v.player.pos.z) < 0.1 : v.cars.some((c) => Math.hypot(c.position.x - by!.x, c.position.z - by!.z) < 3));
    if (u.stuck > 4 && mine && u.horn < 0) { u.horn = 7 + this.r() * 6; this.onHorn(u.position.x, u.position.z); }
    if (u.stuck > 14 && !this.sight.sees(u.position.x, u.position.y + 1, u.position.z, 2.4)) { this.drop(u); return; }

    // si insegue un punto sulla corsia: sterzo dolce, niente scatti agli spigoli della mappa
    const lead = 3.6 + u.speed * 0.42; this.point(u, lead, a);
    const dx = a.x - u.position.x, dz = a.z - u.position.z, off = Math.atan2(-dx, -dz) - u.yaw, bend = clamp(2 * Math.sin(Math.atan2(Math.sin(off), Math.cos(off))) / Math.max(2.5, Math.hypot(dx, dz)), -0.2, 0.2);
    u.yaw += bend * u.speed * dt; const steer = Math.atan(bend * (u.spec.rear - u.spec.front)); u.steer += (steer - u.steer) * (1 - Math.exp(-dt * 8));
    const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw); u.position.x += fx * u.speed * dt; u.position.z += fz * u.speed * dt;
    let l = lanes[u.path[0]]; u.s = (u.position.x - l.ax) * l.ex + (u.position.z - l.az) * l.ez;
    // si cambia tratto sulla bisettrice dell'angolo: negli angoli stretti la proiezione da sola arriverebbe tardi
    while (u.path.length > 1) {
      const n = lanes[u.path[1]], o = Math.min(l.off, n.off), x = n.ax - (l.ez + n.ez) * o / 2, z = n.az + (l.ex + n.ex) * o / 2;
      if (u.s < l.len && ((u.position.x - x) * (l.ex + n.ex) + (u.position.z - z) * (l.ez + n.ez) < 0 || u.s < l.len - 6)) break;
      u.path.shift(); l = n; u.s = Math.max(0, (u.position.x - l.ax) * l.ex + (u.position.z - l.az) * l.ez);
    }
    this.extend(u);
    const f = u.spec.rear, t = u.spec.track, H = this.height, p = u.position, front = H(p.x + fx * f, p.z + fz * f), back = H(p.x - fx * f, p.z - fz * f), right = H(p.x - fz * t, p.z + fx * t), left = H(p.x + fz * t, p.z - fx * t), k = 1 - Math.exp(-dt * 10);
    p.y += ((front + back + left + right) / 4 - p.y) * k; u.tilt += (Math.atan2(front - back, 2 * f) - u.tilt) * k; u.roll += (clamp(Math.atan2(right - left, 2 * t), -0.2, 0.2) - bend * u.speed * u.speed * 0.004 - u.roll) * k;
    for (let i = 0; i < 4; i++) u.spin[i] += u.speed * dt / u.spec.radius;
  }

  private show(u: Unit, night: number) {
    const g = u.model.group; g.visible = true; g.position.set(u.position.x, u.position.y + RIDE, u.position.z); g.rotation.set(u.tilt, u.yaw, u.roll); u.beam.visible = night > 0.15;
    const w = u.speed / u.spec.radius; u.model.pose(u.spin, [w, w, w, w], [SAG, SAG, SAG, SAG], u.steer, u.spec.radius); u.model.light(night > 0.15 ? 5 : 1.6, u.speed < 0.4 ? 4 : night > 0.15 ? 1.3 : 0.12);
    u.body.setNextKinematicTranslation(g.position); u.body.setNextKinematicRotation(g.quaternion);
  }
  /** Auto in moto piu' vicina a chi ascolta. */
  passing(eye: THREE.Vector3, right: THREE.Vector3) {
    let best: { d: number; v: number; side: number } | null = null;
    for (const u of this.units) if (u.live && u.speed > 0.5) { const dx = u.position.x - eye.x, dz = u.position.z - eye.z, d = Math.hypot(dx, dz); if (d < 60 && (!best || d < best.d)) best = { d, v: u.speed, side: (dx * right.x + dz * right.z) / Math.max(1, d) }; }
    return best;
  }
}
