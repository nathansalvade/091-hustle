import * as THREE from 'three';
import type { Physics } from '../game/physics';
import type { Detail } from './detail';
import type { HeightMap } from './heights';
import { glassMaterial, Kit, merge, solidMaterial } from './kit';
import { FINISH, goldMaterial, masonryMaterial } from './masonry';
import type { P2 } from './railway';
import { Signs } from './signs';
import type { Tree } from './trees';

/** Cio' che i luoghi modellati a mano ricevono dal resto del mondo. */
export interface Ground { ph: Physics; detail: Detail; heights: HeightMap; lids: Float32Array[] }
/** Materiali comuni ai tre luoghi, con la stessa luce notturna. */
export function siteMaterials(d: Detail) {
  const night = { value: 0 }, floor = masonryMaterial(d);
  Object.assign(floor, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  return { night, wall: masonryMaterial(d), floor, metal: solidMaterial(d, night), pane: glassMaterial(night, false), clear: glassMaterial(night, true), gold: goldMaterial(night) };
}
export type SiteMaterials = ReturnType<typeof siteMaterials>;
type Level = number | ((x: number, z: number) => number);
const level = (y: Level) => (typeof y === 'number' ? () => y : y);
export type Band = [y0: number, y1: number, color: number, f: Finish];
/** x centro, y davanzale. `stone`: cornice in pietra; `reveal`: imbotte metallica; `split`: ante; `bars`: traverse. */
export interface Win { x: number; y: number; w: number; h: number; lit?: number; frame?: number; reveal?: number; stone?: number; sill?: boolean; split?: number; bars?: number[]; /** Solo il vano, senza infisso. */ empty?: boolean; /** Vetro trasparente: dietro c'e' una stanza vera. */ clear?: boolean }
export type Finish = keyof typeof FINISH;

/** Un luogo: muratura (`w`, con finitura), metallo e luci (`s`), vetri, scritte e collisioni, uniti in poche maglie. */
export class Site {
  readonly group = new THREE.Group();
  /** Piante del luogo, da aggiungere a quelle dei dati. */
  readonly plants: Tree[] = [];
  readonly lamps: THREE.Vector3[] = [];
  /** Luci accese anche di giorno. */
  readonly under: THREE.Vector3[] = [];
  readonly w = new Kit();
  readonly s = new Kit();
  readonly signs = new Signs(2048);
  protected readonly gold: THREE.BufferGeometry[] = [];
  private readonly floors: THREE.BufferGeometry[] = [];
  private readonly hidden: THREE.BufferGeometry[] = [];
  private lit: THREE.MeshStandardMaterial | null = null;
  private readonly middle = new THREE.Vector3();
  private radius = 0;

  constructor(protected readonly g: Ground, private readonly m: SiteMaterials) {}

  at(x: number, y: number, z: number, yaw: number, f: () => void) { this.w.at(x, y, z, yaw, () => { const o = this.s.m; this.s.m = this.w.m; f(); this.s.m = o; }); }
  /** Sistema di una facciata: x da `a` verso `b`, z verso l'esterno (a destra di chi va da a verso b, visto dall'alto). */
  face(a: P2, b: P2, f: (width: number) => void) { const dx = b[0] - a[0], dz = b[1] - a[1]; this.at(a[0], 0, a[1], Math.atan2(-dz, dx), () => f(Math.hypot(dx, dz))); }

  /** Blocco in muratura; `y` e' la base. */
  block(w: number, h: number, d: number, x: number, y: number, z: number, c: number, f: Finish = 'concrete', hard = true, indoor = false) { this.w.block(w, h, d, x, y, z, c, { hard, glow: FINISH[f] + (indoor ? 10 : 0) }); }
  wall(w: number, y0: number, y1: number, t: number, c: number, f: Finish, holes: Parameters<Kit['wall']>[5] = [], indoor = false) { this.w.wall(w, y0, y1, t, c, holes, { hard: true, glow: FINISH[f] + (indoor ? 10 : 0) }); }
  /** Prisma con sopra e sotto che seguono una quota variabile. */
  mass(p: P2[], y0: Level, y1: Level, c: number, f: Finish = 'concrete', o: { hard?: boolean; indoor?: boolean; holes?: P2[][]; floor?: boolean } = {}) {
    const s = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z))), lo = level(y0), hi = level(y1);
    for (const h of o.holes ?? []) s.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
    const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false }).rotateX(-Math.PI / 2), v = g.getAttribute('position');
    for (let i = 0; i < v.count; i++) { const x = v.getX(i), z = v.getZ(i); v.setY(i, v.getY(i) > 0.5 ? hi(x, z) : lo(x, z)); }
    g.computeVertexNormals();
    this.w.put(g, c, { hard: o.hard !== false, glow: FINISH[f] + (o.indoor ? 10 : 0) });
  }
  /** Muro fra due punti, spesso `t`, centrato sulla linea; `side` lo sposta verso l'esterno di `face`. */
  run(a: P2, b: P2, y0: Level, y1: Level, t: number, c: number, f: Finish = 'concrete', o: { side?: number; hard?: boolean; indoor?: boolean; ends?: number } = {}) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]), u: P2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], n: P2 = [-u[1], u[0]], e = o.ends ?? 0, k = o.side ?? 0;
    const at = (q: P2, along: number, off: number): P2 => [q[0] + u[0] * along + n[0] * off, q[1] + u[1] * along + n[1] * off];
    this.mass([at(a, -e, k - t / 2), at(b, e, k - t / 2), at(b, e, k + t / 2), at(a, -e, k + t / 2)], y0, y1, c, f, o);
  }
  /** Facciata a fasce orizzontali con aperture: ogni fascia ha colore e finitura, le finestre possono scavalcarle. */
  front(x0: number, x1: number, z: number, bands: Band[], wins: Win[], t = 0.4) {
    // un solo guscio: blocchi accostati lascerebbero facce interne che macchiano le ombre lungo le giunte
    const cuts = (v: number[], a: number, b: number) => v.filter((q) => q >= a && q <= b).sort((p, q) => p - q).filter((q, i, l) => !i || q - l[i - 1] > 1e-4);
    const xs = cuts([x0, x1, ...wins.flatMap((w) => [w.x - w.w / 2, w.x + w.w / 2])], x0, x1), lo = bands[0][0], hi = bands.at(-1)![1];
    const ys = cuts([...bands.flatMap((b) => [b[0], b[1]]), ...wins.flatMap((w) => [w.y, w.y + w.h])], lo, hi), out = bands.map((): number[] => []);
    const solid = (i: number, j: number) => { if (i < 0 || j < 0 || i > xs.length - 2 || j > ys.length - 2) return false; const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2; return !wins.some((w) => Math.abs(x - w.x) < w.w / 2 && y > w.y && y < w.y + w.h); };
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
      if (!solid(i, j)) continue;
      const [a, b, c, d] = [xs[i], xs[i + 1], ys[j], ys[j + 1]], p = out[bands.findIndex((k) => (c + d) / 2 < k[1])], e = z - t;
      const quad = (...v: [number, number, number][]) => { for (const k of [0, 1, 2, 0, 2, 3]) p.push(...v[k]); };
      quad([a, c, z], [b, c, z], [b, d, z], [a, d, z]); quad([b, c, e], [a, c, e], [a, d, e], [b, d, e]);
      if (!solid(i - 1, j)) quad([a, c, e], [a, c, z], [a, d, z], [a, d, e]);
      if (!solid(i + 1, j)) quad([b, c, z], [b, c, e], [b, d, e], [b, d, z]);
      if (!solid(i, j + 1)) quad([a, d, z], [b, d, z], [b, d, e], [a, d, e]);
      if (!solid(i, j - 1)) quad([a, c, e], [b, c, e], [b, c, z], [a, c, z]);
    }
    out.forEach((p, i) => { if (!p.length) return; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals(); this.w.put(g, bands[i][2], { hard: true, glow: FINISH[bands[i][3]] }); });
    for (const w of wins) if (!w.empty) this.window(w, z, t);
  }
  window(o: Win, z: number, t: number) {
    const { x, y, w, h } = o, s = this.s, frame = o.frame ?? 0x3a3d3f, r = o.reveal, top = y + h, back = z - t + 0.1;
    if (o.lit !== undefined) s.glass(w, h, x, y + h / 2, back, o.clear ? 0 : o.lit, o.clear);
    this.hide(w, h, 0.06, x, y, back - 0.05);
    for (const k of [-1, 1]) { s.box(0.07, h, 0.08, x + k * (w / 2 - 0.035), y + h / 2, back + 0.03, frame); if (r) s.box(0.035, h, t - 0.12, x + k * (w / 2 - 0.0175), y + h / 2, z - (t - 0.12) / 2 + 0.03, r); }
    for (const yy of [y + 0.035, top - 0.035]) s.box(w, 0.07, 0.08, x, yy, back + 0.03, frame);
    if (r) s.box(w, 0.035, t - 0.12, x, top - 0.0175, z - (t - 0.12) / 2 + 0.03, r);
    for (let i = 1; i < (o.split ?? 1); i++) s.box(0.055, h, 0.06, x - w / 2 + (w * i) / o.split!, y + h / 2, back + 0.03, frame);
    for (const k of o.bars ?? []) s.box(w, 0.06, 0.06, x, y + k, back + 0.03, frame);
    if (o.stone) {
      const c = o.stone, m = 0.2;
      for (const k of [-1, 1]) this.block(m, h, 0.1, x + k * (w / 2 + m / 2), y, z + 0.03, c, 'plain', false);
      this.block(w + 2 * m, 0.24, 0.12, x, top, z + 0.04, c, 'plain', false); this.block(0.26, 0.4, 0.2, x, top - 0.02, z + 0.05, c, 'plain', false);
      if (o.sill !== false) this.block(w + 2 * m + 0.14, 0.13, 0.26, x, y - 0.13, z + 0.07, c, 'plain', false);
    }
  }
  hide(w: number, h: number, d: number, x: number, y: number, z: number) { this.hidden.push(new THREE.BoxGeometry(w, h, d).toNonIndexed().translate(x, y + h / 2, z).applyMatrix4(this.w.m)); }
  sign(key: string, w: number, h: number, x: number, y: number, z: number, draw: Parameters<Signs['add']>[4], ppm?: number) { this.signs.add(this.w.m.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)), key, w, h, draw, ppm); }

  /** Pavimentazione posata sul terreno, triangolo per triangolo: niente bordi che affondano o galleggiano. */
  pave(p: P2[], lift: number, c: number, f: Finish, indoor = false) {
    const pos: number[] = [], H = this.g.heights, v = p.map(([x, z]) => new THREE.Vector2(x, z));
    const half = (q: P2[], side: (a: P2) => number) => { const o: P2[] = []; q.forEach((b, i) => { const a = q[(i + q.length - 1) % q.length], m = side(a), n = side(b); if (m >= 0 !== n >= 0) { const t = m / (m - n); o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } if (n >= 0) o.push(b); }); return o; };
    for (const f3 of THREE.ShapeUtils.triangulateShape(v, [])) {
      const tri = f3.map((i) => p[i]), xs = tri.map((q) => q[0]), zs = tri.map((q) => q[1]);
      for (let x = Math.floor(Math.min(...xs)); x < Math.max(...xs); x++) {
        const strip = half(half(tri, (q) => q[0] - x), (q) => x + 1 - q[0]);
        if (strip.length > 2) for (let z = Math.floor(Math.min(...zs)); z < Math.max(...zs); z++) {
          const cell = half(half(strip, (q) => q[1] - z), (q) => z + 1 - q[1]);
          if (cell.length < 3) continue;
          for (const s of [1, -1]) {
            const q = half(cell, (k) => s * (x + z + 1 - k[0] - k[1]));
            for (let i = 2; i < q.length; i++) {
              const a = q[0]; let [b, d] = [q[i - 1], q[i]]; const area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
              if (Math.abs(area) < 1e-6) continue;
              if (area > 0) [b, d] = [d, b];
              // un soffio verso il centro della cella: sul bordo `at` potrebbe leggere quella accanto
              const m: P2 = [(a[0] + b[0] + d[0]) / 3, (a[1] + b[1] + d[1]) / 3];
              for (const k of [a, b, d]) pos.push(k[0], (H.at(k[0] + (m[0] - k[0]) * 1e-3, k[1] + (m[1] - k[1]) * 1e-3) ?? 0) + lift, k[1]);
            }
          }
        }
      }
    }
    const g = new THREE.BufferGeometry(), col = new THREE.Color(c), n = pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 4 }, (_, i) => [col.r, col.g, col.b, FINISH[f] + (indoor ? 10 : 0)][i % 4]), 4));
    this.floors.push(g);
  }
  mesh(x: number, z: number, y: number, h: number, r: number, kind: number) { this.plants.push({ x, y, z, h, r, kind, soft: true }); }

  protected finish() {
    const add = (list: THREE.BufferGeometry[], m: THREE.Material, shadow: boolean) => { if (!list.length) return; const o = new THREE.Mesh(merge(list), m); o.castShadow = shadow; o.receiveShadow = true; o.geometry.computeBoundingSphere(); this.group.add(o); return o; };
    const hard = [...this.w.hard, ...this.s.hard, ...this.hidden].map((g) => g.getAttribute('position').array as Float32Array), all = new Float32Array(hard.reduce((n, a) => n + a.length, 0));
    hard.reduce((n, a) => { all.set(a, n); return n + a.length; }, 0);
    this.g.ph.mesh({ positions: all, indices: Uint32Array.from({ length: all.length / 3 }, (_, i) => i) });
    add([...this.w.hard, ...this.w.soft], this.m.wall, true); add([...this.s.hard, ...this.s.soft], this.m.metal, true); add(this.floors, this.m.floor, false);
    add([...this.w.pane, ...this.s.pane], this.m.pane, false); add(this.gold, this.m.gold, true);
    const clear = add([...this.w.clear, ...this.s.clear], this.m.clear, false); if (clear) clear.receiveShadow = false;
    this.lit = new THREE.MeshStandardMaterial({ map: this.signs.texture, emissive: 0xffffff, emissiveMap: this.signs.texture, emissiveIntensity: 0, roughness: 0.6, transparent: true, alphaTest: 0.25, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    this.group.add(this.signs.mesh(this.lit));
    const b = new THREE.Box3().setFromObject(this.group), s = b.getBoundingSphere(new THREE.Sphere()); this.middle.copy(s.center); this.radius = s.radius;
  }

  update(p: THREE.Vector3, night: number) { this.m.night.value = night; if (this.lit) this.lit.emissiveIntensity = 0.05 + night * 0.4; this.group.visible = p.distanceTo(this.middle) < this.radius + 1600; }
}
