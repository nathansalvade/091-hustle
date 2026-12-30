import { beforeAll, describe, expect, it } from 'vitest';
import { Bus, type Around } from '../src/game/bus';
import data from '../src/game/linea1.json';
import { Physics, RAPIER } from '../src/game/physics';
import map from '../public/data/map.json';
import type { MapData } from '../src/world/data';

const DT = Physics.STEP, none = (): Around => ({ cars: [], people: [] }), dark = () => false;
const make = async () => { const ph = await Physics.create(); return { ph, bus: new Bus(ph, () => 0) }; };

describe('autobus della linea 1', () => {
  beforeAll(() => RAPIER.init());
  it('segue vie vere per tutto il percorso', () => {
    const roads = (map as unknown as MapData).roads.filter((r) => !r.u), far = (x: number, z: number) => { let b = 1e9; for (const r of roads) for (let i = 1; i < r.p.length; i++) { const [ax, az] = r.p[i - 1], [bx, bz] = r.p[i], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); b = Math.min(b, Math.hypot(ax + dx * t - x, az + dz * t - z) - r.w / 2); } return b; };
    for (const l of [data.losone, data.gordola]) l.punti.forEach(([x, z], i) => { if (i % 5 === 0 && Math.abs(x) < 745 && Math.abs(z) < 495) expect(far(x, z), `${x},${z}`).toBeLessThan(0.6); });
    expect(data.losone.fermate.map((f) => f.nome)).toEqual(['Piazza Stazione', 'Debarcadero', 'Locarno Centro', 'Piazza Castello', 'Atelier Remo Rossi']);
    expect(data.gordola.fermate.map((f) => f.nome)).toEqual(['Atelier Remo Rossi', 'Piazza Castello', 'Locarno Centro', 'Debarcadero', 'Piazza Stazione', 'Palazzo dei Congressi']);
  });
  it('serve ogni fermata nei due versi, frena dolcemente e apre le porte solo da fermo', async () => {
    const { ph, bus } = await make(); let hard = 0, v = bus.speed, top = 0, open = 0; const seen: string[] = []; let was = '';
    for (let t = 0; t < 1100 && bus.trips < 2; t += DT) {
      bus.step(DT, none, dark); if (t % 1 < DT) ph.world.step(); if (bus.trips === 0 || bus.speed > 0) hard = Math.max(hard, (v - bus.speed) / DT); v = bus.speed; top = Math.max(top, v);
      if (bus.door > 0) { expect(bus.speed).toBe(0); open = Math.max(open, bus.door); } const k = `${bus.phase}${bus.stop}`; if (k !== was && bus.phase === 'fermata') seen.push(bus.stop!); was = k;
    }
    expect(bus.trips).toBe(2); expect(seen).toHaveLength(11); expect(open).toBeGreaterThan(0.99); expect(top).toBeLessThan(50 / 3.6); expect(top).toBeGreaterThan(9); expect(hard).toBeLessThan(6.5);
  }, 60000);
  it('si ferma prima di un’auto e di una persona, poi riparte', async () => {
    for (const kind of ['auto', 'persona'] as const) {
      const { bus } = await make(), p = bus.route.pose(bus.s + 60), at = { x: p.x, z: p.z }; let on = true;
      const world = (): Around => (!on ? none() : kind === 'auto' ? { cars: [{ print: { ...at, yaw: p.yaw, hx: 0.9, hz: 2.2 }, vx: 0, vz: 0 }], people: [] } : { cars: [], people: [{ ...at, r: 0.3 }] });
      let horns = 0; bus.onHorn = () => { horns++; }; for (let t = 0; t < 30; t += DT) bus.step(DT, world, () => true);
      const gap = Math.hypot(bus.position.x - at.x, bus.position.z - at.z) - bus.spec.half.z - (kind === 'auto' ? 2.2 : 0); expect(bus.speed).toBe(0); expect(bus.by).toBe(kind); expect(gap).toBeGreaterThan(0.4); expect(gap).toBeLessThan(5); expect(horns).toBeGreaterThan(0);
      on = false; for (let t = 0; t < 4; t += DT) bus.step(DT, world, () => true); expect(bus.speed).toBeGreaterThan(1.5);
    }
  });
  it('a fine corsa aspetta che nessuno guardi prima di tornare indietro', async () => {
    const { bus } = await make(); let watch = true; bus.s = bus.route.length - 12; Object.assign(bus, { next: 99 }); for (let t = 0; t < 60; t += DT) bus.step(DT, none, () => watch);
    expect(bus.phase).toBe('capolinea'); expect(bus.line).toBe(0); watch = false; bus.step(DT, none, () => watch); expect(bus.line).toBe(1); expect(bus.phase).toBe('corsa');
  });
  it('urtato, si ferma e poi riparte', async () => { const { bus } = await make(); for (let t = 0; t < 3; t += DT) bus.step(DT, none, dark); bus.struck(6, 1); for (let t = 0; t < 2.5; t += DT) bus.step(DT, none, dark); expect(bus.speed).toBe(0); for (let t = 0; t < 8; t += DT) bus.step(DT, none, dark); expect(bus.speed).toBeGreaterThan(1.5); });
});
