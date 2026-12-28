'use client';

import React, { useMemo, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import {
  Search, Link2, Copy, Check, Eye, EyeOff, RefreshCw, Share2,
  QrCode, Power, Download, KeyRound, AlertTriangle, X, Sparkles, Building2
} from 'lucide-react';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { managePartySaleLink, bulkGeneratePartySaleLinks } from '@/app/actions/partySalePortal';
import { partyCode, endCustomerDealerCompany } from '@/utils/endCustomerTransfer';

function getPartyS08Status(party) {
  if (!party || typeof party !== 'object') return '';
  return String(
    party.meta?.operational_status?.status ||
    party.meta?.activation_status ||
    party.s08_activation_status ||
    party.activation_status ||
    party.party_status ||
    party.status ||
    ''
  ).trim();
}

function isPartyActiveForPortal(party) {
  if (!party || typeof party !== 'object') return false;
  if (party.is_active === false || party.active === false || party.is_deleted === true) return false;
  const primaryStatus = getPartyS08Status(party).toLowerCase();
  if (primaryStatus !== 'active') return false;
  if (party.party_status && String(party.party_status).trim().toLowerCase() !== 'active') return false;
  return true;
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

export default function PartySaleLinksPanel({
  tenantId,
  workspaceName = 'CRM',
  parties = [],
  links = [],
  canManage = true,
  onRefresh
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL | ACTIVE | DISABLED | NOT_GENERATED | PIN_RESET
  const [tierFilter, setTierFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [busyPartyId, setBusyPartyId] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [revealedPinId, setRevealedPinId] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [qrTarget, setQrTarget] = useState(null);
  const qrCanvasWrapRef = useRef(null);

  const linkByPartyId = useMemo(() => new Map(links.map(l => [String(l.party_id), l])), [links]);

  const rows = useMemo(() => {
    return parties.map(p => {
      const link = linkByPartyId.get(String(p.id)) || null;
      const partyActive = isPartyActiveForPortal(p);
      const s08Status = getPartyS08Status(p) || 'Draft';
      let linkStatus = 'NOT_GENERATED';
      if (link) linkStatus = (link.is_active && partyActive) ? 'ACTIVE' : 'DISABLED';
      return {
        party: p,
        partyId: String(p.id),
        name: p.firm_name || p.legal_name || p.name || 'Party',
        code: partyCode(p) || link?.party_code || '',
        tier: p.party_type || link?.party_type || 'Dealer',
        company: p.our_company || p.meta?.our_company || link?.our_company || endCustomerDealerCompany(p),
        location: [p.city_name || p.city_village, p.district_name, p.state_name].filter(Boolean).join(', '),
        phone: p.primary_mobile || p.biz_contact_no_1 || p.cp1_mobile || '',
        partyActive,
        s08Status,
        link,
        linkStatus
      };
    });
  }, [parties, linkByPartyId]);

  const counts = useMemo(() => {
    let active = 0; let disabled = 0; let missing = 0; let pinResets = 0;
    rows.forEach(r => {
      if (r.linkStatus === 'ACTIVE') active++;
      else if (r.linkStatus === 'DISABLED') disabled++;
      else missing++;
      if (r.link?.pin_reset_requested_at) pinResets++;
    });
    return { total: rows.length, active, disabled, missing, pinResets };
  }, [rows]);

  const filtered = useMemo(() => {
    return rows.filter(r => {
      if (tierFilter !== 'ALL' && String(r.tier).toLowerCase() !== tierFilter.toLowerCase()) return false;
      if (statusFilter === 'ACTIVE' && r.linkStatus !== 'ACTIVE') return false;
      if (statusFilter === 'DISABLED' && r.linkStatus !== 'DISABLED') return false;
      if (statusFilter === 'NOT_GENERATED' && r.linkStatus !== 'NOT_GENERATED') return false;
      if (statusFilter === 'PIN_RESET' && !r.link?.pin_reset_requested_at) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        return [r.name, r.code, r.tier, r.location, r.company].some(v => String(v || '').toLowerCase().includes(q));
      }
      return true;
    });
  }, [rows, tierFilter, statusFilter, searchTerm]);

  const pageRows = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, currentPage, pageSize]);

  const buildFullUrl = (relativeUrl) => {
    if (!relativeUrl) return '';
    if (typeof window === 'undefined') return relativeUrl;
    return `${window.location.origin}${relativeUrl}`;
  };

  const copyText = (text, key) => {
    if (!text) return;
    navigator?.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const runAction = async (party, action) => {
    if (!canManage || busyPartyId) return;
    if (action === 'regenerate' && !window.confirm(`Regenerate link for "${party.firm_name || party.name}"? Their OLD link will stop working immediately.`)) return;
    if (action === 'reset_pin' && !window.confirm(`Generate a new 4-digit PIN for "${party.firm_name || party.name}"?`)) return;
    setBusyPartyId(String(party.id));
    setErrorMsg('');
    try {
      const res = await managePartySaleLink(party, tenantId, { action });
      if (!res?.success) setErrorMsg(res?.error || 'Action failed.');
      else await onRefresh?.();
    } catch (err) {
      setErrorMsg(err.message || 'Action failed.');
    } finally {
      setBusyPartyId('');
    }
  };

  const handleBulkGenerate = async () => {
    if (!canManage || bulkBusy) return;
    const missing = rows.filter(r => r.linkStatus === 'NOT_GENERATED' && r.partyActive).map(r => r.party);
    if (!missing.length) {
      setErrorMsg('All active parties already have links generated.');
      return;
    }
    if (!window.confirm(`Generate Party Sale links & 4-digit PINs for ${missing.length} active parties?`)) return;
    setBulkBusy(true);
    setErrorMsg('');
    try {
      const res = await bulkGeneratePartySaleLinks(missing, tenantId);
      if (!res?.success) setErrorMsg(res?.error || 'Bulk generation failed.');
      else await onRefresh?.();
    } catch (err) {
      setErrorMsg(err.message || 'Bulk generation failed.');
    } finally {
      setBulkBusy(false);
    }
  };

  const shareWhatsApp = (row) => {
    if (!row.link?.relativeUrl) return;
    const url = buildFullUrl(row.link.relativeUrl);
    const digits = String(row.phone || '').replace(/\D/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    const msg =
      `Hello *${row.name}*,\n\n` +
      `Submit your retail customer sales directly using your unique *${workspaceName} Party Sale Portal* link:\n` +
      `${url}\n\n` +
      `🔒 *4-Digit PIN (for "My Submitted Sales"):* *${row.link.history_pin}*\n\n` +
      `⚠️ Do not share your PIN with anyone.`;
    window.open(`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const exportLinksCsv = () => {
    const header = ['Party Name', 'Party Code', 'Tier', 'Company', 'Location', 'Link Status', 'Portal URL', '4-Digit PIN', 'PIN Reset Requested'];
    const lines = [header.join(',')];
    for (const r of filtered) {
      const vals = [
        r.name, r.code, r.tier, r.company, r.location, r.linkStatus,
        r.link?.relativeUrl ? buildFullUrl(r.link.relativeUrl) : '',
        r.link?.history_pin || '',
        r.link?.pin_reset_requested_at ? formatIST(r.link.pin_reset_requested_at) : ''
      ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`);
      lines.push(vals.join(','));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `Party_Sale_Links_${tenantId}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  const downloadQrPng = () => {
    const canvas = qrCanvasWrapRef.current?.querySelector('canvas');
    if (!canvas || !qrTarget) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `QR_${(qrTarget.code || qrTarget.name).replace(/[^a-zA-Z0-9_-]/g, '_')}.png`;
    a.click();
  };

  return (
    <div className="flex flex-col gap-3">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <button type="button" onClick={() => setStatusFilter('ALL')} className={`crm-saas-card p-3 text-left border border-solid cursor-pointer ${statusFilter === 'ALL' ? 'border-blue-500/60 bg-blue-500/5' : 'border-line'}`}>
          <span className="block text-[11px] font-semibold text-muted uppercase">Total Parties</span>
          <strong className="block text-xl font-extrabold text-ink mt-0.5 tabular-nums">{counts.total}</strong>
        </button>
        <button type="button" onClick={() => setStatusFilter('ACTIVE')} className={`crm-saas-card p-3 text-left border border-solid cursor-pointer ${statusFilter === 'ACTIVE' ? 'border-emerald-500/60 bg-emerald-500/5' : 'border-line'}`}>
          <span className="block text-[11px] font-semibold text-muted uppercase">Links Active</span>
          <strong className="block text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">{counts.active}</strong>
        </button>
        <button type="button" onClick={() => setStatusFilter('NOT_GENERATED')} className={`crm-saas-card p-3 text-left border border-solid cursor-pointer ${statusFilter === 'NOT_GENERATED' ? 'border-sky-500/60 bg-sky-500/5' : 'border-line'}`}>
          <span className="block text-[11px] font-semibold text-muted uppercase">Not Generated</span>
          <strong className="block text-xl font-extrabold text-sky-600 dark:text-sky-400 mt-0.5 tabular-nums">{counts.missing}</strong>
        </button>
        <button type="button" onClick={() => setStatusFilter('DISABLED')} className={`crm-saas-card p-3 text-left border border-solid cursor-pointer ${statusFilter === 'DISABLED' ? 'border-slate-500/60 bg-slate-500/5' : 'border-line'}`}>
          <span className="block text-[11px] font-semibold text-muted uppercase">Disabled</span>
          <strong className="block text-xl font-extrabold text-muted mt-0.5 tabular-nums">{counts.disabled}</strong>
        </button>
        <button type="button" onClick={() => setStatusFilter('PIN_RESET')} className={`crm-saas-card p-3 text-left border border-solid cursor-pointer ${statusFilter === 'PIN_RESET' ? 'border-red-500/60 bg-red-500/5' : 'border-line'}`}>
          <span className="block text-[11px] font-semibold text-muted uppercase">PIN Reset Alerts</span>
          <strong className="block text-xl font-extrabold text-red-600 dark:text-red-400 mt-0.5 tabular-nums">{counts.pinResets}</strong>
        </button>
      </div>

      {errorMsg && <p role="alert" className="m-0 text-xs text-red-500">{errorMsg}</p>}

      {/* Toolbar */}
      <div className="crm-saas-card px-3.5 py-2.5 flex items-center justify-between flex-wrap gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-[300px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => { setSearchTerm(e.target.value); setCurrentPage(1); }}
            placeholder="Search Firm, Code, City, Tier..."
            className="w-full py-1.5 pr-3 pl-8 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent"
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select value={tierFilter} onChange={e => { setTierFilter(e.target.value); setCurrentPage(1); }} className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-lg text-ink text-xs">
            <option value="ALL">All Tiers</option>
            <option value="Distributor">Distributor</option>
            <option value="Dealer">Dealer</option>
            <option value="Sub-Dealer">Sub-Dealer</option>
          </select>
          <select value={statusFilter} onChange={e => { setStatusFilter(e.target.value); setCurrentPage(1); }} className="px-2.5 py-1.5 bg-canvas border border-solid border-line rounded-lg text-ink text-xs">
            <option value="ALL">All Link Statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="NOT_GENERATED">Not Generated</option>
            <option value="DISABLED">Disabled</option>
            <option value="PIN_RESET">PIN Reset Requested</option>
          </select>
          <button type="button" onClick={exportLinksCsv} className="px-3 py-1.5 bg-canvas hover:bg-raised border border-solid border-line rounded-lg text-ink text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
            <Download size={13} />
            Export CSV
          </button>
          {canManage && counts.missing > 0 && (
            <button type="button" disabled={bulkBusy} onClick={handleBulkGenerate} className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 border-0 rounded-lg text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60">
              <Sparkles size={13} />
              {bulkBusy ? 'Generating...' : `Bulk Generate (${counts.missing})`}
            </button>
          )}
        </div>
      </div>

      {/* Links Table */}
      <div className="crm-saas-card overflow-hidden">
        <div className="overflow-auto max-h-[calc(100vh-360px)]">
          <table className="w-full border-collapse text-left text-[0.8rem] min-w-[960px]">
            <thead className="sticky top-0 z-10 bg-canvas text-muted border-0 border-b border-solid border-line">
              <tr>
                <th className="px-3 py-2.5 font-semibold">Party Profile</th>
                <th className="px-3 py-2.5 font-semibold">Link Status</th>
                <th className="px-3 py-2.5 font-semibold">4-Digit History PIN</th>
                <th className="px-3 py-2.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.length === 0 ? (
                <tr><td colSpan={4} className="p-10 text-center text-muted">No parties match this filter.</td></tr>
              ) : pageRows.map(row => {
                const isBusy = busyPartyId === row.partyId;
                const pinShown = revealedPinId === row.partyId;
                return (
                  <tr key={row.partyId} className="border-0 border-b border-solid border-line hover:bg-raised/60">
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <Building2 size={13} className="text-orange-500 shrink-0" />
                        <strong className="text-ink">{row.name}</strong>
                        <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-canvas border border-solid border-line text-muted font-bold">{row.tier}</span>
                        {row.company && <span className="text-[10.5px] font-mono text-muted">[{row.company}]</span>}
                      </div>
                      <span className="text-[11px] text-muted block mt-0.5">
                        {[row.code, row.location].filter(Boolean).join(' · ') || '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {row.linkStatus === 'ACTIVE' && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 border border-solid border-emerald-500/30">
                            🟢 Active v{row.link.token_version || 1}
                          </span>
                        )}
                        {row.linkStatus === 'DISABLED' && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-canvas text-muted border border-solid border-line">
                            {row.link?.is_active && !row.partyActive ? `⚪ Auto-Blocked (S08: ${row.s08Status})` : '⚪ Disabled'}
                          </span>
                        )}
                        {row.linkStatus === 'NOT_GENERATED' && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-sky-500/10 text-sky-600 dark:text-sky-400 border border-solid border-sky-500/30">
                            Not Generated
                          </span>
                        )}
                        {!row.partyActive && (
                          <span className="px-1.5 py-0.5 rounded text-[10.5px] font-bold bg-red-500/12 text-red-600 border border-solid border-red-500/30">
                            S08: {row.s08Status}
                          </span>
                        )}
                      </div>
                      {row.link?.pin_reset_requested_at && (
                        <div className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-bold text-red-600 dark:text-red-400">
                          <AlertTriangle size={12} />
                          <span>PIN Reset Requested ({formatIST(row.link.pin_reset_requested_at)})</span>
                          {canManage && (
                            <button type="button" onClick={() => runAction(row.party, 'dismiss_pin_request')} className="underline bg-transparent border-0 text-muted cursor-pointer text-[10.5px]">Dismiss</button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {row.link ? (
                        <div className="inline-flex items-center gap-1.5">
                          <span className="font-mono font-bold text-ink bg-canvas border border-solid border-line rounded px-2 py-0.5 tabular-nums tracking-widest">
                            {pinShown ? row.link.history_pin : '••••'}
                          </span>
                          <button type="button" onClick={() => setRevealedPinId(pinShown ? '' : row.partyId)} title="Show/Hide PIN" className="p-1 bg-transparent border-0 text-muted hover:text-ink cursor-pointer">
                            {pinShown ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>
                          <button type="button" onClick={() => copyText(row.link.history_pin, `pin:${row.partyId}`)} title="Copy PIN" className="p-1 bg-transparent border-0 text-muted hover:text-ink cursor-pointer">
                            {copiedKey === `pin:${row.partyId}` ? <Check size={13} className="text-emerald-500" /> : <Copy size={13} />}
                          </button>
                          {canManage && (
                            <button type="button" disabled={isBusy} onClick={() => runAction(row.party, 'reset_pin')} title="Reset 4-Digit PIN" className="px-1.5 py-0.5 bg-canvas hover:bg-raised border border-solid border-line rounded text-[11px] font-semibold text-amber-600 cursor-pointer inline-flex items-center gap-1">
                              <KeyRound size={11} />
                              Reset
                            </button>
                          )}
                        </div>
                      ) : <span className="text-muted text-xs">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                        {!row.link ? (
                          canManage && (
                            <button
                              type="button"
                              disabled={isBusy || !row.partyActive}
                              onClick={() => runAction(row.party, 'generate')}
                              title={!row.partyActive ? `Party must be Active in Party Master (S08) — currently ${row.s08Status}` : 'Generate Party Sale link'}
                              className="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white border-0 rounded-md text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <Link2 size={12} />
                              {isBusy ? 'Generating...' : 'Generate Link'}
                            </button>
                          )
                        ) : (
                          <>
                            <button type="button" onClick={() => copyText(buildFullUrl(row.link.relativeUrl), `url:${row.partyId}`)} className="px-2 py-1 bg-canvas hover:bg-raised border border-solid border-line rounded-md text-ink text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                              {copiedKey === `url:${row.partyId}` ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
                              Copy
                            </button>
                            <button type="button" onClick={() => shareWhatsApp(row)} className="px-2 py-1 bg-emerald-600 hover:bg-emerald-500 border-0 rounded-md text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer">
                              <Share2 size={12} />
                              WhatsApp
                            </button>
                            <button type="button" onClick={() => setQrTarget({ ...row, fullUrl: buildFullUrl(row.link.relativeUrl) })} className="px-2 py-1 bg-canvas hover:bg-raised border border-solid border-line rounded-md text-ink text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer">
                              <QrCode size={12} />
                              QR
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy || !row.partyActive}
                                  onClick={() => runAction(row.party, 'regenerate')}
                                  title={!row.partyActive ? `Party must be Active in Party Master (S08) — currently ${row.s08Status}` : 'Regenerate (invalidates old link)'}
                                  className="p-1.5 bg-canvas hover:bg-raised border border-solid border-line rounded-md text-sky-600 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  <RefreshCw size={12} />
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy || (!row.link.is_active && !row.partyActive)}
                                  onClick={() => runAction(row.party, row.link.is_active ? 'disable' : 'enable')}
                                  title={!row.link.is_active && !row.partyActive ? `Party must be Active in Party Master (S08) — currently ${row.s08Status}` : row.link.is_active ? 'Disable Link' : 'Enable Link'}
                                  className={`p-1.5 bg-canvas hover:bg-raised border border-solid border-line rounded-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${row.link.is_active ? 'text-red-500' : 'text-emerald-600'}`}
                                >
                                  <Power size={12} />
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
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

      {/* QR Code Modal */}
      {qrTarget && (
        <div className="crm-saas-modal-backdrop z-[10060] p-4" onClick={() => setQrTarget(null)}>
          <div className="crm-saas-modal w-full max-w-[380px] p-5 text-center" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-3">
              <strong className="text-ink text-sm">Party Sale QR Code</strong>
              <button type="button" onClick={() => setQrTarget(null)} className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1"><X size={18} /></button>
            </div>
            <div ref={qrCanvasWrapRef} className="bg-white p-4 rounded-xl inline-block border border-slate-200">
              <QRCodeCanvas value={qrTarget.fullUrl} size={200} includeMargin />
            </div>
            <strong className="block text-ink text-sm mt-3">{qrTarget.name}</strong>
            <span className="block text-xs text-muted">{qrTarget.code} · {qrTarget.tier}</span>
            <p className="text-[11px] text-muted mt-1">Scan to open Party Sale Submission Form</p>
            <div className="flex justify-center gap-2 mt-4">
              <button type="button" onClick={downloadQrPng} className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold border-0 inline-flex items-center gap-1.5 cursor-pointer">
                <Download size={14} />
                Download PNG
              </button>
              <button type="button" onClick={() => shareWhatsApp(qrTarget)} className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold border-0 inline-flex items-center gap-1.5 cursor-pointer">
                <Share2 size={14} />
                WhatsApp
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
