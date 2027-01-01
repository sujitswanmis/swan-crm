'use client';

import React, { useState, useMemo } from 'react';
import Papa from 'papaparse';
import MobileTableView from '@/components/common/MobileTableView';
import { Landmark, Upload, CheckCircle2, XCircle, Plus, RefreshCw, Link2 } from 'lucide-react';
import { formatINR, formatISTDate } from '@/lib/financeGst';
import styles from './FinanceGst.module.css';
import { FinanceCardList } from './FinanceMobileCard';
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
    <div className="flex flex-col gap-4">
      {/* Top Bank Account Selector & Actions */}
      <div className="crm-saas-card p-3 md:p-3.5 flex flex-wrap gap-3 items-center justify-between">
        <div className="flex flex-wrap gap-2.5 items-center w-full md:w-auto min-w-0">
          <Landmark size={18} className="text-accent shrink-0" />
          <select
            value={activeBankId}
            onChange={(e) => setSelectedBankId(e.target.value)}
            className="crm-saas-input border border-solid border-line-strong px-3 py-2 text-[13px] w-full sm:w-auto min-w-0 sm:min-w-[230px] text-ink bg-surface"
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
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-solid border-accent/35 bg-accent/10 hover:bg-accent/15 text-accent font-semibold text-[13px] cursor-pointer transition-colors"
            >
              <Plus size={15} /> Add Bank Account
            </button>
          )}
        </div>

        <div className="flex gap-2 items-center flex-wrap w-full sm:w-auto">
          {canWrite && (
            <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border-0 bg-teal-600 hover:bg-teal-700 text-white font-semibold text-[13px] cursor-pointer shadow-xs transition-colors">
              <Upload size={15} /> Upload Bank Statement (CSV)
              <input type="file" accept=".csv,text/csv" onChange={handleCsvUpload} className="hidden" />
            </label>
          )}
          <button
            type="button"
            onClick={onRefresh}
            className="crm-saas-btn-secondary inline-flex items-center justify-center p-2 border border-solid border-line-strong text-ink cursor-pointer"
            title="Refresh"
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* Add Bank Account Form */}
      {showAddBank && (
        <form
          onSubmit={handleCreateBank}
          className="crm-saas-card bg-raised p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2.5"
        >
          <input
            required
            placeholder="Account Nickname (e.g. HDFC Current)"
            value={bankForm.account_name}
            onChange={(e) => setBankForm({ ...bankForm, account_name: e.target.value })}
            className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px]"
          />
          <input
            required
            placeholder="Bank Name (e.g. HDFC Bank)"
            value={bankForm.bank_name}
            onChange={(e) => setBankForm({ ...bankForm, bank_name: e.target.value })}
            className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px]"
          />
          <input
            placeholder="Account No (Last 4 / Masked)"
            value={bankForm.account_number_masked}
            onChange={(e) => setBankForm({ ...bankForm, account_number_masked: e.target.value })}
            className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px] tabular-nums"
          />
          <input
            placeholder="IFSC Code"
            value={bankForm.ifsc_code}
            onChange={(e) => setBankForm({ ...bankForm, ifsc_code: e.target.value.toUpperCase() })}
            className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px] font-mono"
          />
          <input
            placeholder="UPI ID (Optional)"
            value={bankForm.upi_id}
            onChange={(e) => setBankForm({ ...bankForm, upi_id: e.target.value })}
            className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px]"
          />
          <input
            type="number"
            step="0.01"
            placeholder="Opening Balance (₹)"
            value={bankForm.opening_balance}
            onChange={(e) => setBankForm({ ...bankForm, opening_balance: e.target.value })}
            className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px] tabular-nums"
          />
          <div className="flex gap-2">
            <button
              disabled={saving}
              type="submit"
              className="crm-saas-btn-primary border-0 px-3.5 py-2 text-[13px] cursor-pointer disabled:opacity-60"
            >
              Save Bank
            </button>
            <button
              type="button"
              onClick={() => setShowAddBank(false)}
              className="crm-saas-btn-secondary border border-solid border-line-strong px-3 py-2 text-[13px] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Status Filter Pills */}
      <div className="flex flex-wrap gap-2.5 items-center">
        <div className="crm-saas-pill-track flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar max-w-full md:flex-wrap">
          {[
            { id: 'ALL', label: `All Entries (${counts.total})` },
            { id: 'UNMATCHED', label: `Unmatched (${counts.unmatched})` },
            { id: 'MATCHED', label: `Matched (${counts.matched})` },
            { id: 'EXCLUDED', label: `Excluded (${counts.excluded})` },
          ].map((pill) => {
            const active = statusFilter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setStatusFilter(pill.id)}
                className={`shrink-0 px-3 py-1.5 rounded-lg border-0 text-xs cursor-pointer tabular-nums transition-all ${
                  active
                    ? 'bg-surface text-ink font-semibold shadow-xs'
                    : 'bg-transparent text-muted hover:text-ink font-medium'
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
        <span className="hidden md:block text-xs text-muted ml-auto">
          Tip: CSV columns supported:{' '}
          <code className="px-1.5 py-0.5 rounded bg-raised border border-solid border-line text-ink font-mono text-[11px]">
            Date, Description, Reference, Debit, Credit, Balance
          </code>
        </span>
      </div>

      {/* Mobile Expandable Card List */}
      <div className={styles.mobileOnly}>
        <FinanceCardList
          emptyText="Koi bank statement entry nahi mili. Upar se apna Bank Account add karein aur Bank Statement CSV upload karein."
          items={filteredLines.map((line) => {
            const matchedPay = line.matched_payment_id ? paymentById[line.matched_payment_id] : null;
            const targetAmt = Number(line.credit || line.debit || 0);
            const suggestedPayments = payments.filter((p) => {
              if (p.status === 'REVERSED') return false;
              const dirOk = line.credit > 0 ? (p.direction === 'RECEIPT' || p.direction === 'REFUND_IN') : (p.direction === 'PAYMENT' || p.direction === 'REFUND_OUT');
              return dirOk && Math.abs(Number(p.amount) - targetAmt) < 1;
            });
            const statusCls =
              line.reconcile_status === 'MATCHED'
                ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/25'
                : line.reconcile_status === 'EXCLUDED'
                  ? 'bg-raised text-muted border border-solid border-line'
                  : 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/25';
            const isCredit = line.credit > 0;
            const primaryActions = [];
            if (canWrite && line.reconcile_status !== 'MATCHED') {
              primaryActions.push({
                key: 'match',
                label: suggestedPayments.length > 0 ? `Match (${suggestedPayments.length})` : 'Match Entry',
                icon: Link2,
                tone: 'success',
                disabled: saving,
                onClick: () => handleMatchAction(line.id, 'MATCHED', suggestedPayments[0]?.id || null),
              });
            }
            const moreActions = [];
            if (canWrite && line.reconcile_status !== 'EXCLUDED') {
              moreActions.push({
                key: 'exclude',
                label: 'Exclude Entry',
                icon: XCircle,
                onClick: () => handleMatchAction(line.id, 'EXCLUDED', null),
              });
            }
            if (canWrite && line.reconcile_status !== 'UNMATCHED') {
              moreActions.push({
                key: 'reset',
                label: 'Reset to Unmatched',
                icon: CheckCircle2,
                onClick: () => handleMatchAction(line.id, 'UNMATCHED', null),
              });
            }
            return {
              key: line.id,
              title: line.description || 'Bank Entry',
              badges: line.reference_no ? (
                <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-raised text-muted border border-solid border-line">
                  {line.reference_no}
                </span>
              ) : null,
              statusBadge: (
                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold whitespace-nowrap ${statusCls}`}>
                  {line.reconcile_status}
                </span>
              ),
              subtitle: matchedPay ? `Linked: ${matchedPay.payment_number} (${formatINR(matchedPay.amount)})` : (isCredit ? 'Credit (Money In)' : 'Debit (Money Out)'),
              metaLeft: formatISTDate(line.txn_date),
              metaRight: (
                <span className={isCredit ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                  {isCredit ? `+${formatINR(line.credit)}` : `-${formatINR(line.debit)}`}
                </span>
              ),
              details: [
                { label: 'Date', value: formatISTDate(line.txn_date) },
                { label: 'Ref / UTR', value: line.reference_no || '—' },
                { label: 'Debit (Out)', value: line.debit > 0 ? formatINR(line.debit) : '—' },
                { label: 'Credit (In)', value: line.credit > 0 ? formatINR(line.credit) : '—' },
                { label: 'Description', value: line.description, wide: true },
                ...(matchedPay ? [{ label: 'Linked Payment', value: `${matchedPay.payment_number} (${formatINR(matchedPay.amount)})`, wide: true }] : []),
              ],
              primaryActions,
              moreActions,
            };
          })}
        />
      </div>

      {/* Statement Table (Desktop) */}
      <div className={`crm-saas-card overflow-x-auto ${styles.desktopOnly}`}>
        <MobileTableView id="FinanceGst/BankRecon-1" hideToggle={false}>
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="bg-raised border-b border-solid border-line text-left">
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Date</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Bank Narration / Description</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Ref / UTR</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted text-right">Debit (Out)</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted text-right">Credit (In)</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Status &amp; Matched Payment</th>
              {canWrite && <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Action</th>}
            </tr>
          </thead>
          <tbody>
            {filteredLines.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-7 text-center text-muted">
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

                const statusCls =
                  line.reconcile_status === 'MATCHED'
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 border border-solid border-emerald-500/25'
                    : line.reconcile_status === 'EXCLUDED'
                      ? 'bg-raised text-muted border border-solid border-line'
                      : 'bg-amber-500/12 text-amber-700 dark:text-amber-400 border border-solid border-amber-500/25';

                return (
                  <tr key={line.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-3 py-2.5 whitespace-nowrap text-ink tabular-nums">{formatISTDate(line.txn_date)}</td>
                    <td className="px-3 py-2.5 max-w-[280px] text-ink">{line.description}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-muted tabular-nums">{line.reference_no || '—'}</td>
                    <td
                      className={`px-3 py-2.5 text-right tabular-nums text-rose-600 dark:text-rose-400 ${
                        line.debit > 0 ? 'font-bold' : 'font-normal opacity-60'
                      }`}
                    >
                      {line.debit > 0 ? formatINR(line.debit) : '—'}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right tabular-nums text-emerald-600 dark:text-emerald-400 ${
                        line.credit > 0 ? 'font-bold' : 'font-normal opacity-60'
                      }`}
                    >
                      {line.credit > 0 ? formatINR(line.credit) : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusCls}`}>
                        {line.reconcile_status}
                      </span>
                      {matchedPay && (
                        <div className="text-[11px] text-teal-700 dark:text-teal-400 mt-1 tabular-nums">
                          Linked: {matchedPay.payment_number} ({formatINR(matchedPay.amount)})
                        </div>
                      )}
                    </td>
                    {canWrite && (
                      <td className="px-3 py-2.5">
                        {matchingLineId === line.id ? (
                          <div className="flex gap-1.5 items-center flex-wrap">
                            <select
                              value={selectedPaymentId}
                              onChange={(e) => setSelectedPaymentId(e.target.value)}
                              className="crm-saas-input border border-solid border-line-strong px-2 py-1 text-xs w-full sm:w-auto sm:max-w-[200px] rounded-lg"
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
                              className="px-2.5 py-1 rounded-lg border-0 bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60 transition-colors"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setMatchingLineId(null)}
                              className="crm-saas-btn-secondary border border-solid border-line-strong px-2.5 py-1 rounded-lg text-[11px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <div className="flex gap-1.5 flex-wrap">
                            {line.reconcile_status !== 'MATCHED' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMatchingLineId(line.id);
                                  setSelectedPaymentId(suggestedPayments[0]?.id || '');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-emerald-500/35 bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] font-semibold cursor-pointer transition-colors"
                              >
                                <Link2 size={12} /> Match {suggestedPayments.length > 0 ? `(${suggestedPayments.length} match)` : ''}
                              </button>
                            )}
                            {line.reconcile_status !== 'EXCLUDED' && (
                              <button
                                type="button"
                                onClick={() => handleMatchAction(line.id, 'EXCLUDED', null)}
                                className="crm-saas-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-line-strong text-muted hover:text-ink text-[11px] cursor-pointer"
                              >
                                <XCircle size={12} /> Exclude
                              </button>
                            )}
                            {line.reconcile_status !== 'UNMATCHED' && (
                              <button
                                type="button"
                                onClick={() => handleMatchAction(line.id, 'UNMATCHED', null)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-amber-500/35 bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 text-[11px] font-semibold cursor-pointer transition-colors"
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
        </MobileTableView>
      </div>
    </div>
  );
}
