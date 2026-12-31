'use client';

import React, { useMemo, useState } from 'react';
import styles from './VisitorGatePass.module.css';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
import { formatISTDateTime } from '@/lib/visitorGatePass';

export function MovementLogsTab({ logs = [] }) {
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState('ALL');
  const [dirFilter, setDirFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((mv) => {
      if (kindFilter !== 'ALL' && mv.entity_kind !== kindFilter) return false;
      if (dirFilter !== 'ALL' && mv.direction !== dirFilter) return false;
      if (!q) return true;
      return (
        String(mv.pass_code || '').toLowerCase().includes(q) ||
        String(mv.subject_name || '').toLowerCase().includes(q) ||
        String(mv.party_or_company || '').toLowerCase().includes(q) ||
        String(mv.gate_name || '').toLowerCase().includes(q) ||
        String(mv.actor_name || '').toLowerCase().includes(q) ||
        String(mv.vehicle_no || '').toLowerCase().includes(q)
      );
    });
  }, [logs, search, kindFilter, dirFilter]);

  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);

  const handleExport = () => {
    const headers = ['Time (IST)', 'Direction', 'Event', 'Kind', 'Pass Code', 'Subject', 'Company / Dept', 'Vehicle', 'Qty / Persons', 'Gate', 'Branch', 'Guard', 'Remarks'];
    const rows = filtered.map((m) => [
      formatISTDateTime(m.occurred_at), m.direction, m.event_type, m.entity_kind, m.pass_code,
      m.subject_name, m.party_or_company || '', m.vehicle_no || '', m.person_or_qty_label || '',
      m.gate_name, m.branch_name, m.actor_name || '', m.remarks || '',
    ]);
    downloadCsvRows('gate_movement_logs.csv', headers, rows);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <UniversalFilterBar
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search pass code, person, party, vehicle, gate, guard…"
        activeFilterCount={(kindFilter !== 'ALL' ? 1 : 0) + (dirFilter !== 'ALL' ? 1 : 0)}
        onReset={() => { setSearch(''); setKindFilter('ALL'); setDirFilter('ALL'); setPage(1); }}
        filters={
          <>
            <select className={UFB_SELECT_CLASS} value={kindFilter} onChange={(e) => { setKindFilter(e.target.value); setPage(1); }}>
              <option value="ALL">All Types</option>
              <option value="VISITOR">Visitor</option>
              <option value="EMPLOYEE">Employee</option>
              <option value="RGP">RGP</option>
              <option value="NRGP">NRGP</option>
            </select>
            <select className={UFB_SELECT_CLASS} value={dirFilter} onChange={(e) => { setDirFilter(e.target.value); setPage(1); }}>
              <option value="ALL">IN + OUT</option>
              <option value="IN">IN Only</option>
              <option value="OUT">OUT Only</option>
            </select>
          </>
        }
        actions={<ExportSplitButton onExportCsv={handleExport} filteredCount={filtered.length} totalCount={logs.length} />}
      />

      <div className={styles.card} style={{ overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 900, borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr>
                <th style={thStyle}>Time (IST)</th>
                <th style={thStyle}>Direction</th>
                <th style={thStyle}>Type / Code</th>
                <th style={thStyle}>Subject &amp; Details</th>
                <th style={thStyle}>Vehicle / Qty</th>
                <th style={thStyle}>Gate / Guard</th>
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)' }}>No gate movement logs recorded yet.</td></tr>
              ) : paged.map((mv) => (
                <tr key={mv.id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{formatISTDateTime(mv.occurred_at)}</td>
                  <td style={tdStyle}>
                    <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 800, background: mv.direction === 'IN' ? '#ecfdf5' : '#fff7ed', color: mv.direction === 'IN' ? '#047857' : '#c2410c', border: `1px solid ${mv.direction === 'IN' ? '#a7f3d0' : '#fed7aa'}` }}>
                      {mv.direction === 'IN' ? '↓ IN' : '↑ OUT'}
                    </span>
                  </td>
                  <td style={tdStyle}>
                    <div style={{ fontWeight: 800 }}>{mv.pass_code}</div>
                    <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{mv.entity_kind} · {mv.event_type}</div>
                  </td>
                  <td style={tdStyle}>
                    <div style={{ fontWeight: 700 }}>{mv.subject_name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--spc-view-muted, #64748b)' }}>{mv.party_or_company || mv.remarks || '—'}</div>
                  </td>
                  <td style={{ ...tdStyle, fontSize: 12 }}>{mv.vehicle_no || '—'} · {mv.person_or_qty_label || '—'}</td>
                  <td style={tdStyle}>
                    <div>{mv.gate_name} ({mv.branch_name})</div>
                    <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>by {mv.actor_name || '—'}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <StandardTablePagination currentPage={page} totalRecords={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }} />
      </div>
    </div>
  );
}

export function AuditExportTab({ auditLogs = [] }) {
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((a) => {
      if (entityFilter !== 'ALL' && a.entity_type !== entityFilter) return false;
      if (!q) return true;
      return (
        String(a.action || '').toLowerCase().includes(q) ||
        String(a.actor_name || '').toLowerCase().includes(q) ||
        String(a.pass_code || '').toLowerCase().includes(q) ||
        String(a.summary || '').toLowerCase().includes(q)
      );
    });
  }, [auditLogs, search, entityFilter]);

  const paged = useMemo(() => filtered.slice((page - 1) * pageSize, page * pageSize), [filtered, page, pageSize]);

  const handleExport = () => {
    const headers = ['Time (IST)', 'Action', 'Entity Type', 'Pass Code', 'Actor', 'Role', 'Summary'];
    const rows = filtered.map((a) => [
      formatISTDateTime(a.created_at), a.action, a.entity_type, a.pass_code || '', a.actor_name || '', a.actor_role || '', a.summary || '',
    ]);
    downloadCsvRows('visitor_gate_pass_audit.csv', headers, rows);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <UniversalFilterBar
        searchValue={search}
        onSearchChange={(val) => { setSearch(val); setPage(1); }}
        searchPlaceholder="Search action, actor, pass code, summary…"
        activeFilterCount={entityFilter !== 'ALL' ? 1 : 0}
        onReset={() => { setSearch(''); setEntityFilter('ALL'); setPage(1); }}
        filters={
          <select className={UFB_SELECT_CLASS} value={entityFilter} onChange={(e) => { setEntityFilter(e.target.value); setPage(1); }}>
            <option value="ALL">All Entities</option>
            <option value="VISITOR">Visitor</option>
            <option value="EMPLOYEE">Employee</option>
            <option value="RGP">RGP</option>
            <option value="NRGP">NRGP</option>
            <option value="SETTINGS">Settings</option>
          </select>
        }
        actions={<ExportSplitButton onExportCsv={handleExport} filteredCount={filtered.length} totalCount={auditLogs.length} />}
      />

      <div className={styles.card} style={{ overflow: 'hidden' }}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 840, borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr>
                <th style={thStyle}>Time (IST)</th>
                <th style={thStyle}>Action</th>
                <th style={thStyle}>Entity / Pass</th>
                <th style={thStyle}>Actor</th>
                <th style={thStyle}>Summary</th>
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 ? (
                <tr><td colSpan={5} style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)' }}>No audit entries yet.</td></tr>
              ) : paged.map((a) => (
                <tr key={a.id} style={{ borderTop: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                  <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>{formatISTDateTime(a.created_at)}</td>
                  <td style={{ ...tdStyle, fontWeight: 700 }}>{a.action}</td>
                  <td style={tdStyle}>{a.entity_type}{a.pass_code ? ` · ${a.pass_code}` : ''}</td>
                  <td style={tdStyle}>
                    <div>{a.actor_name || '—'}</div>
                    <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)' }}>{a.actor_role || ''}</div>
                  </td>
                  <td style={tdStyle}>{a.summary || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <StandardTablePagination currentPage={page} totalRecords={filtered.length} pageSize={pageSize} onPageChange={setPage} onPageSizeChange={(sz) => { setPageSize(sz); setPage(1); }} />
      </div>
    </div>
  );
}

const thStyle = { padding: '9px 10px', textAlign: 'left', fontSize: 11.5, fontWeight: 800, color: 'var(--spc-view-muted, #475569)', whiteSpace: 'nowrap' };
const tdStyle = { padding: '9px 10px', verticalAlign: 'middle' };
