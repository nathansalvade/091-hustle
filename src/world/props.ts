import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { MapData, PropsData, WorldMeta } from './data';
import type { Glow } from './lamplight';
import type { Physics } from '../game/physics';
import { solidOf } from './buildings';
import { roadSigns } from './roadsigns';
import { WALK_GLSL } from './streets';
import type { Detail } from './detail';
import { taken } from './sites';
import { lamplight } from './lamplight';

export const paint = (g: THREE.BufferGeometry, color: number, glow = 0) => {
  const n = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), k = n.getAttribute('position').count, a = new Float32Array(k * 4);
  for (let i = 0; i < k; i++) a.set([c.r, c.g, c.b, glow], i * 4);
  n.deleteAttribute('uv');
  n.setAttribute('aCol', new THREE.BufferAttribute(a, 4));
  return n;
};
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, c: number, glow = 0, seg = 10) => paint(new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z), c, glow);
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number, glow = 0) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c, glow);
const range = (n: number) => [...Array(n).keys()];
const STEEL = 0x9aa1a5;
const tubeTo = (a: [number, number], b: [number, number], x: number, r: number, c: number) => { const dy = b[1] - a[1], dz = b[0] - a[0], l = Math.hypot(dy, dz); return paint(new THREE.CylinderGeometry(r, r, l, 5).rotateX(Math.atan2(dz, dy)).translate(x, (a[1] + b[1]) / 2, (a[0] + b[0]) / 2), c); };
/** Bicicletta di profilo lungo z. */
const bike = (x: number, c: number) => [...[-0.52, 0.52].map((z) => paint(new THREE.TorusGeometry(0.32, 0.02, 5, 18).rotateY(Math.PI / 2).translate(x, 0.34, z), 0x17191b)), tubeTo([-0.52, 0.34], [-0.1, 0.36], x, 0.014, c), tubeTo([-0.1, 0.36], [-0.24, 0.86], x, 0.016, c), tubeTo([-0.21, 0.78], [0.36, 0.84], x, 0.017, c),
  tubeTo([-0.1, 0.36], [0.37, 0.78], x, 0.019, c), tubeTo([0.52, 0.34], [0.34, 0.98], x, 0.016, c), box(0.1, 0.045, 0.24, x, 0.89, -0.25, 0x17191b), box(0.46, 0.025, 0.025, x, 0.99, 0.33, 0x2a2d2f)];

/** Arredo modellato in modo semplice; il fronte guarda +z (verso la strada). */
const MODELS: Record<string, () => THREE.BufferGeometry[]> = {
  bench: () => [...range(4).map((i) => box(1.7, 0.035, 0.09, 0, 0.45, -0.18 + i * 0.12, 0x8a5b36)), ...range(3).map((i) => box(1.7, 0.09, 0.03, 0, 0.6 + i * 0.12, -0.25 - i * 0.025, 0x8a5b36)),
    ...[-0.65, 0.65].flatMap((x) => [box(0.05, 0.45, 0.42, x, 0.22, 0, 0x2a2d2f), box(0.05, 0.5, 0.05, x, 0.68, -0.29, 0x2a2d2f)])],
  lamp: () => [cyl(0.09, 0.055, 6.2, 0, 0, 0, 0x3c4144), cyl(0.14, 0.12, 0.7, 0, 0, 0, 0x33383a), box(0.07, 0.07, 1.1, 0, 6.2, 0.5, 0x3c4144), box(0.24, 0.1, 0.62, 0, 6.2, 1.1, 0x3c4144), box(0.18, 0.03, 0.5, 0, 6.14, 1.1, 0xfff0cf, 1)],
  // lanterna a muro: l'origine sta sulla facciata, all'altezza della luce
  lantern: () => [box(0.12, 0.42, 0.04, 0, 0.12, 0.02, 0x23272a), box(0.035, 0.035, 0.72, 0, 0.3, 0.36, 0x23272a), tubeTo([0.03, -0.02], [0.46, 0.29], 0, 0.013, 0x23272a), cyl(0.012, 0.012, 0.08, 0, 0.23, 0.7, 0x23272a, 0, 5), cyl(0.17, 0.03, 0.13, 0, 0.12, 0.7, 0x23272a, 0, 6), cyl(0.09, 0.14, 0.27, 0, -0.15, 0.7, 0xfff0cf, 0.9, 6), cyl(0.05, 0.1, 0.04, 0, -0.19, 0.7, 0x23272a, 0, 6)],
  bin: () => [cyl(0.2, 0.22, 0.75, 0, 0.08, 0, 0x3f4a45, 0, 14), cyl(0.235, 0.235, 0.05, 0, 0.83, 0, 0x2a302d, 0, 14)],
  fountain: () => [cyl(1.5, 1.6, 0.55, 0, 0, 0, 0xa7a196, 0, 28), cyl(1.42, 1.42, 0.02, 0, 0.55, 0, 0x2e6370, 0, 28), cyl(0.28, 0.2, 1.4, 0, 0, 0, 0xb3ada1, 0, 14), cyl(0.2, 0.65, 0.16, 0, 1.35, 0, 0xb3ada1, 0, 20), cyl(0.05, 0.02, 0.5, 0, 1.5, 0, 0xc9e2ea, 0, 8)],
  tap: () => [cyl(0.16, 0.14, 0.95, 0, 0, 0, 0x4c5450, 0, 12), box(0.05, 0.05, 0.2, 0, 0.8, 0.18, 0xb09a5a), box(0.4, 0.12, 0.4, 0, 0.06, 0.35, 0x9a958b)],
  bollard: () => [cyl(0.075, 0.07, 0.85, 0, 0, 0, 0x3a3d40, 0, 12), cyl(0.09, 0.05, 0.08, 0, 0.85, 0, 0x3a3d40, 0, 12)],
  stop: () => [cyl(0.04, 0.04, 2.7, 0, 0, 0, 0x8d9295), box(0.5, 0.5, 0.05, 0, 2.5, 0.03, 0xf0c419), box(0.42, 0.16, 0.06, 0, 2.52, 0.035, 0x1c3f7a), box(0.45, 0.62, 0.05, 0, 1.45, 0.03, 0xf2f2ee)],
  signal: () => [cyl(0.07, 0.06, 3.0, 0, 0, 0, 0x3b4043), box(0.3, 0.9, 0.24, 0, 3.0, 0, 0x16181a), ...[0xb02018, 0xb07a18, 0x1c9a3c].map((c, i) => box(0.18, 0.18, 0.03, 0, 3.28 - i * 0.28, 0.13, c, i === 2 ? 1 : 0))],
  flag: () => [cyl(0.06, 0.035, 8, 0, 0, 0, 0xd5d7d8), box(1.4, 1.4, 0.03, 0.75, 7.1, 0, 0xc8102e), box(0.26, 0.84, 0.04, 0.75, 7.1, 0, 0xffffff), box(0.84, 0.26, 0.04, 0.75, 7.1, 0, 0xffffff)],
  post: () => [box(0.45, 0.62, 0.32, 0, 1.15, 0, 0xf5c400), cyl(0.05, 0.05, 0.85, 0, 0, 0, 0x4a4d50), box(0.28, 0.03, 0.02, 0, 1.32, 0.165, 0x222222)],
  hydrant: () => [cyl(0.12, 0.11, 0.75, 0, 0, 0, 0xb3241c, 0, 12), cyl(0.13, 0.04, 0.12, 0, 0.75, 0, 0xb3241c, 0, 12), box(0.4, 0.1, 0.1, 0, 0.55, 0, 0xb3241c)],
  rack: () => range(3).flatMap((i) => [-0.02, 0.5].map((h, k) => k ? box(0.045, 0.045, 0.72, (i - 1) * 0.8, 0.78, 0, STEEL) : box(0.045, 0.8, 0.045, (i - 1) * 0.8, 0.4, h - 0.32, STEEL)).concat(box(0.045, 0.8, 0.045, (i - 1) * 0.8, 0.4, 0.34, STEEL))).concat(bike(0.12, 0x2f5f8a), bike(0.92, 0x9c2f28)),
  bikes: () => [box(3.2, 0.06, 0.5, 0, 0.03, 0.55, 0x3a3f43), box(0.45, 1.9, 0.16, -1.85, 0.95, 0.3, 0x1d6f8f), box(0.32, 0.45, 0.02, -1.85, 1.35, 0.39, 0xdfe6e8), ...range(4).flatMap((i) => [box(0.16, 0.75, 0.2, -1.15 + i * 0.78, 0.4, 0.62, 0x5b6266), ...bike(-1.15 + i * 0.78, 0xd9dee0)])],
  meter: () => [box(0.3, 1.35, 0.22, 0, 0.78, 0, 0x33507a), box(0.36, 0.12, 0.3, 0, 0.06, 0, 0x4a4d50), box(0.2, 0.14, 0.02, 0, 1.22, 0.115, 0x0f1417), box(0.2, 0.2, 0.02, 0, 0.92, 0.115, 0xc9cfd2), box(0.34, 0.34, 0.03, 0, 1.72, 0, 0x1b4f9c), box(0.05, 0.22, 0.036, -0.05, 1.72, 0.002, 0xf6f6f2), box(0.12, 0.05, 0.036, 0.0, 1.81, 0.002, 0xf6f6f2), box(0.12, 0.05, 0.036, 0, 1.72, 0.002, 0xf6f6f2), box(0.05, 0.13, 0.036, 0.055, 1.765, 0.002, 0xf6f6f2)],
  charger: () => [box(0.42, 1.55, 0.28, 0, 0.78, 0, 0xe6e9ea), box(0.42, 0.3, 0.29, 0, 1.4, 0, 0x2e8b57), box(0.24, 0.16, 0.02, 0, 1.12, 0.145, 0x0f1417, 0.3), box(0.1, 0.16, 0.08, 0.14, 0.78, 0.17, 0x16181a)],
  recycling: () => [0x2f6b45, 0x7a4a2a, 0xd8dcdd].flatMap((c, i) => [box(1.15, 1.35, 1.1, (i - 1) * 1.3, 0.72, 0, c), box(1.2, 0.14, 1.15, (i - 1) * 1.3, 1.46, 0, 0x3a3f43), cyl(0.13, 0.13, 0.03, (i - 1) * 1.3, 1.1, 0.545, 0x101214, 0, 12)]),
  billboard: () => [box(2.8, 1.36, 0.08, 0, 1.7, 0, 0x5b6164), box(2.68, 1.24, 0.02, 0, 1.7, 0.045, 0xdfe7ea), box(2.68, 0.5, 0.022, 0, 1.33, 0.046, 0x2d6f8e), box(0.9, 0.12, 0.024, -0.7, 2.0, 0.047, 0xc8501e), ...[-1.1, 1.1].map((x) => box(0.09, 1.1, 0.09, x, 0.55, 0, 0x5b6164))],
  shelter: () => [box(4, 0.1, 1.6, 0, 2.5, 0, 0x33393c), box(3.86, 0.05, 1.46, 0, 2.43, 0, 0xd5d9da), ...[-1.92, 1.92].flatMap((x) => [-0.7, 0.62].map((z) => box(0.08, 2.45, 0.08, x, 1.23, z, 0x33393c))), ...[0.14, 2.2].map((y) => box(3.8, 0.05, 0.05, 0, y, -0.7, 0x33393c)), box(2.2, 0.05, 0.36, 0.3, 0.48, -0.42, 0x8a5b36), ...[-0.6, 1.2].map((x) => box(0.05, 0.46, 0.3, x, 0.23, -0.42, 0x33393c)), box(1.1, 1.6, 0.06, -1.25, 1.25, -0.64, 0xeef0ee, 0.35), box(0.9, 0.5, 0.02, -1.25, 1.62, -0.6, 0xf0c419, 0.2)],
};
/** Vetri delle pensiline, trasparenti: fondo e un fianco. */
const PANES = () => mergeGeometries([new THREE.BoxGeometry(3.76, 2.0, 0.015).translate(0, 1.17, -0.7), new THREE.BoxGeometry(0.015, 2.0, 1.2).translate(-1.92, 1.17, -0.04)]);
/** Ingombro degli oggetti larghi: mezza misura e spostamento in avanti. */
const SOLID: Record<string, [number, number, number, number]> = { bench: [0.85, 0.35, 0.28, 0], rack: [1.0, 0.4, 0.4, 0], bikes: [2.0, 0.5, 0.6, 0.3], recycling: [1.9, 0.75, 0.57, 0], billboard: [1.4, 1.2, 0.08, 0], shelter: [2, 1.2, 0.06, -0.7], meter: [0.17, 0.9, 0.13, 0], charger: [0.22, 0.8, 0.15, 0] };
const COLLIDE: Record<string, [number, number]> = { lamp: [0.13, 6], bin: [0.23, 0.9], fountain: [1.55, 0.7], tap: [0.2, 1], bollard: [0.1, 0.95], stop: [0.06, 2.7], signal: [0.09, 3.3], flag: [0.08, 7], post: [0.25, 1.4], hydrant: [0.14, 0.85] };

type Placed = [number, number, number, number];
type Lift = (x: number, z: number) => number;
/** Vetro delle pensiline, uno per tutte. */
const PANE = new THREE.MeshStandardMaterial({ color: 0xbfd3d8, transparent: true, opacity: 0.22, roughness: 0.05, depthWrite: false });
const shapes = new Map<string, THREE.BufferGeometry>();
const shape = (k: string, make: () => THREE.BufferGeometry) => { let g = shapes.get(k); if (!g) shapes.set(k, g = make()); return g; };
/** La lanterna sta sul muro: la sua quota non dipende dal marciapiede. */
const stand = (kind: string, [x, y, z]: Placed, lift: Lift) => (kind === 'lantern' ? y : y + lift(x, z));

/** Tutti gli oggetti di un tipo in una maglia a istanze; le pensiline hanno anche i vetri. */
export function furniture(kind: string, list: readonly Placed[], lift: Lift, material: THREE.Material): THREE.InstancedMesh[] {
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), mesh = new THREE.InstancedMesh(shape(kind, () => mergeGeometries(MODELS[kind]())), material, list.length);
  list.forEach((o, i) => mesh.setMatrixAt(i, m.compose(new THREE.Vector3(o[0], stand(kind, o, lift), o[2]), q.setFromAxisAngle(up, o[3]), one)));
  mesh.castShadow = mesh.receiveShadow = true;
  if (kind !== 'shelter') return [mesh];
  const panes = new THREE.InstancedMesh(shape('vetri', PANES), PANE, list.length); panes.instanceMatrix.array.set(mesh.instanceMatrix.array);
  return [mesh, panes];
}

/** Ingombri per la fisica. */
export function solid(ph: Physics, kind: string, list: readonly Placed[], lift: Lift) {
  for (const o of list) {
    const [x, , z, yaw] = o, y = stand(kind, o, lift), c = COLLIDE[kind];
    if (c) ph.cylinder(x, y - 0.3, z, c[0], c[1] + 0.3);
    else if (SOLID[kind]) { const [hx, hy, hz, dz] = SOLID[kind]; ph.box(x + Math.sin(yaw) * dz, y + hy, z + Math.cos(yaw) * dz, hx, hy, hz, yaw); }
  }
}

/** Dove sta la luce di lampioni e lanterne. */
export function bulbs(kind: string, list: readonly Placed[], lift: Lift): THREE.Vector3[] {
  if (kind !== 'lamp' && kind !== 'lantern') return [];
  const [out, up] = kind === 'lamp' ? [1.1, 5.9] : [0.7, -0.22];
  return list.map((o) => new THREE.Vector3(out * Math.sin(o[3]) + o[0], stand(kind, o, lift) + up, out * Math.cos(o[3]) + o[2]));
}

const glow = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uNight: { value: 0 } },
  vertexShader: 'varying vec2 vQ; varying float vD; void main(){ vQ=position.xy*2.; vec4 c=viewMatrix*instanceMatrix[3]; vD=length(c.xyz); c.xy+=position.xy*(1.1+vD*.012); gl_Position=projectionMatrix*c; }',
  fragmentShader: `varying vec2 vQ; varying float vD; uniform float uNight; void main(){
    float d=max(0.,1.-length(vQ)), a=d*d*d*.75;
    gl_FragColor=vec4(vec3(1.,.78,.50)*a*uNight*smoothstep(900.,250.,vD),1.);
    #include <colorspace_fragment>
  }`,
});

/** Aloni attorno ai lampioni: la luce che arriva a terra e sui muri viene da `lamplight`. */
export function halos(lamps: readonly THREE.Vector3[], dusk: { value: number }): THREE.InstancedMesh {
  const m = new THREE.Matrix4(); glow.uniforms.uNight = dusk;
  const halo = new THREE.InstancedMesh(shape('alone', () => new THREE.PlaneGeometry(1, 1)), glow, lamps.length);
  lamps.forEach((l, i) => { halo.setMatrixAt(i, m.makeTranslation(l.x, l.y + 0.2, l.z)); });
  halo.frustumCulled = false; halo.visible = false; halo.renderOrder = 2;
  return halo;
}

/** Oggetti alti, che si riconoscono anche da lontano. */
export const TALL = new Set(['lamp', 'lantern', 'flag', 'shelter', 'signal', 'fountain']);

export class Props {
  readonly group = new THREE.Group();
  readonly night = { value: 0 };
  readonly lamps: THREE.Vector3[] = [];
  /** Faretti al coperto, accesi anche di giorno. */
  readonly under: THREE.Vector3[] = [];
  private readonly spread: { mesh: THREE.InstancedMesh; all: Float32Array; tall: boolean }[] = [];
  private readonly last = new THREE.Vector2(1e9, 0);
  readonly dusk = { value: 0 };
  private halo: THREE.InstancedMesh | null = null;
  private readonly lights: THREE.PointLight[] = [];
  /** Materiale degli arredi: colori sui vertici, di notte si accendono le parti luminose. */
  readonly mat = new THREE.MeshStandardMaterial({ roughness: 0.7 });

  constructor(private readonly ph: Physics, private readonly detail: Detail) {
    this.mat.onBeforeCompile = (s) => {
      s.uniforms.uNight = this.night;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying vec4 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=aCol;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vC; uniform float uNight;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=vC.rgb;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vC.rgb*vC.a*(.05+uNight*6.);');
    };
  }

  private stone() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.95 });
    m.onBeforeCompile = (s) => {
      s.uniforms.uRoad = { value: this.detail.road };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying float vCap; varying vec3 vW,vN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCap=aCol.r; vW=position; vN=normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vCap; varying vec3 vW,vN; uniform sampler2D uRoad;\n${WALK_GLSL}`)
        .replace('#include <color_fragment>', 'diffuseColor.rgb=vCap>.5?vec3(.40,.39,.37)*(.7+.6*texture2D(uRoad,vW.xz*.45+vW.y*.3).r):wallStone(vW,vN,uRoad,.5);');
    };
    return m;
  }

  private static(g: THREE.BufferGeometry, collide: boolean, material: THREE.Material = this.mat) {
    const m = new THREE.Mesh(g, material);
    m.castShadow = m.receiveShadow = true;
    this.group.add(m);
    if (collide) {
      const n = g.getAttribute('position').count;
      this.ph.mesh(g.index ? solidOf(m) : { positions: Float32Array.from(g.getAttribute('position').array), indices: Uint32Array.from({ length: n }, (_, i) => i) });
    }
    return m;
  }

  /** Lampioni e vetrine nella mappa delle luci, edifici e chiome in quella del cielo; `floor` da' la quota del suolo. */
  bake(meta: WorldMeta, prints: [number, number][][], shops: readonly Glow[], crowns: readonly { x: number; z: number; r: number }[], floor: (x: number, z: number) => number) {
    const { area: a, origin: o } = meta;
    lamplight.bake({ x0: a.eMin - o.e, z0: -(a.nMax - o.n), w: a.eMax - a.eMin, h: a.nMax - a.nMin }, [...this.lamps.map((l) => ({ x: l.x, y: l.y, z: l.z, ground: Math.min(l.y - 2, floor(l.x, l.z)), power: 125, reach: 30 })), ...shops], prints, crowns, floor);
  }

  build(p: PropsData, map: MapData, lift: (x: number, z: number) => number) {
    for (const [kind, all] of Object.entries(p.props)) {
      const list = all.filter(([x, , z]) => !taken(x, z));
      if (!list.length) continue;
      const made = furniture(kind, list, lift, this.mat);
      solid(this.ph, kind, list, lift); this.lamps.push(...bulbs(kind, list, lift));
      for (const mesh of made) { this.group.add(mesh); this.spread.push({ mesh, all: Float32Array.from(mesh.instanceMatrix.array), tall: mesh === made[0] && TALL.has(kind) }); }
    }
    this.group.add(roadSigns(p, lift, this.mat, (x, y, z, h) => this.ph.cylinder(x, y - 0.2, z, 0.045, h + 0.2)));
    const parts: THREE.BufferGeometry[] = [], stones: THREE.BufferGeometry[] = [];
    const seg = (a: [number, number, number], b: [number, number, number], h: number, t: number, lift: number, col: number, into = parts) => {
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (l < 0.05) return;
      const g = paint(new THREE.BoxGeometry(l + t, h, t), col);
      g.applyMatrix4(new THREE.Matrix4().makeShear((b[1] - a[1]) / l, 0, 0, 0, 0, 0));
      g.rotateY(-Math.atan2(b[2] - a[2], b[0] - a[0])); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + lift + h / 2, (a[2] + b[2]) / 2);
      into.push(g);
    };
    for (const w of p.walls.filter((k) => !k.p.every(([x, , z]) => x > 429 && x < 438 && z > -353 && z < -333) && !k.p.some(([x, , z]) => taken(x, z)))) for (let i = 1; i < w.p.length; i++) {
      const [a, b] = [w.p[i - 1], w.p[i]], y0 = Math.min(a[1], b[1]) - 0.5, y1 = Math.max(a[1], b[1]) + w.h;
      if (w.k === 'fence' || w.k === 'guard_rail') { seg(a, b, 0.05, 0.05, w.h - 0.05, 0x4a4f52); seg(a, b, 0.04, 0.04, w.h * 0.5, 0x4a4f52); parts.push(cyl(0.03, 0.03, w.h, a[0], a[1], a[2], 0x4a4f52, 0, 6)); }
      else if (w.k === 'hedge') seg(a, b, w.h + 0.6, 0.8, -0.6, 0x3c5a2c);
      else { seg(a, b, w.h + 0.52, 0.35, -0.6, 0x000000, stones); seg(a, b, 0.09, 0.46, w.h - 0.09, 0xffffff, stones); } // muro a conci e copertina in granito
      this.ph.wall([a[0], a[2]], [b[0], b[2]], y0, y1, w.k === 'hedge' ? 0.8 : 0.3);
    }
    if (parts.length) this.static(mergeGeometries(parts), false);
    if (stones.length) this.static(mergeGeometries(stones), false, this.stone());
    const deckY = map.lakeY + 1.05;
    for (const d of map.decks) {
      const ring = (r: [number, number][]) => r.map(([x, z]) => new THREE.Vector2(x, -z));
      const s = new THREE.Shape(ring(d.o));
      s.holes.push(...d.h.map((h) => new THREE.Path(ring(h))));
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.35, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, deckY - 0.35, 0);
      this.static(paint(g, 0xa59c8c), true);
    }
    for (const f of map.fence) for (let i = 1; i < f.length; i++) this.ph.wall(f[i - 1], f[i], map.lakeY - 5, map.lakeY + 7, 0.3, true);
    for (let i = 0; i < 6; i++) { const l = new THREE.PointLight(0xffd29a, 0, 26, 1.6); this.lights.push(l); this.group.add(l); }
  }

  /** Tiene nelle maglie solo gli oggetti vicini: panchine e biciclette a mezzo chilometro non si distinguono. */
  cull(x: number, z: number, radius: number) {
    if (Math.hypot(this.last.x - x, this.last.y - z) < 8) return;
    this.last.set(x, z);
    for (const s of this.spread) {
      const r = radius * (s.tall ? 2.2 : 1); let n = 0;
      for (let i = 0; i < s.all.length; i += 16) if ((s.all[i + 12] - x) ** 2 + (s.all[i + 14] - z) ** 2 < r * r) s.mesh.instanceMatrix.array.set(s.all.subarray(i, i + 16), 16 * n++);
      s.mesh.count = n; s.mesh.instanceMatrix.needsUpdate = true;
      if (n) s.mesh.computeBoundingSphere();
    }
  }

  /** Luci vere solo per i faretti al coperto, dove la mappa dall'alto non arriva. */
  update(p: THREE.Vector3, night: number) {
    this.night.value = night;
    if (!this.halo) this.group.add(this.halo = halos(this.lamps, this.dusk)); // al primo fotogramma ci sono anche i lampioni della stazione
    this.dusk.value = night; this.halo!.visible = night > 0.03; lamplight.set(night);
    const near = this.under.map((l) => [l.distanceToSquared(p), l] as const).filter((k) => k[0] < 45 * 45).sort((a, b) => a[0] - b[0]);
    this.lights.forEach((l, i) => { l.intensity = near[i] ? 20 : 0; if (near[i]) l.position.copy(near[i][1]); });
  }
}
