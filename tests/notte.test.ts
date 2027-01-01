import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { curve, Input, soft } from '../src/game/input';
import { Gearbox } from '../src/game/gearbox';
import { Pace } from '../src/game/pace';
import { Physics } from '../src/game/physics';
import { Player } from '../src/game/player';
import { Car } from '../src/game/car';
import { RIDE } from '../src/game/carmodel';
import { CARS, TYPES } from '../src/game/carspec';
import { bustle } from '../src/game/sight';
import { network } from '../src/game/traffic';
import { tolls } from '../src/game/audio';
import { fit, keep, MOST, zoomAt } from '../src/ui/atlas';
import { footprint, lampMap, skyMap, type Glow } from '../src/world/lamplight';
import { lanterns } from '../src/world/lanterns';
import { awake } from '../src/world/sky';
import type { MapData, Road } from '../src/world/data';

const road = (k: string, w: number, p: [number, number][], o = '') => ({ k, w, p, u: 0, n: '', o }) as Road;
const map = JSON.parse(readFileSync('public/data/map.json', 'utf8')) as MapData;

/** Comandi con un gamepad finto, senza browser. */
function pad(axes: number[], pressed: number[] = []) {
  const on: Record<string, ((e: unknown) => void)[]> = {}, p = { connected: true, mapping: 'standard', axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), value: +pressed.includes(i) })) };
  vi.stubGlobal('addEventListener', (n: string, f: (e: unknown) => void) => { (on[n] ??= []).push(f); });
  vi.stubGlobal('navigator', { getGamepads: () => [p] }); vi.stubGlobal('document', { pointerLockElement: null });
  const i = new Input({} as HTMLElement); i.enabled = true; return { i, p, fire: (n: string, e: unknown) => on[n].forEach((f) => f(e)) };
}

describe('comandi', () => {
  it('la levetta parte da zero, senza gradino, e arriva in fondo', () => { expect(soft(0.13)).toBe(0); expect(soft(0.15)).toBeLessThan(0.02); expect(soft(-0.98)).toBe(-1); expect(curve(1)).toBe(1); expect(curve(0.2)).toBeLessThan(0.2); });
  it('la visuale col gamepad gira uguale a 30, 60 e 144 fotogrammi', () => {
    const turn = (fps: number) => { const { i } = pad([0, 0, 0.7, 0]); let a = 0; for (let k = 0; k < fps; k++) a += i.read(1 / fps).lookX; return a; };
    expect(turn(30)).toBeCloseTo(turn(60), 6); expect(turn(144)).toBeCloseTo(turn(60), 6);
  });
  it('inverte solo la verticale', () => { const { i } = pad([0, 0, 0.7, 0.7]), a = i.read(); i.inverted = true; const b = i.read(); expect(b.lookY).toBeCloseTo(-a.lookY); expect(b.lookX).toBeCloseTo(a.lookX); });
  it('toccare la tastiera riporta i suggerimenti della tastiera', () => { const { i, p, fire } = pad([0, 0, 0, 0], [0]); i.read(); expect(i.padActive).toBe(true); p.buttons[0] = { pressed: false, value: 0 }; fire('keydown', { code: 'KeyE', repeat: false, preventDefault() {} }); expect(i.padActive).toBe(false); i.read(); expect(i.padActive).toBe(false); });
});

describe('cambio', () => {
  it.each(TYPES.map((t) => [t] as const))('%s: sale e scende di marcia senza oscillare', (t) => {
    const s = CARS[t], b = new Gearbox(s.vmax, s.gears); let shifts = 0, g = 0;
    for (let k = 0; k < 1200; k++) { b.step(s.vmax * 0.97 * k / 1200, 1, 0, 1 / 60); expect(b.revs).toBeGreaterThan(0.1); expect(b.revs).toBeLessThanOrEqual(1); if (b.gear !== g) { shifts++; g = b.gear; } }
    expect(b.gear).toBe(s.gears - 1); expect(shifts).toBe(s.gears - 1);
    for (const v of [6, 11, 15, 20]) { shifts = 0; g = -1; for (let k = 0; k < 600; k++) { b.step(v + Math.sin(k / 9) * 0.25, 0.5, 0, 1 / 60); if (k > 200 && b.gear !== g) { if (g >= 0) shifts++; g = b.gear; } } expect(shifts).toBeLessThanOrEqual(1); }
    for (let k = 0; k < 240; k++) b.step(0, 0, 0, 1 / 60); expect(b.gear).toBe(0); expect(b.revs).toBeLessThan(0.16);
  });
});

describe('veicoli', () => {
  beforeAll(() => RAPIER.init());
  const runs = new Map<string, { stop: number; quota: number }>();
  it.each(TYPES.map((t) => [t] as const))('%s: a riposo sta alla sua altezza e frena come promette', (t) => {
    const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 }); world.timestep = Physics.STEP; world.createCollider(RAPIER.ColliderDesc.cuboid(20, 0.5, 400).setTranslation(0, -0.5, 0));
    const c = new Car({ world } as Physics, 0, 0.05, 0, 0, new THREE.Vector3(0, 1, 0), 0, t), idle = { x: 0, y: 0, gas: 0, brake: 0, handbrake: false, run: false, jump: false, use: false, view: false, map: false, zoom: 0, reset: false, time: 0, horn: false, pause: false, lookX: 0, lookY: 0 };
    c.start(); const run = (n: number, a: object) => { for (let i = 0; i < n; i++) { c.step({ ...idle, ...a }, Physics.STEP); world.step(); c.sync(); } };
    run(120, {}); const quota = c.position.y; expect(Math.abs(quota - RIDE)).toBeLessThan(0.03);
    for (let i = 0; i < 900 && c.speed < 13.9; i++) run(1, { gas: 1 }); expect(c.speed).toBeGreaterThan(13);
    const v = c.speed, z = c.position.z; for (let i = 0; i < 400 && c.speed > 0.6; i++) run(1, { brake: 1 }); const d = z - c.position.z;
    expect(v * v / 2 / d).toBeGreaterThan(CARS[t].stop * 0.8); expect(v * v / 2 / d).toBeLessThan(CARS[t].stop * 1.12); runs.set(t, { stop: d, quota });
  });
  it('la supercar frena prima della berlina, il furgone dopo', () => { expect(runs.get('supercar')!.stop).toBeLessThan(runs.get('berlina')!.stop - 1); expect(runs.get('furgone')!.stop).toBeGreaterThan(runs.get('berlina')!.stop + 1); });
});

/** Suolo in maglia, come le strade del gioco. */
const floor = (ph: Physics) => ph.mesh({ positions: new Float32Array([-20, 0, -20, -20, 0, 20, 20, 0, 20, 20, 0, -20]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]) });
describe('salto', () => {
  it('stacca i piedi, ricade nello stesso punto e segnala un solo atterraggio', async () => {
    const ph = await Physics.create(); floor(ph); ph.world.step(); const p = new Player(ph), idle = { x: 0, y: 0, gas: 0, brake: 0, handbrake: false, run: false, jump: false, use: false, view: false, map: false, zoom: 0, reset: false, time: 0, horn: false, pause: false, lookX: 0, lookY: 0 };
    p.place(0, 0.02, 0, 0); for (let i = 0; i < 30; i++) { p.step(idle, Physics.STEP); ph.world.step(); }
    let top = 0, lands = 0; for (let i = 0; i < 120; i++) { p.step({ ...idle, jump: i === 0 }, Physics.STEP); ph.world.step(); top = Math.max(top, p.pos.y); lands += +(p.landed > 0); }
    expect(top).toBeGreaterThan(0.8); expect(top).toBeLessThan(1.3); expect(lands).toBe(1); expect(Math.abs(p.pos.y)).toBeLessThan(0.05);
  });
  it('sotto un soffitto basso ricade subito', async () => {
    const ph = await Physics.create(); floor(ph); ph.box(0, 2.4, 0, 20, 0.5, 20); ph.world.step(); const p = new Player(ph), idle = { x: 0, y: 0, gas: 0, brake: 0, handbrake: false, run: false, jump: false, use: false, view: false, map: false, zoom: 0, reset: false, time: 0, horn: false, pause: false, lookX: 0, lookY: 0 };
    p.place(0, 0.02, 0, 0); for (let i = 0; i < 30; i++) { p.step(idle, Physics.STEP); ph.world.step(); }
    let air = 0; for (let i = 0; i < 120; i++) { p.step({ ...idle, jump: i === 0 }, Physics.STEP); ph.world.step(); air += +!p.grounded; } expect(air).toBeLessThan(35); expect(p.grounded).toBe(true);
  });
});

describe('risoluzione con schermo a 30 Hz', () => {
  it('non scambia un limite regolare per fatica', () => { const p = new Pace(); for (let i = 0; i < 30 * 40; i++) p.frame(1 / 30); expect(p.scale).toBe(1); });
  it('continua ad aiutare chi va a 30 a scatti', () => { const p = new Pace(); for (let i = 0; i < 30 * 40; i++) p.frame(i % 2 ? 0.026 : 0.041); expect(p.scale).toBeLessThan(1); });
});

describe('mappa grande', () => {
  const b = { x0: -750, z0: -500, w: 1500, h: 1000 };
  it('intera sta nella finestra e resta centrata', () => { const f = keep({ x: 400, z: -300, zoom: 1 }, b, 1500, 1000); expect(f).toEqual({ x: 0, z: 0, zoom: 1 }); expect(fit(b, 1500, 800)).toBeCloseTo(0.8); });
  it('ingrandendo il punto sotto il puntatore resta fermo', () => { const f = zoomAt({ x: 0, z: 0, zoom: 2 }, 1.5, 200, -100, b, 1500, 1000); expect(f.x + 200 / 3).toBeCloseTo(100); expect(f.z - 100 / 3).toBeCloseTo(-50); });
  it('non esce mai dalla zona e rispetta i limiti di ingrandimento', () => { const f = keep({ x: 9999, z: -9999, zoom: 9999 }, b, 1600, 900); expect(f.zoom).toBe(MOST); const k = fit(b, 1600, 900) * MOST; expect(f.x + 800 / k).toBeCloseTo(750); expect(f.z - 450 / k).toBeCloseTo(-500); });
});

describe('traffico', () => {
  const open = (x: number, z: number) => Math.abs(x) > 740 || Math.abs(z) > 490;
  it('da ogni corsia si prosegue per sempre, nella zona e senza inversioni', () => {
    const n = network(map.roads, open), ok = n.prune(new Set()); expect(ok.length).toBeGreaterThan(400);
    for (const i of ok) { const l = n.lanes[i]; expect(open(l.ax, l.az)).toBe(false); expect(l.next.length).toBeGreaterThan(0); for (const k of l.next) { expect(ok).toContain(k); expect(k).not.toBe(l.back); expect(n.lanes[k].a).toBe(l.b); } }
  });
  it('rispetta i sensi unici e tiene la destra', () => {
    const { lanes } = network([road('residential', 6, [[0, 0], [100, 0]]), road('residential', 4, [[0, 50], [100, 50]], 'yes'), road('residential', 4, [[0, 90], [100, 90]], '-1')], () => false);
    expect(lanes).toHaveLength(4); const east = lanes.find((l) => l.az === 0 && l.ex > 0)!; expect(east.ex * east.off).toBeGreaterThan(1); // verso est la destra e' a sud: z cresce
    expect(lanes.filter((l) => l.az === 50).map((l) => l.ex)).toEqual([1]); expect(lanes.filter((l) => l.az === 90).map((l) => l.ex)).toEqual([-1]);
  });
  it('non entra in gallerie, vialetti e vicoli troppo stretti', () => { expect(network([{ ...road('primary', 6, [[0, 0], [50, 0]]), u: 1 }, road('footway', 6, [[0, 0], [50, 0]]), road('residential', 2.5, [[0, 0], [50, 0]])], () => false).lanes).toHaveLength(0); });
});

describe('ore della citta’', () => {
  it('a mezzogiorno c’e’ piu’ vita che a notte fonda, senza salti', () => { expect(bustle(12)).toBeCloseTo(1); expect(bustle(3)).toBeLessThan(0.2); for (let h = 0; h < 24; h += 0.1) { expect(Math.abs(bustle((h + 0.1) % 24) - bustle(h))).toBeLessThan(0.08); expect(bustle(h)).toBeGreaterThan(0.1); } });
  it('le finestre si spengono tardi e non scattano', () => { expect(awake(21)).toBeGreaterThan(0.35); expect(awake(3)).toBeLessThan(0.06); for (let h = 18; h < 30; h += 0.1) expect(Math.abs(awake((h + 0.1) % 24) - awake(h % 24))).toBeLessThan(0.04); });
  it('le campane battono da uno a dodici', () => { expect([0, 1, 11, 12, 13, 23].map(tolls)).toEqual([12, 1, 11, 12, 1, 11]); });
});

describe('luce dei lampioni', () => {
  const plan = { x0: 0, z0: 0, w: 60, h: 40 }, wall: [number, number][] = [[30, 0], [34, 0], [34, 40], [30, 40]], glow: Glow = { x: 20, y: 5, z: 20, ground: 0, power: 100, reach: 26 }, at = (m: Uint8Array, x: number, z: number) => m[(z * 60 + x) * 4];
  it('cala con la distanza e un edificio fa ombra', () => { const solid = footprint(plan, [wall]), m = lampMap(plan, [glow], solid); expect(solid.reduce((a, b) => a + b, 0)).toBe(160); expect(at(m, 20, 20)).toBeGreaterThan(at(m, 12, 20)); expect(at(m, 12, 20)).toBeGreaterThan(at(m, 4, 20)); expect(at(m, 40, 20)).toBe(0); expect(at(lampMap(plan, [glow], footprint(plan, [])), 40, 20)).toBeGreaterThan(0); });
  it('la direzione punta verso la luce', () => { const m = lampMap(plan, [glow], footprint(plan, [])), k = (20 * 60 + 10) * 4; expect(m[k + 1]).toBeGreaterThan(160); expect(Math.abs(m[k + 2] - 128)).toBeLessThan(12); });
});

describe('lanterne', () => {
  const o = { shops: [], openings: [], floor: () => 0, busy: () => false };
  it('non ne aggiunge dove un lampione c’e’ gia’, e i pali stanno fuori dalla carreggiata', () => {
    const roads = [road('residential', 6, [[0, 0], [100, 0]])], some = lanterns({ ...o, roads, lamps: [], prints: [] }); expect(some.pole.length).toBeGreaterThan(1); for (const [, , z] of some.pole) expect(Math.abs(z)).toBeGreaterThan(3);
    expect(lanterns({ ...o, roads, lamps: [[10, 4], [30, 4], [50, 4], [70, 4], [90, 4]], prints: [] }).pole).toHaveLength(0);
  });
});

describe('cielo visibile dal suolo', () => {
  const plan = { x0: 0, z0: 0, w: 80, h: 80 }, solid = new Uint8Array(80 * 80);
  // Due case con in mezzo un vicolo di 3 m; il resto e' piazza.
  for (let j = 10; j < 50; j++) for (let i = 10; i < 43; i++) if (i < 25 || i >= 28) solid[j * 80 + i] = 1;
  const out = skyMap(plan, solid, [{ x: 65, z: 20, r: 5 }], () => 200), at = (x: number, z: number) => out[(z * 80 + x) * 2] / 255;
  it('e pieno in piazza, poco nel vicolo, parziale sotto gli alberi', () => {
    expect(at(65, 65)).toBeGreaterThan(0.98);
    expect(at(26, 30)).toBeLessThan(0.62); expect(at(26, 30)).toBeGreaterThanOrEqual(0.41);
    expect(at(65, 20)).toBeLessThan(0.9); expect(at(65, 20)).toBeGreaterThan(at(26, 30));
  });
  it('tiene la quota del suolo', () => { const v = out[1]; for (let k = 1; k < out.length; k += 2) expect(out[k]).toBe(v); });
});
