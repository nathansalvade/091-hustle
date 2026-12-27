import * as THREE from 'three';

/** Strumenti per modellare nel codice carrozzerie e personaggio, senza modelli esterni. */
export type Key = readonly [number, number];
export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const bell = (x: number, s: number) => Math.exp(-(x * x) / (2 * s * s));

/** Curva che passa per i punti senza oscillare fra l'uno e l'altro (Hermite monotona). */
export function curve(keys: readonly Key[]) {
  const n = keys.length, x = keys.map((k) => k[0]), y = keys.map((k) => k[1]), d: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return (v: number) => {
    if (v <= x[0]) return y[0];
    if (v >= x[n - 1]) return y[n - 1];
    let i = 0; while (v > x[i + 1]) i++;
    const h = x[i + 1] - x[i], t = (v - x[i]) / h, u = t * t, w = u * t;
    return (2 * w - 3 * u + 1) * y[i] + (w - 2 * u + t) * h * m[i] + (3 * u - 2 * w) * y[i + 1] + (w - u) * h * m[i + 1];
  };
}

/** Curva periodica in [0, 1). */
export function cycle(keys: readonly Key[]) {
  const n = keys.length, all = [...[-2, -1].map((i) => [keys[n + i][0] - 1, keys[n + i][1]] as Key), ...keys, ...[0, 1].map((i) => [keys[i][0] + 1, keys[i][1]] as Key)], f = curve(all);
  return (v: number) => f(v - Math.floor(v));
}

/** Attenua i cambi di curvatura: i riflessi sulla vernice scorrono senza spezzarsi. */
export const soften = (f: (v: number) => number, r: number) => (v: number) => { let s = 0; for (let i = -4; i <= 4; i++) s += f(v + (i / 4) * r); return s / 9; };

export interface Ring { y: number; x?: number; z?: number; rx: number; rz: number; /** 2 = ellisse, oltre = piu' squadrata */ n?: number }

/** Tubo ad anelli orizzontali, dall'alto in basso. `mod(a, v)` corregge il raggio: a = 0 davanti (-z), v da 0 a 1. */
export function tube(keys: Ring[], seg: number, rows: number, mod: (a: number, v: number) => number = () => 1, caps = true) {
  const at = keys.map((_, i) => i / (keys.length - 1)), of = (k: 'y' | 'x' | 'z' | 'rx' | 'rz' | 'n', def = 0) => curve(keys.map((r, i) => [at[i], r[k] ?? def]));
  const f = { y: of('y'), x: of('x'), z: of('z'), rx: of('rx'), rz: of('rz'), n: of('n', 2) };
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], w = seg + 1;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows, e = 2 / f.n(v);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2, s = Math.sin(a), c = Math.cos(a), k = mod(a, v);
      pos.push(f.x(v) + Math.sign(s) * Math.abs(s) ** e * f.rx(v) * k, f.y(v), f.z(v) - Math.sign(c) * Math.abs(c) ** e * f.rz(v) * k);
      uv.push(i / seg, 1 - v);
    }
  }
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const a = j * w + i, b = a + w; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  if (caps) for (const [v, j] of [[0, 0], [1, rows]] as const) {
    const c = pos.length / 3; pos.push(f.x(v), f.y(v), f.z(v)); uv.push(0.5, 1 - v);
    for (let i = 0; i < seg; i++) { const a = j * w + i; if (j) idx.push(c, a, a + 1); else idx.push(c, a + 1, a); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  g.computeVertexNormals();
  // la cucitura dove l'anello si chiude non deve vedersi
  const no = g.getAttribute('normal');
  for (let j = 0; j <= rows; j++) { const a = j * w, b = a + seg, v = new THREE.Vector3().fromBufferAttribute(no, a).add(new THREE.Vector3().fromBufferAttribute(no, b)).normalize(); no.setXYZ(a, v.x, v.y, v.z); no.setXYZ(b, v.x, v.y, v.z); }
  return g;
}

/** Colore, ruvidita' e metallo per vertice: pezzi di materiali diversi in una sola maglia. */
export function coat(g: THREE.BufferGeometry, color: number, rough = 0.6, metal = 0) {
  const o = g.index ? g.toNonIndexed() : g, n = o.getAttribute('position').count, c = new THREE.Color(color), a = new Float32Array(n * 3), m = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { a.set([c.r, c.g, c.b], i * 3); m.set([rough, metal], i * 2); }
  for (const k of Object.keys(o.attributes)) if (!['position', 'normal'].includes(k)) o.deleteAttribute(k);
  o.setAttribute('color', new THREE.BufferAttribute(a, 3)); o.setAttribute('aRM', new THREE.BufferAttribute(m, 2));
  return o;
}
export function coated(extra: THREE.MeshStandardMaterialParameters = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...extra });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aRM; varying vec2 vRM;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM=aRM;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vRM;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vRM.x;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vRM.y;');
  };
  return m;
}

/** Mappa delle normali ripetibile da un rilievo h(u, v) in [0, 1). */
export function relief(n: number, h: (u: number, v: number) => number, k: number) {
  const a = new Float32Array(n * n), d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) a[y * n + x] = h(x / n, y / n);
  const g = (x: number, y: number) => a[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (g(x - 1, y) - g(x + 1, y)) * k, dy = (g(x, y - 1) - g(x, y + 1)) * k, l = Math.hypot(dx, dy, 1);
    d.set([(dx / l * 0.5 + 0.5) * 255, (dy / l * 0.5 + 0.5) * 255, (1 / l * 0.5 + 0.5) * 255, 255], (y * n + x) * 4);
  }
  return finish(new THREE.DataTexture(d, n, n));
}
/** Immagine calcolata punto per punto; f restituisce rosso, verde e blu da 0 a 255. */
export function picture(w: number, h: number, f: (u: number, v: number) => readonly number[]) {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = f((x + 0.5) / w, (y + 0.5) / h); for (let i = 0; i < 3; i++) d[(y * w + x) * 4 + i] = clamp(c[i], 0, 255); d[(y * w + x) * 4 + 3] = 255; }
  const t = finish(new THREE.DataTexture(d, w, h)); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function finish(t: THREE.DataTexture) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
