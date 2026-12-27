import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buffer, type MapData, type PropsData } from './data';
import type { HeightMap } from './heights';
import type { Physics } from '../game/physics';
import { solidOf } from './buildings';

const paint = (g: THREE.BufferGeometry, color: number, glow = 0) => {
  const n = g.index ? g.toNonIndexed() : g, c = new THREE.Color(color), k = n.getAttribute('position').count, a = new Float32Array(k * 4);
  for (let i = 0; i < k; i++) a.set([c.r, c.g, c.b, glow], i * 4);
  n.deleteAttribute('uv');
  n.setAttribute('aCol', new THREE.BufferAttribute(a, 4));
  return n;
};
const cyl = (r0: number, r1: number, h: number, x: number, y: number, z: number, c: number, glow = 0, seg = 10) => paint(new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z), c, glow);
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number, glow = 0) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c, glow);
const range = (n: number) => [...Array(n).keys()];

/** Arredo modellato in modo semplice; il fronte guarda +z (verso la strada). */
const MODELS: Record<string, () => THREE.BufferGeometry[]> = {
  bench: () => [...range(4).map((i) => box(1.7, 0.035, 0.09, 0, 0.45, -0.18 + i * 0.12, 0x8a5b36)), ...range(3).map((i) => box(1.7, 0.09, 0.03, 0, 0.6 + i * 0.12, -0.25 - i * 0.025, 0x8a5b36)),
    ...[-0.65, 0.65].flatMap((x) => [box(0.05, 0.45, 0.42, x, 0.22, 0, 0x2a2d2f), box(0.05, 0.5, 0.05, x, 0.68, -0.29, 0x2a2d2f)])],
  lamp: () => [cyl(0.09, 0.055, 6.2, 0, 0, 0, 0x3c4144), cyl(0.14, 0.12, 0.7, 0, 0, 0, 0x33383a), box(0.07, 0.07, 1.1, 0, 6.2, 0.5, 0x3c4144), box(0.24, 0.1, 0.62, 0, 6.2, 1.1, 0x3c4144), box(0.18, 0.03, 0.5, 0, 6.14, 1.1, 0xfff0cf, 1)],
  bin: () => [cyl(0.2, 0.22, 0.75, 0, 0.08, 0, 0x3f4a45, 0, 14), cyl(0.235, 0.235, 0.05, 0, 0.83, 0, 0x2a302d, 0, 14)],
  fountain: () => [cyl(1.5, 1.6, 0.55, 0, 0, 0, 0xa7a196, 0, 28), cyl(1.42, 1.42, 0.02, 0, 0.55, 0, 0x2e6370, 0, 28), cyl(0.28, 0.2, 1.4, 0, 0, 0, 0xb3ada1, 0, 14), cyl(0.2, 0.65, 0.16, 0, 1.35, 0, 0xb3ada1, 0, 20), cyl(0.05, 0.02, 0.5, 0, 1.5, 0, 0xc9e2ea, 0, 8)],
  tap: () => [cyl(0.16, 0.14, 0.95, 0, 0, 0, 0x4c5450, 0, 12), box(0.05, 0.05, 0.2, 0, 0.8, 0.18, 0xb09a5a), box(0.4, 0.12, 0.4, 0, 0.06, 0.35, 0x9a958b)],
  bollard: () => [cyl(0.075, 0.07, 0.85, 0, 0, 0, 0x3a3d40, 0, 12), cyl(0.09, 0.05, 0.08, 0, 0.85, 0, 0x3a3d40, 0, 12)],
  stop: () => [cyl(0.04, 0.04, 2.7, 0, 0, 0, 0x8d9295), box(0.5, 0.5, 0.05, 0, 2.5, 0.03, 0xf0c419), box(0.42, 0.16, 0.06, 0, 2.52, 0.035, 0x1c3f7a), box(0.45, 0.62, 0.05, 0, 1.45, 0.03, 0xf2f2ee)],
  signal: () => [cyl(0.07, 0.06, 3.0, 0, 0, 0, 0x3b4043), box(0.3, 0.9, 0.24, 0, 3.0, 0, 0x16181a), ...[0xb02018, 0xb07a18, 0x1c9a3c].map((c, i) => box(0.18, 0.18, 0.03, 0, 3.28 - i * 0.28, 0.13, c, i === 2 ? 1 : 0))],
  flag: () => [cyl(0.06, 0.035, 8, 0, 0, 0, 0xd5d7d8), box(1.4, 1.4, 0.03, 0.75, 7.1, 0, 0xc8102e), box(0.26, 0.84, 0.04, 0.75, 7.1, 0, 0xffffff), box(0.84, 0.26, 0.04, 0.75, 7.1, 0, 0xffffff)],
  post: () => [box(0.45, 0.62, 0.32, 0, 1.15, 0, 0xf5c400), cyl(0.05, 0.05, 0.85, 0, 0, 0, 0x4a4d50), box(0.28, 0.03, 0.02, 0, 1.32, 0.165, 0x222222)],
  hydrant: () => [cyl(0.12, 0.11, 0.75, 0, 0, 0, 0xb3241c, 0, 12), cyl(0.13, 0.04, 0.12, 0, 0.75, 0, 0xb3241c, 0, 12), box(0.4, 0.1, 0.1, 0, 0.55, 0, 0xb3241c)],
};
const COLLIDE: Record<string, [number, number]> = { lamp: [0.13, 6], bin: [0.23, 0.9], fountain: [1.55, 0.7], tap: [0.2, 1], bollard: [0.1, 0.95], stop: [0.06, 2.7], signal: [0.09, 3.3], flag: [0.08, 7], post: [0.25, 1.4], hydrant: [0.14, 0.85] };

export class Props {
  readonly group = new THREE.Group();
  readonly night = { value: 0 };
  readonly lamps: THREE.Vector3[] = [];
  private readonly lights: THREE.PointLight[] = [];
  private readonly mat = new THREE.MeshStandardMaterial({ roughness: 0.7 });

  constructor(private readonly heights: HeightMap, private readonly ph: Physics) {
    this.mat.onBeforeCompile = (s) => {
      s.uniforms.uNight = this.night;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aCol; varying vec4 vC;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvC=aCol;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vC; uniform float uNight;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=vC.rgb;')
        .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vC.rgb*vC.a*(.05+uNight*6.);');
    };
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

  build(p: PropsData, map: MapData) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    for (const [kind, list] of Object.entries(p.props)) {
      const mesh = new THREE.InstancedMesh(mergeGeometries(MODELS[kind]()), this.mat, list.length);
      list.forEach(([x, y, z, yaw], i) => {
        mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(up, yaw), one));
        const c = COLLIDE[kind];
        if (c) this.ph.cylinder(x, y - 0.3, z, c[0], c[1] + 0.3);
        else this.ph.box(x, y + 0.35, z, 0.85, 0.35, 0.28, yaw);
        if (kind === 'lamp') this.lamps.push(new THREE.Vector3(1.1 * Math.sin(yaw) + x, y + 5.9, 1.1 * Math.cos(yaw) + z));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.computeBoundingSphere();
      this.group.add(mesh);
    }
    const parts: THREE.BufferGeometry[] = [];
    const seg = (a: [number, number, number], b: [number, number, number], h: number, t: number, lift: number, col: number) => {
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]);
      if (l < 0.05) return;
      const g = paint(new THREE.BoxGeometry(l + t, h, t), col);
      g.applyMatrix4(new THREE.Matrix4().makeShear((b[1] - a[1]) / l, 0, 0, 0, 0, 0));
      g.rotateY(-Math.atan2(b[2] - a[2], b[0] - a[0])); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + lift + h / 2, (a[2] + b[2]) / 2);
      parts.push(g);
    };
    for (const w of p.walls) for (let i = 1; i < w.p.length; i++) {
      const [a, b] = [w.p[i - 1], w.p[i]], y0 = Math.min(a[1], b[1]) - 0.5, y1 = Math.max(a[1], b[1]) + w.h;
      if (w.k === 'fence' || w.k === 'guard_rail') { seg(a, b, 0.05, 0.05, w.h - 0.05, 0x4a4f52); seg(a, b, 0.04, 0.04, w.h * 0.5, 0x4a4f52); parts.push(cyl(0.03, 0.03, w.h, a[0], a[1], a[2], 0x4a4f52, 0, 6)); }
      else seg(a, b, w.h + 0.6, w.k === 'hedge' ? 0.8 : 0.35, -0.6, w.k === 'hedge' ? 0x3c5a2c : 0xb5ab9a);
      this.ph.wall([a[0], a[2]], [b[0], b[2]], y0, y1, w.k === 'hedge' ? 0.8 : 0.3);
    }
    for (const r of p.rails) for (const side of [-0.7175, 0.7175]) for (let i = 1; i < r.length; i++) {
      const [ax, az] = r[i - 1], [bx, bz] = r[i], l = Math.hypot(bx - ax, bz - az), nx = (-(bz - az) / l) * side, nz = ((bx - ax) / l) * side, n = Math.max(1, Math.ceil(l / 4));
      for (let k = 0; k < n; k++) {
        const at = (t: number): [number, number, number] | null => { const x = ax + (bx - ax) * t + nx, z = az + (bz - az) * t + nz, y = this.heights.at(x, z); return y === null ? null : [x, y, z]; };
        const a = at(k / n), b = at((k + 1) / n);
        if (a && b) seg(a, b, 0.14, 0.07, 0, 0x6d6a68);
      }
    }
    if (parts.length) this.static(mergeGeometries(parts), false);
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

  async markings() {
    const [pos, col] = await Promise.all([buffer('markings.bin'), buffer('markings_col.bin')]);
    const p = new Float32Array(pos), kind = new Uint8Array(col), idx = new Uint32Array(kind.length * 6), c = new Uint8Array(kind.length * 12);
    kind.forEach((k, i) => {
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
      for (let j = 0; j < 4; j++) c.set(k ? [214, 160, 22] : [205, 205, 200], (i * 4 + j) * 3);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Float32Array.from({ length: p.length }, (_, i) => +(i % 3 === 1)), 3));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3, true));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
    m.receiveShadow = true;
    this.group.add(m);
  }

  /** Solo i sei lampioni piu' vicini proiettano luce vera. */
  update(p: THREE.Vector3, night: number) {
    this.night.value = night;
    const near = night > 0.05 ? this.lamps.map((l) => [l.distanceToSquared(p), l] as const).sort((a, b) => a[0] - b[0]).slice(0, this.lights.length) : [];
    this.lights.forEach((l, i) => { l.intensity = near[i] ? 60 * night : 0; if (near[i]) l.position.copy(near[i][1]); });
  }
}
