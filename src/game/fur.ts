import * as THREE from 'three';
import { shapes } from './folk';

/** Animale generato da tools/modelli/animali.py: maglie posate e in volo, scheletro. */
export interface Kind { name: string; still: THREE.BufferGeometry[]; fly: THREE.BufferGeometry[]; bones: string[]; joints: Record<string, [number, number, number]>; height: number; scale: number; swims?: boolean }

/** Pelo e piume: il colore sta nei vertici, qui si aggiungono grana, controluce e ombre fra il pelo. */
const coat = (swims: boolean) => {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.FrontSide });
  m.customProgramCacheKey = () => `pelo-${swims}`;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 _mat, _col; varying vec4 vMat; varying vec3 vCol, vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMat=_mat; vCol=_col.rgb; vRest=position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vMat; varying vec3 vCol, vRest;
      float hashF(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
      float grain(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(mix(mix(hashF(i),hashF(i+vec3(1,0,0)),f.x),mix(hashF(i+vec3(0,1,0)),hashF(i+vec3(1,1,0)),f.x),f.y),mix(mix(hashF(i+vec3(0,0,1)),hashF(i+vec3(1,0,1)),f.x),mix(hashF(i+vec3(0,1,1)),hashF(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <map_fragment>', `float hair=step(.55,vMat.y), near=1.-smoothstep(3.,9.,length(vViewPosition)), g=mix(.5,grain(vRest*vec3(520.,430.,120.))*.6+grain(vRest*vec3(210.,190.,55.))*.4,near*hair);
        diffuseColor.rgb*=pow(vCol,vec3(2.2))*(.66+.68*g);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vMat.y;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(normal+hair*near*.9*(vec3(dFdx(g),dFdy(g),0.)*-1.));')
      .replace('#include <aomap_fragment>', 'float open=vMat.x, rim=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.); reflectedLight.indirectDiffuse*=open*(1.+rim*.7*hair); reflectedLight.indirectSpecular*=open*mix(1.,.45,hair); reflectedLight.directDiffuse*=mix(1.,open,.4); reflectedLight.directSpecular*=mix(1.,.5,hair);');
    if (!swims) return;
    // il lago e' un solo piano di 26 km e da vicino la sua profondita' sbaglia di decimetri: chi nuota si disegna un po' piu' avanti e si taglia da se' al pelo dell'acqua
    s.uniforms.uLake = LAKE;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vHigh;').replace('#include <project_vertex>', `#include <project_vertex>
      vHigh=(modelMatrix*vec4(transformed,1.)).y; vec4 fore=projectionMatrix*vec4(mvPosition.xyz*.82,1.); gl_Position.z=fore.z/fore.w*gl_Position.w;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vHigh; uniform float uLake;').replace('float hair=step', 'if(vHigh<uLake) discard;\nfloat hair=step');
  };
  return m;
};
/** Quota del lago, per gli animali che nuotano. */
export const LAKE = { value: -1e3 };
const FUR = coat(false), SWIM = coat(true);

export async function beast(name: string): Promise<Kind> {
  const g = await shapes(name), d = g.data as { ossa: string[]; giunti: Kind['joints']; alto: number; scala?: number; nuota?: number }, list = (k: string) => [0, 1].map((i) => g.shapes[k + i]).filter(Boolean);
  return { name, still: list('posa'), fly: list('volo'), bones: d.ossa, joints: d.giunti, height: d.alto, scale: d.scala ?? 1, swims: !!d.nuota };
}

const PARENT: Record<string, string> = { petto: 'bacino', collo: 'petto', testa: 'collo', coda1: 'bacino', coda2: 'coda1', spalla: 'petto', gomito: 'spalla', zampa: 'gomito', anca: 'bacino', ginocchio: 'anca', garretto: 'ginocchio', collo2: 'collo', ala: 'corpo', punta: 'ala', gamba: 'corpo' };
/** Corpo articolato di un animale. */
export class Body {
  readonly g = new THREE.Group();
  readonly bones: Record<string, THREE.Bone> = {};
  readonly rest: Record<string, THREE.Vector3> = {};
  private readonly still: THREE.SkinnedMesh[]; private readonly fly: THREE.SkinnedMesh[];
  constructor(readonly kind: Kind) {
    for (const n of kind.bones) { const b = this.bones[n] = new THREE.Bone(); b.rotation.order = 'YXZ'; this.rest[n] = new THREE.Vector3(...kind.joints[n]); }
    for (const n of kind.bones) {
      const s = /[01]$/.exec(n)?.[0] ?? '', base = n.replace(/[01]$/, ''), short = n.startsWith('coda') || n === 'collo2' ? PARENT[n] ?? 'corpo' : PARENT[base] ?? '', p = [short + s, n === 'testa' && this.bones.collo2 ? 'collo2' : short].find((k) => this.bones[k]) ?? (this.bones.corpo && n !== 'corpo' ? 'corpo' : '');
      this.bones[n].position.copy(this.rest[n]); if (p) { this.bones[n].position.sub(this.rest[p]); this.bones[p].add(this.bones[n]); } else this.g.add(this.bones[n]);
    }
    this.g.updateMatrixWorld(true); const sk = new THREE.Skeleton(kind.bones.map((n) => this.bones[n]));
    const make = (l: THREE.BufferGeometry[]) => l.map((q) => { const o = new THREE.SkinnedMesh(q, kind.swims ? SWIM : FUR); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; o.visible = false; this.g.add(o); o.bind(sk, new THREE.Matrix4()); return o; });
    this.still = make(kind.still); this.fly = make(kind.fly); this.show(false, 0);
  }
  show(flying: boolean, d: number) { const k = d < 9 ? 0 : 1; this.still.forEach((o, i) => { o.visible = !flying && i === k; }); this.fly.forEach((o, i) => { o.visible = flying && i === k; }); }
  reset() { for (const b of Object.values(this.bones)) b.rotation.set(0, 0, 0); const r = this.kind.bones[0]; this.bones[r].position.copy(this.rest[r]); }
}
