'use client';

import React, { useState } from 'react';
import { ScanLine, X, AlertTriangle } from 'lucide-react';
import { scanVendorInvoiceAction } from '@/app/actions/vendorPhase234';
import styles from '../VendorManagement.module.css';

export default function InvoiceOcrModal({ purchaseOrders = [], tenantId, onApply, onClose, notify }) {
  const [poId, setPoId] = useState('');
  const [rawText, setRawText] = useState('');
  const [fileInfo, setFileInfo] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState(null);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 6 * 1024 * 1024) return notify('Max file size is 6 MB.', 'error');
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      setFileInfo({ name: file.name, mimeType: file.type || 'application/pdf', base64Data });
    };
    reader.readAsDataURL(file);
  };

  const handleScan = async () => {
    setScanning(true);
    const res = await scanVendorInvoiceAction({
      base64Data: fileInfo?.base64Data || '',
      mimeType: fileInfo?.mimeType || '',
      rawText,
      poId,
    }, tenantId);
    setScanning(false);
    if (!res?.success) return notify(res?.error || 'Scan failed', 'error');
    setResult(res);
  };

  return (
    <div className={styles.modalBackdrop} onClick={onClose}>
      <div className={styles.modalCard} style={{ width: 'min(620px, 96vw)' }} onClick={(e) => e.stopPropagation()}>
        <div className={styles.modalHeader}>
          <h3 className={styles.panelTitle}><ScanLine size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} /> AI Invoice Scanner (OCR + Fraud Guard)</h3>
          <button type="button" className={styles.btn} onClick={onClose}><X size={14} /></button>
        </div>
        <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className={styles.field}>
            <label className={styles.fieldLabel}>Link PO for Anomaly & GSTIN Check (optional)</label>
            <select className={styles.select} value={poId} onChange={(e) => setPoId(e.target.value)}>
              <option value="">-- Optional PO --</option>
              {purchaseOrders.map((p) => <option key={p.id} value={p.id}>{p.po_number}</option>)}
            </select>
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel}>Upload Invoice PDF / Image (Gemini Vision if configured, PDF text parser fallback)</label>
            <input className={styles.input} type="file" accept=".pdf,image/png,image/jpeg,image/webp" onChange={handleFile} />
            {fileInfo && <div style={{ fontSize: 11.5, color: '#15803d' }}>Selected: {fileInfo.name}</div>}
          </div>
          <div className={styles.field}>
            <label className={styles.fieldLabel}>OR Paste Invoice Text Directly</label>
            <textarea className={styles.textarea} style={{ minHeight: 85 }} placeholder="Paste GST invoice text here..." value={rawText} onChange={(e) => setRawText(e.target.value)} />
          </div>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={scanning} onClick={handleScan}>
            <ScanLine size={14} /> {scanning ? 'Scanning...' : 'Scan & Check Anomalies'}
          </button>

          {result?.data && (
            <div className={styles.panel} style={{ padding: 12, fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div><strong>Engine:</strong> {result.data.engine} · Confidence: {result.data.confidence}</div>
              <div><strong>Invoice #:</strong> {result.data.invoice_number || '-'} | <strong>Date:</strong> {result.data.invoice_date || '-'}</div>
              <div><strong>GSTIN:</strong> {result.data.vendor_gstin || '-'} | <strong>Taxable:</strong> ₹{result.data.taxable_amount} | <strong>GST:</strong> ₹{result.data.tax_amount} | <strong>Total:</strong> ₹{result.data.total_amount}</div>
              {(result.anomalies || []).map((a, idx) => (
                <div key={idx} className={`${styles.banner} ${a.severity === 'CRITICAL' ? styles.bannerError : styles.bannerWarn}`} style={{ padding: '6px 10px', fontSize: 11.5 }}>
                  <span><AlertTriangle size={13} style={{ verticalAlign: 'middle', marginRight: 4 }} /> {a.message}</span>
                </div>
              ))}
              <button type="button" className={`${styles.btn} ${styles.btnSuccess}`} onClick={() => onApply({ ...result.data, po_id: poId })}>
                Apply to Invoice Form
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
