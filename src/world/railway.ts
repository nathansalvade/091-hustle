import type { HeightTile } from './heights';

/**
 * Piano della stazione di Locarno-Muralto, in metri locali (x est, z sud).
 * Tracciati da OpenStreetMap, sagome dall'ortofoto SWISSIMAGE 2024, quote da swissALTI3D e swissSURFACE3D.
 */
export type P2 = [number, number];

const lerp = (t: P2[], x: number) => {
  if (x <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * (x - t[i - 1][0])) / (t[i][0] - t[i - 1][0]);
  return t[t.length - 1][1];
};

/** Piano della massicciata: mediana del rilievo lungo i binari, senza gobbe. */
const BED: P2[] = [[290, 11.35], [320, 11.58], [345, 11.75], [370, 11.85], [400, 11.9]];
export const bed = (x: number) => lerp(BED, x);
/** Marciapiede: 55 cm sopra il piano del ferro. */
export const platformY = (x: number) => bed(x) + 0.72;
export const RAIL = 0.17;
export const FLOOR = platformY(200);
const WALK: P2[] = [[209, FLOOR], [217, 12.45], [227, 12.68], [241, 12.68], [253, 12.5], [264, 12.2], [282, 12.1]];
export const walkY = (x: number) => lerp(WALK, x);

/** Spezzata con le svolte raccordate da curve tangenti. */
export function curve(p: P2[], reach = 16): P2[] {
  const out: P2[] = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1], p[i], p[i + 1]], la = Math.hypot(b[0] - a[0], b[1] - a[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const r = Math.min(reach, la * 0.48, lc * 0.48), s: P2 = [b[0] + ((a[0] - b[0]) * r) / la, b[1] + ((a[1] - b[1]) * r) / la], e: P2 = [b[0] + ((c[0] - b[0]) * r) / lc, b[1] + ((c[1] - b[1]) * r) / lc];
    for (let k = 0; k <= 6; k++) { const t = k / 6, u = 1 - t; out.push([u * u * s[0] + 2 * u * t * b[0] + t * t * e[0], u * u * s[1] + 2 * u * t * b[1] + t * t * e[1]]); }
  }
  out.push(p[p.length - 1]);
  return out;
}

export interface Track { n: string; p: P2[]; wood: boolean; stop: boolean }
const track = (n: string, wood: boolean, stop: boolean, p: P2[]): Track => ({ n, wood, stop, p: curve(p) });
export const TRACKS: Track[] = [
  track('1', true, true, [[210.4, -353.8], [242.57, -352.29], [411.37, -342.9], [605.19, -332.63], [670.91, -329.06], [702.09, -327.4], [725.25, -326.24], [749.5, -324.9]]),
  track('2', false, true, [[213.6, -357.55], [242.76, -355.97], [416.67, -346.87], [476.49, -343.98], [605.17, -337.06], [639.62, -335.35], [659.98, -333.22], [677.21, -330.1], [688.38, -328.58], [702.09, -327.4]]),
  track('3', true, true, [[235.1, -366.95], [260.61, -365.5], [419.83, -356.28], [432.28, -355.53], [448.69, -353.21], [468.21, -349.87], [486.15, -347.98], [517.51, -346.13], [587.69, -343.91], [613.78, -340.64], [659.98, -333.22]]),
  track('4', false, true, [[238.9, -370.07], [387.37, -362.25], [406.85, -360.49], [448.69, -353.21]]),
  track('5', true, true, [[302.56, -372.72], [385.66, -368.13], [408.68, -365.93], [490.4, -349.86], [517.51, -346.13]]),
  track('6', true, true, [[505.85, -333.1], [593.9, -328.53], [631.23, -327.95], [652.66, -328.6], [670.91, -329.06]]),
];

/** z del binario in un punto x (tutti corrono da ovest a est). */
export const trackZ = (t: Track, x: number) => lerp(t.p, x);
/** Tratto di binario spostato di lato: positivo verso sud. */
export function offset(t: Track, d: number, x0: number, x1: number, step = 8): P2[] {
  const n = Math.ceil((x1 - x0) / step), out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const x = x0 + ((x1 - x0) * i) / n, s = (trackZ(t, x + 0.5) - trackZ(t, x - 0.5)), l = Math.hypot(1, s);
    out.push([x - (s / l) * d, trackZ(t, x) + d / l]);
  }
  return out;
}

const back = <T>(a: T[]) => [...a].reverse();
const EDGE = 1.68;
/** Fronte posteriore del fabbricato viaggiatori. */
export const backWall = (x: number) => -331 + (x - 219.17) * 0.0483 - 14.6;

export const PLATFORM_1: P2[] = [...offset(TRACKS[0], EDGE, 207, 489, 6), [489.5, -333.4], [466, -333.4], [464, -330.2], [450, -328.6], [436, -328.2], [420, -329.3], [410, -330.8], [395, -333.6], [380, -336], [368, -337.8], [357, -337.8], [302, -340.2], [264, -342.4], [263.3, backWall(263.3)], [207, backWall(207)]];
export const PLATFORM_23: P2[] = [[207, -365.9], [215.4, -365.55], [231, -364.75], ...offset(TRACKS[2], EDGE, 239, 440), [446, -351.9], ...back(offset(TRACKS[1], -EDGE, 215, 446)), [207, -359.3]];
export const CONCOURSE: P2[] = [[186.8, -345.4], [207, -346.2], [207, -366], [186.8, -355.6]];
export const WALKWAY: P2[] = [[207, -366], [209, -366.9], [218, -371], [228, -376.3], [237, -378.7], [253, -377.8], [253, -382.5], [264.5, -382], [264.5, -379.9], [282, -379], [282, -372.6], [253, -372.8], [235.5, -373.4], [226, -371.2], [218.5, -367.6], [209.5, -365.5], [207, -365.4]];
export const YARD: P2[] = [[207, -365.8], [209.5, -365.6], [218.5, -367.8], [226, -371.4], [235.5, -373.5], [253, -372.9], [282, -372.7], [290, -373], [295, -375.2], [314, -374.2], [356, -372.2], [385, -371], [402, -369.6], [425, -365.4], [455, -359.8], [470, -357], [486, -352.6], [500, -351], [534, -350.5], [560, -350.4], [598, -347.5], [615, -344.8], [640, -339.5], [660, -336.2], [690, -331.5], [720, -329.4], [749.4, -328.4],
  [749.4, -322.4], [715, -323.5], [690, -325], [650, -325.8], [600, -326.3], [560, -327.2], [545, -328.4], [530, -328.6], [506, -330.6], [492, -331.5], [489, -335], [411, -339.6], [242, -349], [207, -350.8]];
const plan = (p: P2[]) => p.map(([u, v]): P2 => [219.17 + u * 0.99883 + v * 0.0483, -331 + u * 0.0483 - v * 0.99883]);
/** Pavimento del fabbricato e della terrazza. */
export const HOUSE = plan([[-17, 14.6], [43.8, 14.6], [43.8, -1.62], [-17, -1.62]]);
/** Lo stesso, con la gradinata sulla piazza. */
const FOOT = plan([[-17, 14.6], [43.8, 14.6], [43.8, -3.5], [-17, -3.5]]);
/** Bordo del percorso coperto verso la strada, che gli sta quasi a livello. */
const KERB: P2[] = [[186.8, -355.6], [207, -366], [209, -366.9], [218, -371], [228, -376.3], [237, -378.7], [253, -377.8], [253, -382.5], [264.5, -382], [264.5, -379.9], [282, -379]];
const near = (x: number, z: number) => KERB.some((b, i) => { if (!i) return false; const a = KERB[i - 1], u = b[0] - a[0], v = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * u + (z - a[1]) * v) / (u * u + v * v))); return Math.hypot(x - a[0] - u * t, z - a[1] - v * t) < 1.7; });

/** Scale verso i sottopassi: si scende da ovest a est. */
export interface Pit { x0: number; x1: number; z0: number; z1: number; steps: number; run: number; y: number }
export const PITS: Pit[] = [
  { x0: 429.8, x1: 437.4, z0: -336.2, z1: -333.4, steps: 15, run: 0.31, y: platformY(430) },
  { x0: 430.6, x1: 438, z0: -351.8, z1: -349.2, steps: 15, run: 0.31, y: platformY(430) },
  { x0: 264.6, x1: 281, z0: -377.6, z1: -373.9, steps: 30, run: 0.34, y: 12.18 },
];
export const RISE = 0.17;

/** Sottovia pedonale: qui la ferrovia passa su un ponticello. */
export const UNDERPASS: P2 = [723.5, 735.5];
/** Cavalcavia di Via San Vittore: x dei bordi a nord e a sud. */
export const BRIDGE = { north: { z: -352.6, x0: 537, x1: 544.8, y: 17.88 }, south: { z: -326.8, x0: 534.8, x1: 543.2, y: 17.7 }, thick: 0.75 };

export function inside(p: P2[], x: number, z: number) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}

/** Terreno sotto la stazione: spianato sotto binari, marciapiedi e scale, che sono modellati a parte. */
export function grade(x: number, z: number, h: number): number {
  if (x < 185 || x > 750 || z < -384 || z > -320) return h;
  for (const p of PITS) if (x > p.x0 - 0.6 && x < p.x1 + 0.9 && z > p.z0 - 0.9 && z < p.z1 + 0.9) return p.y - p.steps * RISE - 0.5;
  if ((x < UNDERPASS[0] || x > UNDERPASS[1]) && inside(YARD, x, z)) return bed(x) - 0.45;
  if (inside(FOOT, x, z)) return Math.min(h, 10.95);
  if (inside(PLATFORM_1, x, z) || inside(PLATFORM_23, x, z)) return Math.min(h, platformY(x) - 0.45);
  if (near(x, z)) return walkY(x) - 0.05;
  if (inside(CONCOURSE, x, z) || inside(WALKWAY, x, z)) return Math.min(h, walkY(x) - 0.06);
  return h;
}

export const gradeTile = (t: HeightTile) => t.edit(grade);

/** Volumi generici da togliere: li sostituisce il modello della stazione [xMin, xMax, zMin, zMax]. */
export const CUT: [number, number, number, number][] = [
  [176.5, 264, -356, -312.9], [183, 360, -354.3, -337.5], [183, 266, -378.2, -352], [252, 266, -382.5, -371], [208, 376, -366.7, -350], [313, 357, -382.5, -371],
];
export const cut = (x: number, z: number) => CUT.some(([a, b, c, d]) => x > a && x < b && z > c && z < d);
/** Vero se tutti i vertici stanno in uno stesso riquadro. */
export const cutAll = (v: P2[]) => CUT.some(([a, b, c, d]) => v.every(([x, z]) => x > a && x < b && z > c && z < d));
