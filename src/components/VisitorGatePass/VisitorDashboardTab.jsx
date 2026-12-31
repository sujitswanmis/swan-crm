'use client';

import React, { useMemo } from 'react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  Briefcase,
  Clock,
  Package,
  QrCode,
  ShieldCheck,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { ExecutiveKpiCard, ExecutiveKpiGrid } from '@/components/common/ExecutiveKpiCard';
import styles from './VisitorGatePass.module.css';
import {
  formatISTDate,
  formatISTDateTime,
  getISTDateISOFromValue,
  getISTTodayISO,
  getStatusMeta,
  isEmployeePassOverdue,
} from '@/lib/visitorGatePass';

const TONE_MAP = {
  emerald: { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' },
  amber: { bg: '#fffbeb', text: '#b45309', border: '#fde68a' },
  orange: { bg: '#fff7ed', text: '#c2410c', border: '#fed7aa' },
  rose: { bg: '#fff1f2', text: '#be123c', border: '#fecdd3' },
  indigo: { bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe' },
  sky: { bg: '#f0f9ff', text: '#0369a1', border: '#bae6fd' },
  slate: { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' },
};

function Badge({ status }) {
  const m = getStatusMeta(status);
  const c = TONE_MAP[m.tone] || TONE_MAP.slate;
  return (
    <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, background: c.bg, color: c.text, border: `1px solid ${c.border}`, whiteSpace: 'nowrap' }}>
      {m.label}
    </span>
  );
}

export default function VisitorDashboardTab({
  visitorPasses = [],
  employeePasses = [],
  materialPasses = [],
  movementLogs = [],
  canAddVisitor = false,
  canAddEmployee = false,
  canAddMaterial = false,
  onNavigate,
  onQuickWalkIn,
  onNewEmployeePass,
  onNewMaterialPass,
  onOpenPrint,
}) {
  const today = getISTTodayISO();

  const stats = useMemo(() => {
    const insideVisitors = visitorPasses.filter((v) => v.status === 'CHECKED_IN');
    const visitorsToday = visitorPasses.filter((v) => getISTDateISOFromValue(v.check_in_at || v.created_at) === today);
    const pendingVisitorApprovals = visitorPasses.filter((v) => v.status === 'PENDING_APPROVAL');
    const employeesOut = employeePasses.filter((e) => e.status === 'OUT');
    const employeesOverdue = employeesOut.filter((e) => isEmployeePassOverdue(e));
    const pendingEmpApprovals = employeePasses.filter((e) => e.status === 'PENDING_APPROVAL');
    const activeRgps = materialPasses.filter((m) => m.pass_type === 'RGP' && ['OUT', 'PARTIALLY_RETURNED'].includes(m.status));
    const overdueRgps = activeRgps.filter((m) => (m.days_overdue || 0) > 0);
    const nrgpToday = materialPasses.filter((m) => m.pass_type === 'NRGP' && getISTDateISOFromValue(m.dispatched_at || m.created_at) === today);
    return {
      insideVisitors,
      visitorsToday,
      pendingVisitorApprovals,
      employeesOut,
      employeesOverdue,
      pendingEmpApprovals,
      activeRgps,
      overdueRgps,
      nrgpToday,
    };
  }, [visitorPasses, employeePasses, materialPasses, today]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Quick Action Strip */}
      <div className={styles.card} style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 800 }}>Gate Operations Overview</div>
          <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>Live snapshot for {formatISTDate(today)} (IST)</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" onClick={() => onNavigate?.('security_desk')} style={actionBtn('#0f766e')}>
            <QrCode size={14} /> Open Security Desk
          </button>
          {canAddVisitor && (
            <button type="button" onClick={onQuickWalkIn} style={actionBtn('#4f46e5')}>
              <UserPlus size={14} /> Walk-In Visitor
            </button>
          )}
          {canAddEmployee && (
            <button type="button" onClick={onNewEmployeePass} style={actionBtn('#2563eb')}>
              <Briefcase size={14} /> Employee Pass
            </button>
          )}
          {canAddMaterial && (
            <button type="button" onClick={() => onNewMaterialPass?.('RGP')} style={actionBtn('#d97706')}>
              <Package size={14} /> New RGP / NRGP
            </button>
          )}
        </div>
      </div>

      {/* KPIs */}
      <ExecutiveKpiGrid cols={6}>
        <ExecutiveKpiCard label="Visitors Inside Now" value={stats.insideVisitors.length} sub={`${stats.visitorsToday.length} total today`} icon={UserCheck} tone="emerald" onClick={() => onNavigate?.('visitor_passes')} />
        <ExecutiveKpiCard label="Pending Approvals" value={stats.pendingVisitorApprovals.length + stats.pendingEmpApprovals.length} sub={`${stats.pendingVisitorApprovals.length} visitor · ${stats.pendingEmpApprovals.length} emp`} icon={BadgeCheck} tone="amber" onClick={() => onNavigate?.('visitor_passes')} />
        <ExecutiveKpiCard label="Employees Currently Out" value={stats.employeesOut.length} sub={`${stats.employeesOverdue.length} overdue return`} icon={Briefcase} tone={stats.employeesOverdue.length > 0 ? 'rose' : 'blue'} onClick={() => onNavigate?.('employee_passes')} />
        <ExecutiveKpiCard label="Active RGP Pending" value={stats.activeRgps.length} sub="Returnable outside gate" icon={Package} tone="orange" onClick={() => onNavigate?.('rgp_tracker')} />
        <ExecutiveKpiCard label="Overdue RGPs" value={stats.overdueRgps.length} sub="Past expected return date" icon={AlertTriangle} tone={stats.overdueRgps.length > 0 ? 'rose' : 'slate'} onClick={() => onNavigate?.('rgp_tracker')} />
        <ExecutiveKpiCard label="NRGP Dispatched Today" value={stats.nrgpToday.length} sub="Non-returnable outward" icon={ArrowUpRight} tone="indigo" onClick={() => onNavigate?.('material_passes')} />
      </ExecutiveKpiGrid>

      <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
        {/* Visitors Currently Inside */}
        <div className={styles.card} style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
              <ShieldCheck size={16} color="#059669" /> Currently Inside ({stats.insideVisitors.length})
            </div>
            <button type="button" onClick={() => onNavigate?.('visitor_passes')} style={linkBtn}>View all</button>
          </div>
          {stats.insideVisitors.length === 0 ? (
            <div style={emptyBox}>No visitors currently checked in.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stats.insideVisitors.slice(0, 6).map((v) => (
                <div key={v.id} style={rowBox}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{v.visitor_name} <span style={{ fontWeight: 500, color: 'var(--spc-view-muted, #64748b)' }}>({v.pass_code})</span></div>
                    <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                      {v.company_name || v.visitor_type} · Host: {v.host_name || '—'} · In: {formatISTDateTime(v.check_in_at)}
                    </div>
                  </div>
                  <button type="button" onClick={() => onOpenPrint?.('VISITOR', v)} style={chipBtn}>QR</button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Employees Out & Late Alerts */}
        <div className={styles.card} style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Clock size={16} color="#2563eb" /> Employees Currently Out ({stats.employeesOut.length})
            </div>
            <button type="button" onClick={() => onNavigate?.('employee_passes')} style={linkBtn}>View all</button>
          </div>
          {stats.employeesOut.length === 0 ? (
            <div style={emptyBox}>All employees with return passes are currently inside.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stats.employeesOut.slice(0, 6).map((e) => {
                const overdue = isEmployeePassOverdue(e);
                return (
                  <div key={e.id} style={{ ...rowBox, borderColor: overdue ? '#fecdd3' : undefined, background: overdue ? '#fff1f2' : undefined }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13, color: overdue ? '#be123c' : undefined }}>
                        {e.emp_name} {overdue && <span style={{ fontSize: 10.5, fontWeight: 800 }}>• LATE</span>}
                      </div>
                      <div style={{ fontSize: 11.5, color: overdue ? '#9f1239' : 'var(--spc-view-muted, #64748b)' }}>
                        {e.pass_code} · {e.pass_type} · Due back: {formatISTDateTime(e.expected_return_at)}
                      </div>
                    </div>
                    <Badge status={e.status} />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Overdue RGPs */}
        <div className={styles.card} style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={16} color="#dc2626" /> RGP Overdue / Pending ({stats.activeRgps.length})
            </div>
            <button type="button" onClick={() => onNavigate?.('rgp_tracker')} style={linkBtn}>Open Tracker</button>
          </div>
          {stats.activeRgps.length === 0 ? (
            <div style={emptyBox}>Zero pending returnable gate passes.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stats.activeRgps
                .slice()
                .sort((a, b) => (b.days_overdue || 0) - (a.days_overdue || 0))
                .slice(0, 6)
                .map((m) => (
                  <div key={m.id} style={rowBox}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{m.pass_code} — {m.party_name}</div>
                      <div style={{ fontSize: 11.5, color: (m.days_overdue || 0) > 0 ? '#be123c' : 'var(--spc-view-muted, #64748b)' }}>
                        Due: {formatISTDate(m.expected_return_date)}
                        {(m.days_overdue || 0) > 0 ? ` (${m.days_overdue}d overdue)` : ''} · Pending Qty: {Number((Number(m.total_qty_out) - Number(m.total_qty_returned)).toFixed(3))}
                      </div>
                    </div>
                    <Badge status={m.status} />
                  </div>
                ))}
            </div>
          )}
        </div>

        {/* Recent Gate Movement */}
        <div className={styles.card} style={{ padding: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ fontSize: 13.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
              <ArrowDownLeft size={16} color="#4f46e5" /> Recent Gate Movements
            </div>
            <button type="button" onClick={() => onNavigate?.('movement_logs')} style={linkBtn}>Full Log</button>
          </div>
          {movementLogs.length === 0 ? (
            <div style={emptyBox}>No gate movements recorded yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {movementLogs.slice(0, 6).map((mv) => (
                <div key={mv.id} style={rowBox}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                      <span style={{ color: mv.direction === 'IN' ? '#059669' : '#c2410c', marginRight: 6 }}>
                        {mv.direction === 'IN' ? '↓ IN' : '↑ OUT'}
                      </span>
                      {mv.subject_name} <span style={{ fontWeight: 500, color: 'var(--spc-view-muted, #64748b)' }}>({mv.pass_code})</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                      {mv.entity_kind} · {mv.gate_name} · {formatISTDateTime(mv.occurred_at)} · by {mv.actor_name || 'Guard'}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const actionBtn = (bg) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  padding: '7px 12px',
  borderRadius: 8,
  border: 'none',
  background: bg,
  color: '#fff',
  fontSize: 12.5,
  fontWeight: 700,
  cursor: 'pointer',
});

const linkBtn = {
  background: 'transparent',
  border: 'none',
  color: 'var(--accent-color, #4f46e5)',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
};

const chipBtn = {
  padding: '4px 10px',
  borderRadius: 7,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  background: 'transparent',
  color: 'inherit',
  fontSize: 11.5,
  fontWeight: 700,
  cursor: 'pointer',
};

const emptyBox = {
  padding: '16px 12px',
  textAlign: 'center',
  fontSize: 12.5,
  color: 'var(--spc-view-muted, #64748b)',
  border: '1px dashed var(--spc-view-border, #cbd5e1)',
  borderRadius: 10,
};

const rowBox = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 10,
  padding: '8px 10px',
  borderRadius: 10,
  border: '1px solid var(--spc-view-border, #e2e8f0)',
  background: 'var(--spc-view-raised, #f8fafc)',
};
