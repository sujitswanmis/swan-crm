import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import plivo from 'plivo';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import { outboundRoomToken } from '@/app/api/plivo/outbound-intent';

// Check only the authenticated agent on their own workspace's account.
// A negative answer is distinct from a timeout. Neither may create a session.
async function browserRegistration(db, agent, authId, authToken) {
  const username = /^sip:([^@]+)@/i.exec(agent.plivo_sip_uri || '')?.[1];
  if (!username) return null;
  const signal = AbortSignal.timeout(4000);
  const base = 'https://api.plivo.com/v1/Account/' + encodeURIComponent(authId) + '/Endpoint/';
  const headers = { Authorization: 'Basic ' + Buffer.from(authId + ':' + authToken).toString('base64') };
  const read = async path => {
    const response = await fetch(base + path, { headers, signal, cache: 'no-store', redirect: 'error' });
    if (!response.ok) throw new Error('Endpoint lookup unavailable');
    return response.json();
  };
  let id = String(agent.plivo_endpoint_key || '').trim();
  let endpoint;
  if (!/^\d+$/.test(id)) {
    const registry = await db.from('agent_endpoint_registry').select('endpoint_id')
      .eq('username', username).abortSignal(signal).maybeSingle();
    id = String(registry.data?.endpoint_id || '').trim();
  }
  if (/^\d+$/.test(id)) {
    endpoint = await read(id + '/');
  } else {
    // Legacy agents may have only a SIP URI. Never take an ID supplied by the browser.
    for (let page = 0, offset = 0; page < 10; page++) {
      const result = await read('?limit=100&offset=' + offset);
      const entries = result.objects || [];
      endpoint = entries.find(item => item.username === username);
      if (endpoint || !result.meta?.next || !entries.length) break;
      offset += entries.length;
    }
  }
  if (endpoint?.username !== username || (endpoint.sip_uri && endpoint.sip_uri !== agent.plivo_sip_uri)) return null;
  if ([true, 'true'].includes(endpoint.sip_registered)) return true;
  if ([false, 'false'].includes(endpoint.sip_registered)) return false;
  return null;
}

export async function POST(req) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { customerNumber, contactRef, callingMode, agentMobile, roomName: clientRoomName } = body;

    if ((!customerNumber && !contactRef) || !callingMode || (customerNumber && contactRef)) {
      return NextResponse.json({ error: 'Missing required parameters' }, { status: 400 });
    }
    if (!['browser_webrtc', 'mobile', 'external_softphone'].includes(callingMode)) {
      return NextResponse.json({ error: 'Invalid calling mode' }, { status: 400 });
    }
    if ((clientRoomName || contactRef) && !/^room_[A-Za-z0-9_]{1,64}$/.test(clientRoomName)) {
      return NextResponse.json({ error: 'Invalid call room' }, { status: 400 });
    }
    let normalizedCustomerNumber = normalizeIndianPhoneNumber(customerNumber);
    if (!contactRef && !normalizedCustomerNumber) {
      return NextResponse.json({ error: 'Valid 10-digit Indian phone number required' }, { status: 400 });
    }

    // Create Call Session in DB
    const adminClient = require('@supabase/supabase-js').createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );
    if (contactRef) {
      const { resolveOutboundContact, CallContactsError } = await import('@/lib/callCenterContacts');
      try {
        normalizedCustomerNumber = await resolveOutboundContact(adminClient, user.id, clientRoomName, contactRef);
      } catch (error) {
        if (error instanceof CallContactsError) return NextResponse.json({ error: error.message }, { status: error.status });
        throw error;
      }
    }

    let { data: userRole, error: roleError } = await adminClient
      .from('user_roles')
      .select('company, tenant_id')
      .eq('user_id', user.id)
      .maybeSingle();

    // Older CRM databases identify the workspace by company and have no
    // tenant_id column. Preserve that company instead of silently dialing
    // through the platform account after the combined select fails.
    if (roleError?.code === '42703') {
      const legacyRole = await adminClient
        .from('user_roles')
        .select('company')
        .eq('user_id', user.id)
        .maybeSingle();
      userRole = legacyRole.data;
      roleError = legacyRole.error;
    }

    if (roleError) {
      console.error('Calling workspace lookup failed:', roleError.code);
      return NextResponse.json({ error: 'Calling workspace could not be verified. Please retry.' }, { status: 503 });
    }
    if (!userRole) {
      return NextResponse.json({ error: 'Calling workspace is not assigned to your profile.' }, { status: 403 });
    }

    const userCompany = userRole?.company || '';
    const userTenantId = userRole?.tenant_id || null;
    const { getWorkspaceTelephonyConfig } = await import('@/utils/telephonyConfig');
    const { authId, authToken, fromNumber } = await getWorkspaceTelephonyConfig(userCompany, userTenantId);

    if (!authId || !authToken) {
      return NextResponse.json({ error: 'Plivo credentials not configured for this workspace' }, { status: 500 });
    }

    const client = new plivo.Client(authId, authToken);
    const roomName = clientRoomName || `room_${Date.now()}_${Math.random().toString(36).substring(7)}`;
    const outboundToken = outboundRoomToken(roomName);

    // Get Agent ID
    let { data: agentData, error: agentError } = await adminClient
      .from('call_agents')
      .select('id, plivo_sip_uri, plivo_endpoint_key, agent_code, is_active, outgoing_caller_id')
      .eq('user_id', user.id)
      .maybeSingle();

    // Keep calling available on databases where the additive migration is pending.
    if (agentError?.code === '42703' || agentError?.code === 'PGRST204') {
      const legacy = await adminClient.from('call_agents').select('id, plivo_sip_uri, plivo_endpoint_key, agent_code, is_active')
        .eq('user_id', user.id).maybeSingle();
      agentData = legacy.data;
      agentError = legacy.error;
    }
    if (agentError) return NextResponse.json({ error: 'Agent authorization could not be verified. Please retry.' }, { status: 503 });

    if (!agentData) {
      return NextResponse.json({ error: 'Agent profile not found' }, { status: 404 });
    }
    if (agentData.is_active === false || (contactRef && agentData.is_active !== true)) {
      return NextResponse.json({ error: 'Your call center access has been revoked. Contact your administrator.' }, { status: 403 });
    }
    const dialTo = callingMode === 'mobile'
      ? normalizeIndianPhoneNumber(agentMobile)
      : agentData.plivo_sip_uri;
    if (!dialTo) {
      return NextResponse.json({ error: 'Valid agent endpoint or mobile number required' }, { status: 400 });
    }

    if (callingMode === 'browser_webrtc') {
      const registered = await browserRegistration(adminClient, agentData, authId, authToken).catch(() => null);
      if (registered === false) {
        return NextResponse.json({ code: 'ENDPOINT_NOT_REGISTERED', dialStarted: false,
          error: 'Browser Softphone is not registered with Plivo. Reconnect before calling.' }, { status: 409 });
      }
      if (registered !== true) {
        return NextResponse.json({ code: 'REGISTRATION_CHECK_FAILED',
          error: 'Could not verify Softphone registration. No call was placed. Please try again.' }, { status: 503 });
      }
    }

    const sessionPayload = {
        room_name: roomName,
        agent_id: agentData.id,
        customer_number: normalizedCustomerNumber,
        calling_mode: callingMode,
        call_direction: 'outbound',
        status: 'initiated',
        start_time: new Date().toISOString(),
        agent_dial_to: dialTo,
        conference_name: (process.env.PLIVO_OUTBOUND_FLOW === 'conference' || body?.flow === 'conference') ? roomName : null
      };
    let sessionResult = await adminClient.from('call_sessions').insert(sessionPayload).select().single();
    // A rejected insert is atomic. Only an explicitly missing direction column
    // may retry the legacy payload; never retry a successful/ambiguous write.
    if (['42703', 'PGRST204'].includes(sessionResult.error?.code) && /call_direction/i.test(sessionResult.error?.message || '')) {
      const legacyPayload = { ...sessionPayload };
      delete legacyPayload.call_direction;
      sessionResult = await adminClient.from('call_sessions').insert(legacyPayload).select().single();
    }
    const { data: sessionData, error: sessionError } = sessionResult;

    if (sessionError) {
      console.error('Session Error:', sessionError);
      return NextResponse.json({ error: 'Failed to create session' }, { status: 500 });
    }

    let appBaseUrl = getPlivoWebhookBaseUrl(req);
    // Direct Dial with real carrier audio is the default (v1.0.668).
    // The conference path remains available when multi-party conference is explicitly selected.
    const isConference = (process.env.PLIVO_OUTBOUND_FLOW === 'conference' || body?.flow === 'conference');
    const answerPath = isConference
      ? `/api/plivo/answer?room=${roomName}&role=agent`
      : `/api/plivo/outbound-dial?room=${roomName}`;
    
    // Use agent's specific assigned caller ID if set, otherwise fallback to workspace default
    let effectiveFromNumber = fromNumber;
    const assignedCallerId = Object.hasOwn(agentData, 'outgoing_caller_id') ? agentData.outgoing_caller_id : agentData.agent_code;
    if (assignedCallerId && /^\+?[0-9]{8,15}$/.test(String(assignedCallerId).trim())) {
      effectiveFromNumber = String(assignedCallerId).trim();
    }
    if (effectiveFromNumber) {
      effectiveFromNumber = effectiveFromNumber.replace(/[^0-9+]/g, '');
    }

    let response;
    try {
      response = await client.calls.create(
        effectiveFromNumber,
        dialTo,
        `${appBaseUrl}${answerPath}`,
        {
          answerMethod: 'POST',
          fallbackMethod: 'POST',
          hangupUrl: `${appBaseUrl}/api/plivo/ring-callback?room=${roomName}&leg=agent`,
          hangupMethod: 'POST',
          ringTimeout: 35,
          ...(callingMode === 'browser_webrtc' ? {
            sipHeaders: `X-PH-CrmRoom=${outboundToken}`,
            callerName: `CRM${outboundToken}`,
          } : {}),
        }
      );
      if (!response?.requestUuid) throw new Error('Provider did not accept the agent call');
    } catch (dialError) {
      const errMsg = dialError?.message || String(dialError);
      const providerReason = [dialError?.response?.data?.error, dialError?.response?.data?.message,
        dialError?.error, errMsg].filter(value => typeof value === 'string').join(' ');
      const lowBalance = /insufficient (?:account )?(?:balance|funds|credits?)|(?:balance|credits?) (?:is )?(?:too low|insufficient|exhausted)|not enough (?:credits?|balance)/i.test(providerReason);
      const paymentRequired = dialError?.response?.status === 402 || /status code 402\b/i.test(errMsg);
      const reason = lowBalance ? 'Insufficient calling balance' : paymentRequired ? 'Payment required (402)' : errMsg.slice(0, 255);
      console.error('Plivo agent dial error:', lowBalance ? 'CALLING_BALANCE' : paymentRequired ? 'PAYMENT_REQUIRED' : 'DIAL_FAILED');
      await adminClient.from('call_sessions').update({
        status: 'failed',
        hangup_cause: 'agent_dial_error',
        hangup_source: reason,
        end_time: new Date().toISOString()
      }).eq('id', sessionData.id);
      if (lowBalance || paymentRequired) {
        return NextResponse.json(lowBalance
          ? { code: 'CALLING_BALANCE', error: 'Cloud Calling wallet balance insufficient. Please recharge.' }
          : { code: 'PAYMENT_REQUIRED', error: 'Calling provider requires payment (402). Check the Cloud Calling wallet and billing.' },
        { status: 402 });
      }
      throw dialError;
    }

    const { data: updatedRows } = await adminClient
      .from('call_sessions')
      .update({ agent_call_uuid: response.requestUuid })
      .eq('id', sessionData.id)
      .is('agent_call_uuid', null)
      .select('*');

    let updatedSession = updatedRows?.[0];
    if (!updatedSession) {
      const { data: latestSession } = await adminClient.from('call_sessions')
        .select('*').eq('id', sessionData.id).maybeSingle();
      updatedSession = latestSession || { ...sessionData, agent_call_uuid: response.requestUuid };
    }

    return NextResponse.json({ 
      success: true, 
      roomName, 
      callUuid: response.requestUuid,
      session: updatedSession
    });

  } catch (error) {
    console.error('Start call error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
