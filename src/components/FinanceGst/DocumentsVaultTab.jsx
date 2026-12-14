'use client';

import React, { useState, useMemo } from 'react';
import { FolderOpen, Upload, ExternalLink, FileText, Search } from 'lucide-react';
import { formatISTDate } from '@/lib/financeGst';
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Upload Card */}
      {canWrite && (
        <form
          onSubmit={handleUpload}
          style={{
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 12,
            padding: 16,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: 10,
            alignItems: 'end',
          }}
        >
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Document Title</label>
            <input
              required
              placeholder="e.g. April Vercel Bill / Vendor GST Bill"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Category</label>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            >
              {CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Link to Invoice / Bill (Optional)</label>
            <select
              value={form.entity_id}
              onChange={(e) => setForm({ ...form, entity_id: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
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
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Select File (PDF / Image / Excel, max 10MB)</label>
            <input
              required
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.xls"
              onChange={(e) => setForm({ ...form, file: e.target.files?.[0] || null })}
              style={{ width: '100%', padding: '6px 8px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 12 }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>Notes</label>
            <input
              placeholder="Optional note"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>
          <div>
            <button
              disabled={uploading}
              type="submit"
              style={{
                width: '100%',
                display: 'inline-flex',
                justifyContent: 'center',
                alignItems: 'center',
                gap: 6,
                padding: '9px 14px',
                borderRadius: 8,
                border: 'none',
                background: '#1d4ed8',
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Upload size={15} /> {uploading ? 'Uploading...' : 'Upload to Vault'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px', maxWidth: 360 }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: '#64748b' }} />
          <input
            placeholder="Search bill, receipt, filename..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: '100%', padding: '8px 10px 8px 32px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          style={{ padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
        >
          <option value="ALL">All Categories ({attachments.length})</option>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      </div>

      {/* Vault List */}
      <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead>
            <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
              <th style={{ padding: '10px 12px' }}>Document</th>
              <th style={{ padding: '10px 12px' }}>Category</th>
              <th style={{ padding: '10px 12px' }}>Linked Bill</th>
              <th style={{ padding: '10px 12px' }}>Uploaded By</th>
              <th style={{ padding: '10px 12px' }}>Date</th>
              <th style={{ padding: '10px 12px' }}>Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ padding: 28, textAlign: 'center', color: '#64748b' }}>
                  <FolderOpen size={24} style={{ display: 'block', margin: '0 auto 6px', opacity: 0.5 }} />
                  Abhi koi finance document upload nahi hua hai. Apne Purchase Bills, Receipts ya E-Way Bills yahan safely store karein.
                </td>
              </tr>
            ) : (
              filtered.map((att) => {
                const linked = att.entity_id ? docMap[att.entity_id] : null;
                return (
                  <tr key={att.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '10px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <FileText size={16} color="#1d4ed8" />
                        <div>
                          <div style={{ fontWeight: 600 }}>{att.title}</div>
                          <div style={{ fontSize: 11, color: '#64748b' }}>
                            {att.file_name} • {Math.max(1, Math.round((att.file_size_bytes || 0) / 1024))} KB
                          </div>
                        </div>
                      </div>
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 999, background: '#eff6ff', color: '#1d4ed8', fontWeight: 600 }}>
                        {att.category.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 12 }}>
                      {linked ? `${linked.doc_number} (${linked.counterparty_name_snapshot || ''})` : '—'}
                    </td>
                    <td style={{ padding: '10px 12px', fontSize: 12 }}>{att.uploaded_by_name || '—'}</td>
                    <td style={{ padding: '10px 12px', fontSize: 12, whiteSpace: 'nowrap' }}>{formatISTDate(att.created_at)}</td>
                    <td style={{ padding: '10px 12px' }}>
                      <button
                        type="button"
                        onClick={() => handleOpen(att.id)}
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 6, border: '1px solid #1d4ed8', background: '#fff', color: '#1d4ed8', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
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
      </div>
    </div>
  );
}
