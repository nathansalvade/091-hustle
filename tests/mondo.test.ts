import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { HeightMap, HeightTile } from '../src/world/heights';
import { Physics } from '../src/game/physics';
import { Player } from '../src/game/player';
import { Car } from '../src/game/car';
import { sunDirection } from '../src/world/sky';
import { piuRecente } from '../electron/versione.cjs';
import { distanceTo, streetAt } from '../src/ui/minimap';
import type { MapData, PropsData, WorldMeta } from '../src/world/data';

const file = (p: string) => readFileSync(new URL(`../public/data/${p}`, import.meta.url));
const read = <T>(p: string) => JSON.parse(file(p).toString()) as T;
const meta = read<WorldMeta>('world.json'), map = read<MapData>('map.json'), props = read<PropsData>('props.json');
const heights = new HeightMap(meta.tileSize);
for (const [ix, iz] of meta.tiles) { const b = file(`ground/${ix}_${iz}.bin`); heights.add(new HeightTile(ix, iz, meta.tileSize, new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)))); }
const idle = { x: 0, y: 0, gas: 0, brake: 0, handbrake: false, run: false, jump: false, use: false, view: false, map: false, zoom: 0, reset: false, time: 0, horn: false, pause: false, lookX: 0, lookY: 0 };

describe('dati', () => {
  it('le aperture hanno record interi, misure plausibili e non si accavallano', () => {
    let total = 0, clash = 0;
    for (const [ix, iz] of meta.tiles) {
      const b = file(`buildings/${ix}_${iz}.win`), v = new DataView(b.buffer, b.byteOffset, b.length), seen = new Map<string, number[][]>();
      expect(b.length % 36).toBe(0); total += b.length / 36;
      for (let o = 0; o < b.length; o += 36) {
        const f = (k: number) => v.getFloat32(o + k * 4, true), type = v.getUint8(o + 28), r = [f(0), f(1), f(2), f(3), f(4), f(5), f(6)];
        expect(type).toBeLessThan(16); expect(Math.hypot(r[3], r[4])).toBeCloseTo(1, 2); expect(r[5]).toBeGreaterThan(0.2); expect(r[6]).toBeGreaterThan(0.2);
        if (type === 15 || type === 5 || type === 13) continue; // insegne e porte stanno accanto alle vetrine
        const cell = `${Math.floor(r[0] / 8)}_${Math.floor(r[2] / 8)}`, list = seen.get(cell) ?? []; seen.set(cell, list);
        if (list.some((q) => q[3] * r[3] + q[4] * r[4] > 0.95 && Math.hypot(q[0] - r[0], q[2] - r[2]) < 0.3 && Math.abs(q[1] - r[1]) < 0.5)) clash++;
        list.push(r);
      }
    }
    expect(total).toBeGreaterThan(40000); expect(clash).toBe(0);
  });
  it('segnali, targhe e stalli sono a terra', () => {
    const off = (x: number, y: number, z: number) => Math.abs(y - heights.at(x, z)!);
    for (const [x, y, z] of props.stalls) expect(off(x, y, z)).toBeLessThan(0.6);
    for (const [x, y, z] of props.plates) expect(off(x, y, z)).toBeLessThan(0.6);
    for (const list of Object.values(props.signs)) for (const [x, y, z] of list) expect(off(x, y, z)).toBeLessThan(0.6);
  });
  it('Piazza Grande e lago sono alla quota giusta', () => {
    expect(heights.at(-190, -25)! + meta.origin.h).toBeGreaterThan(195);
    expect(heights.at(-190, -25)! + meta.origin.h).toBeLessThan(200);
    expect(map.lakeY + meta.origin.h).toBeCloseTo(193.4, 1);
    expect(heights.at(600, 300)!).toBeLessThan(map.lakeY);
  });
  it('i tasselli combaciano sul bordo', () => {
    for (const z of [-400, -130, 40]) expect(Math.abs(heights.at(-0.001, z)! - heights.at(0.001, z)!)).toBeLessThan(0.05);
  });
  it('gli alberi stanno a terra e fuori dagli edifici', () => {
    const b = file('trees.bin'), f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    const prints = read<[number, number][][]>('footprints.json');
    const inside = (p: [number, number][], x: number, z: number) => { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) c = !c; return c; };
    let bad = 0;
    for (let i = 0; i < f.length; i += 6) {
      expect(Math.abs(f[i + 1] - heights.at(f[i], f[i + 2])!)).toBeLessThan(1.2);
      if (prints.some((p) => inside(p, f[i], f[i + 2]))) bad++;
    }
    expect(f.length / 6).toBeGreaterThan(5000);
    expect(bad / (f.length / 6)).toBeLessThan(0.005);
  });
  it('riconosce le vie', () => { expect(streetAt(map.roads, -190, -25)).toBe('Piazza Grande'); expect(distanceTo([[0, 0], [10, 0]], 5, 3)).toBe(3); });
  it('a mezzogiorno il sole e’ a sud, la sera a ovest', () => { expect(sunDirection(13.45).z).toBeGreaterThan(0); expect(sunDirection(13.45).y).toBeGreaterThan(0.9); expect(sunDirection(19).x).toBeLessThan(0); expect(sunDirection(1).y).toBeLessThan(0); });
});

describe('fisica', () => {
  let ph: Physics;
  beforeAll(async () => { ph = await Physics.create(); heights.all().forEach((t) => ph.heightfield(t)); ph.world.step(); });
  it('il terreno fisico coincide con quello visibile', () => {
    for (const [x, z] of [[-190, -25], [184.3, -318.6], [-376.4, 200.2], [-600.7, -400.1]]) {
      const y = heights.at(x, z)!;
      expect(Math.abs(y + 50 - ph.ray({ x, y: y + 50, z }, { x: 0, y: -1, z: 0 }, 100)! - y)).toBeLessThan(0.15);
    }
  });
  it('si cammina e un muro ferma il giocatore', () => {
    const p = new Player(ph), z0 = -25;
    p.place(-190, heights.at(-190, z0)! + 0.05, z0, 0);
    const y = heights.at(-190, z0)!;
    ph.wall([-195, z0 - 6], [-185, z0 - 6], y - 1, y + 3, 0.3);
    ph.world.step();
    for (let i = 0; i < 300; i++) { p.step({ ...idle, y: 1, run: true }, Physics.STEP); ph.world.step(); }
    expect(p.pos.z).toBeLessThan(z0 - 4);
    expect(p.pos.z).toBeGreaterThan(z0 - 6);
  });
  it('da fermo i piedi stanno sul terreno, non sopra', () => {
    const p = new Player(ph), x = 233, z = -314, y = heights.at(x, z)!;
    p.place(x, y + 0.1, z, 0); ph.world.step();
    for (let i = 0; i < 60; i++) { p.step(idle, Physics.STEP); ph.world.step(); }
    expect(Math.abs(p.pos.y - y)).toBeLessThan(0.008);
  });
  it('la telecamera dell’auto si ferma prima dei muri e ignora tronchi e limiti invisibili', () => {
    const x = -190, z = -25, y = heights.at(x, z)! + 60, o = { x, y, z }, d = { x: 1, y: 0, z: 0 };
    ph.cylinder(x + 2, y - 1, z, 0.3, 2);
    ph.wall([x + 3, z - 4], [x + 3, z + 4], y - 2, y + 2, 0.3, true);
    ph.world.step();
    expect(ph.clearance(o, d, 7)).toBe(7);
    ph.wall([x + 5, z - 4], [x + 5, z + 4], y - 2, y + 2, 0.3);
    ph.world.step();
    expect(ph.clearance(o, d, 7)).toBeCloseTo(4.55, 1);
  });
  it('l’auto accelera in avanti, frena e torna ferma', () => {
    const x = -125, z = -18, c = new Car(ph, x, heights.at(x, z)!, z, Math.PI / 2, new THREE.Vector3(0, 1, 0), 0);
    c.start();
    const run = (n: number, a: Partial<typeof idle>) => { for (let i = 0; i < n; i++) { c.step({ ...idle, ...a }, Physics.STEP); ph.world.step(); c.sync(); } };
    run(150, { gas: 1 });
    expect(c.speed).toBeGreaterThan(5);
    expect(c.position.x).toBeLessThan(x - 4);
    run(150, { handbrake: true });
    expect(Math.abs(c.speed)).toBeLessThan(0.5);
  });
  it('ogni parcheggio ha un’auto a terra', () => { for (const [x, y, z] of props.cars) expect(Math.abs(y - heights.at(x, z)!)).toBeLessThan(0.5); });
});

it('riconosce una versione più recente', () => {
  expect(piuRecente('v0.1.2', '0.1.1')).toBe(true);
  expect(piuRecente('v0.10.0', '0.9.9')).toBe(true);
  expect(piuRecente('v0.1.1', '0.1.1')).toBe(false);
  expect(piuRecente('v0.1.0', '0.1.1')).toBe(false);
});
