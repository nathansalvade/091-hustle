import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { random } from '../world/detail';
import { bell, coat, coated, curve, mix, picture, relief, smooth, tube, type Ring } from './shape';

/** Articolazioni in posa di riposo, in metri dai piedi; il personaggio guarda verso -z. */
const J = { hips: [0, 0.96, 0], spine: [0, 1.09, 0.005], chest: [0, 1.25, 0.01], neck: [0, 1.485, 0.018], head: [0, 1.565, 0.008],
  arm: [0.188, 1.425, 0.014], fore: [0.222, 1.142, 0.02], hand: [0.236, 0.892, 0.008], thigh: [0.092, 0.925, 0], shin: [0.1, 0.505, 0.004], foot: [0.104, 0.085, 0.014] } as const;
type Name = 'hips' | 'spine' | 'chest' | 'neck' | 'head' | `${'arm' | 'fore' | 'hand' | 'thigh' | 'shin' | 'foot'}${0 | 1}`;
const NAMES: Name[] = ['hips', 'spine', 'chest', 'neck', 'head', 'arm0', 'fore0', 'hand0', 'thigh0', 'shin0', 'foot0', 'arm1', 'fore1', 'hand1', 'thigh1', 'shin1', 'foot1'];
const PARENT: Partial<Record<Name, Name>> = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', arm0: 'chest', fore0: 'arm0', hand0: 'fore0', thigh0: 'hips', shin0: 'thigh0', foot0: 'shin0', arm1: 'chest', fore1: 'arm1', hand1: 'fore1', thigh1: 'hips', shin1: 'thigh1', foot1: 'shin1' };
const at = (n: Name) => { const side = n.endsWith('0') ? -1 : 1, p = J[n.replace(/[01]$/, '') as keyof typeof J]; return new THREE.Vector3(p[0] * side, p[1], p[2]); };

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
  const knit = relief(64, (u, v) => Math.abs(Math.sin(u * Math.PI * 8)) * (0.6 + 0.4 * Math.sin((v * 8 + Math.abs(((u * 8) % 1) - 0.5)) * Math.PI * 2)), 1.8);
  // gamba dei jeans srotolata: u = giro della gamba (0 davanti), v = dall'orlo alla vita
  const jeans = picture(256, 512, (u, v) => {
    const front = Math.cos(u * Math.PI * 2) * 0.5 + 0.5, y = v; let k = 0.62 + cloud(u, v * 2) * 0.3 + (noise(u, v, 60) - 0.5) * 0.14;
    k += front * bell(y - 0.72, 0.13) * 0.5 + front * bell(y - 0.46, 0.05) * 0.42 + (1 - front) * bell(y - 0.8, 0.09) * 0.25; // scoloriture su coscia, ginocchio e retro
    k += front * smooth(0.8, 0.95, y) * Math.max(0, Math.sin((y + Math.abs(u - 0.5) * 0.25) * 150)) * 0.1 - smooth(0.05, 0, y) * 0.15;
    const seam = Math.max(line(u, 0.25, 0.012), line(u, 0.75, 0.012)), thread = Math.max(line(u, 0.236, 0.006), line(u, 0.264, 0.006)) * (Math.sin(y * 420) > -0.3 ? 1 : 0), hem = line(y, 0.035, 0.004) * (Math.sin(u * 260) > -0.3 ? 1 : 0);
    k *= 1 - seam * 0.35; const t = Math.max(thread, hem) * 0.7;
    return [mix(36 * k, 74, t), mix(37 * k, 74, t), mix(41 * k, 78, t)];
  });
  const set = (t: THREE.Texture, x: number, y: number) => { const c = t.clone(); c.repeat.set(x, y); c.needsUpdate = true; return c; }, n = (k: number) => new THREE.Vector2(k, k);
  // maglietta: cotone grigio melange, filato chiaro e scuro mescolato
  const melange = picture(256, 256, (u, v) => { const k = 150 + (noise(u, v, 64) - 0.5) * 24 + (noise(u, v, 31) - 0.5) * 8; return [k, k * 0.97, k * 0.945]; }), cotton = (x: number, y: number) => new THREE.MeshPhysicalMaterial({ map: set(melange, x * 2, y * 2), normalMap: set(knit, x * 14, y * 14), normalScale: n(0.18), roughness: 0.95, sheen: 0.25, sheenRoughness: 0.8, sheenColor: 0x8a8a8a });
  return {
    jeans: new THREE.MeshStandardMaterial({ map: jeans, normalMap: set(twill, 9, 18), normalScale: n(0.55), roughness: 0.92 }),
    shirt: cotton(3, 2), sleeve: cotton(1, 1), rib: cotton(2, 1),
  };
}

// ---- testa ----
const SKIN = new THREE.Color(0xc4886b), LIP = new THREE.Color(0xc0776a), HAIR = new THREE.Color(0x4c301f), BROW = new THREE.Color(0x3a281d), HEAD = new THREE.Vector3(0, 1.66, -0.012);
/** Rasatura: 0 sulla pelle, 1 dove i capelli sono pieni. Fronte squadrata, sfumatura alta su tempie e nuca. */
const shave = (d: THREE.Vector3) => { const f = smooth(0.15, 0.6, -d.z), s = Math.abs(d.x); return smooth(0, 0.07, d.y - 0.615 * f - 0.1 * bell(s - 0.62, 0.1) * f + 2 * (1 - f)) * smooth(-0.08, 0.6, d.y + 0.22 * smooth(0.2, 0.8, d.z)); };
/** Quota del bordo della mascella secondo la direzione (1 = davanti, 0 = di lato): quasi piano dal mento all'angolo, poi risale verso la nuca. */
const jaw = (c: number) => mix(-0.099, -0.1155, Math.max(0, c) ** 2) + 0.004 * smooth(0.3, -0.05, c) + 0.048 * smooth(-0.12, -0.8, c);
/** Larghezza della mandibola alle varie altezze: resta piena fino all'angolo invece di chiudersi come il cranio. */
const girth = curve([[-1, 0.2], [-0.95, 0.36], [-0.86, 0.575], [-0.7, 0.705], [-0.45, 0.875], [-0.2, 0.98]]);
function headPoint(d: THREE.Vector3, out = new THREE.Vector3()) {
  const q = (v: number) => Math.sign(v) * Math.abs(v) ** 0.92; out.set(q(d.x) * 0.0725, q(d.y) * 0.119, q(d.z) * 0.098);
  const f = smooth(0.1, 0.6, -d.z), s = Math.abs(out.x), low = smooth(-0.02, -0.115, out.y);
  // mascella larga e squadrata, nuca che rientra verso il collo
  out.x *= 1 - 0.045 * bell(out.y + 0.036, 0.018) * f; if (d.z > 0) out.z *= 1 - low * 0.4; out.y -= f * 0.0135 * smooth(-0.066, -0.112, out.y);
  // viso a diamante: zigomi nel punto piu' largo, tempie e mandibola piu' strette
  { const c = -d.z / (Math.hypot(d.x, d.z) || 1); out.x *= 1 + 0.06 * bell(out.y + 0.007, 0.017) * smooth(0, 0.45, c) - 0.075 * smooth(0.012, 0.055, out.y) * smooth(-0.1, 0.4, c); }
  // mandibola con angolo di circa 105 gradi: ramo quasi verticale sotto l'orecchio, bordo quasi orizzontale fino al mento
  const m = Math.hypot(d.x, d.z) || 1, c = -d.z / m, side = smooth(-0.5, -0.08, c), full = d.y < -0.2 ? 1 + (Math.max(1, girth(d.y) / Math.max(m, 0.2)) - 1) * side * (1 - smooth(0.5, 1, c)) : 1; out.x *= full; out.z *= full;
  const edge = jaw(c), ramus = 0.006 + (out.y + 0.1) * 0.1, k = 1 + side * (0.018 * bell(out.y - edge - 0.007, 0.008) - 0.1 * smooth(-0.1, 0.12, c) * smooth(edge + 0.004, edge - 0.012, out.y)); out.x *= k; out.z *= k;
  out.x *= 1 + 0.045 * smooth(-0.02, -0.05, out.y) * smooth(-0.06, -0.012, out.z) - 0.17 * smooth(-0.022, -0.088, out.y) * smooth(ramus - 0.007, ramus + 0.013, out.z) * smooth(0.085, 0.02, out.z);
  const y = out.y, g = (x: number, cy: number, sx: number, sy: number) => bell(s - x, sx) * (x > 0.01 ? smooth(0, 0.01, s) : 1) * bell(y - cy, sy) * f; let z = 0;
  z += g(0.032, 0.03, 0.017, 0.0075) * 0.0058 - g(0.0335, 0.0085, 0.013, 0.0095) * 0.0125 - g(0.0195, 0.0075, 0.0042, 0.0048) * 0.0055 - g(0, 0.017, 0.009, 0.007) * 0.002; // arcate, orbite, radice del naso
  z += bell(s, 0.0068) * smooth(0.027, -0.026, y) * smooth(-0.0395, -0.0355, y) * f * 0.0135 + bell(s, 0.0078) * bell(y + 0.0275, 0.006) * f * 0.0062 + bell(s - 0.0118, 0.004) * bell(y + 0.0305, 0.005) * f * 0.0098 - g(0.0085, -0.0375, 0.004, 0.002) * 0.002; // naso dritto e stretto, narici
  z += g(0.05, -0.01, 0.014, 0.011) * 0.0065 - g(0.049, -0.047, 0.012, 0.017) * 0.0085 + g(0, -0.06, 0.03, 0.022) * 0.0045; // zigomi alti, guance asciutte
  const w = smooth(0.031, 0.017, s); // labbra piene, chiuse
  const l = y - s * s * 3.2; z += w * f * (bell(l + 0.0545 + 0.0012 * bell(s, 0.004), 0.0038) * 0.0066 + bell(l + 0.0683, 0.005) * 0.0078 - mouth(s, y) * 0.0034) - g(0.0295, -0.0578, 0.004, 0.003) * 0.0025 - g(0, -0.044, 0.004, 0.004) * 0.0018;
  z += ((g(0.0085, -0.104, 0.0125, 0.014) + g(-0.0085, -0.104, 0.0125, 0.014)) * 0.0098) - g(0, -0.084, 0.018, 0.005) * 0.0028; // mento
  z += smooth(-0.066, -0.1, y) * bell(s, 0.036) * f * 0.0108; // mandibola avanzata: il mento arriva sotto le labbra
  out.z -= z; return out;
}
/** Linea fra le labbra chiuse, con gli angoli appena rialzati. */
const mouth = (s: number, y: number) => bell(y + 0.0607 - s * s * 3.2, 0.00085) * smooth(0.03, 0.024, s);
/** Punto del volto alle coordinate x, y misurate dal centro della testa. */
function onFace(x: number, y: number) { const q = new THREE.Vector3(x / 0.0725, y / 0.119, -0.9).normalize(); for (let i = 0; i < 6; i++) { const p = headPoint(q); q.x += (x - p.x) * 9; q.y += (y - p.y) * 7; q.normalize(); } return headPoint(q); }
const brow = (s: number) => 0.0286 + 0.0032 * smooth(0.012, 0.044, s) - 0.005 * smooth(0.043, 0.058, s);
/** Collo inclinato in avanti, con i due muscoli che scendono da dietro l'orecchio allo sterno. a = 0 davanti. */
function neckPoint(a: number, y: number) {
  const t = smooth(1.56, 1.45, y), w = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))), cord = bell(w - mix(1.75, 0.42, (1.56 - y) / 0.1), 0.24) * 0.0042 * smooth(1.555, 1.525, y), flare = smooth(1.545, 1.455, y);
  const rx = 0.0445 + 0.041 * flare ** 1.4 * smooth(0.5, 1.5, w) + cord, rz = 0.0565 + 0.01 * flare + cord + 0.0028 * bell(w, 0.16) * bell(y - 1.512, 0.009);
  return new THREE.Vector3(Math.sin(a) * rx, y, mix(0.007, 0.021, t) - Math.cos(a) * rz);
}
/** Pelle di testa e collo in una sola maglia, piu' fitta davanti, dove stanno i lineamenti. */
function headGeometry(fine: boolean) {
  const U = fine ? 290 : 104, V = fine ? 176 : 66, N = fine ? 44 : 16, pos: number[] = [], col: number[] = [], rm: number[] = [], bone: number[] = [], weight: number[] = [], idx: number[] = [], d = new THREE.Vector3(), q = new THREE.Vector3(), k = new THREE.Color(), tint = (c: THREE.Color | number, t: number) => k.lerp(c instanceof THREE.Color ? c : new THREE.Color(c), t);
  const aim = (a: number, b: number) => headPoint(d.set(Math.sin(a) * Math.sin(b), Math.cos(b), -Math.cos(a) * Math.sin(b)), q), turn = (i: number) => { const t = (i % U) / U * 2 - 1; return Math.PI * (0.38 * t + 0.62 * t ** 3); };
  // dove finisce la testa: appena sotto il bordo della mascella
  const ends = Array.from({ length: U + 1 }, (_, i) => { let lo = 1.6, hi = 3; for (let n = 0; n < 24; n++) { const b = (lo + hi) / 2; aim(turn(i), b); if (q.y > jaw(Math.cos(turn(i))) - 0.003) lo = b; else hi = b; } return lo; });
  for (let j = 0; j <= V + N; j++) for (let i = 0; i <= U; i++) {
    const a = turn(i), w0 = Math.min(1, j / V); aim(a, ends[i] * (1.96 * ((w0 - 0.6) ** 3 + 0.216) + 0.4512 * w0)); let to = 0, down = 0;
    if (j > V) { // sottomento: rientra quasi in piano, poi piega nella gola
      const u = (j - V) / N, start = q.clone().add(HEAD), lean = start.clone().sub(aim(a, ends[i] - 0.03)).sub(HEAD).normalize(), back = smooth(1.5, 1.95, Math.abs(a)), stop = 1.52 + 0.012 * back, foot = neckPoint(a, stop), h = Math.min(1, u / 0.55); to = smooth(0, 1, h);
      if (h < 1) { const D = foot.clone().sub(start), c = h * h * (3 - 2 * h), e = h * (1 - h) ** 2, g = h * h * (h - 1), T = neckPoint(a, stop - 0.004).sub(foot).multiplyScalar(-D.y / 0.004), sink = Math.max(2, 0.05 / Math.hypot(D.x, D.z)), O = new THREE.Vector3(D.x * sink, D.y * 0.1, D.z * sink).lerp(lean.multiplyScalar(D.length()), back); q.copy(start).addScaledVector(D, c).addScaledVector(O, e).addScaledVector(T, g); }
      else q.copy(neckPoint(a, mix(stop, 1.45, (u - 0.55) / 0.45)));
      down = smooth(1.5, 1.455, q.y); q.sub(HEAD);
    }
    const s = Math.abs(q.x), y = q.y, f = smooth(0.1, 0.6, -d.z), n = noise(d.x * 0.5 + 0.5, d.y * 0.5 + 0.5, 61) - 0.5, h = shave(d) * (1 - to), w = smooth(0.031, 0.024, s) * f * +(j <= V);
    k.copy(SKIN).multiplyScalar(1 + n * 0.05); tint(0xb0654c, f * (bell(s - 0.045, 0.016) * bell(y + 0.018, 0.014) + bell(s, 0.014) * bell(y + 0.028, 0.009)) * 0.3);
    tint(0x774a37, f * bell(s - 0.033, 0.015) * bell(y - 0.008, 0.009) * 0.45); tint(0x6b4635, smooth(-0.045, -0.07, y) * smooth(-0.4, 0.2, -d.z) * (0.12 + n * 0.1)); // occhiaie, ombra di barba
    tint(0x3a1a12, f * bell(s - 0.0062, 0.0026) * bell(y + 0.0375, 0.0013) * 0.8); tint(LIP, w * smooth(-0.049 - 0.0015 * bell(s, 0.0035) - s * 0.08, -0.051 - 0.0015 * bell(s, 0.0035) - s * 0.08, y) * smooth(-0.076 + s * s * 14, -0.0725 + s * s * 14, y) * 0.85); tint(0x2a0f0d, w * mouth(s, y) * 0.75);
    tint(BROW, f * smooth(0.01, 0.015, s) * smooth(0.057, 0.05, s) * bell(y - brow(s), 0.0038) * 0.75); tint(HAIR, h * (0.8 + n * 0.3)); k.multiplyScalar(1 - 0.6 * smooth(0.4, 0.62, h));
    pos.push(q.x + HEAD.x, q.y + HEAD.y, q.z + HEAD.z); col.push(k.r, k.g, k.b); rm.push(mix(0.6, 0.4, w * bell(y + 0.063, 0.012)) + h * 0.3, 0);
    bone.push(...(down ? [NAMES.indexOf('neck'), NAMES.indexOf('chest')] : [NAMES.indexOf('head'), NAMES.indexOf('neck')]), 0, 0); weight.push(...(down ? [1 - down, down] : [1 - to, to]), 0, 0);
    if (i < U && j < V + N) { const m = j * (U + 1) + i, o = m + U + 1; idx.push(m, m + 1, o, m + 1, o + 1, o); }
  }
  const g = new THREE.BufferGeometry(); g.setIndex(idx); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('aRM', new THREE.Float32BufferAttribute(rm, 2)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bone, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4)); g.computeVertexNormals();
  const no = g.getAttribute('normal'); for (let j = 0; j <= V + N; j++) { const a = j * (U + 1), v = new THREE.Vector3().fromBufferAttribute(no, a).add(new THREE.Vector3().fromBufferAttribute(no, a + U)).normalize(); for (const i of [a, a + U]) no.setXYZ(i, v.x, v.y, v.z); }
  return g;
}
const ball = (r: readonly [number, number, number], x: number, y: number, z: number, c: number, rough: number, metal = 0) => coat(new THREE.SphereGeometry(1, 22, 15).scale(...r).translate(x, y, z), c, rough, metal);
/** Occhi con palpebre a mandorla, orecchie e orecchini a bottone. */
function face() {
  const parts: THREE.BufferGeometry[] = [];
  for (const k of [-1, 1]) {
    const e = new THREE.Vector3(k * 0.0333, HEAD.y + 0.0085, HEAD.z - 0.0705), eye = coat(new THREE.SphereGeometry(0.0122, 56, 64, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).scale(1.06, 1, 1), 0xffffff, 0.12), at = eye.getAttribute('position'), tone = eye.getAttribute('color'), q = new THREE.Color();
    // iride nocciola-verde con bordo scuro e raggi; il bianco si scurisce sotto la palpebra e verso gli angoli
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), y = at.getY(i) - 0.0002, o = Math.hypot(x, y), rays = 0.85 + 0.3 * noise(Math.atan2(y, x) / 6.2832 + 0.5, 0.3, 40);
      q.set(0xb9ada3).multiplyScalar((1 - 0.5 * smooth(0.0005, 0.0042, y)) * (1 - 0.45 * smooth(0.006, 0.0122, Math.abs(x)))); q.lerp(new THREE.Color(0x4d5a3c).lerp(new THREE.Color(0x7a5a34), smooth(0.0042, 0.0022, o)).multiplyScalar(rays * (1 - 0.35 * smooth(0, 0.004, y))), smooth(0.0063, 0.0058, o)); q.lerp(new THREE.Color(0x1a1812), bell(o - 0.0059, 0.0004) * 0.8); q.lerp(new THREE.Color(0x030303), smooth(0.0026, 0.0022, o)); q.lerp(new THREE.Color(0xa87059), smooth(0.0092, 0.0106, k * x)); tone.setXYZ(i, q.r, q.g, q.b);
    }
    parts.push(eye.translate(e.x, e.y, e.z));
    for (const up of [1, -1]) {
      const p: number[] = [], c: number[] = [], id: number[] = [], N = 34, R = 10, lid = SKIN.clone().lerp(new THREE.Color(0x774a37), 0.34), lash = new THREE.Color(up > 0 ? 0x130b08 : 0x8a5a48);
      for (let j = 0; j <= R; j++) for (let i = 0; i <= N; i++) {
        const u = i / N * 2 - 1, x = u * 0.0143, edge = up * (up > 0 ? 0.0039 : 0.0036) * Math.max(0, 1 - Math.abs(u) ** 2.2) - u * k * 0.0004, y = edge + up * (Math.max(0, j - 1) / (R - 1)) * (up > 0 ? 0.0085 : 0.006), z = Math.sqrt(Math.max(0, 1 - (x / 0.0186) ** 2 - (y / 0.0138) ** 2));
        p.push(e.x + x, e.y + y, e.z - z * (j ? 0.0142 : 0.0122) - 0.0006 + 0.0028 * (j / R) ** 2); const q = lid.clone().lerp(lash, j < 2 ? 1 : up > 0 ? 0.3 * bell(j - 6, 1) : 0); c.push(q.r, q.g, q.b);
        if (i < N && j < R) { const a = j * (N + 1) + i, b = a + N + 1; id.push(...(up > 0 ? [a, b, a + 1, a + 1, b, b + 1] : [a, a + 1, b, a + 1, b + 1, b])); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(id); g.computeVertexNormals(); g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('aRM', new THREE.Float32BufferAttribute(c.slice(0, c.length / 3 * 2).map((_, i) => i % 2 ? 0 : 0.5), 2)); parts.push(g.toNonIndexed());
    }
    const ear = new THREE.TorusGeometry(0.02, 0.0052, 8, 26, 5.6).rotateZ(-1.23).scale(0.72, 1.25, 1.1).rotateY(k * (Math.PI / 2 + 0.38)).rotateX(-0.16).translate(k * 0.0755, HEAD.y - 0.004, HEAD.z + 0.008);
    parts.push(coat(ear, 0xc0866a, 0.55), ball([0.006, 0.021, 0.013], k * 0.0715, HEAD.y - 0.004, HEAD.z + 0.007, 0xa66d53, 0.6), ball([0.0058, 0.009, 0.0105], k * 0.0738, HEAD.y - 0.0258, HEAD.z + 0.0035, 0xc0866a, 0.55));
    parts.push(ball([0.003, 0.0044, 0.0044], k * 0.0792, HEAD.y - 0.0285, HEAD.z - 0.0015, 0xd9dade, 0.16, 1), ball([0.0022, 0.0029, 0.0029], k * 0.0814, HEAD.y - 0.0285, HEAD.z - 0.0018, 0x23262b, 0.05, 0.6));
  }
  return parts;
}
/** Capelli: lati corti e sfumati, sopra ciuffi spettinati pettinati in avanti che cadono sulla fronte; poi le sopracciglia. */
function hair(fine: boolean) {
  const r = random(21), pos: number[] = [], nor: number[] = [], col: number[] = [], d = new THREE.Vector3(), c = new THREE.Color(), j = () => r() - 0.5;
  const strand = (p: THREE.Vector3, n: THREE.Vector3, comb: THREE.Vector3, len: number, w: number, tone: THREE.Color, k: number) => { const s = new THREE.Vector3().crossVectors(comb, n).normalize().multiplyScalar(w); for (const v of [p.clone().sub(s), p.clone().add(s), p.clone().addScaledVector(comb, len)]) { pos.push(...v.toArray()); nor.push(...n.toArray()); c.copy(tone).multiplyScalar(k); col.push(c.r, c.g, c.b); } };
  for (let i = 0, N = fine ? 26000 : 6000; i < N; i++) {
    const y = 1 - ((i + 0.5) / N) * 1.4, a = i * 2.399963, m = Math.sqrt(Math.max(0, 1 - y * y)); d.set(Math.cos(a) * m + j() * 0.02, y, Math.sin(a) * m + j() * 0.02).normalize();
    const h = shave(d); if (h < 0.06 + r() * 0.5) continue;
    const n = d.clone().multiply(new THREE.Vector3(1.25, 0.95, 1)).normalize(), comb = new THREE.Vector3(j() * 0.7, -0.5 * (1 - d.y), -0.55 + j() * 0.5).addScaledVector(n, 1.1).normalize();
    strand(headPoint(d).add(HEAD), n, comb, 0.001 + h * 0.0042, fine ? 0.00042 : 0.00085, HAIR, 0.7 + r() * 1.1);
  }
  // ogni ciuffo ha una punta propria, verso cui convergono le ciocche vicine
  const lie = (v: THREE.Vector3, turn: number, high: number) => { const c = Math.cos(turn), s = Math.sin(turn), o = new THREE.Vector3(v.x, Math.max(v.z < 0 ? 0.41 * smooth(0, -0.35, v.z) : -1, v.y * c + v.z * s), v.z * c - v.y * s).normalize(); return headPoint(o).add(HEAD).addScaledVector(o, high); };
  const spread = (i: number, n: number, low: number) => { const y = 1 - ((i + 0.5) / n) * (1 - low), a = i * 2.399963, m = Math.sqrt(1 - y * y); return new THREE.Vector3(Math.cos(a) * m, y, Math.sin(a) * m); };
  const tufts = Array.from({ length: 170 }, (_, i) => { const v = spread(i, 170, 0.24), full = smooth(0.36, 0.78, v.y), twist = v.clone(); twist.x += j() * 0.34; return { v, full, tip: lie(twist.normalize(), mix(-0.26, 0.44, smooth(0.7, 0.05, v.z)) * mix(0.45, 1, full) * (0.8 + r() * 0.45), mix(0.003, 0.011 + r() * 0.015, full)), tone: 0.75 + r() * 0.6 }; });
  const locks = fine ? 8500 : 3000, bits = fine ? 5 : 3;
  for (let i = 0; i < locks; i++) {
    const v = spread(i, locks, 0.26); if (shave(v) < 0.42 + 0.25 * r()) continue;
    const near = tufts.reduce((a, b) => (b.v.distanceToSquared(v) < a.v.distanceToSquared(v) ? b : a)), root = headPoint(v).add(HEAD), tip = near.tip.clone().add(new THREE.Vector3(j(), j(), j()).multiplyScalar(0.011)).lerp(root, r() * 0.35); if (tip.distanceTo(root) > 0.055) continue;
    const mid = root.clone().lerp(tip, 0.45).addScaledVector(v, mix(0.003, 0.017, near.full) * (0.7 + r() * 0.6)), side = new THREE.Vector3().crossVectors(tip.clone().sub(root), v).normalize(), w = (0.0009 + r() * 0.0006) * (fine ? 1 : 1.75), tone = near.tone * (0.8 + r() * 0.45), at = (u: number) => root.clone().multiplyScalar((1 - u) ** 2).addScaledVector(mid, 2 * u * (1 - u)).addScaledVector(tip, u * u);
    for (let s = 0; s < bits; s++) { const u = s / bits, e = (s + 1) / bits, p = at(u), q = at(e), a = side.clone().multiplyScalar(w * (1 - u ** 3)), b = side.clone().multiplyScalar(w * (1 - e ** 3)), n = v.clone().addScaledVector(q.clone().sub(p).normalize(), 0.35).addScaledVector(side, j() * 0.5).normalize();
      for (const [o, l] of [[p.clone().sub(a), u], [p.clone().add(a), u], [q.clone().sub(b), e], [p.clone().add(a), u], [q.clone().add(b), e], [q.clone().sub(b), e]] as const) { pos.push(...o.toArray()); nor.push(...n.toArray()); c.copy(HAIR).multiplyScalar(tone * (0.5 + l * 0.85)); col.push(c.r, c.g, c.b); } }
  }
  for (const k of [-1, 1]) for (let i = 0; i < 70; i++) { const u = (i / 69) * 1.9 - 0.95, x = u * 0.0143, y = 0.0039 * (1 - Math.abs(u) ** 2.2) - u * k * 0.0004, z = 0.0142 * Math.sqrt(Math.max(0, 1 - (x / 0.0186) ** 2 - (y / 0.0138) ** 2)); strand(new THREE.Vector3(k * 0.0333 + x, HEAD.y + 0.0085 + y, HEAD.z - 0.0711 - z), new THREE.Vector3(0, 0.4, -1).normalize(), new THREE.Vector3(u * 0.7, 0.55, -1).normalize(), 0.0036, 0.00022, BROW, 0.4); }
  for (const k of [-1, 1]) for (let i = 0; i < 520; i++) { const t = r(), x = mix(0.0115, 0.056, t), n = new THREE.Vector3(k * t * 0.7, 0.15, -1).normalize(), p = onFace(k * x, brow(x) + j() * 0.0096 * smooth(1.05, 0.5, t) * smooth(-0.12, 0.28, t)); strand(p.add(HEAD), n, new THREE.Vector3(k, 0.55 - t * 0.95 + j() * 0.3, -0.1).normalize(), 0.0055, 0.00045, BROW, 0.7 + r() * 0.6); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Mano rilassata: palmo, quattro dita leggermente piegate e pollice. */
function hand(k: number) {
  const parts = [tube([{ y: 0.03, rx: 0.02, rz: 0.026 }, { y: 0, rx: 0.02, rz: 0.029 }, { y: -0.035, rx: 0.017, rz: 0.038, n: 2.4 }, { y: -0.075, rx: 0.014, rz: 0.041, n: 2.6 }, { y: -0.092, rx: 0.011, rz: 0.038, n: 2.4 }], 18, 14)];
  const finger = (z: number, y: number, len: number, r: number, bend: number, out = 0) => { const p = [new THREE.Vector3(0, y + 0.012, z)]; let a = 0.08; for (const s of [0.45, 0.32, 0.25]) { const q = p[p.length - 1]; p.push(new THREE.Vector3(q.x - k * Math.sin(a) * len * s, q.y - Math.cos(a) * len * s, q.z + out * len * s)); a += bend; } parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p), 10, r, 9), new THREE.SphereGeometry(r, 9, 7).translate(p[3].x, p[3].y, p[3].z)); };
  finger(-0.029, -0.084, 0.07, 0.0082, 0.32); finger(-0.0095, -0.088, 0.078, 0.0085, 0.36); finger(0.0095, -0.087, 0.073, 0.0082, 0.4); finger(0.0275, -0.08, 0.059, 0.0073, 0.44); finger(-0.032, -0.024, 0.075, 0.0098, 0.16, -0.3);
  const p = at(k < 0 ? 'hand0' : 'hand1'); return mergeGeometries(parts.map((g) => coat(g, 0xbd8264, 0.55)))!.translate(p.x, p.y, p.z);
}
/** Scarpa da ginnastica: tomaia in pelle bianca, suola in gomma, lacci e linguetta. */
function shoe(k: number) {
  const x = at(k < 0 ? 'foot0' : 'foot1').x, lay = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2); // l'asse del tubo diventa quello del piede, punta in avanti
  const sole = (y: number, h: number, grow: number, c: number) => coat(lay(tube([{ y: 0.182 + grow, rx: 0.018, rz: h, z: y }, { y: 0.165 + grow, rx: 0.034, rz: h, z: y }, { y: 0.11, rx: 0.047 + grow, rz: h, z: y }, { y: 0.03, rx: 0.041 + grow, rz: h, z: y }, { y: -0.05, rx: 0.036 + grow, rz: h, z: y }, { y: -0.092 - grow, rx: 0.03, rz: h, z: y }, { y: -0.1 - grow, rx: 0.016, rz: h, z: y }].map((r) => ({ ...r, n: 3.4 }) as Ring), 30, 26)), c, 0.8);
  const upper = lay(tube([{ y: 0.178, rx: 0.012, rz: 0.01, z: 0.036 }, { y: 0.165, rx: 0.031, rz: 0.024, z: 0.042 }, { y: 0.12, rx: 0.044, rz: 0.033, z: 0.05 }, { y: 0.06, rx: 0.041, rz: 0.044, z: 0.06 }, { y: 0.02, rx: 0.037, rz: 0.056, z: 0.072 }, { y: -0.03, rx: 0.037, rz: 0.062, z: 0.079 }, { y: -0.07, rx: 0.034, rz: 0.058, z: 0.077 }, { y: -0.093, rx: 0.018, rz: 0.044, z: 0.068 }].map((r) => ({ ...r, n: 2.3 }) as Ring), 30, 30));
  const parts = [coat(upper, 0xeceae4, 0.42), sole(0.017, 0.017, 0.003, 0xf4f2ec), sole(0.004, 0.005, 0.004, 0x9c7a55), coat(new THREE.BoxGeometry(0.03, 0.03, 0.008).translate(0, 0.108, 0.085), 0x1c1c1e, 0.5)];
  for (let i = 0; i < 5; i++) parts.push(coat(new THREE.CapsuleGeometry(0.0032, 0.036, 3, 6).rotateZ(Math.PI / 2).rotateY((i % 2 ? 1 : -1) * 0.22).translate(0, 0.0905 + i * 0.0088, -0.092 + i * 0.0165), 0xfafaf6, 0.85));
  return mergeGeometries(parts)!.translate(x, 0, 0.012);
}

/** Testa e capelli costano mezzo secondo di calcolo: chi cammina e chi guida usano le stesse forme. */
const SHAPES = new Map<string, THREE.BufferGeometry>();
const once = (key: string, make: () => THREE.BufferGeometry) => { let g = SHAPES.get(key); if (!g) SHAPES.set(key, g = make()); return g; };

export class Figure {
  private readonly close: THREE.Object3D[] = [];
  private readonly away: THREE.Object3D[] = [];
  readonly g = new THREE.Group();
  /** Corpo senza il gruppo esterno: rotazioni e quota della posa. */
  readonly bones = Object.fromEntries(NAMES.map((n) => { const b = new THREE.Bone(); b.name = n; b.rotation.order = 'YXZ'; return [n, b]; })) as Record<Name, THREE.Bone>;

  constructor() {
    const { bones: b, g } = this, F = fabrics(), M = coated();
    for (const n of NAMES) { const p = PARENT[n]; b[n].position.copy(at(n)).sub(p ? at(p) : new THREE.Vector3()); if (p) b[p].add(b[n]); else g.add(b[n]); }
    g.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(NAMES.map((n) => b[n]));
    const cloth = (geo: THREE.BufferGeometry, m: THREE.Material) => { const o = new THREE.SkinnedMesh(geo, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; g.add(o); o.bind(skeleton, new THREE.Matrix4()); return o; };
    const fixed = (n: Name, geo: THREE.BufferGeometry, m: THREE.Material, cast = true) => { const p = at(n); if (!geo.userData.placed) { geo.translate(-p.x, -p.y, -p.z); geo.userData.placed = true; } const o = new THREE.Mesh(geo, m); o.castShadow = cast; o.receiveShadow = true; b[n].add(o); return o; };

    // maglietta aderente: spalle larghe, petto pieno, pieghe in vita
    const folds = (a: number, y: number, k: number) => 1 + k * (Math.sin(y * 105 + Math.sin(a * 2) * 2.2) * 0.6 + Math.sin(y * 61 + a * 3) * 0.4);
    const trunk = tube([{ y: 1.486, rx: 0.08, rz: 0.064, z: 0.024 }, { y: 1.483, rx: 0.095, rz: 0.072, z: 0.022 }, { y: 1.471, rx: 0.136, rz: 0.084, z: 0.018, n: 2.1 }, { y: 1.447, rx: 0.182, rz: 0.098, z: 0.014, n: 2.2 }, { y: 1.41, rx: 0.2, rz: 0.112, z: 0.012, n: 2.3 }, { y: 1.36, rx: 0.19, rz: 0.124, z: 0.008, n: 2.5 }, { y: 1.27, rx: 0.184, rz: 0.13, z: 0.006, n: 2.4 }, { y: 1.17, rx: 0.164, rz: 0.12, z: 0.004, n: 2.3 }, { y: 1.07, rx: 0.162, rz: 0.118, z: 0.002, n: 2.3 }, { y: 1.0, rx: 0.174, rz: 0.124, z: 0.002, n: 2.3 }, { y: 0.972, rx: 0.17, rz: 0.12, z: 0.002, n: 2.3 }], 56, 64,
      (a, v) => folds(a, v * 0.55, 0.012 * smooth(0.45, 0.85, v)) + 0.045 * bell(Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) - 0.55, 0.3) * bell(v - 0.42, 0.1) - 0.02 * bell(Math.sin(a), 0.14) * +(Math.cos(a) < 0) * bell(v - 0.45, 0.2));
    cloth(rig(trunk, [['chest', 9, 0], ['spine', 1.2, 0.07], ['hips', 1.05, 0.06]]), F.shirt);
    for (const [k, s] of [[-1, 0], [1, 1]] as const) {
      const [A, E, W] = [at(`arm${s}`), at(`fore${s}`), at(`hand${s}`)], tag = <T extends string>(n: T) => `${n}${s}` as const;
      cloth(rig(tube([{ y: 1.449, x: A.x - k * 0.045, z: A.z, rx: 0.012, rz: 0.02 }, { y: 1.445, x: A.x - k * 0.034, z: A.z, rx: 0.03, rz: 0.038 }, { y: 1.43, x: A.x - k * 0.014, z: A.z, rx: 0.049, rz: 0.055 }, { y: 1.4, x: A.x + k * 0.002, z: A.z, rx: 0.06, rz: 0.064 }, { y: 1.35, x: A.x + k * 0.013, z: A.z, rx: 0.061, rz: 0.069 }, { y: 1.235, x: mix(A.x, E.x, 0.62), z: 0.018, rx: 0.06, rz: 0.066 }, { y: 1.233, x: mix(A.x, E.x, 0.62), z: 0.018, rx: 0.053, rz: 0.059 }], 34, 34, (a, v) => folds(a, v * 0.3, 0.014)), [['chest', 9, 0], [tag('arm'), 1.43, 0.05]]), F.sleeve);
      // braccio nudo: bicipite, gomito, avambraccio, polso
      cloth(rig(coat(tube([{ y: 1.36, x: A.x + k * 0.01, z: A.z, rx: 0.048, rz: 0.054 }, { y: 1.27, x: mix(A.x, E.x, 0.5), z: 0.014, rx: 0.05, rz: 0.058 }, { y: 1.2, x: mix(A.x, E.x, 0.8), z: 0.018, rx: 0.044, rz: 0.049 }, { y: E.y, x: E.x, z: E.z, rx: 0.04, rz: 0.042 }, { y: 1.08, x: mix(E.x, W.x, 0.25), z: 0.016, rx: 0.042, rz: 0.048 }, { y: 1.0, x: mix(E.x, W.x, 0.55), z: 0.012, rx: 0.034, rz: 0.04 }, { y: 0.925, x: W.x, z: 0.009, rx: 0.023, rz: 0.03 }, { y: 0.885, x: W.x, z: 0.008, rx: 0.02, rz: 0.027 }], 28, 48), 0xbf8466, 0.52), [[tag('arm'), 9, 0], [tag('fore'), E.y, 0.055]]), M);
      fixed(tag('hand'), hand(k), M); fixed(tag('foot'), shoe(k), M);
      // jeans: coscia piena, ginocchio segnato, orlo che si appoggia sulla scarpa
      const [T, K, P] = [at(`thigh${s}`), at(`shin${s}`), at(`foot${s}`)];
      cloth(rig(tube([{ y: 1.0, x: k * 0.066, z: 0.004, rx: 0.06, rz: 0.085 }, { y: 0.95, x: k * 0.082, z: 0.006, rx: 0.084, rz: 0.112 }, { y: 0.88, x: T.x, z: 0.006, rx: 0.091, rz: 0.112 }, { y: 0.76, x: T.x + k * 0.004, z: 0, rx: 0.085, rz: 0.098 }, { y: 0.62, x: mix(T.x, K.x, 0.8), z: -0.003, rx: 0.071, rz: 0.08 }, { y: K.y, x: K.x, z: 0, rx: 0.062, rz: 0.069 }, { y: 0.38, x: K.x, z: 0.012, rx: 0.061, rz: 0.069 }, { y: 0.22, x: P.x, z: 0.014, rx: 0.053, rz: 0.06 }, { y: 0.1, x: P.x, z: 0.012, rx: 0.053, rz: 0.062 }, { y: 0.078, x: P.x, z: 0.012, rx: 0.054, rz: 0.063 }], 36, 84,
        (a, v) => folds(a, v * 0.95, 0.024 * bell(v - 0.54, 0.05) + 0.045 * bell(v - 0.93, 0.05) + 0.013 * bell(v - 0.18, 0.08)) + 0.05 * +(Math.cos(a) < 0) * bell(v - 0.14, 0.07) * -Math.cos(a), false), [['hips', 9, 0], [tag('thigh'), 0.915, 0.055], [tag('shin'), K.y, 0.055]]), F.jeans);
    }
    cloth(rig(tube([{ y: 1.01, rx: 0.148, rz: 0.106, n: 2.3 }, { y: 0.96, rx: 0.16, rz: 0.114, z: 0.004, n: 2.3 }, { y: 0.9, rx: 0.168, rz: 0.116, z: 0.006, n: 2.4 }, { y: 0.85, rx: 0.155, rz: 0.1, z: 0.006, n: 2.4 }, { y: 0.815, rx: 0.06, rz: 0.05, n: 2 }], 44, 20), [['hips', 9, 0]]), F.jeans);
    // girocollo a coste, collo robusto e testa
    cloth(rig(new THREE.TorusGeometry(0.0785, 0.006, 12, 56).scale(1.03, 0.98, 1.7).rotateX(Math.PI / 2 - 0.17).translate(0, 1.477, 0.016), [['chest', 9, 0]]), F.rib);
    // testa e capelli in due versioni: quella fitta serve solo a pochi passi dal viso
    const fine = cloth(once('testa', () => headGeometry(true)), M), light = cloth(once('testa da lontano', () => headGeometry(false)), M); fine.castShadow = false; this.close.push(fine); this.away.push(light); fixed('head', once('viso', () => mergeGeometries(face())!), M);
    const strands = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide });
    // le ciocche prendono la luce allo stesso modo sui due lati
    strands.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;'); };
    this.close.push(fixed('head', once('capelli', () => hair(true)), strands, false)); this.away.push(fixed('head', once('capelli da lontano', () => hair(false)), strands, false));
    // ombra dalle facce verso il sole: con quelle opposte, le suole, il contatto col suolo si perde
    g.traverse((o) => { if (o instanceof THREE.Mesh && o.castShadow) (o.material as THREE.Material).shadowSide = THREE.DoubleSide; });
    this.detail(9);
  }

  /** Sceglie la versione di testa e capelli secondo la distanza della telecamera, in metri. */
  detail(d: number) { for (const o of this.close) o.visible = d < 1.8; for (const o of this.away) o.visible = d >= 1.8; }

  reset() { for (const n of NAMES) this.bones[n].rotation.set(0, 0, 0); this.bones.hips.position.copy(at('hips')); }
  /** Quota del punto piu' basso delle scarpe rispetto al gruppo. */
  lowest() {
    this.bones.hips.updateWorldMatrix(true, true); const inv = this.g.matrixWorld.clone().invert(), v = new THREE.Vector3(); let low = 9;
    for (const s of [0, 1] as const) for (const z of [-0.165, 0.112]) low = Math.min(low, v.set(0, -at('foot0').y, z - at('foot0').z).applyMatrix4(this.bones[`foot${s}`].matrixWorld).applyMatrix4(inv).y);
    return low;
  }
}
export const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
