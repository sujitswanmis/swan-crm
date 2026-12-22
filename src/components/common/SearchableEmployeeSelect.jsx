'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, ChevronDown, Check, X, User, Users, Building, Shield, CheckSquare, Square } from 'lucide-react';
import { normalizeReportingValue, resolveEmployeeReference } from '@/utils/reportingHierarchy';

export default function SearchableEmployeeSelect({
  employees = [],
  selectedEmail = '',
  selectedEmails = [], // Used when isMulti is true (array of email strings or comma-separated)
  onSelect = () => {},
  onMultiSelect = () => {},
  isMulti = false,
  placeholder = 'Search employee by name, email...',
  allowAllStaff = false,
  allStaffLabel = '-- All Staff / General --',
  disabled = false,
  required = false,
  className = '',
  style,
  triggerStyle
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const singleReference = normalizeReportingValue(selectedEmail);
  const resolvedSingleEmployee = useMemo(() => resolveEmployeeReference(singleReference, employees), [singleReference, employees]);
  const singleEmail = (resolvedSingleEmployee?.email || singleReference).toLowerCase();

  // Close on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Auto focus search input on open
  useEffect(() => {
    if (isOpen && searchInputRef.current) {
      setTimeout(() => searchInputRef.current?.focus(), 50);
    } else {
      setSearchTerm('');
    }
  }, [isOpen]);

  // Normalized list of selected emails in multi-select mode
  const currentMultiEmails = useMemo(() => {
    if (!isMulti) return [];
    if (Array.isArray(selectedEmails)) {
      return selectedEmails.map(e => (typeof e === 'string' ? e : e?.email || '').trim().toLowerCase()).filter(Boolean);
    }
    if (typeof selectedEmails === 'string' && selectedEmails.trim() !== '') {
      return selectedEmails.split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
    }
    if (typeof selectedEmail === 'string' && selectedEmail.trim() !== '') {
      return selectedEmail.split(',').map(e => e.trim().toLowerCase()).filter(Boolean);
    }
    return [];
  }, [isMulti, selectedEmails, selectedEmail]);

  // Single select employee
  const selectedEmployee = useMemo(() => {
    if (isMulti) return null;
    if (!singleReference) return null;
    if (singleReference === 'ALL' && allowAllStaff) {
      return { email: 'ALL', name: allStaffLabel, department: 'All Staff' };
    }
    return resolvedSingleEmployee || { email: singleReference, name: singleReference };
  }, [isMulti, singleReference, resolvedSingleEmployee, allowAllStaff, allStaffLabel]);

  // Multi selected objects
  const selectedMultiEmployees = useMemo(() => {
    if (!isMulti) return [];
    return employees.filter(e => currentMultiEmails.includes((e.email || '').toLowerCase()));
  }, [isMulti, employees, currentMultiEmails]);

  // Keep active & approved employees only across dropdown lists (preserving currently selected)
  const activeEmployees = useMemo(() => {
    return (employees || []).filter(e => {
      const email = (e.email || '').toLowerCase().trim();
      // Keep if currently selected so existing associations do not display as empty/broken
      if (!isMulti && singleEmail && email === singleEmail) return true;
      if (isMulti && currentMultiEmails.includes(email)) return true;

      const status = String(e.emp_status || e.status || 'Active').toLowerCase().trim();
      if (['inactive', 'terminated', 'resigned', 'trash', 'draft'].includes(status)) return false;
      if (e.is_approved === false) return false;
      if (e.role === 'customer') return false;
      return true;
    });
  }, [employees, isMulti, singleEmail, currentMultiEmails]);

  const filteredEmployees = useMemo(() => {
    if (!searchTerm.trim()) return activeEmployees;
    const q = searchTerm.trim().toLowerCase();
    return activeEmployees.filter(e => {
      const name = (e.name || e.emp_name || '').toLowerCase();
      const email = (e.email || '').toLowerCase();
      const dept = (e.department || e.emp_department || '').toLowerCase();
      const desig = (e.designation || e.emp_designation || '').toLowerCase();
      const code = (e.emp_code || '').toLowerCase();
      return name.includes(q) || email.includes(q) || dept.includes(q) || desig.includes(q) || code.includes(q);
    });
  }, [activeEmployees, searchTerm]);

  const handleToggleMulti = (emp) => {
    const targetEmail = (emp.email || '').trim().toLowerCase();
    let updated;
    if (currentMultiEmails.includes(targetEmail)) {
      updated = currentMultiEmails.filter(e => e !== targetEmail);
    } else {
      updated = [...currentMultiEmails, targetEmail];
    }
    const updatedObjs = employees.filter(e => updated.includes((e.email || '').toLowerCase()));
    onMultiSelect(updatedObjs, updated);
  };

  const handleSelectAllFiltered = () => {
    const allFilteredEmails = filteredEmployees.map(e => (e.email || '').trim().toLowerCase()).filter(Boolean);
    const combined = Array.from(new Set([...currentMultiEmails, ...allFilteredEmails]));
    const updatedObjs = employees.filter(e => combined.includes((e.email || '').toLowerCase()));
    onMultiSelect(updatedObjs, combined);
  };

  const handleClearAllMulti = () => {
    onMultiSelect([], []);
  };

  const handleSingleSelect = (emp) => {
    if (!emp) {
      onSelect(null);
    } else {
      onSelect(emp);
    }
    setIsOpen(false);
    setSearchTerm('');
  };

  const getInitials = (name = '') => {
    const parts = name.trim().split(' ');
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return (name[0] || 'U').toUpperCase();
  };

  return (
    <div ref={containerRef} className={`relative w-full ${className}`.trim()} style={style}>
      {/* Trigger Box */}
      <div
        onClick={() => !disabled && setIsOpen(!isOpen)}
        className={`flex items-center justify-between min-h-[40px] px-2.5 py-1.5 rounded-lg border border-solid transition-all box-border ${
          isOpen
            ? 'border-accent ring-[3px] ring-accent/15'
            : 'border-line-strong hover:border-accent/60'
        } ${disabled ? 'bg-canvas opacity-70 cursor-not-allowed' : 'bg-surface cursor-pointer'}`}
        style={triggerStyle}
      >
        <div className="flex items-center gap-1.5 flex-1 min-w-0 flex-wrap">
          {isMulti ? (
            selectedMultiEmployees.length > 0 ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="bg-accent text-white text-xs font-bold px-2 py-0.5 rounded-full">
                  {selectedMultiEmployees.length} Assigned
                </span>
                {selectedMultiEmployees.slice(0, 2).map(emp => (
                  <span
                    key={emp.email}
                    className="inline-flex items-center gap-1 bg-raised border border-solid border-line rounded-md px-1.5 py-0.5 text-xs font-semibold text-ink"
                  >
                    <span>{emp.name || emp.emp_name}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleMulti(emp);
                      }}
                      className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0 inline-flex items-center transition-colors"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {selectedMultiEmployees.length > 2 && (
                  <span className="text-xs text-muted font-medium">
                    +{selectedMultiEmployees.length - 2} more
                  </span>
                )}
              </div>
            ) : (
              <span className="text-muted text-[13.5px]">
                {placeholder}
              </span>
            )
          ) : selectedEmployee ? (
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <div
                className={`w-[26px] h-[26px] rounded-full text-white flex items-center justify-center text-[11.5px] font-bold shrink-0 ${
                  selectedEmployee.email === 'ALL' ? 'bg-violet-500' : 'bg-accent'
                }`}
              >
                {selectedEmployee.email === 'ALL' ? '👥' : getInitials(selectedEmployee.name || selectedEmployee.emp_name)}
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-semibold text-[13.5px] text-ink">
                    {selectedEmployee.name || selectedEmployee.emp_name}
                  </span>
                  {selectedEmployee.department && selectedEmployee.email !== 'ALL' && (
                    <span className="text-[11px] bg-raised text-muted px-1.5 py-0.5 rounded font-medium">
                      {selectedEmployee.department}
                    </span>
                  )}
                </div>
                {selectedEmployee.email !== 'ALL' && (
                  <span className="text-[11.5px] text-muted truncate">
                    {selectedEmployee.email}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <span className="text-muted text-[13.5px]">
              {placeholder}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 ml-1.5">
          {((isMulti && selectedMultiEmployees.length > 0) || (!isMulti && selectedEmployee)) && !disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isMulti) handleClearAllMulti();
                else handleSingleSelect(null);
              }}
              className="bg-transparent border-0 text-muted hover:text-ink hover:bg-raised cursor-pointer p-1 inline-flex items-center rounded transition-colors"
              title="Clear selection"
            >
              <X size={14} />
            </button>
          )}
          <ChevronDown
            size={16}
            className={`text-muted transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
          />
        </div>
      </div>

      {/* Floating Dropdown Menu */}
      {isOpen && (
        <div className="crm-saas-card absolute top-[calc(100%+4px)] left-0 min-w-[360px] max-w-[460px] w-[max(100%,360px)] bg-surface border border-solid border-line rounded-xl shadow-2xl z-[99999] overflow-hidden flex flex-col">
          {/* Search Box Header */}
          <div className="p-2.5 border-b border-solid border-line bg-canvas flex flex-col gap-2">
            <div className="flex items-center bg-surface border border-solid border-line-strong focus-within:border-accent focus-within:ring-2 focus-within:ring-accent/15 rounded-lg px-2.5 py-1.5 gap-1.5 transition-all">
              <Search size={15} className="text-muted shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                placeholder={isMulti ? "Search & check multiple employees..." : "Search by name, email, department..."}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="border-0 bg-transparent outline-none w-full text-[13.5px] text-ink placeholder:text-muted"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0 inline-flex items-center transition-colors"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Multi select quick action buttons */}
            {isMulti && (
              <div className="flex justify-between items-center text-xs">
                <span className="text-muted font-semibold">
                  {selectedMultiEmployees.length} of {employees.length} selected
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSelectAllFiltered}
                    className="bg-transparent border-0 text-accent hover:underline font-semibold cursor-pointer p-0 text-xs"
                  >
                    Select All
                  </button>
                  <span className="text-line-strong">|</span>
                  <button
                    type="button"
                    onClick={handleClearAllMulti}
                    className="bg-transparent border-0 text-red-500 hover:underline font-semibold cursor-pointer p-0 text-xs"
                  >
                    Deselect All
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Results List */}
          <div className="max-h-[270px] overflow-y-auto flex flex-col">
            {/* Optional All Staff option (for single mode) */}
            {!isMulti && allowAllStaff && !searchTerm && (
              <div
                onClick={() => handleSingleSelect({ email: 'ALL', name: allStaffLabel, department: 'General' })}
                className={`px-3.5 py-2.5 flex items-center gap-2.5 cursor-pointer border-b border-solid border-line transition-colors ${
                  singleReference === 'ALL' ? 'bg-violet-500/10' : 'bg-transparent hover:bg-canvas'
                }`}
              >
                <div className="w-[30px] h-[30px] rounded-full bg-violet-500 text-white flex items-center justify-center text-xs font-bold shrink-0">
                  👥
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-[13.5px] text-violet-700 dark:text-violet-300">{allStaffLabel}</div>
                  <div className="text-xs text-muted">Assign to everyone in the company</div>
                </div>
                {singleReference === 'ALL' && <Check size={16} className="text-violet-500 shrink-0" />}
              </div>
            )}

            {filteredEmployees.length === 0 && (
              <div className="py-7 px-4 text-center text-muted text-[13.5px]">
                No employees found matching &quot;<strong>{searchTerm}</strong>&quot;
              </div>
            )}

            {filteredEmployees.map((emp) => {
              const emailLower = (emp.email || '').trim().toLowerCase();
              const isSelected = isMulti
                ? currentMultiEmails.includes(emailLower)
                : Boolean(singleEmail && emailLower === singleEmail);
              const name = emp.name || emp.emp_name || emp.email;

              return (
                <div
                  key={emp.id || emp.email}
                  onClick={() => {
                    if (isMulti) handleToggleMulti(emp);
                    else handleSingleSelect(emp);
                  }}
                  className={`px-3.5 py-2.5 flex items-start gap-2.5 cursor-pointer border-b border-solid border-line transition-colors ${
                    isSelected ? 'bg-accent/10' : 'bg-transparent hover:bg-canvas'
                  }`}
                >
                  {/* Multi-select Checkbox or Single Avatar */}
                  {isMulti ? (
                    <div className={`mt-0.5 shrink-0 ${isSelected ? 'text-accent' : 'text-muted'}`}>
                      {isSelected ? <CheckSquare size={18} /> : <Square size={18} />}
                    </div>
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-accent text-white flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                      {getInitials(name)}
                    </div>
                  )}

                  {/* Info Stack */}
                  <div className="flex-1 min-w-0">
                    {/* Line 1: Full Employee Name */}
                    <div className="font-semibold text-[13.5px] text-ink leading-snug">
                      {name}
                    </div>

                    {/* Line 2: Email */}
                    <div className="text-xs text-muted mt-0.5 truncate">
                      {emp.email} {emp.emp_code ? `• ${emp.emp_code}` : ''}
                    </div>

                    {/* Line 3: Department & Designation Badges */}
                    <div className="flex gap-1.5 mt-1 flex-wrap">
                      {emp.department && (
                        <span className="text-[11px] bg-raised text-muted px-1.5 py-0.5 rounded font-medium">
                          🏢 {emp.department}
                        </span>
                      )}
                      {emp.designation && emp.designation !== 'Staff' && (
                        <span className="text-[11px] bg-accent/12 text-accent px-1.5 py-0.5 rounded font-medium">
                          💼 {emp.designation}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Single mode selected tick */}
                  {!isMulti && isSelected && <Check size={18} className="text-accent shrink-0 mt-1" />}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
