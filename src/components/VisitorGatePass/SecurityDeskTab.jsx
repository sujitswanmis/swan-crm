/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  CornerDownLeft,
  Loader2,
  LogIn,
  LogOut,
  Package,
  QrCode,
  Search,
  UserPlus,
  XCircle,
} from 'lucide-react';
import styles from './VisitorGatePass.module.css';
import {
  lookupGatePassForSecurity,
  transitionEmployeePass,
  transitionMaterialPass,
  transitionVisitorPass,
} from '@/app/actions/visitorGatePass';
import {
  canEmployeeGoOut,
  canEmployeeReturnIn,
  canMaterialDispatchOut,
  canMaterialRecordReturn,
  canVisitorCheckIn,
  canVisitorCheckOut,
  formatISTDate,
  formatISTDateTime,
  getStatusMeta,
  maskPhone,
} from '@/lib/visitorGatePass';

export default function SecurityDeskTab({
  tenantId = null,
  settings = {},
  canAddVisitor = false,
  canEditDesk = false,
  onQuickWalkIn,
  onOpenRgpReturn,
  onDataChanged,
  onToast,
}) {
  const gateOptions = useMemo(() => {
    const list = settings?.gates_json || [];
    return list.length > 0 ? list : [{ name: 'Main Gate', branch_name: 'Head Office' }];
  }, [settings]);

  const [selectedGate, setSelectedGate] = useState(gateOptions[0]?.name || 'Main Gate');
  const [scanInput, setScanInput] = useState('');
  const [badgeNo, setBadgeNo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [acting, setActing] = useState(false);
  const [lookupResult, setLookupResult] = useState(null);
  const [error, setError] = useState('');

  // Camera QR scan via native BarcodeDetector when available
  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const rafRef = useRef(null);
  const supportsBarcode = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const performLookup = useCallback(async (rawVal) => {
    const q = String(rawVal ?? scanInput).trim();
    if (!q) return;
    setLookingUp(true);
    setError('');
    try {
      const res = await lookupGatePassForSecurity({ requestedTenantId: tenantId, scanInput: q });
      if (!res?.success) {
        setLookupResult(null);
        setError(res?.error || 'Pass not found.');
        return;
      }
      setLookupResult(res);
      setBadgeNo(res.pass?.badge_no || '');
      setRemarks('');
    } catch (err) {
      setError(err?.message || 'Lookup failed.');
    } finally {
      setLookingUp(false);
    }
  }, [scanInput, tenantId]);

  const startCamera = async () => {
    if (!supportsBarcode) {
      setError('Live camera QR scanner is not supported in this browser. Use a handheld USB scanner or type the pass code.');
      return;
    }
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      setCameraActive(true);
      await new Promise((r) => setTimeout(r, 80));
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const tick = async () => {
        if (!videoRef.current || !streamRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          if (codes && codes.length > 0 && codes[0].rawValue) {
            const val = codes[0].rawValue;
            stopCamera();
            setScanInput(val);
            performLookup(val);
            return;
          }
        } catch {}
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      stopCamera();
      setError(err?.message || 'Could not access camera.');
    }
  };

  const runAction = async (kind, actionName) => {
    if (!lookupResult?.pass?.id) return;
    setActing(true);
    setError('');
    try {
      let res = null;
      if (kind === 'VISITOR') {
        res = await transitionVisitorPass({
          requestedTenantId: tenantId,
          id: lookupResult.pass.id,
          action: actionName,
          gateName: selectedGate,
          badgeNo,
          remarks,
        });
      } else if (kind === 'EMPLOYEE') {
        res = await transitionEmployeePass({
          requestedTenantId: tenantId,
          id: lookupResult.pass.id,
          action: actionName,
          gateName: selectedGate,
          remarks,
        });
      } else {
        res = await transitionMaterialPass({
          requestedTenantId: tenantId,
          id: lookupResult.pass.id,
          action: actionName,
          gateName: selectedGate,
          remarks,
        });
      }
      if (!res?.success) {
        setError(res?.error || 'Action failed.');
        return;
      }
      setLookupResult((prev) => (prev ? { ...prev, pass: { ...prev.pass, ...res.pass } } : null));
      onToast?.(`${res.pass.pass_code} updated: ${getStatusMeta(res.pass.status).label}`, 'success');
      onDataChanged?.();
    } catch (err) {
      setError(err?.message || 'Unexpected error.');
    } finally {
      setActing(false);
    }
  };

  const kind = lookupResult?.kind;
  const pass = lookupResult?.pass;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Scan Bar Card */}
      <div className={styles.card} style={{ padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7 }}>
              <QrCode size={18} color="#0f766e" /> Security Gate Check-In / Out Console
            </div>
            <div style={{ fontSize: 12, color: 'var(--spc-view-muted, #64748b)' }}>
              Scan QR code, plug in a USB scanner (auto-submits on Enter), or enter Pass Code (e.g. HO-VP-2026-0001).
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select className={styles.select} style={{ width: 'auto', minWidth: 150 }} value={selectedGate} onChange={(e) => setSelectedGate(e.target.value)}>
              {gateOptions.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
            </select>
            {canAddVisitor && (
              <button type="button" onClick={onQuickWalkIn} style={solidBtn('#4f46e5')}>
                <UserPlus size={14} /> Quick Walk-In
              </button>
            )}
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            performLookup();
          }}
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
        >
          <input
            className={styles.input}
            style={{ flex: '1 1 280px', fontSize: 14, fontWeight: 600 }}
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Scan QR / paste link / type Pass Code (VP / EP / RGP / NRGP)..."
            autoFocus
          />
          <button type="submit" disabled={lookingUp} style={solidBtn('#0f766e')}>
            {lookingUp ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Lookup
          </button>
          <button type="button" onClick={cameraActive ? stopCamera : startCamera} style={solidBtn(cameraActive ? '#dc2626' : '#334155')}>
            {cameraActive ? <CameraOff size={14} /> : <Camera size={14} />}
            {cameraActive ? 'Stop Camera' : 'Scan QR Camera'}
          </button>
        </form>

        {cameraActive && (
          <div style={{ marginTop: 12, maxWidth: 380, borderRadius: 12, overflow: 'hidden', border: '2px solid #0f766e', background: '#000' }}>
            <video ref={videoRef} playsInline muted style={{ width: '100%', display: 'block' }} />
          </div>
        )}

        {error && (
          <div style={{ marginTop: 12, padding: '9px 12px', borderRadius: 8, background: '#fff1f2', border: '1px solid #fecdd3', color: '#be123c', fontSize: 12.5, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6 }}>
            <XCircle size={15} /> {error}
          </div>
        )}
      </div>

      {/* Verification & 1-Click Action Card */}
      {pass && (
        <div className={styles.card} style={{ padding: 18, borderWidth: 2, borderColor: 'var(--accent-color, #4f46e5)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap', borderBottom: '1px solid var(--spc-view-border, #e2e8f0)', paddingBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {pass.photo_url && (
                <img src={pass.photo_url} alt="Visitor" style={{ width: 64, height: 64, borderRadius: 10, objectFit: 'cover', border: '1px solid #cbd5e1' }} />
              )}
              <div>
                <div style={{ fontSize: 11, fontWeight: 800, color: '#4f46e5', letterSpacing: '0.06em' }}>{kind} GATE PASS</div>
                <div style={{ fontSize: 20, fontWeight: 900 }}>{pass.pass_code}</div>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                  {kind === 'VISITOR' ? pass.visitor_name : kind === 'EMPLOYEE' ? pass.emp_name : pass.party_name}
                </div>
              </div>
            </div>
            <span style={{ padding: '4px 12px', borderRadius: 999, background: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe', fontWeight: 800, fontSize: 12 }}>
              {getStatusMeta(pass.status).label}
            </span>
          </div>

          <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10, marginTop: 12, fontSize: 12.5 }}>
            {kind === 'VISITOR' && (
              <>
                <Info k="Company / Type" v={`${pass.company_name || '—'} (${pass.visitor_type})`} />
                <Info k="Host" v={pass.host_name || '—'} />
                <Info k="Purpose" v={pass.purpose} />
                <Info k="Phone / ID" v={`${maskPhone(pass.phone)} · ****${pass.id_proof_last4 || '—'}`} />
                <Info k="Vehicle / Persons" v={`${pass.vehicle_no || 'Walk-In'} · ${pass.person_count || 1}`} />
                <Info k="Valid Until" v={formatISTDateTime(pass.valid_until)} />
              </>
            )}
            {kind === 'EMPLOYEE' && (
              <>
                <Info k="Emp Code / Dept" v={`${pass.emp_code || '—'} · ${pass.department || '—'}`} />
                <Info k="Type / Return" v={`${pass.pass_type} · ${pass.will_return ? 'Will Return' : 'Early Exit'}`} />
                <Info k="Reason / Destination" v={`${pass.reason}${pass.destination ? ` → ${pass.destination}` : ''}`} />
                <Info k="Expected Out" v={formatISTDateTime(pass.expected_out_at)} />
                <Info k="Expected Return" v={pass.will_return ? formatISTDateTime(pass.expected_return_at) : 'N/A'} />
                <Info k="Approved By" v={pass.approved_by_name || 'Pending'} />
              </>
            )}
            {(kind === 'RGP' || kind === 'NRGP') && (
              <>
                <Info k="Party / Company" v={`${pass.party_name}${pass.party_company ? ` (${pass.party_company})` : ''}`} />
                <Info k="Vehicle / Driver" v={`${pass.vehicle_no || '—'} · ${pass.driver_name || '—'}`} />
                <Info k="Items / Qty Out" v={`${pass.total_items_count || 0} items · ${pass.total_qty_out || 0}`} />
                {kind === 'RGP' && <Info k="Qty Returned / Due" v={`${pass.total_qty_returned || 0} · Due ${formatISTDate(pass.expected_return_date)}`} />}
                <Info k="Ref Doc" v={`${pass.reference_doc_type || 'REF'}: ${pass.reference_doc_no || '—'}`} />
                <Info k="Approved By" v={pass.approved_by_name || 'Pending'} />
              </>
            )}
          </div>

          {canEditDesk && (
            <div style={{ marginTop: 14, display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', paddingTop: 12, borderTop: '1px dashed var(--spc-view-border, #cbd5e1)' }}>
              {kind === 'VISITOR' && canVisitorCheckIn(pass) && (
                <div style={{ width: 130 }}>
                  <label className={styles.fieldLabel}>Badge No.</label>
                  <input className={styles.input} value={badgeNo} onChange={(e) => setBadgeNo(e.target.value)} placeholder="B-12" />
                </div>
              )}
              <div style={{ flex: '1 1 200px' }}>
                <label className={styles.fieldLabel}>Security Remark (Optional)</label>
                <input className={styles.input} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Vehicle check OK, bags verified..." />
              </div>

              {kind === 'VISITOR' && canVisitorCheckIn(pass) && (
                <button type="button" disabled={acting} onClick={() => runAction('VISITOR', 'CHECK_IN')} style={solidBtn('#059669')}>
                  <LogIn size={15} /> Check In (Gate In)
                </button>
              )}
              {kind === 'VISITOR' && canVisitorCheckOut(pass) && (
                <button type="button" disabled={acting} onClick={() => runAction('VISITOR', 'CHECK_OUT')} style={solidBtn('#dc2626')}>
                  <LogOut size={15} /> Check Out (Gate Out)
                </button>
              )}
              {kind === 'EMPLOYEE' && canEmployeeGoOut(pass) && (
                <button type="button" disabled={acting} onClick={() => runAction('EMPLOYEE', 'GATE_OUT')} style={solidBtn('#ea580c')}>
                  <LogOut size={15} /> Mark Employee OUT
                </button>
              )}
              {kind === 'EMPLOYEE' && canEmployeeReturnIn(pass) && (
                <button type="button" disabled={acting} onClick={() => runAction('EMPLOYEE', 'GATE_IN')} style={solidBtn('#059669')}>
                  <LogIn size={15} /> Mark Employee IN
                </button>
              )}
              {(kind === 'RGP' || kind === 'NRGP') && canMaterialDispatchOut(pass) && (
                <button type="button" disabled={acting} onClick={() => runAction(kind, 'DISPATCH_OUT')} style={solidBtn('#d97706')}>
                  <Package size={15} /> Confirm Dispatch OUT
                </button>
              )}
              {kind === 'RGP' && canMaterialRecordReturn(pass) && (
                <button type="button" disabled={acting} onClick={() => onOpenRgpReturn?.(pass)} style={solidBtn('#059669')}>
                  <CornerDownLeft size={15} /> Record RGP Return IN
                </button>
              )}
            </div>
          )}

          {['CHECKED_OUT', 'RETURNED', 'CLOSED', 'CLOSED_EARLY_EXIT'].includes(pass.status) && (
            <div style={{ marginTop: 12, fontSize: 12.5, fontWeight: 700, color: '#059669', display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={16} /> Gate cycle completed for this pass.
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Info({ k, v }) {
  return (
    <div style={{ padding: '7px 9px', borderRadius: 8, background: 'var(--spc-view-raised, #f8fafc)', border: '1px solid var(--spc-view-border, #e2e8f0)' }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--spc-view-muted, #64748b)', textTransform: 'uppercase' }}>{k}</div>
      <div style={{ fontWeight: 700, marginTop: 2 }}>{v || '—'}</div>
    </div>
  );
}

const solidBtn = (bg) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '8px 14px',
  borderRadius: 8,
  border: 'none',
  background: bg,
  color: '#fff',
  fontSize: 12.5,
  fontWeight: 700,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
});
