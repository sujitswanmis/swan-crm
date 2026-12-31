/**
 * Single source of truth for ordering Permission Matrix & Role Template sections/modules
 * 1:1 with the left sidebar navigation in CRMContainer.jsx.
 *
 * Pure UI display ordering only — never changes module IDs, sub-item IDs, or stored permissions.
 */

export const SIDEBAR_MATRIX_SECTIONS = [
  { id: 'core_dashboards', label: 'Core Features & Dashboards', moduleIds: ['home', 'analytics'] },
  { id: 'ai_chatbot', label: 'AI Chatbot', category: 'AI Chatbot', moduleIds: ['new_swan_ai', 'aiadmin', 'aiknowledgebase'] },
  { id: 'call_center', label: 'Call Center', category: 'Call Center', moduleIds: ['callcenter', 'call_contacts', 'calladmin', 'aicallcenter'] },
  { id: 'daily_operations', label: 'Daily Operations & Field Apps', moduleIds: ['attendance', 'checklist', 'delegation', 'task_planner', 'field_force'] },
  { id: 'sales', label: 'Sales Department', category: 'Sales', moduleIds: ['registration', 'report', 'leads', 'party', 'channel_ops', 'location_master', 'sales_target_locations'] },
  { id: 'purchase', label: 'Purchase Department', category: 'Purchase', moduleIds: ['vendor_management', 'mrp', 'mrp_against'] },
  { id: 'finance', label: 'Finance Department', category: 'Finance', moduleIds: ['finance_gst'] },
  { id: 'human_resource', label: 'Human Resource Department', category: 'Human Resource', moduleIds: ['recruiter', 'joining', 'payroll'] },
  { id: 'operations_admin', label: 'Operations & Admin Department', category: 'Operations & Admin', moduleIds: ['compliance_assets', 'visitor_gate_pass'] },
  { id: 'user_management', label: 'User Management', category: 'User Management', moduleIds: ['user_management_new'] },
  { id: 'workflow_builder', label: 'Workflow Builder', category: 'Workflow Builder', moduleIds: ['workplace'] },
  { id: 'communication_center', label: 'Communication Center', category: 'Communication Center', moduleIds: ['whatsapp_official', 'whatsapp_unofficial', 'sms_config', 'rcs_config', 'email_config'] },
  { id: 'system', label: 'System Department', category: 'System', moduleIds: ['team'] },
  { id: 'settings', label: 'Settings', category: 'Settings', moduleIds: ['settings'] },
  { id: 'master_admin', label: 'Master Admin', category: 'Master Admin', moduleIds: ['config_master', 'saas_master', 'public_users', 'admin_message_config', 'offline_rule'] }
];

const UNPREFIXED_CATEGORIES = new Set([
  'AI Chatbot',
  'Call Center',
  'Communication Center',
  'Workflow Builder',
  'Settings',
  'Master Admin',
  'User Management'
]);

export function formatFallbackCategoryLabel(category) {
  const cat = category || 'General';
  if (cat === 'General') return 'Core Features & Dashboards';
  if (UNPREFIXED_CATEGORIES.has(cat)) return cat;
  return `${cat} Department`;
}

export function getMatrixSectionLabel(module) {
  const id = module?.id;
  if (id) {
    const byId = SIDEBAR_MATRIX_SECTIONS.find(section => section.moduleIds?.includes(id));
    if (byId) return byId.label;
  }
  const cat = module?.category || 'General';
  const byCategory = SIDEBAR_MATRIX_SECTIONS.find(section => section.category === cat);
  if (byCategory) return byCategory.label;
  return formatFallbackCategoryLabel(cat);
}

export function groupModulesBySidebarOrder(modules = []) {
  const list = Array.isArray(modules) ? modules : [];
  const placed = new Set();
  const byId = new Map();
  for (const mod of list) {
    if (mod?.id && !byId.has(mod.id)) {
      byId.set(mod.id, mod);
    }
  }

  const sections = [];

  for (const section of SIDEBAR_MATRIX_SECTIONS) {
    const sectionModules = [];

    if (Array.isArray(section.moduleIds)) {
      for (const id of section.moduleIds) {
        const mod = byId.get(id);
        if (mod && !placed.has(mod)) {
          sectionModules.push(mod);
          placed.add(mod);
        }
      }
    }

    if (section.category) {
      for (const mod of list) {
        if (!placed.has(mod) && (mod?.category || 'General') === section.category) {
          sectionModules.push(mod);
          placed.add(mod);
        }
      }
    }

    if (sectionModules.length > 0) {
      sections.push({
        id: section.id,
        label: section.label,
        modules: sectionModules
      });
    }
  }

  // Fallback for any future/unmapped modules so nothing is ever dropped
  const fallbackBuckets = new Map();
  for (const mod of list) {
    if (placed.has(mod)) continue;
    const cat = mod?.category || 'General';
    if (!fallbackBuckets.has(cat)) {
      fallbackBuckets.set(cat, []);
    }
    fallbackBuckets.get(cat).push(mod);
    placed.add(mod);
  }

  for (const [cat, bucket] of fallbackBuckets.entries()) {
    sections.push({
      id: `cat:${cat}`,
      label: formatFallbackCategoryLabel(cat),
      modules: bucket
    });
  }

  return sections;
}
