'use client';

import React, { useState, useEffect } from 'react';
import { Download, Smartphone, X, Check } from 'lucide-react';

export default function PWAInstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isInstallable, setIsInstallable] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);
  const [showBanner, setShowBanner] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    // 1. Check if running in standalone PWA mode
    const isStandaloneMode = 
      window.matchMedia('(display-mode: standalone)').matches || 
      window.navigator.standalone === true ||
      document.referrer.includes('android-app://');

    setIsStandalone(isStandaloneMode);

    // 2. Register Service Worker for PWA
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js')
        .then((registration) => {
          console.log('SuPuja Creations PWA ServiceWorker active:', registration.scope);
        })
        .catch((err) => {
          console.warn('SuPuja Creations ServiceWorker notice:', err);
        });
    }

    // 3. Capture beforeinstallprompt event for Android & Desktop Chrome
    const handleBeforeInstallPrompt = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setIsInstallable(true);
      // Auto-show floating install bar if not dismissed before
      const dismissed = localStorage.getItem('pwa_install_dismissed');
      if (!dismissed) {
        setShowBanner(true);
      }
    };

    // 4. Capture appinstalled event
    const handleAppInstalled = () => {
      setInstalled(true);
      setIsInstallable(false);
      setShowBanner(false);
      setDeferredPrompt(null);
      console.log('SPC Workplace was successfully installed as PWA!');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallClick = async () => {
    if (!deferredPrompt) {
      // For iOS Safari or when prompt is not available
      alert("To install on iOS / Safari:\n1. Tap the Share button ⎋ at bottom\n2. Tap 'Add to Home Screen' ➕");
      return;
    }

    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstalled(true);
      setShowBanner(false);
    }
    setDeferredPrompt(null);
  };

  const handleDismiss = () => {
    setShowBanner(false);
    localStorage.setItem('pwa_install_dismissed', 'true');
  };

  // If already standalone or not installable and banner hidden, render nothing
  if (isStandalone || installed || !showBanner) {
    return null;
  }

  return (
    <div className="fixed bottom-[calc(16px+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-[var(--z-toast,11000)] w-[calc(100%-32px)] max-w-[420px] bg-slate-900/95 backdrop-blur-md text-white px-4 py-3 rounded-2xl shadow-2xl border border-solid border-slate-700/80 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 overflow-hidden">
        <div className="w-10 h-10 rounded-[10px] bg-accent flex items-center justify-center shrink-0">
          <Smartphone className="w-[22px] h-[22px] text-white" />
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-bold truncate">
            Install SuPuja Creations App
          </span>
          <span className="text-[11px] text-slate-400">
            Fast mobile & offline access
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={handleInstallClick}
          className="crm-saas-btn-primary border-0 px-3.5 py-2 text-xs cursor-pointer inline-flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5" />
          Install
        </button>
        <button
          type="button"
          data-flat="true"
          onClick={handleDismiss}
          className="bg-transparent hover:bg-white/10 text-slate-400 hover:text-white border-0 p-1.5 cursor-pointer rounded-md flex items-center justify-center transition-colors"
          title="Dismiss"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
