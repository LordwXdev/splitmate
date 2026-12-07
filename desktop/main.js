// SplitMate desktop (Electron main process).
// It opens the same web client, and handles everything that needs the local computer:
// the log file, CSV import, report export, backups and notifications.
// The web page reaches these only through the IPC channels below (see preload.js).
const { app, BrowserWindow, ipcMain, dialog, Notification } = require('electron');
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.PORT) || 3000;
let serverUrl = `http://localhost:${PORT}`;
let win = null;

// ---------- files in the app's user data folder ----------
const userData = () => app.getPath('userData');
const LOG_FILE = () => path.join(userData(), 'splitmate-log.txt');
const SETTINGS_FILE = () => path.join(userData(), 'settings.json');

function readSettings() {
  try { return JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8')); } catch { return {}; }
}
function writeSettings(patch) {
  fs.mkdirSync(userData(), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE(), JSON.stringify({ ...readSettings(), ...patch }, null, 2));
}

// "2026-11-25T09:10:44+08:00"
function localISO(d = new Date()) {
  const off = -d.getTimezoneOffset();
  const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const local = new Date(d.getTime() + off * 60000).toISOString().slice(0, 19);
  return `${local}${off >= 0 ? '+' : '-'}${pad(off / 60)}:${pad(off % 60)}`;
}
const stamp = () => localISO().slice(0, 19).replace('T', '-').replace(/:/g, '');

// One tab-separated line per action
function writeLog(entry) {
  const { user = 'anonymous', action = 'UNKNOWN', ...rest } = entry || {};
  const clean = (v) => String(v).replace(/[\t\r\n]+/g, ' ');
  const parts = [localISO(), `user=${clean(user)}`, `action=${clean(action)}`];
  for (const [k, v] of Object.entries(rest)) if (v !== undefined && v !== null && v !== '') parts.push(`${k}=${clean(v)}`);
  fs.mkdirSync(userData(), { recursive: true });
  fs.appendFileSync(LOG_FILE(), parts.join('\t') + '\n');
}

// ---------- log ----------
ipcMain.on('log:write', (e, entry) => { try { writeLog(entry); } catch (err) { console.error(err); } });

ipcMain.handle('log:read', () => {
  const file = LOG_FILE();
  return { file, text: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '' };
});

ipcMain.handle('log:clear', () => {
  fs.mkdirSync(userData(), { recursive: true });
  fs.writeFileSync(LOG_FILE(), '');
  return { cleared: true };
});

// ---------- CSV import ----------
function parseCsvLine(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

function parseBankCsv(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { rows: [], badLines: 0 };
  let cols = { date: 0, description: 1, amount: 2, category: 3 };
  const head = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  if (head.includes('date') && head.includes('amount')) {
    cols = { date: head.indexOf('date'), description: head.indexOf('description'), amount: head.indexOf('amount'), category: head.indexOf('category') };
    lines.shift();
  }
  const rows = []; let badLines = 0;
  for (const line of lines) {
    const f = parseCsvLine(line);
    const date = (f[cols.date] || '').replace(/\//g, '-').replace(/^(\d{4})-(\d)-/, '$1-0$2-').replace(/-(\d)$/, '-0$1');
    const amount = Math.round(Math.abs(parseFloat((f[cols.amount] || '').replace(/[^0-9.\-]/g, ''))));
    const description = (f[cols.description] || '').slice(0, 80);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !amount || !description) { badLines++; continue; }
    const row = { date, description, amount };
    if (cols.category >= 0 && f[cols.category]) row.category = f[cols.category];
    rows.push(row);
  }
  return { rows, badLines };
}

ipcMain.handle('csv:import', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose a bank CSV file',
    properties: ['openFile'],
    filters: [{ name: 'CSV files', extensions: ['csv'] }, { name: 'All files', extensions: ['*'] }],
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  try {
    const parsed = parseBankCsv(fs.readFileSync(r.filePaths[0], 'utf8'));
    return { fileName: path.basename(r.filePaths[0]), ...parsed };
  } catch (err) {
    return { error: 'Could not read this file: ' + err.message };
  }
});

// ---------- report export ----------
const money = (n) => 'NT$ ' + Math.abs(n).toLocaleString('en-US');
const csvCell = (v) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const htmlEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function reportCsv({ groupName, monthLabel, report, balances }) {
  const L = [];
  const row = (...cells) => L.push(cells.map(csvCell).join(','));
  row('SplitMate monthly report'); row('Group', groupName); row('Month', monthLabel); row('Total spent (TWD)', report.total); row();
  row('Date', 'Description', 'Category', 'Paid by', 'Amount (TWD)', 'Split between');
  for (const e of report.expenses) row(e.date, e.description, e.category, e.paidBy.name, e.amount, e.shares.map((s) => `${s.name} ${s.amount}`).join('; '));
  row(); row('Category', 'Total (TWD)');
  for (const c of report.byCategory) row(c.category, c.total);
  row(); row('Person', 'Paid this month', 'Share this month');
  for (const m of report.byMember) row(m.name, m.paid, m.share);
  row(); row('Current balances', 'Paid', 'Share', 'Balance');
  for (const b of balances.balances) row(b.name, b.paid, b.share, b.net);
  row(); row('To settle up', 'Pays', 'Amount (TWD)');
  for (const s of balances.settlements) row(s.from.name, s.to.name, s.amount);
  return '﻿' + L.join('\r\n') + '\r\n';
}

function reportHtml({ groupName, monthLabel, report, balances, by }) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    body { font: 11pt/1.45 "Segoe UI", system-ui, sans-serif; color: #18202e; margin: 0; }
    h1 { font-size: 22pt; margin: 0 0 2pt; letter-spacing: -0.02em; }
    h2 { font-size: 12.5pt; margin: 22pt 0 6pt; }
    .sub { color: #6b7587; margin-bottom: 18pt; }
    .total { font-size: 26pt; font-weight: 700; letter-spacing: -0.02em; }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; font-weight: 600; color: #6b7587; font-size: 9.5pt; border-bottom: 1px solid #cdd3db; padding: 4pt 0; }
    td { border-bottom: 1px solid #e2e6eb; padding: 5pt 0; }
    .r { text-align: right; } .owe { color: #c8324e; } .owed { color: #127a55; }
    footer { margin-top: 26pt; color: #6b7587; font-size: 9pt; }
  </style></head><body>
    <h1>${htmlEsc(groupName)}</h1>
    <div class="sub">Monthly report for ${htmlEsc(monthLabel)}</div>
    <div>Spent this month</div><div class="total">${money(report.total)}</div>
    <h2>Expenses</h2>
    ${report.expenses.length ? `<table><tr><th>Date</th><th>Description</th><th>Category</th><th>Paid by</th><th class="r">Amount</th></tr>
      ${report.expenses.map((e) => `<tr><td>${e.date}</td><td>${htmlEsc(e.description)}</td><td>${htmlEsc(e.category)}</td><td>${htmlEsc(e.paidBy.name)}</td><td class="r">${money(e.amount)}</td></tr>`).join('')}</table>` : '<p>No expenses this month.</p>'}
    <h2>By category</h2>
    <table><tr><th>Category</th><th class="r">Total</th></tr>${report.byCategory.map((c) => `<tr><td>${htmlEsc(c.category)}</td><td class="r">${money(c.total)}</td></tr>`).join('')}</table>
    <h2>By person this month</h2>
    <table><tr><th>Person</th><th class="r">Paid</th><th class="r">Share</th></tr>${report.byMember.map((m) => `<tr><td>${htmlEsc(m.name)}</td><td class="r">${money(m.paid)}</td><td class="r">${money(m.share)}</td></tr>`).join('')}</table>
    <h2>Current balances</h2>
    <table><tr><th>Person</th><th class="r">Balance</th></tr>${balances.balances.map((b) => `<tr><td>${htmlEsc(b.name)}</td><td class="r ${b.net < 0 ? 'owe' : b.net > 0 ? 'owed' : ''}">${b.net < 0 ? 'owes ' : b.net > 0 ? 'is owed ' : ''}${b.net ? money(b.net) : 'even'}</td></tr>`).join('')}</table>
    ${balances.settlements.length ? `<h2>To settle up</h2><table>${balances.settlements.map((s) => `<tr><td>${htmlEsc(s.from.name)} pays ${htmlEsc(s.to.name)}</td><td class="r">${money(s.amount)}</td></tr>`).join('')}</table>` : ''}
    <footer>Made with SplitMate on ${localISO().slice(0, 10)} by ${htmlEsc(by)}</footer>
  </body></html>`;
}

ipcMain.handle('report:export', async (e, payload) => {
  const pdf = payload.format === 'pdf';
  const base = `${payload.groupName} ${payload.monthLabel}`.replace(/[^\p{L}\p{N} _-]/gu, '').trim();
  const r = await dialog.showSaveDialog(win, {
    title: 'Save monthly report',
    defaultPath: path.join(app.getPath('documents'), `${base}.${pdf ? 'pdf' : 'csv'}`),
    filters: pdf ? [{ name: 'PDF', extensions: ['pdf'] }] : [{ name: 'CSV', extensions: ['csv'] }],
  });
  if (r.canceled || !r.filePath) return { saved: false };
  try {
    if (!pdf) {
      fs.writeFileSync(r.filePath, reportCsv(payload), 'utf8');
    } else {
      // Render the report in a hidden window, then print it to PDF
      const hidden = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
      await hidden.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(reportHtml(payload)));
      const data = await hidden.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 } });
      hidden.destroy();
      fs.writeFileSync(r.filePath, data);
    }
    return { saved: true, path: r.filePath };
  } catch (err) {
    return { error: 'Could not save the report: ' + err.message };
  }
});

// ---------- backup ----------
const backupName = (auto = false) => `splitmate-${auto ? 'autobackup' : 'backup'}-${stamp()}.json`;

ipcMain.handle('backup:save', async (e, data) => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose a folder for the backup',
    defaultPath: readSettings().backupFolder || app.getPath('documents'),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (r.canceled || !r.filePaths[0]) return { saved: false };
  const file = path.join(r.filePaths[0], backupName());
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  writeSettings({ backupFolder: r.filePaths[0] });
  return { saved: true, path: file };
});

ipcMain.handle('backup:open', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Open a SplitMate backup',
    defaultPath: readSettings().backupFolder || app.getPath('documents'),
    properties: ['openFile'],
    filters: [{ name: 'SplitMate backup', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  try {
    const data = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    if (data.app !== 'SplitMate' || !Array.isArray(data.groups)) return { error: 'This is not a SplitMate backup file' };
    return { fileName: path.basename(r.filePaths[0]), data };
  } catch {
    return { error: 'This file could not be read as a backup' };
  }
});

// ---------- notifications ----------
ipcMain.on('notify:show', (e, { title, body }) => {
  if (Notification.isSupported()) new Notification({ title: String(title), body: String(body) }).show();
});

// ---------- server ----------
async function serverIsUp(url) {
  try {
    const r = await fetch(url + '/api/health');
    const j = await r.json();
    return j.ok && j.data.app === 'splitmate';
  } catch { return false; }
}

async function ensureServer() {
  if (await serverIsUp(serverUrl)) return; // a server is already running (npm start)
  const { startServer } = require('../src/start');
  try {
    await startServer(PORT);
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    await startServer(PORT + 1); // port taken by another program
    serverUrl = `http://localhost:${PORT + 1}`;
  }
}

// ---------- window ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 840, minWidth: 900, minHeight: 600,
    title: 'SplitMate', backgroundColor: '#edf0f3', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  win.loadURL(serverUrl);

  // Automatic backup when the app closes: ask the page for the data, then save it
  let closing = false;
  win.on('close', (e) => {
    if (closing) return;
    e.preventDefault();
    closing = true;
    const done = () => { if (!win.isDestroyed()) win.destroy(); };
    const timer = setTimeout(done, 5000);
    ipcMain.once('backup:auto', (ev, data) => {
      clearTimeout(timer);
      if (data) {
        try {
          const folder = readSettings().backupFolder || path.join(userData(), 'backups');
          fs.mkdirSync(folder, { recursive: true });
          const file = path.join(folder, backupName(true));
          fs.writeFileSync(file, JSON.stringify(data, null, 2));
          writeLog({ user: data.user?.email, action: 'BACKUP', mode: 'auto', groups: data.groups.length, file });
        } catch (err) { console.error('Auto backup failed', err); }
      }
      done();
    });
    win.webContents.send('backup:request');
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.setAppUserModelId('com.ndhusurvivors.splitmate'); // needed for notifications on Windows
  app.whenReady().then(async () => {
    try {
      await ensureServer();
    } catch (err) {
      dialog.showErrorBox('SplitMate', 'The server could not start: ' + err.message);
      app.quit();
      return;
    }
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
