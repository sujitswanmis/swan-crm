import React, { useState, useEffect } from 'react';
import { Shield, Save, Users, Key, AlertTriangle } from 'lucide-react';

export default function RolesPermissions() {
  const [loading, setLoading] = useState(false);
  const [activeRole, setActiveRole] = useState('sales');

  const [permissions, setPermissions] = useState({
    admin: { export: true, delete: true, viewAll: true, assign: true, editSettings: true },
    manager: { export: true, delete: false, viewAll: true, assign: true, editSettings: false },
    sales: { export: false, delete: false, viewAll: false, assign: false, editSettings: false },
    agent: { export: false, delete: false, viewAll: false, assign: false, editSettings: false },
  });

  useEffect(() => {
    fetchPermissions();
  }, []);

  const fetchPermissions = async () => {
    try {
      const res = await fetch('/api/settings/permissions');
      if (res.ok) {
        const data = await res.json();
        if (data.permissions && Object.keys(data.permissions).length > 0) {
          setPermissions(prev => ({ ...prev, ...data.permissions }));
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggle = (perm) => {
    setPermissions({
      ...permissions,
      [activeRole]: {
        ...permissions[activeRole],
        [perm]: !permissions[activeRole][perm]
      }
    });
  };

  const handleSave = async () => {
    setLoading(true);
    try {
      // Save for both 'sales' and 'agent' to handle older role naming
      const rolesToUpdate = activeRole === 'sales' ? ['sales', 'agent'] : [activeRole];

      for (const role of rolesToUpdate) {
        const res = await fetch('/api/settings/permissions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roleId: role, permissions: permissions[activeRole] })
        });
        if (!res.ok) throw new Error(`Failed to save for role ${role}`);
      }

      window.dispatchEvent(new Event('global_permissions_updated'));
      alert('Permissions saved successfully!');
    } catch (error) {
      alert(error.message);
    } finally {
      setLoading(false);
    }
  };

  const PermissionRow = ({ id, label, desc, critical }) => (
    <div className="flex items-start justify-between gap-4 p-4 border-0 border-b border-solid border-line last:border-b-0">
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-ink text-sm">{label}</span>
          {critical && (
            <span className="px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-solid border-rose-500/25 text-[0.65rem] font-bold tracking-wide">
              CRITICAL
            </span>
          )}
        </div>
        <div className="text-xs text-muted mt-1">{desc}</div>
      </div>
      <input
        type="checkbox"
        checked={permissions[activeRole][id]}
        onChange={() => handleToggle(id)}
        disabled={activeRole === 'admin'}
        className="w-[18px] h-[18px] mt-1 shrink-0 border border-solid border-line-strong rounded cursor-pointer disabled:cursor-not-allowed accent-indigo-600"
      />
    </div>
  );

  const roleItems = [
    { id: 'admin', label: 'Admin', Icon: Key },
    { id: 'manager', label: 'Team Manager', Icon: Users },
    { id: 'sales', label: 'Sales Executive', Icon: Users },
  ];

  return (
    <div className="w-full min-w-0 box-border">
      <div className="mb-8">
        <h2 className="m-0 text-ink flex items-center gap-3 text-xl font-bold tracking-tight">
          <Shield size={24} className="text-accent shrink-0" />
          Roles & Permissions
        </h2>
        <p className="m-0 mt-1 text-sm text-muted">
          Control what different user roles can see and do within the CRM.
        </p>
      </div>

      <div className="flex flex-col md:flex-row gap-6 items-start">
        {/* Role Selector */}
        <div className="crm-saas-card w-full md:w-[250px] shrink-0 p-4 rounded-2xl border border-solid border-line bg-surface">
          <h3 className="m-0 mb-4 text-xs font-semibold text-muted uppercase tracking-wider">
            Select Role
          </h3>

          <div className="flex flex-col gap-2">
            {roleItems.map(({ id, label, Icon }) => {
              const active = activeRole === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveRole(id)}
                  className={`flex items-center gap-3 px-4 py-3 border-0 rounded-xl cursor-pointer text-left text-sm transition-colors ${
                    active
                      ? 'bg-accent text-white font-semibold shadow-sm'
                      : 'bg-transparent text-ink font-normal hover:bg-raised'
                  }`}
                >
                  <Icon size={16} /> {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Permissions Editor */}
        <div className="crm-saas-card flex-1 w-full min-w-0 rounded-2xl border border-solid border-line bg-surface overflow-hidden">
          <div className="px-6 py-5 bg-raised border-0 border-b border-solid border-line">
            <h3 className="m-0 text-[1.1rem] font-semibold text-ink capitalize">
              {activeRole} Permissions
            </h3>
            {activeRole === 'admin' && (
              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 text-xs mt-2 font-medium">
                <AlertTriangle size={14} className="shrink-0" /> Admin permissions cannot be restricted.
              </div>
            )}
          </div>

          <div className="flex flex-col">
            <PermissionRow
              id="viewAll"
              label="View All Leads"
              desc="Allow user to see leads assigned to other team members."
            />
            <PermissionRow
              id="export"
              label="Export Data (CSV/Excel)"
              desc="Allow user to download lead databases to their local device."
              critical
            />
            <PermissionRow
              id="delete"
              label="Delete Leads"
              desc="Allow user to permanently delete leads from the system."
              critical
            />
            <PermissionRow
              id="assign"
              label="Reassign Leads"
              desc="Allow user to change the assignee of a lead."
            />
            <PermissionRow
              id="editSettings"
              label="Access CRM Settings"
              desc="Allow user to open this Settings panel and change configurations."
              critical
            />
          </div>

          <div className="p-6 bg-surface border-0 border-t border-solid border-line flex justify-end">
            <button
              type="button"
              onClick={handleSave}
              disabled={loading || activeRole === 'admin'}
              className="crm-saas-btn-primary border-0 px-8 py-3 rounded-xl cursor-pointer disabled:cursor-not-allowed font-semibold text-[0.95rem] flex items-center gap-2 disabled:opacity-70"
            >
              <Save size={18} />
              {loading ? 'Saving...' : 'Save Permissions'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
