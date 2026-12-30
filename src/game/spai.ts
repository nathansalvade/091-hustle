import * as THREE from 'three';
import { ahead, reachOf, type Print } from './bumps';
import type { Mover } from './crowd';
import { BONES, Figure, lerpAngle, type BoneName } from './figure';
import { look } from './folk';
import { gesture, pose, stride, type Motion } from './gait';
import { RAPIER, type Physics } from './physics';
import { Ragdoll } from './ragdoll';
import { clamp, smooth } from './shape';

/** Nome interno dell'unica persona con la fisica del corpo. */
export const SPAI_NPC = 'npc-spai';
/** Sul piazzale del Centro professionale (SPAI), fra le panchine, rivolto verso Via alla Morettina. */
export const SPAI_POST = { x: -525.6, z: 425.4, yaw: 0.39 };
/** Sotto questa velocita', in m/s, un'auto lo sposta senza farlo cadere. */
export const TOPPLE = 1.6;
/** Secondi a terra, immobile, prima di rialzarsi. */
const REST = 3.2;

export type Phase = 'fermo' | 'spostato' | 'cade' | 'si alza' | 'torna';

/** Angoli attorno all'asse delle spalle, per rialzarsi: bacino (quota e inclinazione), schiena, cosce, ginocchia, caviglie, braccia, gomiti. */
interface Key { t: number; y: number; hips: number; back: number; head: number; thigh: [number, number]; shin: [number, number]; foot: [number, number]; arm: [number, number]; fore: [number, number]; /** quanto avanza il bacino rispetto a dov'era */ on: number }
/** Da pancia in giu': mani a terra, quattro zampe, un ginocchio avanti, in piedi. */
const PRONE: Key[] = [
  { t: 0.9, y: 0.36, hips: -1.3, back: 0.1, head: 0.35, thigh: [0.95, 0.75], shin: [-1.5, -1.35], foot: [-0.6, -0.6], arm: [1.25, 1.25], fore: [0.7, 0.7], on: -0.1 },
  { t: 1.75, y: 0.5, hips: -1.12, back: -0.1, head: 0.5, thigh: [1.2, 1.2], shin: [-1.62, -1.62], foot: [-0.6, -0.6], arm: [1.25, 1.25], fore: [0.12, 0.12], on: -0.12 },
  { t: 2.65, y: 0.54, hips: -0.4, back: -0.3, head: 0.1, thigh: [1.85, 0.42], shin: [-1.75, -1.62], foot: [0.25, -0.5], arm: [0.95, 0.5], fore: [0.5, 0.5], on: 0.1 },
];
/** Da pancia in su: seduto, accovacciato, in piedi. */
const SUPINE: Key[] = [
  { t: 1, y: 0.2, hips: 0.45, back: -0.42, head: -0.15, thigh: [1.75, 1.5], shin: [-1.46, -0.92], foot: [-0.55, -0.65], arm: [-0.5, -0.45], fore: [0.35, 0.35], on: 0 },
  { t: 1.9, y: 0.3, hips: -0.35, back: -0.45, head: 0.3, thigh: [2.1, 1.9], shin: [-2.2, -2.2], foot: [0.4, 0.1], arm: [0.7, 0.5], fore: [0.4, 0.5], on: 0.16 },
  { t: 2.7, y: 0.52, hips: -0.65, back: -0.3, head: 0.4, thigh: [1.9, 1.45], shin: [-1.85, -1.75], foot: [0.5, 0.3], arm: [0.95, 0.9], fore: [0.35, 0.35], on: 0.28 },
];
const UP = 3.6;

/** La persona ferma davanti alla SPAI: la sola che, se un'auto la colpisce, cade secondo la fisica. Poi si rialza e torna al suo posto. */
export class SpaiNpc {
  readonly id = SPAI_NPC;
  readonly group = new THREE.Group();
  readonly pos = new THREE.Vector3(SPAI_POST.x, 0, SPAI_POST.z);
  yaw = SPAI_POST.yaw; speed = 0; phase: Phase = 'fermo';
  ragdoll: Ragdoll | null = null;
  /** Colpo da far sentire, in m/s. */
  onThud: (v: number, x: number, z: number) => void = () => {};
  /** Punti del corpo a terra davanti a cui il traffico si ferma. */
  readonly posts: { pos: THREE.Vector3; speed: number }[];
  private figure: Figure | null = null;
  private readonly body: RAPIER.RigidBody; private readonly capsule: RAPIER.Collider;
  private readonly motion: Motion = { phase: 0, speed: 0, facing: 0, turn: 0, air: 0, vy: 0, land: 0, time: 0 };
  private clock = 0; private stuck = 0; private hush = 0; private keys: Key[] = PRONE;
  private readonly lie = { q: {} as Record<BoneName, THREE.Quaternion>, hips: new THREE.Vector3() };
  private readonly shove = new THREE.Vector2(); /** di quanto si sposta rialzandosi */ private readonly aside = new THREE.Vector2(); private lost = false;

  constructor(private readonly ph: Physics, private readonly height: (x: number, z: number) => number) {
    this.group.name = SPAI_NPC; this.pos.y = height(this.pos.x, this.pos.z);
    this.body = ph.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(this.pos.x, this.pos.y + 0.88, this.pos.z));
    this.capsule = ph.world.createCollider(RAPIER.ColliderDesc.capsule(0.6, 0.26), this.body); ph.pass(this.capsule);
    this.posts = [{ pos: this.pos, speed: 0 }, { pos: new THREE.Vector3(), speed: 0 }, { pos: new THREE.Vector3(), speed: 0 }];
    for (const p of this.posts) p.pos.copy(this.pos);
  }
  /** Aspetto fisso: un allievo con la maglia arancione, colore che nessun passante porta. */
  async load() { this.dress(new Figure(await look('studente'), [new THREE.Color(0xe0701c), new THREE.Color(0x2c3a4e)])); }
  dress(f: Figure) { this.figure = f; f.g.name = SPAI_NPC; f.g.userData.ragdoll = true; this.group.add(f.g); this.stand(); }
  get ready() { return !!this.figure; }
  get down() { return this.phase === 'cade' || this.phase === 'si alza'; }

  /** Prima di ogni passo della fisica: se un veicolo sta per toccarlo, il corpo passa alla fisica in tempo per ricevere l'urto vero. */
  sense(movers: Iterable<{ mover: Mover; vx: number; vz: number }>, dt: number) {
    if (!this.figure || this.phase === 'cade') return;
    this.shove.multiplyScalar(Math.exp(-dt * 6));
    for (const { mover: m, vx, vz } of movers) {
      if (Math.abs(m.position.x - this.pos.x) > 9 || Math.abs(m.position.z - this.pos.z) > 9 || Math.abs(m.position.y - this.pos.y) > 2.5) continue;
      const v = Math.hypot(vx, vz), now: Print = ahead(m, vx, vz, 0), d = reachOf(ahead(m, vx, vz, dt * 3), this.pos.x, this.pos.z); if (d > 0.34 || v < 0.05) continue;
      // conta quanto l'auto va verso di lui, non quanto corre: chi lo sfiora passando lo sposta soltanto
      const to = reachOf(now, this.pos.x, this.pos.z), close = d < 0.02 ? v : Math.max(0, (to - d) / (dt * 3));
      if (Math.max(close, d < 0.12 ? v * 0.5 : 0) >= TOPPLE) { this.fall(); return; }
      const dx = this.pos.x - m.position.x, dz = this.pos.z - m.position.z, s = Math.sin(m.yaw), c = Math.cos(m.yaw), side = dx * c - dz * s, along = -dx * s - dz * c, out = Math.abs(side) - m.spec.half.x > Math.abs(along) - m.spec.half.z;
      const k = Math.sign(out ? side : along) || 1, push = Math.max(1, v + 0.5); this.shove.set((out ? c : -s) * k, (out ? -s : -c) * k).multiplyScalar(push); if (!this.down) this.phase = 'spostato'; this.clock = 0;
    }
  }

  /** Il corpo si affida alla fisica, dalla posa in cui si trova. */
  fall() {
    if (!this.figure || this.ragdoll) return;
    this.capsule.setEnabled(false); this.ragdoll = new Ragdoll(this.ph, this.figure, this.height); this.phase = 'cade'; this.speed = 0; this.shove.set(0, 0);
  }

  /** Dopo ogni passo della fisica. */
  step(dt: number, clear: (x: number, z: number, own: ReadonlySet<number>) => boolean) {
    if (!this.figure) return; this.clock += dt; this.motion.time += dt; this.hush -= dt;
    const r = this.ragdoll;
    if (r) {
      r.step(dt); const h = r.limbs.hips.p1; this.pos.set(h.x, h.y, h.z); this.posts[1].pos.copy(r.limbs.head.p1); this.posts[2].pos.copy(r.limbs.foot0.p1).lerp(r.limbs.foot1.p1, 0.5);
      if (r.thud > 1.4 && this.hush < 0) { this.hush = 0.14; this.onThud(r.thud, h.x, h.z); }
      if (!Number.isFinite(h.x + h.y + h.z) || h.y < this.height(h.x, h.z) - 4 || r.gap() > 1.2) { this.reset(); return; }
      // accanto a una panchina o a un tronco non ci si alza: ci si sposta fin dove c'e' posto
      if (r.still > REST) for (const d of r.still > REST + 2 ? [0, 0.4, 0.8, 1.2, 1.7, 2.3] : [0]) for (let k = 0; k < (d ? 8 : 1); k++) { const x = h.x + Math.cos(k * 0.785) * d, z = h.z + Math.sin(k * 0.785) * d; if (Math.abs(this.height(x, z) - this.height(h.x, h.z)) < 0.6 && clear(x, z, r.colliders)) { this.rise(); this.aside.set(x - h.x, z - h.z); return; } }
      this.lost = r.still > 25;
      return;
    }
    if (this.phase === 'si alza') { const k = Math.min(1, dt / Math.max(dt, UP * 0.7 - this.clock)); this.pos.x += this.aside.x * k; this.pos.z += this.aside.y * k; this.aside.multiplyScalar(1 - k); if (this.clock > UP) { this.phase = 'torna'; this.clock = 0; this.stuck = 0; } return; }
    this.walk(dt);
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 0.88, z: this.pos.z }); for (const p of this.posts) p.pos.copy(this.pos);
  }

  /** Comincia a rialzarsi: si guarda se e' prono o supino e da che parte ha la testa. */
  private rise() {
    const r = this.ragdoll!, f = this.figure!, face = new THREE.Vector3(0, 0, -1).applyQuaternion(r.limbs.chest.q1), d = r.limbs.head.p1.clone().sub(r.limbs.hips.p1), prone = face.y < 0.15, k = prone ? -1 : 1;
    r.render(1); f.g.updateMatrixWorld(true);
    this.keys = prone ? PRONE : SUPINE; this.yaw = Math.hypot(d.x, d.z) > 0.15 ? Math.atan2(d.x * k, d.z * k) : this.yaw;
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw).invert(); for (const n of BONES) this.lie.q[n] = f.bones[n].quaternion.clone(); this.lie.q.hips.premultiply(turn);
    const h = r.limbs.hips.p1; this.pos.set(h.x, this.height(h.x, h.z), h.z); this.pos.y = this.ph.surface(h.x, h.y - 0.05, h.z); if (Math.abs(this.pos.y - this.height(h.x, h.z)) > 1.2) this.pos.y = this.height(h.x, h.z);
    this.lie.hips.set(0, h.y - this.pos.y, 0);
    r.remove(); this.ragdoll = null; this.phase = 'si alza'; this.clock = 0; this.motion.speed = 0;
    this.body.setTranslation({ x: h.x, y: this.pos.y + 0.88, z: h.z }, true); this.body.setNextKinematicTranslation({ x: h.x, y: this.pos.y + 0.88, z: h.z }); this.capsule.setEnabled(true); for (const p of this.posts) p.pos.copy(this.pos);
  }

  /** Torna al suo posto a passo d'uomo, scartando gli ostacoli; spinto da un'auto lenta fa qualche passo e poi rientra. */
  private walk(dt: number) {
    const dx = SPAI_POST.x - this.pos.x, dz = SPAI_POST.z - this.pos.z, d = Math.hypot(dx, dz), push = this.shove.length(); let vx = this.shove.x, vz = this.shove.y;
    if (push > 0.3) this.phase = 'spostato'; else if (this.phase === 'spostato' && this.clock > 1.6) { this.phase = 'torna'; this.stuck = 0; }
    if (this.phase === 'torna' && d > 0.12) {
      const v = Math.min(1.25, 0.35 + d), go = Math.atan2(dz, dx); let ok = false;
      for (const a of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) { const cx = Math.cos(go + a), cz = Math.sin(go + a), x = this.pos.x + cx * 0.5, z = this.pos.z + cz * 0.5; if (this.ph.free(x, this.height(x, z) + 0.05, z, this.body)) { vx = cx * v; vz = cz * v; ok = true; break; } }
      this.stuck += ok ? dt * 0.1 : dt;
    } else if (this.phase === 'torna') this.phase = 'fermo';
    const s = Math.hypot(vx, vz), nx = this.pos.x + vx * dt, nz = this.pos.z + vz * dt; if (s > 0.02 && (push > 0.3 || this.phase === 'torna')) { this.pos.x = nx; this.pos.z = nz; }
    const y = this.height(this.pos.x, this.pos.z); this.pos.y += (y - this.pos.y) * (1 - Math.exp(-dt * 14));
    const was = this.yaw, face = this.phase === 'fermo' ? SPAI_POST.yaw : s > 0.2 && push < 0.3 ? Math.atan2(-vx, -vz) : this.yaw; this.yaw = lerpAngle(this.yaw, face, 1 - Math.exp(-dt * 5));
    const m = this.motion; this.speed += ((this.phase === 'fermo' ? 0 : s) - this.speed) * (1 - Math.exp(-dt * 8)); if (this.speed < 0.03) this.speed = 0;
    m.turn = Math.atan2(Math.sin(this.yaw - was), Math.cos(this.yaw - was)) / dt; m.phase = (m.phase + this.speed * dt / (stride(this.speed / this.figure!.leg) * this.figure!.leg)) % 1;
  }
  /** Lontano dagli occhi, chi non riesce a tornare riprende il suo posto. */
  tidy(seen: (x: number, y: number, z: number) => boolean) { if (((this.phase !== 'fermo' && !this.ragdoll && this.stuck > 6) || this.lost) && !seen(this.pos.x, this.pos.y + 1, this.pos.z) && !seen(SPAI_POST.x, this.pos.y + 1, SPAI_POST.z)) this.reset(); }

  /** Di nuovo in piedi al suo posto. */
  reset() {
    this.lost = false; this.aside.set(0, 0);
    if (this.ragdoll) { this.ragdoll.remove(); this.ragdoll = null; }
    this.pos.set(SPAI_POST.x, this.height(SPAI_POST.x, SPAI_POST.z), SPAI_POST.z); this.yaw = SPAI_POST.yaw; this.phase = 'fermo'; this.speed = this.stuck = this.clock = 0; this.shove.set(0, 0); this.capsule.setEnabled(true);
    this.body.setTranslation({ x: this.pos.x, y: this.pos.y + 0.88, z: this.pos.z }, true); this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + 0.88, z: this.pos.z }); for (const p of this.posts) p.pos.copy(this.pos); this.stand();
  }

  private stand() { const f = this.figure, m = this.motion; if (!f) return; f.g.position.copy(this.pos); m.speed = this.speed; m.facing = this.yaw; pose(f, m); if (this.phase === 'fermo' && Math.sin(m.time * 0.11) > 0.2) gesture(f, 'braccia', m.time); }

  /** Posa del fotogramma. */
  render(alpha: number, eye: THREE.Vector3) {
    const f = this.figure; if (!f) return; const d = eye.distanceTo(this.pos); f.g.visible = d < 130; if (!f.g.visible) return; f.detail(d);
    if (this.ragdoll) this.ragdoll.render(alpha); else if (this.phase === 'si alza') this.lift(); else this.stand();
  }

  /** Fra il corpo a terra e la posa in piedi, passando per le tappe di chi si rialza davvero. */
  private lift() {
    const f = this.figure!, b = f.bones, t = this.clock, all = this.keys, i = all.findIndex((k) => t < k.t), from = i < 0 ? all[all.length - 1] : i ? all[i - 1] : null, to = i < 0 ? null : all[i], a = from?.t ?? 0, u = smooth(0, 1, (t - a) / ((to?.t ?? UP) - a)), L = f.leg;
    const frame = (k: Key | null, end: boolean) => {
      const q = {} as Record<BoneName, THREE.Quaternion>; let hips = this.lie.hips;
      if (k) {
        const at = (x: number, y = 0, z = 0) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'YXZ')); q.hips = at(k.hips); q.spine = at(k.back * 0.5); q.chest = at(k.back * 0.5); q.neck = at(k.head * 0.4); q.head = at(k.head * 0.6);
        for (const s of [0, 1] as const) { const o = s ? 1 : -1; q[`thigh${s}`] = at(k.thigh[s], 0, o * 0.08); q[`shin${s}`] = at(k.shin[s]); q[`foot${s}`] = at(k.foot[s]); q[`arm${s}`] = at(k.arm[s], 0, o * 0.12); q[`fore${s}`] = at(k.fore[s]); q[`hand${s}`] = at(0.1); }
        hips = new THREE.Vector3(0, k.y * L, -k.on);
      } else if (end) { this.motion.speed = 0; this.motion.facing = 0; pose(f, this.motion); for (const n of BONES) q[n] = b[n].quaternion.clone(); hips = b.hips.position.clone().setZ(b.hips.position.z - all[all.length - 1].on); } else return { q: this.lie.q, hips };
      return { q, hips };
    };
    const A = frame(from, false), B = frame(to, !to);
    for (const n of BONES) b[n].quaternion.slerpQuaternions(A.q[n], B.q[n], u);
    b.hips.position.lerpVectors(A.hips, B.hips, u); f.g.rotation.set(0, this.yaw, 0); f.g.position.copy(this.pos);
    // niente piedi sotto il selciato
    f.g.updateMatrixWorld(true); const low = f.lowest(); if (low < 0 && t > 0.5) b.hips.position.y -= low * clamp((t - 0.5) * 2);
    if (t > UP - 0.02) { const on = all[all.length - 1].on; this.pos.x -= Math.sin(this.yaw) * on; this.pos.z -= Math.cos(this.yaw) * on; this.clock = UP + 1; f.g.position.copy(this.pos); this.stand(); }
  }
}
