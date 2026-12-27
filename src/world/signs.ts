import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { NAMES } from './names';

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
export const RED = '#d8141c', BLUE = '#14235e';
export const font = (px: number, weight = 700) => `${weight} ${px}px Helvetica, Arial, 'Liberation Sans', sans-serif`;

/** Marchio inventato: quadrato rosso con due cime e l'onda del lago in bianco. */
export function logo(g: CanvasRenderingContext2D, x: number, y: number, s: number) {
  g.fillStyle = RED; g.fillRect(x, y, s, s);
  g.fillStyle = '#fff'; g.beginPath();
  ([[0.1, 0.62], [0.36, 0.2], [0.52, 0.45], [0.64, 0.28], [0.9, 0.62], [0.72, 0.62], [0.63, 0.48], [0.54, 0.62], [0.46, 0.62], [0.35, 0.42], [0.24, 0.62]] as const).forEach(([a, b], i) => (i ? g.lineTo(x + a * s, y + b * s) : g.moveTo(x + a * s, y + b * s)));
  g.fill();
  g.strokeStyle = '#fff'; g.lineWidth = s * 0.085; g.beginPath(); g.moveTo(x + 0.1 * s, y + 0.77 * s);
  g.bezierCurveTo(x + 0.3 * s, y + 0.66 * s, x + 0.36 * s, y + 0.88 * s, x + 0.52 * s, y + 0.77 * s);
  g.bezierCurveTo(x + 0.66 * s, y + 0.67 * s, x + 0.72 * s, y + 0.88 * s, x + 0.9 * s, y + 0.77 * s); g.stroke();
}

export const plate = (text: string, bg: string, fg = '#fff', align: 'left' | 'center' = 'center', size = 0.62): Draw => (g, w, h) => {
  g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.textBaseline = 'middle'; g.textAlign = align;
  let px = h * size; g.font = font(px);
  const room = w - h * 0.4, tw = g.measureText(text).width; if (tw > room) { px *= room / tw; g.font = font(px); }
  g.fillText(text, align === 'center' ? w / 2 : h * 0.3, h * 0.53);
};
/** Marchio con le tre sigle accanto. */
export const brand = (bg: string | null, fg: string): Draw => (g, w, h) => {
  if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
  logo(g, h * 0.12, h * 0.12, h * 0.76);
  g.fillStyle = fg; g.font = font(h * 0.62); g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillText(NAMES.rail, h * 1.08, h * 0.53, w - h * 1.2);
};
/** Quadrante: i secondi non ci sono, le lancette sono modellate. */
export const dial: Draw = (g, w) => {
  const c = w / 2;
  g.fillStyle = '#25282b'; g.beginPath(); g.arc(c, c, c, 0, 7); g.fill();
  g.fillStyle = '#f7f6f1'; g.beginPath(); g.arc(c, c, c * 0.9, 0, 7); g.fill();
  g.fillStyle = '#15171a';
  for (let i = 0; i < 60; i++) { g.save(); g.translate(c, c); g.rotate((i * Math.PI) / 30); const big = i % 5 === 0; g.fillRect(-c * (big ? 0.035 : 0.012), -c * 0.84, c * (big ? 0.07 : 0.024), c * (big ? 0.2 : 0.07)); g.restore(); }
};

/** Tutte le scritte in un'unica texture. Le facce guardano +z del sistema passato. */
export class Signs {
  readonly texture: THREE.CanvasTexture;
  private readonly g: CanvasRenderingContext2D;
  private readonly quads: THREE.BufferGeometry[] = [];
  private readonly seen = new Map<string, [number, number, number, number]>();
  private x = 2; private y = 2; private row = 0;
  static readonly N = 2048;

  constructor() {
    const c = document.createElement('canvas'); c.width = c.height = Signs.N;
    this.g = c.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(c); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8;
  }

  /** `key` identifica il disegno: la stessa scritta si riusa. `ppm`: pixel per metro. */
  add(m: THREE.Matrix4, key: string, w: number, h: number, draw: Draw, ppm = 150) {
    let r = this.seen.get(key);
    if (!r) {
      const pw = Math.ceil(w * ppm), ph = Math.ceil(h * ppm);
      if (this.x + pw + 4 > Signs.N) { this.x = 2; this.y += this.row + 6; this.row = 0; }
      if (this.y + ph + 4 > Signs.N) throw new Error(`Scritte: spazio finito (${key})`);
      this.g.save(); this.g.translate(this.x, this.y); this.g.beginPath(); this.g.rect(0, 0, pw, ph); this.g.clip(); draw(this.g, pw, ph); this.g.restore();
      r = [this.x, this.y, pw, ph]; this.seen.set(key, r);
      this.x += pw + 6; this.row = Math.max(this.row, ph);
    }
    this.quads.push(quad(w, h, r[0] / Signs.N, 1 - r[1] / Signs.N, r[2] / Signs.N, r[3] / Signs.N).applyMatrix4(m));
  }

  mesh(material: THREE.Material) { return new THREE.Mesh(mergeGeometries(this.quads), material); }
}

export function quad(w: number, h: number, u: number, v: number, du: number, dv: number) {
  const g = new THREE.PlaneGeometry(w, h), a = g.getAttribute('uv');
  for (let i = 0; i < 4; i++) a.setXY(i, u + a.getX(i) * du, v - (1 - a.getY(i)) * dv);
  return g;
}

export interface Service { line: string; to: string; via: string; minute: number; every: number; track: number }
/** Orario inventato, ripetuto ogni ora. */
export const SERVICES: Service[] = [
  { line: 'IR 4', to: 'Zurigo', via: 'Bellinzona · Göschenen', minute: 17, every: 60, track: 2 },
  { line: 'IR 6', to: 'Basilea', via: 'Bellinzona · Lucerna', minute: 47, every: 60, track: 2 },
  { line: 'R 2', to: 'Bellinzona', via: 'Tenero · Cadenazzo', minute: 3, every: 30, track: 3 },
  { line: 'RE 8', to: 'Milano', via: 'Cadenazzo · Lugano', minute: 25, every: 30, track: 1 },
];
/** Prossime partenze dopo l'ora data: [minuti dalla mezzanotte, servizio]. Di notte il servizio si ferma fra l'1 e le 5. */
export function departures(hour: number, n: number, track?: number): [number, Service][] {
  const now = Math.floor(hour * 60 + 1e-6), out: [number, Service][] = [];
  for (const s of SERVICES) if (!track || s.track === track) for (let t = s.minute; t < 2880; t += s.every) if (t >= now && (t % 1440 >= 300 || t % 1440 < 60)) out.push([t % 1440, s]);
  return out.sort((a, b) => ((a[0] - now + 1440) % 1440) - ((b[0] - now + 1440) % 1440)).slice(0, n);
}
export const clockText = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** Tabelloni blu: riga 0-2 un binario ciascuna, sotto l'elenco dell'atrio. */
export class Boards {
  readonly texture: THREE.CanvasTexture;
  private readonly g: CanvasRenderingContext2D;
  private minute = -1;
  constructor() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
    this.g = c.getContext('2d')!; this.texture = new THREE.CanvasTexture(c); this.texture.colorSpace = THREE.SRGBColorSpace; this.texture.anisotropy = 8;
  }
  /** Coordinate del riquadro: 1-3 binari, 0 atrio. */
  static rect(track: number): [number, number, number, number] { return track ? [0, 1 - ((track - 1) * 160) / 1024, 640 / 1024, 160 / 1024] : [0, 1 - 512 / 1024, 1, 0.5]; }

  update(hour: number) {
    const m = Math.floor(hour * 60 + 1e-6);
    if (m === this.minute) return;
    this.minute = m;
    const g = this.g; g.textBaseline = 'middle';
    for (const t of [1, 2, 3]) {
      const y = (t - 1) * 160, [d] = departures(hour, 1, t);
      g.fillStyle = '#1b2f9c'; g.fillRect(0, y, 640, 160); g.fillStyle = '#fff'; g.textAlign = 'left';
      if (d) {
        const w = d[1].line.length * 19 + 18; g.fillStyle = RED; g.fillRect(18, y + 18, w, 44); g.fillStyle = '#fff'; g.font = font(32); g.fillText(d[1].line, 27, y + 42);
        g.font = font(42); g.fillText(clockText(d[0]), w + 34, y + 42); g.font = font(48); g.fillText(d[1].to, 18, y + 92, 500); g.font = font(24, 400); g.fillText(d[1].via, 18, y + 134, 500);
      }
      g.fillStyle = '#fff'; g.fillRect(556, y + 18, 66, 66); g.fillStyle = '#1b2f9c'; g.textAlign = 'center'; g.font = font(50); g.fillText(String(t), 589, y + 54);
    }
    g.fillStyle = '#1b2f9c'; g.fillRect(0, 512, 1024, 512); g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = font(44); g.fillText('Partenze', 28, 552);
    g.textAlign = 'right'; g.fillText(clockText(m % 1440), 996, 552);
    departures(hour, 6).forEach(([t, s], i) => {
      const y = 618 + i * 68; g.textAlign = 'left'; g.fillStyle = i % 2 ? '#1b2f9c' : '#263cad'; g.fillRect(0, y - 34, 1024, 68);
      g.fillStyle = RED; g.fillRect(28, y - 22, 104, 44); g.fillStyle = '#fff'; g.font = font(32); g.fillText(s.line, 38, y + 2);
      g.font = font(40); g.fillText(clockText(t), 158, y + 2); g.fillText(s.to, 300, y + 2, 250); g.font = font(28, 400); g.fillText(s.via, 560, y + 2, 360); g.font = font(40); g.textAlign = 'right'; g.fillText(String(s.track), 990, y + 2);
    });
    this.texture.needsUpdate = true;
  }
}
