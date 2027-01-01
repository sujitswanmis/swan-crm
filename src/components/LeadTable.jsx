'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { MoreVertical, Trash2, Edit2, History, ChevronDown, Filter, RotateCcw, Settings, Phone, ArrowUp, ArrowDown, ArrowUpDown, Upload, Download } from 'lucide-react';
import ColumnSelectorModal from './TableControls/ColumnSelectorModal';
import MultiColumnFilterModal from './TableControls/MultiColumnFilterModal';
import ErrorBoundary from '@/components/ErrorBoundary';
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  flexRender,
} from '@tanstack/react-table';
import { createClient } from '@/utils/supabase/client';
import { triggerWhatsappAutomationForStage } from '@/app/actions/whatsapp';
import { triggerEmailAutomationForStage } from '@/app/actions/emailConfig';
import { logAuditAction } from '@/app/actions/audit';
import { enqueueOfflineAction, canPerformOfflineAction, upsertLeadsLocally, matchesLeadPreviewStage, markLeadStartupTiming, showSyncToast } from '@/utils/offlineSync';
import { normalizeEmployeeName, normalizeStateName, normalizeDistrictName, normalizeCityName, cleanContactFieldForSave } from '@/utils/dataSanitizer';
import MaskedPhoneDisplay from '@/components/common/MaskedPhoneDisplay';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';
import MobileCopyId from '@/components/common/MobileCopyId';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import Papa from 'papaparse';
import { sendLeadToParty } from '@/app/actions/partyHandoff';
import { getLeadNotesBatch } from '@/app/actions/leadEngine';
import { notifyAssignedLead } from '@/app/actions/userAlerts';
import { useTableViewPreference, TableViewToggle } from '@/components/common/MobileTableView';
import { getLeadRuntimeProfile, getMobileLeadPage, createLeadRowReader } from '@/utils/leadPerformance';
import { getPrimaryClaimAssignees, getLeadStageAccess,
  getPrimaryLeadHandoff, canClaimPrimaryTeamLead } from '@/utils/reportingHierarchy';
import { claimPrimaryReportingLead } from '@/app/actions/reportingLeadClaims';
import { getLeadFieldAssignmentSummaries } from '@/app/actions/fieldTasks';
import { formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';
import {
  buildLeadMetaScope,
  loadCachedLeadMeta,
  upsertCachedWorkSessions,
  upsertCachedFieldAssignments,
  upsertSingleWorkSessionCache,
  upsertSingleFieldAssignmentCache
} from '@/utils/leadMetaLocalDb';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import { ExportSplitButton, ImportActionButton, TemplateDownloadButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadExcelRows, downloadExcelTemplate } from '@/utils/excelTemplateBuilder';
import './LeadTable.css';

const LeadFormModal = dynamic(() => import('./LeadFormModal'));
const LeadProfilePanel = dynamic(() => import('./LeadProfilePanel'));
export const MinimizedLeadProfiles = dynamic(() => import('./LeadProfilePanel').then(module => module.MinimizedLeadProfiles));
const ClientRegistration = dynamic(() => import('./ClientRegistration'));
const WhatsappSendModal = dynamic(() => import('./WhatsappSendModal'));
const EmailSendModal = dynamic(() => import('./EmailConfig/EmailSendModal'));
const LeadDashboard = dynamic(() => import('./LeadDashboard'));

const LEAD_PROFILE_DOCK_STORAGE_KEY = 'crm:minimized-lead-profiles:v1';
const EMPTY_MINIMIZED_PROFILES = [];
const LeadEmployeeNamesContext = React.createContext(null);
const LEAD_EMPLOYEE_FIELDS = ['assigned_to', 'entry_by', 'created_by'];
const EMPLOYEE_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEAD_NAME_PREVIEW_LIMIT = 300;

function cleanMinimizedLeadName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return /^(?:contact person|unnamed lead|null|undefined)$/i.test(name) ? '' : name;
}

function getMinimizedLeadName(lead) {
  return cleanMinimizedLeadName(lead.company) ||
    cleanMinimizedLeadName(lead.business_name) ||
    cleanMinimizedLeadName(lead.name) ||
    cleanMinimizedLeadName(lead.cp1_name);
}

export function useMinimizedLeadProfiles(scope, leads) {
  const [snapshot, setSnapshot] = useState(null);
  const latest = useRef(null);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;

      if (!scope) {
        if (latest.current) {
          try {
            sessionStorage.removeItem(LEAD_PROFILE_DOCK_STORAGE_KEY);
          } catch {}
        }
        latest.current = null;
        setSnapshot(null);
        return;
      }

      let profiles = EMPTY_MINIMIZED_PROFILES;
      try {
        const saved = JSON.parse(sessionStorage.getItem(LEAD_PROFILE_DOCK_STORAGE_KEY) || 'null');
        if (saved?.scope === scope && Array.isArray(saved.profiles)) {
          profiles = saved.profiles.filter(profile =>
            profile && (typeof profile.id === 'string' || typeof profile.id === 'number') &&
            (profile.name == null || typeof profile.name === 'string') &&
            (profile.reference == null || typeof profile.reference === 'string' || typeof profile.reference === 'number') &&
            typeof profile.draft?.note === 'string' && typeof profile.draft?.status === 'string' &&
            typeof profile.draft?.isMaximized === 'boolean'
          );
        } else if (saved) {
          sessionStorage.removeItem(LEAD_PROFILE_DOCK_STORAGE_KEY);
        }
      } catch {}

      const loaded = { scope, profiles };
      latest.current = loaded;
      setSnapshot(loaded);
    });
    return () => { active = false; };
  }, [scope]);

  const update = useCallback((updater) => {
    const current = latest.current;
    if (!scope || current?.scope !== scope) return;

    const next = { scope, profiles: updater(current.profiles) };
    latest.current = next;
    try {
      if (next.profiles.length) {
        sessionStorage.setItem(LEAD_PROFILE_DOCK_STORAGE_KEY, JSON.stringify(next));
      } else {
        sessionStorage.removeItem(LEAD_PROFILE_DOCK_STORAGE_KEY);
      }
    } catch {}
    setSnapshot(next);
  }, [scope]);

  const ready = Boolean(scope && snapshot?.scope === scope);
  const savedProfiles = ready ? snapshot.profiles : EMPTY_MINIMIZED_PROFILES;
  const profiles = useMemo(() => {
    if (!savedProfiles.length) return savedProfiles;

    const pendingIds = new Set(savedProfiles.map(profile => profile.id));
    const names = new Map();
    for (const lead of leads) {
      if (!pendingIds.delete(lead.id)) continue;
      names.set(lead.id, getMinimizedLeadName(lead));
      if (!pendingIds.size) break;
    }

    const resolvedProfiles = savedProfiles.map(profile => {
      const name = names.get(profile.id) || cleanMinimizedLeadName(profile.name);
      return name === profile.name ? profile : { ...profile, name };
    });
    return resolvedProfiles.every((profile, index) => profile === savedProfiles[index])
      ? savedProfiles
      : resolvedProfiles;
  }, [savedProfiles, leads]);
  return useMemo(() => ({ profiles, update, ready }), [profiles, update, ready]);
}

const extractStatusFromNoteText = (noteText) => {
  if (!noteText || typeof noteText !== 'string') return null;
  
  // Pattern 1: "Status changed from [OLD] to [NEW]"
  const fromToMatch = noteText.match(/(?:status|stage)\s+changed\s+from\s+["']?([^"']+)["']?\s+to\s+["']?([^"'\n()]+)/i);
  if (fromToMatch) {
    return { oldStatus: fromToMatch[1].trim(), newStatus: fromToMatch[2].trim() };
  }

  // Pattern 2: "Status changed to: [NEW]" or "Status updated to: [NEW]" or "Stage changed to: [NEW]"
  const prefixes = [
    'status changed to:',
    'status updated to:',
    'stage changed to:',
    'stage updated to:',
    'status changed to',
    'status:'
  ];

  const lower = noteText.toLowerCase();
  for (const prefix of prefixes) {
    const idx = lower.indexOf(prefix);
    if (idx !== -1) {
      let rawVal = noteText.substring(idx + prefix.length).trim();
      rawVal = rawVal.replace(/\s*\([^)]*\).*/, '').trim();
      if (rawVal) {
        return { newStatus: rawVal };
      }
    }
  }

  return null;
};

// Keep the existing WhatsApp recipient priority independent of the display order.
function tileMessagePhone(lead) {
  return [lead.phone, lead.business_contact_1, lead.business_contact_2, lead.business_alt_1,
    lead.business_alt_2, lead.mobile, lead.contact_no_2].find(n => typeof n === 'string' && n.trim())?.trim();
}

function isEmptyTileValue(val) {
  const str = String(val ?? '').trim();
  return !str || str === '—' || str === '-' || /^(null|undefined)$/i.test(str);
}

function formatLeadStatusDisplay(status) {
  const raw = String(status ?? '').trim();
  if (!raw) return 'New';
  return raw
    .replace(/^\d+;\d+>/, '')
    .replace(/^\d+>/, '')
    .split('>')
    .map(part => part.trim())
    .filter(Boolean)
    .join(' › ') || 'New';
}

const businessSlots = [
  ['Business 1', 'business_contact_1'], ['Business 2', 'business_contact_2'],
  ['Business Alt 1', 'business_alt_1'], ['Business Alt 2', 'business_alt_2'],
  ['Business', 'business_contact_aio', 'business_contact_in_aio', 'Business Contact in AIO']
];
const personSlots = [1, 2, 3].map(n => [
  ['Mobile 1', ...(n === 1 ? ['phone'] : []), 'cp' + n + '_mobile_1'],
  ['Mobile 2', 'cp' + n + '_mobile_2'],
  ['Alt 1', 'cp' + n + '_alt_1'], ['Alt 2', 'cp' + n + '_alt_2']
]);
const otherSlots = [['Other Mobile', 'mobile', 'contact_no_2', 'cp_mobile_aio', 'cp_mobile_in_aio', 'CP Mobile in AIO']];
const phoneFields = [...businessSlots, ...personSlots.flat(), ...otherSlots].flatMap(slot => slot.slice(1));
const isPhoneColumn = key => key === 'business_contact_aio' || key === 'cp_mobile_aio';

function contactName(lead, n) {
  const clean = v => /^(?:-|null|undefined)?$/i.test(String(v ?? '').trim()) ? '' : String(v).trim();
  return (n === 1 && clean(lead.name)) || clean(lead['cp' + n + '_name']);
}

function validPhones(value) {
  // Split before removing formatting so two fragments never become one call target.
  return String(value).split(/[,|/;\r\n]+/).map(normalizeIndianPhoneNumber).filter(Boolean);
}

// Only construct display labels for the rows being rendered or filtered.
function leadPhones(lead) {
  const business = new Map();
  const people = new Map();
  const namesOnly = [];
  function add(target, slots, owner = '') {
    const seen = new Set();
    for (const [label, ...fields] of slots) {
      for (const field of fields) {
        if (!lead[field]) continue;
        for (const phone of validPhones(lead[field])) {
          if (seen.has(phone)) continue;
          seen.add(phone);
          // A combined import has no reliable person association.
          if (slots === otherSlots && (business.has(phone) || people.has(phone))) continue;
          const description = owner ? owner + ' · ' + label : label;
          const existing = target.get(phone);
          if (existing) existing.label += ' / ' + description;
          else target.set(phone, { phone, label: description, sharedWith: business.get(phone)?.label });
        }
      }
    }
    return seen.size;
  }
  add(business, businessSlots);
  personSlots.forEach((slots, i) => {
    const name = contactName(lead, i + 1);
    const owner = 'CP' + (i + 1) + (name ? ' · ' + name : '');
    if (!add(people, slots, owner) && name) namesOnly.push(owner);
  });
  add(people, otherSlots);
  return { business: [...business.values()], people: [...people.values()], namesOnly };
}

function phoneColumnValue(lead, key) {
  const { business, people } = leadPhones(lead);
  return (key === 'business_contact_aio' ? business : people).map(entry => entry.phone).join(', ');
}

function phoneMatches(phone, query, condition) {
  const digits = query.replace(/\D/g, '');
  if (!digits || !/^\+?[\d\s().-]+$/.test(query)) return false;
  if (condition === 'equal' || condition === 'not_equal') return normalizeIndianPhoneNumber(query) === phone;
  const national = phone.slice(-10);
  if (condition === 'start_with') return national.startsWith(digits) || phone.slice(1).startsWith(digits);
  return phone.slice(1).includes(digits) || normalizeIndianPhoneNumber(query) === phone;
}

const processLeads = (rawLeads, teamMembers = [], startIndex = 0) => {
  return (rawLeads || []).map((lead, i) => {
    const notes = Array.isArray(lead.lead_notes) 
      ? [...lead.lead_notes].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0)) 
      : [];
    
    // Collect all status change entries from notes (newest first)
    const statusEntries = [];
    notes.forEach(n => {
      const parsed = extractStatusFromNoteText(n.note_text);
      if (parsed) {
        statusEntries.push({ ...parsed, created_at: n.created_at });
      }
    });

    let lastStatus = 'Pending New';

    if (statusEntries.length > 0) {
      const latestChange = statusEntries[0];
      // 1. If latest note specifies what the previous status was (oldStatus)
      if (latestChange.oldStatus) {
        if (latestChange.oldStatus === 'None' || latestChange.oldStatus.toLowerCase() === 'new' || latestChange.oldStatus === '' || latestChange.oldStatus.toLowerCase() === 'null') {
          lastStatus = '01 - New Stage';
        } else {
          lastStatus = latestChange.oldStatus;
        }
      } 
      // 2. Otherwise check if there is a 2nd status change event in history
      else if (statusEntries.length >= 2) {
        const prevChange = statusEntries[1];
        lastStatus = prevChange.newStatus || prevChange.oldStatus || '01 - New Stage';
      } else {
        lastStatus = '01 - New Stage';
      }
    } else {
      const currentSt = lead.status || '';
      if (!currentSt || currentSt === 'New' || currentSt.startsWith('1;') || currentSt === '01 - New Stage') {
        lastStatus = 'Pending New';
      } else {
        lastStatus = '01 - New Stage';
      }
    }

    const manualNotes = notes.filter(n => !n.note_text || (!n.note_text.includes('Status changed to:') && !n.note_text.includes('Status updated to:') && !n.note_text.includes('Status changed from ')));
    let latestRemark = lead.remarks || '';
    let latestEmpName = '';
    
    const trueRemarks = manualNotes.filter(n => !n.note_text.startsWith('Follow-up scheduled for: ') && !n.note_text.startsWith('Lead assigned to: ') && n.note_text !== 'Client Registration Form Submitted' && n.note_text !== 'Profile updated' && n.note_text !== 'Client Profile was updated.');
    if (trueRemarks.length > 0) {
      latestRemark = trueRemarks[0].note_text;
      latestEmpName = normalizeEmployeeName(trueRemarks[0].created_by || 'Agent', teamMembers);
    } else if (manualNotes.length > 0) {
      latestRemark = manualNotes[0].note_text || latestRemark;
      latestEmpName = normalizeEmployeeName(manualNotes[0].created_by || 'Agent', teamMembers);
    } else if (notes.length > 0) {
      latestRemark = notes[0].note_text || latestRemark;
      latestEmpName = normalizeEmployeeName(notes[0].created_by || 'Agent', teamMembers);
    }

    let duration = 0;
    if (manualNotes.length > 1) {
      const diffMs = new Date(manualNotes[0].created_at) - new Date(manualNotes[1].created_at);
      duration = Math.abs(Math.round(diffMs / 60000));
    }

    let lastTimestamp = lead.created_at || new Date().toISOString();
    if (notes.length > 0 && notes[0].created_at) {
      lastTimestamp = notes[0].created_at;
    }
    if (lead.updated_at && (!lastTimestamp || new Date(lead.updated_at) > new Date(lastTimestamp))) {
      lastTimestamp = lead.updated_at;
    }
    if (lead.last_timestamp && (!lastTimestamp || new Date(lead.last_timestamp) > new Date(lastTimestamp))) {
      lastTimestamp = lead.last_timestamp;
    }

    const assignedToName = lead.assigned_to
      ? normalizeEmployeeName(lead.assigned_to, teamMembers)
      : 'Open Lead (Unassigned)';
    const stateName = normalizeStateName(lead.state_name || lead.state || '');
    const districtName = normalizeDistrictName(lead.district_name || lead.district || '');
    const cityName = normalizeCityName(lead.city_name || lead.city || '');
    const createdBy = normalizeEmployeeName(lead.created_by, teamMembers);
    const entryBy = normalizeEmployeeName(lead.entry_by, teamMembers);

    // ⚡ PRE-COMPILED SEARCH TOKENS: Enables instant multi-word & multi-field search over 45,000+ leads
    const phoneValues = phoneFields.map(field => lead[field]).filter(Boolean);
    const searchTokens = [
      lead.lead_ref_id, lead.name, lead.company, lead.business_name,
      lead.business_type, lead.priority, lead.investment, lead.buying_timeline,
      ...phoneValues,
      lead.email, lead.business_email,
      lead.business_email_1, lead.business_email_2, lead.business_alt_email_1, lead.business_alt_email_2,
      lead.cp1_email_2, lead.cp2_email_1, lead.cp2_email_2, lead.cp3_email_1, lead.cp3_email_2,
      lead.cp1_name, lead.cp2_name, lead.cp3_name,
      cityName, districtName, stateName, lead.pin_code, lead.tehsil_name, lead.block_name, lead.address,
      lead.source_name, lead.source, lead.requirement, lead.our_company,
      lead.status, lastStatus, latestRemark,
      assignedToName, lead.field_person_name, lead.field_person,
      latestEmpName, createdBy, entryBy
    ].filter(Boolean).join(' ').toLowerCase();

    const searchDigits = phoneValues.flatMap(validPhones).join(' ');

    return { 
      ...lead, 
      sr_no: startIndex + i + 1,
      last_status: lastStatus,
      latest_remark: latestRemark,
      latest_emp_name: latestEmpName,
      state_name: stateName,
      district_name: districtName,
      city_name: cityName,
      created_by: createdBy,
      entry_by: entryBy,
      completion_count: manualNotes.length,
      last_follow_up_duration: duration,
      last_timestamp: lastTimestamp,
      // Column uses 'next_follow_up_date' but DB stores as 'follow_up_date' — map both
      next_follow_up_date: lead.follow_up_date || lead.next_follow_up_date || null,
      _searchText: searchTokens,
      _searchDigits: searchDigits
    };
  });
};

function getVisibleEmployeeName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return EMPLOYEE_UUID_PATTERN.test(name) ? '' : name;
}

function getLeadPreviewEmployeeName(lead, identifier) {
  const names = lead.__leadPreviewNames;
  return identifier && names && Object.hasOwn(names, identifier)
    ? getVisibleEmployeeName(names[identifier])
    : '';
}

function useLeadPreviewEmployeeRows(leads, scope) {
  const incoming = useMemo(() => {
    const rows = new Map();
    if (!scope) return rows;
    for (const lead of (leads || []).slice(0, LEAD_NAME_PREVIEW_LIMIT)) {
      if (lead?.id != null && lead.__leadPreviewNames) {
        rows.set(lead.id, {
          assigned_to: lead.assigned_to,
          entry_by: lead.entry_by,
          created_by: lead.created_by,
          __leadPreviewNames: lead.__leadPreviewNames
        });
      }
    }
    return rows;
  }, [leads, scope]);
  const [retained, setRetained] = useState(() => ({ scope, rows: incoming }));

  React.useLayoutEffect(() => {
    setRetained(previous => {
      // During a viewer change, the shell can still hold the previous leads for one render.
      if (previous.scope !== scope) return { scope, rows: new Map(), blockedSource: leads };
      if (previous.blockedSource === leads) return previous;
      if (incoming.size === 0) return previous.blockedSource ? { scope, rows: previous.rows } : previous;
      const hasChanges = [...incoming].some(([id, row]) => {
        const old = previous.rows.get(id);
        return old?.__leadPreviewNames !== row.__leadPreviewNames ||
          LEAD_EMPLOYEE_FIELDS.some(field => old?.[field] !== row[field]);
      });
      if (!hasChanges) return previous;
      const rows = new Map(incoming);
      for (const [id, row] of previous.rows) {
        if (rows.size === LEAD_NAME_PREVIEW_LIMIT) break;
        if (!rows.has(id)) rows.set(id, row);
      }
      return { scope, rows };
    });
  }, [incoming, leads, scope]);

  return retained.scope === scope ? retained.rows : null;
}

function getLeadEmployeeDisplayName(names, lead, field, identifier) {
  const retained = names?.preview?.get(lead.id);
  return getVisibleEmployeeName(names?.team.get(identifier)) ||
    getLeadPreviewEmployeeName(lead, identifier) ||
    (retained && retained[field] === identifier ? getLeadPreviewEmployeeName(retained, identifier) : '');
}

const LeadEmployeeNameCell = React.memo(({ info }) => {
  const names = React.useContext(LeadEmployeeNamesContext);
  const identifier = info.getValue();
  return getLeadEmployeeDisplayName(names, info.row.original, info.column.id, identifier) ||
    getVisibleEmployeeName(identifier) || (identifier ? '—' : '');
});

function getLeadStageRailColor(status, isFrozen, isPending) {
  if (isFrozen) return '#059669';
  if (isPending) return '#d97706';
  const raw = String(status || '').trim().toLowerCase();
  if (/lost|wrong|not\s*interest|reject|invalid|closed/.test(raw)) return '#dc2626';
  if (raw.startsWith('8;') || raw.startsWith('08') || raw.includes('transfer to party')) return '#059669';
  if (raw.startsWith('7;') || raw.startsWith('07')) return '#0d9488';
  if (raw.startsWith('6;') || raw.startsWith('06') || raw.includes('conversion')) return '#0f766e';
  if (raw.startsWith('5;') || raw.startsWith('05')) return '#4f46e5';
  if (raw.startsWith('4;') || raw.startsWith('04') || raw.includes('follow')) return '#0284c7';
  if (raw.startsWith('3;') || raw.startsWith('03') || raw.includes('qualif')) return '#7c3aed';
  if (raw.startsWith('2;') || raw.startsWith('02') || raw.includes('contact')) return '#d97706';
  return '#2563eb';
}

function getLeadStageShortLabel(status, isFrozen, isPending) {
  if (isFrozen) return '🔒 Frozen';
  if (isPending) return '⏳ S08 Pending';
  const formatted = formatLeadStatusDisplay(status);
  const parts = formatted.split('›').map(p => p.trim()).filter(Boolean);
  return parts[parts.length - 1] || formatted || 'New';
}

const LeadMobileOwnerPill = React.memo(({ lead }) => {
  const employeeNames = React.useContext(LeadEmployeeNamesContext);
  const identifier = lead.assigned_to;
  const assigneeName = identifier
    ? (getLeadEmployeeDisplayName(employeeNames, lead, 'assigned_to', identifier) || getVisibleEmployeeName(identifier) || 'Assigned')
    : '';
  return (
    <span
      className={`lead-mob-owner ${!identifier ? 'lead-mob-owner-open' : ''}`}
      title={assigneeName || 'Open Lead (Unassigned)'}
    >
      {identifier ? `👤 ${assigneeName}` : '⚡ Unassigned'}
    </span>
  );
});

function LeadMobileTileCard({
  lead,
  rowId,
  table,
  activeRowId,
  setActiveRowId,
  canWrite,
  isLeadInS08,
  isLeadPendingTransfer,
  isLeadFrozen,
  messagePhone,
  tileRemark,
  tileEmp,
  cleanLastClass,
  optionalTileFields,
  openLeadFromTable,
  openLeadProfile,
  setWhatsappModalLead,
  setEmailModalLead,
  onTransferS08,
}) {
  const [expanded, setExpanded] = useState(false);
  const railColor = getLeadStageRailColor(lead.status, isLeadFrozen, isLeadPendingTransfer);
  const fullStatusText = formatLeadStatusDisplay(lead.status);
  const isHighPriority = String(lead.priority || '').toLowerCase().includes('high');
  const displayFirm = lead.company || lead.name || 'Unnamed Business';
  const contactPerson = [lead.cp1_name, lead.name].find(v => {
    const clean = String(v ?? '').trim();
    return clean && clean !== '-' && clean.toLowerCase() !== String(displayFirm).trim().toLowerCase();
  });
  const sourceLabel = [lead.source, lead.source_name].filter(v => !isEmptyTileValue(v)).join(' · ');
  const locationLabel = [lead.city_name, lead.district_name, lead.state_name]
    .filter(v => !isEmptyTileValue(v))
    .slice(0, 2)
    .join(', ');
  const followUpRaw = String(lead.next_follow_up_date || lead.follow_up_date || '').trim();
  const followUpLabel = followUpRaw ? followUpRaw.slice(0, 10) : '';
  const lastStatusShort = lead.last_status?.includes('>')
    ? lead.last_status.split('>').pop().trim()
    : (lead.last_status || '');
  const fieldPerson = [lead.field_person_name, lead.field_person].find(v => !isEmptyTileValue(v));
  const extraPhoneCount = useMemo(() => {
    const info = leadPhones(lead);
    const total = (info.business?.length || 0) + (info.people?.length || 0);
    return total > 1 ? total - 1 : 0;
  }, [lead]);

  return (
    <div
      onClick={() => setActiveRowId(rowId)}
      className="lead-data-tile lead-mob-tile"
      data-selected={activeRowId === rowId}
      style={{ '--lead-rail': railColor }}
    >
      {/* Row 1: Profile / Edit button right beside clickable Lead Name + Copyable ID */}
      <div className="lead-mob-head" onClick={e => e.stopPropagation()}>
        {canWrite !== false && (
          <button
            type="button"
            onClick={() => openLeadFromTable(lead, 'edit')}
            className="lead-mob-edit-btn"
            title="Edit Lead Profile"
            aria-label={`Edit profile for ${displayFirm}`}
          >
            <Edit2 size={12} aria-hidden="true" />
            <span>Edit</span>
          </button>
        )}
        <div className="lead-mob-title-wrap">
          <button
            type="button"
            onClick={() => openLeadProfile(lead, 'history')}
            className="lead-mob-title-btn"
            title={`Open Lead Profile: ${displayFirm}`}
          >
            <h4 className="lead-mob-title">{displayFirm}</h4>
          </button>
          {contactPerson && (
            <span className="lead-mob-person">👤 {contactPerson}</span>
          )}
        </div>
        {lead.lead_ref_id && (
          <MobileCopyId value={lead.lead_ref_id} prefix="#" className="shrink-0 text-[10.5px]" />
        )}
      </div>

      {/* Row 2: Prominent Full Lead Status Bar + Last Status Badge */}
      <div className="lead-mob-status-row">
        <div className="lead-mob-status-bar" title={fullStatusText}>
          <span className="lead-mob-status-bar-text">
            {isLeadFrozen ? '🔒 ' : isLeadPendingTransfer ? '⏳ ' : ''}{fullStatusText}
          </span>
          {isLeadFrozen && (
            <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[9.5px] font-extrabold tracking-wider text-white">
              FROZEN
            </span>
          )}
          {isLeadPendingTransfer && !isLeadFrozen && (
            <span className="shrink-0 rounded bg-amber-500 px-1.5 py-0.5 text-[9.5px] font-extrabold tracking-wider text-white">
              S08
            </span>
          )}
        </div>
        {!isEmptyTileValue(lastStatusShort) && (
          <span
            className="lead-mob-last-status"
            title={`Last Status: ${lead.last_status}`}
          >
            Last: {lastStatusShort}
          </span>
        )}
      </div>

      {/* Row 3: Important Lead Metadata Pills (Business Type, Source, Date, Location, Follow-up, Priority, Investment, Timeline, Requirement) */}
      <div className="lead-mob-meta">
        {lead.is_offline_pending && (
          <span className="lead-mob-chip" style={{ borderColor: 'rgba(245,158,11,0.45)', background: 'rgba(245,158,11,0.14)', color: '#b45309' }}>
            ⏳ Pending Sync
          </span>
        )}
        {!isEmptyTileValue(lead.business_type) && (
          <span className="lead-mob-chip">🏷️ {lead.business_type}</span>
        )}
        {sourceLabel && (
          <span className="lead-mob-chip">{sourceLabel}</span>
        )}
        {!isEmptyTileValue(lead.lead_date) && (
          <span className="lead-mob-chip tabular-nums">📅 {lead.lead_date}</span>
        )}
        {followUpLabel && (
          <span className="lead-mob-chip lead-mob-chip-fu tabular-nums">⏰ F/U: {followUpLabel}</span>
        )}
        {locationLabel && (
          <span className="lead-mob-chip lead-mob-chip-loc">📍 {locationLabel}</span>
        )}
        {isHighPriority && (
          <span className="lead-mob-chip lead-mob-chip-hot">⚡ {lead.priority}</span>
        )}
        {!isEmptyTileValue(lead.priority) && !isHighPriority && (
          <span className="lead-mob-chip">⚡ {lead.priority}</span>
        )}
        {!isEmptyTileValue(lead.investment) && (
          <span className="lead-mob-chip tabular-nums">💰 {lead.investment}</span>
        )}
        {!isEmptyTileValue(lead.buying_timeline) && (
          <span className="lead-mob-chip">🕒 {lead.buying_timeline}</span>
        )}
        {!isEmptyTileValue(lead.requirement) && String(lead.requirement).trim().toLowerCase() !== String(lead.business_type || '').trim().toLowerCase() && (
          <span className="lead-mob-chip max-w-full truncate">🎯 {lead.requirement}</span>
        )}
      </div>

      {/* Row 4: Direct Masked Phone (+ extra count) + Assigned Owner & Field Person */}
      <div className="lead-mob-contact-row" onClick={e => e.stopPropagation()}>
        <div className="flex min-w-0 items-center gap-1.5 flex-wrap">
          {messagePhone ? (
            <MaskedPhoneDisplay phone={messagePhone} size="sm" onCall={triggerDirectCall} />
          ) : (
            <span className="text-[11.5px] text-muted">No phone</span>
          )}
          {extraPhoneCount > 0 && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="lead-mob-chip lead-mob-chip-count cursor-pointer"
              title="Tap to view all phone numbers"
            >
              +{extraPhoneCount} more
            </button>
          )}
        </div>
        <div className="flex items-center gap-1 flex-wrap max-w-full">
          <LeadMobileOwnerPill lead={lead} />
          {fieldPerson && (
            <span className="lead-mob-chip" title={`Field Person: ${fieldPerson}`}>
              🧭 {fieldPerson}
            </span>
          )}
        </div>
      </div>

      {/* Row 5: Tinted Latest Remark */}
      {tileRemark && (
        <div className="lead-mob-remark" title={tileRemark}>
          💬 {tileEmp ? <strong className="text-ink">{tileEmp}: </strong> : null}{tileRemark}
        </div>
      )}

      {/* Row 6: Crisp High-Contrast Action Bar (Edit sits next to Name above) */}
      <div className="lead-mob-actions" onClick={e => e.stopPropagation()}>
        <button
          type="button"
          disabled={!messagePhone}
          onClick={() => messagePhone && triggerDirectCall(messagePhone)}
          className="lead-mob-btn lead-mob-btn-call disabled:opacity-40"
          title="Call via CRM Softphone"
        >
          <Phone size={14} aria-hidden="true" />
          <span>Call</span>
        </button>

        <button
          type="button"
          onClick={() => setWhatsappModalLead(messagePhone ? { ...lead, phone: messagePhone } : lead)}
          className="lead-mob-btn lead-mob-btn-wa"
          title="WhatsApp"
        >
          <span>💬 WA</span>
        </button>

        <button
          type="button"
          onClick={() => openLeadProfile(lead, 'history')}
          className="lead-mob-btn"
          title="Update History & Remarks"
        >
          <History size={13} aria-hidden="true" />
          <span>History</span>
        </button>

        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(v => !v)}
          className="lead-mob-btn lead-mob-btn-details"
        >
          <span>{expanded ? 'Less' : 'Info'}</span>
          <ChevronDown size={14} aria-hidden="true" className={expanded ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
      </div>

      {/* Expandable Full Details & Reassign Dropdown */}
      {expanded && (
        <div className="lead-mob-details" onClick={e => e.stopPropagation()}>
          <div>
            <span className="lead-mob-details-label">Assigned To</span>
            <LeadAssigneeDisplayCell info={{ getValue: () => lead.assigned_to, row: { original: lead }, table }} />
          </div>

          <div className="lead-mob-details-grid">
            <div>
              <span className="lead-mob-details-label">Lead Source</span>
              <span className="font-semibold text-ink">{lead.source || '—'}</span>
            </div>
            <div>
              <span className="lead-mob-details-label">Source Name</span>
              <span className="font-semibold text-ink">{lead.source_name || '—'}</span>
            </div>
            {optionalTileFields.filter(f => f.key !== 'source_name').map(field => (
              <div key={field.key}>
                <span className="lead-mob-details-label">{field.label}</span>
                <span className={`font-semibold text-ink${field.numeric ? ' tabular-nums' : ''}`}>{field.value || '—'}</span>
              </div>
            ))}
            <div>
              <span className="lead-mob-details-label">Location</span>
              <span className="font-semibold text-ink">{[lead.city_name, lead.district_name, lead.state_name].filter(v => !isEmptyTileValue(v)).join(', ') || '—'}</span>
            </div>
            <div>
              <span className="lead-mob-details-label">Created / Entry By</span>
              <span className="font-semibold text-ink">{lead.entry_by || lead.created_by || '—'}</span>
            </div>
            {lead.pin_code && (
              <div>
                <span className="lead-mob-details-label">PIN Code</span>
                <span className="font-semibold text-ink tabular-nums">{lead.pin_code}</span>
              </div>
            )}
            {lead.our_company && (
              <div>
                <span className="lead-mob-details-label">Company / Branch</span>
                <span className="font-semibold text-ink">{formatBranchStandard(lead.our_company)}</span>
              </div>
            )}
          </div>

          <div>
            <span className="lead-mob-details-label">All Contacts</span>
            <TileContacts lead={lead} />
          </div>

          {tileRemark && (
            <div className="rounded-lg bg-canvas px-2.5 py-2 text-[12px] text-ink">
              <span className="lead-mob-details-label">Latest Remark</span>
              {tileEmp ? <strong>{tileEmp}: </strong> : null}{tileRemark}
            </div>
          )}

          <div className="lead-mob-details-secondary">
            <button
              type="button"
              onClick={() => setEmailModalLead(lead)}
              className="lead-mob-btn lead-mob-btn-email"
              title="Send Official Email"
            >
              <span>✉️ Email</span>
            </button>
            {canWrite !== false ? (
              <button
                type="button"
                onClick={() => openLeadFromTable(lead, 'edit')}
                className="lead-mob-btn"
                title="Edit Lead Profile"
              >
                <Edit2 size={14} aria-hidden="true" />
                <span>Edit Profile</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openLeadProfile(lead, 'history')}
                className="lead-mob-btn"
                title="Update History"
              >
                <History size={14} aria-hidden="true" />
                <span>Full Log</span>
              </button>
            )}
          </div>

          {isLeadFrozen ? (
            <div className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-solid border-emerald-500/30 bg-emerald-500/10 px-2 py-2 text-[12px] font-bold text-emerald-700 dark:text-emerald-300">
              🏢 Synced with Party Master (S00)
            </div>
          ) : (isLeadInS08 && !isLeadFrozen && canWrite !== false) && (
            <button
              type="button"
              onClick={() => onTransferS08()}
              className="flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-solid border-emerald-500/40 bg-emerald-500/15 px-2 text-[12px] font-bold text-emerald-700 dark:text-emerald-300"
            >
              {(isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;')))
                ? '🚀 Confirm & Transfer to Party Master (S00)'
                : '🚀 Transfer to Party Master (S00)'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const LeadAssigneeDisplayCell = React.memo(({ info }) => {
  const employeeNames = React.useContext(LeadEmployeeNamesContext);
  const identifier = info.getValue();
  const assigneeName = getLeadEmployeeDisplayName(employeeNames, info.row.original, 'assigned_to', identifier);
  return <LeadAssigneeCell info={info} assigneeName={assigneeName} teamMembers={info.table.options.meta?.teamMembers} />;
});

const LeadAssigneeCell = React.memo(({ info, assigneeName, teamMembers = info.table.options.meta?.teamMembers || [] }) => {
  const assignedToId = info.getValue();
  const lead = info.row.original;
  const userRole = info.table.options.meta?.userRole;
  const [isInteracting, setIsInteracting] = useState(false);
  const [isClaiming, setIsClaiming] = useState(false);
  const currentDisplayName = assignedToId ? assigneeName || 'Assigned' : 'Open Lead (Unassigned)';
  const moduleAccess = info.table.options.meta?.moduleAccess || {};
  const isManager = userRole === 'admin' || userRole === 'Admin' || moduleAccess?.['leads']?.is_manager === true || moduleAccess?.can_assign_leads === true;
  const meta = info.table.options.meta || {};
  const canClaimTeamLead = canClaimPrimaryTeamLead(lead, {
    user_id: meta.userId, emp_name: meta.userName, role: userRole,
    module_access: moduleAccess, can_write: meta.canWrite
  }, meta.primaryLeadAssignees || new Set());
  const claimTeamLead = () => {
    if (isClaiming || !canClaimTeamLead) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showSyncToast('Connect to the internet to claim a reporting team lead.', 'error', 4500);
      return;
    }
    setIsClaiming(true);
    React.startTransition(async () => {
      try {
        const result = await claimPrimaryReportingLead(lead.id, lead.assigned_to);
        if (!result?.success) {
          showSyncToast(result?.error || 'Could not claim this lead.', 'error', 5000);
          if (result?.conflict && typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('crm_trigger_delta_sync'));
          return;
        }
        const updated = { ...lead, ...result.lead, is_offline_pending: false,
          lead_notes: result.note ? [result.note, ...(lead.lead_notes || [])] : lead.lead_notes || [] };
        meta.updateLeadInState?.(processLeads([updated], teamMembers)[0]);
        showSyncToast('Lead claimed successfully.', 'success', 3500);
      } catch (error) {
        showSyncToast('Could not claim this lead. Check your connection and retry.', 'error', 5000);
      } finally {
        setIsClaiming(false);
      }
    });
  };
  const teamClaimButton = canClaimTeamLead ? (
    <button type="button" onClick={claimTeamLead} disabled={isClaiming}
      title="Claim this reporting team lead under your name"
      className={`border-0 rounded bg-blue-600 px-2 py-1 text-[0.75rem] font-bold text-white transition-colors hover:bg-blue-700 ${isClaiming ? 'cursor-wait opacity-65' : 'cursor-pointer opacity-100'}`}>
      {isClaiming ? 'Claiming...' : 'Claim Lead'}
    </button>
  ) : null;
  
  const updateAssignee = async (newAssignee) => {
    const supabase = createClient();
    const valToSet = newAssignee === '' ? null : newAssignee;
    const actor = info.table.options.meta?.userName || 'System';
    const newAssigneeName = newAssignee === '' ? 'Open Lead (Unassigned)' : teamMembers.find(m => m.user_id === newAssignee)?.emp_name || 'Unknown';
    const noteText = `Lead assigned to: ${newAssigneeName}`;
    const newNote = {
      id: Date.now(),
      lead_id: lead.id,
      note_text: noteText,
      created_by: actor,
      created_at: new Date().toISOString()
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('leadAssign');
      if (!check.allowed) {
        showSyncToast(check.reason, 'error', 6000);
        return;
      }
      await enqueueOfflineAction('update', 'lead', { id: lead.id, assigned_to: valToSet });
      showSyncToast(`⚡ Offline: Assigned to ${newAssigneeName}. Saved locally in Sync Center & will auto-sync!`, 'info', 4500);
      const updatedRawLead = {
        ...lead,
        assigned_to: valToSet,
        is_offline_pending: true,
        lead_notes: [newNote, ...(lead.lead_notes || [])]
      };
      const processed = processLeads([updatedRawLead], teamMembers)[0];
      if (info.table.options.meta?.updateLeadInState) {
        info.table.options.meta.updateLeadInState(processed);
      }
      return;
    }

    try {
      const { error: updateError } = await supabase.from('leads').update({ assigned_to: valToSet }).eq('id', lead.id);
      if (updateError) throw updateError;
      
      const actualActor = info.table.options.meta?.userName || actor || 'User';
      
      await supabase.from('lead_notes').insert([{ lead_id: lead.id, note_text: noteText, created_by: actualActor }]);
      try {
        await logAuditAction('Assign Lead', `Assigned lead "${lead.company || lead.name || lead.lead_ref_id || lead.id}" to ${newAssigneeName}`);
      } catch (e) {}

      showSyncToast(`✅ Saved to Supabase: Lead assigned to ${newAssigneeName}!`, 'success', 3500);

      if (valToSet) {
        notifyAssignedLead({
          leadId: lead.id,
          leadRefId: lead.lead_ref_id,
          company: lead.company,
          name: lead.name,
          phone: lead.phone,
          assignedTo: valToSet,
          assignedBy: actualActor
        }).catch(() => {});
      }

      const updatedRawLead = {
        ...lead,
        assigned_to: valToSet,
        is_offline_pending: false,
        lead_notes: [newNote, ...(lead.lead_notes || [])]
      };
      const processed = processLeads([updatedRawLead], teamMembers)[0];
      if (info.table.options.meta?.updateLeadInState) {
        info.table.options.meta.updateLeadInState(processed);
      }
    } catch (netErr) {
      console.warn('Network updateAssignee failed, fallback to offline:', netErr);
      const check = canPerformOfflineAction('leadAssign');
      if (!check.allowed) {
        showSyncToast(check.reason, 'error', 6000);
        return;
      }
      await enqueueOfflineAction('update', 'lead', { id: lead.id, assigned_to: valToSet });
      showSyncToast(`⚠️ Cloud save failed (${netErr?.message || 'Network issue'}). Saved in Offline Sync Center & auto-syncing!`, 'warning', 6000);
      const updatedRawLead = {
        ...lead,
        assigned_to: valToSet,
        is_offline_pending: true,
        lead_notes: [newNote, ...(lead.lead_notes || [])]
      };
      const processed = processLeads([updatedRawLead], teamMembers)[0];
      if (info.table.options.meta?.updateLeadInState) {
        info.table.options.meta.updateLeadInState(processed);
      }
    }
  };

  if (!isManager) {
    if (!assignedToId) {
      if (meta.canWrite === false) {
        return <span className="text-[0.82rem] text-muted">Open Lead (Unassigned)</span>;
      }
      return (
        <button 
          onClick={() => updateAssignee(info.table.options.meta?.userId)}
          className="cursor-pointer rounded border-0 bg-blue-600 px-2 py-1 text-[0.75rem] font-bold text-white transition-colors hover:bg-blue-700"
        >
          Claim Lead
        </button>
      );
    }
    return <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[0.85rem] font-semibold text-ink">{currentDisplayName}</span>
      {teamClaimButton}
    </div>;
  }

  const availableMembers = isInteracting ? teamMembers.filter(member => {
    if (!member.emp_name) return false;
    if (member.user_id === assignedToId) return true;
    const status = String(member.emp_status || member.status || 'Active').toLowerCase().trim();
    return !['inactive', 'terminated', 'resigned', 'trash', 'draft'].includes(status) &&
      member.is_approved !== false && member.role !== 'customer';
  }) : [];
  const keepCurrentOption = assignedToId && !availableMembers.some(member => member.user_id === assignedToId);

  return (
    <div className="flex flex-col gap-1.5">
    {teamClaimButton}
    <select 
      value={assignedToId || ''} 
      onFocus={() => setIsInteracting(true)}
      onMouseEnter={() => setIsInteracting(true)}
      onChange={(e) => updateAssignee(e.target.value)}
      title={currentDisplayName}
      className="w-full min-w-[165px] max-w-full cursor-pointer rounded-md border border-solid border-line bg-surface px-2 py-1.5 text-[0.82rem] text-ink outline-none transition-colors hover:border-line-strong focus:border-accent"
    >
      {!isInteracting ? (
        <option value={assignedToId || ''}>
          {currentDisplayName}
        </option>
      ) : (
        <>
          <option value="">Open Lead (Unassigned)</option>
          {keepCurrentOption && <option value={assignedToId} disabled>{currentDisplayName}</option>}
          {availableMembers.map(member => (
            <option key={member.user_id} value={member.user_id}>
              {member.emp_name}
            </option>
          ))}
        </>
      )}
    </select>
    </div>
  );
});

const FieldPersonAssignCell = React.memo(({ info }) => {
  const lead = info.row.original;
  const hydrated = info.table.options.meta?.fieldAssignMap?.[lead.id] || null;
  const fieldPerson = hydrated?.field_person_name || lead.field_person_name || lead.field_person || null;
  const visitMode = hydrated?.field_connectivity_mode || lead.field_connectivity_mode || lead.connectivity_mode || null;
  const taskCode = hydrated?.field_task_code || lead.field_task_code || null;
  const taskStatus = String(hydrated?.field_task_status || lead.field_task_status || '').toUpperCase();
  const isFlagged = Boolean(hydrated ? hydrated.is_geofence_flagged : lead.is_geofence_flagged);
  const totalTasksCount = Number(hydrated?.field_tasks_count ?? lead.field_tasks_count ?? 0);
  const activeTasksCount = Number(hydrated?.field_active_tasks_count ?? lead.field_active_tasks_count ?? 0);

  const onOpenHistory = () => {
    info.table.options.meta?.onOpenProfile(lead, 'history');
  };

  if (!fieldPerson && !visitMode && !taskCode) {
    return (
      <button
        type="button"
        onClick={onOpenHistory}
        className="cursor-pointer rounded border border-dashed border-line-strong bg-transparent px-2 py-0.5 text-[0.74rem] text-muted transition-colors hover:border-accent hover:text-accent"
        title="Assign Field Person in Update History"
      >
        + Assign Field
      </button>
    );
  }

  let statusBadge = { badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', label: '⏳ Scheduled' };
  if (isFlagged) {
    statusBadge = { badgeClass: 'bg-red-500/15 text-red-700 dark:text-red-300', label: '🚨 Fake / Flagged' };
  } else if (visitMode === 'PHYSICAL_VISIT' || visitMode === 'Physical') {
    statusBadge = { badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', label: '🟢 Physical Visit' };
  } else if (visitMode === 'TELEPHONIC_CALL' || visitMode === 'Telephonic') {
    statusBadge = { badgeClass: 'bg-blue-500/15 text-blue-700 dark:text-blue-300', label: '🔵 Telephonic' };
  } else if (visitMode === 'WHATSAPP_CHAT' || visitMode === 'WhatsApp') {
    statusBadge = { badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', label: '💬 WhatsApp' };
  } else if (taskStatus === 'IN_PROGRESS') {
    statusBadge = { badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300', label: '🚗 In Progress' };
  } else if (taskStatus === 'COMPLETED') {
    statusBadge = { badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300', label: '✅ Completed' };
  } else if (taskStatus === 'CANCELLED') {
    statusBadge = { badgeClass: 'bg-red-500/15 text-red-700 dark:text-red-300', label: '❌ Cancelled' };
  }

  return (
    <div
      onClick={onOpenHistory}
      title={taskCode ? `Task ${taskCode} • Click to view or assign field visit` : 'Click to view or assign field visit'}
      className="flex cursor-pointer flex-col items-start gap-[3px]"
    >
      <span className="text-[0.8rem] font-semibold text-ink">
        {fieldPerson || 'Field Person'}
      </span>
      <div className="flex flex-wrap items-center gap-1">
        <span className={`rounded px-1.5 py-0.5 text-[0.68rem] font-bold ${statusBadge.badgeClass}`}>
          {statusBadge.label}
        </span>
        {taskCode && (() => {
          const isSelfChk = String(taskCode).toUpperCase().startsWith('CHK-');
          return (
            <span
              title={isSelfChk ? 'Self Check-In Visit ID' : 'Assigned Field Task ID'}
              className={`rounded border border-solid px-1.5 py-0.5 font-mono text-[0.67rem] font-bold tabular-nums ${
                isSelfChk
                  ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-blue-500/30 bg-blue-500/15 text-blue-700 dark:text-blue-300'
              }`}
            >
              {isSelfChk ? `🏃 ${taskCode}` : taskCode}
            </span>
          );
        })()}
        {totalTasksCount > 1 && (
          <span
            title={`${totalTasksCount} field tasks assigned (${activeTasksCount} active). Click to view all tasks in history.`}
            className="rounded-full border border-solid border-sky-500/30 bg-sky-500/15 px-1.5 py-0.5 text-[0.66rem] font-bold text-sky-700 tabular-nums dark:text-sky-300"
          >
            +{totalTasksCount - 1} ({totalTasksCount} tasks)
          </span>
        )}
      </div>
    </div>
  );
});
FieldPersonAssignCell.displayName = 'FieldPersonAssignCell';

const LeadStatusCell = React.memo(({ info }) => {
  const status = info.getValue() || 'New';
  const lead = info.row.original;
  const teamMembers = info.table.options.meta?.teamMembers || [];
  const [isInteracting, setIsInteracting] = useState(false);
  
  const updateStatus = async (newStatus) => {
    const supabase = createClient();
    const userRole = info.table.options.meta?.userRole;
    const moduleAccess = info.table.options.meta?.moduleAccess || {};
    const leadsAccess = moduleAccess?.leads || {};
    


    const cleanOldStatus = (!status || status === 'None' || status === 'null' || status.toLowerCase() === 'new' || status.toLowerCase() === 'pending') 
      ? '01 - New Stage' 
      : status;
    const oldStatus = cleanOldStatus;
    let updates = { status: newStatus };
    let noteText = `Status changed from ${oldStatus} to ${newStatus}`;

    // Preserve the owner for the primary's team view until the primary claims it.
    if (userRole !== 'admin' && userRole !== 'Admin' && !leadsAccess.is_manager) {
      if (!getLeadStageAccess({ role: userRole, module_access: moduleAccess }, newStatus).view) {
        const primary = getPrimaryLeadHandoff(lead, newStatus, teamMembers);
        if (primary) {
          noteText += ` (Handed off to Primary Reporting Person: ${primary.emp_name || primary.email}; pending claim)`;
        } else {
          updates.assigned_to = null;
          noteText += ` (Auto-released to Pool)`;
        }
      }
    }
    const nowIso = new Date().toISOString();
    const newNote = {
      id: `local_note_${Date.now()}`,
      lead_id: lead.id,
      note_text: noteText,
      created_by: info.table.options.meta?.userName || 'System',
      created_at: nowIso
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('leadStatusUpdate');
      if (!check.allowed) {
        showSyncToast(check.reason, 'error', 6000);
        return;
      }
      await enqueueOfflineAction('update', 'lead', { ...updates, id: lead.id, updated_at: nowIso, last_timestamp: nowIso, latest_remark: noteText, noteText });
      showSyncToast(`⚡ Offline: Stage updated to ${newStatus}. Saved locally in Sync Center & will auto-sync!`, 'info', 4500);
      const updatedRawLead = {
        ...lead,
        ...updates,
        updated_at: nowIso,
        last_timestamp: nowIso,
        latest_remark: noteText,
        is_offline_pending: true,
        lead_notes: [newNote, ...(lead.lead_notes || [])]
      };
      const processed = processLeads([updatedRawLead], teamMembers)[0];
      if (info.table.options.meta?.updateLeadInState) {
        info.table.options.meta.updateLeadInState(processed);
      }
      return;
    }

    try {
      const { error: updateError } = await supabase.from('leads').update(updates).eq('id', lead.id);
      if (updateError) throw updateError;
      
      const actor = info.table.options.meta?.userName || 'System';
      const { data: insertedNote, error: noteError } = await supabase.from('lead_notes').insert([{ lead_id: lead.id, note_text: noteText, created_by: actor }]).select().single();
      if (noteError) {
        console.error("Error creating status note:", noteError.message);
      }

      try {
        await logAuditAction('Stage Changed', `Changed status/stage of lead "${lead.company || lead.name || lead.lead_ref_id || lead.id}" to "${newStatus}"`);
      } catch (e) {
        console.error('Audit Log failed', e);
      }

      showSyncToast(`✅ Saved to Supabase: Stage updated to ${newStatus}!`, 'success', 3500);
      
      const updatedRawLead = {
        ...lead,
        ...updates,
        updated_at: nowIso,
        last_timestamp: nowIso,
        latest_remark: noteText,
        is_offline_pending: false,
        lead_notes: [insertedNote || newNote, ...(lead.lead_notes || [])]
      };
      const processed = processLeads([updatedRawLead], teamMembers)[0];
      if (info.table.options.meta?.updateLeadInState) {
        info.table.options.meta.updateLeadInState(processed);
      }
      
      // Automatic Transfer to Party Master S00 when status is "Transfer to Party Master"
      const isTransferStatus = (newStatus || '').toLowerCase().includes('transfer to party master') || 
                               (newStatus || '').toLowerCase().includes('party master');
      if (isTransferStatus) {
        try {
          const currentUserId = info.table.options.meta?.userId || null;
          const transferRes = await sendLeadToParty(lead.id, currentUserId);
          if (transferRes?.success) {
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('party_transferred_updated'));
            }
          }
        } catch (transErr) {
          console.warn("Automatic transfer to party master notice:", transErr.message || transErr);
        }
      }
      
      // Trigger WhatsApp and Email automations (non-blocking)
      triggerWhatsappAutomationForStage(lead.id, newStatus).then(res => {
        if (!res.success) {
          console.warn("WhatsApp automation not triggered:", res.message || res.error);
        }
      }).catch(err => {
        console.error("WhatsApp trigger error:", err);
      });
      triggerEmailAutomationForStage(lead.id, newStatus).catch(() => {});
    } catch (netErr) {
      console.warn('Network stage update failed, fallback to offline:', netErr);
      const check = canPerformOfflineAction('leadStatusUpdate');
      if (!check.allowed) {
        showSyncToast(check.reason, 'error', 6000);
        return;
      }
      await enqueueOfflineAction('update', 'lead', { ...updates, id: lead.id, updated_at: nowIso, last_timestamp: nowIso, latest_remark: noteText, noteText });
      showSyncToast(`⚠️ Cloud save failed (${netErr?.message || 'Network issue'}). Saved in Offline Sync Center & auto-syncing!`, 'warning', 6000);
      const updatedRawLead = {
        ...lead,
        ...updates,
        is_offline_pending: true,
        lead_notes: [newNote, ...(lead.lead_notes || [])]
      };
      const processed = processLeads([updatedRawLead], teamMembers)[0];
      if (info.table.options.meta?.updateLeadInState) {
        info.table.options.meta.updateLeadInState(processed);
      }
    }
  };

  const cleanClass = status.toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const leadStagePrefix = status.includes(';') ? status.split(';')[0] + ';' : '1;';
  const activeFilters = info.table.getColumn('status')?.getFilterValue();
  const isAllLeads = !activeFilters || activeFilters.length === 0;
  const stages = info.table.options.meta?.stages || [];

  const isLeadInS08 = Boolean(status && (status.startsWith('8;') || status.startsWith('08') || status.toLowerCase().includes('transfer to party')));
  const isLeadPendingTransfer = Boolean(isLeadInS08 && status.toLowerCase().includes('pending'));
  const isLeadFrozen = Boolean(isLeadInS08 && !isLeadPendingTransfer);

  if (isLeadFrozen) {
    return (
      <div
        className="inline-flex cursor-not-allowed items-center gap-1.5 whitespace-nowrap rounded-full border border-solid border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-[0.78rem] font-bold text-emerald-700 dark:text-emerald-300"
        title="Sales stage is locked because this lead is transferred to Party Master. Profile details remain editable."
      >
        <span>🔒</span>
        <span>{status.includes('>') ? status.split('>').pop() : 'Transferred to Party Master'}</span>
      </div>
    );
  }

  return (
    <div
      className="inline-block max-w-full cursor-default truncate rounded-full border border-solid border-black/10 px-2.5 py-1 text-[0.8rem] font-semibold dark:border-white/15"
      style={{
        backgroundColor: `var(--status-${cleanClass}-bg, #e2e8f0)`,
        color: `var(--status-${cleanClass}-text, #334155)`
      }}
      title={status}
    >
      {status}
    </div>
  );
});

// Direct CRM Softphone Call Trigger Helper
export const triggerDirectCall = (rawNumber) => {
  if (typeof window === 'undefined') return;
  const clean = normalizeIndianPhoneNumber(rawNumber);
  if (!clean) return;

  if (typeof window.__crm_direct_call === 'function') {
    window.__crm_direct_call(clean, { source: 'lead-data' });
  } else {
    showSyncToast('Softphone unavailable. Check your calling access and connection.', 'warning', 4500);
  }
};

function LeadPhoneList({ entries, group }) {
  const [expanded, setExpanded] = useState(false);
  if (!entries.length) return null;
  const more = entries.length - 1;
  return (
    <div role="group" aria-label={group} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 whitespace-normal">
      {(expanded ? entries : entries.slice(0, 1)).map(({ phone, label, sharedWith }) => (
        <div key={phone} role="group" aria-label={label} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className="break-words text-[0.73rem] font-semibold [overflow-wrap:anywhere]">{label}</span>
          {sharedWith
            ? <span className="text-[0.73rem] text-muted tabular-nums">xxxxxx{phone.slice(-4)} · Same as {sharedWith}</span>
            : <MaskedPhoneDisplay phone={phone} size="sm" onCall={triggerDirectCall}
                style={{ maxWidth: '100%', flexWrap: 'wrap', whiteSpace: 'normal', overflowWrap: 'anywhere' }} />}
        </div>
      ))}
      {more > 0 && (
        <button type="button" aria-expanded={expanded}
          onClick={event => { event.stopPropagation(); setExpanded(value => !value); }}
          className="inline-flex cursor-pointer items-center justify-self-start gap-0.5 border-0 bg-transparent p-0 py-0.5 text-[0.72rem] font-semibold text-accent hover:underline">
          {expanded ? 'Show less' : '+' + more + (more === 1 ? ' More Number' : ' More Numbers')}
          <ChevronDown size={13} aria-hidden="true" className={expanded ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
      )}
    </div>
  );
}

function AioPhoneCell({ info }) {
  const lead = info.row.original;
  const phones = useMemo(() => leadPhones(lead), [lead]);
  const business = info.column.id === 'business_contact_aio';
  const entries = business ? phones.business : phones.people;
  return entries.length
    ? <LeadPhoneList key={lead.id} entries={entries} group={business ? 'Business numbers' : 'Contact numbers'} />
    : <span className="text-muted">-</span>;
}

function TileContacts({ lead }) {
  const { business, people, namesOnly } = useMemo(() => leadPhones(lead), [lead]);
  if (!business.length && !people.length && !namesOnly.length) return null;
  return (
    <div className="grid min-w-0 gap-2">
      <LeadPhoneList group="Business numbers" entries={business} />
      <LeadPhoneList group="Contact numbers" entries={people} />
      {namesOnly.map(label => <span key={label} className="text-[0.78rem] [overflow-wrap:anywhere]">{label}</span>)}
    </div>
  );
}

// Reusable Cell for Our Company / Branch column with standardized UID and Branch Name
const LeadCompanyCell = ({ info }) => {
  const rawValue = info.getValue();
  if (!rawValue) return <span className="text-muted">-</span>;
  const formatted = formatBranchStandard(rawValue);
  const tooltip = formatBranchTooltip(rawValue) || formatted;
  return (
    <span 
      title={tooltip} 
      className="block whitespace-normal break-words text-[0.8rem] leading-[1.3] font-semibold text-ink [overflow-wrap:anywhere]"
    >
      {formatted}
    </span>
  );
};

const IST_WORK_SESSION_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true
});

const IST_DATE_KEY_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

const IST_DATETIME_DISPLAY_FMT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});

const formatWorkSessionIST = (iso) => {
  if (!iso) return '—';
  try {
    return IST_WORK_SESSION_FMT.format(new Date(iso));
  } catch {
    return String(iso);
  }
};

const formatWorkDurationShort = (totalSec) => {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  if (sec < 60) return `${sec}s`;
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${mins}m ${rem}s`;
};

const formatFollowUpDuration = (totalMinutes, { full = false } = {}) => {
  const num = Number(totalMinutes);
  if (!Number.isFinite(num) || num <= 0) return '';
  let rem = Math.round(num);
  const months = Math.floor(rem / 43200);
  rem %= 43200;
  const days = Math.floor(rem / 1440);
  rem %= 1440;
  const hours = Math.floor(rem / 60);
  const mins = rem % 60;

  const parts = [];
  if (months > 0) parts.push(`${months} ${months === 1 ? 'month' : 'months'}`);
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  if (hours > 0) parts.push(`${hours} ${hours === 1 ? 'hr' : 'hrs'}`);
  if (mins > 0) parts.push(`${mins} min`);
  if (parts.length === 0) return '0 min';
  return full ? parts.join(' ') : parts.slice(0, 2).join(' ');
};

const formatISTDateKey = (iso) => {
  if (!iso) return '';
  try {
    return IST_DATE_KEY_FMT.format(new Date(iso));
  } catch {
    return '';
  }
};

const formatISTDateTimeDisplay = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val);
  try {
    const parts = IST_DATETIME_DISPLAY_FMT.formatToParts(d);
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const hh = map.hour === '24' ? '00' : map.hour;
    return `${map.day}/${map.month}/${map.year} ${hh}:${map.minute}`;
  } catch {
    return '';
  }
};

const formatWhatsAppPhone = (raw) => {
  if (!raw) return '';
  const firstToken = String(raw).split(/[,;|/\r\n]+/)[0] || '';
  const digits = firstToken.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
};

const escapeCsvValue = (val) => {
  if (val === null || val === undefined) return '""';
  const cleaned = String(val).replace(/\r?\n/g, ' ').replace(/"/g, '""');
  return `"${cleaned}"`;
};

const getLeadStageDays = (lead) => {
  const ref = lead?.last_timestamp || lead?.updated_at || lead?.created_at;
  if (!ref) return null;
  const ms = Date.parse(ref);
  if (!Number.isFinite(ms)) return null;
  return Math.max(0, Math.floor((Date.now() - ms) / 86400000));
};

const LEGACY_S07_STATUS_REGEX = /converted|order received|closed|won|lost/i;

const isLeadClosedForFollowUp = (status) => {
  const s = String(status || '');
  return s.startsWith('8;') || s.startsWith('08') || s.toLowerCase().includes('transfer to party') ||
    (s.startsWith('7;') && !/hold|call not connected|no response|reschedule/i.test(s)) ||
    (!/^[1-8];/.test(s) && /won|lost|converted|closed/i.test(s));
};

const getISTDayWindow = (nowMs = Date.now()) => {
  const todayIst = formatISTDateKey(new Date(nowMs).toISOString());
  const startMs = Date.parse(`${todayIst}T00:00:00+05:30`);
  const safeStart = Number.isFinite(startMs) ? startMs : nowMs - 86400000;
  const todayEndMs = safeStart + 86400000;
  return {
    nowMs,
    todayIst,
    yesterdayStartMs: safeStart - 86400000,
    todayStartMs: safeStart,
    todayEndMs,
    tomorrowEndMs: todayEndMs + 86400000
  };
};

const isLeadCreatedTodayIST = (lead, ctx) => {
  if (lead?.created_at) {
    const ts = Date.parse(lead.created_at);
    if (Number.isFinite(ts)) return ts >= ctx.todayStartMs && ts < ctx.todayEndMs;
  }
  if (lead?.lead_date) {
    const dStr = String(lead.lead_date).trim().slice(0, 10);
    return dStr === ctx.todayIst;
  }
  return false;
};

const isLeadUpdatedTodayIST = (lead, ctx) => {
  const uVal = lead?.updated_at;
  if (!uVal) return false;
  const ts = Date.parse(uVal);
  return Number.isFinite(ts) && ts >= ctx.todayStartMs && ts < ctx.todayEndMs;
};

const isLeadUpdatedYesterdayIST = (lead, ctx) => {
  const uVal = lead?.updated_at;
  if (!uVal) return false;
  const ts = Date.parse(uVal);
  return Number.isFinite(ts) && ts >= ctx.yesterdayStartMs && ts < ctx.todayStartMs;
};

const matchesQuickFilter = (lead, filterId, ctx) => {
  if (!filterId || filterId === 'all') return true;
  const st = String(lead.status || '');
  const stLower = st.toLowerCase();
  const fVal = lead.next_follow_up_date || lead.follow_up_date;
  const closed = isLeadClosedForFollowUp(st);

  if (filterId === 'overdue') {
    if (closed || !fVal) return false;
    const ts = Date.parse(fVal);
    return Number.isFinite(ts) && ts < ctx.nowMs;
  }
  if (filterId === 'today') {
    if (closed || !fVal) return false;
    const ts = Date.parse(fVal);
    return Number.isFinite(ts) && ts >= ctx.todayStartMs && ts < ctx.todayEndMs;
  }
  if (filterId === 'tomorrow') {
    if (closed || !fVal) return false;
    const ts = Date.parse(fVal);
    return Number.isFinite(ts) && ts >= ctx.todayEndMs && ts < ctx.tomorrowEndMs;
  }
  if (filterId === 'stuck_7d') {
    if (closed) return false;
    const ref = lead?.last_timestamp || lead?.updated_at || lead?.created_at;
    if (!ref) return false;
    const ms = Date.parse(ref);
    return Number.isFinite(ms) && Math.floor((ctx.nowMs - ms) / 86400000) >= 7;
  }
  if (filterId === 'updated_today') return isLeadUpdatedTodayIST(lead, ctx);
  if (filterId === 'updated_yesterday') return isLeadUpdatedYesterdayIST(lead, ctx);
  if (filterId === 'added_today') return isLeadCreatedTodayIST(lead, ctx);
  if (filterId === 'unassigned') return !lead.assigned_to;
  if (filterId === 's08_pending') return stLower.includes('pending');
  if (filterId === 's08_frozen') return !stLower.includes('pending');
  if (filterId === 's07_won') return /\bwon\b|converted/i.test(st);
  if (filterId === 's07_lost') return /\blost\b|duplicate/i.test(st);
  if (filterId === 's07_hold') return /\bhold\b/i.test(st);
  return true;
};

const WORK_DURATION_BUCKETS = [
  'No Work Time',
  '< 1 min',
  '1 - 5 min',
  '5 - 15 min',
  '15 - 30 min',
  '30+ min'
];

const getWorkDurationBucket = (summary) => {
  if (!summary || !summary.sessionCount || !summary.totalSeconds) return 'No Work Time';
  const sec = Number(summary.totalSeconds) || 0;
  if (sec < 60) return '< 1 min';
  if (sec < 300) return '1 - 5 min';
  if (sec < 900) return '5 - 15 min';
  if (sec < 1800) return '15 - 30 min';
  return '30+ min';
};

const columns = [
  {
    id: 'edit',
    header: 'Actions',
    size: 88,
    minSize: 52,
    maxSize: 130,
    enableSorting: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    cell: info => {
      const lead = info.row.original;
      const canEdit = info.table.options.meta?.canWrite !== false;
      return (
        <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5">
          {canEdit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                info.table.options.meta?.onOpenProfile(lead, 'edit');
              }}
              className="inline-flex cursor-pointer items-center justify-center rounded-md border border-solid border-line bg-transparent p-[0.28rem] text-accent transition-colors hover:border-accent hover:bg-accent/10"
              title="Open Lead Profile (Edit) — or Shift + Double-click row"
              aria-label="Open Lead Profile"
            >
              <Edit2 size={15} />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              info.table.options.meta?.onOpenProfile(lead, 'history');
            }}
            className="inline-flex cursor-pointer items-center justify-center rounded-md border border-solid border-line bg-transparent p-[0.28rem] text-muted transition-colors hover:border-line-strong hover:bg-raised hover:text-ink"
            title="Open Update History — or Double-click row"
            aria-label="Open Update History"
          >
            <History size={15} />
          </button>
        </div>
      );
    }
  },
  {
    accessorKey: 'lead_ref_id',
    header: 'Lead ID',
    size: 130,
    minSize: 70,
    maxSize: 250,
    cell: info => {
      const val = info.getValue();
      return (
        <span
          title={val ? String(val) : undefined}
          className="block whitespace-normal break-all font-mono text-[0.85rem] leading-[1.25] font-semibold text-muted tabular-nums [overflow-wrap:anywhere]"
        >
          {val}
        </span>
      );
    }
  },
  {
    accessorKey: 'lead_date',
    header: 'Lead Date',
    size: 120,
    minSize: 80,
    maxSize: 250,
    cell: info => {
      const val = info.getValue();
      if (!val) return '';
      try {
        const parts = val.split('-');
        if (parts.length === 3) {
          const pad = (n) => String(n).padStart(2, '0');
          return `${parts[0]}-${pad(parts[1])}-${pad(parts[2])}`; // YYYY-MM-DD
        }
      } catch (e) {}
      return val;
    }
  },
  { accessorKey: 'source', header: 'Lead Source', size: 130, minSize: 80, maxSize: 300 },
  { accessorKey: 'source_name', header: 'Source Name', size: 130, minSize: 80, maxSize: 300 },
  { accessorKey: 'entry_by', header: 'Lead Entry By', size: 140, minSize: 80, maxSize: 300, cell: info => <LeadEmployeeNameCell info={info} /> },
  { accessorKey: 'created_by', header: 'Lead Created By', size: 140, minSize: 80, maxSize: 300, cell: info => <LeadEmployeeNameCell info={info} /> },
  {
    accessorKey: 'assigned_to',
    header: 'Assigned To',
    size: 220,
    minSize: 180,
    maxSize: 450,
    cell: info => <LeadAssigneeDisplayCell info={info} />
  },
  {
    id: 'field_person_assign',
    header: 'Field Person Assign',
    size: 170,
    minSize: 130,
    maxSize: 320,
    accessorFn: row => row.field_person_name || row.field_person || '',
    enableColumnFilter: true,
    cell: info => <FieldPersonAssignCell info={info} />
  },
  { accessorKey: 'business_type', header: 'Business Type', size: 140, minSize: 80, maxSize: 300 },
  { accessorKey: 'company', header: 'Business Name', size: 210, minSize: 100, maxSize: 500 },
  { accessorKey: 'business_gst', header: 'Business GST', size: 155, minSize: 100, maxSize: 260, cell: info => <span className="font-mono text-[0.8rem] tabular-nums">{info.getValue() || ''}</span> },
  { 
    id: 'business_contact_aio',
    header: 'Business Contact in AIO',
    size: 180,
    minSize: 100,
    maxSize: 400,
    accessorFn: row => phoneColumnValue(row, 'business_contact_aio'),
    cell: info => <AioPhoneCell info={info} />
  },
  { 
    id: 'business_email_aio',
    header: 'Business Mail in AIO',
    size: 180,
    minSize: 100,
    maxSize: 400,
    accessorFn: row => [row.business_email_1, row.business_email_2, row.business_alt_email_1, row.business_alt_email_2].filter(Boolean).join(', ')
  },
  { 
    id: 'cp_name_aio',
    header: 'CP Name in AIO',
    size: 160,
    minSize: 90,
    maxSize: 400,
    accessorFn: row => [contactName(row, 1), row.cp2_name, row.cp3_name].filter(Boolean).join(', ')
  },
  { 
    id: 'cp_mobile_aio',
    header: 'CP Mobile in AIO',
    size: 180,
    minSize: 100,
    maxSize: 400,
    accessorFn: row => phoneColumnValue(row, 'cp_mobile_aio'),
    cell: info => <AioPhoneCell info={info} />
  },
  { 
    id: 'cp_email_aio',
    header: 'CP Mail in AIO',
    size: 180,
    minSize: 100,
    maxSize: 400,
    accessorFn: row => [row.email, row.cp1_email_2, row.cp2_email_1, row.cp2_email_2, row.cp3_email_1, row.cp3_email_2].filter(Boolean).join(', ')
  },
  { 
    accessorKey: 'our_company', 
    header: 'Our Company', 
    size: 260, 
    minSize: 90, 
    maxSize: 450,
    cell: info => <LeadCompanyCell info={info} />
  },
  { accessorKey: 'state_name', header: 'State Name', size: 130, minSize: 80, maxSize: 300 },
  { accessorKey: 'district_name', header: 'District Name', size: 130, minSize: 80, maxSize: 300 },
  { accessorKey: 'pin_code', header: 'PIN Code', size: 100, minSize: 70, maxSize: 200 },
  { accessorKey: 'city_name', header: 'Location Name', size: 130, minSize: 80, maxSize: 300 },
  { accessorKey: 'tehsil_name', header: 'Tehsil Name', size: 130, minSize: 80, maxSize: 300 },
  { accessorKey: 'block_name', header: 'Block Name', size: 130, minSize: 80, maxSize: 300 },
  { accessorKey: 'priority', header: 'Lead Priority Type', size: 150, minSize: 90, maxSize: 350 },
  { accessorKey: 'address', header: 'Full Address', size: 240, minSize: 120, maxSize: 600 },
  { accessorKey: 'requirement', header: 'Requirement', size: 220, minSize: 100, maxSize: 600 },
  { accessorKey: 'investment', header: 'Investment', size: 140, minSize: 80, maxSize: 350 },
  { accessorKey: 'buying_timeline', header: 'Buying Timeline', size: 140, minSize: 80, maxSize: 350 },
  {
    accessorKey: 'client_status',
    header: 'Client Status',
    size: 125,
    minSize: 90,
    maxSize: 220,
    accessorFn: row => row.client_status || row.clientStatus || '',
    cell: info => {
      const val = String(info.getValue() || '').trim();
      if (!val || val === 'None') return <span className="text-[0.78rem] text-muted">—</span>;
      const lower = val.toLowerCase();
      const badgeClass = lower === 'hot'
        ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
        : lower === 'warm'
          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
          : lower === 'cold'
            ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
            : lower === 'active'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
              : 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30';
      return (
        <span className={`whitespace-nowrap rounded-full border border-solid px-2 py-0.5 text-[0.76rem] font-bold ${badgeClass}`}>
          {val}
        </span>
      );
    }
  },
  {
    accessorKey: 'status',
    header: 'Lead Status',
    size: 240,
    minSize: 120,
    maxSize: 500,
    cell: info => <LeadStatusCell info={info} />
  },
  {
    id: 'stage_aging',
    header: 'Days in Stage',
    size: 110,
    minSize: 85,
    maxSize: 160,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    accessorFn: row => getLeadStageDays(row) ?? -1,
    cell: info => {
      const days = info.getValue();
      if (days < 0) return <span className="text-[0.76rem] text-muted">—</span>;
      const closed = isLeadClosedForFollowUp(info.row.original?.status);
      const isStale = !closed && days >= 7;
      const isWarn = !closed && days >= 3 && days < 7;
      return (
        <span
          className={`whitespace-nowrap rounded-full border border-solid px-2 py-0.5 text-[0.74rem] font-bold tabular-nums ${
            isStale
              ? 'border-red-500/30 bg-red-500/15 text-red-700 dark:text-red-300'
              : isWarn
                ? 'border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                : 'border-transparent bg-slate-500/15 text-muted'
          }`}
          title={`${days} day(s) since last update`}
        >
          {days}d
        </span>
      );
    }
  },
  {
    id: 'whatsapp',
    header: 'Message Sender',
    size: 135,
    minSize: 105,
    maxSize: 220,
    enableSorting: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    cell: info => {
      const lead = info.row.original;
      const phone = lead.phone || lead.business_contact_1;
      const waPhone = formatWhatsAppPhone(phone);
      return (
        <div className="flex items-center gap-2">
          {waPhone && (
            <a href={`https://wa.me/${waPhone}`} target="_blank" rel="noreferrer" title={`Personal WhatsApp (+${waPhone})`} className="inline-flex h-7 w-7 items-center justify-center rounded bg-[#25D366] text-[10px] font-bold text-white no-underline transition-opacity hover:opacity-90">
              WA
            </a>
          )}
          <button 
            onClick={() => info.table.options.meta?.onOpenWhatsapp(lead)}
            title="Send Official Message"
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border-0 bg-accent text-[10px] font-bold text-white transition-opacity hover:opacity-90"
          >
            API
          </button>
          <button 
            type="button"
            onClick={() => info.table.options.meta?.onOpenEmail(lead)}
            title="Send Official Email"
            className="inline-flex h-7 w-8 cursor-pointer items-center justify-center rounded border-0 bg-sky-600 text-[10px] font-bold text-white transition-colors hover:bg-sky-700"
          >
            MAIL
          </button>
        </div>
      );
    }
  },
  {
    id: 'remarks_reschedule',
    header: 'Remarks and Reschedule',
    size: 150,
    minSize: 90,
    maxSize: 300,
    enableSorting: false,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    cell: info => {
      const lead = info.row.original;
      const isLeadInS08 = Boolean(lead.status && (lead.status.startsWith('8;') || lead.status.startsWith('08') || lead.status.toLowerCase().includes('transfer to party')));
      const isLeadPendingTransfer = Boolean(isLeadInS08 && lead.status.toLowerCase().includes('pending'));
      const isLeadFrozen = Boolean(isLeadInS08 && !isLeadPendingTransfer);
      const canEdit = info.table.options.meta?.canWrite !== false;

      return (
        <div className="flex flex-wrap items-center gap-1.5">
          <button onClick={() => info.table.options.meta?.onOpenProfile(lead, 'history')} className="cursor-pointer rounded-md border border-solid border-line bg-surface px-2 py-1 text-[0.75rem] font-medium text-muted transition-colors hover:border-line-strong hover:bg-raised hover:text-ink">
            Update History
          </button>
          {isLeadFrozen ? (
            <span 
              className="inline-flex items-center gap-1 rounded border border-solid border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 text-[0.72rem] font-bold text-emerald-700 dark:text-emerald-300"
              title="Transferred to Party Master (S00) - Locked"
            >
              🔒 S00 Transferred
            </span>
          ) : (isLeadInS08 && canEdit) && (
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                const ok = await crmConfirm(`Kya aap "${lead.company || lead.name}" ko Party Master (S00) me confirm & transfer karna chahte hain?\n\nConfirm hone ke baad Party Master S00 me draft ban jayega aur lead freeze (locked) ho jayegi.`);
                if (!ok) return;
                try {
                  const currentUserId = info.table.options.meta?.userId || null;
                  const res = await sendLeadToParty(lead.id, currentUserId);
                  if (res && res.success) {
                    if (typeof window !== 'undefined') {
                      window.dispatchEvent(new CustomEvent('party_transferred_updated'));
                    }
                    const updatedStatus = res.newStatus || '8;02>Transfer to Party>Transferred to Party Master';
                    if (info.table?.options?.meta?.updateLeadInState) {
                      info.table.options.meta.updateLeadInState({ 
                        ...lead, 
                        status: updatedStatus 
                      });
                    }
                    alert(`Lead successfully confirmed & transferred to Party Master (S00) with Code: ${res.partyCode || 'PTY'}! It is now locked.`);
                  }
                } catch (err) {
                  alert(err?.message || 'Failed to transfer lead to Party Master');
                }
              }}
              title="Transfer this won lead to Party Master (S00)"
              className="cursor-pointer whitespace-nowrap rounded border border-solid border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[0.73rem] font-bold text-emerald-700 transition-colors hover:bg-emerald-500/25 dark:text-emerald-300"
            >
              🚀 S00 Transfer
            </button>
          )}
        </div>
      );
    }
  },
  { 
    accessorKey: 'last_status', 
    header: 'Last Status',
    size: 160,
    minSize: 90,
    maxSize: 350,
    cell: info => {
      const val = info.table.options.meta?.notesSummaryMap?.[info.row.original?.id]?.last_status ?? info.getValue();
      if (!val || val === 'Pending New') {
        return (
          <span 
            className="inline-block whitespace-nowrap rounded-full border border-solid border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-[0.78rem] font-semibold text-amber-700 dark:text-amber-300"
          >
            Pending New
          </span>
        );
      }
      
      const cleanClass = val.toLowerCase().replace(/\s+/g, '');

      return (
        <span 
          className="inline-block whitespace-nowrap rounded-full border border-solid border-black/10 px-2.5 py-1 text-[0.8rem] font-semibold dark:border-white/15"
          style={{ 
            backgroundColor: `var(--status-${cleanClass}-bg, #e2e8f0)`, 
            color: `var(--status-${cleanClass}-text, #334155)`
          }}
          title={val}
        >
          {val}
        </span>
      );
    }
  },
  {
    accessorKey: 'last_timestamp',
    header: 'Last Timestamp',
    size: 160,
    minSize: 118,
    maxSize: 300,
    sortingFn: (rowA, rowB) => (Date.parse(rowA.original?.last_timestamp || 0) || 0) - (Date.parse(rowB.original?.last_timestamp || 0) || 0),
    cell: info => formatISTDateTimeDisplay(info.table.options.meta?.notesSummaryMap?.[info.row.original?.id]?.last_timestamp ?? info.getValue())
  },
  {
    accessorKey: 'next_follow_up_date',
    header: 'Next Follow-up Date',
    size: 180,
    minSize: 100,
    maxSize: 300,
    sortingFn: (rowA, rowB) => (Date.parse(rowA.original?.next_follow_up_date || 0) || 0) - (Date.parse(rowB.original?.next_follow_up_date || 0) || 0),
    cell: info => {
      const val = info.getValue();
      if (!val) return '';
      const formatted = formatISTDateTimeDisplay(val);
      const closed = isLeadClosedForFollowUp(info.row.original?.status);
      const ts = Date.parse(val);
      const todayIst = info.table.options.meta?.todayIst || formatISTDateKey(new Date().toISOString());
      const nowMs = info.table.options.meta?.nowMs ?? Date.now();
      const rowIst = formatISTDateKey(val);
      const isOverdue = !closed && Number.isFinite(ts) && ts < nowMs;
      const isToday = !closed && !isOverdue && rowIst && rowIst === todayIst;
      return (
        <div className="inline-flex flex-wrap items-center gap-1.5">
          <span className={`tabular-nums ${isOverdue ? 'font-bold text-red-700 dark:text-red-300' : isToday ? 'font-bold text-amber-700 dark:text-amber-300' : 'font-normal'}`}>
            {formatted}
          </span>
          {isOverdue && (
            <span className="rounded border border-solid border-red-500/30 bg-red-500/15 px-1.5 py-0.5 text-[0.64rem] font-extrabold text-red-700 dark:text-red-300">
              Overdue
            </span>
          )}
          {isToday && (
            <span className="rounded border border-solid border-amber-500/30 bg-amber-500/15 px-1.5 py-0.5 text-[0.64rem] font-extrabold text-amber-700 dark:text-amber-300">
              Today
            </span>
          )}
        </div>
      );
    }
  },
  {
    accessorKey: 'latest_remark',
    header: 'Remarks',
    size: 240,
    minSize: 100,
    maxSize: 600,
    cell: info => info.table.options.meta?.notesSummaryMap?.[info.row.original?.id]?.latest_remark ?? info.getValue()
  },
  { accessorKey: 'latest_emp_name', header: 'Last Emp Name', size: 145, minSize: 80, maxSize: 300, cell: info => {
      const val = info.table.options.meta?.notesSummaryMap?.[info.row.original?.id]?.latest_emp_name ?? info.getValue();
      if (!val) return <span className="text-muted">—</span>;
      if (val === 'Agent' || val === 'System') return val;
      const teamMembers = info.table.options.meta?.teamMembers || [];
      const member = teamMembers.find(m => m.email?.split('@')[0] === val || m.user_id === val);
      return member ? member.emp_name : val;
  }},
  {
    accessorKey: 'completion_count',
    header: 'Actual Completion of Count',
    size: 160,
    minSize: 90,
    maxSize: 300,
    cell: info => info.table.options.meta?.notesSummaryMap?.[info.row.original?.id]?.completion_count ?? info.getValue()
  },
  {
    accessorKey: 'last_follow_up_duration',
    header: 'Last Follow-UP Duration',
    size: 185,
    minSize: 100,
    maxSize: 350,
    sortingFn: (rowA, rowB) => (Number(rowA.original?.last_follow_up_duration) || 0) - (Number(rowB.original?.last_follow_up_duration) || 0),
    cell: info => {
      const raw = Number(info.table.options.meta?.notesSummaryMap?.[info.row.original?.id]?.last_follow_up_duration ?? info.getValue());
      const formatted = formatFollowUpDuration(raw);
      if (!formatted) return <span className="text-muted">—</span>;
      const fullText = formatFollowUpDuration(raw, { full: true });
      return (
        <span
          title={`${fullText} (${Math.round(raw).toLocaleString('en-IN')} min)`}
          className="whitespace-normal leading-[1.3] tabular-nums"
        >
          {formatted}
        </span>
      );
    }
  },
  {
    id: 'last_work_check_in',
    header: 'Last Check-In',
    size: 185,
    minSize: 140,
    maxSize: 280,
    accessorFn: row => row.id || '',
    enableColumnFilter: true,
    enableGlobalFilter: false,
    cell: info => {
      const lead = info.row.original;
      const summary = info.table.options.meta?.workSessionMap?.[lead.id];
      if (!summary?.lastCheckInAt) {
        return <span className="text-[0.8rem] text-muted">—</span>;
      }
      return (
        <span
          className="whitespace-nowrap text-[0.78rem] font-semibold text-ink tabular-nums"
          title={formatWorkSessionIST(summary.lastCheckInAt)}
        >
          {formatWorkSessionIST(summary.lastCheckInAt)}
        </span>
      );
    }
  },
  {
    id: 'last_work_check_out',
    header: 'Last Check-Out',
    size: 215,
    minSize: 155,
    maxSize: 320,
    accessorFn: row => row.id || '',
    enableColumnFilter: true,
    enableGlobalFilter: false,
    cell: info => {
      const lead = info.row.original;
      const summary = info.table.options.meta?.workSessionMap?.[lead.id];
      if (!summary) {
        return <span className="text-[0.8rem] text-muted">—</span>;
      }
      if (summary.hasActiveSession || summary.lastStatus === 'active') {
        return (
          <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-solid border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 text-[0.73rem] font-bold text-emerald-700 dark:text-emerald-300">
            🟢 Live Working
          </span>
        );
      }
      if (!summary.lastCheckOutAt) {
        return <span className="text-[0.8rem] text-muted">—</span>;
      }
      const isManual = summary.lastCheckoutReason === 'manual' || summary.lastStatus === 'checked_out';
      return (
        <div className="flex flex-nowrap items-center gap-1.5">
          <span className="whitespace-nowrap text-[0.78rem] font-semibold text-ink tabular-nums">
            {formatWorkSessionIST(summary.lastCheckOutAt)}
          </span>
          <span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-[0.64rem] font-bold ${
            isManual
              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
          }`}>
            {isManual ? 'Manual' : 'Auto'}
          </span>
        </div>
      );
    }
  },
  {
    id: 'total_work_time',
    header: 'Total Work Time',
    size: 170,
    minSize: 120,
    maxSize: 280,
    accessorFn: row => row.id || '',
    enableColumnFilter: true,
    enableGlobalFilter: false,
    sortingFn: () => 0,
    cell: info => {
      const lead = info.row.original;
      const summary = info.table.options.meta?.workSessionMap?.[lead.id];
      if (!summary || !summary.sessionCount) {
        return <span className="text-[0.8rem] text-muted">—</span>;
      }
      return (
        <div
          className="flex flex-col gap-px leading-[1.25] tabular-nums"
          title={`${summary.sessionCount} check-in session(s) · Active: ${formatWorkDurationShort(summary.activeSeconds)} · Full history: Update History → Work Time`}
        >
          <span className="whitespace-nowrap text-[0.8rem] font-bold text-teal-700 dark:text-teal-300">
            ⏱️ {formatWorkDurationShort(summary.totalSeconds)}
          </span>
          <span className="whitespace-nowrap text-[0.68rem] text-muted">
            Active: {formatWorkDurationShort(summary.activeSeconds)} · {summary.sessionCount}x
          </span>
        </div>
      );
    }
  }
];

const filterNormalizedSetMap = new WeakMap();
const FAST_CASE_COLLATOR = new Intl.Collator(undefined, { sensitivity: 'base' });
const COLUMN_FILTER_RENDER_CAP = 150;
const IST_RULE_DATE_FORMATTER = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true
});

function resolveLeadRuleFieldValue(lead, key, teamMemberMap, fieldAssignMap, workSessionMap) {
  if (!lead) return '';
  switch (key) {
    case 'assigned_to': {
      const name = teamMemberMap.get(lead.assigned_to);
      return (name || (lead.assigned_to ? 'unknown' : 'open lead (unassigned)')).toLowerCase().trim();
    }
    case 'field_person_assign': {
      const hydrated = fieldAssignMap?.[lead.id];
      return String(hydrated?.field_person_name || lead.field_person_name || lead.field_person || 'Not Assigned').toLowerCase().trim();
    }
    case 'last_work_check_in':
      return String(formatISTDateKey(workSessionMap?.[lead.id]?.lastCheckInAt) || 'Not Checked-In').toLowerCase().trim();
    case 'last_work_check_out': {
      const summary = workSessionMap?.[lead.id];
      if (summary && (summary.hasActiveSession || summary.lastStatus === 'active')) return 'live working';
      return String(formatISTDateKey(summary?.lastCheckOutAt) || 'Not Checked-Out').toLowerCase().trim();
    }
    case 'total_work_time':
      return String(getWorkDurationBucket(workSessionMap?.[lead.id]) || '').toLowerCase().trim();
    case 'business_contact_aio':
    case 'cp_mobile_aio':
      return phoneColumnValue(lead, key);
    case 'business_email_aio':
      return [lead.business_email_1, lead.business_email_2, lead.business_alt_email_1, lead.business_alt_email_2]
        .filter(Boolean).join(', ').toLowerCase().trim();
    case 'cp_name_aio':
      return [contactName(lead, 1), lead.cp2_name, lead.cp3_name].filter(Boolean).join(', ').toLowerCase().trim();
    case 'cp_email_aio':
      return [lead.email, lead.cp1_email_2, lead.cp2_email_1, lead.cp2_email_2, lead.cp3_email_1, lead.cp3_email_2]
        .filter(Boolean).join(', ').toLowerCase().trim();
    case 'next_follow_up_date':
      return String(lead.next_follow_up_date || lead.follow_up_date || '').toLowerCase().trim();
    case 'created_at':
    case 'last_timestamp':
      if (!lead[key]) return '';
      try {
        return IST_RULE_DATE_FORMATTER.format(new Date(lead[key])).toLowerCase().trim();
      } catch {
        return String(lead[key]).toLowerCase().trim();
      }
    default:
      return lead[key] !== undefined && lead[key] !== null ? String(lead[key]).toLowerCase().trim() : '';
  }
}

function getNormalizedFilterSet(columnId, filterValue, teamMembers) {
  if (typeof filterValue !== 'object' || filterValue === null) {
    return null;
  }
  let cached = filterNormalizedSetMap.get(filterValue);
  if (cached && cached[columnId]) {
    return cached[columnId];
  }
  const rawArray = Array.isArray(filterValue) ? filterValue : [filterValue];
  let set;
  if (isPhoneColumn(columnId)) {
    set = new Set(rawArray.flatMap(validPhones));
  } else if (columnId === 'state_name') {
    set = new Set(rawArray.map(f => normalizeStateName(f)));
  } else if (columnId === 'district_name') {
    set = new Set(rawArray.map(f => normalizeDistrictName(f)));
  } else if (columnId === 'city_name') {
    set = new Set(rawArray.map(f => normalizeCityName(f)));
  } else if (columnId === 'latest_emp_name' || columnId === 'entry_by' || columnId === 'created_by') {
    set = new Set(rawArray.map(f => normalizeEmployeeName(f, teamMembers)));
  } else {
    set = new Set(rawArray.map(f => String(f)));
  }
  if (!cached) {
    cached = {};
    filterNormalizedSetMap.set(filterValue, cached);
  }
  cached[columnId] = set;
  return set;
}

const LeadTableRow = React.memo(({ row, activeRowId, idx, onRowClick, onRowDoubleClick, rowRef, dataIndex, noteSummary: _noteSummary }) => {
  const isActive = activeRowId === row.id;
  return (
    <tr 
      ref={rowRef}
      data-index={dataIndex}
      onClick={() => onRowClick(row.id)}
      onDoubleClick={(e) => onRowDoubleClick?.(e, row.original)}
      className={`lead-table-row cursor-pointer border-b border-solid border-line border-l-[3px] ${
        isActive
          ? 'active-row border-l-accent bg-[var(--table-row-selected,var(--th-filtered-bg))]'
          : idx % 2 === 0
            ? 'border-l-transparent bg-[var(--table-row-odd,var(--bg-surface))]'
            : 'border-l-transparent bg-[var(--table-row-even,var(--bg-primary))]'
      }`}
    >
      {row.getVisibleCells().map((cell, cellIndex, cells) => (
        <td 
          key={cell.id} 
          className={`box-border overflow-hidden text-ellipsis border-r border-solid border-line text-[0.86rem] text-ink ${cell.column.id === 'edit' ? 'p-1.5' : 'px-2 py-[7px]'}`}
          style={{ 
            width: cellIndex === cells.length - 1 ? undefined : cell.column.getSize(),
            minWidth: `${cell.column.columnDef.minSize || 50}px`,
            maxWidth: cellIndex < cells.length - 1 && cell.column.columnDef.maxSize ? `${cell.column.columnDef.maxSize}px` : undefined
          }}
        >
          {flexRender(cell.column.columnDef.cell, cell.getContext())}
        </td>
      ))}
    </tr>
  );
});

const isLeadContentChanged = (a, b) => {
  if (a === b) return false;
  if (!a || !b) return true;
  if (a.id !== b.id) return true;
  if (a.status !== b.status) return true;
  if (a.updated_at !== b.updated_at) return true;
  if (a.assigned_to !== b.assigned_to) return true;
  if (a.__legacyLeadPreview !== b.__legacyLeadPreview) return true;
  if (a.lead_date !== b.lead_date || a.source_name !== b.source_name || a.source !== b.source ||
    a.business_type !== b.business_type || a.business_gst !== b.business_gst || a.our_company !== b.our_company ||
    a.entry_by !== b.entry_by || a.created_by !== b.created_by) return true;
  if (a.company !== b.company || a.name !== b.name || a.phone !== b.phone || a.business_contact_1 !== b.business_contact_1 ||
    a.email !== b.email || a.city_name !== b.city_name || a.district_name !== b.district_name || a.state_name !== b.state_name) return true;
  if (a.requirement !== b.requirement || a.investment !== b.investment || a.buying_timeline !== b.buying_timeline ||
    a.deal_value !== b.deal_value) return true;
  if (a.__leadPreviewNames !== b.__leadPreviewNames && LEAD_EMPLOYEE_FIELDS.some(field =>
    getLeadPreviewEmployeeName(a, a[field]) !== getLeadPreviewEmployeeName(b, b[field]))) return true;
  if (a.follow_up_date !== b.follow_up_date) return true;
  if (a.client_status !== b.client_status) return true;
  if (a.priority !== b.priority) return true;
  if (a.latest_remark !== b.latest_remark) return true;
  const aNotesLen = Array.isArray(a.lead_notes) ? a.lead_notes.length : 0;
  const bNotesLen = Array.isArray(b.lead_notes) ? b.lead_notes.length : 0;
  if (aNotesLen !== bNotesLen) return true;
  return false;
};

// Publish a bounded first batch immediately, then prepare each remaining row
// once. Cancellation prevents an older dataset from replacing newer edits.
export function prepareLeadTableRows(rows, teamMembers, {
  seed = [], onPreview, onComplete, processRows = processLeads,
  batchSize = 400, timeBudgetMs = Infinity,
  onError = error => console.warn('Lead table background preparation failed:', error),
  schedule = callback => setTimeout(callback, 0), cancel = clearTimeout
} = {}) {
  let cancelled = false;
  let timer;
  const processed = [...seed];
  let offset = seed.length;
  if (offset === 0) {
    const nextOffset = Math.min(batchSize, rows.length);
    processed.push(...processRows(rows.slice(0, nextOffset), teamMembers, 0));
    offset = nextOffset;
  }
  onPreview?.([...processed]);
  const processBatch = () => {
    if (cancelled) return;
    try {
      const batchEnd = Math.min(offset + batchSize, rows.length);
      const started = performance.now();
      do {
        const nextOffset = Math.min(offset + (Number.isFinite(timeBudgetMs) ? 16 : batchSize), batchEnd);
        processed.push(...processRows(rows.slice(offset, nextOffset), teamMembers, offset));
        offset = nextOffset;
      } while (offset < batchEnd && performance.now() - started < timeBudgetMs);
      if (offset < rows.length) timer = schedule(processBatch);
      else onComplete(processed);
    } catch (error) {
      cancelled = true;
      onError(error);
    }
  };
  if (offset < rows.length) timer = schedule(processBatch);
  else onComplete(processed);
  return () => {
    cancelled = true;
    if (timer !== undefined) cancel(timer);
  };
}

export default function LeadTable({ 
  initialData = [], 
  canImportExport, 
  canWrite = true, 
  onLeadsChange, 
  searchQuery, 
  stageFilter, 
  onStageChange, 
  teamMembers = [], 
  userRole, 
  userId, 
  userName, 
  moduleAccess = {}, 
  globalRolePermissions,
  pendingLeadToOpen = null,
  onLeadOpened = null,
  userCompany = '',
  leadPreviewScope = null,
  minimizedLeadDock,
  pendingMinimizedLeadId,
  onMinimizedLeadOpened
}) {
  // Authenticated Supabase client — used for realtime, CSV import, etc.
  const supabase = useMemo(() => createClient(), []);
  const { canExport: strictCanExport, canImport: strictCanImport } = useDataPowers({ moduleAccess, userRole });
  const primaryLeadAssignees = useMemo(() => getPrimaryClaimAssignees(teamMembers, {
    user_id: userId, emp_name: userName
  }), [teamMembers, userId, userName]);
  const [leadProfile] = useState(getLeadRuntimeProfile);

  const [initialPreparation] = useState(() => ({
    rows: initialData, teamMembers,
    prepared: processLeads((initialData || []).slice(0, leadProfile.firstBatch), teamMembers)
  }));
  const [data, setData] = useState(initialPreparation.prepared);

  const stagePrefix = stageFilter ? stageFilter.split(' - ')[0].replace(/^0/, '') + ';' : null;
  const showStage = (prefix) => !stagePrefix || stagePrefix === prefix;
  const [pendingStatusChange, setPendingStatusChange] = useState(null);

  const [stages, setStages] = useState([]);
  
  useEffect(() => {
    const loadConfig = () => {
      const saved = localStorage.getItem('crm_config');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed.stages && parsed.stages.length > 0 && typeof parsed.stages[0] === 'object' && parsed.stages[0].substages) {
            let stgs = [...parsed.stages];
            const hasS08 = stgs.some(s => s.name?.includes('08 - Transfer to Party') || s.name?.startsWith('08'));
            if (!hasS08) {
              stgs.push({
                name: '08 - Transfer to Party',
                enabled: true,
                is_closing: false,
                substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred']
              });
            }
            setStages(stgs);
          }
        } catch (e) { console.error(e); }
      }
    };
    loadConfig();
    window.addEventListener('crm_config_updated', loadConfig);
    return () => window.removeEventListener('crm_config_updated', loadConfig);
  }, []);
  // Phase 1: Filters & Search State
  const [globalFilter, setGlobalFilter] = useState(() => {
    if (searchQuery !== undefined && searchQuery !== null && searchQuery !== '') {
      return searchQuery;
    }
    if (typeof window !== 'undefined') {
      try {
        return localStorage.getItem('crm_lead_table_global_filter') || '';
      } catch (e) {}
    }
    return '';
  });

  // ⚡ 0ms Smooth Typing: Keep input responsive at 60fps, debounce heavy table filter across 45k records
  const [searchInput, setSearchInput] = useState(globalFilter ?? '');
  const searchDebounceTimerRef = useRef(null);
  const [, startSearchTransition] = React.useTransition();

  // Sync search input if globalFilter is cleared or changed externally
  useEffect(() => {
    setSearchInput(globalFilter ?? '');
  }, [globalFilter]);

  const handleSearchChange = (val) => {
    // 1. Immediately update input field with zero frame lag
    setSearchInput(val);

    // 2. Debounce TanStack filtering across 45,000+ rows cleanly during rapid typing
    if (searchDebounceTimerRef.current) {
      clearTimeout(searchDebounceTimerRef.current);
    }
    searchDebounceTimerRef.current = setTimeout(() => {
      startSearchTransition(() => {
        setGlobalFilter(val);
      });
    }, 220);
  };
  
  // A partial preparation must never qualify for the targeted-update shortcut.
  const prevInitialDataRef = useRef(initialPreparation.rows?.length === initialPreparation.prepared.length ? initialPreparation.rows : null);
  const prevTeamMembersRef = useRef(teamMembers);
  const localUpdatedLeadIdsRef = useRef(new Set());
  const latestTableDataRef = useRef(data);
  useEffect(() => { latestTableDataRef.current = data; }, [data]);

  useEffect(() => {
    const rows = initialData || [];
    const prevRows = prevInitialDataRef.current;
    const teamMembersChanged = prevTeamMembersRef.current !== teamMembers;

    // Fast-path 1: Exact reference match and team members unchanged -> nothing to do
    if (prevRows === rows && !teamMembersChanged) {
      return;
    }

    // Fast-path 2: Same total length and team members unchanged -> check for targeted row changes
    if (prevRows && prevRows.length === rows.length && !teamMembersChanged) {
      let changedCount = 0;
      const changedIndices = [];
      let onlyLocalChanges = true;

      for (let i = 0; i < rows.length; i++) {
        if (rows[i] !== prevRows[i] && isLeadContentChanged(rows[i], prevRows[i])) {
          changedCount++;
          changedIndices.push(i);
          if (!localUpdatedLeadIdsRef.current.has(rows[i].id)) {
            onlyLocalChanges = false;
          }
          if (changedCount > 25) {
            // More than 25 items changed at once (e.g. bulk update, re-sorting) -> fallback to full batch
            break;
          }
        }
      }

      if (changedCount === 0 || (changedCount > 0 && changedCount <= 25 && onlyLocalChanges)) {
        // Zero external content changes! Either untouched or already applied locally in data state.
        for (const idx of changedIndices) {
          localUpdatedLeadIdsRef.current.delete(rows[idx].id);
        }
        prevInitialDataRef.current = rows;
        return;
      }

      if (changedCount <= 25) {
        // Targeted in-place update! Only format and patch the specific rows that changed
        prevInitialDataRef.current = rows;
        setData(current => {
          if (!current || current.length !== rows.length) return current;
          const next = [...current];
          for (const idx of changedIndices) {
            const rawLead = rows[idx];
            const prevRow = current[idx];
            const keptNotes = (Array.isArray(rawLead?.lead_notes) && rawLead.lead_notes.length > 0)
              ? rawLead.lead_notes
              : (hydratedNotesMapRef.current.get(String(rawLead?.id)) ||
                (Array.isArray(prevRow?.lead_notes) && prevRow.lead_notes.length > 0 ? prevRow.lead_notes : null));
            const enrichedRaw = keptNotes ? { ...rawLead, lead_notes: keptNotes } : rawLead;
            const processed = processLeads([enrichedRaw], teamMembers, idx)[0] || enrichedRaw;
            next[idx] = processed;
          }
          return next;
        });
        return;
      }
    }

    // Initial rows were already prepared for the first render; reuse them.
    const seed = rows === initialPreparation.rows && teamMembers === initialPreparation.teamMembers
      ? initialPreparation.prepared : [];
    const startedAt = performance.now();
    const localRowsAtStart = new Map(latestTableDataRef.current
      .filter(row => localUpdatedLeadIdsRef.current.has(row.id)).map(row => [row.id, row]));
    markLeadStartupTiming('table-preparation-start', { count: rows.length });
    return prepareLeadTableRows(rows, teamMembers, {
      seed, batchSize: leadProfile.batchSize, timeBudgetMs: leadProfile.timeBudgetMs,
      // Keep the selected stage's cached rows visible until the entire new
      // list is ready; its first 400 rows can belong to a different stage.
      onPreview: preview => setData(current => current.length > 0 ? current : preview),
      onComplete: processed => {
        prevInitialDataRef.current = rows;
        prevTeamMembersRef.current = teamMembers;
        setData(current => {
          const notesCache = hydratedNotesMapRef.current;
          const currentNotesById = new Map();
          if (notesCache.size > 0 || (Array.isArray(current) && current.length > 0)) {
            for (const item of (current || [])) {
              if (item?.id && Array.isArray(item.lead_notes) && item.lead_notes.length > 0) {
                currentNotesById.set(String(item.id), item.lead_notes);
              }
            }
          }
          const localRows = localUpdatedLeadIdsRef.current.size > 0
            ? new Map(current.filter(row => localUpdatedLeadIdsRef.current.has(row.id) &&
                localRowsAtStart.get(row.id) !== row)
                .map(row => [row.id, row]))
            : null;
          if ((!localRows || localRows.size === 0) && notesCache.size === 0 && currentNotesById.size === 0) {
            return processed;
          }
          return processed.map(row => {
            const localOverride = localRows?.get(row.id);
            if (localOverride) return localOverride;
            if (Array.isArray(row.lead_notes) && row.lead_notes.length > 0) return row;
            const rowKey = String(row.id);
            const savedNotes = notesCache.get(rowKey) || currentNotesById.get(rowKey);
            if (!savedNotes || savedNotes.length === 0) return row;
            const merged = { ...row, lead_notes: savedNotes };
            const recomputed = processLeads([merged], teamMembers, Math.max(0, (row.sr_no || 1) - 1))[0] || merged;
            return { ...recomputed, sr_no: row.sr_no };
          });
        });
        markLeadStartupTiming('table-preparation-complete', {
          count: processed.length, durationMs: Math.round(performance.now() - startedAt)
        });
      }
    });
  }, [initialData, teamMembers, initialPreparation, leadProfile]);

  const prevExternalSearchQueryRef = useRef(searchQuery);
  useEffect(() => {
    if (prevExternalSearchQueryRef.current !== searchQuery) {
      prevExternalSearchQueryRef.current = searchQuery;
      if (searchQuery !== undefined && searchQuery !== null) {
        setGlobalFilter(searchQuery);
      }
    }
  }, [searchQuery]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        if (globalFilter && globalFilter.trim() !== '') {
          localStorage.setItem('crm_lead_table_global_filter', globalFilter);
        } else {
          localStorage.removeItem('crm_lead_table_global_filter');
        }
      } catch (e) {}
    }
  }, [globalFilter]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedLead, setSelectedLead] = useState(null);
  const [profileMode, setProfileMode] = useState('history');
  const [profileNavQueue, setProfileNavQueue] = useState(null);
  const [localMinimizedProfiles, setLocalMinimizedProfiles] = useState(EMPTY_MINIMIZED_PROFILES);
  const [restoredProfile, setRestoredProfile] = useState(null);
  const minimizedProfiles = minimizedLeadDock?.profiles ?? localMinimizedProfiles;
  const updateMinimizedProfiles = minimizedLeadDock?.update ?? setLocalMinimizedProfiles;

  const openLeadProfile = useCallback((lead, mode, navSnapshot = null) => {
    setProfileMode(mode);
    setSelectedLead(lead);
    if (Array.isArray(navSnapshot) && navSnapshot.length > 0) {
      setProfileNavQueue(navSnapshot);
    }

    const entry = mode === 'history' && minimizedProfiles.find(profile => profile.id === lead.id);
    if (entry) {
      updateMinimizedProfiles(current => current.filter(profile => profile.id !== lead.id));
      setRestoredProfile({ leadId: lead.id, draft: entry.draft });
      return;
    }
    setRestoredProfile(current => mode === 'history' && current?.leadId === lead.id ? current : null);
  }, [minimizedProfiles, updateMinimizedProfiles]);

  const closeLeadProfile = () => {
    setSelectedLead(null);
    setRestoredProfile(null);
    setProfileNavQueue(null);
  };

  const minimizeLeadProfile = (profile) => {
    const name = getMinimizedLeadName(selectedLead) || cleanMinimizedLeadName(profile.name);
    const entry = { ...profile, id: selectedLead.id, name };
    updateMinimizedProfiles(current => [...current.filter(profile => profile.id !== entry.id), entry]);
    closeLeadProfile();
  };

  const restoreLocalMinimizedProfile = (id) => {
    const lead = data.find(row => row.id === id) || initialData.find(row => row.id === id);
    if (lead) openLeadProfile(processLeads([lead], teamMembers)[0] || lead, 'history');
  };

  useEffect(() => {
    if (pendingMinimizedLeadId == null) return;
    const lead = initialData.find(row => row.id === pendingMinimizedLeadId);
    if (!lead) return;
    openLeadProfile(processLeads([lead], teamMembers)[0] || lead, 'history');
    onMinimizedLeadOpened?.(null);
  }, [pendingMinimizedLeadId, initialData, teamMembers, openLeadProfile, onMinimizedLeadOpened]);

  // Handle auto-open lead profile panel when navigated from Notifications or Popups
  useEffect(() => {
    if (pendingLeadToOpen) {
      const targetId = pendingLeadToOpen.id;
      const targetRef = pendingLeadToOpen.lead_ref_id;
      const found = (data || []).find(l => (targetId && l.id === targetId) || (targetRef && l.lead_ref_id === targetRef)) || pendingLeadToOpen;
      const processed = processLeads([found], teamMembers)[0] || found;
      openLeadProfile(processed, 'history');
      if (onLeadOpened) onLeadOpened();
    }
  }, [pendingLeadToOpen, data, teamMembers, onLeadOpened, openLeadProfile]);

  useEffect(() => {
    const handleOpenLeadDetails = (e) => {
      const detail = e.detail;
      if (!detail) return;
      const targetLead = detail.lead || (data || []).find(l => (detail.leadId && l.id === detail.leadId) || (detail.leadRefId && l.lead_ref_id === detail.leadRefId));
      if (targetLead) {
        const processed = processLeads([targetLead], teamMembers)[0] || targetLead;
        openLeadProfile(processed, 'history');
      }
    };

    window.addEventListener('open_lead_details', handleOpenLeadDetails);
    return () => window.removeEventListener('open_lead_details', handleOpenLeadDetails);
  }, [data, teamMembers, openLeadProfile]);
  const [whatsappModalLead, setWhatsappModalLead] = useState(null);
  const [emailModalLead, setEmailModalLead] = useState(null);
  const [activeRowId, setActiveRowId] = useState(null);
  const [isImporting, setIsImporting] = useState(false);
  const [viewMode, setViewMode] = useTableViewPreference('lead-data', { desktopKey: 'crm_lead_view_mode' });
  const [fieldAssignMap, setFieldAssignMap] = useState({});
  const fetchedFieldIdsRef = useRef(new Set());
  const [workSessionMap, setWorkSessionMap] = useState({});
  const fetchedWorkIdsRef = useRef(new Set());
  const checkedNoteLeadIdsRef = useRef(new Set());
  const hydratedNotesMapRef = useRef(new Map());
  const [hydratedNotesSummary, setHydratedNotesSummary] = useState({});
  const teamMembersLatestRef = useRef(teamMembers);
  teamMembersLatestRef.current = teamMembers;
  const dataLatestRef = useRef(data);
  dataLatestRef.current = data;
  const loadedAllWorkSummariesRef = useRef(false);
  const resolvedWorkTenantId = useMemo(
    () => userCompany || data?.[0]?.our_company || data?.[0]?.tenant_id || '',
    [userCompany, data]
  );
  const resolvedWorkTenantRef = useRef(resolvedWorkTenantId);
  resolvedWorkTenantRef.current = resolvedWorkTenantId;
  const workLastSyncedAtRef = useRef(null);
  const fieldLastSyncedAtRef = useRef(null);
  const deltaSyncInFlightRef = useRef(false);
  const lastMetaScopeRef = useRef(null);

  const handleWorkSessionChanged = useCallback((leadId, summary) => {
    if (!leadId || !summary) return;
    fetchedWorkIdsRef.current.add(String(leadId));
    setWorkSessionMap(prev => ({
      ...prev,
      [leadId]: summary
    }));
    upsertSingleWorkSessionCache(resolvedWorkTenantRef.current, leadId, summary);
  }, []);
  const handleFieldTaskAssigned = useCallback((leadId, summary) => {
    if (!leadId || !summary) return;
    fetchedFieldIdsRef.current.add(String(leadId));
    setFieldAssignMap(prev => {
      const merged = {
        ...summary,
        field_tasks_count: summary.field_tasks_count ?? (Number(prev[leadId]?.field_tasks_count || 0) + 1),
        field_active_tasks_count: summary.field_active_tasks_count ?? (Number(prev[leadId]?.field_active_tasks_count || 0) + 1)
      };
      upsertSingleFieldAssignmentCache(resolvedWorkTenantRef.current, leadId, merged);
      return {
        ...prev,
        [leadId]: merged
      };
    });
  }, []);
  const fileInputRef = React.useRef(null);
  const [showLeadImportModal, setShowLeadImportModal] = useState(false);
  const [leadImportDragOver, setLeadImportDragOver] = useState(false);

  useEffect(() => {
    if (!showLeadImportModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setShowLeadImportModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showLeadImportModal]);
  const [columnFilters, setColumnFilters] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crm_lead_table_column_filters');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch (e) {
        console.error('Error reading crm_lead_table_column_filters from localStorage', e);
      }
    }
    return [];
  });

  const pendingDeepLinkLeadRef = useRef(null);

  const openMatchedDeepLinkLead = useCallback((dl) => {
    if (!dl || !Array.isArray(data) || data.length === 0) return false;
    const targetId = dl.leadId ? String(dl.leadId) : '';
    const qClean = (dl.q || '').trim().toLowerCase();
    const matched = data.find((l) => {
      if (targetId && String(l.id) === targetId) return true;
      if (!qClean) return false;
      return String(l.lead_ref_id || '').trim().toLowerCase() === qClean ||
        String(l.phone || '').trim().toLowerCase() === qClean;
    });
    if (matched) {
      openLeadProfile(processLeads([matched], teamMembers)[0] || matched, 'history');
      pendingDeepLinkLeadRef.current = null;
      return true;
    }
    return false;
  }, [data, teamMembers, openLeadProfile]);

  useEffect(() => {
    return subscribeModuleDeepLink('leads', (payload) => {
      if (!payload) return;
      if (payload.q) {
        setGlobalFilter(String(payload.q));
      } else if (payload.filter === 'followup' || payload.filter === 'today_followup') {
        const todayIst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
        setColumnFilters((prev) => {
          const others = Array.isArray(prev) ? prev.filter((f) => f.id !== 'next_follow_up_date') : [];
          return [...others, { id: 'next_follow_up_date', value: todayIst }];
        });
      }
      if (payload.leadId || payload.q) {
        pendingDeepLinkLeadRef.current = { leadId: payload.leadId || '', q: payload.q || '' };
        openMatchedDeepLinkLead(pendingDeepLinkLeadRef.current);
      }
    });
  }, [openMatchedDeepLinkLead]);

  useEffect(() => {
    if (pendingDeepLinkLeadRef.current && data && data.length > 0) {
      openMatchedDeepLinkLead(pendingDeepLinkLeadRef.current);
    }
  }, [data, openMatchedDeepLinkLead]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        if (columnFilters && columnFilters.length > 0) {
          localStorage.setItem('crm_lead_table_column_filters', JSON.stringify(columnFilters));
        } else {
          localStorage.removeItem('crm_lead_table_column_filters');
        }
      } catch (e) {
        console.error('Error saving crm_lead_table_column_filters', e);
      }
    }
  }, [columnFilters]);
  const [columnVisibility, setColumnVisibility] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('leadTableColumnVisibility');
        if (saved) return JSON.parse(saved);
      } catch (e) {
        console.error('Error reading leadTableColumnVisibility from localStorage', e);
      }
    }
    return {};
  });
  const [showColumnMenu, setShowColumnMenu] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 767);
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('leadTableColumnVisibility', JSON.stringify(columnVisibility));
    }
  }, [columnVisibility]);

  const [columnOrder, setColumnOrder] = useState(() => {
    const defaultOrder = columns.map(c => c.id || c.accessorKey).filter(Boolean);
    const defaultSet = new Set(defaultOrder);
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('leadTableColumnOrder');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const cleaned = parsed.filter(id => id !== 'actions' && id !== 'select' && defaultSet.has(id));
            const existingSet = new Set(cleaned);
            const missing = defaultOrder.filter(id => !existingSet.has(id));
            return [...cleaned, ...missing];
          }
        }
      } catch (e) {
        console.error('Error reading leadTableColumnOrder from localStorage', e);
      }
    }
    return defaultOrder;
  });

  const [sorting, setSorting] = useState([]);
  const [quickFilter, setQuickFilter] = useState('all');
  const [allRenderLimit, setAllRenderLimit] = useState(80);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('leadTableColumnOrder', JSON.stringify(columnOrder));
    }
  }, [columnOrder]);

  const [columnSizing, setColumnSizing] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crm_lead_table_column_sizing');
        if (saved) return JSON.parse(saved);
      } catch (e) {
        console.error('Error reading crm_lead_table_column_sizing from localStorage', e);
      }
    }
    return {};
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && columnSizing) {
      try {
        localStorage.setItem('crm_lead_table_column_sizing', JSON.stringify(columnSizing));
      } catch (e) {}
    }
  }, [columnSizing]);

  const moveColumn = (columnId, direction) => {
    setColumnOrder(prev => {
      const allColIds = columns.map(c => c.id || c.accessorKey).filter(Boolean);
      const currentOrder = (prev && prev.length > 0) ? [...prev] : [...allColIds];

      // Append any missing columns to currentOrder
      allColIds.forEach(id => {
        if (!currentOrder.includes(id)) currentOrder.push(id);
      });

      const index = currentOrder.indexOf(columnId);
      if (index === -1) return currentOrder;
      
      const delta = (direction === 'up' || direction === -1) ? -1 : 1;
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= currentOrder.length) return currentOrder;
      
      // Swap elements
      const newOrder = [...currentOrder];
      const temp = newOrder[index];
      newOrder[index] = newOrder[targetIndex];
      newOrder[targetIndex] = temp;
      
      return newOrder;
    });
  };
  
  // Phase 2: Pagination State
  const [pagination, setPagination] = useState(() => {
    let pageSize = 15;
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.defaultPageSize) {
          if (settings.defaultPageSize === 'All') pageSize = 100000;
          else pageSize = parseInt(settings.defaultPageSize, 10) || 15;
        }
      } catch (e) {}
    }
    return {
      pageIndex: 0,
      pageSize,
    };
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
        let size = 15;
        if (settings.defaultPageSize === 'All') size = 100000;
        else size = parseInt(settings.defaultPageSize, 10) || 15;
        setPagination(prev => prev.pageSize === size ? prev : { pageSize: size, pageIndex: 0 });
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
  
  // Phase 3: Column Filter UI State
  const [activeFilterColumn, setActiveFilterColumn] = useState(null);
  const [filterPopupAlignRight, setFilterPopupAlignRight] = useState(false);
  const [filterSearchText, setFilterSearchText] = useState('');
  const [showColumnModal, setShowColumnModal] = useState(false);
  const [showFilterModal, setShowFilterModal] = useState(false);

  useEffect(() => {
    if (!activeFilterColumn) return;
    const handleOutsideClick = (e) => {
      if (!e.target?.closest?.('.column-filter-popup') && !e.target?.closest?.('[data-col-filter-trigger]')) {
        setActiveFilterColumn(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [activeFilterColumn]);
  const [filterRules, setFilterRules] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crm_lead_table_filter_rules');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === 'object') return parsed;
        }
      } catch (e) {}
    }
    return {};
  });

  const [filterConditionType, setFilterConditionType] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        return localStorage.getItem('crm_lead_table_filter_condition') || 'AND';
      } catch (e) {}
    }
    return 'AND';
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        if (filterRules && Object.keys(filterRules).length > 0) {
          localStorage.setItem('crm_lead_table_filter_rules', JSON.stringify(filterRules));
          localStorage.setItem('crm_lead_table_filter_condition', filterConditionType);
        } else {
          localStorage.removeItem('crm_lead_table_filter_rules');
          localStorage.removeItem('crm_lead_table_filter_condition');
        }
      } catch (e) {}
    }
  }, [filterRules, filterConditionType]);

  const activeFilterCount = (columnFilters?.length || 0) + (globalFilter ? 1 : 0) + Object.keys(filterRules).filter(k => filterRules[k]?.value && filterRules[k].value.trim() !== '').length;

  const handleClearAllFilters = () => {
    setColumnFilters([]);
    setGlobalFilter('');
    setFilterRules({});
    setActiveFilterColumn(null);
    setFilterSearchText('');
    table?.resetColumnFilters?.();
    table?.resetGlobalFilter?.();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('crm_lead_table_column_filters');
        localStorage.removeItem('crm_lead_table_filter_rules');
        localStorage.removeItem('crm_lead_table_filter_condition');
        localStorage.removeItem('crm_lead_table_global_filter');
      } catch (e) {}
    }
  };
  
  // ⚡ PERF FIX: Single-pass global search (supports multi-word tokens + alt phone digits; prevents 28x TanStack column loop)
  const customGlobalFilterFn = useCallback((row, columnId, filterValue) => {
    if (!filterValue) return true;
    const q = String(filterValue).toLowerCase().trim();
    if (!q) return true;
    const lead = row.original;
    if (!lead) return false;

    const haystack = lead._searchText || `${lead.company || ''} ${lead.name || ''} ${lead.phone || ''} ${lead.lead_ref_id || ''} ${lead.city_name || ''} ${lead.source || ''} ${lead.status || ''}`.toLowerCase();
    if (!q.includes(' ')) {
      if (haystack.includes(q)) return true;
    } else {
      const tokens = q.split(/\s+/).filter(Boolean);
      if (tokens.length > 0 && tokens.every(token => haystack.includes(token))) return true;
    }

    const cleanDigits = q.replace(/[^0-9]/g, '').replace(/^0(?=\d{10}$)/, '');
    if (cleanDigits.length >= 4 && lead._searchDigits && lead._searchDigits.includes(cleanDigits)) {
      return true;
    }
    return false;
  }, []);

  // ⚡ PERF FIX: O(1) team member map — build once per teamMembers change instead of linear .find() per row per rule
  const teamMemberMap = useMemo(() => {
    const m = new Map();
    for (const tm of teamMembers) {
      if (tm.user_id) m.set(tm.user_id, tm.emp_name);
    }
    return m;
  }, [teamMembers]);
  const teamMemberMapRef = useRef(teamMemberMap);
  teamMemberMapRef.current = teamMemberMap;
  const teamMembersRef = useRef(teamMembers);
  teamMembersRef.current = teamMembers;
  const fieldAssignMapRef = useRef(fieldAssignMap);
  fieldAssignMapRef.current = fieldAssignMap;
  const workSessionMapRef = useRef(workSessionMap);
  workSessionMapRef.current = workSessionMap;
  const columnFiltersRef = useRef(columnFilters);
  columnFiltersRef.current = columnFilters;

  const previewEmployeeRows = useLeadPreviewEmployeeRows(initialData, leadPreviewScope);
  const displayEmployeeNames = useMemo(() => ({
    team: teamMemberMap, preview: previewEmployeeRows
  }), [teamMemberMap, previewEmployeeRows]);

  const multiSelectFilter = useCallback((row, columnId, filterValue) => {
    if (!filterValue || filterValue.length === 0) return true;
    
    let val = String(row.getValue(columnId) || '');
    const tmMap = teamMemberMapRef.current;
    const teamMembersList = teamMembersRef.current;
    const currentFieldAssignMap = fieldAssignMapRef.current;
    const currentWorkSessionMap = workSessionMapRef.current;
    
    if (columnId === 'assigned_to') {
      val = tmMap ? (tmMap.get(val) || (val ? 'Unknown' : 'Open Lead (Unassigned)')) : val;
    } else if (columnId === 'field_person_assign') {
      const hydrated = currentFieldAssignMap?.[row.original.id];
      val = hydrated?.field_person_name || row.original.field_person_name || row.original.field_person || 'Not Assigned';
      const set = getNormalizedFilterSet(columnId, filterValue, null);
      return set ? set.has(val) : false;
    } else if (columnId === 'last_work_check_in') {
      const summary = currentWorkSessionMap?.[row.original.id];
      if (filterValue === '__NOT_CHECKED_IN__') {
        return !summary?.lastCheckInAt;
      }
      if (typeof filterValue === 'string' && filterValue.includes('-')) {
        return formatISTDateKey(summary?.lastCheckInAt) === filterValue;
      }
      val = formatISTDateKey(summary?.lastCheckInAt) || 'Not Checked-In';
      const set = getNormalizedFilterSet(columnId, filterValue, null);
      return set ? set.has(val) : false;
    } else if (columnId === 'last_work_check_out') {
      const summary = currentWorkSessionMap?.[row.original.id];
      if (filterValue === '__LIVE_WORKING__') {
        return Boolean(summary && (summary.hasActiveSession || summary.lastStatus === 'active'));
      }
      if (filterValue === '__NOT_CHECKED_OUT__') {
        return Boolean(!summary?.lastCheckOutAt && !(summary?.hasActiveSession || summary?.lastStatus === 'active'));
      }
      if (typeof filterValue === 'string' && filterValue.includes('-')) {
        return formatISTDateKey(summary?.lastCheckOutAt) === filterValue;
      }
      val = formatISTDateKey(summary?.lastCheckOutAt) || 'Not Checked-Out';
      const set = getNormalizedFilterSet(columnId, filterValue, null);
      return set ? set.has(val) : false;
    } else if (columnId === 'total_work_time') {
      const summary = currentWorkSessionMap?.[row.original.id];
      val = getWorkDurationBucket(summary);
      const set = getNormalizedFilterSet(columnId, filterValue, null);
      return set ? set.has(val) : false;
    } else if (columnId === 'last_follow_up_duration') {
      val = formatFollowUpDuration(val);
      const set = getNormalizedFilterSet(columnId, filterValue, null);
      return set ? set.has(val) : false;
    } else if (columnId === 'state_name') {
      val = normalizeStateName(val || row.original.state_name || row.original.state || row.original.business_state);
      const set = getNormalizedFilterSet(columnId, filterValue, null);
      return set ? set.has(val) : false;
    } else if (columnId === 'district_name') {
      val = normalizeDistrictName(val || row.original.district_name || row.original.district || row.original.business_district);
      const set = getNormalizedFilterSet(columnId, filterValue, null);
      return set ? set.has(val) : false;
    } else if (columnId === 'city_name') {
      val = normalizeCityName(val || row.original.city_name || row.original.city || row.original.business_city);
      const set = getNormalizedFilterSet(columnId, filterValue, null);
      return set ? set.has(val) : false;
    } else if (columnId === 'latest_emp_name' || columnId === 'entry_by' || columnId === 'created_by') {
      val = normalizeEmployeeName(val || row.original[columnId], teamMembersList);
      const set = getNormalizedFilterSet(columnId, filterValue, teamMembersList);
      return set ? set.has(val) : false;
    } else if (columnId === 'last_timestamp' || columnId === 'next_follow_up_date') {
      if (typeof filterValue === 'string' && filterValue.includes('-')) {
        const rawDate = row.original[columnId];
        if (!rawDate) return false;
        return formatISTDateKey(rawDate) === filterValue;
      }
      if (val) {
        val = formatISTDateTimeDisplay(val);
      }
    } else if (columnId === 'lead_date') {
      if (typeof filterValue === 'string' && filterValue.includes('-')) {
        const rawDate = row.original[columnId];
        return rawDate === filterValue;
      }
      if (val) {
        try {
          const parts = val.split('-');
          if (parts.length === 3) {
            val = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
          }
        } catch (e) {}
      }
    }
    
    if (columnId === 'business_contact_aio' || columnId === 'cp_mobile_aio') {
      const selected = getNormalizedFilterSet(columnId, filterValue) || new Set(validPhones(filterValue));
      return val.split(', ').some(number => selected.has(number));
    }

    if (columnId === 'status') {
      const filters = Array.isArray(filterValue) ? filterValue : [filterValue];
      return filters.some(f => {
        const trimmedVal = val.trim();
        if (f === '1;') {
          return !trimmedVal || trimmedVal.startsWith('1;') || (!/^[1-8];/.test(trimmedVal) && !trimmedVal.toLowerCase().includes('transfer to party') && !LEGACY_S07_STATUS_REGEX.test(trimmedVal));
        }
        if (f === '7;') {
          return trimmedVal.startsWith('7;') || (!/^[1-8];/.test(trimmedVal) && !trimmedVal.toLowerCase().includes('transfer to party') && LEGACY_S07_STATUS_REGEX.test(trimmedVal));
        }
        if (f === '8;') {
          return trimmedVal.startsWith('8;') || trimmedVal.toLowerCase().includes('transfer to party');
        }
        return trimmedVal.startsWith(f) || trimmedVal === f;
      });
    }

    const set = getNormalizedFilterSet(columnId, filterValue, null);
    return set ? set.has(val) : false;
  }, []);

  const finalColumns = useMemo(() => columns.map(c => c.id === 'total_work_time'
    ? {
        ...c,
        filterFn: multiSelectFilter,
        sortingFn: (rowA, rowB) => {
          const map = workSessionMapRef.current;
          return Number(map?.[rowA.original?.id]?.totalSeconds || 0) - Number(map?.[rowB.original?.id]?.totalSeconds || 0);
        }
      }
    : { ...c, filterFn: multiSelectFilter }), [multiSelectFilter]);

  // Base stage dataset shared by quick-filter counts and table rows (single pass)
  const baseStageData = useMemo(() => {
    if (stageFilter === 'lead_dashboard' || stageFilter === 'dashboard' || stageFilter === 'hourly_work') {
      return [];
    }
    let result = (data || []).filter(lead => lead && lead.status !== 'DRAFT');
    if (stageFilter && stageFilter !== 'all') {
      result = result.filter(lead => matchesLeadPreviewStage(lead, stageFilter));
    }
    return result;
  }, [data, stageFilter]);

  const quickFilterCtx = useMemo(() => getISTDayWindow(Date.now()), [baseStageData]);

  const quickFilterCounts = useMemo(() => {
    const counts = {
      all: baseStageData.length,
      overdue: 0,
      today: 0,
      tomorrow: 0,
      stuck_7d: 0,
      updated_today: 0,
      updated_yesterday: 0,
      added_today: 0,
      unassigned: 0,
      s07_won: 0,
      s07_lost: 0,
      s07_hold: 0,
      s08_pending: 0,
      s08_frozen: 0
    };
    const ctx = quickFilterCtx;
    for (let i = 0; i < baseStageData.length; i++) {
      const lead = baseStageData[i];
      const st = String(lead.status || '');
      const stLower = st.toLowerCase();
      const fVal = lead.next_follow_up_date || lead.follow_up_date;
      const closed = isLeadClosedForFollowUp(st);

      if (!closed) {
        if (fVal) {
          const ts = Date.parse(fVal);
          if (Number.isFinite(ts)) {
            if (ts < ctx.nowMs) counts.overdue++;
            else if (ts >= ctx.todayStartMs && ts < ctx.todayEndMs) counts.today++;
            else if (ts >= ctx.todayEndMs && ts < ctx.tomorrowEndMs) counts.tomorrow++;
          }
        }
        const ref = lead.last_timestamp || lead.updated_at || lead.created_at;
        if (ref) {
          const ms = Date.parse(ref);
          if (Number.isFinite(ms) && Math.floor((ctx.nowMs - ms) / 86400000) >= 7) counts.stuck_7d++;
        }
      }

      if (isLeadUpdatedTodayIST(lead, ctx)) counts.updated_today++;
      if (isLeadUpdatedYesterdayIST(lead, ctx)) counts.updated_yesterday++;
      if (isLeadCreatedTodayIST(lead, ctx)) counts.added_today++;
      if (!lead.assigned_to) counts.unassigned++;

      if (stLower.includes('pending')) counts.s08_pending++;
      else counts.s08_frozen++;
      if (/\bwon\b|converted/i.test(st)) counts.s07_won++;
      if (/\blost\b|duplicate/i.test(st)) counts.s07_lost++;
      if (/\bhold\b/i.test(st)) counts.s07_hold++;
    }
    return counts;
  }, [baseStageData, quickFilterCtx]);

  // ⚡ PERF FIX: Pre-compile filter rules once — outside per-row loop — and short-circuit on first match/fail
  const stageFilteredData = useMemo(() => {
    // When viewing dashboards, bypass TanStack table row model generation completely to eliminate UI freeze
    if (stageFilter === 'lead_dashboard' || stageFilter === 'dashboard' || stageFilter === 'hourly_work') {
      return [];
    }

    let result = baseStageData;
    if (quickFilter && quickFilter !== 'all') {
      result = result.filter(lead => matchesQuickFilter(lead, quickFilter, quickFilterCtx));
    }

    // Apply Advanced Multi-Column Rules (with AND / OR short-circuit logic)
    const ruleKeys = Object.keys(filterRules).filter(k => filterRules[k]?.value && filterRules[k].value.trim() !== '');
    if (ruleKeys.length > 0) {
      // Pre-compile rules once: { key, condition, targetVal }
      const compiledRules = ruleKeys.map(key => ({
        key,
        condition: filterRules[key].condition || 'contains',
        targetVal: String(filterRules[key].value || '').toLowerCase().trim()
      }));
      const isOR = filterConditionType === 'OR';
      const tmMap = teamMemberMapRef.current;
      const currentFieldAssignMap = fieldAssignMapRef.current;
      const currentWorkSessionMap = workSessionMapRef.current;

      result = result.filter(lead => {
        for (let i = 0; i < compiledRules.length; i++) {
          const { key, condition, targetVal } = compiledRules[i];
          const cellVal = resolveLeadRuleFieldValue(lead, key, tmMap, currentFieldAssignMap, currentWorkSessionMap);

          let matches;
          if (isPhoneColumn(key)) {
            const found = cellVal.split(', ').some(phone => phone && phoneMatches(phone, targetVal, condition));
            matches = condition === 'not_equal' ? !found : found;
          } else switch (condition) {
            case 'start_with': matches = cellVal.startsWith(targetVal); break;
            case 'equal':      matches = cellVal === targetVal; break;
            case 'not_equal':  matches = cellVal !== targetVal; break;
            case 'contains':
            default:           matches = cellVal.includes(targetVal); break;
          }

          // ⚡ Short-circuit: AND fails on first mismatch; OR passes on first match
          if (isOR) {
            if (matches) return true;
          } else {
            if (!matches) return false;
          }
        }
        return !isOR; // AND: all passed → true; OR: none passed → false
      });
    }

    return result;
  }, [data, stageFilter, quickFilter, filterRules, filterConditionType]);

  // Cleanly reset any active column filters when navigating between stage tabs (skip initial mount/refresh)
  const isInitialMount = useRef(true);
  const prevStageRef = useRef(stageFilter);

  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      prevStageRef.current = stageFilter;
      return;
    }
    if (prevStageRef.current !== stageFilter) {
      prevStageRef.current = stageFilter;
      setColumnFilters([]);
      setFilterRules({});
      setQuickFilter('all');
      setAllRenderLimit(80);
      if (typeof window !== 'undefined') {
        try {
          localStorage.removeItem('crm_lead_table_column_filters');
          localStorage.removeItem('crm_lead_table_filter_rules');
          localStorage.removeItem('crm_lead_table_filter_condition');
        } catch (e) {}
      }
    }
  }, [stageFilter]);

  useEffect(() => {
    setPagination(current => current.pageIndex === 0 ? current : { ...current, pageIndex: 0 });
    setAllRenderLimit(250);
  }, [stageFilter, quickFilter, globalFilter, columnFilters, filterRules, filterConditionType]);

  const readLeadRow = useMemo(() => createLeadRowReader(finalColumns), [finalColumns]);
  const mobileFilteredData = useMemo(() => {
    if (!leadProfile.mobile) return stageFilteredData;
    const filters = columnFilters.filter(filter => finalColumns.some(column => (column.id || column.accessorKey) === filter.id) &&
      filter.value !== undefined && filter.value !== null &&
      (Array.isArray(filter.value) ? filter.value.length > 0 : filter.value !== ''));
    if (!String(globalFilter || '').trim() && !filters.length) return stageFilteredData;
    return stageFilteredData.filter((lead, index) => {
      const row = readLeadRow(lead, index);
      return customGlobalFilterFn(row, null, globalFilter) && filters.every(filter => multiSelectFilter(row, filter.id, filter.value));
    });
  }, [leadProfile.mobile, stageFilteredData, globalFilter, columnFilters, readLeadRow, customGlobalFilterFn, multiSelectFilter, finalColumns]);
  const mobilePage = useMemo(() => getMobileLeadPage(mobileFilteredData, pagination), [mobileFilteredData, pagination]);
  const filteredLeadRowsRef = useRef([]);
  const openLeadFromTable = useCallback((lead, mode) => {
    openLeadProfile(lead, mode, filteredLeadRowsRef.current);
  }, [openLeadProfile]);

  const handleRowDoubleClick = useCallback((e, lead) => {
    const target = e?.target;
    if (target?.closest?.('button, select, input, textarea, a, label, [role="button"]')) return;
    try {
      if (typeof window !== 'undefined') window.getSelection?.()?.removeAllRanges?.();
    } catch {}
    if (e?.shiftKey && canWrite !== false) {
      openLeadFromTable(lead, 'edit');
    } else {
      openLeadFromTable(lead, 'history');
    }
  }, [canWrite, openLeadFromTable]);

  const table = useReactTable({
    data: leadProfile.mobile ? mobilePage.rows : stageFilteredData,
    manualFiltering: leadProfile.mobile,
    manualPagination: leadProfile.mobile,
    rowCount: leadProfile.mobile ? mobileFilteredData.length : undefined,
    getRowId: lead => String(lead.id),
    columns: finalColumns,
    autoResetPageIndex: false,
    globalFilterFn: customGlobalFilterFn,
    getColumnCanGlobalFilter: column => column.id === 'lead_ref_id',
    enableColumnResizing: true,
    columnResizeMode: 'onChange',
    state: {
      globalFilter,
      columnFilters,
      columnVisibility,
      sorting,
      pagination: leadProfile.mobile ? mobilePage.pagination : pagination,
      columnOrder,
      columnSizing,
    },
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onSortingChange: setSorting,
    onPaginationChange: updater => setPagination(current => typeof updater === 'function'
      ? updater(leadProfile.mobile ? mobilePage.pagination : current) : updater),
    onColumnOrderChange: setColumnOrder,
    onColumnSizingChange: setColumnSizing,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    meta: {
      teamMembers,
      teamMemberMap,
      fieldAssignMap,
      workSessionMap,
      notesSummaryMap: hydratedNotesSummary,
      stages,
      userRole,
      userName,
      moduleAccess,
      userId,
      canWrite,
      primaryLeadAssignees,
      todayIst: quickFilterCtx.todayIst,
      nowMs: quickFilterCtx.nowMs,
      setPendingStatusChange,
      onOpenProfile: openLeadFromTable,
      onOpenWhatsapp: (lead) => {
        setWhatsappModalLead(lead);
      },
      onOpenEmail: (lead) => {
        setEmailModalLead(lead);
      },
      updateLeadInState: (processedLead) => {
        if (processedLead?.id) {
          localUpdatedLeadIdsRef.current.add(processedLead.id);
          const lid = String(processedLead.id);
          if (Array.isArray(processedLead.lead_notes) && processedLead.lead_notes.length > 0) {
            hydratedNotesMapRef.current.set(lid, processedLead.lead_notes);
            setHydratedNotesSummary(prev => ({
              ...prev,
              [lid]: {
                last_status: processedLead.last_status,
                latest_remark: processedLead.latest_remark,
                latest_emp_name: processedLead.latest_emp_name,
                completion_count: processedLead.completion_count,
                last_follow_up_duration: processedLead.last_follow_up_duration,
                last_timestamp: processedLead.last_timestamp
              }
            }));
          }
        }
        setData((current) => {
          return current.map(item => item.id === processedLead.id ? { ...item, ...processedLead } : item);
        });
        if (onLeadsChange) {
          onLeadsChange(processedLead);
        }
        if (processedLead) {
          upsertLeadsLocally([processedLead]);
        }
      }
    }
  });

  const tableScrollRef = useRef(null);
  const currentTableRows = table.getRowModel().rows;
  const renderedTableRows = currentTableRows.length > 80
    ? currentTableRows.slice(0, allRenderLimit)
    : currentTableRows;
  const renderedTableRowsLenRef = useRef(renderedTableRows.length);
  renderedTableRowsLenRef.current = renderedTableRows.length;
  const totalTableRowsLenRef = useRef(currentTableRows.length);
  totalTableRowsLenRef.current = currentTableRows.length;
  const scrollRafRef = useRef(0);

  // Progressive keep-loaded scrolling: rows already loaded stay in DOM permanently (zero flash/reload on scroll UP)
  const handleTableScroll = useCallback((e) => {
    const el = e?.currentTarget;
    if (!el || scrollRafRef.current) return;
    if (renderedTableRowsLenRef.current >= totalTableRowsLenRef.current) return;
    if (renderedTableRowsLenRef.current >= 1000) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const distToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distToBottom < 900) {
        setAllRenderLimit(prev => {
          const total = totalTableRowsLenRef.current;
          if (prev >= total || prev >= 1000) return prev;
          return Math.min(total, 1000, prev + 80);
        });
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
    };
  }, []);

  useEffect(() => {
    if (tableScrollRef.current) {
      tableScrollRef.current.scrollTop = 0;
    }
  }, [stageFilter, quickFilter, globalFilter, pagination.pageIndex, pagination.pageSize]);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  const visibleRowLeadIdsKey = renderedTableRows
    .map(r => r?.original?.id)
    .filter(Boolean)
    .join(',');

  // Hydrate missing lead_notes via tenant-scoped server action (immune to browser RLS glitches & survives async onComplete)
  const notesHydrationTargetIdsKey = (baseStageData.length > 0 && baseStageData.length <= 250)
    ? baseStageData.map(l => l?.id).filter(Boolean).join(',')
    : visibleRowLeadIdsKey;

  useEffect(() => {
    if (!notesHydrationTargetIdsKey) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    const checkedSet = checkedNoteLeadIdsRef.current;
    const notesCache = hydratedNotesMapRef.current;
    const currentRows = dataLatestRef.current || [];
    const currentById = new Map(currentRows.map(r => [String(r.id), r]));
    const ids = notesHydrationTargetIdsKey
      .split(',')
      .filter(id => {
        if (!id || checkedSet.has(id)) return false;
        const row = currentById.get(String(id));
        if (!row) return false;
        if (notesCache.has(String(id))) return false;
        return !Array.isArray(row.lead_notes) || row.lead_notes.length === 0;
      });
    if (ids.length === 0) return;

    const inFlight = ids.slice();
    inFlight.forEach(id => checkedSet.add(id));

    (async () => {
      try {
        const mergedMap = {};
        let allSucceeded = true;
        for (let i = 0; i < inFlight.length; i += 120) {
          if (!isMountedRef.current) {
            inFlight.slice(i).forEach(id => checkedSet.delete(id));
            return;
          }
          const slice = inFlight.slice(i, i + 120);
          const res = await getLeadNotesBatch(slice);
          if (!res?.success || !res.map || typeof res.map !== 'object') {
            allSucceeded = false;
            slice.forEach(id => checkedSet.delete(id));
            continue;
          }
          for (const [lid, list] of Object.entries(res.map)) {
            if (Array.isArray(list) && list.length > 0) {
              mergedMap[String(lid)] = list;
              notesCache.set(String(lid), list);
            }
          }
        }
        if (!allSucceeded && Object.keys(mergedMap).length === 0) return;
        if (!isMountedRef.current || Object.keys(mergedMap).length === 0) return;

        // Build lightweight summary patch ONLY for fetched rows (zero 52,671-row setData clone, zero TanStack re-filter/re-sort!)
        const tm = teamMembersLatestRef.current || [];
        const rowById = new Map((dataLatestRef.current || []).map(r => [String(r.id), r]));
        const summaryPatch = {};
        for (const [lid, fetchedNotes] of Object.entries(mergedMap)) {
          const item = rowById.get(lid);
          if (!item || !Array.isArray(fetchedNotes) || fetchedNotes.length === 0) continue;
          const processed = processLeads([{ ...item, lead_notes: fetchedNotes }], tm)[0];
          if (!processed) continue;
          summaryPatch[lid] = {
            last_status: processed.last_status,
            latest_remark: processed.latest_remark,
            latest_emp_name: processed.latest_emp_name,
            completion_count: processed.completion_count,
            last_follow_up_duration: processed.last_follow_up_duration,
            last_timestamp: processed.last_timestamp
          };
        }
        if (Object.keys(summaryPatch).length > 0 && isMountedRef.current) {
          setHydratedNotesSummary(prev => ({ ...prev, ...summaryPatch }));
        }
      } catch (err) {
        inFlight.forEach(id => checkedSet.delete(id));
        console.warn('Visible lead notes hydration skipped:', err?.message || err);
      }
    })();
  }, [notesHydrationTargetIdsKey]);

  useEffect(() => {
    if (!visibleRowLeadIdsKey) return;
    const fetchedSet = fetchedFieldIdsRef.current;
    const ids = visibleRowLeadIdsKey
      .split(',')
      .filter(id => id && !fetchedSet.has(id));
    if (ids.length === 0) return;

    ids.forEach(id => fetchedSet.add(id));

    getLeadFieldAssignmentSummaries(ids)
      .then(summaryMap => {
        if (!isMountedRef.current || !summaryMap || typeof summaryMap !== 'object') return;
        if (Object.keys(summaryMap).length > 0) {
          setFieldAssignMap(prev => ({ ...prev, ...summaryMap }));
        }
      })
      .catch(() => {
        ids.forEach(id => fetchedSet.delete(id));
      });
  }, [visibleRowLeadIdsKey]);

  useEffect(() => {
    if (!visibleRowLeadIdsKey) return;
    const fetchedSet = fetchedWorkIdsRef.current;
    const ids = visibleRowLeadIdsKey
      .split(',')
      .filter(id => id && !fetchedSet.has(id));
    if (ids.length === 0) return;

    ids.forEach(id => fetchedSet.add(id));

    fetch('/api/leads/work-session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'batch',
        leadIds: ids,
        tenantId: resolvedWorkTenantId
      })
    })
      .then(r => r.json())
      .then(res => {
        if (!isMountedRef.current || !res?.success || !res.map || typeof res.map !== 'object') return;
        if (Object.keys(res.map).length > 0) {
          setWorkSessionMap(prev => ({ ...prev, ...res.map }));
        }
      })
      .catch(() => {
        ids.forEach(id => fetchedSet.delete(id));
      });
  }, [visibleRowLeadIdsKey, resolvedWorkTenantId]);

  // Hydrate full-tenant work session summaries once when any Work Session column filter is opened or active
  useEffect(() => {
    const workFilterCols = new Set(['last_work_check_in', 'last_work_check_out', 'total_work_time']);
    const hasActiveWorkFilter = (columnFilters || []).some(
      f => workFilterCols.has(f.id) && f.value !== undefined && f.value !== null && (Array.isArray(f.value) ? f.value.length > 0 : f.value !== '')
    );
    if (!workFilterCols.has(activeFilterColumn) && !hasActiveWorkFilter) return;
    if (loadedAllWorkSummariesRef.current) return;

    loadedAllWorkSummariesRef.current = true;
    let active = true;
    const qs = new URLSearchParams({
      mode: 'all_summaries',
      tenantId: resolvedWorkTenantId
    }).toString();

    fetch(`/api/leads/work-session?${qs}`, { cache: 'no-store' })
      .then(r => r.json())
      .then(res => {
        if (!active || !res?.success || !res.map || typeof res.map !== 'object') {
          if (!active) return;
          loadedAllWorkSummariesRef.current = false;
          return;
        }
        Object.keys(res.map).forEach(id => fetchedWorkIdsRef.current.add(id));
        setWorkSessionMap(prev => ({ ...res.map, ...prev }));
        if ((columnFiltersRef.current || []).some(f => workFilterCols.has(f.id))) {
          setColumnFilters(prev => [...prev]);
        }
      })
      .catch(() => {
        if (active) loadedAllWorkSummariesRef.current = false;
      });

    return () => {
      active = false;
    };
  }, [activeFilterColumn, columnFilters, resolvedWorkTenantId]);

  // Dedicated LocalDB (IndexedDB) 0ms instant hydrate + Delta Sync (60s interval) for Work Sessions & Field Person Assign
  useEffect(() => {
    const scope = buildLeadMetaScope(resolvedWorkTenantId);
    let cancelled = false;

    const runDeltaSync = async () => {
      if (deltaSyncInFlightRef.current) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      deltaSyncInFlightRef.current = true;
      try {
        const params = { tenantId: resolvedWorkTenantId };
        if (workLastSyncedAtRef.current) params.workSince = workLastSyncedAtRef.current;
        if (fieldLastSyncedAtRef.current) params.fieldSince = fieldLastSyncedAtRef.current;
        const qs = new URLSearchParams({ mode: 'delta_meta', ...params }).toString();
        const res = await fetch(`/api/leads/work-session?${qs}`, { cache: 'no-store' }).then(r => r.json());
        if (cancelled || !res?.success) return;

        if (res.work?.success) {
          const wMap = res.work.map || {};
          const wKeys = Object.keys(wMap);
          wKeys.forEach(id => fetchedWorkIdsRef.current.add(id));
          if (res.work.isFullSync) {
            loadedAllWorkSummariesRef.current = true;
          }
          if (wKeys.length > 0) {
            setWorkSessionMap(prev => ({ ...prev, ...wMap }));
          }
          if (res.work.serverNowIso) {
            workLastSyncedAtRef.current = res.work.serverNowIso;
          }
          upsertCachedWorkSessions(resolvedWorkTenantId, wMap, res.work.serverNowIso);
        }

        if (res.field?.success) {
          const fMap = res.field.map || {};
          const fKeys = Object.keys(fMap);
          fKeys.forEach(id => fetchedFieldIdsRef.current.add(id));
          if (fKeys.length > 0) {
            setFieldAssignMap(prev => ({ ...prev, ...fMap }));
          }
          if (res.field.serverNowIso) {
            fieldLastSyncedAtRef.current = res.field.serverNowIso;
          }
          upsertCachedFieldAssignments(resolvedWorkTenantId, fMap, res.field.serverNowIso);
        }
      } catch {
        // Fail-open silently; visible-row fallbacks keep table operational
      } finally {
        deltaSyncInFlightRef.current = false;
      }
    };

    const bootstrapLocalAndSync = async () => {
      if (lastMetaScopeRef.current !== scope) {
        lastMetaScopeRef.current = scope;
        const cached = await loadCachedLeadMeta(resolvedWorkTenantId);
        if (cancelled) return;

        const wKeys = Object.keys(cached.workMap || {});
        if (wKeys.length > 0) {
          wKeys.forEach(id => fetchedWorkIdsRef.current.add(id));
          setWorkSessionMap(prev => ({ ...cached.workMap, ...prev }));
        }
        if (cached.workLastSyncedAt) {
          workLastSyncedAtRef.current = cached.workLastSyncedAt;
          loadedAllWorkSummariesRef.current = true;
        }

        const fKeys = Object.keys(cached.fieldMap || {});
        if (fKeys.length > 0) {
          fKeys.forEach(id => fetchedFieldIdsRef.current.add(id));
          setFieldAssignMap(prev => ({ ...cached.fieldMap, ...prev }));
        }
        if (cached.fieldLastSyncedAt) {
          fieldLastSyncedAtRef.current = cached.fieldLastSyncedAt;
        }
      }

      await runDeltaSync();
    };

    const bootTimer = setTimeout(() => {
      bootstrapLocalAndSync();
    }, 60);

    const deltaInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      runDeltaSync();
    }, 60 * 1000);

    return () => {
      cancelled = true;
      clearTimeout(bootTimer);
      clearInterval(deltaInterval);
    };
  }, [resolvedWorkTenantId]);

  useEffect(() => {
    if (process.env.NODE_ENV === 'production') return;
    markLeadStartupTiming('table-committed', {
      count: data.length, sourceCount: initialData.length,
      visibleRows: table.getRowModel().rows.length, pageSize: table.getState().pagination.pageSize
    });
  }, [data, initialData.length, table]);

  const otherColumnFiltersKey = useMemo(() => {
    if (!activeFilterColumn) return '';
    return JSON.stringify(
      (columnFilters || []).filter(f =>
        f.id !== activeFilterColumn && f.value !== undefined && f.value !== null &&
        (Array.isArray(f.value) ? f.value.length > 0 : f.value !== '')
      )
    );
  }, [activeFilterColumn, columnFilters]);

  const getUniqueValues = useCallback((columnId, globalOverride = undefined, otherFiltersJson = undefined) => {
    const formatDateTime = (val) => formatISTDateTimeDisplay(val);

    let candidateRows = leadProfile.mobile ? stageFilteredData.map(readLeadRow) : table.getCoreRowModel().rows;

    // Apply global filter to candidate rows if present
    const currentGlobalFilter = globalOverride !== undefined ? globalOverride : table.getState().globalFilter;
    if (currentGlobalFilter && String(currentGlobalFilter).trim() !== '') {
      candidateRows = candidateRows.filter(row => customGlobalFilterFn(row, null, currentGlobalFilter));
    }

    // Apply all OTHER active column filters except this columnId
    let otherFilters = [];
    if (typeof otherFiltersJson === 'string' && otherFiltersJson.length > 0) {
      try {
        otherFilters = JSON.parse(otherFiltersJson);
      } catch {
        otherFilters = [];
      }
    } else if (otherFiltersJson === undefined) {
      const activeColumnFilters = columnFiltersRef.current || [];
      otherFilters = activeColumnFilters.filter(f =>
        f.id !== columnId && f.value !== undefined && f.value !== null &&
        (Array.isArray(f.value) ? f.value.length > 0 : f.value !== '')
      );
    }

    if (otherFilters.length > 0) {
      candidateRows = candidateRows.filter(row => 
        otherFilters.every(f => multiSelectFilter(row, f.id, f.value))
      );
    }

    const tmMap = teamMemberMapRef.current;
    const teamMembersList = teamMembersRef.current;
    const currentFieldAssignMap = fieldAssignMapRef.current;
    const currentWorkSessionMap = workSessionMapRef.current;
    const uniqueSet = new Set();

    for (let i = 0; i < candidateRows.length; i++) {
      const row = candidateRows[i];
      let formattedVal = '';
      if (columnId === 'assigned_to') {
        const val = row.original[columnId];
        formattedVal = tmMap ? (tmMap.get(val) || (val ? 'Unknown' : 'Open Lead (Unassigned)')) : val;
      } else if (columnId === 'field_person_assign') {
        const hydrated = currentFieldAssignMap?.[row.original.id];
        formattedVal = hydrated?.field_person_name || row.original.field_person_name || row.original.field_person || 'Not Assigned';
      } else if (columnId === 'total_work_time') {
        formattedVal = getWorkDurationBucket(currentWorkSessionMap?.[row.original.id]);
      } else if (columnId === 'last_follow_up_duration') {
        formattedVal = formatFollowUpDuration(formattedVal);
      } else if (columnId === 'state_name') {
        formattedVal = normalizeStateName(row.original.state_name || row.original.state || row.original.business_state);
      } else if (columnId === 'district_name') {
        formattedVal = normalizeDistrictName(row.original.district_name || row.original.district || row.original.business_district);
      } else if (columnId === 'city_name') {
        formattedVal = normalizeCityName(row.original.city_name || row.original.city || row.original.business_city);
      } else if (columnId === 'latest_emp_name' || columnId === 'entry_by' || columnId === 'created_by') {
        formattedVal = normalizeEmployeeName(row.original[columnId], teamMembersList);
      } else if (columnId === 'last_timestamp' || columnId === 'next_follow_up_date') {
        formattedVal = formatDateTime(row.original[columnId]);
      } else if (columnId === 'lead_date') {
        const val = row.original[columnId];
        if (val) {
          try {
            const parts = val.split('-');
            if (parts.length === 3) {
              formattedVal = `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
            } else {
              formattedVal = val;
            }
          } catch (e) {
            formattedVal = val;
          }
        }
      } else {
        const val = row.getValue(columnId);
        formattedVal = (val !== null && val !== undefined && val !== '') ? String(val) : '';
      }
      if (formattedVal && isPhoneColumn(columnId)) {
        for (const phone of formattedVal.split(', ')) uniqueSet.add(phone);
      } else if (formattedVal) {
        uniqueSet.add(formattedVal);
      }
    }

    if (columnId === 'total_work_time') {
      return WORK_DURATION_BUCKETS.filter(b => uniqueSet.has(b));
    }

    return Array.from(uniqueSet).sort(FAST_CASE_COLLATOR.compare);
  }, [leadProfile.mobile, stageFilteredData, readLeadRow, table, customGlobalFilterFn, multiSelectFilter]);

  const activeColumnUniqueValues = useMemo(() => {
    if (!activeFilterColumn) return [];
    return getUniqueValues(activeFilterColumn, globalFilter, otherColumnFiltersKey);
  }, [activeFilterColumn, globalFilter, otherColumnFiltersKey, getUniqueValues]);

  const filteredActiveColumnValues = useMemo(() => {
    if (!filterSearchText.trim()) return activeColumnUniqueValues;
    const query = filterSearchText.toLowerCase().trim();
    if (isPhoneColumn(activeFilterColumn)) return activeColumnUniqueValues.filter(phone => phoneMatches(phone, query, 'contains'));
    return activeColumnUniqueValues.filter(v => v.toLowerCase().includes(query));
  }, [activeColumnUniqueValues, filterSearchText, activeFilterColumn]);

  const buildLeadExportData = (targetLeads) => {
    if (!targetLeads || targetLeads.length === 0) {
      alert('No data to export');
      return null;
    }
    const headers = [
      'Lead ID', 'Lead Date', 'Our Company', 'Lead Source', 'Source Name',
      'Entry By', 'Created By', 'Assigned To',
      'Business Type', 'Business Name', 'Business GST', 'Client Status',
      'Business Contact in AIO', 'Business Mail in AIO',
      'CP Name in AIO', 'CP Mobile in AIO', 'CP Mail in AIO',
      'State', 'District', 'PIN Code', 'Location Name', 'Tehsil Name', 'Block Name', 'Lead Priority Type', 'Full Address',
      'Requirement', 'Investment', 'Buying Timeline', 'Status', 'Last Status',
      'Last Timestamp', 'Next Follow-up Date', 'Remarks',
      'Emp Name', 'Actual Completion of Count', 'Last Follow-UP Duration'
    ];

    const tmMap = teamMemberMapRef.current;
    const rows = targetLeads.map(d => {
      const bContact = [d.business_contact_1, d.business_contact_2, d.business_alt_1, d.business_alt_2].filter(Boolean).join(' | ');
      const bMail = [d.business_email_1, d.business_email_2, d.business_alt_email_1, d.business_alt_email_2].filter(Boolean).join(' | ');
      const cpName = [d.name, d.cp2_name, d.cp3_name].filter(Boolean).join(' | ');
      const cpMobile = [
        d.phone, d.cp1_mobile_1, d.cp1_mobile_2, d.cp1_alt_1, d.cp1_alt_2,
        d.cp2_mobile_1, d.cp2_mobile_2, d.cp2_alt_1, d.cp2_alt_2,
        d.cp3_mobile_1, d.cp3_mobile_2, d.cp3_alt_1, d.cp3_alt_2
      ].filter(Boolean).join(' | ');
      const cpMail = [
        d.email, d.cp1_email_2,
        d.cp2_email_1, d.cp2_email_2,
        d.cp3_email_1, d.cp3_email_2
      ].filter(Boolean).join(' | ');
      const assignedName = d.assigned_to ? (tmMap?.get(d.assigned_to) || d.assigned_to) : 'Unassigned';

      return [
        d.lead_ref_id || d.id,
        d.lead_date || '',
        d.our_company || '',
        d.source || '',
        d.source_name || '',
        d.entry_by || '',
        d.created_by || '',
        assignedName,
        d.business_type || '',
        d.company || '',
        d.business_gst || '',
        d.client_status || '',
        bContact,
        bMail,
        cpName,
        cpMobile,
        cpMail,
        d.state_name || '',
        d.district_name || '',
        d.pin_code || '',
        d.city_name || '',
        d.tehsil_name || '',
        d.block_name || '',
        d.priority || '',
        d.address || '',
        d.requirement || '',
        d.investment || '',
        d.buying_timeline || '',
        d.status || '',
        (hydratedNotesSummary[String(d.id)]?.last_status ?? d.last_status) || '',
        formatISTDateTimeDisplay(hydratedNotesSummary[String(d.id)]?.last_timestamp ?? d.last_timestamp),
        formatISTDateTimeDisplay(d.next_follow_up_date),
        (hydratedNotesSummary[String(d.id)]?.latest_remark ?? d.latest_remark) || '',
        (hydratedNotesSummary[String(d.id)]?.latest_emp_name ?? d.latest_emp_name) || '',
        Number((hydratedNotesSummary[String(d.id)]?.completion_count ?? d.completion_count) || 0),
        formatFollowUpDuration(hydratedNotesSummary[String(d.id)]?.last_follow_up_duration ?? d.last_follow_up_duration)
      ];
    });

    return { headers, rows };
  };

  const downloadRowsAsCsv = (targetLeads, suffix = '') => {
    const data = buildLeadExportData(targetLeads);
    if (!data) return;

    const csvContent = [
      data.headers.map(escapeCsvValue).join(','),
      ...data.rows.map(row => row.map(escapeCsvValue).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const istToday = formatISTDateKey(new Date().toISOString()) || 'export';
    link.href = url;
    link.setAttribute('download', `leads_export_${istToday}${suffix ? `_${suffix}` : ''}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportToCSV = () => {
    if (!strictCanExport) {
      alert('Permission Denied: You do not have permission to export leads data.');
      return;
    }
    // Export ALL filtered rows (never just the current paginated page)
    const allFilteredRows = leadProfile.mobile
      ? mobileFilteredData
      : table.getFilteredRowModel().rows.map(r => r.original);
    downloadRowsAsCsv(allFilteredRows, '');
  };

  const exportToExcel = async () => {
    if (!strictCanExport) {
      alert('Permission Denied: You do not have permission to export leads data.');
      return;
    }
    const allFilteredRows = leadProfile.mobile
      ? mobileFilteredData
      : table.getFilteredRowModel().rows.map(r => r.original);
    const data = buildLeadExportData(allFilteredRows);
    if (!data) return;

    const istToday = formatISTDateKey(new Date().toISOString()) || 'export';
    await downloadExcelRows({
      filename: `leads_export_${istToday}.xlsx`,
      sheetName: 'Leads',
      headers: data.headers,
      rows: data.rows
    });
  };

  const handleDownloadLeadTemplate = async () => {
    if (!strictCanImport) return;
    const todayIST = formatISTDateKey(new Date().toISOString()) || '2026-01-01';
    await downloadExcelTemplate({
      filename: 'leads_import_template.xlsx',
      sheetName: 'Leads',
      columns: [
        { header: 'Lead Date', key: 'lead_date' },
        { header: 'Our Company', key: 'our_company' },
        { header: 'Lead Source', key: 'source' },
        { header: 'Source Name', key: 'source_name' },
        { header: 'Business Type', key: 'business_type' },
        { header: 'Business Name', key: 'company', required: true },
        { header: 'Business GST', key: 'business_gst' },
        { header: 'Client Status', key: 'client_status' },
        { header: 'Business Contact 1', key: 'business_contact_1' },
        { header: 'CP Name in AIO', key: 'name', required: true },
        { header: 'CP Mobile in AIO', key: 'phone', required: true },
        { header: 'CP Mail in AIO', key: 'email' },
        { header: 'State', key: 'state_name' },
        { header: 'District', key: 'district_name' },
        { header: 'Location Name', key: 'city_name' },
        { header: 'PIN Code', key: 'pin_code' },
        { header: 'Full Address', key: 'address' },
        { header: 'Status', key: 'status' },
        { header: 'Lead Priority Type', key: 'priority' },
        { header: 'Deal Value', key: 'deal_value' },
        { header: 'Requirement', key: 'requirement' },
        { header: 'Investment', key: 'investment' },
        { header: 'Buying Timeline', key: 'buying_timeline' }
      ],
      sampleRows: [
        {
          lead_date: todayIST,
          our_company: userCompany || 'NSMLR',
          source: 'IndiaMART',
          source_name: 'Portal Enquiry',
          business_type: 'Dealer',
          company: 'Sample Agro Traders',
          business_gst: '03ABCDE1234F1Z5',
          client_status: 'None',
          business_contact_1: '9876543210',
          name: 'Rajesh Sharma',
          phone: '9876543210',
          email: 'rajesh@sampleagro.in',
          state_name: 'Punjab',
          district_name: 'Ludhiana',
          city_name: 'Khanna',
          pin_code: '141401',
          address: 'GT Road, Near Bus Stand',
          status: '1;01>New Stage>New Lead',
          priority: 'LP03: Medium',
          deal_value: 250000,
          requirement: 'Rotavator 7ft',
          investment: '5-10 Lakhs',
          buying_timeline: 'Within 30 Days'
        }
      ],
      instructions: [
        'Columns marked with * are required for clean lead creation.',
        'Mobile, GST, and PIN Code columns are pre-formatted as Text (@) so Excel preserves exact digits.',
        'Replace or delete the sample row before uploading.',
        'Save as .xlsx or .csv and upload via the Import dialog.'
      ]
    });
  };

  const importParsedLeadRows = async (rows, sourceLabel = 'file') => {
    const importedLeads = [];
    const todayIST = formatISTDateKey(new Date().toISOString());
    const dateStr = todayIST.replace(/-/g, '');
    const { count: baseCount } = await supabase.from('leads').select('*', { count: 'exact', head: true });
    let seqCounter = baseCount || 0;

    for (const row of rows) {
      seqCounter++;
      const seq = String(seqCounter).padStart(7, '0');
      const rawCompany = String(row['Business Name'] || row['Company'] || row['company'] || '').trim();
      const rawName = String(row['CP Name in AIO'] || row['Name'] || row['name'] || rawCompany || 'Unknown').split('|')[0].trim();
      const rawPhone = String(row['CP Mobile in AIO'] || row['Phone'] || row['phone'] || '').split('|')[0];
      const rawBizPhone = String(row['Business Contact in AIO'] || row['Business Contact 1'] || '').split('|')[0];
      const rawEmail = String(row['CP Mail in AIO'] || row['Email'] || row['email'] || '').split('|')[0].trim();
      const newLead = {
        lead_ref_id: `${dateStr}${seq}`,
        lead_date: String(row['Lead Date'] || todayIST).trim(),
        our_company: String(row['Our Company'] || userCompany || 'NSMLR').trim(),
        entry_by: userName || 'Staff',
        created_by: userName || 'Staff',
        name: rawName,
        company: rawCompany,
        business_type: String(row['Business Type'] || '').trim(),
        business_gst: String(row['Business GST'] || '').trim().toUpperCase(),
        client_status: String(row['Client Status'] || 'None').trim(),
        phone: cleanContactFieldForSave(rawPhone) || '',
        business_contact_1: cleanContactFieldForSave(rawBizPhone) || '',
        email: rawEmail,
        status: String(row['Status'] || row['status'] || '1;01>New Stage>New Lead').trim(),
        priority: String(row['Lead Priority Type'] || row['Priority'] || row['priority'] || 'LP03: Medium').trim(),
        deal_value: Number(row['Deal Value'] || row['deal_value'] || 0) || 0,
        source: String(row['Lead Source'] || row['Source'] || row['source'] || 'Other').trim(),
        source_name: String(row['Source Name'] || '').trim(),
        state_name: String(row['State'] || '').trim(),
        district_name: String(row['District'] || '').trim(),
        city_name: String(row['Location Name'] || '').trim(),
        pin_code: String(row['PIN Code'] || '').trim(),
        address: String(row['Full Address'] || '').trim(),
        requirement: String(row['Requirement'] || '').trim(),
        investment: String(row['Investment'] || '').trim(),
        buying_timeline: String(row['Buying Timeline'] || '').trim(),
      };

      const { data: ins, error } = await supabase.from('leads').insert([newLead]).select();
      if (!error && ins && ins.length > 0) {
        importedLeads.push(ins[0]);
      }
    }

    if (importedLeads.length > 0) {
      const processed = processLeads(importedLeads, teamMembers);
      setData(curr => [...processed, ...curr]);
      upsertLeadsLocally(processed).catch(() => {});
      if (onLeadsChange) onLeadsChange(processed);
    }

    setIsImporting(false);
    setShowLeadImportModal(false);
    try {
      await logAuditAction('Import Leads', `Imported ${importedLeads.length} leads via ${sourceLabel} file`);
    } catch (e) {
      console.error('Audit Log failed', e);
    }
    alert(`Successfully imported ${importedLeads.length} leads!`);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleFileUpload = async (e) => {
    if (!strictCanImport) {
      alert('Permission Denied: You do not have permission to import leads data.');
      return;
    }
    const file = e?.target?.files?.[0] || (typeof File !== 'undefined' && e instanceof File ? e : null);
    if (!file) return;
    setIsImporting(true);

    const lowerName = String(file.name || '').toLowerCase();
    if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
      try {
        const ExcelJS = (await import('exceljs')).default;
        const workbook = new ExcelJS.Workbook();
        const arrayBuffer = await file.arrayBuffer();
        await workbook.xlsx.load(arrayBuffer);
        const worksheet = workbook.worksheets[0];
        if (!worksheet) {
          throw new Error('No worksheet found in the Excel file.');
        }

        const worksheetHeaders = [];
        worksheet.getRow(1).eachCell((cell, colNumber) => {
          const rawHeader = cell.value !== null && cell.value !== undefined ? String(cell.value).trim() : '';
          worksheetHeaders[colNumber] = rawHeader.replace(/\s*\*$/, '').trim();
        });

        const rows = [];
        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return;
          const rowData = {};
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const header = worksheetHeaders[colNumber];
            if (!header) return;
            let val = cell.value;
            if (val instanceof Date) {
              val = val.toISOString().split('T')[0];
            } else if (val && typeof val === 'object') {
              if (val.text !== undefined) val = val.text;
              else if (val.result !== undefined) val = val.result;
              else if (Array.isArray(val.richText)) val = val.richText.map(t => t.text || '').join('');
              else val = String(val);
            }
            rowData[header] = val !== null && val !== undefined ? String(val).trim() : '';
          });
          if (Object.values(rowData).some(v => v !== '')) {
            rows.push(rowData);
          }
        });

        if (rows.length === 0) {
          setIsImporting(false);
          alert('The selected Excel file has no data rows.');
          if (fileInputRef.current) fileInputRef.current.value = '';
          return;
        }

        await importParsedLeadRows(rows, 'Excel');
      } catch (err) {
        setIsImporting(false);
        alert('Error parsing Excel file: ' + (err?.message || err));
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
      return;
    }

    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        try {
          await importParsedLeadRows(results.data || [], 'CSV');
        } catch (err) {
          setIsImporting(false);
          alert('Error importing CSV: ' + (err?.message || err));
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      },
      error: (error) => {
        setIsImporting(false);
        alert('Error parsing CSV: ' + error.message);
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    });
  };

  const handleDirectStatusChange = async (lead, newStatus) => {
    const supabase = createClient();
    const leadsAccess = moduleAccess?.leads || {};
    


    const cleanOldStatus = (!lead.status || lead.status === 'None' || lead.status === 'null' || lead.status.toLowerCase() === 'new' || lead.status.toLowerCase() === 'pending') 
      ? '01 - New Stage' 
      : lead.status;
    const oldStatus = cleanOldStatus;
    let updates = { status: newStatus };
    let noteText = `Status changed from ${oldStatus} to ${newStatus}`;

    // Desktop and mobile stage changes use the same primary reporting handoff.
    if (userRole !== 'admin' && userRole !== 'Admin' && !leadsAccess.is_manager) {
      if (!getLeadStageAccess({ role: userRole, module_access: moduleAccess }, newStatus).view) {
        const primary = getPrimaryLeadHandoff(lead, newStatus, teamMembers);
        if (primary) {
          noteText += ` (Handed off to Primary Reporting Person: ${primary.emp_name || primary.email}; pending claim)`;
        } else {
          updates.assigned_to = null;
          noteText += ` (Auto-released to Pool)`;
        }
      }
    }
    
    const nowIso = new Date().toISOString();
    const newNote = {
      id: `local_note_${Date.now()}`,
      lead_id: lead.id,
      note_text: noteText,
      created_by: userName || 'System',
      created_at: nowIso
    };

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const check = canPerformOfflineAction('leadStatusUpdate');
      if (!check.allowed) {
        showSyncToast(check.reason, 'error', 6000);
        return;
      }
      await enqueueOfflineAction('update', 'lead', { ...updates, id: lead.id, updated_at: nowIso, last_timestamp: nowIso, latest_remark: noteText, noteText });
      showSyncToast(`⚡ Offline: Status updated to ${newStatus}. Saved locally in Sync Center & will auto-sync!`, 'info', 4500);
      const updatedRawLead = {
        ...lead,
        ...updates,
        updated_at: nowIso,
        last_timestamp: nowIso,
        latest_remark: noteText,
        is_offline_pending: true,
        lead_notes: [newNote, ...(lead.lead_notes || [])]
      };
      const processed = processLeads([updatedRawLead], teamMembers)[0];
      updateLeadInState(processed);
      return;
    }

    try {
      const { error: updateError } = await supabase.from('leads').update(updates).eq('id', lead.id);
      if (updateError) throw updateError;
      
      const actor = userName || 'System';
      const { data: insertedNote, error: noteError } = await supabase.from('lead_notes').insert([{ lead_id: lead.id, note_text: noteText, created_by: actor }]).select().single();
      if (noteError) {
        console.error("Error creating status note:", noteError.message);
      }

      try {
        await logAuditAction('Stage Changed', `Changed status/stage of lead "${lead.company || lead.name || lead.lead_ref_id || lead.id}" to "${newStatus}"`);
      } catch (e) {
        console.error('Audit Log failed', e);
      }

      showSyncToast(`✅ Saved to Supabase: Status updated to ${newStatus}!`, 'success', 3500);
      
      const updatedRawLead = {
        ...lead,
        ...updates,
        updated_at: nowIso,
        last_timestamp: nowIso,
        latest_remark: noteText,
        is_offline_pending: false,
        lead_notes: [insertedNote || newNote, ...(lead.lead_notes || [])]
      };
      const processed = processLeads([updatedRawLead], teamMembers)[0];
      updateLeadInState(processed);
      
      // Trigger WhatsApp and Email automations (non-blocking)
      triggerWhatsappAutomationForStage(lead.id, newStatus).then(res => {
        if (!res.success) {
          console.warn("WhatsApp automation not triggered:", res.message || res.error);
        }
      }).catch(err => {
        console.error("WhatsApp trigger error:", err);
      });
      triggerEmailAutomationForStage(lead.id, newStatus).catch(() => {});
    } catch (netErr) {
      console.warn('Network direct status change failed, fallback to offline:', netErr);
      const check = canPerformOfflineAction('leadStatusUpdate');
      if (!check.allowed) {
        showSyncToast(check.reason, 'error', 6000);
        return;
      }
      await enqueueOfflineAction('update', 'lead', { ...updates, id: lead.id, updated_at: nowIso, last_timestamp: nowIso, latest_remark: noteText, noteText });
      showSyncToast(`⚠️ Cloud save failed (${netErr?.message || 'Network issue'}). Saved in Offline Sync Center & auto-syncing!`, 'warning', 6000);
      const updatedRawLead = {
        ...lead,
        ...updates,
        is_offline_pending: true,
        lead_notes: [newNote, ...(lead.lead_notes || [])]
      };
      const processed = processLeads([updatedRawLead], teamMembers)[0];
      updateLeadInState(processed);
    }
  };

  const { leadTableColumns, leadTableVisibleKeys, filterableRuleColumns } = useMemo(() => {
    const configurableCols = table.getAllLeafColumns().filter(c => c.id !== 'actions' && c.id !== 'select');
    const ruleCols = configurableCols.filter(c => !['edit', 'whatsapp', 'remarks_reschedule', 'stage_aging'].includes(c.id));
    return {
      leadTableColumns: configurableCols.map(c => ({
        key: c.id,
        label: typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id
      })),
      leadTableVisibleKeys: configurableCols.filter(c => c.getIsVisible()).map(c => c.id),
      filterableRuleColumns: ruleCols.map(c => ({
        key: c.id,
        label: typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id
      }))
    };
  }, [table, columnVisibility, columnOrder]);

  const desktopFilteredRowModel = leadProfile.mobile ? null : table.getFilteredRowModel();
  const filteredLeadRows = useMemo(() => {
    if (leadProfile.mobile) return mobileFilteredData;
    try {
      return desktopFilteredRowModel ? desktopFilteredRowModel.rows.map(r => r.original) : [];
    } catch (e) {
      return data || [];
    }
  }, [leadProfile.mobile, mobileFilteredData, desktopFilteredRowModel, data]);
  filteredLeadRowsRef.current = filteredLeadRows;

  // Keep Prev/Next working even after changing a lead's stage removes it from the current stage tab
  const navRowsForProfile = useMemo(() => {
    if (Array.isArray(profileNavQueue) && profileNavQueue.length > 0 && selectedLead) {
      return profileNavQueue;
    }
    return filteredLeadRows;
  }, [profileNavQueue, filteredLeadRows, selectedLead]);

  const selectedLeadIndex = useMemo(() => {
    if (!selectedLead || !navRowsForProfile || navRowsForProfile.length === 0) return -1;
    return navRowsForProfile.findIndex(l => l.id === selectedLead.id);
  }, [selectedLead, navRowsForProfile]);

  const hasPrevLead = selectedLeadIndex > 0;
  const hasNextLead = selectedLeadIndex >= 0 && selectedLeadIndex < navRowsForProfile.length - 1;

  const resolveLatestLeadById = (fallbackLead) => {
    if (!fallbackLead?.id) return fallbackLead;
    return data.find(item => item.id === fallbackLead.id) || fallbackLead;
  };

  const handlePrevLead = () => {
    if (selectedLeadIndex > 0) {
      const prevRaw = resolveLatestLeadById(navRowsForProfile[selectedLeadIndex - 1]);
      const processed = processLeads([prevRaw], teamMembers)[0] || prevRaw;
      openLeadProfile(processed, profileMode, navRowsForProfile);
    }
  };

  const handleNextLead = () => {
    if (selectedLeadIndex >= 0 && selectedLeadIndex < navRowsForProfile.length - 1) {
      const nextRaw = resolveLatestLeadById(navRowsForProfile[selectedLeadIndex + 1]);
      const processed = processLeads([nextRaw], teamMembers)[0] || nextRaw;
      openLeadProfile(processed, profileMode, navRowsForProfile);
    }
  };

  const restoredProfileDraft = restoredProfile?.leadId === selectedLead?.id
    ? restoredProfile?.draft
    : undefined;
  const onMinimizeProfile = selectedLead?.id && (!minimizedLeadDock || minimizedLeadDock.ready)
    ? minimizeLeadProfile
    : undefined;
  const leadProfileDock = !minimizedLeadDock && localMinimizedProfiles.length > 0 ? (
    <MinimizedLeadProfiles
      profiles={localMinimizedProfiles}
      onRestore={restoreLocalMinimizedProfile}
      onClose={id => setLocalMinimizedProfiles(current => current.filter(profile => profile.id !== id))}
    />
  ) : null;

  if (stageFilter === 'lead_dashboard' || stageFilter === 'dashboard' || stageFilter === 'hourly_work') {
    return (
      <div data-spc-module-theme className="lead-dashboard-workspace">
        <LeadDashboard
          leads={initialData}
          teamMembers={teamMembers}
          userRole={userRole}
          userId={userId}
          userName={userName}
          moduleAccess={moduleAccess}
          defaultTab={stageFilter === 'hourly_work' ? 'hourly' : undefined}
          onNavigateStage={(stg) => {
            if (onStageChange) onStageChange(stg);
          }}
          onOpenProfile={openLeadProfile}
        />

        {leadProfileDock}
        {selectedLead && (
          <LeadProfilePanel leadWorkspace
            lead={selectedLead}
            isOpen={true}
            mode={profileMode}
            onMinimizeProfile={onMinimizeProfile}
            restoredProfileDraft={restoredProfileDraft}
            onClose={closeLeadProfile}
            teamMembers={teamMembers}
            userRole={userRole}
            userId={userId}
            userName={userName}
            company={resolvedWorkTenantId || userCompany || 'TNT00001'}
            stages={stages}
            onLeadUpdate={(updatedLead) => {
              const processed = processLeads([updatedLead], teamMembers)[0] || updatedLead;
              setData(curr => curr.map(item => item.id === processed.id ? { ...item, ...processed } : item));
              setSelectedLead(current => current?.id === processed.id ? processed : current);
              if (onLeadsChange) onLeadsChange(processed);
            }}
            onNextLead={handleNextLead}
            onPrevLead={handlePrevLead}
            hasNextLead={hasNextLead}
            hasPrevLead={hasPrevLead}
            currentLeadIndex={selectedLeadIndex >= 0 ? selectedLeadIndex + 1 : 1}
            totalLeadsCount={navRowsForProfile.length}
            moduleAccess={moduleAccess}
            onFieldTaskAssigned={handleFieldTaskAssigned}
            onWorkSessionChanged={handleWorkSessionChanged}
          />
        )}
      </div>
    );
  }

  return (
    <LeadEmployeeNamesContext.Provider value={displayEmployeeNames}>
    <div data-spc-module-theme className="crm-saas-card lead-data">
      
      {/* Global Universal Search & Filter Bar */}
      {(() => {
        const rawStatusFilter = table.getColumn('status')?.getFilterValue();
        const scalarStatusFilter = Array.isArray(rawStatusFilter)
          ? (rawStatusFilter.length === 1 ? rawStatusFilter[0] : (rawStatusFilter.length > 1 ? '__multiple__' : ''))
          : (rawStatusFilter ?? '');
        const activeRuleCount = Object.keys(filterRules).filter(k => filterRules[k]?.value && filterRules[k].value.trim() !== '').length;
        const canImport = strictCanImport;
        const canExport = strictCanExport;

        const columnModalNode = (
          <ErrorBoundary fallback={null}>
            <ColumnSelectorModal
              isOpen={showColumnModal}
              onClose={() => setShowColumnModal(false)}
              columns={leadTableColumns}
              visibleColumns={leadTableVisibleKeys}
              onApply={(newVisKeys, newOrderedCols) => {
                const newVis = {};
                table.getAllLeafColumns().forEach(col => {
                  newVis[col.id] = newVisKeys.includes(col.id);
                });
                setColumnVisibility(newVis);

                const newOrderIds = newOrderedCols.map(c => c.key).filter(k => k !== 'select' && k !== 'actions');
                setColumnOrder(newOrderIds);
                if (typeof window !== 'undefined') {
                  localStorage.setItem('leadTableColumnVisibility', JSON.stringify(newVis));
                  localStorage.setItem('leadTableColumnOrder', JSON.stringify(newOrderIds));
                }
              }}
              onReset={() => {
                const allColIds = columns.map(c => c.id || c.accessorKey).filter(Boolean);
                setColumnOrder(allColIds);
                const allVisible = {};
                table.getAllLeafColumns().forEach(col => { allVisible[col.id] = true; });
                setColumnVisibility(allVisible);
                setColumnSizing({});
                if (typeof window !== 'undefined') {
                  localStorage.removeItem('leadTableColumnVisibility');
                  localStorage.removeItem('leadTableColumnOrder');
                  localStorage.removeItem('crm_lead_table_column_sizing');
                }
              }}
            />
          </ErrorBoundary>
        );

        const filterModalNode = (
          <ErrorBoundary fallback={null}>
            <MultiColumnFilterModal
              isOpen={showFilterModal}
              onClose={() => setShowFilterModal(false)}
              columns={filterableRuleColumns}
              filterRules={filterRules}
              conditionType={filterConditionType}
              onApply={(newRules, newCond) => {
                setFilterRules(newRules);
                setFilterConditionType(newCond);
              }}
              onResetAll={() => {
                setFilterRules({});
              }}
              getUniqueValues={getUniqueValues}
            />
          </ErrorBoundary>
        );

        const mobileMoreItems = [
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
          ...(canImport ? [{
            key: 'import_csv',
            label: isImporting ? 'Importing…' : 'Import',
            icon: Upload,
            disabled: isImporting,
            onClick: () => setShowLeadImportModal(true)
          }] : []),
          ...(canExport ? [{
            key: 'export_csv',
            label: 'Export',
            icon: Download,
            onClick: exportToExcel
          }] : [])
        ];

        return (
          <UniversalFilterBar
            variant="embedded"
            searchValue={searchInput}
            onSearchChange={handleSearchChange}
            searchPlaceholder="Search name, email, phone…"
            searchAriaLabel="Search leads"
            filterSheetTitle="Lead Filters"
            moreMenuTitle="Lead Actions"
            activeFilterCount={activeFilterCount}
            onReset={handleClearAllFilters}
            resetLabel="Clear"
            filters={
              <select
                aria-label="Lead status"
                value={scalarStatusFilter}
                onChange={e => table.getColumn('status')?.setFilterValue(e.target.value || undefined)}
                className={`${UFB_SELECT_CLASS} sm:max-w-[210px]`}
              >
                {scalarStatusFilter === '__multiple__' && (
                  <option value="__multiple__" disabled>{`${rawStatusFilter.length} Statuses Selected`}</option>
                )}
                <option value="">All Statuses</option>
                {stages.map((stageObj, i) => {
                  if (!stageObj || stageObj.enabled === false) return null;
                  const stageMatch = String(stageObj.name || '').match(/^(?:S)?0?([1-8])(?:\s*[-;:]|$)/i);
                  const stageNum = stageMatch ? Number(stageMatch[1]) : (i + 1);
                  if (!showStage(`${stageNum};`)) return null;

                  const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
                  return (
                    <React.Fragment key={`filter-stage-${stageNum}`}>
                      <option value={`${stageNum};`} className="font-bold">All {stageObj.name}</option>
                      {(stageObj.substages || []).map((sub, j) => {
                        const subNum = String(j + 1).padStart(2, '0');
                        const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
                        const val = sub.startsWith(prefix) ? sub : `${prefix}${sub.includes('>') ? sub.split('>').pop() : sub}`;
                        return <option key={val} value={val}>{val}</option>;
                      })}
                    </React.Fragment>
                  );
                })}
              </select>
            }
            actions={
              <>
                <div className="lead:relative lead:shrink-0">
                  <button
                    type="button"
                    onClick={() => { setShowColumnModal(!showColumnModal); setShowFilterModal(false); }}
                    className="lead-data-control"
                    aria-label="Column settings"
                    aria-pressed={showColumnModal}
                    title="Column Settings (Show/Hide & Push/Keep Reordering)"
                  >
                    <Settings size={17} />
                  </button>
                  {!isMobile && columnModalNode}
                </div>

                <div className="lead:relative lead:shrink-0">
                  <button
                    type="button"
                    onClick={() => { setShowFilterModal(!showFilterModal); setShowColumnModal(false); }}
                    className="lead-data-control lead:relative"
                    aria-label={activeRuleCount > 0 ? `Advanced filters, ${activeRuleCount} active` : 'Advanced filters'}
                    aria-pressed={showFilterModal}
                    data-filtered={activeRuleCount > 0}
                    title="Advanced Multi-Column Filter (AND / OR conditions)"
                  >
                    <Filter size={17} />
                    {activeRuleCount > 0 && (
                      <span aria-hidden="true" className="lead-data-filter-count">
                        {activeRuleCount}
                      </span>
                    )}
                  </button>
                  {!isMobile && filterModalNode}
                </div>

                <ImportActionButton
                  onClick={() => setShowLeadImportModal(true)}
                  disabled={isImporting}
                  loading={isImporting}
                  label="Import"
                  size="sm"
                  title="Import leads from Excel (.xlsx) or CSV"
                />

                <ExportSplitButton
                  onExportExcel={exportToExcel}
                  onExportCsv={exportToCSV}
                  filteredCount={leadProfile.mobile ? mobileFilteredData.length : table.getFilteredRowModel().rows.length}
                  label="Export"
                  size="sm"
                  title="Export filtered leads to Excel or CSV"
                />
              </>
            }
            mobileMoreItems={mobileMoreItems}
            viewToggle={<TableViewToggle view={viewMode} onChange={setViewMode} />}
            primaryAction={canWrite !== false ? {
              label: 'Add Lead',
              mobileLabel: 'Add',
              onClick: () => setIsModalOpen(true),
            } : null}
            modals={
              <>
                {canImport && (
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    ref={fileInputRef}
                    onChange={handleFileUpload}
                  />
                )}
                {canImport && showLeadImportModal && (
                  <div
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="lead-import-modal-title"
                    className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs z-[10000] flex justify-center items-center p-4"
                    onClick={(e) => {
                      if (!isImporting && e.target === e.currentTarget) setShowLeadImportModal(false);
                    }}
                  >
                    <div className="bg-surface text-ink border border-solid border-line rounded-2xl max-w-[500px] w-full shadow-2xl overflow-hidden">
                      <div className="px-5 py-4 border-0 border-b border-solid border-line bg-raised flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <h3 id="lead-import-modal-title" className="m-0 text-[15px] font-bold text-ink">
                            Import Leads
                          </h3>
                          <p className="m-0 mt-0.5 text-xs text-muted">
                            Download the Excel template or upload an .xlsx / .xls / .csv file.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isImporting}
                          onClick={() => setShowLeadImportModal(false)}
                          aria-label="Close import dialog"
                          className="border-0 cursor-pointer p-1.5 rounded-lg bg-surface hover:bg-canvas text-muted hover:text-ink transition-colors shrink-0 disabled:opacity-50"
                        >
                          <span aria-hidden="true" className="text-base leading-none">&times;</span>
                        </button>
                      </div>

                      <div className="p-5 flex flex-col gap-4">
                        <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-solid border-line bg-canvas">
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-ink">Step 1: Download Template</div>
                            <div className="text-[11px] text-muted mt-0.5">Exact Lead columns with a sample row.</div>
                          </div>
                          <TemplateDownloadButton
                            onClick={handleDownloadLeadTemplate}
                            label="Download Template (.xlsx)"
                            disabled={isImporting}
                          />
                        </div>

                        <div
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (!isImporting) setLeadImportDragOver(true);
                          }}
                          onDragLeave={() => setLeadImportDragOver(false)}
                          onDrop={(e) => {
                            e.preventDefault();
                            setLeadImportDragOver(false);
                            if (isImporting) return;
                            const dropped = e.dataTransfer?.files?.[0];
                            if (dropped) handleFileUpload(dropped);
                          }}
                          onClick={() => {
                            if (!isImporting) fileInputRef.current?.click();
                          }}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (!isImporting && (e.key === 'Enter' || e.key === ' ')) {
                              e.preventDefault();
                              fileInputRef.current?.click();
                            }
                          }}
                          className={`flex flex-col items-center justify-center gap-2 p-7 rounded-xl border-2 border-dashed text-center transition-colors ${
                            isImporting
                              ? 'border-line bg-canvas/40 cursor-wait opacity-75'
                              : leadImportDragOver
                                ? 'border-accent bg-accent/10 cursor-pointer'
                                : 'border-line bg-canvas/60 hover:border-accent/60 hover:bg-raised cursor-pointer'
                          }`}
                        >
                          <div className="w-10 h-10 rounded-full bg-accent/12 text-accent flex items-center justify-center">
                            <Upload size={18} />
                          </div>
                          <div className="text-sm font-semibold text-ink">
                            {isImporting ? 'Importing leads...' : 'Drop Excel (.xlsx / .xls) or CSV file here'}
                          </div>
                          <div className="text-xs text-muted">
                            {isImporting ? 'Please wait while rows are saved.' : 'or click to browse from your computer'}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
                {isMobile && columnModalNode}
                {isMobile && filterModalNode}
              </>
            }
          />
        );
      })()}

      {/* Stage & Follow-up Quick Filter Chips */}
      {(() => {
        const isS08Tab = Boolean(stageFilter && (stageFilter.includes('08') || stageFilter.toLowerCase().includes('transfer to party')));
        const isS07Tab = Boolean(stageFilter && (stageFilter.startsWith('07') || stageFilter.toLowerCase().includes('final stage')));
        const chips = [
          { id: 'all', label: 'All' },
          ...(!isS08Tab ? [
            { id: 'overdue', label: 'Overdue Follow-ups', dividerBefore: true },
            { id: 'today', label: 'Today Follow-ups' },
            { id: 'tomorrow', label: 'Tomorrow Follow-ups' }
          ] : []),
          { id: 'added_today', label: 'Added Today', dividerBefore: true },
          { id: 'updated_today', label: 'Updated Today' },
          { id: 'updated_yesterday', label: 'Updated Yesterday' },
          ...(!isS08Tab ? [
            { id: 'stuck_7d', label: 'Stuck 7d+', dividerBefore: true },
            { id: 'unassigned', label: 'Unassigned' }
          ] : [
            { id: 'unassigned', label: 'Unassigned', dividerBefore: true }
          ]),
          ...(isS07Tab ? [
            { id: 's07_won', label: 'Won / Converted', dividerBefore: true },
            { id: 's07_lost', label: 'Lost / Duplicate' },
            { id: 's07_hold', label: 'On Hold' }
          ] : []),
          ...(isS08Tab ? [
            { id: 's08_pending', label: 'Pending Confirmation' },
            { id: 's08_frozen', label: 'Transferred (Frozen)' }
          ] : [])
        ];
        const hasActiveRules = Object.keys(filterRules || {}).some(k => filterRules[k]?.value && String(filterRules[k].value).trim() !== '');
        const hasAnyActiveFilter = quickFilter !== 'all' || String(globalFilter || '').trim() !== '' || columnFilters.length > 0 || hasActiveRules || sorting.length > 0;
        const handleResetAllFilters = () => {
          setQuickFilter('all');
          setGlobalFilter('');
          setColumnFilters([]);
          setFilterRules({});
          setSorting([]);
          setAllRenderLimit(80);
          setPagination(prev => ({ ...prev, pageIndex: 0 }));
          if (typeof window !== 'undefined') {
            try {
              localStorage.removeItem('crm_lead_table_column_filters');
              localStorage.removeItem('crm_lead_table_filter_rules');
              localStorage.removeItem('crm_lead_table_filter_condition');
            } catch {}
          }
        };
        return (
          <div className="lead-data-chips no-scrollbar [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex flex-wrap items-center gap-1.5 border-b border-solid border-line bg-surface px-3 py-2">
            {hasAnyActiveFilter && (() => {
              const filteredTotal = leadProfile.mobile ? mobileFilteredData.length : table.getFilteredRowModel().rows.length;
              const allTotal = quickFilterCounts.all ?? filteredTotal;
              if (filteredTotal === allTotal) return null;
              return (
                <button
                  type="button"
                  onClick={handleResetAllFilters}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-solid border-sky-500/40 bg-sky-500/12 px-2.5 py-1 text-[0.74rem] font-bold text-sky-700 tabular-nums transition-colors hover:bg-sky-500/20 dark:text-sky-300"
                  title="Active filters applied — tap to reset all filters"
                >
                  <span>Filtered: {filteredTotal.toLocaleString('en-IN')}</span>
                  <span aria-hidden="true" className="ml-0.5 text-[0.78rem] leading-none opacity-80">×</span>
                </button>
              );
            })()}
            {chips.map(chip => {
              const active = quickFilter === chip.id;
              const chipCount = quickFilterCounts[chip.id] ?? 0;
              return (
                <React.Fragment key={chip.id}>
                  {chip.dividerBefore && (
                    <span aria-hidden="true" className="mx-0.5 h-[18px] w-px shrink-0 bg-line" />
                  )}
                  <button
                    type="button"
                    onClick={() => setQuickFilter(chip.id)}
                    aria-pressed={active}
                    title={chip.title}
                    className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-solid px-2.5 py-1 text-[0.75rem] font-semibold transition-colors ${
                      active
                        ? 'border-accent bg-accent text-white'
                        : 'border-line bg-surface text-muted hover:border-line-strong hover:bg-raised hover:text-ink'
                    }`}
                  >
                    <span>{chip.label}</span>
                    <span className={`rounded-full px-1.5 py-0 text-[0.68rem] font-bold tabular-nums ${
                      active ? 'bg-white/25 text-white' : 'bg-slate-400/20 text-ink'
                    }`}>
                      {chipCount.toLocaleString('en-IN')}
                    </span>
                  </button>
                </React.Fragment>
              );
            })}
            {hasAnyActiveFilter && (
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="ml-auto inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full border border-solid border-red-500/35 bg-red-500/10 px-2.5 py-1 text-[0.74rem] font-semibold text-red-700 transition-colors hover:bg-red-500/20 dark:text-red-300"
                title="Reset search, dropdown, column filters, sort, and quick chip"
              >
                <RotateCcw size={12} />
                <span>Reset Filters</span>
              </button>
            )}
          </div>
        );
      })()}

      {Boolean(stageFilter && (stageFilter.includes('08') || stageFilter.toLowerCase().includes('transfer to party'))) && (
        <div className="lead-data-transfer-note">
          <div className="lead:flex lead:items-center lead:gap-2.5">
            <span aria-hidden="true" className="lead:text-xl">🏢</span>
            <div>
              <div className="lead:text-sm lead:font-semibold">
                Stage 08: Transfer to Party Master Queue
              </div>
              <div className="lead:text-xs lead:text-(--text-secondary)">
                Won deals are confirmed here and automatically synced into Party Master (S00 Drafts). Transferred leads are frozen to prevent tampering.
              </div>
            </div>
          </div>
          <span className="lead:rounded-md lead:bg-(--bg-surface) lead:px-2.5 lead:py-1 lead:text-xs lead:font-semibold">
            🔒 Fraud &amp; Duplicate Lock Enabled
          </span>
        </div>
      )}

      {viewMode === 'tiles' ? (
        <div className="lead-data-tiles">
          {table.getRowModel().rows.length === 0 ? (
            <div className="lead-data-empty" role="status">
              No leads found.
            </div>
          ) : (() => {
            const pageRows = table.getRowModel().rows;
            const isAllMode = table.getState().pagination.pageSize > 250;
            const visibleTileRows = isAllMode ? pageRows.slice(0, allRenderLimit) : pageRows;
            return (
              <>
                {visibleTileRows.map((row, idx) => {
                  const lead = row.original;
                  const cleanClass = (lead.status || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
                  const cleanLastClass = (lead.last_status || '').toLowerCase().replace(/\s+/g, '');
                  const messagePhone = tileMessagePhone(lead);
                  const isLeadInS08 = Boolean(lead.status && (lead.status.startsWith('8;') || lead.status.startsWith('08') || lead.status.toLowerCase().includes('transfer to party')));
                  const isLeadPendingTransfer = Boolean(isLeadInS08 && lead.status.toLowerCase().includes('pending'));
                  const isLeadFrozen = Boolean(isLeadInS08 && !isLeadPendingTransfer);
                  const optionalTileFields = [
                    { key: 'source_name', label: 'Source Name', value: lead.source_name, numeric: false },
                    { key: 'investment', label: 'Investment Size', value: lead.investment, numeric: true },
                    { key: 'buying_timeline', label: 'Buying Timeline', value: lead.buying_timeline, numeric: false }
                  ];
                  const emptyOptionalTileFields = optionalTileFields.filter(f => isEmptyTileValue(f.value));
                  const noteSum = hydratedNotesSummary[String(lead.id)];
                  const tileRemark = noteSum?.latest_remark ?? lead.latest_remark;
                  const tileEmp = noteSum?.latest_emp_name ?? lead.latest_emp_name;
                  const handleTransferS08 = async () => {
                    const isS08Pending = isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;'));
                    const confirmMsg = isS08Pending
                      ? `Kya aap "${lead.company || lead.name}" ko Party Master (S00) me confirm & transfer karna chahte hain?\n\nConfirm hone ke baad Party Master S00 me draft ban jayega aur lead freeze ho jayegi.`
                      : `Kya aap "${lead.company || lead.name}" ko Party Master (S00) me transfer karna chahte hain?`;
                    const ok = await crmConfirm(confirmMsg);
                    if (!ok) return;
                    try {
                      const res = await sendLeadToParty(lead.id, userId);
                      if (res && res.success) {
                        if (typeof window !== 'undefined') {
                          window.dispatchEvent(new CustomEvent('party_transferred_updated'));
                        }
                        const updatedStatus = res.newStatus || '8;02>Transfer to Party>Transferred to Party Master';
                        const updatedLeadObj = { ...lead, status: updatedStatus };
                        localUpdatedLeadIdsRef.current.add(lead.id);
                        setData(current => current.map(item => item.id === lead.id ? { ...item, ...updatedLeadObj } : item));
                        if (onLeadsChange) onLeadsChange(updatedLeadObj);
                        upsertLeadsLocally([updatedLeadObj]).catch(() => {});
                        alert(`Lead successfully confirmed & transferred to Party Master (S00) with Code: ${res.partyCode || 'PTY'}! It is now frozen.`);
                      }
                    } catch (err) {
                      alert(err?.message || 'Failed to transfer lead to Party Master');
                    }
                  };

                  return (
                    <React.Fragment key={row.id}>
                      <LeadMobileTileCard
                        lead={lead}
                        rowId={row.id}
                        table={table}
                        activeRowId={activeRowId}
                        setActiveRowId={setActiveRowId}
                        canWrite={canWrite}
                        isLeadInS08={isLeadInS08}
                        isLeadPendingTransfer={isLeadPendingTransfer}
                        isLeadFrozen={isLeadFrozen}
                        messagePhone={messagePhone}
                        tileRemark={tileRemark}
                        tileEmp={tileEmp}
                        cleanLastClass={cleanLastClass}
                        optionalTileFields={optionalTileFields}
                        openLeadFromTable={openLeadFromTable}
                        openLeadProfile={openLeadProfile}
                        setWhatsappModalLead={setWhatsappModalLead}
                        setEmailModalLead={setEmailModalLead}
                        onTransferS08={handleTransferS08}
                      />

                    <div
                      onClick={() => setActiveRowId(row.id)}
                      className="lead-data-tile lead-desk-tile"
                      data-selected={activeRowId === row.id}
                    >
                      {/* Top Header: Business Name & Client Edit Button */}
                      <div className="flex flex-col gap-1.5">
                        <div className="flex flex-nowrap items-center gap-2">
                          {canWrite !== false && (
                            <button 
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openLeadFromTable(lead, 'edit');
                              }}
                              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-solid border-line bg-canvas px-2 py-0.5 text-[12px] md:text-[0.74rem] font-semibold text-accent transition-colors hover:border-accent hover:bg-accent/10"
                              title="Edit Lead Registration"
                            >
                              ✏️ Edit
                            </button>
                          )}
                          <h4 className="m-0 flex-1 truncate text-[15px] md:text-[1.05rem] font-bold text-ink" title={lead.company || lead.name}>
                            {lead.company || lead.name || 'Unnamed Business'}
                          </h4>
                        </div>

                    <TileContacts key={lead.id} lead={lead} />

                    {/* Meta Row: ID -> Date -> Business Type -> Priority */}
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      {lead.is_offline_pending && (
                        <span className="inline-flex items-center gap-1 rounded border border-solid border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[12px] md:text-[0.72rem] font-bold text-amber-700 dark:text-amber-300" title="Saved on device, waiting for internet to sync">
                          ⏳ Pending Sync
                        </span>
                      )}
                      {lead.lead_ref_id && (
                        <>
                          <MobileCopyId value={lead.lead_ref_id} prefix="ID: " className="md:hidden" />
                          <span className="hidden md:inline rounded border border-solid border-line bg-canvas px-1.5 py-0.5 font-mono text-[0.72rem] font-semibold text-ink tabular-nums">
                            ID: {lead.lead_ref_id}
                          </span>
                        </>
                      )}
                      {lead.lead_date && (
                        <span className="rounded border border-solid border-line bg-canvas px-1.5 py-0.5 text-[12px] md:text-[0.72rem] text-muted tabular-nums">
                          📅 {lead.lead_date}
                        </span>
                      )}
                      {lead.business_type && (
                        <span className="rounded border border-solid border-line bg-canvas px-2 py-0.5 text-[12px] md:text-[0.72rem] font-semibold text-muted">
                          🏷️ {lead.business_type}
                        </span>
                      )}
                      {lead.priority && (
                        <span className={`rounded border border-solid px-2 py-0.5 text-[12px] md:text-[0.72rem] font-semibold ${
                          String(lead.priority).toLowerCase().includes('high')
                            ? 'border-red-500/35 bg-red-500/10 text-red-700 dark:text-red-300'
                            : 'border-line bg-canvas text-muted'
                        }`}>
                          ⚡ Priority: {lead.priority}
                        </span>
                      )}
                    </div>
                  </div>

                  {messagePhone && (
                    <div className="hidden md:flex flex-wrap items-center gap-2" onClick={e => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setWhatsappModalLead({ ...lead, phone: messagePhone })}
                        className="inline-flex cursor-pointer items-center gap-1 rounded border border-solid border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[0.72rem] font-bold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-300"
                        title="WhatsApp"
                      >
                        💬 WA
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmailModalLead(lead)}
                        className="inline-flex cursor-pointer items-center gap-1 rounded border border-solid border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-[0.72rem] font-bold text-sky-700 transition-colors hover:bg-sky-500/20 dark:text-sky-300"
                        title="Send Official Email"
                      >
                        ✉️ Email
                      </button>
                    </div>
                  )}

                  {/* Grid details: Assigned To / Last Status, Lead Source / Source Name, Investment Size / Buying Timeline */}
                  <div className="my-0.5 grid grid-cols-2 gap-x-3 gap-y-2 border-0 border-y border-solid border-line py-2 md:py-2.5 text-[13px] md:text-[0.8rem] text-muted">
                    <div className="col-span-2 md:col-span-1">
                      <span className="block text-[12px] md:text-[0.74rem] text-muted">Assigned To</span>
                      <LeadAssigneeDisplayCell info={{ getValue: () => lead.assigned_to, row: { original: lead }, table }} />
                    </div>

                    <div>
                      <span className="block text-[12px] md:text-[0.74rem] text-muted">Last Status</span>
                      {lead.last_status === 'Pending New' ? (
                        <span className="inline-block rounded-full border border-solid border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[12px] md:text-[0.72rem] font-semibold text-amber-700 dark:text-amber-300">
                          Pending New
                        </span>
                      ) : (
                        <span
                          className="inline-block max-w-[140px] truncate rounded-full border border-solid border-black/10 px-2 py-0.5 text-[12px] md:text-[0.72rem] font-semibold dark:border-white/15"
                          style={{ backgroundColor: `var(--status-${cleanLastClass}-bg, #e2e8f0)`, color: `var(--status-${cleanLastClass}-text, #334155)` }}
                          title={lead.last_status}
                        >
                          {lead.last_status?.includes('>') ? lead.last_status.split('>').pop() : (lead.last_status || '—')}
                        </span>
                      )}
                    </div>

                    {/* Lead Source & Optional Fields (empty optional fields collapse on mobile behind More Info) */}
                    <div>
                      <span className="block text-[12px] md:text-[0.74rem] text-muted">Lead Source</span>
                      <span className="font-semibold text-ink">{lead.source || '—'}</span>
                    </div>

                    {optionalTileFields.map(field => {
                      const isEmpty = isEmptyTileValue(field.value);
                      return (
                        <div key={field.key} className={isEmpty ? 'hidden md:block' : undefined}>
                          <span className="block text-[12px] md:text-[0.74rem] text-muted">{field.label}</span>
                          <span className={`font-semibold text-ink${field.numeric ? ' tabular-nums' : ''}`}>{field.value || '—'}</span>
                        </div>
                      );
                    })}

                    {emptyOptionalTileFields.length > 0 && (
                      <details className="col-span-2 md:hidden group" onClick={e => e.stopPropagation()}>
                        <summary className="inline-flex cursor-pointer list-none select-none items-center gap-1 py-0.5 text-[12px] font-semibold text-accent [&::-webkit-details-marker]:hidden">
                          <span>More Info ({emptyOptionalTileFields.length})</span>
                          <ChevronDown size={13} className="transition-transform group-open:rotate-180" />
                        </summary>
                        <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-2 border-0 border-t border-dashed border-line pt-1.5">
                          {emptyOptionalTileFields.map(field => (
                            <div key={field.key}>
                              <span className="block text-[12px] text-muted">{field.label}</span>
                              <span className={`font-semibold text-ink${field.numeric ? ' tabular-nums' : ''}`}>{field.value || '—'}</span>
                            </div>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>

                  {/* Lead Status Dropdown or Frozen Badge */}
                  <div className="flex flex-col gap-1" onClick={e => e.stopPropagation()}>
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] md:text-[0.72rem] font-semibold text-muted">
                        Lead Status
                      </span>
                      {isLeadFrozen && (
                        <span className="inline-flex items-center gap-1 text-[12px] md:text-[0.68rem] font-extrabold text-emerald-700 dark:text-emerald-300">
                          🔒 Frozen in S08
                        </span>
                      )}
                    </div>
                    {isLeadFrozen ? (
                      <div
                        className="flex w-full cursor-default items-center justify-between gap-1.5 rounded-md border border-solid border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1.5 text-[13px] md:text-[0.78rem] font-bold text-emerald-700 dark:text-emerald-300"
                        title="Sales stage is frozen because this lead was transferred to Party Master. Click ✏️ Edit above to update profile."
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          🔒 {lead.status?.includes('>') ? lead.status.split('>').pop() : '08 - Transferred to Party Master'}
                        </span>
                        <span className="shrink-0 rounded bg-emerald-600 px-1.5 py-0.5 text-[0.66rem] font-extrabold tracking-wider text-white">
                          FROZEN
                        </span>
                      </div>
                    ) : isLeadPendingTransfer ? (
                      <div
                        className="flex w-full cursor-default items-center justify-between gap-1.5 rounded-md border border-solid border-amber-500/35 bg-amber-500/15 px-2.5 py-1.5 text-[13px] md:text-[0.78rem] font-bold text-amber-700 dark:text-amber-300"
                        title="Lead Won. Waiting for Party Master confirmation below."
                      >
                        <span className="flex items-center gap-1.5 truncate">
                          ⏳ {lead.status?.includes('>') ? lead.status.split('>').pop() : 'Pending Confirmation'}
                        </span>
                        <span className="shrink-0 rounded bg-amber-500 px-1.5 py-0.5 text-[0.66rem] font-extrabold tracking-wider text-white">
                          S08 PENDING
                        </span>
                      </div>
                    ) : (
                      <div
                        className="w-full cursor-default truncate rounded-md border border-solid border-black/15 px-2.5 py-1.5 text-[13px] md:text-[0.8rem] font-semibold dark:border-white/15"
                        style={{
                          backgroundColor: `var(--status-${cleanClass}-bg, #e2e8f0)`,
                          color: `var(--status-${cleanClass}-text, #334155)`
                        }}
                        title={lead.status || 'New'}
                      >
                        {formatLeadStatusDisplay(lead.status)}
                      </div>
                    )}
                  </div>

                  {/* Latest Remark / Note */}
                  {(() => {
                    const noteSum = hydratedNotesSummary[String(lead.id)];
                    const tileRemark = noteSum?.latest_remark ?? lead.latest_remark;
                    const tileEmp = noteSum?.latest_emp_name ?? lead.latest_emp_name;
                    if (!tileRemark) return null;
                    return (
                      <div className="truncate rounded-md bg-canvas px-2.5 py-1.5 text-[12px] md:text-[0.78rem] text-muted" title={tileRemark}>
                        💬 {tileEmp ? <strong className="text-ink">{tileEmp}: </strong> : null}{tileRemark}
                      </div>
                    );
                  })()}

                  {/* Action Buttons */}
                  <div className="mt-0.5 flex w-full gap-1.5">
                    <button 
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setWhatsappModalLead(lead);
                      }}
                      className="flex min-h-[36px] flex-1 cursor-pointer items-center justify-center gap-1 rounded-md border-0 bg-emerald-500/15 p-2 text-center text-[13px] md:text-[0.78rem] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/25 dark:text-emerald-300"
                    >
                      💬 WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setEmailModalLead(lead);
                      }}
                      className="flex md:hidden min-h-[36px] flex-1 cursor-pointer items-center justify-center gap-1 rounded-md border border-solid border-sky-500/35 bg-sky-500/10 p-2 text-center text-[13px] font-semibold text-sky-700 transition-colors hover:bg-sky-500/20 dark:text-sky-300"
                      title="Send Official Email"
                    >
                      ✉️ Email
                    </button>
                    <button 
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openLeadProfile(lead, 'history');
                      }}
                      className="flex min-h-[36px] flex-1 cursor-pointer items-center justify-center gap-1 rounded-md border border-solid border-line bg-surface p-2 text-[13px] md:text-[0.78rem] font-semibold text-ink transition-colors hover:border-line-strong hover:bg-raised"
                      title="Update History & Remarks"
                    >
                      📜 History
                    </button>
                  </div>

                  {/* Stage 07 & 08 Quick Transfer / Synced Status */}
                  {isLeadFrozen ? (
                    <div
                      className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-md border border-solid border-emerald-500/30 bg-emerald-500/10 px-2 py-1.5 text-[0.74rem] font-bold text-emerald-700 dark:text-emerald-300"
                      title="This lead is synced with Party Master S00. Profile details can be updated via ✏️ Edit."
                    >
                      🏢 Synced with Party Master (S00)
                    </div>
                  ) : (isLeadInS08 && !isLeadFrozen && canWrite !== false) && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        const isS08Pending = isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;'));
                        const confirmMsg = isS08Pending 
                          ? `Kya aap "${lead.company || lead.name}" ko Party Master (S00) me confirm & transfer karna chahte hain?\n\nConfirm hone ke baad Party Master S00 me draft ban jayega aur lead freeze ho jayegi.`
                          : `Kya aap "${lead.company || lead.name}" ko Party Master (S00) me transfer karna chahte hain?`;
                        const ok = await crmConfirm(confirmMsg);
                        if (!ok) return;

                        try {
                          const res = await sendLeadToParty(lead.id, userId);
                          if (res && res.success) {
                            if (typeof window !== 'undefined') {
                              window.dispatchEvent(new CustomEvent('party_transferred_updated'));
                            }
                            const updatedStatus = res.newStatus || '8;02>Transfer to Party>Transferred to Party Master';
                            const updatedLeadObj = { ...lead, status: updatedStatus };
                            localUpdatedLeadIdsRef.current.add(lead.id);
                            setData(current => current.map(item => item.id === lead.id ? { ...item, ...updatedLeadObj } : item));
                            if (onLeadsChange) onLeadsChange(updatedLeadObj);
                            upsertLeadsLocally([updatedLeadObj]).catch(() => {});
                            alert(`Lead successfully confirmed & transferred to Party Master (S00) with Code: ${res.partyCode || 'PTY'}! It is now frozen.`);
                          }
                        } catch (err) {
                          alert(err?.message || 'Failed to transfer lead to Party Master');
                        }
                      }}
                      className={`mt-1.5 flex w-full cursor-pointer items-center justify-center gap-1 rounded-md border border-solid p-1.5 text-[0.76rem] font-bold transition-colors ${
                        (isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;')))
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300'
                          : 'border-sky-500/40 bg-sky-500/15 text-sky-700 hover:bg-sky-500/25 dark:text-sky-300'
                      }`}
                    >
                      {(isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;'))) 
                        ? '🚀 Confirm & Transfer to Party Master (S00)' 
                        : '🚀 Transfer to Party Master (S00)'}
                    </button>
                  )}
                </div>
                    </React.Fragment>
              );
            })}
                {isAllMode && pageRows.length > visibleTileRows.length && (
                  <div className="col-span-full p-3 text-center">
                    <button
                      type="button"
                      className="lead-data-control"
                      onClick={() => setAllRenderLimit(prev => prev + 250)}
                    >
                      Show 250 more ({visibleTileRows.length} / {pageRows.length} loaded safely)
                    </button>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      ) : (
        <div ref={tableScrollRef} className="lead-data-scroll" onScroll={handleTableScroll}>
          <table data-column-resize-managed="true" className="w-full table-fixed border-collapse text-left" style={{ minWidth: table.getTotalSize() }}>
            <thead className="bg-[var(--th-bg)]">
            {table.getHeaderGroups().map(headerGroup => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header, index, headers) => (
                  <th 
                    key={header.id} 
                    className={`table-header-cell sticky top-0 box-border border-r border-b border-solid border-line p-2 align-middle text-[0.82rem] font-bold whitespace-normal text-muted ${activeFilterColumn === header.id ? 'active-dropdown z-[99999]' : 'z-10'} ${header.column.getIsFiltered() ? 'is-filtered' : ''} ${header.column.getIsResizing() ? 'select-none' : 'select-auto'}`}
                    style={{ 
                      width: index === headers.length - 1 ? undefined : header.getSize(),
                      minWidth: `${header.column.columnDef.minSize || 50}px`,
                      maxWidth: index < headers.length - 1 && header.column.columnDef.maxSize ? `${header.column.columnDef.maxSize}px` : undefined
                    }}
                  >
                    {header.isPlaceholder ? null : (
                      <div className={`flex items-center justify-between gap-1.5 ${header.column.getCanResize() ? 'pr-2' : 'pr-0'}`}>
                        {header.column.getCanSort() ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            title="Click to sort"
                            className="inline-flex min-w-0 flex-1 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-left leading-[1.25] font-inherit text-inherit whitespace-normal break-words"
                          >
                            <span>{flexRender(header.column.columnDef.header, header.getContext())}</span>
                            {header.column.getIsSorted() === 'asc'
                              ? <ArrowUp size={12} className="shrink-0 text-accent" />
                              : header.column.getIsSorted() === 'desc'
                                ? <ArrowDown size={12} className="shrink-0 text-accent" />
                                : <ArrowUpDown size={11} className="shrink-0 opacity-40" />}
                          </button>
                        ) : (
                          <span className="min-w-0 flex-1 leading-[1.25] whitespace-normal break-words">
                            {flexRender(header.column.columnDef.header, header.getContext())}
                          </span>
                        )}
                        
                        {header.column.getCanFilter() && (
                          <div className="relative">
                            <button 
                              data-col-filter-trigger="true"
                              onClick={(e) => {
                                const isClosing = activeFilterColumn === header.id;
                                if (!isClosing && typeof window !== 'undefined') {
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setFilterPopupAlignRight(window.innerWidth - rect.left < 350);
                                }
                                setActiveFilterColumn(isClosing ? null : header.id);
                                setFilterSearchText('');
                              }}
                              className={`cursor-pointer border-0 bg-transparent p-0 transition-colors hover:text-accent ${header.column.getIsFiltered() ? 'text-accent' : 'text-muted'}`}
                            >
                              <Filter size={14} />
                            </button>
                            
                            {activeFilterColumn === header.id && (() => {
                              const isRightAlignedFilter = filterPopupAlignRight || ['last_work_check_in', 'last_work_check_out', 'total_work_time', 'last_follow_up_duration', 'completion_count'].includes(header.id);
                              const currentColFilter = header.column.getFilterValue();
                              return (
                              <div className={`column-filter-popup absolute top-full z-[99999] mt-1.5 w-max min-w-[320px] max-w-[480px] rounded-xl border border-solid border-line bg-surface p-2.5 font-normal text-ink shadow-xl ${isRightAlignedFilter ? 'right-0 left-auto' : 'left-0 right-auto'}`}>
                                {(header.id === 'last_work_check_in' || header.id === 'last_work_check_out') ? (
                                  <div className="flex flex-col gap-2">
                                    <label className="text-[0.8rem] font-semibold text-muted">
                                      {header.id === 'last_work_check_in' ? 'Filter by Check-In Date (IST):' : 'Filter by Check-Out Date (IST):'}
                                    </label>
                                    <input
                                      type="date"
                                      value={typeof currentColFilter === 'string' && currentColFilter.includes('-') ? currentColFilter : ''}
                                      onChange={e => header.column.setFilterValue(e.target.value ? e.target.value : undefined)}
                                      className="crm-saas-input box-border w-full px-2 py-1.5 text-[0.8rem] tabular-nums"
                                    />
                                    <div className="flex flex-wrap gap-1.5">
                                      {header.id === 'last_work_check_in' ? (
                                        <button
                                          type="button"
                                          onClick={() => header.column.setFilterValue(currentColFilter === '__NOT_CHECKED_IN__' ? undefined : '__NOT_CHECKED_IN__')}
                                          className={`cursor-pointer rounded-md border border-solid border-line px-2.5 py-1 text-[0.76rem] font-semibold transition-colors ${
                                            currentColFilter === '__NOT_CHECKED_IN__'
                                              ? 'border-accent bg-accent text-white'
                                              : 'bg-canvas text-ink hover:bg-raised'
                                          }`}
                                        >
                                          Not Checked-In
                                        </button>
                                      ) : (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => header.column.setFilterValue(currentColFilter === '__LIVE_WORKING__' ? undefined : '__LIVE_WORKING__')}
                                            className={`cursor-pointer rounded-md border border-solid px-2.5 py-1 text-[0.76rem] font-semibold transition-colors ${
                                              currentColFilter === '__LIVE_WORKING__'
                                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                                : 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 hover:bg-emerald-500/25 dark:text-emerald-300'
                                            }`}
                                          >
                                            🟢 Live Working Only
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => header.column.setFilterValue(currentColFilter === '__NOT_CHECKED_OUT__' ? undefined : '__NOT_CHECKED_OUT__')}
                                            className={`cursor-pointer rounded-md border border-solid border-line px-2.5 py-1 text-[0.76rem] font-semibold transition-colors ${
                                              currentColFilter === '__NOT_CHECKED_OUT__'
                                                ? 'border-accent bg-accent text-white'
                                                : 'bg-canvas text-ink hover:bg-raised'
                                            }`}
                                          >
                                            Not Checked-Out
                                          </button>
                                        </>
                                      )}
                                    </div>
                                    <div className="mt-1 flex justify-between border-t border-solid border-line pt-2">
                                      <button onClick={() => header.column.setFilterValue(undefined)} className="cursor-pointer border-0 bg-transparent text-[0.75rem] text-muted hover:text-ink">Clear</button>
                                      <button onClick={() => setActiveFilterColumn(null)} className="cursor-pointer rounded border-0 bg-accent px-2.5 py-1 text-[0.75rem] font-semibold text-white hover:opacity-90">OK</button>
                                    </div>
                                  </div>
                                ) : (header.id === 'last_timestamp' || header.id === 'next_follow_up_date' || header.id === 'lead_date') ? (
                                  <div className="flex flex-col gap-2">
                                    <label className="text-[0.8rem] text-muted">Select Date:</label>
                                    <input 
                                      type="date"
                                      value={header.column.getFilterValue() || ''}
                                      onChange={e => header.column.setFilterValue(e.target.value ? e.target.value : undefined)}
                                      className="crm-saas-input box-border w-full px-2 py-1.5 text-[0.8rem] tabular-nums"
                                    />
                                    <div className="mt-2 flex justify-between border-t border-solid border-line pt-2">
                                      <button onClick={() => header.column.setFilterValue(undefined)} className="cursor-pointer border-0 bg-transparent text-[0.75rem] text-muted hover:text-ink">Clear</button>
                                      <button onClick={() => setActiveFilterColumn(null)} className="cursor-pointer rounded border-0 bg-accent px-2.5 py-1 text-[0.75rem] font-semibold text-white hover:opacity-90">OK</button>
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <input 
                                      type="text"
                                      placeholder={`Search (${activeColumnUniqueValues.length} values)...`}
                                      value={filterSearchText}
                                      onChange={e => setFilterSearchText(e.target.value)}
                                      className="crm-saas-input mb-1.5 box-border w-full px-2 py-1.5 text-[0.8rem]"
                                    />
                                    {(() => {
                                      const visibleValues = filteredActiveColumnValues.slice(0, COLUMN_FILTER_RENDER_CAP);
                                      const rawFilterValue = header.column.getFilterValue();
                                      const currentFilterValue = Array.isArray(rawFilterValue) ? rawFilterValue : (rawFilterValue ? [rawFilterValue] : []);
                                      const selectedSet = new Set(currentFilterValue.map(v => String(v)));
                                      const isCapped = filteredActiveColumnValues.length > COLUMN_FILTER_RENDER_CAP;

                                      return (
                                        <>
                                          {isCapped && (
                                            <div className="mb-1.5 rounded bg-canvas px-1.5 py-1 text-[0.7rem] text-muted tabular-nums">
                                              Showing first {COLUMN_FILTER_RENDER_CAP} of {filteredActiveColumnValues.length} values — type to narrow
                                            </div>
                                          )}
                                          <div className="flex max-h-[240px] flex-col gap-1 overflow-y-auto">
                                            {visibleValues.length === 0 ? (
                                              <div className="px-1.5 py-3 text-center text-[0.78rem] text-muted">
                                                No matching values
                                              </div>
                                            ) : visibleValues.map(val => {
                                              const isChecked = selectedSet.has(String(val));
                                            const displayValue = isPhoneColumn(header.column.id) ? 'xxxxxx' + val.slice(-4) : val;
                                              return (
                                                <label key={val} className="flex cursor-pointer items-start gap-2 rounded px-1.5 py-1 text-[0.82rem] leading-[1.35] transition-colors hover:bg-raised">
                                                  <input 
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    className="mt-0.5 shrink-0"
                                                    onChange={() => {
                                                      const newValue = isChecked 
                                                        ? currentFilterValue.filter(v => String(v) !== String(val))
                                                        : [...currentFilterValue, val];
                                                      header.column.setFilterValue(newValue.length ? newValue : undefined);
                                                    }}
                                                  />
                                                  <span title={displayValue} className="flex-1 whitespace-normal break-words">{displayValue || '(Blank)'}</span>
                                                </label>
                                              );
                                            })}
                                          </div>
                                          <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-solid border-line pt-2">
                                            <div className="flex items-center gap-2.5">
                                              <button onClick={() => header.column.setFilterValue(undefined)} className="cursor-pointer border-0 bg-transparent p-0 text-[0.75rem] text-muted hover:text-ink">Clear</button>
                                              {visibleValues.length > 0 && visibleValues.length <= COLUMN_FILTER_RENDER_CAP && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const merged = Array.from(new Set([...currentFilterValue.map(String), ...visibleValues.map(String)]));
                                                    header.column.setFilterValue(merged.length ? merged : undefined);
                                                  }}
                                                  className="cursor-pointer border-0 bg-transparent p-0 text-[0.75rem] font-semibold text-accent hover:underline"
                                                >
                                                  Select Shown ({visibleValues.length})
                                                </button>
                                              )}
                                            </div>
                                            <button onClick={() => setActiveFilterColumn(null)} className="cursor-pointer rounded border-0 bg-accent px-2.5 py-1 text-[0.75rem] font-semibold text-white hover:opacity-90">OK</button>
                                          </div>
                                        </>
                                      );
                                    })()}
                                  </>
                                )}
                              </div>
                              );
                            })()}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Draggable Resizer between column names */}
                    {index < headers.length - 1 && header.column.getCanResize() && (
                      <div
                        onMouseDown={header.getResizeHandler()}
                        onTouchStart={header.getResizeHandler()}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={() => header.column.resetSize()}
                        className={`column-resizer absolute top-0 -right-1.5 z-25 flex h-full w-3.5 cursor-col-resize touch-none items-center justify-center select-none ${header.column.getIsResizing() ? 'is-resizing' : ''}`}
                        title="Drag to resize column width | Double-click to reset"
                      >
                        <div 
                          className={`resizer-bar h-3/4 rounded-[3px] ${
                            header.column.getIsResizing()
                              ? 'w-1 bg-accent shadow-[0_0_6px_var(--accent-color)]'
                              : 'w-[3px] bg-slate-500 shadow-xs'
                          }`}
                        />
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {renderedTableRows.map((row, idx) => (
              <LeadTableRow
                key={row.id}
                row={row}
                idx={idx}
                activeRowId={activeRowId}
                noteSummary={hydratedNotesSummary[String(row.original?.id)] || null}
                onRowClick={setActiveRowId}
                onRowDoubleClick={handleRowDoubleClick}
              />
            ))}
            {currentTableRows.length > renderedTableRows.length && (
              <tr>
                <td colSpan={Math.max(1, table.getVisibleLeafColumns().length)} className="bg-canvas p-3.5 text-center">
                  <button
                    type="button"
                    className="lead-data-control"
                    onClick={() => setAllRenderLimit(prev => Math.min(currentTableRows.length, prev + 250))}
                  >
                    Load more rows ({renderedTableRows.length} / {currentTableRows.length} loaded — scroll up stays instant)
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
        {table.getRowModel().rows.length === 0 && (
          <div className="lead-data-empty" role="status">No leads found.</div>
        )}
      </div>
      )}
      
      <StandardTablePagination
        currentPage={table.getState().pagination.pageIndex + 1}
        totalRecords={leadProfile.mobile ? mobileFilteredData.length : table.getFilteredRowModel().rows.length}
        pageSize={table.getState().pagination.pageSize}
        onPageChange={p => table.setPageIndex(p - 1)}
        onPageSizeChange={newSize => {
          React.startTransition(() => {
            setPagination({ pageSize: newSize, pageIndex: 0 });
          });
        }}
      />

      {isModalOpen && (
        <LeadFormModal leadWorkspace
          isOpen={true} 
          onClose={() => setIsModalOpen(false)}
          userName={userName}
          userId={userId}
          userCompany={userCompany}
          teamMembers={teamMembers}
          onLeadAdded={(newLead) => {
            if (newLead) {
              const processed = processLeads([newLead], teamMembers)[0] || newLead;
              setData(curr => [processed, ...(curr || [])]);
              if (onLeadsChange) onLeadsChange(processed);
            }
          }}
        />
      )}
      
      {/* Client Registration Full Form Edit Modal */}
      {selectedLead && profileMode === 'edit' && (
        <div className="modal-container">
          <ClientRegistration 
            initialData={selectedLead} 
            onRegistrationSuccess={(savedLead) => {
              if (savedLead) {
                const processed = processLeads([savedLead], teamMembers)[0] || savedLead;
                setData(curr => curr.map(item => item.id === processed.id ? { ...item, ...processed } : item));
                if (onLeadsChange) onLeadsChange(processed);
              }
              setSelectedLead(null);
              setIsModalOpen(false);
            }} 
            isEditMode={true} 
            onClose={() => { setSelectedLead(null); setIsModalOpen(false); }} 
          />
        </div>
      )}

      {whatsappModalLead && (
        <WhatsappSendModal lead={whatsappModalLead} onClose={() => setWhatsappModalLead(null)} />
      )}
      {emailModalLead && (
        <EmailSendModal lead={emailModalLead} onClose={() => setEmailModalLead(null)} />
      )}

      {/* Custom Centered Popup for Status Change Confirmation */}
      {pendingStatusChange && (
        <div className="crm-saas-modal-backdrop z-[9999] animate-[fadeIn_0.2s_ease-out]">
          <div className="crm-saas-modal w-[90%] max-w-[400px] p-6 text-center animate-[scaleUp_0.2s_ease-out_forwards]">
            {pendingStatusChange.isWonAction ? (
              <>
                <div className="mb-1.5 flex items-center justify-center gap-1.5 text-[1.25rem] font-extrabold text-emerald-600 dark:text-emerald-400">
                  🎉 Deal Won!
                </div>
                <div className="mb-5 text-[0.92rem] leading-relaxed text-muted">
                  Lead <strong>{pendingStatusChange.leadName}</strong> ko Won mark kiya gaya hai.<br/><br/>
                  Yeh lead <strong>"08 - Transfer to Party"</strong> stage me move hogi jahan se ise Party Master (S00) me transfer aur lock kiya ja sakega.
                </div>
                
                <div className="flex justify-center gap-3">
                  <button 
                    onClick={pendingStatusChange.cancel}
                    className="crm-saas-btn-secondary flex-1 cursor-pointer px-4 py-2.5 text-[0.82rem]"
                  >
                    Cancel
                  </button>
                  <button 
                    onClick={pendingStatusChange.commit || pendingStatusChange.moveToS08}
                    className="flex-[1.5] cursor-pointer rounded-xl border-0 bg-gradient-to-br from-emerald-500 to-emerald-600 px-4 py-2.5 text-[0.84rem] font-bold text-white shadow-[0_4px_12px_rgba(16,185,129,0.3)] transition-opacity hover:opacity-95"
                  >
                    🚀 Confirm & Move to S08
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="mb-3 text-[1.1rem] font-semibold text-ink">Confirm Status Change</div>
                <div className="mb-6 text-[0.95rem] leading-relaxed text-muted">
                  Are you sure you want to change the status of <strong>{pendingStatusChange.leadName}</strong> to <strong className="text-accent">{pendingStatusChange.shortName}</strong>?
                </div>
                
                <div className="flex justify-center gap-4">
                  <button 
                    onClick={pendingStatusChange.cancel}
                    className="crm-saas-btn-secondary flex-1 cursor-pointer px-4 py-2.5 text-[0.85rem]"
                  >
                    Cancel
                  </button>
                  <button 
                    onClick={pendingStatusChange.commit}
                    className="crm-saas-btn-primary flex-1 cursor-pointer px-4 py-2.5 text-[0.85rem]"
                  >
                    Confirm Change
                  </button>
                </div>
              </>
            )}
          </div>
          <style>{`
            @keyframes fadeIn {
              from { opacity: 0; }
              to { opacity: 1; }
            }
            @keyframes scaleUp {
              from { opacity: 0; transform: scale(0.95); }
              to { opacity: 1; transform: scale(1); }
            }
            .column-resizer:hover .resizer-bar,
            .column-resizer.is-resizing .resizer-bar {
              background-color: var(--accent-color) !important;
              width: 3px !important;
            }
            .column-resizer:hover,
            .column-resizer.is-resizing {
              background-color: rgba(37, 99, 235, 0.08);
            }
          `}</style>
        </div>
      )}

      {leadProfileDock}
      {/* History Panel */}
      {selectedLead && profileMode === 'history' && (
        <LeadProfilePanel leadWorkspace
          lead={selectedLead} 
          isOpen={true} 
          onClose={closeLeadProfile}
          mode="history"
          onMinimizeProfile={onMinimizeProfile}
          restoredProfileDraft={restoredProfileDraft}
          teamMembers={teamMembers}
          userRole={userRole}
          userId={userId}
          company={resolvedWorkTenantId || userCompany || 'TNT00001'}
          userName={userName}
          stages={stages}
          onLeadUpdate={(updatedRawLead) => {
             // Process just this single lead to get its new formatted fields
             // Since processLeads expects an array of raw leads, we can pass it
             // and merge back into our data state
             const processed = processLeads([updatedRawLead], teamMembers)[0];
             if (processed?.id) {
               localUpdatedLeadIdsRef.current.add(processed.id);
             }
             setData((current) => current.map(item => item.id === processed.id ? { ...item, ...processed } : item));
             setSelectedLead(current => current?.id === processed.id ? processed : current);
             if (onLeadsChange) {
               onLeadsChange(processed);
             }
          }}
          onNextLead={handleNextLead}
          onPrevLead={handlePrevLead}
          hasNextLead={hasNextLead}
          hasPrevLead={hasPrevLead}
          currentLeadIndex={selectedLeadIndex >= 0 ? selectedLeadIndex + 1 : 1}
          totalLeadsCount={navRowsForProfile.length}
          moduleAccess={moduleAccess}
          onFieldTaskAssigned={handleFieldTaskAssigned}
          onWorkSessionChanged={handleWorkSessionChanged}
        />
      )}
    </div>
    </LeadEmployeeNamesContext.Provider>
  );
}
