'use client';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  PhoneCall, Users, Clock, Database, Loader2, ShieldAlert,
  Calendar, Search, RefreshCw, FileSpreadsheet, Play, Pause,
  Download, PhoneIncoming, PhoneOutgoing
} from 'lucide-react';
import CallCenterPagination, { stickyHeader, tableScroll } from './CallCenterPagination';
import { viewScope, readViewCache, writeViewCache, clearViewCache, fetchPageData } from './callCenterViewCache';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';

const CALL_CENTER_DEFAULT_COL_WIDTHS = {
  time: 175,
  direction: 110,
  customer: 155,
  status: 125,
  answer_time: 175,
  end_time: 175,
  ringing: 130,
  talk: 130,
  recording: 110
};

const CALL_CENTER_MIN_COL_WIDTHS = {
  time: 120,
  direction: 80,
  customer: 110,
  status: 90,
  answer_time: 120,
  end_time: 120,
  ringing: 90,
  talk: 90,
  recording: 80
};

// ─── Strict IST Helpers ───────────────────────────────────────────
const fmtDate = (d) => {
  if (!d) return '—';
  try {
    const date = new Date(d);
    if (isNaN(date.getTime())) return '—';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).format(date).replace(',', '');
  } catch (e) {
    return '—';
  }
};

const directionBadge = (dir) => dir === 'inbound'
  ? <span className="flex items-center gap-1 text-[0.78rem] font-semibold text-[var(--spc-view-violet)]"><PhoneIncoming size={12} />Inbound</span>
  : <span className="flex items-center gap-1 text-[0.78rem] font-semibold text-[var(--spc-view-info)]"><PhoneOutgoing size={12} />Outbound</span>;

const callStatusBadge = (s) => {
  const map = {
    initiated:        'bg-[var(--spc-view-info-bg,#dbeafe)] text-[var(--spc-view-info,#1e40af)]',
    answered:         'bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#166534)]',
    connected:        'bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#166534)]',
    completed:        'bg-[var(--spc-view-success-bg,#f0fdf4)] text-[var(--spc-view-success,#15803d)]',
    ended:            'bg-view-raised text-view-muted',
    failed:           'bg-[var(--spc-view-danger-bg,#fee2e2)] text-[var(--spc-view-danger,#991b1b)]',
    missed:           'bg-[var(--spc-view-warning-bg,#fef3c7)] text-[var(--spc-view-warning,#92400e)]',
    ringing:          'bg-[var(--spc-view-violet-bg,#ede9fe)] text-[var(--spc-view-violet,#5b21b6)]',
    customer_ringing: 'bg-[var(--spc-view-violet-bg,#ede9fe)] text-[var(--spc-view-violet,#5b21b6)]',
    agent_answered:   'bg-[var(--spc-view-success-bg,#dcfce7)] text-[var(--spc-view-success,#166534)]',
  };
  const badgeClasses = map[s] || 'bg-view-raised text-view-muted';
  return <span className={`inline-flex items-center rounded-full px-[0.6rem] py-[0.2rem] text-[0.74rem] font-semibold ${badgeClasses}`}>{s || '—'}</span>;
};

// Strict IST Date Boundaries Calculator for API Filters
const getISTDateRange = (preset, customStart, customEnd) => {
  if (preset === 'all') return { startDate: '', endDate: '' };

  const now = new Date();
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const istYear = istNow.getUTCFullYear();
  const istMonth = istNow.getUTCMonth();
  const istDay = istNow.getUTCDate();

  const formatIST = (y, m, d, hh = 0, mm = 0, ss = 0) => {
    const pad = (n) => String(n).padStart(2, '0');
    return `${y}-${pad(m + 1)}-${pad(d)}T${pad(hh)}:${pad(mm)}:${pad(ss)}+05:30`;
  };

  if (preset === 'today') {
    return {
      startDate: formatIST(istYear, istMonth, istDay, 0, 0, 0),
      endDate: formatIST(istYear, istMonth, istDay, 23, 59, 59)
    };
  }

  if (preset === 'yesterday') {
    const yest = new Date(Date.UTC(istYear, istMonth, istDay - 1));
    const yY = yest.getUTCFullYear();
    const yM = yest.getUTCMonth();
    const yD = yest.getUTCDate();
    return {
      startDate: formatIST(yY, yM, yD, 0, 0, 0),
      endDate: formatIST(yY, yM, yD, 23, 59, 59)
    };
  }

  if (preset === 'last_7_days') {
    const start7 = new Date(Date.UTC(istYear, istMonth, istDay - 6));
    return {
      startDate: formatIST(start7.getUTCFullYear(), start7.getUTCMonth(), start7.getUTCDate(), 0, 0, 0),
      endDate: formatIST(istYear, istMonth, istDay, 23, 59, 59)
    };
  }

  if (preset === 'this_month') {
    return {
      startDate: formatIST(istYear, istMonth, 1, 0, 0, 0),
      endDate: formatIST(istYear, istMonth, istDay, 23, 59, 59)
    };
  }

  if (preset === 'last_month') {
    const firstOfLastMonth = new Date(Date.UTC(istYear, istMonth - 1, 1));
    const lastOfLastMonth = new Date(Date.UTC(istYear, istMonth, 0));
    return {
      startDate: formatIST(firstOfLastMonth.getUTCFullYear(), firstOfLastMonth.getUTCMonth(), 1, 0, 0, 0),
      endDate: formatIST(lastOfLastMonth.getUTCFullYear(), lastOfLastMonth.getUTCMonth(), lastOfLastMonth.getUTCDate(), 23, 59, 59)
    };
  }

  if (preset === 'custom') {
    let s = '', e = '';
    if (customStart) s = `${customStart}T00:00:00+05:30`;
    if (customEnd) e = `${customEnd}T23:59:59+05:30`;
    return { startDate: s, endDate: e };
  }

  return { startDate: '', endDate: '' };
};

export default function CallCenterModule({ userId, userCompany = '', tenantId = null }) {
  const scope = viewScope(userId, tenantId, userCompany);
  const [agentData, setAgentData] = useState(() => readViewCache(scope, 'desk-profile')?.data || null);
  const [deskError, setDeskError] = useState('');
  const profileRequest = useRef(0);
  const callsRequest = useRef(0);
  const [loading, setLoading] = useState(true);
  const [callsLoading, setCallsLoading] = useState(false);
  const [agentStatus, setAgentStatus] = useState('offline');
  const [activating, setActivating] = useState(false);

  // Call Logs & Pagination
  const [recentCalls, setRecentCalls] = useState([]);
  const [totalCalls, setTotalCalls] = useState(0);
  const [page, setPage] = useState(0);
  const [callLogView, setCallLogView] = useTableViewPreference('CallCenter/CallCenterModule-1');

  // Interactive Column Resizing
  const {
    colWidths,
    resizingCol,
    handleResizeStart,
    resetColWidth,
    getTotalTableWidth
  } = useTableColumnResize(
    'callcenter_agent_col_widths',
    CALL_CENTER_DEFAULT_COL_WIDTHS,
    CALL_CENTER_MIN_COL_WIDTHS
  );

  const [pageSize, setPageSize] = useState(25);

  // Quick Date Presets (Strict IST)
  const [datePreset, setDatePreset] = useState('today');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [search, setSearch] = useState('');

  // Audio Playback
  const [playingCallId, setPlayingCallId] = useState(null);
  const [audio] = useState(() => typeof window !== 'undefined' ? new Audio() : null);

  // Export to Excel
  const [exportingExcel, setExportingExcel] = useState(false);

  useEffect(() => {
    if (!audio) return;
    const handleEnded = () => setPlayingCallId(null);
    audio.addEventListener('ended', handleEnded);
    return () => audio.removeEventListener('ended', handleEnded);
  }, [audio]);

  const togglePlay = (callId, url) => {
    if (playingCallId === callId) {
      audio.pause();
      setPlayingCallId(null);
    } else {
      audio.src = url;
      audio.play().catch(err => console.error('Playback failed:', err));
      setPlayingCallId(callId);
    }
  };

  const fetchCalls = useCallback(async (agentId, pg, pSize, preset, cStart, cEnd, searchTerm) => {
    if (!agentId) return;
    const request = ++callsRequest.current;
    const { startDate, endDate } = getISTDateRange(preset, cStart, cEnd);
    const q = new URLSearchParams({ section: 'calls', limit: String(pSize), offset: String(pg * pSize),
      start_date: startDate, end_date: endDate, search: searchTerm || '', viewer: userId });
    const key = `desk-calls:${q}`;
    const cached = readViewCache(scope, key);
    setRecentCalls(cached?.calls || []); setTotalCalls(cached?.total || 0);
    setCallsLoading(true); setDeskError('');
    try {
      const data = await fetchPageData(`/api/plivo/desk-data?${q}`);
      if (request !== callsRequest.current) return;
      setRecentCalls(data.calls || []); setTotalCalls(data.total || 0); writeViewCache(scope, key, data);
      const last = Math.max(0, Math.ceil((data.total || 0) / pSize) - 1);
      if (pg > last) setPage(last);
    } catch (error) {
      if (request !== callsRequest.current) return;
      setDeskError(error.message);
      if ([401, 403].includes(error.status)) { setRecentCalls([]); setTotalCalls(0); clearViewCache(scope, key); }
    } finally { if (request === callsRequest.current) setCallsLoading(false); }
  }, [scope, userId]);

  const fetchAgentProfile = useCallback(async () => {
    const request = ++profileRequest.current;
    setLoading(true); setDeskError('');
    const cached = readViewCache(scope, 'desk-profile');
    setAgentData(cached?.data || null);
    try {
      const result = await fetchPageData(`/api/plivo/desk-data?section=profile&viewer=${encodeURIComponent(userId || '')}`);
      if (request !== profileRequest.current) return;
      setAgentData(result.data || null); setAgentStatus(result.data?.status || 'offline');
      writeViewCache(scope, 'desk-profile', result);
    } catch (error) {
      if (request !== profileRequest.current) return;
      setDeskError(error.message);
      if ([401, 403].includes(error.status)) { setAgentData(null); clearViewCache(scope, 'desk-profile'); }
    } finally { if (request === profileRequest.current) setLoading(false); }
  }, [userId, scope]);

  useEffect(() => {
    fetchAgentProfile();
    return () => { profileRequest.current += 1; callsRequest.current += 1; };
  }, [fetchAgentProfile]);

  useEffect(() => {
    if (!agentData?.id) return;
    const timer = setTimeout(() => fetchCalls(agentData.id, page, pageSize, datePreset, customStartDate, customEndDate, search), search.trim() ? 200 : 0);
    return () => { clearTimeout(timer); callsRequest.current += 1; };
  }, [agentData?.id, page, pageSize, datePreset, customStartDate, customEndDate, search, fetchCalls]);

  const exportToExcel = async () => {
    if (recentCalls.length === 0) {
      alert('No call records available to export.');
      return;
    }
    setExportingExcel(true);
    try {
      const ExcelMod = await import('exceljs/dist/exceljs.min.js');
      const ExcelJS = ExcelMod.default || ExcelMod;
      const { saveAs } = await import('file-saver');

      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('My Call Logs');
      worksheet.columns = [
        { header: 'Calling Timestamp', key: 'time', width: 22 },
        { header: 'Customer Number', key: 'customer', width: 18 },
        { header: 'Direction', key: 'direction', width: 14 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Answer Time (IST)', key: 'answer_time', width: 22 },
        { header: 'End Time (IST)', key: 'end_time', width: 22 },
        { header: 'Ringing (s)', key: 'ringing', width: 14 },
        { header: 'Talk Duration (s)', key: 'talk', width: 16 },
        { header: 'Recording URL', key: 'recording', width: 45 }
      ];

      recentCalls.forEach(c => {
        worksheet.addRow({
          time: fmtDate(c.created_at || c.start_time),
          customer: c.customer_number || '—',
          direction: (c.direction || 'outbound').toUpperCase(),
          status: (c.status || '—').toUpperCase(),
          answer_time: fmtDate(c.agent_answer_time || c.customer_answer_time),
          end_time: fmtDate(c.end_time),
          ringing: c.ringing_duration_sec != null ? c.ringing_duration_sec : '—',
          talk: c.talk_duration_sec != null ? c.talk_duration_sec : '—',
          recording: c.recording_url || '—'
        });
      });

      const headerRow = worksheet.getRow(1);
      headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      headerRow.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF1E3A8A' }
      };
      headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
      headerRow.height = 24;

      const buffer = await workbook.xlsx.writeBuffer();
      const nowStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      saveAs(new Blob([buffer]), `My_Call_Logs_${nowStr}.xlsx`);
    } catch (err) {
      console.error('Export Excel failed:', err);
      alert('Failed to export Excel: ' + err.message);
    } finally {
      setExportingExcel(false);
    }
  };

  const handleSelfActivate = async () => {
    setActivating(true);
    try {
      const { autoProvisionCallAgent } = await import('@/app/actions/team');
      const res = await autoProvisionCallAgent(userId, userCompany);
      if (res.success && res.data) {
        setAgentData(res.data);
        if (res.data.status) setAgentStatus(res.data.status);
        await fetchCalls(res.data.id, page, pageSize, datePreset, customStartDate, customEndDate, search);
      } else {
        alert(res.error || 'Failed to activate agent extension');
      }
    } catch (err) {
      console.error(err);
      alert('Error activating agent extension: ' + (err.message || 'Unknown error'));
    } finally {
      setActivating(false);
    }
  };

  if (!agentData && (loading || deskError)) {
    return (
      <div data-spc-module-theme className="p-6">
        <h1 className="m-0 text-[1.6rem] font-bold text-view-text">Telecalling Desk</h1>
        <p className="m-0 mt-1 text-view-muted">My Call Logs</p>
        {deskError ? (
          <div role="alert" className="mt-3 flex items-center gap-2 text-sm text-[var(--spc-view-danger)]">
            <span>{deskError}</span>
            <button
              type="button"
              onClick={fetchAgentProfile}
              className="cursor-pointer rounded-md border border-solid border-view-border bg-view-surface px-2.5 py-1 text-xs font-semibold text-view-text transition-colors hover:bg-view-raised"
            >
              Retry
            </button>
          </div>
        ) : (
          <p role="status" className="m-0 mt-3 flex items-center gap-2 text-sm text-view-muted">
            <Loader2 size={16} className="spin" /> Loading your call records…
          </p>
        )}
      </div>
    );
  }

  if (!agentData) {
    return (
      <div data-spc-module-theme className="flex min-h-[80%] items-center justify-center p-8">
        <div className="crm-saas-card w-full max-w-[520px] rounded-2xl border border-solid border-view-border bg-view-surface p-10 text-center shadow-[0_10px_25px_-5px_rgba(0,0,0,0.08),0_8px_10px_-6px_rgba(0,0,0,0.04)]">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]">
            <PhoneCall size={32} />
          </div>
          <span className="mb-3 inline-block rounded-full bg-view-raised px-3 py-1 text-[0.78rem] font-semibold uppercase tracking-[0.05em] text-view-muted">
            {userCompany || 'Workspace Telecalling'}
          </span>
          <h2 className="m-0 mb-2 text-[1.4rem] font-bold text-view-text">
            Telecalling Desk Activation
          </h2>
          <p className="m-0 mb-7 text-[0.9rem] leading-[1.5] text-view-muted">
            Welcome to your workspace Telecalling Desk. Click below to activate your telecalling extension and start tracking customer calls, dialer history, and calling analytics.
          </p>
          <button
            onClick={handleSelfActivate}
            disabled={activating}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] border-0 bg-[var(--spc-view-action,var(--accent-color))] px-6 py-[0.85rem] text-[0.95rem] font-semibold text-[var(--crm-theme-on-accent,#ffffff)] shadow-[0_4px_6px_-1px_rgba(37,99,235,0.25)] transition-all duration-150 ease-in-out enabled:cursor-pointer enabled:hover:bg-[var(--spc-view-action-hover,var(--accent-hover))] disabled:cursor-not-allowed disabled:opacity-70"
          >
            {activating ? (
              <>
                <Loader2 size={18} className="spin" />
                <span>Activating Extension...</span>
              </>
            ) : (
              <>
                <PhoneCall size={18} />
                <span>Activate Telecalling Extension</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div data-spc-module-theme className="h-full overflow-y-auto bg-view-canvas p-4">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="m-0 flex items-center gap-2 text-[1.5rem] font-bold text-view-text">
            <PhoneCall size={26} className="text-[var(--spc-view-info,#3b82f6)]" /> Telecalling Dashboard
          </h1>
          <p className="m-0 mt-[0.2rem] text-[0.85rem] text-view-muted">
            Agent: <strong>{agentData.display_name || 'Agent'}</strong> | SIP: {agentData.plivo_sip_uri || 'Not Assigned'}
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-3xl border border-solid border-view-border bg-view-surface px-4 py-[0.45rem] shadow-[0_1px_2px_rgba(0,0,0,0.05)]">
          <div className={`h-2.5 w-2.5 rounded-full ${agentStatus === 'available' ? 'bg-[var(--spc-view-success-fill)]' : 'bg-line-strong'}`} />
          <span className="text-[0.85rem] font-semibold text-view-text">
            {agentStatus === 'available' ? 'Agent Ready' : 'Offline'}
          </span>
        </div>
      </div>

      {/* Controls Bar: Search, Quick IST Date Presets, Excel Export, Refresh, Total Records */}
      <div className="crm-saas-card mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-solid border-view-border bg-view-surface px-4 py-[0.85rem] shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
        
        {/* Search */}
        <div className="relative min-w-[180px] flex-1">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-view-muted" />
          <input
            placeholder="Search customer number..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            className="box-border w-full rounded-lg border border-solid border-view-border bg-view-surface py-2 pl-9 pr-4 text-[0.85rem] text-view-text outline-none transition-colors focus:border-[var(--spc-view-accent,var(--accent-color))]"
          />
        </div>

        {/* Quick Date Presets (Strict IST) */}
        <div className="flex flex-wrap items-center gap-[0.4rem]">
          <div className="flex items-center gap-[0.35rem] rounded-lg border border-solid border-view-border bg-view-canvas px-[0.6rem] py-[0.35rem]">
            <Calendar size={14} className="text-view-muted" />
            <select
              value={datePreset}
              onChange={(e) => {
                setDatePreset(e.target.value);
                setPage(0);
              }}
              className="cursor-pointer border-0 bg-transparent text-[0.82rem] font-semibold text-view-text outline-none"
            >
              <option value="all">📅 All Time</option>
              <option value="today">⚡ Today (IST)</option>
              <option value="yesterday">⏪ Yesterday (IST)</option>
              <option value="last_7_days">📆 Last 7 Days (IST)</option>
              <option value="this_month">🗓️ This Month (IST)</option>
              <option value="last_month">⏮️ Last Month (IST)</option>
              <option value="custom">🛠️ Custom Range</option>
            </select>
          </div>

          {datePreset === 'custom' && (
            <div className="flex items-center gap-[0.3rem]">
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => { setCustomStartDate(e.target.value); setPage(0); }}
                className="rounded-md border border-solid border-view-border bg-view-surface px-2 py-[0.35rem] text-[0.8rem] text-view-text outline-none focus:border-[var(--spc-view-accent,var(--accent-color))]"
              />
              <span className="text-[0.8rem] text-view-muted">to</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => { setCustomEndDate(e.target.value); setPage(0); }}
                className="rounded-md border border-solid border-view-border bg-view-surface px-2 py-[0.35rem] text-[0.8rem] text-view-text outline-none focus:border-[var(--spc-view-accent,var(--accent-color))]"
              />
            </div>
          )}
        </div>

        {/* Excel Export Button */}
        <button 
          onClick={exportToExcel} 
          disabled={exportingExcel || recentCalls.length === 0}
          className="flex cursor-pointer items-center gap-[0.4rem] rounded-lg border-0 bg-[var(--spc-view-action,var(--accent-color))] px-[0.85rem] py-2 text-[0.82rem] font-semibold text-[var(--crm-theme-on-accent,#ffffff)] shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-colors enabled:hover:bg-[var(--spc-view-action-hover,var(--accent-hover))] disabled:cursor-not-allowed disabled:opacity-60"
          title="Export displayed call records to Excel"
        >
          <FileSpreadsheet size={14} /> {exportingExcel ? 'Exporting...' : 'Export Excel'}
        </button>

        {/* Refresh Button */}
        <button 
          onClick={() => {
            if (agentData?.id) {
              fetchCalls(agentData.id, page, pageSize, datePreset, customStartDate, customEndDate, search);
            }
          }} 
          disabled={callsLoading}
          className="flex cursor-pointer items-center gap-[0.4rem] rounded-lg border-0 bg-[var(--spc-view-action,var(--accent-color))] px-[0.85rem] py-2 text-[0.82rem] font-semibold text-[var(--crm-theme-on-accent,#ffffff)] shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-colors enabled:hover:bg-[var(--spc-view-action-hover,var(--accent-hover))] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw size={14} className={callsLoading ? 'spin' : ''} /> Refresh
        </button>

        {/* Total Records Badge */}
        <span className="rounded-md bg-view-raised px-3 py-[0.4rem] text-[0.82rem] text-view-muted tabular-nums">
          Total: <strong className="text-view-text">{totalCalls}</strong>
        </span>
      </div>

      {deskError && <div role="alert" className="p-3 text-sm text-[var(--spc-view-danger)]">{deskError}</div>}
      {/* Main Call Logs Card */}
      <div className="crm-saas-card overflow-hidden rounded-xl border border-solid border-view-border bg-view-surface shadow-[0_1px_3px_rgba(0,0,0,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-0 border-b border-solid border-view-border bg-view-canvas px-5 py-[0.85rem]">
          <h3 className="m-0 flex items-center gap-2 text-[1rem] font-semibold text-view-text">
            <Clock size={16} className="text-[var(--spc-view-info,#3b82f6)]" /> My Call Logs
          </h3>
          <div className="flex items-center gap-3">
            <span className="text-[0.8rem] text-view-muted">
              Strict IST (Asia/Kolkata)
            </span>
            <TableViewToggle view={callLogView} onChange={setCallLogView} />
          </div>
        </div>

        {/* Responsive Table with Draggable Resizable Columns */}
        <div style={tableScroll}>
          <MobileTableView id="CallCenter/CallCenterModule-1" view={callLogView} hideToggle={true}><table style={{ minWidth: `${Math.max(1185, getTotalTableWidth())}px` }} className="w-full table-fixed border-collapse text-left text-[0.85rem]">
            <thead style={stickyHeader}>
              <tr className="border-0 border-b border-solid border-view-border text-[0.76rem] uppercase tracking-[0.04em] text-view-muted">
                <th style={{ width: `${colWidths.time}px`, ...stickyHeader }} className="box-border px-3 py-[0.65rem] align-middle font-bold">
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">Calling Timestamp</span>
                  </div>
                  <ColumnResizer colKey="time" isResizing={resizingCol === 'time'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.direction}px`, ...stickyHeader }} className="box-border px-3 py-[0.65rem] align-middle font-bold">
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">Direction</span>
                  </div>
                  <ColumnResizer colKey="direction" isResizing={resizingCol === 'direction'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.customer}px`, ...stickyHeader }} className="box-border px-3 py-[0.65rem] align-middle font-bold">
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">Customer Number</span>
                  </div>
                  <ColumnResizer colKey="customer" isResizing={resizingCol === 'customer'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.status}px`, ...stickyHeader }} className="box-border px-3 py-[0.65rem] align-middle font-bold">
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">Status</span>
                  </div>
                  <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.answer_time}px`, ...stickyHeader }} className="box-border px-3 py-[0.65rem] align-middle font-bold">
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">Answer Time (IST)</span>
                  </div>
                  <ColumnResizer colKey="answer_time" isResizing={resizingCol === 'answer_time'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.end_time}px`, ...stickyHeader }} className="box-border px-3 py-[0.65rem] align-middle font-bold">
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">End Time (IST)</span>
                  </div>
                  <ColumnResizer colKey="end_time" isResizing={resizingCol === 'end_time'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.ringing}px`, ...stickyHeader }} className="box-border px-3 py-[0.65rem] align-middle font-bold">
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">Ringing Duration</span>
                  </div>
                  <ColumnResizer colKey="ringing" isResizing={resizingCol === 'ringing'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.talk}px`, ...stickyHeader }} className="box-border px-3 py-[0.65rem] align-middle font-bold">
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">Talk Duration</span>
                  </div>
                  <ColumnResizer colKey="talk" isResizing={resizingCol === 'talk'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
                <th style={{ width: `${colWidths.recording}px`, ...stickyHeader }} className="box-border px-3 py-[0.65rem] align-middle font-bold">
                  <div className="flex items-center justify-between pr-2">
                    <span className="whitespace-normal break-words text-[0.78rem] leading-[1.25]">Recording</span>
                  </div>
                  <ColumnResizer colKey="recording" isResizing={resizingCol === 'recording'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                </th>
              </tr>
            </thead>
            <tbody>
              {callsLoading && !recentCalls.length ? (
                <tr>
                  <td colSpan={9} className="p-12 text-center">
                    <Loader2 className="spin mx-auto mb-2 block text-[var(--spc-view-info,#3b82f6)]" size={24} />
                    <div className="text-[0.85rem] text-view-muted">Loading call records...</div>
                  </td>
                </tr>
              ) : recentCalls.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-12 text-center text-view-muted">
                    No call records found for the selected criteria.
                  </td>
                </tr>
              ) : (
                recentCalls.map((call, idx) => (
                  <tr
                    key={call.id || `call-${idx}`}
                    className={`border-0 border-b border-solid border-view-border ${idx % 2 === 0 ? 'bg-view-surface' : 'bg-view-canvas'}`}
                  >
                    {/* Calling Timestamp */}
                    <td style={{ width: `${colWidths.time}px` }} className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-4 py-3 text-[0.82rem] text-view-muted tabular-nums" title={fmtDate(call.created_at || call.start_time)}>
                      {fmtDate(call.created_at || call.start_time)}
                    </td>

                    {/* Direction */}
                    <td style={{ width: `${colWidths.direction}px` }} className="box-border whitespace-nowrap px-4 py-3" title={call.direction || 'outbound'}>
                      {directionBadge(call.direction || 'outbound')}
                    </td>

                    {/* Customer */}
                    <td style={{ width: `${colWidths.customer}px` }} className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-4 py-3 font-mono text-[0.85rem] font-semibold text-view-text tabular-nums" title={call.customer_number || '—'}>
                      {call.customer_number || '—'}
                    </td>

                    {/* Status */}
                    <td style={{ width: `${colWidths.status}px` }} className="box-border whitespace-nowrap px-4 py-3" title={call.status || '—'}>
                      {callStatusBadge(call.status)}
                    </td>

                    {/* Answer Time (IST) */}
                    <td style={{ width: `${colWidths.answer_time}px` }} className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-4 py-3 text-[0.82rem] text-view-muted tabular-nums" title={fmtDate(call.agent_answer_time || call.customer_answer_time)}>
                      {fmtDate(call.agent_answer_time || call.customer_answer_time)}
                    </td>

                    {/* End Time (IST) */}
                    <td style={{ width: `${colWidths.end_time}px` }} className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-4 py-3 text-[0.82rem] text-view-muted tabular-nums" title={fmtDate(call.end_time)}>
                      {fmtDate(call.end_time)}
                    </td>

                    {/* Ringing Duration */}
                    <td style={{ width: `${colWidths.ringing}px` }} className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-4 py-3 text-[0.82rem] text-view-muted tabular-nums" title={call.ringing_duration_sec != null ? `${call.ringing_duration_sec}s` : '—'}>
                      {call.ringing_duration_sec != null ? `${call.ringing_duration_sec}s` : '—'}
                    </td>

                    {/* Talk Duration */}
                    <td style={{ width: `${colWidths.talk}px` }} className="box-border overflow-hidden text-ellipsis whitespace-nowrap px-4 py-3 text-[0.82rem] font-medium text-view-text tabular-nums" title={call.talk_duration_sec != null ? `${call.talk_duration_sec}s` : '—'}>
                      {call.talk_duration_sec != null ? `${call.talk_duration_sec}s` : '—'}
                    </td>

                    {/* Recording Audio & Download */}
                    <td style={{ width: `${colWidths.recording}px` }} className="box-border whitespace-nowrap px-4 py-3 text-[0.82rem]">
                      {call.recording_url ? (
                        <div className="flex items-center gap-[0.4rem]">
                          <button
                            onClick={() => togglePlay(call.id, call.recording_url)}
                            className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 text-[var(--crm-theme-on-accent,#ffffff)] shadow-[0_1px_3px_rgba(0,0,0,0.1)] transition-all duration-200 ${playingCallId === call.id ? 'bg-[var(--spc-view-danger-fill,#b91c1c)] hover:opacity-90' : 'bg-[var(--spc-view-action,var(--accent-color))] hover:bg-[var(--spc-view-action-hover,var(--accent-hover))]'}`}
                            title={playingCallId === call.id ? 'Pause Recording' : 'Play Recording'}
                          >
                            {playingCallId === call.id ? <Pause size={12} /> : <Play size={12} />}
                          </button>

                          <a
                            href={call.recording_url}
                            download={`recording_${call.id || idx}.mp3`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-solid border-view-border bg-view-surface text-view-muted no-underline shadow-[0_1px_2px_rgba(0,0,0,0.05)] transition-all duration-200 hover:bg-view-raised hover:text-view-text"
                            title="Download Recording"
                          >
                            <Download size={12} />
                          </a>
                        </div>
                      ) : (
                        <span className="text-view-muted">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table></MobileTableView>
        </div>

        <CallCenterPagination total={totalCalls} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} disabled={callsLoading} />
      </div>
    </div>
  );
}
