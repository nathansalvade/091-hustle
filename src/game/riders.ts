import * as THREE from 'three';
import { random } from '../world/detail';
import { Figure, lerpAngle } from './figure';
import { look, type Look } from './folk';
import { ride } from './gait';
import { coachwork } from './vehicle';
import { kit, type Kit } from './carmodel';
import type { Node } from './paths';
import type { Physics } from './physics';
import { clamp } from './shape';
import type { View } from './crowd';
import type { Sight } from './sight';

const PAINT = [0x2f5d50, 0x7c2a2a, 0x2a4668, 0x1f2124, 0xb9b4a6], WEAR = [0x35506b, 0x8c3330, 0x66704a, 0xd9d6cc, 0x2b2f36];
interface Bike { g: THREE.Group; wheels: THREE.Mesh[]; figure: Figure; pos: THREE.Vector3; yaw: number; from: number; to: number; speed: number; want: number; roll: number; crank: number; lean: number; live: boolean; /** si gira sul posto per tornare indietro */ round: boolean }

/** Ciclisti sulle vie tranquille: tengono la destra, rallentano nelle curve e si fermano se qualcuno e' davanti. */
export class Riders {
  readonly group = new THREE.Group();
  limit = 0;
  readonly bikes: Bike[] = [];
  private readonly r = random(907); private readonly n = new THREE.Vector3();
  constructor(private readonly ph: Physics, private readonly nodes: readonly Node[], private readonly height: (x: number, z: number) => number, private readonly closed: (x: number, z: number) => boolean, private readonly sight: Sight) {}
  async load(names: readonly string[]) {
    const k = await kit('bicicletta'), looks: Look[] = await Promise.all(names.map(look));
    looks.forEach((l, i) => this.bikes.push(this.make(k, l, i)));
  }
  private make(k: Kit, l: Look, i: number): Bike {
    const g = new THREE.Group(), m = coachwork({ paint: new THREE.Color(PAINT[i % PAINT.length]) }), add = (q: THREE.BufferGeometry, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(q, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; g.add(o); return o; };
    add(k.corpo); const wheels = k.data.assi.map((z) => add(k.ruota, 0, k.data.raggio, z)), figure = new Figure(l, [new THREE.Color(WEAR[i % WEAR.length]), new THREE.Color(0x3a3d45)]);
    g.add(figure.g); g.visible = false; g.rotation.order = 'YXZ'; this.group.add(g);
    return { g, wheels, figure, pos: new THREE.Vector3(), yaw: 0, from: 0, to: 0, speed: 0, want: 3.6 + this.r() * 1.6, roll: 0, crank: 0, lean: 0, live: false, round: false };
  }
  private next(at: number, from: number) {
    const n = this.nodes[at], p = this.nodes[from], w = n.links.map((l) => { const q = this.nodes[l.to], a = n.x - p.x, b = n.z - p.z, c = q.x - n.x, d = q.z - n.z; return l.to === from || this.closed(q.x, q.z) ? 0 : 0.05 + Math.max(0, (a * c + b * d) / (Math.hypot(a, b) * Math.hypot(c, d) || 1) + 0.2) ** 3; });
    let k = this.r() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < w.length; i++) { k -= w[i]; if (w[i] && k <= 0) return n.links[i].to; }
    return from;
  }
  private enter(b: Bike, v: View) {
    for (let t = 0; t < 30; t++) {
      const i = Math.floor(this.r() * this.nodes.length), n = this.nodes[i], d = Math.hypot(n.x - v.x, n.z - v.z); if (d < 35 || d > 130 || !n.links.length || this.closed(n.x, n.z) || this.sight.sees(n.x, this.height(n.x, n.z) + 1, n.z, 1.2)) continue;
      const to = n.links[Math.floor(this.r() * n.links.length)].to, q = this.nodes[to]; Object.assign(b, { from: i, to, speed: b.want, live: true, round: false }); b.pos.set(n.x, this.height(n.x, n.z), n.z); b.yaw = Math.atan2(-(q.x - n.x), -(q.z - n.z)); return;
    }
  }
  update(dt: number, v: View) {
    this.bikes.forEach((b, i) => {
      const d0 = Math.hypot(b.pos.x - v.x, b.pos.z - v.z);
      if (i >= this.limit && (!b.live || this.limit === 0 || !this.sight.sees(b.pos.x, b.pos.y + 1, b.pos.z, 1.2))) { b.live = b.g.visible = false; return; }
      if (!b.live || d0 > 150) { b.live = false; b.g.visible = false; this.enter(b, v); if (!b.live) return; }
      if (dt > 0) this.go(b, Math.min(dt, 0.1), v);
      const eye = Math.hypot(v.camera.position.x - b.pos.x, v.camera.position.z - b.pos.z); b.g.visible = true; b.figure.detail(eye);
      b.g.position.copy(b.pos); const slope = Math.atan2(this.height(b.pos.x - Math.sin(b.yaw) * 0.5, b.pos.z - Math.cos(b.yaw) * 0.5) - this.height(b.pos.x + Math.sin(b.yaw) * 0.5, b.pos.z + Math.cos(b.yaw) * 0.5), 1); b.g.rotation.set(slope, b.yaw, b.lean);
      for (const w of b.wheels) w.rotation.x = -b.roll; if (eye < 90) ride(b.figure, b.crank, 1);
    });
  }
  private go(b: Bike, dt: number, v: View) {
    const p = this.nodes[b.from], q = this.nodes[b.to], l = Math.hypot(q.x - p.x, q.z - p.z) || 1, ex = (q.x - p.x) / l, ez = (q.z - p.z) / l, off = 1.5, gone = (b.pos.x - p.x) * ex + (b.pos.z - p.z) * ez;
    if (gone > l - 1.4) { const n = this.next(b.to, b.from); b.from = b.to; b.to = n; }
    const look = Math.min(l, gone + 4.5), tx = p.x + ex * look - ez * off - b.pos.x, tz = p.z + ez * look + ex * off - b.pos.z, turn = Math.atan2(Math.sin(Math.atan2(-tx, -tz) - b.yaw), Math.cos(Math.atan2(-tx, -tz) - b.yaw));
    // bloccato davanti a chi guarda: mette il piede a terra e gira la bici, senza scatti
    if (b.round) { b.speed = 0; b.lean *= Math.exp(-dt * 5); b.yaw += clamp(turn, -1, 1) * dt * 1.7; if (Math.abs(turn) < 0.25) b.round = false; return; }
    // chi pedala frena davanti a persone, auto e muri
    let want = b.want * (1 - Math.min(0.6, Math.abs(turn) * 0.9)); const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), stop = (x: number, z: number, r: number) => { const dx = x - b.pos.x, dz = z - b.pos.z, a = dx * fx + dz * fz; if (a > 0 && a < 5.5 + r && Math.abs(dx * -fz + dz * fx) < r) want = Math.min(want, Math.max(0, (a - r - 1) * 0.8)); };
    if (v.player?.model.g.visible) stop(v.player.pos.x, v.player.pos.z, 0.8); for (const c of v.cars) if (Math.abs(c.position.y - b.pos.y) < 3) stop(c.position.x, c.position.z, 2);
    this.n.set(b.pos.x, b.pos.y + 1, b.pos.z); const free = this.ph.ray(this.n, { x: fx, y: 0, z: fz }, 3.2); if (free !== null) want = Math.min(want, Math.max(0, (free - 1.2) * 1.2));
    b.speed += (want - b.speed) * (1 - Math.exp(-dt * (want < b.speed ? 3.5 : 0.9))); if (b.speed < 0.15 && want < 0.1) { b.speed = 0; b.want -= dt * 0.25; if (b.want < 2.5) { b.want = 3.6 + this.r() * 1.6; if (!this.sight.sees(b.pos.x, b.pos.y + 1, b.pos.z, 1.2)) b.live = false; else { const n = b.from; b.from = b.to; b.to = n; b.round = true; } } }
    b.yaw = lerpAngle(b.yaw, b.yaw + turn, 1 - Math.exp(-dt * 2.6 * Math.min(1, b.speed / 2))); b.lean += (Math.max(-0.3, Math.min(0.3, turn * b.speed * 0.09)) - b.lean) * (1 - Math.exp(-dt * 4));
    b.pos.x += fx * b.speed * dt; b.pos.z += fz * b.speed * dt; b.pos.y += (this.height(b.pos.x, b.pos.z) - b.pos.y) * (1 - Math.exp(-dt * 12)); b.roll += b.speed * dt / 0.34; b.crank += b.speed * dt / 0.34 / 2.4;
  }
}
