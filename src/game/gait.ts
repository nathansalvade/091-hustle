import * as THREE from 'three';
import { clamp, cycle, mix, smooth, type Key } from './shape';
import { lerpAngle, type Figure } from './figure';

const deg = Math.PI / 180, wave = (k: Key[]) => { const f = cycle(k); return (p: number) => f(p) * deg; };
/** Angoli delle articolazioni durante un ciclo (0 = il tallone tocca terra), dagli andamenti tipici dell'analisi del passo. */
const WALK = {
  hip: wave([[0, 29], [0.1, 25], [0.2, 16], [0.3, 6], [0.4, -4], [0.5, -11], [0.6, -4], [0.7, 14], [0.8, 27], [0.9, 32]]),
  knee: wave([[0, 5], [0.07, 14], [0.14, 18], [0.24, 13], [0.38, 6], [0.5, 12], [0.6, 36], [0.7, 60], [0.77, 58], [0.88, 24], [0.95, 5]]),
  ankle: wave([[0, 1], [0.07, -7], [0.16, 0], [0.3, 6], [0.44, 11], [0.54, 0], [0.62, -18], [0.72, -6], [0.85, 2]]),
};
const RUN = {
  hip: wave([[0, 38], [0.1, 32], [0.2, 16], [0.3, -4], [0.38, -14], [0.46, -8], [0.57, 14], [0.68, 40], [0.8, 58], [0.9, 50]]),
  knee: wave([[0, 20], [0.08, 38], [0.16, 42], [0.27, 28], [0.36, 18], [0.45, 42], [0.56, 88], [0.66, 106], [0.76, 92], [0.88, 44], [0.95, 20]]),
  ankle: wave([[0, 4], [0.09, 18], [0.18, 24], [0.29, 4], [0.38, -24], [0.48, -20], [0.62, -4], [0.8, 4]]),
};
/** Metri percorsi in un ciclo di due passi: cresce con la velocita', cosi' i piedi non pattinano. */
export const stride = (v: number) => 0.85 + 0.41 * v;

export interface Motion { phase: number; speed: number; facing: number; /** quanto curva, rad/s */ turn: number; /** 0 a terra, 1 in aria */ air: number; vy: number; /** molleggio dell'atterraggio */ land: number; time: number }

export function pose(f: Figure, m: Motion) {
  const b = f.bones, run = smooth(3, 5.4, m.speed), go = smooth(0.05, 1.3, m.speed), rest = 1 - go, amp = go * mix(mix(0.72, 1, smooth(0.8, 2.2, m.speed)), 1, run), p = m.phase, w = Math.PI * 2;
  const blend = (k: 'hip' | 'knee' | 'ankle', c: number) => mix(WALK[k](c), RUN[k](c), run) * amp;
  f.reset(); f.g.rotation.set(0, m.facing, 0);
  const breath = Math.sin(m.time * 1.7), sway = Math.sin(m.time * 0.55) * rest, lean = mix(0.035, 0.17, run) * go, bank = Math.max(-0.16, Math.min(0.16, m.turn * m.speed * 0.012));
  // bacino: ruota e si inclina a ogni passo; busto e spalle compensano
  b.hips.rotation.set(-lean * 0.55, Math.sin(p * w + 0.9) * mix(0.09, 0.13, run) * go, Math.cos(p * w - 0.5) * 0.055 * go + bank);
  b.hips.position.x += Math.cos(p * w - 0.9) * -0.022 * go * (1 - run * 0.6) + sway * 0.022;
  b.spine.rotation.set(-lean * 0.35, -b.hips.rotation.y * 0.8, -b.hips.rotation.z * 0.75 + bank * 0.3);
  b.chest.rotation.set(-lean * 0.3 + breath * 0.008 * rest - 0.012, -b.hips.rotation.y * mix(1.0, 1.35, run), -b.hips.rotation.z * 0.2);
  b.neck.rotation.set(lean * 0.5, b.hips.rotation.y * 0.5, 0);
  const look = rest * smooth(0.55, 0.9, Math.sin(m.time * 0.31)) * Math.sin(m.time * 0.62) * 0.55;
  b.head.rotation.set(lean * 0.55 + sway * 0.02, b.hips.rotation.y * 0.45 + look, -bank * 0.6);
  for (const s of [0, 1] as const) {
    const k = s ? 1 : -1, c = p + s * 0.5, thigh = b[`thigh${s}`], shin = b[`shin${s}`], foot = b[`foot${s}`], arm = b[`arm${s}`], fore = b[`fore${s}`], hand = b[`hand${s}`];
    const hip = blend('hip', c), knee = blend('knee', c) + rest * 0.045;
    thigh.rotation.set(hip + rest * 0.02 - b.hips.rotation.x * 0.9, -k * 0.09 * rest, -b.hips.rotation.z + k * (0.035 * rest - 0.02 * go) - sway * 0.025); shin.rotation.set(-knee, 0, 0);
    foot.rotation.set(blend('ankle', c) + rest * 0.025 + lean * 0.1, -k * mix(0.06, 0.16, rest), 0);
    // braccia opposte alle gambe, gomiti piegati in corsa; le mani restano morbide
    const swing = -Math.cos((c - 0.02) * w), fwd = swing * mix(0.36, 0.72, run) * go;
    arm.rotation.set(fwd + mix(0.02, -0.08, run) + lean * 0.4, 0, k * (0.075 + breath * 0.006 * rest + run * 0.07) - b.chest.rotation.z * 0.5); if (run) arm.rotation.y = k * -0.12 * run;
    fore.rotation.set(mix(0.2 + Math.max(0, swing) * 0.32 * go, 1.45 + swing * 0.25, run), k * 0.1 + k * run * 0.35, 0); hand.rotation.set(0.08 + swing * 0.08 * go, 0, k * -0.04);
  }
  // salto: ginocchia raccolte in salita, gambe che cercano il suolo in discesa
  if (m.air > 0) {
    const a = m.air, up = smooth(-3, 3, m.vy), to = (n: 'thigh0' | 'thigh1' | 'shin0' | 'shin1' | 'foot0' | 'foot1' | 'arm0' | 'arm1' | 'fore0' | 'fore1', x: number, z = 0) => { const r = b[n].rotation; r.x = lerpAngle(r.x, x, a); r.z = lerpAngle(r.z, z, a); };
    to('thigh0', mix(0.42, 0.95, up)); to('shin0', -mix(0.45, 1.25, up)); to('foot0', mix(0.05, -0.35, up)); to('thigh1', mix(0.12, -0.12, up)); to('shin1', -mix(0.3, 0.75, up)); to('foot1', mix(-0.1, -0.5, up));
    to('arm0', mix(0.25, 0.75, up), -0.45); to('arm1', mix(0.1, -0.35, up), 0.5); to('fore0', 0.8); to('fore1', 0.7);
  }
  // atterraggio: le gambe si piegano e assorbono
  if (m.land > 0) { const l = m.land; for (const s of [0, 1] as const) { b[`thigh${s}`].rotation.x += l * 0.6; b[`shin${s}`].rotation.x -= l * 1.05; b[`foot${s}`].rotation.x += l * 0.45; b[`arm${s}`].rotation.z += (s ? 1 : -1) * l * 0.25; } b.spine.rotation.x -= l * 0.22; }
  // il piede d'appoggio sta a terra; in corsa c'e' un breve volo fra un appoggio e l'altro
  const half = (p * 2) % 1, fly = run * Math.max(0, Math.sin(((half - 0.72) / 0.28) * Math.PI)) * +(half > 0.72) * 0.05;
  b.hips.position.y -= f.lowest() * (1 - m.air); b.hips.position.y += fly - 0.004 + m.air * 0.02;
}

/** Al volante: bacino sul sedile, mani sulla corona. `low` da 0 a 1: quanto si sta sdraiati; `floor`: pianale rispetto al sedile. */
export function sit(f: Figure, steer: number, low: number, floor = -0.19) {
  const b = f.bones, hip = 0.12 - low * 0.05, back = 0.3 + low * 0.34, thigh = 1.62 + (low < 1 ? low * 0.4 : 0); f.reset(); f.g.rotation.set(0, 0, 0); b.hips.position.set(0, hip, 0.13);
  b.hips.rotation.x = back; b.spine.rotation.x = -0.06; b.chest.rotation.x = -0.05; b.neck.rotation.x = -0.1 - low * 0.16; b.head.rotation.x = -0.09 - low * 0.18; b.head.rotation.y = steer * 0.5;
  // la gamba si distende quanto serve perche' la scarpa posi sul pianale
  const l = 0.42 * f.leg, shin = Math.acos(clamp((hip - l * Math.cos(thigh) - floor - 0.12) / l, 0.05, 0.98));
  for (const s of [0, 1] as const) {
    const k = s ? 1 : -1;
    b[`thigh${s}`].rotation.set(thigh - back, k * -0.12, k * 0.08); b[`shin${s}`].rotation.x = shin - thigh; b[`foot${s}`].rotation.x = 0.45 - shin;
    b[`arm${s}`].rotation.set(0.62 - low * 0.12 + k * steer * 0.35, 0, k * 0.12); b[`fore${s}`].rotation.set(0.62 - k * steer * 0.25, k * 0.25, 0); b[`hand${s}`].rotation.set(0.1, 0, 0);
  }
}

export type Gesture = 'telefono' | 'schermo' | 'braccia';
/** Gesti sopra la camminata o la sosta: cambiano solo busto e braccia. */
export function gesture(f: Figure, kind: Gesture, time: number) {
  const b = f.bones, w = Math.sin(time * 1.3) * 0.04;
  if (kind === 'telefono') { b.arm1.rotation.set(0.62 + w, 0, 0.34); b.fore1.rotation.set(2.28, 0.5, 0); b.hand1.rotation.set(0.15, 0, -0.2); b.head.rotation.z -= 0.09; b.head.rotation.y -= 0.08; }
  else if (kind === 'schermo') { b.arm1.rotation.set(0.42 + w, 0, 0.05); b.fore1.rotation.set(1.42, 0.45, 0); b.hand1.rotation.set(0.1, 0, 0); b.neck.rotation.x -= 0.14; b.head.rotation.set(-0.3, 0.06, 0); }
  else for (const s of [0, 1] as const) { const k = s ? 1 : -1; b[`arm${s}`].rotation.set(0.5 + s * 0.06, k * 0.15, k * 0.16); b[`fore${s}`].rotation.set(1.5 + s * 0.12, k * 1.05, 0); b[`hand${s}`].rotation.set(0, 0, 0); }
}

/** Seduti su una panchina alta 47 cm, piedi a terra. */
export function bench(f: Figure, time: number, yaw: number) {
  const b = f.bones, l = 0.42 * f.leg, sway = Math.sin(time * 0.5) * 0.03, look = Math.sin(time * 0.37) * Math.max(0, Math.sin(time * 0.21)) * 0.6; f.reset(); f.g.rotation.set(0, yaw, 0);
  b.hips.position.set(0, 0.56 + 0.02 * f.leg, 0.06); b.hips.rotation.x = 0.18; b.spine.rotation.x = -0.08; b.chest.rotation.set(-0.06 + sway * 0.4, 0, 0); b.head.rotation.set(-0.04, look, 0);
  const thigh = 1.5, shin = Math.acos(clamp((0.56 - 0.12 - l * Math.cos(thigh) + (1 - f.leg) * -0.04) / l, 0.2, 0.995));
  for (const s of [0, 1] as const) { const k = s ? 1 : -1; b[`thigh${s}`].rotation.set(thigh - 0.18, k * -0.1, k * 0.07); b[`shin${s}`].rotation.x = shin * (s ? 0.75 : 1) - thigh; b[`foot${s}`].rotation.x = -shin * (s ? 0.75 : 1) * 0.6; b[`arm${s}`].rotation.set(0.5, 0, k * 0.12); b[`fore${s}`].rotation.set(0.75, k * 0.35, 0); b[`hand${s}`].rotation.x = -0.25; }
}

/** Due segmenti lunghi `a` e `b` che raggiungono un punto `f` metri avanti e `d` metri sotto: angoli del primo e del secondo dalla verticale. `side` dice da che parte si piega. */
function reach(a: number, b: number, f: number, d: number, side: number): [number, number] {
  const l = clamp(Math.hypot(f, d), Math.abs(a - b) + 0.01, a + b - 0.004), base = Math.atan2(f, d);
  return [base + side * Math.acos(clamp((a * a + l * l - b * b) / (2 * a * l), -1, 1)), base - side * Math.acos(clamp((b * b + l * l - a * a) / (2 * b * l), -1, 1))];
}
const X = new THREE.Vector3(1, 0, 0), t0 = new THREE.Vector3(), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(), t3 = new THREE.Vector3(), turn = new THREE.Quaternion();
/** Porta il polso in un punto dato rispetto alla spalla, nel riferimento del petto; il gomito resta basso e in fuori. */
function grasp(f: Figure, s: 0 | 1, at: THREE.Vector3) {
  const arm = f.bones[`arm${s}`], fore = f.bones[`fore${s}`], hand = f.bones[`hand${s}`], a = fore.position.length(), c = hand.position.length(), d = clamp(at.length(), Math.abs(a - c) + 0.01, a + c - 0.003), u = t1.copy(at).normalize();
  const open = Math.acos(clamp((a * a + d * d - c * c) / (2 * a * d), -1, 1)), side = t2.set((s ? 1 : -1) * 0.7, -0.7, 0.35); side.addScaledVector(u, -side.dot(u)).normalize();
  const elbow = side.multiplyScalar(Math.sin(open)).addScaledVector(u, Math.cos(open)); arm.quaternion.setFromUnitVectors(t3.copy(fore.position).normalize(), elbow);
  const rest = u.multiplyScalar(d).addScaledVector(elbow, -a).normalize().applyQuaternion(turn.copy(arm.quaternion).invert()); fore.quaternion.setFromUnitVectors(t3.copy(hand.position).normalize(), rest); hand.rotation.set(-0.45, 0, 0);
}
/** In bicicletta: mani sul manubrio, piedi sui pedali; `crank` in radianti. Il gruppo della figura sta all'origine della bici. */
export function ride(f: Figure, crank: number, pedalling: number) {
  const b = f.bones, L = f.leg, back = -0.34; f.reset(); f.g.rotation.set(0, 0, 0);
  b.hips.position.set(0, 1.0 + (L - 1) * 0.3, 0.27); b.hips.rotation.x = back; b.spine.rotation.x = -0.1; b.chest.rotation.x = -0.06; b.neck.rotation.x = 0.16; b.head.rotation.x = 0.22;
  const thigh = 0.42 * L, shin = 0.42 * L, hip = b.thigh0.position, hy = b.hips.position.y + hip.y * Math.cos(back) - hip.z * Math.sin(back), hz = b.hips.position.z + hip.y * Math.sin(back) + hip.z * Math.cos(back);
  for (const s of [0, 1] as const) {
    const k = s ? 1 : -1, a = crank * pedalling + (s ? Math.PI : 0) + 0.9, py = 0.29 + Math.cos(a) * 0.165 + 0.105, pz = 0.1 - Math.sin(a) * 0.165 + 0.07, [t, q] = reach(thigh, shin, hz - pz, hy - py, 1);
    b[`thigh${s}`].rotation.set(t - back, 0, k * 0.02); b[`shin${s}`].rotation.x = q - t; b[`foot${s}`].rotation.x = -q - 0.12;
    // spalla: posizione ottenuta dalle rotazioni del busto, tutte attorno allo stesso asse
    let y = b.hips.position.y, z = b.hips.position.z, r = back; for (const n of ['spine', 'chest', `arm${s}`] as const) { const p = b[n].position; y += p.y * Math.cos(r) - p.z * Math.sin(r); z += p.y * Math.sin(r) + p.z * Math.cos(r); if (n !== `arm${s}`) r += b[n].rotation.x; }
grasp(f, s, t0.set(k * 0.262, 1.075, -0.165).sub(t1.set(b[`arm${s}`].position.x, y, z)).applyAxisAngle(X, -r));
  }
}
