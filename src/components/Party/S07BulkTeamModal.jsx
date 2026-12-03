'use client';

import React, { useState, useMemo } from 'react';
import {
  X, Users, ArrowRightLeft, UserPlus, CheckCircle2,
  AlertTriangle, Search, ShieldCheck, RefreshCw, Info
} from 'lucide-react';
import { bulkUpdatePartyS07Teams } from '@/app/actions/partyMaster';

export const S07_ROLES = [
  { id: 'NSM', label: 'NSM (National Sales Manager)' },
  { id: 'RSM', label: 'RSM (Regional Sales Manager)' },
  { id: 'ASM', label: 'ASM (Area Sales Manager)' },
  { id: 'Sales Executive', label: 'Sales Executive (TSE / Field Rep)' },
  { id: 'Telecaller', label: 'Telecaller (Order Taking & Followup)' },
  { id: 'Sales Coordinator', label: 'Sales Coordinator (Backend Desk)' },
  { id: 'CRM', label: 'CRM (Relationship Manager)' },
  { id: 'Service Person', label: 'Service Person (Service & Technical Support)' }
];

const EMPTY_ROLE_MAP = () => ({
  NSM: [],
  RSM: [],
  ASM: [],
  'Sales Executive': [],
  Telecaller: [],
  'Sales Coordinator': [],
  CRM: [],
  'Service Person': []
});

function RoleEmployeePicker({
  selectedNames = [],
  onChange,
  employees = [],
  placeholder = 'Search or pick employee...'
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);

  const filteredEmployees = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (employees || [])
      .filter(emp => {
        const name = String(emp?.emp_name || emp?.name || '').trim();
        if (!name || selectedNames.includes(name)) return false;
        if (!q) return true;
        const code = String(emp?.emp_code || '').toLowerCase();
        const desig = String(emp?.designation || '').toLowerCase();
        const dept = String(emp?.department || '').toLowerCase();
        return name.toLowerCase().includes(q) || code.includes(q) || desig.includes(q) || dept.includes(q);
      })
      .slice(0, 40);
  }, [employees, query, selectedNames]);

  const addName = (name) => {
    const clean = String(name || '').trim();
    if (!clean || selectedNames.includes(clean)) return;
    onChange([...selectedNames, clean]);
    setQuery('');
    setOpen(false);
  };

  const removeIdx = (idx) => {
    onChange(selectedNames.filter((_, i) => i !== idx));
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (filteredEmployees.length > 0 && query.trim()) {
        addName(filteredEmployees[0].emp_name || filteredEmployees[0].name);
      } else if (query.trim()) {
        addName(query.trim());
      }
    }
  };

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: '0.35rem',
          padding: '0.4rem 0.55rem',
          background: 'var(--bg-primary, #f8fafc)',
          border: '1px solid var(--border-light, #cbd5e1)',
          borderRadius: '8px',
          minHeight: '38px',
          alignItems: 'center'
        }}
      >
        {selectedNames.map((name, idx) => (
          <span
            key={`${name}-${idx}`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.3rem',
              padding: '0.18rem 0.5rem',
              background: 'rgba(124, 58, 237, 0.14)',
              color: '#7c3aed',
              border: '1px solid rgba(124, 58, 237, 0.35)',
              borderRadius: '6px',
              fontSize: '0.76rem',
              fontWeight: 700
            }}
          >
            {name}
            <button
              type="button"
              onClick={() => removeIdx(idx)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#7c3aed',
                cursor: 'pointer',
                padding: 0,
                display: 'inline-flex',
                alignItems: 'center'
              }}
              aria-label={`Remove ${name}`}
            >
              <X size={12} />
            </button>
          </span>
        ))}
        <input
          type="text"
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 180)}
          onKeyDown={handleKeyDown}
          placeholder={selectedNames.length === 0 ? placeholder : 'Add more...'}
          style={{
            flex: 1,
            minWidth: '120px',
            background: 'transparent',
            border: 'none',
            outline: 'none',
            color: 'var(--text-primary, #0f172a)',
            fontSize: '0.8rem'
          }}
        />
      </div>

      {open && filteredEmployees.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 1200,
            background: 'var(--bg-surface, #ffffff)',
            border: '1px solid var(--border-light, #cbd5e1)',
            borderRadius: '8px',
            maxHeight: '190px',
            overflowY: 'auto',
            boxShadow: '0 12px 24px rgba(15, 23, 42, 0.22)'
          }}
        >
          {filteredEmployees.map((emp, idx) => {
            const empName = emp.emp_name || emp.name;
            return (
              <button
                type="button"
                key={emp.id || `${empName}-${idx}`}
                onMouseDown={e => {
                  e.preventDefault();
                  addName(empName);
                }}
                style={{
                  width: '100%',
                  textAlign: 'left',
                  padding: '0.45rem 0.7rem',
                  background: 'transparent',
                  border: 'none',
                  borderBottom: '1px solid var(--border-light, rgba(148,163,184,0.2))',
                  color: 'var(--text-primary, #0f172a)',
                  fontSize: '0.8rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem'
                }}
              >
                <span style={{ fontWeight: 600 }}>+ {empName}</span>
                {emp.designation && (
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary, #64748b)' }}>
                    {emp.designation}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function S07BulkTeamModal({
  isOpen = false,
  initialTab = 'ASSIGN',
  onClose,
  selectedParties = [],
  filteredParties = [],
  employees = [],
  tenantId = null,
  userName = '',
  onSuccess
}) {
  const [activeMode, setActiveMode] = useState(initialTab === 'TRANSFER' ? 'TRANSFER' : 'ASSIGN');
  const [targetScope, setTargetScope] = useState(selectedParties.length > 0 ? 'SELECTED' : 'FILTERED');

  // Bulk Assign state
  const [assignStrategy, setAssignStrategy] = useState('ADD_MERGE'); // 'ADD_MERGE' | 'REPLACE_SELECTED_ROLES' | 'REPLACE_ALL_ROLES'
  const [roleTeamMap, setRoleTeamMap] = useState(EMPTY_ROLE_MAP);
  const [replaceCheckedRoles, setReplaceCheckedRoles] = useState({});
  const [confirmOverwriteAll, setConfirmOverwriteAll] = useState(false);

  // Bulk Transfer state
  const [fromSearch, setFromSearch] = useState('');
  const [fromDropdownOpen, setFromDropdownOpen] = useState(false);
  const [fromEmployeeName, setFromEmployeeName] = useState('');
  const [roleScope, setRoleScope] = useState('ALL');
  const [transferAction, setTransferAction] = useState('TRANSFER_REPLACE'); // 'TRANSFER_REPLACE' | 'REMOVE_ONLY'
  const [toEmployeeNames, setToEmployeeNames] = useState([]);
  const [confirmRemoveOnly, setConfirmRemoveOnly] = useState(false);

  // Shared status & submission state
  const [stageActionType, setStageActionType] = useState('CONFIRM'); // 'CONFIRM' | 'PARTIAL'
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [partialErrors, setPartialErrors] = useState([]);

  const targetParties = useMemo(() => {
    if (targetScope === 'SELECTED' && selectedParties.length > 0) return selectedParties;
    return filteredParties;
  }, [targetScope, selectedParties, filteredParties]);

  // Build map of employees currently assigned across targetParties for Transfer From picker
  const assignedEmployeeStats = useMemo(() => {
    const statsMap = new Map();
    for (const p of targetParties) {
      const seenOnParty = new Set();
      for (const a of p.team_assignments || []) {
        const name = String(a.employee_name || '').trim();
        if (!name) continue;
        const key = name.toLowerCase();
        if (!statsMap.has(key)) {
          statsMap.set(key, { name, count: 0, roles: new Set() });
        }
        const entry = statsMap.get(key);
        if (!seenOnParty.has(key)) {
          entry.count += 1;
          seenOnParty.add(key);
        }
        if (a.role_in_party) entry.roles.add(a.role_in_party);
      }
    }
    return Array.from(statsMap.values())
      .map(item => ({ ...item, roles: Array.from(item.roles) }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [targetParties]);

  const fromPickerOptions = useMemo(() => {
    const q = fromSearch.trim().toLowerCase();
    const seen = new Set();
    const options = [];

    for (const stat of assignedEmployeeStats) {
      seen.add(stat.name.toLowerCase());
      options.push(stat);
    }
    for (const emp of employees || []) {
      const name = String(emp?.emp_name || emp?.name || '').trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      options.push({ name, count: 0, roles: [] });
    }

    if (!q) return options.slice(0, 50);
    return options.filter(o => o.name.toLowerCase().includes(q)).slice(0, 50);
  }, [assignedEmployeeStats, employees, fromSearch]);

  const resolveEmployeePayload = (names = []) => {
    return names.map(name => {
      const clean = String(name || '').trim();
      const match = (employees || []).find(
        e => String(e?.emp_name || e?.name || '').trim().toLowerCase() === clean.toLowerCase()
      );
      return {
        employee_id: match?.id || null,
        employee_name: match?.emp_name || clean
      };
    });
  };

  // Dry-run impact preview for both ASSIGN and TRANSFER
  const impactPreview = useMemo(() => {
    if (activeMode === 'TRANSFER') {
      const cleanFrom = fromEmployeeName.trim().toLowerCase();
      if (!cleanFrom) {
        return { affected: [], unchangedCount: targetParties.length };
      }
      const affected = [];
      for (const p of targetParties) {
        const matchedRoles = new Set();
        for (const a of p.team_assignments || []) {
          const roleOk = roleScope === 'ALL' || a.role_in_party === roleScope;
          const empOk = String(a.employee_name || '').trim().toLowerCase() === cleanFrom;
          if (roleOk && empOk) matchedRoles.add(a.role_in_party);
        }
        if (matchedRoles.size > 0) {
          affected.push({ party: p, matchedRoles: Array.from(matchedRoles) });
        }
      }
      return {
        affected,
        unchangedCount: targetParties.length - affected.length
      };
    }

    // ASSIGN preview
    const hasAnyIncoming = Object.values(roleTeamMap).some(list => list.length > 0);
    const checkedRoleIds = Object.entries(replaceCheckedRoles).filter(([, checked]) => checked).map(([r]) => r);
    if (assignStrategy === 'ADD_MERGE' && !hasAnyIncoming) {
      return { affected: [], unchangedCount: targetParties.length };
    }
    if (assignStrategy === 'REPLACE_SELECTED_ROLES' && !hasAnyIncoming && checkedRoleIds.length === 0) {
      return { affected: [], unchangedCount: targetParties.length };
    }
    return {
      affected: targetParties.map(p => ({ party: p, matchedRoles: [] })),
      unchangedCount: 0
    };
  }, [activeMode, targetParties, fromEmployeeName, roleScope, roleTeamMap, assignStrategy, replaceCheckedRoles]);

  if (!isOpen) return null;

  const handleRoleChipsChange = (roleId, newNames) => {
    setRoleTeamMap(prev => ({ ...prev, [roleId]: newNames }));
    if (assignStrategy === 'REPLACE_SELECTED_ROLES') {
      setReplaceCheckedRoles(prev => ({
        ...prev,
        [roleId]: newNames.length > 0 ? true : prev[roleId]
      }));
    }
  };

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    setSubmitError('');
    setPartialErrors([]);

    if (targetParties.length === 0) {
      setSubmitError('No target parties found. Select parties or adjust table filters.');
      return;
    }

    let operationPayload;
    if (activeMode === 'TRANSFER') {
      if (!fromEmployeeName.trim()) {
        setSubmitError('Please select the From Employee whose assignments should be transferred.');
        return;
      }
      if (impactPreview.affected.length === 0) {
        setSubmitError(`None of the ${targetParties.length} target parties currently have "${fromEmployeeName}" assigned in the selected role.`);
        return;
      }
      if (transferAction === 'TRANSFER_REPLACE' && toEmployeeNames.length === 0) {
        setSubmitError('Please pick at least one To Employee for replacement transfer.');
        return;
      }
      if (transferAction === 'REMOVE_ONLY' && !confirmRemoveOnly) {
        setSubmitError('Please confirm unassigning the selected employee.');
        return;
      }

      const fromEmpMatch = (employees || []).find(
        emp => String(emp?.emp_name || emp?.name || '').trim().toLowerCase() === fromEmployeeName.trim().toLowerCase()
      );
      operationPayload = {
        mode: 'TRANSFER',
        fromEmployeeName: fromEmployeeName.trim(),
        fromEmployeeId: fromEmpMatch?.id || null,
        roleScope,
        transferAction,
        toEmployees: transferAction === 'TRANSFER_REPLACE' ? resolveEmployeePayload(toEmployeeNames) : []
      };
    } else {
      const hasAnyIncoming = Object.values(roleTeamMap).some(list => list.length > 0);
      const selectedRoles = Object.entries(replaceCheckedRoles).filter(([, checked]) => checked).map(([r]) => r);

      if (assignStrategy === 'ADD_MERGE' && !hasAnyIncoming) {
        setSubmitError('Pick at least one employee under any of the 8 S07 roles to assign.');
        return;
      }
      if (assignStrategy === 'REPLACE_SELECTED_ROLES' && !hasAnyIncoming && selectedRoles.length === 0) {
        setSubmitError('Select at least one role or employee to update.');
        return;
      }
      if (assignStrategy === 'REPLACE_ALL_ROLES' && !confirmOverwriteAll) {
        setSubmitError('Please check the confirmation box before replacing the complete 8-role team.');
        return;
      }

      const mappedRoles = {};
      for (const [roleId, names] of Object.entries(roleTeamMap)) {
        mappedRoles[roleId] = resolveEmployeePayload(names);
      }

      operationPayload = {
        mode: 'ASSIGN',
        strategy: assignStrategy,
        roleTeamMap: mappedRoles,
        selectedRoles
      };
    }

    setIsSubmitting(true);
    try {
      const res = await bulkUpdatePartyS07Teams({
        partyIds: targetParties.map(p => p.id),
        tenantId,
        updatedBy: userName || 'Admin',
        actionType: stageActionType,
        operation: operationPayload
      });

      if (!res?.success && (res?.updatedCount || 0) === 0) {
        setSubmitError(res?.error || (res?.errors || []).join(' | ') || 'Bulk update failed.');
        setIsSubmitting(false);
        return;
      }

      if (Array.isArray(res?.errors) && res.errors.length > 0) {
        setPartialErrors(res.errors);
        if (typeof onSuccess === 'function') {
          await onSuccess(res, { keepModalOpen: true });
        }
        setIsSubmitting(false);
        return;
      }

      if (typeof onSuccess === 'function') {
        await onSuccess(res, { keepModalOpen: false });
      }
      onClose?.();
    } catch (err) {
      setSubmitError(err?.message || 'Unexpected error during bulk S07 update.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1100,
        background: 'rgba(15, 23, 42, 0.7)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '1rem'
      }}
      onClick={e => {
        if (e.target === e.currentTarget && !isSubmitting) onClose?.();
      }}
    >
      <div
        style={{
          background: 'var(--bg-surface, #ffffff)',
          color: 'var(--text-primary, #0f172a)',
          border: '1px solid var(--border-light, #cbd5e1)',
          borderRadius: '14px',
          width: '100%',
          maxWidth: '940px',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.38)'
        }}
      >
        {/* Modal Header */}
        <div
          style={{
            padding: '1rem 1.25rem',
            borderBottom: '1px solid var(--border-light, #e2e8f0)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '1rem',
            background: 'linear-gradient(135deg, rgba(124, 58, 237, 0.12), rgba(59, 130, 246, 0.08))'
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
            <div
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '10px',
                background: 'rgba(124, 58, 237, 0.16)',
                color: '#7c3aed',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <Users size={20} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>
                S07 Bulk Sales &amp; Service Team Manager
              </h3>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary, #64748b)' }}>
                Assign roles in bulk or transfer parties from one employee to another with IST audit logging.
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => !isSubmitting && onClose?.()}
            style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              border: '1px solid var(--border-light, #cbd5e1)',
              background: 'var(--bg-primary, #f8fafc)',
              color: 'var(--text-primary, #0f172a)',
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            aria-label="Close bulk S07 modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflow: 'hidden' }}>
          <div style={{ padding: '1rem 1.25rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {/* Mode Switcher + Target Scope Bar */}
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '0.75rem',
                padding: '0.75rem',
                borderRadius: '10px',
                background: 'var(--bg-primary, #f8fafc)',
                border: '1px solid var(--border-light, #e2e8f0)'
              }}
            >
              <div style={{ display: 'inline-flex', gap: '0.35rem', background: 'var(--bg-surface, #fff)', padding: '0.25rem', borderRadius: '8px', border: '1px solid var(--border-light, #e2e8f0)' }}>
                <button
                  type="button"
                  onClick={() => { setActiveMode('ASSIGN'); setSubmitError(''); }}
                  style={{
                    padding: '0.45rem 0.9rem',
                    borderRadius: '6px',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    background: activeMode === 'ASSIGN' ? '#7c3aed' : 'transparent',
                    color: activeMode === 'ASSIGN' ? '#ffffff' : 'var(--text-secondary, #64748b)'
                  }}
                >
                  <UserPlus size={14} /> Bulk Assign (8 Roles)
                </button>
                <button
                  type="button"
                  onClick={() => { setActiveMode('TRANSFER'); setSubmitError(''); }}
                  style={{
                    padding: '0.45rem 0.9rem',
                    borderRadius: '6px',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.82rem',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    background: activeMode === 'TRANSFER' ? '#2563eb' : 'transparent',
                    color: activeMode === 'TRANSFER' ? '#ffffff' : 'var(--text-secondary, #64748b)'
                  }}
                >
                  <ArrowRightLeft size={14} /> Bulk Transfer (Handover)
                </button>
              </div>

              {/* Target Scope Selector */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.76rem', fontWeight: 700, color: 'var(--text-secondary, #64748b)' }}>
                  Target Scope:
                </span>
                {selectedParties.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTargetScope('SELECTED')}
                    style={{
                      padding: '0.35rem 0.7rem',
                      borderRadius: '6px',
                      border: `1px solid ${targetScope === 'SELECTED' ? '#7c3aed' : 'var(--border-light, #cbd5e1)'}`,
                      background: targetScope === 'SELECTED' ? 'rgba(124, 58, 237, 0.14)' : 'var(--bg-surface, #fff)',
                      color: targetScope === 'SELECTED' ? '#7c3aed' : 'var(--text-primary, #0f172a)',
                      fontWeight: 700,
                      fontSize: '0.78rem',
                      cursor: 'pointer'
                    }}
                  >
                    Selected ({selectedParties.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTargetScope('FILTERED')}
                  style={{
                    padding: '0.35rem 0.7rem',
                    borderRadius: '6px',
                    border: `1px solid ${targetScope === 'FILTERED' ? '#2563eb' : 'var(--border-light, #cbd5e1)'}`,
                    background: targetScope === 'FILTERED' ? 'rgba(37, 99, 235, 0.14)' : 'var(--bg-surface, #fff)',
                    color: targetScope === 'FILTERED' ? '#2563eb' : 'var(--text-primary, #0f172a)',
                    fontWeight: 700,
                    fontSize: '0.78rem',
                    cursor: 'pointer'
                  }}
                >
                  All Filtered ({filteredParties.length})
                </button>
              </div>
            </div>

            {/* MODE 1: BULK ASSIGN */}
            {activeMode === 'ASSIGN' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.6rem' }}>
                  {[
                    {
                      id: 'ADD_MERGE',
                      title: 'Add / Merge (Safe)',
                      desc: 'Keeps existing team members and adds selected staff without duplicates.'
                    },
                    {
                      id: 'REPLACE_SELECTED_ROLES',
                      title: 'Replace Checked Roles Only',
                      desc: 'Replaces staff only in the roles you modify/check; other roles stay unchanged.'
                    },
                    {
                      id: 'REPLACE_ALL_ROLES',
                      title: 'Overwrite All 8 Roles',
                      desc: 'Replaces the complete 8-role team on all target parties.'
                    }
                  ].map(opt => {
                    const active = assignStrategy === opt.id;
                    return (
                      <button
                        type="button"
                        key={opt.id}
                        onClick={() => setAssignStrategy(opt.id)}
                        style={{
                          textAlign: 'left',
                          padding: '0.65rem 0.8rem',
                          borderRadius: '10px',
                          border: `1.5px solid ${active ? '#7c3aed' : 'var(--border-light, #cbd5e1)'}`,
                          background: active ? 'rgba(124, 58, 237, 0.09)' : 'var(--bg-primary, #f8fafc)',
                          cursor: 'pointer'
                        }}
                      >
                        <div style={{ fontSize: '0.8rem', fontWeight: 800, color: active ? '#7c3aed' : 'var(--text-primary, #0f172a)' }}>
                          {opt.title}
                        </div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary, #64748b)', marginTop: '0.2rem', lineHeight: 1.35 }}>
                          {opt.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {assignStrategy === 'REPLACE_ALL_ROLES' && (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.55rem',
                      padding: '0.6rem 0.8rem',
                      borderRadius: '8px',
                      background: 'rgba(245, 158, 11, 0.14)',
                      border: '1px solid rgba(245, 158, 11, 0.4)',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      color: '#b45309',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={confirmOverwriteAll}
                      onChange={e => setConfirmOverwriteAll(e.target.checked)}
                    />
                    <span>
                      I confirm overwriting existing 8-role team assignments across {targetParties.length} target parties.
                    </span>
                  </label>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '0.75rem' }}>
                  {S07_ROLES.map(role => (
                    <div
                      key={role.id}
                      style={{
                        background: 'var(--bg-surface, #fff)',
                        border: '1px solid var(--border-light, #cbd5e1)',
                        borderRadius: '10px',
                        padding: '0.75rem'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem', gap: '0.5rem' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.82rem', color: '#7c3aed' }}>{role.label}</span>
                        {assignStrategy === 'REPLACE_SELECTED_ROLES' ? (
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={Boolean(replaceCheckedRoles[role.id])}
                              onChange={e => setReplaceCheckedRoles(prev => ({ ...prev, [role.id]: e.target.checked }))}
                            />
                            Replace
                          </label>
                        ) : (
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary, #64748b)' }}>
                            {(roleTeamMap[role.id] || []).length} selected
                          </span>
                        )}
                      </div>
                      <RoleEmployeePicker
                        selectedNames={roleTeamMap[role.id] || []}
                        onChange={names => handleRoleChipsChange(role.id, names)}
                        employees={employees}
                        placeholder={`Pick ${role.id} employee...`}
                      />
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* MODE 2: BULK TRANSFER */}
            {activeMode === 'TRANSFER' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '0.85rem' }}>
                  {/* From Employee Picker */}
                  <div style={{ position: 'relative' }}>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, marginBottom: '0.35rem', color: 'var(--text-primary)' }}>
                      1. From Employee (Currently Assigned) *
                    </label>
                    <div style={{ position: 'relative' }}>
                      <Search size={14} style={{ position: 'absolute', left: '0.65rem', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }} />
                      <input
                        type="text"
                        value={fromDropdownOpen ? fromSearch : (fromEmployeeName || fromSearch)}
                        onChange={e => {
                          setFromSearch(e.target.value);
                          setFromDropdownOpen(true);
                          if (!e.target.value) setFromEmployeeName('');
                        }}
                        onFocus={() => {
                          setFromSearch(fromEmployeeName || '');
                          setFromDropdownOpen(true);
                        }}
                        onBlur={() => setTimeout(() => setFromDropdownOpen(false), 180)}
                        placeholder="Search employee to transfer from..."
                        style={{
                          width: '100%',
                          padding: '0.5rem 2rem 0.5rem 2rem',
                          borderRadius: '8px',
                          border: '1px solid var(--border-light, #cbd5e1)',
                          background: 'var(--bg-primary, #f8fafc)',
                          color: 'var(--text-primary, #0f172a)',
                          fontSize: '0.82rem'
                        }}
                      />
                      {fromEmployeeName && (
                        <button
                          type="button"
                          onClick={() => { setFromEmployeeName(''); setFromSearch(''); }}
                          style={{
                            position: 'absolute',
                            right: '0.5rem',
                            top: '50%',
                            transform: 'translateY(-50%)',
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: '#64748b'
                          }}
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    {fromDropdownOpen && fromPickerOptions.length > 0 && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 4px)',
                          left: 0,
                          right: 0,
                          zIndex: 1200,
                          background: 'var(--bg-surface, #ffffff)',
                          border: '1px solid var(--border-light, #cbd5e1)',
                          borderRadius: '8px',
                          maxHeight: '210px',
                          overflowY: 'auto',
                          boxShadow: '0 12px 24px rgba(15, 23, 42, 0.22)'
                        }}
                      >
                        {fromPickerOptions.map((opt, idx) => (
                          <button
                            type="button"
                            key={`${opt.name}-${idx}`}
                            onMouseDown={e => {
                              e.preventDefault();
                              setFromEmployeeName(opt.name);
                              setFromSearch(opt.name);
                              setFromDropdownOpen(false);
                            }}
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              padding: '0.5rem 0.75rem',
                              background: 'transparent',
                              border: 'none',
                              borderBottom: '1px solid var(--border-light, rgba(148,163,184,0.2))',
                              color: 'var(--text-primary, #0f172a)',
                              fontSize: '0.8rem',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '0.5rem'
                            }}
                          >
                            <span style={{ fontWeight: 700 }}>{opt.name}</span>
                            <span
                              style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                padding: '0.1rem 0.45rem',
                                borderRadius: '999px',
                                background: opt.count > 0 ? 'rgba(37, 99, 235, 0.14)' : 'rgba(148, 163, 184, 0.15)',
                                color: opt.count > 0 ? '#2563eb' : '#64748b'
                              }}
                            >
                              {opt.count} {opt.count === 1 ? 'party' : 'parties'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Role Scope */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, marginBottom: '0.35rem', color: 'var(--text-primary)' }}>
                      2. Role Scope
                    </label>
                    <select
                      value={roleScope}
                      onChange={e => setRoleScope(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '0.52rem 0.7rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light, #cbd5e1)',
                        background: 'var(--bg-primary, #f8fafc)',
                        color: 'var(--text-primary, #0f172a)',
                        fontSize: '0.82rem',
                        fontWeight: 600
                      }}
                    >
                      <option value="ALL">All 8 Roles (Wherever Assigned)</option>
                      {S07_ROLES.map(r => (
                        <option key={r.id} value={r.id}>{r.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Transfer Action Toggle */}
                <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setTransferAction('TRANSFER_REPLACE')}
                    style={{
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      border: `1.5px solid ${transferAction === 'TRANSFER_REPLACE' ? '#2563eb' : 'var(--border-light, #cbd5e1)'}`,
                      background: transferAction === 'TRANSFER_REPLACE' ? 'rgba(37, 99, 235, 0.1)' : 'var(--bg-primary, #f8fafc)',
                      color: transferAction === 'TRANSFER_REPLACE' ? '#2563eb' : 'var(--text-primary)',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    Transfer / Replace With New Employee(s)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransferAction('REMOVE_ONLY')}
                    style={{
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      border: `1.5px solid ${transferAction === 'REMOVE_ONLY' ? '#ef4444' : 'var(--border-light, #cbd5e1)'}`,
                      background: transferAction === 'REMOVE_ONLY' ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-primary, #f8fafc)',
                      color: transferAction === 'REMOVE_ONLY' ? '#dc2626' : 'var(--text-primary)',
                      fontWeight: 700,
                      fontSize: '0.8rem',
                      cursor: 'pointer'
                    }}
                  >
                    Remove / Unassign Only
                  </button>
                </div>

                {transferAction === 'TRANSFER_REPLACE' ? (
                  <div>
                    <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 800, marginBottom: '0.35rem', color: 'var(--text-primary)' }}>
                      3. To Employee(s) (Replacement Staff) *
                    </label>
                    <RoleEmployeePicker
                      selectedNames={toEmployeeNames}
                      onChange={setToEmployeeNames}
                      employees={employees}
                      placeholder="Search or pick replacement employee(s)..."
                    />
                  </div>
                ) : (
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.55rem',
                      padding: '0.6rem 0.8rem',
                      borderRadius: '8px',
                      background: 'rgba(239, 68, 68, 0.1)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      color: '#dc2626',
                      cursor: 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={confirmRemoveOnly}
                      onChange={e => setConfirmRemoveOnly(e.target.checked)}
                    />
                    <span>
                      Confirm removing &quot;{fromEmployeeName || 'selected employee'}&quot; from matching parties without assigning a replacement.
                    </span>
                  </label>
                )}
              </div>
            )}

            {/* Stage Status + Dry Run Impact Preview */}
            <div
              style={{
                padding: '0.75rem 0.9rem',
                borderRadius: '10px',
                background: 'rgba(56, 189, 248, 0.08)',
                border: '1px solid rgba(56, 189, 248, 0.3)',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.45rem'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.8rem', fontWeight: 800, color: '#0284c7' }}>
                  <Info size={15} />
                  <span>
                    Impact Preview: {impactPreview.affected.length} of {targetParties.length} target parties will be updated
                    {impactPreview.unchangedCount > 0 ? ` (${impactPreview.unchangedCount} unchanged)` : ''}
                  </span>
                </div>

                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.76rem' }}>
                  <span style={{ fontWeight: 700, color: 'var(--text-secondary)' }}>S07 Stage Status:</span>
                  <select
                    value={stageActionType}
                    onChange={e => setStageActionType(e.target.value)}
                    style={{
                      padding: '0.25rem 0.5rem',
                      borderRadius: '6px',
                      border: '1px solid var(--border-light, #cbd5e1)',
                      background: 'var(--bg-surface, #fff)',
                      color: 'var(--text-primary)',
                      fontWeight: 700,
                      fontSize: '0.76rem'
                    }}
                  >
                    <option value="CONFIRM">✓ Confirm (Approved)</option>
                    <option value="PARTIAL">⚡ Partial</option>
                  </select>
                </div>
              </div>

              {impactPreview.affected.length > 0 && (
                <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary, #475569)', display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                  <span>Sample targets:</span>
                  {impactPreview.affected.slice(0, 4).map(({ party, matchedRoles }) => (
                    <span
                      key={party.id}
                      style={{
                        padding: '0.1rem 0.45rem',
                        borderRadius: '4px',
                        background: 'var(--bg-surface, #ffffff)',
                        border: '1px solid var(--border-light, #cbd5e1)',
                        fontWeight: 600,
                        color: 'var(--text-primary, #0f172a)'
                      }}
                    >
                      {party.firm_name}
                      {matchedRoles.length > 0 ? ` (${matchedRoles.join(', ')})` : ''}
                    </span>
                  ))}
                  {impactPreview.affected.length > 4 && (
                    <span style={{ fontWeight: 700 }}>+{impactPreview.affected.length - 4} more</span>
                  )}
                </div>
              )}
            </div>

            {submitError && (
              <div
                style={{
                  padding: '0.65rem 0.85rem',
                  borderRadius: '8px',
                  background: 'rgba(239, 68, 68, 0.12)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#dc2626',
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem'
                }}
              >
                <AlertTriangle size={15} />
                <span>{submitError}</span>
              </div>
            )}

            {partialErrors.length > 0 && (
              <div
                style={{
                  padding: '0.65rem 0.85rem',
                  borderRadius: '8px',
                  background: 'rgba(245, 158, 11, 0.14)',
                  border: '1px solid rgba(245, 158, 11, 0.45)',
                  color: '#b45309',
                  fontSize: '0.78rem'
                }}
              >
                <div style={{ fontWeight: 800, marginBottom: '0.25rem' }}>
                  Completed with {partialErrors.length} item warning(s):
                </div>
                <ul style={{ margin: 0, paddingLeft: '1.15rem' }}>
                  {partialErrors.slice(0, 6).map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Footer */}
          <div
            style={{
              padding: '0.85rem 1.25rem',
              borderTop: '1px solid var(--border-light, #e2e8f0)',
              display: 'flex',
              justifyContent: 'flex-end',
              alignItems: 'center',
              gap: '0.65rem',
              background: 'var(--bg-primary, #f8fafc)'
            }}
          >
            <button
              type="button"
              onClick={() => !isSubmitting && onClose?.()}
              disabled={isSubmitting}
              style={{
                padding: '0.5rem 1rem',
                borderRadius: '8px',
                border: '1px solid var(--border-light, #cbd5e1)',
                background: 'var(--bg-surface, #ffffff)',
                color: 'var(--text-primary, #0f172a)',
                fontWeight: 700,
                fontSize: '0.82rem',
                cursor: isSubmitting ? 'not-allowed' : 'pointer'
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || impactPreview.affected.length === 0}
              style={{
                padding: '0.52rem 1.15rem',
                borderRadius: '8px',
                border: 'none',
                background:
                  isSubmitting || impactPreview.affected.length === 0
                    ? '#94a3b8'
                    : activeMode === 'TRANSFER'
                    ? 'linear-gradient(135deg, #2563eb, #1d4ed8)'
                    : 'linear-gradient(135deg, #7c3aed, #6d28d9)',
                color: '#ffffff',
                fontWeight: 800,
                fontSize: '0.84rem',
                cursor: isSubmitting || impactPreview.affected.length === 0 ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.45rem',
                boxShadow: '0 2px 8px rgba(124, 58, 237, 0.25)'
              }}
            >
              {isSubmitting ? (
                <>
                  <RefreshCw size={14} className="animate-spin" /> Processing...
                </>
              ) : activeMode === 'TRANSFER' ? (
                <>
                  <ArrowRightLeft size={14} /> Apply Transfer ({impactPreview.affected.length} Parties)
                </>
              ) : (
                <>
                  <ShieldCheck size={14} /> Apply Team Update ({impactPreview.affected.length} Parties)
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
