/* eslint-disable @next/next/no-img-element */
'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Camera, CheckCircle2, Clock, Printer, Save, ShieldCheck, AlertTriangle } from 'lucide-react';
import SignaturePadBox from '@/components/ComplianceAssets/SignaturePadBox';
import { formatINR, formatISTDate, formatISTDateTime } from '@/lib/complianceAssets';
import { formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';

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
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4 md:p-5 font-sans">
        <div className="bg-white border border-solid border-slate-200 px-5 py-6 md:px-10 md:py-8 rounded-2xl shadow-lg text-center w-full max-w-[420px]">
          <div className="text-[15px] font-bold text-slate-900">Loading Handover Receipt...</div>
          <div className="text-xs text-slate-500 mt-1.5">Verifying temporary signing token</div>
        </div>
      </div>
    );
  }

  if (errorMsg || !receipt) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4 md:p-5 font-sans">
        <div className="bg-white p-5 md:p-8 rounded-2xl border border-solid border-red-200 shadow-lg text-center w-full max-w-[440px]">
          <span className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 inline-flex items-center justify-center mb-3">
            <AlertTriangle size={26} />
          </span>
          <h2 className="m-0 mb-2 text-[15px] md:text-[17px] font-extrabold text-red-900">Temporary Signing Link Unavailable</h2>
          <p className="m-0 text-[13px] text-slate-600 leading-relaxed">{errorMsg}</p>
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
    <div className="min-h-screen bg-slate-50 px-2.5 pt-3 pb-8 md:px-3 md:pt-6 md:pb-12 font-sans text-slate-900">
      <div className="max-w-[800px] mx-auto bg-white border border-solid border-slate-200 rounded-2xl shadow-xl overflow-hidden">
        <div
          className={`px-4 py-3.5 md:px-6 md:py-5 text-white flex justify-between items-center flex-wrap gap-2.5 md:gap-3 ${
            isReturnMode ? 'bg-gradient-to-br from-amber-700 to-amber-900' : 'bg-gradient-to-br from-teal-700 to-teal-900'
          }`}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold opacity-90 tracking-wider uppercase">
              <ShieldCheck size={14} className="shrink-0" /> {String(receipt.companyName || 'SPC Workspace').toUpperCase()} · {isReturnMode ? 'NO-LOGIN RETURN CLEARANCE PORTAL' : 'NO-LOGIN HANDOVER PORTAL'}
            </div>
            <h1 className="m-0 mt-1.5 text-[15px] md:text-lg font-extrabold tracking-tight leading-snug">
              {isReturnMode ? 'Digital Asset Return & Clearance Receipt' : 'Digital Asset Handover Receipt'} ({assets.length === 1 ? assets[0].asset_tag : `${assets.length} Items`})
            </h1>
          </div>
          <div className="flex items-center gap-2 flex-wrap w-full md:w-auto justify-between md:justify-end">
            <span className="inline-flex items-center gap-1.5 px-2.5 md:px-3 py-1 rounded-full bg-white/15 backdrop-blur-sm text-[11px] font-semibold tabular-nums">
              <Clock size={12} className="shrink-0" /> Valid till {formatISTDateTime(receipt.expiresAt)}
            </span>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border-0 bg-white hover:bg-slate-50 text-teal-800 text-xs font-bold cursor-pointer shadow-sm transition-colors shrink-0"
            >
              <Printer size={13} /> Print
            </button>
          </div>
        </div>

        <div className="p-3.5 md:p-6">
          {toast && (
            <div
              className={`mb-4 px-4 py-3 rounded-xl border border-solid text-xs font-semibold ${
                toast.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {toast.msg}
            </div>
          )}

          {linkLocked && (
            <div className="mb-4 px-4 py-3 rounded-xl bg-emerald-50 border border-solid border-emerald-200 text-emerald-900 flex items-start gap-2.5 text-xs leading-relaxed">
              <CheckCircle2 size={17} className="shrink-0 mt-0.5 text-emerald-600" />
              <div>
                <strong>Signature Submitted &amp; Link Locked (Single-Use):</strong>{' '}
                Yeh temporary signing link pehle hi submit ho chuka hai, isliye reset / re-sign ab locked hai. Agar sign me koi change karwana ho to Admin / IT se naya link mangwayein. Aap upar <strong>Print</strong> button se receipt download kar sakte hain.
              </div>
            </div>
          )}

          {/* Employee Summary */}
          <div className="p-3 md:p-4 rounded-xl bg-slate-50 border border-solid border-slate-200 mb-4">
            <div className="text-[13px] md:text-sm font-bold text-slate-900">
              {isReturnMode ? 'Returning Employee' : 'Employee'}: {receipt.empName} {receipt.empCode ? `(Emp ID: ${receipt.empCode})` : ''}
            </div>
            <div className="text-xs text-slate-500 mt-1 tabular-nums">
              Branch: <span title={assets[0]?.branch_name ? (formatBranchTooltip(assets[0].branch_name) || undefined) : undefined}>{assets[0]?.branch_name ? formatBranchStandard(assets[0].branch_name) : 'Head Office'}</span> · {isReturnMode ? `Status: ${assets[0]?.status || 'RETURNED'}` : `Issued: ${assets[0]?.assigned_at ? formatISTDateTime(assets[0].assigned_at) : '—'}`}
            </div>
          </div>

          {/* Assets Table */}
          <div className="overflow-x-auto mb-5 rounded-xl border border-solid border-slate-200">
            <table className="w-full min-w-[520px] md:min-w-0 border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-0 border-b border-solid border-slate-200">
                  <th className="px-3 py-2.5 text-left">Tag &amp; Asset</th>
                  <th className="px-3 py-2.5 text-left">Serial / IMEI / Specs</th>
                  <th className="px-3 py-2.5 text-left">Accessories &amp; Value</th>
                  <th className="px-3 py-2.5 text-left">{isReturnMode ? 'Clearance' : 'Ack'}</th>
                </tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.id} className="border-0 border-b border-solid border-slate-100 last:border-b-0">
                    <td className="px-3 py-2.5 font-semibold text-slate-900">
                      <span className="font-mono text-indigo-600">{a.asset_tag}</span> · {a.asset_name}
                      <div className="text-[11px] font-normal text-slate-500 mt-0.5">{a.asset_category}{a.brand_model ? ` · ${a.brand_model}` : ''}</div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-700">
                      {a.serial_or_imei || a.registration_no || '—'}
                      {a.custom_fields_json && Object.keys(a.custom_fields_json).length > 0 && (
                        <div className="font-sans text-[10px] text-slate-500 mt-0.5">
                          {Object.entries(a.custom_fields_json).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {Array.isArray(a.accessories_json) && a.accessories_json.length > 0 ? a.accessories_json.join(', ') : 'Standard'}
                      <div className="text-[11px] text-slate-500 tabular-nums mt-0.5">{formatINR(a.purchase_cost)}</div>
                    </td>
                    <td
                      className={`px-3 py-2.5 text-[11px] font-bold ${
                        (isReturnMode ? urls.employeeUrl : (a.acknowledged_at || urls.employeeUrl)) ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {isReturnMode ? (urls.employeeUrl ? 'Return Signed' : 'Pending Sign') : (a.acknowledged_at ? `Signed ${formatISTDate(a.acknowledged_at)}` : urls.employeeUrl ? 'Signed' : 'Pending')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Signature Pads (Landscape supported) */}
          <div className="mb-4">
            <div className="text-sm font-bold text-slate-900 mb-1">Digital Signatures &amp; Condition Proof</div>
            <div className="text-xs text-slate-500 mb-3">
              {linkLocked
                ? 'Signed receipt permanently locked for this link.'
                : <>Phone par aaram se sign karne ke liye har box par <strong>Landscape Sign</strong> button tap karein.</>}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-3 md:gap-3.5">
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
          <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center items-stretch gap-3 p-3 md:p-3.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 mb-4">
            <div className="flex items-center gap-2.5 flex-wrap w-full sm:w-auto">
              <label className="inline-flex justify-center w-full sm:w-auto items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-solid border-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition-colors">
                <Camera size={14} className="shrink-0" /> {activePhotoSrc ? 'Retake Condition Photo' : 'Capture / Upload Condition Photo'}
                <input type="file" accept="image/*" capture="environment" className="hidden border-0" onChange={(e) => handlePhotoSelect(e.target.files?.[0])} />
              </label>
              {activePhotoSrc && (
                <span className="inline-flex items-center gap-1 text-xs text-emerald-700 font-semibold">
                  <CheckCircle2 size={13} /> Photo Ready
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={saving || (!issuerDraft && !employeeDraft && !photoDraft)}
              onClick={handleSave}
              className={`inline-flex justify-center w-full sm:w-auto items-center gap-1.5 px-5 py-2.5 rounded-xl border-0 bg-teal-700 hover:bg-teal-800 text-white text-[13px] font-bold cursor-pointer shadow-sm transition-colors ${
                saving || (!issuerDraft && !employeeDraft && !photoDraft) ? 'opacity-50' : 'opacity-100'
              }`}
            >
              <Save size={14} /> {saving ? 'Saving...' : isReturnMode ? 'Submit Return Signature' : 'Submit Signature & Ack'}
            </button>
          </div>
          )}

          {activePhotoSrc && (
            <div className="p-3 md:p-3.5 rounded-xl border border-solid border-slate-200 bg-slate-50">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                {isReturnMode ? 'RETURN CONDITION PHOTO' : 'HANDOVER CONDITION PHOTO'}
              </div>
              <img src={activePhotoSrc} alt="Handover Condition" className="max-w-full max-h-[220px] h-auto rounded-xl border border-solid border-slate-200" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function PublicHandoverSignPage() {
  return (
    <Suspense fallback={<div className="p-10 text-center font-sans">Loading signing portal...</div>}>
      <PublicHandoverSignContent />
    </Suspense>
  );
}
