import * as THREE from 'three';
import { buffer, texture, type WorldMeta } from './data';
import { HeightMap, HeightTile } from './heights';
import type { Detail } from './detail';
import { gradeTile } from './railway';
import { digTile } from './sites';
import { groundMaterial } from './ground';

const NEAR = 1, FAR = 5; // passo della maglia in metri

function tileGeometry(t: HeightTile, step: number, index: THREE.BufferAttribute): THREE.BufferGeometry {
  const k = t.size / step, w = k + 3; // un anello esterno fa da gonna contro le fessure
  const pos = new Float32Array(w * w * 3), nor = new Float32Array(w * w * 3), uv = new Float32Array(w * w * 2);
  for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
    const c = Math.min(Math.max(i - 1, 0), k) * step, r = Math.min(Math.max(j - 1, 0), k) * step;
    const skirt = i === 0 || j === 0 || i === w - 1 || j === w - 1;
    const o = j * w + i;
    pos.set([t.x0 + c, t.node(c, r) - (skirt ? 4 : 0), t.z0 + r], o * 3);
    const nx = t.node(c - 1, r) - t.node(c + 1, r), nz = t.node(c, r - 1) - t.node(c, r + 1), l = Math.hypot(nx, 2, nz);
    nor.set([nx / l, 2 / l, nz / l], o * 3);
    uv.set([c / t.size, r / t.size], o * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/**
 * Soletta sopra gli scavi: la superficie originale del terreno, ritagliata lungo i muri.
 * I triangoli a cavallo del bordo si dividono fino a circa 12 cm; il resto lo copre lo spessore del parapetto.
 */
function lid(t: HeightTile): THREE.BufferGeometry | null {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], open = t.open!;
  type P = [number, number, number];
  const half = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const split = (a: P, b: P, c: P, n: P, depth: number) => {
    const ab = half(a, b), bc = half(b, c), ca = half(c, a), k = [a, b, c, ab, bc, ca].filter((q) => open(q[0], q[2])).length;
    if (k === 6) return;
    if (k && depth) { split(a, ab, ca, n, depth - 1); split(ab, b, bc, n, depth - 1); split(ca, bc, c, n, depth - 1); split(ab, bc, ca, n, depth - 1); return; }
    if (k && open((a[0] + b[0] + c[0]) / 3, (a[2] + b[2] + c[2]) / 3)) return;
    for (const q of [a, b, c]) { pos.push(...q); nor.push(...n); uv.push((q[0] - t.x0) / t.size, (q[2] - t.z0) / t.size); }
  };
  for (let r = 0; r < t.size; r++) for (let c = 0; c < t.size; c++) {
    if (!t.dug(c, r)) continue;
    const at = (i: number, j: number): P => [t.x0 + c + i, t.upper(c + i, r + j), t.z0 + r + j], [o, e, s, d] = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)];
    const up = (a: P, b: P, q: P): P => { const n = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).cross(new THREE.Vector3(...q).sub(new THREE.Vector3(...a))).normalize(); return [n.x, n.y, n.z]; };
    split(o, s, e, up(o, s, e), 3); split(e, s, d, up(e, s, d), 3);
  }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  for (const [k, v, n] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
  return g;
}

function gridIndex(k: number) {
  const w = k + 3, a = new Uint32Array((w - 1) * (w - 1) * 6);
  let q = 0;
  for (let j = 0; j < w - 1; j++) for (let i = 0; i < w - 1; i++) {
    const o = j * w + i;
    a.set([o, o + w, o + 1, o + 1, o + w, o + w + 1], q);
    q += 6;
  }
  return new THREE.BufferAttribute(a, 1);
}

interface Tile { t: HeightTile; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; near?: THREE.BufferGeometry; far: THREE.BufferGeometry; hi: 0 | 1 | 2; tex: THREE.Texture[]; graded: boolean }

export class Terrain {
  readonly group = new THREE.Group();
  readonly heights: HeightMap;
  /** Triangoli delle solette sopra gli scavi, in coordinate mondo: servono anche alla fisica e ai soffitti. */
  readonly lids: Float32Array[] = [];
  private readonly tiles: Tile[] = [];
  private readonly idx = { near: gridIndex(250 / NEAR), far: gridIndex(250 / FAR) };
  private overview!: THREE.Texture;
  private overviewMask!: THREE.Texture;
  private overviewMask2!: THREE.Texture;

  constructor(private readonly meta: WorldMeta, private readonly detail: Detail) { this.heights = new HeightMap(meta.tileSize); }

  async load() {
    const { tiles, tileSize } = this.meta;
    [this.overview, this.overviewMask, this.overviewMask2] = await Promise.all([texture('overview.webp'), texture('overview_m.webp', false), texture('overview_n.webp', false)]);
    await Promise.all(tiles.map(async ([ix, iz]) => {
      const t = new HeightTile(ix, iz, tileSize, new Uint16Array(await buffer(`ground/${ix}_${iz}.bin`)));
      const rail = gradeTile(t), graded = digTile(t) || rail;
      this.heights.add(t);
      const far = tileGeometry(t, FAR, this.idx.far);
      const mesh = new THREE.Mesh(far, this.material(t));
      mesh.receiveShadow = true;
      mesh.renderOrder = 0.5; // dopo case, alberi e auto: il suolo e' il materiale piu' caro e molto resta coperto
      this.group.add(mesh);
      const cover = t.top && lid(t);
      if (cover) {
        const m = new THREE.Mesh(cover, mesh.material);
        m.castShadow = m.receiveShadow = true; m.renderOrder = 0.5;
        this.group.add(m); this.lids.push(cover.getAttribute('position').array as Float32Array);
      }
      this.tiles.push({ t, mesh, far, hi: 0, tex: [], graded });
    }));
  }

  get overviewTexture() { return this.overview; }

  private material(t: HeightTile) {
    const a = this.meta.area, o = this.meta.origin, w = a.eMax - a.eMin, h = a.nMax - a.nMin;
    return groundMaterial(this.detail, { base: this.overview, mask: this.overviewMask, mask2: this.overviewMask2, rect: this.overviewRect(t, w, h, a.eMin - o.e, -(a.nMax - o.n)) });
  }

  private overviewRect(t: HeightTile, w: number, h: number, x: number, z: number) {
    return new THREE.Vector4((t.x0 - x) / w, (t.z0 - z) / h, t.size / w, t.size / h);
  }

  /** Dettaglio alto solo attorno al giocatore: maglia da 1 m e ortofoto a 12 cm. */
  update(x: number, z: number, radius: number) {
    for (const s of this.tiles) {
      const c = s.t.size / 2, d = Math.max(Math.abs(s.t.x0 + c - x), Math.abs(s.t.z0 + c - z)) - c;
      const want = d < radius;
      // attorno ai binari la maglia larga taglierebbe la massicciata: li' il dettaglio arriva prima
      const fine = radius + (s.graded ? 160 : 0);
      if (d < fine && s.mesh.geometry === s.far) {
        s.near ??= tileGeometry(s.t, NEAR, this.idx.near);
        s.mesh.geometry = s.near;
      } else if (d > fine + 60 && s.mesh.geometry !== s.far) s.mesh.geometry = s.far;
      if (want && s.hi === 0) void this.sharpen(s);
      else if (d > radius + 260 && s.hi === 2) this.blur(s);
    }
  }

  private async sharpen(s: Tile) {
    s.hi = 1;
    const n = `${s.t.ix}_${s.t.iz}`;
    s.tex = await Promise.all([texture(`ground/${n}.webp`), texture(`ground/${n}_m.webp`, false), texture(`ground/${n}_n.webp`, false)]);
    const u = s.mesh.material.userData.u;
    s.mesh.material.map = s.tex[0];
    u.uMask.value = s.tex[1]; u.uMask2.value = s.tex[2];
    u.uRect.value.set(0, 0, 1, 1);
    s.hi = 2;
  }

  private blur(s: Tile) {
    const a = this.meta.area, o = this.meta.origin, u = s.mesh.material.userData.u;
    s.mesh.material.map = this.overview;
    u.uMask.value = this.overviewMask; u.uMask2.value = this.overviewMask2;
    u.uRect.value.copy(this.overviewRect(s.t, a.eMax - a.eMin, a.nMax - a.nMin, a.eMin - o.e, -(a.nMax - o.n)));
    s.tex.forEach((t) => { t.dispose(); (t.image as ImageBitmap).close(); });
    s.tex = [];
    s.hi = 0;
  }

  get pending() { return this.tiles.some((t) => t.hi === 1); }
}
