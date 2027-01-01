'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  MapPin, RefreshCw, Settings, CheckCircle2, AlertTriangle,
  WifiOff, X, Navigation, Crosshair
} from 'lucide-react';
import {
  formatGpsLocationLabel,
  getBestHighAccuracyGPS,
  openNativeAttendanceSettings,
  readLastRealGpsFix,
  readNativeFieldTrackerDiagnostics,
  saveLastRealGpsFix
} from '@/utils/geoAttendance';

const DEFAULT_CENTER = [30.8989, 75.9217];

const IST_CLOCK = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true
});

function formatRelativeAge(ts) {
  if (!ts || !Number.isFinite(Number(ts))) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - Number(ts)) / 1000));
  if (diffSec < 10) return 'abhi abhi';
  if (diffSec < 60) return `${diffSec}s pehle`;
  const mins = Math.round(diffSec / 60);
  if (mins < 60) return `${mins} min pehle`;
  const hrs = Math.round(mins / 60);
  return `${hrs}h pehle`;
}

function isNativeMobileApp() {
  return typeof window !== 'undefined' && Boolean(window.Capacitor?.isNativePlatform?.());
}

function loadLeafletAssets() {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      resolve(false);
      return;
    }
    if (window.L) {
      resolve(true);
      return;
    }

    if (!document.getElementById('leaflet-css')) {
      const link = document.createElement('link');
      link.id = 'leaflet-css';
      link.rel = 'stylesheet';
      link.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
      link.onerror = () => {
        link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      };
      document.head.appendChild(link);
    }

    const existing = document.getElementById('leaflet-js');
    if (existing) {
      const onDone = () => resolve(Boolean(window.L));
      existing.addEventListener('load', onDone, { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      setTimeout(() => resolve(Boolean(window.L)), 4000);
      return;
    }

    const script = document.createElement('script');
    script.id = 'leaflet-js';
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.L));
    script.onerror = () => {
      const fallback = document.createElement('script');
      fallback.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
      fallback.async = true;
      fallback.onload = () => resolve(Boolean(window.L));
      fallback.onerror = () => resolve(false);
      document.head.appendChild(fallback);
    };
    document.head.appendChild(script);
  });
}

function getBlockedPermissionMessage(isNative) {
  if (isNative) {
    return 'Location permission block hai. App Settings me "Allow all the time" enable karein, phir Retry GPS dabayein.';
  }
  return 'Browser me Location block hai. Address bar ke location icon (slashed pin) par click karke Allow karein, phir Retry GPS dabayein.';
}

/**
 * Reusable Live Mini GPS Diagnostic Map Popup shown only when Punch In/Out
 * hits a GPS timeout, weak indoor signal, GPS switch OFF, or permission block.
 * Styled exclusively with CRM theme tokens so Light, Warm & Dark themes match seamlessly.
 */
export default function PunchGpsDiagnosticModal(props) {
  if (!props.isOpen) return null;
  const resetKey = `${props.punchType || 'IN'}:${props.issue?.reason || 'init'}:${props.issue?.error || ''}`;
  return <PunchGpsDiagnosticModalBody key={resetKey} {...props} />;
}

function PunchGpsDiagnosticModalBody({
  isOpen,
  onClose,
  punchType = 'IN',
  issue = null,
  trackingPolicy = 'LIVE_TRACKING',
  onPunchWithCoords = null
}) {
  const isNative = isNativeMobileApp();
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const circleRef = useRef(null);
  const liveFixRef = useRef(null);

  const [leafletReady, setLeafletReady] = useState(() => Boolean(typeof window !== 'undefined' && window.L));
  const [mapLoadFailed, setMapLoadFailed] = useState(false);
  const [searching, setSearching] = useState(false);
  const [liveFix, setLiveFix] = useState(null);
  const [lastKnown, setLastKnown] = useState(() => issue?.lastKnownFix || readLastRealGpsFix(Infinity));
  const [diag, setDiag] = useState(() => issue?.diagnostics || null);
  const [errorReason, setErrorReason] = useState(() => issue?.reason || 'timeout');
  const [statusMessage, setStatusMessage] = useState(() => {
    if (!isNative && (issue?.reason === 'denied' || issue?.reason === 'bg_permission')) {
      return getBlockedPermissionMessage(false);
    }
    return issue?.error || 'Live GPS location verify ki ja rahi hai...';
  });
  const [lastCheckedLabel, setLastCheckedLabel] = useState('');
  const [punchingNow, setPunchingNow] = useState(false);

  // Load Leaflet assets once when modal opens
  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    loadLeafletAssets().then((ok) => {
      if (!active) return;
      setLeafletReady(ok);
      setMapLoadFailed(!ok);
    });
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Keep liveFixRef synced so watchPosition/Retry never overwrite a sharp fix with a coarse ±2000m hit
  const applyLiveFix = useCallback((candidate) => {
    const prev = liveFixRef.current;
    const prevFresh = prev && Number.isFinite(Number(prev.timestamp)) && (Date.now() - Number(prev.timestamp)) <= 30000;
    const prevAcc = prev && Number.isFinite(Number(prev.accuracy)) ? Number(prev.accuracy) : Infinity;
    const nextAcc = candidate && Number.isFinite(Number(candidate.accuracy)) ? Number(candidate.accuracy) : Infinity;
    if (prevFresh && nextAcc > prevAcc && prevAcc <= 100) {
      return prev;
    }
    const normalized = {
      ...candidate,
      accuracy: candidate.accuracy != null && Number.isFinite(Number(candidate.accuracy)) ? Math.round(Number(candidate.accuracy)) : null
    };
    liveFixRef.current = normalized;
    saveLastRealGpsFix(normalized);
    setLiveFix(normalized);
    setLastKnown(normalized);
    setErrorReason(null);
    setDiag((p) => ({
      ...(p || {}),
      webPermState: 'granted',
      gpsProviderEnabled: p?.gpsProviderEnabled ?? true
    }));
    const isCoarse = normalized.accuracy != null && normalized.accuracy > 100;
    setStatusMessage(
      isCoarse
        ? `Location coarse hai (±${normalized.accuracy}m, cell-tower). Phone App Settings me "Use precise location" ON karein aur khuli jagah par Retry GPS dabayein.`
        : normalized.accuracy != null && normalized.accuracy > 50
          ? `Weak indoor GPS mila (±${normalized.accuracy}m) — khuli jagah par Retry GPS se accuracy behtar hogi.`
          : `Accurate GPS ready (±${normalized.accuracy ?? 15}m) — ab punch karein!`
    );
    return normalized;
  }, []);

  // Load native & browser permission state immediately on modal open so Permission never stays stuck at "Pending"
  useEffect(() => {
    if (!isOpen) return undefined;
    let active = true;
    (async () => {
      try {
        const nativeDiag = await readNativeFieldTrackerDiagnostics(3500);
        if (active && nativeDiag.isNative && nativeDiag.available) {
          setDiag((prev) => ({ ...(prev || {}), ...nativeDiag }));
        }
      } catch {}
      try {
        if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
          const permRes = await navigator.permissions.query({ name: 'geolocation' });
          if (active && permRes?.state) {
            setDiag((prev) => ({ ...(prev || {}), webPermState: permRes.state }));
          }
        }
      } catch {}
    })();
    return () => { active = false; };
  }, [isOpen]);

  const refreshDiagnosticsAndLocation = useCallback(async () => {
    const startMs = Date.now();
    setSearching(true);
    try {
      const nativeNow = isNativeMobileApp();
      const nativeDiag = await readNativeFieldTrackerDiagnostics(3500);
      if (nativeDiag.isNative && nativeDiag.available) {
        setDiag((prev) => ({ ...(prev || {}), ...nativeDiag }));
        if (nativeDiag.gpsProviderEnabled === false) {
          setErrorReason('gps_off');
          setStatusMessage('Phone ka GPS / Location switch OFF hai. ON karke Retry GPS dabayein.');
          return;
        }
        if (trackingPolicy === 'LIVE_TRACKING' && !nativeDiag.hasBackgroundLocation) {
          setErrorReason('bg_permission');
          setStatusMessage(getBlockedPermissionMessage(true));
          return;
        }
      }

      // Check browser permission API explicitly so Retry reacts cleanly on Chrome/Edge
      let webPermState = 'unknown';
      try {
        if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
          const permRes = await navigator.permissions.query({ name: 'geolocation' });
          webPermState = permRes?.state || 'unknown';
          setDiag((prev) => ({ ...(prev || {}), webPermState }));
          if (webPermState === 'denied') {
            setErrorReason('denied');
            setStatusMessage(getBlockedPermissionMessage(nativeNow));
            return;
          }
        }
      } catch {}

      // Force fresh high-accuracy satellite / native FusedLocation GPS (never 60s cached coarse cell-tower fix)
      const gps = await getBestHighAccuracyGPS({ timeoutMs: 10000, targetAccuracy: 50, maxAgeMs: 30000 });

      if (gps?.success) {
        applyLiveFix({
          lat: gps.latitude,
          lng: gps.longitude,
          accuracy: gps.accuracy ?? null,
          timestamp: gps.timestamp || Date.now()
        });
      } else if (gps?.isPermissionDenied || gps?.errorCode === 1) {
        setErrorReason('denied');
        setDiag((prev) => ({ ...(prev || {}), webPermState: 'denied', locationMode: 'denied' }));
        setStatusMessage(getBlockedPermissionMessage(nativeNow));
      } else if (gps?.isPositionUnavailable) {
        setErrorReason('gps_off');
        setStatusMessage('Phone GPS location unavailable hai. Location switch aur Google Location Accuracy ON karein.');
      } else {
        setErrorReason('timeout');
        setStatusMessage('Indoor GPS signal weak hai. Window ya khuli jagah par 5 second ruk kar Retry GPS dabayein.');
      }
    } finally {
      // Guarantee >=350ms spinner feedback so Retry click always feels responsive
      const elapsed = Date.now() - startMs;
      if (elapsed < 350) {
        await new Promise((resolve) => setTimeout(resolve, 350 - elapsed));
      }
      setLastCheckedLabel(IST_CLOCK.format(new Date()).toUpperCase());
      setSearching(false);
    }
  }, [trackingPolicy, applyLiveFix]);

  // Auto-watch high-accuracy live geolocation while popup is open (updates map pin + circle in real time)
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined' || !navigator?.geolocation) return undefined;
    let watchId = null;
    try {
      watchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (!pos?.coords) return;
          applyLiveFix({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracy: pos.coords.accuracy != null ? Number(pos.coords.accuracy) : null,
            timestamp: pos.timestamp || Date.now()
          });
        },
        (err) => {
          if (err?.code === 1) {
            setErrorReason('denied');
          } else if (err?.code === 2) {
            setErrorReason('gps_off');
          }
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
      );
    } catch {}
    return () => {
      if (watchId !== null) {
        try { navigator.geolocation.clearWatch(watchId); } catch {}
      }
    };
  }, [isOpen, applyLiveFix]);

  // Mount & update Leaflet mini map
  useEffect(() => {
    if (!isOpen || !leafletReady || !mapContainerRef.current || !window.L) return undefined;
    const L = window.L;
    const displayPoint = liveFix || lastKnown;
    const center = displayPoint ? [displayPoint.lat, displayPoint.lng] : DEFAULT_CENTER;
    const zoom = displayPoint ? 16 : 12;

    if (!mapInstanceRef.current) {
      const map = L.map(mapContainerRef.current, {
        center,
        zoom,
        zoomControl: false,
        attributionControl: false
      });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19
      }).addTo(map);
      mapInstanceRef.current = map;
      setTimeout(() => {
        try { map.invalidateSize(); } catch {}
      }, 180);
    }

    const map = mapInstanceRef.current;
    if (markerRef.current) {
      try { map.removeLayer(markerRef.current); } catch {}
      markerRef.current = null;
    }
    if (circleRef.current) {
      try { map.removeLayer(circleRef.current); } catch {}
      circleRef.current = null;
    }

    if (displayPoint) {
      const isLive = Boolean(liveFix);
      const acc = Number(displayPoint.accuracy || 50);
      const color = !isLive ? '#dc2626' : acc <= 30 ? '#16a34a' : '#d97706';
      const radius = Math.min(Math.max(acc, 18), 260);

      circleRef.current = L.circle([displayPoint.lat, displayPoint.lng], {
        radius,
        color,
        weight: 2,
        dashArray: isLive ? null : '6 5',
        fillColor: color,
        fillOpacity: isLive ? 0.18 : 0.1
      }).addTo(map);

      markerRef.current = L.circleMarker([displayPoint.lat, displayPoint.lng], {
        radius: 8,
        color: '#ffffff',
        weight: 3,
        fillColor: color,
        fillOpacity: 1
      }).addTo(map);

      map.setView([displayPoint.lat, displayPoint.lng], acc > 500 ? 14 : acc > 120 ? 15 : 17, { animate: true });
    }
  }, [isOpen, leafletReady, liveFix, lastKnown]);

  // Destroy map cleanly on close
  useEffect(() => {
    if (isOpen) return;
    if (mapInstanceRef.current) {
      try { mapInstanceRef.current.remove(); } catch {}
      mapInstanceRef.current = null;
      markerRef.current = null;
      circleRef.current = null;
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const gpsSwitchOk = diag?.gpsProviderEnabled === true;
  const gpsSwitchOff = diag?.gpsProviderEnabled === false || errorReason === 'gps_off';
  const permOk =
    trackingPolicy === 'LIVE_TRACKING'
      ? (diag?.hasBackgroundLocation === true || diag?.locationMode === 'all_the_time' || (!isNative && diag?.webPermState === 'granted'))
      : (diag?.webPermState === 'granted' || diag?.hasForegroundLocation === true);
  const permBlocked = errorReason === 'denied' || errorReason === 'bg_permission' || diag?.locationMode === 'denied';
  const isCoarseFix = Boolean(liveFix && liveFix.accuracy != null && liveFix.accuracy > 100);
  const permWhileUsing = trackingPolicy === 'LIVE_TRACKING' && !permOk && diag?.hasForegroundLocation === true;
  const settingsMode = gpsSwitchOff ? 'location' : ((permBlocked || (isNative && (isCoarseFix || permWhileUsing))) ? 'app' : null);

  const canPunchNow = Boolean(liveFix && !gpsSwitchOff && !permBlocked);
  const activePoint = liveFix || lastKnown;
  const punchLabel = punchType === 'OUT'
    ? (isCoarseFix ? 'Try Punch Out' : 'Punch Out Now')
    : (isCoarseFix ? 'Try Punch In' : 'Punch In Now');

  const pillStyle = (tone) => {
    if (tone === 'healthy') {
      return {
        background: 'var(--spc-view-success-bg, rgba(22, 163, 74, 0.1))',
        borderColor: 'var(--spc-view-success-border, rgba(22, 163, 74, 0.35))',
        color: 'var(--spc-view-success, #15803d)'
      };
    }
    if (tone === 'danger') {
      return {
        background: 'var(--spc-view-danger-bg, rgba(220, 38, 38, 0.1))',
        borderColor: 'var(--spc-view-danger-border, rgba(220, 38, 38, 0.35))',
        color: 'var(--spc-view-danger, #b91c1c)'
      };
    }
    if (tone === 'warning') {
      return {
        background: 'var(--spc-view-warning-bg, rgba(217, 119, 6, 0.12))',
        borderColor: 'var(--spc-view-warning-border, rgba(217, 119, 6, 0.35))',
        color: 'var(--spc-view-warning, #b45309)'
      };
    }
    return {
      background: 'var(--spc-raised, var(--bg-primary, #f7f4ee))',
      borderColor: 'var(--spc-line, var(--border-light, #e4dcd0))',
      color: 'var(--spc-text, var(--text-primary, #282521))'
    };
  };

  const handleConfirmPunch = async () => {
    if (!canPunchNow || !onPunchWithCoords || punchingNow) return;
    setPunchingNow(true);
    try {
      await onPunchWithCoords({
        lat: liveFix.lat,
        lng: liveFix.lng,
        accuracy: liveFix.accuracy,
        location: formatGpsLocationLabel(liveFix.lat, liveFix.lng),
        method: 'GPS_PUNCH'
      });
    } finally {
      setPunchingNow(false);
    }
  };

  return (
    <div
      className="crm-saas-modal-backdrop fixed inset-0 z-[10050] flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Live GPS Location Diagnostic"
    >
      <div
        className="crm-saas-modal w-full max-w-[420px] rounded-2xl overflow-hidden shadow-2xl border border-solid border-line bg-surface text-ink"
      >
        {/* Header */}
        <div className="px-4 py-3 border-0 border-b border-solid border-line flex items-center justify-between gap-2 bg-surface">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border border-solid"
              style={pillStyle(canPunchNow ? 'healthy' : 'warning')}
            >
              <Navigation size={16} />
            </span>
            <div className="min-w-0">
              <h3 className="m-0 text-sm font-bold leading-tight truncate text-ink">GPS Location Check</h3>
              <p className="m-0 text-[11px] text-muted truncate">
                {canPunchNow ? 'Location ready — punch complete karein' : 'Aapki live location verify ho rahi hai'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close GPS check"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-muted hover:text-ink bg-raised hover:opacity-90 border border-solid border-line cursor-pointer shrink-0"
          >
            <X size={15} />
          </button>
        </div>

        {/* Live Mini Map */}
        <div className="relative h-[210px] w-full bg-raised border-0 border-b border-solid border-line">
          {!mapLoadFailed ? (
            <div ref={mapContainerRef} className="w-full h-full" />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-muted gap-1.5 px-4 text-center">
              <WifiOff size={24} />
              <span className="text-xs font-semibold text-ink">Map preview offline hai</span>
              {activePoint && (
                <span className="text-[11px] tabular-nums">
                  {activePoint.lat.toFixed(4)}, {activePoint.lng.toFixed(4)}
                </span>
              )}
            </div>
          )}

          {/* Top status badge on map */}
          <div className="absolute top-2.5 left-2.5 right-2.5 z-[400] flex items-center justify-between gap-2 pointer-events-none">
            <span
              className="px-2.5 py-1 rounded-full text-[11px] font-bold shadow-sm border border-solid backdrop-blur-[2px]"
              style={{
                background: liveFix
                  ? (liveFix.accuracy != null && liveFix.accuracy > 50 ? '#fffbeb' : '#ecfdf5')
                  : '#fef2f2',
                borderColor: liveFix
                  ? (liveFix.accuracy != null && liveFix.accuracy > 50 ? '#fcd34d' : '#86efac')
                  : '#fecaca',
                color: liveFix
                  ? (liveFix.accuracy != null && liveFix.accuracy > 50 ? '#92400e' : '#166534')
                  : '#b91c1c'
              }}
            >
              {liveFix
                ? `● Live ${liveFix.accuracy != null ? `±${liveFix.accuracy}m` : 'GPS'}`
                : (lastKnown ? `○ Last pin (${formatRelativeAge(lastKnown.timestamp)})` : '○ GPS Signal Nahi Mila')}
            </span>
          </div>

          {searching && (
            <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-[400] px-3 py-1 rounded-full bg-surface text-ink border border-solid border-line text-[11px] font-bold flex items-center gap-1.5 shadow-md">
              <RefreshCw size={12} className="animate-spin" />
              <span>Signal check ho raha hai...</span>
            </div>
          )}
        </div>

        {/* Status Pills & Banner */}
        <div className="p-3.5 space-y-3 bg-surface">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div
              className="rounded-xl px-2 py-2 border border-solid text-[11px]"
              style={pillStyle(gpsSwitchOff ? 'danger' : gpsSwitchOk ? 'healthy' : 'neutral')}
            >
              <div className="font-semibold opacity-80">GPS Switch</div>
              <div className="font-bold mt-0.5">{gpsSwitchOff ? 'OFF ✗' : gpsSwitchOk ? 'ON ✓' : 'Check'}</div>
            </div>
            <div
              className="rounded-xl px-2 py-2 border border-solid text-[11px]"
              style={pillStyle(permBlocked ? 'danger' : permOk ? 'healthy' : permWhileUsing ? 'warning' : 'neutral')}
            >
              <div className="font-semibold opacity-80">Permission</div>
              <div className="font-bold mt-0.5">{permBlocked ? 'Blocked ✗' : permOk ? 'Allowed ✓' : permWhileUsing ? 'While using' : 'Pending'}</div>
            </div>
            <div
              className="rounded-xl px-2 py-2 border border-solid text-[11px]"
              style={pillStyle(liveFix ? (liveFix.accuracy != null && liveFix.accuracy > 50 ? 'warning' : 'healthy') : 'warning')}
            >
              <div className="font-semibold opacity-80">Signal</div>
              <div className="font-bold mt-0.5">{liveFix ? `±${liveFix.accuracy ?? 15}m` : 'Weak/No'}</div>
            </div>
          </div>

          <div
            className="rounded-xl px-3 py-2.5 text-xs font-medium flex items-start gap-2 border border-solid"
            style={pillStyle(canPunchNow && !isCoarseFix ? 'healthy' : (permBlocked || gpsSwitchOff ? 'danger' : 'warning'))}
          >
            {canPunchNow && !isCoarseFix ? <CheckCircle2 size={15} className="shrink-0 mt-0.5" /> : <AlertTriangle size={15} className="shrink-0 mt-0.5" />}
            <div className="min-w-0 leading-snug">
              <div>{statusMessage}</div>
              {lastCheckedLabel && (
                <div className="text-[11px] opacity-80 mt-1 tabular-nums">
                  Last checked: {lastCheckedLabel} IST
                </div>
              )}
              {activePoint && !liveFix && (
                <div className="text-[11px] opacity-80 mt-0.5 tabular-nums flex items-center gap-1">
                  <MapPin size={11} />
                  <span>Last fix: {activePoint.lat.toFixed(4)}, {activePoint.lng.toFixed(4)} ({formatRelativeAge(activePoint.timestamp)})</span>
                </div>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col gap-2">
            {canPunchNow && (
              <button
                type="button"
                disabled={punchingNow}
                onClick={handleConfirmPunch}
                className={`w-full py-2.5 px-4 rounded-xl border-0 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-70 shadow-sm ${
                  isCoarseFix ? 'bg-amber-600 hover:bg-amber-700' : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {punchingNow ? <RefreshCw size={14} className="animate-spin" /> : (isCoarseFix ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />)}
                <span>{punchingNow ? 'Punching...' : `${punchLabel} (${liveFix.accuracy != null ? `±${liveFix.accuracy}m` : 'GPS'})`}</span>
              </button>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={searching}
                onClick={() => void refreshDiagnosticsAndLocation()}
                className="flex-1 py-2.5 px-3 rounded-xl border border-solid border-line bg-raised text-ink hover:opacity-90 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-70 shadow-xs transition"
              >
                <Crosshair size={14} className={searching ? 'animate-spin' : ''} />
                <span>{searching ? 'Checking...' : 'Retry GPS'}</span>
              </button>

              {settingsMode && isNative && (
                <button
                  type="button"
                  onClick={() => void openNativeAttendanceSettings(settingsMode)}
                  className="flex-1 py-2.5 px-3 rounded-xl border-0 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-xs transition"
                >
                  <Settings size={14} />
                  <span>{settingsMode === 'location' ? 'GPS Settings' : 'App Settings'}</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full py-1.5 text-xs font-semibold text-muted hover:text-ink bg-transparent border-0 cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
