import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cut } from './railway';

const STRIDE = 32, CAP = 6000;
const SHUTTERS = [0x4f6b52, 0x7d8a86, 0x5b4636, 0x3d5a48, 0x9a958a, 0x6f3f32].map((c) => new THREE.Color(c));
// larghezza e altezza nominali usate per modellare ogni tipo; l'istanza scala rispetto a queste
const NOM: [number, number][] = [[1, 1.6], [2, 1.45], [1, 2.2], [2, 2.2], [2.3, 2.5], [1.15, 2.3], [1.1, 3], [0.5, 1.1], [0.7, 0.6], [3, 3], [1.5, 2.5]];

type Part = 0 | 1 | 2; // 0 colore fisso, 1 persiana (colore d'istanza), 2 vetro (si accende di notte)

function slab(w: number, h: number, d: number, x: number, y: number, z: number, color: number, part: Part = 0, flat = false) {
  const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
  g.translate(x, y, z);
  // la faccia dentro al muro non si vede mai
  const keep: number[] = [];
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) if (n.getZ(i) > (flat ? 0.5 : -0.5)) keep.push(i);
  const pos = new Float32Array(keep.length * 3), nor = new Float32Array(keep.length * 3), col = new Float32Array(keep.length * 4);
  const c = new THREE.Color(color), p = g.getAttribute('position');
  keep.forEach((k, i) => {
    pos.set([p.getX(k), p.getY(k), p.getZ(k)], i * 3);
    nor.set([n.getX(k), n.getY(k), n.getZ(k)], i * 3);
    col.set([c.r, c.g, c.b, part], i * 4);
  });
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  o.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  o.setAttribute('aPart', new THREE.BufferAttribute(col, 4));
  return o;
}

const TRIM = 0xe9e2d2, GLASS = 0x1d2a33, STONE = 0xa9a294, IRON = 0x24262a, WHITE = 0xe8e8e4;

function build(type: number, near: boolean): THREE.BufferGeometry {
  const [w, h] = NOM[type], p: THREE.BufferGeometry[] = [];
  // da lontano basta la faccia anteriore di ogni pezzo
  const box = (a: number, b: number, d: number, x: number, y: number, z: number, c: number, part: Part = 0, flat = !near) => slab(a, b, d, x, y, z, c, part, flat);
  const frame = (t: number, d: number, c: number) => {
    p.push(box(w + 2 * t, t, d, 0, h / 2 + t / 2, d / 2, c), box(t, h, d, -w / 2 - t / 2, 0, d / 2, c), box(t, h, d, w / 2 + t / 2, 0, d / 2, c));
  };
  const glass = () => p.push(box(w, h, 0.02, 0, 0, 0.01, GLASS, 2));
  const mullions = (nx: number, ny: number, t = 0.05) => {
    if (!near) return;
    for (let i = 0; i <= nx; i++) p.push(box(t, h, 0.05, -w / 2 + (w * i) / nx, 0, 0.03, WHITE, 0, true));
    for (let j = 0; j <= ny; j++) p.push(box(w, t, 0.05, 0, -h / 2 + (h * j) / ny, 0.03, WHITE, 0, true));
  };
  const shutters = () => {
    for (const s of [-1, 1]) {
      p.push(box(w * 0.5, h, 0.045, s * w * 0.76, 0, near ? 0.06 : 0.03, 0xffffff, 1));
      if (near) for (let j = 0; j < 9; j++) p.push(box(w * 0.38, 0.05, 0.02, s * w * 0.76, -h / 2 + ((j + 0.9) * h) / 10, 0.09, 0xd0d0d0, 1, true));
    }
  };
  const railing = (rw: number, depth: number, slab: number) => {
    p.push(box(rw, 0.14, depth, 0, -h / 2 - 0.05, depth / 2, slab));
    if (!near) { p.push(box(rw, 0.05, 0.04, 0, -h / 2 + 1.0, depth, IRON)); return; }
    p.push(box(rw, 0.05, 0.05, 0, -h / 2 + 1.0, depth - 0.04, IRON));
    const n = Math.round(rw / 0.13);
    for (let i = 0; i <= n; i++) p.push(box(0.02, 0.95, 0.02, -rw / 2 + (rw * i) / n, -h / 2 + 0.5, depth - 0.04, IRON));
    for (const s of [-1, 1]) p.push(box(0.05, 0.05, depth, s * rw / 2, -h / 2 + 1.0, depth / 2, IRON), box(0.02, 0.95, 0.02, s * rw / 2, -h / 2 + 0.5, depth / 2, IRON));
  };
  switch (type) {
    case 0: glass(); mullions(2, 3); shutters(); if (near) frame(0.1, 0.04, TRIM); p.push(box(w + 0.3, 0.08, 0.16, 0, -h / 2 - 0.04, 0.08, STONE)); break;
    case 1: glass(); mullions(2, 1, 0.07); if (near) p.push(box(w + 0.1, 0.16, 0.1, 0, h / 2 + 0.02, 0.05, 0xb9bab8)); p.push(box(w + 0.1, 0.05, 0.1, 0, -h / 2, 0.05, 0xc9c9c5)); break;
    case 2: glass(); mullions(2, 3); shutters(); if (near) frame(0.1, 0.04, TRIM); railing(1.9, 0.75, STONE); break;
    case 3: glass(); mullions(3, 1, 0.07); railing(2.7, 1.1, 0xd6d3cc); break;
    case 4: glass(); mullions(2, 1, 0.09); p.push(box(w + 0.2, 0.42, 0.14, 0, h / 2 - 0.1, 0.07, 0xffffff, 1)); if (near) p.push(box(w, 0.35, 0.08, 0, -h / 2 + 0.17, 0.04, 0x55504a)); break;
    case 5: p.push(box(w, h, 0.05, 0, 0, 0.025, 0x6a4b33)); if (near) { for (const s of [-1, 1]) for (const y of [-0.55, 0.45]) p.push(box(w * 0.36, h * 0.3, 0.03, s * w * 0.23, y, 0.06, 0x7d5a3e)); p.push(box(0.05, 0.14, 0.08, 0.08, -0.05, 0.08, 0xb09a5a)); } frame(0.16, 0.12, STONE); break;
    case 6: { // finestra ad arco
      const g: THREE.BufferGeometry[] = [box(w, h - w / 2, 0.02, 0, -w / 4, 0.01, GLASS, 2)];
      const n = 7;
      for (let i = 0; i < n; i++) {
        const y0 = (i / n) * (w / 2), hw = Math.sqrt(Math.max(0, (w / 2) ** 2 - y0 ** 2));
        g.push(box(hw * 2, w / 2 / n, 0.02, 0, h / 2 - w / 2 + y0 + w / 4 / n, 0.01, GLASS, 2));
      }
      p.push(...g);
      if (near) for (let i = 0; i < 9; i++) { const a = (i / 8) * Math.PI, b = box(0.24, 0.14, 0.08, 0, 0, 0.04, STONE); b.rotateZ(a + Math.PI / 2); b.translate(Math.cos(a) * (w / 2 + 0.06), h / 2 - w / 2 + Math.sin(a) * (w / 2 + 0.06), 0); p.push(b); }
      p.push(box(w + 0.3, 0.1, 0.14, 0, -h / 2 - 0.05, 0.07, STONE));
      break;
    }
    case 7: p.push(box(w, h, 0.02, 0, 0, 0.01, 0x14120f)); frame(0.14, 0.05, STONE); break;
    case 9: // orologio della torre civica
      for (let i = 0; i < 12; i++) { const s = Math.PI / 12, b = box(2 * 1.45 * Math.sin(s / 2) + 0.02, 2.9 * Math.cos(s / 2), 0.03, 0, 0, 0.03, 0x4a4d50); b.rotateZ(i * s); p.push(b); }
      for (let i = 0; i < 12; i++) { const b = box(0.09, 0.3, 0.04, 0, 1.18, 0.05, 0xe9dfc4); b.rotateZ((i * Math.PI) / 6); p.push(b); }
      { const a = box(0.12, 0.8, 0.05, 0, 0.36, 0.07, 0xe9dfc4), b = box(0.09, 1.15, 0.05, 0, 0.52, 0.08, 0xe9dfc4); a.rotateZ(1.05); b.rotateZ(-0.6); p.push(a, b); }
      break;
    case 10: p.push(box(w, h, 0.02, 0, 0, 0.02, 0x0d0c0b), box(w + 0.2, 0.14, 0.14, 0, -h / 2, 0.07, STONE)); break;
    default: glass(); if (near) frame(0.07, 0.04, TRIM);
  }
  const m = mergeGeometries(p);
  p.forEach((g) => g.dispose());
  return m;
}

interface Set { mesh: THREE.InstancedMesh; x: number; z: number }

/** Finestre: versione semplice sempre presente, versione modellata solo attorno al giocatore. */
export class Windows {
  readonly group = new THREE.Group();
  count = 0;
  readonly night = { value: 0 };
  private readonly sets: Set[] = [];
  private readonly geo = NOM.map((_, t) => [build(t, true), build(t, false)] as const);
  private readonly material: THREE.MeshStandardMaterial;
  private readonly all = NOM.map(() => ({ mats: [] as Float32Array[], inst: [] as Float32Array[] }));
  private near: THREE.InstancedMesh[] = [];
  private readonly last = new THREE.Vector2(1e9, 0);

  constructor() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.75 });
    m.onBeforeCompile = (s) => {
      s.uniforms.uNight = this.night;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aPart; attribute vec4 aInst; varying vec4 vP; varying vec4 vI;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvP=aPart; vI=aInst;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vP; varying vec4 vI; uniform float uNight;')
        .replace('#include <color_fragment>', `
          float glass=step(1.5,vP.a), shut=step(.5,vP.a)*(1.-glass);
          diffuseColor.rgb*=vP.rgb*mix(vec3(1.),vI.rgb,shut);
          // dietro meta' dei vetri si intravedono le tende
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.40,.36),glass*step(.55,vI.a)*.35);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(roughness,.08,glass);')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=glass*step(fract(vI.a*7.31),.42)*uNight*mix(vec3(1.,.62,.28),vec3(1.,.82,.58),vI.a)*1.5;');
    };
    this.material = m;
  }

  add(raw: ArrayBuffer, x: number, z: number) {
    const v = new DataView(raw), n = raw.byteLength / STRIDE, by = NOM.map(() => [] as number[]);
    for (let i = 0; i < n; i++) if (!cut(v.getFloat32(i * STRIDE, true), v.getFloat32(i * STRIDE + 8, true))) by[v.getUint8(i * STRIDE + 28)].push(i * STRIDE);
    this.count += n;
    const m = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3();
    by.forEach((list, t) => {
      if (!list.length) return;
      const inst = new Float32Array(list.length * 4), mats = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 16), 16);
      list.forEach((o, i) => {
        const f = (k: number) => v.getFloat32(o + k * 4, true);
        const c = v.getUint8(o + 29), sh = SHUTTERS[(c & 7) % SHUTTERS.length];
        Z.set(f(3), 0, f(4)).normalize();
        X.crossVectors(Y, Z);
        m.makeBasis(X.clone().multiplyScalar(f(5) / NOM[t][0]), Y.clone().multiplyScalar(f(6) / NOM[t][1]), Z);
        m.setPosition(f(0) + Z.x * 0.01, f(1), f(2) + Z.z * 0.01);
        m.toArray(mats.array, i * 16);
        inst.set([sh.r, sh.g, sh.b, ((c >> 3) + 0.5) / 32], i * 4);
      });
      const mesh = this.make(this.geo[t][1], mats, inst, list.length);
      mesh.computeBoundingSphere();
      this.sets.push({ mesh, x, z });
      this.all[t].mats.push(mats.array as Float32Array);
      this.all[t].inst.push(inst);
    });
  }

  private make(g: THREE.BufferGeometry, mats: THREE.InstancedBufferAttribute, inst: Float32Array, n: number) {
    const geo = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'aPart']) geo.setAttribute(k, g.getAttribute(k));
    geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 4));
    const mesh = new THREE.InstancedMesh(geo, this.material, 0);
    mesh.instanceMatrix = mats;
    mesh.count = n;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  update(x: number, z: number, near: number, far: number) {
    for (const s of this.sets) s.mesh.visible = Math.hypot(Math.max(Math.abs(s.x - x) - 125, 0), Math.max(Math.abs(s.z - z) - 125, 0)) < far;
    if (!this.near.length) {
      this.near = NOM.map((_, t) => {
        const m = this.make(this.geo[t][0], new THREE.InstancedBufferAttribute(new Float32Array(CAP * 16), 16), new Float32Array(CAP * 4), 0);
        m.frustumCulled = false;
        m.castShadow = t === 2 || t === 3;
        return m;
      });
    }
    if (Math.hypot(this.last.x - x, this.last.y - z) < 6) return;
    this.last.set(x, z);
    this.near.forEach((m, t) => {
      const M = m.instanceMatrix.array as Float32Array, attr = m.geometry.getAttribute('aInst') as THREE.InstancedBufferAttribute;
      let n = 0;
      this.all[t].mats.forEach((a, k) => {
        for (let i = 0; i < a.length && n < CAP; i += 16) {
          if ((a[i + 12] - x) ** 2 + (a[i + 14] - z) ** 2 > near * near) continue;
          M.set(a.subarray(i, i + 16), n * 16);
          (attr.array as Float32Array).set(this.all[t].inst[k].subarray(i / 4, i / 4 + 4), n * 4);
          n++;
        }
      });
      m.count = n;
      m.instanceMatrix.needsUpdate = attr.needsUpdate = true;
    });
  }
}
