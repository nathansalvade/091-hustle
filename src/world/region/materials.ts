import * as THREE from 'three';
import type { Detail } from '../detail';
import { CANOPY, CRAG } from '../ground';

export type Stand = { value: THREE.Vector4 };

/** Paesaggio: ortofoto, con una grana leggera da vicino e la chioma che si alza dove finiscono gli alberi. */
export function landMaterial(d: Detail, map: THREE.Texture, stand: Stand) {
  // a due facce: un gradino fra maglie di passo diverso mostra il rovescio colorato, non il vuoto
  const m = new THREE.MeshStandardMaterial({ map, roughness: 1, envMapIntensity: 0.7, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uStand: stand, uGrain: { value: d.grain } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aCan; uniform vec4 uStand; varying vec3 vW; varying float vCan;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CANOPY}\nvW=(modelMatrix*vec4(transformed,1.)).xyz; vCan=aCan*.2;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying float vCan; uniform sampler2D uGrain;' + CRAG)
      .replace('#include <map_fragment>', `
        vec3 tint=texture2D(map,vMapUv).rgb; float dist=length(vW-cameraPosition), mid=1.-smoothstep(150.,900.,dist), near=1.-smoothstep(25.,140.,dist);
        vec4 g2=texture2D(uGrain,vW.xz*.071+.3), g3=texture2D(uGrain,vW.xz*.013), g1=texture2D(uGrain,vW.xz*.42);
        tint*=mix(1.,(.72+.28*g3.a+.3*g2.r)*mix(1.,.6+.8*g1.r,near),mid);
        tint=crag(map,vMapUv,3.2,tint,vW,smoothstep(1.5,5.,vCan),dist,uGrain);
        diffuseColor.rgb*=tint*.92;`);
  };
  return m;
}

/** Acqua corrente: trasparente dove e' bassa, verde smeraldo nelle pozze, bianca dove scende. */
export function riverMaterial(d: Detail, time: { value: number }) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0, transparent: true, envMapIntensity: 1.35 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uT: time, uN: { value: d.water }, uGrain: { value: d.grain } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aFlow; varying vec4 vF; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=aFlow; vW=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vF; varying vec3 vW; uniform float uT; uniform sampler2D uN,uGrain; float gFoam;')
      .replace('#include <map_fragment>', `
        // la trama scorre lungo la corrente: due copie sfalsate si danno il cambio, cosi' non si stira mai
        vec2 go=vF.yz*(.55+min(vF.w*16.,3.2)), p=vW.xz*.17; float t0=fract(uT*.21), t1=fract(uT*.21+.5), k=abs(t0*2.-1.);
        vec2 q0=p-go*t0*.9, q1=p-go*t1*.9+.37;
        vec2 wave=mix(texture2D(uN,q0).xy+texture2D(uN,q0*2.7).xy,texture2D(uN,q1).xy+texture2D(uN,q1*2.7).xy,k)-1.;
        float far=smoothstep(40.,500.,length(vW-cameraPosition)), churn=mix(texture2D(uGrain,q0*1.7).r,texture2D(uGrain,q1*1.7).r,k)*.6+mix(texture2D(uGrain,q0*.6).a,texture2D(uGrain,q1*.6).a,k)*.55;
        float fast=smoothstep(.018,.10,vF.w), edge=1.-smoothstep(.03,.20,vF.x);
        gFoam=smoothstep(.62,.95,churn*.75+fast*.28+edge*.08)*max(fast,.25*edge);
        float deep=smoothstep(.05,2.4,vF.x);
        diffuseColor=vec4(mix(mix(vec3(.10,.20,.15),vec3(.012,.085,.066),deep),vec3(.80,.86,.85),gFoam),max(mix(.30,.93,sqrt(deep)),gFoam*.92)*smoothstep(-.02,.06,vF.x));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.7,gFoam);')
      .replace('#include <normal_fragment_maps>', `
        vec2 w2=wave*mix(.16+fast*.45,.05,far); vec3 up=inverseTransformDirection(normal,viewMatrix);
        normal=normalize((viewMatrix*vec4(normalize(up+vec3(w2.x,0.,w2.y)),0.)).xyz);`);
  };
  return m;
}

/** Superficie di ponti: asfalto, legno e vernice, secondo il quarto canale del colore. */
export function deckMaterial(d: Detail) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uRoad = { value: d.road };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uRoad;')
      .replace('#include <color_fragment>', `
        vec4 r1=texture2D(uRoad,vW.xz*.23), r2=texture2D(uRoad,vW.xz*.061+.37); float near=1.-smoothstep(25.,110.,length(vW-cameraPosition));
        vec3 asphalt=vColor.rgb*.92*mix(1.,.55+r1.r*1.1,near)*(.80+.40*r2.b)*(1.-.35*r1.g*near), wood=vColor.rgb*(.6+.6*r1.r);
        diffuseColor.rgb=vColor.a>.6?vColor.rgb*(.75+.3*r1.r):vColor.a>.08?wood:asphalt;`);
  };
  return m;
}

/** Interno delle gallerie: la luce delle lampade e' gia' nei colori, il quarto canale accende i corpi illuminanti. */
export function tubeMaterial(d: Detail) {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGrain = { value: d.grain };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uGrain;')
      .replace('#include <color_fragment>', 'vec4 g=texture2D(uGrain,vec2(vW.x+vW.z,vW.y*1.3)*.09); diffuseColor.rgb*=vColor.a>.5?vColor.rgb*2.2:vColor.rgb*(.72+.5*g.r);');
  };
  return m;
}

/** Massi di gneiss levigati dal fiume. */
export function boulderMaterial(d: Detail) {
  const m = new THREE.MeshStandardMaterial({ color: 0xa3a197, roughness: 0.92 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGrain = { value: d.grain };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*instanceMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uGrain;')
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec4 g=texture2D(uGrain,vW.xz*.21+vW.y*vec2(.13,.09)), h=texture2D(uGrain,vec2(vW.x+vW.z,vW.y*3.1)*.16); diffuseColor.rgb*=(.50+.65*g.r)*(.72+.5*h.b)*mix(vec3(1.),vec3(.86,.93,.86),smoothstep(.5,.8,g.a));');
  };
  return m;
}

/** Sasso irregolare, arrotondato: raggio unitario. */
export function boulder(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.getAttribute('position'), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.82 + 0.16 * Math.sin(v.x * 2.3 + seed) + 0.13 * Math.sin(v.y * 3.1 + seed * 2.1) + 0.12 * Math.sin(v.z * 2.7 + seed * 0.7) + 0.05 * Math.sin((v.x + v.y - v.z) * 6.1 + seed);
    p.setXYZ(i, v.x * k * 1.12, v.y * k * 0.72, v.z * k * 0.94);
  }
  g.computeVertexNormals(); g.deleteAttribute('uv');
  return g;
}
