'use client';

import React, { useEffect, useRef, useState } from 'react';

export function useWhatsappDialog() {
  const [prompt, setPrompt] = useState(null);
  const pending = useRef(null);
  const ref = useRef(null);
  function close(answer) {
    const resolve = pending.current;
    pending.current = null;
    ref.current?.close();
    setPrompt(null);
    resolve?.(answer);
  }
  function ask(message, action = 'Confirm') {
    return new Promise(resolve => {
      pending.current?.(false);
      pending.current = resolve;
      setPrompt({ message, action });
    });
  }
  useEffect(() => {
    if (prompt && ref.current && !ref.current.open) ref.current.showModal();
  }, [prompt]);
  useEffect(() => () => pending.current?.(false), []);
  const dialog = prompt && (
    <dialog ref={ref} aria-labelledby="wa-confirm-title" aria-describedby="wa-confirm-body"
      onCancel={event => { event.preventDefault(); close(false); }}
      style={{ position:'fixed', inset:0, margin:'auto', width:'min(440px, 92vw)', maxHeight:'85dvh', overflow:'auto',
        background:'var(--bg-surface)', color:'var(--text-primary)', border:'1px solid var(--border-light)',
        borderRadius:16, padding:24, boxShadow:'0 16px 60px #0003' }}>
      <h3 id="wa-confirm-title">{prompt.action === 'Send message' ? 'Send a real WhatsApp test?' : 'WhatsApp Official'}</h3>
      <p id="wa-confirm-body" style={{ margin:'16px 0 24px', whiteSpace:'pre-wrap', overflowWrap:'anywhere' }}>{prompt.message}</p>
      <div style={{ display:'flex', justifyContent:'flex-end', gap:12 }}>
        {prompt.action && <button type="button" autoFocus onClick={() => close(false)} style={{ padding:'10px 16px' }}>Cancel</button>}
        <button type="button" onClick={() => close(true)} style={{ padding:'10px 16px', borderRadius:8,
          background:'var(--accent-color, #2563eb)', color:'white' }}>{prompt.action || 'OK'}</button>
      </div>
    </dialog>
  );
  return { ask, notify: message => ask(message, ''), dialog };
}
