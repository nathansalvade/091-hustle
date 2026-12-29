import * as THREE from 'three';

/**
 * Luce di tutti i lampioni e delle vetrine in una sola mappa vista dall'alto, un texel per metro: ogni materiale la legge con una
 * lettura di texture, invece di calcolare una luce vera per lampione. Gli edifici fanno ombra; i muri ricevono la luce di lato.
 */
export interface Glow { x: number; y: number; z: number; /** quota del suolo sotto la luce */ ground: number; power: number; reach: number; /** verso in cui illumina (vetrine) */ face?: readonly [number, number] }
export interface Plan { x0: number; z0: number; w: number; h: number }

/** Irraggiamento massimo che la mappa sa scrivere e fondo scala delle quote, in metri. */
const MOST = 14, TALL = 80, BASE = -10;

/** Celle da un metro coperte dagli edifici. */
export function footprint(plan: Plan, prints: readonly (readonly (readonly [number, number])[])[]) {
  const out = new Uint8Array(plan.w * plan.h);
  for (const p of prints) {
    const zs = p.map((q) => q[1]), z0 = Math.max(0, Math.floor(Math.min(...zs) - plan.z0)), z1 = Math.min(plan.h - 1, Math.ceil(Math.max(...zs) - plan.z0));
    for (let j = z0; j <= z1; j++) {
      const z = plan.z0 + j + 0.5, cuts: number[] = [];
      for (let i = 0; i < p.length; i++) { const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length]; if (az > z !== bz > z) cuts.push(ax + (bx - ax) * (z - az) / (bz - az)); }
      cuts.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cuts.length; k += 2) for (let i = Math.max(0, Math.ceil(cuts[k] - plan.x0 - 0.5)); i < plan.w && i + 0.5 + plan.x0 < cuts[k + 1]; i++) out[j * plan.w + i] = 1;
    }
  }
  return out;
}

/** Quattro canali: radice dell'irraggiamento al suolo, direzione media orizzontale verso la luce (x, z), quota della luce. */
export function lampMap(plan: Plan, glows: readonly Glow[], solid: Uint8Array) {
  const { w, h, x0, z0 } = plan, e = new Float32Array(w * h), dx = new Float32Array(w * h), dz = new Float32Array(w * h), up = new Float32Array(w * h);
  for (const g of glows) {
    const cx = g.x - x0, cz = g.z - z0, home = solid[Math.floor(cz) * w + Math.floor(cx)] === 1, H = Math.max(1, g.y - g.ground);
    for (let j = Math.max(0, Math.floor(cz - g.reach)); j <= Math.min(h - 1, cz + g.reach); j++) for (let i = Math.max(0, Math.floor(cx - g.reach)); i <= Math.min(w - 1, cx + g.reach); i++) {
      const ax = cx - i - 0.5, az = cz - j - 0.5, flat = Math.hypot(ax, az); if (flat > g.reach) continue;
      if (g.face) { if (-ax * g.face[0] - az * g.face[1] < -0.8) continue; }
      else if (!home) {
        // un edificio in mezzo fa ombra; dentro la propria pianta si guarda solo oltre, cosi' il muro illuminato resta illuminato
        let shut = false; for (let t = 1.6; t < flat - 1; t++) if (solid[Math.floor(j + 0.5 + az / flat * t) * w + Math.floor(i + 0.5 + ax / flat * t)]) { shut = true; break; }
        if (shut) continue;
      }
      const d = Math.hypot(flat, H), edge = 1 - (flat / g.reach) ** 4, v = g.power * (H / d) / d ** 1.6 * edge * edge, k = j * w + i;
      e[k] += v; dx[k] += v * ax / d; dz[k] += v * az / d; up[k] += v * g.y;
    }
  }
  const out = new Uint8Array(w * h * 4), put = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  for (let k = 0; k < w * h; k++) { const v = e[k]; if (v > 1e-4) out.set([put(Math.sqrt(Math.min(1, v / MOST)) * 255), put((dx[k] / v * 0.5 + 0.5) * 255), put((dz[k] / v * 0.5 + 0.5) * 255), put((up[k] / v - BASE) / TALL * 255)], k * 4); else out.set([0, 128, 128, 0], k * 4); }
  // un texel di margine: fuori dalla luce direzione e quota copiano il vicino acceso, o l'interpolazione inventerebbe luci basse
  const lit = out.slice(); for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; if (lit[k * 4]) continue; for (const o of [1, -1, w, -w, w + 1, w - 1, -w + 1, -w - 1]) if (lit[(k + o) * 4]) { out.set(lit.subarray((k + o) * 4 + 1, (k + o) * 4 + 4), k * 4 + 1); break; } }
  return out;
}

/**
 * Quanto cielo vede ogni metro di suolo, da 0 a 1: poco nei vicoli e sotto i portici, tutto in piazza. Media delle celle coperte in
 * due riquadri, largo e stretto. `crowns`: chiome degli alberi, che coprono solo in parte. Il secondo canale e' la quota del suolo.
 */
export function skyMap(plan: Plan, solid: Uint8Array, crowns: readonly { x: number; z: number; r: number }[], floor: (x: number, z: number) => number) {
  const { w, h, x0, z0 } = plan, cover = Float32Array.from(solid), out = new Uint8Array(w * h * 2), sum = new Float64Array((w + 1) * (h + 1));
  for (const c of crowns) { const r = Math.min(7, c.r), cx = c.x - x0, cz = c.z - z0; for (let j = Math.max(0, Math.ceil(cz - r)); j < Math.min(h, cz + r); j++) for (let i = Math.max(0, Math.ceil(cx - r)); i < Math.min(w, cx + r); i++) if (Math.hypot(i - cx, j - cz) < r) cover[j * w + i] = Math.max(cover[j * w + i], 0.55); }
  for (let j = 0; j < h; j++) { let row = 0; for (let i = 0; i < w; i++) { row += cover[j * w + i]; sum[(j + 1) * (w + 1) + i + 1] = sum[j * (w + 1) + i + 1] + row; } }
  const mean = (i: number, j: number, r: number) => { const a = Math.max(0, i - r), b = Math.min(w, i + r + 1), c = Math.max(0, j - r), d = Math.min(h, j + r + 1); return (sum[d * (w + 1) + b] - sum[c * (w + 1) + b] - sum[d * (w + 1) + a] + sum[c * (w + 1) + a]) / ((b - a) * (d - c)); };
  const coarse = Math.ceil(w / 4) + 1, level = new Float32Array(coarse * (Math.ceil(h / 4) + 1)); for (let k = 0; k < level.length; k++) level[k] = floor(x0 + (k % coarse) * 4, z0 + Math.floor(k / coarse) * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const wide = mean(i, j, 9), tight = mean(i, j, 2), v = Math.max(0.42, 1 - 0.6 * wide ** 1.15 - 0.18 * tight), k = (j * w + i) * 2;
    out[k] = Math.round(v * 255); out[k + 1] = Math.max(0, Math.min(255, Math.round((level[Math.round(j / 4) * coarse + Math.round(i / 4)] - BASE) / TALL * 255)));
  }
  return out;
}

// Un solo valore per tutti i materiali: three copia gli uniform di ogni programma, qui la copia e' l'originale.
const same = <T extends { clone(): T }>(v: T) => { v.clone = () => v; return v; };
const map = same(new THREE.DataTexture(new Uint8Array([0, 128, 128, 0]), 1, 1)); map.needsUpdate = true;
const open = same(new THREE.DataTexture(new Uint8Array([255, 0]), 1, 1, THREE.RGFormat)); open.needsUpdate = true;
const rect = same(new THREE.Vector4(0, 0, 1, 1)), power = same(new THREE.Vector4(1, 0.77, 0.5, 0)); // tinta e accensione
Object.assign(THREE.ShaderLib.physical.uniforms, { uLampMap: { value: map }, uOpenMap: { value: open }, uLampRect: { value: rect }, uLampTone: { value: power } });
THREE.ShaderChunk.lights_physical_pars_fragment += '\nuniform sampler2D uLampMap,uOpenMap; uniform vec4 uLampRect,uLampTone;\n';
THREE.ShaderChunk.lights_fragment_begin += `
#ifdef STANDARD
if(uLampTone.w>.01){
  mat3 lampV=mat3(viewMatrix); vec3 lampP=cameraPosition-vViewPosition*lampV, lampN=normal*lampV;
  vec2 lampU=(lampP.xz+lampN.xz*1.2-uLampRect.xy)/uLampRect.zw;
  if(lampU.x>0.&&lampU.y>0.&&lampU.x<1.&&lampU.y<1.){
    vec4 lampS=textureLod(uLampMap,lampU,0.); float lampE=lampS.r*lampS.r*${MOST}.;
    if(lampE>.002){
      vec2 lampD=lampS.gb*2.-1.; float lampH=lampS.a*${TALL}.+(${BASE}.)-lampP.y, lampY=sqrt(max(.06,1.-dot(lampD,lampD)));
      // vicino alla lampada in quota la direzione si abbassa; sopra il corpo illuminante arriva solo il riverbero, e nulla sotto un ponte
      vec3 lampL=normalize(vec3(lampD.x,lampY*clamp(lampH/6.,-.15,1.),lampD.y));
      lampE*=mix(.10,1.,smoothstep(-1.5,1.2,lampH))*(1.-smoothstep(8.,60.,-lampH))*(1.-smoothstep(9.,12.,lampH))*uLampTone.w;
      IncidentLight lamp; lamp.visible=true; lamp.color=uLampTone.rgb*lampE/max(lampY,.35); lamp.direction=normalize(lampV*lampL);
      RE_Direct( lamp, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
      reflectedLight.indirectDiffuse+=uLampTone.rgb*lampE*.10*BRDF_Lambert(material.diffuseColor); // luce rimbalzata da strada e facciate
    }
  }
}
#endif
`;

// Luce del cielo: piena in alto e all'aperto, ridotta vicino al suolo dove gli edifici la coprono. I tetti restano fuori.
THREE.ShaderChunk.aomap_fragment += `
#ifdef STANDARD
{
  mat3 openV=mat3(viewMatrix); vec3 openP=cameraPosition-vViewPosition*openV, openN=normal*openV; vec2 openU=(openP.xz+openN.xz*1.5-uLampRect.xy)/uLampRect.zw;
  if(openU.x>0.&&openU.y>0.&&openU.x<1.&&openU.y<1.){
    vec2 openS=textureLod(uOpenMap,openU,0.).rg; float openH=openP.y-(openS.g*${TALL}.+(${BASE}.));
    float openK=mix(openS.r,1.,max(smoothstep(1.5,15.,openH),step(2.2,openH)*smoothstep(.3,.7,openN.y)));
    reflectedLight.indirectDiffuse*=openK; reflectedLight.indirectSpecular*=mix(1.,openK,.7);
  }
}
#endif
`;

export const lamplight = {
  /** Sostituisce la mappa: da chiamare una volta, a citta' montata. */
  bake(plan: Plan, glows: readonly Glow[], prints: readonly (readonly (readonly [number, number])[])[], crowns: readonly { x: number; z: number; r: number }[], floor: (x: number, z: number) => number) {
    const solid = footprint(plan, prints);
    open.image = { data: skyMap(plan, solid, crowns, floor), width: plan.w, height: plan.h } as unknown as typeof open.image; open.unpackAlignment = 1; open.minFilter = open.magFilter = THREE.LinearFilter; open.dispose(); open.needsUpdate = true;
    map.image = { data: lampMap(plan, glows, solid), width: plan.w, height: plan.h } as unknown as typeof map.image;
    map.minFilter = map.magFilter = THREE.LinearFilter; map.needsUpdate = true; map.dispose(); rect.set(plan.x0, plan.z0, plan.w, plan.h);
  },
  set(night: number) { power.w = night; },
};
