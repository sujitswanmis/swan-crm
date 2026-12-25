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

const inputStyle = {
  width: '100%',
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Templates Strip */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>Reusable Salary Templates</h3>
            <span style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>Auto-splits Monthly Gross into Basic, HRA, Conveyance, Medical & Special Allowance</span>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={() => setShowTemplateModal(true)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '6px 12px',
                borderRadius: 8,
                border: '1px solid #0f766e',
                background: 'transparent',
                color: '#0f766e',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <Plus size={14} /> New Template
            </button>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
          {templates.map((t) => (
            <div key={t.id} style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 9, padding: 10 }}>
              <div style={{ fontWeight: 700, fontSize: 12, color: 'var(--spc-view-ink, #0f172a)' }}>{t.template_name}</div>
              <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 4 }}>
                Basic {t.basic_pct}% · HRA {t.hra_pct}% · Conv ₹{t.conveyance_fixed} · Med ₹{t.medical_fixed}
              </div>
              <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                {t.pf_applicable && <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 99, background: '#eef2ff', color: '#4338ca' }}>PF</span>}
                {t.esi_applicable && <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 99, background: '#ecfeff', color: '#0e7490' }}>ESI</span>}
                {t.pt_applicable && <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 99, background: '#fef3c7', color: '#b45309' }}>PT</span>}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Employee CTC Table */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Users size={17} color="#0f766e" />
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>
              Employee CTC, Bank & Statutory Profiles ({combinedRows.length})
            </h3>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, code, dept..."
              style={{ ...inputStyle, width: 220 }}
            />
            {canWrite && (
              <button
                type="button"
                disabled={syncing}
                onClick={handleBulkSync}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#0f766e',
                  color: '#fff',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: syncing ? 'wait' : 'pointer',
                }}
              >
                <RefreshCw size={13} /> {syncing ? 'Syncing...' : 'Sync Active Employees'}
              </button>
            )}
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <MobileTableView id="Payroll/SalaryStructures-1" hideToggle={false}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: '2px solid var(--spc-view-border, #e2e8f0)', textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                <th style={{ padding: '8px 10px' }}>Employee</th>
                <th style={{ padding: '8px 10px' }}>Dept / Branch</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>Monthly Gross</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>Basic / HRA</th>
                <th style={{ padding: '8px 10px' }}>Statutory Flags</th>
                <th style={{ padding: '8px 10px' }}>Bank / Mode</th>
                <th style={{ padding: '8px 10px', textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {combinedRows.map((row) => (
                <tr key={row.emp_email} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                  <td style={{ padding: '9px 10px' }}>
                    <div style={{ fontWeight: 700, color: 'var(--spc-view-ink, #0f172a)' }}>
                      {row.emp_name} {row.emp_code ? <span style={{ fontSize: 11, color: '#64748b' }}>({row.emp_code})</span> : null}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{row.emp_email}</div>
                  </td>
                  <td style={{ padding: '9px 10px' }}>
                    <div>{row.department}</div>
                    <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{row.branch_name}</div>
                  </td>
                  <td style={{ padding: '9px 10px', textAlign: 'right', fontWeight: 800, color: Number(row.monthly_gross || 0) > 0 ? '#0f766e' : '#b45309' }}>
                    {formatINR(row.monthly_gross || 0)}
                    {!row.hasProfile && <div style={{ fontSize: 10, fontWeight: 600, color: '#b45309' }}>Not saved yet</div>}
                  </td>
                  <td style={{ padding: '9px 10px', textAlign: 'right', color: 'var(--spc-view-muted, #475569)' }}>
                    {row.hasProfile ? `${formatINR(row.basic_amount)} / ${formatINR(row.hra_amount)}` : '—'}
                  </td>
                  <td style={{ padding: '9px 10px' }}>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {row.pf_applicable !== false && <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 99, background: '#eef2ff', color: '#4338ca', fontWeight: 700 }}>PF</span>}
                      {row.esi_applicable !== false && <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 99, background: '#ecfeff', color: '#0e7490', fontWeight: 700 }}>ESI</span>}
                      {row.pt_applicable && <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 99, background: '#fef3c7', color: '#b45309', fontWeight: 700 }}>PT</span>}
                      {Number(row.monthly_tds || 0) > 0 && <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 99, background: '#fee2e2', color: '#b91c1c', fontWeight: 700 }}>TDS ₹{row.monthly_tds}</span>}
                    </div>
                  </td>
                  <td style={{ padding: '9px 10px', fontSize: 11 }}>
                    {row.bank_account_number ? (
                      <div>
                        <span style={{ color: '#15803d', fontWeight: 700 }}>{row.payment_mode || 'NEFT'}</span> · ••••{String(row.bank_account_number).slice(-4)}
                        <div style={{ color: 'var(--spc-view-muted, #64748b)' }}>{row.bank_ifsc || row.bank_name || ''}</div>
                      </div>
                    ) : (
                      <span style={{ color: '#b45309', fontWeight: 600 }}>Bank Pending</span>
                    )}
                  </td>
                  <td style={{ padding: '9px 10px', textAlign: 'right' }}>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => openEditor(row)}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          padding: '5px 10px',
                          borderRadius: 7,
                          border: '1px solid var(--spc-view-border, #cbd5e1)',
                          background: 'transparent',
                          color: 'var(--spc-view-ink, #0f172a)',
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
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
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form
            onSubmit={handleSaveProfile}
            style={{
              background: 'var(--spc-view-surface, #fff)',
              color: 'var(--spc-view-ink, #0f172a)',
              borderRadius: 14,
              width: '100%',
              maxWidth: 780,
              maxHeight: '90vh',
              overflowY: 'auto',
              padding: 20,
              boxShadow: '0 20px 50px rgba(0,0,0,0.25)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, borderBottom: '1px solid var(--spc-view-border, #e2e8f0)', paddingBottom: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Configure Salary & Bank Profile — {editingProfile.emp_name}</h3>
                <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{editingProfile.emp_email} · {editingProfile.department} · {editingProfile.branch_name}</div>
              </div>
              <button type="button" onClick={() => setEditingProfile(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--spc-view-muted, #64748b)' }}>
                <X size={18} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 14 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Apply Template</label>
                <select
                  value={editingProfile.template_id || ''}
                  onChange={(e) => applyTemplateToEditor(e.target.value)}
                  style={inputStyle}
                >
                  <option value="">Custom Breakup</option>
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>{t.template_name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Monthly Gross Salary (₹)</label>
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
                  style={{ ...inputStyle, fontWeight: 800 }}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Effective From (IST)</label>
                <input
                  type="date"
                  value={editingProfile.effective_from}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, effective_from: e.target.value }))}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Date of Joining (Gratuity)</label>
                <input
                  type="date"
                  value={editingProfile.date_of_joining || ''}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, date_of_joining: e.target.value }))}
                  style={inputStyle}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Designation</label>
                <input
                  type="text"
                  value={editingProfile.designation}
                  onChange={(e) => setEditingProfile((p) => ({ ...p, designation: e.target.value }))}
                  style={inputStyle}
                />
              </div>
            </div>

            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 8, color: '#0f766e' }}>Monthly Earnings Breakup (₹)</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8, marginBottom: 14 }}>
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
                  <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>{lbl}</label>
                  <input
                    type="number"
                    min="0"
                    value={editingProfile[k]}
                    onChange={(e) => setEditingProfile((p) => ({ ...p, [k]: Number(e.target.value || 0) }))}
                    style={inputStyle}
                  />
                </div>
              ))}
            </div>

            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 8, color: '#4f46e5' }}>Statutory Applicability & Tax</div>
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 10, fontSize: 12 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={editingProfile.pf_applicable} onChange={(e) => setEditingProfile((p) => ({ ...p, pf_applicable: e.target.checked }))} />
                PF Applicable (12%)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={editingProfile.pf_on_actual_basic} onChange={(e) => setEditingProfile((p) => ({ ...p, pf_on_actual_basic: e.target.checked }))} />
                PF on Actual Basic (Ignore ₹15k cap)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={editingProfile.esi_applicable} onChange={(e) => setEditingProfile((p) => ({ ...p, esi_applicable: e.target.checked }))} />
                ESI Applicable (≤ ₹21k)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={editingProfile.pt_applicable} onChange={(e) => setEditingProfile((p) => ({ ...p, pt_applicable: e.target.checked }))} />
                Professional Tax (PT)
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={editingProfile.gratuity_applicable !== false} onChange={(e) => setEditingProfile((p) => ({ ...p, gratuity_applicable: e.target.checked }))} />
                Gratuity Eligible (CTC)
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, marginBottom: 14 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>PT State</label>
                <select value={editingProfile.pt_state || 'Punjab'} onChange={(e) => setEditingProfile((p) => ({ ...p, pt_state: e.target.value }))} style={inputStyle}>
                  {INDIAN_PT_STATES.map((st) => <option key={st} value={st}>{st}</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>PT Override (₹, optional)</label>
                <input type="number" min="0" value={editingProfile.pt_override} onChange={(e) => setEditingProfile((p) => ({ ...p, pt_override: e.target.value }))} placeholder="Auto slab" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>Monthly TDS (₹)</label>
                <input type="number" min="0" value={editingProfile.monthly_tds} onChange={(e) => setEditingProfile((p) => ({ ...p, monthly_tds: Number(e.target.value || 0) }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>PAN Number</label>
                <input type="text" value={editingProfile.pan_number} onChange={(e) => setEditingProfile((p) => ({ ...p, pan_number: e.target.value.toUpperCase() }))} placeholder="ABCDE1234F" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>UAN (PF)</label>
                <input type="text" value={editingProfile.uan_number} onChange={(e) => setEditingProfile((p) => ({ ...p, uan_number: e.target.value }))} placeholder="12-digit UAN" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>ESIC IP No</label>
                <input type="text" value={editingProfile.esic_number} onChange={(e) => setEditingProfile((p) => ({ ...p, esic_number: e.target.value }))} placeholder="10-digit ESIC" style={inputStyle} />
              </div>
            </div>

            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 8, color: '#2563eb' }}>Bank & Payout Details</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(155px, 1fr))', gap: 8, marginBottom: 14 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>Payment Mode</label>
                <select value={editingProfile.payment_mode} onChange={(e) => setEditingProfile((p) => ({ ...p, payment_mode: e.target.value }))} style={inputStyle}>
                  {['NEFT', 'IMPS', 'UPI', 'CASH', 'CHEQUE'].map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>Bank Name</label>
                <input type="text" value={editingProfile.bank_name} onChange={(e) => setEditingProfile((p) => ({ ...p, bank_name: e.target.value }))} placeholder="HDFC / SBI / ICICI" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>Account Holder</label>
                <input type="text" value={editingProfile.bank_account_holder} onChange={(e) => setEditingProfile((p) => ({ ...p, bank_account_holder: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>Account Number</label>
                <input type="text" value={editingProfile.bank_account_number} onChange={(e) => setEditingProfile((p) => ({ ...p, bank_account_number: e.target.value }))} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>IFSC Code</label>
                <input type="text" value={editingProfile.bank_ifsc} onChange={(e) => setEditingProfile((p) => ({ ...p, bank_ifsc: e.target.value.toUpperCase() }))} placeholder="HDFC0001234" style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 600, display: 'block', marginBottom: 3 }}>Revision Note</label>
                <input type="text" value={editingProfile.revision_note} onChange={(e) => setEditingProfile((p) => ({ ...p, revision_note: e.target.value }))} placeholder="e.g. Annual increment" style={inputStyle} />
              </div>
            </div>

            {editingProfile.revision_history?.length > 0 && (
              <div style={{ marginBottom: 14, padding: 10, borderRadius: 8, background: 'var(--spc-view-bg, #f8fafc)', fontSize: 11 }}>
                <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
                  <History size={12} /> Salary Revision History
                </div>
                {editingProfile.revision_history.slice(0, 4).map((h, i) => (
                  <div key={i} style={{ color: 'var(--spc-view-muted, #475569)' }}>
                    {h.revised_at_ist}: {formatINR(h.previous_gross)} ➔ <strong>{formatINR(h.new_gross)}</strong> ({h.note || 'Revised'} by {h.revised_by})
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setEditingProfile(null)} style={{ padding: '8px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12, fontWeight: 600 }}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProfile}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}
              >
                <Save size={14} /> {savingProfile ? 'Saving...' : 'Save CTC Profile'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Template Modal */}
      {showTemplateModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleCreateTemplate} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 480, padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>Create Salary Structure Template</h3>
              <button type="button" onClick={() => setShowTemplateModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input required placeholder="Template Name (e.g. Plant Worker PF+ESI)" value={tplForm.template_name} onChange={(e) => setTplForm((p) => ({ ...p, template_name: e.target.value }))} style={inputStyle} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600 }}>Basic %</label>
                  <input type="number" value={tplForm.basic_pct} onChange={(e) => setTplForm((p) => ({ ...p, basic_pct: Number(e.target.value || 0) }))} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600 }}>HRA %</label>
                  <input type="number" value={tplForm.hra_pct} onChange={(e) => setTplForm((p) => ({ ...p, hra_pct: Number(e.target.value || 0) }))} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600 }}>DA %</label>
                  <input type="number" value={tplForm.da_pct} onChange={(e) => setTplForm((p) => ({ ...p, da_pct: Number(e.target.value || 0) }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600 }}>Conveyance Fixed (₹)</label>
                  <input type="number" value={tplForm.conveyance_fixed} onChange={(e) => setTplForm((p) => ({ ...p, conveyance_fixed: Number(e.target.value || 0) }))} style={inputStyle} />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 600 }}>Medical Fixed (₹)</label>
                  <input type="number" value={tplForm.medical_fixed} onChange={(e) => setTplForm((p) => ({ ...p, medical_fixed: Number(e.target.value || 0) }))} style={inputStyle} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 14, fontSize: 12 }}>
                <label><input type="checkbox" checked={tplForm.pf_applicable} onChange={(e) => setTplForm((p) => ({ ...p, pf_applicable: e.target.checked }))} /> PF</label>
                <label><input type="checkbox" checked={tplForm.esi_applicable} onChange={(e) => setTplForm((p) => ({ ...p, esi_applicable: e.target.checked }))} /> ESI</label>
                <label><input type="checkbox" checked={tplForm.pt_applicable} onChange={(e) => setTplForm((p) => ({ ...p, pt_applicable: e.target.checked }))} /> PT</label>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                <button type="button" onClick={() => setShowTemplateModal(false)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                <button type="submit" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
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
