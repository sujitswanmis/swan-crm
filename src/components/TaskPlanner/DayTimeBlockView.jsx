'use client';

import React, { useState, useEffect } from 'react';
import {
  Clock, CheckCircle2, Circle, AlertCircle, Play, Square,
  RotateCcw, ArrowRight, Plus, Trash2, Edit3, Flame, Sparkles,
  ExternalLink, Calendar, CheckSquare, ShieldCheck
} from 'lucide-react';

const HOURS = [
  '09:00', '10:00', '11:00', '12:00', '13:00',
  '14:00', '15:00', '16:00', '17:00', '18:00', '19:00'
];

const PRIORITY_BADGES = {
  URGENT_IMPORTANT: { label: 'Urgent & Important', badgeClass: 'bg-[var(--task-danger-bg)] text-[var(--task-danger)]' },
  IMPORTANT_NOT_URGENT: { label: 'Important', badgeClass: 'bg-[var(--task-info-bg)] text-[var(--task-info)]' },
  URGENT_NOT_IMPORTANT: { label: 'Urgent (Delegate)', badgeClass: 'bg-[var(--task-warning-bg)] text-[var(--task-warning)]' },
  LOW: { label: 'Low', badgeClass: 'bg-raised text-muted' }
};

export default function DayTimeBlockView({
  tasks = [],
  currentDate = '',
  onStatusChange,
  onCarryForward,
  onEditTask,
  onDeleteTask,
  onAddSlotTask,
  onUpdateActualTime
}) {
  const [activeTimerTaskId, setActiveTimerTaskId] = useState(null);
  const [timerSeconds, setTimerSeconds] = useState(0);

  // Active Timer Effect
  useEffect(() => {
    let interval = null;
    if (activeTimerTaskId) {
      interval = setInterval(() => {
        setTimerSeconds(s => s + 1);
      }, 1000);
    } else {
      setTimerSeconds(0);
    }
    return () => clearInterval(interval);
  }, [activeTimerTaskId]);

  const handleToggleTimer = async (task) => {
    if (activeTimerTaskId === task.id) {
      // Stop timer and persist
      const additionalMinutes = Math.max(1, Math.round(timerSeconds / 60));
      const newTotal = (task.actual_minutes || 0) + additionalMinutes;
      await onUpdateActualTime(task.id, newTotal);
      setActiveTimerTaskId(null);
      setTimerSeconds(0);
    } else {
      // Start timer on this task
      if (activeTimerTaskId) {
        // Stop previous task timer first
        const prevTask = tasks.find(t => t.id === activeTimerTaskId);
        if (prevTask) {
          const additionalMinutes = Math.max(1, Math.round(timerSeconds / 60));
          await onUpdateActualTime(prevTask.id, (prevTask.actual_minutes || 0) + additionalMinutes);
        }
      }
      setActiveTimerTaskId(task.id);
      setTimerSeconds(0);
    }
  };

  // Group tasks by hour slot vs unscheduled (isolated to currentDate when date range loaded)
  const scheduledMap = {};
  HOURS.forEach(h => { scheduledMap[h] = []; });
  const unscheduledTasks = [];

  const dayTasks = currentDate ? tasks.filter(t => !t.planned_date || t.planned_date === currentDate) : tasks;

  dayTasks.forEach(task => {
    const start = task.time_slot_start;
    if (start) {
      // Find matching hour (e.g. 09:30 falls into 09:00)
      const hourPrefix = start.split(':')[0] + ':00';
      if (scheduledMap[hourPrefix]) {
        scheduledMap[hourPrefix].push(task);
      } else {
        unscheduledTasks.push(task);
      }
    } else {
      unscheduledTasks.push(task);
    }
  });

  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      {/* Floating / Unscheduled Anytime Tasks Bucket (1-line strip when empty) */}
      {unscheduledTasks.length === 0 ? (
        <div className="crm-saas-card px-3 py-1.5 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles size={14} className="text-[var(--task-accent)] shrink-0" />
            <span className="text-xs font-semibold text-ink tabular-nums whitespace-nowrap">
              Anytime Today (0)
            </span>
            <span className="text-xs text-muted truncate">
              — No floating tasks. Schedule below or add one here.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onAddSlotTask('')}
            className="px-2.5 py-1 rounded-md border border-dashed border-[var(--task-accent-border)] bg-[var(--task-accent-bg)] text-[var(--task-accent)] text-[11.5px] font-medium cursor-pointer flex items-center gap-1 transition hover:opacity-85 shrink-0"
          >
            <Plus size={12} /> Add Anytime Task
          </button>
        </div>
      ) : (
        <div className="crm-saas-card overflow-hidden">
          <div className="flex items-center justify-between gap-2 flex-wrap px-3 py-2 border-0 border-b border-solid border-line bg-raised">
            <div className="flex items-center gap-2">
              <Sparkles size={14} className="text-[var(--task-accent)] shrink-0" />
              <h4 className="m-0 text-[13px] font-semibold text-ink tabular-nums">
                Anytime Today ({unscheduledTasks.length})
              </h4>
            </div>
            <button
              type="button"
              onClick={() => onAddSlotTask('')}
              className="px-2.5 py-1 rounded-md border border-dashed border-[var(--task-accent-border)] bg-[var(--task-accent-bg)] text-[var(--task-accent)] text-[11.5px] font-medium cursor-pointer flex items-center gap-1 transition hover:opacity-85"
            >
              <Plus size={12} /> Add Anytime Task
            </button>
          </div>
          <div className="p-2.5 grid grid-cols-[repeat(auto-fill,minmax(min(100%,300px),1fr))] gap-2">
            {unscheduledTasks.map(task => renderTaskCard(task))}
          </div>
        </div>
      )}

      {/* Hour-by-Hour Time Blocking Matrix */}
      <div className="crm-saas-card overflow-hidden">
        <div data-tools className="px-3 py-2 border-0 border-b border-solid border-line bg-raised flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Clock size={14} className="text-[var(--task-info)] shrink-0" />
            <h4 className="m-0 text-[13px] font-semibold text-ink">
              Hourly Schedule (IST)
            </h4>
          </div>
          <span className="text-[11px] text-muted tabular-nums">
            09:00 AM – 07:00 PM
          </span>
        </div>

        <div className="flex flex-col">
          {HOURS.map((hour, idx) => {
            const slotTasks = scheduledMap[hour] || [];
            const displayTime = format12Hour(hour);

            return (
              <div
                key={hour}
                className={`flex min-h-[44px] transition-colors ${
                  idx < HOURS.length - 1 ? 'border-0 border-b border-solid border-line' : ''
                }`}
              >
                {/* Time Label Column */}
                <div className="w-[88px] sm:w-[96px] shrink-0 px-2.5 py-1.5 border-0 border-r border-solid border-line bg-raised flex items-center justify-end tabular-nums">
                  <span className="text-xs font-semibold text-ink whitespace-nowrap">
                    {displayTime}
                  </span>
                </div>

                {/* Slot Content Area */}
                <div
                  className={`flex-1 px-2.5 py-1.5 flex flex-wrap gap-2 items-center ${
                    slotTasks.length > 0 ? 'bg-transparent' : 'bg-canvas/40'
                  }`}
                >
                  {slotTasks.map(task => renderTaskCard(task))}

                  {/* Quick Add Button inside slot */}
                  <button
                    type="button"
                    onClick={() => onAddSlotTask(hour)}
                    className={`px-2.5 py-1 rounded-md border border-dashed border-line bg-transparent text-muted text-[11.5px] font-medium cursor-pointer flex items-center gap-1 transition hover:border-[var(--task-accent-border)] hover:text-[var(--task-accent)] ${
                      slotTasks.length > 0 ? 'opacity-65 hover:opacity-100' : 'opacity-85 hover:opacity-100'
                    }`}
                  >
                    <Plus size={12} /> {slotTasks.length > 0 ? 'Add another' : 'Block slot'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  function renderTaskCard(task) {
    const isCompleted = task.status === 'COMPLETED';
    const isTimerActive = activeTimerTaskId === task.id;
    const badge = PRIORITY_BADGES[task.priority] || PRIORITY_BADGES.IMPORTANT_NOT_URGENT;

    return (
      <div
        key={task.id}
        className={`rounded-xl border border-solid p-3.5 min-w-[260px] max-w-[420px] flex-1 basis-[300px] flex flex-col gap-2.5 transition ${
          isCompleted
            ? 'bg-raised border-line opacity-70'
            : isTimerActive
              ? 'bg-surface border-[var(--task-accent-border)] ring-2 ring-indigo-500/20'
              : 'bg-surface border-line hover:border-line-strong shadow-xs'
        }`}
      >
        {/* Top Header: Checkbox + Title + Status */}
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            onClick={() => onStatusChange(task.id, isCompleted ? 'PLANNED' : 'COMPLETED')}
            className={`bg-transparent border-0 cursor-pointer p-0 shrink-0 mt-0.5 transition ${
              isCompleted ? 'text-[var(--task-success)]' : 'text-muted hover:text-ink'
            }`}
          >
            {isCompleted ? <CheckCircle2 size={18} /> : <Circle size={18} />}
          </button>

          <div className="flex-1 min-w-0">
            <h5
              className={`m-0 text-sm font-semibold break-words ${
                isCompleted ? 'line-through text-muted' : 'text-ink'
              }`}
            >
              {task.title}
            </h5>
            {task.description && (
              <p className="mt-1 mb-0 text-xs text-muted line-clamp-2">
                {task.description}
              </p>
            )}
          </div>
        </div>

        {/* Badges Bar */}
        <div className="flex items-center flex-wrap gap-1.5 text-[11.5px]">
          {/* Priority Badge */}
          <span className={`px-2 py-0.5 rounded-md font-semibold ${badge.badgeClass}`}>
            {badge.label}
          </span>

          {/* Time Slot Badge */}
          {task.time_slot_start && (
            <span className="px-2 py-0.5 rounded-md bg-[var(--task-accent-bg)] text-[var(--task-accent)] flex items-center gap-1 font-medium tabular-nums">
              <Clock size={11} /> {task.time_slot_start} - {task.time_slot_end || 'End'}
            </span>
          )}

          {/* Source Tag */}
          {task.source_type !== 'STANDALONE' && (
            <span className="px-2 py-0.5 rounded-md bg-[var(--task-warning-bg)] text-[var(--task-warning)] font-medium">
              {task.source_type === 'DELEGATION' ? '🎯 Delegation' : (task.source_type === 'CHECKLIST' ? '📋 Checklist' : task.source_type)}
            </span>
          )}

          {/* Requested By Badge */}
          {task.requested_by_name && (
            <span className="px-2 py-0.5 rounded-md bg-[var(--task-success-bg)] text-[var(--task-success)] border border-solid border-[var(--task-success-border)] font-semibold flex items-center gap-1">
              <span>{getChannelIcon(task.requested_by_channel)}</span>
              <span>By: {task.requested_by_name}</span>
            </span>
          )}

          {/* Carry Forward Count Badge */}
          {task.carry_forward_count > 0 && (
            <span className="px-2 py-0.5 rounded-md bg-[var(--task-danger-bg)] text-[var(--task-danger)] font-semibold tabular-nums">
              🔁 Carried {task.carry_forward_count}x
            </span>
          )}
        </div>

        {/* Footer: Timer + Actions */}
        <div className="flex items-center justify-between pt-2 border-0 border-t border-solid border-line mt-auto text-xs">
          {/* Timer & Actual Time */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleToggleTimer(task)}
              disabled={isCompleted}
              className={`px-2 py-1 rounded-md border-0 text-white flex items-center gap-1 text-xs font-semibold tabular-nums transition ${
                isTimerActive ? 'bg-[var(--task-action-danger)]' : 'bg-[var(--task-action)]'
              } ${isCompleted ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:opacity-90'}`}
            >
              {isTimerActive ? <Square size={11} /> : <Play size={11} />}
              {isTimerActive ? `${Math.floor(timerSeconds / 60)}:${('0' + (timerSeconds % 60)).slice(-2)}` : 'Timer'}
            </button>
            <span className="text-muted text-xs tabular-nums">
              {task.actual_minutes > 0 ? `${task.actual_minutes}m spent` : `Est ${task.estimated_minutes}m`}
            </span>
          </div>

          {/* Action Icons */}
          <div className="flex items-center gap-1">
            {/* Carry Forward Button */}
            {!isCompleted && (
              <button
                type="button"
                onClick={() => onCarryForward(task.id)}
                title="Carry forward to tomorrow"
                className="px-2 py-1 rounded-md border border-solid border-line bg-transparent text-muted hover:text-ink hover:bg-raised cursor-pointer flex items-center gap-1 text-[11.5px] transition"
              >
                <ArrowRight size={12} /> Carry
              </button>
            )}

            <button
              type="button"
              onClick={() => onEditTask(task)}
              title="Edit Task"
              className="p-1.5 rounded-md border-0 bg-transparent text-muted hover:text-ink hover:bg-raised cursor-pointer transition"
            >
              <Edit3 size={13} />
            </button>

            <button
              type="button"
              onClick={() => onDeleteTask(task.id)}
              title="Delete Task"
              className="p-1.5 rounded-md border-0 bg-transparent text-[var(--task-danger)] hover:bg-[var(--task-danger-bg)] cursor-pointer transition"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  function format12Hour(hour24) {
    const [h] = hour24.split(':');
    const num = parseInt(h, 10);
    const suffix = num >= 12 ? 'PM' : 'AM';
    const displayNum = num % 12 === 0 ? 12 : num % 12;
    return `${displayNum}:00 ${suffix}`;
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
}
