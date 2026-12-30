/** Ingombro a terra di un veicolo: centro, direzione, mezza larghezza e mezza lunghezza. */
export interface Print { x: number; z: number; yaw: number; hx: number; hz: number }

/**
 * Vero se due veicoli si toccano, o distano meno di `gap` metri. Rettangoli orientati: basta una retta che li separa per dire di no.
 */
export function touch(a: Print, b: Print, gap = 0): boolean {
  const dx = b.x - a.x, dz = b.z - a.z, far = Math.hypot(a.hx, a.hz) + Math.hypot(b.hx, b.hz) + gap; if (dx * dx + dz * dz > far * far) return false;
  const axes = (p: Print) => { const s = Math.sin(p.yaw), c = Math.cos(p.yaw); return [[c, -s], [-s, -c]] as const; }, A = axes(a), B = axes(b);
  for (const [ux, uz] of [...A, ...B]) {
    const span = (p: Print, [r, f]: typeof A) => Math.abs(r[0] * ux + r[1] * uz) * p.hx + Math.abs(f[0] * ux + f[1] * uz) * p.hz;
    if (Math.abs(dx * ux + dz * uz) > span(a, A) + span(b, B) + gap) return false;
  }
  return true;
}

/** Distanza in piano fra un punto e l'ingombro di un veicolo; 0 se ci sta dentro. */
export function reachOf(p: Print, x: number, z: number): number {
  const dx = x - p.x, dz = z - p.z, s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - p.hx), Math.max(0, Math.abs(-dx * s - dz * c) - p.hz));
}

/** Dove sara' un veicolo fra `t` secondi, a velocita' costante. */
export const ahead = (m: { position: { x: number; z: number }; yaw: number; spec: { half: { x: number; z: number } } }, vx: number, vz: number, t: number): Print => ({ x: m.position.x + vx * t, z: m.position.z + vz * t, yaw: m.yaw, hx: m.spec.half.x, hz: m.spec.half.z });
