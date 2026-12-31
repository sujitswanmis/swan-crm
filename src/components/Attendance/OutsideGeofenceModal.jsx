'use client';

import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { outsideReasons } from '@/utils/attendanceGeofence';

export default function OutsideGeofenceModal({ result, onClose }) {
  const ref = useRef(null);
  const [category, setCategory] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} onCancel={e => { e.preventDefault(); onClose(null); }}
      aria-labelledby="outside-punch-heading"
      className="m-auto w-[min(92vw,420px)] rounded-2xl border border-line bg-view-surface p-6 text-ink shadow-xl backdrop:bg-black/40">
      <form className="flex flex-col gap-4" onSubmit={e => {
        e.preventDefault();
        if (category && (category !== 'Other' || note.trim())) onClose({ category, note: note.trim() });
      }}>
        <h3 id="outside-punch-heading" className="text-lg font-bold">Outside office geofence</h3>
        <div className="rounded-xl bg-canvas p-3 text-sm">
          {result.branch_code} · {result.name}<br />
          {Math.round(result.distance)} m away · {result.radius} m allowed · GPS ±{Math.round(result.accuracy)} m
        </div>
        <label>Reason
          <select required className="crm-saas-input w-full p-2" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="">Select reason</option>
            {outsideReasons.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>
        <label>Remarks {category === 'Other' && '(required)'}
          <textarea className="crm-saas-input w-full p-2" maxLength={250} required={category === 'Other'}
            value={note} onChange={e => setNote(e.target.value)} />
        </label>
        <div className="flex justify-end gap-3">
          <button type="button" className="crm-saas-btn-secondary" onClick={() => onClose(null)}>Cancel</button>
          <button className="rounded-lg bg-sky-600 px-4 py-2 font-semibold text-white" type="submit">Confirm punch</button>
        </div>
      </form>
    </dialog>
  );
}

export function askOutsideReason(result) {
  return new Promise(resolve => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const close = reason => {
      root.unmount();
      host.remove();
      resolve(reason);
    };
    root.render(<OutsideGeofenceModal result={result} onClose={close} />);
  });
}
