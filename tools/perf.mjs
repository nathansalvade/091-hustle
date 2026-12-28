// Costi del disegno per parte della scena: node tools/perf.mjs [bassa|media|alta]
import { createRequire } from 'node:module';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const level = process.argv[2] ?? 'media';
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] });
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
page.on('pageerror', (e) => console.log('ERRORE', e.message));
const t0 = Date.now();
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`);
await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 120000 });
console.log(`caricamento ${((Date.now() - t0) / 1000).toFixed(1)} s (CPU, senza scheda grafica)`);
const only = process.argv[3]?.split(',');
const PLACES = { piazza: [-215, -30, -160, -62], balli: [180, -118, 140, -180], luini: [120, 68, 20, 98], stazione: [165, -296, 235, -312] };
const out = await page.evaluate(async ([places, level]) => {
  const g = window.__gioco, V = g.THREE.Vector3, r = g.renderer, rows = [];
  g.menu.settings.quality = level; g.menu.onChange(g.menu.settings);
  for (const [name, [x, z, ax, az]] of Object.entries(places)) {
    g.view.override = { eye: new V(x, g.height(x, z) + 1.7, z), at: new V(ax, g.height(ax, az) + 4, az) }; g.hour = 10.5;
    g.draw(); while (g.terrain.pending) await new Promise((k) => setTimeout(k, 60)); g.draw();
    const all = { calls: r.info.render.calls, tri: r.info.render.triangles }, parts = {};
    const gl = r.getContext(), px = new Uint8Array(4), time = () => { const t = performance.now(); for (let i = 0; i < 2; i++) { g.draw(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); } return (performance.now() - t) / 2; };
    time(); const ms = time();
    // quanto pesa ogni parte: chiamate, migliaia di triangoli, millisecondi risparmiati togliendola
    for (const o of g.scene.children) { if (!o.visible || o.isLight || o.isCamera) continue; o.visible = false; const t = time(), d = [all.calls - r.info.render.calls, Math.round((all.tri - r.info.render.triangles) / 1000), Math.round(ms - t)]; o.visible = true; if (d[1] > 5 || d[0] > 3) parts[o.name || o.type + o.id] = d; }
    r.shadowMap.autoUpdate = false; parts.ombre = [0, 0, Math.round(ms - time())]; r.shadowMap.autoUpdate = true;
    rows.push({ name, ...all, ms: Math.round(ms), parts });
  }
  return { rows, mem: r.info.memory, heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6) };
}, [Object.fromEntries(Object.entries(PLACES).filter(([k]) => !only || only.includes(k))), level]);
for (const r of out.rows) { console.log(`${r.name}: ${r.calls} chiamate, ${(r.tri / 1e6).toFixed(2)} M triangoli, ${r.ms} ms a fotogramma in software`); console.log('  ', JSON.stringify(r.parts)); }
console.log('geometrie e texture', JSON.stringify(out.mem), 'memoria JS', out.heap, 'MB');
await browser.close(); await server.close();
process.exit(0);
