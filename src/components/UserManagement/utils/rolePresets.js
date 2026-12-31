/**
 * Predefined Role Profiles & Permission Templates for SuPuja Workplace
 */

import { INTEGRATION_TABS, CONFIG_MASTER_PAGES } from '../../../config/integrationsConfig.js';
import { WHATSAPP_LOG_VIEW_IDS } from '../../../config/whatsappMessageLogsConfig.js';

const contactAccess = { view: false, add: false, edit: false, delete: false };
const adminContactAccess = { view: true, add: true, edit: true, delete: true };
const COMPLIANCE_ASSETS_PRESET_SUB_ITEMS = {
  dashboard: { view: true, add: true, edit: true, delete: false },
  compliance_vault: { view: true, add: true, edit: true, delete: false },
  contracts_renewals: { view: true, add: true, edit: true, delete: false },
  alerts_calendar: { view: true, add: true, edit: true, delete: false },
  assets_register: { view: true, add: true, edit: true, delete: false },
  asset_custody: { view: true, add: true, edit: true, delete: false },
  maintenance_logs: { view: true, add: true, edit: true, delete: false },
  audit_export: { view: true, add: true, edit: true, delete: false }
};
const VENDOR_MANAGEMENT_PRESET_SUB_ITEMS = {
  dashboard: { view: true, add: true, edit: true, delete: false },
  materials: { view: true, add: true, edit: true, delete: false },
  vendors: { view: true, add: true, edit: true, delete: false },
  rate_cards: { view: true, add: true, edit: true, delete: false },
  requisitions_rfq: { view: true, add: true, edit: true, delete: false },
  purchase_orders: { view: true, add: true, edit: true, delete: false },
  approvals: { view: true, add: true, edit: true, delete: false },
  grn_qc: { view: true, add: true, edit: true, delete: false },
  debit_notes: { view: true, add: true, edit: true, delete: false },
  invoices_payments: { view: true, add: true, edit: true, delete: false },
  analytics_scorecard: { view: true, add: true, edit: true, delete: false },
  notifications_audit: { view: true, add: true, edit: true, delete: false },
  setup: { view: true, add: true, edit: true, delete: false }
};

// Theme Config access follows verified account roles outside assignable presets.
export const THEME_CONFIG_ADMIN_ROLES = Object.freeze(['admin', 'masteradmin', 'master_admin']);

export const ROLE_PRESETS = [
  {
    key: 'master_admin',
    name: 'Master Admin',
    description: 'Full unrestricted access to all modules, administrative controls, settings & security',
    color: '#dc2626',
    badgeBg: '#fef2f2',
    badgeBorder: '#fecaca',
    presetData: {
      is_master_admin: true,
      can_import_data: true,
      can_export_data: true,
      can_self_reset_password: true,
      can_assign_leads: true,
      can_delete_leads: true,
      can_view_all_companies: true,
      can_access_audit_logs: true,
      can_manage_settings: true,
      can_manage_column_data: true,
      can_claim_unassigned: true,
      can_bulk_actions: true,
      can_view_all_drafts: true,
      analytics: { view: true, read: true, write: true, edit: true, export: true },
      new_swan_ai: { view: true, read: true, write: true, edit: true, export: true },
      callcenter: { view: true, read: true, write: true, edit: true, export: true },
      attendance: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true },
          hod_approvals: { view: true },
          team_report: { view: true },
          live_tracking: { view: true },
          shift_rules: { view: true },
          leave_policy: { view: true },
          geofencing: { view: true }
        }
      },
      field_force: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          mobile_dashboard: { view: true },
          task_manager: { view: true },
          form_studio: { view: true },
          live_radar: { view: true },
          device_health: { view: true }
        }
      },
      checklist: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          my_checklists: { view: true },
          templates: { view: true },
          compliance: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          to_me: { view: true },
          by_me: { view: true },
          all: { view: true }
        }
      },
      registration: { view: true, read: true, write: true, edit: true, export: true },
      report: { view: true, read: true, write: true, edit: true, export: true },
      leads: {
        view: true, read: true, write: true, edit: true, export: true, delete: true,
        assigned_steps: ['lead_dashboard', 'hourly_work', 'all_leads', '01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage', '07 - Final Stage', '08 - Transfer to Party'],
        sub_items: {
          lead_dashboard: { view: true },
          hourly_work: { view: true },
          all_leads: { view: true },
          '01 - New Stage': { view: true },
          '02 - Contact Stage': { view: true },
          '03 - Qualification Stage': { view: true },
          '04 - Follow Up Stage': { view: true },
          '05 - Sales Process Stage': { view: true },
          '06 - Conversion Stage': { view: true },
          '07 - Final Stage': { view: true },
          '08 - Transfer to Party': { view: true }
        }
      },
      party: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          all_party_stage: { view: true },
          s00: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, report: { view: true }, hierarchy_tree: { view: true },
          order_followup: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true }
        }
      },
      orders: { view: true, read: true, write: true, edit: true, export: true },
      channel_ops: {
        view: true, read: true, write: true, edit: true, export: true, delete: true,
        sub_items: {
          frequency_rules: { view: true }, order_followup: { view: true }, order_pipeline: { view: true },
          all_orders: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, s09: { view: true }, s10: { view: true }, s11: { view: true },
          s12: { view: true }, s13: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true },
          end_customers: { view: true }, end_customer_approvals: { view: true }, end_customer_party_links: { view: true }, end_customer_daily_tracker: { view: true }
        }
      },
      location_master: { view: true, read: true, write: true, edit: true, export: true },
      mrp: { view: true, read: true, write: true, edit: true, export: true },
      mrp_against: { view: true, read: true, write: true, edit: true, export: true },
      vendor_management: { view: true, read: true, add: true, write: true, edit: true, delete: false, export: true, is_manager: true, sub_items: VENDOR_MANAGEMENT_PRESET_SUB_ITEMS },
      finance_gst: { view: true, read: true, add: true, write: true, edit: true, delete: false, export: true, is_manager: true },
      payroll: { view: true, read: true, add: true, write: true, edit: true, delete: false, export: true, is_manager: true },
      compliance_assets: { view: true, read: true, add: true, write: true, edit: true, delete: false, export: true, is_manager: true, sub_items: COMPLIANCE_ASSETS_PRESET_SUB_ITEMS },
      recruiter: {
        view: true, read: true, write: true, edit: true, export: true,
        assigned_steps: ['dashboard', 'all_stages', 'S00', 'S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12'],
        sub_items: {
          dashboard: { view: true }, all_stages: { view: true },
          S00: { view: true }, S01: { view: true }, S02: { view: true },
          S03: { view: true }, S04: { view: true }, S05: { view: true },
          S06: { view: true }, S07: { view: true }, S08: { view: true }, S09: { view: true },
          S10: { view: true }, S11: { view: true }, S12: { view: true }
        }
      },
      joining: { view: true, read: true, write: true, edit: true, export: true },
      team: { view: true, read: true, write: true, edit: true, export: true },
      workplace: { view: true, read: true, write: true, edit: true, export: true },
      public_users: { view: true, read: true, write: true, edit: true, export: true },
      aiadmin: { view: true, read: true, write: true, edit: true, export: true },
      aiknowledgebase: { view: true, read: true, write: true, edit: true, export: true },
      calladmin: { view: true, read: true, write: true, edit: true, export: true },
      aicallcenter: { view: true, read: true, write: true, edit: true, export: true },
      whatsapp_official: { view: true, read: true, write: true, edit: true, export: true },
      whatsapp_unofficial: { view: true, read: true, write: true, edit: true, export: true },
      sms_config: { view: true, read: true, write: true, edit: true, export: true },
      rcs_config: { view: true, read: true, write: true, edit: true, export: true },
      email_config: { view: true, read: true, write: true, edit: true, export: true },
      admin_message_config: { view: true, read: true, write: true, edit: true, export: true },
      offline_rule: { view: true, read: true, write: true, edit: true, export: true },
      settings: { view: true, read: true, write: true, edit: true, export: true }
    }
  },
  {
    key: 'admin',
    name: 'Admin',
    description: 'Full workspace administrative access for tenant: team, settings, operations, pipelines, and reports',
    color: '#4f46e5',
    badgeBg: '#eef2ff',
    badgeBorder: '#c7d2fe',
    presetData: {
      is_master_admin: false,
      can_import_data: true,
      can_export_data: true,
      can_self_reset_password: true,
      can_assign_leads: true,
      can_delete_leads: true,
      can_view_all_companies: true,
      can_access_audit_logs: true,
      can_manage_settings: true,
      can_manage_column_data: true,
      can_claim_unassigned: true,
      can_bulk_actions: true,
      can_view_all_drafts: true,
      analytics: { view: true, read: true, write: true, edit: true, export: true },
      callcenter: { view: true, read: true, write: true, edit: true, export: true },
      attendance: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true },
          hod_approvals: { view: true },
          team_report: { view: true },
          live_tracking: { view: true },
          shift_rules: { view: true },
          leave_policy: { view: true },
          geofencing: { view: true }
        }
      },
      field_force: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          mobile_dashboard: { view: true },
          task_manager: { view: true },
          form_studio: { view: true },
          live_radar: { view: true },
          device_health: { view: true }
        }
      },
      checklist: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          my_checklists: { view: true },
          templates: { view: true },
          compliance: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          to_me: { view: true },
          by_me: { view: true },
          all: { view: true }
        }
      },
      registration: { view: true, read: true, write: true, edit: true, export: true },
      report: { view: true, read: true, write: true, edit: true, export: true },
      client_report: { view: true, read: true, write: true, edit: true, export: true },
      leads: {
        view: true, read: true, write: true, edit: true, export: true, delete: true,
        assigned_steps: ['lead_dashboard', 'hourly_work', 'all_leads', '01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage', '07 - Final Stage', '08 - Transfer to Party'],
        sub_items: {
          lead_dashboard: { view: true },
          hourly_work: { view: true },
          all_leads: { view: true },
          '01 - New Stage': { view: true },
          '02 - Contact Stage': { view: true },
          '03 - Qualification Stage': { view: true },
          '04 - Follow Up Stage': { view: true },
          '05 - Sales Process Stage': { view: true },
          '06 - Conversion Stage': { view: true },
          '07 - Final Stage': { view: true },
          '08 - Transfer to Party': { view: true }
        }
      },
      party: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          all_party_stage: { view: true },
          s00: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, report: { view: true }, hierarchy_tree: { view: true },
          order_followup: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true }
        }
      },
      orders: { view: true, read: true, write: true, edit: true, export: true },
      channel_ops: {
        view: true, read: true, write: true, edit: true, export: true, delete: true,
        sub_items: {
          frequency_rules: { view: true }, order_followup: { view: true }, order_pipeline: { view: true },
          all_orders: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, s09: { view: true }, s10: { view: true }, s11: { view: true },
          s12: { view: true }, s13: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true },
          end_customers: { view: true }, end_customer_approvals: { view: true }, end_customer_party_links: { view: true }, end_customer_daily_tracker: { view: true }
        }
      },
      location_master: { view: true, read: true, write: true, edit: true, export: true },
      mrp: { view: true, read: true, write: true, edit: true, export: true },
      mrp_against: { view: true, read: true, write: true, edit: true, export: true },
      vendor_management: { view: true, read: true, add: true, write: true, edit: true, delete: false, export: true, is_manager: true, sub_items: VENDOR_MANAGEMENT_PRESET_SUB_ITEMS },
      finance_gst: { view: true, read: true, add: true, write: true, edit: true, delete: false, export: true, is_manager: true },
      payroll: { view: true, read: true, add: true, write: true, edit: true, delete: false, export: true, is_manager: true },
      compliance_assets: { view: true, read: true, add: true, write: true, edit: true, delete: false, export: true, is_manager: true, sub_items: COMPLIANCE_ASSETS_PRESET_SUB_ITEMS },
      recruiter: {
        view: true, read: true, write: true, edit: true, export: true,
        assigned_steps: ['dashboard', 'all_stages', 'S00', 'S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12'],
        sub_items: {
          dashboard: { view: true }, all_stages: { view: true },
          S00: { view: true }, S01: { view: true }, S02: { view: true },
          S03: { view: true }, S04: { view: true }, S05: { view: true },
          S06: { view: true }, S07: { view: true }, S08: { view: true }, S09: { view: true },
          S10: { view: true }, S11: { view: true }, S12: { view: true }
        }
      },
      joining: { view: true, read: true, write: true, edit: true, export: true },
      team: { view: true, read: true, write: true, edit: true, export: true },
      workplace: { view: true, read: true, write: true, edit: true, export: true },
      public_users: { view: true, read: true, write: true, edit: true, export: true },
      aiadmin: { view: true, read: true, write: true, edit: true, export: true },
      aiknowledgebase: { view: true, read: true, write: true, edit: true, export: true },
      calladmin: { view: true, read: true, write: true, edit: true, export: true },
      aicallcenter: { view: true, read: true, write: true, edit: true, export: true },
      whatsapp_official: { view: true, read: true, write: true, edit: true, export: true },
      whatsapp_unofficial: { view: true, read: true, write: true, edit: true, export: true },
      sms_config: { view: true, read: true, write: true, edit: true, export: true },
      rcs_config: { view: true, read: true, write: true, edit: true, export: true },
      email_config: { view: true, read: true, write: true, edit: true, export: true },
      admin_message_config: { view: true, read: true, write: true, edit: true, export: true },
      offline_rule: { view: true, read: true, write: true, edit: true, export: true },
      settings: { view: true, read: true, write: true, edit: true, export: true }
    }
  },
  {
    key: 'crm',
    name: 'CRM',
    description: 'CRM operations, lead management, registration, daily followup queue, pipeline, client reporting, and communications',
    color: '#0284c7',
    badgeBg: '#f0f9ff',
    badgeBorder: '#bae6fd',
    presetData: {
      can_import_data: true,
      can_export_data: true,
      can_self_reset_password: true,
      can_assign_leads: true,
      can_delete_leads: false,
      can_view_all_companies: true,
      can_access_audit_logs: false,
      can_manage_settings: false,
      can_manage_column_data: true,
      can_claim_unassigned: true,
      can_bulk_actions: true,
      can_view_all_drafts: true,
      analytics: { view: true, read: true, write: true, edit: true, export: true },
      callcenter: { view: true, read: true, write: true, edit: true, export: true },
      registration: { view: true, read: true, write: true, edit: true, export: true },
      report: { view: true, read: true, write: true, edit: true, export: true },
      client_report: { view: true, read: true, write: true, edit: true, export: true },
      leads: {
        view: true, read: true, write: true, edit: true, export: true,
        assigned_steps: ['lead_dashboard', 'hourly_work', 'all_leads', '01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage', '07 - Final Stage', '08 - Transfer to Party'],
        sub_items: {
          lead_dashboard: { view: true },
          hourly_work: { view: true },
          all_leads: { view: true },
          '01 - New Stage': { view: true },
          '02 - Contact Stage': { view: true },
          '03 - Qualification Stage': { view: true },
          '04 - Follow Up Stage': { view: true },
          '05 - Sales Process Stage': { view: true },
          '06 - Conversion Stage': { view: true },
          '07 - Final Stage': { view: true },
          '08 - Transfer to Party': { view: true }
        }
      },
      party: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          all_party_stage: { view: true },
          s00: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, report: { view: true }, hierarchy_tree: { view: true },
          order_followup: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true }
        }
      },
      orders: { view: true, read: true, write: true, edit: true, export: true },
      channel_ops: {
        view: true, read: true, write: true, edit: true, export: true, delete: true,
        sub_items: {
          frequency_rules: { view: true }, order_followup: { view: true }, order_pipeline: { view: true },
          all_orders: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, s09: { view: true }, s10: { view: true }, s11: { view: true },
          s12: { view: true }, s13: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true },
          end_customers: { view: true }, end_customer_approvals: { view: true }, end_customer_party_links: { view: true }, end_customer_daily_tracker: { view: true }
        }
      },
      attendance: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true }
        }
      },
      checklist: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_checklists: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          to_me: { view: true },
          by_me: { view: true },
          all: { view: true }
        }
      }
    }
  },
  {
    key: 'telecaller',
    name: 'Telecaller',
    description: 'Inbound and outbound calling, dialer controls, lead contact, followups & daily call logs',
    color: '#0d9488',
    badgeBg: '#f0fdfa',
    badgeBorder: '#99f6e4',
    presetData: {
      can_import_data: false,
      can_export_data: false,
      can_self_reset_password: true,
      can_assign_leads: false,
      can_delete_leads: false,
      can_view_all_companies: false,
      can_access_audit_logs: false,
      can_manage_settings: false,
      can_manage_column_data: false,
      can_claim_unassigned: true,
      can_bulk_actions: false,
      can_view_all_drafts: false,
      callcenter: { view: true, read: true, write: true, edit: true, export: false },
      registration: { view: true, read: true, write: true, edit: false, export: false },
      leads: {
        view: true, read: true, write: true, edit: true, export: false,
        assigned_steps: ['lead_dashboard', '01 - New Stage', '02 - Contact Stage', '04 - Follow Up Stage'],
        sub_items: {
          lead_dashboard: { view: true },
          '01 - New Stage': { view: true },
          '02 - Contact Stage': { view: true },
          '04 - Follow Up Stage': { view: true }
        }
      },
      attendance: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true }
        }
      },
      checklist: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_checklists: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          to_me: { view: true }
        }
      }
    }
  },
  {
    key: 'sales_coordinator',
    name: 'Sales Coordinator',
    description: 'Order coordination, order punch station, delivery pipeline, party master and dispatch tracking',
    color: '#d97706',
    badgeBg: '#fffbeb',
    badgeBorder: '#fde68a',
    presetData: {
      can_import_data: true,
      can_export_data: true,
      can_self_reset_password: true,
      can_assign_leads: false,
      can_delete_leads: false,
      can_view_all_companies: true,
      can_access_audit_logs: false,
      can_manage_settings: false,
      can_manage_column_data: false,
      can_claim_unassigned: true,
      can_bulk_actions: true,
      can_view_all_drafts: true,
      callcenter: { view: true, read: true, write: true, edit: true, export: false },
      orders: { view: true, read: true, write: true, edit: true, export: true },
      channel_ops: {
        view: true, read: true, write: true, edit: true, export: true, delete: true,
        sub_items: {
          frequency_rules: { view: true }, order_followup: { view: true }, order_pipeline: { view: true },
          all_orders: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, s09: { view: true }, s10: { view: true }, s11: { view: true },
          s12: { view: true }, s13: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true },
          end_customers: { view: true }, end_customer_approvals: { view: true }, end_customer_party_links: { view: true }, end_customer_daily_tracker: { view: true }
        }
      },
      party: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          all_party_stage: { view: true },
          order_followup: { view: true },
          order_feedback: { view: true },
          monthly_feedback: { view: true },
          complaints: { view: true }
        }
      },
      leads: {
        view: true, read: true, write: true, edit: true, export: true,
        assigned_steps: ['lead_dashboard', 'hourly_work', '05 - Sales Process Stage', '06 - Conversion Stage', '07 - Final Stage', '08 - Transfer to Party'],
        sub_items: {
          lead_dashboard: { view: true },
          hourly_work: { view: true },
          '05 - Sales Process Stage': { view: true },
          '06 - Conversion Stage': { view: true },
          '07 - Final Stage': { view: true },
          '08 - Transfer to Party': { view: true }
        }
      },
      attendance: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true }
        }
      },
      checklist: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_checklists: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: true, export: false,
        sub_items: {
          dashboard: { view: true },
          to_me: { view: true },
          by_me: { view: true }
        }
      }
    }
  },
  {
    key: 'process_coordinator',
    name: 'Process Coordinator',
    description: 'Cross-functional process coordination, checklist templates, compliance monitoring, and delegation tracking',
    color: '#9333ea',
    badgeBg: '#faf5ff',
    badgeBorder: '#f3e8ff',
    presetData: {
      can_import_data: false,
      can_export_data: true,
      can_self_reset_password: true,
      can_assign_leads: false,
      can_delete_leads: false,
      can_view_all_companies: true,
      can_access_audit_logs: false,
      can_manage_settings: false,
      can_manage_column_data: false,
      can_claim_unassigned: false,
      can_bulk_actions: true,
      checklist: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          my_checklists: { view: true },
          templates: { view: true },
          compliance: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          to_me: { view: true },
          by_me: { view: true },
          all: { view: true }
        }
      },
      workplace: { view: true, read: true, write: true, edit: true, export: true },
      analytics: { view: true, read: true, write: false, edit: false, export: true },
      report: { view: true, read: true, write: false, edit: false, export: true },
      attendance: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true },
          team_report: { view: true }
        }
      }
    }
  },
  {
    key: 'hod_dept_head',
    name: 'Department Head / HOD',
    description: 'Attendance approvals, team reports, delegation monitoring, and department dashboards',
    color: '#2563eb',
    badgeBg: '#eff6ff',
    badgeBorder: '#bfdbfe',
    presetData: {
      can_import_data: false,
      can_export_data: true,
      can_self_reset_password: true,
      can_assign_leads: true,
      can_delete_leads: false,
      can_view_all_companies: true,
      can_access_audit_logs: false,
      can_manage_settings: false,
      can_manage_column_data: false,
      can_claim_unassigned: true,
      can_bulk_actions: true,
      can_view_all_drafts: true,
      analytics: { view: true, read: true, write: false, edit: false, export: true },
      attendance: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true },
          hod_approvals: { view: true },
          team_report: { view: true },
          live_tracking: { view: false },
          shift_rules: { view: true },
          leave_policy: { view: true },
          geofencing: { view: true }
        }
      },
      field_force: {
        view: false, read: false, write: false, edit: false, export: false,
        sub_items: {
          mobile_dashboard: { view: false },
          task_manager: { view: false },
          form_studio: { view: false },
          live_radar: { view: false },
          device_health: { view: false }
        }
      },
      checklist: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          my_checklists: { view: true },
          templates: { view: true },
          compliance: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          to_me: { view: true },
          by_me: { view: true },
          all: { view: true }
        }
      },
      report: { view: true, read: true, write: false, edit: false, export: true },
      leads: {
        view: true, read: true, write: true, edit: true, export: true,
        assigned_steps: ['lead_dashboard', 'hourly_work', '01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage'],
        sub_items: {
          lead_dashboard: { view: true },
          hourly_work: { view: true },
          '01 - New Stage': { view: true },
          '02 - Contact Stage': { view: true },
          '03 - Qualification Stage': { view: true }
        }
      }
    }
  },
  {
    key: 'sales_manager',
    name: 'Sales Manager',
    description: 'Management of all sales leads, assignments, hourly work tracking, party master & reports',
    color: '#059669',
    badgeBg: '#ecfdf5',
    badgeBorder: '#a7f3d0',
    presetData: {
      can_import_data: true,
      can_export_data: true,
      can_self_reset_password: true,
      can_assign_leads: true,
      can_delete_leads: false,
      can_view_all_companies: true,
      can_access_audit_logs: false,
      can_manage_settings: false,
      can_manage_column_data: true,
      can_claim_unassigned: true,
      can_bulk_actions: true,
      can_view_all_drafts: true,
      analytics: { view: true, read: true, write: false, edit: false, export: true },
      callcenter: { view: true, read: true, write: true, edit: true, export: true },
      registration: { view: true, read: true, write: true, edit: true, export: true },
      report: { view: true, read: true, write: false, edit: false, export: true },
      leads: {
        view: true, read: true, write: true, edit: true, export: true,
        assigned_steps: ['lead_dashboard', 'hourly_work', 'all_leads', '01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage', '07 - Final Stage', '08 - Transfer to Party'],
        sub_items: {
          lead_dashboard: { view: true },
          hourly_work: { view: true },
          all_leads: { view: true },
          '01 - New Stage': { view: true },
          '02 - Contact Stage': { view: true },
          '03 - Qualification Stage': { view: true },
          '04 - Follow Up Stage': { view: true },
          '05 - Sales Process Stage': { view: true },
          '06 - Conversion Stage': { view: true },
          '07 - Final Stage': { view: true },
          '08 - Transfer to Party': { view: true }
        }
      },
      party: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          all_party_stage: { view: true },
          s00: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, report: { view: true }, hierarchy_tree: { view: true },
          order_followup: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true }
        }
      },
      orders: { view: true, read: true, write: true, edit: true, export: true },
      channel_ops: {
        view: true, read: true, write: true, edit: true, export: true, delete: true,
        sub_items: {
          frequency_rules: { view: true }, order_followup: { view: true }, order_pipeline: { view: true },
          all_orders: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, s09: { view: true }, s10: { view: true }, s11: { view: true },
          s12: { view: true }, s13: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true },
          end_customers: { view: true }, end_customer_approvals: { view: true }, end_customer_party_links: { view: true }, end_customer_daily_tracker: { view: true }
        }
      },
      attendance: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: true, export: true,
        sub_items: {
          dashboard: { view: true },
          to_me: { view: true },
          by_me: { view: true },
          all: { view: true }
        }
      }
    }
  },
  {
    key: 'sales_executive',
    name: 'Sales Executive',
    description: 'Field & desk sales: Calling, own assigned leads, punch station, tasks to me',
    color: '#0891b2',
    badgeBg: '#ecfeff',
    badgeBorder: '#a5f3fc',
    presetData: {
      can_import_data: false,
      can_export_data: false,
      can_self_reset_password: true,
      can_assign_leads: false,
      can_delete_leads: false,
      can_view_all_companies: false,
      can_access_audit_logs: false,
      can_manage_settings: false,
      can_manage_column_data: false,
      can_claim_unassigned: true,
      can_bulk_actions: false,
      can_view_all_drafts: false,
      callcenter: { view: true, read: true, write: true, edit: true, export: false },
      registration: { view: true, read: true, write: true, edit: false, export: false },
      leads: {
        view: true, read: true, write: true, edit: true, export: false,
        assigned_steps: ['lead_dashboard', 'hourly_work', 'all_leads', '01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage'],
        sub_items: {
          lead_dashboard: { view: true },
          hourly_work: { view: true },
          all_leads: { view: true },
          '01 - New Stage': { view: true },
          '02 - Contact Stage': { view: true },
          '03 - Qualification Stage': { view: true },
          '04 - Follow Up Stage': { view: true },
          '05 - Sales Process Stage': { view: true },
          '06 - Conversion Stage': { view: true }
        }
      },
      attendance: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true }
        }
      },
      checklist: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_checklists: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          to_me: { view: true }
        }
      }
    }
  },
  {
    key: 'hr_recruiter',
    name: 'HR Recruiter',
    description: 'Recruitment lifecycle (S00-S09), candidate onboarding, attendance, and checklists',
    color: '#7c3aed',
    badgeBg: '#f5f3ff',
    badgeBorder: '#ddd6fe',
    presetData: {
      can_import_data: true,
      can_export_data: true,
      can_self_reset_password: true,
      can_assign_leads: false,
      can_delete_leads: false,
      can_view_all_companies: true,
      can_access_audit_logs: false,
      can_manage_settings: false,
      can_manage_column_data: false,
      can_claim_unassigned: false,
      can_bulk_actions: true,
      recruiter: {
        view: true, read: true, write: true, edit: true, export: true,
        assigned_steps: ['dashboard', 'all_stages', 'S00', 'S01', 'S02', 'S03', 'S04', 'S05', 'S06', 'S07', 'S08', 'S09', 'S10', 'S11', 'S12'],
        sub_items: {
          dashboard: { view: true }, all_stages: { view: true },
          S00: { view: true }, S01: { view: true }, S02: { view: true },
          S03: { view: true }, S04: { view: true }, S05: { view: true },
          S06: { view: true }, S07: { view: true }, S08: { view: true }, S09: { view: true },
          S10: { view: true }, S11: { view: true }, S12: { view: true }
        }
      },
      joining: { view: true, read: true, write: true, edit: true, export: true },
      attendance: {
        view: true, read: true, write: true, edit: false, export: false,
        sub_items: {
          my_attendance: { view: true },
          monthly_logs: { view: true },
          regularization: { view: true },
          my_leaves: { view: true }
        }
      },
      checklist: {
        view: true, read: true, write: true, edit: true, export: false,
        sub_items: {
          my_checklists: { view: true },
          templates: { view: true }
        }
      },
      delegation: {
        view: true, read: true, write: true, edit: true, export: false,
        sub_items: {
          dashboard: { view: true },
          to_me: { view: true },
          by_me: { view: true }
        }
      }
    }
  },
  {
    key: 'read_only_viewer',
    name: 'Read-Only Viewer',
    description: 'Audit, inspection, and view-only access across reports, analytics, and lists',
    color: '#475569',
    badgeBg: '#f8fafc',
    badgeBorder: '#cbd5e1',
    presetData: {
      can_import_data: false,
      can_export_data: false,
      can_self_reset_password: false,
      can_assign_leads: false,
      can_delete_leads: false,
      can_view_all_companies: true,
      can_access_audit_logs: true,
      can_manage_settings: false,
      can_manage_column_data: false,
      can_claim_unassigned: false,
      can_bulk_actions: false,
      can_view_all_drafts: false,
      analytics: { view: true, read: true, write: false, edit: false, export: false },
      report: { view: true, read: true, write: false, edit: false, export: false },
      party: { view: true, read: true, write: false, edit: false, export: false },
      orders: { view: true, read: true, write: false, edit: false, export: false },
      channel_ops: {
        view: true, read: true, write: false, edit: false, export: false,
        sub_items: {
          frequency_rules: { view: true }, order_followup: { view: true }, order_pipeline: { view: true },
          all_orders: { view: true }, s01: { view: true }, s02: { view: true }, s03: { view: true },
          s04: { view: true }, s05: { view: true }, s06: { view: true }, s07: { view: true },
          s08: { view: true }, s09: { view: true }, s10: { view: true }, s11: { view: true },
          s12: { view: true }, s13: { view: true }, order_feedback: { view: true },
          monthly_feedback: { view: true }, complaints: { view: true },
          c01: { view: true }, c02: { view: true }, c03: { view: true }, c04: { view: true }, c05: { view: true }, c06: { view: true },
          end_customers: { view: true }, end_customer_approvals: { view: true }, end_customer_party_links: { view: true }, end_customer_daily_tracker: { view: true }
        }
      }
    }
  }
].map(preset => ({
  ...preset,
  presetData: {
    ...preset.presetData,
    call_contacts: { ...(['master_admin', 'admin'].includes(preset.key) ? adminContactAccess : contactAccess) },
  },
}));

// Register every tab of the single Integrations page, preserving stored permission IDs.
for (const preset of ROLE_PRESETS) {
  const registration = preset.presetData.registration;
  const registrationAdmin = ['master_admin', 'admin'].includes(preset.key);
  preset.presetData.registration = {
    ...(registration || { view: false, read: false, write: false, edit: false }),
    sub_items: {
      ...(registration?.sub_items || {}),
      form: { view: registration?.view === true },
      drafts: { view: registration?.view === true },
      submitted: { view: registrationAdmin },
      deleted: { view: registrationAdmin },
    },
  };
  const whatsapp = preset.presetData.whatsapp_official;
  const canViewApiLogs = ['master_admin', 'admin'].includes(preset.key);
  preset.presetData.whatsapp_official = {
    ...(whatsapp || { view: false, add: false, edit: false, delete: false }),
    sub_items: {
      ...(whatsapp?.sub_items || Object.fromEntries(['templates', 'automations', 'settings'].map(id => [id, {
        view: whatsapp?.view === true,
        add: whatsapp?.write === true,
        edit: whatsapp?.edit === true,
        delete: false
      }]))),
      live_chat: { view:canViewApiLogs, read:canViewApiLogs, add:canViewApiLogs, write:canViewApiLogs, download:canViewApiLogs, edit:false, delete:false },
      template_sync: { view:canViewApiLogs, read:canViewApiLogs, edit:canViewApiLogs, add:false, delete:false },
      campaign_costs: { view:canViewApiLogs, read:canViewApiLogs, edit:false, add:false, delete:false },
      sent_logs: { view: canViewApiLogs, add: false, edit: false, delete: false },
      ...Object.fromEntries(WHATSAPP_LOG_VIEW_IDS.map(id => [id, { view: canViewApiLogs, add: false, edit: false, delete: false }]))
    }
  };
  const master=preset.key==='master_admin';
  preset.presetData.config_master={view:master,add:master,edit:master,delete:false,sub_items:Object.fromEntries(CONFIG_MASTER_PAGES.map(page=>[page.id,{view:master,add:master,edit:master,delete:false}]))};
  const manages = ['master_admin', 'admin'].includes(preset.key);
  preset.presetData.can_manage_integrations = manages;
  const settings = preset.presetData.settings;
  preset.presetData.settings = {
    ...(settings || { view: false, add: false, edit: false, delete: false }),
    sub_items: {
      ...(settings?.sub_items || Object.fromEntries([
        'business', 'products', 'party_config', 'order_pipeline', 'complaints_config', 'crm', 'recruiter_config',
        'notifications', 'departments', 'targets', 'sessions', 'holidays', 'data', 'media',
      ].map(id => [id, { view: settings?.view === true, add: manages, edit: manages, delete: false }]))),
      subscription_billing: {
        view: manages && (settings?.sub_items?.subscription_billing === undefined || settings.sub_items.subscription_billing?.view === true),
        add: false,
        edit: false,
        delete: false
      },
      ...Object.fromEntries(INTEGRATION_TABS.map(tab => [tab.id, {
        view: settings?.view === true, add: manages, edit: manages, delete: false,
      }])),
    },
  };
}

// Home Workspace is standard and accessible to all roles by default
for (const preset of ROLE_PRESETS) {
  preset.presetData.home = { view: true, read: true, add: false, edit: false, delete: false };
}

// SaaS administration is always explicit and limited to Master Admin.
for (const preset of ROLE_PRESETS) {
  const allowed = preset.key === 'master_admin';
  preset.presetData.saas_master = {view:allowed,add:allowed,edit:allowed,delete:allowed,
    sub_items:Object.fromEntries(['pricing','tenants','billing'].map(id=>[id,{view:allowed,add:allowed,edit:allowed,delete:allowed}]))};
}

// Sales Target & Locations is strictly Admin / Master Admin only by default (opt-in via Roles & Permissions).
for (const preset of ROLE_PRESETS) {
  const allowed = ['master_admin', 'admin'].includes(preset.key);
  preset.presetData.sales_target_locations = {
    view: allowed,
    read: allowed,
    write: allowed,
    add: allowed,
    edit: allowed,
    delete: allowed,
    sub_items: Object.fromEntries(
      ['dashboard', 'locations', 'assignments', 'targets'].map(id => [
        id,
        { view: allowed, add: allowed, edit: allowed, delete: allowed }
      ])
    )
  };
}

export function getRolePreset(roleKey) {
  const preset = ROLE_PRESETS.find(p => p.key === roleKey);
  if (!preset) return null;
  return {
    ...preset,
    presetData: {
      ...preset.presetData,
      home: { view: true, read: true, add: false, edit: false, delete: false }
    }
  };
}
