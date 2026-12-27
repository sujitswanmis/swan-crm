'use client';

import React, { useState, useMemo } from 'react';
import { 
  X, Briefcase, Building2, MapPin, Users, DollarSign, Calendar, 
  Clock, Share2, Check, ExternalLink, UserPlus, Edit3, ShieldAlert, 
  ChevronRight, AlertCircle, FileText, CheckCircle2, User, Phone, Mail, Award
} from 'lucide-react';
import { formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';

export default function PositionDetailsPanel({
  position,
  isOpen,
  onClose,
  onPositionUpdate,
  candidates = [],
  onSelectCandidate,
  userName = '',
  canEdit = true,
  onAddCandidateForPosition,
  onOpenEditPosition,
  onClaimPosition,
  onReleasePosition,
  branches = []
}) {
  const [copiedLink, setCopiedLink] = useState(false);
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'applicants' | 'jd'
  const [releaseReason, setReleaseReason] = useState('');
  const [showReleaseModal, setShowReleaseModal] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Linked candidates for this specific position
  const positionCandidates = useMemo(() => {
    if (!position?.id || !Array.isArray(candidates)) return [];
    return candidates.filter(c => c.position_id === position.id);
  }, [position?.id, candidates]);

  // Stage distribution stats
  const stageStats = useMemo(() => {
    const counts = {
      total: positionCandidates.length,
      screening: 0,
      interview: 0,
      test: 0,
      approval: 0,
      offer: 0,
      joined: 0,
      rejected: 0
    };

    positionCandidates.forEach(c => {
      const stage = c.current_stage || 'S02';
      const status = (c.candidate_status || '').toLowerCase();
      if (status.includes('reject') || status.includes('drop') || status.includes('fail') || status.includes('decline')) {
        counts.rejected++;
      } else if (stage === 'S02') {
        counts.screening++;
      } else if (stage === 'S03') {
        counts.interview++;
      } else if (stage === 'S04') {
        counts.test++;
      } else if (stage === 'S05' || stage === 'S07') {
        counts.approval++;
      } else if (stage === 'S06' || stage === 'S08') {
        counts.offer++;
      } else if (stage === 'S09') {
        counts.joined++;
      }
    });

    return counts;
  }, [positionCandidates]);

  if (!isOpen || !position) return null;

  // Handle Public Apply Link Copy
  const handleCopyApplyLink = () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const url = `${origin}/apply/${position.id}`;
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2200);
  };

  // Branch display
  const rawBranch = position.branch_code || position.workspace_branch_code;
  const standardBranch = formatBranchStandard(rawBranch, branches) || position.branch_code || 'N/A';
  const branchTooltip = formatBranchTooltip(rawBranch, branches) || standardBranch;

  // Recruiter Claim / Release logic
  const isAssigned = position.recruiter_assigned && position.recruiter_assigned !== 'All';
  const isAssignedToCurrentUser = isAssigned && (
    position.recruiter_assigned.toLowerCase().trim() === (userName || '').toLowerCase().trim()
  );

  const isClosedFilled = stageStats.joined >= (position.openings || 1) || position.posting_status === 'Closed';
  const postingBadgeClass =
    position.posting_status === 'Posted' && stageStats.joined < (position.openings || 1)
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/30'
      : isClosedFilled
      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-solid border-rose-500/30'
      : position.posting_status === 'Paused'
      ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-solid border-orange-500/30'
      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/30';

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[3px] z-[999] transition-opacity"
        onClick={onClose}
      />

      {/* Slide Drawer */}
      <div className="fixed top-0 right-0 bottom-0 w-full max-w-full rounded-none border-0 md:w-[560px] md:max-w-[92vw] md:rounded-l-2xl md:border-l border-solid border-line bg-surface text-ink z-[1000] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-3 py-3 border-b border-solid border-line bg-raised/60 shrink-0">
          <div className="flex justify-between items-start gap-3">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-1.5">
                <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-surface border border-solid border-line text-muted tabular-nums">
                  {position.id ? `POS-${position.id.substring(0, 8).toUpperCase()}` : 'JOB POSITION'}
                </span>
                <span
                  className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold border border-solid ${
                    position.status === 'S00'
                      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25'
                      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                  }`}
                >
                  {position.status === 'S00' ? 'S00: Requirements Received' : 'S01: JDs Prepared & Posted'}
                </span>
                {position.urgency && (
                  <span className="text-[11px] font-semibold text-muted">
                    {position.urgency}
                  </span>
                )}
              </div>
              <h2 className="m-0 text-base md:text-xl font-bold text-ink leading-snug tracking-tight">
                {position.title}
              </h2>
              <div className="flex items-center gap-2.5 mt-1.5 text-xs text-muted flex-wrap">
                <span className="inline-flex items-center gap-1">
                  <Building2 size={13} /> {position.department}
                </span>
                <span className="opacity-50">•</span>
                <span className="inline-flex items-center gap-1" title={branchTooltip}>
                  <MapPin size={13} /> {standardBranch}
                </span>
                <span className="opacity-50">•</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Users size={13} /> <strong className="text-ink">{position.openings || 1}</strong> Openings
                </span>
              </div>
            </div>

            <button
              onClick={onClose}
              className="bg-transparent border-0 cursor-pointer p-1.5 text-muted hover:text-ink hover:bg-raised rounded-lg transition-colors shrink-0"
              title="Close Drawer"
            >
              <X size={20} />
            </button>
          </div>

          {/* Quick Action Pills in Header */}
          <div className="flex gap-2 mt-4 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap">
            <button
              onClick={handleCopyApplyLink}
              className={`shrink-0 text-xs px-3 py-1.5 rounded-xl font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-all ${
                copiedLink
                  ? 'border border-solid border-emerald-600 bg-emerald-600 text-white'
                  : 'crm-saas-btn-primary border border-solid border-accent'
              }`}
            >
              {copiedLink ? <Check size={14} /> : <Share2 size={14} />}
              {copiedLink ? 'Link Copied! ✓' : 'Share Apply Link'}
            </button>

            <a
              href={`/apply/${position.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="shrink-0 crm-saas-btn-secondary border border-solid border-line text-xs px-3 py-1.5 no-underline inline-flex items-center gap-1.5"
            >
              <ExternalLink size={14} /> View Form ↗
            </a>

            {onAddCandidateForPosition && (
              <button
                onClick={() => { onClose(); onAddCandidateForPosition(position); }}
                className="shrink-0 text-xs px-3 py-1.5 rounded-xl border border-solid border-emerald-500/30 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors"
              >
                <UserPlus size={14} /> + Add Candidate
              </button>
            )}

            {canEdit && onOpenEditPosition && (
              <button
                onClick={() => { onClose(); onOpenEditPosition(position); }}
                className="shrink-0 crm-saas-btn-secondary border border-solid border-line text-xs px-3 py-1.5 cursor-pointer inline-flex items-center gap-1.5"
              >
                <Edit3 size={14} /> Edit Position
              </button>
            )}
          </div>

          {/* Navigation Tabs */}
          <div className="mt-4 crm-saas-pill-track w-full flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap">
            <button
              onClick={() => setActiveTab('overview')}
              className={`shrink-0 md:flex-1 border-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-all ${
                activeTab === 'overview'
                  ? 'bg-surface text-accent shadow-xs'
                  : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              Overview & Specs
            </button>
            <button
              onClick={() => setActiveTab('applicants')}
              className={`shrink-0 md:flex-1 border-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-all inline-flex items-center justify-center gap-1.5 tabular-nums ${
                activeTab === 'applicants'
                  ? 'bg-surface text-accent shadow-xs'
                  : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              Applicants ({positionCandidates.length})
            </button>
            <button
              onClick={() => setActiveTab('jd')}
              className={`shrink-0 md:flex-1 border-0 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer transition-all ${
                activeTab === 'jd'
                  ? 'bg-surface text-accent shadow-xs'
                  : 'bg-transparent text-muted hover:text-ink'
              }`}
            >
              Job Description (JD)
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-3 md:p-6 flex flex-col gap-3.5 md:gap-5 bg-canvas/40">

          {/* TAB 1: OVERVIEW & SPECS */}
          {activeTab === 'overview' && (
            <>
              {/* Recruiter & Ownership Card */}
              <div className="crm-saas-card p-4">
                <div className="flex justify-between items-center flex-wrap gap-2.5">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">ASSIGNED RECRUITER</div>
                    <div className="text-sm font-bold text-ink mt-1 flex items-center gap-1.5">
                      {isAssigned ? (
                        <>👤 {position.recruiter_assigned}</>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-solid border-amber-500/25">
                          📢 Open Pool (All Recruiters)
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-2">
                    {!isAssigned && onClaimPosition && (
                      <button
                        onClick={() => onClaimPosition(position.id)}
                        disabled={!canEdit}
                        className="text-xs px-3.5 py-1.5 rounded-xl border border-solid border-emerald-600 bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        🙋 Claim Position
                      </button>
                    )}

                    {isAssigned && onReleasePosition && (
                      <button
                        onClick={() => setShowReleaseModal(true)}
                        disabled={!canEdit}
                        className="text-xs px-3.5 py-1.5 rounded-xl border border-solid border-orange-500/35 bg-orange-500/15 hover:bg-orange-500/25 text-orange-700 dark:text-orange-300 font-bold cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        🔓 Release to Pool
                      </button>
                    )}
                  </div>
                </div>

                {position.interviewer_name && (
                  <div className="mt-3 pt-3 border-t border-solid border-line text-xs text-muted">
                    🗣️ Designated Interviewer: <strong className="text-ink">{position.interviewer_name}</strong>
                  </div>
                )}
              </div>

              {/* Applicants Funnel Snapshot */}
              <div className="crm-saas-card p-5">
                <div className="flex justify-between items-center mb-3.5">
                  <h3 className="m-0 text-sm font-bold text-ink">
                    📊 Candidate Funnel Snapshot
                  </h3>
                  <button
                    onClick={() => setActiveTab('applicants')}
                    className="bg-transparent border-0 text-accent text-xs font-semibold cursor-pointer inline-flex items-center gap-1 hover:underline tabular-nums"
                  >
                    View All ({positionCandidates.length}) <ChevronRight size={14} />
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 md:gap-2.5 text-center">
                  <div className="bg-raised/70 py-2 md:py-2.5 px-2 rounded-xl border border-solid border-line">
                    <div className="text-xl font-extrabold text-ink tabular-nums">{stageStats.total}</div>
                    <div className="text-[11px] font-medium text-muted mt-0.5">Total Applied</div>
                  </div>
                  <div className="bg-blue-500/10 py-2 md:py-2.5 px-2 rounded-xl border border-solid border-blue-500/25">
                    <div className="text-xl font-extrabold text-blue-700 dark:text-blue-300 tabular-nums">{stageStats.screening}</div>
                    <div className="text-[11px] font-medium text-blue-700/80 dark:text-blue-300/80 mt-0.5">Screening (S02)</div>
                  </div>
                  <div className="bg-amber-500/10 py-2 md:py-2.5 px-2 rounded-xl border border-solid border-amber-500/25">
                    <div className="text-xl font-extrabold text-amber-700 dark:text-amber-300 tabular-nums">{stageStats.interview}</div>
                    <div className="text-[11px] font-medium text-amber-700/80 dark:text-amber-300/80 mt-0.5">Interview (S03)</div>
                  </div>
                  <div className="bg-emerald-500/10 py-2 md:py-2.5 px-2 rounded-xl border border-solid border-emerald-500/25">
                    <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">{stageStats.joined}</div>
                    <div className="text-[11px] font-medium text-emerald-700/80 dark:text-emerald-300/80 mt-0.5">Joined (S09)</div>
                  </div>
                </div>
              </div>

              {/* Key Position Specifications */}
              <div className="crm-saas-card p-5">
                <h3 className="m-0 mb-3.5 text-sm font-bold text-ink">
                  📋 Position Specifications
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                  <div>
                    <div className="text-muted text-[11px] font-medium">Salary Budget (Monthly)</div>
                    <div className="font-bold text-emerald-700 dark:text-emerald-300 mt-1 tabular-nums">
                      {position.salary_min || position.salary_max ? (
                        `₹${(position.salary_min || 0).toLocaleString('en-IN')} - ₹${(position.salary_max || 0).toLocaleString('en-IN')}`
                      ) : (
                        <span className="italic font-normal text-muted">Not Disclosed</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="text-muted text-[11px] font-medium">Target Closure Deadline</div>
                    <div className="font-bold text-ink mt-1 tabular-nums">
                      {position.deadline_date ? new Date(position.deadline_date).toLocaleDateString('en-IN') : 'None'}
                    </div>
                  </div>

                  <div>
                    <div className="text-muted text-[11px] font-medium">Experience Required</div>
                    <div className="font-semibold text-ink mt-1">
                      {position.experience_required || 'Any Experience'}
                    </div>
                  </div>

                  <div>
                    <div className="text-muted text-[11px] font-medium">Minimum Qualification</div>
                    <div className="font-semibold text-ink mt-1">
                      {position.min_qualification || 'Any / Uneducated'}
                    </div>
                  </div>

                  <div>
                    <div className="text-muted text-[11px] font-medium">Job & Shift Type</div>
                    <div className="font-semibold text-ink mt-1">
                      {position.job_type || 'Full Time'} • {position.shift_type || 'General Shift'}
                    </div>
                  </div>

                  <div>
                    <div className="text-muted text-[11px] font-medium">Work Mode & Plant</div>
                    <div className="font-semibold text-ink mt-1">
                      {position.work_mode || 'On-Site'}
                    </div>
                  </div>

                  <div>
                    <div className="text-muted text-[11px] font-medium">Posting Status</div>
                    <div className="font-bold mt-1">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold tabular-nums ${postingBadgeClass}`}>
                        {(stageStats.joined >= (position.openings || 1) && position.posting_status !== 'Closed')
                          ? `🔴 Closed (${stageStats.joined}/${position.openings || 1} Filled)`
                          : position.posting_status === 'Posted'
                          ? '🟢 Posted'
                          : position.posting_status === 'Paused'
                          ? '🟠 Paused'
                          : position.posting_status === 'Closed'
                          ? `🔴 Closed (${stageStats.joined}/${position.openings || 1} Filled)`
                          : '🟡 Draft'}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="text-muted text-[11px] font-medium tabular-nums">
                      Posting Channels ({position.posting_sources?.length || 0})
                    </div>
                    <div className="flex gap-1.5 flex-wrap mt-1">
                      {position.posting_sources && position.posting_sources.length > 0 ? (
                        position.posting_sources.map((src, i) => (
                          <span key={i} className="text-[11px] px-2 py-0.5 rounded-md bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/25 font-semibold">
                            {src}
                          </span>
                        ))
                      ) : (
                        <span className="text-xs text-muted italic">None tagged</span>
                      )}
                    </div>
                  </div>
                </div>

                {position.key_skills && (
                  <div className="mt-4 pt-3.5 border-t border-solid border-line">
                    <div className="text-muted text-[11px] font-semibold uppercase tracking-wider mb-2">KEY SKILLS REQUIRED</div>
                    <div className="flex gap-1.5 flex-wrap">
                      {position.key_skills.split(',').map((skill, idx) => (
                        <span key={idx} className="text-xs px-2.5 py-1 rounded-lg bg-raised border border-solid border-line text-ink font-medium">
                          {skill.trim()}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 2: APPLICANTS LIST */}
          {activeTab === 'applicants' && (
            <div className="flex flex-col gap-3">
              <div className="flex justify-between items-center">
                <div className="text-[13px] font-bold text-ink tabular-nums">
                  Total {positionCandidates.length} Candidates Applied
                </div>
                {onAddCandidateForPosition && (
                  <button
                    onClick={() => { onClose(); onAddCandidateForPosition(position); }}
                    className="crm-saas-btn-primary border-0 text-xs px-3 py-1.5 cursor-pointer"
                  >
                    + Add Candidate
                  </button>
                )}
              </div>

              {positionCandidates.length === 0 ? (
                <div className="crm-saas-card text-center py-10 px-4 text-muted bg-raised/40">
                  <User size={32} className="opacity-40 mx-auto mb-2" />
                  <p className="m-0 text-sm font-semibold text-ink">No candidates applied yet.</p>
                  <p className="m-0 mt-1.5 text-xs text-muted">Share the Public Apply Link or add a candidate manually.</p>
                </div>
              ) : (
                positionCandidates.map(cand => (
                  <div
                    key={cand.id}
                    className="crm-saas-card crm-saas-card-interactive p-3.5 flex justify-between items-center gap-3"
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-[13px] text-ink truncate">{cand.name}</span>
                        {cand.candidate_code && (
                          <span className="text-[11px] font-mono text-muted tabular-nums">
                            {cand.candidate_code}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted mt-1 flex gap-3 flex-wrap tabular-nums">
                        {cand.phone && <span>📞 {cand.phone}</span>}
                        {cand.expected_salary_min || cand.expected_salary_max ? (
                          <span>💵 ₹{(cand.expected_salary_min || cand.expected_salary_max).toLocaleString('en-IN')}</span>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-solid border-blue-500/25">
                        {cand.current_stage || 'S02'}
                      </span>
                      {onSelectCandidate && (
                        <button
                          onClick={() => { onClose(); onSelectCandidate(cand); }}
                          className="crm-saas-btn-secondary border border-solid border-line text-xs px-2.5 py-1 cursor-pointer text-accent"
                        >
                          View 📝
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 3: JOB DESCRIPTION */}
          {activeTab === 'jd' && (
            <div className="crm-saas-card p-5">
              <div className="flex justify-between items-center mb-3.5">
                <h3 className="m-0 text-sm font-bold text-ink">
                  📄 Full Job Description
                </h3>
                {canEdit && onOpenEditPosition && (
                  <button
                    onClick={() => { onClose(); onOpenEditPosition(position); }}
                    className="bg-transparent border-0 text-accent text-xs font-semibold cursor-pointer hover:underline"
                  >
                    ✏️ Edit JD
                  </button>
                )}
              </div>

              {position.jd_text ? (
                <div className="whitespace-pre-wrap text-[13px] leading-relaxed text-ink bg-raised/60 p-4 rounded-xl border border-solid border-line">
                  {position.jd_text}
                </div>
              ) : (
                <div className="text-center py-8 px-4 rounded-xl text-sm font-medium bg-orange-500/10 text-orange-700 dark:text-orange-300 border border-solid border-orange-500/25">
                  ⚠️ No Job Description logged yet. Please edit the position to add JD text.
                </div>
              )}
            </div>
          )}

        </div>

        {/* Footer */}
        <div className="px-3 md:px-6 py-3 md:py-3.5 border-t border-solid border-line bg-raised/60 flex flex-wrap justify-between items-center gap-3 shrink-0">
          <span className="text-xs text-muted tabular-nums">
            Created by: <strong className="text-ink">{position.created_by || 'System'}</strong> • {new Date(position.created_at || Date.now()).toLocaleDateString('en-IN')}
          </span>
          <button
            onClick={onClose}
            className="crm-saas-btn-secondary border border-solid border-line px-4 py-2 text-xs cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>

      {/* Modal: Release Position to Open Pool */}
      {showReleaseModal && (
        <div className="crm-saas-modal-backdrop z-[1100]">
          <div className="crm-saas-modal w-[440px] max-w-[95vw] p-6">
            <h3 className="m-0 mb-2 text-base font-bold text-orange-700 dark:text-orange-300 flex items-center gap-2">
              <AlertCircle size={18} /> Release Position to Open Pool?
            </h3>
            <p className="m-0 mb-4 text-[13px] text-muted leading-relaxed">
              Are you sure you want to release <strong className="text-ink">"{position.title}"</strong> back to <strong className="text-ink">Open Pool (All Recruiters)</strong>? Other recruiters will be able to claim it.
            </p>

            <div className="flex flex-col gap-1.5 mb-5">
              <label className="text-xs font-semibold text-ink">
                Mandatory Reason for Release:
              </label>
              <textarea
                value={releaseReason}
                onChange={e => setReleaseReason(e.target.value)}
                placeholder="e.g. Specialized technical domain, lack of active resumes, releasing for senior recruiter..."
                rows={3}
                className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent resize-y"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                onClick={() => { setShowReleaseModal(false); setReleaseReason(''); }}
                className="crm-saas-btn-secondary border border-solid border-line px-4 py-2 text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  if (!releaseReason.trim()) {
                    alert('Please enter a reason for releasing this position.');
                    return;
                  }
                  setIsSubmitting(true);
                  try {
                    await onReleasePosition(position.id, releaseReason.trim());
                    setShowReleaseModal(false);
                    setReleaseReason('');
                    onClose();
                  } catch (err) {
                    alert('Error releasing position: ' + err.message);
                  } finally {
                    setIsSubmitting(false);
                  }
                }}
                disabled={isSubmitting || !releaseReason.trim()}
                className={`px-4 py-2 rounded-xl border-0 text-white font-bold text-xs transition-colors ${
                  !releaseReason.trim()
                    ? 'bg-orange-500/40 cursor-not-allowed'
                    : 'bg-orange-600 hover:bg-orange-700 cursor-pointer'
                }`}
              >
                {isSubmitting ? 'Releasing...' : 'Confirm Release 🔓'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
