'use client';

import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { formatBranchStandard } from '@/utils/branchAccess';
import MobileTableView, { useTableViewPreference } from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { CRMPage, CRMPageHeader, CRMCard, CRMToolbar, CRMTabs, CRMTabPanel, CRMStatusBadge, CRMViewToggle, crmStyles, useCRMPageSize, useCRMPageSizeOptions, useCRMResizableTable } from '@/components/common/CRMDesignSystem';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import ErrorBoundary from '@/components/ErrorBoundary';
import WhatsappOfficialMessageLogs from '@/components/WhatsappOfficialMessageLogs';
import WhatsappOfficialInbox from '@/components/WhatsappOfficialInbox';
import WhatsappTemplateSync from '@/components/WhatsappTemplateSync';
import WhatsappCampaignCosts from '@/components/WhatsappCampaignCosts';
import {
  cacheScope, fastSnapshot, rememberSnapshot, readSnapshot, applyDeltaSnapshot, writeSnapshot, mergeRecords, signalUpdate
} from '@/utils/whatsappOfficialCache';
import './WhatsappOfficialOperations.css';
import WhatsappGatewayTesting from '@/components/WhatsappGatewayTesting';
import { useWhatsappDialog } from '@/components/WhatsappOfficialDialog';
import WhatsappCampaignStudio from '@/components/WhatsappCampaignStudio';
import React, { useState, useEffect, useRef } from 'react';
import { 
  Save, Plus, Trash2, Image as ImageIcon, Upload, PlayCircle, PauseCircle, Settings, MessageSquare, Repeat,
  CheckCircle2, AlertCircle, Eye, EyeOff, Send, ShieldCheck, Users, HelpCircle, RefreshCw, Zap,
  Building2, Filter, Briefcase, Edit3, Globe, Code2, X, ExternalLink, Check, Search, Layers, Key,
  RotateCcw, LayoutGrid, List, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, CheckSquare, Square
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import { 
  getWhatsappSettings, 
  saveWhatsappSettings, 
  getWhatsappTemplates, 
  saveWhatsappTemplate, 
  deleteWhatsappTemplate,
  getWhatsappAutomations,
  saveWhatsappAutomation,
  deleteWhatsappAutomation,
  bulkUpdateWhatsappAutomationStatus,
  toggleWhatsappAutomationStatus,
  testWhatsappProviderConnection,
  getGlobalBspCatalog,
  getClientBspAllocations,
  saveClientBspAllocations
} from '@/app/actions/whatsapp';
import { getTenantBranches, getAllTenantBranches } from '@/app/actions/tenantBranches';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';

const ALLOCATION_WIDTHS = { office: 260, type: 145, bsps: 260, defaultBsp: 170, quota: 115, action: 150 };
const TEMPLATE_WIDTHS = { select: 48, name: 220, provider: 130, branch: 240, campaign: 180, preview: 280, actions: 144 };
const AUTOMATION_WIDTHS = { select: 48, company: 160, stage: 240, template: 250, frequency: 140, status: 130, actions: 144 };
const ALLOCATION_MINIMUMS = { office: 170, type: 120, bsps: 180, defaultBsp: 130, quota: 90, action: 135 };
const TEMPLATE_MINIMUMS = { select: 48, name: 110, provider: 100, branch: 150, campaign: 120, preview: 140, actions: 144 };
const AUTOMATION_MINIMUMS = { select: 48, company: 100, stage: 110, template: 120, frequency: 100, status: 100, actions: 144 };
const WA_EDGE_MAXIMUMS = { select: 72, actions: 180, action: 190 };

function WorkspaceFields({ offices, value, onChange, filter = false, compact = false, loading = false, rule = false, lockTenant = false, credentials = false }) {
  const selected = offices.find(o => o.code === value);
  const tenant = selected?.tenant || '';
  const tenants = offices.filter(o => !o.branch);
  const branches = offices.filter(o => o.branch && o.tenant === tenant);
  const options = items => items.map(o => ({ branch_code: o.code, branch_name: o.name }));
  const common = filter || (!rule && tenants.some(o => o.code === tenant && o.writable));
  const isInline = filter || compact;
  const tenantFieldStyle = isInline
    ? { width: '185px', minWidth: '150px', maxWidth: '210px', flex: '0 0 auto' }
    : { minWidth: 0, flex: '1 1 210px' };
  const branchFieldStyle = isInline
    ? { width: '155px', minWidth: '135px', maxWidth: '185px', flex: '0 0 auto' }
    : { minWidth: 0, flex: '1 1 210px' };
  const triggerStyle = isInline
    ? { height: '38px', minHeight: '38px', padding: '0.15rem 0.55rem', borderRadius: '9px' }
    : undefined;
  const statusPillStyle = {
    display: 'inline-flex',
    alignItems: 'center',
    height: '38px',
    padding: '0 0.7rem',
    borderRadius: '9px',
    border: '1px solid var(--border-light)',
    backgroundColor: 'var(--bg-primary)',
    color: 'var(--text-secondary)',
    fontSize: '0.78rem',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    flexShrink: 0
  };

  if (isInline) {
    if (!tenants.length) {
      return <span role="status" style={statusPillStyle}>{loading ? 'Loading workspaces…' : 'No workspace available'}</span>;
    }
    return (
      <>
        <UniversalBranchSelect
          label=""
          title="TENANT"
          style={tenantFieldStyle}
          triggerStyle={triggerStyle}
          branches={options(tenants)}
          value={tenant}
          disabled={lockTenant || tenants.length === 1}
          allowAll={filter && tenants.length > 1}
          allValue=""
          allLabel="All Tenants"
          placeholder="Select tenant"
          onChange={onChange}
        />
        {branches.length ? (
          <UniversalBranchSelect
            label=""
            title="BRANCH / OFFICE"
            style={branchFieldStyle}
            triggerStyle={triggerStyle}
            branches={options(branches)}
            value={selected?.branch ? value : ''}
            allowAll={common}
            allValue=""
            allLabel="All Branches"
            placeholder="Select branch"
            onChange={code => onChange(code || tenant)}
          />
        ) : (!filter && tenant) ? (
          <span style={statusPillStyle}>
            {common ? 'All Branches' : 'No active branches'}
          </span>
        ) : null}
      </>
    );
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', minWidth: 0, gap: 10, flex: '1 1 450px' }}>
      {tenants.length ? (
        <>
          <UniversalBranchSelect
            label={credentials ? 'Headquarters' : 'Tenant'}
            title="TENANT"
            style={tenantFieldStyle}
            branches={options(tenants)}
            value={tenant}
            disabled={lockTenant || tenants.length === 1}
            allowAll={false}
            allValue=""
            allLabel="All Tenants"
            placeholder="Select tenant"
            onChange={onChange}
          />
          {branches.length ? (
            <UniversalBranchSelect
              label="Branch / Office"
              title="BRANCH / OFFICE"
              style={branchFieldStyle}
              branches={options(branches)}
              value={selected?.branch ? value : ''}
              allowAll={common}
              allValue=""
              allLabel="All Branches"
              placeholder="Select branch"
              onChange={code => onChange(code || tenant)}
            />
          ) : (
            <span style={{ ...statusPillStyle, ...branchFieldStyle, alignSelf: 'flex-end' }}>
              {tenant ? (common ? 'All Branches' : 'No active branches') : 'Select tenant for branches'}
            </span>
          )}
        </>
      ) : (
        <span role="status" style={statusPillStyle}>{loading ? 'Loading workspaces…' : 'No workspace available'}</span>
      )}
    </div>
  );
}

function withinWorkspace(row, selected, offices, includeChildren = false) {
  const source = offices.get(row?.workspaceCode);
  const target = offices.get(selected);
  if (!source || !target || source.tenant !== target.tenant) return false;
  return !source.branch || source.code === target.code || (!target.branch && (includeChildren || source.hq));
}

function createCustomGatewayId(name) {
  return 'custom_' + name.toLowerCase().replace(/[^a-z0-9]/g, '_') + '_' + Date.now().toString(36);
}

const ALL_WA_TABS = [
  { id: 'templates', label: 'Templates Library', icon: MessageSquare },
  { id: 'automations', label: 'Stage Automations', icon: Repeat },
  { id: 'campaigns', label: 'Broadcast Campaigns', icon: Send },
  { id: 'live_chat', label: 'Live Chat', icon: MessageSquare },
  { id: 'template_sync', label: 'Template Sync', icon: RefreshCw },
  { id: 'campaign_costs', label: 'Campaign Costs', icon: Layers },
  { id: 'sent_logs', label: 'API Message Sent Logs', icon: Send },
  { id: 'catalog', label: 'Master BSP Catalog (20+)', icon: Layers },
  { id: 'allocations', label: 'Client Allocation Matrix', icon: Users },
  { id: 'settings', label: 'API Credentials & Setup', icon: Settings }
];

export const WA_TEMPLATE_CATEGORIES = [
  { id: 'leads', label: 'Lead Management', icon: '🎯', defaultRecipient: 'lead_business', color: '#10b981' },
  { id: 'party', label: 'Party Master', icon: '🏢', defaultRecipient: 'party_business', color: '#0284c7' },
  { id: 'end_customers', label: 'End Customer Master', icon: '🚜', defaultRecipient: 'end_customer_p1', color: '#16a34a' },
  { id: 'orders', label: 'Order to Delivery Pipeline', icon: '🚚', defaultRecipient: 'order_party_business', color: '#3b82f6' },
  { id: 'complaints', label: 'Complaint Management', icon: '⚠️', defaultRecipient: 'complaint_end_customer_p1', color: '#ef4444' },
  { id: 'delegation', label: 'Delegation Tasks', icon: '📋', defaultRecipient: 'assignee_employee', color: '#8b5cf6' },
  { id: 'attendance', label: 'Smart Attendance & Punch', icon: '⏱️', defaultRecipient: 'employee', color: '#f59e0b' },
  { id: 'leaves', label: 'Leaves & Regularization', icon: '🏖️', defaultRecipient: 'employee', color: '#06b6d4' },
  { id: 'recruitment', label: 'Recruitment Hub', icon: '🧑‍💼', defaultRecipient: 'candidate', color: '#ec4899' },
  { id: 'compliance_assets', label: 'Compliance & Assets', icon: '🛡️', defaultRecipient: 'compliance_owner', color: '#0f766e' },
  { id: 'general', label: 'General & Broadcast', icon: '📢', defaultRecipient: 'party_business', color: '#64748b' },
];

export const WA_MODULE_RECIPIENT_OPTIONS = {
  leads: [
    { id: 'lead_business', label: 'Business Contact (1st Priority - Firm Mobile)', icon: '🏢', desc: 'Auto-fallback to CP1 if blank' },
    { id: 'lead_cp1', label: 'Contact Person 1 - CP1 (2nd Priority - Primary Contact)', icon: '👤', desc: 'Main Lead Contact / Owner' },
    { id: 'lead_cp2', label: 'Contact Person 2 - CP2 (3rd Priority - Secondary Contact)', icon: '👥', desc: 'Secondary Contact Person' },
    { id: 'lead_cp3', label: 'Contact Person 3 - CP3 (4th Priority - Tertiary Contact)', icon: '👥', desc: 'Tertiary Contact Person' },
    { id: 'lead_all', label: 'All Contacts (Firm + All CPs - Multi-Send)', icon: '📢', desc: 'Deliver to all available numbers' },
  ],
  party: [
    { id: 'party_business', label: 'Party Business Contact (1st Priority - Official Mobile)', icon: '🏢', desc: 'Official Firm Contact / Landline' },
    { id: 'party_cp1', label: 'Party CP1 (2nd Priority - Primary Contact Person)', icon: '👤', desc: 'Main Party Contact / Owner' },
    { id: 'party_cp2', label: 'Party CP2 (3rd Priority - Secondary Contact Person)', icon: '👥', desc: 'Manager / Operations Contact' },
    { id: 'party_cp3', label: 'Party CP3 (4th Priority - Tertiary Contact Person)', icon: '👥', desc: 'Accounts / Staff Contact' },
    { id: 'party_all', label: 'All Party Contacts (Firm + All CPs - Multi-Send)', icon: '📢', desc: 'Deliver to all party channels' },
  ],
  end_customers: [
    { id: 'end_customer_p1', label: 'End Customer (1st Priority - Primary Mobile 1)', icon: '🚜', desc: 'Main Customer Contact' },
    { id: 'end_customer_p2', label: 'End Customer (2nd Priority - Alternate Mobile 2)', icon: '📱', desc: 'Secondary / Alternate Mobile' },
    { id: 'linked_party_master', label: 'Linked Party Master (3rd Priority - Linked Dealer)', icon: '🏢', desc: 'Dealer who sold equipment' },
    { id: 'end_customer_all', label: 'Both Customer & Linked Party (Multi-Send)', icon: '📢', desc: 'Deliver to customer & dealer' },
  ],
  complaints: [
    { id: 'complaint_end_customer_p1', label: 'End Customer (1st Priority - Mobile 1)', icon: '🚜', desc: 'Machine / Service breakdown' },
    { id: 'complaint_end_customer_p2', label: 'End Customer (2nd Priority - Mobile 2)', icon: '📱', desc: 'Alternate customer phone' },
    { id: 'complaint_party_business', label: 'Party Business Contact (1st Priority - Official Mobile)', icon: '🏢', desc: 'Party billing/dispatch/warranty' },
    { id: 'complaint_party_cp1', label: 'Party CP1 (2nd Priority - Contact Person 1)', icon: '👤', desc: 'Primary party representative' },
    { id: 'complaint_party_cp2', label: 'Party CP2 (3rd Priority - Contact Person 2)', icon: '👥', desc: 'Secondary party representative' },
    { id: 'complaint_linked_party', label: 'Linked Party Master (Dealer Intimation / Update)', icon: '🏢', desc: 'Notify selling dealer' },
    { id: 'complaint_all_concerned', label: 'All Concerned (End Customer + Linked Party)', icon: '📢', desc: 'Multi-send to both parties' },
  ],
  orders: [
    { id: 'order_party_business', label: 'Party Business Contact (1st Priority - Official Mobile)', icon: '🏢', desc: 'Official Firm Phone' },
    { id: 'order_party_cp1', label: 'Party CP1 (2nd Priority - Primary Contact)', icon: '👤', desc: 'Main Order Desk Contact' },
    { id: 'order_party_all', label: 'All Party Contacts (Firm + CPs - Multi-Send)', icon: '📢', desc: 'Multi-send to all party channels' },
  ],
  attendance: [
    { id: 'employee', label: 'Employee / Staff', icon: '🧑‍💼', desc: 'Direct staff mobile' },
    { id: 'hod', label: 'HOD / Reporting Manager', icon: '👔', desc: 'Supervisor alert' },
  ],
  leaves: [
    { id: 'employee', label: 'Employee / Staff', icon: '🧑‍💼', desc: 'Applicant staff' },
    { id: 'hod', label: 'HOD / Reporting Manager', icon: '👔', desc: 'Approving manager' },
  ],
  delegation: [
    { id: 'assignee_employee', label: 'Assignee Employee', icon: '🧑‍💼', desc: 'Task owner' },
    { id: 'delegator_hod', label: 'Delegator / HOD / Admin', icon: '👔', desc: 'Task assigner' },
  ],
  recruitment: [
    { id: 'candidate', label: 'Job Candidate / Applicant', icon: '🎓', desc: 'Candidate phone' },
    { id: 'recruiter_hr', label: 'HR / Recruiter', icon: '🧑‍💼', desc: 'Interviewer phone' },
  ],
  compliance_assets: [
    { id: 'compliance_owner', label: 'Responsible Owner / Primary Custodian', icon: '🛡️', desc: 'Owner mobile' },
    { id: 'escalation_manager', label: 'Escalation Manager / Admin', icon: '👔', desc: 'Manager / HOD alert' },
    { id: 'asset_employee', label: 'Assigned Employee (Asset Holder)', icon: '💻', desc: 'Custody employee phone' },
    { id: 'compliance_all', label: 'All Concerned (Owner + Escalation / Holder)', icon: '📢', desc: 'Notify all linked staff' },
  ],
  general: [
    { id: 'party_business', label: 'Party Business Contact', icon: '🏢', desc: 'Firm / Channel' },
    { id: 'end_customer_p1', label: 'End Customer', icon: '🚜', desc: 'Retail user' },
    { id: 'employee', label: 'Employee / Staff', icon: '🧑‍💼', desc: 'Internal team' },
    { id: 'general_all', label: 'All Entities (Broadcast)', icon: '📢', desc: 'Mass broadcast' },
  ],
};

export const getRecipientsForCategory = (catId) => {
  return WA_MODULE_RECIPIENT_OPTIONS[catId] || WA_MODULE_RECIPIENT_OPTIONS.leads || [];
};

export const WA_RECIPIENT_TYPES = [
  { id: 'lead_business', label: 'Business Contact (1st Priority)', icon: '🏢' },
  { id: 'party_business', label: 'Party Business Contact (1st Priority)', icon: '🏢' },
  { id: 'party', label: 'Party Master', icon: '🏢' },
  { id: 'end_customer', label: 'End Customer', icon: '🚜' },
  { id: 'employee', label: 'Employee / Staff', icon: '🧑‍💼' },
  { id: 'hod', label: 'HOD / Reporting Manager', icon: '👔' },
  { id: 'candidate', label: 'Job Candidate / Applicant', icon: '🎓' },
];

export const WA_CATEGORY_VARIABLE_TAGS = {
  leads: [
    { num: 1, name: 'Business Name', token: '{{1}}', desc: 'Firm Name (Auto-fallback to CP1 if blank)' },
    { num: 2, name: 'Business Contact 1', token: '{{2}}', desc: 'Official Mobile (Auto-fallback to CP1 if blank)' },
    { num: 3, name: 'Contact Person 1 (CP1)', token: '{{3}}', desc: 'Primary Lead Contact / Owner' },
    { num: 4, name: 'Contact Person 2 (CP2)', token: '{{4}}', desc: 'Secondary Contact Person' },
    { num: 5, name: 'Contact Person 3 (CP3)', token: '{{5}}', desc: 'Tertiary Contact Person' },
    { num: 6, name: 'Product / Requirement', token: '{{6}}', desc: 'Inquiry Requirement' },
    { num: 7, name: 'Executive Mobile No', token: '{{7}}', desc: '+91 XXXXX XXXXX' },
  ],
  party: [
    { num: 1, name: 'Firm / Trade Name', token: '{{1}}', desc: 'Trade Name (Auto-fallback to CP1 if blank)' },
    { num: 2, name: 'Legal Registered Name', token: '{{2}}', desc: 'Legal Entity' },
    { num: 3, name: 'Official Business Contact 1', token: '{{3}}', desc: 'Official Mobile (Auto-fallback to CP1 if blank)' },
    { num: 4, name: 'Contact Person 1 (CP1)', token: '{{4}}', desc: 'Primary Contact Person / Owner' },
    { num: 5, name: 'Contact Person 2 (CP2)', token: '{{5}}', desc: 'Secondary Contact Person' },
    { num: 6, name: 'Contact Person 3 (CP3)', token: '{{6}}', desc: 'Tertiary Contact Person' },
    { num: 7, name: 'Party Code', token: '{{7}}', desc: 'PTY-XXXX' },
  ],
  end_customers: [
    { num: 1, name: 'Customer Name', token: '{{1}}', desc: 'End Customer Name' },
    { num: 2, name: 'Customer Mobile 1', token: '{{2}}', desc: 'Primary Mobile' },
    { num: 3, name: 'Party Master', token: '{{3}}', desc: 'Linked Dealer / Firm' },
    { num: 4, name: 'Machine / Model Name', token: '{{4}}', desc: 'Equipment Model' },
    { num: 5, name: 'Serial / Chassis No', token: '{{5}}', desc: 'SN-XXXXXX' },
    { num: 6, name: 'Purchase Date', token: '{{6}}', desc: 'DD-MMM-YYYY' },
    { num: 7, name: 'Helpline / Support Phone', token: '{{7}}', desc: '+91 XXXXX XXXXX' },
  ],
  orders: [
    { num: 1, name: 'Party / Customer Name', token: '{{1}}', desc: 'Party Name' },
    { num: 2, name: 'Order ID / PO No', token: '{{2}}', desc: 'ORD-2026-XXXX' },
    { num: 3, name: 'Order Value (₹)', token: '{{3}}', desc: 'Total Amount' },
    { num: 4, name: 'Dispatch / Delivery Date', token: '{{4}}', desc: 'DD-MMM-YYYY' },
    { num: 5, name: 'Transporter Name', token: '{{5}}', desc: 'Logistics Partner' },
    { num: 6, name: 'LR / Docket Tracking No', token: '{{6}}', desc: 'LR-XXXXXX' },
    { num: 7, name: 'Sales Executive Name', token: '{{7}}', desc: 'Order Desk' },
    { num: 8, name: 'Branch Contact Phone', token: '{{8}}', desc: '+91 XXXXX XXXXX' },
  ],
  complaints: [
    { num: 1, name: 'Ticket ID', token: '{{1}}', desc: 'CMP-2026-XXXX' },
    { num: 2, name: 'Party Firm / Trade Name', token: '{{2}}', desc: 'Party Name (B2B Complaint)' },
    { num: 3, name: 'Party Business Contact', token: '{{3}}', desc: 'Party Phone (B2B)' },
    { num: 4, name: 'Party CP1 Name', token: '{{4}}', desc: 'Party Owner / CP1' },
    { num: 5, name: 'End Customer Name', token: '{{5}}', desc: 'End Customer (B2C Complaint)' },
    { num: 6, name: 'End Customer Mobile', token: '{{6}}', desc: 'Customer Mobile' },
    { num: 7, name: 'Linked Party Master', token: '{{7}}', desc: 'Linked Dealer / Firm' },
    { num: 8, name: 'Machine / Serial No', token: '{{8}}', desc: 'Model & SN' },
    { num: 9, name: 'Service Engineer Name & No', token: '{{9}}', desc: 'Engineer Mobile' },
    { num: 10, name: 'Complaint Status / Stage', token: '{{10}}', desc: 'Job Card Stage' },
  ],
  attendance: [
    { num: 1, name: 'Employee Name', token: '{{1}}', desc: 'Staff Name' },
    { num: 2, name: 'Punch Time (IST)', token: '{{2}}', desc: 'HH:MM AM/PM' },
    { num: 3, name: 'Total Duty Hours', token: '{{3}}', desc: '8h 30m' },
    { num: 4, name: 'Plant / Office Location', token: '{{4}}', desc: 'Raian / Paharuwal' },
    { num: 5, name: 'Punch Date', token: '{{5}}', desc: 'DD-MMM-YYYY' },
  ],
  delegation: [
    { num: 1, name: 'Assignee Employee Name', token: '{{1}}', desc: 'Task Owner' },
    { num: 2, name: 'Task Title', token: '{{2}}', desc: 'Delegation Task' },
    { num: 3, name: 'Deadline Due Date/Time', token: '{{3}}', desc: 'Target Time' },
    { num: 4, name: 'Delegated By (HOD/Admin)', token: '{{4}}', desc: 'Supervisor' },
    { num: 5, name: 'Priority Level', token: '{{5}}', desc: 'High / Medium' },
  ],
  leaves: [
    { num: 1, name: 'Employee Name', token: '{{1}}', desc: 'Applicant' },
    { num: 2, name: 'Leave Type', token: '{{2}}', desc: 'CL / EL / SL' },
    { num: 3, name: 'Leave Dates / Days', token: '{{3}}', desc: '1 Day (25-Nov)' },
    { num: 4, name: 'Status / HOD Name', token: '{{4}}', desc: 'Approved / Pending' },
    { num: 5, name: 'Approver Remarks', token: '{{5}}', desc: 'HOD Notes' },
  ],
  recruitment: [
    { num: 1, name: 'Candidate Name', token: '{{1}}', desc: 'Applicant' },
    { num: 2, name: 'Job Role / Designation', token: '{{2}}', desc: 'CNC Operator / Engineer' },
    { num: 3, name: 'Interview Date & Time', token: '{{3}}', desc: 'Slot Time' },
    { num: 4, name: 'Interview Venue / Link', token: '{{4}}', desc: 'Plant Address / Google Meet' },
    { num: 5, name: 'HR Contact Mobile', token: '{{5}}', desc: '+91 XXXXX XXXXX' },
  ],
  compliance_assets: [
    { num: 1, name: 'Record / Asset Title', token: '{{1}}', desc: 'License, Contract or Asset Name' },
    { num: 2, name: 'Category / Asset Tag', token: '{{2}}', desc: 'e.g. NSMLR-AST-0001 / Fire NOC' },
    { num: 3, name: 'Branch / Plant', token: '{{3}}', desc: 'Branch Location' },
    { num: 4, name: 'Expiry / Issued Date (IST)', token: '{{4}}', desc: 'DD-MMM-YYYY' },
    { num: 5, name: 'Alert Stage / Days Left', token: '{{5}}', desc: '30D / Overdue / Ack Pending' },
    { num: 6, name: 'Recipient Name', token: '{{6}}', desc: 'Owner / Employee Name' },
  ],
  general: [
    { num: 1, name: 'Recipient Name', token: '{{1}}', desc: 'Person Name' },
    { num: 2, name: 'Company Name', token: '{{2}}', desc: 'Organization' },
    { num: 3, name: 'Announcement Subject', token: '{{3}}', desc: 'Notice Title' },
    { num: 4, name: 'Date / Reference', token: '{{4}}', desc: 'Circular Date' },
  ]
};

export const getCategoryMeta = (catId) => {
  return WA_TEMPLATE_CATEGORIES.find(c => c.id === catId) || WA_TEMPLATE_CATEGORIES[0];
};

export const getRecipientMeta = (recId, categoryId = null) => {
  if (categoryId && WA_MODULE_RECIPIENT_OPTIONS[categoryId]) {
    const found = WA_MODULE_RECIPIENT_OPTIONS[categoryId].find(r => r.id === recId);
    if (found) return found;
  }
  for (const cat of Object.keys(WA_MODULE_RECIPIENT_OPTIONS)) {
    const found = WA_MODULE_RECIPIENT_OPTIONS[cat].find(r => r.id === recId);
    if (found) return found;
  }
  if (recId === 'party' || recId === 'customer') {
    return { id: recId, label: 'Party Master / Business', icon: '🏢' };
  }
  if (recId === 'end_customer') {
    return { id: 'end_customer', label: 'End Customer', icon: '🚜' };
  }
  return WA_RECIPIENT_TYPES.find(r => r.id === recId) || { id: recId || 'unknown', label: recId || 'General', icon: '👥' };
};

export const WA_AUTOMATION_MODULE_STAGES = {
  party: [
    'Party Onboarded / Registered',
    'KYC & GST Approved',
    'Credit Limit Updated',
    'Order Placed / Invoice Raised',
    'Payment Overdue Reminder',
    'Price List / Catalog Updated',
  ],
  end_customers: [
    'Machine Purchased / Registered',
    'Installation & Commissioning Done',
    'Free Service Due Reminder',
    'AMC Renewal Reminder',
    'Warranty Expiring Soon',
    'Festival / Seasonal Greeting',
  ],
  orders: [
    'S01 - Order Confirmation',
    'S02 - Advance Payment Receipt',
    'S03 - Technical Approval',
    'S04 - Dispatch Planning',
    'S05 - Material Allocation',
    'S06 - Quality Check & Packing',
    'S07 - Transport Booking',
    'S08 - Dispatched / LR Shared',
    'S09 - In Transit Tracking',
    'S10 - Reached Destination Hub',
    'S11 - Balance Payment Reminder',
    'S12 - Delivered to Party',
    'S13 - Post-Delivery Feedback & Installation',
  ],
  complaints: [
    'C01 - Complaint Registered',
    'C02 - Technician / Team Assigned',
    'C03 - Field Visit Scheduled',
    'C04 - Parts Dispatched / Under Repair',
    'C05 - Resolved & Closed',
    'C06 - Feedback Requested',
  ],
  delegation: [
    'Task Assigned to Assignee',
    'Task Due Today Reminder',
    'Task Overdue Escalation',
    'Task Completed / Closed',
    'Task Sent Back / Reopened',
  ],
  attendance: [
    'Daily Morning Punch-In Reminder',
    'Missed Punch-In Alert',
    'Late Arrival Notification',
    'Missed Punch-Out Reminder',
    'Daily Attendance Summary',
  ],
  leaves: [
    'Leave / Regularization Applied',
    'Leave Approved by HOD',
    'Leave Rejected by HOD',
    'Upcoming Approved Leave Reminder',
  ],
  recruitment: [
    'Application Shortlisted',
    'Interview Scheduled',
    'Interview Reminder (Same Day)',
    'Selected / Offer Letter Issued',
    'Joining Welcome & Onboarding',
  ],
  compliance_assets: [
    'Compliance / Renewal Reminder (60/30/15/7/1 Days)',
    'Compliance / Contract Expired (Overdue)',
    'Asset Warranty / Service / Insurance Due',
    'Asset Issued & Handover Ack Pending',
    'Exit Clearance — Asset Recovery Alert',
  ],
  general: [
    'Daily Scheduled Digest',
    'Weekly Scheduled Update',
    'Monthly Scheduled Notice',
    'Manual / Event Trigger',
  ],
};

export const parseAutomationStage = (rawStageName) => {
  const raw = String(rawStageName || '').trim();
  const match = raw.match(/^\[([A-Z_]+)(?:\|([a-z0-9_]+))?\]\s*(.*)$/i);
  if (match) {
    const candidateMod = String(match[1] || '').toLowerCase();
    const catMeta = WA_TEMPLATE_CATEGORIES.find(c => c.id === candidateMod);
    if (catMeta) {
      return {
        moduleId: catMeta.id,
        recipientId: match[2] ? match[2].toLowerCase() : catMeta.defaultRecipient,
        stageLabel: (match[3] || '').trim(),
      };
    }
  }
  return {
    moduleId: 'leads',
    recipientId: getCategoryMeta('leads').defaultRecipient,
    stageLabel: raw,
  };
};

export const encodeAutomationStage = (moduleId, recipientId, rawStage) => {
  const cleanStage = parseAutomationStage(rawStage).stageLabel || String(rawStage || '').trim();
  if (!cleanStage) return '';
  const mod = moduleId || 'leads';
  const defaultRec = getCategoryMeta(mod).defaultRecipient;
  const rec = recipientId || defaultRec;
  // Preserve bare stage string for standard Leads automation rules so triggerStageAutomation matches 100%
  if (mod === 'leads' && rec === defaultRec) {
    return cleanStage;
  }
  return `[${mod.toUpperCase()}|${rec}] ${cleanStage}`;
};

export const renderAutomationPreviewBody = (rawBody, moduleId) => {
  const text = String(rawBody || '').trim();
  if (!text) return '';
  const tags = WA_CATEGORY_VARIABLE_TAGS[moduleId] || WA_CATEGORY_VARIABLE_TAGS.leads || [];
  return text.replace(/\{\{(\d+)\}\}/g, (full, numStr) => {
    const num = Number(numStr);
    const found = tags.find(t => t.num === num);
    if (!found) return full;
    return `[${found.name}: ${found.desc}]`;
  });
};

export default function WhatsappOfficial({ moduleAccess = {}, userRole = '', userCompany = '', isMasterAdmin = false, userId = '', tenantId = null, isActive = true, allowedLogViews, initialTab = null, onTabChange = null }) {
  const { ask, notify, dialog } = useWhatsappDialog();
  const rLower = String(userRole || '').trim().toLowerCase();
  const isAdmin = !userRole || rLower === 'admin' || rLower === 'superadmin' || rLower === 'super_admin' || rLower === 'masteradmin' || rLower === 'owner' || rLower.includes('admin');

  const visibleTabs = React.useMemo(() => {
    let list = ALL_WA_TABS;
    if (!isMasterAdmin) {
      list = list.filter(t => t.id !== 'catalog' && t.id !== 'allocations');
    }
    return filterVisibleSubTabs(moduleAccess, userRole, 'whatsapp_official', list);
  }, [moduleAccess, userRole, isMasterAdmin]);

  const [activeTab, setActiveTab] = useState(() => {
    if (typeof window !== 'undefined') {
      const param = (new URLSearchParams(window.location.search).get('wa_tab') || '').toLowerCase();
      if (param && visibleTabs.some(t => t.id === param)) return param;
    }
    if (initialTab && visibleTabs.some(t => t.id === initialTab)) return initialTab;
    if (typeof window !== 'undefined') {
      try {
        const saved = (localStorage.getItem('crm_wa_official_subtab') || '').toLowerCase();
        if (saved && visibleTabs.some(t => t.id === saved)) return saved;
      } catch (_e) {}
    }
    return visibleTabs[0]?.id || 'templates';
  });

  // Sync state only if initialTab prop actually changes externally (e.g. from sidebar subpage click)
  const prevInitialTabRef = React.useRef(initialTab);
  useEffect(() => {
    if (initialTab !== prevInitialTabRef.current) {
      prevInitialTabRef.current = initialTab;
      if (initialTab && visibleTabs.some(t => t.id === initialTab) && initialTab !== activeTab) {
        setActiveTab(initialTab);
      }
    }
  }, [initialTab, visibleTabs, activeTab]);

  // Keep URL query & localStorage synced while WhatsApp Official is active
  useEffect(() => {
    if (!isActive || typeof window === 'undefined' || !activeTab) return;
    try { localStorage.setItem('crm_wa_official_subtab', activeTab); } catch (_e) {}
    const pathLower = window.location.pathname.toLowerCase();
    if (pathLower.includes('whatsapp_official')) {
      const params = new URLSearchParams(window.location.search);
      if ((params.get('wa_tab') || '').toLowerCase() !== activeTab) {
        params.set('wa_tab', activeTab);
        window.history.replaceState(null, '', `${window.location.pathname}?${params.toString()}`);
      }
    }
  }, [isActive, activeTab]);

  // Ensure active tab stays within allowed tabs if permissions change
  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabs, activeTab]);

  // Listen for browser back/forward navigation
  React.useEffect(() => {
    const handlePopState = () => {
      const param = (new URLSearchParams(window.location.search).get('wa_tab') || '').toLowerCase();
      if (param && param !== activeTab && visibleTabs.some(t => t.id === param)) {
        setActiveTab(param);
        try { localStorage.setItem('crm_wa_official_subtab', param); } catch (_e) {}
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeTab, visibleTabs]);

  const handleTabChange = (tabId) => {
    if (!visibleTabs.some(t => t.id === tabId)) return;
    setActiveTab(tabId);
    try { localStorage.setItem('crm_wa_official_subtab', tabId); } catch (_e) {}
    setTemplatePage(1);
    setAutoPage(1);
    setAllocationPage(1);
    if (tabId === 'catalog') setActiveAdminSubTab('catalog');
    if (tabId === 'allocations') setActiveAdminSubTab('allocations');
    if (tabId === 'settings') setActiveAdminSubTab('credentials');
    if (onTabChange) {
      onTabChange(tabId);
    } else if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      params.set('wa_tab', tabId);
      window.history.pushState(null, '', `${window.location.pathname}?${params.toString()}`);
    }
  };
  const [loading, setLoading] = useState(false);
  const supabase = createClient();

  // Settings State - Multi-Active Providers & Default Gateway
  const [enabledProviders, setEnabledProviders] = useState(['aisensy']);
  const [defaultProvider, setDefaultProvider] = useState('aisensy');
  const [accountLimit, setAccountLimit] = useState(1);
  const [metaConfig, setMetaConfig] = useState({ phone_number_id: '', waba_id: '', access_token: '', api_version: 'v21.0' });
  const [aisensyConfig, setAisensyConfig] = useState({ api_key: '', user_name: '' });
  const [interaktConfig, setInteraktConfig] = useState({ api_key: '' });
  const [watiConfig, setWatiConfig] = useState({ endpoint_url: '', access_token: '' });
  const [nextelConfig, setNextelConfig] = useState({ endpoint_url: '' });

  // 3-Tier Multi-Tenant State (Catalog, Allocations, Workspace Setup)
  const [catalog, setCatalog] = useState([]);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [clientAllocations, setClientAllocations] = useState({});
  const [tenantsList, setTenantsList] = useState([]);
  const [selectedHqForAllocation, setSelectedHqForAllocation] = useState('NEW_SWAN_GROUP');
  const [selectedClientForAllocation, setSelectedClientForAllocation] = useState('NEW_SWAN_GROUP');
  const [selectedClientForCredentials, setSelectedClientForCredentials] = useState('');
  const [loadedOffice, setLoadedOffice] = useState('');
  const [operationsOffice,setOperationsOffice] = useState('');
  const [operationsGateway,setOperationsGateway] = useState('');
  const [globalRouting, setGlobalRouting] = useState(false);
  const [overviewTableHqFilter, setOverviewTableHqFilter] = useState('All');
  const [activeAdminSubTab, setActiveAdminSubTab] = useState('catalog'); // 'catalog' | 'allocations' | 'credentials'
  const [isClientScoped, setIsClientScoped] = useState(false);
  const [assignedBsps, setAssignedBsps] = useState([]);
  const [bspCredentials, setBspCredentials] = useState({});
  const [savingAllocations, setSavingAllocations] = useState(false);
  const [allocationFeedback, setAllocationFeedback] = useState(null);

  // Custom BSP State - Dynamic Self-Serve Gateway Engine
  const [customBsps, setCustomBsps] = useState([]);
  const [showCustomBspModal, setShowCustomBspModal] = useState(false);
  const [showCustomToken, setShowCustomToken] = useState(false);
  const [customBspForm, setCustomBspForm] = useState({
    id: '',
    name: '',
    endpoint_url: '',
    method: 'POST',
    auth_type: 'Bearer',
    auth_header_name: 'apikey',
    auth_token: '',
    payload_format: '{\n  "to": "{{PHONE}}",\n  "template_name": "{{TEMPLATE_NAME}}",\n  "customer_name": "{{NAME}}",\n  "message": "{{MESSAGE}}",\n  "media_url": "{{IMAGE_URL}}"\n}'
  });

  // Legacy fallback states
  const [apiKeyNsmlr, setApiKeyNsmlr] = useState('');
  const [apiKeyNstlp, setApiKeyNstlp] = useState('');

  // Test Connection State
  const [requestedTestProvider, setTestProvider] = useState('');
  const availableProviders = isClientScoped && assignedBsps.length ? assignedBsps : enabledProviders;
  const activeDefault = availableProviders.includes(defaultProvider) ? defaultProvider : availableProviders[0] || '';
  const testProvider = availableProviders.includes(requestedTestProvider) ? requestedTestProvider : activeDefault;
  const testingApiTxt = customBsps.some(b => b.id === testProvider && b.auth_type === 'ApiTxt');
  const [testMode, setTestMode] = useState('check');
  const [testInput, setTestInput] = useState({});
  const [apiTxtProjects, setApiTxtProjects] = useState({});
  const [apiTxtInputs, setApiTxtInputs] = useState({});
  const [apiTxtScope, setApiTxtScope] = useState('');
  const updateApiTxtInput = (id, field, value) => {
    setTestFeedback(null);
    setApiTxtInputs(prev => ({
      ...prev, [id]: { project: apiTxtProjects[id] || '', ...prev[id], [field]: value }
    }));
  };
  const [testTemplateId, setTestTemplateId] = useState('');
  const [testLanguage, setTestLanguage] = useState('');
  const [testValues, setTestValues] = useState([]);
  const credentialsRequest = useRef(0);
  const verificationRequest = useRef(0);
  const resetVerification = (mode = 'check') => {
    setTestMode(mode);
    setTestInput({});
    verificationRequest.current++;
    setTestingConnection(false);
    setTestFeedback(null);
    setTestTemplateId('');
    setTestLanguage('');
    setTestValues([]);
  };
  const [testPhone, setTestPhone] = useState('');
  const [testingConnection, setTestingConnection] = useState(false);
  const [testFeedback, setTestFeedback] = useState(null);
  const [showSecretToken, setShowSecretToken] = useState(false);

  // Templates State
  const [templates, setTemplates] = useState([]);
  const [workspaces, setWorkspaces] = useState([]);
  const [workspaceError, setWorkspaceError] = useState('');
  const officeMap = React.useMemo(() => new Map(workspaces.map(o => [o.code, o])), [workspaces]);
  const credentialOffice = officeMap.get(selectedClientForCredentials);
  const credentialsReady = !!credentialOffice && loadedOffice === credentialOffice.code;
  const testTemplates = credentialsReady ? templates.filter(t => {
    const tag = t.company?.match(/\[([^\]]+)\]/)?.[1];
    return withinWorkspace(t, credentialOffice.code, officeMap) &&
      (tag || t.provider) === testProvider && (!t.provider || t.provider === testProvider);
  }) : [];
  const testTemplate = testTemplates.find(t => String(t.id) === testTemplateId);
  const testVariableCount = new Set(Array.from(
    String(testTemplate?.message_body || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g), m => m[1]
  )).size;
  const testName = testTemplate?.campaign_name || testTemplate?.template_name;
  const [showTemplateForm, setShowTemplateForm] = useState(false);
  const [currentTemplate, setCurrentTemplate] = useState({ template_name: '', campaign_name: '', message_body: '', image_url: '', company: 'All' });
  const [uploadingImage, setUploadingImage] = useState(false);

  // Template Search, Selection List, & Pagination State
  const [templateSearch, setTemplateSearch] = useState('');
  const [selectedTemplateIds, setSelectedTemplateIds] = useState([]);
  const [templatePage, setTemplatePage] = useState(1);
  const [templatePerPage, setTemplatePerPage] = useCRMPageSize(setTemplatePage);
  const templatePageSizes = useCRMPageSizeOptions(templatePerPage);
  const [templateViewMode, setTemplateViewMode] = useState('grid'); // 'grid' | 'table'
  const [deletingBulkTemplates, setDeletingBulkTemplates] = useState(false);

  // Branches & Office State
  const [branches, setBranches] = useState([]);
  const [selectedTemplateBsp, setSelectedTemplateBsp] = useState('aisensy');
  const [selectedTemplateBranch, setSelectedTemplateBranch] = useState('');
  const templateOffice = officeMap.get(selectedTemplateBranch);
  const templateProviders = templateOffice?.providers || [];
  const [filterBsp, setFilterBsp] = useState('All');
  const [filterBranch, setFilterBranch] = useState('All');
  const [filterCategory, setFilterCategory] = useState('All');
  const [selectedTemplateCategory, setSelectedTemplateCategory] = useState('leads');
  const [selectedTemplateRecipient, setSelectedTemplateRecipient] = useState('customer');
  const messageBodyRef = useRef(null);

  // Automations State
  const [automations, setAutomations] = useState([]);
  const [selectedAutoIds, setSelectedAutoIds] = useState([]);
  const [updatingBulkAuto, setUpdatingBulkAuto] = useState(false);
  const [showAutoForm, setShowAutoForm] = useState(false);
  const [savingAuto, setSavingAuto] = useState(false);
  const [currentAuto, setCurrentAuto] = useState({ stage_name: '', template_id: '', frequency: 'Once', company: 'All', is_active: true });
  const [autoModule, setAutoModule] = useState('leads');
  const [autoRecipient, setAutoRecipient] = useState(WA_TEMPLATE_CATEGORIES[0]?.defaultRecipient || 'lead_business');
  const [autoRawStage, setAutoRawStage] = useState('');
  const [showAllCategoryTemplates, setShowAllCategoryTemplates] = useState(false);
  const [stages, setStages] = useState([]);
  const [autoSearch, setAutoSearch] = useState('');
  const [autoModuleFilter, setAutoModuleFilter] = useState('ALL');
  const [autoCompanyFilter, setAutoCompanyFilter] = useState('ALL');
  const [autoStatusFilter, setAutoStatusFilter] = useState('ALL');
  const [autoFrequencyFilter, setAutoFrequencyFilter] = useState('ALL');
  const [autoTableView, setAutoTableView] = useTableViewPreference('WhatsappOfficial-1');
  const [autoPage, setAutoPage] = useState(1);
  const [autoPageSize, setAutoPageSize] = useCRMPageSize(setAutoPage);

  const currentTenantCode = React.useMemo(() => {
    const comp = String(userCompany || '').toLowerCase();
    if (tenantId === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af' || comp.includes('supuja')) return 'TNT00001';
    if (tenantId === '922d3e72-6588-457f-a562-4f1bdbf10d98' || comp.includes('testing')) return 'TNT00003';
    return 'TNT00002'; // New Swan Group default
  }, [userCompany, tenantId]);

  const tenantBranches = React.useMemo(() => {
    const activeBranches = (branches || []).filter(b => b && b.is_active !== false);
    return activeBranches.filter(b => {
      if (b.tenant_code) return b.tenant_code === currentTenantCode;
      if (currentTenantCode === 'TNT00002') return !String(b.branch_name || '').toLowerCase().includes('supuja');
      return true;
    });
  }, [branches, currentTenantCode]);

  // Broadcast campaigns retain their existing tenantBranches input.
  const officeLabel = React.useCallback(code => {
    const office = officeMap.get(code);
    if (!office) return 'Unassigned workspace';
    return office.branch
      ? formatBranchStandard({ branch_code: code, branch_name: office.name })
      : code + ' — ' + office.name + ' (All Branches)';
  }, [officeMap]);

  const onlyTenant = workspaces.filter(o => !o.branch);
  const resetTemplateOffice = () => {
    setFilterBranch(onlyTenant.length === 1 ? onlyTenant[0].code : 'All');
    setTemplatePage(1);
    setSelectedTemplateIds([]);
  };
  const resetRuleOffice = () => {
    setAutoCompanyFilter(onlyTenant.length === 1 ? onlyTenant[0].code : 'ALL');
    setAutoPage(1);
    setSelectedAutoIds([]);
  };
  const initialOffice = value => {
    if (officeMap.has(value)) return value;
    if (officeMap.has(apiTxtScope)) return apiTxtScope;
    return workspaces.find(o => !o.branch && o.name === userCompany)?.code ||
      (onlyTenant.length === 1 ? onlyTenant[0].code : '');
  };

  const filteredAutomations = React.useMemo(() => {
    return automations.filter(auto => {
      const parsedStage = parseAutomationStage(auto.stage_name);
      const catMeta = getCategoryMeta(parsedStage.moduleId);
      // 1. Search text
      if (autoSearch.trim()) {
        const q = autoSearch.toLowerCase().trim();
        const stageMatch = (auto.stage_name || '').toLowerCase().includes(q) || parsedStage.stageLabel.toLowerCase().includes(q);
        const modMatch = catMeta.label.toLowerCase().includes(q) || parsedStage.moduleId.toLowerCase().includes(q);
        const tplIdMatch = (auto.template_id || '').toLowerCase().includes(q);
        const tplNameMatch = (auto.whatsapp_templates?.template_name || '').toLowerCase().includes(q);
        const compDisplay = officeLabel(auto.workspaceCode);
        const compMatch = (auto.company || '').toLowerCase().includes(q) || compDisplay.toLowerCase().includes(q);
        if (!stageMatch && !modMatch && !tplIdMatch && !tplNameMatch && !compMatch) return false;
      }
      // 2. Module filter
      if (autoModuleFilter !== 'ALL') {
        if (parsedStage.moduleId !== autoModuleFilter) return false;
      }
      // 3. Company filter
      if (autoCompanyFilter !== 'ALL' && !withinWorkspace(auto, autoCompanyFilter, officeMap, true)) return false;
      // 4. Status filter
      if (autoStatusFilter === 'ACTIVE' && !auto.is_active) return false;
      if (autoStatusFilter === 'PAUSED' && auto.is_active) return false;
      // 5. Frequency filter
      if (autoFrequencyFilter !== 'ALL') {
        if ((auto.frequency || '').toLowerCase() !== autoFrequencyFilter.toLowerCase()) return false;
      }
      return true;
    });
  }, [automations, autoSearch, autoModuleFilter, autoCompanyFilter, autoStatusFilter, autoFrequencyFilter, officeLabel, officeMap]);

  const paginatedAutomations = React.useMemo(() => {
    if (autoPageSize === 100000) return filteredAutomations;
    const startIdx = (autoPage - 1) * autoPageSize;
    return filteredAutomations.slice(startIdx, startIdx + autoPageSize);
  }, [filteredAutomations, autoPage, autoPageSize]);

  const totalAutoPages = Math.max(1, Math.ceil(filteredAutomations.length / (autoPageSize === 100000 ? (filteredAutomations.length || 1) : autoPageSize)));

  useEffect(() => {
    if (autoPage > totalAutoPages) {
      setAutoPage(totalAutoPages);
    }
  }, [totalAutoPages, autoPage]);

  const templatesSyncRef = useRef({ syncedAt: null, rows: [] });
  const automationsSyncRef = useRef({ syncedAt: null, rows: [] });
  const metaSyncRef = useRef({ allocUpdatedAt: null });
  const tplScope = userId ? `wa.official.v1/templates/${userId}/${userCompany || 'all'}/${userRole || 'user'}` : '';
  const autoScope = userId ? `wa.official.v1/automations/${userId}/${userCompany || 'all'}/${userRole || 'user'}` : '';
  const metaScope = userId ? `wa.official.v1/meta/${userId}/${userCompany || 'all'}/${isMasterAdmin ? 'm' : 'u'}` : '';

  const syncWhatsAppDelta = React.useCallback(async () => {
    const [tplSnap, autoSnap, allocSnap] = await Promise.all([
      tplScope ? readSnapshot(tplScope) : null,
      autoScope ? readSnapshot(autoScope) : null,
      metaScope ? readSnapshot(metaScope) : null
    ]);
    const tplAfter = templatesSyncRef.current.syncedAt || tplSnap?.syncedAt || null;
    const autoAfter = automationsSyncRef.current.syncedAt || autoSnap?.syncedAt || null;
    const allocSince = metaSyncRef.current.allocUpdatedAt || allocSnap?.allocUpdatedAt || null;
    const [tplRes, autoRes, allocRes] = await Promise.all([
      getWhatsappTemplates({ workspaceView: true, ...(tplAfter && tplSnap?.rows?.length ? { after: tplAfter } : {}) }).catch(() => null),
      getWhatsappAutomations(autoAfter && autoSnap?.rows?.length ? { after: autoAfter } : undefined).catch(() => null),
      getClientBspAllocations(allocSince ? { since: allocSince } : undefined).catch(() => null)
    ]);
    if (tplRes?.success) {
      const base = templatesSyncRef.current.rows.length ? templatesSyncRef.current.rows : (tplSnap?.rows || []);
      const nextRows = tplRes.delta
        ? mergeRecords(base, tplRes.data || [], tplRes.activeIds, (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
        : (tplRes.data || []);
      const syncedAt = tplRes.syncedAt || tplAfter || null;
      templatesSyncRef.current = { syncedAt, rows: nextRows };
      setTemplates(nextRows);
      if (tplRes.workspaces) setWorkspaces(tplRes.workspaces);
      if (tplScope) {
        rememberSnapshot(tplScope, { syncedAt, count: nextRows.length });
        if (tplRes.delta) await applyDeltaSnapshot(tplScope, { syncedAt }, (tplRes.data || []).map(r => ({ ...r, key: String(r.id) })), tplRes.activeIds);
        else await writeSnapshot(tplScope, { syncedAt }, nextRows.map(r => ({ ...r, key: String(r.id) })), true);
      }
    }
    if (autoRes?.success) {
      const base = automationsSyncRef.current.rows.length ? automationsSyncRef.current.rows : (autoSnap?.rows || []);
      const nextRows = autoRes.delta
        ? mergeRecords(base, autoRes.data || [], autoRes.activeIds, (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
        : (autoRes.data || []);
      const syncedAt = autoRes.syncedAt || autoAfter || null;
      automationsSyncRef.current = { syncedAt, rows: nextRows };
      setAutomations(nextRows);
      if (autoScope) {
        rememberSnapshot(autoScope, { syncedAt, count: nextRows.length });
        if (autoRes.delta) await applyDeltaSnapshot(autoScope, { syncedAt }, (autoRes.data || []).map(r => ({ ...r, key: String(r.id) })), autoRes.activeIds);
        else await writeSnapshot(autoScope, { syncedAt }, nextRows.map(r => ({ ...r, key: String(r.id) })), true);
      }
    }
    if (allocRes?.success && !allocRes.unchanged) {
      metaSyncRef.current.allocUpdatedAt = allocRes.updatedAt || null;
      setClientAllocations(allocRes.allocations || {});
      setTenantsList(allocRes.tenants || []);
    }
  }, [tplScope, autoScope, metaScope]);

  const loadAllData = async (workspace) => {
    setLoading(true);
    const request = ++credentialsRequest.current;
    const effectiveComp = workspace ?? (selectedClientForCredentials || userCompany);
    resetCredentials();
    if (workspace !== undefined) setSelectedClientForCredentials('');

    // Instant LocalDB hydration for non-secret lists before server delta resolves
    const [tplSnap, autoSnap, metaSnap] = await Promise.all([
      tplScope ? readSnapshot(tplScope) : null,
      autoScope ? readSnapshot(autoScope) : null,
      metaScope ? readSnapshot(metaScope) : null
    ]);
    if (request !== credentialsRequest.current) return;
    if (tplSnap?.rows?.length && templatesSyncRef.current.rows.length === 0) {
      templatesSyncRef.current = { syncedAt: tplSnap.syncedAt || null, rows: tplSnap.rows };
      setTemplates(tplSnap.rows);
    }
    if (autoSnap?.rows?.length && automationsSyncRef.current.rows.length === 0) {
      automationsSyncRef.current = { syncedAt: autoSnap.syncedAt || null, rows: autoSnap.rows };
      setAutomations(autoSnap.rows);
    }
    if (metaSnap?.rows?.length) {
      const m = metaSnap.rows[0];
      if (m?.catalog?.length) setCatalog(prev => prev.length ? prev : m.catalog);
      if (m?.workspaces?.length) setWorkspaces(prev => prev.length ? prev : m.workspaces);
      if (m?.tenantsList?.length) setTenantsList(prev => prev.length ? prev : m.tenantsList);
      if (m?.branches?.length) setBranches(prev => prev.length ? prev : m.branches);
      if (m?.allocations) setClientAllocations(prev => Object.keys(prev).length ? prev : m.allocations);
      if (metaSnap.allocUpdatedAt) metaSyncRef.current.allocUpdatedAt = metaSnap.allocUpdatedAt;
    }

    const tplAfter = workspace === undefined ? (templatesSyncRef.current.syncedAt || tplSnap?.syncedAt || null) : null;
    const autoAfter = workspace === undefined ? (automationsSyncRef.current.syncedAt || autoSnap?.syncedAt || null) : null;
    const allocSince = workspace === undefined ? (metaSyncRef.current.allocUpdatedAt || metaSnap?.allocUpdatedAt || null) : null;

    const [setRes, tplRes, autoRes, branchRes, catRes, allocRes] = await Promise.all([
      getWhatsappSettings(effectiveComp).catch(() => null),
      getWhatsappTemplates({ workspaceView: true, ...(tplAfter && tplSnap?.rows?.length ? { after: tplAfter } : {}) }).catch(() => ({ error: 'Could not load templates and workspaces.' })),
      getWhatsappAutomations(autoAfter && autoSnap?.rows?.length ? { after: autoAfter } : undefined).catch(() => ({ error: 'Could not load automations.' })),
      (isAdmin ? getAllTenantBranches() : getTenantBranches(effectiveComp)).catch(() => ({})),
      getGlobalBspCatalog().catch(() => ({})),
      getClientBspAllocations(allocSince ? { since: allocSince } : undefined).catch(() => ({}))
    ]);

    if (request !== credentialsRequest.current) return;
    if (branchRes.success && Array.isArray(branchRes.branches)) {
      setBranches(branchRes.branches);
    }

    if (catRes.success && Array.isArray(catRes.catalog)) {
      setCatalog(catRes.catalog);
    }

    if (allocRes.success && !allocRes.unchanged) {
      const loadedTenants = allocRes.tenants || [];
      metaSyncRef.current.allocUpdatedAt = allocRes.updatedAt || null;
      setClientAllocations(allocRes.allocations || {});
      setTenantsList(loadedTenants);
      if (loadedTenants.length > 0) {
        const preferredTenant = loadedTenants.find(t =>
          t.tenant_code === effectiveComp ||
          t.name?.toLowerCase() === String(effectiveComp || '').toLowerCase()
        ) || loadedTenants[0];
        const nextHq = (preferredTenant?.tenant_code || preferredTenant?.name || '').trim();
        if (nextHq) {
          setSelectedHqForAllocation(prev => (prev === 'NEW_SWAN_GROUP' || !loadedTenants.some(t => (t.tenant_code || t.name) === prev)) ? nextHq : prev);
          setSelectedClientForAllocation(prev => (prev === 'NEW_SWAN_GROUP' || !prev) ? nextHq : prev);
        }
      }
    }
    
    const offices = tplRes.workspaces || [];
    const requested = offices.find(o => o.code === effectiveComp || o.name === effectiveComp);
    applyCredentials(setRes, offices, requested?.code);
    const only = offices.filter(o => !o.branch);
    setWorkspaces(offices);
    setWorkspaceError(tplRes.error || autoRes.error || '');

    const nextTemplates = tplRes.success
      ? (tplRes.delta
        ? mergeRecords(templatesSyncRef.current.rows, tplRes.data || [], tplRes.activeIds, (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
        : (tplRes.data || []))
      : templatesSyncRef.current.rows;
    const nextAutomations = autoRes.success
      ? (autoRes.delta
        ? mergeRecords(automationsSyncRef.current.rows, autoRes.data || [], autoRes.activeIds, (a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
        : (autoRes.data || []))
      : automationsSyncRef.current.rows;

    if (tplRes.success) {
      const tplSyncedAt = tplRes.syncedAt || tplAfter || null;
      templatesSyncRef.current = { syncedAt: tplSyncedAt, rows: nextTemplates };
      setTemplates(nextTemplates);
      if (tplScope) {
        rememberSnapshot(tplScope, { syncedAt: tplSyncedAt, count: nextTemplates.length });
        if (tplRes.delta) await applyDeltaSnapshot(tplScope, { syncedAt: tplSyncedAt }, (tplRes.data || []).map(r => ({ ...r, key: String(r.id) })), tplRes.activeIds);
        else await writeSnapshot(tplScope, { syncedAt: tplSyncedAt }, nextTemplates.map(r => ({ ...r, key: String(r.id) })), true);
      }
    } else if (!templatesSyncRef.current.rows.length) {
      setTemplates([]);
    }

    if (autoRes.success) {
      const autoSyncedAt = autoRes.syncedAt || autoAfter || null;
      automationsSyncRef.current = { syncedAt: autoSyncedAt, rows: nextAutomations };
      setAutomations(nextAutomations);
      if (autoScope) {
        rememberSnapshot(autoScope, { syncedAt: autoSyncedAt, count: nextAutomations.length });
        if (autoRes.delta) await applyDeltaSnapshot(autoScope, { syncedAt: autoSyncedAt }, (autoRes.data || []).map(r => ({ ...r, key: String(r.id) })), autoRes.activeIds);
        else await writeSnapshot(autoScope, { syncedAt: autoSyncedAt }, nextAutomations.map(r => ({ ...r, key: String(r.id) })), true);
      }
    } else if (!automationsSyncRef.current.rows.length) {
      setAutomations([]);
    }

    if (metaScope && (offices.length || catRes.success || (allocRes.success && !allocRes.unchanged))) {
      await writeSnapshot(metaScope, { allocUpdatedAt: metaSyncRef.current.allocUpdatedAt }, [{
        key: 'meta',
        workspaces: offices,
        catalog: catRes.success ? (catRes.catalog || []) : catalog,
        branches: branchRes.success ? (branchRes.branches || []) : branches,
        tenantsList: (allocRes.success && !allocRes.unchanged) ? (allocRes.tenants || []) : tenantsList,
        allocations: (allocRes.success && !allocRes.unchanged) ? (allocRes.allocations || {}) : clientAllocations
      }], true);
    }

    if (workspace !== undefined) {
      setFilterBranch(only.length === 1 ? only[0].code : 'All');
      setAutoCompanyFilter(only.length === 1 ? only[0].code : 'ALL');
      setSelectedTemplateIds([]);
      setSelectedAutoIds([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadAllData(userCompany);
    const loadConfig = () => {
      const saved = localStorage.getItem('crm_config');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed.stages && parsed.stages.length > 0 && typeof parsed.stages[0] === 'object' && parsed.stages[0].substages) {
            setStages(parsed.stages);
          }
        } catch (e) { console.error(e); }
      }
    };
    loadConfig();
    window.addEventListener('crm_config_updated', loadConfig);
    const onDeltaTrigger = () => { if (isActive && !document.hidden) void syncWhatsAppDelta(); };
    const onStorage = (e) => {
      if (isActive && (e.key === tplScope || e.key === autoScope || e.key === metaScope)) void syncWhatsAppDelta();
    };
    const deltaTimer = isActive ? setInterval(onDeltaTrigger, 90000) : null;
    window.addEventListener('online', onDeltaTrigger);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onDeltaTrigger);
    return () => {
      window.removeEventListener('crm_config_updated', loadConfig);
      if (deltaTimer) clearInterval(deltaTimer);
      window.removeEventListener('online', onDeltaTrigger);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onDeltaTrigger);
    };
  }, [userCompany, isActive, tplScope, autoScope, metaScope, syncWhatsAppDelta]);

  const toggleProvider = (pId) => {
    if (!settingsPerms.edit) return;
    setEnabledProviders(prev => {
      let updated;
      if (prev.includes(pId)) {
        if (prev.length === 1) {
          notify('At least one WhatsApp provider must remain enabled.');
          return prev;
        }
        updated = prev.filter(x => x !== pId);
        if (defaultProvider === pId) setDefaultProvider(updated[0]);
        if (testProvider === pId) setTestProvider(updated[0]);
      } else {
        updated = [...prev, pId];
      }
      return updated;
    });
  };

  // --- CLIENT & BRANCH ALLOCATION HELPERS (TIER 2) ---
  const allClients = React.useMemo(() => {
    const list = [];

    // 1. Automatically import all Registered Tenants as Headquarters
    (tenantsList || []).forEach(t => {
      const code = (t.tenant_code || t.name || '').trim();
      const lowerCode = code.toLowerCase();
      const lowerName = (t.name || '').toLowerCase();
      
      const alreadyExists = list.some(x => 
        x.code?.toLowerCase() === lowerCode || 
        x.name?.toLowerCase().trim() === lowerName.trim()
      );

      if (!alreadyExists && code) {
        list.push({ 
          id: t.id || code, 
          name: t.name.toLowerCase().includes('headquarter') ? t.name : `${t.name} (Headquarters)`, 
          code: code, 
          type: 'headquarters', 
          hqCode: code,
          group: t.name,
          tenantCode: t.tenant_code || code
        });
      }
    });

    // 2. Automatically import all dynamic Branches strictly from system records
    (branches || []).forEach(b => {
      const bCode = (b.branch_code || b.custom_code || b.id || '').trim();
      const lowerCode = bCode.toLowerCase();
      const lowerName = (b.branch_name || '').toLowerCase();
      const locType = (b.location_type || '').toLowerCase();
      const isHQ = locType === 'headquarters' || lowerName.includes('headquarter');

      const alreadyExists = list.some(x =>
        x.id === b.id ||
        x.code?.toLowerCase() === lowerCode
      );

      if (!alreadyExists && bCode) {
        const cleanName = b.branch_name || bCode;
        const displayName = b.branch_code ? `${b.branch_code} — ${cleanName}` : cleanName;

        // Determine parent HQ code strictly
        let parentHqCode = b.tenant_code || b.company || 'NEW_SWAN_GROUP';
        if (b.company) {
          const matchedTenant = (tenantsList || []).find(t => 
            t.name?.toLowerCase() === b.company.toLowerCase() || 
            t.tenant_code?.toLowerCase() === b.company.toLowerCase()
          );
          if (matchedTenant) {
            parentHqCode = matchedTenant.tenant_code || matchedTenant.name;
          } else {
            parentHqCode = b.company;
          }
        }

        list.push({
          id: b.id || bCode,
          name: displayName,
          code: bCode,
          type: isHQ ? 'headquarters' : 'branch',
          hqCode: parentHqCode,
          group: b.company || 'Branch Office',
          tenantCode: b.tenant_code || ''
        });
      }
    });

    return list;
  }, [tenantsList, branches]);

  const hqOptions = React.useMemo(() => {
    const list = [];
    (tenantsList || []).forEach(t => {
      const code = (t.tenant_code || t.name || '').trim();
      const nameLower = (t.name || '').trim().toLowerCase();
      if (code && !list.some(x => x.code.toLowerCase() === code.toLowerCase() || (nameLower && x.name.trim().toLowerCase() === nameLower))) {
        list.push({ code, name: t.name });
      }
    });
    if (list.length === 0) {
      list.push({ code: 'NEW_SWAN_GROUP', name: 'New Swan Group' });
    }
    return list;
  }, [tenantsList]);

  const branchOptionsForSelectedHq = React.useMemo(() => {
    const targetHq = String(selectedHqForAllocation || 'NEW_SWAN_GROUP').toLowerCase();
    const hqItem = hqOptions.find(h => h.code.toLowerCase() === targetHq);
    const hqName = (hqItem?.name || '').toLowerCase();

    return allClients.filter(c => {
      const cHq = (c.hqCode || '').toLowerCase();
      const cTenant = (c.tenantCode || '').toLowerCase();
      const cGroup = (c.group || '').toLowerCase();
      const cCode = (c.code || '').toLowerCase();
      const matchesCode = cHq === targetHq || cTenant === targetHq || cCode === targetHq;
      const matchesExactGroup = hqName && cGroup === hqName;
      return matchesCode || matchesExactGroup;
    });
  }, [allClients, selectedHqForAllocation, hqOptions]);

  const handleHqChange = (newHqCode) => {
    setSelectedHqForAllocation(newHqCode);
    const targetHq = String(newHqCode || '').toLowerCase();
    const hqItem = hqOptions.find(h => h.code.toLowerCase() === targetHq);
    const hqName = (hqItem?.name || '').toLowerCase();

    const matching = allClients.filter(c => {
      const cHq = (c.hqCode || '').toLowerCase();
      const cTenant = (c.tenantCode || '').toLowerCase();
      const cGroup = (c.group || '').toLowerCase();
      const cCode = (c.code || '').toLowerCase();
      const matchesCode = cHq === targetHq || cTenant === targetHq || cCode === targetHq;
      const matchesExactGroup = hqName && cGroup === hqName;
      return matchesCode || matchesExactGroup;
    });

    if (matching.length > 0) {
      setSelectedClientForAllocation(matching[0].code || matching[0].name);
    } else {
      setSelectedClientForAllocation(newHqCode);
    }
  };

  const resetCredentials = () => {
    resetVerification();
    setTestPhone('');
    setShowSecretToken(false);
    setLoadedOffice('');
    setGlobalRouting(false);
    setApiTxtInputs({});
    setApiTxtProjects({});
    setApiTxtScope('');
    setAssignedBsps([]);
    setEnabledProviders([]);
    setDefaultProvider('');
    setTestProvider('');
    setBspCredentials({});
    setMetaConfig({ phone_number_id: '', waba_id: '', access_token: '', api_version: 'v21.0' });
    setAisensyConfig({ api_key: '', user_name: '' });
    setInteraktConfig({ api_key: '' });
    setWatiConfig({ endpoint_url: '', access_token: '' });
    setNextelConfig({ endpoint_url: '' });
    setApiKeyNsmlr('');
    setApiKeyNstlp('');
  };

  function applyCredentials(result, offices, requestedCode) {
    const d = result?.data;
    const office = offices.find(o => o.code === d?.workspace_code);
    if (!result?.success || !office || office.tenant !== d.workspace_tenant ||
        (requestedCode && office.code !== requestedCode) ||
        (d.custom_bsps?.some(b => b.auth_type === 'ApiTxt') && d.apitxt_scope !== office.code)) {
      return;
    }
    setSelectedClientForCredentials(office.code);
    setLoadedOffice(office.code);
    setGlobalRouting(!!d.global_routing);
    setApiTxtProjects(d.apitxt_projects || {});
    setApiTxtScope(d.apitxt_scope || '');
    setCustomBsps(d.custom_bsps || []);
    setIsClientScoped(!!d.is_client_scoped);
    setAssignedBsps(d.assigned_bsps || []);
    const enabled = d.enabled_providers || [];
    setEnabledProviders(enabled);
    const def = d.default_provider || d.provider || enabled[0] || '';
    setDefaultProvider(def);
    setTestProvider(def);
    setAccountLimit(d.account_limit || enabled.length);
    setBspCredentials(d.bsp_credentials || {});
    if (d.meta) setMetaConfig(d.meta);
    if (d.aisensy) setAisensyConfig(d.aisensy);
    if (d.interakt) setInteraktConfig(d.interakt);
    if (d.wati) setWatiConfig(d.wati);
    if (d.nextel) setNextelConfig(d.nextel);
    setApiKeyNsmlr(d.api_key_nsmlr || '');
    setApiKeyNstlp(d.api_key_nstlp || '');
    return true;
  }

  const loadClientCredentials = async code => {
    const request = ++credentialsRequest.current;
    resetCredentials();
    setSelectedClientForCredentials(code);
    setLoading(true);
    const res = await getWhatsappSettings(code).catch(() => null);
    if (request !== credentialsRequest.current) return;
    const ready = applyCredentials(res, workspaces, code);
    setLoading(false);
    if (ready) return res.data;
  };

  const filteredTableClients = React.useMemo(() => {
    if (overviewTableHqFilter === 'All') return allClients;
    const targetHq = overviewTableHqFilter.toLowerCase();
    const hqItem = hqOptions.find(h => h.code.toLowerCase() === targetHq);
    const hqName = (hqItem?.name || '').toLowerCase();

    return allClients.filter(c => {
      const cHq = (c.hqCode || '').toLowerCase();
      const cGroup = (c.group || '').toLowerCase();
      const cCode = (c.code || '').toLowerCase();
      return cHq === targetHq || cGroup === targetHq || cCode === targetHq || (hqName && cGroup.includes(hqName));
    });
  }, [allClients, overviewTableHqFilter, hqOptions]);

  const { attachContainer: allocationContainerRef, ...allocationResize } = useCRMResizableTable('crm_wa_allocation_table_col_widths', ALLOCATION_WIDTHS, ALLOCATION_MINIMUMS, activeTab === 'allocations' || (activeTab === 'settings' && activeAdminSubTab === 'allocations'), WA_EDGE_MAXIMUMS);
  const { attachContainer: templateContainerRef, ...templateResize } = useCRMResizableTable('crm_wa_template_table_col_widths', TEMPLATE_WIDTHS, TEMPLATE_MINIMUMS, activeTab === 'templates' && templateViewMode === 'table', WA_EDGE_MAXIMUMS);
  const { attachContainer: automationContainerRef, ...automationResize } = useCRMResizableTable('crm_wa_automation_table_col_widths', AUTOMATION_WIDTHS, AUTOMATION_MINIMUMS, activeTab === 'automations' && autoTableView === 'table', WA_EDGE_MAXIMUMS);
  const [allocationPage, setAllocationPage] = useState(1);
  const [allocationPageSize, setAllocationPageSize] = useCRMPageSize(setAllocationPage);
  const currentAllocationPage = Math.min(allocationPage, Math.max(1, Math.ceil(filteredTableClients.length / allocationPageSize)));
  const paginatedTableClients = filteredTableClients.slice((currentAllocationPage - 1) * allocationPageSize, currentAllocationPage * allocationPageSize);

  const getInitialClientAlloc = (clientCode) => {
    const code = String(clientCode || '').toUpperCase();
    if (code.includes('NSTLP')) {
      return {
        allowed_bsps: ['nextel'],
        default_bsp: 'nextel',
        account_limit: 1
      };
    }
    if (code.includes('NSMLR')) {
      return {
        allowed_bsps: ['aisensy'],
        default_bsp: 'aisensy',
        account_limit: 1
      };
    }
    if (code === 'NEW_SWAN_GROUP') {
      return {
        allowed_bsps: ['aisensy', 'nextel'],
        default_bsp: 'aisensy',
        account_limit: 2
      };
    }
    return {
      allowed_bsps: ['aisensy'],
      default_bsp: 'aisensy',
      account_limit: 1
    };
  };

  const currentClientAlloc = clientAllocations[selectedClientForAllocation] || getInitialClientAlloc(selectedClientForAllocation);

  const toggleClientBsp = (bspId) => {
    const existing = clientAllocations[selectedClientForAllocation] || getInitialClientAlloc(selectedClientForAllocation);
    const currentAllowed = Array.isArray(existing.allowed_bsps) ? existing.allowed_bsps : [];
    let updatedAllowed;
    if (currentAllowed.includes(bspId)) {
      if (currentAllowed.length === 1) {
        notify('Each client or branch must have at least one assigned BSP gateway.');
        return;
      }
      updatedAllowed = currentAllowed.filter(x => x !== bspId);
    } else {
      updatedAllowed = [...currentAllowed, bspId];
    }
    let updatedDefault = existing.default_bsp;
    if (!updatedAllowed.includes(updatedDefault)) {
      updatedDefault = updatedAllowed[0] || 'aisensy';
    }
    setClientAllocations(prev => ({
      ...prev,
      [selectedClientForAllocation]: {
        ...existing,
        allowed_bsps: updatedAllowed,
        default_bsp: updatedDefault
      }
    }));
  };

  const setClientDefaultBsp = (defBsp) => {
    const existing = clientAllocations[selectedClientForAllocation] || getInitialClientAlloc(selectedClientForAllocation);
    setClientAllocations(prev => ({
      ...prev,
      [selectedClientForAllocation]: {
        ...existing,
        default_bsp: defBsp
      }
    }));
  };

  const setClientAccountLimit = (limit) => {
    const existing = clientAllocations[selectedClientForAllocation] || getInitialClientAlloc(selectedClientForAllocation);
    setClientAllocations(prev => ({
      ...prev,
      [selectedClientForAllocation]: {
        ...existing,
        account_limit: Number(limit) || 1
      }
    }));
  };

  const handleSaveClientAllocations = async () => {
    if (!selectedClientForAllocation) return;
    setSavingAllocations(true);
    setAllocationFeedback(null);
    const res = await saveClientBspAllocations(clientAllocations);
    setSavingAllocations(false);
    if (res.success) {
      setAllocationFeedback({ success: true, message: `Allocations successfully saved for ${selectedClientForAllocation}!` });
      setTimeout(() => setAllocationFeedback(null), 4000);
    } else {
      setAllocationFeedback({ success: false, message: res.error || 'Failed to save allocations' });
    }
  };

  const handleUpdateBspCredential = (bspId, field, value) => {
    setBspCredentials(prev => ({
      ...prev,
      [bspId]: {
        ...(prev[bspId] || {}),
        [field]: value
      }
    }));
  };

  // --- SETTINGS LOGIC ---
  const handleSaveSettings = async (customBspsOverride, enabledProvidersOverride) => {
    if (!credentialsReady || loading) return { success: false };
    const request = credentialsRequest.current;
    const savingApiTxt = !customBspsOverride && Object.keys(apiTxtInputs).length > 0;
    setLoading(true);
    const activeCustomBsps = customBspsOverride || customBsps;
    const activeEnabled = enabledProvidersOverride || enabledProviders;
    const targetClient = credentialOffice.code;
    const payload = {
      target_client: targetClient,
      workspace_tenant: credentialOffice.tenant,
      enabled_providers: activeEnabled,
      default_provider: activeDefault || defaultProvider,
      provider: activeDefault || defaultProvider,
      ...(savingApiTxt ? { apitxt_inputs: apiTxtInputs } : {}),
      account_limit: Number(accountLimit) || activeEnabled.length,
      custom_bsps: activeCustomBsps,
      bsp_credentials: bspCredentials,
      meta: metaConfig,
      aisensy: aisensyConfig,
      interakt: interaktConfig,
      wati: watiConfig,
      nextel: nextelConfig,
      api_key_nsmlr: aisensyConfig.api_key || apiKeyNsmlr,
      api_key_nstlp: nextelConfig.endpoint_url || apiKeyNstlp
    };
    const res = await saveWhatsappSettings(payload).catch(() => ({ success: false, error: 'Unable to save configuration.' }));
    if (request !== credentialsRequest.current) return { success: false };
    setLoading(false);
    if (res.success) {
      if (savingApiTxt) {
        setApiTxtProjects(prev => ({ ...prev, ...Object.fromEntries(
          Object.entries(apiTxtInputs).map(([id, entry]) => [id, entry.project.trim()])
        ) }));
        setApiTxtInputs({});
        resetVerification();
      }
      if (!customBspsOverride) {
        notify(`WhatsApp API settings saved successfully for ${targetClient}!`);
      }
      const allocRes = await getClientBspAllocations();
      if (allocRes.success) {
        setClientAllocations(allocRes.allocations || {});
      }
    } else {
      notify('Error saving settings: ' + res.error);
    }
    return res;
  };

  const handleTestConnection = async () => {
    if (!credentialsReady || !testProvider || loading || testingConnection) return;
    const sending = testMode !== 'check';
    if (testingApiTxt && (!apiTxtProjects[testProvider] || apiTxtInputs[testProvider])) {
      setTestFeedback({ success:false, error:'Save the key and project for this workspace first.' });
      return;
    }
    if (sending && !testPhone.trim()) return notify('Enter one recipient mobile number.');
    let apiTxt;
    if (testMode === 'template') {
      if (!testName || testVariableCount > 100 || Array.from({ length:testVariableCount }, (_, i) => testValues[i]).some(v => !v?.trim())) {
        setTestFeedback({ success:false, error:'Choose a saved template and enter all numbered variables.' });
        return;
      }
      apiTxt = { target:credentialOffice.code, templateId:testTemplateId, name:testName,
        language:testLanguage.trim(), values:testValues, confirmed:true };
    }
    const request = ++verificationRequest.current;
    if (sending && !await ask('Send ' + (apiTxt?.name || testMode) + ' via ' + getBspDisplayName(testProvider) +
      ' to ' + testPhone.trim() + ' for ' + credentialOffice.code + '?\n\nThis real WhatsApp message may use wallet credits.', 'Send message')) return;
    if (request !== verificationRequest.current) return;
    setTestingConnection(true);
    setTestFeedback(null);
    try {
      const res = await testWhatsappProviderConnection({
        workspace:{ tenant:credentialOffice.tenant, code:credentialOffice.code },
        provider:testProvider, testPhone, apiTxt, mode:testMode, confirmed:sending, input:testInput
      });
      if (request === verificationRequest.current) setTestFeedback(res);
    } catch {
      if (request === verificationRequest.current) setTestFeedback({ success: false, error: 'Request not confirmed. Check provider history before retrying.' });
    } finally {
      if (request === verificationRequest.current) setTestingConnection(false);
    }
  };

  // --- CUSTOM BSP SELF-SERVE ENGINE LOGIC ---
  const handleOpenAddCustomBsp = () => {
    setCustomBspForm({
      id: '',
      name: '',
      endpoint_url: '',
      method: 'POST',
      auth_type: 'Bearer',
      auth_header_name: 'apikey',
      auth_token: '',
      payload_format: '{\n  "to": "{{PHONE}}",\n  "template_name": "{{TEMPLATE_NAME}}",\n  "customer_name": "{{NAME}}",\n  "message": "{{MESSAGE}}",\n  "media_url": "{{IMAGE_URL}}"\n}'
    });
    setShowCustomBspModal(true);
  };

  const handleOpenEditBsp = (bsp, e) => {
    if (e) e.stopPropagation();
    const existingOverride = customBsps.find(cb => cb.id === bsp.id);
    const effective = existingOverride || bsp;

    setCustomBspForm({
      id: bsp.id,
      name: effective.name || bsp.name || '',
      endpoint_url: effective.endpoint_url || bsp.default_endpoint || bsp.endpoint_url || '',
      method: effective.method || bsp.method || 'POST',
      auth_type: effective.auth_type || bsp.auth_type || 'Bearer',
      auth_header_name: effective.auth_header_name || bsp.auth_header_name || 'apikey',
      auth_token: effective.auth_token || '',
      payload_format: effective.payload_format || bsp.payload_format || '{\n  "to": "{{PHONE}}",\n  "template_name": "{{TEMPLATE_NAME}}",\n  "customer_name": "{{NAME}}",\n  "message": "{{MESSAGE}}",\n  "media_url": "{{IMAGE_URL}}"\n}'
    });
    setShowCustomBspModal(true);
  };
  const handleOpenEditCustomBsp = handleOpenEditBsp;

  const handleResetBspOverride = async (bspId, bspName, e) => {
    if (e) e.stopPropagation();
    if (!await ask(`Reset "${bspName}" back to original official catalog defaults?`)) {
      return;
    }
    const updatedCustomBsps = customBsps.filter(b => b.id !== bspId);
    setCustomBsps(updatedCustomBsps);
    await handleSaveSettings(updatedCustomBsps);
    notify(`"${bspName}" reset to official catalog defaults.`);
  };

  const handleSaveCustomBsp = async () => {
    if (/^https:\/\/apitxt\.com\/api\/sendWA\/?(?:[?#]|$)/i.test(customBspForm.endpoint_url.trim()) && customBspForm.auth_type !== 'ApiTxt') {
      notify('Choose the API TXT preset. Enter the key only in API Credentials & Setup.');
      return;
    }
    if (!customBspForm.name.trim()) {
      notify('Please enter a BSP Name (e.g., Gupshup, Twilio, DoubleTick).');
      return;
    }
    if (!customBspForm.endpoint_url.trim()) {
      notify('Please enter the API Endpoint URL.');
      return;
    }

    const testJson = customBspForm.payload_format
      .replace(/\{\{PHONE\}\}/g, '919876543210')
      .replace(/\{\{NAME\}\}/g, 'Customer')
      .replace(/\{\{TEMPLATE_NAME\}\}/g, 'test_tpl')
      .replace(/\{\{MESSAGE\}\}/g, 'Test')
      .replace(/\{\{IMAGE_URL\}\}/g, 'https://example.com/img.jpg');
    try {
      JSON.parse(testJson);
    } catch (err) {
      notify('JSON Payload Format syntax error:\n' + err.message + '\n\nPlease ensure your payload format is valid JSON.');
      return;
    }

    const bspId = customBspForm.id || createCustomGatewayId(customBspForm.name);
    const newBsp = {
      ...customBspForm,
      id: bspId,
      name: customBspForm.name.trim(),
      endpoint_url: customBspForm.endpoint_url.trim()
    };

    let updatedCustomBsps;
    if (customBsps.some(b => b.id === bspId)) {
      updatedCustomBsps = customBsps.map(b => b.id === bspId ? newBsp : b);
    } else {
      updatedCustomBsps = [...customBsps, newBsp];
    }

    let updatedEnabled = enabledProviders;
    if (!updatedEnabled.includes(bspId)) {
      updatedEnabled = [...updatedEnabled, bspId];
    }

    const saved = await handleSaveSettings(updatedCustomBsps, updatedEnabled);
    if (!saved.success) return;
    setCustomBsps(updatedCustomBsps);
    setEnabledProviders(updatedEnabled);
    setShowCustomBspModal(false);
    if (newBsp.auth_type === 'ApiTxt') {
      notify('API TXT gateway saved. Assign the gateway to the workspace, then set its project and key in API Credentials & Setup.');
      return;
    }
    notify(`Custom BSP "${newBsp.name}" configured and activated successfully!`);
  };

  const handleDeleteCustomBsp = async (bspId, bspName, e) => {
    if (e) e.stopPropagation();
    if (!await ask(`Are you sure you want to delete custom BSP "${bspName}"? Templates mapped to it will fall back to the default gateway.`)) {
      return;
    }

    const updatedCustomBsps = customBsps.filter(b => b.id !== bspId);
    let updatedEnabled = enabledProviders.filter(id => id !== bspId);
    if (updatedEnabled.length === 0) updatedEnabled = ['aisensy'];

    setCustomBsps(updatedCustomBsps);
    setEnabledProviders(updatedEnabled);

    if (defaultProvider === bspId) setDefaultProvider(updatedEnabled[0]);
    if (testProvider === bspId) setTestProvider(updatedEnabled[0]);
    if (selectedTemplateBsp === bspId) setSelectedTemplateBsp(updatedEnabled[0]);

    await handleSaveSettings(updatedCustomBsps, updatedEnabled);
    notify(`Custom BSP "${bspName}" removed.`);
  };

  const combinedCatalog = React.useMemo(() => {
    const customMap = new Map((customBsps || []).map(c => [c.id, c]));
    const merged = (catalog || []).map(catItem => {
      if (customMap.has(catItem.id)) {
        const override = customMap.get(catItem.id);
        return {
          ...catItem,
          ...override,
          hasOverride: true,
          isCustom: false
        };
      }
      return {
        ...catItem,
        hasOverride: false,
        isCustom: false
      };
    });

    const catalogIds = new Set((catalog || []).map(c => c.id));
    (customBsps || []).forEach(cb => {
      if (!catalogIds.has(cb.id)) {
        merged.push({
          ...cb,
          hasOverride: false,
          isCustom: true
        });
      }
    });

    return merged;
  }, [catalog, customBsps]);

  const getBspDisplayName = (bspId) => {
    if (!bspId) return 'AiSensy';
    const lower = String(bspId).toLowerCase();
    const item = combinedCatalog.find(b => b.id?.toLowerCase() === lower || (b.name && b.name.toLowerCase() === lower));
    if (item) return item.name;
    if (lower === 'meta') return 'Meta Cloud API';
    if (lower === 'aisensy') return 'AiSensy';
    if (lower === 'interakt') return 'Interakt';
    if (lower === 'wati') return 'Wati';
    if (lower === 'nextel') return 'Nextel.io';
    return bspId.toUpperCase();
  };

  // --- TEMPLATES LOGIC ---
  const handleImageUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploadingImage(true);
    const fileExt = file.name.split('.').pop();
    const fileName = `${Math.random()}.${fileExt}`;
    const filePath = `templates/${fileName}`;

    const { error: uploadError } = await supabase.storage.from('whatsapp_media').upload(filePath, file);
    
    if (uploadError) {
      notify('Error uploading image: ' + uploadError.message);
      setUploadingImage(false);
      return;
    }

    const { data: publicUrlData } = supabase.storage.from('whatsapp_media').getPublicUrl(filePath);
    setCurrentTemplate(prev => ({ ...prev, image_url: publicUrlData.publicUrl }));
    setUploadingImage(false);
  };

  const parseTemplateMeta = (compStr) => {
    const raw = String(compStr || '').trim();
    let bsp = defaultProvider || 'aisensy';
    let branch = 'New Swan Group (Headquarters)';
    let category = 'leads';
    let recipient = 'customer';

    // 1. Extract {category:...,recipient:...} if present
    const metaMatch = raw.match(/\{category:(.*?),recipient:(.*?)\}/i);
    if (metaMatch) {
      if (metaMatch[1]) category = metaMatch[1].trim();
      if (metaMatch[2]) recipient = metaMatch[2].trim();
    }

    // Clean out the {category:...,recipient:...} segment before parsing branch and bsp
    const cleanRaw = raw.replace(/\{category:.*?,recipient:.*?\}/gi, '').trim();

    const match = cleanRaw.match(/\[(.*?)\]/);
    if (match && match[1]) {
      bsp = match[1];
      branch = cleanRaw.replace(/\[.*?\]/, '').trim() || 'New Swan Group (Headquarters)';
    } else if (cleanRaw.toLowerCase() === 'nstlp') {
      bsp = 'nextel';
      branch = 'NSTLP';
    } else if (cleanRaw.toLowerCase() === 'nsmlr') {
      bsp = 'aisensy';
      branch = 'NSMLR';
    } else if (['aisensy', 'interakt', 'meta', 'wati', 'nextel'].includes(cleanRaw.toLowerCase())) {
      bsp = cleanRaw.toLowerCase();
      branch = 'New Swan Group (Headquarters)';
    } else {
      const customMatch = customBsps.find(b => b.id.toLowerCase() === cleanRaw.toLowerCase() || (b.name && b.name.toLowerCase() === cleanRaw.toLowerCase()));
      if (customMatch) {
        bsp = customMatch.id;
        branch = 'New Swan Group (Headquarters)';
      } else if (cleanRaw && cleanRaw !== 'All') {
        branch = cleanRaw;
      }
    }
    return { bsp, branch, category, recipient };
  };

  const handleOpenCreateTemplate = () => {
    const firstBranch = initialOffice(filterBranch);
    setSelectedTemplateBranch(firstBranch);
    setSelectedTemplateBsp(officeMap.get(firstBranch)?.preferred || '');
    setSelectedTemplateCategory('leads');
    setSelectedTemplateRecipient(WA_TEMPLATE_CATEGORIES[0]?.defaultRecipient || 'lead_business');
    setCurrentTemplate({ template_name: '', campaign_name: '', message_body: '', image_url: '', company: 'All' });
    setShowTemplateForm(true);
  };

  const handleOpenEditTemplate = (tpl) => {
    const meta = parseTemplateMeta(tpl.company);
    if (!tpl.workspaceCode) return notify('Template ownership is unclear. Verify the original tenant before editing.');
    const office = officeMap.get(tpl.workspaceCode);
    setSelectedTemplateBsp(office?.providers.includes(meta.bsp) ? meta.bsp : '');
    setSelectedTemplateBranch(tpl.workspaceCode);
    const cat = meta.category || 'leads';
    setSelectedTemplateCategory(cat);
    const recipients = getRecipientsForCategory(cat);
    const defRec = getCategoryMeta(cat).defaultRecipient || recipients[0]?.id || 'lead_business';
    setSelectedTemplateRecipient(meta.recipient || defRec);
    setCurrentTemplate(tpl);
    setShowTemplateForm(true);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSaveTemplate = async () => {
    if (!currentTemplate.template_name || !currentTemplate.campaign_name || !currentTemplate.message_body) {
      notify('Please fill all required fields');
      return;
    }
    if (!templateOffice?.writable || !templateProviders.includes(selectedTemplateBsp)) {
      notify('Select an authorized tenant, branch and assigned gateway.');
      return;
    }
    setLoading(true);
    try {
      const res = await saveWhatsappTemplate({
        id: currentTemplate.id, template_name: currentTemplate.template_name,
        campaign_name: currentTemplate.campaign_name, message_body: currentTemplate.message_body,
        image_url: currentTemplate.image_url, language:currentTemplate.language, workspaceCode: templateOffice.code,
        gateway: selectedTemplateBsp, category: selectedTemplateCategory, recipient: selectedTemplateRecipient
      });
      if (!res.success) return notify('Error saving template: ' + res.error);
      setShowTemplateForm(false);
      setFilterBranch(templateOffice.code);
      setTemplatePage(1);
      setFilterBsp('All');
      setTemplateSearch('');
      setFilterCategory('All');
      await syncWhatsAppDelta();
      if (tplScope) signalUpdate(tplScope);
    } catch {
      notify('Could not confirm the save. Check the template library before retrying.');
    } finally {
      setLoading(false);
    }
  };

  const handleInsertVariableToken = (token) => {
    if (!messageBodyRef.current) {
      setCurrentTemplate(prev => ({
        ...prev,
        message_body: (prev.message_body || '') + (prev.message_body ? ' ' : '') + token
      }));
      return;
    }
    const textarea = messageBodyRef.current;
    const start = textarea.selectionStart ?? 0;
    const end = textarea.selectionEnd ?? 0;
    const text = currentTemplate.message_body || '';
    const before = text.substring(0, start);
    const after = text.substring(end);
    const newText = before + token + after;
    setCurrentTemplate(prev => ({ ...prev, message_body: newText }));
    setTimeout(() => {
      if (textarea) {
        textarea.focus();
        textarea.selectionStart = textarea.selectionEnd = start + token.length;
      }
    }, 0);
  };

  const detectedTemplateVariables = React.useMemo(() => {
    const body = currentTemplate.message_body || '';
    const matches = Array.from(body.matchAll(/{{\s*(\d+)\s*}}/g));
    const nums = Array.from(new Set(matches.map(m => parseInt(m[1], 10)))).sort((a, b) => a - b);
    const activeTags = WA_CATEGORY_VARIABLE_TAGS[selectedTemplateCategory] || WA_CATEGORY_VARIABLE_TAGS.leads;
    return nums.map(num => {
      const tag = activeTags.find(t => t.num === num);
      return {
        num,
        token: `{{${num}}}`,
        name: tag ? tag.name : `Parameter {{${num}}}`,
        desc: tag ? tag.desc : 'Custom Variable'
      };
    });
  }, [currentTemplate.message_body, selectedTemplateCategory]);

  const handleDeleteTemplate = async (id) => {
    if (!await ask('Are you sure you want to delete this template? Automations linked to it will break.')) return;
    const res = await deleteWhatsappTemplate(id);
    if (res.success) {
      setSelectedTemplateIds(prev => prev.filter(x => x !== id));
      await syncWhatsAppDelta();
      if (tplScope) signalUpdate(tplScope);
    }
  };

  // Filtered Templates based on Search, BSP, and Branch
  const filteredTemplates = React.useMemo(() => {
    let list = templates;

    // 1. Search Query (template name, campaign name, message body, branch, bsp)
    if (templateSearch.trim()) {
      const q = templateSearch.toLowerCase().trim();
      list = list.filter(tpl => {
        const meta = parseTemplateMeta(tpl.company);
        const nameMatch = (tpl.template_name || '').toLowerCase().includes(q);
        const campMatch = (tpl.campaign_name || '').toLowerCase().includes(q);
        const bodyMatch = (tpl.message_body || '').toLowerCase().includes(q);
        const branchMatch = officeLabel(tpl.workspaceCode).toLowerCase().includes(q);
        const bspMatch = (meta.bsp || '').toLowerCase().includes(q) || getBspDisplayName(meta.bsp).toLowerCase().includes(q);
        const catMeta = getCategoryMeta(meta.category);
        const catMatch = (catMeta.label || '').toLowerCase().includes(q);
        const recMeta = getRecipientMeta(meta.recipient, meta.category);
        const recMatch = (recMeta.label || '').toLowerCase().includes(q);
        return nameMatch || campMatch || bodyMatch || branchMatch || bspMatch || catMatch || recMatch;
      });
    }

    // 2. Filter by BSP
    if (filterBsp !== 'All') {
      list = list.filter(tpl => {
        const meta = parseTemplateMeta(tpl.company);
        return meta.bsp === filterBsp.toLowerCase();
      });
    }

    // 3. Filter by Branch
    if (filterBranch !== 'All') {
      list = list.filter(tpl => withinWorkspace(tpl, filterBranch, officeMap, true));
    }

    // 4. Filter by Category / Module
    if (filterCategory !== 'All') {
      list = list.filter(tpl => {
        const meta = parseTemplateMeta(tpl.company);
        return (meta.category || 'leads') === filterCategory;
      });
    }

    return list;
  }, [templates, templateSearch, filterBsp, filterBranch, filterCategory, officeMap, officeLabel]);

  // Total pages
  const totalTemplatePages = Math.max(1, Math.ceil(filteredTemplates.length / templatePerPage));

  // Current page items
  const paginatedTemplates = React.useMemo(() => {
    const startIdx = (templatePage - 1) * templatePerPage;
    return filteredTemplates.slice(startIdx, startIdx + templatePerPage);
  }, [filteredTemplates, templatePage, templatePerPage]);

  // Keep page within bounds when filters change
  useEffect(() => {
    if (templatePage > totalTemplatePages) {
      setTemplatePage(totalTemplatePages);
    }
  }, [totalTemplatePages, templatePage]);

  // Selection handlers
  const handleToggleSelectTemplate = (id) => {
    setSelectedTemplateIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllVisibleTemplates = () => {
    const visibleIds = paginatedTemplates.map(t => t.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every(id => selectedTemplateIds.includes(id));
    if (allSelected) {
      setSelectedTemplateIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedTemplateIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleSelectAllFilteredTemplates = () => {
    const allFilteredIds = filteredTemplates.map(t => t.id);
    const allSelected = allFilteredIds.length > 0 && allFilteredIds.every(id => selectedTemplateIds.includes(id));
    if (allSelected) {
      setSelectedTemplateIds([]);
    } else {
      setSelectedTemplateIds(allFilteredIds);
    }
  };

  const handleBulkDeleteTemplates = async () => {
    if (selectedTemplateIds.length === 0) return;
    if (!await ask(`Are you sure you want to delete ${selectedTemplateIds.length} selected template(s)? Automations linked to them may break.`)) return;
    setDeletingBulkTemplates(true);
    let successCount = 0;
    for (const id of selectedTemplateIds) {
      const res = await deleteWhatsappTemplate(id);
      if (res.success) successCount++;
    }
    setDeletingBulkTemplates(false);
    setSelectedTemplateIds([]);
    notify(`Successfully deleted ${successCount} template(s).`);
    await syncWhatsAppDelta();
    if (tplScope) signalUpdate(tplScope);
  };

  // --- AUTOMATIONS LOGIC ---
  const handleOpenCreateAuto = () => {
    const defMod = 'leads';
    const defRec = getCategoryMeta(defMod).defaultRecipient;
    setAutoModule(defMod);
    setAutoRecipient(defRec);
    setAutoRawStage('');
    setShowAllCategoryTemplates(false);
    setCurrentAuto({ stage_name: '', template_id: '', frequency: 'Once', workspaceCode: initialOffice(autoCompanyFilter), is_active: true });
    setShowAutoForm(true);
  };

  const handleOpenEditAuto = (auto) => {
    const { whatsapp_templates, ...cleanAuto } = auto;
    const parsed = parseAutomationStage(auto.stage_name);
    setAutoModule(parsed.moduleId);
    setAutoRecipient(parsed.recipientId);
    setAutoRawStage(parsed.stageLabel);
    setShowAllCategoryTemplates(false);
    if (!auto.workspaceCode) return notify('Verify the original automation workspace before editing.');
    setCurrentAuto({ ...cleanAuto, template_id: whatsapp_templates ? auto.template_id : '' });
    setShowAutoForm(true);
  };

  const handleSelectAutoModule = (nextMod) => {
    const catMeta = getCategoryMeta(nextMod);
    const nextRec = catMeta.defaultRecipient || getRecipientsForCategory(nextMod)[0]?.id || 'lead_business';
    setAutoModule(nextMod);
    setAutoRecipient(nextRec);
    setAutoRawStage('');
    setCurrentAuto(prev => {
      const curTpl = templates.find(t => t.id === prev.template_id);
      const keepTpl = curTpl && (showAllCategoryTemplates || parseTemplateMeta(curTpl.company).category === nextMod);
      return {
        ...prev,
        stage_name: '',
        template_id: keepTpl ? prev.template_id : '',
      };
    });
  };

  const handleSelectAutoRawStage = (nextRawStage) => {
    setAutoRawStage(nextRawStage);
    setCurrentAuto(prev => ({
      ...prev,
      stage_name: encodeAutomationStage(autoModule, autoRecipient, nextRawStage),
    }));
  };

  const handleSelectAutoRecipient = (nextRec) => {
    setAutoRecipient(nextRec);
    setCurrentAuto(prev => ({
      ...prev,
      stage_name: autoRawStage ? encodeAutomationStage(autoModule, nextRec, autoRawStage) : '',
    }));
  };

  const handleSelectAutoTemplate = (nextTplId) => {
    const tpl = templates.find(t => t.id === nextTplId);
    let nextRec = autoRecipient;
    if (tpl) {
      const tplMeta = parseTemplateMeta(tpl.company);
      const validRecs = getRecipientsForCategory(autoModule);
      if (tplMeta.recipient && validRecs.some(r => r.id === tplMeta.recipient)) {
        nextRec = tplMeta.recipient;
        setAutoRecipient(nextRec);
      }
    }
    setCurrentAuto(prev => ({
      ...prev,
      template_id: nextTplId,
      stage_name: autoRawStage ? encodeAutomationStage(autoModule, nextRec, autoRawStage) : prev.stage_name,
    }));
  };

  const handleSaveAutomation = async () => {
    const computedStageName = autoRawStage ? encodeAutomationStage(autoModule, autoRecipient, autoRawStage) : currentAuto.stage_name;
    if (!computedStageName) {
      notify('Please select a target stage or trigger event');
      return;
    }
    if (!officeMap.get(currentAuto.workspaceCode)?.branch ||
        !templates.some(t => t.id === currentAuto.template_id && withinWorkspace(t, currentAuto.workspaceCode, officeMap) &&
          (showAllCategoryTemplates || parseTemplateMeta(t.company).category === autoModule))) {
      notify('Choose the tenant, branch and a matching template');
      return;
    }
    setSavingAuto(true);
    const payloadToSave = { ...currentAuto, stage_name: computedStageName };
    const res = await saveWhatsappAutomation(payloadToSave).catch(() => ({ success: false, error: 'Unable to save the rule.' }));
    if (res.success) {
      setShowAutoForm(false);
      setAutoRawStage('');
      setCurrentAuto({ stage_name: '', template_id: '', frequency: 'Once', company: 'All', is_active: true });
      await syncWhatsAppDelta();
      if (autoScope) signalUpdate(autoScope);
    } else {
      notify('Error saving automation: ' + res.error);
    }
    setSavingAuto(false);
  };

  const handleDeleteAutomation = async (id) => {
    if (!await ask('Are you sure you want to delete this rule?')) return;
    const res = await deleteWhatsappAutomation(id);
    if (res.success) {
      setSelectedAutoIds(prev => prev.filter(x => x !== id));
      await syncWhatsAppDelta();
      if (autoScope) signalUpdate(autoScope);
    } else {
      notify('Error deleting automation: ' + res.error);
    }
  };

  const handleToggleSelectAuto = (id) => {
    setSelectedAutoIds(prev => 
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleSelectAllAutomations = () => {
    if (filteredAutomations.length === 0) return;
    const visibleIds = paginatedAutomations.map(a => a.id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedAutoIds.includes(id));
    if (allVisibleSelected) {
      setSelectedAutoIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedAutoIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleBulkToggleAutoStatus = async (isActive) => {
    if (selectedAutoIds.length === 0) return;
    const actionName = isActive ? 'activate' : 'pause';
    if (!await ask(`Are you sure you want to ${actionName} ${selectedAutoIds.length} selected rule(s)?`)) return;
    
    setUpdatingBulkAuto(true);
    // Optimistic update
    setAutomations(prev => prev.map(a => selectedAutoIds.includes(a.id) ? { ...a, is_active: isActive } : a));

    const res = await bulkUpdateWhatsappAutomationStatus(selectedAutoIds, isActive);
    if (!res.success) {
      notify(`Error updating rules: ${res.error}`);
      await syncWhatsAppDelta();
    } else {
      await syncWhatsAppDelta();
      if (autoScope) signalUpdate(autoScope);
    }
    setUpdatingBulkAuto(false);
    setSelectedAutoIds([]);
  };

  const handleQuickToggleAutoStatus = async (auto) => {
    const newStatus = !auto.is_active;
    // Optimistic update
    setAutomations(prev => prev.map(a => a.id === auto.id ? { ...a, is_active: newStatus } : a));

    const res = await toggleWhatsappAutomationStatus(auto.id, newStatus);
    if (!res.success) {
      notify(`Error changing rule status: ${res.error}`);
      setAutomations(prev => prev.map(a => a.id === auto.id ? { ...a, is_active: auto.is_active } : a));
    } else {
      await syncWhatsAppDelta();
      if (autoScope) signalUpdate(autoScope);
    }
  };

  const templatesPerms = getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', 'templates');
  const automationsPerms = getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', 'automations');
  const settingsPerms = getSubItemPermissions(moduleAccess, userRole, 'whatsapp_official', 'settings');

  const operationsTab = ['live_chat','template_sync','campaign_costs'].includes(activeTab) &&
    visibleTabs.find(t=>t.id===activeTab);
  const opOffice = officeMap.get(operationsOffice || initialOffice(loadedOffice));
  const opProviders = opOffice?.writable ? opOffice.providers || [] : [];
  const opGateway = opProviders.includes(operationsGateway) ? operationsGateway :
    opProviders.includes(opOffice?.preferred) ? opOffice.preferred : opProviders[0] || '';
  const opPermissions = operationsTab && getSubItemPermissions(moduleAccess,userRole,'whatsapp_official',activeTab);
  const opScope = operationsTab && cacheScope(userId,opOffice?.code,opGateway,activeTab);
  const opProps = { target:{workspace:opOffice?.code,provider:opGateway},scope:opScope,permissions:opPermissions,isActive };

  if (visibleTabs.length === 0) {
    return (
      <div className="card" style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <h3 style={{ color: 'var(--spc-view-danger)', marginBottom: '0.5rem' }}>Access Denied</h3>
        <p>You do not have permission to view any sub-pages under WhatsApp Official.</p>
      </div>
    );
  }

  return (
    <div data-spc-module-theme>
    {dialog}
    <CRMPage data-spc-theme="whatsapp-official" style={{ minHeight: '80vh' }}>
      {workspaceError && ['templates', 'automations', 'settings'].includes(activeTab) && (
        <div role="alert">{workspaceError}</div>
      )}
      
      {/* Enterprise B2B SaaS Segmented Sub-Tab Navigation */}
      <CRMTabs id="wa-official" label="WhatsApp Official pages" items={visibleTabs} value={activeTab} onChange={handleTabChange} />
      <CRMTabPanel tabsId="wa-official" value={activeTab}>
      {operationsTab && opPermissions.view === true && (() => {
        const opDescriptions = {
          live_chat: 'View incoming WhatsApp conversations and reply directly within active 24-hour customer service windows.',
          template_sync: 'Sync approved templates from your connected BSP gateway or import provider JSON exports to map into CRM.',
          campaign_costs: 'Monitor WhatsApp campaign delivery metrics, billing credits, and estimated spend across IST date ranges.'
        };
        const opScopeControls = (
          <>
            <WorkspaceFields compact loading={loading} offices={workspaces} value={opOffice?.code || ''} onChange={code => {
              setOperationsOffice(code); setOperationsGateway('');
            }} />
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', flexShrink: 0 }}>
              <span style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Gateway:</span>
              <select
                aria-label="Operations gateway"
                className={crmStyles.field}
                disabled={!opProviders.length}
                value={opGateway}
                onChange={e => setOperationsGateway(e.target.value)}
                style={{
                  height: '38px',
                  minWidth: '125px',
                  maxWidth: '185px',
                  padding: '0 0.65rem',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  cursor: opProviders.length ? 'pointer' : 'not-allowed'
                }}
              >
                {!opProviders.length && <option value="">Select an office</option>}
                {opProviders.map(id => <option key={id} value={id}>{getBspDisplayName(id)}</option>)}
              </select>
            </div>
          </>
        );
        return (
          <ErrorBoundary>
            <div>
              <CRMPageHeader
                icon={operationsTab.icon}
                title={operationsTab.label}
                description={opDescriptions[activeTab] || ''}
              />
              {!opGateway ? (
                <>
                  <CRMToolbar style={{ gap: '0.6rem', padding: '12px 14px', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', flex: '1 1 auto', minWidth: 0 }}>
                      {opScopeControls}
                    </div>
                  </CRMToolbar>
                  <section className="wao" aria-label={operationsTab.label}>
                    <p role="status" style={{ margin: 0, color: 'var(--text-secondary)' }}>
                      {workspaceError || 'Choose an authorized office with an assigned gateway.'}
                    </p>
                  </section>
                </>
              ) : (
                <div key={opScope || [opOffice.code, opGateway, activeTab].join('/')}>
                  {activeTab === 'live_chat' && <WhatsappOfficialInbox {...opProps} ask={ask} scopeControls={opScopeControls} templates={templates} userId={userId} />}
                  {activeTab === 'template_sync' && <WhatsappTemplateSync {...opProps} templates={templates} scopeControls={opScopeControls}
                    onMap={templatesPerms.add && visibleTabs.some(t => t.id === 'templates') ? row => {
                      handleTabChange('templates');
                      handleOpenCreateTemplate();
                      setSelectedTemplateBranch(opOffice.code);
                      setSelectedTemplateBsp(opGateway);
                      setCurrentTemplate({
                        template_name: row.name + ' (' + row.language + ')',
                        campaign_name: row.name,
                        message_body: row.body,
                        image_url: '',
                        company: opOffice.code,
                        language: row.language
                      });
                    } : null} />}
                  {activeTab === 'campaign_costs' && <WhatsappCampaignCosts {...opProps} scopeControls={opScopeControls}
                    allowWallet={(isMasterAdmin || rLower === 'admin') && !!opOffice?.walletProviders?.includes(opGateway)} />}
                </div>
              )}
            </div>
          </ErrorBoundary>
        );
      })()}

      {activeTab === 'sent_logs' && visibleTabs.some(tab => tab.id === 'sent_logs') && (
        <ErrorBoundary>
          <WhatsappOfficialMessageLogs
            onRetry={settingsPerms.edit && visibleTabs.some(tab => tab.id === 'settings') ? async row => {
              handleTabChange('settings');
              const saved = await loadClientCredentials(row.workspaceCode);
              if (!saved) return;
              const office = officeMap.get(row.workspaceCode);
              const template = templates.find(t => t.id === row.templateId);
              if (!office || !template || !withinWorkspace(template, office.code, officeMap) ||
                  !saved.assigned_bsps?.includes(row.gateway)) return notify('Template or gateway is no longer available for this office.');
              resetVerification('template');
              setTestProvider(row.gateway);
              setTestPhone(row.recipient);
              setTestTemplateId(String(row.templateId));
              notify('Review the recipient, template and variables in Live Connection Verification. Nothing has been sent.');
            } : null}
            userId={userId}
            tenantId={tenantId}
            userCompany={userCompany}
            userRole={userRole}
            moduleAccess={moduleAccess}
            isMasterAdmin={isMasterAdmin}
            isActive={isActive}
            allowedLogViews={allowedLogViews}
          />
        </ErrorBoundary>
      )}

      {/* SETTINGS, CATALOG & ALLOCATIONS TABS */}
      {['settings', 'catalog', 'allocations'].includes(activeTab) && (
        <div style={{ minWidth: 0 }}>
          <CRMPageHeader icon={activeTab === 'catalog' ? Layers : activeTab === 'allocations' ? Users : Settings}
            title={activeTab === 'catalog' ? 'Master BSP Gateway Catalog (20+ Gateways)' : activeTab === 'allocations' ? 'Client & Branch WhatsApp Allocation Matrix' : 'WhatsApp API Credentials & Gateway Setup'}
            description={activeTab === 'catalog' ? 'Browse official WhatsApp Business Solution Providers (BSPs) or add custom HTTP webhook gateways.' : activeTab === 'allocations' ? 'Assign permitted BSP gateways and default sender endpoints to each Headquarters and Operational Branch Office.' : isAdmin ? 'Configure official WhatsApp Business API credentials per Headquarters and Branch Office.' : 'Configure official WhatsApp Business API credentials for your assigned workspace.'}
            actions={credentialsReady && <CRMStatusBadge tone="info"><Building2 size={12} /> Workspace: {officeLabel(loadedOffice)}</CRMStatusBadge>} />

          {/* ======================================================== */}
          {/* TIER 1: MASTER BSP CATALOG (ALL 20+ GLOBAL GATEWAYS)    */}
          {/* ======================================================== */}
          {isMasterAdmin && activeTab === 'catalog' && (
            <div>
              {/* TOP ACTIONS & SEARCH */}
              <CRMToolbar style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 300px' }}>
                  <div style={{ position: 'relative', width: '100%' }}>
                    <Search size={16} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                    <input className={crmStyles.field}
                      type="text"
                      value={catalogSearch}
                      onChange={(e) => setCatalogSearch(e.target.value)}
                      placeholder="Search by BSP name, category, or vendor (e.g. Twilio, Gupshup, Meta, Infobip)..."
                      style={{
                        width: '100%',
                        padding: '0.55rem 0.75rem 0.55rem 2.25rem',
                        borderRadius: '6px',
                        border: '1px solid var(--border-light)',
                        backgroundColor: 'var(--bg-surface)',
                        fontSize: '0.85rem'
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
                    {enabledProviders.length} of {combinedCatalog.length} Active
                  </span>
                  {settingsPerms.edit && (
                    <button className={crmStyles.button}
                      type="button"
                      onClick={handleOpenAddCustomBsp}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.4rem',
                        padding: '0.5rem 0.9rem',
                        backgroundColor: 'rgba(37, 99, 235, 0.1)',
                        color: 'var(--accent-color, #2563eb)',
                        border: '1px solid rgba(37, 99, 235, 0.3)',
                        borderRadius: '6px',
                        fontSize: '0.82rem',
                        fontWeight: 600,
                        cursor: 'pointer'
                      }}
                    >
                      <Plus size={16} /> Add Custom BSP Gateway
                    </button>
                  )}
                </div>
              </CRMToolbar>

              {/* GLOBAL BSP GRID */}
              <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(290px, 1fr))', gap: '1rem', marginBottom: '2rem' }}>
                {combinedCatalog
                  .filter(b => {
                    if (!catalogSearch.trim()) return true;
                    const q = catalogSearch.toLowerCase();
                    return (
                      b.name?.toLowerCase().includes(q) ||
                      b.id?.toLowerCase().includes(q) ||
                      b.vendor?.toLowerCase().includes(q) ||
                      b.category?.toLowerCase().includes(q)
                    );
                  })
                  .map(b => {
                    const isEnabled = enabledProviders.includes(b.id);
                    return (
                      <CRMCard className={`${crmStyles.interactiveCard}`} data-selected={isEnabled}
                        key={b.id}
                        style={{
                          padding: '1.15rem',
                          borderRadius: '10px',
                          border: isEnabled ? (b.isCustom ? '2px solid var(--spc-view-violet-border)' : '2px solid var(--accent-color, #2563eb)') : '1px solid var(--border-light)',
                          backgroundColor: isEnabled ? (b.isCustom ? 'rgba(139, 92, 246, 0.04)' : 'rgba(37, 99, 235, 0.04)') : 'var(--bg-primary)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.75rem',
                          position: 'relative'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                          <div>
                            <div style={{ fontWeight: 700, fontSize: '1rem', color: isEnabled ? 'var(--accent-color, #2563eb)' : 'var(--text-primary)' }}>
                              {b.name}
                            </div>
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                              {b.vendor || 'Independent Provider'}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                            {b.hasOverride && (
                              <span style={{
                                fontSize: '0.68rem',
                                fontWeight: 700,
                                padding: '0.2rem 0.45rem',
                                borderRadius: '4px',
                                backgroundColor: 'rgba(234, 88, 12, 0.15)',
                                color: 'var(--spc-view-warning)',
                                border: '1px solid rgba(234, 88, 12, 0.3)'
                              }}>
                                ⚡ Upgraded
                              </span>
                            )}
                            <span style={{
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              padding: '0.2rem 0.5rem',
                              borderRadius: '4px',
                              backgroundColor: b.isCustom ? 'rgba(139, 92, 246, 0.15)' : 'var(--bg-surface)',
                              color: b.isCustom ? 'var(--spc-view-violet)' : 'var(--text-secondary)',
                              border: '1px solid var(--border-light)'
                            }}>
                              {b.category || (b.isCustom ? 'Custom BSP' : 'Meta BSP')}
                            </span>
                          </div>
                        </div>

                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', lineHeight: '1.35', minHeight: '38px' }}>
                          {b.note || 'Meta verified WhatsApp Business Solution Provider gateway.'}
                        </div>

                        <div style={{ fontSize: '0.72rem', backgroundColor: 'var(--bg-surface)', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontFamily: 'monospace', wordBreak: 'break-all' }}>
                          <span style={{ fontWeight: 700, color: 'var(--accent-color, #2563eb)' }}>{b.method || 'POST'}</span> {b.default_endpoint || b.endpoint_url || 'Endpoint configured in credentials'}
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: '0.5rem', borderTop: '1px solid var(--border-light)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            {b.website && (
                              <a
                                href={b.website}
                                target="_blank"
                                rel="noreferrer"
                                style={{ display: 'flex', alignItems: 'center', gap: '0.2rem', fontSize: '0.74rem', color: 'var(--accent-color, #2563eb)', textDecoration: 'none', fontWeight: 600 }}
                              >
                                Docs <ExternalLink size={12} />
                              </a>
                            )}
                            {settingsPerms.edit && (
                              <button className={crmStyles.button}
                                type="button"
                                onClick={(e) => handleOpenEditBsp(b, e)}
                                style={{ background: 'none', border: 'none', color: b.hasOverride ? 'var(--spc-view-warning)' : (b.isCustom ? 'var(--spc-view-violet)' : 'var(--accent-color, #2563eb)'), fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.2rem' }}
                                title="Edit / Upgrade API endpoint, method, headers, or payload template"
                              >
                                <Edit3 size={12} /> {b.hasOverride ? 'Edit Upgrade' : 'Edit / Upgrade'}
                              </button>
                            )}
                            {b.hasOverride && settingsPerms.edit && (
                              <button className={crmStyles.button}
                                type="button"
                                onClick={(e) => handleResetBspOverride(b.id, b.name, e)}
                                style={{ background: 'none', border: 'none', color: 'var(--spc-view-muted)', fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.2rem' }}
                                title="Reset back to official catalog defaults"
                              >
                                <RotateCcw size={12} /> Reset
                              </button>
                            )}
                            {b.isCustom && settingsPerms.edit && (
                              <button className={crmStyles.button}
                                type="button"
                                onClick={(e) => handleDeleteCustomBsp(b.id, b.name, e)}
                                style={{ background: 'none', border: 'none', color: 'var(--spc-view-danger)', fontSize: '0.74rem', cursor: 'pointer' }}
                                title="Delete custom BSP"
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>

                          {settingsPerms.edit && (
                            <button className={crmStyles.button}
                              type="button"
                              onClick={() => toggleProvider(b.id)}
                              style={{
                                padding: '0.35rem 0.75rem',
                                borderRadius: '6px',
                                border: isEnabled ? '1px solid var(--accent-color, #2563eb)' : '1px solid var(--border-light)',
                                backgroundColor: isEnabled ? 'var(--accent-color, #2563eb)' : 'transparent',
                                color: isEnabled ? '#fff' : 'var(--text-secondary)',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '0.35rem'
                              }}
                            >
                              {isEnabled ? <CheckCircle2 size={14} /> : null}
                              {isEnabled ? 'Active Gateway' : 'Enable'}
                            </button>
                          )}
                        </div>
                      </CRMCard>
                    );
                  })}
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TIER 2: CLIENT / WORKSPACE ALLOCATION MATRIX            */}
          {/* ======================================================== */}
          {isMasterAdmin && (activeTab === 'allocations' || (activeTab === 'settings' && activeAdminSubTab === 'allocations')) && (
            <div style={{ marginBottom: '2rem' }}>
              <CRMCard style={{
                padding: '1.25rem', 
                backgroundColor: 'var(--bg-primary)', 
                borderRadius: '10px', 
                border: '1px solid var(--border-light)',
                marginBottom: '1.5rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
                  <div>
                    <h3 style={{ margin: '0 0 0.35rem 0', fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                      Headquarters & Branch WhatsApp Gateway Allocation Matrix
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      Assign permitted BSP gateways and default sender endpoints to each Headquarters and Operational Branch Office. Workspace users in that branch will strictly route through their assigned gateways.
                    </p>
                  </div>

                  {/* 2 LINKED CASCADING FILTERS: HEADQUARTERS -> USKE ANUSAR BRANCH */}
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.85rem', flexWrap: 'wrap', flex: '1 1 460px' }}>
                    <UniversalBranchSelect
                      label="🏢 Headquarters"
                      title="HEADQUARTERS"
                      style={{ flex: '1 1 220px', minWidth: '210px' }}
                      branches={hqOptions.map(hq => ({ branch_code: hq.code, branch_name: hq.name }))}
                      value={selectedHqForAllocation}
                      placeholder="Select Headquarters"
                      onChange={handleHqChange}
                    />
                    <UniversalBranchSelect
                      label="🏭 Branch / Office"
                      title="BRANCH / OFFICE"
                      style={{ flex: '1 1 240px', minWidth: '220px' }}
                      branches={(branchOptionsForSelectedHq.length > 0
                        ? branchOptionsForSelectedHq.map(b => ({ branch_code: b.code || b.name, branch_name: b.name }))
                        : [{ branch_code: selectedHqForAllocation, branch_name: `${selectedHqForAllocation} (Headquarters)` }])}
                      value={selectedClientForAllocation}
                      placeholder="Select Branch / Office"
                      onChange={code => setSelectedClientForAllocation(code)}
                    />
                  </div>
                </div>

                {/* SELECTED CLIENT CONFIGURATION BOX */}
                <CRMCard style={{
                  padding: '1rem', 
                  borderRadius: '8px', 
                  backgroundColor: 'var(--bg-surface)', 
                  border: '1px solid var(--border-light)',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)' }}>
                      Assigned BSP Gateways for: <span style={{ color: 'var(--accent-color, #2563eb)' }}>{selectedClientForAllocation}</span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button className={crmStyles.button}
                        type="button"
                        onClick={() => {
                          const allIds = [...catalog, ...customBsps].map(b => b.id);
                          setClientAllocations(prev => ({
                            ...prev,
                            [selectedClientForAllocation]: {
                              ...(prev[selectedClientForAllocation] || {}),
                              allowed_bsps: allIds,
                              default_bsp: allIds[0] || 'aisensy',
                              account_limit: allIds.length
                            }
                          }));
                        }}
                        style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', cursor: 'pointer' }}
                      >
                        Select All 20+
                      </button>
                      <button className={crmStyles.button}
                        type="button"
                        onClick={() => {
                          setClientAllocations(prev => ({
                            ...prev,
                            [selectedClientForAllocation]: {
                              ...(prev[selectedClientForAllocation] || {}),
                              allowed_bsps: ['aisensy', 'nextel'],
                              default_bsp: 'aisensy',
                              account_limit: 2
                            }
                          }));
                        }}
                        style={{ fontSize: '0.75rem', padding: '0.3rem 0.6rem', borderRadius: '4px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', cursor: 'pointer' }}
                      >
                        Reset to Standard (AiSensy + Nextel)
                      </button>
                    </div>
                  </div>

                  {/* CHECKBOX MATRIX OF ALL 20+ BSPS */}
                  <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '0.65rem', marginBottom: '1.25rem' }}>
                    {[...catalog, ...customBsps].map(b => {
                      const isAllowed = (currentClientAlloc.allowed_bsps || []).includes(b.id);
                      return (
                        <div
                          key={b.id}
                          onClick={() => toggleClientBsp(b.id)}
                          style={{
                            padding: '0.65rem 0.85rem',
                            borderRadius: '6px',
                            border: isAllowed ? '1.5px solid var(--accent-color, #2563eb)' : '1px solid var(--border-light)',
                            backgroundColor: isAllowed ? 'rgba(37, 99, 235, 0.08)' : 'var(--bg-primary)',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.5rem',
                            userSelect: 'none'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 600, fontSize: '0.84rem', color: isAllowed ? 'var(--accent-color, #2563eb)' : 'var(--text-primary)' }}>
                              {b.name}
                            </div>
                            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                              {b.category || 'Official BSP'}
                            </div>
                          </div>
                          {isAllowed ? (
                            <CheckCircle2 size={16} color="var(--accent-color, #2563eb)" />
                          ) : (
                            <div style={{ width: '14px', height: '14px', borderRadius: '3px', border: '1px solid var(--border-light)' }} />
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* CLIENT DEFAULT GATEWAY & ACCOUNT LIMIT */}
                  <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-light)' }}>
                    <div>
                      <label style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                        Client Default BSP Gateway:
                      </label>
                      <select className={crmStyles.field}
                        value={currentClientAlloc.default_bsp || (currentClientAlloc.allowed_bsps || [])[0] || 'aisensy'}
                        onChange={(e) => setClientDefaultBsp(e.target.value)}
                        style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.85rem', fontWeight: 600 }}
                      >
                        {(currentClientAlloc.allowed_bsps || []).map(pId => (
                          <option key={pId} value={pId}>
                            {getBspDisplayName(pId)} (Client Default)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                        Allowed Active Account Limit:
                      </label>
                      <input className={crmStyles.field}
                        type="number"
                        min="1"
                        max="20"
                        value={currentClientAlloc.account_limit || 1}
                        onChange={(e) => setClientAccountLimit(e.target.value)}
                        style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.85rem' }}
                      />
                    </div>
                  </div>
                </CRMCard>

                {/* SAVE ALLOCATION BUTTON & FEEDBACK */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <button className={crmStyles.button}
                    type="button"
                    onClick={handleSaveClientAllocations}
                    disabled={savingAllocations}
                    style={{
                      padding: '0.65rem 1.4rem',
                      borderRadius: '6px',
                      backgroundColor: 'var(--accent-color, #2563eb)',
                      color: '#fff',
                      border: 'none',
                      fontWeight: 600,
                      fontSize: '0.88rem',
                      cursor: savingAllocations ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem'
                    }}
                  >
                    <Save size={16} /> {savingAllocations ? 'Saving Allocations...' : `Save Allocations for ${selectedClientForAllocation}`}
                  </button>

                  {allocationFeedback && (
                    <span style={{ fontSize: '0.84rem', fontWeight: 600, color: allocationFeedback.success ? 'var(--spc-view-success)' : 'var(--spc-view-danger)' }}>
                      {allocationFeedback.message}
                    </span>
                  )}
                </div>
              </CRMCard>

              {/* OVERVIEW TABLE OF ALL ALLOCATIONS WITH HQ FILTER & RESIZABLE COLUMNS */}
              <CRMCard style={{ padding: '1.25rem', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: '0.98rem', fontWeight: 700 }}>
                      Active Headquarters & Branch Allocation Matrix Overview
                    </h4>
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      All registered headquarters and branch units with assigned WhatsApp gateways.
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>
                        Filter by Headquarters:
                      </label>
                      <select className={crmStyles.field}
                        value={overviewTableHqFilter}
                        onChange={(e) => { setOverviewTableHqFilter(e.target.value); setAllocationPage(1); }}
                        style={{
                          padding: '0.35rem 0.75rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-light)',
                          backgroundColor: 'var(--bg-surface)',
                          fontSize: '0.8rem',
                          fontWeight: 600,
                          color: 'var(--text-primary)',
                          cursor: 'pointer'
                        }}
                      >
                        <option value="All">All Headquarters ({allClients.length})</option>
                        {hqOptions.map(hq => (
                          <option key={hq.code} value={hq.code}>{hq.name}</option>
                        ))}
                      </select>
                    </div>
                    <span style={{ fontSize: '0.78rem', fontWeight: 600, padding: '0.25rem 0.65rem', borderRadius: '12px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                      {filteredTableClients.length} Offices
                    </span>
                  </div>
                </div>

                <div ref={allocationContainerRef} className={`${crmStyles.tableScroll} ${crmStyles.fittedTableScroll}`} style={{ overflowX: 'auto' }}>
                  <table data-column-resize-managed="true" className={crmStyles.table} style={{ width: allocationResize.getTotalTableWidth(), borderCollapse: 'collapse', fontSize: '0.83rem', tableLayout: 'fixed' , minWidth: allocationResize.getTotalTableWidth()}}>
                  <colgroup>{Object.entries(allocationResize.colWidths).map(([key, width]) => <col key={key} style={{ width }} />)}</colgroup>
                    <thead>
                      <tr style={{ borderBottom: '2px solid var(--border-light)', textAlign: 'left', color: 'var(--text-secondary)' }}>
                        {/* 1. Office Header */}
                        <th scope="col" style={{ width: allocationResize.colWidths.office }}>
                          <span>Headquarters / Branch Office</span>

                        <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="office" isResizing={allocationResize.resizingCol === 'office'} onResizeStart={allocationResize.handleResizeStart} onReset={allocationResize.resetColWidth} /></span></th>

                        {/* 2. Type Header */}
                        <th scope="col" style={{ width: allocationResize.colWidths.type }}>
                          <span>Office Type</span>

                        <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="type" isResizing={allocationResize.resizingCol === 'type'} onResizeStart={allocationResize.handleResizeStart} onReset={allocationResize.resetColWidth} /></span></th>

                        {/* 3. Assigned BSPs Header */}
                        <th scope="col" style={{ width: allocationResize.colWidths.bsps }}>
                          <span>Assigned BSP Gateways</span>

                        <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="bsps" isResizing={allocationResize.resizingCol === 'bsps'} onResizeStart={allocationResize.handleResizeStart} onReset={allocationResize.resetColWidth} /></span></th>

                        {/* 4. Default Gateway Header */}
                        <th scope="col" style={{ width: allocationResize.colWidths.defaultBsp }}>
                          <span>Default Gateway</span>

                        <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="defaultBsp" isResizing={allocationResize.resizingCol === 'defaultBsp'} onResizeStart={allocationResize.handleResizeStart} onReset={allocationResize.resetColWidth} /></span></th>

                        {/* 5. Quota Header */}
                        <th scope="col" style={{ width: allocationResize.colWidths.quota }}>
                          <span>Quota</span>

                        <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="quota" isResizing={allocationResize.resizingCol === 'quota'} onResizeStart={allocationResize.handleResizeStart} onReset={allocationResize.resetColWidth} /></span></th>

                        {/* 6. Action Header */}
                        <th scope="col" className={crmStyles.actionsColumn} style={{ width: allocationResize.colWidths.action }}>
                          <span>Action</span>

                        <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="action" isResizing={allocationResize.resizingCol === 'action'} onResizeStart={allocationResize.handleResizeStart} onReset={allocationResize.resetColWidth} /></span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedTableClients.map(c => {
                        const alloc = clientAllocations[c.code] || clientAllocations[c.name] || getInitialClientAlloc(c.code);
                        const isHQ = c.type === 'headquarters';
                        const isNstlp = (c.code || '').toUpperCase().includes('NSTLP');
                        return (
                          <tr key={c.id || c.code} style={{ borderBottom: '1px solid var(--border-light)' }}>
                            <td style={{ padding: '0.75rem', fontWeight: 700, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                              {c.name}
                            </td>
                            <td style={{ padding: '0.75rem' }}>
                              <span style={{
                                padding: '0.2rem 0.5rem',
                                borderRadius: '4px',
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                backgroundColor: isHQ ? 'rgba(37, 99, 235, 0.1)' : 'rgba(16, 185, 129, 0.1)',
                                color: isHQ ? 'var(--accent-color, #2563eb)' : 'var(--spc-view-success)',
                                border: isHQ ? '1px solid rgba(37, 99, 235, 0.25)' : '1px solid rgba(16, 185, 129, 0.25)',
                                whiteSpace: 'nowrap'
                              }}>
                                {isHQ ? '🏢 Headquarters' : '🏭 Branch Office'}
                              </span>
                            </td>
                            <td style={{ padding: '0.75rem' }}>
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                                {(alloc.allowed_bsps || []).map(pId => (
                                  <span key={pId} style={{ padding: '0.15rem 0.45rem', borderRadius: '4px', backgroundColor: 'rgba(37, 99, 235, 0.1)', color: 'var(--accent-color, #2563eb)', fontSize: '0.72rem', fontWeight: 600 }}>
                                    {getBspDisplayName(pId)}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td style={{ padding: '0.75rem', fontWeight: 600 }}>
                              <span style={{
                                color: isNstlp || alloc.default_bsp === 'nextel' ? 'var(--spc-view-violet)' : 'var(--accent-color, #2563eb)',
                                fontWeight: 700
                              }}>
                                {getBspDisplayName(alloc.default_bsp)}
                              </span>
                            </td>
                            <td style={{ padding: '0.75rem', color: 'var(--text-secondary)' }}>
                              {alloc.account_limit || (alloc.allowed_bsps || []).length} gateway(s)
                            </td>
                            <td style={{ padding: '0.75rem' }}>
                              <div style={{ display: 'flex', gap: '0.35rem' }}>
                                <button className={crmStyles.button}
                                  type="button"
                                  onClick={() => {
                                    if (c.hqCode) setSelectedHqForAllocation(c.hqCode);
                                    setSelectedClientForAllocation(c.code || c.name);
                                    window.scrollTo({ top: 150, behavior: 'smooth' });
                                  }}
                                  style={{ padding: '0.3rem 0.55rem', borderRadius: '4px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                                >
                                  Edit
                                </button>
                                <button className={crmStyles.button}
                                  type="button"
                                  onClick={() => {
                                    loadClientCredentials(c.code);
                                    handleTabChange('settings');
                                  }}
                                  style={{ padding: '0.3rem 0.55rem', borderRadius: '4px', border: '1px solid rgba(37, 99, 235, 0.3)', backgroundColor: 'rgba(37, 99, 235, 0.08)', color: 'var(--accent-color, #2563eb)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                                  title="Configure API Keys for this office"
                                >
                                  <Key size={12} /> Keys
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <StandardTablePagination className={crmStyles.pagination} currentPage={currentAllocationPage} totalRecords={filteredTableClients.length} pageSize={allocationPageSize} onPageChange={setAllocationPage} onPageSizeChange={setAllocationPageSize} />
              </CRMCard>
            </div>
          )}

          {/* ======================================================== */}
          {/* TIER 3: WORKSPACE API SETUP & CREDENTIALS               */}
          {/* ======================================================== */}
          {(!isAdmin || activeTab === 'settings') && (() => {
            const activeClientName = officeLabel(loadedOffice);
            const isNewSwan = globalRouting;

            return (
              <div>
                {/* 2 LINKED CASCADING FILTERS FOR CREDENTIALS: HEADQUARTERS -> USKE ANUSAR BRANCH */}
                {isMasterAdmin && (
                  <div style={{
                    marginBottom: '1.5rem',
                    padding: '1.15rem 1.25rem',
                    backgroundColor: 'var(--bg-primary)',
                    border: '1.5px solid rgba(37, 99, 235, 0.25)',
                    borderRadius: '10px',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '1rem',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.03)'
                  }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.45rem', marginBottom: '0.2rem' }}>
                        <Building2 size={18} color="var(--accent-color, #2563eb)" />
                        Select Workspace to Configure API Keys:
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        Choose Headquarters and Branch Office to manage its dedicated WhatsApp API credentials.
                      </div>
                    </div>

                    <WorkspaceFields credentials offices={workspaces}
                      value={selectedClientForCredentials} onChange={loadClientCredentials} />
                  </div>
                )}

                {!credentialsReady ? (
                  loading ? <p role="status">Loading workspace settings…</p> :
                    <p role="alert">Workspace settings could not be verified. Select the office again or refresh.</p>
                ) : <>
                {/* ACTIVE WORKSPACE STATUS BADGE */}
                <div style={{ 
                  marginBottom: '1.25rem', 
                  padding: '0.85rem 1.15rem', 
                  backgroundColor: isNewSwan ? 'rgba(37, 99, 235, 0.07)' : 'rgba(16, 185, 129, 0.08)', 
                  border: isNewSwan ? '1px solid rgba(37, 99, 235, 0.25)' : '1px solid rgba(16, 185, 129, 0.3)', 
                  borderRadius: '8px', 
                  fontSize: '0.83rem', 
                  color: isNewSwan ? 'var(--spc-view-info)' : 'var(--spc-view-success)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.5rem'
                }}>
                  <div>
                    🔒 <strong>Active Workspace:</strong> Configuring credentials for <strong>{activeClientName}</strong>
                    {assignedBsps.length > 0 && ` (${assignedBsps.length} assigned gateway(s))`}.
                  </div>
                  <span style={{ fontSize: '0.75rem', padding: '0.2rem 0.55rem', borderRadius: '4px', backgroundColor: 'var(--bg-surface)', fontWeight: 600 }}>
                    {isNewSwan ? '🏢 Global & Master Internal Routing' : '🏭 Dedicated Isolated Tenant'}
                  </span>
                </div>

                {/* OPTION C: PRIMARY DEFAULT PROVIDER SELECTOR */}
                <CRMToolbar style={{
                  marginBottom: '1.5rem', 
                  padding: '1rem 1.25rem', 
                  backgroundColor: 'var(--bg-primary)', 
                  border: '1px solid var(--border-light)', 
                  borderRadius: '8px',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '1rem'
                }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)', marginBottom: '0.2rem' }}>
                      Primary Default Dispatch Gateway for {activeClientName}
                    </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    When a template or campaign has no specific provider selected, messages will dispatch through this primary gateway.
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <select className={crmStyles.field}
                    value={activeDefault}
                    onChange={(e) => {
                      setDefaultProvider(e.target.value);
                      setTestProvider(e.target.value);
                      resetVerification();
                    }}
                    disabled={!settingsPerms.edit}
                    style={{ 
                      padding: '0.5rem 0.85rem', 
                      borderRadius: '6px', 
                      border: '1px solid var(--border-light)', 
                      backgroundColor: 'var(--bg-surface)', 
                      fontWeight: 600,
                      fontSize: '0.88rem',
                      color: 'var(--text-primary)'
                    }}
                  >
                    {((isClientScoped && assignedBsps.length > 0) ? assignedBsps : enabledProviders).map(p => (
                      <option key={p} value={p}>
                        {getBspDisplayName(p)} (Default)
                      </option>
                    ))}
                  </select>
                </div>
              </CRMToolbar>

              {/* CREDENTIALS CARDS */}
              {/* 1. Meta Direct */}
              {((isClientScoped && assignedBsps.length > 0) ? assignedBsps : enabledProviders).includes('meta') && (
                <CRMCard style={{ marginBottom: '1.5rem', padding: '1.5rem', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', color: 'var(--spc-view-info)' }}>
                    <ShieldCheck size={20} />
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Meta Cloud API Credentials (v21.0)</h3>
                  </div>
                  <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                    <div>
                      <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                        Phone Number ID <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                      </label>
                      <input className={crmStyles.field}
                        type="text"
                        value={metaConfig.phone_number_id}
                        onChange={(e) => setMetaConfig({ ...metaConfig, phone_number_id: e.target.value })}
                        disabled={!settingsPerms.edit}
                        placeholder="e.g. 104857291823901"
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.85rem' }}
                      />
                    </div>
                    <div>
                      <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                        WABA ID (WhatsApp Business Account ID)
                      </label>
                      <input className={crmStyles.field}
                        type="text"
                        value={metaConfig.waba_id}
                        onChange={(e) => setMetaConfig({ ...metaConfig, waba_id: e.target.value })}
                        disabled={!settingsPerms.edit}
                        placeholder="e.g. 293847192837465"
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.85rem' }}
                      />
                    </div>
                  </div>
                  <div style={{ marginBottom: '1rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                      <label style={{ fontWeight: 600, fontSize: '0.85rem' }}>
                        System User Permanent Access Token <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                      </label>
                      <button className={crmStyles.button}
                        type="button" 
                        onClick={() => setShowSecretToken(!showSecretToken)} 
                        style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.78rem' }}
                      >
                        {showSecretToken ? <EyeOff size={14} /> : <Eye size={14} />} {showSecretToken ? 'Hide Token' : 'Show Token'}
                      </button>
                    </div>
                    <textarea className={crmStyles.field}
                      value={metaConfig.access_token}
                      onChange={(e) => setMetaConfig({ ...metaConfig, access_token: e.target.value })}
                      disabled={!settingsPerms.edit}
                      rows={showSecretToken ? 3 : 2}
                      placeholder="EAAG..."
                      style={{ 
                        width: '100%', 
                        padding: '0.65rem', 
                        borderRadius: '6px', 
                        border: '1px solid var(--border-light)', 
                        backgroundColor: 'var(--bg-surface)', 
                        fontFamily: 'monospace', 
                        fontSize: '0.82rem',
                        filter: showSecretToken ? 'none' : 'blur(3px)',
                        transition: 'filter 0.2s'
                      }}
                    />
                  </div>
                </CRMCard>
              )}

              {/* 2. AiSensy */}
              {((isClientScoped && assignedBsps.length > 0) ? assignedBsps : enabledProviders).includes('aisensy') && (
                <CRMCard style={{ marginBottom: '1.5rem', padding: '1.5rem', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', color: 'var(--spc-view-info)' }}>
                    <ShieldCheck size={20} />
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>AiSensy WhatsApp API Credentials {isNewSwan ? '(NSMLR / Global)' : `(${activeClientName})`}</h3>
                  </div>
                  <div style={{ marginBottom: '1rem' }}>
                    <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                      AiSensy API Key <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                    </label>
                    <textarea className={crmStyles.field}
                      value={aisensyConfig.api_key}
                      onChange={(e) => setAisensyConfig({ ...aisensyConfig, api_key: e.target.value })}
                      disabled={!settingsPerms.edit}
                      placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                      style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.82rem', minHeight: '75px' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                      AiSensy Registered Business / User Name
                    </label>
                    <input className={crmStyles.field}
                      type="text"
                      value={aisensyConfig.user_name}
                      onChange={(e) => setAisensyConfig({ ...aisensyConfig, user_name: e.target.value })}
                      disabled={!settingsPerms.edit}
                      placeholder={`e.g. ${activeClientName}`}
                      style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.85rem' }}
                    />
                  </div>
                </CRMCard>
              )}

              {/* 3. Interakt */}
              {((isClientScoped && assignedBsps.length > 0) ? assignedBsps : enabledProviders).includes('interakt') && (
                <CRMCard style={{ marginBottom: '1.5rem', padding: '1.5rem', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', color: 'var(--spc-view-violet)' }}>
                    <ShieldCheck size={20} />
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Interakt (Jio Haptik) API Credentials</h3>
                  </div>
                  <div style={{ marginBottom: '1rem' }}>
                    <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                      Interakt Secret API Key <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                    </label>
                    <input className={crmStyles.field}
                      type="password"
                      value={interaktConfig.api_key}
                      onChange={(e) => setInteraktConfig({ ...interaktConfig, api_key: e.target.value })}
                      disabled={!settingsPerms.edit}
                      placeholder="e.g. a1b2c3d4e5f6..."
                      style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.85rem' }}
                    />
                  </div>
                </CRMCard>
              )}

              {/* 4. Wati */}
              {((isClientScoped && assignedBsps.length > 0) ? assignedBsps : enabledProviders).includes('wati') && (
                <CRMCard style={{ marginBottom: '1.5rem', padding: '1.5rem', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', color: 'var(--spc-view-success)' }}>
                    <ShieldCheck size={20} />
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Wati (Clare.ai) API Credentials</h3>
                  </div>
                  <div style={{ marginBottom: '1rem' }}>
                    <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                      Wati API Endpoint URL <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                    </label>
                    <input className={crmStyles.field}
                      type="text"
                      value={watiConfig.endpoint_url}
                      onChange={(e) => setWatiConfig({ ...watiConfig, endpoint_url: e.target.value })}
                      disabled={!settingsPerms.edit}
                      placeholder="e.g. https://live-server-xxxx.wati.io/api/v1"
                      style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.85rem' }}
                    />
                  </div>
                  <div>
                    <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                      Wati Access Token <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                    </label>
                    <textarea className={crmStyles.field}
                      value={watiConfig.access_token}
                      onChange={(e) => setWatiConfig({ ...watiConfig, access_token: e.target.value })}
                      disabled={!settingsPerms.edit}
                      placeholder="Bearer token from Wati..."
                      style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.82rem', minHeight: '65px' }}
                    />
                  </div>
                </CRMCard>
              )}

              {/* 5. Nextel */}
              {((isClientScoped && assignedBsps.length > 0) ? assignedBsps : enabledProviders).includes('nextel') && (
                <CRMCard style={{ marginBottom: '1.5rem', padding: '1.5rem', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', color: 'var(--spc-view-warning)' }}>
                    <ShieldCheck size={20} />
                    <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>Nextel.io API Credentials {isNewSwan ? '(NSTLP)' : `(${activeClientName})`}</h3>
                  </div>
                  <div>
                    <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                      Nextel Session Endpoint URL <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                    </label>
                    <textarea className={crmStyles.field}
                      value={nextelConfig.endpoint_url}
                      onChange={(e) => setNextelConfig({ ...nextelConfig, endpoint_url: e.target.value })}
                      disabled={!settingsPerms.edit}
                      placeholder="https://api.nextel.io/API_V2/Whatsapp/send_session/..."
                      style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.82rem', minHeight: '75px' }}
                    />
                  </div>
                </CRMCard>
              )}

              {/* 6. ALL OTHER GLOBAL CATALOG BSPS (Gupshup, Twilio, DoubleTick, Gallabox, Infobip, Kaleyra, CM.com, MessageBird, Sinch, Zoko, Yellow.ai, Karix, ValueFirst, BhashSMS) */}
              {((isClientScoped && assignedBsps.length > 0) ? assignedBsps : enabledProviders)
                .filter(pId => !['meta', 'aisensy', 'interakt', 'wati', 'nextel'].includes(pId) && !pId.startsWith('custom_'))
                .map(pId => {
                  const bspInfo = catalog.find(b => b.id === pId) || { id: pId, name: pId.toUpperCase() };
                  const creds = bspCredentials[pId] || {};
                  return (
                    <CRMCard key={pId} style={{ marginBottom: '1.5rem', padding: '1.5rem', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--spc-view-info)' }}>
                          <ShieldCheck size={20} />
                          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>{bspInfo.name} API Credentials</h3>
                          <span style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem', borderRadius: '4px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                            {bspInfo.category || 'Meta BSP'}
                          </span>
                        </div>
                        {bspInfo.website && (
                          <a href={bspInfo.website} target="_blank" rel="noreferrer" style={{ fontSize: '0.78rem', color: 'var(--accent-color, #2563eb)', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '0.25rem', fontWeight: 600 }}>
                            Provider Console <ExternalLink size={12} />
                          </a>
                        )}
                      </div>

                      <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                        <div>
                          <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                            API Key / Auth Token <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                          </label>
                          <input className={crmStyles.field}
                            type="password"
                            value={creds.api_key || creds.access_token || ''}
                            onChange={(e) => handleUpdateBspCredential(pId, 'api_key', e.target.value)}
                            disabled={!settingsPerms.edit}
                            placeholder="Enter API Key / Token"
                            style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.85rem' }}
                          />
                        </div>

                        <div>
                          <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                            API Endpoint URL
                          </label>
                          <input className={crmStyles.field}
                            type="text"
                            value={creds.endpoint_url || bspInfo.default_endpoint || ''}
                            onChange={(e) => handleUpdateBspCredential(pId, 'endpoint_url', e.target.value)}
                            disabled={!settingsPerms.edit}
                            placeholder={bspInfo.default_endpoint || 'https://api.provider.com/...'}
                            style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.85rem' }}
                          />
                        </div>
                      </div>

                      {({gallabox:['api_secret'],infobip:['sender_number'],cm:['sender_name'],
                        messagebird:['channel_id','namespace'],yellowai:['bot_id'],bhashsms:['username','password','sender_id']
                      }[pId] || []).map(field=><label key={field} style={{display:'block',marginBottom:12}}>
                        {field.replaceAll('_',' ').toUpperCase()}
                        <input className={crmStyles.field} style={{width:'100%'}} autoComplete="off"
                          type={['api_secret','password'].includes(field)?'password':'text'}
                          value={creds[field] || ''} disabled={!settingsPerms.edit}
                          onChange={event=>handleUpdateBspCredential(pId,field,event.target.value)}/>
                      </label>)}
                      {/* Provider Specific Helper Fields */}
                      {pId === 'twilio' && (
                        <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                          <div>
                            <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                              Twilio Account SID
                            </label>
                            <input className={crmStyles.field}
                              type="text"
                              value={creds.account_sid || ''}
                              onChange={(e) => handleUpdateBspCredential(pId, 'account_sid', e.target.value)}
                              disabled={!settingsPerms.edit}
                              placeholder="AC..."
                              style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.85rem' }}
                            />
                          </div>
                          <div>
                            <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                              Twilio From WhatsApp Number
                            </label>
                            <input className={crmStyles.field}
                              type="text"
                              value={creds.from_number || ''}
                              onChange={(e) => handleUpdateBspCredential(pId, 'from_number', e.target.value)}
                              disabled={!settingsPerms.edit}
                              placeholder="+14155238886"
                              style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.85rem' }}
                            />
                          </div>
                        </div>
                      )}

                      {pId === 'gupshup' && (
                        <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                          <div>
                            <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                              Gupshup App Name
                            </label>
                            <input className={crmStyles.field}
                              type="text"
                              value={creds.app_name || ''}
                              onChange={(e) => handleUpdateBspCredential(pId, 'app_name', e.target.value)}
                              disabled={!settingsPerms.edit}
                              placeholder="e.g. MyWhatsAppApp"
                              style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.85rem' }}
                            />
                          </div>
                          <div>
                            <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem' }}>
                              Source / Sender Number
                            </label>
                            <input className={crmStyles.field}
                              type="text"
                              value={creds.source_number || ''}
                              onChange={(e) => handleUpdateBspCredential(pId, 'source_number', e.target.value)}
                              disabled={!settingsPerms.edit}
                              placeholder="e.g. 919876543210"
                              style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.85rem' }}
                            />
                          </div>
                        </div>
                      )}
                    </CRMCard>
                  );
                })}

              {/* 7. CUSTOM BSPS */}
              {customBsps.filter(b => ((isClientScoped && assignedBsps.length > 0) ? assignedBsps : enabledProviders).includes(b.id)).map(cb => (
                <div key={cb.id} style={{ marginBottom: '1.5rem', padding: '1.5rem', backgroundColor: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid rgba(139, 92, 246, 0.3)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--spc-view-violet)' }}>
                      <Globe size={20} />
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700 }}>{cb.name} Gateway Configuration</h3>
                      <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '0.15rem 0.45rem', borderRadius: '4px', backgroundColor: 'rgba(139, 92, 246, 0.15)', color: 'var(--spc-view-violet)' }}>Custom BSP</span>
                    </div>
                    {settingsPerms.edit && cb.auth_type !== 'ApiTxt' && (
                      <button className={crmStyles.button}
                        type="button"
                        onClick={(e) => handleOpenEditCustomBsp(cb, e)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.4rem 0.8rem',
                          fontSize: '0.8rem',
                          fontWeight: 600,
                          borderRadius: '6px',
                          border: '1px solid var(--spc-view-violet-border)',
                          backgroundColor: 'transparent',
                          color: 'var(--spc-view-violet)',
                          cursor: 'pointer'
                        }}
                      >
                        <Edit3 size={14} /> Edit Endpoint & Payload Template
                      </button>
                    )}
                  </div>
                  <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                    <div>
                      <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)' }}>
                        API Endpoint URL:
                      </label>
                      <div style={{ padding: '0.6rem 0.75rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', fontFamily: 'monospace', fontSize: '0.82rem', wordBreak: 'break-all' }}>
                        <span style={{ fontWeight: 700, color: 'var(--spc-view-violet)', marginRight: '0.4rem' }}>{cb.method || 'POST'}</span> {cb.endpoint_url}
                      </div>
                    </div>
                    <div>
                      <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)' }}>
                        Authentication:
                      </label>
                      <div style={{ padding: '0.6rem 0.75rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', fontSize: '0.82rem' }}>
                        {cb.auth_type === 'ApiTxt' ? (
                          <>JSON body · {apiTxtProjects[cb.id] ? 'Key configured' : 'New key required'}</>
                        ) : (
                          <>{cb.auth_type === 'Bearer' ? 'Bearer Token' : cb.auth_type === 'HeaderKey' ? `Header (${cb.auth_header_name || 'apikey'})` : cb.auth_type === 'Basic' ? 'Basic Auth' : 'None / URL'}
                          {' '}• {cb.auth_token ? '•••••••• (Configured)' : 'No Token'}</>
                        )}
                      </div>
                    </div>
                  </div>
                  {cb.auth_type === 'ApiTxt' ? (
                    <fieldset disabled={loading || !settingsPerms.edit || testingConnection} style={{ border: 0, padding: 0, minWidth: 0 }}>
                      <legend style={{ fontWeight: 600, marginBottom: 8 }}>{apiTxtScope || 'Select an authorized workspace'} · API TXT credentials</legend>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
                        <label style={{ flex: '1 1 210px' }}>Project reference ID
                          <input className={crmStyles.field} style={{ width: '100%' }} autoComplete="off" placeholder="PROJ_…"
                            value={apiTxtInputs[cb.id]?.project ?? apiTxtProjects[cb.id] ?? ''}
                            onChange={e => updateApiTxtInput(cb.id, 'project', e.target.value)} />
                        </label>
                        <label style={{ flex: '1 1 210px' }}>API key
                          <input className={crmStyles.field} style={{ width: '100%' }} type="password" autoComplete="new-password"
                            placeholder={apiTxtProjects[cb.id] ? 'Saved · enter a replacement key' : 'Enter a newly generated key'}
                            value={apiTxtInputs[cb.id]?.key || ''} onChange={e => updateApiTxtInput(cb.id, 'key', e.target.value)} />
                        </label>
                      </div>
                      <p style={{ fontSize: '0.84rem', marginTop: 8 }}>Save Configuration before testing. Changing the project requires a new key. Rotate any key previously pasted into a shared payload.</p>
                    </fieldset>
                  ) : <div>
                    <label style={{ fontWeight: 600, fontSize: '0.85rem', display: 'block', marginBottom: '0.35rem', color: 'var(--text-secondary)' }}>
                      Payload Template Format:
                    </label>
                    <pre style={{ margin: 0, padding: '0.75rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', fontFamily: 'monospace', fontSize: '0.78rem', maxHeight: '110px', overflowY: 'auto' }}>
                      {cb.payload_format}
                    </pre>
                  </div>}
                </div>
              ))}

              {/* DUAL COMPANY BACKWARD COMPATIBILITY / DEDICATED TENANT NOTICE */}
              {isNewSwan ? (
                <div style={{ 
                  marginBottom: '1.5rem', 
                  padding: '1rem 1.25rem', 
                  backgroundColor: 'rgba(2, 132, 199, 0.05)', 
                  border: '1px dashed rgba(2, 132, 199, 0.35)', 
                  borderRadius: '8px' 
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem', color: 'var(--spc-view-info)', fontWeight: 600, fontSize: '0.88rem' }}>
                    <HelpCircle size={16} /> Legacy Dual Routing Synchronization (NSMLR & NSTLP)
                  </div>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: '1.35' }}>
                    For New Swan internal operations, leads tagged with <strong>NSMLR</strong> automatically route through AiSensy, and leads tagged with <strong>NSTLP</strong> route through Nextel. Both keys are securely preserved in the database to guarantee zero disruption to existing telecalling workflows.
                  </p>
                </div>
              ) : (
                <div style={{ 
                  marginBottom: '1.5rem', 
                  padding: '1rem 1.25rem', 
                  backgroundColor: 'rgba(16, 185, 129, 0.05)', 
                  border: '1px dashed rgba(16, 185, 129, 0.35)', 
                  borderRadius: '8px' 
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem', color: 'var(--spc-view-success)', fontWeight: 600, fontSize: '0.88rem' }}>
                    <ShieldCheck size={16} /> Dedicated Tenant Credentials ({activeClientName})
                  </div>
                  <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', lineHeight: '1.35' }}>
                    Credentials configured here are securely isolated and dedicated exclusively to <strong>{activeClientName}</strong>. All broadcasts and automated templates for this company/branch will dispatch using these API keys.
                  </p>
                </div>
              )}

              {/* LIVE TEST CONNECTION CARD */}
              <CRMCard style={{
                marginBottom: '1.5rem', 
                padding: '1.25rem', 
                backgroundColor: 'var(--bg-primary)', 
                borderRadius: '10px', 
                border: '1px solid var(--border-light)' 
              }}>
                <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '0.98rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Live Connection Verification
                </h3>
                <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
                  Use the saved settings for this office. Choose Check setup to test without sending.
                </p>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', marginBottom: testFeedback ? '0.75rem' : 0 }}>
                  <select className={crmStyles.field}
                    value={testProvider}
                    aria-label="Test gateway"
                    disabled={loading || testingConnection}
                    onChange={(e) => { setTestProvider(e.target.value); resetVerification(); }}
                    style={{
                      padding: '0.65rem 0.85rem',
                      borderRadius: '6px',
                      border: '1px solid var(--border-light)',
                      backgroundColor: 'var(--bg-surface)',
                      fontSize: '0.85rem',
                      fontWeight: 600,
                      color: 'var(--text-primary)'
                    }}
                  >
                    {availableProviders.map(p => (
                      <option key={p} value={p}>
                        Test {getBspDisplayName(p)} Gateway
                      </option>
                    ))}
                  </select>

                  {credentialsReady && testProvider && <WhatsappGatewayTesting key={[credentialOffice.code, testProvider, apiTxtProjects[testProvider], metaConfig.phone_number_id].join('/')}
                    office={credentialOffice} provider={testProvider} definition={customBsps.find(b => b.id === testProvider)}
                    disabled={loading || testingConnection || !settingsPerms.edit}
                    mode={testMode} changeMode={resetVerification} input={testInput}
                    changeInput={value => { setTestInput(value); setTestFeedback(null); }} />}
                  {testMode !== 'check' && <input aria-label="Test recipient" className={crmStyles.field}
                    type="text"
                    value={testPhone}
                    disabled={testingConnection}
                    onChange={(e) => { setTestPhone(e.target.value); setTestFeedback(null); }}
                    placeholder="Recipient Mobile (e.g. 9876543210)"
                    style={{ 
                      flex: '1 1 200px', 
                      padding: '0.65rem 0.85rem', 
                      borderRadius: '6px', 
                      border: '1px solid var(--border-light)', 
                      backgroundColor: 'var(--bg-surface)', 
                      fontSize: '0.85rem' 
                    }}
                  />}
                  {testMode === 'template' && (
                    <fieldset disabled={loading || testingConnection} style={{ flex: '1 0 100%', minWidth: 0, padding: 0, border: 0 }}>
                      <legend style={{ marginBottom: 8 }}>Choose a saved template approved by this gateway. Sending a test may use wallet credits.</legend>
                      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                        <label style={{ flex: '2 1 220px', minWidth: 0 }}>Template
                          <select className={crmStyles.field} style={{ width: '100%' }} value={testTemplateId}
                            disabled={!testTemplates.length} onChange={e => { resetVerification('template'); setTestTemplateId(e.target.value); }}>
                            <option value="">{testTemplates.length ? 'Select a saved template' : 'No templates available for this workspace'}</option>
                            {testTemplates.map(t => <option key={t.id} value={t.id}>{t.campaign_name || t.template_name}</option>)}
                          </select>
                        </label>
                        <label style={{ flex: '1 1 150px' }}>Language (optional)
                          <input className={crmStyles.field} style={{ width: '100%' }} value={testLanguage} placeholder="en_US or hi"
                            onChange={e => { setTestLanguage(e.target.value); setTestFeedback(null); }} />
                        </label>
                        {Array.from({ length: Math.min(testVariableCount, 100) }, (_, i) => (
                          <label key={i} style={{ flex: '1 1 160px' }}>Variable {i + 1}
                            <input className={crmStyles.field} style={{ width: '100%' }} value={testValues[i] || ''}
                              onChange={e => {
                                const next = [...testValues];
                                next[i] = e.target.value;
                                setTestValues(next);
                                setTestFeedback(null);
                              }} />
                          </label>
                        ))}
                      </div>
                      {testTemplate && <p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', marginTop: 8 }}>{testTemplate.message_body}</p>}
                    </fieldset>
                  )}
                  <button className={crmStyles.button}
                    type="button"
                    onClick={handleTestConnection}
                    disabled={!testProvider || loading || testingConnection || !settingsPerms.edit || (!credentialsReady || (testMode === 'template' && !testTemplate))}
                    style={{ 
                      padding: '0.65rem 1.25rem', 
                      backgroundColor: 'transparent', 
                      color: 'var(--accent-color, #2563eb)', 
                      border: '1px solid var(--accent-color, #2563eb)', 
                      borderRadius: '6px', 
                      cursor: (testingConnection || !settingsPerms.edit) ? 'not-allowed' : 'pointer',
                      fontWeight: 600,
                      fontSize: '0.85rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem'
                    }}
                  >
                    <RefreshCw size={16} className={testingConnection ? 'animate-spin' : ''} />
                    {testingConnection ? 'Verifying...' : testMode !== 'check' ? 'Send Test via ' + getBspDisplayName(testProvider) : testProvider ? `Check ${getBspDisplayName(testProvider)} setup` : 'Select gateway'}
                  </button>
                </div>

                {testFeedback && (
                  <div style={{ 
                    padding: '0.75rem 1rem', 
                    borderRadius: '6px', 
                    backgroundColor: testFeedback.success ? 'rgba(16, 185, 129, 0.1)' : 'rgba(239, 68, 68, 0.1)', 
                    border: testFeedback.success ? '1px solid #10b981' : '1px solid var(--spc-view-danger-border)',
                    color: testFeedback.success ? 'var(--spc-view-success)' : 'var(--spc-view-danger)',
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    marginTop: '0.75rem'
                  }}>
                    {testFeedback.success ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                    <span role="status" style={{ overflowWrap:'anywhere', minWidth:0 }}>{testFeedback.message || testFeedback.error}</span>
                    {testingApiTxt && testFeedback.success && testFeedback.requestId?.startsWith('TXN_') && (
                      <a href={'https://apitxt.com/whatsapp/broadcast/report/' + encodeURIComponent(testFeedback.requestId)}
                        target="_blank" rel="noopener noreferrer">View delivery report</a>
                    )}
                  </div>
                )}
              </CRMCard>

              {/* ACTION BUTTON */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', paddingTop: '0.5rem' }}>
                {settingsPerms.edit ? (
                  <button className={crmStyles.button}
                    onClick={() => handleSaveSettings()}
                    disabled={loading}
                    style={{ 
                      padding: '0.75rem 1.75rem', 
                      background: 'var(--accent-color, #2563eb)', 
                      color: 'white', 
                      border: 'none', 
                      borderRadius: '6px', 
                      cursor: loading ? 'not-allowed' : 'pointer', 
                      display: 'flex', 
                      alignItems: 'center', 
                      gap: '0.5rem', 
                      fontWeight: 600,
                      fontSize: '0.9rem',
                      boxShadow: '0 2px 4px rgba(37, 99, 235, 0.2)'
                    }}
                  >
                    <Save size={18} /> {loading ? 'Saving Settings...' : `Save Configuration for ${activeClientName}`}
                  </button>
                ) : (
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>🔒 Read-only view. Contact administrator to update API keys.</span>
                )}
              </div>
              </>}
            </div>
          );
        })()}
        </div>
      )}

      {/* TEMPLATES TAB */}
      {activeTab === 'templates' && (
        <div>
          <CRMPageHeader icon={MessageSquare} title="Message Templates Library" description="Create and manage official WhatsApp templates mapped to your Client Main Office / Branches and selected BSP provider." actions={templatesPerms.add && (
            <button type="button" onClick={handleOpenCreateTemplate} className={`${crmStyles.button} ${crmStyles.primaryButton}`}><Plus size={16} /> Create New Template</button>
          )} />

          {/* SEARCH, FILTERS, PER PAGE & VIEW MODE TOOLBAR */}
          <CRMToolbar style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', flexWrap: 'wrap', gap: '0.5rem', padding: '12px 14px' }}>
            <div style={{ position: 'relative', flex: '1 1 190px', minWidth: '160px', maxWidth: '280px' }}>
              <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
              <input className={crmStyles.field}
                type="text"
                value={templateSearch}
                onChange={(e) => {
                  setTemplateSearch(e.target.value);
                  setTemplatePage(1);
                }}
                placeholder="Search templates, campaigns..."
                style={{
                  width: '100%',
                  height: '38px',
                  padding: '0 2rem 0 2.1rem',
                  fontSize: '0.82rem',
                  color: 'var(--text-primary)'
                }}
              />
              {templateSearch && (
                <button
                  type="button"
                  aria-label="Clear template search"
                  onClick={() => { setTemplateSearch(''); setTemplatePage(1); }}
                  style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '2px', display: 'inline-flex', alignItems: 'center' }}
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Filter by BSP */}
            <select aria-label="Filter templates by gateway" className={crmStyles.field}
              value={filterBsp}
              onChange={(e) => {
                setFilterBsp(e.target.value);
                setTemplatePage(1);
              }}
              style={{ height: '38px', padding: '0 0.65rem', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer', flexShrink: 0 }}
            >
              <option value="All">All BSP Gateways</option>
              {[...new Set(workspaces.flatMap(o => o.providers))].map(pId => (
                <option key={pId} value={pId}>{getBspDisplayName(pId)}</option>
              ))}
            </select>

            <WorkspaceFields filter loading={loading} offices={workspaces} value={filterBranch} onChange={code => {
              setFilterBranch(code || 'All');
              setTemplatePage(1);
              setFilterBsp('All');
              setSelectedTemplateIds([]);
            }} />

            {/* Filter by Category / Module */}
            <select aria-label="Filter templates by module category" className={crmStyles.field}
              value={filterCategory}
              onChange={(e) => {
                setFilterCategory(e.target.value);
                setTemplatePage(1);
              }}
              style={{ height: '38px', padding: '0 0.65rem', fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer', flexShrink: 0 }}
            >
              <option value="All">All Modules / Purposes</option>
              {WA_TEMPLATE_CATEGORIES.map(cat => (
                <option key={cat.id} value={cat.id}>
                  {cat.icon} {cat.label}
                </option>
              ))}
            </select>

            {/* RIGHT: PER PAGE & VIEW MODE TOGGLE */}
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0, marginLeft: 'auto' }}>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600, whiteSpace: 'nowrap' }}>Show:</span>
                <select aria-label="Templates per page" className={crmStyles.field}
                  value={templatePerPage}
                  onChange={(e) => {
                    const newLimit = parseInt(e.target.value, 10);
                    setTemplatePerPage(newLimit);
                    setTemplatePage(1);
                    try { localStorage.setItem('crm_wa_templates_per_page', String(newLimit)); } catch (_) {}
                  }}
                  style={{ height: '38px', padding: '0 0.6rem', fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', cursor: 'pointer' }}
                >
                  {templatePageSizes.map(size => <option key={size} value={size}>{size === 100000 ? 'All' : `${size} / page`}</option>)}
                </select>
              </div>

              <CRMViewToggle label="Template layout" value={templateViewMode} onChange={setTemplateViewMode} items={[{ id: 'grid', label: 'Grid', icon: LayoutGrid }, { id: 'table', label: 'Table', icon: List, title: 'Table Selection List View' }]} />
            </div>
          </CRMToolbar>

          {/* SELECTION ACTIONS BAR */}
          {selectedTemplateIds.length > 0 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.75rem',
              padding: '0.75rem 1rem',
              backgroundColor: 'rgba(37, 99, 235, 0.08)',
              border: '1.5px solid rgba(37, 99, 235, 0.35)',
              borderRadius: '8px',
              marginBottom: '1.25rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--accent-color, #2563eb)', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <CheckSquare size={16} />
                  {selectedTemplateIds.length} template(s) selected
                </span>

                <button className={crmStyles.button}
                  type="button"
                  onClick={handleSelectAllVisibleTemplates}
                  style={{
                    padding: '0.3rem 0.65rem',
                    borderRadius: '4px',
                    border: '1px solid rgba(37, 99, 235, 0.3)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--accent-color, #2563eb)',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  {paginatedTemplates.length > 0 && paginatedTemplates.every(t => selectedTemplateIds.includes(t.id)) ? 'Deselect Page' : `Select Page (${paginatedTemplates.length})`}
                </button>

                {filteredTemplates.length > paginatedTemplates.length && (
                  <button className={crmStyles.button}
                    type="button"
                    onClick={handleSelectAllFilteredTemplates}
                    style={{
                      padding: '0.3rem 0.65rem',
                      borderRadius: '4px',
                      border: '1px solid rgba(37, 99, 235, 0.3)',
                      backgroundColor: 'var(--bg-surface)',
                      color: 'var(--accent-color, #2563eb)',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    Select All {filteredTemplates.length} Matching
                  </button>
                )}

                <button className={crmStyles.button}
                  type="button"
                  onClick={() => setSelectedTemplateIds([])}
                  style={{
                    padding: '0.3rem 0.65rem',
                    borderRadius: '4px',
                    border: '1px solid var(--border-light)',
                    backgroundColor: 'var(--bg-surface)',
                    color: 'var(--text-secondary)',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer'
                  }}
                >
                  Clear Selection
                </button>
              </div>

              {templatesPerms.delete && (
                <button className={crmStyles.button}
                  type="button"
                  onClick={handleBulkDeleteTemplates}
                  disabled={deletingBulkTemplates}
                  style={{
                    padding: '0.45rem 0.85rem',
                    backgroundColor: 'var(--spc-view-danger-bg)',
                    color: 'var(--spc-view-danger)',
                    border: '1px solid rgba(239, 68, 68, 0.3)',
                    borderRadius: '6px',
                    fontSize: '0.82rem',
                    fontWeight: 700,
                    cursor: deletingBulkTemplates ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem'
                  }}
                >
                  <Trash2 size={14} />
                  {deletingBulkTemplates ? 'Deleting...' : `Delete Selected (${selectedTemplateIds.length})`}
                </button>
              )}
            </div>
          )}

          {/* CREATE / EDIT TEMPLATE MODAL POPUP DIALOG */}
          {showTemplateForm && (
            <div 
              style={{ 
                position: 'fixed', 
                top: 0, 
                left: 0, 
                right: 0, 
                bottom: 0, 
                backgroundColor: 'rgba(15, 23, 42, 0.65)', 
                backdropFilter: 'blur(3px)',
                zIndex: 99999, 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                padding: '1rem'
              }}
              onClick={() => setShowTemplateForm(false)}
            >
              <div 
                style={{ 
                  backgroundColor: 'var(--bg-surface)', 
                  borderRadius: '12px', 
                  width: '100%', 
                  maxWidth: '840px', 
                  maxHeight: '92vh',
                  boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                  border: '1px solid var(--border-light)',
                  display: 'flex',
                  flexDirection: 'column',
                  overflow: 'hidden'
                }}
                onClick={e => e.stopPropagation()}
              >
                {/* Modal Header */}
                <div style={{
                  padding: '1.15rem 1.5rem',
                  borderBottom: '1px solid var(--border-light)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  backgroundColor: 'var(--bg-primary)'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                    <div style={{
                      width: '36px',
                      height: '36px',
                      borderRadius: '8px',
                      backgroundColor: 'rgba(37, 99, 235, 0.12)',
                      color: 'var(--accent-color, #2563eb)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}>
                      {currentTemplate.id ? <Edit3 size={18} /> : <MessageSquare size={18} />}
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {currentTemplate.id ? `Edit WhatsApp Template: ${currentTemplate.template_name || ''}` : 'Create New WhatsApp Template'}
                      </h3>
                      <span style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                        Map template purpose, target recipient, office branch, and API campaign identifiers.
                      </span>
                    </div>
                  </div>
                  <button className={crmStyles.button}
                    type="button"
                    onClick={() => setShowTemplateForm(false)} 
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '0.25rem', borderRadius: '4px' }}
                    title="Close"
                  >
                    <X size={20} />
                  </button>
                </div>

                {/* Modal Scrollable Body */}
                <div style={{ padding: '1.5rem', flex: 1, overflowY: 'auto' }}>
                  <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1.25rem', marginBottom: '1.25rem' }}>
                    {/* 1. Target Module / Purpose */}
                    <div className="form-group">
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.45rem', color: 'var(--text-primary)' }}>
                        <span>🎯</span> Target Module / Purpose <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                      </label>
                      <select className={crmStyles.field}
                        value={selectedTemplateCategory} 
                        onChange={e => {
                          const newCat = e.target.value;
                          setSelectedTemplateCategory(newCat);
                          const recipients = getRecipientsForCategory(newCat);
                          const found = WA_TEMPLATE_CATEGORIES.find(c => c.id === newCat);
                          const defRec = (found && found.defaultRecipient) || recipients[0]?.id || 'lead_business';
                          setSelectedTemplateRecipient(defRec);
                        }} 
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontWeight: 600, fontSize: '0.85rem' }}
                      >
                        {WA_TEMPLATE_CATEGORIES.map(cat => (
                          <option key={cat.id} value={cat.id}>
                            {cat.icon} {cat.label}
                          </option>
                        ))}
                      </select>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem', display: 'block' }}>
                        Defines the CRM workflow and auto-maps parameter tokens (e.g. &#123;&#123;1&#125;&#125;, &#123;&#123;2&#125;&#125;).
                      </span>
                    </div>

                    {/* 2. Target Recipient */}
                    <div className="form-group">
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem', marginBottom: '0.45rem', color: 'var(--text-primary)' }}>
                        <span>👥</span> Target Recipient (Kiske Liye) <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                      </label>
                      <select className={crmStyles.field}
                        value={selectedTemplateRecipient} 
                        onChange={e => setSelectedTemplateRecipient(e.target.value)} 
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontWeight: 600, fontSize: '0.85rem' }}
                      >
                        {getRecipientsForCategory(selectedTemplateCategory).map(rec => (
                          <option key={rec.id} value={rec.id}>
                            {rec.icon} {rec.label}
                          </option>
                        ))}
                      </select>
                      <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.2rem', display: 'block' }}>
                        {getRecipientMeta(selectedTemplateRecipient, selectedTemplateCategory)?.desc || 'Who will receive this message (Waterfall cascade with smart fallbacks).'}
                      </span>
                    </div>

                    <div style={{ gridColumn: '1 / -1' }}>
                      <WorkspaceFields offices={workspaces} value={selectedTemplateBranch} lockTenant={!!currentTemplate.id}
                        onChange={code => {
                          setSelectedTemplateBranch(code);
                          setSelectedTemplateBsp(officeMap.get(code)?.preferred || '');
                        }} />
                    </div>
                    <div className="form-group">
                      <label style={{ fontWeight: 600, fontSize: '0.85rem' }}>Selected BSP Provider
                        <select className={crmStyles.field} value={selectedTemplateBsp}
                          onChange={e => setSelectedTemplateBsp(e.target.value)}
                          style={{ width: '100%', padding: '0.65rem', marginTop: 7 }}>
                          <option value="">{templateProviders.length ? 'Select gateway' : 'No assigned gateway'}</option>
                          {templateProviders.map(id => <option key={id} value={id}>{getBspDisplayName(id)}</option>)}
                        </select>
                      </label>
                    </div>

                    {/* 5. Template Name */}
                    <div className="form-group">
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.45rem', color: 'var(--text-primary)' }}>
                        Template Name (CRM Display) <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                      </label>
                      <input className={crmStyles.field}
                        type="text" 
                        value={currentTemplate.template_name} 
                        onChange={e => setCurrentTemplate({...currentTemplate, template_name: e.target.value})} 
                        placeholder="e.g. welcome_offer" 
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.85rem' }} 
                      />
                    </div>

                    {/* 6. Campaign / API ID */}
                    <div className="form-group">
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.45rem', color: 'var(--text-primary)' }}>
                        API Campaign ID / Name <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                      </label>
                      <input className={crmStyles.field}
                        type="text" 
                        value={currentTemplate.campaign_name} 
                        onChange={e => setCurrentTemplate({...currentTemplate, campaign_name: e.target.value})} 
                        placeholder="Exact template name in BSP" 
                        style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontFamily: 'monospace', fontSize: '0.85rem' }} 
                      />
                    </div>
                  </div>

                  <div className="form-group" style={{ marginBottom: '1.25rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.45rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>
                        Message Content Body <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                      </label>
                      <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                        Click tokens below to insert into message at cursor position
                      </span>
                    </div>

                    {/* Click-to-Insert Category Variables Toolbar */}
                    <div style={{
                      padding: '0.65rem 0.85rem',
                      backgroundColor: 'var(--th-bg)',
                      border: '1px solid var(--border-light)',
                      borderRadius: '6px 6px 0 0',
                      borderBottom: 'none'
                    }}>
                      <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '0.45rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                        <span>{getCategoryMeta(selectedTemplateCategory).icon}</span>
                        <span>Insert {getCategoryMeta(selectedTemplateCategory).label} Variables:</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                        {(WA_CATEGORY_VARIABLE_TAGS[selectedTemplateCategory] || WA_CATEGORY_VARIABLE_TAGS.leads).map(tag => (
                          <button
                            key={tag.num}
                            type="button"
                            onClick={() => handleInsertVariableToken(tag.token)}
                            style={{
                              padding: '0.28rem 0.6rem',
                              borderRadius: '5px',
                              border: '1px solid var(--border-light)',
                              backgroundColor: 'var(--bg-surface)',
                              color: 'var(--text-primary)',
                              fontSize: '0.76rem',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                              transition: 'all 0.15s ease'
                            }}
                            title={`Click to insert ${tag.token} (${tag.desc})`}
                          >
                            <span style={{ fontWeight: 800, color: 'var(--accent-color, #2563eb)' }}>{tag.token}</span>
                            <span style={{ fontWeight: 600 }}>{tag.name}</span>
                            <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>({tag.desc})</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <textarea
                      ref={messageBodyRef}
                      className={crmStyles.field}
                      value={currentTemplate.message_body} 
                      onChange={e => setCurrentTemplate({...currentTemplate, message_body: e.target.value})} 
                      placeholder={`Paste template message body here.\nExample: Hello {{1}}, your ${getCategoryMeta(selectedTemplateCategory).label} update for {{2}} is ready...`} 
                      style={{ width: '100%', padding: '0.75rem', borderRadius: '0 0 6px 6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', minHeight: '125px', fontSize: '0.85rem' }} 
                    />

                    {/* Auto-Detected Variables Preview Card */}
                    {detectedTemplateVariables.length > 0 && (
                      <div style={{
                        marginTop: '0.65rem',
                        padding: '0.65rem 0.85rem',
                        backgroundColor: 'rgba(37, 99, 235, 0.05)',
                        border: '1px solid rgba(37, 99, 235, 0.2)',
                        borderRadius: '6px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        flexWrap: 'wrap'
                      }}>
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent-color, #2563eb)', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                          <Zap size={14} /> Auto-Detected {detectedTemplateVariables.length} Variable{detectedTemplateVariables.length > 1 ? 's' : ''}:
                        </span>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                          {detectedTemplateVariables.map(v => (
                            <span key={v.num} style={{
                              fontSize: '0.75rem',
                              padding: '0.2rem 0.55rem',
                              borderRadius: '4px',
                              backgroundColor: 'var(--bg-surface)',
                              border: '1px solid rgba(37, 99, 235, 0.3)',
                              color: 'var(--text-primary)',
                              fontWeight: 600,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.3rem'
                            }}>
                              <span style={{ color: 'var(--accent-color, #2563eb)', fontWeight: 800 }}>{v.token}</span>
                              <span>{v.name}</span>
                              <span style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>({v.desc})</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="form-group" style={{ marginBottom: '0.5rem' }}>
                    <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.45rem', color: 'var(--text-primary)' }}>
                      Header Media Image Attachment (Optional)
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <label style={{ padding: '0.5rem 1rem', background: 'var(--th-hover-bg, #f1f5f9)', color: 'var(--text-primary)', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 500, border: '1px solid var(--border-light)' }}>
                        <Upload size={16} /> {uploadingImage ? 'Uploading...' : 'Upload Image File'}
                        <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleImageUpload} disabled={uploadingImage} />
                      </label>
                      
                      {currentTemplate.image_url && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.82rem', color: 'var(--spc-view-success)' }}>
                          <ImageIcon size={16} /> Image Attached
                          <img src={currentTemplate.image_url} alt="preview" style={{ height: '32px', width: '32px', objectFit: 'cover', borderRadius: '4px', marginLeft: '0.5rem', border: '1px solid #10b981' }} />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Modal Sticky Footer */}
                <div style={{
                  padding: '1rem 1.5rem',
                  borderTop: '1px solid var(--border-light)',
                  display: 'flex',
                  justifyContent: 'flex-end',
                  gap: '0.75rem',
                  backgroundColor: 'var(--bg-primary)'
                }}>
                  <button className={crmStyles.button}
                    type="button"
                    onClick={() => setShowTemplateForm(false)} 
                    style={{ padding: '0.6rem 1.3rem', background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-light)', borderRadius: '6px', cursor: 'pointer', fontWeight: 500, fontSize: '0.86rem' }}
                  >
                    Cancel
                  </button>
                  <button className={crmStyles.button}
                    type="button"
                    onClick={handleSaveTemplate} 
                    disabled={loading} 
                    style={{ padding: '0.6rem 1.6rem', background: 'var(--accent-color, #2563eb)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 600, fontSize: '0.86rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                  >
                    {loading ? 'Saving Template...' : (currentTemplate.id ? 'Update Template' : 'Save Template')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TEMPLATES DISPLAY (GRID VIEW OR TABLE LIST VIEW) */}
          {paginatedTemplates.length === 0 ? (
            <div className={crmStyles.empty} style={{ padding: '3.5rem 1rem', textAlign: 'center', color: 'var(--text-secondary)', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
              <div style={{ fontSize: '1.75rem', marginBottom: '0.5rem' }}>📄</div>
              <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.25rem' }}>
                {templateSearch.trim() || filterBsp !== 'All' || filterBranch !== 'All' || filterCategory !== 'All'
                  ? 'No templates match your filters or search.'
                  : 'No templates created yet.'}
              </div>
              <p style={{ margin: 0, fontSize: '0.85rem' }}>
                {templateSearch.trim() || filterBsp !== 'All' || filterBranch !== 'All' || filterCategory !== 'All'
                  ? 'Try clearing the search text or resetting the gateway/branch/module filters.'
                  : 'Click "Create New Template" above to start broadcasting.'}
              </p>
              {(templateSearch.trim() || filterBsp !== 'All' || filterBranch !== 'All' || filterCategory !== 'All') && (
                <button className={crmStyles.button}
                  type="button"
                  onClick={() => { setTemplateSearch(''); setFilterBsp('All'); resetTemplateOffice(); setFilterCategory('All'); }}
                  style={{ marginTop: '1rem', padding: '0.45rem 0.95rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer' }}
                >
                  Reset All Filters
                </button>
              )}
            </div>
          ) : templateViewMode === 'grid' ? (
            /* ======================================================== */
            /* VIEW MODE A: GRID CARDS VIEW                             */
            /* ======================================================== */
            <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1.25rem' }}>
              {paginatedTemplates.map(tpl => {
                const meta = parseTemplateMeta(tpl.company);
                const isSelected = selectedTemplateIds.includes(tpl.id);
                return (
                  <CRMCard className={`${crmStyles.interactiveCard} ${crmStyles.flushCard}`} data-selected={isSelected}
                    key={tpl.id} 
                    style={{ 
                      border: isSelected ? '1.5px solid var(--accent-color, #2563eb)' : '1px solid var(--border-light)', 
                      borderRadius: '10px', 
                      overflow: 'hidden', 
                      backgroundColor: isSelected ? 'rgba(37, 99, 235, 0.025)' : 'var(--bg-surface)', 
                      display: 'flex', 
                      flexDirection: 'column', 
                      boxShadow: isSelected ? '0 2px 8px rgba(37, 99, 235, 0.15)' : '0 1px 3px rgba(0,0,0,0.04)',
                      transition: 'all 0.15s ease',
                      position: 'relative'
                    }}
                  >
                    {/* TOP BAR WITH CHECKBOX & BADGES */}
                    <div style={{ 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'space-between', 
                      padding: '0.65rem 0.85rem', 
                      backgroundColor: isSelected ? 'rgba(37, 99, 235, 0.08)' : 'var(--th-bg)', 
                      borderBottom: '1px solid var(--border-light)' 
                    }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', userSelect: 'none', margin: 0 }}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => handleToggleSelectTemplate(tpl.id)}
                          style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                        />
                        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: isSelected ? 'var(--accent-color, #2563eb)' : 'var(--text-secondary)' }}>
                          {isSelected ? 'Selected' : 'Select'}
                        </span>
                      </label>

                      <span style={{ 
                        fontSize: '0.72rem', 
                        fontWeight: 700, 
                        padding: '0.15rem 0.45rem', 
                        borderRadius: '4px', 
                        backgroundColor: 'rgba(37, 99, 235, 0.1)', 
                        color: 'var(--spc-view-info)',
                        border: '1px solid rgba(37, 99, 235, 0.25)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.25rem'
                      }}>
                        <Zap size={11} /> {getBspDisplayName(meta.bsp)}
                      </span>
                    </div>

                    {tpl.image_url && (
                      <div style={{ height: '120px', width: '100%', overflow: 'hidden', backgroundColor: 'var(--th-bg)' }}>
                        <img src={tpl.image_url} alt="Template" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      </div>
                    )}

                    <div style={{ padding: '1.15rem', flex: 1, display: 'flex', flexDirection: 'column' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '0.45rem', gap: '0.5rem' }}>
                        <h4 style={{ margin: '0', fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                          {tpl.template_name}
                        </h4>
                      </div>

                      {/* CATEGORY & RECIPIENT BADGES */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginBottom: '0.45rem' }}>
                        {(() => {
                          const catMeta = getCategoryMeta(meta.category);
                          const recMeta = getRecipientMeta(meta.recipient, meta.category);
                          return (
                            <>
                              <span style={{ 
                                fontSize: '0.72rem', 
                                fontWeight: 700, 
                                padding: '0.18rem 0.5rem', 
                                borderRadius: '4px', 
                                backgroundColor: `${catMeta.color}18`, 
                                color: catMeta.color,
                                border: `1px solid ${catMeta.color}40`,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                <span>{catMeta.icon}</span> {catMeta.label}
                              </span>
                              <span style={{ 
                                fontSize: '0.72rem', 
                                fontWeight: 600, 
                                padding: '0.18rem 0.5rem', 
                                borderRadius: '4px', 
                                backgroundColor: 'var(--th-bg)', 
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border-light)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem'
                              }}>
                                <span>{recMeta.icon}</span> {recMeta.label}
                              </span>
                            </>
                          );
                        })()}
                      </div>

                      {/* BRANCH BADGE */}
                      <div style={{ marginBottom: '0.65rem' }}>
                        <span style={{ 
                          fontSize: '0.72rem', 
                          fontWeight: 600, 
                          padding: '0.18rem 0.5rem', 
                          borderRadius: '4px', 
                          backgroundColor: 'rgba(16, 185, 129, 0.1)', 
                          color: 'var(--spc-view-success)',
                          border: '1px solid rgba(16, 185, 129, 0.25)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.25rem'
                        }}>
                          <Building2 size={11} /> {officeLabel(tpl.workspaceCode)}
                        </span>
                      </div>

                      <p style={{ margin: '0 0 0.65rem 0', fontSize: '0.75rem', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                        API Campaign: <strong>{tpl.campaign_name}</strong>
                      </p>
                      
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', background: 'var(--bg-primary)', padding: '0.75rem', borderRadius: '6px', marginBottom: '1rem', flex: 1, whiteSpace: 'pre-wrap', maxHeight: '95px', overflowY: 'auto' }}>
                        {tpl.message_body.substring(0, 140)}{tpl.message_body.length > 140 ? '...' : ''}
                      </div>
                      
                      <div style={{ display: 'flex', gap: '0.5rem', marginTop: 'auto' }}>
                        {templatesPerms.edit && (
                          <button className={crmStyles.button}
                            onClick={() => handleOpenEditTemplate(tpl)} 
                            style={{ flex: 1, padding: '0.45rem', background: 'var(--th-bg)', color: 'var(--text-primary)', border: '1px solid var(--border-light)', borderRadius: '6px', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 600 }}
                          >
                            Edit
                          </button>
                        )}
                        {templatesPerms.delete && (
                          <button className={crmStyles.button}
                            onClick={() => handleDeleteTemplate(tpl.id)} 
                            style={{ padding: '0.45rem 0.75rem', background: 'var(--spc-view-danger-bg)', color: 'var(--spc-view-danger)', border: 'none', borderRadius: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                            title="Delete Template"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                  </CRMCard>
                );
              })}
            </div>
          ) : (
            /* ======================================================== */
            /* VIEW MODE B: INTERACTIVE TABLE / SELECTION LIST VIEW      */
            /* ======================================================== */
            <div ref={templateContainerRef} className={`${crmStyles.tableScroll} ${crmStyles.fittedTableScroll}`} style={{ overflowX: 'auto', border: '1px solid var(--border-light)', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', boxShadow: '0 1px 3px rgba(0,0,0,0.03)' }}>
              <table data-column-resize-managed="true" className={crmStyles.table} style={{ width: templateResize.getTotalTableWidth(), borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.85rem' , minWidth: templateResize.getTotalTableWidth()}}>
                  <colgroup>{Object.entries(templateResize.colWidths).map(([key, width]) => <col key={key} style={{ width }} />)}</colgroup>
                <thead>
                  <tr style={{ backgroundColor: 'var(--th-bg)', borderBottom: '1.5px solid var(--border-light)' }}>
                    {/* SELECT ALL COLUMN */}
                    <th scope="col" className={crmStyles.selectionColumn} style={{ width: templateResize.colWidths.select,  textAlign: 'center'  }}>
                      <input
                        type="checkbox"
                        checked={paginatedTemplates.length > 0 && paginatedTemplates.every(t => selectedTemplateIds.includes(t.id))}
                        onChange={handleSelectAllVisibleTemplates}
                        style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                        title="Select/Deselect visible templates"
                      />

                    <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="select" isResizing={templateResize.resizingCol === 'select'} onResizeStart={templateResize.handleResizeStart} onReset={templateResize.resetColWidth} /></span></th>

                    {/* TEMPLATE NAME */}
                    <th scope="col" style={{ width: templateResize.colWidths.name }}>
                      <span>Template Name</span>

                    <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="name" isResizing={templateResize.resizingCol === 'name'} onResizeStart={templateResize.handleResizeStart} onReset={templateResize.resetColWidth} /></span></th>

                    {/* BSP GATEWAY */}
                    <th scope="col" style={{ width: templateResize.colWidths.provider }}>
                      <span>BSP Gateway</span>

                    <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="provider" isResizing={templateResize.resizingCol === 'provider'} onResizeStart={templateResize.handleResizeStart} onReset={templateResize.resetColWidth} /></span></th>

                    {/* OFFICE / BRANCH */}
                    <th scope="col" style={{ width: templateResize.colWidths.branch }}>
                      <span>Branch / Office</span>

                    <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="branch" isResizing={templateResize.resizingCol === 'branch'} onResizeStart={templateResize.handleResizeStart} onReset={templateResize.resetColWidth} /></span></th>

                    {/* CAMPAIGN / API ID */}
                    <th scope="col" style={{ width: templateResize.colWidths.campaign }}>
                      <span>API Campaign ID</span>

                    <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="campaign" isResizing={templateResize.resizingCol === 'campaign'} onResizeStart={templateResize.handleResizeStart} onReset={templateResize.resetColWidth} /></span></th>

                    {/* MESSAGE PREVIEW */}
                    <th scope="col" style={{ width: templateResize.colWidths.preview }}>
                      <span>Message Preview</span>

                    <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="preview" isResizing={templateResize.resizingCol === 'preview'} onResizeStart={templateResize.handleResizeStart} onReset={templateResize.resetColWidth} /></span></th>

                    {/* ACTIONS */}
                    <th scope="col" className={crmStyles.actionsColumn} style={{ width: templateResize.colWidths.actions }}>
                      <span>Actions</span>

                    <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="actions" isResizing={templateResize.resizingCol === 'actions'} onResizeStart={templateResize.handleResizeStart} onReset={templateResize.resetColWidth} /></span></th>
                  </tr>
                </thead>
                <tbody>
                  {paginatedTemplates.map(tpl => {
                    const meta = parseTemplateMeta(tpl.company);
                    const isSelected = selectedTemplateIds.includes(tpl.id);
                    return (
                      <tr data-selected={isSelected}
                        key={tpl.id} 
                        style={{ 
                          borderBottom: '1px solid var(--border-light)',
                          backgroundColor: isSelected ? 'rgba(37, 99, 235, 0.05)' : 'transparent',
                          transition: 'background-color 0.15s ease'
                        }}
                      >
                        {/* SELECT CHECKBOX */}
                        <td className={crmStyles.selectionColumn} style={{ padding: '0.75rem', textAlign: 'center' }}>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectTemplate(tpl.id)}
                            style={{ width: '16px', height: '16px', cursor: 'pointer' }}
                          />
                        </td>

                        {/* NAME */}
                        <td style={{ padding: '0.75rem', fontWeight: 700, color: 'var(--text-primary)', wordBreak: 'break-word' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.35rem' }}>
                            {tpl.image_url && (
                              <img src={tpl.image_url} alt="img" style={{ width: '28px', height: '28px', objectFit: 'cover', borderRadius: '4px', border: '1px solid var(--border-light)' }} />
                            )}
                            <span>{tpl.template_name}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                            {(() => {
                              const catMeta = getCategoryMeta(meta.category);
                              const recMeta = getRecipientMeta(meta.recipient, meta.category);
                              return (
                                <>
                                  <span style={{
                                    fontSize: '0.68rem',
                                    fontWeight: 700,
                                    padding: '0.12rem 0.4rem',
                                    borderRadius: '3px',
                                    backgroundColor: `${catMeta.color}18`,
                                    color: catMeta.color,
                                    border: `1px solid ${catMeta.color}40`,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem'
                                  }}>
                                    <span>{catMeta.icon}</span> {catMeta.label}
                                  </span>
                                  <span style={{
                                    fontSize: '0.68rem',
                                    fontWeight: 600,
                                    padding: '0.12rem 0.4rem',
                                    borderRadius: '3px',
                                    backgroundColor: 'var(--th-bg)',
                                    color: 'var(--text-secondary)',
                                    border: '1px solid var(--border-light)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '0.25rem'
                                  }}>
                                    <span>{recMeta.icon}</span> {recMeta.label}
                                  </span>
                                </>
                              );
                            })()}
                          </div>
                        </td>

                        {/* BSP */}
                        <td style={{ padding: '0.75rem' }}>
                          <span style={{ 
                            fontSize: '0.72rem', 
                            fontWeight: 700, 
                            padding: '0.15rem 0.45rem', 
                            borderRadius: '4px', 
                            backgroundColor: 'rgba(37, 99, 235, 0.1)', 
                            color: 'var(--spc-view-info)',
                            border: '1px solid rgba(37, 99, 235, 0.25)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.25rem',
                            whiteSpace: 'nowrap'
                          }}>
                            <Zap size={11} /> {getBspDisplayName(meta.bsp)}
                          </span>
                        </td>

                        {/* BRANCH */}
                        <td style={{ padding: '0.75rem', overflow: 'hidden' }}>
                          <span style={{ 
                            fontSize: '0.72rem', 
                            fontWeight: 600, 
                            padding: '0.2rem 0.5rem', 
                            borderRadius: '4px', 
                            backgroundColor: 'rgba(16, 185, 129, 0.1)', 
                            color: 'var(--spc-view-success)',
                            border: '1px solid rgba(16, 185, 129, 0.25)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            lineHeight: 1.35,
                            wordBreak: 'break-word',
                            maxWidth: '100%'
                          }} title={officeLabel(tpl.workspaceCode)}>
                            <Building2 size={12} style={{ flexShrink: 0 }} /> 
                            <span>{officeLabel(tpl.workspaceCode)}</span>
                          </span>
                        </td>

                        {/* CAMPAIGN */}
                        <td style={{ padding: '0.75rem', fontFamily: 'monospace', fontSize: '0.78rem', color: 'var(--text-secondary)', overflow: 'hidden', wordBreak: 'break-all' }}>
                          {tpl.campaign_name}
                        </td>

                        {/* PREVIEW */}
                        <td style={{ padding: '0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary)', maxWidth: '300px' }}>
                          <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={tpl.message_body}>
                            {tpl.message_body}
                          </div>
                        </td>

                        {/* ACTIONS */}
                        <td className={crmStyles.actionsColumn} style={{ padding: '0.75rem' }}>
                          <div className={crmStyles.rowActions}>
                            {templatesPerms.edit && (
                              <button className={crmStyles.button}
                                type="button"
                                onClick={() => handleOpenEditTemplate(tpl)}
                                style={{ padding: '0.28rem 0.55rem', borderRadius: '4px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                              >
                                Edit
                              </button>
                            )}
                            {templatesPerms.delete && (
                              <button className={crmStyles.button}
                                type="button"
                                onClick={() => handleDeleteTemplate(tpl.id)}
                                style={{ padding: '0.28rem 0.45rem', borderRadius: '4px', border: 'none', backgroundColor: 'var(--spc-view-danger-bg)', color: 'var(--spc-view-danger)', fontSize: '0.75rem', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                                title="Delete Template"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* PAGINATION NAVIGATION BAR */}
          {filteredTemplates.length > 0 && (
            <StandardTablePagination className={crmStyles.pagination}
              currentPage={templatePage}
              totalRecords={filteredTemplates.length}
              pageSize={templatePerPage === 'All' ? 100000 : Number(templatePerPage)}
              onPageChange={setTemplatePage}
              onPageSizeChange={(newSize) => {
                setTemplatePerPage(newSize);
                setTemplatePage(1);
              }}
              style={{ marginTop: '1.5rem', borderRadius: '8px' }}
            />
          )}
        </div>
      )}

      {/* BROADCAST CAMPAIGNS TAB */}
      {activeTab === 'campaigns' && (
        <WhatsappCampaignStudio
          tenantId={tenantId}
          tenantBranches={tenantBranches}
          templates={templates}
          onNavigateToLogs={() => {
            if (visibleTabs.some(t => t.id === 'sent_logs')) {
              handleTabChange('sent_logs');
            }
          }}
        />
      )}

      {/* AUTOMATIONS TAB */}
      {activeTab === 'automations' && (
        <div>
          <CRMPageHeader icon={Repeat} title="Stage-Based Automation Rules" description="Map your templates to CRM module stages and triggers to send automated WhatsApp workflows." actions={automationsPerms.add && (
            <button type="button" onClick={handleOpenCreateAuto} className={`${crmStyles.button} ${crmStyles.primaryButton}`}><Plus size={16} /> Add New Rule</button>
          )} />

          {showAutoForm && (() => {
            const activeCatMeta = getCategoryMeta(autoModule);
            const moduleRecipientOpts = getRecipientsForCategory(autoModule);
            const moduleStageOpts = WA_AUTOMATION_MODULE_STAGES[autoModule] || [];
            const modalTemplates = templates.filter(tpl => {
              return withinWorkspace(tpl, currentAuto.workspaceCode, officeMap) &&
                (showAllCategoryTemplates || parseTemplateMeta(tpl.company).category === autoModule);
            });
            const selectedTemplateObj = modalTemplates.find(t => t.id === currentAuto.template_id) || null;
            const selectedTplMeta = selectedTemplateObj ? parseTemplateMeta(selectedTemplateObj.company) : null;
            const selectedTplCatMeta = selectedTplMeta ? getCategoryMeta(selectedTplMeta.category) : null;
            const selectedTplRecMeta = selectedTplMeta ? getRecipientMeta(selectedTplMeta.recipient, selectedTplMeta.category) : null;
            return (
            <div 
              style={{ 
                position: 'fixed', 
                top: 0, 
                left: 0, 
                right: 0, 
                bottom: 0, 
                backgroundColor: 'rgba(15, 23, 42, 0.65)', 
                backdropFilter: 'blur(3px)',
                zIndex: 99999, 
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center',
                padding: '1rem'
              }}
              onClick={() => setShowAutoForm(false)}
            >
              <div 
                style={{ 
                  backgroundColor: 'var(--bg-surface)', 
                  borderRadius: '12px', 
                  width: '100%', 
                  maxWidth: '720px', 
                  maxHeight: '92vh',
                  overflowY: 'auto', 
                  boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
                  border: '1px solid var(--border-light)'
                }}
                onClick={e => e.stopPropagation()}
              >
                {/* Header */}
                <div style={{ padding: '1.15rem 1.5rem', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-primary)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{ width: '34px', height: '34px', borderRadius: '8px', backgroundColor: 'var(--accent-subtle, rgba(37,99,235,0.1))', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-color)' }}>
                      <Zap size={18} />
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 600 }}>{currentAuto.id ? 'Edit' : 'New'} Automation Rule</h3>
                      <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        {currentAuto.id ? 'Update CRM module, trigger stage, recipient priority, and template' : 'Configure multi-module CRM stage automation synced with Message Templates Library'}
                      </p>
                    </div>
                  </div>
                  <button className={crmStyles.button}
                    onClick={() => setShowAutoForm(false)}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', padding: '0.35rem', borderRadius: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    title="Close"
                  >
                    <X size={18} />
                  </button>
                </div>

                {/* Form Body */}
                <div style={{ padding: '1.35rem 1.5rem' }}>
                  {/* Step 1: CRM Module / Category Selector */}
                  <div style={{ marginBottom: '1.25rem' }}>
                    <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
                      <span>1. Target CRM Module / Category</span>
                      <span style={{ fontSize: '0.74rem', fontWeight: 500, color: activeCatMeta.color }}>
                        Active: {activeCatMeta.icon} {activeCatMeta.label}
                      </span>
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                      {WA_TEMPLATE_CATEGORIES.map(cat => {
                        const isCatActive = autoModule === cat.id;
                        return (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => handleSelectAutoModule(cat.id)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              padding: '0.4rem 0.7rem',
                              borderRadius: '8px',
                              fontSize: '0.78rem',
                              fontWeight: isCatActive ? 700 : 500,
                              cursor: 'pointer',
                              border: isCatActive ? `1.5px solid ${cat.color}` : '1px solid var(--border-light)',
                              backgroundColor: isCatActive ? `${cat.color}18` : 'var(--bg-primary)',
                              color: isCatActive ? cat.color : 'var(--text-primary)',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <span>{cat.icon}</span>
                            <span>{cat.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.1rem', marginBottom: '1.25rem' }}>
                    <div style={{ gridColumn: '1 / -1' }}>
                      <WorkspaceFields offices={workspaces} rule lockTenant={!!currentAuto.id} value={currentAuto.workspaceCode}
                        onChange={workspaceCode => setCurrentAuto(prev => ({ ...prev, workspaceCode, template_id: '' }))} />
                    </div>

                    <div className="form-group">
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.4rem' }}>Status</label>
                      <select className={crmStyles.field}
                        value={currentAuto.is_active ? 'active' : 'inactive'} 
                        onChange={e => setCurrentAuto({...currentAuto, is_active: e.target.value === 'active'})}
                        style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: currentAuto.is_active ? 'var(--spc-view-success)' : 'var(--spc-view-danger)', fontWeight: 600 }}
                      >
                        <option value="active">Active (Sending)</option>
                        <option value="inactive">Paused (Inactive)</option>
                      </select>
                    </div>

                    <div className="form-group" style={{ gridColumn: 'span 2' }}>
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.4rem' }}>
                        {activeCatMeta.icon} If {activeCatMeta.label} reaches Stage / Trigger Event:
                      </label>
                      {autoModule === 'leads' ? (
                        <select className={crmStyles.field} value={autoRawStage} onChange={e => handleSelectAutoRawStage(e.target.value)} style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
                          <option value="">Select Lead Stage</option>
                          {autoRawStage && !stages.some(st => st.substages?.some((sub, j) => {
                            const stageNum = stages.indexOf(st) + 1;
                            const cleanStageName = st.name.replace(/^\d+\s*-\s*/, '');
                            const subNum = String(j + 1).padStart(2, '0');
                            const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
                            const val = sub.startsWith(prefix) ? sub : `${prefix}${sub.includes('>') ? sub.split('>').pop() : sub}`;
                            return val === autoRawStage;
                          })) && (
                            <option value={autoRawStage}>{autoRawStage}</option>
                          )}
                          {stages.map((stageObj, i) => {
                            const stageNum = i + 1;
                            const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
                            return (
                              <optgroup key={`wa-stage-${i}`} label={stageObj.name}>
                                {stageObj.substages.map((sub, j) => {
                                  const subNum = String(j + 1).padStart(2, '0');
                                  const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
                                  const val = sub.startsWith(prefix) ? sub : `${prefix}${sub.includes('>') ? sub.split('>').pop() : sub}`;
                                  return <option key={val} value={val}>{val}</option>;
                                })}
                              </optgroup>
                            );
                          })}
                        </select>
                      ) : (
                        <select className={crmStyles.field} value={autoRawStage} onChange={e => handleSelectAutoRawStage(e.target.value)} style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
                          <option value="">Select {activeCatMeta.label} Stage / Event</option>
                          {autoRawStage && !moduleStageOpts.includes(autoRawStage) && (
                            <option value={autoRawStage}>{autoRawStage}</option>
                          )}
                          {moduleStageOpts.map(st => (
                            <option key={st} value={st}>{st}</option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="form-group" style={{ gridColumn: 'span 2' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                        <label style={{ fontSize: '0.85rem', fontWeight: 600, margin: 0 }}>
                          Send this Template: <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)' }}>({modalTemplates.length} matching)</span>
                        </label>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: 'var(--text-secondary)', cursor: 'pointer', userSelect: 'none' }}>
                          <input
                            type="checkbox"
                            checked={showAllCategoryTemplates}
                            onChange={e => setShowAllCategoryTemplates(e.target.checked)}
                            style={{ cursor: 'pointer' }}
                          />
                          <span>Show templates from all 10 categories</span>
                        </label>
                      </div>
                      <select className={crmStyles.field}
                        value={selectedTemplateObj?.id || ''}
                        onChange={e => handleSelectAutoTemplate(e.target.value)}
                        style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        <option value="">-- Select Template --</option>
                        {modalTemplates.map(tpl => {
                          const meta = parseTemplateMeta(tpl.company);
                          const cMeta = getCategoryMeta(meta.category);
                          return (
                            <option key={tpl.id} value={tpl.id}>
                              {cMeta.icon} {tpl.template_name} [{cMeta.label} • {meta.bsp.toUpperCase()} • {officeLabel(tpl.workspaceCode)}]
                            </option>
                          );
                        })}
                      </select>

                      {selectedTemplateObj && (
                        <div style={{ marginTop: '0.65rem', padding: '0.75rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.45rem', marginBottom: selectedTemplateObj.message_body ? '0.5rem' : 0 }}>
                            {selectedTplCatMeta && (
                              <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '0.18rem 0.5rem', borderRadius: '999px', backgroundColor: `${selectedTplCatMeta.color}18`, color: selectedTplCatMeta.color }}>
                                {selectedTplCatMeta.icon} {selectedTplCatMeta.label}
                              </span>
                            )}
                            {selectedTplRecMeta && (
                              <span style={{ fontSize: '0.72rem', fontWeight: 600, padding: '0.18rem 0.5rem', borderRadius: '999px', backgroundColor: 'rgba(100,116,139,0.12)', color: 'var(--text-primary)' }}>
                                {selectedTplRecMeta.icon} {selectedTplRecMeta.label}
                              </span>
                            )}
                            {selectedTplMeta && (
                              <span style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                                {selectedTplMeta.bsp.toUpperCase()} • {officeLabel(selectedTemplateObj.workspaceCode)}
                              </span>
                            )}
                          </div>
                          {selectedTemplateObj.message_body ? (
                            <div style={{ fontSize: '0.78rem', lineHeight: 1.45, color: 'var(--text-primary)', whiteSpace: 'pre-wrap', padding: '0.55rem 0.7rem', borderRadius: '6px', backgroundColor: 'var(--bg-surface)', borderLeft: '3px solid #10b981' }}>
                              {renderAutomationPreviewBody(selectedTemplateObj.message_body, autoModule)}
                            </div>
                          ) : (
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                              Template body preview not stored locally — campaign/template ID: {selectedTemplateObj.campaign_name || selectedTemplateObj.template_name}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="form-group">
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.4rem' }}>Target Recipient Priority:</label>
                      <select className={crmStyles.field}
                        value={autoRecipient}
                        onChange={e => handleSelectAutoRecipient(e.target.value)}
                        style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        {moduleRecipientOpts.map(rec => (
                          <option key={rec.id} value={rec.id}>
                            {rec.icon} {rec.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="form-group">
                      <label style={{ fontSize: '0.85rem', fontWeight: 600, display: 'block', marginBottom: '0.4rem' }}>Frequency:</label>
                      <select className={crmStyles.field}
                        value={currentAuto.frequency} 
                        onChange={e => setCurrentAuto({...currentAuto, frequency: e.target.value})}
                        style={{ width: '100%', padding: '0.6rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}
                      >
                        <option value="Once">Send Once (On Entry)</option>
                        <option value="Daily">Daily (Every 24 Hours)</option>
                        <option value="Weekly">Weekly (Every 7 Days)</option>
                        <option value="Monthly">Monthly (Every 30 Days)</option>
                        <option value="Quarterly">Quarterly (Every 90 Days)</option>
                      </select>
                    </div>
                  </div>

                  {/* Footer Actions */}
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '1.25rem' }}>
                    <button className={crmStyles.button}
                      type="button"
                      onClick={() => setShowAutoForm(false)} 
                      style={{ padding: '0.6rem 1.25rem', background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-light)', borderRadius: '6px', cursor: 'pointer', fontWeight: 500 }}
                    >
                      Cancel
                    </button>
                    <button className={crmStyles.button}
                      type="button"
                      onClick={handleSaveAutomation} 
                      disabled={savingAuto} 
                      style={{ padding: '0.6rem 1.5rem', background: 'var(--accent-color)', color: 'white', border: 'none', borderRadius: '6px', cursor: savingAuto ? 'not-allowed' : 'pointer', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '0.5rem' }}
                    >
                      {savingAuto ? 'Saving...' : (currentAuto.id ? 'Update Rule' : 'Save Rule')}
                    </button>
                  </div>
                </div>
              </div>
            </div>
            );
          })()}

          {/* Bulk Selection Action Bar */}
          {selectedAutoIds.length > 0 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.75rem 1.25rem',
              backgroundColor: 'var(--accent-subtle, rgba(37,99,235,0.08))',
              border: '1px solid var(--accent-color, #2563eb)',
              borderRadius: '8px',
              marginBottom: '1rem',
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', fontWeight: 600, fontSize: '0.9rem' }}>
                <span style={{ 
                  backgroundColor: 'var(--accent-color, #2563eb)', 
                  color: 'white', 
                  borderRadius: '50%', 
                  width: '22px', 
                  height: '22px', 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'center', 
                  fontSize: '0.75rem' 
                }}>
                  {selectedAutoIds.length}
                </span>
                <span>rule{selectedAutoIds.length > 1 ? 's' : ''} selected</span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <button className={crmStyles.button}
                  type="button"
                  onClick={() => handleBulkToggleAutoStatus(false)}
                  disabled={updatingBulkAuto}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.45rem 0.9rem',
                    backgroundColor: 'var(--spc-view-danger-bg)',
                    color: 'var(--spc-view-danger)',
                    border: '1px solid var(--spc-view-danger-border)',
                    borderRadius: '6px',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: updatingBulkAuto ? 'not-allowed' : 'pointer'
                  }}
                  title="Pause all selected rules"
                >
                  <PauseCircle size={16} /> {updatingBulkAuto ? 'Updating...' : `Pause Selected (${selectedAutoIds.length})`}
                </button>

                <button className={crmStyles.button}
                  type="button"
                  onClick={() => handleBulkToggleAutoStatus(true)}
                  disabled={updatingBulkAuto}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem',
                    padding: '0.45rem 0.9rem',
                    backgroundColor: 'var(--spc-view-success-bg)',
                    color: 'var(--spc-view-success)',
                    border: '1px solid var(--spc-view-success-border)',
                    borderRadius: '6px',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: updatingBulkAuto ? 'not-allowed' : 'pointer'
                  }}
                  title="Activate all selected rules"
                >
                  <PlayCircle size={16} /> {updatingBulkAuto ? 'Updating...' : `Activate Selected (${selectedAutoIds.length})`}
                </button>

                <button className={crmStyles.button}
                  type="button"
                  onClick={() => setSelectedAutoIds([])}
                  style={{
                    padding: '0.45rem 0.75rem',
                    backgroundColor: 'transparent',
                    color: 'var(--text-secondary)',
                    border: '1px solid var(--border-light)',
                    borderRadius: '6px',
                    fontSize: '0.85rem',
                    cursor: 'pointer'
                  }}
                >
                  Clear Selection
                </button>
              </div>
            </div>
          )}

          {/* Filter & Search Toolbar */}
          <CRMToolbar style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '0.65rem', padding: '12px 14px' }}>
            {/* Row 1: Search & View Controls */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.55rem' }}>
              <div style={{ position: 'relative', minWidth: '200px', flex: '1 1 260px', maxWidth: '420px' }}>
                <Search size={15} style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)', pointerEvents: 'none' }} />
                <input className={crmStyles.field}
                  type="text"
                  value={autoSearch}
                  onChange={(e) => {
                    setAutoSearch(e.target.value);
                    setAutoPage(1);
                  }}
                  placeholder="Search by stage, template, or company..."
                  style={{
                    width: '100%',
                    height: '38px',
                    padding: '0 2rem 0 2.1rem',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem'
                  }}
                />
                {autoSearch && (
                  <button
                    type="button"
                    aria-label="Clear rule search"
                    onClick={() => { setAutoSearch(''); setAutoPage(1); }}
                    style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '2px', display: 'inline-flex', alignItems: 'center' }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.55rem', flexWrap: 'wrap', flexShrink: 0, marginLeft: 'auto' }}>
                <CRMViewToggle label="Automation layout" value={autoTableView} onChange={setAutoTableView} items={[{ id: 'table', label: 'Table', icon: List }, { id: 'tiles', label: 'Tiles', icon: LayoutGrid }]} />
                <span style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  height: '38px',
                  padding: '0 0.7rem',
                  borderRadius: '9px',
                  border: '1px solid var(--border-light)',
                  backgroundColor: 'var(--bg-primary)',
                  fontSize: '0.78rem',
                  color: 'var(--text-secondary)',
                  fontWeight: 600,
                  whiteSpace: 'nowrap'
                }}>
                  {filteredAutomations.length} of {automations.length} rules
                </span>
              </div>
            </div>

            {/* Row 2: Filter Dropdowns */}
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', paddingTop: '0.65rem', borderTop: '1px solid var(--border-light)' }}>
              {/* Module / Category Filter */}
              <select aria-label="Filter automation module" className={crmStyles.field}
                value={autoModuleFilter}
                onChange={(e) => {
                  setAutoModuleFilter(e.target.value);
                  setAutoPage(1);
                }}
                style={{
                  height: '38px',
                  padding: '0 0.65rem',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <option value="ALL">All Modules (10)</option>
                {WA_TEMPLATE_CATEGORIES.map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.icon} {cat.label}</option>
                ))}
              </select>

              <WorkspaceFields filter loading={loading} offices={workspaces} value={autoCompanyFilter} onChange={code => {
                setAutoCompanyFilter(code || 'ALL');
                setAutoPage(1);
                setSelectedAutoIds([]);
              }} />

              {/* Status Filter */}
              <select aria-label="Filter automation status" className={crmStyles.field}
                value={autoStatusFilter}
                onChange={(e) => {
                  setAutoStatusFilter(e.target.value);
                  setAutoPage(1);
                }}
                style={{
                  height: '38px',
                  padding: '0 0.65rem',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">🟢 Active Only</option>
                <option value="PAUSED">⚪ Paused Only</option>
              </select>

              {/* Frequency Filter */}
              <select aria-label="Filter automation frequency" className={crmStyles.field}
                value={autoFrequencyFilter}
                onChange={(e) => {
                  setAutoFrequencyFilter(e.target.value);
                  setAutoPage(1);
                }}
                style={{
                  height: '38px',
                  padding: '0 0.65rem',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <option value="ALL">All Frequencies</option>
                <option value="Once">Once</option>
                <option value="Daily">Daily</option>
                <option value="Weekly">Weekly</option>
                <option value="Monthly">Monthly</option>
                <option value="Quarterly">Quarterly</option>
              </select>

              {/* Clear Filters Button */}
              {(autoSearch || autoModuleFilter !== 'ALL' || autoCompanyFilter !== 'ALL' || autoStatusFilter !== 'ALL' || autoFrequencyFilter !== 'ALL') && (
                <button className={crmStyles.button}
                  type="button"
                  onClick={() => {
                    setAutoSearch('');
                    setAutoModuleFilter('ALL');
                    resetRuleOffice();
                    setAutoStatusFilter('ALL');
                    setAutoFrequencyFilter('ALL');
                    setAutoPage(1);
                  }}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    height: '38px',
                    padding: '0 0.75rem',
                    border: '1px dashed var(--border-light)',
                    backgroundColor: 'transparent',
                    color: 'var(--text-secondary)',
                    fontSize: '0.8rem',
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0
                  }}
                  title="Reset all filters"
                >
                  <RotateCcw size={13} /> Reset
                </button>
              )}
            </div>
          </CRMToolbar>

          <div ref={automationContainerRef} className={autoTableView === 'tiles' ? crmStyles.tiles : `${crmStyles.tableScroll} ${crmStyles.fittedTableScroll}`} style={{ overflow: 'auto', maxHeight: 'calc(100vh - 310px)', minHeight: '380px', borderRadius: '8px 8px 0 0', border: '1px solid var(--border-light)', borderBottom: 'none' }}>
            <MobileTableView id="WhatsappOfficial-1" view={autoTableView} hideToggle={true}><table data-column-resize-managed="true" className={crmStyles.table} style={{ width: automationResize.getTotalTableWidth(), borderCollapse: 'collapse', textAlign: 'left', backgroundColor: 'var(--bg-surface)' , minWidth: automationResize.getTotalTableWidth()}}>
                  <colgroup>{Object.entries(automationResize.colWidths).map(([key, width]) => <col key={key} style={{ width }} />)}</colgroup>
              <thead style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface)' }}>
                <tr style={{ borderBottom: '1px solid var(--border-light)' }}>
                  <th scope="col" className={crmStyles.selectionColumn} style={{ width: automationResize.colWidths.select,  textAlign: 'center'  }}>
                    <input 
                      type="checkbox"
                      checked={paginatedAutomations.length > 0 && paginatedAutomations.every(a => selectedAutoIds.includes(a.id))}
                      onChange={handleSelectAllAutomations}
                      style={{ cursor: 'pointer', width: '16px', height: '16px' }}
                      title="Select / Deselect Visible Rules"
                    />
                  <span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="select" isResizing={automationResize.resizingCol === 'select'} onResizeStart={automationResize.handleResizeStart} onReset={automationResize.resetColWidth} /></span></th>
                  <th scope="col" style={{ width: automationResize.colWidths.company }}>Company<span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="company" isResizing={automationResize.resizingCol === 'company'} onResizeStart={automationResize.handleResizeStart} onReset={automationResize.resetColWidth} /></span></th>
                  <th scope="col" style={{ width: automationResize.colWidths.stage }}>Target Stage<span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="stage" isResizing={automationResize.resizingCol === 'stage'} onResizeStart={automationResize.handleResizeStart} onReset={automationResize.resetColWidth} /></span></th>
                  <th scope="col" style={{ width: automationResize.colWidths.template }}>Template Assigned<span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="template" isResizing={automationResize.resizingCol === 'template'} onResizeStart={automationResize.handleResizeStart} onReset={automationResize.resetColWidth} /></span></th>
                  <th scope="col" style={{ width: automationResize.colWidths.frequency }}>Frequency<span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="frequency" isResizing={automationResize.resizingCol === 'frequency'} onResizeStart={automationResize.handleResizeStart} onReset={automationResize.resetColWidth} /></span></th>
                  <th scope="col" style={{ width: automationResize.colWidths.status }}>Status<span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="status" isResizing={automationResize.resizingCol === 'status'} onResizeStart={automationResize.handleResizeStart} onReset={automationResize.resetColWidth} /></span></th>
                  <th scope="col" className={crmStyles.actionsColumn} style={{ width: automationResize.colWidths.actions }}>Actions<span style={{ position: 'absolute', right: 4, top: 0, width: 12, height: '100%' }}><ColumnResizer colKey="actions" isResizing={automationResize.resizingCol === 'actions'} onResizeStart={automationResize.handleResizeStart} onReset={automationResize.resetColWidth} /></span></th>
                </tr>
              </thead>
              <tbody>
                {filteredAutomations.length === 0 ? (
                  <tr>
                    <td colSpan="7" style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }}>
                        <Filter size={26} style={{ opacity: 0.35 }} />
                        <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>
                          {automations.length === 0 ? 'No automation rules defined yet.' : 'No automation rules match your filters or search.'}
                        </div>
                        {(autoSearch || autoModuleFilter !== 'ALL' || autoCompanyFilter !== 'ALL' || autoStatusFilter !== 'ALL' || autoFrequencyFilter !== 'ALL') && (
                          <button className={crmStyles.button}
                            type="button"
                            onClick={() => {
                              setAutoSearch('');
                              setAutoModuleFilter('ALL');
                              resetRuleOffice();
                              setAutoStatusFilter('ALL');
                              setAutoFrequencyFilter('ALL');
                              setAutoPage(1);
                            }}
                            style={{
                              marginTop: '0.35rem',
                              padding: '0.35rem 0.85rem',
                              borderRadius: '6px',
                              border: '1px solid var(--border-light)',
                              background: 'var(--bg-surface)',
                              color: 'var(--text-primary)',
                              fontSize: '0.8rem',
                              cursor: 'pointer'
                            }}
                          >
                            Reset Filters
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  paginatedAutomations.map(auto => {
                    const isSelected = selectedAutoIds.includes(auto.id);
                    return (
                      <tr data-selected={isSelected}
                        key={auto.id} 
                        style={{ 
                          borderBottom: '1px solid var(--border-light)',
                          backgroundColor: isSelected ? 'var(--accent-subtle, rgba(37,99,235,0.06))' : 'transparent'
                        }}
                      >
                        <td className={crmStyles.selectionColumn} style={{ padding: '1rem', textAlign: 'center' }}>
                          <input 
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => handleToggleSelectAuto(auto.id)}
                            style={{ cursor: 'pointer', width: '16px', height: '16px' }}
                          />
                        </td>
                        <td style={{ padding: '1rem' }}>
                          <CRMStatusBadge>{officeLabel(auto.workspaceCode)}</CRMStatusBadge>
                        </td>
                        <td style={{ padding: '1rem' }}>
                          {(() => {
                            const parsedStage = parseAutomationStage(auto.stage_name);
                            const catMeta = getCategoryMeta(parsedStage.moduleId);
                            const recMeta = getRecipientMeta(parsedStage.recipientId, parsedStage.moduleId);
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.12rem 0.45rem', borderRadius: '999px', backgroundColor: `${catMeta.color}18`, color: catMeta.color }}>
                                    {catMeta.icon} {catMeta.label}
                                  </span>
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                                    {recMeta.icon} {recMeta.label.split('(')[0].trim()}
                                  </span>
                                </div>
                                <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{parsedStage.stageLabel}</div>
                              </div>
                            );
                          })()}
                        </td>
                        <td style={{ padding: '1rem' }}>
                          {auto.whatsapp_templates?.template_name ? (() => {
                            const tplMeta = auto.whatsapp_templates?.company ? parseTemplateMeta(auto.whatsapp_templates.company) : null;
                            const tplCat = tplMeta ? getCategoryMeta(tplMeta.category) : null;
                            return (
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
                                <span style={{ fontWeight: 500 }}>{auto.whatsapp_templates.template_name}</span>
                                {tplMeta && tplCat && (
                                  <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                                    {tplCat.icon} {tplCat.label} • {tplMeta.bsp.toUpperCase()}
                                  </span>
                                )}
                              </div>
                            );
                          })() : <span style={{color: 'var(--spc-view-danger)'}}>Missing Template</span>}
                        </td>
                        <td style={{ padding: '1rem' }}>
                          <CRMStatusBadge tone="info">{auto.frequency}</CRMStatusBadge>
                        </td>
                        <td style={{ padding: '1rem' }}>
                          {automationsPerms.edit ? (
                            <button type="button" className={crmStyles.badgeButton} onClick={() => handleQuickToggleAutoStatus(auto)} title={auto.is_active ? 'Click to Pause this rule' : 'Click to Activate this rule'}>
                              <CRMStatusBadge tone={auto.is_active ? 'success' : 'neutral'}>{auto.is_active ? 'Active' : 'Paused'}</CRMStatusBadge>
                            </button>
                          ) : <CRMStatusBadge tone={auto.is_active ? 'success' : 'neutral'}>{auto.is_active ? 'Active' : 'Paused'}</CRMStatusBadge>}
                        </td>
                        <td className={crmStyles.actionsColumn} style={{ padding: '1rem' }}>
                          <div className={crmStyles.rowActions}>
                          {automationsPerms.edit && (
                            <button className={crmStyles.button} onClick={() => handleOpenEditAuto(auto)} style={{ padding: '0.4rem', background: 'transparent', color: 'var(--spc-view-muted)', border: 'none', cursor: 'pointer' }}>Edit</button>
                          )}
                          {automationsPerms.delete && (
                            <button className={crmStyles.button} onClick={() => handleDeleteAutomation(auto.id)} style={{ padding: '0.4rem', background: 'transparent', color: 'var(--spc-view-danger)', border: 'none', cursor: 'pointer' }}>Delete</button>
                          )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table></MobileTableView>
          </div>

          {/* Unified Standard Bottom Page Navigation */}
          <StandardTablePagination className={crmStyles.pagination}
            currentPage={autoPage}
            totalRecords={filteredAutomations.length}
            pageSize={autoPageSize}
            onPageChange={setAutoPage}
            onPageSizeChange={setAutoPageSize}
            style={{ borderRadius: '0 0 8px 8px', border: '1px solid var(--border-light)' }}
          />

        </div>
      )}

      {/* ======================================================== */}
      {/* CUSTOM BSP MODAL / FORM DIALOG                          */}
      {/* ======================================================== */}
      {showCustomBspModal && (
        <div 
          style={{ 
            position: 'fixed', 
            top: 0, 
            left: 0, 
            right: 0, 
            bottom: 0, 
            backgroundColor: 'rgba(15, 23, 42, 0.65)', 
            backdropFilter: 'blur(3px)',
            zIndex: 99999, 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'center',
            padding: '1rem'
          }}
          onClick={() => setShowCustomBspModal(false)}
        >
          <div 
            style={{ 
              backgroundColor: 'var(--bg-surface)', 
              borderRadius: '12px', 
              width: '100%', 
              maxWidth: '680px', 
              maxHeight: '90vh',
              overflowY: 'auto', 
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              border: '1px solid var(--border-light)'
            }}
            onClick={e => e.stopPropagation()}
          >
            {/* Header */}
            <div style={{ padding: '1.25rem 1.5rem', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-primary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <div style={{ width: '34px', height: '34px', borderRadius: '8px', backgroundColor: 'rgba(139, 92, 246, 0.15)', color: 'var(--spc-view-violet)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Globe size={18} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                    {customBspForm.id ? `Edit & Upgrade BSP Gateway: ${customBspForm.name}` : 'Add New Custom WhatsApp BSP Gateway'}
                  </h3>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    {customBspForm.id 
                      ? 'Modify endpoint URL, HTTP method, authentication headers, or JSON payload format when provider updates.' 
                      : 'Self-serve webhook/API integration for Gupshup, Twilio, DoubleTick, Gallabox, etc.'}
                  </span>
                </div>
              </div>
              <button className={crmStyles.button}
                type="button"
                onClick={() => setShowCustomBspModal(false)} 
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '0.25rem', borderRadius: '4px' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Body */}
            <div style={{ padding: '1.5rem' }}>
              
              {/* Presets Bar */}
              <div style={{ marginBottom: '1.25rem', padding: '0.75rem', backgroundColor: 'var(--bg-primary)', borderRadius: '8px', border: '1px solid var(--border-light)' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--text-secondary)', display: 'block', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
                  Quick Fill Preset Templates:
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  {[
                    {
                      label: 'API TXT',
                      name: 'API TXT',
                      url: 'https://apitxt.com/api/sendWA',
                      method: 'POST',
                      authType: 'ApiTxt',
                      headerName: '',
                      payload: '{}'
                    },
                    {
                      label: 'Gupshup Enterprise',
                      name: 'Gupshup',
                      url: 'https://api.gupshup.io/wa/api/v1/msg',
                      method: 'POST',
                      authType: 'HeaderKey',
                      headerName: 'apikey',
                      payload: '{\n  "channel": "whatsapp",\n  "source": "917834811114",\n  "destination": "{{PHONE}}",\n  "message": "{\\"type\\":\\"text\\",\\"text\\":\\"{{MESSAGE}}\\"}"\n}'
                    },
                    {
                      label: 'Twilio WhatsApp',
                      name: 'Twilio',
                      url: 'https://api.twilio.com/2010-04-01/Accounts/{ACCOUNT_SID}/Messages.json',
                      method: 'POST',
                      authType: 'Basic',
                      headerName: 'Authorization',
                      payload: '{\n  "To": "whatsapp:+{{PHONE}}",\n  "From": "whatsapp:+14155238886",\n  "Body": "{{MESSAGE}}"\n}'
                    },
                    {
                      label: 'DoubleTick / Gallabox',
                      name: 'DoubleTick',
                      url: 'https://public-api.doubletick.io/v1/whatsapp/message/template',
                      method: 'POST',
                      authType: 'HeaderKey',
                      headerName: 'key',
                      payload: '{\n  "to": "+{{PHONE}}",\n  "template": {\n    "name": "{{TEMPLATE_NAME}}",\n    "components": [\n      {\n        "type": "body",\n        "parameters": [\n          { "type": "text", "text": "{{NAME}}" }\n        ]\n      }\n    ]\n  }\n}'
                    },
                    {
                      label: 'Generic JSON Webhook',
                      name: 'Custom BSP',
                      url: 'https://api.yourprovider.com/v1/messages',
                      method: 'POST',
                      authType: 'Bearer',
                      headerName: 'Authorization',
                      payload: '{\n  "to": "{{PHONE}}",\n  "template_name": "{{TEMPLATE_NAME}}",\n  "customer_name": "{{NAME}}",\n  "message": "{{MESSAGE}}",\n  "media_url": "{{IMAGE_URL}}"\n}'
                    }
                  ].map(preset => (
                    <button className={crmStyles.button}
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        const apiTxt = preset.authType === 'ApiTxt';
                        if (customBspForm.id && apiTxt !== (customBspForm.auth_type === 'ApiTxt')) {
                          notify('Add a separate gateway to switch providers.');
                          return;
                        }
                        setCustomBspForm(prev => ({
                          ...prev,
                          name: apiTxt || prev.auth_type === 'ApiTxt' ? preset.name : prev.name || preset.name,
                          endpoint_url: apiTxt || prev.auth_type === 'ApiTxt' ? preset.url : prev.endpoint_url || preset.url,
                          auth_token: apiTxt ? '' : prev.auth_token,
                          method: preset.method,
                          auth_type: preset.authType,
                          auth_header_name: preset.headerName,
                          payload_format: preset.payload
                        }));
                      }}
                      style={{
                        padding: '0.3rem 0.65rem',
                        borderRadius: '4px',
                        border: '1px solid var(--border-light)',
                        backgroundColor: 'var(--bg-surface)',
                        fontSize: '0.75rem',
                        fontWeight: 600,
                        cursor: 'pointer',
                        color: 'var(--text-primary)'
                      }}
                    >
                      ⚡ {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Form Grid */}
              <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                    BSP Display Name <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                  </label>
                  <input className={crmStyles.field}
                    type="text"
                    value={customBspForm.name}
                    onChange={e => setCustomBspForm({ ...customBspForm, name: e.target.value })}
                    placeholder="e.g. Gupshup, Twilio, DoubleTick"
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.85rem' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                    HTTP Method
                  </label>
                  <select className={crmStyles.field}
                    value={customBspForm.method}
                    disabled={customBspForm.auth_type === 'ApiTxt'}
                    onChange={e => setCustomBspForm({ ...customBspForm, method: e.target.value })}
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.85rem', fontWeight: 600 }}
                  >
                    <option value="POST">POST (Standard for message dispatch)</option>
                    <option value="PUT">PUT</option>
                  </select>
                </div>
              </div>

              {/* Endpoint URL */}
              <div style={{ marginBottom: '1rem' }}>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                  API Endpoint URL <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                </label>
                <input className={crmStyles.field}
                  type="text"
                  value={customBspForm.endpoint_url}
                  readOnly={customBspForm.auth_type === 'ApiTxt'}
                  onChange={e => setCustomBspForm({ ...customBspForm, endpoint_url: e.target.value })}
                  placeholder="https://api.yourprovider.com/v1/messages"
                  style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontFamily: 'monospace', fontSize: '0.82rem' }}
                />
              </div>

              {/* Auth Settings */}
              <div className={crmStyles.formGrid} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                    Authentication Type
                  </label>
                  <select className={crmStyles.field}
                    value={customBspForm.auth_type}
                    disabled={customBspForm.auth_type === 'ApiTxt'}
                    onChange={e => setCustomBspForm({ ...customBspForm, auth_type: e.target.value })}
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.85rem' }}
                  >
                    {customBspForm.auth_type === 'ApiTxt' && <option value="ApiTxt">JSON Body Authentication (API TXT)</option>}
                    <option value="Bearer">Bearer Token (Authorization: Bearer ...)</option>
                    <option value="HeaderKey">Custom Header Key (e.g. apikey / x-api-key)</option>
                    <option value="Basic">Basic Auth (Authorization: Basic ...)</option>
                    <option value="None">None / Included in Endpoint URL</option>
                  </select>
                </div>

                {customBspForm.auth_type === 'HeaderKey' && (
                  <div>
                    <label style={{ fontSize: '0.82rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                      Auth Header Name <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                    </label>
                    <input className={crmStyles.field}
                      type="text"
                      value={customBspForm.auth_header_name}
                      onChange={e => setCustomBspForm({ ...customBspForm, auth_header_name: e.target.value })}
                      placeholder="e.g. apikey, x-api-key, key"
                      style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontFamily: 'monospace', fontSize: '0.85rem' }}
                    />
                  </div>
                )}
              </div>

              {customBspForm.auth_type !== 'None' && customBspForm.auth_type !== 'ApiTxt' && (
                <div style={{ marginBottom: '1rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                    <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                      API Token / Secret Key <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                    </label>
                    <button className={crmStyles.button}
                      type="button" 
                      onClick={() => setShowCustomToken(!showCustomToken)} 
                      style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.75rem' }}
                    >
                      {showCustomToken ? <EyeOff size={13} /> : <Eye size={13} />} {showCustomToken ? 'Hide' : 'Show'}
                    </button>
                  </div>
                  <input className={crmStyles.field}
                    type={showCustomToken ? 'text' : 'password'}
                    value={customBspForm.auth_token}
                    onChange={e => setCustomBspForm({ ...customBspForm, auth_token: e.target.value })}
                    placeholder="Enter API token or Secret Key"
                    style={{ width: '100%', padding: '0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontFamily: 'monospace', fontSize: '0.82rem' }}
                  />
                </div>
              )}

              {/* Payload Template Format */}
              {customBspForm.auth_type === 'ApiTxt' ? (
                <p style={{ marginBottom: '1.25rem' }}>The server builds each message from the selected template. Assign this gateway in Client Allocation Matrix, then save the project and key in API Credentials &amp; Setup for the selected workspace.</p>
              ) : <div style={{ marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                    Dynamic JSON Payload Format <span style={{ color: 'var(--spc-view-danger)' }}>*</span>
                  </label>
                  <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                    {['{{PHONE}}', '{{NAME}}', '{{TEMPLATE_NAME}}', '{{MESSAGE}}', '{{IMAGE_URL}}'].map(tag => (
                      <span
                        key={tag}
                        style={{
                          padding: '0.15rem 0.45rem',
                          borderRadius: '4px',
                          border: '1px solid var(--border-light)',
                          backgroundColor: 'var(--bg-primary)',
                          fontSize: '0.72rem',
                          fontFamily: 'monospace',
                          color: 'var(--spc-view-info)'
                        }}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </div>
                <textarea className={crmStyles.field}
                  value={customBspForm.payload_format}
                  onChange={e => setCustomBspForm({ ...customBspForm, payload_format: e.target.value })}
                  rows={7}
                  placeholder="Enter JSON payload template..."
                  style={{ width: '100%', padding: '0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontFamily: 'monospace', fontSize: '0.8rem', lineHeight: '1.4' }}
                />
                <span style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.25rem', display: 'block' }}>
                  Variables <code>{'{{PHONE}}'}</code>, <code>{'{{NAME}}'}</code>, <code>{'{{TEMPLATE_NAME}}'}</code>, <code>{'{{MESSAGE}}'}</code>, <code>{'{{IMAGE_URL}}'}</code> will be safely substituted when sending messages.
                </span>
              </div>}

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '1rem' }}>
                <button className={crmStyles.button}
                  type="button"
                  onClick={() => setShowCustomBspModal(false)}
                  style={{ padding: '0.6rem 1.25rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'transparent', color: 'var(--text-secondary)', cursor: 'pointer', fontWeight: 500, fontSize: '0.85rem' }}
                >
                  Cancel
                </button>
                <button className={crmStyles.button}
                  type="button"
                  onClick={handleSaveCustomBsp}
                  disabled={loading}
                  style={{
                    padding: '0.6rem 1.6rem',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: 'var(--accent-color, #2563eb)',
                    color: 'white',
                    cursor: loading ? 'not-allowed' : 'pointer',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.5rem',
                    boxShadow: '0 2px 4px rgba(37, 99, 235, 0.2)'
                  }}
                >
                  <Save size={16} /> {loading ? 'Saving...' : 'Save & Activate BSP Gateway'}
                </button>
              </div>

            </div>
          </div>
        </div>
      )}

    </CRMTabPanel>
    </CRMPage>
    </div>
  );
}
