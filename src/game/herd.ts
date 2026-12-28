import * as THREE from 'three';
import type { Kit } from './carmodel';
import { SHADE } from './carmodel';
import { coachwork } from './vehicle';

/** Distanze, in metri, entro cui un veicolo fermo si disegna intero (interni e vetri veri) o nella versione media. */
const FULL = 13, MID = 45;

export interface Resting { x: number; z: number; color: number; m: THREE.Matrix4 }

/** Veicoli fermi dello stesso modello, disegnati a istanze in tre livelli di dettaglio. */
export class Herd {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];
  /** `w` e `l`: larghezza e lunghezza dell'ombra morbida a terra. */
  constructor(k: Kit, n: number, w: number, l: number) {
    const paint = coachwork({ instanced: true }), glass = coachwork({ instanced: true, glass: true }), flat = new THREE.PlaneGeometry(w, l).rotateX(-Math.PI / 2).translate(0, 0.03, 0);
    const near = Math.min(n, 24), make = (g: THREE.BufferGeometry, m: THREE.Material, count: number, cast: boolean) => {
      const o = new THREE.InstancedMesh(g, m, count); o.count = 0; o.frustumCulled = false; o.castShadow = cast; o.receiveShadow = m !== SHADE; if (m !== SHADE) o.setColorAt(0, new THREE.Color(1, 1, 1)); this.group.add(o); return o;
    };
    this.meshes = [make(k.fermo, paint, near, true), make(k.vetri, glass, near, false), make(k.medio, paint, n, true), make(k.lontano, paint, n, true), make(flat, SHADE, n, false)];
    this.meshes[1].renderOrder = 2;
  }
  update(list: readonly Resting[], x: number, z: number, far: number) {
    const [full, glass, mid, low, shade] = this.meshes, c = new THREE.Color(); let a = 0, b = 0, d = 0, e = 0;
    for (const o of list) {
      const r = Math.hypot(o.x - x, o.z - z); if (r > far) continue;
      c.set(o.color); const put = (m: THREE.InstancedMesh, i: number) => { m.setMatrixAt(i, o.m); if (m.instanceColor) m.setColorAt(i, c); };
      if (r < FULL && a < full.instanceMatrix.count) { put(full, a); put(glass, a++); } else if (r < MID) put(mid, b++); else put(low, d++);
      if (r < MID) put(shade, e++);
    }
    full.count = glass.count = a; mid.count = b; low.count = d; shade.count = e;
    for (const m of this.meshes) { m.visible = m.count > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }
}
