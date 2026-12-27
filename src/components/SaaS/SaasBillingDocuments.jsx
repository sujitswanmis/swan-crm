'use client';

import React, { useEffect, useState } from 'react';
import { listBillingDocuments } from '@/app/actions/saasInvoices';
import s from './TenantSubscriptionCenter.module.css';

const fmt = paise => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: Number(paise || 0) % 100 === 0 ? 0 : 2,
}).format(Number(paise || 0) / 100);

export default function SaasBillingDocuments({ tenantId }) {
  const [docs, setDocs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    listBillingDocuments(tenantId)
      .then(res => {
        if (!active) return;
        if (!res?.success) {
          setError(res?.error || 'Could not load documents.');
          return;
        }
        setPending(Boolean(res.migrationPending));
        setDocs(res.documents || []);
      })
      .catch(() => active && setError('Unable to load billing documents.'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [tenantId]);

  if (loading) return <small>Loading GST billing documents…</small>;
  if (pending) return <small>M3 immutable GST documents will appear after migration 83 is applied.</small>;
  if (error) return <p role="alert">{error}</p>;
  if (!docs.length) return <small>No M3 quotations, proformas or tax invoices issued yet.</small>;

  return (
    <section className={s.stack} aria-label="Immutable billing documents">
      <h3>GST Billing Documents (FY-Numbered &amp; Immutable)</h3>
      {docs.map(doc => (
        <article key={doc.id} className={s.card}>
          <div className={s.line}>
            <b>{doc.doc_number} · {doc.doc_type.replace(/_/g, ' ')}</b>
            <span>{doc.status} · {fmt(doc.total_paise)}</span>
          </div>
          <small>
            FY {doc.fy_code} · {doc.buyer_type} · {doc.gst_mode}
            {doc.payment_reference ? ` · Ref: ${doc.payment_reference}` : ''}
          </small>
          <div className={s.row}>
            <a href={`/api/saas/invoices/${doc.id}/pdf`} target="_blank" rel="noopener noreferrer">
              Download PDF
            </a>
            <a href={`/api/saas/invoices/${doc.id}/pdf?view=print`} target="_blank" rel="noopener noreferrer">Print view</a>
          </div>
        </article>
      ))}
    </section>
  );
}
