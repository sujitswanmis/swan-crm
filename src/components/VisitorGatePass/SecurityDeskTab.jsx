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
import { StatusBadge } from './VgpMobileCard';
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
  isEmployeePassOverdue,
  maskPhone,
} from '@/lib/visitorGatePass';

export default function SecurityDeskTab({
  tenantId = null,
  settings = {},
  visitorPasses = [],
  employeePasses = [],
  materialPasses = [],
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
  const [actingId, setActingId] = useState('');
  const [lookupResult, setLookupResult] = useState(null);
  const [error, setError] = useState('');
  const [queueKey, setQueueKey] = useState('expected_vis');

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

  const queues = useMemo(() => ({
    expected_vis: visitorPasses.filter((v) => canVisitorCheckIn(v)),
    inside_vis: visitorPasses.filter((v) => canVisitorCheckOut(v)),
    emp_active: employeePasses.filter((e) => canEmployeeGoOut(e) || canEmployeeReturnIn(e)),
    mat_waiting: materialPasses.filter((m) => canMaterialDispatchOut(m)),
    rgp_returns: materialPasses.filter((m) => canMaterialRecordReturn(m)),
  }), [visitorPasses, employeePasses, materialPasses]);

  const queueTabs = [
    { id: 'expected_vis', label: 'Expected Visitors', count: queues.expected_vis.length },
    { id: 'inside_vis', label: 'Inside Now', count: queues.inside_vis.length },
    { id: 'emp_active', label: 'Employees Out/Appr', count: queues.emp_active.length },
    { id: 'mat_waiting', label: 'Material Dispatch', count: queues.mat_waiting.length },
    { id: 'rgp_returns', label: 'RGP Returns', count: queues.rgp_returns.length },
  ];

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
      setError('Live camera QR scanner is not supported on this browser. Use USB scanner, tap a live queue item below, or enter Pass Code.');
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

  const runDirectAction = async (kindVal, passObj, actionName) => {
    setActing(true);
    setActingId(passObj.id);
    setError('');
    try {
      let res = null;
      if (kindVal === 'VISITOR') {
        res = await transitionVisitorPass({
          requestedTenantId: tenantId,
          id: passObj.id,
          action: actionName,
          gateName: selectedGate,
          badgeNo: lookupResult?.pass?.id === passObj.id ? badgeNo : (passObj.badge_no || ''),
          remarks: lookupResult?.pass?.id === passObj.id ? remarks : '',
        });
      } else if (kindVal === 'EMPLOYEE') {
        res = await transitionEmployeePass({
          requestedTenantId: tenantId,
          id: passObj.id,
          action: actionName,
          gateName: selectedGate,
          remarks: lookupResult?.pass?.id === passObj.id ? remarks : '',
        });
      } else {
        res = await transitionMaterialPass({
          requestedTenantId: tenantId,
          id: passObj.id,
          action: actionName,
          gateName: selectedGate,
          remarks: lookupResult?.pass?.id === passObj.id ? remarks : '',
        });
      }
      if (!res?.success) {
        setError(res?.error || 'Action failed.');
        onToast?.(res?.error || 'Action failed.', 'error');
        return;
      }
      if (lookupResult?.pass?.id === passObj.id) {
        setLookupResult((prev) => (prev ? { ...prev, pass: { ...prev.pass, ...res.pass } } : null));
      }
      onToast?.(`${res.pass.pass_code}: ${getStatusMeta(res.pass.status).label}`, 'success');
      onDataChanged?.();
    } catch (err) {
      setError(err?.message || 'Unexpected error.');
    } finally {
      setActing(false);
      setActingId('');
    }
  };

  const kind = lookupResult?.kind;
  const pass = lookupResult?.pass;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className={styles.card} style={{ padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 7 }}>
              <QrCode size={18} color="#0f766e" /> Security Check-In / Out
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
              Scan QR, use USB scanner, or 1-tap from the live gate queues below.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', flex: '1 1 auto', justifyContent: 'flex-end' }}>
            <select className={styles.select} style={{ width: 'auto', minWidth: 140 }} value={selectedGate} onChange={(e) => setSelectedGate(e.target.value)}>
              {gateOptions.map((g) => <option key={g.name} value={g.name}>{g.name}</option>)}
            </select>
            {canAddVisitor && (
              <button type="button" onClick={onQuickWalkIn} style={solidBtn('#4f46e5')}>
                <UserPlus size={14} /> Walk-In
              </button>
            )}
          </div>
        </div>

        <form onSubmit={(e) => { e.preventDefault(); performLookup(); }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            className={styles.input}
            style={{ flex: '1 1 220px', fontWeight: 600 }}
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            placeholder="Scan QR or enter Pass Code (VP / EP / RGP / NRGP)…"
          />
          <button type="submit" disabled={lookingUp} style={solidBtn('#0f766e')}>
            {lookingUp ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />} Lookup
          </button>
          <button type="button" onClick={cameraActive ? stopCamera : startCamera} style={solidBtn(cameraActive ? '#dc2626' : '#334155')}>
            {cameraActive ? <CameraOff size={14} /> : <Camera size={14} />}
            {cameraActive ? 'Stop' : 'QR Cam'}
          </button>
        </form>

        {cameraActive && (
          <div style={{ marginTop: 12, maxWidth: 360, borderRadius: 12, overflow: 'hidden', border: '2px solid #0f766e', background: '#000' }}>
            <video ref={videoRef} playsInline muted style={{ width: '100%', display: 'block' }} />
          </div>
        )}

        {error && (
          <div className={`${styles.badge} ${styles.tone_rose}`} style={{ marginTop: 10, borderRadius: 9, padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'normal' }}>
            <XCircle size={15} /> {error}
          </div>
        )}
      </div>

      {pass && (
        <div className={styles.card} style={{ padding: 16, borderWidth: 2, borderColor: 'var(--accent-color, #4f46e5)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', borderBottom: '1px solid var(--spc-view-border, #e2e8f0)', paddingBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {pass.photo_url && (
                <img src={pass.photo_url} alt="Visitor" style={{ width: 60, height: 60, borderRadius: 10, objectFit: 'cover', border: '1px solid var(--spc-view-border, #cbd5e1)' }} />
              )}
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 800, color: 'var(--accent-color, #4f46e5)', letterSpacing: '0.06em' }}>{kind} PASS</div>
                <div style={{ fontSize: 19, fontWeight: 900 }}>{pass.pass_code}</div>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{kind === 'VISITOR' ? pass.visitor_name : kind === 'EMPLOYEE' ? pass.emp_name : pass.party_name}</div>
              </div>
            </div>
            <StatusBadge status={pass.status} />
          </div>

          <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8, marginTop: 10 }}>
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
                <Info k="Reason" v={pass.reason} />
                <Info k="Expected Out" v={formatISTDateTime(pass.expected_out_at)} />
                <Info k="Expected Return" v={pass.will_return ? formatISTDateTime(pass.expected_return_at) : 'N/A'} />
                <Info k="Approved By" v={pass.approved_by_name || 'Pending'} />
              </>
            )}
            {(kind === 'RGP' || kind === 'NRGP') && (
              <>
                <Info k="Party" v={`${pass.party_name}${pass.party_company ? ` (${pass.party_company})` : ''}`} />
                <Info k="Vehicle / Driver" v={`${pass.vehicle_no || '—'} · ${pass.driver_name || '—'}`} />
                <Info k="Items / Qty" v={`${pass.total_items_count || 0} items · ${pass.total_qty_out || 0}`} />
                {kind === 'RGP' && <Info k="Returned / Due" v={`${pass.total_qty_returned || 0} · ${formatISTDate(pass.expected_return_date)}`} />}
                <Info k="Ref Doc" v={`${pass.reference_doc_type || 'REF'}: ${pass.reference_doc_no || '—'}`} />
                <Info k="Approved By" v={pass.approved_by_name || 'Pending'} />
              </>
            )}
          </div>

          {canEditDesk && (
            <div style={{ marginTop: 12, display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap', paddingTop: 10, borderTop: '1px dashed var(--spc-view-border, #cbd5e1)' }}>
              {kind === 'VISITOR' && canVisitorCheckIn(pass) && (
                <div style={{ flex: '0 1 120px' }}>
                  <label className={styles.fieldLabel}>Badge No.</label>
                  <input className={styles.input} value={badgeNo} onChange={(e) => setBadgeNo(e.target.value)} placeholder="B-12" />
                </div>
              )}
              <div style={{ flex: '1 1 180px' }}>
                <label className={styles.fieldLabel}>Security Remark</label>
                <input className={styles.input} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Optional remark..." />
              </div>
              {kind === 'VISITOR' && canVisitorCheckIn(pass) && (
                <button type="button" disabled={acting} onClick={() => runDirectAction('VISITOR', pass, 'CHECK_IN')} style={solidBtn('#059669')}>
                  <LogIn size={15} /> Check In
                </button>
              )}
              {kind === 'VISITOR' && canVisitorCheckOut(pass) && (
                <button type="button" disabled={acting} onClick={() => runDirectAction('VISITOR', pass, 'CHECK_OUT')} style={solidBtn('#dc2626')}>
                  <LogOut size={15} /> Check Out
                </button>
              )}
              {kind === 'EMPLOYEE' && canEmployeeGoOut(pass) && (
                <button type="button" disabled={acting} onClick={() => runDirectAction('EMPLOYEE', pass, 'GATE_OUT')} style={solidBtn('#ea580c')}>
                  <LogOut size={15} /> Mark OUT
                </button>
              )}
              {kind === 'EMPLOYEE' && canEmployeeReturnIn(pass) && (
                <button type="button" disabled={acting} onClick={() => runDirectAction('EMPLOYEE', pass, 'GATE_IN')} style={solidBtn('#059669')}>
                  <LogIn size={15} /> Mark IN
                </button>
              )}
              {(kind === 'RGP' || kind === 'NRGP') && canMaterialDispatchOut(pass) && (
                <button type="button" disabled={acting} onClick={() => runDirectAction(kind, pass, 'DISPATCH_OUT')} style={solidBtn('#d97706')}>
                  <Package size={15} /> Dispatch OUT
                </button>
              )}
              {kind === 'RGP' && canMaterialRecordReturn(pass) && (
                <button type="button" onClick={() => onOpenRgpReturn?.(pass)} style={solidBtn('#059669')}>
                  <CornerDownLeft size={15} /> Record Return
                </button>
              )}
            </div>
          )}

          {['CHECKED_OUT', 'RETURNED', 'CLOSED', 'CLOSED_EARLY_EXIT'].includes(pass.status) && (
            <div style={{ marginTop: 10, fontSize: 12.5, fontWeight: 700, color: '#059669', display: 'flex', alignItems: 'center', gap: 6 }}>
              <CheckCircle2 size={16} /> Gate cycle completed for this pass.
            </div>
          )}
        </div>
      )}

      <div className={styles.card} style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div className={styles.queueTabs}>
          {queueTabs.map((qt) => (
            <button
              key={qt.id}
              type="button"
              onClick={() => setQueueKey(qt.id)}
              className={`${styles.queuePill} ${queueKey === qt.id ? styles.queuePillActive : ''}`}
            >
              <span>{qt.label}</span>
              <span className={styles.queueCount}>{qt.count}</span>
            </button>
          ))}
        </div>

        {(queues[queueKey] || []).length === 0 ? (
          <div className={styles.emptyBox}>Nothing pending in this gate queue right now.</div>
        ) : (
          <div className={styles.tileGrid}>
            {(queues[queueKey] || []).slice(0, 24).map((row) => {
              const isLate = queueKey === 'emp_active' ? isEmployeePassOverdue(row) : (row.days_overdue || 0) > 0;
              return (
                <div key={row.id} className={`${styles.mobileCard} ${isLate ? styles.mobileCardOverdue : ''}`}>
                  <div className={styles.mobileCardHead}>
                    <div>
                      <div style={{ fontWeight: 900, fontSize: 13 }}>{row.pass_code}</div>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>
                        {queueKey.includes('vis') ? row.visitor_name : queueKey === 'emp_active' ? row.emp_name : row.party_name}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                        {queueKey.includes('vis') && `${row.company_name || row.visitor_type} · Host: ${row.host_name || '—'}`}
                        {queueKey === 'emp_active' && `${row.pass_type} · ${row.department || '—'} · ${row.will_return ? 'Will Return' : 'Early Exit'}`}
                        {(queueKey === 'mat_waiting' || queueKey === 'rgp_returns') && `${row.pass_type} · ${row.total_items_count} items · Veh: ${row.vehicle_no || '—'}`}
                      </div>
                    </div>
                    <StatusBadge status={row.status} labelOverride={isLate ? 'Overdue' : ''} toneOverride={isLate ? 'rose' : ''} />
                  </div>
                  {canEditDesk && (
                    <div className={styles.mobileCardActions}>
                      {queueKey === 'expected_vis' && (
                        <button type="button" disabled={actingId === row.id} onClick={() => runDirectAction('VISITOR', row, 'CHECK_IN')} style={{ ...solidBtn('#059669'), flex: 1 }}>
                          <LogIn size={14} /> Check In
                        </button>
                      )}
                      {queueKey === 'inside_vis' && (
                        <button type="button" disabled={actingId === row.id} onClick={() => runDirectAction('VISITOR', row, 'CHECK_OUT')} style={{ ...solidBtn('#dc2626'), flex: 1 }}>
                          <LogOut size={14} /> Check Out
                        </button>
                      )}
                      {queueKey === 'emp_active' && canEmployeeGoOut(row) && (
                        <button type="button" disabled={actingId === row.id} onClick={() => runDirectAction('EMPLOYEE', row, 'GATE_OUT')} style={{ ...solidBtn('#ea580c'), flex: 1 }}>
                          <LogOut size={14} /> Mark OUT
                        </button>
                      )}
                      {queueKey === 'emp_active' && canEmployeeReturnIn(row) && (
                        <button type="button" disabled={actingId === row.id} onClick={() => runDirectAction('EMPLOYEE', row, 'GATE_IN')} style={{ ...solidBtn('#059669'), flex: 1 }}>
                          <LogIn size={14} /> Mark IN
                        </button>
                      )}
                      {queueKey === 'mat_waiting' && (
                        <button type="button" disabled={actingId === row.id} onClick={() => runDirectAction(row.pass_type, row, 'DISPATCH_OUT')} style={{ ...solidBtn('#d97706'), flex: 1 }}>
                          <Package size={14} /> Dispatch OUT
                        </button>
                      )}
                      {queueKey === 'rgp_returns' && (
                        <button type="button" onClick={() => onOpenRgpReturn?.(row)} style={{ ...solidBtn('#059669'), flex: 1 }}>
                          <CornerDownLeft size={14} /> Record Return
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function Info({ k, v }) {
  return (
    <div className={styles.mobileCardField}>
      <span className={styles.mobileCardFieldLabel}>{k}</span>
      <span className={styles.mobileCardFieldVal}>{v || '—'}</span>
    </div>
  );
}

const solidBtn = (bg) => ({
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5,
  minHeight: 38, padding: '7px 13px', borderRadius: 9, border: 'none',
  background: bg, color: '#fff', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
});
