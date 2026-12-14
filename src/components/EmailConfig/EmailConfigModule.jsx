'use client';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { 
  Mail, Save, Plus, Trash2, Edit3, Send, CheckCircle2, AlertCircle, 
  RefreshCw, Shield, Key, Eye, EyeOff, Server, Play, Clock, 
  Sparkles, Briefcase, Database, Tag, Copy, Check, ChevronRight, X,
  LayoutGrid, List, ChevronLeft, ChevronsLeft, ChevronsRight, CheckSquare, Square,
  Search, Star, Building2, Smartphone, Monitor, MousePointer, Activity, MapPin, Sliders,
  Repeat, Zap, Filter, Megaphone, Calendar
} from 'lucide-react';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { CRMTabs } from '@/components/common/CRMDesignSystem';
import EmailCampaignStudio from '@/components/EmailConfig/EmailCampaignStudio';
import EmailDailyDigestPanel from '@/components/EmailConfig/EmailDailyDigestPanel';
import { 
  getEmailConfig, 
  saveEmailConfig, 
  saveEmailTemplate, 
  deleteEmailTemplate,
  deleteBulkEmailTemplates,
  duplicateEmailTemplate,
  seedPreBuiltTemplates,
  saveSmtpAccount,
  deleteSmtpAccount,
  setDefaultSmtpAccount,
  saveEmailAutomation, 
  deleteEmailAutomation, 
  sendTestEmail
} from '@/app/actions/emailConfig';
import { compileEmailTemplateHtml, DESIGN_PRESETS } from '@/utils/emailTemplateCompiler';
import EmailDragDropBuilder, { DEFAULT_DRAG_DROP_BLOCKS } from '@/components/EmailConfig/EmailDragDropBuilder';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getAllTenantsWithSubscriptions, updateTenantSmtpLimit } from '@/app/actions/saasSubscription';
import { PREBUILT_EMAIL_TEMPLATES } from '@/config/crmPreBuiltTemplates';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';

const ALL_EMAIL_CONFIG_TABS = [
  { id: 'smtp', label: '⚙️ SMTP Server Settings' },
  { id: 'templates', label: '📝 Email Templates' },
  { id: 'automations', label: '⚡ Stage Automations' },
  { id: 'daily_digest', label: '📅 Daily Work Digest' },
  { id: 'campaigns', label: '📢 Broadcast Campaigns' },
  { id: 'test', label: '🚀 Live Email Test' },
  { id: 'logs', label: '📜 Sent History' }
];

const EMAIL_MODULE_CATEGORIES = [
  { id: 'leads', label: 'Lead Management', icon: '🎯', defaultRecipient: 'lead_business_email', color: '#10b981' },
  { id: 'party', label: 'Party Master', icon: '🏢', defaultRecipient: 'party_business_email', color: '#0284c7' },
  { id: 'end_customers', label: 'End Customer Master', icon: '🚜', defaultRecipient: 'end_customer_p1', color: '#16a34a' },
  { id: 'orders', label: 'Order to Delivery Pipeline', icon: '🚚', defaultRecipient: 'order_party_email', color: '#3b82f6' },
  { id: 'complaints', label: 'Complaint Management', icon: '⚠️', defaultRecipient: 'complaint_end_customer', color: '#ef4444' },
  { id: 'delegation', label: 'Delegation Tasks', icon: '📋', defaultRecipient: 'assignee_employee', color: '#8b5cf6' },
  { id: 'attendance', label: 'Smart Attendance & Punch', icon: '⏱️', defaultRecipient: 'employee', color: '#f59e0b' },
  { id: 'leaves', label: 'Leaves & Regularization', icon: '🏖️', defaultRecipient: 'employee', color: '#06b6d4' },
  { id: 'recruitment', label: 'Recruitment Hub', icon: '🧑‍💼', defaultRecipient: 'candidate', color: '#ec4899' },
  { id: 'compliance_assets', label: 'Compliance & Assets', icon: '🛡️', defaultRecipient: 'compliance_owner', color: '#0f766e' },
  { id: 'general', label: 'General & Broadcast', icon: '📢', defaultRecipient: 'party_business_email', color: '#64748b' },
];

const EMAIL_MODULE_RECIPIENT_OPTIONS = {
  leads: [
    { id: 'lead_business_email', label: 'Official Business Email (1st Priority, fallback CP1)', icon: '🏢' },
    { id: 'lead_cp1_email', label: 'Contact Person 1 - CP1 Email (2nd Priority)', icon: '👤' },
    { id: 'lead_cp2_email', label: 'Contact Person 2 - CP2 Email (3rd Priority)', icon: '👥' },
    { id: 'lead_cp3_email', label: 'Contact Person 3 - CP3 Email (4th Priority)', icon: '👥' },
    { id: 'lead_all_emails', label: 'All Available Lead Emails (Multi-Send)', icon: '📢' },
  ],
  party: [
    { id: 'party_business_email', label: 'Party Official Email (1st Priority, fallback CP1)', icon: '🏢' },
    { id: 'party_cp1_email', label: 'Party Primary Contact CP1 Email', icon: '👤' },
    { id: 'party_all_emails', label: 'All Party Emails (Multi-Send)', icon: '📢' },
  ],
  end_customers: [
    { id: 'end_customer_p1', label: 'End Customer Primary Email 1', icon: '🚜' },
    { id: 'end_customer_p2', label: 'End Customer Alternate Email', icon: '📧' },
    { id: 'end_customer_all', label: 'Both Primary & Alternate Emails', icon: '📢' },
  ],
  orders: [
    { id: 'order_party_email', label: 'Party Business Email (Order Billing/Dispatch)', icon: '🏢' },
    { id: 'order_party_cp1', label: 'Order Desk Primary Contact Email', icon: '👤' },
    { id: 'order_party_all', label: 'All Order Party Contacts', icon: '📢' },
  ],
  complaints: [
    { id: 'complaint_end_customer', label: 'End Customer Primary Email', icon: '🚜' },
    { id: 'complaint_party_email', label: 'Linked Party / Dealer Email', icon: '🏢' },
    { id: 'complaint_all_concerned', label: 'All Concerned (Customer + Dealer)', icon: '📢' },
  ],
  delegation: [
    { id: 'assignee_employee', label: 'Task Assignee Official Email', icon: '🧑‍💼' },
    { id: 'delegator_hod', label: 'Delegator / HOD Email', icon: '👔' },
  ],
  attendance: [
    { id: 'employee', label: 'Employee Official Email', icon: '🧑‍💼' },
    { id: 'hod', label: 'HOD / Reporting Manager Email', icon: '👔' },
  ],
  leaves: [
    { id: 'employee', label: 'Applicant Staff Email', icon: '🧑‍💼' },
    { id: 'hod', label: 'Approving Manager / HOD Email', icon: '👔' },
  ],
  recruitment: [
    { id: 'candidate', label: 'Job Candidate Email', icon: '🎓' },
    { id: 'recruiter_hr', label: 'HR / Recruiter Email', icon: '🧑‍💼' },
  ],
  compliance_assets: [
    { id: 'compliance_owner', label: 'Responsible Owner Official Email', icon: '🛡️' },
    { id: 'escalation_manager', label: 'Escalation Manager / Admin Email', icon: '👔' },
    { id: 'asset_employee', label: 'Assigned Employee (Asset Holder) Email', icon: '💻' },
    { id: 'compliance_all', label: 'All Concerned (Owner + Escalation / Holder)', icon: '📢' },
  ],
  general: [
    { id: 'party_business_email', label: 'Party Business Email', icon: '🏢' },
    { id: 'end_customer_p1', label: 'End Customer Email', icon: '🚜' },
    { id: 'employee', label: 'Internal Team Email', icon: '🧑‍💼' },
    { id: 'general_all', label: 'All Entities Broadcast', icon: '📢' },
  ],
};

const EMAIL_AUTOMATION_MODULE_STAGES = {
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
    'S00 - Requirements Received',
    'S01 - JDs Prepared & Posted',
    'S02 - Resume Filtered',
    'S03 - Interview Executed',
    'S04 - Test Result Updated',
    'S07 - Shortlisted',
    'S08 - LOI Released',
    'S09 - Joined',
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

function getEmailCategoryMeta(catId) {
  return EMAIL_MODULE_CATEGORIES.find(c => c.id === catId) || EMAIL_MODULE_CATEGORIES[0];
}

function getEmailRecipientsForCategory(catId) {
  return EMAIL_MODULE_RECIPIENT_OPTIONS[catId] || EMAIL_MODULE_RECIPIENT_OPTIONS.leads;
}

function getEmailRecipientMeta(recId, catId = null) {
  if (catId && EMAIL_MODULE_RECIPIENT_OPTIONS[catId]) {
    const found = EMAIL_MODULE_RECIPIENT_OPTIONS[catId].find(r => r.id === recId);
    if (found) return found;
  }
  for (const key of Object.keys(EMAIL_MODULE_RECIPIENT_OPTIONS)) {
    const found = EMAIL_MODULE_RECIPIENT_OPTIONS[key].find(r => r.id === recId);
    if (found) return found;
  }
  return { id: recId || 'default', label: recId || 'Default Contact', icon: '📧' };
}

function parseEmailAutomationStage(rawStageName, pipelineFallback = null) {
  const raw = String(rawStageName || '').trim();
  const match = raw.match(/^\[([A-Z_]+)(?:\|([a-z0-9_]+))?\]\s*(.*)$/i);
  if (match) {
    const candidateMod = String(match[1] || '').toLowerCase();
    const catMeta = EMAIL_MODULE_CATEGORIES.find(c => c.id === candidateMod);
    if (catMeta) {
      return {
        moduleId: catMeta.id,
        recipientId: match[2] ? match[2].toLowerCase() : catMeta.defaultRecipient,
        stageLabel: (match[3] || '').trim(),
      };
    }
  }
  const fallbackMod = pipelineFallback === 'recruiter' ? 'recruitment' : 'leads';
  return {
    moduleId: fallbackMod,
    recipientId: getEmailCategoryMeta(fallbackMod).defaultRecipient,
    stageLabel: raw,
  };
}

function encodeEmailAutomationStage(moduleId, recipientId, rawStage) {
  const cleanStage = parseEmailAutomationStage(rawStage).stageLabel || String(rawStage || '').trim();
  if (!cleanStage) return '';
  const mod = moduleId || 'leads';
  const defaultRec = getEmailCategoryMeta(mod).defaultRecipient;
  const rec = recipientId || defaultRec;
  if (mod === 'leads' && rec === defaultRec) {
    return cleanStage;
  }
  return `[${mod.toUpperCase()}|${rec}] ${cleanStage}`;
}

function mapTemplateToEmailModuleId(tpl) {
  if (!tpl) return 'leads';
  const pipe = String(tpl.target_pipeline || '').toLowerCase();
  const cat = String(tpl.category || '').toLowerCase();
  if (pipe === 'recruiter' || cat.includes('hr') || cat.includes('recruit')) return 'recruitment';
  if (cat.includes('party') || cat.includes('dealer')) return 'party';
  if (cat.includes('order')) return 'orders';
  if (cat.includes('complaint') || cat.includes('support')) return 'complaints';
  if (cat.includes('end customer') || cat.includes('service')) return 'end_customers';
  if (cat.includes('attendance')) return 'attendance';
  if (cat.includes('leave')) return 'leaves';
  if (cat.includes('delegation')) return 'delegation';
  if (cat.includes('general') || cat.includes('newsletter') || cat.includes('promo')) return 'general';
  return 'leads';
}

const SMTP_PRESETS = [
  {
    name: 'Gmail / Google Workspace',
    icon: '🔴',
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    tip: 'Use your Google account email and an App Password (generated in Google Account Security).'
  },
  {
    name: 'Microsoft 365 / Outlook',
    icon: '🔵',
    host: 'smtp.office365.com',
    port: 587,
    secure: false,
    tip: 'Use your Microsoft 365 corporate email and App Password.'
  },
  {
    name: 'Amazon SES',
    icon: '🟠',
    host: 'email-smtp.us-east-1.amazonaws.com',
    port: 587,
    secure: false,
    tip: 'Use your AWS SES SMTP credentials.'
  },
  {
    name: 'SendGrid',
    icon: '🔷',
    host: 'smtp.sendgrid.net',
    port: 587,
    secure: false,
    tip: 'Username is "apikey" and password is your SendGrid API key.'
  },
  {
    name: 'Brevo (Sendinblue)',
    icon: '🟢',
    host: 'smtp-relay.brevo.com',
    port: 587,
    secure: false,
    tip: 'Use your Brevo SMTP login credentials.'
  },
  {
    name: 'Hostinger / Custom Domain',
    icon: '🟣',
    host: 'smtp.hostinger.com',
    port: 465,
    secure: true,
    tip: 'Use your domain email address (e.g. info@yourdomain.com) and mailbox password.'
  }
];

const SALES_STAGES = [
  '01 - New Stage',
  '02 - Contact Stage',
  '03 - Qualification Stage',
  '04 - Follow Up Stage',
  '05 - Sales Process Stage',
  '06 - Conversion Stage',
  '07 - Final Stage'
];

const DEFAULT_STAGES = [
  { name: '01 - New Stage', substages: ['New Lead', 'Assigned', 'Contact Pending'] },
  { name: '02 - Contact Stage', substages: ['Contacted', 'Wrong Number', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '03 - Qualification Stage', substages: ['Interested', 'Qualified', 'Unqualified', 'Need Identified', 'Budget Confirmed', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '04 - Follow Up Stage', substages: ['Catalog Shared', 'Follow Up Required', 'Next Follow Up Set', 'Follow Up Done', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '05 - Sales Process Stage', substages: ['Visit Require Sales Person', 'Before Visit Conference Call Pending', 'Before Visit Conference Call Done', 'Visit Confirmation Date', 'Task Assigned in TrackWick', 'Meeting Pending', 'Meeting Done', 'Negotiation Pending', 'Negotiation Done', 'Client Documentation Pending', 'Client Documentation Done', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '06 - Conversion Stage', substages: ['Token Amount Pending', 'Token Amount Deposited', 'Client Details Pending', 'Client Details Received', 'Billing 1st Quotation Pending', 'Billing 1st Quotation Sent', 'Quotation Revision Required', 'Quotation Approved by Client', 'Billing 1st Advance Payment Pending', 'Billing 1st Advance Paid', 'Payment Verification Pending', 'Payment Verified', 'Order Confirmed', 'Stock Availability Check', 'Stock Not Available', 'Production Planning Required', 'Delivery Date Confirmed', 'Final Billing 1st Pending', 'Final Billing 1st Done', 'Ready for Dispatch', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '07 - Final Stage', substages: ['Converted - Out for Delivery', 'Converted - Order Received', 'Converted - Final Feedback From Client', 'Won', 'Lost After Quotation', 'Lost Due to Price Issue', 'Lost Due to Payment Issue', 'Lost Due to Stock Issue', 'Hold - Client Side', 'Hold - Company Side', 'Duplicate Lead', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '08 - Transfer to Party', substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred'] }
];

const RECRUITER_STAGES = [
  { id: 'S00', label: 'S00 - Requirements Received' },
  { id: 'S01', label: 'S01 - JDs Prepared & Posted' },
  { id: 'S02', label: 'S02 - Resume Filtered' },
  { id: 'S03', label: 'S03 - Interview Executed' },
  { id: 'S04', label: 'S04 - Test Result Updated' },
  { id: 'S05', label: 'S05 - ED Approval Pending' },
  { id: 'S06', label: 'S06 - Salary Negotiating' },
  { id: 'S07', label: 'S07 - Shortlisted' },
  { id: 'S08', label: 'S08 - LOI Released' },
  { id: 'S09', label: 'S09 - Joined' }
];

export default function EmailConfigModule({ 
  moduleAccess = {}, 
  userRole = '', 
  userCompany = '', 
  isMasterAdmin = false,
  tenantId = null,
  initialTab = null,
  onSubTabChange = null
}) {
  const visibleTabs = useMemo(() => {
    return filterVisibleSubTabs(moduleAccess, userRole, 'email_config', ALL_EMAIL_CONFIG_TABS);
  }, [moduleAccess, userRole]);

  const [activeTab, setActiveTabState] = useState(() => {
    const isAllowed = (t) => visibleTabs.some(vt => vt.id === t);
    // 1. Initial tab from props
    if (initialTab && isAllowed(initialTab)) {
      return initialTab;
    }
    // 2. URL query param or path
    if (typeof window !== 'undefined') {
      const urlParams = new URLSearchParams(window.location.search);
      const qTab = (urlParams.get('tab') || urlParams.get('subtab') || '').toLowerCase();
      if (isAllowed(qTab)) {
        return qTab;
      }
      const pathParts = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase().split('/');
      if (pathParts[0]?.startsWith('email') && pathParts[1] && isAllowed(pathParts[1])) {
        return pathParts[1];
      }
    }
    return visibleTabs[0]?.id || 'smtp';
  });

  // Sync state if initialTab prop changes externally
  useEffect(() => {
    if (initialTab && visibleTabs.some(t => t.id === initialTab)) {
      if (initialTab !== activeTab) setActiveTabState(initialTab);
    } else if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      const fallback = visibleTabs[0]?.id || 'smtp';
      setActiveTabState(fallback);
      if (onSubTabChange) onSubTabChange(fallback);
    }
  }, [initialTab, visibleTabs, activeTab, onSubTabChange]);

  // Sync browser back/forward buttons
  useEffect(() => {
    const handlePopState = () => {
      if (typeof window === 'undefined') return;
      const urlParams = new URLSearchParams(window.location.search);
      const qTab = (urlParams.get('tab') || urlParams.get('subtab') || '').toLowerCase();
      if (visibleTabs.some(vt => vt.id === qTab)) {
        setActiveTabState(qTab);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [visibleTabs]);

  const setActiveTab = useCallback((tabId) => {
    if (!visibleTabs.some(t => t.id === tabId)) return;
    setActiveTabState(tabId);
    if (typeof onSubTabChange === 'function') {
      onSubTabChange(tabId);
    } else if (typeof window !== 'undefined') {
      const currentUrl = new URL(window.location.href);
      currentUrl.searchParams.set('tab', tabId);
      window.history.pushState(null, '', currentUrl.pathname + currentUrl.search);
    }
  }, [onSubTabChange, visibleTabs]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  // Addon Quota State
  const [smtpLimit, setSmtpLimit] = useState(1);
  const [isUnlimitedQuota, setIsUnlimitedQuota] = useState(false);

  // SaaS Tenants Management (Master Admin)
  const [tenantsList, setTenantsList] = useState([]);
  const [selectedTenantId, setSelectedTenantId] = useState(''); // '' means SuPuja Creations (Master HQ)
  const [modalQuotaInput, setModalQuotaInput] = useState(1);
  const [modalTenantId, setModalTenantId] = useState('');
  const [showQuickQuotaModal, setShowQuickQuotaModal] = useState(false);
  const [quickQuotaInput, setQuickQuotaInput] = useState(1);
  const [savingQuickQuota, setSavingQuickQuota] = useState(false);

  // Config State & Multiple SMTP Accounts
  const [smtp, setSmtp] = useState({
    enabled: true,
    provider: 'Custom SMTP',
    host: '',
    port: 587,
    secure: false,
    username: '',
    password: '',
    from_name: 'SuPuja Creations Team',
    from_email: '',
    reply_to: '',
    signature: ''
  });
  const [smtpAccounts, setSmtpAccounts] = useState([]);
  const [branches, setBranches] = useState([]);
  const [modalBranches, setModalBranches] = useState([]);
  const [loadingModalBranches, setLoadingModalBranches] = useState(false);
  const [showSmtpModal, setShowSmtpModal] = useState(false);
  const [editingSmtp, setEditingSmtp] = useState(null);
  const [showPassword, setShowPassword] = useState(false);

  // Per-account test modal
  const [testModalAccount, setTestModalAccount] = useState(null);
  const [testModalRecipient, setTestModalRecipient] = useState('');
  const [testModalSending, setTestModalSending] = useState(false);
  const [testModalResult, setTestModalResult] = useState(null);
  const [selectedTestSmtpId, setSelectedTestSmtpId] = useState('');

  // Templates State
  const [templates, setTemplates] = useState([]);
  const [templateFilter, setTemplateFilter] = useState('all');
  const [templateModuleFilter, setTemplateModuleFilter] = useState('ALL');
  const [templateBranchFilter, setTemplateBranchFilter] = useState('all');
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [templateModalTab, setTemplateModalTab] = useState('editor'); // 'editor' | 'preview'
  const [previewDevice, setPreviewDevice] = useState('desktop'); // 'desktop' | 'mobile'
  const [testSelectedTemplateId, setTestSelectedTemplateId] = useState('');
  const [currentTemplate, setCurrentTemplate] = useState({
    id: '',
    category: 'Sales Pipeline',
    module_category: 'leads',
    default_recipient: 'lead_business_email',
    template_type: 'marketing', // 'plain' | 'marketing' | 'custom_html'
    design_preset: 'marketing',
    template_name: '',
    subject: '',
    badge_text: '⭐ Exclusive Business Update',
    hero_headline: '',
    hero_subheading: '',
    message_body: '',
    html_content: '',
    blocks: [],
    cta_button_text: 'Learn More & Get Started →',
    cta_button_url: 'https://example.com/demo',
    cta_button_color: '#2563eb',
    coupon_code: 'VIP-SAVE30',
    target_pipeline: 'sales',
    target_stage: '01 - New Stage',
    target_tenant_id: '',
    client_name: '',
    branch: 'All Branches'
  });

  const handleDragDropBlocksChange = useCallback((updatedBlocks) => {
    setCurrentTemplate(prev => {
      if (!prev) return prev;
      if (prev.blocks === updatedBlocks) return prev;
      return {
        ...prev,
        blocks: updatedBlocks,
        design_preset: 'drag_drop'
      };
    });
  }, []);

  // Template Search, Selection, Pagination & Resizing States
  const [templateSearch, setTemplateSearch] = useState('');
  const [selectedTemplateIds, setSelectedTemplateIds] = useState([]);
  const [templatePerPage, setTemplatePerPage] = useState(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('crm_email_templates_per_page');
      if (saved) return Number(saved) || 12;
    }
    return 12;
  });
  const [templatePage, setTemplatePage] = useState(1);
  const [templateViewMode, setTemplateViewMode] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('crm_email_templates_view_mode') || 'grid';
    }
    return 'grid';
  });
  const [deletingBulkTemplates, setDeletingBulkTemplates] = useState(false);
  const [seedingTemplates, setSeedingTemplates] = useState(false);
  const [duplicatingTemplateId, setDuplicatingTemplateId] = useState(null);

  // Column Resizing for Template Table View (Mandatory Lead Data Table Rule)
  const [emailColWidths, setEmailColWidths] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crm_email_templates_col_widths');
        if (saved) return JSON.parse(saved);
      } catch (e) {}
    }
    return {
      select: 50,
      name: 180,
      branch: 140,
      category: 120,
      stage: 120,
      subject: 200,
      preview: 250,
      actions: 160
    };
  });
  const [resizingCol, setResizingCol] = useState(null);

  // Automations & CRM Stages State
  const [stages, setStages] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crm_config');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed?.stages?.length > 0 && typeof parsed.stages[0] === 'object' && parsed.stages[0].substages) {
            return parsed.stages;
          }
        }
      } catch (e) {}
    }
    return DEFAULT_STAGES;
  });

  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crm_config');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed?.stages?.length > 0 && typeof parsed.stages[0] === 'object' && parsed.stages[0].substages) {
            setStages(parsed.stages);
          }
        }
      } catch (e) {}
    }
  }, []);

  const [automations, setAutomations] = useState([]);
  const [showAutoForm, setShowAutoForm] = useState(false);
  const [currentAuto, setCurrentAuto] = useState({
    id: '',
    name: '',
    company: 'All',
    is_active: true,
    stage_name: '',
    template_id: '',
    smtp_account_id: '',
    frequency: 'Once'
  });
  const [autoModule, setAutoModule] = useState('leads');
  const [autoRecipient, setAutoRecipient] = useState('lead_business_email');
  const [autoRawStage, setAutoRawStage] = useState('');
  const [showAllAutoCategoryTemplates, setShowAllAutoCategoryTemplates] = useState(false);
  const [autoSearch, setAutoSearch] = useState('');
  const [autoModuleFilter, setAutoModuleFilter] = useState('ALL');
  const [autoCompanyFilter, setAutoCompanyFilter] = useState('ALL');
  const [autoStatusFilter, setAutoStatusFilter] = useState('ALL');
  const [autoFrequencyFilter, setAutoFrequencyFilter] = useState('ALL');
  const [autoPage, setAutoPage] = useState(1);
  const [autoPageSize, setAutoPageSize] = useState(15);
  const [autoTableView, setAutoTableView] = useTableViewPreference('EmailConfig-Automations-1');
  const [logTableView, setLogTableView] = useTableViewPreference('EmailConfig/EmailConfigModule-1');

  // Column Resizing for Automations Table (Mandatory Lead Data Pattern)
  const [autoColWidths, setAutoColWidths] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('crm_email_automations_col_widths');
        if (saved) return JSON.parse(saved);
      } catch (e) {}
    }
    return {
      company: 130,
      stage: 260,
      template: 240,
      frequency: 140,
      status: 120,
      actions: 140
    };
  });
  const [resizingAutoCol, setResizingAutoCol] = useState(null);

  const handleAutoColResizeMouseDown = (e, colKey) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = autoColWidths[colKey] || 150;
    setResizingAutoCol(colKey);

    const onMouseMove = (moveEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const minW = 80;
      const newWidth = Math.max(minW, startWidth + deltaX);
      setAutoColWidths(prev => {
        const updated = { ...prev, [colKey]: newWidth };
        try {
          localStorage.setItem('crm_email_automations_col_widths', JSON.stringify(updated));
        } catch (err) {}
        return updated;
      });
    };

    const onMouseUp = () => {
      setResizingAutoCol(null);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleResetAutoColWidth = (colKey) => {
    const defaults = {
      company: 130,
      stage: 260,
      template: 240,
      frequency: 140,
      status: 120,
      actions: 140
    };
    setAutoColWidths(prev => {
      const updated = { ...prev, [colKey]: defaults[colKey] || 150 };
      try {
        localStorage.setItem('crm_email_automations_col_widths', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  };

  // Logs State
  const [logs, setLogs] = useState([]);
  const [logSearch, setLogSearch] = useState('');
  const [logStatusFilter, setLogStatusFilter] = useState('ALL');
  const [logDatePreset, setLogDatePreset] = useState('ALL');
  const [logCustomFrom, setLogCustomFrom] = useState('');
  const [logCustomTo, setLogCustomTo] = useState('');
  const [logModuleFilter, setLogModuleFilter] = useState('ALL');
  const [logPage, setLogPage] = useState(1);
  const [logPageSize, setLogPageSize] = useState(15);

  // Test Email State (Tab 4)
  const [testEmailRecipient, setTestEmailRecipient] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState(null);

  // Copied placeholder feedback
  const [copiedTag, setCopiedTag] = useState(null);

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async (overrideComp = null, overrideTenant = undefined) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const tenantToUse = overrideTenant !== undefined ? overrideTenant : (tenantsList.find(t => t.id === selectedTenantId) || null);
      const compToUse = overrideComp !== null 
        ? overrideComp 
        : (tenantToUse ? (tenantToUse.name || tenantToUse.tenant_code) : (userCompany || 'SuPuja Creations'));

      const isHqTarget = !tenantToUse || tenantToUse.id === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4' || compToUse === 'SuPuja Creations';

      const SWAN_COMPANIES = ['nstlp', 'nsmlr', 'nstl', 'swan agro', 'new swan', 'new swan group'];
      const compStr = String(compToUse || '').trim().toLowerCase();
      const isSwan = SWAN_COMPANIES.includes(compStr);
      const effectiveBranchComp = isSwan ? 'New Swan Group' : compToUse;

      const promises = [
        getEmailConfig(compToUse, isMasterAdmin && isHqTarget),
        getTenantBranches(effectiveBranchComp).catch(() => ({ success: false, branches: [] }))
      ];

      if (isMasterAdmin) {
        promises.push(getAllTenantsWithSubscriptions().catch(() => ({ success: false, tenants: [] })));
      }

      const [res, branchRes, tenantsRes] = await Promise.all(promises);

      if (res.success && res.data) {
        setSmtp(res.data.smtp || {});
        const accounts = res.data.smtp_accounts || [];
        setSmtpAccounts(accounts);
        setSmtpLimit(res.data.smtp_limit || 1);
        setIsUnlimitedQuota(!!res.data.is_unlimited);
        if (accounts.length > 0) {
          const def = accounts.find(a => a.is_default) || accounts[0];
          setSelectedTestSmtpId(def.id);
        }
        setTemplates(res.data.templates || []);
        if (Array.isArray(res.data.templates) && res.data.templates.length > 0) {
          const firstDragDrop = res.data.templates.find(t => t.id === 'tpl_mkt_01_enterprise_showcase' || t.design_preset === 'drag_drop') || res.data.templates[0];
          if (firstDragDrop) {
            setTestSelectedTemplateId(prev => prev || firstDragDrop.id);
          }
        }
        setAutomations(res.data.automations || []);
        setLogs(res.data.logs || []);
      }
      if (branchRes.success && Array.isArray(branchRes.branches)) {
        setBranches(branchRes.branches);
      }
      if (tenantsRes?.success && Array.isArray(tenantsRes.tenants)) {
        setTenantsList(tenantsRes.tenants);
      }
    } catch (e) {
      console.error('loadConfig error:', e);
      setErrorMsg('Failed to load email configuration.');
    } finally {
      setLoading(false);
    }
  };

  const handleSwitchTenant = async (tenantId) => {
    setSelectedTenantId(tenantId);
    const targetTenant = tenantsList.find(t => t.id === tenantId) || null;
    const targetComp = targetTenant ? (targetTenant.name || targetTenant.tenant_code) : (userCompany || 'SuPuja Creations');
    await loadConfig(targetComp, targetTenant);
  };

  const handleSaveQuickQuota = async () => {
    const targetTenant = tenantsList.find(t => t.id === selectedTenantId) || null;
    if (!targetTenant) return;
    setSavingQuickQuota(true);
    try {
      const res = await updateTenantSmtpLimit(targetTenant.id, quickQuotaInput);
      if (res.success) {
        setSaveSuccessMsg(`SMTP Addon Quota updated to ${quickQuotaInput} server(s) for ${targetTenant.name}!`);
        setShowQuickQuotaModal(false);
        const tRes = await getAllTenantsWithSubscriptions().catch(() => ({ success: false, tenants: [] }));
        if (tRes.success && Array.isArray(tRes.tenants)) {
          setTenantsList(tRes.tenants);
          const updatedTarget = tRes.tenants.find(t => t.id === targetTenant.id);
          await loadConfig(targetTenant.name || targetTenant.tenant_code, updatedTarget);
        }
        setTimeout(() => setSaveSuccessMsg(null), 3000);
      } else {
        alert('Failed to update quota: ' + res.error);
      }
    } catch (err) {
      alert('Error updating quota: ' + err.message);
    } finally {
      setSavingQuickQuota(false);
    }
  };

  // --- SMTP Server Accounts Handlers ---
  const handleOpenAddSmtp = async () => {
    const targetTenant = tenantsList.find(t => t.id === selectedTenantId) || null;
    const isHqTarget = !targetTenant || targetTenant.name === 'SuPuja Creations' || targetTenant.tenant_code === 'SUPUJA_CREATIONS' || targetTenant.id === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af' || targetTenant.id === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4';
    const currentLimit = targetTenant?.smtp_accounts_limit || (isHqTarget ? 999 : (smtpLimit || 1));

    if (!isUnlimitedQuota && !(isMasterAdmin && isHqTarget) && smtpAccounts.length >= currentLimit) {
      alert(`SMTP Server Quota Reached!\n\nThis client allows up to ${currentLimit} active SMTP server account(s).\n\nTo connect additional outbound email servers or branches, please increase quota.`);
      return;
    }

    setModalTenantId(selectedTenantId || '');
    setModalQuotaInput(targetTenant?.smtp_accounts_limit || (isHqTarget ? 999 : 1));

    const activeCompName = targetTenant ? (targetTenant.name || targetTenant.tenant_code) : (userCompany || 'SuPuja Creations');

    try {
      const bRes = await getTenantBranches(targetTenant ? (targetTenant.name || targetTenant.id) : activeCompName);
      if (bRes.success && Array.isArray(bRes.branches)) {
        setModalBranches(bRes.branches);
      } else {
        setModalBranches(branches);
      }
    } catch {
      setModalBranches(branches);
    }

    setEditingSmtp({
      id: '',
      account_name: '',
      provider: 'Gmail / Google Workspace',
      is_default: smtpAccounts.length === 0,
      enabled: true,
      host: 'smtp.gmail.com',
      port: 587,
      secure: false,
      username: '',
      password: '',
      from_name: smtp.from_name || `${activeCompName} Team`,
      from_email: '',
      reply_to: '',
      signature: smtp.signature || '',
      branch: 'All Branches'
    });
    setShowPassword(false);
    setShowSmtpModal(true);
  };

  const handleOpenEditSmtp = async (acc) => {
    const targetTenant = tenantsList.find(t => t.id === selectedTenantId) || null;
    const isHqTarget = !targetTenant || targetTenant.name === 'SuPuja Creations' || targetTenant.tenant_code === 'SUPUJA_CREATIONS' || targetTenant.id === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af' || targetTenant.id === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4';
    setModalTenantId(selectedTenantId || '');
    setModalQuotaInput(targetTenant?.smtp_accounts_limit || (isHqTarget ? 999 : (smtpLimit || 1)));

    const activeCompName = targetTenant ? (targetTenant.name || targetTenant.tenant_code) : (userCompany || 'SuPuja Creations');
    try {
      const bRes = await getTenantBranches(targetTenant ? (targetTenant.name || targetTenant.id) : activeCompName);
      if (bRes.success && Array.isArray(bRes.branches)) {
        setModalBranches(bRes.branches);
      } else {
        setModalBranches(branches);
      }
    } catch {
      setModalBranches(branches);
    }

    setEditingSmtp({ ...acc });
    setShowPassword(false);
    setShowSmtpModal(true);
  };

  const handleUsernameChange = (val) => {
    if (!editingSmtp) return;
    const trimmed = (val || '').trim().toLowerCase();
    const updated = { ...editingSmtp, username: val };

    // Auto-detect Gmail
    if (trimmed.endsWith('@gmail.com') || trimmed.endsWith('@googlemail.com')) {
      if (!editingSmtp.host || editingSmtp.host === '' || editingSmtp.host.includes('gmail')) {
        updated.host = 'smtp.gmail.com';
        updated.port = 587;
        updated.secure = false;
        updated.provider = 'Gmail / Google Workspace';
        if (!editingSmtp.account_name || editingSmtp.account_name === 'Custom SMTP (Primary)' || editingSmtp.account_name === 'Custom SMTP') {
          const prefix = val.split('@')[0];
          updated.account_name = `Gmail (${prefix})`;
        }
      }
    } else if (trimmed.endsWith('@outlook.com') || trimmed.endsWith('@hotmail.com') || trimmed.endsWith('@live.com')) {
      if (!editingSmtp.host || editingSmtp.host === '' || editingSmtp.host.includes('office365')) {
        updated.host = 'smtp.office365.com';
        updated.port = 587;
        updated.secure = false;
        updated.provider = 'Microsoft 365 / Outlook';
        if (!editingSmtp.account_name || editingSmtp.account_name === 'Custom SMTP (Primary)' || editingSmtp.account_name === 'Custom SMTP') {
          const prefix = val.split('@')[0];
          updated.account_name = `Outlook (${prefix})`;
        }
      }
    }
    setEditingSmtp(updated);
  };

  const handleSaveSmtpAccountData = async () => {
    if (!editingSmtp) return;
    if (!editingSmtp.account_name?.trim()) {
      alert('Please enter an Account Name / Label for this server.');
      return;
    }
    if (!editingSmtp.host?.trim()) {
      alert('SMTP Host Server is required! (e.g. smtp.gmail.com for Gmail, or click a 1-Click preset button above).');
      return;
    }
    if (!editingSmtp.username?.trim() || !editingSmtp.password?.trim()) {
      alert('SMTP Username / Email and Password are required.');
      return;
    }
    setSaving(true);
    try {
      const targetTenant = tenantsList.find(t => t.id === (isMasterAdmin ? modalTenantId : selectedTenantId)) || (selectedTenantId ? tenantsList.find(t => t.id === selectedTenantId) : null);
      const targetComp = targetTenant ? (targetTenant.name || targetTenant.tenant_code) : (userCompany || 'SuPuja Creations');
      const isHqTarget = !targetTenant || targetTenant.name === 'SuPuja Creations' || targetTenant.tenant_code === 'SUPUJA_CREATIONS' || targetTenant.id === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af' || targetTenant.id === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4';

      // If Master Admin updated quota inside modal for a client tenant
      if (isMasterAdmin && targetTenant && !isHqTarget && modalQuotaInput && modalQuotaInput !== targetTenant.smtp_accounts_limit) {
        await updateTenantSmtpLimit(targetTenant.id, modalQuotaInput);
      }

      const res = await saveSmtpAccount(editingSmtp, targetComp, isMasterAdmin && isHqTarget);
      if (res.success) {
        setSaveSuccessMsg(`SMTP Server "${editingSmtp.account_name}" saved successfully for ${targetComp}!`);
        setShowSmtpModal(false);
        setEditingSmtp(null);
        if (isMasterAdmin) {
          if (targetTenant?.id) {
            setSelectedTenantId(targetTenant.id);
          }
          const tRes = await getAllTenantsWithSubscriptions().catch(() => ({ success: false, tenants: [] }));
          if (tRes.success && Array.isArray(tRes.tenants)) {
            setTenantsList(tRes.tenants);
            const updatedTarget = tRes.tenants.find(t => t.id === targetTenant?.id);
            await loadConfig(targetComp, updatedTarget);
          } else {
            await loadConfig(targetComp, targetTenant);
          }
        } else {
          await loadConfig(targetComp, targetTenant);
        }
        setTimeout(() => setSaveSuccessMsg(null), 3000);
      } else {
        alert('Error: ' + res.error);
      }
    } catch (err) {
      alert('Failed to save SMTP server: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSmtpAccount = async (accId, accName) => {
    if (!confirm(`Are you sure you want to delete SMTP Server "${accName}"?`)) return;
    try {
      const res = await deleteSmtpAccount(accId, getActiveComp());
      if (res.success) {
        setSaveSuccessMsg(`SMTP Server "${accName}" deleted.`);
        await loadConfig();
        setTimeout(() => setSaveSuccessMsg(null), 3000);
      } else {
        alert('Error: ' + res.error);
      }
    } catch (err) {
      alert('Failed to delete SMTP server: ' + err.message);
    }
  };

  const handleSetDefaultSmtp = async (accId, accName) => {
    try {
      const res = await setDefaultSmtpAccount(accId, getActiveComp());
      if (res.success) {
        setSaveSuccessMsg(`Set "${accName}" as default primary SMTP server.`);
        await loadConfig();
        setTimeout(() => setSaveSuccessMsg(null), 3000);
      } else {
        alert('Error: ' + res.error);
      }
    } catch (err) {
      alert('Failed to set default SMTP server: ' + err.message);
    }
  };

  const handleApplyPresetToEditing = (preset) => {
    if (!editingSmtp) return;
    setEditingSmtp(prev => {
      const isDefaultName = !prev.account_name || 
        prev.account_name === 'Custom SMTP (Primary)' || 
        prev.account_name === 'Custom SMTP' ||
        SMTP_PRESETS.some(p => prev.account_name.startsWith(p.name));
      return {
        ...prev,
        provider: preset.name,
        host: preset.host,
        port: preset.port,
        secure: preset.secure,
        account_name: isDefaultName ? `${preset.name} Gateway` : prev.account_name
      };
    });
  };

  const handleOpenTestModal = (acc) => {
    setTestModalAccount(acc);
    setTestModalRecipient('');
    setTestModalResult(null);
    setTestModalSending(false);
  };

  const handleRunModalTest = async () => {
    if (!testModalRecipient || !testModalRecipient.includes('@')) {
      setTestModalResult({ success: false, message: 'Please enter a valid recipient email address.' });
      return;
    }
    setTestModalSending(true);
    setTestModalResult(null);
    try {
      const res = await sendTestEmail(
        testModalRecipient,
        testModalAccount,
        testModalAccount?.id || null,
        null,
        null,
        getActiveComp()
      );
      if (res.success) {
        setTestModalResult({ success: true, message: res.message });
        loadConfig();
      } else {
        setTestModalResult({ success: false, message: res.error });
      }
    } catch (err) {
      setTestModalResult({ success: false, message: err.message });
    } finally {
      setTestModalSending(false);
    }
  };

  // --- Column Resize Handlers for Table (Mandatory Lead Data Pattern) ---
  const handleColumnResizeMouseDown = (e, colKey) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = emailColWidths[colKey] || 150;
    setResizingCol(colKey);

    const onMouseMove = (moveEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const minW = colKey === 'select' ? 40 : 80;
      const newWidth = Math.max(minW, startWidth + deltaX);
      setEmailColWidths(prev => {
        const updated = { ...prev, [colKey]: newWidth };
        try {
          localStorage.setItem('crm_email_templates_col_widths', JSON.stringify(updated));
        } catch (err) {}
        return updated;
      });
    };

    const onMouseUp = () => {
      setResizingCol(null);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  const handleResetColumnWidth = (colKey) => {
    const defaults = {
      select: 50,
      name: 180,
      branch: 140,
      category: 120,
      stage: 120,
      subject: 200,
      preview: 250,
      actions: 120
    };
    setEmailColWidths(prev => {
      const updated = { ...prev, [colKey]: defaults[colKey] || 150 };
      try {
        localStorage.setItem('crm_email_templates_col_widths', JSON.stringify(updated));
      } catch (e) {}
      return updated;
    });
  };

  // --- Template Multi-Selection & Pagination Handlers ---
  const filteredTemplates = templates.filter(t => {
    if (templateFilter === 'sales' && !(t.target_pipeline === 'sales' || t.category === 'Sales Pipeline')) return false;
    if (templateFilter === 'recruiter' && !(t.target_pipeline === 'recruiter' || t.category === 'HR & Recruitment')) return false;
    if (templateModuleFilter !== 'ALL' && mapTemplateToEmailModuleId(t) !== templateModuleFilter) return false;
    if (templateBranchFilter !== 'all' && (t.branch || 'All Branches') !== templateBranchFilter) return false;

    if (!templateSearch.trim()) return true;
    const q = templateSearch.toLowerCase().trim();
    return (
      (t.template_name || '').toLowerCase().includes(q) ||
      (t.subject || '').toLowerCase().includes(q) ||
      (t.message_body || '').toLowerCase().includes(q) ||
      (t.target_stage || '').toLowerCase().includes(q) ||
      (t.category || '').toLowerCase().includes(q) ||
      (t.branch || '').toLowerCase().includes(q) ||
      (t.client_name || '').toLowerCase().includes(q)
    );
  });

  const isAllTemplatesPerPage = Number(templatePerPage) >= 100000;
  const totalTemplatePages = isAllTemplatesPerPage ? 1 : Math.max(1, Math.ceil(filteredTemplates.length / templatePerPage));
  const paginatedTemplates = isAllTemplatesPerPage
    ? filteredTemplates
    : filteredTemplates.slice((templatePage - 1) * templatePerPage, templatePage * templatePerPage);

  useEffect(() => {
    setTemplatePage(1);
  }, [templateFilter, templateModuleFilter, templateBranchFilter, templateSearch, templatePerPage]);

  const handlePerPageChange = (size) => {
    setTemplatePerPage(size);
    setTemplatePage(1);
    try {
      localStorage.setItem('crm_email_templates_per_page', String(size));
    } catch (e) {}
  };

  const handleViewModeChange = (mode) => {
    setTemplateViewMode(mode);
    try {
      localStorage.setItem('crm_email_templates_view_mode', mode);
    } catch (e) {}
  };

  const handleToggleSelectTemplate = (id) => {
    setSelectedTemplateIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllVisible = () => {
    const visibleIds = paginatedTemplates.map(t => t.id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedTemplateIds.includes(id));
    if (allVisibleSelected) {
      setSelectedTemplateIds(prev => prev.filter(id => !visibleIds.includes(id)));
    } else {
      setSelectedTemplateIds(prev => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const handleSelectAllFiltered = () => {
    const allFilteredIds = filteredTemplates.map(t => t.id);
    setSelectedTemplateIds(allFilteredIds);
  };

  const handleClearSelection = () => {
    setSelectedTemplateIds([]);
  };

  const getActiveComp = () => {
    const targetTenant = tenantsList.find(t => t.id === selectedTenantId) || null;
    return targetTenant ? (targetTenant.name || targetTenant.tenant_code) : (userCompany || 'SuPuja Creations');
  };

  const handleOpenAddTemplate = async (pipelineOverride = null) => {
    const targetTenant = tenantsList.find(t => t.id === selectedTenantId) || null;
    const comp = targetTenant ? (targetTenant.name || targetTenant.tenant_code) : (userCompany || 'New Swan Group');
    setModalTenantId(selectedTenantId || '');
    const pipe = pipelineOverride || (templateModuleFilter === 'recruitment' || templateFilter === 'recruiter' ? 'recruiter' : 'sales');
    const modId = pipelineOverride
      ? (pipelineOverride === 'recruiter' ? 'recruitment' : 'leads')
      : (templateModuleFilter !== 'ALL' ? templateModuleFilter : (pipe === 'recruiter' ? 'recruitment' : 'leads'));
    const catMeta = getEmailCategoryMeta(modId);

    try {
      const bRes = await getTenantBranches(targetTenant ? (targetTenant.name || targetTenant.id) : comp);
      if (bRes.success && Array.isArray(bRes.branches)) {
        setModalBranches(bRes.branches);
      } else {
        setModalBranches(branches);
      }
    } catch {
      setModalBranches(branches);
    }

    setCurrentTemplate({
      id: '',
      category: modId === 'leads' ? 'Sales Pipeline' : (modId === 'recruitment' ? 'HR & Recruitment' : catMeta.label),
      module_category: modId,
      default_recipient: catMeta.defaultRecipient,
      template_type: 'marketing',
      design_preset: 'drag_drop',
      template_name: '',
      subject: pipe === 'recruiter' ? `Interview Discussion & Schedule: {{job_title}} at ${comp}` : `Enterprise Precision Solutions for {{name}}`,
      badge_text: '⭐ Featured Partnership',
      hero_headline: 'Welcome to Enterprise Excellence, {{name}}',
      hero_subheading: `Tailored manufacturing solutions for {{company}}`,
      message_body: 'Explore our precision engineering capabilities and high-volume production facilities.',
      html_content: '',
      blocks: DEFAULT_DRAG_DROP_BLOCKS,
      cta_button_text: 'Explore Catalogue & Connect →',
      cta_button_url: 'https://newswangroup.com',
      cta_button_color: '#2563eb',
      coupon_code: 'VIP-SAVE30',
      target_pipeline: pipe,
      target_stage: pipe === 'recruiter' ? 'S03' : (modId === 'leads' ? '01 - New Stage' : ((EMAIL_AUTOMATION_MODULE_STAGES[modId] && EMAIL_AUTOMATION_MODULE_STAGES[modId][0]) || '01 - New Stage')),
      target_tenant_id: selectedTenantId || '',
      client_name: comp,
      branch: 'All Branches'
    });
    setTemplateModalTab('builder'); // Directly opens in Visual Drag & Drop Builder!
    setShowTemplateModal(true);
  };

  const handleOpenEditTemplate = async (tpl) => {
    const targetTenant = tenantsList.find(t => t.id === (tpl.target_tenant_id || selectedTenantId)) || null;
    const comp = tpl.client_name || (targetTenant ? (targetTenant.name || targetTenant.tenant_code) : (userCompany || 'New Swan Group'));
    setModalTenantId(tpl.target_tenant_id || selectedTenantId || '');

    try {
      const bRes = await getTenantBranches(tpl.target_tenant_id || (targetTenant ? (targetTenant.name || targetTenant.id) : comp));
      if (bRes.success && Array.isArray(bRes.branches)) {
        setModalBranches(bRes.branches);
      } else {
        setModalBranches(branches);
      }
    } catch {
      setModalBranches(branches);
    }

    let initialBlocks = [];
    if (Array.isArray(tpl.blocks) && tpl.blocks.length > 0) {
      initialBlocks = tpl.blocks;
    } else if (typeof tpl.blocks_json === 'string') {
      try { initialBlocks = JSON.parse(tpl.blocks_json); } catch (e) { initialBlocks = []; }
    }
    
    // Always provide rich visual blocks if empty
    if (initialBlocks.length === 0) {
      initialBlocks = DEFAULT_DRAG_DROP_BLOCKS;
    }

    const isCustomHtml = tpl.design_preset === 'custom_html' || tpl.template_type === 'custom_html';
    const inferredMod = tpl.module_category || mapTemplateToEmailModuleId(tpl);
    const inferredRec = tpl.default_recipient || getEmailCategoryMeta(inferredMod).defaultRecipient;

    setCurrentTemplate({
      ...tpl,
      module_category: inferredMod,
      default_recipient: inferredRec,
      template_type: isCustomHtml ? 'custom_html' : 'marketing',
      design_preset: isCustomHtml ? 'custom_html' : 'drag_drop',
      badge_text: tpl.badge_text || '',
      hero_headline: tpl.hero_headline || '',
      hero_subheading: tpl.hero_subheading || '',
      message_body: tpl.message_body || '',
      html_content: tpl.html_content || (isCustomHtml ? tpl.message_body : ''),
      blocks: initialBlocks,
      cta_button_text: tpl.cta_button_text || 'Learn More →',
      cta_button_url: tpl.cta_button_url || 'https://newswangroup.com',
      cta_button_color: tpl.cta_button_color || '#2563eb',
      coupon_code: tpl.coupon_code || 'VIP-SAVE30',
      target_tenant_id: tpl.target_tenant_id || selectedTenantId || '',
      client_name: comp,
      branch: tpl.branch || 'All Branches'
    });
    setTemplateModalTab(isCustomHtml ? 'editor' : 'builder'); // Opens directly in Visual Drag & Drop Builder!
    setShowTemplateModal(true);
  };

  const handleBulkDelete = async () => {
    if (selectedTemplateIds.length === 0) return;
    if (!confirm(`Are you sure you want to permanently delete ${selectedTemplateIds.length} selected email template(s)?`)) return;
    setDeletingBulkTemplates(true);
    try {
      const targetComp = getActiveComp();
      const res = await deleteBulkEmailTemplates(selectedTemplateIds, targetComp);
      if (res.success) {
        setSaveSuccessMsg(`Deleted ${res.count || selectedTemplateIds.length} template(s) successfully.`);
        setSelectedTemplateIds([]);
        await loadConfig();
        setTimeout(() => setSaveSuccessMsg(null), 3000);
      } else {
        alert('Error: ' + res.error);
      }
    } catch (err) {
      alert('Failed to delete templates: ' + err.message);
    } finally {
      setDeletingBulkTemplates(false);
    }
  };

  const handleSendTestEmail = async () => {
    if (!testEmailRecipient) {
      setTestResult({ success: false, message: 'Please enter a test recipient email address.' });
      return;
    }
    setSendingTest(true);
    setTestResult(null);
    try {
      const targetAccount = smtpAccounts.find(a => a.id === selectedTestSmtpId) || smtp;
      const targetComp = getActiveComp();
      const res = await sendTestEmail(
        testEmailRecipient,
        targetAccount,
        targetAccount?.id || null,
        testSelectedTemplateId || null,
        null,
        targetComp
      );
      if (res.success) {
        setTestResult({ success: true, message: res.message });
        loadConfig();
      } else {
        setTestResult({ success: false, message: res.error });
      }
    } catch (e) {
      setTestResult({ success: false, message: e.message });
    } finally {
      setSendingTest(false);
    }
  };

  const handleSaveTemplate = async () => {
    const hasBlocks = (Array.isArray(currentTemplate.blocks) && currentTemplate.blocks.length > 0);
    const hasBody = !!(currentTemplate.message_body?.trim() || currentTemplate.html_content?.trim() || hasBlocks);
    if (!currentTemplate.template_name?.trim() || !currentTemplate.subject?.trim() || !hasBody) {
      alert('Template Name, Subject, and Message Body/HTML/Blocks are required.');
      return;
    }
    const targetComp = currentTemplate.client_name || getActiveComp();
    const res = await saveEmailTemplate(currentTemplate, targetComp);
    if (res.success) {
      setShowTemplateModal(false);
      loadConfig();
    } else {
      alert('Error: ' + res.error);
    }
  };

  const handleDeleteTemplate = async (templateId) => {
    if (!confirm('Are you sure you want to delete this email template?')) return;
    const targetComp = getActiveComp();
    const res = await deleteEmailTemplate(templateId, targetComp);
    if (res.success) {
      loadConfig();
    } else {
      alert('Error: ' + res.error);
    }
  };

  const handleCopyTemplate = async (tpl) => {
    setDuplicatingTemplateId(tpl.id);
    try {
      const targetComp = tpl.client_name || getActiveComp();
      const res = await duplicateEmailTemplate(tpl.id, targetComp);
      if (res.success) {
        setSaveSuccessMsg(`Template "${res.template?.template_name || tpl.template_name + ' (Copy)'}" created successfully!`);
        await loadConfig();
        setTimeout(() => setSaveSuccessMsg(null), 3500);
      } else {
        alert('Failed to duplicate template: ' + (res.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error copying template: ' + err.message);
    } finally {
      setDuplicatingTemplateId(null);
    }
  };

  const handleSeedPreBuiltTemplates = async () => {
    if (!confirm('Import 20 pre-built professional Marketing & HR templates? Any existing templates will remain safe and intact.')) return;
    setSeedingTemplates(true);
    try {
      const targetComp = getActiveComp();
      const res = await seedPreBuiltTemplates(targetComp, true);
      if (res.success) {
        const msg = res.updated > 0 
          ? `✨ Upgraded ${res.updated} templates to Visual Drag & Drop and added ${res.count} new designs! Total: ${res.total}`
          : `✨ Successfully imported ${res.count} advanced Visual Drag & Drop templates! Total: ${res.total}`;
        setSaveSuccessMsg(msg);
        await loadConfig();
        setTimeout(() => setSaveSuccessMsg(null), 4500);
      } else {
        alert('Failed to import templates: ' + (res.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error importing pre-built templates: ' + err.message);
    } finally {
      setSeedingTemplates(false);
    }
  };

  const handleOpenCreateAuto = () => {
    const defMod = 'leads';
    setAutoModule(defMod);
    setAutoRecipient(getEmailCategoryMeta(defMod).defaultRecipient);
    setAutoRawStage('');
    setShowAllAutoCategoryTemplates(false);
    setCurrentAuto({
      id: '',
      name: '',
      company: 'All',
      is_active: true,
      stage_name: '',
      template_id: templates[0]?.id || '',
      smtp_account_id: '',
      frequency: 'Once'
    });
    setShowAutoForm(true);
  };

  const handleOpenEditAuto = (auto) => {
    const rawStage = auto.stage_name || auto.stage_id || '';
    const parsed = parseEmailAutomationStage(rawStage, auto.pipeline);
    setAutoModule(parsed.moduleId);
    setAutoRecipient(parsed.recipientId);
    setAutoRawStage(parsed.stageLabel);
    setShowAllAutoCategoryTemplates(false);
    setCurrentAuto({
      id: auto.id,
      name: auto.name || '',
      company: auto.company || 'All',
      is_active: auto.is_active !== false,
      stage_name: rawStage,
      template_id: auto.template_id || '',
      smtp_account_id: auto.smtp_account_id || '',
      frequency: auto.frequency || 'Once'
    });
    setShowAutoForm(true);
  };

  const handleSelectAutoModule = (nextMod) => {
    const defRec = getEmailCategoryMeta(nextMod).defaultRecipient;
    setAutoModule(nextMod);
    setAutoRecipient(defRec);
    setAutoRawStage('');
    setCurrentAuto(prev => ({
      ...prev,
      stage_name: ''
    }));
  };

  const handleSelectAutoRawStage = (nextRawStage) => {
    setAutoRawStage(nextRawStage);
    setCurrentAuto(prev => ({
      ...prev,
      stage_name: encodeEmailAutomationStage(autoModule, autoRecipient, nextRawStage)
    }));
  };

  const handleSelectAutoRecipient = (nextRec) => {
    setAutoRecipient(nextRec);
    setCurrentAuto(prev => ({
      ...prev,
      stage_name: autoRawStage ? encodeEmailAutomationStage(autoModule, nextRec, autoRawStage) : ''
    }));
  };

  const handleSaveAutomation = async () => {
    const finalStageName = autoRawStage
      ? encodeEmailAutomationStage(autoModule, autoRecipient, autoRawStage)
      : currentAuto.stage_name;
    if (!finalStageName) {
      alert('Please select a target CRM Stage or Trigger Event for this automation rule.');
      return;
    }
    if (!currentAuto.template_id) {
      alert('Please select an Email Template to send.');
      return;
    }
    setSaving(true);
    try {
      const targetComp = getActiveComp();
      const catMeta = getEmailCategoryMeta(autoModule);
      const autoData = {
        ...currentAuto,
        pipeline: autoModule === 'recruitment' ? 'recruiter' : 'sales',
        name: currentAuto.name?.trim() || `${catMeta.label} (${currentAuto.company || 'All'}) - ${autoRawStage || finalStageName}`,
        stage_name: finalStageName,
        stage_id: finalStageName,
        stage_label: autoRawStage || finalStageName
      };
      const res = await saveEmailAutomation(autoData, targetComp);
      if (res.success) {
        setShowAutoForm(false);
        setAutoRawStage('');
        setCurrentAuto({
          id: '',
          name: '',
          company: 'All',
          is_active: true,
          stage_name: '',
          template_id: '',
          smtp_account_id: '',
          frequency: 'Once'
        });
        setSaveSuccessMsg('Stage automation rule saved successfully!');
        await loadConfig();
        setTimeout(() => setSaveSuccessMsg(null), 3000);
      } else {
        alert('Error: ' + res.error);
      }
    } catch (err) {
      alert('Failed to save automation: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleAutoActive = async (auto) => {
    try {
      const targetComp = getActiveComp();
      const updated = {
        ...auto,
        is_active: !auto.is_active
      };
      const res = await saveEmailAutomation(updated, targetComp);
      if (res.success) {
        loadConfig();
      } else {
        alert('Failed to update status: ' + res.error);
      }
    } catch (err) {
      alert('Error updating status: ' + err.message);
    }
  };

  const handleDeleteAutomation = async (autoId) => {
    if (!confirm('Are you sure you want to delete this automation rule?')) return;
    const targetComp = getActiveComp();
    const res = await deleteEmailAutomation(autoId, targetComp);
    if (res.success) {
      loadConfig();
    } else {
      alert('Error: ' + res.error);
    }
  };

  const copyToClipboard = (tag) => {
    navigator.clipboard.writeText(tag);
    setCopiedTag(tag);
    setTimeout(() => setCopiedTag(null), 1500);
  };

  return (
    <div style={{ width: '100%', paddingBottom: '3rem' }}>
      
      {/* Official CRMTabs Segmented Top Navigation Bar with Aligned Refresh */}
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.65rem', width: '100%' }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <CRMTabs
            id="email-config-tabs"
            label="Email Configuration Views"
            value={activeTab}
            onChange={setActiveTab}
            items={[
              { id: 'smtp', label: 'SMTP Server Settings', icon: Server, count: smtpAccounts.length },
              { id: 'templates', label: 'Email Templates', icon: Mail, count: templates.length },
              { id: 'automations', label: 'Stage Automations', icon: Repeat, count: automations.length },
              { id: 'daily_digest', label: 'Daily Work Digest', icon: Calendar },
              { id: 'campaigns', label: 'Broadcast Campaigns', icon: Megaphone },
              { id: 'test', label: 'Live Email Test', icon: Send },
              { id: 'logs', label: 'Sent History', icon: List, count: logs.length }
            ].filter(tab => visibleTabs.some(vt => vt.id === tab.id))}
          />
        </div>

        <button
          type="button"
          onClick={loadConfig}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.4rem',
            height: '54px',
            padding: '0 0.95rem',
            borderRadius: '12px',
            border: '1px solid #e2e8f0',
            background: '#fff',
            color: '#475569',
            fontSize: '12px',
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
            flexShrink: 0,
            boxShadow: '0 1px 2px #0f172a08'
          }}
          title="Refresh configuration"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Compact Conditional Alerts */}
      {saveSuccessMsg && (
        <div style={{ marginBottom: '0.9rem', padding: '0.65rem 1rem', background: '#dcfce7', color: '#166534', borderRadius: '8px', border: '1px solid #bbf7d0', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
          <CheckCircle2 size={16} />
          <span>{saveSuccessMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div style={{ marginBottom: '0.9rem', padding: '0.65rem 1rem', background: '#fee2e2', color: '#b91c1c', borderRadius: '8px', border: '1px solid #fecaca', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
          <AlertCircle size={16} />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: MULTIPLE SMTP SERVER SETTINGS */}
      {/* ========================================================================= */}
      {activeTab === 'smtp' && visibleTabs.some(vt => vt.id === 'smtp') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          
          {/* Header Action Bar */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Server size={18} style={{ color: 'var(--accent-color)' }} />
                  <span>Configured SMTP Server Accounts</span>
                </h3>
                <span style={{
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  padding: '0.2rem 0.6rem',
                  borderRadius: '6px',
                  background: (!isUnlimitedQuota && smtpAccounts.length >= smtpLimit) ? '#fef2f2' : '#ecfdf5',
                  color: (!isUnlimitedQuota && smtpAccounts.length >= smtpLimit) ? '#b91c1c' : '#047857',
                  border: `1px solid ${(!isUnlimitedQuota && smtpAccounts.length >= smtpLimit) ? '#fecaca' : '#a7f3d0'}`
                }}>
                  Quota: {smtpAccounts.length} / {isUnlimitedQuota ? '∞ Unlimited' : `${smtpLimit} Allowed`}
                </span>
                {isMasterAdmin && selectedTenantId && (
                  <button
                    type="button"
                    onClick={() => {
                      const t = tenantsList.find(x => x.id === selectedTenantId);
                      setQuickQuotaInput(t?.smtp_accounts_limit || smtpLimit || 1);
                      setShowQuickQuotaModal(true);
                    }}
                    style={{
                      padding: '2px 8px',
                      borderRadius: '4px',
                      border: '1px solid #c7d2fe',
                      background: '#eef2ff',
                      color: '#4338ca',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      cursor: 'pointer'
                    }}
                    title="Change allowed mail accounts for this client"
                  >
                    ⚙️ Change Quota
                  </button>
                )}
              </div>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.82rem', margin: '0.2rem 0 0 0' }}>
                Add and manage multiple outbound email gateways. Assign primary defaults, set branch scopes, and run live verification tests.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              {isMasterAdmin && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.35rem 0.65rem',
                  borderRadius: '8px',
                  background: '#f8fafc',
                  border: '1.5px solid #cbd5e1'
                }}>
                  <Building2 size={16} color="#4338ca" />
                  <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155' }}>
                    Client:
                  </span>
                  <select
                    value={selectedTenantId}
                    onChange={(e) => handleSwitchTenant(e.target.value)}
                    style={{
                      padding: '0.25rem 0.5rem',
                      borderRadius: '6px',
                      border: '1.5px solid #6366f1',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      background: '#fff',
                      color: '#1e293b',
                      cursor: 'pointer'
                    }}
                  >
                    <option value="">👑 SuPuja Creations (Master HQ)</option>
                    {tenantsList
                      .filter(t => t.id !== 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4' && t.name !== 'SuPuja Creations')
                      .map(t => (
                        <option key={t.id} value={t.id}>
                          🏢 {t.name} ({t.tenant_code}) — Quota: {t.smtp_accounts_limit || 1}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <button
                type="button"
                onClick={handleOpenAddSmtp}
                className="btn-primary"
                style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.55rem 1.15rem', fontSize: '0.88rem', borderRadius: '8px' }}
              >
                <Plus size={16} />
                <span>Add SMTP Server</span>
              </button>
            </div>
          </div>

          {/* Quota limit warning notice if reached */}
          {!isUnlimitedQuota && smtpAccounts.length >= smtpLimit && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.6rem',
              padding: '0.75rem 1rem',
              borderRadius: '8px',
              background: '#fffbeb',
              border: '1px solid #fde68a',
              color: '#92400e',
              fontSize: '0.84rem'
            }}>
              <AlertCircle size={18} style={{ color: '#d97706', flexShrink: 0 }} />
              <div>
                <strong>Addon Quota Reached:</strong> This client has reached its allocated SMTP server limit (<strong>{smtpAccounts.length}/{smtpLimit}</strong>).
                {isMasterAdmin ? (
                  <span style={{ marginLeft: '0.35rem' }}>
                    Click <strong>"⚙️ Change Quota"</strong> above to increase allowed accounts.
                  </span>
                ) : (
                  <span style={{ marginLeft: '0.35rem' }}>
                    To connect additional branches or multiple SMTP gateways, please contact Master Admin to increase your quota.
                  </span>
                )}
              </div>
            </div>
          )}

          {/* SMTP Server Accounts Cards */}
          {smtpAccounts.length === 0 ? (
            <div className="card" style={{ padding: '3rem 1.5rem', textAlign: 'center', borderRadius: '14px', border: '1px dashed var(--border-light)' }}>
              <Server size={42} style={{ opacity: 0.35, margin: '0 auto 0.75rem auto', color: 'var(--accent-color)' }} />
              <h4 style={{ fontSize: '1.05rem', fontWeight: 700, margin: '0 0 0.35rem 0' }}>No SMTP Servers Configured</h4>
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: '0 0 1.25rem 0' }}>
                Configure your first SMTP email gateway to start sending outbound emails to leads and candidates.
              </p>
              <button
                type="button"
                onClick={handleOpenAddSmtp}
                className="btn-primary"
                style={{ padding: '0.6rem 1.35rem', fontSize: '0.88rem', borderRadius: '8px', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <Plus size={16} /> Add First SMTP Server
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
              {smtpAccounts.map((acc) => {
                const isDef = !!acc.is_default;
                const presetInfo = SMTP_PRESETS.find(p => p.name === acc.provider);

                return (
                  <div
                    key={acc.id}
                    className="card"
                    style={{
                      padding: '1.25rem',
                      borderRadius: '12px',
                      border: isDef ? '2px solid var(--accent-color, #2563eb)' : '1px solid var(--border-light)',
                      background: isDef ? 'var(--nav-active-bg, rgba(37,99,235,0.03))' : 'var(--bg-surface)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '1rem',
                      transition: 'all 0.15s'
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.6rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <span style={{ fontSize: '1.1rem' }}>
                            {presetInfo?.icon || '📧'}
                          </span>
                          <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)' }}>
                            {acc.provider || 'Custom SMTP'}
                          </span>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                          {isDef && (
                            <span style={{
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              padding: '0.15rem 0.5rem',
                              borderRadius: '6px',
                              background: '#fef3c7',
                              color: '#b45309',
                              border: '1px solid #fde68a',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.25rem'
                            }}>
                              <Star size={11} fill="#b45309" /> Default Primary
                            </span>
                          )}
                          <span style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '0.15rem 0.45rem',
                            borderRadius: '6px',
                            background: acc.enabled !== false ? '#dcfce7' : '#f3f4f6',
                            color: acc.enabled !== false ? '#166534' : '#6b7280'
                          }}>
                            {acc.enabled !== false ? 'Active' : 'Disabled'}
                          </span>
                        </div>
                      </div>

                      <h4 style={{ fontSize: '1.05rem', fontWeight: 700, margin: '0 0 0.5rem 0', color: 'var(--text-primary)' }}>
                        {acc.account_name}
                      </h4>

                      <div style={{
                        fontSize: '0.82rem',
                        color: 'var(--text-secondary)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '0.35rem',
                        background: 'var(--bg-primary)',
                        padding: '0.75rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)'
                      }}>
                        <div><strong>Host:</strong> {acc.host || 'Not set'}:{acc.port || 587} {acc.secure ? '(SSL 465)' : '(TLS 587)'}</div>
                        <div><strong>Sender:</strong> {acc.from_name || 'CRM'} &lt;{acc.from_email || acc.username}&gt;</div>
                        <div><strong>Username:</strong> {acc.username || '—'}</div>
                        {acc.branch && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginTop: '0.15rem' }}>
                            <Building2 size={12} />
                            <span><strong>Branch:</strong> {acc.branch}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-light)', flexWrap: 'wrap' }}>
                      <div>
                        {!isDef && (
                          <button
                            type="button"
                            onClick={() => handleSetDefaultSmtp(acc.id, acc.account_name)}
                            style={{
                              padding: '0.3rem 0.6rem',
                              borderRadius: '6px',
                              border: '1px solid var(--border-light)',
                              background: 'var(--bg-primary)',
                              color: 'var(--text-primary)',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.25rem'
                            }}
                            title="Make this the default primary SMTP account"
                          >
                            <Star size={12} /> Set Default
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <button
                          type="button"
                          onClick={() => handleOpenTestModal(acc)}
                          className="btn-action-secondary"
                          style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                          title="Test connection for this server"
                        >
                          <Send size={12} /> Test
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditSmtp(acc)}
                          className="btn-action-secondary"
                          style={{ padding: '0.35rem 0.65rem', fontSize: '0.78rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                          title="Edit SMTP Server"
                        >
                          <Edit3 size={12} /> Edit
                        </button>
                        {smtpAccounts.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteSmtpAccount(acc.id, acc.account_name)}
                            style={{
                              padding: '0.35rem 0.55rem',
                              borderRadius: '6px',
                              border: 'none',
                              background: '#fee2e2',
                              color: '#ef4444',
                              fontSize: '0.78rem',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center'
                            }}
                            title="Delete SMTP Server"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: EMAIL TEMPLATES LIBRARY (SEARCH, MULTI-SELECT, PER-PAGE & VIEWS) */}
      {/* ========================================================================= */}
      {activeTab === 'templates' && visibleTabs.some(vt => vt.id === 'templates') && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          
          {/* TOOLBAR: Filter Tabs, Real-Time Search, Items Per Page & View Mode Toggle */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '1rem',
            padding: '1rem',
            backgroundColor: 'var(--bg-surface)',
            borderRadius: '12px',
            border: '1px solid var(--border-light)'
          }}>
            {/* Category Filter Pills & Branch Scope Filter */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                {[
                  { id: 'all', label: `All (${templates.length})` },
                  { id: 'sales', label: `📊 Sales (${templates.filter(t => t.target_pipeline === 'sales' || t.category === 'Sales Pipeline').length})` },
                  { id: 'recruiter', label: `💼 HR & Recruiter (${templates.filter(t => t.target_pipeline === 'recruiter' || t.category === 'HR & Recruitment').length})` }
                ].map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTemplateFilter(f.id)}
                    style={{
                      padding: '0.45rem 0.85rem',
                      borderRadius: '8px',
                      fontSize: '0.82rem',
                      fontWeight: templateFilter === f.id ? 700 : 500,
                      border: templateFilter === f.id ? '1px solid var(--accent-color)' : '1px solid var(--border-light)',
                      background: templateFilter === f.id ? 'var(--nav-active-bg)' : 'var(--bg-primary)',
                      color: templateFilter === f.id ? 'var(--accent-color)' : 'var(--text-secondary)',
                      cursor: 'pointer'
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Branch Scope Filter Dropdown */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.2rem 0.5rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
                <MapPin size={14} style={{ color: 'var(--text-secondary)' }} />
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Branch:</span>
                <select
                  value={templateBranchFilter}
                  onChange={(e) => setTemplateBranchFilter(e.target.value)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    fontSize: '0.8rem',
                    color: 'var(--text-primary)',
                    fontWeight: 600,
                    cursor: 'pointer',
                    outline: 'none'
                  }}
                >
                  <option value="all">🌐 All Scopes ({templates.length})</option>
                  <option value="All Branches">🌐 All Branches (Global)</option>
                  {branches
                    .map(b => {
                      const bName = b.branch_name || b.name || b.branch_code;
                      if (!bName) return null;
                      return (
                        <option key={b.id || bName} value={bName}>
                          🏢 {bName}
                        </option>
                      );
                    })
                    .filter(Boolean)}
                </select>
              </div>

              {/* 10 CRM Modules Filter Dropdown */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', padding: '0.2rem 0.5rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
                <Filter size={14} style={{ color: 'var(--text-secondary)' }} />
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Module:</span>
                <select
                  value={templateModuleFilter}
                  onChange={(e) => setTemplateModuleFilter(e.target.value)}
                  style={{
                    border: 'none',
                    background: 'transparent',
                    fontSize: '0.8rem',
                    color: 'var(--text-primary)',
                    fontWeight: 600,
                    cursor: 'pointer',
                    outline: 'none'
                  }}
                >
                  <option value="ALL">🧩 All Modules (10)</option>
                  {EMAIL_MODULE_CATEGORIES.map(cat => (
                    <option key={cat.id} value={cat.id}>
                      {cat.icon} {cat.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Search Box, Per-Page Selector & View Mode Switcher */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
              
              {/* Search Input */}
              <div style={{ position: 'relative', width: '260px' }}>
                <Search size={15} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
                <input
                  type="text"
                  placeholder="Search templates, subjects, stages..."
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '0.45rem 2rem 0.45rem 2.2rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    fontSize: '0.84rem',
                    backgroundColor: 'var(--bg-primary)',
                    color: 'var(--text-primary)'
                  }}
                />
                {templateSearch && (
                  <button
                    type="button"
                    onClick={() => setTemplateSearch('')}
                    style={{ position: 'absolute', right: '0.5rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex' }}
                    title="Clear search"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Items Per Page Dropdown */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>Per page:</span>
                <select
                  value={templatePerPage}
                  onChange={(e) => handlePerPageChange(Number(e.target.value))}
                  style={{
                    padding: '0.45rem 0.6rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    backgroundColor: 'var(--bg-primary)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                    cursor: 'pointer'
                  }}
                >
                  <option value={6}>6</option>
                  <option value={10}>10</option>
                  <option value={12}>12</option>
                  <option value={24}>24</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </div>

              {/* View Mode Toggle (Grid vs Table) */}
              <div style={{ display: 'flex', border: '1px solid var(--border-light)', borderRadius: '8px', overflow: 'hidden' }}>
                <button
                  type="button"
                  onClick={() => handleViewModeChange('grid')}
                  style={{
                    padding: '0.45rem 0.65rem',
                    border: 'none',
                    background: templateViewMode === 'grid' ? 'var(--nav-active-bg)' : 'var(--bg-primary)',
                    color: templateViewMode === 'grid' ? 'var(--accent-color)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center'
                  }}
                  title="Grid Cards View"
                >
                  <LayoutGrid size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => handleViewModeChange('table')}
                  style={{
                    padding: '0.45rem 0.65rem',
                    border: 'none',
                    borderLeft: '1px solid var(--border-light)',
                    background: templateViewMode === 'table' ? 'var(--nav-active-bg)' : 'var(--bg-primary)',
                    color: templateViewMode === 'table' ? 'var(--accent-color)' : 'var(--text-secondary)',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center'
                  }}
                  title="Table / Selection List View"
                >
                  <List size={15} />
                </button>
              </div>

              {/* Load Pre-Built Templates Button */}
              <button
                type="button"
                onClick={handleSeedPreBuiltTemplates}
                disabled={seedingTemplates}
                className="btn-action-secondary"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.48rem 0.9rem',
                  fontSize: '0.85rem',
                  borderRadius: '8px',
                  background: 'linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%)',
                  border: '1px solid #bfdbfe',
                  color: '#1d4ed8',
                  fontWeight: 600,
                  cursor: seedingTemplates ? 'not-allowed' : 'pointer'
                }}
                title="Import or restore 20 rich Marketing & HR recruiter templates"
              >
                <Sparkles size={14} style={{ color: '#2563eb' }} />
                <span>{seedingTemplates ? `Importing ${PREBUILT_EMAIL_TEMPLATES.length} Templates...` : `✨ Load Pre-Built (${PREBUILT_EMAIL_TEMPLATES.length})`}</span>
              </button>

              {/* Create Template Button */}
              <button
                type="button"
                onClick={() => handleOpenAddTemplate()}
                className="btn-primary"
                style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.48rem 1rem', fontSize: '0.85rem', borderRadius: '8px' }}
              >
                <Plus size={15} />
                <span>Create Template</span>
              </button>
            </div>
          </div>

          {/* MULTI-SELECTION ACTION BAR */}
          {selectedTemplateIds.length > 0 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0.75rem 1.25rem',
              backgroundColor: '#eff6ff',
              borderRadius: '8px',
              border: '1px solid #bfdbfe',
              color: '#1e40af',
              fontSize: '0.88rem',
              fontWeight: 500,
              flexWrap: 'wrap',
              gap: '0.75rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <CheckSquare size={18} style={{ color: '#2563eb' }} />
                <span>
                  <strong>{selectedTemplateIds.length}</strong> template(s) selected
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={handleSelectAllVisible}
                  style={{ padding: '0.3rem 0.65rem', borderRadius: '4px', border: '1px solid #93c5fd', backgroundColor: '#fff', color: '#1e40af', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}
                >
                  Select Page ({paginatedTemplates.length})
                </button>

                <button
                  type="button"
                  onClick={handleSelectAllFiltered}
                  style={{ padding: '0.3rem 0.65rem', borderRadius: '4px', border: '1px solid #93c5fd', backgroundColor: '#fff', color: '#1e40af', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}
                >
                  Select All Filtered ({filteredTemplates.length})
                </button>

                <button
                  type="button"
                  onClick={handleClearSelection}
                  style={{ padding: '0.3rem 0.65rem', borderRadius: '4px', border: '1px solid #93c5fd', backgroundColor: '#fff', color: '#64748b', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}
                >
                  Clear Selection
                </button>

                <button
                  type="button"
                  onClick={handleBulkDelete}
                  disabled={deletingBulkTemplates}
                  style={{
                    padding: '0.3rem 0.85rem',
                    borderRadius: '4px',
                    border: 'none',
                    backgroundColor: '#ef4444',
                    color: '#fff',
                    fontSize: '0.78rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.3rem'
                  }}
                >
                  <Trash2 size={13} />
                  <span>{deletingBulkTemplates ? 'Deleting...' : `Delete Selected (${selectedTemplateIds.length})`}</span>
                </button>
              </div>
            </div>
          )}

          {/* EMPTY STATE */}
          {filteredTemplates.length === 0 && (
            <div className="card" style={{ padding: '3.5rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
              <Mail size={42} style={{ opacity: 0.3, margin: '0 auto 0.75rem auto' }} />
              <div style={{ fontSize: '1rem', fontWeight: 600, marginBottom: '0.25rem' }}>No Email Templates Found</div>
              <div style={{ fontSize: '0.82rem' }}>
                {templateSearch ? `No templates matched "${templateSearch}". Try clearing your search.` : 'Click "Create Template" to add your first email template.'}
              </div>
            </div>
          )}

          {/* 1. GRID CARDS VIEW */}
          {filteredTemplates.length > 0 && templateViewMode === 'grid' && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
              {paginatedTemplates.map(tpl => {
                const isSelected = selectedTemplateIds.includes(tpl.id);
                const isMarketing = tpl.template_type === 'marketing' || !!tpl.cta_button_text;

                return (
                  <div
                    key={tpl.id}
                    className="card"
                    style={{
                      padding: '1.25rem',
                      borderRadius: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      gap: '1rem',
                      border: isSelected ? '2px solid var(--accent-color, #2563eb)' : '1px solid var(--border-light)',
                      backgroundColor: isSelected ? 'var(--nav-active-bg, rgba(37,99,235,0.02))' : 'var(--bg-surface)',
                      transition: 'all 0.15s'
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.6rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => handleToggleSelectTemplate(tpl.id)}
                            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', color: isSelected ? 'var(--accent-color, #2563eb)' : 'var(--text-secondary)' }}
                            title={isSelected ? "Deselect" : "Select"}
                          >
                            {isSelected ? <CheckSquare size={17} /> : <Square size={17} />}
                          </button>

                          {/* Branch Scope Pill */}
                          <span style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '0.15rem 0.5rem',
                            borderRadius: '6px',
                            background: tpl.branch && tpl.branch !== 'All Branches' ? '#fef3c7' : '#f1f5f9',
                            color: tpl.branch && tpl.branch !== 'All Branches' ? '#92400e' : '#475569',
                            border: tpl.branch && tpl.branch !== 'All Branches' ? '1px solid #fde68a' : '1px solid #cbd5e1',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.25rem'
                          }}>
                            {tpl.branch && tpl.branch !== 'All Branches' ? `🏢 ${tpl.branch}` : '🌐 All Branches'}
                          </span>

                          {/* Client Pill (if master admin or present) */}
                          {(isMasterAdmin || tpl.client_name) && (
                            <span style={{
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              padding: '0.15rem 0.45rem',
                              borderRadius: '6px',
                              background: '#ede9fe',
                              color: '#6d28d9',
                              border: '1px solid #ddd6fe'
                            }}>
                              👑 {tpl.client_name || getActiveComp()}
                            </span>
                          )}

                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: '0.15rem 0.5rem',
                            borderRadius: '6px',
                            background: tpl.target_pipeline === 'recruiter' ? '#fdf2f8' : '#eff6ff',
                            color: tpl.target_pipeline === 'recruiter' ? '#db2777' : '#2563eb',
                            border: tpl.target_pipeline === 'recruiter' ? '1px solid #fbcfe8' : '1px solid #bfdbfe'
                          }}>
                            {tpl.target_pipeline === 'recruiter' ? 'HR & Recruiter' : 'Sales Pipeline'}
                          </span>

                          {/* Design Preset Badge */}
                          {(() => {
                            const pId = tpl.design_preset || (isMarketing ? 'marketing' : 'plain');
                            const matchedPreset = DESIGN_PRESETS.find(p => p.id === pId);
                            return (
                              <span style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                padding: '0.15rem 0.5rem',
                                borderRadius: '6px',
                                background: isMarketing ? '#f3e8ff' : '#f3f4f6',
                                color: isMarketing ? '#7e22ce' : '#4b5563',
                                border: isMarketing ? '1px solid #e9d5ff' : '1px solid #e5e7eb'
                              }}>
                                {matchedPreset ? `${matchedPreset.icon} ${matchedPreset.name}` : (isMarketing ? '🎨 Marketing Design' : '📄 Plain Business')}
                              </span>
                            );
                          })()}
                        </div>

                        <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                          Stage: <strong>{tpl.target_stage}</strong>
                        </span>
                      </div>

                      <h4 style={{ fontSize: '1rem', fontWeight: 700, margin: '0 0 0.25rem 0', color: 'var(--text-primary)' }}>
                        {tpl.template_name}
                      </h4>

                      {/* Promo Deal Voucher Code Pill */}
                      {tpl.coupon_code && (
                        <div style={{ marginTop: '0.2rem', marginBottom: '0.45rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.2rem 0.6rem', borderRadius: '6px', background: '#fffbeb', border: '1px dashed #d97706', color: '#b45309', fontSize: '0.74rem', fontWeight: 700 }}>
                          <span>🎟️ Promo Voucher:</span>
                          <span style={{ letterSpacing: '1px', fontFamily: 'monospace' }}>{tpl.coupon_code}</span>
                        </div>
                      )}

                      {tpl.badge_text && (
                        <div style={{ fontSize: '0.74rem', fontWeight: 600, color: '#4f46e5', marginBottom: '0.25rem' }}>
                          {tpl.badge_text}
                        </div>
                      )}

                      {tpl.hero_headline && (
                        <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.35rem', lineHeight: 1.3 }}>
                          {tpl.hero_headline}
                        </div>
                      )}

                      <div style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--accent-color)', marginBottom: '0.5rem' }}>
                        Subject: {tpl.subject}
                      </div>

                      <div style={{
                        fontSize: '0.8rem',
                        color: 'var(--text-secondary)',
                        backgroundColor: 'var(--bg-primary)',
                        padding: '0.65rem',
                        borderRadius: '8px',
                        maxHeight: '120px',
                        overflowY: 'auto',
                        whiteSpace: 'pre-wrap',
                        lineHeight: 1.45,
                        border: '1px solid var(--border-light)'
                      }}>
                        {tpl.design_preset === 'custom_html' && tpl.html_content ? (
                          <div style={{ fontFamily: 'monospace', fontSize: '0.74rem', color: '#6366f1' }}>
                            [💻 Raw Custom HTML Code: {tpl.html_content.slice(0, 150)}...]
                          </div>
                        ) : tpl.message_body}
                      </div>

                      {/* CTA Action Button Preview */}
                      {tpl.cta_button_text && (
                        <div style={{ marginTop: '0.65rem', display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <span style={{
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            padding: '0.3rem 0.75rem',
                            borderRadius: '6px',
                            backgroundColor: tpl.cta_button_color || '#2563eb',
                            color: '#ffffff',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            boxShadow: '0 2px 4px rgba(0,0,0,0.1)'
                          }}>
                            <MousePointer size={12} />
                            <span>{tpl.cta_button_text}</span>
                          </span>
                          {tpl.cta_button_url && (
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={tpl.cta_button_url}>
                              🔗 {tpl.cta_button_url}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.5rem', paddingTop: '0.75rem', borderTop: '1px solid var(--border-light)' }}>
                      <button
                        type="button"
                        onClick={() => handleOpenEditTemplate(tpl)}
                        className="btn-action-secondary"
                        style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', padding: '0.35rem 0.75rem', fontSize: '0.78rem' }}
                      >
                        <Edit3 size={13} />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyTemplate(tpl)}
                        disabled={duplicatingTemplateId === tpl.id}
                        className="btn-action-secondary"
                        style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', padding: '0.35rem 0.75rem', fontSize: '0.78rem', cursor: duplicatingTemplateId === tpl.id ? 'not-allowed' : 'pointer' }}
                        title="Duplicate / Copy this template"
                      >
                        <Copy size={13} />
                        <span>{duplicatingTemplateId === tpl.id ? 'Copying...' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTemplate(tpl.id)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.3rem',
                          padding: '0.35rem 0.75rem',
                          fontSize: '0.78rem',
                          background: '#fee2e2',
                          color: '#b91c1c',
                          border: '1px solid #fecaca',
                          borderRadius: '6px',
                          cursor: 'pointer'
                        }}
                      >
                        <Trash2 size={13} />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 2. TABLE / SELECTION LIST VIEW (MANDATORY LEAD DATA COLUMN RESIZING PATTERN) */}
          {filteredTemplates.length > 0 && templateViewMode === 'table' && (
            <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 320px)', minHeight: '380px', border: '1px solid var(--border-light)', borderRadius: '10px 10px 0 0', backgroundColor: 'var(--bg-surface)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', tableLayout: 'fixed' }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <tr style={{ borderBottom: '2px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', textAlign: 'left', color: 'var(--text-secondary)' }}>
                    
                    {/* Checkbox Header */}
                    <th style={{ width: `${emailColWidths.select}px`, padding: '0.75rem 0.6rem', textAlign: 'center', position: 'relative' }}>
                      <button
                        type="button"
                        onClick={handleSelectAllVisible}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: paginatedTemplates.every(t => selectedTemplateIds.includes(t.id)) ? 'var(--accent-color, #2563eb)' : 'var(--text-secondary)' }}
                        title="Toggle Select Page"
                      >
                        {paginatedTemplates.length > 0 && paginatedTemplates.every(t => selectedTemplateIds.includes(t.id)) ? <CheckSquare size={16} /> : <Square size={16} />}
                      </button>
                      <div
                        onMouseDown={(e) => handleColumnResizeMouseDown(e, 'select')}
                        onDoubleClick={() => handleResetColumnWidth('select')}
                        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '5px', cursor: 'col-resize', userSelect: 'none', touchAction: 'none', backgroundColor: resizingCol === 'select' ? 'var(--accent-color, #2563eb)' : 'transparent' }}
                      />
                    </th>

                    {/* Template Name Header */}
                    <th style={{ width: `${emailColWidths.name}px`, padding: '0.75rem', position: 'relative', fontWeight: 600 }}>
                      Template Name
                      <div
                        onMouseDown={(e) => handleColumnResizeMouseDown(e, 'name')}
                        onDoubleClick={() => handleResetColumnWidth('name')}
                        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '5px', cursor: 'col-resize', userSelect: 'none', touchAction: 'none', backgroundColor: resizingCol === 'name' ? 'var(--accent-color, #2563eb)' : 'transparent' }}
                        title="Drag to resize, double-click to reset"
                      />
                    </th>

                    {/* Pipeline / Category Header */}
                    <th style={{ width: `${emailColWidths.category}px`, padding: '0.75rem', position: 'relative', fontWeight: 600 }}>
                      Pipeline
                      <div
                        onMouseDown={(e) => handleColumnResizeMouseDown(e, 'category')}
                        onDoubleClick={() => handleResetColumnWidth('category')}
                        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '5px', cursor: 'col-resize', userSelect: 'none', touchAction: 'none', backgroundColor: resizingCol === 'category' ? 'var(--accent-color, #2563eb)' : 'transparent' }}
                        title="Drag to resize, double-click to reset"
                      />
                    </th>

                    {/* Branch Scope Header (Mandatory Lead Data Pattern) */}
                    <th style={{ width: `${emailColWidths.branch}px`, padding: '0.75rem', position: 'relative', fontWeight: 600 }}>
                      Branch Scope
                      <div
                        onMouseDown={(e) => handleColumnResizeMouseDown(e, 'branch')}
                        onDoubleClick={() => handleResetColumnWidth('branch')}
                        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '5px', cursor: 'col-resize', userSelect: 'none', touchAction: 'none', backgroundColor: resizingCol === 'branch' ? 'var(--accent-color, #2563eb)' : 'transparent' }}
                        title="Drag to resize, double-click to reset"
                      />
                    </th>

                    {/* Target Stage Header */}
                    <th style={{ width: `${emailColWidths.stage}px`, padding: '0.75rem', position: 'relative', fontWeight: 600 }}>
                      Target Stage
                      <div
                        onMouseDown={(e) => handleColumnResizeMouseDown(e, 'stage')}
                        onDoubleClick={() => handleResetColumnWidth('stage')}
                        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '5px', cursor: 'col-resize', userSelect: 'none', touchAction: 'none', backgroundColor: resizingCol === 'stage' ? 'var(--accent-color, #2563eb)' : 'transparent' }}
                        title="Drag to resize, double-click to reset"
                      />
                    </th>

                    {/* Subject Header */}
                    <th style={{ width: `${emailColWidths.subject}px`, padding: '0.75rem', position: 'relative', fontWeight: 600 }}>
                      Subject Line
                      <div
                        onMouseDown={(e) => handleColumnResizeMouseDown(e, 'subject')}
                        onDoubleClick={() => handleResetColumnWidth('subject')}
                        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '5px', cursor: 'col-resize', userSelect: 'none', touchAction: 'none', backgroundColor: resizingCol === 'subject' ? 'var(--accent-color, #2563eb)' : 'transparent' }}
                        title="Drag to resize, double-click to reset"
                      />
                    </th>

                    {/* Preview Header */}
                    <th style={{ width: `${emailColWidths.preview}px`, padding: '0.75rem', position: 'relative', fontWeight: 600 }}>
                      Message Preview
                      <div
                        onMouseDown={(e) => handleColumnResizeMouseDown(e, 'preview')}
                        onDoubleClick={() => handleResetColumnWidth('preview')}
                        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '5px', cursor: 'col-resize', userSelect: 'none', touchAction: 'none', backgroundColor: resizingCol === 'preview' ? 'var(--accent-color, #2563eb)' : 'transparent' }}
                        title="Drag to resize, double-click to reset"
                      />
                    </th>

                    {/* Actions Header */}
                    <th style={{ width: `${emailColWidths.actions}px`, padding: '0.75rem', position: 'relative', fontWeight: 600, textAlign: 'center' }}>
                      Actions
                      <div
                        onMouseDown={(e) => handleColumnResizeMouseDown(e, 'actions')}
                        onDoubleClick={() => handleResetColumnWidth('actions')}
                        style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: '5px', cursor: 'col-resize', userSelect: 'none', touchAction: 'none', backgroundColor: resizingCol === 'actions' ? 'var(--accent-color, #2563eb)' : 'transparent' }}
                        title="Drag to resize, double-click to reset"
                      />
                    </th>
                  </tr>
                </thead>

                <tbody>
                  {paginatedTemplates.map((tpl) => {
                    const isSelected = selectedTemplateIds.includes(tpl.id);
                    const isMarketing = tpl.template_type === 'marketing' || !!tpl.cta_button_text;
                    const pId = tpl.design_preset || (isMarketing ? 'marketing' : 'plain');
                    const matchedPreset = DESIGN_PRESETS.find(p => p.id === pId);

                    return (
                      <tr
                        key={tpl.id}
                        style={{
                          borderBottom: '1px solid var(--border-light)',
                          backgroundColor: isSelected ? 'var(--nav-active-bg, rgba(37,99,235,0.03))' : 'transparent',
                          transition: 'background-color 0.12s'
                        }}
                      >
                        {/* Checkbox Cell */}
                        <td style={{ padding: '0.75rem 0.6rem', textAlign: 'center' }}>
                          <button
                            type="button"
                            onClick={() => handleToggleSelectTemplate(tpl.id)}
                            style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', color: isSelected ? 'var(--accent-color, #2563eb)' : 'var(--text-secondary)' }}
                          >
                            {isSelected ? <CheckSquare size={16} /> : <Square size={16} />}
                          </button>
                        </td>

                        {/* Name Cell */}
                        <td style={{ padding: '0.75rem', fontWeight: 600, color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={tpl.template_name}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'nowrap' }}>
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{tpl.template_name}</span>
                            <span style={{
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              padding: '0.1rem 0.35rem',
                              borderRadius: '4px',
                              background: isMarketing ? '#f3e8ff' : '#f3f4f6',
                              color: isMarketing ? '#7e22ce' : '#4b5563',
                              flexShrink: 0
                            }}>
                              {matchedPreset ? `${matchedPreset.icon} ${matchedPreset.name.split(' ')[0]}` : (isMarketing ? '🎨 Mkt' : '📄 Plain')}
                            </span>
                          </div>
                        </td>

                        {/* Pipeline Cell */}
                        <td style={{ padding: '0.75rem' }}>
                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            padding: '0.15rem 0.5rem',
                            borderRadius: '6px',
                            background: tpl.target_pipeline === 'recruiter' ? '#fdf2f8' : '#eff6ff',
                            color: tpl.target_pipeline === 'recruiter' ? '#db2777' : '#2563eb',
                            border: tpl.target_pipeline === 'recruiter' ? '1px solid #fbcfe8' : '1px solid #bfdbfe'
                          }}>
                            {tpl.target_pipeline === 'recruiter' ? 'HR & Recruiter' : 'Sales'}
                          </span>
                        </td>

                        {/* Branch Scope Cell */}
                        <td style={{ padding: '0.75rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            padding: '0.15rem 0.5rem',
                            borderRadius: '6px',
                            background: tpl.branch && tpl.branch !== 'All Branches' ? '#fef3c7' : '#f1f5f9',
                            color: tpl.branch && tpl.branch !== 'All Branches' ? '#92400e' : '#475569',
                            border: tpl.branch && tpl.branch !== 'All Branches' ? '1px solid #fde68a' : '1px solid #cbd5e1'
                          }}>
                            {tpl.branch && tpl.branch !== 'All Branches' ? `🏢 ${tpl.branch}` : '🌐 All Branches'}
                          </span>
                        </td>

                        {/* Target Stage Cell */}
                        <td style={{ padding: '0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          <strong>{tpl.target_stage}</strong>
                        </td>

                        {/* Subject Cell */}
                        <td style={{ padding: '0.75rem', color: 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={tpl.subject}>
                          {tpl.subject}
                        </td>

                        {/* Body Preview Cell */}
                        <td style={{ padding: '0.75rem', color: 'var(--text-secondary)', fontSize: '0.8rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={tpl.message_body}>
                          {tpl.coupon_code ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', color: '#b45309', fontWeight: 700, marginRight: '0.4rem', background: '#fffbeb', padding: '0.1rem 0.35rem', borderRadius: '4px', border: '1px dashed #d97706', fontSize: '0.72rem' }}>
                              🎟️ {tpl.coupon_code}
                            </span>
                          ) : null}
                          {tpl.cta_button_text ? (
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', color: tpl.cta_button_color || '#2563eb', fontWeight: 600, marginRight: '0.4rem' }}>
                              [🔘 {tpl.cta_button_text}]
                            </span>
                          ) : null}
                          {tpl.design_preset === 'custom_html' && tpl.html_content ? `[HTML: ${tpl.html_content.slice(0, 60)}...]` : (tpl.message_body ? tpl.message_body.replace(/\n/g, ' ').slice(0, 100) : '—')}
                        </td>

                        {/* Actions Cell */}
                        <td style={{ padding: '0.75rem', textAlign: 'center' }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem' }}>
                            <button
                              type="button"
                              onClick={() => handleOpenEditTemplate(tpl)}
                              style={{ padding: '0.28rem 0.55rem', borderRadius: '4px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.75rem', fontWeight: 600, cursor: 'pointer' }}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopyTemplate(tpl)}
                              disabled={duplicatingTemplateId === tpl.id}
                              style={{ padding: '0.28rem 0.55rem', borderRadius: '4px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.75rem', fontWeight: 600, cursor: duplicatingTemplateId === tpl.id ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                              title="Duplicate / Copy this template"
                            >
                              <Copy size={12} />
                              <span>{duplicatingTemplateId === tpl.id ? '...' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteTemplate(tpl.id)}
                              style={{ padding: '0.28rem 0.45rem', borderRadius: '4px', border: 'none', backgroundColor: '#fee2e2', color: '#ef4444', fontSize: '0.75rem', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
                              title="Delete Template"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* PAGINATION NAVIGATION BAR (Config Master StandardTablePagination) */}
          {filteredTemplates.length > 0 && (
            <StandardTablePagination
              currentPage={templatePage}
              totalRecords={filteredTemplates.length}
              pageSize={templatePerPage}
              onPageChange={setTemplatePage}
              onPageSizeChange={handlePerPageChange}
              style={{
                marginTop: templateViewMode === 'grid' ? '0.75rem' : 0,
                borderRadius: templateViewMode === 'table' ? '0 0 10px 10px' : '10px',
                border: '1px solid var(--border-light)',
                borderTop: templateViewMode === 'table' ? 'none' : '1px solid var(--border-light)'
              }}
            />
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: STAGE-BASED AUTOMATION RULES */}
      {/* ========================================================================= */}
      {/* TAB 3: STAGE-BASED AUTOMATION RULES (10 CRM MODULES - WHATSAPP PARITY) */}
      {/* ========================================================================= */}
      {activeTab === 'automations' && visibleTabs.some(vt => vt.id === 'automations') && (() => {
        const filteredEmailAutomations = automations.filter(auto => {
          const parsedStage = parseEmailAutomationStage(auto.stage_name || auto.stage_id || auto.stage_label || '', auto.pipeline);
          const catMeta = getEmailCategoryMeta(parsedStage.moduleId);
          if (autoSearch.trim()) {
            const q = autoSearch.toLowerCase().trim();
            const tplObj = templates.find(t => t.id === auto.template_id);
            const hay = `${auto.name || ''} ${parsedStage.stageLabel} ${catMeta.label} ${auto.company || ''} ${tplObj?.template_name || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          if (autoModuleFilter !== 'ALL' && parsedStage.moduleId !== autoModuleFilter) return false;
          if (autoCompanyFilter !== 'ALL' && String(auto.company || 'All').toLowerCase() !== autoCompanyFilter.toLowerCase()) return false;
          if (autoStatusFilter === 'ACTIVE' && auto.is_active === false) return false;
          if (autoStatusFilter === 'PAUSED' && auto.is_active !== false) return false;
          if (autoFrequencyFilter !== 'ALL' && String(auto.frequency || 'Once').toLowerCase() !== autoFrequencyFilter.toLowerCase()) return false;
          return true;
        });

        const paginatedEmailAutos = autoPageSize === 100000
          ? filteredEmailAutomations
          : filteredEmailAutomations.slice((autoPage - 1) * autoPageSize, autoPage * autoPageSize);

        return (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '0 0 0.25rem 0', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Repeat size={20} color="#2563eb" />
                Stage-Based Email Automation Rules
              </h2>
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Map your visual HTML templates across all 10 CRM modules with recipient priority and scheduled triggers.
              </p>
            </div>
            <button 
              type="button"
              onClick={handleOpenCreateAuto}
              style={{
                padding: '0.58rem 1.2rem',
                background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                color: 'white',
                border: 'none',
                borderRadius: '8px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                fontWeight: 700,
                fontSize: '0.88rem',
                boxShadow: '0 3px 10px rgba(37, 99, 235, 0.25)'
              }}
            >
              <Plus size={18} /> Add New Rule
            </button>
          </div>

          {/* Modal Form (Synced with WhatsApp Official) */}
          {showAutoForm && (() => {
            const activeCatMeta = getEmailCategoryMeta(autoModule);
            const moduleRecipientOpts = getEmailRecipientsForCategory(autoModule);
            const moduleStageOpts = EMAIL_AUTOMATION_MODULE_STAGES[autoModule] || [];
            const modalTemplates = templates.filter(tpl => {
              if (tpl.id === currentAuto.template_id) return true;
              const tplCompOk = !currentAuto.company || currentAuto.company === 'All' || !tpl.branch || tpl.branch === 'All Branches' || tpl.branch === currentAuto.company || tpl.client_name === currentAuto.company;
              if (showAllAutoCategoryTemplates) return tplCompOk;
              const mappedMod = mapTemplateToEmailModuleId(tpl);
              return tplCompOk && (mappedMod === autoModule || (autoModule === 'leads' && mappedMod === 'general'));
            });
            const selectedTplObj = templates.find(t => t.id === currentAuto.template_id) || null;
            const compiledPreview = selectedTplObj ? compileEmailTemplateHtml({
              template: selectedTplObj,
              data: { name: 'Valued Partner', company: currentAuto.company === 'All' ? 'New Swan Group' : currentAuto.company, phone: '+91 98765 43210', lead_ref_id: 'CRM-101' },
              companyName: 'New Swan Group',
              senderName: 'CRM Messaging Team'
            }) : null;

            return (
              <div
                style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(3px)', zIndex: 99999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
                onClick={() => setShowAutoForm(false)}
              >
                <div
                  style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '12px', width: '100%', maxWidth: '740px', maxHeight: '92vh', overflowY: 'auto', boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)', border: '1px solid var(--border-light)' }}
                  onClick={e => e.stopPropagation()}
                >
                  <div style={{ padding: '1.15rem 1.5rem', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-primary)' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <div style={{ width: '34px', height: '34px', borderRadius: '8px', backgroundColor: 'rgba(37,99,235,0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb' }}>
                        <Zap size={18} />
                      </div>
                      <div>
                        <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700 }}>{currentAuto.id ? 'Edit' : 'New'} Email Automation Rule</h3>
                        <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          Multi-module trigger configuration synced with Email Templates Library
                        </p>
                      </div>
                    </div>
                    <button type="button" onClick={() => setShowAutoForm(false)} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer' }}><X size={18} /></button>
                  </div>

                  <div style={{ padding: '1.35rem 1.5rem' }}>
                    {/* 1. Target CRM Module Selector */}
                    <div style={{ marginBottom: '1.15rem' }}>
                      <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'flex', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                        <span>1. Target CRM Module / Category</span>
                        <span style={{ fontSize: '0.74rem', color: activeCatMeta.color }}>{activeCatMeta.icon} {activeCatMeta.label}</span>
                      </label>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
                        {EMAIL_MODULE_CATEGORIES.map(cat => {
                          const isAct = autoModule === cat.id;
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() => handleSelectAutoModule(cat.id)}
                              style={{
                                display: 'inline-flex', alignItems: 'center', gap: '0.35rem', padding: '0.38rem 0.68rem', borderRadius: '8px', fontSize: '0.76rem',
                                fontWeight: isAct ? 700 : 500, cursor: 'pointer',
                                border: isAct ? `1.5px solid ${cat.color}` : '1px solid var(--border-light)',
                                backgroundColor: isAct ? `${cat.color}18` : 'var(--bg-primary)',
                                color: isAct ? cat.color : 'var(--text-primary)'
                              }}
                            >
                              <span>{cat.icon}</span>
                              <span>{cat.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1.15rem' }}>
                      <div>
                        <label style={{ fontSize: '0.84rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>Company / Branch</label>
                        <select value={currentAuto.company || 'All'} onChange={e => setCurrentAuto({ ...currentAuto, company: e.target.value })} style={{ width: '100%', padding: '0.58rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
                          <option value="All">All Companies</option>
                          <option value="NSMLR">NSMLR Only</option>
                          <option value="NSTLP">NSTLP Only</option>
                          {branches.filter(b => b.branch_name && b.branch_name !== 'NSMLR' && b.branch_name !== 'NSTLP').map(b => (
                            <option key={b.id || b.branch_name} value={b.branch_name}>{b.branch_name}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={{ fontSize: '0.84rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>Status</label>
                        <select value={currentAuto.is_active ? 'active' : 'inactive'} onChange={e => setCurrentAuto({ ...currentAuto, is_active: e.target.value === 'active' })} style={{ width: '100%', padding: '0.58rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: currentAuto.is_active ? '#16a34a' : '#ef4444', fontWeight: 600 }}>
                          <option value="active">Active (Sending)</option>
                          <option value="inactive">Paused (Inactive)</option>
                        </select>
                      </div>

                      <div style={{ gridColumn: 'span 2' }}>
                        <label style={{ fontSize: '0.84rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>
                          {activeCatMeta.icon} If {activeCatMeta.label} reaches Stage / Trigger Event:
                        </label>
                        {autoModule === 'leads' ? (
                          <select value={autoRawStage} onChange={e => handleSelectAutoRawStage(e.target.value)} style={{ width: '100%', padding: '0.58rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
                            <option value="">Select Lead Stage</option>
                            {autoRawStage && !stages.some(st => st.substages?.some((sub, j) => {
                              const stageNum = stages.indexOf(st) + 1;
                              const cleanStageName = (st.name || '').replace(/^\d+\s*-\s*/, '');
                              const subNum = String(j + 1).padStart(2, '0');
                              const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
                              const val = sub.startsWith(prefix) ? sub : `${prefix}${sub.includes('>') ? sub.split('>').pop() : sub}`;
                              return val === autoRawStage;
                            })) && <option value={autoRawStage}>{autoRawStage}</option>}
                            {stages.map((stageObj, i) => {
                              const stageNum = i + 1;
                              const cleanStageName = (stageObj.name || '').replace(/^\d+\s*-\s*/, '');
                              return (
                                <optgroup key={`email-stage-${i}`} label={stageObj.name}>
                                  {(stageObj.substages || []).map((sub, j) => {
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
                          <select value={autoRawStage} onChange={e => handleSelectAutoRawStage(e.target.value)} style={{ width: '100%', padding: '0.58rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
                            <option value="">Select {activeCatMeta.label} Stage / Event</option>
                            {autoRawStage && !moduleStageOpts.includes(autoRawStage) && <option value={autoRawStage}>{autoRawStage}</option>}
                            {moduleStageOpts.map(st => <option key={st} value={st}>{st}</option>)}
                          </select>
                        )}
                      </div>

                      <div style={{ gridColumn: 'span 2' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem', flexWrap: 'wrap', gap: '0.5rem' }}>
                          <label style={{ fontSize: '0.84rem', fontWeight: 600, margin: 0 }}>
                            Send Email Template: <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>({modalTemplates.length} matching)</span>
                          </label>
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                            <input type="checkbox" checked={showAllAutoCategoryTemplates} onChange={e => setShowAllAutoCategoryTemplates(e.target.checked)} />
                            <span>Show templates from all 10 categories</span>
                          </label>
                        </div>
                        <select value={currentAuto.template_id || ''} onChange={e => setCurrentAuto({ ...currentAuto, template_id: e.target.value })} style={{ width: '100%', padding: '0.58rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
                          <option value="">-- Select Email Template --</option>
                          {modalTemplates.map(tpl => (
                            <option key={tpl.id} value={tpl.id}>
                              {tpl.template_name} ({tpl.category || tpl.branch || 'All'})
                            </option>
                          ))}
                        </select>
                        {selectedTplObj && compiledPreview && (
                          <div style={{ marginTop: '0.6rem', padding: '0.7rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
                            <div style={{ fontSize: '0.76rem', fontWeight: 700, marginBottom: '0.35rem', color: '#2563eb' }}>
                              Subject: {compiledPreview.subject}
                            </div>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', maxHeight: '72px', overflow: 'hidden', whiteSpace: 'pre-wrap' }}>
                              {compiledPreview.text?.slice(0, 240) || selectedTplObj.message_body?.slice(0, 240)}
                            </div>
                          </div>
                        )}
                      </div>

                      <div>
                        <label style={{ fontSize: '0.84rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>Target Recipient Email Priority:</label>
                        <select value={autoRecipient} onChange={e => handleSelectAutoRecipient(e.target.value)} style={{ width: '100%', padding: '0.58rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
                          {moduleRecipientOpts.map(r => (
                            <option key={r.id} value={r.id}>{r.icon} {r.label}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={{ fontSize: '0.84rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>Frequency:</label>
                        <select value={currentAuto.frequency || 'Once'} onChange={e => setCurrentAuto({ ...currentAuto, frequency: e.target.value })} style={{ width: '100%', padding: '0.58rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
                          <option value="Once">Send Once (On Entry)</option>
                          <option value="Daily">Daily (Every 24 Hours)</option>
                          <option value="Weekly">Weekly (Every 7 Days)</option>
                          <option value="Monthly">Monthly (Every 30 Days)</option>
                          <option value="Quarterly">Quarterly (Every 90 Days)</option>
                        </select>
                      </div>

                      <div style={{ gridColumn: 'span 2' }}>
                        <label style={{ fontSize: '0.84rem', fontWeight: 600, display: 'block', marginBottom: '0.35rem' }}>SMTP Server Override (Optional):</label>
                        <select value={currentAuto.smtp_account_id || ''} onChange={e => setCurrentAuto({ ...currentAuto, smtp_account_id: e.target.value })} style={{ width: '100%', padding: '0.58rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
                          <option value="">Use Default Workspace SMTP Server</option>
                          {smtpAccounts.map(acc => (
                            <option key={acc.id} value={acc.id}>{acc.account_name} ({acc.from_email || acc.username})</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', borderTop: '1px solid var(--border-light)', paddingTop: '1rem' }}>
                      <button type="button" onClick={() => setShowAutoForm(false)} style={{ padding: '0.55rem 1.2rem', background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-light)', borderRadius: '6px', cursor: 'pointer', fontWeight: 500 }}>Cancel</button>
                      <button type="button" onClick={handleSaveAutomation} disabled={saving} style={{ padding: '0.55rem 1.4rem', background: 'var(--accent-color, #2563eb)', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 700 }}>
                        {saving ? 'Saving...' : (currentAuto.id ? 'Update Rule' : 'Save Rule')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Toolbar Filters */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', alignItems: 'center', marginBottom: '1rem', padding: '0.85rem 1rem', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)' }}>
            <div style={{ position: 'relative', flex: '1 1 220px' }}>
              <Search size={14} style={{ position: 'absolute', left: '0.7rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
              <input
                type="text"
                placeholder="Search stage, module, template, company..."
                value={autoSearch}
                onChange={e => { setAutoSearch(e.target.value); setAutoPage(1); }}
                style={{ width: '100%', padding: '0.45rem 0.7rem 0.45rem 2.1rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.84rem' }}
              />
            </div>

            <select value={autoModuleFilter} onChange={e => { setAutoModuleFilter(e.target.value); setAutoPage(1); }} style={{ padding: '0.45rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem', fontWeight: 600 }}>
              <option value="ALL">All Modules (10)</option>
              {EMAIL_MODULE_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
            </select>

            <select value={autoCompanyFilter} onChange={e => { setAutoCompanyFilter(e.target.value); setAutoPage(1); }} style={{ padding: '0.45rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem' }}>
              <option value="ALL">All Companies</option>
              <option value="All">Universal (All)</option>
              <option value="NSMLR">NSMLR</option>
              <option value="NSTLP">NSTLP</option>
            </select>

            <select value={autoStatusFilter} onChange={e => { setAutoStatusFilter(e.target.value); setAutoPage(1); }} style={{ padding: '0.45rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem' }}>
              <option value="ALL">All Statuses</option>
              <option value="ACTIVE">🟢 Active Only</option>
              <option value="PAUSED">⚪ Paused Only</option>
            </select>

            <select value={autoFrequencyFilter} onChange={e => { setAutoFrequencyFilter(e.target.value); setAutoPage(1); }} style={{ padding: '0.45rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem' }}>
              <option value="ALL">All Frequencies</option>
              <option value="Once">Once</option>
              <option value="Daily">Daily</option>
              <option value="Weekly">Weekly</option>
              <option value="Monthly">Monthly</option>
              <option value="Quarterly">Quarterly</option>
            </select>

            {(autoSearch || autoModuleFilter !== 'ALL' || autoCompanyFilter !== 'ALL' || autoStatusFilter !== 'ALL' || autoFrequencyFilter !== 'ALL') && (
              <button
                type="button"
                onClick={() => { setAutoSearch(''); setAutoModuleFilter('ALL'); setAutoCompanyFilter('ALL'); setAutoStatusFilter('ALL'); setAutoFrequencyFilter('ALL'); setAutoPage(1); }}
                style={{ padding: '0.42rem 0.7rem', borderRadius: '6px', border: '1px dashed var(--border-light)', background: 'transparent', fontSize: '0.8rem', cursor: 'pointer' }}
              >
                Reset
              </button>
            )}

            <TableViewToggle view={autoTableView} onChange={setAutoTableView} />
          </div>

          {/* Rules Table */}
          <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 340px)', minHeight: '280px', borderRadius: '8px 8px 0 0', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}>
            <MobileTableView id="EmailConfig-Automations-1" view={autoTableView} hideToggle={true}>
              <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', tableLayout: 'fixed' }}>
                <thead style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                  <tr style={{ borderBottom: '1px solid var(--border-light)' }}>
                    {[
                      { key: 'company', label: 'Company' },
                      { key: 'stage', label: 'Module & Target Stage' },
                      { key: 'template', label: 'Template Assigned' },
                      { key: 'frequency', label: 'Frequency' },
                      { key: 'status', label: 'Status' },
                      { key: 'actions', label: 'Actions', align: 'right' }
                    ].map(col => (
                      <th
                        key={col.key}
                        style={{
                          width: autoColWidths[col.key] || 150,
                          position: 'relative',
                          padding: '0.9rem 1rem',
                          fontSize: '0.85rem',
                          fontWeight: 600,
                          color: 'var(--text-secondary)',
                          textAlign: col.align || 'left',
                          userSelect: 'none',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {col.label}
                        <div
                          onMouseDown={(e) => handleAutoColResizeMouseDown(e, col.key)}
                          onDoubleClick={() => handleResetAutoColWidth(col.key)}
                          title="Drag to resize, double click to reset"
                          style={{ position: 'absolute', top: 0, right: 0, width: '7px', height: '100%', cursor: 'col-resize', userSelect: 'none', touchAction: 'none', backgroundColor: resizingAutoCol === col.key ? 'var(--accent-color, #2563eb)' : 'transparent' }}
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedEmailAutos.length === 0 ? (
                    <tr>
                      <td colSpan="6" style={{ padding: '2.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                        No email automation rules match your filter.
                      </td>
                    </tr>
                  ) : (
                    paginatedEmailAutos.map(auto => {
                      const matchedTemplate = templates.find(t => t.id === auto.template_id);
                      const parsedStage = parseEmailAutomationStage(auto.stage_name || auto.stage_id || auto.stage_label || '', auto.pipeline);
                      const catMeta = getEmailCategoryMeta(parsedStage.moduleId);
                      const recMeta = getEmailRecipientMeta(parsedStage.recipientId, parsedStage.moduleId);

                      return (
                        <tr key={auto.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                          <td style={{ padding: '1rem', width: autoColWidths.company }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: 600, padding: '0.15rem 0.4rem', backgroundColor: 'var(--th-hover-bg, #f1f5f9)', borderRadius: '4px', color: 'var(--text-primary)' }}>
                              {auto.company || 'All'}
                            </span>
                          </td>
                          <td style={{ padding: '1rem', width: autoColWidths.stage, wordBreak: 'break-word' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.22rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.12rem 0.45rem', borderRadius: '999px', backgroundColor: `${catMeta.color}18`, color: catMeta.color }}>
                                  {catMeta.icon} {catMeta.label}
                                </span>
                                <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                                  {recMeta.icon} {recMeta.label.split('(')[0].trim()}
                                </span>
                              </div>
                              <div style={{ fontWeight: 600, fontSize: '0.86rem', color: 'var(--text-primary)' }}>{parsedStage.stageLabel || 'Any Stage'}</div>
                            </div>
                          </td>
                          <td style={{ padding: '1rem', width: autoColWidths.template, wordBreak: 'break-word' }}>
                            {matchedTemplate ? (
                              <div>
                                <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.86rem' }}>{matchedTemplate.template_name}</div>
                                <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{matchedTemplate.category || 'Visual Template'}</div>
                              </div>
                            ) : (
                              <span style={{ color: '#ef4444', fontSize: '0.85rem' }}>Missing Template</span>
                            )}
                          </td>
                          <td style={{ padding: '1rem', width: autoColWidths.frequency }}>
                            <span style={{ padding: '0.2rem 0.5rem', backgroundColor: '#e0f2fe', color: '#0284c7', borderRadius: '4px', fontSize: '0.8rem', fontWeight: 600 }}>
                              {auto.frequency || 'Once'}
                            </span>
                          </td>
                          <td style={{ padding: '1rem', width: autoColWidths.status }}>
                            <span
                              onClick={() => handleToggleAutoActive(auto)}
                              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', color: auto.is_active ? '#10b981' : '#94a3b8', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}
                              title="Click to toggle status"
                            >
                              <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: auto.is_active ? '#10b981' : '#94a3b8' }}></div>
                              {auto.is_active ? 'Active' : 'Paused'}
                            </span>
                          </td>
                          <td style={{ padding: '1rem', textAlign: 'right', width: autoColWidths.actions }}>
                            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.5rem' }}>
                              <button type="button" onClick={() => handleOpenEditAuto(auto)} style={{ padding: '0.4rem', background: 'transparent', color: '#475569', border: 'none', cursor: 'pointer', fontSize: '0.85rem' }}>Edit</button>
                              <button type="button" onClick={() => handleDeleteAutomation(auto.id)} style={{ padding: '0.4rem', background: 'transparent', color: '#ef4444', border: 'none', cursor: 'pointer', fontSize: '0.85rem' }}>Delete</button>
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

          <StandardTablePagination
            currentPage={autoPage}
            totalRecords={filteredEmailAutomations.length}
            pageSize={autoPageSize}
            onPageChange={setAutoPage}
            onPageSizeChange={(sz) => { setAutoPageSize(sz); setAutoPage(1); }}
            style={{ borderRadius: '0 0 8px 8px', border: '1px solid var(--border-light)' }}
          />
        </div>
        );
      })()}

      {/* ========================================================================= */}
      {/* TAB 3.5: EMAIL BROADCAST CAMPAIGNS STUDIO                                 */}
      {/* ========================================================================= */}
      {activeTab === 'campaigns' && visibleTabs.some(vt => vt.id === 'campaigns') && (
        <EmailCampaignStudio
          templates={templates}
          smtpAccounts={smtpAccounts}
          branches={branches}
          tenantId={tenantId}
          companyOrTenantId={getActiveComp()}
          onRefreshLogs={loadConfig}
        />
      )}

      {/* ========================================================================= */}
      {/* TAB 3.8: EMPLOYEE DAILY WORK DIGEST                                       */}
      {/* ========================================================================= */}
      {activeTab === 'daily_digest' && visibleTabs.some(vt => vt.id === 'daily_digest') && (
        <EmailDailyDigestPanel
          companyOrTenantId={getActiveComp()}
          tenantId={tenantId || selectedTenantId || null}
          smtpAccounts={smtpAccounts}
          onRefreshLogs={loadConfig}
        />
      )}

      {/* ========================================================================= */}
      {/* TAB 4: LIVE TEST EMAIL SENDER */}
      {/* ========================================================================= */}
      {activeTab === 'test' && visibleTabs.some(vt => vt.id === 'test') && (
        <div className="card" style={{ padding: '1.75rem', borderRadius: '14px', maxWidth: '650px' }}>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 600, margin: '0 0 0.5rem 0', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Send size={18} style={{ color: 'var(--accent-color)' }} />
            <span>Send Live SMTP Test Email</span>
          </h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', margin: '0 0 1.25rem 0' }}>
            Dispatch a live verification email to any inbox to verify that your SMTP host, credentials, and SSL/TLS certificates are working 100%.
          </p>

          {smtpAccounts.length > 0 && (
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Select SMTP Server to Test
              </label>
              <select
                value={selectedTestSmtpId}
                onChange={(e) => setSelectedTestSmtpId(e.target.value)}
                style={{ width: '100%', padding: '0.65rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.92rem', backgroundColor: 'var(--bg-surface)' }}
              >
                {smtpAccounts.map(a => (
                  <option key={a.id} value={a.id}>
                    {a.account_name} — {a.host}:{a.port} {a.is_default ? '⭐ (Default Primary)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {templates.length > 0 && (
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Select Email Template to Test (Optional)
              </label>
              <select
                value={testSelectedTemplateId}
                onChange={(e) => setTestSelectedTemplateId(e.target.value)}
                style={{ width: '100%', padding: '0.65rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.92rem', backgroundColor: 'var(--bg-surface)' }}
              >
                <option value="">⚙️ Default SMTP Verification Ping (Plain Server Check)</option>
                {templates.map(t => {
                  const isMkt = t.template_type === 'marketing' || !!t.cta_button_text;
                  return (
                    <option key={t.id} value={t.id}>
                      {isMkt ? '🎨' : '📄'} {t.template_name} ({t.target_pipeline}) — {t.subject}
                    </option>
                  );
                })}
              </select>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.3rem' }}>
                {testSelectedTemplateId ? '💡 Testing with responsive HTML layout, custom CTA button, and open/click tracking tags!' : 'Sends a standard server connectivity ping message.'}
              </div>
            </div>
          )}

          <div style={{ marginBottom: '1.25rem' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
              Recipient Email Address *
            </label>
            <input
              type="email"
              value={testEmailRecipient}
              onChange={(e) => setTestEmailRecipient(e.target.value)}
              placeholder="you@company.com or personal@gmail.com"
              style={{ width: '100%', padding: '0.65rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.92rem' }}
            />
          </div>

          {(() => {
            const currentTestAcc = smtpAccounts.find(a => a.id === selectedTestSmtpId) || smtp;
            return (
              <div style={{ background: 'var(--bg-primary)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)', marginBottom: '1.25rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                <div><strong>Testing Gateway:</strong> {currentTestAcc.account_name || 'Primary Gateway'} ({currentTestAcc.provider || 'Custom SMTP'})</div>
                <div><strong>Host & Port:</strong> {currentTestAcc.host || 'Not configured'}:{currentTestAcc.port || 587} {currentTestAcc.secure ? '(SSL 465)' : '(TLS 587)'}</div>
                <div><strong>Sender:</strong> {currentTestAcc.from_name} &lt;{currentTestAcc.from_email || currentTestAcc.username}&gt;</div>
              </div>
            );
          })()}

          <button
            type="button"
            onClick={handleSendTestEmail}
            disabled={sendingTest || !testEmailRecipient}
            className="btn-primary"
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.7rem 1.5rem', fontSize: '0.92rem', borderRadius: '8px' }}
          >
            <Send size={16} />
            <span>{sendingTest ? 'Sending Test Email...' : 'Send Live Test Email'}</span>
          </button>

          {testResult && (
            <div style={{
              marginTop: '1.25rem',
              padding: '1rem',
              borderRadius: '8px',
              backgroundColor: testResult.success ? '#dcfce7' : '#fee2e2',
              color: testResult.success ? '#166534' : '#b91c1c',
              border: testResult.success ? '1px solid #bbf7d0' : '1px solid #fecaca',
              fontSize: '0.88rem'
            }}>
              <div style={{ fontWeight: 700, marginBottom: '0.25rem' }}>
                {testResult.success ? '✅ Test Email Delivered!' : '❌ SMTP Delivery Failed'}
              </div>
              <div style={{ fontSize: '0.82rem', lineHeight: 1.5 }}>
                {testResult.message}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: SENT HISTORY / LOGS */}
      {/* ========================================================================= */}
      {activeTab === 'logs' && visibleTabs.some(vt => vt.id === 'logs') && (() => {
        const istFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
        const todayIstYmd = istFmt.format(new Date());
        const yesterdayIstYmd = istFmt.format(new Date(Date.now() - 86400000));
        const last7StartIstYmd = istFmt.format(new Date(Date.now() - 6 * 86400000));
        const monthStartIstYmd = `${todayIstYmd.slice(0, 7)}-01`;
        const getLogIstYmd = (log) => {
          const raw = log?.sent_at || log?.created_at || log?.timestamp || '';
          const parsed = Date.parse(raw);
          if (!Number.isFinite(parsed)) return '';
          try {
            return istFmt.format(new Date(parsed));
          } catch {
            return '';
          }
        };

        const filteredLogs = logs.filter(log => {
          const isSentOk = !log.status || ['Sent', 'Delivered'].includes(log.status);
          const hasOpened = !!log.opened_at || (log.open_count && log.open_count > 0);
          const hasClicked = !!log.clicked_at || (log.click_count && log.click_count > 0);
          if (logStatusFilter === 'SENT' && !isSentOk) return false;
          if (logStatusFilter === 'FAILED' && isSentOk) return false;
          if (logStatusFilter === 'OPENED' && !hasOpened) return false;
          if (logStatusFilter === 'CLICKED' && !hasClicked) return false;

          if (logModuleFilter !== 'ALL') {
            const rawMod = String(log.module_id || log.source_module || log.module || '').toLowerCase();
            if (logModuleFilter === 'campaigns') {
              if (!log.campaign_name && rawMod !== 'campaigns' && rawMod !== 'general') return false;
            } else if (logModuleFilter === 'test') {
              if (log.trigger_type !== 'test' && rawMod !== 'test' && !String(log.subject || '').toLowerCase().includes('test')) return false;
            } else if (rawMod !== logModuleFilter) {
              return false;
            }
          }

          if (logDatePreset !== 'ALL') {
            const logYmd = getLogIstYmd(log);
            if (!logYmd) return false;
            if (logDatePreset === 'TODAY' && logYmd !== todayIstYmd) return false;
            if (logDatePreset === 'YESTERDAY' && logYmd !== yesterdayIstYmd) return false;
            if (logDatePreset === 'LAST_7' && logYmd < last7StartIstYmd) return false;
            if (logDatePreset === 'THIS_MONTH' && logYmd < monthStartIstYmd) return false;
            if (logDatePreset === 'CUSTOM') {
              if (logCustomFrom && logYmd < logCustomFrom) return false;
              if (logCustomTo && logYmd > logCustomTo) return false;
            }
          }

          if (logSearch.trim()) {
            const q = logSearch.toLowerCase().trim();
            const hay = `${log.recipient || ''} ${log.recipient_name || ''} ${log.subject || ''} ${log.template_name || ''} ${log.company || ''} ${log.campaign_name || ''} ${log.module_id || ''} ${log.stage_name || ''}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });

        const paginatedLogs = logPageSize === 100000
          ? filteredLogs
          : filteredLogs.slice((logPage - 1) * logPageSize, logPage * logPageSize);

        return (
        <div className="card" style={{ padding: '1.5rem', borderRadius: '14px' }}>
          
          {/* Top Realtime Tracking Analytics Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1.5rem' }}>
            {(() => {
              const totalDispatched = logs.length;
              const openedLogs = logs.filter(l => l.opened_at || (l.open_count && l.open_count > 0));
              const clickedLogs = logs.filter(l => l.clicked_at || (l.click_count && l.click_count > 0));
              const openRate = totalDispatched > 0 ? Math.round((openedLogs.length / totalDispatched) * 100) : 0;
              const clickRate = totalDispatched > 0 ? Math.round((clickedLogs.length / totalDispatched) * 100) : 0;

              return (
                <>
                  <div style={{ padding: '1rem', borderRadius: '10px', background: 'var(--bg-primary)', border: '1px solid var(--border-light)' }}>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Send size={14} style={{ color: 'var(--accent-color)' }} />
                      <span>Total Dispatched</span>
                    </div>
                    <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '0.35rem', color: 'var(--text-primary)' }}>
                      {totalDispatched}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                      Outbound emails logged
                    </div>
                  </div>

                  <div style={{ padding: '1rem', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                    <div style={{ fontSize: '0.78rem', color: '#166534', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Eye size={14} style={{ color: '#16a34a' }} />
                      <span>Opens Recorded</span>
                    </div>
                    <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '0.35rem', color: '#15803d' }}>
                      {openedLogs.length} <span style={{ fontSize: '0.85rem', fontWeight: 600, opacity: 0.85 }}>({openRate}%)</span>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#166534', marginTop: '0.15rem' }}>
                      1x1 tracking pixel triggered
                    </div>
                  </div>

                  <div style={{ padding: '1rem', borderRadius: '10px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                    <div style={{ fontSize: '0.78rem', color: '#1e40af', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <MousePointer size={14} style={{ color: '#2563eb' }} />
                      <span>Clicks Recorded</span>
                    </div>
                    <div style={{ fontSize: '1.4rem', fontWeight: 700, marginTop: '0.35rem', color: '#1d4ed8' }}>
                      {clickedLogs.length} <span style={{ fontSize: '0.85rem', fontWeight: 600, opacity: 0.85 }}>({clickRate}%)</span>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: '#1e40af', marginTop: '0.15rem' }}>
                      CTA button redirects recorded
                    </div>
                  </div>
                </>
              );
            })()}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 600, margin: 0 }}>
              Recent Dispatched Emails & Tracking Logs
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <input
                type="text"
                placeholder="Search recipient, subject, campaign..."
                value={logSearch}
                onChange={e => { setLogSearch(e.target.value); setLogPage(1); }}
                style={{ padding: '0.42rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem', minWidth: '220px' }}
              />
              <select
                value={logStatusFilter}
                onChange={e => { setLogStatusFilter(e.target.value); setLogPage(1); }}
                style={{ padding: '0.42rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem', fontWeight: 600 }}
              >
                <option value="ALL">All Statuses</option>
                <option value="SENT">🟢 Sent</option>
                <option value="OPENED">👁️ Opened</option>
                <option value="CLICKED">🖱️ Clicked</option>
                <option value="FAILED">🔴 Failed</option>
              </select>
              <select
                value={logModuleFilter}
                onChange={e => { setLogModuleFilter(e.target.value); setLogPage(1); }}
                style={{ padding: '0.42rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem', fontWeight: 600 }}
              >
                <option value="ALL">🧩 All Sources / Modules</option>
                <option value="leads">🎯 Lead Management</option>
                <option value="party">🏢 Party Master</option>
                <option value="end_customers">🚜 End Customers</option>
                <option value="orders">🚚 Order Pipeline</option>
                <option value="complaints">⚠️ Complaints</option>
                <option value="delegation">📋 Delegation</option>
                <option value="leaves">🏖️ Leaves & HR</option>
                <option value="campaigns">📢 Broadcast Campaigns</option>
                <option value="test">🚀 Live Test</option>
              </select>
              <select
                value={logDatePreset}
                onChange={e => { setLogDatePreset(e.target.value); setLogPage(1); }}
                style={{ padding: '0.42rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem', fontWeight: 600 }}
              >
                <option value="ALL">📅 All Dates (IST)</option>
                <option value="TODAY">📅 Today (IST)</option>
                <option value="YESTERDAY">📅 Yesterday (IST)</option>
                <option value="LAST_7">📅 Last 7 Days (IST)</option>
                <option value="THIS_MONTH">📅 This Month (IST)</option>
                <option value="CUSTOM">📅 Custom IST Range</option>
              </select>
              {logDatePreset === 'CUSTOM' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <input
                    type="date"
                    value={logCustomFrom}
                    onChange={e => { setLogCustomFrom(e.target.value); setLogPage(1); }}
                    style={{ padding: '0.35rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.8rem' }}
                  />
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>to</span>
                  <input
                    type="date"
                    value={logCustomTo}
                    onChange={e => { setLogCustomTo(e.target.value); setLogPage(1); }}
                    style={{ padding: '0.35rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.8rem' }}
                  />
                </div>
              )}
              {(logSearch || logStatusFilter !== 'ALL' || logModuleFilter !== 'ALL' || logDatePreset !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setLogSearch('');
                    setLogStatusFilter('ALL');
                    setLogModuleFilter('ALL');
                    setLogDatePreset('ALL');
                    setLogCustomFrom('');
                    setLogCustomTo('');
                    setLogPage(1);
                  }}
                  style={{ padding: '0.4rem 0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}
                >
                  Reset
                </button>
              )}
              <TableViewToggle view={logTableView} onChange={setLogTableView} />
            </div>
          </div>

          {filteredLogs.length === 0 ? (
            <div style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
              <Mail size={36} style={{ opacity: 0.3, margin: '0 auto 0.75rem auto' }} />
              <div>No dispatched emails match your filter.</div>
            </div>
          ) : (
            <>
              <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 340px)', minHeight: '280px', border: '1px solid var(--border-light)', borderRadius: '10px 10px 0 0' }}>
                <MobileTableView id="EmailConfig/EmailConfigModule-1" view={logTableView} hideToggle={true}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem' }}>
                  <thead style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                    <tr style={{ borderBottom: '1px solid var(--border-light)', textAlign: 'left', color: 'var(--text-secondary)' }}>
                      <th style={{ padding: '0.75rem' }}>Recipient</th>
                      <th style={{ padding: '0.75rem' }}>Subject / Template</th>
                      <th style={{ padding: '0.75rem' }}>Status</th>
                      <th style={{ padding: '0.75rem' }}>Realtime Tracking</th>
                      <th style={{ padding: '0.75rem' }}>Timestamp (IST)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedLogs.map(log => {
                      const hasClicked = !!log.clicked_at || (log.click_count && log.click_count > 0);
                      const hasOpened = !!log.opened_at || (log.open_count && log.open_count > 0);
                      const isSentOk = !log.status || ['Sent', 'Delivered'].includes(log.status);
                      const formattedTime = (log.sent_at && Number.isFinite(Date.parse(log.sent_at)))
                        ? new Date(log.sent_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
                        : (log.timestamp || '—');

                      return (
                        <tr key={log.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                          <td style={{ padding: '0.75rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                            <div>{log.recipient}</div>
                            {(log.recipient_name || log.company) && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                                {[log.recipient_name, log.company].filter(Boolean).join(' • ')}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem', color: 'var(--text-secondary)' }}>
                            <div style={{ fontWeight: 500, color: 'var(--text-primary)' }}>{log.subject}</div>
                            {(log.template_name || log.campaign_name) && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--accent-color)', marginTop: '0.15rem' }}>
                                {[log.template_name ? `Template: ${log.template_name}` : '', log.campaign_name ? `Campaign: ${log.campaign_name}` : ''].filter(Boolean).join(' • ')}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            <span style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem', borderRadius: '6px', background: isSentOk ? '#dcfce7' : '#fee2e2', color: isSentOk ? '#166534' : '#b91c1c', fontWeight: 700 }}>
                              {isSentOk ? 'Sent' : (log.status || 'Failed')}
                            </span>
                          </td>
                          <td style={{ padding: '0.75rem' }}>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                              {hasClicked ? (
                                <span style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem', borderRadius: '6px', background: '#dbeafe', color: '#1e40af', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.3rem', width: 'fit-content' }}>
                                  <MousePointer size={11} />
                                  <span>Clicked ({log.click_count || 1}x)</span>
                                </span>
                              ) : null}
                              {hasOpened ? (
                                <span style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem', borderRadius: '6px', background: '#dcfce7', color: '#166534', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '0.3rem', width: 'fit-content' }}>
                                  <Eye size={11} />
                                  <span>Opened {log.opened_at ? `(${log.opened_at})` : ''}</span>
                                </span>
                              ) : (
                                !hasClicked && (
                                  <span style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem', borderRadius: '6px', background: '#f3f4f6', color: '#6b7280', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '0.3rem', width: 'fit-content' }}>
                                    <Clock size={11} />
                                    <span>Sent (Unopened)</span>
                                  </span>
                                )
                              )}
                            </div>
                          </td>
                          <td style={{ padding: '0.75rem', color: 'var(--text-secondary)', fontSize: '0.78rem' }}>
                            {formattedTime}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></MobileTableView>
              </div>
              <StandardTablePagination
                currentPage={logPage}
                totalRecords={filteredLogs.length}
                pageSize={logPageSize}
                onPageChange={setLogPage}
                onPageSizeChange={(sz) => { setLogPageSize(sz); setLogPage(1); }}
                style={{ borderRadius: '0 0 10px 10px', border: '1px solid var(--border-light)', borderTop: 'none' }}
              />
            </>
          )}
        </div>
        );
      })()}

      {/* Access Denied Card if current tab is not allowed */}
      {!visibleTabs.some(vt => vt.id === activeTab) && (
        <div style={{ textAlign: 'center', padding: '3.5rem 1.5rem', background: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-light)', margin: '2rem 0' }}>
          <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: '#fee2e2', color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.25rem' }}>
            <Shield size={28} />
          </div>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0 0 0.5rem 0', color: 'var(--text-primary)' }}>Access Restricted</h3>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', maxWidth: '420px', margin: '0 auto' }}>
            You do not have permission to view this section of Email Configuration. Please contact your administrator.
          </p>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CREATE / EDIT EMAIL TEMPLATE (DUAL: ADVANCE MARKETING & PLAIN)     */}
      {/* ========================================================================= */}
      {showTemplateModal && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(6px)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="card" style={{ width: '100%', maxWidth: '860px', maxHeight: '92vh', overflowY: 'auto', padding: '1.75rem', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
            
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
              <div>
                <h3 style={{ fontSize: '1.2rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <span>{currentTemplate.template_type === 'marketing' ? '🎨' : '📄'}</span>
                  <span>{currentTemplate.id ? 'Edit Email Template' : 'Create Email Template'}</span>
                </h3>
                <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  Design responsive marketing emails with CTA action buttons & tracking, or compose direct plain text business templates.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTemplateModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Navigation Tabs: Drag & Drop Visual Builder vs Live Realtime Preview vs Template Settings */}
            <div style={{ display: 'flex', gap: '0.5rem', borderBottom: '1px solid var(--border-light)', marginBottom: '1.25rem', overflowX: 'auto' }}>
              <button
                type="button"
                onClick={() => {
                  if (!Array.isArray(currentTemplate.blocks) || currentTemplate.blocks.length === 0) {
                    setCurrentTemplate(prev => ({
                      ...prev,
                      blocks: DEFAULT_DRAG_DROP_BLOCKS,
                      design_preset: 'drag_drop'
                    }));
                  }
                  setTemplateModalTab('builder');
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.55rem 1rem',
                  border: 'none',
                  background: 'transparent',
                  borderBottom: templateModalTab === 'builder' ? '2.5px solid var(--accent-color)' : '2.5px solid transparent',
                  color: templateModalTab === 'builder' ? 'var(--accent-color)' : 'var(--text-secondary)',
                  fontWeight: templateModalTab === 'builder' ? 700 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                <Sliders size={15} />
                <span>🧩 Visual Drag & Drop Builder</span>
                {Array.isArray(currentTemplate.blocks) && currentTemplate.blocks.length > 0 && (
                  <span style={{ fontSize: '0.68rem', background: '#dbeafe', color: '#1d4ed8', padding: '0.1rem 0.45rem', borderRadius: '10px', fontWeight: 700 }}>
                    {currentTemplate.blocks.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setTemplateModalTab('preview')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.55rem 1rem',
                  border: 'none',
                  background: 'transparent',
                  borderBottom: templateModalTab === 'preview' ? '2.5px solid var(--accent-color)' : '2.5px solid transparent',
                  color: templateModalTab === 'preview' ? 'var(--accent-color)' : 'var(--text-secondary)',
                  fontWeight: templateModalTab === 'preview' ? 700 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                <Eye size={15} />
                <span>👁️ Live Realtime Preview</span>
              </button>

              <button
                type="button"
                onClick={() => setTemplateModalTab('editor')}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.55rem 1rem',
                  border: 'none',
                  background: 'transparent',
                  borderBottom: templateModalTab === 'editor' ? '2.5px solid var(--accent-color)' : '2.5px solid transparent',
                  color: templateModalTab === 'editor' ? 'var(--accent-color)' : 'var(--text-secondary)',
                  fontWeight: templateModalTab === 'editor' ? 700 : 500,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  whiteSpace: 'nowrap'
                }}
              >
                <Edit3 size={15} />
                <span>⚙️ Template Settings &amp; Branch Scope</span>
              </button>
            </div>

            {/* TAB CONTENT: 1. EDITOR */}
            {templateModalTab === 'editor' && (
              <div>
                {/* 1. Target Client & Branch Scope Assignment Card */}
                <div style={{
                  padding: '1rem',
                  borderRadius: '10px',
                  background: 'var(--bg-primary)',
                  border: '1.5px solid #cbd5e1',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                    <Building2 size={16} color="#4f46e5" />
                    <span>Target Client Company & Branch Scope Assignment</span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '1rem' }}>
                    {/* Target Client Tenant */}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.3rem', color: 'var(--text-secondary)' }}>
                        Target Client / Tenant *
                      </label>
                      {isMasterAdmin ? (
                        <select
                          value={modalTenantId || ''}
                          onChange={async (e) => {
                            const tid = e.target.value;
                            setModalTenantId(tid);
                            const tObj = tenantsList.find(x => x.id === tid);
                            const compName = tObj ? (tObj.name || tObj.tenant_code) : (userCompany || 'SuPuja Creations');
                            setCurrentTemplate(prev => ({ ...prev, target_tenant_id: tid, client_name: compName, branch: 'All Branches' }));
                            if (tid) {
                              const bRes = await getTenantBranches(tObj ? (tObj.name || tObj.id) : tid).catch(() => ({ branches: [] }));
                              setModalBranches(bRes.branches || []);
                            } else {
                              const hqName = userCompany || 'SuPuja Creations';
                              const bRes = await getTenantBranches(hqName).catch(() => ({ branches: [] }));
                              setModalBranches(bRes.branches || branches || []);
                            }
                          }}
                          style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem', backgroundColor: 'var(--bg-surface)', fontWeight: 600, color: 'var(--text-primary)' }}
                        >
                          <option value="">👑 SuPuja Creations (Master HQ)</option>
                          {tenantsList
                            .filter(t => t.id !== 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4' && t.name !== 'SuPuja Creations')
                            .map(t => (
                              <option key={t.id} value={t.id}>
                                🏢 {t.name} ({t.tenant_code})
                              </option>
                            ))}
                        </select>
                      ) : (
                        <div style={{ padding: '0.55rem 0.75rem', borderRadius: '6px', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                          🏢 {currentTemplate.client_name || getActiveComp()}
                        </div>
                      )}
                    </div>

                    {/* Assigned Branch Scope */}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.3rem', color: 'var(--text-secondary)' }}>
                        Assigned Branch / Location Scope *
                      </label>
                      <select
                        value={currentTemplate.branch || 'All Branches'}
                        onChange={(e) => setCurrentTemplate(prev => ({ ...prev, branch: e.target.value }))}
                        style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem', backgroundColor: 'var(--bg-surface)', fontWeight: 600, color: 'var(--text-primary)' }}
                      >
                        <option value="All Branches">🌐 All Branches (Global for this Client)</option>
                        {((modalBranches && modalBranches.length > 0) ? modalBranches : branches)
                          .map(b => {
                            const bName = b.branch_name || b.name || b.branch_code;
                            if (!bName) return null;
                            const subLabel = b.location_type || b.city || b.location;
                            return (
                              <option key={b.id || bName} value={bName}>
                                {b.branch_code ? `${b.branch_code} — ` : ''}{bName}
                              </option>
                            );
                          })
                          .filter(Boolean)}
                      </select>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>
                        This template will only be accessible and triggered for candidates/leads in this branch scope.
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Select HTML Design Theme / Preset Grid */}
                <div style={{
                  padding: '1rem',
                  borderRadius: '10px',
                  background: 'var(--bg-primary)',
                  border: '1px solid var(--border-light)',
                  marginBottom: '1.25rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.65rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <label style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Sparkles size={16} color="#6366f1" />
                      <span>Choose Email Design Theme / Preset ({DESIGN_PRESETS.length} Layouts):</span>
                    </label>
                    <span style={{ fontSize: '0.75rem', color: '#6366f1', fontWeight: 600 }}>
                      ⚡ Instant Responsive HTML & Realtime Keystroke Preview
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.65rem' }}>
                    {DESIGN_PRESETS.map(preset => {
                      const isSelected = (currentTemplate.design_preset || (currentTemplate.template_type === 'plain' ? 'plain' : 'marketing')) === preset.id;
                      return (
                        <div
                          key={preset.id}
                          onClick={() => {
                            if (preset.id === 'drag_drop') {
                              setCurrentTemplate(prev => ({
                                ...prev,
                                design_preset: 'drag_drop',
                                template_type: 'marketing',
                                blocks: (Array.isArray(prev.blocks) && prev.blocks.length > 0) ? prev.blocks : DEFAULT_DRAG_DROP_BLOCKS
                              }));
                              setTemplateModalTab('builder');
                              return;
                            }
                            setCurrentTemplate(prev => ({
                              ...prev,
                              design_preset: preset.id,
                              template_type: preset.id === 'plain' ? 'plain' : 'marketing',
                              hero_headline: prev.hero_headline || preset.defaultHeadline || '',
                              cta_button_text: prev.cta_button_text || (preset.id === 'promo_deal' ? 'Claim Offer Now →' : preset.id === 'interview_call' ? 'Confirm & Join Interview →' : preset.id === 'job_offer' ? 'Accept Offer Letter →' : 'Learn More →'),
                              cta_button_url: prev.cta_button_url || 'https://newswangroup.com'
                            }));
                          }}
                          style={{
                            padding: '0.75rem',
                            borderRadius: '8px',
                            border: isSelected ? '2px solid #6366f1' : '1px solid var(--border-light)',
                            backgroundColor: isSelected ? '#f5f3ff' : 'var(--bg-surface)',
                            cursor: 'pointer',
                            transition: 'all 0.15s',
                            boxShadow: isSelected ? '0 2px 8px rgba(99,102,241,0.15)' : 'none'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.2rem' }}>
                            <span style={{ fontSize: '1.1rem' }}>{preset.icon}</span>
                            <strong style={{ fontSize: '0.82rem', color: isSelected ? '#4f46e5' : 'var(--text-primary)' }}>
                              {preset.name}
                            </strong>
                          </div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', lineHeight: 1.35 }}>
                            {preset.description}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 3. CRM Module Category, Recipient Priority, Pipeline & Target Stage */}
                {(() => {
                  const activeModId = currentTemplate.module_category || mapTemplateToEmailModuleId(currentTemplate);
                  const recOptions = getEmailRecipientsForCategory(activeModId);
                  const activeRecId = currentTemplate.default_recipient || getEmailCategoryMeta(activeModId).defaultRecipient;
                  const stageList = activeModId === 'recruitment'
                    ? RECRUITER_STAGES.map(s => ({ value: s.id, label: s.label }))
                    : activeModId === 'leads'
                      ? SALES_STAGES.map(s => ({ value: s, label: s }))
                      : (EMAIL_AUTOMATION_MODULE_STAGES[activeModId] || SALES_STAGES).map(s => ({ value: s, label: s }));
                  const hasCurrentStage = stageList.some(s => s.value === currentTemplate.target_stage);

                  return (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>CRM Module Category *</label>
                        <select
                          value={activeModId}
                          onChange={(e) => {
                            const newMod = e.target.value;
                            const catMeta = getEmailCategoryMeta(newMod);
                            const nextPipe = newMod === 'recruitment' ? 'recruiter' : 'sales';
                            const nextStages = newMod === 'recruitment'
                              ? ['S03']
                              : (newMod === 'leads' ? SALES_STAGES : (EMAIL_AUTOMATION_MODULE_STAGES[newMod] || SALES_STAGES));
                            setCurrentTemplate({
                              ...currentTemplate,
                              module_category: newMod,
                              target_pipeline: nextPipe,
                              category: newMod === 'leads' ? 'Sales Pipeline' : (newMod === 'recruitment' ? 'HR & Recruitment' : catMeta.label),
                              default_recipient: catMeta.defaultRecipient,
                              target_stage: nextStages[0] || currentTemplate.target_stage || '01 - New Stage'
                            });
                          }}
                          style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem', backgroundColor: 'var(--bg-surface)' }}
                        >
                          {EMAIL_MODULE_CATEGORIES.map(cat => (
                            <option key={cat.id} value={cat.id}>{cat.icon} {cat.label}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>Default Recipient Priority</label>
                        <select
                          value={activeRecId}
                          onChange={(e) => setCurrentTemplate({ ...currentTemplate, default_recipient: e.target.value })}
                          style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem', backgroundColor: 'var(--bg-surface)' }}
                        >
                          {recOptions.map(opt => (
                            <option key={opt.id} value={opt.id}>{opt.icon} {opt.label}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>Target Pipeline *</label>
                        <select
                          value={currentTemplate.target_pipeline || 'sales'}
                          onChange={(e) => {
                            const nextPipe = e.target.value;
                            const nextMod = nextPipe === 'recruiter' ? 'recruitment' : (activeModId === 'recruitment' ? 'leads' : activeModId);
                            const catMeta = getEmailCategoryMeta(nextMod);
                            setCurrentTemplate({
                              ...currentTemplate,
                              target_pipeline: nextPipe,
                              module_category: nextMod,
                              category: nextPipe === 'recruiter' ? 'HR & Recruitment' : (nextMod === 'leads' ? 'Sales Pipeline' : catMeta.label),
                              default_recipient: catMeta.defaultRecipient,
                              target_stage: nextPipe === 'recruiter' ? 'S03' : (nextMod === 'leads' ? '01 - New Stage' : ((EMAIL_AUTOMATION_MODULE_STAGES[nextMod] && EMAIL_AUTOMATION_MODULE_STAGES[nextMod][0]) || '01 - New Stage'))
                            });
                          }}
                          style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem', backgroundColor: 'var(--bg-surface)' }}
                        >
                          <option value="sales">📊 Sales / Operations Pipeline</option>
                          <option value="recruiter">💼 HR & Recruitment (Candidates)</option>
                        </select>
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>Target Stage *</label>
                        <select
                          value={currentTemplate.target_stage || ''}
                          onChange={(e) => setCurrentTemplate({ ...currentTemplate, target_stage: e.target.value })}
                          style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem', backgroundColor: 'var(--bg-surface)' }}
                        >
                          {!hasCurrentStage && currentTemplate.target_stage && (
                            <option value={currentTemplate.target_stage}>{currentTemplate.target_stage}</option>
                          )}
                          {stageList.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                        </select>
                      </div>
                    </div>
                  );
                })()}

                {/* 4. Template Name & Subject */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>Template Name *</label>
                    <input
                      type="text"
                      value={currentTemplate.template_name || ''}
                      onChange={(e) => setCurrentTemplate({ ...currentTemplate, template_name: e.target.value })}
                      placeholder="e.g. VIP Product Intro & Demo Offer"
                      style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>Email Subject Line *</label>
                    <input
                      type="text"
                      value={currentTemplate.subject || ''}
                      onChange={(e) => setCurrentTemplate({ ...currentTemplate, subject: e.target.value })}
                      placeholder="e.g. Transform Your Revenue Growth, {{name}}!"
                      style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                    />
                  </div>
                </div>

                {/* Visual Drag & Drop Builder Quick Action Banner */}
                {currentTemplate.design_preset === 'drag_drop' && (
                  <div style={{
                    marginBottom: '1rem',
                    padding: '0.9rem 1.1rem',
                    borderRadius: '10px',
                    background: 'linear-gradient(135deg, #eff6ff 0%, #f0fdf4 100%)',
                    border: '1.5px solid #93c5fd',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '0.75rem'
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <div style={{ width: '38px', height: '38px', borderRadius: '10px', background: '#2563eb', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(37,99,235,0.25)' }}>
                        <Sliders size={20} />
                      </div>
                      <div>
                        <strong style={{ fontSize: '0.88rem', color: '#1e3a8a', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <span>🧩 Drag &amp; Drop Visual Canvas Active</span>
                          <span style={{ fontSize: '0.72rem', background: '#2563eb', color: '#fff', padding: '0.1rem 0.45rem', borderRadius: '12px' }}>
                            {currentTemplate.blocks?.length || 0} Blocks
                          </span>
                        </strong>
                        <div style={{ fontSize: '0.76rem', color: '#475569', marginTop: '0.15rem' }}>
                          Live resizable images, buttons, voucher coupons, schedule cards, and custom columns configured visually.
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTemplateModalTab('builder')}
                      className="btn-primary"
                      style={{ fontSize: '0.82rem', padding: '0.5rem 1rem', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                    >
                      <Sliders size={14} />
                      <span>Switch to Visual Builder Canvas &rarr;</span>
                    </button>
                  </div>
                )}

                {/* 5. Preset-Specific Option: Voucher / Coupon Code for Promo Deal */}
                {currentTemplate.design_preset === 'promo_deal' && (
                  <div style={{ marginBottom: '1rem', padding: '0.85rem 1rem', borderRadius: '8px', background: '#fffbeb', border: '1.5px dashed #d97706' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem', flexWrap: 'wrap', gap: '0.3rem' }}>
                      <label style={{ fontSize: '0.82rem', fontWeight: 700, color: '#92400e', margin: 0 }}>
                        🎟️ Promotional Voucher / Discount Code *
                      </label>
                      <span style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 600 }}>
                        Displayed inside stylized dashed coupon box with copy instruction
                      </span>
                    </div>
                    <input
                      type="text"
                      value={currentTemplate.coupon_code || ''}
                      onChange={(e) => setCurrentTemplate({ ...currentTemplate, coupon_code: e.target.value.toUpperCase() })}
                      placeholder="e.g. WELCOME25, FESTIVE50, VIPDEAL"
                      style={{ width: '100%', maxWidth: '300px', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #d97706', fontSize: '0.92rem', fontWeight: 700, letterSpacing: '1.5px', textTransform: 'uppercase', backgroundColor: '#fff', color: '#92400e' }}
                    />
                  </div>
                )}

                {/* 6. Preset-Specific Option: Custom Raw HTML Code Editor */}
                {currentTemplate.design_preset === 'custom_html' && (
                  <div style={{ marginBottom: '1.25rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.3rem' }}>
                      <label style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                        💻 Custom HTML Source Code *
                      </label>
                      <span style={{ fontSize: '0.72rem', color: '#6366f1', fontWeight: 600 }}>
                        Supports custom CSS, full tables, and tags like &#123;&#123;name&#125;&#125;
                      </span>
                    </div>
                    <textarea
                      rows={12}
                      value={currentTemplate.html_content || ''}
                      onChange={(e) => setCurrentTemplate({ ...currentTemplate, html_content: e.target.value })}
                      placeholder={'<!DOCTYPE html>\n<html>\n<body style="font-family: Arial, sans-serif; margin: 0; padding: 20px;">\n  <h2>Hello {{name}},</h2>\n  <p>Your custom content here...</p>\n</body>\n</html>'}
                      style={{
                        width: '100%',
                        padding: '0.85rem',
                        borderRadius: '8px',
                        border: '1.5px solid #6366f1',
                        fontSize: '0.82rem',
                        fontFamily: 'monospace',
                        lineHeight: 1.45,
                        backgroundColor: '#0f172a',
                        color: '#38bdf8'
                      }}
                    />
                  </div>
                )}

                {/* 7. Marketing Specific Hero & Badge Inputs (Except plain & custom_html) */}
                {currentTemplate.template_type === 'marketing' && currentTemplate.design_preset !== 'custom_html' && (
                  <div style={{
                    padding: '1rem',
                    borderRadius: '10px',
                    border: '1px solid #c7d2fe',
                    background: '#faf5ff',
                    marginBottom: '1rem'
                  }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#4338ca', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <Sparkles size={16} />
                      <span>Headline Banner & Hero Customization</span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                          Tagline / Highlight Badge (Optional)
                        </label>
                        <input
                          type="text"
                          value={currentTemplate.badge_text || ''}
                          onChange={(e) => setCurrentTemplate({ ...currentTemplate, badge_text: e.target.value })}
                          placeholder="e.g. ⭐ Limited Opportunity"
                          style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem', backgroundColor: '#fff' }}
                        />
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                          Hero Headline Banner (Optional)
                        </label>
                        <input
                          type="text"
                          value={currentTemplate.hero_headline || ''}
                          onChange={(e) => setCurrentTemplate({ ...currentTemplate, hero_headline: e.target.value })}
                          placeholder="e.g. Accelerate Your Sales Velocity"
                          style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem', backgroundColor: '#fff' }}
                        />
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                        Hero Subheading / Subtitle (Optional)
                      </label>
                      <input
                        type="text"
                        value={currentTemplate.hero_subheading || ''}
                        onChange={(e) => setCurrentTemplate({ ...currentTemplate, hero_subheading: e.target.value })}
                        placeholder="e.g. Tailored enterprise solutions designed for fast-scaling teams."
                        style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem', backgroundColor: '#fff' }}
                      />
                    </div>
                  </div>
                )}

                {/* 8. Placeholders Helper Box */}
                <div style={{ background: 'var(--bg-primary)', padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)', marginBottom: '1rem' }}>
                  <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-primary)', marginBottom: '0.35rem' }}>
                    💡 Click to Copy Dynamic Placeholders ({getEmailCategoryMeta(currentTemplate.module_category || mapTemplateToEmailModuleId(currentTemplate)).label}):
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                    {(() => {
                      const activeModId = currentTemplate.module_category || mapTemplateToEmailModuleId(currentTemplate);
                      const modPlaceholders = {
                        leads: ['{{name}}', '{{phone}}', '{{company}}', '{{lead_ref_id}}', '{{branch}}', '{{stage}}', '{{rep_name}}'],
                        party: ['{{name}}', '{{party_code}}', '{{phone}}', '{{email}}', '{{company}}', '{{stage}}'],
                        end_customers: ['{{name}}', '{{phone}}', '{{email}}', '{{machine_model}}', '{{serial_number}}', '{{company}}'],
                        orders: ['{{name}}', '{{order_number}}', '{{stage}}', '{{phone}}', '{{email}}', '{{company}}'],
                        complaints: ['{{name}}', '{{ticket_number}}', '{{stage}}', '{{phone}}', '{{email}}', '{{company}}'],
                        delegation: ['{{name}}', '{{task_title}}', '{{task_code}}', '{{stage}}', '{{due_date}}', '{{delegated_by}}'],
                        attendance: ['{{name}}', '{{employee_code}}', '{{date}}', '{{punch_time}}', '{{stage}}', '{{company}}'],
                        leaves: ['{{name}}', '{{leave_type}}', '{{from_date}}', '{{to_date}}', '{{total_days}}', '{{stage}}', '{{approved_by}}', '{{remarks}}'],
                        recruitment: ['{{candidate_name}}', '{{candidate_email}}', '{{candidate_phone}}', '{{job_title}}', '{{candidate_id}}', '{{recruiter_name}}', '{{branch}}'],
                        compliance_assets: ['{{name}}', '{{title}}', '{{category}}', '{{asset_tag}}', '{{branch}}', '{{expiry_date}}', '{{stage}}', '{{days_left}}', '{{company}}'],
                        general: ['{{name}}', '{{company}}', '{{phone}}', '{{email}}', '{{branch}}', '{{date}}', '{{rep_name}}']
                      };
                      return modPlaceholders[activeModId] || modPlaceholders.leads;
                    })().map(tag => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => copyToClipboard(tag)}
                        style={{
                          fontSize: '0.72rem',
                          fontFamily: 'monospace',
                          fontWeight: 600,
                          padding: '0.15rem 0.45rem',
                          borderRadius: '6px',
                          background: 'var(--bg-surface)',
                          border: '1px solid var(--border-light)',
                          color: copiedTag === tag ? '#16a34a' : 'var(--accent-color)',
                          cursor: 'pointer'
                        }}
                      >
                        {tag} {copiedTag === tag ? '✓' : ''}
                      </button>
                    ))}
                  </div>
                </div>

                {/* 9. Message Body */}
                <div style={{ marginBottom: '1rem' }}>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                    Message Body Content {currentTemplate.design_preset === 'custom_html' ? '(Optional Fallback Plain Text)' : '*'}
                  </label>
                  <textarea
                    rows={6}
                    value={currentTemplate.message_body || ''}
                    onChange={(e) => setCurrentTemplate({ ...currentTemplate, message_body: e.target.value })}
                    placeholder="Dear {{name}},\n\nThank you for reaching out..."
                    style={{ width: '100%', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem', fontFamily: 'inherit', lineHeight: 1.5 }}
                  />
                </div>

                {/* 10. CTA Action Button Box for Marketing */}
                {currentTemplate.template_type === 'marketing' && currentTemplate.design_preset !== 'custom_html' && (
                  <div style={{
                    padding: '1rem',
                    borderRadius: '10px',
                    border: '1.5px solid #93c5fd',
                    background: '#eff6ff',
                    marginBottom: '1.25rem'
                  }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#1e40af', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <MousePointer size={16} />
                      <span>Call-to-Action (CTA) Button & Click Tracking Destination</span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.75rem', marginBottom: '0.75rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.25rem', color: '#1e3a8a' }}>
                          Button Label / Text *
                        </label>
                        <input
                          type="text"
                          value={currentTemplate.cta_button_text || ''}
                          onChange={(e) => setCurrentTemplate({ ...currentTemplate, cta_button_text: e.target.value })}
                          placeholder="e.g. Schedule Live Demo →"
                          style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #bfdbfe', fontSize: '0.85rem', backgroundColor: '#fff' }}
                        />
                      </div>

                      <div>
                        <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.25rem', color: '#1e3a8a' }}>
                          Button Action URL / Landing Page *
                        </label>
                        <input
                          type="text"
                          value={currentTemplate.cta_button_url || ''}
                          onChange={(e) => setCurrentTemplate({ ...currentTemplate, cta_button_url: e.target.value })}
                          placeholder="https://yourcompany.com/book-call"
                          style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid #bfdbfe', fontSize: '0.85rem', backgroundColor: '#fff' }}
                        />
                      </div>
                    </div>

                    {/* Color Swatches */}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.35rem', color: '#1e3a8a' }}>
                        Button Accent Color Palette:
                      </label>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        {[
                          { color: '#2563eb', label: 'Royal Blue' },
                          { color: '#16a34a', label: 'Emerald' },
                          { color: '#4f46e5', label: 'Indigo' },
                          { color: '#ea580c', label: 'Orange' },
                          { color: '#0f172a', label: 'Dark Slate' }
                        ].map(preset => (
                          <button
                            key={preset.color}
                            type="button"
                            onClick={() => setCurrentTemplate({ ...currentTemplate, cta_button_color: preset.color })}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              padding: '0.25rem 0.6rem',
                              borderRadius: '6px',
                              border: currentTemplate.cta_button_color === preset.color ? '2px solid #000' : '1px solid #cbd5e1',
                              backgroundColor: '#fff',
                              cursor: 'pointer',
                              fontSize: '0.75rem',
                              fontWeight: 600
                            }}
                          >
                            <span style={{ width: '14px', height: '14px', borderRadius: '50%', backgroundColor: preset.color, display: 'inline-block' }} />
                            <span>{preset.label}</span>
                          </button>
                        ))}

                        <input
                          type="color"
                          value={currentTemplate.cta_button_color || '#2563eb'}
                          onChange={(e) => setCurrentTemplate({ ...currentTemplate, cta_button_color: e.target.value })}
                          style={{ width: '28px', height: '28px', padding: 0, border: 'none', borderRadius: '6px', cursor: 'pointer' }}
                          title="Custom Color"
                        />
                      </div>
                    </div>

                    <div style={{ fontSize: '0.72rem', color: '#1e40af', marginTop: '0.5rem' }}>
                      ⚡ <strong>Automatic Click Tracking:</strong> When recipients click this button, CRM records click timestamps, increments interaction count, and smoothly redirects them to the destination!
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* TAB CONTENT: 2. VISUAL DRAG & DROP BUILDER */}
            {templateModalTab === 'builder' && (
              <div style={{ marginBottom: '1.25rem' }}>
                <div style={{
                  marginBottom: '1rem',
                  padding: '0.85rem 1.15rem',
                  borderRadius: '10px',
                  background: 'linear-gradient(135deg, #eff6ff 0%, #f5f3ff 100%)',
                  border: '1px solid #bfdbfe',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.75rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                    <div style={{ width: '36px', height: '36px', borderRadius: '8px', background: '#2563eb', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Sliders size={18} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#1e3a8a' }}>
                        🧩 Visual Drag & Drop Canvas & Image Resizer
                      </div>
                      <div style={{ fontSize: '0.75rem', color: '#3b82f6' }}>
                        Add building blocks, slide image width (20%–100%), customize buttons, coupons, meeting schedules, and 2-column features.
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <button
                      type="button"
                      onClick={() => setTemplateModalTab('preview')}
                      className="btn-action-secondary"
                      style={{ fontSize: '0.78rem', padding: '0.4rem 0.85rem', display: 'flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <Eye size={13} />
                      <span>Full Email Preview</span>
                    </button>
                  </div>
                </div>

                <EmailDragDropBuilder
                  initialBlocks={currentTemplate.blocks}
                  companyName={currentTemplate.client_name || getActiveComp()}
                  branchName={currentTemplate.branch || 'All Branches'}
                  targetPipeline={currentTemplate.target_pipeline || 'sales'}
                  moduleCategory={currentTemplate.module_category || mapTemplateToEmailModuleId(currentTemplate)}
                  moduleLabel={getEmailCategoryMeta(currentTemplate.module_category || mapTemplateToEmailModuleId(currentTemplate)).label}
                  onChange={handleDragDropBlocksChange}
                />
              </div>
            )}

            {/* TAB CONTENT: 3. LIVE REALTIME PREVIEW */}
            {templateModalTab === 'preview' && (
              <div>
                {/* Device Selector & Viewport Info */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-secondary)' }}>Device Viewport:</span>
                    <div style={{ display: 'flex', border: '1px solid var(--border-light)', borderRadius: '8px', overflow: 'hidden' }}>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('desktop')}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.35rem 0.75rem',
                          border: 'none',
                          background: previewDevice === 'desktop' ? 'var(--nav-active-bg)' : 'var(--bg-primary)',
                          color: previewDevice === 'desktop' ? 'var(--accent-color)' : 'var(--text-secondary)',
                          cursor: 'pointer',
                          fontSize: '0.78rem',
                          fontWeight: 600
                        }}
                      >
                        <Monitor size={14} />
                        <span>Desktop (600px)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setPreviewDevice('mobile')}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          padding: '0.35rem 0.75rem',
                          border: 'none',
                          borderLeft: '1px solid var(--border-light)',
                          background: previewDevice === 'mobile' ? 'var(--nav-active-bg)' : 'var(--bg-primary)',
                          color: previewDevice === 'mobile' ? 'var(--accent-color)' : 'var(--text-secondary)',
                          cursor: 'pointer',
                          fontSize: '0.78rem',
                          fontWeight: 600
                        }}
                      >
                        <Smartphone size={14} />
                        <span>Mobile (360px)</span>
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.75rem', color: '#166534', background: '#dcfce7', padding: '0.25rem 0.65rem', borderRadius: '6px', fontWeight: 600 }}>
                    <Activity size={13} />
                    <span>Live Tracking Pixel & CTA Redirect Active</span>
                  </div>
                </div>

                {/* Email Subject Bar */}
                <div style={{ background: '#f8fafc', padding: '0.65rem 1rem', borderRadius: '8px', border: '1px solid #cbd5e1', marginBottom: '1rem', fontSize: '0.82rem' }}>
                  <div><strong>Subject:</strong> {currentTemplate.subject || '(No subject specified)'}</div>
                  <div style={{ color: '#64748b', fontSize: '0.75rem', marginTop: '0.15rem' }}>
                    <strong>From:</strong> {smtp.from_name || `${getActiveComp()} Team`} &lt;{smtp.from_email || smtp.username || 'noreply@domain.com'}&gt;
                  </div>
                </div>

                {/* Rendered HTML Container */}
                {(() => {
                  const sampleData = {
                    name: 'Rahul Sharma',
                    phone: '+91 98765 43210',
                    company: 'Sharma Enterprises',
                    lead_ref_id: 'LD-2026-904',
                    stage: currentTemplate.target_stage || '01 - New Stage',
                    rep_name: 'Aditi Verma',
                    candidate_name: 'Rahul Sharma',
                    candidate_email: 'rahul.sharma@example.com',
                    candidate_phone: '+91 98765 43210',
                    job_title: 'Senior Software Engineer',
                    candidate_id: 'CAN-8842',
                    recruiter_name: 'Pooja Singh'
                  };

                  const activeTargetComp = currentTemplate.client_name || getActiveComp();
                  const compiledPreview = compileEmailTemplateHtml({
                    template: currentTemplate,
                    data: sampleData,
                    trackingId: 'preview-sample-tid',
                    baseUrl: typeof window !== 'undefined' ? window.location.origin : 'https://crm.supujacreations.com',
                    companyName: activeTargetComp,
                    senderName: smtp.from_name || `${activeTargetComp} Team`,
                    signature: smtp.signature || `Best regards,\n${activeTargetComp} Team`
                  });

                  const previewHtml = typeof compiledPreview === 'string' ? compiledPreview : (compiledPreview?.html || '');

                  return (
                    <div style={{
                      display: 'flex',
                      justifyContent: 'center',
                      backgroundColor: '#e2e8f0',
                      padding: '1.25rem',
                      borderRadius: '12px',
                      overflowX: 'auto'
                    }}>
                      <iframe
                        title="Live Email Preview"
                        srcDoc={previewHtml}
                        style={{
                          width: previewDevice === 'mobile' ? '360px' : '600px',
                          height: '520px',
                          border: '1px solid #cbd5e1',
                          borderRadius: previewDevice === 'mobile' ? '20px' : '8px',
                          boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                          backgroundColor: '#ffffff',
                          transition: 'width 0.2s'
                        }}
                      />
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Modal Action Buttons */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.75rem', marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--border-light)', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setShowTemplateModal(false)}
                className="btn-action-secondary"
                style={{ padding: '0.6rem 1.25rem', fontSize: '0.88rem' }}
              >
                Cancel
              </button>

              {currentTemplate.id && (
                <button
                  type="button"
                  onClick={() => {
                    setCurrentTemplate(prev => ({
                      ...prev,
                      id: '',
                      template_name: `${prev.template_name} (Copy)`
                    }));
                    setSaveSuccessMsg('Template cloned in editor as a new copy. Click "Save Template" to store.');
                    setTimeout(() => setSaveSuccessMsg(null), 3500);
                  }}
                  className="btn-action-secondary"
                  style={{ padding: '0.6rem 1.1rem', fontSize: '0.88rem', display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#2563eb', fontWeight: 600 }}
                  title="Clone this template into a new copy"
                >
                  <Copy size={14} />
                  <span>Clone as New Copy</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSaveTemplate}
                className="btn-primary"
                style={{ padding: '0.6rem 1.5rem', fontSize: '0.88rem', borderRadius: '8px' }}
              >
                Save Template
              </button>
            </div>
          </div>
        </div>
      )}



      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT SMTP SERVER ACCOUNT */}
      {/* ========================================================================= */}
      {showSmtpModal && editingSmtp && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(6px)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="card" style={{ width: '100%', maxWidth: '780px', maxHeight: '90vh', overflowY: 'auto', padding: '1.75rem', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
            
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem' }}>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Server size={20} style={{ color: 'var(--accent-color)' }} />
                <span>{editingSmtp.id ? 'Edit SMTP Server Gateway' : 'Add New SMTP Server Gateway'}</span>
              </h3>
              <button
                type="button"
                onClick={() => { setShowSmtpModal(false); setEditingSmtp(null); }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Master Admin: Target Client & Quota Allocation */}
            {isMasterAdmin && (
              <div style={{
                marginBottom: '1.25rem',
                padding: '0.9rem 1rem',
                background: '#f8fafc',
                borderRadius: '10px',
                border: '1.5px solid #cbd5e1',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.75rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                  <div style={{ flex: 1, minWidth: '220px' }}>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.3rem' }}>
                      🏢 Target Client / Company
                    </label>
                    <select
                      value={modalTenantId}
                      onChange={async (e) => {
                        const tid = e.target.value;
                        setModalTenantId(tid);
                        const found = tenantsList.find(t => t.id === tid);
                        setLoadingModalBranches(true);
                        try {
                          if (found) {
                            setModalQuotaInput(found.smtp_accounts_limit || 1);
                            const clientName = found.name || found.tenant_code;
                            const bRes = await getTenantBranches(found.id || clientName);
                            if (bRes.success && Array.isArray(bRes.branches)) {
                              setModalBranches(bRes.branches);
                            }
                            setEditingSmtp(prev => ({
                              ...prev,
                              branch: 'All Branches',
                              from_name: (!prev?.from_name || prev?.from_name.endsWith('Team')) ? `${clientName} Team` : prev?.from_name
                            }));
                          } else {
                            setModalQuotaInput(999);
                            const hqName = userCompany || 'SuPuja Creations';
                            const bRes = await getTenantBranches(hqName);
                            if (bRes.success && Array.isArray(bRes.branches)) {
                              setModalBranches(bRes.branches);
                            }
                            setEditingSmtp(prev => ({
                              ...prev,
                              branch: 'All Branches',
                              from_name: (!prev?.from_name || prev?.from_name.endsWith('Team')) ? `${hqName} Team` : prev?.from_name
                            }));
                          }
                        } catch (err) {
                          console.error('Error switching branches in modal:', err);
                        } finally {
                          setLoadingModalBranches(false);
                        }
                      }}
                      style={{
                        width: '100%',
                        padding: '0.45rem 0.75rem',
                        borderRadius: '6px',
                        border: '1.5px solid #6366f1',
                        fontSize: '0.85rem',
                        fontWeight: 600,
                        background: '#fff',
                        color: '#1e293b'
                      }}
                    >
                      <option value="">👑 SuPuja Creations (Master HQ)</option>
                      {tenantsList
                        .filter(t => t.id !== 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4' && t.name !== 'SuPuja Creations')
                        .map(t => (
                          <option key={t.id} value={t.id}>
                            🏢 {t.name} ({t.tenant_code})
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, color: '#1e293b', marginBottom: '0.3rem' }}>
                      🔢 Allowed Mail Accounts (Addon Quota)
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                      <button
                        type="button"
                        disabled={!modalTenantId}
                        onClick={() => setModalQuotaInput(prev => Math.max(1, prev - 1))}
                        style={{ width: '28px', height: '28px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, cursor: modalTenantId ? 'pointer' : 'not-allowed', opacity: modalTenantId ? 1 : 0.5 }}
                      >
                        -
                      </button>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        disabled={!modalTenantId}
                        value={!modalTenantId ? '∞' : modalQuotaInput}
                        onChange={(e) => setModalQuotaInput(Math.max(1, parseInt(e.target.value, 10) || 1))}
                        style={{ width: '54px', textAlign: 'center', padding: '0.3rem', borderRadius: '6px', border: '1.5px solid #6366f1', fontWeight: 700, fontSize: '0.92rem' }}
                      />
                      <button
                        type="button"
                        disabled={!modalTenantId}
                        onClick={() => setModalQuotaInput(prev => prev + 1)}
                        style={{ width: '28px', height: '28px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, cursor: modalTenantId ? 'pointer' : 'not-allowed', opacity: modalTenantId ? 1 : 0.5 }}
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                {modalTenantId ? (
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Kitne Mail Accounts / Servers Allowed:</span>
                    {[1, 2, 3, 5, 10].map(cnt => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => setModalQuotaInput(cnt)}
                        style={{
                          padding: '2px 8px',
                          borderRadius: '4px',
                          fontSize: '0.72rem',
                          fontWeight: modalQuotaInput === cnt ? 700 : 500,
                          background: modalQuotaInput === cnt ? '#4338ca' : '#fff',
                          color: modalQuotaInput === cnt ? '#fff' : '#475569',
                          border: `1px solid ${modalQuotaInput === cnt ? '#4338ca' : '#cbd5e1'}`,
                          cursor: 'pointer'
                        }}
                      >
                        {cnt} {cnt === 1 ? 'Server (Default)' : 'Servers'}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.75rem', color: '#166534', background: '#dcfce7', padding: '0.3rem 0.6rem', borderRadius: '4px', display: 'inline-block' }}>
                    ✨ Master Admin HQ has unlimited mail accounts by default. Select a client above to set their addon quota.
                  </div>
                )}
              </div>
            )}

            {/* 1-Click Presets inside modal */}
            <div style={{ marginBottom: '1.25rem', padding: '1rem', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
              <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '0.5rem' }}>
                Quick Fill with 1-Click SMTP Presets:
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {SMTP_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    onClick={() => handleApplyPresetToEditing(preset)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.35rem',
                      padding: '0.35rem 0.65rem',
                      borderRadius: '6px',
                      border: editingSmtp.host === preset.host ? '1px solid var(--accent-color)' : '1px solid var(--border-light)',
                      background: editingSmtp.host === preset.host ? 'var(--nav-active-bg)' : 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      fontSize: '0.78rem',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                  >
                    <span>{preset.icon}</span>
                    <span>{preset.name}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Form inputs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Account Name / Label *
                </label>
                <input
                  type="text"
                  value={editingSmtp.account_name || ''}
                  onChange={(e) => setEditingSmtp({ ...editingSmtp, account_name: e.target.value })}
                  placeholder="e.g. Primary Company Mail or HR Recruitment Desk"
                  style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Provider / Gateway Name
                </label>
                <input
                  type="text"
                  value={editingSmtp.provider || ''}
                  onChange={(e) => setEditingSmtp({ ...editingSmtp, provider: e.target.value })}
                  placeholder="e.g. Gmail, Outlook, Hostinger, Custom SMTP"
                  style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
              <div style={{ flex: 2 }}>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  SMTP Host Server *
                </label>
                <input
                  type="text"
                  value={editingSmtp.host || ''}
                  onChange={(e) => setEditingSmtp({ ...editingSmtp, host: e.target.value })}
                  placeholder="e.g. smtp.gmail.com or smtp.hostinger.com"
                  style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Port *
                </label>
                <input
                  type="number"
                  value={editingSmtp.port || 587}
                  onChange={(e) => setEditingSmtp({ ...editingSmtp, port: Number(e.target.value) })}
                  placeholder="587 or 465"
                  style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', paddingTop: '1.4rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editingSmtp.secure || editingSmtp.port === 465}
                    onChange={(e) => setEditingSmtp({ ...editingSmtp, secure: e.target.checked })}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--accent-color)' }}
                  />
                  <span>SSL (Port 465)</span>
                </label>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  SMTP Username / Login Email *
                </label>
                <input
                  type="text"
                  value={editingSmtp.username || ''}
                  onChange={(e) => handleUsernameChange(e.target.value)}
                  placeholder="you@yourcompany.com"
                  style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  SMTP Password / App Password *
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={editingSmtp.password || ''}
                    onChange={(e) => setEditingSmtp({ ...editingSmtp, password: e.target.value })}
                    placeholder="Enter password or App Password"
                    style={{ width: '100%', padding: '0.6rem 2.4rem 0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setShowPassword(prev => !prev)}
                    style={{ position: 'absolute', right: '0.5rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', marginBottom: '1rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Display Sender Name
                </label>
                <input
                  type="text"
                  value={editingSmtp.from_name || ''}
                  onChange={(e) => setEditingSmtp({ ...editingSmtp, from_name: e.target.value })}
                  placeholder="e.g. SuPuja HR Team"
                  style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  From Email Address
                </label>
                <input
                  type="email"
                  value={editingSmtp.from_email || ''}
                  onChange={(e) => setEditingSmtp({ ...editingSmtp, from_email: e.target.value })}
                  placeholder="Leave blank to use username"
                  style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Reply-To Email Address
                </label>
                <input
                  type="email"
                  value={editingSmtp.reply_to || ''}
                  onChange={(e) => setEditingSmtp({ ...editingSmtp, reply_to: e.target.value })}
                  placeholder="replies@yourcompany.com"
                  style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.88rem' }}
                />
              </div>
            </div>

            {/* Branch Scope & Default Setting */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1rem', padding: '0.85rem 1rem', background: 'var(--bg-primary)', borderRadius: '8px', border: '1px solid var(--border-light)' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                  Assigned Branch / Scope
                </label>
                <select
                  value={editingSmtp.branch || 'All Branches'}
                  onChange={(e) => setEditingSmtp({ ...editingSmtp, branch: e.target.value })}
                  disabled={loadingModalBranches}
                  style={{ width: '100%', padding: '0.55rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.85rem', backgroundColor: 'var(--bg-surface)' }}
                >
                  <option value="All Branches">🌐 All Branches (Global)</option>
                  {((modalBranches && modalBranches.length > 0) ? modalBranches : branches)
                    .filter(b => b.branch_name)
                    .map(b => (
                      <option key={b.id || b.branch_name} value={b.branch_name}>
                        {b.branch_code ? `${b.branch_code} — ` : ''}{b.branch_name}
                      </option>
                    ))}
                </select>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '0.5rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editingSmtp.is_default || smtpAccounts.length === 0}
                    onChange={(e) => setEditingSmtp({ ...editingSmtp, is_default: e.target.checked })}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--accent-color)' }}
                  />
                  <span>⭐ Set as Default Primary Server</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem', fontWeight: 500, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={editingSmtp.enabled !== false}
                    onChange={(e) => setEditingSmtp({ ...editingSmtp, enabled: e.target.checked })}
                    style={{ width: '16px', height: '16px', accentColor: 'var(--accent-color)' }}
                  />
                  <span>Active / Enabled Gateway</span>
                </label>
              </div>
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Default Email Signature (Optional)
              </label>
              <textarea
                rows={3}
                value={editingSmtp.signature || ''}
                onChange={(e) => setEditingSmtp({ ...editingSmtp, signature: e.target.value })}
                placeholder="Best regards,&#10;Company Team"
                style={{ width: '100%', padding: '0.6rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.85rem', resize: 'vertical' }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => { setShowSmtpModal(false); setEditingSmtp(null); }}
                className="btn-action-secondary"
                style={{ padding: '0.6rem 1.25rem', fontSize: '0.88rem' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSmtpAccountData}
                disabled={saving}
                className="btn-primary"
                style={{ padding: '0.6rem 1.5rem', fontSize: '0.88rem', borderRadius: '8px' }}
              >
                {saving ? 'Saving...' : 'Save SMTP Server'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Change Quota Modal for Master Admin */}
      {showQuickQuotaModal && selectedTenantId && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="card" style={{ width: '100%', maxWidth: '480px', padding: '1.5rem', borderRadius: '14px', border: '1px solid var(--border-light)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
              <h3 style={{ fontSize: '1.05rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <span>📧 Set Outbound SMTP Quota</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowQuickQuotaModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', margin: '0 0 1rem 0' }}>
              Client: <strong>{tenantsList.find(t => t.id === selectedTenantId)?.name}</strong> ({tenantsList.find(t => t.id === selectedTenantId)?.tenant_code})
            </p>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.75rem 1rem', background: '#f8fafc', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '1rem' }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Allowed Mail Accounts / Servers:</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <button
                  type="button"
                  onClick={() => setQuickQuotaInput(prev => Math.max(1, prev - 1))}
                  style={{ width: '28px', height: '28px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
                >
                  -
                </button>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={quickQuotaInput}
                  onChange={(e) => setQuickQuotaInput(Math.max(1, parseInt(e.target.value, 10) || 1))}
                  style={{ width: '54px', textAlign: 'center', padding: '0.3rem', borderRadius: '6px', border: '1.5px solid #6366f1', fontWeight: 700, fontSize: '0.92rem' }}
                />
                <button
                  type="button"
                  onClick={() => setQuickQuotaInput(prev => prev + 1)}
                  style={{ width: '28px', height: '28px', borderRadius: '6px', border: '1px solid #cbd5e1', background: '#fff', fontWeight: 700, cursor: 'pointer' }}
                >
                  +
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center', flexWrap: 'wrap', marginBottom: '1.25rem' }}>
              <span style={{ fontSize: '0.72rem', color: '#64748b', fontWeight: 600 }}>Quick Presets:</span>
              {[1, 2, 3, 5, 10].map(cnt => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => setQuickQuotaInput(cnt)}
                  style={{
                    padding: '2px 8px',
                    borderRadius: '4px',
                    fontSize: '0.72rem',
                    fontWeight: quickQuotaInput === cnt ? 700 : 500,
                    background: quickQuotaInput === cnt ? '#4338ca' : '#fff',
                    color: quickQuotaInput === cnt ? '#fff' : '#475569',
                    border: `1px solid ${quickQuotaInput === cnt ? '#4338ca' : '#cbd5e1'}`,
                    cursor: 'pointer'
                  }}
                >
                  {cnt} {cnt === 1 ? 'Server (Default)' : 'Servers'}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => setShowQuickQuotaModal(false)}
                className="btn-action-secondary"
                style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveQuickQuota}
                disabled={savingQuickQuota}
                className="btn-primary"
                style={{ padding: '0.5rem 1.25rem', fontSize: '0.85rem' }}
              >
                {savingQuickQuota ? 'Saving...' : 'Update Quota'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: LIVE SMTP TEST PER ACCOUNT */}
      {/* ========================================================================= */}
      {testModalAccount && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(6px)', zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div className="card" style={{ width: '100%', maxWidth: '560px', padding: '1.75rem', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
            
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
              <h3 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Send size={18} style={{ color: 'var(--accent-color)' }} />
                <span>Test SMTP: {testModalAccount.account_name}</span>
              </h3>
              <button
                type="button"
                onClick={() => setTestModalAccount(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
              >
                <X size={20} />
              </button>
            </div>

            <div style={{ background: 'var(--bg-primary)', padding: '0.85rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)', marginBottom: '1.25rem', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
              <div><strong>Host:</strong> {testModalAccount.host}:{testModalAccount.port} {testModalAccount.secure ? '(SSL)' : '(TLS)'}</div>
              <div><strong>Sender:</strong> {testModalAccount.from_name} &lt;{testModalAccount.from_email || testModalAccount.username}&gt;</div>
              <div><strong>Username:</strong> {testModalAccount.username}</div>
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                Recipient Email Address *
              </label>
              <input
                type="email"
                value={testModalRecipient}
                onChange={(e) => setTestModalRecipient(e.target.value)}
                placeholder="Enter your email to receive test message"
                style={{ width: '100%', padding: '0.65rem 0.9rem', borderRadius: '8px', border: '1px solid var(--border-light)', fontSize: '0.92rem' }}
              />
            </div>

            {testModalResult && (
              <div style={{
                marginBottom: '1.25rem',
                padding: '0.85rem 1rem',
                borderRadius: '8px',
                backgroundColor: testModalResult.success ? '#dcfce7' : '#fee2e2',
                color: testModalResult.success ? '#166534' : '#b91c1c',
                border: testModalResult.success ? '1px solid #bbf7d0' : '1px solid #fecaca',
                fontSize: '0.85rem'
              }}>
                <div style={{ fontWeight: 700, marginBottom: '0.2rem' }}>
                  {testModalResult.success ? '✅ Verified Successfully!' : '❌ SMTP Connection Error'}
                </div>
                <div>{testModalResult.message}</div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem' }}>
              <button
                type="button"
                onClick={() => setTestModalAccount(null)}
                className="btn-action-secondary"
                style={{ padding: '0.6rem 1.25rem', fontSize: '0.88rem' }}
              >
                Close
              </button>
              <button
                type="button"
                onClick={handleRunModalTest}
                disabled={testModalSending || !testModalRecipient}
                className="btn-primary"
                style={{ padding: '0.6rem 1.5rem', fontSize: '0.88rem', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
              >
                <Send size={15} />
                <span>{testModalSending ? 'Dispatching...' : 'Send Live Test'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
