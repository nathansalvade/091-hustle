import * as THREE from 'three';

/** Texture di dettaglio generate all'avvio, condivise da terreno e muri. Tutte ripetibili. */
export interface Detail { grain: THREE.DataTexture; normal: THREE.DataTexture; water: THREE.DataTexture }

export function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueNoise(n: number, cells: number, seed: number) {
  const r = random(seed), g = Float32Array.from({ length: cells * cells }, () => r());
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const fx = (x / n) * cells, fy = (y / n) * cells, ix = Math.floor(fx), iy = Math.floor(fy);
    let u = fx - ix, v = fy - iy;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
    const a = g[iy * cells + ix], b = g[iy * cells + ((ix + 1) % cells)];
    const c = g[((iy + 1) % cells) * cells + ix], d = g[((iy + 1) % cells) * cells + ((ix + 1) % cells)];
    out[y * n + x] = (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
  }
  return out;
}

function data(n: number, a: Uint8Array) {
  const t = new THREE.DataTexture(a, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function normalFrom(n: number, h: Float32Array, k: number, extra?: Float32Array) {
  const o = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const dx = (h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) * k;
    const dy = (h[((y + 1) % n) * n + x] - h[((y + n - 1) % n) * n + x]) * k;
    const l = 1 / Math.hypot(dx, dy, 1), i = (y * n + x) * 4;
    o[i] = (-dx * l * 0.5 + 0.5) * 255; o[i + 1] = (-dy * l * 0.5 + 0.5) * 255; o[i + 2] = l * 255;
    o[i + 3] = (extra ? extra[y * n + x] : h[y * n + x]) * 255;
  }
  return data(n, o);
}

export function makeDetail(): Detail {
  const n = 512, k = 22, r = random(11);
  const px = new Float32Array(k * k), py = new Float32Array(k * k), tone = new Float32Array(k * k);
  for (let i = 0; i < k * k; i++) { px[i] = r(); py[i] = r(); tone[i] = r(); }
  const stone = new Float32Array(n * n), id = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const fx = (x / n) * k, fy = (y / n) * k, cx = Math.floor(fx), cy = Math.floor(fy);
    let d1 = 9, d2 = 9, t = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const q = ((cy + j + k) % k) * k + ((cx + i + k) % k);
      const d = Math.hypot(cx + i + 0.15 + px[q] * 0.7 - fx, cy + j + 0.15 + py[q] * 0.7 - fy);
      if (d < d1) { d2 = d1; d1 = d; t = tone[q]; } else if (d < d2) d2 = d;
    }
    const e = Math.min(1, Math.max(0, (d2 - d1) * 2.6));
    stone[y * n + x] = Math.sqrt(e) * (0.86 + 0.14 * t);
    id[y * n + x] = t;
  }
  const n1 = valueNoise(n, 128, 1), n2 = valueNoise(n, 256, 2), n3 = valueNoise(n, 32, 3), n4 = valueNoise(n, 8, 4), fine = random(5);
  const g = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    g[i * 4] = 255 * Math.min(1, 0.36 + 0.16 * n1[i] + 0.12 * n2[i] + 0.12 * fine() + 0.1 * n3[i]);
    g[i * 4 + 1] = 255 * Math.min(1, (0.16 + 0.84 * stone[i]) * (0.55 + 0.4 * id[i]));
    g[i * 4 + 2] = 255 * Math.min(1, 0.16 + 0.3 * n1[i] + 0.34 * n2[i] * fine() + 0.22 * n3[i]);
    g[i * 4 + 3] = 255 * (n4[i] * 0.6 + n3[i] * 0.4);
  }
  const w = new Float32Array(n * n), w1 = valueNoise(n, 12, 7), w2 = valueNoise(n, 29, 8), w3 = valueNoise(n, 61, 9);
  for (let i = 0; i < n * n; i++) w[i] = w1[i] * 0.55 + w2[i] * 0.3 + w3[i] * 0.15;
  return { grain: data(n, g), normal: normalFrom(n, stone, 2.2), water: normalFrom(n, w, 9) };
}
