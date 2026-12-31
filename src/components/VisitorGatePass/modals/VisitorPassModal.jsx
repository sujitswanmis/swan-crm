/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Loader2, Save, Sparkles, Upload, UserCheck, Video, VideoOff, X } from 'lucide-react';
import styles from '../VisitorGatePass.module.css';
import { createOrUpdateVisitorPass, getVisitorPhotoSignedUrl } from '@/app/actions/visitorGatePass';
import { VISITOR_TYPES, sanitizeIdLast4 } from '@/lib/visitorGatePass';
import EmployeeSearchPicker from '@/components/ComplianceAssets/EmployeeSearchPicker';

function compressImage(file, maxWidth = 800) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function toLocalInputValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function VisitorPassModal({
  initial = null,
  tenantId = null,
  settings = {},
  branches = [],
  employees = [],
  existingVisitors = [],
  defaultCheckIn = false,
  onClose,
  onSaved,
}) {
  const isEdit = Boolean(initial?.id);
  const branchOptions = useMemo(() => {
    const names = (branches || []).map((b) => (typeof b === 'string' ? b : b?.branch_name || b?.name || '')).filter(Boolean);
    return names.length > 0 ? Array.from(new Set(names)) : ['Head Office'];
  }, [branches]);
  const gateOptions = useMemo(() => {
    const list = (settings?.gates_json || []).filter((g) => ['ALL', 'VISITOR'].includes(String(g?.type || 'ALL').toUpperCase()));
    return list.length > 0 ? list : [{ name: 'Main Gate', branch_name: 'Head Office' }];
  }, [settings]);

  const [form, setForm] = useState(() => ({
    id: initial?.id || null,
    branch_name: initial?.branch_name || branchOptions[0] || 'Head Office',
    gate_name: initial?.gate_name || gateOptions[0]?.name || 'Main Gate',
    visitor_type: initial?.visitor_type || 'GUEST',
    visitor_name: initial?.visitor_name || '',
    company_name: initial?.company_name || '',
    phone: initial?.phone || '',
    email: initial?.email || '',
    id_proof_type: initial?.id_proof_type || (settings?.id_proof_types_json?.[0] || 'Aadhaar Card'),
    id_proof_last4: initial?.id_proof_last4 || '',
    vehicle_type: initial?.vehicle_type || (settings?.vehicle_types_json?.[0] || 'Walk-In'),
    vehicle_no: initial?.vehicle_no || '',
    person_count: initial?.person_count || 1,
    host_user_id: initial?.host_user_id || '',
    host_name: initial?.host_name || '',
    host_email: initial?.host_email || '',
    host_department: initial?.host_department || '',
    purpose: initial?.purpose || '',
    badge_no: initial?.badge_no || '',
    belongings_note: initial?.belongings_note || '',
    expected_arrival: toLocalInputValue(initial?.expected_arrival) || toLocalInputValue(new Date().toISOString()),
    valid_until: toLocalInputValue(initial?.valid_until),
    is_pre_registered: Boolean(initial?.is_pre_registered),
    check_in_immediately: !isEdit && defaultCheckIn,
    notes: initial?.notes || '',
    photo_data_url: '',
  }));

  const [existingPhotoUrl, setExistingPhotoUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Live Desktop Webcam capture
  const [camOpen, setCamOpen] = useState(false);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const stopCam = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCamOpen(false);
  }, []);

  useEffect(() => () => stopCam(), [stopCam]);

  useEffect(() => {
    if (!isEdit || !initial?.photo_path) return undefined;
    let active = true;
    getVisitorPhotoSignedUrl({ requestedTenantId: tenantId, photoPath: initial.photo_path })
      .then((res) => { if (active && res?.success && res.url) setExistingPhotoUrl(res.url); })
      .catch(() => {});
    return () => { active = false; };
  }, [isEdit, initial?.photo_path, tenantId]);

  const startCam = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 } } });
      streamRef.current = stream;
      setCamOpen(true);
      await new Promise((r) => setTimeout(r, 80));
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch (err) {
      stopCam();
      setError(err?.message || 'Camera unavailable. Please upload a photo instead.');
    }
  };

  const snapCam = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const canvas = document.createElement('canvas');
    const maxW = 720;
    const scale = v.videoWidth > maxW ? maxW / v.videoWidth : 1;
    canvas.width = Math.max(1, Math.round(v.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx?.drawImage(v, 0, 0, canvas.width, canvas.height);
    setForm((p) => ({ ...p, photo_data_url: canvas.toDataURL('image/jpeg', 0.82) }));
    stopCam();
  };

  const set = (k, v) => setForm((prev) => ({ ...prev, [k]: v }));

  // Repeat Visitor Auto-Fill by phone (last 10 digits)
  const repeatMatch = useMemo(() => {
    if (isEdit) return null;
    const digits = String(form.phone || '').replace(/\D/g, '').slice(-10);
    if (digits.length < 10) return null;
    return (existingVisitors || []).find((v) => String(v.phone || '').replace(/\D/g, '').slice(-10) === digits) || null;
  }, [isEdit, form.phone, existingVisitors]);

  const applyRepeatMatch = () => {
    if (!repeatMatch) return;
    setForm((p) => ({
      ...p,
      visitor_name: p.visitor_name || repeatMatch.visitor_name || '',
      company_name: p.company_name || repeatMatch.company_name || '',
      visitor_type: repeatMatch.visitor_type || p.visitor_type,
      id_proof_type: repeatMatch.id_proof_type || p.id_proof_type,
      id_proof_last4: repeatMatch.id_proof_last4 || p.id_proof_last4,
      vehicle_no: p.vehicle_no || repeatMatch.vehicle_no || '',
    }));
  };

  const handleHostPick = (emp) => {
    setForm((prev) => ({
      ...prev,
      host_user_id: emp?.user_id || '',
      host_name: emp?.emp_name || '',
      host_email: emp?.email || '',
      host_department: emp?.department || '',
    }));
  };

  const handlePhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await compressImage(file);
      set('photo_data_url', url);
    } catch (err) {
      setError(err?.message || 'Photo could not be processed.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.visitor_name.trim()) return setError('Visitor name is required.');
    if (!form.purpose.trim()) return setError('Visit purpose is required.');
    setSaving(true);
    setError('');
    try {
      const payload = {
        ...form,
        id_proof_last4: sanitizeIdLast4(form.id_proof_last4),
        expected_arrival: form.expected_arrival ? new Date(form.expected_arrival).toISOString() : null,
        valid_until: form.valid_until ? new Date(form.valid_until).toISOString() : null,
      };
      const res = await createOrUpdateVisitorPass({ requestedTenantId: tenantId, payload });
      if (!res?.success) {
        setError(res?.error || 'Could not save visitor pass.');
        return;
      }
      stopCam();
      onSaved?.(res.pass);
    } catch (err) {
      setError(err?.message || 'Unexpected error.');
    } finally {
      setSaving(false);
    }
  };

  const previewImg = form.photo_data_url || existingPhotoUrl;

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true">
      <form className={styles.modalPanel} style={{ maxWidth: 800 }} onSubmit={handleSubmit}>
        <div className={styles.modalHeader}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <UserCheck size={18} color="var(--accent-color, #4f46e5)" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                {isEdit ? `Edit Visitor Pass (${initial.pass_code})` : defaultCheckIn ? 'Quick Walk-In Check-In' : 'New Visitor Pass / Pre-Invite'}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                Privacy safe: enter only last 4 digits of ID proof.
              </div>
            </div>
          </div>
          <button type="button" onClick={() => { stopCam(); onClose?.(); }} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}>
            <X size={20} />
          </button>
        </div>

        <div className={styles.modalBody}>
          {error && (
            <div className={`${styles.badge} ${styles.tone_rose}`} style={{ width: '100%', borderRadius: 9, padding: '8px 12px', marginBottom: 12, whiteSpace: 'normal' }}>
              {error}
            </div>
          )}

          {repeatMatch && (
            <div className={styles.rowBox} style={{ marginBottom: 12, borderColor: 'rgba(16,185,129,0.45)', background: 'rgba(16,185,129,0.09)' }}>
              <div style={{ fontSize: 12.5 }}>
                <strong>Returning Visitor Found:</strong> {repeatMatch.visitor_name} ({repeatMatch.company_name || repeatMatch.visitor_type})
              </div>
              <button type="button" onClick={applyRepeatMatch} className={styles.actionBtnSm} style={{ color: '#059669', borderColor: 'rgba(16,185,129,0.45)' }}>
                <Sparkles size={13} /> Auto-Fill
              </button>
            </div>
          )}

          <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
            <div>
              <label className={styles.fieldLabel}>Mobile Number (auto-fills returning visitor)</label>
              <input className={styles.input} value={form.phone} onChange={(e) => set('phone', e.target.value)} placeholder="10-digit mobile" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Visitor Full Name *</label>
              <input className={styles.input} value={form.visitor_name} onChange={(e) => set('visitor_name', e.target.value)} placeholder="e.g. Rajesh Kumar" required />
            </div>
            <div>
              <label className={styles.fieldLabel}>Company / Organization</label>
              <input className={styles.input} value={form.company_name} onChange={(e) => set('company_name', e.target.value)} placeholder="e.g. ABC Logistics" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Visitor Type</label>
              <select className={styles.select} value={form.visitor_type} onChange={(e) => set('visitor_type', e.target.value)}>
                {VISITOR_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Branch</label>
              <select className={styles.select} value={form.branch_name} onChange={(e) => set('branch_name', e.target.value)}>
                {branchOptions.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Entry Gate</label>
              <select className={styles.select} value={form.gate_name} onChange={(e) => set('gate_name', e.target.value)}>
                {gateOptions.map((g) => <option key={`${g.branch_name}-${g.name}`} value={g.name}>{g.name}</option>)}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Host Employee (Whom to Meet)</label>
              <EmployeeSearchPicker
                employees={employees}
                userId={form.host_user_id}
                value={form.host_email}
                fallbackName={form.host_name}
                onChange={handleHostPick}
                placeholder="Search host by name, ID, dept..."
                emptyLabel="-- Select host employee --"
              />
            </div>
            <div>
              <label className={styles.fieldLabel}>Purpose of Visit *</label>
              <input list="vgp-purpose-list" className={styles.input} value={form.purpose} onChange={(e) => set('purpose', e.target.value)} placeholder="e.g. Business Meeting" required />
              <datalist id="vgp-purpose-list">
                {(settings?.purposes_json || []).map((p) => <option key={p} value={p} />)}
              </datalist>
            </div>
            <div>
              <label className={styles.fieldLabel}>ID Proof Type</label>
              <select className={styles.select} value={form.id_proof_type} onChange={(e) => set('id_proof_type', e.target.value)}>
                {(settings?.id_proof_types_json || ['Aadhaar Card', 'Driving License', 'PAN Card']).map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>ID Proof Last 4 Digits ONLY</label>
              <input className={styles.input} maxLength={4} value={form.id_proof_last4} onChange={(e) => set('id_proof_last4', sanitizeIdLast4(e.target.value))} placeholder="e.g. 4821" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Vehicle Type</label>
              <select className={styles.select} value={form.vehicle_type} onChange={(e) => set('vehicle_type', e.target.value)}>
                {(settings?.vehicle_types_json || ['Walk-In', 'Two Wheeler', 'Car / SUV']).map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={styles.fieldLabel}>Vehicle Number</label>
              <input className={styles.input} value={form.vehicle_no} onChange={(e) => set('vehicle_no', e.target.value.toUpperCase())} placeholder="e.g. PB10AB1234" />
            </div>
            <div>
              <label className={styles.fieldLabel}>No. of Persons</label>
              <input className={styles.input} type="number" min={1} max={100} value={form.person_count} onChange={(e) => set('person_count', e.target.value)} />
            </div>
            <div>
              <label className={styles.fieldLabel}>Visitor Badge / Token No.</label>
              <input className={styles.input} value={form.badge_no} onChange={(e) => set('badge_no', e.target.value)} placeholder="e.g. B-12" />
            </div>
            <div>
              <label className={styles.fieldLabel}>Expected Arrival</label>
              <input className={styles.input} type="datetime-local" value={form.expected_arrival} onChange={(e) => set('expected_arrival', e.target.value)} />
            </div>
            <div>
              <label className={styles.fieldLabel}>Valid Until (Optional)</label>
              <input className={styles.input} type="datetime-local" value={form.valid_until} onChange={(e) => set('valid_until', e.target.value)} />
            </div>
            <div>
              <label className={styles.fieldLabel}>Belongings Carried</label>
              <input className={styles.input} value={form.belongings_note} onChange={(e) => set('belongings_note', e.target.value)} placeholder="Laptop, tools, sample bag..." />
            </div>
            <div>
              <label className={styles.fieldLabel}>Visitor Photo (Webcam or Upload)</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" onClick={camOpen ? stopCam : startCam} className={styles.actionBtnSm}>
                  {camOpen ? <VideoOff size={14} /> : <Video size={14} />}
                  {camOpen ? 'Close Cam' : 'Live Webcam'}
                </button>
                <label className={styles.actionBtnSm} style={{ cursor: 'pointer' }}>
                  <Upload size={14} /> Upload
                  <input type="file" accept="image/*" capture="user" onChange={handlePhoto} style={{ display: 'none' }} />
                </label>
                {previewImg && (
                  <img src={previewImg} alt="Visitor" style={{ width: 42, height: 42, borderRadius: 9, objectFit: 'cover', border: '1px solid var(--spc-view-border, #cbd5e1)' }} />
                )}
              </div>
            </div>
          </div>

          {camOpen && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, padding: 10, borderRadius: 12, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'var(--spc-view-raised, #f8fafc)' }}>
              <video ref={videoRef} playsInline muted style={{ width: '100%', maxWidth: 340, borderRadius: 10, background: '#000' }} />
              <button type="button" onClick={snapCam} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 18px', borderRadius: 8, border: 'none', background: '#059669', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                <Camera size={15} /> Capture Photo
              </button>
            </div>
          )}

          <div style={{ marginTop: 12 }}>
            <label className={styles.fieldLabel}>Remarks / Internal Notes</label>
            <textarea className={styles.textarea} rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Optional remarks..." />
          </div>

          {!isEdit && (
            <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 12, fontSize: 12.5 }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
                <input type="checkbox" checked={form.is_pre_registered} onChange={(e) => set('is_pre_registered', e.target.checked)} />
                Pre-Registered / Invite
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontWeight: 600 }}>
                <input type="checkbox" checked={form.check_in_immediately} onChange={(e) => set('check_in_immediately', e.target.checked)} />
                Check-In Immediately (if auto-approved)
              </label>
            </div>
          )}
        </div>

        <div className={styles.modalFooter}>
          <button type="button" onClick={() => { stopCam(); onClose?.(); }} className={styles.actionBtnSm}>Cancel</button>
          <button type="submit" disabled={saving} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '8px 18px', borderRadius: 8, border: 'none', background: 'var(--accent-color, #4f46e5)', color: '#fff', fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.7 : 1 }}>
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {isEdit ? 'Save Changes' : 'Create Visitor Pass'}
          </button>
        </div>
      </form>
    </div>
  );
}
