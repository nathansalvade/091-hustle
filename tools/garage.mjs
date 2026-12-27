// Screenshot di auto, personaggio e derapata: node tools/garage.mjs <cartella>
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const [dir = 'shots', ...only] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall') && console.log(m.type(), m.text().slice(0, 600)));
page.on('pageerror', (e) => console.log('ERRORE', e.message));
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`);
await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
await page.click('#play');
await page.addStyleTag({ content: '#menu,#hud{display:none!important}' });
/** Sequenza: ogni scena prepara il gioco e inquadra. */
const SCENES = {
  trio: () => { window.vista([203, 1.9, -311], [210.5, 0.6, -307.5]); },
  trio2: () => { window.vista([213, 2.2, -317.5], [218.5, 0.8, -313]); },
  persona: () => { const g = window.__gioco; g.input.hold('KeyW', true); g.advance(0.9); g.input.hold('KeyW', false); g.view.override = null; },
  corsa: () => { const g = window.__gioco; g.input.hold('KeyW', true); g.input.hold('ShiftLeft', true); g.advance(0.8); g.view.override = null; const p = g.player.model.g.position; window.vista([p.x + 3, 1.4, p.z - 2.4], [p.x, 0.95, p.z]); g.input.hold('KeyW', false); g.input.hold('ShiftLeft', false); },
  derapata: () => {
    const g = window.__gioco, c = g.cars[1], x = -190, z = -28; g.player.place(x + 2, g.height(x + 2, z) + 0.05, z); c.start(); c.upright(x, g.height(x, z), z, -1.35); g.advance(0.6);
    g.input.hold('KeyE', true); g.advance(0.02); g.input.hold('KeyE', false); g.input.hold('KeyW', true); for (let i = 0; i < 300 && c.speed < 15; i++) g.advance(1 / 60);
    g.input.hold('KeyA', true); g.input.hold('Space', true); g.advance(0.65); g.input.hold('Space', false); g.advance(0.9);
    console.warn(`derapata ${(c.drift * 57.3).toFixed(0)}°, ${(c.speed * 3.6).toFixed(0)} km/h, strisce ${g.skids.count}, a ${c.position.x.toFixed(0)},${c.position.z.toFixed(0)}`);
    const p = c.group.position; window.vista([p.x - 6, 2.8, p.z - 5], [p.x, 0.5, p.z]);
  },
  guida: () => { const g = window.__gioco; g.view.override = null; g.player.yaw = g.car.yaw; g.look(0.2); g.advance(0.05); },
  strisce: () => { const g = window.__gioco; ['KeyA', 'KeyW'].forEach((k) => g.input.hold(k, false)); g.input.hold('Space', true); g.advance(3); g.input.hold('Space', false); const p = g.car.group.position; window.vista([p.x + 9, 11, p.z + 12], [p.x + 4, 0, p.z + 3]); },
  cruscotto: () => { const g = window.__gioco; g.view.override = null; g.first(true); g.look(0.08); g.player.yaw = g.car.yaw; g.advance(0.05); },
  sera: () => { const g = window.__gioco; g.first(false); g.hour = 21.4; g.advance(0.05); const p = g.car.group.position; window.vista([p.x + 4, 1.8, p.z + 5], [p.x, 0.6, p.z]); },
};
await page.evaluate(() => { const g = window.__gioco, V = g.THREE.Vector3; g.input.lock = () => {}; window.vista = (e, a) => { g.view.override = { eye: new V(e[0], g.height(e[0], e[2]) + e[1], e[2]), at: new V(a[0], g.height(a[0], a[2]) + a[1], a[2]), fov: 45 }; }; });
for (const [n, f] of Object.entries(SCENES)) {
  await page.evaluate(`(${f})()`);
  if (only.length && !only.includes(n)) continue;
  const info = await page.evaluate(async () => { const g = window.__gioco; g.draw(); while (g.terrain.pending) await new Promise((r) => setTimeout(r, 60)); g.draw(); const i = g.renderer.info; return { calls: i.render.calls, tri: i.render.triangles }; });
  await page.screenshot({ path: `${dir}/${n}.png` }); console.log(n, JSON.stringify(info));
}
await browser.close(); await server.close();
process.exit(0);
