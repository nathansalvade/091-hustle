// Prova della vita in strada: node tools/vita.mjs <cartella>. Fa passare il tempo in undici luoghi, dalla stazione a Sonogno, controlla che nessuno entri nei muri o si incastri, fotografa.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright'), [dir = 'shots', ...only] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' }), browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 675 } }); let bad = 0;
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall') && (bad++, console.log(m.text().slice(0, 700)))); page.on('pageerror', (e) => { bad++; console.log('ERRORE', e.message); });
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`); await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
await page.click('#play'); await page.addStyleTag({ content: '#menu,#hud{display:none!important}' });
await page.evaluate(async () => { const g = window.__gioco; g.input.lock = () => {}; await g.alive; });
const PLACES = { stazione: [233, -314, 0], piazza: [-190, -28, -1.35], lungolago: [120, -60, 2.2], muraccio: [-60, 80, 0.6], largo: [60, -190, 1.2] };
// nei paesi fuori citta' si parte dal punto della rete pedonale piu' vicino al centro
await page.waitForFunction(() => window.__gioco.crowd.nodes.some((n) => n.z < -15000), null, { timeout: 30000 });
Object.assign(PLACES, await page.evaluate(() => { const g = window.__gioco; return Object.fromEntries(['Minusio', 'Tenero', 'Gordola', 'Lavertezzo', 'Brione Verzasca', 'Sonogno'].map((n) => { const [, x, z] = g.region.places.find((p) => p[0] === n), q = g.crowd.nodes.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a)); return [n.split(' ')[0].toLowerCase(), [q.x, q.z, 0]]; })); }));
const ANIMALS = ['dogs', 'cats', 'doves', 'gulls', 'swans', 'ducks'];
for (const [name, [x, z, yaw]] of Object.entries(PLACES)) {
  if (only.length && !only.includes(name)) continue;
  const out = await page.evaluate(async ([x, z, yaw]) => {
    const g = window.__gioco; await g.region.settle(new g.THREE.Vector3(x, 0, z)); g.player.place(x, g.height(x, z) + 0.1, z, yaw); g.look(0.08); g.advance(0.5); g.view.override = null; g.draw();
    const seen = { x, z, camera: g.camera, player: g.player, cars: g.cars }, c = g.crowd, moods = {}, t0 = performance.now(); let wall = 0, off = 0, steps = 0, stuck = 0; const ghost = { x: 0, y: 0, z: 0 };
    const at = new Map(), beasts = {}; let under = 0;
    for (let i = 0; i < 2400; i++) {
      c.update(1 / 60, seen); g.riders.update(1 / 60, seen); g.fauna?.update(1 / 60, seen);
      if (i % 60 === 0) for (const a of g.fauna.all) if (a.live) { beasts[a.kind] = Math.max(beasts[a.kind] ?? 0, g.fauna.all.filter((o) => o.live && o.kind === a.kind).length); if (['dogs', 'cats', 'doves'].includes(a.kind) && a.mood !== 'vola' && (Math.abs(g.height(a.pos.x, a.pos.z) - a.pos.y) > 0.3 || (a.kind !== 'dogs' && !g.ph.free(a.pos.x, a.pos.y + 0.1, a.pos.z)))) under++; }
      if (i % 60 === 0) for (const w of c.walkers) { moods[w.mood] = (moods[w.mood] ?? 0) + 1; steps++; ghost.y = g.height(w.pos.x, w.pos.z); if (Math.abs(ghost.y - w.pos.y) > 0.35) off++; if (w.mood === 'cammina' && !g.ph.free(w.pos.x, ghost.y + 0.1, w.pos.z)) wall++; const o = at.get(w); if (w.mood === 'cammina' && o && Math.hypot(o[0] - w.pos.x, o[1] - w.pos.z) < 0.15) stuck++; at.set(w, [w.pos.x, w.pos.z]); }
    }
    return { persone: c.walkers.length, stati: moods, controlli: steps, 'nei muri': wall, 'fuori quota': off, fermi: stuck, animali: beasts, 'animali fuori posto': under, ciclisti: g.riders.bikes.filter((b) => b.live).length, 'ms per passo': +((performance.now() - t0) / 2400).toFixed(2) };
  }, [x, z, yaw]);
  if (!out.persone || out['nei muri'] > out.controlli * 0.03 || out['fuori quota'] > out.controlli * 0.03) bad++;
  // inquadra il gruppo piu' folto da vicino, poi la veduta di chi gioca
  await page.evaluate(() => { const g = window.__gioco, V = g.THREE.Vector3, W = g.crowd.walkers, best = W.map((w) => [w, W.filter((o) => o.pos.distanceTo(w.pos) < 9).length]).sort((a, b) => b[1] - a[1])[0][0], f = new V(-Math.sin(best.yaw), 0, -Math.cos(best.yaw)); let e; for (let a = 0.5; a < 6.5; a += 0.5) { const d = f.clone().applyAxisAngle(new V(0, 1, 0), a); if (g.ph.clearance(best.pos.clone().add(new V(0, 1.4, 0)), d, 4.6) > 4.5) { e = d; break; } } e ??= f; g.view.override = { eye: best.pos.clone().addScaledVector(e, 4.4).add(new V(0, 1.55, 0)), at: best.pos.clone().add(new V(0, 0.95, 0)), fov: 55 }; });
  const snap = async (n) => { const i = await page.evaluate(async () => { const g = window.__gioco; g.draw(); while (g.terrain.pending) await new Promise((r) => setTimeout(r, 40)); g.draw(); g.draw(); const i = g.renderer.info.render; return [i.calls, i.triangles]; }); await page.screenshot({ path: `${dir}/${n}.png` }); return i; };
  await snap(`${name}_gente`); await page.evaluate(() => { const g = window.__gioco; g.view.override = null; g.advance(0.05); }); console.log(name, JSON.stringify(out), 'disegni e triangoli', await snap(`${name}_vista`));
  // un ritratto per specie presente
  for (const k of ANIMALS) if (await page.evaluate((k) => {
    const g = window.__gioco, V = g.THREE.Vector3, a = g.fauna.all.find((o) => o.live && o.kind === k); if (!a) return false;
    const s = { dogs: 2.4, cats: 1.5, doves: 1.7, gulls: 5, swans: 3.4, ducks: 2 }[k], p = a.pos.clone().add(new V(0, k === 'dogs' ? 0.45 : 0.18, 0)); let e = null;
    for (let t = 0.7; t < 7 && !e; t += 0.6) { const d = new V(-Math.sin(a.yaw + t), 0.32, -Math.cos(a.yaw + t)).normalize(); if (g.ph.clearance(p.clone().add(new V(0, 0.3, 0)), d, s) > s * 0.95) e = d; }
    g.view.override = { eye: p.clone().addScaledVector(e ?? new V(0, 1, 0.3), s), at: p, fov: 45 }; return true;
  }, k)) await snap(`${name}_${k}`);
  await page.evaluate(() => { window.__gioco.view.override = null; });
}
await browser.close(); await server.close(); process.exit(bad ? 1 : 0);
