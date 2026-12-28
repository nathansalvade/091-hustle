const { app, BrowserWindow, protocol, net, shell, session } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const aggiornamenti = require('./aggiorna.cjs');

// I file del gioco si servono da app://gioco/: nessun server e nessuna connessione a internet.
const ROOT = path.join(__dirname, '..', 'dist');
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required'); // il lago si sente gia' nel menu
// Il gioco si chiamava Locarno 3D: la cartella dei dati resta quella, cosi' le impostazioni non si perdono.
app.setPath('userData', path.join(app.getPath('appData'), 'Locarno 3D'));
const smoke = process.argv.includes('--collaudo');
if (smoke) { app.commandLine.appendSwitch('ignore-gpu-blocklist'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); }

function handle(request) {
  const file = path.normalize(path.join(ROOT, decodeURIComponent(new URL(request.url).pathname)));
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) return new Response('Vietato', { status: 403 });
  return net.fetch(pathToFileURL(file).href);
}

/** Collaudo sui runner: carica il gioco offline, gioca due secondi, salva uno screenshot ed esce. */
async function selfTest(win) {
  const out = process.env.COLLAUDO_DIR || app.getPath('temp');
  const fail = (m) => { fs.writeFileSync(path.join(out, 'collaudo.json'), JSON.stringify({ ok: false, errore: m })); console.error(`COLLAUDO FALLITO: ${m}`); app.exit(1); };
  const t0 = Date.now();
  const stato = (m) => console.log(`[collaudo ${Math.round((Date.now() - t0) / 1000)} s] ${m}`);
  setTimeout(() => fail('tempo scaduto'), (Number(process.env.COLLAUDO_MINUTI) || 4) * 60000);
  setInterval(() => stato(app.getAppMetrics().map((p) => `${p.type} ${Math.round(p.memory.workingSetSize / 1024)} MB ${Math.round(p.cpu.percentCPUUsage)}%`).join(', ')), 15000);
  win.webContents.on('render-process-gone', (_e, d) => fail(`processo grafico terminato: ${d.reason}`));
  stato('pagina caricata');
  stato(`GPU ${JSON.stringify(app.getGPUFeatureStatus())}`);
  try {
    const r = await win.webContents.executeJavaScript(`new Promise((ok, no) => { const t = setInterval(() => {
      const b = document.querySelector('#load'); if (b && b.value !== window.__p) console.log('caricamento ' + Math.round((window.__p = b.value) * 100) + '%');
      const e = document.querySelector('.error'); if (e) { clearInterval(t); no(new Error(e.textContent)); }
      if (!document.documentElement.dataset.pronto) return; clearInterval(t); console.log('pronto');
      const g = window.__gioco; g.input.lock = () => {}; document.querySelector('#play').click();
      const z0 = g.player.pos.z, x0 = g.player.pos.x; g.input.hold('KeyW', true); g.advance(2); g.input.hold('KeyW', false); g.draw();
      const d = g.renderer.getContext(), i = d.getExtension('WEBGL_debug_renderer_info');
      ok({ ok: true, passi: Math.hypot(g.player.pos.x - x0, g.player.pos.z - z0), gpu: i ? d.getParameter(i.UNMASKED_RENDERER_WEBGL) : '?', triangoli: g.renderer.info.render.triangles });
    }, 300); })`);
    if (r.passi < 1) return fail(`il personaggio non si muove (${r.passi})`);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, 'collaudo.png'), image.toPNG());
    fs.writeFileSync(path.join(out, 'collaudo.json'), JSON.stringify(r));
    console.log('COLLAUDO OK', JSON.stringify(r));
    app.exit(0);
  } catch (e) { fail(String(e)); }
}

app.whenReady().then(() => {
  protocol.handle('app', handle);
  aggiornamenti.registra();
  session.defaultSession.setPermissionRequestHandler((_w, p, done) => done(p === 'pointerLock' || p === 'fullscreen'));
  // garanzia: la pagina del gioco non esce mai in rete; solo «Aggiorna» contatta GitHub, da una sessione separata
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (_d, done) => done({ cancel: true }));
  const win = new BrowserWindow({
    width: 1440, height: 860, minWidth: 900, minHeight: 600, backgroundColor: '#0e1a22', title: '091-HUSTLE', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.cjs'), backgroundThrottling: !smoke },
  });
  win.removeMenu?.();
  win.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && i.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith('https://')) shell.openExternal(url); return { action: 'deny' }; });
  if (smoke) win.webContents.on('console-message', (e) => console.log('[pagina]', e.message));
  win.loadURL('app://gioco/index.html');
  if (smoke) win.webContents.once('did-finish-load', () => selfTest(win));
});
app.on('window-all-closed', () => app.quit());
