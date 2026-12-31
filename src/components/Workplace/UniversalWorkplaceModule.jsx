'use client';

import React, { useState, useEffect, useRef, useTransition, useMemo } from 'react';
import { GitMerge, Plus, Clock, CheckSquare, Settings, Trash2, RotateCcw, ArrowUp, ArrowDown, PlayCircle, FileText, ListPlus, Tag, XCircle, RefreshCw, Search, Check, Square, Users, X, Building2, MapPin } from 'lucide-react';
import { getDesignations } from '@/app/actions/designation';
import { getEmployeesMaster } from '@/app/actions/employee';
import { getWorkflowDefinitions, createWorkflowDefinition, addWorkflowStage, deleteWorkflowDefinition, restoreWorkflowDefinition, mapStageField, purgeWorkflowDefinition, getWorkflowInstances, startWorkflowInstance, advanceWorkflowInstance, setWorkflowPlanningMode, importWorkflowDefinition, reorderWorkflowStages, updateWorkflowStageField } from '@/app/actions/workflowEngine';
import { CRMTabs } from '@/components/common/CRMDesignSystem';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { formatBranchStandard } from '@/utils/branchAccess';
import { tatHours, formatWorkflowIST, workflowVariance } from '@/utils/workflowTiming.mjs';

const isUUID = val => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(String(val || ''));

function StageEmployeeMultiSelect({ employees = [], selectedIds = [], onChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const wrapperRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    function handleClickOutside(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const activeEmployees = useMemo(() => {
    return (employees || []).filter(e => {
      const status = String(e.emp_status || e.status || 'Active').toLowerCase();
      return !['inactive', 'terminated', 'resigned', 'trash'].includes(status);
    });
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    if (!searchQuery.trim()) return activeEmployees;
    const q = searchQuery.toLowerCase().trim();
    return activeEmployees.filter(e => {
      const name = String(e.emp_name || e.name || '').toLowerCase();
      const code = String(e.emp_code || '').toLowerCase();
      const desig = String(e.designation_name || e.designation || '').toLowerCase();
      const email = String(e.email || e.work_email || '').toLowerCase();
      return name.includes(q) || code.includes(q) || desig.includes(q) || email.includes(q);
    });
  }, [activeEmployees, searchQuery]);

  const selectedEmployees = useMemo(() => {
    return (employees || []).filter(e => selectedIds.includes(e.id));
  }, [employees, selectedIds]);

  const toggleEmployee = (emp) => {
    let nextIds;
    if (selectedIds.includes(emp.id)) {
      nextIds = selectedIds.filter(id => id !== emp.id);
    } else {
      nextIds = [...selectedIds, emp.id];
    }
    const nextObjs = (employees || []).filter(e => nextIds.includes(e.id));
    onChange(nextIds, nextObjs);
  };

  const removeEmployee = (empId, e) => {
    e.stopPropagation();
    const nextIds = selectedIds.filter(id => id !== empId);
    const nextObjs = (employees || []).filter(e => nextIds.includes(e.id));
    onChange(nextIds, nextObjs);
  };

  const handleSelectAllFiltered = (e) => {
    e.preventDefault();
    const filteredIds = filteredEmployees.map(emp => emp.id);
    const mergedIds = Array.from(new Set([...selectedIds, ...filteredIds]));
    const nextObjs = (employees || []).filter(e => mergedIds.includes(e.id));
    onChange(mergedIds, nextObjs);
  };

  const handleClearAll = (e) => {
    e.preventDefault();
    onChange([], []);
  };

  return (
    <div ref={wrapperRef} className="relative w-full">
      {/* Selected Employee Badges / Chips */}
      {selectedEmployees.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-1.5 p-1.5 bg-surface border border-solid border-line rounded-md">
          <div className="flex items-center gap-1.5 w-full mb-1">
            <span className="text-[0.72rem] font-bold text-blue-600 bg-blue-500/10 px-1.5 py-0.5 rounded-[10px] tabular-nums">
              {selectedEmployees.length} Employee{selectedEmployees.length > 1 ? 's' : ''} Selected
            </span>
            <div className="ml-auto flex gap-2">
              <button
                type="button"
                onClick={handleClearAll}
                className="text-[0.7rem] text-red-500 hover:text-red-600 bg-transparent border-0 cursor-pointer p-0 underline"
              >
                Clear All
              </button>
            </div>
          </div>
          {selectedEmployees.map(emp => (
            <span
              key={emp.id}
              className="inline-flex items-center gap-1.5 bg-blue-500/10 border border-solid border-blue-500/30 rounded-[5px] px-2 py-0.5 text-xs text-blue-700 font-semibold"
            >
              <span>{emp.emp_name || emp.name} {emp.emp_code ? `(${emp.emp_code})` : ''}</span>
              <button
                type="button"
                onClick={(e) => removeEmployee(emp.id, e)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0 flex items-center"
                title="Remove"
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Search Input Box */}
      <div
        onClick={() => {
          setIsOpen(true);
          inputRef.current?.focus();
        }}
        className={`flex items-center gap-2 bg-surface border border-solid rounded-md px-2.5 py-1.5 cursor-text transition-all ${
          isOpen
            ? 'border-blue-600 shadow-[0_0_0_3px_rgba(37,99,235,0.12)]'
            : 'border-line-strong'
        }`}
      >
        <Search size={14} className="text-muted shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={searchQuery}
          onChange={e => {
            setSearchQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          placeholder={selectedIds.length > 0 ? "Search more employees by name / code..." : "Search & Select employee by name, code (e.g. 50775)..."}
          className="flex-1 border-0 outline-none bg-transparent text-[0.85rem] text-ink"
        />
        {selectedIds.length > 0 && (
          <span className="text-xs font-semibold text-blue-600 bg-blue-500/15 px-1.5 py-0.5 rounded tabular-nums">
            {selectedIds.length}
          </span>
        )}
      </div>

      {/* Floating Dropdown List */}
      {isOpen && (
        <div className="absolute top-[calc(100%+4px)] left-0 right-0 z-[1000] bg-surface border border-solid border-line-strong rounded-lg shadow-[0_10px_25px_-5px_rgba(0,0,0,0.15),0_8px_10px_-6px_rgba(0,0,0,0.1)] max-h-[260px] flex flex-col">
          {/* Header Actions */}
          <div className="flex justify-between items-center px-3 py-1.5 bg-canvas border-0 border-b border-solid border-line text-[0.72rem] text-muted rounded-t-lg">
            <span className="tabular-nums">Showing {filteredEmployees.length} employee{filteredEmployees.length !== 1 ? 's' : ''}</span>
            <div className="flex gap-2.5">
              {filteredEmployees.length > 0 && (
                <button
                  type="button"
                  onClick={handleSelectAllFiltered}
                  className="bg-transparent border-0 text-blue-600 hover:underline cursor-pointer font-semibold p-0"
                >
                  Select All
                </button>
              )}
              {selectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="bg-transparent border-0 text-red-500 hover:underline cursor-pointer font-semibold p-0"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* List Items */}
          <div className="overflow-y-auto flex-1 py-1">
            {filteredEmployees.length === 0 ? (
              <div className="p-3 text-center text-muted text-[0.8rem]">
                No employees matching &quot;{searchQuery}&quot;
              </div>
            ) : (
              filteredEmployees.map(emp => {
                const isSelected = selectedIds.includes(emp.id);
                return (
                  <div
                    key={emp.id}
                    onClick={() => toggleEmployee(emp)}
                    className={`flex items-center gap-2 px-3 py-2 cursor-pointer transition-colors border-0 border-l-[3px] border-solid ${
                      isSelected
                        ? 'bg-blue-500/10 border-l-blue-600'
                        : 'bg-transparent border-l-transparent hover:bg-canvas'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => {}}
                      className="cursor-pointer border-0 accent-blue-600"
                    />
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center text-[0.65rem] font-bold shrink-0 ${
                        isSelected
                          ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)]'
                          : 'bg-raised text-muted'
                      }`}
                    >
                      {(emp.emp_name || emp.name || 'U').charAt(0).toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className={`text-[0.82rem] text-ink whitespace-nowrap overflow-hidden text-ellipsis ${isSelected ? 'font-bold' : 'font-medium'}`}>
                        {emp.emp_name || emp.name}
                        {emp.emp_code && (
                          <span className="ml-1.5 text-[0.72rem] text-muted font-medium tabular-nums">
                            ({emp.emp_code})
                          </span>
                        )}
                      </div>
                      <div className="text-[0.7rem] text-muted whitespace-nowrap overflow-hidden text-ellipsis">
                        {emp.designation_name || emp.designation || 'Staff'}
                        {emp.department && ` • ${emp.department}`}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer Done Button */}
          <div className="px-3 py-1.5 bg-canvas border-0 border-t border-solid border-line flex justify-end rounded-b-lg">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="px-2.5 py-1 text-xs font-semibold bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] hover:opacity-90 border-0 rounded cursor-pointer transition-opacity tabular-nums"
            >
              Done ({selectedIds.length} Selected)
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function UniversalWorkplaceModule({ moduleAccess = {}, userRole = '', initialSubTab = 'active', onSubTabChange = null }) {
  const [workflowFilter, setWorkflowFilter] = useState(initialSubTab || 'active'); // 'active' | 'tracker' | 'trash'

  // Data states
  const [designations, setDesignations] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [workflows, setWorkflows] = useState([]);
  const [workflowPending, startWorkflowTransition] = useTransition();
  const workflowBusy = useRef(false);
  const [workflowError, setWorkflowError] = useState('');
  const [legacyWorkflowNotice, setLegacyWorkflowNotice] = useState(false);
  const [stageInputs, setStageInputs] = useState({});
  const [stageApprovals, setStageApprovals] = useState({});
  const launchRequestKey = useRef(null);

  // Modals
  const [showAddWorkflowModal, setShowAddWorkflowModal] = useState(false);
  const [workflowForm, setWorkflowForm] = useState({
    workflow_name: '',
    workflow_code: '',
    category: 'PRODUCTION',
    description: '',
    planning_mode: 'ACTUAL_PLUS_TAT',
    company_tenant: 'TNT00002',
    branch_code: 'All'
  });

  // Stage Planner Modal & Trash State
  const [selectedWfForStages, setSelectedWfForStages] = useState(null);
  const [stageForm, setStageForm] = useState({
    stage_name: '',
    execution_type: 'SEQUENTIAL',
    tat_value: 24,
    tat_unit: 'HOURS',
    planned_tat_hours: 24,
    assignee_type: 'BY_DESIGNATION',
    assigned_designation_id: '',
    assigned_employee_id: '',
    assigned_employee_ids: [],
    assigned_employees: [],
    approval_required: false,
    approver_designation_id: ''
  });

  // Stage Field Mapping State
  const [expandedStageId, setExpandedStageId] = useState(null);
  const [fieldForm, setFieldForm] = useState({
    field_name: '',
    data_type: 'TEXT',
    is_required: true,
    snapshot_mode: 'LIVE_REFERENCE'
  });
  const [editingField, setEditingField] = useState(null);

  // Centered Delete Modal States
  const [deleteConfirmWf, setDeleteConfirmWf] = useState(null);
  const [purgeConfirmWf, setPurgeConfirmWf] = useState(null);

  // Live Workflow Instance Execution State
  const [liveInstances, setLiveInstances] = useState([]);
  const [trackerSearch, setTrackerSearch] = useState('');
  const [highlightedInstanceId, setHighlightedInstanceId] = useState('');
  const [liveLaunchWf, setLiveLaunchWf] = useState(null);
  const [liveForm, setLiveForm] = useState({ reference_no: '', customer_name: '', notes: '' });

  useEffect(() => {
    if (initialSubTab && ['active', 'tracker', 'trash'].includes(initialSubTab)) {
      setWorkflowFilter(initialSubTab);
    }
  }, [initialSubTab]);

  useEffect(() => {
    return subscribeModuleDeepLink('workplace', (payload) => {
      if (!payload) return;
      const targetTab = ['active', 'tracker', 'trash'].includes(payload.tab) ? payload.tab : 'tracker';
      setWorkflowFilter(targetTab);
      if (typeof onSubTabChange === 'function') {
        onSubTabChange(targetTab);
      }
      if (payload.q !== undefined) {
        setTrackerSearch(String(payload.q || ''));
      }
      if (payload.instanceId) {
        setHighlightedInstanceId(String(payload.instanceId));
      }
    });
  }, []);

  const handleFilterChange = (filter) => {
    setWorkflowFilter(filter);
    if (typeof onSubTabChange === 'function') {
      onSubTabChange(filter);
    }
  };

  const workflowRequest = async (operation) => {
    if (workflowBusy.current) throw new Error('A workflow operation is still running');
    workflowBusy.current = true;
    setWorkflowError('');
    try {
      return await new Promise((resolve, reject) => {
        startWorkflowTransition(async () => {
          try { resolve(await operation()); }
          catch (err) { setWorkflowError(err.message); reject(err); }
        });
      });
    } finally { workflowBusy.current = false; }
  };

  const findPersistedMatch = (list, wf) => {
    if (!wf) return null;
    if (wf.persisted && isUUID(wf.id)) {
      return list.find(w => w.persisted && String(w.id) === String(wf.id)) || wf;
    }
    return list.find(w =>
      w.persisted &&
      w.status !== 'DELETED' &&
      w.workflow_code === wf.workflow_code &&
      (!wf.tenant_id || !w.tenant_id || w.tenant_id === wf.tenant_id)
    ) || null;
  };

  const acceptWorkflow = (wf) => {
    setWorkflows(prev => prev.map(w => String(w.id) === String(wf.id) ? wf : w));
    setSelectedWfForStages(prev => prev && String(prev.id) === String(wf.id) ? wf : prev);
  };

  const loadWorkflowData = async () => {
    try {
      const [serverWorkflows, instances] = await Promise.all([
        getWorkflowDefinitions(),
        getWorkflowInstances()
      ]);
      setWorkflows(prev => {
        const swList = serverWorkflows || [];
        const nonPersisted = prev.filter(w => !w.persisted && !swList.some(sw => sw.status !== 'DELETED' && sw.workflow_code === w.workflow_code));
        return [...swList, ...nonPersisted];
      });
      setLiveInstances(instances || []);
    } catch (err) {
      setWorkflowError(err.message || 'Could not load workflows');
    }
  };

  useEffect(() => {
    let isMounted = true;

    // 1. Instantly merge cached/local workflows so page has data from millisecond 0
    try {
      const stored = JSON.parse(localStorage.getItem('crm_custom_workflows') || '[]');
      if (Array.isArray(stored) && isMounted) {
        setLegacyWorkflowNotice(stored.some(w => w?.stages?.length));
        setWorkflows(prev => [...prev, ...stored.filter(w => w?.id && !prev.some(p => p.id === w.id))
          .map(w => ({ ...w, persisted: false }))]);
      }
    } catch {}

    // 2. Fetch server workflows and instances in parallel immediately without blocking UI
    loadWorkflowData();

    // 3. Fetch designations & employees asynchronously in the background for stage configurator modal
    Promise.all([
      getDesignations(),
      getEmployeesMaster()
    ]).then(([desigData, empData]) => {
      if (isMounted) {
        setDesignations(desigData || []);
        setEmployees(empData || []);
      }
    }).catch(e => {
      console.warn('Background role assignments load:', e?.message);
    });

    return () => { isMounted = false; };
  }, []);

  const handleOpenConfigureStages = async (wf) => {
    const existingPersisted = findPersistedMatch(workflows, wf);
    const targetWf = existingPersisted || wf;
    setSelectedWfForStages(targetWf);

    if (!targetWf.persisted || !targetWf.workflow_versions?.[0]?.id || !isUUID(targetWf.workflow_versions?.[0]?.id)) {
      try {
        const res = await workflowRequest(() => importWorkflowDefinition(targetWf));
        if (res?.workflow) {
          setSelectedWfForStages(res.workflow);
          setWorkflows(prev => [res.workflow, ...prev.filter(w => String(w.id) !== String(res.workflow.id) && String(w.id) !== String(targetWf.id))]);
        }
      } catch (err) {
        console.warn('Auto-save workflow on open configure stages:', err?.message);
      }
    }
  };

  const handleSaveStage = async (e) => {
    e.preventDefault();
    if (!selectedWfForStages) return;
    try {
      let currentWf = selectedWfForStages;
      if (!currentWf.persisted || !currentWf.workflow_versions?.[0]?.id || !isUUID(currentWf.workflow_versions?.[0]?.id)) {
        const existingPersisted = findPersistedMatch(workflows, currentWf);
        if (existingPersisted && existingPersisted.workflow_versions?.[0]?.id) {
          currentWf = existingPersisted;
          setSelectedWfForStages(currentWf);
        } else {
          try {
            const importRes = await workflowRequest(() => importWorkflowDefinition(currentWf));
            if (importRes?.workflow) {
              const previousId = currentWf.id;
              currentWf = importRes.workflow;
              setSelectedWfForStages(currentWf);
              setWorkflows(prev => [currentWf, ...prev.filter(w => String(w.id) !== String(currentWf.id) && String(w.id) !== String(previousId))]);
            }
          } catch (e) {
            console.warn('Auto-save before stage creation:', e?.message);
          }
        }
      }
      const verId = currentWf.workflow_versions?.[0]?.id;
      if (!verId || !isUUID(verId)) {
        throw new Error('Unable to resolve a valid workflow version. Please refresh the page and try again.');
      }
      const approverDesig = designations.find(d => d.id === stageForm.approver_designation_id);
      const workerDesig = designations.find(d => d.id === stageForm.assigned_designation_id);

      const selectedEmpIds = Array.isArray(stageForm.assigned_employee_ids) && stageForm.assigned_employee_ids.length > 0
        ? stageForm.assigned_employee_ids
        : (stageForm.assigned_employee_id ? [stageForm.assigned_employee_id] : []);
      const selectedEmpObjs = employees.filter(e => selectedEmpIds.includes(e.id));
      const firstWorkerEmp = selectedEmpObjs[0] || employees.find(e => e.id === stageForm.assigned_employee_id);
      const combinedWorkerNames = selectedEmpObjs.length > 0
        ? selectedEmpObjs.map(e => (e.emp_name || e.name || '') + (e.emp_code ? ` (${e.emp_code})` : '')).filter(Boolean).join(', ')
        : (firstWorkerEmp?.emp_name || '');

      if (stageForm.assignee_type === 'SPECIFIC_EMPLOYEE' && selectedEmpIds.length === 0) {
        alert('Please select at least one assigned employee for this stage.');
        return;
      }

      const stageIndex = (selectedWfForStages.stages || []).length;
      const canonicalCode = `S${String(stageIndex).padStart(2, '0')}`;

      const val = stageForm.tat_value;
      const unit = stageForm.tat_unit || 'HOURS';
      let hours = tatHours(val, unit);
      let displayStr = `${val} Hours`;

      if (unit === 'MINUTES') {
        hours = tatHours(val, unit);
        displayStr = `${val} Mins`;
      } else if (unit === 'DAYS') {
        hours = val * 24;
        displayStr = `${val} Days`;
      } else {
        displayStr = `${val} Hours`;
      }

      let defaultFields = [];
      if (stageIndex === 0) {
        defaultFields = [
          { field_name: 'Item & Material Name', field_key: 'item_name', data_type: 'TEXT', is_required: true, snapshot_mode: 'STAGE_SNAPSHOT' },
          { field_name: 'Required Quantity', field_key: 'req_qty', data_type: 'NUMBER', is_required: true, snapshot_mode: 'LIVE_REFERENCE' },
          { field_name: 'Target Priority', field_key: 'priority', data_type: 'TEXT', is_required: false, snapshot_mode: 'LIVE_REFERENCE' }
        ];
      } else if (stageIndex === 1) {
        defaultFields = [
          { field_name: 'Quality Inspection Verdict', field_key: 'quality_verdict', data_type: 'TEXT', is_required: true, snapshot_mode: 'STAGE_SNAPSHOT' },
          { field_name: 'Inspector Remarks', field_key: 'inspector_remarks', data_type: 'TEXT', is_required: false, snapshot_mode: 'LIVE_REFERENCE' }
        ];
      }

      const createdStage = await workflowRequest(() => addWorkflowStage(verId, {
        ...stageForm,
        planned_tat_hours: hours,
        tat_formatted_display: displayStr,
        stage_code: canonicalCode,
        stage_order: stageIndex + 1,
        fields: defaultFields,
        approver_designation_name: approverDesig?.designation_name || '',
        assigned_designation_name: workerDesig?.designation_name || '',
        assigned_employee_id: firstWorkerEmp?.id || selectedEmpIds[0] || null,
        assigned_employee_name: combinedWorkerNames,
        assigned_employee_ids: selectedEmpIds,
        assigned_employees: selectedEmpObjs.map(e => ({
          id: e.id,
          emp_name: e.emp_name || e.name,
          emp_code: e.emp_code,
          designation_name: e.designation_name || e.designation
        }))
      }));

      createdStage.stage_code = canonicalCode;
      createdStage.tat_formatted_display = displayStr;
      createdStage.planned_tat_hours = hours;
      createdStage.assigned_employee_ids = selectedEmpIds;
      createdStage.assigned_employees = selectedEmpObjs.map(e => ({
        id: e.id,
        emp_name: e.emp_name || e.name,
        emp_code: e.emp_code,
        designation_name: e.designation_name || e.designation
      }));
      createdStage.assigned_employee_name = combinedWorkerNames;

      const updatedStages = [...(currentWf.stages || []), createdStage];
      const updatedWf = { ...currentWf, stages: updatedStages, persisted: true };

      setSelectedWfForStages(updatedWf);
      setWorkflows(prev => {
        const filtered = prev.filter(w => String(w.id) !== String(updatedWf.id));
        return [updatedWf, ...filtered];
      });

      setStageForm({
        stage_name: '',
        execution_type: 'SEQUENTIAL',
        tat_value: 24,
        tat_unit: 'HOURS',
        planned_tat_hours: 24,
        assignee_type: 'BY_DESIGNATION',
        assigned_designation_id: '',
        assigned_employee_id: '',
        assigned_employee_ids: [],
        assigned_employees: [],
        approval_required: false,
        approver_designation_id: ''
      });

      alert(`Stage ${canonicalCode} ("${createdStage.stage_name}") added with TAT ${displayStr}!`);
    } catch (err) {
      alert('Error adding stage: ' + err.message);
    }
  };

  const handleAddStageField = async (stageId, e) => {
    e.preventDefault();
    if (!fieldForm.field_name || !selectedWfForStages) return;
    try {
      const newFld = await workflowRequest(() => mapStageField(stageId, fieldForm));
      const updatedStages = selectedWfForStages.stages.map(stg => {
        if (stg.id === stageId) {
          const existingFlds = stg.fields || [];
          return { ...stg, fields: [...existingFlds, newFld] };
        }
        return stg;
      });

      const updatedWf = { ...selectedWfForStages, stages: updatedStages };
      setSelectedWfForStages(updatedWf);
      setWorkflows(prev => prev.map(w => String(w.id) === String(updatedWf.id) ? updatedWf : w));

      setFieldForm({
        field_name: '',
        data_type: 'TEXT',
        is_required: true,
        snapshot_mode: 'LIVE_REFERENCE'
      });

      alert(`Field "${newFld.field_name}" added to Stage!`);
    } catch (err) {
      alert('Error mapping field: ' + err.message);
    }
  };

  const handleDeleteStageField = async (stageId, fieldId) => {
    try { acceptWorkflow(await workflowRequest(() => updateWorkflowStageField(stageId, fieldId, {}, true))); }
    catch (err) { setWorkflowError(err.message); }
  };

  const handleUpdateStageField = async (e) => {
    e.preventDefault();
    if (!editingField) return;
    try {
      acceptWorkflow(await workflowRequest(() => updateWorkflowStageField(editingField.stageId, editingField.fieldId, editingField)));
      setEditingField(null);
    } catch (err) { setWorkflowError(err.message); }
  };

  const moveStage = async (index, direction) => {
    if (!selectedWfForStages || workflowBusy.current) return;
    const stages = [...selectedWfForStages.stages];
    const target = index + direction;
    if (target < 0 || target >= stages.length) return;
    [stages[index], stages[target]] = [stages[target], stages[index]];
    try { acceptWorkflow(await workflowRequest(() => reorderWorkflowStages(selectedWfForStages.workflow_versions?.[0]?.id, stages.map(s => s.id)))); }
    catch (err) { setWorkflowError(err.message); }
  };
  const handleMoveStageUp = index => moveStage(index, -1);
  const handleMoveStageDown = index => moveStage(index, 1);

  const handleStartLiveExecution = async (e) => {
    e.preventDefault();
    if (!liveLaunchWf) return;
    try {
      launchRequestKey.current ||= crypto.randomUUID();
      const instance = await workflowRequest(() => startWorkflowInstance(liveLaunchWf.workflow_versions?.[0]?.id,
        { ...liveForm, request_key: launchRequestKey.current }));
      setLiveInstances(prev => [instance, ...prev.filter(i => i.id !== instance.id)]);
      setLiveLaunchWf(null);
      launchRequestKey.current = null;
      setLiveForm({ reference_no: '', customer_name: '', notes: '' });
      handleFilterChange('tracker');
    } catch (err) { setWorkflowError(err.message); }
  };

  const handleAdvanceStage = async (instId) => {
    const instance = liveInstances.find(i => i.id === instId);
    if (!instance?.current_stage?.stage_instance_id) return;
    const stageId = instance.current_stage.stage_instance_id;
    try {
      const saved = await workflowRequest(() => advanceWorkflowInstance(instId, stageId,
        stageInputs[stageId] || {}, !!stageApprovals[stageId]));
      setLiveInstances(prev => prev.map(i => i.id === saved.id ? saved : i));
    } catch (err) { setWorkflowError(err.message); }
  };

  const confirmSoftDelete = async () => {
    if (!deleteConfirmWf) return;
    try {
      await workflowRequest(() => deleteWorkflowDefinition(deleteConfirmWf.id));
      setWorkflows(prev => prev.map(w => w.id === deleteConfirmWf.id ? { ...w, status: 'DELETED' } : w));
      setDeleteConfirmWf(null);
    } catch (err) { setWorkflowError(err.message); }
  };

  const confirmPurgeDelete = async () => {
    if (!purgeConfirmWf) return;
    try {
      await workflowRequest(() => purgeWorkflowDefinition(purgeConfirmWf.id));
      setWorkflows(prev => prev.filter(w => w.id !== purgeConfirmWf.id));
      setPurgeConfirmWf(null);
    } catch (err) { setWorkflowError(err.message); }
  };

  const handleRestoreWorkflow = async (id) => {
    try {
      await workflowRequest(() => restoreWorkflowDefinition(id));
      setWorkflows(prev => prev.map(w => w.id === id ? { ...w, status: 'ACTIVE' } : w));
    } catch (err) { setWorkflowError(err.message); }
  };

  const handlePlanningMode = async (wf, mode) => {
    try { acceptWorkflow(await workflowRequest(() => setWorkflowPlanningMode(wf.id, mode))); }
    catch (err) { setWorkflowError(err.message); }
  };

  const handleImportWorkflow = async (wf) => {
    try {
      const result = await workflowRequest(() => importWorkflowDefinition(wf));
      setWorkflows(prev => [result.workflow, ...prev.filter(w => w.id !== wf.id)]);
    } catch (err) { setWorkflowError(err.message); }
  };

  const handleCreateWorkflow = async (e) => {
    e.preventDefault();
    try {
      const code = workflowForm.workflow_code.trim() || `WF-${workflowForm.category.slice(0, 4)}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
      const payload = {
        ...workflowForm,
        workflow_code: code,
        company_tenant: workflowForm.company_tenant || 'TNT00002',
        branch_code: workflowForm.branch_code || 'All'
      };
      const res = await workflowRequest(() => createWorkflowDefinition(payload));
      if (res && res.workflow) {
        setWorkflows(prev => {
          const filtered = prev.filter(w => w.id !== res.workflow.id);
          return [{ ...res.workflow, company_tenant: payload.company_tenant, branch_code: payload.branch_code }, ...filtered];
        });
      }
      setShowAddWorkflowModal(false);
      setWorkflowForm({
        workflow_name: '',
        workflow_code: '',
        category: 'PRODUCTION',
        description: '',
        planning_mode: 'ACTUAL_PLUS_TAT',
        company_tenant: 'TNT00002',
        branch_code: 'All'
      });
      alert('Workflow Created Successfully!');
      await loadWorkflowData();
    } catch (err) {
      alert('Error creating workflow: ' + err.message);
    }
  };

  return (
    <div className="p-3 md:p-6 text-ink">
      {workflowError && (
        <div role="alert" className="p-3 mb-4 text-red-700 bg-red-500/15 border border-solid border-red-500/30 rounded-lg text-sm">
          {workflowError}
        </div>
      )}
      {workflowPending && <p role="status" className="m-0 mb-2 text-sm text-muted">Loading / saving workflow…</p>}
      {legacyWorkflowNotice && <p className="m-0 mb-3 text-[0.85rem] text-muted">Older local stage settings remain preserved in this browser. Supabase records are shown as the saved source.</p>}

      {/* Top Header */}
      <div className="flex justify-between items-center mb-4 md:mb-5 flex-wrap gap-3 md:gap-4">
        <div>
          <h1 className="text-base md:text-2xl font-bold m-0 flex items-center gap-2 md:gap-2.5 text-ink">
            <GitMerge size={24} className="text-accent shrink-0" />
            Universal Workflow Builder
          </h1>
          <p className="hidden md:block text-muted text-[0.85rem] m-0 mt-1">
            Build dynamic multi-stage process flows, assign designated workers & approvers, and track live executions in real-time.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 md:gap-3 items-center w-full sm:w-auto">
          <button
            type="button"
            disabled={workflowPending}
            onClick={() => startWorkflowTransition(loadWorkflowData)}
            className="btn-action-secondary border border-solid border-line flex items-center gap-1.5 px-3.5 py-2 text-[0.85rem]"
          >
            <RefreshCw size={15} /> Refresh
          </button>

          <button
            type="button"
            onClick={() => setShowAddWorkflowModal(true)}
            className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] hover:opacity-90 border-0 rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 text-[0.85rem] shadow-sm transition-opacity"
          >
            <Plus size={16} /> Create Workflow
          </button>
        </div>
      </div>

      {/* Enterprise B2B SaaS Segmented Sub-Tab Navigation (WhatsApp Official Style) */}
      <CRMTabs
        id="workflow-builder-tabs"
        label="Workflow Builder pages"
        className="no-scrollbar max-md:flex-nowrap! max-md:overflow-x-auto! max-md:whitespace-nowrap! max-md:[scrollbar-width:none]! max-md:[&::-webkit-scrollbar]:hidden!"
        items={[
          {
            id: 'active',
            label: 'Active Workflows',
            icon: GitMerge,
            count: workflows.filter(w => w.status !== 'DELETED').length
          },
          {
            id: 'tracker',
            label: 'Live Working Tracker',
            icon: PlayCircle,
            count: liveInstances.length
          },
          {
            id: 'trash',
            label: 'Trash Bin',
            icon: Trash2,
            count: workflows.filter(w => w.status === 'DELETED').length
          }
        ]}
        value={workflowFilter}
        onChange={handleFilterChange}
      />

      {/* SUB-PAGE 2: LIVE WORKING TRACKER VIEW */}
      {workflowFilter === 'tracker' && (
        <div className="crm-saas-card text-ink bg-surface border border-solid border-line rounded-xl p-3 md:p-6 shadow-sm">
          <div className="flex items-center gap-3 mb-4">
            <PlayCircle size={24} className="text-accent shrink-0" />
            <div>
              <h3 className="text-[15px] md:text-[1.1rem] font-bold m-0 text-ink">Live Working Execution & Operational Integration</h3>
              <p className="hidden md:block text-[0.85rem] text-muted m-0 mt-0.5">
                Track real-time workflow orders, review completed stages, and advance pending operational handovers.
              </p>
            </div>
          </div>

          <div className="mt-5">
            <h4 className="text-[0.95rem] font-bold text-accent m-0 mb-3 flex items-center gap-1.5 tabular-nums">
              <PlayCircle size={16} /> Active Live Operational Instances ({liveInstances.length})
            </h4>

            {liveInstances.length === 0 ? (
              <div className="bg-canvas border border-dashed border-line-strong rounded-lg p-7 text-center text-muted text-[0.85rem]">
                No live workflow instances launched yet. Go to <strong className="text-accent">Active Workflows</strong> and click <strong>&quot;🚀 Start Live Instance&quot;</strong> on any workflow to launch live execution!
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {liveInstances
                  .filter((inst) => {
                    if (highlightedInstanceId && String(inst.id) === String(highlightedInstanceId)) return true;
                    const qClean = trackerSearch.trim().toLowerCase();
                    if (!qClean) return true;
                    return String(inst.reference_no || '').toLowerCase().includes(qClean) ||
                      String(inst.customer_name || '').toLowerCase().includes(qClean) ||
                      String(inst.workflow_name || '').toLowerCase().includes(qClean);
                  })
                  .map(inst => {
                  const progressPct = Math.round((inst.history.filter(s => s.status === 'COMPLETED').length / (inst.total_stages || 1)) * 100);
                  const isDone = inst.status === 'COMPLETED';
                  const isHighlighted = Boolean(highlightedInstanceId && String(inst.id) === String(highlightedInstanceId));

                  return (
                    <div
                      key={inst.id}
                      className={`bg-canvas rounded-[10px] p-4 border-solid ${
                        isHighlighted ? 'border-2 border-red-500' : 'border border-line'
                      }`}
                    >
                      <div className="flex justify-between items-start mb-2 gap-2 flex-wrap">
                        <div>
                          <span className="text-[0.7rem] font-bold px-1.5 py-0.5 rounded bg-blue-500/15 text-accent">{inst.category}</span>
                          <h4 className="text-base font-bold m-0 mt-1 text-ink">{inst.workflow_name} ({inst.reference_no})</h4>
                          <div className="text-[0.8rem] text-muted">Order / Customer: {inst.customer_name} {inst.notes && `• ${inst.notes}`}</div>
                        </div>

                        <span
                          className={`text-xs font-bold px-2.5 py-1 rounded-md tabular-nums ${
                            isDone ? 'bg-emerald-500/20 text-emerald-500' : 'bg-amber-500/20 text-amber-500'
                          }`}
                        >
                          {isDone ? '✓ COMPLETED' : `IN PROGRESS (Stage ${inst.current_stage_index + 1}/${inst.total_stages})`}
                        </span>
                      </div>

                      <div className="text-[0.8rem] text-muted mt-2.5">
                        Planning rule: <strong>{inst.planning_mode === 'PLANNED_PLUS_TAT' ? 'Planned + TAT' : 'Actual + TAT'}</strong>
                      </div>
                      <div className="grid gap-2.5 my-3">
                        {inst.history.map(stage => (
                          <div key={stage.stage_instance_id || stage.stage_id} className="border border-solid border-line bg-surface rounded-md p-2.5 text-ink">
                            <strong>[{stage.stage_code}] {stage.stage_name} — {stage.status || 'PENDING'}</strong>
                            <div className="text-[0.8rem] mt-1 text-muted tabular-nums">Planned completion: {formatWorkflowIST(stage.planned_end)}</div>
                            <div className="text-[0.8rem] text-muted tabular-nums">Actual start: {formatWorkflowIST(stage.actual_start)}</div>
                            <div className="text-[0.8rem] text-muted tabular-nums">Actual completion: {formatWorkflowIST(stage.actual_end)}</div>
                            <div className="text-[0.8rem] font-semibold tabular-nums">{workflowVariance(stage.planned_end, stage.actual_end)}</div>
                            {stage.status === 'IN_PROGRESS' && (stage.fields || []).map(field => (
                              <label key={field.field_key} className="block mt-2 text-[0.85rem] text-ink">
                                {field.field_name}{field.is_required ? ' *' : ''}
                                {field.data_type === 'BOOLEAN' ? (
                                  <select
                                    disabled={workflowPending}
                                    value={stageInputs[stage.stage_instance_id]?.[field.field_key] ?? ''}
                                    onChange={e => setStageInputs(prev => ({ ...prev, [stage.stage_instance_id]: { ...prev[stage.stage_instance_id], [field.field_key]: e.target.value } }))}
                                    className="block w-full box-border p-1.5 mt-1 text-ink bg-canvas border border-solid border-line-strong rounded"
                                  >
                                    <option value="">Select</option><option value="true">Yes</option><option value="false">No</option>
                                  </select>
                                ) : (
                                  <input
                                    type={field.data_type === 'NUMBER' ? 'number' : field.data_type === 'DATE' ? 'date' : 'text'}
                                    step={field.data_type === 'NUMBER' ? 'any' : undefined}
                                    disabled={workflowPending}
                                    value={stageInputs[stage.stage_instance_id]?.[field.field_key] ?? ''}
                                    onChange={e => setStageInputs(prev => ({ ...prev, [stage.stage_instance_id]: { ...prev[stage.stage_instance_id], [field.field_key]: e.target.value } }))}
                                    className="block w-full box-border p-1.5 mt-1 text-ink bg-canvas border border-solid border-line-strong rounded"
                                  />
                                )}
                              </label>
                            ))}
                            {stage.status === 'IN_PROGRESS' && stage.approval_required && (
                              <label className="flex items-center gap-1.5 mt-2.5 text-ink cursor-pointer">
                                <input
                                  type="checkbox"
                                  disabled={workflowPending}
                                  checked={!!stageApprovals[stage.stage_instance_id]}
                                  onChange={e => setStageApprovals(prev => ({ ...prev, [stage.stage_instance_id]: e.target.checked }))}
                                  className="border-0 accent-blue-600 cursor-pointer"
                                />
                                Confirm approval ({stage.approver_designation_name || 'configured approver / admin'})
                              </label>
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="bg-line h-1.5 rounded-[3px] overflow-hidden my-2.5">
                        <div
                          className={`h-full transition-[width] duration-300 ease-out ${isDone ? 'bg-emerald-500' : 'bg-[var(--spc-view-action,var(--accent-color))]'}`}
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>

                      <div className="flex justify-between items-center mt-2 gap-2 flex-wrap">
                        <div className="text-[0.8rem] text-muted">
                          Current Stage: <strong className="text-accent">[{inst.current_stage?.stage_code || 'S00'}] {inst.current_stage?.stage_name}</strong>
                          <span className="ml-2.5 text-muted text-xs">Worker: <strong>{inst.current_stage?.assigned_designation_name || inst.current_stage?.assigned_employee_name || 'Assigned Worker'}</strong></span>
                        </div>

                        {!isDone && inst.status === 'IN_PROGRESS' && (
                          <button
                            type="button"
                            disabled={workflowPending}
                            onClick={() => handleAdvanceStage(inst.id)}
                            className="px-3 py-1.5 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] hover:opacity-90 border-0 rounded-md text-xs font-semibold cursor-pointer flex items-center gap-1 transition-opacity tabular-nums"
                          >
                            {inst.current_stage_index + 1 >= inst.total_stages ? 'Complete Workflow' : `Complete Stage & Start Next (${inst.current_stage_index + 2}/${inst.total_stages})`}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-PAGES 1 & 3: ACTIVE WORKFLOWS OR TRASH BIN VIEW */}
      {workflowFilter !== 'tracker' && (
        <div className="grid grid-cols-1 md:grid-cols-[repeat(auto-fill,minmax(350px,1fr))] gap-5">
          {workflows.filter(w => workflowFilter === 'trash' ? w.status === 'DELETED' : w.status !== 'DELETED').length === 0 ? (
            <div className="col-span-full p-12 text-center bg-surface rounded-xl border border-dashed border-line shadow-sm">
              <GitMerge size={40} className="text-accent mx-auto mb-4 block" />
              <h3 className="text-[1.1rem] font-semibold m-0 text-ink">
                {workflowFilter === 'trash' ? 'Trash Bin is Empty' : 'No Workflows Defined Yet'}
              </h3>
              <p className="text-muted text-[0.85rem] m-0 mt-1.5 mb-4">
                {workflowFilter === 'trash' ? 'No deleted workflows in trash.' : 'Click "Create Workflow" to build custom stage-by-stage workflows.'}
              </p>
              {workflowFilter === 'active' && (
                <button
                  type="button"
                  onClick={() => setShowAddWorkflowModal(true)}
                  className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] hover:opacity-90 border-0 rounded-md text-[0.85rem] font-semibold cursor-pointer transition-opacity"
                >
                  + Add First Workflow
                </button>
              )}
            </div>
          ) : (
            workflows.filter(w => workflowFilter === 'trash' ? w.status === 'DELETED' : w.status !== 'DELETED').map(wf => (
              <div
                key={wf.id}
                className={`crm-saas-card text-ink bg-surface rounded-xl p-5 shadow-sm border border-solid ${
                  wf.status === 'DELETED' ? 'border-red-500/40' : 'border-line'
                }`}
              >
                <div className="flex justify-between items-start mb-2 gap-2">
                  <div>
                    <div className="flex gap-1.5 items-center flex-wrap">
                      <span className="text-xs font-bold px-2 py-0.5 rounded bg-blue-500/15 text-accent">
                        {wf.category || 'WORKFLOW'}
                      </span>
                      <span className="text-[0.7rem] px-1.5 py-0.5 rounded bg-raised text-muted font-semibold border border-solid border-line inline-flex items-center gap-1">
                        <Building2 size={11} /> {wf.company_tenant || wf.tenant_code || 'TNT00002'}
                      </span>
                      <span
                        className={`text-[0.7rem] px-1.5 py-0.5 rounded font-semibold border border-solid border-line inline-flex items-center gap-1 ${
                          wf.branch_code && wf.branch_code !== 'All'
                            ? 'bg-blue-500/10 text-blue-600'
                            : 'bg-emerald-500/10 text-emerald-600'
                        }`}
                      >
                        <MapPin size={11} /> {wf.branch_code && wf.branch_code !== 'All' ? formatBranchStandard(wf.branch_code) : 'All Branches'}
                      </span>
                    </div>
                    <h3 className="text-[1.1rem] font-bold m-0 mt-1.5 text-ink">{wf.workflow_name}</h3>
                    <div className="text-[0.8rem] text-muted tabular-nums">Code: {wf.workflow_code}</div>
                  </div>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded shrink-0 ${
                      wf.status === 'DELETED'
                        ? 'bg-red-500/15 text-red-500'
                        : 'bg-emerald-500/15 text-emerald-500'
                    }`}
                  >
                    {wf.status || 'ACTIVE'}
                  </span>
                </div>
                <div className="text-[0.85rem] text-muted mb-3">
                  {wf.description || 'Universal business process workflow'}
                </div>

                <div className="text-[0.8rem] text-muted border-0 border-t border-solid border-line pt-2 flex justify-between items-center tabular-nums">
                  <span>{wf.persisted ? 'Saved in Supabase' : 'Local — not saved'} · Version <strong className="text-accent">{wf.workflow_versions?.[0]?.version_number || 1}</strong></span>
                  <span className="text-xs text-emerald-500 font-semibold">{wf.stages?.length || 0} Stages</span>
                </div>

                <label className="block mt-3 text-[0.85rem] text-muted">
                  Next stage planning rule
                  <select
                    aria-label={`Planning rule for ${wf.workflow_name}`}
                    disabled={workflowPending}
                    value={wf.planning_mode || 'ACTUAL_PLUS_TAT'}
                    onChange={e => handlePlanningMode(wf, e.target.value)}
                    className="block w-full box-border p-2 mt-1 text-ink bg-canvas border border-solid border-line-strong rounded-md"
                  >
                    <option value="ACTUAL_PLUS_TAT">Previous Actual Completion + TAT</option>
                    <option value="PLANNED_PLUS_TAT">Previous Planned Completion + TAT</option>
                  </select>
                </label>
                {!wf.persisted && (
                  <button
                    type="button"
                    disabled={workflowPending}
                    onClick={() => handleImportWorkflow(wf)}
                    className="mt-2 w-full p-1.5 bg-blue-500/10 hover:bg-blue-500/15 border border-dashed border-accent rounded-md text-accent text-[0.8rem] font-semibold cursor-pointer transition-colors"
                  >
                    ☁️ Save Local Workflow to Supabase
                  </button>
                )}
                <div className="flex gap-2 mt-3 flex-wrap">
                  {wf.status !== 'DELETED' ? (
                    <>
                      <button
                        type="button"
                        disabled={workflowPending || !wf.stages?.length}
                        onClick={async () => {
                          let targetWf = wf;
                          if (!targetWf.persisted || !targetWf.workflow_versions?.[0]?.id) {
                            try {
                              const res = await workflowRequest(() => importWorkflowDefinition(targetWf));
                              if (res?.workflow) {
                                targetWf = res.workflow;
                                setWorkflows(prev => [res.workflow, ...prev.filter(w => String(w.id) !== String(wf.id) && String(w.id) !== String(res.workflow.id))]);
                              }
                            } catch (e) {
                              console.warn('Auto-save on launch:', e?.message);
                            }
                          }
                          launchRequestKey.current = crypto.randomUUID();
                          setLiveLaunchWf(targetWf);
                        }}
                        className="px-3 py-2 bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 border-0 rounded-md text-white text-[0.85rem] font-bold cursor-pointer flex items-center gap-1.5 shadow-[0_4px_12px_rgba(16,185,129,0.3)] disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                        title="Launch Live Workflow Order Instance"
                      >
                        <PlayCircle size={15} /> Start Live Instance
                      </button>
                      <button
                        type="button"
                        disabled={workflowPending}
                        onClick={() => handleOpenConfigureStages(wf)}
                        className="flex-1 p-2 bg-blue-500/10 hover:bg-blue-500/20 border border-solid border-blue-500/30 rounded-md text-accent text-[0.85rem] font-semibold cursor-pointer flex items-center justify-center gap-1.5 transition-colors tabular-nums"
                      >
                        <Settings size={15} /> Configure Stages ({wf.stages?.length || 0})
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmWf(wf)}
                        title="Move to Trash Bin"
                        className="px-3 py-2 bg-red-500/10 hover:bg-red-500/20 border border-solid border-red-500/30 rounded-md text-red-500 cursor-pointer flex items-center gap-1 transition-colors"
                      >
                        <Trash2 size={15} />
                      </button>
                    </>
                  ) : (
                    <div className="flex gap-2 w-full">
                      <button
                        type="button"
                        onClick={() => handleRestoreWorkflow(wf.id)}
                        className="flex-1 p-2 bg-emerald-500/15 hover:bg-emerald-500/25 border border-solid border-emerald-500/30 rounded-md text-emerald-500 text-[0.85rem] font-semibold cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <RotateCcw size={15} /> Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => setPurgeConfirmWf(wf)}
                        className="px-3 py-2 bg-red-500/20 hover:bg-red-500/30 border border-solid border-red-500/40 rounded-md text-red-500 text-[0.85rem] font-semibold cursor-pointer flex items-center gap-1 transition-colors"
                        title="Hide Workflow and Preserve History"
                      >
                        <XCircle size={15} /> Hide Workflow
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* CENTERED MODAL: LAUNCH LIVE WORKFLOW INSTANCE */}
      {liveLaunchWf && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-[6px] flex items-center justify-center z-[1100] p-4">
          <div className="bg-surface border border-solid border-line rounded-2xl p-7 w-full max-w-[480px] shadow-lg">
            <div className="flex justify-between items-center mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-full bg-emerald-500/15 border border-solid border-emerald-500/30 text-emerald-500 flex items-center justify-center shrink-0">
                  <PlayCircle size={22} />
                </div>
                <div>
                  <h3 className="text-[1.15rem] font-bold m-0 text-ink">Launch Live Workflow Execution</h3>
                  <div className="text-[0.8rem] text-accent tabular-nums">{liveLaunchWf.workflow_name} ({liveLaunchWf.stages?.length || 0} Stages)</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLiveLaunchWf(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer text-xl leading-none"
              >
                ✕
              </button>
            </div>

            {workflowError && <p role="alert" className="m-0 mb-3 text-red-500 text-sm">{workflowError}</p>}
            <form onSubmit={handleStartLiveExecution}>
              <div className="mb-3.5">
                <label className="text-[0.8rem] text-muted block mb-1">Order / Reference Number</label>
                <input
                  type="text"
                  required
                  value={liveForm.reference_no}
                  onChange={e => setLiveForm({ ...liveForm, reference_no: e.target.value })}
                  placeholder="e.g. SO-2026-001 / PO-9812 / PR-004"
                  className="w-full box-border p-2.5 bg-canvas border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                />
              </div>

              <div className="mb-3.5">
                <label className="text-[0.8rem] text-muted block mb-1">Customer / Department Name</label>
                <input
                  type="text"
                  required
                  value={liveForm.customer_name}
                  onChange={e => setLiveForm({ ...liveForm, customer_name: e.target.value })}
                  placeholder="e.g. Swan Agro / Punjab Dealer Indent"
                  className="w-full box-border p-2.5 bg-canvas border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                />
              </div>

              <div className="mb-3.5">
                <label className="text-[0.8rem] text-muted block mb-1">Operational Branch / Plant *</label>
                <UniversalBranchSelect
                  value={liveForm.branch_code || (liveLaunchWf.branch_code && liveLaunchWf.branch_code !== 'All' ? liveLaunchWf.branch_code : 'TNT00002-B0002')}
                  onChange={val => setLiveForm({ ...liveForm, branch_code: val })}
                  allValue="All"
                  allLabel="All Branches (Tenant-wide)"
                  placeholder="Select Branch"
                  mode="form"
                />
              </div>

              <div className="mb-5">
                <label className="text-[0.8rem] text-muted block mb-1">Execution Instructions / Notes (Optional)</label>
                <textarea
                  value={liveForm.notes}
                  onChange={e => setLiveForm({ ...liveForm, notes: e.target.value })}
                  placeholder="e.g. Priority Rotavator delivery - Stage S00 Entry required"
                  rows={2}
                  className="w-full box-border p-2.5 bg-canvas border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                />
              </div>

              <div className="flex gap-3 justify-end">
                <button
                  type="button"
                  onClick={() => setLiveLaunchWf(null)}
                  className="px-5 py-2.5 bg-transparent hover:bg-raised border border-solid border-line-strong rounded-lg text-muted font-semibold cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={workflowPending}
                  className="px-5 py-2.5 bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 border-0 rounded-lg text-white font-bold cursor-pointer flex items-center gap-1.5 transition-all"
                >
                  <PlayCircle size={16} /> 🚀 Launch Live Instance
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CENTERED MODAL: MOVE TO TRASH CONFIRMATION */}
      {deleteConfirmWf && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-[6px] flex items-center justify-center z-[1100] p-4">
          <div className="bg-surface border border-solid border-line rounded-2xl p-7 w-full max-w-[460px] text-center shadow-lg">
            <div className="w-14 h-14 rounded-full bg-red-500/15 border border-solid border-red-500/30 text-red-500 flex items-center justify-center mx-auto mb-5">
              <Trash2 size={28} />
            </div>
            <h3 className="text-xl font-bold m-0 mb-2 text-ink">
              Move Workflow to Trash Bin?
            </h3>
            <p className="text-[0.9rem] text-muted m-0 mb-6 leading-relaxed">
              Are you sure you want to move <strong className="text-accent">{deleteConfirmWf.workflow_name}</strong> ({deleteConfirmWf.workflow_code}) to Trash Bin? You can restore it anytime from Trash Bin.
            </p>

            <div className="flex gap-3 justify-center">
              <button
                type="button"
                onClick={() => setDeleteConfirmWf(null)}
                className="flex-1 px-5 py-2.5 bg-transparent hover:bg-raised border border-solid border-line-strong rounded-lg text-muted font-semibold cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmSoftDelete}
                className="flex-1 px-5 py-2.5 bg-red-500 hover:bg-red-600 border-0 rounded-lg text-white font-semibold cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
              >
                <Trash2 size={16} /> Yes, Move to Trash
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CENTERED MODAL: PERMANENT PURGE CONFIRMATION */}
      {purgeConfirmWf && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-[6px] flex items-center justify-center z-[1100] p-4">
          <div className="bg-surface border border-solid border-line rounded-2xl p-7 w-full max-w-[460px] text-center shadow-lg">
            <div className="w-14 h-14 rounded-full bg-red-500/15 border border-solid border-red-500/30 text-red-500 flex items-center justify-center mx-auto mb-5">
              <XCircle size={28} />
            </div>
            <h3 className="text-xl font-bold m-0 mb-2 text-ink">
              Permanently Delete Workflow?
            </h3>
            <p className="text-[0.9rem] text-muted m-0 mb-6 leading-relaxed">
              Are you sure you want to hide <strong className="text-red-500">{purgeConfirmWf.workflow_name}</strong>? Historical execution records will be preserved.
            </p>

            <div className="flex gap-3 justify-center">
              <button
                type="button"
                onClick={() => setPurgeConfirmWf(null)}
                className="flex-1 px-5 py-2.5 bg-transparent hover:bg-raised border border-solid border-line-strong rounded-lg text-muted font-semibold cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPurgeDelete}
                className="flex-1 px-5 py-2.5 bg-red-600 hover:bg-red-700 border-0 rounded-lg text-white font-semibold cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
              >
                <XCircle size={16} /> Hide Workflow
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: STAGE CONFIGURATOR */}
      {selectedWfForStages && (
        <div className="fixed inset-0 bg-black/65 backdrop-blur-[6px] flex items-center justify-center z-[1000] p-4">
          <div className="text-ink bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[720px] max-h-[90vh] overflow-y-auto shadow-lg">
            <div className="flex justify-between items-start mb-3">
              <div>
                <span className="text-xs font-bold text-accent bg-blue-500/15 px-2 py-0.5 rounded">{selectedWfForStages.category}</span>
                <h2 className="text-[1.3rem] font-bold m-0 mt-1.5 text-ink">{selectedWfForStages.workflow_name}</h2>
                <div className="text-[0.8rem] text-muted tabular-nums">Code: {selectedWfForStages.workflow_code}</div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedWfForStages(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer text-xl leading-none"
              >
                ✕
              </button>
            </div>

            {workflowError && <p role="alert" className="m-0 mb-3 text-red-500 text-sm">{workflowError}</p>}
            <div className="bg-blue-500/10 border border-solid border-blue-500/20 px-3 py-2.5 rounded-lg text-[0.8rem] text-ink mb-5 flex items-center gap-2">
              <PlayCircle size={16} className="text-accent shrink-0" />
              <span><strong>Operational Location:</strong> Launch an instance from Workflow Builder to track planned and actual completion. Running instances retain their stage settings.</span>
            </div>

            {/* Configured Stages List with Reordering */}
            <div className="mb-6">
              <h3 className="text-base font-semibold text-ink m-0 mb-3 tabular-nums">
                Configured Stages ({selectedWfForStages.stages?.length || 0})
              </h3>
              {(!selectedWfForStages.stages || selectedWfForStages.stages.length === 0) ? (
                <p className="text-[0.85rem] text-muted bg-canvas p-4 rounded-lg text-center border border-dashed border-line m-0">
                  No stages added yet. Fill out the assignment form below to add Stage #1.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {selectedWfForStages.stages.map((stg, idx) => {
                    const stageCode = stg.stage_code || `S${String(idx).padStart(2, '0')}`;
                    const isExpanded = expandedStageId === (stg.id || idx);
                    const isFirst = idx === 0;
                    const isLast = idx === selectedWfForStages.stages.length - 1;

                    return (
                      <div key={stg.id || idx} className="bg-canvas border border-solid border-line rounded-lg px-4 py-3">
                        <div className="flex justify-between items-center gap-2 flex-wrap">
                          <div className="flex items-center gap-3">
                            <div className="flex flex-col gap-0.5">
                              <button
                                type="button"
                                disabled={isFirst}
                                onClick={() => handleMoveStageUp(idx)}
                                className={`bg-surface border border-solid border-line-strong rounded-[3px] px-1 py-px ${
                                  isFirst ? 'text-muted opacity-50 cursor-not-allowed' : 'text-accent hover:bg-raised cursor-pointer'
                                }`}
                                title="Move Stage Up"
                              >
                                <ArrowUp size={12} />
                              </button>
                              <button
                                type="button"
                                disabled={isLast}
                                onClick={() => handleMoveStageDown(idx)}
                                className={`bg-surface border border-solid border-line-strong rounded-[3px] px-1 py-px ${
                                  isLast ? 'text-muted opacity-50 cursor-not-allowed' : 'text-accent hover:bg-raised cursor-pointer'
                                }`}
                                title="Move Stage Down"
                              >
                                <ArrowDown size={12} />
                              </button>
                            </div>

                            <span className="text-[0.8rem] font-extrabold px-2.5 py-0.5 rounded-md bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] tracking-wide tabular-nums">
                              {stageCode}
                            </span>

                            <div>
                              <div className="font-semibold text-[0.95rem] text-ink">{stg.stage_name}</div>
                              <div className="text-xs text-muted flex gap-2.5 mt-0.5 flex-wrap">
                                <span>Type: <strong>{stg.execution_type}</strong></span>
                                <span>| Worker: <strong className="text-accent">
                                  {stg.assigned_designation_name ||
                                   (Array.isArray(stg.assigned_employees) && stg.assigned_employees.length > 1
                                     ? `${stg.assigned_employees.map(e => e.emp_name || e.name).join(', ')} (${stg.assigned_employees.length} assigned)`
                                     : (stg.assigned_employee_name || 'Unassigned'))}
                                </strong></span>
                              </div>
                            </div>
                          </div>

                          <div className="flex gap-2 items-center flex-wrap">
                            <span className="text-xs bg-blue-500/15 text-accent px-2 py-0.5 rounded flex items-center gap-1 tabular-nums">
                              <Clock size={12} /> TAT {stg.tat_formatted_display || `${stg.planned_tat_hours || 24}h`}
                            </span>
                            {stg.approval_required && (
                              <span className="text-xs bg-amber-500/15 text-amber-600 px-2 py-0.5 rounded flex items-center gap-1">
                                <CheckSquare size={12} /> Sign-off: {stg.approver_designation_name || 'Designation Required'}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setExpandedStageId(isExpanded ? null : (stg.id || idx))}
                              className={`px-2.5 py-1 border border-solid rounded-md text-xs cursor-pointer flex items-center gap-1 transition-colors tabular-nums ${
                                isExpanded
                                  ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] border-transparent'
                                  : 'bg-surface border-line-strong text-ink hover:bg-raised'
                              }`}
                            >
                              <FileText size={12} /> Stage Fields ({(stg.fields || []).length})
                            </button>
                          </div>
                        </div>

                        {/* EXPANDED STAGE FIELDS MAPPING CONFIGURATOR */}
                        {isExpanded && (
                          <div className="mt-3 bg-surface p-3 rounded-md border border-solid border-line">
                            <div className="flex justify-between items-center mb-2 gap-2 flex-wrap">
                              <h4 className="text-[0.85rem] font-bold text-accent m-0 flex items-center gap-1.5">
                                <ListPlus size={14} /> Stage [{stageCode}] Input & Validation Fields:
                              </h4>
                              <span className="text-[0.7rem] text-muted">Snapshot Mode: LIVE_REFERENCE vs STAGE_SNAPSHOT</span>
                            </div>

                            {(!stg.fields || stg.fields.length === 0) ? (
                              <p className="text-xs text-muted m-0 my-1.5">No specific fields mapped for this stage yet.</p>
                            ) : (
                              <div className="flex flex-wrap gap-2 mb-3">
                                {stg.fields.map((fld, fIdx) => {
                                  const fldId = fld.id || fld.field_key || `fld-${fIdx}`;
                                  const isEditing = editingField?.fieldId === fldId && editingField?.stageId === stg.id;

                                  if (isEditing) {
                                    return (
                                      <form key={fldId} onSubmit={handleUpdateStageField} className="flex gap-1.5 items-center bg-canvas border border-solid border-accent px-2 py-1 rounded-md flex-wrap">
                                        <input
                                          type="text"
                                          required
                                          value={editingField.field_name}
                                          onChange={e => setEditingField({ ...editingField, field_name: e.target.value })}
                                          className="w-full sm:w-[120px] px-1.5 py-0.5 bg-surface border border-solid border-line-strong rounded text-ink text-xs"
                                        />
                                        <select
                                          value={editingField.data_type}
                                          onChange={e => setEditingField({ ...editingField, data_type: e.target.value })}
                                          className="w-full sm:w-auto px-1.5 py-0.5 bg-surface border border-solid border-line-strong rounded text-ink text-xs"
                                        >
                                          <option value="TEXT">TEXT</option>
                                          <option value="NUMBER">NUMBER</option>
                                          <option value="SELECT">SELECT</option>
                                          <option value="FILE">FILE</option>
                                          <option value="DATE">DATE</option>
                                        </select>
                                        <select
                                          value={editingField.is_required ? 'REQ' : 'OPT'}
                                          onChange={e => setEditingField({ ...editingField, is_required: e.target.value === 'REQ' })}
                                          className="w-full sm:w-auto px-1.5 py-0.5 bg-surface border border-solid border-line-strong rounded text-ink text-xs"
                                        >
                                          <option value="REQ">Required*</option>
                                          <option value="OPT">Optional</option>
                                        </select>
                                        <button
                                          type="submit"
                                          className="px-2 py-0.5 bg-emerald-500 hover:bg-emerald-600 border-0 rounded text-white text-[0.7rem] font-semibold cursor-pointer"
                                        >
                                          Save
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setEditingField(null)}
                                          className="px-1.5 py-0.5 bg-transparent border-0 text-muted hover:text-ink text-[0.7rem] cursor-pointer"
                                        >
                                          Cancel
                                        </button>
                                      </form>
                                    );
                                  }

                                  return (
                                    <div key={fldId} className="bg-canvas border border-solid border-line px-2.5 py-1 rounded-md text-xs flex items-center gap-1.5">
                                      <Tag size={10} className="text-accent shrink-0" />
                                      <strong className="text-ink">{fld.field_name}</strong>
                                      <span className="text-muted">({fld.data_type})</span>
                                      {fld.is_required && <span className="text-red-500 font-bold">*</span>}

                                      <button
                                        type="button"
                                        onClick={() => setEditingField({ stageId: stg.id, fieldId: fldId, field_name: fld.field_name, data_type: fld.data_type || 'TEXT', is_required: !!fld.is_required })}
                                        className="bg-transparent border-0 text-accent cursor-pointer px-0.5 text-[0.7rem]"
                                        title="Edit Field"
                                      >
                                        ✏️
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDeleteStageField(stg.id, fld.id || fldId)}
                                        className="bg-transparent border-0 text-red-500 cursor-pointer px-0.5 text-[0.7rem]"
                                        title="Delete Field"
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            {/* Add New Field to Stage */}
                            <form onSubmit={(e) => handleAddStageField(stg.id, e)} className="flex gap-1.5 items-center flex-wrap">
                              <input
                                type="text"
                                placeholder="+ Field Name (e.g. Batch Code, Heat No)"
                                value={fieldForm.field_name}
                                onChange={e => setFieldForm({ ...fieldForm, field_name: e.target.value })}
                                className="w-full sm:w-auto px-2.5 py-1 bg-canvas border border-solid border-line-strong rounded-md text-ink text-xs sm:min-w-[180px]"
                              />
                              <select
                                value={fieldForm.data_type}
                                onChange={e => setFieldForm({ ...fieldForm, data_type: e.target.value })}
                                className="w-full sm:w-auto px-2 py-1 bg-canvas border border-solid border-line-strong rounded-md text-ink text-xs"
                              >
                                <option value="TEXT">TEXT Input</option>
                                <option value="NUMBER">NUMBER Value</option>
                                <option value="SELECT">SELECT Dropdown</option>
                                <option value="FILE">FILE / Document Upload</option>
                                <option value="DATE">DATE Selector</option>
                              </select>
                              <label className="text-xs text-muted flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={fieldForm.is_required}
                                  onChange={e => setFieldForm({ ...fieldForm, is_required: e.target.checked })}
                                  className="border-0 accent-blue-600 cursor-pointer"
                                />
                                Mandatory / Required*
                              </label>
                              <button
                                type="submit"
                                className="px-3 py-1 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] hover:opacity-90 border-0 rounded-md text-xs font-semibold cursor-pointer transition-opacity"
                              >
                                + Add Field
                              </button>
                            </form>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Add New Stage & Assignment Form */}
            <form onSubmit={handleSaveStage} className="bg-canvas p-4 rounded-[10px] border border-solid border-line">
              <h3 className="text-[0.95rem] font-semibold text-accent m-0 mb-3 tabular-nums">
                + Add Stage #{(selectedWfForStages.stages?.length || 0) + 1} & Assign Work Roles
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="text-[0.8rem] text-muted block mb-1">Stage Name</label>
                  <input
                    type="text"
                    required
                    value={stageForm.stage_name}
                    onChange={e => setStageForm({ ...stageForm, stage_name: e.target.value })}
                    placeholder="e.g. Cutting / Welding / Quality Test"
                    className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="text-[0.8rem] text-muted block mb-1">Execution Type</label>
                  <select
                    value={stageForm.execution_type}
                    onChange={e => setStageForm({ ...stageForm, execution_type: e.target.value })}
                    className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                  >
                    <option value="SEQUENTIAL">SEQUENTIAL (Step by Step)</option>
                    <option value="PARALLEL">PARALLEL (Simultaneous Execution)</option>
                    <option value="CONDITIONAL_BRANCH">CONDITIONAL BRANCH</option>
                  </select>
                </div>
              </div>

              {/* Work Assignment Rules */}
              <div className="bg-blue-500/5 border border-dashed border-line-strong p-3 rounded-lg mb-3">
                <label className="text-[0.8rem] font-semibold text-accent block mb-1.5">
                  👷 Who Will Perform The Work At This Stage? (Work Assignment)
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-muted block mb-1">Assignee Rule</label>
                    <select
                      value={stageForm.assignee_type}
                      onChange={e => setStageForm({ ...stageForm, assignee_type: e.target.value })}
                      className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                    >
                      <option value="BY_DESIGNATION">Assign By Designation (All employees of designation)</option>
                      <option value="SPECIFIC_EMPLOYEE">Assign Specific Employee</option>
                      <option value="REPORTING_MANAGER">Reporting Manager</option>
                    </select>
                  </div>

                  {stageForm.assignee_type === 'BY_DESIGNATION' && (
                    <div>
                      <label className="text-xs text-muted block mb-1">Assigned Worker Designation</label>
                      <select
                        value={stageForm.assigned_designation_id}
                        onChange={e => setStageForm({ ...stageForm, assigned_designation_id: e.target.value })}
                        className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                      >
                        <option value="">-- Select Worker Designation --</option>
                        {designations.map(d => <option key={d.id} value={d.id}>{d.designation_name} ({d.designation_level})</option>)}
                      </select>
                    </div>
                  )}

                  {stageForm.assignee_type === 'SPECIFIC_EMPLOYEE' && (
                    <div className="sm:col-span-2">
                      <label className="text-xs text-muted block mb-1 font-semibold">
                        Assigned Employee(s) — Search & Select (Multiple Selection Allowed)
                      </label>
                      <StageEmployeeMultiSelect
                        employees={employees}
                        selectedIds={stageForm.assigned_employee_ids || (stageForm.assigned_employee_id ? [stageForm.assigned_employee_id] : [])}
                        onChange={(newIds, newObjs) => {
                          setStageForm({
                            ...stageForm,
                            assigned_employee_ids: newIds,
                            assigned_employees: newObjs,
                            assigned_employee_id: newIds[0] || ''
                          });
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* TAT & Sign-off */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="text-[0.8rem] text-muted block mb-1">Target TAT (Turnaround Time)</label>
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min="1"
                      required
                      value={stageForm.tat_value || ''}
                      onChange={e => setStageForm({ ...stageForm, tat_value: Number(e.target.value) })}
                      placeholder="e.g. 15, 30, 24"
                      className="flex-1 box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent tabular-nums"
                    />
                    <select
                      value={stageForm.tat_unit || 'HOURS'}
                      onChange={e => setStageForm({ ...stageForm, tat_unit: e.target.value })}
                      className="p-2 bg-surface border border-solid border-line-strong rounded-md text-accent text-[0.85rem] font-semibold outline-none focus:border-accent"
                    >
                      <option value="MINUTES">Minutes (Mins)</option>
                      <option value="HOURS">Hours (Hrs)</option>
                      <option value="DAYS">Days</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[0.8rem] text-muted block mb-1">Approval Sign-off Required?</label>
                  <select
                    value={stageForm.approval_required ? 'YES' : 'NO'}
                    onChange={e => setStageForm({ ...stageForm, approval_required: e.target.value === 'YES' })}
                    className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                  >
                    <option value="NO">NO (Direct Completion)</option>
                    <option value="YES">YES (Requires Manager/Quality Sign-off)</option>
                  </select>
                </div>
              </div>

              {stageForm.approval_required && (
                <div className="mb-3">
                  <label className="text-[0.8rem] text-muted block mb-1">Approver Designation (Sign-off Authority)</label>
                  <select
                    value={stageForm.approver_designation_id}
                    onChange={e => setStageForm({ ...stageForm, approver_designation_id: e.target.value })}
                    className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                  >
                    <option value="">-- Select Approver Designation --</option>
                    {designations.map(d => <option key={d.id} value={d.id}>{d.designation_name} ({d.designation_level})</option>)}
                  </select>
                </div>
              )}

              <div className="flex gap-2 justify-end">
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-500 hover:bg-emerald-600 border-0 rounded-md text-white font-semibold text-[0.85rem] cursor-pointer transition-colors"
                >
                  + Save Stage & Work Assignment
                </button>
              </div>
            </form>

            <div className="flex justify-end mt-5">
              <button
                type="button"
                onClick={() => setSelectedWfForStages(null)}
                className="btn-action-secondary border border-solid border-line"
              >
                Done / Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD WORKFLOW */}
      {showAddWorkflowModal && (
        <div className="modal-overlay">
          <div className="modal-card p-6 w-full max-w-[500px]">
            <h2 className="text-[1.3rem] font-bold m-0 mb-4 text-ink">Create Enterprise Workflow</h2>
            {workflowError && <p role="alert" className="m-0 mb-3 text-red-700 text-sm">{workflowError}</p>}
            <form onSubmit={handleCreateWorkflow}>
              <div className="grid gap-4 mb-4">
                <div>
                  <label className="text-[0.85rem] text-muted block mb-1">Workflow Name *</label>
                  <input
                    type="text"
                    required
                    value={workflowForm.workflow_name}
                    onChange={e => setWorkflowForm({ ...workflowForm, workflow_name: e.target.value })}
                    placeholder="e.g. Quality Inspection Process"
                    className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="text-[0.85rem] text-muted block mb-1">Workflow Code (Prefix)</label>
                  <input
                    type="text"
                    required
                    value={workflowForm.workflow_code}
                    onChange={e => setWorkflowForm({ ...workflowForm, workflow_code: e.target.value.toUpperCase() })}
                    placeholder="e.g. WF-QUAL"
                    className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label className="text-[0.85rem] text-muted block mb-1">Category</label>
                  <select
                    value={workflowForm.category}
                    onChange={e => setWorkflowForm({ ...workflowForm, category: e.target.value })}
                    className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                  >
                    <option value="PRODUCTION">Production</option>
                    <option value="QUALITY">Quality & Testing</option>
                    <option value="PURCHASE">Purchase & Procurement</option>
                    <option value="DISPATCH">Logistics & Dispatch</option>
                    <option value="SALES">Sales & Billing</option>
                    <option value="HR">HR</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[0.85rem] text-muted block mb-1">Target Company / Tenant *</label>
                    <select
                      value={workflowForm.company_tenant || 'TNT00002'}
                      onChange={e => setWorkflowForm({ ...workflowForm, company_tenant: e.target.value })}
                      className="w-full box-border p-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                    >
                      <option value="TNT00002">TNT00002 — New Swan Group</option>
                      <option value="TNT00001">TNT00001 — SuPuja Creations</option>
                      <option value="TNT00003">TNT00003 — Testing New Swan Group</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[0.85rem] text-muted block mb-1">Assigned Branch / Plant *</label>
                    <UniversalBranchSelect
                      value={workflowForm.branch_code || 'All'}
                      onChange={val => setWorkflowForm({ ...workflowForm, branch_code: val })}
                      allValue="All"
                      allLabel="All Branches (Tenant-wide)"
                      placeholder="Select Branch"
                      mode="form"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[0.85rem] text-muted block mb-1">Planning Rule</label>
                  <select
                    value={workflowForm.planning_mode}
                    disabled={workflowPending}
                    onChange={e => setWorkflowForm({ ...workflowForm, planning_mode: e.target.value })}
                    className="w-full box-border p-2 mb-2 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                  >
                    <option value="ACTUAL_PLUS_TAT">Actual Completion + TAT</option>
                    <option value="PLANNED_PLUS_TAT">Planned Completion + TAT</option>
                  </select>
                  <label className="text-[0.85rem] text-muted block mb-1">Description</label>
                  <textarea
                    value={workflowForm.description}
                    onChange={e => setWorkflowForm({ ...workflowForm, description: e.target.value })}
                    placeholder="Brief workflow purpose"
                    className="w-full box-border p-2 min-h-[60px] bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none focus:border-accent"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 mt-6">
                <button
                  type="button"
                  onClick={() => setShowAddWorkflowModal(false)}
                  className="btn-action-secondary border border-solid border-line"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={workflowPending}
                  className="btn-primary border border-solid border-transparent rounded-lg"
                >
                  Publish Workflow (v1.0)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
