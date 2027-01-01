import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { PropsData } from './data';
import { paint } from './props';
import { font, Signs } from './signs';

type Draw = (g: CanvasRenderingContext2D, w: number, h: number) => void;
const RED = '#c8141c', BLUE = '#1b4f9c', INK = '#111315', WHITE = '#f6f6f2';

const poly = (g: CanvasRenderingContext2D, p: [number, number][], fill: string) => { g.fillStyle = fill; g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
const disc = (g: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) => { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
const word = (g: CanvasRenderingContext2D, t: string, x: number, y: number, px: number, fill: string, room = 1e9) => { g.fillStyle = fill; g.font = font(px); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y, room); };
const ngon = (n: number, c: number, r: number, turn: number): [number, number][] => [...Array(n).keys()].map((i) => { const a = (i / n) * Math.PI * 2 + turn; return [c + Math.cos(a) * r, c + Math.sin(a) * r]; });
const panel = (g: CanvasRenderingContext2D, w: number, h: number, fill: string) => { g.fillStyle = WHITE; g.beginPath(); g.roundRect(1, 1, w - 2, h - 2, w * 0.06); g.fill(); g.fillStyle = fill; g.beginPath(); g.roundRect(w * 0.03, w * 0.03, w * 0.94, h - w * 0.06, w * 0.045); g.fill(); };
const limit = (n: string): Draw => (g, w) => { disc(g, w / 2, w / 2, w / 2 - 1, WHITE); disc(g, w / 2, w / 2, w * 0.485, RED); disc(g, w / 2, w / 2, w * 0.375, WHITE); word(g, n, w / 2, w * 0.53, w * (n.length > 2 ? 0.36 : 0.46), INK); };
/** Figura che cammina: testa, busto e gambe in pochi tratti. */
const walker = (g: CanvasRenderingContext2D, x: number, y: number, s: number, c: string) => {
  disc(g, x + s * 0.03, y - s * 0.4, s * 0.085, c); g.strokeStyle = c; g.lineCap = g.lineJoin = 'round';
  const l = (w: number, ...p: number[]) => { g.lineWidth = s * w; g.beginPath(); for (let i = 0; i < p.length; i += 2) g.lineTo(x + p[i] * s, y + p[i + 1] * s); g.stroke(); };
  l(0.16, 0, -0.23, -0.02, 0.05); l(0.085, -0.02, 0.05, 0.1, 0.22, 0.16, 0.44); l(0.085, -0.02, 0.05, -0.09, 0.25, -0.22, 0.42); l(0.06, 0.02, -0.24, 0.16, -0.08, 0.25, -0.04); l(0.06, -0.02, -0.24, -0.15, -0.12, -0.16, 0.03);
};

/** Segnali svizzeri disegnati nel codice (ordinanza sulla segnaletica stradale): larghezza, altezza, disegno. */
const FACES: Record<string, [number, number, Draw]> = {
  stop: [0.6, 0.6, (g, w) => { poly(g, ngon(8, w / 2, w * 0.535, Math.PI / 8), WHITE); poly(g, ngon(8, w / 2, w * 0.505, Math.PI / 8), RED); word(g, 'STOP', w / 2, w * 0.53, w * 0.31, WHITE); }],
  precedenza: [0.75, 0.66, (g, w, h) => { poly(g, [[1, 1], [w - 1, 1], [w / 2, h - 1]], RED); poly(g, [[w * 0.17, h * 0.12], [w * 0.83, h * 0.12], [w / 2, h * 0.75]], WHITE); }],
  pedoni: [0.6, 0.6, (g, w, h) => { panel(g, w, h, BLUE); poly(g, [[w / 2, h * 0.13], [w * 0.9, h * 0.84], [w * 0.1, h * 0.84]], WHITE); for (let i = 0; i < 4; i++) { g.fillStyle = INK; g.fillRect(w * (0.25 + i * 0.14), h * 0.77, w * 0.075, h * 0.045); } walker(g, w * 0.5, h * 0.54, w * 0.44, INK); }],
  divieto: [0.6, 0.6, (g, w) => { disc(g, w / 2, w / 2, w / 2 - 1, WHITE); disc(g, w / 2, w / 2, w * 0.475, RED); g.fillStyle = WHITE; g.fillRect(w * 0.16, w * 0.41, w * 0.68, w * 0.18); }],
  sensounico: [0.6, 0.6, (g, w, h) => { panel(g, w, h, BLUE); g.fillStyle = WHITE; g.fillRect(w * 0.43, h * 0.36, w * 0.14, h * 0.5); poly(g, [[w * 0.5, h * 0.12], [w * 0.75, h * 0.44], [w * 0.25, h * 0.44]], WHITE); }],
  zona30: [0.7, 0.85, (g, w, h) => { panel(g, w, h, WHITE); g.strokeStyle = INK; g.lineWidth = w * 0.012; g.strokeRect(w * 0.045, w * 0.045, w * 0.91, h - w * 0.09); word(g, 'ZONA', w / 2, h * 0.17, w * 0.2, INK); g.save(); g.translate(w * 0.17, h * 0.33); limit('30')(g, w * 0.66, w * 0.66); g.restore(); }],
  incontro: [0.7, 0.85, (g, w, h) => {
    panel(g, w, h, BLUE); poly(g, [[w * 0.55, h * 0.3], [w * 0.74, h * 0.14], [w * 0.93, h * 0.3], [w * 0.93, h * 0.56], [w * 0.55, h * 0.56]], WHITE); g.fillStyle = BLUE; g.fillRect(w * 0.69, h * 0.39, w * 0.1, h * 0.17);
    walker(g, w * 0.33, h * 0.36, h * 0.4, WHITE); disc(g, w * 0.5, h * 0.55, w * 0.035, WHITE); g.save(); g.translate(w * 0.31, h * 0.62); limit('20')(g, w * 0.38, w * 0.38); g.restore();
  }],
  limite50: [0.6, 0.6, limit('50')], limite60: [0.6, 0.6, limit('60')], limite80: [0.6, 0.6, limit('80')], limite40: [0.6, 0.6, limit('40')], limite70: [0.6, 0.6, limit('70')], limite100: [0.6, 0.6, limit('100')], limite120: [0.6, 0.6, limit('120')],
};

/** Quota del bordo basso dei segnali: ci si passa sotto a piedi. */
const LOW = 2.1, POLE = 0x8b9194;

const post = (h: number) => paint(new THREE.CylinderGeometry(0.03, 0.03, h, 8).translate(0, h / 2, 0), POLE);

/** Cartello di inizio localita': blu sulle strade principali, bianco sulle altre. */
export interface Board { x: number; y: number; z: number; yaw: number; name: string; main: boolean }

/** Segnali verticali e targhe delle vie: una maglia per i pali, una per le facce. `sheet`: lato in pixel del foglio dei disegni. */
export function roadSigns(p: Pick<PropsData, 'signs' | 'plates'> & { boards?: readonly Board[] }, lift: (x: number, z: number) => number, poles: THREE.Material, pole: (x: number, y: number, z: number, h: number) => void, sheet = 2048) {
  const atlas = new Signs(sheet), group = new THREE.Group(), metal: THREE.BufferGeometry[] = [], m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
  const place = (x: number, y: number, z: number, yaw: number, ox: number, oy: number, oz: number) => m.makeRotationAxis(up, yaw).setPosition(x + Math.cos(yaw) * ox + Math.sin(yaw) * oz, y + oy, z - Math.sin(yaw) * ox + Math.cos(yaw) * oz).clone();
  for (const [kind, list] of Object.entries(p.signs)) {
    const f = FACES[kind];
    if (!f) throw new Error(`Segnale sconosciuto: ${kind}`);
    for (const [x, y0, z, yaw] of list) {
      const y = y0 + lift(x, z), top = LOW + f[1];
      atlas.add(place(x, y, z, yaw, 0, LOW + f[1] / 2, 0.036), kind, f[0], f[1], f[2], 210);
      metal.push(post(top).translate(x, y, z)); pole(x, y, z, top);
    }
  }
  for (const [x, y0, z, n1, a1, n2, a2] of p.plates) {
    const y = y0 + lift(x, z);
    ([[n1, a1, 2.72], [n2, a2, 2.44]] as const).forEach(([name, a, h]) => {
      const w = Math.min(1.35, 0.3 + name.length * 0.056), draw: Draw = (g, pw, ph) => { g.fillStyle = WHITE; g.fillRect(0, 0, pw, ph); g.fillStyle = '#123f86'; g.fillRect(3, 3, pw - 6, ph - 6); word(g, name, pw / 2, ph * 0.54, ph * 0.56, WHITE, pw - 22); };
      for (const back of [0, Math.PI]) atlas.add(place(x + Math.cos(a) * (w / 2 + 0.05), y, z - Math.sin(a) * (w / 2 + 0.05), a + back, 0, h, 0.012), `via ${name}`, w, 0.22, draw, 200);
    });
    metal.push(post(2.86).translate(x, y, z)); pole(x, y, z, 2.86);
  }
  for (const { x, y, z, yaw, name, main } of p.boards ?? []) {
    const w = Math.max(1.3, Math.min(2.1, 0.35 + name.length * 0.13)), ink = main ? WHITE : INK;
    atlas.add(place(x, y, z, yaw, 0, 1.75, 0.04), `località ${name} ${main}`, w, 0.6, (g, pw, ph) => { panel(g, pw, ph, main ? BLUE : WHITE); g.strokeStyle = ink; g.lineWidth = ph * 0.03; g.strokeRect(ph * 0.09, ph * 0.09, pw - ph * 0.18, ph * 0.82); word(g, name, pw / 2, ph * 0.53, ph * 0.46, ink, pw - ph * 0.4); }, 200);
    for (const s of [-1, 1]) { const q = place(x, y, z, yaw, s * (w / 2 - 0.15), 0, 0).elements; metal.push(post(2.05).translate(q[12], y, q[14])); pole(q[12], y, q[14], 2.05); }
  }
  if (!metal.length) return group;
  const mat = new THREE.MeshStandardMaterial({ map: atlas.texture, alphaTest: 0.5, roughness: 0.45, side: THREE.DoubleSide });
  // il retro dei segnali e' lamiera grigia, non il disegno allo specchio
  mat.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\nif(!gl_FrontFacing) diffuseColor.rgb=vec3(.42,.44,.45);'); };
  const faces = atlas.mesh(mat), stems = new THREE.Mesh(mergeGeometries(metal), poles);
  faces.castShadow = stems.castShadow = true; stems.receiveShadow = true;
  group.add(faces, stems);
  return group;
}
