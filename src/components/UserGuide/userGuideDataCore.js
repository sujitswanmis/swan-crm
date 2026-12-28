// Core User Guide Data: Categories, Role Quick-Start Workflows & Core CRM Modules (22 Modules)
// Covers: General & Productivity (7), Sales & Channel CRM (7), Call Center & Telephony (5), AI Chatbot (3)

export const USER_GUIDE_CATEGORIES = [
  {
    id: 'general',
    iconName: 'LayoutDashboard',
    masterAdminOnly: false,
    title: { en: 'General & Productivity', hi: 'General & Daily Productivity' },
    description: {
      en: 'Home workspace, analytics, smart attendance, field tracking, checklists, delegation and personal planning.',
      hi: 'Home dashboard, analytics reports, smart attendance, field force tracking, checklist, delegation aur daily planner.'
    }
  },
  {
    id: 'sales',
    iconName: 'TrendingUp',
    masterAdminOnly: false,
    title: { en: 'Sales & Channel CRM', hi: 'Sales & Channel CRM' },
    description: {
      en: 'Lead capture, 8-stage pipeline, party onboarding, daily order follow-up, complaints, locations and targets.',
      hi: 'Nayi lead dalna, 8-stage pipeline, party master, order follow-up & delivery pipeline, complaints, locations aur sales targets.'
    }
  },
  {
    id: 'callcenter',
    iconName: 'PhoneCall',
    masterAdminOnly: false,
    title: { en: 'Call Center & Telephony', hi: 'Call Center & Softphone' },
    description: {
      en: 'Telecalling desk, browser softphone widget, contacts, SIP administration and AI voice calling campaigns.',
      hi: 'Telecalling desk, floating softphone dialer, contacts list, SIP admin settings aur AI voice calling.'
    }
  },
  {
    id: 'ai',
    iconName: 'Bot',
    masterAdminOnly: false,
    title: { en: 'AI Assistant', hi: 'AI Chatbot & Knowledge' },
    description: {
      en: 'Interactive AI chat assistant, model/usage governance and document-based RAG knowledge base.',
      hi: 'CRM AI chat assistant, API usage/models admin control aur company documents ka RAG knowledge base.'
    }
  },
  {
    id: 'hr',
    iconName: 'Users',
    masterAdminOnly: false,
    title: { en: 'HR & Payroll', hi: 'HR, Recruitment & Salary' },
    description: {
      en: 'End-to-end hiring pipeline (S00–S12), employee joining process and monthly payroll/statutory management.',
      hi: 'Recruitment pipeline (S00–S12), employee joining process aur monthly salary, loans, payslips & payroll run.'
    }
  },
  {
    id: 'finance',
    iconName: 'IndianRupee',
    masterAdminOnly: false,
    title: { en: 'Finance & Purchase', hi: 'Finance, GST & Purchase' },
    description: {
      en: 'GST billing book, invoices, expenses, bank reconciliation, CA reports and MRP purchase tracking.',
      hi: 'GST billing book, sales/purchase invoices, expenses, bank matching, CA report aur MRP purchase modules.'
    }
  },
  {
    id: 'operations',
    iconName: 'ShieldCheck',
    masterAdminOnly: false,
    title: { en: 'Operations & Workflows', hi: 'Operations & Workflows' },
    description: {
      en: 'Compliance vault, renewals, company asset custody, maintenance logs and multi-step workflow builder.',
      hi: 'Licenses & compliance, contracts, company assets handover, maintenance logs aur automated workflow builder.'
    }
  },
  {
    id: 'communication',
    iconName: 'MessageCircle',
    masterAdminOnly: false,
    title: { en: 'Communication Center', hi: 'Communication Center' },
    description: {
      en: 'WhatsApp Official & Unofficial, Email SMTP/campaigns, SMS and RCS configuration & automation logs.',
      hi: 'WhatsApp Official/Unofficial, Email SMTP & templates, SMS aur RCS messaging setup, campaigns aur logs.'
    }
  },
  {
    id: 'admin_settings',
    iconName: 'Settings2',
    masterAdminOnly: false,
    title: { en: 'User Mgmt & Settings', hi: 'User Management & Settings' },
    description: {
      en: 'Users, roles & permissions, hierarchy, audit logs, team controls, company settings and API integrations.',
      hi: 'Users banana, roles/permissions, org hierarchy, audit logs, team settings aur API/webhook integrations.'
    }
  },
  {
    id: 'master_admin',
    iconName: 'Crown',
    masterAdminOnly: true,
    title: { en: 'Master Admin Only', hi: 'Master Admin Only' },
    description: {
      en: 'Platform-wide SaaS pricing/tenants, system config master, global messaging controls, offline rules and public chat users.',
      hi: 'Pure platform ke SaaS plans/tenants, system health config, platform messaging, offline sync rules aur public chat users.'
    }
  }
];

export const ROLE_QUICK_START_FLOWS = [
  {
    id: 'sales_telecaller',
    masterAdminOnly: false,
    iconName: 'PhoneCall',
    title: { en: 'Sales & Telecaller Daily Flow', hi: 'Sales & Telecaller Daily Flow' },
    subtitle: {
      en: 'Start morning punch-in, work hourly leads, call via softphone and track daily checklist.',
      hi: 'Subah punch-in se lekar lead calling, stage update aur evening checklist tak ka daily routine.'
    },
    steps: [
      { moduleId: 'attendance', label: { en: 'Punch In', hi: 'Punch In karein' }, note: { en: 'Mark Daily Punch Station', hi: 'Daily Punch Station par check-in' } },
      { moduleId: 'registration', label: { en: 'Add Leads', hi: 'New Lead add' }, note: { en: 'Register fresh inquiries', hi: 'Nayi inquiries form ya draft se save' } },
      { moduleId: 'leads', label: { en: 'Hourly Work', hi: 'Hourly Work' }, note: { en: 'Process stages 01–08', hi: 'Stages 01–08 aur follow-ups update' } },
      { moduleId: 'softphone', label: { en: 'Softphone Call', hi: 'Softphone se Call' }, note: { en: 'Record & log notes', hi: 'Call connect, mute/hold & note save' } },
      { moduleId: 'checklist', label: { en: 'End-of-Day Checklist', hi: 'Sham ki Checklist' }, note: { en: 'Close daily routine tasks', hi: 'Saare daily tasks complete mark karein' } }
    ]
  },
  {
    id: 'channel_order_desk',
    masterAdminOnly: false,
    iconName: 'Truck',
    title: { en: 'Channel & Order Desk Flow', hi: 'Channel & Order Desk Flow' },
    subtitle: {
      en: 'Convert winning leads into onboarded partners, run S01–S13 order pipeline and resolve complaints.',
      hi: 'Lead ko Party banayein, S01–S13 order delivery pipeline chalayein aur complaints close karein.'
    },
    steps: [
      { moduleId: 'party', label: { en: 'Party Master', hi: 'Party Onboarding' }, note: { en: 'Complete S00–S08 stages', hi: 'S00–S08 partner KYC & activation' } },
      { moduleId: 'channel_ops', label: { en: 'Order Pipeline', hi: 'Order Calling & S01–S13' }, note: { en: 'PI, payment, dispatch & POD', hi: 'PI, advance/balance payment & delivery' } },
      { moduleId: 'whatsapp_official', label: { en: 'Status Updates', hi: 'WhatsApp Updates' }, note: { en: 'Send approved templates', hi: 'Order stage notifications bhejein' } },
      { moduleId: 'analytics', label: { en: 'Order Analytics', hi: 'Order Dashboard' }, note: { en: 'Monitor pending stages', hi: 'Pending dispatches & feedback dekhein' } }
    ]
  },
  {
    id: 'field_manager',
    masterAdminOnly: false,
    iconName: 'Navigation',
    title: { en: 'Field Executive & Manager Flow', hi: 'Field Force & Manager Flow' },
    subtitle: {
      en: 'Assign field visits, verify live GPS routes, review water-marked photos and track sales targets.',
      hi: 'Field visits assign karein, Live GPS route playback dekhein aur area targets review karein.'
    },
    steps: [
      { moduleId: 'attendance', label: { en: 'Geo Punch-In', hi: 'Geo Punch-In' }, note: { en: 'Verify shift & location', hi: 'Shift rules ke sath selfie/GPS punch' } },
      { moduleId: 'field_force', label: { en: 'Tasks & Live Radar', hi: 'Tasks & Live GPS' }, note: { en: 'Execute tasks & replay routes', hi: 'Visit forms bharein, route replay check' } },
      { moduleId: 'sales_target_locations', label: { en: 'Area Targets', hi: 'Area Targets' }, note: { en: 'Track salesperson quotas', hi: 'Area-wise target achievement dekhein' } },
      { moduleId: 'delegation', label: { en: 'Follow-up Delegation', hi: 'Team Delegation' }, note: { en: 'Assign next actions', hi: 'Pending visits ko team ko delegate karein' } }
    ]
  },
  {
    id: 'hr_payroll',
    masterAdminOnly: false,
    iconName: 'Users',
    title: { en: 'HR & Payroll Monthly Flow', hi: 'HR & Payroll Monthly Flow' },
    subtitle: {
      en: 'Hire through S00–S12, complete joining, approve leaves/attendance and run monthly salary payouts.',
      hi: 'S00–S12 hiring, employee joining, attendance/leave approvals aur monthly salary run.'
    },
    steps: [
      { moduleId: 'recruiter', label: { en: 'Recruiter S00–S12', hi: 'Hiring (S00–S12)' }, note: { en: 'Filter resumes to rating', hi: 'Requirement se LOI, joining & rating tak' } },
      { moduleId: 'joining', label: { en: 'Joining Process', hi: 'Joining Process' }, note: { en: 'Onboard docs & ID', hi: 'Documents verify karke ID create karein' } },
      { moduleId: 'attendance', label: { en: 'HOD Approvals', hi: 'Leave & Punch Approval' }, note: { en: 'Lock monthly logs', hi: 'Regularization & leaves approve karein' } },
      { moduleId: 'payroll', label: { en: 'Run Payroll', hi: 'Monthly Payroll Run' }, note: { en: 'Generate payslips & bank file', hi: 'Salary calculate, payslips & PF/ESI file' } }
    ]
  },
  {
    id: 'finance_ops',
    masterAdminOnly: false,
    iconName: 'IndianRupee',
    title: { en: 'Finance & Operations Admin Flow', hi: 'Finance & Operations Flow' },
    subtitle: {
      en: 'Record GST invoices, reconcile bank entries, hand over CA packs and manage compliance/assets.',
      hi: 'GST invoices, expenses, bank matching, CA monthly pack aur company assets/licenses track karein.'
    },
    steps: [
      { moduleId: 'finance_gst', label: { en: 'Billing & GST Book', hi: 'GST Book & Bank Recon' }, note: { en: 'Invoices, bills & CA report', hi: 'Sales/Purchase entry & CA export' } },
      { moduleId: 'mrp', label: { en: 'MRP Purchase', hi: 'MRP Purchase' }, note: { en: 'Track material plans', hi: 'Raw material requirements track karein' } },
      { moduleId: 'compliance_assets', label: { en: 'Compliance & Assets', hi: 'Licenses & Assets' }, note: { en: 'Renewals & custody sign', hi: 'Expiry alerts & asset handover sign' } },
      { moduleId: 'workplace', label: { en: 'Workflow Tracker', hi: 'Workflow Tracker' }, note: { en: 'Check active approvals', hi: 'Active automated processes dekhein' } }
    ]
  },
  {
    id: 'company_admin',
    masterAdminOnly: false,
    iconName: 'Settings2',
    title: { en: 'Company Admin Setup Flow', hi: 'Company Admin Initial Setup' },
    subtitle: {
      en: 'Configure branches, departments, roles, locations, messaging channels and lead webhooks in order.',
      hi: 'Nayi company ke liye branches, roles, location data, WhatsApp/Email aur integrations setup order.'
    },
    steps: [
      { moduleId: 'settings', label: { en: 'Business & Branches', hi: 'Business & Branches' }, note: { en: 'Products, rules & holidays', hi: 'Profile, branches, products & holidays' } },
      { moduleId: 'user_management_new', label: { en: 'Roles & Users', hi: 'Users & Permissions' }, note: { en: 'Assign hierarchy & access', hi: 'Roles presets, hierarchy & active sessions' } },
      { moduleId: 'location_master', label: { en: 'Location Master', hi: 'Location Master' }, note: { en: 'Verify states & PINs', hi: 'Zones, states, districts & PINs check' } },
      { moduleId: 'whatsapp_official', label: { en: 'WhatsApp & Email', hi: 'WhatsApp / Email Setup' }, note: { en: 'Templates & automations', hi: 'API keys, SMTP & stage automations' } },
      { moduleId: 'calladmin', label: { en: 'Call Admin & SIP', hi: 'Call Admin & SIP' }, note: { en: 'Map agents & endpoints', hi: 'Agents ko calling endpoints assign' } }
    ]
  },
  {
    id: 'master_admin_flow',
    masterAdminOnly: true,
    iconName: 'Crown',
    title: { en: 'Master Admin Platform Governance', hi: 'Master Admin Platform Setup' },
    subtitle: {
      en: 'Manage SaaS pricing, client tenants, global server health, platform messaging and offline policies.',
      hi: 'SaaS plans/tenants, system health logs, global OTP/messaging, offline sync aur public chat users.'
    },
    steps: [
      { moduleId: 'saas_master', label: { en: 'SaaS Master', hi: 'SaaS Master' }, note: { en: 'Plans, tenants & billing', hi: 'Pricing catalog, client workspaces & invoices' } },
      { moduleId: 'config_master', label: { en: 'Config Master', hi: 'Config Master' }, note: { en: 'Health, logs & nav rules', hi: 'Broadcasts, server health & navigation rules' } },
      { moduleId: 'admin_message_config', label: { en: 'Message Config', hi: 'Admin Message Config' }, note: { en: 'Platform SMS/WA/Email', hi: 'Default OTP aur BSP gateway routing' } },
      { moduleId: 'offline_rule', label: { en: 'Offline Rules', hi: 'Offline Sync Rules' }, note: { en: 'Force sync & policies', hi: 'Offline cache aur sync policies manage' } },
      { moduleId: 'public_users', label: { en: 'Public Users', hi: 'Public Chat Users' }, note: { en: 'Manage /chat visitors', hi: 'External chat users ko monitor karein' } }
    ]
  }
];

export const CORE_GUIDE_MODULES = [
  // ===================== GENERAL & PRODUCTIVITY (7) =====================
  {
    id: 'home',
    categoryId: 'general',
    path: '/home',
    iconName: 'Home',
    masterAdminOnly: false,
    badge: { en: 'Daily Launchpad', hi: 'Daily Home' },
    title: { en: 'Home Workspace', hi: 'Home Workspace' },
    tagline: {
      en: 'Your personalized starting dashboard with quick widgets, KPIs, shortcuts and daily activity summaries.',
      hi: 'Aapka personal start screen jahan widgets, shortcuts, reminders aur daily summary ek jagah milte hain.'
    },
    whoUses: {
      en: 'All logged-in employees, managers and admins (always enabled by default).',
      hi: 'Sabhi logged-in employees, managers aur admins (default enabled).'
    },
    prerequisites: {
      en: ['Active user account logged into SPC Workspace CRM.'],
      hi: ['CRM mein active login hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Open Home Dashboard', hi: 'Home screen open karein' },
        detail: {
          en: 'Click the Home icon in the top header or sidebar after login to view your daily summary cards.',
          hi: 'Login ke baad sidebar ya top header mein Home icon click karein aur apni daily summary cards dekhein.'
        }
      },
      {
        title: { en: 'Customize your widgets', hi: 'Widgets customize karein' },
        detail: {
          en: 'Click the Customize Home button to turn widgets on/off and arrange shortcuts for the modules you use most.',
          hi: 'Customize Home button se apne kaam ke widgets ON/OFF karein aur frequent modules ke shortcuts lagayein.'
        }
      },
      {
        title: { en: 'Jump directly via Quick Actions', hi: 'Quick Actions se seedha kaam shuru karein' },
        detail: {
          en: 'Use quick links on widgets to open Leads, Attendance Punch, Tasks or Calling without hunting through menus.',
          hi: 'Widget cards se seedhe Leads, Attendance Punch, Tasks ya Calling par 1-click mein jump karein.'
        }
      },
      {
        title: { en: 'Switch branch & theme from top bar', hi: 'Top bar se Branch & Theme set karein' },
        detail: {
          en: 'Use the global header branch selector, global search, notification bell and profile menu (for User Guide & Logout).',
          hi: 'Top header se branch filter, global search, notification bell aur profile menu (User Guide & Logout ke liye) use karein.'
        }
      }
    ],
    tabs: [
      { id: 'widgets', name: 'Customizable Widgets', desc: { en: 'Toggle visibility of summary cards based on your daily role.', hi: 'Apne role ke hisaab se summary cards show/hide karein.' } }
    ],
    tips: {
      en: [
        'Use the global top search bar to jump to leads, contacts or modules fast.',
        'Open User Guide from the top-right Profile icon anytime — it opens in a new tab so your work stays untouched.'
      ],
      hi: [
        'Top search bar se kisi bhi lead ya module ko turant dhoondhein.',
        'Top-right Profile icon se User Guide hamesha new tab mein khulta hai taaki aapka chalta kaam ya call disturb na ho.'
      ]
    },
    relatedIds: ['analytics', 'attendance', 'task_planner', 'checklist']
  },
  {
    id: 'analytics',
    categoryId: 'general',
    path: '/analytics',
    iconName: 'PieChart',
    masterAdminOnly: false,
    badge: { en: '11 Report Tabs', hi: '11 Report Tabs' },
    title: { en: 'Analytics Dashboard', hi: 'Analytics Dashboard' },
    tagline: {
      en: 'Cross-module visual reports covering executives, leads, tasks, attendance, recruiting, parties, orders and complaints.',
      hi: 'Pure business ke live charts aur KPIs — team scorecard, leads, tasks, attendance, hiring, party, orders aur complaints.'
    },
    whoUses: {
      en: 'Business Owners, Directors, HODs, Sales Managers and Team Leads.',
      hi: 'Business Owners, Directors, HODs, Sales Managers aur Team Leads.'
    },
    prerequisites: {
      en: ['Analytics Dashboard view permission.', 'Live data present in the underlying modules (Leads, Attendance, Orders, etc.).'],
      hi: ['Analytics Dashboard view permission honi chahiye.', 'Related modules (Leads, Attendance, Orders) mein data hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Choose the right analytics tab', hi: 'Zaroori report tab chunein' },
        detail: {
          en: 'Start with Executive Overview for big-picture KPIs, or switch tabs like Lead Data, Team Scorecard or Order Pipeline.',
          hi: 'Overall business ke liye Executive Overview dekhein, ya specific data ke liye Lead Data, Team Scorecard ya Order Pipeline tab kholein.'
        }
      },
      {
        title: { en: 'Apply date range & branch filters', hi: 'Date range aur Branch filter lagayein' },
        detail: {
          en: 'Filter by Today, Week, Month or custom dates, and select branches to compare team performance accurately.',
          hi: 'Aaj, Week, Month ya custom date range lagayein aur branch select karke accurate performance compare karein.'
        }
      },
      {
        title: { en: 'Review channel & desk bottlenecks', hi: 'Bottlenecks aur pending work pakdein' },
        detail: {
          en: 'Check Party Master Dashboard, Order Desk Calling, Order Pipeline and Complaint Dashboard to spot delayed stages.',
          hi: 'Party Master, Order Desk Calling, Order Pipeline aur Complaint tabs mein dekhein kis stage par kaam atka hua hai.'
        }
      },
      {
        title: { en: 'Share insights in review meetings', hi: 'Review meeting mein action lein' },
        detail: {
          en: 'Use Team Scorecard alongside Daily Checklists and Delegation Tasks to coach underperforming areas.',
          hi: 'Team Scorecard aur Checklist compliance dekhkar team ke saath daily/weekly review karein.'
        }
      }
    ],
    tabs: [
      { id: 'overview', name: 'Executive Overview', desc: { en: 'High-level business KPIs across sales, calling and operations.', hi: 'Sales, calling aur operations ke top-level KPIs ek screen par.' } },
      { id: 'scorecard', name: 'Team Scorecard', desc: { en: 'Employee-wise productivity and performance comparison.', hi: 'Employee-wise productivity aur target performance comparison.' } },
      { id: 'lead-data', name: 'Lead Data', desc: { en: 'Lead funnel volume, stages and conversion metrics.', hi: 'Lead funnel, stage counts aur conversion rate analysis.' } },
      { id: 'delegation', name: 'Delegation Tasks', desc: { en: 'Pending, overdue and completed delegated work metrics.', hi: 'Delegated tasks ke pending, overdue aur completed stats.' } },
      { id: 'checklist', name: 'Daily Checklists', desc: { en: 'Daily routine completion and compliance rate.', hi: 'Daily checklist completion aur compliance percentage.' } },
      { id: 'attendance', name: 'Attendance Ops', desc: { en: 'Present, late, absent and leave trends.', hi: 'Present, late marks, absent aur leave trends.' } },
      { id: 'recruiter', name: 'Recruiter Hub', desc: { en: 'Hiring funnel metrics across recruitment stages.', hi: 'Recruitment pipeline ke hiring stage metrics.' } },
      { id: 'party-master-dashboard', name: 'Party Master Dashboard', desc: { en: 'Partner onboarding progress and channel mix.', hi: 'Partner onboarding status aur distributor/dealer count.' } },
      { id: 'order-desk-calling', name: 'Order Desk Calling', desc: { en: 'Daily order follow-up call coverage and outcomes.', hi: 'Order desk ki daily call coverage aur results.' } },
      { id: 'order-pipeline', name: 'Order Pipeline', desc: { en: 'Orders distribution across S01–S13 fulfillment stages.', hi: 'S01–S13 delivery stages mein active orders ki ginti.' } },
      { id: 'complaint-dashboard', name: 'Complaint Dashboard', desc: { en: 'Open complaints, SLA aging and resolution rate.', hi: 'Open tickets, SLA delay aur resolution rate.' } }
    ],
    tips: {
      en: [
        'All 11 tabs share the Analytics Dashboard permission.',
        'If a chart shows zero, check your top-header Branch filter and selected Date Range first.'
      ],
      hi: [
        'Saare 11 tabs Analytics Dashboard access se ek saath milte hain.',
        'Agar kisi chart mein 0 dikhe, to pehle top header ka Branch filter aur Date Range zaroor check karein.'
      ]
    },
    relatedIds: ['home', 'leads', 'channel_ops', 'attendance']
  },
  {
    id: 'attendance',
    categoryId: 'general',
    path: '/attendance',
    iconName: 'Clock',
    masterAdminOnly: false,
    badge: { en: '9 Tabs', hi: '9 Tabs' },
    title: { en: 'Smart Attendance', hi: 'Smart Attendance' },
    tagline: {
      en: 'Geo-verified daily punch in/out, monthly logs, missing punch regularization, leaves, HOD approvals and shift rules.',
      hi: 'Location-verified daily punch in/out, monthly logs, regularization, leave apply, HOD approval aur shift/geofence rules.'
    },
    whoUses: {
      en: 'All Employees (Punch/Leaves), HODs/Managers (Approvals) and HR Admins (Policies/Reports).',
      hi: 'Sabhi Employees (Punch/Leave), HODs (Approvals) aur HR Admins (Shift/Geofence Policies).'
    },
    prerequisites: {
      en: ['Location/GPS permission allowed in browser or mobile app for geofenced punch-in.', 'Shift Rules and Office Geofencing configured by HR/Admin.'],
      hi: ['Mobile/Browser mein GPS Location permission ON honi chahiye.', 'HR/Admin dwara Shift Rules aur Office Geofencing set hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Daily Punch In & Out', hi: 'Roz Punch In aur Punch Out karein' },
        detail: {
          en: 'Open Daily Punch Station, verify your location/shift badge and tap Punch In when starting work and Punch Out at day end.',
          hi: 'Daily Punch Station kholein, location verify karein, kaam shuru karne par Punch In aur khatam hone par Punch Out karein.'
        }
      },
      {
        title: { en: 'Check Monthly Attendance Log', hi: 'Monthly Log check karein' },
        detail: {
          en: 'Review daily working hours, late marks, present/absent status and holidays in Monthly Attendance Log.',
          hi: 'Monthly Attendance Log mein poore mahine ke working hours, late marks, present/absent aur holidays dekhein.'
        }
      },
      {
        title: { en: 'Submit Regularization or Leave', hi: 'Missing Punch ya Leave apply karein' },
        detail: {
          en: 'Forgot to punch? Raise a Missing Punch / Regularize request with reason. For planned offs, apply inside My Leaves.',
          hi: 'Punch bhool gaye to Missing Punch / Regularize request bhejein. Chhutti ke liye My Leaves tab se apply karein.'
        }
      },
      {
        title: { en: 'Approve team requests (HODs)', hi: 'HOD Approvals complete karein' },
        detail: {
          en: 'Managers review pending leaves and regularizations in HOD Approvals before monthly payroll cutoff.',
          hi: 'Managers salary cutoff se pehle HOD Approvals mein pending leave aur regularization approve/reject karein.'
        }
      },
      {
        title: { en: 'Configure rules (HR Admins)', hi: 'HR Policies set karein' },
        detail: {
          en: 'Maintain timings/grace periods in Shift Rules, annual quotas in Company Leave Policy and office GPS radius in Office Geofencing Policy.',
          hi: 'Shift Rules mein timings, Leave Policy mein yearly quota aur Geofencing mein office GPS radius set karein.'
        }
      }
    ],
    tabs: [
      { id: 'my_attendance', name: 'Daily Punch Station', desc: { en: 'One-tap punch in/out with live timer and geo status.', hi: 'Live timer aur GPS status ke saath daily punch in/out.' } },
      { id: 'monthly_logs', name: 'Monthly Attendance Log', desc: { en: 'Calendar and list view of your monthly attendance.', hi: 'Poore mahine ka calendar aur daily log summary.' } },
      { id: 'regularization', name: 'Missing Punch / Regularize', desc: { en: 'Request correction for missed or wrong punch times.', hi: 'Bhule hue ya galat punch ko correct karwane ki request.' } },
      { id: 'my_leaves', name: 'My Leaves', desc: { en: 'View leave balances, apply for leave and track status.', hi: 'Leave balance dekhein, nayi chhutti apply aur status track karein.' } },
      { id: 'hod_approvals', name: 'HOD Approvals', desc: { en: 'Manager queue to approve/reject team leaves & regularizations.', hi: 'Team ke leaves aur regularization approve/reject karne ki queue.' } },
      { id: 'team_report', name: 'Team Attendance Report', desc: { en: 'Consolidated branch/department attendance export.', hi: 'Poore department/team ki attendance report aur export.' } },
      { id: 'shift_rules', name: 'Shift Rules', desc: { en: 'Shift start/end times, grace minutes and half-day rules.', hi: 'Shift timing, late grace minutes aur half-day rules.' } },
      { id: 'leave_policy', name: 'Company Leave Policy', desc: { en: 'Paid, casual, sick leave limits and carry-forward settings.', hi: 'Paid, casual, sick leave quota aur carry-forward rules.' } },
      { id: 'geofencing', name: 'Office Geofencing Policy', desc: { en: 'GPS coordinates and allowed radius for office check-in.', hi: 'Office ka GPS point aur allowed check-in radius.' } }
    ],
    tips: {
      en: [
        'Always close HOD Approvals before running monthly Payroll so deductions stay accurate.',
        'If Punch In fails inside the office, check browser GPS permission and Geofencing radius with HR.'
      ],
      hi: [
        'Monthly Payroll chalane se pehle HOD Approvals zaroor clear karein taaki salary deduction galat na ho.',
        'Office mein punch fail ho to browser/app ki GPS permission aur HR se Geofencing radius check karwayein.'
      ]
    },
    relatedIds: ['field_force', 'payroll', 'settings']
  },
  {
    id: 'field_force',
    categoryId: 'general',
    path: '/field_force',
    iconName: 'Navigation',
    masterAdminOnly: false,
    badge: { en: '5 Tabs incl. Live GPS', hi: '5 Tabs + Live GPS' },
    title: { en: 'Field Force System', hi: 'Field Force System' },
    tagline: {
      en: 'Manage outdoor sales/service staff with mobile visit tasks, custom forms, watermarked photos, live GPS tracking and route playback.',
      hi: 'Field executives ke visits, custom survey forms, live GPS tracking, route playback aur device permission health.'
    },
    whoUses: {
      en: 'Field Sales Executives, Service Engineers, Area Managers and Operations Heads.',
      hi: 'Field Sales Executives, Service Engineers, Area Managers aur Operations Heads.'
    },
    prerequisites: {
      en: ['Android/iOS app installed with Background Location & Camera permissions allowed.', 'Tracking policy set for employee (Punch Only / Live Field Tracking).'],
      hi: ['Field staff ke phone mein app installed aur Location (Always Allow) + Camera permission ON ho.', 'Employee ka tracking policy admin dwara configured ho.']
    },
    steps: [
      {
        title: { en: 'Design visit forms (Admin)', hi: 'Custom Form Studio mein form banayein' },
        detail: {
          en: 'Open Custom Form Studio to build dynamic visit checklists, dropdowns and photo proof fields.',
          hi: 'Custom Form Studio se field visit ke liye dynamic questions, dropdowns aur photo fields banayein.'
        }
      },
      {
        title: { en: 'Assign tasks to executives', hi: 'Field Tasks assign karein' },
        detail: {
          en: 'Create site/dealer visit tasks in Field Tasks Manager with due dates, locations and attached forms.',
          hi: 'Field Tasks Manager mein party/site visit tasks, due date, location aur form attach karke assign karein.'
        }
      },
      {
        title: { en: 'Complete visits in Field App', hi: 'Field Executive App se visit karein' },
        detail: {
          en: 'Field staff open Field Executive App, check in at site, capture GPS-watermarked photos and submit forms (works offline too).',
          hi: 'Field staff app se visit start karein, watermarked photo kheenchein aur form submit karein (offline sync bhi support hai).'
        }
      },
      {
        title: { en: 'Monitor routes & playback', hi: 'Live GPS & Playback dekhein' },
        detail: {
          en: 'Managers open Live GPS & Playback to view current pins, road-matched playback path, stops and conveyance distance.',
          hi: 'Managers Live GPS & Playback mein live location, date-wise route replay, stop duration aur total KM dekhein.'
        }
      },
      {
        title: { en: 'Verify App & Permission Health', hi: 'Device Health check karein' },
        detail: {
          en: 'If someone’s GPS stops updating, inspect App & Permission Health for battery optimization or disabled permissions.',
          hi: 'Agar kisi ki tracking ruk jaye to App & Permission Health mein battery saver ya band permissions check karein.'
        }
      }
    ],
    tabs: [
      { id: 'mobile_dashboard', name: 'Field Executive App', desc: { en: 'Mobile-friendly daily task execution and visit submissions.', hi: 'Field staff ke liye daily visits aur form submission view.' } },
      { id: 'task_manager', name: 'Field Tasks Manager', desc: { en: 'Create, assign, filter and track field visit tasks.', hi: 'Field visits create, assign aur status track karne ka manager view.' } },
      { id: 'form_studio', name: 'Custom Form Studio', desc: { en: 'Drag/configure custom forms used during field visits.', hi: 'Visit reports ke liye custom forms banane ka tool.' } },
      { id: 'live_radar', name: 'Live GPS & Playback', desc: { en: 'Real-time field map, historical route replay and distance summary.', hi: 'Live GPS map, route playback aur travel KM report.' } },
      { id: 'device_health', name: 'App & Permission Health', desc: { en: 'Check GPS, battery optimization and sync status per device.', hi: 'Har phone ki GPS permission, battery mode aur sync health.' } }
    ],
    tips: {
      en: [
        'Disable Battery Optimization for SPC Workspace on Android devices for uninterrupted route playback.',
        'Note: Live GPS & Playback is strictly permission-isolated for authorized managers only.'
      ],
      hi: [
        'Android phone mein app ke liye Battery Optimization OFF rakhein taaki route playback clean aaye.',
        'Offline area mein ki gayi visit submissions internet milte hi automatically sync ho jaati hain.'
      ]
    },
    relatedIds: ['attendance', 'sales_target_locations', 'channel_ops']
  },
  {
    id: 'checklist',
    categoryId: 'general',
    path: '/checklist',
    iconName: 'CheckSquare',
    masterAdminOnly: false,
    badge: { en: '4 Tabs', hi: '4 Tabs' },
    title: { en: 'Smart Checklist', hi: 'Smart Checklist' },
    tagline: {
      en: 'Automate recurring daily, weekly and monthly operational routines with completion tracking and compliance audits.',
      hi: 'Roz, har hafte ya mahine hone wale routine kaamon ke recurring checklists aur unka compliance audit.'
    },
    whoUses: {
      en: 'All Employees (daily routines), Supervisors and Process Auditors.',
      hi: 'Sabhi Employees (daily kaam), Supervisors aur Process Auditors.'
    },
    prerequisites: {
      en: ['Checklist templates created by Admin/Manager in Templates Master.'],
      hi: ['Admin/Manager dwara Templates Master mein checklist templates banaye gaye hon.']
    },
    steps: [
      {
        title: { en: 'Create recurring templates', hi: 'Templates Master mein template banayein' },
        detail: {
          en: 'Admins define task title, frequency (Daily/Weekly/Monthly), due time and assigned employee in Templates Master.',
          hi: 'Templates Master mein task ka naam, frequency (Daily/Weekly/Monthly), due time aur assignee set karein.'
        }
      },
      {
        title: { en: 'Execute in My Checklists', hi: 'My Checklists mein kaam tick karein' },
        detail: {
          en: 'Employees open My Checklists every day, mark items Done and attach remarks or proofs if required.',
          hi: 'Employees roz My Checklists kholkar pending items complete karein aur remarks/proof add karein.'
        }
      },
      {
        title: { en: 'Review Dashboard scores', hi: 'Checklist Dashboard dekhein' },
        detail: {
          en: 'Track today’s pending vs completed tasks and on-time score percentages.',
          hi: 'Aaj kitne tasks pending hain aur kitne time par complete hue, Dashboard par check karein.'
        }
      },
      {
        title: { en: 'Run Compliance & Audit', hi: 'Compliance & Audit check karein' },
        detail: {
          en: 'Managers inspect missed items and overdue trends in Compliance & Audit for accountability.',
          hi: 'Managers Compliance & Audit mein miss hue tasks aur employee-wise discipline report dekhein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Checklist Dashboard', desc: { en: 'Summary KPIs for today’s and overall checklist health.', hi: 'Aaj ke aur overall checklist score ke summary KPIs.' } },
      { id: 'my_checklists', name: 'My Checklists', desc: { en: 'Your personal queue of scheduled recurring tasks.', hi: 'Aapke naam assigned roz/weekly/monthly tasks.' } },
      { id: 'templates', name: 'Templates Master', desc: { en: 'Create and edit recurring checklist rules.', hi: 'Recurring checklist rules aur frequencies manage karein.' } },
      { id: 'compliance', name: 'Compliance & Audit', desc: { en: 'Employee-wise completion and delay audit report.', hi: 'Employee-wise on-time aur missed task audit report.' } }
    ],
    tips: {
      en: [
        'Use Smart Checklist for REPEATING routines, and Delegation Tasks for one-time assigned work.'
      ],
      hi: [
        'Bar-bar repeat hone wale routine kaam ke liye Smart Checklist aur ek-baar ke kaam ke liye Delegation Tasks use karein.'
      ]
    },
    relatedIds: ['delegation', 'task_planner', 'analytics']
  },
  {
    id: 'delegation',
    categoryId: 'general',
    path: '/delegation',
    iconName: 'Users',
    masterAdminOnly: false,
    badge: { en: '4 Tabs', hi: '4 Tabs' },
    title: { en: 'Delegation Tasks', hi: 'Delegation Tasks' },
    tagline: {
      en: 'Assign one-time action items across your team with clear deadlines, priorities, updates and accountability.',
      hi: 'Team ko one-time tasks assign karein, deadline aur priority set karein aur status track karein.'
    },
    whoUses: {
      en: 'Managers, Department Heads and Team Members receiving or assigning tasks.',
      hi: 'Managers, HODs aur sabhi team members jo tasks dete ya lete hain.'
    },
    prerequisites: {
      en: ['Active employees listed in the CRM workspace.'],
      hi: ['Workspace mein active employees added hone chahiye.']
    },
    steps: [
      {
        title: { en: 'Create a delegated task', hi: 'Naya task delegate karein' },
        detail: {
          en: 'Click New Task, select category, assignee, priority and target deadline, then write clear instructions.',
          hi: 'New Task click karke category, assignee, priority aur deadline chunein aur clear instructions likhein.'
        }
      },
      {
        title: { en: 'Track incoming work (Tasks To Me)', hi: 'Tasks To Me mein apne tasks dekhein' },
        detail: {
          en: 'Assignees review Tasks To Me, update progress status and add remarks before the due date.',
          hi: 'Assignee Tasks To Me tab mein progress update karein aur due date se pehle complete mark karein.'
        }
      },
      {
        title: { en: 'Follow up (Tasks By Me)', hi: 'Tasks By Me se follow-up karein' },
        detail: {
          en: 'Assigners track what they delegated in Tasks By Me and spot overdue items instantly.',
          hi: 'Task dene wale log Tasks By Me mein check karein ki kiska kaam pending ya overdue hai.'
        }
      },
      {
        title: { en: 'Review Team Task Board', hi: 'Team Task Board review karein' },
        detail: {
          en: 'Managers use the Dashboard and Team Task Board for workload balance and bottleneck reviews.',
          hi: 'Managers Dashboard aur Team Task Board se poore team ka workload balance dekhein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Delegation Dashboard', desc: { en: 'Pending, overdue, completed and priority overview.', hi: 'Pending, overdue aur completed tasks ka visual overview.' } },
      { id: 'to_me', name: 'Tasks To Me', desc: { en: 'One-time tasks assigned to you by others.', hi: 'Doosron dwara aapko diye gaye tasks.' } },
      { id: 'by_me', name: 'Tasks By Me', desc: { en: 'Tasks you assigned to team members.', hi: 'Jo tasks aapne apni team ko assign kiye hain.' } },
      { id: 'all', name: 'Team Task Board', desc: { en: 'Complete visible board for team follow-up.', hi: 'Team ke sabhi delegated tasks ka combined board.' } }
    ],
    tips: {
      en: [
        'Write measurable done criteria in the task description to avoid back-and-forth clarifications.'
      ],
      hi: [
        'Task description mein clearly likhein ki "kaam done kab maana jayega" — isse confusion kam hota hai.'
      ]
    },
    relatedIds: ['checklist', 'task_planner', 'analytics']
  },
  {
    id: 'task_planner',
    categoryId: 'general',
    path: '/task_planner',
    iconName: 'CalendarCheck',
    masterAdminOnly: false,
    badge: { en: '6 Views', hi: '6 Views' },
    title: { en: 'Task Planner', hi: 'Task Planner' },
    tagline: {
      en: 'Visual personal & team planner with Day time-blocking, Week matrix, Kanban board, table view and safe Trash recovery.',
      hi: 'Personal aur team planning ke liye Day time-block, Week matrix, Kanban board, All Tasks table aur Trash recovery.'
    },
    whoUses: {
      en: 'All Employees, Project Coordinators and Managers organizing daily schedules.',
      hi: 'Sabhi Employees, Coordinators aur Managers jo apna din/hafta plan karte hain.'
    },
    prerequisites: {
      en: ['Task Planner module access enabled.'],
      hi: ['Task Planner module access enabled hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Plan your day in blocks', hi: 'Day Time-Block mein din schedule karein' },
        detail: {
          en: 'Open Day Time-Block to schedule tasks into specific morning/afternoon time slots.',
          hi: 'Day Time-Block mein apne important tasks ko time slots mein rakhein.'
        }
      },
      {
        title: { en: 'Balance workload in Week Matrix', hi: 'Week Matrix se hafta plan karein' },
        detail: {
          en: 'Switch to Week Matrix to spot overloaded days and shift tasks evenly across the week.',
          hi: 'Week Matrix mein dekhein kis din zyada load hai aur tasks ko poore hafte mein balance karein.'
        }
      },
      {
        title: { en: 'Move cards across Kanban', hi: 'Kanban Board par status move karein' },
        detail: {
          en: 'Use Kanban Board to drag/move tasks through To Do, In Progress and Done stages.',
          hi: 'Kanban Board par cards ko To Do se In Progress aur Done mein move karein.'
        }
      },
      {
        title: { en: 'Bulk manage & restore from Trash', hi: 'All Tasks aur Trash Bin use karein' },
        detail: {
          en: 'Filter/search everything in All Tasks. Accidentally deleted a task? Restore it safely from Deleted Tasks.',
          hi: 'All Tasks mein search/filter karein. Koi task galti se delete ho jaye to Deleted Tasks se wapas restore karein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Dashboard', desc: { en: 'Workload charts and due-today focus summary.', hi: 'Workload stats aur aaj ke due tasks ka focus view.' } },
      { id: 'day', name: 'Day Time-Block', desc: { en: 'Hour-by-hour daily execution schedule.', hi: 'Ghante-wise daily kaam schedule karne ka view.' } },
      { id: 'week', name: 'Week Matrix', desc: { en: '7-day grid for weekly planning.', hi: 'Poore hafte ki 7-day planning matrix.' } },
      { id: 'kanban', name: 'Kanban Board', desc: { en: 'Status-column card board.', hi: 'Status columns wala visual card board.' } },
      { id: 'table', name: 'All Tasks', desc: { en: 'Searchable spreadsheet-style task list.', hi: 'Sabhi tasks ki filter/search table list.' } },
      { id: 'trash', name: 'Deleted Tasks', desc: { en: 'Soft-deleted tasks bin with recovery option.', hi: 'Delete hue tasks ko wapas restore karne ka Trash bin.' } }
    ],
    tips: {
      en: [
        'Use Day Time-Block for deep work and reserve the Kanban view for quick team standups.'
      ],
      hi: [
        'Aapka focus time protect karne ke liye subah Day Time-Block aur team standup ke liye Kanban Board best hai.'
      ]
    },
    relatedIds: ['checklist', 'delegation', 'home']
  },

  // ===================== SALES & CHANNEL CRM (7) =====================
  {
    id: 'registration',
    categoryId: 'sales',
    path: '/registration',
    iconName: 'UserPlus',
    masterAdminOnly: false,
    badge: { en: '5 Tabs', hi: '5 Tabs' },
    title: { en: 'New Lead Registration', hi: 'New Lead Registration' },
    tagline: {
      en: 'Capture new sales inquiries quickly with draft saving, submission tracking, bulk uploads and delete recovery.',
      hi: 'Nayi sales inquiries enter karein, drafts save karein, submitted/deleted track karein aur registered report dekhein.'
    },
    whoUses: {
      en: 'Front-desk, Telecallers, Field Executives, Marketing Coordinators and Inside Sales.',
      hi: 'Front-desk, Telecallers, Field Staff, Marketing Team aur Inside Sales executives.'
    },
    prerequisites: {
      en: ['Lead Registration permission.', 'Products & Lead Sources configured in Settings > CRM & Lead Config.'],
      hi: ['Lead Registration permission honi chahiye.', 'Settings mein Products aur Lead Sources setup hone chahiye.']
    },
    steps: [
      {
        title: { en: 'Fill inquiry details (+Add Lead)', hi: '+Add Lead form bharein' },
        detail: {
          en: 'Enter customer name, phone number, city/state/PIN, product requirement, source and priority.',
          hi: 'Customer ka naam, phone number, city/state/PIN, product requirement, source aur priority fill karein.'
        }
      },
      {
        title: { en: 'Save Draft or Submit', hi: 'Draft Save karein ya Submit' },
        detail: {
          en: 'Missing info? Save to Lead Saved Draft. Ready for sales team? Click Submit so it moves into Lead Data (Stage 01).',
          hi: 'Details adhoori hon to Draft save karein. Complete hone par Submit karein — lead seedha Lead Data Stage 01 mein chali jayegi.'
        }
      },
      {
        title: { en: 'Check Submitted & Deleted logs', hi: 'Submitted aur Deleted track karein' },
        detail: {
          en: 'Verify your entries in Lead Submitted. Check Lead Deleted if an entry needs review or recovery.',
          hi: 'Lead Submitted mein apni entries verify karein. Galti se delete hui entries Lead Deleted mein dikhengi.'
        }
      },
      {
        title: { en: 'View registration totals', hi: 'Registered Report dekhein' },
        detail: {
          en: 'Open Lead Registered Report to verify how many leads were submitted by user, source or date.',
          hi: 'Lead Registered Report mein date-wise aur user-wise submitted leads ka total dekhein.'
        }
      }
    ],
    tabs: [
      { id: 'form', name: '+Add Lead', desc: { en: 'Main lead entry form (and bulk upload option).', hi: 'Nayi lead add karne ka main form (bulk upload ke saath).' } },
      { id: 'drafts', name: 'Lead Saved Draft', desc: { en: 'Incomplete leads saved before final submission.', hi: 'Adhoori saved leads jo baad mein submit kar sakte hain.' } },
      { id: 'submitted', name: 'Lead Submitted', desc: { en: 'History of successfully submitted registrations.', hi: 'Safaltapoorvak submit ho chuki leads ki history.' } },
      { id: 'deleted', name: 'Lead Deleted', desc: { en: 'Deleted registration records for audit/restore.', hi: 'Audit aur recovery ke liye deleted records.' } },
      { id: 'report', name: 'Lead Registered Report', desc: { en: 'Summary report of registered inquiries.', hi: 'Registered leads ki complete summary report.' } }
    ],
    tips: {
      en: [
        'Double-check the 10-digit mobile number before submitting so duplicate detection works cleanly.',
        'Always fill correct State/District/PIN for automatic territory and sales target reporting.'
      ],
      hi: [
        'Submit karne se pehle mobile number dhyan se check karein taaki duplicate leads na banein.',
        'Sahi State/District/PIN bharne se territory mapping aur area target reports bilkul accurate aate hain.'
      ]
    },
    relatedIds: ['report', 'leads', 'location_master']
  },
  {
    id: 'report',
    categoryId: 'sales',
    path: '/report',
    iconName: 'FileText',
    masterAdminOnly: false,
    badge: { en: 'Summary Report', hi: 'Summary Report' },
    title: { en: 'Lead Registered Report', hi: 'Lead Registered Report' },
    tagline: {
      en: 'Dedicated audit and summary view of all leads registered across dates, sources, branches and users.',
      hi: 'Date, source, branch aur employee ke hisaab se sabhi registered leads ki audit aur export report.'
    },
    whoUses: {
      en: 'Sales Managers, Marketing Leads and Admins (managed via Lead Registration access).',
      hi: 'Sales Managers, Marketing Leads aur Admins (Lead Registration permission se control hota hai).'
    },
    prerequisites: {
      en: ['Access to New Lead Registration module.'],
      hi: ['New Lead Registration module ka access hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Open the report view', hi: 'Report open karein' },
        detail: {
          en: 'Navigate to Lead Registered Report from Sales or via the Report tab inside New Lead Registration.',
          hi: 'Sales section ya New Lead Registration ke andar Report tab se ise open karein.'
        }
      },
      {
        title: { en: 'Filter by date & creator', hi: 'Date aur User filter lagayein' },
        detail: {
          en: 'Slice registrations by date range, lead source, branch or employee name.',
          hi: 'Date range, lead source, branch ya employee ke naam se filter lagayein.'
        }
      },
      {
        title: { en: 'Verify data & export', hi: 'Data verify aur Export karein' },
        detail: {
          en: 'Spot duplicate or incomplete entries early and export data if you have Import/Export permission.',
          hi: 'Incomplete/duplicate entries pakdein aur Import/Export permission hone par Excel/CSV download karein.'
        }
      }
    ],
    tabs: [
      { id: 'overview', name: 'Registration Summary', desc: { en: 'Full searchable registration history and count summaries.', hi: 'Complete searchable registration history aur summary counts.' } }
    ],
    tips: {
      en: [
        'This view shares permission with New Lead Registration — no separate role toggle is needed.'
      ],
      hi: [
        'Iska access New Lead Registration permission ke saath hi manage hota hai.'
      ]
    },
    relatedIds: ['registration', 'leads', 'analytics']
  },
  {
    id: 'leads',
    categoryId: 'sales',
    path: '/leads',
    iconName: 'Users',
    masterAdminOnly: false,
    badge: { en: '11 Tabs · Stages 01–08', hi: '11 Tabs · Stages 01–08' },
    title: { en: 'Lead Data', hi: 'Lead Data (Pipeline)' },
    tagline: {
      en: 'Core sales engine with Lead Dashboard, Hourly Work sessions, All Leads table and 8 structured stages leading to Party transfer.',
      hi: 'Sales ka main engine — Lead Dashboard, Hourly Work tracker, All Leads table aur Stage 01 se 08 (Party transfer) tak.'
    },
    whoUses: {
      en: 'Sales Executives, Telecallers, Team Leads, Sales Managers and Admins.',
      hi: 'Sales Executives, Telecallers, Team Leads, Sales Managers aur Admins.'
    },
    prerequisites: {
      en: ['Lead Data access with assigned stages (01–08).', 'For direct calling, Telecalling/Softphone endpoint must be mapped by Call Admin.'],
      hi: ['Lead Data access aur assigned stages (01–08).', 'Direct calling ke liye Call Admin se SIP endpoint mapped hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Start Hourly Work session', hi: 'Hourly Work session shuru karein' },
        detail: {
          en: 'Open Hourly Work to focus on priority follow-ups, call targets and track your live hourly work output.',
          hi: 'Hourly Work tab mein priority follow-ups aur call targets ke saath apna live hourly session chalayein.'
        }
      },
      {
        title: { en: 'Filter & pick leads from stages', hi: 'Stage wise leads filter karein' },
        detail: {
          en: 'Work sequentially from 01 - New Stage through 07 - Final Stage. Use column filters, search and sort in All Leads.',
          hi: '01 - New Stage se 07 - Final Stage tak order mein kaam karein. All Leads mein filter/search use karein.'
        }
      },
      {
        title: { en: 'Open Lead Profile & log actions', hi: 'Lead Profile mein notes aur call log karein' },
        detail: {
          en: 'Click any lead to open the side panel — call via Softphone, send WhatsApp/Email, add notes and set the next follow-up date.',
          hi: 'Lead par click karke profile panel kholein — Softphone se call, WhatsApp/Email bhejein, notes aur next follow-up date set karein.'
        }
      },
      {
        title: { en: 'Advance stage carefully', hi: 'Lead ko agle stage par badhayein' },
        detail: {
          en: 'Once qualified or quoted, update the lead stage and fill required fields so reports and automations trigger properly.',
          hi: 'Call/quote ke baad required fields bharkar lead stage update karein taaki reports aur WhatsApp automations sahi chalein.'
        }
      },
      {
        title: { en: 'Transfer won lead to Party Master', hi: 'Won lead ko Party Master mein bhejein' },
        detail: {
          en: 'Move confirmed partners to 08 - Transfer to Party so onboarding starts cleanly inside Party Master (S00).',
          hi: 'Confirm partner ko 08 - Transfer to Party mein bhejein — yeh seedha Party Master (S00) mein aa jayega.'
        }
      }
    ],
    tabs: [
      { id: 'lead_dashboard', name: 'Lead Dashboard', desc: { en: 'Funnel KPIs, pending follow-ups and conversion stats.', hi: 'Funnel KPIs, pending follow-ups aur conversion numbers.' } },
      { id: 'hourly_work', name: 'Hourly Work', desc: { en: 'Focused hourly calling and follow-up work session bar.', hi: 'Focused hourly calling aur work tracking session.' } },
      { id: 'all_leads', name: 'All Leads', desc: { en: 'Master table across all stages you have permission to access.', hi: 'Aapke allowed sabhi stages ki complete master list.' } },
      { id: '01', name: '01 - New Stage', desc: { en: 'Freshly registered or webhook-received inquiries.', hi: 'Nayi registered ya API/Meta se aayi fresh leads.' } },
      { id: '02', name: '02 - Contact Stage', desc: { en: 'Initial outreach and first-contact attempts.', hi: 'First call aur initial contact ki koshish wali leads.' } },
      { id: '03', name: '03 - Qualification Stage', desc: { en: 'Need, budget, authority and location qualification.', hi: 'Budget, requirement aur area qualification.' } },
      { id: '04', name: '04 - Follow Up Stage', desc: { en: 'Scheduled callbacks and active nurturing.', hi: 'Scheduled callbacks aur regular follow-ups.' } },
      { id: '05', name: '05 - Sales Process Stage', desc: { en: 'Demo, catalog, quotation and negotiation.', hi: 'Demo, quotation, pricing aur negotiation.' } },
      { id: '06', name: '06 - Conversion Stage', desc: { en: 'Closing commitment and commercial confirmation.', hi: 'Final closing commitment aur commercial approval.' } },
      { id: '07', name: '07 - Final Stage', desc: { en: 'Final verification before handover.', hi: 'Handover se pehle final check.' } },
      { id: '08', name: '08 - Transfer to Party', desc: { en: 'Ready-to-onboard partners transferred to Party Master.', hi: 'Party Master (S00) mein transfer ho chuki won leads.' } }
    ],
    tips: {
      en: [
        'Always set a Next Follow-Up date before closing a Lead Profile so no hot inquiry is forgotten.',
        'All Leads automatically respects your assigned stage permissions.'
      ],
      hi: [
        'Har call ke baad Next Follow-Up date zaroor set karein taaki koi hot lead miss na ho.',
        'All Leads tab mein wahi stages dikhte hain jinki permission aapko role se mili hai.'
      ]
    },
    relatedIds: ['registration', 'party', 'softphone', 'whatsapp_official']
  },
  {
    id: 'party',
    categoryId: 'sales',
    path: '/party',
    iconName: 'Building2',
    masterAdminOnly: false,
    badge: { en: '14 Tabs · S00–S08', hi: '14 Tabs · S00–S08' },
    title: { en: 'Party Master', hi: 'Party Master' },
    tagline: {
      en: 'Structured 9-stage onboarding (S00–S08) for Distributors, Dealers and Sub-Dealers with hierarchy tree and end customers.',
      hi: 'Distributor, Dealer aur Sub-Dealer onboarding (S00–S08), security details, product auth, hierarchy tree aur end customers.'
    },
    whoUses: {
      en: 'Channel Managers, Sales Operations, Accounts/Commercial Team and Senior Management.',
      hi: 'Channel Managers, Sales Ops, Accounts/Commercial Team aur Management.'
    },
    prerequisites: {
      en: ['Won leads moved to Stage 08 (or manual party creation permission).', 'Party Master Config rules set in Settings.'],
      hi: ['Lead Data se Stage 08 transfer (ya manual create permission).', 'Settings > Party Master Config configure hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Pick transferred leads in S00', hi: 'S00 mein aayi parties pick karein' },
        detail: {
          en: 'Review newly converted leads arriving in S00 Transfered to Party Master and start formal KYC onboarding.',
          hi: 'Lead Data Stage 08 se S00 mein aayi won leads ko check karke formal KYC onboarding shuru karein.'
        }
      },
      {
        title: { en: 'Complete party type registration (S01–S04)', hi: 'S01–S04 Registration complete karein' },
        detail: {
          en: 'Create the master record in S01, then classify & document in S02 Distributor, S03 Dealer or S04 Sub-Dealer.',
          hi: 'S01 mein record banayein aur type ke hisaab se S02 Distributor, S03 Dealer ya S04 Sub-Dealer complete karein.'
        }
      },
      {
        title: { en: 'Capture commercial, territory & team (S05–S07)', hi: 'S05–S07 Commercial & Territory map karein' },
        detail: {
          en: 'Enter cheque/security deposits (S05), authorized products & territories (S06) and assign the responsible salesperson (S07).',
          hi: 'Security details (S05), approved products & territory (S06) aur assigned salesperson (S07) update karein.'
        }
      },
      {
        title: { en: 'Activate partner (S08)', hi: 'S08 Partner Activation karein' },
        detail: {
          en: 'Approve final verification in S08 so the partner becomes active for Daily Order Follow-up & Pipeline.',
          hi: 'Final verification ke baad S08 mein partner activate karein — ab iske orders Channel Operations mein track honge.'
        }
      },
      {
        title: { en: 'Inspect Hierarchy Tree & Reports', hi: 'Hierarchy Tree & Report dekhein' },
        detail: {
          en: 'Visualize parent-child links in Channel Hierarchy Tree and review end buyers inside End Customer Master.',
          hi: 'Channel Hierarchy Tree mein Distributor → Dealer → Sub-Dealer network dekhein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Party Master Dashboard', desc: { en: 'Active partners, onboarding funnel and channel KPIs.', hi: 'Active partners aur onboarding funnel ke KPIs.' } },
      { id: 'all_party_stage', name: 'All Party Stage', desc: { en: 'Master searchable list across S00–S08.', hi: 'S00 se S08 tak sabhi parties ki master table.' } },
      { id: 's00', name: 'S00 Transfered to Party Master', desc: { en: 'Fresh handovers from Lead Data Stage 08.', hi: 'Lead Data Stage 08 se aayi nayi parties.' } },
      { id: 's01', name: 'S01 Party Master Creation', desc: { en: 'Basic firm name, GST/PAN, contact & address.', hi: 'Firm name, GST/PAN, contact aur address entry.' } },
      { id: 's02', name: 'S02 Distributor Registration', desc: { en: 'Distributor KYC & agreement details.', hi: 'Distributor KYC aur agreement details.' } },
      { id: 's03', name: 'S03 Dealer Registration', desc: { en: 'Dealer registration linked to distributor/branch.', hi: 'Dealer registration aur distributor linking.' } },
      { id: 's04', name: 'S04 Sub-Dealer Registration', desc: { en: 'Sub-dealer mapping under dealer/distributor.', hi: 'Sub-dealer mapping aur KYC.' } },
      { id: 's05', name: 'S05 Commercial Security Details', desc: { en: 'Security cheques, credit limits and deposits.', hi: 'Security cheque, credit limit aur deposit details.' } },
      { id: 's06', name: 'S06 Product Auth & Territory', desc: { en: 'Approved product lines and sales areas.', hi: 'Authorized products aur area allocation.' } },
      { id: 's07', name: 'S07 Sales Team Assignment', desc: { en: 'Map salesperson and account owner.', hi: 'Salesperson aur account owner map karein.' } },
      { id: 's08', name: 'S08 Partner Activation', desc: { en: 'Final go-live approval.', hi: 'Final go-live activation approval.' } },
      { id: 'report', name: 'Party Master Report', desc: { en: 'Exportable master directory report.', hi: 'Exportable party master directory report.' } },
      { id: 'hierarchy_tree', name: 'Channel Hierarchy Tree', desc: { en: 'Visual distributor-dealer-subdealer network tree.', hi: 'Visual distributor-dealer-subdealer network tree.' } },
      { id: 'end_customers', name: 'End Customer Master', desc: { en: 'Directory of final buyers/end users.', hi: 'Final buyers/end customers ki directory.' } }
    ],
    tips: {
      en: [
        'Dashboard and All Party Stage require manager access or explicit tab assignment in Roles & Permissions.'
      ],
      hi: [
        'Party Dashboard aur All Party Stage ke liye manager access ya explicit tab permission zaroori hai.'
      ]
    },
    relatedIds: ['leads', 'channel_ops', 'sales_target_locations']
  },
  {
    id: 'channel_ops',
    categoryId: 'sales',
    path: '/channel-operations',
    iconName: 'Truck',
    masterAdminOnly: false,
    badge: { en: '27 Tabs · 4 Groups', hi: '27 Tabs · 4 Groups' },
    title: { en: 'Daily Order Follow-up', hi: 'Daily Order Follow-up & Pipeline' },
    tagline: {
      en: 'Complete post-onboarding operations: Order Frequency rules, Order Desk calling, 13-stage Order to Delivery pipeline, Monthly Health Checks, Complaints (C01–C06) and End Customers.',
      hi: 'Order Frequency Master, daily calling, S01–S13 Order-to-Delivery pipeline, Monthly Health Checks, Complaints (C01–C06) aur End Customer Master.'
    },
    whoUses: {
      en: 'Order Desk Executives, Dispatch/Logistics, Accounts, PDI Quality Team and Service/Complaint Engineers.',
      hi: 'Order Desk Staff, Dispatch/Logistics, Accounts, Quality Team (PDI) aur Service Engineers.'
    },
    prerequisites: {
      en: ['Active partners in Party Master (S08).', 'Order Pipeline & Complaint Config set in Settings.'],
      hi: ['Party Master (S08) mein active partners hone chahiye.', 'Settings mein Order & Complaint Pipeline config hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Set Frequency Rules & call daily', hi: 'Frequency set karke daily calling karein' },
        detail: {
          en: 'Configure repeat-order schedules in Order Frequency Master, then call due partners daily from Order Desk Calling.',
          hi: 'Order Frequency Master mein repeat-order cycle set karein aur roz Order Desk Calling se due parties ko call karein.'
        }
      },
      {
        title: { en: 'Move orders S01 → S05 (Commercial)', hi: 'S01 se S05 tak PI & Advance clear karein' },
        detail: {
          en: 'Confirm order (S01), generate & share PI (S02–S03), request and confirm advance payment (S04–S05).',
          hi: 'Order confirm (S01), PI banayein/bhejein (S02–S03), aur advance payment receive mark karein (S04–S05).'
        }
      },
      {
        title: { en: 'Move orders S06 → S13 (Fulfillment)', hi: 'S06 se S13 tak PDI, Balance & Dispatch' },
        detail: {
          en: 'Check stock/production (S06–S07), clear PDI (S08), collect 70% balance (S09–S10), dispatch (S11–S12) and upload POD (S13).',
          hi: 'Stock check (S06–S07), PDI (S08), 70% balance (S09–S10), dispatch (S11–S12) aur delivery POD (S13) update karein.'
        }
      },
      {
        title: { en: 'Collect feedback & Monthly Health Checks', hi: 'Feedback aur Monthly Health Check karein' },
        detail: {
          en: 'Record Post-Delivery Feedback after S13 and run routine relationship calls in Monthly Health Checks.',
          hi: 'S13 ke baad Post-Delivery Feedback lein aur mahine mein ek baar Monthly Health Checks call karein.'
        }
      },
      {
        title: { en: 'Resolve complaints (C01–C06)', hi: 'Complaints C01–C06 close karein' },
        detail: {
          en: 'Log ticket (C01), run RCA (C02), depute engineer (C03), submit job card (C04), verify OTP (C05) and close after audit (C06).',
          hi: 'Ticket log (C01), RCA (C02), engineer depute (C03), job card (C04), customer OTP verify (C05) aur quality audit close (C06).'
        }
      }
    ],
    tabs: [
      { id: 'frequency_rules', name: 'Order Frequency Master', desc: { en: 'Repeat call/order frequency rules per partner.', hi: 'Har partner ke liye repeat order/call interval rules.' } },
      { id: 'order_followup', name: 'Order Desk Calling', desc: { en: 'Daily calling queue for order booking.', hi: 'Order booking ke liye daily calling list.' } },
      { id: 'order_pipeline', name: 'Order to Delivery Pipeline', desc: { en: 'Visual pipeline overview of active orders.', hi: 'Active orders ka stage-wise visual overview.' } },
      { id: 'all_orders', name: 'Pipeline: All Orders', desc: { en: 'Full searchable table across S01–S13.', hi: 'S01–S13 tak sabhi orders ki searchable table.' } },
      { id: 's01_s05', name: 'S01–S05 Confirmation & Advance', desc: { en: 'S01 Order Confirm, S02 PI Gen, S03 PI Shared, S04 Req Advance, S05 Recv Advance.', hi: 'Order confirmation, PI banana/bhejna aur advance payment lena.' } },
      { id: 's06_s08', name: 'S06–S08 Stock & PDI', desc: { en: 'S06 Stock/Prod Check, S07 Partial/Full Status, S08 Quality Check (PDI).', hi: 'Stock/production status aur dispatch se pehle Quality Check (PDI).' } },
      { id: 's09_s13', name: 'S09–S13 Balance, Dispatch & POD', desc: { en: 'S09–S10 70% Balance, S11 Ready, S12 Dispatch, S13 Delivered (POD).', hi: '70% balance lena, ready for dispatch, LR dispatch aur POD upload.' } },
      { id: 'order_feedback', name: 'Post-Delivery Feedback', desc: { en: 'Customer satisfaction call after delivery.', hi: 'Delivery ke baad satisfaction & feedback call.' } },
      { id: 'monthly_feedback', name: 'Monthly Health Checks', desc: { en: 'Monthly partner health and retention calls.', hi: 'Partners ke saath monthly relationship health check.' } },
      { id: 'complaints', name: 'Complaints C01–C06', desc: { en: 'All Stage + C01 Logged, C02 RCA, C03 Engineer, C04 Job Card, C05 OTP, C06 Closed.', hi: 'Ticket log se RCA, Engineer visit, Job Card, OTP verify aur Close tak.' } },
      { id: 'end_customers', name: 'End Customer Master', desc: { en: 'Warranty and final buyer directory.', hi: 'Warranty aur final buyer records.' } }
    ],
    tips: {
      en: [
        'Each stage S01–S13 and C01–C06 can be assigned individually to Sales, Accounts, Dispatch or Service teams.',
        'Always verify Customer OTP (C05) before closing a service complaint.'
      ],
      hi: [
        'S01–S13 aur C01–C06 stages alag-alag teams (Sales, Accounts, Dispatch, Service) ko assign kiye ja sakte hain.',
        'Complaint close karne se pehle Customer OTP (C05) verification mandatory process ka hissa hai.'
      ]
    },
    relatedIds: ['party', 'finance_gst', 'analytics']
  },
  {
    id: 'location_master',
    categoryId: 'sales',
    path: '/location_master',
    iconName: 'Globe',
    masterAdminOnly: false,
    badge: { en: '11 Tabs', hi: '11 Tabs' },
    title: { en: 'Location Master', hi: 'Location Master' },
    tagline: {
      en: 'Central India geography database covering Zones, States, Districts, Tehsils, Blocks, Cities, PIN/Post Offices and Aliases.',
      hi: 'India location database — Zones, States, Districts, Tehsils, Blocks, Cities, PIN/PO, Aliases aur change requests.'
    },
    whoUses: {
      en: 'CRM Admins, Data Stewards and Sales Operations Teams.',
      hi: 'CRM Admins, Data Operators aur Sales Operations Teams.'
    },
    prerequisites: {
      en: ['Location Master access (view or edit).'],
      hi: ['Location Master module access hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Browse hierarchy in Explorer', hi: 'Explorer se locations check karein' },
        detail: {
          en: 'Use Explorer to drill down from Zone → State → District → Tehsil → Block → City → PIN code.',
          hi: 'Explorer mein Zone → State → District → Tehsil → City → PIN code check karein.'
        }
      },
      {
        title: { en: 'Add missing entries or Aliases', hi: 'Aliases ya missing locations jodein' },
        detail: {
          en: 'Add alternate spellings inside Aliases so lead imports and webhooks match cleanly to canonical names.',
          hi: 'Alag spellings ko Aliases mein add karein taaki bulk imports aur webhooks sahi location se match hon.'
        }
      },
      {
        title: { en: 'Approve Requests & audit History', hi: 'Requests approve aur History dekhein' },
        detail: {
          en: 'Review employee location-addition requests in Requests and audit all edits inside History.',
          hi: 'Team dwara bheji gayi requests Requests tab mein approve karein aur History mein changes dekhein.'
        }
      }
    ],
    tabs: [
      { id: 'explorer', name: 'Explorer', desc: { en: 'Interactive drill-down geography browser.', hi: 'Interactive tree/drill-down geography browser.' } },
      { id: 'zones', name: 'Zones', desc: { en: 'North/South/East/West zone groupings.', hi: 'Regional zones list.' } },
      { id: 'states', name: 'States', desc: { en: 'States and union territories.', hi: 'States aur UTs master.' } },
      { id: 'districts', name: 'Districts', desc: { en: 'District records linked to states.', hi: 'States se linked districts.' } },
      { id: 'subdistricts', name: 'Tehsils', desc: { en: 'Sub-districts / tehsils.', hi: 'Sub-districts / tehsils.' } },
      { id: 'blocks', name: 'Blocks', desc: { en: 'Block-level areas.', hi: 'Block-level rural/semi-urban areas.' } },
      { id: 'settlements', name: 'Cities', desc: { en: 'Cities, towns and villages.', hi: 'Cities, towns aur villages.' } },
      { id: 'post_offices', name: 'PIN / PO', desc: { en: '6-digit PIN codes and post offices.', hi: 'PIN codes aur post office mapping.' } },
      { id: 'aliases', name: 'Aliases', desc: { en: 'Alternate spelling mappings.', hi: 'Alternate spellings mapping.' } },
      { id: 'requests', name: 'Requests', desc: { en: 'Pending user requests for new locations.', hi: 'Nayi location add karne ki pending requests.' } },
      { id: 'history', name: 'History', desc: { en: 'Audit trail of location updates.', hi: 'Location updates ki audit history.' } }
    ],
    tips: {
      en: [
        'Use Aliases instead of creating duplicate cities with slight spelling variations.'
      ],
      hi: [
        'Ek hi city ki alag spelling ke liye duplicate entry mat banayein — Aliases tab use karein.'
      ]
    },
    relatedIds: ['registration', 'sales_target_locations', 'settings']
  },
  {
    id: 'sales_target_locations',
    categoryId: 'sales',
    path: '/sales_target_locations',
    iconName: 'Target',
    masterAdminOnly: false,
    badge: { en: '4 Tabs', hi: '4 Tabs' },
    title: { en: 'Sales Target & Locations', hi: 'Sales Target & Locations' },
    tagline: {
      en: 'Define sales territory names, map salespeople to assigned areas and plan/track area-wise monthly targets.',
      hi: 'Sales territory names banayein, salesperson ko area assign karein aur area-wise monthly targets track karein.'
    },
    whoUses: {
      en: 'National/Regional Sales Heads, Area Managers and Sales Coordinators.',
      hi: 'Sales Heads, Regional/Area Managers aur Sales Coordinators.'
    },
    prerequisites: {
      en: ['Location Master entries verified.', 'Sales employees active in User Management.'],
      hi: ['Location Master ready hona chahiye.', 'Sales employees CRM mein active hone chahiye.']
    },
    steps: [
      {
        title: { en: 'Standardize territories in Location Name Master', hi: 'Location Name Master set karein' },
        detail: {
          en: 'Create clean sales territory labels representing clusters of districts or states.',
          hi: 'Districts ya states ke clusters ke liye clear territory names banayein.'
        }
      },
      {
        title: { en: 'Map staff in Salesperson Area Mapping', hi: 'Salesperson ko Area assign karein' },
        detail: {
          en: 'Assign one or more locations/areas to each sales executive so ownership stays clear.',
          hi: 'Har sales executive ko unka territory/area map karein.'
        }
      },
      {
        title: { en: 'Set goals in Area Target Planner', hi: 'Area Target Planner mein targets bharein' },
        detail: {
          en: 'Enter monthly/quarterly revenue or unit targets per location and salesperson.',
          hi: 'Har area aur salesperson ke liye monthly ya quarterly targets enter karein.'
        }
      },
      {
        title: { en: 'Track progress on Target Dashboard', hi: 'Target Dashboard monitor karein' },
        detail: {
          en: 'Compare planned targets vs achievements weekly to reallocate focus early.',
          hi: 'Target Dashboard par achieved vs pending target compare karke review karein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Target Dashboard', desc: { en: 'Area and rep-wise target vs achievement charts.', hi: 'Area aur salesperson-wise target vs achievement view.' } },
      { id: 'locations', name: 'Location Name Master', desc: { en: 'Manage sales territory names.', hi: 'Sales territory names manage karein.' } },
      { id: 'assignments', name: 'Salesperson Area Mapping', desc: { en: 'Assign territories to sales team members.', hi: 'Sales team ko areas map karein.' } },
      { id: 'targets', name: 'Area Target Planner', desc: { en: 'Plan periodic targets by area.', hi: 'Area-wise monthly/quarterly targets set karein.' } }
    ],
    tips: {
      en: [
        'Keep area assignments updated whenever a salesperson changes branch or exits.'
      ],
      hi: [
        'Jab bhi kisi salesperson ka territory badle, Area Mapping ko turant update karein.'
      ]
    },
    relatedIds: ['location_master', 'party', 'field_force']
  },

  // ===================== CALL CENTER & TELEPHONY (5) =====================
  {
    id: 'callcenter',
    categoryId: 'callcenter',
    path: '/callcenter',
    iconName: 'PhoneCall',
    masterAdminOnly: false,
    badge: { en: 'Agent Desk', hi: 'Calling Desk' },
    title: { en: 'Telecalling Desk', hi: 'Telecalling Desk' },
    tagline: {
      en: 'Centralized workspace to review call history, recordings, missed calls, callbacks and trigger click-to-dial calls.',
      hi: 'Call history, recordings, missed calls, callbacks aur 1-click dialer ke liye telecalling agent workspace.'
    },
    whoUses: {
      en: 'Telecallers, Inside Sales Agents, Support Executives and Call Center Supervisors.',
      hi: 'Telecallers, Inside Sales Agents, Support Staff aur Call Supervisors.'
    },
    prerequisites: {
      en: ['SIP Endpoint assigned to your user by Call Admin.', 'Headset connected and browser microphone allowed.'],
      hi: ['Call Admin dwara aapko SIP endpoint assigned hona chahiye.', 'Microphone permission Allow aur headset connected ho.']
    },
    steps: [
      {
        title: { en: 'Check calling status', hi: 'Desk aur Softphone ready check karein' },
        detail: {
          en: 'Open Telecalling Desk and ensure the floating Softphone widget shows Registered/Online before dialing.',
          hi: 'Telecalling Desk kholein aur ensure karein ki floating Softphone par Online/Ready status dikh raha hai.'
        }
      },
      {
        title: { en: 'Filter call logs & callbacks', hi: 'Call logs aur Missed calls filter karein' },
        detail: {
          en: 'Review Inbound, Outbound and Missed calls by date, agent or phone number.',
          hi: 'Date, agent ya number se Inbound, Outbound aur Missed calls filter karein.'
        }
      },
      {
        title: { en: 'Click-to-dial & listen to recordings', hi: 'Click-to-dial & Recording sunein' },
        detail: {
          en: 'Click any phone icon to redial instantly, or play/download recorded calls for QA review.',
          hi: 'Kisi bhi number par click karke call lagayein aur QA ke liye call recording play/download karein.'
        }
      }
    ],
    tabs: [
      { id: 'calls', name: 'Call Logs & Recordings', desc: { en: 'Searchable agent call logs with audio playback.', hi: 'Agent call history aur recording playback.' } }
    ],
    tips: {
      en: [
        'Use a wired or stable Bluetooth headset and good internet to avoid voice jitter.'
      ],
      hi: [
        'Saaf awaz ke liye wired headset aur stable internet connection use karein.'
      ]
    },
    relatedIds: ['softphone', 'call_contacts', 'calladmin', 'leads']
  },
  {
    id: 'softphone',
    categoryId: 'callcenter',
    path: '/callcenter',
    iconName: 'Headphones',
    masterAdminOnly: false,
    badge: { en: 'Floating Widget', hi: 'Floating Dialer' },
    title: { en: 'Global Softphone Widget', hi: 'Global Softphone Widget' },
    tagline: {
      en: 'Always-available browser dialer for outbound dialing, incoming ring alerts, hold, mute, transfer, DTMF keypad and auto-recovery.',
      hi: 'Har screen par available browser dialer — outbound dial, incoming ring, hold, mute, transfer, DTMF keypad aur auto-reconnect.'
    },
    whoUses: {
      en: 'All users assigned a calling endpoint/seat.',
      hi: 'Sabhi users jinhe calling seat/endpoint assign kiya gaya hai.'
    },
    prerequisites: {
      en: ['Plivo/SIP endpoint mapped in Call Admin.', 'Browser microphone permission set to Allow.'],
      hi: ['Call Admin mein endpoint mapped ho.', 'Browser microphone permission Allow honi chahiye.']
    },
    steps: [
      {
        title: { en: 'Open the floating phone icon', hi: 'Floating phone button open karein' },
        detail: {
          en: 'Click the phone widget button available inside the CRM workspace to open the dial pad or contact picker.',
          hi: 'CRM ke andar phone widget button click karke dial pad ya contact picker open karein.'
        }
      },
      {
        title: { en: 'Dial or pick a contact', hi: 'Number dial karein ya contact chunein' },
        detail: {
          en: 'Type a number, search from Contact List or click a phone icon directly inside Leads/Party/Orders.',
          hi: 'Number type karein, Contact List se chunein ya Leads/Party/Orders ke phone icon se seedha call karein.'
        }
      },
      {
        title: { en: 'Use live call controls', hi: 'Active call controls use karein' },
        detail: {
          en: 'During a call use Mute, Hold, DTMF Keypad (for IVR numbers) and Call Transfer if consulting another agent.',
          hi: 'Call ke dauran Mute, Hold, DTMF Keypad (IVR ke liye) aur Call Transfer buttons use karein.'
        }
      },
      {
        title: { en: 'Answer incoming calls smoothly', hi: 'Incoming calls receive karein' },
        detail: {
          en: 'Incoming ring alerts pop up automatically with caller details; click Answer or Decline. Connection auto-recovers after brief network drops.',
          hi: 'Incoming ring par caller detail dikhti hai — Answer ya Decline karein. Chhote network drop par widget khud reconnect ho jaata hai.'
        }
      }
    ],
    tabs: [
      { id: 'dialer', name: 'Dialpad & Contacts', desc: { en: 'Quick numeric keypad and integrated contact picker.', hi: 'Number dialpad aur integrated contact search.' } },
      { id: 'active', name: 'Active Call Panel', desc: { en: 'Live timer, Mute, Hold, DTMF and Transfer controls.', hi: 'Call timer, Mute, Hold, DTMF aur Transfer buttons.' } }
    ],
    tips: {
      en: [
        'Do not close the browser tab while on an active call — you can safely switch CRM pages/tabs while talking.',
        'If audio is silent, verify input/output speaker selection in OS sound settings and reload once.'
      ],
      hi: [
        'Active call par browser tab band na karein — aap dusre CRM pages/User Guide mein safely switch kar sakte hain.',
        'Awaz na aaye to mic/speaker setting aur browser microphone permission check karein.'
      ]
    },
    relatedIds: ['callcenter', 'call_contacts', 'calladmin']
  },
  {
    id: 'call_contacts',
    categoryId: 'callcenter',
    path: '/call_contacts',
    iconName: 'BookUser',
    masterAdminOnly: false,
    badge: { en: 'Directory', hi: 'Phonebook' },
    title: { en: 'Contact List', hi: 'Contact List' },
    tagline: {
      en: 'Quick searchable phonebook synced with leads, admin parties and saved numbers for instant calling.',
      hi: 'Leads, parties aur saved phone numbers ki searchable phonebook — 1-click calling ke liye.'
    },
    whoUses: {
      en: 'Telecallers, Reception, Sales Reps and Support Staff.',
      hi: 'Telecallers, Reception, Sales Reps aur Support Staff.'
    },
    prerequisites: {
      en: ['Contact List module access.'],
      hi: ['Contact List module access hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Search by name, company or phone', hi: 'Naam, company ya number se search karein' },
        detail: {
          en: 'Type any partial name or digits to find matching leads, parties or saved contacts instantly.',
          hi: 'Naam ya phone ke kuch digits likhkar turant contact dhoondhein.'
        }
      },
      {
        title: { en: 'Add or update custom contacts', hi: 'Naye contacts add karein' },
        detail: {
          en: 'Save vendor, transport or repeat contacts so the whole team can reach them quickly.',
          hi: 'Transport, vendor ya zaroori contacts save karein taaki team jaldi call kar sake.'
        }
      },
      {
        title: { en: 'Trigger instant Softphone call', hi: '1-click mein Softphone call karein' },
        detail: {
          en: 'Click the Call button next to any contact to dial straight through your Global Softphone.',
          hi: 'Contact ke saamne Call button dabakar seedha Softphone se call lagayein.'
        }
      }
    ],
    tabs: [
      { id: 'contacts', name: 'All Contacts', desc: { en: 'Unified searchable contact directory with click-to-dial.', hi: 'Click-to-dial ke saath searchable contact directory.' } }
    ],
    tips: {
      en: [
        'Use the Softphone Contact Picker to search this directory even without leaving Leads or Orders.'
      ],
      hi: [
        'Leads ya Orders chhode bina bhi aap Softphone ke Contact Picker se yeh list search kar sakte hain.'
      ]
    },
    relatedIds: ['softphone', 'callcenter', 'party']
  },
  {
    id: 'calladmin',
    categoryId: 'callcenter',
    path: '/calladmin',
    iconName: 'Phone',
    masterAdminOnly: false,
    badge: { en: '6 Tabs', hi: '6 Tabs' },
    title: { en: 'Call Admin & SIP', hi: 'Call Admin & SIP' },
    tagline: {
      en: 'Manage calling agents, SIP endpoints, telephony seats, CDR call logs, live call monitoring and inbound routing rules.',
      hi: 'Calling agents, SIP endpoints, telephony seats, CDR call logs, live call monitor aur incoming routing rules.'
    },
    whoUses: {
      en: 'Call Center Admins, IT Admins and Telephony Managers.',
      hi: 'Call Center Admins, IT Admins aur Telephony Managers.'
    },
    prerequisites: {
      en: ['Plivo/SIP credentials active for the tenant.', 'Call Admin & SIP permission.'],
      hi: ['Plivo/SIP credentials active hon.', 'Call Admin & SIP permission honi chahiye.']
    },
    steps: [
      {
        title: { en: 'Create & map SIP Endpoints', hi: 'SIP Endpoints banayein & map karein' },
        detail: {
          en: 'Open SIP Endpoints and Agents & Endpoints to assign unique calling credentials to each agent.',
          hi: 'SIP Endpoints aur Agents & Endpoints mein har agent ko unique calling endpoint map karein.'
        }
      },
      {
        title: { en: 'Manage Telephony & Seats', hi: 'Seats aur numbers verify karein' },
        detail: {
          en: 'Verify active caller IDs, DID numbers and seat limits inside Telephony & Seats.',
          hi: 'Telephony & Seats mein active DID numbers, caller IDs aur available seats check karein.'
        }
      },
      {
        title: { en: 'Configure Routing & Rules', hi: 'Incoming Routing set karein' },
        detail: {
          en: 'Set ring groups, fallback forwarding, IVR menus and business-hour routing inside Routing & Rules.',
          hi: 'Routing & Rules mein incoming ring order, fallback numbers aur office-hour rules set karein.'
        }
      },
      {
        title: { en: 'Monitor live calls & audit CDR logs', hi: 'Live Monitor aur Call Logs dekhein' },
        detail: {
          en: 'Check ongoing calls in Live Monitor and analyze duration, answered/missed status and synced recordings in Call Logs.',
          hi: 'Live Monitor mein chal rahi calls dekhein aur Call Logs mein complete CDR history & recordings check karein.'
        }
      }
    ],
    tabs: [
      { id: 'agents', name: 'Agents & Endpoints', desc: { en: 'Map CRM employees to SIP calling endpoints.', hi: 'CRM employees ko SIP calling endpoints assign karein.' } },
      { id: 'endpoints', name: 'SIP Endpoints', desc: { en: 'Create, toggle and manage SIP usernames/endpoints.', hi: 'SIP usernames/endpoints manage karein.' } },
      { id: 'telephony', name: 'Telephony & Seats', desc: { en: 'Manage virtual numbers, caller IDs and seat capacity.', hi: 'Virtual numbers, caller ID aur seat limits.' } },
      { id: 'calllogs', name: 'Call Logs', desc: { en: 'Complete company CDR history and recording sync.', hi: 'Company ki poori CDR call history aur recordings.' } },
      { id: 'monitor', name: 'Live Monitor', desc: { en: 'Real-time visibility of active calls and agent status.', hi: 'Active calls aur agent online status live dekhein.' } },
      { id: 'settings', name: 'Routing & Rules', desc: { en: 'Inbound call routing, ring strategies and fallback rules.', hi: 'Incoming routing, ring order aur fallback rules.' } }
    ],
    tips: {
      en: [
        'Never assign the same SIP endpoint to two active agents at the same time — calls will collide.'
      ],
      hi: [
        'Ek hi SIP endpoint kabhi do active agents ko ek saath assign na karein warna calls collide hongi.'
      ]
    },
    relatedIds: ['softphone', 'callcenter', 'aicallcenter']
  },
  {
    id: 'aicallcenter',
    categoryId: 'callcenter',
    path: '/aicallcenter',
    iconName: 'Bot',
    masterAdminOnly: false,
    badge: { en: '9 Tabs', hi: '9 Tabs' },
    title: { en: 'AI Voice Call Center', hi: 'AI Voice Call Center' },
    tagline: {
      en: 'Build automated voice AI agents, run outbound calling campaigns, configure inbound AI pickup, monitor live calls and track costs.',
      hi: 'Automated AI voice agents banayein, test call karein, bulk campaigns chalayein, live calls dekhein aur call cost track karein.'
    },
    whoUses: {
      en: 'Call Center Heads, Automation Managers, Growth Teams and Admins.',
      hi: 'Call Center Heads, Automation Managers, Growth Teams aur Admins.'
    },
    prerequisites: {
      en: ['AI Voice telephony & provider API keys configured.', 'Verified voice agent scripts and test numbers ready.'],
      hi: ['Telephony aur AI Voice provider keys setup hon.', 'Test call karne ke liye apna verified mobile number ready rakhein.']
    },
    steps: [
      {
        title: { en: 'Create an AI Agent', hi: 'AI Agent design karein' },
        detail: {
          en: 'Open AI Agents to configure voice tone, language, greeting script, qualification questions and handover rules.',
          hi: 'AI Agents mein voice, language, greeting script, sawaal aur human handover rules set karein.'
        }
      },
      {
        title: { en: 'Verify with Test Call', hi: 'Test Call karke check karein' },
        detail: {
          en: 'Always run a real Test Call to your own phone before launching any customer campaign.',
          hi: 'Customer campaign chalane se pehle apne number par Test Call karke pronunciation aur flow zaroor check karein.'
        }
      },
      {
        title: { en: 'Launch Outbound Campaigns', hi: 'Campaigns chalayein' },
        detail: {
          en: 'Upload/select contact lists inside Campaigns, schedule calling windows and start automated dialing.',
          hi: 'Campaigns mein contact list chunein, calling time set karein aur automated campaign start karein.'
        }
      },
      {
        title: { en: 'Monitor Live Calls, History & Cost', hi: 'Live Calls, History aur Cost track karein' },
        detail: {
          en: 'Track live sessions, read transcripts in Call History, review spend in Usage & Cost and check webhook health in Diagnostics.',
          hi: 'Live Calls dekhein, Call History mein transcripts padhein, Usage & Cost mein billing check karein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Dashboard', desc: { en: 'AI call volumes, pickup rates and outcome charts.', hi: 'AI call volume, pickup rate aur outcome summary.' } },
      { id: 'agents', name: 'AI Agents', desc: { en: 'Create and edit voice scripts, voices and behavior.', hi: 'Voice scripts, language aur agent behavior banayein.' } },
      { id: 'test_call', name: 'Test Call', desc: { en: 'Place a sandbox call to test your AI agent.', hi: 'Apne number par sandbox test call lagayein.' } },
      { id: 'campaigns', name: 'Campaigns', desc: { en: 'Bulk outbound AI calling lists and scheduling.', hi: 'Bulk outbound campaigns aur calling schedule.' } },
      { id: 'settings', name: 'Incoming Settings', desc: { en: 'Route inbound DID calls to AI agents.', hi: 'Incoming numbers ko AI agent se connect karein.' } },
      { id: 'live_calls', name: 'Live Calls', desc: { en: 'Monitor active AI calls in real time.', hi: 'Chal rahi AI calls ko live monitor karein.' } },
      { id: 'call_history', name: 'Call History', desc: { en: 'Transcripts, outcomes and audio recordings.', hi: 'Transcripts, outcomes aur recordings.' } },
      { id: 'usage_cost', name: 'Usage & Cost', desc: { en: 'Minutes consumed and estimated call spend.', hi: 'Minutes usage aur billing cost tracking.' } },
      { id: 'diagnostics', name: 'Settings & Diagnostics', desc: { en: 'Provider health checks and debug logs.', hi: 'API/webhook health checks aur diagnostics.' } }
    ],
    tips: {
      en: [
        'Run Campaigns during daytime business hours only and keep greeting scripts short and polite.'
      ],
      hi: [
        'Campaigns sirf daytime office hours mein chalayein aur greeting script chhoti aur polite rakhein.'
      ]
    },
    relatedIds: ['calladmin', 'aiadmin', 'aiknowledgebase']
  },

  // ===================== AI CHATBOT (3) =====================
  {
    id: 'new_swan_ai',
    categoryId: 'ai',
    path: '/ai',
    iconName: 'Bot',
    masterAdminOnly: false,
    badge: { en: 'Smart Chat', hi: 'AI Assistant' },
    title: { en: 'AI Assistant Chat', hi: 'AI Assistant Chat' },
    tagline: {
      en: 'Conversational AI assistant inside CRM to draft messages, summarize data, query knowledge base and speed up daily tasks.',
      hi: 'CRM ke andar AI chat assistant — emails/WhatsApp draft karne, data summarize karne aur sawalon ke jawab paane ke liye.'
    },
    whoUses: {
      en: 'Employees enabled in AI Chatbot Users by Admin.',
      hi: 'Woh sabhi employees jinhe Admin ne AI Chatbot Users mein allow kiya hai.'
    },
    prerequisites: {
      en: ['User enabled in AI Admin & Models > AI Chatbot Users.', 'At least one AI model provider configured.'],
      hi: ['AI Admin & Models mein aapka account enabled ho.', 'Active AI model configured hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Open AI Assistant Chat', hi: 'AI Assistant Chat open karein' },
        detail: {
          en: 'Select the model available to your account and start a fresh chat conversation.',
          hi: 'Apne allowed AI model ko chunein aur naya chat conversation shuru karein.'
        }
      },
      {
        title: { en: 'Ask clear business prompts', hi: 'Clear prompts likhein' },
        detail: {
          en: 'Ask to draft a follow-up WhatsApp message, explain a company SOP (using RAG) or summarize customer notes.',
          hi: 'Follow-up WhatsApp/Email draft karne, company SOP puchhne ya notes summarize karne ko kahein.'
        }
      },
      {
        title: { en: 'Verify facts before sending', hi: 'Customer ko bhejne se pehle check karein' },
        detail: {
          en: 'Always review AI-generated pricing, commitments or legal lines before sharing externally.',
          hi: 'Pricing, discounts ya commitments customer ko bhejne se pehle hamesha double-check karein.'
        }
      }
    ],
    tabs: [
      { id: 'chat', name: 'Chat Workspace', desc: { en: 'Multi-turn chat with model picker and knowledge grounding.', hi: 'Model picker aur knowledge answers ke saath multi-turn chat.' } }
    ],
    tips: {
      en: [
        'Specify tone and language in your prompt (e.g. "Write a polite Hinglish payment reminder").'
      ],
      hi: [
        'Prompt mein language aur tone batayein (jaise: "Polite Hinglish payment reminder likho").'
      ]
    },
    relatedIds: ['aiadmin', 'aiknowledgebase', 'aicallcenter']
  },
  {
    id: 'aiadmin',
    categoryId: 'ai',
    path: '/aiadmin',
    iconName: 'Sliders',
    masterAdminOnly: false,
    badge: { en: '3 Tabs', hi: '3 Tabs' },
    title: { en: 'AI Admin & Models', hi: 'AI Admin & Models' },
    tagline: {
      en: 'Control which users can access AI chat, monitor token usage & API costs, and configure AI model providers.',
      hi: 'Kaunse employees AI use kar sakte hain, kitna API/token kharcha ho raha hai aur AI models setup karein.'
    },
    whoUses: {
      en: 'Company Admins and IT Leads managing AI budgets.',
      hi: 'Company Admins aur IT Leads jo AI access aur budget control karte hain.'
    },
    prerequisites: {
      en: ['AI Admin & Models permission.', 'Provider API keys (OpenAI/Gemini/etc.).'],
      hi: ['AI Admin & Models permission.', 'AI provider API keys ready hon.']
    },
    steps: [
      {
        title: { en: 'Setup AI providers & models', hi: 'AI Model Setup complete karein' },
        detail: {
          en: 'Add provider API keys and enable approved chat models inside AI Model Setup.',
          hi: 'AI Model Setup mein API keys dal kar allowed models ON karein.'
        }
      },
      {
        title: { en: 'Grant access to employees', hi: 'AI Chatbot Users mein access dein' },
        detail: {
          en: 'Enable specific users and set usage limits in AI Chatbot Users.',
          hi: 'AI Chatbot Users mein selected employees ko access aur usage limits dein.'
        }
      },
      {
        title: { en: 'Audit API Usage & Billing', hi: 'API Usage & Billing check karein' },
        detail: {
          en: 'Review daily/monthly token spend per user and model to prevent budget overruns.',
          hi: 'User-wise aur model-wise token spend track karein taaki bill control mein rahe.'
        }
      }
    ],
    tabs: [
      { id: 'users', name: 'AI Chatbot Users', desc: { en: 'Enable/disable AI chat access per user.', hi: 'User-wise AI chat access ON/OFF karein.' } },
      { id: 'billing', name: 'API Usage & Billing', desc: { en: 'Token counts, usage logs and estimated costs.', hi: 'Token usage logs aur estimated cost reports.' } },
      { id: 'models', name: 'AI Model Setup', desc: { en: 'Configure API keys, default and allowed models.', hi: 'API keys, default aur allowed AI models configure karein.' } }
    ],
    tips: {
      en: [
        'Use lighter/faster models for routine drafting and reserve larger models for complex analysis.'
      ],
      hi: [
        'Roz ke simple drafting kaamon ke liye fast/low-cost model default rakhein.'
      ]
    },
    relatedIds: ['new_swan_ai', 'aiknowledgebase', 'settings']
  },
  {
    id: 'aiknowledgebase',
    categoryId: 'ai',
    path: '/aiknowledgebase',
    iconName: 'BookOpen',
    masterAdminOnly: false,
    badge: { en: 'RAG Store', hi: 'RAG Knowledge' },
    title: { en: 'Knowledge Base (RAG)', hi: 'Knowledge Base (RAG)' },
    tagline: {
      en: 'Upload company brochures, SOPs, product manuals and FAQs so AI Chat and Voice Agents give accurate company-specific answers.',
      hi: 'Company ke brochures, SOPs, manuals aur FAQs upload karein taaki AI sahi aur company-specific jawab de.'
    },
    whoUses: {
      en: 'Admins, Product Managers, HR/SOP Owners and AI Leads.',
      hi: 'Admins, Product Managers, HR/SOP Owners aur AI Leads.'
    },
    prerequisites: {
      en: ['Clean PDF/text SOP documents ready for upload.'],
      hi: ['Updated PDF ya text SOP documents ready hone chahiye.']
    },
    steps: [
      {
        title: { en: 'Prepare updated documents', hi: 'Clean documents ready karein' },
        detail: {
          en: 'Remove outdated price lists or duplicate drafts before uploading to avoid conflicting AI answers.',
          hi: 'Purani price lists ya duplicate files hata dein taaki AI galat jawab na de.'
        }
      },
      {
        title: { en: 'Upload & index into Knowledge Base', hi: 'Upload karke index hone dein' },
        detail: {
          en: 'Add documents and wait for chunking/indexing status to complete.',
          hi: 'Documents upload karein aur processing/indexing complete hone ka wait karein.'
        }
      },
      {
        title: { en: 'Test answers in AI Chat', hi: 'AI Chat mein test karein' },
        detail: {
          en: 'Open AI Assistant Chat and ask 3–5 real customer/employee questions to verify answer accuracy.',
          hi: 'AI Assistant Chat mein 3–5 real sawal puchh kar verify karein ki jawab sahi aa raha hai.'
        }
      }
    ],
    tabs: [
      { id: 'documents', name: 'Document Vault & Index', desc: { en: 'Upload, inspect, update and delete RAG knowledge sources.', hi: 'RAG files upload, update aur delete karne ka panel.' } }
    ],
    tips: {
      en: [
        'Delete old policy versions whenever you upload a revised SOP so AI always cites the latest rules.'
      ],
      hi: [
        'Jab naya policy PDF upload karein to purana version delete karna na bhulein.'
      ]
    },
    relatedIds: ['new_swan_ai', 'aiadmin', 'aicallcenter']
  }
];
