'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { createClient } from '@/utils/supabase/client';
import { submitRecruiterChange, useRecruiterNotes } from '@/utils/recruiterLocalDb';
import { showSyncToast } from '@/utils/offlineSync';
import { 
  X, Send, User, Briefcase, FileText, ClipboardList, CheckCircle2, 
  DollarSign, Calendar, ShieldCheck, Mail, Phone, Loader2, Clock, 
  History, MessageSquare, ChevronDown, ChevronUp, ExternalLink, Sparkles, Award, Copy, Check, Star, Lock
} from 'lucide-react';
import SearchableEmployeeSelect from '@/components/common/SearchableEmployeeSelect';

const INTERVIEW_RATING_SCALE = {
  1: { fill: '#ef4444', stroke: '#dc2626', label: 'Poor', bg: 'rgba(239, 68, 68, 0.08)', border: 'rgba(239, 68, 68, 0.45)', text: '#dc2626' },
  2: { fill: '#f97316', stroke: '#ea580c', label: 'Below Avg', bg: 'rgba(249, 115, 22, 0.08)', border: 'rgba(249, 115, 22, 0.45)', text: '#ea580c' },
  3: { fill: '#f59e0b', stroke: '#d97706', label: 'Average', bg: 'rgba(245, 158, 11, 0.1)', border: 'rgba(245, 158, 11, 0.45)', text: '#b45309' },
  4: { fill: '#10b981', stroke: '#059669', label: 'Good', bg: 'rgba(16, 185, 129, 0.1)', border: 'rgba(16, 185, 129, 0.45)', text: '#047857' },
  5: { fill: '#16a34a', stroke: '#15803d', label: 'Excellent', bg: 'rgba(22, 163, 74, 0.1)', border: 'rgba(22, 163, 74, 0.5)', text: '#15803d' }
};

function getResumeDisplayName(url) {
  if (!url) return 'CV File';
  try {
    const parsed = new URL(url);
    const segment = parsed.pathname.split('/').filter(Boolean).pop();
    if (segment) return decodeURIComponent(segment);
    return parsed.hostname;
  } catch {
    const fallback = String(url).split('?')[0].split('/').filter(Boolean).pop();
    return fallback || 'CV File';
  }
}

// Strictly format ISO date to Indian Standard Time (IST / Asia/Kolkata)
function formatIST(isoDate) {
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

const getStatusOptions = (stage) => {
  switch (stage) {
    case 'S02':
      return ['Awaiting Screening', 'Resume Selected', 'Resume Rejected', 'No Response', 'ReSchedule'];
    case 'S03':
      return ['Interview Scheduled', 'Interview Cleared', 'Interview Rejected', 'No Response', 'ReSchedule'];
    case 'S04':
      return ['Test Pending', 'Test Passed', 'Test Failed', 'No Response', 'ReSchedule'];
    case 'S05':
      return ['Pending ED', 'ED Approved', 'ED Rejected', 'Final Pending', 'Final Confirmed', 'Final Rejected', 'No Response', 'ReSchedule'];
    case 'S06':
      return ['Negotiation Pending', 'Salary Agreed', 'Salary Rejected', 'No Response', 'ReSchedule'];
    case 'S07':
      return ['Shortlisted', 'Dropped', 'No Response', 'ReSchedule'];
    case 'S08':
      return ['LOI Released', 'LOI Accepted', 'LOI Declined', 'No Response', 'ReSchedule'];
    case 'S09':
      return ['Joining Pending', 'Joined', 'No Show', 'No Response', 'ReSchedule'];
    case 'S10':
      return ['Pending Documents', 'Documents Submitted', 'KYC & Verification Completed', 'Discrepancy Found', 'Hold', 'ReSchedule'];
    case 'S11':
      return ['Mapping Pending', 'Employee ID Generated', 'Biometric Enrolled', 'System & Email Created', 'Handover Completed', 'Hold'];
    case 'S12':
      return ['Under Probation', '30-Day Review Completed', '60-Day Review Completed', 'Confirmed (Good)', 'Average (Needs Monitoring)', 'Probation Extended', 'Early Left / Resigned'];
    default:
      return ['Pending', 'No Response', 'ReSchedule'];
  }
};

const DEFAULT_STAGE_STATUS_TRANSITIONS = {
  S02: { 'Resume Selected': 'S03' },
  S03: { 'Interview Cleared': 'S04' },
  S04: { 'Test Passed': 'S05' },
  S05: { 'ED Approved': 'S06', 'Final Confirmed': 'S06' },
  S06: { 'Salary Agreed': 'S07' },
  S07: { 'Shortlisted': 'S08' },
  S08: { 'LOI Accepted': 'S09' },
  S09: { 'Joined': 'S10' },
  S10: { 'KYC & Verification Completed': 'S11' },
  S11: { 'Handover Completed': 'S12' }
};

export const NO_RESPONSE_SUBSTATUS_OPTIONS = [
  'Call Not Picked / Ringing',
  'Switched Off',
  'Call Busy / Disconnected',
  'Number Unreachable / Network Issue',
  'Invalid / Wrong Number',
  'WhatsApp Sent — Awaiting Reply',
  'Call Later / Busy Right Now'
];

export default function CandidateProfilePanel({ 
  recruiterScope,
  candidate, 
  linkedPosition = null,
  teamMembers = [],
  isOpen, 
  onClose, 
  onCandidateUpdate, 
  canEdit = true,
  canDecreaseStage = false,
  stagesConfig = null,
  pipelineConfig = null,
  initialView = 'details'
}) {
  const supabase = useMemo(() => createClient(), []);
  const { notes } = useRecruiterNotes(recruiterScope, candidate?.id, isOpen, supabase);
  const [newNote, setNewNote] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [initialFormSnapshot, setInitialFormSnapshot] = useState('');
  const [validationError, setValidationError] = useState('');
  const [historyFilter, setHistoryFilter] = useState('all');
  const [copiedHeaderToken, setCopiedHeaderToken] = useState(null);
  const [confirmDiscardOpen, setConfirmDiscardOpen] = useState(false);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [justUploadedResume, setJustUploadedResume] = useState(false);
  const [showFullBio, setShowFullBio] = useState(false);
  const [isEditingInterviewer, setIsEditingInterviewer] = useState(false);
  const [isMobile, setIsMobile] = useState(false);

  const handleCopyHeaderValue = async (token, value) => {
    if (!value) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(String(value));
      } else {
        const ta = document.createElement('textarea');
        ta.value = String(value);
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedHeaderToken(token);
      setTimeout(() => setCopiedHeaderToken(curr => (curr === token ? null : curr)), 1500);
    } catch (_) {}
  };

  const defaultPositionInterviewer = useMemo(() => {
    return (linkedPosition?.interviewer_name || candidate?.recruitment_positions?.interviewer_name || '').trim();
  }, [linkedPosition?.interviewer_name, candidate?.recruitment_positions?.interviewer_name]);

  useEffect(() => {
    const handleResize = () => setIsMobile(typeof window !== 'undefined' && window.innerWidth < 880);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const handleResumeUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (candidate?.resume_url) {
      e.target.value = '';
      setValidationError('Uploaded CV is locked and cannot be replaced.');
      return;
    }

    setUploadingResume(true);
    const fileExt = file.name.split('.').pop();
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 15)}.${fileExt}`;
    const filePath = `resumes/${fileName}`;

    try {
      const { error: uploadError } = await supabase.storage
        .from('recruitment_resumes')
        .upload(filePath, file);

      if (uploadError) {
        console.error('Upload error details:', uploadError);
        alert(`Error uploading resume: ${uploadError.message}\n\nPlease verify that the 'recruitment_resumes' storage bucket exists in your Supabase project and is set to Public.`);
        setUploadingResume(false);
        return;
      }

      const { data: publicUrlData } = supabase.storage
        .from('recruitment_resumes')
        .getPublicUrl(filePath);

      setEditForm(prev => ({ ...prev, resume_url: publicUrlData.publicUrl }));
      setJustUploadedResume(true);
    } catch (err) {
      console.error('Resume upload error:', err);
      alert('An unexpected error occurred during upload: ' + err.message);
    } finally {
      setUploadingResume(false);
    }
  };


  const getStageNumber = (stageId) => {
    if (!stageId) return -1;
    const match = String(stageId).match(/\d+/);
    return match ? parseInt(match[0], 10) : -1;
  };

  const STAGES = useMemo(() => {
    let list = [];
    if (Array.isArray(stagesConfig) && stagesConfig.length > 0) {
      list = stagesConfig.map(s => ({
        id: s.id,
        label: s.label || s.name || s.id,
        tat_hours: s.tat_hours || 24,
        status_options: s.status_options || [],
        status_transitions: s.status_transitions !== undefined ? s.status_transitions : null
      }));
    } else {
      list = [
        { id: 'S02', label: 'S02 — Resume Filtered', tat_hours: 24 },
        { id: 'S03', label: 'S03 — Interview Executed', tat_hours: 48 },
        { id: 'S04', label: 'S04 — Test Results', tat_hours: 24 },
        { id: 'S05', label: 'S05 — Final Confirmation', tat_hours: 48 },
        { id: 'S06', label: 'S06 — Salary Negotiation', tat_hours: 24 },
        { id: 'S07', label: 'S07 — Shortlisted', tat_hours: 24 },
        { id: 'S08', label: 'S08 — LOI Released', tat_hours: 24 },
        { id: 'S09', label: 'S09 — Joined', tat_hours: 48 },
        { id: 'S10', label: 'S10 — Document Collection', tat_hours: 48 },
        { id: 'S11', label: 'S11 — Employee ID & Final Mapping', tat_hours: 24 },
        { id: 'S12', label: 'S12 — Employee Working Rating', tat_hours: 720 }
      ];
    }
    // Candidate stages strictly exclude S00 and S01 (which belong only to Job Positions)
    return list.filter(s => s.id !== 'S00' && s.id !== 'S01');
  }, [stagesConfig]);

  const resolveStatusOptions = React.useCallback((stageId) => {
    const match = STAGES.find(s => s.id === stageId);
    if (match?.status_options && Array.isArray(match.status_options) && match.status_options.length > 0) {
      return match.status_options;
    }
    return getStatusOptions(stageId);
  }, [STAGES]);

  const isAutoTransitionMode = (pipelineConfig?.stage_transition_mode || 'auto') !== 'manual';

  const getTransitionTargetStage = React.useCallback((stageId, statusLabel) => {
    if (!stageId || !statusLabel) return null;
    const cfgStage = pipelineConfig?.stages?.find(s => s.id === stageId);
    const localStage = STAGES.find(s => s.id === stageId);
    const rawMap = (cfgStage && cfgStage.status_transitions && typeof cfgStage.status_transitions === 'object')
      ? cfgStage.status_transitions
      : (localStage && localStage.status_transitions && typeof localStage.status_transitions === 'object')
      ? localStage.status_transitions
      : (DEFAULT_STAGE_STATUS_TRANSITIONS[stageId] || {});
    const target = rawMap[statusLabel];
    if (!target || target === 'STAY' || target === stageId) return null;
    return STAGES.some(s => s.id === target) ? target : null;
  }, [pipelineConfig?.stages, STAGES]);

  const candCurrentStage = candidate?.current_stage || '';
  const candCurrentStatus = candidate?.candidate_status || '';
  const pendingAutoAdvanceTarget = useMemo(() => {
    if (!isAutoTransitionMode) return null;
    if (!candCurrentStage) return null;
    if ((editForm.current_stage || '') !== candCurrentStage) return null;
    if (!editForm.candidate_status || editForm.candidate_status === candCurrentStatus) return null;
    return getTransitionTargetStage(candCurrentStage, editForm.candidate_status);
  }, [isAutoTransitionMode, candCurrentStage, candCurrentStatus, editForm.current_stage, editForm.candidate_status, getTransitionTargetStage]);

  const willAutoAdvance = Boolean(pendingAutoAdvanceTarget);
  const autoAdvanceTargetStageObj = useMemo(() => {
    return pendingAutoAdvanceTarget ? (STAGES.find(s => s.id === pendingAutoAdvanceTarget) || null) : null;
  }, [pendingAutoAdvanceTarget, STAGES]);
  const autoAdvanceTargetStatus = pendingAutoAdvanceTarget ? (resolveStatusOptions(pendingAutoAdvanceTarget)[0] || 'Pending') : '';
  const saveButtonLabel = willAutoAdvance ? `Save & Move to ${pendingAutoAdvanceTarget} →` : 'Save Profile Updates';

  const currentStageObj = useMemo(() => {
    return STAGES.find(s => s.id === (editForm.current_stage || 'S02')) || STAGES[0];
  }, [STAGES, editForm.current_stage]);

  const nextStageObj = useMemo(() => {
    const idx = STAGES.findIndex(s => s.id === (editForm.current_stage || 'S02'));
    if (idx >= 0 && idx < STAGES.length - 1) {
      return STAGES[idx + 1];
    }
    return null;
  }, [STAGES, editForm.current_stage]);

  const [mountedTime] = useState(() => Date.now());

  // Compute Planned vs Actual dates in IST (Models 1 & 2)
  const timelineData = useMemo(() => {
    const createdTime = candidate?.created_at ? new Date(candidate.created_at).getTime() : mountedTime;
    const currentTatHours = currentStageObj?.tat_hours || 24;
    const nextTatHours = nextStageObj?.tat_hours || 24;

    // Model 1: Planned Stage Target (Candidate Registration + Stage TAT)
    const plannedTargetDate = new Date(createdTime + (currentTatHours * 60 * 60 * 1000));

    // Model 2: Actual completion / in-progress variance
    const now = mountedTime;
    const isOverdue = now > plannedTargetDate.getTime();
    const diffHours = Math.round(Math.abs(now - plannedTargetDate.getTime()) / (1000 * 60 * 60));
    const diffDays = Math.floor(diffHours / 24);
    const remHours = diffHours % 24;
    const diffLabel = diffDays > 0 ? `${diffDays}d ${remHours}h` : `${diffHours}h`;

    // Model 2 Cascading: Next stage planned = Actual / Target completion + Next Stage TAT
    const nextStagePlanned = new Date(now + (nextTatHours * 60 * 60 * 1000));

    const formatIST = (dateObj) => {
      if (!dateObj || isNaN(dateObj.getTime())) return 'N/A';
      return new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true
      }).format(dateObj);
    };

    return {
      currentTatHours,
      nextTatHours,
      plannedTargetStr: formatIST(plannedTargetDate),
      isOverdue,
      diffHours,
      diffLabel,
      nextStagePlannedStr: formatIST(nextStagePlanned)
    };
  }, [candidate, currentStageObj, nextStageObj, mountedTime]);

  const inferStageFromNoteText = (text = '') => {
    const t = String(text || '');
    const stagePrefixMatch = t.match(/^(S\d{2}):\s/i);
    if (stagePrefixMatch) return stagePrefixMatch[1].toUpperCase();
    const autoMoveMatch = t.match(/^(S\d{2}):.*Auto-moved to (S\d{2})/i);
    if (autoMoveMatch) return autoMoveMatch[1].toUpperCase();
    const fromToMatch = t.match(/Stage changed from (S\d{2}) to (S\d{2})/i);
    if (fromToMatch) return fromToMatch[2].toUpperCase();
    const overrideMatch = t.match(/from (S\d{2}) to (S\d{2})/i);
    if (overrideMatch) return overrideMatch[2].toUpperCase();
    const directToMatch = t.match(/Stage changed to (S\d{2})/i);
    if (directToMatch) return directToMatch[1].toUpperCase();
    const statusMatch = t.match(/Status updated to (.+)$/i);
    if (statusMatch) {
      const s = statusMatch[1].trim().toLowerCase();
      if (s.includes('resume') || s.includes('screening')) return 'S02';
      if (s.includes('interview')) return 'S03';
      if (s.includes('test')) return 'S04';
      if (s.includes('ed ') || s.includes('final ')) return 'S05';
      if (s.includes('salary') || s.includes('negotiat')) return 'S06';
      if (s.includes('shortlist') || s.includes('dropped')) return 'S07';
      if (s.includes('loi')) return 'S08';
      if (s.includes('join') || s.includes('no show')) return 'S09';
      if (s.includes('document') || s.includes('kyc') || s.includes('discrepancy')) return 'S10';
      if (s.includes('employee id') || s.includes('mapping') || s.includes('biometric') || s.includes('handover')) return 'S11';
      if (s.includes('probation') || s.includes('review') || s.includes('confirmed')) return 'S12';
    }
    return null;
  };

  // Unified timeline entries from notes & movements in Strict IST
  const timelineEntries = useMemo(() => {
    const entries = [];
    (notes || []).forEach(note => {
      const text = note.note_text || '';
      let actionType = 'Note Logged';
      let stageMatch = inferStageFromNoteText(text);
      let badgeClass = 'bg-raised text-muted border border-solid border-line';

      if (text.includes('applied online') || text.includes('Application Reference ID')) {
        actionType = 'Online Application';
        stageMatch = 'S02';
        badgeClass = 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25';
      } else if (text.includes('Auto-moved to')) {
        actionType = 'Auto-Advance';
        badgeClass = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25';
      } else if (text.startsWith('Stage changed from') || text.startsWith('Stage changed to')) {
        actionType = 'Stage Advancement';
        badgeClass = 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25';
      } else if (text.includes('ADMIN STAGE OVERRIDE')) {
        actionType = 'Admin Override';
        badgeClass = 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-solid border-rose-500/25';
      } else if (text.includes('Status set to No Response')) {
        actionType = 'No Response';
        badgeClass = 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-solid border-orange-500/25';
      } else if (text.includes('Status set to ReSchedule')) {
        actionType = 'ReSchedule';
        badgeClass = 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-solid border-indigo-500/25';
      } else if (text.startsWith('Status updated to')) {
        actionType = 'Status Updated';
        badgeClass = 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25';
      } else if (text.startsWith('Candidate registered in S00') || text.startsWith('Candidate added')) {
        actionType = 'Manual Registration';
        stageMatch = 'S02';
        badgeClass = 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-solid border-purple-500/25';
      }

      entries.push({
        id: note.id,
        timestamp: note.created_at,
        stage: stageMatch || '',
        actionType,
        badgeClass,
        actor: note.created_by || 'System',
        details: text
      });
    });

    if (!entries.some(e => e.actionType.includes('Application') || e.actionType.includes('Registration'))) {
      entries.push({
        id: 'initial_creation',
        timestamp: candidate?.created_at,
        stage: 'S02',
        actionType: 'Candidate Registered',
        badgeClass: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/25',
        actor: candidate?.created_by || 'Recruiter Desk',
        details: `Candidate profile created for "${candidate?.recruitment_positions?.title || 'Job Position'}".`
      });
    }

    entries.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return entries;
  }, [candidate, notes]);

  useEffect(() => {
    if (isOpen && initialView === 'history') {
      const timer = setTimeout(() => {
        const el = document.getElementById('candidate-notes-section');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [isOpen, initialView]);

  useEffect(() => {
    if (!candidate || !isOpen) return;

    let prof = candidate.applicant_profile || {};
    let evalData = candidate.evaluation || {};
    let s10Data = {};
    let s11Data = {};
    let s12Data = {};
    let rescheduleData = {};
    let noResponseData = {};
    let existingStageRemarks = '';
    if (candidate.joining_details) {
      try {
        const parsed = typeof candidate.joining_details === 'string' ? JSON.parse(candidate.joining_details) : candidate.joining_details;
        if (parsed && typeof parsed === 'object') {
          if (!prof.current_city) prof = parsed?.applicant_profile || prof;
          evalData = parsed?.evaluation || evalData;
          s10Data = parsed?.s10_doc_collection || {};
          s11Data = parsed?.s11_emp_mapping || {};
          s12Data = parsed?.s12_working_rating || {};
          rescheduleData = parsed?.reschedule_details || {};
          noResponseData = parsed?.no_response_details || {};
          existingStageRemarks = parsed?.stage_remarks || '';
        }
      } catch (_) {}
    }

    const defaultInitialStatus = candidate.candidate_status || getStatusOptions(candidate.current_stage || 'S02')[0] || 'Pending';

    // Initialize edit form
    const initialForm = {
      name: candidate.name,
      email: candidate.email || '',
      phone: candidate.phone || '',
      alternate_phone: prof.alternate_phone || candidate.alternate_phone || '',
      current_stage: candidate.current_stage || 'S02',
      candidate_status: defaultInitialStatus,
      no_response_substatus: noResponseData.substatus || 'Call Not Picked / Ringing',
      no_response_remarks: noResponseData.remarks || '',
      no_response_callback_at: noResponseData.next_callback_at || '',
      no_response_attempt_count: Number(noResponseData.attempt_count || 0),
      reschedule_date: rescheduleData.reschedule_date || '',
      reschedule_remarks: rescheduleData.reschedule_remarks || '',
      stage_remarks: existingStageRemarks || '',
      interview_feedback: candidate.interview_feedback || '',
      interview_rating: evalData.interview_rating !== undefined ? evalData.interview_rating : (candidate.interview_rating || ''),
      technical_score: evalData.technical_score || candidate.technical_score || candidate.test_results || '',
      recommendation: evalData.recommendation || candidate.evaluation_recommendation || '',
      test_results: candidate.test_results || '',
      ed_approval_status: candidate.ed_approval_status || 'Pending',
      salary_negotiation_details: candidate.salary_negotiation_details || '',
      formal_structure_approved: candidate.formal_structure_approved || false,
      loi_status: candidate.loi_status || 'Not Offered',
      joining_date: candidate.joining_date || '',
      actual_joining_date: candidate.actual_joining_date || '',
      expected_salary_min: candidate.expected_salary_min || '',
      expected_salary_max: candidate.expected_salary_max || '',
      actual_salary: candidate.actual_salary || '',
      joining_details: candidate.joining_details || '',
      resume_url: candidate.resume_url || '',
      interviewer_name: candidate.interviewer_name || defaultPositionInterviewer || '',
      current_city: prof.current_city || candidate.current_city || '',
      total_experience: prof.total_experience || candidate.total_experience || '',
      highest_qualification: prof.highest_qualification || candidate.highest_qualification || '',
      notice_period: prof.notice_period || candidate.notice_period || '',
      current_salary: prof.current_salary || candidate.current_salary || '',
      cover_note: prof.cover_note || candidate.cover_note || '',
      // S10 Document Collection
      doc_collection_status: s10Data.status || 'Pending Documents',
      doc_checklist: s10Data.checklist || {},
      doc_remarks: s10Data.remarks || '',
      // S11 Employee ID & Mapping
      employee_id: s11Data.employee_id || candidate.employee_id || '',
      official_email: s11Data.official_email || '',
      biometric_id: s11Data.biometric_id || '',
      reporting_manager: s11Data.reporting_manager || '',
      assigned_branch: s11Data.assigned_branch || '',
      // S12 Employee Working Rating
      working_rating: s12Data.rating !== undefined ? s12Data.rating : '',
      probation_status: s12Data.probation_status || 'Under Probation',
      hod_working_remarks: s12Data.remarks || '',
      review_period: s12Data.review_period || '30-Day Review'
    };
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setEditForm(initialForm);
    setInitialFormSnapshot(JSON.stringify(initialForm));
    setValidationError('');
    setConfirmDiscardOpen(false);
    setHistoryFilter('all');
    setIsEditingInterviewer(false);
    setJustUploadedResume(false);

  }, [candidate, isOpen, defaultPositionInterviewer]);

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;

    if (name === 'resume_url' && candidate?.resume_url) {
      return;
    }

    if (name === 'current_stage') {
      const currentStageNum = getStageNumber(candidate?.current_stage || 'S02');
      const targetStageNum = getStageNumber(value);

      const isDemotion = targetStageNum < currentStageNum;
      if (isDemotion && !canDecreaseStage) {
        alert(`Stage Demotion Restricted: Only Manager, Admin, or users with 'Demote / Decrease Recruiter Stage Power' can revert a candidate from ${candidate?.current_stage || 'S02'} back to ${value}.`);
        return;
      }

      const isJump = targetStageNum > currentStageNum + 1;
      if (isJump) {
        alert(`Stage Jump Restricted: Candidates must advance step-by-step (+1 stage only). You cannot jump directly from ${candidate?.current_stage || 'S02'} to ${value}. Please submit evaluations sequentially.`);
        return;
      }
    }

    setValidationError('');
    setConfirmDiscardOpen(false);
    setEditForm(prev => {
      const updated = {
        ...prev,
        [name]: type === 'checkbox' ? checked : value
      };
      if (name === 'current_stage') {
        updated.candidate_status = resolveStatusOptions(value)[0];
      }
      if (name === 'candidate_status' && (prev.current_stage === 'S03' || candidate?.current_stage === 'S03')) {
        const lower = String(value || '').toLowerCase();
        if (lower.includes('interview cleared') && !updated.recommendation) {
          updated.recommendation = 'Hire';
        } else if (lower.includes('interview rejected')) {
          updated.recommendation = 'Reject';
        }
      }
      return updated;
    });
  };

  const isDirty = Boolean(initialFormSnapshot && JSON.stringify(editForm) !== initialFormSnapshot);

  const handleRequestClose = () => {
    if (isDirty && canEdit) {
      setConfirmDiscardOpen(true);
      return;
    }
    onClose();
  };

  const handleSave = async () => {
    setValidationError('');
    const effectiveStage = willAutoAdvance ? pendingAutoAdvanceTarget : editForm.current_stage;
    const effectiveStatus = willAutoAdvance ? autoAdvanceTargetStatus : editForm.candidate_status;
    const statusLower = String(editForm.candidate_status || '').toLowerCase();
    const effectiveEdApprovalStatus = (candidate?.current_stage === 'S05' && (statusLower === 'ed approved' || statusLower === 'final confirmed'))
      ? 'Approved'
      : (editForm.ed_approval_status || 'Pending');
    const effectiveLoiStatus = (candidate?.current_stage === 'S08' && statusLower === 'loi accepted')
      ? 'Accepted'
      : (editForm.loi_status || 'Not Offered');

    // Guard against stage demotion on save
    if (candidate?.current_stage && effectiveStage) {
      const oldStageNum = getStageNumber(candidate.current_stage);
      const newStageNum = getStageNumber(effectiveStage);

      const isDemotion = newStageNum < oldStageNum;
      if (isDemotion && !canDecreaseStage) {
        setValidationError(`Stage Demotion Restricted: Only Manager, Admin, or users with 'Demote / Decrease Recruiter Stage Power' can revert a candidate back to lower stages.`);
        return;
      }

      // Universal Stage Jump Restriction (manual dropdown jumps blocked; configured auto-advance rules allowed)
      if (!willAutoAdvance && newStageNum > oldStageNum + 1) {
        setValidationError(`Stage Jump Restricted: Candidates must advance step-by-step (+1 stage only). Cannot jump from ${candidate.current_stage} to ${effectiveStage}.`);
        return;
      }

      // Strict Gate-Check Validation when promoting to Next Stage (for standard recruiters)
      if (newStageNum > oldStageNum && !canDecreaseStage) {

        // Gate-Check 1: S02 -> S03
        if (candidate.current_stage === 'S02') {
          const st = (editForm.candidate_status || '').toLowerCase();
          if (st.includes('awaiting') || st.includes('reject')) {
            setValidationError("Gate-Check Required: Candidate status must be 'Resume Selected' or qualified before moving to S03 (Interview).");
            return;
          }
        }

        // Gate-Check 2: S03 -> S04/S05
        if (candidate.current_stage === 'S03') {
          if (!editForm.interviewer_name?.trim()) {
            setValidationError("Gate-Check Required: Please select Interviewer Name for S03 before advancing.");
            return;
          }
          if (!editForm.interview_feedback?.trim() && !editForm.interview_rating) {
            setValidationError("Gate-Check Required: Please log Interview Rating or Feedback comments before advancing from S03.");
            return;
          }
        }

        // Gate-Check 3: S04 -> S05
        if (candidate.current_stage === 'S04') {
          if (!editForm.test_results?.trim() && !editForm.technical_score?.trim()) {
            setValidationError("Gate-Check Required: Please enter Test Score / Machine Trial Results before advancing from S04.");
            return;
          }
        }

        // Gate-Check 4: S05 -> S06
        if (candidate.current_stage === 'S05') {
          if (effectiveEdApprovalStatus !== 'Approved') {
            setValidationError("Gate-Check Required: Candidate must be 'Approved' in S05 (ED / Final Confirmation) before moving to S06 (Salary Negotiation).");
            return;
          }
        }

        // Gate-Check 5: S06 -> S07/S08
        if (candidate.current_stage === 'S06') {
          if (!editForm.actual_salary || parseInt(editForm.actual_salary, 10) <= 0) {
            setValidationError("Gate-Check Required: Please specify the Actual Negotiated Salary (₹/month) in S06 before issuing offer / shortlist.");
            return;
          }
        }

        // Gate-Check 6: S08 -> S09
        if (candidate.current_stage === 'S08') {
          if (effectiveLoiStatus !== 'Accepted') {
            setValidationError("Gate-Check Required: LOI / Offer Letter status must be 'LOI Accepted' before candidate can be marked as Joined (S09).");
            return;
          }
        }

        // Gate-Check 7: S09 -> S10
        if (candidate.current_stage === 'S09') {
          if (!editForm.actual_joining_date) {
            setValidationError("Gate-Check Required: Actual Joined Date must be entered in S09 before candidate can advance to S10 (Document Collection).");
            return;
          }
        }

        // Gate-Check 8: S10 -> S11
        if (candidate.current_stage === 'S10') {
          const docSt = (editForm.candidate_status || editForm.doc_collection_status || '').toLowerCase();
          if (docSt.includes('pending') || docSt.includes('discrepancy')) {
            setValidationError("Gate-Check Required: Document status must be verified ('Documents Submitted' or 'KYC & Verification Completed') before moving to S11 (Employee ID & Final Mapping).");
            return;
          }
        }

        // Gate-Check 9: S11 -> S12
        if (candidate.current_stage === 'S11') {
          if (!editForm.employee_id?.trim()) {
            setValidationError("Gate-Check Required: Please enter official Employee ID in S11 before advancing to S12 (Employee Working Rating).");
            return;
          }
        }
      }
    }

    setIsSaving(true);
    try {
      let currentJoiningObj = {};
      try {
        if (editForm.joining_details) {
          currentJoiningObj = typeof editForm.joining_details === 'string'
            ? JSON.parse(editForm.joining_details)
            : JSON.parse(JSON.stringify(editForm.joining_details));
        }
      } catch (_) {}

      const updatedApplicantProfile = {
        ...(currentJoiningObj.applicant_profile || {}),
        current_city: editForm.current_city || '',
        total_experience: editForm.total_experience || '',
        highest_qualification: editForm.highest_qualification || '',
        notice_period: editForm.notice_period || '',
        current_salary: editForm.current_salary ? parseInt(editForm.current_salary) : null,
        cover_note: editForm.cover_note || '',
        alternate_phone: editForm.alternate_phone || ''
      };

      currentJoiningObj.applicant_profile = updatedApplicantProfile;
      currentJoiningObj.evaluation = {
        interview_rating: editForm.interview_rating ? parseFloat(editForm.interview_rating) : null,
        technical_score: editForm.technical_score || '',
        recommendation: editForm.recommendation || ''
      };

      // Store S10, S11, S12 structured metadata safely inside joining_details
      currentJoiningObj.s10_doc_collection = {
        status: editForm.doc_collection_status || editForm.candidate_status || '',
        checklist: editForm.doc_checklist || {},
        remarks: editForm.doc_remarks || ''
      };
      currentJoiningObj.s11_emp_mapping = {
        employee_id: editForm.employee_id || '',
        official_email: editForm.official_email || '',
        biometric_id: editForm.biometric_id || '',
        reporting_manager: editForm.reporting_manager || '',
        assigned_branch: editForm.assigned_branch || ''
      };
      currentJoiningObj.s12_working_rating = {
        rating: editForm.working_rating ? parseFloat(editForm.working_rating) : null,
        probation_status: editForm.probation_status || '',
        remarks: editForm.hod_working_remarks || '',
        review_period: editForm.review_period || ''
      };

      if (editForm.candidate_status === 'No Response') {
        const prevCount = Number(currentJoiningObj.no_response_details?.attempt_count || 0);
        const nextCount = prevCount + 1;
        currentJoiningObj.no_response_details = {
          ...(currentJoiningObj.no_response_details || {}),
          substatus: editForm.no_response_substatus || 'Call Not Picked / Ringing',
          next_callback_at: editForm.no_response_callback_at || '',
          attempt_count: nextCount,
          updated_at: new Date().toISOString()
        };
      } else if (editForm.candidate_status === 'ReSchedule') {
        currentJoiningObj.reschedule_details = {
          reschedule_date: editForm.reschedule_date || '',
          reschedule_remarks: (editForm.reschedule_remarks || '').trim(),
          updated_at: new Date().toISOString()
        };
      }

      const payload = {
        name: editForm.name,
        email: editForm.email,
        phone: editForm.phone,
        current_stage: effectiveStage,
        candidate_status: effectiveStatus,
        interview_feedback: editForm.interview_feedback || '',
        test_results: editForm.test_results || editForm.technical_score || '',
        ed_approval_status: effectiveEdApprovalStatus,
        salary_negotiation_details: editForm.salary_negotiation_details || '',
        formal_structure_approved: !!editForm.formal_structure_approved,
        loi_status: effectiveLoiStatus,
        joining_date: (editForm.joining_date && !editForm.joining_date.includes('NaN')) ? editForm.joining_date : null,
        actual_joining_date: (editForm.actual_joining_date && !editForm.actual_joining_date.includes('NaN')) ? editForm.actual_joining_date : null,
        expected_salary_min: editForm.expected_salary_min ? parseInt(editForm.expected_salary_min) : null,
        expected_salary_max: editForm.expected_salary_max ? parseInt(editForm.expected_salary_max) : null,
        actual_salary: editForm.actual_salary ? parseInt(editForm.actual_salary) : null,
        resume_url: candidate.resume_url || editForm.resume_url || '',
        interviewer_name: editForm.interviewer_name || '',
        joining_details: JSON.stringify(currentJoiningObj)
      };

      const changes = {
        id: candidate.id,
        ...payload,
        alternate_phone: editForm.alternate_phone || '',
        current_city: editForm.current_city || '',
        total_experience: editForm.total_experience || '',
        highest_qualification: editForm.highest_qualification || '',
        notice_period: editForm.notice_period || '',
        current_salary: editForm.current_salary ? parseInt(editForm.current_salary, 10) : null,
        cover_note: editForm.cover_note || '',
        interview_rating: editForm.interview_rating ? parseFloat(editForm.interview_rating) : null,
        technical_score: editForm.technical_score || '',
        recommendation: editForm.recommendation || ''
      };

      let note = '';
      // Audit Logging: Log auto-advance transition, manual stage change, OR status update
      if (willAutoAdvance) {
        note = `${candidate.current_stage}: ${editForm.candidate_status} → Auto-moved to ${effectiveStage} (Status: ${effectiveStatus})`;
      } else if (candidate.current_stage !== effectiveStage) {
        note = `Stage changed from ${candidate.current_stage} to ${effectiveStage}`;
      } else {
        if (editForm.candidate_status === 'No Response') {
          const attemptNo = Number(currentJoiningObj.no_response_details?.attempt_count || 1);
          const nrParts = [`${candidate.current_stage}: Status set to No Response (${editForm.no_response_substatus || 'Call Not Picked / Ringing'} • Attempt #${attemptNo})`];
          if (editForm.no_response_callback_at) nrParts.push(`Callback: ${formatIST(editForm.no_response_callback_at)}`);
          note = nrParts.join(' | ');
        } else if (editForm.candidate_status === 'ReSchedule') {
          const dtStr = editForm.reschedule_date ? formatIST(editForm.reschedule_date) : 'Pending Date';
          const rsParts = [`${candidate.current_stage}: Status set to ReSchedule (Target: ${dtStr})`];
          if ((editForm.reschedule_remarks || '').trim()) rsParts.push(`Remark: ${editForm.reschedule_remarks.trim()}`);
          note = rsParts.join(' | ');
        } else if (candidate.candidate_status !== editForm.candidate_status) {
          note = `Status updated to ${editForm.candidate_status}`;
        }
      }

      const saveRes = await submitRecruiterChange(recruiterScope, 'candidate:save', changes, {
        expected: candidate.updated_at, candidateId: candidate.id, note
      });
      if (!saveRes?.success) throw new Error(saveRes?.error || 'Candidate save failed.');
      if (saveRes.queued) showSyncToast('Candidate change saved offline. It will sync when you reconnect.', 'success');
      else if (willAutoAdvance) showSyncToast(`Moved to ${autoAdvanceTargetStageObj?.label || effectiveStage} (Status: ${effectiveStatus})`, 'success');

      if (onCandidateUpdate) {
        onCandidateUpdate({ ...candidate, ...payload });
      }
      onClose();
    } catch (err) {
      setValidationError("Error saving updates: " + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!newNote.trim()) return;

    try {
      const saved = await submitRecruiterChange(recruiterScope, 'note:add', {
        candidate_id: candidate.id, note_text: newNote.trim()
      }, { candidateId: candidate.id });
      if (!saved?.success) throw new Error(saved?.error || 'Candidate note could not be saved.');
      if (saved.queued) showSyncToast('Note saved offline. It will sync when you reconnect.', 'success');
      if (onCandidateUpdate) onCandidateUpdate(candidate);
      setNewNote('');
    } catch (err) {
      setValidationError("Error adding note: " + err.message);
    }
  };

  if (!isOpen || !candidate) return null;

  const posHeaderCode = (candidate.position_id || candidate.recruitment_positions?.id)
    ? `POS-${String(candidate.position_id || candidate.recruitment_positions?.id).substring(0, 8).toUpperCase()}`
    : '';
  const filteredTimelineEntries = timelineEntries.filter(entry => {
    if (historyFilter === 'stage') {
      return ['Stage Advancement', 'Auto-Advance', 'Admin Override', 'Status Updated', 'No Response', 'ReSchedule'].includes(entry.actionType);
    }
    if (historyFilter === 'notes') {
      return entry.actionType === 'Note Logged';
    }
    return true;
  });

  return (
    <div
      className="crm-saas-modal-backdrop z-[9999] p-0 md:p-2"
      onClick={handleRequestClose}
    >
      <div
        className="crm-saas-modal w-full max-w-full h-[92dvh] max-h-[92dvh] md:w-[1180px] md:max-w-[96vw] md:max-h-[92vh] md:h-[82vh] flex flex-col overflow-hidden p-0"
        onClick={e => e.stopPropagation()}
      >
        {/* Pinned Sticky Header */}
        <div className="px-3 py-2 border-b border-solid border-line flex flex-wrap gap-2 justify-between items-center bg-surface shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-accent/10 border border-solid border-accent/20 flex items-center justify-center text-accent shrink-0">
              <User size={18} />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="m-0 text-base font-bold text-ink tracking-tight">Candidate Profile</h2>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-accent text-white">
                  {editForm.current_stage || candidate.current_stage || 'S02'}
                </span>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-raised border border-solid border-line text-muted">
                  {editForm.candidate_status || candidate.candidate_status || 'Pending'}
                </span>
              </div>
              {candidate.candidate_code && (
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="text-[11px] font-medium text-muted">Candidate ID:</span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono px-1.5 py-0 rounded bg-raised border border-solid border-line text-ink font-semibold tabular-nums leading-[18px]">
                    <span>{candidate.candidate_code}</span>
                    <button
                      type="button"
                      onClick={() => handleCopyHeaderValue('cand_code', candidate.candidate_code)}
                      title={copiedHeaderToken === 'cand_code' ? 'Copied!' : 'Copy Candidate ID'}
                      aria-label="Copy Candidate ID"
                      className={`p-0 bg-transparent border-0 cursor-pointer inline-flex items-center ${copiedHeaderToken === 'cand_code' ? 'text-emerald-600' : 'text-muted hover:text-accent'}`}
                    >
                      {copiedHeaderToken === 'cand_code' ? <Check size={10} /> : <Copy size={10} />}
                    </button>
                  </span>
                </div>
              )}
            </div>
          </div>
          <button
            onClick={handleRequestClose}
            className="bg-transparent border-0 cursor-pointer p-1.5 text-muted hover:text-ink hover:bg-raised rounded-lg transition-colors"
            title="Close"
          >
            <X size={20} />
          </button>
        </div>

        {/* Top 1-Line Compact Summary Bar */}
        <div className="px-3 md:px-4 py-1.5 bg-raised/70 border-b border-solid border-line flex items-center justify-between flex-wrap gap-2 md:gap-2.5 shrink-0 text-[13px]">
          {/* Left: Name, Code & Position */}
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-ink text-sm">
                {editForm.name || candidate.name || 'Candidate'}
              </span>
            </div>

            <div className="text-line-strong inline-block">|</div>

            {/* Position & Dept */}
            <div className="flex items-center gap-1.5 text-muted flex-wrap">
              <Briefcase size={14} className="text-accent shrink-0" />
              <span className="font-semibold text-ink">
                {candidate.recruitment_positions?.title || 'Position'}
              </span>
              {candidate.recruitment_positions?.department && (
                <span className="text-xs text-muted">
                  ({candidate.recruitment_positions.department})
                </span>
              )}
              {posHeaderCode && (
                <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-md bg-blue-500/15 border border-solid border-blue-500/25 text-blue-700 dark:text-blue-300 font-semibold tabular-nums">
                  <span>{posHeaderCode}</span>
                  <button
                    type="button"
                    onClick={() => handleCopyHeaderValue('pos_code', posHeaderCode)}
                    title={copiedHeaderToken === 'pos_code' ? 'Copied!' : 'Copy Position ID'}
                    className={`p-0 bg-transparent border-0 cursor-pointer inline-flex items-center ${copiedHeaderToken === 'pos_code' ? 'text-emerald-600' : 'text-blue-700/80 dark:text-blue-300/80 hover:text-accent'}`}
                  >
                    {copiedHeaderToken === 'pos_code' ? <Check size={10} /> : <Copy size={10} />}
                  </button>
                </span>
              )}
            </div>
          </div>

          {/* Right: Phone, Click-to-call, Email, Contact Info toggle */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Phone & Click-to-Call */}
            {editForm.phone && (
              <div className="flex items-center gap-1">
                <a
                  href={`tel:${editForm.phone}`}
                  className="inline-flex items-center gap-1.5 text-sky-700 dark:text-sky-300 no-underline font-semibold text-xs px-2 py-1 rounded-lg bg-sky-500/15 border border-solid border-sky-500/25 hover:bg-sky-500/20 transition-colors tabular-nums"
                  title="Click to dial"
                >
                  <Phone size={12} />
                  <span>{editForm.phone}</span>
                </a>
                <button
                  type="button"
                  onClick={() => handleCopyHeaderValue('phone', editForm.phone)}
                  title={copiedHeaderToken === 'phone' ? 'Copied!' : 'Copy Phone'}
                  className={`p-1 rounded-md bg-surface border border-solid border-line cursor-pointer inline-flex items-center ${copiedHeaderToken === 'phone' ? 'text-emerald-600 border-emerald-400' : 'text-muted hover:text-accent'}`}
                >
                  {copiedHeaderToken === 'phone' ? <Check size={11} /> : <Copy size={11} />}
                </button>
                <a
                  href={`https://wa.me/91${String(editForm.phone).replace(/[^0-9]/g, '').slice(-10)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 no-underline font-semibold text-xs px-2 py-1 rounded-lg bg-emerald-500/15 border border-solid border-emerald-500/25 hover:bg-emerald-500/20 transition-colors"
                  title="Open WhatsApp chat"
                >
                  💬 WA
                </a>
              </div>
            )}

            {/* Email */}
            {editForm.email && (
              <div className="flex items-center gap-1">
                <a
                  href={`mailto:${editForm.email}`}
                  className="inline-flex items-center gap-1.5 text-muted hover:text-ink no-underline text-xs px-2 py-1 rounded-lg bg-surface border border-solid border-line transition-colors"
                  title="Send Email"
                >
                  <Mail size={12} />
                  <span className="max-w-[160px] overflow-hidden text-ellipsis whitespace-nowrap">
                    {editForm.email}
                  </span>
                </a>
                <button
                  type="button"
                  onClick={() => handleCopyHeaderValue('email', editForm.email)}
                  title={copiedHeaderToken === 'email' ? 'Copied!' : 'Copy Email'}
                  className={`p-1 rounded-md bg-surface border border-solid border-line cursor-pointer inline-flex items-center ${copiedHeaderToken === 'email' ? 'text-emerald-600 border-emerald-400' : 'text-muted hover:text-accent'}`}
                >
                  {copiedHeaderToken === 'email' ? <Check size={11} /> : <Copy size={11} />}
                </button>
              </div>
            )}

            {/* Resume button if exists */}
            {editForm.resume_url && (
              <a
                href={editForm.resume_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-accent no-underline font-semibold text-xs px-2.5 py-1 rounded-lg bg-surface border border-solid border-line hover:border-accent/40 transition-colors"
              >
                <FileText size={12} /> Resume
              </a>
            )}

            {/* Toggle Full Candidate Bio button */}
            <button
              type="button"
              onClick={() => setShowFullBio(prev => !prev)}
              className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg border border-solid cursor-pointer transition-colors ${
                showFullBio
                  ? 'border-accent bg-accent text-white'
                  : 'border-line bg-surface text-muted hover:text-ink hover:bg-raised'
              }`}
              title="Toggle full candidate contact & personal information"
            >
              {showFullBio ? (
                <>Hide Bio <ChevronUp size={12} /></>
              ) : (
                <>Edit Bio <ChevronDown size={12} /></>
              )}
            </button>
          </div>
        </div>

        {/* 2-Column Main Workspace */}
        <div
          className={`flex-1 grid gap-2.5 md:gap-3 px-3 md:px-4 py-2 md:py-2.5 min-h-0 bg-canvas/30 ${
            isMobile
              ? 'grid-cols-1 overflow-auto'
              : 'grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] overflow-hidden'
          }`}
        >
          {/* COLUMN 1: Stage Status & Actions (Left) */}
          <div className={`flex flex-col gap-2.5 overflow-y-auto min-h-0 ${isMobile ? 'pr-0' : 'pr-1.5'}`}>
            {/* Collapsible Candidate Contact & Profile Details (if toggled) */}
            {showFullBio && (
              <div className="crm-saas-card p-3.5 flex flex-col gap-2 border border-solid border-accent/40">
                <div className="flex justify-between items-center">
                  <h3 className="m-0 text-sm font-bold text-accent flex items-center gap-1.5">
                    <User size={15} /> Candidate Contact &amp; Bio Details
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowFullBio(false)}
                    className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink text-xs font-medium"
                  >
                    Close ✕
                  </button>
                </div>

                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Candidate Name</label>
                  <input
                    name="name"
                    value={editForm.name || ''}
                    onChange={handleInputChange}
                    disabled={!canEdit}
                    className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-3 w-full">
                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Contact Mobile Number</label>
                    <input
                      name="phone"
                      value={editForm.phone || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      type="tel"
                      maxLength={10}
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Alternate Mobile Number</label>
                    <input
                      name="alternate_phone"
                      value={editForm.alternate_phone || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      type="tel"
                      maxLength={10}
                      placeholder="Optional 10-digit"
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 w-full">
                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Email</label>
                    <input
                      name="email"
                      value={editForm.email || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      type="email"
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">City / Location</label>
                    <input
                      name="current_city"
                      value={editForm.current_city || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      placeholder="e.g. Ludhiana, Punjab"
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 w-full">
                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Total Experience</label>
                    <input
                      name="total_experience"
                      value={editForm.total_experience || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      placeholder="e.g. 2 - 3 Years"
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Highest Qualification</label>
                    <input
                      name="highest_qualification"
                      value={editForm.highest_qualification || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      placeholder="e.g. B.Tech / MBA"
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-3 w-full">
                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Current Salary (₹/month)</label>
                    <input
                      name="current_salary"
                      value={editForm.current_salary || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      type="number"
                      placeholder="Current Salary"
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div className="flex-1 flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Expected Salary Min - Max</label>
                    <div className="flex gap-1.5">
                      <input
                        name="expected_salary_min"
                        value={editForm.expected_salary_min || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        type="number"
                        placeholder="Min"
                        className="crm-saas-input w-1/2 box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                      <input
                        name="expected_salary_max"
                        value={editForm.expected_salary_max || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        type="number"
                        placeholder="Max"
                        className="crm-saas-input w-1/2 box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>
                </div>

                {editForm.cover_note && (
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted">Key Skills &amp; Remarks</label>
                    <div className="px-3 py-2 rounded-xl border border-solid border-line bg-raised/70 text-[13px] text-ink whitespace-pre-wrap leading-relaxed">
                      {editForm.cover_note}
                    </div>
                  </div>
                )}

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-semibold text-muted flex justify-between items-center">
                    <span>Resume URL / CV Link</span>
                    {(candidate?.resume_url || justUploadedResume) ? (
                      <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                        <Lock size={11} /> {candidate?.resume_url ? 'Locked' : 'Uploaded (Unsaved)'}
                      </span>
                    ) : editForm.resume_url ? (
                      <a
                        href={editForm.resume_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-accent no-underline hover:underline inline-flex items-center gap-1 text-[11px]"
                      >
                        <ExternalLink size={11} /> Open Link
                      </a>
                    ) : null}
                  </label>
                  {(candidate?.resume_url || (justUploadedResume && editForm.resume_url)) ? (
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-raised/80 border border-solid border-line">
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <FileText size={14} className="text-accent shrink-0" />
                          <span
                            className="text-[12.5px] font-medium text-ink truncate"
                            title={candidate?.resume_url || editForm.resume_url}
                          >
                            {getResumeDisplayName(candidate?.resume_url || editForm.resume_url)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <a
                            href={candidate?.resume_url || editForm.resume_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-surface border border-solid border-line hover:border-accent/40 text-accent text-[11px] font-semibold no-underline whitespace-nowrap"
                          >
                            <ExternalLink size={11} /> Open Link
                          </a>
                          <button
                            type="button"
                            onClick={() => handleCopyHeaderValue('resume_url', candidate?.resume_url || editForm.resume_url)}
                            title={copiedHeaderToken === 'resume_url' ? 'Copied!' : 'Copy CV Link'}
                            aria-label="Copy CV Link"
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md bg-surface border border-solid cursor-pointer text-[11px] font-semibold whitespace-nowrap ${
                              copiedHeaderToken === 'resume_url'
                                ? 'border-emerald-400 text-emerald-600'
                                : 'border-line text-muted hover:text-accent'
                            }`}
                          >
                            {copiedHeaderToken === 'resume_url' ? <Check size={11} /> : <Copy size={11} />}
                            <span>{copiedHeaderToken === 'resume_url' ? 'Copied' : 'Copy'}</span>
                          </button>
                          {!candidate?.resume_url && canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditForm(prev => ({ ...prev, resume_url: '' }));
                                setJustUploadedResume(false);
                              }}
                              className="inline-flex items-center px-2 py-1 rounded-md bg-rose-500/10 border border-solid border-rose-500/30 text-rose-600 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      </div>
                      <span className="text-[10.5px] text-muted">
                        {candidate?.resume_url
                          ? 'Uploaded CV link is locked and cannot be modified.'
                          : 'Click Save Profile Updates to lock this uploaded CV.'}
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                      <input
                        name="resume_url"
                        value={editForm.resume_url || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        placeholder="https://drive.google.com/... or upload"
                        className="crm-saas-input flex-1 min-w-0 box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                      <label
                        className={`crm-saas-btn-secondary border border-solid border-line inline-flex items-center px-3.5 py-2 text-xs whitespace-nowrap select-none ${
                          !canEdit ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                        }`}
                      >
                        {uploadingResume ? 'Uploading...' : 'Upload'}
                        <input
                          type="file"
                          accept=".pdf,.doc,.docx,.rtf,.txt"
                          onChange={handleResumeUpload}
                          className="hidden"
                          disabled={uploadingResume || !canEdit}
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Main Stage & Status Card */}
            <div className="crm-saas-card p-3.5 flex flex-col gap-2.5">
              <div className="flex justify-between items-center">
                <h3 className="m-0 text-sm font-bold text-accent flex items-center gap-1.5">
                  <Briefcase size={16} /> Recruitment Stage &amp; Status
                </h3>
              </div>

              {validationError && (
                <div role="alert" className="px-3 py-2 rounded-lg bg-rose-500/12 border border-solid border-rose-500/35 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-start justify-between gap-2">
                  <span>⚠️ {validationError}</span>
                  <button
                    type="button"
                    onClick={() => setValidationError('')}
                    className="bg-transparent border-0 text-rose-600 cursor-pointer p-0 text-xs font-bold shrink-0"
                    aria-label="Dismiss error"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Current Stage */}
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-muted">Current Stage</label>
                <select
                  name="current_stage"
                  value={editForm.current_stage || 'S02'}
                  onChange={handleInputChange}
                  disabled={!canEdit}
                  className="crm-saas-input w-full box-border px-3 py-2 text-[13px] font-semibold border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {STAGES.map(s => {
                    const currentStageNum = getStageNumber(candidate?.current_stage || 'S02');
                    const stageNum = getStageNumber(s.id);
                    const isNext = stageNum === currentStageNum + 1;
                    const isDemotion = stageNum < currentStageNum;
                    const isJump = stageNum > currentStageNum + 1;

                    const isOptionDisabled = isJump || (isDemotion && !canDecreaseStage);
                    let badge = '';
                    if (isJump) badge = '🚫 (Jump Restricted — +1 Only)';
                    else if (isDemotion && !canDecreaseStage) badge = '🔒 (Decrease Restricted)';
                    else if (isNext) badge = '➜ (Next Stage)';

                    return (
                      <option key={s.id} value={s.id} disabled={isOptionDisabled}>
                        {s.label} {badge}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Candidate Status — Fast 1-Click Quick Status Pills */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-muted">Candidate Status (Quick Select)</label>
                  <span className="text-[10.5px] font-semibold text-accent">
                    {editForm.current_stage || 'S02'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Candidate Status">
                  {resolveStatusOptions(editForm.current_stage || 'S02').map(opt => {
                    const isSelected = (editForm.candidate_status || '') === opt;
                    const lower = opt.toLowerCase();
                    const isNegative = lower.includes('reject') || lower.includes('fail') || lower.includes('drop') || lower.includes('decline') || lower.includes('no show') || lower.includes('discrepancy') || lower.includes('left');
                    const isPositive = lower.includes('select') || lower.includes('clear') || lower.includes('pass') || lower.includes('approv') || lower.includes('confirm') || lower.includes('agree') || lower.includes('shortlist') || lower.includes('accept') || lower.includes('joined') || lower.includes('complet') || lower.includes('verif') || lower.includes('generat');
                    const isNoResponse = lower === 'no response';
                    const isReSchedule = lower === 'reschedule';

                    const activeClasses = isNegative
                      ? 'bg-red-600 text-white border-red-600 shadow-xs'
                      : isPositive
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : isNoResponse
                      ? 'bg-orange-600 text-white border-orange-600 shadow-xs'
                      : isReSchedule
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                      : 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] border-accent shadow-xs';

                    const idleClasses = isNegative
                      ? 'bg-red-50/70 dark:bg-red-500/10 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/25 hover:bg-red-100 dark:hover:bg-red-500/20'
                      : isPositive
                      ? 'bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/25 hover:bg-emerald-100 dark:hover:bg-emerald-500/20'
                      : isNoResponse
                      ? 'bg-orange-50/70 dark:bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-500/25 hover:bg-orange-100 dark:hover:bg-orange-500/20'
                      : isReSchedule
                      ? 'bg-indigo-50/70 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/25 hover:bg-indigo-100 dark:hover:bg-indigo-500/20'
                      : 'bg-surface text-ink border-line hover:bg-raised hover:border-accent/50';

                    return (
                      <button
                        key={opt}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={!canEdit}
                        onClick={() => handleInputChange({ target: { name: 'candidate_status', value: opt, type: 'button' } })}
                        className={`px-2 py-1 rounded-lg border border-solid text-[11.5px] font-semibold leading-tight inline-flex items-center gap-1 transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                          isSelected ? activeClasses : idleClasses
                        }`}
                      >
                        {isSelected && <span className="w-1.5 h-1.5 rounded-full bg-current shrink-0" />}
                        <span>{opt}</span>
                      </button>
                    );
                  })}
                </div>

                {pendingAutoAdvanceTarget && canEdit && (
                  <div className="mt-1 px-3 py-2 rounded-lg border border-solid bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300 text-xs font-medium leading-snug">
                    ➜ Save karne par automatically <strong>{autoAdvanceTargetStageObj?.label || pendingAutoAdvanceTarget}</strong> (Status: <strong>{autoAdvanceTargetStatus}</strong>) mein move hoga.
                  </div>
                )}
              </div>

              {/* Conditional No Response Sub-Status, Callback, Attempt Counter & Remarks */}
              {editForm.candidate_status === 'No Response' && (
                <div className="p-2.5 rounded-xl bg-orange-500/10 border border-solid border-orange-500/25 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs font-bold text-orange-700 dark:text-orange-300 flex items-center gap-1.5">
                      📵 No Response Details
                    </div>
                    <span className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                      Number(editForm.no_response_attempt_count || 0) >= 2
                        ? 'bg-red-500/15 text-red-700 dark:text-red-300 border border-solid border-red-500/30'
                        : 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-solid border-orange-500/30'
                    }`}>
                      Attempt #{Number(editForm.no_response_attempt_count || 0) + 1}
                      {Number(editForm.no_response_attempt_count || 0) >= 2 ? ' • Consider Reject/Drop' : ''}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">Reason / Sub-Status *</label>
                    <div className="flex flex-wrap gap-1">
                      {NO_RESPONSE_SUBSTATUS_OPTIONS.map(opt => {
                        const isPicked = (editForm.no_response_substatus || 'Call Not Picked / Ringing') === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={!canEdit}
                            onClick={() => handleInputChange({ target: { name: 'no_response_substatus', value: opt, type: 'button' } })}
                            className={`px-2 py-0.5 rounded-md border border-solid text-[10.5px] font-semibold leading-snug cursor-pointer transition-colors disabled:opacity-55 disabled:cursor-not-allowed ${
                              isPicked
                                ? 'bg-orange-600 text-white border-orange-600'
                                : 'bg-surface text-ink border-orange-200 dark:border-orange-500/30 hover:bg-orange-500/15'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-col gap-0.5">
                    <label className="text-[11px] font-semibold text-muted">Next Callback Date &amp; Time (IST)</label>
                    <input
                      type="datetime-local"
                      name="no_response_callback_at"
                      value={editForm.no_response_callback_at || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      className="crm-saas-input w-full box-border px-2.5 py-1 text-xs font-semibold border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              )}

              {/* Conditional ReSchedule Details Input */}
              {editForm.candidate_status === 'ReSchedule' && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-solid border-amber-500/25 flex flex-col gap-1.5">
                  <div className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <Calendar size={13} /> 📅 Rescheduled Follow-Up Details (IST)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="flex flex-col gap-0.5">
                      <label className="text-[11px] font-semibold text-muted">Rescheduled Date &amp; Time (IST) *</label>
                      <input
                        type="datetime-local"
                        name="reschedule_date"
                        value={editForm.reschedule_date || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        className="crm-saas-input w-full box-border px-2.5 py-1 text-xs font-semibold border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <label className="text-[11px] font-semibold text-muted">Reschedule Remark</label>
                      <input
                        type="text"
                        name="reschedule_remarks"
                        value={editForm.reschedule_remarks || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        placeholder="e.g. Candidate traveling, requested Friday..."
                        className="crm-saas-input w-full box-border px-2.5 py-1 text-xs border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Planned vs Actual TAT SLA Timeline Widget (Models 1 & 2) */}
              <div className="bg-raised/70 border border-solid border-line rounded-xl p-2.5 flex flex-col gap-1.5">
                <div className="flex justify-between items-center gap-2 flex-wrap">
                  <span className="text-xs font-bold text-muted inline-flex items-center gap-1.5">
                    <Clock size={13} /> Stage TAT SLA &amp; Timeline (IST)
                  </span>
                  <span
                    className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full border border-solid tabular-nums ${
                      timelineData.isOverdue
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25'
                        : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                    }`}
                  >
                    {timelineData.isOverdue ? `⚠️ Delayed (${timelineData.diffLabel})` : `✓ On Track (TAT: ${timelineData.currentTatHours}h)`}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs tabular-nums">
                  <div className="bg-surface px-2.5 py-1.5 rounded-lg border border-solid border-line">
                    <div className="text-muted text-[10.5px] font-semibold leading-tight">Planned Stage Target</div>
                    <div className="font-bold text-ink mt-0.5">{timelineData.plannedTargetStr}</div>
                  </div>
                  {nextStageObj && (
                    <div className="bg-surface px-2.5 py-1.5 rounded-lg border border-solid border-line">
                      <div className="text-muted text-[10.5px] font-semibold leading-tight">Next Stage Target ({nextStageObj.id})</div>
                      <div className="font-bold text-accent mt-0.5">{timelineData.nextStagePlannedStr}</div>
                    </div>
                  )}
                </div>
              </div>

              {/* S03 Details */}
              {editForm.current_stage >= 'S03' && (
                <div className="flex flex-col gap-2.5 border-t border-solid border-line pt-2.5">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-muted">Interviewer Name (S03)</label>
                      {editForm.interviewer_name?.trim() && !isEditingInterviewer && canEdit && (
                        <button
                          type="button"
                          onClick={() => setIsEditingInterviewer(true)}
                          className="text-[11px] font-semibold text-accent hover:underline bg-transparent border-0 p-0 cursor-pointer"
                        >
                          Change
                        </button>
                      )}
                      {isEditingInterviewer && editForm.interviewer_name?.trim() && (
                        <div className="flex items-center gap-2">
                          {defaultPositionInterviewer && editForm.interviewer_name.trim() !== defaultPositionInterviewer && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditForm(prev => ({ ...prev, interviewer_name: defaultPositionInterviewer }));
                                setIsEditingInterviewer(false);
                              }}
                              className="text-[11px] font-semibold text-accent hover:underline bg-transparent border-0 p-0 cursor-pointer"
                            >
                              Reset to Position Default
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setIsEditingInterviewer(false)}
                            className="text-[11px] font-semibold text-muted hover:text-ink bg-transparent border-0 p-0 cursor-pointer"
                          >
                            Done
                          </button>
                        </div>
                      )}
                    </div>

                    {editForm.interviewer_name?.trim() && !isEditingInterviewer ? (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-raised/70 border border-solid border-line text-[13px] text-ink">
                        <span className="font-semibold truncate">👤 {editForm.interviewer_name}</span>
                        <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-accent/10 text-accent shrink-0">
                          {defaultPositionInterviewer && editForm.interviewer_name.trim() === defaultPositionInterviewer
                            ? 'From Position'
                            : 'Assigned'}
                        </span>
                      </div>
                    ) : Array.isArray(teamMembers) && teamMembers.length > 0 ? (
                      <SearchableEmployeeSelect
                        employees={teamMembers}
                        selectedEmail={editForm.interviewer_name || ''}
                        onSelect={(emp) => {
                          setEditForm(prev => ({ ...prev, interviewer_name: emp ? (emp.emp_name || emp.name || emp.email) : '' }));
                          if (emp) setIsEditingInterviewer(false);
                        }}
                        placeholder="Search interviewer..."
                      />
                    ) : (
                      <input
                        name="interviewer_name"
                        value={editForm.interviewer_name || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        placeholder="Enter interviewer name..."
                        className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-muted">
                        Interview Rating (1 - 5) <span className="text-rose-500" title="Rating or Feedback required to advance from S03">*</span>
                      </label>
                      {(() => {
                        const currentRating = Math.round(Number(editForm.interview_rating || 0));
                        const ratingMeta = INTERVIEW_RATING_SCALE[currentRating] || null;
                        return (
                          <div
                            className="flex items-center gap-0.5 h-[34px] px-2 rounded-lg bg-canvas border border-solid transition-colors"
                            style={{
                              borderColor: ratingMeta ? ratingMeta.border : undefined,
                              backgroundColor: ratingMeta ? ratingMeta.bg : undefined
                            }}
                          >
                            {[1, 2, 3, 4, 5].map(star => {
                              const filled = currentRating >= star;
                              const activeFill = ratingMeta ? ratingMeta.fill : '#f59e0b';
                              const activeStroke = ratingMeta ? ratingMeta.stroke : '#d97706';
                              return (
                                <button
                                  key={star}
                                  type="button"
                                  disabled={!canEdit}
                                  onClick={() => setEditForm(prev => ({
                                    ...prev,
                                    interview_rating: Number(prev.interview_rating || 0) === star ? '' : String(star)
                                  }))}
                                  title={`Rate ${star} / 5 (${INTERVIEW_RATING_SCALE[star].label})`}
                                  aria-label={`Rate ${star} out of 5 (${INTERVIEW_RATING_SCALE[star].label})`}
                                  className="p-0.5 bg-transparent border-0 cursor-pointer disabled:cursor-not-allowed inline-flex items-center justify-center transition-transform hover:scale-110"
                                >
                                  <Star
                                    size={18}
                                    fill={filled ? activeFill : 'none'}
                                    stroke={filled ? activeStroke : '#94a3b8'}
                                    color={filled ? activeStroke : '#94a3b8'}
                                    style={{
                                      fill: filled ? activeFill : 'none',
                                      stroke: filled ? activeStroke : '#94a3b8',
                                      color: filled ? activeStroke : '#94a3b8'
                                    }}
                                  />
                                </button>
                              );
                            })}
                            <span
                              className="ml-auto text-[11px] font-bold tabular-nums whitespace-nowrap"
                              style={{ color: ratingMeta ? ratingMeta.text : undefined }}
                            >
                              {ratingMeta ? `${currentRating}/5 · ${ratingMeta.label}` : '—'}
                            </span>
                          </div>
                        );
                      })()}
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-muted">Evaluation Outcome</label>
                      <select
                        name="recommendation"
                        value={editForm.recommendation || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        className="crm-saas-input w-full h-[34px] box-border px-2.5 py-1 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <option value="">Select Decision...</option>
                        <option value="Strong Hire">🟢 Strong Hire (Top Match)</option>
                        <option value="Hire">🟢 Hire (Recommended)</option>
                        <option value="Hold">🟡 On Hold / Second Review</option>
                        <option value="Reject">🔴 Reject</option>
                      </select>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                      <ClipboardList size={14} /> Interview Feedback (S03) <span className="text-rose-500" title="Rating or Feedback required to advance from S03">*</span>
                    </label>
                    <textarea
                      name="interview_feedback"
                      value={editForm.interview_feedback || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      rows={2}
                      placeholder="Log interview comments, strengths, weaknesses..."
                      className="crm-saas-input w-full box-border px-2.5 py-1.5 text-[13px] border border-solid border-line focus:border-accent resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              )}

              {/* S04 Details */}
              {editForm.current_stage >= 'S04' && (
                <div className="flex flex-col gap-3 border-t border-solid border-line pt-3.5">
                  <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                    <FileText size={14} /> Test &amp; Skill Evaluation (S04)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-muted">Test Marks / %</label>
                      <input
                        name="technical_score"
                        value={editForm.technical_score || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        placeholder="e.g. 85% or 45/50"
                        className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-[11px] font-medium text-muted">Remarks / Test Status</label>
                      <input
                        name="test_results"
                        value={editForm.test_results || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        placeholder="e.g. Test Passed / Machine Test Done"
                        className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* S05 Details */}
              {editForm.current_stage >= 'S05' && (
                <div className="flex flex-col gap-1 border-t border-solid border-line pt-3.5">
                  <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                    <ShieldCheck size={14} /> S05 — Final Confirmation / Approval
                  </label>
                  <select
                    name="ed_approval_status"
                    value={editForm.ed_approval_status || 'Pending'}
                    onChange={handleInputChange}
                    disabled={!canEdit}
                    className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <option value="Pending">Final Confirmation Pending</option>
                    <option value="Approved">Approved &amp; Confirmed</option>
                    <option value="Rejected">Rejected</option>
                  </select>
                </div>
              )}

              {/* S06 Details */}
              {editForm.current_stage >= 'S06' && (
                <div className="flex flex-col gap-3.5 border-t border-solid border-line pt-3.5">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                      <DollarSign size={14} /> Salary Negotiation (S06)
                    </label>
                    <textarea
                      name="salary_negotiation_details"
                      value={editForm.salary_negotiation_details || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      rows={2}
                      placeholder="Offered salary, perks, notice period discussion..."
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted">Actual Negotiated Salary (₹/month)</label>
                    <input
                      name="actual_salary"
                      value={editForm.actual_salary || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      type="number"
                      placeholder="Enter actual negotiated salary..."
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              )}

              {/* S07 Details */}
              {editForm.current_stage >= 'S07' && (
                <div className="flex items-center gap-2 border-t border-solid border-line pt-3.5">
                  <input
                    type="checkbox"
                    id="formal_structure_approved"
                    name="formal_structure_approved"
                    checked={editForm.formal_structure_approved || false}
                    onChange={handleInputChange}
                    disabled={!canEdit}
                    className="w-4 h-4 border border-solid border-line rounded accent-accent cursor-pointer disabled:cursor-not-allowed"
                  />
                  <label
                    htmlFor="formal_structure_approved"
                    className={`text-[13px] font-semibold text-ink ${!canEdit ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
                  >
                    Formal Structure Approved for Shortlist (S07)
                  </label>
                </div>
              )}

              {/* S08 Details */}
              {editForm.current_stage >= 'S08' && (
                <div className="flex flex-col gap-3.5 border-t border-solid border-line pt-3.5 w-full">
                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                      <Mail size={14} /> LOI / Offer Letter Status (S08)
                    </label>
                    <select
                      name="loi_status"
                      value={editForm.loi_status || 'Not Offered'}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <option value="Not Offered">LOI Not Offered</option>
                      <option value="Sent">LOI Sent to Candidate</option>
                      <option value="Accepted">LOI Accepted</option>
                      <option value="Declined">LOI Declined</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                      <Calendar size={14} /> Expected Joining Date (S08)
                    </label>
                    <input
                      type="date"
                      name="joining_date"
                      value={editForm.joining_date || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              )}

              {/* S09 Details */}
              {editForm.current_stage >= 'S09' && (
                <div className="flex flex-col gap-3.5 border-t border-solid border-line pt-3.5 w-full">
                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                      <Calendar size={14} /> Actual Joined Date (S09)
                    </label>
                    <input
                      type="date"
                      name="actual_joining_date"
                      value={editForm.actual_joining_date || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted flex items-center gap-1.5">
                      <CheckCircle2 size={14} /> Joining Details &amp; Formalities (S09)
                    </label>
                    <textarea
                      name="joining_details"
                      value={editForm.joining_details || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      rows={2}
                      placeholder="Document checklist, induction status..."
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              )}

              {/* S10 Details - Document Collection */}
              {getStageNumber(editForm.current_stage) >= 10 && (
                <div className="flex flex-col gap-3.5 border-t border-solid border-line pt-3.5 w-full">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-ink flex items-center gap-1.5">
                      📁 S10 — Document Collection Checklist
                    </label>
                    <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-orange-500/15 text-orange-700 dark:text-orange-300 border border-solid border-orange-500/25 tabular-nums">
                      {Object.values(editForm.doc_checklist || {}).filter(Boolean).length} / 8 Collected
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-raised/70 p-3 rounded-xl border border-solid border-line">
                    {[
                      { id: 'aadhar', label: 'Aadhar Card (UIDAI)' },
                      { id: 'pan', label: 'PAN Card' },
                      { id: 'relieving', label: 'Relieving / Exp Letter' },
                      { id: 'salary_slips', label: 'Last 3 Mo Salary Slips' },
                      { id: 'educational', label: 'Marksheets / Degrees' },
                      { id: 'bank', label: 'Bank Passbook / Cheque' },
                      { id: 'photos', label: 'Passport Photos (4)' },
                      { id: 'medical', label: 'Medical Fitness Cert' }
                    ].map(doc => (
                      <label
                        key={doc.id}
                        className={`flex items-center gap-2 text-xs text-ink ${canEdit ? 'cursor-pointer' : 'cursor-default opacity-75'}`}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(editForm.doc_checklist?.[doc.id])}
                          disabled={!canEdit}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEditForm(prev => ({
                              ...prev,
                              doc_checklist: { ...(prev.doc_checklist || {}), [doc.id]: checked }
                            }));
                          }}
                          className="w-3.5 h-3.5 border border-solid border-line rounded accent-accent shrink-0"
                        />
                        <span>{doc.label}</span>
                      </label>
                    ))}
                  </div>

                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted">Verification Status (S10)</label>
                    <select
                      name="doc_collection_status"
                      value={editForm.doc_collection_status || 'Pending Documents'}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <option value="Pending Documents">Pending Documents</option>
                      <option value="Documents Submitted">Documents Submitted</option>
                      <option value="KYC &amp; Verification Completed">KYC &amp; Verification Completed</option>
                      <option value="Discrepancy Found">Discrepancy Found</option>
                      <option value="Hold">Hold</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted">Document Remarks &amp; Notes</label>
                    <textarea
                      name="doc_remarks"
                      value={editForm.doc_remarks || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      rows={2}
                      placeholder="Missing documents, verification notes, or pending items..."
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              )}

              {/* S11 Details - Employee ID & Final Mapping */}
              {getStageNumber(editForm.current_stage) >= 11 && (
                <div className="flex flex-col gap-3.5 border-t border-solid border-line pt-3.5 w-full">
                  <label className="text-xs font-bold text-ink flex items-center gap-1.5">
                    🆔 S11 — Employee ID &amp; Final Mapping
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-muted">Official Employee ID *</label>
                      <input
                        name="employee_id"
                        value={editForm.employee_id || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        placeholder="e.g. 50761 or EMP-010"
                        className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent font-bold text-indigo-700 dark:text-indigo-300 tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-muted">Biometric Device / Punch ID</label>
                      <input
                        name="biometric_id"
                        value={editForm.biometric_id || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        placeholder="e.g. BIO-50761"
                        className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-muted">Reporting Manager / HOD</label>
                      <input
                        name="reporting_manager"
                        value={editForm.reporting_manager || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        placeholder="e.g. Rajesh Sharma"
                        className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-muted">Assigned Branch / Location</label>
                      <input
                        name="assigned_branch"
                        value={editForm.assigned_branch || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        placeholder="e.g. TNT00002-B0002 Raian"
                        className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted">Official Company Email</label>
                    <input
                      name="official_email"
                      type="email"
                      value={editForm.official_email || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      placeholder="e.g. employee@newswangroup.com"
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              )}

              {/* S12 Details - Employee Working Rating */}
              {getStageNumber(editForm.current_stage) >= 12 && (
                <div className="flex flex-col gap-3.5 border-t border-solid border-line pt-3.5 w-full">
                  <label className="text-xs font-bold text-ink flex items-center gap-1.5">
                    ⭐ S12 — Employee Working Rating &amp; Probation Evaluation
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-muted">⭐ Working Rating (1 - 5 Stars)</label>
                      <select
                        name="working_rating"
                        value={editForm.working_rating || ''}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <option value="">Select Star Rating...</option>
                        <option value="5">⭐⭐⭐⭐⭐ 5.0 (Outstanding)</option>
                        <option value="4.5">⭐⭐⭐⭐½ 4.5 (Very Strong)</option>
                        <option value="4">⭐⭐⭐⭐ 4.0 (Good / Confirmed)</option>
                        <option value="3.5">⭐⭐⭐½ 3.5 (Above Average)</option>
                        <option value="3">⭐⭐⭐ 3.0 (Satisfactory / Meets Expectations)</option>
                        <option value="2">⭐⭐ 2.0 (Needs Improvement)</option>
                        <option value="1">⭐ 1.0 (Unsatisfactory / Early Exit)</option>
                      </select>
                    </div>

                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-muted">Review Milestone</label>
                      <select
                        name="review_period"
                        value={editForm.review_period || '30-Day Review'}
                        onChange={handleInputChange}
                        disabled={!canEdit}
                        className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        <option value="30-Day Review">30-Day Review</option>
                        <option value="60-Day Review">60-Day Review</option>
                        <option value="90-Day Review (Final Confirmation)">90-Day Review (Final Confirmation)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted">Probation Decision</label>
                    <select
                      name="probation_status"
                      value={editForm.probation_status || 'Under Probation'}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                    >
                      <option value="Under Probation">Under Probation</option>
                      <option value="Confirmed (Good)">Confirmed (Good / Permanent)</option>
                      <option value="Average (Needs Monitoring)">Average (Needs Monitoring)</option>
                      <option value="Probation Extended">Probation Extended (30 Days)</option>
                      <option value="Early Left / Resigned">Early Left / Resigned</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1 w-full">
                    <label className="text-xs font-semibold text-muted">HOD Working Review &amp; Feedback</label>
                    <textarea
                      name="hod_working_remarks"
                      value={editForm.hod_working_remarks || ''}
                      onChange={handleInputChange}
                      disabled={!canEdit}
                      rows={2}
                      placeholder="Work performance, punctuality, machine skill, team collaboration..."
                      className="crm-saas-input w-full box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent resize-y disabled:opacity-60 disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Read-only notice (Save button lives in sticky modal footer to avoid duplicate button) */}
            {!canEdit && (
              <div className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-raised border border-solid border-line text-muted text-[13px] font-semibold w-full box-border">
                🔒 Read-Only (Stage View Access Only)
              </div>
            )}
          </div>

          {/* COLUMN 2: Stage History & Activity Log + Bottom Note Input (Right) */}
          <div className="crm-saas-card flex flex-col overflow-hidden min-h-0 h-full">
            {/* Column 2 Header */}
            <div className="px-3 py-2 border-b border-solid border-line bg-raised/70 flex flex-col gap-1.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="m-0 text-sm font-bold text-ink flex items-center gap-1.5">
                    <History size={15} className="text-accent" /> Stage History &amp; Activity Log
                  </h3>
                  <span className="text-[11px] text-muted">
                    Chronological trail &amp; remarks (Strict IST)
                  </span>
                </div>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-accent text-white tabular-nums shrink-0">
                  {filteredTimelineEntries.length} Events
                </span>
              </div>
              <div className="flex items-center gap-1">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'stage', label: 'Stage & Status' },
                  { id: 'notes', label: 'Notes' }
                ].map(tab => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setHistoryFilter(tab.id)}
                    className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border border-solid cursor-pointer transition-colors ${
                      historyFilter === tab.id
                        ? 'bg-accent text-white border-accent'
                        : 'bg-surface text-muted border-line hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Column 2 Scrollable Timeline Content */}
            <div className="flex-1 overflow-y-auto p-2.5 flex flex-col gap-2 min-h-0">
              {filteredTimelineEntries.length === 0 ? (
                <div className="text-center py-6 px-4 text-muted text-[13px]">
                  <History size={28} className="opacity-30 mx-auto mb-2" />
                  <p className="m-0 italic">No matching stage movements or notes.</p>
                </div>
              ) : (
                filteredTimelineEntries.map((entry, idx) => (
                  <div
                    key={entry.id || idx}
                    className="p-2.5 bg-raised/50 rounded-lg border border-solid border-line flex flex-col gap-1"
                  >
                    <div className="flex justify-between items-center flex-wrap gap-1">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded-md ${entry.badgeClass}`}>
                          {entry.actionType}
                        </span>
                        {entry.stage && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-surface border border-solid border-line text-muted">
                            {entry.stage}
                          </span>
                        )}
                      </div>
                      <span className="text-[10.5px] text-muted inline-flex items-center gap-1 tabular-nums">
                        <Clock size={10} /> {formatIST(entry.timestamp)}
                      </span>
                    </div>

                    <p className="m-0 text-[12.5px] text-ink leading-snug whitespace-pre-wrap break-words">
                      {entry.details}
                    </p>

                    <div className="flex justify-end text-[10.5px] text-muted">
                      <span>By: <strong className="text-ink">{entry.actor}</strong></span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Column 2 Pinned Footer: Note Box & Add Note Button */}
            <div className="px-3 py-2 border-t border-solid border-line bg-raised/70 shrink-0">
              <form onSubmit={handleAddNote} className="flex gap-2">
                <input
                  type="text"
                  value={newNote}
                  onChange={e => setNewNote(e.target.value)}
                  disabled={!canEdit}
                  placeholder={canEdit ? "Write candidate remark / note..." : "Read-only access"}
                  className="crm-saas-input flex-1 box-border px-3 py-2 text-[13px] border border-solid border-line focus:border-accent disabled:opacity-60 disabled:cursor-not-allowed"
                />
                <button
                  type="submit"
                  disabled={!canEdit || !newNote.trim()}
                  className="crm-saas-btn-primary border-0 px-3.5 py-2 text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed shrink-0"
                >
                  <Send size={13} />
                  <span>Add Note</span>
                </button>
              </form>
            </div>
          </div>
        </div>

        {/* Modal Pinned Sticky Footer */}
        <div className="px-3 md:px-4 py-2 border-t border-solid border-line bg-surface flex justify-between items-center shrink-0 gap-2 md:gap-4 flex-wrap">
          <div className="text-[13px] text-muted flex items-center gap-2">
            <span>Current Stage: <strong className="text-ink">{candidate?.current_stage || 'S02'}</strong></span>
            <span className="opacity-50">•</span>
            <span>Status: <strong className="text-accent">{candidate?.candidate_status || 'Pending'}</strong></span>
          </div>
          {confirmDiscardOpen ? (
            <div className="flex gap-2 items-center flex-wrap">
              <span className="text-xs font-semibold text-amber-700 dark:text-amber-300">Discard unsaved changes?</span>
              <button
                type="button"
                onClick={() => setConfirmDiscardOpen(false)}
                className="crm-saas-btn-secondary border border-solid border-line px-3 py-1.5 text-xs cursor-pointer"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={() => { setConfirmDiscardOpen(false); onClose(); }}
                className="border-0 rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Discard
              </button>
            </div>
          ) : (
            <div className="flex gap-3 items-center">
              <button
                type="button"
                onClick={handleRequestClose}
                className="crm-saas-btn-secondary border border-solid border-line px-4 py-2 text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={isSaving}
                  className="crm-saas-btn-primary border-0 px-5 py-2 text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  {isSaving ? <Loader2 size={16} className="animate-spin" /> : saveButtonLabel}
                </button>
              )}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
