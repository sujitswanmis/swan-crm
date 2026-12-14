'use client';

import React, { useState, useMemo } from 'react';
import Papa from 'papaparse';
import { Landmark, Upload, CheckCircle2, XCircle, Plus, RefreshCw, Link2 } from 'lucide-react';
import { formatINR, formatISTDate } from '@/lib/financeGst';
import {
  saveBankAccount,
  importBankStatementLines,
  reconcileBankStatementLine,
} from '@/app/actions/financeGst';

function parseStatementDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  // DD/MM/YYYY or DD-MM-YYYY (common Indian bank CSVs)
  const m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (m) {
    const dd = m[1].padStart(2, '0');
    const mm = m[2].padStart(2, '0');
    const yy = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${yy}-${mm}-${dd}`;
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

function parseAmount(raw) {
  const cleaned = String(raw ?? '').replace(/[₹,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0;
}

export default function BankReconciliationTab({
  tenantId,
  canWrite,
  bankAccounts = [],
  bankStatements = [],
  payments = [],
  onRefresh,
  notify,
}) {
  const [selectedBankId, setSelectedBankId] = useState(bankAccounts[0]?.id || '');
  const [showAddBank, setShowAddBank] = useState(false);
  const [bankForm, setBankForm] = useState({
    account_name: '',
    bank_name: '',
    account_number_masked: '',
    ifsc_code: '',
    upi_id: '',
    opening_balance: '0',
  });
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [matchingLineId, setMatchingLineId] = useState(null);
  const [selectedPaymentId, setSelectedPaymentId] = useState('');

  const activeBankId = selectedBankId || bankAccounts[0]?.id || '';

  const filteredLines = useMemo(() => {
    return bankStatements.filter((line) => {
      if (activeBankId && line.bank_account_id !== activeBankId) return false;
      if (statusFilter !== 'ALL' && line.reconcile_status !== statusFilter) return false;
      return true;
    });
  }, [bankStatements, activeBankId, statusFilter]);

  const counts = useMemo(() => {
    const forBank = activeBankId ? bankStatements.filter((l) => l.bank_account_id === activeBankId) : bankStatements;
    return {
      total: forBank.length,
      matched: forBank.filter((l) => l.reconcile_status === 'MATCHED').length,
      unmatched: forBank.filter((l) => l.reconcile_status === 'UNMATCHED').length,
      excluded: forBank.filter((l) => l.reconcile_status === 'EXCLUDED').length,
    };
  }, [bankStatements, activeBankId]);

  const handleCreateBank = async (e) => {
    e.preventDefault();
    setSaving(true);
    const res = await saveBankAccount({ ...bankForm, is_default: bankAccounts.length === 0 }, { requestedTenantId: tenantId });
    setSaving(false);
    if (!res.success) return notify(res.error, 'error');
    notify('Bank account saved successfully!', 'success');
    setShowAddBank(false);
    setBankForm({ account_name: '', bank_name: '', account_number_masked: '', ifsc_code: '', upi_id: '', opening_balance: '0' });
    setSelectedBankId(res.data.id);
    onRefresh();
  };

  const handleCsvUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!activeBankId) {
      notify('Pehle ek Bank Account add & select karein.', 'error');
      e.target.value = '';
      return;
    }

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        const parsed = [];
        for (const row of results.data || []) {
          const keys = Object.keys(row);
          const pick = (patterns) => {
            const k = keys.find((key) => patterns.some((p) => key.toLowerCase().includes(p)));
            return k ? row[k] : '';
          };
          const txn_date = parseStatementDate(pick(['date', 'txn', 'value']));
          const description = String(pick(['desc', 'narration', 'particular', 'remark', 'detail']) || 'Bank Entry').trim();
          const reference_no = String(pick(['ref', 'utr', 'chq', 'cheque', 'id']) || '').trim();
          const debit = parseAmount(pick(['debit', 'withdrawal', 'dr']));
          const credit = parseAmount(pick(['credit', 'deposit', 'cr']));
          const running_balance = parseAmount(pick(['balance', 'closing']));
          if (txn_date && ((debit > 0 && credit === 0) || (credit > 0 && debit === 0))) {
            parsed.push({ txn_date, description, reference_no, debit, credit, running_balance });
          }
        }

        if (parsed.length === 0) {
          notify('CSV mein valid Date + Debit/Credit columns nahi mile. Columns: Date, Description, Reference, Debit, Credit.', 'error');
          return;
        }
        setSaving(true);
        const res = await importBankStatementLines({ bankAccountId: activeBankId, rows: parsed }, { requestedTenantId: tenantId });
        setSaving(false);
        if (!res.success) return notify(res.error, 'error');
        notify(`${res.imported} bank statement rows import ho gayi!`, 'success');
        onRefresh();
      },
      error: () => notify('CSV file read nahi ho payi.', 'error'),
    });
    e.target.value = '';
  };

  const handleMatchAction = async (lineId, status, paymentId = null) => {
    setSaving(true);
    const res = await reconcileBankStatementLine(
      { lineId, status, matchedPaymentId: paymentId },
      { requestedTenantId: tenantId }
    );
    setSaving(false);
    if (!res.success) return notify(res.error, 'error');
    setMatchingLineId(null);
    setSelectedPaymentId('');
    notify(`Entry marked ${status}.`, 'success');
    onRefresh();
  };

  const paymentById = useMemo(() => Object.fromEntries(payments.map((p) => [p.id, p])), [payments]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Top Bank Account Selector & Actions */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <Landmark size={18} color="#1d4ed8" />
          <select
            value={activeBankId}
            onChange={(e) => setSelectedBankId(e.target.value)}
            style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13, minWidth: 230 }}
          >
            {bankAccounts.length === 0 && <option value="">No Bank Account Added Yet</option>}
            {bankAccounts.map((b) => (
              <option key={b.id} value={b.id}>
                {b.account_name} — {b.bank_name} {b.account_number_masked ? `(${b.account_number_masked})` : ''}
              </option>
            ))}
          </select>

          {canWrite && (
            <button
              type="button"
              onClick={() => setShowAddBank((v) => !v)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 12px', borderRadius: 8, border: '1px solid #1d4ed8', background: '#eff6ff', color: '#1d4ed8', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}
            >
              <Plus size={15} /> Add Bank Account
            </button>
          )}
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {canWrite && (
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, background: '#0f766e', color: '#fff', fontWeight: 600, fontSize: 13, cursor: 'pointer' }}>
              <Upload size={15} /> Upload Bank Statement (CSV)
              <input type="file" accept=".csv,text/csv" onChange={handleCsvUpload} style={{ display: 'none' }} />
            </label>
          )}
          <button
            type="button"
            onClick={onRefresh}
            style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
            title="Refresh"
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* Add Bank Account Form */}
      {showAddBank && (
        <form onSubmit={handleCreateBank} style={{ background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 12, padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <input required placeholder="Account Nickname (e.g. HDFC Current)" value={bankForm.account_name} onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value })} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
          <input required placeholder="Bank Name (e.g. HDFC Bank)" value={bankForm.bank_name} onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
          <input placeholder="Account No (Last 4 / Masked)" value={bankForm.account_number_masked} onChange={(e) => setBankForm({ ...bankForm, account_number_masked: e.target.value })} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
          <input placeholder="IFSC Code" value={bankForm.ifsc_code} onChange={(e) => setBankForm({ ...bankForm, ifsc_code: e.target.value.toUpperCase() })} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
          <input placeholder="UPI ID (Optional)" value={bankForm.upi_id} onChange={(e) => setBankForm({ ...bankForm, upi_id: e.target.value })} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
          <input type="number" step="0.01" placeholder="Opening Balance (₹)" value={bankForm.opening_balance} onChange={(e) => setBankForm({ ...bankForm, opening_balance: e.target.value })} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button disabled={saving} type="submit" style={{ padding: '8px 14px', borderRadius: 8, border: 'none', background: '#1d4ed8', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Save Bank</button>
            <button type="button" onClick={() => setShowAddBank(false)} style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}>Cancel</button>
          </div>
        </form>
      )}

      {/* Status Filter Pills */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
        {[
          { id: 'ALL', label: `All Entries (${counts.total})` },
          { id: 'UNMATCHED', label: `Unmatched (${counts.unmatched})` },
          { id: 'MATCHED', label: `Matched (${counts.matched})` },
          { id: 'EXCLUDED', label: `Excluded (${counts.excluded})` },
        ].map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setStatusFilter(pill.id)}
            style={{
              padding: '6px 12px',
              borderRadius: 999,
              border: '1px solid #cbd5e1',
              background: statusFilter === pill.id ? '#0f172a' : '#fff',
              color: statusFilter === pill.id ? '#fff' : '#334155',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {pill.label}
          </button>
        ))}
        <span style={{ fontSize: 12, color: '#64748b', marginLeft: 'auto' }}>
          Tip: CSV columns supported: <code>Date, Description, Reference, Debit, Credit, Balance</code>
        </span>
      </div>

      {/* Statement Table */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
              <th style={{ padding: '10px 12px' }}>Date</th>
              <th style={{ padding: '10px 12px' }}>Bank Narration / Description</th>
              <th style={{ padding: '10px 12px' }}>Ref / UTR</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>Debit (Out)</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>Credit (In)</th>
              <th style={{ padding: '10px 12px' }}>Status & Matched Payment</th>
              {canWrite && <th style={{ padding: '10px 12px' }}>Action</th>}
            </tr>
          </thead>
          <tbody>
            {filteredLines.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ padding: 28, textAlign: 'center', color: '#64748b' }}>
                  Koi bank statement entry nahi mili. Upar se apna Bank Account add karein aur Bank Statement CSV upload karein.
                </td>
              </tr>
            ) : (
              filteredLines.map((line) => {
                const matchedPay = line.matched_payment_id ? paymentById[line.matched_payment_id] : null;
                const targetAmt = Number(line.credit || line.debit || 0);
                const suggestedPayments = payments.filter((p) => {
                  if (p.status === 'REVERSED') return false;
                  const dirOk = line.credit > 0 ? (p.direction === 'RECEIPT' || p.direction === 'REFUND_IN') : (p.direction === 'PAYMENT' || p.direction === 'REFUND_OUT');
                  return dirOk && Math.abs(Number(p.amount) - targetAmt) < 1;
                });

                return (
                  <tr key={line.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '10px 12px', whiteSpace: 'nowrap' }}>{formatISTDate(line.txn_date)}</td>
                    <td style={{ padding: '10px 12px', maxWidth: 280 }}>{line.description}</td>
                    <td style={{ padding: '10px 12px', fontFamily: 'monospace', fontSize: 12 }}>{line.reference_no || '—'}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', color: '#dc2626', fontWeight: line.debit > 0 ? 700 : 400 }}>
                      {line.debit > 0 ? formatINR(line.debit) : '—'}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', color: '#16a34a', fontWeight: line.credit > 0 ? 700 : 400 }}>
                      {line.credit > 0 ? formatINR(line.credit) : '—'}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: 999,
                          fontSize: 11,
                          fontWeight: 700,
                          background: line.reconcile_status === 'MATCHED' ? '#dcfce7' : line.reconcile_status === 'EXCLUDED' ? '#f1f5f9' : '#fef3c7',
                          color: line.reconcile_status === 'MATCHED' ? '#166534' : line.reconcile_status === 'EXCLUDED' ? '#475569' : '#92400e',
                        }}
                      >
                        {line.reconcile_status}
                      </span>
                      {matchedPay && (
                        <div style={{ fontSize: 11, color: '#0f766e', marginTop: 2 }}>
                          Linked: {matchedPay.payment_number} ({formatINR(matchedPay.amount)})
                        </div>
                      )}
                    </td>
                    {canWrite && (
                      <td style={{ padding: '10px 12px' }}>
                        {matchingLineId === line.id ? (
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                            <select
                              value={selectedPaymentId}
                              onChange={(e) => setSelectedPaymentId(e.target.value)}
                              style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12, maxWidth: 200 }}
                            >
                              <option value="">Match without payment link</option>
                              {(suggestedPayments.length > 0 ? suggestedPayments : payments.filter((p) => p.status !== 'REVERSED')).map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.payment_number} • {formatINR(p.amount)} • {p.reference_utr || p.payment_mode}
                                </option>
                              ))}
                            </select>
                            <button
                              disabled={saving}
                              type="button"
                              onClick={() => handleMatchAction(line.id, 'MATCHED', selectedPaymentId || null)}
                              style={{ padding: '4px 8px', borderRadius: 6, border: 'none', background: '#16a34a', color: '#fff', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                            >
                              Confirm
                            </button>
                            <button type="button" onClick={() => setMatchingLineId(null)} style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', fontSize: 11, cursor: 'pointer' }}>
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {line.reconcile_status !== 'MATCHED' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMatchingLineId(line.id);
                                  setSelectedPaymentId(suggestedPayments[0]?.id || '');
                                }}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 6, border: '1px solid #16a34a', background: '#f0fdf4', color: '#15803d', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
                              >
                                <Link2 size={12} /> Match {suggestedPayments.length > 0 ? `(${suggestedPayments.length} match)` : ''}
                              </button>
                            )}
                            {line.reconcile_status !== 'EXCLUDED' && (
                              <button
                                type="button"
                                onClick={() => handleMatchAction(line.id, 'EXCLUDED', null)}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', color: '#475569', fontSize: 11, cursor: 'pointer' }}
                              >
                                <XCircle size={12} /> Exclude
                              </button>
                            )}
                            {line.reconcile_status !== 'UNMATCHED' && (
                              <button
                                type="button"
                                onClick={() => handleMatchAction(line.id, 'UNMATCHED', null)}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px', borderRadius: 6, border: '1px solid #f59e0b', background: '#fffbeb', color: '#b45309', fontSize: 11, cursor: 'pointer' }}
                              >
                                <CheckCircle2 size={12} /> Reset
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
