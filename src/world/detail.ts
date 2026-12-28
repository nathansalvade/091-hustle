import * as THREE from 'three';

/** Texture di dettaglio generate all'avvio, condivise da terreno e muri. Tutte ripetibili. */
export interface Detail { grain: THREE.DataTexture; normal: THREE.DataTexture; water: THREE.DataTexture; road: THREE.DataTexture; turf: THREE.Texture }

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

/** Asfalto: r graniglia, g crepe e giunti di bitume, b chiazze. Ripetibile. */
function roadTexture() {
  const n = 1024, r = random(21), c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#000'; g.fillRect(0, 0, n, n); g.lineCap = 'round';
  // ogni crepa si ridisegna sui bordi opposti, cosi' la texture si ripete senza tagli
  const crack = (x: number, y: number, a: number, len: number, w: number, k: number) => {
    const p: [number, number][] = [[x, y]];
    for (let i = 0; i < len; i++) { a += (r() - 0.5) * 0.9; x += Math.cos(a) * 9; y += Math.sin(a) * 9; p.push([x, y]); if (w > 1 && r() < 0.035) crack(x, y, a + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.6), len * 0.35, w * 0.6, k * 0.8); }
    g.strokeStyle = `rgba(255,255,255,${k})`; g.lineWidth = w;
    for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { g.beginPath(); p.forEach(([u, v], i) => (i ? g.lineTo(u + ox, v + oy) : g.moveTo(u + ox, v + oy))); g.stroke(); }
  };
  for (let i = 0; i < 9; i++) crack(r() * n, r() * n, r() * 6.28, 34 + r() * 50, 1.1 + r() * 1.7, 0.35 + r() * 0.5);
  const lines = g.getImageData(0, 0, n, n).data, o = new Uint8Array(n * n * 4), n1 = valueNoise(n, 256, 22), n2 = valueNoise(n, 512, 23), n3 = valueNoise(n, 9, 24), n4 = valueNoise(n, 37, 25), n5 = valueNoise(n, 341, 26);
  for (let i = 0; i < n * n; i++) {
    const speck = n2[i] > 0.8 ? 0.3 * r() : n5[i] < 0.13 ? -0.2 : 0;
    o[i * 4] = 255 * Math.min(1, Math.max(0, 0.3 + 0.2 * n1[i] + 0.16 * n2[i] + 0.14 * r() + speck));
    o[i * 4 + 1] = lines[i * 4];
    o[i * 4 + 2] = 255 * (0.65 * n3[i] + 0.35 * n4[i]);
    o[i * 4 + 3] = 255;
  }
  return data(n, o);
}

/** Prato visto dall'alto: fili d'erba, qualche trifoglio e margherite rade. */
function turfTexture() {
  const n = 1024, r = random(31), c = document.createElement('canvas'); c.width = c.height = n;
  const g = c.getContext('2d')!; g.fillStyle = '#5f6b40'; g.fillRect(0, 0, n, n); g.lineCap = 'round';
  const wrap = (x: number, y: number, m: number, f: (x: number, y: number) => void) => { for (const ox of x < m ? [0, n] : x > n - m ? [0, -n] : [0]) for (const oy of y < m ? [0, n] : y > n - m ? [0, -n] : [0]) f(x + ox, y + oy); };
  for (let i = 0; i < 21000; i++) {
    const a = r() * 6.28, l = 9 + r() * 19, v = 0.45 + 0.75 * (i / 21000) * (0.55 + 0.45 * r()), dry = r() < 0.09;
    g.strokeStyle = dry ? `rgb(${190 * v},${176 * v},${105 * v})` : `rgb(${(118 + r() * 34) * v},${(152 + r() * 26) * v},${(62 + r() * 22) * v})`; g.lineWidth = 1.3 + r() * 1.5;
    wrap(r() * n, r() * n, 30, (x, y) => { g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 4, y + Math.sin(a) * l * 0.5, x + Math.cos(a + 0.4) * l, y + Math.sin(a + 0.4) * l); g.stroke(); });
  }
  for (let i = 0; i < 26; i++) wrap(r() * n, r() * n, 6, (x, y) => { g.fillStyle = '#eceadd'; g.beginPath(); g.arc(x, y, 3.2, 0, 7); g.fill(); g.fillStyle = '#d3a92e'; g.beginPath(); g.arc(x, y, 1.3, 0, 7); g.fill(); });
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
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
  return { grain: data(n, g), normal: normalFrom(n, stone, 2.2), water: normalFrom(n, w, 9), road: roadTexture(), turf: turfTexture() };
}
