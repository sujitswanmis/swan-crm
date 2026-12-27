'use client';

import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  Package, Truck, CheckCircle2, Clock, AlertTriangle, Search, Filter,
  RefreshCw, ChevronRight, FileText, ExternalLink, Calendar, MapPin,
  Edit3, Ban, ArrowRight, Sparkles, Building2, Layers, Lock, ShieldCheck, UserCheck, History, X
} from 'lucide-react';
import WorkspaceDataTable from '@/components/common/WorkspaceDataTable';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import MobileCopyId from '@/components/common/MobileCopyId';
import { useCRMPageSize } from '@/components/common/CRMDesignSystem';
import { getOrderPipelineConfig } from '@/app/actions/orderPipelineConfig';
import { getSubItemPermissions, checkIsAdminRole } from '@/utils/permissionUtils';
import StandardTablePagination from '../common/StandardTablePagination';
import DateRangePicker from '../common/DateRangePicker';
import MaskedPhoneDisplay from '../common/MaskedPhoneDisplay';
import OrderRevisionModal from './modals/OrderRevisionModal';
import CancelOrderModal from './modals/CancelOrderModal';
import StageActionModal from './modals/StageActionModal';
import OrderStageHistoryModal from './modals/OrderStageHistoryModal';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';

// Master 13 Stages Baseline Fallback
const DEFAULT_13_STAGES = [
  { id: 'S01', step_no: 1, name: 'Order Confirmation', short_code: 'CONFIRMED', department: 'Sales / Order Desk', tat_hours: 4, color: '#3b82f6', is_enabled: true },
  { id: 'S02', step_no: 2, name: 'PI Generation', short_code: 'PI_GENERATED', department: 'Accounts / Billing', tat_hours: 2, color: '#6366f1', is_enabled: true },
  { id: 'S03', step_no: 3, name: 'PI Shared', short_code: 'PI_SHARED', department: 'Sales / Coordination', tat_hours: 2, color: '#8b5cf6', is_enabled: true },
  { id: 'S04', step_no: 4, name: 'Request Advance Payment', short_code: 'ADVANCE_REQUESTED', department: 'Accounts & Sales', tat_hours: 4, color: '#ec4899', is_enabled: true },
  { id: 'S05', step_no: 5, name: 'Receive Advance Payment', short_code: 'ADVANCE_RECEIVED', department: 'Accounts Team', tat_hours: 24, color: '#14b8a6', is_enabled: true },
  { id: 'S06', step_no: 6, name: 'Check Stock & Production', short_code: 'IN_PRODUCTION', department: 'Plant / Works', tat_hours: 48, color: '#f59e0b', is_enabled: true },
  { id: 'S07', step_no: 7, name: 'Product Partial & Full Status', short_code: 'BATCH_READINESS', department: 'Plant Floor Supervisor', tat_hours: 12, color: '#d97706', is_enabled: true },
  { id: 'S08', step_no: 8, name: 'Quality Check (PDI)', short_code: 'PDI_PASSED', department: 'Quality Assurance (QC)', tat_hours: 8, color: '#10b981', is_enabled: true },
  { id: 'S09', step_no: 9, name: 'Request 70% Balance', short_code: 'BALANCE_REQUESTED', department: 'Accounts & Sales', tat_hours: 4, color: '#8b5cf6', is_enabled: true },
  { id: 'S10', step_no: 10, name: 'Receive 70% Balance', short_code: 'BALANCE_RECEIVED', department: 'Accounts Team', tat_hours: 24, color: '#059669', is_enabled: true },
  { id: 'S11', step_no: 11, name: 'Ready for Dispatch', short_code: 'READY_FOR_DISPATCH', department: 'Godown / Logistics', tat_hours: 6, color: '#0284c7', is_enabled: true },
  { id: 'S12', step_no: 12, name: 'Dispatch Material', short_code: 'DISPATCHED', department: 'Gate & Logistics', tat_hours: 12, color: '#ea580c', is_enabled: true },
  { id: 'S13', step_no: 13, name: 'Material Delivered (POD)', short_code: 'DELIVERED', department: 'Customer Support', tat_hours: 48, color: '#15803d', is_enabled: true }
];

function formatIST(isoDate) {
  if (!isoDate) return '-';
  try {
    const d = new Date(isoDate);
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d);
  } catch (_) {
    return String(isoDate).slice(0, 16);
  }
}

/**
 * Resolves Party Tier with high-contrast badge styling
 */
export function resolvePartyTier(party) {
  if (!party) return { label: 'Dealer', bg: 'rgba(37,99,235,0.12)', text: '#2563eb', border: 'rgba(37,99,235,0.3)' };
  const rawTier = party.tier || party.party_tier || party.meta?.tier || party.party_type || 'Dealer';
  const tierStr = String(rawTier).trim();

  if (tierStr.toLowerCase().includes('distributor') || tierStr.toLowerCase() === 'tier-1' || tierStr.toLowerCase() === 'tier 1') {
    return { label: tierStr, bg: 'rgba(139,92,246,0.14)', text: '#7c3aed', border: 'rgba(139,92,246,0.35)' };
  }
  if (tierStr.toLowerCase().includes('sub-dealer') || tierStr.toLowerCase().includes('sub dealer') || tierStr.toLowerCase() === 'tier-3' || tierStr.toLowerCase() === 'tier 3') {
    return { label: tierStr, bg: 'rgba(13,148,136,0.14)', text: '#0d9488', border: 'rgba(13,148,136,0.35)' };
  }
  if (tierStr.toLowerCase().includes('dealer') || tierStr.toLowerCase() === 'tier-2' || tierStr.toLowerCase() === 'tier 2') {
    return { label: tierStr, bg: 'rgba(37,99,235,0.14)', text: '#2563eb', border: 'rgba(37,99,235,0.35)' };
  }
  return { label: tierStr, bg: 'rgba(99,102,241,0.14)', text: '#4f46e5', border: 'rgba(99,102,241,0.35)' };
}

/**
 * Extracts and deduplicates all unique valid 10-digit mobile numbers for a partner
 */
export function extractPartyMobiles(party) {
  if (!party) return [];
  const candidates = [
    party.primary_mobile,
    party.biz_contact_no_1,
    party.biz_contact_no_2,
    party.contact_mobile_1_1,
    party.contact_mobile_1_2,
    party.contact_mobile_2_1,
    party.contact_mobile_2_2,
    party.contact_mobile_3_1,
    party.contact_mobile_3_2,
    party.biz_alt_no_1,
    party.biz_alt_no_2,
    party.contact_alt_mobile_1_1,
    party.contact_alt_mobile_1_2,
    party.contact_alt_mobile_2_1,
    party.contact_alt_mobile_2_2,
    party.contact_alt_mobile_3_1,
    party.contact_alt_mobile_3_2,
    party.lead?.phone,
    party.lead?.mobile,
    party.phone,
    party.mobile
  ];

  if (Array.isArray(party.party_contacts)) {
    party.party_contacts.forEach(c => {
      if (c) {
        if (c.primary_mobile) candidates.push(c.primary_mobile);
        if (c.alt_mobile) candidates.push(c.alt_mobile);
        if (c.phone) candidates.push(c.phone);
      }
    });
  }

  const seen = new Set();
  const result = [];

  for (const raw of candidates) {
    if (!raw) continue;
    const str = String(raw).trim();
    if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') continue;
    
    const parts = str.split(/[,|/;\n\r]+/).map(p => p.trim()).filter(Boolean);
    for (const part of parts) {
      const digits = part.replace(/\D/g, '');
      const key = digits.length >= 10 ? digits.slice(-10) : digits;
      if (key && key.length >= 10 && !seen.has(key)) {
        seen.add(key);
        result.push(part);
      }
    }
  }

  return result;
}

// Stage resolver helper
function resolveOrderStage(order, stages = []) {
  if (order.order_status === 'CANCELLED' || order.delivery_status === 'CANCELLED') {
    return { id: 'CANCELLED', name: 'Order Cancelled', color: '#ef4444', is_cancelled: true };
  }

  const raw = order.delivery_status || 'S01';
  const direct = stages.find(s => s.id === raw);
  if (direct) return direct;

  // Legacy status mapping
  if (raw === 'PUNCHED') return stages.find(s => s.id === 'S01') || stages[0];
  if (raw === 'CONFIRMED') return stages.find(s => s.id === 'S02') || stages[1];
  if (raw === 'PROCESSING') return stages.find(s => s.id === 'S06') || stages[5];
  if (raw === 'DISPATCHED') return stages.find(s => s.id === 'S12') || stages[11];
  if (raw === 'DELIVERED') return stages.find(s => s.id === 'S13') || stages[12];

  return stages[0] || DEFAULT_13_STAGES[0];
}

// Next stage resolver
function getNextStage(currentStage, stages, order, allOrders = []) {
  if (!currentStage || currentStage.id === 'CANCELLED') return null;
  const activeStages = stages.filter(s => s.is_enabled !== false);
  const currentIndex = activeStages.findIndex(s => s.id === currentStage.id);
  if (currentIndex === -1 || currentIndex >= activeStages.length - 1) return null;

  // Check if 100% payment credited (or inherited from parent order for Lot-B)
  const isParentFullPaid = Boolean(
    order?.order_number?.endsWith('-B') &&
    Array.isArray(allOrders) &&
    (() => {
      const parentNum = order.order_number.replace(/-B$/, '');
      const parent = allOrders.find(o => o.order_number === parentNum);
      return parent && (
        parent.order_status === 'FULL_PAID' || 
        (Array.isArray(parent.stage_history) && parent.stage_history.some(h => (h.stage_id === 'S05' || h.delivery_status === 'S05_ADVANCE_RECEIVED') && h.custom_fields_data?.is_100_percent_paid))
      );
    })()
  );

  const isFullPaid = order.order_status === 'FULL_PAID' || 
    isParentFullPaid ||
    (Array.isArray(order.stage_history) && order.stage_history.some(h => (h.stage_id === 'S05' || h.delivery_status === 'S05_ADVANCE_RECEIVED') && h.custom_fields_data?.is_100_percent_paid));

  if (isFullPaid && currentStage.id === 'S08') {
    const s11 = activeStages.find(s => s.id === 'S11');
    if (s11) return s11;
  }

  return activeStages[currentIndex + 1];
}

// SLA & TAT status calculator
function computeOrderSLA(order, currentStage) {
  if (order.order_status === 'CANCELLED') {
    return { status: 'CANCELLED', badge: 'Cancelled', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)' };
  }
  if (currentStage.id === 'S13' || order.delivery_status === 'DELIVERED') {
    return { status: 'COMPLETED', badge: 'Delivered', color: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' };
  }

  const tatHours = Number(currentStage.tat_hours) || 4;
  const history = Array.isArray(order.stage_history) ? order.stage_history : [];
  const lastEntry = history[history.length - 1];

  const baseDate = lastEntry?.actual_timestamp ? new Date(lastEntry.actual_timestamp) : new Date(order.created_at || Date.now());
  const plannedDeadline = new Date(baseDate.getTime() + (tatHours * 60 * 60 * 1000));
  const now = new Date();

  if (now.getTime() > plannedDeadline.getTime()) {
    const hoursOver = Math.round((now.getTime() - plannedDeadline.getTime()) / (1000 * 60 * 60));
    return {
      status: 'BREACHED',
      badge: `Overdue (+${hoursOver}h)`,
      color: '#ef4444',
      bg: 'rgba(239, 68, 68, 0.15)',
      deadlineFormatted: formatIST(plannedDeadline)
    };
  } else {
    const hoursRemaining = Math.max(0, Math.round((plannedDeadline.getTime() - now.getTime()) / (1000 * 60 * 60)));
    return {
      status: 'ON_TIME',
      badge: `On Time (${hoursRemaining}h left)`,
      color: '#10b981',
      bg: 'rgba(16, 185, 129, 0.15)',
      deadlineFormatted: formatIST(plannedDeadline)
    };
  }
}

// 3-Tier Stage Execution Authorization
function checkCanUserExecuteStage({
  stage,
  userRole = '',
  userId = '',
  moduleAccess = null
}) {
  const isAdmin = checkIsAdminRole(userRole);
  if (isAdmin) {
    return { allowed: true, reason: 'Admin Access' };
  }

  if (!stage) {
    return { allowed: false, reason: 'Invalid Stage' };
  }

  // 0. Granular Stage Permission (S01..S13 from Permission Matrix)
  const stageKey = (stage.id || '').toLowerCase();
  const granularPerm = getSubItemPermissions(moduleAccess, userRole, 'channel_ops', stageKey);
  if (granularPerm && granularPerm.view === false) {
    return { allowed: false, reason: `View access to ${stage.id} denied in Permission Matrix` };
  }
  if (granularPerm && (granularPerm.edit || granularPerm.add)) {
    return { allowed: true, reason: `Permission Matrix (${stage.id} Edit Access)` };
  }

  // 1. Specific Assigned Incharge
  if (stage.assigned_emp_id) {
    if (userId && String(userId) === String(stage.assigned_emp_id)) {
      return { allowed: true, reason: 'Assigned Stage Incharge' };
    }
    return {
      allowed: false,
      reason: `Restricted to Stage Incharge (${stage.assigned_emp_name || 'Assigned Staff'})`
    };
  }

  // 2. Authorized Roles
  const roles = Array.isArray(stage.authorized_roles) ? stage.authorized_roles : [];
  if (roles.length > 0) {
    const rLower = String(userRole || '').trim().toLowerCase();
    const roleMatches = roles.some(r => {
      const target = String(r || '').toLowerCase().trim();
      if (rLower === target) return true;
      if (target === 'accounts_team' && rLower.includes('account')) return true;
      if (target === 'sales_coordinator' && rLower.includes('sales')) return true;
      if (target === 'plant_supervisor' && (rLower.includes('plant') || rLower.includes('work'))) return true;
      if (target === 'quality_assurance' && (rLower.includes('qc') || rLower.includes('quality'))) return true;
      if (target === 'logistics_incharge' && (rLower.includes('logistics') || rLower.includes('dispatch'))) return true;
      return false;
    });
    if (roleMatches) {
      return { allowed: true, reason: 'Authorized Role' };
    }
    return {
      allowed: false,
      reason: `Restricted to authorized roles: ${roles.join(', ')}`
    };
  }

  // 3. Open Fallback: Both blank -> Governed directly by Permission Matrix (Edit/Add)
  const subPerms = getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'order_pipeline');
  if (subPerms && (subPerms.edit || subPerms.add)) {
    return { allowed: true, reason: 'Permission Matrix (Edit Access)' };
  }

  return {
    allowed: false,
    reason: 'Permission Matrix Edit permission required'
  };
}

export default function OrderDeliveryPipeline({
  orders = [],
  loading = false,
  onRefresh,
  tenantId = 'TNT00002',
  userCompany = 'New Swan Group',
  userName = 'Operations',
  userRole = '',
  userId = '',
  moduleAccess = null,
  initialStageFilter = 'ALL',
  onStageFilterChange = null
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [stageFilter, setStageFilter] = useState(initialStageFilter || 'ALL');

  useEffect(() => {
    if (initialStageFilter && initialStageFilter !== stageFilter) {
      setStageFilter(initialStageFilter);
    }
  }, [initialStageFilter]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCRMPageSize(setCurrentPage);

  // Quick Date Presets State (Strict IST)
  const [pipelineDatePreset, setPipelineDatePreset] = useState('all');
  const [pipelineStartDate, setPipelineStartDate] = useState('');
  const [pipelineEndDate, setPipelineEndDate] = useState('');

  const handleDateRangeChange = ({ preset, startDate, endDate }) => {
    setPipelineDatePreset(preset);
    setPipelineStartDate(startDate);
    setPipelineEndDate(endDate);
    setCurrentPage(1);
  };

  // Active Pipeline Config loaded from backend
  const [pipelineConfig, setPipelineConfig] = useState(null);
  const [stages, setStages] = useState(DEFAULT_13_STAGES);

  // Modals state
  const [modifyingOrder, setModifyingOrder] = useState(null);
  const [cancellingOrder, setCancellingOrder] = useState(null);
  const [historyOrder, setHistoryOrder] = useState(null);
  const pendingOrderOpenRef = useRef(null);

  useEffect(() => {
    return subscribeModuleDeepLink('order_pipeline', (payload) => {
      if (!payload) return;
      setPipelineDatePreset('all');
      setPipelineStartDate('');
      setPipelineEndDate('');
      if (payload.stage) {
        setStageFilter(String(payload.stage).toUpperCase());
      }
      const orderTerm = String(payload.orderNo || payload.q || '').trim();
      if (orderTerm) {
        setSearchTerm(orderTerm);
        pendingOrderOpenRef.current = { orderNo: orderTerm.toLowerCase() };
      }
    });
  }, []);

  useEffect(() => {
    const dl = pendingOrderOpenRef.current;
    if (!dl || !Array.isArray(orders) || orders.length === 0) return;
    const matched = orders.find((o) => {
      const num = String(o.order_number || '').trim().toLowerCase();
      return num && (num === dl.orderNo || num.includes(dl.orderNo));
    });
    if (matched) {
      pendingOrderOpenRef.current = null;
      setHistoryOrder(matched);
    }
  }, [orders]);
  const [stageActionState, setStageActionState] = useState({
    isOpen: false,
    order: null,
    targetStage: null
  });

  const [pipelineView, setPipelineView] = useTableViewPreference('order_pipeline_table_v2');

  // Load active pipeline configuration
  const loadConfig = useCallback(async () => {
    try {
      const res = await getOrderPipelineConfig(tenantId, 'All Branches');
      if (res.success && res.config) {
        setPipelineConfig(res.config);
        if (Array.isArray(res.config.stages) && res.config.stages.length > 0) {
          setStages(res.config.stages);
        }
      }
    } catch (_) {
      setStages(DEFAULT_13_STAGES);
    }
  }, [tenantId]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  // Handle Action Triggers
  const handleOpenModify = (order) => setModifyingOrder(order);
  const handleOpenCancel = (order) => setCancellingOrder(order);
  const handleOpenAdvance = (order, targetStage) => {
    setStageActionState({
      isOpen: true,
      order,
      targetStage
    });
  };

  const handleModalSuccess = () => {
    if (onRefresh) onRefresh();
  };

  // Granular Stage Access Permissions
  const allOrdersPerm = useMemo(() => {
    return getSubItemPermissions(moduleAccess, userRole, 'channel_ops', 'all_orders');
  }, [moduleAccess, userRole]);

  // Permitted stages that the user can view
  const visibleStages = useMemo(() => {
    const isAdmin = checkIsAdminRole(userRole);
    if (isAdmin) return stages;
    return stages.filter(st => {
      const p = getSubItemPermissions(moduleAccess, userRole, 'channel_ops', st.id.toLowerCase());
      return p.view !== false;
    });
  }, [stages, moduleAccess, userRole]);

  // If user does not have All Orders access and currently stageFilter is 'ALL', default to their first visible stage
  useEffect(() => {
    const isAdmin = checkIsAdminRole(userRole);
    if (!isAdmin && allOrdersPerm.view === false && stageFilter === 'ALL' && visibleStages.length > 0) {
      setStageFilter(visibleStages[0].id);
    }
  }, [allOrdersPerm.view, stageFilter, visibleStages, userRole]);

  // Filtered orders
  const filteredOrders = useMemo(() => {
    const isAdmin = checkIsAdminRole(userRole);

    return orders.filter(order => {
      // Date range filter in IST Asia/Kolkata
      if (pipelineDatePreset !== 'all' && (pipelineStartDate || pipelineEndDate)) {
        if (!order.created_at) return false;
        try {
          const orderDateIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(order.created_at));
          if (pipelineStartDate && orderDateIST < pipelineStartDate) return false;
          if (pipelineEndDate && orderDateIST > pipelineEndDate) return false;
        } catch (_) {
          const isoDate = String(order.created_at).slice(0, 10);
          if (pipelineStartDate && isoDate < pipelineStartDate) return false;
          if (pipelineEndDate && isoDate > pipelineEndDate) return false;
        }
      }

      const resolvedStage = resolveOrderStage(order, stages);

      // If user does not have All Orders permission, they only see orders for their permitted stages
      if (!isAdmin && allOrdersPerm.view === false) {
        if (!visibleStages.some(vs => vs.id === resolvedStage.id)) {
          return false;
        }
      }

      if (stageFilter !== 'ALL' && resolvedStage.id !== stageFilter) {
        return false;
      }

      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase().trim();
      const num = (order.order_number || '').toLowerCase();
      const firm = (order.party?.firm_name || '').toLowerCase();
      const lr = (order.lr_number || '').toLowerCase();
      const veh = (order.vehicle_number || '').toLowerCase();
      const trans = (order.transporter_name || '').toLowerCase();
      const owner = (order.party?.owner_name || '').toLowerCase();
      const tier = (order.party?.tier || order.party?.party_tier || order.party?.meta?.tier || order.party?.party_type || '').toLowerCase();
      const partyMobilesStr = extractPartyMobiles(order.party).join(' ');

      return num.includes(term) || firm.includes(term) || lr.includes(term) || veh.includes(term) || trans.includes(term) || owner.includes(term) || tier.includes(term) || partyMobilesStr.includes(term);
    });
  }, [orders, stageFilter, searchTerm, stages, userRole, allOrdersPerm.view, visibleStages, pipelineDatePreset, pipelineStartDate, pipelineEndDate]);

  // Auto-reset page on filter/search change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, stageFilter, pageSize, pipelineDatePreset, pipelineStartDate, pipelineEndDate]);

  const paginatedOrders = useMemo(() => {
    if (pageSize === 100000) return filteredOrders;
    const start = (currentPage - 1) * pageSize;
    return filteredOrders.slice(start, start + pageSize);
  }, [filteredOrders, currentPage, pageSize]);

  // Stage counts for progress strip
  const stageCounts = useMemo(() => {
    const map = { ALL: 0, CANCELLED: 0 };
    stages.forEach(st => { map[st.id] = 0; });

    orders.forEach(o => {
      // Date filter check
      if (pipelineDatePreset !== 'all' && (pipelineStartDate || pipelineEndDate)) {
        if (!o.created_at) return;
        try {
          const oDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(o.created_at));
          if (pipelineStartDate && oDate < pipelineStartDate) return;
          if (pipelineEndDate && oDate > pipelineEndDate) return;
        } catch (_) {
          const isoDate = String(o.created_at).slice(0, 10);
          if (pipelineStartDate && isoDate < pipelineStartDate) return;
          if (pipelineEndDate && isoDate > pipelineEndDate) return;
        }
      }

      map.ALL++;
      const st = resolveOrderStage(o, stages);
      if (st.is_cancelled) {
        map.CANCELLED++;
      } else if (map[st.id] !== undefined) {
        map[st.id]++;
      }
    });
    return map;
  }, [orders, stages, pipelineDatePreset, pipelineStartDate, pipelineEndDate]);

  return (
    <div className="flex flex-col gap-2">
      {/* 13-Stage Visual Progress Bar Strip */}
      <div className="crm-saas-card px-2.5 py-1.5 overflow-x-auto no-scrollbar flex flex-nowrap items-center gap-1.5">
        {/* All Orders Tab (Rendered if user has all_orders view or is Admin) */}
        {(checkIsAdminRole(userRole) || allOrdersPerm.view !== false) && (
          <div
            onClick={() => setStageFilter('ALL')}
            style={{
              background: stageFilter === 'ALL' ? 'var(--spc-view-action,var(--accent-color))' : 'var(--bg-primary)',
              color: stageFilter === 'ALL' ? 'var(--crm-theme-on-accent,#ffffff)' : 'var(--text-primary)'
            }}
            className="px-2.5 py-1 rounded-lg border border-solid border-line cursor-pointer text-xs font-extrabold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition"
          >
            <span>All Orders</span>
            <span
              style={{
                background: stageFilter === 'ALL' ? 'rgba(255,255,255,0.2)' : 'var(--spc-view-raised)',
                color: stageFilter === 'ALL' ? 'var(--crm-theme-on-accent,#ffffff)' : 'var(--text-primary)'
              }}
              className="text-[12px] md:text-[11px] px-1.5 py-0.5 rounded-full tabular-nums"
            >
              {stageCounts.ALL}
            </span>
          </div>
        )}

        {visibleStages.map(st => {
          const count = stageCounts[st.id] || 0;
          const isSelected = stageFilter === st.id;
          return (
            <div
              key={st.id}
              onClick={() => setStageFilter(isSelected ? 'ALL' : st.id)}
              style={{
                background: isSelected ? `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 13%, var(--spc-view-surface))` : 'var(--bg-primary)',
                border: isSelected ? `2px solid ${st.color}` : '1px solid var(--border-light)'
              }}
              className="px-2 py-1 rounded-lg border-solid cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 transition"
            >
              <span
                style={{
                  color: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 30%, var(--spc-view-text))`,
                  background: `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 13%, var(--spc-view-surface))`
                }}
                className="text-[12px] md:text-[11px] font-extrabold px-1.5 py-0.5 rounded tabular-nums"
              >
                {st.id}
              </span>
              <span
                style={{
                  color: isSelected ? `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 30%, var(--spc-view-text))` : 'var(--text-primary)'
                }}
                className={`text-xs ${isSelected ? 'font-extrabold' : 'font-semibold'}`}
              >
                {st.name}
              </span>
              <span
                style={{
                  background: isSelected ? `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 18%, var(--spc-view-surface))` : 'var(--spc-view-raised)',
                  color: isSelected ? `color-mix(in srgb, ${st.color || 'var(--spc-view-info)'} 30%, var(--spc-view-text))` : 'var(--text-primary)'
                }}
                className="text-[12px] md:text-[11px] font-extrabold px-1.5 py-0.5 rounded-full tabular-nums"
              >
                {count}
              </span>
            </div>
          );
        })}

        {stageCounts.CANCELLED > 0 && (
          <div
            onClick={() => setStageFilter(stageFilter === 'CANCELLED' ? 'ALL' : 'CANCELLED')}
            style={{
              background: stageFilter === 'CANCELLED' ? 'var(--spc-view-danger-bg)' : 'var(--bg-primary)',
              border: stageFilter === 'CANCELLED' ? '2px solid var(--spc-view-danger-border)' : '1px solid var(--border-light)',
              color: 'var(--spc-view-danger)'
            }}
            className="px-2 py-1 rounded-lg border-solid cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 transition"
          >
            <span className="text-xs font-extrabold">
              Cancelled
            </span>
            <span
              style={{
                background: 'var(--spc-view-danger-fill)',
                color: '#ffffff'
              }}
              className="text-[12px] md:text-[11px] font-extrabold px-1.5 py-0.5 rounded-full tabular-nums"
            >
              {stageCounts.CANCELLED}
            </span>
          </div>
        )}
      </div>

      {/* Compact Filter and Search Bar (Search FIRST) */}
      <div className="crm-saas-card px-2.5 py-1.5 flex justify-between items-center flex-wrap gap-2">
        <div className="flex items-center gap-2 flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px] sm:max-w-[380px]">
          <div className="relative w-full">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search Order #, Partner, City, Transporter, LR/Bilty..."
              className="w-full py-1 pr-6 pl-7 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent transition"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="bg-transparent border-0 absolute right-1.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center justify-center"
                title="Clear search"
                aria-label="Clear search"
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-1.5 sm:flex-wrap w-full sm:w-auto">
          <select
            value={stageFilter}
            onChange={e => setStageFilter(e.target.value)}
            className="w-full sm:w-auto sm:order-2 px-2.5 py-1.5 sm:px-2 sm:py-1 bg-canvas border border-solid border-line rounded-lg text-ink text-[13px] sm:text-xs outline-none focus:border-accent transition"
          >
            <option value="ALL">All Stages ({stageCounts.ALL})</option>
            {stages.map(s => (
              <option key={s.id} value={s.id}>{s.id} — {s.name} ({stageCounts[s.id] || 0})</option>
            ))}
            <option value="CANCELLED">Cancelled Orders ({stageCounts.CANCELLED || 0})</option>
          </select>

          <div className="flex items-center gap-1.5 flex-wrap w-full sm:w-auto sm:contents">
            {/* Quick Date Presets Dropdown */}
            <DateRangePicker
              preset={pipelineDatePreset}
              startDate={pipelineStartDate}
              endDate={pipelineEndDate}
              allowAllTime={true}
              title="Filter Order Pipeline by Date"
              onChange={handleDateRangeChange}
            />

            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="sm:order-3 px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:border-accent/50 inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>

            <div className="sm:order-4">
              <TableViewToggle view={pipelineView} onChange={setPipelineView} style={{ marginLeft: 0 }} />
            </div>
          </div>
        </div>
      </div>

      {/* Orders Table with Resizable Columns and Sticky Header */}
      <div className="crm-saas-card overflow-hidden flex flex-col">
        <WorkspaceDataTable id="order_pipeline_table_v2" label="Order pipeline" view={pipelineView}
          columns={[
            ['order_no', 'Order # / Date', 160],
            ['partner', 'Channel Partner', 220],
            ['line_items', 'Products & Amount', 220],
            ['stage', 'Current Stage', 200],
            ['sla_tat', 'SLA TAT & Deadline', 180],
            ['logistics', 'Logistics & Dispatch', 200],
            ['actions', 'Stage Actions', 180]
          ]}>
            <tbody>
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan="7" className="p-14 text-center text-muted">
                    No sales orders found in this view.
                  </td>
                </tr>
              ) : (
                paginatedOrders.map(order => {
                  const p = order.party;
                  const currentStage = resolveOrderStage(order, stages);
                  const nextStage = getNextStage(currentStage, stages, order, orders);
                  const sla = computeOrderSLA(order, currentStage);
                  const items = Array.isArray(order.order_line_items) ? order.order_line_items : [];

                  const isFullPaidOrder = order.order_status === 'FULL_PAID' ||
                    (Array.isArray(order.stage_history) && order.stage_history.some(h => (h.stage_id === 'S05' || h.delivery_status === 'S05_ADVANCE_RECEIVED') && h.custom_fields_data?.is_100_percent_paid)) ||
                    Boolean(order.order_number?.endsWith('-B') && orders.some(o => o.order_number === order.order_number.replace(/-B$/, '') && (o.order_status === 'FULL_PAID' || (Array.isArray(o.stage_history) && o.stage_history.some(h => (h.stage_id === 'S05' || h.delivery_status === 'S05_ADVANCE_RECEIVED') && h.custom_fields_data?.is_100_percent_paid)))));

                  return (
                    <tr key={order.id} className="border-0 border-b border-solid border-line hover:bg-raised/50 transition-colors">
                      {/* Order # */}
                      <td className="px-3 py-2">
                        <div className="md:hidden">
                          <MobileCopyId value={order.order_number} className="text-[13px] text-[var(--spc-view-info)]" />
                        </div>
                        <div className="hidden md:block font-extrabold text-[var(--spc-view-info)] text-[0.9rem] tabular-nums">
                          {order.order_number}
                        </div>
                        <div className="text-[0.72rem] text-muted mt-0.5 tabular-nums">
                          📅 {formatIST(order.created_at)}
                        </div>
                        {order.order_number?.endsWith('-B') ? (
                          <div className="mt-1">
                            <span className="text-[0.66rem] font-extrabold px-1.5 py-0.5 rounded bg-[var(--spc-view-warning-bg)] text-[var(--spc-view-warning)] border border-solid border-[var(--spc-view-warning-border)]">
                              LOT-B (IN ASSEMBLY)
                            </span>
                          </div>
                        ) : (Array.isArray(order.stage_history) && order.stage_history.some(h => h.stage_id === 'PARTIAL_LOT_DISPATCH')) ? (
                          <div className="mt-1">
                            <span className="text-[0.66rem] font-extrabold px-1.5 py-0.5 rounded bg-[var(--spc-view-info-bg)] text-[var(--spc-view-info)] border border-solid border-[var(--spc-view-info-border)]">
                              LOT-A DISPATCH
                            </span>
                          </div>
                        ) : null}
                        {isFullPaidOrder && (
                          <div className="mt-1">
                            <span className="text-[0.68rem] font-extrabold px-1.5 py-0.5 rounded bg-[var(--spc-view-success-bg)] text-[var(--spc-view-success)] tabular-nums">
                              100% ADVANCE
                            </span>
                          </div>
                        )}
                        <div className="mt-1.5">
                          <button
                            type="button"
                            onClick={() => setHistoryOrder(order)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[5px] bg-[var(--spc-view-info-bg)] border border-solid border-[var(--spc-view-info-border)] text-[var(--spc-view-info)] text-[0.71rem] font-bold cursor-pointer hover:opacity-85 transition-opacity"
                            title="View stage history, SLA performance and full audit timeline"
                          >
                            <History size={12} />
                            <span>Stage History</span>
                          </button>
                        </div>
                      </td>

                      {/* Partner */}
                      <td className="px-3 py-2">
                        {(() => {
                          const tierInfo = resolvePartyTier(p);
                          const mobiles = extractPartyMobiles(p);
                          return (
                            <>
                              <div className="flex items-center gap-1.5 flex-wrap mb-1">
                                <span className="font-bold text-ink">
                                  {p?.firm_name || 'Channel Partner'}
                                </span>
                                {tierInfo?.label && (
                                  <span
                                    className="text-[0.67rem] font-extrabold px-2 py-0.5 rounded border border-solid tracking-wide inline-block"
                                    style={{
                                      background: tierInfo.bg,
                                      color: `color-mix(in srgb, ${tierInfo.text} 30%, var(--spc-view-text))`,
                                      borderColor: tierInfo.border
                                    }}
                                  >
                                    {tierInfo.label}
                                  </span>
                                )}
                              </div>

                              {/* Multi-Mobile Numbers Display */}
                              {mobiles.length > 0 && (
                                <div className="flex flex-col gap-0.5 my-1 tabular-nums">
                                  {mobiles.map((mob, mIdx) => (
                                    <div key={mIdx} className="flex items-center">
                                      <MaskedPhoneDisplay phone={mob} size="sm" />
                                    </div>
                                  ))}
                                </div>
                              )}

                              {/* Owner Name & Location */}
                              <div className="text-[0.76rem] text-muted">
                                {p?.owner_name ? <span>{p.owner_name} • </span> : null}
                                {p?.district_name || p?.city || 'HQ'}, {p?.state_name || 'State'}
                              </div>
                            </>
                          );
                        })()}
                      </td>

                      {/* Products & Amount */}
                      <td className="px-3 py-2">
                        <div className="font-extrabold text-[var(--spc-view-success)] text-[0.88rem] tabular-nums">
                          ₹{Number(order.total_amount || 0).toLocaleString('en-IN')}
                        </div>
                        <div className="text-[0.76rem] text-muted mt-0.5 tabular-nums">
                          {items.length === 0 ? (
                            <span>{order.total_ordered_qty || 1} Unit(s)</span>
                          ) : (
                            items.slice(0, 2).map((it, idx) => (
                              <div key={idx}>• {it.product || it.name} ({it.qty || 1}x)</div>
                            ))
                          )}
                          {items.length > 2 && <div>+{items.length - 2} more...</div>}
                        </div>
                      </td>

                      {/* Current Stage */}
                      <td className="px-3 py-2">
                        <span
                          className="inline-block text-[0.76rem] font-extrabold px-2.5 py-1 rounded-md border border-solid border-[var(--spc-view-border)] tabular-nums"
                          style={{
                            background: `color-mix(in srgb, ${currentStage.color || 'var(--spc-view-info)'} 13%, var(--spc-view-surface))`,
                            color: `color-mix(in srgb, ${currentStage.color || 'var(--spc-view-info)'} 30%, var(--spc-view-text))`
                          }}
                        >
                          {currentStage.id} — {currentStage.name}
                        </span>
                        {currentStage.assigned_emp_name ? (
                          <div className="text-[0.71rem] text-[var(--spc-view-success)] mt-1 font-semibold">
                            👤 {currentStage.assigned_emp_name}
                          </div>
                        ) : (Array.isArray(currentStage.authorized_roles) && currentStage.authorized_roles.length > 0) ? (
                          <div className="text-[0.71rem] text-muted mt-1">
                            👥 {currentStage.authorized_roles.slice(0, 2).join(', ')}{currentStage.authorized_roles.length > 2 ? '...' : ''}
                          </div>
                        ) : (
                          <div className="text-[0.71rem] text-muted mt-1">
                            {currentStage.department || 'Open / Matrix'}
                          </div>
                        )}
                      </td>

                      {/* SLA TAT & Deadline */}
                      <td className="px-3 py-2">
                        <span
                          className="inline-block text-[0.72rem] font-extrabold px-2 py-0.5 rounded-md tabular-nums"
                          style={{
                            background: sla.bg,
                            color: `color-mix(in srgb, ${sla.color} 30%, var(--spc-view-text))`
                          }}
                        >
                          {sla.badge}
                        </span>
                        {sla.deadlineFormatted && (
                          <div className="text-[0.72rem] text-muted mt-1 tabular-nums">
                            Target: {sla.deadlineFormatted}
                          </div>
                        )}
                      </td>

                      {/* Logistics & Dispatch */}
                      <td className="px-3 py-2 text-[0.78rem]">
                        {order.transporter_name || order.lr_number ? (
                          <div>
                            <div className="font-bold text-ink">
                              🚛 {order.transporter_name || 'Transporter'}
                            </div>
                            <div className="text-muted mt-0.5 tabular-nums">
                              LR: <span className="text-[var(--spc-view-info)] font-semibold">{order.lr_number || '-'}</span>
                            </div>
                            {order.vehicle_number && (
                              <div className="text-muted tabular-nums">
                                Veh: {order.vehicle_number}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted italic">
                            Not dispatched yet
                          </span>
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-3 py-2 text-center">
                        {(() => {
                          if (currentStage.is_cancelled) {
                            return (
                              <span className="text-[0.76rem] text-[var(--spc-view-danger)] font-extrabold">
                                Cancelled
                              </span>
                            );
                          }

                          const currentAuth = checkCanUserExecuteStage({ stage: currentStage, userRole, userId, moduleAccess });
                          const nextAuth = nextStage
                            ? checkCanUserExecuteStage({ stage: nextStage, userRole, userId, moduleAccess })
                            : { allowed: false, reason: 'Completed' };
                          const canAdvance = currentAuth.allowed || nextAuth.allowed;

                          if (currentStage.id === 'S01') {
                            return (
                              <div className="flex flex-col gap-1.5 items-center">
                                <div className="flex gap-1.5">
                                  <button
                                    type="button"
                                    disabled={!currentAuth.allowed}
                                    onClick={() => currentAuth.allowed && handleOpenModify(order)}
                                    title={currentAuth.allowed ? 'Modify Line Items / Quantities / Rates' : `Locked: ${currentAuth.reason}`}
                                    className={`px-2 py-1 rounded-md border border-solid text-[0.72rem] font-bold inline-flex items-center gap-1 transition-opacity ${
                                      currentAuth.allowed
                                        ? 'bg-[var(--spc-view-info-bg)] border-[var(--spc-view-info-border)] text-[var(--spc-view-info)] cursor-pointer hover:opacity-85'
                                        : 'bg-canvas border-line text-muted cursor-not-allowed opacity-60'
                                    }`}
                                  >
                                    {!currentAuth.allowed ? <Lock size={11} /> : <Edit3 size={12} />}
                                    Modify
                                  </button>

                                  <button
                                    type="button"
                                    disabled={!currentAuth.allowed}
                                    onClick={() => currentAuth.allowed && handleOpenCancel(order)}
                                    title={currentAuth.allowed ? 'Cancel Sales Order' : `Locked: ${currentAuth.reason}`}
                                    className={`px-2 py-1 rounded-md border border-solid text-[0.72rem] font-bold inline-flex items-center gap-1 transition-opacity ${
                                      currentAuth.allowed
                                        ? 'bg-[var(--spc-view-danger-bg)] border-[var(--spc-view-danger-border)] text-[var(--spc-view-danger)] cursor-pointer hover:opacity-85'
                                        : 'bg-canvas border-line text-muted cursor-not-allowed opacity-60'
                                    }`}
                                  >
                                    {!currentAuth.allowed ? <Lock size={11} /> : <Ban size={12} />}
                                    Cancel
                                  </button>
                                </div>

                                {nextStage && (
                                  <button
                                    type="button"
                                    disabled={!canAdvance}
                                    onClick={() => canAdvance && handleOpenAdvance(order, nextStage)}
                                    title={canAdvance ? `Confirm & Advance to ${nextStage.name} (${nextStage.id})` : `Locked: ${nextAuth.reason || currentAuth.reason}`}
                                    className={`w-full px-2.5 py-1.5 border-0 rounded-md text-[0.75rem] font-bold inline-flex items-center justify-center gap-1 transition-opacity ${
                                      canAdvance
                                        ? 'bg-[var(--channel-action-fill)] text-white cursor-pointer hover:opacity-90'
                                        : 'bg-[var(--spc-view-raised)] text-[var(--spc-view-muted)] cursor-not-allowed'
                                    }`}
                                  >
                                    {!canAdvance && <Lock size={12} />}
                                    Confirm ➔ {nextStage.name} ({nextStage.id})
                                  </button>
                                )}
                              </div>
                            );
                          }

                          if (nextStage) {
                            return (
                              <button
                                type="button"
                                disabled={!canAdvance}
                                onClick={() => canAdvance && handleOpenAdvance(order, nextStage)}
                                title={canAdvance ? `Confirm & Move to ${nextStage.name} (${nextStage.id})` : `Locked: ${nextAuth.reason || currentAuth.reason}`}
                                className={`px-3 py-1.5 border-0 rounded-md text-[0.76rem] font-bold inline-flex items-center gap-1 transition-opacity ${
                                  canAdvance
                                    ? 'bg-[var(--channel-action-fill)] text-white cursor-pointer shadow-xs hover:opacity-90'
                                    : 'bg-[var(--spc-view-raised)] text-[var(--spc-view-muted)] cursor-not-allowed'
                                }`}
                              >
                                {!canAdvance && <Lock size={12} />}
                                <span>Confirm ➔ {nextStage.name} ({nextStage.id})</span>
                              </button>
                            );
                          }

                          if (currentStage.id === 'S13') {
                            return (
                              <span className="text-[0.78rem] text-[var(--spc-view-success)] font-extrabold">
                                ✓ Complete
                              </span>
                            );
                          }

                          return null;
                        })()}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
        </WorkspaceDataTable>

        {/* Standard Table Pagination Footer */}
        <StandardTablePagination
          style={{ '--accent-color': 'var(--channel-action-fill)' }}
          currentPage={currentPage}
          totalRecords={filteredOrders.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* S01 Order Revision Modal */}
      {modifyingOrder && (
        <OrderRevisionModal
          isOpen={!!modifyingOrder}
          order={modifyingOrder}
          onClose={() => setModifyingOrder(null)}
          onSuccess={handleModalSuccess}
          userName={userName}
          tenantId={tenantId}
        />
      )}

      {/* S01 Order Cancellation Modal */}
      {cancellingOrder && (
        <CancelOrderModal
          isOpen={!!cancellingOrder}
          order={cancellingOrder}
          onClose={() => setCancellingOrder(null)}
          onSuccess={handleModalSuccess}
          userName={userName}
          tenantId={tenantId}
        />
      )}

      {/* Stage Progression Action Modal (Dynamic Fields) */}
      {stageActionState.isOpen && stageActionState.order && stageActionState.targetStage && (
        <StageActionModal
          isOpen={stageActionState.isOpen}
          order={stageActionState.order}
          targetStage={stageActionState.targetStage}
          onClose={() => setStageActionState({ isOpen: false, order: null, targetStage: null })}
          onSuccess={handleModalSuccess}
          userName={userName}
          tenantId={tenantId}
          tatMode={pipelineConfig?.tat_mode || 'DYNAMIC'}
          allowPartialSplit={
            pipelineConfig?.allow_partial_split_lots !== false &&
            !stageActionState.order?.order_number?.endsWith('-B')
          }
          autoSkipBalanceOnFullAdvance={pipelineConfig?.auto_skip_balance_on_full_advance !== false}
        />
      )}

      {/* Order Stage History & SLA Audit Modal */}
      {historyOrder && (
        <OrderStageHistoryModal
          isOpen={!!historyOrder}
          order={historyOrder}
          onClose={() => setHistoryOrder(null)}
          masterStages={stages}
        />
      )}
    </div>
  );
}
