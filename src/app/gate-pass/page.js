/* eslint-disable @next/next/no-img-element */
'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import {
  BadgeCheck,
  Building2,
  Calendar,
  Car,
  Clock,
  Package,
  Printer,
  ShieldAlert,
  ShieldCheck,
  User,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import { formatISTDate, formatISTDateTime, getStatusMeta } from '@/lib/visitorGatePass';

const TONE_STYLES = {
  emerald: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' },
  amber: { bg: '#fffbeb', text: '#b45309', border: '#fde68a' },
  orange: { bg: '#fff7ed', text: '#c2410c', border: '#fed7aa' },
  rose: { bg: '#fff1f2', text: '#be123c', border: '#fecdd3' },
  indigo: { bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe' },
  sky: { bg: '#f0f9ff', text: '#0369a1', border: '#bae6fd' },
  slate: { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' },
};

function GatePassContent() {
  const searchParams = useSearchParams();
  const token = searchParams?.get('t') || '';
  const [loading, setLoading] = useState(Boolean(token));
  const [errorMsg, setErrorMsg] = useState(token ? '' : 'QR pass token missing. Please scan a valid Gate Pass QR code.');
  const [data, setData] = useState(null);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/public/gate-pass?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
        const json = await res.json();
        if (!active) return;
        if (!json?.success) {
          setErrorMsg(json?.error || 'This gate pass QR link is invalid or expired.');
          setData(null);
        } else {
          setErrorMsg('');
          setData(json);
        }
      } catch {
        if (active) setErrorMsg('Network error verifying gate pass.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';

  if (loading) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: 16 }}>
        <div style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 16, padding: 28, textAlign: 'center', maxWidth: 420, width: '100%' }}>
          <ShieldCheck size={36} color="#4f46e5" style={{ margin: '0 auto 10px' }} />
          <div style={{ fontWeight: 700, fontSize: 16, color: '#0f172a' }}>Verifying Digital Gate Pass…</div>
        </div>
      </div>
    );
  }

  if (errorMsg || !data?.pass) {
    return (
      <div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: 16 }}>
        <div style={{ background: '#fff', border: '1px solid #fecdd3', borderRadius: 16, padding: 28, textAlign: 'center', maxWidth: 440, width: '100%' }}>
          <ShieldAlert size={40} color="#be123c" style={{ margin: '0 auto 10px' }} />
          <h1 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 800, color: '#0f172a' }}>Invalid Gate Pass</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: '#475569' }}>{errorMsg || 'Pass could not be verified.'}</p>
        </div>
      </div>
    );
  }

  const { kind, pass, items = [], tenantName = 'Workspace', footerNote = '', expired = false } = data;
  const meta = getStatusMeta(pass.status);
  const badge = TONE_STYLES[meta.tone] || TONE_STYLES.slate;

  const headingLabel =
    kind === 'VISITOR'
      ? 'VISITOR GATE PASS'
      : kind === 'EMPLOYEE'
        ? 'EMPLOYEE GATE PASS'
        : kind === 'RGP'
          ? 'RETURNABLE MATERIAL GATE PASS (RGP)'
          : 'NON-RETURNABLE MATERIAL GATE PASS (NRGP)';

  return (
    <div style={{ minHeight: '100dvh', background: '#f1f5f9', padding: '18px 12px', fontFamily: 'system-ui, -apple-system, sans-serif' }}>
      <div style={{ maxWidth: 540, margin: '0 auto', background: '#fff', borderRadius: 18, border: '1px solid #cbd5e1', overflow: 'hidden', boxShadow: '0 10px 30px rgba(15,23,42,0.08)' }}>
        <div style={{ background: '#1e293b', color: '#fff', padding: '16px 20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', color: '#94a3b8' }}>{tenantName}</div>
            <div style={{ fontSize: 15, fontWeight: 800, marginTop: 2 }}>{headingLabel}</div>
          </div>
          <span style={{ background: badge.bg, color: badge.text, border: `1px solid ${badge.border}`, padding: '4px 10px', borderRadius: 999, fontSize: 11.5, fontWeight: 800 }}>
            {expired ? 'LINK EXPIRED' : meta.label}
          </span>
        </div>

        {expired && (
          <div style={{ background: '#fff1f2', borderBottom: '1px solid #fecdd3', padding: '10px 20px', display: 'flex', alignItems: 'center', gap: 8, color: '#be123c', fontSize: 12.5, fontWeight: 600 }}>
            <AlertTriangle size={16} />
            This digital QR link has expired. Verify directly with Security Gate.
          </div>
        )}

        <div style={{ padding: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', paddingBottom: 16, borderBottom: '1px dashed #cbd5e1' }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Pass Number</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', letterSpacing: '0.03em' }}>{pass.pass_code}</div>
              <div style={{ fontSize: 12.5, color: '#475569', marginTop: 4 }}>
                <Building2 size={13} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                {pass.branch_name || 'Head Office'} · {pass.gate_name || 'Main Gate'}
              </div>
            </div>
            {currentUrl && (
              <div style={{ padding: 8, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 10 }}>
                <QRCodeSVG value={currentUrl} size={92} level="M" />
              </div>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginTop: 16 }}>
            {kind === 'VISITOR' && (
              <>
                <InfoRow icon={User} label="Visitor" value={pass.visitor_name} />
                <InfoRow icon={Building2} label="Company" value={pass.company_name || '—'} />
                <InfoRow icon={UserCheck} label="Host Employee" value={pass.host_name || '—'} />
                <InfoRow icon={BadgeCheck} label="Purpose / Type" value={`${pass.purpose || '—'} (${pass.visitor_type || 'GUEST'})`} />
                <InfoRow icon={Car} label="Vehicle / Persons" value={`${pass.vehicle_no || 'Walk-In'} · ${pass.person_count || 1} person(s)`} />
                <InfoRow icon={Clock} label="Valid Until" value={formatISTDateTime(pass.valid_until)} />
                <InfoRow icon={BadgeCheck} label="Masked Contact / ID" value={`${pass.phone_masked || '—'} · ${pass.id_proof_type ? `${pass.id_proof_type} (****${pass.id_proof_last4 || ''})` : '—'}`} />
                <InfoRow icon={Clock} label="Check-In / Out" value={`${formatISTDateTime(pass.check_in_at)} / ${formatISTDateTime(pass.check_out_at)}`} />
              </>
            )}

            {kind === 'EMPLOYEE' && (
              <>
                <InfoRow icon={User} label="Employee" value={`${pass.emp_name}${pass.emp_code ? ` (${pass.emp_code})` : ''}`} />
                <InfoRow icon={Building2} label="Department" value={pass.department || '—'} />
                <InfoRow icon={BadgeCheck} label="Pass Type" value={`${pass.pass_type || 'OFFICIAL'} · ${pass.will_return ? 'Will Return' : 'No Return'}`} />
                <InfoRow icon={BadgeCheck} label="Reason / Destination" value={`${pass.reason || '—'}${pass.destination ? ` → ${pass.destination}` : ''}`} />
                <InfoRow icon={Clock} label="Expected Out / Return" value={`${formatISTDateTime(pass.expected_out_at)} / ${pass.will_return ? formatISTDateTime(pass.expected_return_at) : 'N/A'}`} />
                <InfoRow icon={Clock} label="Actual Out / In" value={`${formatISTDateTime(pass.actual_out_at)} / ${formatISTDateTime(pass.actual_in_at)}`} />
              </>
            )}

            {(kind === 'RGP' || kind === 'NRGP') && (
              <>
                <InfoRow icon={Building2} label="Party / Recipient" value={`${pass.party_name}${pass.party_company ? ` (${pass.party_company})` : ''}`} />
                <InfoRow icon={BadgeCheck} label="Purpose / Ref" value={`${pass.purpose || '—'}${pass.reference_doc_no ? ` · ${pass.reference_doc_type || 'REF'}: ${pass.reference_doc_no}` : ''}`} />
                <InfoRow icon={Car} label="Vehicle / Transporter" value={`${pass.vehicle_no || '—'}${pass.transporter_name ? ` · ${pass.transporter_name}` : ''}`} />
                <InfoRow icon={User} label="Authorized By" value={pass.authorized_by_name || pass.approved_by_name || '—'} />
                {kind === 'RGP' && (
                  <InfoRow icon={Calendar} label="Expected Return Date" value={formatISTDate(pass.expected_return_date)} />
                )}
                <InfoRow icon={Package} label="Total Items / Qty" value={`${pass.total_items_count || items.length} items · Out: ${pass.total_qty_out ?? 0}${kind === 'RGP' ? ` · Ret: ${pass.total_qty_returned ?? 0}` : ''}`} />
              </>
            )}
          </div>

          {pass.photo_url && (
            <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 12 }}>
              <img src={pass.photo_url} alt="Visitor" style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 10, border: '1px solid #cbd5e1' }} />
              <div style={{ fontSize: 12, color: '#64748b' }}>Verified Gate Photo</div>
            </div>
          )}

          {items.length > 0 && (
            <div style={{ marginTop: 16, border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead style={{ background: '#f8fafc' }}>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '7px 10px', borderBottom: '1px solid #e2e8f0' }}>#</th>
                    <th style={{ textAlign: 'left', padding: '7px 10px', borderBottom: '1px solid #e2e8f0' }}>Item</th>
                    <th style={{ textAlign: 'right', padding: '7px 10px', borderBottom: '1px solid #e2e8f0' }}>Qty Out</th>
                    {kind === 'RGP' && (
                      <th style={{ textAlign: 'right', padding: '7px 10px', borderBottom: '1px solid #e2e8f0' }}>Returned</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {items.map((it, idx) => (
                    <tr key={it.id || idx}>
                      <td style={{ padding: '6px 10px', borderBottom: '1px solid #f1f5f9' }}>{idx + 1}</td>
                      <td style={{ padding: '6px 10px', borderBottom: '1px solid #f1f5f9', fontWeight: 600 }}>
                        {it.item_name}
                        {it.unit ? <span style={{ color: '#64748b', fontWeight: 400 }}> ({it.unit})</span> : null}
                      </td>
                      <td style={{ padding: '6px 10px', borderBottom: '1px solid #f1f5f9', textAlign: 'right' }}>{it.qty_out}</td>
                      {kind === 'RGP' && (
                        <td style={{ padding: '6px 10px', borderBottom: '1px solid #f1f5f9', textAlign: 'right' }}>{it.qty_returned}</td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {footerNote && (
            <div style={{ marginTop: 16, fontSize: 11.5, color: '#64748b', borderTop: '1px solid #e2e8f0', paddingTop: 10 }}>
              {footerNote}
            </div>
          )}

          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, color: '#94a3b8' }}>Read-only digital pass verified via signed QR</span>
            <button
              type="button"
              onClick={() => window.print()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#4f46e5', color: '#fff', border: 'none', borderRadius: 8, padding: '7px 14px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}
            >
              <Printer size={14} /> Print Pass
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoRow({ icon: Icon, label, value }) {
  return (
    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 10px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
        <Icon size={12} /> {label}
      </div>
      <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a', marginTop: 2, overflowWrap: 'anywhere' }}>{value || '—'}</div>
    </div>
  );
}

export default function PublicGatePassPage() {
  return (
    <Suspense fallback={<div style={{ padding: 40, textAlign: 'center' }}>Loading Gate Pass…</div>}>
      <GatePassContent />
    </Suspense>
  );
}
