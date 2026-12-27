import { NextResponse } from 'next/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { evaluateLifecycleState, DEFAULT_LIFECYCLE_POLICY, getDueReminderOffset } from '@/lib/saasLifecycle';
import { istDateKey } from '@/lib/saasMoney';
import { reconcileAndSettleCashfreeOrder } from '@/lib/cashfreeSettlement';
import { getCashfreeConfigStatus, fetchCashfreeRefunds } from '@/lib/cashfree';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}

/**
 * Daily IST SaaS Lifecycle, Reminder & Gateway Reconciliation Cron.
 * Secured strictly via CRON_SECRET / INTERNAL_CRON_SECRET.
 * Never silently deletes tenant data, deactivates employees or charges cards.
 */
export async function GET(request) {
  try {
    const expectedSecret = process.env.CRON_SECRET || process.env.INTERNAL_CRON_SECRET || '';
    if (!expectedSecret) {
      return NextResponse.json({ success: false, error: 'Cron secret is not configured.' }, { status: 500 });
    }
    const authHeader = request.headers.get('authorization') || '';
    const token = authHeader.replace(/^Bearer\s+/i, '').trim() || request.headers.get('x-cron-secret') || '';
    if (token !== expectedSecret) {
      return NextResponse.json({ success: false, error: 'Unauthorized cron trigger.' }, { status: 401 });
    }

    const dryRun = String(process.env.SAAS_M3_CRON_DRY_RUN || '').toLowerCase() === 'true';
    const admin = getAdminClient();
    const now = new Date();
    const nowIso = now.toISOString();
    const todayIst = istDateKey(now);

    const summary = {
      dryRun,
      dateIST: todayIst,
      expiredQuotes: 0,
      remindersLogged: 0,
      reconciledOrders: 0,
      scheduledChangesChecked: 0,
      scheduledChangesApplied: 0,
      errors: [],
    };

    if(!dryRun) {
      for(const [status,limit] of [['EXPIRING',new Date(now.getTime()+86400000).toISOString()],['EXPIRED',nowIso]]) {
        const result=await admin.from('saas_trial_records').update({status,updated_at:nowIso})
          .in('status',status==='EXPIRING'?['ACTIVE']:['ACTIVE','EXPIRING']).lte('expires_at',limit);
        if(result.error && !['42P01','PGRST205'].includes(result.error.code)) throw result.error;
      }
    }
    // 1. Load configurable lifecycle policy (fallback safely if migration 84 pending)
    let policy = DEFAULT_LIFECYCLE_POLICY;
    const { data: policyRow } = await admin
      .from('saas_lifecycle_policies')
      .select('*')
      .eq('id', 'DEFAULT')
      .maybeSingle();
    if (policyRow) policy = { ...DEFAULT_LIFECYCLE_POLICY, ...policyRow };

    // 2. Expire stale QUOTED checkouts past expires_at
    const { data: staleCheckouts, error: staleErr } = await admin
      .from('saas_checkouts')
      .select('id')
      .eq('status', 'QUOTED')
      .lt('expires_at', nowIso)
      .limit(200);
    if (!staleErr && Array.isArray(staleCheckouts) && staleCheckouts.length > 0) {
      summary.expiredQuotes = staleCheckouts.length;
      if (!dryRun) {
        await admin
          .from('saas_checkouts')
          .update({ status: 'EXPIRED', updated_at: nowIso })
          .eq('status','QUOTED').in('id', staleCheckouts.map(c => c.id));
      }
    }

    // 3. Evaluate tenant lifecycle & log deduplicated reminder offsets (LOG_ONLY unless notifications enabled)
    const { data: tenants } = await admin
      .from('tenants')
      .select('id,tenant_code,name,status')
      .not('status', 'in', '(ARCHIVED,DELETED)');

    for (const tenant of tenants || []) {
      const { data: sub } = await admin
        .from('tenant_subscriptions')
        .select('status,valid_until')
        .eq('tenant_id', tenant.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!sub?.valid_until) continue;

      const lifecycle = evaluateLifecycleState({
        tenantStatus: tenant.status,
        subscriptionStatus: sub.status,
        validUntil: sub.valid_until,
        policy,
        now,
      });

      const offset = getDueReminderOffset(lifecycle.daysRemaining, [...policy.reminder_offsets_days, policy.auto_generate_renewal_days_before]);
      if (offset !== null && !['SUSPENDED','CANCELLED'].includes(lifecycle.state)) {
        const expiryDate = istDateKey(sub.valid_until);
        if (!dryRun) {
          const { error: remErr } = await admin.from('saas_renewal_reminders').insert({
            tenant_id: tenant.id,
            cycle_expiry_date: expiryDate,
            offset_days: offset,
            channel: policy.reminder_notifications_enabled ? 'IN_APP' : 'LOG_ONLY',
            status: 'LOGGED',
            note: `Lifecycle state: ${lifecycle.state} (${lifecycle.daysRemaining}d remaining)`,
          });
          if (!remErr) summary.remindersLogged += 1;
          else if (remErr.code !== '23505') summary.errors.push(remErr.message);
        } else {
          summary.remindersLogged += 1;
        }
      }
    }

    // 4. Reconcile stuck Cashfree CREATED/PENDING orders (last 72h, only when Cashfree configured)
    if (getCashfreeConfigStatus().configured && !dryRun) {
      // Retry read-only provider checks if the refund webhook was delayed.
      const pending=await admin.from('saas_refunds').select('gateway_order_id,refund_id,refund_amount_paise')
        .in('status',['PENDING','REQUESTED']).eq('refund_mode','GATEWAY').order('updated_at').limit(15);
      if(pending.error) summary.errors.push('Refund lookup failed.');
      for(const row of pending.data||[]){
        try{
          const {data:g,error}=await admin.from('payment_gateway_orders').select('merchant_order_id').eq('id',row.gateway_order_id).single();
          if(error) throw error;
          const refunds=await fetchCashfreeRefunds(g.merchant_order_id);
          const refund=(Array.isArray(refunds)?refunds:refunds.data||[]).find(r=>r.refund_id===row.refund_id);
          if(!refund) {summary.errors.push('Review unresolved refund '+row.refund_id);continue;}
          const args={p_order:g.merchant_order_id,p_ref:row.refund_id,p_gateway:refund};
          const success=refund.refund_status==='SUCCESS';
          if(success && ((refund.refund_currency||refund.order_currency)!=='INR' ||
             Math.round(Number(refund.refund_amount)*100)!==Number(row.refund_amount_paise))) throw new Error('Verify refund amount or currency.');
          const saved=success ? await admin.rpc('saas_record_refund',{...args,p_checkout:null,p_amount:row.refund_amount_paise,p_actor:null,p_reason:'Provider reconciliation'})
            : await admin.rpc('saas_update_refund_status',args);
          if(saved.error) throw saved.error;
        }catch{summary.errors.push('Unable to reconcile '+row.refund_id);}
      }
      const cutoff = new Date(now.getTime() - 72 * 3600_000).toISOString();
      const { data: openOrders } = await admin
        .from('payment_gateway_orders')
        .select('merchant_order_id')
        .in('status', ['CREATED', 'PENDING'])
        .gte('created_at', cutoff)
        .order('created_at', { ascending: true })
        .limit(25);
      for (const order of openOrders || []) {
        try {
          await reconcileAndSettleCashfreeOrder(admin, { merchantOrderId: order.merchant_order_id });
          summary.reconciledOrders += 1;
        } catch (err) {
          summary.errors.push(`${order.merchant_order_id}: ${err?.message || 'reconcile failed'}`);
        }
      }
    }

    // 5. Inspect due scheduled downgrades/cancellations (never delete branches/data)
    const { data: dueChanges, error: dueError } = await admin
      .from('saas_scheduled_changes')
      .select('id,tenant_id,change_kind')
      .in('status', ['SCHEDULED','BLOCKED_CAPACITY']).order('updated_at')
      .lte('effective_at', nowIso)
      .limit(50);
    if (dueError && !['42P01','PGRST205'].includes(dueError.code)) throw dueError;
    summary.scheduledChangesChecked = (dueChanges || []).length;
    if (!dryRun) for (const job of dueChanges || []) {
      const {data,error}=await admin.rpc('saas_apply_due_term',{p_id:job.id});
      if (error) summary.errors.push(error.message);
      else if (data==='APPLIED') summary.scheduledChangesApplied++;
      else summary.errors.push(job.id+' · '+data);
    }

    return NextResponse.json({ success: true, ...summary }, { status: 200, headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return NextResponse.json({ success: false, error: err?.message || 'Lifecycle cron failed' }, { status: 500 });
  }
}
