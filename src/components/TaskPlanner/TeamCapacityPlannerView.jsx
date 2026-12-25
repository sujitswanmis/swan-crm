'use client';

import React, { useState } from 'react';
import {
  Users, Clock, AlertTriangle, CheckCircle2, ChevronDown, ChevronRight,
  Plus, Shield, User, Sparkles
} from 'lucide-react';

export default function TeamCapacityPlannerView({
  teamCapacity = [],
  selectedDate = '',
  loading = false,
  onAssignTaskToMember
}) {
  const [expandedEmails, setExpandedEmails] = useState(new Set());

  const toggleExpand = (email) => {
    setExpandedEmails(prev => {
      const next = new Set(prev);
      if (next.has(email)) next.delete(email);
      else next.add(email);
      return next;
    });
  };

  if (loading) {
    return (
      <div className="text-center py-12 px-4 text-muted text-sm">
        Loading team capacity radar...
      </div>
    );
  }

  if (teamCapacity.length === 0) {
    return (
      <div className="crm-saas-card py-12 px-6 text-center text-muted">
        <Users size={36} className="text-muted mb-3 mx-auto" />
        <h4 className="m-0 mb-1.5 text-base font-semibold text-ink tabular-nums">No Team Planner Activity on {selectedDate}</h4>
        <p className="m-0 text-sm text-muted">
          Team members have not yet scheduled tasks for this date, or no reporting members found.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header Summary */}
      <div className="crm-saas-card px-5 py-4 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2.5">
          <Users size={20} className="shrink-0 text-[var(--task-accent)]" />
          <div>
            <h4 className="m-0 text-base font-semibold text-ink tabular-nums">
              Team Workload &amp; Bandwidth Radar ({selectedDate})
            </h4>
            <p className="m-0 text-xs text-muted">
              Standard 8-Hour Workday Capacity Analysis per Employee
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs text-ink flex-wrap">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--task-info)]" />
            <span>Light (&lt;4h)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--task-success)]" />
            <span>Balanced (4–8h)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[var(--task-danger)]" />
            <span>Overloaded (&gt;8h)</span>
          </div>
        </div>
      </div>

      {/* Team Member Cards Grid */}
      <div className="flex flex-col gap-3">
        {teamCapacity.map((member) => {
          const isExpanded = expandedEmails.has(member.employee_email);
          const estHours = member.estimated_hours || 0;
          const pctOf8Hours = Math.min(100, Math.round((estHours / 8) * 100));

          let barColorClass = 'bg-[var(--task-success)]';
          let badgeClass = 'bg-[var(--task-success-bg)] text-[var(--task-success)] border-[var(--task-success-border)]';
          let statusLabel = 'Balanced Capacity';
          if (member.workload_status === 'OVERLOADED') {
            barColorClass = 'bg-[var(--task-danger)]';
            badgeClass = 'bg-[var(--task-danger-bg)] text-[var(--task-danger)] border-[var(--task-danger-border)]';
            statusLabel = 'Overloaded (>8 hrs)';
          } else if (member.workload_status === 'LIGHT') {
            barColorClass = 'bg-[var(--task-info)]';
            badgeClass = 'bg-[var(--task-info-bg)] text-[var(--task-info)] border-[var(--task-info-border)]';
            statusLabel = 'Available Bandwidth (<4 hrs)';
          }

          return (
            <div
              key={member.employee_email}
              className="crm-saas-card overflow-hidden"
            >
              {/* Member Summary Row */}
              <div
                className={`px-5 py-4 flex items-center justify-between flex-wrap gap-4 cursor-pointer transition ${
                  isExpanded ? 'bg-raised' : 'bg-transparent hover:bg-raised/60'
                }`}
                onClick={() => toggleExpand(member.employee_email)}
              >
                {/* Left: Avatar + Name + Department */}
                <div className="flex items-center gap-3 min-w-0 sm:min-w-[220px]">
                  <div
                    className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0 bg-[var(--task-accent-bg)] text-[var(--task-accent)]"
                  >
                    {member.employee_name ? member.employee_name.charAt(0).toUpperCase() : 'E'}
                  </div>
                  <div className="min-w-0">
                    <h5 className="m-0 text-sm font-semibold text-ink truncate">
                      {member.employee_name}
                    </h5>
                    <p className="m-0 text-xs text-muted truncate">
                      {member.department || 'Operations'} • {member.employee_email}
                    </p>
                  </div>
                </div>

                {/* Middle: Workload Capacity Bar */}
                <div className="flex-1 min-w-0 sm:min-w-[200px] sm:max-w-[300px]">
                  <div className="flex justify-between text-xs mb-1 tabular-nums">
                    <span className="font-semibold text-ink">{estHours} hrs planned</span>
                    <span className="text-muted">{pctOf8Hours}% of 8h day</span>
                  </div>
                  <div className="h-2 rounded-full overflow-hidden bg-[var(--task-track)]">
                    <div
                      style={{ width: `${pctOf8Hours}%` }}
                      className={`h-full transition-all duration-300 ${barColorClass}`}
                    />
                  </div>
                </div>

                {/* Right: Status Badge + Task Count + Chevron */}
                <div className="flex items-center gap-4">
                  <span
                    className={`${badgeClass} border border-solid text-xs font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1`}
                  >
                    {member.workload_status === 'OVERLOADED' && <AlertTriangle size={12} className="shrink-0" />}
                    <span>{statusLabel}</span>
                  </span>

                  <div className="text-right text-xs tabular-nums">
                    <div className="font-semibold text-ink">
                      {member.completed_tasks}/{member.total_tasks} Done
                    </div>
                    <div className="text-[11px] text-muted">
                      {member.completion_rate}% Achieved
                    </div>
                  </div>

                  <div className="text-muted">
                    {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                  </div>
                </div>
              </div>

              {/* Expanded Tasks List */}
              {isExpanded && (
                <div className="px-5 py-4 border-0 border-t border-solid border-line bg-raised flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap mb-1">
                    <span className="text-xs font-semibold text-muted tabular-nums">
                      Scheduled Tasks for {member.employee_name} ({member.tasks.length}):
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAssignTaskToMember(member);
                      }}
                      className="crm-saas-btn-primary py-1.5 px-3 text-xs cursor-pointer inline-flex items-center gap-1"
                    >
                      <Plus size={13} /> Assign Task
                    </button>
                  </div>

                  {member.tasks.map(t => (
                    <div
                      key={t.id}
                      className="px-3.5 py-2.5 rounded-lg border border-solid border-line bg-surface flex items-center justify-between gap-3 flex-wrap text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            t.status === 'COMPLETED' ? 'bg-[var(--task-success)]' : 'bg-[var(--task-warning)]'
                          }`}
                        />
                        <span className={`font-medium ${t.status === 'COMPLETED' ? 'text-muted' : 'text-ink'}`}>
                          {t.title}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-muted tabular-nums shrink-0">
                        {t.time_slot_start && <span>{t.time_slot_start}</span>}
                        <span>{t.estimated_minutes}m</span>
                        <span className={`font-semibold ${t.status === 'COMPLETED' ? 'text-[var(--task-success)]' : 'text-[var(--task-info)]'}`}>
                          {t.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
