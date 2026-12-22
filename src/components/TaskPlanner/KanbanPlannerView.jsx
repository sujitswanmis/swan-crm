'use client';

import React from 'react';
import {
  Clock, CheckCircle2, Circle, AlertCircle, ArrowRight,
  RotateCcw, Plus, Trash2, Edit3, Flame, Check, Play
} from 'lucide-react';

const KANBAN_COLUMNS = [
  { id: 'PLANNED', label: 'Planned Today', borderClass: 'border-[var(--task-info-border)]', headerClass: 'bg-[var(--task-info-bg)] border-[var(--task-info-border)]', textClass: 'text-[var(--task-info)]', dotClass: 'bg-[var(--task-info)]' },
  { id: 'IN_PROGRESS', label: 'In Progress', borderClass: 'border-[var(--task-warning-border)]', headerClass: 'bg-[var(--task-warning-bg)] border-[var(--task-warning-border)]', textClass: 'text-[var(--task-warning)]', dotClass: 'bg-[var(--task-warning)]' },
  { id: 'COMPLETED', label: 'Completed', borderClass: 'border-[var(--task-success-border)]', headerClass: 'bg-[var(--task-success-bg)] border-[var(--task-success-border)]', textClass: 'text-[var(--task-success)]', dotClass: 'bg-[var(--task-success)]' },
  { id: 'CARRIED_FORWARD', label: 'Carried Forward', borderClass: 'border-[var(--task-violet-border)]', headerClass: 'bg-[var(--task-violet-bg)] border-[var(--task-violet-border)]', textClass: 'text-[var(--task-violet)]', dotClass: 'bg-[var(--task-violet)]' }
];

const PRIORITY_BADGES = {
  URGENT_IMPORTANT: { label: 'Urgent & Important', badgeClass: 'bg-[var(--task-danger-bg)] text-[var(--task-danger)]' },
  IMPORTANT_NOT_URGENT: { label: 'Important', badgeClass: 'bg-[var(--task-info-bg)] text-[var(--task-info)]' },
  URGENT_NOT_IMPORTANT: { label: 'Urgent (Delegate)', badgeClass: 'bg-[var(--task-warning-bg)] text-[var(--task-warning)]' },
  LOW: { label: 'Low', badgeClass: 'bg-raised text-muted' }
};

export default function KanbanPlannerView({
  tasks = [],
  onStatusChange,
  onCarryForward,
  onEditTask,
  onDeleteTask,
  onAddTask
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-2.5 items-start">
      {KANBAN_COLUMNS.map((col) => {
        const colTasks = tasks.filter(t => t.status === col.id);

        return (
          <div
            key={col.id}
            className={`crm-saas-card ${col.borderClass} overflow-hidden flex flex-col min-w-0 min-h-40 sm:min-h-[320px]`}
          >
            {/* Column Header */}
            <div
              className={`${col.headerClass} px-3 py-2 border-0 border-b border-solid flex items-center justify-between`}
            >
              <div className="flex items-center gap-2">
                <span className={`${col.dotClass} w-2 h-2 rounded-full shrink-0`} />
                <h4 className={`m-0 text-[13px] font-semibold ${col.textClass}`}>
                  {col.label}
                </h4>
              </div>
              <span
                className={`${col.textClass} text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface border border-solid border-line shadow-xs tabular-nums`}
              >
                {colTasks.length}
              </span>
            </div>

            {/* Column Task Cards */}
            <div className="p-2.5 flex flex-col gap-2 flex-1">
              {colTasks.length === 0 ? (
                <div className="text-center py-6 px-3 text-muted text-xs italic">
                  No tasks in {col.label.toLowerCase()}
                </div>
              ) : (
                colTasks.map(task => {
                  const badge = PRIORITY_BADGES[task.priority] || PRIORITY_BADGES.IMPORTANT_NOT_URGENT;
                  return (
                    <div
                      key={task.id}
                      className="bg-surface rounded-lg border border-solid border-line p-2.5 flex flex-col gap-1.5 shadow-xs transition hover:border-line-strong hover:shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <h5 className="m-0 text-[13.5px] font-semibold text-ink leading-snug break-words">
                          {task.title}
                        </h5>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onEditTask(task)}
                            className="bg-transparent border-0 cursor-pointer p-1 rounded-md text-muted hover:text-ink hover:bg-raised transition"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTask(task.id)}
                            className="bg-transparent border-0 cursor-pointer p-1 rounded-md text-[var(--task-danger)] hover:bg-[var(--task-danger-bg)] transition"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>

                      {task.description && (
                        <p className="m-0 text-xs text-muted line-clamp-2">
                          {task.description}
                        </p>
                      )}

                      {/* Badges */}
                      <div className="flex flex-wrap gap-1.5 items-center text-[11px]">
                        <span className={`px-1.5 py-0.5 rounded-md font-semibold ${badge.badgeClass}`}>
                          {badge.label}
                        </span>

                        {task.time_slot_start && (
                          <span className="px-1.5 py-0.5 rounded-md bg-raised text-muted flex items-center gap-1 tabular-nums">
                            <Clock size={10} /> {task.time_slot_start}
                          </span>
                        )}

                        {task.carry_forward_count > 0 && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[var(--task-danger-bg)] text-[var(--task-danger)] font-semibold tabular-nums">
                            🔁 {task.carry_forward_count}x
                          </span>
                        )}

                        {task.requested_by_name && (
                          <span className="px-1.5 py-0.5 rounded-md bg-[var(--task-success-bg)] text-[var(--task-success)] border border-solid border-[var(--task-success-border)] font-semibold flex items-center gap-1">
                            <span>{getChannelIcon(task.requested_by_channel)}</span>
                            <span>By: {task.requested_by_name}</span>
                          </span>
                        )}
                      </div>

                      {/* State Transition Action Bar */}
                      <div className="flex items-center justify-between mt-1 pt-2 border-0 border-t border-solid border-line text-[11.5px]">
                        {col.id === 'PLANNED' && (
                          <button
                            type="button"
                            onClick={() => onStatusChange(task.id, 'IN_PROGRESS')}
                            className="px-2 py-1 rounded-md border border-solid border-[var(--task-warning-border)] bg-[var(--task-warning-bg)] text-[var(--task-warning)] cursor-pointer font-semibold flex items-center gap-1 transition hover:opacity-85"
                          >
                            Start Task <ArrowRight size={11} />
                          </button>
                        )}

                        {col.id === 'IN_PROGRESS' && (
                          <button
                            type="button"
                            onClick={() => onStatusChange(task.id, 'COMPLETED')}
                            className="px-2 py-1 rounded-md border border-solid border-[var(--task-success-border)] bg-[var(--task-success-bg)] text-[var(--task-success)] cursor-pointer font-semibold flex items-center gap-1 transition hover:opacity-85"
                          >
                            Mark Done <Check size={11} />
                          </button>
                        )}

                        {col.id === 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => onStatusChange(task.id, 'PLANNED')}
                            className="px-2 py-1 rounded-md border border-solid border-line bg-raised text-muted hover:text-ink cursor-pointer font-medium flex items-center gap-1 transition"
                          >
                            <RotateCcw size={11} /> Reopen
                          </button>
                        )}

                        {col.id !== 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => onCarryForward(task.id)}
                            className="px-2 py-1 rounded-md border border-solid border-line bg-transparent text-muted hover:text-ink hover:bg-raised cursor-pointer ml-auto transition"
                            title="Carry forward to tomorrow"
                          >
                            Carry ➔
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {/* Add task button in Planned column */}
              {col.id === 'PLANNED' && (
                <button
                  type="button"
                  onClick={onAddTask}
                  className="mt-auto p-2 rounded-lg border border-dashed border-line bg-transparent text-muted text-xs font-medium cursor-pointer flex items-center justify-center gap-1.5 transition hover:border-[var(--task-info)] hover:text-[var(--task-info)]"
                >
                  <Plus size={14} /> Add Planned Task
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function getChannelIcon(channel) {
  switch (channel) {
    case 'PHONE': return '📞';
    case 'WHATSAPP': return '💬';
    case 'MEETING': return '🤝';
    case 'EMAIL': return '📧';
    case 'VERBAL':
    default: return '🗣️';
  }
}
