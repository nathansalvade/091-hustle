import * as THREE from 'three';
import { RAPIER, type Physics } from './physics';
import type { Actions } from './input';
import { Figure } from './figure';
import type { Look } from './folk';
import { pose, stride, type Motion } from './gait';
import { mix } from './shape';

const HALF = 0.55, RAD = 0.3, GAP = 0.02, STAND = HALF + RAD + GAP; // il controller tiene la capsula 2 cm sopra il suolo: i piedi stanno sul suolo

/** Distanza di un punto dall'asse del corpo in piedi, dalle caviglie alla fronte. */
export const apart = (p: THREE.Vector3, feet: THREE.Vector3) => Math.hypot(p.x - feet.x, p.y - Math.max(feet.y + 0.1, Math.min(feet.y + 1.7, p.y)), p.z - feet.z);

export class Player {
  readonly pos = new THREE.Vector3(); // piedi
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly model: Figure;
  yaw = 0;
  speed = 0;
  grounded = false;
  stepped = false;
  /** Forza dell'ultimo atterraggio in questo passo, 0 se i piedi erano gia' a terra. */
  landed = 0;
  private vy = 0;
  private phase = 0; // cicli di due passi
  private facing = 0;
  private readonly now: Motion = { phase: 0, speed: 0, facing: 0, turn: 0, air: 0, vy: 0, land: 0, time: 0 };
  private was: Motion = { ...this.now };
  private readonly vel = new THREE.Vector3();
  private readonly ctrl: RAPIER.KinematicCharacterController;
  private readonly prev = new THREE.Vector3();

  constructor(ph: Physics, look: Look | null = null) {
    this.model = new Figure(look);
    this.body = ph.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.collider = ph.world.createCollider(RAPIER.ColliderDesc.capsule(HALF, RAD), this.body);
    const c = this.ctrl = ph.world.createCharacterController(GAP);
    c.enableAutostep(0.42, 0.15, false);
    c.enableSnapToGround(0.45);
    c.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    c.setMinSlopeSlideAngle((60 * Math.PI) / 180);
    c.setApplyImpulsesToDynamicBodies(false);
  }

  place(x: number, y: number, z: number, yaw = this.yaw) {
    this.pos.set(x, y, z); this.prev.copy(this.pos);
    this.yaw = this.facing = yaw;
    this.vy = 0; this.vel.set(0, 0, 0); this.speed = 0;
    Object.assign(this.now, { speed: 0, facing: yaw, turn: 0, air: 0, vy: 0, land: 0 }); this.was = { ...this.now };
    this.model.g.position.copy(this.pos); pose(this.model, this.now);
    this.body.setTranslation({ x, y: y + STAND, z }, true);
    this.body.setNextKinematicTranslation({ x, y: y + STAND, z });
  }

  setActive(on: boolean) { this.collider.setEnabled(on); this.model.g.visible = on; }

  step(a: Actions, dt: number) {
    this.prev.copy(this.pos); this.was = { ...this.now };
    const fell = this.vy, air = !this.grounded, from = this.facing, max = a.run ? 6.2 : 2.4, len = Math.min(1, Math.hypot(a.x, a.y));
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const tx = (a.x * c - a.y * s) * max, tz = (-a.x * s - a.y * c) * max;
    const k = 1 - Math.exp(-dt * (this.grounded ? 12 : 3));
    this.vel.x += (tx - this.vel.x) * k; this.vel.z += (tz - this.vel.z) * k;
    if (this.grounded) this.vy = a.jump ? 4.6 : -1; else this.vy -= 9.81 * dt;
    if (a.jump && this.grounded) this.ctrl.disableSnapToGround(); else if (this.vy <= 0) this.ctrl.enableSnapToGround(0.45);
    this.ctrl.computeColliderMovement(this.collider, { x: this.vel.x * dt, y: this.vy * dt, z: this.vel.z * dt });
    const m = this.ctrl.computedMovement();
    if (this.vy > 0 && m.y < this.vy * dt * 0.3) this.vy = 0; // testa contro un arco o un soffitto: si ricade subito
    this.grounded = this.ctrl.computedGrounded();
    this.pos.x += m.x; this.pos.y += m.y; this.pos.z += m.z;
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + STAND, z: this.pos.z });
    this.speed = Math.hypot(m.x, m.z) / dt; this.landed = air && this.grounded && fell < -2.5 ? Math.min(1, -fell / 9) : 0;
    if (len > 0.05) {
      const want = Math.atan2(-tx, -tz);
      let d = want - this.facing; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * (1 - Math.exp(-dt * 12));
    }
    const before = Math.floor(this.phase * 2);
    this.phase += (this.speed * dt) / stride(this.speed);
    this.stepped = this.grounded && this.speed > 0.4 && Math.floor(this.phase * 2) !== before;
    // valori della posa, smorzati: nessuno scatto quando si parte, ci si ferma o si atterra
    const n = this.now, soft = (rate: number) => 1 - Math.exp(-dt * rate), turn = Math.atan2(Math.sin(this.facing - from), Math.cos(this.facing - from)) / dt;
    n.phase = this.phase; n.time += dt; n.facing = from + turn * dt; this.facing = n.facing; n.vy = this.vy;
    n.speed += (this.speed - n.speed) * soft(10); n.turn += (turn - n.turn) * soft(7); n.air += (+!this.grounded - n.air) * soft(this.grounded ? 22 : 12); if (n.air < 0.02) n.air = 0;
    n.land = air && this.grounded && fell < -2.5 ? Math.min(1, -fell / 7) : n.land * (1 - soft(8)); if (n.land < 0.01) n.land = 0;
  }

  /** Oscillazione della testa a ogni passo, in metri: verticale e di lato. Nulla da fermi e in aria. */
  sway(): readonly [number, number] {
    const go = Math.min(1, this.now.speed / 2.4) * (1 - Math.min(1, this.now.air)), k = go * (this.now.speed > 3 ? 1.5 : 1), a = this.phase * Math.PI * 2;
    return [-Math.cos(a * 2) * 0.016 * k, Math.cos(a) * 0.012 * k];
  }

  render(alpha: number, out: THREE.Vector3) {
    out.lerpVectors(this.prev, this.pos, alpha); this.model.g.position.copy(out);
    pose(this.model, Object.fromEntries(Object.entries(this.now).map(([k, v]) => [k, mix(this.was[k as keyof Motion], v, alpha)])) as unknown as Motion);
  }
}
