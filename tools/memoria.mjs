// Auto in sosta che diventano vere, ritorni alla schermata iniziale e giri per la citta': cosa resta in memoria.
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } }), errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`);
await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
await page.click('#play');
await page.setViewportSize({ width: 160, height: 90 }); // senza scheda grafica conta solo il numero di pixel
const res = await page.evaluate(async () => {
  const g = window.__gioco, tap = (k) => { g.input.hold(k, true); g.advance(0.02); g.input.hold(k, false); }, log = []; g.input.lock = () => {}; let ok = true;
  const settle = async () => { g.draw(); while (g.terrain.pending) await new Promise((r) => setTimeout(r, 50)); g.draw(); };
  const sample = async (name) => { await settle(); window.gc?.(); const m = g.renderer.info.memory; log.push(`${name}: ${m.geometries} geometrie, ${m.textures} texture, ${g.ph.world.colliders.len()} collisori, ${g.ph.world.bodies.len()} corpi, ${Math.round(performance.memory.usedJSHeapSize / 1e6)} MB JS`); return m.geometries + m.textures; };
  const seen = []; await sample('partenza');
  for (let lap = 0; lap < 7; lap++) {
    // sale su un'auto in sosta, la guida, la lascia
    const s = g.parked.near(new g.THREE.Vector3(180, g.height(180, -300), -300), 200), /** in valle le auto in sosta seguono i tasselli caricati: si contano quelle di citta' */ town = () => g.parked.list.filter((c) => c.key === 'citta').length, n = town(), had = g.cars.length;
    g.player.place(s.x + Math.cos(s.yaw) * 1.7, s.y + 0.1, s.z - Math.sin(s.yaw) * 1.7); g.advance(0.4); tap('KeyE');
    const taken = !!g.car && g.cars.length === had + 1 && town() === n - 1, from = g.car?.position.clone();
    const level = g.car ? Math.abs(g.car.group.position.y - s.y - 0.63) : 9;
    g.input.hold('KeyS', true); g.advance(2.5); g.input.hold('KeyS', false); const moved = from ? from.distanceTo(g.car.position) : 0;
    g.input.hold('Space', true); g.advance(2); g.input.hold('Space', false); tap('KeyE');
    ok &&= taken && moved > 0.3 && level < 0.12; log.push(`auto in sosta: presa ${taken}, stacco ${level.toFixed(3)} m, spostata ${moved.toFixed(1)} m, sceso ${!g.car}`);
    for (const [x, z] of [[-200, -20], [120, 70], [230, -310]]) { g.player.place(x, g.height(x, z) + 0.1, z); g.advance(0.05); await settle(); }
    if (g.car) { ok = false; break; }
    g.menu.onHome(); g.menu.onPlay(); g.advance(0.1); seen.push(await sample(`giro ${lap + 1}`)); ok &&= g.cars.length === 3 && town() === n;
  }
  // passanti e animali arrivano in scheda la prima volta che si vedono: il confronto parte dal quarto giro, a modelli caricati
  ok &&= seen.at(-1) - seen[3] <= 6;
  return { ok, log };
});
console.log(res.log.join('\n')); console.log(res.ok && !errors.length ? 'OK' : 'FALLITO', errors.join('\n'));
await browser.close(); await server.close();
process.exit(res.ok && !errors.length ? 0 : 1);
