import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import plivo from 'plivo';
import { categorizeHangupCause } from '@/app/api/plivo/utils';
import { isConsultationSession, loadConsultation, consultationView } from '@/lib/plivoConsultation';
import {
  requireAuthenticatedUser,
  assertCanControlPlivoRoom,
  assertSameTenantOrMaster,
  authErrorResponse,
  AuthGuardError,
} from '@/lib/serverAuthGuard';

const ALLOWED_AGENT_STATUSES = new Set([
  'online',
  'available',
  'busy',
  'in_call',
  'offline',
  'idle',
  'paused',
  'away',
  'ready',
  'on_call',
]);

function canManageOtherAgents(actor) {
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

async function assertCanManageTargetAgent(actor, adminClient, agentId, { requireFound = false, unauthorizedMessage }) {
  const { data: targetAgent, error } = await adminClient
    .from('call_agents')
    .select('id, user_id')
    .eq('id', agentId)
    .maybeSingle();

  if (error) {
    throw error;
  }
  if (!targetAgent) {
    return requireFound ? { notFound: true, targetAgent: null } : { notFound: false, targetAgent: null };
  }

  if (targetAgent.user_id !== actor.user.id) {
    if (!canManageOtherAgents(actor)) {
      throw new AuthGuardError(403, unauthorizedMessage);
    }
    let targetTenantId = '';
    let targetCompany = '';
    if (targetAgent.user_id) {
      const { data: targetRole } = await adminClient
        .from('user_roles')
        .select('tenant_id, company, module_access')
        .eq('user_id', targetAgent.user_id)
        .maybeSingle();
      targetTenantId = targetRole?.tenant_id || targetRole?.module_access?._tenantId || '';
      targetCompany = targetRole?.company || '';
    }
    assertSameTenantOrMaster(actor, targetTenantId, targetCompany);
  }

  return { notFound: false, targetAgent };
}

async function callFailureDetails(db, session) {
  const browserFailure = session.hangup_cause === 'agent_unavailable' &&
    session.calling_mode === 'browser_webrtc' && session.call_direction !== 'inbound' && !session.agent_answer_time;
  if (session.customer_answer_time || (!browserFailure && !['setup_error', 'capacity_error', 'network_error', 'agent_dial_error'].includes(session.hangup_cause))) return null;
  let events = [];
  try {
    const result = await db.from('call_events').select('raw_payload').eq('room_name', session.room_name)
      .in('event_type', browserFailure ? ['plivo_agent_failed', 'plivo_agent_no-answer'] :
        ['dial_action', 'plivo_agent_completed', 'plivo_agent_failed', 'plivo_customer_completed', 'plivo_customer_failed']).order('created_at', { ascending: false }).limit(8)
      .abortSignal(AbortSignal.timeout(1500));
    if (!result.error) events = result.data || [];
  } catch { /* Diagnostic lookup must never block the existing end-call recovery. */ }
  const names = [session.hangup_source || ''];
  const codes = [];
  for (const event of events) {
    const payload = event.raw_payload || {};
    for (const key of ['DialBLegHangupCause', 'DialBLegHangupCauseName', 'DialHangupCause', 'HangupCause', 'HangupCauseName']) names.push(String(payload[key] || ''));
    for (const key of ['DialBLegHangupCauseCode', 'DialHangupCauseCode', 'HangupCauseCode']) if (payload[key]) codes.push(Number(payload[key]));
  }
  const reason = names.join(' ').toLowerCase();
  if (browserFailure) {
    if (codes.includes(2020) || /endpoint[ _-]+not[ _-]+registered/.test(reason)) {
      return { code: 'ENDPOINT_NOT_REGISTERED', message: 'Plivo could not reach your Softphone. Check registration before calling again.' };
    }
    if (codes.includes(6010)) return { code: 'AGENT_TIMEOUT', message: 'Your Softphone did not answer in time. The customer was not dialed.' };
    return { code: 'AGENT_UNAVAILABLE', message: 'Your browser Softphone was unavailable. Check the connection and try again.' };
  }
  // Only fixed public descriptions leave the server: never echo provider URLs,
  // SIP headers, credentials or the raw webhook/error payload into the popup.
  if (/unknown[\s_-]+caller[\s_-]+id/.test(reason) || codes.includes(3030)) return { code: 'PLIVO_UNKNOWN_CALLER_ID', message: 'Selected caller ID is not authorized for this calling account. Check Telephony & Seats.' };
  if (/answer.?url|redirect url|webhook/.test(reason) || codes.some(code => [7011, 7014].includes(code))) return { code: 'WEBHOOK_UNAVAILABLE', message: 'The public calling webhook could not be reached. Check the configured HTTPS URL.' };
  if (/answer xml|invalid xml/.test(reason) || codes.includes(8011)) return { code: 'INVALID_ANSWER_XML', message: 'The calling provider rejected the answer instructions. Ask the calling administrator to check the webhook.' };
  if (/insufficient (?:calling |account )?(?:balance|funds|credits?)|(?:balance|credits?) (?:is )?(?:too low|insufficient|exhausted)|not enough (?:credits?|balance)/i.test(reason)) return { code: 'CALLING_BALANCE', message: 'Cloud Calling wallet balance insufficient. Please recharge.' };
  if (/payment required|status code 402\b/.test(reason)) return { code: 'PAYMENT_REQUIRED', message: 'Calling provider requires payment (402). Check the Cloud Calling wallet and billing.' };
  if (session.hangup_cause === 'capacity_error') return { code: 'CALL_CAPACITY', message: 'The provider call limit was reached. Check calling capacity and try again.' };
  if (session.hangup_cause === 'network_error') return { code: 'CALL_NETWORK_ERROR', message: 'The provider reported a network or routing failure. Please try again.' };
  return { code: 'CALL_SETUP_ERROR', message: 'Call setup could not be confirmed. Check this tenant’s calling settings.' };
}

export async function GET(req) {
  try {
    const actor = await requireAuthenticatedUser();
    const url = new URL(req.url);
    const room = url.searchParams.get('room');
    const agentId = url.searchParams.get('agent_id');

    if (!room && !agentId) {
      return NextResponse.json({ error: 'Missing room or agent_id' }, { status: 400 });
    }

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    if (room) {
      await assertCanControlPlivoRoom(actor, room);
    } else if (agentId) {
      await assertCanManageTargetAgent(actor, adminClient, agentId, {
        requireFound: false,
        unauthorizedMessage: 'You are not authorized to view another agent call session.',
      });
    }

    let query = adminClient.from('call_sessions').select('*');
    if (room) {
      query = query.eq('room_name', room);
    } else {
      // When room is not provided, only search for currently active/ongoing sessions for this agent
      query = query.eq('agent_id', agentId)
        .in('status', ['initiated', 'ringing', 'customer_ringing', 'agent_answered', 'connected'])
        .order('created_at', { ascending: false })
        .limit(1);
    }

    const { data: sessionData, error } = await query.maybeSingle();

    if (error || !sessionData) {
      return NextResponse.json({ activeSession: null }, {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
          'Pragma': 'no-cache'
        }
      });
    }

    let session = sessionData;
    if (isConsultationSession(session)) {
      // Native MPC state is reconciled by the consultation controls/callbacks.
      // A transferred customer's CDR is not evidence that this MPC ended.
      const ended = ['ended', 'failed'].includes(session.status);
      const connected = !ended && (session.status === 'connected' || !!session.customer_answer_time);
      const row = ended ? null : await loadConsultation(adminClient, session.id);
      return NextResponse.json({ activeSession: session, consultation: consultationView(row),
        isConnected: connected, customerAnswered: connected, isEnded: ended,
        status: session.status, hangupCause: session.hangup_cause,
        customerAnswerTime: session.customer_answer_time, agentAnswerTime: session.agent_answer_time,
      }, {
        headers: { 'Cache-Control': 'no-store, no-cache, must-revalidate', 'Pragma': 'no-cache' },
      });
    }
    let isConnected = session.status === 'connected' || !!session.customer_answer_time;
    let isEnded = session.status === 'ended' || session.status === 'failed';
    let conferenceChecked = !session.agent_answer_time || !session.conference_name;

    // Dial calls have no conference until the answered legs are transferred.
    // Recover a missed Dial action callback from the customer's CDR.
    if (!isEnded && !session.conference_name && session.customer_call_uuid && session.agent_answer_time) {
      try {
        const client = new plivo.Client(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN);
        const customerCall = await client.calls.get(session.customer_call_uuid);
        if (customerCall?.endTime) {
          const answeredAt = session.customer_answer_time || customerCall.answerTime || null;
          const cause = answeredAt
            ? 'customer_hangup'
            : categorizeHangupCause('', customerCall.hangupCauseName, customerCall.hangupSource, 0, false, customerCall.hangupCauseCode);
          const { data: endedRows } = await adminClient.from('call_sessions').update({
            status: 'ended',
            hangup_cause: cause,
            hangup_source: customerCall.hangupSource || 'Plivo',
            end_time: new Date(customerCall.endTime).toISOString()
          }).eq('id', session.id).is('conference_name', null)
            .in('status', ['initiated', 'ringing', 'agent_answered', 'customer_ringing', 'connected']).select('id');
          if (endedRows?.length) {
            isEnded = true;
            session.status = 'ended';
            session.hangup_cause = cause;
            session.hangup_source = customerCall.hangupSource || 'Plivo';
            if (session.agent_call_uuid) {
              try { await client.calls.hangup(session.agent_call_uuid); } catch (_error) {}
            }
          }
        }
      } catch (_error) {}
    }

    // Fast active check: If agent is waiting in conference, check customer leg status in real time
    if (!isConnected && !isEnded && session.conference_name && session.agent_answer_time) {
      try {
        const client = new plivo.Client(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN);

        // 1. Instant check: Did customer call terminate (decline, switched off, busy, reject)?
        if (session.customer_call_uuid) {
          try {
            const custCall = await client.calls.get(session.customer_call_uuid);
            if (custCall && (custCall.endTime || custCall.hangupCauseName)) {
              const ringSec = session.agent_answer_time
                ? Math.max(0, Math.floor((Date.now() - new Date(session.agent_answer_time).getTime()) / 1000))
                : 0;
              const cause = categorizeHangupCause('', custCall.hangupCauseName, custCall.hangupSource, ringSec, false, custCall.hangupCauseCode);
              const source = custCall.hangupSource || 'Carrier';
              const { data: endedRows } = await adminClient
                .from('call_sessions')
                .update({
                  status: 'ended',
                  hangup_cause: cause,
                  hangup_source: source,
                  end_time: new Date().toISOString()
                })
                .eq('id', session.id)
                .in('status', ['initiated', 'ringing', 'customer_ringing', 'agent_answered'])
                .select('id');
              if (endedRows?.length) {
                isEnded = true;
                session.status = 'ended';
                session.hangup_cause = cause;
                session.hangup_source = source;
                try { await client.conferences.hangup(session.conference_name); } catch (_e) {}
                if (session.agent_call_uuid) {
                  try { await client.calls.hangup(session.agent_call_uuid); } catch (_e) {}
                }
              } else {
                const { data: latest } = await adminClient.from('call_sessions').select('*').eq('id', session.id).maybeSingle();
                if (latest) {
                  session = latest;
                  isConnected = latest.status === 'connected' || !!latest.customer_answer_time;
                  isEnded = latest.status === 'ended' || latest.status === 'failed';
                }
              }
            }
          } catch (_callErr) {}
        }

        // 2. If customer hasn't terminated, check conference bridge for pickup
        if (!isEnded) {
          const conf = await client.conferences.get(session.conference_name);
          conferenceChecked = true;
          const members = conf?.members || [];

          if (members.length >= 2) {
            // Customer has entered the conference! Mark connected immediately
            isConnected = true;
            const nowIso = new Date().toISOString();
            session.status = 'connected';
            session.customer_answer_time = session.customer_answer_time || nowIso;

            await adminClient
              .from('call_sessions')
              .update({
                status: 'connected',
                customer_answer_time: session.customer_answer_time
              })
              .eq('id', session.id)
              .in('status', ['initiated', 'ringing', 'customer_ringing', 'agent_answered']);
          }
        }
      } catch (confErr) {
        // A missing conference can safely age out; a transient API failure
        // cannot prove that a live conference has ended.
        if (confErr?.statusCode === 404 || /not found|\b404\b/i.test(confErr?.message || '')) {
          conferenceChecked = true;
        }
      }
    }

    // Recover from lost webhooks only after checking the live customer leg and
    // conference membership. Elapsed time alone is not a no-answer reason.
    if (!isConnected && !isEnded && ['initiated', 'ringing', 'customer_ringing', 'agent_answered'].includes(session.status)) {
      const waitingSince = session.agent_answer_time || session.created_at || session.start_time;
      const ageMs = Date.now() - new Date(waitingSince).getTime();
      if (conferenceChecked && ageMs > (session.agent_answer_time ? 55000 : 45000)) {
        isEnded = true;
        session.status = 'ended';
        session.hangup_cause = session.hangup_cause || 'failed';
        const { data: expiredRows } = await adminClient.from('call_sessions').update({
          status: 'ended',
          hangup_cause: session.hangup_cause,
          end_time: new Date().toISOString()
        }).eq('id', session.id).in('status', ['initiated', 'ringing', 'customer_ringing', 'agent_answered']).select('id');
        if (!expiredRows?.length) {
          const { data: latest } = await adminClient.from('call_sessions').select('*').eq('id', session.id).maybeSingle();
          if (latest) {
            session = latest;
            isConnected = latest.status === 'connected' || !!latest.customer_answer_time;
            isEnded = latest.status === 'ended' || latest.status === 'failed';
          }
        } else {
          try {
            const client = new plivo.Client(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN);
            if (session.conference_name) await client.conferences.hangup(session.conference_name);
            if (session.customer_call_uuid) {
              try { await client.calls.cancel(session.customer_call_uuid); }
              catch (_e) { try { await client.calls.hangup(session.customer_call_uuid); } catch (_e2) {} }
            }
            if (session.agent_call_uuid) await client.calls.hangup(session.agent_call_uuid);
          } catch (_e) {}
        }
      }
    }

    // If session ended without customer answering, but cause is generic/missing, query Plivo customer call leg to retrieve definitive telecom cause
    if (isEnded && !session.customer_answer_time && session.customer_call_uuid && !(session.hangup_cause === 'agent_hangup' && session.hangup_source === 'agent') && (!session.hangup_cause || ['agent_hangup', 'failed', 'initiated', 'call_cancelled'].includes(session.hangup_cause))) {
      try {
        const client = new plivo.Client(process.env.PLIVO_AUTH_ID, process.env.PLIVO_AUTH_TOKEN);
        const custCall = await client.calls.get(session.customer_call_uuid);
        if (custCall && (custCall.endTime || custCall.hangupCauseName)) {
          const ringSec = session.agent_answer_time
            ? Math.max(0, Math.floor((new Date(custCall.endTime || Date.now()).getTime() - new Date(session.agent_answer_time).getTime()) / 1000))
            : (session.ringing_duration_sec || 0);
          const trueCause = categorizeHangupCause('', custCall.hangupCauseName, custCall.hangupSource, ringSec, false, custCall.hangupCauseCode);
          if (trueCause && trueCause !== 'failed') {
            session.hangup_cause = trueCause;
            session.hangup_source = custCall.hangupSource || 'Carrier';
            await adminClient
              .from('call_sessions')
              .update({
                hangup_cause: trueCause,
                hangup_source: session.hangup_source
              })
              .eq('id', session.id)
              .eq('status', 'ended');
          }
        }
      } catch (_e) {}
    }

    if (isEnded) {
      const details = await callFailureDetails(adminClient, session);
      if (details) session = { ...session, failure_details: details };
    }
    return NextResponse.json({
      activeSession: session,
      isConnected,
      customerAnswered: isConnected,
      isEnded,
      status: session.status,
      hangupCause: session.hangup_cause,
      customerAnswerTime: session.customer_answer_time,
      agentAnswerTime: session.agent_answer_time,
    }, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
        'Pragma': 'no-cache'
      }
    });

  } catch (err) {
    if (err instanceof AuthGuardError) {
      return authErrorResponse(err);
    }
    console.error('Session status API error:', err);
    return NextResponse.json({ error: 'Unable to fetch call session status' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const actor = await requireAuthenticatedUser();
    const body = await req.json().catch(() => null);
    const agentId = body?.agentId;
    const rawStatus = typeof body?.status === 'string' ? body.status.trim() : '';
    const statusLower = rawStatus.toLowerCase();

    if (!agentId || !rawStatus) {
      return NextResponse.json({ error: 'Missing agentId or status' }, { status: 400 });
    }
    if (!ALLOWED_AGENT_STATUSES.has(statusLower)) {
      return NextResponse.json({ error: 'Invalid agent status value' }, { status: 400 });
    }

    const adminClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { notFound } = await assertCanManageTargetAgent(actor, adminClient, agentId, {
      requireFound: true,
      unauthorizedMessage: 'You are not authorized to update another agent status.',
    });

    if (notFound) {
      return NextResponse.json({ error: 'Agent profile not found' }, { status: 404 });
    }

    await adminClient
      .from('call_agents')
      .update({ status: statusLower })
      .eq('id', agentId);

    return NextResponse.json({ success: true, agentId, status: statusLower });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return authErrorResponse(error);
    }
    console.error('Update agent status error:', error);
    return NextResponse.json({ error: 'Failed to update agent status' }, { status: 500 });
  }
}
