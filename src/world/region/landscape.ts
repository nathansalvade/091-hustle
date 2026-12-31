import * as THREE from 'three';
import { fromBitmap, dataUrl } from '../data';
import type { Detail } from '../detail';
import type { Tree, Trees } from '../trees';
import { blocks } from './grids';
import { discard } from './meshes';
import { landMaterial, type Stand } from './materials';
import type { Jobs, Pool } from './pool';
import type { LandData } from './worker';

/** Tre livelli di paesaggio: lato del riquadro, passo dei nodi e profondita' della gonna contro le fessure, in metri. */
const LEVELS = [{ side: 1000, step: 5, skirt: 12 }, { side: 4000, step: 25, skirt: 45 }, { side: 16000, step: 100, skirt: 150 }] as const;
const PARTS = 4;
/** Entro questa distanza il livello piu' fine usa tutti i suoi nodi. */
const CLOSE = 700;

interface Sheet {
  lv: number; key: string; x: number; z: number; state: 'vuoto' | 'attesa' | 'pronto' | 'guasto';
  data?: LandData; mesh?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; homes?: THREE.Mesh;
  /** parti nascoste perche' al loro posto c'e' qualcosa di piu' fine */
  hidden: number; fine: boolean; dirty: boolean;
}

const cache = new Map<string, Uint16Array[]>();
const pieces = (lv: number, stride: number) => { const k = `${lv}/${stride}`; let b = cache.get(k); if (!b) cache.set(k, b = blocks(LEVELS[lv].side / LEVELS[lv].step, PARTS, stride) as Uint16Array[]); return b; };

/** Tutto il territorio visto da lontano: riquadri sempre piu' larghi, che si cedono il posto senza buchi ne' sovrapposizioni. */
export class Landscape {
  readonly group = new THREE.Group();
  private readonly sheets = new Map<string, Sheet>();
  private reach = 3000;

  constructor(list: [number, number, number][], private readonly pool: Pool, private readonly jobs: Jobs, private readonly detail: Detail, private readonly trees: Trees, private readonly stand: Stand, private readonly houses: THREE.Material) {
    for (const [lv, e, n] of list) { const side = LEVELS[lv].side, x = e, z = -(n + side), key = this.key(lv, x, z); this.sheets.set(key, { lv, key, x, z, state: 'vuoto', hidden: 0, fine: false, dirty: false }); }
  }

  private key(lv: number, x: number, z: number) { return `${lv}:${x}:${z}`; }
  /** Riquadro del livello `lv` che contiene un punto. */
  private sheetAt(lv: number, x: number, z: number) {
    const { side } = LEVELS[lv], [ox, oz] = lv === 0 ? [0, 0] : this.corner(lv);
    return this.sheets.get(this.key(lv, Math.floor((x - ox) / side) * side + ox, Math.floor((z - oz) / side) * side + oz));
  }
  private readonly corners = new Map<number, [number, number]>();
  private corner(lv: number) { let c = this.corners.get(lv); if (!c) { const s = [...this.sheets.values()].find((q) => q.lv === lv)!; this.corners.set(lv, c = [s.x, s.z]); } return c; }

  /** Fin dove si tiene il chilometro dettagliato. */
  set range(m: number) { this.reach = m; }

  /** Nasconde o mostra il pezzo del livello `lv` sotto un riquadro di lato `side / 4` con angolo nord-ovest in (x, z). */
  cover(lv: number, x: number, z: number, on: boolean) {
    const s = this.sheetAt(lv, x + 1, z + 1); if (!s) return;
    const q = LEVELS[lv].side / PARTS, bit = 1 << (Math.round((z - s.z) / q) * PARTS + Math.round((x - s.x) / q));
    const next = on ? s.hidden | bit : s.hidden & ~bit;
    if (next !== s.hidden) { s.hidden = next; this.shape(s); }
  }

  /** Ricompone gli indici: solo le parti visibili, un disegno per riquadro. */
  private shape(s: Sheet) {
    if (!s.mesh) return;
    const all = pieces(s.lv, s.lv === 0 && !s.fine ? 2 : 1), keep = all.filter((_, i) => !(s.hidden & (1 << i))), out = new Uint16Array(keep.reduce((n, p) => n + p.length, 0));
    let at = 0; for (const p of keep) { out.set(p, at); at += p.length; }
    s.mesh.geometry.setIndex(new THREE.BufferAttribute(out, 1)); s.mesh.visible = out.length > 0;
    if (s.homes) {
      const parts = s.data!.pack.meta.case!.filter(([part]) => !(s.hidden & (1 << part))), idx = new Uint32Array(parts.reduce((n, p) => n + p[2], 0));
      let i = 0; for (const [, from, n] of parts) for (let k = 0; k < n; k++) idx[i++] = from + k;
      s.homes.geometry.setIndex(new THREE.BufferAttribute(idx, 1)); s.homes.visible = idx.length > 0;
    }
  }

  private gap(s: Sheet, x: number, z: number) { const h = LEVELS[s.lv].side / 2; return Math.max(Math.abs(s.x + h - x), Math.abs(s.z + h - z)) - h; }

  /** Carica cio' che serve attorno a chi gioca e lascia andare il resto. */
  update(x: number, z: number) {
    const range = [this.reach, 9000, Infinity];
    for (const s of this.sheets.values()) {
      const d = this.gap(s, x, z);
      if (s.state === 'vuoto' && d < range[s.lv]) this.load(s, () => this.gap(s, x, z));
      else if (s.state === 'pronto' && d > range[s.lv] * 1.2 + 250) this.unload(s);
      else if (s.state === 'guasto' && d > range[s.lv] * 1.2 + 250) s.state = 'vuoto';
      if (s.lv === 0 && s.state === 'pronto') { const fine = d < (s.fine ? CLOSE + 150 : CLOSE); if (fine !== s.fine) { s.fine = fine; this.shape(s); } }
    }
  }

  /** Vero finche' manca il paesaggio attorno a un punto. */
  missing(x: number, z: number, r = 600) { return [...this.sheets.values()].some((s) => (s.state === 'vuoto' || s.state === 'attesa') && this.gap(s, x, z) < (s.lv === 0 ? r : 0)); }

  private load(s: Sheet, near: () => number) {
    const { side, step, skirt } = LEVELS[s.lv];
    s.state = 'attesa';
    this.pool.ask('paesaggio', { url: dataUrl(`regione/p/${s.lv}_${s.x + 2705000}_${1114000 - s.z - side}.pak`), x: s.x, z: s.z, side, step, skirt })
      .then((d) => this.jobs.add(() => this.show(s, d), () => true, near), (e: unknown) => { console.error(e); s.state = 'guasto'; });
  }

  private show(s: Sheet, d: LandData) {
    const { side } = LEVELS[s.lv], map = fromBitmap(d.pack.images.suolo), g = new THREE.BufferGeometry();
    map.onUpdate = () => { (map.image as ImageBitmap).close(); map.onUpdate = null; };
    g.setAttribute('position', new THREE.BufferAttribute(d.grid.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(d.grid.nor), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(d.grid.uv, 2));
    if (d.grid.can) g.setAttribute('aCan', new THREE.BufferAttribute(d.grid.can, 1));
    g.computeBoundingSphere(); g.boundingSphere!.radius += 30;
    s.data = d; s.mesh = new THREE.Mesh(g, landMaterial(this.detail, map, this.stand)); s.mesh.receiveShadow = s.lv === 0; s.mesh.renderOrder = 0.6 + s.lv * 0.05;
    this.group.add(s.mesh);
    const at = d.pack.meta.m?.case;
    if (at) {
      const h = new THREE.BufferGeometry();
      h.setAttribute('position', new THREE.BufferAttribute(d.pack.data['case.p'], 3, true)); h.setAttribute('color', new THREE.BufferAttribute(d.pack.data['case.c'], 4, true)); h.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.sqrt(3));
      s.homes = new THREE.Mesh(h, this.houses); s.homes.position.set(at[0], at[1], at[2]); s.homes.scale.setScalar(at[3]); this.group.add(s.homes);
    }
    const t = d.pack.data.alberi, f = d.pack.data.alberi_forma;
    if (t) { const list: Tree[] = []; for (let i = 0; i < t.length / 2; i++) { const x = s.x + t[i * 2] / 50, z = s.z + t[i * 2 + 1] / 50; list.push({ x, z, y: this.height(s, x, z), h: f[i * 3] / 5, r: f[i * 3 + 1] / 20, kind: f[i * 3 + 2] }); } this.trees.plant(s.key, list, s.x, s.z, side); }
    s.state = 'pronto'; s.hidden = this.below(s); this.shape(s);
    if (s.lv < 2) this.cover(s.lv + 1, s.x, s.z, true);
  }

  /** Parti gia' coperte da riquadri piu' fini o dai tasselli dettagliati, quando il riquadro arriva dopo di loro. */
  private below(s: Sheet) {
    if (s.lv === 0) return this.tiles(s.x, s.z);
    const q = LEVELS[s.lv].side / PARTS; let bits = 0;
    for (let i = 0; i < PARTS * PARTS; i++) if (this.sheets.get(this.key(s.lv - 1, s.x + (i % PARTS) * q, s.z + Math.floor(i / PARTS) * q))?.state === 'pronto') bits |= 1 << i;
    return bits;
  }
  /** Quali tasselli da 250 m sono gia' disegnati in un chilometro: lo sa chi li gestisce. */
  tiles: (x: number, z: number) => number = () => 0;

  private unload(s: Sheet) {
    if (s.lv < 2) this.cover(s.lv + 1, s.x, s.z, false);
    this.trees.uproot(s.key);
    if (s.mesh) { s.mesh.material.map?.dispose(); s.mesh.material.dispose(); discard(s.mesh); }
    if (s.homes) discard(s.homes);
    s.data = s.mesh = s.homes = undefined; s.state = 'vuoto'; s.fine = false;
  }

  private height(s: Sheet, x: number, z: number) {
    const { side, step } = LEVELS[s.lv], n = side / step, w = n + 3, m = s.data!.pack.meta, q = m.q ?? 0.01, fx = (x - s.x) / step, fz = (z - s.z) / step, c = Math.min(n - 1, Math.floor(fx)), r = Math.min(n - 1, Math.floor(fz)), u = fx - c, v = fz - r;
    const at = (i: number, j: number) => s.data!.h[(r + j + 1) * w + c + i + 1] * q + m.b, e = at(1, 0), d = at(0, 1);
    if (u + v <= 1) { const o = at(0, 0); return o + u * (e - o) + v * (d - o); }
    const o = at(1, 1); return o + (1 - u) * (d - o) + (1 - v) * (e - o);
  }

  /** Quota del rilievo largo; null dove non e' (ancora) caricato. */
  at(x: number, z: number): number | null { for (let lv = 0; lv < 3; lv++) { const s = this.sheetAt(lv, x, z); if (s?.data) return this.height(s, x, z); } return null; }
  known(x: number, z: number) { return !!this.sheetAt(0, x, z); }
  /** Quote della parte da 250 m con angolo nord-ovest in (x, z), a passo di 5 m: per la fisica. */
  nodes(x: number, z: number): ((c: number, r: number) => number) | null {
    const s = this.sheetAt(0, x + 1, z + 1); if (!s?.data) return null;
    const w = LEVELS[0].side / LEVELS[0].step + 3, { b, q = 0.01 } = s.data.pack.meta, h = s.data.h, i = Math.round((x - s.x) / LEVELS[0].step) + 1, j = Math.round((z - s.z) / LEVELS[0].step) + 1;
    return (c, r) => h[(j + r) * w + i + c] * q + b;
  }

  /** Copie delle montagne lontane per il riflesso dell'ambiente. */
  mirrors() { return [...this.sheets.values()].filter((s) => s.lv === 2 && s.mesh).map((s) => { const m = new THREE.Mesh(s.mesh!.geometry.clone(), s.mesh!.material); m.geometry.setIndex(new THREE.BufferAttribute(Uint16Array.from(pieces(2, 1).flatMap((p) => [...p])), 1)); return m; }); }
}
