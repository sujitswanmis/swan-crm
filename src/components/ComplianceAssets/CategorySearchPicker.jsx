'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react';

export default function CategorySearchPicker({
  categories = [],
  value = '',
  onChange,
  onCreateCategory = null,
  canWrite = false,
  accentColor = '#2563eb',
  placeholder = 'Search or select category...',
  required = false,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [newCatInput, setNewCatInput] = useState('');
  const [savingNew, setSavingNew] = useState(false);
  const containerRef = useRef(null);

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

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((c) => String(c || '').toLowerCase().includes(q));
  }, [categories, query]);

  const trimmedQuery = query.trim();
  const hasExactMatch = useMemo(
    () => Boolean(trimmedQuery && categories.some((c) => String(c || '').trim().toLowerCase() === trimmedQuery.toLowerCase())),
    [categories, trimmedQuery]
  );

  const handleSelect = (cat) => {
    setOpen(false);
    setQuery('');
    if (typeof onChange === 'function') onChange(cat);
  };

  const handleCreate = async (rawName = trimmedQuery) => {
    const clean = String(rawName || '').trim();
    if (!clean || !onCreateCategory || savingNew) return;
    setSavingNew(true);
    try {
      const created = await onCreateCategory(clean);
      if (created) {
        setOpen(false);
        setQuery('');
        setNewCatInput('');
      }
    } finally {
      setSavingNew(false);
    }
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value || ''}
          onChange={() => {}}
          style={{ position: 'absolute', opacity: 0, width: 1, height: 1, pointerEvents: 'none', bottom: 0, left: 10 }}
        />
      )}

      <div
        role="button"
        tabIndex={0}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setOpen((o) => !o);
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
          border: open ? `1.5px solid ${accentColor}` : '1px solid var(--spc-view-border, #cbd5e1)',
          background: 'var(--spc-view-surface, #fff)',
          color: value ? 'var(--spc-view-ink, #0f172a)' : 'var(--spc-view-muted, #64748b)',
          fontSize: 13,
          cursor: 'pointer',
          minHeight: 34,
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: value ? 600 : 400 }}>
          {value || placeholder}
        </span>
        <ChevronDown size={14} color="#64748b" style={{ flexShrink: 0 }} />
      </div>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            minWidth: 230,
            zIndex: 80,
            borderRadius: 10,
            border: `1.5px solid ${accentColor}`,
            background: 'var(--spc-view-surface, #fff)',
            boxShadow: '0 14px 32px rgba(15, 23, 42, 0.2)',
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 10px', borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
            <Search size={13} color="#64748b" />
            <input
              autoFocus
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setOpen(false);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  if (filtered.length > 0 && hasExactMatch) {
                    const exact = filtered.find((c) => c.toLowerCase() === trimmedQuery.toLowerCase()) || filtered[0];
                    handleSelect(exact);
                  } else if (filtered.length === 1) {
                    handleSelect(filtered[0]);
                  } else if (trimmedQuery && !hasExactMatch && canWrite && onCreateCategory) {
                    handleCreate();
                  }
                }
              }}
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
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                style={{ background: 'none', border: 'none', padding: 2, cursor: 'pointer', color: '#64748b', display: 'inline-flex' }}
              >
                <X size={12} />
              </button>
            )}
          </div>

          <div style={{ maxHeight: 220, overflowY: 'auto' }}>
            {filtered.length === 0 ? (
              <div style={{ padding: '10px 12px', fontSize: 12, color: '#64748b' }}>
                No matching category found.
              </div>
            ) : (
              filtered.map((cat) => {
                const isSelected = String(value || '').trim().toLowerCase() === String(cat || '').trim().toLowerCase();
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => handleSelect(cat)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      width: '100%',
                      padding: '7px 11px',
                      border: 'none',
                      borderBottom: '1px solid rgba(226, 232, 240, 0.5)',
                      background: isSelected ? '#eef2ff' : 'transparent',
                      color: isSelected ? accentColor : 'var(--spc-view-ink, #0f172a)',
                      textAlign: 'left',
                      fontSize: 12,
                      fontWeight: isSelected ? 700 : 500,
                      cursor: 'pointer',
                    }}
                  >
                    <span>{cat}</span>
                    {isSelected && <Check size={13} color={accentColor} />}
                  </button>
                );
              })
            )}
          </div>

          {canWrite && onCreateCategory && trimmedQuery && !hasExactMatch && (
            <button
              type="button"
              disabled={savingNew}
              onClick={() => handleCreate(trimmedQuery)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                width: '100%',
                padding: '8px 11px',
                border: 'none',
                borderTop: '1px solid var(--spc-view-border, #e2e8f0)',
                background: '#f0fdfa',
                color: '#0f766e',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <Plus size={13} /> {savingNew ? 'Saving & Syncing...' : `Add "${trimmedQuery}" & Sync`}
            </button>
          )}
          {canWrite && onCreateCategory && (!trimmedQuery || hasExactMatch) && (
            <div style={{ display: 'flex', gap: 5, padding: '7px 8px', borderTop: '1px solid var(--spc-view-border, #e2e8f0)', background: '#f8fafc' }}>
              <input
                type="text"
                value={newCatInput}
                onChange={(e) => setNewCatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (newCatInput.trim()) handleCreate(newCatInput);
                  }
                }}
                placeholder="New category..."
                style={{
                  flex: 1,
                  minWidth: 0,
                  padding: '5px 8px',
                  borderRadius: 6,
                  border: '1px solid #cbd5e1',
                  fontSize: 11,
                  background: '#fff',
                  color: '#0f172a',
                }}
              />
              <button
                type="button"
                disabled={savingNew || !newCatInput.trim()}
                onClick={() => handleCreate(newCatInput)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  padding: '5px 9px',
                  borderRadius: 6,
                  border: 'none',
                  background: '#0f766e',
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: savingNew || !newCatInput.trim() ? 'default' : 'pointer',
                  opacity: savingNew || !newCatInput.trim() ? 0.5 : 1,
                  flexShrink: 0,
                }}
              >
                <Plus size={12} /> {savingNew ? 'Syncing...' : 'Add & Sync'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
