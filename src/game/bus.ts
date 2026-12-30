import * as THREE from 'three';
import { reachOf, touch, type Print } from './bumps';
import { GHOST, kit, SHADE, type Kit } from './carmodel';
import type { Mover } from './crowd';
import { Figure } from './figure';
import { look } from './folk';
import { sit } from './gait';
import data from './linea1.json';
import { RAPIER, type Physics } from './physics';
import { COACH, Route, type Pose, type Track } from './route';
import { clamp, smooth } from './shape';
import { POOL } from './traffic';
import { coachwork } from './vehicle';

/** Chi sta attorno all'autobus: veicoli con il loro ingombro, persone e bici come cerchi. */
export interface Around { cars: readonly { print: Print; vx: number; vz: number; /** auto del traffico: se nessuno guarda si puo' togliere */ clear?: () => boolean }[]; people: readonly { x: number; z: number; r: number }[] }
export type BusPhase = 'corsa' | 'fermata' | 'capolinea';
/** Tempi alla fermata, in secondi: attesa prima di aprire, durata di apertura e chiusura. */
const WAIT = 0.7, SLIDE = 1.4;
/** Blu della livrea, senza marchi. */
const LIVERY = 0x1d5fae;
/** Porte a destra: da dove a dove, e verso in cui scorre l'anta. */
const LEAVES = [[-5.36, -4.77, 1], [-0.99, -0.38, -1], [-0.38, 0.23, 1]] as const;

/** Assi delle ruote. */
const AXLES = [-3.15, 2.85];

/** Il modello e' simmetrico e ha le porte anche a sinistra: sotto i finestrini le copre un pannello con la stessa livrea. */
function flank() {
  const pos: number[] = [], col: number[] = [], mat: number[] = [], idx: number[] = [], COLS = 8, BLUE = [1, 1, 1, 1], SKY = [0.12, 0.34, 0.6, 1], IVORY = [0.9, 0.89, 0.86, 1];
  // dove passa la riga chiara: in piano fino a meta', poi sale verso la coda
  const line = (z: number) => 1.02 + Math.max(0, z + 2) * 0.024;
  for (const [z0, z1] of [[-5.37, -4.74], [-1.02, 0.26]]) for (const [a, b, c] of [[null, 0, BLUE], [0, 0.02, IVORY], [0.02, 0.07, SKY], [0.07, null, IVORY]] as const) for (let r = 0, base = pos.length / 3, rows = 6; r <= rows; r++) for (let k = 0; k <= COLS; k++) {
    const z = z0 + (z1 - z0) * k / COLS, lo = a === null ? 0.44 : line(z) + a, hi = b === null ? 1.43 : line(z) + b, y = lo + (hi - lo) * r / rows, w = y < 0.85 ? 1.255 - (0.85 - y) * 0.078 : 1.255 + Math.min(1, (y - 0.85) / 0.45) * 0.005;
    pos.push(-(w - Math.max(0, -4.6 - z) * 0.057 + 0.012), y, z); col.push(...c); mat.push(1, 0.3, 0, c === BLUE ? 1 / 12.75 : 0); if (r < rows && k < COLS) { const p = base + r * (COLS + 1) + k, q = p + COLS + 1; idx.push(p, p + 1, q, p + 1, q + 1, q); }
  }
  const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); o.setAttribute('_col', new THREE.Float32BufferAttribute(col, 4)); o.setAttribute('_mat', new THREE.Float32BufferAttribute(mat, 4)); o.setIndex(idx); o.computeVertexNormals(); return o;
}

/** Separa le ante delle porte e l'interno dal resto: stessi vertici, indici diversi. */
function carve(g: THREE.BufferGeometry) {
  const idx = g.index!, p = g.getAttribute('position'), rest: number[] = [], inner: number[] = [], doors: number[][] = LEAVES.map(() => []);
  for (let i = 0; i < idx.count; i += 3) {
    const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)], x = (p.getX(t[0]) + p.getX(t[1]) + p.getX(t[2])) / 3, y = (p.getY(t[0]) + p.getY(t[1]) + p.getY(t[2])) / 3, z = (p.getZ(t[0]) + p.getZ(t[1]) + p.getZ(t[2])) / 3;
    const k = x > 1.08 && y > 0.49 && y < 2.52 ? LEAVES.findIndex(([a, b]) => z > a && z < b) : -1; const arch = Math.abs(x) > 0.7 && AXLES.some((a) => Math.abs(Math.hypot(y - 0.48, z - a) - 0.57) < 0.07); // il bordo dei passaruota sta fuori: non si illumina
    if (Math.abs(x) > 0.7 && Math.abs(x) < 1.17 && y > 0.6 && AXLES.some((a) => Math.hypot(y - 0.48, z - a) < 0.545)) continue; // i sedili spuntavano nel vano delle ruote
    (k >= 0 ? doors[k] : !arch && Math.abs(x) < 1.17 && y > 0.48 && y < 2.86 && z > -5.35 && z < 5.55 ? inner : rest).push(...t);
  }
  const make = (l: number[]) => { const o = new THREE.BufferGeometry(); for (const n of Object.keys(g.attributes)) o.setAttribute(n, g.getAttribute(n)); o.setIndex(l); o.boundingSphere = g.boundingSphere; o.boundingBox = g.boundingBox; return o; };
  return { rest: make(rest), inner: make(inner), doors: doors.map(make) };
}

/** Tabella luminosa della destinazione. */
function board(text: string) {
  if (typeof document === 'undefined') return null; const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = 512; c.height = 84;
  g.fillStyle = '#0a0a08'; g.fillRect(0, 0, 512, 84); g.fillStyle = '#ffb02e'; g.textBaseline = 'middle'; g.font = '700 66px Jost, Arial, sans-serif'; g.textAlign = 'left'; g.fillText('1', 26, 45); g.font = '600 56px Jost, Arial, sans-serif'; g.textAlign = 'center'; g.fillText(text, 290, 45, 400);
  g.fillStyle = '#0a0a0866'; for (let x = 0; x < 512; x += 4) g.fillRect(x, 0, 1, 84); for (let y = 0; y < 84; y += 4) g.fillRect(0, y, 512, 1); // punti luminosi
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
}

/** L'autobus della linea 1: uno solo in tutta la citta'. Segue il tracciato vero, si ferma alle fermate, apre le porte e riparte. */
export class Bus implements Mover {
  readonly group = new THREE.Group();
  readonly position = new THREE.Vector3();
  readonly spec = { half: COACH.half };
  readonly mild = true;
  yaw = 0; speed = 0; phase: BusPhase = 'corsa'; s = 0; line = 0;
  /** Porte da 0, chiuse, a 1, aperte. */
  door = 0;
  /** Freccia accesa: -1 sinistra, 0 nessuna, 1 destra, 2 tutte e due. */
  blink = 0;
  /** Secondi fermo dietro un ostacolo, e che cos'e'. */
  stuck = 0; by: 'auto' | 'persona' | null = null;
  /** Fermate servite e corse concluse, per le verifiche. */
  served = 0; trips = 0; brake = 0;
  onAir: (kind: 'apre' | 'chiude' | 'freno') => void = () => {};
  onHorn: () => void = () => {};
  readonly routes: readonly Route[];
  readonly body: RAPIER.RigidBody; readonly collider: RAPIER.Collider;
  private next = 0; private clock = 0; private stay = 8; private acc = 0; private gap = Infinity; private tick = 0; private calm = 0; private horn = 0; private spin = 0; private nod = 0; private lean = 0; private leanV = 0; private time = 0;
  private readonly now: Pose; private readonly from = { p: new THREE.Vector3(), yaw: 0, pitch: 0 };
  private readonly wheels: { hub: THREE.Group; roll: THREE.Group; front: boolean }[] = []; private readonly leaves: THREE.Object3D[][] = LEAVES.map(() => []);
  private readonly lamps = { value: new THREE.Vector2(1.6, 0.12) }; private readonly cabin = new THREE.Group(); private amber: THREE.Mesh[] = []; private signs: (THREE.Material | null)[] = []; private sign: THREE.Mesh | null = null; private wheel: THREE.Mesh | null = null;
  private readonly saloon = coachwork({ lamps: this.lamps });
  private readonly strip = new THREE.MeshBasicMaterial({ color: 0x9a9a92 }); private readonly beam = new THREE.Mesh(new THREE.PlaneGeometry(7, 15).rotateX(-Math.PI / 2).translate(0, 0, -7.5), new THREE.MeshBasicMaterial({ map: POOL, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));

  constructor(ph: Physics, height: (x: number, z: number) => number, tracks: Record<'losone' | 'gordola', Track> = data as unknown as Record<'losone' | 'gordola', Track>) {
    this.routes = [new Route('Losone', tracks.losone, height), new Route('Gordola', tracks.gordola, height)]; this.group.name = 'autobus'; this.group.rotation.order = 'YXZ';
    this.body = ph.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.collider = ph.world.createCollider(RAPIER.ColliderDesc.roundCuboid(COACH.half.x - 0.12, 1.2, COACH.half.z - 0.12, 0.12).setTranslation(0, 1.74, 0).setFriction(0.25), this.body);
    this.now = this.routes[0].pose(0); this.reset();
  }
  /** Corsa nuova: poco prima della stazione, verso Losone. */
  reset() { this.enter(0, Math.max(0, this.routes[0].stops[0].s - 150)); this.speed = 6; this.served = this.trips = 0; }
  private enter(line: number, s: number) {
    this.line = line; this.s = s; this.next = this.route.stops.findIndex((q) => q.s > s + 2); if (this.next < 0) this.next = this.route.stops.length; this.phase = 'corsa'; this.speed = this.acc = this.door = this.clock = this.stuck = this.calm = this.nod = 0; this.by = null; this.gap = Infinity;
    this.route.pose(s, this.now); this.place(); this.from.p.copy(this.position); this.from.yaw = this.yaw; this.from.pitch = this.now.pitch;
    this.body.setTranslation(this.position, true); this.body.setRotation(this.turned(), true); this.body.setNextKinematicTranslation(this.position); this.body.setNextKinematicRotation(this.turned()); if (this.sign && this.signs[line]) this.sign.material = this.signs[line]!;
  }
  get route() { return this.routes[this.line]; }
  /** Fermata a cui sta o verso cui va. */
  get stop() { return this.route.stops[this.next]?.nome ?? null; }
  private place() { this.position.set(this.now.x, this.now.y, this.now.z); this.yaw = this.now.yaw; }
  private readonly q = new THREE.Quaternion(); private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private turned() { return this.q.setFromEuler(this.e.set(this.now.pitch, this.now.yaw, 0)); }

  /** Vero se il punto sta sulla strada che l'autobus percorre, entro `r` metri dalla carrozza. */
  crosses(x: number, z: number, r: number) { return this.routes.some((o) => o.poses.some((p) => Math.abs(p.x - x) < 8 && Math.abs(p.z - z) < 8 && reachOf({ x: p.x, z: p.z, yaw: p.yaw, hx: COACH.half.x, hz: 1 }, x, z) < r)); }
  /** Spazio che sta per occupare: chi guida nel traffico gli lascia il passo. Vuoto da fermo, e quando e' lui a dover aspettare. */
  sweep(): Print[] { if (this.phase !== 'corsa' || this.stuck > 2.5) return []; const o: Print[] = [], far = 4 + this.speed * 1.8; for (let d = 2; d <= far; d += 2) o.push(this.route.print(this.s + d)); return o; }

  /** Metri liberi davanti, lungo la strada che fara' davvero la carrozza. */
  private look(a: Around) {
    const far = 6 + this.speed * this.speed / 2.6 + this.speed * 0.8, near = a.cars.filter((c) => Math.hypot(c.print.x - this.position.x, c.print.z - this.position.z) < far + 14), people = a.people.filter((p) => Math.hypot(p.x - this.position.x, p.z - this.position.z) < far + 9), fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let blocker: Around['cars'][number] | null = null; this.gap = Infinity; const was = this.by; this.by = null;
    if (near.length || people.length) for (let d = 0.5; d < far && this.gap === Infinity; d += d < 6 ? 0.5 : 1) {
      const p = this.route.print(this.s + d, 0.12);
      for (const c of near) {
        if (!touch(p, c.print, 0.12)) continue;
        // chi viaggia nello stesso verso si segue; chi incrocia si aspetta
        const along = Math.max(0, c.vx * -Math.sin(p.yaw) + c.vz * -Math.cos(p.yaw)); if (along > this.speed + 0.5) continue; this.gap = Math.max(0, d - 1.6) + along * along / 4; this.by = 'auto'; blocker = c; break;
      }
      if (this.gap === Infinity) for (const q of people) { const ahead = (q.x - this.position.x) * fx + (q.z - this.position.z) * fz > 0; if (reachOf(p, q.x, q.z) < q.r + (ahead ? Math.min(0.45, d * 0.05) : -0.15)) { this.gap = Math.max(0, d - 1.4); this.by = 'persona'; break; } }
    }
    if (blocker && this.stuck > 9 && blocker.clear?.()) this.stuck = 0; if (was && !this.by) this.stuck = 0;
  }

  /** Un veicolo l'ha urtato: chi guida si ferma, aspetta e riparte. */
  struck(v: number, side: number) { if (v < 0.8) return; this.calm = Math.max(this.calm, 3 + Math.min(4, v * 0.4)); this.leanV += clamp(v * 0.05, 0, 0.5) * side; }

  /** Un passo della fisica. `seen` dice se chi gioca vede un punto: a fine corsa l'autobus sparisce solo di nascosto. */
  step(dt: number, around: () => Around, seen: (x: number, y: number, z: number) => boolean) {
    this.from.p.copy(this.position); this.from.yaw = this.yaw; this.from.pitch = this.now.pitch; this.time += dt; this.clock += dt; this.calm = Math.max(0, this.calm - dt); this.horn -= dt;
    const r = this.route, hidden = (x: number, z: number) => !seen(x, this.position.y + 1.5, z);
    if (this.phase === 'corsa') {
      if (this.tick++ % 6 === 0) this.look(around());
      const to = r.stops[this.next], end = to ? to.s : r.length, left = end - this.s; let want = Math.min(r.speed(this.s), Math.sqrt(2 * 0.9 * Math.max(0, left - this.speed * 0.3)) + (left > 0.05 ? 0.14 : 0));
      if (this.gap < Infinity) want = Math.min(want, this.gap < 0.15 ? 0 : Math.sqrt(2 * 1.6 * this.gap)); if (this.calm > 0) want = 0;
      const hard = this.gap < this.speed * this.speed / 5 || this.calm > 0, a = clamp((want - this.speed) / 0.3, hard ? -5.5 : -1.7, 1.05 - this.speed * 0.045);
      this.acc += clamp(a - this.acc, -(hard ? 30 : 4) * dt, 2.2 * dt); if (want === 0 && this.speed < 0.12) { this.speed = 0; this.acc = 0; } else this.speed = Math.max(0, this.speed + this.acc * dt);
      if (left < 0.4) this.speed = Math.min(this.speed, 0.03 + left * 2.2);
      this.s = Math.min(r.length, this.s + this.speed * dt); this.stuck = this.speed < 0.15 && (this.by || this.calm > 0) ? this.stuck + dt : 0;
      this.blink = to && left < 32 ? 1 : this.clock < 4 && this.served ? -1 : r.turn[Math.min(r.length, Math.floor(this.s))]; if (this.calm > 0 && this.speed < 0.5) this.blink = 2;
      if (this.stuck > 5 && this.horn < 0 && this.by) { this.horn = 9; this.onHorn(); }
      // un ostacolo che non si muove piu', e nessuno a guardare: si riprende oltre
      if (this.stuck > 45 && this.by && hidden(this.position.x, this.position.z)) { const s = Math.min(this.s + 26, end - 1), p = r.pose(s); if (hidden(p.x, p.z) && s > this.s + 1) { const { served, trips } = this; this.enter(this.line, s); this.served = served; this.trips = trips; return; } }
      if (left < 0.02 || (left < 0.4 && this.speed < 0.02 && !this.by && !this.calm)) { this.speed = this.acc = 0; this.clock = 0; this.phase = to ? 'fermata' : 'capolinea'; this.stay = 7 + (this.served * 37 % 5); if (to) this.onAir('freno'); }
    } else if (this.phase === 'fermata') {
      this.speed = 0; this.blink = 1; const t = this.clock, shut = WAIT + SLIDE + this.stay, was = this.door;
      this.door = smooth(0, 1, (t - WAIT) / SLIDE) * (1 - smooth(0, 1, (t - shut) / SLIDE)); if (was === 0 && this.door > 0) this.onAir('apre'); if (t >= shut && t - dt < shut) this.onAir('chiude');
      if (t > shut + SLIDE + 0.8) { this.door = 0; this.phase = 'corsa'; this.clock = 0; this.served++; this.next++; this.gap = Infinity; this.tick = 0; }
    } else {
      // fuori dalla zona la linea continua: riappare nel verso opposto dopo un po', se nessuno guarda ne' qui ne' la'
      this.speed = 0; this.blink = 0; if (this.clock > 25) { const o = this.routes[1 - this.line].pose(0); if (hidden(this.position.x, this.position.z) && hidden(o.x, o.z)) { const { served } = this; const trips = this.trips + 1; this.enter(1 - this.line, 0); this.trips = trips; this.served = served; return; } }
    }
    this.brake = this.speed < 0.05 || this.acc < -0.35 ? 1 : 0; this.spin += this.speed * dt / 0.48;
    r.pose(this.s, this.now); this.place(); this.body.setNextKinematicTranslation(this.position); this.body.setNextKinematicRotation(this.turned());
    // cassa sulle sospensioni: beccheggia in frenata e si inclina in curva o se la urtano
    this.nod += (clamp(this.acc * 0.0085, -0.03, 0.012) - this.nod) * (1 - Math.exp(-dt * 5)); const roll = clamp(this.now.steer * this.speed * this.speed * 0.0016, -0.03, 0.03) - (this.phase === 'fermata' ? 0.018 * this.door : 0);
    this.leanV += ((roll - this.lean) * 38 - this.leanV * 7) * dt; this.lean += this.leanV * dt;
  }

  async load() {
    const k: Kit = await kit('autobus'), paint = coachwork({ paint: new THREE.Color(LIVERY), lamps: this.lamps }), glass = coachwork({ glass: true, lamps: this.lamps }), lod = new THREE.LOD(), near = new THREE.Group(), shell = this.cabin;
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, cast = false) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; to.add(o); return o; };
    near.add(shell); const solid = carve(k.corpo), panes = carve(k.vetri); add(shell, panes.inner, glass).renderOrder = 2; add(shell, solid.rest, paint); add(shell, solid.inner, this.saloon); add(shell, panes.rest, glass).renderOrder = 2; add(near, k.medio, GHOST, true).receiveShadow = false;
    add(shell, flank(), paint);
    LEAVES.forEach((_, i) => { this.leaves[i].push(add(shell, solid.doors[i], paint), add(shell, panes.doors[i], glass)); this.leaves[i][1].renderOrder = 2; });
    for (const z of k.data.assi) for (const side of [-1, 1]) { const hub = new THREE.Group(), flip = new THREE.Group(), roll = new THREE.Group(); hub.position.set(side * k.data.carreggiata, k.data.raggio, z); flip.rotation.y = side < 0 ? Math.PI : 0; flip.add(roll); hub.add(flip); near.add(hub); add(roll, k.ruota, paint, true); this.wheels.push({ hub, roll, front: z < 0 }); }
    if (k.volante && k.data.volante) { this.wheel = add(shell, k.volante, paint); this.wheel.position.set(...k.data.volante); this.wheel.rotation.order = 'XZY'; this.wheel.rotation.x = -0.9; }
    // chi guida, luci di sala, frecce e destinazione
    const seat = new THREE.Group(), man = new Figure(await look('impiegato'), [new THREE.Color(0x2a3040), new THREE.Color(0x35383f)]); seat.position.set(-0.62, 1.0, -4.72); seat.add(man.g); sit(man, 0, 0, -0.46); shell.add(seat); this.driver = man;
    for (const x of [-0.55, 0.55]) { const o = add(shell, new THREE.BoxGeometry(0.1, 0.02, 9.6), this.strip); o.position.set(x, 2.78, 0.2); o.receiveShadow = false; }
    const lamp = new THREE.MeshBasicMaterial({ color: 0xff8a12, toneMapped: false }), bulb = new THREE.BoxGeometry(0.16, 0.1, 0.03);
    for (const [x, y, z] of [[-1.1, 1.07, 5.79], [1.1, 1.07, 5.79], [-1.13, 0.92, -5.62], [1.13, 0.92, -5.62]]) { const o = add(shell, bulb, lamp); o.position.set(x, y, z); if (z < 0) o.rotation.y = Math.sign(x) * -0.7; o.visible = o.receiveShadow = false; this.amber.push(o); }
    this.signs = [board('Losone'), board('Gordola')]; if (this.signs[0]) { const o = this.sign = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.27).rotateX(0.1).rotateY(Math.PI), this.signs[this.line]!); o.position.set(0, 2.65, -5.73); shell.add(o); }
    const mid = new THREE.Group(), far = new THREE.Group(); add(mid, k.medio, paint, true); add(far, k.lontano, paint, true); lod.addLevel(near, 0); lod.addLevel(mid, 48); lod.addLevel(far, 110);
    this.beam.position.set(0, 0.07, -5.7); this.beam.renderOrder = 1; this.group.add(lod, new THREE.Mesh(new THREE.PlaneGeometry(3.1, 12.3).rotateX(-Math.PI / 2).translate(0, 0.05, 0), SHADE), this.beam);
  }
  private driver: Figure | null = null;

  /** Posa del fotogramma, fra i due ultimi passi della fisica. */
  render(alpha: number, eye: THREE.Vector3, night: number) {
    const g = this.group, a = this.from; g.position.lerpVectors(a.p, this.position, alpha); g.visible = g.position.distanceToSquared(eye) < 330 ** 2; if (!g.visible) return;
    g.rotation.set(a.pitch + (this.now.pitch - a.pitch) * alpha, a.yaw + Math.atan2(Math.sin(this.yaw - a.yaw), Math.cos(this.yaw - a.yaw)) * alpha, 0); this.cabin.rotation.set(this.nod, 0, this.lean); this.driver?.detail(g.position.distanceTo(eye));
    for (const w of this.wheels) { w.hub.rotation.y = w.front ? this.now.steer : 0; w.roll.rotation.x = -this.spin * (w.hub.position.x < 0 ? -1 : 1); } if (this.wheel) this.wheel.rotation.z = this.now.steer * 5;
    // l'anta esce di qualche centimetro, poi scorre lungo la fiancata
    LEAVES.forEach(([z0, z1, k], i) => { const out = smooth(0, 0.25, this.door) * 0.09, run = smooth(0.15, 1, this.door) * (z1 - z0 - 0.02) * k; for (const o of this.leaves[i]) o.position.set(out, 0, run); });
    const lit = this.time * 1.45 % 1 < 0.52; this.amber.forEach((o, i) => { o.visible = lit && (this.blink === 2 || this.blink === (i % 2 ? 1 : -1)); });
    this.lamps.value.set(night > 0.15 ? 5 : 1.6, this.brake ? 4 : night > 0.15 ? 1.3 : 0.12); this.strip.color.setScalar(0.5 + night * 1.1); this.saloon.emissive.setRGB(1, 0.93, 0.8).multiplyScalar(night * 2.4); this.beam.visible = night > 0.15; (this.beam.material as THREE.MeshBasicMaterial).opacity = night * 0.42;
  }
  /** Quanto lavora il motore, da 0 a 1, per il suono. */
  get effort() { return clamp(this.acc > 0.05 ? 0.35 + this.acc * 0.6 : 0.08, 0, 1); }
}
