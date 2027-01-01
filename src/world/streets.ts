import * as THREE from 'three';
import { buffer, type WorldMeta } from './data';
import type { Detail } from './detail';
import type { HeightMap } from './heights';
import type { Solid } from './buildings';
import type { Physics } from '../game/physics';
import { grade } from './railway';
import { bare } from './sites';

const KERB = 0.13; // larghezza del cordolo di granito
const LIFT_CELLS = 2; // celle per metro della griglia dei rialzi

/** Marciapiede chiaro di asfalto fine: lo stesso codice serve al terreno da lontano e alla maglia da vicino. */
export const WALK_GLSL = `
  // le derivate arrivano da fuori: cosi' si puo' leggere la trama solo dove serve
  vec3 walkColor(vec2 p, vec2 dx, vec2 dy, sampler2D road, sampler2D grain, float near){
    vec4 a=textureGrad(road,p*.19,dx*.19,dy*.19), b=textureGrad(grain,p*.031,dx*.031,dy*.031);
    float seam=smoothstep(.985,1.,abs(fract((p.x*.94+p.y*.34)/3.1)*2.-1.))*near;
    return vec3(.215,.208,.196)*mix(1.,.55+a.r*.9,.75*near)*(.80+.42*b.a)*(1.-.35*a.g*near)*(1.-.18*seam); }
  // Muro di sostegno a conci per le scarpate troppo ripide per un pavimento, proiettato di lato perche' la trama non si stiri.
  vec3 wallStone(vec3 w, vec3 n, sampler2D road, float worn){
    vec2 u=vec2(abs(n.x)>abs(n.z)?w.z:w.x,w.y), c=vec2(u.x/.62+.5*mod(floor(u.y/.3),2.),u.y/.3), f=abs(fract(c)-.5), id=floor(c); float h=fract(sin(dot(id,vec2(12.9898,78.233)))*43758.5453), e=max(fwidth(u.y)/.3,.02);
    float joint=max(smoothstep(.47-e,.5,f.y),smoothstep(.485-e,.5,f.x))*(1.-smoothstep(.3,.8,e));
    return vec3(.30,.285,.26)*(.78+.4*h)*(.75+.5*textureLod(road,u*.31,2.).r)*(1.-.5*joint)*(.85+.3*worn); }`;

interface Tile { x: number; z: number; walk?: THREE.Mesh; paint?: THREE.Mesh; solid?: Solid; ramp?: Solid }

/** Marciapiedi rialzati con cordolo e segnaletica orizzontale, posati sulle quote del terreno. */
export class Streets {
  readonly group = new THREE.Group();
  private readonly tiles = new Map<string, Tile>();
  private readonly lifts = new Map<string, Uint8Array>();
  private readonly size: number;

  private readonly walkMat: THREE.Material;
  private readonly paintMat: THREE.Material;

  constructor(private readonly meta: WorldMeta, private readonly heights: HeightMap, private readonly detail: Detail, private readonly ph: Physics) { this.size = meta.tileSize; this.walkMat = this.walkMaterial(); this.paintMat = this.paintMaterial(); }

  async load() {
    const [quads, kinds] = await Promise.all([buffer('markings.bin'), buffer('markings_col.bin')]);
    const byTile = this.sortMarkings(new Float32Array(quads), new Uint8Array(kinds));
    await Promise.all(this.meta.tiles.map(async ([ix, iz]) => {
      const key = `${ix}_${iz}`;
      this.add(ix, iz, await buffer(`walks/${key}.bin`), byTile.get(key));
      this.solidify(key);
    }));
  }

  /** Posa marciapiedi e segnaletica di un tassello; `marks`: quadrilateri in coordinate del gioco e loro tipo. */
  add(ix: number, iz: number, walks: ArrayBuffer | null, marks?: { p: ArrayLike<number>; k: ArrayLike<number> }) {
    const S = this.size, key = `${ix}_${iz}`, tile: Tile = { x: (ix + 0.5) * S, z: -(iz + 0.5) * S }, made = walks && this.walkGeometry(ix * S, -(iz + 1) * S, walks, key);
    if (made) { tile.walk = new THREE.Mesh(made.g, this.walkMat); tile.walk.receiveShadow = true; tile.solid = made.solid; tile.ramp = made.ramp; this.group.add(tile.walk); }
    if (marks?.k.length) { tile.paint = new THREE.Mesh(this.paintGeometry(marks.p, marks.k, this.soil(ix * S, -(iz + 1) * S)), this.paintMat); tile.paint.receiveShadow = true; tile.paint.renderOrder = 1; this.group.add(tile.paint); }
    this.tiles.set(key, tile);
    return tile;
  }

  /** Rende solidi i marciapiedi di un tassello, con le rampe che addolciscono i cordoli. */
  solidify(key: string) {
    const t = this.tiles.get(key);
    if (t?.solid) this.ph.mesh(t.solid);
    if (t?.ramp?.indices.length) this.ph.mesh(t.ramp, true);
  }

  remove(key: string) {
    const t = this.tiles.get(key);
    for (const m of [t?.walk, t?.paint]) if (m) { this.group.remove(m); m.geometry.dispose(); }
    this.tiles.delete(key); this.lifts.delete(key);
  }

  /** Rialzo del marciapiede in un punto, in metri; 0 dove si cammina sul terreno. */
  lift(x: number, z: number) {
    const S = this.size, ix = Math.floor(x / S), iz = Math.floor(-z / S), n = S * LIFT_CELLS;
    const g = this.lifts.get(`${ix}_${iz}`);
    return g ? g[Math.min(n - 1, Math.floor((z + (iz + 1) * S) * LIFT_CELLS)) * n + Math.min(n - 1, Math.floor((x - ix * S) * LIFT_CELLS))] / 1000 : 0;
  }

  /** Quota su cui si appoggiano arredi, auto e persone. */
  floor(x: number, z: number) { return (this.heights.at(x, z) ?? 0) + this.lift(x, z); }

  private sortMarkings(p: Float32Array, k: Uint8Array) {
    const out = new Map<string, { p: number[]; k: number[] }>(), S = this.size;
    k.forEach((kind, i) => {
      const q = [...p.subarray(i * 8, i * 8 + 8)], x = (q[0] + q[4]) / 2, z = (q[1] + q[5]) / 2, h = this.heights.at(x, z);
      if (h === null || grade(x, z, h) !== h || bare(x, z)) return;
      const key = `${Math.floor(x / S)}_${Math.floor(-z / S)}`, t = out.get(key) ?? { p: [], k: [] };
      out.set(key, t); t.p.push(...q); t.k.push(kind);
    });
    return out;
  }

  /** Quota del suolo vista da un tassello: oltre il suo bordo, finche' il vicino non c'e', vale la quota del bordo. */
  private soil(x0: number, z0: number) {
    const S = this.size, { heights } = this, near = (v: number, a: number) => Math.min(a + S - 0.01, Math.max(a + 0.01, v));
    return (x: number, z: number) => (heights.tileAt(x, z) ? heights.at(x, z) : heights.at(near(x, x0), near(z, z0))) ?? 0;
  }

  private paintGeometry(p: ArrayLike<number>, k: ArrayLike<number>, soil: (x: number, z: number) => number) {
    const n = k.length, pos = new Float32Array(n * 12), nor = new Float32Array(n * 12), uv = new Float32Array(n * 8), kind = new Uint8Array(n * 4), idx = new Uint32Array(n * 6);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < 4; j++) {
        const x = p[i * 8 + j * 2], z = p[i * 8 + j * 2 + 1], o = i * 4 + j;
        // rappezzi e tombini stanno sotto la vernice
        pos.set([x, soil(x, z) + (k[i] === 4 ? 0.012 : k[i] === 3 || k[i] === 5 ? 0.018 : 0.026), z], o * 3); nor[o * 3 + 1] = 1;
        uv.set([j === 1 || j === 2 ? 1 : 0, j > 1 ? 1 : 0], o * 2); kind[o] = k[i];
      }
      const cross = (p[i * 8 + 2] - p[i * 8]) * (p[i * 8 + 5] - p[i * 8 + 1]) - (p[i * 8 + 3] - p[i * 8 + 1]) * (p[i * 8 + 4] - p[i * 8]);
      idx.set((cross < 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((v) => v + i * 4), i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aKind', new THREE.BufferAttribute(kind, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    return g;
  }

  private walkGeometry(x0: number, z0: number, raw: ArrayBuffer, key: string) {
    const [nv, ni, ns] = new Uint32Array(raw, 0, 3);
    if (!ni) return null;
    let at = 12;
    const idx = new Uint32Array(raw, at, ni); at += ni * 4;
    const xz = new Uint16Array(raw, at, nv * 2); at += nv * 4;
    const ends = new Uint16Array(raw, at, ns * 4); at += ns * 8;
    const lift = new Uint8Array(raw, at, nv); at += nv;
    const l0 = new Uint8Array(raw, at, ns), l1 = new Uint8Array(raw, at + ns, ns), type = new Uint8Array(raw, at + ns * 2, ns);
    const pos: number[] = [], nor: number[] = [], part: number[] = [], out: number[] = [], solid: number[] = [], si: number[] = [], ramp: number[] = [], ri: number[] = [];
    const h = this.soil(x0, z0);
    const graded = (x: number, z: number) => { const k = h(x, z); return grade(x, z, k) !== k || bare(x, z); };
    const skip = new Uint8Array(nv);
    for (let i = 0; i < nv; i++) {
      const x = x0 + xz[i * 2] / 100, z = z0 + xz[i * 2 + 1] / 100, y = h(x, z);
      skip[i] = +graded(x, z);
      pos.push(x, y + lift[i] / 1000, z); part.push(0, 0);
      const nx = h(x - 0.7, z) - h(x + 0.7, z), nz = h(x, z - 0.7) - h(x, z + 0.7), l = Math.hypot(nx, 1.4, nz); nor.push(nx / l, 1.4 / l, nz / l);
    }
    solid.push(...pos);
    const n = this.size * LIFT_CELLS, grid = new Uint8Array(n * n); this.lifts.set(key, grid);
    for (let i = 0; i < ni; i += 3) {
      const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
      if (skip[a] || skip[b] || skip[c]) continue;
      if (this.heights.tileAt(x0 + 1, z0 + 1)?.top) { const y = [a, b, c].map((v) => pos[v * 3 + 1]); if (Math.max(...y) - Math.min(...y) > 1.1) continue; } // fra strada e Via Rusca c'e' un muro, non una rampa
      out.push(a, b, c); si.push(a, b, c);
      this.mark(grid, n, [a, b, c].map((v) => [xz[v * 2] / 100 * LIFT_CELLS, xz[v * 2 + 1] / 100 * LIFT_CELLS]), (lift[a] + lift[b] + lift[c]) / 3);
    }
    let run = 0;
    for (let i = 0; i < ns; i++) {
      const ax = x0 + ends[i * 4] / 100, az = z0 + ends[i * 4 + 1] / 100, bx = x0 + ends[i * 4 + 2] / 100, bz = z0 + ends[i * 4 + 3] / 100, L = Math.hypot(bx - ax, bz - az);
      if (L < 0.02 || graded(ax, az) || graded(bx, bz)) continue;
      // il marciapiede sta a sinistra di chi va da a verso b (nord in alto): `n` punta verso la strada
      const nx = -(bz - az) / L, nz = (bx - ax) / L, ya = h(ax, az), yb = h(bx, bz), ta = ya + l0[i] / 1000, tb = yb + l1[i] / 1000, k = type[i];
      const quad = (p: number[][], N: number[], u: number[][]) => { const o = pos.length / 3; p.forEach((q) => { pos.push(...q); nor.push(...N); }); u.forEach((q) => part.push(...q)); out.push(o, o + 1, o + 2, o, o + 2, o + 3); };
      const s = run, e = run + L; run = e;
      if (k) quad([[ax - nx * KERB, h(ax - nx * KERB, az - nz * KERB) + l0[i] / 1000 + 0.012, az - nz * KERB], [ax + nx * 0.01, ta + 0.012, az + nz * 0.01], [bx + nx * 0.01, tb + 0.012, bz + nz * 0.01], [bx - nx * KERB, h(bx - nx * KERB, bz - nz * KERB) + l1[i] / 1000 + 0.012, bz - nz * KERB]], [0, 1, 0], [[1, s], [1, s], [1, e], [1, e]]);
      quad([[ax + nx * 0.01, ta + 0.012, az + nz * 0.01], [ax + nx * 0.025, ya - 0.12, az + nz * 0.025], [bx + nx * 0.025, yb - 0.12, bz + nz * 0.025], [bx + nx * 0.01, tb + 0.012, bz + nz * 0.01]], [nx * 0.92, 0.39, nz * 0.92], [[1 + (k ^ 1), s], [1 + (k ^ 1), s], [1 + (k ^ 1), e], [1 + (k ^ 1), e]]);
      // per la fisica il bordo e' una rampa corta: le ruote salgono senza scatti
      const o = ramp.length / 3; ramp.push(ax, ta, az, ax + nx * 0.22, ya - 0.01, az + nz * 0.22, bx + nx * 0.22, yb - 0.01, bz + nz * 0.22, bx, tb, bz); ri.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    if (!out.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(part, 2)); g.setIndex(out);
    return { g, solid: { positions: Float32Array.from(solid), indices: Uint32Array.from(si) }, ramp: { positions: Float32Array.from(ramp), indices: Uint32Array.from(ri) } };
  }

  private mark(grid: Uint8Array, n: number, t: number[][], v: number) {
    const [a, b, c] = t, d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(d) < 1e-6) return;
    const lo = (i: number) => Math.max(0, Math.floor(Math.min(a[i], b[i], c[i]))), hi = (i: number) => Math.min(n - 1, Math.floor(Math.max(a[i], b[i], c[i])));
    for (let y = lo(1); y <= hi(1); y++) for (let x = lo(0); x <= hi(0); x++) {
      const px = x + 0.5 - a[0], py = y + 0.5 - a[1], u = (px * (c[1] - a[1]) - (c[0] - a[0]) * py) / d, w = ((b[0] - a[0]) * py - px * (b[1] - a[1])) / d;
      if (u >= -0.01 && w >= -0.01 && u + w <= 1.01) grid[y * n + x] = v;
    }
  }

  private walkMaterial() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.93, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uRoad: { value: this.detail.road }, uGrain: { value: this.detail.grain } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aPart; varying vec2 vQ; varying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvQ=aPart; vW=position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vQ; varying vec3 vW; uniform sampler2D uRoad,uGrain; ${WALK_GLSL}`)
        .replace('#include <color_fragment>', `
          float near=1.-smoothstep(20.,90.,length(vW-cameraPosition));
          vec3 slab=walkColor(vW.xz,dFdx(vW.xz),dFdy(vW.xz),uRoad,uGrain,near), wn=inverseTransformDirection(normalize(vNormal),viewMatrix);
          if(wn.y<.8) slab=mix(wallStone(vW,wn,uRoad,.5),slab,smoothstep(.62,.8,wn.y));
          // granito a conci da un metro; il bordo verso i prati e' di cemento
          vec4 gr=texture2D(uRoad,vec2(vQ.y*.45,vW.y*.5+dot(vW.xz,vec2(.31,.17)))); float id=fract(sin(floor(vQ.y)*12.9898)*43758.5453), joint=smoothstep(.965,.995,abs(fract(vQ.y)*2.-1.))*near;
          vec3 stone=mix(vec3(.36,.355,.345),vec3(.235,.23,.22),step(1.5,vQ.x))*(.62+gr.r*.75)*(.86+.28*id)*(1.-.55*joint);
          diffuseColor.rgb=mix(slab,stone,step(.5,vQ.x));`);
    };
    return m;
  }

  private paintMaterial() {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.78, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uRoad: { value: this.detail.road }, uGrain: { value: this.detail.grain } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aKind; varying float vK; varying vec2 vU; varying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvK=aKind; vU=uv; vW=position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vK; varying vec2 vU; varying vec3 vW; uniform sampler2D uRoad,uGrain;')
        .replace('#include <color_fragment>', `
          float k=floor(vK+.5), near=1.-smoothstep(20.,80.,length(vW-cameraPosition)); vec4 r=texture2D(uRoad,vW.xz*.23), b=texture2D(uGrain,vW.xz*.045);
          vec3 c;
          if(k<2.5){ // vernice consumata: dalle graniglie affiora l'asfalto
            c=k<.5?vec3(.60,.60,.575):k<1.5?vec3(.66,.42,.035):vec3(.06,.16,.45);
            float worn=smoothstep(.50,.86,r.r*.62+b.a*.55+r.g*.5)*.62*near+.10; c=mix(c,vec3(.10),worn);
          } else if(k<3.5){ // chiusino di ghisa
            vec2 q=vU*2.-1.; float d=length(q); if(d>1.) discard;
            float rib=step(.5,fract(q.x*5.))*step(.5,fract(q.y*5.)); c=vec3(.075,.07,.065)*(d>.86?1.9:.7+rib*.7)*(.7+.6*r.r);
          } else if(k<4.5) c=vec3(.062,.063,.066)*(.55+r.r*.95);
          else { float bar=step(.45,fract(vU.x*7.)); vec2 q=abs(vU-.5); c=max(q.x,q.y)>.44?vec3(.13,.125,.12):vec3(.10,.095,.09)*bar+.006; }
          diffuseColor.rgb=c;`);
    };
    return m;
  }

  /** I marciapiedi si vedono dove il terreno ha la maglia fine; da lontano li dipinge il terreno. */
  update(x: number, z: number, radius: number) {
    const c = this.size / 2;
    for (const t of this.tiles.values()) {
      const d = Math.max(Math.abs(t.x - x), Math.abs(t.z - z)) - c;
      if (t.walk) t.walk.visible = d < radius + 30;
      if (t.paint) t.paint.visible = d < radius + 260;
    }
  }
}
