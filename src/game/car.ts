import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RAPIER, type Physics } from './physics';
import type { Actions } from './input';

const COLORS = [0x9c1f24, 0xe6e6e2, 0x25282c, 0x2c5b86, 0x8c9296, 0x3f6b4f, 0xd3a63a, 0x5a2430];
export const HALF = { x: 0.88, y: 0.42, z: 2.02 };
const WHEEL_R = 0.32, REST = 0.28, HARD_Y = -0.12;
const WHEELS: [number, number][] = [[-0.8, -1.28], [0.8, -1.28], [-0.8, 1.26], [0.8, 1.26]];
const MAX_FWD = 38, MAX_REV = 8;

/** Carrozzeria: sezioni trasversali interpolate lungo l'asse, per una forma morbida senza modelli esterni. */
function loft(rows: { z: number; w: number; y0: number; y1: number; r: number }[], taper = 0.94) {
  const ring = 20, pos: number[] = [], idx: number[] = [];
  for (const s of rows) {
    const hy = (s.y1 - s.y0) / 2, cy = (s.y1 + s.y0) / 2;
    for (let i = 0; i < ring; i++) {
      const a = (i / ring) * Math.PI * 2, c = Math.cos(a), n = Math.sin(a), e = s.r;
      const x = Math.sign(c) * Math.abs(c) ** e * s.w, y = Math.sign(n) * Math.abs(n) ** e * hy;
      pos.push(x * (y > 0 ? 1 - (1 - taper) * (y / hy) : 1), cy + y, s.z);
    }
  }
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < ring; i++) {
    const a = j * ring + i, b = j * ring + ((i + 1) % ring);
    idx.push(a, a + ring, b, b, a + ring, b + ring);
  }
  for (const [j, flip] of [[0, false], [rows.length - 1, true]] as const) {
    const c = pos.length / 3; pos.push(0, (rows[j].y0 + rows[j].y1) / 2, rows[j].z);
    for (let i = 0; i < ring; i++) { const a = j * ring + i, b = j * ring + ((i + 1) % ring); if (flip) idx.push(c, b, a); else idx.push(c, a, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx.reverse());
  g.computeVertexNormals();
  return g;
}

const bodyGeo = loft([
  { z: -2.03, w: 0.66, y0: -0.2, y1: 0.05, r: 0.5 }, { z: -1.96, w: 0.79, y0: -0.27, y1: 0.16, r: 0.42 }, { z: -1.7, w: 0.85, y0: -0.29, y1: 0.24, r: 0.38 },
  { z: -1.0, w: 0.88, y0: -0.29, y1: 0.36, r: 0.36 }, { z: 0.2, w: 0.89, y0: -0.29, y1: 0.43, r: 0.34 }, { z: 1.3, w: 0.88, y0: -0.29, y1: 0.46, r: 0.34 },
  { z: 1.8, w: 0.84, y0: -0.27, y1: 0.44, r: 0.38 }, { z: 1.98, w: 0.76, y0: -0.22, y1: 0.36, r: 0.44 }, { z: 2.04, w: 0.62, y0: -0.12, y1: 0.24, r: 0.5 }]);
const cabinGeo = loft([
  { z: -0.98, w: 0.72, y0: 0.2, y1: 0.36, r: 0.4 }, { z: -0.62, w: 0.75, y0: 0.2, y1: 0.6, r: 0.4 }, { z: -0.18, w: 0.75, y0: 0.2, y1: 0.87, r: 0.4 }, { z: 0.35, w: 0.75, y0: 0.2, y1: 0.93, r: 0.4 },
  { z: 1.1, w: 0.74, y0: 0.2, y1: 0.89, r: 0.4 }, { z: 1.5, w: 0.72, y0: 0.2, y1: 0.76, r: 0.4 }, { z: 1.86, w: 0.68, y0: 0.2, y1: 0.46, r: 0.4 }], 0.78);
const roofGeo = loft([{ z: -0.16, w: 0.585, y0: 0.84, y1: 0.885, r: 0.5 }, { z: 0.35, w: 0.6, y0: 0.88, y1: 0.95, r: 0.5 }, { z: 1.1, w: 0.59, y0: 0.84, y1: 0.91, r: 0.5 }, { z: 1.42, w: 0.56, y0: 0.76, y1: 0.81, r: 0.5 }], 0.96);
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);
const paintGeo = mergeGeometries([bodyGeo, roofGeo]);
const darkGeo = mergeGeometries([at(new THREE.BoxGeometry(1.62, 0.12, 0.1), 0, -0.2, -1.99), at(new THREE.BoxGeometry(0.95, 0.13, 0.06), 0, -0.02, -2.01), at(new THREE.BoxGeometry(1.6, 0.14, 0.1), 0, -0.2, 2.0),
  ...[-1, 1].flatMap((s) => [at(new THREE.BoxGeometry(0.18, 0.11, 0.1), s * 0.93, 0.5, -0.62), at(new THREE.BoxGeometry(0.03, 0.05, 2.1), s * 0.885, -0.2, 0),
    ...[-1.28, 1.26].map((z) => at(new THREE.CylinderGeometry(0.385, 0.385, 0.05, 24).rotateZ(Math.PI / 2), s * 0.865, -0.17, z))])]);
const headGeo = mergeGeometries([-1, 1].map((s) => at(new THREE.SphereGeometry(0.13, 14, 10).scale(1.25, 0.6, 0.5), s * 0.62, 0.1, -1.95)));
const tailGeo = mergeGeometries([-1, 1].map((s) => at(new THREE.BoxGeometry(0.24, 0.14, 0.06), s * 0.64, 0.22, 2.0)));
const plateGeo = mergeGeometries([at(new THREE.BoxGeometry(0.42, 0.1, 0.02), 0, -0.13, -2.06), at(new THREE.BoxGeometry(0.36, 0.12, 0.02), 0, 0.08, 2.05)]);
const tyreGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.2, 26).rotateZ(Math.PI / 2);
const rimGeo = mergeGeometries([new THREE.CylinderGeometry(0.2, 0.2, 0.215, 18).rotateZ(Math.PI / 2), ...[0, 1, 2, 3, 4].map((i) => at(new THREE.BoxGeometry(0.225, 0.05, 0.2), 0, 0, 0.1).rotateX((i * Math.PI * 2) / 5))]);
const M = {
  glass: new THREE.MeshStandardMaterial({ color: 0x0d1418, roughness: 0.05, metalness: 0.2, envMapIntensity: 1.6 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.7 }),
  tyre: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.9 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.3, metalness: 0.8 }),
  plate: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.6 }),
};

export class Car {
  readonly group = new THREE.Group();
  readonly body: RAPIER.RigidBody;
  speed = 0; // m/s, positiva in avanti
  steer = 0;
  throttle = 0;
  slip = 0;
  impact = 0;
  private vehicle?: RAPIER.DynamicRayCastVehicleController;
  private readonly wheels: THREE.Group[] = [];
  private readonly spin = [0, 0, 0, 0];
  private readonly head = new THREE.MeshStandardMaterial({ color: 0xe9eef0, roughness: 0.1, emissive: 0xfff2d8, emissiveIntensity: 0 });
  private readonly tail = new THREE.MeshStandardMaterial({ color: 0x7a1010, roughness: 0.3, emissive: 0xff1a10, emissiveIntensity: 0 });
  private readonly p0 = new THREE.Vector3(); private readonly p1 = new THREE.Vector3();
  private readonly q0 = new THREE.Quaternion(); private readonly q1 = new THREE.Quaternion();
  private still = 0;

  constructor(private readonly ph: Physics, x: number, y: number, z: number, yaw: number, slope: THREE.Vector3, i: number) {
    const paint = new THREE.MeshPhysicalMaterial({ color: COLORS[i % COLORS.length], roughness: 0.38, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; this.group.add(o); };
    add(paintGeo, paint); add(cabinGeo, M.glass); add(darkGeo, M.dark, false); add(headGeo, this.head, false); add(tailGeo, this.tail, false); add(plateGeo, M.plate, false);
    for (const [wx, wz] of WHEELS) {
      const g = new THREE.Group(); g.add(new THREE.Mesh(tyreGeo, M.tyre), new THREE.Mesh(rimGeo, M.rim));
      g.position.set(wx, HARD_Y - REST * 0.7, wz); this.wheels.push(g); this.group.add(g);
    }
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), slope).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    this.body = ph.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y + 0.63, z).setRotation(q).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.8));
    ph.world.createCollider(RAPIER.ColliderDesc.roundCuboid(HALF.x - 0.1, HALF.y - 0.18, HALF.z - 0.1, 0.1).setTranslation(0, 0.12, 0).setMass(260).setFriction(0.25).setRestitution(0.1), this.body);
    ph.world.createCollider(RAPIER.ColliderDesc.cuboid(0.62, 0.24, 1.0).setTranslation(0, 0.62, 0.35).setMass(40).setFriction(0.25), this.body);
    // zavorra bassa: baricentro sotto l'abitacolo, l'auto non si ribalta alla prima curva
    ph.world.createCollider(RAPIER.ColliderDesc.cuboid(0.6, 0.06, 1.4).setTranslation(0, -0.22, 0).setMass(900).setSensor(true), this.body);
    this.sync(); this.sync(); this.render(1, false, false);
  }

  get active() { return !!this.vehicle; }
  get position() { return this.p1; }
  get yaw() { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.q1); return Math.atan2(-f.x, -f.z); }

  start() {
    if (this.vehicle) return;
    this.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.body.recomputeMassPropertiesFromColliders();
    const v = this.vehicle = this.ph.world.createVehicleController(this.body);
    v.indexUpAxis = 1; v.setIndexForwardAxis = 2;
    WHEELS.forEach(([x, z], i) => {
      v.addWheel({ x, y: HARD_Y, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, REST, WHEEL_R);
      v.setWheelSuspensionStiffness(i, 32); v.setWheelSuspensionCompression(i, 3.2); v.setWheelSuspensionRelaxation(i, 4.2);
      v.setWheelMaxSuspensionTravel(i, 0.22); v.setWheelMaxSuspensionForce(i, 9000);
      v.setWheelFrictionSlip(i, z < 0 ? 2.5 : 2.3); v.setWheelSideFrictionStiffness(i, 0.95);
    });
    this.still = 0;
  }

  step(a: Actions | null, dt: number) {
    const v = this.vehicle;
    if (!v) return;
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.body.rotation() as THREE.Quaternion), lv = this.body.linvel(), before = this.speed;
    this.speed = lv.x * f.x + lv.y * f.y + lv.z * f.z;
    this.impact = Math.max(0, Math.abs(before) - Math.abs(this.speed) - 0.9);
    let force = 0, brake = 0; // brake in m/s²
    const gas = a?.gas ?? 0, back = a?.brake ?? 0;
    if (gas > 0) { if (this.speed < -0.6) brake = 7.5 * gas; else force = gas * 5200 * Math.max(0, 1 - (this.speed / MAX_FWD) ** 2) * (this.speed < 12 ? 1 : 12 / this.speed) ; }
    if (back > 0) { if (this.speed > 0.6) brake = 8 * back; else force = -back * 3400 * Math.max(0, 1 - this.speed / -MAX_REV); }
    if (!gas && !back) brake = a && Math.abs(this.speed) > 0.4 ? 0.5 : 5;
    this.throttle += ((force ? Math.max(gas, back) : 0) - this.throttle) * 0.15;
    // sterzo piu' dolce in velocita'
    const lim = 0.62 / (1 + Math.max(0, Math.abs(this.speed) - 3) * 0.085), want = -(a?.x ?? 0) * lim;
    this.steer += Math.max(-dt * 2.6, Math.min(dt * 2.6, want - this.steer));
    const hand = a?.handbrake ?? false;
    if (hand) { brake = Math.max(brake, 6); force = 0; }
    this.slip = 0;
    let ground = 0;
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      if (front) v.setWheelSteering(i, this.steer);
      // l'asse in avanti del controller e' +z, l'auto guarda verso -z
      v.setWheelEngineForce(i, -force / 4);
      if (v.wheelIsInContact(i)) ground += 0.25;
      v.setWheelFrictionSlip(i, hand && !front ? 1.9 : front ? 3 : 2.8);
      const s = v.wheelSideImpulse(i); if (s !== null) this.slip = Math.max(this.slip, Math.abs(s));
    }
    v.updateVehicle(dt, undefined, undefined, (c) => c.parent()?.handle !== this.body.handle && !c.isSensor());
    const drag = 0.42 * Math.hypot(lv.x, lv.y, lv.z);
    this.body.applyImpulse({ x: -lv.x * drag * dt, y: 0, z: -lv.z * drag * dt }, true);
    // I freni del controller calano con la velocita' e non fermano mai l'auto: decelerazione costante lungo l'asse,
    // mai oltre l'arresto, cosi' tiene anche in pendenza.
    const now = this.body.linvel(), along = now.x * f.x + now.y * f.y + now.z * f.z;
    const dv = -Math.sign(along) * Math.min(Math.abs(along), brake * ground * dt) * this.body.mass();
    this.body.applyImpulse({ x: f.x * dv, y: f.y * dv, z: f.z * dv }, true);
    // senza guidatore torna un corpo fisso appena e' ferma
    this.still = Math.hypot(lv.x, lv.y, lv.z) < 0.06 ? this.still + dt : 0;
    if (!a && this.still > 0.6) this.stop();
  }

  private stop() {
    this.ph.world.removeVehicleController(this.vehicle!);
    this.vehicle = undefined; this.speed = 0; this.throttle = 0;
    this.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
  }

  /** Rimette l'auto sulle ruote. */
  upright(x: number, y: number, z: number, yaw: number) {
    this.body.setTranslation({ x, y: y + 0.8, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.speed = 0; this.sync(); this.sync();
  }

  sync() {
    this.p0.copy(this.p1); this.q0.copy(this.q1);
    this.p1.copy(this.body.translation() as THREE.Vector3); this.q1.copy(this.body.rotation() as THREE.Quaternion);
  }

  render(alpha: number, lights: boolean, braking: boolean) {
    this.group.position.lerpVectors(this.p0, this.p1, alpha); this.group.quaternion.slerpQuaternions(this.q0, this.q1, alpha);
    this.head.emissiveIntensity = lights ? 5 : 0; this.tail.emissiveIntensity = braking ? 3.5 : lights ? 1 : 0;
    if (!this.vehicle) return;
    this.wheels.forEach((w, i) => {
      const s = this.vehicle!.wheelSuspensionLength(i) ?? REST;
      w.position.y = HARD_Y - s; this.spin[i] -= (this.speed / WHEEL_R) / 60;
      w.rotation.set(this.spin[i], i < 2 ? this.steer : 0, 0, 'YXZ');
    });
  }
}
