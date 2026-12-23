'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import NextImage from 'next/image';
import { getProfilePhotoPolicy, saveProfilePhotoPolicy } from '@/app/actions/userProfile';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';

async function preparePhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('Select a JPG, PNG or WEBP image smaller than 10MB.');
  }
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read this photo.'));
    reader.readAsDataURL(file);
  });
  const image = await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not open this photo.'));
    img.src = source;
  });
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Photo preview is unavailable. Please try another browser.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 256, 256);
  const size = Math.min(image.width, image.height);
  context.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size, 0, 0, 256, 256);
  return canvas.toDataURL('image/jpeg', 0.85);
}

export default function ProfilePhotoPolicy() {
  const [scope, setScope] = useState({ tenantCode: '', branchCode: '' });
  const [data, setData] = useState(null);
  const [draft, setDraft] = useState({ mode: 'individual', inherit: false, base64: '' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requestRef = useRef(0);
  const uploadRef = useRef(null);
  const pendingRef = useRef(false);

  const load = useCallback(async () => {
    const request = ++requestRef.current;
    try {
      const result = await getProfilePhotoPolicy(scope);
      if (request !== requestRef.current) return;
      if (!result.success) {
        if (result.error === 'Only an administrator can change profile photo policy.') { setHidden(true); return; }
        throw new Error(result.error || 'Could not load photo settings.');
      }
      setData(result);
      setDraft({ ...result.policy, base64: '' });
      if (uploadRef.current) uploadRef.current.value = '';
    } catch (err) {
      if (request === requestRef.current) { setData(null); setError(err.message || 'Could not load photo settings.'); }
    } finally { if (request === requestRef.current) setLoading(false); }
  }, [scope]);

  useEffect(() => {
    // Defer this secondary settings request until the initial screen has painted.
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => { window.clearTimeout(timer); requestRef.current += 1; };
  }, [load]);

  const selectScope = next => {
    requestRef.current += 1;
    setLoading(true);
    setError('');
    setMessage('');
    setDraft({ mode: 'individual', inherit: false, base64: '' });
    if (uploadRef.current) uploadRef.current.value = '';
    setScope(next);
  };

  const reload = () => { setLoading(true); setError(''); setMessage(''); void load(); };

  const selectPhoto = async event => {
    const file = event.target.files?.[0];
    if (!file || pendingRef.current) return;
    const request = requestRef.current;
    setPreparing(true);
    setError('');
    try {
      const base64 = await preparePhoto(file);
      if (request === requestRef.current) setDraft(previous => ({ ...previous, base64 }));
    } catch (err) { if (request === requestRef.current) setError(err.message || 'Could not prepare photo.'); }
    finally { setPreparing(false); }
  };

  const save = async () => {
    if (!data?.ready || loading || preparing || pendingRef.current) return;
    pendingRef.current = true;
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const result = await saveProfilePhotoPolicy({ tenantCode: data.tenantCode, branchCode: data.branchCode,
        mode: draft.mode, inherit: draft.inherit, base64: draft.base64, revision: data.revision });
      if (!result.success) throw new Error(result.error || 'Could not save photo settings.');
      await load();
      setMessage('Profile photo policy saved. Personal photos have been preserved.');
      window.dispatchEvent(new CustomEvent('crm-profile-photo-policy-updated'));
    } catch (err) { setError(err.message || 'Could not save photo settings.'); }
    finally { pendingRef.current = false; setSaving(false); }
  };

  if (hidden) return null;
  const disabled = loading || saving || preparing || !data?.ready;
  const inherit = Boolean(data?.branchCode && draft.inherit);
  const preview = inherit ? data?.companyDefault?.avatarUrl : draft.base64 || draft.avatarUrl || data?.companyDefault?.avatarUrl;

  return (
    <section
      data-settings-page=""
      className="crm-saas-card min-w-0 w-full p-6 rounded-2xl border border-solid border-line bg-surface box-border"
      aria-label="Profile photo policy"
    >
      <h3 className="m-0 text-base font-semibold text-ink">Profile Photo / DP Policy</h3>
      <p className="m-0 mt-1 mb-4 text-muted text-[0.85rem]">
        Choose a common DP or allow personal photos for each company and branch.
      </p>
      {loading && <p role="status" className="m-0 mb-3 text-sm text-muted">Loading photo settings…</p>}
      {error && (
        <p role="alert" className="m-0 mb-3 text-sm text-rose-600 dark:text-rose-400 flex flex-wrap items-center gap-2">
          <span>{error}</span>
          <button
            type="button"
            disabled={saving || loading}
            onClick={reload}
            className="crm-saas-btn-secondary border border-solid border-line px-3 py-1 rounded-lg text-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
          >
            Reload settings
          </button>
        </p>
      )}
      {message && (
        <p role="status" className="m-0 mb-3 text-sm text-emerald-600 dark:text-emerald-400 font-medium">
          {message}
        </p>
      )}
      {data && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
            <label className="block text-sm font-medium text-ink">
              <span className="block mb-1.5 text-xs font-semibold text-muted">Company / Tenant</span>
              <select
                aria-label="DP company"
                value={data.tenantCode}
                disabled={loading || saving || preparing}
                className="crm-saas-input w-full px-3 py-2.5 rounded-xl border border-solid border-line bg-surface text-ink text-sm box-border"
                onChange={event => selectScope({ tenantCode: event.target.value, branchCode: '' })}
              >
                {data.tenants.map(tenant => (
                  <option key={tenant.code} value={tenant.code}>
                    {tenant.code} — {tenant.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="block text-sm font-medium text-ink">
              <span className="block mb-1.5 text-xs font-semibold text-muted">Branch / Plant</span>
              <UniversalBranchSelect
                mode="filter"
                valueField="branch_code"
                value={data.branchCode}
                disabled={loading || saving || preparing}
                onChange={val => selectScope({ tenantCode: data.tenantCode, branchCode: val })}
                branches={data.branches.map(branch => ({
                  ...branch,
                  branch_code: branch.code,
                  branch_name: branch.name,
                }))}
                allValue=""
                allLabel="All Branches (company default)"
                title="BRANCH / PLANT"
                portalZIndex={110050}
              />
            </div>
          </div>
          {!data.ready && (
            <p role="status" className="m-0 mb-3 text-xs text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-solid border-amber-500/25 rounded-lg px-3 py-2">
              DP policy setup is pending. Apply the scoped profile photos database migration to enable these controls.
            </p>
          )}
          {data.branchCode && (
            <label className="flex items-center gap-2 mb-3 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={draft.inherit}
                disabled={disabled}
                className="w-4 h-4 border border-solid border-line-strong rounded cursor-pointer disabled:cursor-not-allowed"
                onChange={event => setDraft(previous => ({ ...previous, inherit: event.target.checked }))}
              />
              Use company default
            </label>
          )}
          <label className="flex items-center gap-2.5 font-semibold text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              role="switch"
              aria-label="Same DP for everyone"
              checked={(inherit ? data.companyDefault.mode : draft.mode) === 'shared'}
              disabled={disabled || inherit}
              className="w-4 h-4 border border-solid border-line-strong rounded cursor-pointer disabled:cursor-not-allowed"
              onChange={event => setDraft(previous => ({ ...previous, mode: event.target.checked ? 'shared' : 'individual' }))}
            />
            Same DP for everyone
          </label>
          <p className="m-0 mt-1.5 mb-4 text-muted text-[0.82rem]">
            {inherit ? 'This branch follows the company default.' : draft.mode === 'shared'
              ? 'Users in this scope will see the common DP. Personal photo changes will be locked.'
              : 'Each user can change their own DP. The common photo is a fallback for users without a personal photo.'}
          </p>
          <div className="flex items-center gap-4 flex-wrap">
            {preview && (
              <NextImage
                unoptimized
                src={preview}
                alt="Common profile photo preview"
                width={64}
                height={64}
                className="rounded-full object-cover border border-solid border-line shrink-0"
              />
            )}
            <label className="text-sm font-medium text-ink">
              Common DP
              <input
                ref={uploadRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                disabled={disabled || inherit}
                onChange={selectPhoto}
                className="block mt-1.5 max-w-full text-xs text-muted border-0"
              />
            </label>
            <button
              className="crm-saas-btn-primary border-0 px-4 py-2.5 rounded-xl text-sm cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              type="button"
              disabled={disabled}
              onClick={save}
            >
              {saving ? 'Saving…' : preparing ? 'Preparing photo…' : 'Save DP Policy'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
