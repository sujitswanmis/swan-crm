'use client';

import React, { useMemo, useState } from 'react';
import { Search, Download, Calendar, Building2, TrendingUp } from 'lucide-react';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { partyCode, endCustomerDealerCompany } from '@/utils/endCustomerTransfer';

function getISTDateString(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(date);
}

function getDateNDaysAgoIST(days) {
  return getISTDateString(new Date(Date.now() - days * 86400000));
}

function formatIST(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 16);
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: true
    }).format(d);
  } catch {
    return String(val).slice(0, 16);
  }
}

export default function PartyDailyTrackerPanel({
  tenantId,
  parties = [],
  links = [],
  submissions = []
}) {
  const [rangePreset, setRangePreset] = useState('today'); // today | yesterday | 7d | month | custom
  const [customDate, setCustomDate] = useState(getISTDateString());
  const [searchTerm, setSearchTerm] = useState('');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [activityFilter, setActivityFilter] = useState('ALL'); // ALL | SUBMITTED | DORMANT | PENDING | REJECTED
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const todayIST = useMemo(() => getISTDateString(), []);
  const monthPrefix = todayIST.slice(0, 7);

  const inSelectedRange = useMemo(() => {
    const yesterday = getDateNDaysAgoIST(1);
    const sevenAgo = getDateNDaysAgoIST(6);
    return (iso) => {
      if (!iso) return false;
      const day = getISTDateString(new Date(iso));
      if (rangePreset === 'today') return day === todayIST;
      if (rangePreset === 'yesterday') return day === yesterday;
      if (rangePreset === '7d') return day >= sevenAgo && day <= todayIST;
      if (rangePreset === 'month') return day.startsWith(monthPrefix);
      return day === customDate;
    };
  }, [rangePreset, customDate, todayIST, monthPrefix]);

  const linkByParty = useMemo(() => new Map(links.map(l => [String(l.party_id), l])), [links]);

  const trackerRows = useMemo(() => {
    const statsByParty = new Map();
    for (const s of submissions) {
      const pid = String(s.linked_party_id || '');
      if (!pid) continue;
      if (!statsByParty.has(pid)) {
        statsByParty.set(pid, {
          periodCount: 0, monthCount: 0, total: 0,
          pending: 0, approved: 0, rejected: 0, lastSubmittedAt: ''
        });
      }
      const st = statsByParty.get(pid);
      st.total++;
      if (s.status === 'PENDING') st.pending++;
      else if (s.status === 'APPROVED') st.approved++;
      else if (s.status === 'REJECTED') st.rejected++;
      const day = s.created_at ? getISTDateString(new Date(s.created_at)) : '';
      if (day.startsWith(monthPrefix)) st.monthCount++;
      if (inSelectedRange(s.created_at)) st.periodCount++;
      if (!st.lastSubmittedAt || String(s.created_at || '') > st.lastSubmittedAt) {
        st.lastSubmittedAt = String(s.created_at || '');
      }
    }

    const mapped = parties.map(p => {
      const pid = String(p.id);
      const link = linkByParty.get(pid) || null;
      const st = statsByParty.get(pid) || {
        periodCount: 0, monthCount: 0, total: 0, pending: 0, approved: 0, rejected: 0, lastSubmittedAt: ''
      };
      const decided = st.approved + st.rejected;
      const qualityPct = decided > 0 ? Math.round((st.approved / decided) * 100) : null;
      return {
        partyId: pid,
        name: p.firm_name || p.legal_name || p.name || 'Party',
        code: partyCode(p) || link?.party_code || '',
        tier: p.party_type || link?.party_type || 'Dealer',
        company: p.our_company || p.meta?.our_company || link?.our_company || endCustomerDealerCompany(p),
        location: [p.city_name || p.city_village, p.district_name, p.state_name].filter(Boolean).join(', '),
        linkStatus: link ? (link.is_active ? 'ACTIVE' : 'DISABLED') : 'NOT_GENERATED',
        ...st,
        qualityPct
      };
    });

    return mapped.sort((a, b) => (b.periodCount - a.periodCount) || (b.monthCount - a.monthCount) || (b.total - a.total));
  }, [parties, linkByParty, submissions, monthPrefix, inSelectedRange]);

  const kpis = useMemo(() => {
    let submittedPeriod = 0; let activeParties = 0; let dormantParties = 0;
    let pending = 0; let approved = 0; let rejected = 0;
    trackerRows.forEach(r => {
      submittedPeriod += r.periodCount;
      if (r.periodCount > 0) activeParties++;
      else dormantParties++;
      pending += r.pending;
      approved += r.approved;
      rejected += r.rejected;
    });
    return { submittedPeriod, activeParties, dormantParties, pending, approved, rejected };
  }, [trackerRows]);

  const filtered = useMemo(() => {
    return trackerRows.filter(r => {
      if (tierFilter !== 'ALL' && String(r.tier).toLowerCase() !== tierFilter.toLowerCase()) return false;
      if (activityFilter === 'SUBMITTED' && r.periodCount === 0) return false;
      if (activityFilter === 'DORMANT' && r.periodCount > 0) return false;
      if (activityFilter === 'PENDING' && r.pending === 0) return false;
      if (activityFilter === 'REJECTED' && r.rejected === 0) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        return [r.name, r.code, r.tier, r.location, r.company].some(v => String(v || '').toLowerCase().includes(q));
      }
      return true;
    });
  }, [trackerRows, tierFilter, activityFilter, searchTerm]);

  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  const periodLabel = rangePreset === 'today' ? 'Today (IST)'
    : rangePreset === 'yesterday' ? 'Yesterday'
    : rangePreset === '7d' ? 'Last 7 Days'
    : rangePreset === 'month' ? 'This Month'
    : customDate;

  const exportCsv = () => {
    const header = ['Party Name', 'Party Code', 'Tier', 'Company', 'Location', 'Link Status', `Submissions (${periodLabel})`, 'This Month', 'Total', 'Approved', 'Pending', 'Rejected', 'Approval %', 'Last Submitted (IST)'];
    const lines = [header.join(',')];
    for (const r of filtered) {
      lines.push([
        r.name, r.code, r.tier, r.company, r.location, r.linkStatus,
        r.periodCount, r.monthCount, r.total, r.approved, r.pending, r.rejected,
        r.qualityPct === null ? '' : `${r.qualityPct}%`,
        r.lastSubmittedAt ? formatIST(r.lastSubmittedAt) : ''
      ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Party_Daily_Tracker_${tenantId}_${periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        <div className="crm-saas-card p-3 border border-solid border-blue-500/30 bg-blue-500/5">
          <span className="block text-[11px] font-semibold text-muted uppercase">{periodLabel}</span>
          <strong className="block text-xl font-extrabold text-blue-600 dark:text-blue-400 mt-0.5 tabular-nums">{kpis.submittedPeriod}</strong>
        </div>
        <button type="button" onClick={() => { setActivityFilter('SUBMITTED'); setCurrentPage(1); }} className="crm-saas-card p-3 text-left border border-solid border-line cursor-pointer">
          <span className="block text-[11px] font-semibold text-muted uppercase">Active Parties</span>
          <strong className="block text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">{kpis.activeParties}</strong>
        </button>
        <button type="button" onClick={() => { setActivityFilter('DORMANT'); setCurrentPage(1); }} className="crm-saas-card p-3 text-left border border-solid border-line cursor-pointer">
          <span className="block text-[11px] font-semibold text-muted uppercase">Dormant (0 Sales)</span>
          <strong className="block text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">{kpis.dormantParties}</strong>
        </button>
        <div className="crm-saas-card p-3 border border-solid border-line">
          <span className="block text-[11px] font-semibold text-muted uppercase">Approved</span>
          <strong className="block text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">{kpis.approved}</strong>
        </div>
        <button type="button" onClick={() => { setActivityFilter('PENDING'); setCurrentPage(1); }} className="crm-saas-card p-3 text-left border border-solid border-line cursor-pointer">
          <span className="block text-[11px] font-semibold text-muted uppercase">Pending</span>
          <strong className="block text-xl font-extrabold text-amber-600 dark:text-amber-400 mt-0.5 tabular-nums">{kpis.pending}</strong>
        </button>
        <button type="button" onClick={() => { setActivityFilter('REJECTED'); setCurrentPage(1); }} className="crm-saas-card p-3 text-left border border-solid border-line cursor-pointer">
          <span className="block text-[11px] font-semibold text-muted uppercase">Rejected</span>
          <strong className="block text-xl font-extrabold text-red-600 dark:text-red-400 mt-0.5 tabular-nums">{kpis.rejected}</strong>
        </button>
      </div>

      {/* Controls */}
      <div className="crm-saas-card px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          {[['today', 'Today (IST)'], ['yesterday', 'Yesterday'], ['7d', 'Last 7 Days'], ['month', 'This Month'], ['custom', 'Custom Date']].map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => { setRangePreset(key); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-solid cursor-pointer ${
                rangePreset === key ? 'bg-blue-600 text-white border-blue-600' : 'bg-canvas text-ink border-line hover:bg-raised'
              }`}
            >
              {label}
            </button>
          ))}
          {rangePreset === 'custom' && (
            <input type="date" value={customDate} max={todayIST} onChange={e => { setCustomDate(e.target.value); setCurrentPage(1); }}
              className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-lg text-ink text-xs tabular-nums" />
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative min-w-[190px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input type="text" value={searchTerm} onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1); }}
              placeholder="Search Party..." className="w-full py-1.5 pr-3 pl-8 bg-canvas border border-solid border-line rounded-lg text-ink text-xs" />
          </div>
          <select value={tierFilter} onChange={e => { setTierFilter(e.target.value); setCurrentPage(1); }} className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-lg text-ink text-xs">
            <option value="ALL">All Tiers</option>
            <option value="Distributor">Distributor</option>
            <option value="Dealer">Dealer</option>
            <option value="Sub-Dealer">Sub-Dealer</option>
          </select>
          <select value={activityFilter} onChange={e => { setActivityFilter(e.target.value); setCurrentPage(1); }} className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-lg text-ink text-xs">
            <option value="ALL">All Activity</option>
            <option value="SUBMITTED">Submitted in Period</option>
            <option value="DORMANT">Dormant (0 Sales)</option>
            <option value="PENDING">Has Pending</option>
            <option value="REJECTED">Has Rejections</option>
          </select>
          <button type="button" onClick={exportCsv} className="px-3 py-1.5 bg-canvas hover:bg-raised border border-solid border-line rounded-lg text-ink text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
            <Download size={13} />
            Export Report
          </button>
        </div>
      </div>

      {/* Tracker Table */}
      <div className="crm-saas-card overflow-hidden">
        <div className="overflow-auto max-h-[calc(100vh-360px)]">
          <table className="w-full border-collapse text-left text-[0.8rem] min-w-[920px]">
            <thead className="sticky top-0 z-10 bg-canvas text-muted border-0 border-b border-solid border-line">
              <tr>
                <th className="px-3 py-2.5 font-semibold w-10 text-center">#</th>
                <th className="px-3 py-2.5 font-semibold">Party Profile</th>
                <th className="px-3 py-2.5 font-semibold">Link Status</th>
                <th className="px-3 py-2.5 font-semibold text-center">{periodLabel}</th>
                <th className="px-3 py-2.5 font-semibold text-center">This Month</th>
                <th className="px-3 py-2.5 font-semibold">Breakdown &amp; Quality</th>
                <th className="px-3 py-2.5 font-semibold">Last Submitted (IST)</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr><td colSpan={7} className="p-10 text-center text-muted">No parties match this filter.</td></tr>
              ) : pageRows.map((r, idx) => (
                <tr key={r.partyId} className="border-0 border-b border-solid border-line hover:bg-raised/60">
                  <td className="px-3 py-2.5 text-center text-muted tabular-nums">{(currentPage - 1) * pageSize + idx + 1}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <Building2 size={13} className="text-orange-500 shrink-0" />
                      <strong className="text-ink">{r.name}</strong>
                      <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-canvas border border-solid border-line text-muted font-bold">{r.tier}</span>
                    </div>
                    <span className="text-[11px] text-muted block">{[r.code, r.company, r.location].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`px-2 py-0.5 rounded text-[11px] font-bold border border-solid ${
                      r.linkStatus === 'ACTIVE' ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                        : r.linkStatus === 'DISABLED' ? 'bg-canvas text-muted border-line'
                        : 'bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/30'
                    }`}>
                      {r.linkStatus === 'ACTIVE' ? 'Active' : r.linkStatus === 'DISABLED' ? 'Disabled' : 'No Link'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold tabular-nums inline-block ${
                      r.periodCount > 0 ? 'bg-blue-600 text-white' : 'bg-canvas text-muted border border-solid border-line'
                    }`}>
                      {r.periodCount}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-center font-bold text-ink tabular-nums">{r.monthCount}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5 flex-wrap text-[11px] tabular-nums">
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">✓ {r.approved}</span>
                      <span className="text-amber-600 dark:text-amber-400 font-bold">⏳ {r.pending}</span>
                      <span className="text-red-600 dark:text-red-400 font-bold">✕ {r.rejected}</span>
                      {r.qualityPct !== null && (
                        <span className={`ml-1 px-1.5 py-0.5 rounded font-bold ${
                          r.qualityPct >= 80 ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                            : r.qualityPct >= 50 ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                            : 'bg-red-500/12 text-red-600 dark:text-red-400'
                        }`}>
                          {r.qualityPct}%
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-xs text-muted tabular-nums">{formatIST(r.lastSubmittedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={filtered.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
          style={{ borderRadius: '0 0 10px 10px' }}
        />
      </div>
    </div>
  );
}
