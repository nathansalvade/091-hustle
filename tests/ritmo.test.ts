import { describe, expect, it } from 'vitest';
import { Pace } from '../src/game/pace';

const run = (p: Pace, fps: number, seconds: number) => { let n = 0; for (let t = 0; t < seconds; t += 1 / fps) n += +p.frame(1 / fps); return n; };

describe('risoluzione adattiva', () => {
  it('resta piena quando il gioco e\' fluido', () => { const p = new Pace(); expect(run(p, 60, 300)).toBe(0); expect(p.scale).toBe(1); });
  it('scende a gradini quando i fotogrammi calano e si ferma al minimo', () => { const p = new Pace(); expect(run(p, 25, 4)).toBe(1); expect(p.scale).toBe(0.85); run(p, 25, 60); expect(p.scale).toBe(0.6); });
  it('aiuta anche i computer lentissimi', () => { const p = new Pace(); run(p, 2, 30); expect(p.scale).toBe(0.6); });
  it('ignora gli scatti isolati e la finestra nascosta', () => { const p = new Pace(); for (let i = 0; i < 40; i++) { run(p, 60, 1); p.frame(0.12); p.frame(5); } expect(p.scale).toBe(1); });
  it('risale solo dopo due minuti fluidi', () => { const p = new Pace(); run(p, 25, 3); expect(run(p, 60, 110)).toBe(0); run(p, 60, 15); expect(p.scale).toBe(1); });
});
