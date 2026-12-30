import * as THREE from 'three';
import type { BoneName, Figure } from './figure';
import { RAPIER, type Physics } from './physics';

/** Parti del corpo con massa propria. Colonna e collo seguono a meta' fra le due vicine; le mani vanno con l'avambraccio. */
export type Part = 'hips' | 'chest' | 'head' | `${'arm' | 'fore' | 'thigh' | 'shin' | 'foot'}${0 | 1}`;
export const PARTS: readonly Part[] = ['hips', 'chest', 'head', 'arm0', 'fore0', 'arm1', 'fore1', 'thigh0', 'shin0', 'foot0', 'thigh1', 'shin1', 'foot1'];
/** Chili di ogni parte: 77 in tutto, ripartiti come in un adulto. */
const MASS: Record<string, number> = { hips: 13, chest: 27, head: 5.2, arm: 2.2, fore: 1.7, thigh: 8.3, shin: 3.4, foot: 1 };
export const WEIGHT = PARTS.reduce((s, p) => s + MASS[p.replace(/[01]$/, '')], 0);
/** Fin dove si piega ogni giuntura, in radianti, sui tre assi dell'osso. Le cerniere (gomito, ginocchio, caviglia) hanno solo il primo. */
type Range = readonly [number, number];
const hinge: Record<string, Range> = { fore: [0.02, 2.35], shin: [-2.35, -0.02], foot: [-0.75, 0.45] };
const ball: Record<string, (k: number) => readonly [Range, Range, Range]> = {
  chest: () => [[-0.95, 0.45], [-0.55, 0.55], [-0.45, 0.45]], head: () => [[-0.7, 0.75], [-0.95, 0.95], [-0.5, 0.5]],
  // `k`: -1 a sinistra, 1 a destra. Il braccio si apre in fuori molto piu' che verso il busto
  arm: (k) => [[-0.85, 2.5], [-0.8, 0.8], k > 0 ? [-0.25, 1.9] : [-1.9, 0.25]], thigh: (k) => [[-0.4, 1.9], [-0.45, 0.45], k > 0 ? [-0.2, 0.75] : [-0.75, 0.2]],
};
/** Posizione verso cui tira il tono muscolare: ginocchia e gomiti un po' piegati, braccia avanti a proteggersi, mento al petto. */
const BRACE: Record<string, readonly [number, number, number]> = { chest: [-0.25, 0, 0], head: [-0.3, 0, 0], arm: [0.75, 0, 0.35], fore: [1.05, 0, 0], thigh: [0.4, 0, 0.12], shin: [-0.6, 0, 0], foot: [0, 0, 0] };

const FAST = 24, SPIN = 16, /** spinta massima verso l'alto: si viene caricati e sbalzati, non lanciati in cielo */ RISE = 4.6, /** apertura di una giuntura oltre la quale la si richiude a mano */ LOOSE = 0.09;
const kind = (p: Part) => p.replace(/[01]$/, ''), side = (p: Part) => (p.endsWith('0') ? -1 : 1);

interface Limb { part: Part; body: RAPIER.RigidBody; p0: THREE.Vector3; p1: THREE.Vector3; q0: THREE.Quaternion; q1: THREE.Quaternion }
interface Link { joint: RAPIER.ImpulseJoint; part: Part; from: Limb; to: Limb; a: THREE.Vector3; b: THREE.Vector3; axes: number }
/** Limiti e motori per asse: il modulo li offre per ogni giuntura, l'involucro in JavaScript solo per le cerniere. */
interface Raw { jointSetLimits(h: number, axis: number, min: number, max: number): void; jointConfigureMotorPosition(h: number, axis: number, target: number, stiffness: number, damping: number): void }
const raw = (j: RAPIER.ImpulseJoint) => (j as unknown as { rawSet: Raw }).rawSet;

/**
 * Corpo abbandonato alla fisica: tredici pezzi rigidi uniti da giunture con i limiti di quelle vere. Nasce dalla posa in cui si trova
 * la figura e la muove finche' non viene tolto. Esiste solo mentre serve: in piedi non costa nulla.
 */
export class Ragdoll {
  readonly limbs: Record<Part, Limb>;
  readonly colliders = new Set<number>();
  /** Secondi trascorsi quasi fermo. */
  still = 0; age = 0;
  /** Colpo piu' forte ricevuto dal busto nell'ultimo passo, in m/s. */
  thud = 0;
  private readonly links: Link[] = []; private readonly was = new THREE.Vector3(); private tone = -1; private rest = 0; private calm = 0;

  constructor(private readonly ph: Physics, readonly figure: Figure, private readonly height: (x: number, z: number) => number) {
    const { bones, rest } = figure, w = ph.world, L = figure.leg; figure.g.updateMatrixWorld(true);
    const make = (part: Part): Limb => {
      const p1 = new THREE.Vector3(), q1 = new THREE.Quaternion(); bones[part].matrixWorld.decompose(p1, q1, new THREE.Vector3());
      const body = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p1.x, p1.y, p1.z).setRotation(q1).setLinearDamping(0.06).setAngularDamping(1.1).setCcdEnabled(true).setAdditionalSolverIterations(10));
      body.userData = { ragdoll: true, part };
      const add = (d: RAPIER.ColliderDesc) => { const c = w.createCollider(d.setMass(MASS[kind(part)]).setFriction(0.85).setRestitution(0.02), body); this.colliders.add(c.handle); ph.pass(c); };
      /** Capsula lungo l'osso, dalla giuntura a `end`. */
      const bone = (end: THREE.Vector3, r: number, cut = 0.2) => { const l = end.length(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), end.clone().normalize()), m = end.clone().multiplyScalar(0.5 + cut * 0.12); add(RAPIER.ColliderDesc.capsule(Math.max(0.02, l * (0.5 - cut * 0.5)), r).setTranslation(m.x, m.y, m.z).setRotation(q)); };
      const s = part.slice(-1) as '0' | '1';
      switch (kind(part)) {
        case 'hips': add(RAPIER.ColliderDesc.capsule(0.062, 0.108 * L).setRotation({ x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }).setTranslation(0, 0.015, 0)); break;
        case 'chest': add(RAPIER.ColliderDesc.roundCuboid(0.085, 0.13 * L, 0.045, 0.06).setTranslation(0, 0.045, 0.005)); break;
        case 'head': add(RAPIER.ColliderDesc.capsule(0.03, 0.092).setTranslation(0, 0.085, -0.012)); break;
        case 'arm': bone(rest[`fore${s}`].clone().sub(rest[part]), 0.043); break;
        case 'fore': bone(rest[`hand${s}`].clone().sub(rest[part]).multiplyScalar(1.42), 0.036); break;
        case 'thigh': bone(rest[`shin${s}`].clone().sub(rest[part]), 0.068, 0.32); break;
        case 'shin': bone(rest[`foot${s}`].clone().sub(rest[part]), 0.047); break;
        default: add(RAPIER.ColliderDesc.roundCuboid(0.03, 0.018, 0.105, 0.012).setTranslation(0, -0.052, -0.03));
      }
      return { part, body, p0: p1.clone(), p1, q0: q1.clone(), q1 };
    };
    const l = this.limbs = Object.fromEntries(PARTS.map((p) => [p, make(p)])) as Record<Part, Limb>;
    const link = (part: Part, up: Part, at: BoneName) => {
      const from = l[up], to = l[part], a = rest[at].clone().sub(rest[up]), b = rest[at].clone().sub(rest[part]), h = hinge[kind(part)], k = kind(part);
      const j = w.createImpulseJoint(h ? RAPIER.JointData.revolute(a, b, { x: 1, y: 0, z: 0 }) : RAPIER.JointData.spherical(a, b), from.body, to.body, true); j.setContactsEnabled(false);
      (h ? [h] : ball[k](side(part))).forEach(([min, max], i) => raw(j).jointSetLimits(j.handle, 3 + i, min, max));
      this.links.push({ joint: j, part, from, to, a, b, axes: h ? 1 : 3 });
    };
    link('chest', 'hips', 'spine'); link('head', 'chest', 'neck');
    for (const s of [0, 1] as const) { link(`arm${s}`, 'chest', `arm${s}`); link(`fore${s}`, `arm${s}`, `fore${s}`); link(`thigh${s}`, 'hips', `thigh${s}`); link(`shin${s}`, `thigh${s}`, `shin${s}`); link(`foot${s}`, `shin${s}`, `foot${s}`); }
    this.flex(1);
  }

  /** Tono muscolare da 0 a 1: chi cade prima si irrigidisce, poi si lascia andare. */
  private flex(t: number) {
    if (Math.abs(t - this.tone) < 0.04) return; this.tone = t;
    for (const { joint, part, axes } of this.links) { const b = BRACE[kind(part)], k = side(part); for (let i = 0; i < axes; i++) raw(joint).jointConfigureMotorPosition(joint.handle, 3 + i, i === 2 ? b[i] * k : b[i], 42 * t, 2.6 + 5.5 * t); }
  }

  /** Da chiamare dopo ogni passo della fisica. */
  step(dt: number) {
    this.mend(); this.age += dt; let most = 0;
    for (const p of PARTS) {
      const { body } = this.limbs[p], l = this.limbs[p], v = body.linvel(), w = body.angvel(), s = Math.hypot(v.x, v.y, v.z), r = Math.hypot(w.x, w.y, w.z);
      if (s > FAST) body.setLinvel({ x: v.x * FAST / s, y: v.y * FAST / s, z: v.z * FAST / s }, true);
      const up = Math.min(v.y, RISE); if (up < v.y) { const u = body.linvel(); body.setLinvel({ x: u.x, y: Math.min(u.y, up), z: u.z }, true); }
      // sotto una ruota un pezzo puo' passare il selciato: lo si riporta sopra
      const t = body.translation(), floor = this.height(t.x, t.z) + 0.015; if (t.y < floor && t.y > floor - 1.2) { const u = body.linvel(); body.setTranslation({ x: t.x, y: floor + 0.03, z: t.z }, true); body.setLinvel({ x: u.x * 0.8, y: Math.max(0, u.y), z: u.z * 0.8 }, true); }
      if (r > SPIN) body.setAngvel({ x: w.x * SPIN / r, y: w.y * SPIN / r, z: w.z * SPIN / r }, true);
      if (p === 'hips' || p === 'chest' || p === 'head') most = Math.max(most, s + r * 0.12);
      l.p0.copy(l.p1); l.q0.copy(l.q1); l.p1.copy(body.translation() as THREE.Vector3); l.q1.copy(body.rotation() as THREE.Quaternion);
    }
    const v = this.limbs.chest.body.linvel(); this.thud = Math.hypot(v.x - this.was.x, v.y - this.was.y, v.z - this.was.z); this.was.set(v.x, v.y, v.z);
    this.still = most < 0.22 ? this.still + dt : Math.max(0, this.still - dt * 4);
    // finita la corsa il corpo si affloscia: lo smorzamento cresce e spegne i tremiti delle giunture, poi tutto dorme finche' qualcosa non lo tocca
    const slow = this.speed < 1.2 && this.age > 1.3; this.rest = Math.max(0, Math.min(1, this.rest + (slow ? dt / 1.5 : -dt * 4)));
    if (Math.abs(this.rest - this.calm) > 0.08 || (this.rest !== this.calm && this.rest % 1 === 0)) { this.calm = this.rest; for (const p of PARTS) { const { body } = this.limbs[p]; body.setLinearDamping(0.06 + 1.6 * this.rest); body.setAngularDamping(1.1 + 11 * this.rest); } }
    if (this.still > 1 && this.still - dt <= 1) for (const p of PARTS) this.limbs[p].body.sleep();
    this.flex(Math.max(0, 1 - this.age / 1.1));
  }

  /** Schiacciato fra un'auto e un muro il corpo potrebbe allungarsi: dal bacino in fuori, ogni pezzo torna contro il suo vicino e ne segue il moto. */
  private mend() {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), at = (p: THREE.Vector3, l: Limb) => { const { x, y, z, w } = l.body.rotation(), t = l.body.translation(); return p.applyQuaternion(new THREE.Quaternion(x, y, z, w)).add(t as THREE.Vector3); };
    for (const l of this.links) {
      at(a.copy(l.a), l.from).sub(at(b.copy(l.b), l.to)); const d = a.length(); if (d < LOOSE) continue; const k = (d - LOOSE * 0.5) / d, t = l.to.body.translation(), v = l.to.body.linvel(), u = l.from.body.linvel();
      l.to.body.setTranslation({ x: t.x + a.x * k, y: t.y + a.y * k, z: t.z + a.z * k }, true); l.to.body.setLinvel({ x: (v.x + u.x) / 2, y: (v.y + u.y) / 2, z: (v.z + u.z) / 2 }, true);
    }
  }

  /** Distanza massima, in metri, fra i due capi di una giuntura: se cresce il corpo si sta smontando. */
  gap() {
    let g = 0; const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const l of this.links) g = Math.max(g, a.copy(l.a).applyQuaternion(l.from.q1).add(l.from.p1).distanceTo(b.copy(l.b).applyQuaternion(l.to.q1).add(l.to.p1)));
    return g;
  }

  get speed() { const v = this.limbs.hips.body.linvel(); return Math.hypot(v.x, v.y, v.z); }

  /** Porta la figura nella posizione del corpo fisico. */
  render(alpha: number) {
    const { bones: b, g } = this.figure, at = (p: Part) => { const l = this.limbs[p]; return new THREE.Quaternion().slerpQuaternions(l.q0, l.q1, alpha); }, H = this.limbs.hips;
    g.position.lerpVectors(H.p0, H.p1, alpha); g.rotation.set(0, 0, 0); b.hips.position.set(0, 0, 0);
    const q = Object.fromEntries(PARTS.map((p) => [p, at(p)])) as Record<Part, THREE.Quaternion>, rel = (up: THREE.Quaternion, to: THREE.Quaternion) => up.clone().invert().multiply(to), id = new THREE.Quaternion();
    b.hips.quaternion.copy(q.hips);
    // colonna e collo si dividono la piega
    const back = rel(q.hips, q.chest); b.spine.quaternion.slerpQuaternions(id, back, 0.5); b.chest.quaternion.copy(rel(b.spine.quaternion, back));
    const nape = rel(q.chest, q.head); b.neck.quaternion.slerpQuaternions(id, nape, 0.45); b.head.quaternion.copy(rel(b.neck.quaternion, nape));
    for (const s of [0, 1] as const) {
      b[`arm${s}`].quaternion.copy(rel(q.chest, q[`arm${s}`])); b[`fore${s}`].quaternion.copy(rel(q[`arm${s}`], q[`fore${s}`])); b[`hand${s}`].rotation.set(0.12, 0, 0);
      b[`thigh${s}`].quaternion.copy(rel(q.hips, q[`thigh${s}`])); b[`shin${s}`].quaternion.copy(rel(q[`thigh${s}`], q[`shin${s}`])); b[`foot${s}`].quaternion.copy(rel(q[`shin${s}`], q[`foot${s}`]));
    }
  }

  /** Toglie corpi e giunture dal mondo. */
  remove() { for (const p of PARTS) this.ph.world.removeRigidBody(this.limbs[p].body); this.ph.forget(this.colliders); }
}
