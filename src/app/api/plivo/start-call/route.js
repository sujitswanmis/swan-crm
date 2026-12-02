import { NextResponse } from 'next/server';
import { createClient } from '@/utils/supabase/server';
import plivo from 'plivo';
import { getPlivoWebhookBaseUrl } from '@/app/api/plivo/utils';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import { outboundRoomToken } from '@/app/api/plivo/outbound-intent';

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
      .select('id, plivo_sip_uri, agent_code, is_active, outgoing_caller_id')
      .eq('user_id', user.id)
      .maybeSingle();

    // Keep calling available on databases where the additive migration is pending.
    if (agentError?.code === '42703' || agentError?.code === 'PGRST204') {
      const legacy = await adminClient.from('call_agents').select('id, plivo_sip_uri, agent_code, is_active')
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
      console.error('Plivo agent dial error:', errMsg);
      await adminClient.from('call_sessions').update({
        status: 'failed',
        hangup_cause: 'agent_dial_error',
        hangup_source: errMsg.slice(0, 255),
        end_time: new Date().toISOString()
      }).eq('id', sessionData.id);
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
