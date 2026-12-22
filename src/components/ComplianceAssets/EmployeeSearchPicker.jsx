'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Search, X, Check, ChevronDown } from 'lucide-react';

function getEmpKey(em) {
  if (!em) return '';
  if (em.emp_key) return String(em.emp_key);
  if (em.user_id) return String(em.user_id);
  const code = String(em.emp_code || '').trim().toUpperCase();
  if (code) return `code:${code}`;
  return String(em.email || '').trim().toLowerCase();
}

export default function EmployeeSearchPicker({
  employees = [],
  userId = null,
  empCode = '',
  value = '',
  fallbackName = '',
  onChange,
  placeholder = 'Search Emp ID, name, dept, branch...',
  emptyLabel = '-- Unassigned / None --',
  required = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);

  const selectedEmp = useMemo(() => {
    const cleanUid = userId ? String(userId).trim() : '';
    const cleanCode = String(empCode || '').trim().toUpperCase();
    const cleanEmail = String(value || '').trim().toLowerCase();
    if (!cleanUid && !cleanCode && !cleanEmail) return null;

    return (
      employees.find((e) => {
        if (cleanUid && e.user_id && String(e.user_id) === cleanUid) return true;
        if (cleanCode && e.emp_code && String(e.emp_code).trim().toUpperCase() === cleanCode) return true;
        if (cleanEmail && e.email && String(e.email).trim().toLowerCase() === cleanEmail) return true;
        return false;
      }) || null
    );
  }, [employees, userId, empCode, value]);

  const hasAnySelection = Boolean(selectedEmp || userId || empCode || value || fallbackName);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return employees.slice(0, 60);
    return employees
      .filter((em) =>
        String(em.emp_code || '').toLowerCase().includes(q) ||
        String(em.emp_name || '').toLowerCase().includes(q) ||
        String(em.department || '').toLowerCase().includes(q) ||
        String(em.branch_name || '').toLowerCase().includes(q) ||
        String(em.email || '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [employees, query]);

  useEffect(() => {
    if (!open) return undefined;
    const onDocDown = (ev) => {
      if (containerRef.current && !containerRef.current.contains(ev.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [open]);

  const displayLabel = selectedEmp
    ? `${selectedEmp.emp_code ? `Emp ${selectedEmp.emp_code} · ` : ''}${selectedEmp.emp_name} (${selectedEmp.department})`
    : hasAnySelection
      ? `${empCode ? `Emp ${empCode} · ` : ''}${fallbackName || value || userId}`
      : '';

  const handleSelect = (emp) => {
    setOpen(false);
    setQuery('');
    if (typeof onChange === 'function') onChange(emp || null);
  };

  const requiredVal = selectedEmp ? getEmpKey(selectedEmp) : (userId || empCode || value || '');

  return (
    <div ref={containerRef} className="relative w-full">
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={requiredVal}
          onChange={() => {}}
          className="absolute opacity-0 w-px h-px pointer-events-none bottom-0 left-[10px]"
        />
      )}

      {!open ? (
        <div
          role="button"
          tabIndex={0}
          onClick={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setOpen(true);
            }
          }}
          className={`flex items-center justify-between gap-2 w-full px-3 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] hover:border-slate-400 bg-[var(--spc-view-surface,#fff)] text-[13px] cursor-pointer min-h-[38px] transition-all duration-150 ${
            displayLabel ? 'text-[var(--spc-view-text,#0f172a)]' : 'text-[var(--spc-view-muted,#64748b)]'
          }`}
        >
          <span className={`overflow-hidden text-ellipsis whitespace-nowrap ${displayLabel ? 'font-semibold' : 'font-normal'}`}>
            {displayLabel || emptyLabel}
          </span>
          <span className="inline-flex items-center gap-1 shrink-0">
            {hasAnySelection && !required && (
              <button
                type="button"
                title="Clear selection"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelect(null);
                }}
                className="bg-transparent border-0 p-0.5 cursor-pointer text-[var(--spc-view-muted,#64748b)] hover:text-[var(--spc-view-text,#0f172a)] inline-flex rounded"
              >
                <X size={13} />
              </button>
            )}
            <ChevronDown size={14} className="text-[var(--spc-view-muted,#64748b)]" />
          </span>
        </div>
      ) : (
        <div className="border-[1.5px] border-solid border-indigo-600 rounded-xl bg-[var(--spc-view-surface,#fff)] shadow-[0_12px_32px_rgba(15,23,42,0.14)] overflow-hidden ring-2 ring-indigo-500/15">
          <div className="flex items-center gap-2 px-3 py-2 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]">
            <Search size={13} className="text-[var(--spc-view-muted,#64748b)] shrink-0" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              className="border-0 outline-none w-full text-xs bg-transparent text-[var(--spc-view-text,#0f172a)] placeholder:text-[var(--spc-view-muted,#94a3b8)]"
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="bg-transparent border-0 cursor-pointer p-0.5 text-[var(--spc-view-muted,#64748b)] hover:text-[var(--spc-view-text,#0f172a)] inline-flex rounded"
            >
              <X size={13} />
            </button>
          </div>

          <div className="max-h-[210px] overflow-y-auto p-1">
            {!required && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(null);
                }}
                className={`w-full text-left px-2.5 py-2 rounded-lg border-0 text-[var(--spc-view-muted,#64748b)] text-xs cursor-pointer transition-colors ${
                  !hasAnySelection ? 'bg-[var(--spc-view-raised,#f8fafc)] font-semibold' : 'bg-transparent hover:bg-[var(--spc-view-raised,#f8fafc)]'
                }`}
              >
                {emptyLabel}
              </button>
            )}

            {filtered.length === 0 ? (
              <div className="px-3 py-3 text-xs text-[var(--spc-view-muted,#64748b)] text-center">
                No matching employee found.
              </div>
            ) : (
              filtered.map((em) => {
                const key = getEmpKey(em);
                const isSel = Boolean(selectedEmp && getEmpKey(selectedEmp) === key);
                return (
                  <button
                    key={key}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect(em);
                    }}
                    className={`w-full flex justify-between items-center gap-2 text-left px-2.5 py-2 rounded-lg border-0 text-[var(--spc-view-text,#0f172a)] cursor-pointer transition-colors ${
                      isSel ? 'bg-[var(--spc-view-info-bg,#eef2ff)]' : 'bg-transparent hover:bg-[var(--spc-view-raised,#f8fafc)]'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold">
                        {em.emp_code ? (
                          <span className="inline-block mr-1.5 px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[10px] font-bold tabular-nums">
                            {em.emp_code}
                          </span>
                        ) : null}
                        {em.emp_name}
                      </div>
                      <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">
                        {em.department} · {em.branch_name}{em.email ? ` · ${em.email}` : ''}
                      </div>
                    </div>
                    {isSel && <Check size={14} className="text-indigo-600 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
