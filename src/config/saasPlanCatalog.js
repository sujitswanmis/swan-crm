// Separate from the legacy tenant catalog. These are initial M1 preview values only.
export const PLAN_CYCLES = [
  { name: 'Monthly', months: 1, discount: 0 },
  { name: 'Quarterly', months: 3, discount: 5 },
  { name: 'Half-yearly', months: 6, discount: 10 },
  { name: 'Yearly', months: 12, discount: 20 },
];

export const PLAN_FEATURES = [
  ['SMART_CHECKLIST', 'Smart Checklist', 99, 1],
  ['TASK_DELEGATION', 'Task Delegation', 99, 2],
  ['TASK_PLANNER', 'Task Planner', 99, 2],
  ['ATTENDANCE', 'Normal Attendance', 99, 1],
  ['FIELD_FORCE', 'Field Force & live GPS', 149, 8],
  ['RECRUITER', 'Recruiter / ATS', 149, 8],
  ['PAYROLL_SALARY', 'Payroll & Salary', 149, 9],
  ['PARTY_MASTER', 'Party Master', 99, 4],
  ['LEADS_ONLY', 'Lead Management', 199, 3],
  ['CALLING_STANDALONE', 'Cloud Calling', 249, 5],
  ['LEADS_WITH_CALLING', 'Leads + Calling', 399, 5],
  ['WHATSAPP_OFFICIAL', 'WhatsApp Official', 99, 5],
  ['DAILY_ORDER_FOLLOWUP', 'Daily Order Follow-up', 149, 6],
  ['MONTHLY_PARTY_FEEDBACK', 'Monthly Party Feedback', 79, 6],
  ['COMPLAINT_MANAGEMENT', 'Complaints', 99, 7],
  ['END_CUSTOMER_MASTER', 'End Customers', 79, 7],
  ['COMPLIANCE_ASSETS', 'Compliance & Assets', 99, 9],
  ['FINANCE_GST', 'Billing & GST', 299, 10],
  ['AI_SUITE', 'AI Chat & RAG', 199, 10],
  ['AI_VOICE_CALL_CENTER', 'AI Voice Call Center', 399, 10],
  ['GEO', 'Geo Attendance', 49, 4],
  ['ROLES', 'Roles & Permissions', 49, 3, 'company'],
  ['HIERARCHY', 'Org Hierarchy', 49, 4, 'company'],
  ['AUDIT', 'Audit & Sessions', 49, 6, 'company'],
  ['STAGES', 'Stage views', 49, 5],
  ['DASHBOARDS', 'Module dashboards', 49, 6],
  ['BASIC', 'Basic Analytics', 49, 5],
  ['FULL', 'Full Analytics & Scorecard', 99, 6],
].map(([code, label, rate, tier, unit = 'user'], i) => ({
  code, label, rate, tier, unit, kind: i < 20 ? 'module' : 'control',
}));

export const ACCESS_MODES = ['included', 'addon', 'locked', 'read_only', 'limited'];
export const BASE_ACCESS = [
  'Home, Team & Basic Settings', 'User Manage (authorised admins)',
  'Location Master (view and request, Master Admin edit)', 'All stages for licensed modules',
];

export function createPlanCatalog() {
  const limits = [1, 2, 3, 5, 10, 15, 25, 50, 100, null];
  const names = ['Lite', 'Starter', 'Plus', 'Pro', 'Pro+', 'Growth', 'Growth+', 'Ultra', 'Ultra+', 'Infinite'];
  return {
    plans: names.map((name, index) => ({
      id: name.toLowerCase().replace('+', '_plus'), name, rate: index === 9 ? 1199 : index * 100 + 99,
      branches: limits[index], status: 'active', visibility: 'public', badge: '', trial: index < 4,
      access: Object.fromEntries(PLAN_FEATURES.map(({ code, tier }) => [code, index + 1 >= tier ? 'included' : 'addon'])),
    })),
    rates: Object.fromEntries(PLAN_FEATURES.map(({ code, rate }) => [code, rate])),
    packs: { 1: 49, 5: 199, 10: 349, 25: 599, unlimited: 999 },
    setup: 1999,
  };
}
