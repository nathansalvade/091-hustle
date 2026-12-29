import * as THREE from 'three';
import { fabric, type Look } from './folk';

/** Articolazioni in posa di riposo, in metri dai piedi; il personaggio guarda verso -z. Ogni aspetto porta le proprie: queste valgono senza modello. */
const J = { hips: [0, 0.96, 0], spine: [0, 1.09, 0.005], chest: [0, 1.25, 0.01], neck: [0, 1.485, 0.018], head: [0, 1.565, 0.008],
  arm: [0.188, 1.425, 0.014], fore: [0.222, 1.142, 0.02], hand: [0.236, 0.892, 0.008], thigh: [0.092, 0.925, 0], shin: [0.1, 0.505, 0.004], foot: [0.104, 0.085, 0.014] } as const;
export type BoneName = 'hips' | 'spine' | 'chest' | 'neck' | 'head' | `${'arm' | 'fore' | 'hand' | 'thigh' | 'shin' | 'foot'}${0 | 1}`;
/** L'ordine e' quello degli indici scritti nei modelli: vedi BONES in tools/modelli/umano.py. */
export const BONES: readonly BoneName[] = ['hips', 'spine', 'chest', 'neck', 'head', 'arm0', 'fore0', 'hand0', 'thigh0', 'shin0', 'foot0', 'arm1', 'fore1', 'hand1', 'thigh1', 'shin1', 'foot1'];
const PARENT: Partial<Record<BoneName, BoneName>> = { spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck', arm0: 'chest', fore0: 'arm0', hand0: 'fore0', thigh0: 'hips', shin0: 'thigh0', foot0: 'shin0', arm1: 'chest', fore1: 'arm1', hand1: 'fore1', thigh1: 'hips', shin1: 'thigh1', foot1: 'shin1' };
const plain = (n: BoneName) => { const side = n.endsWith('0') ? -1 : 1, p = J[n.replace(/[01]$/, '') as keyof typeof J]; return new THREE.Vector3(p[0] * side, p[1], p[2]); };

const v = new THREE.Vector3(), inv = new THREE.Matrix4();

/** Persona articolata: scheletro uguale per tutti, corpo e abiti presi da un aspetto. */
export class Figure {
  readonly g = new THREE.Group();
  /** Corpo senza il gruppo esterno: rotazioni e quota della posa. */
  readonly bones = Object.fromEntries(BONES.map((n) => { const b = new THREE.Bone(); b.name = n; b.rotation.order = 'YXZ'; return [n, b]; })) as Record<BoneName, THREE.Bone>;
  /** Lunghezza delle gambe rispetto al protagonista: regola il passo. */
  readonly leg: number;
  readonly material: THREE.MeshStandardMaterial | null = null;
  /** Giunture nella posa di riposo. */
  readonly rest: Record<BoneName, THREE.Vector3>;
  private readonly sole: readonly [number, number, number];
  private readonly levels: THREE.SkinnedMesh[] = [];

  /** Senza aspetto resta solo lo scheletro: basta alla fisica e ai test. */
  constructor(look: Look | null = null, tints?: readonly THREE.Color[]) {
    const { bones: b, g } = this;
    this.rest = Object.fromEntries(BONES.map((n) => [n, look ? new THREE.Vector3(...look.joints[n]) : plain(n)])) as Record<BoneName, THREE.Vector3>;
    this.sole = look?.sole ?? [0, -0.165, 0.112]; this.leg = this.rest.thigh0.y / 0.925;
    for (const n of BONES) { const p = PARENT[n]; b[n].position.copy(this.rest[n]).sub(p ? this.rest[p] : v.set(0, 0, 0)); if (p) b[p].add(b[n]); else g.add(b[n]); }
    if (!look) return;
    g.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(BONES.map((n) => b[n])), m = this.material = fabric(look.map, look.normal, tints);
    for (const geo of look.lods) {
      const o = new THREE.SkinnedMesh(geo, m); o.castShadow = o.receiveShadow = true; o.frustumCulled = false; // la posa sposta il corpo: chi sta lontano si nasconde per intero
      g.add(o); o.bind(skeleton, new THREE.Matrix4()); this.levels.push(o);
    }
    this.detail(0);
  }

  /** Sceglie la maglia secondo la distanza della telecamera, in metri. */
  detail(d: number) { const k = Math.min(this.levels.length - 1, d < 16 ? 0 : 1); this.levels.forEach((o, i) => { o.visible = i === k; }); }

  reset() { for (const n of BONES) this.bones[n].rotation.set(0, 0, 0); this.bones.hips.position.copy(this.rest.hips); }
  /** Quota del punto piu' basso delle scarpe rispetto al gruppo. */
  lowest() {
    this.bones.hips.updateWorldMatrix(true, true); inv.copy(this.g.matrixWorld).invert(); let low = 9;
    for (const s of [0, 1] as const) { const f = this.rest[`foot${s}`]; for (let i = 1; i < 3; i++) low = Math.min(low, v.set(0, this.sole[0] - f.y, this.sole[i] - f.z).applyMatrix4(this.bones[`foot${s}`].matrixWorld).applyMatrix4(inv).y); }
    return low;
  }
  /** Libera cio' che appartiene solo a questa persona; maglie e texture restano, le usano anche altri. */
  dispose() { this.g.removeFromParent(); this.material?.dispose(); this.levels[0]?.skeleton.dispose(); }
}
export const lerpAngle = (a: number, b: number, t: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * t;
