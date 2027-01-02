'use client';

import React, { memo, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, Building, Building2, Calendar, Camera, Check, CheckCircle2,
  CheckSquare, ChevronRight, Clock, Compass, FileText, Home, Layers, Lock, LogIn,
  LogOut, Mail, MapPin, MessageSquare, Mic, MicOff, Navigation, PenTool, Phone, Play,
  Plus, RefreshCw, Search, ShieldCheck, Trash2, User, UserPlus, Wifi, WifiOff, X, Zap,
} from 'lucide-react';
import styles from './FieldExecutiveConsole.module.css';
import SearchableProductSelect from '@/components/common/SearchableProductSelect';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { expandCompanyAliases, matchesCompanyToken } from '@/utils/branchAccess';
import { END_CUSTOMER_COMPANIES, endCustomerDealerCompany, normalizeEndCustomerCompany, partyCode } from '@/utils/endCustomerTransfer';
import { getPartyList } from '@/app/actions/partyMaster';
import { getTenantProducts } from '@/app/actions/tenantProducts';
import SearchablePartySelect from '@/components/common/SearchablePartySelect';
import { getLocationMasterHierarchyCentral } from '@/app/actions/centralLocationMaster';
import LocationNameSelect from '@/components/SalesTargets/LocationNameSelect';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';

const IST_TIME_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const IST_SHORT_DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const IST_DATE_TIME_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

const MODE_ICON_MAP = {
  PHYSICAL_VISIT: Navigation,
  TELEPHONIC_CALL: Phone,
  WHATSAPP_CHAT: MessageSquare,
  EMAIL_QUOTE: Mail,
};

/**
 * Formats executive + company identity without duplicating identical labels (e.g. "SuPuja Creations · SuPuja Creations").
 */
export function formatConsoleIdentity(userName = '', company = '', userEmail = '') {
  const cleanUser = String(userName || '').trim();
  const cleanCompany = String(company || '').trim();
  const cleanEmail = String(userEmail || '').trim();

  const parts = [];
  if (cleanUser) parts.push(cleanUser);
  if (cleanCompany && cleanCompany.toLowerCase() !== cleanUser.toLowerCase()) {
    parts.push(cleanCompany);
  }
  if (parts.length <= 1 && cleanEmail && cleanEmail.toLowerCase() !== cleanUser.toLowerCase()) {
    parts.push(cleanEmail);
  }
  return parts.join(' · ') || 'Field Executive Workspace';
}

export function getTaskInstructions(task) {
  if (!task || typeof task !== 'object') return '';
  const raw =
    task.taskDescription ||
    task.form_details?.description ||
    task.form_details?.issue_description ||
    task.description ||
    '';
  return String(raw || '').trim();
}

export function getTaskStageInfo(task) {
  if (!task || typeof task !== 'object') return null;
  const rawValue =
    task.taskStage ||
    task.form_details?.task_stage ||
    task.form_details?.lead_status ||
    task.form_details?.lead_status_at_assign ||
    '';
  const cleanValue = String(rawValue || '').trim();
  if (!cleanValue) return null;
  const label = String(
    task.taskStageLabel ||
    task.form_details?.task_stage_label ||
    (task.form_details?.lead_status || task.form_details?.lead_status_at_assign ? 'Lead Status' : 'Stage')
  ).trim();
  return {
    label,
    rawValue: cleanValue,
    displayValue: formatReadableStage(cleanValue) || cleanValue,
  };
}

function TaskStageBadge({ info }) {
  if (!info || !info.displayValue) return null;
  return (
    <div className="mt-1.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-sky-500/10 border border-solid border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11.5px] font-semibold max-w-full flex-wrap">
      <span>{info.label}:</span>
      <strong className="text-sky-700 dark:text-sky-300">{info.displayValue}</strong>
    </div>
  );
}

function TaskInstructionsBox({ text, compact = false }) {
  const clean = String(text || '').trim();
  if (!clean) return null;
  return (
    <div
      className={`${compact ? 'mt-1.5 px-2 py-1.5 text-[11.5px]' : 'mt-2 px-2.5 py-2 text-xs'} rounded-[7px] bg-amber-500/10 border border-solid border-amber-500/25 text-amber-800 dark:text-amber-300 leading-snug whitespace-pre-wrap flex items-start gap-1.5`}
    >
      <FileText size={compact ? 12 : 13} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
      <div className="min-w-0">
        <strong className="font-bold text-amber-800 dark:text-amber-300">Instructions: </strong>
        <span>{clean}</span>
      </div>
    </div>
  );
}

export function formatVisitTimeIST(value) {
  if (!value) return '--:--';
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? IST_TIME_FMT.format(d).toUpperCase() : '--:--';
}

export function formatVisitDateIST(value = new Date()) {
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? IST_SHORT_DATE_FMT.format(d) : '';
}

export function formatVisitDateTimeIST(value) {
  if (!value) return 'Schedule pending';
  const d = new Date(value);
  return Number.isFinite(d.getTime()) ? `${IST_DATE_TIME_FMT.format(d).toUpperCase()} IST` : 'Schedule pending';
}

/**
 * Computes an IST datetime-local string offset by N days at 11:00 AM IST cleanly regardless of host server timezone.
 */
export function buildISTFollowupPreset(daysAhead) {
  const targetMs = Date.now() + Number(daysAhead || 0) * 86400000;
  const datePart = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(targetMs));
  return `${datePart}T11:00`;
}

/**
 * Formats serialized CRM stage codes (e.g. "1;01>New Stage>New Lead") into readable pills without mutating raw DB stage values.
 */
export function formatReadableStage(stage) {
  const raw = String(stage || '').trim();
  if (!raw) return '';
  const cleaned = raw.replace(/^\d+;\d+>/, '');
  return cleaned.includes('>') ? cleaned.split('>').map(s => s.trim()).filter(Boolean).join(' · ') : cleaned;
}

export const ConsoleHeader = memo(function ConsoleHeader({
  userName,
  company,
  userEmail,
  networkOnline,
  pendingQueueCount,
  isSyncing,
  onSyncQueue,
  mainView,
  onViewChange,
  tasksCount,
  completedCount,
  isBusy,
  onRefreshAll,
  isActiveVisit,
  allowedViews = null,
}) {
  const identityLine = formatConsoleIdentity(userName, company, userEmail);
  const navItems = [
    ['HOME', Home, 'Home', null],
    ['ASSIGNED_TASKS', Calendar, 'Assigned Tasks', tasksCount],
    ['CHECK_IN', Navigation, 'Walk-In / Check-In', null],
    ['COMPLETED_VISITS', CheckCircle2, 'Completed Visits', completedCount],
  ].filter(([id]) => !Array.isArray(allowedViews) || allowedViews.includes(id));

  return (
    <header className={styles.header}>
      <div className={styles.headerTop}>
        <div className={styles.identityGroup}>
          <span className={styles.identityIcon}>
            <Navigation size={19} aria-hidden="true" />
          </span>
          <div className={styles.identityMeta}>
            <h1>Field Executive Console</h1>
            <p title={identityLine}>{identityLine}</p>
          </div>
        </div>

        <div className={styles.statusControls}>
          {pendingQueueCount > 0 && (
            <button type="button" className={styles.queueButton} disabled={isSyncing} onClick={onSyncQueue}>
              <RefreshCw size={12} className={isSyncing ? styles.spinning : undefined} aria-hidden="true" />
              {pendingQueueCount} Pending Sync
            </button>
          )}
          <span className={styles.networkBadge} data-online={networkOnline ? 'true' : 'false'}>
            {networkOnline ? <Wifi size={13} aria-hidden="true" /> : <WifiOff size={13} aria-hidden="true" />}
            {networkOnline ? 'Online' : 'Offline'}
          </span>
        </div>
      </div>

      {!isActiveVisit && (
        <div className={styles.headerNav}>
          <nav aria-label="Field Executive Views" className={styles.viewTabs}>
            {navItems.map(([id, Icon, label, count]) => (
              <button
                key={id}
                type="button"
                aria-current={mainView === id ? 'page' : undefined}
                onClick={() => onViewChange(id)}
              >
                <Icon size={14} aria-hidden="true" />
                <span>{label}</span>
                {count != null && <span className={styles.tabCount}>{count}</span>}
              </button>
            ))}
          </nav>

          <div className={styles.dateTools}>
            <span className={styles.dateChip}>
              <Calendar size={13} aria-hidden="true" />
              <span>{formatVisitDateIST()}</span>
              <span className={styles.istTag}>IST</span>
            </span>
            <button
              type="button"
              className={styles.iconButton}
              onClick={onRefreshAll}
              disabled={isBusy}
              aria-label="Refresh tasks, visits and attendance"
              title="Refresh tasks, visits and attendance"
            >
              <RefreshCw size={14} className={isBusy ? styles.spinning : undefined} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </header>
  );
});

export const AttendancePolicyBanner = memo(function AttendancePolicyBanner({ attendanceStatus, onPunchInClick, isPunching = false }) {
  if (!attendanceStatus?.checked) return null;

  if (attendanceStatus.isPunchedOut) {
    return (
      <section aria-label="Shift completed notice" className={styles.noticeBanner} data-tone="danger">
        <div className={styles.noticeContent}>
          <span className={styles.noticeIcon}>
            <Lock size={18} aria-hidden="true" />
          </span>
          <div className={styles.noticeText}>
            <strong>Shift ended for today ({formatVisitTimeIST(attendanceStatus.outTime)})</strong>
            <p>You have punched out for today. New client visit check-ins are locked until your next shift.</p>
          </div>
        </div>
      </section>
    );
  }

  if (!attendanceStatus.isPunchedIn) {
    return (
      <section aria-label="Attendance policy notice" className={styles.noticeBanner} data-tone="warning">
        <div className={styles.noticeContent}>
          <span className={styles.noticeIcon}>
            <AlertTriangle size={18} aria-hidden="true" />
          </span>
          <div className={styles.noticeText}>
            <strong>Attendance punch-in required before check-in</strong>
            <p>Mark today&apos;s Smart Attendance punch-in to unlock client visit check-ins and GPS reporting.</p>
          </div>
        </div>
        <button type="button" className={styles.noticeCta} onClick={onPunchInClick} disabled={isPunching}>
          {isPunching ? <RefreshCw size={14} className={styles.spinning} aria-hidden="true" /> : <Clock size={14} aria-hidden="true" />}
          {isPunching ? 'Punching In...' : 'Punch In Attendance'}
        </button>
      </section>
    );
  }

  return null;
});

const PRIORITY_BADGE_MAP = {
  CRITICAL: { tone: 'danger', label: '🔴 CRITICAL' },
  URGENT: { tone: 'urgent', label: '🟠 URGENT' },
  HIGH: { tone: 'warning', label: '🟡 HIGH' },
  MEDIUM: { tone: 'accent', label: '🔵 MEDIUM' },
  LOW: { tone: 'healthy', label: '🟢 LOW' },
};

const visitCurrency = new Intl.NumberFormat('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2,
});

function VisitSummaryCard({ title, metrics }) {
  return (
    <section className={`${styles.sectionCard} crm-saas-card`} aria-label={title}>
      <div className={styles.sectionHeader}>
        <span className={styles.sectionTitle}>{title}</span>
        <span className="text-[11px] text-muted">Today · IST</span>
      </div>
      <div className={styles.kpiGrid3}>
        {metrics.map(([label, value, tone = 'indigo', icon = null]) => (
          <ExecutiveKpiCard
            key={label}
            label={label}
            value={value}
            tone={tone}
            icon={icon}
            compact
            className="min-w-0 [&>div:nth-child(2)]:text-[15px] [&>div:nth-child(2)]:break-words"
          />
        ))}
      </div>
    </section>
  );
}

export const ConsoleHomeCockpitView = memo(function ConsoleHomeCockpitView({
  userName = 'Field Executive',
  company = 'New Swan Multitech Limited',
  attendanceStatus,
  liveDutyDuration = '00 s',
  onPunchInClick,
  onPunchOutClick,
  isPunching = false,
  punchFeedback = null,
  onDismissPunchFeedback = null,
  onOpenCheckInModal,
  activeFieldVisit,
  onResumeActiveVisit,
  tasks = [],
  todayCompletedCount = 0,
  completedVisits = [],
  currentUserId,
  onNavigateToView,
}) {
  const todayISTStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const summary = useMemo(() => {
    const start = Date.parse(`${todayISTStr}T00:00:00+05:30`);
    const totals = { placed: 0, value: 0, collected: 0, complaints: 0, done: 0, incomplete: 0 };
    for (const visit of completedVisits) {
      if (!visit || !currentUserId || visit.field_user_id !== currentUserId || visit.company !== company) continue;
      const time = Date.parse(visit.created_at);
      if (!(time >= start && time < start + 86400000)) continue;
      const data = visit.form_data;
      // Material receipts share the order pipeline and may carry the default order outcome.
      if (visit.pipeline_type === 'ORDER_DELIVERY' && data?.visit_type === 'Order Taking' &&
          data.order_followup_outcome === 'ORDER_PLACED') {
        totals.placed++;
        totals.value += Number(visit.order_value) || 0;
        totals.collected += Number(visit.payment_collected) || 0;
      } else if (visit.pipeline_type === 'COMPLAINT_SERVICE') {
        totals.complaints++;
        if (visit.outcome_status === 'WORK_DONE') totals.done++;
        if (visit.outcome_status === 'WORK_INCOMPLETE') totals.incomplete++;
      }
    }
    return totals;
  }, [completedVisits, company, currentUserId, todayISTStr]);

  const pendingTodayCount = tasks.filter((t) => {
    if (t.status === 'COMPLETED') return false;
    if (!t.scheduled_start_time) return false;
    const taskDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(t.scheduled_start_time));
    return taskDate === todayISTStr;
  }).length;

  const inProgressCount = tasks.filter((t) => t.status === 'IN_PROGRESS').length;

  const overdueCount = tasks.filter((t) => {
    if (t.status === 'COMPLETED') return false;
    if (!t.scheduled_start_time) return false;
    const taskDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(t.scheduled_start_time));
    return taskDate < todayISTStr;
  }).length;

  const totalTasks = tasks.length + todayCompletedCount;
  const completionPct = totalTasks > 0 ? Math.round((todayCompletedCount / totalTasks) * 100) : 0;

  const isCheckingStatus = Boolean(!attendanceStatus?.checked && attendanceStatus?.loading);
  const isPunchedIn = Boolean(attendanceStatus?.isPunchedIn && !attendanceStatus?.isPunchedOut);
  const isPunchedOut = Boolean(attendanceStatus?.isPunchedOut);
  const inTimeStr = attendanceStatus?.inTime ? formatVisitTimeIST(attendanceStatus.inTime) : '--:--';
  const outTimeStr = attendanceStatus?.outTime ? formatVisitTimeIST(attendanceStatus.outTime) : '--:--';

  const cleanCompanyName = String(company || '').trim() || 'New Swan Multitech Limited';
  const logoInitial = cleanCompanyName.split(' ').map(w => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase() || 'NS';

  return (
    <div className={styles.homeCockpit}>
      {/* 1. Punch In / Duty Hero Card */}
      <section className={styles.punchHeroCard} aria-label="Executive Punch Status">
        <div className={styles.punchHeroTop}>
          <div>
            <div className={styles.punchHeroTitle}>Hi! {cleanCompanyName}</div>
            <div className={styles.punchHeroSub}>
              {isCheckingStatus
                ? 'Checking attendance...'
                : isPunchedIn
                  ? 'You are punched In!'
                  : (isPunchedOut ? 'You are punched Out!' : 'Off Duty')}
            </div>
          </div>
          <div className={styles.companyLogoBadge} title={cleanCompanyName}>
            {logoInitial}
          </div>
        </div>

        <div className={styles.punchPillBar}>
          <div className={styles.punchTimeSegment}>
            {isCheckingStatus ? (
              <>
                <Clock size={15} color="#64748b" aria-hidden="true" />
                <span>Syncing attendance status...</span>
              </>
            ) : isPunchedIn ? (
              <>
                <LogIn size={15} color="#16a34a" aria-hidden="true" />
                <span>In <strong>{inTimeStr}</strong></span>
              </>
            ) : isPunchedOut ? (
              <>
                <LogOut size={15} color="#dc2626" aria-hidden="true" />
                <span>Out <strong>{outTimeStr}</strong></span>
              </>
            ) : (
              <>
                <LogOut size={15} color="#64748b" aria-hidden="true" />
                <span>Off Duty</span>
              </>
            )}
          </div>

          {(isPunchedIn || (isPunchedOut && liveDutyDuration && liveDutyDuration !== '00 s')) && (
            <div className={styles.durationPillSegment}>
              <span className={styles.durationPillLabel}>{isPunchedIn ? 'Duration' : 'Logged'}</span>
              <strong className={styles.durationPillValue}>{liveDutyDuration}</strong>
            </div>
          )}

          {isCheckingStatus ? (
            <button
              type="button"
              className={styles.punchActionBtn}
              data-type="in"
              disabled
              title="Checking attendance status"
            >
              <RefreshCw size={13} className={styles.spinning} aria-hidden="true" />
              Checking...
            </button>
          ) : isPunchedIn ? (
            <button
              type="button"
              className={styles.punchActionBtn}
              data-type="out"
              onClick={onPunchOutClick}
              disabled={isPunching}
              title="Punch Out"
            >
              {isPunching && <RefreshCw size={13} className={styles.spinning} aria-hidden="true" />}
              {isPunching ? 'Punching Out...' : 'Punch Out'}
            </button>
          ) : (
            <button
              type="button"
              className={styles.punchActionBtn}
              data-type="in"
              onClick={onPunchInClick}
              disabled={isPunching}
              title={isPunchedOut ? 'Resume Duty (Punch In Again)' : 'Punch In'}
            >
              {isPunching && <RefreshCw size={13} className={styles.spinning} aria-hidden="true" />}
              {isPunching ? 'Punching In...' : 'Punch In'}
            </button>
          )}
        </div>

        {punchFeedback?.message && (
          <div
            role="status"
            className={`mt-2.5 px-3 py-2 rounded-[10px] text-xs font-semibold flex items-center justify-between gap-2 border border-solid ${
              punchFeedback.type === 'error'
                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-200 border-rose-500/35'
                : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-200 border-emerald-500/35'
            }`}
          >
            <span>{punchFeedback.message}</span>
            {onDismissPunchFeedback && (
              <button
                type="button"
                onClick={onDismissPunchFeedback}
                aria-label="Dismiss notice"
                className="bg-transparent border-0 cursor-pointer text-inherit p-0.5 flex"
              >
                <X size={14} />
              </button>
            )}
          </div>
        )}
      </section>

      {/* 2. Customer Check In Action Card */}
      <section className={`${styles.customerCheckInCard} crm-saas-card`} aria-label="Customer Check In Actions">
        {activeFieldVisit ? (
          <div className="flex min-w-0 flex-1 items-center justify-between gap-2 flex-wrap">
            <div>
              <span className="text-[11px] uppercase tracking-[0.5px] text-sky-600 dark:text-sky-400 font-bold">
                Active Visit in Progress
              </span>
              <div className="text-sm font-bold text-ink">{activeFieldVisit.partyName}</div>
            </div>
            <button type="button" className={styles.checkInGreenBtn} onClick={onResumeActiveVisit}>
              <Compass size={14} aria-hidden="true" />
              Resume Visit
            </button>
          </div>
        ) : (
          <>
            <span className={styles.customerCheckInCardTitle}>Customer Check In</span>
            <button type="button" className={styles.checkInGreenBtn} onClick={onOpenCheckInModal}>
              <Navigation size={14} aria-hidden="true" />
              Check In
            </button>
          </>
        )}
      </section>

      {/* 3. Overall Performance (Month To Date) */}
      <section className={`${styles.sectionCard} crm-saas-card`} aria-label="Monthly Performance">
        <div className={styles.sectionHeader}>
          <span className={styles.sectionTitle}>Overall Performance (Month To Date)</span>
        </div>
        <div className={styles.performanceProgressBox}>
          <div>
            <div className="text-[11.5px] text-muted">Task Completed</div>
            <div className={`${styles.performanceLabel} tabular-nums`}>
              <strong>{todayCompletedCount}</strong> of <strong>{totalTasks}</strong>
            </div>
          </div>
          <div className={`${styles.performanceBadge} tabular-nums ${completionPct > 0 ? 'border-emerald-500/45!' : 'border-line!'}`}>
            {completionPct}%
          </div>
        </div>
        <progress className={styles.progress} value={completionPct} max={100} aria-label="Task completion" />
      </section>

      {/* 4. Task Overview */}
      <section className={`${styles.sectionCard} crm-saas-card`} aria-label="Task Overview">
        <div className={styles.sectionHeader}>
          <span className={styles.sectionTitle}>Task Overview</span>
          <button
            type="button"
            className="bg-transparent border-0 text-sky-600 dark:text-sky-400 hover:underline text-[11.5px] font-semibold cursor-pointer p-0"
            onClick={() => onNavigateToView('ASSIGNED_TASKS')}
          >
            View All →
          </button>
        </div>
        <div className={styles.kpiGrid3}>
          <ExecutiveKpiCard
            label="Pending (Today)"
            value={pendingTodayCount}
            icon={Clock}
            tone="amber"
            compact
            onClick={() => onNavigateToView('ASSIGNED_TASKS')}
          />
          <ExecutiveKpiCard
            label="In Progress (All)"
            value={inProgressCount}
            icon={Layers}
            tone="blue"
            compact
            onClick={() => onNavigateToView('ASSIGNED_TASKS')}
          />
          <ExecutiveKpiCard
            label="Overdue (All)"
            value={overdueCount}
            icon={AlertTriangle}
            tone="rose"
            compact
            onClick={() => onNavigateToView('ASSIGNED_TASKS')}
          />
        </div>
      </section>

      <VisitSummaryCard title="Orders" metrics={[
        ['Placed', summary.placed, 'blue', Layers],
        ['Order Value', visitCurrency.format(summary.value), 'indigo', FileText],
        ['Collected', visitCurrency.format(summary.collected), 'emerald', CheckCircle2],
      ]} />
      <VisitSummaryCard title="Complaints" metrics={[
        ['Service Visits', summary.complaints, 'violet', Compass],
        ['Work Done', summary.done, 'emerald', CheckCircle2],
        ['Incomplete', summary.incomplete, 'rose', AlertTriangle],
      ]} />
    </div>
  );
});

/**
 * Instant Check-In Modal Popup (Matching Screen 5)
 */
export const InstantCheckInModal = memo(function InstantCheckInModal({
  isOpen,
  onClose,
  searchQuery,
  onSearchChange,
  loadingEntities,
  moduleEntities = [],
  onSelectEntity,
  isManualEntry,
  onSetManualEntry,
  partyName,
  onPartyNameChange,
  partyPhone,
  onPartyPhoneChange,
  partyAddress,
  onPartyAddressChange,
  onStartCheckIn,
  gpsLoading,
  userLat,
  userLng,
  onOpenLeadRegistration,
  onOpenPartyRegistration,
  onOpenEndCustomerRegistration,
}) {
  if (!isOpen) return null;

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="checkin-modal-title">
      <div className={`${styles.modalBox} max-h-[calc(100dvh-32px)] overflow-y-auto!`}>
        {/* Header */}
        <div className={styles.modalHeader}>
          <button type="button" className={styles.modalBackBtn} onClick={onClose} aria-label="Close modal">
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <h2 id="checkin-modal-title" className={styles.modalTitle}>Check In</h2>
        </div>

        {/* Body */}
        <div className={styles.modalBody}>
          {!isManualEntry ? (
            <>
              <div>
                <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                  Select Existing Customer
                </label>
                <div className="relative">
                  <input
                    type="text"
                    className={styles.textInput}
                    placeholder="Select & Search Customer"
                    value={searchQuery}
                    onChange={(e) => onSearchChange(e.target.value)}
                    autoFocus
                  />
                  {loadingEntities && (
                    <RefreshCw size={14} className={`${styles.spinning} absolute right-2.5 top-[11px] text-muted`} />
                  )}
                </div>

                {/* Dropdown list of results */}
                {searchQuery && moduleEntities.length > 0 && (
                  <div className="max-h-[180px] overflow-y-auto border border-solid border-line rounded-lg mt-1 bg-surface">
                    {moduleEntities.map((ent) => (
                      <div
                        key={ent.id}
                        onClick={() => {
                          onSelectEntity(ent);
                        }}
                        className="px-3 py-2 border-b border-solid border-line cursor-pointer text-[12.5px] hover:bg-raised"
                      >
                        <strong className="text-ink">{ent.displayName || ent.party_name}</strong>
                        {ent.phone && <span className="text-muted ml-1.5 tabular-nums">({ent.phone})</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {partyName && (
                <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-solid border-emerald-500/25 text-[12.5px]">
                  <strong className="text-emerald-700 dark:text-emerald-300">Selected: </strong>
                  <span>{partyName}</span> {partyPhone && <span className="tabular-nums">· {partyPhone}</span>}
                </div>
              )}

              <div className={styles.orDivider}>OR</div>

              {/* 3 Registration Types Selector */}
              <div>
                <div className="text-[12.5px] font-bold text-ink mb-2 flex items-center gap-1.5">
                  <UserPlus size={14} color="#0284c7" aria-hidden="true" />
                  <span>Register New Customer (Choose Type):</span>
                </div>

                <div className="flex flex-col gap-2">
                  {/* 1. Instant Lead Registration */}
                  <button
                    type="button"
                    className={styles.registrationOptionCard}
                    onClick={onOpenLeadRegistration}
                  >
                    <div className={`${styles.registrationOptionIcon} bg-sky-500/15 text-sky-700 dark:text-sky-300`}>
                      <Zap size={16} aria-hidden="true" />
                    </div>
                    <div className="text-left flex-1">
                      <strong className="text-[13px] text-ink block">⚡ Instant Lead Registration</strong>
                      <small className="text-[11px] text-muted">Register prospect in CRM Leads pipeline</small>
                    </div>
                    <ChevronRight size={15} color="#94a3b8" />
                  </button>

                  {/* 2. Party Registration */}
                  <button
                    type="button"
                    className={styles.registrationOptionCard}
                    onClick={onOpenPartyRegistration}
                  >
                    <div className={`${styles.registrationOptionIcon} bg-emerald-500/15 text-emerald-700 dark:text-emerald-300`}>
                      <Building2 size={16} aria-hidden="true" />
                    </div>
                    <div className="text-left flex-1">
                      <strong className="text-[13px] text-ink block">🏢 Instant Party Registration</strong>
                      <small className="text-[11px] text-muted">Onboard new Dealer / Distributor into Master</small>
                    </div>
                    <ChevronRight size={15} color="#94a3b8" />
                  </button>

                  {/* 3. Register End Customer */}
                  <button
                    type="button"
                    className={styles.registrationOptionCard}
                    onClick={onOpenEndCustomerRegistration}
                  >
                    <div className={`${styles.registrationOptionIcon} bg-amber-500/15 text-amber-700 dark:text-amber-300`}>
                      <User size={16} aria-hidden="true" />
                    </div>
                    <div className="text-left flex-1">
                      <strong className="text-[13px] text-ink block">🚜 Instant End Customer Registration</strong>
                      <small className="text-[11px] text-muted">Register a farmer or machine owner</small>
                    </div>
                    <ChevronRight size={15} color="#94a3b8" />
                  </button>
                </div>

                <div className="text-center mt-2.5">
                  <button
                    type="button"
                    className="bg-transparent border-0 text-muted hover:text-ink text-[11.5px] cursor-pointer underline"
                    onClick={() => onSetManualEntry(true)}
                  >
                    Or enter quick walk-in details manually
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <div className="flex justify-between items-center mb-2">
                  <label className="text-[12.5px] font-bold text-ink">
                    Quick Spot Walk-In Details
                  </label>
                  <button
                    type="button"
                    className="bg-transparent border-0 text-sky-600 dark:text-sky-400 hover:underline text-[11.5px] font-semibold cursor-pointer p-0"
                    onClick={() => onSetManualEntry(false)}
                  >
                    ← Select Existing / Choose Type
                  </button>
                </div>
                <input
                  type="text"
                  className={`${styles.textInput} mb-2`}
                  placeholder="Customer / Business Name *"
                  value={partyName}
                  onChange={(e) => onPartyNameChange(e.target.value)}
                />
                <input
                  type="tel"
                  className={`${styles.textInput} mb-2`}
                  placeholder="Contact Number (10 digits)"
                  value={partyPhone}
                  onChange={(e) => onPartyPhoneChange(e.target.value)}
                />
                <input
                  type="text"
                  className={styles.textInput}
                  placeholder="Address / Location details"
                  value={partyAddress}
                  onChange={(e) => onPartyAddressChange(e.target.value)}
                />
              </div>
            </>
          )}

          {/* GPS Info Stamp */}
          <div className="text-[11px] text-muted flex items-center gap-1.5 tabular-nums">
            <MapPin size={12} color="#0284c7" aria-hidden="true" />
            <span>
              {gpsLoading ? 'Fetching GPS coordinates...' : userLat ? `GPS Stamped (${userLat.toFixed(4)}, ${userLng.toFixed(4)})` : 'GPS will be fetched on check-in'}
            </span>
          </div>

          {/* Action Button */}
          <button
            type="button"
            className={`${styles.checkInGreenBtn} w-full! justify-center! px-4! py-3! text-sm!`}
            disabled={!partyName || gpsLoading}
            onClick={onStartCheckIn}
          >
            <Navigation size={15} aria-hidden="true" />
            Check In Now
          </button>
        </div>
      </div>
    </div>
  );
});

const REGISTRATION_BOX_CLS = 'flex! flex-col max-h-[calc(100dvh-32px)] min-w-0';
const REGISTRATION_LABEL_CLS = 'grid gap-[5px] min-w-0 text-[12.5px] font-semibold text-ink';
const REGISTRATION_GRID_CLS = 'grid gap-3 grid-cols-[repeat(auto-fit,minmax(min(155px,100%),1fr))]';
const REGISTRATION_ACTION_CLS = 'w-full! justify-center! px-4! py-3! text-sm!';

function RegistrationInput({ label, ...props }) {
  return (
    <label className={REGISTRATION_LABEL_CLS}>
      {label}{props.required ? ' *' : ''}
      <input className={`${styles.textInput} min-w-0`} {...props} />
    </label>
  );
}

function RegistrationDetails({ title, children, onToggle }) {
  return (
    <details onToggle={onToggle} className="border-t border-solid border-line pt-3">
      <summary className="cursor-pointer font-bold text-[13px] text-[var(--spc-view-action)]">{title}</summary>
      <div className="grid gap-3 mt-3 grid-cols-[minmax(0,1fr)]">
        {children}
      </div>
    </details>
  );
}

function RegistrationLocation({ party = false, tenantId, branchCode }) {
  const [hierarchy, setHierarchy] = useState(null);
  const [state, setState] = useState('');
  const [district, setDistrict] = useState('');
  const [selectedLocation, setLocation] = useState(null);
  const location = selectedLocation?.branchCode === branchCode ? selectedLocation : null;
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function loadLocations() {
      try {
        const result = await getLocationMasterHierarchyCentral();
        if (!active) return;
        if (!result?.states?.length || !result.stateDistrictMap) throw new Error();
        setHierarchy(result);
        if (party && result.states.includes('Punjab')) setState('Punjab');
      } catch {
        if (active) setHierarchy({ states: [], stateDistrictMap: {} });
      }
    }
    void loadLocations();
    return () => { active = false; };
  }, [party, attempt]);

  const states = hierarchy?.states || [];
  const districts = hierarchy?.stateDistrictMap[state] || [];
  return (
    <div className={REGISTRATION_GRID_CLS}>
      <label className={REGISTRATION_LABEL_CLS}>
        State / UT
        <select className={styles.formSelect} name="state_name" disabled={!states.length}
          value={state} onChange={e => {
            setState(e.target.value);
            setDistrict('');
            setLocation(null);
          }}>
          <option value="">{hierarchy ? 'Select State' : 'Loading states…'}</option>
          {states.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      <label className={REGISTRATION_LABEL_CLS}>
        District
        <select className={styles.formSelect} name="district_name" disabled={!districts.length}
          value={district} onChange={e => {
            setDistrict(e.target.value);
            setLocation(null);
          }}>
          <option value="">{!state ? 'Select State first' : districts.length ? 'Select District' : 'No districts found'}</option>
          {districts.map(name => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
      {hierarchy && !states.length && (
        <button type="button" className="col-span-full crm-saas-btn-secondary px-3 py-2 text-xs cursor-pointer" onClick={() => {
          setHierarchy(null);
          setAttempt(value => value + 1);
        }}>Location Master unavailable. Retry</button>
      )}
      {party && (
        <div className={`${REGISTRATION_LABEL_CLS} col-span-full`}>
          Location Name
          {branchCode ? (
            <LocationNameSelect
              key={branchCode}
              name="city_village"
              tenantId={tenantId}
              branchCode={branchCode}
              stateName={state}
              districtName={district}
              value={location?.location_name || ''}
              locationId={location?.sales_target_location_id || ''}
              placeholder="Search or enter location name"
              onChange={item => {
                setLocation({ ...item, branchCode });
                if (item.sales_target_location_id && states.includes(item.state_name)) {
                  setState(item.state_name);
                  setDistrict(hierarchy.stateDistrictMap[item.state_name]?.includes(item.district_name) ? item.district_name : '');
                }
              }}
            />
          ) : <span>Select a branch first</span>}
          <input type="hidden" name="sales_target_location_id" value={location?.sales_target_location_id || ''} />
        </div>
      )}
      <RegistrationInput label="PIN Code" name={party ? 'pincode' : 'pin_code'}
        inputMode="numeric" pattern="[0-9]{6}" maxLength={6} placeholder="6 digits" />
    </div>
  );
}

function useRegistrationBranches(tenantId, branchAccess, endCustomer = false) {
  const [branches, setBranches] = useState(null);
  const [company, setCompany] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    async function loadBranches() {
      try {
        const result = await getTenantBranches(tenantId);
        if (!result?.success || !Array.isArray(result.branches)) throw new Error();
        if (active) setBranches(result.branches);
      } catch {
        if (active) setError('Could not load branches. Go back and reopen this form to retry.');
      }
    }
    void loadBranches();
    return () => { active = false; };
  }, [tenantId]);

  const options = useMemo(() => (branches || []).flatMap(branch => {
    if (!branch.branch_code || branch.is_active === false) return [];
    const token = endCustomer
      ? [branch.custom_code, branch.legacy_code, ...expandCompanyAliases(branch.branch_code)]
          .map(normalizeEndCustomerCompany).find(code => END_CUSTOMER_COMPANIES.includes(code))
      : branch.custom_code || branch.legacy_code || branch.branch_code;
    if (!token) return [];
    if (branchAccess && !branchAccess.isAllBranches &&
        !matchesCompanyToken(token, branchAccess.allowedCompanies || []) &&
        !branchAccess.allowedBranchCodes?.includes(branch.branch_code)) return [];
    return [{ ...branch, custom_code: token }];
  }), [branches, branchAccess, endCustomer]);

  const selected = options.some(b => b.custom_code === company) ? company : (options.length === 1 ? options[0].custom_code : '');
  const status = error || (branches === null ? 'Loading branches…' : 'No permitted branch supports this registration in this workspace.');
  return { options, selected, setCompany, status };
}

function RegistrationBranch({ branch, disabled, onChange }) {
  if (!branch.options.length) return <span role="status">{branch.status}</span>;
  return (
    <UniversalBranchSelect label="Company / Branch" required branches={branch.options}
      value={branch.selected} onChange={onChange || branch.setCompany} disabled={disabled} />
  );
}

function registrationValues(form) {
  return Object.fromEntries(Array.from(new FormData(form), ([key, value]) => [key, value.trim()]));
}

export const QuickPartyRegistrationModal = memo(function QuickPartyRegistrationModal({
  isOpen, onClose, onSubmit, isSubmitting, tenantId, branchAccess,
}) {
  const branch = useRegistrationBranches(tenantId, branchAccess);
  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSubmitting || !branch.selected) return;
    const data = registrationValues(e.currentTarget);
    if (!data.firm_name || !data.primary_mobile) {
      alert('Firm Name and Contact Mobile are mandatory.');
      return;
    }
    onSubmit({
      ...data,
      our_company: branch.selected,
      gstin: data.gstin.toUpperCase() || null,
    });
  };

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="party-reg-title">
      <div className={`${styles.modalBox} ${REGISTRATION_BOX_CLS} max-w-[460px]!`}>
        <div className={`${styles.modalHeader} bg-[var(--spc-view-success-fill)]! shrink-0`}>
          <button type="button" className={styles.modalBackBtn} onClick={onClose} disabled={isSubmitting} aria-label="Back to Check In">
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <h2 id="party-reg-title" className={styles.modalTitle}>🏢 Instant Party Registration</h2>
        </div>
        <form onSubmit={handleSubmit} className={`${styles.modalBody} overflow-y-auto`}>
          <RegistrationBranch branch={branch} disabled={isSubmitting} />
          <RegistrationInput label="Firm / Dealership Name" name="firm_name" placeholder="e.g. Kisan Agro Agency" required />
          <div className={REGISTRATION_GRID_CLS}>
            <label className={REGISTRATION_LABEL_CLS}>
              Party Tier
              <select className={styles.formSelect} name="party_type" defaultValue="Dealer">
                <option value="Distributor">Distributor</option>
                <option value="Dealer">Dealer</option>
                <option value="Sub-Dealer">Sub-Dealer</option>
              </select>
            </label>
            <RegistrationInput label="Primary Mobile" name="primary_mobile" type="tel" inputMode="numeric"
              maxLength={10} pattern="[0-9]{10}" placeholder="10-digit mobile" required />
          </div>
          <div className={REGISTRATION_GRID_CLS}>
            <RegistrationInput label="Contact Person" name="contact_person_name_1" />
            <RegistrationInput label="Contact Person Mobile" name="contact_mobile_1_1" type="tel"
              inputMode="numeric" maxLength={10} pattern="[0-9]{10}" placeholder="10-digit mobile" />
          </div>
          <RegistrationDetails title="Business email, address & GSTIN">
            <RegistrationInput label="Business Email" name="biz_email_1" type="email" />
            <RegistrationLocation party tenantId={tenantId} branchCode={branch.selected} />
            <RegistrationInput label="Business Address" name="address" placeholder="Shop No, Market, Town" />
            <RegistrationInput label="GSTIN (optional)" name="gstin" placeholder="15-character GSTIN" maxLength={15} />
          </RegistrationDetails>
          <button type="submit" className={`${styles.checkInGreenBtn} ${REGISTRATION_ACTION_CLS}`} disabled={isSubmitting || !branch.selected}>
            {isSubmitting ? 'Registering Party...' : 'Save Party & Proceed to Check-In'}
          </button>
        </form>
      </div>
    </div>
  );
});

function productWarrantyMonths(product) {
  if (!product || !/^(warranty|both)$/i.test(product.coverage_type || '')) return null;
  const period = Number(product.coverage_period);
  const unit = String(product.coverage_period_unit || 'Months').trim();
  const months = /^years?$/i.test(unit) ? period * 12 : /^months?$/i.test(unit) ? period : null;
  return Number.isInteger(months) && months > 0 ? months : null;
}

export function QuickEndCustomerRegistrationModal({
  tenantId, branchAccess, onClose, onSubmit, needsGPS, gpsLoading, onRetryGPS,
}) {
  const branch = useRegistrationBranches(tenantId, branchAccess, true);
  const [mobile, setMobile] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [parties, setParties] = useState(null);
  const [loadingParties, setLoadingParties] = useState(false);
  const [partyId, setPartyId] = useState('');
  const [catalog, setCatalog] = useState(null);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [productId, setProductId] = useState('');
  const eligibleParties = useMemo(() => {
    const allowed = new Set(branch.options.map(b => b.custom_code));
    return (parties || []).filter(p => {
      const code = endCustomerDealerCompany(p);
      return allowed.has(code) && (!branch.selected || branch.selected === code);
    });
  }, [parties, branch.options, branch.selected]);
  const products = useMemo(() => (catalog || []).filter(p => {
    if (!p.branch_name || /^all( branches)?$/i.test(p.branch_name)) return true;
    return branch.options.some(b => (!branch.selected || b.custom_code === branch.selected) &&
      matchesCompanyToken(p.branch_name, [b.custom_code, b.branch_name, b.branch_code]));
  }), [catalog, branch.options, branch.selected]);
  const product = products.find(item => item.id === productId);
  const warranty = productWarrantyMonths(product);

  async function loadParties() {
    if (parties || loadingParties) return;
    setLoadingParties(true);
    try {
      const result = await getPartyList(tenantId, { throwOnError: true });
      const rows = Array.isArray(result) ? result : result?.data;
      if (!Array.isArray(rows) || result?.error) throw new Error();
      setParties(rows);
    } catch {
      setParties(null);
    } finally {
      setLoadingParties(false);
    }
  }

  async function loadProducts() {
    if (catalog || loadingProducts) return;
    setLoadingProducts(true);
    try {
      const result = await getTenantProducts(tenantId, 'ALL');
      const rows = Array.isArray(result) ? result : result?.products;
      if (result?.success === false || !Array.isArray(rows)) throw new Error();
      setCatalog(rows.filter(p => p.is_active !== false).map(p => ({
        ...p, id: p.id || p.sku || p.name, name: p.name || p.product_name,
      })));
    } catch {
      setCatalog(null);
    } finally {
      setLoadingProducts(false);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (saving || needsGPS || !branch.selected) return;
    const fields = registrationValues(event.currentTarget);
    if (!fields.full_name) return setError('Enter the customer’s name.');
    if (!/^\d{10}$/.test(mobile)) return setError('Enter a 10-digit mobile number.');
    const party = eligibleParties.find(item => item.id === partyId);
    if (partyId && !party) return setError('Select a party from the current branch.');
    if (productId && !warranty) return setError('Choose a product with a warranty in months or years, or clear the product.');
    setSaving(true);
    setError('');
    try {
      await onSubmit({
        ...fields,
        our_company: branch.selected,
        mobile_1: mobile,
        linked_party_id: party?.id || null,
        linked_party_code: party ? partyCode(party) : '',
        linked_party_name: party?.firm_name || party?.legal_name || '',
        dealer_city_district: [party?.city_name || party?.city_village, party?.district_name].filter(Boolean).join(', '),
        product_id: product?.id || product?.sku || product?.name || '',
        product_name: product?.name || '',
        ...(warranty ? { warranty_months: warranty } : {}),
      });
    } catch (err) {
      setError(err?.message || 'Could not save the customer. Please retry.');
      setSaving(false);
    }
  }

  return (
    <div className={styles.modalOverlay} role="dialog" aria-modal="true" aria-labelledby="end-customer-reg-title">
      <div className={`${styles.modalBox} ${REGISTRATION_BOX_CLS}`}>
        <div className={`${styles.modalHeader} shrink-0`}>
          <button type="button" className={styles.modalBackBtn} onClick={onClose} disabled={saving} aria-label="Back to Check In">
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <h2 id="end-customer-reg-title" className={styles.modalTitle}>Instant End Customer Registration</h2>
        </div>
        <form className={`${styles.modalBody} overflow-y-auto`} onSubmit={handleSubmit}>
          <RegistrationBranch branch={branch} disabled={saving} onChange={code => {
            if (code === branch.selected) return;
            branch.setCompany(code);
            setPartyId('');
            setProductId('');
            setError('');
          }} />
          <RegistrationInput label="Customer Name" name="full_name" placeholder="Full name" required disabled={saving} />
          <RegistrationInput label="Mobile Number" type="tel" inputMode="numeric" placeholder="10-digit mobile number"
            value={mobile} onChange={e => setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
            required disabled={saving} />
          <RegistrationInput label="Full Address (City / Village)" name="full_address" placeholder="House, street, city or village" disabled={saving} />
          <RegistrationDetails title="State, district & PIN">
            <RegistrationLocation />
          </RegistrationDetails>
          <RegistrationDetails title="Party, product & warranty" onToggle={e => {
            if (e.currentTarget.open) {
              void loadParties();
              void loadProducts();
            }
          }}>
            {loadingParties ? <span role="status">Loading Party Master…</span> : !parties ? (
              <button type="button" className="crm-saas-btn-secondary px-3 py-1.5 text-xs cursor-pointer" onClick={loadParties}>Retry loading Party Master</button>
            ) : (
              <SearchablePartySelect key={branch.selected} label="Party Search" parties={eligibleParties}
                selectedId={partyId} disabled={saving}
                onChange={id => {
                  const match = eligibleParties.find(item => item.id === id);
                  if (match && !branch.selected) branch.setCompany(endCustomerDealerCompany(match));
                  setPartyId(id);
                  setError('');
                }}
                emptyNotice="No matching party in the permitted branches"
                placeholder="Search Party Master by name, code or mobile" />
            )}
            <div className={REGISTRATION_LABEL_CLS}>
              Product
              {loadingProducts ? <span role="status">Loading products…</span> : !catalog ? (
                <button type="button" className="crm-saas-btn-secondary px-3 py-1.5 text-xs cursor-pointer" onClick={loadProducts}>Retry loading products</button>
              ) : (
                <SearchableProductSelect products={products} value={product?.id || ''}
                  onChange={item => { setProductId(item.id); setError(''); }}
                  disabled={saving || !branch.selected} showPrice={false}
                  placeholder={branch.selected ? 'Search Product Data' : 'Select a branch or party first'} />
              )}
              {productId && <button type="button" className="crm-saas-btn-secondary px-3 py-1.5 text-xs cursor-pointer" disabled={saving} onClick={() => {
                setProductId('');
                setError('');
              }}>Clear product</button>}
            </div>
            <RegistrationInput key={'chassis-' + productId} label="Chassis / Serial Number" name="chassis_serial_number" disabled={!product} />
            <div key={productId} className={REGISTRATION_GRID_CLS}>
              <RegistrationInput label="Purchase Date" type="date" name="purchase_date" disabled={!product} />
              <RegistrationInput label="Invoice Number" name="purchase_invoice_no" disabled={!product} />
            </div>
            <RegistrationInput label="Warranty (months)" readOnly value={warranty ?? ''}
              placeholder={product ? 'Not available in months' : 'From Product Data'} />
            {product && (
              <span role="status" className="text-xs text-muted">
                {[product.coverage_type || 'Coverage not configured', product.coverage_period, product.coverage_period_unit].filter(v => v != null).join(' ')}
                {!warranty && ' — Cannot save as a monthly warranty. Clear the product to register the customer only.'}
              </span>
            )}
          </RegistrationDetails>
          {error && <span role="alert" className="text-rose-600 dark:text-rose-400 text-[13px] font-medium">{error}</span>}
          {needsGPS && !saving ? (
            <button type="button" className={`${styles.checkInGreenBtn} ${REGISTRATION_ACTION_CLS}`} disabled={gpsLoading} onClick={onRetryGPS}>
              {gpsLoading ? 'Fetching GPS coordinates…' : 'Retry GPS for Check-In'}
            </button>
          ) : (
            <button type="submit" className={`${styles.checkInGreenBtn} ${REGISTRATION_ACTION_CLS}`} disabled={saving || !branch.selected}>
              {saving ? 'Saving…' : 'Save & Proceed to Check-In'}
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

export const ConsoleAssignedTasksView = memo(function ConsoleAssignedTasksView({
  tasks,
  loadingTasks,
  visitedMap,
  attendanceStatus,
  onRefresh,
  onStartCheckInView,
  onSelectTask,
  onAttendanceGateClick,
}) {
  const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <div>
      <div className={styles.cardHeader}>
        <div>
          <h2>
            <Calendar size={17} color="#2563eb" aria-hidden="true" />
            Assigned Field Visits ({tasks.length})
          </h2>
          <p>Scheduled client visits assigned to you. Start a visit to capture GPS check-in and output.</p>
        </div>
        <button type="button" className={styles.walkinBtn} onClick={onRefresh} disabled={loadingTasks}>
          <RefreshCw size={13} className={loadingTasks ? styles.spinning : undefined} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {loadingTasks ? (
        <div className={styles.emptyPanel}>
          <RefreshCw size={24} className={styles.spinning} aria-hidden="true" />
          <strong>Loading assigned tasks</strong>
          <p>Fetching today&apos;s scheduled field visits...</p>
        </div>
      ) : tasks.length === 0 ? (
        <div className={styles.emptyPanel}>
          <Calendar size={28} color="#94a3b8" aria-hidden="true" />
          <strong>No pending assigned visits</strong>
          <p>You have no open scheduled visits assigned right now. Start a walk-in or lead check-in anytime.</p>
          <button type="button" className={`${styles.primaryAction} w-auto!`} onClick={onStartCheckInView}>
            <Navigation size={15} aria-hidden="true" />
            Open Walk-In / Check-In
          </button>
        </div>
      ) : (
        <div className={styles.tasksGrid}>
          {tasks.map((task) => {
            const visitedToday = visitedMap.get(task.lead_id) || visitedMap.get(task.party_name?.toLowerCase().trim());
            const schedIST = task.scheduled_start_time
              ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(task.scheduled_start_time))
              : '';
            const isToday = Boolean(schedIST && schedIST === todayIST);
            const priorityMeta = PRIORITY_BADGE_MAP[String(task.priority || 'MEDIUM').toUpperCase()] || PRIORITY_BADGE_MAP.MEDIUM;

            return (
              <article key={task.id} className={styles.taskCard}>
                <div>
                  <div className={styles.taskMetaRow}>
                    <div className={styles.badgeGroup}>
                      <span className={styles.pill} data-tone="accent">{task.task_code || 'TASK'}</span>
                      <span className={styles.pill} data-tone={priorityMeta.tone}>{priorityMeta.label}</span>
                    </div>
                    <span className={styles.pill} data-tone={task.status === 'IN_PROGRESS' ? 'warning' : 'healthy'}>
                      {task.status || 'SCHEDULED'}
                    </span>
                  </div>

                  <strong className="text-[15px] block mb-1 text-ink">{task.party_name}</strong>
                  <div className={styles.entityMeta}>
                    <span>
                      <Layers size={13} aria-hidden="true" />
                      {task.task_type || 'Client Field Visit'}
                    </span>
                  </div>

                  <div className={`${styles.scheduleRow} tabular-nums`} data-today={isToday ? 'true' : 'false'}>
                    <Clock size={14} aria-hidden="true" />
                    <span>
                      {isToday ? 'Today · ' : 'Scheduled · '}
                      {formatVisitDateTimeIST(task.scheduled_start_time)}
                    </span>
                  </div>

                  <div className={styles.entityMeta}>
                    {task.party_phone && (
                      <span>
                        <Phone size={12} color="#2563eb" aria-hidden="true" />
                        <a href={`tel:${task.party_phone}`} className="text-sky-600 dark:text-sky-400 font-semibold no-underline hover:underline tabular-nums">
                          {task.party_phone}
                        </a>
                      </span>
                    )}
                    {task.party_address && (
                      <span>
                        <MapPin size={12} aria-hidden="true" />
                        {task.party_address}
                      </span>
                    )}
                  </div>

                  <TaskStageBadge info={getTaskStageInfo(task)} />

                  <TaskInstructionsBox text={getTaskInstructions(task)} />

                  {visitedToday && (
                    <div className={styles.entityBadges}>
                      <span className={styles.visitedBadge}>
                        <CheckCircle2 size={11} aria-hidden="true" />
                        Visited Today
                      </span>
                    </div>
                  )}
                </div>

                {attendanceStatus.checked && attendanceStatus.isPunchedOut ? (
                  <button type="button" className={styles.primaryAction} disabled>
                    <Lock size={14} aria-hidden="true" />
                    Shift Ended
                  </button>
                ) : attendanceStatus.checked && !attendanceStatus.isPunchedIn ? (
                  <button type="button" className={styles.primaryAction} data-tone="warning" onClick={onAttendanceGateClick}>
                    <Lock size={14} aria-hidden="true" />
                    Punch Attendance First
                  </button>
                ) : (
                  <button type="button" className={styles.primaryAction} data-tone="success" onClick={() => onSelectTask(task)}>
                    <Play size={14} fill="#ffffff" aria-hidden="true" />
                    Start Visit Check-In
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
});

export const ConsoleCheckInWorkspace = memo(function ConsoleCheckInWorkspace({
  selectedModule,
  onSelectModule,
  tasksCount,
  onShowTasksView,
  searchQuery,
  onSearchChange,
  loadingEntities,
  moduleEntities,
  visitedMap,
  partyName,
  leadId,
  partyPhone,
  partyAddress,
  activePipeline,
  selectedTask,
  isManualEntry,
  onSetManualEntry,
  onPartyNameChange,
  onPartyPhoneChange,
  onClearParty,
  onSelectEntity,
  connectivityModes,
  connectivityMode,
  onSelectConnectivity,
  userLat,
  userLng,
  gpsAccuracy,
  gpsLoading,
  gpsError,
  geofenceDistance,
  geofenceStatus,
  onRefreshGPS,
  attendanceStatus,
  onAttendanceGateClick,
  onStartCheckIn,
}) {
  const moduleTabs = [
    ['LEAD_DATA', Building2, 'Lead Data'],
    ['PARTY_MASTER', Building, 'Party Master'],
    ['FIELD_TASK', Calendar, `Assigned Itinerary (${tasksCount})`],
  ];

  const searchLabel = selectedModule === 'LEAD_DATA'
    ? 'Lead Data'
    : selectedModule === 'PARTY_MASTER'
      ? 'Party Master'
      : 'Assigned Itinerary';

  const gpsTone = geofenceStatus === 'MISMATCH' ? 'danger' : gpsError ? 'warning' : undefined;

  return (
    <div className={styles.splitGrid}>
      {/* Left Column: Search & Client Directory */}
      <section className={styles.card} aria-label="Select target client">
        <div className={styles.cardHeader}>
          <div>
            <h2>
              <Layers size={16} color="#2563eb" aria-hidden="true" />
              Select Target Client
            </h2>
            <p>Choose a CRM source, search by party name, phone, or city, and select a record for check-in.</p>
          </div>
        </div>

        <div className={styles.moduleTabs} role="group" aria-label="CRM client source">
          {moduleTabs.map(([id, Icon, label]) => (
            <button key={id} type="button" aria-pressed={selectedModule === id} onClick={() => onSelectModule(id)}>
              <Icon size={14} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>

        {tasksCount > 0 && selectedModule !== 'FIELD_TASK' && (
          <div className={styles.taskAlertStrip}>
            <span>
              You have <strong>{tasksCount}</strong> assigned scheduled visit(s).
            </span>
            <button type="button" onClick={onShowTasksView}>View Assigned</button>
          </div>
        )}

        <div className={styles.searchField}>
          <Search size={15} className={styles.searchIcon} aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label={`Search ${searchLabel}`}
            placeholder={`Search party name, phone or city in ${searchLabel}...`}
          />
        </div>

        <div className={styles.entityList}>
          {loadingEntities ? (
            <div className={`${styles.emptyPanel} py-7! px-4!`}>
              <RefreshCw size={20} className={styles.spinning} aria-hidden="true" />
              <p className="mb-0!">Loading CRM records...</p>
            </div>
          ) : moduleEntities.length === 0 ? (
            <div className={`${styles.emptyPanel} py-7! px-4!`}>
              <strong>No matching records found</strong>
              <p className="mb-0!">Try another keyword or switch source tab above.</p>
            </div>
          ) : (
            moduleEntities.map((item) => {
              const isSelected = partyName === item.party_name && (leadId === item.lead_id || !item.lead_id);
              const visitedItem = visitedMap.get(item.lead_id) || visitedMap.get(item.party_name?.toLowerCase().trim());

              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  className={styles.entityCard}
                  data-selected={isSelected ? 'true' : 'false'}
                  data-visited={visitedItem ? 'true' : 'false'}
                  onClick={() => onSelectEntity(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectEntity(item);
                    }
                  }}
                >
                  <div className={styles.entityInfo}>
                    <div className={styles.entityTitle}>{item.party_name}</div>
                    <div className={styles.entityMeta}>
                      {item.party_phone && (
                        <span>
                          <Phone size={11} aria-hidden="true" />
                          {item.party_phone}
                        </span>
                      )}
                      {item.party_address && (
                        <span>
                          <MapPin size={11} aria-hidden="true" />
                          {item.party_address}
                        </span>
                      )}
                    </div>
                    {(item.current_stage || visitedItem) && (
                      <div className={styles.entityBadges}>
                        {item.current_stage && <span className={styles.stageBadge}>{formatReadableStage(item.current_stage)}</span>}
                        {visitedItem && (
                          <span className={styles.visitedBadge}>
                            <CheckCircle2 size={10} aria-hidden="true" />
                            Visited ({formatVisitTimeIST(visitedItem.check_out_time)})
                          </span>
                        )}
                      </div>
                    )}
                    <TaskStageBadge info={getTaskStageInfo(item)} />
                    <TaskInstructionsBox text={getTaskInstructions(item)} compact />
                  </div>

                  <button type="button" className={styles.selectBtn} tabIndex={-1}>
                    {isSelected ? (
                      <span className="inline-flex items-center gap-1">
                        <Check size={12} aria-hidden="true" /> Selected
                      </span>
                    ) : 'Select'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Right Column: Target Summary, Interaction Mode & Live GPS */}
      <section className={styles.card} aria-label="Visit setup and check-in">
        <span className={styles.sectionLabel}>Target Party Summary</span>

        {partyName && !isManualEntry ? (
          <div className={styles.selectedPartyBox}>
            <div className={styles.selectedPartyTop}>
              <strong>{partyName}</strong>
              <button type="button" className={styles.clearBtn} onClick={onClearParty}>
                Clear
              </button>
            </div>
            <div className={`${styles.entityMeta} mt-1.5!`}>
              {partyPhone && <span className="tabular-nums"><Phone size={11} aria-hidden="true" /> {partyPhone}</span>}
              {partyAddress && <span><MapPin size={11} aria-hidden="true" /> {partyAddress}</span>}
            </div>
            <div className={styles.entityBadges}>
              <span className={styles.pill} data-tone="accent">
                Pipeline: {activePipeline.replace('_', ' ')}
              </span>
              {selectedTask?.task_code && (
                <span
                  className={styles.pill}
                  data-tone={String(selectedTask.task_code).toUpperCase().startsWith('CHK-') ? 'healthy' : 'accent'}
                >
                  {String(selectedTask.task_code).toUpperCase().startsWith('CHK-')
                    ? `Self Check-In: ${selectedTask.task_code}`
                    : `Task: ${selectedTask.task_code}`}
                </span>
              )}
            </div>
            <TaskStageBadge info={getTaskStageInfo(selectedTask)} />
            <TaskInstructionsBox text={getTaskInstructions(selectedTask)} />
          </div>
        ) : isManualEntry ? (
          <div className={styles.manualEntryStack}>
            <input
              type="text"
              className={styles.textInput}
              value={partyName}
              onChange={(e) => onPartyNameChange(e.target.value)}
              placeholder="Walk-in firm or customer name *"
            />
            <input
              type="tel"
              className={styles.textInput}
              value={partyPhone}
              onChange={(e) => onPartyPhoneChange(e.target.value)}
              placeholder="Contact phone number"
            />
            <button
              type="button"
              className={`${styles.clearBtn} self-start text-sky-600! dark:text-sky-400!`}
              onClick={() => onSetManualEntry(false)}
            >
              Back to CRM client list
            </button>
          </div>
        ) : (
          <div className={styles.emptyPartyBox}>
            <strong>No client selected</strong>
            <p>Select a lead, party customer, or assigned task on the left to prepare check-in.</p>
            <button type="button" className={styles.walkinBtn} onClick={() => onSetManualEntry(true)}>
              <UserPlus size={13} aria-hidden="true" />
              Enter walk-in client manually
            </button>
          </div>
        )}

        <span className={styles.sectionLabel}>Interaction Mode</span>
        <div className={styles.modeGrid} role="group" aria-label="Interaction mode">
          {connectivityModes.map((mode) => {
            const Icon = MODE_ICON_MAP[mode.id] || Navigation;
            const active = connectivityMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                data-mode={mode.id}
                className={styles.modeTile}
                aria-pressed={active}
                onClick={() => onSelectConnectivity(mode.id)}
              >
                <Icon size={17} aria-hidden="true" />
                <strong>{mode.label}</strong>
                <small>{mode.id === 'PHYSICAL_VISIT' ? 'Petrol TA/DA eligible' : 'Zero petrol claim'}</small>
              </button>
            );
          })}
        </div>

        <div className={styles.gpsCard} data-tone={gpsTone}>
          <div className={styles.gpsTop}>
            <span>
              <MapPin size={14} color="#2563eb" aria-hidden="true" />
              Live GPS Location
            </span>
            <button type="button" className={styles.gpsRefresh} onClick={onRefreshGPS} disabled={gpsLoading}>
              <RefreshCw size={11} className={gpsLoading ? styles.spinning : undefined} aria-hidden="true" />
              {gpsLoading ? 'Locating...' : 'Refresh GPS'}
            </button>
          </div>

          {userLat != null && userLng != null ? (
            <div className={styles.gpsCoords}>
              {Number(userLat).toFixed(5)}° N, {Number(userLng).toFixed(5)}° E
              {gpsAccuracy != null && ` · ±${Math.round(gpsAccuracy)}m`}
            </div>
          ) : gpsError ? (
            <div className={styles.gpsError}>{gpsError}</div>
          ) : (
            <div className={`${styles.gpsCoords} text-muted!`}>
              Acquiring live GPS coordinates...
            </div>
          )}

          {connectivityMode === 'PHYSICAL_VISIT' && geofenceDistance !== null && (
            <div className={`${styles.geofenceReadout} tabular-nums ${geofenceStatus === 'MISMATCH' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
              {geofenceStatus === 'MISMATCH'
                ? `Flagged: ${geofenceDistance}m outside client geofence`
                : `Verified on-site (${geofenceDistance}m)`}
            </div>
          )}
        </div>

        {attendanceStatus.checked && attendanceStatus.isPunchedOut ? (
          <button type="button" className={styles.primaryAction} disabled>
            <Lock size={15} aria-hidden="true" />
            Shift Ended (Punched Out)
          </button>
        ) : attendanceStatus.checked && !attendanceStatus.isPunchedIn ? (
          <button type="button" className={styles.primaryAction} data-tone="warning" onClick={onAttendanceGateClick}>
            <Lock size={15} aria-hidden="true" />
            Punch Attendance First to Check-In
          </button>
        ) : (
          <button type="button" className={styles.primaryAction} disabled={!partyName.trim()} onClick={onStartCheckIn}>
            <Clock size={15} aria-hidden="true" />
            {selectedTask?.task_code ? `Start Check-In (${selectedTask.task_code})` : 'Start Check-In Now'}
          </button>
        )}
      </section>
    </div>
  );
});

export const ConsoleCompletedVisitsView = memo(function ConsoleCompletedVisitsView({
  visits,
  loading,
  onStartCheckInView,
}) {
  return (
    <section className={`${styles.card} crm-saas-card`} aria-label="Today's completed visits">
      <div className={`${styles.cardHeader} border-b border-solid border-line pb-3`}>
        <div>
          <h2>
            <CheckCircle2 size={18} color="#16a34a" aria-hidden="true" />
            Today&apos;s Completed Visits
          </h2>
          <p>Client interactions submitted by you on {formatVisitDateIST()} (IST).</p>
        </div>
        <span className={`${styles.pill} tabular-nums`} data-tone="accent">Total: {visits.length}</span>
      </div>

      {loading ? (
        <div className={styles.emptyPanel}>
          <RefreshCw size={22} className={styles.spinning} aria-hidden="true" />
          <strong>Loading visit logs</strong>
          <p>Retrieving today&apos;s submitted check-out records...</p>
        </div>
      ) : visits.length === 0 ? (
        <div className={styles.emptyPanel}>
          <Calendar size={28} color="#94a3b8" aria-hidden="true" />
          <strong>No visits completed today</strong>
          <p>Switch to Walk-In / Check-In or Assigned Tasks to log your first client visit.</p>
          <button type="button" className={`${styles.primaryAction} w-auto!`} onClick={onStartCheckInView}>
            Go to Walk-In / Check-In
          </button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visits.map((visit, idx) => (
            <article key={visit.id || idx} className={styles.visitCard}>
              <div className={`${styles.taskMetaRow} mb-1!`}>
                <div className={styles.badgeGroup}>
                  <strong className="text-[14.5px] text-ink">{visit.party_name || 'Walk-in Client'}</strong>
                  <span className={styles.pill} data-tone={visit.connectivity_mode === 'PHYSICAL_VISIT' ? 'healthy' : 'accent'}>
                    {visit.connectivity_mode === 'PHYSICAL_VISIT'
                      ? 'Physical Visit'
                      : (visit.connectivity_mode || 'Visit').replace('_', ' ')}
                  </span>
                </div>
                {visit.is_geofence_verified ? (
                  <span className={styles.pill} data-tone="healthy">On-Site Verified</span>
                ) : visit.is_geofence_flagged ? (
                  <span className={styles.pill} data-tone="danger">GPS Mismatch</span>
                ) : null}
              </div>

              <div className={`${styles.visitTimingStrip} tabular-nums`}>
                <div className={styles.visitTimingCell}>
                  <span>Check-In</span>
                  <strong>{formatVisitTimeIST(visit.check_in_time)}</strong>
                </div>
                <div className={styles.visitTimingCell}>
                  <span>Check-Out</span>
                  <strong>{formatVisitTimeIST(visit.check_out_time)}</strong>
                </div>
                <div className={styles.visitTimingCell}>
                  <span>Duration</span>
                  <strong>{visit.duration_minutes || 0} mins</strong>
                </div>
                <div className={styles.visitTimingCell}>
                  <span>Next Follow-Up</span>
                  <strong>{visit.next_followup_at ? formatVisitDateTimeIST(visit.next_followup_at) : 'Not scheduled'}</strong>
                </div>
              </div>

              {(visit.lead_stage_updated || visit.discussion_notes || visit.photo_watermark_urls?.length > 0 || visit.customer_signature_url) && (
                <div className="flex flex-col gap-1.5 text-xs">
                  {visit.lead_stage_updated && (
                    <div>
                      <strong>Stage updated: </strong>
                      <span className={styles.pill}>{formatReadableStage(visit.lead_stage_updated)}</span>
                    </div>
                  )}
                  {visit.discussion_notes && (
                    <div className="bg-surface border border-solid border-line rounded-[7px] px-2.5 py-2 text-muted">
                      <strong className="text-ink">Notes: </strong>{visit.discussion_notes}
                    </div>
                  )}
                  <div className={styles.entityMeta}>
                    {visit.photo_watermark_urls?.length > 0 && (
                      <span className="text-sky-600 dark:text-sky-400 font-semibold tabular-nums">
                        <Camera size={12} aria-hidden="true" />
                        {visit.photo_watermark_urls.length} Watermarked Photo(s)
                      </span>
                    )}
                    {visit.customer_signature_url && (
                      <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                        <PenTool size={12} aria-hidden="true" />
                        Customer E-Signature Verified
                      </span>
                    )}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
});

export const ConsoleActiveVisitView = memo(function ConsoleActiveVisitView({
  partyName,
  elapsedMinutes,
  connectivityMode,
  taskCode = '',
  taskDescription = '',
  taskStage = '',
  taskStageLabel = '',
  pipelines = [],
  activePipeline,
  onPipelineChange,
  crmLeadStages = [],
  leadStage,
  initialLeadStage = '',
  onLeadStageChange,
  orderDeliveryStages = [],
  orderDeliveryStage,
  onOrderDeliveryStageChange,
  workOutcome,
  onWorkOutcomeChange,
  customForms = [],
  selectedFormId,
  onSelectedFormChange,
  nextFollowup,
  onNextFollowupChange,
  discussionNotes,
  onDiscussionNotesChange,
  isListening,
  onToggleVoice,
  photos = [],
  isWatermarking,
  onCapturePhoto,
  onRemovePhoto,
  signatureCanvasRef,
  onStartDrawing,
  onDraw,
  onStopDrawing,
  onClearSignature,
  onCompleteCheckOut,
  // Dynamic Visit Type Props
  visitType = 'Lead Pipeline',
  onVisitTypeChange,
  availableProducts = [],
  orderFollowupOutcome = 'ORDER_PLACED',
  onOrderFollowupOutcomeChange,
  orderStatus = 'Order Confirmed & Placed',
  onOrderStatusChange,
  noOrderReason = '',
  onNoOrderReasonChange,
  nextRequirementDate = '',
  onNextRequirementDateChange,
  orderItems = [],
  onOrderItemsChange,
  advancePayment = 0,
  onAdvancePaymentChange,
  paymentMode = 'UPI',
  onPaymentModeChange,
  serviceStatus = '',
  onServiceStatusChange,
  serviceRemark = '',
  onServiceRemarkChange,
  hasFollowUp = false,
  onHasFollowUpChange,
  materialStatus = 'Material Received OK',
  onMaterialStatusChange,
  materialChallanNo = '',
  onMaterialChallanNoChange,
  // Complaint Scope & Pipeline Props
  complaintTargetType = 'PARTY_MASTER',
  onComplaintTargetTypeChange,
  complaintChassisSerial = '',
  onComplaintChassisSerialChange,
  complaintProductName = '',
  onComplaintProductNameChange,
  complaintStage = 'C04 - On-Site Execution & Digital Job Card',
  onComplaintStageChange,
  onBackToCockpit,
}) {
  const [showAdvancedPipeline, setShowAdvancedPipeline] = useState(false);
  const isComplaintIncomplete = (visitType === 'Service for NSMLR Product' || activePipeline === 'COMPLAINT_SERVICE') && workOutcome === 'WORK_INCOMPLETE';

  // Calculate order total
  const orderTotalAmount = (orderItems || []).reduce(
    (sum, item) => sum + (Number(item.quantity || 0) * Number(item.price || 0)),
    0
  );

  const handleAddOrderItem = () => {
    if (!onOrderItemsChange) return;
    onOrderItemsChange([
      ...(orderItems || []),
      { productName: '', quantity: 1, price: 0, remarks: '' }
    ]);
  };

  const handleUpdateOrderItem = (idx, field, value) => {
    if (!onOrderItemsChange) return;
    const updated = [...(orderItems || [])];
    updated[idx] = { ...updated[idx], [field]: value };
    onOrderItemsChange(updated);
  };

  const handleUpdateOrderItemFields = (idx, fieldsObj) => {
    if (!onOrderItemsChange) return;
    const updated = [...(orderItems || [])];
    updated[idx] = { ...updated[idx], ...fieldsObj };
    onOrderItemsChange(updated);
  };

  const handleRemoveOrderItem = (idx) => {
    if (!onOrderItemsChange) return;
    onOrderItemsChange((orderItems || []).filter((_, i) => i !== idx));
  };

  return (
    <div className="max-w-[540px] mx-auto">
      {/* 1. Header (Check Out) */}
      <div className={styles.checkoutHeroHeader}>
        {onBackToCockpit && (
          <button
            type="button"
            className={styles.modalBackBtn}
            onClick={onBackToCockpit}
            aria-label="Back to home"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
        )}
        <h2 className={styles.modalTitle}>Check Out</h2>
      </div>

      {/* 2. Customer Sub-bar */}
      <div className={styles.checkoutCustomerBar}>
        <span>Customer : <strong>{partyName || 'Customer Visit'}</strong></span>
        {taskCode && <span className="ml-2 text-[11.5px] text-muted tabular-nums">({taskCode})</span>}
      </div>

        <div className={styles.checkoutStack} id="checkout-output-section">
        {/* 3. Visit Type Selector - Lead Pipeline 1st in list as requested */}
        <div>
          <label className="text-[12.5px] font-bold text-ink block mb-1.5">
            Select Visit Type & Operational Pipeline *
          </label>
          <select
            className={`${styles.formSelect} text-sm! font-bold! py-2.5! px-3! border-[1.5px]! border-solid border-sky-500! bg-sky-500/10! text-sky-700! dark:text-sky-300!`}
            value={visitType}
            onChange={(e) => onVisitTypeChange && onVisitTypeChange(e.target.value)}
          >
            <option value="Lead Pipeline">🎯 Lead Pipeline & Meeting (01 - 08)</option>
            <option value="Order Taking">📦 Order Taking & Daily Order Follow-up (S01 - S13)</option>
            <option value="Service for NSMLR Product">🛠️ Service & Complaint Issues (Party / End Customer)</option>
            <option value="Material Checking and Receiving">🤝 Material Checking & Inspection</option>
          </select>
        </div>

        {/* 4. Form Content based on Visit Type */}

        {/* 4A. LEAD PIPELINE WORKFLOW */}
        {visitType === 'Lead Pipeline' && (() => {
          const baselineStageStr = initialLeadStage || leadStage || '2;01>Contact Stage>Contacted';
          const matchBaseline = baselineStageStr.match(/^(\d+);(\d+)>([^>]+)>([^>]+)$/);
          const currentStageNum = matchBaseline ? parseInt(matchBaseline[1], 10) : 2;
          const currentStageName = matchBaseline ? matchBaseline[3] : 'Contact Stage';
          const currentSubstage = matchBaseline ? matchBaseline[4] : 'Contacted';

          const nextStageNum = Math.min(8, currentStageNum < 8 ? currentStageNum + 1 : currentStageNum);
          const nextStageObj = crmLeadStages[nextStageNum - 1] || null;
          const nextStageCleanName = nextStageObj?.name?.replace(/^\d+\s*-\s*/, '') || '';

          const matchSelected = (leadStage || '').match(/^(\d+);(\d+)>([^>]+)>([^>]+)$/);
          const isChanged = leadStage && leadStage !== baselineStageStr;

          return (
            <div className="mt-3.5">
              <div className="px-3 py-2 bg-emerald-500/10 rounded-lg border border-solid border-emerald-500/25 mb-3 text-xs text-emerald-700 dark:text-emerald-300">
                <strong>🎯 CRM Lead Pipeline: </strong> Advance prospect through 8 stages from initial contact to party transfer.
              </div>

              {/* Stage Guidance & Status Card */}
              <div className={styles.stageGuidanceCard}>
                <div className="flex items-center justify-between flex-wrap gap-1.5 mb-2">
                  <div>
                    <div className="text-[11px] font-bold text-muted uppercase tracking-[0.4px]">
                      📍 Preselected / Current Stage
                    </div>
                    <div className="text-[13px] font-extrabold text-sky-700 dark:text-sky-300 mt-0.5 tabular-nums">
                      0{currentStageNum} - {currentStageName} ➔ <span className="text-sky-700 dark:text-sky-300">{currentSubstage}</span>
                    </div>
                  </div>
                  {isChanged ? (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-solid border-amber-500/30 tabular-nums">
                      ⚡ Changed: {matchSelected ? `0${matchSelected[1]} - ${matchSelected[4]}` : 'Updated'}
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-solid border-sky-500/30">
                      ✓ Preselected Baseline
                    </span>
                  )}
                </div>

                {/* Next Recommended Stage Quick Select Pills */}
                {nextStageObj && nextStageNum !== currentStageNum && (
                  <div className="border-t border-solid border-line pt-2 mt-1.5">
                    <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                      <span>👉 Recommended Next:</span>
                      <strong>{nextStageObj.name}</strong>
                    </div>
                    <div className={styles.stagePillsRow}>
                      {nextStageObj.substages.slice(0, 5).map((sub, j) => {
                        const subNum = String(j + 1).padStart(2, '0');
                        const pillVal = `${nextStageNum};${subNum}>${nextStageCleanName}>${sub}`;
                        const isSelectedPill = leadStage === pillVal;
                        return (
                          <button
                            key={pillVal}
                            type="button"
                            className={styles.stageQuickPill}
                            data-active={isSelectedPill ? 'true' : undefined}
                            onClick={() => onLeadStageChange(pillVal)}
                          >
                            <span>⭐ {sub}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="mb-3">
                <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                  Update Lead Stage (01 - 08) *
                </label>
                <select className={styles.formSelect} value={leadStage} onChange={(e) => onLeadStageChange(e.target.value)}>
                  {leadStage && !crmLeadStages.some((st) => st.substages.some((sub) => leadStage.includes(sub))) && (
                    <option value={leadStage}>📍 [CURRENT] {leadStage}</option>
                  )}
                  {crmLeadStages.map((stageObj, i) => {
                    const stageNum = i + 1;
                    const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
                    return (
                      <optgroup key={`stage-${i}`} label={stageObj.name}>
                        {stageObj.substages.map((sub, j) => {
                          const subNum = String(j + 1).padStart(2, '0');
                          const formattedVal = `${stageNum};${subNum}>${cleanStageName}>${sub}`;
                          const isPreselected = formattedVal === baselineStageStr;
                          const isNextStage = stageNum === nextStageNum && nextStageNum !== currentStageNum;
                          const isFuture = stageNum > nextStageNum;
                          const isPast = stageNum < currentStageNum;

                          let labelPrefix = '';
                          if (isPreselected) {
                            labelPrefix = '📍 [CURRENT / PRESELECTED] ';
                          } else if (isNextStage) {
                            labelPrefix = '⭐ [RECOMMENDED NEXT] ';
                          } else if (isFuture) {
                            labelPrefix = '⏩ ';
                          } else if (isPast) {
                            labelPrefix = '⏮️ [Past Stage] ';
                          }

                          return (
                            <option key={formattedVal} value={formattedVal}>
                              {labelPrefix}{formattedVal}
                            </option>
                          );
                        })}
                      </optgroup>
                    );
                  })}
                </select>
              </div>

              <div className="mb-3">
                <div className="flex justify-between items-center mb-1.5">
                  <label className="text-[12.5px] font-bold text-ink">Discussion & Meeting Notes</label>
                  <button
                    type="button"
                    className={`${styles.walkinBtn} ${isListening ? 'bg-rose-500/15! border-rose-500/35! text-rose-700! dark:text-rose-300!' : ''}`}
                    onClick={onToggleVoice}
                  >
                    {isListening ? <MicOff size={13} aria-hidden="true" /> : <Mic size={13} aria-hidden="true" />}
                    {isListening ? 'Listening...' : 'Voice-to-Text'}
                  </button>
                </div>
                <textarea
                  rows={3}
                  className={styles.textareaInput}
                  value={discussionNotes}
                  onChange={(e) => onDiscussionNotesChange(e.target.value)}
                  placeholder="Client requirements, budget discussions, competitor details..."
                />
              </div>

              <div className="mb-3">
                <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                  Next Follow-Up (IST) *
                </label>
                <input
                  type="datetime-local"
                  className={styles.textInput}
                  value={nextFollowup}
                  onChange={(e) => onNextFollowupChange(e.target.value)}
                />
                <div className={`${styles.quickPresetRow} mt-1.5!`}>
                  <button type="button" onClick={() => onNextFollowupChange(buildISTFollowupPreset(1))}>+1 Day (11 AM)</button>
                  <button type="button" onClick={() => onNextFollowupChange(buildISTFollowupPreset(3))}>+3 Days (11 AM)</button>
                  <button type="button" onClick={() => onNextFollowupChange(buildISTFollowupPreset(7))}>Next Week</button>
                </div>
              </div>

              <div className="mb-3">
                <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                  Meeting Photo Proof
                </label>
                <label className={styles.photoProofBox}>
                  <Camera size={26} color="var(--spc-view-info)" aria-hidden="true" />
                  <span className="text-[13px] font-bold text-sky-600 dark:text-sky-400">
                    {isWatermarking ? 'Stamping Watermark...' : 'Add Photo!'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={onCapturePhoto}
                    className="hidden"
                    disabled={isWatermarking}
                  />
                </label>

                {photos.length > 0 && (
                  <div className={`${styles.photoStrip} mt-2.5`}>
                    {photos.map((p, idx) => (
                      <div key={idx} className={styles.photoThumb}>
                        <img src={p.url} alt={`Lead meeting proof ${idx + 1}`} />
                        <button type="button" className={styles.photoRemove} aria-label={`Remove photo ${idx + 1}`} onClick={() => onRemovePhoto(idx)}>
                          <X size={11} aria-hidden="true" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })()}

        {/* 4B. ORDER TAKING & DAILY ORDER FOLLOW-UP WORKFLOW */}
        {visitType === 'Order Taking' && (
          <div className="mt-3.5">
            <div className="px-3 py-2 bg-sky-500/10 rounded-lg border border-solid border-sky-500/25 mb-3 text-xs text-sky-700 dark:text-sky-300">
              <strong>⚡ Daily Order Follow-up & Booking: </strong> Record dealer meeting outcome, check stock, schedule next requirement, or punch sales orders.
            </div>

            {/* Follow-up Disposition Cards */}
            <div className="mb-3">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Order Follow-up Outcome (Meeting Disposition) *
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onOrderFollowupOutcomeChange && onOrderFollowupOutcomeChange('ORDER_PLACED')}
                  className={`px-2 py-2.5 rounded-lg border-solid text-left cursor-pointer transition-colors ${
                    orderFollowupOutcome === 'ORDER_PLACED'
                      ? 'border-2 border-emerald-600 bg-emerald-500/10'
                      : 'border border-line bg-surface hover:bg-raised'
                  }`}
                >
                  <div className={`text-[12.5px] font-bold ${orderFollowupOutcome === 'ORDER_PLACED' ? 'text-emerald-700 dark:text-emerald-300' : 'text-ink'}`}>
                    🛒 Order Confirmed
                  </div>
                  <div className="text-[10.5px] text-muted mt-0.5">Booking sales order today</div>
                </button>
                <button
                  type="button"
                  onClick={() => onOrderFollowupOutcomeChange && onOrderFollowupOutcomeChange('NO_ORDER')}
                  className={`px-2 py-2.5 rounded-lg border-solid text-left cursor-pointer transition-colors ${
                    orderFollowupOutcome === 'NO_ORDER'
                      ? 'border-2 border-amber-600 bg-amber-500/10'
                      : 'border border-line bg-surface hover:bg-raised'
                  }`}
                >
                  <div className={`text-[12.5px] font-bold ${orderFollowupOutcome === 'NO_ORDER' ? 'text-amber-800 dark:text-amber-300' : 'text-ink'}`}>
                    📦 Stock Full / No Order
                  </div>
                  <div className="text-[10.5px] text-muted mt-0.5">Sufficient stock in godown</div>
                </button>
                <button
                  type="button"
                  onClick={() => onOrderFollowupOutcomeChange && onOrderFollowupOutcomeChange('RESCHEDULED')}
                  className={`px-2 py-2.5 rounded-lg border-solid text-left cursor-pointer transition-colors ${
                    orderFollowupOutcome === 'RESCHEDULED'
                      ? 'border-2 border-sky-600 bg-sky-500/10'
                      : 'border border-line bg-surface hover:bg-raised'
                  }`}
                >
                  <div className={`text-[12.5px] font-bold ${orderFollowupOutcome === 'RESCHEDULED' ? 'text-sky-700 dark:text-sky-300' : 'text-ink'}`}>
                    📅 Re-visit Scheduled
                  </div>
                  <div className="text-[10.5px] text-muted mt-0.5">Discussion done / follow-up due</div>
                </button>
                <button
                  type="button"
                  onClick={() => onOrderFollowupOutcomeChange && onOrderFollowupOutcomeChange('CLOSED')}
                  className={`px-2 py-2.5 rounded-lg border-solid text-left cursor-pointer transition-colors ${
                    orderFollowupOutcome === 'CLOSED'
                      ? 'border-2 border-slate-500 bg-raised'
                      : 'border border-line bg-surface hover:bg-raised'
                  }`}
                >
                  <div className={`text-[12.5px] font-bold ${orderFollowupOutcome === 'CLOSED' ? 'text-ink' : 'text-muted'}`}>
                    ⏳ Closed / Busy
                  </div>
                  <div className="text-[10.5px] text-muted mt-0.5">Counter closed or owner busy</div>
                </button>
              </div>
            </div>

            {/* When Order is Placed / Confirmed */}
            {orderFollowupOutcome === 'ORDER_PLACED' && (
              <>
                {/* Order Pipeline Stage */}
                <div className="mb-3">
                  <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                    Order to Delivery Stage (S01 - S13) *
                  </label>
                  <select
                    className={styles.formSelect}
                    value={orderDeliveryStage}
                    onChange={(e) => onOrderDeliveryStageChange && onOrderDeliveryStageChange(e.target.value)}
                  >
                    {orderDeliveryStages.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>

                <div className="mb-3">
                  <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                    Order Status *
                  </label>
                  <select
                    className={styles.formSelect}
                    value={orderStatus}
                    onChange={(e) => onOrderStatusChange && onOrderStatusChange(e.target.value)}
                  >
                    <option value="Order Confirmed & Placed">Order Confirmed & Placed</option>
                    <option value="Advance Payment Received">Advance Payment Received</option>
                    <option value="Quotation Pending">Quotation Pending</option>
                    <option value="Sample Order Placed">Sample Order Placed</option>
                    <option value="Under Negotiation / Review">Under Negotiation / Review</option>
                  </select>
                </div>

                <div className="mt-3.5">
                  <div className="flex justify-between items-center mb-2">
                    <label className="text-[12.5px] font-bold text-ink">
                      Order Products & Pricing (Search & Select from Catalog) *
                    </label>
                    <button
                      type="button"
                      className={styles.addItemBtn}
                      onClick={handleAddOrderItem}
                      title="Add product row"
                    >
                      <Plus size={14} aria-hidden="true" />
                      Add Product
                    </button>
                  </div>

                  <div className="flex flex-col gap-2">
                    {(orderItems || []).map((item, idx) => (
                      <div key={idx} className={styles.orderItemCard}>
                        <div className={styles.orderItemCardTop}>
                          <div className="flex-1 min-w-0">
                            <SearchableProductSelect
                              products={availableProducts}
                              value={item.productName}
                              onChange={(val) => {
                                const prodObj = (typeof val === 'object' && val !== null) ? val : null;
                                const prodName = prodObj?.name || (typeof val === 'string' ? val : '');
                                const prodPrice = prodObj?.price != null && prodObj?.price !== '' ? Number(prodObj.price) : null;

                                handleUpdateOrderItemFields(idx, {
                                  productName: prodName,
                                  ...(prodPrice != null ? { price: prodPrice } : {})
                                });
                              }}
                              placeholder="Search & select product from catalog..."
                              showPrice={true}
                            />
                          </div>
                          {(orderItems || []).length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveOrderItem(idx)}
                              className="bg-transparent border-0 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer p-1 rounded flex items-center justify-center shrink-0"
                              aria-label="Remove item"
                            >
                              <Trash2 size={15} aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        <div className={styles.orderItemCardBottom}>
                          <div>
                            <label className={styles.orderItemFieldLabel}>Qty (Units)</label>
                            <input
                              type="number"
                              min="1"
                              className={styles.orderItemMiniInput}
                              value={item.quantity}
                              onChange={(e) => handleUpdateOrderItem(idx, 'quantity', e.target.value)}
                            />
                          </div>
                          <div>
                            <label className={styles.orderItemFieldLabel}>Rate / Price (₹)</label>
                            <input
                              type="number"
                              min="0"
                              className={styles.orderItemMiniInput}
                              value={item.price}
                              onChange={(e) => handleUpdateOrderItem(idx, 'price', e.target.value)}
                            />
                          </div>
                          <div>
                            <label className={styles.orderItemFieldLabel}>Item Total</label>
                            <div className={`${styles.orderItemLineTotal} tabular-nums`}>
                              ₹{((Number(item.quantity) || 0) * (Number(item.price) || 0)).toLocaleString('en-IN')}
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {orderTotalAmount > 0 && (
                    <div className="text-right mt-2.5 text-[13px] font-bold text-ink px-2.5 py-1.5 bg-raised rounded-md border border-solid border-line tabular-nums">
                      Estimated Order Total: <span className="text-emerald-600 dark:text-emerald-400 text-[15px]">₹{orderTotalAmount.toLocaleString('en-IN')}</span>
                    </div>
                  )}
                </div>

                {/* Advance Payment Details */}
                <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-xs font-bold text-ink block mb-1">
                      Advance Collected (₹)
                    </label>
                    <input
                      type="number"
                      min="0"
                      className={styles.textInput}
                      placeholder="₹ 0.00"
                      value={advancePayment}
                      onChange={(e) => onAdvancePaymentChange && onAdvancePaymentChange(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-ink block mb-1">
                      Payment Mode
                    </label>
                    <select
                      className={styles.formSelect}
                      value={paymentMode}
                      onChange={(e) => onPaymentModeChange && onPaymentModeChange(e.target.value)}
                    >
                      <option value="UPI">UPI / QR Code</option>
                      <option value="NEFT">Bank Transfer (NEFT/RTGS)</option>
                      <option value="Cheque">Cheque</option>
                      <option value="Cash">Cash</option>
                    </select>
                  </div>
                </div>
              </>
            )}

            {/* When Stock is Full / No Order */}
            {orderFollowupOutcome === 'NO_ORDER' && (
              <div className="mt-3 p-3 bg-amber-500/10 rounded-lg border border-solid border-amber-500/25">
                <div className="mb-2.5">
                  <label className="text-xs font-bold text-amber-800 dark:text-amber-300 block mb-1">
                    Reason for No Order *
                  </label>
                  <select
                    className={styles.formSelect}
                    value={noOrderReason}
                    onChange={(e) => onNoOrderReasonChange && onNoOrderReasonChange(e.target.value)}
                  >
                    <option value="SUFFICIENT_STOCK">Sufficient Stock in Godown</option>
                    <option value="PRICE_COMPETITOR">Price Discrepancy / Competitor Scheme</option>
                    <option value="SEASON_SLUMP">Off-season / Slow Retail Demand</option>
                    <option value="PAYMENT_HOLD">Previous Payment Clearance Pending</option>
                    <option value="OTHER">Other Commercial Reason</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-amber-800 dark:text-amber-300 block mb-1">
                    Next Expected Requirement Date
                  </label>
                  <input
                    type="date"
                    className={styles.textInput}
                    value={nextRequirementDate}
                    onChange={(e) => onNextRequirementDateChange && onNextRequirementDateChange(e.target.value)}
                  />
                </div>
              </div>
            )}

            {/* When Re-visit is Scheduled */}
            {orderFollowupOutcome === 'RESCHEDULED' && (
              <div className="mt-3 p-3 bg-sky-500/10 rounded-lg border border-solid border-sky-500/25">
                <div className="mb-2.5">
                  <label className="text-xs font-bold text-sky-700 dark:text-sky-300 block mb-1">
                    Re-visit Scheduled Reason *
                  </label>
                  <select
                    className={styles.formSelect}
                    value={noOrderReason}
                    onChange={(e) => onNoOrderReasonChange && onNoOrderReasonChange(e.target.value)}
                  >
                    <option value="KEY_PERSON_ABSENT">Key Decision Maker Absent / In Travel</option>
                    <option value="DISCUSSION_PENDING">Product Demonstration / Quotation Requested</option>
                    <option value="PAYMENT_ARRANGEMENT">Arranging Advance / Credit Approval</option>
                    <option value="OTHER">Follow-up Discussion Pending</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-sky-700 dark:text-sky-300 block mb-1">
                    Re-visit Date & Time (IST) *
                  </label>
                  <input
                    type="datetime-local"
                    className={styles.textInput}
                    value={nextFollowup}
                    onChange={(e) => onNextFollowupChange(e.target.value)}
                  />
                  <div className={`${styles.quickPresetRow} mt-1.5!`}>
                    <button type="button" onClick={() => onNextFollowupChange(buildISTFollowupPreset(1))}>+1 Day (11 AM)</button>
                    <button type="button" onClick={() => onNextFollowupChange(buildISTFollowupPreset(3))}>+3 Days (11 AM)</button>
                    <button type="button" onClick={() => onNextFollowupChange(buildISTFollowupPreset(7))}>Next Week</button>
                  </div>
                </div>
              </div>
            )}

            {/* When Counter is Closed */}
            {orderFollowupOutcome === 'CLOSED' && (
              <div className="mt-3 p-3 bg-raised rounded-lg border border-solid border-line">
                <label className="text-xs font-bold text-muted block mb-1">
                  Counter / Shop Status *
                </label>
                <select
                  className={styles.formSelect}
                  value={noOrderReason}
                  onChange={(e) => onNoOrderReasonChange && onNoOrderReasonChange(e.target.value)}
                >
                  <option value="SHOP_CLOSED">Premises / Shop Shutter Closed</option>
                  <option value="OWNER_BUSY">Owner Busy / Refused Discussion</option>
                  <option value="RELOCATED">Address Relocated / Contact Changed</option>
                  <option value="UNREACHABLE">Phone Unreachable / Not Attending</option>
                </select>
              </div>
            )}

            <div className="mt-3">
              <div className="flex justify-between items-center mb-1.5">
                <label className="text-[12.5px] font-bold text-ink">Order Discussion & Notes</label>
                <button
                  type="button"
                  className={`${styles.walkinBtn} ${isListening ? 'bg-rose-500/15! border-rose-500/35! text-rose-700! dark:text-rose-300!' : ''}`}
                  onClick={onToggleVoice}
                >
                  {isListening ? <MicOff size={13} aria-hidden="true" /> : <Mic size={13} aria-hidden="true" />}
                  {isListening ? 'Listening...' : 'Voice-to-Text'}
                </button>
              </div>
              <textarea
                rows={2}
                className={styles.textareaInput}
                value={discussionNotes}
                onChange={(e) => onDiscussionNotesChange(e.target.value)}
                placeholder="Commitments, expected delivery date, transporter preference, market feedback..."
              />
            </div>
          </div>
        )}

        {/* 4C. SERVICE & COMPLAINT ISSUES (PARTY MASTER VS END CUSTOMER) */}
        {visitType === 'Service for NSMLR Product' && (
          <div className="mt-3.5">
            <div className={styles.locationFetchNotice}>
              <span>GPS Location will be fetched automatically before submit</span>
              <div className="flex gap-1.5 text-sky-600 dark:text-sky-400">
                <Navigation size={15} aria-hidden="true" />
                <MapPin size={15} aria-hidden="true" />
              </div>
            </div>

            {/* Target Scope Switcher (Party vs End Customer) */}
            <div className="mb-3">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Whose Complaint / Service Issue is this? *
              </label>
              <div className={styles.complaintScopeSelector}>
                <button
                  type="button"
                  className={styles.complaintScopePill}
                  data-active={complaintTargetType === 'PARTY_MASTER'}
                  onClick={() => onComplaintTargetTypeChange && onComplaintTargetTypeChange('PARTY_MASTER')}
                >
                  <Building2 size={16} aria-hidden="true" />
                  <span>🏢 Party Master (Dealer)</span>
                </button>
                <button
                  type="button"
                  className={styles.complaintScopePill}
                  data-active={complaintTargetType === 'END_CUSTOMER'}
                  onClick={() => onComplaintTargetTypeChange && onComplaintTargetTypeChange('END_CUSTOMER')}
                >
                  <User size={16} aria-hidden="true" />
                  <span>🚜 End Customer (Farmer)</span>
                </button>
              </div>
            </div>

            {/* Machine & Chassis Details */}
            <div className="p-3 bg-raised rounded-[10px] border border-solid border-line mb-3.5">
              <div className="text-xs font-bold text-sky-700 dark:text-sky-300 mb-2">
                {complaintTargetType === 'END_CUSTOMER' ? '🚜 Machine & Owner Identification' : '🏢 Dealership Identification'}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[11.5px] font-semibold text-muted block mb-1">
                    Product / Machine Model *
                  </label>
                  <input
                    type="text"
                    className={styles.textInput}
                    placeholder="e.g. Rotary Tiller 7ft / Laser Leveler"
                    value={complaintProductName}
                    onChange={(e) => onComplaintProductNameChange && onComplaintProductNameChange(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[11.5px] font-semibold text-muted block mb-1">
                    Chassis / Serial Number
                  </label>
                  <input
                    type="text"
                    className={styles.textInput}
                    placeholder="e.g. NS-RT-2026-089"
                    value={complaintChassisSerial}
                    onChange={(e) => onComplaintChassisSerialChange && onComplaintChassisSerialChange(e.target.value.toUpperCase())}
                  />
                </div>
              </div>
            </div>

            {/* Complaint Ticket Stage */}
            <div className="mb-3">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Complaint Ticket Stage (C01 - C06) *
              </label>
              <select
                className={styles.formSelect}
                value={complaintStage}
                onChange={(e) => onComplaintStageChange && onComplaintStageChange(e.target.value)}
              >
                <option value="C04 - On-Site Execution & Digital Job Card">C04 - On-Site Execution & Digital Job Card</option>
                <option value="C05 - Customer Verification & Sign-off">C05 - Customer Verification & Sign-off</option>
                <option value="C01 - Ticket Generation & Logging">C01 - Ticket Generation & Logging</option>
                <option value="C02 - RCA & Resolution Path">C02 - RCA & Resolution Path</option>
                <option value="C03 - Service Engineer Deputation">C03 - Service Engineer Deputation</option>
                <option value="C06 - Audit & Closure">C06 - Audit & Closure</option>
              </select>
            </div>

            {/* Work Resolution Outcome */}
            <div className="mb-3">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Resolution Outcome *
              </label>
              <div className={styles.modeGrid}>
                <button
                  type="button"
                  className={styles.modeTile}
                  aria-pressed={workOutcome === 'WORK_DONE'}
                  onClick={() => onWorkOutcomeChange('WORK_DONE')}
                >
                  <ShieldCheck size={16} aria-hidden="true" />
                  <strong>Work Completed</strong>
                  <small>Issue fixed on site</small>
                </button>
                <button
                  type="button"
                  className={styles.modeTile}
                  aria-pressed={workOutcome === 'WORK_INCOMPLETE'}
                  onClick={() => onWorkOutcomeChange('WORK_INCOMPLETE')}
                >
                  <Clock size={16} aria-hidden="true" />
                  <strong>Parts Pending / Incomplete</strong>
                  <small>Requires revisit</small>
                </button>
              </div>
            </div>

            <div className="mb-3">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Status Description *
              </label>
              <select
                className={styles.formSelect}
                value={serviceStatus}
                onChange={(e) => onServiceStatusChange && onServiceStatusChange(e.target.value)}
              >
                <option value="">Please select</option>
                <option value="Issue Solved / Machine Ready">Issue Solved / Machine Ready</option>
                <option value="Under Observation">Under Observation</option>
                <option value="Spare Part Replacement Required">Spare Part Replacement Required</option>
                <option value="Customer Confirmation Pending">Customer Confirmation Pending</option>
                <option value="Unresolved / Escalated to Plant">Unresolved / Escalated to Plant</option>
              </select>
            </div>

            <div className="mb-3.5">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Service Engineer Remarks *
              </label>
              <textarea
                rows={2}
                className={styles.textareaInput}
                placeholder="RCA findings, parts replaced, work carried out..."
                value={serviceRemark}
                onChange={(e) => onServiceRemarkChange && onServiceRemarkChange(e.target.value)}
              />
            </div>

            <div className="mb-3.5">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Solved Proof / Job Card Photo *
              </label>
              <label className={styles.photoProofBox}>
                <Camera size={26} color="var(--spc-view-info)" aria-hidden="true" />
                <span className="text-[13px] font-bold text-sky-600 dark:text-sky-400">
                  {isWatermarking ? 'Stamping Watermark...' : 'Add Photo!'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={onCapturePhoto}
                  className="hidden"
                  disabled={isWatermarking}
                />
              </label>

              {photos.length > 0 && (
                <div className={`${styles.photoStrip} mt-2.5`}>
                  {photos.map((p, idx) => (
                    <div key={idx} className={styles.photoThumb}>
                      <img src={p.url} alt={`Service proof ${idx + 1}`} />
                      <button type="button" className={styles.photoRemove} aria-label={`Remove photo ${idx + 1}`} onClick={() => onRemovePhoto(idx)}>
                        <X size={11} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.toggleContainer}>
              <span className="text-[13px] font-bold text-ink">
                Follow Up Required {isComplaintIncomplete ? '(Mandatory)' : ''}
              </span>
              <label className={styles.switchToggle}>
                <input
                  type="checkbox"
                  checked={hasFollowUp || isComplaintIncomplete}
                  onChange={(e) => onHasFollowUpChange && onHasFollowUpChange(e.target.checked)}
                />
                <span className={styles.switchSlider}></span>
              </label>
            </div>

            {(hasFollowUp || isComplaintIncomplete) && (
              <div className="mt-2.5 p-2.5 bg-raised rounded-lg border border-solid border-line">
                <label className="text-[11.5px] font-semibold text-muted block mb-1">
                  Follow-up Date & Time (IST) *
                </label>
                <input
                  type="datetime-local"
                  className={styles.textInput}
                  value={nextFollowup}
                  onChange={(e) => onNextFollowupChange(e.target.value)}
                />
              </div>
            )}
          </div>
        )}

        {/* 4D. MATERIAL CHECKING WORKFLOW */}
        {visitType === 'Material Checking and Receiving' && (
          <div className="mt-3.5">
            <div className={styles.locationFetchNotice}>
              <span>Delivery location validation active</span>
              <MapPin size={15} color="var(--spc-view-info)" aria-hidden="true" />
            </div>

            <div className="mb-3">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Inspection Status *
              </label>
              <select
                className={styles.formSelect}
                value={materialStatus}
                onChange={(e) => onMaterialStatusChange && onMaterialStatusChange(e.target.value)}
              >
                <option value="Material Received OK">Material Received OK & Verified</option>
                <option value="Shortage Reported">Shortage / Partial Material Received</option>
                <option value="Damage Reported">Damaged Goods Reported</option>
                <option value="Return / Rejected">Rejected / Discrepancy Found</option>
              </select>
            </div>

            <div className="mb-3">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Challan / Invoice Number
              </label>
              <input
                type="text"
                className={styles.textInput}
                placeholder="e.g. INV-2026-9021 or Challan No."
                value={materialChallanNo}
                onChange={(e) => onMaterialChallanNoChange && onMaterialChallanNoChange(e.target.value)}
              />
            </div>

            <div className="mb-3.5">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Challan / POD Photo Proof
              </label>
              <label className={styles.photoProofBox}>
                <Camera size={26} color="var(--spc-view-info)" aria-hidden="true" />
                <span className="text-[13px] font-bold text-sky-600 dark:text-sky-400">
                  {isWatermarking ? 'Stamping Watermark...' : 'Upload POD / Challan Photo'}
                </span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={onCapturePhoto}
                  className="hidden"
                  disabled={isWatermarking}
                />
              </label>

              {photos.length > 0 && (
                <div className={`${styles.photoStrip} mt-2.5`}>
                  {photos.map((p, idx) => (
                    <div key={idx} className={styles.photoThumb}>
                      <img src={p.url} alt={`POD proof ${idx + 1}`} />
                      <button type="button" className={styles.photoRemove} aria-label={`Remove photo ${idx + 1}`} onClick={() => onRemovePhoto(idx)}>
                        <X size={11} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-3">
              <label className="text-[12.5px] font-bold text-ink block mb-1.5">
                Inspection Notes / Observations
              </label>
              <textarea
                rows={2}
                className={styles.textareaInput}
                value={discussionNotes}
                onChange={(e) => onDiscussionNotesChange(e.target.value)}
                placeholder="Material condition, seal integrity, unloading remarks..."
              />
            </div>
          </div>
        )}

        {/* 5. Collapsible Advanced Settings (Custom Forms) */}
        {customForms?.length > 0 && (
          <div className="mt-4 border-t border-dashed border-line pt-2.5">
            <button
              type="button"
              onClick={() => setShowAdvancedPipeline(prev => !prev)}
              className="bg-transparent border-0 text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer flex items-center gap-1 p-0"
            >
              <span>{showAdvancedPipeline ? '▼ Hide Assigned Custom Form' : '▶ Attach Assigned Custom Form'}</span>
            </button>

            {showAdvancedPipeline && (
              <div className="mt-2.5 p-3 bg-raised rounded-lg border border-solid border-line">
                <span className={styles.sectionLabel}>Select Custom Form</span>
                <select className={styles.formSelect} value={selectedFormId} onChange={(e) => onSelectedFormChange(e.target.value)}>
                  {customForms.map((f) => (
                    <option key={f.id} value={f.id}>{f.title} ({f.data_type})</option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {/* 6. Big Orange / Red Action Button (CHECK OUT) */}
        <div className="mt-5">
          <button
            type="button"
            className={styles.orangeCheckOutBtn}
            onClick={onCompleteCheckOut}
          >
            <CheckCircle2 size={18} aria-hidden="true" />
            CHECK OUT
          </button>
        </div>
      </div>
    </div>
  );
});
