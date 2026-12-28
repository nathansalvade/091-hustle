import * as THREE from 'three';
import { inside, type P2 } from './railway';
import { font } from './signs';
import { Site, type Ground, type SiteMaterials } from './site';
import { bayAngle, COLUMNS, distance, FLOOR, HALL, HALL_BAYS, lawn, LUINI, MOUTH, RING, ringAt, roadY, STAIR_FOOT, streetY, TUNNEL_BAYS, WELLS } from './sites';
import { K } from './trees';

const CONCRETE = 0x918c81, PALE = 0xaaa598, DARK = 0x6f6b63, STEEL = 0x8f9699, RUIN = 0x9a8d79, SOIL = 0x3f3a26, WHITE = 0xb9b7b0;
/** Intradosso della soletta: due metri e mezzo sopra il pavimento. */
export const CEILING = 6.12;
const PARAPET = 0.95;
/** Muro di Via Luini in metri dall'angolo est del sottopasso verso ovest. */
const N = LUINI[1], LONG = Math.hypot(N[0] - LUINI[0][0], N[1] - LUINI[0][1]);
const along = (s: number): P2 => [N[0] + ((LUINI[0][0] - N[0]) * s) / LONG, N[1] + ((LUINI[0][1] - N[1]) * s) / LONG];
const top = (x: number) => roadY(x) + PARAPET;
/** La pianta della sala segue l'anello, non la sua corda. */
const arc = (r: number, from: number, to: number, n: number): P2[] => [...Array(n + 1).keys()].map((i) => ringAt(r, from + ((to - from) * i) / n));
const angle = ([x, z]: P2) => Math.atan2(x - RING.x, RING.z - z);
export const ROOM: P2[] = [...HALL.slice(0, 4), ...arc(54.9, angle(HALL[4]), angle(HALL[5]), 10), ...HALL.slice(6)];
/** Panche in blocchi di calcestruzzo, ad archi sul bordo della ghiaia. */
const BENCHES: P2[][] = [[[-356, 235.5], [-351.5, 241], [-351, 248], [-356, 253]], [[-392, 240.5], [-398, 246], [-398.5, 252], [-394, 259]], [[-371.5, 288], [-372.5, 294], [-378, 298.5], [-383, 297]], [[-348.8, 258.8], [-346.8, 253], [-342, 250], [-336.2, 252.4]]];

/** Rotonda di Piazza Castello (Aurelio Galfetti, 1997-2001): anello di bastioni alberati, piazza ribassata e sottopasso con i resti del porto del castello. */
export class Rotonda extends Site {
  constructor(g: Ground, m: SiteMaterials) {
    super(g, m);
    this.ring(); this.square(); this.hall(); this.luini(); this.stairs(); this.ruins();
    this.finish();
  }

  private bay(a: number, f: () => void) { this.at(RING.x, 0, RING.z, -a, f); }

  private ring() {
    const depth = RING.r - RING.r0, mid = -(RING.r + RING.r0) / 2;
    for (let k = 0; k < RING.bays; k++) {
      const a = RING.turn + k * RING.step, [x, z] = ringAt(-mid, a);
      this.bay(a, () => {
        this.block(RING.box, RING.top - 3.2, depth, 0, 3.2, mid, PALE);
        this.block(RING.box - 0.5, 0.06, depth - 0.5, 0, RING.top - 0.03, mid, SOIL, 'plain', false);
      });
      this.plants.push({ x, y: RING.top - 0.7, z, h: 5, r: 3.7 + ((k * 7) % 5) * 0.12, kind: K.Evergreen, soft: true });
      const b = bayAngle(k), rim = lawn(b) + 0.85;
      if (HALL_BAYS.includes(k)) this.bay(b, () => this.block(8, rim - CEILING, 0.5, 0, CEILING, -54.75, PALE));
      else if (TUNNEL_BAYS.includes(k)) this.passage(b, rim);
      else this.bay(b, () => {
        // quattro gradoni piantumati salgono dalla piazza al parapetto sul prato
        this.block(7.5, rim - 3.2, 0.3, 0, 3.2, -RING.r + 0.15, PALE);
        for (let i = 0; i < 4; i++) {
          const y = FLOOR + ((rim - 0.75 - FLOOR) * (i + 1)) / 4, r = RING.r0 + 0.35 + i * 0.72;
          this.block(7.3, y - 3.2, 0.72, 0, 3.2, -r, CONCRETE);
          this.block(6.9, 0.05, 0.48, 0, y - 0.01, -r, SOIL, 'plain', false);
          for (let j = 0; j < 4; j++) { const [px, pz] = ringAt(r, b + ((j - 1.5) * 1.6 + (((k * 5 + i * 3 + j) % 4) - 1.5) * 0.12) / r); this.plants.push({ x: px, y: y - 0.02, z: pz, h: 0.62 + ((i + j + k) % 3) * 0.16, r: 0.62, kind: (i * 3 + j + k) % 7 ? K.Shrub : K.Bloom, soft: true }); }
        }
      });
    }
  }

  /** Passaggio pedonale sotto la strada, chiuso in fondo da un cancello. */
  private passage(a: number, rim: number) {
    const roof = Math.min(6.1, lawn(a) - 0.4), h = roof - 3.2, len = 8.4;
    this.bay(a, () => {
      this.at(-3.8, 0, -54.7, 0, () => this.wall(7.6, 3.2, rim, 0.5, PALE, 'concrete', [{ x: 3.8, y: 3.2, w: 3.4, h: h - 0.05 }]));
      for (const s of [-1, 1]) this.block(0.3, h, len, s * 1.85, 3.2, -54.9 - len / 2, CONCRETE, 'concrete', true, true);
      this.block(4, 0.25, len, 0, roof, -54.9 - len / 2, CONCRETE, 'concrete', true, true);
      this.block(3.4, 0.43, len + 0.4, 0, 3.2, -54.7 - len / 2, DARK, 'paving', true, true);
      this.block(3.6, h, 0.2, 0, 3.2, -62.6, 0x2a2b2c, 'plain', true, true);
      for (let i = -8; i <= 8; i++) this.s.box(0.035, h - 0.5, 0.035, i * 0.2, 3.65 + (h - 0.5) / 2, -62.3, STEEL);
      this.s.box(0.24, 0.04, 0.24, 0, roof - 0.01, -58, 0xffe0aa, { glow: 1.6 });
    });
  }

  private square() {
    this.mass(arc(54.9, 0, Math.PI * 2 * (71 / 72), 71), 3.2, FLOOR + 0.03, 0x5f5a52, 'paving');
    this.mass([...Array(64).keys()].map((i): P2 => [-363.4 + 34.4 * Math.sin(i * 0.0981748), 268.5 - 34.4 * Math.cos(i * 0.0981748)]), 3.3, FLOOR + 0.055, 0x77746d, 'paving');
    for (const b of BENCHES) {
      const c = new THREE.CatmullRomCurve3(b.map(([x, z]) => new THREE.Vector3(x, 0, z))), n = Math.round(c.getLength() / 2.05), p = c.getSpacedPoints(n);
      for (let i = 1; i <= n; i++) this.face([p[i - 1].x, p[i - 1].z], [p[i].x, p[i].z], (w) => {
        this.block(w - 0.14, 0.46, 0.55, w / 2, FLOOR, 0, PALE);
        for (const x of [0.15, w - 0.15]) this.s.bar([x, FLOOR + 0.4, -0.24], [x, FLOOR + 0.92, -0.34], 0.05, STEEL);
        for (const y of [0.68, 0.9]) this.s.bar([0.1, FLOOR + y, -0.3 - (y - 0.68) * 0.2], [w - 0.1, FLOOR + y, -0.3 - (y - 0.68) * 0.2], 0.045, STEEL);
      });
    }
    // torre faro
    this.at(-386, FLOOR, 240, 0.5, () => {
      this.block(1.3, 0.5, 1.3, 0, 0, 0, PALE);
      this.s.post(0.26, 18, 0, 0.4, 0, STEEL, { hard: true }, 0.13, 12);
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4; this.s.at(Math.sin(a) * 0.9, 17.9, Math.cos(a) * 0.9, a, () => { this.s.box(0.5, 0.42, 0.24, 0, 0, 0, 0x54595c); this.s.box(0.42, 0.34, 0.03, 0, -0.02, 0.13, 0xfff0d2, { glow: 0.8 }); }); }
      this.s.put(new THREE.TorusGeometry(0.9, 0.05, 6, 24).rotateX(Math.PI / 2).translate(0, 18, 0), STEEL);
      for (const a of [0, Math.PI / 2]) this.s.bar([-0.9 * Math.cos(a), 18, 0.9 * Math.sin(a)], [0.9 * Math.cos(a), 18, -0.9 * Math.sin(a)], 0.06, STEEL);
    });
    this.lamps.push(new THREE.Vector3(-380, FLOOR + 7, 250));
    // gioco: tappeto azzurro e giallo con la piramide di corde
    this.at(-376.5, FLOOR, 309, 0, () => {
      this.w.post(4, 0.07, 0, 0, 0, 0x3a6da6, { glow: 8 }, 4, 40);
      for (const [x, z, r] of [[-2.2, -2.2, 1.5], [2.4, -1.5, 1.35], [1.6, 2.5, 1.2]]) this.w.post(r, 0.085, x, 0, z, 0xd8b03c, { glow: 8 }, r, 24);
      this.s.post(0.09, 3.9, 0, 0, 0, STEEL, { hard: true });
      const at = (i: number, r: number, y: number): [number, number, number] => [Math.cos((i * Math.PI) / 3) * r, y, Math.sin((i * Math.PI) / 3) * r];
      for (let i = 0; i < 6; i++) { this.s.bar(at(i, 2.4, 0.1), [0, 3.85, 0], 0.03, 0xa62a24); for (const t of [0.25, 0.5, 0.75]) this.s.bar(at(i, 2.4 * (1 - t), 0.1 + 3.75 * t), at(i + 1, 2.4 * (1 - t), 0.1 + 3.75 * t), 0.022, 0xa62a24); }
    });
  }

  private hall() {
    const upper = (x: number, z: number) => Math.max(CEILING + 0.25, this.g.heights.at(x, z) ?? 0);
    this.mass(ROOM, 3.2, FLOOR + 0.03, 0x7f7b73, 'paving', { indoor: true, holes: WELLS });
    for (const w of WELLS) this.mass(w, 3.2, FLOOR + 0.04, 0x7a766c, 'paving');
    this.mass(ROOM, CEILING, CEILING + 0.22, 0x8d887e, 'concrete', { indoor: true, holes: WELLS });
    HALL.forEach((a, i) => { if (i !== 4 && i !== HALL.length - 1) this.run(a, HALL[i + 1], 3.2, CEILING + 0.2, 0.3, CONCRETE, 'concrete', { side: 0.15, ends: 0.15, indoor: true }); });
    for (const w of WELLS) w.forEach((a, i) => {
      const b = w[(i + 1) % w.length], c: P2 = [(w[0][0] + w[2][0]) / 2, (w[0][1] + w[2][1]) / 2], s = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0 ? -1 : 1, n = [-(b[1] - a[1]), b[0] - a[0]], l = Math.hypot(n[0], n[1]);
      const lip = Math.max(...[a, b].map((q) => upper(q[0] + (n[0] / l) * s * 0.5, q[1] + (n[1] / l) * s * 0.5))) + 0.95;
      this.run(a, b, CEILING, lip, 0.24, CONCRETE, 'concrete', { side: s * 0.12, ends: 0.12 });
    });
    for (const [x, z] of COLUMNS) this.at(x, 0, z, 0, () => this.w.post(0.45, CEILING - 3.2, 0, 3.2, 0, CONCRETE, { hard: true, glow: 14 }, 0.45, 28));
    // faretti incassati, sempre accesi
    for (let x = -361; x < -316; x += 3.1) for (let z = 190; z < 238; z += 3.1) {
      const p: P2 = [x + ((Math.round(z) * 7) % 5) * 0.16, z + ((Math.round(x) * 3) % 5 + 5) % 5 * 0.16];
      if (!inside(ROOM, ...p) || distance(ROOM, ...p) < 0.9 || WELLS.some((w) => inside(w, ...p) || distance(w, ...p) < 0.5) || COLUMNS.some((c) => Math.hypot(c[0] - p[0], c[1] - p[1]) < 0.9)) continue;
      this.at(p[0], 0, p[1], 0, () => { this.s.post(0.1, 0.03, 0, CEILING - 0.02, 0, 0xffd08a, { glow: 2.4 }, 0.1, 12); this.s.post(0.135, 0.02, 0, CEILING - 0.012, 0, 0x3a3835, {}, 0.135, 12); });
    }
    for (const [x, z] of [[-322.5, 196], [-333, 201.5], [-344, 203.5], [-351, 213], [-348, 225], [-335.5, 220], [-337, 231], [-354, 203]]) this.under.push(new THREE.Vector3(x, CEILING - 0.35, z));
    // striscia illustrata sugli scavi, lungo la parete ovest
    this.face(HALL[2], HALL[1], (w) => {
      this.s.box(w - 1.2, 1.16, 0.06, w / 2, 5.02, 0.04, 0x1b1c1d);
      this.sign('scavi', w - 1.4, 1.02, w / 2, 5.02, 0.08, exhibition, 68);
      this.s.box(w - 1.2, 0.05, 0.12, w / 2, 5.66, 0.1, 0xffe3b4, { glow: 1.2 });
    });
  }

  /** Muro di Via Luini verso la piazza: parapetto, insegna del festival e bocca del sottopasso. */
  private luini() {
    const lo = (x: number) => streetY(x) - 0.7, part = (a: number, b: number, y0: Parameters<Site['run']>[2], t = 0.36) => this.run(along(a), along(b), y0, top, t, CONCRETE, 'concrete', { side: -0.02 });
    part(-0.1, MOUTH[0], lo); part(MOUTH[0], MOUTH[1], CEILING); part(MOUTH[1], LONG + 0.15, lo);
    this.face(N, LUINI[0], () => {
      for (let i = 0; i < 6; i++) { const x = 13.3 + i * 2.96; this.block(2.9, 2.35, 0.07, x + 1.45, 3.9, 0.2, WHITE, 'plaster', false); }
      this.sign('festival', 13.9, 1.35, 11.15, 6.72, 0.19, banner, 72);
      ([[0.8, 5.5], [1.6, 5.62], [2.45, 5.45]] as const).forEach(([x, y], i) => this.sign(`manifesto${i}`, 0.62, 0.88, x, y, 0.2, poster(i), 120));
    });
    for (let i = 2; i < LUINI.length - 1; i++) this.run(LUINI[i], LUINI[i + 1], lo, top, 0.36, CONCRETE, 'concrete', { ends: 0.1 });
    for (const [a, b] of [[along(0), LUINI[0]], ...[2, 3, 4].map((i) => [LUINI[i], LUINI[i + 1]])] as [P2, P2][]) this.run(a, b, (x) => top(x) + 0.01, (x) => top(x) + 0.06, 0.42, PALE, 'plain', { hard: false });
  }

  /** Scala con parapetto in vetro fra il marciapiede di Via Luini e la piazza. */
  private stairs() {
    const a = N, b = LUINI[2], land = 1.7, head = roadY(-319.4), n = 13, foot = STAIR_FOOT + 0.18, rise = (head - foot) / n, run = 0.56, end = land + (n - 1) * run, slope = -rise / run;
    this.run([a[0] + 0.957 * land, a[1] - 0.29 * land], b, 3.4, top, 0.3, CONCRETE, 'concrete', { side: 0.15 });
    this.run(a, b, 3.4, (x) => roadY(x) - 0.02, 0.3, CONCRETE, 'concrete', { side: 0.14 });
    this.face(a, b, (w) => {
      this.block(land, head - 3.4, 2.9, land / 2, 3.4, -1.45, PALE);
      for (let i = 1; i < n; i++) this.block(run + 0.02, head - i * rise - 3.4, 2.9, land + (i - 0.5) * run, 3.4, -1.45, PALE);
      this.block(w - end + 0.9, foot - 3.4, 3.4, end + (w - end + 0.9) / 2, 3.4, -1.7, PALE);
      // fianco a nord: muretto, vetro e corrimano
      const side = (x0: number, x1: number, y: number, k: number) => {
        const len = x1 - x0, m = new THREE.Matrix4().makeShear(k, 0, 0, 0, 0, 0).setPosition(x0, y, -3), parts = Math.max(1, Math.round(len / 1.5));
        this.w.within(m, () => this.w.block(len, 3, 0.2, len / 2, -2.95, 0, CONCRETE, { hard: true, glow: 1 }));
        this.s.within(m, () => { for (let i = 0; i < parts; i++) this.s.glass(len / parts - 0.04, 0.98, ((i + 0.5) * len) / parts, 0.56, 0, 0, true); this.s.box(len, 0.05, 0.06, len / 2, 1.07, 0, STEEL); });
        for (let i = 0; i < parts; i++) this.hide(len / parts, 1.1, 0.1, x0 + ((i + 0.5) * len) / parts, y + k * ((i + 0.5) * len) / parts, -3);
      };
      side(0, land, head, 0); side(land, end + 0.4, head, slope);
      this.at(0, 0, -3, Math.PI / 2, () => { this.block(3, head - 3.4, 0.2, -1.5, 3.4, 0, CONCRETE); this.s.glass(2.96, 0.98, -1.5, head + 0.56, 0, 0, true); this.s.box(3, 0.05, 0.06, -1.5, head + 1.07, 0, STEEL); this.hide(3, 1.1, 0.1, -1.5, head, 0); });
    });
  }

  /** Resti del porto del castello: muri bassi in pietrame e un tratto con quattro archetti. */
  private ruins() {
    const low = (a: P2, b: P2, h: number, indoor: boolean) => this.run(a, b, 3.3, (x, z) => FLOOR + h + 0.13 * Math.sin(x * 2.1 + z) + 0.1 * Math.sin(z * 3.7), 0.75, RUIN, 'rubble', { indoor });
    low([-361, 201.6], [-344.5, 205.3], 0.75, true); low([-343.3, 202.6], [-345.8, 208.7], 0.85, true); low([-338, 206], [-341.5, 211], 0.8, true); low([-328.6, 209.9], [-318.4, 214.1], 1.05, false);
    this.face([-332.5, 208], [-339.1, 204.7], (w) => this.at(0, 0, 0.35, 0, () => this.wall(w, 3.3, FLOOR + 1.15, 0.7, RUIN, 'rubble', [0, 1, 2, 3].map((i) => ({ x: 0.95 + i * 1.8, y: 3.4, w: 1.15, h: 0.85, arch: true })), true)));
  }
}

type G = CanvasRenderingContext2D;
/** Striscione nero: anello, nomi e freccia. */
function banner(g: G, w: number, h: number) {
  g.fillStyle = '#17181a'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2f1ec'; g.strokeStyle = '#f2f1ec'; g.textBaseline = 'middle'; g.textAlign = 'left';
  const ring = (x: number) => { g.lineWidth = h * 0.09; g.beginPath(); g.ellipse(x, h * 0.45, h * 0.13, h * 0.2, 0, 0, 7); g.stroke(); };
  g.font = font(h * 0.42); ring(h * 0.42); g.fillText('Rotonda del Festival', h * 0.75, h * 0.5, w * 0.36); ring(w * 0.52); g.fillText('Lounge Garden', w * 0.52 + h * 0.32, h * 0.42, w * 0.26);
  g.fillStyle = '#b04c9a'; g.beginPath(); g.arc(w * 0.62, h * 0.8, h * 0.06, 0, 7); g.fill(); g.font = font(h * 0.17, 400); g.fillText('FOOD CORNER', w * 0.64, h * 0.81);
  g.lineWidth = h * 0.07; g.beginPath(); g.moveTo(w * 0.93, h * 0.2); g.lineTo(w * 0.965, h * 0.5); g.lineTo(w * 0.93, h * 0.8); g.stroke();
}
const poster = (i: number) => (g: G, w: number, h: number) => {
  g.fillStyle = ['#d9c21f', '#e0cd3a', '#c9b51c'][i]; g.fillRect(0, 0, w, h); g.fillStyle = '#1b1b1b'; g.font = font(w * 0.2); g.textAlign = 'center';
  g.fillText(['CONCERTO', 'MERCATINO', 'TEATRO'][i], w / 2, h * 0.24, w * 0.86); g.fillRect(w * 0.14, h * 0.36, w * 0.72, h * 0.3); g.font = font(w * 0.12, 400); g.fillText('Piazza Castello', w / 2, h * 0.82, w * 0.86);
};
/** Tavole sugli scavi: piante, planimetrie e didascalie appena accennate. */
function exhibition(g: G, w: number, h: number) {
  g.fillStyle = '#26292a'; g.fillRect(0, 0, w, h);
  const s = h * 0.9, gap = h * 0.06; let x = gap, i = 0, seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  while (x + s * 0.7 < w) {
    const pw = s * [1, 1, 0.92, 0.55, 1.05, 0.7][i % 6], y = gap * 0.8;
    g.save(); g.beginPath(); g.rect(x, y, pw, s); g.clip();
    g.fillStyle = ['#cfc8b6', '#1b2023', '#6fae4c', '#3a3d3e', '#d8d3c4', '#7a7f80'][i % 6]; g.fillRect(x, y, pw, s);
    if (i % 6 === 0) { g.strokeStyle = '#4d3b26'; g.lineWidth = s * 0.05; for (const k of [0.36, 0.2]) { g.beginPath(); g.ellipse(x + pw / 2, y + s * 0.5, s * k * 1.05, s * k * 0.85, 0.2, 0, 7); g.stroke(); } }
    else if (i % 6 === 1) { g.strokeStyle = '#d9d6cc'; g.lineWidth = 1; for (let k = 0; k < 26; k++) g.strokeRect(x + r() * pw * 0.8, y + r() * s * 0.8, r() * pw * 0.28, r() * s * 0.22); }
    else if (i % 6 === 2) { g.fillStyle = '#4fa7c9'; g.beginPath(); g.moveTo(x, y + s * 0.62); g.quadraticCurveTo(x + pw * 0.5, y + s * 0.4, x + pw, y + s * 0.7); g.lineTo(x + pw, y + s); g.lineTo(x, y + s); g.fill(); g.strokeStyle = '#e8e6d8'; g.lineWidth = 2; g.stroke(); }
    else { g.fillStyle = i % 6 === 4 ? '#55524a' : '#c9c7bf'; for (let k = 0; k < 9; k++) g.fillRect(x + pw * 0.1, y + s * (0.14 + k * 0.085), pw * (0.45 + r() * 0.35), Math.max(1, s * 0.03)); }
    g.restore(); x += pw + gap; i++;
  }
}
