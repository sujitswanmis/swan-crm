'use client';

import React, { useState, useMemo } from 'react';
import {
  Trash2, RotateCcw, AlertTriangle, Search, X, Calendar, Clock,
  User, CheckCircle2, ShieldAlert, Sparkles, Filter
} from 'lucide-react';

export default function DeletedTasksView({
  deletedTasks = [],
  loading = false,
  onRestoreTask,
  onPermanentDeleteTask,
  onRefresh
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [taskToPurge, setTaskToPurge] = useState(null);
  const [isPurging, setIsPurging] = useState(false);
  const [restoringId, setRestoringId] = useState(null);

  // Filtered deleted tasks by search query
  const filteredList = useMemo(() => {
    if (!searchQuery.trim()) return deletedTasks;
    const q = searchQuery.toLowerCase().trim();
    return deletedTasks.filter(t => {
      const titleMatch = (t.title || '').toLowerCase().includes(q);
      const descMatch = (t.description || '').toLowerCase().includes(q);
      const reqMatch = (t.requested_by_name || '').toLowerCase().includes(q);
      const catMatch = (t.category || '').toLowerCase().includes(q);
      return titleMatch || descMatch || reqMatch || catMatch;
    });
  }, [deletedTasks, searchQuery]);

  // Handle Restore Click
  const handleRestore = async (task) => {
    setRestoringId(task.id);
    try {
      if (onRestoreTask) {
        await onRestoreTask(task.id);
      }
    } finally {
      setRestoringId(null);
    }
  };

  // Handle Permanent Delete Confirm
  const handleConfirmPurge = async () => {
    if (!taskToPurge) return;
    setIsPurging(true);
    try {
      if (onPermanentDeleteTask) {
        await onPermanentDeleteTask(taskToPurge.id);
      }
      setTaskToPurge(null);
    } finally {
      setIsPurging(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5 w-full min-w-0">
      {/* Compact Trash Header & Search Bar */}
      <div className="flex items-center justify-between flex-wrap gap-2 px-3 py-2 crm-saas-card">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[var(--task-danger-bg)] text-[var(--task-danger)] flex items-center justify-center shrink-0">
            <Trash2 size={15} />
          </div>
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="text-[13px] font-bold text-ink tabular-nums whitespace-nowrap">
              Trash Bin ({deletedTasks.length})
            </span>
            <span className="text-[11.5px] text-muted truncate hidden sm:inline">
              — Restore anytime or permanently remove
            </span>
          </div>
        </div>

        {/* Search within trash */}
        <div className="relative flex items-center min-w-0 w-full sm:w-auto sm:min-w-[190px] sm:max-w-[280px] flex-1">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            type="text"
            placeholder="Search deleted tasks..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="crm-saas-input border border-solid w-full py-1 pr-6 pl-7 text-xs font-medium"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              title="Clear search"
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer p-0.5 flex items-center text-muted hover:text-ink transition"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Deleted Tasks List / Table */}
      {loading ? (
        <div className="crm-saas-card p-8 text-center text-muted text-sm">
          <div>Loading trash bin items...</div>
        </div>
      ) : filteredList.length === 0 ? (
        <div className="bg-surface rounded-xl border border-dashed border-line-strong py-8 px-4 text-center text-muted flex flex-col items-center gap-1.5">
          <div className="w-10 h-10 rounded-full bg-[var(--task-success-bg)] text-[var(--task-success)] flex items-center justify-center">
            <Sparkles size={20} />
          </div>
          <div className="text-sm font-semibold text-ink">
            Trash Bin is Clean
          </div>
          <div className="text-xs text-muted max-w-[340px]">
            {searchQuery ? 'No deleted tasks match your search filter.' : 'You have no deleted tasks. Active tasks from any view can be safely moved here.'}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1.5">
          {filteredList.map((task) => {
            const isSelf = !task.requested_by_name;
            const deletedIST = task.updated_at
              ? new Date(task.updated_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
              : '';

            return (
              <div
                key={task.id}
                className="crm-saas-card px-3 py-2 flex items-center justify-between gap-2 flex-wrap transition hover:border-line-strong"
              >
                {/* Left: Task Info */}
                <div className="flex flex-col gap-0.5 min-w-0 sm:min-w-[220px] flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[13px] font-semibold text-ink line-through opacity-85">
                      {task.title}
                    </span>

                    {task.category && (
                      <span className="px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold bg-raised text-muted">
                        {task.category}
                      </span>
                    )}

                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold ${
                        isSelf
                          ? 'bg-[var(--task-info-bg)] text-[var(--task-info)]'
                          : 'bg-[var(--task-success-bg)] text-[var(--task-success)]'
                      }`}
                    >
                      {isSelf ? '🙋 Self' : `👥 From: ${task.requested_by_name}`}
                    </span>
                  </div>

                  {task.description && (
                    <div className="text-[11.5px] text-muted opacity-85">
                      {task.description}
                    </div>
                  )}

                  {/* Meta: Planned Date, Time Slot, Deleted Timestamp */}
                  <div className="flex items-center gap-2.5 text-[11px] text-muted flex-wrap tabular-nums">
                    {task.planned_date && (
                      <span className="flex items-center gap-1">
                        <Calendar size={11} /> Was planned: {task.planned_date}
                      </span>
                    )}
                    {task.time_slot_start && (
                      <span className="flex items-center gap-1">
                        <Clock size={11} /> Slot: {task.time_slot_start} ({task.estimated_minutes || 30}m)
                      </span>
                    )}
                    {deletedIST && (
                      <span className="text-[var(--task-danger)]">
                        Deleted on: {deletedIST}
                      </span>
                    )}
                  </div>
                </div>

                {/* Right: Actions (Restore & Permanent Delete) */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {/* Restore Button */}
                  <button
                    type="button"
                    onClick={() => handleRestore(task)}
                    disabled={restoringId === task.id}
                    title="Restore task back to planned schedule"
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-[var(--task-success-border)] bg-[var(--task-success-bg)] text-[var(--task-success)] text-xs font-semibold transition ${
                      restoringId === task.id ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:opacity-85'
                    }`}
                  >
                    <RotateCcw size={12} />
                    <span>{restoringId === task.id ? 'Restoring...' : 'Restore'}</span>
                  </button>

                  {/* Permanent Delete Button */}
                  <button
                    type="button"
                    onClick={() => setTaskToPurge(task)}
                    title="Permanently remove task from database"
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-[var(--task-danger-border)] bg-[var(--task-danger-bg)] text-[var(--task-danger)] text-xs font-semibold cursor-pointer transition hover:opacity-85"
                  >
                    <Trash2 size={12} />
                    <span>Delete Forever</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Centered Permanent Delete Confirmation Modal */}
      {taskToPurge && (
        <div className="crm-saas-modal-backdrop z-[9999]">
          <div className="crm-saas-modal w-full max-w-[430px] p-5 flex flex-col gap-4">
            {/* Header with Danger Icon */}
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-[var(--task-danger-bg)] text-[var(--task-danger)] flex items-center justify-center shrink-0">
                <ShieldAlert size={22} />
              </div>
              <div>
                <div className="text-[15.5px] font-bold text-ink">
                  Permanently Delete Task?
                </div>
                <div className="text-xs text-muted mt-0.5">
                  This action is permanent and cannot be undone.
                </div>
              </div>
            </div>

            {/* Task Preview Card */}
            <div className="bg-raised rounded-xl border border-solid border-line px-3.5 py-3 flex flex-col gap-1">
              <div className="text-[13.5px] font-semibold text-ink">
                {taskToPurge.title}
              </div>
              {taskToPurge.description && (
                <div className="text-xs text-muted">
                  {taskToPurge.description}
                </div>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setTaskToPurge(null)}
                disabled={isPurging}
                className="crm-saas-btn-secondary border border-solid px-4 py-2 text-xs cursor-pointer disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleConfirmPurge}
                disabled={isPurging}
                className="px-4 py-2 rounded-xl border-0 bg-[var(--task-action-danger)] text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 flex items-center gap-1.5 shadow-sm transition hover:opacity-90"
              >
                <Trash2 size={14} />
                <span>{isPurging ? 'Deleting...' : 'Delete Permanently'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
