// Prova di tutti i modelli guidabili nel gioco vero: node tools/vetture.mjs <cartella>. Per ognuno: sale, guida, sterza, scende; foto di fianco e dall'abitacolo.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright'), [dir = 'shots', ...only] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' }), browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 600 } }); let bad = 0;
page.on('console', (m) => m.type() === 'error' && (bad++, console.log(m.text().slice(0, 600)))); page.on('pageerror', (e) => { bad++; console.log('ERRORE', e.message); });
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`); await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
await page.click('#play'); await page.addStyleTag({ content: '#menu,#hud{display:none!important}' });
await page.evaluate(() => { window.__gioco.input.lock = () => {}; });
const types = only.length ? only : ['berlina', 'compatta', 'utilitaria', 'suv', 'furgone', 'supercar'];
for (const t of types) {
  const r = await page.evaluate((t) => {
    const g = window.__gioco, V = g.THREE.Vector3, x = -190, z = -28; g.view.override = null; g.first(false);
    const s = g.parked.list.filter((c) => c.type === t)[0]; if (!s) return { errore: 'nessuna in sosta' };
    g.player.place(s.x + Math.cos(s.yaw) * 2, s.y + 0.3, s.z - Math.sin(s.yaw) * 2); const key = (k, n) => { g.input.hold(k, true); g.advance(n); g.input.hold(k, false); };
    key('KeyE', 0.02); g.advance(0.1); const c = g.car; if (!c || c.spec !== g.cars.at(-1).spec) return { errore: 'non si sale' };
    c.upright(x, g.height(x, z), z, -1.35); g.advance(0.8); const y0 = c.position.y - g.height(c.position.x, c.position.z), p0 = c.position.clone();
    key('KeyW', 2); const v = c.speed * 3.6, y1 = c.yaw; g.input.hold('KeyA', true); key('KeyW', 0.7); g.input.hold('KeyA', false); const turn = c.yaw - y1; g.advance(0.02);
    window.shot = () => { const p = c.group.position, f = new V(0, 0, -1).applyQuaternion(c.group.quaternion), s = new V(-1, 0, 0).applyQuaternion(c.group.quaternion); g.view.override = { eye: p.clone().addScaledVector(s, 3.4).addScaledVector(f, 2.6).add(new V(0, 0.65, 0)), at: p.clone().addScaledVector(f, -0.1).add(new V(0, 0.1, 0)), fov: 50 }; };
    return { quota: +y0.toFixed(2), metri: +c.position.distanceTo(p0).toFixed(1), kmh: +v.toFixed(0), svolta: +turn.toFixed(2) };
  }, t);
  const snap = async (n) => { await page.evaluate(async () => { const g = window.__gioco; g.draw(); while (g.terrain.pending) await new Promise((r) => setTimeout(r, 40)); g.draw(); }); await page.screenshot({ path: `${dir}/${n}.png` }); };
  if (r.errore) { bad++; console.log(t, r); continue; }
  await page.evaluate(() => window.shot()); await snap(`${t}_f`);
  await page.evaluate(() => { const g = window.__gioco; g.view.override = null; g.first(true); g.player.yaw = g.car.yaw; g.look(g.car.spec.gaze); g.advance(0.02); }); await snap(`${t}_i`);
  const out = await page.evaluate(() => { const g = window.__gioco; g.input.hold('Space', true); g.advance(3); g.input.hold('Space', false); g.input.hold('KeyE', true); g.advance(0.02); g.input.hold('KeyE', false); g.first(false); g.advance(0.1); return !g.car; });
  if (!out || r.metri < 4 || Math.abs(r.svolta) < 0.05) bad++; console.log(t, JSON.stringify({ ...r, sceso: out }));
}
await browser.close(); await server.close(); process.exit(bad ? 1 : 0);
