'use client';

import React, { useState, useMemo } from 'react';
import { Network, Users, ChevronDown, ChevronRight, AlertTriangle, Search, Building, Shield, ChevronsUpDown, X, CheckCircle2 } from 'lucide-react';
import { isMasterAdmin } from '../utils/userManagementUtils';
import { getHodTeam } from '@/utils/reportingHierarchy';
import { expandCompanyAliases, matchesCompanyToken } from '@/utils/branchAccess';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';

export default function OrgHierarchyTab({
  users = [],
  departments = [],
  onEditUser = () => {}
}) {
  const [selectedBranch, setSelectedBranch] = useState('All');
  const [selectedDept, setSelectedDept] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedManagers, setExpandedManagers] = useState({});
  const [expandedHods, setExpandedHods] = useState({});

  // Filter internal staff
  const staff = useMemo(() => {
    return (users || []).filter(u => u.role !== 'customer');
  }, [users]);

  const branchOptions = useMemo(() => {
    const map = new Map();
    staff.forEach(u => {
      const label = String(u.company || u.branch_name || u.work_location_name || '').trim();
      if (!label) return;
      map.set(label, (map.get(label) || 0) + 1);
    });
    return Array.from(map.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [staff]);

  const branchScopedStaff = useMemo(() => {
    if (selectedBranch === 'All') return staff;
    const aliases = expandCompanyAliases(selectedBranch).map(a => String(a || '').toLowerCase().trim()).filter(Boolean);
    const targetLower = String(selectedBranch).toLowerCase().trim();
    return staff.filter(u => {
      const ma = u.module_access || {};
      const tokens = [
        u.company,
        u.branch_name,
        u.work_location_name,
        ...(Array.isArray(u.assigned_branches) ? u.assigned_branches : []),
        ...(Array.isArray(ma.assigned_branches) ? ma.assigned_branches : []),
        ...(Array.isArray(u.assigned_branch_names) ? u.assigned_branch_names : []),
        ...(Array.isArray(ma.assigned_branch_names) ? ma.assigned_branch_names : [])
      ].map(v => String(v || '').trim()).filter(Boolean);
      return tokens.some(tok => {
        const low = tok.toLowerCase();
        return low === targetLower || aliases.includes(low) || matchesCompanyToken(tok, aliases);
      });
    });
  }, [staff, selectedBranch]);

  // Find unmapped staff (missing primary manager or HOD)
  const unmappedStaff = useMemo(() => {
    return branchScopedStaff.filter(u => {
      if (isMasterAdmin(u)) return false;
      return !u.primary_reporting_person || !u.hod_person;
    });
  }, [branchScopedStaff]);

  // Group staff by Department
  const departmentGroups = useMemo(() => {
    const groups = {};
    branchScopedStaff.forEach(u => {
      const dept = u.emp_department || 'Unassigned Department';
      if (!groups[dept]) groups[dept] = [];
      groups[dept].push(u);
    });
    return groups;
  }, [branchScopedStaff]);

  // Identify Managers and their Direct Reports
  const managerHierarchy = useMemo(() => {
    const managersMap = {};

    branchScopedStaff.forEach(u => {
      const mgrName = (u.primary_reporting_person || '').trim();
      if (mgrName) {
        if (!managersMap[mgrName]) {
          managersMap[mgrName] = [];
        }
        managersMap[mgrName].push(u);
      }
    });

    return managersMap;
  }, [branchScopedStaff]);

  const hodHierarchy = useMemo(() => branchScopedStaff.map(hod => ({
    hod,
    reports: getHodTeam(branchScopedStaff, hod)
  })).filter(group => group.reports.length > 0), [branchScopedStaff]);

  const toggleManager = (mgrName) => {
    setExpandedManagers(prev => ({ ...prev, [mgrName]: !prev[mgrName] }));
  };

  // Filter HOD & Manager chains by department + search query
  const filteredManagers = useMemo(() => {
    const mgrNames = Object.keys(managerHierarchy);
    const q = searchQuery.toLowerCase().trim();
    return mgrNames.filter(mgr => {
      const subs = managerHierarchy[mgr] || [];
      if (selectedDept !== 'All') {
        const hasDeptSub = subs.some(s => (s.emp_department || 'Unassigned Department') === selectedDept);
        if (!hasDeptSub) return false;
      }
      if (!q) return true;
      const matchesMgr = mgr.toLowerCase().includes(q);
      const matchesReports = subs.some(sub =>
        (sub.emp_name || '').toLowerCase().includes(q) || (sub.emp_id || '').toLowerCase().includes(q)
      );
      return matchesMgr || matchesReports;
    });
  }, [managerHierarchy, searchQuery, selectedDept]);

  const filteredHods = useMemo(() => {
    const query = searchQuery.toLowerCase().trim();
    return hodHierarchy.filter(({ hod, reports }) => {
      if (selectedDept !== 'All') {
        const matchesDept = (hod.emp_department || 'Unassigned Department') === selectedDept ||
          reports.some(r => (r.emp_department || 'Unassigned Department') === selectedDept);
        if (!matchesDept) return false;
      }
      if (!query) return true;
      return (hod.emp_name || hod.email || '').toLowerCase().includes(query) ||
        reports.some(report => (report.emp_name || report.email || '').toLowerCase().includes(query) ||
          (report.emp_id || '').toLowerCase().includes(query));
    });
  }, [hodHierarchy, searchQuery, selectedDept]);

  const departmentList = useMemo(
    () => Object.entries(departmentGroups).sort((a, b) => b[1].length - a[0].length),
    [departmentGroups]
  );

  const handleExpandAll = () => {
    const nextHods = {};
    filteredHods.forEach(({ hod }) => {
      nextHods[hod.user_id || hod.email || hod.emp_name] = true;
    });
    const nextMgrs = {};
    filteredManagers.forEach(m => { nextMgrs[m] = true; });
    setExpandedHods(nextHods);
    setExpandedManagers(nextMgrs);
  };

  const handleCollapseAll = () => {
    setExpandedHods({});
    setExpandedManagers({});
  };

  const getInitials = (nameOrEmail = 'U') => {
    const raw = String(nameOrEmail || 'U').split(/[-–—]/)[0].trim();
    const words = raw.replace(/[^a-zA-Z0-9\s]/g, '').trim().split(/\s+/).filter(Boolean);
    return (words.length >= 2 ? words[0][0] + words[1][0] : (words[0]?.slice(0, 2) || 'U')).toUpperCase();
  };

  const maxDeptCount = departmentList.length > 0 ? Math.max(...departmentList.map(([, members]) => members.length), 1) : 1;

  return (
    <div className="flex flex-col gap-2.5 w-full">
      {/* 4 Compact Org Health KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="crm-saas-card px-2.5 py-2 md:px-3 flex items-center justify-between gap-1.5 md:gap-2.5">
          <div className="min-w-0">
            <div className="text-[11px] md:text-[10.5px] font-semibold text-muted uppercase tracking-wider leading-tight">Total Staff</div>
            <div className="mt-0.5 text-lg font-extrabold text-ink tabular-nums leading-tight">{branchScopedStaff.length}</div>
          </div>
          <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-accent/12 text-accent ring-1 ring-accent/20 flex items-center justify-center shrink-0">
            <Users size={16} />
          </div>
        </div>

        <div className="crm-saas-card px-2.5 py-2 md:px-3 flex items-center justify-between gap-1.5 md:gap-2.5">
          <div className="min-w-0">
            <div className="text-[11px] md:text-[10.5px] font-semibold text-muted uppercase tracking-wider leading-tight">HOD Teams</div>
            <div className="mt-0.5 text-lg font-extrabold text-violet-700 dark:text-violet-300 tabular-nums leading-tight">{hodHierarchy.length}</div>
          </div>
          <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-solid border-violet-500/25 flex items-center justify-center shrink-0">
            <Shield size={16} />
          </div>
        </div>

        <div className="crm-saas-card px-2.5 py-2 md:px-3 flex items-center justify-between gap-1.5 md:gap-2.5">
          <div className="min-w-0">
            <div className="text-[11px] md:text-[10.5px] font-semibold text-muted uppercase tracking-wider leading-tight">Reporting Managers</div>
            <div className="mt-0.5 text-lg font-extrabold text-sky-700 dark:text-sky-300 tabular-nums leading-tight">{Object.keys(managerHierarchy).length}</div>
          </div>
          <div className="w-7 h-7 md:w-8 md:h-8 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25 flex items-center justify-center shrink-0">
            <Network size={16} />
          </div>
        </div>

        <div className={`crm-saas-card px-2.5 py-2 md:px-3 flex items-center justify-between gap-1.5 md:gap-2.5 ${
          unmappedStaff.length > 0 ? '!border-amber-500/35' : '!border-emerald-500/30'
        }`}>
          <div className="min-w-0">
            <div className="text-[11px] md:text-[10.5px] font-semibold text-muted uppercase tracking-wider leading-tight">Mapping Health</div>
            <div className="mt-0.5 flex items-baseline gap-1.5">
              <span className={`text-lg font-extrabold tabular-nums leading-tight ${
                unmappedStaff.length > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'
              }`}>
                {unmappedStaff.length}
              </span>
              <span className={`text-[11px] md:text-[10.5px] font-semibold ${
                unmappedStaff.length > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'
              }`}>
                {unmappedStaff.length > 0 ? 'Unmapped' : 'All Mapped'}
              </span>
            </div>
          </div>
          <div className={`w-7 h-7 md:w-8 md:h-8 rounded-lg flex items-center justify-center shrink-0 border border-solid ${
            unmappedStaff.length > 0
              ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
              : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
          }`}>
            {unmappedStaff.length > 0 ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
          </div>
        </div>
      </div>

      {/* Single-Row Command Bar: Search + Branch + Dept + Reset (Left) | Expand / Collapse (Right) */}
      <div className="crm-saas-card px-2.5 py-2 md:px-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px] sm:max-w-[300px]">
          <Search size={13.5} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search manager, HOD or team member..."
            className="crm-saas-input w-full h-8 py-0 border border-solid border-line bg-canvas pl-8 pr-7 text-[13px] md:text-[12px] text-ink outline-none focus:border-accent"
          />
          {searchQuery && (
            <button
              type="button"
              data-flat="true"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 p-0 text-muted hover:text-ink cursor-pointer flex items-center"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="w-full sm:w-[180px] min-w-0">
          <UniversalBranchSelect
            mode="filter"
            valueField="name"
            compact
            value={selectedBranch}
            onChange={val => {
              setSelectedBranch(val);
              setSelectedDept('All');
            }}
            branches={branchOptions.map(b => ({ name: b.name, count: b.count }))}
            allValue="All"
            allLabel={`All Branches (${staff.length})`}
            title="FILTER BY BRANCH"
            portalZIndex={110050}
          />
        </div>

        <select
          value={selectedDept}
          onChange={e => setSelectedDept(e.target.value)}
          aria-label="Filter Hierarchy by Department"
          title="Filter by Department"
          className={`h-8 py-0 rounded-lg border border-solid px-2.5 text-[13px] md:text-[12px] font-semibold cursor-pointer outline-none transition w-full sm:w-auto sm:max-w-[200px] min-w-0 ${
            selectedDept !== 'All'
              ? 'border-accent bg-accent/10 text-accent'
              : 'border-line bg-canvas text-ink'
          }`}
        >
          <option value="All">All Departments ({departmentList.length})</option>
          {departmentList.map(([dept, members]) => (
            <option key={dept} value={dept}>{dept} ({members.length})</option>
          ))}
        </select>

        {(selectedBranch !== 'All' || selectedDept !== 'All' || searchQuery.trim() !== '') && (
          <button
            type="button"
            data-flat="true"
            onClick={() => {
              setSelectedBranch('All');
              setSelectedDept('All');
              setSearchQuery('');
            }}
            className="h-8 px-2.5 rounded-lg border border-dashed border-red-500/45 bg-red-500/12 text-red-700 dark:text-red-300 text-[11.5px] font-semibold cursor-pointer hover:bg-red-500/20 transition"
          >
            Reset
          </button>
        )}

        <div className="flex items-center gap-1.5 flex-wrap sm:ml-auto shrink-0">
          <button
            type="button"
            data-flat="true"
            onClick={handleExpandAll}
            className="crm-saas-btn-secondary h-8 px-2.5 text-[11.5px] cursor-pointer inline-flex items-center gap-1.5"
          >
            <ChevronsUpDown size={13} />
            <span>Expand All</span>
          </button>
          <button
            type="button"
            data-flat="true"
            onClick={handleCollapseAll}
            className="crm-saas-btn-secondary h-8 px-2.5 text-[11.5px] text-muted hover:text-ink cursor-pointer inline-flex items-center gap-1.5"
          >
            <span>Collapse All</span>
          </button>
        </div>
      </div>

      {/* 2-Column Visual Org Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(300px,0.85fr)] gap-3.5 items-start">
        {/* Left Column: HOD Teams & Manager Reporting Chains */}
        <div className="flex flex-col gap-4 min-w-0">
          {/* HOD Teams Section */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11.5px] font-bold text-muted uppercase tracking-wider inline-flex items-center gap-1.5">
                <Shield size={13} className="text-violet-700 dark:text-violet-300" />
                <span>HOD Teams</span>
                <span className="rounded-full border border-solid border-line bg-surface px-2 py-0.5 text-[11px] font-bold text-ink tabular-nums">
                  {filteredHods.length}
                </span>
              </span>
            </div>

            {filteredHods.length === 0 ? (
              <div className="crm-saas-card p-6 text-center text-xs text-muted">
                No HOD teams found matching your filter.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {filteredHods.map(({ hod, reports }) => {
                  const key = hod.user_id || hod.email || hod.emp_name;
                  const isOpen = expandedHods[key] === true;
                  const hodLabel = hod.emp_name || hod.email;
                  return (
                    <div key={key} className="crm-saas-card overflow-hidden">
                      <button
                        type="button"
                        data-flat="true"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedHods(previous => ({ ...previous, [key]: !isOpen }))}
                        className={`w-full px-2.5 py-2 md:px-3.5 md:py-2.5 border-0 bg-canvas/40 hover:bg-canvas/70 flex items-center justify-between gap-2.5 cursor-pointer text-ink transition ${
                          isOpen ? 'border-b border-solid border-line' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-muted shrink-0">
                            {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          </span>
                          <div className="w-7 h-7 rounded-lg bg-violet-500/12 text-violet-700 dark:text-violet-300 border border-solid border-violet-500/25 text-[11px] font-bold flex items-center justify-center shrink-0">
                            {getInitials(hodLabel)}
                          </div>
                          <div className="min-w-0 text-left">
                            <div className="font-bold text-[13px] text-ink truncate">{hodLabel}</div>
                            {(hod.emp_designation || hod.emp_department) && (
                              <div className="text-[12px] md:text-[11px] text-muted truncate">
                                {hod.emp_designation || hod.emp_department}
                              </div>
                            )}
                          </div>
                        </div>
                        <span className="rounded-full border border-solid border-violet-500/25 bg-violet-500/12 px-2.5 py-0.5 text-[11px] font-bold text-violet-700 dark:text-violet-300 tabular-nums shrink-0">
                          {reports.length} Reports
                        </span>
                      </button>

                      {isOpen && (
                        <div className="ml-2.5 md:ml-5 my-2 pl-2.5 md:pl-3.5 pr-2 md:pr-3 border-l-2 border-solid border-violet-500/30 flex flex-col gap-1.5">
                          {reports.map(report => {
                            const repLabel = report.emp_name || report.email;
                            return (
                              <div
                                key={report.user_id || report.email}
                                className="px-2.5 py-1.5 rounded-lg border border-solid border-line/70 bg-canvas/40 hover:border-line-strong flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 transition"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className="w-6 h-6 rounded-md bg-surface border border-solid border-line text-[10px] font-bold text-ink flex items-center justify-center shrink-0">
                                    {getInitials(repLabel)}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-[12.5px] md:text-[12px] font-semibold text-ink truncate">{repLabel}</div>
                                    <div className="text-[12px] md:text-[11px] text-muted whitespace-normal break-words md:truncate tabular-nums">
                                      {report.emp_id ? `#${report.emp_id} • ` : ''}{report.emp_designation || report.emp_department || 'Staff'}
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  data-flat="true"
                                  onClick={() => onEditUser(report)}
                                  className="px-2.5 py-1 rounded-md border border-solid border-line bg-surface hover:border-accent hover:text-accent text-muted text-[12px] md:text-[11px] font-semibold cursor-pointer transition shrink-0"
                                >
                                  Edit Mapping
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Manager Trees Section */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11.5px] font-bold text-muted uppercase tracking-wider inline-flex items-center gap-1.5">
                <Network size={13} className="text-accent" />
                <span>Reporting Chains by Manager</span>
                <span className="rounded-full border border-solid border-line bg-surface px-2 py-0.5 text-[11px] font-bold text-ink tabular-nums">
                  {filteredManagers.length}
                </span>
              </span>
            </div>

            {filteredManagers.length === 0 ? (
              <div className="crm-saas-card p-8 text-center text-xs text-muted">
                No manager chains found matching your filter.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {filteredManagers.map(mgrName => {
                  const directReports = managerHierarchy[mgrName] || [];
                  const isOpen = expandedManagers[mgrName] === true;

                  return (
                    <div key={mgrName} className="crm-saas-card overflow-hidden">
                      <button
                        type="button"
                        data-flat="true"
                        aria-expanded={isOpen}
                        onClick={() => toggleManager(mgrName)}
                        className={`w-full px-2.5 py-2 md:px-3.5 md:py-2.5 border-0 bg-canvas/40 hover:bg-canvas/70 flex items-center justify-between gap-2.5 cursor-pointer text-ink transition ${
                          isOpen ? 'border-b border-solid border-line' : ''
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-muted shrink-0">
                            {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                          </span>
                          <div className="w-7 h-7 rounded-lg bg-accent/12 text-accent ring-1 ring-accent/25 text-[11px] font-bold flex items-center justify-center shrink-0">
                            {getInitials(mgrName)}
                          </div>
                          <span className="font-bold text-[13px] text-ink truncate">{mgrName}</span>
                        </div>
                        <span className="rounded-full border border-solid border-accent/25 bg-accent/10 px-2.5 py-0.5 text-[11px] font-bold text-accent tabular-nums shrink-0">
                          {directReports.length} Direct Reports
                        </span>
                      </button>

                      {isOpen && (
                        <div className="ml-2.5 md:ml-5 my-2 pl-2.5 md:pl-3.5 pr-2 md:pr-3 border-l-2 border-solid border-accent/30 flex flex-col gap-1.5">
                          {directReports.map((sub, idx) => {
                            const subLabel = sub.emp_name || sub.email;
                            return (
                              <div
                                key={sub.user_id || idx}
                                className="px-2.5 py-1.5 rounded-lg border border-solid border-line/70 bg-canvas/40 hover:border-line-strong flex flex-wrap sm:flex-nowrap justify-between items-center gap-2 transition"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className="w-6 h-6 rounded-md bg-surface border border-solid border-line text-[10px] font-bold text-ink flex items-center justify-center shrink-0">
                                    {getInitials(subLabel)}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-semibold text-[12.5px] md:text-[12px] text-ink truncate">{subLabel}</div>
                                    <div className="text-[12px] md:text-[11px] text-muted whitespace-normal break-words md:truncate tabular-nums">
                                      {sub.emp_id ? `#${sub.emp_id} • ` : ''}{sub.emp_designation || sub.emp_department || 'Staff'}
                                    </div>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  data-flat="true"
                                  onClick={() => onEditUser(sub)}
                                  className="px-2.5 py-1 rounded-md border border-solid border-line bg-surface hover:border-accent hover:text-accent text-muted text-[12px] md:text-[11px] font-semibold cursor-pointer transition shrink-0"
                                >
                                  Edit Mapping
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Department Overview & Unmapped Staff */}
        <div className="flex flex-col gap-3.5 min-w-0">
          {/* Department Breakdown */}
          <div className="crm-saas-card overflow-hidden">
            <div className="px-3 py-2 md:px-4 md:py-2.5 border-b border-solid border-line bg-canvas/40 flex items-center justify-between gap-2">
              <h4 className="m-0 text-[13px] font-bold text-ink inline-flex items-center gap-1.5">
                <Building size={15} className="text-accent" />
                <span>Department Headcounts</span>
              </h4>
              <span className="text-[11px] font-semibold text-muted tabular-nums">{departmentList.length} Depts</span>
            </div>

            <div className="p-2.5 flex flex-col gap-1.5 max-h-[340px] overflow-y-auto">
              {departmentList.map(([dept, members]) => {
                const pct = Math.max(6, Math.round((members.length / maxDeptCount) * 100));
                const isDeptActive = selectedDept === dept;
                return (
                  <button
                    key={dept}
                    type="button"
                    data-flat="true"
                    onClick={() => setSelectedDept(isDeptActive ? 'All' : dept)}
                    className={`w-full text-left px-3 py-2 rounded-lg border border-solid cursor-pointer transition ${
                      isDeptActive
                        ? 'border-accent bg-accent/8'
                        : 'border-transparent bg-canvas/60 hover:border-line hover:bg-canvas'
                    }`}
                  >
                    <div className="flex justify-between items-center gap-2 text-[12px]">
                      <span className="font-semibold text-ink truncate">{dept}</span>
                      <span className="text-[11px] font-bold text-accent bg-accent/10 border border-solid border-accent/20 px-2 py-0.5 rounded-full tabular-nums shrink-0">
                        {members.length}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full rounded-full bg-surface overflow-hidden border border-solid border-line/60">
                      <div
                        className="h-full rounded-full bg-accent transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unmapped Staff Card */}
          {unmappedStaff.length > 0 && (
            <div className="crm-saas-card !border-amber-500/35 overflow-hidden">
              <div className="px-3 py-2 md:px-4 md:py-2.5 border-b border-solid border-amber-500/25 bg-amber-500/12 flex items-center justify-between gap-2">
                <h4 className="m-0 text-[13px] font-bold text-amber-700 dark:text-amber-300 inline-flex items-center gap-1.5">
                  <AlertTriangle size={15} />
                  <span>Unmapped Staff ({unmappedStaff.length})</span>
                </h4>
                <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">Needs Setup</span>
              </div>

              <div className="p-2.5 flex flex-col gap-1.5 max-h-[260px] overflow-y-auto">
                {unmappedStaff.map(u => (
                  <div
                    key={u.user_id}
                    className="flex flex-wrap sm:flex-nowrap justify-between items-center gap-2 px-3 py-2 rounded-lg border border-solid border-amber-500/25 bg-amber-500/10"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[12.5px] md:text-[12px] text-ink truncate">{u.emp_name || u.email}</div>
                      <div className="text-[12px] md:text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        {!u.primary_reporting_person ? 'Missing Reporting Manager' : 'Missing HOD'}
                      </div>
                    </div>
                    <button
                      type="button"
                      data-flat="true"
                      onClick={() => onEditUser(u)}
                      className="px-2.5 py-1 rounded-md border border-solid border-amber-500/35 bg-surface text-amber-700 dark:text-amber-300 hover:bg-amber-500/15 text-[11px] font-bold cursor-pointer transition shrink-0"
                    >
                      Assign
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
