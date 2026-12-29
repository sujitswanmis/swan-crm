'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import {
  ShieldCheck,
  Smartphone,
  BatteryCharging,
  MapPin,
  Download,
  RefreshCw,
  Search,
  Check,
  Copy,
  Settings,
  AlertTriangle,
  WifiOff,
  SlidersHorizontal,
  ExternalLink,
  Building2,
  Laptop,
  Monitor,
  X
} from 'lucide-react';
import {
  getDeviceHealthFleetReport,
  updateAppReleasePolicy,
  getAllAppReleasePolicies
} from '@/app/actions/liveTracking';
import {
  resolveKnownTenant
} from '@/app/actions/tenantBranches';
import {
  DEFAULT_ANDROID_RELEASE_POLICY,
  DEFAULT_WINDOWS_RELEASE_POLICY,
  DEFAULT_IOS_RELEASE_POLICY,
  PLATFORM_RELEASE_DEFAULTS,
  formatAppVersionTag
} from '@/config/appReleaseConfig';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import StandardTablePagination from '@/components/common/StandardTablePagination';

const DEFAULT_TABLE_WIDTHS = {
  employee: 210,
  tenantBranch: 165,
  appVersion: 175,
  locationPerm: 165,
  batteryOpt: 155,
  serviceGps: 165,
  status: 170,
  lastChecked: 155,
  actions: 170
};

const MIN_TABLE_WIDTHS = {
  employee: 160,
  tenantBranch: 130,
  appVersion: 135,
  locationPerm: 130,
  batteryOpt: 120,
  serviceGps: 130,
  status: 130,
  lastChecked: 120,
  actions: 140
};

const STATUS_FILTER_TABS = [
  { id: 'ALL', label: 'All Staff' },
  { id: 'ATTENTION', label: 'Needs Action' },
  { id: 'FORCE_UPGRADE', label: 'Old APK' },
  { id: 'NEEDS_PERMISSION_FIX', label: 'Permission / Battery' },
  { id: 'BROWSER_ONLY', label: 'Browser Only' },
  { id: 'HEALTHY', label: 'Ready (Healthy)' },
  { id: 'OFFLINE', label: 'Offline / Idle' }
];

function formatISTDateTime(isoStr) {
  if (!isoStr) return 'Never';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return 'Invalid';
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

function readInitialPageSize() {
  if (typeof window === 'undefined') return 25;
  try {
    const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
    if (s.defaultPageSize) {
      return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 25;
    }
  } catch {
    // Ignore storage read failure
  }
  return 25;
}

function renderLocationModeBadge(mode) {
  if (mode === 'all_the_time') {
    return (
      <span className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/30 px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1">
        <Check size={12} /> All the Time
      </span>
    );
  }
  if (mode === 'while_using') {
    return (
      <span className="bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/30 px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center">
        While Using Only
      </span>
    );
  }
  if (mode === 'denied') {
    return (
      <span className="bg-red-500/12 text-red-700 dark:text-red-300 border border-solid border-red-500/30 px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center">
        Denied / Blocked
      </span>
    );
  }
  if (mode === 'browser') {
    return (
      <span className="bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/30 px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center">
        Browser Foreground Only
      </span>
    );
  }
  return (
    <span className="bg-raised text-muted border border-solid border-line px-2 py-0.5 rounded-md text-[11px] font-semibold inline-flex items-center">
      Not Reported
    </span>
  );
}

export default function FieldDeviceHealthAudit({
  company = 'TNT00001',
  tenantId = null,
  userRole = 'ADMIN',
  isMasterAdmin = false,
  branchAccess = null,
  onInspectEmployeeRoute = null
}) {
  const [selectedTenantCode, setSelectedTenantCode] = useState(isMasterAdmin ? 'ALL' : '');
  const [selectedBranch, setSelectedBranch] = useState('ALL');
  const [availableTenants, setAvailableTenants] = useState([]);
  const [isMasterScope, setIsMasterScope] = useState(Boolean(isMasterAdmin));
  const [branches, setBranches] = useState([]);
  const [rows, setRows] = useState([]);
  const [summaryCounts, setSummaryCounts] = useState({
    total: 0,
    healthy: 0,
    needsPermissionFix: 0,
    outdatedApk: 0,
    browserOnly: 0,
    offline: 0
  });
  const [policy, setPolicy] = useState(DEFAULT_ANDROID_RELEASE_POLICY);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [copiedUserId, setCopiedUserId] = useState(null);

  // Multi-Platform Release Policy Editor State
  const [showPolicyEditor, setShowPolicyEditor] = useState(false);
  const [policyPlatform, setPolicyPlatform] = useState('android');
  const [allPolicies, setAllPolicies] = useState(PLATFORM_RELEASE_DEFAULTS);
  const [policyForm, setPolicyForm] = useState(DEFAULT_ANDROID_RELEASE_POLICY);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyNotice, setPolicyNotice] = useState('');

  // Unified Table Pagination + Resizable Columns (AGENTS.md standard)
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(readInitialPageSize);

  const { colWidths, resizingCol, handleResizeStart, resetColWidth } = useTableColumnResize(
    'crm_device_health_audit_widths_v1',
    DEFAULT_TABLE_WIDTHS,
    MIN_TABLE_WIDTHS
  );

  useEffect(() => {
    let active = true;
    const initTenant = async () => {
      try {
        if (isMasterAdmin) return;
        const resolved = await resolveKnownTenant(tenantId || company || 'TNT00001');
        if (active && resolved?.tenantCode) {
          setSelectedTenantCode((prev) => prev || resolved.tenantCode);
        }
      } catch {
        // Handled server-side via caller role tenant lock
      }
    };
    initTenant();
    return () => { active = false; };
  }, [company, tenantId, isMasterAdmin]);

  useEffect(() => {
    const syncNav = () => {
      setRowsPerPage(readInitialPageSize());
      setCurrentPage(1);
    };
    window.addEventListener('crm_page_nav_updated', syncNav);
    window.addEventListener('crm_config_updated', syncNav);
    return () => {
      window.removeEventListener('crm_page_nav_updated', syncNav);
      window.removeEventListener('crm_config_updated', syncNav);
    };
  }, []);

  const applyFleetResponse = useCallback((res) => {
    if (!res?.success) {
      setErrorMsg(res?.error || 'Could not load fleet health diagnostics.');
      setRows([]);
      return;
    }
    setRows(res.rows || []);
    if (Array.isArray(res.availableTenants)) setAvailableTenants(res.availableTenants);
    if (typeof res.isMasterScope === 'boolean') setIsMasterScope(res.isMasterScope);
    if (Array.isArray(res.availableBranches)) setBranches(res.availableBranches);
    if (res.activeTenantCode && !res.isMasterScope) {
      setSelectedTenantCode(res.activeTenantCode);
    }
    if (res.summaryCounts) setSummaryCounts(res.summaryCounts);
    if (res.policy) {
      setPolicy(res.policy);
      setAllPolicies((prev) => ({ ...prev, android: res.policy }));
      setPolicyForm((prev) => {
        if (policyPlatform === 'android') {
          return {
            latest_version_code: res.policy.latest_version_code ?? DEFAULT_ANDROID_RELEASE_POLICY.latest_version_code,
            latest_version_name: res.policy.latest_version_name || DEFAULT_ANDROID_RELEASE_POLICY.latest_version_name,
            min_supported_version_code: res.policy.min_supported_version_code ?? DEFAULT_ANDROID_RELEASE_POLICY.min_supported_version_code,
            download_url: res.policy.download_url || DEFAULT_ANDROID_RELEASE_POLICY.download_url,
            release_notes: res.policy.release_notes || ''
          };
        }
        return prev;
      });
    }
  }, []);

  const resolveScopeTarget = useCallback(() => {
    if (isMasterAdmin || isMasterScope) {
      return selectedTenantCode || 'ALL';
    }
    return selectedTenantCode || tenantId || company || '';
  }, [isMasterAdmin, isMasterScope, selectedTenantCode, tenantId, company]);

  const fetchFleetAudit = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const targetCompany = resolveScopeTarget();
      const targetBranch = selectedBranch === 'ALL' ? null : selectedBranch;
      const res = await getDeviceHealthFleetReport(targetCompany, targetBranch);
      applyFleetResponse(res);
    } catch (err) {
      setErrorMsg(err?.message || 'Unexpected error fetching fleet health');
    } finally {
      setLoading(false);
    }
  }, [resolveScopeTarget, selectedBranch, applyFleetResponse]);

  useEffect(() => {
    let active = true;
    const targetCompany = resolveScopeTarget();
    const targetBranch = selectedBranch === 'ALL' ? null : selectedBranch;
    getDeviceHealthFleetReport(targetCompany, targetBranch)
      .then((res) => {
        if (!active) return;
        setErrorMsg('');
        applyFleetResponse(res);
      })
      .catch((err) => {
        if (active) setErrorMsg(err?.message || 'Unexpected error fetching fleet health');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [resolveScopeTarget, selectedBranch, applyFleetResponse]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'ATTENTION') {
        if (!['FORCE_UPGRADE', 'OUTDATED_APK', 'NEEDS_PERMISSION_FIX', 'BROWSER_ONLY'].includes(r.status)) {
          return false;
        }
      } else if (statusFilter === 'FORCE_UPGRADE') {
        if (!['FORCE_UPGRADE', 'OUTDATED_APK'].includes(r.status)) {
          return false;
        }
      } else if (statusFilter !== 'ALL' && r.status !== statusFilter) {
        return false;
      }

      if (!q) return true;
      return (
        String(r.employeeName || '').toLowerCase().includes(q) ||
        String(r.phone || '').toLowerCase().includes(q) ||
        String(r.email || '').toLowerCase().includes(q) ||
        String(r.tenantCode || '').toLowerCase().includes(q) ||
        String(r.branchCode || '').toLowerCase().includes(q) ||
        String(r.deviceName || '').toLowerCase().includes(q) ||
        String(r.issueSummary || '').toLowerCase().includes(q)
      );
    });
  }, [rows, statusFilter, searchQuery]);

  const totalRecords = filteredRows.length;
  const effectiveSize = rowsPerPage === 'All' ? 100000 : Number(rowsPerPage) || 25;
  const page = Math.min(currentPage, Math.max(1, Math.ceil(totalRecords / effectiveSize)));
  const paginatedRows = useMemo(() => {
    const startIdx = (page - 1) * effectiveSize;
    return filteredRows.slice(startIdx, startIdx + effectiveSize);
  }, [filteredRows, page, effectiveSize]);

  useEffect(() => {
    let active = true;
    getAllAppReleasePolicies()
      .then((res) => {
        if (!active || !res?.success || !res?.policies) return;
        setAllPolicies(res.policies);
        if (res.policies.android) {
          setPolicy(res.policies.android);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const handlePlatformTabSwitch = (targetPlatform) => {
    setPolicyPlatform(targetPlatform);
    const existing = allPolicies?.[targetPlatform] || PLATFORM_RELEASE_DEFAULTS[targetPlatform] || DEFAULT_ANDROID_RELEASE_POLICY;
    setPolicyForm({
      latest_version_code: existing.latest_version_code ?? 1,
      latest_version_name: existing.latest_version_name || '',
      min_supported_version_code: existing.min_supported_version_code ?? 1,
      download_url: existing.download_url || '',
      release_notes: existing.release_notes || ''
    });
    setPolicyNotice('');
  };

  const openPolicyModal = () => {
    const existing = allPolicies?.[policyPlatform] || PLATFORM_RELEASE_DEFAULTS[policyPlatform] || DEFAULT_ANDROID_RELEASE_POLICY;
    setPolicyForm({
      latest_version_code: existing.latest_version_code ?? 1,
      latest_version_name: existing.latest_version_name || '',
      min_supported_version_code: existing.min_supported_version_code ?? 1,
      download_url: existing.download_url || '',
      release_notes: existing.release_notes || ''
    });
    setPolicyNotice('');
    setShowPolicyEditor(true);
  };

  useEffect(() => {
    if (!showPolicyEditor) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !savingPolicy) {
        setShowPolicyEditor(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showPolicyEditor, savingPolicy]);

  const handleSavePolicy = async (e) => {
    e.preventDefault();
    setSavingPolicy(true);
    setPolicyNotice('');
    try {
      const res = await updateAppReleasePolicy({
        ...policyForm,
        platform: policyPlatform
      });
      if (res?.success && res.policy) {
        setAllPolicies((prev) => ({ ...prev, [policyPlatform]: res.policy }));
        if (policyPlatform === 'android') {
          setPolicy(res.policy);
        }
        setPolicyNotice(`[${policyPlatform.toUpperCase()}] Policy updated cleanly (${res.policy.latest_version_name} / code ${res.policy.latest_version_code} / min ${res.policy.min_supported_version_code}).`);
        fetchFleetAudit();
      } else {
        setPolicyNotice(res?.error || 'Could not update policy.');
      }
    } catch (err) {
      setPolicyNotice(err?.message || 'Save failed.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleCopyEmployeeGuide = (row) => {
    const apkLink =
      policy?.download_url?.startsWith('http')
        ? policy.download_url
        : `${typeof window !== 'undefined' ? window.location.origin : 'https://app.supujacreations.com'}${policy?.download_url || '/api/public/android-apk'}`;

    const steps = [];
    if (row.platform?.includes('Windows')) {
      const winTarget = allPolicies?.windows || PLATFORM_RELEASE_DEFAULTS.windows;
      const winUrl = winTarget?.download_url?.startsWith('http')
        ? winTarget.download_url
        : `${typeof window !== 'undefined' ? window.location.origin : 'https://app.supujacreations.com'}${winTarget?.download_url || '/api/public/desktop-installer'}`;
      if (row.status === 'FORCE_UPGRADE' || row.status === 'OUTDATED_APK') {
        steps.push(`1. Latest SPC Workspace Windows Desktop Setup (v${formatAppVersionTag(winTarget?.latest_version_code || 302)}) download & install karein: ${winUrl}`);
      } else {
        steps.push(`Sab settings OK hain (Windows Desktop v${formatAppVersionTag(row.appVersionCode || winTarget?.latest_version_code || 302)}).`);
      }
    } else {
      if (row.status === 'FORCE_UPGRADE' || row.status === 'OUTDATED_APK' || row.status === 'BROWSER_ONLY') {
        steps.push(`1. Latest SPC Workspace Android APK (v${policy?.latest_version_code || 10}) download & install karein: ${apkLink}`);
      }
      if (row.locationMode !== 'all_the_time') {
        steps.push('2. Phone Settings > Apps > SPC Workspace > Permissions > Location -> "Allow all the time" select karein.');
      }
      if (row.batteryUnrestricted === false) {
        steps.push('3. Phone Settings > Apps > SPC Workspace > Battery -> "Unrestricted" (No Restrictions) select karein.');
      }
      if (row.gpsProviderEnabled === false) {
        steps.push('4. Phone ka GPS / Location toggle ON karein.');
      }
      if (/xiaomi|redmi|poco|vivo|iqoo|oppo|realme|oneplus/i.test(String(row.deviceName || ''))) {
        steps.push('5. OEM Setting: App Info > Autostart ON karein aur Battery "No Restrictions" rakhein.');
      }
      if (steps.length === 0) {
        steps.push(`Sab settings OK hain (APK v${row.appVersionCode || policy?.latest_version_code || 10}).`);
      }
    }

    const msg = `Namaste ${row.employeeName},\nLive Field Tracking sahi chalne ke liye apne phone me ye check/fix karein:\n${steps.join('\n')}`;
    try {
      navigator.clipboard.writeText(msg);
      setCopiedUserId(row.userId);
      setTimeout(() => setCopiedUserId(null), 2200);
    } catch {
      // Ignore clipboard failure
    }
  };

  const isPrivilegedRole =
    isMasterAdmin || ['masteradmin', 'master_admin', 'admin', 'superadmin', 'hr', 'manager', 'hod'].includes(String(userRole || '').toLowerCase());

  return (
    <div data-spc-module-theme className="w-full min-w-0 text-ink [&_select]:box-border [&_input]:box-border [&_select]:max-w-full [&_td]:[overflow-wrap:anywhere]">
      {/* Header Banner */}
      <div className="crm-saas-card bg-surface border border-solid border-line px-3 py-2 mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-10 h-10 rounded-lg border border-solid border-blue-500/30 bg-blue-500/12 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
            <ShieldCheck size={22} />
          </div>
          <div className="min-w-0">
            <div className="text-base font-extrabold text-ink flex items-center gap-2 flex-wrap">
              <span>App &amp; Permission Health</span>
              <span className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/30 text-[11px] font-bold max-w-full [overflow-wrap:anywhere] px-2 py-0.5 rounded-full tabular-nums">
                APK: v{formatAppVersionTag(policy.latest_version_code)} ({policy.latest_version_name})
              </span>
              <span className="bg-blue-500/12 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/30 text-[11px] font-bold max-w-full [overflow-wrap:anywhere] px-2 py-0.5 rounded-full tabular-nums">
                Windows: {allPolicies?.windows?.latest_version_name ? (allPolicies.windows.latest_version_name.startsWith('v') ? allPolicies.windows.latest_version_name : `v${allPolicies.windows.latest_version_name}`) : 'v3.0'}
              </span>
              <span className="bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-solid border-violet-500/30 text-[11px] font-bold max-w-full [overflow-wrap:anywhere] px-2 py-0.5 rounded-full tabular-nums">
                iOS: {allPolicies?.ios?.latest_version_name || 'v1.0 (2.5.1486)'}
              </span>
            </div>
            <div className="text-xs text-muted mt-0.5 hidden md:block">
              Review app versions, location permissions, GPS and battery settings across devices.
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 md:gap-2 flex-wrap w-full md:w-auto">
          <a
            href={policy.download_url || '/api/public/android-apk'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold no-underline transition tabular-nums"
          >
            <Download size={14} /> <span>Download APK v{formatAppVersionTag(policy.latest_version_code)}</span>
          </a>

          <a
            href={allPolicies?.windows?.download_url || '/api/public/desktop-installer'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-bold no-underline transition"
          >
            <Download size={14} /> <span>Desktop Setup (.exe)</span>
          </a>

          <a
            href={allPolicies?.ios?.download_url || '/api/public/ios-ipa'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-600 text-white text-xs font-bold no-underline transition tabular-nums"
          >
            <Download size={14} /> <span>Download iOS v{formatAppVersionTag(allPolicies?.ios?.latest_version_code || 1)} (.ipa)</span>
          </a>

          {isPrivilegedRole && (
            <button
              type="button"
              onClick={() => (showPolicyEditor ? setShowPolicyEditor(false) : openPolicyModal())}
              className={`crm-saas-btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid text-xs font-bold cursor-pointer transition ${
                showPolicyEditor
                  ? 'bg-blue-500/12 border-blue-500/35 text-blue-600 dark:text-blue-300'
                  : 'bg-surface border-line text-ink hover:bg-raised'
              }`}
            >
              <SlidersHorizontal size={14} /> <span>Release Policy</span>
            </button>
          )}

          <button
            type="button"
            onClick={fetchFleetAudit}
            disabled={loading}
            className={`crm-saas-btn-primary inline-flex items-center gap-1.5 px-3 py-[7px] rounded-lg bg-accent hover:bg-accent-hover border-0 text-white text-xs font-bold transition ${
              loading ? 'cursor-wait opacity-75' : 'cursor-pointer'
            }`}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {/* Centered Modal: Dynamic Multi-Platform Release Governance Policy */}
      {showPolicyEditor && typeof document !== 'undefined' && createPortal(
        <div
          className="crm-saas-modal-backdrop fixed inset-0 z-[10050] bg-slate-950/50 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
          onClick={() => { if (!savingPolicy) setShowPolicyEditor(false); }}
        >
          <form
            onSubmit={handleSavePolicy}
            role="dialog"
            aria-modal="true"
            aria-labelledby="release-policy-modal-title"
            onClick={(e) => e.stopPropagation()}
            data-spc-module-theme
            className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl shadow-2xl w-full max-w-[680px] max-h-[90dvh] flex flex-col overflow-hidden text-ink"
          >
            {/* Modal Header */}
            <div className="px-4 py-3 border-b border-solid border-line flex items-start justify-between gap-3 bg-raised/40 shrink-0">
              <div className="min-w-0">
                <div
                  id="release-policy-modal-title"
                  className="text-sm font-extrabold text-blue-600 dark:text-blue-400 flex items-center gap-1.5"
                >
                  <SlidersHorizontal size={15} className="shrink-0" />
                  <span>Universal Multi-Platform App Governance Policy</span>
                </div>
                <div className="text-[11px] text-muted mt-0.5">
                  Configure live mandatory &amp; optional upgrade thresholds across Android, Windows Desktop, and Apple iOS (Real-Time Supabase Sync).
                </div>
              </div>
              <button
                type="button"
                disabled={savingPolicy}
                onClick={() => setShowPolicyEditor(false)}
                aria-label="Close Release Policy modal"
                className="w-8 h-8 rounded-lg border border-solid border-line bg-surface hover:bg-raised text-muted hover:text-ink inline-flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X size={16} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 overflow-y-auto space-y-3.5">
              {/* Platform Selector Tabs */}
              <div className="crm-saas-pill-track flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar sm:flex-wrap gap-1.5 max-w-full">
                {[
                  { id: 'android', label: 'Android APK', icon: <Smartphone size={14} /> },
                  { id: 'windows', label: 'Windows Desktop', icon: <Monitor size={14} /> },
                  { id: 'ios', label: 'Apple iOS', icon: <Laptop size={14} /> }
                ].map((p) => {
                  const isActive = policyPlatform === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handlePlatformTabSwitch(p.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border border-solid cursor-pointer shrink-0 whitespace-nowrap transition-colors ${
                        isActive
                          ? 'border-blue-500/40 bg-blue-500/12 text-blue-600 dark:text-blue-300'
                          : 'border-line bg-surface text-muted hover:text-ink hover:bg-raised'
                      }`}
                    >
                      {p.icon}
                      {p.label}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="text-[11px] font-bold text-muted block">
                  {policyPlatform === 'windows' ? 'Latest Build Code (e.g. 251333)' : policyPlatform === 'ios' ? 'Latest Build Code (Integer)' : 'Latest Version Code (Integer)'}
                  <input
                    type="number"
                    min={1}
                    value={policyForm.latest_version_code}
                    onChange={(e) => setPolicyForm((p) => ({ ...p, latest_version_code: parseInt(e.target.value, 10) || 1 }))}
                    className="crm-saas-input block w-full mt-1 px-2.5 py-2 rounded-lg border border-solid border-line text-[13px] bg-surface text-ink tabular-nums"
                  />
                </label>
                <label className="text-[11px] font-bold text-muted block">
                  {policyPlatform === 'windows' ? 'Latest App Version Label (e.g. 2.5.1333)' : 'Latest CRM Version Label'}
                  <input
                    type="text"
                    value={policyForm.latest_version_name}
                    onChange={(e) => setPolicyForm((p) => ({ ...p, latest_version_name: e.target.value }))}
                    className="crm-saas-input block w-full mt-1 px-2.5 py-2 rounded-lg border border-solid border-line text-[13px] bg-surface text-ink"
                  />
                </label>
                <label className="text-[11px] font-bold text-muted block">
                  Min Supported Version Code (Forces Upgrade)
                  <input
                    type="number"
                    min={1}
                    value={policyForm.min_supported_version_code}
                    onChange={(e) => setPolicyForm((p) => ({ ...p, min_supported_version_code: parseInt(e.target.value, 10) || 1 }))}
                    className="crm-saas-input block w-full mt-1 px-2.5 py-2 rounded-lg border border-solid border-line text-[13px] bg-surface text-ink tabular-nums"
                  />
                </label>
                <label className="text-[11px] font-bold text-muted block">
                  {policyPlatform === 'windows' ? 'Desktop Installer (.exe) Download URL' : policyPlatform === 'ios' ? 'iOS IPA / App Store / TestFlight URL' : 'APK Download URL / Endpoint'}
                  <input
                    type="text"
                    value={policyForm.download_url}
                    onChange={(e) => setPolicyForm((p) => ({ ...p, download_url: e.target.value }))}
                    className="crm-saas-input block w-full mt-1 px-2.5 py-2 rounded-lg border border-solid border-line text-[13px] bg-surface text-ink"
                  />
                </label>
              </div>

              <label className="text-[11px] font-bold text-muted block">
                Release Notes
                <textarea
                  rows={2}
                  placeholder={`Release notes for ${policyPlatform.toUpperCase()} (shown to outdated app users)...`}
                  value={policyForm.release_notes}
                  onChange={(e) => setPolicyForm((p) => ({ ...p, release_notes: e.target.value }))}
                  className="crm-saas-input block w-full mt-1 px-2.5 py-2 rounded-lg border border-solid border-line text-xs bg-surface text-ink resize-y"
                />
              </label>

              {policyNotice && (
                <div className="px-3 py-2 rounded-lg bg-blue-500/10 border border-solid border-blue-500/30 text-blue-700 dark:text-blue-300 text-xs font-semibold">
                  {policyNotice}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-4 py-3 border-t border-solid border-line bg-raised/40 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={savingPolicy}
                onClick={() => setShowPolicyEditor(false)}
                className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line bg-surface hover:bg-raised text-ink text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPolicy}
                className="crm-saas-btn-primary px-4 py-2 rounded-lg border-0 bg-accent hover:bg-accent-hover text-white text-xs font-bold cursor-pointer disabled:opacity-60"
              >
                {savingPolicy ? 'Saving...' : `Save ${policyPlatform.toUpperCase()} Policy`}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-[repeat(auto-fit,minmax(min(100%,145px),1fr))] mb-2">
        <button
          type="button"
          onClick={() => { setStatusFilter('ALL'); setCurrentPage(1); }}
          className={`crm-saas-card crm-saas-card-interactive text-left bg-surface p-2.5 md:px-3 md:py-2.5 rounded-[10px] border border-solid cursor-pointer ${
            statusFilter === 'ALL' ? 'border-blue-500 ring-1 ring-blue-500/40' : 'border-line'
          }`}
        >
          <div className="text-xs md:text-[11px] leading-tight font-bold text-muted uppercase tracking-wide">TOTAL STAFF</div>
          <div className="text-xl md:text-[22px] font-extrabold text-ink mt-0.5 tabular-nums">{summaryCounts.total}</div>
        </button>

        <button
          type="button"
          onClick={() => { setStatusFilter('HEALTHY'); setCurrentPage(1); }}
          className={`text-left bg-emerald-500/10 hover:bg-emerald-500/15 p-2.5 md:px-3 md:py-2.5 rounded-[10px] border border-solid cursor-pointer transition-colors ${
            statusFilter === 'HEALTHY' ? 'border-emerald-500 ring-1 ring-emerald-500/40' : 'border-emerald-500/30'
          }`}
        >
          <div className="text-xs md:text-[11px] leading-tight font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-[5px] uppercase tracking-wide">
            <ShieldCheck size={13} className="shrink-0" /> TRACKING READY
          </div>
          <div className="text-xl md:text-[22px] font-extrabold text-emerald-700 dark:text-emerald-300 mt-0.5 tabular-nums">{summaryCounts.healthy}</div>
        </button>

        <button
          type="button"
          onClick={() => { setStatusFilter('NEEDS_PERMISSION_FIX'); setCurrentPage(1); }}
          className={`text-left bg-amber-500/10 hover:bg-amber-500/15 p-2.5 md:px-3 md:py-2.5 rounded-[10px] border border-solid cursor-pointer transition-colors ${
            statusFilter === 'NEEDS_PERMISSION_FIX' ? 'border-amber-500 ring-1 ring-amber-500/40' : 'border-amber-500/30'
          }`}
        >
          <div className="text-xs md:text-[11px] leading-tight font-bold text-amber-600 dark:text-amber-400 flex items-center gap-[5px] uppercase tracking-wide">
            <Settings size={13} className="shrink-0" /> PERMISSION / BATTERY FIX
          </div>
          <div className="text-xl md:text-[22px] font-extrabold text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums">{summaryCounts.needsPermissionFix}</div>
        </button>

        <button
          type="button"
          onClick={() => { setStatusFilter('FORCE_UPGRADE'); setCurrentPage(1); }}
          className={`text-left bg-red-500/10 hover:bg-red-500/15 p-2.5 md:px-3 md:py-2.5 rounded-[10px] border border-solid cursor-pointer transition-colors ${
            statusFilter === 'FORCE_UPGRADE' ? 'border-red-500 ring-1 ring-red-500/40' : 'border-red-500/30'
          }`}
        >
          <div className="text-xs md:text-[11px] leading-tight font-bold text-red-600 dark:text-red-400 flex items-center gap-[5px] uppercase tracking-wide">
            <AlertTriangle size={13} className="shrink-0" /> OLD APK (v&le;3 / OUTDATED)
          </div>
          <div className="text-xl md:text-[22px] font-extrabold text-red-700 dark:text-red-300 mt-0.5 tabular-nums">{summaryCounts.outdatedApk}</div>
        </button>

        <button
          type="button"
          onClick={() => { setStatusFilter('BROWSER_ONLY'); setCurrentPage(1); }}
          className={`text-left bg-orange-500/10 hover:bg-orange-500/15 p-2.5 md:px-3 md:py-2.5 rounded-[10px] border border-solid cursor-pointer transition-colors ${
            statusFilter === 'BROWSER_ONLY' ? 'border-orange-500 ring-1 ring-orange-500/40' : 'border-orange-500/30'
          }`}
        >
          <div className="text-xs md:text-[11px] leading-tight font-bold text-orange-600 dark:text-orange-400 flex items-center gap-[5px] uppercase tracking-wide">
            <Smartphone size={13} className="shrink-0" /> BROWSER ONLY (NO APK)
          </div>
          <div className="text-xl md:text-[22px] font-extrabold text-orange-700 dark:text-orange-300 mt-0.5 tabular-nums">{summaryCounts.browserOnly}</div>
        </button>

        <button
          type="button"
          onClick={() => { setStatusFilter('OFFLINE'); setCurrentPage(1); }}
          className={`text-left bg-canvas hover:bg-raised p-2.5 md:px-3 md:py-2.5 rounded-[10px] border border-solid cursor-pointer transition-colors ${
            statusFilter === 'OFFLINE' ? 'border-line-strong ring-1 ring-slate-500/40' : 'border-line'
          }`}
        >
          <div className="text-xs md:text-[11px] leading-tight font-bold text-muted flex items-center gap-[5px] uppercase tracking-wide">
            <WifiOff size={13} className="shrink-0" /> OFFLINE / IDLE
          </div>
          <div className="text-xl md:text-[22px] font-extrabold text-ink mt-0.5 tabular-nums">{summaryCounts.offline}</div>
        </button>
      </div>

      {/* Global Universal Search & Filter Bar (Tenant Code + Branch Code Dual Scope + Search + Status Pills) */}
      <UniversalFilterBar
        className="mb-2"
        searchValue={searchQuery}
        onSearchChange={(val) => { setSearchQuery(val); setCurrentPage(1); }}
        searchPlaceholder="Search employee name, phone, device model, branch code..."
        searchAriaLabel="Search device health audit"
        filterSheetTitle="Device Health Filters"
        activeFilterCount={
          (isMasterScope && selectedTenantCode && selectedTenantCode !== 'ALL' ? 1 : 0) +
          (selectedBranch && selectedBranch !== 'ALL' ? 1 : 0) +
          (statusFilter !== 'all' ? 1 : 0)
        }
        onReset={() => {
          setSearchQuery('');
          const scopeChanging =
            (isMasterScope && selectedTenantCode !== 'ALL') ||
            selectedBranch !== 'ALL';
          if (isMasterScope) setSelectedTenantCode('ALL');
          setSelectedBranch('ALL');
          setStatusFilter('all');
          setCurrentPage(1);
          if (scopeChanging) setLoading(true);
        }}
        filters={
          <>
            {isMasterScope ? (
              <select
                aria-label="Select tenant"
                value={selectedTenantCode || 'ALL'}
                onChange={(e) => {
                  setSelectedTenantCode(e.target.value);
                  setSelectedBranch('ALL');
                  setCurrentPage(1);
                  setLoading(true);
                }}
                className={`${UFB_SELECT_CLASS} font-semibold`}
                title="Select Tenant / Company (MasterAdmin)"
              >
                <option value="ALL">All Tenants (Master Overview)</option>
                {availableTenants.map((t) => (
                  <option key={t.tenantCode} value={t.tenantCode}>
                    {t.tenantCode} — {t.companyName}
                  </option>
                ))}
              </select>
            ) : (
              <div
                className="h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border border-solid border-line bg-canvas text-xs font-bold text-ink min-w-0 max-w-full"
                title="Locked to your Tenant Workspace"
              >
                <Building2 size={14} className="text-blue-500 shrink-0" />
                <span className="truncate">
                  {availableTenants[0]
                    ? `${availableTenants[0].tenantCode} — ${availableTenants[0].companyName}`
                    : (selectedTenantCode || 'Workspace Tenant')}
                </span>
              </div>
            )}

            <div className="min-w-0 w-full sm:w-auto sm:min-w-[200px]">
              <UniversalBranchSelect
                mode="filter"
                valueField="branch_code"
                compact
                value={(!isMasterScope && branchAccess && !branchAccess.isAllBranches && branches.length === 1 && selectedBranch === 'ALL') ? (branches[0]?.branch_code || branches[0]?.id || 'ALL') : selectedBranch}
                onChange={(val) => { setSelectedBranch(val); setCurrentPage(1); setLoading(true); }}
                disabled={(isMasterScope && (!selectedTenantCode || selectedTenantCode === 'ALL')) || branches.length === 0}
                branches={branches}
                allValue="ALL"
                allLabel={
                  !isMasterScope && branchAccess && !branchAccess.isAllBranches
                    ? `All Assigned Branches (${branches.length})`
                    : `All Branches (${isMasterScope && (!selectedTenantCode || selectedTenantCode === 'ALL') ? 'Select Tenant First' : branches.length})`
                }
                hideAllOption={!(isMasterScope || !branchAccess || branchAccess.isAllBranches || branches.length > 1)}
                title="BRANCH / PLANT"
                portalZIndex={110050}
              />
            </div>
          </>
        }
        chips={
          <div className="flex flex-col gap-2 px-3 py-2 border-0 border-t border-solid border-line">
            {isMasterScope && availableTenants.length > 0 && (
              <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap pb-0.5">
                <span className="text-[11.5px] font-bold text-muted mr-1 shrink-0">Company:</span>
                <button
                  type="button"
                  onClick={() => { setSelectedTenantCode('ALL'); setSelectedBranch('ALL'); setCurrentPage(1); setLoading(true); }}
                  className={`px-2.5 py-[3px] rounded-full text-[11px] font-bold border-0 cursor-pointer shrink-0 whitespace-nowrap transition-colors tabular-nums ${
                    (selectedTenantCode === 'ALL' || !selectedTenantCode)
                      ? 'bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900'
                      : 'bg-raised text-muted hover:text-ink'
                  }`}
                >
                  All Tenants ({summaryCounts.total || rows.length})
                </button>
                {availableTenants.map((t) => {
                  const active = selectedTenantCode === t.tenantCode;
                  const count = rows.filter(r => r.tenantCode === t.tenantCode).length;
                  return (
                    <button
                      key={t.tenantCode}
                      type="button"
                      onClick={() => { setSelectedTenantCode(t.tenantCode); setSelectedBranch('ALL'); setCurrentPage(1); setLoading(true); }}
                      className={`px-2.5 py-[3px] rounded-full text-[11px] font-bold border-0 cursor-pointer shrink-0 whitespace-nowrap transition-colors tabular-nums ${
                        active
                          ? 'bg-accent text-white'
                          : 'bg-raised text-muted hover:text-ink'
                      }`}
                    >
                      {t.tenantCode} — {t.companyName} ({count})
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap">
              {STATUS_FILTER_TABS.map((tab) => {
                const active = statusFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => { setStatusFilter(tab.id); setCurrentPage(1); }}
                    className={`px-[11px] py-[5px] rounded-full text-[11.5px] border border-solid cursor-pointer shrink-0 whitespace-nowrap transition-colors ${
                      active
                    ? 'font-bold border-blue-500/40 bg-blue-500/12 text-blue-600 dark:text-blue-300'
                    : 'font-semibold border-line bg-surface text-muted hover:text-ink hover:bg-raised'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
        </div>
        }
      />

      {errorMsg && (
        <div className="mb-3 px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-solid border-red-500/30 text-red-700 dark:text-red-300 text-xs font-semibold">
          {errorMsg}
        </div>
      )}

      {/* Unified Resizable Sticky-Header Table + Standard Pagination */}
      <div className="crm-saas-card bg-surface rounded-xl border border-solid border-line overflow-hidden shadow-xs">
        <div className="overflow-auto max-h-[clamp(16rem,60dvh,56rem)]">
          <table
            aria-label="Device health audit"
            data-column-resize-managed="true"
            className="w-full table-fixed border-collapse text-left text-[12.5px]"
            style={{
              minWidth: Object.keys(DEFAULT_TABLE_WIDTHS).reduce((sum, key) => sum + colWidths[key], 0)
            }}
          >
            <thead className="sticky top-0 z-10">
              <tr className="bg-canvas">
                {[
                  { key: 'employee', label: 'Employee' },
                  { key: 'tenantBranch', label: 'Company & Branch' },
                  { key: 'appVersion', label: 'App Runtime & APK' },
                  { key: 'locationPerm', label: 'Location Permission' },
                  { key: 'batteryOpt', label: 'Battery Saver' },
                  { key: 'serviceGps', label: 'Service & Phone GPS' },
                  { key: 'status', label: 'Overall Health' },
                  { key: 'lastChecked', label: 'Last Audit (IST)' },
                  { key: 'actions', label: 'Actions' }
                ].map((col, index, columns) => (
                  <th
                    key={col.key}
                    className="sticky top-0 z-10 box-border bg-surface p-2 font-bold text-ink [overflow-wrap:anywhere] border-b border-solid border-line"
                    style={{
                      width: index === columns.length - 1 ? undefined : colWidths[col.key],
                      minWidth: MIN_TABLE_WIDTHS[col.key]
                    }}
                  >
                    {col.label}
                    {index < columns.length - 1 && (
                      <ColumnResizer colKey={col.key} onResizeStart={handleResizeStart}
                        onReset={resetColWidth} isResizing={resizingCol === col.key} />
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9} className="text-center p-5 text-muted">
                    Scanning device health telemetry across field team...
                  </td>
                </tr>
              ) : paginatedRows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="text-center p-5 text-muted">
                    No matching field team records found.
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row) => (
                  <tr key={row.userId} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-2 py-[7px]">
                      <div className="font-bold text-ink">{row.employeeName}</div>
                      <div className="text-[11px] text-muted tabular-nums">
                        {row.phone || row.email} • <span className="uppercase">{row.role}</span>
                      </div>
                      {row.deviceName && (
                        <div className="text-[10.5px] text-muted mt-0.5">
                          {row.platform?.includes('Windows') || row.platform?.includes('macOS') ? '💻' : '📱'} {row.deviceName} {row.osVersion ? `(${row.platform?.includes('Windows') ? 'Windows' : row.platform?.includes('iOS') ? 'iOS' : 'Android'} ${row.osVersion})` : ''}
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-[7px]">
                      <div className="font-bold text-blue-600 dark:text-blue-400 text-[11.5px]">
                        {row.tenantCode} {row.companyName ? `— ${row.companyName}` : ''}
                      </div>
                      {(() => {
                        const rawBranch = String(row.branchCode || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
                        const compactBranch = rawBranch ? (formatBranchStandard(rawBranch, branches) || row.branchCode) : '—';
                        const branchTip = rawBranch ? (formatBranchTooltip(rawBranch, branches) || row.branchCode) : undefined;
                        return (
                          <div className="text-[11px] font-mono font-semibold text-muted mt-px" title={branchTip}>
                            {compactBranch}
                          </div>
                        );
                      })()}
                    </td>

                    <td className="px-2 py-[7px]">
                      <div className="font-bold text-ink">{row.platform}</div>
                      {row.appVersionCode != null ? (
                        (() => {
                          const isWin = row.platform?.includes('Windows');
                          const isIos = row.platform?.includes('iOS');
                          const targetVer = isWin
                            ? (allPolicies?.windows?.latest_version_code || 3)
                            : isIos
                              ? (allPolicies?.ios?.latest_version_code || 1)
                              : (policy.latest_version_code || 10);
                          const prefix = isWin ? 'Desktop' : isIos ? 'iOS' : 'APK';
                          return (
                            <div
                              className={`text-[11px] font-bold tabular-nums ${
                                row.appVersionCode >= targetVer
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {prefix} v{formatAppVersionTag(row.appVersionCode)} ({row.appVersionName || 'build'})
                            </div>
                          );
                        })()
                      ) : row.platform?.includes('Android') ? (
                        <div className="text-[11px] text-red-600 dark:text-red-400 font-bold">
                          Legacy APK (v&le;3)
                        </div>
                      ) : (
                        <div className="text-[11px] text-muted">
                          {row.platformDetails || 'No app telemetry'}
                        </div>
                      )}
                      {row.desktopSessionLabel && !row.platform?.includes('Windows') && row.platform !== 'Web App' && (
                        <div className="text-[10.5px] text-blue-600 dark:text-blue-400 mt-[3px]">
                          💻 PC: {row.desktopSessionLabel}
                        </div>
                      )}
                      {row.mobileSessionLabel && (row.platform === 'Web App' || row.platform?.includes('Windows')) && !row.platformDetails?.includes('Mobile') && (
                        <div className="text-[10.5px] text-blue-600 dark:text-blue-400 mt-[3px]">
                          📱 Mobile: {row.mobileSessionLabel}
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-[7px]">
                      {renderLocationModeBadge(row.locationMode)}
                    </td>

                    <td className="px-2 py-[7px]">
                      {row.batteryUnrestricted === true ? (
                        <span className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/30 px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center gap-1">
                          <BatteryCharging size={12} /> Unrestricted
                        </span>
                      ) : row.batteryUnrestricted === false ? (
                        <span className="bg-red-500/12 text-red-700 dark:text-red-300 border border-solid border-red-500/30 px-2 py-0.5 rounded-md text-[11px] font-bold inline-flex items-center">
                          Restricted (Kill Risk)
                        </span>
                      ) : (
                        <span className="text-[11px] text-muted">Unknown</span>
                      )}
                      {(row.batteryPct != null || row.isCharging || row.isPowerSaveMode) && (
                        <div className="text-[10.5px] mt-1 tabular-nums flex flex-wrap items-center gap-1">
                          {row.batteryPct != null && (
                            <span className={row.isCharging ? 'text-emerald-600 dark:text-emerald-400 font-bold' : 'text-ink font-semibold'}>
                              {row.isCharging ? '⚡ ' : ''}{row.batteryPct}%{row.isCharging ? ' Charging' : ''}
                            </span>
                          )}
                          {row.isPowerSaveMode && (
                            <span className="text-amber-600 dark:text-amber-400 font-bold">· Power Saver ON</span>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-[7px] text-[11px]">
                      <div className={`font-bold ${row.serviceRunning ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted'}`}>
                        {row.serviceRunning ? '🟢 Service Active' : '⚪ Service Idle'}
                      </div>
                      <div
                        className={`mt-0.5 tabular-nums ${
                          row.gpsProviderEnabled === false
                            ? 'text-red-600 dark:text-red-400 font-bold'
                            : 'text-muted font-medium'
                        }`}
                      >
                        {row.gpsProviderEnabled === false ? '🔴 Phone GPS OFF' : row.gpsProviderEnabled === true ? '🛰️ Phone GPS ON' : 'GPS Unknown'}
                        {row.pendingQueueCount > 0 ? ` • Queue: ${row.pendingQueueCount}` : ''}
                      </div>
                      {row.networkType && (
                        <div className="text-[10.5px] text-muted mt-0.5 tabular-nums">
                          {row.networkType === 'wifi' ? 'Wi-Fi' : row.networkType === 'mobile' ? 'Mobile Data' : row.networkType === 'ethernet' ? 'Ethernet' : row.networkType === 'offline' ? 'Offline' : row.networkType}
                          {row.signalBars != null && row.networkType !== 'offline' ? ` · ${row.signalBars}/4 bars` : ''}
                          {row.signalDbm != null ? ` (${row.signalDbm} dBm)` : ''}
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-[7px]">
                      <span
                        className="inline-block px-[9px] py-[3px] rounded-full text-[11px] font-bold border border-solid"
                        style={{
                          background: row.statusBg,
                          color: row.statusColor,
                          borderColor: row.statusBorder
                        }}
                      >
                        {row.statusShortLabel}
                      </span>
                      <div className="text-[10.5px] text-muted mt-[3px] leading-tight">
                        {row.issueSummary}
                      </div>
                    </td>

                    <td className="px-2 py-[7px] text-[11px] text-ink tabular-nums">
                      <div className="font-semibold">{formatISTDateTime(row.lastCheckedAt)}</div>
                      {row.lastGpsPingAt && (
                        <div className="text-[10.5px] text-muted mt-0.5">
                          GPS: {formatISTDateTime(row.lastGpsPingAt)}
                        </div>
                      )}
                      {row.lastSessionAt && (!row.lastCheckedAt || new Date(row.lastSessionAt).getTime() - new Date(row.lastCheckedAt).getTime() > 5 * 60000) && (
                        <div className="text-[10.5px] text-blue-600 dark:text-blue-400 mt-0.5">
                          Web/PC Active: {formatISTDateTime(row.lastSessionAt)}
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-[7px]">
                      <div className="flex flex-col gap-[5px]">
                        <button
                          type="button"
                          onClick={() => handleCopyEmployeeGuide(row)}
                          className={`inline-flex items-center justify-center gap-[5px] px-[9px] py-[5px] rounded-md border border-solid text-[11px] font-bold cursor-pointer transition-colors ${
                            copiedUserId === row.userId
                              ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                              : 'border-line bg-surface text-ink hover:bg-raised'
                          }`}
                        >
                          {copiedUserId === row.userId ? <Check size={12} /> : <Copy size={12} />}
                          {copiedUserId === row.userId ? 'Copied Fix Guide' : 'Copy Fix Guide'}
                        </button>

                        {typeof onInspectEmployeeRoute === 'function' && (
                          <button
                            type="button"
                            onClick={() => onInspectEmployeeRoute(row)}
                            className="inline-flex items-center justify-center gap-[5px] px-[9px] py-1 rounded-md border border-solid border-blue-500/35 bg-blue-500/10 hover:bg-blue-500/18 text-blue-600 dark:text-blue-300 text-[11px] font-bold cursor-pointer transition-colors"
                          >
                            <MapPin size={12} /> View Route <ExternalLink size={10} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <StandardTablePagination
          currentPage={page}
          totalRecords={totalRecords}
          pageSize={rowsPerPage === 'All' ? 100000 : Number(rowsPerPage)}
          onPageChange={setCurrentPage}
          onPageSizeChange={(newSize) => {
            setRowsPerPage(newSize);
            setCurrentPage(1);
          }}
          style={{ borderRadius: '0 0 12px 12px' }}
        />
      </div>
    </div>
  );
}
