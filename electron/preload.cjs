const { contextBridge, ipcRenderer } = require('electron');

// Unico ponte fra la pagina e il sistema: i quattro passi dell'aggiornamento.
contextBridge.exposeInMainWorld('aggiornamenti', {
  controlla: () => ipcRenderer.invoke('aggiorna:controlla'),
  scarica: (avanzamento) => {
    const f = (_e, p) => avanzamento(p);
    ipcRenderer.on('aggiorna:avanzamento', f);
    return ipcRenderer.invoke('aggiorna:scarica').finally(() => ipcRenderer.off('aggiorna:avanzamento', f));
  },
  installa: () => ipcRenderer.invoke('aggiorna:installa'),
  apriPagina: () => ipcRenderer.invoke('aggiorna:pagina'),
});
