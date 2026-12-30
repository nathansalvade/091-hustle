import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Physics, RAPIER } from '../src/game/physics';
import { Car } from '../src/game/car';
import { ahead, reachOf, touch } from '../src/game/bumps';
import { Figure } from '../src/game/figure';
import { PARTS, WEIGHT } from '../src/game/ragdoll';
import { SPAI_POST, SpaiNpc } from '../src/game/spai';

const DT = Physics.STEP;
/** Piazzale piatto con la persona della SPAI e un'auto lanciata verso di lei a `v` m/s. */
async function scene(v: number, side = 0) {
  const ph = await Physics.create(); ph.box(SPAI_POST.x, -0.5, SPAI_POST.z, 80, 0.5, 80);
  const npc = new SpaiNpc(ph, () => 0), car = new Car(ph, SPAI_POST.x + side, 0, SPAI_POST.z + 3.3, 0, new THREE.Vector3(0, 1, 0), 0); npc.dress(new Figure(null)); npc.reset();
  car.start(); for (let i = 0; i < 40; i++) { car.step(null, DT); ph.world.step(); car.sync(); }
  car.start(); car.body.setLinvel({ x: 0, y: 0, z: -v }, true);
  const eye = new THREE.Vector3(SPAI_POST.x, 2, SPAI_POST.z + 5); let gap = 0, top = 0, fast = 0;
  const run = (s: number) => { for (let i = 0; i < s * 60; i++) {
    car.step(null, DT); const w = car.body.linvel(); npc.sense([{ mover: car, vx: w.x, vz: w.z }], DT); ph.world.step(); npc.step(DT, () => true); car.feel(DT); car.sync(); npc.render(1, eye);
    if (npc.ragdoll) { gap = Math.max(gap, npc.ragdoll.gap()); top = Math.max(top, npc.ragdoll.limbs.head.p1.y); fast = Math.max(fast, npc.ragdoll.speed); }
  } };
  return { ph, npc, car, run, far: () => Math.hypot(npc.pos.x - SPAI_POST.x, npc.pos.z - SPAI_POST.z), seen: () => ({ gap, top, fast }) };
}

describe('contatti fra veicoli', () => {
  const p = (x: number, z: number, yaw = 0) => ({ x, z, yaw, hx: 0.9, hz: 2.2 });
  it('riconosce chi si tocca anche di traverso', () => { expect(touch(p(0, 0), p(1.7, 0))).toBe(true); expect(touch(p(0, 0), p(2, 0))).toBe(false); expect(touch(p(0, 0), p(2.9, 0, Math.PI / 2))).toBe(true); expect(touch(p(0, 0), p(3.2, 3.9, Math.PI / 4))).toBe(false); });
  it('misura quanto manca a un ingombro', () => { expect(reachOf(p(0, 0), 0.5, 1)).toBe(0); expect(reachOf(p(0, 0), 1.9, 0)).toBeCloseTo(1); expect(reachOf(p(0, 0, Math.PI / 2), 0, 1.9)).toBeCloseTo(1); });
  it('prevede la posizione', () => { expect(ahead({ position: { x: 1, z: 2 }, yaw: 0, spec: { half: { x: 1, z: 2 } } }, 10, 0, 0.1).x).toBeCloseTo(2); });
});

describe('persona della SPAI', () => {
  beforeAll(() => RAPIER.init());
  it('pesa come un adulto e in piedi non ha corpi articolati', async () => { expect(WEIGHT).toBeGreaterThan(65); expect(WEIGHT).toBeLessThan(90); const { npc, ph } = await scene(0); expect(npc.ragdoll).toBeNull(); expect(ph.world.impulseJoints.len()).toBe(0); });
  it.each([4, 8, 14, 22])('a %i m/s cade, resta intera, si ferma a terra e si rialza', async (v) => {
    const { npc, run, seen, ph } = await scene(v); run(1.6); expect(npc.phase).toBe('cade'); expect(npc.ragdoll!.limbs.head.p1.y).toBeLessThan(1.2);
    let t = 0; while (npc.phase === 'cade' && t < 20) { for (const p of PARTS) expect(npc.ragdoll!.limbs[p].p1.y).toBeGreaterThan(-0.05); run(0.25); t += 0.25; }
    const s = seen(); expect(t).toBeLessThan(16); expect(s.gap).toBeLessThan(0.2); expect(s.top).toBeLessThan(4.5); expect(npc.phase).toBe('si alza');
    expect(ph.world.impulseJoints.len()).toBe(0); run(5); expect(npc.down).toBe(false); expect(npc.ragdoll).toBeNull();
  }, 30000);
  it('piu’ forte e’ il colpo, piu’ lontano arriva', async () => { const d: number[] = []; for (const v of [3, 8, 15]) { const s = await scene(v); s.run(3); d.push(s.far()); } expect(d[1]).toBeGreaterThan(d[0]); expect(d[2]).toBeGreaterThan(d[1] * 1.3); console.log(d); }, 30000);
  it('un’auto a passo d’uomo la sposta senza farla cadere, poi torna al suo posto', async () => { const { npc, run, far, car } = await scene(0); car.body.setTranslation({ x: SPAI_POST.x, y: car.body.translation().y, z: SPAI_POST.z + 3 }, true); car.sync(); for (let i = 0; i < 90; i++) { car.start(); car.body.setLinvel({ x: 0, y: 0, z: -1 }, true); run(1 / 60); } expect(npc.ragdoll).toBeNull(); expect(far()).toBeGreaterThan(0.3); });
});
