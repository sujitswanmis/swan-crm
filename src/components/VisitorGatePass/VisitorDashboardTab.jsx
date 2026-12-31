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
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ExecutiveKpiCard, ExecutiveKpiGrid } from '@/components/common/ExecutiveKpiCard';
import { StatusBadge } from './VgpMobileCard';
import styles from './VisitorGatePass.module.css';
import {
  addDaysISO,
  formatISTDate,
  formatISTDateTime,
  getISTDateISOFromValue,
  getISTTodayISO,
  isEmployeePassOverdue,
} from '@/lib/visitorGatePass';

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

  const trend7 = useMemo(() => {
    const days = [];
    for (let i = -6; i <= 0; i += 1) {
      const iso = addDaysISO(today, i);
      days.push({ iso, label: `${iso.slice(8, 10)}/${iso.slice(5, 7)}`, in: 0, out: 0 });
    }
    const byIso = new Map(days.map((d) => [d.iso, d]));
    for (const mv of movementLogs || []) {
      const iso = getISTDateISOFromValue(mv.occurred_at);
      const bucket = byIso.get(iso);
      if (!bucket) continue;
      if (mv.direction === 'IN') bucket.in += 1;
      else bucket.out += 1;
    }
    return days;
  }, [movementLogs, today]);

  const mixCounts = useMemo(() => ([
    { label: 'Visitor Passes', count: visitorPasses.length, color: '#059669' },
    { label: 'Employee Passes', count: employeePasses.length, color: '#2563eb' },
    { label: 'RGP (Returnable)', count: materialPasses.filter((m) => m.pass_type === 'RGP').length, color: '#d97706' },
    { label: 'NRGP (Outward)', count: materialPasses.filter((m) => m.pass_type === 'NRGP').length, color: '#4f46e5' },
  ]), [visitorPasses, employeePasses, materialPasses]);
  const maxMix = Math.max(1, ...mixCounts.map((x) => x.count));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className={styles.card} style={{ padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 13.5, fontWeight: 800 }}>Gate Operations Overview</div>
          <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>Live snapshot · {formatISTDate(today)} (IST)</div>
        </div>
        <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', flex: '1 1 auto', justifyContent: 'flex-end' }}>
          <button type="button" onClick={() => onNavigate?.('security_desk')} style={actionBtn('#0f766e')}>
            <QrCode size={14} /> Security Desk
          </button>
          {canAddVisitor && (
            <button type="button" onClick={onQuickWalkIn} style={actionBtn('#4f46e5')}>
              <UserPlus size={14} /> Walk-In
            </button>
          )}
          {canAddEmployee && (
            <button type="button" onClick={onNewEmployeePass} style={actionBtn('#2563eb')}>
              <Briefcase size={14} /> Emp Pass
            </button>
          )}
          {canAddMaterial && (
            <button type="button" onClick={() => onNewMaterialPass?.('RGP')} style={actionBtn('#d97706')}>
              <Package size={14} /> RGP / NRGP
            </button>
          )}
        </div>
      </div>

      <ExecutiveKpiGrid cols={6}>
        <ExecutiveKpiCard label="Visitors Inside" value={stats.insideVisitors.length} sub={`${stats.visitorsToday.length} today`} icon={UserCheck} tone="emerald" onClick={() => onNavigate?.('visitor_passes')} />
        <ExecutiveKpiCard label="Pending Approvals" value={stats.pendingVisitorApprovals.length + stats.pendingEmpApprovals.length} sub={`${stats.pendingVisitorApprovals.length} vis · ${stats.pendingEmpApprovals.length} emp`} icon={BadgeCheck} tone="amber" onClick={() => onNavigate?.('visitor_passes')} />
        <ExecutiveKpiCard label="Employees Out" value={stats.employeesOut.length} sub={`${stats.employeesOverdue.length} late return`} icon={Briefcase} tone={stats.employeesOverdue.length > 0 ? 'rose' : 'blue'} onClick={() => onNavigate?.('employee_passes')} />
        <ExecutiveKpiCard label="Active RGP" value={stats.activeRgps.length} sub="Returnable out" icon={Package} tone="orange" onClick={() => onNavigate?.('rgp_tracker')} />
        <ExecutiveKpiCard label="Overdue RGPs" value={stats.overdueRgps.length} sub="Past due date" icon={AlertTriangle} tone={stats.overdueRgps.length > 0 ? 'rose' : 'slate'} onClick={() => onNavigate?.('rgp_tracker')} />
        <ExecutiveKpiCard label="NRGP Today" value={stats.nrgpToday.length} sub="Non-returnable" icon={ArrowUpRight} tone="indigo" onClick={() => onNavigate?.('material_passes')} />
      </ExecutiveKpiGrid>

      <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        <div className={styles.card} style={{ padding: 14 }}>
          <div style={cardHead}>
            <span style={cardTitle}>7-Day Gate Movement (IN vs OUT)</span>
          </div>
          <div style={{ width: '100%', height: 195 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend7} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--spc-view-border, #e2e8f0)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--spc-view-muted, #64748b)' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--spc-view-muted, #64748b)' }} />
                <Tooltip contentStyle={{ borderRadius: 10, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11.5 }} />
                <Bar dataKey="in" name="Gate IN" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="out" name="Gate OUT" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={styles.card} style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={cardHead}>
            <span style={cardTitle}>Pass Type Mix</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: 1, justifyContent: 'center' }}>
            {mixCounts.map((item) => (
              <div key={item.label}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>
                  <span>{item.label}</span>
                  <span>{item.count}</span>
                </div>
                <div style={{ width: '100%', height: 8, borderRadius: 999, background: 'var(--spc-view-raised, #e2e8f0)', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.round((item.count / maxMix) * 100)}%`, height: '100%', borderRadius: 999, background: item.color }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div data-vgp-grid="two" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
        <div className={styles.card} style={{ padding: 14 }}>
          <div style={cardHead}>
            <span style={cardTitle}><ShieldCheck size={16} color="#059669" /> Currently Inside ({stats.insideVisitors.length})</span>
            <button type="button" onClick={() => onNavigate?.('visitor_passes')} style={linkBtn}>View all</button>
          </div>
          {stats.insideVisitors.length === 0 ? (
            <div className={styles.emptyBox}>No visitors currently checked in.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stats.insideVisitors.slice(0, 6).map((v) => (
                <div key={v.id} className={styles.rowBox}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{v.visitor_name} <span style={mutedSub}>({v.pass_code})</span></div>
                    <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                      {v.company_name || v.visitor_type} · Host: {v.host_name || '—'} · In: {formatISTDateTime(v.check_in_at)}
                    </div>
                  </div>
                  <button type="button" onClick={() => onOpenPrint?.('VISITOR', v)} className={styles.actionBtnSm}>QR</button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={styles.card} style={{ padding: 14 }}>
          <div style={cardHead}>
            <span style={cardTitle}><Clock size={16} color="#2563eb" /> Employees Out ({stats.employeesOut.length})</span>
            <button type="button" onClick={() => onNavigate?.('employee_passes')} style={linkBtn}>View all</button>
          </div>
          {stats.employeesOut.length === 0 ? (
            <div className={styles.emptyBox}>All employees with return passes are currently inside.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stats.employeesOut.slice(0, 6).map((e) => {
                const overdue = isEmployeePassOverdue(e);
                return (
                  <div key={e.id} className={`${styles.rowBox} ${overdue ? styles.rowBoxOverdue : ''}`}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{e.emp_name} {overdue && <span style={{ color: '#be123c', fontSize: 10.5, fontWeight: 800 }}>• LATE</span>}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                        {e.pass_code} · Due back: {formatISTDateTime(e.expected_return_at)}
                      </div>
                    </div>
                    <StatusBadge status={e.status} labelOverride={overdue ? 'Late' : ''} toneOverride={overdue ? 'rose' : ''} />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className={styles.card} style={{ padding: 14 }}>
          <div style={cardHead}>
            <span style={cardTitle}><AlertTriangle size={16} color="#dc2626" /> RGP Pending ({stats.activeRgps.length})</span>
            <button type="button" onClick={() => onNavigate?.('rgp_tracker')} style={linkBtn}>Open Tracker</button>
          </div>
          {stats.activeRgps.length === 0 ? (
            <div className={styles.emptyBox}>Zero pending returnable gate passes.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stats.activeRgps.slice().sort((a, b) => (b.days_overdue || 0) - (a.days_overdue || 0)).slice(0, 6).map((m) => (
                <div key={m.id} className={`${styles.rowBox} ${(m.days_overdue || 0) > 0 ? styles.rowBoxOverdue : ''}`}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{m.pass_code} — {m.party_name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                      Due: {formatISTDate(m.expected_return_date)}{(m.days_overdue || 0) > 0 ? ` (${m.days_overdue}d overdue)` : ''}
                    </div>
                  </div>
                  <StatusBadge status={m.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={styles.card} style={{ padding: 14 }}>
          <div style={cardHead}>
            <span style={cardTitle}><ArrowDownLeft size={16} color="#4f46e5" /> Recent Movements</span>
            <button type="button" onClick={() => onNavigate?.('movement_logs')} style={linkBtn}>Full Log</button>
          </div>
          {movementLogs.length === 0 ? (
            <div className={styles.emptyBox}>No gate movements recorded yet.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {movementLogs.slice(0, 6).map((mv) => (
                <div key={mv.id} className={styles.rowBox}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                      <span style={{ color: mv.direction === 'IN' ? '#059669' : '#c2410c', marginRight: 6 }}>
                        {mv.direction === 'IN' ? '↓ IN' : '↑ OUT'}
                      </span>
                      {mv.subject_name} <span style={mutedSub}>({mv.pass_code})</span>
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>
                      {mv.entity_kind} · {mv.gate_name} · {formatISTDateTime(mv.occurred_at)}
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

const cardHead = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 };
const cardTitle = { fontSize: 13.5, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 };
const mutedSub = { fontWeight: 500, color: 'var(--spc-view-muted, #64748b)', fontSize: 11.5 };
const linkBtn = { background: 'transparent', border: 'none', color: 'var(--accent-color, #4f46e5)', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' };
const actionBtn = (bg) => ({
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5,
  minHeight: 36, padding: '6px 12px', borderRadius: 8, border: 'none',
  background: bg, color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
});
