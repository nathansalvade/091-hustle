import * as THREE from 'three';
import type { Physics } from './physics';

/** Chi guarda che cosa: serve a far comparire e sparire le cose dove nessuno le vede. */
export class Sight {
  private readonly frustum = new THREE.Frustum(); private readonly m = new THREE.Matrix4(); private readonly ball = new THREE.Sphere(); private readonly eye = new THREE.Vector3(); private readonly d = new THREE.Vector3();
  constructor(private readonly ph: Physics) {}
  /** Dentro l'inquadratura, anche se coperto. */
  framed(x: number, y: number, z: number, r: number) { return this.frustum.intersectsSphere(this.ball.set(this.ball.center.set(x, y, z), r)); }
  aim(c: THREE.Camera) { c.updateMatrixWorld(); this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(c.projectionMatrix, this.m.copy(c.matrixWorld).invert())); this.eye.setFromMatrixPosition(c.matrixWorld); }
  /** Vero se una sfera di raggio `r` e' nell'inquadratura e nessun muro la nasconde. */
  sees(x: number, y: number, z: number, r: number, far = 260) {
    const d = this.d.set(x, y, z).sub(this.eye), l = d.length(); if (l > far) return false; if (l < r) return true;
    if (!this.framed(x, y, z, r)) return false;
    const hit = this.ph.ray(this.eye, d.divideScalar(l), l); return hit === null || hit > l - r - 0.5;
  }
}

/** Quanta vita c'e' in strada a una certa ora, da 0 a 1: piena di giorno, poca a notte fonda. */
export const bustle = (h: number) => { const s = (a: number, b: number) => { const t = Math.min(1, Math.max(0, (h - a) / (b - a))); return t * t * (3 - 2 * t); }; return 0.14 + 0.86 * (h < 13 ? s(5, 9) : 1 - 0.55 * s(19.5, 22.5) - 0.45 * s(22.5, 24)); };
