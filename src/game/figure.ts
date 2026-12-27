import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { random } from '../world/detail';
import { bell, coat, coated, mix, picture, relief, smooth, tube, type Ring } from './shape';

/** Articolazioni in posa di riposo, in metri dai piedi; il personaggio guarda verso -z. */
const J = { hips: [0, 0.96, 0], spine: [0, 1.09, 0.005], chest: [0, 1.25, 0.01], neck: [0, 1.485, 0.018], head: [0, 1.565, 0.008],
  arm: [0.188, 1.425, 0.014], fore: [0.222, 1.142, 0.02], hand: [0.236, 0.892, 0.008], thigh: [0.092, 0.925, 0], shin: [0.1, 0.505, 0.004], foot: [0.104, 0.085, 0.014] } as const;
type Name = 'hips' | 'spine' | 'chest' | 'neck' | 'head' | `${'arm' | 'fore' | 'hand' | 'thigh' | 'shin' | 'foot'}${0 | 1}`;
const NAMES: Name[] = ['hips', 'spine', 'chest', 'neck', 'head', 'arm0', 'fore0', 'hand0', 'thigh0', 'shin0', 'foot0', 'arm1', 'fore1', 'hand1', 'thigh1', 'shin1', 'foot1'];
const PARENT: Partial<Record<Name, Name>> = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', arm0: 'chest', fore0: 'arm0', hand0: 'fore0', thigh0: 'hips', shin0: 'thigh0', foot0: 'shin0', arm1: 'chest', fore1: 'arm1', hand1: 'fore1', thigh1: 'hips', shin1: 'thigh1', foot1: 'shin1' };
const at = (n: Name) => { const side = n.endsWith('0') ? -1 : 1, p = J[n.replace(/[01]$/, '') as keyof typeof J]; return new THREE.Vector3(p[0] * side, p[1], p[2]); };
const range = (n: number) => [...Array(n).keys()];

/** Lega i vertici alle ossa lungo una catena: vicino a ogni giuntura il peso passa dolcemente da un osso al successivo. */
function rig(g: THREE.BufferGeometry, chain: [Name, number, number][]) {
  const p = g.getAttribute('position'), n = p.count, bone = new Uint16Array(n * 4), weight = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const y = p.getY(i); let k = 0; while (k < chain.length - 1 && y < chain[k + 1][1] - chain[k + 1][2]) k++;
    const next = chain[k + 1], t = next ? 1 - smooth(next[1] - next[2], next[1] + next[2], y) : 0;
    bone.set([NAMES.indexOf(chain[k][0]), NAMES.indexOf((next ?? chain[k])[0]), 0, 0], i * 4); weight.set([1 - t, t, 0, 0], i * 4);
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(bone, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4));
  return g;
}

// ---- stoffe ----
const noise = (() => { const r = random(5), n = 64, a = Float32Array.from({ length: n * n }, () => r()); return (u: number, v: number, f: number) => { const x = u * f, y = v * f, i = Math.floor(x), j = Math.floor(y), s = x - i, t = y - j, q = (c: number, d: number) => a[((((d % f) + f) % f) % n) * n + (((c % f) + f) % f) % n], e = s * s * (3 - 2 * s), w = t * t * (3 - 2 * t); return mix(mix(q(i, j), q(i + 1, j), e), mix(q(i, j + 1), q(i + 1, j + 1), e), w); }; })();
const cloud = (u: number, v: number) => noise(u, v, 4) * 0.5 + noise(u, v, 11) * 0.3 + noise(u, v, 29) * 0.2;
const line = (x: number, c: number, w: number) => 1 - smooth(w * 0.5, w, Math.abs(x - c));

function fabrics() {
  // saia del denim: diagonali fitte di filo chiaro e scuro
  const twill = relief(128, (u, v) => 0.5 + 0.5 * Math.sin((u + v) * Math.PI * 2 * 16) + 0.5 * noise(u, v, 60), 0.9);
  // pelle: grana a cellette e pieghe larghe
  const cells = (() => { const r = random(9), p = range(260).map(() => [r(), r()]); return (u: number, v: number) => { let a = 9, b = 9; for (const [x, y] of p) { const dx = Math.abs(u - x), dy = Math.abs(v - y), d = Math.min(dx, 1 - dx) ** 2 + Math.min(dy, 1 - dy) ** 2; if (d < a) { b = a; a = d; } else if (d < b) b = d; } return Math.min(1, (Math.sqrt(b) - Math.sqrt(a)) * 34); }; })();
  const grain = relief(128, (u, v) => cells(u, v) * 0.7 + noise(u, v, 7) * 1.6, 1.1);
  const rib = relief(64, (u) => Math.abs(Math.sin(u * Math.PI * 8)), 2.6), knit = relief(64, (u, v) => Math.abs(Math.sin(u * Math.PI * 8)) * (0.6 + 0.4 * Math.sin((v * 8 + Math.abs(((u * 8) % 1) - 0.5)) * Math.PI * 2)), 1.8);
  // gamba dei jeans srotolata: u = giro della gamba (0 davanti), v = dall'orlo alla vita
  const jeans = picture(256, 512, (u, v) => {
    const front = Math.cos(u * Math.PI * 2) * 0.5 + 0.5, y = v; let k = 0.62 + cloud(u, v * 2) * 0.3 + (noise(u, v, 60) - 0.5) * 0.14;
    k += front * bell(y - 0.72, 0.13) * 0.5 + front * bell(y - 0.46, 0.05) * 0.42 + (1 - front) * bell(y - 0.8, 0.09) * 0.25; // scoloriture su coscia, ginocchio e retro
    k += front * smooth(0.8, 0.95, y) * Math.max(0, Math.sin((y + Math.abs(u - 0.5) * 0.25) * 150)) * 0.1 - smooth(0.05, 0, y) * 0.15;
    const seam = Math.max(line(u, 0.25, 0.012), line(u, 0.75, 0.012)), thread = Math.max(line(u, 0.236, 0.006), line(u, 0.264, 0.006)) * (Math.sin(y * 420) > -0.3 ? 1 : 0), hem = line(y, 0.035, 0.004) * (Math.sin(u * 260) > -0.3 ? 1 : 0);
    k *= 1 - seam * 0.35; const t = Math.max(thread, hem) * 0.7;
    return [mix(64 * k, 170, t), mix(76 * k, 118, t), mix(98 * k, 62, t)];
  });
  const hide = (panel: (u: number, v: number) => number, rgb: readonly number[]) => picture(256, 256, (u, v) => { const k = (0.78 + cloud(u, v) * 0.45) * (1 - panel(u, v) * 0.6); return rgb.map((c) => c * k); });
  const brown = [104, 58, 34] as const;
  // busto: cerniera davanti (u = 0), carre' sulle spalle, cuciture sui fianchi, tasche
  const torso = hide((u, v) => { const w = Math.min(u, 1 - u); return Math.max(line(w, 0.0, 0.016), line(w, 0.25, 0.007), line(v, 0.76, 0.007) * smooth(0.1, 0.13, w), line(w, 0.5, 0.004) * +(v < 0.76), line(w - (v - 0.3) * 0.12, 0.125, 0.007) * +(v > 0.2 && v < 0.42)); }, brown);
  const sleeve = hide((u, v) => Math.max(line(u, 0.5, 0.01), line(v, 0.93, 0.007), line(v, 0.42, 0.005) * +(u > 0.3 && u < 0.7)), brown);
  const set = (t: THREE.Texture, x: number, y: number) => { const c = t.clone(); c.repeat.set(x, y); c.needsUpdate = true; return c; }, n = (k: number) => new THREE.Vector2(k, k);
  return {
    jeans: new THREE.MeshStandardMaterial({ map: jeans, normalMap: set(twill, 9, 18), normalScale: n(0.55), roughness: 0.92 }),
    torso: new THREE.MeshPhysicalMaterial({ map: torso, normalMap: set(grain, 9, 5), normalScale: n(0.45), roughness: 0.44, clearcoat: 0.25, clearcoatRoughness: 0.45 }),
    sleeve: new THREE.MeshPhysicalMaterial({ map: sleeve, normalMap: set(grain, 4, 5), normalScale: n(0.45), roughness: 0.44, clearcoat: 0.25, clearcoatRoughness: 0.45 }),
    rib: new THREE.MeshStandardMaterial({ color: 0x2a211d, normalMap: set(rib, 8, 1), normalScale: n(1.2), roughness: 0.95 }),
    fleece: new THREE.MeshPhysicalMaterial({ map: picture(128, 128, (u, v) => { const k = 128 + (noise(u, v, 60) - 0.5) * 60 + (noise(u * 1, v, 23) - 0.5) * 34; return [k, k * 1.005, k * 1.02]; }), normalMap: set(knit, 7, 5), normalScale: n(0.6), roughness: 1, sheen: 0.5, sheenRoughness: 0.7, sheenColor: 0x9a9ea6 }),
  };
}

// ---- testa ----
const SKIN = new THREE.Color(0xc68d6c), LIP = new THREE.Color(0xa8584c), HAIR = new THREE.Color(0x2c1b11), HEAD = new THREE.Vector3(0, 1.66, -0.012);
/** Attaccatura dei capelli: positivo dove crescono. d = direzione dal centro della testa. */
const hairline = (d: THREE.Vector3) => { const f = -d.z, s = Math.abs(d.x); return d.y - (f > 0 ? mix(-0.02, 0.56, smooth(0.0, 0.7, f)) - s * 0.05 : mix(-0.02, -0.55, smooth(0, 0.75, -f))) + (f > 0.05 && s > 0.75 ? 0.05 : 0); };
function headPoint(d: THREE.Vector3, out = new THREE.Vector3()) {
  const e = 0.92, q = (v: number) => Math.sign(v) * Math.abs(v) ** e; out.set(q(d.x) * 0.0765, q(d.y) * 0.119, q(d.z) * 0.098);
  const f = smooth(0.1, 0.6, -d.z), s = Math.abs(out.x), low = smooth(-0.015, -0.115, out.y);
  // mascella piu' stretta del cranio, nuca che rientra verso il collo
  out.x *= 1 - low * 0.3 * (0.4 + 0.6 * f); if (d.z > 0) out.z *= 1 - low * 0.42; out.y += low * f * 0.006;
  const y = out.y, g = (x: number, cy: number, sx: number, sy: number) => bell(s - x, sx) * bell(y - cy, sy) * f; let z = 0;
  z += g(0.026, 0.029, 0.02, 0.0075) * 0.0055 - g(0.0315, 0.009, 0.0125, 0.0095) * 0.0135 - g(0, 0.018, 0.008, 0.008) * 0.003; // arcate, orbite, radice del naso
  z += bell(s, 0.0085) * smooth(0.024, -0.026, y) * smooth(-0.041, -0.031, y) * f * 0.0185 + g(0.0105, -0.0285, 0.006, 0.0062) * 0.0085 - g(0.006, -0.0385, 0.004, 0.003) * 0.004; // dorso, ali e narici
  z += g(0.047, -0.012, 0.015, 0.012) * 0.0045 - g(0.05, -0.05, 0.013, 0.016) * 0.0045; // zigomi e guance
  z += g(0, -0.053, 0.016, 0.0042) * 0.0062 + g(0, -0.0635, 0.014, 0.0048) * 0.0068 - g(0, -0.0583, 0.021, 0.0016) * 0.0052 - g(0, -0.0755, 0.014, 0.005) * 0.004 - g(0, -0.044, 0.004, 0.005) * 0.0018; // labbra
  z += g(0, -0.096, 0.021, 0.014) * 0.0135 + g(0, -0.06, 0.03, 0.02) * 0.004; // mento
  out.z -= z; return out;
}
function headGeometry() {
  const g = new THREE.SphereGeometry(1, 116, 88).rotateY(Math.PI / 2), p = g.getAttribute('position'), n = p.count, c = new Float32Array(n * 3), rm = new Float32Array(n * 2), d = new THREE.Vector3(), q = new THREE.Vector3(), k = new THREE.Color();
  for (let i = 0; i < n; i++) {
    d.fromBufferAttribute(p, i).normalize(); headPoint(d, q); p.setXYZ(i, q.x + HEAD.x, q.y + HEAD.y, q.z + HEAD.z);
    const s = Math.abs(q.x), f = smooth(0.1, 0.6, -d.z), v = noise(d.x * 0.5 + 0.5, d.y * 0.5 + 0.5, 37) - 0.5;
    k.copy(SKIN).multiplyScalar(1 + v * 0.06);
    k.lerp(new THREE.Color(0xb8684f), f * (bell(s - 0.045, 0.016) * bell(q.y + 0.018, 0.014) * 0.35 + bell(s, 0.012) * bell(q.y + 0.027, 0.01) * 0.35));
    k.lerp(new THREE.Color(0x6e4a3a), f * bell(s - 0.031, 0.013) * bell(q.y - 0.008, 0.009) * 0.4);
    const beard = smooth(-0.036, -0.06, q.y) * smooth(-0.55, 0.05, -d.z) * (1 - bell(s, 0.02) * bell(q.y + 0.058, 0.008)); k.lerp(new THREE.Color(0x4b3427), beard * (0.3 + v * 0.16));
    k.lerp(LIP, f * smooth(0.0235, 0.012, s) * (bell(q.y + 0.053, 0.0036) + bell(q.y + 0.0635, 0.0044)) * 0.75);
    k.lerp(HAIR, smooth(-0.05, 0.05, hairline(d) + v * 0.08) * 0.94);
    c.set([k.r, k.g, k.b], i * 3); rm.set([0.56, 0], i * 2);
  }
  g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('aRM', new THREE.BufferAttribute(rm, 2)); g.computeVertexNormals();
  return g.toNonIndexed();
}
const ball = (r: readonly [number, number, number], x: number, y: number, z: number, c: number | THREE.Color, rough: number, n = 18) => coat(new THREE.SphereGeometry(1, n, Math.round(n * 0.7)).scale(...r).translate(x, y, z), new THREE.Color(c).getHex(), rough);
function face() {
  const parts: THREE.BufferGeometry[] = [];
  for (const k of [-1, 1]) {
    const e = new THREE.Vector3(k * 0.0315, HEAD.y + 0.0085, HEAD.z - 0.0708), r = 0.0118, cap = (rad: number, th: number, c: number, rough: number) => coat(new THREE.SphereGeometry(rad, 20, 8, 0, Math.PI * 2, 0, th).rotateX(-Math.PI / 2).translate(e.x, e.y, e.z), c, rough);
    parts.push(ball([r, r, r], e.x, e.y, e.z, 0xe6e0d8, 0.12, 22), cap(r + 0.0002, 0.5, 0x4a3018, 0.08), cap(r + 0.0004, 0.23, 0x050404, 0.05));
    // palpebre
    parts.push(coat(new THREE.SphereGeometry(r + 0.0012, 22, 10, 0, Math.PI * 2, 0, 1.18).scale(1.12, 1, 1).rotateX(-0.12).translate(e.x, e.y, e.z), 0xb27a5c, 0.55), coat(new THREE.SphereGeometry(r + 0.0011, 22, 8, 0, Math.PI * 2, 0, 0.98).scale(1.12, 1, 1).rotateX(Math.PI + 0.1).translate(e.x, e.y, e.z), 0xb98264, 0.55));
    // orecchie
    const ear = new THREE.TorusGeometry(0.02, 0.0052, 8, 22, 4.9).rotateZ(-0.9).scale(0.72, 1.25, 1.1).rotateY(k * (Math.PI / 2 + 0.38)).rotateX(-0.16).translate(k * 0.0795, HEAD.y - 0.004, HEAD.z + 0.008);
    parts.push(coat(ear, 0xbd8263, 0.55), ball([0.006, 0.021, 0.013], k * 0.0755, HEAD.y - 0.004, HEAD.z + 0.007, 0xa96f53, 0.6), ball([0.0055, 0.0085, 0.007], k * 0.0765, HEAD.y - 0.0245, HEAD.z + 0.001, 0xbd8263, 0.55));
  }
  return parts;
}
/** Capelli fatti di ciocche sottili pettinate, non di una calotta: ogni ciocca e' un nastro che si assottiglia. */
function hair() {
  const r = random(21), pos: number[] = [], nor: number[] = [], col: number[] = [], d = new THREE.Vector3(), c = new THREE.Color();
  const lock = (root: THREE.Vector3, n: THREE.Vector3, comb: THREE.Vector3, len: number, w: number, lift: number, curl: number, tone: number) => {
    const S = 4, p = root.clone().addScaledVector(n, -0.002), side = new THREE.Vector3().crossVectors(comb, n).normalize(), pts: [THREE.Vector3, THREE.Vector3, THREE.Vector3, number][] = [], v = n.clone().multiplyScalar(lift).add(comb).normalize();
    for (let i = 0; i <= S; i++) {
      const t = i / S, k = w * (1 - t ** 2.2 * 0.85); pts.push([p.clone().addScaledVector(side, -k), p.clone().addScaledVector(side, k), n.clone().addScaledVector(v, 0.25).normalize(), t]);
      // la punta ricade verso la testa senza entrarci
      p.addScaledVector(v, len / S); v.addScaledVector(n, -lift * 0.42).addScaledVector(side, curl).normalize();
      const from = p.clone().sub(HEAD), min = headPoint(from.clone().normalize()).length() + 0.002 + 0.006 * Math.min(1, lift) * (1 - t); if (from.length() < min) p.copy(HEAD).addScaledVector(from.normalize(), min);
    }
    for (let i = 0; i < S; i++) for (const [q, s] of [[i, 0], [i, 1], [i + 1, 0], [i, 1], [i + 1, 1], [i + 1, 0]]) { const a = pts[q], k = tone * (0.62 + a[3] * 0.65); pos.push(...a[s as 0 | 1].toArray()); nor.push(...a[2].toArray()); c.copy(HAIR).multiplyScalar(k); col.push(c.r, c.g * (1 + a[3] * 0.06), c.b); }
  };
  const N = 4000;
  for (let i = 0; i < N; i++) {
    const y = 1 - ((i + 0.5) / N) * 1.75, a = i * 2.399963, m = Math.sqrt(Math.max(0, 1 - y * y)); d.set(Math.cos(a) * m, y, Math.sin(a) * m);
    const h = hairline(d) + (r() - 0.5) * 0.03; if (h < 0) continue;
    if (Math.abs(d.x) > 0.8 && d.y < 0.12 && d.z > -0.2 && d.z < 0.25) continue; // attorno alle orecchie
    const root = headPoint(d).add(HEAD), n = d.clone().multiply(new THREE.Vector3(1.25, 0.95, 1)).normalize(), top = smooth(0.35, 0.72, d.y), j = () => (r() - 0.5);
    // riga a sinistra: sopra la chioma va in avanti e verso destra, ai lati e dietro scende
    const part = smooth(-0.62, -0.36, d.x) * 2 - 1, comb = new THREE.Vector3(mix(0, 0.55 * part, top) + j() * 0.35, mix(-1, 0.1, top), mix(d.z > -0.1 ? 0.35 : 0.5, d.z < -0.35 ? 0.35 : -0.5, top) + j() * 0.35); comb.addScaledVector(n, -comb.dot(n)).normalize();
    const fringe = top * smooth(-0.3, -0.62, d.z), len = mix(mix(0.012, 0.026, smooth(-0.1, 0.35, d.y)), 0.05, top) * (0.75 + r() * 0.5) * mix(0.45, 1, smooth(0.0, 0.12, h)) + fringe * 0.008;
    lock(root, n, comb, len, mix(0.0013, 0.0021, top) * (0.8 + r() * 0.5), mix(0.28, 0.62 + r() * 0.35, top) + fringe * 0.35, j() * 0.35, 0.75 + r() * 0.75);
  }
  // sopracciglia
  for (const k of [-1, 1]) for (let i = 0; i < 150; i++) { const t = r(), x = mix(0.013, 0.046, t), y = 0.0268 + Math.sin(t * 2.3) * 0.0045 + (r() - 0.5) * 0.0062 * (1 - t * 0.6), q = new THREE.Vector3(k * x / 0.0765, y / 0.119, -0.9).normalize(); for (let it = 0; it < 4; it++) { const p = headPoint(q); q.x += (k * x - p.x) * 9; q.y += (y - p.y) * 7; q.normalize(); } lock(headPoint(q).add(HEAD), new THREE.Vector3(k * 0.25, 0.1, -1).normalize(), new THREE.Vector3(k, 0.25 - t * 0.5, 0.15).normalize(), 0.0075, 0.0006, 0.1, 0, 0.9); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Mano rilassata: palmo, quattro dita leggermente piegate e pollice. */
function hand(k: number) {
  const parts = [tube([{ y: 0.03, rx: 0.02, rz: 0.026 }, { y: 0, rx: 0.02, rz: 0.029 }, { y: -0.035, rx: 0.017, rz: 0.038, n: 2.4 }, { y: -0.075, rx: 0.014, rz: 0.041, n: 2.6 }, { y: -0.092, rx: 0.011, rz: 0.038, n: 2.4 }], 18, 14)];
  const finger = (z: number, y: number, len: number, r: number, bend: number, out = 0) => { const p = [new THREE.Vector3(0, y + 0.012, z)]; let a = 0.08; for (const s of [0.45, 0.32, 0.25]) { const q = p[p.length - 1]; p.push(new THREE.Vector3(q.x - k * Math.sin(a) * len * s, q.y - Math.cos(a) * len * s, q.z + out * len * s)); a += bend; } parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 10, r, 9), new THREE.SphereGeometry(r, 9, 7).translate(p[3].x, p[3].y, p[3].z)); };
  finger(-0.029, -0.084, 0.07, 0.0082, 0.32); finger(-0.0095, -0.088, 0.078, 0.0085, 0.36); finger(0.0095, -0.087, 0.073, 0.0082, 0.4); finger(0.0275, -0.08, 0.059, 0.0073, 0.44); finger(-0.032, -0.024, 0.075, 0.0098, 0.16, -0.3);
  const p = at(k < 0 ? 'hand0' : 'hand1'); return mergeGeometries(parts.map((g) => coat(g, 0xc08767, 0.55)))!.translate(p.x, p.y, p.z);
}
/** Scarpa da ginnastica: tomaia in pelle bianca, suola in gomma, lacci e linguetta. */
function shoe(k: number) {
  const x = at(k < 0 ? 'foot0' : 'foot1').x, lay = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2); // l'asse del tubo diventa quello del piede, punta in avanti
  const sole = (y: number, h: number, grow: number, c: number) => coat(lay(tube([{ y: 0.182 + grow, rx: 0.018, rz: h, z: y }, { y: 0.165 + grow, rx: 0.034, rz: h, z: y }, { y: 0.11, rx: 0.047 + grow, rz: h, z: y }, { y: 0.03, rx: 0.041 + grow, rz: h, z: y }, { y: -0.05, rx: 0.036 + grow, rz: h, z: y }, { y: -0.092 - grow, rx: 0.03, rz: h, z: y }, { y: -0.1 - grow, rx: 0.016, rz: h, z: y }].map((r) => ({ ...r, n: 3.4 }) as Ring), 30, 26)), c, 0.8);
  const upper = lay(tube([{ y: 0.178, rx: 0.012, rz: 0.01, z: 0.036 }, { y: 0.165, rx: 0.031, rz: 0.024, z: 0.042 }, { y: 0.12, rx: 0.044, rz: 0.033, z: 0.05 }, { y: 0.06, rx: 0.041, rz: 0.044, z: 0.06 }, { y: 0.02, rx: 0.037, rz: 0.056, z: 0.072 }, { y: -0.03, rx: 0.037, rz: 0.062, z: 0.079 }, { y: -0.07, rx: 0.034, rz: 0.058, z: 0.077 }, { y: -0.093, rx: 0.018, rz: 0.044, z: 0.068 }].map((r) => ({ ...r, n: 2.3 }) as Ring), 30, 30));
  const parts = [coat(upper, 0xeceae4, 0.42), sole(0.017, 0.017, 0.003, 0xf4f2ec), sole(0.004, 0.005, 0.004, 0x9c7a55), coat(new THREE.BoxGeometry(0.03, 0.03, 0.008).translate(0, 0.108, 0.085), 0x2f6b4a, 0.5)];
  for (let i = 0; i < 5; i++) parts.push(coat(new THREE.CapsuleGeometry(0.0032, 0.036, 3, 6).rotateZ(Math.PI / 2).rotateY((i % 2 ? 1 : -1) * 0.22).translate(0, 0.0905 + i * 0.0088, -0.092 + i * 0.0165), 0xfafaf6, 0.85));
  return mergeGeometries(parts)!.translate(x, 0, 0.012);
}

export class Figure {
  readonly g = new THREE.Group();
  /** Corpo senza il gruppo esterno: rotazioni e quota della posa. */
  readonly bones = Object.fromEntries(NAMES.map((n) => { const b = new THREE.Bone(); b.name = n; b.rotation.order = 'YXZ'; return [n, b]; })) as Record<Name, THREE.Bone>;

  constructor() {
    const { bones: b, g } = this, F = fabrics(), M = coated();
    for (const n of NAMES) { const p = PARENT[n]; b[n].position.copy(at(n)).sub(p ? at(p) : new THREE.Vector3()); if (p) b[p].add(b[n]); else g.add(b[n]); }
    g.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(NAMES.map((n) => b[n]));
    const cloth = (geo: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.SkinnedMesh(geo, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; g.add(o); o.bind(skeleton, new THREE.Matrix4()); };
    const fixed = (n: Name, geo: THREE.BufferGeometry, m: THREE.Material, cast = true) => { const p = at(n); const o = new THREE.Mesh(geo.translate(-p.x, -p.y, -p.z), m); o.castShadow = cast; o.receiveShadow = true; b[n].add(o); };

    // giubbotto: spalle larghe, schiena curva, pieghe in vita
    const folds = (a: number, y: number, k: number) => 1 + k * (Math.sin(y * 105 + Math.sin(a * 2) * 2.2) * 0.6 + Math.sin(y * 61 + a * 3) * 0.4);
    const trunk = tube([{ y: 1.494, rx: 0.06, rz: 0.05, z: 0.03 }, { y: 1.49, rx: 0.088, rz: 0.07, z: 0.022 }, { y: 1.473, rx: 0.134, rz: 0.086, z: 0.018, n: 2.1 }, { y: 1.425, rx: 0.187, rz: 0.108, z: 0.012, n: 2.3 }, { y: 1.36, rx: 0.19, rz: 0.124, z: 0.008, n: 2.5 }, { y: 1.27, rx: 0.184, rz: 0.13, z: 0.006, n: 2.4 }, { y: 1.17, rx: 0.17, rz: 0.122, z: 0.004, n: 2.3 }, { y: 1.07, rx: 0.167, rz: 0.12, z: 0.002, n: 2.3 }, { y: 1.0, rx: 0.174, rz: 0.124, z: 0.002, n: 2.3 }, { y: 0.972, rx: 0.17, rz: 0.12, z: 0.002, n: 2.3 }], 56, 64,
      (a, v) => folds(a, v * 0.55, 0.016 * smooth(0.45, 0.85, v)) + 0.03 * bell(Math.sin(a / 2) - 1, 0.18) * bell(v - 0.35, 0.16) - 0.02 * bell(Math.sin(a), 0.14) * +(Math.cos(a) < 0) * bell(v - 0.45, 0.2));
    cloth(rig(trunk, [['chest', 9, 0], ['spine', 1.2, 0.07], ['hips', 1.05, 0.06]]), F.torso);
    cloth(rig(tube([{ y: 0.985, rx: 0.171, rz: 0.121, n: 2.3 }, { y: 0.972, rx: 0.176, rz: 0.126, n: 2.3 }, { y: 0.945, rx: 0.175, rz: 0.125, n: 2.3 }, { y: 0.925, rx: 0.166, rz: 0.117, n: 2.3 }], 56, 8), [['hips', 9, 0]]), F.rib);
    for (const [k, s] of [[-1, 0], [1, 1]] as const) {
      const [A, E, W] = [at(`arm${s}`), at(`fore${s}`), at(`hand${s}`)], tag = <T extends string>(n: T) => `${n}${s}` as const;
      cloth(rig(tube([{ y: 1.459, x: A.x - k * 0.032, z: A.z, rx: 0.014, rz: 0.022 }, { y: 1.451, x: A.x - k * 0.022, z: A.z, rx: 0.038, rz: 0.048 }, { y: 1.415, x: A.x + k * 0.002, z: A.z, rx: 0.061, rz: 0.069 }, { y: 1.36, x: A.x + k * 0.013, z: A.z, rx: 0.058, rz: 0.066 }, { y: 1.25, x: mix(A.x, E.x, 0.62), z: 0.018, rx: 0.051, rz: 0.058 }, { y: E.y, x: E.x, z: E.z, rx: 0.046, rz: 0.053 }, { y: 1.05, x: mix(E.x, W.x, 0.35), z: 0.016, rx: 0.045, rz: 0.05 }, { y: 0.935, x: W.x - k * 0.002, z: 0.01, rx: 0.036, rz: 0.04 }, { y: 0.925, x: W.x, z: 0.01, rx: 0.03, rz: 0.034 }], 30, 60,
        (a, v) => folds(a, v * 0.55, 0.035 * bell(v - 0.6, 0.13) + 0.028 * bell(v - 0.92, 0.07) + 0.016 * bell(v - 0.25, 0.1))), [['chest', 9, 0], [tag('arm'), 1.43, 0.05], [tag('fore'), E.y, 0.055]]), F.sleeve);
      cloth(rig(tube([{ y: 0.94, x: W.x, z: 0.01, rx: 0.033, rz: 0.037 }, { y: 0.928, x: W.x, z: 0.01, rx: 0.036, rz: 0.04 }, { y: 0.9, x: W.x, z: 0.009, rx: 0.033, rz: 0.037 }, { y: 0.89, x: W.x, z: 0.009, rx: 0.026, rz: 0.03 }], 24, 8), [[tag('fore'), 9, 0]]), F.rib);
      fixed(tag('hand'), hand(k), M); fixed(tag('foot'), shoe(k), M);
      // jeans: coscia piena, ginocchio segnato, orlo che si appoggia sulla scarpa
      const [T, K, P] = [at(`thigh${s}`), at(`shin${s}`), at(`foot${s}`)];
      cloth(rig(tube([{ y: 1.0, x: k * 0.066, z: 0.004, rx: 0.06, rz: 0.085 }, { y: 0.95, x: k * 0.082, z: 0.006, rx: 0.084, rz: 0.112 }, { y: 0.88, x: T.x, z: 0.006, rx: 0.091, rz: 0.112 }, { y: 0.76, x: T.x + k * 0.004, z: 0, rx: 0.085, rz: 0.098 }, { y: 0.62, x: mix(T.x, K.x, 0.8), z: -0.003, rx: 0.071, rz: 0.08 }, { y: K.y, x: K.x, z: 0, rx: 0.062, rz: 0.069 }, { y: 0.38, x: K.x, z: 0.012, rx: 0.061, rz: 0.069 }, { y: 0.22, x: P.x, z: 0.014, rx: 0.053, rz: 0.06 }, { y: 0.1, x: P.x, z: 0.012, rx: 0.053, rz: 0.062 }, { y: 0.078, x: P.x, z: 0.012, rx: 0.054, rz: 0.063 }], 36, 84,
        (a, v) => folds(a, v * 0.95, 0.024 * bell(v - 0.54, 0.05) + 0.045 * bell(v - 0.93, 0.05) + 0.013 * bell(v - 0.18, 0.08)) + 0.05 * +(Math.cos(a) < 0) * bell(v - 0.14, 0.07) * -Math.cos(a), false), [['hips', 9, 0], [tag('thigh'), 0.915, 0.055], [tag('shin'), K.y, 0.055]]), F.jeans);
    }
    cloth(rig(tube([{ y: 1.01, rx: 0.148, rz: 0.106, n: 2.3 }, { y: 0.96, rx: 0.16, rz: 0.114, z: 0.004, n: 2.3 }, { y: 0.9, rx: 0.168, rz: 0.116, z: 0.006, n: 2.4 }, { y: 0.85, rx: 0.155, rz: 0.1, z: 0.006, n: 2.4 }, { y: 0.815, rx: 0.06, rz: 0.05, n: 2 }], 44, 20), [['hips', 9, 0]]), F.jeans);
    // cappuccio della felpa sulle spalle e girocollo
    const hood = new THREE.SphereGeometry(1, 40, 28), hp = hood.getAttribute('position');
    for (let i = 0; i < hp.count; i++) { const [x, y, z] = [hp.getX(i), hp.getY(i), hp.getZ(i)], w = 1 + 0.035 * Math.sin(x * 9 + y * 5) * smooth(-0.4, 0.4, z), dent = bell(x, 0.55) * smooth(0.1, 0.9, y) * 0.55; hp.setXYZ(i, x * 0.122 * w * (1 - 0.18 * smooth(0, -1, y)), 1.462 + (y - dent) * 0.078 * w + 0.03 * bell(x, 0.7) * +(z < 0), 0.102 + z * 0.058 * w + x * x * -0.075); }
    hood.computeVertexNormals(); cloth(rig(hood, [['chest', 9, 0]]), F.fleece);
    const collar = new THREE.TorusGeometry(0.067, 0.021, 14, 44).rotateX(Math.PI / 2 - 0.3).scale(1.04, 1.25, 0.98).translate(0, 1.5, 0.018); cloth(rig(collar, [['chest', 9, 0]]), F.fleece);
    // bavero del giubbotto, aperto davanti
    const lapel = new THREE.TorusGeometry(0.094, 0.013, 10, 44, Math.PI * 1.62).rotateZ(Math.PI * 0.69 + Math.PI).rotateX(Math.PI / 2).scale(1.0, 1.7, 0.9).rotateX(0.2).translate(0, 1.487, 0.03); cloth(rig(lapel, [['chest', 9, 0]]), F.rib);
    fixed('chest', mergeGeometries([coat(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[1.44, 0.097], [1.4, 0.108], [1.34, 0.12], [1.27, 0.1255], [1.17, 0.12], [1.07, 0.119], [0.975, 0.12]].map(([y, z]) => new THREE.Vector3(0, y, -z))), 40, 0.0042, 6), 0xb9bcbe, 0.25, 0.9), coat(new THREE.CapsuleGeometry(0.0028, 0.12, 3, 6).rotateX(0.33).translate(-0.032, 1.4, -0.1), 0xe8e8e4, 0.9), coat(new THREE.CapsuleGeometry(0.0028, 0.1, 3, 6).rotateX(0.33).translate(0.03, 1.41, -0.097), 0xe8e8e4, 0.9)])!, M, false);
    // collo e testa
    const neck = tube([{ y: 1.6, rx: 0.05, rz: 0.054, z: 0.012 }, { y: 1.56, rx: 0.053, rz: 0.056, z: 0.012 }, { y: 1.51, rx: 0.056, rz: 0.058, z: 0.018 }, { y: 1.46, rx: 0.075, rz: 0.062, z: 0.02 }], 28, 14);
    fixed('neck', coat(neck, 0xbd8465, 0.58), M); fixed('head', mergeGeometries([headGeometry(), ...face()])!, M);
    fixed('head', hair(), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, specularIntensity: 0.45, side: THREE.DoubleSide, sheen: 0.12, sheenRoughness: 0.5, sheenColor: 0x8a5a3a }), false);
  }

  reset() { for (const n of NAMES) this.bones[n].rotation.set(0, 0, 0); this.bones.hips.position.copy(at('hips')); }
  /** Quota del punto piu' basso delle scarpe rispetto al gruppo. */
  lowest() {
    this.bones.hips.updateWorldMatrix(true, true); const inv = this.g.matrixWorld.clone().invert(), v = new THREE.Vector3(); let low = 9;
    for (const s of [0, 1] as const) for (const z of [-0.165, 0.112]) low = Math.min(low, v.set(0, -at('foot0').y, z - at('foot0').z).applyMatrix4(this.bones[`foot${s}`].matrixWorld).applyMatrix4(inv).y);
    return low;
  }
}
export const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
