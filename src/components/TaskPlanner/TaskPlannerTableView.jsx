'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Clock, CheckCircle2, Circle, AlertCircle, ArrowRight,
  RotateCcw, Trash2, Edit3, Flame, Search, Filter, Shield
} from 'lucide-react';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import MobileTableView from '@/components/common/MobileTableView';
import styles from './TaskPlanner.module.css';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';

const DEFAULT_COL_WIDTHS = {
  status: 100,
  title: 320,
  planned_date: 130,
  time_slot: 130,
  priority: 160,
  source: 130,
  duration: 130,
  actions: 110
};

const MIN_COL_WIDTHS = {
  status: 80,
  title: 180,
  planned_date: 90,
  time_slot: 90,
  priority: 110,
  source: 80,
  duration: 90,
  actions: 80
};

const PRIORITY_BADGES = {
  URGENT_IMPORTANT: { label: '🔥 Urgent & Important', badgeClass: 'bg-[var(--task-danger-bg)] text-[var(--task-danger)]' },
  IMPORTANT_NOT_URGENT: { label: '⭐ Important', badgeClass: 'bg-[var(--task-info-bg)] text-[var(--task-info)]' },
  URGENT_NOT_IMPORTANT: { label: '⚡ Urgent (Delegate)', badgeClass: 'bg-[var(--task-warning-bg)] text-[var(--task-warning)]' },
  LOW: { label: '☕ Low Priority', badgeClass: 'bg-raised text-muted' }
};

export default function TaskPlannerTableView({
  tasks = [],
  onStatusChange,
  onCarryForward,
  onEditTask,
  onDeleteTask,
  statusFilter: controlledStatusFilter,
  priorityFilter: controlledPriorityFilter,
  hideToolbar = false,
  view: controlledView
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const effectiveStatusFilter = controlledStatusFilter ?? statusFilter;
  const effectivePriorityFilter = controlledPriorityFilter ?? priorityFilter;
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
      return saved === 'All' ? 100000 : Math.max(1, parseInt(saved, 10) || 25);
    } catch { return 25; }
  });

  const { colWidths, handleResizeStart, resetColWidth, resizingCol } = useTableColumnResize(
    'task_planner_table_col_widths_v1',
    DEFAULT_COL_WIDTHS,
    MIN_COL_WIDTHS
  );

  // Filter tasks
  const filteredTasks = useMemo(() => {
    return tasks.filter(t => {
      if (effectiveStatusFilter !== 'ALL' && t.status !== effectiveStatusFilter) return false;
      if (effectivePriorityFilter !== 'ALL' && t.priority !== effectivePriorityFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const titleMatch = (t.title || '').toLowerCase().includes(q);
        const descMatch = (t.description || '').toLowerCase().includes(q);
        const reqMatch = (t.requested_by_name || '').toLowerCase().includes(q);
        if (!titleMatch && !descMatch && !reqMatch) return false;
      }
      return true;
    });
  }, [tasks, effectiveStatusFilter, effectivePriorityFilter, searchQuery]);

  // Reset page when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [effectiveStatusFilter, effectivePriorityFilter, searchQuery, pageSize]);

  // Paginate tasks
  const totalRecords = filteredTasks.length;
  const page = Math.min(currentPage, Math.max(1, Math.ceil(totalRecords / pageSize)));
  const paginatedTasks = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredTasks.slice(start, start + pageSize);
  }, [filteredTasks, page, pageSize]);

  return (
    <div className="crm-saas-card overflow-hidden flex flex-col">
      {/* Top Filter Bar */}
      {!hideToolbar && (
      <div className="px-4 sm:px-5 py-3.5 border-0 border-b border-solid border-line flex items-center justify-between flex-wrap gap-3 bg-raised">
        {/* Search Input */}
        <div className="relative flex-1 min-w-0 w-full sm:w-auto sm:min-w-[min(100%,220px)] sm:max-w-[360px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            type="text"
            placeholder="Search by task title, description..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="crm-saas-input border border-solid w-full py-2 pr-3 pl-9 text-[13px]"
          />
        </div>

        {/* Quick Dropdown Filters */}
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="crm-saas-input border border-solid px-3 py-2 text-[13px] cursor-pointer"
          >
            <option value="ALL">All Statuses</option>
            <option value="PLANNED">Planned</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
            <option value="CARRIED_FORWARD">Carried Forward</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="crm-saas-input border border-solid px-3 py-2 text-[13px] cursor-pointer"
          >
            <option value="ALL">All Priorities</option>
            <option value="URGENT_IMPORTANT">Urgent &amp; Important</option>
            <option value="IMPORTANT_NOT_URGENT">Important</option>
            <option value="URGENT_NOT_IMPORTANT">Urgent (Delegate)</option>
            <option value="LOW">Low Priority</option>
          </select>
        </div>
      </div>
      )}

      {/* Frozen Sticky Header Table Container */}
      <div className={styles.viewport}>
        <MobileTableView id="TaskPlanner/TableView-1" hideToggle={hideToolbar} view={controlledView}>
        <table
          data-column-resize-managed="true"
          className={`${styles.table} table-fixed w-full border-collapse text-left text-[13.5px]`}
          style={{ minWidth: Object.keys(DEFAULT_COL_WIDTHS).reduce((sum, key) => sum + colWidths[key], 0) }}
        >
          <thead>
            <tr className="bg-surface border-0 border-b border-solid border-line">
              {/* Status Col */}
              <th
                style={{ width: `${colWidths.status}px` }}
                className="sticky top-0 z-10 bg-surface px-4 py-3 font-semibold text-muted"
              >
                Status
                <ColumnResizer colKey="status" isResizing={resizingCol === 'status'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>

              {/* Title Col */}
              <th
                style={{ width: `${colWidths.title}px` }}
                className="sticky top-0 z-10 bg-surface px-4 py-3 font-semibold text-muted"
              >
                Task Details
                <ColumnResizer colKey="title" isResizing={resizingCol === 'title'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>

              {/* Date Col */}
              <th
                style={{ width: `${colWidths.planned_date}px` }}
                className="sticky top-0 z-10 bg-surface px-4 py-3 font-semibold text-muted"
              >
                Planned Date (IST)
                <ColumnResizer colKey="planned_date" isResizing={resizingCol === 'planned_date'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>

              {/* Time Slot Col */}
              <th
                style={{ width: `${colWidths.time_slot}px` }}
                className="sticky top-0 z-10 bg-surface px-4 py-3 font-semibold text-muted"
              >
                Time Slot
                <ColumnResizer colKey="time_slot" isResizing={resizingCol === 'time_slot'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>

              {/* Priority Col */}
              <th
                style={{ width: `${colWidths.priority}px` }}
                className="sticky top-0 z-10 bg-surface px-4 py-3 font-semibold text-muted"
              >
                Priority (Matrix)
                <ColumnResizer colKey="priority" isResizing={resizingCol === 'priority'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>

              {/* Source Col */}
              <th
                style={{ width: `${colWidths.source}px` }}
                className="sticky top-0 z-10 bg-surface px-4 py-3 font-semibold text-muted"
              >
                Source
                <ColumnResizer colKey="source" isResizing={resizingCol === 'source'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>

              {/* Duration Col */}
              <th
                style={{ width: `${colWidths.duration}px` }}
                className="sticky top-0 z-10 bg-surface px-4 py-3 font-semibold text-muted"
              >
                Est / Actual
                <ColumnResizer colKey="duration" isResizing={resizingCol === 'duration'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
              </th>

              {/* Actions Col */}
              <th
                style={{ minWidth: MIN_COL_WIDTHS.actions }}
                className="sticky top-0 z-10 bg-surface px-4 py-3 font-semibold text-muted"
              >
                Actions
              </th>
            </tr>
          </thead>

          <tbody>
            {paginatedTasks.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-12 px-4 text-muted text-sm">
                  No planned tasks found matching current filters.
                </td>
              </tr>
            ) : (
              paginatedTasks.map((task) => {
                const isCompleted = task.status === 'COMPLETED';
                const badge = PRIORITY_BADGES[task.priority] || PRIORITY_BADGES.IMPORTANT_NOT_URGENT;

                return (
                  <tr
                    key={task.id}
                    data-completed={isCompleted ? true : undefined}
                    className="border-0 border-b border-solid border-line transition-colors"
                  >
                    {/* Status */}
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onStatusChange(task.id, isCompleted ? 'PLANNED' : 'COMPLETED')}
                        className={`bg-transparent border-0 cursor-pointer p-0 flex items-center gap-1.5 transition ${
                          isCompleted ? 'text-[var(--task-success)]' : 'text-muted hover:text-ink'
                        }`}
                      >
                        {isCompleted ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                        <span className={`text-xs font-semibold ${isCompleted ? 'text-[var(--task-success)]' : 'text-muted'}`}>
                          {task.status}
                        </span>
                      </button>
                    </td>

                    {/* Title */}
                    <td className="px-4 py-3">
                      <div className={`font-semibold ${isCompleted ? 'text-muted line-through' : 'text-ink'}`}>
                        {task.title}
                      </div>
                      {task.description && (
                        <div className="text-xs text-muted mt-0.5">
                          {task.description}
                        </div>
                      )}
                      {task.requested_by_name && (
                        <div className="mt-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-[var(--task-success-bg)] text-[var(--task-success)] border border-solid border-[var(--task-success-border)] text-[11px] font-semibold">
                          <span>{getChannelIcon(task.requested_by_channel)}</span>
                          <span>Requested by: {task.requested_by_name}</span>
                        </div>
                      )}
                    </td>

                    {/* Planned Date */}
                    <td className="px-4 py-3 text-xs text-muted tabular-nums">
                      {task.planned_date}
                    </td>

                    {/* Time Slot */}
                    <td className="px-4 py-3 text-xs tabular-nums">
                      {task.time_slot_start ? (
                        <span className="inline-flex items-center gap-1 text-[var(--task-accent)] bg-[var(--task-accent-bg)] px-1.5 py-0.5 rounded-md font-medium">
                          <Clock size={11} /> {task.time_slot_start}
                        </span>
                      ) : (
                        <span className="text-muted">Anytime</span>
                      )}
                    </td>

                    {/* Priority */}
                    <td className="px-4 py-3">
                      <span className={`text-[11.5px] px-2 py-0.5 rounded-md font-semibold inline-block ${badge.badgeClass}`}>
                        {badge.label}
                      </span>
                    </td>

                    {/* Source */}
                    <td className="px-4 py-3 text-xs">
                      <span className="px-1.5 py-0.5 rounded-md bg-raised text-muted font-medium">
                        {task.source_type}
                      </span>
                    </td>

                    {/* Duration */}
                    <td className="px-4 py-3 text-xs text-muted tabular-nums">
                      {task.actual_minutes > 0 ? `${task.actual_minutes}m / ` : ''}{task.estimated_minutes}m
                    </td>

                    {/* Actions */}
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        {!isCompleted && (
                          <button
                            type="button"
                            onClick={() => onCarryForward(task.id)}
                            title="Carry forward to tomorrow"
                            className="bg-transparent border-0 cursor-pointer p-1 rounded-md text-[var(--task-accent)] hover:bg-[var(--task-accent-bg)] transition"
                          >
                            <ArrowRight size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditTask(task)}
                          title="Edit Task"
                          className="bg-transparent border-0 cursor-pointer p-1 rounded-md text-muted hover:text-ink hover:bg-raised transition"
                        >
                          <Edit3 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteTask(task.id)}
                          title="Delete Task"
                          className="bg-transparent border-0 cursor-pointer p-1 rounded-md text-[var(--task-danger)] hover:bg-[var(--task-danger-bg)] transition"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        </MobileTableView>
      </div>

      {/* Standard Table Pagination */}
      <StandardTablePagination
        className={styles.pagination}
        totalRecords={totalRecords}
        currentPage={page}
        pageSize={pageSize}
        onPageChange={(page) => setCurrentPage(page)}
        onPageSizeChange={(newSize) => setPageSize(newSize)}
      />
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
