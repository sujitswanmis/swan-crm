const {
  app,
  BrowserWindow,
  WebContentsView,
  shell,
  session,
  Tray,
  Menu,
  ipcMain,
  Notification,
  nativeImage,
  dialog,
  screen,
  safeStorage,
  powerMonitor,
  globalShortcut,
  desktopCapturer
} = require('electron');
const { randomUUID } = require('node:crypto');
const path = require('path');
const fs = require('fs');

// Set official application name and AppUserModelId for Windows Action Center
app.name = 'SPC Workspace';
if (process.platform === 'win32') {
  app.setAppUserModelId('com.supujacreations.workspace');
}

// Constants
const APP_VERSION = 'v3.2';
const PROTOCOL_SCHEME = 'spcworkspace';
const QUICK_FOCUS_ACCELERATOR = 'CommandOrControl+Shift+Space';
const TARGET_URL = process.env.CRM_DESKTOP_URL || 'https://app.supujacreations.com';
const TARGET_ORIGIN = URL.canParse(TARGET_URL) ? new URL(TARGET_URL).origin : '';
const START_HIDDEN = process.argv.includes('--hidden');
const ALLOW_DEVTOOLS = !app.isPackaged || process.env.SPC_DEBUG_DEVTOOLS === '1';
const IS_PORTABLE = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
const ALLOWED_PERMISSIONS = [
  'media',
  'geolocation',
  'notifications',
  'fullscreen',
  'audio-capture',
  'pointerLock',
  'clipboard-read',
  'clipboard-sanitized-write'
];
const SAFE_EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:']);
const FIND_BAR_WIDTH = 346;
const FIND_BAR_HEIGHT = 48;
const MAX_LOG_BYTES = 1024 * 1024; // 1 MB rotation cap

const supportsWindowsActivation = process.platform === 'win32' && typeof Notification.handleActivation === 'function';
const recentNotifications = new Map();
let pendingNotificationRoute = null;
let deliveringNotificationRoute = false;
let retryNotificationDelivery = false;

let mainWindow = null;
let findView = null;
let findBarOpen = false;
let findState = { query: '', matchCase: false, activeMatchOrdinal: 0, matches: 0 };
let tray = null;
let ses = null;
let isQuitting = false;
let quitFlushed = false;
let unreadBadgeCount = 0;
let hotkeyRegistered = false;
let autoUpdater = null;
let updaterStatus = { state: 'idle', version: null, message: '' };
let offlineRetryUrl = null;
let showFallbackTimer = null;
let resumeDebounceTimer = null;

// Rotating Diagnostic Logger (IST timestamps, never deletes logs)
function getLogsDir() {
  return path.join(app.getPath('userData'), 'logs');
}

function writeLog(level, message, extra = '') {
  try {
    const dir = getLogsDir();
    fs.mkdirSync(dir, { recursive: true });
    const logFile = path.join(dir, 'main.log');
    try {
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > MAX_LOG_BYTES) {
        const archiveFile = path.join(dir, 'main.log.1');
        try {
          if (fs.existsSync(archiveFile)) {
            const older = path.join(dir, `main-${Date.now()}.log`);
            fs.renameSync(archiveFile, older);
          }
        } catch {}
        fs.renameSync(logFile, archiveFile);
      }
    } catch {}
    const ts = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false });
    const suffix = extra ? ` | ${String(extra).replace(/\r?\n/g, ' ')}` : '';
    fs.appendFileSync(logFile, `[${ts} IST] [${level}] ${message}${suffix}\n`, 'utf8');
  } catch {}
}

process.on('uncaughtException', (err) => {
  writeLog('ERROR', 'uncaughtException', err?.stack || err?.message || String(err));
});
process.on('unhandledRejection', (reason) => {
  writeLog('ERROR', 'unhandledRejection', reason?.stack || reason?.message || String(reason));
});

// Icon Helpers (multi-res .ico on Windows + crisp PNG fallback)
function getAppIconPath() {
  const icoPath = path.join(__dirname, 'icon.ico');
  const pngPath = path.join(__dirname, 'icon.png');
  if (process.platform === 'win32' && fs.existsSync(icoPath)) return icoPath;
  return pngPath;
}

function getTrayImage() {
  try {
    const iconPath = getAppIconPath();
    const img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) {
      return process.platform === 'win32' ? img.resize({ width: 32, height: 32, quality: 'best' }) : img;
    }
  } catch {}
  return nativeImage.createFromPath(path.join(__dirname, 'icon.png'));
}

// Pure-JS 16x16 RGBA red notification overlay dot for Windows Taskbar (zero native deps)
function createBadgeOverlayImage() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);
  const cx = 7.5;
  const cy = 7.5;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - cy);
      const idx = (y * size + x) * 4;
      if (dist <= 5.6) {
        // Vibrant red (#ef4444) in BGRA byte order on Windows
        buf[idx] = 0x44;
        buf[idx + 1] = 0x44;
        buf[idx + 2] = 0xef;
        buf[idx + 3] = 0xff;
      } else if (dist <= 7.0) {
        // Crisp white outer ring for dark/light taskbar visibility
        buf[idx] = 0xff;
        buf[idx + 1] = 0xff;
        buf[idx + 2] = 0xff;
        buf[idx + 3] = dist <= 6.4 ? 0xff : Math.round((7.0 - dist) / 0.6 * 255);
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function updateBadge(count) {
  const normalized = Math.max(0, Math.min(999, Number(count) || 0));
  unreadBadgeCount = normalized;
  if (!mainWindow || mainWindow.isDestroyed() || process.platform !== 'win32') return;
  try {
    if (normalized > 0) {
      const overlay = createBadgeOverlayImage();
      mainWindow.setOverlayIcon(overlay, `${normalized} unread notification${normalized === 1 ? '' : 's'}`);
    } else {
      mainWindow.setOverlayIcon(null, '');
    }
  } catch (err) {
    writeLog('WARN', 'setOverlayIcon failed', err?.message);
  }
}

// Persistent Window State & User Preferences
function getStateFilePath() {
  try {
    return path.join(app.getPath('userData'), 'window-state.json');
  } catch {
    return path.join(__dirname, 'window-state.json');
  }
}

let windowState = {
  width: 1400,
  height: 860,
  isMaximized: false,
  zoomFactor: 1.0,
  notificationsMuted: false,
  openAtLogin: true,
  quickFocusHotkey: true,
  trayNoticeShown: false
};

try {
  const stateFile = getStateFilePath();
  if (fs.existsSync(stateFile)) {
    const raw = fs.readFileSync(stateFile, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      windowState = Object.assign(windowState, parsed);
    }
  }
} catch (err) {
  writeLog('WARN', 'Failed to read window-state.json, using defaults', err?.message);
}

let saveTimer = null;
function saveWindowStateSync() {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const isMax = mainWindow.isMaximized();
      if (!isMax) {
        const bounds = mainWindow.getBounds();
        windowState.x = bounds.x;
        windowState.y = bounds.y;
        windowState.width = bounds.width;
        windowState.height = bounds.height;
      }
      windowState.isMaximized = isMax;
      windowState.zoomFactor = mainWindow.webContents.getZoomFactor();
    }
    fs.writeFileSync(getStateFilePath(), JSON.stringify(windowState, null, 2), 'utf8');
  } catch (err) {
    writeLog('WARN', 'saveWindowState failed', err?.message);
  }
}

function saveWindowState() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveWindowStateSync, 250);
}

// Clamp saved bounds to connected monitors so window never opens off-screen
function getSafeBounds() {
  const width = Math.max(1024, Math.min(3840, Number(windowState.width) || 1400));
  const height = Math.max(650, Math.min(2160, Number(windowState.height) || 860));
  if (!Number.isInteger(windowState.x) || !Number.isInteger(windowState.y)) {
    return { width, height };
  }
  const candidate = { x: windowState.x, y: windowState.y, width, height };
  try {
    const displays = screen.getAllDisplays();
    const isVisible = displays.some(({ workArea }) => {
      const overlapX = Math.max(0, Math.min(candidate.x + candidate.width, workArea.x + workArea.width) - Math.max(candidate.x, workArea.x));
      const overlapY = Math.max(0, Math.min(candidate.y + candidate.height, workArea.y + workArea.height) - Math.max(candidate.y, workArea.y));
      return overlapX >= 120 && overlapY >= 80;
    });
    if (isVisible) return candidate;
  } catch {}
  return { width, height };
}

// Flush cookies and session state to disk permanently
async function flushSessionStorage() {
  try {
    if (ses?.cookies?.flushStore) await ses.cookies.flushStore();
    if (session.defaultSession?.cookies?.flushStore) await session.defaultSession.cookies.flushStore();
  } catch {}
}

// Origin & URL Safety Helpers
function isWorkspaceOrigin(url) {
  if (!url || !URL.canParse(url)) return false;
  const { origin, protocol } = new URL(url);
  return /^https?:$/.test(protocol) && origin === TARGET_ORIGIN;
}

function isWorkspacePage(url) {
  return isWorkspaceOrigin(url);
}

function isLocalOfflinePage(url) {
  if (!url || !url.startsWith('file:')) return false;
  try {
    const parsed = new URL(url);
    return parsed.pathname.toLowerCase().endsWith('/offline.html');
  } catch {
    return false;
  }
}

function isSafeExternalUrl(url) {
  if (!url || !URL.canParse(url)) return false;
  return SAFE_EXTERNAL_PROTOCOLS.has(new URL(url).protocol);
}

function getNotificationRoute(url) {
  const rawRoute = typeof url === 'string' ? url.trim() : '';
  if (!rawRoute || !URL.canParse(rawRoute, TARGET_URL)) return '/home';
  const target = new URL(rawRoute, TARGET_URL);
  if (!isWorkspacePage(target.href) || target.username || target.password || target.pathname.startsWith('//')) {
    return '/home';
  }
  return `${target.pathname}${target.search}${target.hash}`;
}

function extractProtocolRoute(argv) {
  if (!Array.isArray(argv)) return null;
  const prefix = `${PROTOCOL_SCHEME}://`;
  const hit = argv.find((arg) => typeof arg === 'string' && arg.toLowerCase().startsWith(prefix));
  if (!hit) return null;
  try {
    const parsed = new URL(hit);
    const joined = `/${[parsed.hostname, parsed.pathname.replace(/^\/+/, '')].filter(Boolean).join('/')}${parsed.search}${parsed.hash}`;
    return getNotificationRoute(joined);
  } catch {
    return '/home';
  }
}

// Encrypted Credential Store (Windows DPAPI via Electron safeStorage)
function getCredsFilePath() {
  return path.join(app.getPath('userData'), 'credentials.enc');
}

async function encryptText(plainText) {
  if (typeof safeStorage.encryptStringAsync === 'function') {
    return safeStorage.encryptStringAsync(plainText);
  }
  return safeStorage.encryptString(plainText);
}

async function decryptText(buf) {
  if (typeof safeStorage.decryptStringAsync === 'function') {
    return safeStorage.decryptStringAsync(buf);
  }
  return safeStorage.decryptString(buf);
}

ipcMain.handle('creds-get', async (event) => {
  try {
    if (!isWorkspacePage(event.senderFrame?.url)) return null;
    if (!safeStorage.isEncryptionAvailable()) return null;
    const credsPath = getCredsFilePath();
    if (!fs.existsSync(credsPath)) return null;
    const raw = fs.readFileSync(credsPath);
    if (!raw || raw.length === 0) return null;
    const plain = await decryptText(raw);
    const parsed = JSON.parse(plain);
    if (parsed?.email && parsed?.password) {
      return { email: String(parsed.email), password: String(parsed.password) };
    }
    return null;
  } catch (err) {
    writeLog('WARN', 'creds-get failed', err?.message);
    return null;
  }
});

ipcMain.handle('creds-set', async (event, payload) => {
  try {
    if (!isWorkspacePage(event.senderFrame?.url)) return false;
    if (!safeStorage.isEncryptionAvailable()) return false;
    const email = String(payload?.email || '').trim();
    const password = String(payload?.password || '');
    if (!email || !password) return false;
    const encrypted = await encryptText(JSON.stringify({ email, password }));
    fs.writeFileSync(getCredsFilePath(), encrypted);
    return true;
  } catch (err) {
    writeLog('WARN', 'creds-set failed', err?.message);
    return false;
  }
});

ipcMain.handle('creds-clear', (event) => {
  try {
    if (!isWorkspacePage(event.senderFrame?.url)) return false;
    const credsPath = getCredsFilePath();
    if (fs.existsSync(credsPath)) {
      fs.writeFileSync(credsPath, Buffer.alloc(0));
    }
    return true;
  } catch {
    return false;
  }
});

// Unified Zoom Helper
function applyZoom(targetWC, nextFactor) {
  if (!targetWC || targetWC.isDestroyed()) return;
  const clamped = Math.max(0.6, Math.min(1.6, Math.round(nextFactor * 10) / 10));
  targetWC.setZoomFactor(clamped);
  targetWC.send('zoom-changed', Math.round(clamped * 100));
  if (mainWindow && targetWC === mainWindow.webContents) {
    saveWindowState();
  }
}

function stepZoom(targetWC, delta) {
  if (!targetWC || targetWC.isDestroyed()) return;
  applyZoom(targetWC, targetWC.getZoomFactor() + delta);
}

// Isolated Ctrl+F Find-in-Page Bar (WebContentsView — zero CRM DOM/CSS/CSP clash)
function positionFindBar() {
  if (!findView || !mainWindow || mainWindow.isDestroyed()) return;
  const [contentW] = mainWindow.getContentSize();
  const x = Math.max(8, contentW - FIND_BAR_WIDTH - 12);
  findView.setBounds({ x, y: 10, width: FIND_BAR_WIDTH, height: FIND_BAR_HEIGHT });
}

function ensureFindView() {
  if (findView && !findView.webContents.isDestroyed()) return findView;
  findView = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false
    }
  });
  findView.setBackgroundColor('#00000000');
  findView.webContents.loadFile(path.join(__dirname, 'find-bar.html'));
  findView.webContents.on('did-finish-load', () => {
    findView?.webContents.send('find-bar-state', { ...findState, setQuery: true, focus: findBarOpen });
  });
  return findView;
}

function sendFindState(extra = {}) {
  if (!findView || findView.webContents.isDestroyed()) return;
  findView.webContents.send('find-bar-state', { ...findState, ...extra });
}

async function openFindBar() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const view = ensureFindView();

  // Pre-fill selected text if available on workspace page
  if (isWorkspacePage(mainWindow.webContents.getURL())) {
    try {
      const selected = await mainWindow.webContents.executeJavaScript(
        'String(window.getSelection ? window.getSelection() : "").trim().slice(0, 120)'
      );
      if (selected) {
        findState.query = selected;
      }
    } catch {}
  }

  if (!findBarOpen) {
    mainWindow.contentView.addChildView(view);
    findBarOpen = true;
  }
  positionFindBar();
  view.webContents.focus();
  sendFindState({ setQuery: true, focus: true });
  if (findState.query) {
    mainWindow.webContents.findInPage(findState.query, {
      matchCase: findState.matchCase,
      findNext: true
    });
  }
}

function closeFindBar() {
  if (!findBarOpen) return;
  findBarOpen = false;
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.webContents.stopFindInPage('clearSelection'); } catch {}
    if (findView) {
      try { mainWindow.contentView.removeChildView(findView); } catch {}
    }
    mainWindow.webContents.focus();
  }
  findState.activeMatchOrdinal = 0;
  findState.matches = 0;
}

function findNext(forward = true) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!findBarOpen) {
    void openFindBar();
    return;
  }
  if (!findState.query) return;
  mainWindow.webContents.findInPage(findState.query, {
    forward,
    findNext: false,
    matchCase: findState.matchCase
  });
}

ipcMain.on('find-bar-search', (event, payload) => {
  if (!findView || event.sender !== findView.webContents) return;
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const text = String(payload?.text || '');
  const matchCase = Boolean(payload?.matchCase);
  findState.query = text;
  findState.matchCase = matchCase;
  if (!text) {
    findState.activeMatchOrdinal = 0;
    findState.matches = 0;
    try { mainWindow.webContents.stopFindInPage('clearSelection'); } catch {}
    sendFindState();
    return;
  }
  mainWindow.webContents.findInPage(text, { matchCase, findNext: true });
});

ipcMain.on('find-bar-next', (event) => {
  if (!findView || event.sender !== findView.webContents) return;
  findNext(true);
});

ipcMain.on('find-bar-prev', (event) => {
  if (!findView || event.sender !== findView.webContents) return;
  findNext(false);
});

ipcMain.on('find-bar-close', (event) => {
  if (!findView || event.sender !== findView.webContents) return;
  closeFindBar();
});

ipcMain.on('offline-retry', (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  if (!isLocalOfflinePage(mainWindow.webContents.getURL())) return;
  const retryTarget = offlineRetryUrl && isWorkspacePage(offlineRetryUrl) ? offlineRetryUrl : TARGET_URL;
  offlineRetryUrl = null;
  void mainWindow.loadURL(retryTarget);
});

// Notification & Deep-Link Delivery
async function deliverPendingNotificationRoute() {
  if (!pendingNotificationRoute || !mainWindow || mainWindow.isDestroyed()) return;
  if (deliveringNotificationRoute) {
    retryNotificationDelivery = true;
    return;
  }
  const { webContents } = mainWindow;
  if (webContents.isLoadingMainFrame() || !isWorkspacePage(webContents.getURL())) return;

  const pending = pendingNotificationRoute;
  const quotedRoute = JSON.stringify(pending.url);
  deliveringNotificationRoute = true;
  try {
    const delivered = await webContents.executeJavaScript(`(() => {
      if (window.location.origin !== ${JSON.stringify(TARGET_ORIGIN)}) return false;
      try { window.localStorage.setItem('spc_pending_notification_route', ${quotedRoute}); } catch {}
      window.dispatchEvent(new CustomEvent('spc_native_route', { detail: { url: ${quotedRoute} } }));
      return true;
    })()`);
    if (delivered && pendingNotificationRoute === pending) pendingNotificationRoute = null;
  } catch {
    // Document transition interrupted delivery; keep pending for next load
  } finally {
    deliveringNotificationRoute = false;
    const shouldRetry = retryNotificationDelivery;
    retryNotificationDelivery = false;
    if (shouldRetry) void deliverPendingNotificationRoute();
  }
}

function showAndFocusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function activateNotification(url, id) {
  if (isQuitting || (id && recentNotifications.get(id) === null)) return;
  if (id) rememberNotification(id, null);
  pendingNotificationRoute = { url: getNotificationRoute(url) };
  showAndFocusWindow();
  void deliverPendingNotificationRoute();
}

function rememberNotification(id, notification) {
  recentNotifications.delete(id);
  recentNotifications.set(id, notification);
  if (recentNotifications.size > 128) {
    recentNotifications.delete(recentNotifications.keys().next().value);
  }
}

function escapeToastXml(value) {
  return String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&apos;');
}

function showLocalSystemToast(title, body, onClick) {
  try {
    if (!Notification.isSupported()) return;
    const n = new Notification({
      title,
      body,
      icon: getAppIconPath(),
      silent: false
    });
    const id = randomUUID();
    rememberNotification(id, n);
    n.once('failed', () => recentNotifications.delete(id));
    if (typeof onClick === 'function') {
      n.once('click', () => {
        recentNotifications.delete(id);
        onClick();
      });
    }
    n.show();
  } catch (err) {
    writeLog('WARN', 'showLocalSystemToast failed', err?.message);
  }
}

// Attach keyboard shortcuts (zoom, Find, Print, Back/Forward) to a WebContents
function attachWebContentsShortcuts(wc) {
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const ctrl = input.control || input.meta;
    const key = String(input.key || '').toLowerCase();

    if (ctrl && !input.alt) {
      if (input.key === '=' || input.key === '+' || input.code === 'NumpadAdd') {
        event.preventDefault();
        stepZoom(wc, 0.1);
        return;
      }
      if (input.key === '-' || input.code === 'NumpadSubtract') {
        event.preventDefault();
        stepZoom(wc, -0.1);
        return;
      }
      if (input.key === '0' || input.code === 'Numpad0') {
        event.preventDefault();
        applyZoom(wc, 1.0);
        return;
      }
      if (wc === mainWindow?.webContents && key === 'f' && !input.shift) {
        event.preventDefault();
        void openFindBar();
        return;
      }
      if (key === 'p' && !input.shift) {
        event.preventDefault();
        wc.print({}, (success, failureReason) => {
          if (!success && failureReason && failureReason !== 'cancelled') {
            writeLog('WARN', 'Print failed', failureReason);
            showLocalSystemToast('Print Failed', `Unable to print page (${failureReason}).`);
          }
        });
        return;
      }
    }

    if (wc === mainWindow?.webContents) {
      if (input.key === 'F3') {
        event.preventDefault();
        findNext(!input.shift);
        return;
      }
      if (input.key === 'Escape' && findBarOpen) {
        event.preventDefault();
        closeFindBar();
        return;
      }
      if (input.alt && !ctrl) {
        if (input.key === 'ArrowLeft' && wc.navigationHistory?.canGoBack?.()) {
          event.preventDefault();
          wc.navigationHistory.goBack();
        } else if (input.key === 'ArrowRight' && wc.navigationHistory?.canGoForward?.()) {
          event.preventDefault();
          wc.navigationHistory.goForward();
        }
      }
    }
  });

  wc.on('zoom-changed', (_event, zoomDirection) => {
    if (zoomDirection === 'in') stepZoom(wc, 0.1);
    else if (zoomDirection === 'out') stepZoom(wc, -0.1);
  });
}

// Configure Downloads with Taskbar Progress + Click-to-Open Notification
function setupDownloadHandler(targetSession) {
  if (!targetSession || targetSession._spcDownloadsBound) return;
  targetSession._spcDownloadsBound = true;

  targetSession.on('will-download', (_event, item) => {
    const fileName = item.getFilename() || 'file';
    writeLog('INFO', 'Download started', fileName);

    item.on('updated', (_e, state) => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (state === 'progressing') {
        const total = item.getTotalBytes();
        if (total > 0) {
          mainWindow.setProgressBar(Math.min(1, item.getReceivedBytes() / total));
        } else {
          mainWindow.setProgressBar(2); // indeterminate
        }
      } else if (state === 'interrupted') {
        mainWindow.setProgressBar(-1);
      }
    });

    item.once('done', (_e, state) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.setProgressBar(-1);
      }
      if (state === 'completed') {
        const savePath = item.getSavePath();
        writeLog('INFO', 'Download completed', savePath);
        showLocalSystemToast(
          'Download Complete',
          `${fileName} — Click to show in folder.`,
          () => {
            try {
              if (savePath && fs.existsSync(savePath)) shell.showItemInFolder(savePath);
            } catch {}
          }
        );
      } else if (state !== 'cancelled') {
        writeLog('WARN', 'Download failed', `${fileName} (${state})`);
        showLocalSystemToast('Download Failed', `${fileName} download nahi ho paaya.`);
      }
    });
  });
}

// Build Application Menu (Clean & Confined — no Open-in-Browser / Copy-URL)
function buildAppMenu() {
  const viewSubmenu = [
    {
      label: 'Back',
      accelerator: 'Alt+Left',
      click: () => {
        if (mainWindow?.webContents.navigationHistory?.canGoBack?.()) {
          mainWindow.webContents.navigationHistory.goBack();
        }
      }
    },
    {
      label: 'Forward',
      accelerator: 'Alt+Right',
      click: () => {
        if (mainWindow?.webContents.navigationHistory?.canGoForward?.()) {
          mainWindow.webContents.navigationHistory.goForward();
        }
      }
    },
    { type: 'separator' },
    { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => stepZoom(mainWindow?.webContents, 0.1) },
    { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => stepZoom(mainWindow?.webContents, -0.1) },
    { label: 'Reset Zoom (100%)', accelerator: 'CmdOrCtrl+0', click: () => applyZoom(mainWindow?.webContents, 1.0) },
    { type: 'separator' },
    { role: 'togglefullscreen' }
  ];
  if (ALLOW_DEVTOOLS) {
    viewSubmenu.push({ role: 'toggleDevTools', label: 'Developer Tools' });
  }

  const menuTemplate = [
    {
      label: 'File',
      submenu: [
        { label: 'Reload CRM', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.reload() },
        { label: 'Hard Refresh (Clear Cache)', accelerator: 'CmdOrCtrl+Shift+R', click: () => mainWindow?.webContents.reloadIgnoringCache() },
        {
          label: 'Print...',
          accelerator: 'CmdOrCtrl+P',
          click: () => mainWindow?.webContents.print({}, () => {})
        },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'Alt+F4', click: () => { isQuitting = true; app.quit(); } }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Find...', accelerator: 'CmdOrCtrl+F', click: () => { void openFindBar(); } },
        { label: 'Find Next', accelerator: 'F3', click: () => findNext(true) },
        { label: 'Find Previous', accelerator: 'Shift+F3', click: () => findNext(false) }
      ]
    },
    { label: 'View', submenu: viewSubmenu },
    {
      label: 'Help',
      submenu: [
        { label: 'Check for Updates', click: () => { void checkForAppUpdates(true); } },
        {
          label: 'Open Logs Folder',
          click: () => {
            try {
              const dir = getLogsDir();
              fs.mkdirSync(dir, { recursive: true });
              void shell.openPath(dir);
            } catch {}
          }
        },
        { type: 'separator' },
        {
          label: 'About SPC Workspace',
          click: () => {
            const detail = [
              `Version: ${APP_VERSION} (${app.getVersion()})`,
              `Electron: ${process.versions.electron}`,
              `Chrome: ${process.versions.chrome}`,
              `Platform: ${process.platform} ${process.arch}`,
              `Install Type: ${IS_PORTABLE ? 'Portable' : app.isPackaged ? 'NSIS Setup' : 'Development'}`,
              `Updater Status: ${updaterStatus.state}${updaterStatus.version ? ` (${updaterStatus.version})` : ''}`,
              '© 2026 SuPuja Creations'
            ].join('\n');
            void dialog.showMessageBox(mainWindow || undefined, {
              type: 'info',
              title: 'About SPC Workspace',
              message: 'SPC Workspace Desktop',
              detail,
              icon: nativeImage.createFromPath(getAppIconPath())
            });
          }
        }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
}

// Auto-Updater (electron-updater — active on packaged NSIS installs only)
function setupAutoUpdater() {
  if (!app.isPackaged || IS_PORTABLE) {
    updaterStatus = {
      state: 'unavailable',
      version: null,
      message: IS_PORTABLE ? 'Portable build uses download banner for updates.' : 'Dev mode'
    };
    return;
  }

  try {
    autoUpdater = require('electron-updater').autoUpdater;
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = {
      info: (m) => writeLog('UPDATER', String(m)),
      warn: (m) => writeLog('UPDATER-WARN', String(m)),
      error: (m) => writeLog('UPDATER-ERROR', String(m)),
      debug: () => {}
    };

    autoUpdater.on('checking-for-update', () => {
      updaterStatus = { state: 'checking', version: null, message: 'Checking for updates...' };
      refreshTrayMenu();
    });

    autoUpdater.on('update-available', (info) => {
      updaterStatus = { state: 'downloading', version: info?.version || null, message: `Downloading v${info?.version || ''}...` };
      writeLog('INFO', 'Update available', info?.version);
      refreshTrayMenu();
    });

    autoUpdater.on('update-not-available', () => {
      updaterStatus = { state: 'up-to-date', version: app.getVersion(), message: 'You are on the latest version.' };
      refreshTrayMenu();
    });

    autoUpdater.on('download-progress', (p) => {
      if (mainWindow && !mainWindow.isDestroyed() && Number.isFinite(p?.percent)) {
        mainWindow.setProgressBar(Math.max(0, Math.min(1, p.percent / 100)));
      }
    });

    autoUpdater.on('update-downloaded', (info) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setProgressBar(-1);
      updaterStatus = { state: 'downloaded', version: info?.version || null, message: `v${info?.version || ''} ready to install` };
      refreshTrayMenu();
      void dialog.showMessageBox(mainWindow || undefined, {
        type: 'info',
        title: 'Update Ready — SPC Workspace',
        message: `SPC Workspace v${info?.version || 'new'} download ho chuka hai.`,
        detail: 'Restart karne par update automatically install ho jayega.',
        buttons: ['Restart & Install', 'Later'],
        defaultId: 0,
        cancelId: 1
      }).then(({ response }) => {
        if (response === 0) {
          isQuitting = true;
          autoUpdater.quitAndInstall(false, true);
        }
      }).catch(() => {});
    });

    autoUpdater.on('error', (err) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setProgressBar(-1);
      updaterStatus = { state: 'error', version: null, message: err?.message || 'Update check failed' };
      writeLog('WARN', 'autoUpdater error', err?.message);
      refreshTrayMenu();
    });

    setTimeout(() => {
      void checkForAppUpdates(false);
    }, 15000);
  } catch (err) {
    updaterStatus = { state: 'error', version: null, message: err?.message || 'Updater unavailable' };
    writeLog('WARN', 'electron-updater load notice', err?.message);
  }
}

async function checkForAppUpdates(manual = false) {
  if (!autoUpdater) {
    if (manual) {
      void dialog.showMessageBox(mainWindow || undefined, {
        type: 'info',
        title: 'SPC Workspace Updates',
        message: IS_PORTABLE
          ? 'Portable build me auto-update available nahi hai.'
          : 'Auto-updater sirf installed Setup app me active hota hai.',
        detail: 'Latest installer download karne ke liye CRM ke update banner ya admin link ka use karein.'
      });
    }
    return { ok: false, status: updaterStatus };
  }

  try {
    const result = await autoUpdater.checkForUpdates();
    if (manual && updaterStatus.state === 'up-to-date') {
      void dialog.showMessageBox(mainWindow || undefined, {
        type: 'info',
        title: 'No Updates Available',
        message: `Aap latest version (${APP_VERSION}) use kar rahe hain.`
      });
    }
    return { ok: true, version: result?.updateInfo?.version || null, status: updaterStatus };
  } catch (err) {
    writeLog('WARN', 'checkForAppUpdates failed', err?.message);
    if (manual) {
      void dialog.showMessageBox(mainWindow || undefined, {
        type: 'warning',
        title: 'Update Check Failed',
        message: 'Abhi update server reachable nahi hai. Baad me try karein.',
        detail: err?.message || ''
      });
    }
    return { ok: false, error: err?.message, status: updaterStatus };
  }
}

// Global Quick-Focus Hotkey (user toggleable)
function syncQuickFocusHotkey() {
  try {
    if (hotkeyRegistered) {
      globalShortcut.unregister(QUICK_FOCUS_ACCELERATOR);
      hotkeyRegistered = false;
    }
    if (windowState.quickFocusHotkey) {
      hotkeyRegistered = globalShortcut.register(QUICK_FOCUS_ACCELERATOR, () => {
        if (!mainWindow || mainWindow.isDestroyed()) {
          createWindow();
          return;
        }
        if (mainWindow.isVisible() && mainWindow.isFocused()) {
          mainWindow.hide();
        } else {
          showAndFocusWindow();
        }
      });
      if (!hotkeyRegistered) {
        writeLog('WARN', 'Global hotkey registration skipped (already in use)', QUICK_FOCUS_ACCELERATOR);
      }
    }
  } catch (err) {
    writeLog('WARN', 'Global hotkey error', err?.message);
  }
}

// Login Auto-Start Sync (respects persisted user preference)
function syncOpenAtLogin() {
  if (process.platform === 'win32' && app.isPackaged) {
    try {
      app.setLoginItemSettings({
        openAtLogin: Boolean(windowState.openAtLogin),
        args: ['--hidden']
      });
    } catch (err) {
      writeLog('WARN', 'setLoginItemSettings failed', err?.message);
    }
  }
}

// System Tray
function refreshTrayMenu() {
  if (!tray) return;
  const trayMenu = Menu.buildFromTemplate([
    { label: `SPC Workspace ${APP_VERSION}`, enabled: false },
    { type: 'separator' },
    { label: 'Open SPC Workspace', click: () => showAndFocusWindow() },
    { label: 'Reload', click: () => mainWindow?.reload() },
    {
      label: 'Clear Cache & Reload',
      click: async () => {
        try {
          if (ses?.clearCache) await ses.clearCache();
          mainWindow?.webContents.reloadIgnoringCache();
        } catch {}
      }
    },
    { type: 'separator' },
    {
      label: updaterStatus.state === 'downloading' ? `Downloading ${updaterStatus.version || ''}...` : 'Check for Updates',
      click: () => { void checkForAppUpdates(true); }
    },
    {
      label: 'Mute Notifications (DND)',
      type: 'checkbox',
      checked: Boolean(windowState.notificationsMuted),
      click: (item) => {
        windowState.notificationsMuted = Boolean(item.checked);
        saveWindowStateSync();
      }
    },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: Boolean(windowState.openAtLogin),
      click: (item) => {
        windowState.openAtLogin = Boolean(item.checked);
        syncOpenAtLogin();
        saveWindowStateSync();
      }
    },
    {
      label: 'Quick-Focus Hotkey (Ctrl+Shift+Space)',
      type: 'checkbox',
      checked: Boolean(windowState.quickFocusHotkey),
      click: (item) => {
        windowState.quickFocusHotkey = Boolean(item.checked);
        syncQuickFocusHotkey();
        saveWindowStateSync();
      }
    },
    { type: 'separator' },
    {
      label: 'Restart App',
      click: () => {
        isQuitting = true;
        app.relaunch();
        app.quit();
      }
    },
    { label: 'Exit', click: () => { isQuitting = true; app.quit(); } }
  ]);
  tray.setContextMenu(trayMenu);
}

function createTray() {
  try {
    tray = new Tray(getTrayImage());
    tray.setToolTip(`SPC Workspace ${APP_VERSION}`);
    refreshTrayMenu();
    tray.on('double-click', () => showAndFocusWindow());
  } catch (err) {
    writeLog('WARN', 'Tray setup notice', err?.message);
  }
}

// Create Main Window
function createWindow() {
  const iconPath = getAppIconPath();

  ses = session.fromPartition('persist:spc_crm_session', { cache: true });

  // Strict origin-checked permissions (includes clipboard permissions for Windows copy reliability)
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const reqUrl = details?.requestingUrl || webContents?.getURL() || '';
    callback(isWorkspacePage(reqUrl) && ALLOWED_PERMISSIONS.includes(permission));
  });

  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    const origin = requestingOrigin || webContents?.getURL() || '';
    return isWorkspaceOrigin(origin) && ALLOWED_PERMISSIONS.includes(permission);
  });

  // Safe user-confirmed screen capture handler (Phase 3 media readiness)
  if (typeof ses.setDisplayMediaRequestHandler === 'function') {
    ses.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        if (!isWorkspaceOrigin(request.securityOrigin || mainWindow?.webContents?.getURL() || '')) {
          callback({});
          return;
        }
        const { response } = await dialog.showMessageBox(mainWindow || undefined, {
          type: 'question',
          title: 'Screen Sharing Request',
          message: 'SPC Workspace aapki screen share karna chahta hai. Allow karein?',
          buttons: ['Cancel', 'Share Screen'],
          defaultId: 0,
          cancelId: 0
        });
        if (response !== 1) {
          callback({});
          return;
        }
        const sources = await desktopCapturer.getSources({ types: ['screen'] });
        if (sources.length > 0) {
          callback({ video: sources[0] });
        } else {
          callback({});
        }
      } catch (err) {
        writeLog('WARN', 'setDisplayMediaRequestHandler error', err?.message);
        callback({});
      }
    });
  }

  setupDownloadHandler(ses);

  const safeBounds = getSafeBounds();
  const windowOptions = {
    ...safeBounds,
    minWidth: 1024,
    minHeight: 650,
    title: 'SPC Workspace',
    icon: iconPath,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#0f172a',
    webPreferences: {
      partition: 'persist:spc_crm_session',
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: false,
      backgroundThrottling: false
    }
  };

  mainWindow = new BrowserWindow(windowOptions);

  // Delivery & Find-in-Page listeners
  mainWindow.webContents.on('did-stop-loading', () => {
    void deliverPendingNotificationRoute();
  });

  mainWindow.webContents.on('did-start-navigation', (_event, url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace && findBarOpen) {
      closeFindBar();
    }
  });

  mainWindow.webContents.on('found-in-page', (_event, result) => {
    findState.activeMatchOrdinal = result.activeMatchOrdinal || 0;
    findState.matches = result.matches || 0;
    sendFindState();
  });

  // Network Error / Offline Fallback Screen
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // ignore ERR_ABORTED & subframes
    if (isLocalOfflinePage(validatedURL)) return;
    writeLog('WARN', 'did-fail-load', `${errorCode} ${errorDescription} ${validatedURL}`);
    offlineRetryUrl = isWorkspacePage(validatedURL) ? validatedURL : TARGET_URL;
    if (showFallbackTimer) {
      clearTimeout(showFallbackTimer);
      showFallbackTimer = null;
    }
    if (!START_HIDDEN && !mainWindow.isVisible()) mainWindow.show();
    void mainWindow.loadFile(path.join(__dirname, 'offline.html'), {
      query: { code: String(errorCode), desc: String(errorDescription || 'Network error') }
    });
  });

  // Crash & Hang Recovery
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    writeLog('ERROR', 'render-process-gone', `${details.reason} (exitCode=${details.exitCode})`);
    if (isQuitting || details.reason === 'clean-exit') return;
    void dialog.showMessageBox(mainWindow || undefined, {
      type: 'error',
      title: 'SPC Workspace Crashed',
      message: 'Page unexpectedly band ho gaya. Reload karein?',
      buttons: ['Reload Now', 'Close'],
      defaultId: 0
    }).then(({ response }) => {
      if (response === 0 && mainWindow && !mainWindow.isDestroyed()) {
        void mainWindow.loadURL(TARGET_URL);
      } else {
        isQuitting = true;
        app.quit();
      }
    }).catch(() => {});
  });

  mainWindow.on('unresponsive', () => {
    writeLog('WARN', 'window unresponsive');
    void dialog.showMessageBox(mainWindow || undefined, {
      type: 'warning',
      title: 'SPC Workspace Not Responding',
      message: 'Window abhi respond nahi kar rahi hai.',
      buttons: ['Wait', 'Reload'],
      defaultId: 0
    }).then(({ response }) => {
      if (response === 1 && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.reload();
      }
    }).catch(() => {});
  });

  // Navigation confinement (blocks drag-and-drop files or external URLs replacing CRM)
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (isWorkspacePage(url) || isLocalOfflinePage(url)) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    } else {
      writeLog('WARN', 'Blocked unsafe navigation', url);
    }
  });

  // Safe Internal Popup & External Protocol Handler
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isWorkspacePage(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          icon: iconPath,
          title: 'SPC Workspace',
          autoHideMenuBar: true,
          backgroundColor: '#0f172a',
          webPreferences: {
            partition: 'persist:spc_crm_session',
            preload: path.join(__dirname, 'preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            spellcheck: false
          }
        }
      };
    }
    if (isSafeExternalUrl(url)) {
      void shell.openExternal(url);
    } else {
      writeLog('WARN', 'Blocked external URL with unsafe protocol', url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-create-window', (childWin) => {
    attachWebContentsShortcuts(childWin.webContents);
    childWin.webContents.setWindowOpenHandler(({ url }) => {
      if (isWorkspacePage(url)) return { action: 'allow' };
      if (isSafeExternalUrl(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    childWin.once('ready-to-show', () => {
      childWin.webContents.setZoomFactor(mainWindow?.webContents.getZoomFactor() || 1.0);
    });
  });

  // Windows Mouse Side Back/Forward Buttons
  mainWindow.on('app-command', (_event, cmd) => {
    if (cmd === 'browser-backward' && mainWindow?.webContents.navigationHistory?.canGoBack?.()) {
      mainWindow.webContents.navigationHistory.goBack();
    } else if (cmd === 'browser-forward' && mainWindow?.webContents.navigationHistory?.canGoForward?.()) {
      mainWindow.webContents.navigationHistory.goForward();
    }
  });

  attachWebContentsShortcuts(mainWindow.webContents);

  // Load workspace URL
  void mainWindow.loadURL(TARGET_URL);

  // Safety fallback so window never hangs hidden on slow network
  if (!START_HIDDEN) {
    showFallbackTimer = setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
        mainWindow.show();
      }
    }, 5000);
  }

  mainWindow.once('ready-to-show', () => {
    if (showFallbackTimer) {
      clearTimeout(showFallbackTimer);
      showFallbackTimer = null;
    }
    const zoom = Math.max(0.6, Math.min(1.6, Number(windowState.zoomFactor) || 1.0));
    mainWindow.webContents.setZoomFactor(zoom);
    if (!START_HIDDEN) {
      if (windowState.isMaximized) mainWindow.maximize();
      mainWindow.show();
    }
  });

  mainWindow.on('focus', () => {
    if (unreadBadgeCount > 0) updateBadge(0);
    mainWindow?.flashFrame(false);
  });

  mainWindow.on('resize', () => {
    positionFindBar();
    saveWindowState();
  });
  mainWindow.on('move', saveWindowState);
  mainWindow.on('maximize', () => {
    positionFindBar();
    saveWindowState();
  });
  mainWindow.on('unmaximize', () => {
    positionFindBar();
    saveWindowState();
  });

  mainWindow.on('close', (event) => {
    saveWindowStateSync();
    void flushSessionStorage();
    if (!isQuitting) {
      event.preventDefault();
      closeFindBar();
      mainWindow.hide();
      if (!windowState.trayNoticeShown) {
        windowState.trayNoticeShown = true;
        saveWindowStateSync();
        showLocalSystemToast(
          'SPC Workspace Background me Active Hai',
          'Notifications aur calls ke liye app tray me chal rahi hai. Band karne ke liye tray icon > Exit karein.'
        );
      }
    }
  });

  mainWindow.on('closed', () => {
    if (showFallbackTimer) {
      clearTimeout(showFallbackTimer);
      showFallbackTimer = null;
    }
    findView = null;
    findBarOpen = false;
    mainWindow = null;
  });

  buildAppMenu();
}

// Workspace IPC Handlers (origin-checked)
ipcMain.on('window-minimize', (event) => {
  if (!isWorkspacePage(event.senderFrame?.url)) return;
  mainWindow?.minimize();
});
ipcMain.on('window-maximize', (event) => {
  if (!isWorkspacePage(event.senderFrame?.url)) return;
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.on('window-close', (event) => {
  if (!isWorkspacePage(event.senderFrame?.url)) return;
  mainWindow?.close();
});

ipcMain.handle('get-zoom-factor', (event) => {
  if (!isWorkspacePage(event.senderFrame?.url)) return 100;
  return Math.round((mainWindow?.webContents.getZoomFactor() || 1.0) * 100);
});

ipcMain.on('set-zoom-factor', (event, percent) => {
  if (!isWorkspacePage(event.senderFrame?.url)) return;
  if (mainWindow && typeof percent === 'number') {
    applyZoom(mainWindow.webContents, percent / 100);
  }
});

ipcMain.on('set-badge-count', (event, count) => {
  if (!isWorkspacePage(event.senderFrame?.url)) return;
  updateBadge(count);
});

ipcMain.handle('check-for-updates', async (event) => {
  if (!isWorkspacePage(event.senderFrame?.url)) return { ok: false };
  return checkForAppUpdates(false);
});

ipcMain.handle('get-updater-status', (event) => {
  if (!isWorkspacePage(event.senderFrame?.url)) return null;
  return { ...updaterStatus };
});

ipcMain.handle('show-native-notification', (event, payload) => {
  try {
    if (!isWorkspacePage(event.senderFrame?.url)) {
      return { success: false, reason: 'Notification sender is outside the workspace' };
    }
    if (windowState.notificationsMuted) {
      return { success: true, muted: true };
    }
    const { title = 'SPC Workspace', body = '', url = '', silent = false } = payload || {};
    if (Notification.isSupported()) {
      const route = getNotificationRoute(url);
      const id = randomUUID();
      const options = {
        title,
        body,
        icon: getAppIconPath(),
        silent: Boolean(silent)
      };
      if (supportsWindowsActivation) {
        const launch = new URLSearchParams({ type: 'click', tag: id, spcRoute: route });
        options.id = id;
        options.toastXml = `<toast launch="${escapeToastXml(launch)}"><visual><binding template="ToastGeneric">`
          + `<text>${escapeToastXml(title)}</text>${body ? `<text>${escapeToastXml(body)}</text>` : ''}`
          + `</binding></visual>${silent ? '<audio silent="true"/>' : ''}</toast>`;
      }
      const notification = new Notification(options);
      rememberNotification(id, notification);
      notification.once('failed', () => recentNotifications.delete(id));
      notification.once('click', () => activateNotification(route, id));
      notification.show();

      if (mainWindow && !mainWindow.isDestroyed() && (!mainWindow.isFocused() || !mainWindow.isVisible())) {
        updateBadge(unreadBadgeCount + 1);
        mainWindow.flashFrame(true);
      }
      return { success: true };
    }
    return { success: false, reason: 'Notification not supported' };
  } catch (err) {
    writeLog('WARN', 'Desktop notification error', err?.message);
    return { success: false, error: err.message };
  }
});

// Single Instance Lock + Deep Link Forwarding
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const deepRoute = extractProtocolRoute(argv);
    if (deepRoute) {
      pendingNotificationRoute = { url: deepRoute };
      showAndFocusWindow();
      void deliverPendingNotificationRoute();
      return;
    }
    showAndFocusWindow();
  });

  app.whenReady().then(() => {
    writeLog('INFO', `App starting ${APP_VERSION}`, `electron=${process.versions.electron} packaged=${app.isPackaged} portable=${IS_PORTABLE}`);

    // Register spcworkspace:// deep-link protocol on packaged installs
    if (app.isPackaged && !IS_PORTABLE) {
      try {
        if (!app.isDefaultProtocolClient(PROTOCOL_SCHEME)) {
          app.setAsDefaultProtocolClient(PROTOCOL_SCHEME);
        }
      } catch (err) {
        writeLog('WARN', 'Protocol registration failed', err?.message);
      }
    }

    // Check cold-start deep-link URL
    const initialRoute = extractProtocolRoute(process.argv);
    if (initialRoute) {
      pendingNotificationRoute = { url: initialRoute };
    }

    syncOpenAtLogin();
    createWindow();
    createTray();
    syncQuickFocusHotkey();
    setupAutoUpdater();

    if (supportsWindowsActivation) {
      Notification.handleActivation(({ type, arguments: launch }) => {
        if (type !== 'click') return;
        const params = new URLSearchParams(launch);
        const route = params.get('spcRoute');
        if (route || !launch) activateNotification(route, params.get('tag'));
      });
      // Initialize notification presenter for cold-start Windows toast activation
      Notification.isSupported();
    }

    // Notify renderer on sleep/lock resume so realtime sockets & inbox re-sync cleanly
    const notifyResume = (reason) => {
      if (resumeDebounceTimer) clearTimeout(resumeDebounceTimer);
      resumeDebounceTimer = setTimeout(() => {
        if (!mainWindow || mainWindow.isDestroyed()) return;
        const wc = mainWindow.webContents;
        if (!isWorkspacePage(wc.getURL())) return;
        const payload = { reason, at: Date.now() };
        wc.send('desktop-resume', payload);
        wc.executeJavaScript(
          `window.dispatchEvent(new CustomEvent('spc_desktop_resume', { detail: ${JSON.stringify(payload)} }))`
        ).catch(() => {});
      }, 1500);
    };
    powerMonitor.on('resume', () => notifyResume('resume'));
    powerMonitor.on('unlock-screen', () => notifyResume('unlock-screen'));

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });
}

// Proper Async Quit Flush (ensures cookies persist before process terminates)
app.on('before-quit', (event) => {
  isQuitting = true;
  if (quitFlushed) return;
  event.preventDefault();
  saveWindowStateSync();
  try { globalShortcut.unregisterAll(); } catch {}
  void flushSessionStorage().finally(() => {
    quitFlushed = true;
    try { tray?.destroy(); } catch {}
    app.quit();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
