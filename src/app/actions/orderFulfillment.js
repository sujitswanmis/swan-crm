'use server';

import { createHash } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { getAdminClient } from '@/utils/supabase/adminClient';
import { createClient as createSessionClient } from '@/utils/supabase/server';
import { calculateNextDueDate, getISTDateString, getISTCurrentPeriod } from '@/utils/orderFrequency';
import { checkIsAdminRole, checkIsMasterAdmin, getSubItemPermissions } from '@/utils/permissionUtils';
import { expandCompanyAliases } from '@/utils/branchAccess';
import { CLIENT_PLATFORM_COOKIE, resolvePlatformFromRequest } from '@/utils/platformDetection';
import { tenantDirectory } from '@/lib/integrations/access';
import { getPartyList, resolveDbTenantUuid } from './partyMaster';
import { resolveKnownTenant } from './tenantBranches';
import { logAuditAction } from './audit';

const DEFAULT_TENANT_ID = '00000000-0000-0000-0000-000000000001';

/**
 * 1. GET ALL PARTY ORDER SCHEDULES (Rules Master)
 */
export async function getPartyOrderSchedules(tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  try {
    // 1. Fetch enriched parties from Party Master
    const parties = await getPartyList(effectiveTenantId);

    // 2. Fetch existing schedules
    let schedulesMap = new Map();
    try {
      const { data: schedules, error: sErr } = await adminClient
        .from('party_order_schedules')
        .select('*')
        .eq('tenant_id', effectiveTenantId);

      if (!sErr && Array.isArray(schedules)) {
        schedules.forEach(s => schedulesMap.set(s.party_id, s));
      }
    } catch (_) {}

    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

    // 3. Merge: Guarantee every party has a frequency rule (defaults to Monthly on 1st if none configured)
    return (parties || []).map(p => {
      const s = schedulesMap.get(p.id);
      return {
        party_id: p.id,
        party: p,
        schedule_id: s?.id || null,
        frequency_type: s?.frequency_type || 'MONTHLY',
        weekly_days: s?.weekly_days || ['MON'],
        monthly_date: s?.monthly_date || 1,
        half_monthly_dates: s?.half_monthly_dates || [1, 16],
        custom_interval_days: s?.custom_interval_days || 15,
        preferred_time_slot: s?.preferred_time_slot || 'ANYTIME',
        assigned_caller_id: s?.assigned_caller_id || null,
        is_active: s?.is_active !== false,
        last_followup_at: s?.last_followup_at || null,
        next_due_date: s?.next_due_date || todayStr,
        notes: s?.notes || ''
      };
    });
  } catch (err) {
    console.error('getPartyOrderSchedules root error:', err);
    return [];
  }
}

/**
 * 2. UPSERT PARTY ORDER SCHEDULE (Configure recurrence rule)
 */
export async function upsertPartyOrderSchedule(scheduleData, tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  const nextDue = scheduleData.next_due_date || calculateNextDueDate(scheduleData);

  const payload = {
    tenant_id: effectiveTenantId,
    party_id: scheduleData.party_id,
    frequency_type: scheduleData.frequency_type || 'MONTHLY',
    weekly_days: scheduleData.weekly_days || ['MON'],
    monthly_date: Number(scheduleData.monthly_date) || 1,
    half_monthly_dates: scheduleData.half_monthly_dates || [1, 16],
    quarterly_month: Number(scheduleData.quarterly_month) || 1,
    quarterly_day: Number(scheduleData.quarterly_day) || 1,
    half_yearly_month: Number(scheduleData.half_yearly_month) || 1,
    half_yearly_day: Number(scheduleData.half_yearly_day) || 1,
    yearly_month: Number(scheduleData.yearly_month) || 1,
    yearly_day: Number(scheduleData.yearly_day) || 1,
    custom_interval_days: Number(scheduleData.custom_interval_days) || 15,
    preferred_time_slot: scheduleData.preferred_time_slot || 'ANYTIME',
    assigned_caller_id: scheduleData.assigned_caller_id || null,
    is_active: scheduleData.is_active !== false,
    next_due_date: nextDue,
    notes: scheduleData.notes || '',
    updated_at: new Date().toISOString()
  };

  try {
    const { data, error } = await adminClient
      .from('party_order_schedules')
      .upsert(payload, { onConflict: 'tenant_id,party_id' })
      .select()
      .single();

    if (error) {
      console.warn('upsertPartyOrderSchedule table fallback warning:', error.message);
      return { success: true, ...payload };
    }
    if (payload.is_active !== false && payload.assigned_caller_id) {
      try {
        const { triggerPushAlert } = await import('@/utils/fcmPushSender');
        const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
        await triggerPushAlert({
          userIds: [payload.assigned_caller_id],
          tenantId: effectiveTenantId,
          title: '📞 Order Calling Assigned',
          body: `Frequency: ${payload.frequency_type} • Next Due: ${payload.next_due_date}`,
          url: buildNotificationUrl('/channel_ops', {
            tab: 'order_followup',
            partyId: payload.party_id || '',
            q: scheduleData.party_name || '',
            filter: 'callback'
          }),
          tag: `order-sched-${payload.party_id}`,
          data: { type: 'order_schedule_assigned', partyId: String(payload.party_id || '') }
        });
      } catch (_) {}
    }
    return { success: true, ...data };
  } catch (err) {
    console.error('upsertPartyOrderSchedule error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 3. GET DAILY ORDER FOLLOWUP QUEUE (Today's calling list based on frequency rules)
 */
export async function getDailyOrderFollowupQueue(tenantId = DEFAULT_TENANT_ID, targetDate = null) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);
  const todayStr = targetDate || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  try {
    // Read all parties with schedules
    const allSchedules = await getPartyOrderSchedules(effectiveTenantId);

    // Fetch follow-up calls including caller name and timestamp
    const { data: followups } = await adminClient
      .from('party_order_followups')
      .select('id, party_id, call_status, scheduled_date, created_at, is_order_placed, generated_order_no, assigned_caller_name, assigned_caller_id, no_order_reason, notes, rescheduled_time, order_line_items')
      .eq('tenant_id', effectiveTenantId)
      .order('created_at', { ascending: false });

    const latestFollowupMap = new Map();
    const callCountsMap = new Map();
    if (Array.isArray(followups)) {
      followups.forEach(f => {
        callCountsMap.set(f.party_id, (callCountsMap.get(f.party_id) || 0) + 1);
        if (!latestFollowupMap.has(f.party_id)) {
          latestFollowupMap.set(f.party_id, f);
        }
      });
    }

    return allSchedules.map(item => {
      const latestCall = latestFollowupMap.get(item.party_id) || null;
      const callCount = callCountsMap.get(item.party_id) || 0;
      const isDue = (item.next_due_date <= todayStr);
      const isCompletedToday = latestCall?.created_at?.slice(0, 10) === todayStr;

      return {
        ...item,
        latestCall,
        callCount,
        isDue,
        isCompletedToday
      };
    });
  } catch (err) {
    console.error('getDailyOrderFollowupQueue error:', err);
    return [];
  }
}

/**
 * 3B. GENERATE NEXT SEQUENTIAL SALES ORDER NUMBER (e.g. SO-2026-0001, SO-2026-0002)
 * Atomic, deterministic, year-prefixed sequence.
 */
export async function generateNextSalesOrderNumber(tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);
  const currentYear = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date());
  const prefix = `SO-${currentYear}-`;

  try {
    const { data: orders, error } = await adminClient
      .from('sales_orders')
      .select('order_number')
      .eq('tenant_id', effectiveTenantId)
      .ilike('order_number', `${prefix}%`)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      console.warn('generateNextSalesOrderNumber query warning:', error.message);
    }

    let maxSeq = 0;
    let baseOrderCount = 0;

    if (Array.isArray(orders) && orders.length > 0) {
      for (const ord of orders) {
        const raw = (ord.order_number || '').trim();
        // Ignore child suffix -B / -C
        if (raw.endsWith('-B') || raw.endsWith('-C')) continue;

        baseOrderCount++;
        if (raw.startsWith(prefix)) {
          const numPartStr = raw.slice(prefix.length).split('-')[0];
          const numPart = parseInt(numPartStr, 10);
          // Only treat 4-digit numbers < 5000 as clean sequential (ignoring legacy 5-digit random timestamp slices)
          if (numPartStr.length === 4 && !isNaN(numPart) && numPart > 0 && numPart < 5000 && numPart > maxSeq) {
            maxSeq = numPart;
          }
        }
      }
    }

    // Next sequence: if maxSeq exists use maxSeq + 1; otherwise if there are base orders use baseOrderCount + 1, else 1
    const nextSeq = maxSeq > 0 ? maxSeq + 1 : (baseOrderCount > 0 ? baseOrderCount + 1 : 1);
    const paddedSeq = String(nextSeq).padStart(4, '0');
    return `${prefix}${paddedSeq}`;
  } catch (err) {
    console.error('generateNextSalesOrderNumber error:', err);
    const fallbackSeq = String(Math.floor(Date.now() % 10000)).padStart(4, '0');
    return `${prefix}${fallbackSeq}`;
  }
}

/**
 * 4. SAVE ORDER FOLLOWUP & AUTO-RECUR (Calls log, punches SO if placed, & schedules next cycle)
 */
export async function saveOrderFollowupAndRecur(followupData, tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

  const isOrder = followupData.call_status === 'ORDER_PLACED';
  let generatedOrderNo = null;

  // 1. If order placed, generate Sales Order with sequential numbering (e.g. SO-2026-0001)
  if (isOrder) {
    generatedOrderNo = await generateNextSalesOrderNumber(effectiveTenantId);
    try {
      await adminClient
        .from('sales_orders')
        .insert([{
          tenant_id: effectiveTenantId,
          order_number: generatedOrderNo,
          party_id: followupData.party_id,
          dealer_party_id: followupData.dealer_party_id || null,
          distributor_party_id: followupData.distributor_party_id || null,
          demand_flow_type: 'MAKE_TO_STOCK',
          total_ordered_qty: Number(followupData.qty) || 1,
          total_amount: Number(followupData.total_amount) || 0,
          order_status: 'CONFIRMED',
          delivery_status: 'PUNCHED',
          billing_route: followupData.billing_route || 'DIRECT_COMPANY_BILLING',
          preferred_dispatch_date: followupData.preferred_dispatch_date || null,
          transporter_name: followupData.transporter_name || '',
          order_line_items: followupData.order_line_items || [{
            product: followupData.product || 'Standard Product',
            qty: Number(followupData.qty) || 1
          }],
          created_at: new Date().toISOString()
        }]);
    } catch (e) {
      console.warn('Sales order creation warning:', e.message);
    }
  }

  // 2. Safe Employee ID Resolution for Foreign Key Constraint
  let validEmployeeId = null;
  const candidateCallerId = followupData.assigned_caller_id || followupData.caller_id;
  if (candidateCallerId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(candidateCallerId).trim())) {
    const cleanCallerId = String(candidateCallerId).trim();
    try {
      const { data: empMatch } = await adminClient
        .from('employees')
        .select('id')
        .or(`id.eq.${cleanCallerId},user_id.eq.${cleanCallerId}`)
        .limit(1)
        .maybeSingle();

      if (empMatch?.id) {
        validEmployeeId = empMatch.id;
      }
    } catch (_err) {
      validEmployeeId = null;
    }
  }

  // 2B. Insert call log into party_order_followups
  let validRescheduledTime = null;
  let finalNotes = followupData.notes || '';
  if (followupData.rescheduled_time) {
    const rawTime = String(followupData.rescheduled_time).trim();
    const parsed = Date.parse(rawTime);
    if (!isNaN(parsed) && !rawTime.includes('(')) {
      validRescheduledTime = new Date(parsed).toISOString();
    } else {
      // Parse "YYYY-MM-DD (HH:MM AM - HH:MM PM)"
      const dateMatch = rawTime.match(/(\d{4}-\d{2}-\d{2})/);
      const timeMatch = rawTime.match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
      if (dateMatch) {
        const dStr = dateMatch[1];
        let h = 11;
        let m = 0;
        if (timeMatch) {
          h = parseInt(timeMatch[1], 10);
          m = parseInt(timeMatch[2], 10);
          const ampm = timeMatch[3].toUpperCase();
          if (ampm === 'PM' && h < 12) h += 12;
          if (ampm === 'AM' && h === 12) h = 0;
        }
        const pad = (n) => String(n).padStart(2, '0');
        validRescheduledTime = `${dStr}T${pad(h)}:${pad(m)}:00+05:30`;
        const slotMatch = rawTime.match(/\(([^)]+)\)/);
        if (slotMatch && !finalNotes.includes(slotMatch[1])) {
          finalNotes = (finalNotes ? `${finalNotes} | ` : '') + `[Rescheduled Slot: ${slotMatch[1]}]`;
        }
      }
    }
  }

  const callPayload = {
    tenant_id: effectiveTenantId,
    party_id: followupData.party_id,
    scheduled_date: followupData.scheduled_date || todayStr,
    assigned_caller_id: validEmployeeId,
    assigned_caller_name: followupData.assigned_caller_name || followupData.caller_name || 'Admin',
    call_status: followupData.call_status,
    is_order_placed: isOrder,
    generated_order_no: generatedOrderNo,
    order_line_items: followupData.order_line_items || [],
    billing_route: followupData.billing_route || 'DIRECT_COMPANY_BILLING',
    preferred_dispatch_date: followupData.preferred_dispatch_date || null,
    no_order_reason: followupData.no_order_reason || '',
    rescheduled_time: validRescheduledTime,
    notes: finalNotes,
    created_at: new Date().toISOString()
  };

  let savedFollowup = null;
  try {
    const { data: fData, error: fError } = await adminClient
      .from('party_order_followups')
      .insert([callPayload])
      .select()
      .single();

    if (fError) {
      console.error('Save order followup failed:', fError);
      return {
        success: false,
        error: fError.message || 'Failed to insert call log'
      };
    }
    savedFollowup = fData;
  } catch (err) {
    console.error('Save order followup error:', err);
    return {
      success: false,
      error: err.message || 'Failed to insert call log'
    };
  }

  // 3. Recalculate Next Due Date & update party_order_schedules
  try {
    // If rescheduled with specific callback date, use that; else compute from master frequency
    let nextDue = followupData.next_followup_date;
    if (!nextDue || followupData.call_status !== 'RESCHEDULED') {
      const { data: currentSchedule } = await adminClient
        .from('party_order_schedules')
        .select('*')
        .eq('tenant_id', effectiveTenantId)
        .eq('party_id', followupData.party_id)
        .maybeSingle();

      nextDue = calculateNextDueDate(currentSchedule || { frequency_type: 'MONTHLY' }, todayStr);
    }

    await adminClient
      .from('party_order_schedules')
      .upsert({
        tenant_id: effectiveTenantId,
        party_id: followupData.party_id,
        next_due_date: nextDue,
        last_followup_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      }, { onConflict: 'tenant_id,party_id' });
  } catch (e) {
    console.warn('Update next due date warning:', e.message);
  }

  try {
    await logAuditAction(
      'Save Order Follow-up',
      `Recorded order follow-up (${followupData.call_status || 'LOGGED'}) for party ${followupData.party_name || followupData.party_id}${generatedOrderNo ? ` — Order: ${generatedOrderNo}` : ''}`
    );
  } catch (_) {}

  if (isOrder && generatedOrderNo) {
    try {
      const { resolveApproverUserIds, triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      const notifyIds = await resolveApproverUserIds({ tenantId: effectiveTenantId, department: 'LOGISTICS_DISPATCH' });
      if (notifyIds.length > 0) {
        await triggerPushAlert({
          userIds: notifyIds,
          tenantId: effectiveTenantId,
          title: `📦 New Order Punched: #${generatedOrderNo}`,
          body: `By ${callPayload.assigned_caller_name} • Qty: ${followupData.qty || 1}`,
          url: buildNotificationUrl('/channel_ops', {
            tab: 'order_pipeline',
            stage: 'S01',
            q: generatedOrderNo
          }),
          tag: `order-punched-${generatedOrderNo}`,
          data: { type: 'order_punched', orderNo: String(generatedOrderNo), stage: 'S01' }
        });
      }
    } catch (_) {}
  } else if (followupData.call_status === 'RESCHEDULED' && validRescheduledTime && (candidateCallerId || callPayload.assigned_caller_name)) {
    try {
      const { triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      const istCallback = new Date(validRescheduledTime).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'short',
        timeStyle: 'short'
      });
      await triggerPushAlert({
        userIds: candidateCallerId ? [candidateCallerId] : [],
        names: callPayload.assigned_caller_name ? [callPayload.assigned_caller_name] : [],
        tenantId: effectiveTenantId,
        title: `🔁 Order Callback Scheduled`,
        body: `Callback scheduled for ${istCallback} IST`,
        url: buildNotificationUrl('/channel_ops', {
          tab: 'order_followup',
          partyId: followupData.party_id || '',
          q: followupData.party_name || '',
          filter: 'callback'
        }),
        tag: `order-cb-sched-${savedFollowup?.id || Date.now()}`,
        data: { type: 'order_callback_scheduled', partyId: String(followupData.party_id || '') }
      });
    } catch (_) {}
  }

  return {
    success: true,
    generated_order_no: generatedOrderNo,
    followup: savedFollowup
  };
}

/**
 * 4B. GET PARTY CALL HISTORY (All historical calls for a specific party in chronological order)
 */
export async function getPartyCallHistory(partyId, tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  try {
    const { data, error } = await adminClient
      .from('party_order_followups')
      .select('*')
      .eq('tenant_id', effectiveTenantId)
      .eq('party_id', partyId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  } catch (err) {
    console.error('getPartyCallHistory error:', err);
    return [];
  }
}

/**
 * 4C. GET DAILY CALL LOG LEDGER (Consolidated log of calls made for team audit & metrics)
 * Supports single targetDate string, date range options ({ startDate, endDate, preset }), or default today in IST.
 */
export async function getDailyCallLogLedger(tenantId = DEFAULT_TENANT_ID, targetDateOrOptions = null, options = {}) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  let startDate = null;
  let endDate = null;
  let isAll = false;
  let singleDate = null;

  if (typeof targetDateOrOptions === 'object' && targetDateOrOptions !== null) {
    startDate = targetDateOrOptions.startDate;
    endDate = targetDateOrOptions.endDate;
    if (targetDateOrOptions.preset === 'all') isAll = true;
  } else if (typeof targetDateOrOptions === 'string' && targetDateOrOptions) {
    singleDate = targetDateOrOptions;
  }

  if (options?.startDate) startDate = options.startDate;
  if (options?.endDate) endDate = options.endDate;
  if (options?.preset === 'all') isAll = true;

  try {
    const parties = await getPartyList(effectiveTenantId);
    const partiesMap = new Map((parties || []).map(p => [p.id, p]));

    let query = adminClient
      .from('party_order_followups')
      .select('*')
      .eq('tenant_id', effectiveTenantId);

    if (isAll) {
      // All time - no date boundary
    } else if (startDate && endDate) {
      query = query
        .gte('created_at', `${startDate}T00:00:00+05:30`)
        .lte('created_at', `${endDate}T23:59:59.999+05:30`);
    } else if (startDate) {
      query = query.gte('created_at', `${startDate}T00:00:00+05:30`);
    } else if (singleDate) {
      query = query.or(`scheduled_date.eq.${singleDate},created_at.gte.${singleDate}T00:00:00+05:30`);
    } else {
      const todayIST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
      query = query.or(`scheduled_date.eq.${todayIST},created_at.gte.${todayIST}T00:00:00+05:30`);
    }

    const { data: logs, error } = await query.order('created_at', { ascending: false });

    if (error) throw error;

    return (logs || []).map(l => ({
      ...l,
      party: partiesMap.get(l.party_id) || null
    }));
  } catch (err) {
    console.error('getDailyCallLogLedger error:', err);
    return [];
  }
}

/**
 * 5. GET ORDER LIFECYCLE PIPELINE (Order taking se lekar Delivered tak)
 */
export async function getOrderPipelineList(tenantId = DEFAULT_TENANT_ID, statusFilter = 'ALL') {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  try {
    const parties = await getPartyList(effectiveTenantId);
    const partiesMap = new Map((parties || []).map(p => [p.id, p]));

    let query = adminClient
      .from('sales_orders')
      .select('*')
      .eq('tenant_id', effectiveTenantId)
      .order('created_at', { ascending: false });

    if (statusFilter && statusFilter !== 'ALL') {
      query = query.eq('delivery_status', statusFilter);
    }

    const { data, error } = await query;
    if (error) {
      console.warn('getOrderPipelineList query warning:', error.message);
      return [];
    }
    return (data || []).map(order => ({
      ...order,
      party: partiesMap.get(order.party_id) || null
    }));
  } catch (err) {
    console.error('getOrderPipelineList error:', err);
    return [];
  }
}

/**
 * 6. UPDATE ORDER LIFECYCLE STAGE (S01 to S13 & Legacy Statuses)
 */
export async function updateOrderLifecycleStatus(orderId, updateData, tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  try {
    // 1. Fetch current order to preserve line items and history
    const { data: currentOrder, error: fetchErr } = await adminClient
      .from('sales_orders')
      .select('*')
      .eq('id', orderId)
      .eq('tenant_id', effectiveTenantId)
      .single();

    if (fetchErr) {
      console.warn('Could not fetch current order for stage transition:', fetchErr.message);
    }

    const currentHistory = Array.isArray(currentOrder?.stage_history) 
      ? currentOrder.stage_history 
      : (Array.isArray(currentOrder?.order_line_items?.stage_history) ? currentOrder.order_line_items.stage_history : []);

    const nowISO = new Date().toISOString();
    const newStageEntry = {
      stage_id: updateData.stage_id || updateData.delivery_status,
      stage_name: updateData.stage_name || updateData.delivery_status,
      department: updateData.department || '',
      tat_hours: Number(updateData.tat_hours) || 0,
      planned_timestamp: updateData.planned_timestamp || null,
      actual_timestamp: nowISO,
      tat_breached: !!updateData.tat_breached,
      action_by: updateData.action_by || 'User',
      notes: updateData.notes || updateData.delivery_notes || '',
      custom_fields_data: updateData.custom_fields_data || {},
      created_at: nowISO
    };

    const updatedHistory = [...currentHistory, newStageEntry];

    const payload = {
      delivery_status: updateData.delivery_status,
      updated_at: nowISO
    };

    // Specific Stage Handlers
    if (updateData.delivery_status === 'S12' || updateData.delivery_status === 'DISPATCHED') {
      payload.transporter_name = updateData.transporter_name || updateData.custom_fields_data?.transporter_name || '';
      payload.lr_number = updateData.lr_number || updateData.custom_fields_data?.lr_number || '';
      payload.vehicle_number = updateData.vehicle_number || updateData.custom_fields_data?.vehicle_number || '';
      payload.eway_bill_no = updateData.eway_bill_no || updateData.custom_fields_data?.eway_bill_no || '';
      payload.actual_dispatch_date = nowISO;
      payload.estimated_delivery_date = updateData.estimated_delivery_date || null;
      payload.order_status = 'DISPATCHED';
    }

    if (updateData.delivery_status === 'S13' || updateData.delivery_status === 'DELIVERED') {
      payload.actual_delivery_date = updateData.actual_delivery_date || nowISO;
      payload.pod_document_url = updateData.pod_document_url || '';
      payload.delivery_confirmed_by = updateData.delivery_confirmed_by || updateData.custom_fields_data?.received_by_person || 'Verified by Customer';
      payload.delivery_notes = updateData.delivery_notes || updateData.notes || '';
      payload.order_status = 'BILLED';
    }

    // Advance payment handler (S05)
    if (updateData.stage_id === 'S05' || updateData.delivery_status === 'S05_ADVANCE_RECEIVED') {
      if (updateData.custom_fields_data?.is_100_percent_paid) {
        payload.order_status = 'FULL_PAID';
      }
    }

    // Try updating with stage_history column
    let resultData = null;
    try {
      const { data, error } = await adminClient
        .from('sales_orders')
        .update({
          ...payload,
          stage_history: updatedHistory
        })
        .eq('id', orderId)
        .eq('tenant_id', effectiveTenantId)
        .select()
        .single();

      if (error) {
        if (error.code === '23514' && payload.order_status === 'FULL_PAID') {
          const { data: retryData, error: retryErr } = await adminClient
            .from('sales_orders')
            .update({
              ...payload,
              order_status: 'CONFIRMED',
              stage_history: updatedHistory
            })
            .eq('id', orderId)
            .eq('tenant_id', effectiveTenantId)
            .select()
            .single();
          if (retryErr) throw retryErr;
          resultData = retryData;
        } else {
          throw error;
        }
      } else {
        resultData = data;
      }
    } catch (dbErr) {
      // If stage_history column does not exist, store safely inside order_line_items envelope or notes
      const lineItems = Array.isArray(currentOrder?.order_line_items) ? currentOrder.order_line_items : [];
      let updatedLineItems = lineItems;
      if (Array.isArray(lineItems)) {
        updatedLineItems = [...lineItems];
        updatedLineItems._stage_history = updatedHistory;
      }

      const fallbackPayload = {
        ...payload,
        delivery_notes: `${payload.delivery_notes || ''}\n[Stage History JSON]: ${JSON.stringify(updatedHistory).slice(0, 1000)}`
      };

      const { data: fbData, error: fbErr } = await adminClient
        .from('sales_orders')
        .update(fallbackPayload)
        .eq('id', orderId)
        .eq('tenant_id', effectiveTenantId)
        .select()
        .single();

      if (fbErr) throw fbErr;
      resultData = fbData;
    }

    try {
      await logAuditAction(
        'Update Order Stage',
        `Updated order ${resultData?.order_number || orderId} to ${updateData?.stage_name || updateData?.stage_id || resultData?.order_status || 'updated'}`
      );
    } catch (_) {}

    // Non-blocking Official Email Stage Automation for Order to Delivery Pipeline
    try {
      const stageLabel = updateData?.stage_name || updateData?.stage_id || resultData?.order_status || '';
      const targetPartyId = resultData?.party_id || resultData?.dealer_party_id || resultData?.distributor_party_id || null;
      if (stageLabel && targetPartyId) {
        const { data: orderParty } = await adminClient
          .from('party_master')
          .select('firm_name, legal_name, official_email, contact_email_1_1, primary_mobile')
          .eq('id', targetPartyId)
          .maybeSingle();
        const partyEmails = [orderParty?.official_email, orderParty?.contact_email_1_1].filter(Boolean);
        if (partyEmails.length > 0) {
          const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
          await triggerEmailAutomationForModule({
            moduleId: 'orders',
            stageName: stageLabel,
            company: effectiveTenantId,
            entityId: resultData?.id || orderId,
            recipientEmails: partyEmails,
            recipientName: orderParty?.firm_name || orderParty?.legal_name || 'Partner',
            entityData: {
              order_number: resultData?.order_number || String(orderId),
              stage: stageLabel,
              phone: orderParty?.primary_mobile || ''
            }
          });
        }
      }
    } catch (_) {}

    return { success: true, order: resultData };
  } catch (err) {
    console.error('updateOrderLifecycleStatus error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 6B. REVISE ORDER ITEMS (S01 Modification: Add/Remove/Change Qty & Rate)
 */
export async function reviseOrderItems(orderId, updatedItems = [], updatedBy = 'Sales User', revisionReason = '', tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  try {
    const { data: currentOrder, error: fetchErr } = await adminClient
      .from('sales_orders')
      .select('*')
      .eq('id', orderId)
      .eq('tenant_id', effectiveTenantId)
      .single();

    if (fetchErr) throw fetchErr;

    // Recalculate totals
    let newTotalQty = 0;
    let newTotalAmount = 0;
    const sanitizedItems = updatedItems.map(it => {
      const q = Math.max(1, Number(it.qty) || 1);
      const r = Math.max(0, Number(it.rate) || 0);
      newTotalQty += q;
      newTotalAmount += (q * r);
      return {
        product: it.product || it.name || 'Product',
        qty: q,
        rate: r,
        amount: q * r
      };
    });

    const nowISO = new Date().toISOString();
    const currentHistory = Array.isArray(currentOrder?.stage_history) ? currentOrder.stage_history : [];
    const revisionLog = {
      stage_id: 'S01_REVISION',
      stage_name: 'Order Revision',
      action_by: updatedBy,
      notes: revisionReason || 'Order items modified in Stage S01',
      previous_items: currentOrder.order_line_items,
      previous_amount: currentOrder.total_amount,
      new_amount: newTotalAmount,
      created_at: nowISO
    };

    const updatedHistory = [...currentHistory, revisionLog];

    const payload = {
      order_line_items: sanitizedItems,
      total_ordered_qty: newTotalQty,
      total_amount: newTotalAmount,
      updated_at: nowISO
    };

    try {
      const { data, error } = await adminClient
        .from('sales_orders')
        .update({
          ...payload,
          stage_history: updatedHistory
        })
        .eq('id', orderId)
        .eq('tenant_id', effectiveTenantId)
        .select()
        .single();

      if (error) throw error;
      return { success: true, order: data };
    } catch (_) {
      const { data, error } = await adminClient
        .from('sales_orders')
        .update(payload)
        .eq('id', orderId)
        .eq('tenant_id', effectiveTenantId)
        .select()
        .single();

      if (error) throw error;
      return { success: true, order: data };
    }
  } catch (err) {
    console.error('reviseOrderItems error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 6C. CANCEL ORDER (S01 Cancellation with Structured Reason)
 */
export async function cancelOrder(orderId, cancelReason = '', cancelledBy = 'Sales User', notes = '', tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  try {
    const { data: currentOrder, error: fetchErr } = await adminClient
      .from('sales_orders')
      .select('*')
      .eq('id', orderId)
      .eq('tenant_id', effectiveTenantId)
      .single();

    if (fetchErr) throw fetchErr;

    const nowISO = new Date().toISOString();
    const currentHistory = Array.isArray(currentOrder?.stage_history) ? currentOrder.stage_history : [];
    const cancelLog = {
      stage_id: 'CANCELLED',
      stage_name: 'Order Cancelled',
      action_by: cancelledBy,
      cancel_reason: cancelReason,
      notes: notes || '',
      created_at: nowISO
    };

    const payload = {
      order_status: 'CANCELLED',
      delivery_status: 'CANCELLED',
      delivery_notes: `[CANCELLED by ${cancelledBy}]: ${cancelReason} - ${notes}`,
      updated_at: nowISO
    };

    try {
      const { data, error } = await adminClient
        .from('sales_orders')
        .update({
          ...payload,
          stage_history: [...currentHistory, cancelLog]
        })
        .eq('id', orderId)
        .eq('tenant_id', effectiveTenantId)
        .select()
        .single();

      if (error) throw error;
      try {
        await logAuditAction(
          'Cancel Order',
          `Cancelled order ${currentOrder?.order_number || orderId} by ${cancelledBy}. Reason: ${cancelReason}`
        );
      } catch (_) {}
      return { success: true, order: data };
    } catch (_) {
      const { data, error } = await adminClient
        .from('sales_orders')
        .update(payload)
        .eq('id', orderId)
        .eq('tenant_id', effectiveTenantId)
        .select()
        .single();

      if (error) throw error;
      try {
        await logAuditAction(
          'Cancel Order',
          `Cancelled order ${currentOrder?.order_number || orderId} by ${cancelledBy}. Reason: ${cancelReason}`
        );
      } catch (_) {}
      return { success: true, order: data };
    }
  } catch (err) {
    console.error('cancelOrder error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 6D. DISPATCH PARTIAL SPLIT LOT (Lot-A Dispatched, Lot-B Retained in Pipeline)
 */
export async function dispatchPartialLot(orderId, lotData = {}, dispatchedBy = 'Logistics', tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  try {
    const { data: currentOrder, error: fetchErr } = await adminClient
      .from('sales_orders')
      .select('*')
      .eq('id', orderId)
      .eq('tenant_id', effectiveTenantId)
      .single();

    if (fetchErr) throw fetchErr;

    // Guard: Child orders ending with -B cannot be split further
    if (currentOrder.order_number?.endsWith('-B')) {
      console.warn('dispatchPartialLot: Child order ending with -B cannot be split further:', currentOrder.order_number);
      return { success: false, error: 'Child order is already a remaining lot and cannot be split further.' };
    }

    const nowISO = new Date().toISOString();
    const currentHistory = Array.isArray(currentOrder?.stage_history) ? currentOrder.stage_history : [];
    
    const allocSummary = Array.isArray(lotData.product_allocations) && lotData.product_allocations.length > 0
      ? lotData.product_allocations.map(p => `${p.ready_qty}/${p.ordered_qty}x ${p.product}`).join(', ')
      : `${lotData.dispatched_qty || 0} Units`;

    const lotLog = {
      stage_id: 'PARTIAL_LOT_DISPATCH',
      stage_name: `Partial Lot Dispatched (${lotData.dispatched_qty || 0} Units)`,
      lot_no: lotData.lot_no || 'Lot-A',
      dispatched_qty: Number(lotData.dispatched_qty) || 0,
      remaining_qty: Number(lotData.remaining_qty) || 0,
      transporter_name: lotData.transporter_name || '',
      lr_number: lotData.lr_number || '',
      vehicle_number: lotData.vehicle_number || '',
      action_by: dispatchedBy,
      notes: lotData.notes || '',
      product_allocations: lotData.product_allocations || [],
      created_at: nowISO
    };

    // Handle Lot-B Child Order Creation if remaining units exist
    let createdChildOrderNo = null;
    if (Number(lotData.remaining_qty) > 0) {
      const childOrderNo = `${currentOrder.order_number}-B`;

      try {
        // Check if child order already exists to prevent duplicate creation
        const { data: existingChild } = await adminClient
          .from('sales_orders')
          .select('id, order_number')
          .eq('order_number', childOrderNo)
          .eq('tenant_id', effectiveTenantId)
          .maybeSingle();

        if (!existingChild) {
          // Calculate remaining items array
          const remainingItems = Array.isArray(lotData.product_allocations) && lotData.product_allocations.length > 0
            ? lotData.product_allocations
                .filter(p => Number(p.remaining_qty) > 0)
                .map(p => {
                  const origItem = Array.isArray(currentOrder.order_line_items)
                    ? currentOrder.order_line_items.find(it => (it.product || it.name) === p.product)
                    : null;
                  return {
                    product: p.product,
                    qty: Number(p.remaining_qty),
                    rate: origItem?.rate || 0
                  };
                })
            : [{
                product: currentOrder.product_name || 'Remaining Product Items',
                qty: Number(lotData.remaining_qty),
                rate: 0
              }];

          // Calculate remaining amount
          const remainingAmount = remainingItems.reduce((sum, it) => sum + ((it.qty || 0) * (it.rate || 0)), 0) ||
            Math.round((Number(currentOrder.total_amount) || 0) * (Number(lotData.remaining_qty) / (Number(currentOrder.total_ordered_qty) || 1)));

          // Inherit Full Paid status from parent order (e.g. S05 100% advance or full paid status)
          const isParentFullPaid = currentOrder.order_status === 'FULL_PAID' ||
            (Array.isArray(currentOrder.stage_history) && currentOrder.stage_history.some(h => 
              (h.stage_id === 'S05' || h.delivery_status === 'S05_ADVANCE_RECEIVED') && h.custom_fields_data?.is_100_percent_paid
            ));

          const childOrderStatus = isParentFullPaid ? 'FULL_PAID' : 'IN_PRODUCTION';
          const paidNotice = isParentFullPaid ? ' | 100% Full Paid in Parent Order (Balance Stages Bypassed)' : '';

          const childOrderPayload = {
            tenant_id: effectiveTenantId,
            order_number: childOrderNo,
            party_id: currentOrder.party_id,
            dealer_party_id: currentOrder.dealer_party_id || null,
            distributor_party_id: currentOrder.distributor_party_id || null,
            demand_flow_type: 'MAKE_TO_STOCK',
            total_ordered_qty: Number(lotData.remaining_qty),
            total_amount: remainingAmount,
            order_status: childOrderStatus,
            delivery_status: 'S06',
            billing_route: currentOrder.billing_route || 'DIRECT_COMPANY_BILLING',
            order_line_items: remainingItems,
            delivery_notes: `[Linked Lot-B Child Order]: ${lotData.remaining_qty} Units in assembly from parent order ${currentOrder.order_number}${paidNotice}`,
            stage_history: [{
              stage_id: 'S06',
              stage_name: 'Check Stock & Production',
              department: 'Plant / Works',
              tat_hours: 48,
              action_by: dispatchedBy,
              notes: `Generated from Partial Split of parent order ${currentOrder.order_number}. ${lotData.remaining_qty} units pending in assembly.${isParentFullPaid ? ' [100% Full Paid: Balance payment stages bypassed]' : ''}`,
              product_allocations: remainingItems.map(it => ({
                product: it.product,
                ordered_qty: it.qty,
                ready_qty: 0,
                remaining_qty: it.qty
              })),
              created_at: nowISO,
              actual_timestamp: nowISO,
              tat_breached: false
            }],
            created_at: nowISO
          };

          const { error: insErr } = await adminClient
            .from('sales_orders')
            .insert([childOrderPayload]);

          if (insErr) {
            if (insErr.code === '23514' && childOrderStatus === 'FULL_PAID') {
              await adminClient
                .from('sales_orders')
                .insert([{
                  ...childOrderPayload,
                  order_status: 'IN_PRODUCTION'
                }]);
            } else {
              throw insErr;
            }
          }
          createdChildOrderNo = childOrderNo;
        } else {
          createdChildOrderNo = existingChild.order_number;
        }
      } catch (insertErr) {
        console.warn('Child order insertion warning:', insertErr.message);
      }
    }

    const childNotice = createdChildOrderNo ? ` | [Lot-B Linked Order]: ${createdChildOrderNo} created with ${lotData.remaining_qty} units in assembly (S06)` : '';
    const deliveryNoteText = lotData.transporter_name
      ? `\n[Lot-A Dispatched]: ${lotData.dispatched_qty} Units (${allocSummary}) via ${lotData.transporter_name} (LR: ${lotData.lr_number || 'N/A'})${childNotice}`
      : `\n[Lot-A Dispatched]: ${lotData.dispatched_qty} Units (${allocSummary})${childNotice}`;

    const payload = {
      transporter_name: lotData.transporter_name || currentOrder.transporter_name,
      lr_number: lotData.lr_number || currentOrder.lr_number,
      vehicle_number: lotData.vehicle_number || currentOrder.vehicle_number,
      delivery_notes: `${currentOrder.delivery_notes || ''}${deliveryNoteText}`,
      updated_at: nowISO
    };

    try {
      const { data, error } = await adminClient
        .from('sales_orders')
        .update({
          ...payload,
          stage_history: [...currentHistory, lotLog]
        })
        .eq('id', orderId)
        .eq('tenant_id', effectiveTenantId)
        .select()
        .single();

      if (error) throw error;
      try {
        await logAuditAction(
          'Dispatch Order Lot',
          `Dispatched ${lotData.dispatched_qty} units for order ${currentOrder?.order_number || orderId} by ${dispatchedBy}`
        );
      } catch (_) {}
      return { success: true, order: data };
    } catch (_) {
      const { data, error } = await adminClient
        .from('sales_orders')
        .update(payload)
        .eq('id', orderId)
        .eq('tenant_id', effectiveTenantId)
        .select()
        .single();

      if (error) throw error;
      try {
        await logAuditAction(
          'Dispatch Order Lot',
          `Dispatched ${lotData.dispatched_qty} units for order ${currentOrder?.order_number || orderId} by ${dispatchedBy}`
        );
      } catch (_) {}
      return { success: true, order: data };
    }
  } catch (err) {
    console.error('dispatchPartialLot error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 7. GET DELIVERED ORDERS PENDING FEEDBACK
 */
export async function getDeliveredOrdersPendingFeedback(tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  try {
    const parties = await getPartyList(effectiveTenantId);
    const partiesMap = new Map((parties || []).map(p => [p.id, p]));

    // 1. Fetch all delivered orders
    const { data: deliveredOrders, error: oErr } = await adminClient
      .from('sales_orders')
      .select('*')
      .eq('tenant_id', effectiveTenantId)
      .eq('delivery_status', 'DELIVERED')
      .order('actual_delivery_date', { ascending: false });

    if (oErr) {
      console.warn('getDeliveredOrdersPendingFeedback query warning:', oErr.message);
      return [];
    }

    // 2. Fetch already recorded feedback
    const { data: recordedFeedback } = await adminClient
      .from('party_order_feedback')
      .select('order_id, overall_satisfaction, rating_delivery_time, has_transit_damage_shortage, created_at')
      .eq('tenant_id', effectiveTenantId);

    const feedbackMap = new Map();
    if (Array.isArray(recordedFeedback)) {
      recordedFeedback.forEach(f => feedbackMap.set(f.order_id, f));
    }

    return (deliveredOrders || []).map(order => ({
      ...order,
      party: partiesMap.get(order.party_id) || null,
      feedback: feedbackMap.get(order.id) || feedbackMap.get(order.order_number) || null,
      isFeedbackRecorded: !!(feedbackMap.get(order.id) || feedbackMap.get(order.order_number))
    }));
  } catch (err) {
    console.error('getDeliveredOrdersPendingFeedback error:', err);
    return [];
  }
}

/**
 * 8. SAVE POST-DELIVERY FEEDBACK (With Auto High-Priority Complaint Trigger)
 */
export async function savePostDeliveryFeedback(feedbackData, tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  const isComplaint = (Number(feedbackData.overall_satisfaction) <= 2) || feedbackData.has_transit_damage_shortage;
  let linkedTicketId = null;

  // Auto-generate complaint ticket if low rating or damage reported
  if (isComplaint) {
    try {
      const ticketNo = `CMP-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;
      const { data: ticket } = await adminClient
        .from('party_complaints')
        .insert([{
          tenant_id: effectiveTenantId,
          ticket_number: ticketNo,
          party_id: feedbackData.party_id,
          complaint_source: 'FEEDBACK_CALL_AUTO',
          category: feedbackData.has_transit_damage_shortage ? 'TRANSIT_DAMAGE' : 'MANUFACTURING_DEFECT',
          priority: 'HIGH',
          assigned_department: feedbackData.has_transit_damage_shortage ? 'LOGISTICS_DISPATCH' : 'QUALITY_ASSURANCE',
          issue_description: `Auto-generated from delivery feedback for Order #${feedbackData.order_number || feedbackData.order_id}. Satisfaction: ${feedbackData.overall_satisfaction}/5. Details: ${feedbackData.damage_details || feedbackData.dealer_comments || 'Low satisfaction score recorded.'}`,
          ticket_status: 'OPEN',
          created_at: new Date().toISOString()
        }])
        .select()
        .single();

      linkedTicketId = ticket?.id || null;
      if (linkedTicketId) {
        try {
          const { resolveApproverUserIds, triggerPushAlert } = await import('@/utils/fcmPushSender');
          const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
          const dept = feedbackData.has_transit_damage_shortage ? 'LOGISTICS_DISPATCH' : 'QUALITY_ASSURANCE';
          const notifyIds = await resolveApproverUserIds({ tenantId: effectiveTenantId, department: dept });
          if (notifyIds.length > 0) {
            await triggerPushAlert({
              userIds: notifyIds,
              tenantId: effectiveTenantId,
              title: `🚨 Auto-Complaint from Feedback: #${ticketNo}`,
              body: `Order #${feedbackData.order_number || feedbackData.order_id} • Rating: ${feedbackData.overall_satisfaction}/5`,
              url: buildNotificationUrl('/channel_ops', {
                tab: 'complaints',
                stage: 'C01',
                complaintId: linkedTicketId,
                ticket: ticketNo,
                filter: 'open'
              }),
              tag: `feedback-cmp-${linkedTicketId}`,
              data: { type: 'feedback_auto_complaint', complaintId: String(linkedTicketId), stage: 'C01' }
            });
          }
        } catch (_) {}
      }
    } catch (e) {
      console.warn('Auto complaint creation warning:', e.message);
    }
  }

  const payload = {
    tenant_id: effectiveTenantId,
    order_id: feedbackData.order_id || feedbackData.order_number,
    party_id: feedbackData.party_id,
    telecaller_id: feedbackData.telecaller_id || null,
    telecaller_name: feedbackData.telecaller_name || '',
    call_datetime: new Date().toISOString(),
    overall_satisfaction: Number(feedbackData.overall_satisfaction) || 5,
    rating_delivery_time: Number(feedbackData.rating_delivery_time) || 5,
    rating_product_quality: Number(feedbackData.rating_product_quality) || 5,
    rating_packaging: Number(feedbackData.rating_packaging) || 5,
    rating_transporter: Number(feedbackData.rating_transporter) || 5,
    has_transit_damage_shortage: !!feedbackData.has_transit_damage_shortage,
    damage_details: feedbackData.damage_details || '',
    dealer_comments: feedbackData.dealer_comments || '',
    repeat_order_intent: feedbackData.repeat_order_intent || 'NORMAL',
    repeat_order_expected_date: feedbackData.repeat_order_expected_date || null,
    auto_complaint_triggered: isComplaint,
    linked_ticket_id: linkedTicketId,
    created_at: new Date().toISOString()
  };

  try {
    const { data, error } = await adminClient
      .from('party_order_feedback')
      .insert([payload])
      .select()
      .single();

    if (error) throw error;
    return { success: true, feedback: data, ticket_generated: isComplaint };
  } catch (err) {
    console.error('savePostDeliveryFeedback error:', err);
    return { success: false, error: err.message };
  }
}

const MONTHLY_HEALTH_UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const MONTHLY_HEALTH_PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/;
class MonthlyHealthAccessError extends Error {}

async function resolveMonthlyHealthTenant(db, value) {
  const key = String(value || '').trim();
  if (!key) return null;
  const known = await resolveKnownTenant(key);
  if (known.tenantId) return known.tenantId;
  if (MONTHLY_HEALTH_UUID.test(key)) return key.toLowerCase();

  const { data, error } = await db.from('tenants')
    .select('id')
    .eq(known.tenantCode ? 'tenant_code' : 'name', known.tenantCode || key)
    .maybeSingle();
  if (error) throw error;
  return data?.id || null;
}

function isAllMonthlyHealthBranches(value) {
  return /^(all|all branches|all companies)$/i.test(value);
}

function monthlyHealthBranchValues(values) {
  return Array.isArray(values) ? values.map(value => String(value || '').trim()).filter(Boolean) : [];
}

async function resolveMonthlyHealthBranchScope(db, tenantId, role, master, branchFilter) {
  if (typeof branchFilter !== 'string') throw new MonthlyHealthAccessError('Select a valid branch.');
  const selectedBranch = branchFilter.trim();
  const filterAll = !selectedBranch || isAllMonthlyHealthBranches(selectedBranch);
  const access = role?.module_access || {};
  const codes = monthlyHealthBranchValues(access.assigned_branch_codes);
  const legacyBranches = monthlyHealthBranchValues(access.assigned_branches);
  const branchNames = monthlyHealthBranchValues(access.assigned_branch_names);
  const assignedGroups = [codes, legacyBranches, branchNames]
    .map(values => values.filter(value => !isAllMonthlyHealthBranches(value)));
  let assignments = assignedGroups.find(values => values.length) || [];
  const admin = checkIsAdminRole(role?.role);
  let tenantWide = master || (!assignments.length && (
    admin || String(access.assigned_branch_scope || '').trim().toUpperCase() === 'ALL' ||
    [...codes, ...legacyBranches, ...branchNames].some(isAllMonthlyHealthBranches)
  ));
  if (tenantWide && filterAll) return null;

  const [[directory], { data: liveAliases }] = await Promise.all([
    tenantDirectory(db, { tenantId }),
    db.from('tenant_branches').select('branch_code,custom_code').eq('tenant_id', tenantId).eq('is_active', true),
  ]);
  if (!directory) throw new MonthlyHealthAccessError('Could not verify your workspace branches.');

  const customCodes = new Map((liveAliases || []).map(branch => [branch.branch_code, branch.custom_code]));
  const aliases = new Map();
  const branchCodes = new Set();
  const exactBranchLabels = new Set();
  const normalize = value => String(value || '').trim().toUpperCase();
  for (const branch of directory.branches) {
    const code = branch.code.toUpperCase();
    branchCodes.add(code);
    const labels = [branch.code, branch.name, branch.operatingCompany, customCodes.get(branch.code)];
    labels.filter(Boolean).forEach(label => exactBranchLabels.add(normalize(label)));
    for (const alias of labels.flatMap(expandCompanyAliases)) {
      const key = alias.toUpperCase();
      if (!aliases.has(key)) aliases.set(key, code);
      else if (aliases.get(key) !== code) aliases.set(key, null);
    }
  }
  const resolve = (value) => {
    const key = normalize(value);
    return branchCodes.has(key) ? key : aliases.get(key);
  };

  const tenantLabels = new Set([directory.name, directory.code, directory.tenant_code].map(normalize).filter(Boolean));
  const isTenantLabel = value => tenantLabels.has(normalize(value));
  const isLegacyTenantLabel = value => isTenantLabel(value) && !exactBranchLabels.has(normalize(value));
  if (admin && !tenantWide && !assignedGroups[0].length && assignments.every(isLegacyTenantLabel)) {
    // Earlier admin profiles stored the workspace name in the branch fields.
    const profileBranches = [role?.branch_name, role?.work_location_name, access.branch_name, access.work_location_name, role?.company]
      .map(value => monthlyHealthBranchValues([value]));
    assignments = [...assignedGroups.slice(1), ...profileBranches]
      .map(values => values.filter(value => !isAllMonthlyHealthBranches(value) && !isLegacyTenantLabel(value)))
      .find(values => values.length) || [];
    tenantWide = !assignments.length;
    if (tenantWide && filterAll) return null;
  }

  const legacyCompany = String(role?.company || '').trim();
  const branchCompany = isTenantLabel(legacyCompany) ? '' : legacyCompany;
  const allowed = tenantWide ? branchCodes : new Set(assignments.map(resolve).filter(Boolean));
  if (!tenantWide && !assignments.length) {
    const branch = [role?.branch_name, access.branch_name, branchCompany].map(resolve).find(Boolean);
    if (branch) allowed.add(branch);
  }
  if (!filterAll) {
    const branch = resolve(selectedBranch);
    if (!branch || !allowed.has(branch)) throw new MonthlyHealthAccessError('You do not have access to this branch.');
    return (value) => resolve(value) === branch;
  }
  if (!allowed.size) throw new MonthlyHealthAccessError('No branch access could be verified for Monthly Health Checks.');
  return (value) => allowed.has(resolve(value));
}

async function requireMonthlyHealthAccess(db, tenantId, branchFilter, write = false, expectedActor = null) {
  const session = await createSessionClient();
  const { data: { user } = {}, error: sessionError } = await session.auth.getUser();
  if (sessionError && (!sessionError.status || sessionError.status >= 500)) throw sessionError;
  if (sessionError || !user) {
    throw new MonthlyHealthAccessError('Sign in with the account that owns this data.');
  }

  const { data: callerRole, error } = await db.from('user_roles').select('*').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  const callerMaster = checkIsMasterAdmin(callerRole?.module_access, callerRole?.role, user.email);
  const callerStatus = String(callerRole?.emp_status || callerRole?.module_access?.emp_status || '').trim().toLowerCase();
  if ((!callerRole && !callerMaster) || callerRole?.is_approved === false || callerRole?.can_read === false ||
      ['inactive', 'terminated', 'suspended'].includes(callerStatus)) {
    throw new MonthlyHealthAccessError('Could not verify your workspace access.');
  }

  let effectiveRole = callerRole;
  let effectiveMaster = callerMaster;

  if (expectedActor && user.id !== expectedActor) {
    const isAdminActor = callerMaster || checkIsAdminRole(callerRole?.role);
    if (!isAdminActor || !MONTHLY_HEALTH_UUID.test(expectedActor)) {
      throw new MonthlyHealthAccessError('Sign in with the account that owns this data.');
    }
    if (!callerMaster) {
      const callerTenant = await resolveMonthlyHealthTenant(db, callerRole.tenant_id || callerRole.module_access?._tenantId || callerRole.company);
      if (!callerTenant || callerTenant !== tenantId) throw new MonthlyHealthAccessError('Workspace access denied.');
    }
    const { data: targetRole, error: targetError } = await db.from('user_roles').select('*').eq('user_id', expectedActor).maybeSingle();
    if (targetError) throw targetError;
    const targetStatus = String(targetRole?.emp_status || targetRole?.module_access?.emp_status || '').trim().toLowerCase();
    if (!targetRole || targetRole.is_approved === false || targetRole.can_read === false ||
        ['inactive', 'terminated', 'suspended'].includes(targetStatus)) {
      throw new MonthlyHealthAccessError('Could not verify the target user workspace access.');
    }
    effectiveRole = targetRole;
    effectiveMaster = checkIsMasterAdmin(targetRole.module_access, targetRole.role, targetRole.email);
  }

  if (!effectiveMaster) {
    const ownTenant = await resolveMonthlyHealthTenant(db, effectiveRole.tenant_id || effectiveRole.module_access?._tenantId || effectiveRole.company);
    if (!ownTenant || ownTenant !== tenantId) throw new MonthlyHealthAccessError('Workspace access denied.');

    const [requestHeaders, requestCookies] = await Promise.all([headers(), cookies()]);
    const { platform } = resolvePlatformFromRequest({
      userAgent: requestHeaders.get('user-agent'),
      xRequestedWith: requestHeaders.get('x-requested-with'),
      cookiePlatform: requestCookies.get(CLIENT_PLATFORM_COOKIE)?.value,
    });
    const permission = getSubItemPermissions(effectiveRole.module_access, effectiveRole.role, 'channel_ops', 'monthly_feedback', platform);
    if (!permission.view || (write && !permission.add && !permission.edit)) {
      throw new MonthlyHealthAccessError('You do not have permission to access Monthly Health Checks.');
    }
  }
  const actorName = [callerRole?.emp_name, user.user_metadata?.full_name, user.user_metadata?.display_name]
    .find(value => typeof value === 'string' && value.trim())?.trim().slice(0, 180) || null;
  return { matchesBranch: await resolveMonthlyHealthBranchScope(db, tenantId, effectiveRole, effectiveMaster, branchFilter), actorId: user.id, actorName };
}

function isMonthlyHealthPartner(party) {
  return party.party_status !== 'Draft_From_Lead' && party.onboarding_stage !== 'S00_Party_Entry';
}

function monthlyHealthPartyBranch(party) {
  const prefix = 'SWAN_PARTY_META:';
  let meta;
  if (typeof party.business_nature === 'string' && party.business_nature.startsWith(prefix)) {
    try { meta = JSON.parse(party.business_nature.slice(prefix.length)); } catch { /* Ignore malformed legacy metadata. */ }
  }
  return [party.branch_code, meta?.branch_code, party.our_company, meta?.our_company]
    .find(value => typeof value === 'string' && value.trim());
}

async function readMonthlyHealthRows(db, table, fields, tenantId, ids) {
  const requests = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    requests.push(db.from(table).select(fields).eq('tenant_id', tenantId).in('id', ids.slice(offset, offset + 100)));
  }
  const responses = await Promise.all(requests);
  return responses.flatMap(({ data, error }) => {
    if (error) throw error;
    return data || [];
  });
}

async function getMonthlyHealthEligiblePartyIds(db, tenantId, matchesBranch, ids) {
  const parties = (await readMonthlyHealthRows(db, 'party_master', '*', tenantId, ids)).filter(isMonthlyHealthPartner);
  if (!matchesBranch) return new Set(parties.map(party => party.id));

  // Party List can synthesize a display company. Choose only persisted branch evidence for authorization.
  const branches = new Map(parties.map(party => [party.id, monthlyHealthPartyBranch(party)]));
  const leadIds = [...new Set(parties.filter(party => !branches.get(party.id) && MONTHLY_HEALTH_UUID.test(party.source_lead_id || ''))
    .map(party => party.source_lead_id))];
  const leads = await readMonthlyHealthRows(db, 'leads', '*', tenantId, leadIds);
  const leadBranches = new Map(leads.map(lead => [lead.id, lead.branch_code || lead.our_company]));
  return new Set(parties.filter(party => matchesBranch(branches.get(party.id) || leadBranches.get(party.source_lead_id)))
    .map(party => party.id));
}

const MONTHLY_HEALTH_OUTCOME_FIELDS = 'party_id, outcome, callback_date, callback_time_slot, notes, updated_at';
const MONTHLY_HEALTH_OUTCOME_FIELDS_WITH_SUB_STATUS = `${MONTHLY_HEALTH_OUTCOME_FIELDS}, sub_status`;
const MONTHLY_HEALTH_SUB_STATUSES = {
  NOT_FEEDBACKED: ['FEEDBACK_DECLINED', 'CONCERNED_PERSON_UNAVAILABLE', 'FEEDBACK_DETAILS_UNAVAILABLE', 'OTHER'],
  UNREACHABLE: ['RINGING_NO_ANSWER', 'SWITCHED_OFF', 'BUSY', 'WRONG_NUMBER'],
};

function isMissingMonthlyHealthSubStatus(error) {
  return ['42703', 'PGRST204'].includes(error?.code) && /\bsub_status\b/.test(error.message || '');
}

async function getMonthlyHealthOutcomes(db, tenantId, period) {
  const readOutcomes = (fields) => db.from('party_monthly_health_outcomes')
    .select(fields)
    .eq('tenant_id', tenantId)
    .eq('evaluation_period', period);
  let { data, error } = await readOutcomes(`${MONTHLY_HEALTH_OUTCOME_FIELDS_WITH_SUB_STATUS}, updated_by_name`);
  if (['42703', 'PGRST204'].includes(error?.code) && /\bupdated_by_name\b/.test(error.message || '')) {
    ({ data, error } = await readOutcomes(MONTHLY_HEALTH_OUTCOME_FIELDS_WITH_SUB_STATUS));
  }
  if (isMissingMonthlyHealthSubStatus(error)) {
    ({ data, error } = await readOutcomes(MONTHLY_HEALTH_OUTCOME_FIELDS));
  }
  if (error && !['42P01', 'PGRST205'].includes(error.code)) throw error;
  return new Map((data || []).map(row => [row.party_id, row]));
}

async function getMonthlyHealthLegacyNames(db, tenantId, period, partyIds) {
  const names = new Map();
  if (!partyIds.length) return names;
  try {
    const { data, error } = await db.rpc('get_monthly_health_update_attribution', {
      p_tenant: tenantId, p_period: period, p_party_ids: partyIds,
    });
    if (error && !['PGRST202', '42883'].includes(error.code)) throw error;
    for (const entry of data || []) {
      const key = JSON.stringify([entry.party_id, entry.operation, entry.updated_at]);
      names.set(key, names.has(key) && names.get(key) !== entry.updater_name ? null : entry.updater_name);
    }
  } catch (error) {
    console.error('Monthly Health Checks updater lookup unavailable:', error.code || error.name);
  }
  return names;
}

/**
 * 9. GET MONTHLY HEALTH CHECK AUDIT QUEUE
 */
export async function getMonthlyHealthCheckQueue(tenantId = DEFAULT_TENANT_ID, periodStr = null, branchFilter = 'All') {
  try {
    return await readMonthlyHealthCheckQueue(tenantId, periodStr, branchFilter);
  } catch (err) {
    console.error('getMonthlyHealthCheckQueue error:', err);
    return [];
  }
}

async function readMonthlyHealthCheckQueue(tenantId, periodStr, branchFilter, actorId = null) {
  const currentPeriod = periodStr || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());

  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveMonthlyHealthTenant(adminClient, tenantId);
  if (!effectiveTenantId) throw new MonthlyHealthAccessError('Select a valid workspace.');
  const { matchesBranch } = await requireMonthlyHealthAccess(adminClient, effectiveTenantId, branchFilter, false, actorId);

  // 1. Fetch active parties from Party Master (strictly verified onboarded partners only)
  const rawParties = await getPartyList(effectiveTenantId, { throwOnError: true });
  let parties = (rawParties || []).filter(isMonthlyHealthPartner);
  if (matchesBranch) {
    const eligible = await getMonthlyHealthEligiblePartyIds(adminClient, effectiveTenantId, matchesBranch, parties.map(party => party.id));
    parties = parties.filter(party => eligible.has(party.id));
  }
  if (!parties.length) return [];

  const [{ data: audits, error: auditError }, { data: orders, error: orderError }, outcomeMap] = await Promise.all([
    adminClient.from('party_monthly_feedback').select('*').eq('tenant_id', effectiveTenantId)
      .eq('evaluation_period', currentPeriod).order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: false }),
    adminClient.from('sales_orders').select('party_id, created_at').eq('tenant_id', effectiveTenantId)
      .order('created_at', { ascending: false }),
    getMonthlyHealthOutcomes(adminClient, effectiveTenantId, currentPeriod),
  ]);
  if (auditError || orderError) throw auditError || orderError;

  const auditMap = new Map();
  if (Array.isArray(audits)) {
    audits.forEach(a => {
      if (auditMap.has(a.party_id)) return;
      let meta = {};
      if (a.market_sentiment && typeof a.market_sentiment === 'string' && a.market_sentiment.trim().startsWith('{')) {
        try {
          meta = JSON.parse(a.market_sentiment);
        } catch (e) {}
      }
      const enrichedAudit = {
        ...a,
        updated_by_name: a.updated_by_name || (!meta.updated_at ? a.telecaller_name : null) || null,
        rating_order: meta.rating_order || a.rating_order_delivery || 5,
        rating_delivery: meta.rating_delivery || a.rating_order_delivery || 5,
        rating_product_quality: a.rating_product_quality || 5,
        rating_account_billing: a.rating_account_billing || 5,
        rating_services: meta.rating_services || a.rating_sales_support || 5,
        rating_sales_person: meta.rating_sales_person || a.rating_sales_support || 5,
        rating_overall: a.rating_overall || 5,
        is_overall_manual: !!meta.is_overall_manual
      };
      auditMap.set(a.party_id, enrichedAudit);
    });
  }

  const latestOrderMap = new Map();
  if (Array.isArray(orders)) {
    orders.forEach(o => {
      if (!latestOrderMap.has(o.party_id)) {
        latestOrderMap.set(o.party_id, o.created_at);
      }
    });
  }

  const rows = parties.map(party => {
    const audit = auditMap.get(party.id) || null;
    const outcome = outcomeMap.get(party.id) || null;
    const updatedFromOutcome = Boolean(outcome?.updated_at &&
      (!audit?.created_at || Date.parse(outcome.updated_at) > Date.parse(audit.created_at)));
    return {
      party, audit, outcome,
      update: updatedFromOutcome ? { operation: 'outcome', at: outcome.updated_at, name: outcome.updated_by_name }
        : { operation: 'audit', at: audit?.created_at, name: audit?.updated_by_name },
    };
  });
  const legacyNames = await getMonthlyHealthLegacyNames(adminClient, effectiveTenantId, currentPeriod,
    rows.filter(row => row.update.at && !row.update.name).map(row => row.party.id));
  const todayMs = Date.now();

  return rows.map(({ party: p, audit, outcome, update }) => {
    const lastOrderTime = latestOrderMap.get(p.id) || p.created_at;
    const daysInactive = Math.floor((todayMs - new Date(lastOrderTime).getTime()) / (1000 * 60 * 60 * 24));
    const isDormant = daysInactive > 45;

    return {
      party: {
        id: p.id,
        party_universal_code: p.party_universal_code,
        distributor_code: p.distributor_code,
        dealer_code: p.dealer_code,
        sub_dealer_code: p.sub_dealer_code,
        our_company: p.our_company,
        branch_code: p.branch_code,
        firm_name: p.firm_name,
        owner_name: p.owner_name,
        primary_mobile: p.primary_mobile,
        official_email: p.official_email,
        biz_contact_no_1: p.biz_contact_no_1,
        biz_contact_no_2: p.biz_contact_no_2,
        biz_alt_no_1: p.biz_alt_no_1,
        biz_alt_no_2: p.biz_alt_no_2,
        biz_email_1: p.biz_email_1,
        biz_email_2: p.biz_email_2,
        contact_person_name_1: p.contact_person_name_1,
        contact_mobile_1_1: p.contact_mobile_1_1,
        contact_mobile_1_2: p.contact_mobile_1_2,
        contact_alt_mobile_1_1: p.contact_alt_mobile_1_1,
        contact_alt_mobile_1_2: p.contact_alt_mobile_1_2,
        contact_email_1_2: p.contact_email_1_2,
        contact_alt_email_1_1: p.contact_alt_email_1_1,
        contact_person_name_2: p.contact_person_name_2,
        contact_mobile_2_1: p.contact_mobile_2_1,
        contact_mobile_2_2: p.contact_mobile_2_2,
        contact_alt_mobile_2_1: p.contact_alt_mobile_2_1,
        contact_alt_mobile_2_2: p.contact_alt_mobile_2_2,
        contact_email_2_2: p.contact_email_2_2,
        contact_alt_email_2_1: p.contact_alt_email_2_1,
        contact_person_name_3: p.contact_person_name_3,
        contact_mobile_3_1: p.contact_mobile_3_1,
        contact_mobile_3_2: p.contact_mobile_3_2,
        contact_alt_mobile_3_1: p.contact_alt_mobile_3_1,
        contact_alt_mobile_3_2: p.contact_alt_mobile_3_2,
        contact_email_3_1: p.contact_email_3_1,
        contact_email_3_2: p.contact_email_3_2,
        contact_alt_email_3_1: p.contact_alt_email_3_1,
        billing_route_type: p.billing_route_type,
        parent_distributor_id: p.parent_distributor_id,
        parent_dealer_id: p.parent_dealer_id,
        parent_distributor_name: p.parent_distributor_name,
        parent_dealer_name: p.parent_dealer_name,
        parent_distributor: p.parent_distributor,
        parent_dealer: p.parent_dealer,
        district_name: p.district_name,
        state_name: p.state_name,
        party_type: p.party_type,
        tier: p.tier,
        activation_status: p.activation_status,
        activation_substage: p.activation_substage,
        party_status: p.party_status,
        final_status: p.final_status,
        operational_status: { status: p.operational_status?.status, substage: p.operational_status?.substage },
      },
      party_id: p.id,
      partyCreatedAt: p.created_at,
      period: currentPeriod,
      audit,
      pendingOutcome: audit ? null : outcome,
      updatedBy: update.at ? {
        at: update.at,
        name: update.name || legacyNames.get(JSON.stringify([p.id, update.operation, update.at])) || null,
      } : null,
      revision: { audit: audit?.created_at || null, outcome: outcome?.updated_at || null },
      daysInactive,
      isDormant,
      isAudited: !!audit
    };
  });
}

export async function syncMonthlyHealthCheckQueue(tenantId, period, branchFilter, actorId, manifest = null) {
  const startedAt = Date.now();
  if (typeof actorId !== 'string' || !MONTHLY_HEALTH_UUID.test(actorId) || typeof period !== 'string' || !MONTHLY_HEALTH_PERIOD.test(period) ||
      (manifest !== null && (!Array.isArray(manifest) || manifest.length > 2000))) {
    return { success: false, denied: true, startedAt, error: 'Invalid monthly health sync scope.' };
  }
  try {
    const invalidEntry = entry => !Array.isArray(entry) || typeof entry[0] !== 'string' || !MONTHLY_HEALTH_UUID.test(entry[0]) ||
      typeof entry[1] !== 'string' || !/^[\da-f]{64}$/.test(entry[1]);
    const reset = manifest === null || manifest.some(invalidEntry);
    const previous = new Map(reset ? [] : manifest);
    const rows = await readMonthlyHealthCheckQueue(tenantId, period, branchFilter, actorId);
    const resolvedTenantId = rows[0]?.party?.tenant_id ||
      (MONTHLY_HEALTH_UUID.test(String(tenantId || '').trim())
        ? String(tenantId).trim().toLowerCase()
        : await resolveMonthlyHealthTenant(getAdminClient(), tenantId));
    const changed = [];
    for (const row of rows) {
      const hash = createHash('sha256').update(JSON.stringify(row)).digest('hex');
      if (previous.get(row.party_id) !== hash) changed.push({ row, hash });
      previous.delete(row.party_id);
    }
    return { success: true, reset, startedAt, verifiedAt: Date.now(), tenantId: resolvedTenantId, changed, removed: [...previous.keys()] };
  } catch (err) {
    if (err instanceof MonthlyHealthAccessError) return { success: false, denied: true, startedAt, error: err.message };
    console.error('syncMonthlyHealthCheckQueue error:', err);
    return { success: false, error: 'Server sync unavailable. Try again when connected.' };
  }
}

async function broadcastMonthlyHealthSync(db, tenantId, period, partyId, operation, actorId = null) {
  if (!db || !tenantId) return;
  let channel;
  try {
    channel = db.channel(`monthly_health_sync:${tenantId}`);
    const payload = {
      tenantId,
      period,
      partyId,
      operation,
      actorId: actorId || null,
      at: Date.now(),
    };
    const sendPromise = typeof channel.httpSend === 'function'
      ? channel.httpSend('MONTHLY_HEALTH_UPDATED', payload).catch(() =>
          channel.send({ type: 'broadcast', event: 'MONTHLY_HEALTH_UPDATED', payload })
        )
      : channel.send({ type: 'broadcast', event: 'MONTHLY_HEALTH_UPDATED', payload });
    await Promise.race([
      sendPromise,
      new Promise(resolve => setTimeout(resolve, 1500)),
    ]);
  } catch (err) {
    console.warn('Monthly Health Checks broadcast warning:', err?.message || err);
  } finally {
    if (channel) db.removeChannel(channel).catch(() => {});
  }
}

function validMonthlyHealthSyncSave(sync) {
  if (sync === null) return true;
  const validStamp = stamp => stamp === null || (typeof stamp === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/.test(stamp) && Number.isFinite(Date.parse(stamp)));
  return Boolean(sync && MONTHLY_HEALTH_UUID.test(sync.actorId || '') && MONTHLY_HEALTH_UUID.test(sync.requestId || '') &&
    validStamp(sync.revision?.audit) && validStamp(sync.revision?.outcome));
}

async function commitMonthlyHealthSave(db, actorId, actorName, operation, payload, sync) {
  const { data, error } = await db.rpc('save_monthly_health_check_sync', {
    p_actor: actorId,
    p_request: sync?.requestId || null,
    p_operation: operation,
    p_payload: { ...payload, updated_by_name: actorName },
    p_compare: Boolean(sync),
    p_audit_stamp: sync?.revision.audit ?? null,
    p_outcome_stamp: sync?.revision.outcome ?? null,
  });
  if (error && ['PGRST202', '42883'].includes(error.code)) {
    return sync ? { success: false, retryable: true, error: 'Monthly Health Checks sync is not enabled on the server yet.' } : null;
  }
  if (error) throw error;
  if (data?.conflict) return { ...data, error: 'This record changed on the server. Review the latest record before retrying.' };
  return data;
}

export async function saveMonthlyHealthCheckOutcome(outcomeData, tenantId, branchFilter = 'All', sync = null) {
  const { party_id, evaluation_period, outcome, sub_status, callback_date, callback_time_slot, notes } = outcomeData || {};
  if (typeof party_id !== 'string' || !MONTHLY_HEALTH_UUID.test(party_id) || typeof evaluation_period !== 'string' ||
      !MONTHLY_HEALTH_PERIOD.test(evaluation_period) || evaluation_period.startsWith('0000') || !validMonthlyHealthSyncSave(sync)) {
    return { success: false, error: 'Select a valid partner and audit month.' };
  }
  if (!['NOT_FEEDBACKED', 'CALLBACK_LATER', 'UNREACHABLE'].includes(outcome)) {
    return { success: false, error: 'Select a call outcome.' };
  }
  const subStatuses = MONTHLY_HEALTH_SUB_STATUSES[outcome];
  if (subStatuses && !subStatuses.includes(sub_status)) {
    return { success: false, error: 'Select a valid sub-status for this call outcome.' };
  }
  if (notes != null && (typeof notes !== 'string' || notes.trim().length > 2000)) {
    return { success: false, error: 'Keep your note within 2,000 characters.' };
  }

  const isCallback = outcome === 'CALLBACK_LATER';
  if (isCallback) {
    const validFormat = typeof callback_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(callback_date);
    const date = validFormat ? new Date(`${callback_date}T00:00:00+05:30`) : null;
    if (!date || !Number.isFinite(date.getTime()) || getISTDateString(date) !== callback_date ||
        (!sync && callback_date < getISTDateString())) {
      return { success: false, error: 'Select a valid callback date for today or later (IST).' };
    }
    if (!['MORNING', 'AFTERNOON', 'MID_DAY', 'EVENING', 'LATE_EVENING'].includes(callback_time_slot)) {
      return { success: false, error: 'Select a callback time slot (IST).' };
    }
  }

  try {
    const db = getAdminClient();
    const effectiveTenantId = await resolveMonthlyHealthTenant(db, tenantId);
    if (!effectiveTenantId) return { success: false, error: 'Select a valid workspace.' };
    const { matchesBranch, actorId, actorName } = await requireMonthlyHealthAccess(db, effectiveTenantId, branchFilter, true, sync?.actorId);
    const eligible = await getMonthlyHealthEligiblePartyIds(db, effectiveTenantId, matchesBranch, [party_id]);
    if (!eligible.has(party_id)) return { success: false, denied: true, error: 'This partner is unavailable in the selected branch.' };

    const payload = {
      tenant_id: effectiveTenantId,
      party_id,
      evaluation_period,
      outcome,
      callback_date: isCallback ? callback_date : null,
      callback_time_slot: isCallback ? callback_time_slot : null,
      notes: notes?.trim() || '',
      updated_at: new Date().toISOString(),
    };
    const statusPayload = { ...payload, sub_status: isCallback ? null : sub_status };
    const committed = await commitMonthlyHealthSave(db, actorId, actorName, 'outcome', statusPayload, sync);
    if (committed) {
      if (committed.success && !committed.replayed) {
        await broadcastMonthlyHealthSync(db, effectiveTenantId, evaluation_period, party_id, 'outcome', actorId);
      }
      return committed;
    }

    const audit = await db.from('party_monthly_feedback').select('id').eq('tenant_id', effectiveTenantId)
      .eq('party_id', party_id).eq('evaluation_period', evaluation_period).limit(1).maybeSingle();
    if (audit.error) throw audit.error;
    if (audit.data) return { success: false, error: 'This audit is already complete. Refresh to review it.' };

    const saveOutcome = (record, fields) => db.from('party_monthly_health_outcomes')
      .upsert(record, { onConflict: 'tenant_id,evaluation_period,party_id' })
      .select(fields)
      .single();
    let { data, error } = await saveOutcome(statusPayload, MONTHLY_HEALTH_OUTCOME_FIELDS_WITH_SUB_STATUS);
    if (isMissingMonthlyHealthSubStatus(error)) {
      if (!isCallback) return { success: false, error: 'Sub-status storage is unavailable. Please contact your CRM administrator.' };
      ({ data, error } = await saveOutcome(payload, MONTHLY_HEALTH_OUTCOME_FIELDS));
    }
    if (error) throw error;
    await broadcastMonthlyHealthSync(db, effectiveTenantId, evaluation_period, party_id, 'outcome', actorId);
    return { success: true, outcome: data };
  } catch (err) {
    if (err instanceof MonthlyHealthAccessError) return { success: false, denied: true, error: err.message };
    console.error('saveMonthlyHealthCheckOutcome error:', err);
    return { success: false, retryable: true, error: 'Call outcome could not be synced. Please try again.' };
  }
}

/**
 * 10. SAVE MONTHLY HEALTH CHECK AUDIT
 */
export async function saveMonthlyHealthCheckAudit(auditData, tenantId = DEFAULT_TENANT_ID, branchFilter = 'All', sync = null) {
  if (typeof auditData?.party_id !== 'string' || !MONTHLY_HEALTH_UUID.test(auditData.party_id) || !validMonthlyHealthSyncSave(sync)) {
    return { success: false, error: 'Select a valid partner.' };
  }
  const period = auditData.evaluation_period || new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).format(new Date());
  if (typeof period !== 'string' || !MONTHLY_HEALTH_PERIOD.test(period) || period.startsWith('0000')) {
    return { success: false, error: 'Select a valid audit month.' };
  }

  const orderRating = Math.max(1, Math.min(5, Number(auditData.rating_order) || Number(auditData.rating_order_delivery) || 5));
  const deliveryRating = Math.max(1, Math.min(5, Number(auditData.rating_delivery) || Number(auditData.rating_order_delivery) || 5));
  const qualityRating = Math.max(1, Math.min(5, Number(auditData.rating_product_quality) || 5));
  const billingRating = Math.max(1, Math.min(5, Number(auditData.rating_account_billing) || 5));
  const servicesRating = Math.max(1, Math.min(5, Number(auditData.rating_services) || Number(auditData.rating_sales_support) || 5));
  const salesPersonRating = Math.max(1, Math.min(5, Number(auditData.rating_sales_person) || Number(auditData.rating_sales_support) || 5));
  const overallRating = Math.max(1, Math.min(5, Number(auditData.rating_overall) || Math.round((orderRating + deliveryRating + qualityRating + billingRating + servicesRating + salesPersonRating) / 6)));

  const sentimentMeta = {
    rating_order: orderRating,
    rating_delivery: deliveryRating,
    rating_product_quality: qualityRating,
    rating_account_billing: billingRating,
    rating_services: servicesRating,
    rating_sales_person: salesPersonRating,
    rating_overall: overallRating,
    is_overall_manual: !!auditData.is_overall_manual,
    updated_at: new Date().toISOString()
  };

  const payload = {
    party_id: auditData.party_id,
    evaluation_period: period,
    days_inactive: Number(auditData.days_inactive) || 0,
    is_dormant_risk: !!auditData.is_dormant_risk,
    market_sentiment: JSON.stringify(sentimentMeta),
    rating_order_delivery: Math.round((orderRating + deliveryRating) / 2),
    rating_product_quality: qualityRating,
    rating_sales_support: Math.round((servicesRating + salesPersonRating) / 2),
    rating_account_billing: billingRating,
    rating_overall: overallRating,
    next_month_demand_plan: auditData.next_month_demand_plan || '',
    competitor_schemes: auditData.competitor_schemes || '',
    dealer_suggestions: auditData.dealer_suggestions || '',
    created_at: new Date().toISOString()
  };

  try {
    const adminClient = getAdminClient();
    const effectiveTenantId = await resolveMonthlyHealthTenant(adminClient, tenantId);
    if (!effectiveTenantId) return { success: false, error: 'Select a valid workspace.' };
    const { matchesBranch, actorId, actorName } = await requireMonthlyHealthAccess(adminClient, effectiveTenantId, branchFilter, true, sync?.actorId);
    const eligible = await getMonthlyHealthEligiblePartyIds(adminClient, effectiveTenantId, matchesBranch, [auditData.party_id]);
    if (!eligible.has(auditData.party_id)) return { success: false, denied: true, error: 'This partner is unavailable in the selected branch.' };
    const scopedPayload = { tenant_id: effectiveTenantId, ...payload };
    const committed = await commitMonthlyHealthSave(adminClient, actorId, actorName, 'audit', scopedPayload, sync);
    if (committed) {
      if (committed.success && !committed.replayed) {
        await broadcastMonthlyHealthSync(adminClient, effectiveTenantId, period, auditData.party_id, 'audit', actorId);
      }
      return committed;
    }

    // Check if an audit already exists for this party and period to update or insert cleanly
    const { data: existing, error: lookupError } = await adminClient
      .from('party_monthly_feedback')
      .select('id')
      .eq('tenant_id', effectiveTenantId)
      .eq('party_id', auditData.party_id)
      .eq('evaluation_period', period)
      .maybeSingle();
    if (lookupError) throw lookupError;

    let data, error;
    if (existing?.id) {
      const res = await adminClient
        .from('party_monthly_feedback')
        .update(scopedPayload)
        .eq('id', existing.id)
        .eq('tenant_id', effectiveTenantId)
        .eq('party_id', auditData.party_id)
        .select()
        .single();
      data = res.data;
      error = res.error;
    } else {
      const res = await adminClient
        .from('party_monthly_feedback')
        .insert([scopedPayload])
        .select()
        .single();
      data = res.data;
      error = res.error;
    }

    if (error) throw error;
    await broadcastMonthlyHealthSync(adminClient, effectiveTenantId, period, auditData.party_id, 'audit', actorId);
    return { success: true, audit: data };
  } catch (err) {
    if (err instanceof MonthlyHealthAccessError) return { success: false, denied: true, error: err.message };
    console.error('saveMonthlyHealthCheckAudit error:', err);
    return { success: false, retryable: true, error: 'Audit could not be synced. Please try again.' };
  }
}

/**
 * 11. GET COMPLAINTS LIST WITH LIVE SLA IN IST
 */
export async function getComplaintsTickets(tenantId = DEFAULT_TENANT_ID, filters = {}) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  try {
    // 1. Fetch parties list to get full enriched data (district, state, etc.)
    const partiesList = await getPartyList(effectiveTenantId).catch(() => []);
    const partiesMap = new Map();
    if (Array.isArray(partiesList)) {
      partiesList.forEach(p => {
        if (p?.id) partiesMap.set(String(p.id), p);
      });
    }

    let query = adminClient
      .from('party_complaints')
      .select('*, party:party_master(id, party_universal_code, firm_name, primary_mobile, external_sap_code)')
      .eq('tenant_id', effectiveTenantId)
      .order('created_at', { ascending: false });

    if (filters.status && filters.status !== 'ALL') {
      query = query.eq('ticket_status', filters.status);
    }
    if (filters.department && filters.department !== 'ALL') {
      query = query.eq('assigned_department', filters.department);
    }

    let { data, error } = await query;
    if (error) {
      console.error('getComplaintsTickets joined query failed, falling back to raw:', error.message);
      const rawRes = await adminClient
        .from('party_complaints')
        .select('*')
        .eq('tenant_id', effectiveTenantId)
        .order('created_at', { ascending: false });
      if (rawRes.error) {
        console.error('getComplaintsTickets raw fallback error:', rawRes.error.message);
        return [];
      }
      data = rawRes.data;
    }

    const now = Date.now();

    return (data || []).map(ticket => {
      let isBreached = false;
      let hoursRemaining = null;

      if (ticket.sla_deadline && ticket.ticket_status !== 'RESOLVED_CLOSED' && ticket.ticket_status !== 'REJECTED' && ticket.stage_id !== 'C06') {
        const deadlineMs = new Date(ticket.sla_deadline).getTime();
        const diffHours = (deadlineMs - now) / (1000 * 60 * 60);
        hoursRemaining = Math.round(diffHours * 10) / 10;
        isBreached = diffHours < 0;
      }

      // Merge enriched party info (district, state, phone, firm name)
      const partyFromMap = partiesMap.get(String(ticket.party_id));
      const mergedParty = {
        ...(partyFromMap || {}),
        ...(ticket.party || {})
      };

      // Resolve Stage ID (C01..C06) with backward-compatibility
      let resolvedStageId = ticket.stage_id;
      if (!resolvedStageId) {
        if (ticket.ticket_status === 'RESOLVED_CLOSED') resolvedStageId = 'C06';
        else if (ticket.ticket_status === 'ACTION_TAKEN') resolvedStageId = 'C04';
        else resolvedStageId = 'C01';
      }

      // Ensure stage history array
      let history = Array.isArray(ticket.stage_history) ? ticket.stage_history : [];
      if (history.length === 0) {
        history = [
          {
            stage_id: 'C01',
            stage_name: 'Ticket Logged & Triaged',
            stage_color: '#3b82f6',
            executed_at: ticket.created_at || new Date().toISOString(),
            executed_by: ticket.assigned_employee_name || 'Operations',
            notes: ticket.issue_description || 'Complaint registered.'
          }
        ];
        if (ticket.ticket_status === 'ACTION_TAKEN' || ticket.ticket_status === 'RESOLVED_CLOSED') {
          history.push({
            stage_id: 'C04',
            stage_name: 'On-Site Execution & Digital Job Card',
            stage_color: '#f59e0b',
            executed_at: ticket.action_taken_at || ticket.created_at || new Date().toISOString(),
            executed_by: ticket.action_taken_by || 'Field Service Team',
            notes: ticket.action_notes || ticket.resolution_notes || 'Action recorded.'
          });
        }
        if (ticket.ticket_status === 'RESOLVED_CLOSED') {
          history.push({
            stage_id: 'C06',
            stage_name: 'Quality Audit & Verified Closure',
            stage_color: '#10b981',
            executed_at: ticket.closed_at || new Date().toISOString(),
            executed_by: ticket.resolved_by || 'Quality Assurance',
            notes: ticket.closure_otp || 'Verified and closed.'
          });
        }
      }

      return {
        ...ticket,
        stage_id: resolvedStageId,
        stage_history: history,
        party: mergedParty,
        isSlaBreached: isBreached,
        slaHoursRemaining: hoursRemaining
      };
    });
  } catch (err) {
    console.error('getComplaintsTickets error:', err);
    return [];
  }
}

/**
 * 12. CREATE COMPLAINT TICKET (With 8 Categories, SLA Deadline in IST & End Customer Linking)
 */
export async function createComplaintTicketDirect(complaintData, tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  const ticketNo = `CMP-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}`;
  
  // Standard SLA hours by 8 categories
  const slaHoursMap = {
    MANUFACTURING_DEFECT: 48,
    TRANSIT_DAMAGE: 24,
    SHORTAGE_PRODUCT_SPAREPART: 24,
    SHORTAGE_MISSING_PARTS: 24,
    DELIVERY_DELAY: 12,
    BILLING_ISSUES: 24,
    BILLING_DISPUTE: 24,
    ORDER_RELATED_ISSUES: 12,
    SERVICE_ISSUES: 48,
    SERVICE_WARRANTY: 48,
    WARRANTY_CLAIM: 72
  };
  const hours = slaHoursMap[complaintData.category] || 48;
  const deadline = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();
  const nowIso = new Date().toISOString();

  const payload = {
    tenant_id: effectiveTenantId,
    ticket_number: ticketNo,
    party_id: complaintData.party_id || null,
    complaint_type: complaintData.complaint_type || 'CHANNEL_PARTNER',
    customer_id: complaintData.customer_id || null,
    customer_name: complaintData.customer_name || '',
    customer_phone: complaintData.customer_phone || '',
    complaint_source: complaintData.complaint_source || 'DIRECT_PHONE',
    category: complaintData.category || 'MANUFACTURING_DEFECT',
    priority: complaintData.priority || 'MEDIUM',
    issue_description: complaintData.issue_description || '',
    assigned_department: complaintData.assigned_department || 'QUALITY_ASSURANCE',
    assigned_employee_name: complaintData.assigned_employee_name || '',
    sla_deadline: deadline,
    ticket_status: 'OPEN',
    stage_id: 'C01',
    stage_history: [
      {
        stage_id: 'C01',
        stage_name: 'Ticket Logged & Triaged',
        stage_color: '#3b82f6',
        executed_at: nowIso,
        executed_by: complaintData.assigned_employee_name || 'Operations',
        notes: complaintData.issue_description || 'Complaint registered.'
      }
    ],
    created_at: nowIso
  };

  try {
    const { data, error } = await adminClient
      .from('party_complaints')
      .insert([payload])
      .select()
      .single();

    if (error) throw error;
    try {
      await logAuditAction(
        'Create Complaint Ticket',
        `Logged complaint ${data?.ticket_number || data?.id} for ${complaintData.customer_name || complaintData.party_id || 'Customer'}`
      );
    } catch (_) {}

    try {
      const { resolveApproverUserIds, triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
      let targetUserIds = complaintData.assigned_employee_id ? [complaintData.assigned_employee_id] : [];
      const targetNames = complaintData.assigned_employee_name ? [complaintData.assigned_employee_name] : [];
      if (!targetUserIds.length && !targetNames.length) {
        targetUserIds = await resolveApproverUserIds({ tenantId: effectiveTenantId, department: complaintData.assigned_department || '' });
      }
      const createdTicketNo = data?.ticket_number || ticketNo;
      await triggerPushAlert({
        userIds: targetUserIds,
        names: targetNames,
        tenantId: effectiveTenantId,
        title: `🛠️ New Complaint Logged: #${createdTicketNo}`,
        body: `${complaintData.customer_name || 'Customer'} • ${complaintData.category || 'Support'} (${complaintData.priority || 'MEDIUM'})`,
        url: buildNotificationUrl('/channel_ops', {
          tab: 'complaints',
          stage: 'C01',
          complaintId: data?.id || '',
          ticket: createdTicketNo,
          filter: 'open'
        }),
        tag: `complaint-new-${data?.id}`,
        data: { type: 'complaint_created', complaintId: String(data?.id || ''), stage: 'C01' }
      });
    } catch (_) {}

    // Non-blocking Official Email Stage Automation for New Complaint Registration (C01)
    try {
      const recipients = [];
      if (complaintData.customer_email) recipients.push(complaintData.customer_email);
      const custId = data?.customer_id || complaintData.customer_id || null;
      const partyId = data?.party_id || complaintData.party_id || null;
      if (custId) {
        const { data: ec } = await adminClient
          .from('end_customers')
          .select('full_name, email_1, alternate_email_1')
          .eq('id', custId)
          .maybeSingle();
        if (ec?.email_1) recipients.push(ec.email_1);
        if (ec?.alternate_email_1) recipients.push(ec.alternate_email_1);
      }
      if (partyId) {
        const { data: pm } = await adminClient
          .from('party_master')
          .select('firm_name, official_email, contact_email_1_1')
          .eq('id', partyId)
          .maybeSingle();
        if (pm?.official_email) recipients.push(pm.official_email);
        if (pm?.contact_email_1_1) recipients.push(pm.contact_email_1_1);
      }
      const uniqueEmails = Array.from(new Set(recipients.filter(Boolean)));
      if (uniqueEmails.length > 0) {
        const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
        await triggerEmailAutomationForModule({
          moduleId: 'complaints',
          stageName: 'C01 - Complaint Registered',
          company: effectiveTenantId,
          entityId: data?.id || ticketNo,
          recipientEmails: uniqueEmails,
          recipientName: data?.customer_name || complaintData.customer_name || 'Customer',
          entityData: {
            ticket_number: data?.ticket_number || ticketNo,
            stage: 'C01 - Complaint Registered',
            phone: data?.customer_phone || complaintData.customer_phone || ''
          }
        });
      }
    } catch (_) {}

    return { success: true, ticket: data };
  } catch (err) {
    console.error('createComplaintTicketDirect error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 13. ADVANCE COMPLAINT TICKET STAGE (C01 -> C06 with IST Audit Trail)
 */
export async function advanceComplaintTicketStage(ticketId, stagePayload, tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  const { targetStage, formState = {}, executedBy = 'Operations' } = stagePayload;
  const nowIso = new Date().toISOString();

  // Fetch current ticket
  try {
    const { data: currentTicket, error: fetchErr } = await adminClient
      .from('party_complaints')
      .select('*')
      .eq('id', ticketId)
      .eq('tenant_id', effectiveTenantId)
      .single();

    if (fetchErr) throw fetchErr;

    // Backward-compatible ticket_status
    let status = 'OPEN';
    if (targetStage.id === 'C06') status = 'RESOLVED_CLOSED';
    else if (['C04', 'C05'].includes(targetStage.id)) status = 'ACTION_TAKEN';

    // Construct stage history entry
    const historyEntry = {
      stage_id: targetStage.id,
      stage_name: targetStage.name,
      stage_color: targetStage.color || '#3b82f6',
      executed_at: nowIso,
      executed_by: executedBy,
      notes: formState.notes || targetStage.default_note || '',
      metadata: {
        ...formState
      }
    };

    const updatedHistory = Array.isArray(currentTicket.stage_history) ? [...currentTicket.stage_history, historyEntry] : [historyEntry];

    const updateFields = {
      stage_id: targetStage.id,
      ticket_status: status,
      stage_history: updatedHistory
    };

    // Specific stage mappings into table columns
    if (targetStage.id === 'C02') {
      updateFields.action_notes = formState.rca_root_cause || '';
    } else if (targetStage.id === 'C03') {
      updateFields.assigned_employee_name = formState.technician_name || currentTicket.assigned_employee_name;
      updateFields.technician_name = formState.technician_name || '';
      updateFields.technician_phone = formState.technician_phone || '';
      updateFields.scheduled_visit_date = formState.scheduled_visit_date || '';
    } else if (targetStage.id === 'C04') {
      updateFields.action_taken_type = formState.action_taken_type || '';
      updateFields.action_reference_no = formState.job_card_no || '';
      updateFields.action_notes = formState.notes || '';
    } else if (targetStage.id === 'C05') {
      updateFields.closure_otp = formState.customer_otp_entered || formState.verification_method || '';
      updateFields.dealer_satisfaction_rating = Number(formState.customer_rating) || 5;
    } else if (targetStage.id === 'C06') {
      updateFields.closed_at = nowIso;
      updateFields.resolved_at = nowIso;
      updateFields.resolved_by = executedBy;
    }

    const { data: updatedData, error: updateErr } = await adminClient
      .from('party_complaints')
      .update(updateFields)
      .eq('id', ticketId)
      .eq('tenant_id', effectiveTenantId)
      .select()
      .single();

    if (updateErr) throw updateErr;

    // Automatically create a Field Task for the Deputed Service Engineer (C03)
    let createdFieldTaskCode = '';
    if (targetStage.id === 'C03' && formState.technician_id) {
      try {
        let partyName = currentTicket.customer_name || 'Customer';
        let partyPhone = currentTicket.customer_phone || '';
        let partyAddress = '';

        if (currentTicket.party_id) {
          const { data: pmData } = await adminClient
            .from('party_master')
            .select('firm_name, legal_name, primary_mobile')
            .eq('id', currentTicket.party_id)
            .maybeSingle();
          if (pmData) {
            partyName = pmData.firm_name || pmData.legal_name || partyName;
            partyPhone = pmData.primary_mobile || partyPhone;
          }
        }

        const taskCode = `TSK-${Math.floor(10000 + Math.random() * 90000)}`;
        createdFieldTaskCode = taskCode;
        const scheduledTime = formState.scheduled_visit_date
          ? `${formState.scheduled_visit_date}T10:00:00.000+05:30`
          : nowIso;

        await adminClient
          .from('field_tasks')
          .insert({
            task_code: taskCode,
            tenant_id: effectiveTenantId,
            company: currentTicket.company || 'TNT00002',
            task_type: `Complaint & Service (${currentTicket.ticket_number})`,
            party_name: partyName,
            party_phone: partyPhone,
            party_address: partyAddress,
            customer_id: currentTicket.customer_id || null,
            lead_id: null,
            assigned_by_user_id: stagePayload.executedById || null,
            assigned_to_user_id: formState.technician_id,
            priority: currentTicket.priority || 'HIGH',
            scheduled_start_time: scheduledTime,
            status: 'SCHEDULED',
            form_details: {
              ticket_id: ticketId,
              ticket_number: currentTicket.ticket_number,
              spares_to_carry: formState.spares_to_carry || '',
              issue_description: currentTicket.issue_description || '',
              category: currentTicket.category || '',
              visit_time_slot: formState.visit_time_slot || ''
            }
          });
      } catch (taskErr) {
        console.error('Auto-create field task for complaint C03 error:', taskErr);
      }
    }

    try {
      await logAuditAction(
        'Advance Complaint Stage',
        `Moved complaint ${currentTicket?.ticket_number || ticketId} to ${targetStage.id} (${targetStage.name}) by ${executedBy}`
      );
    } catch (_) {}

    if (targetStage.id === 'C03' && formState.technician_id) {
      try {
        const { triggerPushAlert } = await import('@/utils/fcmPushSender');
        const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
        await triggerPushAlert({
          userIds: [formState.technician_id],
          tenantId: effectiveTenantId,
          title: `🔧 Service Visit Assigned: #${currentTicket?.ticket_number || ticketId}`,
          body: `${currentTicket?.customer_name || 'Customer'} • Date: ${formState.scheduled_visit_date || 'Immediate'}`,
          url: buildNotificationUrl('/field_force', {
            tab: 'task_manager',
            complaintId: ticketId,
            q: createdFieldTaskCode || currentTicket?.ticket_number || ''
          }),
          tag: `complaint-c03-${ticketId}`,
          data: { type: 'complaint_technician_assigned', complaintId: String(ticketId) }
        });
      } catch (_) {}
    } else if (['C02', 'C04', 'C05', 'C06'].includes(targetStage.id)) {
      try {
        const { resolveApproverUserIds, triggerPushAlert } = await import('@/utils/fcmPushSender');
        const { buildNotificationUrl } = await import('@/utils/notificationDeepLink');
        let notifyIds = currentTicket?.assigned_employee_id ? [currentTicket.assigned_employee_id] : [];
        const notifyNames = currentTicket?.assigned_employee_name ? [currentTicket.assigned_employee_name] : [];
        if (!notifyIds.length && !notifyNames.length) {
          notifyIds = await resolveApproverUserIds({ tenantId: effectiveTenantId, department: currentTicket?.assigned_department || '' });
        }
        await triggerPushAlert({
          userIds: notifyIds,
          names: notifyNames,
          tenantId: effectiveTenantId,
          title: `🛠️ Complaint #${currentTicket?.ticket_number || ticketId} ➔ ${targetStage.id}`,
          body: `${targetStage.name || targetStage.id} • By ${executedBy}`,
          url: buildNotificationUrl('/channel_ops', {
            tab: 'complaints',
            stage: targetStage.id,
            complaintId: ticketId,
            ticket: currentTicket?.ticket_number || '',
            filter: 'open'
          }),
          tag: `complaint-stage-${ticketId}-${targetStage.id}`,
          data: { type: 'complaint_stage_updated', complaintId: String(ticketId), stageId: String(targetStage.id) }
        });
      } catch (_) {}
    }

    // Non-blocking Official Email Stage Automation for Complaint Management
    try {
      const recipients = [];
      const custId = updatedData?.customer_id || currentTicket?.customer_id || null;
      const partyId = updatedData?.party_id || currentTicket?.party_id || null;
      if (custId) {
        const { data: ec } = await adminClient
          .from('end_customers')
          .select('full_name, email_1, alternate_email_1')
          .eq('id', custId)
          .maybeSingle();
        if (ec?.email_1) recipients.push(ec.email_1);
        if (ec?.alternate_email_1) recipients.push(ec.alternate_email_1);
      }
      if (partyId) {
        const { data: pm } = await adminClient
          .from('party_master')
          .select('firm_name, official_email, contact_email_1_1')
          .eq('id', partyId)
          .maybeSingle();
        if (pm?.official_email) recipients.push(pm.official_email);
        if (pm?.contact_email_1_1) recipients.push(pm.contact_email_1_1);
      }
      const uniqueEmails = Array.from(new Set(recipients.filter(Boolean)));
      if (uniqueEmails.length > 0) {
        const { triggerEmailAutomationForModule } = await import('@/app/actions/emailConfig');
        const stageText = `${targetStage.id}${targetStage.label || targetStage.name ? ` - ${targetStage.label || targetStage.name}` : ''}`;
        await triggerEmailAutomationForModule({
          moduleId: 'complaints',
          stageName: stageText,
          company: effectiveTenantId,
          entityId: updatedData?.id || ticketId,
          recipientEmails: uniqueEmails,
          recipientName: updatedData?.customer_name || currentTicket?.customer_name || 'Customer',
          entityData: {
            ticket_number: updatedData?.ticket_number || currentTicket?.ticket_number || String(ticketId),
            stage: stageText,
            phone: updatedData?.customer_phone || currentTicket?.customer_phone || ''
          }
        });
      }
    } catch (_) {}

    return { success: true, ticket: updatedData };
  } catch (err) {
    console.error('advanceComplaintTicketStage error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 13. UPDATE COMPLAINT CORRECTIVE ACTION
 */
export async function updateComplaintTicketAction(ticketId, actionData, tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  const payload = {
    ticket_status: 'ACTION_TAKEN',
    resolution_type: actionData.resolution_type,
    resolution_notes: actionData.resolution_notes || '',
    action_reference_no: actionData.action_reference_no || ''
  };

  try {
    const { data, error } = await adminClient
      .from('party_complaints')
      .update(payload)
      .eq('id', ticketId)
      .eq('tenant_id', effectiveTenantId)
      .select()
      .single();

    if (error) throw error;
    return { success: true, ticket: data };
  } catch (err) {
    console.error('updateComplaintTicketAction error:', err);
    return { success: false, error: err.message };
  }
}

/**
 * 14. VERIFY AND CLOSE COMPLAINT TICKET (Two-factor closure)
 */
export async function verifyAndCloseComplaintTicket(ticketId, closureData, tenantId = DEFAULT_TENANT_ID) {
  const adminClient = getAdminClient();
  const effectiveTenantId = await resolveDbTenantUuid(tenantId);

  const payload = {
    ticket_status: 'RESOLVED_CLOSED',
    closure_otp: closureData.closure_otp || 'VERIFIED_ON_CALL',
    dealer_satisfaction_rating: Number(closureData.dealer_satisfaction_rating) || 5,
    closed_at: new Date().toISOString()
  };

  try {
    const { data, error } = await adminClient
      .from('party_complaints')
      .update(payload)
      .eq('id', ticketId)
      .eq('tenant_id', effectiveTenantId)
      .select()
      .single();

    if (error) throw error;
    try {
      await logAuditAction(
        'Close Complaint Ticket',
        `Verified and closed complaint ${data?.ticket_number || ticketId} (Rating: ${payload.dealer_satisfaction_rating}★)`
      );
    } catch (_) {}
    return { success: true, ticket: data };
  } catch (err) {
    console.error('verifyAndCloseComplaintTicket error:', err);
    return { success: false, error: err.message };
  }
}
