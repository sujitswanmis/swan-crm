'use client';

import React, { useState, useEffect, useCallback } from 'react';
import UniversalFilterBar from '@/components/common/UniversalFilterBar';
import { 
  Wifi, 
  WifiOff, 
  ShieldCheck, 
  Clock, 
  CheckCircle2, 
  AlertTriangle, 
  RefreshCw, 
  Database, 
  HardDrive, 
  Users, 
  FileText, 
  PhoneCall, 
  FileSpreadsheet, 
  Activity,
  Lock,
  Save,
  Check,
  Sliders,
  Calendar,
  ToggleLeft,
  ToggleRight,
  AlertCircle,
  CheckSquare,
  ListTodo,
  UserCheck,
  FileCheck,
  Building2,
  PieChart,
  Bot,
  Phone,
  MessageCircle,
  Globe,
  Archive,
  Briefcase,
  Layers,
  Settings,
  Mail,
  Home,
  CalendarCheck,
  Search,
  ChevronDown,
  ChevronRight,
  Smartphone
} from 'lucide-react';
import { 
  getDailyOfflineUsage, 
  getMonthlyOfflineUsage,
  getPendingQueue, 
  getSyncHistory, 
  syncPendingQueue, 
  getLocalLeads,
  getLocalChecklists,
  getLocalDelegationTasks,
  getOfflineRules,
  saveOfflineRulesToLocal
} from '@/utils/offlineSync';
import { getOfflineRuleSettings, saveOfflineRuleSettings } from '@/app/actions/offlineRules';
import { createClient } from '@/utils/supabase/client';

const QUEUED_OFFLINE_ACTIONS = new Set([
  'homeWorkspace', 'checklistSubmit', 'delegationStatusUpdate', 'delegationCreate',
  'attendancePunch', 'attendanceRegularization', 'leadStatusUpdate',
  'leadNotes', 'leadFollowUp', 'clientRegistration', 'profileEdit', 'leadAssign',
  'recruiter'
]);

const GROUP_SECTIONS = [
  {
    id: 'productivity',
    label: '🏠 General & Productivity',
    desc: 'Home Workspace, Analytics, Smart Attendance, Smart Checklist, Delegation Tasks, Task Planner & Field Force',
    categories: ['home', 'general', 'attendance', 'checklist', 'delegation', 'field_operations']
  },
  {
    id: 'sales',
    label: '🎯 Sales & CRM',
    desc: 'New Lead Registration, Lead Data & Pipeline, Party Master, Channel Operations, Sales Targets & Location Master',
    categories: ['leads', 'sales_locations']
  },
  {
    id: 'purchase',
    label: '📦 Purchase, Vendors & MRP',
    desc: 'Vendor Management, Material Requirements Planning & Procurement Requisitions',
    categories: ['purchase']
  },
  {
    id: 'finance',
    label: '₹ Finance & Billing',
    desc: 'Billing & GST Book, Invoices, Purchases, Expenses & Reconciliation',
    categories: ['finance']
  },
  {
    id: 'hr',
    label: '👔 Human Resources & Payroll',
    desc: 'Recruiter Pipeline, Joining Process & Monthly Payroll',
    categories: ['hr']
  },
  {
    id: 'operations_admin',
    label: '🛡️ Operations & Admin',
    desc: 'Compliance & Assets Vault, Visitor & Material Gate Passes',
    categories: ['operations_admin']
  },
  {
    id: 'system',
    label: '⚙️ System & Governance',
    desc: 'User Management, Team Access, Public Users, Workflow Builder & Settings',
    categories: ['system']
  },
  {
    id: 'comm',
    label: '📞 Communications & AI',
    desc: 'Softphone, Call Admin, WhatsApp, AI Assistant, Knowledge Base & Messaging Gateways',
    categories: ['comm']
  }
];

export default function OfflineRuleModule({ userRole = 'admin', userEmail = '', masterView = false }) {
  const [isOnline, setIsOnline] = useState(true);
  const [offlineUsage, setOfflineUsage] = useState(() => getDailyOfflineUsage());
  const [monthlyUsage, setMonthlyUsage] = useState(() => getMonthlyOfflineUsage());
  const [pendingQueue, setPendingQueue] = useState([]);
  const [syncHistory, setSyncHistory] = useState([]);
  const [cachedLeadsCount, setCachedLeadsCount] = useState(0);
  const [cachedNotesCount, setCachedNotesCount] = useState(0);
  const [cachedChecklistsCount, setCachedChecklistsCount] = useState(0);
  const [cachedDelegationsCount, setCachedDelegationsCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState({ type: '', text: '' });

  // Configurable Rules State
  const [rules, setRules] = useState(() => getOfflineRules());
  const [hasChanges, setHasChanges] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'enabled' | 'disabled'
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState({});

  const supabase = createClient();

  // Load cloud rules and device stats
  const loadAll = useCallback(async (refreshRules = true) => {
    if (typeof window !== 'undefined') {
      setIsOnline(navigator.onLine);
      setOfflineUsage(getDailyOfflineUsage());
      setMonthlyUsage(getMonthlyOfflineUsage());
    }

    try {
      // Local policy is usable immediately, including after an offline refresh.
      if (refreshRules) {
        setRules(getOfflineRules());
        if (typeof navigator !== 'undefined' && navigator.onLine) {
          const res = await getOfflineRuleSettings();
          if (res?.success && res.settings) {
            setRules(res.settings);
            saveOfflineRulesToLocal(res.settings);
          }
        }
      }

      // 2. Queue and cache stats
      const queue = await getPendingQueue();
      setPendingQueue(queue || []);
      const hist = await getSyncHistory();
      setSyncHistory(hist || []);

      const cached = await getLocalLeads();
      if (Array.isArray(cached)) {
        setCachedLeadsCount(cached.length);
        let noteCount = 0;
        for (const l of cached) {
          if (Array.isArray(l.lead_notes)) noteCount += l.lead_notes.length;
        }
        setCachedNotesCount(noteCount);
      }

      const cachedChecklists = await getLocalChecklists(userEmail);
      if (Array.isArray(cachedChecklists)) {
        setCachedChecklistsCount(cachedChecklists.length);
      }

      const cachedDelegations = await getLocalDelegationTasks(userEmail);
      if (Array.isArray(cachedDelegations)) {
        setCachedDelegationsCount(cachedDelegations.length);
      }
    } catch (err) {
      console.warn('Error loading offline rule data:', err);
    }
  }, [userEmail]);

  useEffect(() => {
    loadAll();

    const handleOnline = () => {
      setIsOnline(true);
      loadAll();
    };
    const handleOffline = () => {
      setIsOnline(false);
      loadAll();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const handleQueueChanged = () => { loadAll(false); };
    window.addEventListener('supuja_offline_queue_changed', handleQueueChanged);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('supuja_offline_queue_changed', handleQueueChanged);
    };
  }, [loadAll]);

  // Handle Save
  const handleSaveRules = async () => {
    setIsSaving(true);
    setStatusMsg({ type: 'info', text: 'Saving offline policy rules to cloud...' });
    try {
      const res = await saveOfflineRuleSettings(rules);
      if (res.success) {
        saveOfflineRulesToLocal(res.settings);
        setRules(res.settings);
        setHasChanges(false);
        setStatusMsg({ type: 'success', text: '✅ Offline Rules saved. Other devices will load the policy when online.' });
        setOfflineUsage(getDailyOfflineUsage());
        setMonthlyUsage(getMonthlyOfflineUsage());
      } else {
        setStatusMsg({ type: 'error', text: 'Failed to save: ' + (res.error || 'Unknown error') });
      }
    } catch (e) {
      setStatusMsg({ type: 'error', text: 'Error saving rules: ' + (e.message || 'Unknown') });
    } finally {
      setIsSaving(false);
      setTimeout(() => setStatusMsg({ type: '', text: '' }), 6000);
    }
  };

  // Manual Sync
  const handleManualSync = async () => {
    if (isSyncing || !navigator.onLine) return;
    setIsSyncing(true);
    setStatusMsg({ type: 'info', text: 'Flushing pending queue to Supabase cloud...' });
    try {
      const res = await syncPendingQueue(supabase);
      if (res?.failed > 0 && res?.count > 0) {
        setStatusMsg({ type: 'error', text: `⚠️ Synced ${res.count} item(s), but ${res.failed} item(s) failed. Check Live Queue errors below.` });
      } else if (res?.failed > 0) {
        setStatusMsg({ type: 'error', text: `❌ ${res.failed} offline update(s) could not sync. Check Live Queue errors below.` });
      } else {
        setStatusMsg({ type: 'success', text: `🎉 Successfully synced ${res?.count || 0} offline updates to cloud!` });
      }
      await loadAll();
    } catch (e) {
      setStatusMsg({ type: 'error', text: 'Sync failed: ' + (e.message || 'Unknown error') });
    } finally {
      setIsSyncing(false);
      setTimeout(() => setStatusMsg({ type: '', text: '' }), 5000);
    }
  };

  const updateFeature = (key, val) => {
    setRules(prev => ({
      ...prev,
      features: {
        ...prev.features,
        [key]: val
      }
    }));
    setHasChanges(true);
  };

  const updateGroupFeatures = (keys, val) => {
    setRules(prev => {
      const nextFeatures = { ...(prev.features || {}) };
      keys.forEach((k) => { nextFeatures[k] = val; });
      return { ...prev, features: nextFeatures };
    });
    setHasChanges(true);
  };

  const DEFAULT_PULL_TO_REFRESH = {
    enabled: true,
    deadZonePx: 78,
    pullThresholdPx: 195,
    minDurationMs: 450,
    minHoldMs: 150
  };
  const pullRefreshConfig = {
    ...DEFAULT_PULL_TO_REFRESH,
    ...(rules.mobilePullToRefresh || {})
  };
  const totalPullDistancePx = Number(pullRefreshConfig.deadZonePx ?? 78) + Number(pullRefreshConfig.pullThresholdPx ?? 195);

  const updatePullToRefresh = (patch) => {
    setRules(prev => ({
      ...prev,
      mobilePullToRefresh: {
        ...DEFAULT_PULL_TO_REFRESH,
        ...(prev.mobilePullToRefresh || {}),
        ...patch
      }
    }));
    setHasChanges(true);
  };

  const featureConfigs = [
    // 📋 Smart Checklist Operations
    {
      key: 'checklistSubmit',
      category: 'checklist',
      categoryLabel: 'Smart Checklist',
      title: 'Smart Checklist Submissions & Slot Responses',
      desc: 'Allow employees to complete, fill checklists, and submit slot responses while offline in the field.',
      icon: CheckSquare
    },
    {
      key: 'checklistTemplateEdit',
      category: 'checklist',
      categoryLabel: 'Smart Checklist',
      title: 'Checklist Template Builder & Configuration',
      desc: 'Allow Admins/Managers to create or modify checklist templates and timing slots offline.',
      icon: FileSpreadsheet,
      warning: 'Recommended: Disabled to prevent schedule definition conflicts.'
    },

    // 👥 Task & Delegation Operations
    {
      key: 'delegationStatusUpdate',
      category: 'delegation',
      categoryLabel: 'Delegation Tasks',
      title: 'Delegation Task Execution & Subtasks',
      desc: 'Allow assignees to mark tasks In-Progress, tick subtasks, and submit completion proof offline.',
      icon: ListTodo
    },
    {
      key: 'delegationCreate',
      category: 'delegation',
      categoryLabel: 'Delegation Tasks',
      title: 'Assign New Delegation Task',
      desc: 'Allow managers and colleagues to delegate new tasks with deadlines to employees while offline.',
      icon: Users
    },
    {
      key: 'delegationApproval',
      category: 'delegation',
      categoryLabel: 'Delegation Tasks',
      title: 'Delegation Task Review & Rating Approval',
      desc: 'Allow delegators to verify, give 5-star ratings, and approve completed tasks while offline.',
      icon: UserCheck,
      warning: 'Recommended: Disabled to prevent concurrent rating conflicts.'
    },

    // ⏰ Attendance & Workforce Operations
    {
      key: 'attendancePunch',
      category: 'attendance',
      categoryLabel: 'Smart Attendance',
      title: 'Smart Attendance Punch Station',
      desc: 'Allow employees to record Punch-In and Punch-Out with GPS location offline.',
      icon: Clock
    },
    {
      key: 'attendanceRegularization',
      category: 'attendance',
      categoryLabel: 'Smart Attendance',
      title: 'Missing Punch Regularization Requests',
      desc: 'Allow employees to submit attendance regularization requests and explanations offline.',
      icon: FileCheck
    },

    // 🎯 Sales & Lead Operations
    {
      key: 'leadStatusUpdate',
      category: 'leads',
      categoryLabel: 'Leads & Sales',
      title: 'Lead Pipeline Stage Updates',
      desc: 'Allow employees to change lead stages (New, Contact, Qualification, Follow-up, etc.) while offline.',
      icon: CheckCircle2
    },
    {
      key: 'leadNotes',
      category: 'leads',
      categoryLabel: 'Leads & Sales',
      title: 'Customer Remarks & Notes',
      desc: 'Allow employees to add customer discussion notes and remarks without active internet.',
      icon: FileText
    },
    {
      key: 'leadFollowUp',
      category: 'leads',
      categoryLabel: 'Leads & Sales',
      title: 'Follow-up Date Scheduling',
      desc: 'Allow agents to schedule upcoming follow-up reminder dates offline.',
      icon: Clock
    },
    {
      key: 'clientRegistration',
      category: 'leads',
      categoryLabel: 'Leads & Sales',
      title: 'New Client Registration Form',
      desc: 'Allow agents to fill and submit complete new lead/client registration forms offline.',
      icon: ShieldCheck
    },
    {
      key: 'profileEdit',
      category: 'leads',
      categoryLabel: 'Leads & Sales',
      title: 'Lead Profile Details Editing',
      desc: 'Allow modifying phone, email, contact person, or address while disconnected.',
      icon: Sliders
    },
    {
      key: 'leadAssign',
      category: 'leads',
      categoryLabel: 'Leads & Sales',
      title: 'Lead Re-Assignment / Transfer',
      desc: 'Allow reassigning leads to another employee while offline.',
      icon: Users,
      warning: 'Disabling prevents two agents from claiming the same lead simultaneously.'
    },
    {
      key: 'clientReport',
      category: 'leads',
      categoryLabel: 'Leads & Sales',
      title: 'Client Registered Report & Analytics',
      desc: 'Allow browsing registered clients summary and conversion reports offline.',
      icon: FileText
    },

    {
      key: 'fieldForce',
      category: 'field_operations',
      categoryLabel: 'Field Operations',
      title: 'Field Force',
      desc: 'Allow Field Force screens to open offline. Available data depends on the tab and the device cache.',
      icon: Activity,
      offlineSaveNotice: 'Keep this off for staff who record visits until offline check-in and check-out sync has been verified.'
    },

    // 🏢 Sales & Locations
    {
      key: 'partyMasterEdit',
      category: 'sales_locations',
      categoryLabel: 'Sales & Locations',
      title: 'Party Master & Customer Profiles',
      desc: 'Allow creating or modifying business party master profiles while disconnected.',
      icon: Building2
    },
    {
      key: 'locationMaster',
      category: 'sales_locations',
      categoryLabel: 'Sales & Locations',
      title: 'Location Master Directory',
      desc: 'Allow browsing states, districts, tehsils, blocks, and PIN codes while offline.',
      icon: Globe
    },
    {
      key: 'orders',
      category: 'sales_locations',
      categoryLabel: 'Sales & Locations',
      title: 'Order Management & Tracking',
      desc: 'Allow viewing customer sales orders and order status offline.',
      icon: Briefcase
    },
    {
      key: 'channelOperations',
      category: 'sales_locations',
      categoryLabel: 'Sales & Locations',
      title: 'Channel Operations (Order Follow-up, Health Checks, Complaints & End Customers)',
      desc: 'Allow Daily Order Follow-up, Monthly Health Checks, Complaint Management, and End Customer Master to open offline from device cache.',
      icon: Layers
    },
    {
      key: 'salesTargetLocations',
      category: 'sales_locations',
      categoryLabel: 'Sales & Locations',
      title: 'Sales Target & Locations',
      desc: 'Allow viewing sales area targets and assigned locations offline from cache.',
      icon: Sliders
    },

    // 📦 Purchase & Production
    {
      key: 'vendorManagement',
      category: 'purchase',
      categoryLabel: 'Purchase & MRP',
      title: 'Vendor Management & Procurement',
      desc: 'Keep online-only to prevent stale PO approvals, GRN stock conflicts, and vendor KYC drift.',
      icon: Briefcase,
      warning: 'Recommended: Online Only for live PO approvals, GRN QC, and invoice matching.'
    },
    {
      key: 'mrp',
      category: 'purchase',
      categoryLabel: 'Purchase & MRP',
      title: 'MRP System (Material Planning)',
      desc: 'Allow browsing material requirements planning and BOM records offline.',
      icon: Archive
    },
    {
      key: 'mrpAgainst',
      category: 'purchase',
      categoryLabel: 'Purchase & MRP',
      title: 'MRP Against (Procurement Requisitions)',
      desc: 'Allow viewing purchase indent and procurement tracking records offline.',
      icon: Layers
    },

    // ₹ Finance & Billing
    {
      key: 'financeGst',
      category: 'finance',
      categoryLabel: 'Finance & GST',
      title: 'Billing & GST Book',
      desc: 'Tax invoices, credit/debit notes, bank reconciliation, and ledger entries.',
      icon: FileSpreadsheet,
      warning: 'Recommended: Online Only to protect GST invoice numbering and ledger accuracy.'
    },

    // 👔 Human Resources
    {
      key: 'recruiter',
      category: 'hr',
      categoryLabel: 'Human Resources',
      title: 'Recruiter Dashboard (S00-S09 Pipeline)',
      desc: 'Allow recruiters to view candidate profiles, interview status, and stages offline.',
      icon: Users
    },
    {
      key: 'joining',
      category: 'hr',
      categoryLabel: 'Human Resources',
      title: 'Joining & Onboarding Process',
      desc: 'Allow HR to track candidate onboarding checklist and joining documents offline.',
      icon: UserCheck
    },
    {
      key: 'payroll',
      category: 'hr',
      categoryLabel: 'Human Resources',
      title: 'Payroll & Salary Processing',
      desc: 'Salary structures, monthly runs, loans, gratuity, and payslips.',
      icon: FileCheck,
      warning: 'Recommended: Online Only to prevent salary calculation and lock conflicts.'
    },

    // 🛡️ Operations & Admin
    {
      key: 'complianceAssets',
      category: 'operations_admin',
      categoryLabel: 'Operations & Admin',
      title: 'Compliance & Company Assets',
      desc: 'Licenses, contracts, recurring bills, asset register, and custody handovers.',
      icon: ShieldCheck
    },
    {
      key: 'visitorGatePass',
      category: 'operations_admin',
      categoryLabel: 'Operations & Admin',
      title: 'Visitor & Gate Pass (RGP/NRGP)',
      desc: 'Security desk check-in/out, QR verification, and material return tracking.',
      icon: Lock,
      warning: 'Recommended: Online Only for real-time gate entry/exit verification.'
    },

    // 🏠 Home Workspace
    {
      key: 'homeWorkspace',
      category: 'home',
      categoryLabel: 'Home Workspace',
      title: 'Home Workspace & Quick Punch',
      desc: 'Allow Home Workspace widgets and Smart Quick Punch In/Out (queued offline) while disconnected.',
      icon: Home
    },

    // 📊 General & Analytics
    {
      key: 'taskPlanner',
      category: 'general',
      categoryLabel: 'General & Analytics',
      title: 'Task Planner (Day / Week / Kanban)',
      desc: 'Allow opening cached Task Planner boards and time-blocks while disconnected.',
      icon: CalendarCheck,
      offlineSaveNotice: 'Read-only cached view offline; task edits still require internet until planner write-queue is wired.'
    },
    {
      key: 'analytics',
      category: 'general',
      categoryLabel: 'General & Analytics',
      title: 'Executive Analytics Dashboard',
      desc: 'Allow viewing cached high-level performance charts and KPI counters offline.',
      icon: PieChart
    },

    // ⚙️ System & Workplace
    {
      key: 'workplaceWms',
      category: 'system',
      categoryLabel: 'System & WMS',
      title: 'Workflow Builder & Workplace WMS',
      desc: 'Allow browsing workflow definitions, staff directory, designations, and organizational chart offline.',
      icon: Building2
    },
    {
      key: 'userManagement',
      category: 'system',
      categoryLabel: 'System & WMS',
      title: 'User Management (Users, Roles, Hierarchy, Audit & Sessions)',
      desc: 'Allow viewing User Manage, Roles & Permissions, Org Hierarchy, Audit Logs, and Active Sessions offline.',
      icon: Users,
      warning: 'Recommended: Online Only to prevent security, role, and session synchronization conflicts.'
    },
    {
      key: 'teamManagement',
      category: 'system',
      categoryLabel: 'System & WMS',
      title: 'Team Management & User Access Control',
      desc: 'Allow managing employee permissions and roles offline.',
      icon: Users,
      warning: 'Recommended: Online Only to prevent permission synchronization conflicts.'
    },
    {
      key: 'publicUsers',
      category: 'system',
      categoryLabel: 'System & WMS',
      title: 'Public User Account Management',
      desc: 'Allow browsing public portal users and customer accounts offline.',
      icon: Users
    },
    {
      key: 'settings',
      category: 'system',
      categoryLabel: 'System & WMS',
      title: 'System Settings & Security Config',
      desc: 'Allow configuring business preferences and viewing offline rules while disconnected.',
      icon: Settings
    },

    // 📞 Telephony, WhatsApp & AI
    {
      key: 'callCenter',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'Softphone & Call Center',
      desc: 'VoIP calling station. Requires active SIP internet connection.',
      icon: PhoneCall,
      warning: 'Real-time VoIP voice streams cannot operate without active internet connection.'
    },
    {
      key: 'callAdmin',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'Call Admin & Agent Endpoints',
      desc: 'Allow viewing SIP extension configurations and call history logs offline.',
      icon: Phone
    },
    {
      key: 'aiCallCenter',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'Autonomous AI Call Center',
      desc: 'AI automated calling campaigns and speech analysis.',
      icon: Bot,
      warning: 'Real-time AI voice agents require active cloud network connection.'
    },
    {
      key: 'whatsappOfficial',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'Official Meta WhatsApp Business',
      desc: 'Cloud API messaging and approved templates broadcast.',
      icon: MessageCircle,
      warning: 'Requires active internet connection to deliver WhatsApp API messages.'
    },
    {
      key: 'whatsappUnofficial',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'WhatsApp Multi-Device Web Inbox',
      desc: 'Live chat inbox and instance QR manager.',
      icon: MessageCircle,
      warning: 'Requires active WebSocket connection to mobile device instance.'
    },
    {
      key: 'aiAssistant',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'New Swan AI Assistant (LLM)',
      desc: 'Smart generative assistant. Requires active cloud neural network.',
      icon: Bot,
      warning: 'Requires active cloud AI network connection.'
    },
    {
      key: 'aiAdmin',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'User AI Usage & Token Tracking',
      desc: 'Monitor token consumption and employee quotas.',
      icon: Bot
    },
    {
      key: 'aiKnowledgeBase',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'AI Knowledge Base (RAG)',
      desc: 'Vector embeddings and knowledge documents manager.',
      icon: Database
    },
    {
      key: 'adminMessageConfig',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'Messaging Gateway Configuration (Email / SMS / RCS / Admin Config)',
      desc: 'Manage SMTP Email, Twilio/SMS, RCS, and Admin Message gateway configurations offline.',
      icon: Mail
    },
    {
      key: 'callContacts',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'Call Center Contact List',
      desc: 'Allow browsing telecalling contact directory offline from local cache.',
      icon: Phone
    },
    {
      key: 'emailConfig',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'Email Configuration & Campaigns',
      desc: 'SMTP settings, email templates, digests, and broadcast campaigns.',
      icon: Mail,
      warning: 'Requires active internet connection to send SMTP emails and verify tests.'
    },
    {
      key: 'smsConfig',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'SMS Configuration',
      desc: 'Standard SMS gateway setup and campaign settings.',
      icon: MessageCircle
    },
    {
      key: 'rcsConfig',
      category: 'comm',
      categoryLabel: 'Communications & AI',
      title: 'RCS Configuration',
      desc: 'RCS messaging setup and webhook settings.',
      icon: MessageCircle
    }
  ];

  return (
    <div className="py-1 w-full text-ink">
      
      {/* Top Banner & Header */}
      <div className={masterView ? "crm-saas-card p-4 mb-4 flex justify-between items-center flex-wrap gap-4" : "mb-8 flex justify-between items-start flex-wrap gap-4"}>
        <div className="flex items-center gap-3 mb-1">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center text-white shadow-md shrink-0">
            <ShieldCheck size={26} />
          </div>
          <div>
            {masterView ? <h2 className="text-lg font-bold m-0">Offline rules &amp; sync policy</h2> :
              <h1 className="text-2xl font-extrabold m-0 text-ink">Offline Rule &amp; Policy Center</h1>}
            <p className="hidden md:block m-0 text-sm text-muted">
              Configure offline permissions, daily &amp; monthly time quotas, and process-level toggles
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-3 flex-wrap">
          <div className={`inline-flex items-center gap-2 px-4 py-2 rounded-full border text-[13px] font-semibold ${
            isOnline
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-600 dark:text-emerald-400'
              : 'bg-red-500/10 border-red-500/25 text-red-600 dark:text-red-400'
          }`}>
            {isOnline ? <Wifi size={16} /> : <WifiOff size={16} />}
            <span>{isOnline ? 'Online Connected' : 'Offline Disconnected'}</span>
          </div>

          <button
            type="button"
            onClick={handleManualSync}
            disabled={isSyncing || !isOnline || pendingQueue.length === 0}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-surface border border-line font-semibold text-[13px] transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed tabular-nums ${
              pendingQueue.length > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted'
            }`}
          >
            <RefreshCw size={15} className={isSyncing ? 'animate-spin' : ''} />
            <span>{isSyncing ? 'Syncing...' : `Sync Queue (${pendingQueue.length})`}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveRules}
            disabled={isSaving || !hasChanges}
            className={`inline-flex items-center gap-2 px-5 py-2 rounded-lg font-bold text-[13px] transition ${
              hasChanges
                ? 'bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-white shadow-sm cursor-pointer'
                : 'bg-canvas border border-line text-muted opacity-70 cursor-not-allowed'
            }`}
          >
            <Save size={16} />
            <span>{isSaving ? 'Saving...' : hasChanges ? 'Save Changes' : 'Rules Saved'}</span>
          </button>
        </div>
      </div>

      {statusMsg.text && (
        <div className={`mb-6 px-5 py-3.5 rounded-xl border text-sm font-semibold ${
          statusMsg.type === 'success'
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
            : statusMsg.type === 'info'
            ? 'bg-blue-500/10 border-blue-500/30 text-blue-600 dark:text-blue-400'
            : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400'
        }`}>
          {statusMsg.text}
        </div>
      )}

      {/* SECTION 1: MASTER SWITCH & QUOTA LIMITS */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-6 mb-4 md:mb-8">
        
        {/* Master Switch Card */}
        <div className={`crm-saas-card ${masterView ? 'p-4 sm:p-5' : 'p-6'}`}>
          <div className="flex justify-between items-center mb-4">
            <div>
              <span className="text-xs font-bold text-muted tracking-wider uppercase">
                MASTER SWITCH
              </span>
              <h3 className="m-0 mt-1 text-lg font-bold text-ink">
                Enable Offline Mode
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                setRules(r => ({ ...r, isOfflineEnabled: !r.isOfflineEnabled }));
                setHasChanges(true);
              }}
              className={`bg-transparent border-0 cursor-pointer p-0 flex items-center transition-colors ${
                rules.isOfflineEnabled ? 'text-emerald-500' : 'text-muted'
              }`}
            >
              {rules.isOfflineEnabled ? <ToggleRight size={44} /> : <ToggleLeft size={44} />}
            </button>
          </div>

          <p className="text-[0.85rem] text-muted leading-relaxed m-0 mb-4">
            {rules.isOfflineEnabled 
              ? '🟢 Offline mode is enabled. Previously cached data and implemented device-queued actions can work while disconnected.'
              : '🔴 Offline mode is globally DISABLED. The CRM operates in strict online-only mode; disconnected actions will prompt internet requirement.'}
          </p>

          <div className={`px-4 py-3 rounded-lg border border-solid text-[0.8rem] font-semibold ${
            rules.isOfflineEnabled
              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300'
              : 'bg-red-500/10 border-red-500/25 text-red-700 dark:text-red-300'
          }`}>
            Status: {rules.isOfflineEnabled ? 'Supported actions use the device queue when disconnected' : 'Offline queuing blocked'}
          </div>

          <div className="mt-4 pt-3.5 border-0 border-t border-solid border-line flex flex-col gap-2.5">
            <div className="flex justify-between items-center text-[0.8rem]">
              <span className="font-semibold text-ink">Auto-Sync on Reconnect</span>
              <button
                type="button"
                onClick={() => {
                  setRules(r => ({ ...r, autoSyncOnReconnect: !r.autoSyncOnReconnect }));
                  setHasChanges(true);
                }}
                className={`bg-transparent border-0 cursor-pointer p-0 flex items-center transition-colors ${
                  rules.autoSyncOnReconnect ? 'text-emerald-500' : 'text-muted'
                }`}
              >
                {rules.autoSyncOnReconnect ? <ToggleRight size={32} /> : <ToggleLeft size={32} />}
              </button>
            </div>
            <div className="flex justify-between items-center text-[0.8rem]">
              <span className="font-semibold text-ink">Max Queue Items / Device</span>
              <input
                type="number"
                min="50"
                max="2000"
                step="50"
                value={rules.maxQueueItemsPerDevice ?? 500}
                onChange={(e) => {
                  const val = Math.min(2000, Math.max(50, parseInt(e.target.value, 10) || 500));
                  setRules(r => ({ ...r, maxQueueItemsPerDevice: val }));
                  setHasChanges(true);
                }}
                className="crm-saas-input w-[84px] px-2 py-1 text-[0.8rem] font-bold text-right tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Daily Quota Control */}
        <div className={`crm-saas-card ${masterView ? 'p-4 sm:p-5' : 'p-6'}`}>
          <div className="flex justify-between items-center mb-2 gap-2">
            <div>
              <span className="text-xs font-bold text-muted tracking-wider uppercase">
                TIME QUOTA
              </span>
              <h3 className="m-0 mt-1 text-lg font-bold text-ink">
                Daily Offline Limit
              </h3>
            </div>
            <span className="text-lg font-extrabold text-blue-600 dark:text-blue-400 tabular-nums shrink-0">
              {rules.dailyQuotaHours} Hours / Day
            </span>
          </div>

          <p className="text-[0.85rem] text-muted m-0 mb-4">
            Maximum consecutive/cumulative offline hours allowed for an employee in a single calendar day.
          </p>

          <input
            type="range"
            min="1"
            max="24"
            step="1"
            value={rules.dailyQuotaHours}
            onChange={(e) => {
              const val = parseInt(e.target.value, 10);
              setRules(r => ({ ...r, dailyQuotaHours: val }));
              setHasChanges(true);
            }}
            className="w-full accent-blue-600 mb-3 border-0"
          />

          {/* Quick Presets */}
          <div className="flex gap-2 flex-wrap">
            {[2, 4, 5, 8, 12].map(h => (
              <button
                key={h}
                type="button"
                onClick={() => {
                  setRules(r => ({ ...r, dailyQuotaHours: h }));
                  setHasChanges(true);
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md border border-solid cursor-pointer transition-colors tabular-nums ${
                  rules.dailyQuotaHours === h
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-raised text-ink border-line hover:border-line-strong'
                }`}
              >
                {h}h
              </button>
            ))}
          </div>

          <div className="mt-3.5 text-xs text-muted flex justify-between tabular-nums">
            <span>Today Used: <strong className="text-ink">{offlineUsage.formattedUsed}</strong></span>
            <span>Remaining: <strong className="text-ink">{offlineUsage.formattedRemaining}</strong></span>
          </div>
        </div>

        {/* Monthly Quota Control */}
        <div className={`crm-saas-card ${masterView ? 'p-4 sm:p-5' : 'p-6'}`}>
          <div className="flex justify-between items-center mb-2 gap-2">
            <div>
              <span className="text-xs font-bold text-muted tracking-wider uppercase">
                MONTHLY CAP
              </span>
              <h3 className="m-0 mt-1 text-lg font-bold text-ink">
                Monthly Offline Limit
              </h3>
            </div>
            <span className="text-lg font-extrabold text-purple-600 dark:text-purple-400 tabular-nums shrink-0">
              {rules.monthlyQuotaHours} Hours / Month
            </span>
          </div>

          <p className="text-[0.85rem] text-muted m-0 mb-4">
            Maximum monthly offline cumulative limit across the billing/calendar month.
          </p>

          <input
            type="range"
            min="10"
            max="200"
            step="5"
            value={rules.monthlyQuotaHours}
            onChange={(e) => {
              const val = parseInt(e.target.value, 10);
              setRules(r => ({ ...r, monthlyQuotaHours: val }));
              setHasChanges(true);
            }}
            className="w-full accent-purple-600 mb-3 border-0"
          />

          {/* Monthly Presets */}
          <div className="flex gap-2 flex-wrap">
            {[20, 40, 50, 80, 100].map(h => (
              <button
                key={h}
                type="button"
                onClick={() => {
                  setRules(r => ({ ...r, monthlyQuotaHours: h }));
                  setHasChanges(true);
                }}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md border border-solid cursor-pointer transition-colors tabular-nums ${
                  rules.monthlyQuotaHours === h
                    ? 'bg-purple-600 text-white border-purple-600'
                    : 'bg-raised text-ink border-line hover:border-line-strong'
                }`}
              >
                {h}h
              </button>
            ))}
          </div>

          <div className="mt-3.5 text-xs text-muted flex justify-between tabular-nums">
            <span>This Month Used: <strong className="text-ink">{monthlyUsage.hoursUsed}h</strong></span>
            <span>Remaining: <strong className="text-ink">{monthlyUsage.hoursRemaining}h</strong></span>
          </div>
        </div>

      </div>

      {/* SECTION 1B: MOBILE PULL-TO-REFRESH GESTURE POLICY */}
      <div className="crm-saas-card p-5 sm:p-6 mb-8">
        <div className="flex justify-between items-start flex-wrap gap-4 mb-4">
          <div className="flex items-start gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              pullRefreshConfig.enabled
                ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'bg-slate-500/15 text-muted'
            }`}>
              <Smartphone size={20} />
            </div>
            <div>
              <span className="text-xs font-bold text-muted tracking-wider uppercase">
                MOBILE GESTURE POLICY
              </span>
              <h3 className="m-0 mt-0.5 text-lg font-bold text-ink">
                Mobile Pull-to-Refresh Gesture Policy
              </h3>
              <p className="m-0 mt-1 text-[0.84rem] text-muted leading-relaxed">
                Controls mobile browser &amp; Android App pull-down refresh distance and anti-flick protection. Changes sync automatically to all employee devices.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className={`px-3 py-1 rounded-full text-xs font-bold border border-solid tabular-nums ${
              pullRefreshConfig.enabled
                ? 'bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/25'
                : 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/25'
            }`}>
              {pullRefreshConfig.enabled ? `Total Pull: ${totalPullDistancePx}px` : 'Disabled'}
            </span>
            <button
              type="button"
              onClick={() => updatePullToRefresh({ enabled: !pullRefreshConfig.enabled })}
              className={`bg-transparent border-0 cursor-pointer p-0 flex items-center transition-colors ${
                pullRefreshConfig.enabled ? 'text-emerald-500' : 'text-muted'
              }`}
              title={pullRefreshConfig.enabled ? 'Disable mobile pull-to-refresh' : 'Enable mobile pull-to-refresh'}
            >
              {pullRefreshConfig.enabled ? <ToggleRight size={42} /> : <ToggleLeft size={42} />}
            </button>
          </div>
        </div>

        {/* Quick Sensitivity Presets */}
        <div className="flex items-center gap-2 flex-wrap mb-4">
          <span className="text-xs font-bold text-muted mr-1">
            Quick Presets:
          </span>
          {[
            { label: 'Easy (180px)', deadZonePx: 50, pullThresholdPx: 130 },
            { label: 'Previous Default (210px)', deadZonePx: 60, pullThresholdPx: 150 },
            { label: 'Recommended +30% (273px)', deadZonePx: 78, pullThresholdPx: 195 },
            { label: 'Strict (340px)', deadZonePx: 100, pullThresholdPx: 240 },
            { label: 'Extra Strict (420px)', deadZonePx: 120, pullThresholdPx: 300 }
          ].map((preset) => {
            const isActive =
              Number(pullRefreshConfig.deadZonePx) === preset.deadZonePx &&
              Number(pullRefreshConfig.pullThresholdPx) === preset.pullThresholdPx;
            return (
              <button
                key={preset.label}
                type="button"
                disabled={!pullRefreshConfig.enabled}
                onClick={() => updatePullToRefresh({ deadZonePx: preset.deadZonePx, pullThresholdPx: preset.pullThresholdPx })}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md border border-solid transition-colors tabular-nums ${
                  isActive
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-raised text-ink border-line hover:border-line-strong'
                } ${pullRefreshConfig.enabled ? 'cursor-pointer opacity-100' : 'cursor-not-allowed opacity-55'}`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Sliders Grid */}
        <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 ${pullRefreshConfig.enabled ? 'opacity-100' : 'opacity-55'}`}>
          {/* 1. Dead-Zone Distance */}
          <div className="px-4 py-3.5 rounded-xl bg-raised border border-solid border-line">
            <div className="flex justify-between items-center mb-1.5">
              <span className="text-[0.82rem] font-bold text-ink">Dead-Zone Distance</span>
              <span className="text-[0.82rem] font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">{pullRefreshConfig.deadZonePx}px</span>
            </div>
            <input
              type="range"
              min="30"
              max="250"
              step="1"
              disabled={!pullRefreshConfig.enabled}
              value={pullRefreshConfig.deadZonePx}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                updatePullToRefresh({ deadZonePx: Number.isNaN(val) ? 78 : val });
              }}
              className="w-full accent-blue-600 mb-1.5 border-0"
            />
            <div className="text-[0.72rem] text-muted">
              Initial pull distance ignored before the refresh pill appears.
            </div>
          </div>

          {/* 2. Active Pull Distance */}
          <div className="px-4 py-3.5 rounded-xl bg-raised border border-solid border-line">
            <div className="flex justify-between items-center mb-1.5">
              <span className="text-[0.82rem] font-bold text-ink">Active Pull Distance</span>
              <span className="text-[0.82rem] font-extrabold text-blue-600 dark:text-blue-400 tabular-nums">{pullRefreshConfig.pullThresholdPx}px</span>
            </div>
            <input
              type="range"
              min="80"
              max="450"
              step="5"
              disabled={!pullRefreshConfig.enabled}
              value={pullRefreshConfig.pullThresholdPx}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                updatePullToRefresh({ pullThresholdPx: Number.isNaN(val) ? 195 : val });
              }}
              className="w-full accent-blue-600 mb-1.5 border-0"
            />
            <div className="text-[0.72rem] text-muted">
              Drag distance after dead-zone required to reach 100% ready state.
            </div>
          </div>

          {/* 3. Min Gesture Time */}
          <div className="px-4 py-3.5 rounded-xl bg-raised border border-solid border-line">
            <div className="flex justify-between items-center mb-1.5">
              <span className="text-[0.82rem] font-bold text-ink">Min Gesture Time</span>
              <span className="text-[0.82rem] font-extrabold text-purple-600 dark:text-purple-400 tabular-nums">{pullRefreshConfig.minDurationMs}ms</span>
            </div>
            <input
              type="range"
              min="150"
              max="1500"
              step="50"
              disabled={!pullRefreshConfig.enabled}
              value={pullRefreshConfig.minDurationMs}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                updatePullToRefresh({ minDurationMs: Number.isNaN(val) ? 450 : val });
              }}
              className="w-full accent-purple-600 mb-1.5 border-0"
            />
            <div className="text-[0.72rem] text-muted">
              Anti-flick guard rejecting quick accidental swipe jerks.
            </div>
          </div>

          {/* 4. Hold Time at 100% */}
          <div className="px-4 py-3.5 rounded-xl bg-raised border border-solid border-line">
            <div className="flex justify-between items-center mb-1.5">
              <span className="text-[0.82rem] font-bold text-ink">Hold Time at 100%</span>
              <span className="text-[0.82rem] font-extrabold text-emerald-600 dark:text-emerald-400 tabular-nums">{pullRefreshConfig.minHoldMs}ms</span>
            </div>
            <input
              type="range"
              min="0"
              max="1000"
              step="25"
              disabled={!pullRefreshConfig.enabled}
              value={pullRefreshConfig.minHoldMs}
              onChange={(e) => {
                const val = parseInt(e.target.value, 10);
                updatePullToRefresh({ minHoldMs: Number.isNaN(val) ? 150 : val });
              }}
              className="w-full accent-emerald-600 mb-1.5 border-0"
            />
            <div className="text-[0.72rem] text-muted">
              Finger hold duration at 100% before releasing to trigger reload.
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 2: PROCESS-LEVEL PERMISSION MATRIX */}
      <div className="crm-saas-card p-3.5 md:p-7 mb-4 md:mb-8">
        <div className="mb-3 md:mb-4">
          <div className="flex items-center gap-2">
            <Sliders size={20} className="text-blue-600 dark:text-blue-400" />
            <h2 className="text-base md:text-lg font-extrabold m-0 text-ink">Process-Level Permissions (Group & Module Wise)</h2>
          </div>
          <p className="hidden md:block m-0 mt-1 text-sm text-muted">
            Organized by CRM Sidebar Groups and Modules — choose which workflows work offline.
          </p>
        </div>

        <UniversalFilterBar
          variant="embedded"
          className="mb-3 md:mb-4"
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder="Search module or permission..."
          searchAriaLabel="Search offline permissions"
          filterSheetTitle="Status Filter"
          activeFilterCount={statusFilter !== 'all' ? 1 : 0}
          onReset={() => { setSearchQuery(''); setStatusFilter('all'); }}
          filters={
            <div className="crm-saas-pill-track flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar">
              {[
                { id: 'all', label: `All (${featureConfigs.length})` },
                { id: 'enabled', label: `🟢 Offline (${featureConfigs.filter(f => Boolean(rules.features?.[f.key])).length})` },
                { id: 'disabled', label: `🔒 Online (${featureConfigs.filter(f => !rules.features?.[f.key]).length})` }
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`px-3 py-1.5 text-xs rounded-lg border-0 cursor-pointer transition-colors tabular-nums whitespace-nowrap shrink-0 ${
                    statusFilter === st.id
                      ? 'font-bold bg-ink text-surface shadow-sm'
                      : 'font-medium bg-transparent text-muted hover:text-ink'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
          }
        />

        {/* Clean 6 Sidebar Group Filter Tabs */}
        <div className="flex gap-2 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap mb-4 md:mb-6">
          {[
            { id: 'all', label: 'All Groups', count: featureConfigs.length },
            ...GROUP_SECTIONS.map((g) => ({
              id: g.id,
              label: g.label,
              count: featureConfigs.filter(f => g.categories.includes(f.category)).length
            }))
          ].map(cat => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[0.8rem] border border-solid cursor-pointer transition-all ${
                categoryFilter === cat.id
                  ? 'font-bold bg-blue-600 text-white border-blue-600'
                  : 'font-medium bg-raised text-ink border-line hover:border-line-strong'
              }`}
            >
              <span>{cat.label}</span>
              <span className={`text-[0.7rem] px-1.5 py-0.5 rounded-full tabular-nums ${
                categoryFilter === cat.id
                  ? 'bg-white/25 text-white'
                  : 'bg-surface text-muted'
              }`}>
                {cat.count}
              </span>
            </button>
          ))}
        </div>

        {/* Grouped Sections -> Module Sub-Groups -> Cards */}
        <div className="flex flex-col gap-6">
          {GROUP_SECTIONS
            .filter(g => categoryFilter === 'all' || categoryFilter === g.id)
            .map((group) => {
              const groupAllItems = featureConfigs.filter(f => group.categories.includes(f.category));
              const q = searchQuery.trim().toLowerCase();
              const visibleItems = groupAllItems.filter((f) => {
                const isEnabled = Boolean(rules.features?.[f.key]);
                if (statusFilter === 'enabled' && !isEnabled) return false;
                if (statusFilter === 'disabled' && isEnabled) return false;
                if (q) {
                  const hay = `${f.title} ${f.desc} ${f.categoryLabel} ${group.label}`.toLowerCase();
                  if (!hay.includes(q)) return false;
                }
                return true;
              });
              if (visibleItems.length === 0) return null;

              const enabledCount = groupAllItems.filter(f => Boolean(rules.features?.[f.key])).length;
              const isCollapsed = Boolean(collapsedGroups[group.id]);
              const moduleSubGroups = group.categories
                .map((catId) => {
                  const items = visibleItems.filter(f => f.category === catId);
                  if (items.length === 0) return null;
                  return { catId, label: items[0].categoryLabel, items };
                })
                .filter(Boolean);

              return (
                <div
                  key={group.id}
                  className="border border-solid border-line rounded-xl overflow-hidden bg-surface"
                >
                  {/* Group Header */}
                  <div
                    onClick={() => setCollapsedGroups(prev => ({ ...prev, [group.id]: !prev[group.id] }))}
                    className={`flex justify-between items-center flex-wrap gap-3 px-5 py-3.5 bg-raised cursor-pointer ${
                      isCollapsed ? '' : 'border-0 border-b border-solid border-line'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      {isCollapsed ? <ChevronRight size={18} className="text-muted" /> : <ChevronDown size={18} className="text-blue-600 dark:text-blue-400" />}
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-base font-extrabold text-ink">{group.label}</span>
                          <span className={`text-[0.72rem] font-bold px-2.5 py-0.5 rounded-full tabular-nums ${
                            enabledCount > 0
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-slate-500/15 text-muted'
                          }`}>
                            {enabledCount} / {groupAllItems.length} Offline Enabled
                          </span>
                        </div>
                        <div className="text-xs text-muted mt-0.5">
                          {group.desc}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => updateGroupFeatures(groupAllItems.map(f => f.key), true)}
                        className="px-2.5 py-1 text-xs font-semibold rounded-md border border-solid border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer transition-colors"
                      >
                        Enable All
                      </button>
                      <button
                        type="button"
                        onClick={() => updateGroupFeatures(groupAllItems.map(f => f.key), false)}
                        className="crm-saas-btn-secondary border border-solid border-line-strong px-2.5 py-1 text-xs font-semibold cursor-pointer"
                      >
                        Online Only
                      </button>
                    </div>
                  </div>

                  {/* Module Sub-Sections inside this Group */}
                  {!isCollapsed && (
                    <div className="p-5 flex flex-col gap-5">
                      {moduleSubGroups.map((mod) => {
                        const modEnabled = mod.items.filter(f => Boolean(rules.features?.[f.key])).length;
                        return (
                          <div key={mod.catId}>
                            <div className="flex items-center justify-between mb-3 pb-1.5 border-0 border-b border-dashed border-line">
                              <span className="text-[0.82rem] font-extrabold text-blue-600 dark:text-blue-400 uppercase tracking-wide">
                                {mod.label}
                              </span>
                              <span className="text-xs font-semibold text-muted tabular-nums">
                                {modEnabled}/{mod.items.length} Offline
                              </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 md:gap-3.5">
                              {mod.items.map((feat) => {
                                const IconComp = feat.icon;
                                const isEnabled = Boolean(rules.features?.[feat.key]);

                                return (
                                  <div
                                    key={feat.key}
                                    className={`flex justify-between items-start p-4 rounded-xl border border-solid transition-all ${
                                      isEnabled
                                        ? 'bg-emerald-500/5 border-emerald-500/30'
                                        : 'bg-raised/60 border-line'
                                    }`}
                                  >
                                    <div className="flex gap-3 pr-3 min-w-0">
                                      <div className={`w-8.5 h-8.5 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                                        isEnabled
                                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                          : 'bg-slate-500/15 text-muted'
                                      }`}>
                                        <IconComp size={17} />
                                      </div>
                                      <div className="min-w-0">
                                        <div className="font-bold text-[0.92rem] text-ink mb-0.5">
                                          {feat.title}
                                        </div>
                                        <p className="m-0 text-[0.78rem] text-muted leading-snug">
                                          {feat.desc}
                                        </p>
                                        {feat.warning && (
                                          <div className="mt-1.5 text-[0.7rem] text-amber-600 dark:text-amber-400 font-medium">
                                            ⚠️ {feat.warning}
                                          </div>
                                        )}
                                        {!QUEUED_OFFLINE_ACTIONS.has(feat.key) && (
                                          <div className="mt-1.5 text-[0.7rem] text-amber-700 dark:text-amber-300 font-semibold">
                                            {feat.offlineSaveNotice || 'No offline save queue for this action. Internet is still required to submit changes.'}
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => updateFeature(feat.key, !isEnabled)}
                                      className={`bg-transparent border-0 cursor-pointer p-0 shrink-0 transition-colors ${
                                        isEnabled ? 'text-emerald-500' : 'text-muted'
                                      }`}
                                      title={isEnabled ? 'Click to require Online' : 'Click to allow Offline'}
                                    >
                                      {isEnabled ? <ToggleRight size={36} /> : <ToggleLeft size={36} />}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
        </div>

        {/* Locked Cloud Operations */}
        <div className="mt-6 pt-6 border-0 border-t border-solid border-line">
          <h4 className="m-0 mb-3 text-[0.82rem] font-bold text-muted tracking-wider uppercase">
            MANDATORY ONLINE FEATURES (LOCKED BY SYSTEM ARCHITECTURE)
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-solid border-red-500/20 text-[0.8rem] text-red-700 dark:text-red-300">
              <Lock size={14} className="shrink-0" />
              <span><strong>VOIP Softphone Calls:</strong> Requires live Plivo WebRTC media stream</span>
            </div>
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-solid border-red-500/20 text-[0.8rem] text-red-700 dark:text-red-300">
              <Lock size={14} className="shrink-0" />
              <span><strong>WhatsApp Broadcasts:</strong> Requires Meta Cloud API network gateway</span>
            </div>
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-red-500/10 border border-solid border-red-500/20 text-[0.8rem] text-red-700 dark:text-red-300">
              <Lock size={14} className="shrink-0" />
              <span><strong>Bulk File Import/Export:</strong> Requires heavy cloud database workers</span>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION 3: DEVICE STORAGE & PENDING SYNC QUEUE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Device Cache Health */}
        <div className={`crm-saas-card ${masterView ? 'p-4 sm:p-5' : 'p-6'}`}>
          <h3 className="text-base font-extrabold m-0 mb-4 flex items-center gap-2 text-ink">
            <HardDrive size={18} className="text-emerald-500" />
            Device Local Storage Health (IndexedDB)
          </h3>
          <div className="flex flex-col gap-3 text-[0.85rem]">
            <div className="flex justify-between px-3.5 py-2.5 bg-raised rounded-lg border border-solid border-line">
              <span className="text-muted">Cached Leads on Device:</span>
              <strong className="text-ink tabular-nums">{cachedLeadsCount.toLocaleString()} Records</strong>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-raised rounded-lg border border-solid border-line">
              <span className="text-muted">Cached Notes on Device:</span>
              <strong className="text-ink tabular-nums">{cachedNotesCount.toLocaleString()} Notes</strong>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-raised rounded-lg border border-solid border-line">
              <span className="text-muted">Cached Checklists on Device:</span>
              <strong className="text-ink tabular-nums">{cachedChecklistsCount.toLocaleString()} Tasks</strong>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-raised rounded-lg border border-solid border-line">
              <span className="text-muted">Cached Delegations on Device:</span>
              <strong className="text-ink tabular-nums">{cachedDelegationsCount.toLocaleString()} Tasks</strong>
            </div>
            <div className="flex justify-between px-3.5 py-2.5 bg-raised rounded-lg border border-solid border-line">
              <span className="text-muted">Sync Architecture:</span>
              <strong className="text-emerald-600 dark:text-emerald-400">Delta Sync (99% Egress Saved)</strong>
            </div>
          </div>
        </div>

        {/* Live Queue Items */}
        <div className={`crm-saas-card ${masterView ? 'p-4 sm:p-5' : 'p-6'}`}>
          <div className="flex justify-between items-center mb-4 gap-2">
            <h3 className="text-base font-extrabold m-0 flex items-center gap-2 text-ink tabular-nums">
              <Database size={18} className={pendingQueue.length > 0 ? 'text-amber-500' : 'text-blue-500'} />
              Live Device Sync Queue ({pendingQueue.length})
            </h3>
            {pendingQueue.length > 0 && (
              <span className="text-xs px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold">
                Pending Upload
              </span>
            )}
          </div>

          {pendingQueue.length === 0 ? (
            <div className="text-center py-8 px-4 text-muted">
              <CheckCircle2 size={32} className="text-emerald-500 mx-auto mb-2" />
              <div className="font-semibold text-sm text-ink">All Updates Synced</div>
              <div className="text-xs">No pending offline changes on this device.</div>
            </div>
          ) : (
            <div className="max-h-[220px] overflow-y-auto">
              {pendingQueue.map((item, i) => (
                <div key={item.queueId || i} className="flex justify-between items-center gap-3 px-3 py-2 border-0 border-b border-solid border-line text-[0.8rem]">
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-ink truncate">
                      {item.title || `${item.entityType} (${item.actionType})`}
                    </div>
                    <div className="text-[0.7rem] text-muted tabular-nums">
                      {item.entityType} • {item.actionType} • {new Date(item.timestamp).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })} IST
                    </div>
                    {item.lastError && (
                      <div className="text-[0.7rem] text-red-600 dark:text-red-400 mt-0.5 break-words">
                        ⚠️ {item.lastError}
                      </div>
                    )}
                  </div>
                  <span className={`text-[0.72rem] font-bold px-2 py-0.5 rounded-md shrink-0 ${
                    item.lastError
                      ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}>
                    {item.lastError ? 'FAILED' : 'Queued'}
                  </span>
                </div>
              ))}
            </div>
          )}

          {syncHistory.length > 0 && (
            <div className="mt-4 pt-3.5 border-0 border-t border-solid border-line">
              <div className="text-xs font-bold text-muted mb-2 tabular-nums">
                RECENTLY SYNCHRONIZED ({syncHistory.length})
              </div>
              <div className="max-h-[140px] overflow-y-auto flex flex-col gap-1.5">
                {syncHistory.slice(0, 5).map((h, idx) => (
                  <div key={h.id || idx} className="flex justify-between items-center text-xs px-2.5 py-1.5 bg-raised rounded-md border border-solid border-line">
                    <span className="font-semibold text-ink truncate pr-2">{h.title}</span>
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold shrink-0 tabular-nums">
                      ✓ {new Date(h.syncedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

      </div>

    </div>
  );
}
