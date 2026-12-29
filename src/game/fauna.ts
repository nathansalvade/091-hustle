import * as THREE from 'three';
import { random } from '../world/detail';
import type { Crowd, View, Walker } from './crowd';
import { lerpAngle } from './figure';
import { beast, Body, LAKE, type Kind } from './fur';
import type { Node } from './paths';
import type { Physics } from './physics';
import { clamp, mix } from './shape';

const DOGS = ['labrador', 'lupo', 'meticcio', 'nero'], CATS = ['tigrato', 'rosso', 'micio'], DOVES = ['piccione', 'piccione2'], TAU = Math.PI * 2;
/** Quanti animali al massimo, con qualita' 1. */
const MOST = { dogs: 4, cats: 3, doves: 16, gulls: 4, swans: 3, ducks: 6 };
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a)), ease = (dt: number, k: number) => 1 - Math.exp(-dt * k);

/** Andatura a quattro zampe: passo in quattro tempi che diventa trotto; i piedi a terra non scivolano. `sit` da 0 a 1. */
export function trot(b: Body, phase: number, speed: number, sit: number, time: number, wag: number) {
  const k = b.kind.scale, o = b.bones, leg = b.rest.anca0.y, low = 1 - (0.5 - b.kind.height / k) / 0.36, fast = clamp(speed / Math.sqrt(9.81 * leg) * 1.6 - 0.5, 0, 1), go = Math.min(1, speed / (0.25 * leg / 0.46 + 0.02));
  b.reset(); const duty = mix(0.64, 0.42, fast), reach = Math.asin(clamp(gaitLength(b, speed) * duty / 2 / leg, 0, 0.75)) * go * (1 - sit);
  const pitch = sit * (0.75 - (1 - low) * 0.6), root = o.bacino, breathe = Math.sin(time * 2.2) * 0.008;
  root.position.y = mix(b.rest.bacino.y - Math.abs(reach) * leg * 0.10 + Math.sin(phase * TAU * 2) * 0.012 * leg * go, k * (0.17 * low + 0.055), sit); root.rotation.x = pitch;
  o.petto.rotation.set(breathe, Math.sin(phase * TAU) * 0.05 * go, 0);
  for (const s of [0, 1] as const) for (const front of [0, 1] as const) {
    const p = (((phase + s * 0.5 + front * mix(0.22, 0.5, fast)) % 1) + 1) % 1, down = p < duty, a = down ? mix(reach, -reach, p / duty) : mix(-reach, reach, (1 - Math.cos((p - duty) / (1 - duty) * Math.PI)) / 2), f = down ? 0 : Math.sin((p - duty) / (1 - duty) * Math.PI) * go * (1 - sit) * mix(0.55, 1, fast);
    if (front) { o[`spalla${s}`].rotation.x = a + f * 0.45 - pitch; o[`gomito${s}`].rotation.x = -f * 0.75; o[`zampa${s}`].rotation.x = -f * 0.85; }
    else { o[`anca${s}`].rotation.set(a + f * 0.35 + sit * 0.95 - pitch, 0, (s ? 1 : -1) * sit * 0.16); o[`ginocchio${s}`].rotation.x = -f * 0.75 - sit * 1.45; o[`garretto${s}`].rotation.x = f * 0.55 + sit * 1.85; }
  }
  o.collo.rotation.set(-pitch * 0.45 + Math.sin(phase * TAU * 2) * 0.03 * go, Math.sin(time * 0.4) * 0.12 * (1 - go), 0); o.testa.rotation.set(-pitch * 0.4, Math.sin(time * 0.53) * 0.35 * (1 - go), 0);
  o.coda1.rotation.set(-pitch * 0.8 + 0.12 * go, Math.sin(time * 11) * wag, 0); o.coda2.rotation.set(0.1, Math.sin(time * 11 - 0.7) * wag * 1.2, 0);
}
/** Metri percorsi in un ciclo completo. */
export const gaitLength = (b: Body, speed: number) => { const l = b.rest.anca0.y; return l * (1.35 + clamp(speed / Math.sqrt(9.81 * l), 0, 2) * 1.25); };

class Animal {
  readonly pos = new THREE.Vector3(); readonly goal = new THREE.Vector3(); readonly from = new THREE.Vector3();
  yaw = 0; speed = 0; phase = Math.random(); time = Math.random() * 50; timer = 0; mood = 'fermo'; live = false; sit = 0; owner: Walker | null = null; leash: THREE.Mesh | null = null; group = 0; span = 1; roll = 0;
  constructor(readonly body: Body, readonly kind: 'dogs' | 'cats' | 'doves' | 'gulls' | 'swans' | 'ducks') {}
}

/** Guinzaglio: un cordino che pende fra la mano e il collare. */
const STRAP = new THREE.MeshStandardMaterial({ color: 0x5a1f1c, roughness: 0.7 }), SEG = 9;
function strap() { const q = new THREE.BufferGeometry(), id: number[] = []; for (let i = 0; i < SEG; i++) for (let k = 0; k < 3; k++) { const a = i * 3 + k, b = i * 3 + (k + 1) % 3; id.push(a, b, b + 3, a, b + 3, a + 3); } q.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 9), 3)); q.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 9).fill(0.577), 3)); q.setIndex(id); const m = new THREE.Mesh(q, STRAP); m.frustumCulled = false; m.castShadow = true; return m; }

/** Animali della citta': cani al guinzaglio dei passanti, gatti diffidenti, piccioni nelle piazze, gabbiani, cigni e anatre sul lago. */
export class Fauna {
  readonly group = new THREE.Group();
  readonly all: Animal[] = [];
  limit = 0;
  /** Uno stormo si e' appena alzato in volo. */
  onFlush: (x: number, z: number) => void = () => {};
  private readonly r = random(77); private readonly a = new THREE.Vector3(); private readonly b = new THREE.Vector3(); private readonly frustum = new THREE.Frustum(); private readonly m = new THREE.Matrix4(); private readonly ball = new THREE.Sphere(new THREE.Vector3(), 1);
  private readonly flocks = [0, 1].map(() => ({ x: 1e9, z: 1e9 })); private readonly shore: { x: number; z: number }[] = []; private near: Node[] = []; private tick = 0; private seen = new THREE.Vector2(1e9, 0);

  constructor(private readonly ph: Physics, private readonly crowd: Crowd, private readonly nodes: readonly Node[], private readonly calm: ReadonlySet<Node>, lake: readonly (readonly (readonly [number, number])[])[], private readonly lakeY: number, private readonly height: (x: number, z: number) => number, private readonly closed: (x: number, z: number) => boolean) {
    LAKE.value = lakeY;
    // specchi d'acqua vicini alla riva, dove il fondo e' abbastanza basso
    for (const l of lake) for (let i = 1; i < l.length; i++) { const [ax, az] = l[i - 1], [bx, bz] = l[i], d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 10); for (let k = 0; k < n; k++) for (const s of [-1, 1]) { const x = ax + (bx - ax) * k / n - (bz - az) / (d || 1) * 13 * s, z = az + (bz - az) * k / n + (bx - ax) / (d || 1) * 13 * s; if (this.wet(x, z)) this.shore.push({ x, z }); } }
  }
  /** Acqua libera: fondo basso tutt'attorno e nessun pontile sopra. */
  private wet(x: number, z: number) { return this.ph.ray({ x, y: this.lakeY + 6, z }, { x: 0, y: -1, z: 0 }, 5.9) === null && [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]].every(([a, b]) => this.height(x + a, z + b) < this.lakeY - 0.35); }

  async load() {
    const get = async (l: string[]) => Promise.all(l.map(beast)), [dogs, cats, doves, [gull, swan, drake, duck]] = await Promise.all([get(DOGS), get(CATS), get(DOVES), get(['gabbiano', 'cigno', 'germano', 'anatra'])]);
    const add = (kind: Animal['kind'], pick: (i: number) => Kind) => { for (let i = 0; i < MOST[kind]; i++) { const a = new Animal(new Body(pick(i)), kind); a.group = i % 2; a.body.g.visible = false; this.group.add(a.body.g); if (kind === 'dogs') { a.leash = strap(); a.leash.visible = false; this.group.add(a.leash); } this.all.push(a); } };
    add('dogs', (i) => dogs[i % 4]); add('cats', (i) => cats[i % 3]); add('doves', (i) => doves[i % 3 ? 0 : 1]); add('gulls', () => gull); add('swans', () => swan); add('ducks', (i) => (i % 2 ? duck : drake));
  }

  update(dt: number, v: View) {
    if (!this.all.length) return;
    this.tick++;
    v.camera.updateMatrixWorld(); this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(v.camera.projectionMatrix, this.m.copy(v.camera.matrixWorld).invert()));
    if (Math.hypot(this.seen.x - v.x, this.seen.y - v.z) > 15) { this.seen.set(v.x, v.z); this.near = this.nodes.filter((n) => Math.abs(n.x - v.x) < 90 && Math.abs(n.z - v.z) < 90 && !this.closed(n.x, n.z)); }
    const count: Record<string, number> = {};
    for (const a of this.all) {
      const i = count[a.kind] = (count[a.kind] ?? 0) + 1; if (i > Math.ceil(MOST[a.kind] * this.limit) || this.limit === 0) { this.gone(a); continue; }
      const far = Math.hypot(a.pos.x - v.x, a.pos.z - v.z); if (a.live && far > (a.kind === 'swans' || a.kind === 'ducks' || a.kind === 'gulls' ? 190 : 110)) this.gone(a);
      if (!a.live) { if (dt > 0 && (this.tick + this.all.indexOf(a)) % 6 === 0) this.enter(a, v); if (!a.live) continue; }
      if (dt > 0) { const h = Math.min(dt, 0.1); a.time += h; a.timer -= h; this[a.kind](a, h, v); if (!a.live) continue; }
      this.show(a, v);
    }
  }
  private gone(a: Animal) { a.live = false; a.body.g.visible = false; a.owner = null; if (a.leash) a.leash.visible = false; }
  private hidden(x: number, y: number, z: number, v: View) { const d = Math.hypot(x - v.x, z - v.z); return d > 60 || (d > 14 && !this.frustum.intersectsSphere(this.ball.set(this.a.set(x, y, z), 1.5))); }
  private place(a: Animal, x: number, y: number, z: number) { a.pos.set(x, y, z); a.goal.copy(a.pos); a.yaw = this.r() * TAU; a.speed = 0; a.sit = 0; a.mood = 'fermo'; a.timer = this.r() * 4; a.live = true; }
  private stands(x: number, z: number) { return !this.closed(x, z) && this.ph.free(x, this.height(x, z), z); }
  /** Chi o che cosa fa scappare: la distanza dal pericolo piu' vicino, pesata per la velocita'. */
  private threat(p: THREE.Vector3, v: View, reach: number) {
    let best: { x: number; z: number } | null = null, d = reach; const me = v.player && v.player.model.g.visible ? v.player : null;
    if (me) { const q = me.pos.distanceTo(p) / (0.55 + Math.min(1, me.speed / 4)); if (q < d) { d = q; best = me.pos; } }
    for (const c of v.cars) if (Math.abs(c.speed) > 1) { const q = Math.hypot(c.position.x - p.x, c.position.z - p.z) / (1.2 + Math.abs(c.speed) / 8); if (q < d) { d = q; best = c.position; } }
    if (v.horn) { const q = Math.hypot(v.horn.x - p.x, v.horn.z - p.z) / 6; if (q < d) best = v.horn; }
    return best;
  }
  private walk(a: Animal, dt: number, want: number, turn: number) {
    const dx = a.goal.x - a.pos.x, dz = a.goal.z - a.pos.z, d = Math.hypot(dx, dz); a.speed += (Math.min(want, d * 2.5) - a.speed) * ease(dt, 6); if (d < 0.06) { a.speed *= 0.5; return true; }
    a.yaw = lerpAngle(a.yaw, Math.atan2(-dx, -dz), ease(dt, turn)); const m = Math.min(d, a.speed * dt); a.pos.x += dx / d * m; a.pos.z += dz / d * m; a.pos.y += (this.height(a.pos.x, a.pos.z) - a.pos.y) * ease(dt, 16);
    return d < 0.15;
  }

  private enter(a: Animal, v: View) {
    const r = this.r;
    if (a.kind === 'dogs') {
      // un cane compare solo con il suo padrone, mai sotto gli occhi di chi gioca
      const w = this.crowd.walkers.find((k) => k.mood === 'cammina' && !/bambin/.test(k.look) && !this.all.some((o) => o.owner === k) && this.hidden(k.pos.x, k.pos.y, k.pos.z, v)); if (!w) return;
      a.owner = w; this.place(a, w.pos.x + Math.cos(w.yaw) * 0.6, w.pos.y, w.pos.z - Math.sin(w.yaw) * 0.6); a.yaw = w.yaw; w.gesture = null;
    } else if (a.kind === 'cats') {
      const n = this.near[Math.floor(r() * this.near.length)]; if (!n) return; const g = r() * TAU, x = n.x + Math.cos(g) * 2.5, z = n.z + Math.sin(g) * 2.5, y = this.height(x, z);
      if (this.hidden(x, y, z, v) && Math.abs(y - this.height(n.x, n.z)) < 0.5 && this.stands(x, z)) this.place(a, x, y, z);
    } else if (a.kind === 'doves') {
      const f = this.flocks[a.group]; if (Math.hypot(f.x - v.x, f.z - v.z) > 100) { const n = this.near[Math.floor(r() * this.near.length)]; if (!n || !this.calm.has(n) || !this.plaza(n.x, n.z) || !this.hidden(n.x, this.height(n.x, n.z), n.z, v)) return; f.x = n.x; f.z = n.z; }
      const g = r() * TAU, d = Math.sqrt(r()) * 3.5, x = f.x + Math.cos(g) * d, z = f.z + Math.sin(g) * d; if (this.stands(x, z)) this.place(a, x, this.height(x, z), z);
    } else {
      const l = this.shore.filter((s) => { const d = Math.hypot(s.x - v.x, s.z - v.z); return d < 150 && d > 12; }), s = l[Math.floor(r() * l.length)]; if (!s) return;
      if (a.kind === 'gulls') { this.place(a, s.x, this.lakeY + 9 + r() * 12, s.z); a.from.copy(a.pos); a.span = 14 + r() * 16; a.mood = 'vola'; return; }
      const mate = this.all.find((o) => o.live && o !== a && o.kind === a.kind), x = mate ? mate.pos.x + r() * 3 - 1.5 : s.x, z = mate ? mate.pos.z + r() * 3 - 1.5 : s.z; if (this.wet(x, z) && this.hidden(x, this.lakeY, z, v)) this.place(a, x, this.lakeY, z);
    }
  }
  private plaza(x: number, z: number) { const y = this.height(x, z); return [0, 1, 2, 3, 4, 5].every((k) => { const p = x + Math.cos(k * TAU / 6) * 3.2, q = z + Math.sin(k * TAU / 6) * 3.2; return Math.abs(this.height(p, q) - y) < 0.3 && this.stands(p, q); }); }

  private dogs(a: Animal, dt: number) {
    const w = a.owner!; if (!this.crowd.walkers.includes(w) || w.seat) { this.gone(a); return; }
    const s = Math.sin(w.yaw), c = Math.cos(w.yaw), lead = 0.35 + w.speed * 0.45 + Math.sin(a.time * 0.5) * 0.25, side = 0.62 + Math.sin(a.time * 0.31) * 0.12;
    a.goal.set(w.pos.x + c * side - s * lead, 0, w.pos.z - s * side - c * lead); const still = w.speed < 0.15;
    if (still && a.pos.distanceTo(this.a.set(a.goal.x, a.pos.y, a.goal.z)) < 1) { a.speed *= Math.exp(-dt * 5); if (a.timer < -2.5) a.sit = Math.min(1, a.sit + dt * 1.6); } else { a.timer = 0; if (a.sit > 0) a.sit = Math.max(0, a.sit - dt * 2.4); if (a.sit < 0.4) this.walk(a, dt, w.speed + 1.4, 7); }
    a.phase += a.speed * dt / gaitLength(a.body, a.speed);
  }
  private cats(a: Animal, dt: number, v: View) {
    const t = a.mood === 'scappa' ? null : this.threat(a.pos, v, 3.4);
    if (t) { const away = Math.atan2(a.pos.x - t.x, a.pos.z - t.z); for (let i = 0; i < 9; i++) { const g = away + (i % 2 ? 1 : -1) * i * 0.3, x = a.pos.x + Math.sin(g) * 7, z = a.pos.z + Math.cos(g) * 7; if (this.clear(a.pos, x, z)) { a.goal.set(x, 0, z); a.mood = 'scappa'; break; } } }
    if (a.mood === 'fermo') { a.speed *= Math.exp(-dt * 6); a.sit = Math.min(1, a.sit + dt * 0.9); if (a.timer < 0) { const g = this.r() * TAU, d = 2 + this.r() * 5, x = a.pos.x + Math.sin(g) * d, z = a.pos.z + Math.cos(g) * d; a.timer = 2; if (this.clear(a.pos, x, z)) { a.goal.set(x, 0, z); a.mood = 'cammina'; } } }
    else { a.sit = Math.max(0, a.sit - dt * (a.mood === 'scappa' ? 7 : 2.5)); if (a.sit < 0.3 && this.walk(a, dt, a.mood === 'scappa' ? 4.6 : 0.6, 8)) { a.mood = 'fermo'; a.timer = 6 + this.r() * 16; } }
    a.phase += a.speed * dt / gaitLength(a.body, a.speed);
  }
  /** Si arriva fin li' camminando: niente muri ne' salti. */
  private clear(p: THREE.Vector3, x: number, z: number) { const n = Math.ceil(Math.hypot(x - p.x, z - p.z) / 0.8); let h = p.y; for (let i = 1; i <= n; i++) { const a = p.x + (x - p.x) * i / n, b = p.z + (z - p.z) * i / n, y = this.height(a, b); if (Math.abs(y - h) > 0.3 || !this.stands(a, b)) return false; h = y; } return true; }

  private doves(a: Animal, dt: number, v: View) {
    const f = this.flocks[a.group];
    if (a.mood === 'vola') {
      const k = 1 - a.timer / a.span; if (k >= 1) { a.pos.copy(a.goal); a.mood = 'fermo'; a.timer = this.r() * 2; a.speed = 0; return; }
      const e = k * k * (3 - 2 * k); a.pos.lerpVectors(a.from, a.goal, e); a.pos.y += Math.sin(Math.PI * Math.min(1, k * 1.08) ** 0.8) * (4 + a.span * 0.8); a.yaw = lerpAngle(a.yaw, Math.atan2(a.from.x - a.goal.x, a.from.z - a.goal.z), ease(dt, 6)); return;
    }
    if (this.threat(a.pos, v, 3.2)) {
      // il primo che si alza porta con se' lo stormo in un'altra piazzola
      let n: { x: number; z: number } | null = null; for (let i = 0; i < 30 && !n; i++) { const c = this.near[Math.floor(this.r() * this.near.length)], d = c ? Math.hypot(c.x - a.pos.x, c.z - a.pos.z) : 0; if (c && d > 14 && d < 45 && this.calm.has(c) && this.plaza(c.x, c.z)) n = c; }
      if (n) { f.x = n.x; f.z = n.z; } this.onFlush(a.pos.x, a.pos.z);
      for (const o of this.all) if (o.kind === 'doves' && o.live && o.group === a.group && o.mood !== 'vola') { const g = this.r() * TAU, d = Math.sqrt(this.r()) * 2.8, x = n ? n.x + Math.cos(g) * d : o.pos.x, z = n ? n.z + Math.sin(g) * d : o.pos.z; o.from.copy(o.pos); o.goal.set(x, this.height(x, z), z); o.span = 2.2 + o.from.distanceTo(o.goal) / 9 + this.r() * 0.9; o.timer = o.span; o.mood = 'vola'; }
      return;
    }
    if (a.mood === 'cammina') { if (this.walk(a, dt, 0.32, 7)) { a.mood = 'fermo'; a.timer = 1 + this.r() * 5; } a.phase += a.speed * dt / 0.13; }
    else { a.speed = 0; if (a.timer < 0) { const g = this.r() * TAU, d = Math.sqrt(this.r()) * 3.2, x = f.x + Math.cos(g) * d, z = f.z + Math.sin(g) * d, l = Math.hypot(x - a.pos.x, z - a.pos.z) || 1, s = Math.min(1, 1.4 / l), p = a.pos.x + (x - a.pos.x) * s, q = a.pos.z + (z - a.pos.z) * s; a.timer = 1; if (this.stands(p, q)) { a.goal.set(p, 0, q); a.mood = 'cammina'; } } }
  }
  private gulls(a: Animal, dt: number) { a.phase += dt * 7.5 / a.span; const s = a.group ? 1 : -1, g = a.phase * s, x = a.from.x + Math.cos(g) * a.span, z = a.from.z + Math.sin(g) * a.span * 0.7, dx = x - a.pos.x, dz = z - a.pos.z; if (Math.hypot(dx, dz) > 0.001) a.yaw = lerpAngle(a.yaw, Math.atan2(-dx, -dz), ease(dt, 4)); a.roll = -s * 0.32; const k = ease(dt, 1.5); a.pos.set(a.pos.x + dx * k, a.from.y + Math.sin(a.time * 0.4) * 1.6, a.pos.z + dz * k); }
  private swim(a: Animal, dt: number, v: View, pace: number) {
    const t = this.threat(a.pos, v, 4); if (a.timer < 0 || (t && a.timer < 6)) { a.timer = 6 + this.r() * 9; for (let i = 0; i < 8; i++) { const g = t ? Math.atan2(a.pos.x - t.x, a.pos.z - t.z) + (this.r() - 0.5) * 2 : a.yaw + Math.PI + (this.r() - 0.5) * 2.6, d = 4 + this.r() * 8, x = a.pos.x + Math.sin(g) * d, z = a.pos.z + Math.cos(g) * d; if (this.wet(x, z) && this.wet((x + a.pos.x) / 2, (z + a.pos.z) / 2)) { a.goal.set(x, 0, z); break; } } }
    const dx = a.goal.x - a.pos.x, dz = a.goal.z - a.pos.z, d = Math.hypot(dx, dz), turn = wrap(Math.atan2(-dx, -dz) - a.yaw); a.speed += ((d > 0.6 ? pace * Math.max(0.15, Math.cos(turn)) : 0.02) - a.speed) * ease(dt, 0.8); if (d > 0.6) a.yaw += clamp(turn, -1, 1) * dt * 0.9;
    const x = a.pos.x - Math.sin(a.yaw) * a.speed * dt, z = a.pos.z - Math.cos(a.yaw) * a.speed * dt; if (this.wet(x, z)) { a.pos.x = x; a.pos.z = z; } else { a.speed = 0; a.timer = 0; } a.pos.y = this.lakeY + Math.sin(a.time * 1.4) * 0.008;
  }
  private swans(a: Animal, dt: number, v: View) { this.swim(a, dt, v, 0.45); }
  private ducks(a: Animal, dt: number, v: View) { this.swim(a, dt, v, 0.38); }

  private show(a: Animal, v: View) {
    const b = a.body, o = b.bones, d = v.camera.position.distanceTo(a.pos), size = a.kind === 'doves' ? 0.4 : 1.2; b.g.visible = d < (a.kind === 'doves' || a.kind === 'cats' ? 65 : 160) && this.frustum.intersectsSphere(this.ball.set(this.a.copy(a.pos).setY(a.pos.y + 0.3), size)); if (a.leash) a.leash.visible = b.g.visible && d < 40;
    if (!b.g.visible) return; const fly = a.mood === 'vola'; b.show(fly, a.kind === 'swans' ? d / 2 : a.kind === 'doves' ? d * 1.6 : d); b.g.position.copy(a.pos); b.g.rotation.set(0, a.yaw, 0);
    if (a.kind === 'dogs' || a.kind === 'cats') { trot(b, a.phase, a.speed, a.sit, a.time, a.kind === 'dogs' ? 0.28 : 0.05); if (a.leash?.visible) this.hang(a); return; }
    b.reset(); const t = a.time;
    if (fly) {
      const glide = a.kind === 'gulls' ? clamp(Math.sin(t * 0.7) * 2.2, 0, 1) : 0, w = t * (a.kind === 'gulls' ? 14 : 42), beat = Math.sin(w) * (a.kind === 'gulls' ? 0.42 : 0.85) * (1 - glide * 0.93), tip = Math.sin(w - 0.9) * 0.4 * (1 - glide);
      for (const s of [0, 1] as const) { const k = s ? 1 : -1; o[`ala${s}`].rotation.z = k * (beat + 0.14); o[`punta${s}`].rotation.z = k * (tip - glide * 0.12); } b.g.rotation.set(a.kind === 'gulls' ? 0 : 0.2, a.yaw, a.roll, 'YXZ');
    } else if (a.kind === 'doves') {
      const go = Math.min(1, a.speed / 0.15), peck = go < 0.2 ? Math.max(0, Math.sin(t * 1.7 + a.group) - 0.35) * 1.5 * (0.7 + 0.3 * Math.cos(t * 11)) : 0, bob = (Math.abs((a.phase * 2) % 1 - 0.5) * 2 - 0.5) * go;
      o.corpo.rotation.x = -peck * 0.55; o.collo.rotation.x = -peck * 0.9 - bob * 0.25; o.testa.rotation.x = -peck * 0.35 + bob * 0.25; for (const s of [0, 1] as const) o[`gamba${s}`].rotation.x = Math.sin((a.phase + s * 0.5) * TAU) * 0.5 * go + peck * 0.55;
    } else {
      o.corpo.rotation.set(Math.sin(t * 1.1) * 0.015, 0, Math.sin(t * 0.9) * 0.02); const dip = Math.max(0, Math.sin(t * 0.23 + a.group * 2) - 0.82) * 5.5;
      if (o.collo2) { o.collo.rotation.set(Math.sin(t * 0.5) * 0.04 - dip * 0.8, Math.sin(t * 0.21) * 0.25, 0); o.collo2.rotation.set(-dip * 0.6, Math.sin(t * 0.27) * 0.2, 0); o.testa.rotation.set(dip * 0.2, Math.sin(t * 0.33) * 0.3, 0); } else { o.collo.rotation.set(Math.sin(t * 2.4) * 0.05 * (a.speed > 0.1 ? 1 : 0.2), Math.sin(t * 0.4) * 0.3, 0); }
    }
  }
  private hang(a: Animal) {
    const w = a.owner!, q = a.leash!.geometry, p = q.getAttribute('position') as THREE.BufferAttribute; w.figure.bones.hand1.getWorldPosition(this.a); a.body.g.updateMatrixWorld(true); this.b.set(0, 0.03, 0.02).multiplyScalar(a.body.kind.scale); a.body.bones.testa.localToWorld(this.b); if (this.a.distanceTo(this.b) > 3) { a.leash!.visible = false; return; }
    const sag = Math.max(0.03, (1.7 - this.a.distanceTo(this.b)) * 0.28);
    for (let i = 0; i <= SEG; i++) { const t = i / SEG, x = mix(this.a.x, this.b.x, t), y = Math.max(mix(this.a.y, this.b.y, t) - Math.sin(t * Math.PI) * sag, a.pos.y + 0.02), z = mix(this.a.z, this.b.z, t); for (let k = 0; k < 3; k++) { const g = k * TAU / 3; p.setXYZ(i * 3 + k, x + Math.cos(g) * 0.006, y + Math.sin(g) * 0.006, z + Math.sin(g + 1) * 0.006); } } p.needsUpdate = true;
  }
}
