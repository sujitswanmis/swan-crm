'use client';
import WorkspaceDataTable from '@/components/common/WorkspaceDataTable';
import { useCRMPageSize } from '@/components/common/CRMDesignSystem';

import React, { useState, useEffect, useMemo } from 'react';
import { 
  X, History, Calendar, Clock, User, Send, CheckCircle2, 
  ArrowRight, ShieldCheck, AlertTriangle, FileText, Check, Tag, Zap
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { submitRecruiterChange, useRecruiterNotes } from '@/utils/recruiterLocalDb';
import { showSyncToast } from '@/utils/offlineSync';
import StandardTablePagination from '@/components/common/StandardTablePagination';

// Strict IST Formatting (Asia/Kolkata, UTC+5:30)
function formatISTDateTime(isoDate) {
  if (!isoDate) return '-';
  try {
    const d = new Date(isoDate);
    if (isNaN(d.getTime())) return '-';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d);
  } catch (_) {
    return isoDate;
  }
}

// Format duration into readable hours/days
function formatDurationHours(hours) {
  if (hours <= 0) return '0h';
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  const rem = hours % 24;
  return rem > 0 ? `${days}d ${rem}h` : `${days}d`;
}

// Canonical Fallback Stages (Synced with Enterprise Settings / recruiter_pipeline_config.json)
const CANONICAL_STAGES = {
  S00: { id: 'S00', name: 'S00 — Requirements Received', color: '#f1f5f9', textColor: '#334155', tat_hours: 24 },
  S01: { id: 'S01', name: 'S01 — JDs Prepared & Posted', color: '#f8fafc', textColor: '#475569', tat_hours: 24 },
  S02: { id: 'S02', name: 'S02 — Resume Filtered', color: '#cbd5e1', textColor: '#334155', tat_hours: 24 },
  S03: { id: 'S03', name: 'S03 — Interview Executed', color: '#fef9c3', textColor: '#854d0e', tat_hours: 48 },
  S04: { id: 'S04', name: 'S04 — Test Results', color: '#dbeafe', textColor: '#1e40af', tat_hours: 24 },
  S05: { id: 'S05', name: 'S05 — Final Confirmation', color: '#ffedd5', textColor: '#c2410c', tat_hours: 48 },
  S06: { id: 'S06', name: 'S06 — Salary Negotiation', color: '#f5d0fe', textColor: '#86198f', tat_hours: 24 },
  S07: { id: 'S07', name: 'S07 — Shortlisted', color: '#e0e7ff', textColor: '#3730a3', tat_hours: 24 },
  S08: { id: 'S08', name: 'S08 — LOI Released', color: '#e0f2fe', textColor: '#0369a1', tat_hours: 24 },
  S09: { id: 'S09', name: 'S09 — Joined', color: '#dcfce7', textColor: '#166534', tat_hours: 48 },
  S10: { id: 'S10', name: 'S10 — Document Collection', color: '#fed7aa', textColor: '#9a3412', tat_hours: 48 },
  S11: { id: 'S11', name: 'S11 — Employee ID & Final Mapping', color: '#c7d2fe', textColor: '#312e81', tat_hours: 24 },
  S12: { id: 'S12', name: 'S12 — Employee Working Rating', color: '#fef08a', textColor: '#713f12', tat_hours: 720 }
};

export default function CandidateStageHistoryModal({
  recruiterScope,
  candidate,
  isOpen,
  onClose,
  stagesConfig = [],
  pipelineConfig = null
}) {
  const supabase = useMemo(() => createClient(), []);
  const { notes, loading } = useRecruiterNotes(recruiterScope, candidate?.id, isOpen, supabase);
  const [newNote, setNewNote] = useState('');
  const [addingNote, setAddingNote] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCRMPageSize(setCurrentPage);

  // Reset pagination on candidate change
  useEffect(() => {
    setCurrentPage(1);
  }, [candidate?.id]);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Master Stage Dictionary (Synced with Enterprise Pipeline Config)
  const stageMap = useMemo(() => {
    const map = new Map();
    // 1. Defaults
    Object.keys(CANONICAL_STAGES).forEach(k => {
      map.set(k.toUpperCase(), CANONICAL_STAGES[k]);
    });
    // 2. Override from live pipelineConfig if provided
    if (pipelineConfig?.stages && Array.isArray(pipelineConfig.stages)) {
      pipelineConfig.stages.forEach(s => {
        if (s?.id) {
          map.set(s.id.toUpperCase(), {
            id: s.id,
            name: s.name || CANONICAL_STAGES[s.id]?.name || s.id,
            color: s.color || CANONICAL_STAGES[s.id]?.color || '#cbd5e1',
            textColor: s.textColor || CANONICAL_STAGES[s.id]?.textColor || '#334155',
            tat_hours: Number(s.tat_hours) || CANONICAL_STAGES[s.id]?.tat_hours || 24,
            status_options: s.status_options || []
          });
        }
      });
    }
    return map;
  }, [pipelineConfig]);

  // Handle adding quick note directly from history modal
  const handleAddQuickNote = async (e) => {
    e.preventDefault();
    if (!newNote.trim() || addingNote) return;

    setAddingNote(true);
    try {
      const res = await submitRecruiterChange(recruiterScope, 'note:add', {
        candidate_id: candidate.id, note_text: newNote.trim()
      }, { candidateId: candidate.id });
      if (res?.success) {
        if (res.queued) showSyncToast('Note saved offline. It will sync when you reconnect.', 'success');
        setNewNote('');
      } else {
        alert('Failed to log note: ' + (res?.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error adding note: ' + err.message);
    } finally {
      setAddingNote(false);
    }
  };

  // Compile structured history entries with planned, actual & SLA calculation
  const historyEntries = useMemo(() => {
    if (!candidate) return [];

    const rawRows = [];
    const candidateCreatedIso = candidate.created_at || new Date().toISOString();
    const candidateCreatedMs = new Date(candidateCreatedIso).getTime();

    // 1. Initial Candidate Registration Row (Baseline)
    rawRows.push({
      id: 'initial_creation',
      timestamp: candidateCreatedIso,
      stageId: 'S02',
      status: 'Resume Selected',
      actionType: 'Candidate Registered',
      badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25',
      actor: candidate.created_by || 'Online Application',
      remarks: `Candidate registered for "${candidate.recruitment_positions?.title || 'Job Position'}".`
    });

    // 2. Parse all notes chronologically
    notes.forEach((note) => {
      const text = String(note.note_text || '').trim();
      let stageId = null;
      let status = null;
      let actionType = 'Recruiter Note';
      let badgeClass = 'bg-raised text-muted border border-solid border-line';
      let cleanRemarks = text;

      // 1. Check for Admin Override
      if (text.includes('ADMIN STAGE OVERRIDE')) {
        actionType = 'Admin Override';
        badgeClass = 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-solid border-rose-500/25';
        const overrideMatch = text.match(/from\s+(S\d{2})\s+to\s+(S\d{2})/i);
        if (overrideMatch && overrideMatch[2]) {
          stageId = overrideMatch[2].toUpperCase();
        }
        const reasonMatch = text.match(/Mandatory Reason:\s*(.+)$/i);
        cleanRemarks = reasonMatch ? `Admin Override: ${reasonMatch[1]}` : text;
      }
      // 2. Check for Stage reverted to SXX
      else if (/Stage reverted to\s+(S\d{2})/i.test(text) || /Reverted to\s+(S\d{2})/i.test(text)) {
        actionType = 'Stage Reverted';
        badgeClass = 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25';
        const match = text.match(/(?:Stage reverted to|Reverted to)\s+(S\d{2})/i);
        if (match && match[1]) {
          stageId = match[1].toUpperCase();
        }
        const statusMatch = text.match(/(?:Status reset to|Status set to|Status:\s*)\s*([^,)\n]+)/i);
        if (statusMatch && statusMatch[1]) {
          status = statusMatch[1].trim();
        }
        cleanRemarks = `Reverted to stage ${stageId}${status ? ` with status "${status}"` : ''}.`;
      }
      // 3. Check for Stage advanced to SXX
      else if (/Stage advanced to\s+(S\d{2})/i.test(text) || /Advanced to\s+(S\d{2})/i.test(text)) {
        actionType = 'Stage Advanced';
        badgeClass = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25';
        const match = text.match(/(?:Stage advanced to|Advanced to)\s+(S\d{2})/i);
        if (match && match[1]) {
          stageId = match[1].toUpperCase();
        }
        const statusMatch = text.match(/(?:Status reset to|Status set to|Status:\s*)\s*([^,)\n]+)/i);
        if (statusMatch && statusMatch[1]) {
          status = statusMatch[1].trim();
        }
        cleanRemarks = `Advanced to stage ${stageId}${status ? ` with status "${status}"` : ''}.`;
      }
      // 4. Check for Stage changed from SXX to SYY
      else if (/Stage changed from\s+(S\d{2})\s+to\s+(S\d{2})/i.test(text)) {
        actionType = 'Stage Advanced';
        badgeClass = 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25';
        const match = text.match(/Stage changed from\s+(S\d{2})\s+to\s+(S\d{2})/i);
        if (match && match[2]) {
          stageId = match[2].toUpperCase();
        }
        cleanRemarks = `Advanced from ${match ? match[1] : 'previous'} to ${stageId}.`;
      }
      // 5. Check for Stage changed to (S\d{2})
      else if (/Stage changed to\s+(S\d{2})/i.test(text)) {
        actionType = 'Stage Changed';
        badgeClass = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25';
        const match = text.match(/Stage changed to\s+(S\d{2})/i);
        if (match && match[1]) {
          stageId = match[1].toUpperCase();
        }
        const statusMatch = text.match(/(?:Status reset to|Status set to|Status:\s*)\s*([^,)\n]+)/i);
        if (statusMatch && statusMatch[1]) {
          status = statusMatch[1].trim();
        }
        cleanRemarks = `Moved to stage ${stageId}${status ? ` with status "${status}"` : ''}.`;
      }
      // 6. Check for Resume Filtered and Registered / Application
      else if (/Resume Filtered and Registered/i.test(text) || /Candidate registered/i.test(text)) {
        actionType = 'Candidate Registered';
        stageId = 'S02';
        status = 'Resume Selected';
        badgeClass = 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-solid border-purple-500/25';
        const stageMatch = text.match(/\((S\d{2})\)/i);
        if (stageMatch && stageMatch[1]) stageId = stageMatch[1].toUpperCase();
        cleanRemarks = text;
      }
      // 7. Check for Online Application details
      else if (text.includes('applied online') || text.includes('Application Reference ID')) {
        actionType = 'Online Application';
        stageId = 'S02';
        status = 'Resume Selected';
        badgeClass = 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25';
        cleanRemarks = 'Online candidate application submitted via public portal.';
      }

      // If stageId was not extracted from transition, fallback to candidate's stage
      if (!stageId) {
        stageId = candidate.current_stage || 'S02';
      }

      rawRows.push({
        id: note.id,
        timestamp: note.created_at,
        stageId,
        status: status || 'Logged',
        actionType,
        badgeClass,
        actor: note.created_by || 'System',
        remarks: cleanRemarks
      });
    });

    // 3. Sort ascending to compute accurate planned vs actual delta
    rawRows.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    let previousActualMs = candidateCreatedMs;
    const finalRows = rawRows.map((row, index) => {
      const actualMs = new Date(row.timestamp).getTime();
      const stageMeta = stageMap.get(row.stageId) || CANONICAL_STAGES[row.stageId] || {
        id: row.stageId,
        name: `${row.stageId} — Stage`,
        color: '#cbd5e1',
        textColor: '#334155',
        tat_hours: 24
      };

      const tatHours = stageMeta.tat_hours || 24;
      const plannedMs = previousActualMs + (tatHours * 3600 * 1000);
      const isDelayed = actualMs > plannedMs && index > 0;
      const diffHours = Math.max(0, Math.round((actualMs - plannedMs) / (1000 * 3600)));
      const timeTakenHours = Math.max(0, Math.round((actualMs - previousActualMs) / (1000 * 3600)));

      // Advance pointer for next step
      previousActualMs = actualMs;

      return {
        ...row,
        stageName: stageMeta.name,
        stageColor: stageMeta.color,
        stageTextColor: stageMeta.textColor,
        plannedStr: index === 0 ? formatISTDateTime(row.timestamp) : formatISTDateTime(new Date(plannedMs)),
        actualStr: formatISTDateTime(row.timestamp),
        tatHours,
        isDelayed,
        diffHours,
        timeTakenHours
      };
    });

    // Sort descending for display (latest activity first)
    finalRows.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return finalRows;
  }, [candidate, notes, stageMap]);

  // Paginated slice for current page
  const paginatedHistoryEntries = useMemo(() => {
    const startIndex = (currentPage - 1) * pageSize;
    return historyEntries.slice(startIndex, startIndex + pageSize);
  }, [historyEntries, currentPage, pageSize]);

  if (!isOpen || !candidate) return null;

  return (
    <div
      className="crm-saas-modal-backdrop z-[1050] p-2"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="crm-saas-modal w-[96%] max-w-[1150px] max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Header */}
        <div className="px-3 py-2 border-b border-solid border-line flex justify-between items-center gap-2 bg-surface shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-accent/10 border border-solid border-accent/20 text-accent flex items-center justify-center shrink-0">
              <History size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="m-0 text-lg font-bold text-ink tracking-tight">
                  {candidate.name}
                </h2>
                {candidate.candidate_code && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-raised border border-solid border-line text-muted font-semibold tabular-nums">
                    {candidate.candidate_code}
                  </span>
                )}
                {/* Current Stage Badge */}
                <span
                  className="text-xs px-2.5 py-0.5 rounded-full font-bold"
                  style={{
                    backgroundColor: stageMap.get(candidate.current_stage)?.color || '#dbeafe',
                    color: stageMap.get(candidate.current_stage)?.textColor || '#1e40af'
                  }}
                >
                  Current: {stageMap.get(candidate.current_stage)?.name || candidate.current_stage}
                </span>
                {candidate.candidate_status && (
                  <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25">
                    {candidate.candidate_status}
                  </span>
                )}
              </div>
              <div className="text-xs text-muted mt-1 tabular-nums">
                Position: <strong className="text-ink">{candidate.recruitment_positions?.title || 'Unknown Position'}</strong>
                {candidate.recruitment_positions?.department && ` • Department: ${candidate.recruitment_positions.department}`}
                {candidate.phone && ` • 📞 ${candidate.phone}`}
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink hover:bg-raised p-2 rounded-lg flex items-center justify-center transition-colors shrink-0"
            title="Close (Esc)"
          >
            <X size={20} />
          </button>
        </div>

        {/* Scrollable Table Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5 bg-canvas/30">

          {/* Stage Progression Banner */}
          <div className="px-4 py-3 bg-raised/70 rounded-xl border border-solid border-line flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-2">
              <Tag size={16} className="text-accent" />
              <span className="text-[13px] font-semibold text-ink">
                Stage Progression Audit Trail (Strict IST)
              </span>
            </div>
            <div className="text-xs text-muted tabular-nums">
              Registration Timestamp: <strong className="text-ink">{formatISTDateTime(candidate.created_at)}</strong>
            </div>
          </div>

          {/* History Data Table Wrapper */}
          <WorkspaceDataTable id="recruiter_candidate_history" label="Candidate stage history" compact
            columns={[
              ['num', '#', 50],
              ['target', 'Target Stage', 190],
              ['stage', 'Status in Stage', 135],
              ['action', 'Action Type', 130],
              ['author', 'Action By', 150],
              ['planned', 'Planned Target (IST)', 160],
              ['actual', 'Actual Logged (IST)', 160],
              ['sla', 'SLA Status', 130],
              ['detail', 'Remarks & Activity Details', 270]
            ]}>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={9} className="p-10 text-center text-muted">
                      <div className="inline-flex items-center gap-2">
                        <div className="w-4 h-4 border-2 border-solid border-line border-t-accent rounded-full animate-spin" />
                        <span>Loading candidate history records...</span>
                      </div>
                    </td>
                  </tr>
                ) : paginatedHistoryEntries.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-10 text-center text-muted italic">
                      No stage transition or activity logs found for this candidate.
                    </td>
                  </tr>
                ) : (
                  paginatedHistoryEntries.map((entry, idx) => (
                    <tr
                      key={entry.id || idx}
                      className={`transition-colors hover:bg-raised/60 ${
                        idx === paginatedHistoryEntries.length - 1 ? '' : 'border-b border-solid border-line'
                      } ${idx % 2 === 0 ? 'bg-surface' : 'bg-raised/35'}`}
                    >
                      {/* S.No */}
                      <td className="px-3.5 py-3 text-muted font-semibold text-center tabular-nums">
                        {historyEntries.length - ((currentPage - 1) * pageSize + idx)}
                      </td>

                      {/* Target Stage Badge */}
                      <td className="px-3.5 py-3 align-top">
                        <span
                          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg font-bold text-xs whitespace-nowrap"
                          style={{
                            backgroundColor: entry.stageColor || '#cbd5e1',
                            color: entry.stageTextColor || '#334155'
                          }}
                        >
                          {entry.stageName}
                        </span>
                      </td>

                      {/* Status in Stage */}
                      <td className="px-3.5 py-3 align-top">
                        <span className="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25 whitespace-nowrap">
                          {entry.status}
                        </span>
                      </td>

                      {/* Action Type */}
                      <td className="px-3.5 py-3 align-top">
                        <span className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${entry.badgeClass}`}>
                          {entry.actionType}
                        </span>
                      </td>

                      {/* Action By */}
                      <td className="px-3.5 py-3 align-top text-ink">
                        <div className="flex items-center gap-1.5 font-semibold">
                          <User size={13} className="text-muted shrink-0" />
                          <span>{entry.actor}</span>
                        </div>
                      </td>

                      {/* Planned Target (IST) */}
                      <td className="px-3.5 py-3 align-top whitespace-nowrap text-ink tabular-nums">
                        <div className="font-semibold">{entry.plannedStr}</div>
                        <div className="text-[11px] text-muted">
                          SLA Target ({entry.tatHours}h)
                        </div>
                      </td>

                      {/* Actual Logged (IST) */}
                      <td className="px-3.5 py-3 align-top whitespace-nowrap text-muted tabular-nums">
                        <div className="flex items-center gap-1.5 font-semibold text-ink">
                          <Clock size={13} className="text-accent shrink-0" />
                          <span>{entry.actualStr}</span>
                        </div>
                        <div className="text-[11px] text-muted">
                          Time Taken: {formatDurationHours(entry.timeTakenHours)}
                        </div>
                      </td>

                      {/* SLA / Delay Status */}
                      <td className="px-3.5 py-3 align-top whitespace-nowrap tabular-nums">
                        {entry.isDelayed ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[11px] bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-solid border-rose-500/25">
                            <Zap size={11} /> Delayed ({entry.diffHours}h)
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[11px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25">
                            ✓ On-Time
                          </span>
                        )}
                      </td>

                      {/* Remarks & Details */}
                      <td className="px-3.5 py-3 text-ink align-top leading-snug">
                        <div className="whitespace-pre-wrap break-words">
                          {entry.remarks}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
          </WorkspaceDataTable>

          {/* Standard Table Pagination */}
          {historyEntries.length > 0 && (
            <div className="-mt-1">
              <StandardTablePagination
                currentPage={currentPage}
                totalRecords={historyEntries.length}
                pageSize={pageSize}
                onPageChange={(p) => setCurrentPage(p)}
                onPageSizeChange={(s) => {
                  setPageSize(s);
                  setCurrentPage(1);
                }}
              />
            </div>
          )}

          {/* Quick Note Add Section */}
          <div className="crm-saas-card p-4 bg-raised/50 flex flex-col gap-2.5">
            <label className="text-xs font-bold text-muted flex items-center gap-1.5">
              <Calendar size={14} className="text-accent" />
              Log Stage Interaction / Activity Note
            </label>
            <form onSubmit={handleAddQuickNote} className="flex gap-2">
              <input
                type="text"
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                placeholder="Log a new candidate activity, stage remark, or interview note..."
                disabled={addingNote}
                className="crm-saas-input flex-1 box-border px-3.5 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
              />
              <button
                type="submit"
                disabled={addingNote || !newNote.trim()}
                className="crm-saas-btn-primary border-0 px-5 py-2 text-[13px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <Send size={14} />
                <span>{addingNote ? 'Saving...' : 'Add Note'}</span>
              </button>
            </form>
          </div>

        </div>

        {/* Pinned Sticky Footer */}
        <div className="px-6 py-3.5 border-t border-solid border-line bg-surface flex justify-between items-center gap-4 shrink-0">
          <div className="text-xs text-muted tabular-nums">
            Showing <strong className="text-ink">{historyEntries.length === 0 ? 0 : (currentPage - 1) * pageSize + 1}</strong> to <strong className="text-ink">{Math.min(historyEntries.length, currentPage * pageSize)}</strong> of <strong className="text-ink">{historyEntries.length}</strong> total history & audit events
          </div>

          <button
            type="button"
            onClick={onClose}
            className="crm-saas-btn-secondary border border-solid border-line px-5 py-2 text-[13px] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
