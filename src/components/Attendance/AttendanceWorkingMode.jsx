'use client';

import React, { useEffect, useState } from 'react';
import { getOfficeFence } from '@/app/actions/attendance';
import { resolveSite } from '@/utils/attendanceGeofence';

export default function AttendanceWorkingMode({ form, branches, onChange }) {
  const [preview, setPreview] = useState(null);
  const site = resolveSite(branches, form.work_location_branch_code || form.work_location_name || form.branch_name || form.company);
  const code = site?.branch_code;
  const disabled = form.tracking_policy === 'ATTENDANCE_ONLY';
  const field = form.attendance_working_mode === 'FIELD';
  useEffect(() => {
    let current = true;
    setPreview(null);
    if (form.tenant_id && code && !disabled && !field) {
      getOfficeFence(form.tenant_id, code, true).then(res => {
        if (current) setPreview(res.success ? res.data : { error: res.error });
      }).catch(() => { if (current) setPreview({ error: 'Campus preview unavailable.' }); });
    }
    return () => { current = false; };
  }, [form.tenant_id, code, disabled, field]);
  return (
    <fieldset disabled={disabled} className="col-span-full rounded-xl border border-solid border-line bg-canvas p-4">
      <legend className="text-sm font-bold px-1">Attendance working mode</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {[['OFFICE','Office only','Plant boundary rules'],['HYBRID','Hybrid','Office and outside duty'],
          ['FIELD','Field person','GPS anywhere']].map(([value, label, hint]) => (
          <label key={value} className="flex gap-2 items-center rounded-lg border border-solid border-line bg-view-surface p-3 text-sm">
            <input type="radio" name="attendance_working_mode" checked={form.attendance_working_mode === value}
              onChange={() => onChange(value)} />
            <span><strong>{label}</strong><small className="block text-muted">{hint}</small></span>
          </label>
        ))}
      </div>
      <div className="mt-3 text-xs leading-relaxed" role="status">
        {disabled ? 'Only Attendance · No GPS or campus restriction' : field ? 'No office radius · GPS required' : <>
          {!form.attendance_working_mode && <div>Existing rules apply until you assign a working mode.</div>}
          {site ? <><strong>{code} — {site.branch_name}</strong><br />
            {!preview ? 'Checking campus policy…' : preview.error || (!preview.configured ? 'Configure this plant before assigning a mode.' :
              (preview.enabled ? 'Enabled' : 'Disabled') + ' · ' + (preview.campuses.map(c => c.name + ' (' + c.radius + ' m)').join(', ') || 'No active campus'))}
          </> : 'Select a verified plant in Work Location to use a geofence.'}
        </>}
      </div>
    </fieldset>
  );
}
