/**
 * SaaS Multi-Tenant Feature Entitlements & Tab Mapping
 * Enforces modular access for all 8 standalone / combo SaaS business processes.
 * Evaluates tenant entitlements dynamically from database.
 */

export const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';
const MASTER_HQ_TENANT_IDS = new Set([
  '0a37b8e8-1c28-4e19-8891-951fc3f8f8af',
  'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4'
]);

/**
 * Master catalog of decoupled business processes
 */
export const DEFAULT_PROCESS_CATALOG = [
  {
    process_code: 'LEADS_ONLY',
    display_name: 'Lead Management Only',
    category: 'SALES',
    monthly_rate_per_user: 199.00,
    description: 'Leads Table, Pipeline, Assignment, Activity Logs & Follow-up Reminders',
    is_active: true,
    sort_order: 1
  },
  {
    process_code: 'CALLING_STANDALONE',
    display_name: 'Cloud Calling (WebRTC + Softphone)',
    category: 'TELEPHONY',
    monthly_rate_per_user: 249.00,
    description: 'Browser-based Softphone, WebRTC dialer, call logs, recording & duration tracking (Exclude calling usage)',
    is_active: true,
    sort_order: 2
  },
  {
    process_code: 'LEADS_WITH_CALLING',
    display_name: 'Lead Management + Direct Cloud Calling',
    category: 'COMBO',
    monthly_rate_per_user: 399.00,
    description: 'Integrated Leads Table with 1-Click Browser Dialing, automatic duration logs & recordings (Exclude calling usage)',
    is_active: true,
    sort_order: 3
  },
  {
    process_code: 'TASK_DELEGATION',
    display_name: 'Task Delegation',
    category: 'OPERATIONS',
    monthly_rate_per_user: 99.00,
    description: 'Task assignment to team members, deadlines, status tracker & approval workflows',
    is_active: true,
    sort_order: 4
  },
  {
    process_code: 'SMART_CHECKLIST',
    display_name: 'Smart Checklist',
    category: 'OPERATIONS',
    monthly_rate_per_user: 99.00,
    description: 'Daily & recurring operational checklists, opening/closing SOPs & compliance monitoring',
    is_active: true,
    sort_order: 5
  },
  {
    process_code: 'ATTENDANCE',
    display_name: 'Attendance Management',
    category: 'HR',
    monthly_rate_per_user: 99.00,
    description: 'Geo/mobile punch-in/out, shift management, leave approvals & regularization',
    is_active: true,
    sort_order: 6
  },
  {
    process_code: 'RECRUITER',
    display_name: 'Recruiter Management (ATS)',
    category: 'HR',
    monthly_rate_per_user: 149.00,
    description: 'Job postings, public applicant portal, resume/CV upload & interview pipeline tracking',
    is_active: true,
    sort_order: 7
  },
  {
    process_code: 'PARTY_MASTER',
    display_name: 'Party Master Management',
    category: 'OPERATIONS',
    monthly_rate_per_user: 99.00,
    description: 'Dealers, Distributors, Vendors, Clients directory, territory mapping & ledger accounts',
    is_active: true,
    sort_order: 8
  },
  {
    process_code: 'AI_SUITE',
    display_name: 'AI Chatbot & Knowledge Base (RAG)',
    category: 'AI',
    monthly_rate_per_user: 199.00,
    description: 'AI Conversational Assistant, custom model tuning, prompt builder & vector knowledge base',
    is_active: true,
    sort_order: 9
  },
  {
    process_code: 'WHATSAPP_OFFICIAL',
    display_name: 'Official WhatsApp Suite (Multi-Provider)',
    category: 'COMMUNICATION',
    monthly_rate_per_user: 99.00,
    one_time_setup_rate: 1999.00,
    description: 'Official WhatsApp Suite (1+ API Accounts: Meta Cloud, AiSensy, Interakt, Wati, Nextel) with hybrid routing & stage automations',
    is_active: true,
    sort_order: 10
  },
  {
    process_code: 'FIELD_FORCE',
    display_name: 'Field Force System',
    category: 'HR',
    monthly_rate_per_user: 149.00,
    description: 'Field Executive App, Field Tasks Manager, Custom Form Studio, Live GPS & Playback, Device Health',
    is_active: true,
    sort_order: 11
  },
  {
    process_code: 'TASK_PLANNER',
    display_name: 'Task Planner',
    category: 'OPERATIONS',
    monthly_rate_per_user: 99.00,
    description: 'Daily Time-Block Planner, Week Matrix, Kanban Board & Personal/Team Task Scheduling',
    is_active: true,
    sort_order: 12
  },
  {
    process_code: 'DAILY_ORDER_FOLLOWUP',
    display_name: 'Daily Order Follow-up & Pipeline',
    category: 'SALES',
    monthly_rate_per_user: 149.00,
    description: 'Order Frequency Master, Order Desk Calling, Order to Delivery Pipeline (S01-S13) & Post-Delivery Feedback',
    is_active: true,
    sort_order: 13
  },
  {
    process_code: 'COMPLAINT_MANAGEMENT',
    display_name: 'Complaint Management',
    category: 'OPERATIONS',
    monthly_rate_per_user: 99.00,
    description: 'Ticket triage, internal RCA, field engineer dispatch, job card, customer OTP closure (C01-C06)',
    is_active: true,
    sort_order: 14
  },
  {
    process_code: 'MONTHLY_PARTY_FEEDBACK',
    display_name: 'Monthly Party Feedback & Health Checks',
    category: 'OPERATIONS',
    monthly_rate_per_user: 79.00,
    description: 'Recurring monthly dealer/partner satisfaction surveys, health scoring & follow-up calls',
    is_active: true,
    sort_order: 15
  },
  {
    process_code: 'END_CUSTOMER_MASTER',
    display_name: 'End Customer Master',
    category: 'OPERATIONS',
    monthly_rate_per_user: 79.00,
    description: 'End customer registry, machine/product ownership tracking, service & warranty history',
    is_active: true,
    sort_order: 16
  },
  {
    process_code: 'FINANCE_GST',
    display_name: 'Billing & GST Book',
    category: 'OPERATIONS',
    monthly_rate_per_user: 299.00,
    description: 'GST Sales & Purchase Registers, Expense Tracker, Tax Invoices, Credit/Debit Notes, Payments, Bank Reconciliation, Documents & CA Export',
    is_active: true,
    sort_order: 17
  },
  {
    process_code: 'AI_VOICE_CALL_CENTER',
    display_name: 'AI Voice Call Center',
    category: 'TELEPHONY',
    monthly_rate_per_user: 399.00,
    description: 'AI Voice Call Center — autonomous AI voice agents, outbound campaigns, live monitor & transcripts (Excludes call usage rate)',
    is_active: true,
    sort_order: 18
  },
  {
    process_code: 'PAYROLL_SALARY',
    display_name: 'Payroll & Salary Management',
    category: 'HR',
    monthly_rate_per_user: 149.00,
    description: 'Attendance-linked monthly payroll runs, CTC salary structures, PF/ESI/PT/TDS statutory deductions, staff advances/loans EMI, printable PDF payslips & NEFT bank transfer sheets',
    is_active: true,
    sort_order: 19
  },
  {
    process_code: 'COMPLIANCE_ASSETS',
    display_name: 'Compliance Vault & Company Assets',
    category: 'OPERATIONS',
    monthly_rate_per_user: 99.00,
    description: 'Licenses, Statutory Compliance, Rent/AMC/Insurance Contracts, IST Auto-Expiry Renewal Reminders (60/30/15/7/1d), Company Asset Register, QR Tags, Employee Handover & Exit Clearance',
    is_active: true,
    sort_order: 20
  }
];

export const DEFAULT_CYCLE_DISCOUNTS = [
  { cycle_code: 'MONTHLY', display_name: 'Monthly (1 Month)', months_count: 1, discount_percent: 0 },
  { cycle_code: 'QUARTERLY', display_name: 'Quarterly (3 Months)', months_count: 3, discount_percent: 5 },
  { cycle_code: 'HALF_YEARLY', display_name: 'Half-Yearly (6 Months)', months_count: 6, discount_percent: 10 },
  { cycle_code: 'YEARLY', display_name: 'Yearly (12 Months)', months_count: 12, discount_percent: 20 }
];

/**
 * Mapping between SaaS business processes and UI tab identifiers
 */
export const PROCESS_TO_TABS_MAP = {
  LEADS_ONLY: ['leads', 'registration', 'report'],
  CALLING_STANDALONE: ['callcenter', 'call_contacts', 'calladmin', 'aicallcenter'],
  LEADS_WITH_CALLING: ['leads', 'registration', 'report', 'callcenter', 'call_contacts', 'calladmin', 'aicallcenter'],
  TASK_DELEGATION: ['delegation'],
  SMART_CHECKLIST: ['checklist'],
  ATTENDANCE: ['attendance', 'joining'],
  RECRUITER: ['recruiter'],
  PARTY_MASTER: ['party', 'location_master', 'location_territory'],
  AI_SUITE: ['ai', 'aiadmin', 'aiknowledgebase'],
  WHATSAPP_OFFICIAL: ['whatsapp_official'],
  FIELD_FORCE: ['field_force', 'field-force'],
  TASK_PLANNER: ['task_planner'],
  DAILY_ORDER_FOLLOWUP: ['orders', 'frequency_rules', 'order_followup', 'order_pipeline', 'order_feedback'],
  COMPLAINT_MANAGEMENT: ['complaints'],
  MONTHLY_PARTY_FEEDBACK: ['monthly_feedback'],
  END_CUSTOMER_MASTER: ['end_customers', 'end_customer_approvals', 'end_customer_party_links', 'end_customer_daily_tracker'],
  FINANCE_GST: ['finance_gst', 'finance-gst'],
  AI_VOICE_CALL_CENTER: ['aicallcenter'],
  PAYROLL_SALARY: ['payroll'],
  COMPLIANCE_ASSETS: ['compliance_assets', 'compliance-assets']
};

/**
 * Inverted map: which processes qualify/grant access to a given tab
 */
export const TAB_TO_ALLOWED_PROCESSES = {
  leads: ['LEADS_ONLY', 'LEADS_WITH_CALLING'],
  registration: ['LEADS_ONLY', 'LEADS_WITH_CALLING'],
  report: ['LEADS_ONLY', 'LEADS_WITH_CALLING'],
  orders: ['DAILY_ORDER_FOLLOWUP'],
  channel_ops: ['DAILY_ORDER_FOLLOWUP', 'COMPLAINT_MANAGEMENT', 'MONTHLY_PARTY_FEEDBACK', 'END_CUSTOMER_MASTER'],
  'channel-operations': ['DAILY_ORDER_FOLLOWUP', 'COMPLAINT_MANAGEMENT', 'MONTHLY_PARTY_FEEDBACK', 'END_CUSTOMER_MASTER'],
  frequency_rules: ['DAILY_ORDER_FOLLOWUP'],
  order_followup: ['DAILY_ORDER_FOLLOWUP'],
  order_pipeline: ['DAILY_ORDER_FOLLOWUP'],
  order_feedback: ['DAILY_ORDER_FOLLOWUP'],
  complaints: ['COMPLAINT_MANAGEMENT'],
  monthly_feedback: ['MONTHLY_PARTY_FEEDBACK'],
  end_customers: ['END_CUSTOMER_MASTER'],
  end_customer_approvals: ['END_CUSTOMER_MASTER'],
  end_customer_party_links: ['END_CUSTOMER_MASTER'],
  end_customer_daily_tracker: ['END_CUSTOMER_MASTER'],
  callcenter: ['CALLING_STANDALONE', 'LEADS_WITH_CALLING'],
  call_contacts: ['CALLING_STANDALONE', 'LEADS_WITH_CALLING'],
  calladmin: ['CALLING_STANDALONE', 'LEADS_WITH_CALLING'],
  aicallcenter: ['CALLING_STANDALONE', 'LEADS_WITH_CALLING', 'AI_VOICE_CALL_CENTER'],
  delegation: ['TASK_DELEGATION'],
  checklist: ['SMART_CHECKLIST'],
  attendance: ['ATTENDANCE'],
  joining: ['ATTENDANCE'],
  recruiter: ['RECRUITER'],
  party: ['PARTY_MASTER'],
  location_master: ['PARTY_MASTER'],
  location_territory: ['PARTY_MASTER'],
  ai: ['AI_SUITE'],
  aiadmin: ['AI_SUITE'],
  aiknowledgebase: ['AI_SUITE'],
  whatsapp_official: ['WHATSAPP_OFFICIAL'],
  field_force: ['FIELD_FORCE'],
  'field-force': ['FIELD_FORCE'],
  task_planner: ['TASK_PLANNER'],
  finance_gst: ['FINANCE_GST'],
  'finance-gst': ['FINANCE_GST'],
  payroll: ['PAYROLL_SALARY'],
  compliance_assets: ['COMPLIANCE_ASSETS'],
  'compliance-assets': ['COMPLIANCE_ASSETS']
};

/**
 * Universal tabs accessible to all authenticated tenants
 */
export const UNIVERSAL_TABS = [
  'dashboard',
  'team',
  'user_management_new',
  'workplace',
  'settings',
  'public_users',
  'email_config',
  'sms_config',
  'rcs_config',
  'whatsapp_official',
  'whatsapp_unofficial'
];

// Disabled controls are also stored, so Lite has the same marker as Infinite.
export function hasPaidPlanControls(entitlements) {
  return Boolean(entitlements && Object.hasOwn(entitlements, 'PLAN_CONTROL_GEO'));
}

// Only the caller's eligibility goes to the CRM client. Never expose the assignment roster.
export function applyControlAssignments(entitlements, snapshot, userId) {
  const resolved = { ...entitlements };
  if (!snapshot?.workspace || !Array.isArray(snapshot.items)) {
    for (const key of Object.keys(resolved)) if (key.startsWith('PLAN_CONTROL_')) resolved[key] = false;
    return resolved;
  }
  for (const code of ['GEO', 'STAGES', 'DASHBOARDS', 'BASIC', 'FULL']) {
    const key = 'PLAN_CONTROL_' + code;
    if (!resolved[key]) continue;
    const pool = snapshot?.items?.find(item => item.code === code);
    const extra = Number(snapshot?.workspace?.quantities?.[code]) > 0;
    if (pool || extra) {
      resolved[key] = Boolean(userId && pool?.assigned?.includes(userId));
    }
  }
  return resolved;
}

/** Check plan eligibility only. The user's permissions are evaluated separately. */
export function isFeatureEntitled(tabId, tenantEntitlements = null, tenantId = DEFAULT_TENANT_ID) {
  // 0. Primary HQ / Default tenant & Master HQ have unconditional full access to all features
  if (!tenantId || tenantId === DEFAULT_TENANT_ID || MASTER_HQ_TENANT_IDS.has(String(tenantId).trim().toLowerCase())) {
    return true;
  }

  // 1. If no entitlements passed, grant safe default access
  if (!tenantEntitlements) {
    return true;
  }

  const normalizedTab = String(tabId || '').toLowerCase().split('/')[0];

  // New paid catalog only. Role, platform and branch checks still run independently.
  if (hasPaidPlanControls(tenantEntitlements)) {
    switch (normalizedTab) {
      case 'location_master': return true;
      case 'whatsapp_official': return tenantEntitlements.WHATSAPP_OFFICIAL === true;
      case 'new_swan_ai': return tenantEntitlements.AI_SUITE === true;
      case 'aicallcenter': return tenantEntitlements.AI_VOICE_CALL_CENTER === true;
      case 'analytics':
      case 'dashboard': return tenantEntitlements.PLAN_CONTROL_BASIC === true || tenantEntitlements.PLAN_CONTROL_FULL === true;
    }
  }

  // 3. Universal tabs are open to all tenants
  if (UNIVERSAL_TABS.includes(normalizedTab)) {
    return true;
  }

  const requiredProcesses = TAB_TO_ALLOWED_PROCESSES[normalizedTab];
  // 4. If tab is not bound to a restricted process, allow it
  if (!requiredProcesses || requiredProcesses.length === 0) {
    return true;
  }

  // 5. Check if any qualifying process is active in tenant's entitlements
  return requiredProcesses.some(proc => tenantEntitlements[proc] === true);
}
