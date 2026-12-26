import * as THREE from 'three';
import { RAPIER, type Physics } from './physics';
import type { Actions } from './input';

const HALF = 0.55, RAD = 0.3, STAND = HALF + RAD;

function figure() {
  const g = new THREE.Group(), mat = (c: number, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
  const skin = mat(0xc99577), shirt = mat(0x2f5f86), jeans = mat(0x2b3040), shoe = mat(0xe8e4da), hair = mat(0x2e2018);
  const part = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = g) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o;
  };
  const torso = part(new THREE.CapsuleGeometry(0.165, 0.34, 6, 14), shirt, 0, 1.2, 0); torso.scale.set(1.15, 1, 0.72);
  part(new THREE.CapsuleGeometry(0.15, 0.08, 4, 12), jeans, 0, 0.94, 0).scale.set(1.12, 1, 0.8);
  part(new THREE.CylinderGeometry(0.05, 0.06, 0.12, 10), skin, 0, 1.49, 0);
  part(new THREE.SphereGeometry(0.115, 18, 14), skin, 0, 1.63, 0).scale.set(0.88, 1.12, 1);
  part(new THREE.SphereGeometry(0.122, 18, 12, 0, 6.3, 0, 1.75), hair, 0, 1.655, 0.012).scale.set(0.93, 1.05, 1.02);
  const limb = (x: number, y: number, m: THREE.Material, r: number, a: number, b: number, end: THREE.Material, foot: boolean) => {
    const top = new THREE.Group(); top.position.set(x, y, 0); g.add(top);
    part(new THREE.CapsuleGeometry(r, a - r, 4, 10), m, 0, -a / 2, 0, top);
    const mid = new THREE.Group(); mid.position.y = -a; top.add(mid);
    part(new THREE.CapsuleGeometry(r * 0.82, b - r, 4, 10), foot ? m : skin, 0, -b / 2, 0, mid);
    if (foot) part(new THREE.BoxGeometry(0.1, 0.08, 0.26), end, 0, -b - 0.01, -0.05, mid);
    else part(new THREE.SphereGeometry(0.045, 10, 8), end, 0, -b, 0, mid);
    return [top, mid] as const;
  };
  return { g, arms: [limb(-0.235, 1.4, shirt, 0.052, 0.27, 0.25, skin, false), limb(0.235, 1.4, shirt, 0.052, 0.27, 0.25, skin, false)],
    legs: [limb(-0.095, 0.9, jeans, 0.075, 0.42, 0.42, shoe, true), limb(0.095, 0.9, jeans, 0.075, 0.42, 0.42, shoe, true)] };
}

export class Player {
  readonly pos = new THREE.Vector3(); // piedi
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly model = figure();
  yaw = 0;
  speed = 0;
  grounded = false;
  stepped = false;
  private vy = 0;
  private phase = 0;
  private facing = 0;
  private readonly vel = new THREE.Vector3();
  private readonly ctrl: RAPIER.KinematicCharacterController;
  private readonly prev = new THREE.Vector3();

  constructor(ph: Physics) {
    this.body = ph.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    this.collider = ph.world.createCollider(RAPIER.ColliderDesc.capsule(HALF, RAD), this.body);
    const c = this.ctrl = ph.world.createCharacterController(0.02);
    c.enableAutostep(0.42, 0.15, false);
    c.enableSnapToGround(0.45);
    c.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    c.setMinSlopeSlideAngle((60 * Math.PI) / 180);
    c.setApplyImpulsesToDynamicBodies(false);
  }

  place(x: number, y: number, z: number, yaw = this.yaw) {
    this.pos.set(x, y, z); this.prev.copy(this.pos);
    this.yaw = this.facing = yaw;
    this.vy = 0; this.vel.set(0, 0, 0);
    this.body.setTranslation({ x, y: y + STAND, z }, true);
    this.body.setNextKinematicTranslation({ x, y: y + STAND, z });
  }

  setActive(on: boolean) { this.collider.setEnabled(on); this.model.g.visible = on; }

  step(a: Actions, dt: number) {
    this.prev.copy(this.pos);
    const max = a.run ? 6.2 : 2.4, len = Math.min(1, Math.hypot(a.x, a.y));
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const tx = (a.x * c - a.y * s) * max, tz = (-a.x * s - a.y * c) * max;
    const k = 1 - Math.exp(-dt * (this.grounded ? 12 : 3));
    this.vel.x += (tx - this.vel.x) * k; this.vel.z += (tz - this.vel.z) * k;
    if (this.grounded) this.vy = a.jump ? 4.6 : -1; else this.vy -= 9.81 * dt;
    if (a.jump && this.grounded) this.ctrl.disableSnapToGround(); else if (this.vy <= 0) this.ctrl.enableSnapToGround(0.45);
    this.ctrl.computeColliderMovement(this.collider, { x: this.vel.x * dt, y: this.vy * dt, z: this.vel.z * dt });
    const m = this.ctrl.computedMovement();
    this.grounded = this.ctrl.computedGrounded();
    this.pos.x += m.x; this.pos.y += m.y; this.pos.z += m.z;
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + STAND, z: this.pos.z });
    this.speed = Math.hypot(m.x, m.z) / dt;
    if (len > 0.05) {
      const want = Math.atan2(-tx, -tz);
      let d = want - this.facing; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.facing += d * (1 - Math.exp(-dt * 12));
    }
    const before = Math.floor(this.phase / Math.PI);
    this.phase += this.speed * dt * (this.speed > 3.5 ? 2.5 : 3.9);
    this.stepped = this.grounded && this.speed > 0.4 && Math.floor(this.phase / Math.PI) !== before;
  }

  render(alpha: number, out: THREE.Vector3) {
    out.lerpVectors(this.prev, this.pos, alpha);
    const { g, arms, legs } = this.model, run = Math.min(1, this.speed / 6), amp = Math.min(1, this.speed / 1.6) * (0.5 + run * 0.45), t = this.phase;
    g.position.copy(out); g.position.y += Math.abs(Math.cos(t)) * 0.035 * amp - 0.02;
    g.rotation.set(-run * 0.12, this.facing, 0, 'YXZ');
    [0, 1].forEach((i) => {
      const w = Math.sin(t + i * Math.PI) * amp;
      legs[i][0].rotation.x = w; legs[i][1].rotation.x = -Math.max(0, -Math.cos(t + i * Math.PI)) * amp * 1.5;
      arms[i][0].rotation.x = -w * 0.85; arms[i][0].rotation.z = i ? 0.07 : -0.07; arms[i][1].rotation.x = 0.15 + run * 1.1;
    });
    if (!this.grounded) { legs[0][0].rotation.x = 0.5; legs[0][1].rotation.x = -0.8; }
  }
}
