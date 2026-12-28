// Aggiornamento su richiesta dalle release di GitHub. Parte solo quando chi gioca preme «Aggiorna».
const { app, ipcMain, session, shell } = require('electron');
const { piuRecente } = require('./versione.cjs');

const PAGINA = 'https://github.com/nathansalvade/091-hustle/releases/latest';
// Su macOS l'installazione automatica richiede un certificato Apple a pagamento: li' si apre la pagina.
const automatico = () => app.isPackaged && process.platform === 'win32';

let aggiornatore;
function updater() {
  if (aggiornatore) return aggiornatore;
  // electron-updater scarica solo i blocchi cambiati e ne verifica l'impronta SHA-512 pubblicata nella release
  aggiornatore = require('electron-updater').autoUpdater;
  aggiornatore.autoDownload = false;
  aggiornatore.autoInstallOnAppQuit = false;
  aggiornatore.on('error', (e) => console.error('Aggiornamento:', e.message));
  return aggiornatore;
}

async function controlla() {
  const r = await session.fromPartition('electron-updater', { cache: false }).fetch(PAGINA, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`GitHub risponde ${r.status}`);
  const tag = (await r.json()).tag_name;
  if (!/^v?\d+\.\d+\.\d+$/.test(tag)) throw new Error(`Versione inattesa: ${tag}`);
  return { nuova: piuRecente(tag, app.getVersion()) ? tag.replace(/^v/, '') : null, automatico: automatico() };
}

async function scarica(e) {
  const u = updater(), avanza = (p) => { if (!e.sender.isDestroyed()) e.sender.send('aggiorna:avanzamento', p.percent); };
  u.on('download-progress', avanza);
  try {
    const r = await u.checkForUpdates();
    if (!r?.isUpdateAvailable) throw new Error('Nessun pacchetto adatto nella release');
    await u.downloadUpdate();
  } finally { u.off('download-progress', avanza); }
}

function registra() {
  const gestisci = (nome, f) => ipcMain.handle(`aggiorna:${nome}`, (e) => {
    if (!e.senderFrame?.url.startsWith('app://gioco/')) throw new Error('Richiesta non ammessa');
    return f(e);
  });
  gestisci('controlla', controlla);
  gestisci('scarica', scarica);
  // installa in silenzio nella stessa cartella e riapre il gioco
  gestisci('installa', () => { setImmediate(() => updater().quitAndInstall(true, true)); });
  gestisci('pagina', () => shell.openExternal(PAGINA));
}
module.exports = { registra };
