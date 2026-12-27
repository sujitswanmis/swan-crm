'use client';

import React, { useState, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import { Users, RefreshCw, Plus, Edit3, Save, X, CheckCircle2, History } from 'lucide-react';
import {
  INDIAN_PT_STATES,
  computeSalaryBreakupFromTemplate,
  formatINR,
  getISTTodayISO,
} from '@/lib/payrollCalculations';
import {
  bulkSyncEmployeesToPayroll,
  saveEmployeePayrollProfile,
  saveSalaryTemplate,
} from '@/app/actions/payroll';

const INPUT_BASE_CLS =
  'box-border rounded-lg border border-solid border-line-strong bg-surface px-2.5 py-[7px] text-[13px] text-ink outline-none focus:border-teal-700 dark:focus:border-teal-400';
const INPUT_CLS = `${INPUT_BASE_CLS} w-full`;
const LABEL_SM_CLS = 'mb-[3px] block text-[11px] font-semibold text-ink';
const LABEL_BOLD_CLS = 'mb-1 block text-[11px] font-bold text-ink';
const CHECK_CLS = 'border-0 cursor-pointer accent-teal-700 dark:accent-teal-500';
const BADGE_PF_CLS =
  'rounded-full border border-solid border-indigo-500/25 bg-indigo-500/12 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300';
const BADGE_ESI_CLS =
  'rounded-full border border-solid border-cyan-500/25 bg-cyan-500/12 px-1.5 py-0.5 text-[10px] font-bold text-cyan-700 dark:text-cyan-300';
const BADGE_PT_CLS =
  'rounded-full border border-solid border-amber-500/25 bg-amber-500/12 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300';
const BADGE_TDS_CLS =
  'rounded-full border border-solid border-red-500/25 bg-red-500/12 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-red-700 dark:text-red-300';

export default function SalaryStructuresTab({
  tenantId,
  branchFilter = 'All',
  profiles = [],
  employees = [],
  templates = [],
  canWrite = false,
  onReload,
  onToast,
}) {
  const [search, setSearch] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [editingProfile, setEditingProfile] = useState(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [tplForm, setTplForm] = useState({
    template_name: '',
    description: '',
    basic_pct: 50,
    hra_pct: 20,
    da_pct: 0,
    conveyance_fixed: 1600,
    medical_fixed: 1250,
    pf_applicable: true,
    esi_applicable: true,
    pt_applicable: false,
  });

  // Merge active directory + existing payroll profiles
  const combinedRows = useMemo(() => {
    const byEmail = new Map();
    for (const p of profiles) {
      byEmail.set(String(p.emp_email || '').toLowerCase(), { ...p, hasProfile: true });
    }
    for (const e of employees) {
      const em = String(e.email || '').toLowerCase();
      if (!byEmail.has(em)) {
        byEmail.set(em, {
          user_id: e.user_id,
          emp_email: em,
          emp_code: e.emp_code || '',
          emp_name: e.emp_name,
          department: e.department || 'General',
          designation: e.designation || 'Staff',
          branch_name: e.branch_name || 'Head Office',
          monthly_gross: Number(e.base_salary_hint || 0),
          hasProfile: false,
        });
      }
    }
    const q = search.trim().toLowerCase();
    return Array.from(byEmail.values())
      .filter((r) => {
        if (!q) return true;
        return (
          String(r.emp_name || '').toLowerCase().includes(q) ||
          String(r.emp_email || '').toLowerCase().includes(q) ||
          String(r.emp_code || '').toLowerCase().includes(q) ||
          String(r.department || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => String(a.emp_name || '').localeCompare(String(b.emp_name || '')));
  }, [profiles, employees, search]);

  const handleBulkSync = async () => {
    setSyncing(true);
    try {
      const res = await bulkSyncEmployeesToPayroll({ requestedTenantId: tenantId, branchFilter });
      if (res.success) {
        onToast(res.message || 'Employees synced.', 'success');
        await onReload();
      } else {
        onToast(res.error || 'Sync failed.', 'error');
      }
    } finally {
      setSyncing(false);
    }
  };

  const openEditor = (row) => {
    const defTpl = templates.find((t) => t.is_default) || templates[0];
    const breakup = row.hasProfile
      ? {
          monthly_gross: Number(row.monthly_gross || 0),
          basic_amount: Number(row.basic_amount || 0),
          hra_amount: Number(row.hra_amount || 0),
          da_amount: Number(row.da_amount || 0),
          conveyance_amount: Number(row.conveyance_amount || 0),
          medical_amount: Number(row.medical_amount || 0),
          special_allowance: Number(row.special_allowance || 0),
          other_fixed_allowance: Number(row.other_fixed_allowance || 0),
        }
      : computeSalaryBreakupFromTemplate(row.monthly_gross || 0, defTpl);

    setEditingProfile({
      user_id: row.user_id || null,
      emp_email: row.emp_email,
      emp_code: row.emp_code || '',
      emp_name: row.emp_name,
      department: row.department || 'General',
      designation: row.designation || 'Staff',
      branch_name: row.branch_name || 'Head Office',
      template_id: row.template_id || defTpl?.id || '',
      effective_from: row.effective_from || getISTTodayISO(),
      ...breakup,
      pf_applicable: row.pf_applicable !== false,
      pf_on_actual_basic: Boolean(row.pf_on_actual_basic),
      esi_applicable: row.esi_applicable !== false,
      pt_applicable: Boolean(row.pt_applicable),
      gratuity_applicable: row.gratuity_applicable !== false,
      date_of_joining: row.date_of_joining || '',
      pt_state: row.pt_state || 'Punjab',
      pt_override: row.pt_override ?? '',
      monthly_tds: Number(row.monthly_tds || 0),
      payment_mode: row.payment_mode || 'NEFT',
      bank_name: row.bank_name || '',
      bank_account_holder: row.bank_account_holder || row.emp_name,
      bank_account_number: row.bank_account_number || '',
      bank_ifsc: row.bank_ifsc || '',
      upi_id: row.upi_id || '',
      pan_number: row.pan_number || '',
      uan_number: row.uan_number || '',
      esic_number: row.esic_number || '',
      revision_note: '',
      revision_history: Array.isArray(row.revision_history) ? row.revision_history : [],
    });
  };

  const applyTemplateToEditor = (tplId, grossOverride = null) => {
    if (!editingProfile) return;
    const tpl = templates.find((t) => t.id === tplId);
    const gross = grossOverride !== null ? Number(grossOverride || 0) : Number(editingProfile.monthly_gross || 0);
    const breakup = computeSalaryBreakupFromTemplate(gross, tpl || {});
    setEditingProfile((prev) => ({
      ...prev,
      template_id: tplId,
      ...breakup,
      pf_applicable: tpl ? tpl.pf_applicable !== false : prev.pf_applicable,
      esi_applicable: tpl ? tpl.esi_applicable !== false : prev.esi_applicable,
      pt_applicable: tpl ? Boolean(tpl.pt_applicable) : prev.pt_applicable,
    }));
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!editingProfile) return;
    setSavingProfile(true);
    try {
      const res = await saveEmployeePayrollProfile(editingProfile, tenantId);
      if (res.success) {
        onToast(`Saved CTC profile for ${editingProfile.emp_name}`, 'success');
        setEditingProfile(null);
        await onReload();
      } else {
        onToast(res.error || 'Failed to save profile', 'error');
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleCreateTemplate = async (e) => {
    e.preventDefault();
    const res = await saveSalaryTemplate(tplForm, tenantId);
    if (res.success) {
      onToast('Salary structure template saved.', 'success');
      setShowTemplateModal(false);
      setTplForm({
        template_name: '',
        description: '',
        basic_pct: 50,
        hra_pct: 20,
        da_pct: 0,
        conveyance_fixed: 1600,
        medical_fixed: 1250,
        pf_applicable: true,
        esi_applicable: true,
        pt_applicable: false,
      });
      await onReload();
    } else {
      onToast(res.error || 'Failed to save template', 'error');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Templates Strip */}
      <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-2.5 md:p-3.5">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h3 className="m-0 text-sm font-bold text-ink">Reusable Salary Templates</h3>
            <span className="hidden md:inline text-[11px] text-muted">Auto-splits Monthly Gross into Basic, HRA, Conveyance, Medical & Special Allowance</span>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-[5px] rounded-lg border border-solid border-teal-700 bg-transparent px-3 py-1.5 text-xs font-bold text-teal-700 transition-colors hover:bg-teal-500/10 dark:border-teal-400 dark:text-teal-300"
            >
              <Plus size={14} /> New Template
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2 md:gap-2.5">
          {templates.map((t) => (
            <div key={t.id} className="min-w-0 rounded-[9px] border border-solid border-line p-2.5">
              <div className="text-xs font-bold text-ink">{t.template_name}</div>
              <div className="mt-1 text-[11px] tabular-nums text-muted">
                Basic {t.basic_pct}% · HRA {t.hra_pct}% · Conv ₹{t.conveyance_fixed} · Med ₹{t.medical_fixed}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {t.pf_applicable && <span className={BADGE_PF_CLS}>PF</span>}
                {t.esi_applicable && <span className={BADGE_ESI_CLS}>ESI</span>}
                {t.pt_applicable && <span className={BADGE_PT_CLS}>PT</span>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Employee CTC Table */}
      <div className="min-w-0 rounded-xl border border-solid border-line bg-surface p-3 md:p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <Users size={17} className="shrink-0 text-teal-700 dark:text-teal-400" />
            <h3 className="m-0 text-[15px] font-bold text-ink">
              Employee CTC, Bank & Statutory Profiles ({combinedRows.length})
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, code, dept..."
              className={`${INPUT_BASE_CLS} w-full sm:w-[220px] min-w-0`}
            />
            {canWrite && (
              <button
                type="button"
                disabled={syncing}
                onClick={handleBulkSync}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-teal-700 px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-teal-800 disabled:cursor-wait disabled:opacity-75 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <RefreshCw size={13} /> {syncing ? 'Syncing...' : 'Sync Active Employees'}
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <MobileTableView id="Payroll/SalaryStructures-1" hideToggle={false}>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-0 border-b-2 border-solid border-line text-left text-muted">
                <th className="px-2.5 py-2">Employee</th>
                <th className="px-2.5 py-2">Dept / Branch</th>
                <th className="px-2.5 py-2 text-right">Monthly Gross</th>
                <th className="px-2.5 py-2 text-right">Basic / HRA</th>
                <th className="px-2.5 py-2">Statutory Flags</th>
                <th className="px-2.5 py-2">Bank / Mode</th>
                <th className="px-2.5 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {combinedRows.map((row) => (
                <tr key={row.emp_email} className="border-0 border-b border-solid border-line">
                  <td className="px-2.5 py-[9px]">
                    <div className="font-bold text-ink">
                      {row.emp_name} {row.emp_code ? <span className="text-[11px] font-medium text-muted">({row.emp_code})</span> : null}
                    </div>
                    <div className="text-[11px] text-muted">{row.emp_email}</div>
                  </td>
                  <td className="px-2.5 py-[9px]">
                    <div className="text-ink">{row.department}</div>
                    <div className="text-[11px] text-muted">{row.branch_name}</div>
                  </td>
                  <td
                    className={`px-2.5 py-[9px] text-right font-extrabold tabular-nums ${
                      Number(row.monthly_gross || 0) > 0
                        ? 'text-teal-700 dark:text-teal-400'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {formatINR(row.monthly_gross || 0)}
                    {!row.hasProfile && <div className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">Not saved yet</div>}
                  </td>
                  <td className="px-2.5 py-[9px] text-right tabular-nums text-muted">
                    {row.hasProfile ? `${formatINR(row.basic_amount)} / ${formatINR(row.hra_amount)}` : '—'}
                  </td>
                  <td className="px-2.5 py-[9px]">
                    <div className="flex flex-wrap gap-1">
                      {row.pf_applicable !== false && <span className={BADGE_PF_CLS}>PF</span>}
                      {row.esi_applicable !== false && <span className={BADGE_ESI_CLS}>ESI</span>}
                      {row.pt_applicable && <span className={BADGE_PT_CLS}>PT</span>}
                      {Number(row.monthly_tds || 0) > 0 && <span className={BADGE_TDS_CLS}>TDS ₹{row.monthly_tds}</span>}
                    </div>
                  </td>
                  <td className="px-2.5 py-[9px] text-[11px]">
                    {row.bank_account_number ? (
                      <div>
                        <span className="font-bold text-emerald-700 dark:text-emerald-300">{row.payment_mode || 'NEFT'}</span> · <span className="tabular-nums">••••{String(row.bank_account_number).slice(-4)}</span>
                        <div className="text-muted">{row.bank_ifsc || row.bank_name || ''}</div>
                      </div>
                    ) : (
                      <span className="font-semibold text-amber-700 dark:text-amber-300">Bank Pending</span>
                    )}
                  </td>
                  <td className="px-2.5 py-[9px] text-right">
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => openEditor(row)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-[7px] border border-solid border-line-strong bg-transparent px-2.5 py-[5px] text-[11px] font-bold text-ink transition-colors hover:bg-raised"
                      >
                        <Edit3 size={12} /> Configure
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </MobileTableView>
        </div>
      </div>

      {/* Employee CTC Editor Modal */}
      {editingProfile && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/55 p-4">
          <form
            onSubmit={handleSaveProfile}
            className="box-border max-h-[90vh] w-full max-w-[780px] overflow-y-auto rounded-[14px] border border-solid border-line bg-surface p-3.5 md:p-5 text-ink shadow-[0_20px_50px_rgba(0,0,0,0.25)]"
          >
            <div className="mb-3.5 flex items-center justify-between gap-3 border-0 border-b border-solid border-line pb-2.5">
              <div className="min-w-0">
                <h3 className="m-0 text-base font-extrabold text-ink">Configure Salary & Bank Profile — {editingProfile.emp_name}</h3>
                <div className="text-[11px] text-muted">{editingProfile.emp_email} · {editingProfile.department} · {editingProfile.branch_name}</div>
              </div>
              <button
                type="button"
                onClick={() => setEditingProfile(null)}
                className="shrink-0 cursor-pointer border-0 bg-transparent p-1 text-muted hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-2.5">
              <div>
                <label className={LABEL_BOLD_CLS}>Apply Template</label>
                <select
                  value={editingProfile.template_id || ''}
                  onChange={(e) => applyTemplateToEditor(e.target.value)}
                  className={INPUT_CLS}
                >
                  <option value="">Custom Breakup</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>{t.template_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={LABEL_BOLD_CLS}>Monthly Gross Salary (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={editingProfile.monthly_gross}
                  onChange={(e) => {
                    const g = Number(e.target.value || 0);
                    if (editingProfile.template_id) {
                      applyTemplateToEditor(editingProfile.template_id, g);
                    } else {
                      setEditingProfile((p) => ({ ...p, monthly_gross: g }));
                    }
                  }}
                  className={`${INPUT_CLS} font-extrabold tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_BOLD_CLS}>Effective From (IST)</label>
                <input
                  type="date"
                  value={editingProfile.effective_from}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, effective_from: e.target.value }))}
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_BOLD_CLS}>Date of Joining (Gratuity)</label>
                <input
                  type="date"
                  value={editingProfile.date_of_joining || ''}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, date_of_joining: e.target.value }))}
                  className={`${INPUT_CLS} tabular-nums`}
                />
              </div>
              <div>
                <label className={LABEL_BOLD_CLS}>Designation</label>
                <input
                  type="text"
                  value={editingProfile.designation}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, designation: e.target.value }))}
                  className={INPUT_CLS}
                />
              </div>
            </div>

            <div className="mb-2 text-xs font-extrabold text-teal-700 dark:text-teal-400">Monthly Earnings Breakup (₹)</div>
            <div className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2">
              {[
                ['basic_amount', 'Basic'],
                ['hra_amount', 'HRA'],
                ['da_amount', 'DA'],
                ['conveyance_amount', 'Conveyance'],
                ['medical_amount', 'Medical'],
                ['special_allowance', 'Special Allow.'],
                ['other_fixed_allowance', 'Other Fixed'],
              ].map(([k, lbl]) => (
                <div key={k}>
                  <label className={LABEL_SM_CLS}>{lbl}</label>
                  <input
                    type="number"
                    min="0"
                    value={editingProfile[k]}
                    onChange={(e) => setEditingProfile((p) => ({ ...p, [k]: Number(e.target.value || 0) }))}
                    className={`${INPUT_CLS} tabular-nums`}
                  />
                </div>
              ))}
            </div>

            <div className="mb-2 text-xs font-extrabold text-indigo-600 dark:text-indigo-400">Statutory Applicability & Tax</div>
            <div className="mb-2.5 flex flex-wrap gap-4 text-xs text-ink">
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" className={CHECK_CLS} checked={editingProfile.pf_applicable} onChange={(e) => setEditingProfile((p) => ({ ...p, pf_applicable: e.target.checked }))} />
                PF Applicable (12%)
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" className={CHECK_CLS} checked={editingProfile.pf_on_actual_basic} onChange={(e) => setEditingProfile((p) => ({ ...p, pf_on_actual_basic: e.target.checked }))} />
                PF on Actual Basic (Ignore ₹15k cap)
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" className={CHECK_CLS} checked={editingProfile.esi_applicable} onChange={(e) => setEditingProfile((p) => ({ ...p, esi_applicable: e.target.checked }))} />
                ESI Applicable (≤ ₹21k)
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" className={CHECK_CLS} checked={editingProfile.pt_applicable} onChange={(e) => setEditingProfile((p) => ({ ...p, pt_applicable: e.target.checked }))} />
                Professional Tax (PT)
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" className={CHECK_CLS} checked={editingProfile.gratuity_applicable !== false} onChange={(e) => setEditingProfile((p) => ({ ...p, gratuity_applicable: e.target.checked }))} />
                Gratuity Eligible (CTC)
              </label>
            </div>

            <div className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
              <div>
                <label className={LABEL_SM_CLS}>PT State</label>
                <select value={editingProfile.pt_state || 'Punjab'} onChange={(e) => setEditingProfile((p) => ({ ...p, pt_state: e.target.value }))} className={INPUT_CLS}>
                  {INDIAN_PT_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_SM_CLS}>PT Override (₹, optional)</label>
                <input type="number" min="0" value={editingProfile.pt_override} onChange={(e) => setEditingProfile((p) => ({ ...p, pt_override: e.target.value }))} placeholder="Auto slab" className={`${INPUT_CLS} tabular-nums`} />
              </div>
              <div>
                <label className={LABEL_SM_CLS}>Monthly TDS (₹)</label>
                <input type="number" min="0" value={editingProfile.monthly_tds} onChange={(e) => setEditingProfile((p) => ({ ...p, monthly_tds: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
              </div>
              <div>
                <label className={LABEL_SM_CLS}>PAN Number</label>
                <input type="text" value={editingProfile.pan_number} onChange={(e) => setEditingProfile((p) => ({ ...p, pan_number: e.target.value.toUpperCase() }))} placeholder="ABCDE1234F" className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_SM_CLS}>UAN (PF)</label>
                <input type="text" value={editingProfile.uan_number} onChange={(e) => setEditingProfile((p) => ({ ...p, uan_number: e.target.value }))} placeholder="12-digit UAN" className={`${INPUT_CLS} tabular-nums`} />
              </div>
              <div>
                <label className={LABEL_SM_CLS}>ESIC IP No</label>
                <input type="text" value={editingProfile.esic_number} onChange={(e) => setEditingProfile((p) => ({ ...p, esic_number: e.target.value }))} placeholder="10-digit ESIC" className={`${INPUT_CLS} tabular-nums`} />
              </div>
            </div>

            <div className="mb-2 text-xs font-extrabold text-blue-600 dark:text-blue-400">Bank & Payout Details</div>
            <div className="mb-3.5 grid grid-cols-[repeat(auto-fit,minmax(155px,1fr))] gap-2">
              <div>
                <label className={LABEL_SM_CLS}>Payment Mode</label>
                <select value={editingProfile.payment_mode} onChange={(e) => setEditingProfile((p) => ({ ...p, payment_mode: e.target.value }))} className={INPUT_CLS}>
                  {['NEFT', 'IMPS', 'UPI', 'CASH', 'CHEQUE'].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div>
                <label className={LABEL_SM_CLS}>Bank Name</label>
                <input type="text" value={editingProfile.bank_name} onChange={(e) => setEditingProfile((p) => ({ ...p, bank_name: e.target.value }))} placeholder="HDFC / SBI / ICICI" className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_SM_CLS}>Account Holder</label>
                <input type="text" value={editingProfile.bank_account_holder} onChange={(e) => setEditingProfile((p) => ({ ...p, bank_account_holder: e.target.value }))} className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_SM_CLS}>Account Number</label>
                <input type="text" value={editingProfile.bank_account_number} onChange={(e) => setEditingProfile((p) => ({ ...p, bank_account_number: e.target.value }))} className={`${INPUT_CLS} tabular-nums`} />
              </div>
              <div>
                <label className={LABEL_SM_CLS}>IFSC Code</label>
                <input type="text" value={editingProfile.bank_ifsc} onChange={(e) => setEditingProfile((p) => ({ ...p, bank_ifsc: e.target.value.toUpperCase() }))} placeholder="HDFC0001234" className={INPUT_CLS} />
              </div>
              <div>
                <label className={LABEL_SM_CLS}>Revision Note</label>
                <input type="text" value={editingProfile.revision_note} onChange={(e) => setEditingProfile((p) => ({ ...p, revision_note: e.target.value }))} placeholder="e.g. Annual increment" className={INPUT_CLS} />
              </div>
            </div>

            {editingProfile.revision_history?.length > 0 && (
              <div className="mb-3.5 rounded-lg border border-solid border-line bg-canvas p-2.5 text-[11px]">
                <div className="mb-1 flex items-center gap-[5px] font-bold text-ink">
                  <History size={12} /> Salary Revision History
                </div>
                {editingProfile.revision_history.slice(0, 4).map((h, i) => (
                  <div key={i} className="tabular-nums text-muted">
                    {h.revised_at_ist}: {formatINR(h.previous_gross)} ➔ <strong className="text-ink">{formatINR(h.new_gross)}</strong> ({h.note || 'Revised'} by {h.revised_by})
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingProfile(null)}
                className="cursor-pointer rounded-lg border border-solid border-line-strong bg-transparent px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-raised"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-teal-700 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-65 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Save size={14} /> {savingProfile ? 'Saving...' : 'Save CTC Profile'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Template Modal */}
      {showTemplateModal && (
        <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/55 p-4">
          <form
            onSubmit={handleCreateTemplate}
            className="box-border w-full max-w-[480px] rounded-[14px] border border-solid border-line bg-surface p-5 text-ink shadow-[0_20px_50px_rgba(0,0,0,0.25)]"
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="m-0 text-[15px] font-extrabold text-ink">Create Salary Structure Template</h3>
              <button
                type="button"
                onClick={() => setShowTemplateModal(false)}
                className="cursor-pointer border-0 bg-transparent p-1 text-muted hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>
            <div className="flex flex-col gap-2.5">
              <input
                required
                placeholder="Template Name (e.g. Plant Worker PF+ESI)"
                value={tplForm.template_name}
                onChange={(e) => setTplForm((p) => ({ ...p, template_name: e.target.value }))}
                className={INPUT_CLS}
              />
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className={LABEL_SM_CLS}>Basic %</label>
                  <input type="number" value={tplForm.basic_pct} onChange={(e) => setTplForm((p) => ({ ...p, basic_pct: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
                <div>
                  <label className={LABEL_SM_CLS}>HRA %</label>
                  <input type="number" value={tplForm.hra_pct} onChange={(e) => setTplForm((p) => ({ ...p, hra_pct: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
                <div>
                  <label className={LABEL_SM_CLS}>DA %</label>
                  <input type="number" value={tplForm.da_pct} onChange={(e) => setTplForm((p) => ({ ...p, da_pct: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className={LABEL_SM_CLS}>Conveyance Fixed (₹)</label>
                  <input type="number" value={tplForm.conveyance_fixed} onChange={(e) => setTplForm((p) => ({ ...p, conveyance_fixed: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
                <div>
                  <label className={LABEL_SM_CLS}>Medical Fixed (₹)</label>
                  <input type="number" value={tplForm.medical_fixed} onChange={(e) => setTplForm((p) => ({ ...p, medical_fixed: Number(e.target.value || 0) }))} className={`${INPUT_CLS} tabular-nums`} />
                </div>
              </div>
              <div className="flex flex-wrap gap-3.5 text-xs text-ink">
                <label className="inline-flex cursor-pointer items-center gap-1.5"><input type="checkbox" className={CHECK_CLS} checked={tplForm.pf_applicable} onChange={(e) => setTplForm((p) => ({ ...p, pf_applicable: e.target.checked }))} /> PF</label>
                <label className="inline-flex cursor-pointer items-center gap-1.5"><input type="checkbox" className={CHECK_CLS} checked={tplForm.esi_applicable} onChange={(e) => setTplForm((p) => ({ ...p, esi_applicable: e.target.checked }))} /> ESI</label>
                <label className="inline-flex cursor-pointer items-center gap-1.5"><input type="checkbox" className={CHECK_CLS} checked={tplForm.pt_applicable} onChange={(e) => setTplForm((p) => ({ ...p, pt_applicable: e.target.checked }))} /> PT</label>
              </div>
              <div className="mt-1.5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTemplateModal(false)}
                  className="cursor-pointer rounded-lg border border-solid border-line-strong bg-transparent px-3 py-[7px] text-xs font-medium text-ink transition-colors hover:bg-raised"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex cursor-pointer items-center gap-[5px] rounded-lg border-0 bg-teal-700 px-3.5 py-[7px] text-xs font-bold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  <CheckCircle2 size={14} /> Save Template
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
