'use client';

import MobileTableView from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import React, { useState, useMemo, useEffect } from 'react';
import { 
  Users, Search, CheckCircle2, XCircle, Key, Pencil, MessageSquare, 
  RefreshCw, AlertCircle, Eye, EyeOff, ShieldCheck, UserCheck 
} from 'lucide-react';
import { toggleUserApproval, updateEmployeeDetailsAdmin } from '@/app/actions/team';
import { HoverIconButton, formatISTDateTime } from '../utils/userManagementUtils';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';

const DEFAULT_PUBLIC_USERS_COL_WIDTHS = {
  customer: 240,
  contact: 180,
  registered_date: 160,
  approval: 160,
  actions: 140
};

const MIN_PUBLIC_USERS_COL_WIDTHS = {
  customer: 140,
  contact: 120,
  registered_date: 110,
  approval: 120,
  actions: 100
};

export default function PublicUsersTab({
  users = [],
  onRefresh = () => {},
  onResetPassword = () => {}
}) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterApproved, setFilterApproved] = useState('All'); // 'All' | 'Approved' | 'Pending'
  const [togglingId, setTogglingId] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.defaultPageSize) {
          if (settings.defaultPageSize === 'All') return 100000;
          return parseInt(settings.defaultPageSize, 10) || 15;
        }
      } catch (e) {}
    }
    return 15;
  });

  // Column Resizing Hook (Lead Data Pattern)
  const {
    colWidths,
    resizingCol,
    handleResizeStart,
    resetColWidth,
    getTotalTableWidth
  } = useTableColumnResize(
    'public_users_table_col_widths',
    DEFAULT_PUBLIC_USERS_COL_WIDTHS,
    MIN_PUBLIC_USERS_COL_WIDTHS
  );

  // Edit Public User Modal State
  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({ emp_name: '', emp_mobile: '' });
  const [savingEdit, setSavingEdit] = useState(false);

  // Filter only customers
  const customerUsers = useMemo(() => {
    return (users || []).filter(u => u.role === 'customer');
  }, [users]);

  const filteredCustomers = useMemo(() => {
    let result = customerUsers;

    if (filterApproved === 'Approved') {
      result = result.filter(u => u.is_approved === true);
    } else if (filterApproved === 'Pending') {
      result = result.filter(u => !u.is_approved);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(u => {
        const name = (u.emp_name || '').toLowerCase();
        const email = (u.email || '').toLowerCase();
        const mobile = (u.emp_mobile || '').toLowerCase();
        return name.includes(q) || email.includes(q) || mobile.includes(q);
      });
    }

    return result;
  }, [customerUsers, filterApproved, searchQuery]);

  // Reset page on filter/search change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterApproved]);

  const paginatedCustomers = useMemo(() => {
    if (pageSize === 100000) return filteredCustomers;
    const start = (currentPage - 1) * pageSize;
    return filteredCustomers.slice(start, start + pageSize);
  }, [filteredCustomers, currentPage, pageSize]);

  const handleToggleApproval = async (user) => {
    setTogglingId(user.user_id);
    try {
      await toggleUserApproval(user.user_id, !user.is_approved);
      onRefresh();
    } catch (err) {
      alert("Error updating approval status: " + err.message);
    } finally {
      setTogglingId(null);
    }
  };

  const handleEditClick = (u) => {
    setEditingUser(u);
    setEditForm({
      emp_name: u.emp_name || '',
      emp_mobile: u.emp_mobile || ''
    });
  };

  const handleSaveEdit = async () => {
    if (!editForm.emp_name.trim()) {
      alert("Name is required.");
      return;
    }
    setSavingEdit(true);
    try {
      const payload = {
        emp_id: editingUser.emp_id || 'CUSTOMER',
        emp_name: editForm.emp_name,
        emp_department: editingUser.emp_department || 'Customer Support',
        emp_designation: editingUser.emp_designation || 'Customer',
        emp_mobile: editForm.emp_mobile,
        company: editingUser.company || 'Public'
      };
      const res = await updateEmployeeDetailsAdmin(editingUser.user_id, payload);
      if (res && res.success) {
        setEditingUser(null);
        onRefresh();
      } else {
        alert(res?.error || "Failed to update public user details");
      }
    } catch (e) {
      alert("Failed to update user: " + e.message);
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 w-full">
      {/* Intro Header */}
      <div className="crm-saas-card px-4 py-3 flex justify-between items-center flex-wrap gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-teal-500/12 text-teal-700 dark:text-teal-300 border border-solid border-teal-500/25 flex items-center justify-center shrink-0">
            <Users size={18} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="m-0 text-[15px] font-bold text-ink">
                External &amp; Customer Users Directory
              </h3>
              <span className="inline-flex items-center rounded-full border border-solid border-line bg-canvas px-2 py-0.5 text-[11px] font-bold text-ink tabular-nums">
                {customerUsers.length} Total
              </span>
            </div>
            <p className="m-0 mt-0.5 text-[12px] text-muted">
              Manage client and vendor portal registrations, access verification, and credentials
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-flat="true"
            onClick={onRefresh}
            className="crm-saas-btn-secondary h-8 px-3 text-[12px] cursor-pointer inline-flex items-center gap-1.5"
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Search & Filter Controls */}
      <div className="crm-saas-card px-3 py-2 flex flex-wrap gap-2.5 items-center justify-between">
        <div className="relative flex-1 min-w-[220px] sm:max-w-[360px]">
          <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search customer by name, email, mobile..."
            className="crm-saas-input w-full h-8 py-0 pl-8 pr-3 text-[12.5px] bg-canvas text-ink outline-none"
          />
        </div>

        <div className="crm-saas-pill-track">
          {['All', 'Approved', 'Pending'].map(f => {
            const active = filterApproved === f;
            return (
              <button
                key={f}
                type="button"
                data-flat="true"
                onClick={() => setFilterApproved(f)}
                className={`px-3 py-1 rounded-lg border border-solid text-[12px] cursor-pointer transition ${
                  active
                    ? 'border-accent bg-accent text-[var(--crm-theme-on-accent,#ffffff)] font-semibold shadow-xs'
                    : 'border-transparent bg-transparent text-muted hover:text-ink font-medium'
                }`}
              >
                {f}
              </button>
            );
          })}
        </div>
      </div>

      {/* Table */}
      <div className="crm-saas-card overflow-hidden">
        <div className="overflow-x-auto max-h-[68vh]">
          <MobileTableView id="UserManagement/tabs/PublicUsersTab-1">
            <table
              className="border-collapse text-left text-[12.8px] table-fixed min-w-full"
              style={{ width: `${getTotalTableWidth()}px` }}
            >
              <thead>
                <tr className="sticky top-0 z-[2] bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))] border-b border-solid border-line shadow-[inset_0_-1px_0_var(--border-light)] text-muted text-[11.5px] uppercase tracking-wider">
                  <th className="relative box-border align-middle px-4 py-2.5 bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))]" style={{ width: `${colWidths.customer}px` }}>
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-tight">Customer / Client</span>
                    </div>
                    <ColumnResizer colKey="customer" isResizing={resizingCol === 'customer'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>
                  <th className="relative box-border align-middle px-4 py-2.5 bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))]" style={{ width: `${colWidths.contact}px` }}>
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-tight">Contact</span>
                    </div>
                    <ColumnResizer colKey="contact" isResizing={resizingCol === 'contact'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>
                  <th className="relative box-border align-middle px-4 py-2.5 bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))]" style={{ width: `${colWidths.registered_date}px` }}>
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-tight">Registered Date</span>
                    </div>
                    <ColumnResizer colKey="registered_date" isResizing={resizingCol === 'registered_date'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>
                  <th className="relative box-border align-middle text-center px-4 py-2.5 bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))]" style={{ width: `${colWidths.approval}px` }}>
                    <div className="flex items-center justify-center pr-2">
                      <span className="whitespace-normal break-words leading-tight">Portal Approval</span>
                    </div>
                    <ColumnResizer colKey="approval" isResizing={resizingCol === 'approval'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>
                  <th className="relative box-border align-middle text-center px-4 py-2.5 bg-[var(--table-header-bg,var(--th-bg,#f1f5f9))]" style={{ width: `${colWidths.actions}px` }}>
                    <div className="flex items-center justify-center pr-2">
                      <span className="whitespace-normal break-words leading-tight">Actions</span>
                    </div>
                    <ColumnResizer colKey="actions" isResizing={resizingCol === 'actions'} onResizeStart={handleResizeStart} onReset={resetColWidth} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {paginatedCustomers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-muted">
                      <div className="flex flex-col items-center gap-2">
                        <div className="w-11 h-11 rounded-xl bg-canvas border border-solid border-line flex items-center justify-center text-muted">
                          <Users size={22} className="opacity-60" />
                        </div>
                        <span className="font-semibold text-[13.5px] text-ink">No customer accounts found</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedCustomers.map((u, idx) => (
                    <tr
                      key={u.user_id || idx}
                      className={`border-b border-solid border-line transition-colors ${
                        idx % 2 === 0
                          ? 'bg-[var(--table-row-odd,var(--bg-surface))]'
                          : 'bg-[var(--table-row-even,var(--bg-primary))]'
                      }`}
                    >
                      <td style={{ width: `${colWidths.customer}px` }} className="box-border align-top px-4 py-3">
                        <div className="font-semibold text-[13px] text-ink whitespace-normal break-words leading-snug" title={u.emp_name || 'Unnamed Client'}>
                          {u.emp_name || 'Unnamed Client'}
                        </div>
                        <div className="text-[11.5px] text-muted whitespace-normal break-all leading-snug mt-0.5" title={u.email}>
                          {u.email}
                        </div>
                      </td>

                      <td style={{ width: `${colWidths.contact}px` }} className="box-border align-top px-4 py-3">
                        <div className="text-[12.5px] text-ink whitespace-normal break-words leading-snug tabular-nums" title={u.emp_mobile || 'No phone'}>
                          {u.emp_mobile ? `📞 ${u.emp_mobile}` : 'No phone'}
                        </div>
                      </td>

                      <td style={{ width: `${colWidths.registered_date}px` }} className="box-border align-top px-4 py-3 text-[12px] text-muted whitespace-normal break-words tabular-nums" title={formatISTDateTime(u.created_at)}>
                        {formatISTDateTime(u.created_at)}
                      </td>

                      <td style={{ width: `${colWidths.approval}px` }} className="box-border text-center align-middle px-4 py-3">
                        <button
                          type="button"
                          data-flat="true"
                          disabled={togglingId === u.user_id}
                          onClick={() => handleToggleApproval(u)}
                          className={`inline-flex items-center gap-1.5 rounded-full border border-solid px-2.5 py-1 text-[11.5px] font-bold transition ${
                            u.is_approved
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                              : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
                          } ${togglingId === u.user_id ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:brightness-95'}`}
                        >
                          {u.is_approved ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                          <span>{u.is_approved ? 'Approved' : 'Pending Approval'}</span>
                        </button>
                      </td>

                      <td style={{ width: `${colWidths.actions}px` }} className="box-border text-center align-middle px-4 py-3">
                        <div className="flex items-center justify-center gap-1.5">
                          <HoverIconButton
                            icon={Pencil}
                            label="Edit Client Details"
                            bg="rgba(37, 99, 235, 0.10)"
                            hoverBg="rgba(37, 99, 235, 0.18)"
                            color="#2563eb"
                            borderColor="rgba(37, 99, 235, 0.28)"
                            onClick={() => handleEditClick(u)}
                          />
                          <HoverIconButton
                            icon={Key}
                            label="Reset Password"
                            bg="rgba(217, 119, 6, 0.11)"
                            hoverBg="rgba(217, 119, 6, 0.20)"
                            color="#d97706"
                            borderColor="rgba(217, 119, 6, 0.28)"
                            onClick={() => onResetPassword(u)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </MobileTableView>
        </div>

        {/* Unified Standard Bottom Page Navigation */}
        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={filteredCustomers.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Edit Public User Modal */}
      {editingUser && (
        <div className="crm-saas-modal-backdrop z-[1060]">
          <div className="crm-saas-modal w-full max-w-[440px] p-6">
            <h4 className="m-0 mb-4 text-[16px] font-bold text-ink">
              Edit Customer Info
            </h4>

            <div className="flex flex-col gap-4 mb-5">
              <div>
                <label className="block text-[12px] font-semibold mb-1.5 text-ink">
                  Customer Name *
                </label>
                <input
                  type="text"
                  value={editForm.emp_name}
                  onChange={e => setEditForm(prev => ({ ...prev, emp_name: e.target.value }))}
                  className="crm-saas-input w-full px-3 py-2 text-[13px] text-ink bg-surface outline-none"
                />
              </div>

              <div>
                <label className="block text-[12px] font-semibold mb-1.5 text-ink">
                  Mobile Number
                </label>
                <input
                  type="tel"
                  value={editForm.emp_mobile}
                  onChange={e => setEditForm(prev => ({ ...prev, emp_mobile: e.target.value }))}
                  className="crm-saas-input w-full px-3 py-2 text-[13px] text-ink bg-surface outline-none tabular-nums"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                data-flat="true"
                onClick={() => setEditingUser(null)}
                className="crm-saas-btn-secondary px-4 py-2 text-[12.5px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                data-flat="true"
                disabled={savingEdit}
                onClick={handleSaveEdit}
                className={`crm-saas-btn-primary px-5 py-2 border-0 text-[var(--crm-theme-on-accent,#ffffff)] text-[12.5px] ${
                  savingEdit ? 'cursor-not-allowed opacity-65' : 'cursor-pointer'
                }`}
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
