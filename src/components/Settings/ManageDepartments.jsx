'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { createClient } from '@/utils/supabase/client';
import { logAuditAction } from '@/app/actions/audit';
import { Trash2, Plus, Search, Building2, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

export default function ManageDepartments() {
  const supabase = useMemo(() => createClient(), []);
  
  const [departments, setDepartments] = useState([]);
  const [newDeptName, setNewDeptName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const loadDepartments = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const { data, error } = await supabase
        .from('departments')
        .select('*')
        .order('name', { ascending: true });
      if (error) throw error;
      setDepartments(data || []);
    } catch (err) {
      console.error(err);
      const isMissingTable = err.message && (
        err.message.includes('public.departments') || 
        err.message.includes('"departments" does not exist') ||
        err.message.includes('relation "departments" does not exist')
      );
      if (isMissingTable) {
        setErrorMsg('Setup Required: The "departments" table does not exist in your Supabase database. Please execute the SQL script in your Supabase SQL Editor to create and pre-populate the table.');
      } else {
        setErrorMsg('Failed to load departments: ' + err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDepartments();
  }, []);

  const handleAddDept = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    const trimmed = newDeptName.trim();
    if (!trimmed) return;

    // Check client-side duplicate
    if (departments.some(d => d.name.toLowerCase() === trimmed.toLowerCase())) {
      setErrorMsg('Department already exists!');
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase
        .from('departments')
        .insert([{ name: trimmed }]);
      if (error) throw error;

      setNewDeptName('');
      setSuccessMsg(`Department "${trimmed}" added successfully!`);
      try {
        logAuditAction('Create Department', `Added new department: "${trimmed}"`);
      } catch (e) { console.error('Audit Log failed', e); }
      loadDepartments();
    } catch (err) {
      console.error(err);
      setErrorMsg('Failed to add department: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteDept = async (deptId, deptName) => {
    if (!(await crmConfirm(`Are you sure you want to delete the department "${deptName}"? This might affect users or requirements assigned to this department.`))) {
      return;
    }

    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase
        .from('departments')
        .delete()
        .eq('id', deptId);
      if (error) throw error;

      setSuccessMsg(`Department "${deptName}" deleted successfully.`);
      try {
        logAuditAction('Delete Department', `Deleted department: "${deptName}"`);
      } catch (e) { console.error('Audit Log failed', e); }
      loadDepartments();
    } catch (err) {
      console.error(err);
      setErrorMsg('Failed to delete department: ' + err.message);
    }
  };

  const filteredDepts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return departments;
    return departments.filter(d => d.name.toLowerCase().includes(q));
  }, [departments, searchQuery]);

  return (
    <div data-settings-page="" className="min-w-0 w-full h-full box-border flex flex-col gap-3.5 md:gap-6 p-0">
      {/* Header */}
      <div data-panel-toolbar="" className="flex items-start justify-between border-b border-solid border-line pb-3 md:pb-4">
        <div>
          <h2 className="m-0 flex items-center gap-2 text-base md:text-xl font-bold tracking-tight text-ink">
            <Building2 size={22} className="text-accent shrink-0" /> Manage Departments
          </h2>
          <p className="hidden md:block m-0 mt-1 text-xs text-muted">
            Configure CRM-wide company departments. Syncs instantly with recruitment requirements and team creation.
          </p>
        </div>
      </div>

      {/* Messages */}
      {errorMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-solid border-rose-500/25 bg-rose-500/10 px-4 py-3 text-sm text-[var(--spc-view-danger)]">
          <AlertCircle size={16} className="shrink-0" /> {errorMsg}
        </div>
      )}
      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-solid border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-[var(--spc-view-success)]">
          <CheckCircle2 size={16} className="shrink-0" /> {successMsg}
        </div>
      )}

      {/* Control Panel: Add & Filter */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-5">
        {/* Add Form */}
        <div className="crm-saas-card flex flex-col gap-3 md:gap-4 p-3 md:p-5">
          <h3 className="m-0 text-sm font-semibold text-ink">Add New Department</h3>
          <form onSubmit={handleAddDept} className="flex flex-col sm:flex-row gap-2">
            <input
              className="crm-saas-input w-full sm:flex-1 min-w-0 border border-solid border-line bg-surface px-3 py-2 text-sm text-ink"
              type="text"
              placeholder="e.g. Finance, PPC, Tool Room..."
              value={newDeptName}
              onChange={e => setNewDeptName(e.target.value)}
              required
              disabled={saving}
            />
            <button
              type="submit"
              disabled={saving || !newDeptName.trim()}
              className="crm-saas-btn-primary w-full sm:w-auto justify-center shrink-0 inline-flex cursor-pointer items-center gap-1.5 border-0 px-4 py-2 text-sm disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add
            </button>
          </form>
        </div>

        {/* Filter Input */}
        <div className="crm-saas-card flex flex-col gap-3 md:gap-4 p-3 md:p-5">
          <h3 className="m-0 text-sm font-semibold text-ink">Filter Departments</h3>
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              className="crm-saas-input box-border w-full min-w-0 border border-solid border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink"
              type="text"
              placeholder="Search department by name..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Main List */}
      <div className="crm-saas-card flex flex-1 flex-col overflow-hidden">
        <div className="flex justify-between border-b border-solid border-line bg-raised px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted">
          <span>Department Name</span>
          <span className="tabular-nums">{filteredDepts.length} Action</span>
        </div>

        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex h-full min-h-[200px] items-center justify-center gap-2 text-sm text-muted">
              <Loader2 size={20} className="animate-spin text-accent" /> Loading departments...
            </div>
          ) : filteredDepts.length === 0 ? (
            <div className="flex h-full min-h-[200px] items-center justify-center text-sm italic text-muted">
              No departments found.
            </div>
          ) : (
            filteredDepts.map(dept => (
              <div
                data-panel-toolbar=""
                key={dept.id}
                className="flex items-center justify-between border-b border-solid border-line px-3 py-2.5 md:px-4 md:py-3 transition-colors last:border-b-0 hover:bg-raised/60"
              >
                <span className="text-sm font-medium text-ink">{dept.name}</span>
                <button
                  onClick={() => handleDeleteDept(dept.id, dept.name)}
                  className="inline-flex cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent p-1.5 text-[var(--spc-view-danger)] transition-colors hover:bg-rose-500/10"
                  title={`Delete ${dept.name}`}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
