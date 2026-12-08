'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { MoreVertical, Trash2, Edit2, ChevronDown, Filter, RotateCcw, Settings, Phone } from 'lucide-react';
import ColumnSelectorModal from './TableControls/ColumnSelectorModal';
import MultiColumnFilterModal from './TableControls/MultiColumnFilterModal';
import ErrorBoundary from '@/components/ErrorBoundary';
import {
  useReactTable,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  flexRender,
} from '@tanstack/react-table';
import { createClient } from '@/utils/supabase/client';
import { triggerWhatsappAutomationForStage } from '@/app/actions/whatsapp';
import { triggerEmailAutomationForStage } from '@/app/actions/emailConfig';
import { logAuditAction } from '@/app/actions/audit';
import { enqueueOfflineAction, canPerformOfflineAction, upsertLeadsLocally, matchesLeadPreviewStage, markLeadStartupTiming, showSyncToast } from '@/utils/offlineSync';
import { normalizeEmployeeName, normalizeStateName, normalizeDistrictName, normalizeCityName } from '@/utils/dataSanitizer';
import MaskedPhoneDisplay, { triggerDirectCall as triggerMaskedPhoneCall } from '@/components/common/MaskedPhoneDisplay';
import Papa from 'papaparse';
import { sendLeadToParty } from '@/app/actions/partyHandoff';
import { notifyAssignedLead } from '@/app/actions/userAlerts';
import { useTableViewPreference, TableViewToggle } from '@/components/common/MobileTableView';
import { getLeadRuntimeProfile, getMobileLeadPage, createLeadRowReader } from '@/utils/leadPerformance';
import { getPrimaryClaimAssignees, getLeadStageAccess,
  getPrimaryLeadHandoff, canClaimPrimaryTeamLead } from '@/utils/reportingHierarchy';
import { claimPrimaryReportingLead } from '@/app/actions/reportingLeadClaims';
import { getLeadFieldAssignmentSummaries } from '@/app/actions/fieldTasks';
import { formatBranchStandard } from '@/utils/branchAccess';
import {
  buildLeadMetaScope,
  loadCachedLeadMeta,
  upsertCachedWorkSessions,
  upsertCachedFieldAssignments,
  upsertSingleWorkSessionCache,
  upsertSingleFieldAssignmentCache
} from '@/utils/leadMetaLocalDb';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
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

const getLeadPhoneNumbers = (lead) => {
  if (!lead) return [];
  const nums = [
    lead.phone,
    lead.business_contact_1,
    lead.business_contact_2,
    lead.business_alt_1,
    lead.business_alt_2,
    lead.mobile,
    lead.contact_no_2
  ];
  const unique = [];
  const seen = new Set();
  for (const n of nums) {
    if (n && typeof n === 'string' && n.trim()) {
      const clean = n.trim();
      if (!seen.has(clean)) {
        seen.add(clean);
        unique.push(clean);
      }
    }
  }
  return unique;
};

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
      duration = Math.round(diffMs / 60000);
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
    const searchTokens = [
      lead.lead_ref_id, lead.name, lead.company, lead.business_name,
      lead.business_type, lead.priority, lead.investment, lead.buying_timeline,
      lead.phone, lead.mobile, lead.contact_no_2,
      lead.email, lead.business_email,
      lead.business_email_1, lead.business_email_2, lead.business_alt_email_1, lead.business_alt_email_2,
      lead.cp1_email_2, lead.cp2_email_1, lead.cp2_email_2, lead.cp3_email_1, lead.cp3_email_2,
      lead.business_contact_1, lead.business_contact_2, lead.business_alt_1, lead.business_alt_2, lead.business_contact_aio,
      lead.cp1_name, lead.cp2_name, lead.cp3_name,
      lead.cp1_mobile_2, lead.cp1_alt_1, lead.cp1_alt_2,
      lead.cp2_mobile_1, lead.cp2_mobile_2, lead.cp2_alt_1, lead.cp2_alt_2,
      lead.cp3_mobile_1, lead.cp3_mobile_2, lead.cp3_alt_1, lead.cp3_alt_2, lead.cp_mobile_aio,
      cityName, districtName, stateName, lead.pin_code, lead.tehsil_name, lead.block_name, lead.address,
      lead.source_name, lead.source, lead.requirement, lead.our_company,
      lead.status, lastStatus, latestRemark,
      assignedToName, lead.field_person_name, lead.field_person,
      latestEmpName, createdBy, entryBy
    ].filter(Boolean).join(' ').toLowerCase();

    const searchDigits = [
      lead.phone, lead.mobile, lead.contact_no_2,
      lead.business_contact_1, lead.business_contact_2, lead.business_alt_1, lead.business_alt_2, lead.business_contact_aio,
      lead.cp1_mobile_2, lead.cp1_alt_1, lead.cp1_alt_2,
      lead.cp2_mobile_1, lead.cp2_mobile_2, lead.cp2_alt_1, lead.cp2_alt_2,
      lead.cp3_mobile_1, lead.cp3_mobile_2, lead.cp3_alt_1, lead.cp3_alt_2, lead.cp_mobile_aio
    ].filter(Boolean).join(' ').replace(/[^0-9\s]/g, '');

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
      style={{ padding: '0.25rem 0.5rem', background: '#3b82f6', color: 'white', borderRadius: '4px', border: 'none',
        cursor: isClaiming ? 'wait' : 'pointer', fontSize: '0.75rem', fontWeight: 'bold', opacity: isClaiming ? 0.65 : 1 }}>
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
      return (
        <button 
          onClick={() => updateAssignee(info.table.options.meta?.userId)}
          style={{ padding: '0.25rem 0.5rem', background: '#3b82f6', color: 'white', borderRadius: '4px', border: 'none', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 'bold' }}
        >
          Claim Lead
        </button>
      );
    }
    return <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.35rem' }}>
      <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>{currentDisplayName}</span>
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
    {teamClaimButton}
    <select 
      value={assignedToId || ''} 
      onFocus={() => setIsInteracting(true)}
      onMouseEnter={() => setIsInteracting(true)}
      onChange={(e) => updateAssignee(e.target.value)}
      title={currentDisplayName}
      style={{ 
        padding: '0.35rem 0.5rem', 
        borderRadius: '4px', 
        fontSize: '0.82rem', 
        border: '1px solid var(--border-light)', 
        outline: 'none', 
        cursor: 'pointer', 
        width: '100%',
        minWidth: '165px',
        maxWidth: '100%',
        backgroundColor: 'var(--bg-surface)',
        color: 'var(--text-primary)'
      }}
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
        style={{
          background: 'none',
          border: '1px dashed var(--border-light, #cbd5e1)',
          borderRadius: '4px',
          padding: '2px 8px',
          fontSize: '0.74rem',
          color: 'var(--text-secondary, #64748b)',
          cursor: 'pointer'
        }}
        title="Assign Field Person in Update History"
      >
        + Assign Field
      </button>
    );
  }

  let statusBadge = { bg: '#fef3c7', color: '#b45309', label: '⏳ Scheduled' };
  if (isFlagged) {
    statusBadge = { bg: '#fee2e2', color: '#dc2626', label: '🚨 Fake / Flagged' };
  } else if (visitMode === 'PHYSICAL_VISIT' || visitMode === 'Physical') {
    statusBadge = { bg: '#dcfce7', color: '#166534', label: '🟢 Physical Visit' };
  } else if (visitMode === 'TELEPHONIC_CALL' || visitMode === 'Telephonic') {
    statusBadge = { bg: '#eff6ff', color: '#1d4ed8', label: '🔵 Telephonic' };
  } else if (visitMode === 'WHATSAPP_CHAT' || visitMode === 'WhatsApp') {
    statusBadge = { bg: '#ecfdf5', color: '#047857', label: '💬 WhatsApp' };
  } else if (taskStatus === 'IN_PROGRESS') {
    statusBadge = { bg: '#fef3c7', color: '#b45309', label: '🚗 In Progress' };
  } else if (taskStatus === 'COMPLETED') {
    statusBadge = { bg: '#dcfce7', color: '#166534', label: '✅ Completed' };
  } else if (taskStatus === 'CANCELLED') {
    statusBadge = { bg: '#fee2e2', color: '#dc2626', label: '❌ Cancelled' };
  }

  return (
    <div
      onClick={onOpenHistory}
      title={taskCode ? `Task ${taskCode} • Click to view or assign field visit` : 'Click to view or assign field visit'}
      style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start', cursor: 'pointer' }}
    >
      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)' }}>
        {fieldPerson || 'Field Person'}
      </span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '0.68rem', fontWeight: 700, padding: '1px 5px', borderRadius: '4px', background: statusBadge.bg, color: statusBadge.color }}>
          {statusBadge.label}
        </span>
        {taskCode && (() => {
          const isSelfChk = String(taskCode).toUpperCase().startsWith('CHK-');
          return (
            <span
              title={isSelfChk ? 'Self Check-In Visit ID' : 'Assigned Field Task ID'}
              style={{
                fontSize: '0.67rem',
                fontWeight: 700,
                fontFamily: 'monospace',
                padding: '1px 5px',
                borderRadius: '4px',
                background: isSelfChk ? '#ecfdf5' : '#eff6ff',
                color: isSelfChk ? '#047857' : '#1d4ed8',
                border: `1px solid ${isSelfChk ? '#a7f3d0' : '#bfdbfe'}`
              }}
            >
              {isSelfChk ? `🏃 ${taskCode}` : taskCode}
            </span>
          );
        })()}
        {totalTasksCount > 1 && (
          <span
            title={`${totalTasksCount} field tasks assigned (${activeTasksCount} active). Click to view all tasks in history.`}
            style={{ fontSize: '0.66rem', fontWeight: 700, padding: '1px 5px', borderRadius: '9999px', background: '#f0f9ff', color: '#0369a1', border: '1px solid #bae6fd' }}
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
        style={{
          padding: '0.25rem 0.65rem',
          borderRadius: '9999px',
          fontSize: '0.78rem',
          fontWeight: 700,
          backgroundColor: 'rgba(16, 185, 129, 0.12)',
          color: '#059669',
          border: '1.5px solid rgba(16, 185, 129, 0.35)',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          cursor: 'not-allowed',
          whiteSpace: 'nowrap'
        }}
        title="Sales stage is locked because this lead is transferred to Party Master. Profile details remain editable."
      >
        <span>🔒</span>
        <span>{status.includes('>') ? status.split('>').pop() : 'Transferred to Party Master'}</span>
      </div>
    );
  }

  return (
    <div
      style={{
        padding: '0.25rem 0.65rem',
        borderRadius: '9999px',
        fontSize: '0.8rem',
        fontWeight: 600,
        backgroundColor: `var(--status-${cleanClass}-bg, #e2e8f0)`,
        color: `var(--status-${cleanClass}-text, #334155)`,
        border: '1px solid rgba(0,0,0,0.1)',
        display: 'inline-block',
        maxWidth: '100%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        cursor: 'default'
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
  const clean = String(rawNumber || '').trim();
  if (!clean) return;

  if (typeof window.__crm_direct_call === 'function') {
    window.__crm_direct_call(clean, { source: 'lead-data' });
  } else {
    triggerMaskedPhoneCall(clean);
  }
};

// Reusable Cell for AIO Phone columns with direct click-to-call icon, masking, eye toggle and copy
const AioPhoneCell = ({ info }) => {
  const rawValue = info.getValue();
  if (!rawValue) return <span style={{ color: 'var(--text-secondary)' }}>-</span>;

  return (
    <div style={{ display: 'inline-flex', alignItems: 'center' }}>
      <MaskedPhoneDisplay phone={rawValue} size="sm" onCall={triggerDirectCall} />
    </div>
  );
};

// Reusable Cell for Our Company / Branch column with standardized UID and Branch Name
const LeadCompanyCell = ({ info }) => {
  const rawValue = info.getValue();
  if (!rawValue) return <span style={{ color: 'var(--text-secondary)' }}>-</span>;
  const formatted = formatBranchStandard(rawValue);
  return (
    <span 
      title={formatted} 
      style={{ 
        fontWeight: 600, 
        fontSize: '0.8rem',
        color: 'var(--text-primary)',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        display: 'block'
      }}
    >
      {formatted}
    </span>
  );
};

const formatWorkSessionIST = (iso) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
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

const formatISTDateKey = (iso) => {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date(iso));
  } catch {
    return '';
  }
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
    header: 'Lead Profile',
    size: 70,
    minSize: 50,
    maxSize: 120,
    cell: info => {
      const lead = info.row.original;
      return (
        <button onClick={() => info.table.options.meta?.onOpenProfile(lead, 'edit')} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--accent-color)' }} title="Edit Lead Registration Form">
          <Edit2 size={16} />
        </button>
      );
    }
  },
  { accessorKey: 'lead_ref_id', header: 'Lead ID', size: 110, minSize: 70, maxSize: 250, cell: info => <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', fontWeight: 600, fontFamily: 'monospace' }}>{info.getValue()}</span> },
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
  { 
    id: 'business_contact_aio',
    header: 'Business Contact in AIO',
    size: 180,
    minSize: 100,
    maxSize: 400,
    accessorFn: row => {
      const explicit = row.business_contact_aio || row.business_contact_in_aio || row['Business Contact in AIO'];
      if (explicit) return explicit;
      return [row.business_contact_1, row.business_contact_2, row.business_alt_1, row.business_alt_2].filter(Boolean).join(', ');
    },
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
    accessorFn: row => [row.name, row.cp2_name, row.cp3_name].filter(Boolean).join(', ')
  },
  { 
    id: 'cp_mobile_aio',
    header: 'CP Mobile in AIO',
    size: 180,
    minSize: 100,
    maxSize: 400,
    accessorFn: row => {
      const explicit = row.cp_mobile_aio || row.cp_mobile_in_aio || row['CP Mobile in AIO'];
      if (explicit) return explicit;
      return [
        row.phone, row.cp1_mobile_2, row.cp1_alt_1, row.cp1_alt_2,
        row.cp2_mobile_1, row.cp2_mobile_2, row.cp2_alt_1, row.cp2_alt_2,
        row.cp3_mobile_1, row.cp3_mobile_2, row.cp3_alt_1, row.cp3_alt_2
      ].filter(Boolean).join(', ');
    },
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
    minSize: 130, 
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
    accessorKey: 'status',
    header: 'Lead Status',
    size: 240,
    minSize: 120,
    maxSize: 500,
    cell: info => <LeadStatusCell info={info} />
  },
  {
    id: 'whatsapp',
    header: 'Message Sender',
    size: 135,
    minSize: 105,
    maxSize: 220,
    enableColumnFilter: false,
    enableGlobalFilter: false,
    cell: info => {
      const lead = info.row.original;
      const phone = lead.phone || lead.business_contact_1;
      return (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {phone && (
            <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" title="Personal WhatsApp" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', backgroundColor: '#25D366', color: '#fff', borderRadius: '4px', textDecoration: 'none', fontWeight: 'bold', fontSize: '10px' }}>
              WA
            </a>
          )}
          <button 
            onClick={() => info.table.options.meta?.onOpenWhatsapp(lead)}
            title="Send Official Message"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', backgroundColor: 'var(--accent-color)', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '10px' }}
          >
            API
          </button>
          <button 
            type="button"
            onClick={() => info.table.options.meta?.onOpenEmail(lead)}
            title="Send Official Email"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '32px', height: '28px', backgroundColor: '#0284c7', color: '#fff', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold', fontSize: '10px' }}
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
    enableColumnFilter: false,
    enableGlobalFilter: false,
    cell: info => {
      const lead = info.row.original;
      const isLeadInS08 = Boolean(lead.status && (lead.status.startsWith('8;') || lead.status.startsWith('08') || lead.status.toLowerCase().includes('transfer to party')));
      const isLeadPendingTransfer = Boolean(isLeadInS08 && lead.status.toLowerCase().includes('pending'));
      const isLeadFrozen = Boolean(isLeadInS08 && !isLeadPendingTransfer);

      return (
        <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
          <button onClick={() => info.table.options.meta?.onOpenProfile(lead, 'history')} style={{ padding: '0.25rem 0.5rem', fontSize: '0.75rem', borderRadius: '4px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', cursor: 'pointer', color: 'var(--text-secondary)' }}>
            Update History
          </button>
          {isLeadFrozen ? (
            <span 
              style={{ fontSize: '0.72rem', padding: '0.2rem 0.45rem', borderRadius: '4px', background: 'rgba(16,185,129,0.12)', color: '#059669', border: '1px solid rgba(16,185,129,0.3)', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }} 
              title="Transferred to Party Master (S00) - Locked"
            >
              🔒 S00 Transferred
            </span>
          ) : isLeadInS08 && (
            <button
              type="button"
              onClick={async (e) => {
                e.stopPropagation();
                const ok = window.confirm(`Kya aap "${lead.company || lead.name}" ko Party Master (S00) me confirm & transfer karna chahte hain?\n\nConfirm hone ke baad Party Master S00 me draft ban jayega aur lead freeze (locked) ho jayegi.`);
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
              style={{
                padding: '0.25rem 0.5rem',
                fontSize: '0.73rem',
                fontWeight: 700,
                borderRadius: '4px',
                border: '1px solid rgba(16,185,129,0.4)',
                background: 'rgba(16,185,129,0.12)',
                color: '#10b981',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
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
      const val = info.getValue();
      if (!val || val === 'Pending New') {
        return (
          <span 
            style={{ 
              fontSize: '0.78rem', 
              fontWeight: 600, 
              padding: '0.2rem 0.6rem', 
              borderRadius: '9999px', 
              backgroundColor: '#fef3c7', 
              color: '#b45309', 
              border: '1px solid #fde68a', 
              display: 'inline-block',
              whiteSpace: 'nowrap'
            }}
          >
            Pending New
          </span>
        );
      }
      
      const cleanClass = val.toLowerCase().replace(/\s+/g, '');

      return (
        <span 
          style={{ 
            fontSize: '0.8rem', 
            fontWeight: 600, 
            padding: '0.25rem 0.65rem', 
            borderRadius: '9999px', 
            backgroundColor: `var(--status-${cleanClass}-bg, #e2e8f0)`, 
            color: `var(--status-${cleanClass}-text, #334155)`, 
            border: '1px solid rgba(0,0,0,0.1)', 
            display: 'inline-block',
            whiteSpace: 'nowrap'
          }}
          title={val}
        >
          {val}
        </span>
      );
    }
  },
  { accessorKey: 'last_timestamp', header: 'Last Timestamp', size: 160, minSize: 90, maxSize: 300, cell: info => {
      const val = info.getValue();
      if (!val) return '';
      const pad = (n) => String(n).padStart(2, '0');
      const d = new Date(val);
      return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }},
  { accessorKey: 'next_follow_up_date', header: 'Next Follow-up Date', size: 160, minSize: 90, maxSize: 300, cell: info => {
      const val = info.getValue();
      if (!val) return '';
      const pad = (n) => String(n).padStart(2, '0');
      const d = new Date(val);
      return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }},
  { accessorKey: 'latest_remark', header: 'Remarks', size: 240, minSize: 100, maxSize: 600 },
  { accessorKey: 'latest_emp_name', header: 'Last Emp Name', size: 145, minSize: 80, maxSize: 300, cell: info => {
      const val = info.getValue();
      if (!val || val === 'Agent' || val === 'System') return val || 'Agent';
      const teamMembers = info.table.options.meta?.teamMembers || [];
      const member = teamMembers.find(m => m.email?.split('@')[0] === val || m.user_id === val);
      return member ? member.emp_name : val;
  }},
  { accessorKey: 'completion_count', header: 'Actual Completion of Count', size: 160, minSize: 90, maxSize: 300 },
  { accessorKey: 'last_follow_up_duration', header: 'Last Follow-UP Duration in Minute', size: 180, minSize: 90, maxSize: 350 },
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
        return <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>—</span>;
      }
      return (
        <span
          style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}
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
        return <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>—</span>;
      }
      if (summary.hasActiveSession || summary.lastStatus === 'active') {
        return (
          <span style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.25rem',
            fontSize: '0.73rem',
            fontWeight: 700,
            padding: '0.2rem 0.5rem',
            borderRadius: '9999px',
            backgroundColor: '#dcfce7',
            color: '#166534',
            border: '1px solid #86efac',
            whiteSpace: 'nowrap'
          }}>
            🟢 Live Working
          </span>
        );
      }
      if (!summary.lastCheckOutAt) {
        return <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>—</span>;
      }
      const isManual = summary.lastCheckoutReason === 'manual' || summary.lastStatus === 'checked_out';
      return (
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'nowrap' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
            {formatWorkSessionIST(summary.lastCheckOutAt)}
          </span>
          <span style={{
            fontSize: '0.64rem',
            fontWeight: 700,
            padding: '1px 5px',
            borderRadius: '4px',
            backgroundColor: isManual ? '#e0f2fe' : '#fef3c7',
            color: isManual ? '#0369a1' : '#b45309',
            whiteSpace: 'nowrap'
          }}>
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
    cell: info => {
      const lead = info.row.original;
      const summary = info.table.options.meta?.workSessionMap?.[lead.id];
      if (!summary || !summary.sessionCount) {
        return <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>—</span>;
      }
      return (
        <div
          style={{ display: 'flex', flexDirection: 'column', gap: '1px', lineHeight: 1.25 }}
          title={`${summary.sessionCount} check-in session(s) · Active: ${formatWorkDurationShort(summary.activeSeconds)} · Full history: Update History → Work Time`}
        >
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#0f766e', whiteSpace: 'nowrap' }}>
            ⏱️ {formatWorkDurationShort(summary.totalSeconds)}
          </span>
          <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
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
      return String(
        lead.business_contact_aio ||
        lead.business_contact_in_aio ||
        lead['Business Contact in AIO'] ||
        [lead.business_contact_1, lead.business_contact_2, lead.business_alt_1, lead.business_alt_2].filter(Boolean).join(', ')
      ).toLowerCase().trim();
    case 'business_email_aio':
      return [lead.business_email_1, lead.business_email_2, lead.business_alt_email_1, lead.business_alt_email_2]
        .filter(Boolean).join(', ').toLowerCase().trim();
    case 'cp_name_aio':
      return [lead.name, lead.cp2_name, lead.cp3_name].filter(Boolean).join(', ').toLowerCase().trim();
    case 'cp_mobile_aio':
      return String(
        lead.cp_mobile_aio ||
        lead.cp_mobile_in_aio ||
        lead['CP Mobile in AIO'] ||
        [
          lead.phone, lead.cp1_mobile_2, lead.cp1_alt_1, lead.cp1_alt_2,
          lead.cp2_mobile_1, lead.cp2_mobile_2, lead.cp2_alt_1, lead.cp2_alt_2,
          lead.cp3_mobile_1, lead.cp3_mobile_2, lead.cp3_alt_1, lead.cp3_alt_2
        ].filter(Boolean).join(', ')
      ).toLowerCase().trim();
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
  if (columnId === 'state_name') {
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

const LeadTableRow = React.memo(({ row, activeRowId, idx, onRowClick }) => {
  const isActive = activeRowId === row.id;
  return (
    <tr 
      onClick={() => onRowClick(row.id)}
      className={`lead-table-row ${isActive ? 'active-row' : ''}`}
      style={{ 
        borderBottom: '1px solid var(--border-light)', 
        backgroundColor: isActive 
          ? 'var(--table-row-selected, var(--th-filtered-bg))' 
          : (idx % 2 === 0 ? 'var(--table-row-odd, var(--bg-surface))' : 'var(--table-row-even, var(--bg-primary))'),
        borderLeft: isActive ? '3px solid var(--accent-color)' : '3px solid transparent',
        cursor: 'pointer'
      }}
    >
      {row.getVisibleCells().map(cell => (
        <td 
          key={cell.id} 
          style={{ 
            padding: '0.78rem 1rem', 
            fontSize: '0.86rem',
            width: cell.column.getSize(),
            minWidth: `${cell.column.columnDef.minSize || 50}px`,
            maxWidth: cell.column.columnDef.maxSize ? `${cell.column.columnDef.maxSize}px` : undefined,
            boxSizing: 'border-box',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            borderRight: '1px solid var(--border-light)',
            color: 'var(--text-primary)'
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
  if (a.lead_date !== b.lead_date || a.source_name !== b.source_name || a.business_type !== b.business_type ||
    a.entry_by !== b.entry_by || a.created_by !== b.created_by) return true;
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
            const processed = processLeads([rawLead], teamMembers, idx)[0] || rawLead;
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
          if (localUpdatedLeadIdsRef.current.size === 0) return processed;
          const localRows = new Map(current.filter(row => localUpdatedLeadIdsRef.current.has(row.id) &&
            localRowsAtStart.get(row.id) !== row)
            .map(row => [row.id, row]));
          return processed.map(row => localRows.get(row.id) || row);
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
  const [localMinimizedProfiles, setLocalMinimizedProfiles] = useState(EMPTY_MINIMIZED_PROFILES);
  const [restoredProfile, setRestoredProfile] = useState(null);
  const minimizedProfiles = minimizedLeadDock?.profiles ?? localMinimizedProfiles;
  const updateMinimizedProfiles = minimizedLeadDock?.update ?? setLocalMinimizedProfiles;

  const openLeadProfile = useCallback((lead, mode) => {
    setProfileMode(mode);
    setSelectedLead(lead);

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
      setIsMobile(window.innerWidth <= 768);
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
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('leadTableColumnOrder');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            // Keep saved order, and append any new columns that didn't exist before
            const existingSet = new Set(parsed);
            const missing = defaultOrder.filter(id => !existingSet.has(id));
            return [...parsed, ...missing];
          }
        }
      } catch (e) {
        console.error('Error reading leadTableColumnOrder from localStorage', e);
      }
    }
    return defaultOrder;
  });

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
    if (typeof window !== 'undefined' && columnSizing && Object.keys(columnSizing).length > 0) {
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

    const cleanDigits = q.replace(/[^0-9]/g, '');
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
        const d = new Date(rawDate);
        const pad = (n) => String(n).padStart(2, '0');
        const rowDateStr = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
        return rowDateStr === filterValue;
      }
      if (val) {
        const pad = (n) => String(n).padStart(2, '0');
        const d = new Date(val);
        val = `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
    
    if (columnId === 'status') {
      const filters = Array.isArray(filterValue) ? filterValue : [filterValue];
      return filters.some(f => {
        if (f === '1;' && (!val || !/^[1-7];/.test(val))) return true;
        return val.startsWith(f) || val === f;
      });
    }

    const set = getNormalizedFilterSet(columnId, filterValue, null);
    return set ? set.has(val) : false;
  }, []);

  const finalColumns = useMemo(() => columns.map(c => ({ ...c, filterFn: multiSelectFilter })), [multiSelectFilter]);

  // ⚡ PERF FIX: Pre-compile filter rules once — outside per-row loop — and short-circuit on first match/fail
  const stageFilteredData = useMemo(() => {
    // When viewing dashboards, bypass TanStack table row model generation completely to eliminate UI freeze
    if (stageFilter === 'lead_dashboard' || stageFilter === 'dashboard' || stageFilter === 'hourly_work') {
      return [];
    }

    // Exclude incomplete drafts from operational lead table (All Leads & pipeline stages)
    let result = (data || []).filter(lead => lead && lead.status !== 'DRAFT');
    if (stageFilter && stageFilter !== 'all') {
      result = result.filter(lead => matchesLeadPreviewStage(lead, stageFilter));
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
          switch (condition) {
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
  }, [data, stageFilter, filterRules, filterConditionType]);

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
  }, [stageFilter, globalFilter, columnFilters, filterRules, filterConditionType]);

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

  const table = useReactTable({
    data: leadProfile.mobile ? mobilePage.rows : stageFilteredData,
    manualFiltering: leadProfile.mobile,
    manualPagination: leadProfile.mobile,
    rowCount: leadProfile.mobile ? mobileFilteredData.length : undefined,
    getRowId: leadProfile.mobile ? lead => String(lead.id) : undefined,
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
      pagination: leadProfile.mobile ? mobilePage.pagination : pagination,
      columnOrder,
      columnSizing,
    },
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: updater => setPagination(current => typeof updater === 'function'
      ? updater(leadProfile.mobile ? mobilePage.pagination : current) : updater),
    onColumnOrderChange: setColumnOrder,
    onColumnSizingChange: setColumnSizing,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    meta: {
      teamMembers,
      teamMemberMap,
      fieldAssignMap,
      workSessionMap,
      stages,
      userRole,
      userName,
      moduleAccess,
      userId,
      canWrite,
      primaryLeadAssignees,
      setPendingStatusChange,
      onOpenProfile: openLeadProfile,
      onOpenWhatsapp: (lead) => {
        setWhatsappModalLead(lead);
      },
      onOpenEmail: (lead) => {
        setEmailModalLead(lead);
      },
      updateLeadInState: (processedLead) => {
        if (processedLead?.id) {
          localUpdatedLeadIdsRef.current.add(processedLead.id);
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

  const visibleRowLeadIdsKey = table.getRowModel().rows
    .slice(0, 250)
    .map(r => r.original?.id)
    .filter(Boolean)
    .join(',');

  useEffect(() => {
    if (!visibleRowLeadIdsKey) return;
    const fetchedSet = fetchedFieldIdsRef.current;
    const ids = visibleRowLeadIdsKey
      .split(',')
      .filter(id => id && !fetchedSet.has(id));
    if (ids.length === 0) return;

    let active = true;
    let settled = false;
    ids.forEach(id => fetchedSet.add(id));

    getLeadFieldAssignmentSummaries(ids)
      .then(summaryMap => {
        settled = true;
        if (!active || !summaryMap || typeof summaryMap !== 'object') return;
        if (Object.keys(summaryMap).length > 0) {
          setFieldAssignMap(prev => ({ ...prev, ...summaryMap }));
        }
      })
      .catch(() => {
        settled = true;
        ids.forEach(id => fetchedSet.delete(id));
      });

    return () => {
      active = false;
      if (!settled) {
        ids.forEach(id => fetchedSet.delete(id));
      }
    };
  }, [visibleRowLeadIdsKey]);

  useEffect(() => {
    if (!visibleRowLeadIdsKey) return;
    const fetchedSet = fetchedWorkIdsRef.current;
    const ids = visibleRowLeadIdsKey
      .split(',')
      .filter(id => id && !fetchedSet.has(id));
    if (ids.length === 0) return;

    let active = true;
    let settled = false;
    ids.forEach(id => fetchedSet.add(id));

    const timer = setTimeout(() => {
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
          settled = true;
          if (!active || !res?.success || !res.map || typeof res.map !== 'object') return;
          if (Object.keys(res.map).length > 0) {
            setWorkSessionMap(prev => ({ ...prev, ...res.map }));
          }
        })
        .catch(() => {
          settled = true;
          ids.forEach(id => fetchedSet.delete(id));
        });
    }, 100);

    return () => {
      active = false;
      clearTimeout(timer);
      if (!settled) {
        ids.forEach(id => fetchedSet.delete(id));
      }
    };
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
    const pad = (n) => String(n).padStart(2, '0');
    const formatDateTime = (val) => {
      if (!val) return '';
      const d = new Date(val);
      return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };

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
      if (formattedVal) {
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
    return activeColumnUniqueValues.filter(v => v.toLowerCase().includes(query));
  }, [activeColumnUniqueValues, filterSearchText]);

  const exportToCSV = () => {
    const canExport = (userRole === 'admin' || userRole === 'Admin' || moduleAccess?.can_export_data === true || canImportExport || moduleAccess?.can_import_export === true || globalRolePermissions?.export);
    if (!canExport) {
      alert('Permission Denied: You do not have permission to export leads data.');
      return;
    }
    // Get the currently filtered rows
    const rows = table.getRowModel().rows;
    if (rows.length === 0) return alert('No data to export');
    
    // Define headers
    const headers = [
      'Lead ID', 'Lead Date', 'Business Type', 'Business Name', 
      'Business Contact in AIO', 'Business Mail in AIO', 
      'CP Name in AIO', 'CP Mobile in AIO', 'CP Mail in AIO', 
      'State', 'District', 'PIN Code', 'Location Name', 'Tehsil Name', 'Block Name', 'Lead Priority Type', 'Full Address', 
      'Requirement', 'Investment', 'Buying Timeline', 'Status', 'Last Status',
      'Last Timestamp', 'Next Follow-up Date', 'Remarks', 
      'Emp Name', 'Actual Completion of Count', 'Last Follow-UP Duration in Minute'
    ];
    
    // Map data to CSV format
    const csvContent = [
      headers.join(','),
      ...rows.map(row => {
        const d = row.original;
        
        const bContact = [d.business_contact_1, d.business_contact_2, d.business_alt_1, d.business_alt_2].filter(Boolean).join(' | ');
        const bMail = [d.business_email_1, d.business_email_2, d.business_alt_email_1, d.business_alt_email_2].filter(Boolean).join(' | ');
        const cpName = [d.name, d.cp2_name, d.cp3_name].filter(Boolean).join(' | ');
        const cpMobile = [
          d.phone, d.cp1_mobile_2, d.cp1_alt_1, d.cp1_alt_2,
          d.cp2_mobile_1, d.cp2_mobile_2, d.cp2_alt_1, d.cp2_alt_2,
          d.cp3_mobile_1, d.cp3_mobile_2, d.cp3_alt_1, d.cp3_alt_2
        ].filter(Boolean).join(' | ');
        const cpMail = [
          d.email, d.cp1_email_2,
          d.cp2_email_1, d.cp2_email_2,
          d.cp3_email_1, d.cp3_email_2
        ].filter(Boolean).join(' | ');

        // Clean up remark text by removing newlines and quotes to avoid breaking CSV
        const cleanRemark = (d.latest_remark || '').replace(/"/g, '""').replace(/\n/g, ' ');

        return [
          d.lead_ref_id || d.id,
          `"${d.lead_date || ''}"`,
          `"${d.business_type || ''}"`,
          `"${d.company || ''}"`,
          `"${bContact}"`,
          `"${bMail}"`,
          `"${cpName}"`,
          `"${cpMobile}"`,
          `"${cpMail}"`,
          `"${d.state_name || ''}"`,
          `"${d.district_name || ''}"`,
          `"${d.pin_code || ''}"`,
          `"${d.city_name || ''}"`,
          `"${d.tehsil_name || ''}"`,
          `"${d.block_name || ''}"`,
          `"${d.priority || ''}"`,
          `"${(d.address || '').replace(/"/g, '""').replace(/\n/g, ' ')}"`,
          `"${(d.requirement || '').replace(/"/g, '""').replace(/\n/g, ' ')}"`,
          `"${d.investment || ''}"`,
          `"${d.buying_timeline || ''}"`,
          `"${d.status || ''}"`,
          `"${d.last_status || ''}"`,
          `"${d.last_timestamp || ''}"`,
          `"${d.next_follow_up_date || ''}"`,
          `"${cleanRemark}"`,
          `"${d.latest_emp_name || ''}"`,
          d.completion_count || 0,
          `"${d.last_follow_up_duration || ''}"`
        ].join(',');
      })
    ].join('\n');

    // Create Blob and trigger download
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `leads_export_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleFileUpload = (e) => {
    const canImport = (userRole === 'admin' || userRole === 'Admin' || moduleAccess?.can_import_data === true || canImportExport || moduleAccess?.can_import_export === true || globalRolePermissions?.import);
    if (!canImport) {
      alert('Permission Denied: You do not have permission to import leads data.');
      return;
    }
    const file = e.target.files[0];
    if (!file) return;
    setIsImporting(true);
    
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        const rows = results.data;
        let successCount = 0;
        
        for (const row of rows) {
          // Map CSV columns to db columns (assuming standard headers from Export)
          const newLead = {
            name: row['Name'] || row['name'] || 'Unknown',
            company: row['Company'] || row['company'] || '',
            phone: row['Phone'] || row['phone'] || '',
            email: row['Email'] || row['email'] || '',
            status: row['Status'] || row['status'] || 'New',
            priority: row['Priority'] || row['priority'] || 'Medium',
            deal_value: row['Deal Value'] || row['deal_value'] || 0,
            source: row['Source'] || row['source'] || 'Website',
          };
          
          const { data, error } = await supabase.from('leads').insert([newLead]).select();
          if (!error && data && data.length > 0) {
            successCount++;
            const { count } = await supabase.from('leads').select('*', { count: 'exact', head: true });
            const d = new Date(data[0].created_at || new Date());
            const dateStr = d.toISOString().split('T')[0].replace(/-/g, '');
            const seq = String(count).padStart(7, '0');
            const newFormattedId = dateStr + seq;
            await supabase.from('leads').update({ lead_ref_id: newFormattedId }).eq('id', data[0].id);
          }
        }
        
        setIsImporting(false);
        try {
          await logAuditAction('Import Leads', `Imported ${successCount} leads via CSV file`);
        } catch (e) {
          console.error('Audit Log failed', e);
        }
        alert(`Successfully imported ${successCount} leads!`);
        // Refresh the file input
        if (fileInputRef.current) fileInputRef.current.value = '';
      },
      error: (error) => {
        setIsImporting(false);
        alert('Error parsing CSV: ' + error.message);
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

  const { leadTableColumns, leadTableVisibleKeys } = useMemo(() => {
    const filterableCols = table.getAllLeafColumns().filter(c => c.id !== 'actions' && c.id !== 'select');
    return {
      leadTableColumns: filterableCols.map(c => ({
        key: c.id,
        label: typeof c.columnDef.header === 'string' ? c.columnDef.header : c.id
      })),
      leadTableVisibleKeys: filterableCols.filter(c => c.getIsVisible()).map(c => c.id)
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

  const selectedLeadIndex = useMemo(() => {
    if (!selectedLead || !filteredLeadRows || filteredLeadRows.length === 0) return -1;
    return filteredLeadRows.findIndex(l => l.id === selectedLead.id);
  }, [selectedLead, filteredLeadRows]);

  const hasPrevLead = selectedLeadIndex > 0;
  const hasNextLead = selectedLeadIndex >= 0 && selectedLeadIndex < filteredLeadRows.length - 1;

  const handlePrevLead = () => {
    if (selectedLeadIndex > 0) {
      const prevRaw = filteredLeadRows[selectedLeadIndex - 1];
      const processed = processLeads([prevRaw], teamMembers)[0] || prevRaw;
      openLeadProfile(processed, profileMode);
    }
  };

  const handleNextLead = () => {
    if (selectedLeadIndex >= 0 && selectedLeadIndex < filteredLeadRows.length - 1) {
      const nextRaw = filteredLeadRows[selectedLeadIndex + 1];
      const processed = processLeads([nextRaw], teamMembers)[0] || nextRaw;
      openLeadProfile(processed, profileMode);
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
      <div className="card" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', height: '100%', flex: 1, minHeight: 0 }}>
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
          <LeadProfilePanel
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
            totalLeadsCount={filteredLeadRows.length}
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
    <div className="card lead-data">
      
      {/* Search, Filters, and Export Header */}
      <div className="lead-data-toolbar">
        
        {/* Left Side: Search, Status Filter & Clear Filters */}
        <div className="lead:flex lead:min-w-0 lead:flex-[1_1_25rem] lead:flex-wrap lead:items-center lead:gap-2">
          <div className="lead-data-search">
            <input
              type="text"
              aria-label="Search leads"
              placeholder="Search name, email, phone…"
              value={searchInput}
              onChange={e => handleSearchChange(e.target.value)}
              className="lead-data-control"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => handleSearchChange('')}
                aria-label="Clear search"
                className="lead-data-clear-search"
              >
                ✕
              </button>
            )}
          </div>
          {(() => {
            const rawStatusFilter = table.getColumn('status')?.getFilterValue();
            const scalarStatusFilter = Array.isArray(rawStatusFilter)
              ? (rawStatusFilter.length === 1 ? rawStatusFilter[0] : (rawStatusFilter.length > 1 ? '__multiple__' : ''))
              : (rawStatusFilter ?? '');
            
            return (
              <select
                aria-label="Lead status"
                value={scalarStatusFilter}
                onChange={e => table.getColumn('status')?.setFilterValue(e.target.value || undefined)}
                className="lead-data-control lead:min-w-0 lead:flex-[1_1_9rem] lead:sm:max-w-52"
              >
                {scalarStatusFilter === '__multiple__' && (
                  <option value="__multiple__" disabled>{`${rawStatusFilter.length} Statuses Selected`}</option>
                )}
                <option value="">All Statuses</option>
                {stages.map((stageObj, i) => {
                  const stageNum = i + 1;
                  if (!showStage(`${stageNum};`)) return null;

                  const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
                  return (
                    <React.Fragment key={`filter-stage-${i}`}>
                      <option disabled style={{ fontWeight: 'bold', color: 'var(--text-secondary)' }}>{stageObj.name}</option>
                      {stageObj.substages.map((sub, j) => {
                        const subNum = String(j + 1).padStart(2, '0');
                        const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
                        const val = sub.startsWith(prefix) ? sub : `${prefix}${sub.includes('>') ? sub.split('>').pop() : sub}`;
                        return <option key={val} value={val}>{val}</option>;
                      })}
                    </React.Fragment>
                  );
                })}
              </select>
            );
          })()}

          {activeFilterCount > 0 && (
            <button
              onClick={handleClearAllFilters}
              title="Reset all active column filters and search queries in one click"
              className="lead-data-control"
            >
              <RotateCcw size={13} />
              <span>Clear ({activeFilterCount})</span>
            </button>
          )}

        </div>

        {/* Right Side: Columns, Import/Export, Table/Tiles & Add Lead */}
        <div className="lead:flex lead:max-w-full lead:flex-wrap lead:items-center lead:gap-2">
          
          {/* Settings ⚙️ Icon Button with ColumnSelectorModal (Image 1) */}
          <div className="lead:relative lead:shrink-0">
            <button
              onClick={() => { setShowColumnModal(!showColumnModal); setShowFilterModal(false); }}
              className="lead-data-control"
              aria-label="Column settings"
              aria-pressed={showColumnModal}
              title="Column Settings (Show/Hide & Push/Keep Reordering)"
            >
              <Settings size={17} />
            </button>

            <ErrorBoundary fallback={null}>
              <ColumnSelectorModal
                isOpen={showColumnModal}
                onClose={() => setShowColumnModal(false)}
                columns={leadTableColumns}
                visibleColumns={leadTableVisibleKeys}
                onApply={(newVisKeys, newOrderedCols) => {
                  const newVis = {};
                  table.getAllLeafColumns().forEach(col => {
                    newVis[col.id] = newVisKeys.includes(col.id) || col.id === 'actions' || col.id === 'select';
                  });
                  setColumnVisibility(newVis);
                  
                  const newOrderIds = ['select', ...newOrderedCols.map(c => c.key), 'actions'];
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
          </div>

          {/* Filter 🌪️ Icon Button with MultiColumnFilterModal (Image 2) */}
          <div className="lead:relative lead:shrink-0">
            {(() => {
              const activeRuleCount = Object.keys(filterRules).filter(k => filterRules[k]?.value && filterRules[k].value.trim() !== '').length;
              return (
                <>
                  <button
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

                  <ErrorBoundary fallback={null}>
                    <MultiColumnFilterModal
                      isOpen={showFilterModal}
                      onClose={() => setShowFilterModal(false)}
                      columns={leadTableColumns}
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
                </>
              );
            })()}
          </div>

          {/* Independent Import & Export Buttons */}
          {(userRole === 'admin' || userRole === 'Admin' || moduleAccess?.can_import_data === true || canImportExport || moduleAccess?.can_import_export === true || globalRolePermissions?.import) && (
            <>
              <input 
                type="file" 
                accept=".csv" 
                style={{ display: 'none' }} 
                ref={fileInputRef} 
                onChange={handleFileUpload} 
              />
              <button onClick={() => fileInputRef.current?.click()} disabled={isImporting} className="lead-data-control">
                {isImporting ? '⏳ Importing...' : (isMobile ? '⬆️ Import' : '⬆️ Import CSV')}
              </button>
            </>
          )}

          {(userRole === 'admin' || userRole === 'Admin' || moduleAccess?.can_export_data === true || canImportExport || moduleAccess?.can_import_export === true || globalRolePermissions?.export) && (
            <button onClick={exportToCSV} className="lead-data-control">
              {isMobile ? '📥 Export' : '📥 Export CSV'}
            </button>
          )}

          <TableViewToggle view={viewMode} onChange={setViewMode} />

          <button onClick={() => setIsModalOpen(true)} className="lead-data-control lead-data-primary">
            + Add Lead
          </button>
        </div>
      </div>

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
          ) : (
            table.getRowModel().rows.map((row, idx) => {
              const lead = row.original;
              const cleanClass = (lead.status || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
              const cleanLastClass = (lead.last_status || '').toLowerCase().replace(/\s+/g, '');
              const phoneNumbers = getLeadPhoneNumbers(lead);
              const isLeadInS08 = Boolean(lead.status && (lead.status.startsWith('8;') || lead.status.startsWith('08') || lead.status.toLowerCase().includes('transfer to party')));
              const isLeadPendingTransfer = Boolean(isLeadInS08 && lead.status.toLowerCase().includes('pending'));
              const isLeadFrozen = Boolean(isLeadInS08 && !isLeadPendingTransfer);

              return (
                <div
                  key={row.id}
                  onClick={() => setActiveRowId(row.id)}
                  className="lead-data-tile"
                  data-selected={activeRowId === row.id}
                >
                  {/* Top Header: Business Name & Client Edit Button */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'nowrap' }}>
                      <button 
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setProfileMode('edit');
                          setSelectedLead(lead);
                        }}
                        style={{
                          padding: '0.2rem 0.5rem',
                          borderRadius: '5px',
                          backgroundColor: 'var(--bg-primary)',
                          color: 'var(--accent-color, #2563eb)',
                          border: '1px solid var(--border-light)',
                          cursor: 'pointer',
                          fontSize: '0.74rem',
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem',
                          flexShrink: 0
                        }}
                        title="Edit Lead Registration"
                      >
                        ✏️ Edit
                      </button>
                      <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }} title={lead.company || lead.name}>
                        {lead.company || lead.name || 'Unnamed Business'}
                      </h4>
                    </div>

                    {/* CP Name underneath Business Name (if available) */}
                    {lead.name && (
                      <div style={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.35rem', paddingLeft: '0.1rem' }}>
                        <span style={{ color: 'var(--text-secondary)', fontWeight: 500, fontSize: '0.78rem' }}>👤 CP Name:</span>
                        <span>{lead.name}</span>
                      </div>
                    )}

                    {/* Meta Row: ID -> Date -> Business Type -> Priority */}
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.4rem', marginTop: '0.15rem' }}>
                      {lead.is_offline_pending && (
                        <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '4px', backgroundColor: '#fef3c7', color: '#b45309', border: '1px solid #fde68a', display: 'inline-flex', alignItems: 'center', gap: '3px' }} title="Saved on device, waiting for internet to sync">
                          ⏳ Pending Sync
                        </span>
                      )}
                      {lead.lead_ref_id && (
                        <span style={{ fontSize: '0.72rem', fontFamily: 'monospace', fontWeight: 600, color: 'var(--text-primary)', backgroundColor: 'var(--bg-primary)', padding: '0.15rem 0.45rem', borderRadius: '4px', border: '1px solid var(--border-light)' }}>
                          ID: {lead.lead_ref_id}
                        </span>
                      )}
                      {lead.lead_date && (
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-primary)', padding: '0.15rem 0.45rem', borderRadius: '4px', border: '1px solid var(--border-light)' }}>
                          📅 {lead.lead_date}
                        </span>
                      )}
                      {lead.business_type && (
                        <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '0.15rem 0.5rem', borderRadius: '4px', backgroundColor: 'var(--bg-primary)', color: 'var(--text-secondary)', border: '1px solid var(--border-light)' }}>
                          🏷️ {lead.business_type}
                        </span>
                      )}
                      {lead.priority && (
                        <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '0.15rem 0.5rem', borderRadius: '4px', backgroundColor: (String(lead.priority).toLowerCase().includes('high')) ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-primary)', color: (String(lead.priority).toLowerCase().includes('high')) ? '#dc2626' : 'var(--text-secondary)', border: `1px solid ${(String(lead.priority).toLowerCase().includes('high')) ? '#fca5a5' : 'var(--border-light)'}` }}>
                          ⚡ Priority: {lead.priority}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Primary Mobile / Contact with Masking, Call, Eye, and Copy */}
                  {phoneNumbers.length > 0 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }} onClick={e => e.stopPropagation()}>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.74rem', fontWeight: 600 }}>
                        📱 Mobile:
                      </span>
                      <MaskedPhoneDisplay phone={phoneNumbers[0]} size="sm" showBorder={true} onCall={triggerDirectCall} />
                      <button 
                        type="button"
                        onClick={() => setWhatsappModalLead({ ...lead, phone: phoneNumbers[0] })} 
                        style={{
                          background: 'rgba(37, 211, 102, 0.12)',
                          border: '1px solid #25D366',
                          color: '#25D366',
                          borderRadius: '4px',
                          cursor: 'pointer',
                          padding: '0.15rem 0.4rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.2rem',
                          fontSize: '0.72rem',
                          fontWeight: 700
                        }} 
                        title={`WhatsApp ${phoneNumbers[0]}`}
                      >
                        💬 WA
                      </button>
                      <button
                        type="button"
                        onClick={() => setEmailModalLead(lead)}
                        style={{
                          background: 'rgba(2, 132, 199, 0.12)',
                          border: '1px solid #0284c7',
                          color: '#0284c7',
                          borderRadius: '4px',
                          cursor: 'pointer',
                          padding: '0.15rem 0.4rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.2rem',
                          fontSize: '0.72rem',
                          fontWeight: 700
                        }}
                        title="Send Official Email"
                      >
                        ✉️ Email
                      </button>
                    </div>
                  )}

                  {/* Grid details: Assigned To / Last Status, Lead Source / Source Name, Investment Size / Buying Timeline */}
                  <div style={{ 
                    display: 'grid', 
                    gridTemplateColumns: '1fr 1fr', 
                    gap: '0.55rem 0.75rem', 
                    fontSize: '0.8rem', 
                    color: 'var(--text-secondary)',
                    borderTop: '1px solid var(--border-light)',
                    borderBottom: '1px solid var(--border-light)',
                    padding: '0.65rem 0',
                    margin: '0.15rem 0'
                  }}>
                    <div>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.74rem', display: 'block' }}>Assigned To</span>
                      <LeadAssigneeDisplayCell info={{ getValue: () => lead.assigned_to, row: { original: lead }, table }} />
                    </div>

                    <div>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.74rem', display: 'block' }}>Last Status</span>
                      {lead.last_status === 'Pending New' ? (
                        <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '0.15rem 0.45rem', borderRadius: '9999px', backgroundColor: '#fef3c7', color: '#b45309', border: '1px solid #fde68a', display: 'inline-block' }}>
                          Pending New
                        </span>
                      ) : (
                        <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '0.15rem 0.45rem', borderRadius: '9999px', backgroundColor: `var(--status-${cleanLastClass}-bg, #e2e8f0)`, color: `var(--status-${cleanLastClass}-text, #334155)`, border: '1px solid rgba(0,0,0,0.1)', display: 'inline-block', maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={lead.last_status}>
                          {lead.last_status?.includes('>') ? lead.last_status.split('>').pop() : (lead.last_status || '—')}
                        </span>
                      )}
                    </div>

                    {/* Lead Source & Source Name */}
                    <div>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.74rem', display: 'block' }}>Lead Source</span>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{lead.source || '—'}</span>
                    </div>

                    <div>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.74rem', display: 'block' }}>Source Name</span>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{lead.source_name || '—'}</span>
                    </div>

                    {/* Investment Size & Buying Timeline */}
                    <div>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.74rem', display: 'block' }}>Investment Size</span>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{lead.investment || '—'}</span>
                    </div>

                    <div>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.74rem', display: 'block' }}>Buying Timeline</span>
                      <span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{lead.buying_timeline || '—'}</span>
                    </div>
                  </div>

                  {/* Lead Status Dropdown or Frozen Badge */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }} onClick={e => e.stopPropagation()}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', fontWeight: 600 }}>
                        Lead Status
                      </span>
                      {isLeadFrozen && (
                        <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#059669', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}>
                          🔒 Frozen in S08
                        </span>
                      )}
                    </div>
                    {isLeadFrozen ? (
                      <div
                        style={{
                          width: '100%',
                          padding: '0.42rem 0.6rem',
                          borderRadius: '6px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          backgroundColor: 'rgba(16, 185, 129, 0.1)',
                          color: '#059669',
                          border: '1.5px solid rgba(16, 185, 129, 0.35)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.4rem',
                          cursor: 'default'
                        }}
                        title="Sales stage is frozen because this lead was transferred to Party Master. Click ✏️ Edit above to update profile."
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          🔒 {lead.status?.includes('>') ? lead.status.split('>').pop() : '08 - Transferred to Party Master'}
                        </span>
                        <span style={{ 
                          fontSize: '0.66rem', 
                          padding: '0.1rem 0.4rem', 
                          borderRadius: '4px', 
                          backgroundColor: '#059669', 
                          color: '#ffffff',
                          fontWeight: 800,
                          letterSpacing: '0.03em',
                          flexShrink: 0
                        }}>
                          FROZEN
                        </span>
                      </div>
                    ) : isLeadPendingTransfer ? (
                      <div
                        style={{
                          width: '100%',
                          padding: '0.42rem 0.6rem',
                          borderRadius: '6px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          backgroundColor: 'rgba(245, 158, 11, 0.12)',
                          color: '#d97706',
                          border: '1.5px solid rgba(245, 158, 11, 0.35)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.4rem',
                          cursor: 'default'
                        }}
                        title="Lead Won. Waiting for Party Master confirmation below."
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          ⏳ {lead.status?.includes('>') ? lead.status.split('>').pop() : 'Pending Confirmation'}
                        </span>
                        <span style={{ 
                          fontSize: '0.66rem', 
                          padding: '0.1rem 0.4rem', 
                          borderRadius: '4px', 
                          backgroundColor: '#f59e0b', 
                          color: '#ffffff',
                          fontWeight: 800,
                          letterSpacing: '0.03em',
                          flexShrink: 0
                        }}>
                          S08 PENDING
                        </span>
                      </div>
                    ) : (
                      <div
                        style={{
                          width: '100%',
                          padding: '0.4rem 0.6rem',
                          borderRadius: '6px',
                          fontSize: '0.8rem',
                          fontWeight: 600,
                          backgroundColor: `var(--status-${cleanClass}-bg, #e2e8f0)`,
                          color: `var(--status-${cleanClass}-text, #334155)`,
                          border: '1px solid rgba(0,0,0,0.15)',
                          cursor: 'default',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap'
                        }}
                        title={lead.status || 'New'}
                      >
                        {lead.status || 'New'}
                      </div>
                    )}
                  </div>

                  {/* Latest Remark / Note */}
                  {lead.latest_remark && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-primary)', padding: '0.4rem 0.6rem', borderRadius: '6px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={lead.latest_remark}>
                      💬 <strong style={{ color: 'var(--text-primary)' }}>{lead.latest_emp_name || 'Agent'}:</strong> {lead.latest_remark}
                    </div>
                  )}

                  {/* Action Buttons */}
                  <div style={{ display: 'flex', gap: '0.4rem', width: '100%', marginTop: '0.2rem' }}>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setWhatsappModalLead(lead);
                      }}
                      style={{
                        flex: 1,
                        padding: '0.45rem',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(16, 185, 129, 0.1)',
                        color: '#10b981',
                        border: 'none',
                        cursor: 'pointer',
                        textAlign: 'center',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.25rem'
                      }}
                    >
                      💬 WhatsApp
                    </button>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        openLeadProfile(lead, 'history');
                      }}
                      style={{
                        flex: 1,
                        padding: '0.45rem',
                        borderRadius: '6px',
                        backgroundColor: 'var(--bg-surface)',
                        color: 'var(--text-primary)',
                        border: '1px solid var(--border-light)',
                        cursor: 'pointer',
                        fontSize: '0.78rem',
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.25rem'
                      }}
                      title="Update History & Remarks"
                    >
                      📜 History
                    </button>
                  </div>

                  {/* Stage 07 & 08 Quick Transfer / Synced Status */}
                  {isLeadFrozen ? (
                    <div
                      style={{
                        width: '100%',
                        marginTop: '0.35rem',
                        padding: '0.38rem 0.5rem',
                        borderRadius: '6px',
                        backgroundColor: 'rgba(16, 185, 129, 0.08)',
                        color: '#059669',
                        border: '1px solid rgba(16, 185, 129, 0.25)',
                        fontSize: '0.74rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem'
                      }}
                      title="This lead is synced with Party Master S00. Profile details can be updated via ✏️ Edit."
                    >
                      🏢 Synced with Party Master (S00)
                    </div>
                  ) : Boolean(isLeadInS08 && !isLeadFrozen) && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        const isS08Pending = isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;'));
                        const confirmMsg = isS08Pending 
                          ? `Kya aap "${lead.company || lead.name}" ko Party Master (S00) me confirm & transfer karna chahte hain?\n\nConfirm hone ke baad Party Master S00 me draft ban jayega aur lead freeze ho jayegi.`
                          : `Kya aap "${lead.company || lead.name}" ko Party Master (S00) me transfer karna chahte hain?`;
                        const ok = window.confirm(confirmMsg);
                        if (!ok) return;

                        try {
                          const res = await sendLeadToParty(lead.id, userId);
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
                            alert(`Lead successfully confirmed & transferred to Party Master (S00) with Code: ${res.partyCode || 'PTY'}! It is now frozen.`);
                          }
                        } catch (err) {
                          alert(err?.message || 'Failed to transfer lead to Party Master');
                        }
                      }}
                      style={{
                        width: '100%',
                        marginTop: '0.35rem',
                        padding: '0.42rem',
                        borderRadius: '6px',
                        backgroundColor: (isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;'))) ? 'rgba(16, 185, 129, 0.15)' : 'rgba(37,99,235,0.15)',
                        color: (isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;'))) ? '#10b981' : '#38bdf8',
                        border: (isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;'))) ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(56,189,248,0.4)',
                        cursor: 'pointer',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.3rem'
                      }}
                    >
                      {(isLeadPendingTransfer || Boolean(lead.status && lead.status.startsWith('8;'))) 
                        ? '🚀 Confirm & Transfer to Party Master (S00)' 
                        : '🚀 Transfer to Party Master (S00)'}
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="lead-data-scroll">
          <table data-column-resize-managed="true" style={{ width: `${Math.max(1200, table.getTotalSize())}px`, tableLayout: 'fixed', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead style={{ backgroundColor: 'var(--th-bg)' }}>
            {table.getHeaderGroups().map(headerGroup => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map(header => (
                  <th 
                    key={header.id} 
                    className={`table-header-cell ${activeFilterColumn === header.id ? 'active-dropdown' : ''} ${header.column.getIsFiltered() ? 'is-filtered' : ''}`} 
                    style={{ 
                      position: 'sticky', 
                      top: 0, 
                      zIndex: activeFilterColumn === header.id ? 99999 : 10, 
                      padding: '0.65rem 0.65rem', 
                      fontSize: '0.82rem', 
                      color: 'var(--text-secondary)', 
                      fontWeight: 700, 
                      borderBottom: '1px solid var(--border-light)',
                      borderRight: '1px solid var(--border-light)',
                      width: header.getSize(),
                      minWidth: `${header.column.columnDef.minSize || 50}px`,
                      maxWidth: header.column.columnDef.maxSize ? `${header.column.columnDef.maxSize}px` : undefined,
                      boxSizing: 'border-box',
                      userSelect: header.column.getIsResizing() ? 'none' : 'auto',
                      whiteSpace: 'normal',
                      verticalAlign: 'middle'
                    }}
                  >
                    {header.isPlaceholder ? null : (
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem', paddingRight: header.column.getCanResize() ? '8px' : '0' }}>
                        <span style={{ whiteSpace: 'normal', wordBreak: 'break-word', lineHeight: '1.25', flex: 1, minWidth: 0 }}>
                          {flexRender(header.column.columnDef.header, header.getContext())}
                        </span>
                        
                        {header.column.getCanFilter() && (
                          <div style={{ position: 'relative' }}>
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
                              style={{ background: 'none', border: 'none', cursor: 'pointer', color: header.column.getIsFiltered() ? 'var(--accent-color)' : 'var(--text-secondary)' }}
                            >
                              <Filter size={14} />
                            </button>
                            
                            {activeFilterColumn === header.id && (() => {
                              const isRightAlignedFilter = filterPopupAlignRight || ['last_work_check_in', 'last_work_check_out', 'total_work_time', 'last_follow_up_duration', 'completion_count'].includes(header.id);
                              const currentColFilter = header.column.getFilterValue();
                              return (
                              <div className="column-filter-popup" style={{ position: 'absolute', top: '100%', left: isRightAlignedFilter ? 'auto' : 0, right: isRightAlignedFilter ? 0 : 'auto', marginTop: '6px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '8px', boxShadow: '0 10px 30px rgba(0,0,0,0.22)', zIndex: 99999, minWidth: '320px', maxWidth: '480px', width: 'max-content', padding: '0.65rem', fontWeight: 'normal', color: 'var(--text-primary)' }}>
                                {(header.id === 'last_work_check_in' || header.id === 'last_work_check_out') ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                                    <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                                      {header.id === 'last_work_check_in' ? 'Filter by Check-In Date (IST):' : 'Filter by Check-Out Date (IST):'}
                                    </label>
                                    <input
                                      type="date"
                                      value={typeof currentColFilter === 'string' && currentColFilter.includes('-') ? currentColFilter : ''}
                                      onChange={e => header.column.setFilterValue(e.target.value ? e.target.value : undefined)}
                                      style={{ width: '100%', padding: '0.4rem', border: '1px solid var(--border-light)', borderRadius: '4px', fontSize: '0.8rem' }}
                                    />
                                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                                      {header.id === 'last_work_check_in' ? (
                                        <button
                                          type="button"
                                          onClick={() => header.column.setFilterValue(currentColFilter === '__NOT_CHECKED_IN__' ? undefined : '__NOT_CHECKED_IN__')}
                                          style={{
                                            padding: '0.3rem 0.6rem',
                                            borderRadius: '6px',
                                            fontSize: '0.76rem',
                                            fontWeight: 600,
                                            cursor: 'pointer',
                                            border: '1px solid var(--border-light)',
                                            backgroundColor: currentColFilter === '__NOT_CHECKED_IN__' ? 'var(--accent-color)' : 'var(--bg-primary)',
                                            color: currentColFilter === '__NOT_CHECKED_IN__' ? '#ffffff' : 'var(--text-primary)'
                                          }}
                                        >
                                          Not Checked-In
                                        </button>
                                      ) : (
                                        <>
                                          <button
                                            type="button"
                                            onClick={() => header.column.setFilterValue(currentColFilter === '__LIVE_WORKING__' ? undefined : '__LIVE_WORKING__')}
                                            style={{
                                              padding: '0.3rem 0.6rem',
                                              borderRadius: '6px',
                                              fontSize: '0.76rem',
                                              fontWeight: 600,
                                              cursor: 'pointer',
                                              border: '1px solid #86efac',
                                              backgroundColor: currentColFilter === '__LIVE_WORKING__' ? '#16a34a' : '#dcfce7',
                                              color: currentColFilter === '__LIVE_WORKING__' ? '#ffffff' : '#166534'
                                            }}
                                          >
                                            🟢 Live Working Only
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => header.column.setFilterValue(currentColFilter === '__NOT_CHECKED_OUT__' ? undefined : '__NOT_CHECKED_OUT__')}
                                            style={{
                                              padding: '0.3rem 0.6rem',
                                              borderRadius: '6px',
                                              fontSize: '0.76rem',
                                              fontWeight: 600,
                                              cursor: 'pointer',
                                              border: '1px solid var(--border-light)',
                                              backgroundColor: currentColFilter === '__NOT_CHECKED_OUT__' ? 'var(--accent-color)' : 'var(--bg-primary)',
                                              color: currentColFilter === '__NOT_CHECKED_OUT__' ? '#ffffff' : 'var(--text-primary)'
                                            }}
                                          >
                                            Not Checked-Out
                                          </button>
                                        </>
                                      )}
                                    </div>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.3rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
                                      <button onClick={() => header.column.setFilterValue(undefined)} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.75rem' }}>Clear</button>
                                      <button onClick={() => setActiveFilterColumn(null)} style={{ background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}>OK</button>
                                    </div>
                                  </div>
                                ) : (header.id === 'last_timestamp' || header.id === 'next_follow_up_date' || header.id === 'lead_date') ? (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                                    <label style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>Select Date:</label>
                                    <input 
                                      type="date"
                                      value={header.column.getFilterValue() || ''}
                                      onChange={e => header.column.setFilterValue(e.target.value ? e.target.value : undefined)}
                                      style={{ width: '100%', padding: '0.4rem', border: '1px solid var(--border-light)', borderRadius: '4px', fontSize: '0.8rem' }}
                                    />
                                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.5rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
                                      <button onClick={() => header.column.setFilterValue(undefined)} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.75rem' }}>Clear</button>
                                      <button onClick={() => setActiveFilterColumn(null)} style={{ background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}>OK</button>
                                    </div>
                                  </div>
                                ) : (
                                  <>
                                    <input 
                                      type="text"
                                      placeholder={`Search (${activeColumnUniqueValues.length} values)...`}
                                      value={filterSearchText}
                                      onChange={e => setFilterSearchText(e.target.value)}
                                      style={{ width: '100%', padding: '0.4rem', border: '1px solid var(--border-light)', borderRadius: '4px', fontSize: '0.8rem', marginBottom: '0.4rem', boxSizing: 'border-box' }}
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
                                            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginBottom: '0.35rem', padding: '0.2rem 0.35rem', background: 'var(--bg-primary)', borderRadius: '4px' }}>
                                              Showing first {COLUMN_FILTER_RENDER_CAP} of {filteredActiveColumnValues.length} values — type to narrow
                                            </div>
                                          )}
                                          <div style={{ maxHeight: '240px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                            {visibleValues.length === 0 ? (
                                              <div style={{ padding: '0.75rem 0.35rem', fontSize: '0.78rem', color: 'var(--text-secondary)', textAlign: 'center' }}>
                                                No matching values
                                              </div>
                                            ) : visibleValues.map(val => {
                                              const isChecked = selectedSet.has(String(val));
                                              return (
                                                <label key={val} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem', fontSize: '0.82rem', cursor: 'pointer', padding: '0.25rem 0.35rem', borderRadius: '4px', lineHeight: '1.35' }}>
                                                  <input 
                                                    type="checkbox"
                                                    checked={isChecked}
                                                    style={{ marginTop: '0.15rem', flexShrink: 0 }}
                                                    onChange={() => {
                                                      const newValue = isChecked 
                                                        ? currentFilterValue.filter(v => String(v) !== String(val))
                                                        : [...currentFilterValue, val];
                                                      header.column.setFilterValue(newValue.length ? newValue : undefined);
                                                    }}
                                                  />
                                                  <span title={val} style={{ wordBreak: 'break-word', whiteSpace: 'normal', flex: 1 }}>{val || '(Blank)'}</span>
                                                </label>
                                              );
                                            })}
                                          </div>
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', marginTop: '0.5rem', borderTop: '1px solid var(--border-light)', paddingTop: '0.5rem' }}>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                                              <button onClick={() => header.column.setFilterValue(undefined)} style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: '0.75rem', padding: 0 }}>Clear</button>
                                              {visibleValues.length > 0 && visibleValues.length <= COLUMN_FILTER_RENDER_CAP && (
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    const merged = Array.from(new Set([...currentFilterValue.map(String), ...visibleValues.map(String)]));
                                                    header.column.setFilterValue(merged.length ? merged : undefined);
                                                  }}
                                                  style={{ background: 'none', border: 'none', color: 'var(--accent-color)', cursor: 'pointer', fontSize: '0.75rem', fontWeight: 600, padding: 0 }}
                                                >
                                                  Select Shown ({visibleValues.length})
                                                </button>
                                              )}
                                            </div>
                                            <button onClick={() => setActiveFilterColumn(null)} style={{ background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontSize: '0.75rem', padding: '0.2rem 0.5rem' }}>OK</button>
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
                    {header.column.getCanResize() && (
                      <div
                        onMouseDown={header.getResizeHandler()}
                        onTouchStart={header.getResizeHandler()}
                        onClick={(e) => e.stopPropagation()}
                        onDoubleClick={() => header.column.resetSize()}
                        className={`column-resizer ${header.column.getIsResizing() ? 'is-resizing' : ''}`}
                        title="Drag to resize column width | Double-click to reset"
                        style={{
                          position: 'absolute',
                          right: '-6px',
                          top: 0,
                          height: '100%',
                          width: '14px',
                          cursor: 'col-resize',
                          userSelect: 'none',
                          touchAction: 'none',
                          zIndex: 25,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center'
                        }}
                      >
                        <div 
                          className="resizer-bar"
                          style={{
                            width: header.column.getIsResizing() ? '4px' : '3px',
                            height: '75%',
                            backgroundColor: header.column.getIsResizing() ? 'var(--accent-color, #2563eb)' : '#64748b',
                            borderRadius: '3px',
                            boxShadow: header.column.getIsResizing() ? '0 0 6px var(--accent-color)' : '0 1px 2px rgba(0,0,0,0.15)'
                          }}
                        />
                      </div>
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map((row, idx) => (
              <LeadTableRow 
                key={row.id} 
                row={row} 
                idx={idx} 
                activeRowId={activeRowId} 
                onRowClick={setActiveRowId} 
              />
            ))}
          </tbody>
        </table>
        {table.getRowModel().rows.length === 0 && (
          <div className="lead-data-empty" role="status">No leads found.</div>
        )}
      </div>
      )}
      
      <nav className="lead-data-pagination" aria-label="Lead pages">
        <div className="lead:flex lead:flex-wrap lead:items-center lead:gap-2.5">
          <span>
            {(() => {
              const pageIndex = table.getState().pagination.pageIndex;
              const pageSize = table.getState().pagination.pageSize;
              const totalRecords = leadProfile.mobile ? mobileFilteredData.length : table.getFilteredRowModel().rows.length;
              const startRecord = totalRecords === 0 ? 0 : pageIndex * pageSize + 1;
              const endRecord = Math.min((pageIndex + 1) * pageSize, totalRecords);
              return <>Showing <strong>{startRecord}</strong> to <strong>{endRecord}</strong> of <strong>{totalRecords}</strong> records</>;
            })()}
          </span>
          <select
            aria-label="Leads per page"
            value={table.getState().pagination.pageSize}
            onChange={e => {
              const newSize = Number(e.target.value);
              React.startTransition(() => {
                setPagination({ pageSize: newSize, pageIndex: 0 });
              });
            }}
            className="lead-data-control"
          >
            {(() => {
              const currentSize = table.getState().pagination.pageSize;
              const optionsSet = new Set(availablePageSizes.filter(size => !leadProfile.mobile || size <= 100));
              if (currentSize !== 100000 && !isNaN(currentSize)) optionsSet.add(currentSize);
              const optionsList = Array.from(optionsSet).sort((a,b) => a - b);
              if (!leadProfile.mobile) optionsList.push(100000);
              
              return optionsList.map(pageSize => (
                <option key={pageSize} value={pageSize}>
                  {pageSize === 100000 ? 'All' : `Show ${pageSize}`}
                </option>
              ));
            })()}
          </select>
        </div>
        
        <div className="lead:flex lead:flex-wrap lead:items-center lead:gap-1.5">
          <button
            onClick={() => table.previousPage()}
            disabled={!table.getCanPreviousPage()}
            className="lead-data-control"
          >
            Previous
          </button>
          
          <div className="lead:flex lead:flex-wrap lead:gap-1">
            {(() => {
              const totalPages = table.getPageCount();
              const currentPage = table.getState().pagination.pageIndex + 1;
              const pages = [];
              const effectivePageJump = isMobile ? 1 : pageJump;
              
              let startPage = Math.max(1, currentPage - effectivePageJump);
              let endPage = Math.min(totalPages, currentPage + effectivePageJump);

              if (currentPage <= effectivePageJump + 1) endPage = Math.min((effectivePageJump * 2) + 1, totalPages);
              if (currentPage >= totalPages - effectivePageJump) startPage = Math.max(1, totalPages - (effectivePageJump * 2));

              for (let i = startPage; i <= endPage; i++) {
                pages.push(
                  <button
                    key={i}
                    onClick={() => table.setPageIndex(i - 1)}
                    className="lead-data-control lead:min-w-9"
                    aria-label={`Page ${i}`}
                    aria-current={currentPage === i ? 'page' : undefined}
                  >
                    {i}
                  </button>
                );
              }
              return pages;
            })()}
          </div>

          <button
            onClick={() => table.nextPage()}
            disabled={!table.getCanNextPage()}
            className="lead-data-control"
          >
            Next
          </button>
        </div>
      </nav>

      {isModalOpen && (
        <LeadFormModal 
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
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          backgroundColor: 'rgba(0, 0, 0, 0.4)',
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          animation: 'fadeIn 0.2s ease-out'
        }}>
          <div style={{
            backgroundColor: 'var(--bg-primary, #ffffff)',
            color: 'var(--text-primary, #333333)',
            padding: '1.5rem',
            borderRadius: '12px',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
            maxWidth: '400px',
            width: '90%',
            textAlign: 'center',
            animation: 'scaleUp 0.2s ease-out forwards'
          }}>
            {pendingStatusChange.isWonAction ? (
              <>
                <div style={{ fontWeight: 800, fontSize: '1.25rem', marginBottom: '0.4rem', color: '#10b981', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
                  🎉 Deal Won!
                </div>
                <div style={{ fontSize: '0.92rem', color: 'var(--text-secondary)', marginBottom: '1.25rem', lineHeight: '1.5' }}>
                  Lead <strong>{pendingStatusChange.leadName}</strong> ko Won mark kiya gaya hai.<br/><br/>
                  Yeh lead <strong>"08 - Transfer to Party"</strong> stage me move hogi jahan se ise Party Master (S00) me transfer aur lock kiya ja sakega.
                </div>
                
                <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
                  <button 
                    onClick={pendingStatusChange.cancel}
                    style={{ flex: 1, padding: '0.6rem 1rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', color: 'var(--text-primary)', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, fontSize: '0.82rem' }}
                  >
                    Cancel
                  </button>
                  <button 
                    onClick={pendingStatusChange.commit || pendingStatusChange.moveToS08}
                    style={{ flex: 1.5, padding: '0.6rem 1rem', background: 'linear-gradient(135deg, #10b981, #059669)', border: 'none', color: 'white', borderRadius: '6px', cursor: 'pointer', fontWeight: 700, fontSize: '0.84rem', boxShadow: '0 4px 12px rgba(16,185,129,0.3)' }}
                  >
                    🚀 Confirm & Move to S08
                  </button>
                </div>
              </>
            ) : (
              <>
                <div style={{ fontWeight: 600, fontSize: '1.1rem', marginBottom: '0.75rem', color: 'var(--text-primary)' }}>Confirm Status Change</div>
                <div style={{ fontSize: '0.95rem', color: 'var(--text-secondary)', marginBottom: '1.5rem', lineHeight: '1.5' }}>
                  Are you sure you want to change the status of <strong>{pendingStatusChange.leadName}</strong> to <strong style={{color: 'var(--accent-color)'}}>{pendingStatusChange.shortName}</strong>?
                </div>
                
                <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center' }}>
                  <button 
                    onClick={pendingStatusChange.cancel}
                    style={{ flex: 1, padding: '0.6rem 1rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', color: 'var(--text-primary)', borderRadius: '6px', cursor: 'pointer', fontWeight: 500 }}
                  >
                    Cancel
                  </button>
                  <button 
                    onClick={pendingStatusChange.commit}
                    style={{ flex: 1, padding: '0.6rem 1rem', background: 'var(--accent-color)', border: 'none', color: 'white', borderRadius: '6px', cursor: 'pointer', fontWeight: 500 }}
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
        <LeadProfilePanel 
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
          totalLeadsCount={filteredLeadRows.length}
          moduleAccess={moduleAccess}
          onFieldTaskAssigned={handleFieldTaskAssigned}
          onWorkSessionChanged={handleWorkSessionChanged}
        />
      )}
    </div>
    </LeadEmployeeNamesContext.Provider>
  );
}
