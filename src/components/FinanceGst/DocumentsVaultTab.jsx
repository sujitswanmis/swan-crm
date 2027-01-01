'use client';

import React, { useState, useMemo } from 'react';
import MobileTableView from '@/components/common/MobileTableView';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import { FolderOpen, Upload, ExternalLink, FileText, Search } from 'lucide-react';
import { formatISTDate } from '@/lib/financeGst';
import styles from './FinanceGst.module.css';
import { FinanceCardList } from './FinanceMobileCard';
import { uploadFinanceAttachment, getFinanceAttachmentSignedUrl } from '@/app/actions/financeGst';

const CATEGORIES = [
  { id: 'PURCHASE_BILL', label: 'Purchase Bill (Vendor Invoice)' },
  { id: 'EXPENSE_RECEIPT', label: 'Expense Receipt / Bill' },
  { id: 'SALES_INVOICE', label: 'Sales Invoice Copy' },
  { id: 'CREDIT_DEBIT_NOTE', label: 'Credit / Debit Note' },
  { id: 'EWAY_BILL', label: 'E-Way Bill' },
  { id: 'PAYMENT_PROOF', label: 'Payment / UTR Screenshot' },
  { id: 'BANK_STATEMENT', label: 'Bank Statement' },
  { id: 'GST_RETURN', label: 'GST Return (GSTR-1 / 3B)' },
  { id: 'GST_CHALLAN', label: 'GST Payment Challan' },
  { id: 'OTHER', label: 'Other Finance Document' },
];

export default function DocumentsVaultTab({
  tenantId,
  canWrite,
  attachments = [],
  documents = [],
  onRefresh,
  notify,
}) {
  const [uploading, setUploading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({
    title: '',
    category: 'PURCHASE_BILL',
    entity_id: '',
    notes: '',
    file: null,
  });

  const docMap = useMemo(() => Object.fromEntries(documents.map((d) => [d.id, d])), [documents]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return attachments.filter((a) => {
      if (categoryFilter !== 'ALL' && a.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        String(a.title || '').toLowerCase().includes(q) ||
        String(a.file_name || '').toLowerCase().includes(q) ||
        String(a.notes || '').toLowerCase().includes(q)
      );
    });
  }, [attachments, categoryFilter, search]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!form.file) return notify('Please choose a PDF, photo, or Excel/CSV file.', 'error');
    setUploading(true);
    const fd = new FormData();
    if (tenantId) fd.append('requestedTenantId', tenantId);
    fd.append('file', form.file);
    fd.append('title', form.title || form.file.name);
    fd.append('category', form.category);
    fd.append('entity_type', form.entity_id ? 'DOCUMENT' : 'GENERAL');
    if (form.entity_id) fd.append('entity_id', form.entity_id);
    fd.append('notes', form.notes);

    const res = await uploadFinanceAttachment(fd);
    setUploading(false);
    if (!res.success) return notify(res.error, 'error');
    notify('Document securely uploaded to private Finance Vault!', 'success');
    setForm({ title: '', category: 'PURCHASE_BILL', entity_id: '', notes: '', file: null });
    onRefresh();
  };

  const handleOpen = async (attachmentId) => {
    const res = await getFinanceAttachmentSignedUrl({ attachmentId, requestedTenantId: tenantId });
    if (!res.success) return notify(res.error, 'error');
    window.open(res.url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Upload Card */}
      {canWrite && (
        <form
          onSubmit={handleUpload}
          className="crm-saas-card p-3 md:p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5 md:gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-semibold text-muted mb-1">Document Title</label>
            <input
              required
              placeholder="e.g. April Vercel Bill / Vendor GST Bill"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px]"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted mb-1">Category</label>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px]"
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted mb-1">Link to Invoice / Bill (Optional)</label>
            <select
              value={form.entity_id}
              onChange={(e) => setForm({ ...form, entity_id: e.target.value })}
              className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px]"
            >
              <option value="">General Vault Document</option>
              {documents.slice(0, 120).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.doc_number} — {d.counterparty_name_snapshot || d.expense_category || ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted mb-1">Select File (PDF / Image / Excel, max 10MB)</label>
            <input
              required
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.xls"
              onChange={(e) => setForm({ ...form, file: e.target.files?.[0] || null })}
              className="crm-saas-input w-full box-border border border-solid border-line-strong px-2 py-1.5 text-xs file:mr-2 file:py-0.5 file:px-2 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-accent/10 file:text-accent"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-muted mb-1">Notes</label>
            <input
              placeholder="Optional note"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="crm-saas-input w-full box-border border border-solid border-line-strong px-2.5 py-2 text-[13px]"
            />
          </div>
          <div>
            <button
              disabled={uploading}
              type="submit"
              className="crm-saas-btn-primary w-full inline-flex justify-center items-center gap-1.5 px-3.5 py-2 text-[13px] border-0 cursor-pointer disabled:opacity-60"
            >
              <Upload size={15} /> {uploading ? 'Uploading...' : 'Upload to Vault'}
            </button>
          </div>
        </form>
      )}

      {/* Global Universal Search & Filter Bar */}
      <UniversalFilterBar
        className="mb-0"
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search bill, receipt, filename..."
        searchAriaLabel="Search finance documents"
        filterSheetTitle="Document Category Filter"
        activeFilterCount={categoryFilter !== 'ALL' ? 1 : 0}
        onReset={() => { setSearch(''); setCategoryFilter('ALL'); }}
        filters={
          <select
            aria-label="Document category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className={UFB_SELECT_CLASS}
          >
            <option value="ALL">All Categories ({attachments.length})</option>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        }
      />

      {/* Mobile Expandable Vault List */}
      <div className={styles.mobileOnly}>
        <FinanceCardList
          emptyText="Abhi koi finance document upload nahi hua hai. Apne Purchase Bills, Receipts ya E-Way Bills yahan safely store karein."
          items={filtered.map((att) => {
            const linked = att.entity_id ? docMap[att.entity_id] : null;
            return {
              key: att.id,
              title: att.title || att.file_name,
              badges: (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-blue-500/12 text-blue-700 dark:text-blue-400 border border-solid border-blue-500/25">
                  {att.category.replace(/_/g, ' ')}
                </span>
              ),
              subtitle: `${att.file_name} • ${Math.max(1, Math.round((att.file_size_bytes || 0) / 1024))} KB`,
              metaLeft: formatISTDate(att.created_at),
              metaRight: att.uploaded_by_name || '—',
              details: [
                { label: 'Category', value: att.category.replace(/_/g, ' ') },
                { label: 'Uploaded By', value: att.uploaded_by_name || '—' },
                { label: 'Date', value: formatISTDate(att.created_at) },
                { label: 'Size', value: `${Math.max(1, Math.round((att.file_size_bytes || 0) / 1024))} KB` },
                { label: 'Linked Bill', value: linked ? `${linked.doc_number} (${linked.counterparty_name_snapshot || ''})` : '—', wide: true },
                ...(att.notes ? [{ label: 'Notes', value: att.notes, wide: true }] : []),
              ],
              primaryActions: [
                {
                  key: 'open',
                  label: 'View / Download',
                  icon: ExternalLink,
                  tone: 'primary',
                  onClick: () => handleOpen(att.id),
                },
              ],
            };
          })}
        />
      </div>

      {/* Vault List (Desktop) */}
      <div className={`crm-saas-card overflow-x-auto ${styles.desktopOnly}`}>
        <MobileTableView id="FinanceGst/DocumentsVault-1" hideToggle={false}>
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="bg-raised border-b border-solid border-line text-left">
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Document</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Category</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Linked Bill</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Uploaded By</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Date</th>
              <th className="px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wide text-muted">Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-7 text-center text-muted">
                  <FolderOpen size={24} className="block mx-auto mb-1.5 opacity-50" />
                  Abhi koi finance document upload nahi hua hai. Apne Purchase Bills, Receipts ya E-Way Bills yahan safely store karein.
                </td>
              </tr>
            ) : (
              filtered.map((att) => {
                const linked = att.entity_id ? docMap[att.entity_id] : null;
                return (
                  <tr key={att.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-2">
                        <FileText size={16} className="text-accent shrink-0" />
                        <div>
                          <div className="font-semibold text-ink">{att.title}</div>
                          <div className="text-[11px] text-muted tabular-nums">
                            {att.file_name} • {Math.max(1, Math.round((att.file_size_bytes || 0) / 1024))} KB
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-500/12 text-blue-700 dark:text-blue-400 border border-solid border-blue-500/25">
                        {att.category.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-xs text-ink tabular-nums">
                      {linked ? `${linked.doc_number} (${linked.counterparty_name_snapshot || ''})` : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-xs text-ink">{att.uploaded_by_name || '—'}</td>
                    <td className="px-3 py-2.5 text-xs text-muted whitespace-nowrap tabular-nums">{formatISTDate(att.created_at)}</td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() => handleOpen(att.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-solid border-accent/35 bg-accent/10 hover:bg-accent/15 text-accent text-xs font-semibold cursor-pointer transition-colors"
                      >
                        <ExternalLink size={13} /> View / Download
                      </button>
                    </td>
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
