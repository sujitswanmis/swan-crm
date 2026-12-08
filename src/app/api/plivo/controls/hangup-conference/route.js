import { NextResponse } from 'next/server';
import plivo from 'plivo';
import { createClient } from '@supabase/supabase-js';
import { isConsultationSession, openConsultation, endConsultation } from '@/lib/plivoConsultation';
import {
  requireAuthenticatedUser,
  assertCanControlPlivoRoom,
  assertSameTenantOrMaster,
  authErrorResponse,
  AuthGuardError,
} from '@/lib/serverAuthGuard';

function canControlOtherAgents(actor) {
  if (!actor) return false;
  if (actor.isMaster || actor.isAdmin) return true;
  const mod = actor.roleRow?.module_access;
  return Boolean(
    mod &&
    typeof mod === 'object' &&
    (mod.calladmin === true ||
      mod.calladmin?.view === true ||
      mod.calladmin?.agents?.view === true)
  );
}

export async function POST(req) {
  try {
    const actor = await requireAuthenticatedUser();
    const body = await req.json().catch(() => null);
    const { roomName, agentId } = body || {};
    if (!roomName && !agentId) {
       return NextResponse.json({ error: 'Missing roomName or agentId' }, { status: 400 });
    }

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    if (roomName) {
      await assertCanControlPlivoRoom(actor, roomName);
    } else if (agentId) {
      const { data: targetAgent } = await adminClient
        .from('call_agents')
        .select('id, user_id, tenant_id, company')
        .eq('id', agentId)
        .maybeSingle();

      if (targetAgent && targetAgent.user_id !== actor.user.id) {
        if (!canControlOtherAgents(actor)) {
          throw new AuthGuardError(403, 'You are not authorized to end another agent call.');
        }
        assertSameTenantOrMaster(actor, targetAgent.tenant_id || '', targetAgent.company || '');
      }
    }

    // 1. Fetch current session to preserve any customer-side termination cause
    let fetchQuery = adminClient.from('call_sessions').select('*');
    if (roomName) {
      fetchQuery = fetchQuery.eq('room_name', roomName);
    } else {
      fetchQuery = fetchQuery.eq('agent_id', agentId).in('status', ['initiated', 'ringing', 'agent_answered', 'connected', 'customer_ringing']);
    }
    const { data: session } = await fetchQuery.order('created_at', { ascending: false }).limit(1).maybeSingle();

    if (!roomName && session?.room_name) {
      await assertCanControlPlivoRoom(actor, session.room_name);
    }

    if (isConsultationSession(session)) {
      const ctx = await openConsultation(session.room_name, actor.user.id);
      await endConsultation(ctx, 'agent_hangup');
      return NextResponse.json({ success: true });
    }

    const endTime = new Date();
    const preserveCause = session?.hangup_cause && !['agent_hangup', 'failed', 'initiated'].includes(session.hangup_cause);
    const hangupCause = preserveCause ? session.hangup_cause : 'agent_hangup';
    const hangupSource = preserveCause ? (session.hangup_source || 'customer_leg') : 'agent';

    if (session) {
      await adminClient.from('call_sessions').update({
        status: 'ended',
        hangup_cause: hangupCause,
        hangup_source: hangupSource,
        end_time: endTime.toISOString()
      }).eq('id', session.id).in('status', ['initiated', 'ringing', 'agent_answered', 'customer_ringing', 'connected']);
    }

    const targetRoom = roomName || session?.room_name;

    // 2. Finish Plivo cleanup before the serverless request exits. The browser
    // already returns to the dialpad immediately without awaiting this fetch.
    const client = new plivo.Client(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN);
    try {
      if (targetRoom) await client.conferences.hangup(targetRoom);
    } catch (confErr) {
      console.log('Controls API: Conference hangup status:', confErr.message);
    }

    if (session?.agent_call_uuid) {
      try { await client.calls.hangup(session.agent_call_uuid); } catch (_e) {}
    }

    if (session?.customer_call_uuid) {
      try {
        await client.calls.cancel(session.customer_call_uuid);
      } catch (_cancelErr) {
        try { await client.calls.hangup(session.customer_call_uuid); }
        catch (hangupErr) { console.error('Controls API: Customer hangup error:', hangupErr.message); }
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return authErrorResponse(error);
    }
    console.error('Hangup conference error:', error);
    return NextResponse.json({ error: 'Failed to end call conference' }, { status: 500 });
  }
}
