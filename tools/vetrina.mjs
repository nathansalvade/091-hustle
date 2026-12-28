// Fotografa i modelli in uno studio neutro: node tools/vetrina.mjs <cartella> <scena.js>
// La scena e' un modulo che esporta { size?, setup(v), shots: { nome: [occhio, punto, fov] } }.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const [dir = 'shots', file, ...only] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const S = (await import(pathToFileURL(resolve(file)))).default;
const server = await createServer({ server: { port: 0, host: '127.0.0.1', watch: null, hmr: false }, logLevel: 'error' }); await server.listen();
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: S.size ?? { width: 1000, height: 1000 } });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && !m.text().includes('GPU stall') && console.log(m.type(), m.text().slice(0, 900)));
page.on('pageerror', (e) => console.log('ERRORE', e.message));
await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tools/vetrina/index.html`);
await page.waitForFunction(() => document.documentElement.dataset.pronto, null, { timeout: 60000 });
await page.evaluate(`(${S.setup})(window.vetrina)`);
for (const [n, a] of Object.entries(S.shots)) { if (only.length && !only.includes(n)) continue; await page.evaluate((k) => window.vetrina.shoot(...k), a); await page.screenshot({ path: `${dir}/${n}.png` }); }
await browser.close(); await server.close();
process.exit(0);
