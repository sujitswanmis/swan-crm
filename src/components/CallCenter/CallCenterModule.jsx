'use client';
import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  PhoneCall, Users, Clock, Database, Loader2, ShieldAlert, ChevronDown,
  Calendar, Search, RefreshCw, FileSpreadsheet, Play, Pause,
  Download, PhoneIncoming, PhoneOutgoing
} from 'lucide-react';
import CallCenterPagination, { stickyHeader } from './CallCenterPagination';
import { viewScope, readViewCache, writeViewCache, clearViewCache, fetchPageData } from './callCenterViewCache';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';

const callColumns = [
  { key: 'time', label: 'Called', width: 112, min: 98 },
  { key: 'call_uuid', label: 'Call UUID', width: 320, min: 110 },
  { key: 'direction', label: 'Direction', width: 104, min: 98 },
  { key: 'customer', label: 'Customer number', width: 142, min: 118 },
  { key: 'person_name', label: 'Person Name', width: 180, min: 100 },
  { key: 'status', label: 'Status', width: 106, min: 90 },
  { key: 'answer_time', label: 'Answered', width: 108, min: 98 },
  { key: 'end_time', label: 'Ended', width: 108, min: 98 },
  { key: 'ringing', label: 'Ring time', width: 84, min: 68 },
  { key: 'talk', label: 'Talk time', width: 84, min: 68 },
  { key: 'recording', label: 'Recording', width: 100, min: 92 },
];
const CALL_CENTER_DEFAULT_COL_WIDTHS = Object.fromEntries(callColumns.map(({ key, width }) => [key, width]));
const CALL_CENTER_MIN_COL_WIDTHS = Object.fromEntries(callColumns.map(({ key, min }) => [key, min]));
const callUuid = call => call.agent_call_uuid || call.customer_call_uuid || '—';

const dateIST = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
});
const timeIST = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true,
});

const displayDuration = seconds => seconds != null && seconds !== '' && Number.isFinite(Number(seconds)) && seconds >= 0
  ? `${seconds}s` : '—';

function CallTimestamp({ value }) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return (
    <time dateTime={date.toISOString()} className="inline-flex flex-col gap-0.5 leading-tight tabular-nums">
      <span className="text-[12.5px] font-medium text-view-text">{dateIST.format(date)}</span>
      <span className="text-[11.5px] text-view-muted">{timeIST.format(date)}</span>
    </time>
  );
}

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
  const label = s ? s.replaceAll('_', ' ').replace(/^./, char => char.toUpperCase()) : '—';
  return <span className={`inline-block max-w-full rounded-md px-1.5 py-0.5 text-xs font-semibold leading-tight [overflow-wrap:anywhere] ${badgeClasses}`}>{label}</span>;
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
  const { canExport } = useDataPowers();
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
    resetColWidth
  } = useTableColumnResize(
    'callcenter_agent_col_widths',
    CALL_CENTER_DEFAULT_COL_WIDTHS,
    CALL_CENTER_MIN_COL_WIDTHS
  );

  const columnWidth = ({ key, min, width }) => Math.max(min, Number(colWidths[key]) || width);
  const totalTableMinWidth = callColumns.reduce((sum, column) => sum + columnWidth(column), 0);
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
    if (!canExport) return;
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
        { header: 'Call UUID', key: 'call_uuid', width: 42 },
        { header: 'Customer Number', key: 'customer', width: 18 },
        { header: 'Person Name', key: 'person_name', width: 28 },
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
          call_uuid: callUuid(c),
          customer: c.customer_number || '—',
          person_name: c.person_name || '—',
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

  const exportToCsv = () => {
    if (!canExport) return;
    if (recentCalls.length === 0) {
      alert('No call records available to export.');
      return;
    }
    const headers = [
      { header: 'Calling Timestamp', key: 'time' },
      { header: 'Call UUID', key: 'call_uuid' },
      { header: 'Customer Number', key: 'customer' },
      { header: 'Person Name', key: 'person_name' },
      { header: 'Direction', key: 'direction' },
      { header: 'Status', key: 'status' },
      { header: 'Answer Time (IST)', key: 'answer_time' },
      { header: 'End Time (IST)', key: 'end_time' },
      { header: 'Ringing (s)', key: 'ringing' },
      { header: 'Talk Duration (s)', key: 'talk' },
      { header: 'Recording URL', key: 'recording' },
    ];
    const rows = recentCalls.map((c) => ({
      time: fmtDate(c.created_at || c.start_time),
      call_uuid: callUuid(c),
      customer: c.customer_number || '—',
      person_name: c.person_name || '—',
      direction: (c.direction || 'outbound').toUpperCase(),
      status: (c.status || '—').toUpperCase(),
      answer_time: fmtDate(c.agent_answer_time || c.customer_answer_time),
      end_time: fmtDate(c.end_time),
      ringing: c.ringing_duration_sec != null ? c.ringing_duration_sec : '—',
      talk: c.talk_duration_sec != null ? c.talk_duration_sec : '—',
      recording: c.recording_url || '—',
    }));
    const nowStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    downloadCsvRows({ filename: `My_Call_Logs_${nowStr}.csv`, headers, rows });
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
        <div className="crm-saas-card w-full max-w-[520px] rounded-2xl border border-solid border-view-border bg-view-surface p-5 md:p-10 text-center shadow-[0_10px_25px_-5px_rgba(0,0,0,0.08),0_8px_10px_-6px_rgba(0,0,0,0.04)]">
          <div className="mx-auto mb-4 md:mb-5 flex h-14 w-14 md:h-16 md:w-16 items-center justify-center rounded-full bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)]">
            <PhoneCall size={32} />
          </div>
          <span className="mb-3 inline-block rounded-full bg-view-raised px-3 py-1 text-[0.78rem] font-semibold uppercase tracking-[0.05em] text-view-muted">
            {userCompany || 'Workspace Telecalling'}
          </span>
          <h2 className="m-0 mb-5 md:mb-2 text-base md:text-[1.4rem] font-bold text-view-text">
            Telecalling Desk Activation
          </h2>
          <p className="hidden md:block m-0 mb-7 text-[0.9rem] leading-[1.5] text-view-muted">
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
    <section data-spc-module-theme aria-label="My Call Logs"
      className="crm-saas-card @container min-w-0 overflow-hidden rounded-xl border border-solid border-view-border bg-view-surface text-view-text">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3 pt-3">
        <div className="flex items-center gap-2">
          <Clock size={17} aria-hidden="true" className="text-[var(--spc-view-info)]" />
          <h2 className="m-0 text-[15px] font-semibold">My Call Logs</h2>
          <span className="rounded-md bg-view-raised px-2 py-0.5 text-xs font-semibold tabular-nums">{totalCalls}</span>
          <span title="All times in Asia/Kolkata" className="text-xs text-view-muted">IST</span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          <strong className="font-semibold [overflow-wrap:anywhere]">{agentData.display_name || 'Agent'}</strong>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
            <span className={`h-2 w-2 rounded-full ${agentStatus === 'available' ? 'bg-[var(--spc-view-success-fill)]' : 'bg-line-strong'}`} />
            {agentStatus === 'available' ? 'Agent Ready' : 'Offline'}
          </span>
          <details className="group min-w-0 text-xs text-view-muted">
            <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md border border-solid border-view-border px-2 py-1 font-medium hover:bg-view-raised">
              SIP <ChevronDown size={13} aria-hidden="true" className="group-open:rotate-180" />
            </summary>
            <div className="pt-1 [overflow-wrap:anywhere]">{agentData.plivo_sip_uri || 'Not Assigned'}</div>
          </details>
        </div>
      </header>

      <UniversalFilterBar
        variant="embedded"
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(0); }}
        searchPlaceholder="Search number"
        searchAriaLabel="Search customer number"
        filterSheetTitle="Call Log Filters"
        moreMenuTitle="Call Log Actions"
        activeFilterCount={datePreset !== 'all' ? 1 : 0}
        onReset={() => { setSearch(''); setDatePreset('all'); setPage(0); }}
        filters={
          <select
            aria-label="Call date range (IST)"
            value={datePreset}
            onChange={(e) => { setDatePreset(e.target.value); setPage(0); }}
            className={`${UFB_SELECT_CLASS} font-medium`}
          >
            <option value="all">All time</option>
            <option value="today">Today (IST)</option>
            <option value="yesterday">Yesterday (IST)</option>
            <option value="last_7_days">Last 7 days</option>
            <option value="this_month">This month</option>
            <option value="last_month">Last month</option>
            <option value="custom">Custom range</option>
          </select>
        }
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                if (agentData?.id) {
                  fetchCalls(agentData.id, page, pageSize, datePreset, customStartDate, customEndDate, search);
                }
              }}
              aria-label="Refresh call logs"
              title="Refresh call logs"
              disabled={callsLoading}
              className={`${UFB_BTN_CLASS} disabled:opacity-60`}
            >
              <RefreshCw size={14} aria-hidden="true" className={callsLoading ? 'spin' : ''} />
              <span>Refresh</span>
            </button>
            <ExportSplitButton
              size="sm"
              label="Export"
              onExportExcel={exportToExcel}
              onExportCsv={exportToCsv}
              filteredCount={recentCalls.length}
              totalCount={totalCalls}
              exporting={exportingExcel}
              disabled={exportingExcel || recentCalls.length === 0}
              title="Export displayed call records to Excel or CSV"
            />
          </>
        }
        mobileMoreItems={[
          {
            key: 'refresh_calls',
            label: 'Refresh Call Logs',
            icon: RefreshCw,
            disabled: callsLoading,
            onClick: () => {
              if (agentData?.id) {
                fetchCalls(agentData.id, page, pageSize, datePreset, customStartDate, customEndDate, search);
              }
            }
          },
          ...(canExport ? [{
            key: 'export_excel',
            label: exportingExcel ? 'Exporting…' : 'Export Excel',
            icon: FileSpreadsheet,
            disabled: exportingExcel || recentCalls.length === 0,
            onClick: exportToExcel
          }] : [])
        ]}
        viewToggle={<TableViewToggle view={callLogView} onChange={setCallLogView} />}
      />

      {datePreset === 'custom' && (
        <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5 text-xs text-view-muted">
          <label className="flex w-full sm:w-auto min-w-0 items-center gap-2">From
            <input type="date" value={customStartDate}
              onChange={(e) => { setCustomStartDate(e.target.value); setPage(0); }}
              className="h-[34px] flex-1 sm:flex-none min-w-0 rounded-lg border border-solid border-view-border bg-view-surface px-2 text-[13px] text-view-text" />
          </label>
          <label className="flex w-full sm:w-auto min-w-0 items-center gap-2">To
            <input type="date" value={customEndDate}
              onChange={(e) => { setCustomEndDate(e.target.value); setPage(0); }}
              className="h-[34px] flex-1 sm:flex-none min-w-0 rounded-lg border border-solid border-view-border bg-view-surface px-2 text-[13px] text-view-text" />
          </label>
        </div>
      )}

      {deskError && <div role="alert" className="px-3 pb-2 text-sm text-[var(--spc-view-danger)]">{deskError}</div>}
      <div className="relative min-w-0 overflow-auto" style={{ maxHeight: 'max(180px, calc(100dvh - 242px))' }}>
        <MobileTableView id="CallCenter/CallCenterModule-1" view={callLogView} hideToggle
          summaryKeys={['customer', 'status', 'time', 'direction', 'talk', 'recording']}>
          <table data-column-resize-managed="true" aria-label="Call records in IST" aria-busy={callsLoading}
            style={{ tableLayout: 'fixed', width: '100%', minWidth: totalTableMinWidth, borderCollapse: 'collapse' }}
            className="text-left text-[13px] leading-snug tabular-nums [&_td]:px-2.5 [&_td]:py-1.5 [&_td]:align-middle">
            <thead style={stickyHeader}>
              <tr>
                {callColumns.map((column, index) => {
                  const last = index === callColumns.length - 1;
                  return (
                    <th key={column.key} scope="col" style={{
                      ...stickyHeader, padding: '10px', minWidth: column.min,
                      width: last ? undefined : columnWidth(column),
                    }}>
                      {column.label}
                      {!last && <ColumnResizer colKey={column.key} isResizing={resizingCol === column.key}
                        onResizeStart={handleResizeStart} onReset={resetColWidth} />}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {!recentCalls.length ? (
                <tr>
                  <td colSpan={callColumns.length}>
                    <div role="status" className="flex items-center justify-center gap-2 py-3 text-view-muted">
                      {callsLoading && <Loader2 className="spin" size={16} aria-hidden="true" />}
                      {callsLoading ? 'Loading call records…' : 'No call records found for the selected criteria.'}
                    </div>
                  </td>
                </tr>
              ) : (
                recentCalls.map((call, idx) => (
                  <tr key={call.id || `call-${idx}`} className={idx % 2 === 0 ? 'bg-view-surface' : 'bg-view-canvas'}>
                    <td key="time"><CallTimestamp value={call.created_at || call.start_time} /></td>
                    <td key="call_uuid" className="font-mono text-[0.78rem] [overflow-wrap:anywhere]">{callUuid(call)}</td>
                    <td key="direction">{directionBadge(call.direction || 'outbound')}</td>
                    <td key="customer" className="font-semibold [overflow-wrap:anywhere]">{call.customer_number || '—'}</td>
                    <td key="person_name" className="[overflow-wrap:anywhere]">{call.person_name || '—'}</td>
                    <td key="status">{callStatusBadge(call.status)}</td>
                    <td key="answer_time"><CallTimestamp value={call.agent_answer_time || call.customer_answer_time} /></td>
                    <td key="end_time"><CallTimestamp value={call.end_time} /></td>
                    <td key="ringing" className="text-view-muted">{displayDuration(call.ringing_duration_sec)}</td>
                    <td key="talk" className="font-medium">{displayDuration(call.talk_duration_sec)}</td>
                    <td key="recording">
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
          </table>
        </MobileTableView>
      </div>
      <div className="[&>div]:border-x-0! [&>div]:border-y-0! [&>div]:px-3! [&>div]:py-1.5!">
        <CallCenterPagination total={totalCalls} page={page} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={setPageSize} disabled={callsLoading} />
      </div>
    </section>
  );
}
