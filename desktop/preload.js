const { contextBridge, ipcRenderer } = require('electron');

// Isolate internal helper pages (find bar & offline screen) from main CRM bridge
const isFilePage = window.location?.protocol === 'file:';
const filePath = isFilePage ? String(window.location?.pathname || '').toLowerCase() : '';

if (filePath.endsWith('/find-bar.html')) {
  contextBridge.exposeInMainWorld('findBarBridge', {
    search: (text, matchCase) => ipcRenderer.send('find-bar-search', { text, matchCase: Boolean(matchCase) }),
    next: () => ipcRenderer.send('find-bar-next'),
    prev: () => ipcRenderer.send('find-bar-prev'),
    close: () => ipcRenderer.send('find-bar-close'),
    onState: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_event, state) => callback(state);
      ipcRenderer.on('find-bar-state', handler);
      return () => ipcRenderer.removeListener('find-bar-state', handler);
    }
  });
} else if (filePath.endsWith('/offline.html')) {
  contextBridge.exposeInMainWorld('offlineBridge', {
    retry: () => ipcRenderer.send('offline-retry')
  });
} else {
  // Expose Desktop API Bridge for SPC Workspace pages
  contextBridge.exposeInMainWorld('desktopApp', {
    isDesktop: true,
    platform: process.platform,
    version: '3.2.0',
    appVersion: 'v3.2',
    appVersionCode: 302,
    electronVersion: process.versions.electron,
    minimize: () => ipcRenderer.send('window-minimize'),
    maximize: () => ipcRenderer.send('window-maximize'),
    close: () => ipcRenderer.send('window-close'),
    getZoom: () => ipcRenderer.invoke('get-zoom-factor'),
    setZoom: (percent) => ipcRenderer.send('set-zoom-factor', percent),
    onZoomChanged: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_event, percent) => callback(percent);
      ipcRenderer.on('zoom-changed', handler);
      return () => ipcRenderer.removeListener('zoom-changed', handler);
    },
    showNotification: (payload) => ipcRenderer.invoke('show-native-notification', payload),
    setBadgeCount: (count) => ipcRenderer.send('set-badge-count', count),
    checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
    getUpdaterStatus: () => ipcRenderer.invoke('get-updater-status'),
    onDesktopResume: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const handler = (_event, info) => callback(info);
      ipcRenderer.on('desktop-resume', handler);
      return () => ipcRenderer.removeListener('desktop-resume', handler);
    }
  });

  // React-compatible Native Input Setter
  function setReactInputValue(input, val) {
    if (!input || val === undefined || val === null) return;
    const nativeSetter = Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value'
    )?.set;
    if (nativeSetter) {
      nativeSetter.call(input, val);
    } else {
      input.value = val;
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function isLoginRoute() {
    try {
      const p = String(window.location?.pathname || '').toLowerCase();
      return p === '/login' || p.startsWith('/login/');
    } catch {
      return false;
    }
  }

  // Scoped Encrypted Desktop Credential Autofill (runs ONLY on /login, disconnects after binding)
  window.addEventListener('DOMContentLoaded', () => {
    let observer = null;
    let hasAutofilled = false;
    let autofillRequested = false;
    let isBound = false;

    function stopObserver() {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
    }

    function readRememberMeChecked(form) {
      if (!form) return true;
      const checkbox = form.querySelector('input[type="checkbox"]');
      return checkbox ? Boolean(checkbox.checked) : true;
    }

    async function loadEncryptedCredentials(emailInput, passwordInput) {
      if (autofillRequested || hasAutofilled) return;
      autofillRequested = true;
      try {
        let creds = await ipcRenderer.invoke('creds-get').catch(() => null);
        // One-time silent migration from legacy plaintext localStorage if encrypted store is empty
        if (!creds || (!creds.email && !creds.password)) {
          const legacyRaw = window.localStorage?.getItem('spc_saved_credentials');
          if (legacyRaw) {
            const parsed = JSON.parse(legacyRaw);
            if (parsed?.email && parsed?.password) {
              creds = { email: String(parsed.email), password: String(parsed.password) };
              const migrated = await ipcRenderer.invoke('creds-set', creds).catch(() => false);
              if (migrated) {
                try { window.localStorage?.removeItem('spc_saved_credentials'); } catch {}
              }
            }
          }
        }
        if (creds?.email && !emailInput.value) {
          setReactInputValue(emailInput, creds.email);
        }
        if (creds?.password && !passwordInput.value) {
          setReactInputValue(passwordInput, creds.password);
        }
        if (creds?.email && creds?.password) {
          hasAutofilled = true;
        }
      } catch {}
    }

    function runAutofill() {
      if (!isLoginRoute()) {
        stopObserver();
        return;
      }

      const emailInput = document.querySelector('input[type="email"]') ||
        document.querySelector('input[placeholder*="company.com"]') ||
        document.querySelector('input[placeholder*="employee@"]') ||
        document.getElementById('login-email');

      const passwordInput = document.querySelector('input[type="password"]') ||
        document.getElementById('login-password');

      if (!emailInput || !passwordInput) return;

      void loadEncryptedCredentials(emailInput, passwordInput);

      if (!isBound && !emailInput._spcBound) {
        emailInput._spcBound = true;
        isBound = true;
        const form = emailInput.closest('form');

        const saveCredentialsNow = () => {
          const emailVal = (emailInput.value || '').trim();
          const passVal = passwordInput.value || '';
          const shouldRemember = readRememberMeChecked(form);
          if (!shouldRemember) {
            void ipcRenderer.invoke('creds-clear').catch(() => {});
            return;
          }
          if (emailVal && passVal) {
            void ipcRenderer.invoke('creds-set', { email: emailVal, password: passVal }).catch(() => {});
          }
        };

        if (form) {
          form.addEventListener('submit', saveCredentialsNow);
        }
        passwordInput.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') saveCredentialsNow();
        });
      }

      // Inputs found and bound — stop observing DOM mutations to prevent CRM CPU overhead
      stopObserver();
    }

    if (!isLoginRoute()) return;

    runAutofill();
    if (!isBound && document.body) {
      observer = new MutationObserver(() => {
        runAutofill();
      });
      observer.observe(document.body, { childList: true, subtree: true });
      // Safety cap so observer never lingers indefinitely
      setTimeout(stopObserver, 20000);
    }
  });
}
