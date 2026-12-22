'use client';
import React from 'react';
export const inputStyle={width:'100%',padding:'0.65rem 0.75rem',border:'1px solid var(--border-light)',borderRadius:8,background:'var(--bg-surface)',color:'var(--text-primary)',boxSizing:'border-box',fontSize:'0.9rem'};
export const panelStyle={padding:'1.25rem',border:'1px solid var(--border-light)',borderRadius:12,background:'var(--bg-surface)',marginBottom:'1rem'};
export const gridStyle={display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:'1rem'};
export function Field({label,children,help}) {
  return (
    <label className="block text-[0.85rem] font-semibold text-ink">
      <span className="block mb-1.5 text-ink">{label}</span>
      {children}
      {help&&<span className="block font-normal text-muted mt-1.5 text-[0.78rem] leading-snug">{help}</span>}
    </label>
  );
}
export function Button({children,secondary=false,className='',...props}) {
  const base=secondary
    ?'crm-saas-btn-secondary border border-solid border-line text-ink'
    :'crm-saas-btn-primary border-0 text-white';
  return (
    <button
      type="button"
      {...props}
      className={`${base} px-3.5 py-2 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 transition-colors ${className}`.trim()}
    >
      {children}
    </button>
  );
}
export function Notice({children,tone='info'}) {
  const toneClass=tone==='error'
    ?'bg-rose-500/10 border-rose-500/25 text-rose-700 dark:text-rose-300'
    :tone==='success'
      ?'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
      :'bg-raised border-line text-ink';
  return (
    <div
      role={tone==='error'?'alert':'status'}
      className={`px-4 py-3.5 rounded-xl border border-solid mb-4 text-[0.85rem] leading-relaxed ${toneClass}`}
    >
      {children}
    </div>
  );
}
export default function MappingEditor({value,onChange,label='Field mapping (JSON)',help='Destination field → source path. Example: {"name":"full_name","phone":"contact.mobile"}'}) {
  let valid=true;
  try {const parsed=JSON.parse(value || '{}');valid=Boolean(parsed&&typeof parsed==='object'&&!Array.isArray(parsed));}catch{valid=false;}
  return (
    <Field label={label} help={valid?help:'Enter a valid JSON object before saving.'}>
      <textarea
        rows={5}
        spellCheck={false}
        value={value}
        onChange={event=>onChange(event.target.value)}
        aria-invalid={!valid}
        className={`crm-saas-input w-full px-3 py-2.5 border border-solid rounded-xl bg-surface text-ink box-border font-mono text-sm resize-y ${valid?'border-line':'border-rose-500'}`}
      />
    </Field>
  );
}
