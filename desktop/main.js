const { app, BrowserWindow, shell, session, Tray, Menu, ipcMain, Notification } = require('electron');
const { randomUUID } = require('node:crypto');
const path = require('path');
const fs = require('fs');

// Set official application name and AppUserModelId for Windows Action Center
app.name = 'SPC Workspace';
if (process.platform === 'win32') {
  app.setAppUserModelId('com.supujacreations.workspace');
}

// Target Hosted Workspace URL
const TARGET_URL = process.env.CRM_DESKTOP_URL || 'https://app.supujacreations.com';
const TARGET_ORIGIN = URL.canParse(TARGET_URL) ? new URL(TARGET_URL).origin : '';
const START_HIDDEN = process.argv.includes('--hidden');
const supportsWindowsActivation = process.platform === 'win32' && typeof Notification.handleActivation === 'function';
const recentNotifications = new Map();
let pendingNotificationRoute = null;
let deliveringNotificationRoute = false;
let retryNotificationDelivery = false;

let mainWindow = null;
let tray = null;
let isQuitting = false;
let ses = null;

// Window State & Zoom persistence file
function getStateFilePath() {
  try {
    return path.join(app.getPath('userData'), 'window-state.json');
  } catch (_e) {
    return path.join(__dirname, 'window-state.json');
  }
}

let windowState = {
  width: 1400,
  height: 860,
  isMaximized: false,
  zoomFactor: 1.0
};

// Load saved state from disk
try {
  const stateFile = getStateFilePath();
  if (fs.existsSync(stateFile)) {
    const raw = fs.readFileSync(stateFile, 'utf8');
    windowState = Object.assign(windowState, JSON.parse(raw));
  }
} catch (_err) {}

// Debounced state saver
let saveTimer = null;
function saveWindowState() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    if (!mainWindow) return;
    try {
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
      fs.writeFileSync(getStateFilePath(), JSON.stringify(windowState, null, 2), 'utf8');
    } catch (_e) {}
  }, 250);
}

// Flush cookies and session state to disk permanently
async function flushSessionStorage() {
  try {
    if (ses?.cookies?.flushStore) {
      await ses.cookies.flushStore();
    }
    if (session.defaultSession?.cookies?.flushStore) {
      await session.defaultSession.cookies.flushStore();
    }
  } catch (_err) {}
}

// Enforce Single Instance Lock
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow() {
  const iconPath = path.join(__dirname, 'icon.png');

  // Dedicated persistent session for IndexedDB / LocalDB / Cookies
  ses = session.fromPartition('persist:spc_crm_session', { cache: true });

  // Automatically approve media (microphone/audio for softphone) and geolocation (for GPS attendance)
  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed = ['media', 'geolocation', 'notifications', 'fullscreen', 'audio-capture', 'pointerLock'];
    callback(allowed.includes(permission));
  });

  const windowOptions = {
    width: windowState.width || 1400,
    height: windowState.height || 860,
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
      backgroundThrottling: false // Keeps delta sync active when minimized!
    }
  };

  if (Number.isInteger(windowState.x) && Number.isInteger(windowState.y)) {
    windowOptions.x = windowState.x;
    windowOptions.y = windowState.y;
  }

  mainWindow = new BrowserWindow(windowOptions);

  // Load live hosted cloud CRM
  mainWindow.webContents.on('did-stop-loading', deliverPendingNotificationRoute);
  mainWindow.loadURL(TARGET_URL);

  mainWindow.once('ready-to-show', () => {
    // Apply saved zoom factor
    const zoom = Math.max(0.5, Math.min(2.0, windowState.zoomFactor || 1.0));
    mainWindow.webContents.setZoomFactor(zoom);

    if (!START_HIDDEN) {
      if (windowState.isMaximized) {
        mainWindow.maximize();
      }
      mainWindow.show();
    }
  });

  // Track window resizing, moving, maximizing
  mainWindow.on('resize', saveWindowState);
  mainWindow.on('move', saveWindowState);
  mainWindow.on('maximize', saveWindowState);
  mainWindow.on('unmaximize', saveWindowState);

  // Keyboard zoom shortcuts (Ctrl +, Ctrl -, Ctrl 0)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.control && input.type === 'keyDown') {
      if (input.key === '=' || input.key === '+') {
        event.preventDefault();
        const current = mainWindow.webContents.getZoomFactor();
        const next = Math.min(1.6, Math.round((current + 0.1) * 10) / 10);
        mainWindow.webContents.setZoomFactor(next);
        mainWindow.webContents.send('zoom-changed', Math.round(next * 100));
        saveWindowState();
      } else if (input.key === '-') {
        event.preventDefault();
        const current = mainWindow.webContents.getZoomFactor();
        const next = Math.max(0.6, Math.round((current - 0.1) * 10) / 10);
        mainWindow.webContents.setZoomFactor(next);
        mainWindow.webContents.send('zoom-changed', Math.round(next * 100));
        saveWindowState();
      } else if (input.key === '0') {
        event.preventDefault();
        mainWindow.webContents.setZoomFactor(1.0);
        mainWindow.webContents.send('zoom-changed', 100);
        saveWindowState();
      }
    }
  });

  // Handle external links safely
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://app.supujacreations.com') || url.startsWith('http://localhost')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.on('close', (event) => {
    saveWindowState();
    void flushSessionStorage();
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Custom Application Menu (Reload, Fullscreen, DevTools, Zoom)
  const menuTemplate = [
    {
      label: 'File',
      submenu: [
        { label: 'Reload CRM', accelerator: 'CmdOrCtrl+R', click: () => mainWindow?.reload() },
        { label: 'Hard Refresh (Clear Cache)', accelerator: 'CmdOrCtrl+Shift+R', click: () => mainWindow?.webContents.reloadIgnoringCache() },
        { type: 'separator' },
        { label: 'Quit', accelerator: 'Alt+F4', click: () => { isQuitting = true; app.quit(); } }
      ]
    },
    {
      label: 'View',
      submenu: [
        {
          label: 'Zoom In',
          accelerator: 'CmdOrCtrl+=',
          click: () => {
            if (!mainWindow) return;
            const current = mainWindow.webContents.getZoomFactor();
            const next = Math.min(1.6, Math.round((current + 0.1) * 10) / 10);
            mainWindow.webContents.setZoomFactor(next);
            mainWindow.webContents.send('zoom-changed', Math.round(next * 100));
            saveWindowState();
          }
        },
        {
          label: 'Zoom Out',
          accelerator: 'CmdOrCtrl+-',
          click: () => {
            if (!mainWindow) return;
            const current = mainWindow.webContents.getZoomFactor();
            const next = Math.max(0.6, Math.round((current - 0.1) * 10) / 10);
            mainWindow.webContents.setZoomFactor(next);
            mainWindow.webContents.send('zoom-changed', Math.round(next * 100));
            saveWindowState();
          }
        },
        {
          label: 'Reset Zoom (100%)',
          accelerator: 'CmdOrCtrl+0',
          click: () => {
            if (!mainWindow) return;
            mainWindow.webContents.setZoomFactor(1.0);
            mainWindow.webContents.send('zoom-changed', 100);
            saveWindowState();
          }
        },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools', label: 'Developer Tools' }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(menuTemplate));
}

// System Tray setup
function createTray() {
  const iconPath = path.join(__dirname, 'icon.png');
  try {
    tray = new Tray(iconPath);
    const trayMenu = Menu.buildFromTemplate([
      {
        label: 'Open SPC Workspace',
        click: () => {
          if (mainWindow?.isMinimized()) mainWindow.restore();
          mainWindow?.show();
          mainWindow?.focus();
        }
      },
      { label: 'Reload', click: () => mainWindow?.reload() },
      { type: 'separator' },
      { label: 'Exit', click: () => { isQuitting = true; app.quit(); } }
    ]);
    tray.setToolTip('SPC Workspace');
    tray.setContextMenu(trayMenu);
    tray.on('double-click', () => {
      if (mainWindow?.isMinimized()) mainWindow.restore();
      mainWindow?.show();
      mainWindow?.focus();
    });
  } catch (err) {
    console.warn('Tray icon setup notice:', err.message);
  }
}

// IPC Handlers from Preload
ipcMain.on('window-minimize', () => mainWindow?.minimize());
ipcMain.on('window-maximize', () => {
  if (mainWindow?.isMaximized()) mainWindow.unmaximize();
  else mainWindow?.maximize();
});
ipcMain.on('window-close', () => mainWindow?.close());

ipcMain.handle('get-zoom-factor', () => {
  return Math.round((mainWindow?.webContents.getZoomFactor() || 1.0) * 100);
});

ipcMain.on('set-zoom-factor', (_event, percent) => {
  if (mainWindow && typeof percent === 'number') {
    const factor = Math.max(0.5, Math.min(2.0, percent / 100));
    mainWindow.webContents.setZoomFactor(factor);
    mainWindow.webContents.send('zoom-changed', Math.round(factor * 100));
    saveWindowState();
  }
});

// Windows Native Action Center & Desktop Toast Notifications
function isWorkspacePage(url) {
  if (!URL.canParse(url)) return false;
  const { origin, protocol } = new URL(url);
  return /^https?:$/.test(protocol) && origin === TARGET_ORIGIN;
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
    // A document change can interrupt delivery. Keep the route for the next load.
  } finally {
    deliveringNotificationRoute = false;
    const shouldRetry = retryNotificationDelivery;
    retryNotificationDelivery = false;
    if (shouldRetry) void deliverPendingNotificationRoute();
  }
}

function activateNotification(url, id) {
  if (isQuitting || (id && recentNotifications.get(id) === null)) return;
  if (id) rememberNotification(id, null);
  pendingNotificationRoute = { url: getNotificationRoute(url) };
  if (!mainWindow || mainWindow.isDestroyed()) createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  void deliverPendingNotificationRoute();
}

function rememberNotification(id, notification) {
  // Keep recent toast objects alive for WinRT click events and share the same IDs with COM.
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

ipcMain.handle('show-native-notification', (event, payload) => {
  try {
    if (!isWorkspacePage(event.senderFrame?.url)) {
      return { success: false, reason: 'Notification sender is outside the workspace' };
    }
    const { title = 'SPC Workspace', body = '', url = '', silent = false } = payload || {};
    if (Notification.isSupported()) {
      const route = getNotificationRoute(url);
      const id = randomUUID();
      const options = {
        title,
        body,
        icon: path.join(__dirname, 'icon.png'),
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
      return { success: true };
    }
    return { success: false, reason: 'Notification not supported' };
  } catch (err) {
    console.warn('[Desktop Notification Error]:', err.message);
    return { success: false, error: err.message };
  }
});

app.whenReady().then(() => {
  if (process.platform === 'win32' && app.isPackaged) {
    try {
      app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
    } catch (_e) {}
  }
  createWindow();
  createTray();

  if (gotSingleInstanceLock && supportsWindowsActivation) {
    Notification.handleActivation(({ type, arguments: launch }) => {
      if (type !== 'click') return;
      const params = new URLSearchParams(launch);
      const route = params.get('spcRoute');
      if (route || !launch) activateNotification(route, params.get('tag'));
    });
    // Initialize the notification presenter so Windows can deliver a cold-start activation.
    Notification.isSupported();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', async () => {
  isQuitting = true;
  saveWindowState();
  await flushSessionStorage();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
