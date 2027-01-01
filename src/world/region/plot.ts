import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Physics, RAPIER } from '../../game/physics';
import type { Buildings } from '../buildings';
import { dataUrl, fromBitmap } from '../data';
import type { Detail } from '../detail';
import { groundMaterial } from '../ground';
import { HeightTile, type HeightMap } from '../heights';
import type { Glow } from '../lamplight';
import { bulbs, furniture, halos, solid, TALL, type Props } from '../props';
import { type Board, roadSigns } from '../roadsigns';
import type { Streets } from '../streets';
import type { Tree, Trees } from '../trees';
import { blocks, SIZE, type Flow } from './grids';
import { boulder, boulderMaterial, deckMaterial, riverMaterial, tubeMaterial, type Stand } from './materials';
import { discard, packed, solidFrom } from './meshes';
import type { Jobs, Pool } from './pool';
import type { NearData, TileData } from './worker';

/** Cio' che i tasselli dettagliati hanno in comune. */
export interface Kit {
  ph: Physics; detail: Detail; heights: HeightMap; streets: Streets; buildings: Buildings; trees: Trees; props: Props; pool: Pool; jobs: Jobs; stand: Stand; time: { value: number }; still: number; boards: readonly (readonly [number, number, number, string, number])[];
  river: THREE.Material; deck: THREE.Material; tube: THREE.Material; metal: THREE.Material; rock: THREE.Material; rocks: THREE.BufferGeometry[];
}
export function kit(k: Omit<Kit, 'river' | 'deck' | 'tube' | 'metal' | 'rock' | 'rocks'>): Kit {
  return { ...k, river: riverMaterial(k.detail, k.time), deck: deckMaterial(k.detail), tube: tubeMaterial(k.detail), metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.35 }), rock: boulderMaterial(k.detail), rocks: [1, 4.2, 7.7].map((s) => mergeVertices(boulder(s))) };
}

const FAR = new THREE.BufferAttribute(Uint16Array.from((blocks(SIZE / 5, 1, 1) as Uint16Array[])[0]), 1);
const NEAR = new THREE.BufferAttribute(Uint32Array.from((blocks(SIZE, 1, 1) as Uint32Array[])[0]), 1);
const SHEET = 25; // lato dei pezzi di rilievo dei tasselli forati

const geometry = (g: { pos: Float32Array; nor: Int8Array; uv: Float32Array; can: Uint8Array | null }, idx: THREE.BufferAttribute) => {
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); o.setAttribute('normal', new THREE.BufferAttribute(g.nor, 4, true)); o.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
  if (g.can) o.setAttribute('aCan', new THREE.BufferAttribute(g.can, 1));
  o.setIndex(idx); o.computeBoundingSphere(); o.boundingSphere!.radius += 30;
  return o;
};

/**
 * Un tassello dettagliato da 250 m: si carica quando ci si avvicina, diventa solido poco prima di arrivarci e poi se ne va.
 * Ogni passo e' un lavoro breve della coda, cosi' un tassello nuovo non ferma mai il gioco.
 */
export class Plot {
  readonly key: string; readonly x: number; readonly z: number;
  /** `guasto`: il file non si legge; si riprova solo tornando sul posto, senza bloccare il gioco. */
  state: 'vuoto' | 'attesa' | 'pronto' | 'guasto' = 'vuoto';
  firm = false;
  readonly lamps: THREE.Vector3[] = [];
  readonly shops: Glow[] = [];
  /** Arredi e altri oggetti minuti: si nascondono da lontano. */
  private readonly small: THREE.Object3D[] = [];
  private readonly tall: THREE.Object3D[] = [];
  private readonly group = new THREE.Group();
  private readonly bodies: RAPIER.Collider[] = [];
  private data?: TileData; private tile?: HeightTile;
  private ground?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private far?: THREE.BufferGeometry; private near?: THREE.BufferGeometry | 'attesa';
  private halo?: THREE.InstancedMesh;
  private turn = 0;
  private dist = 0;

  constructor(readonly ix: number, readonly iz: number, private readonly k: Kit, private readonly root: THREE.Group, private readonly shown: (p: Plot, on: boolean) => void) { this.key = `${ix}_${iz}`; this.x = ix * SIZE; this.z = -(iz + 1) * SIZE; }

  /** Distanza dal bordo del tassello, 0 se ci si sta dentro. */
  gap(x: number, z: number) { return this.dist = Math.max(0, Math.max(Math.abs(this.x + SIZE / 2 - x), Math.abs(this.z + SIZE / 2 - z)) - SIZE / 2); }
  /** Vero da quando il suo terreno e' disegnato: gli edifici arrivano nei fotogrammi dopo. */
  get covers() { return !!this.ground; }
  get stalls() { return this.data?.pack.meta.arredo?.stalls ?? []; }
  get lots() { return this.data?.pack.meta.arredo?.cars ?? []; }

  private job(f: () => void) { const turn = this.turn; this.k.jobs.add(f, () => turn === this.turn, () => this.dist); }

  load() {
    const turn = ++this.turn; this.state = 'attesa';
    this.k.pool.ask('tassello', { url: dataUrl(`regione/t/${this.key}.pak`), ix: this.ix, iz: this.iz, still: this.k.still }).then((d) => {
      if (turn !== this.turn) { Object.values(d.pack.images).forEach((b) => b.close()); return; }
      this.data = d;
      this.job(() => this.land());
      this.job(() => this.walls());
      this.job(() => this.works());
      this.job(() => this.roads());
      this.job(() => this.wood());
      this.job(() => this.furnish());
      this.job(() => { this.state = 'pronto'; });
    }, (e: unknown) => { console.error(e); if (turn === this.turn) this.state = 'guasto'; });
  }

  private land() {
    const { k, data } = this, { pack: p, far } = data!;
    this.tile = new HeightTile(this.ix, this.iz, SIZE, data!.h, p.meta.b); k.heights.add(this.tile);
    const [base, photo, mask, mask2, wild] = ['suolo', 'foto', 'm', 'n', 'w'].map((n, i) => { const t = fromBitmap(p.images[n], i < 2); t.onUpdate = () => { (t.image as ImageBitmap).close(); t.onUpdate = null; }; return t; });
    this.far = geometry(far, FAR);
    this.ground = new THREE.Mesh(this.far, groundMaterial(k.detail, { base, photo, mask, mask2, wild, rect: new THREE.Vector4(0, 0, 1, 1) }, k.stand));
    this.ground.receiveShadow = true; this.ground.renderOrder = 0.5; this.group.add(this.ground); this.root.add(this.group);
    const f = data!.flow;
    if (f) {
      const g = new THREE.BufferGeometry(), up = new Int8Array(f.pos.length / 3 * 4); for (let i = 1; i < up.length; i += 4) up[i] = 127;
      g.setAttribute('position', new THREE.BufferAttribute(f.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(up, 4, true)); g.setAttribute('aFlow', new THREE.BufferAttribute(f.flow, 4)); g.setIndex(new THREE.BufferAttribute(f.idx, 1));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(f.pos.length / 3 * 2), 2));
      const m = new THREE.Mesh(g, k.river); m.renderOrder = 1; m.receiveShadow = true; this.group.add(m);
    }
    this.stream = f; this.shown(this, true);
  }

  private stream: Flow | null = null;
  /** Rumore dell'acqua corrente in un punto: piu' forte dove scende, nullo oltre 120 m. */
  rush(x: number, z: number) {
    const f = this.stream; if (!f) return 0; let sum = 0;
    for (let i = 0; i < f.pos.length / 3; i += 23) { const d2 = (f.pos[i * 3] - x) ** 2 + (f.pos[i * 3 + 2] - z) ** 2; if (d2 < 14400) sum += Math.min(1, 0.25 + f.flow[i * 4 + 3] * 9) / (1 + d2 / 500); }
    return Math.min(1, sum / 9);
  }

  private walls() {
    const { k, data } = this, p = data!.pack;
    for (const [name, m] of [['walls', k.buildings.walls], ['roofs', k.buildings.roofs], ['trims', k.buildings.walls]] as const) {
      const o = packed(p, name, m); if (!o) continue;
      o.castShadow = o.receiveShadow = true; this.group.add(o); if (name === 'trims') this.small.push(o);
    }
    const w = p.data.aperture; if (w) k.buildings.windows.add(w.buffer as ArrayBuffer, this.x + SIZE / 2, this.z + SIZE / 2, this.key, this.shops);
  }

  private works() {
    const { k, data } = this, p = data!.pack;
    for (const [name, m] of [['muri', k.buildings.walls], ['strade', k.deck], ['tubi', k.tube], ['metallo', k.metal]] as const) {
      const o = packed(p, name, m); if (!o) continue;
      o.castShadow = name !== 'strade'; o.receiveShadow = true; this.group.add(o); if (name === 'metallo') this.tall.push(o);
    }
    const s = p.data.massi; if (!s) return;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), n = s.length / 4;
    k.rocks.forEach((g, i) => {
      const own = [...Array(n).keys()].filter((j) => j % k.rocks.length === i); if (!own.length) return;
      const o = new THREE.InstancedMesh(g, k.rock, own.length);
      own.forEach((j, w) => { const [x, y, z, r] = s.subarray(j * 4, j * 4 + 4); o.setMatrixAt(w, m.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set((j % 7) * 0.09 - 0.27, j * 2.4, (j % 5) * 0.11 - 0.22)), new THREE.Vector3(r, r, r))); });
      o.castShadow = o.receiveShadow = true; o.userData.shared = true; o.computeBoundingSphere(); this.group.add(o); this.tall.push(o);
    });
  }

  private roads() {
    const { k, data } = this, d = data!.pack.data, q = d.segni, w = d.marciapiedi;
    const marks = q && { p: Float32Array.from(q, (v, i) => v / 100 + (i & 1 ? this.z : this.x)), k: d.segni_tipo };
    if (w || marks) k.streets.add(this.ix, this.iz, w ? (w.buffer as ArrayBuffer) : null, marks || undefined);
  }

  private wood() {
    const { k, data } = this, d = data!.pack.data, t = d.alberi, f = d.alberi_forma; if (!t) return;
    const list: Tree[] = [];
    for (let i = 0; i < t.length / 2; i++) { const x = this.x + t[i * 2] / 100, z = this.z + t[i * 2 + 1] / 100; list.push({ x, z, y: k.heights.at(x, z) ?? 0, h: f[i * 3] / 5, r: f[i * 3 + 1] / 20, kind: f[i * 3 + 2] }); }
    k.trees.plant(this.key, list, this.x, this.z, SIZE);
  }

  private readonly lift = (x: number, z: number) => this.k.streets.lift(x, z);

  private boards(): Board[] {
    const { k, x: x0, z: z0 } = this;
    return k.boards.filter(([x, z]) => x >= x0 && x < x0 + SIZE && z >= z0 && z < z0 + SIZE).map(([x, z, yaw, name, main]) => ({ x, z, yaw, name, main: !!main, y: k.heights.at(x, z) ?? 0 }));
  }

  private furnish() {
    const { k, data } = this, a = data!.pack.meta.arredo ?? {}, boards = this.boards();
    for (const [kind, list] of Object.entries(a.props ?? {})) {
      this.lamps.push(...bulbs(kind, list, this.lift));
      furniture(kind, list, this.lift, k.props.mat).forEach((m, i) => { m.userData.shared = true; m.computeBoundingSphere(); this.group.add(m); (i === 0 && TALL.has(kind) ? this.tall : this.small).push(m); });
    }
    if (a.signs || a.plates || boards.length) {
      // foglio dei disegni grande quanto serve: ogni segnale occupa circa 130 x 180 pixel, ogni nome 280 x 50
      const px = Object.keys(a.signs ?? {}).length * 28000 + (a.plates?.length ?? 0) * 2 * 15000 + boards.length * 60000, g = roadSigns({ signs: a.signs ?? {}, plates: a.plates ?? [], boards }, this.lift, k.props.mat, () => undefined, px > 700000 ? 2048 : px > 130000 ? 1024 : 512);
      this.group.add(g); this.small.push(g);
    }
    if (this.lamps.length) { this.halo = halos(this.lamps, k.props.dusk); this.halo.userData.shared = true; this.group.add(this.halo); }
  }

  /** Rende solido il tassello: prima il terreno, poi il resto. */
  harden() {
    if (this.firm || this.state !== 'pronto') return;
    this.firm = true;
    const { k, bodies } = this, p = this.data!.pack, solidify = (f: () => void) => this.job(() => { bodies.push(...k.ph.batch(f)); });
    solidify(() => this.floor());
    solidify(() => k.streets.solidify(this.key));
    for (const n of ['walls', 'roofs', 'muri', 'strade', 'tubi', 'urti']) if (p.data[`${n}.i`]?.length) solidify(() => k.ph.mesh(solidFrom(p, n)!));
    solidify(() => {
      const a = p.meta.arredo;
      for (const [kind, list] of Object.entries(a?.props ?? {})) solid(k.ph, kind, list, this.lift);
      for (const s of Object.values(a?.signs ?? {})) for (const [x, y, z] of s) k.ph.cylinder(x, y - 0.2, z, 0.045, 2.8);
      for (const b of this.boards()) k.ph.cylinder(b.x, b.y - 0.2, b.z, 0.06, 2.3);
      const s = p.data.massi; if (s) for (let i = 0; i < s.length; i += 4) if (s[i + 3] > 0.45) k.ph.ball(s[i], s[i + 1] - s[i + 3] * 0.1, s[i + 2], s[i + 3] * 0.8);
    });
  }

  /** Il rilievo a un metro; dove una galleria lo fora, piccoli pezzi, e quelli bucati fatti di triangoli. */
  private floor() {
    const { k, tile: t } = this, holes = this.data!.pack.data.fori as Uint16Array | undefined;
    if (!holes) { k.ph.heightfield(t!); return; }
    const cut = new Set(holes), n = SIZE / SHEET;
    for (let b = 0; b < n * n; b++) {
      const c0 = (b % n) * SHEET, r0 = Math.floor(b / n) * SHEET, idx: number[] = []; let open = false;
      for (let r = 0; r < SHEET; r++) for (let c = 0; c < SHEET; c++) { if (cut.has((r0 + r) * SIZE + c0 + c)) { open = true; continue; } const o = r * (SHEET + 1) + c; idx.push(o, o + SHEET + 1, o + 1, o + 1, o + SHEET + 1, o + SHEET + 2); }
      if (!open) { k.ph.grid(SHEET, 1, this.x + c0, this.z + r0, (c, r) => t!.node(c0 + c, r0 + r)); continue; }
      if (!idx.length) continue;
      const pos = new Float32Array((SHEET + 1) ** 2 * 3); for (let i = 0; i < pos.length / 3; i++) { const c = i % (SHEET + 1), r = Math.floor(i / (SHEET + 1)); pos.set([this.x + c0 + c, t!.node(c0 + c, r0 + r), this.z + r0 + r], i * 3); }
      k.ph.mesh({ positions: pos, indices: Uint32Array.from(idx) });
    }
  }

  soften() { if (!this.firm) return; this.firm = false; this.k.ph.drop(this.bodies); }

  /** Maglia da un metro vicino, da cinque lontano; gli imbocchi delle gallerie si vedono solo con quella fine. */
  refine(near: number, small: number) {
    const holes = this.data?.pack.data.fori as Uint16Array | undefined, reach = holes ? Math.max(near, 260) : near, d = this.dist;
    if (this.ground && d < reach && !this.near) {
      this.near = 'attesa'; const turn = this.turn;
      this.k.pool.ask('vicino', { ix: this.ix, iz: this.iz, h: this.data!.h, base: this.data!.pack.meta.b, holes: holes ?? null }).then((n: NearData) => {
        if (turn !== this.turn) return;
        this.job(() => { this.near = geometry(n.grid, n.idx ? new THREE.BufferAttribute(n.idx, 1) : NEAR); this.ground!.geometry = this.near; });
      }, (e: unknown) => { console.error(e); this.near = undefined; });
    } else if (this.near && this.near !== 'attesa' && d > reach + 80) { this.ground!.geometry = this.far!; this.near.setIndex(null); this.near.dispose(); this.near = undefined; }
    for (const o of this.small) o.visible = d < small; for (const o of this.tall) o.visible = d < small * 2.2;
  }

  /** Aloni dei lampioni, solo di notte. */
  dusk(on: boolean) { if (this.halo) this.halo.visible = on; }

  unload() {
    const { k } = this;
    if (this.ground) this.shown(this, false);
    this.turn++; this.firm = false; k.ph.drop(this.bodies);
    if (this.tile) k.heights.remove(this.tile);
    k.streets.remove(this.key); k.trees.uproot(this.key); k.buildings.windows.remove(this.key);
    if (this.ground) {
      const u = this.ground.material.userData.u; for (const t of [this.ground.material.map, u.uMask.value, u.uMask2.value, u.uWild.value, u.uPhoto.value] as THREE.Texture[]) t.dispose();
      this.ground.material.dispose(); this.far!.setIndex(null); this.far!.dispose(); if (this.near && this.near !== 'attesa') { this.near.setIndex(null); this.near.dispose(); }
      this.ground.removeFromParent();
    }
    // le forme di arredi e massi sono in comune: si liberano solo le posizioni
    for (const o of [...this.group.children]) if (o.userData.shared) { o.removeFromParent(); (o as THREE.InstancedMesh).dispose(); } else discard(o);
    this.group.removeFromParent();
    this.stream = null; this.lamps.length = this.shops.length = this.small.length = this.tall.length = 0;
    this.halo = this.data = this.tile = this.ground = this.far = this.near = undefined; this.state = 'vuoto';
  }
}
