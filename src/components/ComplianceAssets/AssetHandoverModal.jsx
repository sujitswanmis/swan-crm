/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Camera, CheckCircle2, PenTool, Printer, Save, X } from 'lucide-react';
import { formatINR, formatISTDate, formatISTDateTime } from '@/lib/complianceAssets';
import {
  getAssetHandoverSignatureUrls,
  saveAssetDigitalSignatures,
} from '@/app/actions/complianceAssets';
import SignaturePadBox from './SignaturePadBox';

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

export default function AssetHandoverModal({
  asset = null,
  holderGroup = null,
  tenantId = null,
  canIssuerSign = false,
  autoOpenSign = false,
  onSigned = null,
  onToast = null,
  onClose,
}) {
  const printRef = useRef(null);
  const isMulti = Boolean(holderGroup && Array.isArray(holderGroup.assets));

  const targetAssetIds = useMemo(() => {
    if (isMulti) return (holderGroup?.assets || []).map((a) => a.id).filter(Boolean);
    return asset?.id ? [asset.id] : [];
  }, [isMulti, holderGroup, asset]);

  const targetIdsKey = targetAssetIds.join(',');

  const [showSignPanel, setShowSignPanel] = useState(Boolean(autoOpenSign));
  const [savingSigs, setSavingSigs] = useState(false);
  const [sigMeta, setSigMeta] = useState({});
  const [sigUrls, setSigUrls] = useState({ issuerUrl: '', employeeUrl: '', photoUrl: '' });

  const [issuerDraft, setIssuerDraft] = useState('');
  const [employeeDraft, setEmployeeDraft] = useState('');
  const [photoDraft, setPhotoDraft] = useState('');

  useEffect(() => {
    if (!targetIdsKey) return undefined;
    let active = true;
    (async () => {
      try {
        const res = await getAssetHandoverSignatureUrls({ assetIds: targetAssetIds, requestedTenantId: tenantId });
        if (!active || !res?.success) return;
        setSigMeta(res.meta || {});
        setSigUrls(res.urls || { issuerUrl: '', employeeUrl: '', photoUrl: '' });
      } catch {}
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetIdsKey, tenantId]);

  if (!asset && !holderGroup) return null;

  const titleText = isMulti
    ? `Consolidated Handover Receipt · ${holderGroup.emp_code ? `Emp ${holderGroup.emp_code} · ` : ''}${holderGroup.emp_name} (${holderGroup.assets.length} Items)`
    : `Asset QR Tag & Handover Receipt · ${asset.asset_tag}`;

  const escapeHtml = (val) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const handlePrint = () => {
    const html = printRef.current?.innerHTML;
    if (!html) return;
    const win = window.open('', '_blank', 'width=920,height=740');
    if (!win) {
      window.print();
      return;
    }
    win.document.write(`<!doctype html>
<html>
<head>
  <title>${escapeHtml(titleText)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; margin: 20px; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 10px; font-size: 12px; text-align: left; }
    th { background: #f1f5f9; }
    img { max-width: 100%; }
  </style>
</head>
<body>${html}</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => win.print(), 450);
  };

  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const singleQrValue = asset
    ? `${baseOrigin}/compliance-assets/asset_custody?signAsset=${encodeURIComponent(asset.asset_tag)}`
    : '';
  const groupQrValue = isMulti
    ? `${baseOrigin}/compliance-assets/asset_custody?signEmp=${encodeURIComponent(holderGroup.emp_code || holderGroup.emp_name || '')}`
    : '';

  const handlePhotoSelect = async (file) => {
    if (!file) return;
    try {
      const compressed = await compressImageToDataUrl(file);
      setPhotoDraft(compressed);
    } catch (err) {
      onToast?.(err?.message || 'Could not process photo.', 'error');
    }
  };

  const handleSaveSignatures = async () => {
    if (!issuerDraft && !employeeDraft && !photoDraft) {
      onToast?.('Draw Issuer/Employee signature or upload condition photo first.', 'error');
      return;
    }
    setSavingSigs(true);
    try {
      const res = await saveAssetDigitalSignatures({
        assetIds: targetAssetIds,
        issuerDataUrl: issuerDraft,
        employeeDataUrl: employeeDraft,
        photoDataUrl: photoDraft,
        employeeName: isMulti ? holderGroup.emp_name : (asset?.assigned_emp_name || ''),
        requestedTenantId: tenantId,
      });
      if (res.success) {
        setSigMeta(res.meta || {});
        setSigUrls(res.urls || { issuerUrl: '', employeeUrl: '', photoUrl: '' });
        setIssuerDraft('');
        setEmployeeDraft('');
        setPhotoDraft('');
        setShowSignPanel(false);
        onToast?.('Digital handover signature & proof saved!', 'success');
        if (onSigned) await onSigned();
      } else {
        onToast?.(res.error || 'Could not save signature.', 'error');
      }
    } finally {
      setSavingSigs(false);
    }
  };

  const accessories = asset && Array.isArray(asset.accessories_json) ? asset.accessories_json : [];
  const activePhotoSrc = photoDraft || sigUrls.photoUrl;

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.65)', zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', color: '#0f172a', borderRadius: 14, width: '100%', maxWidth: isMulti ? 880 : 760, maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 24px 60px rgba(0,0,0,0.3)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '12px 18px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', borderRadius: '14px 14px 0 0' }}>
          <strong style={{ fontSize: 14 }}>{titleText}</strong>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setShowSignPanel((s) => !s)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '7px 13px',
                borderRadius: 8,
                border: showSignPanel ? '1px solid #4f46e5' : '1px solid #0f766e',
                background: showSignPanel ? '#eef2ff' : '#f0fdfa',
                color: showSignPanel ? '#3730a3' : '#0f766e',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <PenTool size={14} /> {showSignPanel ? 'Hide Sign Pad' : 'Digital Sign / Photo'}
            </button>
            <button type="button" onClick={handlePrint} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 14px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              <Printer size={14} /> {isMulti ? 'Print Consolidated Receipt' : 'Print QR / Handover Receipt'}
            </button>
            <button type="button" onClick={onClose} style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, padding: '6px 8px', cursor: 'pointer' }}>
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Interactive QR-Scan & On-Screen Digital Signature Capture Drawer */}
        {showSignPanel && (
          <div style={{ padding: '16px 24px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>
                  Digital Handover Signature &amp; Condition Proof
                </div>
                <div style={{ fontSize: 11, color: '#475569' }}>
                  Phone camera se QR scan karke ya yahi screen par ungli / mouse se Issued By aur Employee sign save karein.
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, marginBottom: 12 }}>
              <SignaturePadBox
                key={`issuer:${targetIdsKey}:${sigUrls.issuerUrl || 'none'}`}
                label="Issued By (Admin / IT)"
                existingUrl={sigUrls.issuerUrl}
                signedByName={sigMeta.issuerName || ''}
                signedAtLabel={sigMeta.issuerSignedAt ? formatISTDateTime(sigMeta.issuerSignedAt) : ''}
                disabled={!canIssuerSign}
                onChange={setIssuerDraft}
              />
              <SignaturePadBox
                key={`emp:${targetIdsKey}:${sigUrls.employeeUrl || 'none'}`}
                label={`Employee Signature${isMulti ? ` (${holderGroup.emp_name})` : asset?.assigned_emp_name ? ` (${asset.assigned_emp_name})` : ''}`}
                existingUrl={sigUrls.employeeUrl}
                signedByName={sigMeta.employeeName || ''}
                signedAtLabel={sigMeta.employeeSignedAt ? formatISTDateTime(sigMeta.employeeSignedAt) : ''}
                disabled={false}
                onChange={setEmployeeDraft}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '10px 12px', borderRadius: 10, border: '1px dashed #cbd5e1', background: '#fff' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, background: '#f1f5f9', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  <Camera size={14} /> {activePhotoSrc ? 'Retake / Replace Condition Photo' : 'Capture / Upload Condition Photo'}
                  <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => handlePhotoSelect(e.target.files?.[0])} />
                </label>
                {activePhotoSrc && (
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, color: '#15803d', fontWeight: 700 }}>
                    <CheckCircle2 size={13} /> Photo attached
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={savingSigs || (!issuerDraft && !employeeDraft && !photoDraft)}
                onClick={handleSaveSignatures}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 16px',
                  borderRadius: 8,
                  border: 'none',
                  background: '#0f766e',
                  color: '#fff',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  opacity: savingSigs || (!issuerDraft && !employeeDraft && !photoDraft) ? 0.5 : 1,
                }}
              >
                <Save size={14} /> {savingSigs ? 'Saving Signatures...' : 'Save Signatures & Proof'}
              </button>
            </div>
          </div>
        )}

        <div ref={printRef} style={{ padding: 24 }}>
          {isMulti ? (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, border: '1.5px solid #cbd5e1', borderRadius: 10, padding: 14, marginBottom: 18 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', letterSpacing: '0.06em' }}>CONSOLIDATED EMPLOYEE ASSET CUSTODY RECEIPT</div>
                  <div style={{ fontSize: 20, fontWeight: 900, color: '#0f172a', marginTop: 2 }}>
                    {holderGroup.emp_name} {holderGroup.emp_code ? `(${holderGroup.emp_code})` : ''}
                  </div>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 3 }}>
                    Department: <strong>{holderGroup.department || 'General'}</strong> · Branch: <strong>{holderGroup.branch_name || 'Head Office'}</strong>
                  </div>
                  <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>
                    Total Assets Issued: <strong>{holderGroup.assets.length}</strong> · Total Value: <strong>{formatINR(holderGroup.totalValue)}</strong>
                  </div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ padding: 8, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8 }}>
                    <QRCodeSVG value={groupQrValue} size={90} level="M" />
                  </div>
                  <div style={{ fontSize: 9, color: '#64748b', marginTop: 3 }}>Scan to Sign</div>
                </div>
              </div>

              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead>
                  <tr>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f8fafc' }}>#</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f8fafc' }}>Asset Tag &amp; Name</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f8fafc' }}>Category / Serial / SIM</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f8fafc' }}>Accessories</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f8fafc' }}>Issued (IST) / Ack</th>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 9px', background: '#f8fafc', textAlign: 'right' }}>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {holderGroup.assets.map((a, idx) => (
                    <tr key={a.id}>
                      <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px' }}>{idx + 1}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px', fontWeight: 700 }}>{a.asset_tag} · {a.asset_name}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px' }}>
                        {a.asset_category}<br />
                        <span style={{ color: '#475569' }}>{a.serial_or_imei || a.registration_no || '—'}</span>
                        {a.custom_fields_json && Object.keys(a.custom_fields_json).length > 0 && (
                          <div style={{ fontSize: 10, color: '#334155', marginTop: 2 }}>
                            {Object.entries(a.custom_fields_json).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px' }}>{Array.isArray(a.accessories_json) && a.accessories_json.length > 0 ? a.accessories_json.join(', ') : 'Standard'}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px' }}>{formatISTDateTime(a.assigned_at)}<br />{a.acknowledged_at ? `Ack: ${formatISTDate(a.acknowledged_at)}` : 'Ack Pending'}</td>
                      <td style={{ border: '1px solid #cbd5e1', padding: '7px 9px', textAlign: 'right' }}>{formatINR(a.current_value ?? a.purchase_cost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, border: '1.5px dashed #334155', borderRadius: 10, padding: 14, marginBottom: 20 }}>
                <div>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', letterSpacing: '0.06em' }}>COMPANY ASSET STICKER</div>
                  <div style={{ fontSize: 22, fontWeight: 900, color: '#0f172a', marginTop: 2 }}>{asset.asset_tag}</div>
                  <div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{asset.asset_name}</div>
                  <div style={{ fontSize: 11, color: '#475569', marginTop: 4 }}>
                    {asset.asset_category} · {asset.brand_model || '—'} · S/N: {asset.serial_or_imei || asset.registration_no || '—'}
                  </div>
                  <div style={{ fontSize: 11, color: '#475569' }}>Branch: {asset.branch_name}</div>
                </div>
                <div style={{ textAlign: 'center' }}>
                  <div style={{ padding: 8, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8 }}>
                    <QRCodeSVG value={singleQrValue} size={96} level="M" />
                  </div>
                  <div style={{ fontSize: 9, color: '#64748b', marginTop: 3 }}>Scan to Sign</div>
                </div>
              </div>

              <h3 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 800 }}>ASSET CUSTODY &amp; HANDOVER RECEIPT</h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <tbody>
                  <tr>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', width: '25%', background: '#f8fafc' }}>Asset Tag</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 10px', fontWeight: 700 }}>{asset.asset_tag}</td>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', width: '25%', background: '#f8fafc' }}>Status / Condition</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 10px' }}>{asset.status} ({asset.condition_grade})</td>
                  </tr>
                  <tr>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', background: '#f8fafc' }}>Asset Name</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 10px' }}>{asset.asset_name}</td>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', background: '#f8fafc' }}>Serial / IMEI / Reg</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 10px' }}>{asset.serial_or_imei || asset.registration_no || '—'}</td>
                  </tr>
                  <tr>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', background: '#f8fafc' }}>Assigned Employee</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 10px', fontWeight: 700 }}>{asset.assigned_emp_name || 'In Company Pool'}</td>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', background: '#f8fafc' }}>Emp ID / Dept</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 10px' }}>{asset.assigned_emp_code || '—'} / {asset.assigned_department || '—'}</td>
                  </tr>
                  <tr>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', background: '#f8fafc' }}>Issued On (IST)</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 10px' }}>{formatISTDateTime(asset.assigned_at)}</td>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', background: '#f8fafc' }}>Purchase Value</th>
                    <td style={{ border: '1px solid #cbd5e1', padding: '7px 10px' }}>{formatINR(asset.purchase_cost)}</td>
                  </tr>
                  <tr>
                    <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', background: '#f8fafc' }}>Accessories Issued</th>
                    <td colSpan={3} style={{ border: '1px solid #cbd5e1', padding: '7px 10px' }}>
                      {accessories.length > 0 ? accessories.join(', ') : 'Standard unit only'}
                    </td>
                  </tr>
                  {asset.custom_fields_json && Object.keys(asset.custom_fields_json).length > 0 && (
                    <tr>
                      <th style={{ border: '1px solid #cbd5e1', padding: '7px 10px', background: '#f8fafc' }}>Custom Specifications</th>
                      <td colSpan={3} style={{ border: '1px solid #cbd5e1', padding: '7px 10px' }}>
                        {Object.entries(asset.custom_fields_json).map(([k, v]) => `${k}: ${v}`).join(' · ')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </>
          )}

          {activePhotoSrc && (
            <div style={{ marginTop: 14, padding: 10, border: '1px solid #cbd5e1', borderRadius: 8, background: '#f8fafc' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#475569', marginBottom: 6 }}>HANDOVER CONDITION PHOTO PROOF</div>
              <img src={activePhotoSrc} alt="Handover Condition Proof" style={{ maxHeight: 170, borderRadius: 6, border: '1px solid #cbd5e1' }} />
            </div>
          )}

          <div style={{ marginTop: 18, fontSize: 11, color: '#475569', lineHeight: 1.5 }}>
            I hereby acknowledge receipt of the above company asset(s) in good working condition. I agree to take responsible care of the asset(s) and return them in proper condition upon transfer, role change, or separation from the company.
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 26, fontSize: 12, fontWeight: 700, gap: 20 }}>
            <div style={{ minWidth: 200 }}>
              {(issuerDraft || sigUrls.issuerUrl) ? (
                <img
                  src={issuerDraft || sigUrls.issuerUrl}
                  alt="Issued By Signature"
                  style={{ height: 54, maxWidth: 210, objectFit: 'contain', display: 'block', marginBottom: 4 }}
                />
              ) : (
                <div style={{ height: 34 }}>____________________________</div>
              )}
              <div style={{ borderTop: (issuerDraft || sigUrls.issuerUrl) ? '1px solid #94a3b8' : 'none', paddingTop: 4 }}>
                Issued By ({sigMeta.issuerName || 'Admin / IT'})
              </div>
              {sigMeta.issuerSignedAt && (
                <div style={{ fontSize: 10, fontWeight: 500, color: '#64748b' }}>
                  Signed: {formatISTDateTime(sigMeta.issuerSignedAt)}
                </div>
              )}
            </div>

            <div style={{ textAlign: 'right', minWidth: 200 }}>
              {(employeeDraft || sigUrls.employeeUrl) ? (
                <img
                  src={employeeDraft || sigUrls.employeeUrl}
                  alt="Employee Signature"
                  style={{ height: 54, maxWidth: 210, objectFit: 'contain', display: 'block', marginLeft: 'auto', marginBottom: 4 }}
                />
              ) : (
                <div style={{ height: 34 }}>____________________________</div>
              )}
              <div style={{ borderTop: (employeeDraft || sigUrls.employeeUrl) ? '1px solid #94a3b8' : 'none', paddingTop: 4 }}>
                Employee Signature {!isMulti && asset?.acknowledged_at ? `(Ack: ${formatISTDate(asset.acknowledged_at)})` : ''}
              </div>
              {sigMeta.employeeSignedAt && (
                <div style={{ fontSize: 10, fontWeight: 500, color: '#64748b' }}>
                  Signed: {formatISTDateTime(sigMeta.employeeSignedAt)}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
