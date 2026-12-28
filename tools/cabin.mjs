// Visuali di guida su strada, dall'abitacolo e da fuori: node tools/cabin.mjs <cartella> [berlina|supercar|suv...]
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
await page.evaluate(() => { window.__gioco.input.lock = () => {}; });
// partenza, direzione e tasto di sterzo per ogni auto
const RUNS = { berlina: [0, 121, 68.4, 1.86], supercar: [1, 178, -122, 0.45], suv: [2, 152, -286, 0.25] };
for (const [name, [i, x, z, yaw]] of Object.entries(RUNS)) {
  if (only.length && !only.includes(name)) continue;
  for (const inside of [true, false]) {
    const info = await page.evaluate(async ([i, x, z, yaw, inside]) => {
      const g = window.__gioco, c = g.cars[i], tap = (k) => { g.input.hold(k, true); g.advance(0.02); g.input.hold(k, false); };
      if (g.car && g.car !== c) { g.input.hold('Space', true); g.advance(4); g.input.hold('Space', false); tap('KeyE'); }
      if (g.car !== c) { g.player.place(x + 2.4, g.height(x + 2.4, z) + 0.1, z); c.start(); c.upright(x, g.height(x, z), z, yaw); g.advance(0.8); tap('KeyE'); } else { c.upright(x, g.height(x, z), z, yaw); g.advance(0.8); }
      if (g.car !== c) return { errore: 'non sale' };
      g.player.yaw = yaw; g.first(inside); g.look(inside ? c.spec.gaze : 0.16);
      g.input.hold('KeyW', true); g.advance(1.6); g.input.hold('KeyA', true); g.advance(0.35); g.input.hold('KeyA', false); g.input.hold('KeyW', false);
      g.draw(); while (g.terrain.pending) await new Promise((r) => setTimeout(r, 60)); g.draw();
      const r = g.renderer.info.render; return { kmh: Math.round(c.speed * 3.6), calls: r.calls, tri: r.triangles, via: g.street };
    }, [i, x, z, yaw, inside]);
    // la dissolvenza dall'apertura deve finire: qui dura quanto il renderer, non un tempo fisso
    await page.waitForFunction(() => window.getComputedStyle(document.querySelector('#velo')).opacity === '0', null, { timeout: 30000 });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${dir}/${name}-${inside ? 'dentro' : 'fuori'}.png` });
    console.log(name, inside ? 'dentro' : 'fuori', JSON.stringify(info));
  }
}
await browser.close(); await server.close();
process.exit(0);
