// KHR Production — Windows / PC desktop app (Electron wrapper around the same app)
// v8: upar ki patti app ke rang mein (Discord jaisi), aur window band karne par app tray mein
//     chalti rehti hai taake messages / deadlines ke notifications aate rahein.
const { app, BrowserWindow, shell, Menu, Tray, nativeImage, ipcMain, session, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');

// v20.6: Maximum crispness (High-DPI / 4K) + smooth GPU-accelerated 60+ FPS
app.commandLine.appendSwitch('high-dpi-support', '1');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
// v23: smooth 90+ FPS — GPU blocklist wale PC par bhi GPU use ho, aur Windows ka window-occlusion throttling band
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

const ICON = path.join(__dirname, '..', 'build-resources', 'icon.png');
const BAR = {
  dark: { color: '#0B1124', symbolColor: '#E8EBF4', bg: '#090C24' },
  light: { color: '#FFFFFF', symbolColor: '#121A2E', bg: '#F2F4FA' }
};
const settingsFile = () => path.join(app.getPath('userData'), 'khr-settings.json');
function readSettings() {
  try { return { autostart: true, dark: true, toldTray: false, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; }
  catch { return { autostart: true, dark: true, toldTray: false }; }
}
function writeSettings(s) { try { fs.writeFileSync(settingsFile(), JSON.stringify(s)); } catch { /* koi baat nahi */ } }

let win = null;
let tray = null;
let quitting = false;
let settings = null;

function showWindow() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function createWindow(startHidden) {
  // v23: glass / custom background mein patti ka aakhri rang yaad rehta hai — app khulte hi wahi (safed jhalak nahi)
  const sb = settings.bar;
  const t = sb && /^#[0-9a-f]{6}$/i.test(sb.color)
    ? { color: sb.color, symbolColor: sb.dark ? '#E8EBF4' : '#121A2E', bg: sb.color }
    : (settings.dark ? BAR.dark : BAR.light);
  win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 380,
    minHeight: 600,
    show: false,
    title: 'KHR Production',
    backgroundColor: t.bg,
    icon: ICON,
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: t.color, symbolColor: t.symbolColor, height: 32 },
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
      backgroundThrottling: false, // window chhupi ho tab bhi timers / deadline alerts chalte rahein
      autoplayPolicy: 'no-user-gesture-required' // music player
    }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.once('ready-to-show', () => { if (!startHidden) win.show(); });
  // Bahar ke links normal browser mein khulein
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
  // X dabane par app band nahi hoti, tray (ghadi ke paas) mein chali jati hai
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!settings.toldTray && tray) {
      settings.toldTray = true;
      writeSettings(settings);
      try { tray.displayBalloon({ iconType: 'info', title: 'KHR Production chal rahi hai', content: 'Notifications aate rahenge. Poori tarah band karne ke liye tray icon par right-click > Band karein.' }); } catch { /* purana Windows */ }
    }
  });
  win.on('focus', () => win.flashFrame(false));
  win.on('session-end', () => { quitting = true; }); // Windows shutdown ko na roke
}

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('KHR Production');
  const menu = () => Menu.buildFromTemplate([
    { label: 'KHR Production kholein', click: showWindow },
    { type: 'separator' },
    {
      label: 'Computer on hote hi chalayein',
      type: 'checkbox',
      checked: settings.autostart,
      click: (item) => { settings.autostart = item.checked; writeSettings(settings); applyAutostart(); }
    },
    { type: 'separator' },
    { label: 'Band karein (notifications bhi band)', click: () => { quitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(menu());
  tray.on('click', showWindow);
}

function applyAutostart() {
  if (!app.isPackaged) return;
  try { app.setLoginItemSettings({ openAtLogin: !!settings.autostart, args: ['--hidden'] }); } catch { /* koi baat nahi */ }
}

// app ke andar se: theme badla -> upar ki patti ka rang; notification -> taskbar par chamak; tap -> window kholo
ipcMain.on('khr-theme', (_e, dark) => {
  lastBar = '';
  settings.dark = !!dark;
  delete settings.bar;
  writeSettings(settings);
  const t = dark ? BAR.dark : BAR.light;
  if (!win) return;
  try { win.setTitleBarOverlay({ color: t.color, symbolColor: t.symbolColor, height: 32 }); } catch { /* purana Windows */ }
  win.setBackgroundColor(t.bg);
});
let lastBar = '';
ipcMain.on('khr-bar', (_e, o) => {
  if (!win || !o || !/^#[0-9a-f]{6}$/i.test(o.color)) return;
  // v15: wahi rang dobara aaye to patti ko na chhuo (Windows par chamak / flicker)
  const key = o.color + (o.dark ? 'd' : 'l');
  if (key === lastBar) return;
  lastBar = key;
  settings.dark = !!o.dark;
  settings.bar = { color: o.color, dark: !!o.dark };
  writeSettings(settings);
  try { win.setTitleBarOverlay({ color: o.color, symbolColor: o.dark ? '#E8EBF4' : '#121A2E', height: 32 }); } catch { /* purana Windows */ }
  try { win.setBackgroundColor(o.color); } catch { /* koi baat nahi */ }
});
// v16: Pixeldrain par audio upload (Node se — browser ki CORS rukawat nahi), progress app ko bhejte hain
const https = require('https');
const pdReqs = new Map();
ipcMain.handle('khr-pd-upload', (e, o) => new Promise((resolve) => {
  const body = Buffer.from(o.bytes);
  const name = String(o.name || 'audio.mp3').slice(0, 180);
  const req = https.request({
    method: 'PUT',
    hostname: 'pixeldrain.com',
    path: '/api/file/' + encodeURIComponent(name),
    headers: {
      Authorization: 'Basic ' + Buffer.from(':' + String(o.key || '')).toString('base64'),
      'Content-Type': o.type || 'application/octet-stream',
      'Content-Length': body.length,
      'User-Agent': 'KHR-Production/1.0 (Windows)'
    }
  }, (res) => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { text += c; });
    res.on('end', () => { pdReqs.delete(o.id); resolve({ status: res.statusCode || 0, text }); });
  });
  pdReqs.set(o.id, req);
  req.on('error', (err) => { pdReqs.delete(o.id); resolve({ status: 0, text: String(err && err.message || err) }); });
  const CH = 256 * 1024;
  let off = 0;
  let last = -1;
  const pump = () => {
    while (off < body.length) {
      const chunk = body.subarray(off, off + CH);
      off += chunk.length;
      const pct = Math.round((off / body.length) * 100);
      if (pct !== last) { last = pct; try { e.sender.send('khr-pd-progress', { id: o.id, pct }); } catch { /* window band */ } }
      if (!req.write(chunk)) { req.once('drain', pump); return; }
    }
    req.end();
  };
  pump();
}));
ipcMain.on('khr-pd-cancel', (_e, id) => { const r = pdReqs.get(id); if (r) { r.destroy(new Error('Upload cancel ho gaya')); pdReqs.delete(id); } });
ipcMain.handle('khr-fetch-bytes', async (_e, url) => {
  if (!/^https:\/\/((files\.)?catbox\.moe|pixeldrain\.com|(i\.)?ibb\.co)\//i.test(String(url))) throw new Error('not allowed');
  const r = await fetch(url, { headers: { 'User-Agent': 'KHR-Production/1.0 (Windows)' } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return { type: r.headers.get('content-type') || 'audio/mpeg', bytes: Buffer.from(await r.arrayBuffer()) };
});

// v25: Media disk cache — jo image / file ek dafa aa gayi wo app ke folder mein save (PC restart ke baad bhi, offline bhi).
// Pehle app ki exe wale folder mein "KHR-Cache"; wahan likhne ki ijazat na ho (jaise Program Files) to AppData mein.
const crypto = require('crypto');
let _cdir = null;
function cacheDir() {
  if (_cdir) return _cdir;
  const cands = [path.join(path.dirname(process.execPath), 'KHR-Cache'), path.join(app.getPath('userData'), 'KHR-Cache')];
  for (const c of cands) {
    try {
      fs.mkdirSync(c, { recursive: true });
      const t = path.join(c, '.w');
      fs.writeFileSync(t, '1');
      fs.unlinkSync(t);
      return (_cdir = c);
    } catch { /* agla */ }
  }
  return null;
}
const ckey = (url) => crypto.createHash('sha1').update(String(url)).digest('hex');
const CACHE_MAX = 3 * 1024 * 1024 * 1024;
let cachePuts = 0;
function cacheWrite(url, bytes, type) {
  const d = cacheDir();
  if (!d || !bytes || !bytes.length || bytes.length > 500 * 1024 * 1024) return false;
  const k = ckey(url);
  fs.writeFileSync(path.join(d, k + '.bin'), bytes);
  fs.writeFileSync(path.join(d, k + '.json'), JSON.stringify({ url: String(url), type: type || 'application/octet-stream', size: bytes.length }));
  if (++cachePuts % 25 === 0) cacheEvict();
  return true;
}
function cacheEvict() {
  const d = cacheDir();
  if (!d) return;
  try {
    const items = fs.readdirSync(d).filter((f) => f.endsWith('.bin')).map((f) => { const st = fs.statSync(path.join(d, f)); return { f, size: st.size, at: st.mtimeMs }; });
    let total = items.reduce((a, b) => a + b.size, 0);
    if (total <= CACHE_MAX) return;
    items.sort((a, b) => a.at - b.at);
    for (const it of items) {
      if (total <= CACHE_MAX * 0.85) break;
      try { fs.unlinkSync(path.join(d, it.f)); fs.unlinkSync(path.join(d, it.f.replace(/\.bin$/, '.json'))); } catch { /* koi baat nahi */ }
      total -= it.size;
    }
  } catch { /* koi baat nahi */ }
}
ipcMain.handle('khr-cache-get', (_e, url) => {
  const d = cacheDir();
  if (!d) return null;
  try {
    const k = ckey(url);
    const bin = path.join(d, k + '.bin');
    const meta = JSON.parse(fs.readFileSync(path.join(d, k + '.json'), 'utf8'));
    const bytes = fs.readFileSync(bin);
    const now = new Date();
    fs.utimesSync(bin, now, now); // istemal hui: eviction mein peechhe
    return { type: meta.type, bytes };
  } catch { return null; }
});
ipcMain.handle('khr-cache-put', (_e, url, bytes, type) => { try { return cacheWrite(url, Buffer.from(bytes), type); } catch { return false; } });
// Main process khud download kar ke save karta hai (CORS ka masla nahi); pehle se ho to dobara nahi
ipcMain.handle('khr-cache-fetch', async (_e, url) => {
  if (!/^https:\/\//i.test(String(url))) return false;
  const d = cacheDir();
  if (!d) return false;
  const k = ckey(url);
  if (fs.existsSync(path.join(d, k + '.bin'))) return true;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'KHR-Production/1.0 (Windows)' } });
    if (!r.ok) return false;
    return cacheWrite(url, Buffer.from(await r.arrayBuffer()), r.headers.get('content-type') || '');
  } catch { return false; }
});
ipcMain.handle('khr-cache-info', () => {
  const d = cacheDir();
  if (!d) return { dir: '', bytes: 0, count: 0 };
  try {
    const bins = fs.readdirSync(d).filter((f) => f.endsWith('.bin'));
    return { dir: d, bytes: bins.reduce((a, f) => a + fs.statSync(path.join(d, f)).size, 0), count: bins.length };
  } catch { return { dir: d, bytes: 0, count: 0 }; }
});
ipcMain.handle('khr-cache-clear', () => {
  const d = cacheDir();
  if (!d) return false;
  try { for (const f of fs.readdirSync(d)) if (/\.(bin|json)$/.test(f)) fs.unlinkSync(path.join(d, f)); } catch { /* koi baat nahi */ }
  return true;
});
ipcMain.on('khr-attention', () => { if (win && !win.isFocused()) win.flashFrame(true); });
ipcMain.on('khr-show', showWindow);

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setAppUserModelId('com.khr.production'); // Windows notifications ke liye zaroori
  app.on('second-instance', showWindow);
  app.on('before-quit', () => { quitting = true; });
  app.whenReady().then(() => {
    // v11/v16: Catbox / Pixeldrain (music) aur Gemini (voiceover) — browser ki CORS rukawat ke baghair
    session.defaultSession.webRequest.onHeadersReceived({ urls: ['https://catbox.moe/*', 'https://*.catbox.moe/*', 'https://pixeldrain.com/*', 'https://generativelanguage.googleapis.com/*'] }, (det, cb) => {
      const h = { ...det.responseHeaders };
      for (const k of Object.keys(h)) if (k.toLowerCase().startsWith('access-control-')) delete h[k];
      h['Access-Control-Allow-Origin'] = ['*'];
      h['Access-Control-Allow-Headers'] = ['*'];
      h['Access-Control-Allow-Methods'] = ['GET, POST, OPTIONS'];
      cb({ responseHeaders: h });
    });
    // v9 music: YouTube player ko "Referer" chahiye (file:// se khulne wali app ke paas nahi hota)
    session.defaultSession.webRequest.onBeforeSendHeaders(
      { urls: ['https://*.youtube.com/*', 'https://*.youtube-nocookie.com/*', 'https://*.googlevideo.com/*', 'https://*.ytimg.com/*'] },
      (details, cb) => {
        if (!details.requestHeaders.Referer) details.requestHeaders.Referer = 'https://khr-production.app/';
        cb({ requestHeaders: details.requestHeaders });
      }
    );
    settings = readSettings();
    applyAutostart();
    buildTray();
    createWindow(process.argv.includes('--hidden'));
    // v15: PC sleep se jaage / lock khule -> app ko batao (realtime dobara jode aur reh gaye messages le aaye)
    const wake = () => { try { win && win.webContents.executeJavaScript("window.dispatchEvent(new Event('online'))"); } catch { /* koi baat nahi */ } };
    try { powerMonitor.on('resume', wake); powerMonitor.on('unlock-screen', wake); } catch { /* purana Electron */ }
  });
  app.on('window-all-closed', () => { /* tray mein chalti rahe */ });
}
