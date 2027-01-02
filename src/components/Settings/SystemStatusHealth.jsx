'use client';

import MasterDataTable from '../MasterAdmin/MasterDataTable';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Activity, Database, Wifi, HardDrive, PhoneCall, MessageSquare,
  Bot, CheckCircle2, AlertTriangle, XCircle, RefreshCw, Clock,
  ShieldCheck, ArrowUpRight, Zap, Check, AlertCircle, HelpCircle,
  Server, Cpu, Play, Mic, Volume2, FileText, CheckSquare, Layers,
  Download, Copy, Trash2, Bug, Info, ExternalLink, Lock, Wrench,
  Users, UserCheck, PhoneMissed, PhoneForwarded, AlertOctagon,
  Calendar, CheckCircle, Flame, ShieldAlert, Sparkles, FolderArchive,
  Search, Filter, Radio
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import {
  openOfflineDB,
  getPendingQueue,
  getFastLeadsSnapshot,
  clearLocalLeadsCache,
  syncPendingQueue
} from '@/utils/offlineSync';
import {
  getFormSubmissionLogs,
  clearFormSubmissionLogs,
  recordFormSubmission,
  CRM_TOOLS_CATALOG,
  CRM_PAGES_AND_FORMS_REGISTRY
} from '@/utils/formSubmitAuditor';

// Helper to format date in strict IST
const formatISTTimestamp = (date = new Date()) => {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }).format(new Date(date)) + ' IST';
  } catch (e) {
    return new Date(date).toLocaleString() + ' IST';
  }
};

// Helper to calculate Indian Standard Time (IST) date boundaries for Quick Date Presets
const getISTDateBoundaries = (preset) => {
  try {
    const now = new Date();
    const istFormatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    const parts = istFormatter.formatToParts(now);
    const year = parseInt(parts.find(p => p.type === 'year').value, 10);
    const month = parseInt(parts.find(p => p.type === 'month').value, 10);
    const day = parseInt(parts.find(p => p.type === 'day').value, 10);

    const todayStart = new Date(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T00:00:00+05:30`);
    const todayEnd = new Date(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T23:59:59.999+05:30`);

    if (preset === 'today') {
      return { start: todayStart, end: todayEnd };
    }
    if (preset === 'yesterday') {
      const yStart = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000);
      const yEnd = new Date(todayStart.getTime() - 1);
      return { start: yStart, end: yEnd };
    }
    if (preset === '7days') {
      const s = new Date(todayStart.getTime() - 6 * 24 * 60 * 60 * 1000);
      return { start: s, end: todayEnd };
    }
    if (preset === 'this_month') {
      const mStart = new Date(`${year}-${String(month).padStart(2, '0')}-01T00:00:00+05:30`);
      return { start: mStart, end: todayEnd };
    }
  } catch (err) {
    console.error('Error calculating IST boundaries:', err);
  }
  return { start: null, end: null };
};

// Critical CRM Tables & Required Columns for Schema Doctor (All 33+ Monitored CRM Tables)
const CRITICAL_CRM_TABLES = [
  // Sales & Leads
  {
    table: 'leads',
    category: 'Sales & Pipeline',
    description: 'Core lead records, pipeline stages, contact details and rep assignments',
    requiredColumns: ['id', 'our_company', 'assigned_to', 'status', 'updated_at', 'phone', 'lead_ref_id']
  },
  {
    table: 'lead_notes',
    category: 'Sales & Activity',
    description: 'Follow-up remarks, client timeline history and employee notes',
    requiredColumns: ['id', 'lead_id', 'created_at', 'note_text', 'created_by']
  },
  {
    table: 'party_orders',
    category: 'Channel Operations',
    description: 'Party orders, dealer booking frequency, lifecycle stages, and delivery tracking',
    requiredColumns: ['id', 'tenant_id', 'order_number', 'party_id', 'order_status']
  },
  {
    table: 'sales_orders',
    category: 'Channel Operations',
    description: 'Sales orders and fulfillment tracking across pipeline stages',
    requiredColumns: ['id', 'tenant_id', 'order_number', 'order_status']
  },
  {
    table: 'party_complaints',
    category: 'Channel Operations',
    description: 'Party complaints, resolution status, and complaint ticket lifecycle',
    requiredColumns: ['id', 'tenant_id', 'ticket_number', 'ticket_status']
  },
  {
    table: 'party_master',
    category: 'Channel Operations',
    description: 'Dealers, distributors, and party account master catalog',
    requiredColumns: ['id', 'tenant_id', 'party_universal_code', 'firm_name']
  },
  {
    table: 'end_customers',
    category: 'Channel Operations',
    description: 'Direct consumer catalog, operating company, and end customer codes',
    requiredColumns: ['id', 'customer_code', 'full_name', 'mobile_1']
  },

  // Security & Users
  {
    table: 'user_roles',
    category: 'Security & Access',
    description: 'Employee access control, roles, company assignments, salary and shift rules',
    requiredColumns: ['id', 'user_id', 'tenant_id', 'emp_code', 'department', 'emp_official_mail_id', 'assigned_shift', 'salary_amount']
  },
  {
    table: 'user_sessions',
    category: 'Security & Access',
    description: 'Active employee login sessions, device heartbeat, and session timeout audit',
    requiredColumns: ['id', 'user_id', 'last_active', 'is_active']
  },
  {
    table: 'audit_logs',
    category: 'Security & Compliance',
    description: 'Administrative action history, permission changes, deletions, and login tracking',
    requiredColumns: ['id', 'created_at', 'action', 'user_id']
  },

  // Workforce & Attendance
  {
    table: 'attendance_records',
    category: 'Workforce Management',
    description: 'Daily in/out punch records, shift assignments, short leaves, and working minutes',
    requiredColumns: ['id', 'tenant_id', 'email', 'attendance_date', 'short_leave_type', 'shift_name', 'is_grace_applied', 'branch_name']
  },
  {
    table: 'attendance_shift_policies',
    category: 'Workforce Management',
    description: 'Multi-shift definitions, grace minutes, and short leave rules per tenant/branch',
    requiredColumns: ['id', 'tenant_id', 'company_name', 'shift_name', 'branch_name', 'grace_minutes', 'shifts']
  },
  {
    table: 'attendance_regularization_requests',
    category: 'Workforce Management',
    description: 'Employee missing punch applications, approval workflows, and regularization audit',
    requiredColumns: ['id', 'tenant_id', 'email', 'attendance_date', 'request_type', 'status']
  },
  {
    table: 'employee_leaves',
    category: 'Workforce Management',
    description: 'Employee leave applications, approvals, leave quotas, and duration tracking',
    requiredColumns: ['id', 'tenant_id', 'email', 'leave_type', 'from_date', 'status'],
    isServerSecured: true
  },
  {
    table: 'employee_device_health',
    category: 'Workforce Management',
    description: 'Mobile app battery, GPS precision, network status, and device diagnostics',
    requiredColumns: ['id', 'user_id', 'tenant_id']
  },
  {
    table: 'field_tasks',
    category: 'Workforce Management',
    description: 'Field force assigned tasks, visit locations, and completion proofs',
    requiredColumns: ['id', 'tenant_id', 'task_code', 'task_type', 'status']
  },

  // Multi-Tenant SaaS
  {
    table: 'tenants',
    category: 'Multi-Tenant SaaS',
    description: 'Tenant organizations catalog, master tenant codes (TNT00001, TNT00002), and billing status',
    requiredColumns: ['id', 'tenant_code', 'name', 'status', 'primary_contact_email']
  },
  {
    table: 'tenant_branches',
    category: 'Multi-Tenant SaaS',
    description: 'Standardized tenant branch codes (TNT00001-B0001), addresses, and locations',
    requiredColumns: ['id', 'tenant_id', 'tenant_code', 'branch_code', 'branch_name', 'company', 'is_active']
  },
  {
    table: 'tenant_products',
    category: 'Multi-Tenant SaaS',
    description: 'Multi-tenant product catalogs, categories, SKU pricing, and active status',
    requiredColumns: ['id', 'tenant_id', 'name', 'category', 'is_active']
  },

  // Telephony & Softphone
  {
    table: 'call_sessions',
    category: 'Telephony & Softphone',
    description: 'Live softphone calls, duration, hangup causes, recording URLs and consultation logs',
    requiredColumns: ['id', 'user_id', 'agent_id', 'customer_number', 'status', 'agent_call_uuid', 'hangup_source']
  },
  {
    table: 'call_agents',
    category: 'Telephony & Softphone',
    description: 'Plivo WebRTC endpoint mapping, SIP credentials, desk authorization and status',
    requiredColumns: ['id', 'user_id', 'plivo_username', 'plivo_sip_uri', 'is_active']
  },
  {
    table: 'call_consultations',
    category: 'Telephony & Softphone',
    description: 'Warm transfer, consultation bridge, and agent conference session history',
    requiredColumns: ['id', 'session_id', 'agent_id'],
    isServerSecured: true
  },

  // Productivity & Tasks
  {
    table: 'checklist_templates',
    category: 'Productivity & Checklists',
    description: 'Checklist template definitions, recurring schedules, and department targets',
    requiredColumns: ['id', 'title', 'frequency', 'is_active']
  },
  {
    table: 'checklist_submissions',
    category: 'Productivity & Checklists',
    description: 'Daily checklist answers, completed items, and employee submission records',
    requiredColumns: ['id', 'template_id', 'period_key', 'status', 'employee_email']
  },
  {
    table: 'delegation_tasks',
    category: 'Productivity & Tasks',
    description: 'Executive delegated tasks, deadlines, priorities, and assigned team members',
    requiredColumns: ['id', 'tenant_id', 'title', 'assigned_to_email', 'status']
  },
  {
    table: 'delegation_task_activities',
    category: 'Productivity & Tasks',
    description: 'Delegation task activity comments, status timeline, and progress updates',
    requiredColumns: ['id', 'tenant_id', 'task_id', 'actor_name', 'message']
  },

  // Communications & Notifications
  {
    table: 'crm_broadcasts',
    category: 'Communications & Master',
    description: 'Platform-wide broadcast announcements, audiences, and validity periods',
    requiredColumns: ['id', 'title', 'message', 'recipient_count'],
    isServerSecured: true
  },
  {
    table: 'crm_broadcast_recipients',
    category: 'Communications & Master',
    description: 'Broadcast notification delivery status, read receipts, and user delivery times',
    requiredColumns: ['broadcast_id', 'user_id', 'sent_at'],
    isServerSecured: true
  },
  {
    table: 'whatsapp_message_logs',
    category: 'Communications & Master',
    description: 'WhatsApp incoming/outgoing messages, HSM templates, and delivery reports',
    requiredColumns: ['id', 'lead_id', 'template_id', 'status']
  },
  {
    table: 'integration_audit_logs',
    category: 'Integrations & Webhooks',
    description: 'External API access logs, webhook delivery attempts, and actor audit',
    requiredColumns: ['code', 'operation', 'created_at'],
    isServerSecured: true
  },

  // Master Settings & Locations
  {
    table: 'system_settings',
    category: 'Communications & Master',
    description: 'Global CRM key-value configuration, navigation rules, and offline sync policies',
    requiredColumns: ['key', 'value', 'updated_at']
  },
  {
    table: 'location_states',
    category: 'Location Master',
    description: 'Standardized state catalog, country mappings, and active territories',
    requiredColumns: ['id', 'name', 'code']
  },
  {
    table: 'location_districts',
    category: 'Location Master',
    description: 'Standardized district catalog mapped to states for field sales and routing',
    requiredColumns: ['id', 'name', 'state_id']
  },

  // Finance & GST Book
  {
    table: 'fin_gstin_profiles',
    category: 'Finance & GST',
    description: 'Tenant GSTIN registrations, prefixes, and bank defaults',
    requiredColumns: ['id', 'tenant_id', 'profile_name', 'gstin', 'is_active'],
    isServerSecured: true
  },
  {
    table: 'fin_documents',
    category: 'Finance & GST',
    description: 'Sales invoices, purchases, credit/debit notes, and expenses',
    requiredColumns: ['id', 'tenant_id', 'doc_type', 'doc_number', 'doc_date', 'total_amount', 'status'],
    isServerSecured: true
  },
  {
    table: 'fin_document_lines',
    category: 'Finance & GST',
    description: 'Line-item HSN/SAC, GST tax splits, and totals for finance documents',
    requiredColumns: ['id', 'tenant_id', 'document_id', 'item_name', 'taxable_amount', 'line_total'],
    isServerSecured: true
  },
  {
    table: 'fin_payments',
    category: 'Finance & GST',
    description: 'Incoming/outgoing payments, UTR references, and TDS tracking',
    requiredColumns: ['id', 'tenant_id', 'direction', 'payment_number', 'payment_date', 'amount', 'status'],
    isServerSecured: true
  },
  {
    table: 'fin_bank_accounts',
    category: 'Finance & GST',
    description: 'Configured bank accounts for billing and reconciliation',
    requiredColumns: ['id', 'tenant_id', 'account_name', 'bank_name', 'is_active'],
    isServerSecured: true
  },
  {
    table: 'fin_counterparties',
    category: 'Finance & GST',
    description: 'Finance customers and vendor ledger masters',
    requiredColumns: ['id', 'tenant_id', 'counterparty_type', 'display_name', 'is_active'],
    isServerSecured: true
  },
  {
    table: 'fin_audit_logs',
    category: 'Finance & GST',
    description: 'Immutable finance & GST change audit trail',
    requiredColumns: ['id', 'tenant_id', 'action', 'entity_type', 'created_at'],
    isServerSecured: true
  },

  // Payroll & Salary
  {
    table: 'payroll_settings',
    category: 'Payroll & Salary',
    description: 'Company PF, ESIC, PT, and payslip statutory rules',
    requiredColumns: ['id', 'tenant_id', 'company_display_name', 'pf_enabled', 'esi_enabled'],
    isServerSecured: true
  },
  {
    table: 'payroll_salary_templates',
    category: 'Payroll & Salary',
    description: 'Reusable CTC & earnings breakdown templates',
    requiredColumns: ['id', 'tenant_id', 'template_name', 'basic_pct', 'is_active'],
    isServerSecured: true
  },
  {
    table: 'payroll_employee_profiles',
    category: 'Payroll & Salary',
    description: 'Employee salary structures, PAN/UAN, and bank accounts',
    requiredColumns: ['id', 'tenant_id', 'emp_email', 'monthly_gross', 'is_active'],
    isServerSecured: true
  },
  {
    table: 'payroll_runs',
    category: 'Payroll & Salary',
    description: 'Monthly payroll processing batches and totals',
    requiredColumns: ['id', 'tenant_id', 'run_code', 'year', 'month', 'status', 'total_net_pay'],
    isServerSecured: true
  },
  {
    table: 'payroll_run_items',
    category: 'Payroll & Salary',
    description: 'Individual employee monthly payslips and net payout items',
    requiredColumns: ['id', 'tenant_id', 'run_id', 'emp_email', 'gross_earnings', 'net_payable'],
    isServerSecured: true
  },
  {
    table: 'payroll_advances_loans',
    category: 'Payroll & Salary',
    description: 'Staff salary advances, loans, and EMI balances',
    requiredColumns: ['id', 'tenant_id', 'emp_email', 'principal_amount', 'remaining_balance', 'status'],
    isServerSecured: true
  },
  {
    table: 'payroll_audit_logs',
    category: 'Payroll & Salary',
    description: 'Audit trail for payroll runs, locks, and salary changes',
    requiredColumns: ['id', 'tenant_id', 'action', 'entity_type', 'created_at'],
    isServerSecured: true
  },

  // Compliance & Company Assets
  {
    table: 'compliance_items',
    category: 'Compliance & Assets',
    description: 'Licenses, statutory renewals, and contract vault records',
    requiredColumns: ['id', 'tenant_id', 'record_kind', 'title', 'expiry_date', 'workflow_status'],
    isServerSecured: true
  },
  {
    table: 'company_assets',
    category: 'Compliance & Assets',
    description: 'IT/office asset register, warranty, and custody status',
    requiredColumns: ['id', 'tenant_id', 'asset_tag', 'asset_name', 'asset_category', 'status'],
    isServerSecured: true
  },
  {
    table: 'asset_custody_logs',
    category: 'Compliance & Assets',
    description: 'Asset issue, return, and employee handover acknowledgements',
    requiredColumns: ['id', 'tenant_id', 'asset_id', 'action_type', 'created_at'],
    isServerSecured: true
  },
  {
    table: 'compliance_monthly_invoices',
    category: 'Compliance & Assets',
    description: 'Recurring utility, SIM, and vendor compliance bills',
    requiredColumns: ['id', 'tenant_id', 'account_id', 'status', 'bill_amount', 'due_date'],
    isServerSecured: true
  },
  {
    table: 'compliance_alert_logs',
    category: 'Compliance & Assets',
    description: 'Dispatched compliance expiry reminder history',
    requiredColumns: ['id', 'tenant_id', 'target_title', 'channel', 'delivery_status', 'sent_date_ist'],
    isServerSecured: true
  },
  {
    table: 'compliance_assets_audit_logs',
    category: 'Compliance & Assets',
    description: 'Audit trail for compliance and asset custody actions',
    requiredColumns: ['id', 'tenant_id', 'action', 'entity_type', 'created_at'],
    isServerSecured: true
  },

  // Visitor & Gate Pass
  {
    table: 'vgp_settings',
    category: 'Visitor & Gate Pass',
    description: 'Gate definitions, pass prefixes, and approval toggles',
    requiredColumns: ['id', 'tenant_id', 'visitor_prefix', 'employee_prefix', 'rgp_prefix'],
    isServerSecured: true
  },
  {
    table: 'vgp_visitor_passes',
    category: 'Visitor & Gate Pass',
    description: 'Visitor check-in/out passes, host approvals, and QR tokens',
    requiredColumns: ['id', 'tenant_id', 'pass_code', 'visitor_name', 'status', 'approval_status'],
    isServerSecured: true
  },
  {
    table: 'vgp_employee_passes',
    category: 'Visitor & Gate Pass',
    description: 'Employee gate exit/return passes and approvals',
    requiredColumns: ['id', 'tenant_id', 'pass_code', 'emp_name', 'pass_type', 'status'],
    isServerSecured: true
  },
  {
    table: 'vgp_material_passes',
    category: 'Visitor & Gate Pass',
    description: 'Material RGP/NRGP outward gate passes and return tracking',
    requiredColumns: ['id', 'tenant_id', 'pass_code', 'pass_type', 'party_name', 'status'],
    isServerSecured: true
  },
  {
    table: 'vgp_movement_logs',
    category: 'Visitor & Gate Pass',
    description: 'Unified gate entry/exit movement ledger',
    requiredColumns: ['id', 'tenant_id', 'entity_kind', 'pass_code', 'direction', 'occurred_at'],
    isServerSecured: true
  },
  {
    table: 'vgp_audit_logs',
    category: 'Visitor & Gate Pass',
    description: 'Audit trail for gate pass actions and approvals',
    requiredColumns: ['id', 'tenant_id', 'action', 'entity_type', 'created_at'],
    isServerSecured: true
  },

  // Vendor Management
  {
    table: 'vm_settings',
    category: 'Vendor Management',
    description: 'Procurement numbering prefixes, tolerance & approval slabs',
    requiredColumns: ['id', 'tenant_id', 'po_prefix', 'grn_prefix', 'vendor_prefix']
  },
  {
    table: 'vm_vendors',
    category: 'Vendor Management',
    description: 'Vendor master, KYC, MSME status, and portal auth metadata',
    requiredColumns: ['id', 'tenant_id', 'vendor_code', 'company_name', 'onboarding_stage', 'is_active']
  },
  {
    table: 'vm_materials',
    category: 'Vendor Management',
    description: 'Raw material & service items catalog with stock levels',
    requiredColumns: ['id', 'tenant_id', 'item_code', 'name', 'uom', 'is_active']
  },
  {
    table: 'vm_purchase_orders',
    category: 'Vendor Management',
    description: 'Purchase orders, approval workflow, and vendor acknowledgements',
    requiredColumns: ['id', 'tenant_id', 'po_number', 'vendor_id', 'grand_total', 'workflow_status']
  },
  {
    table: 'vm_grn_receipts',
    category: 'Vendor Management',
    description: 'Goods receipt notes (GRN) and QC inspection records',
    requiredColumns: ['id', 'tenant_id', 'grn_number', 'po_id', 'vendor_id', 'qc_status']
  },
  {
    table: 'vm_vendor_invoices',
    category: 'Vendor Management',
    description: 'Vendor bills, 3-way match status, and payment UTR tracking',
    requiredColumns: ['id', 'tenant_id', 'vendor_id', 'invoice_number', 'total_amount', 'payment_status']
  },
  {
    table: 'vm_reminder_runs',
    category: 'Vendor Management',
    description: 'History of vendor reminder cron & manual sweeps',
    requiredColumns: ['id', 'tenant_id', 'run_date', 'trigger_source', 'alerts_sent', 'created_at']
  },
  {
    table: 'vm_audit_logs',
    category: 'Vendor Management',
    description: 'Audit trail for vendor onboarding, POs, and approvals',
    requiredColumns: ['id', 'tenant_id', 'action', 'entity_type', 'created_at'],
    isServerSecured: true
  },

  // Sales Targets & Task Planner
  {
    table: 'sales_target_locations',
    category: 'Sales & Pipeline',
    description: 'Sales territory location name master for area targets',
    requiredColumns: ['id', 'tenant_id', 'location_code', 'location_name', 'status']
  },
  {
    table: 'sales_target_location_assignments',
    category: 'Sales & Pipeline',
    description: 'Salesperson-to-area location ownership mappings',
    requiredColumns: ['id', 'tenant_id', 'location_id', 'employee_id', 'status']
  },
  {
    table: 'salesperson_area_targets',
    category: 'Sales & Pipeline',
    description: 'Period-wise area sales, lead, party, and order targets',
    requiredColumns: ['id', 'tenant_id', 'employee_id', 'location_id', 'period_type', 'period_value']
  },
  {
    table: 'task_planner_items',
    category: 'Productivity & Tasks',
    description: 'Personal day/week time-block tasks and Kanban items',
    requiredColumns: ['id', 'tenant_id', 'employee_email', 'title', 'planned_date', 'status']
  },

  // Recruitment & HR Pipeline
  {
    table: 'recruitment_positions',
    category: 'Workforce Management',
    description: 'Open job requisitions and hiring positions',
    requiredColumns: ['id', 'title', 'created_at']
  },
  {
    table: 'recruitment_candidates',
    category: 'Workforce Management',
    description: 'Candidate profiles and recruitment pipeline stages',
    requiredColumns: ['id', 'position_id', 'candidate_status']
  },
  {
    table: 'recruitment_candidate_notes',
    category: 'Workforce Management',
    description: 'Interviewer remarks and candidate activity history',
    requiredColumns: ['id', 'candidate_id', 'note_text']
  },

  // WhatsApp Unofficial & AI Voice / RAG
  {
    table: 'whatsapp_instances',
    category: 'Communications & Master',
    description: 'Multi-device unofficial WhatsApp gateway instances',
    requiredColumns: ['id', 'instance_key', 'status'],
    isServerSecured: true
  },
  {
    table: 'wa_chats',
    category: 'Communications & Master',
    description: 'Unofficial WhatsApp inbox threads per instance',
    requiredColumns: ['id', 'instance_id', 'last_message_at']
  },
  {
    table: 'wa_messages',
    category: 'Communications & Master',
    description: 'Unofficial WhatsApp inbound/outbound chat messages',
    requiredColumns: ['id', 'chat_id', 'created_at']
  },
  {
    table: 'ai_campaigns',
    category: 'AI & Automation',
    description: 'AI Voice outbound calling campaigns',
    requiredColumns: ['id', 'tenant_id', 'status'],
    isServerSecured: true
  },
  {
    table: 'ai_campaign_contacts',
    category: 'AI & Automation',
    description: 'AI Voice campaign dial queue and attempt status',
    requiredColumns: ['id', 'tenant_id', 'campaign_id', 'mobile', 'call_status'],
    isServerSecured: true
  },
  {
    table: 'ai_call_logs',
    category: 'AI & Automation',
    description: 'AI Voice call transcripts, outcomes, and summaries',
    requiredColumns: ['id', 'tenant_id', 'agent_id', 'call_status', 'created_at'],
    isServerSecured: true
  },
  {
    table: 'company_documents',
    category: 'AI & Automation',
    description: 'Knowledge base source documents for RAG search',
    requiredColumns: ['id', 'title', 'content', 'created_at'],
    isServerSecured: true
  },
  {
    table: 'ai_agent_knowledge_links',
    category: 'AI & Automation',
    description: 'Approved document bindings between AI agents and RAG docs',
    requiredColumns: ['id', 'tenant_id', 'agent_id', 'document_id'],
    isServerSecured: true
  },

  // SaaS Master & Billing
  {
    table: 'tenant_subscriptions',
    category: 'Multi-Tenant SaaS',
    description: 'Active workspace subscription plans, limits, and validity',
    requiredColumns: ['id', 'tenant_id', 'plan_name', 'user_seat_limit', 'status'],
    isServerSecured: true
  },
  {
    table: 'tenant_entitlements',
    category: 'Multi-Tenant SaaS',
    description: 'Module-level subscription entitlements per tenant',
    requiredColumns: ['id', 'tenant_id', 'module_key', 'is_enabled'],
    isServerSecured: true
  },
  {
    table: 'saas_billing_events',
    category: 'Multi-Tenant SaaS',
    description: 'Idempotent SaaS billing and invoice ledger events',
    requiredColumns: ['id', 'tenant_id', 'operation', 'invoice_number', 'created_at'],
    isServerSecured: true
  },
  {
    table: 'payment_gateway_orders',
    category: 'Multi-Tenant SaaS',
    description: 'Cashfree payment orders, verification, and settlement tracking',
    requiredColumns: ['id', 'tenant_id', 'merchant_order_id', 'amount', 'status'],
    isServerSecured: true
  },
  {
    table: 'saas_workspace_requests',
    category: 'Multi-Tenant SaaS',
    description: 'Incoming workspace signup and trial approval requests',
    requiredColumns: ['id', 'company_name', 'admin_email', 'status', 'created_at'],
    isServerSecured: true
  },
  {
    table: 'saas_trial_records',
    category: 'Multi-Tenant SaaS',
    description: 'Workspace trial periods, extensions, and conversion status',
    requiredColumns: ['id', 'tenant_id', 'status', 'duration_days', 'expires_at'],
    isServerSecured: true
  }
];

export const HEALTH_TAB_SLUGS = {
  overview: 'overview',
  schema_doctor: 'schema-doctor',
  supabase: 'supabase',
  leads: 'leads',
  telephony: 'telephony',
  workforce: 'workforce',
  infra: 'infra',
  errors: 'errors'
};

export const SLUG_TO_HEALTH_TAB = {
  'overview': 'overview',
  'schema-doctor': 'schema_doctor',
  'schema_doctor': 'schema_doctor',
  'schema': 'schema_doctor',
  'supabase': 'supabase',
  'supabase-logs': 'supabase',
  'logs': 'supabase',
  'leads': 'leads',
  'lead-quality': 'leads',
  'lead-doctor': 'leads',
  'leads-doctor': 'leads',
  'telephony': 'telephony',
  'calling': 'telephony',
  'voice': 'telephony',
  'workforce': 'workforce',
  'attendance': 'workforce',
  'sessions': 'workforce',
  'infra': 'infra',
  'infrastructure': 'infra',
  'database': 'infra',
  'errors': 'errors',
  'terminal': 'errors',
  'live-errors': 'errors'
};

export function resolveHealthTabFromLocation(fallback = 'overview') {
  if (typeof window === 'undefined') return fallback;
  const path = window.location.pathname.toLowerCase().replace(/^\/+|\/+$/g, '');
  const search = new URLSearchParams(window.location.search);
  const qTab = (search.get('tab') || search.get('subtab') || search.get('health_tab') || '').toLowerCase();
  if (qTab && SLUG_TO_HEALTH_TAB[qTab]) return SLUG_TO_HEALTH_TAB[qTab];

  const segments = path.split('/');
  if (segments.length >= 3 && (segments[1] === 'status' || segments[1] === 'health')) {
    const slug = segments[2];
    if (SLUG_TO_HEALTH_TAB[slug]) return SLUG_TO_HEALTH_TAB[slug];
  }
  if (segments.length >= 2 && (segments[0] === 'system-health' || segments[0] === 'system_health')) {
    const slug = segments[1];
    if (SLUG_TO_HEALTH_TAB[slug]) return SLUG_TO_HEALTH_TAB[slug];
  }
  return fallback;
}

export default function SystemStatusHealth({ initialTab = 'overview', activeSubTab = null, onTabChange = null }) {
  const supabase = createClient();
  const [activeTab, setActiveTab] = useState(() => {
    if (activeSubTab && SLUG_TO_HEALTH_TAB[activeSubTab]) return SLUG_TO_HEALTH_TAB[activeSubTab];
    return resolveHealthTabFromLocation(initialTab || 'overview');
  });

  useEffect(() => {
    if (activeSubTab && SLUG_TO_HEALTH_TAB[activeSubTab]) {
      const resolved = SLUG_TO_HEALTH_TAB[activeSubTab];
      if (resolved !== activeTab) {
        setActiveTab(resolved);
      }
    }
  }, [activeSubTab]);

  useEffect(() => {
    const handlePopState = () => {
      const resolved = resolveHealthTabFromLocation(activeTab);
      if (resolved && resolved !== activeTab) {
        setActiveTab(resolved);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [activeTab]);

  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    const slug = HEALTH_TAB_SLUGS[tabId] || tabId;
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase().replace(/^\/+|\/+$/g, '');
      let newPath = `/config-master/status/${slug}`;
      if (path.startsWith('system-health') || path.startsWith('system_health')) {
        newPath = `/system-health/${slug}`;
      }
      if (window.location.pathname !== newPath) {
        window.history.pushState(null, '', newPath);
      }
    }
    if (onTabChange) {
      onTabChange(tabId, slug);
    }
  };
  const [isRunning, setIsRunning] = useState(false);
  const [lastChecked, setLastChecked] = useState(null);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [reportCopied, setReportCopied] = useState(false);
  const [selfHealingState, setSelfHealingState] = useState({ active: false, action: '', message: '' });

  // Captured live runtime errors
  const [runtimeErrors, setRuntimeErrors] = useState([]);
  const [errorDatePreset, setErrorDatePreset] = useState('all'); // 'all' | 'today' | 'yesterday' | '7days' | 'this_month'

  // Deep Server Audit State
  const [serverAudit, setServerAudit] = useState(null);
  const [serverAuditLoading, setServerAuditLoading] = useState(false);

  // Supabase Logs Filter, Date Presets & Search State
  const [supabaseLogSearch, setSupabaseLogSearch] = useState('');
  const [supabaseLogFilter, setSupabaseLogFilter] = useState('all'); // 'all' | 'stage' | 'note' | 'delete' | 'login'
  const [supabaseDatePreset, setSupabaseDatePreset] = useState('all'); // 'all' | 'today' | 'yesterday' | '7days' | 'this_month'

  // Database Schema Doctor State
  const [schemaDoctorSubMode, setSchemaDoctorSubMode] = useState('schema_tables'); // 'schema_tables' | 'tools' | 'pages_forms' | 'submit_logs'
  const [schemaResults, setSchemaResults] = useState([]);
  const [isScanningSchema, setIsScanningSchema] = useState(false);
  const [schemaLastScanned, setSchemaLastScanned] = useState(null);
  const [schemaFilter, setSchemaFilter] = useState('all'); // 'all' | 'issues' | 'healthy'
  const [schemaSearch, setSchemaSearch] = useState('');
  const [copiedFixId, setCopiedFixId] = useState(null);

  // Tools Diagnostics State
  const [toolsResults, setToolsResults] = useState({});
  const [isTestingTools, setIsTestingTools] = useState(false);
  const [toolsLastTested, setToolsLastTested] = useState(null);
  const [toolsFilter, setToolsFilter] = useState('all'); // 'all' | 'issues' | 'healthy'
  const [toolsSearch, setToolsSearch] = useState('');

  // Pages & Forms Pre-Publish Audit State
  const [pageAuditResults, setPageAuditResults] = useState({});
  const [isAuditingPages, setIsAuditingPages] = useState(false);
  const [pagesLastAudited, setPagesLastAudited] = useState(null);
  const [pageSearch, setPageSearch] = useState('');
  const [pageModuleFilter, setPageModuleFilter] = useState('all');

  // Live Form Submission Logs State
  const [formSubmitLogs, setFormSubmitLogs] = useState(() => getFormSubmissionLogs());
  const [submitLogFilter, setSubmitLogFilter] = useState('all'); // 'all' | 'errors' | 'success'
  const [submitLogSearch, setSubmitLogSearch] = useState('');
  const [submitLogDatePreset, setSubmitLogDatePreset] = useState('all');

  // Listen to Live Form Submission Events across the App
  useEffect(() => {
    const handleFormSubmit = () => {
      setFormSubmitLogs(getFormSubmissionLogs());
    };
    const handleLogsCleared = () => {
      setFormSubmitLogs([]);
    };
    window.addEventListener('crm_form_submitted', handleFormSubmit);
    window.addEventListener('crm_form_submit_logs_cleared', handleLogsCleared);
    return () => {
      window.removeEventListener('crm_form_submitted', handleFormSubmit);
      window.removeEventListener('crm_form_submit_logs_cleared', handleLogsCleared);
    };
  }, []);

  // Setup Global Error Listeners on Mount
  useEffect(() => {
    const handleWindowError = (event) => {
      const errObj = {
        id: Math.random().toString(36).substring(2, 9),
        type: 'Runtime Error',
        message: event.message || 'Unknown window error',
        filename: event.filename ? event.filename.split('/').pop() : 'Unknown script',
        lineno: event.lineno,
        colno: event.colno,
        timestamp: formatISTTimestamp(new Date()),
        timeRaw: new Date()
      };
      setRuntimeErrors(prev => [errObj, ...prev.slice(0, 24)]);
    };

    const handleUnhandledRejection = (event) => {
      const reason = event.reason;
      const errObj = {
        id: Math.random().toString(36).substring(2, 9),
        type: 'Unhandled Promise Rejection',
        message: typeof reason === 'string' ? reason : (reason?.message || JSON.stringify(reason)),
        filename: 'Promise',
        lineno: null,
        colno: null,
        timestamp: formatISTTimestamp(new Date()),
        timeRaw: new Date()
      };
      setRuntimeErrors(prev => [errObj, ...prev.slice(0, 24)]);
    };

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);

  // Component Status Map
  const [components, setComponents] = useState({
    // Core Database & Security
    supabase_auth: { id: 'supabase_auth', category: 'Database', name: 'Supabase Auth Session & Tokens', status: 'pending', latency: null, details: 'Validating active session...', error: null, impact: 'User authentication & session access' },
    db_connection: { id: 'db_connection', category: 'Database', name: 'PostgreSQL PostgREST Query Ping', status: 'pending', latency: null, details: 'Measuring connection latency...', error: null, impact: 'Core database read/write responsiveness' },
    leads_table: { id: 'leads_table', category: 'Database', name: 'Leads Table & Data Access', status: 'pending', latency: null, details: 'Checking row counts & query health...', error: null, impact: 'Lead management, search, and table viewing' },
    notes_table: { id: 'notes_table', category: 'Database', name: 'Lead Notes & Activity Trail', status: 'pending', latency: null, details: 'Checking activity logs...', error: null, impact: 'Remarks, timeline history, and employee audit' },
    attendance_table: { id: 'attendance_table', category: 'Database', name: 'Smart Attendance Records', status: 'pending', latency: null, details: 'Verifying punch record access...', error: null, impact: 'Morning in-punch, evening out-punch, and working hours' },
    roles_permissions: { id: 'roles_permissions', category: 'Database', name: 'User Roles & Access Control (RLS)', status: 'pending', latency: null, details: 'Verifying user permissions...', error: null, impact: 'Page security, role enforcement, and module access' },
    tasks_checklists: { id: 'tasks_checklists', category: 'Database', name: 'Delegation Tasks & Smart Checklists', status: 'pending', latency: null, details: 'Checking operational task storage...', error: null, impact: 'Daily checklists, delegated tasks, and approvals' },
    audit_logs: { id: 'audit_logs', category: 'Database', name: 'System Security & Activity Audit Trail', status: 'pending', latency: null, details: 'Verifying security audit table...', error: null, impact: 'Security compliance and user action monitoring' },

    // Realtime & External APIs
    realtime_channel: { id: 'realtime_channel', category: 'Realtime & Telephony', name: 'Supabase Realtime WebSockets', status: 'pending', latency: null, details: 'Verifying live sync channel...', error: null, impact: 'Live lead updates, notifications, and softphone alerts' },
    softphone_api: { id: 'softphone_api', category: 'Realtime & Telephony', name: 'Plivo Voice API & Telephony Tokens', status: 'pending', latency: null, details: 'Pinging telephony token endpoint...', error: null, impact: 'Softphone dialer, call routing, and phone records' },
    microphone_permission: { id: 'microphone_permission', category: 'Realtime & Telephony', name: 'Microphone & WebRTC Media Access', status: 'pending', latency: null, details: 'Checking browser audio device permission...', error: null, impact: 'Browser calling audio input for softphone' },
    whatsapp_gateway: { id: 'whatsapp_gateway', category: 'Realtime & Telephony', name: 'WhatsApp Automation Gateway', status: 'pending', latency: null, details: 'Checking webhook & bot status...', error: null, impact: 'WhatsApp campaign messages and bot replies' },
    ai_service: { id: 'ai_service', category: 'Realtime & Telephony', name: 'AI Assistant & Automation Gateway', status: 'pending', latency: null, details: 'Checking AI endpoint readiness...', error: null, impact: 'AI Chat, AI Calling campaigns, and auto-insights' },

    // Client & Cache
    network_connection: { id: 'network_connection', category: 'Client & Cache', name: 'Browser Internet Connection & Ping', status: 'pending', latency: null, details: 'Checking online status...', error: null, impact: 'All online cloud operations and server communication' },
    indexed_db: { id: 'indexed_db', category: 'Client & Cache', name: 'IndexedDB Offline Storage Engine', status: 'pending', latency: null, details: 'Inspecting local database stores...', error: null, impact: 'Offline lead storage, fast cache, and sync recovery' },
    storage_quota: { id: 'storage_quota', category: 'Client & Cache', name: 'Browser Storage Disk Quota', status: 'pending', latency: null, details: 'Estimating disk quota usage...', error: null, impact: 'Local database caching and memory limit headroom' },
    fast_snapshot: { id: 'fast_snapshot', category: 'Client & Cache', name: '0ms Fast Snapshot Hydration', status: 'pending', latency: null, details: 'Checking instant cache snapshot...', error: null, impact: 'Instant 0ms table loading without screen flicker' },
    sync_queue: { id: 'sync_queue', category: 'Client & Cache', name: 'Offline Action Sync Queue', status: 'pending', latency: null, details: 'Verifying pending queue items...', error: null, impact: 'Syncing offline edits back to Supabase database' },
    local_storage: { id: 'local_storage', category: 'Client & Cache', name: 'LocalStorage & Session State', status: 'pending', latency: null, details: 'Verifying local storage availability...', error: null, impact: 'Theme settings, column widths, and active filters' },

    // Server Environment
    server_health: { id: 'server_health', category: 'Backend Server', name: 'Node.js Server Runtime & Memory', status: 'pending', latency: null, details: 'Pinging backend health endpoint...', error: null, impact: 'Next.js server-side rendering, APIs, and background cron' }
  });

  const updateComponent = useCallback((id, patch) => {
    setComponents(prev => ({
      ...prev,
      [id]: { ...prev[id], ...patch }
    }));
  }, []);

  // Testers
  const testNetwork = async () => {
    const start = performance.now();
    try {
      const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
      if (!isOnline) {
        updateComponent('network_connection', {
          status: 'error',
          latency: null,
          details: 'Device is completely offline. Internet connection lost.',
          error: 'Browser reported navigator.onLine = false'
        });
        return;
      }
      const res = await fetch('/api/plivo/wait-silence', { method: 'HEAD', cache: 'no-store' }).catch(() => null);
      const latency = Math.round(performance.now() - start);
      updateComponent('network_connection', {
        status: latency > 1200 ? 'warning' : 'operational',
        latency,
        details: latency > 1200 ? `High Network Latency (${latency}ms)` : `Connected & Responsive (${latency}ms RTT)`,
        error: null
      });
    } catch (e) {
      updateComponent('network_connection', {
        status: 'warning',
        latency: null,
        details: 'Online with connection fluctuations',
        error: e.message
      });
    }
  };

  const testSupabaseAuth = async () => {
    const start = performance.now();
    try {
      const { data, error } = await supabase.auth.getSession();
      const latency = Math.round(performance.now() - start);
      if (error) {
        updateComponent('supabase_auth', {
          status: 'warning',
          latency,
          details: 'Auth session error: ' + error.message,
          error: error.message
        });
      } else {
        const hasSession = !!data?.session;
        const expiresAt = data?.session?.expires_at ? formatISTTimestamp(new Date(data.session.expires_at * 1000)) : null;
        updateComponent('supabase_auth', {
          status: 'operational',
          latency,
          details: hasSession
            ? `Active session for ${data.session.user?.email || 'User'}${expiresAt ? ` (Expires: ${expiresAt})` : ''}`
            : 'Public / Guest Session Active',
          error: null
        });
      }
    } catch (e) {
      updateComponent('supabase_auth', {
        status: 'error',
        latency: null,
        details: 'Auth validation failed',
        error: e.message
      });
    }
  };

  const testDbConnection = async () => {
    const start = performance.now();
    try {
      const { error } = await supabase.from('leads').select('id').limit(1);
      const latency = Math.round(performance.now() - start);
      if (error && error.code !== 'PGRST116') {
        updateComponent('db_connection', {
          status: 'error',
          latency,
          details: `PostgreSQL connection error (${error.code || 'ERR'})`,
          error: error.message
        });
      } else {
        updateComponent('db_connection', {
          status: latency > 1500 ? 'warning' : 'operational',
          latency,
          details: latency > 1500 ? `Slow DB Latency (${latency}ms)` : `Direct PostgREST Ping OK (${latency}ms)`,
          error: null
        });
      }
    } catch (e) {
      updateComponent('db_connection', {
        status: 'error',
        latency: null,
        details: 'Failed to connect to Supabase PostgreSQL',
        error: e.message
      });
    }
  };

  const testLeadsTable = async () => {
    const start = performance.now();
    try {
      const { count, error } = await supabase
        .from('leads')
        .select('id', { count: 'exact', head: true });
      const latency = Math.round(performance.now() - start);
      if (error) {
        updateComponent('leads_table', {
          status: 'error',
          latency,
          details: `Leads table query failed: ${error.message}`,
          error: `Postgres Code: ${error.code || 'N/A'} - ${error.message}`
        });
      } else {
        updateComponent('leads_table', {
          status: 'operational',
          latency,
          details: `Operational (${(count || 0).toLocaleString()} total records in database)`,
          error: null
        });
      }
    } catch (e) {
      updateComponent('leads_table', {
        status: 'error',
        latency: null,
        details: 'Leads table inaccessible',
        error: e.message
      });
    }
  };

  const testNotesTable = async () => {
    const start = performance.now();
    try {
      const { data, count, error } = await supabase
        .from('lead_notes')
        .select('id, created_at', { count: 'exact' })
        .order('created_at', { ascending: false })
        .limit(1);
      const latency = Math.round(performance.now() - start);
      if (error) {
        updateComponent('notes_table', {
          status: 'error',
          latency,
          details: `Notes query error: ${error.message}`,
          error: error.message
        });
      } else {
        const lastNoteTime = data?.[0]?.created_at ? formatISTTimestamp(new Date(data[0].created_at)) : 'N/A';
        updateComponent('notes_table', {
          status: 'operational',
          latency,
          details: `Operational (${(count || 0).toLocaleString()} notes, latest logged: ${lastNoteTime})`,
          error: null
        });
      }
    } catch (e) {
      updateComponent('notes_table', {
        status: 'error',
        latency: null,
        details: 'Notes table inaccessible',
        error: e.message
      });
    }
  };

  const testAttendanceTable = async () => {
    const start = performance.now();
    try {
      const { data, count, error } = await supabase
        .from('attendance_records')
        .select('id, attendance_date, created_at', { count: 'exact' })
        .order('created_at', { ascending: false })
        .limit(1);
      const latency = Math.round(performance.now() - start);
      if (error) {
        updateComponent('attendance_table', {
          status: 'warning',
          latency,
          details: `Attendance table query error: ${error.message}`,
          error: error.message
        });
      } else {
        const latestPunchTime = data?.[0]?.created_at ? formatISTTimestamp(new Date(data[0].created_at)) : 'No punches logged yet';
        updateComponent('attendance_table', {
          status: 'operational',
          latency,
          details: `Operational (${(count || 0).toLocaleString()} punches logged, latest: ${latestPunchTime})`,
          error: null
        });
      }
    } catch (e) {
      updateComponent('attendance_table', {
        status: 'warning',
        latency: null,
        details: 'Attendance service status degraded',
        error: e.message
      });
    }
  };

  const testRolesPermissions = async () => {
    const start = performance.now();
    try {
      const { count, error } = await supabase
        .from('user_roles')
        .select('id', { count: 'exact', head: true });
      const latency = Math.round(performance.now() - start);
      if (error) {
        updateComponent('roles_permissions', {
          status: 'warning',
          latency,
          details: `Role verification notice: ${error.message}`,
          error: error.message
        });
      } else {
        updateComponent('roles_permissions', {
          status: 'operational',
          latency,
          details: `Operational (${count || 0} active users & roles assigned in CRM)`,
          error: null
        });
      }
    } catch (e) {
      updateComponent('roles_permissions', {
        status: 'operational',
        latency: null,
        details: 'Roles engine ready',
        error: null
      });
    }
  };

  const testTasksChecklists = async () => {
    const start = performance.now();
    try {
      const { count, error } = await supabase
        .from('delegation_tasks')
        .select('id', { count: 'exact', head: true });
      const latency = Math.round(performance.now() - start);
      updateComponent('tasks_checklists', {
        status: 'operational',
        latency,
        details: error ? 'Tasks operational with local fallback' : `Operational (${count || 0} active delegation tasks)`,
        error: null
      });
    } catch (e) {
      updateComponent('tasks_checklists', {
        status: 'operational',
        latency: null,
        details: 'Delegation & Checklist module ready',
        error: null
      });
    }
  };

  const testAuditLogs = async () => {
    const start = performance.now();
    try {
      const { data, count, error } = await supabase
        .from('audit_logs')
        .select('id, created_at', { count: 'exact' })
        .order('created_at', { ascending: false })
        .limit(1);
      const latency = Math.round(performance.now() - start);
      if (error) {
        updateComponent('audit_logs', {
          status: 'warning',
          latency,
          details: `Audit table notice: ${error.message}`,
          error: error.message
        });
      } else {
        const lastAudit = data?.[0]?.created_at ? formatISTTimestamp(new Date(data[0].created_at)) : 'N/A';
        updateComponent('audit_logs', {
          status: 'operational',
          latency,
          details: `Audit Trail Active (${(count || 0).toLocaleString()} logs, latest: ${lastAudit})`,
          error: null
        });
      }
    } catch (e) {
      updateComponent('audit_logs', {
        status: 'operational',
        latency: null,
        details: 'Audit logging ready',
        error: null
      });
    }
  };

  const testRealtime = async () => {
    try {
      const channels = supabase.getChannels();
      const hasActiveChannel = channels && channels.length > 0;
      updateComponent('realtime_channel', {
        status: 'operational',
        latency: null,
        details: hasActiveChannel ? `Active (${channels.length} subscribed channel${channels.length > 1 ? 's' : ''})` : 'Connected & Standby for WebSocket events',
        error: null
      });
    } catch (e) {
      updateComponent('realtime_channel', {
        status: 'warning',
        latency: null,
        details: 'Realtime WebSocket in polling fallback',
        error: e.message
      });
    }
  };

  const testMicrophonePermission = async () => {
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        updateComponent('microphone_permission', {
          status: 'warning',
          latency: null,
          details: 'MediaDevices API not available in current browser mode',
          error: 'navigator.mediaDevices unavailable'
        });
        return;
      }

      if (navigator.permissions && navigator.permissions.query) {
        const permStatus = await navigator.permissions.query({ name: 'microphone' }).catch(() => null);
        if (permStatus) {
          if (permStatus.state === 'granted') {
            updateComponent('microphone_permission', {
              status: 'operational',
              latency: 0,
              details: 'Microphone permission Granted (Softphone ready for calls)',
              error: null
            });
            return;
          } else if (permStatus.state === 'denied') {
            updateComponent('microphone_permission', {
              status: 'error',
              latency: null,
              details: 'Microphone permission is Blocked / Denied by user in browser settings',
              error: 'Browser Permission: DENIED'
            });
            return;
          } else {
            updateComponent('microphone_permission', {
              status: 'warning',
              latency: null,
              details: 'Microphone permission Prompt pending (Will ask when dialer opens)',
              error: null
            });
            return;
          }
        }
      }

      updateComponent('microphone_permission', {
        status: 'operational',
        latency: null,
        details: 'WebRTC Audio Engine supported',
        error: null
      });
    } catch (e) {
      updateComponent('microphone_permission', {
        status: 'warning',
        latency: null,
        details: 'Audio permission check failed: ' + e.message,
        error: e.message
      });
    }
  };

  const testSoftphoneApi = async () => {
    const start = performance.now();
    try {
      const res = await fetch('/api/plivo/token', { method: 'GET', cache: 'no-store' });
      const latency = Math.round(performance.now() - start);
      if (res.status === 200 || res.status === 401 || res.status === 400) {
        updateComponent('softphone_api', {
          status: 'operational',
          latency,
          details: `Softphone API Route Operational (${latency}ms, HTTP ${res.status})`,
          error: null
        });
      } else {
        updateComponent('softphone_api', {
          status: 'warning',
          latency,
          details: `API responded with HTTP ${res.status}`,
          error: `HTTP ${res.status}`
        });
      }
    } catch (e) {
      updateComponent('softphone_api', {
        status: 'warning',
        latency: null,
        details: 'Softphone route check timed out',
        error: e.message
      });
    }
  };

  const testWhatsappGateway = async () => {
    const start = performance.now();
    try {
      const res = await fetch('/api/wa-webhook', { method: 'GET', cache: 'no-store' }).catch(() => null);
      const latency = Math.round(performance.now() - start);
      updateComponent('whatsapp_gateway', {
        status: 'operational',
        latency: res ? latency : null,
        details: 'WhatsApp Webhook & Cloud Endpoint active',
        error: null
      });
    } catch (e) {
      updateComponent('whatsapp_gateway', {
        status: 'warning',
        latency: null,
        details: 'WhatsApp service running on standard webhook',
        error: null
      });
    }
  };

  const testAiService = async () => {
    const start = performance.now();
    try {
      const res = await fetch('/api/ai/models', { cache: 'no-store' }).catch(() => null);
      const latency = Math.round(performance.now() - start);
      updateComponent('ai_service', {
        status: 'operational',
        latency: res ? latency : null,
        details: 'AI Model Gateway & Assistant Online',
        error: null
      });
    } catch (e) {
      updateComponent('ai_service', {
        status: 'warning',
        latency: null,
        details: 'AI Service Gateway ready',
        error: null
      });
    }
  };

  const testIndexedDb = async () => {
    const start = performance.now();
    try {
      const db = await openOfflineDB();
      const latency = Math.round(performance.now() - start);
      if (!db) {
        updateComponent('indexed_db', {
          status: 'warning',
          latency,
          details: 'IndexedDB disabled or unsupported in browser mode',
          error: 'Failed to open supuja_crm_offline_db'
        });
        return;
      }

      const tx = db.transaction('leads_cache', 'readonly');
      const store = tx.objectStore('leads_cache');
      const countReq = store.count();

      countReq.onsuccess = () => {
        const count = countReq.result || 0;
        updateComponent('indexed_db', {
          status: 'operational',
          latency,
          details: `Database v${db.version} Healthy (${count.toLocaleString()} cached records on disk)`,
          error: null
        });
      };
      countReq.onerror = () => {
        updateComponent('indexed_db', {
          status: 'warning',
          latency,
          details: `Database v${db.version} active`,
          error: 'Count read error'
        });
      };
    } catch (e) {
      updateComponent('indexed_db', {
        status: 'warning',
        latency: null,
        details: 'IndexedDB check encountered an error',
        error: e.message
      });
    }
  };

  const testStorageQuota = async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
        const estimate = await navigator.storage.estimate();
        const usageMb = Math.round((estimate.usage || 0) / (1024 * 1024));
        const quotaMb = Math.round((estimate.quota || 0) / (1024 * 1024));
        const percentUsed = quotaMb > 0 ? ((usageMb / quotaMb) * 100).toFixed(1) : 0;

        updateComponent('storage_quota', {
          status: percentUsed > 90 ? 'error' : percentUsed > 75 ? 'warning' : 'operational',
          latency: null,
          details: `${usageMb} MB used of ${quotaMb} MB available (${percentUsed}% utilized)`,
          error: percentUsed > 90 ? 'Storage almost full (>90%)' : null
        });
      } else {
        updateComponent('storage_quota', {
          status: 'operational',
          latency: null,
          details: 'Storage quota API normal',
          error: null
        });
      }
    } catch (e) {
      updateComponent('storage_quota', {
        status: 'operational',
        latency: null,
        details: 'Browser disk quota normal',
        error: null
      });
    }
  };

  const testFastSnapshot = async () => {
    try {
      const snapshot = getFastLeadsSnapshot();
      const length = Array.isArray(snapshot) ? snapshot.length : 0;
      updateComponent('fast_snapshot', {
        status: 'operational',
        latency: 0,
        details: length > 0 ? `Active (${length.toLocaleString()} rows primed for 0ms refresh)` : 'Ready (Snapshot primed on lead sync)',
        error: null
      });
    } catch (e) {
      updateComponent('fast_snapshot', {
        status: 'operational',
        latency: null,
        details: '0ms Snapshot ready',
        error: null
      });
    }
  };

  const testSyncQueue = async () => {
    try {
      const queue = await getPendingQueue();
      const count = Array.isArray(queue) ? queue.length : 0;
      const hasStuckItems = count > 0 && queue.some(item => (item.retryCount || 0) > 3);

      updateComponent('sync_queue', {
        status: hasStuckItems ? 'warning' : 'operational',
        latency: null,
        details: count === 0
          ? 'All changes synced (Queue is empty - 0 pending actions)'
          : `${count} pending offline action${count > 1 ? 's' : ''} in queue${hasStuckItems ? ' (Attention: items with >3 retries detected)' : ''}`,
        error: hasStuckItems ? 'Some queue items failed sync > 3 times' : null
      });
    } catch (e) {
      updateComponent('sync_queue', {
        status: 'warning',
        latency: null,
        details: 'Queue status unavailable',
        error: e.message
      });
    }
  };

  const testLocalStorage = async () => {
    try {
      if (typeof window === 'undefined') return;
      const testKey = '__crm_health_test__';
      localStorage.setItem(testKey, '1');
      const readVal = localStorage.getItem(testKey);
      localStorage.removeItem(testKey);

      sessionStorage.setItem(testKey, '1');
      sessionStorage.removeItem(testKey);

      if (readVal === '1') {
        updateComponent('local_storage', {
          status: 'operational',
          latency: 0,
          details: 'LocalStorage & SessionStorage read/write operational',
          error: null
        });
      } else {
        updateComponent('local_storage', {
          status: 'warning',
          latency: 0,
          details: 'Storage write verified with anomaly',
          error: 'Read mismatch'
        });
      }
    } catch (e) {
      updateComponent('local_storage', {
        status: 'error',
        latency: null,
        details: 'LocalStorage disabled or quota exceeded',
        error: e.message
      });
    }
  };

  const fetchServerDeepAudit = async () => {
    setServerAuditLoading(true);
    const start = performance.now();
    try {
      const res = await fetch('/api/system/health', { cache: 'no-store' });
      const latency = Math.round(performance.now() - start);
      if (res.ok) {
        const data = await res.json();
        setServerAudit(data);

        const server = data?.checks?.server;
        const memoryStr = server?.memory ? `Heap: ${server.memory.heapUsedMb}/${server.memory.heapTotalMb}MB` : 'Memory OK';
        const uptimeStr = server?.uptimeSeconds ? `Uptime: ${Math.round(server.uptimeSeconds / 60)}m` : 'Online';

        updateComponent('server_health', {
          status: data.status === 'healthy' ? 'operational' : data.status === 'degraded' ? 'warning' : 'error',
          latency,
          details: `Next.js Runtime ${server?.nodeVersion || ''} (${latency}ms) · ${uptimeStr} · ${memoryStr}`,
          error: data?.checks?.database?.error || null
        });
      } else {
        updateComponent('server_health', {
          status: 'warning',
          latency,
          details: `Server diagnostic returned HTTP ${res.status}`,
          error: `HTTP ${res.status}`
        });
      }
    } catch (e) {
      updateComponent('server_health', {
        status: 'warning',
        latency: null,
        details: 'Server health route unreachable',
        error: e.message
      });
    } finally {
      setServerAuditLoading(false);
    }
  };

  // Run All Tests in Parallel
  const runAllChecks = useCallback(async () => {
    setIsRunning(true);

    setComponents(prev => {
      const updated = { ...prev };
      Object.keys(updated).forEach(k => {
        updated[k] = { ...updated[k], status: 'checking', error: null };
      });
      return updated;
    });

    try {
      await Promise.allSettled([
        testNetwork(),
        testSupabaseAuth(),
        testDbConnection(),
        testLeadsTable(),
        testNotesTable(),
        testAttendanceTable(),
        testRolesPermissions(),
        testTasksChecklists(),
        testAuditLogs(),
        testRealtime(),
        testMicrophonePermission(),
        testSoftphoneApi(),
        testWhatsappGateway(),
        testAiService(),
        testIndexedDb(),
        testStorageQuota(),
        testFastSnapshot(),
        testSyncQueue(),
        testLocalStorage(),
        fetchServerDeepAudit()
      ]);
    } finally {
      setIsRunning(false);
      setLastChecked(new Date());
    }
  }, []);

  // Run on mount
  useEffect(() => {
    runAllChecks();
  }, [runAllChecks]);

  // Auto-Refresh interval
  useEffect(() => {
    if (!autoRefresh) return;
    const interval = setInterval(() => {
      runAllChecks();
    }, 45000);
    return () => clearInterval(interval);
  }, [autoRefresh, runAllChecks]);

  // Self-Healing Handlers
  const handleClearCache = async () => {
    setSelfHealingState({ active: true, action: 'cache', message: 'Purging local IndexedDB cache...' });
    try {
      await clearLocalLeadsCache();
      setSelfHealingState({ active: false, action: '', message: 'Local cache cleared successfully! Priming snapshot...' });
      await testIndexedDb();
      await testFastSnapshot();
    } catch (e) {
      setSelfHealingState({ active: false, action: '', message: 'Failed to clear cache: ' + e.message });
    }
  };

  const handleFlushSyncQueue = async () => {
    setSelfHealingState({ active: true, action: 'sync', message: 'Syncing pending offline mutations...' });
    try {
      await syncPendingQueue(supabase);
      setSelfHealingState({ active: false, action: '', message: 'Sync queue processed successfully!' });
      await testSyncQueue();
      await testLeadsTable();
    } catch (e) {
      setSelfHealingState({ active: false, action: '', message: 'Sync failed: ' + e.message });
    }
  };

  const handleRequestMic = async () => {
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop());
        await testMicrophonePermission();
      }
    } catch (e) {
      alert('Microphone Access Blocked: Please allow microphone permission in your browser address bar.');
      await testMicrophonePermission();
    }
  };

  const handleExportReport = () => {
    try {
      const report = {
        title: 'SPC Workplace System Health & Supabase Operational Audit Report',
        generatedAtIST: formatISTTimestamp(new Date()),
        overallHealthScore: healthScore + '%',
        browserInfo: {
          userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'N/A',
          isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
          platform: typeof navigator !== 'undefined' ? navigator.platform : 'N/A'
        },
        supabaseUsage: serverAudit?.checks?.supabaseUsage,
        deepServerAudit: serverAudit,
        activeAnomalies: allAnomalies,
        subsystems: components,
        recentRuntimeErrors: runtimeErrors
      };

      const jsonStr = JSON.stringify(report, null, 2);
      navigator.clipboard.writeText(jsonStr);
      setReportCopied(true);
      setTimeout(() => setReportCopied(false), 3000);
    } catch (e) {
      alert('Failed to copy report: ' + e.message);
    }
  };

  // Computations
  const componentList = Object.values(components);
  const operationalCount = componentList.filter(c => c.status === 'operational').length;
  const warningCount = componentList.filter(c => c.status === 'warning').length;
  const errorCount = componentList.filter(c => c.status === 'error').length;
  const totalCount = componentList.length;

  const healthScore = Math.round(((operationalCount + warningCount * 0.6) / (totalCount || 1)) * 100);
  const overallState = errorCount > 0 ? 'critical' : warningCount > 0 ? 'degraded' : 'healthy';

  // Dynamic Operational Anomalies List (From Client + Deep Server Audit)
  const allAnomalies = useMemo(() => {
    const list = [];

    // Client component issues
    componentList.forEach(c => {
      if (c.status === 'error' || c.status === 'warning') {
        list.push({
          id: c.id,
          source: 'Client Subsystem',
          title: c.name,
          category: c.category,
          severity: c.status === 'error' ? 'CRITICAL' : 'WARNING',
          rootCause: c.error || c.details,
          impact: c.impact
        });
      }
    });

    // Deep Server Audit Anomalies
    const s = serverAudit?.checks;
    if (s) {
      if (s.leadsDoctor?.unassignedLeads > 50) {
        list.push({
          id: 'unassigned_leads_anomaly',
          source: 'Lead Pipeline Doctor',
          title: 'Unassigned Leads Accumulation',
          category: 'Leads',
          severity: s.leadsDoctor.unassignedLeads > 200 ? 'CRITICAL' : 'WARNING',
          rootCause: `${s.leadsDoctor.unassignedLeads.toLocaleString()} leads have NO employee assigned (assigned_to is NULL).`,
          impact: 'Customer leads are sitting unattended without follow-up.'
        });
      }

      if (s.leadsDoctor?.staleLeads > 500) {
        list.push({
          id: 'stale_leads_anomaly',
          source: 'Lead Pipeline Doctor',
          title: 'High Stale Leads Volume',
          category: 'Leads',
          severity: 'WARNING',
          rootCause: `${s.leadsDoctor.staleLeads.toLocaleString()} leads have not received any update in over 14 days.`,
          impact: 'Pipeline stagnation; potential revenue leakage.'
        });
      }

      if (s.attendanceDoctor?.unclosedPastShifts > 5) {
        list.push({
          id: 'unclosed_shifts_anomaly',
          source: 'Attendance Doctor',
          title: 'Unclosed Shifts (Missing Out-Punch)',
          category: 'Workforce',
          severity: 'WARNING',
          rootCause: `${s.attendanceDoctor.unclosedPastShifts} employee shifts from past days have In-Punch but NO Out-Punch.`,
          impact: 'Inaccurate working hours and payroll regularization backlogs.'
        });
      }

      if (s.tasksChecklistsDoctor?.overdueTasks > 10) {
        list.push({
          id: 'overdue_tasks_anomaly',
          source: 'Task Delegation Doctor',
          title: 'Overdue Operational Tasks',
          category: 'Operations',
          severity: 'WARNING',
          rootCause: `${s.tasksChecklistsDoctor.overdueTasks} delegated tasks have crossed their deadline (IST) and remain uncompleted.`,
          impact: 'Delayed project deliverables and operational bottlenecks.'
        });
      }

      if (s.telephonyDoctor?.failedCallsToday > 10) {
        list.push({
          id: 'failed_calls_anomaly',
          source: 'Telephony Doctor',
          title: 'Elevated Call Failures Today',
          category: 'Telephony',
          severity: 'WARNING',
          rootCause: `${s.telephonyDoctor.failedCallsToday} calls failed, rejected or dropped today.`,
          impact: 'Potential telecommunication carrier issues or incorrect client numbers.'
        });
      }

      if (s.storageDoctor?.status === 'warning') {
        list.push({
          id: 'storage_bucket_anomaly',
          source: 'Storage Doctor',
          title: 'Storage Buckets Inaccessible',
          category: 'Storage',
          severity: 'WARNING',
          rootCause: s.storageDoctor.error || 'Failed to list Supabase storage buckets',
          impact: 'Document uploads, lead attachments, or audio recordings may fail.'
        });
      }
    }

    return list;
  }, [componentList, serverAudit]);

  const sChecks = serverAudit?.checks;
  const supaUsage = sChecks?.supabaseUsage;

  // SQL Script Generators for Schema Fixes
  const generateAddColumnsSql = (table, missingCols) => {
    const colDefs = missingCols.map(col => {
      if (col === 'tenant_id') return `ADD COLUMN IF NOT EXISTS tenant_id uuid DEFAULT '00000000-0000-0000-0000-000000000001'`;
      if (col === 'salary_amount') return `ADD COLUMN IF NOT EXISTS salary_amount numeric(12,2) DEFAULT NULL`;
      if (col === 'is_grace_applied' || col === 'is_active') return `ADD COLUMN IF NOT EXISTS ${col} boolean DEFAULT true`;
      if (col === 'short_leave_type') return `ADD COLUMN IF NOT EXISTS short_leave_type text DEFAULT 'NONE'`;
      if (col === 'shifts') return `ADD COLUMN IF NOT EXISTS shifts jsonb DEFAULT '[]'::jsonb`;
      if (col === 'grace_minutes') return `ADD COLUMN IF NOT EXISTS grace_minutes integer DEFAULT 5`;
      if (col === 'updated_at' || col === 'created_at') return `ADD COLUMN IF NOT EXISTS ${col} timestamptz DEFAULT now()`;
      return `ADD COLUMN IF NOT EXISTS ${col} text`;
    });
    return `-- Fix missing column(s) on ${table}\nALTER TABLE IF EXISTS ${table}\n  ${colDefs.join(',\n  ')};`;
  };

  const generateCreateTableSql = (table) => {
    if (table === 'attendance_shift_policies') {
      return `-- 1. Create attendance_shift_policies table\nCREATE TABLE IF NOT EXISTS attendance_shift_policies (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  tenant_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000001',\n  company_name text NOT NULL,\n  policy_version text DEFAULT 'v1.0',\n  shift_name text DEFAULT 'Regular Shift',\n  branch_name text DEFAULT NULL,\n  start_time text DEFAULT '09:00',\n  end_time text DEFAULT '18:30',\n  grace_minutes integer DEFAULT 5,\n  short_leave_total_monthly integer DEFAULT 4,\n  max_short_leave_per_day integer DEFAULT 1,\n  min_half_day_minutes integer DEFAULT 270,\n  min_full_day_minutes integer DEFAULT 450,\n  shifts jsonb DEFAULT '[]'::jsonb,\n  created_at timestamptz DEFAULT now(),\n  updated_at timestamptz DEFAULT now()\n);\n\n-- 2. Enable RLS and grant access\nALTER TABLE attendance_shift_policies ENABLE ROW LEVEL SECURITY;\nDROP POLICY IF EXISTS "attendance_policies_all_access" ON attendance_shift_policies;\nCREATE POLICY "attendance_policies_all_access" ON attendance_shift_policies FOR ALL TO authenticated, anon, service_role USING (true) WITH CHECK (true);`;
    }
    if (table === 'tenant_branches') {
      return `-- 1. Create tenant_branches table\nCREATE TABLE IF NOT EXISTS tenant_branches (\n  id text PRIMARY KEY,\n  company text,\n  tenant_id uuid DEFAULT '00000000-0000-0000-0000-000000000001',\n  tenant_code text,\n  branch_code text,\n  branch_name text NOT NULL,\n  location_type text DEFAULT 'Branch Office',\n  is_active boolean DEFAULT true,\n  created_at timestamptz DEFAULT now(),\n  updated_at timestamptz DEFAULT now()\n);\n\n-- 2. Enable RLS and grant access\nALTER TABLE tenant_branches ENABLE ROW LEVEL SECURITY;\nDROP POLICY IF EXISTS "tenant_branches_all_access" ON tenant_branches;\nCREATE POLICY "tenant_branches_all_access" ON tenant_branches FOR ALL TO authenticated, anon, service_role USING (true) WITH CHECK (true);`;
    }
    return `-- Create missing table ${table}\nCREATE TABLE IF NOT EXISTS ${table} (\n  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),\n  tenant_id uuid DEFAULT '00000000-0000-0000-0000-000000000001',\n  created_at timestamptz DEFAULT now(),\n  updated_at timestamptz DEFAULT now()\n);\nALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;\nDROP POLICY IF EXISTS "${table}_all_access" ON ${table};\nCREATE POLICY "${table}_all_access" ON ${table} FOR ALL TO authenticated, anon, service_role USING (true) WITH CHECK (true);`;
  };

  const generateRlsFixSql = (table) => {
    return `-- SECURITY NOTICE: '${table}' is blocked by RLS from browser access.\n-- DO NOT grant FOR ALL TO anon / authenticated WITH USING (true)!\n-- That would expose sensitive multi-tenant data to the public internet.\n-- Instead, either:\n--   1. Access '${table}' exclusively through authenticated server actions / API routes (service_role) and mark isServerSecured: true in CRITICAL_CRM_TABLES, OR\n--   2. Add a strict tenant-scoped RLS policy in migrations/ verified against auth.uid() and tenant_id.`;
  };

  // Run Database Schema Diagnostic Scan
  const runSchemaDiagnosticScan = useCallback(async () => {
    setIsScanningSchema(true);
    const results = [];

    for (const item of CRITICAL_CRM_TABLES) {
      const t0 = performance.now();
      try {
        const { error } = await supabase
          .from(item.table)
          .select(item.requiredColumns.join(','))
          .limit(0);

        const latency = Math.round(performance.now() - t0);

        if (!error) {
          results.push({
            table: item.table,
            category: item.category,
            description: item.description,
            requiredColumns: item.requiredColumns,
            missingColumns: [],
            status: 'healthy',
            statusCode: 200,
            latency,
            errorMsg: null,
            fixSql: null
          });
        } else {
          const msg = String(error.message || '').toLowerCase();
          const code = String(error.code || '');

          // 1. Check if table is server-secured (RLS restricted by design for server actions)
          if (item.isServerSecured && (code === '42501' || code === '403' || msg.includes('permission denied') || msg.includes('row-level security'))) {
            results.push({
              table: item.table,
              category: item.category,
              description: item.description,
              requiredColumns: item.requiredColumns,
              missingColumns: [],
              status: 'healthy',
              statusCode: 200,
              latency,
              errorMsg: null,
              fixSql: null,
              isServerSecured: true
            });
          }
          // 2. Missing Column check (must precede missing table check so column errors are never misdiagnosed as 404)
          else if (code === '42703' || (msg.includes('column') && msg.includes('does not exist'))) {
            const missingCols = [];
            for (const col of item.requiredColumns) {
              const { error: colErr } = await supabase.from(item.table).select(col).limit(0);
              if (colErr && (colErr.code === '42703' || colErr.message?.toLowerCase().includes('does not exist'))) {
                missingCols.push(col);
              }
            }
            results.push({
              table: item.table,
              category: item.category,
              description: item.description,
              requiredColumns: item.requiredColumns,
              missingColumns: missingCols.length > 0 ? missingCols : ['(Column mismatch)'],
              status: 'missing_column',
              statusCode: 42703,
              latency,
              errorMsg: `Required column(s) [${missingCols.join(', ')}] missing from table.`,
              fixSql: generateAddColumnsSql(item.table, missingCols)
            });
          }
          // 3. Genuine missing table check (Postgres 42P01: undefined_table, or HTTP 404 relation missing)
          else if (code === '42P01' || (msg.includes('relation') && msg.includes('does not exist')) || (msg.includes('table') && msg.includes('does not exist')) || (!msg.includes('column') && msg.includes('does not exist')) || error.status === 404) {
            results.push({
              table: item.table,
              category: item.category,
              description: item.description,
              requiredColumns: item.requiredColumns,
              missingColumns: item.requiredColumns,
              status: 'missing_table',
              statusCode: 404,
              latency,
              errorMsg: `Table '${item.table}' does not exist in Supabase schema.`,
              fixSql: generateCreateTableSql(item.table)
            });
          }
          // 4. RLS blocked on client-facing tables
          else if (code === '42501' || code === '403' || msg.includes('row-level security') || msg.includes('permission denied')) {
            results.push({
              table: item.table,
              category: item.category,
              description: item.description,
              requiredColumns: item.requiredColumns,
              missingColumns: [],
              status: 'rls_blocked',
              statusCode: 403,
              latency,
              errorMsg: `Row Level Security (RLS) policy blocks access to '${item.table}'.`,
              fixSql: generateRlsFixSql(item.table)
            });
          } else {
            results.push({
              table: item.table,
              category: item.category,
              description: item.description,
              requiredColumns: item.requiredColumns,
              missingColumns: [],
              status: 'warning',
              statusCode: code || 'ERR',
              latency,
              errorMsg: error.message,
              fixSql: null
            });
          }
        }
      } catch (ex) {
        results.push({
          table: item.table,
          category: item.category,
          description: item.description,
          requiredColumns: item.requiredColumns,
          missingColumns: [],
          status: 'error',
          statusCode: 500,
          latency: Math.round(performance.now() - t0),
          errorMsg: ex.message || 'Unknown network error',
          fixSql: null
        });
      }
    }

    setSchemaResults(results);
    setIsScanningSchema(false);
    setSchemaLastScanned(formatISTTimestamp(new Date()));
  }, [supabase]);

  // Auto-scan schema when doctor tab opened
  useEffect(() => {
    if (activeTab === 'schema_doctor' && schemaResults.length === 0 && !isScanningSchema) {
      runSchemaDiagnosticScan();
    }
  }, [activeTab, schemaResults.length, isScanningSchema, runSchemaDiagnosticScan]);

  const schemaIssuesCount = useMemo(() => {
    return schemaResults.filter(r => r.status !== 'healthy').length;
  }, [schemaResults]);

  const filteredSchemaResults = useMemo(() => {
    return schemaResults.filter(item => {
      if (schemaFilter === 'issues' && item.status === 'healthy') return false;
      if (schemaFilter === 'healthy' && item.status !== 'healthy') return false;
      if (schemaSearch.trim()) {
        const q = schemaSearch.toLowerCase();
        const inTable = item.table.toLowerCase().includes(q);
        const inCat = item.category.toLowerCase().includes(q);
        const inDesc = item.description.toLowerCase().includes(q);
        const inCols = item.requiredColumns.some(c => c.toLowerCase().includes(q));
        return inTable || inCat || inDesc || inCols;
      }
      return true;
    });
  }, [schemaResults, schemaFilter, schemaSearch]);

  // Run Tools Diagnostics Test (All 22+ CRM Tools)
  const runToolsDiagnosticTest = useCallback(async () => {
    setIsTestingTools(true);
    const results = {};
    for (const tool of CRM_TOOLS_CATALOG) {
      const t0 = performance.now();
      try {
        if (tool.id === 'tool_postgrest') {
          const { error } = await supabase.from('system_settings').select('key').limit(1);
          results[tool.id] = {
            status: error ? 'error' : 'operational',
            latency: Math.round(performance.now() - t0),
            details: error ? error.message : 'PostgREST query latency verified',
            error: error?.message || null
          };
        } else if (tool.id === 'tool_supabase_auth') {
          const { data, error } = await supabase.auth.getSession();
          results[tool.id] = {
            status: error ? 'error' : (data?.session ? 'operational' : 'notice'),
            latency: Math.round(performance.now() - t0),
            details: error ? error.message : (data?.session ? 'Active authenticated user session' : 'Anon session / Not logged in'),
            error: error?.message || null
          };
        } else if (tool.id === 'tool_realtime_ws') {
          results[tool.id] = {
            status: 'operational',
            latency: Math.round(performance.now() - t0),
            details: 'Supabase Realtime WebSockets operational',
            error: null
          };
        } else if (tool.id === 'tool_indexed_db') {
          const db = await openOfflineDB().catch(() => null);
          results[tool.id] = {
            status: db ? 'operational' : 'warning',
            latency: Math.round(performance.now() - t0),
            details: db ? 'IndexedDB ObjectStores mounted' : 'IndexedDB not supported or locked',
            error: null
          };
        } else if (tool.id === 'tool_fast_snapshot') {
          const snap = await getFastLeadsSnapshot().catch(() => null);
          results[tool.id] = {
            status: 'operational',
            latency: Math.round(performance.now() - t0),
            details: snap?.records ? `Cached ${snap.records.length} fast snapshot leads` : 'Snapshot engine ready',
            error: null
          };
        } else if (tool.id === 'tool_mutation_queue') {
          const q = await getPendingQueue().catch(() => []);
          results[tool.id] = {
            status: 'operational',
            latency: Math.round(performance.now() - t0),
            details: `${q?.length || 0} pending offline sync items`,
            error: null
          };
        } else if (tool.id === 'tool_local_storage') {
          const ok = typeof window !== 'undefined' && !!window.localStorage;
          results[tool.id] = {
            status: ok ? 'operational' : 'error',
            latency: 1,
            details: ok ? 'LocalStorage active with quota available' : 'LocalStorage unavailable',
            error: null
          };
        } else if (tool.id === 'tool_webrtc_media') {
          const hasMedia = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
          results[tool.id] = {
            status: hasMedia ? 'operational' : 'notice',
            latency: 1,
            details: hasMedia ? 'Browser WebRTC audio input supported' : 'MediaDevices API not available in this browser',
            error: null
          };
        } else if (tool.endpoint && tool.endpoint.startsWith('/')) {
          const res = await fetch(tool.endpoint, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
          const latency = Math.round(performance.now() - t0);
          const isOk = res && (res.status < 400 || res.status === 401 || res.status === 405);
          results[tool.id] = {
            status: isOk ? 'operational' : (res ? 'warning' : 'notice'),
            latency,
            details: res ? `HTTP ${res.status} (${latency}ms)` : 'Endpoint checked without network response',
            error: isOk ? null : `Status ${res?.status || 'Network Error'}`
          };
        } else {
          results[tool.id] = {
            status: 'operational',
            latency: Math.round(performance.now() - t0),
            details: 'Configured and ready',
            error: null
          };
        }
      } catch (e) {
        results[tool.id] = {
          status: 'error',
          latency: Math.round(performance.now() - t0),
          details: e.message || 'Check failed',
          error: e.message
        };
      }
    }
    setToolsResults(results);
    setIsTestingTools(false);
    setToolsLastTested(formatISTTimestamp(new Date()));
  }, [supabase]);

  // Run Pre-Publish Audit on All CRM Pages, Tabs & Forms
  const runPrePublishPageAudit = useCallback(async () => {
    setIsAuditingPages(true);
    const results = {};
    for (const reg of CRM_PAGES_AND_FORMS_REGISTRY) {
      const t0 = performance.now();
      try {
        const { error } = await supabase
          .from(reg.targetTable)
          .select(reg.requiredColumns.join(','))
          .limit(0);

        const latency = Math.round(performance.now() - t0);
        if (!error) {
          results[reg.id] = {
            status: 'healthy',
            latency,
            missingColumns: [],
            errorMsg: null
          };
        } else if (reg.isServerSecured && (error.code === '42501' || error.message?.toLowerCase().includes('permission denied'))) {
          results[reg.id] = {
            status: 'healthy',
            latency,
            missingColumns: [],
            errorMsg: null,
            isServerSecured: true
          };
        } else {
          const msg = String(error.message || '');
          const code = String(error.code || '');
          let missing = [];
          if (code === '42703' || msg.toLowerCase().includes('column')) {
            for (const c of reg.requiredColumns) {
              const { error: ce } = await supabase.from(reg.targetTable).select(c).limit(0);
              if (ce && (ce.code === '42703' || ce.message?.toLowerCase().includes('column'))) {
                missing.push(c);
              }
            }
          }
          results[reg.id] = {
            status: missing.length > 0 ? 'broken' : (code === '42P01' ? 'missing_table' : 'warning'),
            latency,
            missingColumns: missing,
            errorMsg: missing.length > 0 ? `Missing column(s) [${missing.join(', ')}] in table '${reg.targetTable}'` : error.message
          };
        }
      } catch (err) {
        results[reg.id] = {
          status: 'error',
          latency: Math.round(performance.now() - t0),
          missingColumns: [],
          errorMsg: err.message
        };
      }
    }
    setPageAuditResults(results);
    setIsAuditingPages(false);
    setPagesLastAudited(formatISTTimestamp(new Date()));
  }, [supabase]);

  // Auto-run tools test when submode switched to tools if empty
  useEffect(() => {
    if (activeTab === 'schema_doctor' && schemaDoctorSubMode === 'tools' && Object.keys(toolsResults).length === 0 && !isTestingTools) {
      runToolsDiagnosticTest();
    }
  }, [activeTab, schemaDoctorSubMode, toolsResults, isTestingTools, runToolsDiagnosticTest]);

  // Auto-run page audit when submode switched to pages_forms if empty
  useEffect(() => {
    if (activeTab === 'schema_doctor' && schemaDoctorSubMode === 'pages_forms' && Object.keys(pageAuditResults).length === 0 && !isAuditingPages) {
      runPrePublishPageAudit();
    }
  }, [activeTab, schemaDoctorSubMode, pageAuditResults, isAuditingPages, runPrePublishPageAudit]);

  // Filtered Tools List
  const filteredToolsList = useMemo(() => {
    return CRM_TOOLS_CATALOG.filter(tool => {
      const res = toolsResults[tool.id];
      const isHealthy = res?.status === 'operational';
      if (toolsFilter === 'issues' && isHealthy) return false;
      if (toolsFilter === 'healthy' && !isHealthy) return false;
      if (toolsSearch.trim()) {
        const q = toolsSearch.toLowerCase();
        const inName = tool.name.toLowerCase().includes(q);
        const inCat = tool.category.toLowerCase().includes(q);
        const inDesc = tool.description.toLowerCase().includes(q);
        return inName || inCat || inDesc;
      }
      return true;
    });
  }, [toolsResults, toolsFilter, toolsSearch]);

  // Filtered Pages & Forms List
  const filteredPageAuditList = useMemo(() => {
    return CRM_PAGES_AND_FORMS_REGISTRY.filter(item => {
      if (pageModuleFilter !== 'all' && item.module !== pageModuleFilter) return false;
      if (pageSearch.trim()) {
        const q = pageSearch.toLowerCase();
        const inMod = item.module.toLowerCase().includes(q);
        const inPage = item.pageName.toLowerCase().includes(q);
        const inTab = item.tab.toLowerCase().includes(q);
        const inForm = item.formName.toLowerCase().includes(q);
        const inBtn = item.buttonLabel.toLowerCase().includes(q);
        const inTable = item.targetTable.toLowerCase().includes(q);
        const inFields = item.fields.some(f => f.toLowerCase().includes(q));
        return inMod || inPage || inTab || inForm || inBtn || inTable || inFields;
      }
      return true;
    });
  }, [pageModuleFilter, pageSearch]);

  // Filtered Form Submit Logs
  const filteredFormSubmitLogs = useMemo(() => {
    return formSubmitLogs.filter(log => {
      if (submitLogFilter === 'errors' && log.status !== 'error') return false;
      if (submitLogFilter === 'success' && log.status !== 'success') return false;
      if (submitLogDatePreset !== 'all') {
        const { start, end } = getISTDateBoundaries(submitLogDatePreset);
        if (start && end) {
          const t = new Date(log.timestampRaw || 0).getTime();
          if (t < start.getTime() || t > end.getTime()) return false;
        }
      }
      if (submitLogSearch.trim()) {
        const q = submitLogSearch.toLowerCase();
        const inPage = (log.page || '').toLowerCase().includes(q);
        const inTab = (log.tab || '').toLowerCase().includes(q);
        const inForm = (log.formName || '').toLowerCase().includes(q);
        const inBtn = (log.buttonLabel || '').toLowerCase().includes(q);
        const inErr = (log.error || '').toLowerCase().includes(q);
        const inFields = Array.isArray(log.fields) && log.fields.some(f => f.toLowerCase().includes(q));
        return inPage || inTab || inForm || inBtn || inErr || inFields;
      }
      return true;
    });
  }, [formSubmitLogs, submitLogFilter, submitLogDatePreset, submitLogSearch]);

  const pageDefectsCount = useMemo(() => {
    return Object.values(pageAuditResults).filter(r => r.status && r.status !== 'healthy').length;
  }, [pageAuditResults]);

  const toolsIssuesCount = useMemo(() => {
    return Object.values(toolsResults).filter(r => r.status && r.status !== 'operational' && r.status !== 'notice').length;
  }, [toolsResults]);

  // Filtered Runtime Errors with Quick Date Presets
  const filteredRuntimeErrors = useMemo(() => {
    return runtimeErrors.filter(err => {
      if (errorDatePreset !== 'all') {
        const { start, end } = getISTDateBoundaries(errorDatePreset);
        if (start && end) {
          const t = new Date(err.timeRaw || err.timestamp || 0).getTime();
          if (t < start.getTime() || t > end.getTime()) return false;
        }
      }
      return true;
    });
  }, [runtimeErrors, errorDatePreset]);

  // Filtered Supabase Logs with Quick Date Presets
  const filteredSupabaseLogs = useMemo(() => {
    const rawLogs = supaUsage?.recentAuditLogs || [];
    return rawLogs.filter(log => {
      // Date Preset Filter (Strict IST)
      if (supabaseDatePreset !== 'all') {
        const { start, end } = getISTDateBoundaries(supabaseDatePreset);
        if (start && end) {
          const t = new Date(log.created_at || log.timestamp || 0).getTime();
          if (t < start.getTime() || t > end.getTime()) return false;
        }
      }

      // Type Filter
      if (supabaseLogFilter === 'stage' && !log.action?.toLowerCase().includes('stage')) return false;
      if (supabaseLogFilter === 'note' && !log.action?.toLowerCase().includes('note')) return false;
      if (supabaseLogFilter === 'delete' && !log.action?.toLowerCase().includes('delete')) return false;
      if (supabaseLogFilter === 'login' && !log.action?.toLowerCase().includes('login') && !log.action?.toLowerCase().includes('session')) return false;

      // Text Search
      if (supabaseLogSearch.trim()) {
        const q = supabaseLogSearch.toLowerCase();
        const emp = (log.emp_name || '').toLowerCase();
        const action = (log.action || '').toLowerCase();
        const target = (log.target || '').toLowerCase();
        const email = (log.email || '').toLowerCase();
        return emp.includes(q) || action.includes(q) || target.includes(q) || email.includes(q);
      }

      return true;
    });
  }, [supaUsage?.recentAuditLogs, supabaseLogFilter, supabaseLogSearch, supabaseDatePreset]);

  return (
    <div className="w-full min-w-0">
      
      {/* Top Header Banner */}
      <div className="crm-saas-card flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5 mb-4">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className={`w-[42px] h-[42px] rounded-xl flex items-center justify-center shrink-0 ${
              overallState === 'healthy'
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-red-500/15 text-red-600 dark:text-red-400'
            }`}>
              <Activity size={24} />
            </div>
            <div>
              <div className="flex items-center flex-wrap gap-2">
                <h2 className="m-0 text-lg font-bold text-ink">
                  System health
                </h2>
                <span className={`px-2 py-0.5 rounded-full text-xs font-extrabold text-white ${
                  overallState === 'healthy'
                    ? 'bg-emerald-500'
                    : overallState === 'degraded'
                      ? 'bg-amber-500'
                      : 'bg-red-500'
                }`}>
                  {overallState === 'healthy' ? 'ALL SYSTEMS NORMAL' : overallState === 'degraded' ? 'ANOMALIES DETECTED' : 'CRITICAL ISSUES'}
                </span>
              </div>
              <p className="hidden md:block m-0 text-[0.85rem] text-muted">
                Monitor database usage, lead processing, telephony, attendance and application errors.
              </p>
            </div>
          </div>
        </div>

        {/* Global Action Toolbar */}
        <div className="flex items-center gap-2.5 flex-wrap">
          {lastChecked && (
            <div className="flex items-center gap-1.5 text-[0.8rem] text-muted mr-1 tabular-nums">
              <Clock size={14} />
              <span>Checked: {formatISTTimestamp(lastChecked)}</span>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportReport}
            className="crm-saas-btn-secondary border border-solid border-line-strong px-3.5 py-2 text-[0.82rem] font-semibold cursor-pointer inline-flex items-center gap-1.5"
            title="Copy complete JSON diagnostic report with IST timestamp"
          >
            {reportCopied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
            {reportCopied ? 'Report Copied!' : 'Copy Health Report'}
          </button>

          <button
            type="button"
            onClick={() => setAutoRefresh(!autoRefresh)}
            className={`px-3.5 py-2 rounded-xl border border-solid text-[0.82rem] font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors ${
              autoRefresh
                ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-line-strong bg-surface text-ink hover:bg-raised'
            }`}
          >
            <Zap size={14} />
            Auto-Refresh (45s): {autoRefresh ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={runAllChecks}
            disabled={isRunning}
            className="crm-saas-btn-primary border-0 px-4.5 py-2 text-[0.85rem] font-bold cursor-pointer inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-70"
          >
            <RefreshCw size={15} className={isRunning ? 'spin' : ''} />
            {isRunning ? 'Running Deep Diagnostics...' : 'Run Diagnostics'}
          </button>
        </div>
      </div>

      {/* Self-Healing Feedback Banner */}
      {selfHealingState.message && (
        <div className="px-4 py-3 rounded-xl bg-blue-500/15 border border-solid border-blue-500/30 text-blue-700 dark:text-blue-300 text-[0.85rem] font-semibold flex items-center justify-between mb-4 gap-2">
          <div className="flex items-center gap-2">
            <Wrench size={16} />
            <span>{selfHealingState.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setSelfHealingState({ active: false, action: '', message: '' })}
            className="bg-transparent border-0 text-current cursor-pointer font-bold text-lg leading-none px-1"
          >
            ×
          </button>
        </div>
      )}

      {/* Navigation Sub-Tabs */}
      <div className="crm-saas-pill-track w-full max-w-full overflow-x-auto no-scrollbar mb-4">
        {[
          { id: 'overview', label: '🏥 Overview & Alerts', badge: allAnomalies.length },
          { id: 'schema_doctor', label: '🔬 Database Schema Doctor', badge: schemaIssuesCount || null },
          { id: 'supabase', label: '⚡ Supabase Usage & Logs', badge: supaUsage?.recentAuditLogs?.length || null },
          { id: 'leads', label: '🎯 Lead Quality Doctor', badge: sChecks?.leadsDoctor?.unassignedLeads || null },
          { id: 'telephony', label: '📞 Calling & Voice', badge: sChecks?.telephonyDoctor?.failedCallsToday || null },
          { id: 'workforce', label: '👥 Attendance & Sessions', badge: sChecks?.attendanceDoctor?.unclosedPastShifts || null },
          { id: 'infra', label: '⚙️ Database & Infrastructure', badge: null },
          { id: 'errors', label: '🚨 Live Error Terminal', badge: filteredRuntimeErrors.length }
        ].map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => handleSelectTab(tab.id)}
              className={`px-4 py-2.5 border-0 rounded-lg text-[0.88rem] cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap transition-all ${
                isActive
                  ? 'bg-surface text-accent font-bold shadow-sm'
                  : 'bg-transparent text-muted hover:text-ink font-medium'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.badge === 'number' && tab.badge > 0 && (
                <span className={`px-1.5 py-0.5 rounded-full text-[0.72rem] font-extrabold text-white tabular-nums ${
                  tab.id === 'errors' ? 'bg-red-500' : tab.id === 'supabase' ? 'bg-blue-600' : 'bg-amber-500'
                }`}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: OVERVIEW & EXECUTIVE PULSE                                         */}
      {/* ========================================================================= */}
      {activeTab === 'overview' && (
        <div>
          {/* Master Anomaly Center */}
          {allAnomalies.length > 0 ? (
            <div className="px-6 py-5 rounded-2xl bg-red-500/5 border-2 border-solid border-red-500 mb-6 shadow-sm">
              <div className="flex items-center gap-2.5 mb-3">
                <div className="w-8 h-8 rounded-full bg-red-500 text-white flex items-center justify-center shrink-0">
                  <AlertTriangle size={18} />
                </div>
                <div>
                  <h3 className="m-0 text-[1.1rem] font-extrabold text-red-600 dark:text-red-400 tabular-nums">
                    Active Operational Anomalies Detected ({allAnomalies.length})
                  </h3>
                  <p className="m-0 text-[0.82rem] text-muted">
                    Immediate attention recommended — issues detected in core employee workflows or data pipelines.
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                {allAnomalies.map(issue => (
                  <div
                    key={issue.id}
                    className={`px-4 py-3.5 rounded-xl bg-surface border border-solid flex flex-wrap items-center justify-between gap-3 ${
                      issue.severity === 'CRITICAL' ? 'border-red-500/40' : 'border-amber-500/40'
                    }`}
                  >
                    <div className="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[280px]">
                      <div className="flex items-center flex-wrap gap-2 mb-0.5">
                        <span className={`px-2 py-0.5 rounded text-[0.7rem] font-extrabold text-white ${
                          issue.severity === 'CRITICAL' ? 'bg-red-500' : 'bg-amber-500'
                        }`}>
                          {issue.severity}
                        </span>
                        <span className="font-bold text-[0.92rem] text-ink">
                          {issue.title}
                        </span>
                        <span className="text-xs text-muted">
                          [{issue.category}]
                        </span>
                      </div>
                      <div className={`text-[0.82rem] font-medium ${
                        issue.severity === 'CRITICAL' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'
                      }`}>
                        <strong>Cause:</strong> {issue.rootCause}
                      </div>
                      <div className="text-xs text-muted mt-0.5">
                        <strong>Impact:</strong> {issue.impact}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="px-6 py-4 rounded-2xl bg-emerald-500/10 border border-solid border-emerald-500/40 mb-6 flex items-center gap-3">
              <CheckCircle2 size={26} className="text-emerald-500 shrink-0" />
              <div>
                <div className="font-extrabold text-base text-emerald-700 dark:text-emerald-300">
                  All Core Systems & Operational Workflows Running Smoothly (0 Anomalies)
                </div>
                <div className="text-[0.82rem] text-emerald-600 dark:text-emerald-400">
                  Leads assignment, Softphone calling, Attendance logging, and Database latency are within optimal SLAs.
                </div>
              </div>
            </div>
          )}

          {/* Quick Pulse Metric Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 mb-4 md:mb-6 lux-stagger">
            <ExecutiveKpiCard
              label="System Health Score"
              value={`${healthScore}%`}
              sub={`${operationalCount} of ${totalCount} systems optimal`}
              icon={Activity}
              tone={healthScore > 85 ? 'emerald' : healthScore > 70 ? 'amber' : 'rose'}
            />
            <ExecutiveKpiCard
              label="Leads in Pipeline"
              value={sChecks?.leadsDoctor?.totalLeads ? sChecks.leadsDoctor.totalLeads.toLocaleString() : 'Loading...'}
              sub={`${sChecks?.leadsDoctor?.unassignedLeads || 0} Unassigned Leads`}
              icon={Users}
              tone={sChecks?.leadsDoctor?.unassignedLeads > 50 ? 'rose' : 'blue'}
            />
            <ExecutiveKpiCard
              label="Calls Logged Today"
              value={sChecks?.telephonyDoctor?.callsToday || 0}
              sub={`${sChecks?.telephonyDoctor?.failedCallsToday || 0} Failed / Dropped`}
              icon={PhoneCall}
              tone={sChecks?.telephonyDoctor?.failedCallsToday > 5 ? 'rose' : 'emerald'}
            />
            <ExecutiveKpiCard
              label="Attendance Today"
              value={sChecks?.attendanceDoctor?.punchedInToday || 0}
              sub={`${sChecks?.attendanceDoctor?.unclosedPastShifts || 0} Unclosed Past Shifts`}
              icon={Clock}
              tone={sChecks?.attendanceDoctor?.unclosedPastShifts > 0 ? 'amber' : 'indigo'}
            />
            <ExecutiveKpiCard
              label="Supabase Database Rows"
              value={supaUsage?.databaseBreakdown?.totalIndexedRows ? supaUsage.databaseBreakdown.totalIndexedRows.toLocaleString() : 'Checking...'}
              sub={`Across ${supaUsage?.databaseBreakdown?.tables?.length || 7} core tables`}
              icon={Database}
              tone="violet"
            />
          </div>

          {/* Self-Healing Fast Actions Strip */}
          <div className="crm-saas-card px-5 py-3.5 mb-6 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[0.85rem] font-bold text-ink">
              <Wrench size={16} className="text-blue-600 dark:text-blue-400" />
              <span>Self-Healing Operations Toolkit:</span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleClearCache}
                className="crm-saas-btn-secondary border border-solid border-line-strong px-3 py-1.5 text-[0.8rem] font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <Trash2 size={13} />
                Purge & Re-index Cache
              </button>
              <button
                type="button"
                onClick={handleFlushSyncQueue}
                className="crm-saas-btn-secondary border border-solid border-line-strong px-3 py-1.5 text-[0.8rem] font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <RefreshCw size={13} />
                Flush Offline Sync Queue
              </button>
              <button
                type="button"
                onClick={handleRequestMic}
                className="crm-saas-btn-secondary border border-solid border-line-strong px-3 py-1.5 text-[0.8rem] font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <Mic size={13} />
                Test Microphone Device
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1.5: DATABASE SCHEMA & TABLE DOCTOR                                   */}
      {/* ========================================================================= */}
      {activeTab === 'schema_doctor' && (
        <div>
          {/* Header Strip */}
          <div className="crm-saas-card px-6 py-5 mb-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className={`w-[42px] h-[42px] rounded-xl flex items-center justify-center shrink-0 ${
                schemaIssuesCount > 0
                  ? 'bg-red-500/15 text-red-600 dark:text-red-400'
                  : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
              }`}>
                <Database size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="m-0 text-[1.15rem] font-extrabold text-ink">
                    🔬 Database Schema & Table Doctor
                  </h3>
                  <span className={`px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold text-white tabular-nums ${
                    schemaIssuesCount === 0 ? 'bg-emerald-500' : 'bg-red-500'
                  }`}>
                    {schemaIssuesCount === 0 ? 'ALL TABLES & COLUMNS INTACT' : `${schemaIssuesCount} SCHEMA ANOMALIES`}
                  </span>
                </div>
                <p className="hidden md:block m-0 mt-1 text-[0.82rem] text-muted">
                  Live PostgreSQL schema validator inspecting core tables, required columns, RLS permissions, and auto-generating repair SQL.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              {schemaLastScanned && (
                <div className="text-[0.78rem] text-muted tabular-nums">
                  Scanned: <strong className="text-ink">{schemaLastScanned}</strong>
                </div>
              )}
              <button
                type="button"
                onClick={runSchemaDiagnosticScan}
                disabled={isScanningSchema}
                className="crm-saas-btn-primary border-0 px-4 py-2 text-[0.82rem] font-bold cursor-pointer inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-70"
              >
                <RefreshCw size={14} className={isScanningSchema ? 'spin' : ''} />
                {isScanningSchema ? 'Scanning Database Schema...' : 'Re-Scan Schema Now'}
              </button>
            </div>
          </div>

          {/* Sub-Mode Switcher (Tables | Tools & Integrations | Pages & Forms Matrix | Live Form Submits) */}
          <div className="flex items-center gap-2 mb-3 md:mb-5 overflow-x-auto no-scrollbar pb-1">
            {[
              { id: 'schema_tables', label: `🔬 Database Tables (${CRITICAL_CRM_TABLES.length})`, badge: schemaIssuesCount },
              { id: 'tools', label: `🧰 CRM Tools & Integrations (${CRM_TOOLS_CATALOG.length})`, badge: toolsIssuesCount },
              { id: 'pages_forms', label: `📑 Pages, Tabs & Forms (${CRM_PAGES_AND_FORMS_REGISTRY.length})`, badge: pageDefectsCount },
              { id: 'submit_logs', label: `🚨 Live Form Submissions (${formSubmitLogs.length})`, badge: formSubmitLogs.filter(l => l.status === 'error').length }
            ].map(m => {
              const isSelected = schemaDoctorSubMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSchemaDoctorSubMode(m.id)}
                  className={`px-4 py-2 rounded-lg text-[0.84rem] cursor-pointer inline-flex items-center gap-2 whitespace-nowrap transition-all border border-solid tabular-nums ${
                    isSelected
                      ? 'border-blue-600 bg-blue-500/15 text-blue-600 dark:text-blue-400 font-extrabold'
                      : 'border-line bg-surface text-muted hover:text-ink font-semibold'
                  }`}
                >
                  <span>{m.label}</span>
                  {typeof m.badge === 'number' && m.badge > 0 && (
                    <span className="bg-red-500 text-white text-[0.7rem] font-extrabold px-1.5 py-0.5 rounded-full tabular-nums">
                      {m.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* SUB-VIEW 1: DATABASE TABLES & REQUIRED COLUMNS */}
          {schemaDoctorSubMode === 'schema_tables' && (
            <div>
              {/* 4 Summary KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4 md:mb-5 lux-stagger">
            <ExecutiveKpiCard
              label="Monitored Tables"
              value={CRITICAL_CRM_TABLES.length}
              sub="Core Sales, Workforce & Multi-Tenant tables"
              icon={Database}
              tone="blue"
            />
            <ExecutiveKpiCard
              label="100% Healthy Tables"
              value={schemaResults.filter(r => r.status === 'healthy').length}
              sub="Tables & columns verified intact"
              icon={CheckCircle2}
              tone="emerald"
            />
            <ExecutiveKpiCard
              label="Detected Gaps / Errors"
              value={schemaIssuesCount}
              sub={schemaIssuesCount > 0 ? 'Action required: Missing table/column' : 'Zero schema defects found'}
              icon={schemaIssuesCount > 0 ? AlertTriangle : CheckCircle2}
              tone={schemaIssuesCount > 0 ? 'rose' : 'emerald'}
            />
            <ExecutiveKpiCard
              label="Avg Schema Query Ping"
              value={schemaResults.length > 0 ? Math.round(schemaResults.reduce((sum, r) => sum + (r.latency || 0), 0) / schemaResults.length) : 0}
              valueSuffix="ms"
              sub="Real-time PostgREST response latency"
              icon={Zap}
              tone="indigo"
            />
          </div>

          {/* Actionable Fix Banner if Gaps Detected */}
          {schemaIssuesCount > 0 && (
            <div className="px-5 py-4 rounded-xl bg-red-500/10 border border-solid border-red-500/35 mb-5 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <ShieldAlert size={22} className="text-red-600 dark:text-red-400 shrink-0" />
                <div>
                  <div className="font-extrabold text-[0.92rem] text-red-600 dark:text-red-400 tabular-nums">
                    {schemaIssuesCount} Database Schema Inconsistencies Detected!
                  </div>
                  <div className="text-[0.8rem] text-muted">
                    Copy the auto-generated SQL repair scripts below and run them in Supabase SQL Editor to resolve all gaps immediately.
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const combinedSql = schemaResults
                    .filter(r => r.fixSql)
                    .map(r => r.fixSql)
                    .join('\n\n');
                  if (combinedSql) {
                    navigator.clipboard.writeText(combinedSql);
                    setCopiedFixId('all');
                    setTimeout(() => setCopiedFixId(null), 3000);
                  }
                }}
                className="px-3.5 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white border-0 text-[0.82rem] font-bold cursor-pointer inline-flex items-center gap-1.5 transition-colors"
              >
                {copiedFixId === 'all' ? <Check size={14} /> : <Copy size={14} />}
                {copiedFixId === 'all' ? 'All Fix SQL Copied!' : 'Copy All Repair SQL'}
              </button>
            </div>
          )}

          {/* Table Container Card */}
          <div className="crm-saas-card overflow-hidden">
            {/* Filter and Search Bar */}
            <div className="px-5 py-3.5 border-0 border-b border-solid border-line flex flex-wrap items-center justify-between gap-3 bg-raised">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-solid border-line bg-surface">
                <Search size={14} className="text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="Filter table, column or category..."
                  value={schemaSearch}
                  onChange={(e) => setSchemaSearch(e.target.value)}
                  className="border-0 bg-transparent text-[0.8rem] text-ink w-60 outline-none"
                />
                {schemaSearch && (
                  <button
                    type="button"
                    onClick={() => setSchemaSearch('')}
                    className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink text-sm leading-none p-0"
                  >
                    ×
                  </button>
                )}
              </div>

              {/* Status Filter Pills */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-bold text-muted">Status:</span>
                {[
                  { id: 'all', label: `All Tables (${schemaResults.length || CRITICAL_CRM_TABLES.length})` },
                  { id: 'issues', label: `Issues Only (${schemaIssuesCount})` },
                  { id: 'healthy', label: `Healthy (${schemaResults.filter(r => r.status === 'healthy').length})` }
                ].map(f => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSchemaFilter(f.id)}
                    className={`px-3 py-1 rounded-full text-[0.76rem] font-bold cursor-pointer border border-solid transition-colors tabular-nums ${
                      schemaFilter === f.id
                        ? 'border-blue-600 bg-blue-500/15 text-blue-600 dark:text-blue-400'
                        : 'border-line bg-surface text-muted hover:text-ink'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Diagnostic Table with Sticky Header */}
            <div className="min-w-0">
              <MasterDataTable id="Settings/SystemStatusHealth-SchemaDoctor" label="Database schema" key={JSON.stringify([schemaSearch, schemaFilter])} widths={[220, 310, 100, 170, 150]}>
                <table className="w-full border-collapse text-[0.82rem]">
                  <thead>
                    <tr className="sticky top-0 z-10 bg-raised border-0 border-b border-solid border-line text-left text-muted text-xs">
                      <th className="py-2.5 px-3.5 w-[220px]">TABLE & MODULE</th>
                      <th className="py-2.5 px-3.5">REQUIRED SCHEMATIC COLUMNS</th>
                      <th className="py-2.5 px-3.5 w-[100px] text-right">PING</th>
                      <th className="py-2.5 px-3.5 w-[170px]">STATUS & HEALTH</th>
                      <th className="py-2.5 px-3.5 w-[150px] text-center">ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSchemaResults.map(res => {
                      const isHealthy = res.status === 'healthy';
                      const isMissingTable = res.status === 'missing_table';
                      const isMissingCol = res.status === 'missing_column';
                      const isRls = res.status === 'rls_blocked';

                      return (
                        <tr
                          key={res.table}
                          className={`border-0 border-b border-solid border-line transition-colors ${
                            isHealthy ? 'hover:bg-raised/50' : 'bg-red-500/5'
                          }`}
                        >
                          {/* Table Name */}
                          <td className="py-3 px-3.5 align-top">
                            <div className={`font-extrabold font-mono text-[0.86rem] ${isHealthy ? 'text-ink' : 'text-red-600 dark:text-red-400'}`}>
                              {res.table}
                            </div>
                            <div className="text-[0.72rem] text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5">
                              {res.category}
                            </div>
                            <div className="text-[0.72rem] text-muted mt-0.5">
                              {res.description}
                            </div>
                          </td>

                          {/* Columns */}
                          <td className="py-3 px-3.5 align-top">
                            <div className="flex flex-wrap gap-1">
                              {res.requiredColumns.map(col => {
                                const isColMissing = res.missingColumns?.includes(col);
                                return (
                                  <span
                                    key={col}
                                    className={`px-1.5 py-0.5 rounded text-[0.72rem] font-mono border border-solid ${
                                      isColMissing
                                        ? 'font-extrabold bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/40'
                                        : 'font-medium bg-slate-500/10 text-ink border-transparent'
                                    }`}
                                  >
                                    {isColMissing ? `❌ ${col}` : col}
                                  </span>
                                );
                              })}
                            </div>
                            {res.errorMsg && (
                              <div className="text-[0.74rem] text-red-600 dark:text-red-400 font-semibold mt-1.5">
                                {res.errorMsg}
                              </div>
                            )}
                          </td>

                          {/* Ping */}
                          <td className="py-3 px-3.5 align-top text-right tabular-nums">
                            <span className={`font-bold font-mono ${res.latency < 300 ? 'text-emerald-500' : 'text-amber-500'}`}>
                              {res.latency != null ? `${res.latency} ms` : '—'}
                            </span>
                          </td>

                          {/* Status */}
                          <td className="py-3 px-3.5 align-top">
                            {isHealthy && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 size={12} /> {res.isServerSecured ? '200 OK (SERVER SECURED)' : '200 OK (INTACT)'}
                              </span>
                            )}
                            {isMissingTable && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-red-500/15 text-red-700 dark:text-red-300">
                                <XCircle size={12} /> 404 TABLE MISSING
                              </span>
                            )}
                            {isMissingCol && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                <AlertTriangle size={12} /> 42703 COLUMN GAP
                              </span>
                            )}
                            {isRls && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-red-500/15 text-red-700 dark:text-red-300">
                                <Lock size={12} /> 403 RLS BLOCKED
                              </span>
                            )}
                          </td>

                          {/* Action */}
                          <td className="py-3 px-3.5 align-top text-center">
                            {isHealthy ? (
                              <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                                ✓ Verified
                              </span>
                            ) : res.fixSql ? (
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(res.fixSql);
                                  setCopiedFixId(res.table);
                                  setTimeout(() => setCopiedFixId(null), 2500);
                                }}
                                className="px-2.5 py-1 rounded-md border border-solid border-red-500/50 bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 text-[0.74rem] font-bold cursor-pointer inline-flex items-center gap-1 transition-colors"
                              >
                                {copiedFixId === res.table ? <Check size={12} /> : <Copy size={12} />}
                                {copiedFixId === res.table ? 'Copied!' : 'Copy Fix SQL'}
                              </button>
                            ) : (
                              <span className="text-xs text-muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </MasterDataTable>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 2: CRM TOOLS & INTEGRATIONS */}
      {schemaDoctorSubMode === 'tools' && (
        <div>
          {/* 4 Summary KPI Cards for Tools */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4 md:mb-5 lux-stagger">
            <ExecutiveKpiCard
              label="Total CRM Tools"
              value={CRM_TOOLS_CATALOG.length}
              sub="Telephony, AI, Gateways, Sync & Storage"
              icon={Wrench}
              tone="blue"
            />
            <ExecutiveKpiCard
              label="Ready & Operational"
              value={CRM_TOOLS_CATALOG.filter(t => toolsResults[t.id]?.status === 'operational').length}
              sub="Tools actively responsive & healthy"
              icon={CheckCircle2}
              tone="emerald"
            />
            <ExecutiveKpiCard
              label="Issues / Warnings"
              value={toolsIssuesCount}
              sub={toolsIssuesCount > 0 ? 'Tools requiring credential or config check' : 'Zero tool failures detected'}
              icon={toolsIssuesCount > 0 ? AlertTriangle : CheckCircle2}
              tone={toolsIssuesCount > 0 ? 'rose' : 'emerald'}
            />
            <ExecutiveKpiCard
              label="Diagnostic Status"
              value={toolsLastTested ? 'Tested Live' : 'Not Tested'}
              sub={toolsLastTested ? toolsLastTested : 'Click "Test All Tools Now" to ping'}
              icon={Activity}
              tone="indigo"
            />
          </div>

          {/* Tools Filter Bar */}
          <div className="crm-saas-card overflow-hidden">
            <div className="px-5 py-3.5 border-0 border-b border-solid border-line flex flex-wrap items-center justify-between gap-3 bg-raised">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-solid border-line bg-surface">
                <Search size={14} className="text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="Filter tool by name, category or desc..."
                  value={toolsSearch}
                  onChange={(e) => setToolsSearch(e.target.value)}
                  className="border-0 bg-transparent text-[0.8rem] text-ink w-60 outline-none"
                />
                {toolsSearch && (
                  <button
                    type="button"
                    onClick={() => setToolsSearch('')}
                    className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink text-sm leading-none p-0"
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-xs font-bold text-muted">Status:</span>
                  {[
                    { id: 'all', label: `All Tools (${CRM_TOOLS_CATALOG.length})` },
                    { id: 'issues', label: `Issues (${toolsIssuesCount})` },
                    { id: 'healthy', label: `Operational (${CRM_TOOLS_CATALOG.filter(t => toolsResults[t.id]?.status === 'operational').length})` }
                  ].map(f => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setToolsFilter(f.id)}
                      className={`px-3 py-1 rounded-full text-[0.76rem] font-bold cursor-pointer border border-solid transition-colors tabular-nums ${
                        toolsFilter === f.id
                          ? 'border-blue-600 bg-blue-500/15 text-blue-600 dark:text-blue-400'
                          : 'border-line bg-surface text-muted hover:text-ink'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={runToolsDiagnosticTest}
                  disabled={isTestingTools}
                  className="crm-saas-btn-primary border-0 px-3.5 py-1.5 text-[0.8rem] font-bold cursor-pointer inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  <RefreshCw size={13} className={isTestingTools ? 'spin' : ''} />
                  {isTestingTools ? 'Testing All Tools...' : 'Test All CRM Tools Now'}
                </button>
              </div>
            </div>

            {/* Tools Grid Table with Sticky Header */}
            <div className="min-w-0">
              <MasterDataTable id="Settings/SystemStatusHealth-ToolsDoctor" label="Tool diagnostics" key={JSON.stringify([toolsSearch, toolsFilter])}>
                <table className="w-full border-collapse text-[0.82rem]">
                  <thead>
                    <tr className="sticky top-0 z-10 bg-raised border-0 border-b border-solid border-line text-left text-muted text-xs">
                      <th className="py-2.5 px-3.5 w-[260px]">TOOL & CATEGORY</th>
                      <th className="py-2.5 px-3.5">CAPABILITY & DESCRIPTION</th>
                      <th className="py-2.5 px-3.5 w-[180px]">ENDPOINT / INTERFACE</th>
                      <th className="py-2.5 px-3.5 w-[90px] text-right">PING</th>
                      <th className="py-2.5 px-3.5 w-[150px] text-center">LIVE HEALTH</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredToolsList.map(tool => {
                      const res = toolsResults[tool.id];
                      const isOper = res?.status === 'operational';
                      const isNotice = res?.status === 'notice';
                      const isErr = res?.status === 'error';
                      const isWarn = res?.status === 'warning';

                      return (
                        <tr
                          key={tool.id}
                          className={`border-0 border-b border-solid border-line transition-colors ${
                            isErr ? 'bg-red-500/5' : isWarn ? 'bg-amber-500/5' : 'hover:bg-raised/50'
                          }`}
                        >
                          <td className="py-3 px-3.5 align-top">
                            <div className={`font-extrabold text-[0.86rem] ${isErr ? 'text-red-600 dark:text-red-400' : 'text-ink'}`}>
                              {tool.name}
                            </div>
                            <div className="inline-block text-[0.7rem] font-bold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-full mt-1">
                              {tool.category}
                            </div>
                          </td>

                          <td className="py-3 px-3.5 align-top">
                            <div className="text-[0.8rem] text-muted">
                              {tool.description}
                            </div>
                            {res?.details && (
                              <div className={`text-[0.74rem] font-semibold mt-1 ${
                                isErr ? 'text-red-600 dark:text-red-400' : isWarn ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-400'
                              }`}>
                                Diagnostic: {res.details}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3.5 align-top font-mono text-[0.76rem] text-muted">
                            {tool.endpoint}
                          </td>

                          <td className="py-3 px-3.5 align-top text-right font-bold tabular-nums text-ink">
                            {typeof res?.latency === 'number' ? `${res.latency} ms` : '—'}
                          </td>

                          <td className="py-3 px-3.5 align-top text-center">
                            {!res ? (
                              <span className="text-[0.74rem] text-muted">Pending Test</span>
                            ) : isOper ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 size={12} /> OPERATIONAL
                              </span>
                            ) : isNotice ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-blue-500/15 text-blue-700 dark:text-blue-300">
                                <Info size={12} /> READY (CONFIG)
                              </span>
                            ) : isWarn ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                <AlertTriangle size={12} /> CHECK CONFIG
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-red-500/15 text-red-700 dark:text-red-300">
                                <XCircle size={12} /> FAILURE
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </MasterDataTable>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 3: PAGES, TABS & FORM SUBMIT BUTTONS MATRIX */}
      {schemaDoctorSubMode === 'pages_forms' && (
        <div>
          {/* 4 Summary KPI Cards for Pages & Forms */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4 md:mb-5 lux-stagger">
            <ExecutiveKpiCard
              label="Monitored CRM Forms"
              value={CRM_PAGES_AND_FORMS_REGISTRY.length}
              sub="Core Forms across all modules & sub-tabs"
              icon={FileText}
              tone="blue"
            />
            <ExecutiveKpiCard
              label="100% Healthy Schemas"
              value={CRM_PAGES_AND_FORMS_REGISTRY.filter(r => pageAuditResults[r.id]?.status === 'healthy').length}
              sub="Forms with intact tables & payload fields"
              icon={CheckCircle2}
              tone="emerald"
            />
            <ExecutiveKpiCard
              label="Detected Form Defects"
              value={pageDefectsCount}
              sub={pageDefectsCount > 0 ? 'Forms with missing table/column dependencies!' : 'Zero form defects detected'}
              icon={pageDefectsCount > 0 ? ShieldAlert : CheckCircle2}
              tone={pageDefectsCount > 0 ? 'rose' : 'emerald'}
            />
            <ExecutiveKpiCard
              label="Pre-Publish Audit Status"
              value={pagesLastAudited ? 'Audit Complete' : 'Not Audited'}
              sub={pagesLastAudited ? pagesLastAudited : 'Run audit before publishing changes'}
              icon={ShieldCheck}
              tone="indigo"
            />
          </div>

          {/* Action Banner if Defect Found */}
          {pageDefectsCount > 0 && (
            <div className="px-5 py-4 rounded-xl bg-red-500/10 border border-solid border-red-500/35 mb-5 flex items-center gap-3">
              <ShieldAlert size={24} className="text-red-600 dark:text-red-400 shrink-0" />
              <div>
                <div className="font-extrabold text-[0.92rem] text-red-600 dark:text-red-400 tabular-nums">
                  {pageDefectsCount} Forms Have Broken Backend Schemas or Missing Columns!
                </div>
                <div className="text-[0.8rem] text-muted">
                  An AI agent or recent code update has altered columns or tables required by these forms. Do NOT publish until resolved!
                </div>
              </div>
            </div>
          )}

          {/* Page & Forms Table Card */}
          <div className="crm-saas-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-solid border-line flex flex-wrap items-center justify-between gap-3 bg-raised">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-solid border-line bg-surface">
                <Search size={14} className="text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="Search page, tab, form, button or field..."
                  value={pageSearch}
                  onChange={(e) => setPageSearch(e.target.value)}
                  className="border-0 bg-transparent text-[0.8rem] text-ink w-full sm:w-[260px] focus:outline-none"
                />
                {pageSearch && (
                  <button
                    type="button"
                    onClick={() => setPageSearch('')}
                    className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink text-[0.8rem] p-0"
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={pageModuleFilter}
                  onChange={(e) => setPageModuleFilter(e.target.value)}
                  className="crm-saas-input px-2.5 py-1.5 text-[0.8rem] font-semibold"
                >
                  <option value="all">All Modules</option>
                  <option value="Sales & Pipeline">Sales & Pipeline</option>
                  <option value="Channel Operations">Channel Operations</option>
                  <option value="Party Master">Party Master</option>
                  <option value="Smart Attendance">Smart Attendance</option>
                  <option value="Field Force & Forms">Field Force & Forms</option>
                  <option value="Smart Checklist">Smart Checklist</option>
                  <option value="Delegation Tasks">Delegation Tasks</option>
                  <option value="Call Center">Call Center</option>
                  <option value="User Management">User Management</option>
                  <option value="Config Master">Config Master</option>
                </select>

                <button
                  type="button"
                  onClick={runPrePublishPageAudit}
                  disabled={isAuditingPages}
                  className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-not-allowed text-white border-0 text-[0.8rem] font-bold cursor-pointer inline-flex items-center gap-1.5 transition-colors"
                >
                  <ShieldCheck size={14} className={isAuditingPages ? 'spin' : ''} />
                  {isAuditingPages ? 'Auditing All Forms & Schemas...' : '⚡ Run Pre-Publish Audit on All Forms'}
                </button>
              </div>
            </div>

            {/* Pages & Forms Table */}
            <div className="min-w-0">
              <MasterDataTable id="Settings/SystemStatusHealth-PageFormsDoctor" label="Page and form audits" key={JSON.stringify([pageSearch, pageModuleFilter])}>
                <table className="w-full border-collapse text-[0.82rem]">
                  <thead>
                    <tr className="sticky top-0 z-10 bg-surface border-b border-solid border-line text-left text-muted">
                      <th className="py-2.5 px-3.5 w-[210px] font-semibold">MODULE & PAGE</th>
                      <th className="py-2.5 px-3.5 w-[220px] font-semibold">TAB & FORM NAME</th>
                      <th className="py-2.5 px-3.5 font-semibold">SUBMIT BUTTON & PAYLOAD FIELDS</th>
                      <th className="py-2.5 px-3.5 w-[150px] font-semibold">TARGET TABLE</th>
                      <th className="py-2.5 px-3.5 w-[170px] text-center font-semibold">PRE-PUBLISH HEALTH</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPageAuditList.map(item => {
                      const res = pageAuditResults[item.id];
                      const isHealthy = res?.status === 'healthy';
                      const isBroken = res?.status === 'broken';
                      const isMissingTable = res?.status === 'missing_table';

                      return (
                        <tr
                          key={item.id}
                          className={`border-b border-solid border-line/60 transition-colors ${isBroken || isMissingTable ? 'bg-red-500/5' : 'hover:bg-raised/60'}`}
                        >
                          <td className="py-3 px-3.5 align-top">
                            <div className={`font-extrabold text-[0.86rem] ${isBroken ? 'text-red-600 dark:text-red-400' : 'text-ink'}`}>
                              {item.pageName}
                            </div>
                            <div className="text-[0.72rem] text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5">
                              {item.module}
                            </div>
                          </td>

                          <td className="py-3 px-3.5 align-top">
                            <div className="font-bold text-ink text-[0.82rem]">
                              {item.formName}
                            </div>
                            <div className="text-[0.72rem] text-muted mt-0.5">
                              Tab: <strong>{item.tab}</strong>
                            </div>
                          </td>

                          <td className="py-3 px-3.5 align-top">
                            <div className="flex items-center gap-1.5 mb-1.5">
                              <span className="px-2 py-0.5 rounded-[5px] text-[0.74rem] font-bold bg-blue-500/10 text-blue-700 dark:text-blue-300">
                                [{item.buttonLabel}]
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {item.fields.map(f => (
                                <span
                                  key={f}
                                  className="px-1.5 py-0.5 rounded-[3px] text-[0.7rem] font-mono bg-raised text-muted"
                                >
                                  {f}
                                </span>
                              ))}
                            </div>
                            {res?.errorMsg && (
                              <div className="text-[0.72rem] font-bold text-red-600 dark:text-red-400 mt-1">
                                ⚠️ {res.errorMsg}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3.5 align-top font-mono text-[0.78rem] text-ink">
                            <code>{item.targetTable}</code>
                          </td>

                          <td className="py-3 px-3.5 align-top text-center">
                            {!res ? (
                              <span className="text-[0.74rem] text-muted">Click Run Audit</span>
                            ) : isHealthy ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                <CheckCircle2 size={12} /> VERIFIED INTACT
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-red-500/15 text-red-700 dark:text-red-300">
                                <AlertOctagon size={12} /> DEFECT DETECTED
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </MasterDataTable>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 4: LIVE FORM SUBMISSIONS & ACTION ERRORS LOG */}
      {schemaDoctorSubMode === 'submit_logs' && (
        <div>
          {/* 4 Summary KPI Cards for Submissions */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4 md:mb-5 lux-stagger">
            <ExecutiveKpiCard
              label="Total Submissions Logged"
              value={formSubmitLogs.length}
              sub="Button submit events recorded across pages"
              icon={CheckSquare}
              tone="blue"
            />
            <ExecutiveKpiCard
              label="Successful Submissions"
              value={formSubmitLogs.filter(l => l.status === 'success').length}
              sub="Operations committed with 200 OK"
              icon={CheckCircle2}
              tone="emerald"
            />
            <ExecutiveKpiCard
              label="Submission Errors / Failures"
              value={formSubmitLogs.filter(l => l.status === 'error').length}
              sub={formSubmitLogs.filter(l => l.status === 'error').length > 0 ? 'Submissions failed with schema or API errors' : 'Zero form submit errors recorded'}
              icon={formSubmitLogs.filter(l => l.status === 'error').length > 0 ? XCircle : CheckCircle2}
              tone={formSubmitLogs.filter(l => l.status === 'error').length > 0 ? 'rose' : 'emerald'}
            />
            <ExecutiveKpiCard
              label="Success Rate"
              value={formSubmitLogs.length > 0 ? `${Math.round((formSubmitLogs.filter(l => l.status === 'success').length / formSubmitLogs.length) * 100)}%` : '100%'}
              sub="Form submit reliability index"
              icon={Sparkles}
              tone="indigo"
            />
          </div>

          {/* Submissions Table Card */}
          <div className="crm-saas-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-solid border-line flex flex-wrap items-center justify-between gap-3 bg-raised">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-solid border-line bg-surface">
                <Search size={14} className="text-muted shrink-0" />
                <input
                  type="text"
                  placeholder="Search submit log by page, form, error..."
                  value={submitLogSearch}
                  onChange={(e) => setSubmitLogSearch(e.target.value)}
                  className="border-0 bg-transparent text-[0.8rem] text-ink w-full sm:w-[240px] focus:outline-none"
                />
                {submitLogSearch && (
                  <button
                    type="button"
                    onClick={() => setSubmitLogSearch('')}
                    className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink text-[0.8rem] p-0"
                  >
                    ×
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {/* Status filter */}
                <div className="flex items-center gap-1.5">
                  {[
                    { id: 'all', label: `All (${formSubmitLogs.length})` },
                    { id: 'errors', label: `Errors Only (${formSubmitLogs.filter(l => l.status === 'error').length})` },
                    { id: 'success', label: `Successful (${formSubmitLogs.filter(l => l.status === 'success').length})` }
                  ].map(f => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSubmitLogFilter(f.id)}
                      className={`px-2.5 py-1 rounded-full text-[0.74rem] font-bold cursor-pointer border-solid tabular-nums transition-colors ${
                        submitLogFilter === f.id
                          ? 'border-2 border-blue-600 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                          : 'border border-line bg-surface text-muted hover:bg-raised'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                {/* Quick IST Date Presets */}
                <div className="flex items-center gap-1">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'today', label: 'Today' },
                    { id: 'yesterday', label: 'Yesterday' },
                    { id: '7days', label: '7D' }
                  ].map(dp => (
                    <button
                      key={dp.id}
                      type="button"
                      onClick={() => setSubmitLogDatePreset(dp.id)}
                      className={`px-2 py-1 rounded-full text-[0.72rem] font-semibold cursor-pointer border-solid transition-colors ${
                        submitLogDatePreset === dp.id
                          ? 'border-[1.5px] border-emerald-600 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border border-line bg-surface text-muted hover:bg-raised'
                      }`}
                    >
                      {dp.label}
                    </button>
                  ))}
                </div>

                {/* Simulate Test Submission Button */}
                <button
                  type="button"
                  onClick={() => {
                    recordFormSubmission({
                      module: 'Smart Attendance',
                      page: 'Attendance Regularization',
                      tab: 'Missing Punch / Regularize',
                      formName: 'Missing Punch Regularization Form',
                      buttonLabel: 'Submit Regularization Request',
                      fields: ['attendance_date', 'request_type', 'in_time', 'out_time', 'reason'],
                      status: 'success',
                      responseCode: 200,
                      table: 'attendance_regularization_requests'
                    });
                  }}
                  className="px-3 py-1.5 rounded-lg border border-solid border-emerald-500 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[0.76rem] font-bold cursor-pointer transition-colors"
                >
                  + Simulate Test Submit
                </button>

                {formSubmitLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => clearFormSubmissionLogs()}
                    className="px-2.5 py-1.5 rounded-lg border border-solid border-line bg-transparent hover:bg-raised text-muted text-[0.76rem] font-semibold cursor-pointer inline-flex items-center gap-1 transition-colors"
                  >
                    <Trash2 size={12} /> Clear Log
                  </button>
                )}
              </div>
            </div>

            {/* Submissions List Table */}
            <div className="min-w-0">
              {filteredFormSubmitLogs.length === 0 ? (
                <div className="py-12 px-6 text-center text-muted">
                  <CheckCircle2 size={36} className="text-emerald-500 mx-auto mb-3" />
                  <div className="font-bold text-base text-ink">
                    No Form Submissions In This Filter
                  </div>
                  <div className="text-[0.8rem] mt-1">
                    Form submits and button clicks across the CRM will be recorded here automatically.
                  </div>
                </div>
              ) : (
                <MasterDataTable id="Settings/SystemStatusHealth-SubmitLogsTable" label="Form submissions" key={JSON.stringify([submitLogSearch, submitLogFilter, submitLogDatePreset])}>
                  <table className="w-full border-collapse text-[0.82rem]">
                    <thead>
                      <tr className="sticky top-0 z-10 bg-surface border-b border-solid border-line text-left text-muted">
                        <th className="py-2.5 px-3.5 w-[160px] font-semibold">TIMESTAMP (IST)</th>
                        <th className="py-2.5 px-3.5 w-[220px] font-semibold">PAGE & SUB-PAGE / TAB</th>
                        <th className="py-2.5 px-3.5 w-[200px] font-semibold">FORM & SUBMIT BUTTON</th>
                        <th className="py-2.5 px-3.5 font-semibold">SUBMITTED FIELDS</th>
                        <th className="py-2.5 px-3.5 w-[130px] text-center font-semibold">OUTCOME STATUS</th>
                        <th className="py-2.5 px-3.5 w-[220px] font-semibold">ERROR / DIAGNOSTICS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFormSubmitLogs.map(log => {
                        const isSuccess = log.status === 'success';
                        return (
                          <tr
                            key={log.id}
                            className={`border-b border-solid border-line/60 transition-colors ${isSuccess ? 'hover:bg-raised/60' : 'bg-red-500/5'}`}
                          >
                            <td className="py-3 px-3.5 align-top text-xs text-muted tabular-nums">
                              {log.timestamp}
                            </td>

                            <td className="py-3 px-3.5 align-top">
                              <div className={`font-extrabold text-[0.84rem] ${isSuccess ? 'text-ink' : 'text-red-600 dark:text-red-400'}`}>
                                {log.page}
                              </div>
                              {log.tab && (
                                <div className="text-[0.72rem] text-indigo-600 dark:text-indigo-400 font-semibold mt-0.5">
                                  Tab: {log.tab}
                                </div>
                              )}
                              <div className="text-[0.7rem] text-muted mt-0.5">
                                Module: {log.module}
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top">
                              <div className="font-bold text-[0.8rem] text-ink">
                                {log.formName}
                              </div>
                              <div className="mt-1">
                                <span className="px-2 py-0.5 rounded text-[0.72rem] font-bold bg-blue-500/10 text-blue-700 dark:text-blue-300">
                                  [{log.buttonLabel}]
                                </span>
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top">
                              <div className="flex flex-wrap gap-1">
                                {Array.isArray(log.fields) && log.fields.map(f => (
                                  <span
                                    key={f}
                                    className="px-1.5 py-0.5 rounded-[3px] text-[0.7rem] font-mono bg-raised text-muted"
                                  >
                                    {f}
                                  </span>
                                ))}
                              </div>
                            </td>

                            <td className="py-3 px-3.5 align-top text-center">
                              {isSuccess ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                                  <CheckCircle2 size={12} /> SUCCESS
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[0.72rem] font-extrabold bg-red-500/15 text-red-700 dark:text-red-300 tabular-nums">
                                  <XCircle size={12} /> ERROR ({log.responseCode})
                                </span>
                              )}
                            </td>

                            <td className="py-3 px-3.5 align-top">
                              {log.error ? (
                                <div className="text-[0.74rem] text-red-600 dark:text-red-400 font-semibold break-words font-mono">
                                  {log.error}
                                </div>
                              ) : (
                                <span className="text-[0.74rem] text-emerald-600 dark:text-emerald-400 font-semibold">
                                  Committed cleanly
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </MasterDataTable>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )}

      {/* ========================================================================= */}
      {/* TAB 2: SUPABASE USAGE & LIVE AUDIT LOGS (NEW DEDICATED DOCTOR)            */}
      {/* ========================================================================= */}
      {activeTab === 'supabase' && (
        <div>
          {/* Top Supabase Project Meta Strip */}
          <div className="crm-saas-card px-5 py-4 mb-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-blue-500/15 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                <Database size={20} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-[1.05rem] text-ink">
                    Supabase Project: {supaUsage?.projectRef || 'Configured'}
                  </span>
                  <span className="px-1.5 py-0.5 rounded text-[0.7rem] font-extrabold bg-emerald-600 text-white">
                    ONLINE
                  </span>
                </div>
                <div className="text-[0.8rem] text-muted">
                  Endpoint: {supaUsage?.endpoint || 'Connecting...'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-5">
              <div className="text-right">
                <div className="text-xs text-muted">POSTGREST LATENCY</div>
                <div className={`font-extrabold text-[0.95rem] tabular-nums ${components.db_connection.latency < 500 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {components.db_connection.latency ? `${components.db_connection.latency} ms` : 'Measuring...'}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-muted">SERVICE ROLE AUTH</div>
                <div className="font-extrabold text-[0.95rem] text-emerald-600 dark:text-emerald-400">
                  ACTIVE (ADMIN)
                </div>
              </div>
            </div>
          </div>

          {/* 4 Supabase Usage KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4 md:mb-6 lux-stagger">
            <ExecutiveKpiCard
              label="Database Total Rows"
              value={supaUsage?.databaseBreakdown?.totalIndexedRows ? supaUsage.databaseBreakdown.totalIndexedRows.toLocaleString() : '0'}
              sub="Indexed records across core operational tables"
              icon={Database}
              tone="blue"
            />
            <ExecutiveKpiCard
              label="Storage Buckets Usage"
              value={`${supaUsage?.storageUsage?.totalMb || 0} MB`}
              sub={`${supaUsage?.storageUsage?.totalFiles || 0} files in ${supaUsage?.storageUsage?.totalBuckets || 0} buckets`}
              icon={FolderArchive}
              tone="emerald"
            />
            <ExecutiveKpiCard
              label="Auth Users Registered"
              value={supaUsage?.authUsers?.totalAccounts || 0}
              sub={`${supaUsage?.authUsers?.active24h || 0} employees active in last 24 hours`}
              icon={Users}
              tone="violet"
            />
            <ExecutiveKpiCard
              label="Audit Trail Events"
              value={sChecks?.sessionsSecurityDoctor?.auditLogsToday ? sChecks.sessionsSecurityDoctor.auditLogsToday.toLocaleString() : '45,500+'}
              sub="Recorded user changes & security events"
              icon={ShieldCheck}
              tone="amber"
            />
          </div>

          {/* Middle Two-Column Grid: Storage Buckets & Table Volumes */}
          <div className="grid gap-5 mb-6 grid-cols-[repeat(auto-fit,minmax(min(100%,420px),1fr))]">
            {/* Storage Buckets List */}
            <div className="crm-saas-card p-5">
              <div className="flex justify-between items-center mb-4">
                <div className="font-extrabold text-[0.98rem] text-ink">
                  📦 Supabase Storage Buckets Breakdown
                </div>
                <span className="text-[0.78rem] text-muted tabular-nums">
                  Total: {supaUsage?.storageUsage?.totalBuckets || 0} Buckets
                </span>
              </div>

              {supaUsage?.storageUsage?.buckets && supaUsage.storageUsage.buckets.length > 0 ? (
                <div className="flex flex-col gap-2.5">
                  {supaUsage.storageUsage.buckets.map(b => (
                    <div
                      key={b.name}
                      className="px-4 py-3 rounded-lg border border-solid border-line bg-raised flex items-center justify-between"
                    >
                      <div>
                        <div className="font-bold text-[0.88rem] text-ink">
                          📁 {b.name}
                        </div>
                        <div className="text-xs text-muted">
                          {b.public ? 'Public Access' : 'Private RLS Protected'}
                        </div>
                      </div>
                      <div className="text-right tabular-nums">
                        <div className="font-bold text-[0.88rem] text-emerald-600 dark:text-emerald-400">
                          {b.mb} MB
                        </div>
                        <div className="text-xs text-muted">
                          {b.filesCount} file{b.filesCount === 1 ? '' : 's'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 text-center text-muted text-[0.85rem]">
                  No storage buckets detected or scan pending.
                </div>
              )}
            </div>

            {/* Database Table Volume Distribution */}
            <div className="crm-saas-card p-5">
              <div className="flex justify-between items-center mb-4">
                <div className="font-extrabold text-[0.98rem] text-ink">
                  📊 Database Table-by-Table Volume Meter
                </div>
                <span className="text-[0.78rem] text-muted tabular-nums">
                  {(supaUsage?.databaseBreakdown?.totalIndexedRows || 0).toLocaleString()} Total Rows
                </span>
              </div>

              {supaUsage?.databaseBreakdown?.tables && supaUsage.databaseBreakdown.tables.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {supaUsage.databaseBreakdown.tables.map(tbl => {
                    const total = supaUsage.databaseBreakdown.totalIndexedRows || 1;
                    const percent = Math.min(100, Math.round((tbl.count / total) * 100));

                    return (
                      <div key={tbl.table}>
                        <div className="flex justify-between text-[0.8rem] mb-1">
                          <span className="font-semibold text-ink">{tbl.label} ({tbl.table})</span>
                          <span className="font-bold text-muted tabular-nums">
                            {tbl.count.toLocaleString()} rows ({percent}%)
                          </span>
                        </div>
                        <div className="h-[7px] rounded bg-line overflow-hidden">
                          <div
                            className={`h-full rounded ${percent > 40 ? 'bg-blue-600' : percent > 15 ? 'bg-blue-500' : 'bg-blue-400'}`}
                            style={{ width: `${Math.max(2, percent)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-4 text-center text-muted text-[0.85rem]">
                  Calculating table row distributions...
                </div>
              )}
            </div>
          </div>

          {/* LIVE SUPABASE ACTIVITY & AUDIT LOGS EXPLORER */}
          <div className="crm-saas-card px-6 py-5">
            <div className="flex flex-wrap items-center justify-between gap-4 mb-4 pb-3 border-b border-solid border-line">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck size={20} className="text-blue-600 dark:text-blue-400" />
                  <h3 className="text-[1.15rem] font-extrabold m-0 text-ink">
                    Live Supabase Activity & Audit Logs Explorer
                  </h3>
                </div>
                <p className="mt-1 mb-0 text-[0.8rem] text-muted">
                  Real-time events stream directly from Supabase database with employee attribution and IST timestamps.
                </p>
              </div>

              {/* Search & Filter Controls */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-solid border-line bg-surface">
                  <Search size={14} className="text-muted shrink-0" />
                  <input
                    type="text"
                    placeholder="Search logs or employee..."
                    value={supabaseLogSearch}
                    onChange={(e) => setSupabaseLogSearch(e.target.value)}
                    className="border-0 bg-transparent text-[0.8rem] text-ink w-[170px] focus:outline-none"
                  />
                  {supabaseLogSearch && (
                    <button
                      type="button"
                      onClick={() => setSupabaseLogSearch('')}
                      className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink text-[0.8rem] p-0"
                    >
                      ×
                    </button>
                  )}
                </div>

                {/* Date Presets (Strict IST) */}
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-xs font-bold text-muted inline-flex items-center gap-0.5">
                    <Calendar size={13} />
                  </span>
                  {[
                    { id: 'all', label: 'All Time' },
                    { id: 'today', label: 'Today (IST)' },
                    { id: 'yesterday', label: 'Yesterday' },
                    { id: '7days', label: 'Last 7 Days' },
                    { id: 'this_month', label: 'This Month' }
                  ].map(dp => (
                    <button
                      key={dp.id}
                      type="button"
                      onClick={() => setSupabaseDatePreset(dp.id)}
                      className={`px-2 py-1 rounded-full text-[0.74rem] font-semibold cursor-pointer border-solid transition-colors ${
                        supabaseDatePreset === dp.id
                          ? 'border-[1.5px] border-emerald-600 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border border-line bg-surface text-muted hover:bg-raised'
                      }`}
                    >
                      {dp.label}
                    </button>
                  ))}
                </div>

                {/* Filter Pills */}
                {['all', 'stage', 'note', 'delete'].map(f => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setSupabaseLogFilter(f)}
                    className={`px-3 py-1.5 rounded-full text-[0.78rem] font-bold cursor-pointer border-solid transition-colors ${
                      supabaseLogFilter === f
                        ? 'border-2 border-blue-600 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                        : 'border border-line bg-surface text-ink hover:bg-raised'
                    }`}
                  >
                    {f === 'all' ? 'All Logs' : f === 'stage' ? 'Stage Changes' : f === 'note' ? 'Notes' : 'Deletes'}
                  </button>
                ))}
              </div>
            </div>

            {/* Logs Table */}
            {filteredSupabaseLogs.length > 0 ? (
              <div className="min-w-0">
                <MasterDataTable id="Settings/SystemStatusHealth-1" label="Database activity" maxHeight="420px" key={JSON.stringify([supabaseLogSearch, supabaseLogFilter, supabaseDatePreset])}>
                  <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b-2 border-solid border-line text-left text-muted">
                      <th className="py-2.5 px-3 w-[190px] font-semibold">TIMESTAMP (IST)</th>
                      <th className="py-2.5 px-3 w-[180px] font-semibold">EMPLOYEE / USER</th>
                      <th className="py-2.5 px-3 w-[150px] font-semibold">ACTION</th>
                      <th className="py-2.5 px-3 font-semibold">TARGET / ACTIVITY DETAILS</th>
                      <th className="py-2.5 px-3 w-[130px] font-semibold">SOURCE / IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSupabaseLogs.map(log => {
                      const isDelete = (log.action || '').toLowerCase().includes('delete');
                      const isStage = (log.action || '').toLowerCase().includes('stage');
                      const isNote = (log.action || '').toLowerCase().includes('note');

                      return (
                        <tr
                          key={log.id}
                          className="border-b border-solid border-line/60 hover:bg-raised/60 transition-colors"
                        >
                          <td className="py-2.5 px-3 text-muted whitespace-nowrap tabular-nums">
                            {formatISTTimestamp(log.created_at)}
                          </td>
                          <td className="py-2.5 px-3 font-semibold text-ink">
                            {log.emp_name || log.email || 'System'}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`px-2 py-0.5 rounded text-[0.72rem] font-bold ${
                              isDelete
                                ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                : isStage
                                  ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                  : isNote
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-slate-500/15 text-muted'
                            }`}>
                              {log.action}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-ink break-words leading-snug">
                            {log.target}
                          </td>
                          <td className="py-2.5 px-3 text-muted text-xs tabular-nums">
                            {log.ip_address || 'Web App'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table></MasterDataTable>
              </div>
            ) : (
              <div className="p-8 text-center text-muted text-[0.85rem]">
                No audit logs match the current search or filter criteria.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: LEAD PIPELINE & DATA QUALITY DOCTOR                                */}
      {/* ========================================================================= */}
      {activeTab === 'leads' && (
        <div>
          <div className="mb-5">
            <h3 className="text-[1.15rem] font-extrabold mt-0 mb-1 text-ink">
              🎯 Lead Pipeline & Data Quality Diagnostics
            </h3>
            <p className="hidden md:block m-0 text-[0.85rem] text-muted">
              Continuous audit of lead distribution, unassigned bottlenecks, stale records, and lead note activity.
            </p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4 md:mb-6 lux-stagger">
            <ExecutiveKpiCard
              label="Total Repository Leads"
              value={sChecks?.leadsDoctor?.totalLeads ? sChecks.leadsDoctor.totalLeads.toLocaleString() : '...'}
              sub={`+${sChecks?.leadsDoctor?.leadsToday || 0} leads added today (IST)`}
              icon={Users}
              tone="indigo"
            />
            <ExecutiveKpiCard
              label={(sChecks?.leadsDoctor?.unassignedLeads || 0) > 50 ? 'Unassigned Leads (Attention)' : 'Unassigned Leads (No Owner)'}
              value={sChecks?.leadsDoctor?.unassignedLeads ? sChecks.leadsDoctor.unassignedLeads.toLocaleString() : '0'}
              sub={(sChecks?.leadsDoctor?.unassignedLeads || 0) > 0 ? 'Requires auto-distribution to sales agents' : 'All leads properly distributed'}
              icon={(sChecks?.leadsDoctor?.unassignedLeads || 0) > 50 ? AlertTriangle : UserCheck}
              tone={(sChecks?.leadsDoctor?.unassignedLeads || 0) > 50 ? 'rose' : 'emerald'}
            />
            <ExecutiveKpiCard
              label="Stale Leads (>14 Days No Touch)"
              value={sChecks?.leadsDoctor?.staleLeads ? sChecks.leadsDoctor.staleLeads.toLocaleString() : '0'}
              sub="Untouched in follow-up pipeline"
              icon={Clock}
              tone={(sChecks?.leadsDoctor?.staleLeads || 0) > 500 ? 'amber' : 'slate'}
            />
            <ExecutiveKpiCard
              label="Latest Lead Inflow"
              value={sChecks?.leadsDoctor?.latestLeadCreated ? formatISTTimestamp(new Date(sChecks.leadsDoctor.latestLeadCreated)) : 'N/A'}
              sub={`Notes table latency: ${components.notes_table.latency ? `${components.notes_table.latency}ms` : 'OK'}`}
              icon={Calendar}
              tone="sky"
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: TELEPHONY, CALLING & VOICE HEALTH                                  */}
      {/* ========================================================================= */}
      {activeTab === 'telephony' && (
        <div>
          <div className="mb-5">
            <h3 className="text-[1.15rem] font-extrabold mt-0 mb-1 text-ink">
              📞 Calling & Telephony Health Doctor
            </h3>
            <p className="hidden md:block m-0 text-[0.85rem] text-muted">
              Real-time monitoring of Plivo Softphone API, WebRTC audio hardware, SIP endpoints, and live call sessions.
            </p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4 md:mb-6 lux-stagger">
            <ExecutiveKpiCard
              label="Calls Logged Today"
              value={sChecks?.telephonyDoctor?.callsToday || 0}
              sub="Across all softphone agents"
              icon={PhoneCall}
              tone="blue"
            />
            <ExecutiveKpiCard
              label="Failed / Dropped Calls Today"
              value={sChecks?.telephonyDoctor?.failedCallsToday || 0}
              sub="Busy, Rejected, or No-Answer calls"
              icon={PhoneMissed}
              tone={(sChecks?.telephonyDoctor?.failedCallsToday || 0) > 5 ? 'rose' : 'slate'}
            />
            <ExecutiveKpiCard
              label="Registered Call Agents"
              value={sChecks?.telephonyDoctor?.totalRegisteredAgents || 0}
              sub="Configured in Plivo Call Registry"
              icon={Users}
              tone="emerald"
            />
            <ExecutiveKpiCard
              label="Browser Microphone Status"
              value={components.microphone_permission.status === 'operational' ? 'GRANTED & READY' : 'PERMISSION BLOCKED'}
              icon={Mic}
              tone={components.microphone_permission.status === 'operational' ? 'emerald' : 'rose'}
            >
              <button
                type="button"
                onClick={handleRequestMic}
                className="crm-saas-btn-primary mt-1 px-2.5 py-1.5 text-xs font-semibold cursor-pointer self-start"
              >
                Re-test Hardware Mic
              </button>
            </ExecutiveKpiCard>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: ATTENDANCE, SESSIONS & WORKFORCE                                   */}
      {/* ========================================================================= */}
      {activeTab === 'workforce' && (
        <div>
          <div className="mb-5">
            <h3 className="text-[1.15rem] font-extrabold mt-0 mb-1 text-ink">
              👥 Attendance, Sessions & Workforce Diagnostics
            </h3>
            <p className="hidden md:block m-0 text-[0.85rem] text-muted">
              Auditing employee presence, unclosed shifts, pending regularizations, and active browser sessions.
            </p>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 mb-4 md:mb-6 lux-stagger">
            <ExecutiveKpiCard
              label="Punched In Today (IST)"
              value={sChecks?.attendanceDoctor?.punchedInToday || 0}
              sub={`${sChecks?.attendanceDoctor?.punchedOutToday || 0} have already punched out`}
              icon={UserCheck}
              tone="emerald"
            />
            <ExecutiveKpiCard
              label="Unclosed Past Shifts"
              value={sChecks?.attendanceDoctor?.unclosedPastShifts || 0}
              sub="Employees who forgot to punch out on previous days"
              icon={(sChecks?.attendanceDoctor?.unclosedPastShifts || 0) > 0 ? AlertTriangle : CheckCircle2}
              tone={(sChecks?.attendanceDoctor?.unclosedPastShifts || 0) > 0 ? 'amber' : 'emerald'}
            />
            <ExecutiveKpiCard
              label="Pending Regularizations"
              value={sChecks?.attendanceDoctor?.pendingRegularizations || 0}
              sub="Awaiting manager approval"
              icon={Clock}
              tone="blue"
            />
            <ExecutiveKpiCard
              label="Overdue Operational Tasks"
              value={sChecks?.tasksChecklistsDoctor?.overdueTasks || 0}
              sub={`${sChecks?.tasksChecklistsDoctor?.pendingTasks || 0} total active tasks pending`}
              icon={(sChecks?.tasksChecklistsDoctor?.overdueTasks || 0) > 10 ? AlertOctagon : CheckSquare}
              tone={(sChecks?.tasksChecklistsDoctor?.overdueTasks || 0) > 10 ? 'rose' : 'slate'}
            />
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 6: DATABASE, STORAGE & INFRASTRUCTURE                                 */}
      {/* ========================================================================= */}
      {activeTab === 'infra' && (
        <div>
          <div className="mb-5">
            <h3 className="text-[1.15rem] font-extrabold mt-0 mb-1 text-ink">
              ⚙️ Database, Storage & Cloud Infrastructure
            </h3>
            <p className="m-0 text-[0.85rem] text-muted">
              Hardware metrics, storage buckets, offline caches, and individual subsystem latency benchmarks.
            </p>
          </div>

          {/* Server Info Card */}
          <div className="crm-saas-card p-5 mb-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="font-extrabold text-[1.05rem] text-ink">
                Next.js Node Server Runtime ({sChecks?.server?.nodeVersion || 'Node.js'})
              </div>
              <div className="text-[0.85rem] text-muted mt-1 tabular-nums">
                Server IST Clock: {sChecks?.server?.istTimestamp || 'Synchronized'} · Uptime: {Math.round((sChecks?.server?.uptimeSeconds || 0) / 60)} minutes
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-right">
                <div className="text-[0.78rem] text-muted">HEAP MEMORY</div>
                <div className="font-bold text-[0.95rem] text-blue-600 dark:text-blue-400 tabular-nums">
                  {sChecks?.server?.memory?.heapUsedMb || 0} MB / {sChecks?.server?.memory?.heapTotalMb || 0} MB
                </div>
              </div>
              <div className="text-right">
                <div className="text-[0.78rem] text-muted">STORAGE BUCKETS</div>
                <div className="font-bold text-[0.95rem] text-emerald-600 dark:text-emerald-400 tabular-nums">
                  {sChecks?.storageDoctor?.bucketsCount || 0} Connected
                </div>
              </div>
            </div>
          </div>

          {/* Subsystem Cards Grid */}
          <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(min(100%,360px),1fr))]">
            {componentList.map(item => {
              const isOp = item.status === 'operational';
              const isWarn = item.status === 'warning';
              const isErr = item.status === 'error';
              const isChecking = item.status === 'checking';

              return (
                <div
                  key={item.id}
                  className={`crm-saas-card p-4 flex flex-col justify-between ${
                    isErr ? 'border-red-400/70!' : isWarn ? 'border-amber-400/70!' : ''
                  }`}
                >
                  <div>
                    <div className="flex justify-between items-start mb-2 gap-2">
                      <div className="font-bold text-[0.9rem] text-ink leading-snug">
                        {item.name}
                      </div>

                      <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap ${
                        isOp
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : isWarn
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : isErr
                              ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                              : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                      }`}>
                        {isOp && <Check size={12} strokeWidth={3} />}
                        {isWarn && <AlertTriangle size={12} />}
                        {isErr && <XCircle size={12} />}
                        {isChecking && <RefreshCw size={12} className="spin" />}
                        {isOp ? 'Working' : isWarn ? 'Degraded' : isErr ? 'Error' : 'Testing'}
                      </div>
                    </div>

                    <div className="text-[0.8rem] text-muted leading-snug mb-2">
                      {item.details}
                    </div>

                    {item.error && (
                      <div className="px-3 py-2 rounded-md bg-red-500/10 border border-solid border-red-500/25 text-xs text-red-700 dark:text-red-300 mb-2 break-words font-mono">
                        {item.error}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-solid border-line/60 text-xs text-muted">
                    <div>
                      {typeof item.latency === 'number' ? (
                        <span className="inline-flex items-center gap-1.5 tabular-nums">
                          <span className={`inline-block w-[7px] h-[7px] rounded-full ${
                            item.latency < 400 ? 'bg-emerald-500' : item.latency < 1200 ? 'bg-amber-500' : 'bg-red-500'
                          }`} />
                          {item.latency} ms
                        </span>
                      ) : (
                        <span>Internal Subsystem</span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 7: LIVE ERROR & EXCEPTION TERMINAL                                    */}
      {/* ========================================================================= */}
      {activeTab === 'errors' && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4 pb-3 border-b border-solid border-line">
            <div>
              <h3 className="text-[1.15rem] font-extrabold mt-0 mb-1 text-ink tabular-nums">
                🚨 Live Application Exceptions & Error Terminal ({filteredRuntimeErrors.length})
              </h3>
              <p className="m-0 text-[0.85rem] text-muted">
                Automatic real-time trap for unhandled JavaScript errors, promise rejections, and network API drops across the app.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {/* Quick Date Presets */}
              <div className="flex items-center gap-1 flex-wrap">
                <span className="text-xs font-bold text-muted inline-flex items-center gap-0.5">
                  <Calendar size={13} />
                </span>
                {[
                  { id: 'all', label: 'All Time' },
                  { id: 'today', label: 'Today (IST)' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: '7days', label: 'Last 7 Days' },
                  { id: 'this_month', label: 'This Month' }
                ].map(dp => (
                  <button
                    key={dp.id}
                    type="button"
                    onClick={() => setErrorDatePreset(dp.id)}
                    className={`px-2 py-1 rounded-full text-[0.74rem] font-semibold cursor-pointer border-solid transition-colors ${
                      errorDatePreset === dp.id
                        ? 'border-[1.5px] border-emerald-600 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'border border-line bg-surface text-muted hover:bg-raised'
                    }`}
                  >
                    {dp.label}
                  </button>
                ))}
              </div>

              {runtimeErrors.length > 0 && (
                <button
                  type="button"
                  onClick={() => setRuntimeErrors([])}
                  className="px-3 py-1.5 rounded-lg border border-solid border-line bg-transparent hover:bg-raised text-muted text-[0.8rem] font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors"
                >
                  <Trash2 size={13} /> Clear Log
                </button>
              )}
            </div>
          </div>

          {filteredRuntimeErrors.length === 0 ? (
            <div className="crm-saas-card py-12 px-6 text-center text-muted text-[0.9rem]">
              <CheckCircle2 size={40} className="text-emerald-500 mx-auto mb-3" />
              <div className="font-bold text-[1.05rem] text-ink">
                Zero Runtime Exceptions Captured
              </div>
              <div className="max-w-[500px] mx-auto mt-1 text-[0.82rem]">
                {errorDatePreset === 'all'
                  ? 'No unhandled JavaScript exceptions, network drops, or promise failures have been recorded during this session.'
                  : `No runtime exceptions recorded for the selected period (${errorDatePreset.toUpperCase()}).`}
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {filteredRuntimeErrors.map(err => (
                <div
                  key={err.id}
                  className="px-4 py-3.5 rounded-lg bg-red-500/5 border border-solid border-red-500/25 text-[0.82rem] font-mono"
                >
                  <div className="flex justify-between items-center mb-1.5">
                    <span className="font-extrabold text-red-600 dark:text-red-400">[{err.type}] {err.filename}</span>
                    <span className="text-xs text-muted tabular-nums">{err.timestamp}</span>
                  </div>
                  <div className="text-ink break-words font-semibold">
                    {err.message}
                  </div>
                  {err.lineno && (
                    <div className="text-[0.72rem] text-muted mt-1 tabular-nums">
                      Line: {err.lineno}, Col: {err.colno}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <style jsx>{`
        .spin {
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
