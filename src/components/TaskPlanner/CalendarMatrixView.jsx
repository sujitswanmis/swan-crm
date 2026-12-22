'use client';

import React, { useState, useMemo } from 'react';
import {
  Calendar, ChevronLeft, ChevronRight, Clock, Plus,
  CheckCircle2, Circle, Flame, Sparkles
} from 'lucide-react';

const PRIORITY_COLORS = {
  URGENT_IMPORTANT: 'var(--task-danger)',
  IMPORTANT_NOT_URGENT: 'var(--task-info)',
  URGENT_NOT_IMPORTANT: 'var(--task-warning)',
  LOW: 'var(--text-secondary)'
};

export default function CalendarMatrixView({
  tasks = [],
  currentDate = '',
  onSelectDate,
  onAddTaskOnDate,
  onStatusChange
}) {
  const [viewType, setViewType] = useState('week'); // 'week' | 'month'

  // Parse reference date
  const baseDate = useMemo(() => {
    return currentDate ? new Date(currentDate + 'T00:00:00+05:30') : new Date();
  }, [currentDate]);

  // Compute 7 days of the current week (Monday to Sunday)
  const weekDays = useMemo(() => {
    const curr = new Date(baseDate);
    const day = curr.getDay(); // 0 is Sun, 1 is Mon
    const diff = curr.getDate() - day + (day === 0 ? -6 : 1); // adjust when day is sunday
    const monday = new Date(curr.setDate(diff));

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const iso = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const dayName = d.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Asia/Kolkata' });
      const dateNum = d.toLocaleDateString('en-US', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
      days.push({ iso, dayName, dateNum, fullDate: d });
    }
    return days;
  }, [baseDate]);

  // Map tasks by date
  const tasksByDate = useMemo(() => {
    const map = {};
    (tasks || []).forEach(t => {
      const d = t.planned_date;
      if (!map[d]) map[d] = [];
      map[d].push(t);
    });
    return map;
  }, [tasks]);

  return (
    <div className="crm-saas-card overflow-hidden flex flex-col">
      {/* Calendar Header */}
      <div className="px-3 py-2 border-0 border-b border-solid border-line flex items-center justify-between flex-wrap gap-2 bg-raised">
        <div className="flex items-center gap-2">
          <Calendar size={15} className="shrink-0 text-[var(--task-accent)]" />
          <h4 className="m-0 text-[13px] font-semibold text-ink">
            Weekly Planning Matrix
          </h4>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-muted tabular-nums">
            Mon – Sun (7 Days)
          </span>
        </div>
      </div>

      {/* 7-Day Matrix Columns */}
      <div role="region" aria-label="Weekly schedule" tabIndex={0} className="grid grid-cols-[repeat(7,minmax(148px,1fr))] overflow-x-auto min-h-[min(58dvh,420px)]">
        {weekDays.map((day) => {
          const dayTasks = tasksByDate[day.iso] || [];
          const isSelected = day.iso === currentDate;
          const completedCount = dayTasks.filter(t => t.status === 'COMPLETED').length;
          const progress = dayTasks.length > 0 ? Math.round((completedCount / dayTasks.length) * 100) : 0;

          return (
            <div
              key={day.iso}
              className={`border-0 border-r border-solid border-line flex flex-col min-w-[148px] ${
                isSelected ? 'bg-[var(--task-accent-bg)]' : 'bg-surface'
              }`}
            >
              {/* Day Header */}
              <div
                onClick={() => onSelectDate(day.iso)}
                className={`px-2 py-2 border-0 border-b border-solid border-line text-center cursor-pointer transition border-t-[3px] border-t-solid ${
                  isSelected
                    ? 'bg-[var(--task-accent-bg)] border-t-[var(--task-accent-border)]'
                    : 'bg-raised border-t-transparent hover:bg-surface'
                }`}
              >
                <div className="text-[10.5px] font-semibold text-muted uppercase tracking-wide">
                  {day.dayName}
                </div>
                <div className={`text-sm font-bold tabular-nums ${isSelected ? 'text-[var(--task-accent)]' : 'text-ink'}`}>
                  {day.dateNum}
                </div>
                {dayTasks.length > 0 && (
                  <div className="mt-1.5 flex items-center justify-center gap-1.5">
                    <div className="h-1 w-10 bg-[var(--task-track)] rounded-full overflow-hidden">
                      <div
                        style={{ width: `${progress}%` }}
                        className={`h-full transition-all duration-300 ${
                          progress === 100 ? 'bg-[var(--task-success)]' : 'bg-[var(--task-accent)]'
                        }`}
                      />
                    </div>
                    <span className="text-[11px] text-muted tabular-nums">
                      {completedCount}/{dayTasks.length}
                    </span>
                  </div>
                )}
              </div>

              {/* Tasks List within Day */}
              <div className="p-2 flex-1 flex flex-col gap-1.5">
                {dayTasks.map(task => {
                  const isDone = task.status === 'COMPLETED';
                  const dotColor = PRIORITY_COLORS[task.priority] || 'var(--task-info)';

                  return (
                    <div
                      key={task.id}
                      style={{ borderLeftColor: dotColor }}
                      className={`p-2 rounded-lg border border-solid border-line border-l-[3px] text-xs flex flex-col gap-1 transition ${
                        isDone ? 'bg-raised opacity-75' : 'bg-surface hover:border-line-strong'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`font-semibold truncate ${
                            isDone ? 'text-muted line-through' : 'text-ink'
                          }`}
                          title={task.title}
                        >
                          {task.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => onStatusChange(task.id, isDone ? 'PLANNED' : 'COMPLETED')}
                          className={`bg-transparent border-0 cursor-pointer p-0 shrink-0 transition ${
                            isDone ? 'text-[var(--task-success)]' : 'text-muted hover:text-ink'
                          }`}
                        >
                          {isDone ? <CheckCircle2 size={13} /> : <Circle size={13} />}
                        </button>
                      </div>

                      {task.time_slot_start && (
                        <span className="text-[11px] text-muted flex items-center gap-1 tabular-nums">
                          <Clock size={10} /> {task.time_slot_start}
                        </span>
                      )}
                    </div>
                  );
                })}

                {/* Quick Add Button */}
                <button
                  type="button"
                  onClick={() => onAddTaskOnDate(day.iso)}
                  className="mt-auto p-1.5 rounded-lg border border-dashed border-line bg-transparent text-muted text-[11.5px] font-medium cursor-pointer flex items-center justify-center gap-1 transition hover:text-[var(--task-accent)] hover:border-[var(--task-accent-border)]"
                >
                  <Plus size={12} /> Add
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
