import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mapLabel, NAMES } from '../src/world/names';
import { bed, BRIDGE, FLOOR, grade, PITS, PLATFORM_23, platformY, inside, TRACKS, trackZ } from '../src/world/railway';
import { departures } from '../src/world/signs';

describe('stazione', () => {
  it('i binari sono dritti e in piano: niente gobbe ne\' spigoli', () => {
    for (const t of TRACKS) {
      const x0 = t.p[0][0], x1 = t.p[t.p.length - 1][0];
      for (let x = x0 + 4; x < x1 - 4; x += 2) {
        expect(Math.abs(bed(x + 1) - bed(x - 1)) / 2).toBeLessThan(0.02);
        const a = Math.atan((trackZ(t, x) - trackZ(t, x - 4)) / 4), b = Math.atan((trackZ(t, x + 4) - trackZ(t, x)) / 4);
        expect(Math.abs(a - b)).toBeLessThan(0.12);
      }
    }
  });
  it('il terreno resta sotto la massicciata e sotto i marciapiedi, qualunque sia il rilievo', () => {
    for (const t of TRACKS) for (let x = t.p[0][0] + 1; x < Math.min(720, t.p[t.p.length - 1][0]); x += 3) expect(grade(x, trackZ(t, x), 30)).toBeLessThan(bed(x));
    for (let x = 210; x < 440; x += 5) for (let z = -368; z < -345; z += 1) if (inside(PLATFORM_23, x, z)) expect(grade(x, z, 30)).toBeLessThan(platformY(x));
    expect(grade(0, 0, 30)).toBe(30);
  });
  it('sotto il cavalcavia passa un treno con la linea aerea', () => {
    expect(Math.min(BRIDGE.north.y, BRIDGE.south.y) - BRIDGE.thick - bed(540)).toBeGreaterThan(5);
  });
  it('le scale scendono dentro la loro buca e il piano dell\'atrio e\' quello del marciapiede', () => {
    for (const p of PITS) expect(p.steps * p.run).toBeLessThan(p.x1 - p.x0);
    expect(FLOOR).toBeCloseTo(platformY(207), 5);
  });
  it('i marchi veri non compaiono nel codice del gioco', () => {
    expect(NAMES.rail).toMatch(/^[A-Z]{3} [A-Z]{3} [A-Z]{3}$/);
    expect(mapLabel('Locarno FART')).toBe('Locarno FALV');
    const src = readdirSync(new URL('../src', import.meta.url), { recursive: true }).map(String).filter((f) => f.endsWith('.ts') && !f.endsWith('names.ts'));
    for (const f of src) expect(readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8')).not.toMatch(/\b(SBB|CFF|FFS|TILO|FART|SSIF|Coop|Migros|avec|Kiosk)\b/);
  });
  it('i tabelloni mostrano solo partenze future, in ordine', () => {
    for (const h of [0.5, 3, 10.5, 23.9]) {
      const d = departures(h, 6), wait = d.map(([m]) => (m - Math.floor(h * 60) + 1440) % 1440);
      expect(d).toHaveLength(6); expect([...wait].sort((a, b) => a - b)).toEqual(wait);
    }
    expect(departures(10.5, 3, 2).every(([, s]) => s.track === 2)).toBe(true);
  });
});
