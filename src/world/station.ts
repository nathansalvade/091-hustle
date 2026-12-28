import * as THREE from 'three';
import type { Physics } from '../game/physics';
import { random, type Detail } from './detail';
import { asphaltTexture, ballastTexture, clip, glassMaterial, graniteTexture, Kit, loft, merge, skirt, solidMaterial, surface, type V3 } from './kit';
import { NAMES } from './names';
import { paint } from './props';
import { backWall, bed, BRIDGE, CONCOURSE, FLOOR, HOUSE, offset, PITS, platformY, PLATFORM_1, PLATFORM_23, RAIL, RISE, TRACKS, trackZ, UNDERPASS, WALKWAY, walkY, YARD, type P2, type Pit, type Track } from './railway';
import { BLUE, Boards, brand, dial, logo, plate, quad, RED, Signs } from './signs';
import { LONG, REGIONAL, train } from './train';

const PLASTER = 0xb3a99b, STONE = 0xd6d2c8, CORNICE = 0x8d877d, STEEL = 0x34383b, DARK = 0x1f2224, CONCRETE = 0xa8a59d, TILES = 0x4d3b33, ZINC = 0x6f7476, WHITE = 0xe9e8e3;
const HARD = { hard: true };
const range = (n: number) => [...Array(n).keys()];
const TOWER = 8.6, WIDTH = 33.18, DEPTH = 14.6;

/** Stazione di Locarno-Muralto: fabbricato del 1874 restaurato nel 2019, pensiline, binari, linea aerea, sottopassi. */
export class Station {
  readonly group = new THREE.Group();
  /** Punti luce per i lampioni dinamici. */
  readonly lamps: THREE.Vector3[] = [];
  private readonly night = { value: 0 };
  private readonly k = new Kit();
  private readonly signs = new Signs();
  private readonly boards = new Boards();
  private readonly boardQuads: THREE.BufferGeometry[] = [];
  private readonly clocks: THREE.Matrix4[] = [];
  private readonly lit: THREE.MeshStandardMaterial[] = [];
  private readonly solid: THREE.Material;
  private hands: THREE.InstancedMesh[] = [];
  private readonly small: THREE.InstancedMesh[] = [];
  private minute = -1;

  constructor(d: Detail, private readonly ph: Physics) {
    const r = random(1874), std = (map: THREE.Texture) => new THREE.MeshStandardMaterial({ map, roughness: 0.92 });
    const gravel = std(ballastTexture(r)), asphalt = std(asphaltTexture(r)), granite = std(graniteTexture(r));
    this.solid = solidMaterial(d, this.night);

    this.ground(surface(YARD, bed, 2.6), gravel);
    this.ground(surface(PLATFORM_23, platformY, 2.4, PITS), asphalt);
    const split = 264; // lastre davanti al fabbricato, asfalto oltre
    this.ground(surface(clip(PLATFORM_1, 0, split, true), platformY, 2.6), granite);
    this.ground(surface(clip(PLATFORM_1, 0, split, false), platformY, 2.4, PITS), asphalt);
    this.ground(surface(HOUSE, () => FLOOR, 2.6), granite);
    this.ground(surface(CONCOURSE, () => FLOOR, 2.6), granite);
    this.ground(surface(WALKWAY, walkY, 2.4, PITS), asphalt);
    for (const [p, y, h] of [[PLATFORM_1, platformY, 1], [PLATFORM_23, platformY, 1], [CONCOURSE, () => FLOOR, 1.2], [WALKWAY, walkY, 1.2], [HOUSE, () => FLOOR - 0.001, 1.6]] as [P2[], (x: number) => number, number][]) this.k.put(skirt(p, y, h), CONCRETE, HARD);

    this.house();
    this.square();
    this.canopies();
    this.furniture();
    PITS.forEach((p, i) => this.stairs(p, i));
    this.tracks();
    this.wires();
    this.bridge();
    this.trains();
    this.finish();
  }

  private ground(g: THREE.BufferGeometry, m: THREE.Material) {
    const o = new THREE.Mesh(g, m), p = g.getAttribute('position');
    o.receiveShadow = true;
    this.group.add(o);
    this.ph.mesh({ positions: Float32Array.from(p.array), indices: Uint32Array.from({ length: p.count }, (_, i) => i) });
  }

  /** Quadrante orientato verso +z del sistema corrente. */
  private clock(x: number, y: number, z: number, d: number, both = false) {
    const k = this.k;
    for (const s of both ? [0, Math.PI] : [0]) k.at(x, y, z, s, () => {
      const o = both ? 0.09 : 0.06;
      this.signs.add(k.m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, o + 0.002)), 'orologio', d, d, (g, w, h) => { g.fillStyle = '#25282b'; g.fillRect(0, 0, w, h); dial(g, w, h); }, 190 / d);
      this.clocks.push(k.m.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, o + 0.012)).multiply(new THREE.Matrix4().makeScale(d, d, d)));
    });
    // cassa quadrata sottile con angoli smussati
    k.put(new THREE.CylinderGeometry(d * 0.7, d * 0.7, both ? 0.16 : 0.1, 8).rotateX(Math.PI / 2).rotateZ(Math.PI / 8).translate(x, y, z), 0x25282b);
  }

  private sign(key: string, w: number, h: number, x: number, y: number, z: number, draw: Parameters<Signs['add']>[4], ppm?: number) {
    this.signs.add(this.k.m.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)), key, w, h, draw, ppm);
  }

  private board(track: number, w: number, x: number, y: number, z: number) {
    const h = track ? w / 4 : w / 2;
    this.boardQuads.push(quad(w, h, ...Boards.rect(track)).applyMatrix4(new THREE.Matrix4().makeTranslation(x, y, z)).applyMatrix4(this.k.m));
  }

  // ---------------------------------------------------------------- fabbricato viaggiatori

  /** Finestra con cornice in pietra; `x` centro, `y` davanzale, nel piano della parete corrente. */
  private window(x: number, y: number, w: number, h: number, hood: '' | 'piano' | 'arco' = '', twin = false, lit = 0) {
    const k = this.k, t = 0.2;
    k.glass(w, h, x, y + h / 2, -0.2, lit);
    for (const s of [-1, 1]) { k.box(t, h + 0.1, 0.12, x + s * (w / 2 + t / 2), y + h / 2, 0.02, STONE); k.box(0.06, h, 0.06, x + s * (w / 2 - 0.03), y + h / 2, -0.16, DARK); }
    k.box(w + 2 * t, t, 0.12, x, y + h + t / 2, 0.02, STONE);
    k.box(w + 0.6, 0.13, 0.26, x, y - 0.065, 0.06, STONE);
    k.box(w, 0.06, 0.06, x, y + h - 0.03, -0.16, DARK); k.box(w, 0.06, 0.06, x, y + 0.03, -0.16, DARK);
    if (twin) k.box(0.24, h, 0.26, x, y + h / 2, -0.05, STONE); else k.box(0.07, h, 0.06, x, y + h / 2, -0.16, DARK);
    if (hood === 'piano') { k.box(w + 0.75, 0.2, 0.2, x, y + h + 0.42, 0.07, CORNICE); k.box(w + 0.95, 0.09, 0.34, x, y + h + 0.56, 0.12, CORNICE); for (const s of [-1, 1]) k.box(0.14, 0.3, 0.2, x + s * (w / 2 + 0.24), y + h + 0.3, 0.08, STONE); }
    if (hood === 'arco') {
      const r = (w + 1.1) / 2, n = 9;
      k.box(w + 1.1, 0.12, 0.3, x, y + h + 0.36, 0.1, CORNICE);
      for (let i = 0; i < n; i++) { const a = -0.55 + (1.1 * (i + 0.5)) / n, R = r / Math.sin(0.55); k.at(x + Math.sin(a) * R, y + h + 0.42 + (Math.cos(a) - Math.cos(0.55)) * R, 0.1, 0, () => k.put(new THREE.BoxGeometry((1.14 * R) / n, 0.14, 0.34).rotateZ(-a), CORNICE)); }
    }
  }

  /** Fasce e cornicione continui lungo una parete. */
  private bands(w: number, list: [number, number, number, number][]) { for (const [y, h, o, c] of list) this.k.block(w + 2 * o, h, o + 0.05, w / 2, y, o / 2, c); }

  private dentils(w: number, y: number) {
    const n = Math.round(w / 0.62);
    for (let i = 0; i <= n; i++) { this.k.box(0.17, 0.34, 0.42, (w * i) / n, y, 0.2, STONE); }
  }

  private balustrade(w: number, y: number) {
    const k = this.k, n = Math.round(w / 0.3);
    k.block(w, 0.12, 0.26, w / 2, y, -0.12, STONE); k.block(w, 0.13, 0.3, w / 2, y + 0.74, -0.12, STONE, HARD);
    for (let i = 0; i <= n; i++) { const x = (w * i) / n; if (i % 8 === 0) k.block(0.34, 0.76, 0.3, x, y, -0.12, STONE); else k.post(0.075, 0.62, x, y + 0.12, -0.12, STONE, {}, 0.045, 6); }
  }

  private tower(u: number, west: boolean) {
    const k = this.k, W = TOWER, D = DEPTH, H = 14.2;
    const levels: [number, number, number, number][] = [[0, 0.7, 0.05, 0x9c968c], [3.55, 0.14, 0.07, CORNICE], [6, 0.22, 0.12, CORNICE], [6.22, 0.2, 0.26, CORNICE], [7.0, 0.13, 0.08, CORNICE], [11.15, 0.13, 0.08, CORNICE], [13.05, 0.16, 0.08, STONE], [13.45, 0.14, 0.14, STONE], [14.0, 0.2, 0.5, STONE]];
    const face = (x: number, z: number, yaw: number, w: number, kind: 'fronte' | 'retro' | 'fianco' | 'interno') => k.at(x, 0, z, yaw, () => {
      const holes: { x: number; y: number; w: number; h: number }[] = [], c = w / 2;
      const pairs = kind === 'fronte' || kind === 'retro' ? [c] : [w * 0.2, w * 0.5, w * 0.8];
      const door = kind === 'fronte' || kind === 'retro';
      if (door) holes.push({ x: c, y: 0.02, w: 1.75, h: 3.0 });
      if (kind !== 'interno') for (const p of pairs) holes.push({ x: p, y: 7.35, w: door ? 1.75 : 1.1, h: 2.15 });
      for (const p of pairs) holes.push({ x: p, y: 11.45, w: 1.45, h: 1.5 });
      k.wall(w, -1.4, H, 0.4, PLASTER, holes);
      if (door) { k.glass(1.75, 3, c, 1.52, -0.25, 0.6); for (const s of [-0.84, 0, 0.84]) k.box(0.08, 3, 0.08, c + s, 1.52, -0.2, DARK); k.box(1.75, 0.08, 0.08, c, 2.35, -0.2, DARK); for (const s of [-1, 1]) k.block(0.16, 3.1, 0.08, c + s * 0.96, 0, 0.02, STONE); k.block(2.1, 0.18, 0.1, c, 3.02, 0.02, STONE); }
      if (kind !== 'interno') pairs.forEach((p, i) => (door ? this.window(p, 7.35, 1.75, 2.15, 'arco', true, 0.7) : this.window(p, 7.35, 1.1, 2.15, 'piano', false, i % 2 ? 0.8 : 0)));
      pairs.forEach((p, i) => { this.window(p, 11.45, 1.45, 1.5, '', true, i === 1 ? 0.8 : 0); for (const s of [-1, 1]) k.block(0.3, 1.9, 0.09, p + s * 1.28, 11.2, 0.03, STONE); });
      for (const s of [0.45, w - 0.45]) k.block(0.42, 1.85, 0.06, s, 11.22, 0.02, STONE);
      this.bands(w, levels.filter(([y]) => kind !== 'interno' || y > 11));
      this.dentils(w, 13.78);
    });
    face(u, 0, 0, W, 'fronte'); face(u + W, -D, Math.PI, W, 'retro');
    face(u + W, 0, Math.PI / 2, D, west ? 'interno' : 'fianco'); face(u, -D, -Math.PI / 2, D, west ? 'fianco' : 'interno');
    if (!west) k.at(u, 0, 0, 0, () => this.clock(6.6, 4.85, 0.06, 0.98));
    // tetto a padiglione in tegole scure, gronda sporgente
    const o = 1.05, e = H + 0.18, x0 = u - o, x1 = u + W + o, z0 = -D - o, z1 = o, c = u + W / 2, top = H + 1.5, hip = (W / 2 + o) * 0.95;
    k.box(W + 2 * o, 0.1, D + 2 * o, c, e - 0.04, -D / 2, 0x6a5a4c); k.box(W + 2 * o + 0.16, 0.14, D + 2 * o + 0.16, c, e + 0.06, -D / 2, 0x2f2a27);
    const a: V3 = [x0, e + 0.1, z1], b: V3 = [x1, e + 0.1, z1], d: V3 = [x1, e + 0.1, z0], f: V3 = [x0, e + 0.1, z0], p: V3 = [c, top, z1 - hip], q: V3 = [c, top, z0 + hip];
    const roof = new THREE.BufferGeometry(); roof.setAttribute('position', new THREE.Float32BufferAttribute([a, b, p, b, d, q, b, q, p, d, f, q, f, a, p, f, p, q].flat(), 3)); roof.computeVertexNormals();
    k.put(roof, TILES, HARD);
    // file di coppi: rilievi lungo la pendenza
    for (let z = z0 + 0.4; z < z1; z += 0.42) for (const s of [-1, 1]) {
      const reach = Math.min(1, (z - z0) / hip, (z1 - z) / hip), x = s * (W / 2 + o);
      k.bar([c + x, e + 0.13, z], [c + x * (1 - reach), e + 0.13 + (top - e - 0.1) * reach, z], 0.16, 0x5c463c, {}, 0.06);
    }
    k.block(0.7, 1.1, 0.7, c + 1.4, top - 0.7, -D * 0.6, 0x9a5a42); k.block(0.9, 0.12, 0.9, c + 1.4, top + 0.4, -D * 0.6, STONE);
  }

  private house() {
    const k = this.k, u0 = TOWER, C = WIDTH - 2 * TOWER, pitch = C / 5, F = -0.55, H = 11.1;
    k.within(new THREE.Matrix4().makeRotationY(-Math.atan2(0.0483, 0.99883)).setPosition(219.17, FLOOR, -331), () => {
      this.tower(0, true); this.tower(WIDTH - TOWER, false);
      // corpo centrale: cinque arcate, cinque finestre, attico arretrato
      const holes = range(5).flatMap((i) => { const x = pitch * (i + 0.5); return [{ x, y: 0.02, w: 2.16, h: 4.3, arch: true }, { x, y: 7.15, w: 1.05, h: 2.05 }]; });
      const front = (rear: boolean) => {
        k.wall(C, -1.4, H, 0.45, PLASTER, holes);
        range(5).forEach((i) => {
          const x = pitch * (i + 0.5), open = i === 2;
          this.window(x, 7.15, 1.05, 2.05, 'piano', false, i % 2 ? 0.8 : 0);
          // archivolto, chiave a mensola, pilastri bugnati
          for (let q = 0; q < 13; q++) { const a = (Math.PI * (q + 0.5)) / 13, r = 1.28; k.at(x + Math.cos(a) * r, 3.22 + Math.sin(a) * r, 0.03, 0, () => k.put(new THREE.BoxGeometry(0.4, 0.34, 0.2).rotateZ(a), STONE)); }
          k.block(0.34, 0.95, 0.34, x, 4.45, 0.12, 0xb9b4aa); k.block(0.46, 0.14, 0.44, x, 5.36, 0.14, STONE); k.box(0.22, 0.2, 0.42, x, 4.62, 0.14, 0xb9b4aa);
          for (const y of [0.05, 3.22]) k.box(2.16, 0.1, 0.12, x, y, -0.3, DARK);
          k.box(0.08, 1.05, 0.08, x, 3.75, -0.3, DARK); k.clear.push(paint(new THREE.CircleGeometry(1.08, 20, 0, Math.PI).translate(x, 3.22, -0.3), 0xffffff, 0.1).applyMatrix4(k.m));
          if (!open) { k.glass(2.16, 3.2, x, 1.62, -0.3, 0.12, true); for (const s of [-1.04, 0, 1.04]) k.box(0.08, 3.2, 0.08, x + s, 1.62, -0.3, DARK); }
          else {
            for (const s of [-0.98, 0.98]) k.box(0.2, 3.1, 0.12, x + s, 1.55, -0.3, DARK); // porte scorrevoli aperte
            this.sign('insegna-ingresso', 1.7, 0.3, x, 3.05, -0.2, brand('#17191b', '#fff'), 220);
          }
        });
        // vetri delle arcate: chi gioca non li attraversa
        range(5).forEach((i) => { if (i !== 2) k.box(2.16, 3.2, 0.03, pitch * (i + 0.5), 1.6, -0.36, DARK, { hard: true }); });
        for (let i = 0; i <= 5; i++) {
          const x = Math.min(C - 0.25, Math.max(0.25, pitch * i)), w = i % 5 ? 0.98 : 0.5;
          for (let q = 0; q < 6; q++) k.block(w - 0.02, 0.47, 0.14, x, 0.02 + q * 0.49, 0.05, q % 2 ? 0xc3beb4 : 0xb4afa5);
          k.block(w + 0.18, 0.12, 0.26, x, 2.96, 0.08, STONE); k.block(w + 0.28, 0.12, 0.32, x, 3.08, 0.1, STONE);
        }
        this.bands(C, [[5.5, 0.16, 0.12, CORNICE], [6, 0.22, 0.16, CORNICE], [6.22, 0.18, 0.4, 0x7d8a80], [6.9, 0.12, 0.08, CORNICE], [10.35, 0.12, 0.08, CORNICE], [10.75, 0.18, 0.2, CORNICE], [10.93, 0.2, 0.42, CORNICE]].map(([a, b, c, d]) => [a, b, c, d] as [number, number, number, number]));
        if (!rear) this.sign('nome-facciata', 3.6, 0.42, C / 2, 5.78, 0.13, plate('LOCARNO', '#8d877d', '#26241f', 'center', 0.85));
      };
      // i vetri veri stanno davanti alle lastre di collisione, che si tolgono dalla vista
      const mark = k.hard.length;
      k.at(u0, 0, F, 0, () => front(false));
      k.at(u0 + C, 0, -DEPTH + 0.3, Math.PI, () => front(true));
      this.hidden.push(...k.hard.splice(mark).filter((g, i, all) => { const p = g.getAttribute('position').count; if (p > 40) { k.hard.push(all[i]); return false; } return true; }));
      k.block(C, 0.3, DEPTH, u0 + C / 2, H - 0.1, -DEPTH / 2 - 0.1, 0x9b978e, HARD);
      k.block(C, 2.1, 9.2, u0 + C / 2, H + 0.1, -DEPTH / 2 - 1.8, 0xa9a196, HARD); k.block(C + 0.1, 0.16, 9.6, u0 + C / 2, H + 2.2, -DEPTH / 2 - 1.8, ZINC);
      for (const i of range(5)) for (const [z, s] of [[-DEPTH / 2 + 2.82, 0], [-DEPTH / 2 - 6.42, Math.PI]] as const) k.at(u0 + pitch * (i + 0.5), 0, z, s, () => { k.box(1.7, 1.1, 0.04, 0, H + 1.1, 0, DARK); k.glass(1.6, 1, 0, H + 1.1, 0.03, i % 2 ? 0.7 : 0); });
      for (const y of [0.5, 0.95]) k.box(C, 0.05, 0.05, u0 + C / 2, H + 0.05 + y, F - 0.3, WHITE);
      for (const i of range(9)) k.block(0.05, 1, 0.05, u0 + (C * i) / 8, H, F - 0.3, WHITE);

      this.hall(u0, C, F);
      this.wing(-10.1, 10.1, -1.5, true); this.wing(WIDTH, 10.1, -1, false);

      // gradinata in gneiss e parapetti
      for (let i = 0; i < 6; i++) k.block(35.4, 0.6, 0.34, WIDTH / 2, -0.6 - (i + 1) * 0.17, 1.95 + i * 0.34 - 0.17, 0x9b9992, HARD);
      for (const u of [12.6, 16.6, 20.6]) { const p: V3[] = [[u, 0.9, 1.6], [u, 0.9, 1.8], [u, -0.12, 3.8], [u, -1, 3.8]]; k.bar([u, 0, 1.6], p[0], 0.045, 0x9fa3a5); for (let i = 1; i < 4; i++) k.bar(p[i - 1], p[i], 0.045, 0x9fa3a5); }
      this.fence([[-17, 1.55], [-1.2, 1.55]], 0, 0); this.fence([[34.4, 1.55], [43.7, 1.55]], 0, 0); this.fence([[43.7, 1.55], [43.7, -12]], 0, 0);

      // terrazza del caffe'
      k.at(-13.8, 0, -6, 0, () => {
        for (const [x, z] of [[-1.4, -5.6], [1.6, -5.6], [-1.4, -1.8], [1.6, -1.8], [-1.4, 2.2], [1.6, 2.2]] as const) {
          k.post(0.035, 2.7, x, 0, z, 0x6b5a45, HARD); k.put(new THREE.ConeGeometry(2, 0.55, 4, 1).rotateY(Math.PI / 4).translate(x, 2.75, z), 0xd8cdb4); k.post(0.36, 0.05, x + 0.7, 0.72, z + 0.6, 0x5a4636); k.post(0.04, 0.72, x + 0.7, 0, z + 0.6, DARK);
          for (const s of [0, 2.1, 4.2]) { const cx = x + 0.7 + Math.cos(s) * 0.7, cz = z + 0.6 + Math.sin(s) * 0.7; k.box(0.42, 0.05, 0.42, cx, 0.45, cz, 0x7a5636); k.box(0.42, 0.4, 0.04, cx, 0.72, cz + Math.sin(s) * 0.2 + 0.02, 0x7a5636); for (const q of [-0.17, 0.17]) for (const w of [-0.17, 0.17]) k.block(0.03, 0.45, 0.03, cx + q, 0, cz + w, DARK); }
        }
      });
    });
  }

  private readonly hidden: THREE.BufferGeometry[] = [];

  private wing(u: number, w: number, z: number, west: boolean) {
    const k = this.k, D = DEPTH + z, H = 6;
    const face = (x: number, zz: number, yaw: number, len: number, n: number) => k.at(x, 0, zz, yaw, () => {
      const pitch = len / n, holes = range(n).map((i) => ({ x: pitch * (i + 0.5), y: 0.35, w: Math.min(1.9, pitch - 0.9), h: 4.1 }));
      k.wall(len, -1.4, H, 0.4, PLASTER, holes);
      for (const h of holes) {
        k.glass(h.w, 2.2, h.x, h.y + 1.1, -0.28, west ? 0.8 : 0.3); k.box(h.w, 1.9, 0.08, h.x, h.y + 3.15, -0.24, 0x9a9184); // tende avvolgibili
        for (let q = 0; q < 9; q++) k.box(h.w, 0.02, 0.1, h.x, h.y + 2.3 + q * 0.2, -0.23, 0x7f776b);
        for (const s of [-1, 0, 1]) k.box(0.07, 2.2, 0.08, h.x + s * (h.w / 2 - 0.035), h.y + 1.1, -0.24, DARK);
        for (const s of [-1, 1]) k.block(0.16, h.h, 0.1, h.x + s * (h.w / 2 + 0.08), h.y, 0.01, STONE);
        k.block(h.w + 0.4, 0.14, 0.24, h.x, h.y - 0.14, 0.04, STONE);
      }
      this.bands(len, [[0, 0.3, 0.05, 0x9c968c], [5.45, 0.14, 0.1, STONE], [5.8, 0.2, 0.28, STONE]]);
      this.balustrade(len, H);
    });
    face(u, z, 0, w, 3); if (west) face(u, -DEPTH, -Math.PI / 2, D, 4); else face(u + w, z, Math.PI / 2, D, 4);
    face(u + w, -DEPTH, Math.PI, w, 3);
    k.block(w, 0.25, D, u + w / 2, H - 0.25, z - D / 2, 0x8c8a84, HARD);
    for (const [dx, dz] of [[2, 4], [3.4, 6], [7.6, 5], [6, 9]]) { k.block(0.8, 0.45, 0.8, u + dx, H, z - dz, 0x8a8175); k.put(new THREE.IcosahedronGeometry(0.62, 1).translate(u + dx, H + 0.9, z - dz), 0x3f5f2f); }
    if (west) k.at(u, 0, -DEPTH + D / 2, -Math.PI / 2, () => this.sign('caffe', 3.2, 0.5, 0, 5, 0.07, plate(NAMES.cafe, '#2a2622', '#e8d9b0')));
    else k.at(u + w / 2, 0, z, 0, () => this.sign('info', 3, 0.42, 0, 4.85, 0.07, plate('i  Informazioni turistiche', BLUE)));
  }

  private hall(u0: number, C: number, F: number) {
    const k = this.k, z0 = -DEPTH + 0.8, z1 = F - 0.5, mid = (z0 + z1) / 2;
    k.box(C, 0.12, z1 - z0 + 0.6, u0 + C / 2, 5.3, mid, 0x4a4b4a, { hard: true, glow: 0.12 });
    for (const s of [-1, 1]) k.box(0.06, 5.3, z1 - z0, u0 + C / 2 + s * (C / 2 - 0.04), 2.65, mid, WHITE, { glow: 0.22 });
    for (const x of [3.4, 7.9, 12.4]) k.box(0.12, 0.05, z1 - z0 - 1.5, u0 + x, 5.2, mid, 0xfff3dc, { glow: 1 });
    for (const x of [5, 10.8]) for (const z of [mid - 2.6, mid + 2.6]) { // colonne in ghisa
      k.post(0.3, 0.3, u0 + x, 0, z, 0x33373a, HARD); k.post(0.17, 4.4, u0 + x, 0.3, z, 0x3d4245, HARD, 0.14, 14); k.post(0.15, 0.55, u0 + x, 4.7, z, 0x33373a, {}, 0.36, 14); k.post(0.21, 0.1, u0 + x, 1.3, z, 0x33373a, {}, 0.21, 14);
    }
    // sportelli: legno e rosso
    const cx = u0 + C - 2.1;
    k.block(0.9, 1.05, 8.2, cx, 0, mid, 0x8f1319, HARD); k.box(1.1, 0.08, 8.4, cx, 1.1, mid, 0x6b4a31); k.block(0.95, 0.12, 8.25, cx, 0, mid, DARK);
    for (const z of [-3, -1, 1, 3]) { k.box(0.06, 0.4, 0.55, cx + 0.1, 1.42, mid + z, DARK); k.box(0.3, 0.03, 0.3, cx + 0.1, 1.16, mid + z, DARK); }
    k.at(u0 + C - 0.09, 0, mid, -Math.PI / 2, () => { k.box(8.4, 2.6, 0.04, 0, 2.5, 0, 0x26282b); this.sign('sportello', 2.6, 0.5, -2.6, 3.4, 0.03, plate('Biglietti', '#26282b')); this.sign('logo-atrio', 1.5, 1.5, 1.8, 2.7, 0.03, (g, w) => logo(g, 0, 0, w), 180); });
    k.at(u0 + 0.09, 0, mid, Math.PI / 2, () => { this.board(0, 4.6, 0, 3, 0.05); k.box(4.8, 2.5, 0.08, 0, 3, 0, DARK); this.clock(3.6, 3.5, 0.04, 0.8); });
    for (const z of [mid - 3.4, mid + 3.4]) this.bench(u0 + 1.3, 0, z, Math.PI / 2);
    // espositori di opuscoli
    for (const u of [u0 + 5, u0 + 10.8]) { const z = mid; k.block(0.6, 0.95, 2.4, u, 0, z, WHITE, HARD); k.box(0.66, 0.06, 2.46, u, 0.98, z, 0xc4161c); for (const q of range(6)) k.box(0.4, 0.02, 0.26, u, 1.02, z - 0.95 + q * 0.38, [0x2f6f9f, 0xd9a441, 0x4f8f55][q % 3]); }
    this.lamps.push(new THREE.Vector3(227.7 + C / 2 - 4, FLOOR + 4.8, -337.5), new THREE.Vector3(227.7 + C / 2 + 4, FLOOR + 4.8, -337));
  }

  // ---------------------------------------------------------------- piazza, chiosco e pensiline

  private bench(x: number, y: number, z: number, yaw: number) {
    this.k.at(x, y, z, yaw, () => {
      const k = this.k;
      for (const q of range(4)) k.box(1.9, 0.04, 0.1, 0, 0.46, -0.18 + q * 0.12, 0x9a6b42, q === 1 ? HARD : {});
      for (const q of range(3)) k.box(1.9, 0.1, 0.035, 0, 0.62 + q * 0.13, -0.26 - q * 0.02, 0x9a6b42);
      for (const s of [-0.75, 0.75]) { k.block(0.06, 0.45, 0.44, s, 0, 0, STEEL); k.box(0.05, 0.55, 0.05, s, 0.7, -0.29, STEEL); }
    });
  }

  /** Ringhiera; `y0`, `y1` quote agli estremi. */
  private fence(p: P2[], y0: number, y1: number, h = 1.05) {
    const k = this.k, total = p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0); let done = 0;
    for (let i = 1; i < p.length; i++) {
      const [a, b] = [p[i - 1], p[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 1.7)), y = (t: number) => y0 + ((y1 - y0) * (done + l * t)) / total;
      const at = (t: number, q: number): V3 => [a[0] + (b[0] - a[0]) * t, y(t) + q, a[1] + (b[1] - a[1]) * t];
      for (const q of [0.25, 0.5, 0.75]) k.bar(at(0, h * q), at(1, h * q), 0.022, STEEL);
      k.bar(at(0, h), at(1, h), 0.05, STEEL);
      for (let j = 0; j <= n; j++) k.bar(at(j / n, 0), at(j / n, h), 0.045, STEEL);
      const A = new THREE.Vector3(...at(0, 0)).applyMatrix4(k.m), B = new THREE.Vector3(...at(1, 0)).applyMatrix4(k.m);
      this.ph.wall([A.x, A.z], [B.x, B.z], Math.min(A.y, B.y) - 0.3, Math.max(A.y, B.y) + h, 0.12);
      done += l;
    }
  }

  private square() {
    const k = this.k;
    // chiosco e negozio: vetrine sotto una fascia bianca
    const shop: P2[] = [[184.5, -321.7], [192.18, -321.31], [192.87, -333.42], [199.23, -333.06], [199.9, -344.75], [185.69, -345.3]], y0 = 10.4, top = 15.1;
    k.prism(shop, top - 0.75, top, 0xdedcd6, HARD); k.prism(shop, y0, 11.35, 0x5a5854, HARD);
    shop.forEach((a, i) => {
      const b = shop[(i + 1) % shop.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      k.at(a[0], 0, a[1], -Math.atan2(b[1] - a[1], b[0] - a[0]), () => {
        const s = 1, n = Math.max(1, Math.round(l / 1.6));
        k.box(l, 3.2, 0.08, l / 2, 12.85, -0.12 * s, 0x2a2e31, HARD); k.glass(l - 0.1, 2.9, l / 2, 12.85, -0.05, i === 5 || i === 0 ? 1 : 0.6);
        for (let q = 0; q <= n; q++) k.box(0.07, 3, 0.1, (l * q) / n, 12.85, -0.02, 0x8f9496); k.box(l, 0.07, 0.1, l / 2, 13.5, -0.02, 0x8f9496);
      });
    });
    k.prism([[185, -345], [199.5, -344.5], [199, -333.4], [192.5, -333.8], [191.9, -321.7], [184.8, -322]], top - 0.02, top + 0.06, 0x77756e);
    k.at(184.9, 0, -331, -Math.PI / 2 + 0.056, () => { this.sign('vado', 2.6, 0.62, 3.6, 14.7, 0.32, plate(NAMES.shop, RED, '#fff', 'center', 0.85)); this.sign('edicola', 2.6, 0.62, -9, 14.7, 0.32, plate(NAMES.kiosk, '#f3b61f', '#1b1b1b', 'center', 0.72)); });
    k.at(188.6, 0, -321.35, 0.05, () => this.sign('vado', 2.6, 0.62, 0, 14.72, 0.12, plate(NAMES.shop, RED, '#fff', 'center', 0.85)));

    // grande tettoia sulla piazza: lastra chiara su pilastri d'acciaio nero
    const roof: P2[] = [[177.2, -313], [184.6, -312.7], [186.5, -355.3], [179.3, -355.6]];
    k.prism(roof, 17.02, 17.4, 0xc9c0b5, HARD); k.prism(roof.map(([x, z]): P2 => [181.9 + (x - 181.9) * 0.97, -334.2 + (z + 334.2) * 0.995]), 16.88, 17.03, 0x2c2f31);
    for (let i = 0; i < 8; i++) {
      const z = -314.6 - i * 5.62, dx = (-z - 313) * 0.0475, y = 10.7 + Math.max(0, (-z - 325) * 0.035);
      for (const x of [178.7 + dx, 183.3 + dx]) k.block(0.22, 16.6 - y + 0.3, 0.22, x, y - 0.3, z, STEEL, HARD);
      k.box(6.6, 0.32, 0.16, 181 + dx, 16.72, z, STEEL); k.box(3.4, 0.07, 0.16, 181 + dx, 16.5, z, 0xfff1d8, { glow: 0.8 });
      if (i % 2) this.lamps.push(new THREE.Vector3(181 + dx, 16.2, z));
    }
    for (const s of [0, 1]) k.bar([177.6 + s * 6.6, 16.72, -313.4], [179.6 + s * 6.6, 16.72, -355], 0.16, STEEL, {}, 0.3);
    k.at(181, 0, -312.75, 0.04, () => this.sign('tettoia', 4.4, 0.8, 0, 17.95, 0, brand('#fff', RED)));
    k.at(178.1, 0, -334.4, -Math.PI / 2 + 0.05, () => { this.sign('tettoia', 4.4, 0.8, 0, 17.95, 0.05, brand('#fff', RED)); k.box(4.5, 0.9, 0.08, 0, 17.95, 0, WHITE); });
    k.box(4.5, 0.9, 0.08, 181, 17.95, -312.8, WHITE);

    // totem rosso all'ingresso
    k.at(228.2, FLOOR, -328.9, 0.02, () => { k.block(0.72, 2.3, 0.2, 0, 0, 0, 0xc4161c, HARD); this.sign('totem', 0.62, 2.1, 0, 1.18, 0.105, (g, w, h) => { g.fillStyle = RED; g.fillRect(0, 0, w, h); logo(g, w * 0.2, w * 0.15, w * 0.6); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = `700 ${w * 0.17}px Helvetica, Arial, sans-serif`; NAMES.rail.split(' ').forEach((t, i) => g.fillText(t, w / 2, w * (1.05 + i * 0.22))); g.fillStyle = '#fff'; g.fillRect(w * 0.12, w * 1.7, w * 0.76, h - w * 1.85); g.fillStyle = '#333'; for (let i = 0; i < 16; i++) g.fillRect(w * 0.18, w * 1.78 + i * w * 0.08, w * (0.4 + ((i * 7) % 5) * 0.05), w * 0.03); }, 220); });
    // pennoni
    for (const [x, z, c] of [[186.3, -309.6, 0xc8102e], [188.2, -310.4, 0x2f6fb0], [190.1, -311.2, 0xf2c230]] as const) { k.post(0.06, 8.4, x, 10.4, z, 0xd5d7d8, HARD, 0.035); k.box(0.03, 1.8, 1.1, x, 17.6, z + 0.62, c); }
  }

  /** Pensilina di marciapiede: due falde appena inclinate verso il centro, travi a sbalzo su una fila di pilastri. */
  private canopy(north: P2[], south: P2[], spine: number, post: number, y: number, dip: number, first: number, every: number, cast: boolean) {
    const k = this.k, x0 = north[0][0], x1 = north[north.length - 1][0];
    const z = (p: P2[], x: number) => { for (let i = 1; i < p.length; i++) if (x <= p[i][0] || i === p.length - 1) { const [a, b] = [p[i - 1], p[i]]; return a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]); } return p[0][1]; };
    const across = (x: number): V3[] => { const n = z(north, x), s = z(south, x), m = n + (s - n) * spine; return [[x, y, n], [x, y - dip, m], [x, y, s], [x, y - 0.12, s], [x, y - dip - 0.12, m], [x, y - 0.12, n]]; };
    const n = Math.ceil((x1 - x0) / 6), xs = range(n + 1).map((i) => x0 + ((x1 - x0) * i) / n), rings = xs.map(across);
    k.hard.push(loft(rings.map((r) => [...r].reverse()), (_, q) => [cast ? 0x8a7c62 : 0x565a5c, cast ? 0x8a7c62 : 0x565a5c, WHITE, 0x827f78, 0x827f78, WHITE][q]).applyMatrix4(k.m));
    for (const e of [north, south]) for (let i = 1; i < e.length; i++) k.bar([e[i - 1][0], y - 0.06, e[i - 1][1]], [e[i][0], y - 0.06, e[i][1]], 0.1, 0xc9cbc9, {}, 0.26);
    for (const t of [0.1, 0.26, 0.42, 0.58, 0.74, 0.9]) for (let i = 1; i < xs.length; i++) {
      const p = (x: number): V3 => { const a = z(north, x), b = z(south, x), d = t < spine ? t / spine : (1 - t) / (1 - spine); return [x, y - dip * d - 0.2, a + (b - a) * t]; };
      k.bar(p(xs[i - 1]), p(xs[i]), 0.07, STEEL, {}, 0.12);
    }
    for (let x = x0 + first; x < x1 - 1; x += every) {
      const a = z(north, x), b = z(south, x), c = a + (b - a) * post, m = a + (b - a) * spine, f = platformY(x), under = y - 0.3;
      if (cast) { k.post(0.2, 0.25, x, f, c, CONCRETE, HARD); k.post(0.1, y - dip - f - 0.3, x, f, c, STEEL, HARD, 0.085, 12); k.post(0.09, 0.3, x, y - dip - 0.75, c, STEEL, {}, 0.2, 12); }
      else { k.block(0.55, 0.3, 0.55, x, f, c, CONCRETE, HARD); k.block(0.3, y - dip - f - 0.3, 0.3, x, f, c, STEEL, HARD); }
      for (const [e, s] of [[a + 0.15, -1], [b - 0.15, 1]] as const) {
        k.bar([x, y - dip - 0.38, m], [x, under, e], 0.12, STEEL, {}, 0.3);
        const reach = Math.min(1.5, Math.abs(e - c) * 0.6); // mensola curva
        for (let q = 0; q < 4; q++) { const t = (v: number): V3 => [x, y - dip - 1.5 + Math.sin((v * Math.PI) / 2) * 1.15, c + s * (1 - Math.cos((v * Math.PI) / 2)) * reach]; k.bar(t(q / 4), t((q + 1) / 4), 0.08, STEEL, {}, 0.12); }
      }
      if (x + every < x1) {
        k.box(2.6, 0.07, 0.12, x + every / 2, y - dip - 0.42, m + (b - m) * 0.35, 0xfff4dd, { glow: 1 }); k.box(2.8, 0.06, 0.2, x + every / 2, y - dip - 0.36, m + (b - m) * 0.35, 0x9ea3a5);
        this.lamps.push(new THREE.Vector3(x + every / 2, y - dip - 0.8, m + (b - m) * 0.35));
      }
    }
  }

  private canopies() {
    const k = this.k;
    this.canopy([[186.5, -353.7], [208.9, -352.9], [262, -349.4], [357.6, -344.3]], [[186.5, -345.5], [208.9, -345.6], [262, -343.7], [264, -341.8], [302, -339.7], [357.6, -337.7]], 0.62, 0.27, 16.72, 0.3, 4, 7.1, true);
    this.canopy([[208.8, -365.9], [375, -357]], [[208.8, -358.9], [375, -350.5]], 0.5, 0.5, 16.86, 0.34, 5, 10.6, false);
    // percorso coperto verso la ferrovia delle valli
    const out: P2[] = [[187, -355.7], [209, -366.7], [220, -372.2], [228.5, -376.2], [237.5, -378.4], [253.2, -377.4]], inn: P2[] = [[194, -354.2], [209.4, -362.2], [219.5, -367.2], [226.5, -371], [236, -373.3], [253.2, -372.8]];
    const poly = [...out, ...[...inn].reverse()];
    k.prism(poly, 15.5, 15.66, 0x827f78, HARD); k.prism(poly, 15.36, 15.5, 0x54585a);
    for (const e of [out, inn]) for (let i = 1; i < e.length; i++) k.bar([e[i - 1][0], 15.52, e[i - 1][1]], [e[i][0], 15.52, e[i][1]], 0.1, 0xc9cbc9, {}, 0.3);
    for (const [i, t] of [[0, 0.3], [0, 0.65], [1, 0.05], [1, 0.75], [2, 0.6], [3, 0.4], [4, 0.1], [4, 0.6]] as const) {
      const p = (e: P2[], q: number): P2 => { const [a, b] = [e[i], e[i + 1]]; return [a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q]; }, [a, b] = [p(out, t), p(inn, t)];
      for (const s of [0.16, 0.84]) { const x = a[0] + (b[0] - a[0]) * s, z = a[1] + (b[1] - a[1]) * s; k.post(0.09, 15.4 - walkY(x) + 0.2, x, walkY(x) - 0.2, z, STEEL, HARD); }
      k.bar([a[0], 15.28, a[1]], [b[0], 15.28, b[1]], 0.12, STEEL, {}, 0.2);
      this.lamps.push(new THREE.Vector3((a[0] + b[0]) / 2, 15, (a[1] + b[1]) / 2)); k.box(1.4, 0.06, 0.14, (a[0] + b[0]) / 2, 15.3, (a[1] + b[1]) / 2 + 0.4, 0xfff4dd, { glow: 1 });
    }
    this.fence([[209.6, -365.6], [218.4, -367.7], [226, -371.3], [235.5, -373.5], [253, -372.9], [264.3, -372.7], [282, -372.7]], FLOOR, 12.1);
    this.fence([[282, -372.7], [282, -378.9]], 12.1, 12.1);
    // testata dei binari 1 e 2
    this.fence([[207.05, -359.2], [207.05, -351]], FLOOR, FLOOR);
    k.at(207.1, FLOOR + 0.55, -355.1, -Math.PI / 2, () => { k.box(5.2, 0.85, 0.05, 0, 0, 0.1, WHITE); this.sign('striscione', 5.1, 0.78, 0, 0, 0.13, (g, w, h) => { g.fillStyle = '#0f6f86'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = `700 ${h * 0.34}px Helvetica, Arial, sans-serif`; g.fillText('Il lago comincia qui.', h * 0.3, h * 0.45); g.font = `400 ${h * 0.2}px Helvetica, Arial, sans-serif`; g.fillText('Binari 1, 2 e 3: si sale dal lato della città.', h * 0.3, h * 0.78); logo(g, w - h * 0.85, h * 0.15, h * 0.7); }, 130); });
    this.fence([[207.05, -365.4], [207.05, -365.95]], FLOOR, FLOOR);

    // accesso alla ferrovia delle valli: tetto alto e portale blu
    k.prism([[253.3, -382.3], [264.4, -381.7], [264, -372.9], [253.4, -373.4]], 18.8, 19.2, 0x77756e, HARD); k.prism([[253.2, -382.4], [264.5, -381.8], [264.1, -372.8], [253.3, -373.3]], 18.86, 19.14, 0xd0d2d0);
    for (const [x, z] of [[254, -381.6], [263.7, -381.1], [254, -374.1], [263.4, -373.6]]) k.post(0.13, 18.9 - 12.1, x, 12, z, 0x8f9496, HARD);
    k.at(264.35, 12.15, -375.8, -Math.PI / 2, () => {
      for (const s of [-2.05, 2.05]) k.block(0.35, 3.3, 0.35, s, 0, 0, 0x1a56a8, HARD);
      k.block(4.5, 0.75, 0.4, 0, 2.75, 0, 0x1a56a8, HARD); this.sign('valli', 4.3, 0.5, 0, 3.12, 0.21, plate(NAMES.valleyGate, '#1a56a8'));
      this.sign('valli-logo', 1.5, 0.45, 0, 2.45, 0.02, plate(NAMES.valley, '#f3f1ea', '#1a56a8', 'center', 0.8));
    });
    for (let x = 265; x <= 280.6; x += 2.6) { for (const z of [-379, -373]) k.block(0.09, 3.1, 0.09, x, 12.1, z, STEEL, HARD); k.bar([x, 15.2, -379], [x, 15.2, -373], 0.09, STEEL, {}, 0.16); }
    k.at(272.8, 15.32, -376, 0, () => { const g = new THREE.PlaneGeometry(16.4, 6.4).rotateX(-Math.PI / 2); k.within(new THREE.Matrix4(), () => { const p = g.clone(); p.deleteAttribute('uv'); this.glassRoof.push(g.applyMatrix4(k.m)); p.dispose(); }); for (let z = -3; z <= 3; z += 1.5) k.box(16.4, 0.05, 0.06, 0, 0, z, 0x9ea3a5); });

    // deposito biciclette a due piani, tetto in lamiera bruna
    const bike: P2[] = [[314.1, -374.2], [355.6, -372], [356, -380.6], [314.5, -382.8]];
    k.prism(bike, 17.6, 17.85, 0x7a4532, HARD);
    for (let i = 0; i <= 26; i++) { const x = 314.6 + (i * 41.2) / 26, z = -374.2 + (x - 314.1) * 0.053; k.bar([x, 17.9, z], [x + 0.4, 17.9, z - 8.5], 0.07, 0x6a3a2a); }
    for (let i = 0; i <= 8; i++) { const x = 315 + i * 5.05, z = -374.6 + (x - 314.1) * 0.053; for (const d of [0, -7.8]) k.block(0.16, 6.2, 0.16, x + (d ? 0.4 : 0), 11.6, z + d, STEEL, HARD); k.bar([x, 17.45, z], [x + 0.4, 17.45, z - 7.8], 0.14, STEEL, {}, 0.26); }
    k.prism(bike.map(([x, z]): P2 => [335 + (x - 335) * 0.99, -377.4 + (z + 377.4) * 0.93]), 11, 12.9, 0xa39f96, HARD);
    const tint = [0xb5332e, 0x2c5f94, 0x3c7a4c, 0x26282a, 0xd8a22e, 0xcfd2d3];
    for (let i = 0; i < 62; i++) for (const row of [-375.6, -379.6]) { if ((i * 7 + (row < -377 ? 3 : 0)) % 5 === 0) continue; const x = 316 + i * 0.63, z = row + (x - 314.1) * 0.053, c = tint[(i * 5 + (row < -377 ? 2 : 0)) % 6]; for (const d of [-0.52, 0.52]) k.put(new THREE.TorusGeometry(0.32, 0.022, 4, 12).rotateY(Math.PI / 2).translate(x, 13.24, z + d), DARK); k.bar([x, 13.24, z - 0.52], [x, 13.75, z - 0.1], 0.035, c); k.bar([x, 13.75, z - 0.1], [x, 13.8, z + 0.38], 0.035, c); k.bar([x, 13.8, z + 0.38], [x, 13.24, z + 0.52], 0.035, c); k.box(0.42, 0.03, 0.03, x, 13.95, z + 0.36, DARK); k.box(0.12, 0.05, 0.22, x, 13.92, z - 0.16, DARK); }
  }

  private readonly glassRoof: THREE.BufferGeometry[] = [];

  // ---------------------------------------------------------------- arredo dei marciapiedi

  private furniture() {
    const k = this.k, mid = (x: number) => (trackZ(TRACKS[1], x) + trackZ(TRACKS[2], Math.max(x, 235))) / 2, p1 = (x: number) => trackZ(TRACKS[0], x) + 1.68, YAW = -0.055;
    // bordo chiaro e strisce tattili
    const strip = (t: Track, side: number, a: number, b: number) => {
      const e = offset(t, side * 1.83, a, b), y = (x: number) => platformY(x) + 0.012;
      for (let i = 1; i < e.length; i++) k.bar([e[i - 1][0], y(e[i - 1][0]) - 0.012, e[i - 1][1]], [e[i][0], y(e[i][0]) - 0.012, e[i][1]], 0.3, 0xc4c1b8, {}, 0.03);
      for (const d of [2.5, 2.62, 2.74, 2.86]) { const l = offset(t, side * d, a, b); for (let i = 1; i < l.length; i++) k.bar([l[i - 1][0], y(l[i - 1][0]) - 0.012, l[i - 1][1]], [l[i][0], y(l[i][0]) - 0.012, l[i][1]], 0.05, 0xf0efe9, {}, 0.032); }
    };
    strip(TRACKS[0], 1, 210, 486); strip(TRACKS[1], -1, 216, 429); strip(TRACKS[2], 1, 238, 429);

    const hang = (x: number, z: number, top: number, w: number, y: number) => { for (const s of [-1, 1]) k.block(0.05, top - y, 0.05, x + s * w * 0.4, y, z, STEEL); };
    /** Tabellone luminoso a due facce, perpendicolare ai binari. */
    const display = (x: number, z: number, track: number) => k.at(x, platformY(x) + 3.05, z, Math.PI / 2 + YAW, () => { k.box(2.5, 0.72, 0.22, 0, 0, 0, DARK); this.board(track, 2.4, 0, 0, 0.115); k.at(0, 0, 0, Math.PI, () => this.board(track, 2.4, 0, 0, 0.115)); hang(0, 0, 1.1, 2, 0.3); });
    const sector = (x: number, z: number, a: string, b: string, top = 1.4) => k.at(x, platformY(x) + 2.95, z, Math.PI / 2 + YAW, () => { for (const s of [0, Math.PI]) k.at(0, 0, 0, s, () => { [a, b].forEach((t, i) => this.sign(`settore-${t}`, 0.44, 0.44, (i - 0.5) * 0.5, 0, 0.045, (g, w, h) => { plate(t, BLUE)(g, w, h); g.strokeStyle = '#fff'; g.lineWidth = w * 0.03; g.strokeRect(w * 0.06, h * 0.06, w * 0.88, h * 0.88); }, 130)); }); k.box(1.02, 0.5, 0.07, 0, 0, 0, 0x101a48); hang(0, 0, top, 1.4, 0.2); });
    const name = (x: number, z: number, y = 2.55) => k.at(x, platformY(x) + y, z, YAW, () => { for (const s of [0, Math.PI]) k.at(0, 0, 0, s, () => this.sign('locarno', 1.7, 0.4, 0, 0, 0.04, plate('Locarno', BLUE), 180)); k.box(1.76, 0.46, 0.06, 0, 0, 0, WHITE); });
    const bin = (x: number, z: number) => { const y = platformY(x); [0x4a7a48, 0x2f5f94, 0xc9a227, 0x55595c].forEach((c, i) => { k.block(0.4, 1.02, 0.5, x - 0.62 + i * 0.41, y, z, 0xa9adaf, i ? {} : HARD); k.box(0.34, 0.24, 0.02, x - 0.62 + i * 0.41, y + 0.8, z + 0.26, c); k.box(0.34, 0.24, 0.02, x - 0.62 + i * 0.41, y + 0.8, z - 0.26, c); k.box(0.24, 0.1, 0.52, x - 0.62 + i * 0.41, y + 0.8, z, DARK); }); };
    const shelter = (x: number, z: number, l: number) => k.at(x, platformY(x), z, YAW, () => {
      k.block(l, 0.45, 0.12, 0, 0, -1.1, CONCRETE, HARD); for (const s of [-1, 1]) k.block(0.12, 0.45, 2.2, (s * l) / 2, 0, 0, CONCRETE, HARD);
      k.block(l + 0.3, 0.16, 2.6, 0, 2.5, 0, STEEL, HARD);
      for (const s of [-1, 1]) { for (const zz of [-1.1, 1.1]) k.block(0.09, 2.5, 0.09, (s * l) / 2, 0, zz, STEEL, HARD); k.at((s * l) / 2, 0, 0, Math.PI / 2, () => k.glass(2.2, 2.05, 0, 1.47, 0, 0.05, true)); }
      k.glass(l, 2.05, 0, 1.47, -1.1, 0.05, true); k.glass(l * 0.6, 2.05, -l * 0.2, 1.47, 1.1, 0.05, true); this.bench(-0.8, 0, -0.6, 0); this.bench(1.4, 0, -0.6, 0); k.box(l * 0.7, 0.05, 0.1, 0, 2.46, 0, 0xfff4dd, { glow: 1 });
    });
    const machine = (x: number, y: number, z: number, yaw: number) => k.at(x, y, z, yaw, () => {
      k.block(0.95, 1.95, 0.55, 0, 0, 0, 0xc4161c, HARD);
      this.sign('biglietti', 0.88, 1.88, 0, 0.98, 0.281, (g, w, h) => { g.fillStyle = RED; g.fillRect(0, 0, w, h); logo(g, w * 0.08, w * 0.08, w * 0.24); g.fillStyle = '#fff'; g.font = `700 ${w * 0.13}px Helvetica, Arial, sans-serif`; g.fillText('Biglietti', w * 0.38, w * 0.25); g.fillStyle = '#1b2f9c'; g.fillRect(w * 0.1, h * 0.24, w * 0.62, h * 0.24); g.fillStyle = '#dfe6ff'; for (let i = 0; i < 4; i++) g.fillRect(w * 0.14, h * (0.27 + i * 0.05), w * (0.5 - i * 0.07), h * 0.025); g.fillStyle = '#2a2c2e'; g.fillRect(w * 0.78, h * 0.26, w * 0.14, h * 0.16); g.fillRect(w * 0.1, h * 0.62, w * 0.5, h * 0.12); }, 170);
    });
    const post = (x: number, z: number) => { const y = platformY(x); k.post(0.07, 5, x, y, z, 0x8f9496, HARD, 0.05); k.put(new THREE.CylinderGeometry(0.42, 0.1, 0.22, 14).translate(x, y + 5.1, z), 0x9ea3a5); k.post(0.34, 0.04, x, y + 4.97, z, 0xfff4dd, { glow: 1 }, 0.34, 14); this.lamps.push(new THREE.Vector3(x, y + 4.7, z)); };
    const poster = (x: number, z: number, n: number) => k.at(x, platformY(x), z, YAW, () => {
      for (const s of [-0.68, 0.68]) k.block(0.07, 2.2, 0.07, s, 0, 0, 0x9ea3a5, HARD); k.box(1.3, 1.75, 0.06, 0, 1.25, 0, 0x3a3e40, HARD);
      const [title, a, b] = [['Orario', '#f4d23c', '#222'], ['Isole di Brissago', '#0f7f8f', '#fff'], ['Centovalli in treno', '#2f6b3f', '#fff']][n % 3];
      for (const s of [0, Math.PI]) k.at(0, 0, 0, s, () => this.sign(`manifesto-${n % 3}`, 1.2, 1.65, 0, 1.25, 0.035, (g, w, h) => {
        g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = b; g.font = `700 ${w * 0.12}px Helvetica, Arial, sans-serif`; g.fillText(title, w * 0.07, w * 0.17);
        if (n % 3 === 0) for (let i = 0; i < 26; i++) for (let j = 0; j < 4; j++) g.fillRect(w * (0.07 + j * 0.22), h * (0.2 + i * 0.029), w * (0.08 + ((i * 3 + j) % 4) * 0.03), h * 0.011);
        else { g.fillStyle = '#cfe6ea'; g.beginPath(); g.moveTo(0, h * 0.75); g.lineTo(w * 0.3, h * 0.38); g.lineTo(w * 0.55, h * 0.62); g.lineTo(w * 0.78, h * 0.32); g.lineTo(w, h * 0.6); g.lineTo(w, h); g.lineTo(0, h); g.fill(); g.fillStyle = '#ffffff55'; g.fillRect(0, h * 0.82, w, h * 0.03); logo(g, w * 0.8, h * 0.87, w * 0.14); }
      }, 150));
    });

    // marciapiede 1
    for (const [x, l] of [[214, 'A'], [262, 'A'], [310, 'B'], [350, 'B'], [398, 'C'], [452, 'C']] as const) { const z = p1(x) + (x < 358 ? 2.1 : 1.2); if (x > 358) { k.post(0.06, 3.4, x, platformY(x), z, STEEL, HARD); } sector(x, z, l, '1', x < 358 ? 1.4 : 0.3); }
    display(224, p1(224) + 2.6, 1); display(290, p1(290) + 2.6, 1);
    for (const x of [218, 254, 281, 330]) name(x, p1(x) + 2.05);
    k.at(238, platformY(238) + 3.1, p1(238) + 3.1, Math.PI / 2 + YAW, () => this.clock(0, 0, 0, 0.75, true)); k.at(318, platformY(318) + 3.1, p1(318) + 3, Math.PI / 2 + YAW, () => this.clock(0, 0, 0, 0.75, true));
    for (const x of [268, 312, 344]) bin(x, p1(x) + 5.4); for (const x of [272, 284, 300, 322, 336]) this.bench(x, platformY(x), p1(x) + 6.6, YAW); for (const x of [276, 306, 328]) poster(x, p1(x) + 6.8, Math.round(x));
    machine(231.6, FLOOR, backWall(231.6) - 0.65, Math.PI + YAW); machine(246.4, FLOOR, backWall(246.4) - 0.65, Math.PI + YAW); machine(201.2, FLOOR, -345.75, Math.PI);
    for (const x of [366, 386, 406, 424, 446, 464, 482]) post(x, p1(x) + 2.3);
    for (const x of [390, 412, 455]) { this.bench(x, platformY(x), p1(x) + 3.2, YAW); poster(x + 3, p1(x) + 3.4, x); } name(400, p1(400) + 3.4, 2.3); k.post(0.05, 2.6, 400, platformY(400), p1(400) + 3.4, STEEL, HARD);
    k.at(436.5, platformY(436) + 3.2, p1(436) + 2.6, Math.PI / 2 + YAW, () => { this.clock(0, 0, 0, 0.75, true); k.post(0.05, 3.3, 0, -3.2, 0, STEEL); });
    this.fence([[357.4, -337.9], [368, -337.9], [380, -336.1], [395, -333.7], [410, -330.9], [420, -329.4]], platformY(357), platformY(420));

    // marciapiede 2/3: quote e simboli ripetuti fra i pilastri
    for (const [x, l] of [[222, 'A'], [270, 'A'], [312, 'B'], [354, 'B'], [398, 'C'], [424, 'C']] as const) { const z = mid(x); if (x > 376) k.post(0.06, 3.4, x, platformY(x), z, STEEL, HARD); sector(x, z - 0.62, '3', l, x < 376 ? 1.3 : 0.2); sector(x, z + 0.62, l, '2', x < 376 ? 1.3 : 0.2); }
    for (const x of [232, 294, 340]) { display(x, mid(x) + 1.7, 2); display(x + 0.4, mid(x) - 1.7, 3); }
    for (const x of [214, 247, 288.5, 331, 362]) name(x, mid(x) + 0.35);
    for (const x of [226, 301, 367]) k.at(x, platformY(x) + 3.1, mid(x) + 1.2, Math.PI / 2 + YAW, () => { this.clock(0, 0, 0, 0.75, true); k.block(0.05, 1.1, 0.05, 0, 0.3, 0, STEEL); });
    shelter(251, mid(251), 5.4); shelter(316, mid(316), 5.4);
    for (const x of [229, 264, 307, 351]) bin(x, mid(x)); for (const x of [237, 276, 292, 325, 345, 359]) this.bench(x, platformY(x), mid(x) + 0.35, YAW); for (const x of [239.6, 282, 336, 371]) poster(x, mid(x), Math.round(x));
    machine(209.6, FLOOR, -362.4, -Math.PI / 2);
    for (const x of [384, 404, 420]) post(x, mid(x)); for (const x of [390, 411]) { this.bench(x, platformY(x), mid(x) + 0.35, YAW); k.block(1.2, 0.6, 1.2, x + 4, platformY(x), mid(x), CONCRETE, HARD); k.put(new THREE.IcosahedronGeometry(0.75, 1).translate(x + 4, platformY(x) + 1.05, mid(x)), 0x47682f); }
    // indicazioni all'imbocco
    k.at(205.6, FLOOR + 3.05, -349.4, -Math.PI / 2, () => { this.sign('vie', 3.2, 0.7, 0, 0, 0.05, (g, w, h) => { g.fillStyle = BLUE; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = `700 ${h * 0.34}px Helvetica, Arial, sans-serif`; g.fillText('↑  Binario 1   ·   Atrio', h * 0.2, h * 0.42); g.fillText('←  Binari 2, 3   ·   Valli', h * 0.2, h * 0.84); }); k.box(3.3, 0.8, 0.08, 0, 0, 0, DARK); hang(0, 0, 0.9, 2.6, 0.3); });
    k.at(204.8, FLOOR + 2.7, -353.8, -Math.PI / 2, () => { this.sign('attesa', 1.5, 0.36, 0, 0, 0.04, brand('#fff', RED), 180); k.box(1.56, 0.42, 0.06, 0, 0, 0, WHITE); k.block(0.05, 2.7, 0.05, 0, -2.7, 0, STEEL); });
  }

  /** Scala scoperta fino alla porta del sottopasso. */
  private stairs(p: Pit, i: number) {
    const k = this.k, w = p.z1 - p.z0, c = (p.z0 + p.z1) / 2, floor = p.y - p.steps * RISE, l = p.x1 - p.x0, valley = i === 2;
    for (let s = 0; s < p.steps; s++) { const top = p.y - (s + 1) * RISE; k.block(p.run, top - floor + 0.3, w, p.x0 + p.run * (s + 0.5), floor - 0.3, c, s % 2 ? 0x96938b : 0x9d9a92, HARD); k.box(0.04, 0.012, w, p.x0 + p.run * (s + 1) - 0.03, top + 0.006, c, 0xe8e6de); }
    const x = p.x0 + p.steps * p.run; k.block(p.x1 - x, 0.3, w, (x + p.x1) / 2, floor - 0.3, c, 0x8d8a83, HARD);
    for (const z of [p.z0 - 0.12, p.z1 + 0.12]) { k.block(l + 0.2, p.y + 0.95 - floor + 0.3, 0.24, p.x0 + l / 2 + 0.1, floor - 0.3, z, CONCRETE, HARD); k.bar([p.x0, p.y + 0.85, z + (z < c ? 0.2 : -0.2)], [x, floor + 0.85, z + (z < c ? 0.2 : -0.2)], 0.045, 0xb9bdbf); }
    k.block(0.24, p.y + 0.95 - floor + 0.3, w, p.x1 + 0.1, floor - 0.3, c, CONCRETE, HARD);
    k.at(p.x1 - 0.03, floor, c, -Math.PI / 2, () => {
      k.box(w - 0.3, 2.25, 0.05, 0, 1.12, 0, 0x7f8486); for (let q = 0; q < 14; q++) k.box(w - 0.3, 0.02, 0.07, 0, 0.12 + q * 0.16, 0, 0x5d6264);
      this.sign(valley ? 'porta-valli' : 'porta', w - 0.6, 0.42, 0, 1.6, 0.05, plate(valley ? `${NAMES.valley} · chiuso` : 'Sottopasso chiuso', valley ? '#1a56a8' : BLUE), 160);
    });
    k.box(l * 0.4, 0.06, 0.1, p.x1 - l * 0.25, p.y - 0.1, p.z0 + 0.08, 0xfff4dd, { glow: 1 });
    if (valley) return;
    // tettuccio e ascensore
    const e = p.x1 + 3.4; k.block(2.1, 3.4, 2.1, e, p.y, c, 0x5b6063, HARD); k.block(2.5, 0.16, 2.5, e, p.y + 3.4, c, 0xd0d2d0);
    for (const s of [0, 1, 2, 3]) k.at(e, p.y, c, (s * Math.PI) / 2, () => k.glass(1.7, 2.8, 0, 1.6, 1.06, 0.5));
    k.at(p.x0 - 0.1, p.y + 0.6, c, -Math.PI / 2, () => { for (const s of [-1, 1]) k.block(0.07, 1.9, 0.07, (s * w) / 2, -0.6, 0, STEEL); k.box(w, 0.4, 0.07, 0, 2.05, 0, 0x101a48); k.block(0.07, 1.4, 0.07, -w / 2, 1.2, 0, STEEL); k.block(0.07, 1.4, 0.07, w / 2, 1.2, 0, STEEL); this.sign(`sotto-${i}`, w - 0.1, 0.36, 0, 2.05, 0.045, plate(i ? '↓  1   Lago   Centro' : '↓  2  3   Valli', BLUE)); });
  }

  // ---------------------------------------------------------------- binari e linea aerea

  private tracks() {
    const k = this.k, sleepers: [THREE.Matrix4[], THREE.Matrix4[]] = [[], []], placed: P2[] = [];
    // fungo, gambo e suola: [scarto, quota sul piano della traversa]
    const profile: [number, number][] = [[-0.07, 0], [-0.07, 0.02], [-0.012, 0.045], [-0.012, 0.115], [-0.036, 0.125], [-0.036, 0.16], [0.036, 0.16], [0.036, 0.125], [0.012, 0.115], [0.012, 0.045], [0.07, 0.02], [0.07, 0]];
    for (const t of TRACKS) {
      const pts: P2[] = [];
      for (let i = 1; i < t.p.length; i++) { const [a, b] = [t.p[i - 1], t.p[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / 8)); for (let q = 0; q < n; q++) pts.push([a[0] + ((b[0] - a[0]) * q) / n, a[1] + ((b[1] - a[1]) * q) / n]); }
      pts.push(t.p[t.p.length - 1]);
      const dir = pts.map((_, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; });
      for (const side of [-0.7535, 0.7535]) k.soft.push(loft(pts.map(([x, z], i) => profile.map(([o, y]): V3 => [x - dir[i][1] * (side + o), bed(x) + RAIL - 0.16 + y, z + dir[i][0] * (side + o)])), (_, q) => (q === 5 ? 0xc3c1bc : q === 4 || q === 6 ? 0x8b7a6c : 0x5a3f31), false));
      let left = 0.3;
      for (let i = 1; i < pts.length; i++) {
        const [a, b] = [pts[i - 1], pts[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (; left < l; left += 0.62) {
          const x = a[0] + ((b[0] - a[0]) * left) / l, z = a[1] + ((b[1] - a[1]) * left) / l;
          // sugli scambi i due binari condividono le traverse
          if (t !== TRACKS[0] && placed.some((q) => Math.abs(q[0] - x) < 0.31 && Math.abs(q[1] - z) < 0.75)) continue;
          placed.push([x, z]);
          sleepers[t.wood ? 0 : 1].push(new THREE.Matrix4().makeRotationY(-Math.atan2(b[1] - a[1], b[0] - a[0])).setPosition(x, bed(x), z));
        }
        left -= l;
      }
    }
    sleepers.forEach((list, i) => {
      const s = new Kit(); s.box(0.25, 0.2, 2.5, 0, -0.085, 0, i ? 0x9c988f : 0x4b382b);
      for (const z of [-0.7535, 0.7535]) { s.box(0.18, 0.025, 0.34, 0, 0.02, z, 0x4f382d); for (const d of [-0.12, 0.12]) s.box(0.06, 0.05, 0.05, 0, 0.045, z + d, 0x39302b); }
      const shape = merge(s.soft), runs = new Map<number, THREE.Matrix4[]>();
      for (const q of list) { const c = Math.floor(q.elements[12] / 80); runs.set(c, [...runs.get(c) ?? [], q]); }
      for (const run of runs.values()) {
      const m = new THREE.InstancedMesh(shape, this.solid, run.length);
      run.forEach((q, j) => m.setMatrixAt(j, q)); m.receiveShadow = true; m.computeBoundingSphere(); this.group.add(m); this.small.push(m);
      }
    });
    // paraurti
    for (const t of TRACKS) {
      const [x, z] = t.p[0], b = t.p[1], heavy = t.n === '1' || t.n === '2' || t.n === '3';
      k.at(x, bed(x) + RAIL, z, -Math.atan2(b[1] - z, b[0] - x), () => {
        for (const s of [-0.78, 0.78]) { k.bar([0.9, 0, s], [0.9, 1.25, s], 0.2, 0x26292b, HARD); k.bar([0.9, 1.2, s], [-1.1, 0.05, s], 0.16, 0x26292b, {}, 0.24); k.bar([-1.2, 0.08, s], [2.2, 0.08, s], 0.14, 0x33302c); }
        k.box(0.24, 0.42, 2.3, 0.95, 1.05, 0, 0x26292b, HARD);
        if (heavy) { for (const s of [-1, 1]) { k.box(0.05, 0.34, 0.95, 1.1, 1.05, s * 0.6, 0xe06a1c); for (const q of [-0.3, 0, 0.3]) k.box(0.02, 0.34, 0.12, 1.135, 1.05, s * 0.6 + q, 0xf2efe6); k.put(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 12).rotateZ(Math.PI / 2).translate(1.35, 1.0, s * 0.87), 0xb9b48f); k.put(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 16).rotateZ(Math.PI / 2).translate(1.62, 1.0, s * 0.87), 0x3a3d3f); } } else k.box(0.3, 0.3, 0.5, 1.2, 1.05, 0, 0xc9a227);
        k.box(0.1, 0.24, 0.24, 0.95, 1.4, 0, 0xc4161c, { glow: 0.8 });
      });
    }
    // cassette e pozzetti fra i binari
    for (const [x, z] of [[286, -368.6], [318, -368.4], [357, -365.9], [381, -347.4], [420, -345.2], [458, -347.4], [556, -340.9]]) k.block(0.5, 0.5, 0.35, x, bed(x), z, 0xc7c9c6, HARD);
    // segnali luminosi all'uscita
    for (const [x, z] of [[438, -347.7], [444, -340.2], [470, -352.2]] as const) k.at(x, bed(x), z, -Math.PI / 2, () => { k.post(0.07, 3.4, 0, 0, 0, STEEL, HARD); k.box(0.5, 1, 0.16, 0, 3.6, 0, 0x101214); k.box(0.13, 0.13, 0.05, 0.1, 3.75, 0.1, 0xd12a1e, { glow: 1 }); for (const [a, b] of [[-0.12, 3.9], [0.12, 3.35], [-0.12, 3.4]]) k.box(0.12, 0.12, 0.04, a, b, 0.09, 0x2a2d2f); });
  }

  private wires() {
    const k = this.k, line: number[] = [];
    // portali a traliccio: x, montante nord, montante sud
    const portals: [number, number, number][] = [[218.5, -362.4, -350.2], [281, -371.6, -344.6], [333, -371.2, -342.6], [394, -370.8, -338.6], [431, -363.6, -332.6], [463, -359.4, -331], [506, -351.6, -330.9], [560, -350.2, -327.4], [585, -349.2, -326.8], [617, -345, -326.4], [659, -337.4, -326], [701, -331.4, -323.6]];
    const lattice = (a: V3, b: V3, w: number, n: number, up: V3) => {
      const p = (t: number, s: number): V3 => [a[0] + (b[0] - a[0]) * t + up[0] * s * w, a[1] + (b[1] - a[1]) * t + up[1] * s * w, a[2] + (b[2] - a[2]) * t + up[2] * s * w];
      for (const s of [-0.5, 0.5]) k.bar(p(0, s), p(1, s), 0.09, ZINC);
      for (let i = 0; i < n; i++) { k.bar(p(i / n, i % 2 ? -0.5 : 0.5), p((i + 1) / n, i % 2 ? 0.5 : -0.5), 0.045, ZINC); }
    };
    for (const [x, n, s] of portals) {
      const y = bed(x), top = y + 7.6;
      for (const z of [n, s]) { k.block(0.7, 0.5, 0.7, x, y - 0.1, z, CONCRETE, HARD); k.block(0.24, 7.7, 0.24, x, y + 0.3, z, ZINC, HARD); }
      lattice([x, top, n], [x, top, s], 0.5, Math.round((s - n) / 0.8), [0, 1, 0]);
      for (const t of TRACKS) { const z = trackZ(t, x); if (x < t.p[0][0] || x > t.p[t.p.length - 1][0] || z < n || z > s) continue; k.block(0.07, 1.1, 0.07, x, top - 1.35, z, ZINC); k.post(0.07, 0.24, x, top - 0.25, z, 0x5b3a2b); k.bar([x, top - 0.9, z], [x, y + 5.6, z + 0.9], 0.04, ZINC); k.bar([x, y + 5.35, z + 0.9], [x, y + 5.3, z - 0.2], 0.03, ZINC); }
    }
    // tiranti inclinati alle testate, come nelle foto
    for (const [x, z] of [[208.4, -360.1], [232.6, -370.6]]) { const y = bed(x); k.block(0.24, 8, 0.24, x, y, z, ZINC, HARD); lattice([x - 3, y + 0.4, z + 0.1], [x, y + 7.6, z + 0.1], 0.42, 9, [0.9, 0.4, 0]); }
    for (const t of TRACKS) {
      const x0 = t.p[0][0] + (t.n === '6' ? 4 : 1), x1 = t.p[t.p.length - 1][0], marks = [x0, ...portals.map((p) => p[0]).filter((x) => x > x0 + 3 && x < x1 - 1), x1];
      const low = (x: number) => (x > 528 && x < 552 ? 16.82 : 99), contact = (x: number) => Math.min(bed(x) + RAIL + 5.08, low(x)), z = (x: number) => trackZ(t, x);
      for (let i = 1; i < marks.length; i++) {
        const [a, b] = [marks[i - 1], marks[i]], n = Math.max(2, Math.round((b - a) / 6)), carry = (q: number) => { const x = a + (b - a) * q; return Math.min(bed(x) + 5.9 + 0.95 * (2 * q - 1) ** 2, low(x) + 0.12); };
        for (let q = 0; q < n; q++) { const u = a + ((b - a) * q) / n, v = a + ((b - a) * (q + 1)) / n; line.push(u, contact(u), z(u), v, contact(v), z(v), u, carry(q / n), z(u), v, carry((q + 1) / n), z(v), u, contact(u), z(u), u, carry(q / n), z(u)); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
    this.group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x2b2a28, transparent: true, opacity: 0.85 })));
  }

  /** Cavalcavia di Via San Vittore e ponticello sul sottovia a est. */
  private bridge() {
    const k = this.k, { north: n, south: s, thick } = BRIDGE;
    const deck = (inset: number, y0: number, y1: number, c: number) => {
      const v = (p: typeof n, x: number, y: number): V3 => [x, p.y + y, p.z], [a, b, d, e] = [[n, n.x0 + inset], [n, n.x1 - inset], [s, s.x1 - inset], [s, s.x0 + inset]] as [typeof n, number][];
      const top = [a, b, d, e].map(([p, x]) => v(p, x, y1)), low = [a, b, d, e].map(([p, x]) => v(p, x, y0)), g = new THREE.BufferGeometry(), f: V3[] = [top[0], top[3], top[1], top[3], top[2], top[1], low[0], low[1], low[3], low[3], low[1], low[2]];
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; f.push(top[i], top[j], low[j], top[i], low[j], low[i]); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(f.flat(), 3)); g.computeVertexNormals(); k.put(g, c, HARD);
    };
    deck(0, -thick, -0.02, CONCRETE); deck(1.2, -0.03, 0.02, 0x6d6b68);
    for (const [a, b] of [[n.x0, s.x0], [n.x1, s.x1]]) {
      const d = a === n.x0 ? 0.2 : -0.2; k.bar([a + d, n.y + 0.02, n.z], [b + d, s.y + 0.02, s.z], 0.34, 0xc9c6be, HARD, 0.5);
      const m = 14; for (let i = 0; i <= m; i++) { const t = i / m, x = a + d + (b - a) * t, y = n.y + (s.y - n.y) * t, z = n.z + (s.z - n.z) * t; k.block(0.06, 1.1, 0.06, x, y + 0.2, z, 0x6e8ea6); }
      for (const h of [0.6, 0.9, 1.3]) k.bar([a + d, n.y + h, n.z], [b + d, s.y + h, s.z], 0.05, 0x6e8ea6);
      this.ph.wall([a + d, n.z], [b + d, s.z], s.y - 0.3, n.y + 1.4, 0.2);
    }
    for (const [z, x0, x1] of [[-350.4, 535.6, 546], [-328.6, 533.4, 544.4]]) k.block(x1 - x0, 6.1, 1.5, (x0 + x1) / 2, 11, z, 0x9b978d, HARD);
    const [a, b] = UNDERPASS, y = bed(a);
    k.block(b - a + 1, 0.85, 7.2, (a + b) / 2, y - 0.9, trackZ(TRACKS[0], (a + b) / 2), CONCRETE, HARD);
    for (const q of [-3.5, 3.5]) this.fence([[a, trackZ(TRACKS[0], a) + q], [b, trackZ(TRACKS[0], b) + q]], y, y);
  }

  private trains() {
    const k = this.k;
    for (const [t, x, cars, l] of [[TRACKS[1], 274, 6, LONG], [TRACKS[2], 283, 4, REGIONAL]] as const) {
      const yaw = -Math.atan2(trackZ(t, x + 20) - trackZ(t, x - 20), 40), pitch = Math.atan2(bed(x + 40) - bed(x - 40), 80), y = bed(x) + RAIL;
      k.within(new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationZ(pitch)).setPosition(x, y + 0.03, trackZ(t, x)), () => { const n = train(k, this.signs, cars, l); this.ph.box(x, y + 2, trackZ(t, x), n / 2, 2, 1.42, yaw); });
    }
  }

  // ---------------------------------------------------------------- mesh

  private finish() {
    const k = this.k, hard = merge(k.hard), add = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; this.group.add(o); return o; };
    const solid = (g: THREE.BufferGeometry) => this.ph.mesh({ positions: Float32Array.from(g.getAttribute('position').array), indices: Uint32Array.from({ length: g.getAttribute('position').count }, (_n, i) => i) });
    solid(hard); add(hard, this.solid); add(merge(k.soft), this.solid);
    if (this.hidden.length) solid(merge(this.hidden));
    add(merge(k.pane), glassMaterial(this.night, false), false); add(merge(k.clear), glassMaterial(this.night, true), false).receiveShadow = false;
    add(merge(this.glassRoof), new THREE.MeshStandardMaterial({ color: 0x86a5ad, transparent: true, opacity: 0.35, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false }), false);
    const light = (map: THREE.Texture) => { const m = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); this.lit.push(m); return m; };
    this.group.add(this.signs.mesh(light(this.signs.texture)));
    add(merge(this.boardQuads), light(this.boards.texture), false);
    const hand = (w: number, l: number, z: number) => new THREE.BoxGeometry(w, l, 0.01).translate(0, l * 0.36, z), black = new THREE.MeshStandardMaterial({ color: 0x141618, roughness: 0.6 });
    this.hands = [hand(0.07, 0.36, 0), hand(0.05, 0.5, 0.012)].map((g) => { const m = new THREE.InstancedMesh(g, black, this.clocks.length); m.frustumCulled = false; this.group.add(m); return m; });
  }

  /** I pezzi piccoli ripetuti (traverse, attacchi) si vedono solo da vicino. */
  cull(p: THREE.Vector3) { for (const m of this.small) m.visible = p.distanceTo(m.boundingSphere!.center) < m.boundingSphere!.radius * 0.75 + 150; }

  update(hour: number, night: number) {
    this.night.value = night;
    this.lit[0].emissiveIntensity = night * 0.75; this.lit[1].emissiveIntensity = 0.35 + night * 0.5;
    const m = Math.floor(hour * 60 + 1e-6);
    if (m === this.minute) return;
    this.minute = m; this.boards.update(hour);
    const q = new THREE.Matrix4();
    [m / 720, (m % 60) / 60].forEach((turn, i) => { this.clocks.forEach((c, j) => this.hands[i].setMatrixAt(j, q.makeRotationZ(-turn * Math.PI * 2).premultiply(c))); this.hands[i].instanceMatrix.needsUpdate = true; });
  }
}
