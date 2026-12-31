/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowDownLeft,
  ArrowUpRight,
  Clock,
  History,
  MessageCircle,
  Package,
  Printer,
  QrCode,
  User,
  X,
} from 'lucide-react';
import styles from '../VisitorGatePass.module.css';
import { StatusBadge, VgpCardField } from '../VgpMobileCard';
import { crmConfirm, crmPrompt } from '@/components/common/GlobalAlertDialog';
import { archiveGatePass, getVisitorPhotoSignedUrl } from '@/app/actions/visitorGatePass';
import {
  buildPassQrUrl,
  formatDurationMinutes,
  formatINR,
  formatISTDate,
  formatISTDateTime,
  isEmployeePassOverdue,
  maskPhone,
} from '@/lib/visitorGatePass';

function buildWhatsAppUrl(kind, pass, origin) {
  const rawPhone = String(
    kind === 'VISITOR' ? pass.phone : kind === 'EMPLOYEE' ? pass.phone : pass.party_phone || pass.driver_phone || ''
  ).replace(/\D/g, '');
  const phone = rawPhone.length === 10 ? `91${rawPhone}` : rawPhone;
  const qrLink = pass.qr_token ? buildPassQrUrl(origin, pass.qr_token) : '';
  const name = kind === 'VISITOR' ? pass.visitor_name : kind === 'EMPLOYEE' ? pass.emp_name : pass.party_name;
  const lines = [
    `*${kind} Gate Pass: ${pass.pass_code}*`,
    `Name: ${name}`,
    `Branch/Gate: ${pass.branch_name || 'Head Office'} · ${pass.gate_name || 'Main Gate'}`,
    `Status: ${pass.status}`,
    kind === 'RGP' && pass.expected_return_date ? `Expected Return: ${formatISTDate(pass.expected_return_date)}` : '',
    kind === 'VISITOR' && pass.valid_until ? `Valid Until: ${formatISTDateTime(pass.valid_until)}` : '',
    qrLink ? `Digital QR Pass: ${qrLink}` : '',
  ].filter(Boolean);
  const text = encodeURIComponent(lines.join('\n'));
  return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
}

export default function PassDetailModal({
  kind = 'VISITOR',
  pass = null,
  tenantId = null,
  movementLogs = [],
  auditLogs = [],
  canDelete = false,
  onPrint,
  onArchived,
  onClose,
}) {
  const [photoUrl, setPhotoUrl] = useState(pass?.photo_url || '');
  const [archiving, setArchiving] = useState(false);

  useEffect(() => {
    if (kind !== 'VISITOR' || !pass?.photo_path || pass?.photo_url) return undefined;
    let active = true;
    getVisitorPhotoSignedUrl({ requestedTenantId: tenantId, photoPath: pass.photo_path })
      .then((res) => {
        if (active && res?.success && res.url) setPhotoUrl(res.url);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [kind, pass?.photo_path, pass?.photo_url, tenantId]);

  const passMovements = useMemo(
    () => (movementLogs || []).filter((m) => m.entity_id === pass?.id || m.pass_code === pass?.pass_code),
    [movementLogs, pass]
  );

  const passAudits = useMemo(
    () => (auditLogs || []).filter((a) => a.entity_id === pass?.id || a.pass_code === pass?.pass_code),
    [auditLogs, pass]
  );

  if (!pass) return null;

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const waUrl = buildWhatsAppUrl(kind, pass, origin);
  const canArchiveNow = canDelete && !['CHECKED_IN', 'OUT', 'PARTIALLY_RETURNED'].includes(pass.status);
  const empLate = kind === 'EMPLOYEE' && isEmployeePassOverdue(pass);

  const handleArchive = async () => {
    const ok = await crmConfirm(`Archive ${kind} pass ${pass.pass_code}? It will be hidden from active lists (audit history stays safe).`, { title: 'Archive Pass' });
    if (!ok) return;
    const reason = await crmPrompt('Optional archive reason:', '', { title: 'Archive Reason' });
    if (reason === null) return;
    setArchiving(true);
    try {
      const res = await archiveGatePass({ requestedTenantId: tenantId, kind, id: pass.id, remarks: reason });
      if (res?.success) onArchived?.(pass);
    } finally {
      setArchiving(false);
    }
  };

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true">
      <div className={styles.modalPanel} style={{ maxWidth: 820 }}>
        <div className={styles.modalHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {photoUrl ? (
              <img src={photoUrl} alt="Visitor" style={{ width: 44, height: 44, borderRadius: 10, objectFit: 'cover', border: '1px solid var(--spc-view-border, #cbd5e1)' }} />
            ) : (
              <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(79,70,229,0.12)', color: 'var(--accent-color, #4f46e5)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {kind === 'RGP' || kind === 'NRGP' ? <Package size={18} /> : <User size={18} />}
              </div>
            )}
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 15.5, fontWeight: 900 }}>{pass.pass_code}</span>
                <StatusBadge status={pass.status} labelOverride={empLate ? 'Late Return' : ''} toneOverride={empLate ? 'rose' : ''} />
              </div>
              <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)' }}>
                {kind} · {pass.branch_name || 'Head Office'} · {pass.gate_name || 'Main Gate'}
              </div>
            </div>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}>
            <X size={20} />
          </button>
        </div>

        <div className={styles.modalBody} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Primary Info Grid */}
          <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            {kind === 'VISITOR' && (
              <>
                <VgpCardField label="Visitor Name" value={pass.visitor_name} />
                <VgpCardField label="Company" value={pass.company_name} />
                <VgpCardField label="Type / Persons" value={`${pass.visitor_type} · ${pass.person_count || 1}`} />
                <VgpCardField label="Phone" value={maskPhone(pass.phone)} />
                <VgpCardField label="ID Proof" value={pass.id_proof_type ? `${pass.id_proof_type} (****${pass.id_proof_last4 || ''})` : '—'} />
                <VgpCardField label="Host Employee" value={`${pass.host_name || '—'}${pass.host_department ? ` (${pass.host_department})` : ''}`} />
                <VgpCardField label="Purpose" value={pass.purpose} />
                <VgpCardField label="Vehicle / Badge" value={`${pass.vehicle_no || 'Walk-In'} · ${pass.badge_no || '—'}`} />
                <VgpCardField label="Valid Until" value={formatISTDateTime(pass.valid_until)} />
                <VgpCardField label="Check-In" value={`${formatISTDateTime(pass.check_in_at)}${pass.check_in_by_name ? ` (${pass.check_in_by_name})` : ''}`} />
                <VgpCardField label="Check-Out" value={`${formatISTDateTime(pass.check_out_at)}${pass.check_out_by_name ? ` (${pass.check_out_by_name})` : ''}`} />
                <VgpCardField label="Belongings" value={pass.belongings_note} />
              </>
            )}

            {kind === 'EMPLOYEE' && (
              <>
                <VgpCardField label="Employee" value={`${pass.emp_name}${pass.emp_code ? ` (${pass.emp_code})` : ''}`} />
                <VgpCardField label="Department" value={pass.department} />
                <VgpCardField label="Pass Type" value={`${pass.pass_type} · ${pass.will_return ? 'Will Return' : 'Early Exit'}`} />
                <VgpCardField label="Destination" value={pass.destination} />
                <VgpCardField label="Reason" value={pass.reason} />
                <VgpCardField label="Vehicle / Items" value={`${pass.vehicle_no || '—'} · ${pass.items_carried_note || 'None'}`} />
                <VgpCardField label="Expected Out" value={formatISTDateTime(pass.expected_out_at)} />
                <VgpCardField label="Expected Return" value={pass.will_return ? formatISTDateTime(pass.expected_return_at) : 'Early Exit'} />
                <VgpCardField label="Actual Out / In" value={`${formatISTDateTime(pass.actual_out_at)} → ${formatISTDateTime(pass.actual_in_at)}`} />
                <VgpCardField label="Duration Out" value={pass.duration_minutes != null ? formatDurationMinutes(pass.duration_minutes) : '—'} />
                <VgpCardField label="Approved By" value={pass.approved_by_name || 'Pending'} />
                <VgpCardField label="Rejection Reason" value={pass.rejection_reason} />
              </>
            )}

            {(kind === 'RGP' || kind === 'NRGP') && (
              <>
                <VgpCardField label="Party / Vendor" value={`${pass.party_name}${pass.party_company ? ` (${pass.party_company})` : ''}`} />
                <VgpCardField label="Party Type / Phone" value={`${pass.party_type} · ${pass.party_phone || '—'}`} />
                <VgpCardField label="GSTIN" value={pass.party_gstin} />
                <VgpCardField label="Reference Doc" value={`${pass.reference_doc_type || 'REF'}: ${pass.reference_doc_no || '—'}`} />
                <VgpCardField label="Vehicle / Transporter" value={`${pass.vehicle_no || '—'} · ${pass.transporter_name || '—'}`} />
                <VgpCardField label="Driver" value={`${pass.driver_name || '—'}${pass.driver_phone ? ` (${pass.driver_phone})` : ''}`} />
                <VgpCardField label="Purpose" value={pass.purpose} />
                <VgpCardField label="Est. Value" value={formatINR(pass.total_value)} />
                {kind === 'RGP' && <VgpCardField label="Expected Return" value={formatISTDate(pass.expected_return_date)} />}
                <VgpCardField label="Authorized By" value={pass.authorized_by_name || pass.approved_by_name || 'Pending'} />
                <VgpCardField label="Dispatched At" value={formatISTDateTime(pass.dispatched_at)} />
                <VgpCardField label="Qty Out / Ret" value={`${pass.total_qty_out || 0} / ${pass.total_qty_returned || 0}`} />
              </>
            )}
          </div>

          {pass.notes && (
            <div className={styles.rowBox} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 3 }}>
              <span className={styles.mobileCardFieldLabel}>Notes / Remarks</span>
              <span style={{ fontSize: 12.5, whiteSpace: 'pre-wrap' }}>{pass.notes}</span>
            </div>
          )}

          {/* Material Items */}
          {(kind === 'RGP' || kind === 'NRGP') && Array.isArray(pass.items) && pass.items.length > 0 && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>Material Line Items ({pass.items.length})</div>
              <div style={{ overflowX: 'auto', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10 }}>
                <table style={{ width: '100%', minWidth: 560, borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr>
                      <th style={thS}>Item</th>
                      <th style={thS}>Code / HSN</th>
                      <th style={{ ...thS, textAlign: 'right' }}>Out</th>
                      {kind === 'RGP' && <th style={{ ...thS, textAlign: 'right' }}>Returned</th>}
                      <th style={{ ...thS, textAlign: 'right' }}>Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pass.items.map((it, idx) => (
                      <tr key={it.id || idx} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                        <td style={tdS}>
                          <div style={{ fontWeight: 700 }}>{it.item_name} ({it.unit})</div>
                          {(it.description || it.remarks) && <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{it.description || it.remarks}</div>}
                        </td>
                        <td style={tdS}>{[it.item_code, it.hsn_code].filter(Boolean).join(' / ') || '—'}</td>
                        <td style={{ ...tdS, textAlign: 'right' }}>{it.qty_out}</td>
                        {kind === 'RGP' && <td style={{ ...tdS, textAlign: 'right', color: '#059669', fontWeight: 700 }}>{it.qty_returned}</td>}
                        <td style={{ ...tdS, textAlign: 'right', fontWeight: 700 }}>{formatINR(it.line_value ?? ((it.qty_out || 0) * (it.unit_rate || 0)))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* RGP Return Receipts History */}
          {kind === 'RGP' && Array.isArray(pass.returns) && pass.returns.length > 0 && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6 }}>Return Receipts ({pass.returns.length})</div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {pass.returns.map((rt) => (
                  <div key={rt.id} className={styles.rowBox} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                      <strong style={{ fontSize: 12.5 }}>{rt.return_receipt_no}</strong>
                      <span style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                        {formatISTDateTime(rt.received_at)} · {rt.gate_name} · by {rt.received_by_name || 'Guard'}
                      </span>
                    </div>
                    <div style={{ fontSize: 12 }}>
                      Total Qty Returned: <strong>{rt.total_qty_returned}</strong>
                      {rt.return_challan_no ? ` · Challan: ${rt.return_challan_no}` : ''}
                      {rt.vehicle_no ? ` · Veh: ${rt.vehicle_no}` : ''}
                    </div>
                    {Array.isArray(rt.items_json) && rt.items_json.length > 0 && (
                      <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                        {rt.items_json.map((x) => `${x.item_name}: ${x.qty_returned} (${x.condition})`).join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Movement Timeline */}
          <div>
            <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Clock size={14} /> Gate Movement Timeline ({passMovements.length})
            </div>
            {passMovements.length === 0 ? (
              <div className={styles.emptyBox}>No gate movement events yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {passMovements.map((mv) => (
                  <div key={mv.id} className={styles.rowBox}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {mv.direction === 'IN' ? <ArrowDownLeft size={15} color="#059669" /> : <ArrowUpRight size={15} color="#c2410c" />}
                      <div>
                        <div style={{ fontSize: 12.5, fontWeight: 700 }}>{mv.event_type} · {mv.gate_name}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>{formatISTDateTime(mv.occurred_at)} · by {mv.actor_name || 'Guard'}{mv.remarks ? ` — ${mv.remarks}` : ''}</div>
                      </div>
                    </div>
                    <StatusBadge status={mv.direction} labelOverride={mv.direction} toneOverride={mv.direction === 'IN' ? 'emerald' : 'orange'} />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Audit Log */}
          {passAudits.length > 0 && (
            <div>
              <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <History size={14} /> Audit History ({passAudits.length})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {passAudits.map((a) => (
                  <div key={a.id} className={styles.rowBox} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}>
                    <div style={{ fontSize: 12, fontWeight: 700 }}>{a.action} · {a.actor_name || 'User'} <span style={{ fontWeight: 500, color: 'var(--spc-view-muted, #64748b)' }}>({formatISTDateTime(a.created_at)})</span></div>
                    <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>{a.summary}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className={styles.modalFooter}>
          {canArchiveNow && (
            <button type="button" disabled={archiving} onClick={handleArchive} className={styles.actionBtnSm} style={{ color: '#be123c', borderColor: 'rgba(244,63,94,0.4)', marginRight: 'auto' }}>
              <Archive size={14} /> Archive
            </button>
          )}
          <a href={waUrl} target="_blank" rel="noreferrer" className={styles.actionBtnSm} style={{ color: '#059669', borderColor: 'rgba(16,185,129,0.4)', textDecoration: 'none' }}>
            <MessageCircle size={14} /> WhatsApp
          </a>
          <button type="button" onClick={() => onPrint?.(kind, pass)} className={styles.actionBtnSm}>
            <QrCode size={14} /> <Printer size={14} /> QR / Print
          </button>
          <button type="button" onClick={onClose} className={styles.actionBtnSm}>Close</button>
        </div>
      </div>
    </div>
  );
}

const thS = { padding: '7px 9px', textAlign: 'left', fontSize: 11, fontWeight: 800, color: 'var(--spc-view-muted, #475569)' };
const tdS = { padding: '7px 9px', verticalAlign: 'top' };
