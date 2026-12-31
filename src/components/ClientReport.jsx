'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import UniversalFilterBar, { UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createClient } from '@/utils/supabase/client';
import { Download, Columns, ChevronDown, Loader2, Edit2, FileText, Search, ChevronLeft, ChevronRight, Filter, Trash2, UserPlus, Check, X, Sliders, Sparkles, Settings, RotateCcw } from 'lucide-react';
import LeadProfilePanel from './LeadProfilePanel';
import ClientRegistration from './ClientRegistration';
import { logAuditAction } from '@/app/actions/audit';
import { archiveLeadsBatch } from '@/app/actions/leadEngine';
import { PremiumProgressLoader } from './PremiumProgressLoader';
import { normalizeEmployeeName, normalizeStateName, normalizeDistrictName, normalizeCityName } from '@/utils/dataSanitizer';
import ColumnSelectorModal from './TableControls/ColumnSelectorModal';
import MultiColumnFilterModal from './TableControls/MultiColumnFilterModal';
import ErrorBoundary from '@/components/ErrorBoundary';
import { upsertLeadsLocally, deleteLeadLocally } from '@/utils/offlineSync';
import { notifyRegistrationChanged } from '@/utils/clientRegistrationLifecycle';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import { formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadExcelRows } from '@/utils/excelTemplateBuilder';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

export const EDITABLE_COLUMNS = [
  { key: 'state_name', label: 'State' },
  { key: 'district_name', label: 'District' },
  { key: 'city_name', label: 'City' },
  { key: 'tehsil_name', label: 'Tehsil' },
  { key: 'block_name', label: 'Block' },
  { key: 'pin_code', label: 'PIN Code' },
  { key: 'address', label: 'Full Address' },
  { key: 'status', label: 'Client Status' },
  { key: 'priority', label: 'Lead Priority Type' },
  { key: 'source', label: 'Lead Source' },
  { key: 'source_name', label: 'Source Name' },
  { key: 'our_company', label: 'Our Company Name' },
  { key: 'company', label: 'Business Name' },
  { key: 'business_type', label: 'Business Type' },
  { key: 'business_gst', label: 'Business GST' },
  { key: 'business_contact_1', label: 'Business Contact 1' },
  { key: 'business_contact_2', label: 'Business Contact 2' },
  { key: 'business_email_1', label: 'Business Email 1' },
  { key: 'name', label: 'CP1 Name' },
  { key: 'phone', label: 'CP1 Mobile 1' },
  { key: 'email', label: 'CP1 Email 1' },
  { key: 'requirement', label: 'Requirement' },
  { key: 'investment', label: 'Investment' },
  { key: 'buying_timeline', label: 'Buying Timeline' },
  { key: 'entry_by', label: 'Entry By' }
];

// Column Data Manager & Bulk Editor Modal Component
function ColumnDataManagerModal({
  isOpen,
  onClose,
  initialTab = 'bulk',
  leads = [],
  filteredLeads = [],
  selectedRows = [],
  teamMembers = [],
  supabase,
  onUpdateCompleted
}) {
  const [activeTab, setActiveTab] = useState(initialTab); // 'bulk' | 'find_replace'
  const [selectedColumn, setSelectedColumn] = useState('state_name');
  
  // Bulk update state
  const [bulkScope, setBulkScope] = useState(selectedRows.length > 0 ? 'selected' : 'filtered');
  const [bulkNewValue, setBulkNewValue] = useState('');
  
  // Find & Replace state
  const [frScope, setFrScope] = useState('all');
  const [frFindText, setFrFindText] = useState('');
  const [frReplaceText, setFrReplaceText] = useState('');
  const [frExactMatch, setFrExactMatch] = useState(false);
  const [frMatchCase, setFrMatchCase] = useState(false);

  const [isExecuting, setIsExecuting] = useState(false);
  const [progressMsg, setProgressMsg] = useState('');

  useEffect(() => {
    setActiveTab(initialTab);
    if (selectedRows.length > 0) {
      setBulkScope('selected');
    } else {
      setBulkScope('filtered');
    }
  }, [initialTab, isOpen, selectedRows.length]);

  // Target leads based on scope for bulk update
  const getBulkTargetLeads = () => {
    if (bulkScope === 'selected') {
      return leads.filter(l => selectedRows.includes(l.id));
    }
    if (bulkScope === 'filtered') {
      return filteredLeads;
    }
    return leads;
  };

  // Target leads based on scope for find & replace
  const getFrTargetLeads = () => {
    if (frScope === 'selected') {
      return leads.filter(l => selectedRows.includes(l.id));
    }
    if (frScope === 'filtered') {
      return filteredLeads;
    }
    return leads;
  };

  // Live matching leads for Find & Replace
  const matchingFrLeads = useMemo(() => {
    const term = frFindText.trim();
    if (!term) return [];
    const pool = getFrTargetLeads();
    return pool.filter(lead => {
      const cellVal = String(lead[selectedColumn] || '');
      if (frExactMatch) {
        return frMatchCase ? cellVal === term : cellVal.toLowerCase() === term.toLowerCase();
      } else {
        return frMatchCase ? cellVal.includes(term) : cellVal.toLowerCase().includes(term.toLowerCase());
      }
    });
  }, [frFindText, selectedColumn, frScope, frExactMatch, frMatchCase, leads, filteredLeads, selectedRows]);

  const selectedColObj = EDITABLE_COLUMNS.find(c => c.key === selectedColumn) || EDITABLE_COLUMNS[0];

  // Handler for Bulk Column Update
  const handleExecuteBulkUpdate = async () => {
    const targets = getBulkTargetLeads();
    if (targets.length === 0) {
      alert('No leads found in selected scope to update.');
      return;
    }

    let cleanVal = bulkNewValue.trim();
    if (selectedColumn === 'state_name') cleanVal = normalizeStateName(cleanVal);
    if (selectedColumn === 'district_name') cleanVal = normalizeDistrictName(cleanVal);
    if (['city_name', 'tehsil_name', 'block_name'].includes(selectedColumn)) cleanVal = normalizeCityName(cleanVal);
    if (['entry_by', 'created_by'].includes(selectedColumn)) cleanVal = normalizeEmployeeName(cleanVal, teamMembers);

    if (!(await crmConfirm(`Are you sure you want to update "${selectedColObj.label}" to "${cleanVal || '(Blank)'}" for ${targets.length} lead(s)?`))) {
      return;
    }

    try {
      setIsExecuting(true);
      setProgressMsg(`Updating ${targets.length} leads...`);
      const targetIds = targets.map(l => l.id);

      // Batch update in chunks of 500
      for (let i = 0; i < targetIds.length; i += 500) {
        const chunk = targetIds.slice(i, i + 500);
        const { error } = await supabase
          .from('leads')
          .update({ [selectedColumn]: cleanVal })
          .in('id', chunk);
        if (error) throw error;
      }

      await logAuditAction(
        'Bulk Column Update',
        `Bulk updated column "${selectedColObj.label}" to "${cleanVal}" on ${targets.length} lead(s)`
      );

      onUpdateCompleted(targetIds, selectedColumn, cleanVal);
      alert(`Successfully updated "${selectedColObj.label}" on ${targets.length} lead(s)!`);
      onClose();
    } catch (err) {
      console.error('Error executing bulk update:', err);
      alert('Failed to update: ' + err.message);
    } finally {
      setIsExecuting(false);
      setProgressMsg('');
    }
  };

  // Handler for Find & Replace
  const handleExecuteFindReplace = async () => {
    if (!frFindText.trim()) {
      alert('Please enter text to find.');
      return;
    }
    if (matchingFrLeads.length === 0) {
      alert('No matching leads found with current find criteria.');
      return;
    }

    if (!(await crmConfirm(`Are you sure you want to replace "${frFindText}" with "${frReplaceText}" in column "${selectedColObj.label}" for ${matchingFrLeads.length} lead(s)?`))) {
      return;
    }

    try {
      setIsExecuting(true);
      setProgressMsg(`Replacing across ${matchingFrLeads.length} leads...`);

      // Prepare updates for each lead
      const updatesMap = {};
      matchingFrLeads.forEach(lead => {
        const oldVal = String(lead[selectedColumn] || '');
        let newVal = '';
        if (frExactMatch) {
          newVal = frReplaceText;
        } else {
          const regex = new RegExp(frFindText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), frMatchCase ? 'g' : 'gi');
          newVal = oldVal.replace(regex, frReplaceText);
        }

        if (selectedColumn === 'state_name') newVal = normalizeStateName(newVal);
        if (selectedColumn === 'district_name') newVal = normalizeDistrictName(newVal);
        if (['city_name', 'tehsil_name', 'block_name'].includes(selectedColumn)) newVal = normalizeCityName(newVal);
        if (['entry_by', 'created_by'].includes(selectedColumn)) newVal = normalizeEmployeeName(newVal, teamMembers);

        updatesMap[lead.id] = newVal;
      });

      // Execute updates
      const matchIds = Object.keys(updatesMap);
      for (const id of matchIds) {
        const newVal = updatesMap[id];
        const { error } = await supabase
          .from('leads')
          .update({ [selectedColumn]: newVal })
          .eq('id', id);
        if (error) throw error;
      }

      await logAuditAction(
        'Find and Replace',
        `Replaced "${frFindText}" with "${frReplaceText}" in column "${selectedColObj.label}" on ${matchIds.length} lead(s)`
      );

      onUpdateCompleted(matchIds, selectedColumn, null, updatesMap);
      alert(`Successfully replaced text in ${matchIds.length} lead(s)!`);
      onClose();
    } catch (err) {
      console.error('Error executing find & replace:', err);
      alert('Failed to execute find & replace: ' + err.message);
    } finally {
      setIsExecuting(false);
      setProgressMsg('');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-container crm-saas-modal-backdrop z-[100000]">
      <div className="crm-saas-modal w-full max-w-[620px] overflow-hidden flex flex-col">
        
        {/* Header */}
        <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-raised">
          <div>
            <h3 className="m-0 text-lg font-bold text-ink flex items-center gap-2">
              <Sliders size={20} className="text-accent shrink-0" /> Column Data Manager & Bulk Editor
            </h3>
            <p className="hidden md:block mt-1 mb-0 text-xs text-muted">
              Bulk update or find-and-replace values across any column in this report.
            </p>
          </div>
          <button type="button" onClick={onClose} className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-md transition-colors">
            <X size={20} />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex overflow-x-auto whitespace-nowrap no-scrollbar border-0 border-b border-solid border-line bg-surface">
          <button
            type="button"
            onClick={() => setActiveTab('bulk')}
            className={`shrink-0 whitespace-nowrap flex-1 py-3 px-4 border-0 border-b-[3px] border-solid cursor-pointer text-sm flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'bulk'
                ? 'bg-surface border-accent font-bold text-accent'
                : 'bg-raised border-transparent font-medium text-muted hover:text-ink'
            }`}
          >
            <Edit2 size={16} /> Bulk Column Update
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('find_replace')}
            className={`shrink-0 whitespace-nowrap flex-1 py-3 px-4 border-0 border-b-[3px] border-solid cursor-pointer text-sm flex items-center justify-center gap-1.5 transition-colors ${
              activeTab === 'find_replace'
                ? 'bg-surface border-accent font-bold text-accent'
                : 'bg-raised border-transparent font-medium text-muted hover:text-ink'
            }`}
          >
            <Search size={16} /> Find & Replace in Column
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 max-h-[65vh] overflow-y-auto flex flex-col gap-5">
          
          {/* Target Column Selector */}
          <div>
            <label className="block text-sm font-semibold text-ink mb-1.5">
              1. Select Column to Modify:
            </label>
            <select
              value={selectedColumn}
              onChange={e => setSelectedColumn(e.target.value)}
              className="crm-saas-input w-full px-3 py-2 text-sm"
            >
              {EDITABLE_COLUMNS.map(col => (
                <option key={col.key} value={col.key}>{col.label} ({col.key})</option>
              ))}
            </select>
          </div>

          {/* TAB 1: BULK UPDATE */}
          {activeTab === 'bulk' && (
            <>
              {/* Target Scope */}
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  2. Apply Changes To:
                </label>
                <div className="flex flex-col gap-2 bg-raised p-3 rounded-lg border border-solid border-line">
                  {selectedRows.length > 0 && (
                    <label className="flex items-center gap-2 cursor-pointer text-sm text-ink tabular-nums">
                      <input type="radio" name="bulkScope" value="selected" checked={bulkScope === 'selected'} onChange={() => setBulkScope('selected')} className="accent-accent cursor-pointer border-0" />
                      <span><strong>Selected Leads Only</strong> ({selectedRows.length} leads checked)</span>
                    </label>
                  )}
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-ink tabular-nums">
                    <input type="radio" name="bulkScope" value="filtered" checked={bulkScope === 'filtered'} onChange={() => setBulkScope('filtered')} className="accent-accent cursor-pointer border-0" />
                    <span><strong>Currently Filtered Leads</strong> ({filteredLeads.length} leads matching current filters)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-sm text-ink tabular-nums">
                    <input type="radio" name="bulkScope" value="all" checked={bulkScope === 'all'} onChange={() => setBulkScope('all')} className="accent-accent cursor-pointer border-0" />
                    <span><strong>All Leads in Report</strong> ({leads.length} total leads)</span>
                  </label>
                </div>
              </div>

              {/* New Value Input */}
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  3. Enter New Value for <em>{selectedColObj.label}</em>:
                </label>
                <input
                  type="text"
                  placeholder={`Enter new ${selectedColObj.label}...`}
                  value={bulkNewValue}
                  onChange={e => setBulkNewValue(e.target.value)}
                  className="crm-saas-input w-full px-3 py-2 text-sm"
                />
              </div>

              {/* Summary Box */}
              <div className="px-4 py-3 bg-blue-500/10 rounded-lg border border-solid border-blue-500/30 text-xs text-blue-700 dark:text-blue-300 tabular-nums">
                💡 <strong>Action Summary:</strong> Will update <strong>{getBulkTargetLeads().length}</strong> lead(s). Column <strong>{selectedColObj.label}</strong> will be set to <code>"{bulkNewValue || '(Blank)'}"</code>.
              </div>
            </>
          )}

          {/* TAB 2: FIND & REPLACE */}
          {activeTab === 'find_replace' && (
            <>
              {/* Target Scope */}
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  2. Search Scope:
                </label>
                <div className="flex flex-wrap gap-4 bg-raised px-3 py-2.5 rounded-lg border border-solid border-line">
                  <label className="flex items-center gap-1.5 cursor-pointer text-sm text-ink tabular-nums">
                    <input type="radio" name="frScope" value="all" checked={frScope === 'all'} onChange={() => setFrScope('all')} className="accent-accent cursor-pointer border-0" />
                    <span>All Leads ({leads.length})</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer text-sm text-ink tabular-nums">
                    <input type="radio" name="frScope" value="filtered" checked={frScope === 'filtered'} onChange={() => setFrScope('filtered')} className="accent-accent cursor-pointer border-0" />
                    <span>Filtered ({filteredLeads.length})</span>
                  </label>
                  {selectedRows.length > 0 && (
                    <label className="flex items-center gap-1.5 cursor-pointer text-sm text-ink tabular-nums">
                      <input type="radio" name="frScope" value="selected" checked={frScope === 'selected'} onChange={() => setFrScope('selected')} className="accent-accent cursor-pointer border-0" />
                      <span>Selected ({selectedRows.length})</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Find Text */}
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  3. Find Text in <em>{selectedColObj.label}</em>:
                </label>
                <input
                  type="text"
                  placeholder="e.g. Jammu & Kashmir or old text..."
                  value={frFindText}
                  onChange={e => setFrFindText(e.target.value)}
                  className="crm-saas-input w-full px-3 py-2 text-sm"
                />
              </div>

              {/* Replace With Text */}
              <div>
                <label className="block text-sm font-semibold text-ink mb-1.5">
                  4. Replace With:
                </label>
                <input
                  type="text"
                  placeholder="e.g. Jammu and Kashmir or new text..."
                  value={frReplaceText}
                  onChange={e => setFrReplaceText(e.target.value)}
                  className="crm-saas-input w-full px-3 py-2 text-sm"
                />
              </div>

              {/* Matching Options */}
              <div className="flex flex-wrap gap-6 text-xs text-ink">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={frExactMatch} onChange={e => setFrExactMatch(e.target.checked)} className="accent-accent cursor-pointer border-0" />
                  <span>Exact match only (entire cell)</span>
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={frMatchCase} onChange={e => setFrMatchCase(e.target.checked)} className="accent-accent cursor-pointer border-0" />
                  <span>Match case (case-sensitive)</span>
                </label>
              </div>

              {/* Live Preview Box */}
              <div className={`px-4 py-3 rounded-lg border border-solid text-sm tabular-nums ${
                matchingFrLeads.length > 0
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
              }`}>
                {frFindText.trim() ? (
                  <span>
                    🔎 <strong>Preview:</strong> Found <strong>{matchingFrLeads.length}</strong> matching lead(s) containing <code>"{frFindText}"</code> in <strong>{selectedColObj.label}</strong>.
                  </span>
                ) : (
                  <span>Type text in "Find Text" above to see live matching results.</span>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-0 border-t border-solid border-line flex justify-end gap-3 bg-raised">
          <button
            type="button"
            onClick={onClose}
            disabled={isExecuting}
            className="crm-saas-btn-secondary px-4 py-2 text-sm cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            Cancel
          </button>
          
          {activeTab === 'bulk' ? (
            <button
              type="button"
              onClick={handleExecuteBulkUpdate}
              disabled={isExecuting || getBulkTargetLeads().length === 0}
              className="crm-saas-btn-primary px-5 py-2 text-sm inline-flex items-center gap-2 tabular-nums cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isExecuting ? <Loader2 size={16} className="animate-spin" /> : <Edit2 size={16} />}
              {progressMsg || `Apply Update (${getBulkTargetLeads().length} Leads)`}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleExecuteFindReplace}
              disabled={isExecuting || matchingFrLeads.length === 0}
              className={`px-5 py-2 border-0 rounded-xl text-white text-sm font-semibold inline-flex items-center gap-2 tabular-nums transition-colors ${
                isExecuting || matchingFrLeads.length === 0
                  ? 'bg-emerald-500/40 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-700 cursor-pointer'
              }`}
            >
              {isExecuting ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
              {progressMsg || `Replace All (${matchingFrLeads.length} Matches)`}
            </button>
          )}
        </div>

      </div>
    </div>
  );
}

// Searchable Employee Select Dropdown Component
function SearchableEmployeeSelect({ teamMembers = [], value, onChange, placeholder = "Select Employee..." }) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [isOpen]);

  const selectedMember = teamMembers.find(m => m.user_id === value || m.id === value);

  const activeMembers = useMemo(() => {
    return (teamMembers || []).filter(m => {
      if (m.user_id === value || m.id === value) return true;
      const status = String(m.emp_status || m.status || 'Active').toLowerCase().trim();
      if (['inactive', 'terminated', 'resigned', 'trash', 'draft'].includes(status)) return false;
      if (m.is_approved === false) return false;
      if (m.role === 'customer') return false;
      return true;
    });
  }, [teamMembers, value]);

  const filteredList = useMemo(() => {
    const term = searchTerm.toLowerCase().trim();
    if (!term) return activeMembers;
    return activeMembers.filter(m => {
      const name = (m.emp_name || '').toLowerCase();
      const email = (m.email || '').toLowerCase();
      const dept = (m.emp_department || m.department || '').toLowerCase();
      const code = (m.emp_id || m.emp_code || '').toLowerCase();
      return name.includes(term) || email.includes(term) || dept.includes(term) || code.includes(term);
    });
  }, [activeMembers, searchTerm]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => {
          setIsOpen(prev => !prev);
          setSearchTerm('');
        }}
        className={`crm-saas-input flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-sm cursor-pointer min-w-[160px] max-w-[220px] outline-none ${
          value ? 'text-ink font-semibold' : 'text-muted font-normal'
        } ${isOpen ? 'ring-2 ring-accent/40 border-accent' : ''}`}
      >
        <span className="truncate">
          {selectedMember ? (selectedMember.emp_name || selectedMember.email) : placeholder}
        </span>
        <ChevronDown size={14} className="shrink-0 opacity-70" />
      </button>

      {isOpen && (
        <div className="crm-saas-card absolute top-[calc(100%+4px)] left-0 z-[99999] w-[260px] p-2 shadow-xl flex flex-col gap-1.5">
          {/* Search Input */}
          <div className="relative flex items-center">
            <Search size={14} className="absolute left-2 text-muted pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search employee..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="crm-saas-input w-full py-1.5 pr-2 pl-7 text-xs"
            />
          </div>

          {/* Members List */}
          <div className="max-h-[200px] overflow-y-auto flex flex-col gap-0.5">
            {filteredList.length === 0 ? (
              <div className="p-2 text-center text-xs text-muted">
                No employee found
              </div>
            ) : (
              filteredList.map(member => {
                const memberId = member.user_id || member.id;
                const isSelected = memberId === value;
                return (
                  <div
                    key={memberId}
                    onClick={() => {
                      onChange(memberId);
                      setIsOpen(false);
                    }}
                    className={`px-2 py-1.5 rounded-md cursor-pointer text-xs flex items-center justify-between transition-colors ${
                      isSelected
                        ? 'bg-accent text-white'
                        : 'bg-transparent text-ink hover:bg-raised'
                    }`}
                  >
                    <div className="flex flex-col overflow-hidden">
                      <span className={`truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                        {member.emp_name || member.email}
                      </span>
                      {(member.emp_department || member.emp_id) && (
                        <span className="text-[0.7rem] opacity-80 truncate">
                          {[member.emp_id, member.emp_department].filter(Boolean).join(' • ')}
                        </span>
                      )}
                    </div>
                    {isSelected && <Check size={14} className="ml-1 shrink-0" />}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const ALL_COLUMNS = [
  { key: 'lead_formatted_id', label: 'Lead ID' },
  { key: 'id', label: 'Lead DBID' },
  { key: 'created_at', label: 'Created At' },
  { key: 'lead_date', label: 'Lead Date' },
  { key: 'our_company', label: 'Our Company Name' },
  { key: 'source', label: 'Lead Source' },
  { key: 'source_name', label: 'Source Name' },
  { key: 'created_by', label: 'Created By' },
  { key: 'entry_by', label: 'Entry By' },
  { key: 'assigned_to_name', label: 'Assigned To' },
  { key: 'status', label: 'Lead Status' },
  { key: 'priority', label: 'Lead Priority Type' },
  
  { key: 'company', label: 'Business Name' },
  { key: 'business_type', label: 'Business Type' },
  { key: 'business_gst', label: 'Business GST' },
  { key: 'business_contact_aio', label: 'Business Contact in AIO' },
  { key: 'business_email_aio', label: 'Business Mail in AIO' },
  { key: 'cp_name_aio', label: 'CP Name in AIO' },
  { key: 'cp_mobile_aio', label: 'CP Mobile in AIO' },
  { key: 'cp_email_aio', label: 'CP Mail in AIO' },
  { key: 'business_contact_1', label: 'Business Contact 1' },
  { key: 'business_contact_2', label: 'Business Contact 2' },
  { key: 'business_alt_1', label: 'Business Alt 1' },
  { key: 'business_alt_2', label: 'Business Alt 2' },
  { key: 'business_email_1', label: 'Business Email 1' },
  { key: 'business_email_2', label: 'Business Email 2' },
  { key: 'business_alt_email_1', label: 'Business Alt Email 1' },
  { key: 'business_alt_email_2', label: 'Business Alt Email 2' },
  
  { key: 'name', label: 'CP1 Name' },
  { key: 'phone', label: 'CP1 Mobile 1' },
  { key: 'cp1_mobile_2', label: 'CP1 Mobile 2' },
  { key: 'cp1_alt_1', label: 'CP1 Alt 1' },
  { key: 'cp1_alt_2', label: 'CP1 Alt 2' },
  { key: 'email', label: 'CP1 Email 1' },
  { key: 'cp1_email_2', label: 'CP1 Email 2' },

  { key: 'cp2_name', label: 'CP2 Name' },
  { key: 'cp2_mobile_1', label: 'CP2 Mobile 1' },
  { key: 'cp2_mobile_2', label: 'CP2 Mobile 2' },
  { key: 'cp2_alt_1', label: 'CP2 Alt 1' },
  { key: 'cp2_alt_2', label: 'CP2 Alt 2' },
  { key: 'cp2_email_1', label: 'CP2 Email 1' },
  { key: 'cp2_email_2', label: 'CP2 Email 2' },

  { key: 'cp3_name', label: 'CP3 Name' },
  { key: 'cp3_mobile_1', label: 'CP3 Mobile 1' },
  { key: 'cp3_mobile_2', label: 'CP3 Mobile 2' },
  { key: 'cp3_alt_1', label: 'CP3 Alt 1' },
  { key: 'cp3_alt_2', label: 'CP3 Alt 2' },
  { key: 'cp3_email_1', label: 'CP3 Email 1' },
  { key: 'cp3_email_2', label: 'CP3 Email 2' },

  { key: 'state_name', label: 'State' },
  { key: 'district_name', label: 'District' },
  { key: 'pin_code', label: 'PIN Code' },
  { key: 'city_name', label: 'City' },
  { key: 'tehsil_name', label: 'Tehsil' },
  { key: 'block_name', label: 'Block' },
  { key: 'address', label: 'Full Address' },

  { key: 'requirement', label: 'Requirement' },
  { key: 'investment', label: 'Investment' },
  { key: 'buying_timeline', label: 'Buying Timeline' }
];

export const DEFAULT_CLIENT_REPORT_COL_WIDTHS = {
  lead_formatted_id: 120,
  id: 80,
  created_at: 160,
  lead_date: 130,
  our_company: 170,
  source: 140,
  source_name: 150,
  created_by: 140,
  entry_by: 140,
  assigned_to_name: 200,
  status: 140,
  priority: 130,
  company: 180,
  business_type: 140,
  business_gst: 150,
  business_contact_aio: 140,
  business_email_aio: 180,
  cp_name_aio: 150,
  cp_mobile_aio: 140,
  cp_email_aio: 180,
  business_contact_1: 140,
  business_contact_2: 140,
  business_alt_1: 140,
  business_alt_2: 140,
  business_email_1: 180,
  business_email_2: 180,
  business_alt_email_1: 180,
  business_alt_email_2: 180,
  name: 150,
  phone: 140,
  cp1_mobile_2: 140,
  cp1_alt_1: 140,
  cp1_alt_2: 140,
  email: 180,
  cp1_email_2: 180,
  cp2_name: 150,
  cp2_mobile_1: 140,
  cp2_mobile_2: 140,
  cp2_alt_1: 140,
  cp2_alt_2: 140,
  cp2_email_1: 180,
  cp2_email_2: 180,
  cp3_name: 150,
  cp3_mobile_1: 140,
  cp3_mobile_2: 140,
  cp3_alt_1: 140,
  cp3_alt_2: 140,
  cp3_email_1: 180,
  cp3_email_2: 180,
  state_name: 140,
  district_name: 140,
  pin_code: 100,
  city_name: 130,
  tehsil_name: 130,
  block_name: 130,
  address: 240,
  requirement: 220,
  investment: 130,
  buying_timeline: 140
};

export const CLIENT_REPORT_MIN_WIDTHS = {
  id: 60,
  pin_code: 80,
  status: 90,
  priority: 90
};

export default function ClientReport({ 
  initialData = [], 
  teamMembers = [], 
  userName,
  userId = '',
  userCompany = '',
  userRole = '',
  stages = null,
  moduleAccess = {},
  canImportExport = false,
  onLeadsChange,
  onLeadsDeleted = null
}) {
  const supabase = createClient();
  const isAdmin = userRole === 'admin' || userRole === 'Admin';
  const reportAccess = moduleAccess?.['report'] || {};
  const leadsAccess = moduleAccess?.['leads'] || {};

  // Delete permission: only admin or users with explicit delete = true or can_delete_leads power
  const canDelete = isAdmin || moduleAccess?.can_delete_leads === true || reportAccess?.delete === true || leadsAccess?.delete === true;

  // Assign permission: admin, managers, or users with explicit manager access or can_assign_leads power
  const canAssign = isAdmin || moduleAccess?.can_assign_leads === true || reportAccess?.is_manager === true || leadsAccess?.is_manager === true;

  // Export permission: strict Manage Access -> Additional Powers (can_export_data)
  const { canExport } = useDataPowers({ moduleAccess, userRole });

  // Edit permission:
  const canEdit = isAdmin || reportAccess?.edit !== false;

  // Manage Column Data / Bulk Update / Find-Replace permission: ONLY Admin or users with explicit can_manage_column_data power
  const canManageData = isAdmin || moduleAccess?.can_manage_column_data === true;

  const [reportView, setReportView] = useTableViewPreference('ClientReport-1');
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [showFilterModal, setShowFilterModal] = useState(false);
  const [filterRules, setFilterRules] = useState({});
  const [filterConditionType, setFilterConditionType] = useState('AND');
  
  // Data Manager Modal State
  const [isDataManagerOpen, setIsDataManagerOpen] = useState(false);
  const [dataManagerTab, setDataManagerTab] = useState('bulk');
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  
  // Profile Panel State
  const [selectedLead, setSelectedLead] = useState(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [profileMode, setProfileMode] = useState('history');
  const [activeRowId, setActiveRowId] = useState(null);
  
  // Selection State for Deletion & Assignment
  const [selectedRows, setSelectedRows] = useState([]);
  const [selectedAssignee, setSelectedAssignee] = useState('');
  const [isAssigning, setIsAssigning] = useState(false);

  // Search, Filter & Pagination State
  const [globalSearch, setGlobalSearch] = useState('');
  const [columnFilters, setColumnFilters] = useState({});
  const [activeFilterColumn, setActiveFilterColumn] = useState(null);
  const [filterSearchText, setFilterSearchText] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(() => {
    let size = '15';
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.defaultPageSize) size = String(settings.defaultPageSize);
      } catch (e) {}
    }
    return size;
  });
  
  const [pageJump, setPageJump] = useState(() => {
    let jump = 7;
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.pageNumberingJump) jump = settings.pageNumberingJump;
      } catch (e) {}
    }
    return jump;
  });
  
  const [availablePageSizes, setAvailablePageSizes] = useState(() => {
    let sizes = [3, 5, 10, 15, 20, 50, 100];
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.availablePageSizes) {
          sizes = settings.availablePageSizes.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
        }
      } catch (e) {}
    }
    return sizes;
  });

  useEffect(() => {
    const applyNavSettings = (settings) => {
      if (!settings) return;
      if (settings.defaultPageSize !== undefined) {
        setItemsPerPage(String(settings.defaultPageSize));
      }
      if (settings.pageNumberingJump) {
        setPageJump(settings.pageNumberingJump);
      }
      if (settings.availablePageSizes) {
        const sizes = settings.availablePageSizes.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
        if (sizes.length > 0) setAvailablePageSizes(sizes);
      }
    };

    const handleNavUpdate = () => {
      try {
        const cached = localStorage.getItem('crmPageNavSettings');
        if (cached) {
          applyNavSettings(JSON.parse(cached));
        }
      } catch (e) {}
    };

    window.addEventListener('crm_page_nav_updated', handleNavUpdate);
    window.addEventListener('crm_config_updated', handleNavUpdate);
    return () => {
      window.removeEventListener('crm_page_nav_updated', handleNavUpdate);
      window.removeEventListener('crm_config_updated', handleNavUpdate);
    };
  }, []);

  // ⚡ PERF FIX: Memoize filteredLeads — prevents re-filtering 12,430+ leads on every render (paginator click, selection, etc.)
  const filteredLeads = useMemo(() => {
    // Pre-compile rule keys once
    const ruleKeys = Object.keys(filterRules).filter(k => filterRules[k]?.value && filterRules[k].value.trim() !== '');
    const compiledRules = ruleKeys.map(key => ({
      key,
      condition: filterRules[key].condition || 'contains',
      targetVal: String(filterRules[key].value || '').toLowerCase().trim()
    }));
    const isOR = filterConditionType === 'OR';
    const searchLower = globalSearch ? globalSearch.toLowerCase().trim() : '';
    const colFilterKeys = Object.keys(columnFilters).filter(k => columnFilters[k]?.length > 0);

    return leads.filter(lead => {
      // 1. Global Search — scan fields directly for speed
      if (searchLower) {
        let found = false;
        const vals = Object.values(lead);
        for (let i = 0; i < vals.length; i++) {
          if (String(vals[i] || '').toLowerCase().includes(searchLower)) { found = true; break; }
        }
        if (!found) return false;
      }

      // 2. Legacy Column Header Filters (short-circuit on mismatch)
      for (let i = 0; i < colFilterKeys.length; i++) {
        const key = colFilterKeys[i];
        const activeValues = columnFilters[key];
        let cellVal = lead[key];
        if (key === 'created_at' && cellVal) cellVal = new Date(cellVal).toLocaleString();
        const strVal = String(cellVal !== undefined && cellVal !== null ? cellVal : '').trim();
        if (!activeValues.includes(strVal)) return false;
      }

      // 3. Advanced Multi-Column Rules (short-circuit AND/OR)
      if (compiledRules.length > 0) {
        for (let i = 0; i < compiledRules.length; i++) {
          const { key, condition, targetVal } = compiledRules[i];
          let cellVal = lead[key] !== undefined && lead[key] !== null ? String(lead[key]).toLowerCase().trim() : '';
          if (key === 'created_at' && lead[key]) cellVal = new Date(lead[key]).toLocaleString('en-IN').toLowerCase().trim();

          let matches;
          switch (condition) {
            case 'start_with': matches = cellVal.startsWith(targetVal); break;
            case 'equal':      matches = cellVal === targetVal; break;
            case 'not_equal':  matches = cellVal !== targetVal; break;
            default:           matches = cellVal.includes(targetVal); break;
          }
          if (isOR) { if (matches) return true; }
          else { if (!matches) return false; }
        }
        if (isOR) return false;
      }

      return true;
    });
  }, [leads, globalSearch, columnFilters, filterRules, filterConditionType]);

  const getUniqueValues = (key) => {
    // Determine if other filters are active
    const otherColumnFilterKeys = Object.keys(columnFilters).filter(k => k !== key && columnFilters[k]?.length > 0);
    const otherRuleKeys = Object.keys(filterRules).filter(k => k !== key && filterRules[k]?.value && filterRules[k].value.trim() !== '');
    const hasGlobal = Boolean(globalSearch && globalSearch.trim() !== '');

    let candidateLeads = leads;
    if (hasGlobal || otherColumnFilterKeys.length > 0 || otherRuleKeys.length > 0) {
      const searchLower = hasGlobal ? globalSearch.toLowerCase() : '';
      const compiledRules = otherRuleKeys.map(rKey => ({
        key: rKey,
        condition: filterRules[rKey].condition || 'contains',
        targetVal: String(filterRules[rKey].value || '').toLowerCase().trim()
      }));
      const isOR = filterConditionType === 'OR';

      candidateLeads = leads.filter(lead => {
        // 1. Global Search
        if (hasGlobal) {
          let found = false;
          const vals = Object.values(lead);
          for (let i = 0; i < vals.length; i++) {
            if (String(vals[i] || '').toLowerCase().includes(searchLower)) { found = true; break; }
          }
          if (!found) return false;
        }

        // 2. Other Column Header Filters
        for (const colKey of otherColumnFilterKeys) {
          const activeValues = columnFilters[colKey];
          if (activeValues && activeValues.length > 0) {
            let cellVal = lead[colKey];
            if (colKey === 'created_at' && cellVal) cellVal = new Date(cellVal).toLocaleString();
            const strVal = String(cellVal !== undefined && cellVal !== null ? cellVal : '').trim();
            if (!activeValues.includes(strVal)) return false;
          }
        }

        // 3. Other Advanced Rules (short-circuit)
        if (compiledRules.length > 0) {
          for (let i = 0; i < compiledRules.length; i++) {
            const { key: rKey, condition, targetVal } = compiledRules[i];
            let cellVal = lead[rKey] !== undefined && lead[rKey] !== null ? String(lead[rKey]).toLowerCase().trim() : '';
            if (rKey === 'created_at' && lead[rKey]) cellVal = new Date(lead[rKey]).toLocaleString('en-IN').toLowerCase().trim();
            let matches;
            switch (condition) {
              case 'start_with': matches = cellVal.startsWith(targetVal); break;
              case 'equal':      matches = cellVal === targetVal; break;
              case 'not_equal':  matches = cellVal !== targetVal; break;
              default:           matches = cellVal.includes(targetVal); break;
            }
            if (isOR) { if (matches) return true; }
            else { if (!matches) return false; }
          }
          if (isOR) return false;
        }

        return true;
      });
    }

    const vals = candidateLeads.map(l => {
      let v = l[key];
      if (key === 'created_at' && v) v = new Date(v).toLocaleString();
      return String(v !== undefined && v !== null ? v : '').trim();
    });
    return [...new Set(vals)].sort((a, b) => {
      if (a === '') return 1;
      if (b === '') return -1;
      return a.localeCompare(b, undefined, { sensitivity: 'base' });
    });
  };

  const handleToggleColumnFilter = (colKey, value) => {
    setColumnFilters(prev => {
      const current = prev[colKey] || [];
      const updated = current.includes(value) ? current.filter(v => v !== value) : [...current, value];
      return { ...prev, [colKey]: updated };
    });
    setCurrentPage(1);
  };

  // Default to showing first 14 columns so Assigned To is visible by default
  const [visibleColumns, setVisibleColumns] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('clientReportVisibleColumns');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            // Auto include assigned_to_name if created_by is visible and assigned_to_name isn't in it yet
            if (!parsed.includes('assigned_to_name') && parsed.includes('created_by')) {
              const idx = parsed.indexOf('created_by');
              parsed.splice(idx + 2, 0, 'assigned_to_name');
            }
            return parsed;
          }
        }
      } catch (e) {
        console.error('Error reading clientReportVisibleColumns', e);
      }
    }
    return ALL_COLUMNS.slice(0, 14).map(c => c.key);
  });

  const [reportColumns, setReportColumns] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const savedOrder = localStorage.getItem('clientReportColumnsOrder');
        if (savedOrder) {
          const orderKeys = JSON.parse(savedOrder);
          if (Array.isArray(orderKeys) && orderKeys.length > 0) {
            const existing = ALL_COLUMNS.filter(c => orderKeys.includes(c.key))
              .sort((a, b) => orderKeys.indexOf(a.key) - orderKeys.indexOf(b.key));
            const newCols = ALL_COLUMNS.filter(c => !orderKeys.includes(c.key));
            return [...existing, ...newCols];
          }
        }
      } catch (e) {
        console.error('Error reading clientReportColumnsOrder', e);
      }
    }
    return ALL_COLUMNS;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('clientReportVisibleColumns', JSON.stringify(visibleColumns));
    }
  }, [visibleColumns]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('clientReportColumnsOrder', JSON.stringify(reportColumns.map(c => c.key)));
    }
  }, [reportColumns]);

  // Column width resizing hook with persistence & drag isolation
  const {
    columnWidths,
    isResizing,
    handleResizeStart,
    resetColWidth,
    resetAllColWidths
  } = useTableColumnResize(DEFAULT_CLIENT_REPORT_COL_WIDTHS, 'crm_client_report_col_widths', CLIENT_REPORT_MIN_WIDTHS);

  const getColWidth = (key) => {
    return columnWidths[key] || DEFAULT_CLIENT_REPORT_COL_WIDTHS[key] || 150;
  };

  const visibleReportCols = useMemo(() => {
    return reportColumns.filter(c => visibleColumns.includes(c.key));
  }, [reportColumns, visibleColumns]);

  const totalReportTableWidth = useMemo(() => {
    let w = ((canDelete || canAssign) ? 44 : 0) + 70;
    visibleReportCols.forEach(col => {
      w += getColWidth(col.key);
    });
    return w;
  }, [visibleReportCols, columnWidths, canDelete, canAssign]);

  const moveReportColumn = (key, direction) => {
    setReportColumns(prev => {
      const newOrder = [...prev];
      const index = newOrder.findIndex(c => c.key === key);
      if (index === -1) return prev;
      
      const targetIndex = direction === 'up' ? index - 1 : index + 1;
      if (targetIndex < 0 || targetIndex >= newOrder.length) return prev;
      
      const temp = newOrder[index];
      newOrder[index] = newOrder[targetIndex];
      newOrder[targetIndex] = temp;
      
      return newOrder;
    });
  };

  useEffect(() => {
    if (initialData && initialData.length > 0) {
      const processed = initialData
        .filter(lead => lead && lead.status !== 'DRAFT' && !lead.registration_deleted_at)
        .map((lead) => {
        const assignedName = lead.assigned_to 
          ? normalizeEmployeeName(lead.assigned_to, teamMembers) 
          : (lead.assigned_to_name ? normalizeEmployeeName(lead.assigned_to_name, teamMembers) : 'Unassigned');
        
        const createdByName = lead.created_by ? normalizeEmployeeName(lead.created_by, teamMembers) : '';
        const entryByName = lead.entry_by ? normalizeEmployeeName(lead.entry_by, teamMembers) : '';
        const stateName = normalizeStateName(lead.state_name || lead.state || lead.business_state || '');
        const districtName = normalizeDistrictName(lead.district_name || lead.district || lead.business_district || '');
        const cityName = normalizeCityName(lead.city_name || lead.city || lead.business_city || '');
        const tehsilName = normalizeCityName(lead.tehsil_name || lead.tehsil || '');
        const blockName = normalizeCityName(lead.block_name || lead.block || '');

        return {
          ...lead,
          lead_formatted_id: lead.lead_ref_id || lead.id,
          created_by: createdByName || lead.created_by,
          entry_by: entryByName || lead.entry_by,
          assigned_to_name: assignedName,
          state_name: stateName || lead.state_name || '',
          district_name: districtName || lead.district_name || '',
          city_name: cityName || lead.city_name || '',
          tehsil_name: tehsilName || lead.tehsil_name || '',
          block_name: blockName || lead.block_name || '',
          business_contact_aio: [lead.business_contact_1, lead.business_contact_2, lead.business_alt_1, lead.business_alt_2].filter(Boolean).join(', '),
          business_email_aio: [lead.business_email_1, lead.business_email_2, lead.business_alt_email_1, lead.business_alt_email_2].filter(Boolean).join(', '),
          cp_name_aio: [lead.name, lead.cp2_name, lead.cp3_name].filter(Boolean).join(', '),
          cp_mobile_aio: [
            lead.phone, lead.cp1_mobile_2, lead.cp1_alt_1, lead.cp1_alt_2,
            lead.cp2_mobile_1, lead.cp2_mobile_2, lead.cp2_alt_1, lead.cp2_alt_2,
            lead.cp3_mobile_1, lead.cp3_mobile_2, lead.cp3_alt_1, lead.cp3_alt_2
          ].filter(Boolean).join(', '),
          cp_email_aio: [lead.email, lead.cp1_email_2, lead.cp2_email_1, lead.cp2_email_2, lead.cp3_email_1, lead.cp3_email_2].filter(Boolean).join(', ')
        };
      });
      // Sort descending for UI
      processed.sort((a,b) => new Date(b.created_at) - new Date(a.created_at));
      setLeads(processed);
      // Retain previously selected rows that still exist in the updated data
      setSelectedRows(prev => prev.filter(id => processed.some(l => l.id === id)));
    } else {
      setLeads([]);
      setSelectedRows([]);
    }
    setLoading(false);
  }, [initialData, teamMembers]);

  const handleLeadUpdated = (updatedLead) => {
    if (!updatedLead || !updatedLead.id) return;

    setSelectedLead(prev => (prev?.id === updatedLead.id ? { ...prev, ...updatedLead } : prev));

    setLeads(prev => prev.map(l => {
      if (l.id !== updatedLead.id) return l;
      const merged = { ...l, ...updatedLead };
      const assignedName = merged.assigned_to 
        ? normalizeEmployeeName(merged.assigned_to, teamMembers) 
        : (merged.assigned_to_name ? normalizeEmployeeName(merged.assigned_to_name, teamMembers) : 'Unassigned');
      return {
        ...merged,
        assigned_to_name: assignedName,
        lead_formatted_id: merged.lead_ref_id || merged.id
      };
    }));

    if (onLeadsChange) {
      onLeadsChange(updatedLead);
    }
  };

  const handleDeleteSelected = () => {
    if (!canDelete) {
      alert("Permission Denied: You do not have permission to delete leads.");
      return;
    }
    if (selectedRows.length === 0) return;
    setDeleteReason('');
    setDeleteError('');
    setShowDeleteModal(true);
  };

  const confirmArchiveSelected = async () => {
    if (!canDelete) {
      setDeleteError('Permission Denied: You do not have permission to delete leads.');
      return;
    }
    const cleanReason = deleteReason.trim();
    if (cleanReason.length < 3) {
      setDeleteError('Please enter a deletion reason (at least 3 characters).');
      return;
    }
    if (selectedRows.length === 0) {
      setShowDeleteModal(false);
      return;
    }

    try {
      setIsDeleting(true);
      setDeleteError('');
      const result = await archiveLeadsBatch(selectedRows, cleanReason);
      if (!result?.success) {
        const msg = result?.error || 'Could not move selected leads to Lead Deleted.';
        setDeleteError(msg);
        console.error('Error deleting leads:', msg);
        return;
      }

      const archivedIds = Array.isArray(result.archivedIds) ? result.archivedIds : [];
      const archivedIdSet = new Set(archivedIds);

      await Promise.allSettled(archivedIds.map(id => deleteLeadLocally(id)));

      setLeads(prev => prev.filter(l => !archivedIdSet.has(l.id)));
      setSelectedRows(prev => prev.filter(id => !archivedIdSet.has(id)));
      if (typeof onLeadsDeleted === 'function' && archivedIds.length > 0) {
        onLeadsDeleted(archivedIds);
      }
      if (archivedIds.length > 0) {
        const sampleRow = Array.isArray(result.archivedRows) && result.archivedRows[0]
          ? result.archivedRows[0]
          : { id: archivedIds[0] };
        notifyRegistrationChanged(sampleRow);
      }
      setShowDeleteModal(false);
      setDeleteReason('');
    } catch (err) {
      const msg = err?.message || err?.details || (typeof err === 'string' ? err : 'Unexpected error while moving leads to Lead Deleted.');
      console.error('Error deleting leads:', msg, err);
      setDeleteError(msg);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAssignSelected = async () => {
    if (!canAssign) {
      alert("Permission Denied: You do not have permission to assign leads.");
      return;
    }
    if (selectedRows.length === 0 || !selectedAssignee) {
      alert("Please select leads and an employee to assign them to.");
      return;
    }
    
    const assigneeObj = teamMembers.find(m => (m.user_id || m.id) === selectedAssignee);
    const assigneeName = assigneeObj?.emp_name || assigneeObj?.email || 'Agent';
    if (!(await crmConfirm(`Are you sure you want to assign ${selectedRows.length} lead(s) to ${assigneeName}?`))) return;

    try {
      setIsAssigning(true);
      const chunkSize = 200;
      for (let i = 0; i < selectedRows.length; i += chunkSize) {
        const chunk = selectedRows.slice(i, i + chunkSize);
        const { error } = await supabase
          .from('leads')
          .update({ assigned_to: selectedAssignee })
          .in('id', chunk);
        if (error) throw error;

        // Insert assignment audit notes into lead_notes
        try {
          const notes = chunk.map(leadId => ({
            lead_id: leadId,
            note_text: `Assigned to ${assigneeName} by ${userName || 'Admin'}`,
            created_by: userName || 'Admin'
          }));
          await supabase.from('lead_notes').insert(notes);
        } catch (noteErr) {
          console.warn("Failed to insert assignment notes:", noteErr);
        }

        // Yield briefly to event loop to keep the UI responsive
        await new Promise(r => setTimeout(r, 20));
      }
      
      try {
        await logAuditAction('Bulk Assign Leads', `Assigned ${selectedRows.length} lead(s) to ${assigneeName} via Report Page`);
      } catch(e) { console.error('Audit Log failed', e); }

      const selectedSet = new Set(selectedRows);
      const updatedLeadsList = [];
      setLeads(prev => prev.map(l => {
        if (selectedSet.has(l.id)) {
          const updated = { 
            ...l, 
            assigned_to: selectedAssignee,
            assigned_to_name: assigneeName
          };
          updatedLeadsList.push(updated);
          return updated;
        }
        return l;
      }));
      
      if (onLeadsChange && updatedLeadsList.length > 0) {
        onLeadsChange(updatedLeadsList);
      }

      // Upsert locally to IndexedDB immediately so reload preserves the changes
      if (updatedLeadsList.length > 0) {
        upsertLeadsLocally(updatedLeadsList);
      }

      setSelectedRows([]);
      setSelectedAssignee('');
      alert(`Successfully assigned ${selectedRows.length} leads to ${assigneeName}!`);
    } catch (err) {
      console.error("Error assigning leads:", err);
      alert("Failed to assign leads: " + err.message);
    } finally {
      setIsAssigning(false);
    }
  };

  const handleBulkUpdateCompleted = (affectedIds, colKey, directVal, updatesMap) => {
    const affectedSet = new Set(affectedIds);
    const updatedList = [];
    setLeads(prev => prev.map(l => {
      if (!affectedSet.has(l.id)) return l;
      let val = directVal;
      if (updatesMap && updatesMap[l.id] !== undefined) {
        val = updatesMap[l.id];
      }
      const updated = { ...l, [colKey]: val };
      updatedList.push(updated);
      return updated;
    }));
    if (onLeadsChange && updatedList.length > 0) onLeadsChange(updatedList);
    if (updatedList.length > 0) upsertLeadsLocally(updatedList);
  };

  const toggleRowSelection = (id) => {
    setSelectedRows(prev => prev.includes(id) ? prev.filter(rowId => rowId !== id) : [...prev, id]);
  };

  const handleSelectAllOnPage = (e) => {
    if (e.target.checked) {
      const pageIds = paginatedLeads.map(l => l.id);
      const newSelections = new Set([...selectedRows, ...pageIds]);
      setSelectedRows(Array.from(newSelections));
    } else {
      const pageIds = new Set(paginatedLeads.map(l => l.id));
      setSelectedRows(selectedRows.filter(id => !pageIds.has(id)));
    }
  };

  const toggleColumn = (key) => {
    setVisibleColumns(prev => 
      prev.includes(key) 
        ? prev.filter(c => c !== key) 
        : [...prev, key]
    );
  };

  const selectAll = () => setVisibleColumns(reportColumns.map(c => c.key));
  const deselectAll = () => setVisibleColumns([]);

  const buildClientReportExportData = () => {
    if (leads.length === 0) return null;
    const activeHeaders = reportColumns.filter(c => visibleColumns.includes(c.key));
    const headers = activeHeaders.map(h => h.label);
    const rows = leads.map(lead =>
      activeHeaders.map(h => {
        let val = lead[h.key] || '';
        if (h.key === 'created_at' && val) val = new Date(val).toLocaleString();
        return val;
      })
    );
    return { headers, rows };
  };

  const handleExportCSV = () => {
    if (!canExport) {
      alert("Permission Denied: You do not have permission to export leads data.");
      return;
    }
    const data = buildClientReportExportData();
    if (!data) return;

    const headerRow = data.headers.map(h => `"${String(h).replace(/"/g, '""')}"`).join(',');
    const rows = data.rows.map(row =>
      row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(',')
    );

    const csvContent = [headerRow, ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Client_Report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    try {
      logAuditAction('Export Leads', `Exported ${leads.length} lead(s) to CSV via Report Page`);
    } catch(e) { console.error('Audit Log failed', e); }
  };

  const handleExportExcel = async () => {
    if (!canExport) {
      alert("Permission Denied: You do not have permission to export leads data.");
      return;
    }
    const data = buildClientReportExportData();
    if (!data) return;

    await downloadExcelRows({
      filename: `Client_Report_${new Date().toISOString().split('T')[0]}.xlsx`,
      sheetName: 'Client Report',
      headers: data.headers,
      rows: data.rows
    });

    try {
      logAuditAction('Export Leads', `Exported ${leads.length} lead(s) to Excel via Report Page`);
    } catch(e) { console.error('Audit Log failed', e); }
  };

  if (loading) {
    return <PremiumProgressLoader message="Loading Client Report" active={loading} />;
  }

  // filteredLeads is now a useMemo (above the loading guard) for performance
  // Apply Pagination
  const numericItemsPerPage = (itemsPerPage === 'All' || itemsPerPage === '100000') ? Math.max(1, filteredLeads.length) : parseInt(itemsPerPage, 10);
  const totalPages = Math.ceil(filteredLeads.length / numericItemsPerPage) || 1;
  const paginatedLeads = filteredLeads.slice((currentPage - 1) * numericItemsPerPage, currentPage * numericItemsPerPage);

  const isAllPageSelected = paginatedLeads.length > 0 && paginatedLeads.every(l => selectedRows.includes(l.id));
  const isSomePageSelected = paginatedLeads.some(l => selectedRows.includes(l.id)) && !isAllPageSelected;
  const isAllFilteredSelected = filteredLeads.length > 0 && filteredLeads.every(l => selectedRows.includes(l.id));

  const renderPageNumbers = () => {
    const pages = [];
    let startPage = Math.max(1, currentPage - pageJump);
    let endPage = Math.min(totalPages, currentPage + pageJump);

    if (currentPage <= pageJump + 1) endPage = Math.min((pageJump * 2) + 1, totalPages);
    if (currentPage >= totalPages - pageJump) startPage = Math.max(1, totalPages - (pageJump * 2));

    for (let i = startPage; i <= endPage; i++) {
      pages.push(
        <button
          key={i}
          type="button"
          onClick={() => setCurrentPage(i)}
          className={`px-3 py-1 rounded-md border border-solid text-xs tabular-nums cursor-pointer transition-colors ${
            currentPage === i
              ? 'bg-accent text-white border-accent font-bold'
              : 'bg-surface text-ink border-line font-normal hover:bg-raised'
          }`}
        >
          {i}
        </button>
      );
    }
    return pages;
  };

  return (
    <div className="crm-saas-card overflow-hidden flex flex-col h-[calc(100vh-120px)]">
      
      {/* Compact single-line count strip (duplicate title removed — already in top breadcrumb) */}
      <div className="px-3 py-1.5 border-0 border-b border-solid border-line flex items-center gap-2 flex-wrap">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-solid border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11.5px] font-semibold tabular-nums">
          Total Records: <strong className="tabular-nums">{leads.length}</strong>
        </span>
      </div>

      {/* Global Universal Search & Filter Bar */}
      {(() => {
        const activeRuleCount = Object.keys(filterRules).filter(k => filterRules[k]?.value && filterRules[k].value.trim() !== '').length;
        const columnModalNode = (
          <ErrorBoundary fallback={null}>
            <ColumnSelectorModal
              isOpen={showColumnModal}
              onClose={() => setShowColumnModal(false)}
              columns={reportColumns}
              visibleColumns={visibleColumns}
              onApply={(newVis, newCols) => {
                setVisibleColumns(newVis);
                setReportColumns(newCols);
                try {
                  localStorage.setItem('clientReportVisibleColumns', JSON.stringify(newVis));
                  localStorage.setItem('clientReportColumnsOrder', JSON.stringify(newCols.map(c => c.key)));
                } catch (e) {}
              }}
              onReset={() => {
                setVisibleColumns(ALL_COLUMNS.slice(0, 14).map(c => c.key));
                setReportColumns(ALL_COLUMNS);
                resetAllColWidths();
                try {
                  localStorage.removeItem('clientReportVisibleColumns');
                  localStorage.removeItem('clientReportColumnsOrder');
                  localStorage.removeItem('crm_client_report_col_widths');
                  localStorage.removeItem('crm_client_report_column_sizing');
                } catch (e) {}
              }}
            />
          </ErrorBoundary>
        );
        const filterModalNode = (
          <ErrorBoundary fallback={null}>
            <MultiColumnFilterModal
              isOpen={showFilterModal}
              onClose={() => setShowFilterModal(false)}
              columns={reportColumns}
              filterRules={filterRules}
              conditionType={filterConditionType}
              onApply={(newRules, newCond) => {
                setFilterRules(newRules);
                setFilterConditionType(newCond);
                setCurrentPage(1);
              }}
              onResetAll={() => {
                setFilterRules({});
                setCurrentPage(1);
              }}
              getUniqueValues={getUniqueValues}
            />
          </ErrorBoundary>
        );
        return (
          <UniversalFilterBar
            variant="embedded"
            searchValue={globalSearch}
            onSearchChange={(val) => { setGlobalSearch(val); setCurrentPage(1); }}
            searchPlaceholder="Search all data..."
            searchAriaLabel="Search lead registered report"
            moreMenuTitle="Report Actions"
            activeFilterCount={activeRuleCount}
            onReset={activeRuleCount > 0 ? () => { setFilterRules({}); setCurrentPage(1); } : undefined}
            resetLabel="Reset Filter"
            actions={
              <>
                {canManageData && (
                  <button
                    type="button"
                    onClick={() => { setDataManagerTab('bulk'); setIsDataManagerOpen(true); }}
                    className={UFB_BTN_CLASS}
                    title="Open Column Data Manager & Bulk Editor"
                  >
                    <Sliders size={15} className="text-accent" /> Data Manager
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => { setShowColumnModal(!showColumnModal); setShowFilterModal(false); }}
                  className={`h-9 px-3 rounded-lg border border-solid cursor-pointer inline-flex items-center gap-1.5 font-medium shadow-xs transition-colors ${
                    showColumnModal
                      ? 'bg-sky-600 text-white border-sky-600'
                      : 'bg-surface text-ink border-line hover:bg-raised'
                  }`}
                  title="Column Settings (Show/Hide & Push/Keep Reordering)"
                  aria-label="Column settings"
                >
                  <Settings size={16} />
                </button>

                <button
                  type="button"
                  onClick={() => { setShowFilterModal(!showFilterModal); setShowColumnModal(false); }}
                  className={`relative h-9 px-3 rounded-lg border border-solid cursor-pointer inline-flex items-center gap-1.5 font-medium shadow-xs transition-colors ${
                    showFilterModal
                      ? 'bg-sky-600 text-white border-sky-600'
                      : activeRuleCount > 0
                        ? 'bg-sky-500/10 text-sky-600 dark:text-sky-300 border-sky-500/50'
                        : 'bg-surface text-ink border-line hover:bg-raised'
                  }`}
                  title="Advanced Multi-Column Filter (AND / OR conditions)"
                  aria-label="Advanced filters"
                >
                  <Filter size={16} />
                  {activeRuleCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 bg-sky-600 text-white text-[10px] font-bold rounded-full w-[18px] h-[18px] flex items-center justify-center shadow-sm tabular-nums">
                      {activeRuleCount}
                    </span>
                  )}
                </button>

                <ExportSplitButton
                  onExportExcel={handleExportExcel}
                  onExportCsv={handleExportCSV}
                  filteredCount={filteredLeads.length}
                  label="Export"
                  size="sm"
                  title="Export filtered report to Excel or CSV"
                />
              </>
            }
            mobileMoreItems={[
              ...(canManageData ? [{
                key: 'data_manager',
                label: 'Data Manager',
                icon: Sliders,
                onClick: () => { setDataManagerTab('bulk'); setIsDataManagerOpen(true); }
              }] : []),
              {
                key: 'columns',
                label: 'Column Settings',
                icon: Settings,
                onClick: () => { setShowColumnModal(true); setShowFilterModal(false); }
              },
              {
                key: 'advanced_filters',
                label: 'Advanced Filters',
                icon: Filter,
                badge: activeRuleCount > 0 ? activeRuleCount : null,
                onClick: () => { setShowFilterModal(true); setShowColumnModal(false); }
              },
              ...(canExport ? [{
                key: 'export_csv',
                label: 'Export',
                icon: Download,
                onClick: handleExportExcel
              }] : [])
            ]}
            viewToggle={<TableViewToggle view={reportView} onChange={setReportView} />}
            primaryAction={null}
            chipsOverflowVisible={true}
            chips={selectedRows.length > 0 && (canAssign || canDelete || canManageData) ? (
              <div className="px-3 py-2 border-0 border-b border-solid border-line flex flex-wrap gap-2 items-center bg-raised">
                {canAssign && (
                  <>
                    <SearchableEmployeeSelect
                      teamMembers={teamMembers}
                      value={selectedAssignee}
                      onChange={setSelectedAssignee}
                      placeholder="Select Employee..."
                    />
                    <button
                      type="button"
                      onClick={handleAssignSelected}
                      disabled={!selectedAssignee || isAssigning}
                      className={`px-3 py-1.5 border-0 rounded-md flex items-center gap-1.5 text-xs font-semibold tabular-nums transition-colors ${(selectedAssignee && !isAssigning) ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer' : 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300 cursor-not-allowed'}`}
                    >
                      <UserPlus size={14} /> {isAssigning ? 'Assigning...' : `Assign (${selectedRows.length})`}
                    </button>
                  </>
                )}

                {canManageData && (
                  <>
                    {canAssign && <div className="w-px h-6 bg-line mx-1" />}
                    <button
                      type="button"
                      onClick={() => { setDataManagerTab('bulk'); setIsDataManagerOpen(true); }}
                      className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white border-0 rounded-md cursor-pointer flex items-center gap-1.5 text-xs font-semibold tabular-nums transition-colors"
                      title="Bulk update column on selected leads"
                    >
                      <Edit2 size={14} /> Edit Column ({selectedRows.length})
                    </button>
                  </>
                )}

                {(canAssign || canManageData) && canDelete && <div className="w-px h-6 bg-line mx-1" />}

                {canDelete && (
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white border-0 rounded-md cursor-pointer flex items-center gap-1.5 text-xs font-semibold tabular-nums transition-colors"
                  >
                    <Trash2 size={14} /> Delete ({selectedRows.length})
                  </button>
                )}
              </div>
            ) : null}
            modals={
              <>
                {showColumnModal && (
                  <div className="flex justify-end px-3">
                    <div className="relative">
                      {columnModalNode}
                    </div>
                  </div>
                )}
                {showFilterModal && (
                  <div className="flex justify-end px-3">
                    <div className="relative">
                      {filterModalNode}
                    </div>
                  </div>
                )}
              </>
            }
          />
        );
      })()}

      {/* Filter Selection Banner (Select All across entire filtered list) */}
      {isAllPageSelected && filteredLeads.length > paginatedLeads.length && (
        <div className="px-4 py-2 bg-accent/10 border-0 border-b border-solid border-line text-center text-sm text-ink flex justify-center items-center gap-3 tabular-nums">
          {isAllFilteredSelected ? (
            <span>
              All <strong>{filteredLeads.length}</strong> leads matching current filter are selected.{' '}
              <button 
                type="button"
                onClick={() => setSelectedRows([])} 
                className="bg-transparent border-0 text-accent font-semibold cursor-pointer underline"
              >
                Clear selection
              </button>
            </span>
          ) : (
            <span>
              All <strong>{paginatedLeads.length}</strong> leads on this page are selected.{' '}
              <button 
                type="button"
                onClick={() => setSelectedRows(filteredLeads.map(l => l.id))} 
                className="bg-transparent border-0 text-accent font-semibold cursor-pointer underline"
              >
                Select all {filteredLeads.length} leads matching current filter
              </button>
            </span>
          )}
        </div>
      )}

      {/* Table Container - Horizontally Scrollable */}
      <div className="table-responsive-wrapper flex-1 overflow-x-auto">
        <MobileTableView id="ClientReport-1" view={reportView} hideToggle
          summaryKeys={['company', 'lead_formatted_id', 'status', 'assigned_to_name', 'source', 'lead_date']}>
        <table className="table-fixed border-collapse" style={{ width: `${totalReportTableWidth}px` }}>
          <thead className="bg-raised">
            <tr>
              {(canDelete || canAssign) && (
                <th className="table-header-cell sticky top-0 z-10 text-center py-3 px-2 border-0 border-b-2 border-r border-solid border-line w-[44px] min-w-[44px] max-w-[44px] box-border bg-raised">
                  <input 
                    type="checkbox" 
                    checked={isAllPageSelected || isAllFilteredSelected}
                    ref={el => {
                      if (el) {
                        el.indeterminate = isSomePageSelected;
                      }
                    }}
                    onChange={handleSelectAllOnPage}
                    className="cursor-pointer accent-accent border-0"
                  />
                </th>
              )}
              <th className="table-header-cell sticky top-0 z-10 text-center py-3 px-4 border-0 border-b-2 border-r border-solid border-line text-muted font-semibold text-xs sm:text-sm whitespace-nowrap w-[70px] min-w-[70px] max-w-[70px] box-border bg-raised">
                Actions
              </th>
              {visibleReportCols.map(col => {
                const colWidth = getColWidth(col.key);
                return (
                  <th 
                    key={col.key} 
                    className={`table-header-cell sticky top-0 text-left py-2.5 px-2.5 border-0 border-b-2 border-r border-solid border-line text-muted font-bold text-xs whitespace-normal align-middle box-border bg-raised ${activeFilterColumn === col.key ? 'active-dropdown z-[99999]' : 'z-10'}`}
                    style={{ 
                      width: `${colWidth}px`,
                      minWidth: `${CLIENT_REPORT_MIN_WIDTHS[col.key] || 60}px`
                    }}
                  >
                    <div className="flex items-center justify-between gap-1.5 overflow-hidden pr-2">
                      <span className="whitespace-normal break-words leading-snug flex-1 min-w-0" title={col.label}>{col.label}</span>
                      <button 
                        type="button"
                        onClick={() => {
                          setActiveFilterColumn(activeFilterColumn === col.key ? null : col.key);
                          setFilterSearchText('');
                        }} 
                        className={`bg-transparent border-0 cursor-pointer shrink-0 p-0.5 ${(columnFilters[col.key] && columnFilters[col.key].length > 0) ? 'text-accent' : 'text-muted hover:text-ink'}`}
                      >
                        <Filter size={14} />
                      </button>
                    </div>

                    {activeFilterColumn === col.key && (
                      <div className="column-filter-popup crm-saas-card absolute top-full left-0 mt-1.5 shadow-xl z-[99999] min-w-[320px] max-w-[480px] w-max p-2.5 font-normal text-ink">
                        <input 
                          type="text"
                          placeholder="Search..."
                          value={filterSearchText}
                          onChange={e => setFilterSearchText(e.target.value)}
                          className="crm-saas-input w-full px-2 py-1.5 text-xs mb-2 box-border"
                        />
                        <div className="max-h-[240px] overflow-y-auto flex flex-col gap-1">
                          {getUniqueValues(col.key).filter(v => v.toLowerCase().includes(filterSearchText.toLowerCase())).map(val => (
                            <label key={val} className="flex items-start gap-2 text-xs cursor-pointer py-1 px-1.5 rounded hover:bg-raised leading-snug">
                              <input 
                                type="checkbox"
                                checked={(columnFilters[col.key] || []).includes(val)}
                                className="mt-0.5 shrink-0 accent-accent border-0 cursor-pointer"
                                onChange={() => handleToggleColumnFilter(col.key, val)}
                              />
                              <span title={val} className="break-words whitespace-normal flex-1">{val || '(Blank)'}</span>
                            </label>
                          ))}
                        </div>
                        <div className="flex justify-between mt-2 border-0 border-t border-solid border-line pt-2">
                          <button type="button" onClick={() => setColumnFilters(prev => ({...prev, [col.key]: []}))} className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer text-xs">Clear</button>
                          <button type="button" onClick={() => setActiveFilterColumn(null)} className="crm-saas-btn-primary cursor-pointer text-xs py-1 px-2.5">OK</button>
                        </div>
                      </div>
                    )}

                    {/* Column Resizer Handle */}
                    <ColumnResizer
                      colKey={col.key}
                      isResizing={isResizing(col.key)}
                      onResizeStart={handleResizeStart}
                      onReset={resetColWidth}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {paginatedLeads.map((lead, idx) => (
              <tr 
                key={lead?.id || `lead-row-${idx}`} 
                onClick={() => setActiveRowId(lead?.id)}
                className={`report-table-row border-0 border-b border-l-[3px] border-solid border-b-line cursor-pointer transition-colors ${
                  activeRowId === lead.id
                    ? 'active-row bg-accent/10 border-l-accent'
                    : selectedRows.includes(lead.id)
                      ? 'active-row bg-blue-500/10 border-l-blue-500'
                      : `${idx % 2 === 0 ? 'bg-surface' : 'bg-canvas'} border-l-transparent hover:bg-raised`
                }`}
              >
                {(canDelete || canAssign) && (
                  <td className="py-3 px-2 text-center w-[44px] min-w-[44px] max-w-[44px] box-border border-0 border-r border-solid border-line">
                    <input 
                      type="checkbox" 
                      checked={selectedRows.includes(lead.id)}
                      onChange={() => toggleRowSelection(lead.id)}
                      className="cursor-pointer accent-accent border-0"
                    />
                  </td>
                )}
                <td className="py-3 px-4 text-center whitespace-nowrap w-[70px] min-w-[70px] max-w-[70px] box-border border-0 border-r border-solid border-line">
                  <div className="flex gap-2 justify-center">
                    {canEdit && (
                      <button type="button" onClick={() => { setSelectedLead(lead); setProfileMode('edit'); setIsProfileOpen(true); }} className="bg-transparent border-0 cursor-pointer text-accent hover:opacity-80 p-0.5" title="Edit Lead">
                        <Edit2 size={16} />
                      </button>
                    )}
                    <button type="button" onClick={() => { setSelectedLead(lead); setProfileMode('history'); setIsProfileOpen(true); }} className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-0.5" title="View History">
                      <FileText size={16} />
                    </button>
                  </div>
                </td>
                {visibleReportCols.map(col => {
                  const rawVal = lead[col.key];
                  let val = rawVal;
                  let cellTitle = typeof val === 'string' || typeof val === 'number' ? String(val) : undefined;
                  if (col.key === 'created_at' && val) {
                    val = new Date(val).toLocaleString();
                    cellTitle = val;
                  }
                  if (col.key === 'our_company' && val) {
                    val = formatBranchStandard(rawVal);
                    cellTitle = formatBranchTooltip(rawVal) || val;
                  }
                  return (
                    <td 
                      key={col.key} 
                      className="py-2.5 px-3 text-sm text-ink whitespace-normal break-words leading-snug border-0 border-r border-solid border-line box-border align-top tabular-nums"
                      title={cellTitle}
                    >
                      {val || '-'}
                    </td>
                  );
                })}
              </tr>
            ))}
            {paginatedLeads.length === 0 && (
              <tr>
                <td colSpan={visibleReportCols.length + ((canDelete || canAssign) ? 2 : 1)} className="text-center py-8 text-muted">
                  No clients registered yet.
                </td>
              </tr>
            )}
          </tbody>
        </table></MobileTableView>
      </div>

      {/* Pagination Controls */}
      <div className="px-3.5 py-3 md:px-6 md:py-4 border-0 border-t border-solid border-line flex justify-between items-center bg-raised flex-wrap gap-3 md:gap-4">
        <div className="flex items-center gap-3 md:gap-4 flex-wrap w-full md:w-auto">
          <div className="flex items-center gap-2 w-full md:w-auto">
            <span className="shrink-0 text-[13px] md:text-sm text-muted">Rows per page:</span>
            <select 
              value={itemsPerPage} 
              onChange={e => { setItemsPerPage(e.target.value); setCurrentPage(1); }}
              className="crm-saas-input w-full md:w-auto border border-solid border-line px-2 py-1.5 md:py-1 text-sm tabular-nums"
            >
              {(() => {
                const currentSize = itemsPerPage;
                const optionsSet = new Set(availablePageSizes);
                if (currentSize !== 'All') optionsSet.add(parseInt(currentSize, 10) || 15);
                const optionsList = Array.from(optionsSet).sort((a,b) => a - b);
                
                return [...optionsList, 'All'].map(size => (
                  <option key={size} value={size}>
                    {size === 'All' ? 'All' : `Show ${size}`}
                  </option>
                ));
              })()}
            </select>
          </div>
          <div className="text-[13px] md:text-sm text-muted tabular-nums">
            Showing {filteredLeads.length === 0 ? 0 : ((currentPage - 1) * numericItemsPerPage) + 1} to {Math.min(currentPage * numericItemsPerPage, filteredLeads.length)} of {filteredLeads.length} entries
          </div>
        </div>
        
        {itemsPerPage !== 'All' && totalPages > 1 && (
          <div className="flex gap-1 items-center max-w-full overflow-x-auto whitespace-nowrap no-scrollbar">
            <button 
              type="button"
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))} 
              disabled={currentPage === 1}
              className={`p-1.5 border border-solid border-line bg-surface rounded-md flex items-center transition-colors ${
                currentPage === 1 ? 'cursor-not-allowed text-muted/40' : 'cursor-pointer text-ink hover:bg-raised'
              }`}
            >
              <ChevronLeft size={16} />
            </button>
            
            {renderPageNumbers()}

            <button 
              type="button"
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} 
              disabled={currentPage === totalPages}
              className={`p-1.5 border border-solid border-line bg-surface rounded-md flex items-center transition-colors ${
                currentPage === totalPages ? 'cursor-not-allowed text-muted/40' : 'cursor-pointer text-ink hover:bg-raised'
              }`}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>

      {/* Column Data Manager Modal */}
      {canManageData && isDataManagerOpen && (
        <ColumnDataManagerModal 
          isOpen={isDataManagerOpen}
          onClose={() => setIsDataManagerOpen(false)}
          initialTab={dataManagerTab}
          leads={leads}
          filteredLeads={filteredLeads}
          selectedRows={selectedRows}
          teamMembers={teamMembers}
          supabase={supabase}
          onUpdateCompleted={handleBulkUpdateCompleted}
        />
      )}

      {showDeleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Move leads to Lead Deleted"
          className="crm-saas-modal-backdrop z-[9999]"
          onClick={() => { if (!isDeleting) setShowDeleteModal(false); }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="crm-saas-modal w-full max-w-[460px] p-5"
          >
            <div className="flex items-center justify-between gap-3 mb-2">
              <h3 className="m-0 text-base font-bold text-red-600 dark:text-red-400 tabular-nums">
                Move {selectedRows.length} Lead{selectedRows.length > 1 ? 's' : ''} to Lead Deleted
              </h3>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowDeleteModal(false)}
                aria-label="Close delete dialog"
                className={`bg-transparent border-0 text-muted hover:text-ink p-1 rounded-md transition-colors ${isDeleting ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
              >
                <X size={18} />
              </button>
            </div>
            <p className="m-0 mb-3.5 text-sm text-muted leading-relaxed">
              Selected lead(s) will be removed from Lead Registered Report &amp; Lead Data and moved to <strong className="text-ink">New Lead Registration &gt; Lead Deleted</strong>. You can restore them or permanently delete them later (Admin only).
            </p>
            <label htmlFor="report-delete-reason" className="block text-xs font-semibold mb-1.5 text-ink">
              Deletion Reason <span className="text-red-600 dark:text-red-400">*</span>
            </label>
            <textarea
              id="report-delete-reason"
              rows={3}
              maxLength={1000}
              disabled={isDeleting}
              value={deleteReason}
              onChange={(e) => { setDeleteReason(e.target.value); if (deleteError) setDeleteError(''); }}
              placeholder="e.g. Duplicate entry, invalid number, wrong registration..."
              className="crm-saas-input w-full box-border px-3 py-2.5 text-sm resize-y"
            />
            {deleteError && (
              <p role="alert" className="m-0 mt-2 text-xs text-red-600 dark:text-red-400 font-semibold">
                {deleteError}
              </p>
            )}
            <div className="flex justify-end gap-2 mt-4">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowDeleteModal(false)}
                className={`crm-saas-btn-secondary px-3.5 py-2 text-xs ${isDeleting ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting || deleteReason.trim().length < 3}
                onClick={confirmArchiveSelected}
                className={`px-4 py-2 rounded-xl border-0 text-white text-xs font-semibold inline-flex items-center gap-1.5 tabular-nums transition-colors ${
                  isDeleting || deleteReason.trim().length < 3
                    ? 'bg-red-500/40 cursor-not-allowed'
                    : 'bg-red-600 hover:bg-red-700 cursor-pointer'
                }`}
              >
                {isDeleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                {isDeleting ? 'Moving...' : `Move ${selectedRows.length} to Lead Deleted`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Profile / Edit Modal */}
      {isProfileOpen && profileMode === 'edit' && (
        <div className="modal-container">
          <ClientRegistration 
            initialData={selectedLead} 
            isEditMode={true} 
            onClose={() => setIsProfileOpen(false)}
            onRegistrationSuccess={(savedLead) => {
              handleLeadUpdated(savedLead || selectedLead);
              setIsProfileOpen(false);
            }}
          />
        </div>
      )}

      {isProfileOpen && profileMode === 'history' && (
        <LeadProfilePanel 
          lead={selectedLead} 
          isOpen={true} 
          onClose={() => setIsProfileOpen(false)} 
          mode="history"
          userName={userName}
          userId={userId || teamMembers.find(m => m.emp_name === userName || m.email?.split('@')[0] === userName)?.user_id || ''}
          userRole={userRole}
          company={userCompany || selectedLead?.our_company || ''}
          teamMembers={teamMembers}
          stages={stages}
          moduleAccess={moduleAccess}
          onLeadUpdate={handleLeadUpdated}
          onUpdateLead={handleLeadUpdated}
        />
      )}

      <style jsx>{`
        .column-resizer:hover .resizer-bar,
        .column-resizer.is-resizing .resizer-bar {
          background-color: var(--accent-color, #2563eb) !important;
          width: 3px !important;
        }
      `}</style>
    </div>
  );
}
