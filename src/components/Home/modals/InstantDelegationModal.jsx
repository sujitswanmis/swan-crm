'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { X, Check, Loader2, Users, AlertCircle, Plus, Trash2, Calendar, Clock, Flag, Folder, Search } from 'lucide-react';
import SearchableEmployeeSelect from '@/components/common/SearchableEmployeeSelect';
import { getEmployeesMaster } from '@/app/actions/employee';
import { createDelegationTask, getTenantCustomDelegationCategories, addTenantCustomDelegationCategory } from '@/app/actions/delegationTask';
import {
  DEFAULT_DELEGATION_CATEGORY,
  DEFAULT_DELEGATION_PRIORITY,
  DELEGATION_PRIORITY_CONFIG,
  DELEGATION_PRIORITY_ORDER,
  filterDelegationCategoryGroups,
  hasExactDelegationCategory,
  mergeCustomCategories,
  normalizeCustomCategoryName
} from '@/config/delegationCategories';

export default function InstantDelegationModal({
  isOpen,
  onClose,
  tenantId = '',
  userId = '',
  userName = 'Employee',
  userEmail = '',
  userCompany = '',
  teamMembers = [],
  onTaskCreated = null
}) {
  const [employeesList, setEmployeesList] = useState([]);
  const [loadingEmployees, setLoadingEmployees] = useState(false);

  const getTomorrowIST = () => {
    try {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
    } catch (_e) {
      return '';
    }
  };

  const [form, setForm] = useState({
    title: '',
    description: '',
    priority: DEFAULT_DELEGATION_PRIORITY,
    category: DEFAULT_DELEGATION_CATEGORY,
    assigned_to_email: '',
    assigned_to_name: '',
    assigned_to_department: 'General',
    deadlineDate: '',
    deadlineTime: '18:00',
    subtasks: []
  });

  const [categorySearch, setCategorySearch] = useState('');
  const [customCategories, setCustomCategories] = useState([]);
  const [addingCustomCat, setAddingCustomCat] = useState(false);
  const filteredCategoryGroups = useMemo(
    () => filterDelegationCategoryGroups(categorySearch, customCategories),
    [categorySearch, customCategories]
  );
  const trimmedCategorySearch = normalizeCustomCategoryName(categorySearch);
  const canAddCustomCat = Boolean(
    trimmedCategorySearch.length >= 2 &&
    !hasExactDelegationCategory(trimmedCategorySearch, customCategories)
  );

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Load employees list on open
  useEffect(() => {
    if (!isOpen) {
      setForm({
        title: '',
        description: '',
        priority: DEFAULT_DELEGATION_PRIORITY,
        category: DEFAULT_DELEGATION_CATEGORY,
        assigned_to_email: '',
        assigned_to_name: '',
        assigned_to_department: 'General',
        deadlineDate: getTomorrowIST(),
        deadlineTime: '18:00',
        subtasks: []
      });
      setCategorySearch('');
      setErrorMsg('');
      setSuccessMsg('');
      return;
    }

    setForm(prev => ({ ...prev, deadlineDate: getTomorrowIST() }));

    let active = true;
    const scopeKey = tenantId || 'default';
    const cacheKey = `delegation_custom_cats_${scopeKey}`;
    try {
      const raw = window.localStorage.getItem(cacheKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setCustomCategories(mergeCustomCategories(parsed));
      }
    } catch (_) {}
    getTenantCustomDelegationCategories(tenantId || undefined)
      .then(res => {
        if (active && res?.success && Array.isArray(res.categories)) {
          const merged = mergeCustomCategories(res.categories);
          setCustomCategories(merged);
          try { window.localStorage.setItem(cacheKey, JSON.stringify(merged)); } catch (_) {}
        }
      })
      .catch(() => {});

    if (Array.isArray(teamMembers) && teamMembers.length > 0) {
      setEmployeesList(teamMembers);
    } else {
      setLoadingEmployees(true);
      getEmployeesMaster(tenantId || undefined, userCompany || undefined)
        .then(emps => {
          if (active && Array.isArray(emps)) {
            setEmployeesList(emps);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (active) setLoadingEmployees(false);
        });
    }

    return () => { active = false; };
  }, [isOpen, tenantId, userCompany, teamMembers]);

  const handleAddSubtask = () => {
    setForm(prev => ({
      ...prev,
      subtasks: [...prev.subtasks, { id: Date.now(), title: '', is_completed: false }]
    }));
  };

  const handleSubtaskChange = (index, value) => {
    setForm(prev => {
      const updated = [...prev.subtasks];
      updated[index] = { ...updated[index], title: value };
      return { ...prev, subtasks: updated };
    });
  };

  const handleRemoveSubtask = (index) => {
    setForm(prev => ({
      ...prev,
      subtasks: prev.subtasks.filter((_, i) => i !== index)
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!form.title.trim()) {
      setErrorMsg('Please enter a task title.');
      return;
    }
    if (!form.assigned_to_email) {
      setErrorMsg('Please select a colleague to assign this task to.');
      return;
    }
    if (!form.deadlineDate) {
      setErrorMsg('Please select a due deadline date.');
      return;
    }

    setSubmitting(true);
    try {
      const deadlineIso = new Date(`${form.deadlineDate}T${form.deadlineTime || '18:00'}:00+05:30`).toISOString();
      const cleanSubtasks = form.subtasks.filter(s => s.title && s.title.trim() !== '');

      const payload = {
        title: form.title.trim(),
        description: form.description.trim(),
        priority: form.priority,
        category: form.category,
        delegated_by_id: userId || null,
        delegated_by_name: userName || 'Delegator',
        delegated_by_email: userEmail || '',
        assigned_to_name: form.assigned_to_name || 'Assignee',
        assigned_to_email: form.assigned_to_email,
        assigned_to_department: form.assigned_to_department || 'General',
        deadline: deadlineIso,
        subtasks: cleanSubtasks
      };

      const res = await createDelegationTask(payload, tenantId || undefined);
      if (res?.success) {
        const codeSuffix = res?.data?.task_code ? ` (${res.data.task_code})` : '';
        setSuccessMsg(`✅ Task${codeSuffix} successfully delegated to ${form.assigned_to_name}!`);
        window.dispatchEvent(new CustomEvent('delegation_task_updated'));
        if (onTaskCreated) onTaskCreated(res.data);
        setTimeout(() => {
          onClose();
        }, 1200);
      } else {
        setErrorMsg(res?.error || 'Failed to create task. Please try again.');
      }
    } catch (err) {
      setErrorMsg(err?.message || 'Error assigning task. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="bg-surface border border-line rounded-2xl shadow-2xl w-full max-w-[620px] max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 bg-gradient-to-br from-sky-600 to-sky-700 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
              <Users size={18} className="text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="m-0 text-base font-bold text-white truncate">
                Assign New Delegation Task
              </h2>
              <p className="m-0 text-xs text-white/85 truncate">
                Delegate work directly to any colleague with deadlines &amp; checkpoints
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-4 sm:p-5 flex flex-col gap-4">
          {errorMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-[13px] flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="px-3.5 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[13px] font-semibold flex items-center gap-2">
              <Check size={16} className="shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Colleague Selection */}
          <div>
            <label className="block text-[13px] font-bold text-ink mb-1.5">
              Assign To Colleague *
            </label>
            <SearchableEmployeeSelect
              employees={employeesList}
              selectedEmail={form.assigned_to_email}
              placeholder="Search colleague by name, email, department..."
              onSelect={(emp) => {
                if (!emp) {
                  setForm(prev => ({
                    ...prev,
                    assigned_to_email: '',
                    assigned_to_name: '',
                    assigned_to_department: 'General'
                  }));
                } else {
                  setForm(prev => ({
                    ...prev,
                    assigned_to_email: emp.email,
                    assigned_to_name: emp.name || emp.emp_name,
                    assigned_to_department: emp.department || 'General'
                  }));
                }
              }}
            />
            {form.assigned_to_name && (
              <p className="mt-1.5 mb-0 text-xs text-sky-600 dark:text-sky-400 font-semibold flex items-center gap-1">
                <Check size={13} className="shrink-0" />
                <span>Selected: {form.assigned_to_name} ({form.assigned_to_email}) — {form.assigned_to_department}</span>
              </p>
            )}
          </div>

          {/* Task Title */}
          <div>
            <label className="block text-[13px] font-bold text-ink mb-1.5">
              Task Title *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Prepare GST reconciliation & file return"
              value={form.title}
              onChange={e => setForm(prev => ({ ...prev, title: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 transition"
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-[13px] font-bold text-ink mb-1.5">
              Instructions &amp; Deliverables (SOP)
            </label>
            <textarea
              rows={3}
              placeholder="Provide context, required actions, expected outcome..."
              value={form.description}
              onChange={e => setForm(prev => ({ ...prev, description: e.target.value }))}
              className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none resize-y focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 transition"
            />
          </div>

          {/* Priority & Category Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="flex items-center gap-1.5 text-[13px] font-bold text-ink mb-1.5">
                <Flag size={13} className="text-amber-500 shrink-0" />
                <span>Priority Level *</span>
              </label>
              <select
                value={form.priority}
                onChange={e => setForm(prev => ({ ...prev, priority: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 transition"
              >
                {DELEGATION_PRIORITY_ORDER.map(key => {
                  const cfg = DELEGATION_PRIORITY_CONFIG[key];
                  return (
                    <option key={key} value={key}>{cfg.icon} {cfg.label}</option>
                  );
                })}
              </select>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[13px] font-bold text-ink mb-1.5">
                <Folder size={13} className="text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Category</span>
              </label>
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-line bg-canvas focus-within:border-sky-500 transition">
                  <Search size={12} className="text-muted shrink-0" />
                  <input
                    type="text"
                    placeholder="Search or type custom category..."
                    value={categorySearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCategorySearch(val);
                      const matched = filterDelegationCategoryGroups(val, customCategories);
                      const firstMatch = matched[0]?.categories?.[0];
                      if (firstMatch && !matched.some(g => g.categories.includes(form.category))) {
                        setForm(prev => ({ ...prev, category: firstMatch }));
                      }
                    }}
                    className="border-none outline-none bg-transparent w-full text-xs text-ink"
                  />
                  {canAddCustomCat && (
                    <button
                      type="button"
                      disabled={addingCustomCat}
                      onClick={async () => {
                        if (addingCustomCat) return;
                        setAddingCustomCat(true);
                        try {
                          const nextList = mergeCustomCategories([...customCategories, trimmedCategorySearch]);
                          setCustomCategories(nextList);
                          setForm(prev => ({ ...prev, category: trimmedCategorySearch }));
                          setCategorySearch('');
                          const res = await addTenantCustomDelegationCategory(
                            { categoryName: trimmedCategorySearch, createdByName: userName, createdByEmail: userEmail },
                            tenantId || undefined
                          );
                          if (res?.success && Array.isArray(res.categories)) {
                            const synced = mergeCustomCategories(res.categories);
                            setCustomCategories(synced);
                            setForm(prev => ({ ...prev, category: res.category || trimmedCategorySearch }));
                            try { window.localStorage.setItem(`delegation_custom_cats_${tenantId || 'default'}`, JSON.stringify(synced)); } catch (_) {}
                            window.dispatchEvent(new CustomEvent('delegation_categories_updated', {
                              detail: { tenantId: tenantId || undefined, categories: synced }
                            }));
                          }
                        } finally {
                          setAddingCustomCat(false);
                        }
                      }}
                      className="border border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400 rounded px-2 py-0.5 text-[11px] font-bold hover:bg-blue-500/20 transition whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-wait"
                    >
                      {addingCustomCat ? 'Adding...' : '+ Add'}
                    </button>
                  )}
                </div>
                <select
                  value={form.category}
                  onChange={e => setForm(prev => ({ ...prev, category: e.target.value }))}
                  className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 transition"
                >
                  {filteredCategoryGroups.length === 0 ? (
                    <option value={form.category}>Click + Add above to save &quot;{trimmedCategorySearch}&quot;</option>
                  ) : (
                    filteredCategoryGroups.map(group => (
                      <optgroup key={group.id} label={`${group.icon} ${group.domain}`}>
                        {group.categories.map(c => <option key={c} value={c}>{c}</option>)}
                      </optgroup>
                    ))
                  )}
                </select>
              </div>
            </div>
          </div>

          {/* Deadline Date & Time */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="flex items-center gap-1.5 text-[13px] font-bold text-ink mb-1.5">
                <Calendar size={13} className="text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Due Date (IST) *</span>
              </label>
              <input
                type="date"
                required
                value={form.deadlineDate}
                onChange={e => setForm(prev => ({ ...prev, deadlineDate: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 transition"
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[13px] font-bold text-ink mb-1.5">
                <Clock size={13} className="text-sky-600 dark:text-sky-400 shrink-0" />
                <span>Cutoff Time (IST)</span>
              </label>
              <input
                type="time"
                value={form.deadlineTime}
                onChange={e => setForm(prev => ({ ...prev, deadlineTime: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 transition"
              />
            </div>
          </div>

          {/* Subtasks / Milestones */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-[13px] font-bold text-ink tabular-nums">
                Checkpoints / Steps ({form.subtasks.length})
              </label>
              <button
                type="button"
                onClick={handleAddSubtask}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-canvas border border-line text-sky-600 dark:text-sky-400 text-xs font-semibold hover:border-sky-500/50 transition cursor-pointer"
              >
                <Plus size={13} />
                <span>Add Step</span>
              </button>
            </div>
            {form.subtasks.length > 0 && (
              <div className="flex flex-col gap-2">
                {form.subtasks.map((st, idx) => (
                  <div key={st.id || idx} className="flex items-center gap-2">
                    <span className="text-xs font-bold text-muted w-5 shrink-0 tabular-nums">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      placeholder={`Step ${idx + 1}...`}
                      value={st.title}
                      onChange={e => handleSubtaskChange(idx, e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-md border border-line bg-canvas text-ink text-[13px] outline-none focus:border-sky-500 transition"
                    />
                    <button
                      type="button"
                      aria-label={`Remove step ${idx + 1}`}
                      onClick={() => handleRemoveSubtask(idx)}
                      className="p-1 text-red-500 hover:bg-red-500/10 rounded transition cursor-pointer shrink-0"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer Submit */}
          <div className="flex items-center justify-end gap-2.5 pt-3.5 mt-1 border-t border-line shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2 rounded-lg border border-line bg-transparent text-muted hover:text-ink text-[13px] font-semibold transition cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-gradient-to-br from-sky-600 to-sky-700 hover:from-sky-500 hover:to-sky-600 text-white text-[13px] font-bold shadow-sm transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {submitting ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
              <span>{submitting ? 'Assigning...' : 'Assign Task Now'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
