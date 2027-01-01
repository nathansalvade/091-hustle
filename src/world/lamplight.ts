import * as THREE from 'three';
import { BASE, footprint, type Glow, lampMap, MOST, type Plan, skyMap, TALL } from './lampmap';

export { footprint, lampMap, skyMap, type Glow, type Plan };

/** Stato e shader della mappa delle luci: i conti sono in `lampmap.ts`, che gira anche fuori dal filo principale. */
// Un solo valore per tutti i materiali: three copia gli uniform di ogni programma, qui la copia e' l'originale.
const same = <T extends { clone(): T }>(v: T) => { v.clone = () => v; return v; };
const map = same(new THREE.DataTexture(new Uint8Array([0, 128, 128, 0]), 1, 1)); map.needsUpdate = true;
const open = same(new THREE.DataTexture(new Uint8Array([255, 0]), 1, 1, THREE.RGFormat)); open.needsUpdate = true;
const rect = same(new THREE.Vector4(0, 0, 1, 1)), span = same(new THREE.Vector2(BASE, TALL)), power = same(new THREE.Vector4(1, 0.77, 0.5, 0)); // tinta e accensione
Object.assign(THREE.ShaderLib.physical.uniforms, { uLampMap: { value: map }, uOpenMap: { value: open }, uLampRect: { value: rect }, uLampTone: { value: power }, uLampSpan: { value: span } });
THREE.ShaderChunk.lights_physical_pars_fragment += '\nuniform sampler2D uLampMap,uOpenMap; uniform vec4 uLampRect,uLampTone; uniform vec2 uLampSpan;\n';
THREE.ShaderChunk.lights_fragment_begin += `
#ifdef STANDARD
if(uLampTone.w>.01){
  mat3 lampV=mat3(viewMatrix); vec3 lampP=cameraPosition-vViewPosition*lampV, lampN=normal*lampV;
  vec2 lampU=(lampP.xz+lampN.xz*1.2-uLampRect.xy)/uLampRect.zw;
  if(lampU.x>0.&&lampU.y>0.&&lampU.x<1.&&lampU.y<1.){
    vec4 lampS=textureLod(uLampMap,lampU,0.); float lampE=lampS.r*lampS.r*${MOST}.;
    if(lampE>.002){
      vec2 lampD=lampS.gb*2.-1.; float lampH=lampS.a*uLampSpan.y+uLampSpan.x-lampP.y, lampY=sqrt(max(.06,1.-dot(lampD,lampD)));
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
    vec2 openS=textureLod(uOpenMap,openU,0.).rg; float openH=openP.y-(openS.g*uLampSpan.y+uLampSpan.x);
    float openK=mix(openS.r,1.,max(smoothstep(1.5,15.,openH),step(2.2,openH)*smoothstep(.3,.7,openN.y)));
    reflectedLight.indirectDiffuse*=openK; reflectedLight.indirectSpecular*=mix(1.,openK,.7);
  }
}
#endif
`;

/** Una mappa pronta da mostrare: luce, cielo aperto, riquadro e fondo scala delle quote. */
export interface Baked { plan: Plan; light: Uint8Array; sky: Uint8Array; base: number; tall: number }

export const lamplight = {
  town: null as Baked | null,
  /** Mappa della citta': da chiamare una volta, a citta' montata. */
  bake(plan: Plan, glows: readonly Glow[], prints: readonly (readonly (readonly [number, number])[])[], crowns: readonly { x: number; z: number; r: number }[], floor: (x: number, z: number) => number) {
    const solid = footprint(plan, prints);
    this.show(this.town = { plan, light: lampMap(plan, glows, solid), sky: skyMap(plan, solid, crowns, floor), base: BASE, tall: TALL });
  },
  /** Sostituisce la mappa mostrata: quella della citta' o la finestra attorno a chi gioca in valle. */
  show(b: Baked) {
    const { w, h } = b.plan;
    open.image = { data: b.sky, width: w, height: h } as unknown as typeof open.image; map.image = { data: b.light, width: w, height: h } as unknown as typeof map.image;
    for (const t of [open, map]) { t.unpackAlignment = 1; t.minFilter = t.magFilter = THREE.LinearFilter; t.dispose(); t.needsUpdate = true; }
    rect.set(b.plan.x0, b.plan.z0, w, h); span.set(b.base, b.tall);
  },
  set(night: number) { power.w = night; },
};
