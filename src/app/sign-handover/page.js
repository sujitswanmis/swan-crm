/* eslint-disable @next/next/no-img-element */
'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Camera, CheckCircle2, Clock, Printer, Save, ShieldCheck, AlertTriangle } from 'lucide-react';
import SignaturePadBox from '@/components/ComplianceAssets/SignaturePadBox';
import { formatINR, formatISTDate, formatISTDateTime } from '@/lib/complianceAssets';

function compressImageToDataUrl(file, maxWidth = 1100) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function PublicHandoverSignContent() {
  const searchParams = useSearchParams();
  const token = searchParams?.get('t') || '';

  const [loading, setLoading] = useState(Boolean(token));
  const [errorMsg, setErrorMsg] = useState(token ? '' : 'Signing token missing. Please scan a valid handover QR code.');
  const [receipt, setReceipt] = useState(null);
  const [issuerDraft, setIssuerDraft] = useState('');
  const [employeeDraft, setEmployeeDraft] = useState('');
  const [photoDraft, setPhotoDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const loadReceipt = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch(`/api/public/handover-sign?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!data?.success) {
        setErrorMsg(data?.error || 'Signing link is invalid or expired.');
        setReceipt(null);
      } else {
        setErrorMsg('');
        setReceipt(data);
      }
    } catch {
      setErrorMsg('Network error loading handover receipt.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return undefined;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/public/handover-sign?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
        const data = await res.json();
        if (!active) return;
        if (!data?.success) {
          setErrorMsg(data?.error || 'Signing link is invalid or expired.');
          setReceipt(null);
        } else {
          setErrorMsg('');
          setReceipt(data);
        }
      } catch {
        if (active) setErrorMsg('Network error loading handover receipt.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [token]);

  const handlePhotoSelect = async (file) => {
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setPhotoDraft(compressed);
    } catch (err) {
      setToast({ type: 'error', msg: err?.message || 'Could not process image.' });
    }
  };

  const handleSave = async () => {
    if (!issuerDraft && !employeeDraft && !photoDraft) {
      setToast({ type: 'error', msg: 'Please draw at least one signature or upload condition photo.' });
      return;
    }
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch('/api/public/handover-sign', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token,
          issuerDataUrl: issuerDraft,
          employeeDataUrl: employeeDraft,
          photoDataUrl: photoDraft,
          issuerName: receipt?.meta?.issuerName || 'Admin / IT',
          employeeName: receipt?.empName || 'Employee',
        }),
      });
      const data = await res.json();
      if (data?.success) {
        setReceipt((prev) => (prev ? { ...prev, linkLocked: true, meta: data.meta || {}, urls: data.urls || {} } : prev));
        setIssuerDraft('');
        setEmployeeDraft('');
        setPhotoDraft('');
        setToast({ type: 'success', msg: 'Digital signatures & condition proof saved and link locked!' });
        await loadReceipt();
      } else {
        setToast({ type: 'error', msg: data?.error || 'Could not save signature.' });
        if (data?.linkLocked) await loadReceipt();
      }
    } catch {
      setToast({ type: 'error', msg: 'Network error while saving signature.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f1f5f9', padding: 20, fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ background: '#fff', padding: '28px 36px', borderRadius: 16, boxShadow: '0 10px 30px rgba(15,23,42,0.08)', textAlign: 'center', maxWidth: 420 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#0f172a' }}>Loading Handover Receipt...</div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 6 }}>Verifying temporary signing token</div>
        </div>
      </div>
    );
  }

  if (errorMsg || !receipt) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', padding: 20, fontFamily: 'system-ui, sans-serif' }}>
        <div style={{ background: '#fff', padding: 28, borderRadius: 16, border: '1px solid #fecaca', boxShadow: '0 12px 32px rgba(15,23,42,0.08)', textAlign: 'center', maxWidth: 440 }}>
          <AlertTriangle size={34} color="#dc2626" style={{ margin: '0 auto 10px' }} />
          <h2 style={{ margin: '0 0 8px', fontSize: 17, fontWeight: 800, color: '#991b1b' }}>Temporary Signing Link Unavailable</h2>
          <p style={{ margin: 0, fontSize: 13, color: '#475569', lineHeight: 1.5 }}>{errorMsg}</p>
        </div>
      </div>
    );
  }

  const assets = receipt.assets || [];
  const urls = receipt.urls || {};
  const meta = receipt.meta || {};
  const isReturnMode = receipt.receiptMode === 'return';
  const linkLocked = Boolean(receipt.linkLocked);
  const activePhotoSrc = photoDraft || urls.photoUrl;

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', padding: '16px 12px 40px', fontFamily: 'system-ui, -apple-system, sans-serif', color: '#0f172a' }}>
      <div style={{ maxWidth: 780, margin: '0 auto', background: '#fff', borderRadius: 16, boxShadow: '0 14px 40px rgba(15,23,42,0.1)', overflow: 'hidden' }}>
        <div style={{ padding: '16px 20px', background: isReturnMode ? 'linear-gradient(135deg, #b45309, #92400e)' : 'linear-gradient(135deg, #0f766e, #115e59)', color: '#fff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11, fontWeight: 700, opacity: 0.9, letterSpacing: '0.05em' }}>
              <ShieldCheck size={14} /> {String(receipt.companyName || 'SPC Workspace').toUpperCase()} · {isReturnMode ? 'NO-LOGIN RETURN CLEARANCE PORTAL' : 'NO-LOGIN HANDOVER PORTAL'}
            </div>
            <h1 style={{ margin: '4px 0 0', fontSize: 17, fontWeight: 800 }}>
              {isReturnMode ? 'Digital Asset Return & Clearance Receipt' : 'Digital Asset Handover Receipt'} ({assets.length === 1 ? assets[0].asset_tag : `${assets.length} Items`})
            </h1>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 10px', borderRadius: 99, background: 'rgba(255,255,255,0.18)', fontSize: 11, fontWeight: 700 }}>
              <Clock size={12} /> Valid till {formatISTDateTime(receipt.expiresAt)}
            </span>
            <button
              type="button"
              onClick={() => window.print()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px', borderRadius: 8, border: 'none', background: '#fff', color: '#0f766e', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}
            >
              <Printer size={13} /> Print
            </button>
          </div>
        </div>

        <div style={{ padding: '16px 18px' }}>
          {toast && (
            <div style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 10, background: toast.type === 'error' ? '#fef2f2' : '#ecfdf5', border: `1px solid ${toast.type === 'error' ? '#fecaca' : '#86efac'}`, color: toast.type === 'error' ? '#991b1b' : '#166534', fontSize: 12, fontWeight: 700 }}>
              {toast.msg}
            </div>
          )}

          {linkLocked && (
            <div style={{ marginBottom: 14, padding: '11px 14px', borderRadius: 10, background: '#ecfdf5', border: '1px solid #86efac', color: '#14532d', display: 'flex', alignItems: 'flex-start', gap: 9, fontSize: 12, lineHeight: 1.45 }}>
              <CheckCircle2 size={17} color="#16a34a" style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <strong>Signature Submitted &amp; Link Locked (Single-Use):</strong>{' '}
                Yeh temporary signing link pehle hi submit ho chuka hai, isliye reset / re-sign ab locked hai. Agar sign me koi change karwana ho to Admin / IT se naya link mangwayein. Aap upar <strong>Print</strong> button se receipt download kar sakte hain.
              </div>
            </div>
          )}

          {/* Employee Summary */}
          <div style={{ padding: 12, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#0f172a' }}>
              {isReturnMode ? 'Returning Employee' : 'Employee'}: {receipt.empName} {receipt.empCode ? `(Emp ID: ${receipt.empCode})` : ''}
            </div>
            <div style={{ fontSize: 11, color: '#475569', marginTop: 2 }}>
              Branch: {assets[0]?.branch_name || 'Head Office'} · {isReturnMode ? `Status: ${assets[0]?.status || 'RETURNED'}` : `Issued: ${assets[0]?.assigned_at ? formatISTDateTime(assets[0].assigned_at) : '—'}`}
            </div>
          </div>

          {/* Assets Table */}
          <div style={{ overflowX: 'auto', marginBottom: 16 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <thead>
                <tr>
                  <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f1f5f9', textAlign: 'left' }}>Tag &amp; Asset</th>
                  <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f1f5f9', textAlign: 'left' }}>Serial / IMEI / Specs</th>
                  <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f1f5f9', textAlign: 'left' }}>Accessories &amp; Value</th>
                  <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f1f5f9', textAlign: 'left' }}>{isReturnMode ? 'Clearance' : 'Ack'}</th>
                </tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.id}>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px', fontWeight: 700 }}>
                      {a.asset_tag} · {a.asset_name}
                      <div style={{ fontSize: 10, fontWeight: 500, color: '#64748b' }}>{a.asset_category}{a.brand_model ? ` · ${a.brand_model}` : ''}</div>
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px' }}>
                      {a.serial_or_imei || a.registration_no || '—'}
                      {a.custom_fields_json && Object.keys(a.custom_fields_json).length > 0 && (
                        <div style={{ fontSize: 10, color: '#334155', marginTop: 2 }}>
                          {Object.entries(a.custom_fields_json).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px' }}>
                      {Array.isArray(a.accessories_json) && a.accessories_json.length > 0 ? a.accessories_json.join(', ') : 'Standard'}
                      <div style={{ fontSize: 10, color: '#475569' }}>{formatINR(a.purchase_cost)}</div>
                    </td>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px', fontSize: 11, fontWeight: 700, color: isReturnMode ? (urls.employeeUrl ? '#15803d' : '#b45309') : (a.acknowledged_at || urls.employeeUrl ? '#15803d' : '#b45309') }}>
                      {isReturnMode ? (urls.employeeUrl ? 'Return Signed' : 'Pending Sign') : (a.acknowledged_at ? `Signed ${formatISTDate(a.acknowledged_at)}` : urls.employeeUrl ? 'Signed' : 'Pending')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Signature Pads (Landscape supported) */}
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 12, fontWeight: 800, marginBottom: 4 }}>Digital Signatures &amp; Condition Proof</div>
            <div style={{ fontSize: 11, color: '#475569', marginBottom: 10 }}>
              {linkLocked
                ? 'Signed receipt permanently locked for this link.'
                : <>Phone par aaram se sign karne ke liye har box par <strong>Landscape Sign</strong> button tap karein.</>}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
              <SignaturePadBox
                key={`pub_issuer:${receipt.receiptMode || 'handover'}:${urls.issuerUrl || 'none'}`}
                label={isReturnMode ? 'Received By (Admin / IT)' : 'Issued By (Admin / IT)'}
                existingUrl={urls.issuerUrl}
                signedByName={meta.issuerName || ''}
                signedAtLabel={meta.issuerSignedAt ? formatISTDateTime(meta.issuerSignedAt) : ''}
                disabled={linkLocked || !receipt.allowIssuerSign}
                onChange={setIssuerDraft}
              />
              <SignaturePadBox
                key={`pub_emp:${receipt.receiptMode || 'handover'}:${urls.employeeUrl || 'none'}`}
                label={`${isReturnMode ? 'Returned By Employee' : 'Employee Signature'} (${receipt.empName})`}
                existingUrl={urls.employeeUrl}
                signedByName={meta.employeeName || ''}
                signedAtLabel={meta.employeeSignedAt ? formatISTDateTime(meta.employeeSignedAt) : ''}
                disabled={linkLocked}
                onChange={setEmployeeDraft}
              />
            </div>
          </div>

          {/* Condition Photo + Submit (Hidden once single-use link is submitted & locked) */}
          {!linkLocked && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: 12, borderRadius: 10, border: '1px dashed #cbd5e1', background: '#f8fafc', marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 8, background: '#fff', border: '1px solid #cbd5e1', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                <Camera size={14} /> {activePhotoSrc ? 'Retake Condition Photo' : 'Capture / Upload Condition Photo'}
                <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => handlePhotoSelect(e.target.files?.[0])} />
              </label>
              {activePhotoSrc && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#15803d', fontWeight: 700 }}>
                  <CheckCircle2 size={13} /> Photo Ready
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={saving || (!issuerDraft && !employeeDraft && !photoDraft)}
              onClick={handleSave}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '9px 18px',
                borderRadius: 9,
                border: 'none',
                background: '#0f766e',
                color: '#fff',
                fontSize: 13,
                fontWeight: 800,
                cursor: 'pointer',
                opacity: saving || (!issuerDraft && !employeeDraft && !photoDraft) ? 0.5 : 1,
              }}
            >
              <Save size={14} /> {saving ? 'Saving...' : isReturnMode ? 'Submit Return Signature' : 'Submit Signature & Ack'}
            </button>
          </div>
          )}

          {activePhotoSrc && (
            <div style={{ padding: 10, borderRadius: 10, border: '1px solid #e2e8f0', background: '#f8fafc' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 6 }}>
                {isReturnMode ? 'RETURN CONDITION PHOTO' : 'HANDOVER CONDITION PHOTO'}
              </div>
              <img src={activePhotoSrc} alt="Handover Condition" style={{ maxHeight: 200, borderRadius: 8, border: '1px solid #cbd5e1' }} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PublicHandoverSignPage() {
  return (
    <Suspense fallback={<div style={{ padding: 40, textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>Loading signing portal...</div>}>
      <PublicHandoverSignContent />
    </Suspense>
  );
}
