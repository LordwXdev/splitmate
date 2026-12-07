// Preload: gives the web page a small, safe API (window.splitmate).
// The page can only use these functions. It never gets Node.js or direct file access.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('splitmate', {
  isDesktop: true,
  log: {
    write: (entry) => ipcRenderer.send('log:write', entry),   // add one line to splitmate-log.txt
    read: () => ipcRenderer.invoke('log:read'),                // { file, text }
    clear: () => ipcRenderer.invoke('log:clear'),
  },
  csv: {
    import: () => ipcRenderer.invoke('csv:import'),            // native file picker, returns parsed rows
  },
  report: {
    export: (payload) => ipcRenderer.invoke('report:export', payload), // native Save dialog, .csv or .pdf
  },
  backup: {
    save: (data) => ipcRenderer.invoke('backup:save', data),   // pick a folder, write .json
    open: () => ipcRenderer.invoke('backup:open'),             // pick a .json, read it back
    autoReply: (data) => ipcRenderer.send('backup:auto', data),
  },
  notify: (title, body) => ipcRenderer.send('notify:show', { title, body }),
  onBackupRequest: (fn) => ipcRenderer.on('backup:request', () => fn()),
});
