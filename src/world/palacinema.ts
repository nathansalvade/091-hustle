import * as THREE from 'three';
import { inside, type P2 } from './railway';
import { paint } from './props';
import { font } from './signs';
import { Site, type Band, type Ground, type SiteMaterials, type Win } from './site';
import { distance, ISLAND, PALA, PIAZZA } from './sites';
import { K } from './trees';

const PLASTER = 0xc9c6bd, STONE = 0x8f8b83, BASE = 0x6a6762, GOLD = 0xa28d58, FRAME = 0x4a4336, WHITE = 0xcfcdc6, STEEL = 0x3d4042, RED = 0x8c4c40;
/** Quota della soglia: dai prospetti le misure partono da qui. */
const Y = 5, EAVES = Y + 12.74, TOP = Y + 20.1, TERRACE = Y + 15.2, LONG = 51.2, DEEP = 35.8;
/** Dal prospetto sud al metro. */
const px = (p: number) => (p - 151) * 0.02922;
const LEFT = [220, 344, 468].map(px), MID = [611, 743, 875, 1027, 1179, 1311, 1443].map(px), RIGHT = [1620, 1720, 1821].map(px), C0 = px(513), C1 = px(1541), AXIS = px(1027);
const wings: Band[] = [[2.6, Y + 1.17, BASE, 'plain'], [Y + 1.17, EAVES, PLASTER, 'plaster']];

/** Palacinema (ex scuole comunali; ampliamento AZPML + DFN Dario Franchini, 2017) con la piazza rossa e il giardino. */
export class Palacinema extends Site {
  constructor(g: Ground, m: SiteMaterials) {
    super(g, m);
    this.face(PALA[0], PALA[1], () => { this.south(); this.centre(); this.crown(); });
    this.sides();
    this.piazza();
    this.finish();
  }

  /** Finestra con cornice in pietra e imbotte dorata; y dal piano di soglia. */
  private win(x: number, y: number, w: number, h: number, o: Partial<Win> = {}): Win { return { x, y: Y + y, w, h, lit: 0.45, frame: FRAME, reveal: GOLD, stone: STONE, split: 2, bars: h > 2 ? [h * 0.68] : [], ...o }; }
  private door(x: number, w = 1.6): Win { return this.win(x, -0.05, w, 4.35, { sill: false, bars: [2.25, 2.4], lit: 0.8 }); }
  private courses(x0: number, x1: number, z: number, list: [number, number, number][]) { for (const [y, h, d] of list) this.block(x1 - x0, h, d, (x0 + x1) / 2, Y + y, z + d / 2, STONE, 'plain', false); }

  private south() {
    this.front(0, C0, 0, wings, [...LEFT.flatMap((x) => [this.win(x, 8.7, 1.2, 2.35), this.win(x, 4.15, 1.2, 2.35)]), this.win(LEFT[0], 1.35, 1, 1.1, { split: 1 }), this.win(LEFT[1], -0.05, 1.15, 2.3, { sill: false, bars: [] }), this.win(LEFT[2], -0.05, 1.15, 2.3, { sill: false, bars: [] })]);
    this.front(C1, LONG, 0, wings, RIGHT.flatMap((x) => [this.win(x, 8.7, 1.2, 2.35), this.win(x, 5.23, 1.6, 1.25), this.door(x)]));
    for (const [a, b] of [[0, C0], [C1, LONG]]) this.courses(a, b, 0, [[7.3, 0.2, 0.08], [8.4, 0.18, 0.12], [12.42, 0.3, 0.28]]);
  }

  private centre() {
    const z = 0.6, side = MID.filter((_, i) => i !== 3), bands: Band[] = [[2.6, Y + 1.17, BASE, 'ashlar'], [Y + 1.17, Y + 7.3, STONE, 'ashlar'], [Y + 7.3, Y + 17.07, PLASTER, 'plaster']];
    const wins = [...MID.map((x) => this.win(x, 13.3, 1.2, 1.95, { stone: undefined })), ...side.flatMap((x) => [this.win(x, 8.7, 1.2, 2.35), this.win(x, 5.23, 1.6, 1.25), this.door(x)]), this.win(AXIS, 7.95, 1.5, 3.1, { sill: false, bars: [2.3] })];
    this.front(C0, AXIS - 1.9, z, bands, wins.filter((w) => w.x < AXIS - 2), 0.75); this.front(AXIS + 1.9, C1, z, bands, wins.filter((w) => w.x > AXIS + 2), 0.75);
    // campata del portale: l'arco sta in un'unica lastra
    this.front(AXIS - 1.9, AXIS + 1.9, z, [bands[2]], wins.filter((w) => Math.abs(w.x - AXIS) < 1), 0.75);
    this.at(AXIS - 1.9, 0, z, 0, () => this.wall(3.8, 2.6, Y + 7.3, 0.75, STONE, 'ashlar', [{ x: 1.9, y: 2.7, w: 2.5, h: Y + 5.14 - 2.7, arch: true }]));
    this.block(2.5, Y - 2.6, 1.3, AXIS, 2.6, 0.2, STONE, 'plain');
    this.s.glass(2.5, 5.2, AXIS, Y + 2.6, 0.12, 0.9); this.hide(2.5, 5.2, 0.1, AXIS, Y, 0);
    for (const x of [-1.2, -0.02, 1.2]) this.s.box(0.09, 3.85, 0.09, AXIS + x, Y + 1.93, 0.18, GOLD); this.s.box(2.5, 0.12, 0.09, AXIS, Y + 3.86, 0.18, GOLD);
    this.block(0.55, 0.85, 0.4, AXIS, Y + 4.95, z + 0.12, STONE, 'plain', false);
    for (const x of [C0 + 0.225, C1 - 0.225]) this.block(0.45, Y + 17.07 - 2.6, 0.6, x, 2.6, 0.3, PLASTER, 'plaster');
    // cantonali a denti alterni sulle due facce dello spigolo
    for (const [x, s] of [[C0, 1], [C1, -1]]) for (let i = 0, y = 7.32; y < 15.4; i++, y += 0.48) { const w = i % 2 ? 0.62 : 0.98; this.block(w + 0.07, 0.44, 0.09, x + s * (w - 0.07) / 2, Y + y, z + 0.035, STONE, 'plain', false); this.block(0.09, 0.44, 0.62, x - s * 0.035, Y + y, 0.32, STONE, 'plain', false); }
    this.courses(C0 - 0.08, C1 + 0.08, z, [[7.3, 0.22, 0.12], [8.4, 0.18, 0.14], [12.74, 0.16, 0.08], [15.5, 0.24, 0.1]]);
    // cornicione su mensole
    this.block(C1 - C0 + 2, 0.33, 2, AXIS, Y + 17.07, 0.62, STONE, 'plain'); this.block(C1 - C0 + 1.5, 0.14, 1.75, AXIS, Y + 16.93, 0.6, STONE, 'plain', false);
    for (let x = C0 + 0.3; x < C1; x += 0.835) this.block(0.24, 0.24, 0.4, x, Y + 16.69, z + 0.2, STONE, 'plain', false);
    this.sign('insegna', 9.4, 0.66, AXIS, Y + 16.16, z + 0.2, (g, w, h) => { g.fillStyle = '#2e2b27'; g.textAlign = 'center'; g.textBaseline = 'middle'; let p = h * 0.92; const t = 'PALACINEMA LOCARNO'; g.font = `800 ${p}px 'Bodoni Moda', serif`; p *= Math.min(1, (w * 0.98) / g.measureText(t).width); g.font = `800 ${p}px 'Bodoni Moda', serif`; g.lineWidth = p * 0.045; g.strokeStyle = g.fillStyle; g.strokeText(t, w / 2, h * 0.54); g.fillText(t, w / 2, h * 0.54); }, 200);
    this.balcony(z);
  }

  /** Balcone in pietra sopra il portale, con timpano spezzato e bandiere. */
  private balcony(z: number) {
    this.at(AXIS, Y + 7.4, z, 0, () => {
      this.block(4.4, 0.24, 1.35, 0, 0, 0.67, STONE, 'plain');
      for (const x of [-1.55, 1.55]) { this.block(0.4, 0.9, 0.95, x, -0.9, 0.47, STONE, 'plain', false); this.block(0.4, 0.5, 0.45, x, -1.4, 0.22, STONE, 'plain', false); }
      for (const [w, d, x, y] of [[4.4, 0.24, 0, 1.0], [4.4, 0.2, 0, 0.24]]) { this.block(w, 0.14, d, x, y, 1.2, STONE, 'plain'); for (const k of [-2.1, 2.1]) this.block(0.2, 0.14, 1.1, k, y, 0.6, STONE, 'plain'); }
      for (const x of [-2.08, 2.08]) this.block(0.26, 0.95, 0.26, x, 0.24, 1.2, STONE, 'plain');
      for (let i = 0; i < 15; i++) this.w.post(0.075, 0.62, -1.8 + i * 0.257, 0.38, 1.2, STONE, {}, 0.05, 8);
      for (const k of [-2.1, 2.1]) for (let i = 0; i < 3; i++) this.w.post(0.075, 0.62, k, 0.38, 0.3 + i * 0.3, STONE, {}, 0.05, 8);
      // edicola della portafinestra
      for (const x of [-1.12, 1.12]) this.block(0.36, 3.55, 0.3, x, 0.24, 0.12, STONE, 'plain', false);
      this.block(3, 0.3, 0.5, 0, 3.8, 0.2, STONE, 'plain', false);
      for (const s of [-1, 1]) this.w.within(new THREE.Matrix4().makeRotationZ(-s * 0.42).setPosition(s * 0.98, 4.42, 0.2), () => this.w.box(1.25, 0.2, 0.5, 0, 0, 0, STONE, { glow: 0 }));
      this.block(0.75, 1.0, 0.3, 0, 4.1, 0.14, WHITE, 'plain', false); this.w.post(0.26, 0.5, 0, 5.1, 0.14, STONE, {}, 0.05, 10);
      // bandiere: cantone, Confederazione, citta'
      ([[-0.85, [0xb3202a, 0x2a4f9c]], [0, [0xc4222b, 0xc4222b]], [0.85, [0x2a5fae, 0xe8e6e0]]] as const).forEach(([x, [a, b]], i) => {
        this.s.bar([x, 1.15, 1.15], [x * 1.25, 3.35, 2.1], 0.045, WHITE);
        for (const [c, k] of [[a, 0], [b, 1]] as const) this.s.box(0.36, 1.45, 0.03, x * 1.22 + (k - 0.5) * 0.36, 2.2, 1.95 + k * 0.05, c);
        if (i === 1) { this.s.box(0.4, 0.13, 0.05, 0, 2.3, 1.99, 0xf2f0ea); this.s.box(0.13, 0.4, 0.05, 0, 2.3, 1.99, 0xf2f0ea); }
      });
    });
  }

  /** Sopraelevazione: corpo scuro arretrato, terrazza a ovest e pelle dorata tutt'attorno. */
  private crown() {
    const g = (w: number, x: number, z: number, yaw: number, lo = EAVES) => this.at(x, 0, z, yaw, () => { this.gold.push(paint(new THREE.PlaneGeometry(w, TOP - lo).translate(0, (TOP + lo) / 2, 0), GOLD).applyMatrix4(this.w.m)); for (const y of [lo + 0.04, TOP - 0.05]) this.s.box(w, 0.1, 0.12, 0, y, -0.05, 0x8d7440); });
    g(C0 + 0.15, C0 / 2 - 0.075, 0.13, 0); g(LONG - C1 + 0.15, (LONG + C1) / 2 + 0.075, 0.13, 0); g(C1 - C0, AXIS, 0.13, 0, Y + 17.1); g(LONG + 0.3, LONG / 2, -DEEP - 0.13, Math.PI); g(DEEP + 0.3, -0.13, -DEEP / 2, -Math.PI / 2); g(DEEP + 0.3, LONG + 0.13, -DEEP / 2, Math.PI / 2);
    for (let x = 0.4; x < LONG; x += 2.52) for (const z of [-0.12, -DEEP + 0.12]) if (z < -1 || x < C0 || x > C1) this.s.box(0.1, TOP - EAVES, 0.12, x, (TOP + EAVES) / 2, z, STEEL);
    for (let z = -2.6; z > -DEEP; z -= 2.52) for (const x of [0.12, LONG - 0.12]) this.s.box(0.12, TOP - EAVES, 0.1, x, (TOP + EAVES) / 2, z, STEEL);
    this.block(10.2, TERRACE - 6, DEEP - 0.8, 5.5, 6, -DEEP / 2, 0x6f6c66, 'paving');
    this.block(LONG - 11, TOP - 0.35 - 6, DEEP - 0.8, 10.6 + (LONG - 11) / 2, 6, -DEEP / 2, 0x4c483e, 'plain');
    this.block(LONG - 11.4, 0.1, DEEP - 1.4, 10.6 + (LONG - 11) / 2, TOP - 0.36, -DEEP / 2, 0x55534e, 'paving');
    for (let i = 0; i < 6; i++) this.s.box(0.06, 2.6, 5.1, 10.55, TERRACE + 1.4, -3.4 - i * 5.8, 0x2c3b42);
    for (let i = 0; i < 12; i++) this.s.box(10.3, 0.35, 0.16, 5.3, TOP - 0.25, -1.4 - i * 3, 0x8d7440);
    for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) this.s.within(new THREE.Matrix4().makeRotationX(0.18).setPosition(16 + i * 6, TOP + 0.2, -6 - j * 7.6), () => this.s.box(5.2, 0.05, 3.2, 0, 0, 0, 0x16202e));
  }

  private sides() {
    const ex = (p: number) => (p - 182) * 0.02137, top = [309, 453, 599, 787, 921, 1052, 1186, 1396, 1567, 1738].map(ex);
    const trim = (w: number) => this.courses(0, w, 0, [[7.0, 0.3, 0.08], [8.32, 0.16, 0.12], [12.42, 0.3, 0.28]]);
    this.face(PALA[1], PALA[2], (w) => {
      this.front(0, w, 0, wings, top.flatMap((x, i) => [this.win(x, 8.59, 1.2, 2.29), i < 3 ? this.win(x, 5.17, 1.55, 1.28) : this.win(x, 4.12, 1.2, 2.27), i === 1 ? this.win(x, -0.5, 1.55, 4.7, { sill: false, bars: [2.4] }) : i < 3 ? this.win(x, 1.26, 1.55, 2.97) : i === 7 ? this.win(x, -0.85, 1.3, 3.16, { sill: false, bars: [2.2] }) : this.win(x, 0.3, 1.2, 2.0)]));
      trim(w); this.courses(9.5, w, 0, [[2.78, 0.16, 0.06]]);
    });
    // nord e ovest: stesso passo, dedotto dalle foto oblique
    for (const [a, b, n] of [[2, 3, 14], [3, 0, 10]]) this.face(PALA[a], PALA[b], (w) => {
      const rows = [...Array(n).keys()].map((i) => ((i + 0.5) * w) / n);
      this.front(0, w, 0, wings, rows.flatMap((x, i) => [this.win(x, 8.65, 1.2, 2.3), this.win(x, 4.12, 1.2, 2.3), ...(b === 0 && i < 3 ? [] : [this.win(x, a === 2 ? 0.1 : 1.65, 1.2, a === 2 ? 2.1 : 1.3, { split: 1, bars: [] })])]));
      trim(w);
    });
  }

  private piazza() {
    const H = (x: number, z: number) => this.g.heights.at(x, z) ?? Y, d: P2 = [0.875, 0.4845], spot = (x: number, out: number): P2 => [PALA[0][0] + d[0] * x - d[1] * out, PALA[0][1] + d[1] * x + d[0] * out], yaw = Math.atan2(-d[1], d[0]);
    this.pave(PIAZZA, 0.03, RED, 'paving');
    ISLAND.forEach((a, i) => { const b = ISLAND[(i + 1) % ISLAND.length]; this.run(a, b, (x, z) => H(x, z) - 0.4, (x, z) => H(x, z) + 0.42, 0.38, STONE, 'rubble', { ends: 0.12 }); });
    // a est la piazza finisce su un muro: di la' il cortile e' un metro piu' basso
    const edge: P2[] = [[-256.7, 158.2], [-256.9, 160.2], [-256.1, 163], [-255.2, 166.4], [-254.3, 169.3]];
    for (let i = 1; i < edge.length; i++) {
      const [a, b] = [edge[i - 1], edge[i]]; this.run(a, b, 3.2, 5.2, 0.32, STONE, 'concrete', { ends: 0.14 });
      this.face(a, b, (w) => { for (const y of [0.45, 0.95]) this.s.box(w, 0.05, 0.05, w / 2, 5.2 + y, 0, STEEL); for (let k = 0; k <= 2; k++) this.s.box(0.05, 0.95, 0.05, (k * w) / 2, 5.67, 0, STEEL); this.hide(w, 1, 0.06, w / 2, 5.2, 0); });
    }
    const slope: P2[] = [[-252.4, 149.4], [-253.8, 152.2], [-255.1, 155.2], edge[0]], crest = (_x: number, z: number) => 4.35 + Math.max(0, Math.min(1, (z - 149.4) / 7)) * 0.85;
    for (let i = 1; i < slope.length; i++) this.run(slope[i - 1], slope[i], 3.2, crest, 0.32, STONE, 'concrete', { ends: 0.1 });
    // giardino: siepi folte sul bordo, prato e alberelli all'interno
    let n = 0;
    for (let x = -317; x < -301; x += 1.35) for (let z = 146; z < 177; z += 1.35) {
      const h = Math.abs(Math.sin(x * 12.9 + z * 78.2) * 43758.5) % 1, p: P2 = [x + h * 0.8, z + ((h * 7) % 1) * 0.8], e = inside(ISLAND, ...p) ? distance(ISLAND, ...p) : 0;
      if (e < 0.7 || (e > 2.6 ? h > 0.16 : h > 0.62)) continue;
      const s = 0.75 + ((h * 13) % 1) * 0.85; this.plants.push({ x: p[0], y: H(...p), z: p[1], h: s * 1.15, r: s, kind: n++ % 9 ? K.Shrub : K.Bloom, soft: true });
    }
    for (const [x, z, h] of [[-306.8, 152.5, 3.9], [-305.6, 161.5, 4.2], [-311.4, 161, 3.6], [-304.4, 170, 3.8]]) this.plants.push({ x, y: H(x, z), z, h, r: h * 0.62, kind: K.Broad });
    for (const [x, z] of [[-290.5, 175.6], [-283.5, 173.7], [-277.8, 171.4]]) this.plants.push({ x, y: H(x, z), z, h: 3.7, r: 1.8, kind: K.Broad });
    // dehors: ombrelloni bianchi di cinque metri, tavolini e sedie gialle
    for (const [x, out] of [[31.5, 7], [37, 7], [42.5, 7], [34.2, 12.4], [39.8, 12.4]]) {
      const [wx, wz] = spot(x, out), y = H(wx, wz) + 0.03;
      this.at(wx, y, wz, yaw, () => {
        this.block(0.8, 0.12, 0.8, 0, 0, 0, 0x55585a, 'plain'); this.s.post(0.045, 3.3, 0, 0, 0, 0xc9c8c3, { hard: true });
        this.s.put(new THREE.CylinderGeometry(0.05, 3.55, 0.75, 4, 1).rotateY(Math.PI / 4).translate(0, 2.98, 0), 0xe4e1d8); this.s.box(5.02, 0.2, 5.02, 0, 2.56, 0, 0xdedbd1);
        for (const [tx, tz] of [[-1.45, -1.4], [1.35, -1.5], [-1.4, 1.45], [1.5, 1.4]]) {
          this.s.post(0.04, 0.72, tx, 0, tz, STEEL, { hard: true }); this.s.post(0.38, 0.03, tx, 0.72, tz, 0xd5d3cc, {}, 0.38, 18); this.s.post(0.24, 0.03, tx, 0, tz, STEEL);
          for (let i = 0; i < 3; i++) { const a = i * 2.094 + tx; this.s.at(tx + Math.sin(a) * 0.78, 0, tz + Math.cos(a) * 0.78, a, () => { this.s.box(0.42, 0.035, 0.4, 0, 0.45, 0, 0xcfa21e); this.s.box(0.42, 0.34, 0.03, 0, 0.74, 0.2, 0xcfa21e); for (const [q, w] of [[-0.18, -0.17], [0.18, -0.17], [-0.18, 0.18], [0.18, 0.18]]) this.s.box(0.025, 0.45, 0.025, q, 0.225, w, STEEL); }); }
        }
      });
    }
    for (const x of [28, 33.5, 39, 44.5]) { const [wx, wz] = spot(x, 15.8), y = H(wx, wz); this.at(wx, y, wz, yaw, () => { this.block(1.5, 0.55, 0.5, 0, 0, 0, 0x4a4c4d, 'plain'); }); for (const k of [-0.4, 0.4]) this.plants.push({ x: wx + d[0] * k, y: y + 0.45, z: wz + d[1] * k, h: 0.7, r: 0.5, kind: K.Shrub, soft: true }); }
    // lampioni sottili e colonnina marrone delle destinazioni
    for (const [x, z] of [[-300, 152.5], [-287, 168.5], [-271, 166.2], [-251, 163]]) { const y = H(x, z); this.at(x, y, z, yaw, () => { this.s.post(0.055, 6.2, 0, 0, 0, STEEL, { hard: true }, 0.04); this.s.box(0.75, 0.07, 0.22, 0, 6.2, 0.25, STEEL); this.s.box(0.6, 0.02, 0.16, 0, 6.16, 0.25, 0xffe6bd, { glow: 0.9 }); }); this.lamps.push(new THREE.Vector3(x, y + 5.9, z)); }
    this.at(-317.6, H(-317.6, 178), 178, -0.35, () => { this.s.box(0.75, 2.3, 0.12, 0, 1.15, 0, 0x4a2f27, { hard: true }); this.sign('colonnina', 0.68, 2.1, 0, 1.2, 0.075, totem, 110); });
  }
}

function totem(g: CanvasRenderingContext2D, w: number, h: number) {
  g.fillStyle = '#4a2f27'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2ece2'; g.textAlign = 'left'; g.textBaseline = 'middle';
  g.font = font(w * 0.13); g.fillText('Locarno', w * 0.1, h * 0.06); g.font = font(w * 0.085, 500);
  ['Piazza Grande', 'Castello Visconteo', 'Città Vecchia', 'Palacinema', 'Lungolago', 'Stazione'].forEach((t, i) => { g.fillText(t, w * 0.1, h * (0.14 + i * 0.052)); g.beginPath(); g.moveTo(w * 0.84, h * (0.128 + i * 0.052)); g.lineTo(w * 0.92, h * (0.14 + i * 0.052)); g.lineTo(w * 0.84, h * (0.152 + i * 0.052)); g.fill(); });
  g.fillRect(w * 0.08, h * 0.52, w * 0.84, h * 0.3); g.fillStyle = '#7f9a6a'; g.fillRect(w * 0.1, h * 0.53, w * 0.8, h * 0.28); g.strokeStyle = '#fff'; g.lineWidth = 2; for (let i = 0; i < 7; i++) { g.beginPath(); g.moveTo(w * 0.1, h * (0.55 + i * 0.04)); g.lineTo(w * 0.9, h * (0.53 + ((i * 5) % 7) * 0.04)); g.stroke(); }
}
