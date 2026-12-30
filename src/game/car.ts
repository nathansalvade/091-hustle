import * as THREE from 'three';
import { RAPIER, type Physics } from './physics';
import type { Actions } from './input';
import { CARS, type CarSpec, type CarType } from './carspec';
import { CarModel, RIDE, SAG } from './carmodel';
import { clamp, mix, smooth } from './shape';
import { Gearbox } from './gearbox';
import type { Trace } from './tyres';

const MAX_REV = 8;

/**
 * Forza laterale di una gomma rispetto al carico: cresce fino a circa 8 gradi di deriva, poi la gomma striscia e tiene meno.
 */
export const grip = (slip: number) => { const a = Math.abs(slip) / 0.14; return a < 1 ? Math.sin(a * Math.PI / 2) : mix(1, 0.8, smooth(1, 3.5, a)); };

/** Oltre questa distanza, in metri, un ostacolo non cambia il fascio dei fari. */
export const BEAM = 12;
/** Fascio dei fari con un ostacolo a `d` metri: la luce che lo colpisce resta quella di un muro a 12 m, invece di crescere senza limite. */
export const beam = (d: number) => ({ power: Math.min(1, Math.max(d, 0.15) / BEAM) ** 1.3, angle: mix(1.1, 0.52, smooth(0.5, 7, d)) });

export class Car {
  readonly group: THREE.Group;
  readonly body: RAPIER.RigidBody;
  readonly spec: CarSpec;
  readonly type: CarType;
  /** Colore della carrozzeria. */ readonly tint: number;
  readonly model: CarModel;
  readonly traces: Trace[];
  speed = 0; // m/s, positiva in avanti
  steer = 0;
  throttle = 0;
  /** Quanto stridono le gomme, da 0 a 1. */
  skid = 0;
  /** Angolo fra dove guarda l'auto e dove va, in radianti. */
  drift = 0;
  /** Forza dell'urto appena avvenuto: cambio di velocita' in m/s, 0 se non c'e' stato. */
  impact = 0;
  readonly box: Gearbox;
  private vehicle?: RAPIER.DynamicRayCastVehicleController;
  private readonly wheels: [number, number][];
  private readonly hard: number;
  private readonly spin = [0, 0, 0, 0]; private readonly spin0 = [0, 0, 0, 0];
  private readonly rate = [0, 0, 0, 0]; private readonly travel = [SAG, SAG, SAG, SAG];
  private slide = 0; // 0 = aderenza piena, 1 = derapata in corso
  private readonly p0 = new THREE.Vector3(); private readonly p1 = new THREE.Vector3();
  private readonly q0 = new THREE.Quaternion(); private readonly q1 = new THREE.Quaternion();
  private still = 0;
  /** Velocita' e rotazione appena prima del passo della fisica: dal confronto si capisce quanto e' forte un urto. */
  private readonly v0 = new THREE.Vector3(); private readonly w0 = new THREE.Vector3();
  private readonly shell: RAPIER.Collider[] = [];
  private quiet = 0; private last = 0; private shaken = 0;

  constructor(private readonly ph: Physics, x: number, y: number, z: number, yaw: number, slope: THREE.Vector3, i: number, type: CarType = 'berlina', model?: CarModel) {
    this.type = type; this.tint = CARS[type].colors[i % CARS[type].colors.length];
    const s = this.spec = CARS[type], h = s.half, c = s.cabin;
    this.model = model ?? new CarModel(type, i); this.group = this.model.group;
    this.wheels = [[-s.track, s.front], [s.track, s.front], [-s.track, s.rear], [s.track, s.rear]];
    this.hard = s.radius + SAG - RIDE; this.box = new Gearbox(s.vmax, s.gears);
    this.traces = this.wheels.map(() => ({ on: false, p: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0), skid: 0, half: s.tyre / 2 }));
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), slope).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw));
    this.body = ph.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(x, y + RIDE, z).setRotation(q).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.8));
    const add = (d: RAPIER.ColliderDesc, mass: number) => ph.world.createCollider(d.setMass(s.mass * mass).setFriction(0.25).setRestitution(0.1), this.body);
    this.shell.push(add(RAPIER.ColliderDesc.roundCuboid(h.x - 0.1, (h.y1 - h.y0) / 2 - 0.1, h.z - 0.1, 0.1).setTranslation(0, (h.y0 + h.y1) / 2 - RIDE, 0), 0.3));
    this.shell.push(add(RAPIER.ColliderDesc.cuboid(c.x, c.y, c.z).setTranslation(0, h.y1 + c.y - RIDE, c.at), 0.03));
    // zavorra bassa: baricentro sotto l'abitacolo, l'auto non si ribalta alla prima curva
    add(RAPIER.ColliderDesc.cuboid(0.7, 0.06, 1.5).setTranslation(0, -0.22, 0).setSensor(true), 0.67);
    this.sync(); this.sync(); this.render(1, false, false);
  }

  /** Giri del motore da 0 a 1: gli stessi per strumenti e suono. */
  get revs() { return this.box.revs; }

  /** Marcia da mostrare: R in retromarcia, altrimenti D e il rapporto innestato. */
  get gear() { return this.speed < -0.5 ? 'R' : `D${this.box.gear + 1}`; }

  get active() { return !!this.vehicle; }
  get position() { return this.p1; }
  get yaw() { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.q1); return Math.atan2(-f.x, -f.z); }

  start() {
    if (this.vehicle) return;
    this.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.body.recomputeMassPropertiesFromColliders();
    const v = this.vehicle = this.ph.world.createVehicleController(this.body);
    v.indexUpAxis = 1; v.setIndexForwardAxis = 2;
    // ferma, ogni auto ha la stessa altezza: chi e' piu' morbido parte da una molla piu' lunga
    const k = this.spec.stiff;
    this.wheels.forEach(([x, z], i) => {
      v.addWheel({ x, y: this.hard, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SAG + 9.81 / 4 / k, this.spec.radius);
      v.setWheelSuspensionStiffness(i, k); v.setWheelSuspensionCompression(i, 3.2 * Math.sqrt(k / 32)); v.setWheelSuspensionRelaxation(i, 4.2 * Math.sqrt(k / 32));
      v.setWheelMaxSuspensionTravel(i, 0.22); v.setWheelMaxSuspensionForce(i, this.spec.mass * 7.5);
      // il controller tiene solo le sospensioni: l'aderenza la calcola `tyres`
      v.setWheelSideFrictionStiffness(i, 0); v.setWheelFrictionSlip(i, 0);
    });
    this.still = 0;
  }

  step(a: Actions | null, dt: number) {
    const v = this.vehicle, s = this.spec;
    if (!v) return;
    const q = this.body.rotation() as THREE.Quaternion, f = new THREE.Vector3(0, 0, -1).applyQuaternion(q), side = new THREE.Vector3(1, 0, 0).applyQuaternion(q), lv = new THREE.Vector3().copy(this.body.linvel() as THREE.Vector3);
    this.speed = lv.dot(f);
    const lateral = lv.dot(side), pace = Math.hypot(this.speed, lateral);
    this.drift = this.speed > 2 ? Math.atan2(lateral, this.speed) : 0;
    let drive = 0, brake = 0; // m/s²
    const gas = a?.gas ?? 0, back = a?.brake ?? 0, hand = a?.handbrake ?? false;
    if (gas > 0) { if (this.speed < -0.6) brake = s.stop * 0.94 * gas; else drive = gas * s.accel * Math.max(0, 1 - (this.speed / s.vmax) ** 2) * Math.min(1, s.launch / Math.max(1, this.speed)); }
    if (back > 0) { if (this.speed > 0.6) brake = s.stop * back; else drive = -back * mix(5.2, 3, smooth(0.5, 3, -this.speed)) * Math.max(0, 1 - this.speed / -MAX_REV); } // da fermo spinge di piu': deve staccarsi da cordoli e muretti
    if (!gas && !back) brake = a && Math.abs(this.speed) > 0.4 ? 0.5 : 5;
    this.throttle += ((drive ? Math.max(gas, back) : 0) - this.throttle) * 0.15;
    this.box.step(this.speed, this.throttle, this.skid, dt);
    if (hand) { brake = Math.max(brake, Math.abs(a?.x ?? 0) > 0.2 && pace > 5 ? 2.6 : mix(6.4, 2.2, smooth(0.08, 0.35, Math.abs(this.drift)))); drive = 0; }

    // derapata: parte col freno a mano in curva (o quando il retro ha gia' perso aderenza col gas) e si regge finche' l'auto e' di traverso
    const across = Math.abs(this.drift), entering = hand && pace > 5 && Math.abs(a?.x ?? 0) > 0.2, holding = across > 0.14 && pace > 4 && gas > 0.2;
    this.slide = clamp(this.slide + (entering ? 5 : holding ? 1.2 : across > 0.14 ? -0.9 : -2.6) * dt);

    // lo sterzo non chiede piu' di quanto le gomme tengano; in derapata le ruote cercano da sole la direzione del moto (controsterzo)
    const lim = Math.min(s.lock, Math.atan(((s.rear - s.front) * 8.2 * s.grip) / Math.max(1, this.speed ** 2)) + 0.05), help = this.slide * clamp(this.drift, -0.75, 0.75) * 0.85;
    const want = clamp(-(a?.x ?? 0) * mix(lim, Math.max(lim, 0.34), this.slide) - help, -0.72, 0.72), rate = mix(s.quick, 5, this.slide) * dt;
    this.steer += clamp(want - this.steer, -rate, rate);

    for (let i = 0; i < 2; i++) v.setWheelSteering(i, this.steer);
    v.updateVehicle(dt, undefined, undefined, (c) => c.parent()?.handle !== this.body.handle && !c.isSensor());
    const ground = this.tyres(v, drive, hand, gas, dt); this.model.shade.visible = ground > 0.2;

    const drag = 0.00035 * s.mass * lv.length();
    this.body.applyImpulse({ x: -lv.x * drag * dt, y: 0, z: -lv.z * drag * dt }, true);
    // oltre un certo angolo un aiuto evita il testacoda; le mani ferme raddrizzano l'auto
    const spin = this.body.angvel(), m = this.body.mass();
    if (ground > 0.4 && this.slide > 0.05) { const over = Math.max(0, across - 0.55) * Math.sign(this.drift); this.body.applyTorqueImpulse({ x: 0, y: m * dt * this.slide * (-over * 16 - spin.y * (1.2 + across * 1.8)), z: 0 }, true); }
    // Decelerazione costante lungo l'asse, mai oltre l'arresto, cosi' l'auto si ferma davvero e tiene anche in pendenza.
    const now = this.body.linvel(), along = now.x * f.x + now.y * f.y + now.z * f.z;
    const dv = -Math.sign(along) * Math.min(Math.abs(along), brake * ground * dt) * m;
    this.body.applyImpulse({ x: f.x * dv, y: f.y * dv, z: f.z * dv }, true);
    // senza guidatore torna un corpo fisso appena e' ferma
    this.still = lv.length() < 0.06 ? this.still + dt : 0;
    this.v0.copy(this.body.linvel() as THREE.Vector3); this.w0.copy(this.body.angvel() as THREE.Vector3);
    if (!a && this.still > 0.6) this.stop();
  }

  /**
   * Da chiamare dopo il passo della fisica. Un urto e' un cambio di velocita' che gomme e gravita' non spiegano: qui si misura,
   * lascia l'ammaccatura e si toglie la spinta verso l'alto che gli spigoli delle maglie danno a torto.
   */
  feel(dt: number) {
    this.impact = 0; if (!this.vehicle) return;
    const v = this.body.linvel(), w = this.body.angvel(), dx = v.x - this.v0.x, dz = v.z - this.v0.z, hit = Math.hypot(dx, dz); this.quiet -= dt; this.shaken -= dt;
    if (hit > 0.9) {
      this.shaken = 0.35;
      if (this.quiet <= 0 || hit > this.last * 1.4) { this.impact = hit; this.quiet = 0.16; this.last = hit; }
      if (hit > 2.2) this.crumple(dx / hit, dz / hit, hit);
    }
    if (this.shaken <= 0) return;
    // un'auto pesa piu' di una tonnellata: contro un muro si ferma, scarta o gira, non decolla e non rotola
    const up = Math.max(this.v0.y, 0) + 0.25 + Math.min(1.1, hit * 0.09), n = new THREE.Vector3(0, 1, 0).applyQuaternion(this.body.rotation() as THREE.Quaternion);
    if (v.y > up) this.body.setLinvel({ x: v.x, y: up, z: v.z }, true);
    const yaw = clamp(w.y, -4.2, 4.2), tip = Math.hypot(w.x, w.z), most = n.y > 0.75 ? 1.7 : 4, k = tip > most ? most / tip : 1;
    if (k < 1 || yaw !== w.y) this.body.setAngvel({ x: w.x * k, y: yaw, z: w.z * k }, true);
  }

  /** Ammacca la lamiera nel punto toccato; `x`, `z`: verso della spinta ricevuta. */
  private crumple(x: number, z: number, hit: number) {
    const q = (this.body.rotation() as THREE.Quaternion), inv = new THREE.Quaternion(q.x, q.y, q.z, q.w).invert(), t = this.body.translation(), dir = new THREE.Vector3(x, 0, z).applyQuaternion(inv), h = this.spec.half;
    let most = 0; const at = new THREE.Vector3(), p = new THREE.Vector3();
    for (const c of this.shell) this.ph.world.contactPairsWith(c, (o) => this.ph.world.contactPair(c, o, (m) => { for (let i = 0; i < m.numSolverContacts(); i++) { const f = m.contactImpulse(i), s = m.solverContactPoint(i); if (s && f > most) { most = f; at.copy(s as THREE.Vector3); } } }));
    // il punto vero se la fisica lo conosce ancora, altrimenti il bordo dell'auto da cui arriva la spinta
    if (most > 0) p.copy(at).sub(t as THREE.Vector3).applyQuaternion(inv); else { const k = Math.min(h.x / Math.max(0.01, Math.abs(dir.x)), h.z / Math.max(0.01, Math.abs(dir.z))); p.set(-dir.x * k, 0, -dir.z * k); }
    this.model.dent(p.set(clamp(p.x, -h.x, h.x), clamp(p.y + RIDE, h.y0 + 0.1, h.y1), clamp(p.z, -h.z, h.z)), dir, Math.min(0.2, (hit - 1.6) * 0.017));
  }

  /** Aderenza, slittamento e rotazione di ogni ruota. Restituisce la quota di ruote a terra. */
  private tyres(v: RAPIER.DynamicRayCastVehicleController, drive: number, hand: boolean, gas: number, dt: number) {
    const s = this.spec, m = this.body.mass(), q = this.body.rotation() as THREE.Quaternion, up = new THREE.Vector3(0, 1, 0).applyQuaternion(q), com = this.body.worldCom();
    const lin = new THREE.Vector3().copy(this.body.linvel() as THREE.Vector3), ang = new THREE.Vector3().copy(this.body.angvel() as THREE.Vector3), driven = s.drive === 'tutte' ? 4 : 2;
    const push: [THREE.Vector3, THREE.Vector3][] = []; let ground = 0; this.skid = 0;
    for (let i = 0; i < 4; i++) {
      const t = this.traces[i], front = i < 2, p = v.wheelIsInContact(i) ? v.wheelContactPoint(i) : null;
      this.spin0[i] = this.spin[i]; this.travel[i] = v.wheelSuspensionLength(i) ?? SAG; t.on = !!p; t.skid = 0;
      const locked = hand && !front, powered = driven === 4 || !front;
      if (!p) { this.rate[i] = locked ? 0 : this.rate[i] + (powered ? drive * 4 : 0) * dt; this.spin[i] += this.rate[i] * dt; continue; }
      ground += 0.25; t.p.copy(p as THREE.Vector3); t.n.copy((v.wheelContactNormal(i) ?? up) as THREE.Vector3);
      const load = clamp(v.wheelSuspensionForce(i) ?? 0, 0, m * 6), arm = new THREE.Vector3(p.x - com.x, p.y - com.y, p.z - com.z), at = ang.clone().cross(arm).add(lin);
      const fwd = new THREE.Vector3(front ? -Math.sin(this.steer) : 0, 0, front ? -Math.cos(this.steer) : -1).applyQuaternion(q); fwd.addScaledVector(t.n, -fwd.dot(t.n)).normalize();
      const lat = new THREE.Vector3().crossVectors(fwd, t.n), vx = at.dot(fwd), vy = at.dot(lat), slip = Math.atan2(vy, Math.abs(vx) + 0.6);
      // il retro tiene un po' piu' del davanti, tranne quando si derapa
      const mu = s.grip * (front ? 1 : locked ? 0.5 : mix(1.16, 0.7 / s.slide, this.slide)), most = mu * load;
      const wanted = powered && !locked ? (drive * m * (1 + this.slide * 0.45)) / driven : 0, pull = clamp(wanted, -most * 0.92, most * 0.92);
      const left = Math.sqrt(Math.max(0.3, 1 - (pull / Math.max(1, most)) ** 2 * 0.75));
      const cancel = (Math.abs(vy) * m * 0.23) / dt, force = -Math.sign(vy) * Math.min(cancel, most * grip(slip) * left);
      const imp = lat.clone().multiplyScalar(force * dt).addScaledVector(fwd, pull * dt);
      // applicata piu' in alto del suolo: meno rollio, niente ribaltamenti
      push.push([imp, new THREE.Vector3(p.x, p.y, p.z).addScaledVector(up, -arm.dot(up) * s.flat)]);
      // rotazione vera: rotola con la strada, si blocca col freno a mano, pattina se il gas supera l'aderenza
      const spare = gas > 0.5 && powered && !locked ? Math.max(0, wanted / Math.max(1, most) - 0.8) * 10 + (front ? 0 : this.slide * 7) : 0, goal = locked ? 0 : (vx + spare) / s.radius;
      this.rate[i] += (goal - this.rate[i]) * (1 - Math.exp(-dt * (locked ? 40 : 18))); this.spin[i] += this.rate[i] * dt;
      const scrub = Math.hypot(Math.abs(slip) > 0.21 ? vy : 0, vx - this.rate[i] * s.radius);
      t.skid = smooth(1.3, 5, scrub) * smooth(0.05, 0.3, load / (m * 2.45)); this.skid = Math.max(this.skid, t.skid);
    }
    for (const [i, p] of push) this.body.applyImpulseAtPoint(i, p, true);
    return ground;
  }

  private stop() {
    this.ph.world.removeVehicleController(this.vehicle!);
    this.vehicle = undefined; this.speed = 0; this.throttle = 0; this.box.reset(); this.slide = this.skid = this.drift = 0; this.rate.fill(0);
    this.body.setBodyType(RAPIER.RigidBodyType.Fixed, true);
  }

  /** Toglie l'auto dal mondo. `keep`: resta il modello, che serve ancora a chi l'ha prestato. */
  remove(keep = false) {
    if (this.vehicle) this.ph.world.removeVehicleController(this.vehicle);
    this.vehicle = undefined; this.ph.world.removeRigidBody(this.body); if (!keep) { this.group.removeFromParent(); this.model.dispose(); }
  }

  /** Rimette l'auto sulle ruote. */
  upright(x: number, y: number, z: number, yaw: number) {
    this.body.setTranslation({ x, y: y + 0.8, z }, true);
    this.body.setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }, true);
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.speed = 0; this.slide = 0; this.sync(); this.sync();
  }

  sync() {
    this.p0.copy(this.p1); this.q0.copy(this.q1);
    this.p1.copy(this.body.translation() as THREE.Vector3); this.q1.copy(this.body.rotation() as THREE.Quaternion);
  }

  render(alpha: number, lights: boolean, braking: boolean, driven = false) {
    this.group.position.lerpVectors(this.p0, this.p1, alpha); this.group.quaternion.slerpQuaternions(this.q0, this.q1, alpha);
    this.model.light(lights ? 5 : driven ? 1.6 : 0.12, braking ? 4 : lights ? 1.3 : 0.12);
    this.model.pose(this.spin.map((v, i) => mix(this.spin0[i], v, alpha)), this.rate, this.travel, this.steer, this.spec.radius);
  }
}
