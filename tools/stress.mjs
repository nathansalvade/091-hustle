// Prova di stress: comandi casuali ma ripetibili, a frequenze di fotogramma diverse, con traffico, folla e menu.
// A ogni passo controlla che nulla diventi impossibile. node tools/stress.mjs [seme] [minuti simulati]
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const [seed = 1, minutes = 4] = process.argv.slice(2).map(Number);
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width: 900, height: 560 } });
page.setDefaultTimeout(600000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`);
await page.waitForFunction(() => document.documentElement.dataset.pronto);
const out = await page.evaluate(async ({ seed, minutes }) => {
  const g = window.__gioco, real = g.renderer.render; let s = seed * 7919; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
  g.input.lock = async () => true; await g.alive; g.renderer.render = () => {}; document.querySelector('#play').click();
  const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'Space', 'KeyH'], TAPS = ['KeyE', 'KeyV', 'KeyM', 'KeyR', 'KeyT', 'KeyE', 'KeyV', 'Space'], bad = {}, seen = {}, note = (k) => { bad[k] = (bad[k] ?? 0) + 1; }, did = (k) => { seen[k] = (seen[k] ?? 0) + 1; };
  const tap = (k) => { g.input.hold(k, true); g.advance(1 / 60); g.input.hold(k, false); }, heap = [];
  const place = (x, z) => { if (!g.car) g.player.place(x, g.height(x, z) + 0.2, z, r() * 6); };
  const check = () => {
    const p = g.car ? g.car.position : g.player.pos, e = g.eye(), ground = g.height(p.x, p.z);
    if (![p.x, p.y, p.z, e.x, e.y, e.z].every(Number.isFinite)) note('coordinate non valide');
    if (Math.abs(p.x) > 751 || Math.abs(p.z) > 501) note('fuori dalla zona');
    if (p.y < ground - 6.5) note('sotto il mondo');
    if (g.car && Math.abs(g.car.speed) > g.car.spec.vmax * 1.15) note('velocita impossibile');
    if (g.camera.fov < 40 || g.camera.fov > 100) note('campo visivo');
    for (const u of g.traffic.units) if (u.live) { if (!Number.isFinite(u.position.x + u.position.y + u.yaw + u.speed)) note('traffico non valido'); if (Math.abs(u.position.y - g.height(u.position.x, u.position.z)) > 1.2) note('traffico in aria'); }
    for (const w of g.crowd.walkers) if (!Number.isFinite(w.pos.x + w.pos.y + w.yaw)) note('passante non valido');
    if (g.crowd.walkers.length > 46) note('troppi passanti');
  };
  const FPS = [24, 30, 60, 60, 60, 144], end = minutes * 60; let t = 0, frames = 0, spent = 0, worst = 0; const spots = [[233, -290], [-190, -25], [-40, 0], [250, 60], [-420, 110], [60, 380], [-300, 180], [400, -430]];
  while (t < end) {
    for (const k of KEYS) g.input.hold(k, r() < (k === 'KeyW' ? 0.6 : k === 'KeyH' ? 0.05 : 0.2));
    if (r() < 0.45) { const k = TAPS[Math.floor(r() * TAPS.length)]; tap(k); did(k); }
    if (r() < 0.05) { place(...spots[Math.floor(r() * spots.length)]); did('spostamento'); }
    if (r() < 0.05) { const c = g.cars[Math.floor(r() * g.cars.length)]; if (!g.car) { g.player.place(c.position.x + 2, g.height(c.position.x + 2, c.position.z) + 0.1, c.position.z); tap('KeyE'); did('sale'); } }
    if (r() < 0.04) { const q = ['bassa', 'media', 'alta'][Math.floor(r() * 3)]; g.menu.settings = { ...g.menu.settings, quality: q, fov: 50 + r() * 35, traffic: ['assente', 'poco', 'normale'][Math.floor(r() * 3)], calm: r() < 0.3 }; g.menu.onChange(g.menu.settings); did('impostazioni'); }
    if (r() < 0.03) { tap('Escape'); g.draw(); if (!g.playing) { if (r() < 0.3) { document.querySelector('#home').click(); did('menu principale'); } document.querySelector('#play').click(); } did('pausa'); }
    const f = FPS[Math.floor(r() * FPS.length)], n = Math.ceil(f * (0.4 + r() * 1.6));
    for (let i = 0; i < n; i++) { g.input.dx = (r() - 0.5) * 30; g.input.dy = (r() - 0.5) * 12; const a = performance.now(); g.advance(1 / f - 1e-9, 1 / f); g.drawBy(1 / f); const ms = performance.now() - a; spent += ms; worst = Math.max(worst, ms); frames++; if (i % 5 === 0) check(); }
    t += n / f; if (!g.playing) document.querySelector('#play').click();
    await new Promise((f) => setTimeout(f)); // senza pause la minimappa accumula i disegni e li scarica in un solo fotogramma
    if (heap.length < Math.floor(t / 60)) { globalThis.gc?.(); heap.push(Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6)); await new Promise((f) => setTimeout(f)); }
  }
  g.renderer.render = real; const c = performance.now(); g.draw();
  return { minuti: +(t / 60).toFixed(1), fotogrammi: frames, 'ms di CPU per fotogramma': +(spent / frames).toFixed(2), peggiore: Math.round(worst), memoriaMB: heap, azioni: seen, geometrie: g.renderer.info.memory.geometries, texture: g.renderer.info.memory.textures, corpi: g.ph.world.bodies.len(), autoVere: g.cars.length, ultimoDisegno: Math.round(performance.now() - c), anomalie: bad };
}, { seed, minutes });
console.log(JSON.stringify(out, null, 1).replace(/\n\s+/g, ' ')); console.log(errors.length ? `ERRORI ${[...new Set(errors)].join(' | ').slice(0, 900)}` : 'nessun errore');
await browser.close(); await server.close();
process.exit(errors.length || Object.keys(out.anomalie).length ? 1 : 0);
