import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Physics } from '../src/game/physics';
import { BEAM, beam, Car, grip } from '../src/game/car';
import { TYPES, type CarType } from '../src/game/carspec';
import { Skids, type Trace } from '../src/game/tyres';
import type { Actions } from '../src/game/input';

/** Misure scritte nel modello dal generatore. */
const drawn = (type: CarType) => { const b = readFileSync(new URL(`../public/data/vivi/${type}.glb`, import.meta.url)); return (JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { scenes: { extras: { volante: number[]; raggio: number; carreggiata: number; assi: number[] } }[] }).scenes[0].extras; };

const idle: Actions = { x: 0, y: 0, gas: 0, brake: 0, handbrake: false, run: false, jump: false, use: false, view: false, map: false, zoom: 0, reset: false, time: 0, horn: false, pause: false, lookX: 0, lookY: 0 };

function scene(type: CarType) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }), skids = new Skids();
  world.timestep = Physics.STEP;
  world.createCollider(RAPIER.ColliderDesc.cuboid(500, 0.5, 500).setTranslation(0, -0.5, 0));
  const car = new Car({ world } as Physics, 0, 0, 0, 0, new THREE.Vector3(0, 1, 0), 0, type), seen = { drift: 0, skid: 0, tilt: 1 };
  car.start();
  const run = (s: number, a: Partial<Actions>) => {
    seen.drift = seen.skid = 0;
    for (let i = 0; i < s * 60; i++) {
      car.step({ ...idle, ...a }, Physics.STEP); world.step(); car.sync(); car.traces.forEach((t) => skids.track(t));
      seen.drift = Math.max(seen.drift, Math.abs(car.drift)); seen.skid = Math.max(seen.skid, car.skid); seen.tilt = Math.min(seen.tilt, new THREE.Vector3(0, 1, 0).applyQuaternion(car.body.rotation() as THREE.Quaternion).y);
    }
    return { ...seen };
  };
  const upTo = (v: number) => { for (let i = 0; i < 1200 && car.speed < v; i++) run(1 / 60, { gas: 1 }); };
  return { car, run, upTo, skids };
}

it('la gomma tiene di piu’ prima di strisciare', () => { expect(grip(0)).toBe(0); expect(grip(0.14)).toBeCloseTo(1); expect(grip(0.6)).toBeLessThan(0.85); });

it('i fari non bruciano il muro davanti al muso', () => {
  const light = (d: number) => beam(d).power * d ** -1.3; // stesso calo con la distanza della luce in main.ts
  for (const d of [0.2, 0.5, 1, 3, 8]) expect(light(d)).toBeLessThanOrEqual(light(BEAM) * 1.001);
  expect(beam(BEAM)).toEqual({ power: 1, angle: 0.52 });
});

it('la traccia segue un cordolo e un sobbalzo breve non la spezza', () => {
  const kerb = (x: number) => (x > 2 ? 0.12 : 0), skids = new Skids((x) => kerb(x)), t: Trace = { on: true, p: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0), skid: 1, half: 0.12 };
  for (let i = 0; i < 40; i++) { const x = i * 0.12; t.on = i < 16 || i > 22; if (t.on) t.p.set(x, kerb(x), 0); skids.track(t); }
  const p = skids.mesh.geometry.getAttribute('position'), quads = [...Array(skids.count).keys()].map((q) => [0, 1, 2, 3].map((k) => [p.getX(q * 4 + k), p.getY(q * 4 + k)])).sort((a, b) => a[0][0] - b[0][0]);
  let end = 0;
  for (const q of quads) { const x = q.map((v) => v[0]); expect(Math.min(...x)).toBeLessThan(end + 0.01); end = Math.max(end, ...x); for (const [vx, vy] of q) { expect(vy).toBeGreaterThan(kerb(vx)); expect(vy).toBeLessThan(kerb(vx + 0.04) + 0.03); } }
  expect(end).toBeGreaterThan(4.3);
});

describe.each(TYPES.map((t) => [t] as const))('%s', (type) => {
  beforeAll(() => RAPIER.init());

  it('in curva normale non derapa e non lascia strisce', () => {
    const { car, run, upTo, skids } = scene(type);
    upTo(10); const n = skids.count, yaw = car.yaw, r = run(1.5, { x: 1, gas: 0.3 });
    expect(Math.abs(car.yaw - yaw)).toBeGreaterThan(0.3);
    expect(r.drift).toBeLessThan(0.2);
    expect(skids.count - n).toBe(0);
  });

  it('col freno a mano in curva derapa, lascia le strisce e poi si riprende', () => {
    const { run, upTo, skids, car } = scene(type);
    upTo(17); const n = skids.count, start = run(0.7, { x: 1, handbrake: true, gas: 1 }), hold = run(1.6, { x: 0.8, gas: 1 });
    expect(start.skid).toBeGreaterThan(0.5);
    expect(Math.max(start.drift, hold.drift)).toBeGreaterThan(0.35);
    expect(Math.max(start.drift, hold.drift)).toBeLessThan(1.25);
    expect(skids.count - n).toBeGreaterThan(40);
    expect(hold.tilt).toBeGreaterThan(0.95);
    expect(car.speed).toBeGreaterThan(5);
    run(2.5, {});
    expect(Math.abs(car.drift)).toBeLessThan(0.1);
  });

  it('dall’abitacolo il volante sta nell’inquadratura, sotto la linea della strada', () => {
    const { car } = scene(type), d = drawn(type), hub = new THREE.Vector3(...d.volante), [, y, z] = car.spec.eye, below = (h: number) => Math.atan2(y - h, z - hub.z); // angolo sotto l'orizzonte
    expect([d.raggio, d.carreggiata, ...d.assi]).toEqual([car.spec.radius, car.spec.track, car.spec.front, car.spec.rear]); // la fisica conosce le ruote disegnate
    expect(z - hub.z).toBeGreaterThan(0.4); // braccia quasi distese, non il viso sul volante
    expect(below(hub.y) - car.spec.gaze).toBeLessThan(THREE.MathUtils.degToRad(31)); // meta' del campo visivo verticale
    expect(below(hub.y + 0.175)).toBeGreaterThan(THREE.MathUtils.degToRad(8));
  });

  it('le ruote girano quanto la strada percorsa', () => {
    const { car, run, upTo } = scene(type), wheel = () => (car as unknown as { spin: number[] }).spin[0];
    upTo(8); const z = car.position.z, a = wheel(); run(2, { gas: 0.2 });
    expect((wheel() - a) * car.spec.radius).toBeCloseTo(z - car.position.z, 0);
    run(4, { handbrake: true }); const b = wheel(); run(1, { handbrake: true });
    expect(wheel()).toBeCloseTo(b, 2);
  });
});
