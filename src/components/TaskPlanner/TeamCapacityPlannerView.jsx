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
      <div style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-secondary, #64748b)' }}>
        Loading team capacity radar...
      </div>
    );
  }

  if (teamCapacity.length === 0) {
    return (
      <div style={{
        background: 'var(--bg-surface, #ffffff)',
        borderRadius: '12px',
        border: '1px solid var(--border-light, #e2e8f0)',
        padding: '3rem 1.5rem',
        textAlign: 'center',
        color: 'var(--text-secondary, #64748b)'
      }}>
        <Users size={36} style={{ color: 'var(--text-secondary)', marginBottom: '0.75rem' }} />
        <h4 style={{ margin: '0 0 0.35rem', fontSize: '1rem', fontWeight: 600 }}>No Team Planner Activity on {selectedDate}</h4>
        <p style={{ margin: 0, fontSize: '0.85rem' }}>
          Team members have not yet scheduled tasks for this date, or no reporting members found.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header Summary */}
      <div className="bg-surface rounded-xl border border-line px-5 py-4 flex items-center justify-between flex-wrap gap-3 shadow-xs">
        <div className="flex items-center gap-2.5">
          <Users size={20} style={{ color: 'var(--task-accent)' }} className="shrink-0" />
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
            <span style={{ background: 'var(--task-info)' }} className="w-2 h-2 rounded-full" />
            <span>Light (&lt;4h)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span style={{ background: 'var(--task-success)' }} className="w-2 h-2 rounded-full" />
            <span>Balanced (4–8h)</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span style={{ background: 'var(--task-danger)' }} className="w-2 h-2 rounded-full" />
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

          let statusColor = 'var(--task-success)';
          let statusBg = 'var(--task-success-bg)';
          let statusLabel = 'Balanced Capacity';
          if (member.workload_status === 'OVERLOADED') {
            statusColor = 'var(--task-danger)';
            statusBg = 'var(--task-danger-bg)';
            statusLabel = 'Overloaded (>8 hrs)';
          } else if (member.workload_status === 'LIGHT') {
            statusColor = 'var(--task-info)';
            statusBg = 'var(--task-info-bg)';
            statusLabel = 'Available Bandwidth (<4 hrs)';
          }

          return (
            <div
              key={member.employee_email}
              className="bg-surface rounded-xl border border-line overflow-hidden shadow-xs"
            >
              {/* Member Summary Row */}
              <div
                className={`px-5 py-4 flex items-center justify-between flex-wrap gap-4 cursor-pointer transition ${
                  isExpanded ? 'bg-canvas' : 'bg-transparent hover:bg-canvas/50'
                }`}
                onClick={() => toggleExpand(member.employee_email)}
              >
                {/* Left: Avatar + Name + Department */}
                <div className="flex items-center gap-3 min-w-[220px]">
                  <div
                    style={{ background: 'var(--task-accent-bg)', color: 'var(--task-accent)' }}
                    className="w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm shrink-0"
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
                <div className="flex-1 min-w-[200px] max-w-[300px]">
                  <div className="flex justify-between text-xs mb-1 tabular-nums">
                    <span className="font-semibold text-ink">{estHours} hrs planned</span>
                    <span className="text-muted">{pctOf8Hours}% of 8h day</span>
                  </div>
                  <div style={{ background: 'var(--task-track)' }} className="h-2 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${pctOf8Hours}%`, background: statusColor }}
                      className="h-full transition-all duration-300"
                    />
                  </div>
                </div>

                {/* Right: Status Badge + Task Count + Chevron */}
                <div className="flex items-center gap-4">
                  <span
                    style={{ background: statusBg, color: statusColor }}
                    className="text-xs font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1"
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
                <div className="px-5 py-4 border-t border-line bg-canvas flex flex-col gap-2">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.25rem' }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary, #475569)' }}>
                      Scheduled Tasks for {member.employee_name} ({member.tasks.length}):
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onAssignTaskToMember(member);
                      }}
                      style={{
                        padding: '0.3rem 0.65rem',
                        borderRadius: '6px',
                        border: '1px solid var(--task-accent-border)',
                        background: 'var(--task-action)',
                        color: '#ffffff',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.25rem'
                      }}
                    >
                      <Plus size={13} /> Assign Task
                    </button>
                  </div>

                  {member.tasks.map(t => (
                    <div
                      key={t.id}
                      style={{
                        padding: '0.6rem 0.85rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-light, #e2e8f0)',
                        background: 'var(--bg-surface, #ffffff)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '0.8rem'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span style={{
                          width: '8px',
                          height: '8px',
                          borderRadius: '50%',
                          background: t.status === 'COMPLETED' ? 'var(--task-success)' : 'var(--task-warning)'
                        }} />
                        <span style={{ fontWeight: 500, color: t.status === 'COMPLETED' ? 'var(--text-secondary)' : 'var(--text-primary, #1e293b)' }}>
                          {t.title}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.75rem', color: 'var(--text-secondary, #64748b)' }}>
                        {t.time_slot_start && <span>{t.time_slot_start}</span>}
                        <span>{t.estimated_minutes}m</span>
                        <span style={{ fontWeight: 600, color: t.status === 'COMPLETED' ? 'var(--task-success)' : 'var(--task-info)' }}>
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
