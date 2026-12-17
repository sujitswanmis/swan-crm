import fs from 'fs/promises';
import path from 'path';
import {
  getTodayIstDate,
  getIstDateRange,
  formatIstTime,
  formatIstDateTime,
  rowMatchesWorkspace,
  safeTenantQuery,
  isUuid
} from '@/lib/aiChatContext';
import { createDelegationTask } from '@/app/actions/delegationTask';
import { createTaskPlannerItem } from '@/app/actions/taskPlanner';
import { createComplaintTicketDirect } from '@/app/actions/orderFulfillment';
import { logAuditAction } from '@/app/actions/audit';
import { PRODUCT_GROUPS } from '@/config/productCatalog';
import {
  DEFAULT_DELEGATION_CATEGORY,
  DEFAULT_DELEGATION_PRIORITY,
  getDelegationPriorityFilterValues,
  isUrgentOrCriticalPriority,
  normalizeDelegationPriority
} from '@/config/delegationCategories';

function parseTemplateMeta(rawDesc = '') {
  const match = String(rawDesc || '').match(/<!--__SWAN_SCHEDULE_META__([\s\S]*?)__END_META__-->/);
  if (match) {
    try {
      return JSON.parse(match[1]) || {};
    } catch (_) {}
  }
  return {};
}

function parsePartyMeta(businessNature) {
  if (!businessNature || typeof businessNature !== 'string') return {};
  if (businessNature.startsWith('SWAN_PARTY_META:')) {
    try {
      return JSON.parse(businessNature.slice('SWAN_PARTY_META:'.length)) || {};
    } catch (_) {
      return {};
    }
  }
  return {};
}

const CONFIG_JSON_PATHS = {
  employee_leaves: 'employee_leaves.json',
  end_customers: 'end_customers.json',
  device_health_store: 'device_health_store.json',
  company_holidays: 'company_holidays.json'
};

async function readJsonFallback(configKey, defaultVal) {
  const fileName = CONFIG_JSON_PATHS[configKey];
  if (!fileName) return defaultVal;
  try {
    const targetPath = path.join(/*turbopackIgnore: true*/ process.cwd(), 'src', 'config', fileName);
    const raw = await fs.readFile(/*turbopackIgnore: true*/ targetPath, 'utf-8');
    return JSON.parse(raw);
  } catch (_) {
    return defaultVal;
  }
}

function parseIstDeadline(rawDeadline) {
  const str = String(rawDeadline || '').trim();
  if (!str) {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(tomorrow);
    return new Date(`${ymd}T18:00:00+05:30`).toISOString();
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return new Date(`${str}T18:00:00+05:30`).toISOString();
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(str) && !/(Z|[+-]\d{2}:\d{2})$/i.test(str)) {
    return new Date(`${str.replace(' ', 'T')}+05:30`).toISOString();
  }
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  return null;
}

function normalizeIndianPhone10(rawVal) {
  const digits = String(rawVal || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]\d{9}$/.test(digits)) return digits;
  if (digits.length === 11 && digits.startsWith('0') && /^[6-9]\d{9}$/.test(digits.slice(1))) return digits.slice(1);
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]\d{9}$/.test(digits.slice(2))) return digits.slice(2);
  return null;
}

function extractIndianPhonesFromValue(rawVal) {
  if (!rawVal) return [];
  return Array.from(
    new Set(
      String(rawVal)
        .split(/[,;\/|\n]+/)
        .map((part) => normalizeIndianPhone10(part))
        .filter(Boolean)
    )
  );
}

function extractDirectPhoneFromQuery(rawQuery) {
  const direct = normalizeIndianPhone10(rawQuery);
  if (direct) return direct;
  const match = String(rawQuery || '').match(/(?:\+?91[\s-]*)?0?([6-9](?:[\s-]*\d){9})(?!\d)/);
  if (match && match[1]) {
    const cleaned = match[1].replace(/\D/g, '');
    if (/^[6-9]\d{9}$/.test(cleaned)) return cleaned;
  }
  return null;
}

function cleanCallContactQuery(rawQuery) {
  return String(rawQuery || '')
    .replace(/(?:\b(?:call|dial|phone|ring|connect|karo|karein|kare|krna|karna|lagao|laga|do|dein|now|please|plz|ko|par|pr|pe|se|on|to|number|no|crm|softphone|ji|sir|mam|ma'am)\b)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const READ_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'get_daily_team_activity_summary',
      description: "Get a comprehensive employee-wise daily work summary (who did what, leads created, calls made, stage changes, assignments, notes, follow-ups) for today or any specific date. MUST be called whenever the user asks for 'aaj ka summary', 'daily report', 'kaun kya kam kia', 'employee wise work summary', 'team performance today', or daily activity.",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Date in YYYY-MM-DD format (IST). Defaults to today." },
          scope: { type: 'string', enum: ['me', 'team', 'all'], description: "Admin: 'all', Manager/HOD: 'team', Employee: 'me'." }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_employee_daily_activity',
      description: "Get a comprehensive work breakdown and Lead Details Report for a specific employee on a given date (individual leads updated, company names, contact numbers, stage changes, remarks/notes, calls, follow-ups).",
      parameters: {
        type: 'object',
        properties: {
          emp_name: { type: 'string', description: "Name or email of the employee" },
          date: { type: 'string', description: "Date in YYYY-MM-DD format (IST). Defaults to today." }
        },
        required: ['emp_name']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_leads_summary',
      description: "Get summary of leads grouped by status/stage. Useful for 'how many leads', 'stage count', 'pipeline status'.",
      parameters: {
        type: 'object',
        properties: {
          scope: { type: 'string', enum: ['me', 'team', 'all'], description: "'me', 'team', or 'all'" }
        },
        required: ['scope']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_leads',
      description: "Search leads by company, contact, phone, city/district, or Lead Ref ID. For multiple mobile numbers pass the entire list as one query. Report each number and all matching Lead IDs. An error means the search could not be completed.",
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: "Search term or list of mobile numbers separated by spaces, commas or newlines" },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        },
        required: ['query', 'scope']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_recent_follow_ups',
      description: "Get leads that have a follow-up scheduled for today or are overdue.",
      parameters: {
        type: 'object',
        properties: {
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        },
        required: ['scope']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_leads_by_date',
      description: "Get leads created or followed up on a specific date or date range in IST.",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Start date YYYY-MM-DD" },
          end_date: { type: 'string', description: "Optional end date YYYY-MM-DD" },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        },
        required: ['date', 'scope']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_leads_analytics_and_hourly_report',
      description: "Get Hourly Work Report (hour-by-hour activity 09:00-20:00 IST), date-range or month-on-month lead conversion analytics, drafts/deleted lead counts, and party handoffs.",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Specific date YYYY-MM-DD for hourly report (defaults to today IST)" },
          start_date: { type: 'string', description: "Optional range start YYYY-MM-DD for analytics" },
          end_date: { type: 'string', description: "Optional range end YYYY-MM-DD for analytics" },
          employee_name: { type: 'string', description: "Optional employee name/email filter" },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_client_registrations_summary',
      description: "Get new client registrations count, source breakdown, entry_by employee breakdown, and recent client list for today or a date range.",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Date YYYY-MM-DD (defaults to today IST)" },
          end_date: { type: 'string', description: "Optional end date YYYY-MM-DD" },
          source: { type: 'string', description: "Optional lead source filter" },
          registered_by: { type: 'string', description: "Optional employee name/email" },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_users_summary',
      description: "Get total count of registered users/employees in the workspace, grouped by role and approval status.",
      parameters: { type: 'object', properties: {} }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_users',
      description: "Search an employee or user by name, email, employee ID, mobile, or department.",
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: "Name, email, emp_id, mobile, or department" }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_team_overview',
      description: "Get workspace team structure, department headcounts, active vs inactive staff list, designations, HODs, and reporting managers.",
      parameters: {
        type: 'object',
        properties: {
          department: { type: 'string' },
          status: { type: 'string', enum: ['active', 'all', 'inactive'] },
          search: { type: 'string' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_checklist_summary',
      description: "Get Smart Checklist status: total scheduled, completed, pending, and MISSING/OVERDUE checklists (slot cutoff passed without submission) in IST.",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Date YYYY-MM-DD (defaults to today IST)" },
          filter_type: { type: 'string', enum: ['all', 'missing', 'completed', 'pending'] },
          employee_search: { type: 'string' },
          department: { type: 'string' },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_delegation_tasks_summary',
      description: "Get employee-to-employee Delegation Tasks summary, status & priority breakdown, overdue tracking, and assigned_by_me vs assigned_to_me separation.",
      parameters: {
        type: 'object',
        properties: {
          direction: { type: 'string', enum: ['all', 'assigned_by_me', 'assigned_to_me'] },
          status: { type: 'string', enum: ['all', 'pending', 'in_progress', 'completed', 'overdue', 'urgent', 'reopened', 'submitted'] },
          priority: { type: 'string', enum: ['all', 'P1', 'P2', 'P3', 'P4', 'P5', 'URGENT', 'HIGH', 'MEDIUM', 'LOW'] },
          employee: { type: 'string' },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_task_planner_summary',
      description: "Get personal or team Task Planner items (Day Time-Block, Week Matrix, Eisenhower priority, Planned vs In-Progress vs Completed, carry-forward tasks).",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Planned date YYYY-MM-DD (defaults to today IST)" },
          start_date: { type: 'string' },
          end_date: { type: 'string' },
          status: { type: 'string', enum: ['all', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'CARRY_FORWARD', 'CANCELLED'] },
          employee_name: { type: 'string' },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_recruitment_summary',
      description: "Get full Recruiter & Hiring pipeline across all stages S00 (Requirements Received) through S12 (Employee Working Rating), open positions, and recruiter workload.",
      parameters: {
        type: 'object',
        properties: {
          view: { type: 'string', enum: ['all', 'positions', 'candidates'] },
          stage: { type: 'string', description: "Stage filter e.g. S00..S12 or Joined" },
          search: { type: 'string' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_attendance_summary',
      description: "Get daily live attendance summary: Present, ABSENT employees (not punched in), Late arrivals, Half-Day, On-Leave, and working hours in IST.",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Date YYYY-MM-DD (defaults to today IST)" },
          filter_type: { type: 'string', enum: ['all', 'absent', 'present', 'late', 'half_day'] },
          employee_name: { type: 'string' },
          department: { type: 'string' },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_leaves_and_regularization_summary',
      description: "Get Employee Leave applications, who is on leave today, Missing Punch Regularization requests, HOD pending approvals, and Shift Policies.",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Date YYYY-MM-DD (defaults to today IST)" },
          status: { type: 'string', enum: ['all', 'PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] },
          employee_name: { type: 'string' },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_party_master_summary',
      description: "Get Party Master summary (Distributors, Dealers, Sub-Dealers, stages S00-S08, territory/state breakdown) and optionally End Customer Master records & warranty info.",
      parameters: {
        type: 'object',
        properties: {
          stage: { type: 'string', description: "Stage filter e.g. S00..S08" },
          role_type: { type: 'string', description: "Distributor, Dealer, Sub-Dealer, End Customer" },
          search: { type: 'string', description: "Party name, code, phone, city, or customer name" },
          state_or_city: { type: 'string' },
          include_end_customers: { type: 'boolean', description: "Include End Customer Master stats/search" }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_order_followup_and_pipeline',
      description: "Get Daily Order Desk Calling queue (due vs called today, orders placed), Order-to-Delivery Pipeline (S01 Order Confirmation to S13 Delivered POD, LR/Transporter), Post-Delivery Feedback ratings, and Monthly Health Checks / Dormant Dealers.",
      parameters: {
        type: 'object',
        properties: {
          view: { type: 'string', enum: ['all', 'calling_queue', 'pipeline', 'feedback_health'] },
          date: { type: 'string', description: "Date YYYY-MM-DD (defaults to today IST)" },
          stage: { type: 'string', description: "Order stage filter S01..S13 or DISPATCHED/DELIVERED" },
          search: { type: 'string', description: "Order number, party name, transporter, or LR number" }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_complaints_summary',
      description: "Get Service Complaint Management summary: open vs closed tickets, stages C01-C06, SLA breached tickets, priority & category breakdown, and ticket search.",
      parameters: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['all', 'OPEN', 'ACTION_TAKEN', 'RESOLVED_CLOSED'] },
          stage: { type: 'string', description: "Stage C01..C06" },
          category: { type: 'string' },
          priority: { type: 'string', enum: ['all', 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'] },
          sla_breached_only: { type: 'boolean' },
          search: { type: 'string', description: "Ticket number (CMP-...), customer name, phone, or party" }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_field_force_summary',
      description: "Get Field Force System data: Live GPS locations, travel distance KM, Field Visit Tasks (TSK-/CHK-), Custom Form submissions, and Android App/GPS/Battery Device Health.",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Date YYYY-MM-DD (defaults to today IST)" },
          view: { type: 'string', enum: ['all', 'live_gps', 'tasks', 'device_health', 'forms'] },
          employee_name: { type: 'string' },
          status: { type: 'string' },
          scope: { type: 'string', enum: ['me', 'team', 'all'] }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_call_center_summary',
      description: "Get Telecalling Desk / Plivo CDR call logs (total calls, connected vs missed, talk duration, agent leaderboard) and AI Voice Call Center campaigns & call outcomes.",
      parameters: {
        type: 'object',
        properties: {
          date: { type: 'string', description: "Date YYYY-MM-DD (defaults to today IST)" },
          start_date: { type: 'string' },
          end_date: { type: 'string' },
          agent_search: { type: 'string' },
          include_ai_voice_campaigns: { type: 'boolean' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_sales_targets_and_locations',
      description: "Get Sales Target & Locations (Area Target Planner, salesperson area mapping, target vs achievement) and Location Master (States, Districts, Tehsils, Blocks, Location Requests).",
      parameters: {
        type: 'object',
        properties: {
          period_type: { type: 'string', enum: ['MONTH', 'QUARTER', 'FINANCIAL_YEAR', 'ALL'] },
          period_value: { type: 'string' },
          employee_name: { type: 'string' },
          location_search: { type: 'string' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'get_communication_and_master_ops',
      description: "Get operational data for WhatsApp Official/UnOfficial logs & chats ('whatsapp'), Email/Broadcast campaigns ('email_broadcast'), ERP Quantity Ledger/MRP/Joining ('erp_inventory'), Workflow Builder ('workflows'), Products/Holidays/Branches ('products_holidays_branches'), Live Online User Sessions ('active_sessions'), Lead Integrations ('integrations'), or SaaS Master ('saas_master').",
      parameters: {
        type: 'object',
        properties: {
          domain: {
            type: 'string',
            enum: [
              'whatsapp',
              'email_broadcast',
              'erp_inventory',
              'workflows',
              'products_holidays_branches',
              'active_sessions',
              'integrations',
              'saas_master'
            ]
          },
          date: { type: 'string', description: "Optional date YYYY-MM-DD (IST)" },
          search: { type: 'string', description: "Optional search keyword" }
        },
        required: ['domain']
      }
    }
  }
];

const WRITE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'create_delegation_task_action',
      description: "Create/assign a new employee-to-employee Delegation Task when user explicitly asks to assign/delegate a task. Looks up assignee safely and asks for clarification if ambiguous.",
      parameters: {
        type: 'object',
        properties: {
          assigned_to_query: { type: 'string', description: "Name, email, or employee ID of the person receiving the task" },
          title: { type: 'string', description: "Short clear task title" },
          description: { type: 'string', description: "Detailed task instructions" },
          priority: { type: 'string', enum: ['P1', 'P2', 'P3', 'P4', 'P5', 'LOW', 'MEDIUM', 'HIGH', 'URGENT'] },
          category: { type: 'string', description: "Work category (e.g. Operations & Daily Execution, Billing, Invoicing & Payments, Client Follow-up & Account Mgmt, IT, Software & Systems) or any custom category" },
          deadline_ist: { type: 'string', description: "Optional deadline in YYYY-MM-DD or YYYY-MM-DDTHH:mm (IST)" }
        },
        required: ['assigned_to_query', 'title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_task_planner_action',
      description: "Add a personal task or time-block to the logged-in user's Task Planner when explicitly asked.",
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', description: "Task title" },
          description: { type: 'string' },
          planned_date: { type: 'string', description: "Date in YYYY-MM-DD (IST, defaults to today)" },
          time_slot_start: { type: 'string', description: "Optional start time HH:mm e.g. 10:30" },
          time_slot_end: { type: 'string', description: "Optional end time HH:mm e.g. 11:30" },
          estimated_minutes: { type: 'number' },
          priority: { type: 'string', enum: ['URGENT_IMPORTANT', 'IMPORTANT_NOT_URGENT', 'URGENT_NOT_IMPORTANT', 'NOT_URGENT_NOT_IMPORTANT'] }
        },
        required: ['title']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'add_lead_note_and_followup_action',
      description: "Add a remark/note and/or set follow_up_date on a single matched lead when the user explicitly asks to log a note or schedule a follow-up.",
      parameters: {
        type: 'object',
        properties: {
          lead_query: { type: 'string', description: "Lead Ref ID, phone number, or exact company name" },
          note_text: { type: 'string', description: "Note/remark text to log" },
          follow_up_date: { type: 'string', description: "Optional follow-up date in YYYY-MM-DD (IST)" }
        },
        required: ['lead_query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'create_instant_complaint_action',
      description: "Create a new C01 Service Complaint Ticket (CMP-...) with SLA deadline when user explicitly asks to log/register a complaint.",
      parameters: {
        type: 'object',
        properties: {
          customer_name: { type: 'string', description: "Customer or dealer name" },
          customer_phone: { type: 'string', description: "Contact phone number" },
          party_search: { type: 'string', description: "Optional Party Master dealer/distributor name or code to link" },
          category: {
            type: 'string',
            enum: ['MANUFACTURING_DEFECT', 'TRANSIT_DAMAGE', 'SHORTAGE_PRODUCT_SPAREPART', 'DELIVERY_DELAY', 'BILLING_ISSUES', 'ORDER_RELATED_ISSUES', 'SERVICE_ISSUES', 'WARRANTY_CLAIM']
          },
          priority: { type: 'string', enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] },
          issue_description: { type: 'string', description: "Detailed complaint issue" },
          assigned_department: { type: 'string' }
        },
        required: ['customer_name', 'issue_description']
      }
    }
  }
];

const CALL_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'initiate_crm_softphone_call_action',
      description: "Initiate an outbound phone call on the user's browser CRM Softphone (by 10-digit phone number OR by searching contact/employee/lead/party/dealer/customer name), OR open the CRM Softphone dialer widget on screen. ALWAYS call this tool whenever the user says 'call <number>', '<number> call now', '<name> ko call karo', 'call <name>', 'dial <number/name>', or 'open crm softphone'.",
      parameters: {
        type: 'object',
        properties: {
          target_query: {
            type: 'string',
            description: "Phone number (e.g. '6283362279') OR person/employee/company/lead/dealer/party name (e.g. 'Amandeep', 'Sharma Traders', 'LD-1024'), OR 'open' if user only wants to open the CRM Softphone widget."
          },
          action_mode: {
            type: 'string',
            enum: ['dial', 'open'],
            description: "'dial' (default) immediately places the call on CRM Softphone. Use 'open' ONLY when user asks to open/show CRM Softphone without placing a call."
          }
        },
        required: ['target_query']
      }
    }
  }
];

export function getToolsForContext(ctx) {
  if (!ctx || ctx.isCustomer) return [];
  const tools = [...READ_TOOLS];
  if (ctx.user?.isApproved) {
    tools.push(...CALL_TOOLS);
  }
  if (ctx.user?.isApproved && ctx.user?.rawRoleRow?.can_write !== false) {
    tools.push(...WRITE_TOOLS);
  }
  return tools;
}

// ---------- Helpers ----------
function formatDuration(seconds) {
  const sec = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

async function fetchPaginatedTenantRows(supabase, table, cols, ctx, buildExtra = null, maxPages = 10) {
  let all = [];
  for (let page = 0; page < maxPages; page++) {
    const res = await safeTenantQuery(supabase, table, cols, ctx, (q) => {
      const next = typeof buildExtra === 'function' ? buildExtra(q) : q;
      return next.range(page * 1000, (page + 1) * 1000 - 1);
    });
    if (res.error) return { data: all, error: res.error };
    if (!res.data || res.data.length === 0) break;
    all = all.concat(res.data);
    if (res.data.length < 1000) break;
  }
  return { data: all, error: null };
}

function getScopeLeadFilter(ctx, scope) {
  if (scope === 'all') return null;
  if (scope === 'me') {
    const vals = [ctx.user.userId, ctx.user.name].filter(Boolean);
    return new Set(vals.map(v => String(v).trim().toLowerCase()));
  }
  const vals = [
    ...Array.from(ctx.teamUserIds || []),
    ...Array.from(ctx.teamNames || [])
  ].filter(Boolean);
  return new Set(vals.map(v => String(v).trim().toLowerCase()));
}

function leadMatchesScope(lead, ctx, scope) {
  if (scope === 'all') return true;
  const allowed = getScopeLeadFilter(ctx, scope);
  if (!allowed || allowed.size === 0) return false;
  const assigned = String(lead.assigned_to || '').trim().toLowerCase();
  const entryBy = String(lead.entry_by || '').trim().toLowerCase();
  return (assigned && allowed.has(assigned)) || (entryBy && allowed.has(entryBy));
}

const LEAD_PHONE_FIELDS = [
  'phone', 'business_contact_1', 'business_contact_2', 'business_alt_1', 'business_alt_2',
  'cp1_mobile_1', 'cp1_mobile_2', 'cp1_alt_1', 'cp1_alt_2',
  'cp2_mobile_1', 'cp2_mobile_2', 'cp2_alt_1', 'cp2_alt_2',
  'cp3_mobile_1', 'cp3_mobile_2', 'cp3_alt_1', 'cp3_alt_2'
];

// Keep phone parsing local to lead lookup. Calling has its own intent and normalization.
function leadPhones(text) {
  const tokens = String(text || '').match(/(?<!\d)(?:\+?91[ \t-]*|0)?[6-9](?:[ \t-]*\d){9}(?!\d)/g) || [];
  return tokens.map(normalizeIndianPhone10).filter(Boolean);
}

function maySearchLeads(ctx) {
  return !ctx.isCustomer && ctx.user.isApproved && ctx.user.rawRoleRow?.can_read !== false &&
    ctx.canViewModule('leads') && Boolean(ctx.tenant.dbTenantId);
}

function leadSearchQuery(ctx, columns) {
  return ctx.supabase.from('leads').select(columns)
    .eq('tenant_id', ctx.tenant.dbTenantId)
    .is('registration_deleted_at', null);
}

function visibleSearchLead(row, ctx, scope) {
  // leads.company is the customer. Only our_company describes the CRM workspace.
  return row.tenant_id === ctx.tenant.dbTenantId && row.status !== 'DRAFT' &&
    rowMatchesWorkspace({ tenant_id: row.tenant_id, our_company: row.our_company }, ctx) &&
    leadMatchesScope(row, ctx, scope);
}

function leadDisplayValue(value) {
  return String(value || '').replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi, '').trim();
}

async function lookupLeadPhones(ctx, scope, numbers) {
  const groups = new Map();
  for (const phone of numbers) {
    if (!groups.has(phone)) groups.set(phone, { phone, occurrences: 0, leads: [] });
    groups.get(phone).occurrences++;
  }
  if (groups.size > 30) return { error: 'Ek baar mein 30 tak alag mobile numbers bhejein.' };

  const employees = new Map(ctx.workspaceUsers.map(user => [user.user_id, user.emp_name]));
  const columns = ['lead_ref_id', 'name', 'company', 'cp1_name', 'status', 'assigned_to',
    'entry_by', 'tenant_id', 'our_company', ...LEAD_PHONE_FIELDS].join(',');
  const unique = [...groups.keys()];
  try {
    // Keep PostgREST URLs bounded. Wildcards allow stored spaces/hyphens, then
    // validate complete numbers per field so suffixes and adjacent numbers cannot match.
    for (let start = 0; start < unique.length; start += 8) {
      const batch = unique.slice(start, start + 8);
      const patterns = batch.map(n => `*${n.split('').join('*')}*`).join(',');
      const filter = LEAD_PHONE_FIELDS.map(key => `${key}.like(any).{${patterns}}`).join(',');
      const pageSize = 200;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await leadSearchQuery(ctx, columns).or(filter)
          .order('id').range(offset, offset + pageSize - 1);
        if (error || !Array.isArray(data)) throw new Error('Lead query failed');
        for (const row of data) {
          if (!visibleSearchLead(row, ctx, scope)) continue;
          const matched = new Set(LEAD_PHONE_FIELDS.flatMap(key => leadPhones(row[key])));
          for (const number of batch) {
            if (!matched.has(number)) continue;
            groups.get(number).leads.push({
              lead_ref_id: leadDisplayValue(row.lead_ref_id),
              customer: leadDisplayValue(row.company || row.name || row.cp1_name),
              status: leadDisplayValue(row.status),
              assigned_to: row.assigned_to
                ? leadDisplayValue(employees.get(row.assigned_to) || row.assigned_to) || 'Name unavailable'
                : 'Unassigned'
            });
          }
        }
        if (data.length < pageSize) break;
        if (offset + pageSize >= 1000) return { error: 'Bahut saare matches hain. Kam numbers ke saath search karein.' };
      }
    }
  } catch {
    return { error: 'CRM lookup complete nahi hua. Kripya dobara try karein.' };
  }
  const results = [...groups.values()];
  const leadIds = new Set(results.flatMap(group => group.leads.map(lead => lead.lead_ref_id)).filter(Boolean));
  return { scope_applied: scope, count: leadIds.size, results };
}

// Answer explicit lookup requests directly so the model cannot omit numbers or invent IDs.
export async function getLeadLookupReply(text, ctx) {
  if (!text || /\b(?:call\w*|dial|phone karo|whatsapp|sms|email|complaint|ticket|party|employee|attendance|note|follow[ -]?up|update|edit|assign|delete|add|create|register|send|message|task)\b/i.test(text)) return null;
  const numbers = leadPhones(text);
  if (!numbers.length || /\d{13,}/.test(text)) return null;
  if (!/\b(?:leads?|leadids?|data|records?|exists?|kiska|kiski|search|lookup)\b/i.test(text) &&
      !/^[\d\s+,;|/-]+$/.test(text)) return null;
  if (!maySearchLeads(ctx)) return 'Aapke paas is workspace mein Lead Data dekhne ka access nahi hai.';

  const requested = /\bteam\b/i.test(text) ? 'team'
    : /\b(?:my|mere|meri|mera)\b/i.test(text) ? 'me' : ctx.maxScope;
  const result = await lookupLeadPhones(ctx, ctx.resolveEffectiveScope(requested), numbers);
  if (result.error) return result.error;

  const found = result.results.filter(group => group.leads.length).length;
  const total = result.results.length;
  const duplicates = numbers.length - total;
  const lines = [
    `**${found}/${total} unique numbers mile** · ${result.count} Lead IDs · ${total - found} nahi mile · ${duplicates} duplicate`,
    '',
    '| Mobile | Lead ID | Customer | Stage | Assigned to |',
    '| --- | --- | --- | --- | --- |'
  ];
  const cell = value => (value || '—').replace(/[\r\n]+/g, ' ').replace(/[\\|`*_[\]<>]/g, '\\$&');
  for (const { phone, occurrences, leads } of result.results) {
    const label = occurrences > 1 ? `${phone} (×${occurrences})` : phone;
    if (!leads.length) lines.push(`| ${label} | No match in scope | — | — | — |`);
    for (const lead of leads) {
      lines.push(`| ${label} | ${cell(lead.lead_ref_id)} | ${cell(lead.customer)} | ${cell(lead.status)} | ${cell(lead.assigned_to)} |`);
    }
  }
  return lines.join('\n');
}

// ---------- Tool Executor ----------
export async function executeAiChatTool(toolName, rawArgs, ctx) {
  if (!ctx || ctx.isCustomer) {
    return JSON.stringify({ error: 'CRM tools are restricted for customer accounts.' });
  }

  let args = {};
  try {
    if (typeof rawArgs === 'string') {
      args = rawArgs.trim() ? JSON.parse(rawArgs) : {};
    } else if (rawArgs && typeof rawArgs === 'object') {
      args = rawArgs;
    }
  } catch (_) {
    args = {};
  }

  const supabase = ctx.supabase;
  const scope = ctx.resolveEffectiveScope(args.scope);

  try {
    // 1. Daily Team Activity Summary
    if (toolName === 'get_daily_team_activity_summary') {
      const { targetDate, startUtc, endUtc } = getIstDateRange(args.date);

      const [auditRes, notesRes, createdLeadsRes] = await Promise.all([
        fetchPaginatedTenantRows(
          supabase,
          'audit_logs',
          'id, emp_name, email, user_id, action, target, created_at',
          ctx,
          (q) => q.gte('created_at', startUtc).lte('created_at', endUtc),
          15
        ),
        fetchPaginatedTenantRows(
          supabase,
          'lead_notes',
          'id, lead_id, note_text, created_by, created_at',
          ctx,
          (q) => q.gte('created_at', startUtc).lte('created_at', endUtc),
          10
        ),
        fetchPaginatedTenantRows(
          supabase,
          'leads',
          'id, lead_ref_id, company, name, status, source, entry_by, assigned_to, lead_date, created_at, tenant_id, our_company, registration_deleted_at',
          ctx,
          (q) => q.or(`and(created_at.gte.${startUtc},created_at.lte.${endUtc}),lead_date.eq.${targetDate}`),
          5
        )
      ]);

      const scopedAudit = (auditRes.data || []).filter(log =>
        ctx.matchesScopedIdentity(log, scope, { userIds: ['user_id'], emails: ['email'], names: ['emp_name'] })
      );
      const scopedNotes = (notesRes.data || []).filter(note =>
        ctx.matchesScopedIdentity(note, scope, { userIds: [], emails: ['created_by'], names: ['created_by'] })
      );
      const scopedCreatedLeads = (createdLeadsRes.data || []).filter(
        l => !l.registration_deleted_at && l.status !== 'DRAFT' && leadMatchesScope(l, ctx, scope)
      );

      // Build user lookup map for resolving user_id/email -> employee name
      const userNameMap = new Map();
      (ctx.workspaceUsers || []).forEach(u => {
        const displayName = u.emp_name || u.email || 'Employee';
        if (u.user_id) userNameMap.set(String(u.user_id).toLowerCase(), displayName);
        if (u.email) userNameMap.set(String(u.email).trim().toLowerCase(), displayName);
        if (u.emp_name) userNameMap.set(String(u.emp_name).trim().toLowerCase(), displayName);
      });

      const resolveEmpLabel = (rawVal) => {
        const clean = String(rawVal || '').trim();
        if (!clean) return 'System / Direct';
        return userNameMap.get(clean.toLowerCase()) || clean;
      };

      const employees = {};
      const ensureEmp = (name) => {
        if (!employees[name]) {
          employees[name] = {
            emp_name: name,
            total_actions: 0,
            leads_created_count: 0,
            direct_leads_registered_count: 0,
            leads_created_sample: [],
            stage_changes_count: 0,
            stage_breakdown: {},
            leads_assigned_count: 0,
            follow_ups_set_count: 0,
            notes_count: 0
          };
        }
        return employees[name];
      };

      const companyStageBreakdown = {};
      scopedAudit.forEach(log => {
        const emp = log.emp_name || log.email || 'System User';
        const rec = ensureEmp(emp);
        rec.total_actions++;

        if (log.action === 'Create Lead') {
          rec.leads_created_count++;
          if (rec.leads_created_sample.length < 5) {
            rec.leads_created_sample.push(String(log.target || '').replace(/^Created New Lead:\s*/i, ''));
          }
        } else if (log.action === 'Stage Changed') {
          rec.stage_changes_count++;
          const match = String(log.target || '').match(/to\s+"([^"]+)"/i);
          const stageName = match ? (match[1].split('>').pop() || match[1]) : 'Updated';
          rec.stage_breakdown[stageName] = (rec.stage_breakdown[stageName] || 0) + 1;
          companyStageBreakdown[stageName] = (companyStageBreakdown[stageName] || 0) + 1;
        } else if (log.action === 'Assign Lead') {
          rec.leads_assigned_count++;
        } else if (log.action === 'Set Follow-up' || String(log.target || '').toLowerCase().includes('follow-up')) {
          rec.follow_ups_set_count++;
        }
      });

      scopedCreatedLeads.forEach(l => {
        const ownerName = resolveEmpLabel(l.entry_by || l.assigned_to);
        const rec = ensureEmp(ownerName);
        rec.direct_leads_registered_count++;
        if (rec.leads_created_sample.length < 5) {
          rec.leads_created_sample.push(l.company || l.name || l.lead_ref_id || 'Lead');
        }
      });

      // Ensure leads_created_count reflects at least direct leads registered if audit log missed any import
      Object.values(employees).forEach(rec => {
        if (rec.direct_leads_registered_count > rec.leads_created_count) {
          rec.leads_created_count = rec.direct_leads_registered_count;
        }
      });

      scopedNotes.forEach(note => {
        const author = note.created_by || 'Unknown';
        let matchedKey = Object.keys(employees).find(
          e => e.toLowerCase().includes(author.toLowerCase()) || author.toLowerCase().includes(e.toLowerCase())
        );
        if (!matchedKey && (scope !== 'me' || author.toLowerCase().includes(ctx.user.name.toLowerCase()))) {
          matchedKey = author;
          ensureEmp(matchedKey);
        }
        if (matchedKey && employees[matchedKey]) {
          employees[matchedKey].notes_count++;
        }
      });

      const employeeList = Object.values(employees).sort(
        (a, b) => (b.total_actions + b.notes_count + b.direct_leads_registered_count) - (a.total_actions + a.notes_count + a.direct_leads_registered_count)
      );

      return JSON.stringify({
        date: targetDate,
        scope_applied: scope,
        total_team_actions: scopedAudit.length,
        total_leads_created_on_date: scopedCreatedLeads.length,
        total_notes_written: scopedNotes.length,
        active_employees_count: employeeList.length,
        company_stage_breakdown: companyStageBreakdown,
        employee_stage_breakdown: employeeList
          .filter(e => e.stage_changes_count > 0)
          .map(e => ({ employee_name: e.emp_name, total_stage_changes: e.stage_changes_count, stage_breakdown: e.stage_breakdown })),
        employees_summary: employeeList
      });
    }

    // 2. Employee Daily Activity
    if (toolName === 'get_employee_daily_activity') {
      const { targetDate, startUtc, endUtc } = getIstDateRange(args.date);
      let empSearch = String(args.emp_name || '').trim();

      if (ctx.maxScope === 'me') {
        empSearch = ctx.user.name || ctx.user.email;
      } else if (ctx.maxScope === 'team') {
        const lower = empSearch.toLowerCase();
        const isTeamMatch = Array.from(ctx.teamNames).some(n => n.includes(lower) || lower.includes(n)) ||
          Array.from(ctx.teamEmails).some(e => e.includes(lower));
        if (!isTeamMatch) {
          return JSON.stringify({ error: `Access denied: ${empSearch} is not in your reporting team.` });
        }
      }

      const [logsRes, notesRes] = await Promise.all([
        safeTenantQuery(
          supabase,
          'audit_logs',
          'id, emp_name, email, action, target, created_at',
          ctx,
          (q) => q.gte('created_at', startUtc).lte('created_at', endUtc)
            .or(`emp_name.ilike.%${empSearch}%,email.ilike.%${empSearch}%`)
            .order('created_at', { ascending: false })
        ),
        safeTenantQuery(
          supabase,
          'lead_notes',
          'id, lead_id, note_text, created_by, created_at',
          ctx,
          (q) => q.gte('created_at', startUtc).lte('created_at', endUtc)
            .ilike('created_by', `%${empSearch}%`)
            .order('created_at', { ascending: false })
        )
      ]);

      const logsList = logsRes.data || [];
      const notesList = notesRes.data || [];
      if (logsList.length === 0 && notesList.length === 0) {
        return JSON.stringify({ employee: empSearch, date: targetDate, summary: `No activity recorded for ${empSearch} on ${targetDate}.` });
      }

      const actionCounts = {};
      const stageBreakdown = {};
      const stageUpdateLogs = [];
      const leadsCreated = [];
      const leadsAssigned = [];
      const followUpsSet = [];
      let breakCount = 0;

      logsList.forEach(log => {
        actionCounts[log.action] = (actionCounts[log.action] || 0) + 1;
        const timeIst = formatIstTime(log.created_at);
        if (log.action === 'Create Lead') {
          leadsCreated.push({ name: String(log.target || '').replace(/^Created New Lead:\s*/i, ''), time: timeIst });
        } else if (log.action === 'Stage Changed') {
          const nameMatch = String(log.target || '').match(/lead\s+"([^"]+)"/i);
          const stageMatch = String(log.target || '').match(/to\s+"([^"]+)"/i);
          const leadName = nameMatch ? nameMatch[1] : 'Unknown Lead';
          const stageName = stageMatch ? (stageMatch[1].split('>').pop() || stageMatch[1]) : 'Updated';
          stageBreakdown[stageName] = (stageBreakdown[stageName] || 0) + 1;
          stageUpdateLogs.push({ company: leadName, stage: stageName, time: timeIst, detail: log.target });
        } else if (log.action === 'Assign Lead') {
          leadsAssigned.push({ detail: log.target, time: timeIst });
        } else if (log.action === 'Set Follow-up') {
          followUpsSet.push({ detail: log.target, time: timeIst });
        } else if (String(log.action || '').includes('Break')) {
          breakCount++;
        }
      });

      const noteLeadIds = Array.from(new Set(notesList.map(n => n.lead_id).filter(Boolean)));
      let leadsData = [];
      if (noteLeadIds.length > 0) {
        const lRes = await safeTenantQuery(
          supabase,
          'leads',
          'id, lead_ref_id, company, name, phone, status, city_name, district_name, tenant_id, our_company',
          ctx,
          (q) => q.in('id', noteLeadIds.slice(0, 80))
        );
        leadsData = lRes.data || [];
      }

      const latestNoteByLead = new Map();
      notesList.forEach(n => {
        if (n.lead_id && !latestNoteByLead.has(n.lead_id)) {
          latestNoteByLead.set(n.lead_id, { note: n.note_text, time: formatIstTime(n.created_at) });
        }
      });

      const detailedLeadsWorkedOn = leadsData.map(l => {
        const noteInfo = latestNoteByLead.get(l.id);
        const cleanStage = (l.status || '').split('>').pop() || l.status || 'Updated';
        return {
          lead_ref_id: l.lead_ref_id || 'N/A',
          company: l.company || l.name || 'Individual',
          contact_person: l.name || 'N/A',
          phone: l.phone || 'N/A',
          city: l.city_name || l.district_name || 'N/A',
          current_stage: cleanStage,
          latest_note: noteInfo?.note || 'Updated',
          note_time: noteInfo?.time || ''
        };
      });

      return JSON.stringify({
        employee: empSearch,
        date: targetDate,
        activity_overview: {
          total_actions: logsList.length,
          stage_changes_count: stageUpdateLogs.length,
          notes_written_count: notesList.length,
          leads_created_count: leadsCreated.length,
          leads_assigned_count: leadsAssigned.length,
          follow_ups_count: followUpsSet.length,
          breaks_count: breakCount,
          unique_leads_updated: detailedLeadsWorkedOn.length
        },
        action_type_breakdown: actionCounts,
        stage_breakdown: stageBreakdown,
        stage_breakdown_table: Object.entries(stageBreakdown).map(([stage, count]) => ({ stage, count })).sort((a, b) => b.count - a.count),
        leads_worked_on_details: detailedLeadsWorkedOn.slice(0, 50),
        sample_recent_updates: stageUpdateLogs.slice(0, 25)
      });
    }

    // 3. Leads Summary
    if (toolName === 'get_leads_summary' || toolName === 'get_my_leads_summary') {
      const { data: allLeads } = await fetchPaginatedTenantRows(
        supabase,
        'leads',
        'status, assigned_to, entry_by, tenant_id, our_company, registration_deleted_at',
        ctx,
        null,
        15
      );
      const scopedLeads = (allLeads || []).filter(l => !l.registration_deleted_at && l.status !== 'DRAFT' && leadMatchesScope(l, ctx, scope));
      const summary = scopedLeads.reduce((acc, l) => {
        const st = l.status || 'New';
        acc[st] = (acc[st] || 0) + 1;
        return acc;
      }, {});
      return JSON.stringify({ total: scopedLeads.length, summary, scope_applied: scope });
    }

    // 4. Search Leads
    if (toolName === 'search_leads' || toolName === 'search_my_leads') {
      const q = String(args.query || '').trim();
      if (!maySearchLeads(ctx)) return JSON.stringify({ error: 'Lead search access denied.' });
      if (!q) return JSON.stringify({ error: 'Please provide a search term.' });
      const numbers = leadPhones(q);
      if (numbers.length && !isUuid(q)) {
        return JSON.stringify(await lookupLeadPhones(ctx, scope, numbers));
      }

      const selectCols = 'lead_ref_id, name, company, phone, business_contact_1, business_contact_2, business_alt_1, cp1_name, cp1_mobile_2, cp2_name, cp2_mobile_1, city_name, district_name, state_name, status, assigned_to, entry_by, follow_up_date, requirement, tenant_id, our_company';
      let query = leadSearchQuery(ctx, selectCols);
      if (isUuid(q)) query = query.eq('id', q);
      else if (/^\d{13,15}$/.test(q)) query = query.eq('lead_ref_id', q);
      else {
        const term = q.replace(/[,()"\\%*]/g, ' ').trim();
        if (!term) return JSON.stringify({ error: 'Please provide a search term.' });
        const fields = ['name', 'company', 'lead_ref_id', 'cp1_name', 'cp2_name', 'city_name', 'district_name', ...LEAD_PHONE_FIELDS];
        query = query.or(fields.map(key => `${key}.ilike.%${term}%`).join(',')).limit(25);
      }
      const { data, error } = await query;
      if (error || !data) return JSON.stringify({ error: 'CRM lead search failed. Please retry.' });
      const rows = data.filter(row => visibleSearchLead(row, ctx, scope)).slice(0, 15);

      return JSON.stringify({
        scope_applied: scope,
        count: rows.length,
        results: rows.map(({ tenant_id, our_company, ...rest }) => rest)
      });
    }

    // 5. Recent Follow-ups
    if (toolName === 'get_recent_follow_ups') {
      const todayIst = getTodayIstDate();
      const res = await safeTenantQuery(
        supabase,
        'leads',
        'lead_ref_id, name, company, phone, status, assigned_to, entry_by, follow_up_date, tenant_id, our_company',
        ctx,
        (q) => q.lte('follow_up_date', todayIst).neq('status', 'Converted').order('follow_up_date', { ascending: true }).limit(100)
      );
      const filtered = (res.data || []).filter(l => leadMatchesScope(l, ctx, scope)).slice(0, 25);
      return JSON.stringify({
        today_ist: todayIst,
        scope_applied: scope,
        count: filtered.length,
        follow_ups: filtered.map(({ tenant_id, our_company, ...rest }) => rest)
      });
    }

    // 6. Leads by Date / Date Range
    if (toolName === 'get_leads_by_date') {
      const { targetDate, endDate, startUtc, endUtc } = getIstDateRange(args.date, args.end_date);
      const res = await safeTenantQuery(
        supabase,
        'leads',
        'lead_ref_id, name, company, phone, status, assigned_to, entry_by, follow_up_date, created_at, tenant_id, our_company',
        ctx,
        (q) => q.or(`and(created_at.gte.${startUtc},created_at.lte.${endUtc}),and(follow_up_date.gte.${targetDate},follow_up_date.lte.${endDate})`)
          .order('created_at', { ascending: false })
          .limit(200)
      );
      const filtered = (res.data || []).filter(l => leadMatchesScope(l, ctx, scope));
      return JSON.stringify({
        start_date: targetDate,
        end_date: endDate,
        scope_applied: scope,
        total_matching: filtered.length,
        leads: filtered.slice(0, 30).map(({ tenant_id, our_company, ...rest }) => rest)
      });
    }

    // 7. Leads Analytics & Hourly Work Report
    if (toolName === 'get_leads_analytics_and_hourly_report') {
      const { targetDate, startUtc, endUtc } = getIstDateRange(args.date);
      const range = args.start_date
        ? getIstDateRange(args.start_date, args.end_date || getTodayIstDate())
        : getIstDateRange(
            new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() - 30 * 86400000)),
            getTodayIstDate()
          );

      const [auditRes, notesRes, leadsRes, handoffsRes] = await Promise.all([
        safeTenantQuery(supabase, 'audit_logs', 'emp_name, email, user_id, action, target, created_at', ctx, (q) =>
          q.gte('created_at', startUtc).lte('created_at', endUtc).limit(3000)
        ),
        safeTenantQuery(supabase, 'lead_notes', 'created_by, created_at', ctx, (q) =>
          q.gte('created_at', startUtc).lte('created_at', endUtc).limit(2000)
        ),
        fetchPaginatedTenantRows(
          supabase,
          'leads',
          'status, source, assigned_to, entry_by, created_at, registration_deleted_at, tenant_id, our_company',
          ctx,
          (q) => q.gte('created_at', range.startUtc).lte('created_at', range.endUtc),
          5
        ),
        safeTenantQuery(supabase, 'lead_party_handoffs', 'handoff_status, created_at, tenant_id', ctx, (q) =>
          q.gte('created_at', range.startUtc).lte('created_at', range.endUtc).limit(500)
        )
      ]);

      const empFilter = String(args.employee_name || '').trim().toLowerCase();
      const hourlyMap = {};
      for (let h = 9; h <= 20; h++) {
        hourlyMap[`${String(h).padStart(2, '0')}:00`] = { actions: 0, notes: 0, stage_changes: 0 };
      }

      const processHour = (iso, field) => {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return;
        const istHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(d));
        const key = `${String(istHour).padStart(2, '0')}:00`;
        if (!hourlyMap[key]) hourlyMap[key] = { actions: 0, notes: 0, stage_changes: 0 };
        hourlyMap[key][field]++;
      };

      (auditRes.data || []).forEach(log => {
        if (!ctx.matchesScopedIdentity(log, scope, { userIds: ['user_id'], emails: ['email'], names: ['emp_name'] })) return;
        if (empFilter && !`${log.emp_name || ''} ${log.email || ''}`.toLowerCase().includes(empFilter)) return;
        processHour(log.created_at, 'actions');
        if (log.action === 'Stage Changed') processHour(log.created_at, 'stage_changes');
      });

      (notesRes.data || []).forEach(n => {
        if (!ctx.matchesScopedIdentity(n, scope, { userIds: [], emails: ['created_by'], names: ['created_by'] })) return;
        if (empFilter && !String(n.created_by || '').toLowerCase().includes(empFilter)) return;
        processHour(n.created_at, 'notes');
      });

      const scopedLeads = (leadsRes.data || []).filter(l => leadMatchesScope(l, ctx, scope));
      const draftsCount = scopedLeads.filter(l => l.status === 'DRAFT').length;
      const deletedCount = scopedLeads.filter(l => Boolean(l.registration_deleted_at)).length;
      const activeLeads = scopedLeads.filter(l => !l.registration_deleted_at && l.status !== 'DRAFT');
      const convertedCount = activeLeads.filter(l => /converted|transfer to party|08 - transfer|order received/i.test(l.status || '')).length;
      const stageBreakdown = {};
      const sourceBreakdown = {};
      activeLeads.forEach(l => {
        const st = l.status || 'New';
        const src = l.source || 'Direct';
        stageBreakdown[st] = (stageBreakdown[st] || 0) + 1;
        sourceBreakdown[src] = (sourceBreakdown[src] || 0) + 1;
      });

      return JSON.stringify({
        hourly_work_date_ist: targetDate,
        hourly_breakdown_ist: hourlyMap,
        analytics_period: { start_date: range.targetDate, end_date: range.endDate },
        scope_applied: scope,
        metrics: {
          total_active_leads_created: activeLeads.length,
          converted_or_party_handoff_count: convertedCount,
          conversion_rate: activeLeads.length > 0 ? `${Math.round((convertedCount / activeLeads.length) * 100)}%` : '0%',
          draft_leads_count: draftsCount,
          deleted_leads_count: deletedCount,
          party_handoffs_count: (handoffsRes.data || []).length
        },
        stage_breakdown: stageBreakdown,
        source_breakdown: sourceBreakdown
      });
    }

    // 8. Client Registrations Summary
    if (toolName === 'get_client_registrations_summary') {
      const { targetDate, endDate, startUtc, endUtc } = getIstDateRange(args.date, args.end_date);
      const res = await safeTenantQuery(
        supabase,
        'leads',
        'lead_ref_id, name, company, phone, business_contact_1, city_name, district_name, state_name, source, source_name, entry_by, assigned_to, status, requirement, investment, created_at, lead_date, tenant_id, our_company',
        ctx,
        (q) => q.or(`and(created_at.gte.${startUtc},created_at.lte.${endUtc}),and(lead_date.gte.${targetDate},lead_date.lte.${endDate})`)
          .order('created_at', { ascending: false })
          .limit(500)
      );

      let allLeads = (res.data || []).filter(l => leadMatchesScope(l, ctx, scope));
      if (args.source) {
        allLeads = allLeads.filter(l => (l.source || '').toLowerCase().includes(args.source.toLowerCase()));
      }
      if (args.registered_by) {
        allLeads = allLeads.filter(l => (l.entry_by || '').toLowerCase().includes(args.registered_by.toLowerCase()));
      }

      const sourceBreakdown = {};
      const registeredByBreakdown = {};
      const statusBreakdown = {};
      allLeads.forEach(l => {
        const src = l.source || 'Direct/Unknown';
        sourceBreakdown[src] = (sourceBreakdown[src] || 0) + 1;
        const by = l.entry_by || 'System';
        registeredByBreakdown[by] = (registeredByBreakdown[by] || 0) + 1;
        const st = l.status || 'New';
        statusBreakdown[st] = (statusBreakdown[st] || 0) + 1;
      });

      return JSON.stringify({
        start_date: targetDate,
        end_date: endDate,
        scope_applied: scope,
        total_registered: allLeads.length,
        source_breakdown: sourceBreakdown,
        registered_by_breakdown: registeredByBreakdown,
        status_breakdown: statusBreakdown,
        recent_registrations: allLeads.slice(0, 25).map(l => ({
          lead_ref_id: l.lead_ref_id,
          company: l.company || l.name || 'Individual',
          contact_person: l.name || 'N/A',
          phone: l.phone || l.business_contact_1 || 'N/A',
          city: l.city_name || l.district_name || 'N/A',
          source: l.source || 'N/A',
          registered_by: l.entry_by || 'Unknown',
          status: l.status,
          registered_time: formatIstTime(l.created_at)
        }))
      });
    }

    // 9. Users Summary
    if (toolName === 'get_users_summary') {
      const users = ctx.workspaceUsers || [];
      const summary = users.reduce((acc, u) => {
        const key = `${u.role} (${u.is_approved ? 'Approved' : 'Pending'})`;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {});
      return JSON.stringify({ workspace: ctx.tenant.tenantCode, total_users: users.length, breakdown: summary });
    }

    // 10. Search Users
    if (toolName === 'search_users') {
      const q = String(args.query || '').trim().toLowerCase();
      const results = (ctx.workspaceUsers || [])
        .filter(u =>
          String(u.emp_name || '').toLowerCase().includes(q) ||
          String(u.email || '').toLowerCase().includes(q) ||
          String(u.emp_id || '').toLowerCase().includes(q) ||
          String(u.emp_mobile || '').includes(q) ||
          String(u.emp_department || '').toLowerCase().includes(q) ||
          String(u.emp_designation || '').toLowerCase().includes(q)
        )
        .slice(0, 15)
        .map(u => ({
          emp_id: u.emp_id || '',
          emp_name: u.emp_name || '',
          email: u.email,
          role: u.role,
          department: u.emp_department || 'General',
          designation: u.emp_designation || '',
          mobile: u.emp_mobile || '',
          is_approved: u.is_approved
        }));
      return JSON.stringify({ count: results.length, results });
    }

    // 11. Team Overview
    if (toolName === 'get_team_overview') {
      const deptFilter = String(args.department || '').trim().toLowerCase();
      const search = String(args.search || '').trim().toLowerCase();
      const statusFilter = String(args.status || 'active').toLowerCase();

      const enriched = (ctx.workspaceUsers || []).map(u => {
        const mod = u.module_access || {};
        const empStatus = u.emp_status || mod.emp_status || (u.is_approved ? 'Active' : 'Pending');
        const isActive = !['inactive', 'in_active', 'terminated', 'resigned', 'trash', 'deleted', 'suspended'].includes(String(empStatus).toLowerCase());
        return {
          emp_id: u.emp_id || '',
          emp_name: u.emp_name || u.email?.split('@')[0],
          email: u.email,
          role: u.role,
          department: u.emp_department || 'General',
          designation: u.emp_designation || 'Staff',
          mobile: u.emp_mobile || '',
          status: empStatus,
          is_active: isActive,
          primary_reporting: mod.primary_reporting_person || '',
          secondary_reporting: mod.secondary_reporting_person || '',
          hod: mod.hod_person || ''
        };
      });

      let filtered = enriched;
      if (statusFilter === 'active') filtered = filtered.filter(u => u.is_active);
      else if (statusFilter === 'inactive') filtered = filtered.filter(u => !u.is_active);
      if (deptFilter) filtered = filtered.filter(u => u.department.toLowerCase().includes(deptFilter));
      if (search) {
        filtered = filtered.filter(u =>
          u.emp_name.toLowerCase().includes(search) ||
          u.email.toLowerCase().includes(search) ||
          u.emp_id.toLowerCase().includes(search) ||
          u.designation.toLowerCase().includes(search) ||
          u.department.toLowerCase().includes(search) ||
          u.mobile.includes(search)
        );
      }

      const departmentBreakdown = {};
      enriched.filter(u => u.is_active).forEach(u => {
        departmentBreakdown[u.department] = (departmentBreakdown[u.department] || 0) + 1;
      });

      return JSON.stringify({
        workspace: ctx.tenant.tenantCode,
        total_users_registered: enriched.length,
        active_employees_count: enriched.filter(u => u.is_active).length,
        inactive_count: enriched.filter(u => !u.is_active).length,
        department_headcounts: departmentBreakdown,
        filtered_count: filtered.length,
        employees: filtered.slice(0, 45)
      });
    }

    // 12. Checklist Summary
    if (toolName === 'get_checklist_summary') {
      const { targetDate } = getIstDateRange(args.date);
      const nowIst = new Date(Date.now() + 5.5 * 3600000);
      const currentTimeMinutes = nowIst.getUTCHours() * 60 + nowIst.getUTCMinutes();
      const isEvaluatingToday = targetDate === getTodayIstDate();

      const [tmplRes, subRes] = await Promise.all([
        safeTenantQuery(supabase, 'checklist_templates', '*', ctx, (q) => q.eq('is_active', true)),
        safeTenantQuery(supabase, 'checklist_submissions', '*', ctx, (q) => q.like('period_key', `${targetDate}%`))
      ]);

      const activeEmployees = (ctx.activeWorkspaceEmployees || []).map(u => ({
        name: u.emp_name || u.email.split('@')[0],
        email: (u.email || '').trim().toLowerCase(),
        emp_code: u.emp_id || '',
        department: u.emp_department || 'General'
      }));

      const subMap = new Map();
      (subRes.data || []).forEach(s => {
        const email = (s.employee_email || '').toLowerCase();
        subMap.set(`${s.template_id}_${email}_${s.period_key}`, s);
        const sMatch = (s.period_key || '').match(/_S\d+$/);
        if (sMatch) {
          subMap.set(`${s.template_id}_${email}_${sMatch[0].replace('_', '')}`, s);
        }
      });

      const targetDateObj = new Date(`${targetDate}T12:00:00+05:30`);
      const dayName = targetDateObj.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Asia/Kolkata' });
      const isSunday = dayName === 'Sunday';
      const empFilter = String(args.employee_search || '').trim().toLowerCase();
      const deptFilter = String(args.department || '').trim().toLowerCase();

      const scheduled = [];
      const completed = [];
      const missing = [];
      const pending = [];
      const deptStats = {};
      const empStats = {};

      (tmplRes.data || []).forEach(tmpl => {
        const freq = (tmpl.frequency || 'DAILY').toUpperCase();
        let isScheduledToday = false;
        if (freq === 'DAILY') {
          isScheduledToday = !(isSunday && tmpl.include_sundays === false);
        } else if (freq === 'WEEKLY') {
          const daysOfWeek = Array.isArray(tmpl.days_of_week) ? tmpl.days_of_week : ['Monday'];
          isScheduledToday = daysOfWeek.includes(dayName);
        } else if (freq === 'MONTHLY') {
          isScheduledToday = tmpl.day_of_month === targetDateObj.getDate();
        }
        if (!isScheduledToday) return;

        const meta = parseTemplateMeta(tmpl.description);
        let slots = [{ slot_id: 'S1', label: 'Daily Task', due_time: tmpl.due_time || '18:00' }];
        if (Array.isArray(tmpl.daily_slots) && tmpl.daily_slots.length > 0) slots = tmpl.daily_slots;
        else if (Array.isArray(meta.daily_slots) && meta.daily_slots.length > 0) slots = meta.daily_slots;
        else if (Array.isArray(tmpl.schedule_config?.daily_slots)) slots = tmpl.schedule_config.daily_slots;

        const bufferMins = parseInt(tmpl.buffer_minutes || meta.buffer_minutes || 20, 10);

        let targetEmps = [];
        if (tmpl.assigned_type === 'ALL') {
          targetEmps = activeEmployees;
        } else if (tmpl.assigned_type === 'DEPARTMENT') {
          targetEmps = activeEmployees.filter(e => e.department.toLowerCase() === (tmpl.department || '').toLowerCase());
        } else {
          const assignedEmails = (tmpl.assigned_employee_email || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
          targetEmps = activeEmployees.filter(e => assignedEmails.includes(e.email));
          if (targetEmps.length === 0 && tmpl.assigned_employee_name) {
            targetEmps = [{ name: tmpl.assigned_employee_name, email: (tmpl.assigned_employee_email || '').toLowerCase(), department: tmpl.department || 'General' }];
          }
        }

        targetEmps.forEach(emp => {
          if (empFilter && !emp.name.toLowerCase().includes(empFilter) && !emp.email.toLowerCase().includes(empFilter)) return;
          if (deptFilter && !emp.department.toLowerCase().includes(deptFilter)) return;
          if (scope === 'me' && emp.email !== ctx.user.email) return;
          if (scope === 'team' && !ctx.teamEmails.has(emp.email)) return;

          if (!deptStats[emp.department]) deptStats[emp.department] = { scheduled: 0, completed: 0, missing: 0, pending: 0 };
          if (!empStats[emp.name]) empStats[emp.name] = { employee_name: emp.name, email: emp.email, department: emp.department, scheduled: 0, completed: 0, missing: 0, pending: 0 };

          slots.forEach((slot, sIdx) => {
            const slotPeriodKey = slots.length > 1 ? `${targetDate}_${slot.slot_id || `S${sIdx + 1}`}` : targetDate;
            let sub = subMap.get(`${tmpl.id}_${emp.email}_${slotPeriodKey}`) ||
              subMap.get(`${tmpl.id}_${emp.email}_${targetDate}_S${sIdx + 1}`) ||
              (slots.length === 1 ? subMap.get(`${tmpl.id}_${emp.email}_${targetDate}_S1`) : null);

            const slotDue = slot.due_time || tmpl.due_time || '18:00';
            const [dueH, dueM] = slotDue.split(':').map(Number);
            const cutoffMinutes = ((dueH || 0) * 60 + (dueM || 0)) + bufferMins;
            const cutoffTimeStr = `${String(Math.floor(cutoffMinutes / 60)).padStart(2, '0')}:${String(cutoffMinutes % 60).padStart(2, '0')}`;

            const taskItem = {
              template_title: tmpl.title,
              slot_label: slot.label || `Slot ${sIdx + 1}`,
              due_time: slotDue,
              cutoff_time: cutoffTimeStr,
              employee_name: emp.name,
              department: emp.department
            };

            scheduled.push(taskItem);
            deptStats[emp.department].scheduled++;
            empStats[emp.name].scheduled++;

            if (sub && sub.status === 'COMPLETED') {
              completed.push({ ...taskItem, status: 'COMPLETED', submitted_at: formatIstTime(sub.submitted_at), items_completed: `${sub.items_completed_count || 0}/${sub.items_total_count || 0}` });
              deptStats[emp.department].completed++;
              empStats[emp.name].completed++;
            } else if (!isEvaluatingToday || currentTimeMinutes > cutoffMinutes) {
              missing.push({ ...taskItem, status: 'MISSING', delay_minutes: isEvaluatingToday ? Math.max(0, currentTimeMinutes - cutoffMinutes) : null, reason: `Slot closed at ${cutoffTimeStr} IST without submission` });
              deptStats[emp.department].missing++;
              empStats[emp.name].missing++;
            } else {
              pending.push({ ...taskItem, status: 'PENDING', due_at: `${slotDue} IST (Closes at ${cutoffTimeStr} IST)` });
              deptStats[emp.department].pending++;
              empStats[emp.name].pending++;
            }
          });
        });
      });

      const employeeBreakdown = Object.values(empStats).map(e => ({
        employee_name: e.employee_name,
        department: e.department,
        scheduled: e.scheduled,
        completed: e.completed,
        missing: e.missing,
        pending: e.pending,
        compliance_rate: e.scheduled > 0 ? `${Math.round((e.completed / e.scheduled) * 100)}%` : '0%'
      })).sort((a, b) => b.completed - a.completed);

      const summary = {
        total_scheduled: scheduled.length,
        total_completed: completed.length,
        total_missing: missing.length,
        total_pending: pending.length,
        compliance_rate: scheduled.length > 0 ? `${Math.round((completed.length / scheduled.length) * 100)}%` : '0%'
      };

      if (args.filter_type === 'missing') {
        return JSON.stringify({ date: targetDate, scope_applied: scope, summary, employee_breakdown: employeeBreakdown, missing_count: missing.length, missing_checklists: missing.slice(0, 50) });
      }
      if (args.filter_type === 'completed') {
        return JSON.stringify({ date: targetDate, scope_applied: scope, summary, employee_breakdown: employeeBreakdown, completed_count: completed.length, completed_checklists: completed.slice(0, 50) });
      }
      return JSON.stringify({
        date: targetDate,
        scope_applied: scope,
        summary,
        employee_breakdown: employeeBreakdown,
        department_breakdown: deptStats,
        missing_count: missing.length,
        missing_checklists: missing.slice(0, 40),
        pending_sample: pending.slice(0, 15),
        completed_sample: completed.slice(0, 15)
      });
    }

    // 13. Delegation Tasks Summary
    if (toolName === 'get_delegation_tasks_summary') {
      const res = await safeTenantQuery(
        supabase,
        'delegation_tasks',
        'task_code, title, description, priority, category, delegated_by_name, delegated_by_email, assigned_to_name, assigned_to_email, assigned_to_department, start_date, deadline, status, is_overdue, created_at, tenant_id',
        ctx,
        (q) => q.order('created_at', { ascending: false }).limit(500)
      );

      const now = new Date();
      const allTasks = (res.data || [])
        .filter(t => ctx.matchesScopedIdentity(t, scope, { userIds: [], emails: ['assigned_to_email', 'delegated_by_email'], names: ['assigned_to_name', 'delegated_by_name'] }))
        .map(t => {
          const isPastDeadline = t.deadline ? new Date(t.deadline) < now : false;
          const isClosed = ['COMPLETED', 'CANCELLED'].includes(t.status);
          return {
            ...t,
            is_overdue: !isClosed && isPastDeadline,
            deadline_ist: t.deadline ? formatIstDateTime(t.deadline) : 'N/A'
          };
        });

      const userEmail = ctx.user.email;
      const userName = ctx.user.name.toLowerCase();
      const isUserDelegator = (t) => (userEmail && String(t.delegated_by_email || '').toLowerCase().includes(userEmail)) || (userName.length > 2 && String(t.delegated_by_name || '').toLowerCase().includes(userName));
      const isUserAssignee = (t) => (userEmail && String(t.assigned_to_email || '').toLowerCase().includes(userEmail)) || (userName.length > 2 && String(t.assigned_to_name || '').toLowerCase().includes(userName));

      const tasksDelegatedByUser = allTasks.filter(isUserDelegator);
      const tasksAssignedToUser = allTasks.filter(isUserAssignee);

      let filtered = allTasks;
      if (args.direction === 'assigned_by_me') filtered = tasksDelegatedByUser;
      else if (args.direction === 'assigned_to_me') filtered = tasksAssignedToUser;
      else if (args.employee) {
        const q = args.employee.toLowerCase();
        filtered = allTasks.filter(t =>
          `${t.assigned_to_name || ''} ${t.assigned_to_email || ''} ${t.delegated_by_name || ''} ${t.delegated_by_email || ''}`.toLowerCase().includes(q)
        );
      }

      if (args.status && args.status !== 'all') {
        if (args.status === 'overdue') filtered = filtered.filter(t => t.is_overdue);
        else if (args.status === 'urgent') filtered = filtered.filter(t => isUrgentOrCriticalPriority(t.priority) && !['COMPLETED', 'CANCELLED'].includes(t.status));
        else filtered = filtered.filter(t => String(t.status || '').toLowerCase() === args.status.toLowerCase());
      }
      if (args.priority && args.priority !== 'all') {
        const allowed = getDelegationPriorityFilterValues(args.priority);
        filtered = filtered.filter(t => allowed.includes(String(t.priority || '').toUpperCase()));
      }

      return JSON.stringify({
        scope_applied: scope,
        summary: {
          total_company_tasks: allTasks.length,
          tasks_delegated_by_logged_in_user: tasksDelegatedByUser.length,
          tasks_assigned_to_logged_in_user: tasksAssignedToUser.length,
          filtered_count: filtered.length,
          pending: filtered.filter(t => t.status === 'PENDING').length,
          in_progress: filtered.filter(t => t.status === 'IN_PROGRESS').length,
          completed: filtered.filter(t => t.status === 'COMPLETED').length,
          reopened: filtered.filter(t => t.status === 'REOPENED').length,
          submitted: filtered.filter(t => t.status === 'SUBMITTED').length,
          overdue: filtered.filter(t => t.is_overdue).length,
          urgent: filtered.filter(t => isUrgentOrCriticalPriority(t.priority) && !['COMPLETED', 'CANCELLED'].includes(t.status)).length
        },
        logged_in_user_perspective: {
          user_name: ctx.user.name,
          user_email: ctx.user.email,
          delegated_by_user_count: tasksDelegatedByUser.length,
          delegated_by_user_tasks: tasksDelegatedByUser.slice(0, 30).map(t => ({ task_code: t.task_code, title: t.title, priority: t.priority, status: t.status, assigned_to: t.assigned_to_name, deadline: t.deadline_ist })),
          assigned_to_user_count: tasksAssignedToUser.length,
          assigned_to_user_tasks: tasksAssignedToUser.slice(0, 30).map(t => ({ task_code: t.task_code, title: t.title, priority: t.priority, status: t.status, delegated_by: t.delegated_by_name, deadline: t.deadline_ist }))
        },
        direction_applied: args.direction || 'all',
        tasks: filtered.slice(0, 30).map(t => ({
          task_code: t.task_code,
          title: t.title,
          priority: t.priority,
          status: t.status,
          is_overdue: t.is_overdue,
          assigned_to: t.assigned_to_name,
          department: t.assigned_to_department,
          delegated_by: t.delegated_by_name,
          deadline: t.deadline_ist
        }))
      });
    }

    // 14. Task Planner Summary
    if (toolName === 'get_task_planner_summary') {
      const { targetDate, endDate } = getIstDateRange(args.date || args.start_date, args.end_date || args.date);
      const res = await safeTenantQuery(
        supabase,
        'task_planner_items',
        'title, description, employee_id, employee_name, employee_email, department, source_type, planned_date, time_slot_start, time_slot_end, estimated_minutes, actual_minutes, priority, status, carry_forward_count, tenant_id',
        ctx,
        (q) => q.gte('planned_date', targetDate).lte('planned_date', endDate).order('planned_date', { ascending: true }).limit(400)
      );

      let items = (res.data || []).filter(i => String(i.status || '').toUpperCase() !== 'CANCELLED' && ctx.matchesScopedIdentity(i, scope, { userIds: ['employee_id'], emails: ['employee_email'], names: ['employee_name'] }));
      if (args.employee_name) {
        const empQ = args.employee_name.toLowerCase();
        items = items.filter(i => `${i.employee_name || ''} ${i.employee_email || ''}`.toLowerCase().includes(empQ));
      }
      if (args.status && args.status !== 'all') {
        items = items.filter(i => String(i.status || '').toUpperCase() === args.status.toUpperCase());
      }

      return JSON.stringify({
        start_date: targetDate,
        end_date: endDate,
        scope_applied: scope,
        summary: {
          total: items.length,
          planned: items.filter(i => i.status === 'PLANNED').length,
          in_progress: items.filter(i => i.status === 'IN_PROGRESS').length,
          completed: items.filter(i => i.status === 'COMPLETED').length,
          carry_forward: items.filter(i => (i.carry_forward_count || 0) > 0).length,
          total_estimated_minutes: items.reduce((s, i) => s + (Number(i.estimated_minutes) || 0), 0),
          total_actual_minutes: items.reduce((s, i) => s + (Number(i.actual_minutes) || 0), 0)
        },
        items: items.slice(0, 35).map(({ tenant_id, employee_id, ...rest }) => rest)
      });
    }

    // 15. Recruitment Summary (Full S00 - S12 + Recruiter Workload)
    if (toolName === 'get_recruitment_summary') {
      const [posRes, candRes] = await Promise.all([
        safeTenantQuery(supabase, 'recruitment_positions', '*', ctx, (q) => q.order('created_at', { ascending: false })),
        safeTenantQuery(supabase, 'recruitment_candidates', 'name, email, phone, candidate_code, current_stage, candidate_status, position_id, assigned_recruiter, created_at, tenant_id', ctx, (q) => q.order('created_at', { ascending: false }))
      ]);

      const positions = posRes.data || [];
      const candidates = candRes.data || [];
      const posMap = new Map(positions.map(p => [p.id, p]));

      const stageLabels = {
        S00: 'S00: Requirements Received',
        S01: 'S01: JDs Prepared & Posted',
        S02: 'S02: Resume Filtered',
        S03: 'S03: Interview Executed',
        S04: 'S04: Test Results',
        S05: 'S05: ED Approval',
        S06: 'S06: Salary Negotiation',
        S07: 'S07: Shortlisted',
        S08: 'S08: LOI Released',
        S09: 'S09: Joined',
        S10: 'S10: Document Collection',
        S11: 'S11: Employee ID & Final Mapping',
        S12: 'S12: Employee Working Rating'
      };

      const stageCounts = Object.fromEntries(Object.keys(stageLabels).map(k => [k, 0]));
      const statusCounts = {};
      const recruiterWorkload = {};

      const enrichedCandidates = candidates.map(c => {
        const pos = posMap.get(c.position_id);
        const stg = String(c.current_stage || 'S02').toUpperCase();
        stageCounts[stg] = (stageCounts[stg] || 0) + 1;
        const stat = c.candidate_status || 'Pending';
        statusCounts[stat] = (statusCounts[stat] || 0) + 1;
        const rec = pos?.recruiter_assigned || c.assigned_recruiter || 'Unassigned';
        recruiterWorkload[rec] = (recruiterWorkload[rec] || 0) + 1;

        return {
          name: c.name,
          candidate_code: c.candidate_code,
          stage: stg,
          stage_label: stageLabels[stg] || stg,
          status: stat,
          position: pos?.title || 'General Vacancy',
          department: pos?.department || 'General',
          recruiter: rec,
          applied_at: formatIstDateTime(c.created_at)
        };
      });

      let filteredCandidates = enrichedCandidates;
      if (args.stage) {
        const sClean = args.stage.trim().toUpperCase();
        filteredCandidates = filteredCandidates.filter(c => c.stage === sClean || c.status.toLowerCase().includes(args.stage.toLowerCase()));
      }
      if (args.search) {
        const q = args.search.trim().toLowerCase();
        filteredCandidates = filteredCandidates.filter(c =>
          `${c.name || ''} ${c.candidate_code || ''} ${c.position || ''} ${c.department || ''}`.toLowerCase().includes(q)
        );
      }

      return JSON.stringify({
        total_open_positions: positions.filter(p => p.status !== 'Closed').length,
        positions_list: positions.slice(0, 30).map(p => ({
          title: p.title,
          department: p.department,
          openings: p.openings || 1,
          status: p.status,
          recruiter_assigned: p.recruiter_assigned || 'Unassigned',
          deadline: p.deadline_date || 'Open'
        })),
        total_candidates_in_pipeline: candidates.length,
        stage_breakdown: Object.entries(stageCounts).map(([stage, count]) => ({ stage, label: stageLabels[stage] || stage, count })),
        status_breakdown: statusCounts,
        recruiter_workload: recruiterWorkload,
        recent_candidates: filteredCandidates.slice(0, 25)
      });
    }

    // 16. Attendance Summary
    if (toolName === 'get_attendance_summary') {
      const { targetDate } = getIstDateRange(args.date);
      const attRes = await safeTenantQuery(
        supabase,
        'attendance_records',
        '*',
        ctx,
        (q) => q.eq('attendance_date', targetDate)
      );

      const activeEmployees = (ctx.activeWorkspaceEmployees || []).map(u => ({
        name: u.emp_name || u.email.split('@')[0],
        email: (u.email || '').trim().toLowerCase(),
        emp_code: u.emp_id || '',
        department: u.emp_department || 'General'
      }));

      const punchedMap = new Map();
      (attRes.data || []).forEach(r => {
        if (r.email) punchedMap.set(r.email.trim().toLowerCase(), r);
      });

      const presentList = [];
      const absentList = [];
      const lateList = [];
      const halfDayList = [];
      const onLeaveList = [];

      const empFilter = String(args.employee_name || '').trim().toLowerCase();
      const deptFilter = String(args.department || '').trim().toLowerCase();

      activeEmployees.forEach(emp => {
        if (empFilter && !emp.name.toLowerCase().includes(empFilter) && !emp.email.toLowerCase().includes(empFilter)) return;
        if (deptFilter && !emp.department.toLowerCase().includes(deptFilter)) return;
        if (scope === 'me' && emp.email !== ctx.user.email) return;
        if (scope === 'team' && !ctx.teamEmails.has(emp.email)) return;

        const punch = punchedMap.get(emp.email);
        if (punch && punch.status === 'ON_LEAVE') {
          onLeaveList.push({ name: emp.name, emp_code: emp.emp_code, department: emp.department, remarks: punch.remarks || 'On Leave' });
        } else if (punch && punch.in_time) {
          const item = {
            name: emp.name,
            emp_code: emp.emp_code,
            department: emp.department,
            in_time: formatIstTime(punch.in_time),
            out_time: punch.out_time ? formatIstTime(punch.out_time) : 'Working...',
            status: punch.status || 'PRESENT',
            working_hours: punch.total_working_minutes ? `${Math.floor(punch.total_working_minutes / 60)}h ${punch.total_working_minutes % 60}m` : 'In Progress'
          };
          presentList.push(item);
          if (punch.status === 'LATE') lateList.push(item);
          if (punch.status === 'HALF_DAY') halfDayList.push(item);
        } else {
          absentList.push({ name: emp.name, emp_code: emp.emp_code, department: emp.department, email: emp.email, status: 'ABSENT' });
        }
      });

      const totalEvaluated = presentList.length + absentList.length + onLeaveList.length;
      const summary = {
        total_active_staff: totalEvaluated,
        total_present: presentList.length,
        total_absent: absentList.length,
        total_on_leave: onLeaveList.length,
        total_late: lateList.length,
        total_half_day: halfDayList.length,
        attendance_rate: totalEvaluated > 0 ? `${Math.round((presentList.length / totalEvaluated) * 100)}%` : '0%'
      };

      if (args.filter_type === 'absent') return JSON.stringify({ date: targetDate, scope_applied: scope, summary, absent_count: absentList.length, absent_employees: absentList });
      if (args.filter_type === 'late') return JSON.stringify({ date: targetDate, scope_applied: scope, summary, late_count: lateList.length, late_arrivals: lateList });
      if (args.filter_type === 'present') return JSON.stringify({ date: targetDate, scope_applied: scope, summary, present_count: presentList.length, present_employees: presentList });

      return JSON.stringify({
        date: targetDate,
        scope_applied: scope,
        summary,
        absent_employees: absentList,
        on_leave_employees: onLeaveList,
        late_arrivals: lateList,
        present_employees: presentList.slice(0, 35)
      });
    }

    // 17. Leaves, Regularization & Shift Rules
    if (toolName === 'get_leaves_and_regularization_summary') {
      const { targetDate } = getIstDateRange(args.date);
      const [leavesRes, regRes, shiftsRes] = await Promise.all([
        safeTenantQuery(supabase, 'employee_leaves', '*', ctx, (q) => q.order('applied_at', { ascending: false }).limit(400)),
        safeTenantQuery(supabase, 'attendance_regularization_requests', '*', ctx, (q) => q.order('created_at', { ascending: false }).limit(400)),
        safeTenantQuery(supabase, 'attendance_shift_policies', '*', ctx)
      ]);

      let leaves = leavesRes.data || [];
      if (leaves.length === 0) {
        const jsonLeaves = await readJsonFallback('employee_leaves', { requests: [] });
        leaves = (jsonLeaves.requests || []).filter(r => rowMatchesWorkspace(r, ctx.tenant));
      }

      const empQ = String(args.employee_name || '').trim().toLowerCase();
      const statusFilter = String(args.status || 'all').toUpperCase();

      leaves = leaves.filter(l => ctx.matchesScopedIdentity(l, scope, { userIds: ['user_id'], emails: ['email'], names: ['emp_name'] }));
      let regs = (regRes.data || []).filter(r => ctx.matchesScopedIdentity(r, scope, { userIds: ['user_id'], emails: ['email'], names: ['emp_name'] }));

      if (empQ) {
        leaves = leaves.filter(l => `${l.emp_name || ''} ${l.email || ''}`.toLowerCase().includes(empQ));
        regs = regs.filter(r => `${r.emp_name || ''} ${r.email || ''}`.toLowerCase().includes(empQ));
      }
      if (statusFilter !== 'ALL') {
        leaves = leaves.filter(l => String(l.status || '').toUpperCase() === statusFilter);
        regs = regs.filter(r => String(r.status || '').toUpperCase() === statusFilter);
      }

      const onLeaveOnDate = leaves.filter(l => l.status === 'APPROVED' && l.from_date <= targetDate && l.to_date >= targetDate);

      return JSON.stringify({
        date: targetDate,
        scope_applied: scope,
        leaves_summary: {
          total_requests: leaves.length,
          pending: leaves.filter(l => l.status === 'PENDING').length,
          approved: leaves.filter(l => l.status === 'APPROVED').length,
          rejected: leaves.filter(l => l.status === 'REJECTED').length,
          on_leave_today_count: onLeaveOnDate.length
        },
        on_leave_today: onLeaveOnDate.map(l => ({ emp_name: l.emp_name, leave_type: l.leave_type, from_date: l.from_date, to_date: l.to_date, total_days: l.total_days })),
        pending_leave_approvals: leaves.filter(l => l.status === 'PENDING').slice(0, 25).map(l => ({ emp_name: l.emp_name, department: l.department, leave_type: l.leave_type, from_date: l.from_date, to_date: l.to_date, total_days: l.total_days, reason: l.reason })),
        regularization_summary: {
          total_requests: regs.length,
          pending: regs.filter(r => r.status === 'PENDING').length,
          approved: regs.filter(r => r.status === 'APPROVED').length,
          rejected: regs.filter(r => r.status === 'REJECTED').length
        },
        pending_regularizations: regs.filter(r => r.status === 'PENDING').slice(0, 25).map(r => ({ emp_name: r.emp_name, attendance_date: r.attendance_date, request_type: r.request_type, reason_type: r.reason_type, reason_details: r.reason_details, assigned_hod: r.assigned_hod_name })),
        shift_policies: (shiftsRes.data || []).slice(0, 10).map(s => ({ shift_name: s.shift_name || s.name, start_time: s.start_time, end_time: s.end_time, grace_minutes: s.grace_minutes }))
      });
    }

    // 18. Party Master & End Customers
    if (toolName === 'get_party_master_summary') {
      const [partyRes, rolesRes, addrRes] = await Promise.all([
        fetchPaginatedTenantRows(supabase, 'party_master', 'id, party_code, party_name, onboarding_stage, status, business_nature, created_at, tenant_id', ctx, null, 5),
        safeTenantQuery(supabase, 'party_roles', 'party_id, role_type, tenant_id', ctx),
        safeTenantQuery(supabase, 'party_addresses', 'party_id, city, district, state, pincode, tenant_id', ctx)
      ]);

      const rolesByParty = new Map();
      (rolesRes.data || []).forEach(r => {
        if (!rolesByParty.has(r.party_id)) rolesByParty.set(r.party_id, []);
        rolesByParty.get(r.party_id).push(r.role_type);
      });
      const addrByParty = new Map();
      (addrRes.data || []).forEach(a => {
        if (!addrByParty.has(a.party_id)) addrByParty.set(a.party_id, a);
      });

      const stageCounts = {};
      const roleCounts = {};
      const stateCounts = {};

      let parties = (partyRes.data || []).map(p => {
        const meta = parsePartyMeta(p.business_nature);
        const addr = addrByParty.get(p.id) || {};
        const roleTypes = rolesByParty.get(p.id) || (meta.party_type ? [meta.party_type] : ['Channel Partner']);
        const stage = p.onboarding_stage || 'S01';
        const state = addr.state || meta.state || 'Unknown';
        const city = addr.city || addr.district || meta.city || '';

        stageCounts[stage] = (stageCounts[stage] || 0) + 1;
        roleTypes.forEach(rt => { roleCounts[rt] = (roleCounts[rt] || 0) + 1; });
        stateCounts[state] = (stateCounts[state] || 0) + 1;

        return {
          party_code: p.party_code || 'N/A',
          party_name: p.party_name || 'Unknown Party',
          roles: roleTypes.join(', '),
          stage,
          status: p.status || 'ACTIVE',
          city,
          state
        };
      });

      if (args.stage) parties = parties.filter(p => p.stage.toUpperCase().includes(args.stage.toUpperCase()));
      if (args.role_type) parties = parties.filter(p => p.roles.toLowerCase().includes(args.role_type.toLowerCase()));
      if (args.state_or_city) {
        const loc = args.state_or_city.toLowerCase();
        parties = parties.filter(p => `${p.state} ${p.city}`.toLowerCase().includes(loc));
      }
      if (args.search) {
        const q = args.search.toLowerCase();
        parties = parties.filter(p => `${p.party_code} ${p.party_name} ${p.city} ${p.state}`.toLowerCase().includes(q));
      }

      let endCustomersSummary = null;
      if (args.include_end_customers || (args.role_type || '').toLowerCase().includes('customer')) {
        const ecRes = await safeTenantQuery(supabase, 'end_customers', '*', ctx, (q) => q.limit(500));
        let ecs = ecRes.data || [];
        if (ecs.length === 0) {
          const jsonEc = await readJsonFallback('end_customers', {});
          ecs = Array.isArray(jsonEc?.[ctx.tenant.tenantCode]) ? jsonEc[ctx.tenant.tenantCode] : [];
        }
        if (args.search) {
          const q = args.search.toLowerCase();
          ecs = ecs.filter(c => `${c.customer_code || ''} ${c.customer_name || ''} ${c.phone || ''} ${c.product_name || ''} ${c.city || ''}`.toLowerCase().includes(q));
        }
        endCustomersSummary = {
          total_end_customers: ecs.length,
          sample_customers: ecs.slice(0, 20).map(c => ({
            customer_code: c.customer_code,
            name: c.customer_name || c.name,
            phone: c.phone || c.mobile,
            product: c.product_name || c.model_name || 'N/A',
            warranty_status: c.warranty_status || 'N/A',
            city: c.city || c.district || 'N/A'
          }))
        };
      }

      return JSON.stringify({
        workspace: ctx.tenant.tenantCode,
        total_parties: (partyRes.data || []).length,
        filtered_count: parties.length,
        stage_breakdown: stageCounts,
        role_breakdown: roleCounts,
        state_breakdown: stateCounts,
        parties: parties.slice(0, 30),
        ...(endCustomersSummary ? { end_customers: endCustomersSummary } : {})
      });
    }

    // 19. Order Follow-up Queue, S01-S13 Pipeline, Feedback & Monthly Health
    if (toolName === 'get_order_followup_and_pipeline') {
      const { targetDate } = getIstDateRange(args.date);
      const view = args.view || 'all';

      const [partyRes, schedRes, followRes, ordersRes, fbRes, healthRes] = await Promise.all([
        safeTenantQuery(supabase, 'party_master', 'id, party_code, party_name, tenant_id', ctx, (q) => q.limit(1000)),
        safeTenantQuery(supabase, 'party_order_schedules', '*', ctx),
        safeTenantQuery(supabase, 'party_order_followups', '*', ctx, (q) => q.order('created_at', { ascending: false }).limit(500)),
        safeTenantQuery(supabase, 'sales_orders', '*', ctx, (q) => q.order('created_at', { ascending: false }).limit(500)),
        view === 'all' || view === 'feedback_health'
          ? safeTenantQuery(supabase, 'party_order_feedback', '*', ctx, (q) => q.order('created_at', { ascending: false }).limit(200))
          : Promise.resolve({ data: [] }),
        view === 'all' || view === 'feedback_health'
          ? safeTenantQuery(supabase, 'party_monthly_feedback', '*', ctx, (q) => q.order('created_at', { ascending: false }).limit(200))
          : Promise.resolve({ data: [] })
      ]);

      const partyMap = new Map((partyRes.data || []).map(p => [p.id, p]));
      const schedules = schedRes.data || [];
      const followups = followRes.data || [];
      let orders = ordersRes.data || [];

      const dueToday = schedules.filter(s => s.is_active !== false && (!s.next_due_date || s.next_due_date <= targetDate));
      const callsToday = followups.filter(f => {
        const istDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(f.created_at));
        return istDay === targetDate;
      });
      const ordersPlacedToday = callsToday.filter(f => f.is_order_placed);

      const pipelineStages = {};
      orders.forEach(o => {
        const st = o.delivery_status || o.order_status || 'S01';
        pipelineStages[st] = (pipelineStages[st] || 0) + 1;
      });

      if (args.stage) {
        const stQ = args.stage.toUpperCase();
        orders = orders.filter(o => `${o.delivery_status || ''} ${o.order_status || ''}`.toUpperCase().includes(stQ));
      }
      if (args.search) {
        const q = args.search.toLowerCase();
        orders = orders.filter(o => {
          const partyName = partyMap.get(o.party_id)?.party_name || '';
          return `${o.order_number || ''} ${partyName} ${o.transporter_name || ''} ${o.lr_number || ''}`.toLowerCase().includes(q);
        });
      }

      const feedbacks = fbRes.data || [];
      const monthlyAudits = healthRes.data || [];
      const avgRating = feedbacks.length > 0
        ? (feedbacks.reduce((s, f) => s + (Number(f.overall_rating || f.rating_overall) || 0), 0) / feedbacks.length).toFixed(1)
        : 'N/A';

      return JSON.stringify({
        date: targetDate,
        calling_queue_summary: {
          total_configured_schedules: schedules.length,
          due_today_count: dueToday.length,
          calls_logged_today: callsToday.length,
          orders_placed_today: ordersPlacedToday.length,
          recent_calls_today: callsToday.slice(0, 15).map(c => ({
            party: partyMap.get(c.party_id)?.party_name || 'Party',
            caller: c.assigned_caller_name || 'Caller',
            status: c.call_status,
            order_no: c.generated_order_no || '',
            reason: c.no_order_reason || ''
          }))
        },
        order_pipeline_summary: {
          total_orders: (ordersRes.data || []).length,
          filtered_orders_count: orders.length,
          stage_breakdown: pipelineStages,
          orders: orders.slice(0, 25).map(o => ({
            order_number: o.order_number,
            party: partyMap.get(o.party_id)?.party_name || 'Party',
            order_status: o.order_status,
            delivery_status: o.delivery_status,
            transporter: o.transporter_name || '',
            lr_number: o.lr_number || '',
            created_at: formatIstDateTime(o.created_at)
          }))
        },
        feedback_and_health: {
          post_delivery_feedback_count: feedbacks.length,
          average_post_delivery_rating: avgRating,
          monthly_health_audits_count: monthlyAudits.length,
          dormant_risk_count: monthlyAudits.filter(m => m.is_dormant_risk).length
        }
      });
    }

    // 20. Complaints Summary (C01-C06 + SLA)
    if (toolName === 'get_complaints_summary') {
      const [compRes, partyRes] = await Promise.all([
        safeTenantQuery(supabase, 'party_complaints', '*', ctx, (q) => q.order('created_at', { ascending: false }).limit(500)),
        safeTenantQuery(supabase, 'party_master', 'id, party_name, party_code, tenant_id', ctx, (q) => q.limit(1000))
      ]);
      const partyMap = new Map((partyRes.data || []).map(p => [p.id, p]));
      const nowMs = Date.now();

      let tickets = (compRes.data || []).map(t => {
        let stage = t.stage_id || 'C01';
        if (!t.stage_id) {
          if (t.ticket_status === 'RESOLVED_CLOSED') stage = 'C06';
          else if (t.ticket_status === 'ACTION_TAKEN') stage = 'C04';
        }
        const isClosed = t.ticket_status === 'RESOLVED_CLOSED' || stage === 'C06';
        const slaMs = t.sla_deadline ? new Date(t.sla_deadline).getTime() : null;
        const isSlaBreached = Boolean(!isClosed && slaMs && slaMs < nowMs);
        return {
          ...t,
          resolved_stage: stage,
          is_closed: isClosed,
          is_sla_breached: isSlaBreached,
          party_name: partyMap.get(t.party_id)?.party_name || ''
        };
      });

      const summary = {
        total_tickets: tickets.length,
        open: tickets.filter(t => t.ticket_status === 'OPEN').length,
        action_taken: tickets.filter(t => t.ticket_status === 'ACTION_TAKEN').length,
        resolved_closed: tickets.filter(t => t.is_closed).length,
        sla_breached_open: tickets.filter(t => t.is_sla_breached).length
      };
      const stageBreakdown = {};
      const categoryBreakdown = {};
      tickets.forEach(t => {
        stageBreakdown[t.resolved_stage] = (stageBreakdown[t.resolved_stage] || 0) + 1;
        const cat = t.category || 'GENERAL';
        categoryBreakdown[cat] = (categoryBreakdown[cat] || 0) + 1;
      });

      if (args.status && args.status !== 'all') tickets = tickets.filter(t => t.ticket_status === args.status);
      if (args.stage) tickets = tickets.filter(t => t.resolved_stage === args.stage.toUpperCase());
      if (args.category) tickets = tickets.filter(t => String(t.category || '').toLowerCase().includes(args.category.toLowerCase()));
      if (args.priority && args.priority !== 'all') tickets = tickets.filter(t => String(t.priority || '').toUpperCase() === args.priority.toUpperCase());
      if (args.sla_breached_only) tickets = tickets.filter(t => t.is_sla_breached);
      if (args.search) {
        const q = args.search.toLowerCase();
        tickets = tickets.filter(t => `${t.ticket_number || ''} ${t.customer_name || ''} ${t.customer_phone || ''} ${t.party_name || ''} ${t.issue_description || ''}`.toLowerCase().includes(q));
      }

      return JSON.stringify({
        summary,
        stage_breakdown: stageBreakdown,
        category_breakdown: categoryBreakdown,
        filtered_count: tickets.length,
        tickets: tickets.slice(0, 25).map(t => ({
          ticket_number: t.ticket_number,
          stage: t.resolved_stage,
          status: t.ticket_status,
          priority: t.priority,
          category: t.category,
          customer_or_party: t.customer_name || t.party_name || 'Customer',
          phone: t.customer_phone || 'N/A',
          assigned_to: t.assigned_employee_name || t.assigned_department || 'Unassigned',
          is_sla_breached: t.is_sla_breached,
          sla_deadline_ist: t.sla_deadline ? formatIstDateTime(t.sla_deadline) : 'N/A',
          issue: String(t.issue_description || '').slice(0, 120)
        }))
      });
    }

    // 21. Field Force System (Live GPS, Travel KM, Tasks, Forms, Device Health)
    if (toolName === 'get_field_force_summary') {
      const { targetDate, startUtc, endUtc } = getIstDateRange(args.date);
      const userMap = new Map((ctx.workspaceUsers || []).map(u => [u.user_id, u]));

      const [gpsRes, travelRes, tasksRes, formsRes, healthRes] = await Promise.all([
        safeTenantQuery(supabase, 'employee_live_locations', 'user_id, company, latitude, longitude, speed_kmh, battery_pct, is_moving, is_mock_gps, recorded_at', ctx, (q) =>
          q.gte('recorded_at', startUtc).lte('recorded_at', endUtc).order('recorded_at', { ascending: false }).limit(1500)
        ),
        safeTenantQuery(supabase, 'daily_travel_summaries', '*', ctx, (q) => q.eq('travel_date', targetDate).limit(200)),
        safeTenantQuery(supabase, 'field_tasks', 'task_code, task_type, status, priority, assigned_to_user_id, assigned_to_name, customer_name, scheduled_start_time, created_at, company, tenant_id', ctx, (q) =>
          q.order('created_at', { ascending: false }).limit(300)
        ),
        safeTenantQuery(supabase, 'field_form_submissions', 'task_id, field_user_id, connectivity_mode, is_geofence_flagged, created_at, company, tenant_id', ctx, (q) =>
          q.gte('created_at', startUtc).lte('created_at', endUtc).limit(300)
        ),
        safeTenantQuery(supabase, 'employee_device_health', '*', ctx, (q) => q.limit(200))
      ]);

      const empQ = String(args.employee_name || '').trim().toLowerCase();

      const latestPingByUser = new Map();
      (gpsRes.data || []).forEach(p => {
        if (!latestPingByUser.has(p.user_id)) latestPingByUser.set(p.user_id, p);
      });

      const travelByUser = new Map();
      (travelRes.data || []).forEach(t => {
        if (t.user_id) travelByUser.set(t.user_id, t);
      });

      let liveLocations = Array.from(latestPingByUser.values())
        .filter(p => ctx.matchesScopedIdentity({ user_id: p.user_id }, scope, { userIds: ['user_id'], emails: [], names: [] }))
        .map(p => {
          const u = userMap.get(p.user_id);
          const tr = travelByUser.get(p.user_id);
          return {
            employee_name: u?.emp_name || u?.email || 'Field Exec',
            emp_id: u?.emp_id || '',
            last_seen_ist: formatIstTime(p.recorded_at),
            coordinates: `${p.latitude}, ${p.longitude}`,
            speed_kmh: p.speed_kmh || 0,
            is_moving: Boolean(p.is_moving),
            battery_pct: p.battery_pct,
            is_mock_gps: Boolean(p.is_mock_gps),
            distance_km_today: tr?.total_distance_km || tr?.distance_km || null
          };
        });

      let fieldTasks = (tasksRes.data || []).filter(t =>
        ctx.matchesScopedIdentity(t, scope, { userIds: ['assigned_to_user_id'], emails: [], names: ['assigned_to_name'] })
      );
      let healthRows = healthRes.data || [];
      if (healthRows.length === 0) {
        const jsonHealth = await readJsonFallback('device_health_store', {});
        healthRows = Object.values(jsonHealth || {}).filter(h => rowMatchesWorkspace(h, ctx.tenant));
      }
      healthRows = healthRows.filter(h => ctx.matchesScopedIdentity(h, scope, { userIds: ['user_id'], emails: [], names: [] }));

      if (empQ) {
        liveLocations = liveLocations.filter(l => l.employee_name.toLowerCase().includes(empQ));
        fieldTasks = fieldTasks.filter(t => String(t.assigned_to_name || userMap.get(t.assigned_to_user_id)?.emp_name || '').toLowerCase().includes(empQ));
      }
      if (args.status) {
        fieldTasks = fieldTasks.filter(t => String(t.status || '').toUpperCase() === args.status.toUpperCase());
      }

      const taskStatusBreakdown = {};
      fieldTasks.forEach(t => {
        const st = t.status || 'SCHEDULED';
        taskStatusBreakdown[st] = (taskStatusBreakdown[st] || 0) + 1;
      });

      return JSON.stringify({
        date: targetDate,
        scope_applied: scope,
        live_gps_summary: {
          active_executives_tracked: liveLocations.length,
          mock_gps_alerts: liveLocations.filter(l => l.is_mock_gps).length,
          executives: liveLocations.slice(0, 25)
        },
        field_tasks_summary: {
          total_tasks: fieldTasks.length,
          status_breakdown: taskStatusBreakdown,
          recent_tasks: fieldTasks.slice(0, 20).map(t => ({
            task_code: t.task_code,
            type: t.task_type,
            status: t.status,
            priority: t.priority,
            assigned_to: t.assigned_to_name || userMap.get(t.assigned_to_user_id)?.emp_name || 'Executive',
            customer: t.customer_name || 'N/A',
            scheduled_ist: formatIstDateTime(t.scheduled_start_time)
          }))
        },
        form_submissions_today: (formsRes.data || []).length,
        geofence_flagged_forms: (formsRes.data || []).filter(f => f.is_geofence_flagged).length,
        device_health_summary: {
          devices_reported: healthRows.length,
          issues_count: healthRows.filter(h => h.health_status && h.health_status !== 'HEALTHY').length,
          devices: healthRows.slice(0, 15).map(h => ({
            employee: userMap.get(h.user_id)?.emp_name || h.platform_details || 'Device',
            platform: h.platform,
            app_version: h.app_version_name || h.app_version_code || 'Web',
            health_status: h.health_status,
            gps_enabled: h.gps_provider_enabled,
            battery_unrestricted: h.battery_unrestricted,
            last_checked_ist: formatIstDateTime(h.last_checked_at)
          }))
        }
      });
    }

    // 22. Call Center & AI Voice Call Center
    if (toolName === 'get_call_center_summary') {
      const { targetDate, endDate, startUtc, endUtc } = getIstDateRange(args.date || args.start_date, args.end_date || args.date);
      const userMap = new Map((ctx.workspaceUsers || []).map(u => [u.user_id, u]));

      const [agentsRes, callsRes] = await Promise.all([
        supabase.from('call_agents').select('id, user_id, display_name, plivo_username'),
        supabase.from('call_sessions').select('agent_id, customer_number, status, duration_seconds, created_at').gte('created_at', startUtc).lte('created_at', endUtc).order('created_at', { ascending: false }).limit(1000)
      ]);

      const workspaceUserIds = new Set((ctx.workspaceUsers || []).map(u => u.user_id));
      const workspaceAgents = (agentsRes.data || []).filter(a => workspaceUserIds.has(a.user_id));
      const agentMap = new Map(workspaceAgents.map(a => [a.id, a]));

      let calls = (callsRes.data || []).filter(c => agentMap.has(c.agent_id));
      if (!ctx.isAdmin) {
        const allowedIds = ctx.maxScope === 'team' ? ctx.teamUserIds : new Set([ctx.user.userId]);
        calls = calls.filter(c => allowedIds.has(agentMap.get(c.agent_id)?.user_id));
      }
      if (args.agent_search) {
        const q = args.agent_search.toLowerCase();
        calls = calls.filter(c => {
          const ag = agentMap.get(c.agent_id);
          const u = userMap.get(ag?.user_id);
          return `${ag?.display_name || ''} ${u?.emp_name || ''}`.toLowerCase().includes(q);
        });
      }

      const statusCounts = {};
      const byAgent = {};
      let totalDurationSec = 0;

      calls.forEach(c => {
        const st = c.status || 'UNKNOWN';
        statusCounts[st] = (statusCounts[st] || 0) + 1;
        const dur = Number(c.duration_seconds) || 0;
        totalDurationSec += dur;
        const ag = agentMap.get(c.agent_id);
        const label = userMap.get(ag?.user_id)?.emp_name || ag?.display_name || 'Agent';
        if (!byAgent[label]) byAgent[label] = { agent: label, calls: 0, talk_seconds: 0 };
        byAgent[label].calls++;
        byAgent[label].talk_seconds += dur;
      });

      const agentLeaderboard = Object.values(byAgent)
        .sort((a, b) => b.calls - a.calls)
        .map(a => ({ agent: a.agent, calls: a.calls, talk_time: formatDuration(a.talk_seconds) }));

      let aiVoiceData = null;
      const voiceTenantId = ctx.tenant?.dbTenantId;
      if (args.include_ai_voice_campaigns !== false && voiceTenantId) {
        try {
          const [campRes, aiLogsRes] = await Promise.all([
            supabase.from('ai_campaigns').select('name, status, language, total_contacts, completed_contacts, created_at')
              .eq('tenant_id', voiceTenantId).order('created_at', { ascending: false }).limit(20),
            supabase.from('ai_call_logs').select('ai_result, duration_seconds, created_at')
              .eq('tenant_id', voiceTenantId).gte('created_at', startUtc).lte('created_at', endUtc).limit(500)
          ]);
          const outcomeCounts = {};
          (aiLogsRes.data || []).forEach(l => {
            const out = l.ai_result || 'Pending';
            outcomeCounts[out] = (outcomeCounts[out] || 0) + 1;
          });
          aiVoiceData = {
            campaigns_count: (campRes.data || []).length,
            campaigns: (campRes.data || []).slice(0, 10),
            ai_calls_in_period: (aiLogsRes.data || []).length,
            outcomes: outcomeCounts
          };
        } catch (_) {}
      }

      return JSON.stringify({
        start_date: targetDate,
        end_date: endDate,
        telecalling_cdr: {
          total_calls: calls.length,
          total_talk_time: formatDuration(totalDurationSec),
          avg_talk_time: calls.length > 0 ? formatDuration(totalDurationSec / calls.length) : '0s',
          status_breakdown: statusCounts,
          agent_leaderboard: agentLeaderboard.slice(0, 20)
        },
        ...(aiVoiceData ? { ai_voice_call_center: aiVoiceData } : {})
      });
    }

    // 23. Sales Targets & Locations
    if (toolName === 'get_sales_targets_and_locations') {
      const [targetsRes, locRes, assignRes, reqRes] = await Promise.all([
        safeTenantQuery(supabase, 'salesperson_area_targets', '*', ctx, (q) => q.limit(300)),
        safeTenantQuery(supabase, 'sales_target_locations', '*', ctx, (q) => q.limit(300)),
        safeTenantQuery(supabase, 'sales_target_location_assignments', '*', ctx, (q) => q.limit(300)),
        safeTenantQuery(supabase, 'location_requests', '*', ctx, (q) => q.order('created_at', { ascending: false }).limit(50))
      ]);

      let targets = targetsRes.data || [];
      if (args.employee_name) {
        const q = args.employee_name.toLowerCase();
        targets = targets.filter(t => `${t.employee_name || ''} ${t.salesperson_name || ''}`.toLowerCase().includes(q));
      }
      if (args.period_type && args.period_type !== 'ALL') {
        targets = targets.filter(t => String(t.period_type || '').toUpperCase() === args.period_type.toUpperCase());
      }

      let locationMasterSample = [];
      if (args.location_search) {
        const lq = args.location_search.trim();
        const [stRes, distRes, blockRes] = await Promise.all([
          supabase.from('location_states').select('name, code').ilike('name', `%${lq}%`).limit(10),
          supabase.from('location_districts').select('name, state_name').ilike('name', `%${lq}%`).limit(10),
          supabase.from('location_blocks').select('name, district_name').ilike('name', `%${lq}%`).limit(10)
        ]);
        locationMasterSample = [
          ...(stRes.data || []).map(x => ({ level: 'State', name: x.name })),
          ...(distRes.data || []).map(x => ({ level: 'District', name: x.name, parent: x.state_name })),
          ...(blockRes.data || []).map(x => ({ level: 'Block', name: x.name, parent: x.district_name }))
        ];
      }

      return JSON.stringify({
        sales_target_locations_count: (locRes.data || []).length,
        area_assignments_count: (assignRes.data || []).length,
        targets_count: targets.length,
        targets_sample: targets.slice(0, 20),
        pending_location_requests: (reqRes.data || []).filter(r => r.status === 'PENDING').length,
        ...(args.location_search ? { location_search_matches: locationMasterSample } : {})
      });
    }

    // 24. Communication, ERP, Workflows, Products/Holidays/Branches, Active Sessions, Integrations, SaaS
    if (toolName === 'get_communication_and_master_ops') {
      const domain = args.domain;
      const { targetDate, startUtc, endUtc } = getIstDateRange(args.date);

      if (domain === 'whatsapp') {
        const [logsRes, tmplRes, instRes, chatsRes] = await Promise.all([
          safeTenantQuery(supabase, 'whatsapp_message_logs', 'status, sent_at, created_at', ctx, (q) => q.gte('created_at', startUtc).lte('created_at', endUtc).limit(500)),
          safeTenantQuery(supabase, 'whatsapp_templates', 'template_name, status', ctx, (q) => q.limit(200)),
          safeTenantQuery(supabase, 'whatsapp_instances', 'instance_name, status, phone_number', ctx, (q) => q.limit(50)),
          safeTenantQuery(supabase, 'wa_chats', 'contact_name, phone, last_message, updated_at', ctx, (q) => q.order('updated_at', { ascending: false }).limit(20))
        ]);
        const logs = logsRes.data || [];
        const failed = logs.filter(l => /failed/i.test(l.status || '')).length;
        const sent = logs.filter(l => /sent/i.test(l.status || '') && !/failed/i.test(l.status || '')).length;
        return JSON.stringify({
          date: targetDate,
          whatsapp_official: { messages_logged: logs.length, sent, failed, templates_count: (tmplRes.data || []).length },
          whatsapp_unofficial: { instances: instRes.data || [], recent_chats_count: (chatsRes.data || []).length, recent_chats: (chatsRes.data || []).slice(0, 10) }
        });
      }

      if (domain === 'email_broadcast') {
        const [bRes, rRes] = await Promise.all([
          safeTenantQuery(supabase, 'crm_broadcasts', 'name, channel, status, created_at', ctx, (q) => q.order('created_at', { ascending: false }).limit(30)),
          safeTenantQuery(supabase, 'crm_broadcast_recipients', 'status', ctx, (q) => q.limit(500))
        ]);
        return JSON.stringify({
          broadcasts_count: (bRes.data || []).length,
          recent_broadcasts: (bRes.data || []).slice(0, 15),
          recipients_logged: (rRes.data || []).length
        });
      }

      if (domain === 'erp_inventory') {
        const [txRes, resvRes] = await Promise.all([
          safeTenantQuery(supabase, 'quantity_transactions', 'transaction_ref_code, item_code, quantity, transaction_type, created_at', ctx, (q) => q.order('created_at', { ascending: false }).limit(50)),
          safeTenantQuery(supabase, 'inventory_reservations', 'item_code, quantity, status, created_at', ctx, (q) => q.limit(50))
        ]);
        return JSON.stringify({
          note: 'Standalone MRP System, MRP Against, and Joining Process UI modules are currently under development (Coming Soon), while ERP Quantity Ledger & Inventory Reservations are active.',
          quantity_transactions_count: (txRes.data || []).length,
          recent_transactions: (txRes.data || []).slice(0, 15),
          inventory_reservations_count: (resvRes.data || []).length
        });
      }

      if (domain === 'workflows') {
        const [defRes, instRes, wiRes] = await Promise.all([
          safeTenantQuery(supabase, 'workflow_definitions', 'workflow_name, status, planning_mode, is_deleted', ctx),
          safeTenantQuery(supabase, 'workflow_instances', 'status, created_at', ctx, (q) => q.limit(200)),
          safeTenantQuery(supabase, 'stage_work_items', 'work_item_code, status, created_at', ctx, (q) => q.limit(200))
        ]);
        const activeDefs = (defRes.data || []).filter(d => !d.is_deleted);
        return JSON.stringify({
          total_workflows: activeDefs.length,
          workflows: activeDefs.slice(0, 20),
          workflow_instances_count: (instRes.data || []).length,
          stage_work_items_count: (wiRes.data || []).length
        });
      }

      if (domain === 'products_holidays_branches') {
        const [prodRes, branchRes, holRes] = await Promise.all([
          safeTenantQuery(supabase, 'tenant_products', 'name, category, sub_category, price, is_active', ctx, (q) => q.limit(200)),
          safeTenantQuery(supabase, 'tenant_branches', 'branch_code, branch_name, location_type, is_active', ctx, (q) => q.limit(100)),
          safeTenantQuery(supabase, 'holiday_master', 'date, name, type, branch_name, is_holiday', ctx, (q) => q.order('date', { ascending: true }))
        ]);

        let holidays = holRes.data || [];
        if (holidays.length === 0) {
          const jsonHol = await readJsonFallback('company_holidays', []);
          holidays = (Array.isArray(jsonHol) ? jsonHol : []).filter(h => rowMatchesWorkspace(h, ctx.tenant));
        }
        const products = (prodRes.data && prodRes.data.length > 0) ? prodRes.data : PRODUCT_GROUPS;
        const today = getTodayIstDate();
        return JSON.stringify({
          products_count: products.length,
          products_sample: products.slice(0, 40),
          branches: branchRes.data || [],
          upcoming_holidays: holidays.filter(h => h.date >= today && h.is_holiday !== false).slice(0, 15),
          all_holidays_count: holidays.length
        });
      }

      if (domain === 'active_sessions') {
        if (!ctx.isAdmin && !ctx.isManagerOrHod) {
          return JSON.stringify({ error: 'Only Admins or Reporting Managers can view live login sessions.' });
        }
        const { data: sessRows } = await safeTenantQuery(
          supabase,
          'user_sessions',
          'user_id, email, emp_name, platform, status, last_active_at, login_at, company, tenant_id',
          ctx,
          (q) => q.order('last_active_at', { ascending: false }).limit(200)
        );
        const scopedSessions = (sessRows || []).filter(s => ctx.matchesScopedIdentity(s, scope, { userIds: ['user_id'], emails: ['email'], names: ['emp_name'] }));
        const activeOnes = scopedSessions.filter(s => String(s.status || '').toUpperCase() === 'ACTIVE');
        return JSON.stringify({
          active_sessions_count: activeOnes.length,
          recent_sessions: activeOnes.slice(0, 30).map(s => ({
            emp_name: s.emp_name || s.email,
            platform: s.platform || 'Web',
            login_ist: formatIstDateTime(s.login_at),
            last_active_ist: formatIstDateTime(s.last_active_at)
          }))
        });
      }

      if (domain === 'integrations') {
        const [connRes, jobsRes] = await Promise.all([
          safeTenantQuery(supabase, 'integration_connections', 'provider, connection_name, status, last_synced_at', ctx, (q) => q.limit(50)),
          safeTenantQuery(supabase, 'integration_jobs', 'provider, status, processed_count, created_at', ctx, (q) => q.order('created_at', { ascending: false }).limit(30))
        ]);
        return JSON.stringify({
          connections: connRes.data || [],
          recent_sync_jobs: (jobsRes.data || []).slice(0, 15)
        });
      }

      if (domain === 'saas_master') {
        if (!ctx.isMasterAdmin) {
          return JSON.stringify({ error: 'Access denied: SaaS Master data is restricted to Master Admins only.' });
        }
        const [tenantsRes, subsRes, pubRes] = await Promise.all([
          supabase.from('tenants').select('tenant_code, name, status, created_at'),
          supabase.from('tenant_subscriptions').select('tenant_id, plan_code, status, current_period_end'),
          supabase.from('user_roles').select('user_id', { count: 'exact', head: true }).eq('role', 'customer')
        ]);
        return JSON.stringify({
          tenants: tenantsRes.data || [],
          subscriptions: subsRes.data || [],
          public_chat_customers_count: pubRes.count || 0
        });
      }
    }

    // ---------- SAFE WRITE / ACTION TOOLS ----------

    // 25. Create Delegation Task Action
    if (toolName === 'create_delegation_task_action') {
      if (!ctx.canWriteModule('delegation')) {
        return JSON.stringify({ error: 'You do not have write permission to assign delegation tasks.' });
      }
      const query = String(args.assigned_to_query || '').trim().toLowerCase();
      const matches = (ctx.activeWorkspaceEmployees || []).filter(u =>
        String(u.emp_name || '').toLowerCase().includes(query) ||
        String(u.email || '').toLowerCase() === query ||
        String(u.emp_id || '').toLowerCase() === query
      );

      if (matches.length === 0) {
        return JSON.stringify({ status: 'clarification_needed', message: `No active employee found matching "${args.assigned_to_query}". Please verify the exact name or email.` });
      }
      if (matches.length > 1) {
        return JSON.stringify({
          status: 'clarification_needed',
          message: `Multiple employees matched "${args.assigned_to_query}". Ask the user which one they mean:`,
          candidates: matches.slice(0, 8).map(m => ({ emp_name: m.emp_name, email: m.email, emp_id: m.emp_id, department: m.emp_department }))
        });
      }

      const assignee = matches[0];
      const deadlineIso = parseIstDeadline(args.deadline_ist);
      if (!deadlineIso) {
        return JSON.stringify({ status: 'clarification_needed', message: 'Could not understand the deadline date/time. Please specify in YYYY-MM-DD format.' });
      }

      const result = await createDelegationTask({
        title: args.title,
        description: args.description || '',
        priority: normalizeDelegationPriority(args.priority || DEFAULT_DELEGATION_PRIORITY),
        category: args.category || DEFAULT_DELEGATION_CATEGORY,
        delegated_by_id: ctx.user.userId,
        delegated_by_name: ctx.user.name,
        delegated_by_email: ctx.user.email,
        assigned_to_id: assignee.user_id,
        assigned_to_name: assignee.emp_name || assignee.email,
        assigned_to_email: assignee.email,
        assigned_to_department: assignee.emp_department || 'General',
        deadline: deadlineIso
      }, ctx.tenant.dbTenantId);

      if (!result.success) return JSON.stringify({ status: 'failed', error: result.error });
      return JSON.stringify({
        status: 'created',
        task_code: result.data?.task_code,
        title: result.data?.title,
        assigned_to: assignee.emp_name,
        priority: result.data?.priority,
        deadline_ist: formatIstDateTime(deadlineIso)
      });
    }

    // 26. Create Task Planner Action
    if (toolName === 'create_task_planner_action') {
      if (!ctx.canWriteModule('task_planner')) {
        return JSON.stringify({ error: 'You do not have permission to add Task Planner items.' });
      }
      const res = await createTaskPlannerItem({
        tenant_code: ctx.tenant.tenantCode,
        employee_id: ctx.user.userId,
        employee_name: ctx.user.name,
        employee_email: ctx.user.email,
        department: ctx.user.department,
        title: args.title,
        description: args.description || '',
        planned_date: args.planned_date || getTodayIstDate(),
        time_slot_start: args.time_slot_start || null,
        time_slot_end: args.time_slot_end || null,
        estimated_minutes: args.estimated_minutes || 30,
        priority: args.priority || 'IMPORTANT_NOT_URGENT',
        requested_by_channel: 'AI_ASSISTANT'
      }, ctx.tenant.dbTenantId);

      if (!res.success) return JSON.stringify({ status: 'failed', error: res.error });
      return JSON.stringify({
        status: 'created',
        title: res.data?.title,
        planned_date: res.data?.planned_date,
        priority: res.data?.priority
      });
    }

    // 27. Add Lead Note & Follow-up Action
    if (toolName === 'add_lead_note_and_followup_action') {
      if (!ctx.canWriteModule('leads')) {
        return JSON.stringify({ error: 'You do not have edit permission on Leads.' });
      }
      if (!args.note_text && !args.follow_up_date) {
        return JSON.stringify({ status: 'clarification_needed', message: 'Provide either note_text or follow_up_date to update the lead.' });
      }

      const q = String(args.lead_query || '').trim();
      const lRes = await safeTenantQuery(
        supabase,
        'leads',
        'id, lead_ref_id, name, company, phone, assigned_to, entry_by, follow_up_date, tenant_id, our_company',
        ctx,
        (query) => query.or(`lead_ref_id.ilike.%${q}%,phone.ilike.%${q}%,company.ilike.%${q}%,name.ilike.%${q}%`).limit(15)
      );

      const candidates = (lRes.data || []).filter(l => leadMatchesScope(l, ctx, ctx.maxScope));
      if (candidates.length === 0) {
        return JSON.stringify({ status: 'clarification_needed', message: `No permitted lead found matching "${q}".` });
      }
      if (candidates.length > 1) {
        const exact = candidates.find(l => String(l.lead_ref_id || '').toLowerCase() === q.toLowerCase() || String(l.phone || '').includes(q));
        if (!exact) {
          return JSON.stringify({
            status: 'clarification_needed',
            message: `Multiple leads matched "${q}". Ask the user to confirm by Lead Ref ID or phone:`,
            matching_leads: candidates.slice(0, 8).map(l => ({ lead_ref_id: l.lead_ref_id, company: l.company, name: l.name, phone: l.phone }))
          });
        }
        candidates.splice(0, candidates.length, exact);
      }

      const targetLead = candidates[0];
      if (args.note_text) {
        const { error: nErr } = await supabase.from('lead_notes').insert({
          lead_id: targetLead.id,
          note_text: String(args.note_text).trim(),
          created_by: ctx.user.name || ctx.user.email
        });
        if (nErr) throw nErr;
      }

      if (args.follow_up_date && /^\d{4}-\d{2}-\d{2}$/.test(args.follow_up_date)) {
        const { error: uErr } = await supabase
          .from('leads')
          .update({ follow_up_date: args.follow_up_date })
          .eq('id', targetLead.id);
        if (uErr) throw uErr;
      }

      try {
        await logAuditAction({
          action: args.follow_up_date ? 'Set Follow-up' : 'Add Lead Note',
          target: `AI Assistant updated lead "${targetLead.company || targetLead.name}" (${targetLead.lead_ref_id || 'Lead'})${args.follow_up_date ? ` follow-up: ${args.follow_up_date}` : ''}`,
          userEmail: ctx.user.email,
          userName: ctx.user.name
        });
      } catch (_) {}

      return JSON.stringify({
        status: 'updated',
        lead_ref_id: targetLead.lead_ref_id,
        company: targetLead.company || targetLead.name,
        note_added: Boolean(args.note_text),
        follow_up_date: args.follow_up_date || targetLead.follow_up_date || null
      });
    }

    // 28. Create Instant Complaint Action
    if (toolName === 'create_instant_complaint_action') {
      if (!ctx.canWriteModule('channel_ops')) {
        return JSON.stringify({ error: 'You do not have permission to create complaint tickets.' });
      }

      let linkedPartyId = null;
      if (args.party_search) {
        const pq = String(args.party_search).trim();
        const pRes = await safeTenantQuery(supabase, 'party_master', 'id, party_name, party_code, tenant_id', ctx, (q) =>
          q.or(`party_name.ilike.%${pq}%,party_code.ilike.%${pq}%`).limit(5)
        );
        if (pRes.data?.length === 1) linkedPartyId = pRes.data[0].id;
      }

      const res = await createComplaintTicketDirect({
        party_id: linkedPartyId,
        complaint_type: linkedPartyId ? 'CHANNEL_PARTNER' : 'END_CUSTOMER',
        customer_name: args.customer_name,
        customer_phone: args.customer_phone || '',
        complaint_source: 'AI_ASSISTANT',
        category: args.category || 'SERVICE_ISSUES',
        priority: args.priority || 'MEDIUM',
        issue_description: args.issue_description,
        assigned_department: args.assigned_department || 'QUALITY_ASSURANCE',
        assigned_employee_name: ctx.user.name
      }, ctx.tenant.dbTenantId);

      if (!res.success) return JSON.stringify({ status: 'failed', error: res.error });
      return JSON.stringify({
        status: 'created',
        ticket_number: res.ticket?.ticket_number,
        stage: 'C01',
        priority: res.ticket?.priority,
        category: res.ticket?.category,
        sla_deadline_ist: formatIstDateTime(res.ticket?.sla_deadline)
      });
    }

    // 29. Initiate Outbound Call or Open CRM Softphone
    if (toolName === 'initiate_crm_softphone_call_action') {
      if (!ctx.user?.isApproved) {
        return JSON.stringify({ error: 'Only approved workspace users can initiate CRM Softphone calls.' });
      }

      const rawTarget = String(args.target_query || '').trim();
      const mode = args.action_mode === 'open' ? 'open' : 'dial';
      const directPhone = extractDirectPhoneFromQuery(rawTarget);

      // Pure Open Softphone request (without number/contact target)
      if (!directPhone && ['open', 'softphone', 'crm softphone', 'dialer', ''].includes(rawTarget.toLowerCase())) {
        ctx.pushClientAction?.({ type: 'crm_softphone_open', phoneNumber: '' });
        return JSON.stringify({
          status: 'softphone_opened',
          message: 'CRM Softphone widget has been opened on screen.'
        });
      }

      // Direct 10-digit Indian phone number dial
      if (directPhone) {
        let matchedName = null;
        let matchedSource = null;

        try {
          const matchedEmp = (ctx.workspaceUsers || []).find((u) => {
            const nums = [u.emp_mobile, u.emp_alt_mobile, u.module_access?.emp_alt_mobile]
              .flatMap((v) => extractIndianPhonesFromValue(v));
            return nums.includes(directPhone);
          });
          if (matchedEmp) {
            matchedName = matchedEmp.emp_name || matchedEmp.email;
            matchedSource = 'Team Employee';
          }

          if (!matchedName && ctx.canViewModule('leads')) {
            const leadRes = await safeTenantQuery(
              supabase,
              'leads',
              '*',
              ctx,
              (q) => q.or(`phone.ilike.%${directPhone}%,cp1_mobile_1.ilike.%${directPhone}%,business_contact_1.ilike.%${directPhone}%`).limit(10)
            );
            const matchedLead = (leadRes.data || []).find((l) => leadMatchesScope(l, ctx, ctx.maxScope));
            if (matchedLead) {
              matchedName = matchedLead.company || matchedLead.name || matchedLead.cp1_name || matchedLead.lead_ref_id;
              matchedSource = 'Lead';
            }
          }

          if (!matchedName && (ctx.canViewModule('party') || ctx.canViewModule('channel_ops'))) {
            const partyRes = await safeTenantQuery(
              supabase,
              'party_master',
              '*',
              ctx,
              (q) => q.or(`primary_mobile.ilike.%${directPhone}%,business_nature.ilike.%${directPhone}%`).limit(10)
            );
            const matchedParty = (partyRes.data || [])[0];
            if (matchedParty) {
              matchedName = matchedParty.party_name || matchedParty.party_code;
              matchedSource = 'Party Master';
            }
          }
        } catch (_) {}

        ctx.pushClientAction?.({
          type: mode === 'open' ? 'crm_softphone_open' : 'crm_softphone_call',
          phoneNumber: directPhone,
          contactName: matchedName || null,
          source: matchedSource || 'Direct Dial'
        });

        return JSON.stringify({
          status: mode === 'open' ? 'softphone_opened' : 'dialing_initiated',
          phone_number: `+91 ${directPhone}`,
          contact_name: matchedName || 'Direct Number',
          source: matchedSource || 'Direct Dial'
        });
      }

      // Name / Company / Code lookup across permitted workspace modules
      const searchName = cleanCallContactQuery(rawTarget) || rawTarget;
      const safeQ = searchName.replace(/[%_,().]/g, ' ').replace(/\s+/g, ' ').trim();
      const qLower = safeQ.toLowerCase();

      if (!safeQ) {
        ctx.pushClientAction?.({ type: 'crm_softphone_open', phoneNumber: '' });
        return JSON.stringify({
          status: 'clarification_needed',
          message: 'Ask the user whose name or 10-digit mobile number to call.'
        });
      }

      const scoreMatch = (candidateText) => {
        const t = String(candidateText || '').trim().toLowerCase();
        if (!t) return 0;
        if (t === qLower) return 100;
        if (t.split(/\s+/)[0] === qLower || t.startsWith(`${qLower} `)) return 90;
        if (t.includes(qLower)) return 70;
        const words = qLower.split(/\s+/).filter((w) => w.length >= 2);
        if (words.length > 1 && words.every((w) => t.includes(w))) return 65;
        return 0;
      };

      const foundMap = new Map();
      const missingPhoneContacts = [];

      const addCandidate = (phone, name, source, detail, score) => {
        if (!phone || !name) return;
        const existing = foundMap.get(phone);
        if (!existing || score > existing.score) {
          foundMap.set(phone, { phone, name: String(name).trim(), source, detail: detail || '', score });
        }
      };

      await Promise.all([
        // 1. Workspace Employees + Telephony Agent Landing Numbers
        (async () => {
          const agentLandingMap = new Map();
          try {
            const { data: taRows } = await supabase
              .from('telephony_agents')
              .select('user_id, user_landing_mobile');
            (taRows || []).forEach((r) => {
              const p = normalizeIndianPhone10(r.user_landing_mobile);
              if (r.user_id && p) agentLandingMap.set(String(r.user_id), p);
            });
          } catch (_) {}

          (ctx.workspaceUsers || []).forEach((u) => {
            if (!u.is_approved) return;
            const emailLocal = String(u.email || '').split('@')[0];
            const bestScore = Math.max(
              scoreMatch(u.emp_name),
              scoreMatch(u.emp_id),
              scoreMatch(emailLocal)
            );
            if (bestScore <= 0) return;

            const phones = Array.from(new Set([
              ...extractIndianPhonesFromValue(u.emp_mobile),
              ...extractIndianPhonesFromValue(u.emp_alt_mobile),
              ...extractIndianPhonesFromValue(u.module_access?.emp_alt_mobile),
              agentLandingMap.get(String(u.user_id))
            ].filter(Boolean)));

            if (phones.length > 0) {
              phones.forEach((p, idx) => {
                addCandidate(
                  p,
                  u.emp_name || emailLocal,
                  'Team Employee',
                  u.emp_department || u.role || '',
                  idx === 0 ? bestScore : bestScore - 1
                );
              });
            } else {
              missingPhoneContacts.push({
                name: u.emp_name || emailLocal,
                source: 'Team Employee',
                detail: u.emp_department || u.role || ''
              });
            }
          });
        })(),

        // 2. Leads
        (async () => {
          if (!ctx.canViewModule('leads')) return;
          try {
            const lRes = await safeTenantQuery(
              supabase,
              'leads',
              '*',
              ctx,
              (q) => q.or(`name.ilike.%${safeQ}%,company.ilike.%${safeQ}%,lead_ref_id.ilike.%${safeQ}%,cp1_name.ilike.%${safeQ}%`).limit(30)
            );
            (lRes.data || [])
              .filter((l) => leadMatchesScope(l, ctx, ctx.maxScope))
              .forEach((l) => {
                const bestScore = Math.max(
                  scoreMatch(l.name),
                  scoreMatch(l.company),
                  scoreMatch(l.cp1_name),
                  scoreMatch(l.lead_ref_id)
                );
                if (bestScore <= 0) return;

                const phones = Array.from(new Set([
                  l.phone,
                  l.cp1_mobile_1,
                  l.cp1_mobile_2,
                  l.cp1_alt_1,
                  l.cp2_mobile_1,
                  l.cp3_mobile_1,
                  l.business_contact_1,
                  l.business_contact_2
                ].flatMap((v) => extractIndianPhonesFromValue(v))));

                const displayName = l.company && l.name && l.company.toLowerCase() !== l.name.toLowerCase()
                  ? `${l.name} (${l.company})`
                  : (l.company || l.name || l.cp1_name || l.lead_ref_id);

                if (phones.length > 0) {
                  phones.forEach((p, idx) => {
                    addCandidate(p, displayName, 'Lead', l.lead_ref_id || '', idx === 0 ? bestScore : bestScore - 1);
                  });
                } else {
                  missingPhoneContacts.push({ name: displayName, source: 'Lead', detail: l.lead_ref_id || '' });
                }
              });
          } catch (_) {}
        })(),

        // 3. Party Master & Party Contacts
        (async () => {
          if (!ctx.canViewModule('party') && !ctx.canViewModule('channel_ops')) return;
          try {
            const [pRes, pcRes] = await Promise.all([
              safeTenantQuery(
                supabase,
                'party_master',
                '*',
                ctx,
                (q) => q.or(`party_name.ilike.%${safeQ}%,party_code.ilike.%${safeQ}%,business_nature.ilike.%${safeQ}%`).limit(25)
              ),
              supabase
                .from('party_contacts')
                .select('party_id, contact_name, primary_mobile, alternate_mobile')
                .ilike('contact_name', `%${safeQ}%`)
                .limit(20)
                .then((r) => r)
                .catch(() => ({ data: [] }))
            ]);

            const matchedPartyIds = new Set((pRes.data || []).map((p) => p.id).filter(Boolean));
            const extraPartyIds = Array.from(new Set(
              (pcRes.data || []).map((c) => c.party_id).filter((id) => id && !matchedPartyIds.has(id))
            ));

            let allParties = [...(pRes.data || [])];
            if (extraPartyIds.length > 0) {
              const { data: extraRows } = await supabase
                .from('party_master')
                .select('*')
                .in('id', extraPartyIds);
              allParties = allParties.concat((extraRows || []).filter((p) => rowMatchesWorkspace(p, ctx)));
            }

            const partyById = new Map(allParties.map((p) => [p.id, p]));
            allParties.forEach((p) => {
              const meta = parsePartyMeta(p.business_nature);
              const bestScore = Math.max(
                scoreMatch(p.party_name),
                scoreMatch(p.party_code),
                scoreMatch(meta.contact_person_name_1),
                scoreMatch(meta.owner_name)
              );
              if (bestScore <= 0) return;

              const phones = Array.from(new Set([
                p.primary_mobile,
                meta.primary_mobile,
                meta.contact_mobile_1_1,
                meta.contact_mobile_2_1,
                meta.biz_contact_no_1,
                meta.biz_contact_no_2
              ].flatMap((v) => extractIndianPhonesFromValue(v))));

              if (phones.length > 0) {
                phones.forEach((phone, idx) => {
                  addCandidate(phone, p.party_name || p.party_code, 'Party Master', p.party_code || '', idx === 0 ? bestScore : bestScore - 1);
                });
              } else {
                missingPhoneContacts.push({ name: p.party_name || p.party_code, source: 'Party Master', detail: p.party_code || '' });
              }
            });

            (pcRes.data || []).forEach((c) => {
              const parent = partyById.get(c.party_id);
              if (!parent) return;
              const sc = scoreMatch(c.contact_name);
              if (sc <= 0) return;
              const phones = [
                ...extractIndianPhonesFromValue(c.primary_mobile),
                ...extractIndianPhonesFromValue(c.alternate_mobile)
              ];
              const label = parent.party_name ? `${c.contact_name} (${parent.party_name})` : c.contact_name;
              phones.forEach((phone, idx) => {
                addCandidate(phone, label, 'Party Contact', parent.party_code || '', idx === 0 ? sc : sc - 1);
              });
            });
          } catch (_) {}
        })(),

        // 4. End Customers
        (async () => {
          if (!ctx.canViewModule('party') && !ctx.canViewModule('channel_ops')) return;
          try {
            const ecRes = await safeTenantQuery(
              supabase,
              'end_customers',
              '*',
              ctx,
              (q) => q.or(`customer_name.ilike.%${safeQ}%,customer_code.ilike.%${safeQ}%`).limit(20)
            );
            let ecs = ecRes.data || [];
            if (ecs.length === 0) {
              const jsonEc = await readJsonFallback('end_customers', {});
              ecs = Array.isArray(jsonEc?.[ctx.tenant.tenantCode]) ? jsonEc[ctx.tenant.tenantCode] : [];
            }
            ecs.forEach((c) => {
              const cname = c.customer_name || c.name;
              const sc = Math.max(scoreMatch(cname), scoreMatch(c.customer_code));
              if (sc <= 0) return;
              const phones = [
                ...extractIndianPhonesFromValue(c.phone),
                ...extractIndianPhonesFromValue(c.mobile)
              ];
              phones.forEach((p, idx) => {
                addCandidate(p, cname, 'End Customer', c.customer_code || c.city || '', idx === 0 ? sc : sc - 1);
              });
            });
          } catch (_) {}
        })(),

        // 5. Recruiter Candidates
        (async () => {
          if (!ctx.canViewModule('recruiter')) return;
          try {
            const candRes = await safeTenantQuery(
              supabase,
              'recruitment_candidates',
              'name, candidate_code, phone, tenant_id',
              ctx,
              (q) => q.or(`name.ilike.%${safeQ}%,candidate_code.ilike.%${safeQ}%`).limit(15)
            );
            (candRes.data || []).forEach((c) => {
              const sc = Math.max(scoreMatch(c.name), scoreMatch(c.candidate_code));
              if (sc <= 0) return;
              extractIndianPhonesFromValue(c.phone).forEach((p) => {
                addCandidate(p, c.name, 'Candidate', c.candidate_code || '', sc);
              });
            });
          } catch (_) {}
        })()
      ]);

      const matches = Array.from(foundMap.values()).sort((a, b) => b.score - a.score);

      if (matches.length === 0) {
        if (missingPhoneContacts.length > 0) {
          return JSON.stringify({
            status: 'no_phone_on_profile',
            query: searchName,
            matched_profiles_without_phone: missingPhoneContacts.slice(0, 5),
            message: 'Contact profile was found in CRM, but no valid 10-digit Indian mobile number is saved on their profile.'
          });
        }
        return JSON.stringify({
          status: 'not_found',
          query: searchName,
          message: `No employee, lead, party/dealer, or customer found matching "${searchName}" in your permitted workspace scope.`
        });
      }

      if (matches.length === 1 || (matches[0].score === 100 && matches[1].score < 95)) {
        const winner = matches[0];
        ctx.pushClientAction?.({
          type: mode === 'open' ? 'crm_softphone_open' : 'crm_softphone_call',
          phoneNumber: winner.phone,
          contactName: winner.name,
          source: winner.source
        });
        return JSON.stringify({
          status: mode === 'open' ? 'softphone_opened' : 'dialing_initiated',
          contact_name: winner.name,
          source: winner.source,
          detail: winner.detail || null,
          phone_number: `+91 ${winner.phone}`
        });
      }

      ctx.pushClientAction?.({
        type: 'crm_softphone_candidates',
        candidates: matches.slice(0, 6)
      });
      return JSON.stringify({
        status: 'clarification_needed',
        message: `Multiple contacts matched "${searchName}". Show them clearly and ask the user which one to call (they can also click the Call button below).`,
        candidates: matches.slice(0, 6).map((m) => ({
          name: m.name,
          source: m.source,
          detail: m.detail || '',
          phone_number: `+91 ${m.phone}`
        }))
      });
    }

    return JSON.stringify({ error: `Tool "${toolName}" not found` });
  } catch (err) {
    return JSON.stringify({ status: 'unavailable_or_empty', error: err.message });
  }
}
