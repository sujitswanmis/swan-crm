'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Users, Radio, Signal, Clock, Battery, BatteryCharging,
  Navigation, Search, Filter, RefreshCw, Maximize2, Minimize2,
  Layers, MapPin, LocateFixed, Eye, ChevronDown, X, ArrowUpRight,
  ShieldCheck, AlertTriangle, Play, CheckCircle2, Check
} from 'lucide-react';
import { resolveLocationName } from '@/app/actions/liveTracking';
import { KNOWN_BRANCH_ALIAS_MAP, STANDARD_SWAN_BRANCH_MAP } from '@/utils/branchAccess';
import { TrackingMetrics } from './FieldTrackingDashboardUI';
import styles from './LiveTrackingDashboard.module.css';

const IGNORED_WORK_LOCATIONS = new Set(['none', 'wfh', 'na', 'n/a', 'remote', 'field', '-']);

// Leaflet reprojects the existing vectors during a pinch. Keep those layers
// mounted until the final projection is ready. React effect cleanup cancels
// superseded updates, so only the latest refresh for each effect is applied.
export function createTrackingZoomGuard(map) {
  let zooming = false;
  let frame = null;
  let disposed = false;
  const pending = new Set();
  const start = () => {
    zooming = true;
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
  };
  const end = () => {
    if (!zooming || frame !== null) return;
    frame = requestAnimationFrame(() => {
      frame = null;
      zooming = false;
      for (const run of pending) {
        if (zooming) break;
        pending.delete(run);
        run();
      }
    });
  };
  map.on('zoomstart', start);
  map.on('zoomend', end);
  // A pinch that returns to its starting scale can reset the view
  // without a final change in zoom level.
  map.on('viewreset', end);
  return {
    get busy() { return zooming; },
    schedule(update) {
      if (disposed) return;
      if (!zooming) return update();
      let cleanup;
      const run = () => { cleanup = update(); };
      pending.add(run);
      return () => {
        pending.delete(run);
        cleanup?.();
      };
    },
    dispose() {
      disposed = true;
      map.off('zoomstart', start);
      map.off('zoomend', end);
      map.off('viewreset', end);
      if (frame !== null) cancelAnimationFrame(frame);
      pending.clear();
    }
  };
}

export function resolveDisplayBranchName(emp = {}, livePing = null) {
  const candidates = [
    livePing?.branch_name,
    emp?.branch_name,
    emp?.module_access?.branch_name,
    livePing?.branch_code,
    emp?.branch_code,
    emp?.module_access?.branch_code,
    emp?.company,
    livePing?.company,
    emp?.company_name
  ]
    .map(v => String(v || '').trim())
    .filter(v => v && !IGNORED_WORK_LOCATIONS.has(v.toLowerCase()));

  for (const cand of candidates) {
    const upper = cand.toUpperCase();
    for (const [key, info] of Object.entries(STANDARD_SWAN_BRANCH_MAP)) {
      const aliases = KNOWN_BRANCH_ALIAS_MAP[key] || [];
      if (
        key.toUpperCase() === upper ||
        info.branch_code.toUpperCase() === upper ||
        info.branch_name.toUpperCase() === upper ||
        aliases.some(a => a.toUpperCase() === upper)
      ) {
        return info.branch_name;
      }
    }
  }

  const explicit = [livePing?.branch_name, emp?.branch_name, emp?.module_access?.branch_name]
    .map(v => String(v || '').trim())
    .find(v => v && !IGNORED_WORK_LOCATIONS.has(v.toLowerCase()));
  if (explicit) return explicit;

  const workLoc = String(emp?.work_location_name || '').trim();
  if (workLoc && !IGNORED_WORK_LOCATIONS.has(workLoc.toLowerCase())) return workLoc;

  return 'Main Branch';
}

const IST_TIME_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true
});

const IST_DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric'
});

function formatISTTime(dateStr) {
  if (!dateStr) return 'Unavailable';
  const d = new Date(dateStr);
  return Number.isFinite(d.getTime()) ? IST_TIME_FMT.format(d).toUpperCase() : 'Unavailable';
}

function getMinutesAgo(dateStr, nowMs) {
  if (!dateStr) return null;
  const t = new Date(dateStr).getTime();
  if (!Number.isFinite(t) || t <= 0) return null;
  return Math.max(0, Math.floor((nowMs - t) / 60000));
}

function formatAge(dateStr, nowMs) {
  const mins = getMinutesAgo(dateStr, nowMs);
  if (mins == null) return 'No GPS data';
  if (mins < 1) return 'Just now';
  if (mins === 1) return '1m ago';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return `${hrs}h${remMins > 0 ? ` ${remMins}m` : ''} ago`;
}

function extractCleanEmpCode(emp) {
  const rawCode = emp.emp_code || emp.employee_id || emp.code;
  if (rawCode && typeof rawCode === 'string') {
    const trimmed = rawCode.trim();
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){0,4}$/i.test(trimmed)) {
      return trimmed;
    }
  }
  const nameStr = String(emp.name || emp.emp_name || '');
  const m = nameStr.match(/[-–]\s*([0-9A-Z]{3,8})\s*$/i);
  if (m) return m[1];
  return '';
}

// Configurable Tracking Freshness Thresholds
const LIVE_THRESHOLD_MINS = 2;       // < 2 mins -> Live (Green)
const DELAYED_THRESHOLD_MINS = 10;   // 2 to 10 mins -> Delayed (Yellow)

function getEmployeeTrackingStatus(emp, nowMs) {
  const lastPing = emp.recorded_at || emp.last_ping;
  const mins = getMinutesAgo(lastPing, nowMs);

  if (emp.is_offline || emp.device_status === 'offline') {
    return {
      key: 'offline',
      label: 'Offline',
      color: '#dc2626',
      badgeBg: '#fef2f2',
      badgeBorder: '#fecaca',
      tone: 'critical'
    };
  }

  if (mins == null) {
    return {
      key: 'unavailable',
      label: 'GPS Unavailable',
      color: '#94a3b8',
      badgeBg: '#f1f5f9',
      badgeBorder: '#e2e8f0',
      tone: 'muted'
    };
  }

  if (mins <= LIVE_THRESHOLD_MINS) {
    return {
      key: 'live',
      label: 'Live Online',
      color: '#16a34a',
      badgeBg: '#f0fdf4',
      badgeBorder: '#bbf7d0',
      tone: 'healthy'
    };
  }

  if (mins <= DELAYED_THRESHOLD_MINS) {
    return {
      key: 'delayed',
      label: 'Delayed (2-10m)',
      color: '#d97706',
      badgeBg: '#fffbeb',
      badgeBorder: '#fde68a',
      tone: 'warning'
    };
  }

  return {
    key: 'stale',
    label: 'Stale (>10m)',
    color: '#64748b',
    badgeBg: '#f8fafc',
    badgeBorder: '#e2e8f0',
    tone: 'stale'
  };
}

export default function LiveFleetTrackingTab({
  radarEmployees = [],
  activeEmployeesList = [],
  selectedCompany = 'TNT00001',
  selectedBranch = '',
  tenantId = null,
  effectiveBranchAccess = null,
  adminCompanyFilter = 'All',
  loadingRadar = false,
  onRefresh = () => {},
  onSelectEmployeeForHistory = () => {},
  leafletReady = false,
  toolbarHost,
  summaryHost,
  liveNowMs: initialLiveNowMs = Date.now()
}) {
  const [liveNowMs, setLiveNowMs] = useState(initialLiveNowMs);
  const [selectedUserId, setSelectedUserId] = useState(null);
  const [expandedCluster, setExpandedCluster] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL, LIVE, DELAYED, STALE, MOVING, STATIONARY
  const [mapStyle, setMapStyle] = useState('street'); // street, satellite, light
  const [followLive, setFollowLive] = useState(false);
  const [resolvedAddress, setResolvedAddress] = useState(null);
  const [loadingAddress, setLoadingAddress] = useState(false);

  // Dropdown Open State
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const dropdownRef = useRef(null);
  const searchInputRef = useRef(null);

  // Map DOM & Leaflet Refs
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersLayerRef = useRef(null);
  const zoomGuardRef = useRef(null);
  const addressCacheRef = useRef(new Map());

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsPickerOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutsideClick);
    return () => document.removeEventListener('pointerdown', handleOutsideClick);
  }, []);

  // Focus search input when dropdown opens
  useEffect(() => {
    if (isPickerOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    }
  }, [isPickerOpen]);

  // Keep liveNowMs ticking every 15s to update age labels
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveNowMs(Date.now());
    }, 15000);
    return () => clearInterval(timer);
  }, []);

  // Background Auto-Refresh Polling every 30 seconds
  useEffect(() => {
    const pollInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      onRefresh({ silent: true });
    }, 30000);
    return () => clearInterval(pollInterval);
  }, [onRefresh]);

  // Combine Active Employees with Radar Live Coordinates
  const enrichedFleet = useMemo(() => {
    const radarMap = new Map();
    (radarEmployees || []).forEach(r => {
      const id = String(r.user_id || '').trim();
      if (id) radarMap.set(id, r);
    });

    return (activeEmployeesList || []).map(emp => {
      const id = String(emp.user_id || emp.id || '').trim();
      const live = radarMap.get(id);

      const lat = live?.latitude != null ? Number(live.latitude) : null;
      const lng = live?.longitude != null ? Number(live.longitude) : null;
      const hasValidCoords = lat != null && lng != null && !isNaN(lat) && !isNaN(lng) && (Math.abs(lat) > 0.01 || Math.abs(lng) > 0.01);
      const recordedAt = live?.recorded_at || emp.last_ping || null;
      const speed = live?.speed_kmh != null ? Number(live.speed_kmh) : null;
      const isMoving = live?.is_moving === true || (speed != null && speed >= 3);
      const cleanCode = extractCleanEmpCode(emp);

      return {
        ...emp,
        user_id: id,
        name: emp.name || emp.emp_name || 'Field Executive',
        code: cleanCode,
        phone: emp.phone || emp.emp_mobile || '',
        role: emp.role || 'Field Staff',
        branch_name: resolveDisplayBranchName(emp, live),
        latitude: hasValidCoords ? lat : null,
        longitude: hasValidCoords ? lng : null,
        hasValidCoords,
        recorded_at: recordedAt,
        speed_kmh: speed,
        is_moving: isMoving,
        battery_pct: live?.battery_pct != null ? Number(live.battery_pct) : emp.battery_pct,
        is_charging: live?.is_charging === true,
        network_type: live?.network_type || null,
        signal_bars: live?.signal_bars != null ? Number(live.signal_bars) : null,
        accuracy_meters: live?.accuracy_meters != null ? Number(live.accuracy_meters) : null,
        status: live?.status || 'ACTIVE'
      };
    });
  }, [activeEmployeesList, radarEmployees]);

  // Selected Employee Record
  const selectedEmployee = useMemo(() => {
    if (!selectedUserId) return null;
    return enrichedFleet.find(e => e.user_id === selectedUserId) || null;
  }, [enrichedFleet, selectedUserId]);

  // Resolve human-readable address on employee selection
  useEffect(() => {
    if (!selectedEmployee || !selectedEmployee.hasValidCoords) {
      setResolvedAddress(null);
      return;
    }

    const { latitude: lat, longitude: lng } = selectedEmployee;
    const cacheKey = `${lat.toFixed(4)},${lng.toFixed(4)}`;
    if (addressCacheRef.current.has(cacheKey)) {
      setResolvedAddress(addressCacheRef.current.get(cacheKey));
      return;
    }

    let isMounted = true;
    setLoadingAddress(true);
    resolveLocationName(lat, lng, { fullAddress: true })
      .then(addr => {
        if (!isMounted) return;
        const clean = addr || `Location (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        addressCacheRef.current.set(cacheKey, clean);
        setResolvedAddress(clean);
      })
      .catch(() => {
        if (isMounted) setResolvedAddress(`Coordinates: ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
      })
      .finally(() => {
        if (isMounted) setLoadingAddress(false);
      });

    return () => { isMounted = false; };
  }, [selectedEmployee]);

  // Calculate High-Level Monitoring Metrics
  const metrics = useMemo(() => {
    let total = enrichedFleet.length;
    let liveCount = 0;
    let delayedCount = 0;
    let staleCount = 0;
    let movingCount = 0;
    let stationaryCount = 0;

    enrichedFleet.forEach(emp => {
      const status = getEmployeeTrackingStatus(emp, liveNowMs);
      if (status.key === 'live') liveCount++;
      else if (status.key === 'delayed') delayedCount++;
      else if (status.key === 'stale' || status.key === 'offline') staleCount++;

      if (emp.hasValidCoords) {
        if (emp.is_moving) movingCount++;
        else stationaryCount++;
      }
    });

    return {
      total,
      liveCount,
      delayedCount,
      staleCount,
      movingCount,
      stationaryCount
    };
  }, [enrichedFleet, liveNowMs]);

  // Filtered Options for Search Dropdown
  const dropdownFilteredEmployees = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return enrichedFleet.filter(emp => {
      if (q) {
        const nameMatch = emp.name.toLowerCase().includes(q);
        const codeMatch = String(emp.code).toLowerCase().includes(q);
        const phoneMatch = String(emp.phone).includes(q);
        if (!nameMatch && !codeMatch && !phoneMatch) return false;
      }

      const status = getEmployeeTrackingStatus(emp, liveNowMs);
      if (statusFilter === 'LIVE' && status.key !== 'live') return false;
      if (statusFilter === 'DELAYED' && status.key !== 'delayed') return false;
      if (statusFilter === 'STALE' && status.key !== 'stale' && status.key !== 'offline') return false;
      if (statusFilter === 'MOVING' && (!emp.hasValidCoords || !emp.is_moving)) return false;
      if (statusFilter === 'STATIONARY' && (!emp.hasValidCoords || emp.is_moving)) return false;

      return true;
    });
  }, [enrichedFleet, searchQuery, statusFilter, liveNowMs]);

  // Initialize Leaflet Map with Bounded Dimensions
  useEffect(() => {
    if (!leafletReady || !mapContainerRef.current || mapInstanceRef.current || typeof window === 'undefined' || !window.L) {
      return;
    }

    const L = window.L;
    const defaultCenter = [30.9010, 75.8573]; // Punjab central hub default
    const map = L.map(mapContainerRef.current, {
      center: defaultCenter,
      zoom: 12,
      zoomAnimation: false,
      zoomControl: false,
      attributionControl: false
    });

    // Custom Zoom Controls top-right
    L.control.zoom({ position: 'topright' }).addTo(map);

    // Tile Layer
    const tileUrl = mapStyle === 'satellite'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
      : mapStyle === 'light'
      ? 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    const tileLayer = L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(map);
    map.tileLayerInstance = tileLayer;

    // Feature group for markers
    const markersGroup = L.featureGroup().addTo(map);
    markersLayerRef.current = markersGroup;
    mapInstanceRef.current = map;
    const guard = createTrackingZoomGuard(map);
    zoomGuardRef.current = guard;

    // Invalidate size immediately so tiles render without gray box
    const resizeTimer = setTimeout(() => {
      map.invalidateSize();
    }, 100);

    return () => {
      clearTimeout(resizeTimer);
      guard.dispose();
      zoomGuardRef.current = null;
      markersLayerRef.current = null;
      try {
        map.remove();
        mapInstanceRef.current = null;
      } catch (_) {}
    };
  }, [leafletReady]);

  // Update Map Tile Layer on style change
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !window.L || !map.tileLayerInstance) return;

    const L = window.L;
    const tileUrl = mapStyle === 'satellite'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
      : mapStyle === 'light'
      ? 'https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

    map.removeLayer(map.tileLayerInstance);
    const newLayer = L.tileLayer(tileUrl, { maxZoom: 19 }).addTo(map);
    map.tileLayerInstance = newLayer;
  }, [mapStyle]);

  const prevCenteredUserIdRef = useRef(null);

  // Center Map only when Selected Employee changes or Follow Live is active (preserves manual pan/zoom across 30s refreshes)
  useEffect(() => zoomGuardRef.current?.schedule(() => {
    if (!selectedEmployee || !mapInstanceRef.current) {
      prevCenteredUserIdRef.current = null;
      return;
    }

    const userChanged = prevCenteredUserIdRef.current !== selectedEmployee.user_id;
    if (!userChanged && !followLive) return;

    if (selectedEmployee.hasValidCoords) {
      prevCenteredUserIdRef.current = selectedEmployee.user_id;
      const map = mapInstanceRef.current;
      map.invalidateSize();
      const currentZoom = map.getZoom();
      const targetZoom = Math.max(currentZoom || 16, 17.5);
      map.setView([selectedEmployee.latitude, selectedEmployee.longitude], targetZoom, { animate: true });
    }
  }), [selectedEmployee, followLive, leafletReady]);

  // Render & Update Fleet Markers on Map
  useEffect(() => zoomGuardRef.current?.schedule(() => {
    const map = mapInstanceRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer || !window.L) return;

    const L = window.L;
    layer.clearLayers();

    const employeesWithCoords = enrichedFleet.filter(e => e.hasValidCoords);
    if (employeesWithCoords.length === 0) return;

    const latLngBounds = [];

    // Group close coordinates into clusters
    const thresholdMeters = 40;
    const clusters = [];

    employeesWithCoords.forEach(emp => {
      let addedToCluster = false;
      for (const cl of clusters) {
        const d = map.distance([emp.latitude, emp.longitude], [cl.latitude, cl.longitude]);
        if (d <= thresholdMeters) {
          cl.items.push(emp);
          addedToCluster = true;
          break;
        }
      }
      if (!addedToCluster) {
        clusters.push({
          latitude: emp.latitude,
          longitude: emp.longitude,
          items: [emp]
        });
      }
    });

    clusters.forEach(cl => {
      latLngBounds.push([cl.latitude, cl.longitude]);

      if (cl.items.length > 1) {
        // Render Cluster Bubble (or Spiderfied Individual User Icons if clicked)
        const count = cl.items.length;
        const isClusterExpanded = Boolean(
          (expandedCluster && (
            (Math.abs(expandedCluster.latitude - cl.latitude) < 0.0005 && Math.abs(expandedCluster.longitude - cl.longitude) < 0.0005) ||
            cl.items.some(e => expandedCluster.items?.some(ex => ex.user_id === e.user_id))
          )) ||
          (selectedUserId && cl.items.some(e => e.user_id === selectedUserId))
        );
        const hasLive = cl.items.some(e => getEmployeeTrackingStatus(e, liveNowMs).key === 'live');
        const clusterBg = hasLive ? '#16a34a' : '#1e40af';

        if (isClusterExpanded) {
          // Center Collapse Badge
          const centerIcon = L.divIcon({
            className: 'custom-fleet-cluster-expanded',
            html: `
              <div style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;cursor:pointer;">
                <div style="width:34px;height:34px;border-radius:50%;background:#0f172a;color:#ffffff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:12px;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.35);">
                  ✕
                </div>
              </div>
            `,
            iconSize: [40, 40],
            iconAnchor: [20, 20]
          });

          L.marker([cl.latitude, cl.longitude], { icon: centerIcon, zIndexOffset: 2500 })
            .on('click', () => {
              setExpandedCluster(null);
              setSelectedUserId(null);
            })
            .bindTooltip('✕ Click to close cluster', { direction: 'top', offset: [0, -14] })
            .addTo(layer);

          // Spiderfy all individual employee markers in a circle around center
          const N = cl.items.length;
          const radiusMeters = Math.max(32, Math.min(80, 24 + N * 3.5));

          cl.items.forEach((emp, idx) => {
            const angle = (2 * Math.PI * idx) / N - (Math.PI / 2);
            const latOffset = (radiusMeters / 111111) * Math.cos(angle);
            const lngOffset = (radiusMeters / (111111 * Math.cos((cl.latitude * Math.PI) / 180))) * Math.sin(angle);
            const empLat = cl.latitude + latOffset;
            const empLng = cl.longitude + lngOffset;

            // Connecting dashed line
            L.polyline([[cl.latitude, cl.longitude], [empLat, empLng]], {
              color: '#64748b',
              weight: 1.5,
              dashArray: '3, 4',
              opacity: 0.8
            }).addTo(layer);

            // Render Employee Marker Icon
            const isSelected = emp.user_id === selectedUserId;
            const status = getEmployeeTrackingStatus(emp, liveNowMs);
            const initials = (emp.name || 'FE').split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase();
            const ageText = formatAge(emp.recorded_at, liveNowMs);

            const markerHtml = `
              <div style="position:relative;width:42px;height:42px;display:flex;align-items:center;justify-content:center;cursor:pointer;">
                ${isSelected ? '<div style="position:absolute;inset:-6px;border-radius:50%;background:rgba(37,99,235,0.4);animation:pulse 1.4s infinite;border:2px solid #2563eb;"></div>' : ''}
                ${status.key === 'live' ? `<div style="position:absolute;inset:-2px;border-radius:50%;background:${status.color};opacity:0.35;animation:pulse 1.6s infinite;"></div>` : ''}
                <div style="width:32px;height:32px;border-radius:50%;background:${status.color};color:#ffffff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11.5px;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.3);position:relative;">
                  ${initials}
                  ${emp.is_moving ? '<span style="position:absolute;bottom:-2px;right:-2px;background:#0f172a;color:#fff;border-radius:50%;font-size:7.5px;padding:2px;display:flex;align-items:center;justify-content:center;">🚗</span>' : ''}
                </div>
                <!-- Floating Label Pill -->
                <div style="position:absolute;bottom:-22px;left:50%;transform:translateX(-50%);white-space:nowrap;background:#0f172a;color:#ffffff;padding:2px 7px;border-radius:12px;font-size:10px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,0.25);border:1px solid rgba(255,255,255,0.7);display:flex;align-items:center;gap:4px;pointer-events:none;z-index:20;">
                  <span style="width:6px;height:6px;border-radius:50%;background:${status.color};display:inline-block;"></span>
                  <span>${emp.name.split(' ')[0]}</span>
                </div>
              </div>
            `;

            const icon = L.divIcon({
              className: 'custom-fleet-emp-marker',
              html: markerHtml,
              iconSize: [42, 42],
              iconAnchor: [21, 21]
            });

            L.marker([empLat, empLng], {
              icon,
              zIndexOffset: isSelected ? 3000 : 2200
            })
              .on('click', () => {
                setExpandedCluster(cl);
                setSelectedUserId(emp.user_id);
              })
              .bindTooltip(`<b>${emp.name}</b><br/><span style="color:${status.color};font-weight:700;">${status.label} • ${ageText}</span><br/><span style="color:#64748b;font-size:10.5px;">${emp.role || 'Field Staff'} • ${emp.branch_name || 'Main Branch'}</span>`, { direction: 'top', offset: [0, -18] })
              .addTo(layer);
          });
        } else {
          const clusterIcon = L.divIcon({
            className: 'custom-fleet-cluster',
            html: `
              <div style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;cursor:pointer;">
                <div style="position:absolute;inset:0;border-radius:50%;background:${clusterBg};opacity:0.25;animation:pulse 1.8s infinite;"></div>
                <div style="width:32px;height:32px;border-radius:50%;background:${clusterBg};color:#ffffff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:13px;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.35);">
                  ${count}
                </div>
              </div>
            `,
            iconSize: [40, 40],
            iconAnchor: [20, 20]
          });

          L.marker([cl.latitude, cl.longitude], { icon: clusterIcon, zIndexOffset: 1200 })
            .on('click', () => {
              setExpandedCluster(cl);
              setSelectedUserId(null);
              const currentZoom = map.getZoom();
              map.setView([cl.latitude, cl.longitude], Math.max(currentZoom || 16, 17.5), { animate: true });
            })
            .bindTooltip(`📍 Cluster: ${count} Employees here (Click to view employees)`, { direction: 'top', offset: [0, -14] })
            .addTo(layer);
        }
      } else {
        // Individual Employee Marker
        const emp = cl.items[0];
        const isSelected = emp.user_id === selectedUserId;
        const status = getEmployeeTrackingStatus(emp, liveNowMs);
        const initials = (emp.name || 'FE').split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase();
        const ageText = formatAge(emp.recorded_at, liveNowMs);

        const markerHtml = `
          <div style="position:relative;width:42px;height:42px;display:flex;align-items:center;justify-content:center;cursor:pointer;">
            ${isSelected ? '<div style="position:absolute;inset:-6px;border-radius:50%;background:rgba(37,99,235,0.4);animation:pulse 1.4s infinite;border:2px solid #2563eb;"></div>' : ''}
            ${status.key === 'live' ? `<div style="position:absolute;inset:-2px;border-radius:50%;background:${status.color};opacity:0.35;animation:pulse 1.6s infinite;"></div>` : ''}
            <div style="width:32px;height:32px;border-radius:50%;background:${status.color};color:#ffffff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:11.5px;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(0,0,0,0.3);position:relative;">
              ${initials}
              ${emp.is_moving ? '<span style="position:absolute;bottom:-2px;right:-2px;background:#0f172a;color:#fff;border-radius:50%;font-size:7.5px;padding:2px;display:flex;align-items:center;justify-content:center;">🚗</span>' : ''}
            </div>
            <!-- Floating Label Pill -->
            <div style="position:absolute;bottom:-22px;left:50%;transform:translateX(-50%);white-space:nowrap;background:#0f172a;color:#ffffff;padding:2px 7px;border-radius:12px;font-size:10px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,0.25);border:1px solid rgba(255,255,255,0.7);display:flex;align-items:center;gap:4px;pointer-events:none;z-index:20;">
              <span style="width:6px;height:6px;border-radius:50%;background:${status.color};display:inline-block;"></span>
              <span>${emp.name.split(' ')[0]}</span>
            </div>
          </div>
        `;

        const icon = L.divIcon({
          className: 'custom-fleet-emp-marker',
          html: markerHtml,
          iconSize: [42, 42],
          iconAnchor: [21, 21]
        });

        L.marker([emp.latitude, emp.longitude], {
          icon,
          zIndexOffset: isSelected ? 2500 : (status.key === 'live' ? 1500 : 1000)
        })
          .on('click', () => {
            setSelectedUserId(emp.user_id);
            map.invalidateSize();
            map.setView([emp.latitude, emp.longitude], 16, { animate: true });
          })
          .bindTooltip(`<b>${emp.name}</b><br/><span style="color:${status.color};font-weight:700;">${status.label} • ${ageText}</span><br/><span style="color:#64748b;font-size:10.5px;">${emp.role || 'Field Staff'} • ${emp.branch_name || 'Main Branch'}</span>`, { direction: 'top', offset: [0, -18] })
          .addTo(layer);

        if (isSelected && followLive) {
          map.panTo([emp.latitude, emp.longitude]);
        }
      }
    });

    // Auto fit bounds on initial load if no user selected
    if (!selectedUserId && latLngBounds.length > 0 && !map._hasFittedInitialFleet) {
      try {
        map.fitBounds(latLngBounds, { padding: [50, 50], maxZoom: 15 });
        map._hasFittedInitialFleet = true;
      } catch (_) {}
    }
  }), [enrichedFleet, selectedUserId, liveNowMs, followLive, expandedCluster, leafletReady]);

  // Fit all visible employees bounds
  const handleFitAllEmployees = useCallback(() => {
    setSelectedUserId(null);
    const map = mapInstanceRef.current;
    if (!map) return;

    map.invalidateSize();
    const coords = enrichedFleet.filter(e => e.hasValidCoords).map(e => [e.latitude, e.longitude]);
    if (coords.length === 0) return;

    try {
      map.fitBounds(coords, { padding: [50, 50], maxZoom: 15 });
    } catch (_) {}
  }, [enrichedFleet]);

  // Locate Now Action Button Handler
  const handleLocateNow = useCallback(() => {
    if (!selectedEmployee) return;

    onRefresh({ silent: false });

    if (selectedEmployee.hasValidCoords && mapInstanceRef.current) {
      const map = mapInstanceRef.current;
      map.invalidateSize();
      map.setView([selectedEmployee.latitude, selectedEmployee.longitude], 16.5, { animate: true });
    }
  }, [selectedEmployee, onRefresh]);

  const selectedStatus = selectedEmployee ? getEmployeeTrackingStatus(selectedEmployee, liveNowMs) : null;

  const controls = (
      <div className={`${styles.fleetToolbar} crm-saas-card px-2.5 py-2 rounded-[10px] flex items-center justify-between flex-wrap gap-2 min-w-0 relative z-[600]`}>
        {/* Left: Search & Select Employee Dropdown */}
        <div className={`${styles.fleetPeople} flex items-center gap-2 flex-wrap relative w-full min-w-0 sm:w-auto`} ref={dropdownRef}>
          {/* Custom Searchable Select Button */}
          <div className={`${styles.fleetPicker} relative w-full min-w-0 sm:w-[min(300px,100%)]`}>
            <button
              type="button"
              aria-expanded={isPickerOpen}
              aria-label={selectedEmployee ? undefined : `All Field Employees (${enrichedFleet.length})`}
              onClick={() => setIsPickerOpen(prev => !prev)}
              className={`inline-flex items-center justify-between gap-2 px-3.5 py-[7px] rounded-lg border border-solid text-[13px] font-bold cursor-pointer min-w-0 w-full transition-colors ${
                selectedEmployee
                  ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-300'
                  : 'border-line-strong bg-surface text-ink hover:bg-raised'
              }`}
            >
              <div className="flex items-center gap-[7px] min-w-0 overflow-hidden">
                {selectedEmployee ? (
                  <>
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ background: selectedStatus?.color || '#2563eb' }}
                    />
                    <span className="whitespace-nowrap overflow-hidden text-ellipsis">
                      {selectedEmployee.name}
                    </span>
                    <span className="hidden sm:inline truncate text-[11px] text-muted font-medium">
                      ({selectedEmployee.role || 'Field Staff'})
                    </span>
                  </>
                ) : (
                  <>
                    <Users size={15} className="text-muted" />
                    <span className="truncate tabular-nums">All <span className={styles.fieldWord}>Field </span>Employees ({enrichedFleet.length})</span>
                  </>
                )}
              </div>
              <ChevronDown
                size={14}
                className={`transition-transform duration-150 ${isPickerOpen ? 'rotate-180' : ''}`}
              />
            </button>

            {/* Dropdown Menu Modal / Box */}
            {isPickerOpen && (
              <div className={`${styles.fleetMenu} absolute top-[calc(100%+6px)] left-0 w-full sm:w-[min(340px,calc(100vw-56px))] bg-surface rounded-[10px] border border-solid border-line-strong shadow-2xl z-[1000] overflow-hidden`}>
                {/* Search Box inside Dropdown */}
                <div className="px-2.5 py-2 border-b border-solid border-line relative">
                  <Search size={14} className="absolute left-[18px] top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    aria-label="Search field employees"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    placeholder="Search employee name, code, phone..."
                    className="crm-saas-input w-full py-1.5 pr-2.5 pl-[30px] rounded-md border border-solid border-line-strong text-[12px] bg-raised text-ink"
                  />
                </div>

                {/* Status Filter Chips inside Dropdown */}
                <div className="flex gap-1 px-2.5 py-1.5 border-b border-solid border-line overflow-x-auto">
                  {[
                    ['ALL', 'All'],
                    ['LIVE', '🟢 Live'],
                    ['DELAYED', '🟡 Delayed'],
                    ['STALE', '⚪ Stale'],
                    ['MOVING', '🚗 Moving'],
                    ['STATIONARY', '⏸️ Stopped']
                  ].map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                        aria-pressed={statusFilter === key}
                      onClick={() => setStatusFilter(key)}
                      className={`px-[7px] py-0.5 rounded-[5px] border border-solid text-[10px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                        statusFilter === key
                          ? 'border-blue-500/50 bg-blue-500/12 text-blue-600 dark:text-blue-300'
                          : 'border-line bg-surface text-muted hover:bg-raised hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Option 1: All Employees (Fit Bounds) */}
                <div className="max-h-[min(250px,38dvh)] overflow-y-auto">
                  <button type="button" data-flat="true" aria-pressed={!selectedUserId}
                    onClick={() => {
                      handleFitAllEmployees();
                      setIsPickerOpen(false);
                      setSearchQuery('');
                    }}
                    className={`w-full text-left px-3 py-2 border-0 border-b border-solid border-line flex items-center justify-between cursor-pointer font-bold text-[12.5px] transition-colors ${
                      !selectedUserId
                        ? 'bg-blue-500/10 text-blue-600 dark:text-blue-300'
                        : 'bg-transparent text-ink hover:bg-raised'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Users size={15} className="text-blue-500" />
                      <span className="tabular-nums">All Field Employees ({enrichedFleet.length})</span>
                    </span>
                    {!selectedUserId && <Check size={14} className="text-blue-500" />}
                  </button>

                  {/* List of Filtered Employees */}
                  {dropdownFilteredEmployees.length === 0 ? (
                    <div className="p-4 text-center text-muted text-[11.5px]">
                      No matching employees found.
                    </div>
                  ) : (
                    dropdownFilteredEmployees.map(emp => {
                      const isSel = emp.user_id === selectedUserId;
                      const status = getEmployeeTrackingStatus(emp, liveNowMs);
                      const age = formatAge(emp.recorded_at, liveNowMs);

                      return (
                        <button type="button" data-flat="true" aria-pressed={isSel}
                          key={emp.user_id}
                          onClick={() => {
                            setSelectedUserId(emp.user_id);
                            setIsPickerOpen(false);
                            setSearchQuery('');
                          }}
                          className={`w-full text-left gap-1 px-3 py-2 border-0 border-b border-solid border-line/60 flex items-center justify-between cursor-pointer transition-colors ${
                            isSel ? 'bg-blue-500/10' : 'bg-surface hover:bg-raised'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ background: status.color }}
                            />
                            <span className="block min-w-0">
                              <span className="block text-[12.5px] font-bold text-ink whitespace-nowrap overflow-hidden text-ellipsis">
                                {emp.name}
                              </span>
                              <span className="block text-[10.5px] text-muted">
                                {emp.role || 'Field Staff'} • {emp.branch_name || 'Main Branch'}
                              </span>
                            </span>
                          </span>

                          <span className="flex items-center gap-1.5 shrink-0">
                            <span
                              className="text-[10px] font-bold tabular-nums"
                              style={{ color: status.color }}
                            >
                              {status.key === 'live' ? 'Live' : age}
                            </span>
                            {isSel && <Check size={14} className="text-blue-500" />}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Quick Fit All Button */}
          <button
            type="button"
            onClick={handleFitAllEmployees}
            className="crm-saas-btn-secondary px-3 py-1.5 rounded-[7px] border border-solid border-line-strong bg-surface text-ink text-[12px] font-bold cursor-pointer flex items-center gap-1.5 tabular-nums"
          >
            <LocateFixed size={13} className="text-blue-500" />
            <span>Fit All ({enrichedFleet.filter(e => e.hasValidCoords).length})</span>
          </button>
        </div>

        {/* Right: Map Layers + Refresh */}
        <div className={`${styles.fleetControls} flex items-center gap-1.5 flex-wrap min-w-0`}>
          {/* Map Layer Switcher */}
          <div role="group" aria-label="Map style" className="crm-saas-pill-track max-w-full overflow-x-auto rounded-[7px] p-0.5 flex border border-solid border-line-strong bg-raised">
            {[
              ['street', 'Street'],
              ['satellite', 'Satellite'],
              ['light', 'Clean Light']
            ].map(([styleId, label]) => (
              <button
                key={styleId}
                type="button"
                  aria-pressed={mapStyle === styleId}
                onClick={() => setMapStyle(styleId)}
                className={`whitespace-nowrap px-2 py-1 rounded-[5px] border-0 text-[11px] font-bold cursor-pointer transition-colors ${
                  mapStyle === styleId
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-transparent text-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {toolbarHost === undefined && <button
            type="button"
            onClick={() => onRefresh({ silent: false })}
            disabled={loadingRadar}
            aria-label="Refresh tracking data" title="Refresh GPS Tracking Data"
            className="crm-saas-btn-secondary bg-surface border border-solid border-line-strong rounded-[7px] px-2.5 py-1.5 text-muted hover:text-ink cursor-pointer flex items-center gap-1 text-[12px] font-semibold disabled:opacity-60"
          >
            <RefreshCw size={13} className={loadingRadar ? 'animate-spin' : ''} />
            <span className="hidden sm:inline">Refresh</span>
          </button>}
        </div>
      </div>
  );

  return (
    <div className="flex-1 flex flex-col w-full bg-canvas min-w-0 p-2 gap-2 box-border text-ink">
      {toolbarHost === undefined ? (
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,128px),1fr))] gap-1.5 items-stretch">
        {/* Total Field Staff */}
        <div className="crm-saas-card px-3 py-2 rounded-[10px]">
          <div className="text-[10.5px] text-muted font-bold uppercase tracking-wide flex items-center gap-1.5">
            <Users size={12} className="text-blue-500" /> Total Employees
          </div>
          <div className="text-[17px] font-extrabold text-ink mt-0.5 tabular-nums">
            {metrics.total}
          </div>
        </div>

        {/* Live GPS (<2m) */}
        <div className="bg-emerald-500/10 border border-solid border-emerald-500/25 px-3 py-2 rounded-[10px]">
          <div className="text-[10.5px] text-emerald-600 dark:text-emerald-400 font-bold uppercase tracking-wide flex items-center gap-1.5">
            <span className="w-[7px] h-[7px] rounded-full bg-emerald-500 animate-pulse" />
            Live Online
          </div>
          <div className="text-[17px] font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">
            {metrics.liveCount}
          </div>
        </div>

        {/* Delayed GPS (2-10m) */}
        <div className="bg-amber-500/10 border border-solid border-amber-500/25 px-3 py-2 rounded-[10px]">
          <div className="text-[10.5px] text-amber-600 dark:text-amber-400 font-bold uppercase tracking-wide flex items-center gap-1.5">
            <Clock size={12} className="text-amber-500" /> Delayed (2-10m)
          </div>
          <div className="text-[17px] font-extrabold text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums">
            {metrics.delayedCount}
          </div>
        </div>

        {/* Stale / Offline (>10m) */}
        <div className="crm-saas-card px-3 py-2 rounded-[10px]">
          <div className="text-[10.5px] text-muted font-bold uppercase tracking-wide flex items-center gap-1.5">
            <AlertTriangle size={12} className="text-muted" /> Stale / Offline
          </div>
          <div className="text-[17px] font-extrabold text-muted mt-0.5 tabular-nums">
            {metrics.staleCount}
          </div>
        </div>

        {/* Currently Moving */}
        <div className="bg-blue-500/10 border border-solid border-blue-500/25 px-3 py-2 rounded-[10px]">
          <div className="text-[10.5px] text-blue-600 dark:text-blue-400 font-bold uppercase tracking-wide flex items-center gap-1.5">
            <Navigation size={12} className="text-blue-500" /> Moving Now
          </div>
          <div className="text-[17px] font-extrabold text-blue-700 dark:text-blue-300 mt-0.5 tabular-nums">
            {metrics.movingCount}
          </div>
        </div>

        {/* Stationary */}
        <div className="crm-saas-card px-3 py-2 rounded-[10px]">
          <div className="text-[10.5px] text-muted font-bold uppercase tracking-wide flex items-center gap-1.5">
            <MapPin size={12} className="text-muted" /> Stationary
          </div>
          <div className="text-[17px] font-extrabold text-ink mt-0.5 tabular-nums">
            {metrics.stationaryCount}
          </div>
        </div>
      </div>
      ) : summaryHost && createPortal(
        <TrackingMetrics label="Fleet summary" loading={loadingRadar && !metrics.total} metrics={[
          { label: 'Total employees', value: metrics.total, Icon: Users },
          { label: 'Live online', value: metrics.liveCount, Icon: Radio, tone: 'healthy' },
          { label: 'Delayed (2–10m)', value: metrics.delayedCount, Icon: Clock, tone: 'warning' },
          { label: 'Stale / offline', value: metrics.staleCount, Icon: AlertTriangle, tone: 'critical' },
          { label: 'Moving now', value: metrics.movingCount, Icon: Navigation, tone: 'info' },
          { label: 'Stationary', value: metrics.stationaryCount, Icon: MapPin, tone: 'muted' },
        ]} />, summaryHost
      )}

      {toolbarHost === undefined ? controls : toolbarHost && createPortal(controls, toolbarHost)}

      {/* 3. BOUNDED COMPACT MAP CANVAS (NO INFINITE SCROLL) */}
      <div className="relative w-full h-[clamp(400px,calc(100dvh-310px),860px)] min-h-[400px] isolate rounded-xl overflow-hidden border border-solid border-line shadow-sm bg-raised">
        {/* Leaflet Map DOM Element */}
        <div ref={mapContainerRef} className="w-full h-full z-[1]" />

        {/* FLOATING CLUSTER ROSTER PANEL (When clicking cluster e.g. 13) */}
        {expandedCluster && !selectedEmployee && (
          <div className="absolute bottom-2 left-2 right-2 max-w-[460px] max-h-[340px] z-[1000] bg-surface rounded-[14px] border border-solid border-line shadow-2xl overflow-hidden flex flex-col">
            {/* Header */}
            <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white px-3.5 py-2.5 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-full bg-blue-600/30 border border-solid border-blue-400 flex items-center justify-center text-[12px] font-extrabold text-white tabular-nums">
                  {expandedCluster.items.length}
                </div>
                <div>
                  <div className="text-[13px] font-extrabold tabular-nums">
                    {expandedCluster.items.length} Employees at this Location
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Click an employee icon to view full info & current location
                  </div>
                </div>
              </div>
              <button
                type="button"
                  aria-label="Close employee cluster"
                onClick={() => setExpandedCluster(null)}
                className="bg-transparent border-0 text-slate-400 hover:text-white cursor-pointer p-1 rounded transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {/* Scrollable list of employee icons & cards */}
            <div className="overflow-y-auto px-2.5 py-2 flex flex-col gap-1.5">
              {expandedCluster.items.map(emp => {
                const status = getEmployeeTrackingStatus(emp, liveNowMs);
                const initials = (emp.name || 'FE').split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase();
                return (
                  <div
                    key={emp.user_id}
                    onClick={() => {
                      setSelectedUserId(emp.user_id);
                      mapInstanceRef.current?.setView([emp.latitude, emp.longitude], 17, { animate: true });
                    }}
                    className="flex items-center justify-between px-2.5 py-2 rounded-[9px] bg-raised hover:bg-blue-500/10 border border-solid border-line hover:border-blue-500/40 cursor-pointer transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className="relative w-[34px] h-[34px] rounded-full text-white flex items-center justify-center font-extrabold text-[12px] shrink-0"
                        style={{ background: status.color }}
                      >
                        {initials}
                        <span
                          className={`absolute -bottom-px -right-px w-[9px] h-[9px] rounded-full border border-solid border-white ${
                            status.key === 'live' ? 'bg-emerald-500' : 'bg-slate-400'
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="text-[12px] font-bold text-ink whitespace-nowrap overflow-hidden text-ellipsis">
                          {emp.name}
                        </div>
                        <div className="text-[10px] text-muted">
                          {emp.role || 'Field Staff'} • {emp.branch_name || 'Main Branch'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className="text-[10px] font-bold bg-surface px-[7px] py-0.5 rounded-md border border-solid border-line"
                        style={{ color: status.color }}
                      >
                        {status.label}
                      </span>
                      <button
                        type="button"
                        className="bg-blue-600 hover:bg-blue-700 text-white border-0 rounded-md px-2 py-1 text-[10px] font-bold cursor-pointer transition-colors"
                      >
                        View Info →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* FLOATING SELECTED EMPLOYEE LOCATION DETAILS CARD */}
        {selectedEmployee && (
          <div className="absolute bottom-2 left-2 right-2 max-h-[calc(100%-1rem)] max-w-[500px] z-[1000] bg-surface rounded-xl border border-solid border-line shadow-2xl overflow-y-auto break-words">
            {/* Header */}
            <div className="bg-gradient-to-br from-slate-900 to-slate-800 text-white px-3 py-[9px] flex items-center justify-between flex-wrap gap-1">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <div
                  className="w-[30px] h-[30px] rounded-full text-white flex items-center justify-center font-extrabold text-[12px] shrink-0"
                  style={{ background: selectedStatus?.color || '#2563eb' }}
                >
                  {(selectedEmployee.name || 'F').charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <div className="text-[13px] font-extrabold truncate">
                    {selectedEmployee.name}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    {selectedEmployee.role || 'Field Staff'} • {selectedEmployee.branch_name || 'Main Branch'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {expandedCluster && (
                  <button
                    type="button"
                    onClick={() => setSelectedUserId(null)}
                    className="bg-white/15 hover:bg-white/25 text-white border border-solid border-white/30 rounded-md px-2 py-[3px] text-[11px] font-bold cursor-pointer flex items-center gap-1 tabular-nums transition-colors"
                  >
                    ⬅️ Cluster ({expandedCluster.items.length})
                  </button>
                )}
                <button
                  type="button"
                    aria-label="Close employee details"
                  onClick={() => setSelectedUserId(null)}
                  className="bg-transparent border-0 text-slate-400 hover:text-white cursor-pointer p-1 rounded transition-colors"
                >
                  <X size={15} />
                </button>
              </div>
            </div>

            {/* Content */}
            <div className="px-3 py-2.5">
              {selectedEmployee.hasValidCoords ? (
                <>
                  <div className="mb-2">
                    <div className="text-[10px] text-muted font-bold uppercase tracking-wide">
                      Current Location
                    </div>
                    <div className="text-[12px] font-bold text-ink leading-snug [overflow-wrap:anywhere] mt-0.5">
                      {loadingAddress ? (
                        <span className="text-blue-500">📍 Resolving address...</span>
                      ) : (
                        <span className="tabular-nums">📍 {resolvedAddress || `Coordinates: ${selectedEmployee.latitude.toFixed(5)}, ${selectedEmployee.longitude.toFixed(5)}`}</span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 bg-raised px-2 py-1.5 rounded-lg border border-solid border-line mb-2.5">
                    <div>
                      <div className="text-[9.5px] text-muted font-semibold uppercase">LAST UPDATE</div>
                      <div className="text-[11px] font-bold text-ink tabular-nums">
                        {formatISTTime(selectedEmployee.recorded_at)}
                      </div>
                      <div className="text-[9px] text-emerald-600 dark:text-emerald-400 font-semibold tabular-nums">
                        {formatAge(selectedEmployee.recorded_at, liveNowMs)}
                      </div>
                    </div>

                    <div>
                      <div className="text-[9.5px] text-muted font-semibold uppercase">MOVEMENT</div>
                      <div
                        className={`text-[11px] font-bold tabular-nums ${
                          selectedEmployee.is_moving ? 'text-blue-600 dark:text-blue-400' : 'text-ink'
                        }`}
                      >
                        {selectedEmployee.is_moving ? `🚗 ${Math.round(selectedEmployee.speed_kmh || 0)} km/h` : '⏸️ Stationary'}
                      </div>
                      <div className="text-[9px] text-muted tabular-nums">
                        Acc: ±{selectedEmployee.accuracy_meters ? Math.round(selectedEmployee.accuracy_meters) : 15}m
                      </div>
                    </div>

                    <div>
                      <div className="text-[9.5px] text-muted font-semibold uppercase">BATTERY / NET</div>
                      <div
                        className={`text-[11px] font-bold tabular-nums ${
                          selectedEmployee.is_charging
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : selectedEmployee.battery_pct <= 20
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {selectedEmployee.is_charging ? '⚡ ' : '🔋 '}
                        {selectedEmployee.battery_pct != null ? `${selectedEmployee.battery_pct}%` : 'Unavailable'}
                        {selectedEmployee.is_charging ? ' Charging' : ''}
                      </div>
                      <div className={`text-[9px] font-semibold ${
                        selectedEmployee.network_type === 'offline'
                          ? 'text-red-600 dark:text-red-400'
                          : selectedEmployee.signal_bars != null && selectedEmployee.signal_bars <= 1
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                      }`}>
                        {selectedEmployee.network_type
                          ? `${selectedEmployee.network_type === 'wifi' ? 'Wi-Fi' : selectedEmployee.network_type === 'mobile' ? 'Mobile Data' : selectedEmployee.network_type === 'offline' ? 'Offline' : selectedEmployee.network_type}${selectedEmployee.signal_bars != null && selectedEmployee.network_type !== 'offline' ? ` · ${selectedEmployee.signal_bars}/4` : ''}`
                          : 'GPS Active'}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="px-3 py-2.5 bg-amber-500/10 rounded-[7px] border border-solid border-amber-500/30 text-amber-700 dark:text-amber-300 text-[11.5px] font-semibold mb-2.5 flex items-center gap-[7px]">
                  <AlertTriangle size={16} className="text-amber-500 shrink-0" />
                  <div>
                    <strong>GPS Location Unavailable</strong>
                    <div className="text-[10.5px] font-normal">
                      No valid GPS coordinates reported today.
                    </div>
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex gap-1.5 items-center flex-wrap">
                <button
                  type="button"
                  onClick={handleLocateNow}
                  className="crm-saas-btn-primary flex-1 px-2.5 py-1.5 rounded-[7px] border-0 bg-blue-600 hover:bg-blue-700 text-white text-[11.5px] font-bold cursor-pointer flex items-center justify-center gap-1 transition-colors"
                >
                  <LocateFixed size={13} />
                  <span>Locate Now</span>
                </button>

                <button
                  type="button"
                  onClick={() => setFollowLive(prev => !prev)}
                  className={`px-2.5 py-1.5 rounded-[7px] border border-solid text-[11.5px] font-bold cursor-pointer flex items-center gap-1 transition-colors ${
                    followLive
                      ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-line-strong bg-surface text-muted hover:bg-raised hover:text-ink'
                  }`}
                >
                  <Radio size={13} className={followLive ? 'text-emerald-500' : 'text-muted'} />
                  <span>Follow: {followLive ? 'ON' : 'OFF'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => onSelectEmployeeForHistory(selectedEmployee.user_id)}
                  className="crm-saas-btn-secondary px-2.5 py-1.5 rounded-[7px] border border-solid border-line-strong bg-surface text-ink text-[11.5px] font-bold cursor-pointer flex items-center gap-1"
                >
                  <Clock size={13} className="text-muted" />
                  <span>Route History</span>
                  <ArrowUpRight size={12} className="text-muted" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
