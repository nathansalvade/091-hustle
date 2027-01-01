import * as THREE from 'three';
import { random } from '../world/detail';
import type { Node } from './paths';
import type { Physics } from './physics';
import type { Player } from './player';
import { Figure, lerpAngle } from './figure';
import { look, type Look } from './folk';
import { bench, gesture, pose, stride, type Gesture, type Motion } from './gait';
import { clamp } from './shape';

/** Aspetti dei passanti con i colori possibili per i due capi tingibili. Tinte spente, come stoffe vere. */
const WOOL = [0x7c2f2b, 0x35506b, 0x66704a, 0x8a7d62, 0x2f5a52, 0xb9b2a2, 0x40434a], TEE = [0xd9d6cc, 0x2b2f36, 0x8c3330, 0x3d5f80, 0x7d8a6a, 0xb88a3c, 0x5b5f66], SLACKS = [0x3a3d45, 0x6a5f4e, 0x2a2c31, 0x857a66, 0x4b5442], SUIT = [0x35383f, 0x2a3040, 0x57534d, 0x6d6a66], DRESS = [0x8c3a44, 0x2f5a62, 0xc9b48a, 0x37456a, 0x6b4a63];
const CAST: Record<string, readonly [readonly number[], readonly number[]]> = {
  studente: [TEE, SLACKS], impiegato: [SUIT, SUIT], pensionato: [WOOL, SLACKS], operaio: [TEE, SLACKS], ragazzo: [TEE, [0x23262c, 0x7a2b2b, 0x2d4a78]], signore: [TEE, SLACKS], turista: [[0xc8d2da, 0xd9cdb8, 0x8fa3b5, 0xb7a9b0], SLACKS], bambino: [[0xc65a33, 0x3f7a9a, 0x5d8a4a, 0xc9a23a], SLACKS],
  ragazza: [TEE, SLACKS], donna: [[0xd6d0c6, 0x8da0b4, 0xa86a6a, 0x55606e], SUIT], nonna: [WOOL, [0x3b3a42, 0x55473f, 0x3d4a44]], sportiva: [[0x3f7a8a, 0xa84a5a, 0x4a4e58, 0xb9b3a8], [0x23252b, 0x3b3550]], manager: [[0xd9d6cc, 0xc4ccd4, 0x2b2f36], SUIT], estiva: [DRESS, DRESS], bambina: [[0xb85a78, 0x5a7fa8, 0xc9a24a, 0x7a9a6a], SLACKS], signora: [DRESS, SLACKS],
};
export const NAMES = Object.keys(CAST);

/** Distanze di comparsa e scomparsa attorno a chi guarda, in metri. */
const NEAR = 26, FAR = 85, LOSE = 105;

/** Un'auto qualsiasi, vista da chi va a piedi. `mild`: guidata con prudenza, spaventa solo da molto vicino. */
export interface Mover { readonly position: THREE.Vector3; readonly yaw: number; readonly speed: number; readonly spec: { half: { x: number; z: number } }; readonly mild?: boolean }
export interface View { x: number; z: number; camera: THREE.Camera; player: Player | null; cars: readonly Mover[]; /** Clacson di chi gioca: posizione e verso. */ horn?: { x: number; z: number; yaw: number } | null }
export interface Seat { x: number; y: number; z: number; yaw: number }

type Mood = 'cammina' | 'fermo' | 'aspetta' | 'scansa' | 'siede';
export class Walker {
  readonly pos = new THREE.Vector3();
  yaw = 0; speed = 0; pace = 1.3; side = 0.4; /** scostamento dal tratto attuale: nullo dove lo spazio e' poco */ lane = 0.4; mood: Mood = 'cammina'; timer = 0; gesture: Gesture | null = null;
  from = 0; to = 0; seat: Seat | null = null; /** verso in cui guarda chi si ferma, se qualcosa lo richiama */ facing: number | null = null;
  readonly push = new THREE.Vector2();
  readonly motion: Motion = { phase: Math.random(), speed: 0, facing: 0, turn: 0, air: 0, vy: 0, land: 0, time: Math.random() * 60 };
  constructor(readonly figure: Figure, readonly look: string) {}
}

/** Passanti: camminano sulla rete pedonale, si fermano, siedono sulle panchine, aspettano prima di attraversare e si scansano davanti alle auto. */
export class Crowd {
  readonly group = new THREE.Group();
  readonly walkers: Walker[] = [];
  limit = 0;
  /** Persone che non fanno parte della folla: ci si gira attorno. */
  posts: readonly { pos: THREE.Vector3; speed: number }[] = [];
  private readonly nodes: Node[];
  private readonly looks: Look[] = []; private readonly spare: Walker[] = [];
  private readonly r = random(4021); private frame = 0; private last = '';
  private readonly frustum = new THREE.Frustum(); private readonly m = new THREE.Matrix4(); private readonly ball = new THREE.Sphere(new THREE.Vector3(), 1.3);

  constructor(private readonly ph: Physics, nodes: readonly Node[], private readonly seats: readonly Seat[], private readonly height: (x: number, z: number) => number, private readonly closed: (x: number, z: number) => boolean, private readonly ready: (x: number, z: number) => boolean = () => true) { this.nodes = [...nodes]; }

  /** Aggiunge un'altra rete, per esempio quella dei paesi fuori citta'. */
  extend(nodes: readonly Node[]) { const k = this.nodes.length; for (const n of nodes) { for (const l of n.links) l.to += k; this.nodes.push(n); } this.index = null; }

  /** Carica gli aspetti uno alla volta, mentre si gioca gia'. */
  async load(names: readonly string[] = NAMES) { for (const n of names) this.looks.push(await look(n)); }

  private stands(x: number, z: number) { if (!this.ready(x, z)) return false; const y = this.height(x, z); return !this.closed(x, z) && this.ph.free(x, y, z); }
  /** Un tratto si prova la prima volta che serve: niente muri, arredi o dislivelli in mezzo. */
  private open(a: number, k: number) {
    const l = this.nodes[a].links[k]; if (l.open !== null) return l.open;
    const p = this.nodes[a], q = this.nodes[l.to], d = Math.hypot(q.x - p.x, q.z - p.z); if (!this.ready(p.x, p.z) || !this.ready(q.x, q.z)) return false; // si riprovera' quando il suolo c'e'
    const n = Math.max(1, Math.ceil(d / 0.9)); let ok = true, h = this.height(p.x, p.z);
    for (let i = 0; ok && i <= n; i++) { const x = p.x + (q.x - p.x) * i / n, z = p.z + (q.z - p.z) * i / n, y = this.height(x, z); ok = Math.abs(y - h) < 0.4 && this.stands(x, z); h = y; }
    l.open = ok; const back = this.nodes[l.to].links.find((o) => o.to === a); if (back) back.open = ok;
    return ok;
  }
  /** Si tiene la destra, ma nei vicoli stretti si cammina in mezzo. */
  private keep(w: Walker) {
    const a = this.nodes[w.from], b = this.nodes[w.to], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, ox = -(b.z - a.z) / l * w.side, oz = (b.x - a.x) / l * w.side;
    w.lane = [0.25, 0.5, 0.75, 1].every((k) => this.stands(a.x + (b.x - a.x) * k + ox, a.z + (b.z - a.z) * k + oz)) ? w.side : 0;
  }
  private next(at: number, from: number) {
    const n = this.nodes[at], p = this.nodes[from], dx = n.x - p.x, dz = n.z - p.z, l = Math.hypot(dx, dz) || 1, opts: [number, number][] = []; let sum = 0;
    n.links.forEach((o, i) => {
      if (o.to === from || !this.open(at, i)) return;
      const q = this.nodes[o.to], ex = q.x - n.x, ez = q.z - n.z, dot = (ex * dx + ez * dz) / l / (Math.hypot(ex, ez) || 1), w = (from === at ? 1 : 0.06 + Math.max(0, dot + 0.35) ** 2) * (o.cross ? 0.55 : 1); opts.push([o.to, w]); sum += w;
    });
    let k = this.r() * sum; for (const [to, w] of opts) { k -= w; if (k <= 0) return to; }
    return from;
  }

  private make(): Walker | null {
    if (this.spare.length > 5 || (this.spare.length && this.walkers.length + this.spare.length >= this.limit + 4)) return this.spare.splice(Math.floor(this.r() * this.spare.length), 1)[0];
    // chi compare e' di solito diverso da chi c'e' gia'
    const count = (n: string) => this.walkers.filter((w) => w.look === n).length, min = Math.min(...this.looks.map((l) => count(l.name))), opts = this.looks.filter((l) => count(l.name) === min && l.name !== this.last);
    const l = (opts.length ? opts : this.looks)[Math.floor(this.r() * (opts.length || this.looks.length))]; if (!l) return null;
    this.last = l.name; const [a, b] = CAST[l.name], pick = (c: readonly number[]) => new THREE.Color(c[Math.floor(this.r() * c.length)]), w = new Walker(new Figure(l, [pick(a), pick(b)]), l.name);
    w.pace = (l.age > 65 ? 0.85 : l.age < 14 ? 1.2 : 1.32) * (0.9 + this.r() * 0.22); this.group.add(w.figure.g); return w;
  }

  private enter(v: View, first: boolean) {
    const seat = this.r() < 0.16, inside = (x: number, z: number) => { const d = Math.hypot(x - v.x, z - v.z); return d > (first ? 6 : NEAR) && d < FAR && (first || d > 60 || !this.frustum.intersectsSphere(this.ball.set(this.ball.center.set(x, this.height(x, z) + 1, z), 1.3))); };
    if (seat) {
      const s = this.seats[Math.floor(this.r() * this.seats.length)], near = this.seats.filter((k) => inside(k.x, k.z) && !this.walkers.some((w) => w.seat === k)), k = near.length ? near[Math.floor(this.r() * near.length)] : s;
      if (k && near.length) { const w = this.make(); if (!w) return; w.seat = k; w.mood = 'siede'; w.timer = 40 + this.r() * 90; w.pos.set(k.x, k.y, k.z); w.yaw = k.yaw; w.speed = 0; w.gesture = this.r() < 0.4 ? 'schermo' : null; this.walkers.push(w); return; }
    }
    for (let t = 0; t < 24; t++) {
      const a = this.r() * Math.PI * 2, d = Math.sqrt(this.r()) * FAR, x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d; if (!inside(x, z)) continue;
      let best = -1, reach = 12; for (const i of this.around(x, z)) { const n = this.nodes[i], l = Math.hypot(n.x - x, n.z - z); if (l < reach && inside(n.x, n.z)) { reach = l; best = i; } }
      if (best < 0 || !this.stands(this.nodes[best].x, this.nodes[best].z)) continue;
      const to = this.next(best, best); if (to === best || this.walkers.some((w) => Math.hypot(w.pos.x - this.nodes[best].x, w.pos.z - this.nodes[best].z) < 2.5)) continue;
      const w = this.make(); if (!w) return; const n = this.nodes[best], q = this.nodes[to];
      w.from = best; w.to = to; w.seat = null; w.mood = 'cammina'; w.gesture = this.r() < 0.12 ? 'telefono' : null; w.side = 0.15 + this.r() * 0.5; w.pos.set(n.x, this.height(n.x, n.z), n.z); w.yaw = Math.atan2(-(q.x - n.x), -(q.z - n.z)); w.speed = w.pace; w.push.set(0, 0); this.keep(w); this.walkers.push(w); return;
    }
  }
  private index: Map<string, number[]> | null = null;
  private around(x: number, z: number) {
    if (!this.index) { this.index = new Map(); this.nodes.forEach((n, i) => { const k = `${Math.floor(n.x / 14)}_${Math.floor(n.z / 14)}`, l = this.index!.get(k); if (l) l.push(i); else this.index!.set(k, [i]); }); }
    const out: number[] = []; for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) out.push(...this.index.get(`${Math.floor(x / 14) + i}_${Math.floor(z / 14) + j}`) ?? []);
    return out;
  }
  private leave(w: Walker) { w.figure.g.visible = false; w.seat = null; this.walkers.splice(this.walkers.indexOf(w), 1); this.spare.push(w); }

  update(dt: number, v: View) {
    if (!this.looks.length) return;
    this.frame++; v.camera.updateMatrixWorld(); this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(v.camera.projectionMatrix, this.m.copy(v.camera.matrixWorld).invert()));
    for (const w of [...this.walkers]) { this.ball.center.set(w.pos.x, w.pos.y + 0.9, w.pos.z); if (Math.hypot(w.pos.x - v.x, w.pos.z - v.z) > LOSE || this.limit === 0 || (this.walkers.length > this.limit && !this.frustum.intersectsSphere(this.ball))) this.leave(w); }
    // la piazza si popola in fretta all'arrivo, poi con discrezione
    const jump = this.walkers.length < this.limit * 0.35; for (let i = 0; i < (jump ? 6 : 1) && this.walkers.length < this.limit; i++) this.enter(v, jump);
    if (dt > 0) for (const w of this.walkers) this.live(w, Math.min(dt, 0.1), v);
    const eye = v.camera.position;
    this.walkers.forEach((w, i) => {
      const g = w.figure.g, d = Math.hypot(eye.x - w.pos.x, eye.y - w.pos.y - 1, eye.z - w.pos.z); this.ball.center.set(w.pos.x, w.pos.y + 0.9, w.pos.z);
      g.visible = d < 12 || this.frustum.intersectsSphere(this.ball); if (!g.visible) return;
      g.position.copy(w.pos); w.figure.detail(d);
      if (d > 22 && (this.frame + i) % (d > 50 ? 4 : 2)) { if (!w.seat) g.rotation.y = w.yaw; return; }
      const m = w.motion; m.speed = w.speed; m.facing = w.yaw;
      if (w.seat) bench(w.figure, m.time, w.yaw); else pose(w.figure, m);
      if (w.gesture && (w.speed < 2.2)) gesture(w.figure, w.gesture, m.time);
    });
  }

  private live(w: Walker, dt: number, v: View) {
    const m = w.motion; m.time += dt; w.timer -= dt;
    const me = v.player && v.player.model.g.visible ? v.player.pos : null;
    // un'auto che arriva addosso: ci si scansa di lato, e nessuno finisce sotto le ruote
    let danger = false;
    for (const c of v.cars) {
      const dx = w.pos.x - c.position.x, dz = w.pos.z - c.position.z, far = Math.hypot(dx, dz); if (far > 26 || Math.abs(c.position.y - w.pos.y) > 3) continue;
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw), along = dx * fx + dz * fz, side = dx * -fz + dz * fx, h = c.spec.half, s = Math.abs(c.speed), ahead = along * Math.sign(c.speed || 1), k = side >= 0 ? 1 : -1;
      if (s > 1.5 && ahead > -h.z && ahead < h.z + 1.5 + s * 1.1 && Math.abs(side) < h.x + (c.mild ? 0.25 : 1)) { danger = true; w.push.set(-fz * k, fx * k).multiplyScalar(3.4); }
      if (Math.abs(along) < h.z + 0.35 && Math.abs(side) < h.x + 0.32) { const out = (h.x + 0.33 - Math.abs(side)) * k; w.pos.x += -fz * out; w.pos.z += fx * out; w.seat = null; if (w.mood === 'siede') w.mood = 'scansa'; }
    }
    // al clacson chi e' davanti si volta e si sposta di lato, chi e' vicino si gira a guardare
    if (v.horn && !w.seat && !danger && w.mood !== 'scansa') {
      const dx = w.pos.x - v.horn.x, dz = w.pos.z - v.horn.z, fx = -Math.sin(v.horn.yaw), fz = -Math.cos(v.horn.yaw), along = dx * fx + dz * fz, side = dx * -fz + dz * fx;
      if (along > 0 && along < 16 && Math.abs(side) < 2.2) { const k = side >= 0 ? 1 : -1; danger = true; w.push.set(-fz * k, fx * k).multiplyScalar(2.4); }
      else if (Math.hypot(dx, dz) < 13 && w.mood === 'cammina') { w.mood = 'fermo'; w.timer = 1 + this.r(); w.facing = Math.atan2(dx, dz); }
    }
    if (danger) { w.mood = 'scansa'; w.timer = 0.7; w.seat = null; } else w.push.multiplyScalar(Math.exp(-dt * 5));
    let vx = 0, vz = 0;
    if (w.mood === 'siede') { if (w.timer < 0) { w.timer = 4; this.ball.center.copy(w.pos); if (!this.frustum.intersectsSphere(this.ball)) this.rise(w); } w.speed = 0; return; }
    if (w.mood === 'scansa') { vx = w.push.x; vz = w.push.y; if (w.timer < 0) { w.mood = 'fermo'; w.timer = 1.2 + this.r() * 1.5; w.gesture = null; if (!this.nodes[w.to].links.length) this.leave(w); } }
    else if (w.mood === 'fermo') { if (w.facing !== null) w.yaw = lerpAngle(w.yaw, w.facing, 1 - Math.exp(-dt * 5)); if (w.timer < 0) { w.mood = 'cammina'; w.facing = null; } }
    else {
      const a = this.nodes[w.from], b = this.nodes[w.to], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, ex = (b.x - a.x) / l, ez = (b.z - a.z) / l;
      const cross = a.links.find((o) => o.to === w.to)?.cross, tx = b.x - ez * w.lane - w.pos.x, tz = b.z + ex * w.lane - w.pos.z, d = Math.hypot(tx, tz), gone = (w.pos.x - a.x) * ex + (w.pos.z - a.z) * ez;
      // prima di scendere dal marciapiede si guarda se arriva qualcuno
      if (cross && gone < 1.6 && v.cars.some((c) => Math.abs(c.speed) > 1.5 && Math.hypot(c.position.x - w.pos.x, c.position.z - w.pos.z) < 8 + Math.abs(c.speed) * 2.2)) { w.mood = 'aspetta'; w.timer = 0.8; }
      if (w.mood === 'aspetta') { if (w.timer < 0) w.mood = 'cammina'; }
      else {
        let k = w.pace * (cross ? 1.12 : 1);
        // non si cammina addosso a chi precede; chi gioca si aggira
        for (const o of [...this.walkers, ...this.posts]) if (o !== w) { const ox = o.pos.x - w.pos.x, oz = o.pos.z - w.pos.z, q = Math.hypot(ox, oz); if (q < 1.3 && ox * tx + oz * tz > 0) { k = Math.min(k, Math.max(0.35, o.speed * 0.9)); const s = (ox * -tz + oz * tx) > 0 ? -1 : 1; vx += -tz / d * s * 0.45; vz += tx / d * s * 0.45; } }
        vx += tx / d * k; vz += tz / d * k;
        if (d < 0.55 || gone > l + 0.4) {
          const n = this.next(w.to, w.from), back = n === w.from; w.from = w.to; w.to = n; this.keep(w);
          if (this.r() < (back ? 0.6 : 0.05)) { w.mood = 'fermo'; w.timer = 2 + this.r() * 7; if (!w.gesture && this.r() < 0.5) w.gesture = this.r() < 0.5 ? 'schermo' : 'braccia'; } else if (w.gesture === 'schermo' || w.gesture === 'braccia') w.gesture = null;
        }
      }
    }
    if (me) { const ox = w.pos.x - me.x, oz = w.pos.z - me.z, q = Math.hypot(ox, oz); if (q < 1.25 && Math.abs(me.y - w.pos.y) < 1.5) { const s = (1.25 - q) * 2.6 / Math.max(q, 0.05); vx += ox * s; vz += oz * s; if (q < 0.5) { w.pos.x += ox / Math.max(q, 0.05) * (0.5 - q); w.pos.z += oz / Math.max(q, 0.05) * (0.5 - q); } } }
    const s = Math.hypot(vx, vz), nx = w.pos.x + vx * dt, nz = w.pos.z + vz * dt;
    if (s > 0.02 && ((w.mood === 'cammina' && Math.hypot(w.push.x, w.push.y) < 0.3) || this.ph.free(nx, this.height(nx, nz), nz))) { w.pos.x = nx; w.pos.z = nz; }
    w.speed += (clamp(s, 0, 4) - w.speed) * (1 - Math.exp(-dt * 7)); if (s < 0.02 && w.speed < 0.05) w.speed = 0;
    const y = this.height(w.pos.x, w.pos.z); w.pos.y += (y - w.pos.y) * (1 - Math.exp(-dt * 14));
    const was = w.yaw; if (s > 0.25) w.yaw = lerpAngle(w.yaw, Math.atan2(-vx, -vz), 1 - Math.exp(-dt * 7)); m.turn = Math.atan2(Math.sin(w.yaw - was), Math.cos(w.yaw - was)) / dt;
    m.phase = (m.phase + w.speed * dt / (stride(w.speed / w.figure.leg) * w.figure.leg)) % 1;
  }
  /** Dopo un po' chi siede si alza e riprende a camminare, mentre nessuno guarda. */
  private rise(w: Walker) {
    const s = w.seat!; let best = -1, reach = 9; for (const i of this.around(s.x, s.z)) { const n = this.nodes[i], l = Math.hypot(n.x - s.x, n.z - s.z); if (l < reach && this.stands(n.x, n.z)) { reach = l; best = i; } }
    if (best < 0) return; const to = this.next(best, best); if (to === best) return;
    const n = this.nodes[best]; w.seat = null; w.mood = 'cammina'; w.gesture = null; w.from = best; w.to = to; this.keep(w); w.pos.set(n.x, this.height(n.x, n.z), n.z);
  }
  /** Ricomincia da capo: tutti rientrano, per esempio quando la partita torna alla stazione. */
  clear() { for (const w of [...this.walkers]) this.leave(w); }
}
