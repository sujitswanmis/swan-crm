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
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={requiredVal}
          onChange={() => {}}
          style={{ position: 'absolute', opacity: 0, width: 1, height: 1, pointerEvents: 'none', bottom: 0, left: 10 }}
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
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            width: '100%',
            padding: '7px 10px',
            borderRadius: 8,
            border: '1px solid var(--spc-view-border, #cbd5e1)',
            background: 'var(--spc-view-surface, #fff)',
            color: displayLabel ? 'var(--spc-view-ink, #0f172a)' : 'var(--spc-view-muted, #64748b)',
            fontSize: 13,
            cursor: 'pointer',
            minHeight: 34,
          }}
        >
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: displayLabel ? 600 : 400 }}>
            {displayLabel || emptyLabel}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            {hasAnySelection && !required && (
              <button
                type="button"
                title="Clear selection"
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelect(null);
                }}
                style={{ background: 'none', border: 'none', padding: 2, cursor: 'pointer', color: '#64748b', display: 'inline-flex' }}
              >
                <X size={13} />
              </button>
            )}
            <ChevronDown size={14} color="#64748b" />
          </span>
        </div>
      ) : (
        <div
          style={{
            border: '1.5px solid #4f46e5',
            borderRadius: 8,
            background: 'var(--spc-view-surface, #fff)',
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 9px', borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
            <Search size={13} color="#64748b" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              style={{
                border: 'none',
                outline: 'none',
                width: '100%',
                fontSize: 12,
                background: 'transparent',
                color: 'var(--spc-view-ink, #0f172a)',
              }}
            />
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 2, color: '#64748b', display: 'inline-flex' }}
            >
              <X size={13} />
            </button>
          </div>

          <div style={{ maxHeight: 190, overflowY: 'auto' }}>
            {!required && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(null);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '7px 10px',
                  border: 'none',
                  borderBottom: '1px solid var(--spc-view-border, #f1f5f9)',
                  background: !hasAnySelection ? '#f8fafc' : 'transparent',
                  color: '#64748b',
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                {emptyLabel}
              </button>
            )}

            {filtered.length === 0 ? (
              <div style={{ padding: '10px 12px', fontSize: 12, color: '#64748b' }}>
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
                    style={{
                      width: '100%',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                      textAlign: 'left',
                      padding: '7px 10px',
                      border: 'none',
                      borderBottom: '1px solid var(--spc-view-border, #f8fafc)',
                      background: isSel ? '#eef2ff' : 'transparent',
                      color: 'var(--spc-view-ink, #0f172a)',
                      cursor: 'pointer',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700 }}>
                        {em.emp_code ? <span style={{ color: '#4f46e5', fontWeight: 800 }}>[{em.emp_code}] </span> : null}
                        {em.emp_name}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--spc-view-muted, #64748b)' }}>
                        {em.department} · {em.branch_name}{em.email ? ` · ${em.email}` : ''}
                      </div>
                    </div>
                    {isSel && <Check size={13} color="#4f46e5" />}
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
