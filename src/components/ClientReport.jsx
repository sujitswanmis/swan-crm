'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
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
import { formatBranchStandard } from '@/utils/branchAccess';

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

    if (!confirm(`Are you sure you want to update "${selectedColObj.label}" to "${cleanVal || '(Blank)'}" for ${targets.length} lead(s)?`)) {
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

    if (!confirm(`Are you sure you want to replace "${frFindText}" with "${frReplaceText}" in column "${selectedColObj.label}" for ${matchingFrLeads.length} lead(s)?`)) {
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
    <div className="modal-container" style={{ position: 'fixed', inset: 0, zIndex: 100000, display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(3px)', padding: '1rem' }}>
      <div style={{ backgroundColor: 'var(--bg-surface)', width: '100%', maxWidth: '620px', borderRadius: '12px', border: '1px solid var(--border-light)', boxShadow: '0 20px 40px rgba(0,0,0,0.25)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        
        {/* Header */}
        <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-primary)' }}>
          <div>
            <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Sliders size={20} color="var(--accent-color)" /> Column Data Manager & Bulk Editor
            </h3>
            <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
              Bulk update or find-and-replace values across any column in this report.
            </p>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '4px' }}>
            <X size={20} />
          </button>
        </div>

        {/* Tab Switcher */}
        <div style={{ display: 'flex', borderBottom: '1px solid var(--border-light)', background: 'var(--bg-surface)' }}>
          <button
            onClick={() => setActiveTab('bulk')}
            style={{
              flex: 1,
              padding: '0.8rem',
              background: activeTab === 'bulk' ? 'var(--bg-surface)' : 'var(--bg-primary)',
              border: 'none',
              borderBottom: activeTab === 'bulk' ? '3px solid var(--accent-color)' : 'none',
              fontWeight: activeTab === 'bulk' ? 700 : 500,
              color: activeTab === 'bulk' ? 'var(--accent-color)' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '0.9rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem'
            }}
          >
            <Edit2 size={16} /> Bulk Column Update
          </button>
          <button
            onClick={() => setActiveTab('find_replace')}
            style={{
              flex: 1,
              padding: '0.8rem',
              background: activeTab === 'find_replace' ? 'var(--bg-surface)' : 'var(--bg-primary)',
              border: 'none',
              borderBottom: activeTab === 'find_replace' ? '3px solid var(--accent-color)' : 'none',
              fontWeight: activeTab === 'find_replace' ? 700 : 500,
              color: activeTab === 'find_replace' ? 'var(--accent-color)' : 'var(--text-secondary)',
              cursor: 'pointer',
              fontSize: '0.9rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.4rem'
            }}
          >
            <Search size={16} /> Find & Replace in Column
          </button>
        </div>

        {/* Modal Body */}
        <div style={{ padding: '1.5rem', maxHeight: '65vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* Target Column Selector */}
          <div>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
              1. Select Column to Modify:
            </label>
            <select
              value={selectedColumn}
              onChange={e => setSelectedColumn(e.target.value)}
              style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.9rem' }}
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
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
                  2. Apply Changes To:
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', background: 'var(--bg-primary)', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)' }}>
                  {selectedRows.length > 0 && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                      <input type="radio" name="bulkScope" value="selected" checked={bulkScope === 'selected'} onChange={() => setBulkScope('selected')} />
                      <span><strong>Selected Leads Only</strong> ({selectedRows.length} leads checked)</span>
                    </label>
                  )}
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                    <input type="radio" name="bulkScope" value="filtered" checked={bulkScope === 'filtered'} onChange={() => setBulkScope('filtered')} />
                    <span><strong>Currently Filtered Leads</strong> ({filteredLeads.length} leads matching current filters)</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                    <input type="radio" name="bulkScope" value="all" checked={bulkScope === 'all'} onChange={() => setBulkScope('all')} />
                    <span><strong>All Leads in Report</strong> ({leads.length} total leads)</span>
                  </label>
                </div>
              </div>

              {/* New Value Input */}
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
                  3. Enter New Value for <em>{selectedColObj.label}</em>:
                </label>
                <input
                  type="text"
                  placeholder={`Enter new ${selectedColObj.label}...`}
                  value={bulkNewValue}
                  onChange={e => setBulkNewValue(e.target.value)}
                  style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.9rem' }}
                />
              </div>

              {/* Summary Box */}
              <div style={{ padding: '0.75rem 1rem', background: '#eff6ff', borderRadius: '6px', border: '1px solid #bfdbfe', fontSize: '0.82rem', color: '#1e40af' }}>
                💡 <strong>Action Summary:</strong> Will update <strong>{getBulkTargetLeads().length}</strong> lead(s). Column <strong>{selectedColObj.label}</strong> will be set to <code>"{bulkNewValue || '(Blank)'}"</code>.
              </div>
            </>
          )}

          {/* TAB 2: FIND & REPLACE */}
          {activeTab === 'find_replace' && (
            <>
              {/* Target Scope */}
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
                  2. Search Scope:
                </label>
                <div style={{ display: 'flex', gap: '1rem', background: 'var(--bg-primary)', padding: '0.6rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                    <input type="radio" name="frScope" value="all" checked={frScope === 'all'} onChange={() => setFrScope('all')} />
                    <span>All Leads ({leads.length})</span>
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                    <input type="radio" name="frScope" value="filtered" checked={frScope === 'filtered'} onChange={() => setFrScope('filtered')} />
                    <span>Filtered ({filteredLeads.length})</span>
                  </label>
                  {selectedRows.length > 0 && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.85rem' }}>
                      <input type="radio" name="frScope" value="selected" checked={frScope === 'selected'} onChange={() => setFrScope('selected')} />
                      <span>Selected ({selectedRows.length})</span>
                    </label>
                  )}
                </div>
              </div>

              {/* Find Text */}
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
                  3. Find Text in <em>{selectedColObj.label}</em>:
                </label>
                <input
                  type="text"
                  placeholder="e.g. Jammu & Kashmir or old text..."
                  value={frFindText}
                  onChange={e => setFrFindText(e.target.value)}
                  style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.9rem' }}
                />
              </div>

              {/* Replace With Text */}
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>
                  4. Replace With:
                </label>
                <input
                  type="text"
                  placeholder="e.g. Jammu and Kashmir or new text..."
                  value={frReplaceText}
                  onChange={e => setFrReplaceText(e.target.value)}
                  style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.9rem' }}
                />
              </div>

              {/* Matching Options */}
              <div style={{ display: 'flex', gap: '1.5rem', fontSize: '0.82rem', color: 'var(--text-primary)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                  <input type="checkbox" checked={frExactMatch} onChange={e => setFrExactMatch(e.target.checked)} />
                  <span>Exact match only (entire cell)</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer' }}>
                  <input type="checkbox" checked={frMatchCase} onChange={e => setFrMatchCase(e.target.checked)} />
                  <span>Match case (case-sensitive)</span>
                </label>
              </div>

              {/* Live Preview Box */}
              <div style={{ padding: '0.75rem 1rem', background: matchingFrLeads.length > 0 ? '#f0fdf4' : '#fffbeb', borderRadius: '6px', border: matchingFrLeads.length > 0 ? '1px solid #bbf7d0' : '1px solid #fef3c7', fontSize: '0.85rem', color: matchingFrLeads.length > 0 ? '#15803d' : '#b45309' }}>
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
        <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--border-light)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', backgroundColor: 'var(--bg-primary)' }}>
          <button
            onClick={onClose}
            disabled={isExecuting}
            style={{ padding: '0.55rem 1rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '6px', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 500 }}
          >
            Cancel
          </button>
          
          {activeTab === 'bulk' ? (
            <button
              onClick={handleExecuteBulkUpdate}
              disabled={isExecuting || getBulkTargetLeads().length === 0}
              style={{
                padding: '0.55rem 1.25rem',
                background: isExecuting || getBulkTargetLeads().length === 0 ? '#93c5fd' : 'var(--accent-color)',
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: isExecuting || getBulkTargetLeads().length === 0 ? 'not-allowed' : 'pointer',
                fontSize: '0.85rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}
            >
              {isExecuting ? <Loader2 size={16} className="animate-spin" /> : <Edit2 size={16} />}
              {progressMsg || `Apply Update (${getBulkTargetLeads().length} Leads)`}
            </button>
          ) : (
            <button
              onClick={handleExecuteFindReplace}
              disabled={isExecuting || matchingFrLeads.length === 0}
              style={{
                padding: '0.55rem 1.25rem',
                background: isExecuting || matchingFrLeads.length === 0 ? '#93c5fd' : '#10b981',
                color: 'white',
                border: 'none',
                borderRadius: '6px',
                cursor: isExecuting || matchingFrLeads.length === 0 ? 'not-allowed' : 'pointer',
                fontSize: '0.85rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}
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
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-block' }}>
      <button
        type="button"
        onClick={() => {
          setIsOpen(prev => !prev);
          setSearchTerm('');
        }}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          padding: '0.4rem 0.6rem',
          borderRadius: '4px',
          border: '1px solid var(--border-light)',
          background: 'var(--bg-surface)',
          color: value ? 'var(--text-primary)' : 'var(--text-secondary)',
          fontSize: '0.85rem',
          fontWeight: value ? 600 : 400,
          cursor: 'pointer',
          minWidth: '160px',
          maxWidth: '220px',
          justifyContent: 'space-between',
          outline: 'none',
          boxShadow: isOpen ? '0 0 0 2px var(--accent-color)' : 'none'
        }}
      >
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {selectedMember ? (selectedMember.emp_name || selectedMember.email) : placeholder}
        </span>
        <ChevronDown size={14} style={{ flexShrink: 0, opacity: 0.7 }} />
      </button>

      {isOpen && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            zIndex: 99999,
            width: '260px',
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-light)',
            borderRadius: '8px',
            boxShadow: '0 10px 25px rgba(0, 0, 0, 0.18)',
            padding: '0.5rem',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.4rem'
          }}
        >
          {/* Search Input */}
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={14} style={{ position: 'absolute', left: '8px', color: 'var(--text-secondary)' }} />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search employee..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '0.35rem 0.5rem 0.35rem 1.7rem',
                borderRadius: '4px',
                border: '1px solid var(--border-light)',
                fontSize: '0.8rem',
                outline: 'none',
                background: 'var(--bg-primary)',
                color: 'var(--text-primary)'
              }}
            />
          </div>

          {/* Members List */}
          <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '2px' }}>
            {filteredList.length === 0 ? (
              <div style={{ padding: '0.5rem', textAlign: 'center', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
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
                    style={{
                      padding: '0.35rem 0.5rem',
                      borderRadius: '4px',
                      cursor: 'pointer',
                      fontSize: '0.82rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      backgroundColor: isSelected ? 'var(--accent-color)' : 'transparent',
                      color: isSelected ? '#fff' : 'var(--text-primary)',
                      transition: 'background 0.15s'
                    }}
                    onMouseEnter={e => {
                      if (!isSelected) e.currentTarget.style.backgroundColor = 'var(--th-filtered-hover-bg)';
                    }}
                    onMouseLeave={e => {
                      if (!isSelected) e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                      <span style={{ fontWeight: isSelected ? 600 : 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {member.emp_name || member.email}
                      </span>
                      {(member.emp_department || member.emp_id) && (
                        <span style={{ fontSize: '0.7rem', opacity: 0.8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {[member.emp_id, member.emp_department].filter(Boolean).join(' • ')}
                        </span>
                      )}
                    </div>
                    {isSelected && <Check size={14} style={{ marginLeft: '4px' }} />}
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

  // Export permission: admin or users with can_export_data power, canImportExport power, or report.export permission
  const canExport = isAdmin || moduleAccess?.can_export_data === true || canImportExport === true || moduleAccess?.can_import_export === true || reportAccess?.export === true;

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
    if (!confirm(`Are you sure you want to assign ${selectedRows.length} lead(s) to ${assigneeName}?`)) return;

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

  const handleExportCSV = () => {
    if (!canExport) {
      alert("Permission Denied: You do not have permission to export leads data.");
      return;
    }
    if (leads.length === 0) return;

    // Filter headers based on visibility
    const activeHeaders = reportColumns.filter(c => visibleColumns.includes(c.key));
    const headerRow = activeHeaders.map(h => `"${h.label}"`).join(',');

    const rows = leads.map(lead => {
      return activeHeaders.map(h => {
        let val = lead[h.key] || '';
        if (h.key === 'created_at' && val) val = new Date(val).toLocaleString();
        // Escape quotes and wrap in quotes to handle commas inside text
        const safeVal = String(val).replace(/"/g, '""');
        return `"${safeVal}"`;
      }).join(',');
    });

    const csvContent = [headerRow, ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Client_Report_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    try {
      logAuditAction('Export Leads', `Exported ${leads.length} lead(s) to CSV via Report Page`);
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
          onClick={() => setCurrentPage(i)}
          style={{
            padding: '0.25rem 0.75rem',
            border: '1px solid var(--border-light)',
            background: currentPage === i ? 'var(--accent-color)' : 'var(--bg-surface)',
            color: currentPage === i ? 'white' : 'var(--text-primary)',
            borderRadius: '4px',
            cursor: 'pointer',
            fontWeight: currentPage === i ? 'bold' : 'normal',
          }}
        >
          {i}
        </button>
      );
    }
    return pages;
  };

  return (
    <div className="bg-surface rounded-xl border border-line shadow-sm overflow-hidden flex flex-col h-[calc(100vh-120px)]">
      
      {/* Header & Controls */}
      <div className="p-4 sm:p-6 border-b border-line flex flex-wrap justify-between items-start gap-4">
        <div>
          <h2 className="mt-0 mb-1 text-lg sm:text-xl font-bold text-ink">Lead Registered Report</h2>
          <p className="m-0 text-xs sm:text-sm text-muted tabular-nums">Total Records: {leads.length}</p>
        </div>

        <div className="flex flex-wrap gap-2.5 items-center relative max-w-full w-full lg:w-auto">
          
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input 
              type="text" 
              placeholder="Search all data..." 
              value={globalSearch}
              onChange={(e) => { setGlobalSearch(e.target.value); setCurrentPage(1); }}
              className="w-[min(85vw,260px)] sm:w-64 pl-9 pr-3 py-2 rounded-lg border border-line bg-canvas text-ink text-sm outline-none focus:ring-2 focus:ring-accent/25"
            />
          </div>

          {canManageData && (
            <button 
              onClick={() => { setDataManagerTab('bulk'); setIsDataManagerOpen(true); }}
              className="px-3.5 py-2 bg-surface border border-line rounded-lg cursor-pointer flex items-center gap-2 font-semibold text-xs sm:text-sm text-ink hover:border-accent"
              title="Open Column Data Manager & Bulk Editor"
            >
              <Sliders size={16} color="var(--accent-color)" /> Data Manager
            </button>
          )}

          {/* Settings ⚙️ Icon button with ColumnSelectorModal (Image 1) */}
          <div className="relative">
            <button 
              onClick={() => { setShowColumnModal(!showColumnModal); setShowFilterModal(false); }}
              style={{ 
                padding: '0.6rem 0.75rem', 
                background: showColumnModal ? '#0284c7' : 'var(--bg-surface)', 
                color: showColumnModal ? '#ffffff' : 'var(--text-primary)',
                border: '1px solid var(--border-light)', 
                borderRadius: '6px', 
                cursor: 'pointer', 
                display: 'flex', 
                alignItems: 'center', 
                gap: '0.4rem', 
                fontWeight: 500,
                boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
              }}
              title="Column Settings (Show/Hide & Push/Keep Reordering)"
            >
              <Settings size={18} />
            </button>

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
          </div>

          {/* Filter 🌪️ Icon button with MultiColumnFilterModal (Image 2) */}
          <div className="relative">
            {(() => {
              const activeRuleCount = Object.keys(filterRules).filter(k => filterRules[k]?.value && filterRules[k].value.trim() !== '').length;
              return (
                <>
                  <button 
                    onClick={() => { setShowFilterModal(!showFilterModal); setShowColumnModal(false); }}
                    style={{ 
                      padding: '0.6rem 0.75rem', 
                      background: showFilterModal ? '#0284c7' : (activeRuleCount > 0 ? '#eff6ff' : 'var(--bg-surface)'), 
                      color: showFilterModal ? '#ffffff' : (activeRuleCount > 0 ? '#0284c7' : 'var(--text-primary)'),
                      border: activeRuleCount > 0 ? '1px solid #0284c7' : '1px solid var(--border-light)', 
                      borderRadius: '6px', 
                      cursor: 'pointer', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '0.4rem', 
                      fontWeight: 500,
                      position: 'relative',
                      boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                    }}
                    title="Advanced Multi-Column Filter (AND / OR conditions)"
                  >
                    <Filter size={18} />
                    {activeRuleCount > 0 && (
                      <span
                        style={{
                          position: 'absolute',
                          top: '-6px',
                          right: '-6px',
                          backgroundColor: '#0284c7',
                          color: '#ffffff',
                          fontSize: '0.65rem',
                          fontWeight: 700,
                          borderRadius: '50%',
                          width: '18px',
                          height: '18px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.3)'
                        }}
                      >
                        {activeRuleCount}
                      </span>
                    )}
                  </button>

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
                </>
              );
            })()}
          </div>

          {Object.keys(filterRules).some(k => filterRules[k]?.value && filterRules[k].value.trim() !== '') && (
            <button
              type="button"
              onClick={() => { setFilterRules({}); setCurrentPage(1); }}
              title="Reset all active filters"
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-500/30 bg-red-500/10 text-red-500 text-xs font-semibold cursor-pointer hover:bg-red-500/15"
            >
              <RotateCcw size={13} /> Reset Filter
            </button>
          )}

          {selectedRows.length > 0 && (canAssign || canDelete || canManageData) && (
            <div className="flex flex-wrap gap-2 items-center bg-canvas px-2.5 py-1.5 rounded-lg border border-line">
              {canAssign && (
                <>
                  <SearchableEmployeeSelect 
                    teamMembers={teamMembers}
                    value={selectedAssignee}
                    onChange={setSelectedAssignee}
                    placeholder="Select Employee..."
                  />
                  <button 
                    onClick={handleAssignSelected}
                    disabled={!selectedAssignee || isAssigning}
                    className={`px-3 py-1.5 border-0 rounded-md flex items-center gap-1.5 text-xs font-semibold transition-colors ${(selectedAssignee && !isAssigning) ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer' : 'bg-emerald-500/20 text-emerald-500 cursor-not-allowed'}`}
                  >
                    <UserPlus size={14} /> {isAssigning ? 'Assigning...' : `Assign (${selectedRows.length})`}
                  </button>
                </>
              )}

              {canManageData && (
                <>
                  {canAssign && (
                    <div style={{ width: '1px', height: '24px', background: 'var(--border-light)', margin: '0 0.25rem' }}></div>
                  )}
                  <button 
                    onClick={() => { setDataManagerTab('bulk'); setIsDataManagerOpen(true); }}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white border-0 rounded-md cursor-pointer flex items-center gap-1.5 text-xs font-semibold"
                    title="Bulk update column on selected leads"
                  >
                    <Edit2 size={14} /> Edit Column ({selectedRows.length})
                  </button>
                </>
              )}
              
              {(canAssign || canManageData) && canDelete && (
                <div style={{ width: '1px', height: '24px', background: 'var(--border-light)', margin: '0 0.25rem' }}></div>
              )}

              {canDelete && (
                <button 
                  onClick={handleDeleteSelected}
                  className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white border-0 rounded-md cursor-pointer flex items-center gap-1.5 text-xs font-semibold"
                >
                  <Trash2 size={14} /> Delete ({selectedRows.length})
                </button>
              )}
            </div>
          )}

          <TableViewToggle view={reportView} onChange={setReportView} />

          {canExport && (
            <button 
              onClick={handleExportCSV}
              className="px-4 py-2 bg-accent hover:bg-accent-hover text-white border-0 rounded-lg cursor-pointer flex items-center gap-2 text-xs sm:text-sm font-semibold shadow-xs transition-colors"
            >
              <Download size={16} /> Download CSV
            </button>
          )}
        </div>
      </div>

      {/* Filter Selection Banner (Select All across entire filtered list) */}
      {isAllPageSelected && filteredLeads.length > paginatedLeads.length && (
        <div style={{ padding: '0.5rem 1rem', background: 'var(--th-filtered-bg)', borderBottom: '1px solid var(--border-light)', textAlign: 'center', fontSize: '0.85rem', color: 'var(--text-primary)', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.75rem' }}>
          {isAllFilteredSelected ? (
            <span>
              All <strong>{filteredLeads.length}</strong> leads matching current filter are selected.{' '}
              <button 
                onClick={() => setSelectedRows([])} 
                style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
              >
                Clear selection
              </button>
            </span>
          ) : (
            <span>
              All <strong>{paginatedLeads.length}</strong> leads on this page are selected.{' '}
              <button 
                onClick={() => setSelectedRows(filteredLeads.map(l => l.id))} 
                style={{ background: 'none', border: 'none', color: 'var(--accent-color)', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline' }}
              >
                Select all {filteredLeads.length} leads matching current filter
              </button>
            </span>
          )}
        </div>
      )}

      {/* Table Container - Horizontally Scrollable */}
      <div className="table-responsive-wrapper" style={{ flex: 1, overflowX: 'auto' }}>
        <MobileTableView id="ClientReport-1" view={reportView} hideToggle
          summaryKeys={['company', 'lead_formatted_id', 'status', 'assigned_to_name', 'source', 'lead_date']}>
        <table style={{ width: `${totalReportTableWidth}px`, tableLayout: 'fixed', borderCollapse: 'collapse' }}>
          <thead style={{ backgroundColor: 'var(--th-bg)' }}>
            <tr>
              {(canDelete || canAssign) && (
                <th className="table-header-cell" style={{ position: 'sticky', top: 0, zIndex: 10, textAlign: 'center', padding: '0.75rem 0.5rem', borderBottom: '2px solid var(--border-light)', borderRight: '1px solid var(--border-light)', width: '44px', minWidth: '44px', maxWidth: '44px', boxSizing: 'border-box' }}>
                  <input 
                    type="checkbox" 
                    checked={isAllPageSelected || isAllFilteredSelected}
                    ref={el => {
                      if (el) {
                        el.indeterminate = isSomePageSelected;
                      }
                    }}
                    onChange={handleSelectAllOnPage}
                    style={{ cursor: 'pointer' }}
                  />
                </th>
              )}
              <th className="table-header-cell" style={{ position: 'sticky', top: 0, zIndex: 10, textAlign: 'center', padding: '0.75rem 1rem', borderBottom: '2px solid var(--border-light)', borderRight: '1px solid var(--border-light)', color: 'var(--text-secondary)', fontWeight: 600, fontSize: '0.85rem', whiteSpace: 'nowrap', width: '70px', minWidth: '70px', maxWidth: '70px', boxSizing: 'border-box' }}>
                Actions
              </th>
              {visibleReportCols.map(col => {
                const colWidth = getColWidth(col.key);
                return (
                  <th 
                    key={col.key} 
                    className={`table-header-cell ${activeFilterColumn === col.key ? 'active-dropdown' : ''}`} 
                    style={{ 
                      position: 'sticky', 
                      top: 0, 
                      zIndex: activeFilterColumn === col.key ? 99999 : 10, 
                      textAlign: 'left', 
                      padding: '0.65rem 0.65rem', 
                      borderBottom: '2px solid var(--border-light)', 
                      borderRight: '1px solid var(--border-light)',
                      color: 'var(--text-secondary)', 
                      fontWeight: 700, 
                      fontSize: '0.82rem', 
                      whiteSpace: 'normal', 
                      verticalAlign: 'middle',
                      width: `${colWidth}px`,
                      minWidth: `${CLIENT_REPORT_MIN_WIDTHS[col.key] || 60}px`,
                      boxSizing: 'border-box'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem', overflow: 'hidden', paddingRight: '8px' }}>
                      <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: '1.25', flex: 1, minWidth: 0 }} title={col.label}>{col.label}</span>
                      <button 
                        onClick={() => {
                          setActiveFilterColumn(activeFilterColumn === col.key ? null : col.key);
                          setFilterSearchText('');
                        }} 
                        style={{ background: 'none', border: 'none', cursor: 'pointer', flexShrink: 0, color: (columnFilters[col.key] && columnFilters[col.key].length > 0) ? 'var(--accent-color)' : 'var(--text-secondary)' }}
                      >
                        <Filter size={14} />
                      </button>
                    </div>

                    {activeFilterColumn === col.key && (
                      <div className="column-filter-popup" style={{ position: 'absolute', top: '100%', left: 0, marginTop: '6px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '8px', boxShadow: '0 10px 30px rgba(0,0,0,0.22)', zIndex: 99999, minWidth: '320px', maxWidth: '480px', width: 'max-content', padding: '0.65rem', fontWeight: 'normal', color: 'var(--text-primary)' }}>
                        <input 
                          type="text"
                          placeholder="Search..."
                          value={filterSearchText}
                          onChange={e => setFilterSearchText(e.target.value)}
                          style={{ width: '100%', padding: '0.4rem', border: '1px solid var(--border-light)', borderRadius: '4px', fontSize: '0.8rem', marginBottom: '0.5rem', boxSizing: 'border-box' }}
                        />
                        <div style={{ maxHeight: '240px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                          {getUniqueValues(col.key).filter(v => v.toLowerCase().includes(filterSearchText.toLowerCase())).map(val => (
                            <label key={val} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.82rem', cursor: 'pointer', padding: '0.25rem 0.35rem', borderRadius: '4px', lineHeight: '1.35' }}>
                              <input 
                                type="checkbox"
                                checked={(columnFilters[col.key] || []).includes(val)}
                                style={{ marginTop: '0.15rem', flexShrink: 0 }}
                                onChange={() => handleToggleColumnFilter(col.key, val)}
                              />
                              <span title={val} style={{ wordBreak: 'break-word', whiteSpace: 'normal', flex: 1 }}>{val || '(Blank)'}</span>
                            </label>
                          ))}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.5rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
                          <button onClick={() => setColumnFilters(prev => ({...prev, [col.key]: []}))} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.75rem' }}>Clear</button>
                          <button onClick={() => setActiveFilterColumn(null)} style={{ background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}>OK</button>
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
                className={`report-table-row ${activeRowId === lead.id || selectedRows.includes(lead.id) ? 'active-row' : ''}`}
                style={{ 
                  borderBottom: '1px solid var(--border-light)', 
                  backgroundColor: activeRowId === lead.id 
                    ? 'var(--table-row-selected, var(--th-filtered-hover-bg))' 
                    : (selectedRows.includes(lead.id) 
                      ? 'var(--table-row-selected, var(--th-filtered-bg))' 
                      : (idx % 2 === 0 ? 'var(--table-row-odd, var(--bg-surface))' : 'var(--table-row-even, var(--bg-primary))')),
                  borderLeft: activeRowId === lead.id ? '3px solid var(--accent-color)' : (selectedRows.includes(lead.id) ? '3px solid #3b82f6' : '3px solid transparent'),
                  cursor: 'pointer',
                  transition: 'background-color 0.15s ease'
                }}
              >
                {(canDelete || canAssign) && (
                  <td style={{ padding: '0.75rem 0.5rem', textAlign: 'center', width: '44px', minWidth: '44px', maxWidth: '44px', boxSizing: 'border-box', borderRight: '1px solid var(--border-light)' }}>
                    <input 
                      type="checkbox" 
                      checked={selectedRows.includes(lead.id)}
                      onChange={() => toggleRowSelection(lead.id)}
                      style={{ cursor: 'pointer' }}
                    />
                  </td>
                )}
                <td style={{ padding: '0.75rem 1rem', textAlign: 'center', whiteSpace: 'nowrap', width: '70px', minWidth: '70px', maxWidth: '70px', boxSizing: 'border-box', borderRight: '1px solid var(--border-light)' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                    {canEdit && (
                      <button onClick={() => { setSelectedLead(lead); setProfileMode('edit'); setIsProfileOpen(true); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--accent-color)' }} title="Edit Lead">
                        <Edit2 size={16} />
                      </button>
                    )}
                    <button onClick={() => { setSelectedLead(lead); setProfileMode('history'); setIsProfileOpen(true); }} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }} title="View History">
                      <FileText size={16} />
                    </button>
                  </div>
                </td>
                {visibleReportCols.map(col => {
                  let val = lead[col.key];
                  if (col.key === 'created_at' && val) val = new Date(val).toLocaleString();
                  if (col.key === 'our_company' && val) val = formatBranchStandard(val);
                  return (
                    <td 
                      key={col.key} 
                      style={{ 
                        padding: '0.65rem 0.75rem', 
                        fontSize: '0.85rem', 
                        color: 'var(--text-primary)', 
                        whiteSpace: 'normal', 
                        wordBreak: 'break-word',
                        lineHeight: 1.35,
                        borderRight: '1px solid var(--border-light)',
                        boxSizing: 'border-box',
                        verticalAlign: 'top'
                      }}
                      title={typeof val === 'string' || typeof val === 'number' ? String(val) : undefined}
                    >
                      {val || '-'}
                    </td>
                  );
                })}
              </tr>
            ))}
            {paginatedLeads.length === 0 && (
              <tr>
                <td colSpan={visibleReportCols.length + ((canDelete || canAssign) ? 2 : 1)} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-secondary)' }}>
                  No clients registered yet.
                </td>
              </tr>
            )}
          </tbody>
        </table></MobileTableView>
      </div>

      {/* Pagination Controls */}
      <div style={{ padding: '1rem 1.5rem', borderTop: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-primary)', flexWrap: 'wrap', gap: '1rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>Rows per page:</span>
            <select 
              value={itemsPerPage} 
              onChange={e => { setItemsPerPage(e.target.value); setCurrentPage(1); }}
              style={{ padding: '0.3rem', borderRadius: '4px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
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
          <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Showing {filteredLeads.length === 0 ? 0 : ((currentPage - 1) * numericItemsPerPage) + 1} to {Math.min(currentPage * numericItemsPerPage, filteredLeads.length)} of {filteredLeads.length} entries
          </div>
        </div>
        
        {itemsPerPage !== 'All' && totalPages > 1 && (
          <div style={{ display: 'flex', gap: '0.25rem', alignItems: 'center' }}>
            <button 
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))} 
              disabled={currentPage === 1}
              style={{ padding: '0.4rem', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', borderRadius: '4px', cursor: currentPage === 1 ? 'not-allowed' : 'pointer', color: currentPage === 1 ? '#ccc' : 'var(--text-primary)', display: 'flex', alignItems: 'center' }}
            >
              <ChevronLeft size={16} />
            </button>
            
            {renderPageNumbers()}

            <button 
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} 
              disabled={currentPage === totalPages}
              style={{ padding: '0.4rem', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', borderRadius: '4px', cursor: currentPage === totalPages ? 'not-allowed' : 'pointer', color: currentPage === totalPages ? '#ccc' : 'var(--text-primary)', display: 'flex', alignItems: 'center' }}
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
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            backgroundColor: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => { if (!isDeleting) setShowDeleteModal(false); }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '460px',
              backgroundColor: 'var(--bg-surface, #ffffff)',
              color: 'var(--text-primary, #0f172a)',
              border: '1px solid var(--border-light, #e2e8f0)',
              borderRadius: '12px',
              padding: '1.25rem',
              boxShadow: '0 20px 50px rgba(0, 0, 0, 0.25)'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.5rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: '#dc2626' }}>
                Move {selectedRows.length} Lead{selectedRows.length > 1 ? 's' : ''} to Lead Deleted
              </h3>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowDeleteModal(false)}
                aria-label="Close delete dialog"
                style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: isDeleting ? 'not-allowed' : 'pointer', padding: '0.2rem' }}
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ margin: '0 0 0.85rem 0', fontSize: '0.85rem', color: 'var(--text-secondary, #475569)', lineHeight: 1.45 }}>
              Selected lead(s) will be removed from Lead Registered Report &amp; Lead Data and moved to <strong>New Lead Registration &gt; Lead Deleted</strong>. You can restore them or permanently delete them later (Admin only).
            </p>
            <label htmlFor="report-delete-reason" style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem', color: 'var(--text-primary, #0f172a)' }}>
              Deletion Reason <span style={{ color: '#dc2626' }}>*</span>
            </label>
            <textarea
              id="report-delete-reason"
              rows={3}
              maxLength={1000}
              disabled={isDeleting}
              value={deleteReason}
              onChange={(e) => { setDeleteReason(e.target.value); if (deleteError) setDeleteError(''); }}
              placeholder="e.g. Duplicate entry, invalid number, wrong registration..."
              style={{
                width: '100%',
                boxSizing: 'border-box',
                padding: '0.6rem 0.75rem',
                borderRadius: '8px',
                border: '1px solid var(--border-light, #cbd5e1)',
                backgroundColor: 'var(--bg-primary, #f8fafc)',
                color: 'var(--text-primary, #0f172a)',
                fontSize: '0.85rem',
                resize: 'vertical'
              }}
            />
            {deleteError && (
              <p role="alert" style={{ margin: '0.5rem 0 0 0', fontSize: '0.8rem', color: '#dc2626', fontWeight: 600 }}>
                {deleteError}
              </p>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '1rem' }}>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowDeleteModal(false)}
                style={{
                  padding: '0.5rem 0.9rem',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light, #cbd5e1)',
                  backgroundColor: 'var(--bg-surface, #ffffff)',
                  color: 'var(--text-primary, #0f172a)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: isDeleting ? 'not-allowed' : 'pointer'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting || deleteReason.trim().length < 3}
                onClick={confirmArchiveSelected}
                style={{
                  padding: '0.5rem 0.95rem',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: isDeleting || deleteReason.trim().length < 3 ? '#fca5a5' : '#dc2626',
                  color: '#ffffff',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: isDeleting || deleteReason.trim().length < 3 ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.35rem'
                }}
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
