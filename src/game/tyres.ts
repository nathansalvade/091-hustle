import * as THREE from 'three';
import { mix } from './shape';

/** Contatto di una ruota con la strada, aggiornato dalla fisica a ogni passo. */
export interface Trace { on: boolean; p: THREE.Vector3; n: THREE.Vector3; /** quanto striscia la gomma, da 0 a 1 */ skid: number; half: number }

const MAX = 6000, STEP = 0.22, PUFFS = 220;
/** Passi di fisica senza segno che non interrompono la traccia; lato minimo dei pezzi sui gradini e sporgenza dai bordi, in metri. */
const BRIDGE = 12, CELL = 0.03, EDGE = 0.035;
/** Angolo di un tratto: punto sul suolo e posizione lungo il tratto, da 0 a 1. */
interface Corner { p: THREE.Vector3; v: number }
interface Strip { p: THREE.Vector3; l: THREE.Vector3; r: THREE.Vector3; a: number; joined: boolean; idle: number; from: number; /** vertici dell'ultimo tratto */ tail: [number, number][] }

/** Strisce nere lasciate dalle gomme che slittano. Le piu' vecchie cedono il posto alle nuove. */
export class Skids {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** Tratti disegnati finora. */
  count = 0;
  private readonly pos = new THREE.BufferAttribute(new Float32Array(MAX * 12), 3);
  private readonly nor = new THREE.BufferAttribute(new Float32Array(MAX * 12), 3);
  private readonly col = new THREE.BufferAttribute(new Float32Array(MAX * 16), 4);
  private readonly last = new WeakMap<Trace, Strip>();
  private readonly dir = new THREE.Vector3(); private readonly side = new THREE.Vector3();

  /** `ground`: quota del suolo visibile vicino a un punto; senza, il nastro resta piatto fra un contatto e l'altro. */
  constructor(private readonly ground: (x: number, y: number, z: number) => number = (_x, y) => y) {
    const g = new THREE.BufferGeometry(), idx = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) idx.set([0, 1, 2, 1, 3, 2].map((k) => i * 4 + k), i * 6);
    g.setAttribute('position', this.pos); g.setAttribute('normal', this.nor); g.setAttribute('color', this.col); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.75, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 1;
  }

  clear() { this.count = 0; this.mesh.geometry.setDrawRange(0, 0); }

  track(t: Trace) {
    const o = this.last.get(t);
    if (!t.on || t.skid < 0.06) {
      // un sobbalzo su un cordolo non spezza la traccia; se la gomma smette davvero di strisciare, la fine sfuma
      if (o && ++o.idle > BRIDGE) { this.fade(o); this.last.delete(t); }
      return;
    }
    const p = t.p.clone();
    if (!o) { this.last.set(t, { p, l: p.clone(), r: p.clone(), a: 0, joined: false, idle: 0, from: 0, tail: [] }); return; }
    o.idle = 0;
    const d = this.dir.subVectors(p, o.p).length();
    if (d < STEP) return;
    if (d > 3) { this.fade(o); this.last.delete(t); return; } // auto rimessa in piedi altrove
    // il nastro e' largo quanto la gomma e perpendicolare al moto, non all'auto: di traverso la traccia si allarga
    this.side.crossVectors(this.dir.divideScalar(d), t.n).normalize().multiplyScalar(t.half);
    const l = this.drop(p.clone().sub(this.side)), r = this.drop(p.clone().add(this.side)), a = Math.min(0.88, 0.25 + t.skid * 0.65);
    if (!o.joined) { this.drop(o.l.copy(o.p).sub(this.side)); this.drop(o.r.copy(o.p).add(this.side)); }
    o.tail = []; o.from = o.a;
    const n = Math.ceil(d / 0.5); let p0: Corner = { p: o.l, v: 0 }, q0: Corner = { p: o.r, v: 0 };
    for (let i = 1; i <= n; i++) {
      const v = i / n, p1 = i === n ? { p: l, v } : this.between({ p: o.l, v: 0 }, { p: l, v: 1 }, v), q1 = i === n ? { p: r, v } : this.between({ p: o.r, v: 0 }, { p: r, v: 1 }, v);
      this.lay([p0, q0, p1, q1], t.n, o, a); p0 = p1; q0 = q1;
    }
    this.mesh.geometry.setDrawRange(0, Math.min(this.count, MAX) * 6);
    o.p = p; o.l = l; o.r = r; o.a = a; o.joined = true;
  }

  /** Posa un punto sul suolo. Conta il piu' alto fra i vicini: sui gradini il segno scende davanti al bordo di pietra, non dentro. */
  private drop(p: THREE.Vector3) {
    const y = p.y; p.y = this.ground(p.x, y, p.z);
    for (const [x, z] of [[-EDGE, 0], [EDGE, 0], [0, -EDGE], [0, EDGE]]) p.y = Math.max(p.y, this.ground(p.x + x, y, p.z + z));
    return p;
  }
  private between(a: Corner, b: Corner, k = 0.5): Corner { return { p: this.drop(a.p.clone().lerp(b.p, k)), v: a.v + (b.v - a.v) * k }; }

  /** Stende un tratto sul suolo: dove il suolo fa un gradino lo divide, finche' ogni pezzo aderisce. */
  private lay(q: [Corner, Corner, Corner, Corner], n: THREE.Vector3, o: Strip, a: number) {
    const [l0, r0, l1, r1] = q, off = (m: Corner, x: Corner, y: Corner) => Math.abs(m.p.y - (x.p.y + y.p.y) / 2), size = (x: Corner, y: Corner) => Math.hypot(x.p.x - y.p.x, x.p.z - y.p.z);
    const l = this.between(l0, l1), r = this.between(r0, r1), s = this.between(l0, r0), e = this.between(l1, r1);
    const along = size(l0, l1) > CELL ? Math.max(off(l, l0, l1), off(r, r0, r1)) : 0, across = size(l0, r0) > CELL ? Math.max(off(s, l0, r0), off(e, l1, r1)) : 0;
    if (Math.max(along, across) > 0.01) {
      if (along >= across) { this.lay([l0, r0, l, r], n, o, a); this.lay([l, r, l1, r1], n, o, a); } else { this.lay([l0, s, l1, e], n, o, a); this.lay([s, r0, e, r1], n, o, a); }
      return;
    }
    const i = this.count++ % MAX;
    q.forEach(({ p, v }, k) => { this.pos.setXYZ(i * 4 + k, p.x, p.y + 0.018, p.z); this.nor.setXYZ(i * 4 + k, n.x, n.y, n.z); this.col.setXYZW(i * 4 + k, 1, 1, 1, mix(o.from, a, v)); o.tail.push([i * 4 + k, v]); });
    for (const b of [this.pos, this.nor, this.col]) { b.addUpdateRange(i * 4 * b.itemSize, 4 * b.itemSize); b.needsUpdate = true; }
  }

  /** L'ultimo tratto svanisce, invece di finire con un taglio netto. */
  private fade(o: Strip) {
    for (const [i, v] of o.tail) { this.col.setW(i, o.from * (1 - v)); this.col.addUpdateRange(i * 4, 4); }
    if (o.tail.length) this.col.needsUpdate = true;
  }
}

/** Fumo delle gomme. */
export class Smoke {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly pos = new THREE.BufferAttribute(new Float32Array(PUFFS * 3), 3);
  private readonly look = new THREE.BufferAttribute(new Float32Array(PUFFS * 2), 2); // diametro, opacita'
  private readonly vel = new Float32Array(PUFFS * 3);
  private readonly age = new Float32Array(PUFFS).fill(9);
  private readonly due = new WeakMap<Trace, number>();
  private next = 0; private alive = false;

  constructor() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', this.pos); g.setAttribute('aLook', this.look);
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uH: { value: 700 }, uLight: { value: 1 } },
      vertexShader: 'attribute vec2 aLook; varying float vA; uniform float uH; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=min(400.,aLook.x*uH*projectionMatrix[1][1]*.5/max(.3,-p.z)); vA=aLook.y*smoothstep(.4,2.5,-p.z); }',
      fragmentShader: `varying float vA; uniform float uLight; void main(){ vec2 q=gl_PointCoord*2.-1.; float d=dot(q,q); float a=vA*(1.-smoothstep(0.,1.,d)); if(a<.004) discard; gl_FragColor=vec4(vec3(.78,.79,.81)*uLight,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 3; this.points.visible = false;
  }

  emit(t: Trace, dt: number) {
    if (!t.on || t.skid < 0.3) return;
    let n = (this.due.get(t) ?? 0) + dt * 34 * t.skid;
    for (; n > 1; n--) {
      const i = this.next++ % PUFFS, r = () => Math.random() - 0.5;
      this.pos.setXYZ(i, t.p.x + r() * 0.3, t.p.y + 0.12, t.p.z + r() * 0.3); this.vel.set([r() * 1.2, 0.5 + Math.random() * 0.6, r() * 1.2], i * 3);
      this.age[i] = 0; this.look.setXY(i, 0.4, 0.3 * t.skid); this.alive = true;
    }
    this.due.set(t, n);
  }

  update(dt: number, height: number, light: number) {
    const u = this.points.material.uniforms; u.uH.value = height; u.uLight.value = light;
    this.points.visible = this.alive;
    if (!this.alive) return;
    this.alive = false;
    for (let i = 0; i < PUFFS; i++) {
      const a = this.age[i] += dt, k = Math.max(0, 1 - a / 1.7), v = this.vel;
      if (k <= 0) { this.look.setXY(i, 0, 0); continue; }
      this.alive = true;
      this.pos.setXYZ(i, this.pos.getX(i) + v[i * 3] * dt, this.pos.getY(i) + v[i * 3 + 1] * dt, this.pos.getZ(i) + v[i * 3 + 2] * dt);
      this.look.setXY(i, 0.45 + a * 1.7, 0.26 * k * k);
    }
    this.pos.needsUpdate = this.look.needsUpdate = true;
  }
}
