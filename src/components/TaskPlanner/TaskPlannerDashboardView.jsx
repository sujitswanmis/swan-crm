'use client';

import React, { useMemo } from 'react';
import {
  BarChart3, CheckCircle2, Clock, AlertCircle, ArrowUpRight, TrendingUp,
  Layers, UserCheck, MessageSquare, Phone, Users, Mail, Flame, Target,
  CalendarCheck, ArrowRight, Zap, RefreshCw, Sparkles, PieChart
} from 'lucide-react';

export default function TaskPlannerDashboardView({
  tasks = [],
  analytics = null,
  loading = false,
  dateLabel = '',
  onTabChange,
  onRefresh
}) {
  // Compute analytics dynamically from active tasks if analytics prop is not fully populated
  const stats = useMemo(() => {
    if (analytics && analytics.total !== undefined) {
      return analytics;
    }

    const total = tasks.length;
    const completed = tasks.filter(t => t.status === 'COMPLETED').length;
    const inProgress = tasks.filter(t => t.status === 'IN_PROGRESS').length;
    const carriedForward = tasks.filter(t => t.status === 'CARRIED_FORWARD').length;
    const planned = tasks.filter(t => t.status === 'PLANNED').length;

    const totalEstMinutes = tasks.reduce((sum, t) => sum + (t.estimated_minutes || 0), 0);
    const totalActMinutes = tasks.reduce((sum, t) => sum + (t.actual_minutes || 0), 0);
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;

    const inwardTasks = tasks.filter(t => t.requested_by_name && t.requested_by_name.trim() !== '').length;
    const selfTasks = total - inwardTasks;

    const channels = {
      VERBAL: tasks.filter(t => t.requested_by_channel === 'VERBAL').length,
      WHATSAPP: tasks.filter(t => t.requested_by_channel === 'WHATSAPP').length,
      MEETING: tasks.filter(t => t.requested_by_channel === 'MEETING').length,
      PHONE: tasks.filter(t => t.requested_by_channel === 'PHONE').length,
      EMAIL: tasks.filter(t => t.requested_by_channel === 'EMAIL').length,
      OTHER: tasks.filter(t => !['VERBAL', 'WHATSAPP', 'MEETING', 'PHONE', 'EMAIL'].includes(t.requested_by_channel) && t.requested_by_name).length
    };

    const priorities = {
      URGENT_IMPORTANT: tasks.filter(t => t.priority === 'URGENT_IMPORTANT').length,
      IMPORTANT_NOT_URGENT: tasks.filter(t => t.priority === 'IMPORTANT_NOT_URGENT').length,
      URGENT_NOT_IMPORTANT: tasks.filter(t => t.priority === 'URGENT_NOT_IMPORTANT').length,
      NOT_URGENT_NOT_IMPORTANT: tasks.filter(t => t.priority === 'NOT_URGENT_NOT_IMPORTANT').length
    };

    return {
      total,
      completed,
      inProgress,
      carriedForward,
      planned,
      totalEstMinutes,
      totalActMinutes,
      completionRate,
      selfTasks,
      inwardTasks,
      channels,
      priorities
    };
  }, [tasks, analytics]);

  const estHours = (stats.totalEstMinutes / 60).toFixed(1);
  const actHours = (stats.totalActMinutes / 60).toFixed(1);
  const timeDiff = (stats.totalEstMinutes - stats.totalActMinutes) / 60;

  const selfPercent = stats.total > 0 ? Math.round((stats.selfTasks / stats.total) * 100) : 0;
  const inwardPercent = stats.total > 0 ? Math.round((stats.inwardTasks / stats.total) * 100) : 0;

  // Health Score Rating
  const healthLabel = useMemo(() => {
    if (stats.completionRate >= 80) return { text: 'Outstanding Efficiency', badgeClass: 'bg-[var(--task-success-bg)] text-[var(--task-success)] border-[var(--task-success-border)]' };
    if (stats.completionRate >= 50) return { text: 'On Track', badgeClass: 'bg-[var(--task-info-bg)] text-[var(--task-info)] border-[var(--task-info-border)]' };
    if (stats.total === 0) return { text: 'No Tasks Scheduled', badgeClass: 'bg-raised text-muted border-line' };
    return { text: 'Needs Execution Focus', badgeClass: 'bg-[var(--task-warning-bg)] text-[var(--task-warning)] border-[var(--task-warning-border)]' };
  }, [stats.completionRate, stats.total]);

  if (loading) {
    return (
      <div className="text-center py-16 px-4 text-muted text-sm">
        <RefreshCw size={24} className="animate-spin mx-auto mb-2" />
        <div>Compiling task planner analytics...</div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2.5 w-full min-w-0">
      {/* Row 1: 4 Crisp High-Density KPI Cards */}
      <div className="lux-stagger grid grid-cols-2 lg:grid-cols-4 gap-2 md:gap-2.5">
        {/* Total Tasks */}
        <div className="crm-saas-card p-2.5 md:px-3.5 md:py-2.5 flex flex-col justify-between">
          <div className="flex justify-between items-center gap-2">
            <span className="text-xs md:text-[11.5px] font-semibold text-muted">Planned Workload</span>
            <div className="p-1 rounded-md bg-raised text-muted shrink-0">
              <CalendarCheck size={14} />
            </div>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2 flex-wrap tabular-nums">
            <span className="text-lg md:text-xl font-bold text-ink">{stats.total}</span>
            <span className="text-xs md:text-[11px] text-muted">
              <strong className="text-ink">{estHours}h</strong> ({stats.totalEstMinutes}m)
            </span>
          </div>
        </div>

        {/* Completed Rate */}
        <div className="crm-saas-card p-2.5 md:px-3.5 md:py-2.5 flex flex-col justify-between">
          <div className="flex justify-between items-center flex-wrap md:flex-nowrap gap-1 md:gap-2">
            <span className="text-xs md:text-[11.5px] font-semibold text-[var(--task-success)]">Completed Tasks</span>
            <span className={`${healthLabel.badgeClass} border border-solid px-1.5 py-0.5 rounded text-[10px] font-semibold truncate max-w-[130px]`}>
              ● {healthLabel.text}
            </span>
          </div>
          <div className="mt-1">
            <div className="flex items-baseline gap-1.5 tabular-nums">
              <span className="text-lg md:text-xl font-bold text-[var(--task-success)]">
                {stats.completed}
              </span>
              <span className="text-xs font-semibold text-[var(--task-success)]">
                ({stats.completionRate}%)
              </span>
            </div>
            <div className="h-1.5 rounded-full overflow-hidden mt-1 bg-[var(--task-success-bg)]">
              <div style={{ width: `${stats.completionRate}%` }} className="h-full rounded-full bg-[var(--task-success)] transition-all duration-300" />
            </div>
          </div>
        </div>

        {/* In Progress */}
        <div className="crm-saas-card p-2.5 md:px-3.5 md:py-2.5 flex flex-col justify-between">
          <div className="flex justify-between items-center gap-2">
            <span className="text-xs md:text-[11.5px] font-semibold text-[var(--task-warning)]">In Progress</span>
            <div className="p-1 rounded-md bg-[var(--task-warning-bg)] text-[var(--task-warning)] shrink-0">
              <Clock size={14} />
            </div>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-lg md:text-xl font-bold text-[var(--task-warning)] tabular-nums">
              {stats.inProgress}
            </span>
            <span className="text-xs md:text-[11px] text-muted">Active execution</span>
          </div>
        </div>

        {/* Carried Forward */}
        <div className="crm-saas-card p-2.5 md:px-3.5 md:py-2.5 flex flex-col justify-between">
          <div className="flex justify-between items-center gap-2">
            <span className="text-xs md:text-[11.5px] font-semibold text-[var(--task-violet)]">Carried Forward</span>
            <div className="p-1 rounded-md bg-[var(--task-violet-bg)] text-[var(--task-violet)] shrink-0">
              <ArrowUpRight size={14} />
            </div>
          </div>
          <div className="mt-1 flex items-baseline justify-between gap-2 flex-wrap">
            <span className="text-lg md:text-xl font-bold text-[var(--task-violet)] tabular-nums">
              {stats.carriedForward}
            </span>
            <span className="text-xs md:text-[11px] text-muted">Rescheduled spillover</span>
          </div>
        </div>
      </div>

      {/* Row 2: Balanced 2x2 Bento Analytics Grid (zero orphan gap) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 md:gap-2.5">
        {/* Card 1: Time Estimation vs Actual Time Logged */}
        <div className="crm-saas-card p-2.5 md:p-3 flex flex-col justify-between">
          <div className="flex justify-between items-center mb-2">
            <div className="flex items-center gap-1.5">
              <Clock size={15} className="text-[var(--task-accent)] shrink-0" />
              <span className="text-[12.5px] font-bold text-ink">
                Time Estimation &amp; Adherence
              </span>
            </div>
            <span className="text-[10.5px] text-muted">
              Actual vs Estimated
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2 mb-2">
            <div className="p-2 rounded-lg bg-raised border border-solid border-line">
              <div className="text-[10.5px] text-muted font-medium">Planned / Estimated</div>
              <div className="text-lg font-bold text-ink mt-0.5 tabular-nums">
                {estHours} <span className="text-[11px] font-normal text-muted">hrs</span>
              </div>
              <div className="text-[10.5px] text-muted tabular-nums">{stats.totalEstMinutes} mins</div>
            </div>

            <div className="p-2 rounded-lg bg-[var(--task-accent-bg)] border border-solid border-[var(--task-accent-border)]">
              <div className="text-[10.5px] text-[var(--task-accent)] font-semibold">Actual Logged Time</div>
              <div className="text-lg font-bold text-[var(--task-accent)] mt-0.5 tabular-nums">
                {actHours} <span className="text-[11px] font-normal">hrs</span>
              </div>
              <div className="text-[10.5px] text-muted tabular-nums">{stats.totalActMinutes} mins</div>
            </div>
          </div>

          <div className="px-2.5 py-1.5 rounded-lg bg-raised text-xs md:text-[11.5px] text-muted flex flex-wrap sm:flex-nowrap items-center justify-between gap-1 sm:gap-2 tabular-nums">
            <span>Time Variance Status:</span>
            <strong className={timeDiff >= 0 ? 'text-[var(--task-success)]' : 'text-[var(--task-danger)]'}>
              {timeDiff >= 0 ? `+${timeDiff.toFixed(1)} hrs saved or pending` : `${Math.abs(timeDiff).toFixed(1)} hrs overtime`}
            </strong>
          </div>
        </div>

        {/* Card 2: Work Source Breakdown (Self vs Inward Tasks) */}
        <div className="crm-saas-card p-2.5 md:p-3 flex flex-col justify-between">
          <div className="flex justify-between items-center mb-2">
            <div className="flex items-center gap-1.5">
              <Users size={15} className="text-[var(--task-accent)] shrink-0" />
              <span className="text-[12.5px] font-bold text-ink">
                Work Source: Self vs Inward Tasks
              </span>
            </div>
            <span className="text-[10.5px] text-muted">
              Origin Breakdown
            </span>
          </div>

          {/* Stacked Ratio Bar */}
          <div className="mb-2.5">
            <div className="flex justify-between flex-wrap gap-1 text-xs md:text-[11px] font-semibold mb-1 tabular-nums">
              <span className="text-[var(--task-info)]">🙋 Self Created ({selfPercent}%)</span>
              <span className="text-[var(--task-success)]">👥 Inward / Assigned ({inwardPercent}%)</span>
            </div>
            <div className="h-2 flex rounded-full overflow-hidden bg-[var(--task-track)]">
              <div style={{ width: `${selfPercent}%` }} className="bg-[var(--task-info)] transition-all duration-300" title={`Self: ${stats.selfTasks}`} />
              <div style={{ width: `${inwardPercent}%` }} className="bg-[var(--task-success)] transition-all duration-300" title={`Inward: ${stats.inwardTasks}`} />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="px-2.5 py-2 rounded-lg bg-[var(--task-info-bg)] border border-solid border-[var(--task-info-border)]">
              <div className="text-[10.5px] text-[var(--task-info)] font-semibold">Self Planned</div>
              <div className="text-lg font-bold text-[var(--task-info)] tabular-nums">
                {stats.selfTasks} <span className="text-[10.5px] font-medium">tasks</span>
              </div>
            </div>

            <div className="px-2.5 py-2 rounded-lg bg-[var(--task-success-bg)] border border-solid border-[var(--task-success-border)]">
              <div className="text-[10.5px] text-[var(--task-success)] font-semibold">Given by Others</div>
              <div className="text-lg font-bold text-[var(--task-success)] tabular-nums">
                {stats.inwardTasks} <span className="text-[10.5px] font-medium">tasks</span>
              </div>
            </div>
          </div>
        </div>

        {/* Card 3: Inward Request Channels */}
        <div className="crm-saas-card p-2.5 md:p-3">
          <div className="flex justify-between items-center mb-2">
            <div className="flex items-center gap-1.5">
              <MessageSquare size={15} className="text-[var(--task-accent)] shrink-0" />
              <span className="text-[12.5px] font-bold text-ink">
                Inward Request Channels
              </span>
            </div>
            <span className="text-[10.5px] text-muted">
              How Work Arrives
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
            <div className="p-2 rounded-lg bg-raised border border-solid border-line text-center">
              <div className="text-xs md:text-[10.5px] text-muted">🗣️ Verbal</div>
              <div className="text-base font-bold text-ink mt-0.5 tabular-nums">
                {stats.channels?.VERBAL || 0}
              </div>
            </div>

            <div className="p-2 rounded-lg bg-[var(--task-success-bg)] border border-solid border-[var(--task-success-border)] text-center">
              <div className="text-xs md:text-[10.5px] text-[var(--task-success)]">💬 WhatsApp</div>
              <div className="text-base font-bold text-[var(--task-success)] mt-0.5 tabular-nums">
                {stats.channels?.WHATSAPP || 0}
              </div>
            </div>

            <div className="p-2 rounded-lg bg-raised border border-solid border-line text-center">
              <div className="text-xs md:text-[10.5px] text-muted">🤝 Meeting</div>
              <div className="text-base font-bold text-ink mt-0.5 tabular-nums">
                {stats.channels?.MEETING || 0}
              </div>
            </div>

            <div className="p-2 rounded-lg bg-raised border border-solid border-line text-center">
              <div className="text-xs md:text-[10.5px] text-muted">📞 Phone</div>
              <div className="text-base font-bold text-ink mt-0.5 tabular-nums">
                {stats.channels?.PHONE || 0}
              </div>
            </div>

            <div className="p-2 rounded-lg bg-raised border border-solid border-line text-center">
              <div className="text-xs md:text-[10.5px] text-muted">✉️ Email</div>
              <div className="text-base font-bold text-ink mt-0.5 tabular-nums">
                {stats.channels?.EMAIL || 0}
              </div>
            </div>

            <div className="p-2 rounded-lg bg-raised border border-solid border-line text-center">
              <div className="text-xs md:text-[10.5px] text-muted">📌 Other</div>
              <div className="text-base font-bold text-ink mt-0.5 tabular-nums">
                {stats.channels?.OTHER || 0}
              </div>
            </div>
          </div>
        </div>

        {/* Card 4: Priority & Urgency Distribution */}
        <div className="crm-saas-card p-2.5 md:p-3">
          <div className="flex justify-between items-center mb-2">
            <div className="flex items-center gap-1.5">
              <Flame size={15} className="text-[var(--task-danger)] shrink-0" />
              <span className="text-[12.5px] font-bold text-ink">
                Priority &amp; Focus Matrix
              </span>
            </div>
            <span className="text-[10.5px] text-muted">
              Eisenhower Quadrants
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {/* Urgent & Important */}
            <div className="px-2.5 py-2 rounded-lg bg-[var(--task-danger-bg)] border border-solid border-[var(--task-danger-border)] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--task-danger)] font-bold truncate">🔥 Urgent &amp; Important</div>
                <div className="text-[10px] text-muted">Do First</div>
              </div>
              <div className="text-lg font-bold text-[var(--task-danger)] tabular-nums shrink-0">
                {stats.priorities?.URGENT_IMPORTANT || 0}
              </div>
            </div>

            {/* Important Not Urgent */}
            <div className="px-2.5 py-2 rounded-lg bg-[var(--task-info-bg)] border border-solid border-[var(--task-info-border)] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--task-info)] font-bold truncate">🎯 Important, Not Urgent</div>
                <div className="text-[10px] text-muted">Schedule</div>
              </div>
              <div className="text-lg font-bold text-[var(--task-info)] tabular-nums shrink-0">
                {stats.priorities?.IMPORTANT_NOT_URGENT || 0}
              </div>
            </div>

            {/* Urgent Not Important */}
            <div className="px-2.5 py-2 rounded-lg bg-[var(--task-warning-bg)] border border-solid border-[var(--task-warning-border)] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--task-warning)] font-bold truncate">⚡ Urgent, Not Important</div>
                <div className="text-[10px] text-muted">Delegate</div>
              </div>
              <div className="text-lg font-bold text-[var(--task-warning)] tabular-nums shrink-0">
                {stats.priorities?.URGENT_NOT_IMPORTANT || 0}
              </div>
            </div>

            {/* Neither */}
            <div className="px-2.5 py-2 rounded-lg bg-raised border border-solid border-line flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] text-muted font-bold truncate">💤 Low Priority</div>
                <div className="text-[10px] text-muted">Eliminate</div>
              </div>
              <div className="text-lg font-bold text-ink tabular-nums shrink-0">
                {stats.priorities?.NOT_URGENT_NOT_IMPORTANT || 0}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
