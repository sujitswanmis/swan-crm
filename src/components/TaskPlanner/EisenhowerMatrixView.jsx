'use client';

import React from 'react';
import {
  Flame, Calendar, Users, Sparkles, CheckCircle2, Circle,
  Plus, Edit3, Trash2, Clock
} from 'lucide-react';

const QUADRANTS = [
  {
    id: 'URGENT_IMPORTANT',
    title: 'Q1: Do First (Urgent & Important)',
    subtitle: 'Crises, critical deadlines, pressing customer issues',
    borderClass: 'border-[var(--task-danger-border)]',
    headerClass: 'bg-[var(--task-danger-bg)] border-[var(--task-danger-border)]',
    textClass: 'text-[var(--task-danger)]',
    addHoverClass: 'hover:border-[var(--task-danger)] hover:text-[var(--task-danger)]',
    badge: '🔥 Do First'
  },
  {
    id: 'IMPORTANT_NOT_URGENT',
    title: 'Q2: Schedule (Important, Not Urgent)',
    subtitle: 'Strategic planning, deep work, system improvements',
    borderClass: 'border-[var(--task-info-border)]',
    headerClass: 'bg-[var(--task-info-bg)] border-[var(--task-info-border)]',
    textClass: 'text-[var(--task-info)]',
    addHoverClass: 'hover:border-[var(--task-info)] hover:text-[var(--task-info)]',
    badge: '⭐ Schedule'
  },
  {
    id: 'URGENT_NOT_IMPORTANT',
    title: 'Q3: Delegate (Urgent, Not Important)',
    subtitle: 'Interruptions, immediate requests, routine handoffs',
    borderClass: 'border-[var(--task-warning-border)]',
    headerClass: 'bg-[var(--task-warning-bg)] border-[var(--task-warning-border)]',
    textClass: 'text-[var(--task-warning)]',
    addHoverClass: 'hover:border-[var(--task-warning)] hover:text-[var(--task-warning)]',
    badge: '⚡ Delegate'
  },
  {
    id: 'LOW',
    title: 'Q4: Eliminate / Low (Neither)',
    subtitle: 'Time wasters, non-essential items, backlog ideas',
    borderClass: 'border-line',
    headerClass: 'bg-raised border-line',
    textClass: 'text-muted',
    addHoverClass: 'hover:border-line-strong hover:text-ink',
    badge: '☕ Low Priority'
  }
];

export default function EisenhowerMatrixView({
  tasks = [],
  onStatusChange,
  onEditTask,
  onDeleteTask,
  onAddTaskInQuadrant
}) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      {QUADRANTS.map((quad) => {
        const quadTasks = tasks.filter(t => t.priority === quad.id);

        return (
          <div
            key={quad.id}
            className={`crm-saas-card ${quad.borderClass} overflow-hidden flex flex-col min-h-[380px]`}
          >
            {/* Header */}
            <div
              className={`${quad.headerClass} px-4 py-3 border-0 border-b border-solid flex items-center justify-between gap-2`}
            >
              <div className="min-w-0">
                <h4 className={`m-0 text-sm font-semibold ${quad.textClass}`}>
                  {quad.title}
                </h4>
                <p className="mt-0.5 mb-0 text-xs text-muted">
                  {quad.subtitle}
                </p>
              </div>
              <span
                className={`${quad.textClass} text-xs font-bold px-2.5 py-0.5 rounded-full bg-surface border border-solid border-line shadow-xs tabular-nums shrink-0`}
              >
                {quadTasks.length}
              </span>
            </div>

            {/* Tasks in Quadrant */}
            <div className="p-3 flex flex-col gap-2.5 flex-1">
              {quadTasks.length === 0 ? (
                <div className="text-center py-10 px-4 text-muted text-xs italic">
                  No tasks in this quadrant
                </div>
              ) : (
                quadTasks.map(task => {
                  const isDone = task.status === 'COMPLETED';

                  return (
                    <div
                      key={task.id}
                      className={`rounded-xl border border-solid border-line p-3 flex flex-col gap-1.5 transition ${
                        isDone ? 'bg-raised opacity-65' : 'bg-surface hover:border-line-strong'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          onClick={() => onStatusChange(task.id, isDone ? 'PLANNED' : 'COMPLETED')}
                          className={`bg-transparent border-0 cursor-pointer p-0 mt-0.5 shrink-0 transition ${
                            isDone ? 'text-[var(--task-success)]' : 'text-muted hover:text-ink'
                          }`}
                        >
                          {isDone ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                        </button>
                        <div className="flex-1 min-w-0">
                          <span
                            className={`text-[13.5px] font-semibold break-words ${
                              isDone ? 'text-muted line-through' : 'text-ink'
                            }`}
                          >
                            {task.title}
                          </span>
                        </div>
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

                      {task.time_slot_start && (
                        <div className="text-[11.5px] text-muted flex items-center gap-1 pl-6 tabular-nums">
                          <Clock size={11} /> {task.time_slot_start} {task.time_slot_end ? `- ${task.time_slot_end}` : ''}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              {/* Add Task in Quadrant button */}
              <button
                type="button"
                onClick={() => onAddTaskInQuadrant(quad.id)}
                className={`mt-auto p-2 rounded-lg border border-dashed border-line bg-transparent text-muted text-xs font-medium cursor-pointer flex items-center justify-center gap-1.5 transition ${quad.addHoverClass}`}
              >
                <Plus size={13} /> Add to {quad.badge}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
