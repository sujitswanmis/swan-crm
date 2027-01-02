import React, { useState } from 'react';

export const DEFAULT_DEPARTMENTS = [
  "Accounts & Finance", "Administration", "Audit", "Dispatch", "Director",
  "Corporate Strategy and Planning", "Electrical & Maintenance", "Human Resource",
  "Human Resource & Administration", "Information Technology", "Logistics",
  "Manufacturing Engineering", "Marketing", "Operations", "Production",
  "Purchase", "Quality Assurance", "Research & Development", "Sales",
  "Sales & Marketing", "Service", "Store", "Tool Room", "Training and Development",
  "Transport", "Security", "Production Planning and Control", "Vendor Development"
];

export const LEAD_STAGES = [
  'lead_dashboard', 'hourly_work', '01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', 
  '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage', '07 - Final Stage', '08 - Transfer to Party'
];

export const DESIGNATIONS = [
  'Recruiter', 'Senior Recruiter', 'HR Manager', 'HR Executive',
  'Sales Manager', 'Sales Executive', 'Sales Officer',
  'Purchase Manager', 'Purchase Executive',
  'Operations Manager', 'Team Lead', 'Supervisor',
  'Director', 'General Manager', 'Assistant Manager',
  'IT Manager', 'System Administrator', 'Data Analyst',
  'Accountant', 'Finance Manager',
  'Plant Head', 'Production Manager', 'Quality Manager', 'Quality Engineer',
  'Maintenance Engineer', 'MIS Executive', 'Dispatch Executive', 'Store Executive',
  'Executive', 'Engineer', 'Officer', 'Operator',
  'Other'
];

export const WORK_LOCATION_TYPES = [
  'Headquarters',
  'Branch Office',
  'Factory / Plant',
  'Warehouse / Godown',
  'Sales Territory',
  'Field-Based',
  'Hybrid',
  'Primary',
  'Secondary',
  'Regional',
  'Territorial',
  'Temporary',
  'Group-Level',
  'National',
  'Global',
  'National/Global'
];

export const EMP_STATUS_OPTIONS = [
  'Active',
  'InActive',
  'Hold',
  'Resigned',
  'Terminated',
  'Draft',
  'Trash'
];

export const isMasterAdmin = (u) => {
  if (!u) return false;
  const email = (u.email || '').toLowerCase().trim();
  return (
    email === 'supujacreations@gmail.com' ||
    u.emp_id === 'MasterAdmin' ||
    u.emp_designation === 'Master Admin' ||
    u.module_access?.is_master_admin === true
  );
};

export function formatISTDate(dateInput) {
  if (!dateInput) return '-';
  try {
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return '-';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(d);
  } catch {
    return '-';
  }
}

export function formatISTDateTime(dateInput) {
  if (!dateInput) return '-';
  try {
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return '-';
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).format(d);
  } catch {
    return '-';
  }
}

export function getStatusBadgeStyle(status) {
  const s = (status || 'Active').toLowerCase();
  switch (s) {
    case 'active':
      return {
        bg: 'var(--hud-badge-active-bg, rgba(16, 185, 129, 0.12))',
        color: 'var(--hud-badge-active-fg, #059669)',
        border: 'var(--hud-badge-active-border, rgba(16, 185, 129, 0.30))',
        label: 'Active',
        dot: 'var(--hud-badge-active-dot, #10b981)'
      };
    case 'inactive':
      return {
        bg: 'var(--hud-badge-inactive-bg, rgba(239, 68, 68, 0.11))',
        color: 'var(--hud-badge-inactive-fg, #dc2626)',
        border: 'var(--hud-badge-inactive-border, rgba(239, 68, 68, 0.28))',
        label: 'InActive',
        dot: 'var(--hud-badge-inactive-dot, #ef4444)'
      };
    case 'hold':
      return {
        bg: 'var(--hud-badge-hold-bg, rgba(245, 158, 11, 0.12))',
        color: 'var(--hud-badge-hold-fg, #d97706)',
        border: 'var(--hud-badge-hold-border, rgba(245, 158, 11, 0.30))',
        label: 'On Hold',
        dot: 'var(--hud-badge-hold-dot, #f59e0b)'
      };
    case 'resigned':
      return {
        bg: 'var(--hud-badge-resigned-bg, rgba(139, 92, 246, 0.12))',
        color: 'var(--hud-badge-resigned-fg, #7c3aed)',
        border: 'var(--hud-badge-resigned-border, rgba(139, 92, 246, 0.30))',
        label: 'Resigned',
        dot: 'var(--hud-badge-resigned-dot, #8b5cf6)'
      };
    case 'terminated':
      return {
        bg: 'var(--hud-badge-terminated-bg, rgba(220, 38, 38, 0.16))',
        color: 'var(--hud-badge-terminated-fg, #dc2626)',
        border: 'var(--hud-badge-terminated-border, rgba(220, 38, 38, 0.38))',
        label: 'Terminated',
        dot: 'var(--hud-badge-terminated-dot, #ef4444)'
      };
    case 'draft':
      return {
        bg: 'var(--hud-badge-draft-bg, rgba(100, 116, 139, 0.12))',
        color: 'var(--hud-badge-draft-fg, #64748b)',
        border: 'var(--hud-badge-draft-border, rgba(100, 116, 139, 0.26))',
        label: 'Draft',
        dot: 'var(--hud-badge-draft-dot, #94a3b8)'
      };
    case 'trash':
      return {
        bg: 'var(--hud-badge-trash-bg, rgba(71, 85, 105, 0.18))',
        color: 'var(--hud-badge-trash-fg, #475569)',
        border: 'var(--hud-badge-trash-border, rgba(71, 85, 105, 0.35))',
        label: 'Trash',
        dot: 'var(--hud-badge-trash-dot, #64748b)'
      };
    default:
      return {
        bg: 'var(--hud-badge-default-bg, rgba(100, 116, 139, 0.12))',
        color: 'var(--hud-badge-default-fg, #64748b)',
        border: 'var(--hud-badge-default-border, rgba(100, 116, 139, 0.28))',
        label: status || 'Unknown',
        dot: 'var(--hud-badge-default-dot, #64748b)'
      };
  }
}

export function HoverIconButton({ icon: Icon, label, bg, color, borderColor, hoverBg, onClick, disabled = false, size = 14 }) {
  const [hovered, setHovered] = useState(false);

  return (
    <div className="relative inline-flex shrink-0">
      <button
        type="button"
        data-flat="true"
        disabled={disabled}
        onClick={onClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        aria-label={label || undefined}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border p-0 transition-all duration-150 ${
          disabled
            ? 'cursor-not-allowed opacity-45'
            : 'cursor-pointer hover:-translate-y-px hover:shadow-sm'
        }`}
        style={{
          backgroundColor: disabled ? 'rgba(148, 163, 184, 0.12)' : hovered ? (hoverBg || bg) : (bg || 'var(--bg-surface)'),
          color: disabled ? 'var(--text-secondary)' : (color || 'var(--text-primary)'),
          borderColor: disabled ? 'var(--border-light)' : (borderColor || 'var(--border-light)'),
        }}
      >
        <Icon size={size} />
      </button>

      {hovered && !disabled && label && (
        <div className="pointer-events-none absolute bottom-full left-1/2 z-[100] mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white shadow-lg">
          {label}
          <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-900" />
        </div>
      )}
    </div>
  );
}
