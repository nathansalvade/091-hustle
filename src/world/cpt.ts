import * as THREE from 'three';
import type { P2 } from './railway';
import { Site, type Band, type Ground, type SiteMaterials, type Win } from './site';
import { COURT, CPT, CPT_PLAZA, CPT_WINGS, GYM } from './sites';

const BRICK = 0x9a4632, ZINC = 0x828b91, WHITE = 0xb4b7b7, CONCRETE = 0x98958b, STEEL = 0x2b2f33, RAIL = 0x8f9699, FASCIA = 0xa3a6a5, TILE = 0x6c6f70;
/** Dal mondo al sistema del fronte. */
const local = ([x, z]: P2): P2 => { const dx = x - CPT.x, dz = z - CPT.z; return [dx * CPT.c + dz * CPT.s, -dx * CPT.s + dz * CPT.c]; };
const P = CPT_WINGS.map(local), WING = [0, 1, 2, 3, 4, 6, 7, 9, 10, 11, 12, 13, 14, 15, 16].map((i) => P[i]).reverse(), HALF = 10.8, BACK = -2.75,
  CORE: P2[] = [P[4], [HALF, BACK], [HALF, 0], [-HALF, 0], [-HALF, BACK], P[9], P[7], P[6]];
/** Porte d'ingresso: centro, larghezza del vano (quattro ante) e altezza. */
const DOOR = -0.04, WIDE = 3.78, LEAF = 2.18, ALU = 0xcdd0ce, CHROME = 0xa7adb0, GASKET = 0x1d1f20;
const TOP = 23.2, LEVELS = [7.55, 11.35, 15.15, 19], SOFFIT = 10.1, ZTOP = 19.7;
/** Allarga un poligono percorso con l'esterno a destra. */
function grow(p: P2[], d: number): P2[] {
  return p.map((b, i) => {
    const a = p[(i + p.length - 1) % p.length], c = p[(i + 1) % p.length], n = ([x0, z0]: P2, [x1, z1]: P2): P2 => { const l = Math.hypot(x1 - x0, z1 - z0); return [-(z1 - z0) / l, (x1 - x0) / l]; };
    const u = n(a, b), v = n(b, c), k = d / Math.max(0.35, 1 + u[0] * v[0] + u[1] * v[1]);
    return [b[0] + (u[0] + v[0]) * k, b[1] + (u[1] + v[1]) * k];
  });
}

/** Centro professionale tecnico (SPAI), Via alla Morettina: due ali in mattoni a V, volume in zinco sopra l'ingresso e passerella sul cortile. */
export class Cpt extends Site {
  constructor(g: Ground, m: SiteMaterials) {
    super(g, m);
    this.at(CPT.x, 0, CPT.z, CPT.yaw, () => { this.wings(); this.core(); this.entrance(); this.court(); this.gym(); });
    this.pave(CPT_PLAZA, 0.03, 0x5b5f66, 'cobble');
    this.finish();
  }

  private wings() {
    const brick: Band[] = [[3.2, TOP, BRICK, 'brick']], key = (a: P2) => P.findIndex((q) => q[0] === a[0] && q[1] === a[1]);
    WING.forEach((a, i) => {
      const b = WING[(i + 1) % WING.length], from = key(a), to = key(b);
      this.face(a, b, (w) => {
        if ((from === 11 && to === 10) || (from === 3 && to === 2)) return this.bay(w);
        const inner = [6, 7].includes(from) || [6, 7].includes(to), pier = w < 3.2, wins: Win[] = [];
        if (!inner && !pier) {
          // nastri di finestre fra setti in mattoni; piu' stretti sulle testate
          const n = Math.max(1, Math.round(w / 4.1)), step = w / n, low = from === 14 || from === 13 || to === 13 ? [4.75] : [];
          const joined = from === 0 || to === 0 ? (y: number) => from === 0 || y < 15.5 : () => false;
          for (const y of [...low, ...LEVELS.map((l) => l + 0.95)]) for (let k = 0; k < n; k++) { const x = (k + 0.5) * step; if (!joined(y)) wins.push({ x, y, w: step * 0.66, h: y === 4.75 ? 1.6 : 1.95, lit: 0.35, frame: 0x787d80, split: 3, bars: [0.6] }); }
        }
        this.front(0, w, 0, brick, wins, 0.4);
        for (const o of wins) this.block(o.w + 0.1, 0.09, 0.2, o.x, o.y - 0.09, 0.05, CONCRETE, 'plain', false);
        for (const y of LEVELS.slice(1)) if (!inner && !pier) this.block(w, 0.22, 0.05, w / 2, y - 0.3, 0.02, CONCRETE, 'plain', false);
      });
    });
    this.mass(WING, TOP - 0.3, TOP, 0x6b6963, 'paving');
    this.mass(grow(WING, 1.15), TOP, TOP + 0.34, FASCIA, 'plain', { hard: false }); this.mass(grow(WING, -0.4), TOP + 0.34, TOP + 0.4, 0x7a766e, 'paving', { hard: false });
    for (const [x, z, w, d] of [[8, -16, 3.4, 2], [-6, -24, 2, 7], [-18, -14, 1.2, 4.5], [14, -13, 1.2, 4.5]]) this.block(w, 1.1, d, x, TOP + 0.3, z, 0x8b9092, 'plain', false);
  }

  /** Campata dei balconi in acciaio: solai a sbalzo, croci, lamelle e vela di vetro in cima. */
  private bay(w: number) {
    const s = this.s, out = 1.25;
    this.front(0, w, 0, [[3.2, TOP, WHITE, 'plaster']], LEVELS.map((y) => ({ x: w / 2, y: y + 0.08, w: w - 0.9, h: 2.75, lit: 0.45, frame: 0x55595c, split: 5, bars: [0.9] })), 0.4);
    for (const x of [0.08, w / 2, w - 0.08]) s.box(0.12, TOP - 5.6, 0.12, x, (TOP + 5.6) / 2 - 0.4, out, STEEL);
    [...LEVELS, TOP - 0.55].forEach((y, k) => {
      s.box(w, 0.2, out, w / 2, y - 0.1, out / 2, STEEL, { hard: true });
      if (k === 4) return;
      for (const h of [0.55, 1.02]) s.bar([0, y + h, out], [w, y + h, out], 0.045, STEEL);
      for (const [a, b] of [[0, w / 2], [w / 2, w]]) for (const [p, q] of [[0.04, 1.0], [1.0, 0.04]]) s.bar([a, y + p, out], [b, y + q, out], 0.028, STEEL);
      this.hide(w, 1.05, 0.06, w / 2, y, out);
      if (k < 3) for (let i = 0; i < 9; i++) s.box(w, 0.03, 0.2, w / 2, y + 1.55 + i * 0.22, out + 0.02, STEEL);
    });
    s.within(new THREE.Matrix4().makeRotationX(0.42).setPosition(0, TOP - 1.6, out + 0.35), () => {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) s.glass(w / 3 - 0.06, 1.05, ((j + 0.5) * w) / 3, 0.55 + i * 1.1, 0, 0, true);
      for (const x of [0.03, w / 3, (2 * w) / 3, w - 0.03]) s.box(0.08, 4.5, 0.1, x, 2.2, -0.03, STEEL);
      for (let i = 0; i < 5; i++) s.box(w, 0.06, 0.08, w / 2, i * 1.1, -0.03, STEEL);
    });
    for (const x of [0.1, w - 0.1]) s.bar([x, TOP - 0.3, 0], [x, TOP + 1.5, out + 0.1], 0.08, STEEL);
  }

  /** Volume in zinco a doppia aggraffatura, sospeso sull'ingresso. */
  private core() {
    this.mass(CORE, SOFFIT, ZTOP, ZINC, 'zinc'); this.mass(CORE, ZTOP, ZTOP + 0.05, 0x77736b, 'paving');
    this.face([-HALF, 0], [HALF, 0], (w) => {
      for (let i = 0; i <= 32; i++) this.s.box(0.035, ZTOP - SOFFIT, 0.05, (i * w) / 32, (ZTOP + SOFFIT) / 2, 0.02, 0x6f7980);
      this.s.box(w + 0.1, 0.16, 0.34, w / 2, ZTOP + 0.06, -0.06, 0x7c868e); this.s.box(w, 0.08, 0.1, w / 2, SOFFIT + 0.02, 0.02, 0x4a535b);
    });
    // strisce bianche con finestre fra zinco e mattoni
    for (const [a, b] of [[P[9], [-HALF, BACK]], [[HALF, BACK], P[4]]] as [P2, P2][]) this.face(a, b, (w) => {
      this.front(0, w, 0.06, [[3.3, ZTOP + 0.1, WHITE, 'plaster']], LEVELS.slice(0, 3).map((y) => ({ x: w / 2, y: y + 0.55, w: w * 0.62, h: 2.3, lit: 0.4, frame: 0xc9cccc, bars: [1.15] })), 0.3);
      for (const y of LEVELS) this.s.box(w, 0.03, 0.02, w / 2, y - 0.05, 0.07, 0x7f8587);
    });
    for (const [x, z] of [[-16, 2.6], [16, 2.6]]) this.s.bar([x * 0.93, 20.5, -1.4], [x, 21.6, z - 1.6], 0.06, STEEL);
  }

  private entrance() {
    const z = -2.6, y = CPT.floor, at = (f: number) => -10.38 + f * 20.76;
    this.mass(CORE, 3.2, y, 0x8a867d, 'paving'); this.mass(CORE, y + 0.001, y + 0.01, TILE, 'paving', { hard: false });
    this.front(-HALF, HALF, z, [[y, SOFFIT, BRICK, 'brick']], [
      { x: (at(0.225) + at(0.407)) / 2, y: y + 0.02, w: at(0.407) - at(0.225) - 0.1, h: 2.4, lit: 0, clear: true, frame: STEEL, split: 5, bars: [0.95] },
      { x: DOOR, y, w: WIDE, h: LEAF + 0.02, empty: true },
      { x: (at(0.589) + at(0.78)) / 2, y: y + 0.02, w: at(0.78) - at(0.589) - 0.1, h: 2.4, lit: 0, clear: true, frame: STEEL, split: 5, bars: [0.95] },
    ], 0.35);
    this.doors(y, z); this.lobby(y, z);
    for (const f of [0.16, 0.386, 0.612, 0.84]) this.w.post(0.3, SOFFIT - y, at(f), y, -0.45, 0xb0b3b2, { hard: true, glow: 4 }, 0.3, 24);
    // controsoffitto in lana di legno a pannelli, con faretti tondi incassati
    this.block(2 * HALF - 0.1, 0.03, 2.55, 0, SOFFIT - 0.035, -1.32, 0x6b6357, 'paving', false);
    for (let x = -10.2; x < HALF; x += 1.2) this.s.box(0.014, 0.004, 2.55, x, SOFFIT - 0.037, -1.32, 0x2f2b26);
    for (const d of [-0.65, -1.27, -1.89]) this.s.box(2 * HALF - 0.1, 0.004, 0.014, 0, SOFFIT - 0.037, d, 0x2f2b26);
    for (const x of [-7.5, -3.9, DOOR, 3.9, 7.5]) for (const d of [-0.96, -1.58]) this.spot(x, SOFFIT - 0.037, d);
    // sedute bianche e fioriere sotto il portico
    for (const s of [-1, 1]) { this.block(6, 0.42, 0.5, s * 6.3, y, -1.75, WHITE, 'plain'); this.wires([s * 2.2, 0], [s * 10.3, 0], y); }
    this.lamps.push(...[-5, 5].map((x) => new THREE.Vector3(CPT.x + x * CPT.c + 0.5 * CPT.s, SOFFIT - 0.4, CPT.z + x * CPT.s - 0.5 * CPT.c)));
  }

  private spot(x: number, y: number, z: number) { this.s.post(0.15, 0.012, x, y - 0.012, z, 0xc9c9c5, {}, 0.15, 20); this.s.post(0.115, 0.012, x, y - 0.016, z, 0xffe6bf, { glow: 1.1 }, 0.115, 20); }

  /** Ingresso: porta doppia fra due porte laterali in alluminio chiaro, zoccolo cieco e due vetri per anta; sopra, la fascia con la scritta. */
  private doors(y: number, z: number) {
    const s = this.s, f = z - 0.1, w = WIDE / 4, x0 = DOOR - WIDE / 2;
    this.hide(WIDE, LEAF, 0.08, DOOR, y, f - 0.03);
    for (let i = 0; i < 4; i++) {
      const side = i === 0 || i === 3, a = x0 + i * w + (i === 2 ? 0.004 : 0.03), b = x0 + (i + 1) * w - (i === 1 ? 0.004 : 0.03), c = (a + b) / 2, l = b - a, m = 0.105;
      for (const x of [a + m / 2, b - m / 2]) s.box(m, LEAF - 0.05, 0.06, x, y + LEAF / 2, f, ALU);
      for (const [h, t] of [[0.04, 0.08], [0.36, 0.08], [1.33, 0.09], [LEAF - 0.13, 0.15]]) s.box(l - 2 * m, t, 0.06, c, y + h + t / 2, f, ALU);
      s.box(l - 2 * m, 0.26, 0.03, c, y + 0.24, f, 0xb9bcba);
      for (const [h, t] of [[0.44, 0.89], [1.42, LEAF - 1.55]]) {
        s.glass(l - 2 * m, t, c, y + h + t / 2, f, 0, true);
        for (const x of [a + m, b - m]) s.box(0.012, t, 0.064, x, y + h + t / 2, f, GASKET); for (const v of [h, h + t]) s.box(l - 2 * m, 0.012, 0.064, c, y + v, f, GASKET);
      }
      // cerniere verso il montante, chiudiporta in alto
      const hinge = i % 2 ? (side ? b : a) : (side ? a : b);
      for (const h of [0.2, 1.05, 1.92]) s.post(0.022, 0.11, hinge, y + h, f + 0.045, CHROME, {}, 0.022, 10);
      if (!side) {
        s.box(0.27, 0.07, 0.06, i === 1 ? a + 0.2 : b - 0.2, y + LEAF - 0.07, f + 0.06, 0xa9acab); s.box(0.4, 0.018, 0.02, i === 1 ? a + 0.3 : b - 0.3, y + LEAF - 0.015, f + 0.07, CHROME);
        // maniglione ad arco: i due insieme formano quasi un cerchio
        const inner = i === 1 ? b - 0.05 : a + 0.05, d = i === 1 ? -1 : 1, R = 0.16;
        s.put(new THREE.TorusGeometry(R, 0.015, 10, 28, Math.PI).rotateZ(d > 0 ? -Math.PI / 2 : Math.PI / 2).translate(inner + d * 0.06, y + 1.1, f + 0.1), CHROME);
        for (const k of [-1, 1]) { s.bar([inner + d * 0.06, y + 1.1 + k * R, f + 0.1], [inner, y + 1.1 + k * R, f + 0.1], 0.028, CHROME); s.bar([inner, y + 1.1 + k * R, f + 0.03], [inner, y + 1.1 + k * R, f + 0.112], 0.028, CHROME); }
      } else {
        const x = i === 0 ? b - 0.05 : a + 0.05, d = i === 0 ? -1 : 1;
        s.box(0.035, 0.17, 0.012, x, y + 1.05, f + 0.036, CHROME); s.bar([x, y + 1.1, f + 0.03], [x, y + 1.1, f + 0.09], 0.02, CHROME); s.bar([x, y + 1.1, f + 0.085], [x + d * 0.13, y + 1.1, f + 0.085], 0.02, CHROME);
      }
    }
    s.box(0.03, 0.09, 0.016, DOOR, y + 1.1, f + 0.036, 0x54585a);
    for (let i = 0; i <= 4; i++) if (i !== 2) s.box(i % 4 ? 0.055 : 0.07, LEAF, 0.09, x0 + i * w, y + LEAF / 2, f - 0.01, 0xafb2b0);
    s.box(WIDE, 0.03, 0.09, DOOR, y + LEAF, f, GASKET); s.box(WIDE, 0.02, 0.14, DOOR, y + 0.012, f, 0x7d8081);
    for (const k of [-1, 1]) s.box(0.16, LEAF, 0.16, DOOR + k * (WIDE / 2 + 0.035), y + LEAF / 2, z - 0.04, ALU);
    // fascia
    const h = SOFFIT - 0.04 - y - LEAF, band = 5;
    s.box(band, h, 0.12, DOOR, y + LEAF + h / 2, z + 0.06, ALU);
    this.sign('centro', band, h, DOOR, y + LEAF + h / 2, z + 0.126, (g, W, H) => {
      g.fillStyle = '#d3d5d2'; g.fillRect(0, 0, W, H); g.fillStyle = '#b3262b'; g.fillRect(0, 0, W / 2, H * 0.1); g.fillStyle = '#1f3672'; g.fillRect(W / 2, 0, W / 2, H * 0.1);
      g.fillStyle = '#9a9d9b'; g.fillRect(0, H * 0.8, W, 1.5); g.fillStyle = '#17181a'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `800 ${H * 0.56}px Jost, sans-serif`; g.fillText('Centro professionale Locarno', W / 2, H * 0.46, W * 0.62);
    }, 300);
    // avvisi incollati sui vetri
    const note = (key: string, W: number, H: number, x: number, yy: number, lines: string[], bg: string, ink: string, arrow = false) => this.sign(key, W, H, x, y + yy, f + 0.012, (g, p, q) => {
      g.fillStyle = bg; g.fillRect(0, 0, p, q); g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (arrow) { g.beginPath(); ([[0.5, 0.08], [0.64, 0.36], [0.55, 0.36], [0.55, 0.62], [0.45, 0.62], [0.45, 0.36], [0.36, 0.36]] as const).forEach(([u, v], i) => (i ? g.lineTo(u * p, v * q) : g.moveTo(u * p, v * q))); g.fill(); }
      const n = lines.length, size = arrow ? q * 0.24 : (q * 0.62) / n; g.font = `600 ${size}px Jost, sans-serif`; lines.forEach((t, i) => g.fillText(t, p / 2, arrow ? q * 0.82 : q * ((i + 0.5) / n), p * 0.92));
    }, 500);
    note('entrata', 0.42, 0.3, DOOR + w * 0.5, 1.07, ['ENTRATA'], '#dedfdb', '#17181a', true); note('tirare', 0.17, 0.045, DOOR + 0.2, 1.305, ['Tirare'], '#17181a', '#eceae4');
    note('video', 0.27, 0.17, DOOR - w * 1.32, 1.93, ['ENTRATA', 'VIDEOSORVEGLIATA'], '#d8d8d0', '#3a3c3c');
  }

  /** Atrio dietro i vetri: si vede, non ci si entra. */
  private lobby(y: number, z: number) {
    const s = this.s, x0 = -6, x1 = 6, back = -8.6, top = SOFFIT - 0.12, deep = z - 0.35 - back, mid = back + deep / 2;
    this.block(x1 - x0, 0.02, deep, 0, y + 0.005, mid, 0x4d5052, 'plain', false, true);
    for (let x = x0 + 0.6; x < x1; x += 0.6) s.box(0.008, 0.002, deep, x, y + 0.026, mid, 0x303335); for (let d = back + 0.6; d < z - 0.4; d += 0.6) s.box(x1 - x0, 0.002, 0.008, 0, y + 0.026, d, 0x303335);
    this.block(x1 - x0, 0.1, deep, 0, top, mid, 0xc9c7c0, 'plaster', false, true);
    this.block(x1 - x0, top - y, 0.12, 0, y, back, 0xcfcabc, 'plaster', true, true); for (const x of [x0, x1]) this.block(0.12, top - y, deep, x, y, mid, 0xcfcabc, 'plaster', true, true);
    for (const x of [-3.2, 3.2]) this.w.post(0.26, top - y, x, y, -5.2, 0xc4c5c1, { hard: true, glow: 14 }, 0.26, 24);
    // bacheche, tavolo con i rami secchi, schermo e faretti
    for (const x of [-4.6, -3.1, -1.6, 1.9, 3.4, 4.9]) { s.box(1.3, 0.95, 0.05, x, y + 1.5, back + 0.09, 0x8d9293); s.box(1.2, 0.85, 0.02, x, y + 1.5, back + 0.12, 0xb7b9b2); for (let i = 0; i < 6; i++) s.box(0.2, 0.27, 0.01, x - 0.42 + (i % 3) * 0.42, y + 1.72 - Math.floor(i / 3) * 0.42, back + 0.135, [0xe6e4dc, 0xd7c48a, 0xa9bccb][(i * 5 + Math.round(x)) % 3 & 3] ?? 0xe6e4dc); }
    s.box(1.3, 0.04, 0.6, 0.65, y + 0.75, -5, 0x3b3d3e); for (const x of [0.06, 1.24]) for (const d of [-0.25, 0.25]) s.box(0.03, 0.75, 0.03, x, y + 0.375, -5 + d, 0x222425);
    s.post(0.11, 0.3, 0.65, y + 0.77, -5, 0x5b4636, {}, 0.14, 14);
    for (let i = 0; i < 15; i++) { const a = i * 2.4, r = 0.3 + (i % 4) * 0.11, h = 1.45 + ((i * 5) % 7) * 0.08; s.bar([0.65, y + 1.05, -5], [0.65 + Math.cos(a) * r, y + h, -5 + Math.sin(a) * r], 0.012, 0x4a3a2b); s.box(0.06, 0.05, 0.02, 0.65 + Math.cos(a) * r, y + h, -5 + Math.sin(a) * r, 0x6d6a3a); }
    s.box(0.85, 0.55, 0.05, 2.3, y + 1.45, -4.6, 0x101214); s.box(0.05, 1.2, 0.05, 2.3, y + 0.6, -4.62, 0x222425); s.box(0.6, 0.03, 0.4, 2.3, y + 0.03, -4.62, 0x222425);
    for (const x of [-4, -1.4, 1.4, 4]) for (const d of [-4.2, -6.8]) this.spot(x, top, d);
    this.under.push(new THREE.Vector3(CPT.x + 5.8 * CPT.s, SOFFIT - 0.6, CPT.z - 5.8 * CPT.c));
  }

  /** Parapetto del portico: corrimano scuro in tubo e tondini verticali fitti. */
  private wires(a: P2, b: P2, y: number) {
    this.face(a[0] < b[0] ? a : b, a[0] < b[0] ? b : a, (w) => {
      const s = this.s, n = Math.round(w / 1.6);
      s.bar([0, y + 1, 0], [w, y + 1, 0], 0.05, STEEL); s.bar([0, y + 0.1, 0], [w, y + 0.1, 0], 0.025, STEEL);
      for (let i = 0; i <= n; i++) s.post(0.028, 1.03, (i * w) / n, y, 0, STEEL);
      for (let x = 0.12; x < w; x += 0.12) s.box(0.009, 0.9, 0.009, x, y + 0.55, 0, STEEL);
      this.hide(w, 1, 0.05, w / 2, y, 0);
    });
  }

  private court() {
    const C = COURT.map(local), y = CPT.plaza;
    this.mass(C.slice(0, 6), 3.6, CPT.court + 0.03, 0x77746c, 'paving');
    for (let i = 0; i < 5; i++) {
      const [a, b] = [C[i], C[i + 1]], gap = i === 2;
      for (const [p, q] of (gap ? [[a, [-1.9, 7.4]], [[1.9, 7.4], b]] : [[a, b]]) as [P2, P2][]) {
        this.run(p, q, 3.4, y + 0.72, 0.28, CONCRETE, 'concrete', { side: 0.14, ends: 0.1 });
        if (i > 0 && i < 4) this.face(p, q, (w) => { const n = Math.max(1, Math.round(w / 2)); for (let k = 0; k <= n; k++) this.s.box(0.04, 0.42, 0.04, (k * w) / n, y + 0.92, 0.14, RAIL); this.s.box(w, 0.055, 0.055, w / 2, y + 1.13, 0.14, RAIL); });
      }
    }
    // passerella
    this.block(4.2, 0.42, 8.1, 0, y - 0.4, 3.7, CONCRETE, 'concrete'); this.block(4.1, 0.02, 8.05, 0, y + 0.02, 3.7, 0x6d7074, 'paving', false);
    this.block(1.5, 0.02, 6.6, 0, y + 0.035, 3.4, 0x24272b, 'plain', false);
    for (const s of [-1, 1]) { this.block(0.24, 1.35, 7.5, s * 2, y - 0.4, 3.75, CONCRETE); this.s.box(0.055, 0.055, 7.5, s * 2, y + 1.17, 3.75, RAIL); for (let i = 0; i < 5; i++) this.s.box(0.04, 0.24, 0.04, s * 2, y + 1.05, 0.2 + i * 1.75, RAIL); }
    // tavoli tondi bianchi nel cortile
    for (const [x, z] of [[-5, 2], [-9, 3.4], [-6.6, 5.2], [-11.2, 1], [5, 2.2], [8.6, 3.6], [6.2, 5.3], [11.4, 1.2]]) this.at(x, CPT.court, z, x, () => {
      this.w.post(0.08, 0.72, 0, 0, 0, WHITE, { hard: true }); this.w.post(0.62, 0.05, 0, 0.72, 0, 0xc4c5c2, { hard: true }, 0.62, 24);
      for (let i = 0; i < 4; i++) { const a = i * 1.571; this.w.post(0.2, 0.44, Math.sin(a) * 1.05, 0, Math.cos(a) * 1.05, 0xc4c5c2, {}, 0.2, 14); }
    });
  }

  /** Palestra dietro l'ala ovest: prospetti dedotti dalle foto aeree. */
  private gym() {
    const G = GYM.map(local).reverse(), t = 15;
    G.forEach((a, i) => this.face(a, G[(i + 1) % G.length], (w) => {
      const n = Math.max(1, Math.round(w / 3.2)), step = w / n;
      this.front(0, w, 0, [[3, 7.9, CONCRETE, 'concrete'], [7.9, t, WHITE, 'zinc']], w > 9 ? [...Array(n).keys()].map((k) => ({ x: (k + 0.5) * step, y: 11.9, w: step - 0.25, h: 1.9, lit: 0.3, frame: 0x6d7275, split: 2 })) : [], 0.35);
    }));
    this.mass(G, t - 0.25, t, 0x9a9a94, 'paving'); this.mass(grow(G, 0.25), t, t + 0.3, FASCIA, 'plain', { hard: false }); this.mass(grow(G, -0.35), t + 0.3, t + 0.34, 0x8f928e, 'paving', { hard: false });
    for (let i = 0; i < 5; i++) this.block(1.2, 0.35, 1.2, 36 - i * 0.6, t + 0.3, -22 - i * 5, 0xbfc4c4, 'plain', false);
  }
}
