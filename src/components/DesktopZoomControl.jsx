'use client';

import { useState, useEffect, useCallback } from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Monitor, ChevronRight, ChevronLeft } from 'lucide-react';

export default function DesktopZoomControl({ variant = 'floating' } = {}) {
  const [zoomPercent, setZoomPercent] = useState(100);
  const [screenRes, setScreenRes] = useState({ width: 0, height: 0 });
  const [isCollapsed, setIsCollapsed] = useState(true);
  const [isClient, setIsClient] = useState(false);

  // Initialize screen resolution and saved zoom level
  useEffect(() => {
    setIsClient(true);
    const updateRes = () => {
      const w = window.innerWidth || window.screen?.width || 0;
      const h = window.innerHeight || window.screen?.height || 0;
      setScreenRes({ width: w, height: h });
      if (w > 0 && w < 768 && !window.desktopApp?.getZoom) {
        document.documentElement.style.zoom = '';
      }
    };
    updateRes();
    window.addEventListener('resize', updateRes);

    // Check if running inside Desktop Electron App
    if (typeof window !== 'undefined' && window.desktopApp?.getZoom) {
      window.desktopApp.getZoom().then((currentZoom) => {
        if (currentZoom) setZoomPercent(currentZoom);
      }).catch(() => {});

      if (window.desktopApp.onZoomChanged) {
        window.desktopApp.onZoomChanged((newZoom) => {
          setZoomPercent(newZoom);
        });
      }
    } else if (window.innerWidth < 768) {
      document.documentElement.style.zoom = '';
    } else {
      // Running in standard Web Browser: restore saved CSS zoom
      try {
        const saved = localStorage.getItem('spc_user_zoom');
        if (saved) {
          const parsed = parseInt(saved, 10);
          if (parsed >= 60 && parsed <= 160) {
            setZoomPercent(parsed);
            document.documentElement.style.zoom = `${parsed / 100}`;
          }
        }
      } catch (_e) {}
    }

    const onZoomEvent = (e) => {
      const next = Number(e?.detail);
      if (Number.isFinite(next) && next >= 60 && next <= 160) {
        setZoomPercent(next);
      }
    };
    window.addEventListener('spc_zoom_changed', onZoomEvent);

    return () => {
      window.removeEventListener('resize', updateRes);
      window.removeEventListener('spc_zoom_changed', onZoomEvent);
    };
  }, []);

  const applyZoom = useCallback((newPercent) => {
    const clamped = Math.max(60, Math.min(160, newPercent));
    setZoomPercent(clamped);

    if (typeof window !== 'undefined') {
      if (window.desktopApp?.setZoom) {
        window.desktopApp.setZoom(clamped);
      } else {
        document.documentElement.style.zoom = `${clamped / 100}`;
        try {
          localStorage.setItem('spc_user_zoom', clamped.toString());
        } catch (_e) {}
      }
      try {
        window.dispatchEvent(new CustomEvent('spc_zoom_changed', { detail: clamped }));
      } catch (_e) {}
    }
  }, []);

  const handleZoomIn = () => applyZoom(zoomPercent + 10);
  const handleZoomOut = () => applyZoom(zoomPercent - 10);
  const handleReset = () => applyZoom(100);

  if (variant === 'headless') return null;

  if (!isClient || (screenRes.width > 0 && screenRes.width < 768)) return null;

  if (variant === 'profile') {
    return (
      <div className="desktop-only border-0 border-t border-solid border-line mt-2 pt-2.5 pb-1 px-4">
        <div className="flex items-center justify-between text-[0.78rem] mb-2">
          <span className="flex items-center gap-1.5 font-semibold text-ink">
            <Monitor size={14} className="text-accent shrink-0" />
            Screen Size
          </span>
          <span className="text-[0.74rem] text-muted tabular-nums font-medium">
            {screenRes.width}×{screenRes.height}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 bg-canvas border border-solid border-line rounded-lg p-1">
          <button
            type="button"
            data-flat="true"
            onClick={handleZoomOut}
            disabled={zoomPercent <= 60}
            title="Zoom Out (Ctrl -)"
            className={`border-0 rounded-md w-7 h-7 flex items-center justify-center transition-colors ${
              zoomPercent <= 60
                ? 'bg-transparent text-muted/40 cursor-not-allowed'
                : 'bg-surface hover:bg-raised text-ink cursor-pointer shadow-xs'
            }`}
          >
            <ZoomOut size={13} />
          </button>

          <button
            type="button"
            data-flat="true"
            onClick={handleReset}
            title="Click to Reset Zoom to 100% (Ctrl 0)"
            className={`flex-1 bg-transparent hover:bg-raised border-0 font-bold text-[0.8rem] cursor-pointer px-2 py-1 rounded-md text-center tabular-nums flex items-center justify-center gap-1 transition-colors ${
              zoomPercent === 100 ? 'text-accent' : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            <span>{zoomPercent}%</span>
            {zoomPercent !== 100 && <RotateCcw size={11} className="opacity-80" />}
          </button>

          <button
            type="button"
            data-flat="true"
            onClick={handleZoomIn}
            disabled={zoomPercent >= 160}
            title="Zoom In (Ctrl +)"
            className={`border-0 rounded-md w-7 h-7 flex items-center justify-center transition-colors ${
              zoomPercent >= 160
                ? 'bg-transparent text-muted/40 cursor-not-allowed'
                : 'bg-surface hover:bg-raised text-ink cursor-pointer shadow-xs'
            }`}
          >
            <ZoomIn size={13} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`desktop-zoom-control fixed bottom-4 left-4 z-[var(--z-floating,9000)] flex items-center bg-slate-900/90 backdrop-blur-md border border-solid border-white/12 rounded-full shadow-2xl text-slate-50 text-[0.82rem] select-none transition-all duration-200 ${
        isCollapsed ? 'py-1 pr-2.5 pl-2' : 'py-1 pr-1.5 pl-3'
      }`}
      title={`Screen Size: ${screenRes.width} × ${screenRes.height} | Current Zoom: ${zoomPercent}%`}
    >
      {/* Collapsed Pill */}
      {isCollapsed ? (
        <button
          type="button"
          data-flat="true"
          onClick={() => setIsCollapsed(false)}
          className="bg-transparent border-0 text-slate-400 hover:text-slate-100 cursor-pointer flex items-center gap-1.5 p-0 text-[0.8rem] font-semibold transition-colors"
        >
          <Monitor size={14} className="text-sky-400" />
          <span className="text-slate-200 tabular-nums">{zoomPercent}%</span>
          <ChevronRight size={14} className="text-slate-500" />
        </button>
      ) : (
        /* Expanded Controls */
        <div className="flex items-center gap-2">
          {/* Screen Size Badge */}
          <div className="flex items-center gap-1.5 pr-1.5 border-r border-solid border-white/12 text-slate-400 text-xs font-medium tabular-nums">
            <Monitor size={13} className="text-sky-400" />
            <span>{screenRes.width}×{screenRes.height}</span>
          </div>

          {/* Zoom Out Button */}
          <button
            type="button"
            data-flat="true"
            onClick={handleZoomOut}
            disabled={zoomPercent <= 60}
            title="Zoom Out (Ctrl -)"
            className={`bg-white/10 border-0 rounded-full w-[26px] h-[26px] flex items-center justify-center transition-colors ${
              zoomPercent <= 60
                ? 'text-slate-600 cursor-not-allowed'
                : 'text-slate-50 cursor-pointer hover:bg-white/20'
            }`}
          >
            <ZoomOut size={13} />
          </button>

          {/* Current Zoom Percentage (Click to Reset) */}
          <button
            type="button"
            data-flat="true"
            onClick={handleReset}
            title="Click to Reset Zoom to 100% (Ctrl 0)"
            className={`bg-transparent hover:bg-white/10 border-0 font-bold text-[0.82rem] cursor-pointer px-1.5 py-0.5 rounded-md min-w-[46px] text-center tabular-nums transition-colors ${
              zoomPercent === 100 ? 'text-sky-400' : 'text-amber-400'
            }`}
          >
            {zoomPercent}%
          </button>

          {/* Zoom In Button */}
          <button
            type="button"
            data-flat="true"
            onClick={handleZoomIn}
            disabled={zoomPercent >= 160}
            title="Zoom In (Ctrl +)"
            className={`bg-white/10 border-0 rounded-full w-[26px] h-[26px] flex items-center justify-center transition-colors ${
              zoomPercent >= 160
                ? 'text-slate-600 cursor-not-allowed'
                : 'text-slate-50 cursor-pointer hover:bg-white/20'
            }`}
          >
            <ZoomIn size={13} />
          </button>

          {/* Collapse Button */}
          <button
            type="button"
            data-flat="true"
            onClick={() => setIsCollapsed(true)}
            title="Minimize Zoom Bar"
            className="bg-transparent border-0 text-slate-500 hover:text-slate-200 cursor-pointer flex items-center justify-center p-0.5 ml-0.5 transition-colors"
          >
            <ChevronLeft size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
