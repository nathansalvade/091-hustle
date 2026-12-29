import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Physics } from '../src/game/physics';
import { Car } from '../src/game/car';
import type { Actions } from '../src/game/input';

const idle: Actions = { x: 0, y: 0, gas: 0, brake: 0, handbrake: false, run: false, jump: false, use: false, view: false, map: false, zoom: 0, reset: false, time: 0, horn: false, pause: false, lookX: 0, lookY: 0 };

/** Piano inclinato attorno all'asse x: l'auto guarda verso -z, in salita. */
function scene(deg: number) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = Physics.STEP;
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(deg));
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  world.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.5, 300).setRotation(q).setTranslation(-up.x / 2, -up.y / 2, -up.z / 2));
  const car = new Car({ world } as Physics, 0, 0.1, 0, 0, up, 0);
  car.start();
  const run = (s: number, a: Partial<Actions>) => { for (let i = 0; i < s * 60; i++) { car.step({ ...idle, ...a }, Physics.STEP); world.step(); car.sync(); } };
  return { car, run };
}

describe('freni', () => {
  beforeAll(() => RAPIER.init());
  it.each([['freno a mano', { handbrake: true }], ['pedale', { brake: 1 }]])('%s: in piano ferma l’auto in uno spazio realistico', (_, a) => {
    const { car, run } = scene(0);
    run(5, { gas: 1 });
    const v = car.speed, z = car.position.z;
    expect(v).toBeGreaterThan(8);
    let t = 0;
    while (car.speed > 0.6 && t < 8) { run(1 / 60, a); t += 1 / 60; }
    const d = z - car.position.z;
    expect(d).toBeLessThan(v * v / (2 * 5));
    expect(d).toBeGreaterThan(v * v / (2 * 10));
  });
  it('resta ferma in salita al 15 %', () => {
    const { car, run } = scene(8.5);
    run(2, { handbrake: true });
    const z = car.position.z;
    run(5, {});
    expect(Math.abs(car.position.z - z)).toBeLessThan(0.1);
    run(3, { gas: 1 });
    expect(car.speed).toBeGreaterThan(4);
  });
});
