const { app, BrowserWindow, Menu, ipcMain, screen, globalShortcut, net, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { createLicence } = require('./licence');

// Gumroad product_id of "LED Scroller Pro", from the License key block in Gumroad.
// Not a secret. If empty, Activate says Pro is not set up.
const GUMROAD_PRODUCT_ID = 'kNCIyVqm5o51NmTyuP-FPw==';

let control = null;   // the settings window
let strip = null;     // the LED strip that floats on top of everything
let topTimer = null;
let settings = {};
let signOn = true;    // false outside the sign hours (Pro schedule)

const web = {
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  preload: path.join(__dirname, 'preload.js')
};

function defaultDisplay() {
  const primary = screen.getPrimaryDisplay();
  // If a TV is connected in "Extend" mode, prefer it
  return screen.getAllDisplays().find(d => d.id !== primary.id) || primary;
}

function pickDisplay(s) {
  return screen.getAllDisplays().find(d => d.id === s.display) || defaultDisplay();
}

function effectivePos(s) {
  // Side strips are a Pro feature
  if (!s._pro && (s.pos === 'left' || s.pos === 'right')) return 'bottom';
  return s.pos || 'bottom';
}

function stripBounds(s) {
  const b = pickDisplay(s).bounds;
  const pos = effectivePos(s);
  const pct = (s.strip || 15) / 100;
  if (pos === 'full') return { x: b.x, y: b.y, width: b.width, height: b.height };
  if (pos === 'left' || pos === 'right') {
    const w = Math.max(40, Math.round(b.width * pct));
    return { x: pos === 'left' ? b.x : b.x + b.width - w, y: b.y, width: w, height: b.height };
  }
  const h = Math.max(40, Math.round(b.height * pct));
  return { x: b.x, y: pos === 'top' ? b.y : b.y + b.height - h, width: b.width, height: h };
}

function sendState() {
  if (control && !control.isDestroyed()) control.webContents.send('state', !!strip);
}

function applyVisibility() {
  if (!strip || strip.isDestroyed()) return;
  if (signOn) { if (!strip.isVisible()) strip.showInactive(); }
  else if (strip.isVisible()) strip.hide();
}

function startStrip(s) {
  if (s) settings = s;
  const bounds = stripBounds(settings);
  if (strip) {
    strip.setBounds(bounds);
    strip.webContents.send('settings', settings);
    return;
  }
  strip = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,             // lets the "See-through" background show the slides behind
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,              // never takes the keyboard away from PowerPoint
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    show: false,
    title: 'LED Strip',
    webPreferences: web
  });
  strip.setAlwaysOnTop(true, 'screen-saver');
  strip.setIgnoreMouseEvents(true); // clicks pass through to whatever is underneath
  strip.setMenu(null);
  strip.loadFile(path.join(__dirname, 'index.html'), { query: { mode: 'strip' } });
  strip.once('ready-to-show', () => {
    strip.setBounds(bounds);
    strip.webContents.send('settings', settings);
    applyVisibility();
  });
  strip.on('closed', () => {
    strip = null;
    clearInterval(topTimer);
    sendState();
  });
  // Keep the strip above slideshows that start after it
  clearInterval(topTimer);
  topTimer = setInterval(() => {
    if (strip && !strip.isDestroyed() && strip.isVisible()) { strip.setAlwaysOnTop(true, 'screen-saver'); strip.moveTop(); }
  }, 1500);
  sendState();
}

function stopStrip() {
  if (strip && !strip.isDestroyed()) strip.close();
}

function createControl() {
  control = new BrowserWindow({
    width: 1040,
    height: 860,
    title: 'LED Scroller',
    backgroundColor: '#111111',
    autoHideMenuBar: true,
    webPreferences: web
  });
  control.setMenu(null);
  control.loadFile(path.join(__dirname, 'index.html'));
  control.webContents.on('will-navigate', e => e.preventDefault());
  control.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  control.on('closed', () => { control = null; app.quit(); });
}

// ---------- Pro licence (cached under %APPDATA%\LED Scroller, encrypted with DPAPI) ----------
let licence = null;
function setupLicence() {
  const file = path.join(app.getPath('userData'), 'licence.dat');
  licence = createLicence({
    productId: GUMROAD_PRODUCT_ID,
    fetch: (url, init) => net.fetch(url, init),
    store: {
      read: () => (fs.existsSync(file) ? fs.readFileSync(file) : null),
      write: buf => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = file + '.tmp';
        fs.writeFileSync(tmp, buf);
        fs.renameSync(tmp, file);
      }
    },
    crypt: {
      encrypt: str => (safeStorage.isEncryptionAvailable()
        ? Buffer.concat([Buffer.from('E1'), safeStorage.encryptString(str)])
        : Buffer.from('P1' + Buffer.from(str).toString('base64'))),
      decrypt: buf => {
        const tag = buf.subarray(0, 2).toString();
        if (tag === 'E1') return safeStorage.decryptString(buf.subarray(2));
        if (tag === 'P1') return Buffer.from(buf.subarray(2).toString(), 'base64').toString();
        throw new Error('unknown licence file');
      }
    }
  });
}
let activating = null;
ipcMain.handle('licence-status', () => licence.status());
ipcMain.handle('licence-activate', (e, key) => {
  // One request at a time: a double click must not spend two activations
  if (!activating) activating = licence.activate(String(key || '').slice(0, 200)).finally(() => { activating = null; });
  return activating;
});

ipcMain.handle('displays', () => {
  const primary = screen.getPrimaryDisplay();
  const def = defaultDisplay();
  return screen.getAllDisplays().map((d, i) => ({
    id: d.id,
    label: `Screen ${i + 1} (${d.size.width}×${d.size.height})${d.id === primary.id ? ' – main' : ''}`,
    isDefault: d.id === def.id
  }));
});
ipcMain.handle('start', (e, s) => startStrip(s));
ipcMain.handle('stop', () => stopStrip());
ipcMain.on('update', (e, s) => {
  settings = s;
  if (strip) { strip.setBounds(stripBounds(s)); strip.webContents.send('settings', s); }
});
ipcMain.on('pause', () => { if (strip) strip.webContents.send('pause'); });
ipcMain.on('sign', (e, on) => { signOn = !!on; applyVisibility(); });

// Only one copy of the app at a time
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (control) { if (control.isMinimized()) control.restore(); control.focus(); } });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    setupLicence();
    createControl();
    // Work even while PowerPoint has focus
    globalShortcut.register('CommandOrControl+Alt+L', () => (strip ? stopStrip() : startStrip()));
    globalShortcut.register('CommandOrControl+Alt+P', () => {
      if (strip) strip.webContents.send('pause');
      if (control) control.webContents.send('pause');
    });
    screen.on('display-removed', () => { if (strip) strip.setBounds(stripBounds(settings)); });
  });
}
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => app.quit());
