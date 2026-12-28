'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import MasterDataTable from './MasterAdmin/MasterDataTable';
import UniversalFilterBar from '@/components/common/UniversalFilterBar';
import React, { useState, useEffect } from 'react';
import { getTeamMembers, toggleUserApproval, updateEmployeeDetailsAdmin } from '@/app/actions/team';
import { Eye, EyeOff } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { PremiumProgressLoader } from './PremiumProgressLoader';

function PublicUsersGrid({ searchQuery, search, children }) {
  const [view, setView] = useTableViewPreference('PublicUserManagement-1');
  return (
    <>
      <div className="flex flex-wrap justify-between gap-3 items-center mb-4">
        {search}
        <TableViewToggle view={view} onChange={setView} />
      </div>
      <MasterDataTable id="PublicUserManagement-1" key={searchQuery} label="Public users"
        widths={[140, 230, 170, 172, 255]} view={view} hideToggle>
        {children}
      </MasterDataTable>
    </>
  );
}

export default function PublicUserManagement({ masterView = false }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [confirmModal, setConfirmModal] = useState({
    show: false,
    userId: null,
    currentValue: null,
    userName: ''
  });

  // Edit state
  const [editingUser, setEditingUser] = useState(null);
  const [editForm, setEditForm] = useState({ emp_name: '', emp_mobile: '' });
  const [savingEdit, setSavingEdit] = useState(false);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');

  // Password reset state
  const [passwordUser, setPasswordUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);

  // Chat viewer state
  const [viewChatUser, setViewChatUser] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [userSessions, setUserSessions] = useState([]);
  const [selectedSessionId, setSelectedSessionId] = useState('');

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const data = await getTeamMembers();
      // Filter only users with 'customer' role
      const customers = (data || []).filter(u => u.role === 'customer');
      setUsers(customers);
    } catch (e) {
      console.error('Error fetching public users:', e);
    }
    setLoading(false);
  };

  const toggleApproval = (userId, currentValue, userName) => {
    setConfirmModal({
      show: true,
      userId,
      currentValue,
      userName
    });
  };

  const confirmToggleApproval = async () => {
    const { userId, currentValue } = confirmModal;
    setConfirmModal({ show: false, userId: null, currentValue: null, userName: '' });
    try {
      await toggleUserApproval(userId, !currentValue);
      fetchUsers();
    } catch (e) {
      alert("Error toggling approval: " + e.message);
    }
  };

  const handleEditClick = (user) => {
    setEditingUser(user);
    setEditForm({
      emp_name: user.emp_name || '',
      emp_mobile: user.emp_mobile || ''
    });
  };

  const handleSaveEdit = async () => {
    if (!editForm.emp_name.trim()) {
      alert("Name is required.");
      return;
    }
    setSavingEdit(true);
    const payload = {
      emp_id: editingUser.emp_id || 'CUSTOMER',
      emp_name: editForm.emp_name,
      emp_department: editingUser.emp_department || 'Customer Support',
      emp_designation: editingUser.emp_designation || 'Customer',
      emp_mobile: editForm.emp_mobile,
      company: editingUser.company || 'Public'
    };
    const result = await updateEmployeeDetailsAdmin(editingUser.user_id, payload);
    setSavingEdit(false);
    if (result.success) {
      setEditingUser(null);
      fetchUsers();
    } else {
      alert("Error saving details: " + result.error);
    }
  };

  const handleSavePassword = async () => {
    if (!newPassword || newPassword.length < 6) {
      alert("Password must be at least 6 characters long.");
      return;
    }
    setSavingPassword(true);
    try {
      const res = await fetch('/api/admin/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: passwordUser, newPassword })
      });
      const data = await res.json();
      if (res.ok) {
        alert("Password updated successfully!");
        setPasswordUser(null);
        setNewPassword('');
      } else {
        alert("Error: " + data.error);
      }
    } catch (e) {
      alert("Error updating password: " + e.message);
    } finally {
      setSavingPassword(false);
    }
  };

  const handleViewChatClick = async (user) => {
    setViewChatUser(user);
    setUserSessions([]);
    setSelectedSessionId('');
    setChatMessages([]);
    setLoadingChat(true);
    try {
      const res = await fetch(`/api/ai/history?userId=${user.user_id}`);
      if (res.ok) {
        const data = await res.json();
        const sessions = data.sessions || [];
        setUserSessions(sessions);
        if (sessions.length > 0) {
          const latestSession = sessions[sessions.length - 1];
          setSelectedSessionId(latestSession.id);
          setChatMessages(latestSession.messages || []);
        }
      }
    } catch (e) {
      console.error("Failed to load chat history:", e);
    }
    setLoadingChat(false);
  };

  const handleSessionChange = (sessionId) => {
    setSelectedSessionId(sessionId);
    const selected = userSessions.find(s => s.id === sessionId);
    setChatMessages(selected ? selected.messages || [] : []);
  };

  const filteredUsers = users.filter(u => {
    const q = searchQuery.toLowerCase();
    return (
      (u.emp_name || '').toLowerCase().includes(q) ||
      (u.email || '').toLowerCase().includes(q) ||
      (u.emp_mobile || '').toLowerCase().includes(q) ||
      (u.emp_id || '').toLowerCase().includes(q)
    );
  });

  const formatDate = (dateString) => {
    if (!dateString) return '-';
    try {
      const d = new Date(dateString);
      return d.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (e) {
      return dateString;
    }
  };

  if (loading) return <PremiumProgressLoader message="Loading Public User Management" active={loading} />;

  const search = (
    <UniversalFilterBar
      variant="embedded"
      searchValue={searchQuery}
      onSearchChange={setSearchQuery}
      searchPlaceholder="Search by name, email, or mobile..."
      searchAriaLabel="Search public users"
    />
  );
  const userTable = (
    <table className="w-full min-w-[800px] border-separate border-spacing-0 text-left text-sm">
        <thead className="sticky top-0 z-10 bg-raised">
          <tr className="bg-raised">
            <th className="sticky top-0 z-10 bg-raised border-0 border-b border-solid border-line px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted">Customer ID</th>
            <th className="sticky top-0 z-10 bg-raised border-0 border-b border-solid border-line px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted">Name & Contact Details</th>
            <th className="sticky top-0 z-10 bg-raised border-0 border-b border-solid border-line px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted">Status</th>
            <th className="sticky top-0 z-10 bg-raised border-0 border-b border-solid border-line px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted">Date Registered</th>
            <th className="sticky top-0 z-10 bg-raised border-0 border-b border-solid border-line px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted">Actions</th>
          </tr>
        </thead>
        <tbody>
          {filteredUsers.length === 0 ? (
            <tr>
              <td colSpan="5" className="p-8 text-center text-muted">
                No public users found matching your search.
              </td>
            </tr>
          ) : (
            filteredUsers.map(user => (
              <tr key={user.user_id} className="border-0 border-b border-solid border-line hover:bg-raised/60 transition-colors">
                <td className="p-4 font-medium text-ink tabular-nums">{user.emp_id || '-'}</td>
                <td className="p-4">
                  <div className="font-semibold text-ink">{user.emp_name || 'Public User'}</div>
                  <div className="text-muted text-xs">{user.email}</div>
                  <div className="text-muted text-xs tabular-nums">{user.emp_mobile || '-'}</div>
                </td>
                <td className="p-4">
                  <button 
                    onClick={() => toggleApproval(user.user_id, user.is_approved, user.emp_name || user.email)}
                    className={`px-2.5 py-1 rounded-full text-xs font-semibold border border-solid cursor-pointer transition-colors ${
                      user.is_approved
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/25'
                        : 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30 hover:bg-red-500/25'
                    }`}
                  >
                    {user.is_approved ? '✓ Approved' : '⏳ Pending Approval'}
                  </button>
                </td>
                <td className="p-4 text-muted tabular-nums">
                  {formatDate(user.created_at)}
                </td>
                <td className="p-4">
                  <div className="flex gap-2 flex-wrap">
                    <button 
                      onClick={() => handleViewChatClick(user)}
                      className="btn-action-success"
                    >
                      View Chat
                    </button>
                    <button 
                      onClick={() => handleEditClick(user)}
                      className="btn-action-secondary"
                    >
                      Edit User
                    </button>
                    <button 
                      onClick={() => setPasswordUser(user.user_id)}
                      className="btn-action-danger"
                    >
                      Change Password
                    </button>
                  </div>
                </td>
              </tr>
            ))
          )}
        </tbody>
    </table>
  );

  return (
    <div className={masterView ? "crm-saas-card p-3.5 sm:p-5" : "crm-saas-card p-3.5 md:p-6 overflow-x-auto"}>
      <h2 className="text-lg font-bold m-0 text-ink">Public User Management</h2>
      <p className={`hidden md:block text-sm text-muted mt-1 ${masterView ? 'mb-4' : 'mb-6'}`}>
        Maintain and monitor accounts of public customers who registered via the standalone chat interface.
      </p>
      {masterView ? (
        <PublicUsersGrid searchQuery={searchQuery} search={search}>{userTable}</PublicUsersGrid>
      ) : (
        <>
          <div className="flex justify-between items-center mb-3 md:mb-6 flex-wrap gap-3 md:gap-4">
            {search}
          </div>
          <div className="overflow-auto w-full max-h-[calc(100vh-240px)] rounded-xl border border-solid border-line">
            <MobileTableView id="PublicUserManagement-1">{userTable}</MobileTableView>
          </div>
        </>
      )}

      {/* Confirmation Modal */}
      {confirmModal.show && (
        <div className="crm-saas-modal-backdrop z-[9999]">
          <div className="crm-saas-modal p-5 md:p-8 w-[90%] max-w-[430px] text-center">
            <div className="text-[2.8rem] mb-4">❓</div>
            <h3 className="m-0 mb-3 text-lg font-semibold text-ink">Confirm Status Change</h3>
            <p className="m-0 mb-8 text-muted text-[0.95rem] leading-relaxed">
              Are you sure you want to {confirmModal.currentValue ? 'suspend/unapprove' : 'approve'} <strong className="text-ink">{confirmModal.userName}</strong>?
            </p>
            <div className="flex justify-center gap-4">
              <button 
                onClick={() => setConfirmModal({ show: false, userId: null, currentValue: null, userName: '' })}
                className="crm-saas-btn-secondary border border-solid border-line-strong px-6 py-2.5 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button 
                onClick={confirmToggleApproval}
                className={`border-0 px-6 py-2.5 rounded-xl text-sm font-semibold text-white cursor-pointer transition-colors ${
                  confirmModal.currentValue
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                Yes, {confirmModal.currentValue ? 'Unapprove' : 'Approve'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editingUser && (
        <div className="crm-saas-modal-backdrop z-[1000]">
          <div className="crm-saas-modal p-6 sm:p-8 w-full max-w-[400px]">
            <h3 className="m-0 mb-6 text-lg font-semibold text-ink">Edit Customer Details</h3>
            
            <div className="flex flex-col gap-4 mb-6">
              <div>
                <label className="block text-[0.85rem] font-semibold mb-1 text-ink">Full Name *</label>
                <input 
                  type="text" 
                  value={editForm.emp_name} 
                  onChange={e => setEditForm({...editForm, emp_name: e.target.value})}
                  className="crm-saas-input w-full px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-[0.85rem] font-semibold mb-1 text-ink">Mobile Number</label>
                <input 
                  type="tel" 
                  value={editForm.emp_mobile} 
                  onChange={e => setEditForm({...editForm, emp_mobile: e.target.value})}
                  className="crm-saas-input w-full px-3 py-2 text-sm tabular-nums"
                />
              </div>
            </div>

            <div className="flex gap-3 justify-end">
              <button 
                onClick={() => setEditingUser(null)}
                className="crm-saas-btn-secondary border border-solid border-line-strong px-4 py-2 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button 
                onClick={handleSaveEdit}
                disabled={savingEdit || !editForm.emp_name.trim()}
                className="crm-saas-btn-primary border-0 px-5 py-2 text-sm cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {passwordUser && (
        <div className="crm-saas-modal-backdrop z-[1000]">
          <div className="crm-saas-modal p-6 sm:p-8 w-full max-w-[400px]">
            <h3 className="m-0 mb-6 text-lg font-semibold text-ink">Reset Password</h3>
            
            <div className="flex flex-col gap-4 mb-6">
              <div>
                <label className="block text-[0.85rem] font-semibold mb-1 text-ink">New Password *</label>
                <div className="relative">
                  <input 
                    type={showResetPassword ? "text" : "password"} 
                    value={newPassword} 
                    onChange={e => setNewPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    className="crm-saas-input w-full py-2 pl-3 pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setShowResetPassword(prev => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 flex items-center justify-center touch-manipulation select-none"
                    title={showResetPassword ? "Hide password" : "Show password"}
                  >
                    {showResetPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex gap-3 justify-end">
              <button 
                onClick={() => { setPasswordUser(null); setNewPassword(''); }}
                className="crm-saas-btn-secondary border border-solid border-line-strong px-4 py-2 text-sm cursor-pointer"
              >
                Cancel
              </button>
              <button 
                onClick={handleSavePassword}
                disabled={savingPassword || !newPassword || newPassword.length < 6}
                className="crm-saas-btn-primary border-0 px-5 py-2 text-sm cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {savingPassword ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* View Chat Modal */}
      {viewChatUser && (
        <div className="crm-saas-modal-backdrop z-[1000]">
          <div className="crm-saas-modal p-6 sm:p-8 w-full max-w-[650px] flex flex-col max-h-[85vh]">
            <div className="flex justify-between items-center border-0 border-b border-solid border-line pb-4 mb-6">
              <div>
                <h3 className="text-[1.15rem] font-semibold m-0 text-ink">Public Chat History</h3>
                <p className="text-muted text-xs mt-1 mb-0 tabular-nums">
                  User: {viewChatUser.emp_name || 'Public User'} ({viewChatUser.emp_id || '-'})
                </p>
              </div>
              <button 
                onClick={() => setViewChatUser(null)}
                className="bg-transparent border-0 cursor-pointer text-lg font-bold text-muted hover:text-ink px-2 py-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            {/* Session selector */}
            {!loadingChat && userSessions.length > 0 && (
              <div className="mb-4 flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-muted">Select Chat Session:</span>
                <select 
                  value={selectedSessionId}
                  onChange={(e) => handleSessionChange(e.target.value)}
                  className="crm-saas-input px-3 py-1.5 text-xs font-medium cursor-pointer"
                >
                  {userSessions.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.title || s.id} ({s.updated_at ? new Date(s.updated_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex-1 overflow-y-auto pr-2 min-h-[350px] flex flex-col gap-4 mb-6">
              {loadingChat ? (
                <div className="flex justify-center items-center h-full min-h-[350px] text-muted text-sm">
                  Loading chat logs...
                </div>
              ) : chatMessages.length === 0 ? (
                <div className="flex justify-center items-center h-full min-h-[350px] text-muted text-sm">
                  No chat history recorded yet for this customer.
                </div>
              ) : (
                chatMessages.map((msg, idx) => {
                  const isUser = msg.role === 'user';
                  return (
                    <div key={idx} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] px-4 py-3 rounded-xl text-[0.85rem] leading-relaxed text-left ${
                        isUser
                          ? 'bg-indigo-600 text-white'
                          : 'bg-raised text-ink border border-solid border-line'
                      }`}>
                        <div className={`text-[0.7rem] mb-1 font-semibold ${
                          isUser ? 'text-white/75' : 'text-muted'
                        }`}>
                          {isUser ? 'Customer' : 'Swan AI'}
                        </div>
                        <div className="markdown-body">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {msg.content}
                          </ReactMarkdown>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="flex justify-end border-0 border-t border-solid border-line pt-4">
              <button 
                onClick={() => setViewChatUser(null)}
                className="crm-saas-btn-primary border-0 px-6 py-2 text-sm cursor-pointer"
              >
                Close View
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
