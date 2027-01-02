import React from 'react';
import { INTEGRATION_PAGE, INTEGRATION_PAGES, CONFIG_MASTER_PAGES } from './integrationsConfig';
import { WHATSAPP_LOG_PAGE, WHATSAPP_LOG_PERMISSION_ITEMS } from './whatsappMessageLogsConfig.js';
import { Home, UserPlus, FileText, Users, Building2, CheckCircle, Archive, BookUser, Globe, Bot, Shield, PhoneCall, Phone, MessageCircle, Settings2, PieChart, ShieldCheck, Clock, CheckSquare, WifiOff, GitMerge, Navigation, CalendarCheck, Target, IndianRupee, BadgeCheck } from 'lucide-react';

// Channel Operations / Daily Order Follow-up Sub-Item Groups (Aligned 1:1 with CRM Navigation Bar)
export const CHANNEL_OPS_ORDER_TABS = [
  { id: 'frequency_rules', label: '⚙️ Order Frequency Master' },
  { id: 'order_followup', label: '📞 Order Desk Calling' },
  { id: 'order_pipeline', label: '🚚 Order to Delivery Pipeline' },
  { id: 'all_orders', label: '📦 Pipeline: All Orders' },
  { id: 's01', label: 'S01 - Order Confirmation' },
  { id: 's02', label: 'S02 - PI Generation' },
  { id: 's03', label: 'S03 - PI Shared' },
  { id: 's04', label: 'S04 - Request Advance Payment' },
  { id: 's05', label: 'S05 - Receive Advance Payment' },
  { id: 's06', label: 'S06 - Check Stock & Production' },
  { id: 's07', label: 'S07 - Product Partial & Full Status' },
  { id: 's08', label: 'S08 - Quality Check (PDI)' },
  { id: 's09', label: 'S09 - Request 70% Balance' },
  { id: 's10', label: 'S10 - Receive 70% Balance' },
  { id: 's11', label: 'S11 - Ready for Dispatch' },
  { id: 's12', label: 'S12 - Dispatch Material' },
  { id: 's13', label: 'S13 - Material Delivered (POD)' },
  { id: 'order_feedback', label: '⭐ Post-Delivery Feedback' },
];

export const CHANNEL_OPS_MONTHLY_TABS = [
  { id: 'monthly_feedback', label: '📅 Monthly Health Checks' },
];

export const CHANNEL_OPS_COMPLAINTS_TABS = [
  { id: 'complaints', label: '📋 Complaints All Stage' },
  { id: 'c01', label: 'C01 - Ticket Logged & Triaged' },
  { id: 'c02', label: 'C02 - Internal Dept RCA' },
  { id: 'c03', label: 'C03 - Service Engineer Deputed' },
  { id: 'c04', label: 'C04 - On-Site Job Card' },
  { id: 'c05', label: 'C05 - Customer OTP Verification' },
  { id: 'c06', label: 'C06 - Quality Audit & Closed' },
];

export const CHANNEL_OPS_END_CUSTOMER_TABS = [
  { id: 'end_customers', label: '🚜 Registered End Customers' },
  { id: 'end_customer_approvals', label: '✅ Pending Party Approvals' },
  { id: 'end_customer_party_links', label: '🔗 Party Sale Links & PINs' },
  { id: 'end_customer_daily_tracker', label: '📊 Daily Party Tracker' },
];

export const CHANNEL_OPS_GROUPS = [
  { id: 'order_pipeline_group', label: '🚚 Daily Order Follow-up & Pipeline', subItems: CHANNEL_OPS_ORDER_TABS },
  { id: 'monthly_feedback_group', label: '📅 Monthly Health Checks', subItems: CHANNEL_OPS_MONTHLY_TABS },
  { id: 'complaints_group', label: '⚠️ Complaint Management', subItems: CHANNEL_OPS_COMPLAINTS_TABS },
  { id: 'end_customers_group', label: '🚜 End Customer Master', subItems: CHANNEL_OPS_END_CUSTOMER_TABS },
];

export const CHANNEL_OPS_SUB_ITEMS = [
  ...CHANNEL_OPS_ORDER_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'order_pipeline_group' })),
  ...CHANNEL_OPS_MONTHLY_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'monthly_feedback_group' })),
  ...CHANNEL_OPS_COMPLAINTS_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'complaints_group' })),
  ...CHANNEL_OPS_END_CUSTOMER_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'end_customers_group' })),
];

// User Management Sub-Item Groups (Aligned 1:1 with CRM Navigation Bar)
export const USER_MGMT_SYSTEM_TABS = [
  { id: 'user_manage', label: 'User Manage' },
  { id: 'roles', label: 'Roles & Permissions' },
  { id: 'hierarchy', label: 'Org Hierarchy' },
];

export const USER_MGMT_AUDIT_TABS = [
  { id: 'sessions', label: 'Active Sessions' },
  { id: 'audit', label: 'Audit Logs' },
];

export const USER_MGMT_GROUPS = [
  { id: 'user_system_group', label: '👥 User System', subItems: USER_MGMT_SYSTEM_TABS },
  { id: 'user_audit_group', label: '⏱️ User Audit System', subItems: USER_MGMT_AUDIT_TABS },
];

export const USER_MGMT_SUB_ITEMS = [
  ...USER_MGMT_SYSTEM_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'user_system_group' })),
  ...USER_MGMT_AUDIT_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'user_audit_group' })),
];

// Settings Sub-Item Groups (Aligned 1:1 with CRM Navigation Bar)
export const SETTINGS_COMPANY_TABS = [
  { id: 'business', label: 'Business Profile & Branches' },
  { id: 'departments', label: 'Manage Departments' },
  { id: 'subscription_billing', label: 'Subscription & Billing' },
];

export const SETTINGS_SALES_TABS = [
  { id: 'crm', label: 'CRM & Lead Config' },
  { id: 'products', label: 'Product List & Branches' },
  { id: 'targets', label: 'Targets & Performance' },
];

export const SETTINGS_CHANNEL_TABS = [
  { id: 'party_config', label: 'Party Master Config' },
  { id: 'order_pipeline', label: 'Order to Delivery Config' },
  { id: 'complaints_config', label: 'Complaint Management Config' },
];

export const SETTINGS_HR_TABS = [
  { id: 'recruiter_config', label: 'Recruiter Config (Stages & Workload)' },
  { id: 'recruiter_workload', label: 'Recruiter Workload Limits' },
  { id: 'holidays', label: 'Holidays Calendar Config' },
  { id: 'sessions', label: 'Work & Session Rules' },
];

export const SETTINGS_APPEARANCE_TABS = [
  { id: 'notifications', label: 'Notifications & Alerts' },
];

export const SETTINGS_DATA_TABS = [
  { id: 'data', label: 'Data Management' },
  { id: 'media', label: 'File & Media Settings' },
];

export const SETTINGS_GROUPS = [
  { id: 'settings_company_group', label: '🏢 Company & Billing', subItems: SETTINGS_COMPANY_TABS },
  { id: 'settings_sales_group', label: '📈 Sales & CRM Setup', subItems: SETTINGS_SALES_TABS },
  { id: 'settings_channel_group', label: '🚚 Channel, Orders & Complaints', subItems: SETTINGS_CHANNEL_TABS },
  { id: 'settings_hr_group', label: '👥 HR, Recruitment & Work Rules', subItems: SETTINGS_HR_TABS },
  { id: 'settings_appearance_group', label: '🎨 Appearance & Alerts', subItems: SETTINGS_APPEARANCE_TABS },
  INTEGRATION_PAGE,
  { id: 'settings_data_group', label: '🗄️ Data & Media Storage', subItems: SETTINGS_DATA_TABS },
];

export const SETTINGS_SUB_ITEMS = [
  ...SETTINGS_COMPANY_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'settings_company_group' })),
  ...SETTINGS_SALES_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'settings_sales_group' })),
  ...SETTINGS_CHANNEL_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'settings_channel_group' })),
  ...SETTINGS_HR_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'settings_hr_group' })),
  ...SETTINGS_APPEARANCE_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'settings_appearance_group' })),
  { id: 'theme-config', label: 'Theme Config', adminOnly: true },
  ...INTEGRATION_PAGES,
  ...SETTINGS_DATA_TABS.map(tab => ({ ...tab, tabLabel: tab.label, pageId: 'settings_data_group' })),
];

export const MODULES_CONFIG = [
  {
    id: 'home', path: 'home', label: 'Home Workspace', category: 'General',
    icon: <Home size={20} />, viewOnly: true
  },
  {
    id:'saas_master',path:'saas-master',label:'SaaS Master',category:'Master Admin',icon:<ShieldCheck size={20} />,
    roleAssignable:false,masterAdminOnly:true,roleRestrictionLabel:'Master Admin only',subItemsType:'tabs',
    subItems:[
      {id:'pricing',label:'Pricing Catalog'},
      {id:'tenants',label:'Workspaces 360°'},
      {id:'modules',label:'Modules & Quotas'},
      {id:'telephony',label:'Telephony & SMTP'},
      {id:'billing',label:'Master Invoices'},
      {id:'requests',label:'Pending Requests'},
      {id:'trials',label:'Trials & Expiry'},
      {id:'analytics',label:'Usage & Matrix'}
    ]
  },
  // General / Dashboards
  {
    id: 'analytics', path: 'analytics', label: 'Analytics Dashboard', category: 'General',
    icon: <PieChart size={20} />, viewOnly: true,
    subItemsType: 'tabs',
    roleDisplayTabs: [
      { id: 'overview', label: 'Executive Overview' },
      { id: 'scorecard', label: 'Team Scorecard' },
      { id: 'lead-data', label: 'Lead Data' },
      { id: 'delegation', label: 'Delegation Tasks' },
      { id: 'checklist', label: 'Daily Checklists' },
      { id: 'attendance', label: 'Attendance Ops' },
      { id: 'recruiter', label: 'Recruiter Hub' },
      { id: 'party-master-dashboard', label: 'Party Master Dashboard' },
      { id: 'order-desk-calling', label: 'Order Desk Calling' },
      { id: 'order-pipeline', label: 'Order Pipeline' },
      { id: 'complaint-dashboard', label: 'Complaint Dashboard' },
      { id: 'call-center-analytics', label: 'Call Center & Telecalling' },
      { id: 'ai-voice-analytics', label: 'AI Voice Call Center' },
      { id: 'field-force-analytics', label: 'Field Force & Visits' },
      { id: 'task-planner-analytics', label: 'Task Planner' },
      { id: 'sales-targets-analytics', label: 'Sales Targets & Locations' },
      { id: 'finance-gst-analytics', label: 'Billing & GST Book' },
      { id: 'payroll-analytics', label: 'Payroll & Salary' },
      { id: 'compliance-assets-analytics', label: 'Compliance & Assets' },
      { id: 'messaging-analytics', label: 'WhatsApp & Email Campaigns' }
    ],
    subItems: [
      { id: 'overview', label: 'Executive Overview' },
      { id: 'scorecard', label: 'Team Scorecard' },
      { id: 'lead-data', label: 'Lead Data' },
      { id: 'delegation', label: 'Delegation Tasks' },
      { id: 'checklist', label: 'Daily Checklists' },
      { id: 'attendance', label: 'Attendance Ops' },
      { id: 'recruiter', label: 'Recruiter Hub' },
      { id: 'party-master-dashboard', label: '📊 Party Master Dashboard' },
      { id: 'order-desk-calling', label: '📞 Order Desk Calling' },
      { id: 'order-pipeline', label: '📦 Order Pipeline' },
      { id: 'complaint-dashboard', label: '⚠️ Complaint Dashboard' },
      { id: 'call-center-analytics', label: '🎧 Call Center & Telecalling' },
      { id: 'ai-voice-analytics', label: '🤖 AI Voice Call Center' },
      { id: 'field-force-analytics', label: '🧭 Field Force & Visits' },
      { id: 'task-planner-analytics', label: '📅 Task Planner' },
      { id: 'sales-targets-analytics', label: '🎯 Sales Targets & Locations' },
      { id: 'finance-gst-analytics', label: '🧾 Billing & GST Book' },
      { id: 'payroll-analytics', label: '💼 Payroll & Salary' },
      { id: 'compliance-assets-analytics', label: '🛡️ Compliance & Assets' },
      { id: 'messaging-analytics', label: '💬 WhatsApp & Email' }
    ],
    roleDisplayNote: 'All tabs use Analytics Dashboard access.'
  },

  // AI Chatbot
  { id: 'new_swan_ai', path: 'ai', label: 'AI Assistant Chat', category: 'AI Chatbot', icon: <Bot size={20} />, viewOnly: true },
  { 
    id: 'aiadmin', 
    path: 'aiadmin', 
    label: 'AI Admin & Models', 
    category: 'AI Chatbot', 
    icon: <Bot size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'users', label: 'AI Chatbot Users' },
      { id: 'billing', label: 'API Usage & Billing' },
      { id: 'models', label: 'AI Model Setup' }
    ]
  },
  { id: 'aiknowledgebase', path: 'aiknowledgebase', label: 'Knowledge Base (RAG)', category: 'AI Chatbot', icon: <Bot size={20} /> },

  // Call Center
  { id: 'callcenter', path: 'callcenter', label: 'Telecalling Desk', category: 'Call Center', icon: <PhoneCall size={20} />, viewOnly: true },
  { id: 'call_contacts', path: 'call_contacts', label: 'Contact List', category: 'Call Center', icon: <BookUser size={20} />, subItems: [] },
  { 
    id: 'calladmin', 
    path: 'calladmin', 
    label: 'Call Admin & SIP', 
    category: 'Call Center', 
    icon: <Phone size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'agents', label: 'Agents & Endpoints' },
      { id: 'endpoints', label: 'SIP Endpoints' },
      { id: 'telephony', label: 'Telephony & Seats' },
      { id: 'calllogs', label: 'Call Logs' },
      { id: 'monitor', label: 'Live Monitor' },
      { id: 'settings', label: 'Routing & Rules' }
    ]
  },
  { 
    id: 'aicallcenter', 
    path: 'aicallcenter', 
    label: 'AI Voice Call Center', 
    category: 'Call Center', 
    icon: <Bot size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'agents', label: 'AI Agents' },
      { id: 'test_call', label: 'Test Call' },
      { id: 'campaigns', label: 'Campaigns' },
      { id: 'settings', label: 'Incoming Settings' },
      { id: 'live_calls', label: 'Live Calls' },
      { id: 'call_history', label: 'Call History' },
      { id: 'usage_cost', label: 'Usage & Cost' },
      { id: 'diagnostics', label: 'Settings & Diagnostics' }
    ]
  },
  { 
    id: 'attendance', 
    path: 'attendance', 
    label: 'Smart Attendance', 
    category: 'General', 
    icon: <Clock size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'my_attendance', label: 'Daily Punch Station' },
      { id: 'monthly_logs', label: 'Monthly Attendance Log' },
      { id: 'regularization', label: 'Missing Punch / Regularize' },
      { id: 'my_leaves', label: 'My Leaves' },
      { id: 'hod_approvals', label: 'HOD Approvals' },
      { id: 'team_report', label: 'Team Attendance Report' },
      { id: 'shift_rules', label: 'Shift Rules' },
      { id: 'leave_policy', label: 'Company Leave Policy' },
      { id: 'geofencing', label: 'Office Geofencing Policy' }
    ]
  },
  {
    id: 'field_force',
    path: 'field_force',
    label: 'Field Force System',
    category: 'General',
    icon: <Navigation size={20} />,
    subItemsType: 'tabs',
    subItemGroups: [
      {
        id: 'mobile_dashboard_group',
        label: '📱 Field Executive App',
        subItems: [
          { id: 'mobile_dashboard', label: 'Field Executive App (Main)' },
          { id: 'field_exec_home', label: 'Home' },
          { id: 'field_exec_tasks', label: 'Assigned Tasks' },
          { id: 'field_exec_checkin', label: 'Walk-In / Check-In' },
          { id: 'field_exec_completed', label: 'Completed Visits' }
        ]
      },
      {
        id: 'live_radar_group',
        label: '🛰️ Live GPS & Playback',
        subItems: [
          { id: 'live_radar', label: 'Live GPS & Playback (Main)' },
          { id: 'live_radar_tracking', label: 'Live Tracking' },
          { id: 'live_radar_playback', label: '360° Route & Playback' },
          { id: 'live_radar_india', label: 'All-India Cluster Radar' },
          { id: 'live_radar_vouchers', label: 'Daily TA/DA Vouchers' },
          { id: 'live_radar_compliance', label: 'Compliance Report' }
        ]
      }
    ],
    subItems: [
      { id: 'mobile_dashboard', label: 'Field Executive App (Main)', tabLabel: 'Field Executive App (Main)', pageId: 'mobile_dashboard_group' },
      { id: 'field_exec_home', label: 'Field Exec · Home', tabLabel: 'Home', pageId: 'mobile_dashboard_group' },
      { id: 'field_exec_tasks', label: 'Field Exec · Assigned Tasks', tabLabel: 'Assigned Tasks', pageId: 'mobile_dashboard_group' },
      { id: 'field_exec_checkin', label: 'Field Exec · Walk-In / Check-In', tabLabel: 'Walk-In / Check-In', pageId: 'mobile_dashboard_group' },
      { id: 'field_exec_completed', label: 'Field Exec · Completed Visits', tabLabel: 'Completed Visits', pageId: 'mobile_dashboard_group' },
      { id: 'task_manager', label: '📋 Field Tasks Manager' },
      { id: 'form_studio', label: '🎨 Custom Form Studio' },
      { id: 'live_radar', label: 'Live GPS & Playback (Main)', tabLabel: 'Live GPS & Playback (Main)', pageId: 'live_radar_group' },
      { id: 'live_radar_tracking', label: 'Live GPS · Live Tracking', tabLabel: 'Live Tracking', pageId: 'live_radar_group' },
      { id: 'live_radar_playback', label: 'Live GPS · 360° Route & Playback', tabLabel: '360° Route & Playback', pageId: 'live_radar_group' },
      { id: 'live_radar_india', label: 'Live GPS · All-India Cluster Radar', tabLabel: 'All-India Cluster Radar', pageId: 'live_radar_group' },
      { id: 'live_radar_vouchers', label: 'Live GPS · Daily TA/DA Vouchers', tabLabel: 'Daily TA/DA Vouchers', pageId: 'live_radar_group' },
      { id: 'live_radar_compliance', label: 'Live GPS · Compliance Report', tabLabel: 'Compliance Report', pageId: 'live_radar_group' },
      { id: 'device_health', label: '🛡️ App & Permission Health' }
    ]
  },
  {
    id: 'checklist',
    path: 'checklist',
    label: 'Smart Checklist',
    category: 'General',
    icon: <CheckSquare size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: '📊 Checklist Dashboard' },
      { id: 'my_checklists', label: '📋 My Checklists' },
      { id: 'templates', label: '📑 Templates Master' },
      { id: 'compliance', label: '📊 Compliance & Audit' }
    ]
  },
  {
    id: 'delegation',
    path: 'delegation',
    label: 'Delegation Tasks',
    category: 'General',
    icon: <Users size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: '📊 Delegation Dashboard' },
      { id: 'to_me', label: '📥 Tasks To Me' },
      { id: 'by_me', label: '📤 Tasks By Me' },
      { id: 'all', label: '👥 Team Task Board' }
    ]
  },
  {
    id: 'task_planner',
    path: 'task_planner',
    label: 'Task Planner',
    category: 'General',
    icon: <CalendarCheck size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: '📊 Dashboard' },
      { id: 'day', label: '📅 Day Time-Block' },
      { id: 'week', label: '📆 Week Matrix' },
      { id: 'kanban', label: '📋 Kanban Board' },
      { id: 'table', label: '📑 All Tasks' },
      { id: 'trash', label: '🗑️ Deleted Tasks' }
    ]
  },

  // Sales
  { id: 'registration', path: 'registration', label: 'New Lead Registration', category: 'Sales', icon: <UserPlus size={20} />, subItems: [
    { id: 'form', label: '+Add Lead' },
    { id: 'drafts', label: 'Lead Saved Draft' },
    { id: 'submitted', label: 'Lead Submitted' },
    { id: 'deleted', label: 'Lead Deleted' },
    { id: 'report', label: 'Lead Registered Report' },
  ] },
  { id: 'report', path: 'report', label: 'Lead Registered Report', category: 'Sales', icon: <FileText size={20} />, roleAssignable: false, roleRestrictionLabel: 'Managed via Lead Registration' },
  { 
    id: 'leads', 
    path: 'leads', 
    label: 'Lead Data', 
    category: 'Sales', 
    icon: <Users size={20} />,
    subItemsType: 'leads_stages',
    roleDisplayTabs: [{ id: 'all_leads', label: 'All Leads' }],
    roleDisplayNote: 'All Leads uses the selected lead stages.',
    subItems: [
      { id: 'lead_dashboard', label: '📊 Lead Dashboard' },
      { id: 'hourly_work', label: '⏰ Hourly Work' },
      { id: 'all_leads', label: '📋 All Leads' },
      { id: '01 - New Stage', label: '01 - New Stage' },
      { id: '02 - Contact Stage', label: '02 - Contact Stage' },
      { id: '03 - Qualification Stage', label: '03 - Qualification Stage' },
      { id: '04 - Follow Up Stage', label: '04 - Follow Up Stage' },
      { id: '05 - Sales Process Stage', label: '05 - Sales Process Stage' },
      { id: '06 - Conversion Stage', label: '06 - Conversion Stage' },
      { id: '07 - Final Stage', label: '07 - Final Stage' },
      { id: '08 - Transfer to Party', label: '08 - Transfer to Party' }
    ]
  },
  { 
    id: 'party', 
    path: 'party', 
    label: 'Party Master', 
    category: 'Sales', 
    icon: <Building2 size={20} />,
    subItemsType: 'tabs',
    roleDisplayTabs: [
      { id: 'dashboard', label: 'Party Master Dashboard' },
      { id: 'all_party_stage', label: 'All Party Stage' }
    ],
    roleDisplayNote: 'Party Master Dashboard and All Party Stage require manager access or can be explicitly assigned.',
    subItems: [
      { id: 'dashboard', label: '📊 Party Master Dashboard' },
      { id: 'all_party_stage', label: '📋 All Party Stage' },
      { id: 's00', label: 'S00 Transfered to Party Master' },
      { id: 's01', label: 'S01 Party Master Creation' },
      { id: 's02', label: 'S02 Distributor Registration' },
      { id: 's03', label: 'S03 Dealer Registration' },
      { id: 's04', label: 'S04 Sub-Dealer Registration' },
      { id: 's05', label: 'S05 Commercial Security Details' },
      { id: 's06', label: 'S06 Product Auth & Territory' },
      { id: 's07', label: 'S07 Sales Team Assignment' },
      { id: 's08', label: 'S08 Partner Activation' },
      { id: 'report', label: '📑 Party Master Report' },
      { id: 'hierarchy_tree', label: '🌳 Channel Hierarchy Tree' }
    ]
  },
  { 
    id: 'channel_ops', 
    path: 'channel-operations', 
    label: 'Daily Order Follow-up', 
    category: 'Sales', 
    icon: <PhoneCall size={20} />,
    subItemsType: 'tabs',
    roleDisplayTabs: [
      { id: 'order_pipeline', label: 'Order to Delivery Pipeline' },
      { id: 'all_orders', label: 'Pipeline: All Orders' }
    ],
    roleDisplayNote: 'Pipeline stages can be assigned individually or inherited from Order to Delivery Pipeline / All Orders.',
    subItemGroups: CHANNEL_OPS_GROUPS,
    subItems: CHANNEL_OPS_SUB_ITEMS
  },
  { 
    id: 'location_master', 
    path: 'location_master', 
    label: 'Location Master', 
    category: 'Sales', 
    icon: <Globe size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'explorer', label: 'Explorer' },
      { id: 'zones', label: 'Zones' },
      { id: 'states', label: 'States' },
      { id: 'districts', label: 'Districts' },
      { id: 'subdistricts', label: 'Tehsils' },
      { id: 'blocks', label: 'Blocks' },
      { id: 'settlements', label: 'Cities' },
      { id: 'post_offices', label: 'PIN / PO' },
      { id: 'aliases', label: 'Aliases' },
      { id: 'requests', label: 'Requests' },
      { id: 'history', label: 'History' }
    ]
  },
  {
    id: 'sales_target_locations',
    path: 'sales_target_locations',
    label: 'Sales Target & Locations',
    category: 'Sales',
    icon: <Target size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: '🎯 Target Dashboard' },
      { id: 'locations', label: '📍 Location Name Master' },
      { id: 'assignments', label: '👥 Salesperson Area Mapping' },
      { id: 'targets', label: '📊 Area Target Planner' }
    ]
  },

  // Purchase
  {
    id: 'vendor_management',
    path: 'vendor-management',
    label: 'Vendor Management',
    category: 'Purchase',
    icon: <Building2 size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: '📊 Dashboard' },
      { id: 'materials', label: '📦 Items & Material Master' },
      { id: 'vendors', label: '🏭 Vendors & KYC' },
      { id: 'rate_cards', label: '💲 Rate Cards' },
      { id: 'requisitions_rfq', label: '📝 PR & RFQ (L1)' },
      { id: 'purchase_orders', label: '🧾 Purchase Orders' },
      { id: 'approvals', label: '✅ Approvals Inbox' },
      { id: 'grn_qc', label: '📥 GRN & Quality Check' },
      { id: 'debit_notes', label: '↩️ Returns & Debit Notes' },
      { id: 'invoices_payments', label: '💳 Invoices & Payments' },
      { id: 'analytics_scorecard', label: '📈 Scorecard & Analytics' },
      { id: 'notifications_audit', label: '🔔 Alerts & Audit Logs' },
      { id: 'setup', label: '⚙️ Setup & Slabs' }
    ]
  },
  { id: 'mrp', path: 'mrp', label: 'MRP System', category: 'Purchase', icon: <Archive size={20} /> },
  { id: 'mrp_against', path: 'mrp_against', label: 'MRP Against', category: 'Purchase', icon: <FileText size={20} /> },

  // Finance
  {
    id: 'finance_gst',
    path: 'finance_gst',
    label: 'Billing & GST Book',
    category: 'Finance',
    icon: <IndianRupee size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: '📊 Dashboard' },
      { id: 'sales', label: '🧾 Sales & Invoices' },
      { id: 'notes', label: '🔁 Credit / Debit Notes' },
      { id: 'purchases', label: '🛒 Purchase Register' },
      { id: 'expenses', label: '💸 Expense Register' },
      { id: 'payments', label: '💳 Payments' },
      { id: 'parties', label: '👥 Customers & Vendors' },
      { id: 'bank_recon', label: '🏦 Bank Reconciliation' },
      { id: 'documents', label: '📁 Documents Vault' },
      { id: 'ca_report', label: '📤 CA Monthly Report' },
      { id: 'setup', label: '⚙️ GST & Bank Setup' }
    ]
  },

  // Human Resource
  { 
    id: 'recruiter', 
    path: 'recruiter', 
    label: 'Recruiter System', 
    category: 'Human Resource', 
    icon: <Users size={20} />,
    subItemsType: 'recruiter_stages',
    roleDisplayTabs: [
      { id: 'dashboard', label: 'Recruiter Dashboard' },
      { id: 'all_stages', label: 'Recruiter All Stage' }
    ],
    roleDisplayNote: 'Dashboard and All Stage require manager access or can be explicitly assigned.',
    subItems: [
      { id: 'dashboard', label: '📊 Recruiter Dashboard' },
      { id: 'all_stages', label: '🔍 Recruiter All Stage' },
      { id: 'S00', label: 'S00 — Requirements Received' },
      { id: 'S01', label: 'S01 — JDs Prepared & Posted' },
      { id: 'S02', label: 'S02 — Resume Filtered' },
      { id: 'S03', label: 'S03 — Interview Executed' },
      { id: 'S04', label: 'S04 — Test Results' },
      { id: 'S05', label: 'S05 — ED Approval' },
      { id: 'S06', label: 'S06 — Salary Negotiation' },
      { id: 'S07', label: 'S07 — Shortlisted' },
      { id: 'S08', label: 'S08 — LOI Released' },
      { id: 'S09', label: 'S09 — Joined' },
      { id: 'S10', label: 'S10 — Document Collection' },
      { id: 'S11', label: 'S11 — Employee ID & Final Mapping' },
      { id: 'S12', label: 'S12 — Employee Working Rating' }
    ]
  },
  { id: 'joining', path: 'joining', label: 'Joining Process', category: 'Human Resource', icon: <CheckCircle size={20} /> },
  {
    id: 'payroll',
    path: 'payroll',
    label: 'Payroll & Salary',
    category: 'Human Resource',
    icon: <IndianRupee size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: '📊 Dashboard' },
      { id: 'attendance_sync', label: '📅 Attendance & Approvals' },
      { id: 'structures', label: '💼 Salary & CTC' },
      { id: 'run_payroll', label: '⚡ Monthly Payroll Run' },
      { id: 'advances_loans', label: '💳 Advances & Loans' },
      { id: 'gratuity_encashment', label: '🌴 Gratuity & Encashment' },
      { id: 'payslips', label: '🧾 Payslips' },
      { id: 'bank_statutory', label: '🏦 Bank & Statutory' },
      { id: 'setup', label: '⚙️ Payroll Setup' }
    ]
  },

  // Operations & Admin
  {
    id: 'compliance_assets',
    path: 'compliance-assets',
    label: 'Compliance & Assets',
    category: 'Operations & Admin',
    icon: <ShieldCheck size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: '🛡️ Dashboard' },
      { id: 'compliance_vault', label: '📜 Licenses & Compliance' },
      { id: 'contracts_renewals', label: '📑 Contracts & Renewals' },
      { id: 'monthly_billing', label: '🧾 Monthly Bills' },
      { id: 'alerts_calendar', label: '🔔 Alerts Calendar' },
      { id: 'assets_register', label: '💻 Company Assets' },
      { id: 'asset_custody', label: '🤝 Issue & Custody' },
      { id: 'maintenance_logs', label: '🔧 Maintenance Logs' },
      { id: 'audit_export', label: '📤 Audit & Exports' }
    ]
  },
  {
    id: 'visitor_gate_pass',
    path: 'visitor-gate-pass',
    label: 'Visitor & Gate Pass',
    category: 'Operations & Admin',
    icon: <BadgeCheck size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: '📊 Dashboard' },
      { id: 'security_desk', label: '🛡️ Security Check-In / Out' },
      { id: 'visitor_passes', label: '🪪 Visitor Passes' },
      { id: 'employee_passes', label: '🧑‍💼 Employee Gate Pass' },
      { id: 'material_passes', label: '📦 Material Pass (RGP/NRGP)' },
      { id: 'rgp_tracker', label: '⏰ RGP Return Tracker' },
      { id: 'movement_logs', label: '🔄 Gate Movement Logs' },
      { id: 'audit_export', label: '📤 Audit & Exports' },
      { id: 'setup', label: '⚙️ Gate Setup & Rules' }
    ]
  },

  // User Management
  { 
    id: 'user_management_new', 
    path: 'user_management_new', 
    label: 'User Management', 
    category: 'User Management', 
    icon: <Users size={20} />,
    subItemsType: 'tabs',
    subItemGroups: USER_MGMT_GROUPS,
    subItems: USER_MGMT_SUB_ITEMS
  },

  // System
  { id: 'team', path: 'team', label: 'Team Management', category: 'System', icon: <Shield size={20} /> },
  { 
    id: 'workplace', 
    path: 'workflow', 
    label: 'Workflow Builder', 
    category: 'Workflow Builder', 
    icon: <GitMerge size={20} />,
    roleAssignable: false,
    subItemsType: 'tabs',
    subItems: [
      { id: 'active', label: 'Active Workflows' },
      { id: 'tracker', label: 'Live Working Tracker' },
      { id: 'trash', label: 'Trash Bin' }
    ]
  },
  { id: 'public_users', path: 'public_users', label: 'Public User Management', category: 'Master Admin', icon: <Users size={20} />, roleAssignable: false, masterAdminOnly: true, roleRestrictionLabel: 'Master Admin only' },

  // Communication Center
  { 
    id: 'whatsapp_official', 
    path: 'whatsapp_official', 
    label: 'WhatsApp Official', 
    category: 'Communication Center', 
    icon: <MessageCircle size={20} />,
    subItemsType: 'tabs',
    roleDisplayTabs: [
      { id: 'catalog', label: 'Master BSP Catalog (20+)' },
      { id: 'allocations', label: 'Client Allocation Matrix' }
    ],
    roleDisplayNote: 'Catalog and Allocation Matrix are Master Admin only.',
    subItemGroups: [WHATSAPP_LOG_PAGE],
    subItems: [
      { id: 'templates', label: 'Templates Library' },
      { id: 'automations', label: 'Stage Automations' },
      { id: 'campaigns', label: 'Broadcast Campaigns' },
      { id: 'live_chat', label: 'Live Chat' },
      { id: 'template_sync', label: 'Template Sync' },
      { id: 'campaign_costs', label: 'Campaign Costs' },
      ...WHATSAPP_LOG_PERMISSION_ITEMS,
      { id: 'settings', label: 'API Credentials & Setup' }
    ]
  },
  { 
    id: 'whatsapp_unofficial', 
    path: 'whatsapp_unofficial', 
    label: 'WhatsApp UnOfficial', 
    category: 'Communication Center', 
    icon: <MessageCircle size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'dashboard', label: 'Dashboard' },
      { id: 'templates', label: 'Message Templates' },
      { id: 'instances', label: 'Instance Management' },
      { id: 'settings', label: 'API & BSP Setup' },
      { id: 'auth', label: 'User Authorization' },
      { id: 'test', label: 'Test Message' },
      { id: 'logs', label: 'Message Logs' }
    ]
  },
  { id: 'sms_config', path: 'sms_config', label: 'SMS Configuration', category: 'Communication Center', icon: <MessageCircle size={20} />, viewOnly: true },
  { id: 'rcs_config', path: 'rcs_config', label: 'RCS Configuration', category: 'Communication Center', icon: <MessageCircle size={20} />, viewOnly: true },
  {
    id: 'email_config', path: 'email_config', label: 'Email Configuration', category: 'Communication Center',
    icon: <MessageCircle size={20} />,
    subItemsType: 'tabs',
    subItems: [
      { id: 'smtp', label: '⚙️ SMTP Server Settings' },
      { id: 'templates', label: '📝 Email Templates' },
      { id: 'automations', label: '⚡ Stage Automations' },
      { id: 'daily_digest', label: '📅 Daily Work Digest' },
      { id: 'campaigns', label: '📢 Broadcast Campaigns' },
      { id: 'test', label: '🚀 Live Email Test' },
      { id: 'logs', label: '📜 Sent History' }
    ],
    roleDisplayTabs: [
      { id: 'smtp', label: 'SMTP Server Settings' },
      { id: 'templates', label: 'Email Templates' },
      { id: 'automations', label: 'Stage Automations' },
      { id: 'daily_digest', label: 'Daily Work Digest' },
      { id: 'campaigns', label: 'Broadcast Campaigns' },
      { id: 'test', label: 'Live Email Test' },
      { id: 'logs', label: 'Sent History' }
    ],
    roleDisplayNote: 'All tabs use Email Configuration access.'
  },
  {
    id: 'config_master', path: 'config-master', label: 'Config Master', category: 'Master Admin',
    icon: <ShieldCheck size={20} />, roleAssignable:false, masterAdminOnly:true,
    roleRestrictionLabel:'Master Admin only', subItemsType:'tabs', subItems:CONFIG_MASTER_PAGES
  },
  { 
    id: 'admin_message_config',
    path: 'admin_message_config', 
    label: 'Admin Message Config', 
    category: 'Master Admin', 
    icon: <ShieldCheck size={20} />,
    roleAssignable: false,
    subItemsType: 'tabs',
    subItems: [
      { id: 'wa_official', label: 'WhatsApp Official' },
      { id: 'wa_unofficial', label: 'WhatsApp Unofficial' },
      { id: 'sms', label: 'SMS Configuration' },
      { id: 'rcs', label: 'RCS Configuration' },
      { id: 'email', label: 'Email Setup' }
    ]
  },
  { 
    id: 'offline_rule', 
    path: 'offline_rule', 
    label: 'Offline Rule', 
    category: 'Master Admin', 
    icon: <WifiOff size={20} />,
    roleAssignable: false,
    masterAdminOnly: true,
    roleRestrictionLabel: 'Master Admin only' 
  },
  { 
    id: 'settings', 
    path: 'settings', 
    label: 'Settings', 
    category: 'Settings', 
    icon: <Settings2 size={20} />,
    subItemsType: 'tabs',
    subItemGroups: SETTINGS_GROUPS,
    subItems: SETTINGS_SUB_ITEMS
  }
];

