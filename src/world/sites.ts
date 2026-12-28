import type { HeightTile } from './heights';
import { cut as cutRail, cutAll as cutRailAll, inside, type P2 } from './railway';

/**
 * Luoghi modellati uno per uno: Palacinema, Centro professionale, Rotonda di Piazza Castello e il suo sottopasso.
 * Metri locali (x est, z sud). Piante da swissBUILDINGS3D e SWISSIMAGE 2024; sottopasso, bastioni e quote dalle tavole
 * del concorso «Valorizzazione Rotonda Piazza Castello» del Comune di Locarno, posate sull'ortofoto.
 */
const lerp = (t: P2[], v: number) => {
  if (v <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (v <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (v - t[i - 1][0])) / (t[i][0] - t[i - 1][0]);
  return t[t.length - 1][1];
};
export const distance = (p: P2[], x: number, z: number, closed = true) => {
  let d = Infinity;
  for (let i = closed ? 0 : 1; i < p.length; i++) {
    const a = p[(i + p.length - 1) % p.length], b = p[i], u = b[0] - a[0], v = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * u + (z - a[1]) * v) / (u * u + v * v || 1)));
    d = Math.min(d, Math.hypot(x - a[0] - u * t, z - a[1] - v * t));
  }
  return d;
};

// ---------------------------------------------------------------- Rotonda
const BAYS = 28, STEP = (Math.PI * 2) / BAYS;
/** 28 bastioni in calcestruzzo fra r0 e r; `turn` e' l'angolo del primo, da nord in senso orario. */
export const RING = { x: -368.4, z: 281.4, r0: 51.75, r: 55, bays: BAYS, step: STEP, turn: 0.0465, top: 9.3, box: 5.1 };
export const ringAt = (r: number, a: number): P2 => [RING.x + r * Math.sin(a), RING.z - r * Math.cos(a)];
/** Campate senza gradoni: dal sottopasso largo e dai quattro passaggi pedonali. */
export const HALL_BAYS = [0, 1, 2], TUNNEL_BAYS = [5, 12, 16, 20];
/** Centro della campata aperta dopo il bastione k. */
export const bayAngle = (k: number) => RING.turn + (k + 0.5) * STEP;
/** Quota dell'erba attorno all'anello, un valore per bastione. */
const RIM = [7.52, 7.35, 7.2, 6.95, 6.69, 6.54, 6.36, 6.25, 6.22, 6.19, 6.15, 6.2, 6.25, 6.33, 6.48, 6.66, 6.87, 7.08, 7.24, 7.45, 7.59, 7.7, 7.77, 7.81, 7.8, 7.79, 7.76, 7.64];
export const lawn = (a: number) => { const k = (((a - RING.turn) / STEP) % BAYS + BAYS) % BAYS, i = Math.floor(k); return RIM[i] + (RIM[(i + 1) % BAYS] - RIM[i]) * (k - i); };

// ---------------------------------------------------------------- Sottopasso
export const FLOOR = 3.6;
export const HALL: P2[] = [[-362.5, 201.4], [-349.4, 206.8], [-355.1, 221.8], [-360.2, 220], [-363.1, 227.3], [-334.3, 238.6], [-331.4, 231.5], [-336.3, 229.5], [-330.4, 214.7], [-316.7, 220.1], [-319.6, 210.2], [-327.3, 207.3], [-320, 188.8]];
/** Lucernari: qui il cielo entra sui resti del porto del castello. */
export const WELLS: P2[][] = [[[-343.6, 211], [-337.3, 213.5], [-339, 218.1], [-345.8, 215.4]], [[-325.3, 208.6], [-320.2, 210.6], [-317.8, 218.8], [-327.2, 215.2]]];
export const COLUMNS: P2[] = [[-352.3, 201.3], [-346.1, 199.5], [-339.9, 197.7], [-333.7, 195.9], [-327.5, 194], [-341.4, 201.3], [-329.1, 197.7], [-336.7, 203.3], [-332.1, 205.3], [-344.4, 208.9], [-339.8, 210.9], [-347.4, 216.4], [-335.1, 212.7], [-342.8, 218.2], [-350.6, 223.8], [-338.1, 220.1], [-345.9, 225.7], [-341.2, 227.6]];
/** Muro di Via Luini, da ovest a est: sopra c'e' il marciapiede, sotto Via Rusca e la piazza. */
export const LUINI: P2[] = [[-362.5, 201.4], [-320, 188.8], [-308.9, 185.4], [-293, 180.2], [-270, 173.2], [-258.5, 169.6]];
/** Apertura del sottopasso lungo il muro, in metri da est verso ovest. */
export const MOUTH: P2 = [3.4, 13.1];
const ROAD: P2[] = [[-362, 7.3], [-351, 7.1], [-343, 7], [-332, 6.8], [-320, 6.55], [-305, 6.3], [-293, 6.1], [-274, 5.85], [-258, 5.6]];
const STREET: P2[] = [[-362, 5.6], [-358, 5.3], [-353.5, 3.8], [-318, 3.8], [-305, 4.55], [-290, 4.6], [-270, 4.8], [-258, 4.9]];
export const roadY = (x: number) => lerp(ROAD, x);
export const streetY = (x: number) => lerp(STREET, x);
export const STAIR: P2[] = [[-320, 188.75], [-320.9, 185.6], [-308.2, 181.9], [-307.4, 184.9], [-308.9, 185.4]];
export const STAIR_FOOT = 4.3;
const beside = (p: P2[], d: number): P2[] => [...p, ...[...p].reverse().map(([x, z]): P2 => [x - d * 0.29, z - d * 0.957])];
const tunnel = (k: number): P2[] => { const a = bayAngle(k), w = 1.7; return ([[54.2, -w], [54.2, w], [63, w], [63, -w]] as const).map(([r, s]) => { const [x, z] = ringAt(r, a); return [x + Math.cos(a) * s, z + Math.sin(a) * s]; }); };
export const TUNNELS = TUNNEL_BAYS.map(tunnel);

// ---------------------------------------------------------------- Centro professionale
/** Sistema del fronte: origine a meta' del volume in zinco, `s` verso ovest, `out` verso il piazzale. */
export const CPT = { x: -521.7, z: 440.85, c: -0.9248, s: 0.3805, yaw: Math.atan2(-0.3805, -0.9248), floor: 7.55, plaza: 7.6, court: 4.4 };
export const cptAt = ([s, out]: P2): P2 => [CPT.x + s * CPT.c - out * CPT.s, CPT.z + s * CPT.s + out * CPT.c];
/** Contorno dell'edificio alto, volume in zinco compreso (lato 5-8). */
export const CPT_WINGS: P2[] = [[-548.7, 459.6], [-545.2, 451.3], [-537.9, 454.4], [-535.5, 447.6], [-533.1, 448.6], [-531.3, 444.8], [-517.7, 454.5], [-515.2, 453.4], [-512.1, 436.9], [-507.9, 438.5], [-506.9, 436.1], [-500.4, 439.4], [-497.3, 432.1], [-488.9, 435.7], [-508.5, 481.5], [-516.9, 477.9], [-515.1, 473.9]];
export const GYM: P2[] = [[-549.8, 505.6], [-558.3, 502], [-557.3, 499.6], [-564.7, 496.3], [-548.7, 459.6], [-532.9, 466.3], [-534, 468.9], [-526.4, 472.2], [-541.1, 506.4], [-548.8, 503.1]];
/** Cortile ribassato davanti all'ingresso: lo scavalca la passerella. */
export const COURT: P2[] = ([[-15.6, -1], [-14.5, 3], [-9, 7.4], [9, 7.4], [14.5, 3], [15.6, -1], [0, -10]] as P2[]).map(cptAt);
export const CPT_PLAZA: P2[] = [[-537, 423.6], [-521.3, 418.4], [-516.2, 430.6], [-530.3, 436.3]];

// ---------------------------------------------------------------- Palacinema
/** Pianta: angolo ovest, sud-est, est, nord. Il primo lato e' il fronte sulla piazza. */
export const PALA: P2[] = [[-305.2, 132.5], [-260.4, 157.3], [-243.1, 125.9], [-288, 101.2]];
export const PIAZZA: P2[] = [[-305, 133.3], [-310.4, 147.9], [-307.5, 145.8], [-304.6, 148.3], [-302.9, 155], [-300.8, 168.3], [-300.8, 172.9], [-293.8, 176.7], [-280, 169.6], [-264.2, 166.3], [-255.8, 165.8], [-257.5, 157.5], [-240.4, 127.5], [-242.9, 125.8], [-260.2, 157.4]];
export const ISLAND: P2[] = [[-307.5, 146.2], [-305, 148.6], [-303.4, 155], [-301.7, 160], [-301, 168.3], [-301.4, 173.2], [-304.2, 176.3], [-309.6, 177], [-314.2, 175.8], [-317.1, 171.7], [-316.7, 167.5], [-314.6, 155], [-311, 149.4]];

// ---------------------------------------------------------------- terreno
/** Scavi: dentro il poligono il terreno scende al piano. `open`: a cielo aperto; gli altri restano coperti da strada e prato. */
interface Pit { p: P2[]; y: number | ((x: number) => number); open: boolean; box: [number, number, number, number]; street?: boolean }
const REACH = 1.45; // il pendio della maglia da 1 m resta tutto dietro i muri
const pit = (p: P2[], y: Pit['y'], open: boolean, street = false): Pit => { const xs = p.map((q) => q[0]), zs = p.map((q) => q[1]); return { p, y, open, street, box: [Math.min(...xs) - 3, Math.max(...xs) + 3, Math.min(...zs) - 3, Math.max(...zs) + 3] }; };
export const PITS: Pit[] = [
  pit([...Array(112).keys()].map((i) => ringAt(RING.r, (i / 112) * Math.PI * 2)), FLOOR, true),
  pit(WELLS[0], FLOOR, true), pit(WELLS[1], FLOOR, true),
  pit(STAIR, STAIR_FOOT, true), pit(COURT, CPT.court, true),
  pit(beside(LUINI.slice(0, 2), 2.6), streetY, true, true), pit(beside(LUINI.slice(2), 2.4), streetY, true, true),
  pit(HALL, FLOOR, false), ...TUNNELS.map((t) => pit(t, FLOOR, false)),
];
const hits = (k: Pit, x: number, z: number) => x > k.box[0] && x < k.box[1] && z > k.box[2] && z < k.box[3];
/** Dove si vede il fondo dello scavo dall'alto. */
export const open = (x: number, z: number) => PITS.some((k) => k.open && hits(k, x, z) && inside(k.p, x, z));
/** Vero sotto la soletta, dove manca il cielo. */
export const covered = (x: number, z: number) => !open(x, z) && PITS.some((k) => !k.open && hits(k, x, z) && inside(k.p, x, z));
/** Buche profonde: li' il marciapiede dei dati non esiste. */
export const hollow = (x: number, z: number) => PITS.some((k) => k.open && !k.street && hits(k, x, z) && inside(k.p, x, z));
/** Dove i marciapiedi e le strisce dei dati spariscono: buche e piazze ripavimentate. */
export const bare = (x: number, z: number) => hollow(x, z) || distance(STAIR, x, z) < 0.9 || inside(PIAZZA, x, z) || inside(CPT_PLAZA, x, z);

/** Superficie vera sopra gli scavi: il rilievo a 1 m smussa i cigli dei muri, qui tornano in quota. */
export function crown(x: number, z: number, h: number): number {
  const r = Math.hypot(x - RING.x, z - RING.z);
  if (r > 53.5 && r < 58) return lawn(Math.atan2(x - RING.x, RING.z - z));
  if (x > -363.5 && x < -257.5 && z > lerp(LUINI, x) - 1.6 && distance(LUINI, x, z, false) < 3.2) return Math.max(h, roadY(x));
  if (x > -541 && x < -500 && z > 428 && z < 460 && !open(x, z) && distance(COURT, x, z) < 3.5) return Math.max(h, CPT.plaza);
  return h;
}
/** Fondo: il terreno che si calpesta sotto la soletta e dentro gli scavi. */
export function dig(x: number, z: number, h: number): number {
  let low = h;
  for (const k of PITS) {
    if (!hits(k, x, z)) continue;
    const y = Math.min(h, typeof k.y === 'number' ? k.y : k.y(x));
    if (k.open && inside(k.p, x, z)) return y;
    if (inside(k.p, x, z) || distance(k.p, x, z) < REACH) low = Math.min(low, y);
  }
  return low;
}
/** Prima si correggono i cigli, poi si scava: la superficie di sopra resta per strada, prato e marciapiedi. */
export function digTile(t: HeightTile): boolean {
  t.edit(crown);
  const top = t.copy();
  if (!t.edit(dig)) return false;
  t.top = top; t.open = open;
  return true;
}

// ---------------------------------------------------------------- cio' che i modelli sostituiscono
const NEAR = 1.7, BLOCKS = [PALA, GYM, CPT_WINGS.filter((_, i) => i !== 6 && i !== 7)].map((p) => pit(p, 0, false));
const inBlock = (k: Pit, x: number, z: number) => hits(k, x, z) && (inside(k.p, x, z) || distance(k.p, x, z) < NEAR);
export const cut = (x: number, z: number) => cutRail(x, z) || BLOCKS.some((k) => inBlock(k, x, z));
export const cutAll = (v: P2[]) => cutRailAll(v) || BLOCKS.some((k) => v.every(([x, z]) => inBlock(k, x, z)));
/** Alberi e arredi dei dati che cadono dentro muri, scavi e bastioni. */
export const taken = (x: number, z: number) => {
  const r = Math.hypot(x - RING.x, z - RING.z);
  return (r > 50 && r < 57.4) || BLOCKS.some((k) => inBlock(k, x, z)) || (hollow(x, z) && r > 50) || covered(x, z) && r < 57.4
    || (x > -363 && x < -258 && distance(LUINI, x, z, false) < 0.9) || WELLS.some((w) => distance(w, x, z) < 1) || distance(COURT, x, z) < 0.8 || inside(STAIR, x, z) || distance(STAIR, x, z) < 1;
};
