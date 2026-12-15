/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Camera, Check, CheckCircle2, Copy, ExternalLink, Link2, PenTool, Printer, RefreshCw, Save, Share2, X } from 'lucide-react';
import { formatEmployeeDisplay, formatINR, formatISTDate, formatISTDateTime } from '@/lib/complianceAssets';
import { saveAssetDigitalSignatures } from '@/app/actions/complianceAssets';
import SignaturePadBox from './SignaturePadBox';

const HANDOVER_SIG_CACHE = new Map();
const HANDOVER_CACHE_TTL_MS = 3 * 60 * 1000;

function readCachedSignatures(cacheKey) {
  if (!cacheKey) return null;
  const hit = HANDOVER_SIG_CACHE.get(cacheKey);
  if (!hit) return null;
  if (Date.now() - hit.ts > HANDOVER_CACHE_TTL_MS) {
    HANDOVER_SIG_CACHE.delete(cacheKey);
    return null;
  }
  return hit;
}

async function postHandoverBundle(payload, signal) {
  const resp = await fetch('/api/compliance-assets/handover-bundle', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify(payload),
  });
  return await resp.json().catch(() => null);
}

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
  const sigCacheKey = targetIdsKey ? `${tenantId || 'default'}:${targetIdsKey}` : '';

  const [showSignPanel, setShowSignPanel] = useState(Boolean(autoOpenSign));
  const [savingSigs, setSavingSigs] = useState(false);
  const [loadingSigs, setLoadingSigs] = useState(() => Boolean(targetIdsKey) && !readCachedSignatures(sigCacheKey));
  const [sigLoadError, setSigLoadError] = useState('');
  const [sigMeta, setSigMeta] = useState(() => readCachedSignatures(sigCacheKey)?.meta || {});
  const [sigUrls, setSigUrls] = useState(() => readCachedSignatures(sigCacheKey)?.urls || { issuerUrl: '', employeeUrl: '', photoUrl: '' });

  const [issuerDraft, setIssuerDraft] = useState('');
  const [employeeDraft, setEmployeeDraft] = useState('');
  const [photoDraft, setPhotoDraft] = useState('');

  const [tempTtlHours, setTempTtlHours] = useState(24);
  const [allowIssuerOnLink, setAllowIssuerOnLink] = useState(Boolean(canIssuerSign));
  const [tempLinkInfo, setTempLinkInfo] = useState({ url: '', expiresAt: '', loading: false });
  const [copiedTemp, setCopiedTemp] = useState(false);

  const linkOptsKey = `${tempTtlHours}:${Boolean(canIssuerSign && allowIssuerOnLink)}`;
  const prevLinkOptsRef = useRef(linkOptsKey);
  const holderEmpCode = isMulti ? (holderGroup?.emp_code || '') : (asset?.assigned_emp_code || '');
  const holderEmpName = isMulti ? (holderGroup?.emp_name || '') : (asset?.assigned_emp_name || '');

  useEffect(() => {
    if (!targetIdsKey) return undefined;
    const controller = new AbortController();
    const ids = targetIdsKey.split(',').filter(Boolean);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const allowIssuer = Boolean(canIssuerSign && allowIssuerOnLink);

    (async () => {
      try {
        const res = await postHandoverBundle({
          assetIds: ids,
          empCode: holderEmpCode,
          empName: holderEmpName,
          expiresHours: tempTtlHours,
          allowIssuerSign: allowIssuer,
          origin,
          includeSignatures: true,
          includeTempLink: true,
          requestedTenantId: tenantId,
        }, controller.signal);
        if (controller.signal.aborted) return;
        if (res?.success) {
          const nextMeta = res.meta || {};
          const nextUrls = res.urls || { issuerUrl: '', employeeUrl: '', photoUrl: '' };
          setSigMeta(nextMeta);
          setSigUrls(nextUrls);
          setSigLoadError('');
          if (sigCacheKey) {
            HANDOVER_SIG_CACHE.set(sigCacheKey, { meta: nextMeta, urls: nextUrls, ts: Date.now() });
          }
          if (res.tempLink?.url) {
            setTempLinkInfo({ url: res.tempLink.url, expiresAt: res.tempLink.expiresAt, loading: false });
          } else {
            setTempLinkInfo({ url: '', expiresAt: '', loading: false });
          }
        } else {
          setSigLoadError(res?.error || 'Could not load digital signatures.');
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setSigLoadError(err?.message || 'Could not load digital signatures.');
        }
      } finally {
        if (!controller.signal.aborted) setLoadingSigs(false);
      }
    })();

    return () => {
      controller.abort();
    };
    // Initial load & asset switches fetch both signatures and temp link in 1 fast API call
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetIdsKey, tenantId, sigCacheKey]);

  useEffect(() => {
    if (prevLinkOptsRef.current === linkOptsKey) return undefined;
    prevLinkOptsRef.current = linkOptsKey;
    if (!targetIdsKey) return undefined;
    const controller = new AbortController();
    const ids = targetIdsKey.split(',').filter(Boolean);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';

    (async () => {
      try {
        const res = await postHandoverBundle({
          assetIds: ids,
          empCode: holderEmpCode,
          empName: holderEmpName,
          expiresHours: tempTtlHours,
          allowIssuerSign: Boolean(canIssuerSign && allowIssuerOnLink),
          origin,
          includeSignatures: false,
          includeTempLink: true,
          requestedTenantId: tenantId,
        }, controller.signal);
        if (controller.signal.aborted) return;
        if (res?.success && res.tempLink?.url) {
          setTempLinkInfo({ url: res.tempLink.url, expiresAt: res.tempLink.expiresAt, loading: false });
        }
      } catch {}
    })();

    return () => {
      controller.abort();
    };
  }, [linkOptsKey, targetIdsKey, tenantId, holderEmpCode, holderEmpName, tempTtlHours, canIssuerSign, allowIssuerOnLink]);

  const handleRetrySignatures = async () => {
    if (!targetAssetIds.length) return;
    setLoadingSigs(true);
    setSigLoadError('');
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      const res = await postHandoverBundle({
        assetIds: targetAssetIds,
        empCode: holderEmpCode,
        empName: holderEmpName,
        expiresHours: tempTtlHours,
        allowIssuerSign: Boolean(canIssuerSign && allowIssuerOnLink),
        origin,
        includeSignatures: true,
        includeTempLink: !tempLinkInfo.url,
        requestedTenantId: tenantId,
      });
      if (res?.success) {
        const nextMeta = res.meta || {};
        const nextUrls = res.urls || { issuerUrl: '', employeeUrl: '', photoUrl: '' };
        setSigMeta(nextMeta);
        setSigUrls(nextUrls);
        if (sigCacheKey) {
          HANDOVER_SIG_CACHE.set(sigCacheKey, { meta: nextMeta, urls: nextUrls, ts: Date.now() });
        }
        if (res.tempLink?.url) {
          setTempLinkInfo({ url: res.tempLink.url, expiresAt: res.tempLink.expiresAt, loading: false });
        }
      } else {
        setSigLoadError(res?.error || 'Could not load digital signatures.');
      }
    } catch (err) {
      setSigLoadError(err?.message || 'Could not load digital signatures.');
    } finally {
      setLoadingSigs(false);
    }
  };

  if (!asset && !holderGroup) return null;

  const titleText = isMulti
    ? `Consolidated Handover Receipt · ${formatEmployeeDisplay(holderGroup.emp_name, holderGroup.emp_code, 'emp_code_name')} (${holderGroup.assets.length} Items)`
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
  const fallbackSingleQr = asset
    ? `${baseOrigin}/compliance-assets/asset_custody?signAsset=${encodeURIComponent(asset.asset_tag)}`
    : '';
  const fallbackGroupQr = isMulti
    ? `${baseOrigin}/compliance-assets/asset_custody?signEmp=${encodeURIComponent(holderGroup.emp_code || holderGroup.emp_name || '')}`
    : '';
  const singleQrValue = tempLinkInfo.url || fallbackSingleQr;
  const groupQrValue = tempLinkInfo.url || fallbackGroupQr;

  const handleCopyTempLink = async () => {
    const link = tempLinkInfo.url;
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedTemp(true);
      onToast?.('Temporary no-login signing link copied!', 'success');
      setTimeout(() => setCopiedTemp(false), 2500);
    } catch {
      onToast?.('Could not copy link automatically.', 'error');
    }
  };

  const handleWhatsappShare = () => {
    const link = tempLinkInfo.url;
    if (!link) return;
    const itemDesc = isMulti
      ? `${holderGroup.assets.length} asset(s) assigned to ${holderGroup.emp_name}`
      : `${asset?.asset_tag} (${asset?.asset_name})`;
    const text = `Please open this temporary link (valid till ${formatISTDateTime(tempLinkInfo.expiresAt)}) to digitally sign & acknowledge your asset handover receipt for ${itemDesc}:\n${link}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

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
        const nextMeta = res.meta || {};
        const nextUrls = res.urls || { issuerUrl: '', employeeUrl: '', photoUrl: '' };
        setSigMeta(nextMeta);
        setSigUrls(nextUrls);
        if (sigCacheKey) {
          HANDOVER_SIG_CACHE.set(sigCacheKey, { meta: nextMeta, urls: nextUrls, ts: Date.now() });
        }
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
  const hasDigitalSignature = Boolean(sigUrls.employeeUrl || sigUrls.issuerUrl || employeeDraft || issuerDraft);

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.65)', zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', color: '#0f172a', borderRadius: 14, width: '100%', maxWidth: isMulti ? 880 : 760, maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 24px 60px rgba(0,0,0,0.3)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '12px 18px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', borderRadius: '14px 14px 0 0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 14 }}>{titleText}</strong>
            {loadingSigs ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: '#f1f5f9', color: '#475569', border: '1px solid #cbd5e1' }}>
                Loading signatures...
              </span>
            ) : hasDigitalSignature ? (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: '#dcfce7', color: '#166534', border: '1px solid #86efac' }}>
                <CheckCircle2 size={12} /> Digitally Signed
              </span>
            ) : null}
          </div>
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

        {sigLoadError && (
          <div style={{ margin: '10px 18px 0', padding: '8px 12px', borderRadius: 8, border: '1px solid #fecaca', background: '#fef2f2', color: '#991b1b', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 12 }}>
            <span>{sigLoadError}</span>
            <button
              type="button"
              onClick={handleRetrySignatures}
              disabled={loadingSigs}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 6, border: '1px solid #fca5a5', background: '#fff', color: '#b91c1c', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
            >
              <RefreshCw size={12} /> Retry
            </button>
          </div>
        )}

        {/* Interactive QR-Scan & On-Screen Digital Signature Capture Drawer */}
        {showSignPanel && (
          <div style={{ padding: '16px 24px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>
                  Digital Handover Signature &amp; Condition Proof
                </div>
                <div style={{ fontSize: 11, color: '#475569' }}>
                  Phone se QR scan karke <strong>bina login ke</strong> sign karein ya Landscape Sign button se yahi screen par sign save karein.
                </div>
              </div>
            </div>

            {tempLinkInfo.url && (
              <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 10, border: '1px solid #99f6e4', background: '#f0fdfa', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ minWidth: 200 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 800, color: '#0f766e' }}>
                    <Link2 size={13} /> Temporary No-Login QR &amp; Share Link
                    {tempLinkInfo.expiresAt && (
                      <span style={{ fontWeight: 600, color: '#115e59' }}>· Valid till {formatISTDateTime(tempLinkInfo.expiresAt)}</span>
                    )}
                  </div>
                  <div style={{ fontSize: 10, color: '#334155', marginTop: 2, wordBreak: 'break-all' }}>
                    QR scan par bina login direct open hoga
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <select
                    value={tempTtlHours}
                    onChange={(e) => setTempTtlHours(Number(e.target.value || 24))}
                    style={{ padding: '4px 8px', borderRadius: 7, border: '1px solid #99f6e4', background: '#fff', fontSize: 11, fontWeight: 700, color: '#0f766e' }}
                  >
                    <option value={24}>24 Hours</option>
                    <option value={48}>48 Hours</option>
                    <option value={168}>7 Days</option>
                  </select>
                  {canIssuerSign && (
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 600, color: '#0f766e', cursor: 'pointer' }}>
                      <input type="checkbox" checked={allowIssuerOnLink} onChange={(e) => setAllowIssuerOnLink(e.target.checked)} />
                      Allow Issuer Sign
                    </label>
                  )}
                  <button
                    type="button"
                    onClick={handleCopyTempLink}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: '1px solid #0f766e', background: '#fff', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                  >
                    {copiedTemp ? <Check size={12} /> : <Copy size={12} />} {copiedTemp ? 'Copied' : 'Copy Link'}
                  </button>
                  <button
                    type="button"
                    onClick={() => window.open(tempLinkInfo.url, '_blank', 'noopener,noreferrer')}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                  >
                    <ExternalLink size={12} /> Open
                  </button>
                  <button
                    type="button"
                    onClick={handleWhatsappShare}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: 'none', background: '#16a34a', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                  >
                    <Share2 size={12} /> WhatsApp
                  </button>
                </div>
              </div>
            )}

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
                    {formatEmployeeDisplay(holderGroup.emp_name, holderGroup.emp_code, 'name_code')}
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
              ) : loadingSigs ? (
                <div style={{ height: 34, display: 'flex', alignItems: 'center', color: '#64748b', fontSize: 11, fontWeight: 500, fontStyle: 'italic' }}>Loading signature...</div>
              ) : sigLoadError ? (
                <div style={{ height: 34, display: 'flex', alignItems: 'center', color: '#b91c1c', fontSize: 11, fontWeight: 600 }}>Could not load signature</div>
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
              ) : loadingSigs ? (
                <div style={{ height: 34, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', color: '#64748b', fontSize: 11, fontWeight: 500, fontStyle: 'italic' }}>Loading signature...</div>
              ) : sigLoadError ? (
                <div style={{ height: 34, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', color: '#b91c1c', fontSize: 11, fontWeight: 600 }}>Could not load signature</div>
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
