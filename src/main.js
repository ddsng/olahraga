const { app, BrowserWindow, ipcMain, session, shell } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const schedule = require('./schedule');

const PLAYER_PARTITION = 'persist:player';
const REFRESH_MS = 30 * 60 * 1000; // check for a new schedule every 30 minutes

// Extra filters for the ad/tracker hosts found on the sportsonline channel pages.
const CUSTOM_FILTERS = `
||sportsonline.website^
||whos.amung.us^
||histats.com^
||sstatic1.histats.com^
||aclib.net^
||acscdn.com^
||contuselegator.com^
||dtscout.com^
||crwdcntrl.net^
||xstats.st^
/lolo_*.js$script
##div[id^="html1"]
##div[id^="button1"]
`;

let win = null;
let blockedCount = 0;
let cache = { schedule: null, channels247: [], fetchedAt: 0, error: null };

const cacheFile = () => path.join(app.getPath('userData'), 'schedule-cache.json');

async function setupAdblock() {
  const ses = session.fromPartition(PLAYER_PARTITION);
  // Present as the plain Chrome build Electron is based on (drop the "Electron/x" and app tokens).
  ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|live-sports-player)\/\S+/g, ''));
  const customLines = CUSTOM_FILTERS.split('\n').map((l) => l.trim()).filter(Boolean);
  let blocker;
  try {
    const listCache = {
      path: path.join(app.getPath('userData'), 'adblock-engine.bin'),
      read: fs.readFile,
      write: fs.writeFile,
    };
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch, listCache);
    blocker.updateFromDiff({ added: customLines });
  } catch (err) {
    console.warn('Prebuilt adblock lists unavailable, using built-in filters only:', err.message);
    blocker = ElectronBlocker.parse(CUSTOM_FILTERS);
  }
  blocker.enableBlockingInSession(ses);
  blocker.on('request-blocked', () => {
    blockedCount++;
    win?.webContents.send('adblock:count', blockedCount);
  });
}

// Pop-ups and hijacking redirects are the main ad vector on these pages: kill them all.
function hardenGuest(contents) {
  contents.setWindowOpenHandler(() => {
    blockedCount++;
    win?.webContents.send('adblock:count', blockedCount);
    return { action: 'deny' };
  });
  const guard = (event, url) => {
    const allowed = contents.getURL();
    try {
      if (new URL(url).host === new URL(allowed).host) return;
    } catch { /* fall through and block */ }
    event.preventDefault();
    blockedCount++;
    win?.webContents.send('adblock:count', blockedCount);
  };
  contents.on('will-navigate', guard);
  contents.on('will-redirect', (event, url, isInPlace, isMainFrame) => {
    if (isMainFrame) guard(event, url);
  });
}

async function loadSchedule(force = false) {
  if (!force && cache.schedule && Date.now() - cache.fetchedAt < REFRESH_MS) return cache;
  try {
    const text = await schedule.fetchText(schedule.SOURCE);
    const parsed = schedule.parse(text);
    let channels247 = cache.channels247;
    if (parsed.channels247Url) {
      try { channels247 = schedule.parse247(await schedule.fetchText(parsed.channels247Url)); } catch { /* keep old */ }
    }
    cache = { schedule: parsed, channels247, fetchedAt: Date.now(), error: null };
    fs.writeFile(cacheFile(), JSON.stringify(cache)).catch(() => {});
  } catch (err) {
    cache.error = `Gagal mengambil jadwal: ${err.message}`;
    if (!cache.schedule) {
      try { cache = { ...JSON.parse(await fs.readFile(cacheFile(), 'utf8')), error: cache.error + ' (menampilkan cache)' }; } catch { /* no cache yet */ }
    }
  }
  return cache;
}

function scheduleAutoRefresh() {
  const push = async (force) => win?.webContents.send('schedule:update', await loadSchedule(force));
  setInterval(() => push(true), REFRESH_MS);
  // Also refresh right after local midnight, when the site publishes the new day.
  const armMidnight = () => {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 2);
    setTimeout(() => { push(true); armMidnight(); }, next - now);
  };
  armMidnight();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1400,
    height: 860,
    minWidth: 900,
    minHeight: 560,
    backgroundColor: '#0b0e14',
    title: 'Live Sports',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webviewTag: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'index.html'));
}

app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() === 'webview') hardenGuest(contents);
  // Never let a webview be attached with node integration or a foreign preload.
  contents.on('will-attach-webview', (_ev, webPreferences) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
  });
});

ipcMain.handle('schedule:get', (_e, force) => loadSchedule(force));
ipcMain.handle('adblock:count', () => blockedCount);
ipcMain.handle('open-external', (_e, url) => {
  if (/^https:\/\//.test(url)) shell.openExternal(url);
});

let adblockReady;
ipcMain.handle('adblock:ready', () => adblockReady);

app.whenReady().then(() => {
  // The player waits on this before loading any stream; the schedule UI does not.
  adblockReady = setupAdblock().then(() => true);
  createWindow();
  scheduleAutoRefresh();
});

app.on('window-all-closed', () => app.quit());
