'use client';

import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Check, Copy, ExternalLink, Printer, X } from 'lucide-react';
import styles from '../VisitorGatePass.module.css';
import {
  buildPassQrUrl,
  formatINR,
  formatISTDate,
  formatISTDateTime,
  getStatusMeta,
  maskPhone,
} from '@/lib/visitorGatePass';

export default function QrPassPrintModal({ kind = 'VISITOR', pass, settings = {}, onClose }) {
  const [copied, setCopied] = useState(false);
  if (!pass) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const qrUrl = pass.qr_token ? buildPassQrUrl(origin, pass.qr_token) : pass.pass_code;
  const meta = getStatusMeta(pass.status);
  const title =
    kind === 'VISITOR'
      ? 'VISITOR GATE PASS'
      : kind === 'EMPLOYEE'
        ? 'EMPLOYEE GATE PASS'
        : kind === 'RGP'
          ? 'RETURNABLE GATE PASS (RGP)'
          : 'NON-RETURNABLE GATE PASS (NRGP)';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(qrUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true">
      <div className={styles.modalPanel} style={{ maxWidth: 720 }}>
        <div className={`${styles.modalHeader} ${styles.noPrint}`}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>QR Pass &amp; Print — {pass.pass_code}</div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}>
            <X size={20} />
          </button>
        </div>

        <div className={styles.modalBody}>
          <div className={`${styles.printSheet} ${styles.printArea}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, borderBottom: '2px solid #0f172a', paddingBottom: 12 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#4f46e5', letterSpacing: '0.08em' }}>{pass.branch_name || 'Head Office'} · {pass.gate_name || 'Main Gate'}</div>
                <h2 style={{ margin: '2px 0 4px', fontSize: 20, fontWeight: 900, color: '#0f172a' }}>{title}</h2>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#334155' }}>{pass.pass_code}</div>
                <span style={{ display: 'inline-block', marginTop: 6, padding: '2px 8px', borderRadius: 999, background: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe', fontSize: 11, fontWeight: 800 }}>
                  {meta.label}
                </span>
              </div>
              <div style={{ textAlign: 'center', padding: 8, border: '1px solid #cbd5e1', borderRadius: 10 }}>
                <QRCodeSVG value={qrUrl} size={108} level="M" />
                <div style={{ fontSize: 9.5, color: '#475569', fontWeight: 700, marginTop: 4 }}>SCAN AT GATE</div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginTop: 14, fontSize: 12.5 }}>
              {kind === 'VISITOR' && (
                <>
                  <Field k="Visitor Name" v={pass.visitor_name} />
                  <Field k="Company" v={pass.company_name || '—'} />
                  <Field k="Type / Persons" v={`${pass.visitor_type} · ${pass.person_count || 1} person(s)`} />
                  <Field k="Host Employee" v={`${pass.host_name || '—'}${pass.host_department ? ` (${pass.host_department})` : ''}`} />
                  <Field k="Purpose" v={pass.purpose} />
                  <Field k="Contact / ID" v={`${maskPhone(pass.phone)} · ${pass.id_proof_type ? `${pass.id_proof_type} ****${pass.id_proof_last4 || ''}` : '—'}`} />
                  <Field k="Vehicle / Badge" v={`${pass.vehicle_no || 'Walk-In'} · Badge: ${pass.badge_no || '—'}`} />
                  <Field k="Valid Until" v={formatISTDateTime(pass.valid_until)} />
                  <Field k="Belongings" v={pass.belongings_note || 'None'} />
                  <Field k="Approved By" v={pass.approved_by_name || 'Pending'} />
                </>
              )}
              {kind === 'EMPLOYEE' && (
                <>
                  <Field k="Employee" v={`${pass.emp_name}${pass.emp_code ? ` (${pass.emp_code})` : ''}`} />
                  <Field k="Department" v={pass.department || '—'} />
                  <Field k="Pass Type" v={`${pass.pass_type} · ${pass.will_return ? 'Will Return' : 'No Return (Early Exit)'}`} />
                  <Field k="Destination" v={pass.destination || '—'} />
                  <Field k="Reason" v={pass.reason} />
                  <Field k="Expected Out / In" v={`${formatISTDateTime(pass.expected_out_at)} → ${pass.will_return ? formatISTDateTime(pass.expected_return_at) : 'N/A'}`} />
                  <Field k="Vehicle / Items" v={`${pass.vehicle_no || '—'} · ${pass.items_carried_note || 'None'}`} />
                  <Field k="Approved By" v={pass.approved_by_name || 'Pending'} />
                </>
              )}
              {(kind === 'RGP' || kind === 'NRGP') && (
                <>
                  <Field k="Party / Recipient" v={`${pass.party_name}${pass.party_company ? ` (${pass.party_company})` : ''}`} />
                  <Field k="Party Type / Phone" v={`${pass.party_type} · ${pass.party_phone || '—'}`} />
                  <Field k="Purpose" v={pass.purpose} />
                  <Field k="Ref Document" v={`${pass.reference_doc_type || 'REF'}: ${pass.reference_doc_no || '—'}`} />
                  <Field k="Vehicle / Transporter" v={`${pass.vehicle_no || '—'} · ${pass.transporter_name || '—'}`} />
                  <Field k="Driver" v={`${pass.driver_name || '—'}${pass.driver_phone ? ` (${pass.driver_phone})` : ''}`} />
                  {kind === 'RGP' && <Field k="Expected Return Date" v={formatISTDate(pass.expected_return_date)} />}
                  <Field k="Authorized By" v={pass.authorized_by_name || pass.approved_by_name || 'Pending'} />
                </>
              )}
            </div>

            {(kind === 'RGP' || kind === 'NRGP') && Array.isArray(pass.items) && pass.items.length > 0 && (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, marginTop: 14, border: '1px solid #cbd5e1' }}>
                <thead style={{ background: '#f1f5f9' }}>
                  <tr>
                    <th style={{ padding: '6px 8px', textAlign: 'left', border: '1px solid #cbd5e1' }}>#</th>
                    <th style={{ padding: '6px 8px', textAlign: 'left', border: '1px solid #cbd5e1' }}>Item</th>
                    <th style={{ padding: '6px 8px', textAlign: 'left', border: '1px solid #cbd5e1' }}>Unit</th>
                    <th style={{ padding: '6px 8px', textAlign: 'right', border: '1px solid #cbd5e1' }}>Qty Out</th>
                    {kind === 'RGP' && <th style={{ padding: '6px 8px', textAlign: 'right', border: '1px solid #cbd5e1' }}>Returned</th>}
                    <th style={{ padding: '6px 8px', textAlign: 'right', border: '1px solid #cbd5e1' }}>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {pass.items.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>{idx + 1}</td>
                      <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1', fontWeight: 600 }}>{it.item_name}</td>
                      <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1' }}>{it.unit}</td>
                      <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1', textAlign: 'right' }}>{it.qty_out}</td>
                      {kind === 'RGP' && <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1', textAlign: 'right' }}>{it.qty_returned}</td>}
                      <td style={{ padding: '6px 8px', border: '1px solid #cbd5e1', textAlign: 'right' }}>{formatINR(it.line_value ?? ((it.qty_out || 0) * (it.unit_rate || 0)))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 16, marginTop: 28, paddingTop: 8, textAlign: 'center', fontSize: 11, color: '#475569' }}>
              <div style={{ borderTop: '1px solid #64748b', paddingTop: 4 }}>{kind === 'VISITOR' ? 'Visitor Signature' : kind === 'EMPLOYEE' ? 'Employee Signature' : 'Receiver / Driver'}</div>
              <div style={{ borderTop: '1px solid #64748b', paddingTop: 4 }}>{kind === 'VISITOR' ? 'Host Signature' : 'Authorized Signatory'}</div>
              <div style={{ borderTop: '1px solid #64748b', paddingTop: 4 }}>Security Gate Officer</div>
            </div>

            {settings?.print_footer_note && (
              <div style={{ marginTop: 12, fontSize: 10.5, color: '#64748b', textAlign: 'center' }}>{settings.print_footer_note}</div>
            )}
          </div>
        </div>

        <div className={`${styles.modalFooter} ${styles.noPrint}`}>
          {pass.qr_token && (
            <>
              <button type="button" onClick={handleCopy} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', color: 'inherit', fontWeight: 600, fontSize: 12.5, cursor: 'pointer' }}>
                {copied ? <Check size={14} color="#059669" /> : <Copy size={14} />}
                {copied ? 'Link Copied' : 'Copy Digital Link'}
              </button>
              <a href={qrUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', color: 'inherit', textDecoration: 'none', fontWeight: 600, fontSize: 12.5 }}>
                <ExternalLink size={14} /> Preview
              </a>
            </>
          )}
          <button type="button" onClick={() => window.print()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 16px', borderRadius: 8, border: 'none', background: 'var(--accent-color, #4f46e5)', color: '#fff', fontWeight: 700, fontSize: 12.5, cursor: 'pointer' }}>
            <Printer size={14} /> Print Pass
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ k, v }) {
  return (
    <div style={{ padding: '6px 8px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 7 }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{k}</div>
      <div style={{ fontWeight: 700, color: '#0f172a', marginTop: 1, overflowWrap: 'anywhere' }}>{v || '—'}</div>
    </div>
  );
}
