import * as THREE from 'three';
import { loft, type Kit, type V3 } from './kit';
import { NAMES } from './names';
import { brand, plate, type Signs } from './signs';

export interface Livery { body: number; band: number; skirt: number; roof: number; door: number; nose: number; accent: number; regional: boolean }
export const REGIONAL: Livery = { body: 0xe9ebea, band: 0xe9ebea, skirt: 0x2c3034, roof: 0x9da3a6, door: 0xc4161c, nose: 0xc4161c, accent: 0x157f8c, regional: true };
export const LONG: Livery = { body: 0xc21a20, band: 0x1a1c1f, skirt: 0x25282b, roof: 0x5c6165, door: 0xd9dbda, nose: 0xc21a20, accent: 0xe6e6e2, regional: false };

// mezza sezione dal basso all'asse del tetto: [semilarghezza, quota sul piano del ferro]
const HALF: [number, number][] = [[1.25, 0.32], [1.4, 0.85], [1.42, 1.45], [1.42, 2.62], [1.38, 3.05], [1.12, 3.62], [0.62, 3.86]];
const SECTION = [...HALF, ...[...HALF].reverse().map(([w, y]): [number, number] => [-w, y])];

/** Convoglio articolato: x locale lungo il binario, origine al centro sul piano del ferro. Ritorna la lunghezza. */
export function train(k: Kit, signs: Signs, cars: number, l: Livery): number {
  const CAR = 17.6, GAP = 0.7, NOSE = 3.4, total = cars * CAR + (cars - 1) * GAP + NOSE * 2, x0 = -total / 2 + NOSE;
  const paintSide = (i: number) => { const s = i < 7 ? i : 12 - i; return [l.skirt, l.body, l.band, l.body, l.roof, l.roof, l.roof][Math.max(0, Math.min(6, s))]; };
  const ring = (x: number, w = 1, drop = 0): V3[] => SECTION.map(([z, y]) => [x, y > 1.2 ? y - (y - 1.2) * drop : y + drop * 0.12, z * w]);
  const add = (g: THREE.BufferGeometry) => k.soft.push(g.applyMatrix4(k.m));
  for (let c = 0; c < cars; c++) {
    const a = x0 + c * (CAR + GAP), b = a + CAR, mid = (a + b) / 2;
    add(loft([ring(a), ring(b)], (_, q) => paintSide(q)));
    for (const [x, d] of [[a, -1], [b, 1]]) if (!((c === 0 && d < 0) || (c === cars - 1 && d > 0))) k.box(0.05, 3.2, 2.7, x, 2, 0, 0x202326);
    if (c < cars - 1) k.box(GAP, 2.9, 2.35, b + GAP / 2, 2.1, 0, 0x17191b);
    // carrelli, casse sottocassa e apparecchi sul tetto
    for (const x of [a + 0.2, b - 0.2]) { k.box(2.7, 0.42, 2.2, x, 0.42, 0, 0x1a1b1d); for (const dx of [-0.95, 0.95]) for (const z of [-0.75, 0.75]) k.put(new THREE.CylinderGeometry(0.4, 0.4, 0.13, 16).rotateX(Math.PI / 2).translate(x + dx, 0.4, z), 0x3a3230); }
    k.box(CAR - 6, 0.36, 2.3, mid, 0.42, 0, 0x26292b);
    for (const [dx, w] of [[-4.6, 3.2], [0.2, 4], [5, 2.8]]) { k.box(w, 0.34, 1.7, mid + dx, 3.98, 0, 0x8b9094); k.box(w * 0.8, 0.06, 1.3, mid + dx, 4.17, 0, 0x4c5154); }
    for (const s of [-1, 1]) {
      const z = s * 1.425, doors = [mid - 4.4, mid + 4.4];
      const windows = [[mid - 6.95, 2.6], [mid, 2.8], [mid - 2.35, 1.4], [mid + 2.35, 1.4], [mid + 6.95, 2.6]];
      k.at(0, 0, z, s > 0 ? 0 : Math.PI, () => {
        for (const [x, w] of windows) { k.box(w + 0.1, 1.02, 0.02, s * x, 2.05, 0, 0x101214); k.glass(w, 0.92, s * x, 2.05, 0.016, 0.8); }
        for (const x of doors) {
          k.box(1.5, 2.25, 0.03, s * x, 1.72, 0, l.door); k.box(0.03, 2.25, 0.05, s * x, 1.72, 0, 0x1a1c1e); k.box(1.6, 0.05, 0.1, s * x, 0.58, 0.02, 0xd8c63a);
          for (const dx of [-0.37, 0.37]) k.glass(0.46, 1.1, s * x + dx, 2.05, 0.02, 0.8);
        }
        if (l.regional) k.box(CAR - 0.1, 0.14, 0.012, s * mid, 1.12, 0, l.accent); else k.box(CAR - 0.1, 0.07, 0.012, s * mid, 2.72, 0, l.accent);
      });
      const m = k.m.clone().multiply(new THREE.Matrix4().makeRotationY(s > 0 ? 0 : Math.PI).setPosition(mid, l.regional ? 2.84 : 1.12, s * 1.452));
      if (c % 2 === 0) signs.add(m, `treno-${l.regional}`, 2.5, 0.3, brand(null, l.regional ? '#1d2023' : '#fff'), 130);
      else if (l.regional) signs.add(m, 'treno-vela', 1.1, 0.3, plate(NAMES.regional, '#e9ebea', '#157f8c', 'center', 0.95), 130);
    }
  }
  for (const s of [-1, 1]) k.at(0, 0, 0, s > 0 ? 0 : Math.PI, () => {
    // muso: la sezione scende e si stringe; davanti il parabrezza nero
    const x = total / 2 - NOSE, steps = 9, rings = [...Array(steps + 1).keys()].map((i) => { const t = i / steps; return ring(x + NOSE * Math.sin((t * Math.PI) / 2), 1 - 0.34 * t ** 3, 0.62 * t ** 2.1); });
    k.soft.push(loft(rings, (i, q) => { const t = i / steps, e = q < 7 ? q : 12 - q; return e <= 0 ? l.skirt : t > 0.38 && e >= 3 ? 0x0d1013 : e >= 4 ? l.roof : t < 0.2 ? paintSide(q) : l.nose; }).applyMatrix4(k.m));
    const end = rings[steps], v = end.map((p) => new THREE.Vector2(p[2], p[1])), f = new THREE.ShapeGeometry(new THREE.Shape(v)).rotateY(Math.PI / 2).translate(end[0][0], 0, 0);
    k.put(f, l.nose);
    const X = total / 2;
    k.box(0.5, 0.34, 0.4, X + 0.1, 0.78, 0, 0x1b1c1e);
    for (const z of [-0.72, 0.72]) { k.box(0.08, 0.13, 0.32, X - 0.02, 1.32, z, 0xfff4d8, { glow: 0.7 }); k.box(0.07, 0.07, 0.3, X - 0.02, 1.15, z, 0x8a0f12, { glow: 0.3 }); }
    k.box(1.6, 0.3, 2.2, x + 1.9, 0.42, 0, 0x1f2224);
  });
  // pantografo
  const px = x0 + CAR * 1.5; k.bar([px, 4.1, 0], [px + 1.3, 4.6, 0], 0.07, 0x33373a); k.bar([px + 1.3, 4.6, 0], [px, 5.0, 0], 0.05, 0x33373a); k.box(0.12, 0.06, 1.7, px, 5.0, 0, 0x33373a);
  return total;
}
