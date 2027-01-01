// Immagini della mappa grande e della minimappa, prese dalle loro tele: node tools/mappa.mjs <cartella>
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { preview } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright'), dir = process.argv[2] ?? 'shots';
mkdirSync(dir, { recursive: true });
const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1200, height: 700 } });
page.on('pageerror', (e) => console.log('ERRORE', e.message));
await page.goto(`${server.resolvedUrls.local[0]}?manuale=1`);
await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 90000 });
await page.click('#play');
await page.evaluate(() => { const g = window.__gioco; g.input.lock = () => {}; g.advance(0.1); g.input.hold('KeyM', true); g.advance(0.05); g.input.hold('KeyM', false); g.advance(0.05); g.draw(); });
const shot = async (name, id, frame) => {
  const { url, ms } = await page.evaluate(({ id, frame }) => { const g = window.__gioco; g.atlas.frame = frame; g.atlas.drawn = null; const t = performance.now(); g.draw(); return { url: document.querySelector(id).toDataURL(), ms: Math.round((performance.now() - t)) }; }, { id, frame });
  writeFileSync(`${dir}/${name}.png`, url.split(',')[1], 'base64'); console.log(name, ms, 'ms per fotogramma');
};
await shot('m0', '#big', { x: 0, z: 0, zoom: 1 }); await shot('m1', '#big', { x: 3500, z: -1800, zoom: 6 }); await shot('m2', '#big', { x: -1000, z: -19800, zoom: 30 }); await shot('m3', '#big', { x: 500, z: -200, zoom: 60 });
await browser.close(); await server.close(); process.exit(0);
