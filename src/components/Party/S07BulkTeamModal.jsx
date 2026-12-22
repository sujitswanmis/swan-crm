'use client';

import styles from './PartyMaster.module.css';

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
    <div className="relative w-full">
      <div className="flex flex-wrap items-center gap-1.5 min-h-[38px] px-2 py-1.5 bg-canvas border border-solid border-line-strong rounded-lg">
        {selectedNames.map((name, idx) => (
          <span
            key={`${name}-${idx}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-solid border-violet-500/35 rounded-md text-xs font-bold"
          >
            {name}
            <button
              type="button"
              onClick={() => removeIdx(idx)}
              className="inline-flex items-center p-0 bg-transparent border-0 text-violet-700 dark:text-violet-300 hover:text-red-500 cursor-pointer transition-colors"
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
          className="flex-1 min-w-[120px] bg-transparent border-0 outline-none text-ink text-xs"
        />
      </div>

      {open && filteredEmployees.length > 0 && (
        <div className="absolute top-[calc(100%+4px)] left-0 right-0 z-[1200] bg-surface border border-solid border-line-strong rounded-lg max-h-[190px] overflow-y-auto shadow-xl">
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
                className="w-full text-left px-3 py-2 bg-transparent hover:bg-raised border-0 border-b border-solid border-line text-ink text-xs cursor-pointer flex items-center justify-between gap-2 transition-colors last:border-b-0"
              >
                <span className="font-semibold">+ {empName}</span>
                {emp.designation && (
                  <span className="text-[11px] text-muted">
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
      className={`${styles.dialog} crm-saas-modal-backdrop fixed inset-0 z-[1100] flex items-center justify-center p-2`}
      onClick={e => {
        if (e.target === e.currentTarget && !isSubmitting) onClose?.();
      }}
    >
      <div className="crm-saas-modal w-full max-w-[940px] max-h-[calc(100dvh-16px)] flex flex-col overflow-hidden rounded-2xl border border-solid border-line-strong bg-surface text-ink shadow-2xl">
        {/* Modal Header */}
        <div className="px-4 py-3 border-0 border-b border-solid border-line flex items-center justify-between gap-2 bg-gradient-to-br from-violet-500/12 to-blue-500/8">
          <div className="flex items-center gap-2.5">
            <div className="w-[38px] h-[38px] shrink-0 rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-400 border border-solid border-violet-500/25 flex items-center justify-center">
              <Users size={20} />
            </div>
            <div>
              <h3 className="m-0 text-base font-extrabold text-ink tracking-tight">
                S07 Bulk Sales &amp; Service Team Manager
              </h3>
              <div className="text-xs text-muted">
                Assign roles in bulk or transfer parties from one employee to another with IST audit logging.
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => !isSubmitting && onClose?.()}
            className="w-8 h-8 rounded-lg border border-solid border-line-strong bg-canvas hover:bg-red-500/10 hover:text-red-500 hover:border-red-500/40 text-ink disabled:cursor-not-allowed cursor-pointer inline-flex items-center justify-center transition-colors"
            aria-label="Close bulk S07 modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-3 overflow-y-auto flex-1 flex flex-col gap-2.5">
            {/* Mode Switcher + Target Scope Bar */}
            <div className="flex flex-wrap justify-between items-center gap-2 p-3 rounded-xl bg-canvas border border-solid border-line">
              <div className="crm-saas-pill-track bg-surface border border-solid border-line rounded-xl p-1 inline-flex gap-1">
                <button
                  type="button"
                  onClick={() => { setActiveMode('ASSIGN'); setSubmitError(''); }}
                  className={`px-3.5 py-1.5 rounded-lg border-0 cursor-pointer font-bold text-xs inline-flex items-center gap-1.5 transition-colors ${
                    activeMode === 'ASSIGN'
                      ? 'bg-violet-600 text-white shadow-sm'
                      : 'bg-transparent text-muted hover:text-ink hover:bg-raised'
                  }`}
                >
                  <UserPlus size={14} /> Bulk Assign (8 Roles)
                </button>
                <button
                  type="button"
                  onClick={() => { setActiveMode('TRANSFER'); setSubmitError(''); }}
                  className={`px-3.5 py-1.5 rounded-lg border-0 cursor-pointer font-bold text-xs inline-flex items-center gap-1.5 transition-colors ${
                    activeMode === 'TRANSFER'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'bg-transparent text-muted hover:text-ink hover:bg-raised'
                  }`}
                >
                  <ArrowRightLeft size={14} /> Bulk Transfer (Handover)
                </button>
              </div>

              {/* Target Scope Selector */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-muted">
                  Target Scope:
                </span>
                {selectedParties.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTargetScope('SELECTED')}
                    className={`px-2.5 py-1.5 rounded-lg border border-solid font-bold text-xs cursor-pointer tabular-nums transition-colors ${
                      targetScope === 'SELECTED'
                        ? 'border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300'
                        : 'border-line-strong bg-surface text-ink hover:bg-raised'
                    }`}
                  >
                    Selected ({selectedParties.length})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTargetScope('FILTERED')}
                  className={`px-2.5 py-1.5 rounded-lg border border-solid font-bold text-xs cursor-pointer tabular-nums transition-colors ${
                    targetScope === 'FILTERED'
                      ? 'border-blue-500 bg-blue-500/15 text-blue-700 dark:text-blue-300'
                      : 'border-line-strong bg-surface text-ink hover:bg-raised'
                  }`}
                >
                  All Filtered ({filteredParties.length})
                </button>
              </div>
            </div>

            {/* MODE 1: BULK ASSIGN */}
            {activeMode === 'ASSIGN' && (
              <>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5">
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
                        className={`text-left px-3 py-2.5 rounded-xl border-[1.5px] border-solid cursor-pointer transition-all ${
                          active
                            ? 'border-violet-600 bg-violet-500/10 shadow-sm'
                            : 'border-line-strong bg-canvas hover:bg-raised'
                        }`}
                      >
                        <div className={`text-xs font-extrabold ${active ? 'text-violet-700 dark:text-violet-300' : 'text-ink'}`}>
                          {opt.title}
                        </div>
                        <div className="text-[11px] text-muted mt-0.5 leading-snug">
                          {opt.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {assignStrategy === 'REPLACE_ALL_ROLES' && (
                  <label className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-amber-500/15 border border-solid border-amber-500/40 text-xs font-bold text-amber-700 dark:text-amber-300 cursor-pointer tabular-nums">
                    <input
                      type="checkbox"
                      checked={confirmOverwriteAll}
                      onChange={e => setConfirmOverwriteAll(e.target.checked)}
                      className="border border-solid border-amber-500/50"
                    />
                    <span>
                      I confirm overwriting existing 8-role team assignments across {targetParties.length} target parties.
                    </span>
                  </label>
                )}

                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-2.5">
                  {S07_ROLES.map(role => (
                    <div
                      key={role.id}
                      className="crm-saas-card p-3 rounded-xl bg-surface border border-solid border-line"
                    >
                      <div className="flex justify-between items-center mb-1.5 gap-2">
                        <span className="font-bold text-xs text-violet-700 dark:text-violet-300">{role.label}</span>
                        {assignStrategy === 'REPLACE_SELECTED_ROLES' ? (
                          <label className="inline-flex items-center gap-1 text-[11px] font-bold text-muted cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(replaceCheckedRoles[role.id])}
                              onChange={e => setReplaceCheckedRoles(prev => ({ ...prev, [role.id]: e.target.checked }))}
                              className="border border-solid border-line-strong"
                            />
                            Replace
                          </label>
                        ) : (
                          <span className="text-[11px] text-muted tabular-nums">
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
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-2.5">
                  {/* From Employee Picker */}
                  <div className="relative">
                    <label className="block text-xs font-extrabold mb-1.5 text-ink">
                      1. From Employee (Currently Assigned) *
                    </label>
                    <div className="relative">
                      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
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
                        className="crm-saas-input w-full py-2 pl-8 pr-8 rounded-lg border border-solid border-line-strong bg-canvas text-ink text-xs"
                      />
                      {fromEmployeeName && (
                        <button
                          type="button"
                          onClick={() => { setFromEmployeeName(''); setFromSearch(''); }}
                          className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-0.5 transition-colors"
                        >
                          <X size={14} />
                        </button>
                      )}
                    </div>

                    {fromDropdownOpen && fromPickerOptions.length > 0 && (
                      <div className="absolute top-[calc(100%+4px)] left-0 right-0 z-[1200] bg-surface border border-solid border-line-strong rounded-lg max-h-[210px] overflow-y-auto shadow-xl">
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
                            className="w-full text-left px-3 py-2 bg-transparent hover:bg-raised border-0 border-b border-solid border-line text-ink text-xs cursor-pointer flex items-center justify-between gap-2 transition-colors last:border-b-0"
                          >
                            <span className="font-bold">{opt.name}</span>
                            <span
                              className={`text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                                opt.count > 0
                                  ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                                  : 'bg-slate-500/15 text-muted'
                              }`}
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
                    <label className="block text-xs font-extrabold mb-1.5 text-ink">
                      2. Role Scope
                    </label>
                    <select
                      value={roleScope}
                      onChange={e => setRoleScope(e.target.value)}
                      className="crm-saas-input w-full py-2 px-2.5 rounded-lg border border-solid border-line-strong bg-canvas text-ink text-xs font-semibold"
                    >
                      <option value="ALL">All 8 Roles (Wherever Assigned)</option>
                      {S07_ROLES.map(r => (
                        <option key={r.id} value={r.id}>{r.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Transfer Action Toggle */}
                <div className="flex gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setTransferAction('TRANSFER_REPLACE')}
                    className={`px-3.5 py-2 rounded-lg border-[1.5px] border-solid font-bold text-xs cursor-pointer transition-colors ${
                      transferAction === 'TRANSFER_REPLACE'
                        ? 'border-blue-600 bg-blue-500/12 text-blue-600 dark:text-blue-400'
                        : 'border-line-strong bg-canvas text-ink hover:bg-raised'
                    }`}
                  >
                    Transfer / Replace With New Employee(s)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTransferAction('REMOVE_ONLY')}
                    className={`px-3.5 py-2 rounded-lg border-[1.5px] border-solid font-bold text-xs cursor-pointer transition-colors ${
                      transferAction === 'REMOVE_ONLY'
                        ? 'border-red-500 bg-red-500/12 text-red-600 dark:text-red-400'
                        : 'border-line-strong bg-canvas text-ink hover:bg-raised'
                    }`}
                  >
                    Remove / Unassign Only
                  </button>
                </div>

                {transferAction === 'TRANSFER_REPLACE' ? (
                  <div>
                    <label className="block text-xs font-extrabold mb-1.5 text-ink">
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
                  <label className="flex items-center gap-2 px-3 py-2.5 rounded-lg bg-red-500/10 border border-solid border-red-500/35 text-xs font-bold text-red-600 dark:text-red-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmRemoveOnly}
                      onChange={e => setConfirmRemoveOnly(e.target.checked)}
                      className="border border-solid border-red-500/50"
                    />
                    <span>
                      Confirm removing &quot;{fromEmployeeName || 'selected employee'}&quot; from matching parties without assigning a replacement.
                    </span>
                  </label>
                )}
              </div>
            )}

            {/* Stage Status + Dry Run Impact Preview */}
            <div className="px-3.5 py-3 rounded-xl bg-sky-500/8 border border-solid border-sky-500/30 flex flex-col gap-2">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-sky-700 dark:text-sky-300 tabular-nums">
                  <Info size={15} />
                  <span>
                    Impact Preview: {impactPreview.affected.length} of {targetParties.length} target parties will be updated
                    {impactPreview.unchangedCount > 0 ? ` (${impactPreview.unchangedCount} unchanged)` : ''}
                  </span>
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs">
                  <span className="font-bold text-muted">S07 Stage Status:</span>
                  <select
                    value={stageActionType}
                    onChange={e => setStageActionType(e.target.value)}
                    className="py-1 px-2 rounded-md border border-solid border-line-strong bg-surface text-ink font-bold text-xs cursor-pointer"
                  >
                    <option value="CONFIRM">✓ Confirm (Approved)</option>
                    <option value="PARTIAL">⚡ Partial</option>
                  </select>
                </div>
              </div>

              {impactPreview.affected.length > 0 && (
                <div className="text-[11px] text-muted flex flex-wrap gap-1.5 items-center tabular-nums">
                  <span>Sample targets:</span>
                  {impactPreview.affected.slice(0, 4).map(({ party, matchedRoles }) => (
                    <span
                      key={party.id}
                      className="px-2 py-0.5 rounded bg-surface border border-solid border-line-strong font-semibold text-ink"
                    >
                      {party.firm_name}
                      {matchedRoles.length > 0 ? ` (${matchedRoles.join(', ')})` : ''}
                    </span>
                  ))}
                  {impactPreview.affected.length > 4 && (
                    <span className="font-bold">+{impactPreview.affected.length - 4} more</span>
                  )}
                </div>
              )}
            </div>

            {submitError && (
              <div className="px-3.5 py-2.5 rounded-lg bg-red-500/12 border border-solid border-red-500/40 text-red-600 dark:text-red-400 text-xs font-bold flex items-center gap-2">
                <AlertTriangle size={15} className="shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            {partialErrors.length > 0 && (
              <div className="px-3.5 py-2.5 rounded-lg bg-amber-500/15 border border-solid border-amber-500/45 text-amber-700 dark:text-amber-300 text-xs tabular-nums">
                <div className="font-extrabold mb-1">
                  Completed with {partialErrors.length} item warning(s):
                </div>
                <ul className="m-0 pl-5">
                  {partialErrors.slice(0, 6).map((err, i) => (
                    <li key={i}>{err}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-3 border-0 border-t border-solid border-line flex justify-end items-center gap-2.5 bg-canvas">
            <button
              type="button"
              onClick={() => !isSubmitting && onClose?.()}
              disabled={isSubmitting}
              className="crm-saas-btn-secondary px-4 py-2 rounded-lg border border-solid border-line-strong bg-surface text-ink font-bold text-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || impactPreview.affected.length === 0}
              className={`px-4 py-2 rounded-lg border-0 text-white font-extrabold text-xs inline-flex items-center gap-1.5 shadow-md tabular-nums transition-all ${
                isSubmitting || impactPreview.affected.length === 0
                  ? 'bg-slate-400 dark:bg-slate-600 cursor-not-allowed opacity-75'
                  : activeMode === 'TRANSFER'
                  ? 'bg-gradient-to-br from-blue-600 to-blue-700 hover:from-blue-500 hover:to-blue-600 cursor-pointer'
                  : 'bg-gradient-to-br from-violet-600 to-violet-700 hover:from-violet-500 hover:to-violet-600 cursor-pointer'
              }`}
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
