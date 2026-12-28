import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { coat, coated, curve, mix, smooth, soften } from './shape';
import { CARS, type CarSpec, type CarType } from './carspec';

/** Origine del gruppo dell'auto sopra il suolo: il modello e' disegnato da terra in su. */
export const RIDE = 0.63;
/** Lunghezza della sospensione a riposo, carico compreso. */
export const SAG = 0.203;

type Pt = [number, number];
const range = (n: number) => [...Array(n).keys()];

/** Superficie della carrozzeria: a ogni z una sezione liscia, dal centro del fondo al centro del tetto. */
class Shell {
  private readonly f;
  constructor(readonly s: CarSpec) {
    const k = (a: CarSpec['top'], r = 0.09) => soften(curve(a), r);
    this.f = { bottom: k(s.bottom), top: k(s.top, 0.07), shoulder: k(s.shoulder), width: k(s.width), glassW: k(s.glassW), roofW: k(s.roofW) };
  }
  shoulder(z: number) { return this.f.shoulder(z); }
  bottom(z: number) { return this.f.bottom(z); }
  /** Punti di controllo di mezza sezione. Parabrezza e lunotto sono curvi anche in pianta: ai lati il profilo e' in ritardo. */
  private control(z: number): Pt[] {
    const { f, s } = this, b = f.bottom(z), W = f.width(z), sh = f.shoulder(z), g = f.glassW(z), r = f.roofW(z), mid = (s.glass.front[1] + s.glass.rear[0]) / 2;
    const bend = mix(-0.34, 0.2, smooth(mid - 0.35, mid + 0.35, z)) * smooth(s.z0, s.z0 + 0.5, z) * (1 - smooth(s.z1 - 0.5, s.z1, z)), T = (x: number) => f.top(z + bend * x * x) - sh;
    return [[0, b], [W * 0.6, b], [W - 0.1, b], [W - 0.022, b + 0.05], [W - 0.018, mix(b, sh, 0.42)], [W, mix(b, sh, 0.74)], [W - 0.004, sh - 0.075], [W - 0.03, sh - 0.012], [g + 0.035, sh + 0.018],
      [mix(g, r, 0.32), sh + T(g) * 0.36], [mix(g, r, 0.72), sh + T(r) * 0.74], [r - 0.012, sh + T(r) * 0.95], [r - 0.13, sh + T(r - 0.1) * 0.995], [r * 0.4, sh + T(r * 0.4)], [0, sh + T(0)]];
  }
  section(z: number, n: number): Pt[] {
    const c = this.control(z), m = c.length, P = (i: number): Pt => (i < 0 ? [-c[-i][0], c[-i][1]] : i >= m ? [-c[2 * m - 2 - i][0], c[2 * m - 2 - i][1]] : c[i]);
    return range(n + 1).map((j) => {
      const u = (j / n) * (m - 1), i = Math.min(m - 2, Math.floor(u)), t = u - i, a = (1 - t) ** 3 / 6, b = (3 * t ** 3 - 6 * t * t + 4) / 6, d = (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, e = t ** 3 / 6;
      const [p, q, r, s] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
      return [j === 0 || j === n ? 0 : a * p[0] + b * q[0] + d * r[0] + e * s[0], a * p[1] + b * q[1] + d * r[1] + e * s[1]];
    });
  }
  /** Mezza larghezza della fiancata alla quota y (sotto la linea di cintura) o dei vetri sopra. */
  side(z: number, y: number) { const s = this.section(z, 90).slice(12); for (let i = 1; i < s.length; i++) if (s[i][1] >= y) { const [a, b] = [s[i - 1], s[i]]; return mix(a[0], b[0], (y - a[1]) / Math.max(1e-5, b[1] - a[1])); } return 0; }
  /** Quota del tetto o del cofano a distanza x dal centro. */
  roof(z: number, x: number) { const s = this.section(z, 90); for (let i = s.length - 1; i > 0; i--) if (s[i - 1][0] >= x) return mix(s[i][1], s[i - 1][1], (x - s[i][0]) / Math.max(1e-5, s[i - 1][0] - s[i][0])); return s[60][1]; }

  mesh(rows: number, half: number) {
    const { s } = this, pos: number[] = [], flank: number[] = [], idx: number[] = [], cap = Math.max(5, Math.round(rows / 7)), w = half * 2;
    const ring = (z: number, k: number, cz: number) => {
      const p = this.section(z, half), mid = (p[0][1] + p[half][1]) / 2, o = k === 0 ? 1e-4 : k;
      for (let i = 0; i < w; i++) { const [x, y] = i <= half ? p[i] : p[w - i]; pos.push((i <= half ? x : -x) * o, mid + (y - mid) * o, cz); flank.push((Math.min(i, w - i) / half) * 14); }
    };
    const end = (z: number, d: number, th: number) => ring(z, Math.sqrt(Math.max(0, Math.cos(th))), z + d * Math.sin(th));
    for (let i = cap; i > 0; i--) end(s.z0, -s.nose, (i / cap) * Math.PI / 2);
    for (let i = 0; i <= rows; i++) { const z = mix(s.z0, s.z1, i / rows); ring(z, 1, z); }
    for (let i = 1; i <= cap; i++) end(s.z1, s.tail, (i / cap) * Math.PI / 2);
    for (let j = 0; j < rows + cap * 2; j++) for (let i = 0; i < w; i++) { const a = j * w + i, b = j * w + ((i + 1) % w); idx.push(a, b, a + w, b, b + w, a + w); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aFlank', new THREE.Float32BufferAttribute(flank, 1)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
}

// ---- disegno di vetri, fari, giunti: proiezioni di lato, dall'alto, di fronte e da dietro su un solo foglio ----
const PX = 400, Z0 = -2.45, SHEET = { w: 1960, h: 1980 };
const HEAD = '#ffffff';
type Ink = 'nero' | 'vetro' | 'luce';
type View = 'lato' | 'alto' | 'muso' | 'coda';

class Sheet {
  readonly color: HTMLCanvasElement; readonly mask: HTMLCanvasElement;
  private readonly c; private readonly m;
  constructor() {
    const make = () => { const c = document.createElement('canvas'); c.width = SHEET.w; c.height = SHEET.h; return c; };
    this.color = make(); this.mask = make(); this.c = this.color.getContext('2d')!; this.m = this.mask.getContext('2d')!;
    for (const x of [this.c, this.m]) { x.fillStyle = '#000'; x.fillRect(0, 0, SHEET.w, SHEET.h); x.lineJoin = x.lineCap = 'round'; }
  }
  /** a: z di lato e dall'alto, x di fronte; b: quota, oppure x dall'alto. */
  private at(v: View, a: number, b: number): Pt { if (v === 'alto') b ||= -0.03; else if (v !== 'lato') a ||= -0.03; // oltre la mezzeria, senza filo al centro
    return v === 'lato' ? [(a - Z0) * PX, (1.85 - b) * PX] : v === 'alto' ? [(a - Z0) * PX, 740 + b * PX] : [(v === 'coda' ? 500 : 20) + a * PX, 1200 + (1.85 - b) * PX]; }
  private trace(x: CanvasRenderingContext2D, v: View, p: Pt[], close: boolean, round: number) {
    const q = p.map(([a, b]) => this.at(v, a, b)); x.beginPath();
    if (close && round) { const m = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; x.moveTo(...m(q[q.length - 1], q[0])); q.forEach((k, i) => x.arcTo(k[0], k[1], ...m(k, q[(i + 1) % q.length]), round * PX)); } else q.forEach((k, i) => (i ? x.lineTo(...k) : x.moveTo(...k)));
    if (close) x.closePath();
  }
  private both(ink: Ink, color: string, f: (x: CanvasRenderingContext2D) => void) { this.c.fillStyle = this.c.strokeStyle = color; this.m.fillStyle = this.m.strokeStyle = ink === 'nero' ? '#f00' : ink === 'vetro' ? '#ff0' : '#f0f'; f(this.c); f(this.m); }
  fill(v: View, p: Pt[], ink: Ink = 'nero', color = '#0b0c0d', round = 0) { this.both(ink, color, (x) => { this.trace(x, v, p, true, round); x.fill(); }); }
  line(v: View, p: Pt[], w = 0.007, ink: Ink = 'nero', color = '#050506', close = false, round = 0) { this.both(ink, color, (x) => { this.trace(x, v, p, close, round); x.lineWidth = w * PX; x.stroke(); }); }
  disc(v: View, a: number, b: number, r: number, ink: Ink = 'nero', color = '#0b0c0d') { this.both(ink, color, (x) => { x.save(); x.beginPath(); if (v === 'lato') { x.rect(0, 0, SHEET.w, 735); x.clip(); x.beginPath(); } x.arc(...this.at(v, a, b), r * PX, 0, 7); x.fill(); x.restore(); }); }
  /** Griglia a rombi o a lamelle dentro un contorno. */
  mesh(v: View, p: Pt[], step: number, bars: boolean, color: string) {
    this.fill(v, p, 'nero', '#050506', 0.03);
    this.both('nero', color, (x) => {
      x.save(); this.trace(x, v, p, true, 0.03 * PX / PX); x.clip(); x.lineWidth = bars ? 3.2 : 1.8; x.beginPath();
      if (bars) for (let y = 0; y < 1.8; y += step) { x.moveTo(...this.at(v, 0, y)); x.lineTo(...this.at(v, 1, y)); }
      else for (let i = -2; i < 3; i += step) { x.moveTo(...this.at(v, i, 0)); x.lineTo(...this.at(v, i + 1, 1.8)); x.moveTo(...this.at(v, i + 1, 0)); x.lineTo(...this.at(v, i, 1.8)); }
      x.stroke(); x.restore();
    });
  }
}

function draw(type: CarType, sh: Shell) {
  const s: CarSpec = CARS[type], p = new Sheet(), g = s.glass;
  const span = (a: number, b: number, n = 24) => range(n + 1).map((i) => mix(a, b, i / n));
  const lo = (z: number) => sh.shoulder(z) + 0.045, hi = (z: number) => { const e = sh.section(z, 84); return e[66][1] - 0.012; };
  // vetri laterali: cornice nera, poi le singole lastre
  const zs = span(g.side[0], g.side[1], 60).filter((z) => hi(z) - lo(z) > 0.03), win = (z: number[], in_: number): Pt[] => [...z.map((k) => [k, hi(k) - in_] as Pt), ...z.toReversed().map((k) => [k, lo(k) + in_] as Pt)];
  p.fill('lato', win(zs, 0), 'nero', '#08090a', 0.012);
  p.line('lato', win(zs, -0.004), 0.013, 'nero', type === 'berlina' ? '#c9ced2' : '#08090a', true);
  const a = zs[0], z = zs[zs.length - 1], panes = g.pillar === null ? [[a + 0.05, z - 0.05]] : type === 'suv' ? [[a + 0.05, g.pillar - 0.05], [g.pillar + 0.05, 1.12], [1.2, z - 0.05]] : [[a + 0.05, g.pillar - 0.045], [g.pillar + 0.045, 1.08], [1.12, z - 0.03]];
  for (const [u, v] of panes) if (v > u) p.fill('lato', win(span(u, v, 30).filter((k) => hi(k) - lo(k) > 0.05), 0.02), 'vetro', '#101619', 0.015);
  // parabrezza e lunotto visti dall'alto
  const edge = (k: number) => { const e = sh.section(k, 84); return e[70][0]; };
  const pane = ([u, v]: [number, number], k: number, back: boolean): Pt[] => { const q = span(u, v), bow = (x: number) => (back ? -0.1 : 0.12) * x * x; return [...q.map((c) => [c + (back ? 0 : 0) + bow(edge(c)) * (back ? (c - u) / (v - u) : 1 - (c - u) / (v - u)), edge(c) - 0.02 - k] as Pt), [v - k * (back ? 1 : 1), 0], [u + k, 0]]; };
  p.fill('alto', pane(g.front, -0.012, false), 'nero', '#070809'); p.fill('alto', pane([g.front[0] + 0.035, g.front[1] - 0.03], 0.022, false), 'vetro', '#101619');
  if (type !== 'suv') { p.fill('alto', pane(g.rear, -0.012, true), 'nero', '#070809'); p.fill('alto', pane([g.rear[0] + 0.03, g.rear[1] - 0.03], 0.022, true), 'vetro', '#101619'); }
  // porte: giunti fra cofano, porte e parafanghi
  const door = (u: number, v: number, lean = 0) => p.line('lato', [[u + lean, lo(u) - 0.03], [u, sh.shoulder(u) - 0.16], [u + 0.01, sh.bottom(u) + 0.2], [u + 0.07, sh.bottom(u) + 0.12], [v - 0.07, sh.bottom(v) + 0.12], [v - 0.01, sh.bottom(v) + 0.2], [v, lo(v) - 0.03]], 0.0075);
  const front = s.front + s.arch + 0.17;
  if (g.pillar !== null) { door(front, g.pillar); p.line('lato', [[g.pillar, sh.bottom(0) + 0.12], [s.rear - s.arch - 0.14, sh.bottom(1) + 0.12], [s.rear - s.arch - 0.08, sh.bottom(1) + 0.24], [s.rear - 0.26, s.radius + s.arch + 0.08], [s.rear - 0.16, lo(1.2) - 0.03]], 0.0075); }
  else door(front + 0.03, 0.62, -0.04);
  p.line('lato', [[-1.5, sh.bottom(0) + 0.055], [1.4, sh.bottom(0) + 0.055]], 0.006);
  // cofano, tetto e baule
  const hood = [[g.front[0] - 0.05, 0], [g.front[0] - 0.02, 0.4], [g.front[0] + 0.03, 0.68], [-1.5, 0.69], [-1.85, 0.62], [-2.03, 0.42], [-2.09, 0]] as Pt[];
  p.line('alto', hood, 0.007);
  if (type !== 'supercar') p.line('alto', [[-1.05, 0.3], [-1.9, 0.24]], 0.004, 'nero', '#1a1c1e');
  const strip = (v: View, q: Pt[], w: number, c: string) => p.line(v, q, w, 'luce', c);
  if (type === 'berlina') {
    p.line('alto', [[1.8, 0], [1.8, 0.62], [2.16, 0.66]], 0.007); p.fill('alto', [[-0.02, 0], [-0.02, 0.42], [0.42, 0.42], [0.42, 0]], 'nero', '#07080a', 0.02);
    p.mesh('muso', [[0.03, 0.665], [0.31, 0.655], [0.345, 0.6], [0.27, 0.455], [0.03, 0.44]], 0.027, true, '#7d848a'); p.line('muso', [[0.03, 0.668], [0.31, 0.658], [0.348, 0.6], [0.27, 0.452], [0.03, 0.437]], 0.011, 'nero', '#d3d8db', true);
    p.mesh('muso', [[0, 0.36], [0.44, 0.36], [0.52, 0.27], [0, 0.265]], 0.045, false, '#23262a'); p.fill('muso', [[0.58, 0.4], [0.76, 0.43], [0.76, 0.3], [0.62, 0.29]], 'nero', '#08090a', 0.02);
    p.fill('muso', [[0.42, 0.665], [0.72, 0.7], [0.9, 0.735], [0.9, 0.64], [0.72, 0.575], [0.46, 0.575]], 'luce', '#14181b', 0.02); strip('muso', [[0.45, 0.59], [0.7, 0.59], [0.84, 0.645]], 0.013, HEAD); p.disc('muso', 0.55, 0.635, 0.03, 'luce', '#8d979c'); p.disc('muso', 0.65, 0.645, 0.03, 'luce', '#8d979c'); p.disc('muso', 0.55, 0.635, 0.019, 'luce', '#e8f0f4'); p.disc('muso', 0.65, 0.645, 0.019, 'luce', '#e8f0f4');
    p.fill('coda', [[0.42, 0.89], [0.92, 0.9], [0.92, 0.78], [0.72, 0.755], [0.42, 0.79]], 'luce', '#3a0306', 0.025); strip('coda', [[0.45, 0.865], [0.86, 0.872]], 0.02, '#ff1510'); strip('coda', [[0.45, 0.805], [0.7, 0.785], [0.86, 0.8]], 0.016, '#ff1510'); p.line('coda', [[0, 0.845], [0.41, 0.845]], 0.012, 'nero', '#c9ced2');
    p.fill('coda', [[0, 0.76], [0.29, 0.76], [0.27, 0.62], [0, 0.62]], 'nero', '#0c0d0e', 0.01); p.fill('coda', [[0, 0.42], [0.66, 0.42], [0.72, 0.2], [0, 0.2]], 'nero', '#0b0c0d', 0.03); p.line('coda', [[0, 0.94], [0.72, 0.94]], 0.006);
  } else if (type === 'supercar') {
    p.mesh('muso', [[0, 0.3], [0.3, 0.3], [0.36, 0.175], [0, 0.165]], 0.05, false, '#24272a'); p.mesh('muso', [[0.42, 0.37], [0.8, 0.41], [0.86, 0.22], [0.47, 0.175]], 0.05, false, '#24272a');
    p.fill('muso', [[0.5, 0.505], [0.74, 0.6], [0.9, 0.67], [0.92, 0.6], [0.78, 0.5], [0.54, 0.455]], 'luce', '#101316', 0.015); strip('muso', [[0.53, 0.475], [0.75, 0.525], [0.88, 0.6]], 0.012, HEAD); for (const [x, y] of [[0.63, 0.522], [0.72, 0.552], [0.8, 0.59]]) p.disc('muso', x, y, 0.017, 'luce', '#dfe8ec');
    p.fill('alto', [[-1.62, 0.14], [-1.36, 0.2], [-1.3, 0.44], [-1.46, 0.48]], 'nero', '#08090a', 0.03);
    p.fill('lato', [[0.5, 0.64], [0.86, 0.72], [0.88, 0.5], [0.72, 0.36], [0.56, 0.44]], 'nero', '#050506', 0.04); p.fill('lato', [[-0.75, 0.2], [0.85, 0.24], [0.9, 0.1], [-0.8, 0.1]], 'nero', '#0b0c0d', 0.02);
    for (let i = 0; i < 5; i++) p.line('alto', [[1.36 + i * 0.12, 0], [1.38 + i * 0.12, 0.3 + i * 0.018]], 0.038, 'nero', '#08090a'); p.line('alto', [[1.0, 0.68], [1.95, 0.74], [2.0, 0]], 0.007);
    p.fill('coda', [[0, 0.76], [0.93, 0.79], [0.95, 0.62], [0.8, 0.56], [0, 0.55]], 'nero', '#0a0b0c', 0.02); strip('coda', [[0.0, 0.715], [0.6, 0.72], [0.9, 0.735]], 0.02, '#ff1510'); strip('coda', [[0.62, 0.66], [0.86, 0.675]], 0.015, '#ff1510');
    p.fill('coda', [[0, 0.44], [0.78, 0.44], [0.86, 0.12], [0, 0.12]], 'nero', '#0a0b0c', 0.03); for (const x of [0.14, 0.34, 0.54]) p.line('coda', [[x, 0.13], [x, 0.3]], 0.014, 'nero', '#2b2e31');
  } else {
    p.fill('alto', [[0.02, 0], [0.02, 0.47], [1.35, 0.47], [1.35, 0]], 'nero', '#07080a', 0.03);
    p.mesh('muso', [[0, 0.93], [0.42, 0.93], [0.45, 0.88], [0.36, 0.62], [0, 0.6]], 0.052, true, '#8b9298'); p.line('muso', [[0, 0.935], [0.42, 0.935], [0.455, 0.88], [0.365, 0.615], [0, 0.595]], 0.014, 'nero', '#cfd4d8');
    p.mesh('muso', [[0, 0.53], [0.62, 0.53], [0.68, 0.42], [0, 0.42]], 0.05, false, '#26292c'); p.fill('muso', [[0, 0.41], [0.95, 0.41], [0.95, 0.2], [0, 0.2]], 'nero', '#1b1d1f'); p.fill('muso', [[0, 0.4], [0.5, 0.4], [0.44, 0.31], [0, 0.31]], 'nero', '#a4abb0', 0.03);
    p.fill('muso', [[0.49, 0.935], [0.93, 0.965], [0.93, 0.83], [0.5, 0.82]], 'luce', '#14181b', 0.025); strip('muso', [[0.52, 0.918], [0.88, 0.942]], 0.014, HEAD); for (const x of [0.57, 0.67, 0.77]) { p.disc('muso', x, 0.868, 0.03, 'luce', '#7f898e'); p.disc('muso', x, 0.868, 0.019, 'luce', '#e8f0f4'); } p.fill('muso', [[0.7, 0.62], [0.86, 0.64], [0.86, 0.54], [0.72, 0.53]], 'nero', '#0a0b0c', 0.02);
    const rear: Pt[] = [[0, 1.55], [0.55, 1.54], [0.64, 1.46], [0.7, 1.18], [0, 1.17]]; p.fill('coda', rear, 'nero', '#070809', 0.03); p.fill('coda', rear.map(([x, y]) => [x * 0.94, 1.36 + (y - 1.36) * 0.9] as Pt), 'vetro', '#101619', 0.03);
    p.fill('coda', [[0.5, 1.06], [0.95, 1.08], [0.95, 0.9], [0.78, 0.88], [0.5, 0.95]], 'luce', '#3a0306', 0.02); strip('coda', [[0, 1.02], [0.5, 1.025], [0.9, 1.045]], 0.02, '#ff1510'); strip('coda', [[0.6, 0.965], [0.88, 0.935]], 0.018, '#ff1510');
    p.fill('coda', [[0, 0.56], [0.97, 0.56], [0.97, 0.2], [0, 0.2]], 'nero', '#1b1d1f'); p.fill('coda', [[0, 0.44], [0.46, 0.44], [0.42, 0.34], [0, 0.34]], 'nero', '#a4abb0', 0.03); p.fill('coda', [[0, 0.86], [0.29, 0.86], [0.27, 0.72], [0, 0.72]], 'nero', '#0c0d0e', 0.01); p.line('coda', [[0, 0.6], [0.8, 0.6], [0.84, 0.86], [0.76, 1.12]], 0.007);
    // protezioni grezze attorno alle ruote e lungo le porte
    p.fill('lato', [[-2.4, 0.42], [2.4, 0.46], [2.4, 0.1], [-2.4, 0.1]], 'nero', '#1b1d1f'); for (const w of [s.front, s.rear]) p.disc('lato', w, s.radius, s.arch + 0.065, 'nero', '#1b1d1f');
  }
  const tex = (c: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(c); t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: tex(p.color, true), mask: tex(p.mask, false) };
}

/** Pezzo in tinta con la carrozzeria oppure (free) fuori dal disegno. */
const tag = (g: THREE.BufferGeometry, free: number) => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'aFlank'].includes(k)) o.deleteAttribute(k); if (!o.getAttribute('aFlank')) o.setAttribute('aFlank', new THREE.BufferAttribute(new Float32Array(o.getAttribute('position').count), 1)); o.setAttribute('aFree', new THREE.BufferAttribute(new Float32Array(o.getAttribute('position').count).fill(free), 1)); return o; };
const mirror = (f: (side: number) => THREE.BufferGeometry[]) => [-1, 1].flatMap(f);
const lump = (rx: number, ry: number, rz: number, x: number, y: number, z: number) => new THREE.SphereGeometry(1, 20, 14).scale(rx, ry, rz).translate(x, y, z);
/** Guscio squadrato con spigoli tondi. */
const shell = (rx: number, ry: number, rz: number, x: number, y: number, z: number) => { const g = new THREE.SphereGeometry(1, 28, 20), p = g.getAttribute('position'), f = (v: number) => Math.sign(v) * Math.abs(v) ** 0.45; for (let i = 0; i < p.count; i++) p.setXYZ(i, f(p.getX(i)) * rx, f(p.getY(i)) * ry, f(p.getZ(i)) * rz); g.computeVertexNormals(); return g.translate(x, y, z); };
const box = (w: number, h: number, d: number, x: number, y: number, z: number, tilt = 0) => new THREE.BoxGeometry(w, h, d).rotateX(tilt).translate(x, y, z);

/** Listello liscio lungo una serie di punti. */
const rail = (p: [number, number, number][], r: number, free: number) => tag(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map((q) => new THREE.Vector3(...q))), 40, r, 8), free);

function wheel(s: CarSpec) {
  const R = s.radius, w = s.tyre / 2, rim = R * (s.spokes === 'doppie' ? 0.77 : s.spokes === 'piene' ? 0.7 : 0.73), lathe = (p: Pt[], n = 40) => new THREE.LatheGeometry(p.map(([r, x]) => new THREE.Vector2(r, x)), n).rotateZ(-Math.PI / 2);
  const parts = [coat(lathe([[rim, -w * 0.9], [rim + 0.012, -w], [R * 0.93, -w * 1.03], [R * 0.975, -w * 0.92], [R, -w * 0.74], [R, -w * 0.3], [R - 0.008, -w * 0.28], [R - 0.008, -w * 0.18], [R, -w * 0.16], [R, w * 0.16], [R - 0.008, w * 0.18], [R - 0.008, w * 0.28], [R, w * 0.3], [R, w * 0.74], [R * 0.975, w * 0.92], [R * 0.93, w * 1.03], [rim + 0.012, w], [rim, w * 0.9]], 48), 0x141517, 0.88),
    // intagli del battistrada: si vedono girare
    ...range(44).flatMap((i) => [-1, 1].map((k) => coat(new THREE.BoxGeometry(w * 0.5, 0.004, 0.012).rotateY(k * 0.5).translate(k * w * 0.62, R - 0.001, 0).rotateX((i / 44) * Math.PI * 2), 0x050506, 0.95)))];
  const alloy = s.spokes === 'piene' ? 0x7f868b : s.spokes === 'doppie' ? 0x2a2c2f : 0xaeb4b9, metal = (g: THREE.BufferGeometry, c = alloy, r = 0.28) => coat(g, c, r, 0.85);
  parts.push(metal(lathe([[rim * 0.93, -w * 0.9], [rim * 0.9, 0], [rim * 0.93, w * 0.86], [rim + 0.008, w * 0.98], [rim + 0.004, w * 0.86]])), coat(new THREE.CylinderGeometry(rim * 0.9, rim * 0.9, 0.01, 28).rotateZ(Math.PI / 2).translate(-w * 0.55, 0, 0), 0x0b0c0d, 0.9));
  parts.push(coat(new THREE.CylinderGeometry(rim * 0.74, rim * 0.74, 0.026, 32).rotateZ(Math.PI / 2).translate(w * 0.1, 0, 0), 0x8f9396, 0.32, 0.9));
  // razze: dal mozzo al cerchio, incurvate verso l'esterno
  const n = s.spokes === 'piene' ? 6 : 5, face = w * 0.72, spoke = (a: number, w0: number, w1: number, skew = 0) => {
    const g = new THREE.BoxGeometry(0.03, rim * 0.86, 1, 1, 6, 1), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) { const v = p.getY(i) / (rim * 0.86) + 0.5; p.setXYZ(i, p.getX(i) + face - 0.035 * Math.sin(v * Math.PI) + 0.012 * v, rim * (0.09 + v * 0.86), p.getZ(i) * mix(w0, w1, v) + skew * v); }
    g.computeVertexNormals(); return metal(g.rotateX(a));
  };
  for (const i of range(n)) { const a = (i / n) * Math.PI * 2; if (s.spokes === 'doppie') parts.push(spoke(a - 0.07, 0.03, 0.026, -0.035), spoke(a + 0.07, 0.03, 0.026, 0.035)); else if (s.spokes === 'piene') parts.push(spoke(a, 0.055, 0.085)); else parts.push(spoke(a - 0.05, 0.04, 0.03, -0.03), spoke(a + 0.05, 0.04, 0.03, 0.03)); parts.push(coat(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 8).rotateZ(Math.PI / 2).translate(face + 0.004, 0.05, 0).rotateX(a + 0.6), 0x55595d, 0.4, 0.9)); }
  parts.push(metal(new THREE.CylinderGeometry(0.07, 0.085, 0.05, 24).rotateZ(-Math.PI / 2).translate(face - 0.004, 0, 0)), coat(new THREE.CylinderGeometry(0.03, 0.03, 0.012, 18).rotateZ(Math.PI / 2).translate(face + 0.024, 0, 0), 0x111315, 0.3, 0.4));
  const pad = coat(new THREE.TorusGeometry(rim * 0.66, 0.036, 8, 14, 1.05).scale(1, 1, 1.6).rotateY(Math.PI / 2).translate(w * 0.14, 0, 0), s.spokes === 'doppie' ? 0xf0b400 : s.spokes === 'piene' ? 0x33373a : 0xb01016, 0.35, 0.2);
  // velo che sostituisce le razze quando girano troppo in fretta per essere viste
  const blur = new THREE.RingGeometry(rim * 0.2, rim * 0.93, 40, 3).rotateY(Math.PI / 2).translate(face + 0.012, 0, 0);
  return { roll: mergeGeometries(parts)!, pad, blur, alloy };
}

function seat(x: number, y: number, z: number, c: number) {
  return [coat(lump(0.25, 0.09, 0.27, x, y, z), c, 0.6), coat(new THREE.CapsuleGeometry(0.17, 0.3, 6, 16).scale(1.2, 1, 0.42).rotateX(0.28).translate(x, y + 0.33, z + 0.3), c, 0.6), coat(lump(0.12, 0.075, 0.045, x, y + 0.7, z + 0.41), c, 0.6),
    ...[-1, 1].map((k) => coat(new THREE.CapsuleGeometry(0.055, 0.34, 4, 8).rotateX(0.28).translate(x + k * 0.21, y + 0.34, z + 0.26), 0x111214, 0.65))];
}

/** Pelle di sedili e pannelli. */
const HIDE: Record<CarType, number> = { berlina: 0x6b5a4a, supercar: 0x8a1a14, suv: 0x9a7a55 };

/** Tutto cio' che le auto dello stesso tipo hanno in comune; si costruisce alla prima richiesta. */
function build(type: CarType) {
  const s: CarSpec = CARS[type], sh = new Shell(s), belt = sh.shoulder(-0.6), dark: THREE.BufferGeometry[] = [], body: THREE.BufferGeometry[] = [], inner = s.track - s.tyre / 2 - 0.05;
  // interno dei passaruota e bordo dei parafanghi
  for (const zw of [s.front, s.rear]) for (const k of [-1, 1]) {
    const lip: number[] = [], idx: number[] = [], n = 40, r = s.arch;
    for (let i = 0; i <= n; i++) {
      const a = mix(-0.32, Math.PI + 0.32, i / n), y = Math.max(sh.bottom(zw) + 0.02, s.radius + Math.sin(a) * r), z = zw + Math.cos(a) * r, x = sh.side(z, y);
      lip.push(k * (x + 0.004), y, z, k * (x - 0.012), s.radius + Math.sin(a) * (r - 0.012), zw + Math.cos(a) * (r - 0.012), k * (x - 0.07), s.radius + Math.sin(a) * (r - 0.006), zw + Math.cos(a) * (r - 0.006), k * inner, s.radius + Math.sin(a) * r, zw + Math.cos(a) * r);
      if (i) for (let j = 0; j < 3; j++) { const p = (i - 1) * 4 + j, q = p + 4; if (k > 0) idx.push(p, p + 1, q, p + 1, q + 1, q); else idx.push(p, q, p + 1, p + 1, q, q + 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(lip, 3)); g.setIndex(idx); g.computeVertexNormals();
    const back = g.clone(); back.setIndex(idx.toReversed()); back.computeVertexNormals(); // dall'abitacolo la gomma non si vede
    dark.push(coat(g, 0x0c0d0e, 0.85), coat(back, 0x17181a, 0.95), coat(new THREE.CylinderGeometry(r, r, 0.02, 28).rotateZ(Math.PI / 2).translate(k * inner, s.radius, zw), 0x060607, 0.95));
  }
  // specchietti, maniglie, tergicristalli
  const mz = s.glass.side[0] + (type === 'supercar' ? 0.36 : 0.22), my = sh.shoulder(mz) + 0.12, mx = sh.side(mz, my - 0.02);
  body.push(tag(sh.mesh(84, 46), 0), ...mirror((k) => [tag(shell(0.105, 0.068, 0.06, k * (mx + 0.13), my + 0.02, mz), 1)]));
  dark.push(...mirror((k) => [coat(box(0.12, 0.022, 0.05, k * (mx + 0.03), my - 0.035, mz + 0.01), 0x0d0e0f, 0.5), coat(shell(0.092, 0.055, 0.006, k * (mx + 0.13), my + 0.02, mz + 0.06), 0x7f8d96, 0.05, 1)]));
  for (const hz of s.glass.pillar === null ? [0.42] : [s.glass.pillar - 0.16, s.rear - 0.32]) { const hy = sh.shoulder(hz) - 0.115; body.push(...mirror((k) => [tag(new THREE.CapsuleGeometry(0.0135, 0.15, 4, 10).rotateX(Math.PI / 2).scale(1.3, 1, 1).translate(k * (sh.side(hz, hy) + 0.014), hy, hz), 1)])); }
  dark.push(...[0.12, -0.5].map((x) => { const z = s.glass.front[0] + 0.05, a = new THREE.Vector3(x, sh.roof(z, Math.abs(x)) + 0.012, z), b = new THREE.Vector3(x + 0.5, sh.roof(z + 0.1, Math.abs(x + 0.5)) + 0.014, z + 0.1), d = b.clone().sub(a); return coat(new THREE.BoxGeometry(0.014, d.length(), 0.012).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())).translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), 0x0a0b0c, 0.7); }));
  const pipe = (x: number, y: number, z: number, r: number) => [coat(new THREE.CylinderGeometry(r, r, 0.14, 20, 1, true).rotateX(Math.PI / 2).translate(x, y, z), 0xb9bdc0, 0.2, 1), coat(new THREE.CylinderGeometry(r * 0.86, r * 0.86, 0.02, 20).rotateX(Math.PI / 2).translate(x, y, z + 0.045), 0x050505, 0.95)], end = s.z1 + s.tail;
  if (type === 'berlina') { body.push(rail(range(17).map((i) => -0.68 + i * 0.085).map((x) => [x, sh.roof(2.2, Math.abs(x)) + 0.012, 2.2 - x * x * 0.12]), 0.018, 1)); dark.push(...mirror((k) => pipe(k * 0.56, 0.3, end - 0.13, 0.042))); }
  if (type === 'supercar') {
    dark.push(coat(new THREE.CylinderGeometry(0.9, 0.9, 0.02, 40).scale(1, 1, 0.42).translate(0, 0.125, s.z0 + 0.08), 0x111315, 0.35), ...mirror((k) => [...pipe(k * 0.12, 0.33, end - 0.08, 0.052), coat(box(0.04, 0.17, 0.1, k * 0.52, sh.roof(1.95, 0.5) + 0.07, 2.02, 0.2), 0x111315, 0.35), coat(box(0.02, 0.14, 0.26, k * 0.79, sh.roof(1.95, 0.5) + 0.16, 2.06), 0x111315, 0.35)]));
    const wing = new THREE.CylinderGeometry(0.5, 0.5, 1.58, 24).rotateZ(Math.PI / 2).scale(1, 0.036, 0.25).rotateX(-0.1).translate(0, sh.roof(1.95, 0.5) + 0.175, 2.06); body.push(tag(wing, 1));
  }
  if (type === 'suv') { dark.push(...mirror((k) => [coat(rail(range(15).map((i) => { const z = 0.12 + i * 0.1; return [k * 0.56, sh.roof(z, 0.56) + 0.004 + 0.045 * smooth(0, 0.12, i / 14) * smooth(0, 0.12, 1 - i / 14), z]; }), 0.016, 0), 0xaab0b4, 0.3, 0.9), ...pipe(k * 0.6, 0.38, end - 0.13, 0.045)])); body.push(tag(new THREE.CylinderGeometry(0.5, 0.5, 1.2, 28).rotateZ(Math.PI / 2).scale(1, 0.05, 0.34).rotateX(0.12).translate(0, sh.roof(1.74, 0) - 0.012, 1.86), 1)); }
  dark.push(coat(lump(0.02, 0.028, 0.07, 0, sh.roof(s.glass.rear[0] - 0.12, 0) + 0.018, s.glass.rear[0] - 0.12), 0x0b0c0d, 0.4));
  // abitacolo
  const [sx, sy, sz] = s.seat, hide = HIDE[type], dash = belt - 0.03, wz = sz - 0.52, gz = s.glass.front[0];
  dark.push(...mirror((k) => seat(k * Math.abs(sx), sy, sz, hide)), coat(box(1.4, 0.03, 2.2, 0, s.radius * 0.7, 0.2), 0x1b1c1e, 0.95), coat(box(0.22, 0.3, 1.1, 0, sy, sz - 0.25), 0x2a2b2e, 0.5),
    // plancia: imbottitura morbida sopra, fascia in tinta coi sedili, schermo e bocchette
    coat(new THREE.CapsuleGeometry(0.13, 1.16, 6, 14).rotateZ(Math.PI / 2).scale(1, 0.9, 1.35).translate(0, dash - 0.11, gz + 0.33), 0x2b2d31, 0.8), coat(box(1.3, 0.05, 0.02, 0, dash - 0.115, gz + 0.505), hide, 0.55), coat(lump(0.17, 0.05, 0.09, sx, dash + 0.012, gz + 0.4), 0x232529, 0.75),
    // ripiano fra plancia e parabrezza: chiude la vista su vano motore e passaruota
    coat(box(1.36, 0.02, 0.62, 0, dash - 0.015, gz + 0.13, 0.05), 0x232529, 0.85), coat(box(1.42, 0.5, 0.02, 0, dash - 0.27, gz + 0.2), 0x17181a, 0.95),
    coat(box(0.27, 0.13, 0.014, 0, dash - 0.02, gz + 0.5, -0.25), 0x0d1013, 0.25), ...[-0.27, 0.27, 0.6].map((x) => coat(box(0.13, 0.045, 0.016, x, dash - 0.065, gz + 0.503), 0x0c0d0e, 0.4)),
    coat(box(0.05, 0.1, 0.05, 0, sy + 0.2, sz - 0.2), 0x3a3c40, 0.35, 0.6), coat(lump(0.025, 0.028, 0.025, 0, sy + 0.27, sz - 0.2), 0x17181a, 0.3));
  if (type !== 'supercar') dark.push(coat(lump(0.6, 0.1, 0.26, 0, sy + 0.02, sz + 0.85), hide, 0.6), coat(box(1.2, 0.55, 0.14, 0, sy + 0.32, sz + 1.12, -0.25), hide, 0.6));
  const steer = mergeGeometries([coat(new THREE.TorusGeometry(0.175, 0.015, 10, 32), 0x121315, 0.5), coat(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 18).rotateX(Math.PI / 2), 0x18191b, 0.5), ...[0, 2.1, 4.2].map((a) => coat(new THREE.BoxGeometry(0.03, 0.16, 0.014).translate(0, -0.09, 0).rotateZ(a - 2.1), 0x6f7478, 0.4, 0.7))])!;
  const far = tag(sh.mesh(34, 22), 0), w = wheel(s);
  const farWheel = mergeGeometries([s.front, s.rear].flatMap((z) => mirror((k) => [coat(new THREE.CylinderGeometry(s.radius, s.radius, s.tyre, 18).rotateZ(Math.PI / 2).translate(k * s.track, s.radius, z), 0x141517, 0.9), coat(new THREE.CylinderGeometry(s.radius * 0.7, s.radius * 0.7, 0.02, 14).rotateZ(Math.PI / 2).translate(k * (s.track + s.tyre / 2), s.radius, z), w.alloy, 0.35, 0.7)])))!;
  const plate = (y: number, front: boolean) => { let z = 0; const p = sh.mesh(40, 28).getAttribute('position'); for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 0.2 && Math.abs(p.getY(i) - y) < 0.1) z = front ? Math.min(z, p.getZ(i)) : Math.max(z, p.getZ(i)); return z + (front ? -0.012 : 0.008); };
  const py = type === 'suv' ? [0.56, 0.79] : type === 'supercar' ? [0.36, 0.5] : [0.4, 0.69];
  const plates = mergeGeometries([new THREE.PlaneGeometry(0.4, 0.1).rotateY(Math.PI).translate(0, py[0], plate(py[0], true)), new THREE.PlaneGeometry(0.4, 0.1).translate(0, py[1], plate(py[1], false))])!;
  return { spec: s, body: mergeGeometries(body)!, dark: mergeGeometries(dark)!, far, farWheel, steer, wheelAt: new THREE.Vector3(sx, dash - 0.05, Math.max(wz, gz + 0.62)), dials: new THREE.Vector3(sx, dash - 0.012, gz + 0.505), wheel: w, plates, sheet: typeof document === 'undefined' ? null : draw(type, sh) };
}
const kits = new Map<CarType, ReturnType<typeof build>>();
const kit = (t: CarType) => { let k = kits.get(t); if (!k) kits.set(t, k = build(t)); return k; };

/** Vernice, plastica, vetro e fari in un solo materiale: il disegno decide che cosa e' ogni punto. */
function skin(type: CarType, pass: 'vernice' | 'vetri' | 'dentro' | 'lontano' | 'sosta', lamps: { value: THREE.Vector2 }, color = 0xffffff) {
  const { spec: s, sheet } = kit(type), sh = new Shell(s), hide = new THREE.Color(HIDE[type]);
  const painted = pass === 'vernice' || pass === 'lontano' || pass === 'sosta';
  const m = painted ? new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, metalness: 0.42, clearcoat: 1, clearcoatRoughness: 0.035 })
    : new THREE.MeshStandardMaterial(pass === 'vetri' ? { color: 0x0a0f11, roughness: 0.03, metalness: 0, transparent: true, depthWrite: false, opacity: s.glass.tint } : { color: 0xffffff, roughness: 0.95, side: THREE.BackSide, alphaToCoverage: true });
  if (!sheet) return m;
  m.customProgramCacheKey = () => `auto-${pass}-${type}`; // le misure dei vetri sono scritte nello shader
  m.onBeforeCompile = (g) => {
    Object.assign(g.uniforms, { uMap: { value: sheet.map }, uMask: { value: sheet.mask }, uLamp: lamps, uIn: { value: s.track - s.tyre / 2 - 0.05 }, uArch: { value: new THREE.Vector4(s.front, s.rear, s.radius, s.arch - 0.004) } });
    g.vertexShader = g.vertexShader.replace('#include <common>', '#include <common>\nattribute float aFree,aFlank; varying float vFree,vFlank; varying vec3 vP,vO;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFree=aFree; vFlank=aFlank; vP=position; vO=normal;');
    g.fragmentShader = g.fragmentShader.replace('#include <common>', `#include <common>
      varying float vFree,vFlank; varying vec3 vP,vO; uniform sampler2D uMap,uMask; uniform vec2 uLamp; uniform vec4 uArch; uniform float uIn;
      #define EDGE(v) clamp((v)/max(fwidth(v),1e-5)+.5,0.,1.)
      float h13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }`)
      .replace('#include <map_fragment>', `
      vec3 on=normalize(vO); float ax=abs(vP.x), solid=step(vFree,.5);
      if(${pass !== 'dentro'}&&solid>.5&&ax>uIn&&min(length(vP.zy-uArch.xz),length(vP.zy-uArch.yz))<uArch.w) discard;
      vec2 R=vec2(${SHEET.w}.,${SHEET.h}.), S=vec2(vP.z+${-Z0},1.85-vP.y)*${PX}.;
      vec2 uvS=S/R, uvT=vec2(S.x,740.+ax*${PX}.)/R, uvE=vec2(ax*${PX}.+(vP.z>0.?500.:20.),1200.+S.y)/R;
      vec4 cS=texture2D(uMap,uvS),cT=texture2D(uMap,uvT),cE=texture2D(uMap,uvE),mS=texture2D(uMask,uvS),mT=texture2D(uMask,uvT),mE=texture2D(uMask,uvE);
      // si sceglie la proiezione piu' frontale; muso e coda avvolgono gli angoli
      float ends=step(${(-s.z0 - 0.42).toFixed(2)},abs(vP.z)), top=step(.52,on.y)*step(abs(on.z)*1.15,on.y), nose=ends*step(.3,abs(on.z))*(1.-top);
      // nell'abitacolo decide il punto della sezione, non l'inclinazione: anche i vetri molto coricati restano vetri
      if(vP.z>${(s.glass.side[0] - 0.08).toFixed(2)}&&vP.z<${(s.glass.side[1] + 0.08).toFixed(2)}) top=step(11.1,vFlank);
      vec4 mk=mix(mix(mS,mT,top),mE,nose)*solid, ck=mix(mix(cS,cT,top),cE,nose);
      if(on.y<-.75&&solid>.5){ mk=vec4(1.,0.,0.,1.); ck=vec4(.01); }
      float trim=mk.r, glass=mk.g, lamp=mk.b;
      ${pass === 'dentro' ? `
      // da dentro il montante e' snello: la cornice nera attorno ai vetri si vede solo da fuori, fino al montante centrale
      float slim=solid*step(${(s.glass.front[0] + 0.03).toFixed(2)},vP.z)*max(EDGE(vFlank-11.42)*step(vP.z,${(s.glass.front[1] + 0.02).toFixed(2)}),EDGE(11.12-vFlank)*step(vP.z,${((s.glass.pillar ?? 0.55) - 0.05).toFixed(2)})*EDGE(vP.y-(${(sh.shoulder(-0.6) + 0.05).toFixed(2)}))*EDGE(vP.z-(${(s.glass.side[0] + 0.05).toFixed(2)})));
      diffuseColor.a=min(1.-slim,EDGE(.5-glass)); if(diffuseColor.a<.02) discard;` : ''}
      ${pass === 'vetri' ? 'if(glass<.5||vFree>.5) discard;' : pass === 'lontano' || pass === 'sosta' || pass === 'dentro' ? '' : 'if(glass>.5) discard;'}
      ${painted ? `diffuseColor.rgb=mix(diffuseColor.rgb${pass === 'sosta' ? '*vColor.rgb' : ''},ck.rgb,trim);` : pass === 'dentro' ? `if(vFree>.5) discard;
      // rivestimento: cielo e montanti chiari, pannelli porta scuri con una fascia in tinta coi sedili
      float up=vP.y-${(sh.shoulder(0)).toFixed(2)}; vec3 door=mix(vec3(.050,.051,.055),vec3(${hide.r.toFixed(3)},${hide.g.toFixed(3)},${hide.b.toFixed(3)}),smoothstep(-.30,-.29,up)*(1.-smoothstep(-.13,-.12,up)));
      diffuseColor.rgb=mix(door,vec3(.30,.29,.27),smoothstep(-.02,.03,up)); ` : ''}`);
    if (pass === 'sosta') g.fragmentShader = g.fragmentShader.replace('#include <color_fragment>', ''); // la tinta d'istanza colora solo la vernice
    if (pass === 'vetri') g.fragmentShader = g.fragmentShader.replace('#include <opaque_fragment>', `
      float fr=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.); diffuseColor.a=clamp(diffuseColor.a+fr*.6+max(max(totalSpecular.r,totalSpecular.g),totalSpecular.b)*.5,0.,1.); outgoingLight=totalDiffuse+totalSpecular/max(diffuseColor.a,.2);
      #include <opaque_fragment>`);
    if (painted) g.fragmentShader = g.fragmentShader
      .replace('#include <roughnessmap_fragment>', 'float chrome=trim*(1.-lamp)*smoothstep(.12,.4,ck.g); float roughnessFactor=mix(roughness,mix(mix(.72,.16,chrome),.07,max(lamp,glass)),trim);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=mix(metalness,chrome*.95,trim);')
      // scaglie metalliche sotto il trasparente, visibili solo da vicino
      .replace('#include <normal_fragment_maps>', 'vec3 fk=floor(vP*420.); normal=normalize(normal+(vec3(h13(fk),h13(fk+7.),h13(fk+13.))-.5)*.05*(1.-trim)*(1.-smoothstep(1.5,6.,vViewPosition.z)));')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=ck.rgb*lamp*(vP.z<0.?uLamp.x:uLamp.y);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat*=max(1.-trim,max(lamp,glass)*.6);')
      // la strada sotto l'auto e' scura: verso il basso non si riflette il cielo
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      float gy=inverseTransformDirection(reflect(-geometryViewDir,geometryNormal),viewMatrix).y, sky=mix(.16,1.,smoothstep(-.22,.06,gy)); reflectedLight.indirectSpecular*=sky; clearcoatSpecularIndirect*=sky;`);
  };
  return m;
}

function plateTexture(i: number) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'), x = c.getContext('2d')!; c.width = 256; c.height = 64;
  x.fillStyle = '#f4f5f2'; x.fillRect(0, 0, 256, 64); x.strokeStyle = '#15171a'; x.lineWidth = 3; x.strokeRect(2, 2, 252, 60); x.fillStyle = '#101214'; x.font = 'bold 44px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(`TI ${1000 + ((i * 7919 + 353) % 8999)}`, 128, 35, 230);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

/** Quadro strumenti: velocita', marcia e arco dei giri. Uno solo, montato sull'auto che si guida. */
export class Dials {
  readonly mesh: THREE.Mesh;
  private readonly g: CanvasRenderingContext2D; private readonly t: THREE.CanvasTexture; private shown = '';
  constructor() {
    const c = document.createElement('canvas'); c.width = 384; c.height = 128;
    this.g = c.getContext('2d')!; this.t = new THREE.CanvasTexture(c); this.t.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.09), new THREE.MeshBasicMaterial({ map: this.t, toneMapped: false })); this.mesh.rotation.x = -0.35; this.mesh.visible = false;
  }
  mount(m: CarModel | null) { if (!m) { this.mesh.visible = false; return; } this.mesh.visible = true; m.cabin.add(this.mesh); this.mesh.position.copy(m.dials); }
  update(kmh: number, gear: string, load: number) {
    const k = `${kmh}${gear}${Math.round(load * 20)}`; if (k === this.shown) return; this.shown = k;
    const g = this.g; g.fillStyle = '#090c0f'; g.fillRect(0, 0, 384, 128); g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillStyle = '#f2f5f7'; g.font = '600 74px Jost, Arial, sans-serif'; g.fillText(String(kmh), 192, 58); g.font = '500 19px Jost, Arial, sans-serif'; g.fillStyle = '#93a1ab'; g.fillText('km/h', 192, 106);
    g.fillStyle = '#e8b04a'; g.font = '600 44px Jost, Arial, sans-serif'; g.fillText(gear, 330, 62);
    g.lineWidth = 9; g.strokeStyle = '#25303a'; g.beginPath(); g.arc(62, 70, 40, 2.6, 6.82); g.stroke(); g.strokeStyle = load > 0.85 ? '#e2553a' : '#5fb3d4'; g.beginPath(); g.arc(62, 70, 40, 2.6, 2.6 + 4.22 * Math.max(0.03, Math.min(1, load))); g.stroke();
    this.t.needsUpdate = true;
  }
}

/** Ombra morbida sotto il pianale: tiene l'auto attaccata alla strada anche all'ombra. */
const SHADE = (() => { const n = 64, d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const e = (v: number) => smooth(0, 0.3, 1 - Math.abs((v / (n - 1)) * 2 - 1)); d[(y * n + x) * 4 + 3] = 215 * e(x) * e(y); } const t = new THREE.DataTexture(d, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); })();
const DARK = coated(), VEIL = { color: 0x000000, transparent: true, opacity: 0, depthWrite: false, roughness: 0.4, metalness: 0.6 };

/** Auto in sosta: le stesse forme della versione da lontano, disegnate a istanze. */
export function still(type: CarType) {
  const k = kit(type), s = k.spec, sh = new Shell(s);
  const wheels = (n: number) => mergeGeometries([s.front, s.rear].flatMap((z) => mirror((d) => [coat(new THREE.CylinderGeometry(s.radius, s.radius, s.tyre, n).rotateZ(Math.PI / 2).translate(d * s.track, s.radius, z), 0x141517, 0.9), coat(new THREE.CylinderGeometry(s.radius * 0.7, s.radius * 0.7, 0.02, n).rotateZ(Math.PI / 2).translate(d * (s.track + s.tyre / 2), s.radius, z), k.wheel.alloy, 0.35, 0.7)])))!;
  return { near: k.far, far: tag(sh.mesh(14, 10), 0), nearWheels: k.farWheel, farWheels: wheels(8), paint: skin(type, 'sosta', { value: new THREE.Vector2(0.12, 0.12) }), dark: DARK, shade: SHADE };
}

/** Parte visibile di un'auto. Le ruote seguono sterzo, sospensioni e rotazione calcolati dalla fisica. */
export class CarModel {
  readonly group = new THREE.Group();
  readonly driver = new THREE.Group();
  /** Interni: spazio in cui si montano gli strumenti. */
  readonly cabin = new THREE.Group();
  readonly dials: THREE.Vector3;
  private readonly lamps = { value: new THREE.Vector2() };
  private readonly wheels: { hub: THREE.Group; roll: THREE.Mesh; veil: THREE.Mesh }[] = [];
  private readonly wheel: THREE.Mesh;
  private readonly veil = new THREE.MeshStandardMaterial(VEIL);

  constructor(type: CarType, i: number) {
    const k = kit(type), s = k.spec, near = new THREE.Group(), far = new THREE.Group(), lod = new THREE.LOD(), color = s.colors[i % s.colors.length];
    const add = (to: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, cast = false) => { const o = new THREE.Mesh(g, m); o.castShadow = cast; o.receiveShadow = true; to.add(o); return o; };
    add(near, k.body, skin(type, 'vernice', this.lamps, color), true); add(near, k.body, skin(type, 'dentro', this.lamps)); add(near, k.dark, DARK); add(near, k.body, skin(type, 'vetri', this.lamps)).renderOrder = 2;
    add(near, k.plates, new THREE.MeshStandardMaterial({ map: plateTexture(i), roughness: 0.5 }));
    this.wheel = add(near, k.steer, DARK); this.wheel.position.copy(k.wheelAt); this.wheel.rotation.order = 'XZY'; this.wheel.rotation.x = -0.4;
    this.veil.color.set(k.wheel.alloy).multiplyScalar(0.55);
    for (const z of [s.front, s.rear]) for (const side of [-1, 1]) {
      const hub = new THREE.Group(), flip = new THREE.Group(); hub.position.set(side * s.track, s.radius, z); flip.rotation.y = side < 0 ? Math.PI : 0; hub.add(flip); near.add(hub);
      const roll = add(flip, k.wheel.roll, DARK), pad = add(flip, k.wheel.pad, DARK), veil = add(flip, k.wheel.blur, this.veil); pad.rotation.x = side * (z < 0 ? 1 : -1) > 0 ? -0.5 : Math.PI - 0.5; veil.visible = false; veil.renderOrder = 1;
      this.wheels.push({ hub, roll, veil });
    }
    const shade = add(near, new THREE.PlaneGeometry(2.35, 5).rotateX(-Math.PI / 2), SHADE); shade.position.y = 0.025; shade.receiveShadow = false;
    near.add(this.driver, this.cabin); this.dials = k.dials; this.driver.position.set(...s.seat);
    add(far, k.far, skin(type, 'lontano', this.lamps, color), true); add(far, k.farWheel, DARK, true);
    lod.addLevel(near, 0); lod.addLevel(far, 50); lod.position.y = -RIDE; this.group.add(lod);
  }

  /** spin: angolo delle ruote (positivo in avanti); rate: velocita' angolare; travel: lunghezza delle sospensioni. */
  pose(spin: readonly number[], rate: readonly number[], travel: readonly number[], steer: number, drop: number) {
    let fast = 0;
    this.wheels.forEach((w, i) => {
      const side = i % 2 ? 1 : -1;
      w.hub.position.y = drop + SAG - travel[i]; w.hub.rotation.y = i < 2 ? Math.max(-0.52, Math.min(0.52, steer)) : 0;
      w.roll.rotation.x = -spin[i] * side;
      const v = smooth(16, 42, Math.abs(rate[i])); fast = Math.max(fast, v); w.veil.visible = v > 0.02;
    });
    this.veil.opacity = fast * 0.82; this.wheel.rotation.z = steer * 4;
  }
  /** Libera materiali e targa; le forme restano, le usano anche le altre auto. */
  dispose() {
    this.group.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined, shared: (THREE.Material | undefined)[] = [undefined, DARK, SHADE]; if (!shared.includes(m)) { (m as THREE.MeshStandardMaterial).map?.dispose(); m!.dispose(); } });
  }
  light(front: number, rear: number) { this.lamps.value.set(front, rear); }
}
