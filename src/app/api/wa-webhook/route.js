import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getAdminClient } from '@/utils/supabase/adminClient';
import { checkRateLimit } from '@/lib/serverAuthGuard';

const MAX_WEBHOOK_BYTES = 2 * 1024 * 1024; // 2 MB

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyWebhookSecret(request) {
  const configuredSecret = String(process.env.WA_WEBHOOK_SECRET || '').trim();
  if (!configuredSecret) {
    return { configured: false, valid: false };
  }

  const authHeader = request.headers.get('authorization') || '';
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const { searchParams } = new URL(request.url);

  const candidates = [
    request.headers.get('x-webhook-secret') || '',
    request.headers.get('x-hub-signature') || '',
    request.headers.get('x-api-key') || '',
    bearerToken,
    searchParams.get('secret') || '',
    searchParams.get('token') || '',
    searchParams.get('hub.verify_token') || '',
  ]
    .map((v) => String(v).trim())
    .filter(Boolean);

  const valid = candidates.some((candidate) => timingSafeEqualStr(candidate, configuredSecret));
  return { configured: true, valid };
}

function extractClientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

// Helper to format 10-digit Indian numbers with 91 prefix
function formatContactNumber(phone) {
  let clean = String(phone || '').replace(/[^0-9]/g, '');
  if (clean.length === 10 && /^[6-9]/.test(clean)) {
    clean = `91${clean}`;
  }
  return clean;
}

// Universal parser for incoming webhook payloads
function parseWebhookPayload(payload) {
  // 1. Identify Instance Key / ID
  const instanceKey = 
    payload.instance_id ||
    payload.instanceId ||
    payload.instanceKey ||
    payload.instance ||
    payload.data?.instance_id ||
    payload.data?.instanceKey ||
    payload.data?.instance ||
    null;

  // 2. Event name
  const event = payload.event || payload.event_type || payload.type || 'message_received';

  // 3. Sender information & fromMe flag (Supports Wasender data.messages)
  const wasenderMsg = payload.data?.messages;
  const fromMe = Boolean(
    wasenderMsg?.key?.fromMe ??
    payload.data?.key?.fromMe ??
    payload.fromMe ??
    payload.message?.fromMe ??
    payload.data?.fromMe ??
    false
  );

  // Raw sender string (e.g. "916283362279@s.whatsapp.net" or cleanedSenderPn)
  const rawSender = 
    wasenderMsg?.key?.cleanedSenderPn ||
    wasenderMsg?.key?.cleanedParticipantPn ||
    wasenderMsg?.key?.remoteJid ||
    payload.data?.key?.remoteJid ||
    payload.contactNumber ||
    payload.message?.from ||
    payload.data?.from ||
    payload.from ||
    payload.sender ||
    payload.data?.key?.participant ||
    '';

  // Check if it's a broadcast or status or group
  const isGroup = rawSender.includes('@g.us');
  const isStatus = rawSender.includes('status') || rawSender.includes('broadcast');

  const cleanNumber = formatContactNumber(rawSender.replace(/@.*$/, ''));

  // Contact name
  const pushName = 
    payload.contactName ||
    wasenderMsg?.pushName ||
    payload.data?.pushName ||
    payload.pushName ||
    payload.data?.verifiedBizName ||
    payload.data?.name ||
    payload.message?.name ||
    '';

  // 4. Message Content (Text & Media)
  const messageObj = wasenderMsg?.message || payload.data?.message || payload.message || {};
  const text = (
    wasenderMsg?.messageBody ||
    payload.messageText ||
    messageObj.conversation ||
    messageObj.extendedTextMessage?.text ||
    messageObj.imageMessage?.caption ||
    messageObj.videoMessage?.caption ||
    messageObj.documentMessage?.title ||
    messageObj.buttonsResponseMessage?.selectedDisplayText ||
    messageObj.templateButtonReplyMessage?.selectedDisplayText ||
    messageObj.listResponseMessage?.title ||
    payload.data?.body ||
    payload.data?.text ||
    payload.message?.text ||
    payload.message?.body ||
    payload.text ||
    ''
  ).trim();

  // Media
  const mediaUrl = 
    payload.mediaUrl ||
    messageObj.imageMessage?.url ||
    messageObj.videoMessage?.url ||
    messageObj.documentMessage?.url ||
    messageObj.audioMessage?.url ||
    payload.data?.mediaUrl ||
    null;

  let messageType = 'TEXT';
  if (messageObj.imageMessage || payload.messageType === 'IMAGE') messageType = 'IMAGE';
  else if (messageObj.videoMessage || payload.messageType === 'VIDEO') messageType = 'VIDEO';
  else if (messageObj.documentMessage || payload.messageType === 'DOCUMENT') messageType = 'DOCUMENT';
  else if (messageObj.audioMessage || payload.messageType === 'AUDIO') messageType = 'AUDIO';
  else if (payload.messageType) messageType = String(payload.messageType).toUpperCase();

  // WhatsApp Message ID
  const messageId = 
    payload.data?.key?.id ||
    messageObj.id ||
    payload.message?.id ||
    payload.data?.id ||
    payload.id ||
    `msg_in_${Date.now()}`;

  return {
    instanceKey,
    event,
    fromMe,
    isGroup,
    isStatus,
    cleanNumber,
    contactName: pushName || cleanNumber,
    text,
    mediaUrl,
    messageType,
    messageId,
    status: payload.status || (payload.data?.state === 'open' ? 'CONNECTED' : payload.data?.state === 'close' ? 'DISCONNECTED' : null)
  };
}

export async function GET(request) {
  try {
    const secretCheck = verifyWebhookSecret(request);
    if (secretCheck.configured && !secretCheck.valid) {
      return NextResponse.json({ error: 'Unauthorized webhook verification' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const challenge = searchParams.get('hub.challenge') || searchParams.get('challenge');
    if (challenge) {
      const safeChallenge = String(challenge).replace(/[^\w.\-]/g, '').slice(0, 256);
      return new Response(safeChallenge, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    return NextResponse.json({
      status: 'active',
      service: 'SPC Workplace WhatsApp Universal Webhook',
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    console.error('Webhook GET error:', err);
    return NextResponse.json({ error: 'Webhook verification failed' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const clientIp = extractClientIp(request);
    const rate = checkRateLimit(`wa_webhook:${clientIp}`, {
      maxRequests: 120,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Rate limit exceeded' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
      );
    }

    const contentLength = Number(request.headers.get('content-length') || 0);
    if (Number.isFinite(contentLength) && contentLength > MAX_WEBHOOK_BYTES) {
      return NextResponse.json({ error: 'Payload too large' }, { status: 413 });
    }

    const secretCheck = verifyWebhookSecret(request);
    if (secretCheck.configured && !secretCheck.valid) {
      return NextResponse.json({ error: 'Unauthorized webhook request' }, { status: 401 });
    }

    const rawBody = await request.text().catch(() => '');
    if (!rawBody || Buffer.byteLength(rawBody, 'utf8') > MAX_WEBHOOK_BYTES) {
      return NextResponse.json({ error: rawBody ? 'Payload too large' : 'Invalid or missing JSON payload' }, { status: rawBody ? 413 : 400 });
    }

    let payload = null;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      payload = null;
    }
    if (!payload || typeof payload !== 'object') {
      return NextResponse.json({ error: 'Invalid or missing JSON payload' }, { status: 400 });
    }

    const adminDb = getAdminClient();
    const parsed = parseWebhookPayload(payload);

    // 1. Resolve Target Instance from DB
    let instance = null;
    let matchedByExplicitKey = false;
    if (parsed.instanceKey) {
      const cleanKey = String(parsed.instanceKey).trim();
      const isUuidKey = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanKey);
      let instQuery = adminDb
        .from('whatsapp_instances')
        .select('id, instance_key, instance_name, status');
      instQuery = isUuidKey
        ? instQuery.or(`instance_key.eq.${cleanKey},id.eq.${cleanKey}`)
        : instQuery.eq('instance_key', cleanKey);
      const { data: matched } = await instQuery.maybeSingle();
      instance = matched;
      matchedByExplicitKey = Boolean(matched);

      // Security rule: never fall back to a random connected instance if caller supplied an unknown instanceKey
      if (!instance) {
        return NextResponse.json({
          error: 'WhatsApp instance not found for webhook dispatch',
          receivedKey: parsed.instanceKey
        }, { status: 404 });
      }
    }

    const isStatusEvent =
      parsed.event === 'status_update' ||
      parsed.event === 'connection.update' ||
      Boolean(parsed.status && !parsed.text && !parsed.cleanNumber);

    // Fallback: If instanceKey was omitted, allow latest connected instance only when verified or structured incoming message
    if (!instance) {
      const hasWasenderMsgShape = Boolean(payload?.data?.messages?.key);
      if (!secretCheck.valid && (isStatusEvent || !hasWasenderMsgShape)) {
        return NextResponse.json({ error: 'Unauthorized or unrecognized webhook payload' }, { status: 401 });
      }
      const { data: fallback } = await adminDb
        .from('whatsapp_instances')
        .select('id, instance_key, instance_name, status')
        .eq('status', 'CONNECTED')
        .order('last_connected_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      instance = fallback;
    }

    // If still no instance exists in DB, return 404
    if (!instance) {
      return NextResponse.json({ 
        error: 'WhatsApp instance not found for webhook dispatch', 
        receivedKey: parsed.instanceKey 
      }, { status: 404 });
    }

    const nowIso = new Date().toISOString();

    // 2. Handle Connection / Status Updates (require verified secret or explicit DB instanceKey match)
    if (isStatusEvent) {
      if (parsed.status) {
        if (!secretCheck.valid && !matchedByExplicitKey) {
          return NextResponse.json({ error: 'Unauthorized status update' }, { status: 401 });
        }
        await adminDb
          .from('whatsapp_instances')
          .update({
            status: parsed.status,
            last_connected_at: parsed.status === 'CONNECTED' ? nowIso : undefined,
            updated_at: nowIso
          })
          .eq('id', instance.id);

        return NextResponse.json({ success: true, event: 'status_updated', status: parsed.status });
      }
    }

    // 3. Skip Outgoing self-messages from our phone or broadcast stories
    if (parsed.fromMe) {
      return NextResponse.json({ success: true, message: 'Self-sent message ignored to prevent echo' });
    }

    if (parsed.isStatus) {
      return NextResponse.json({ success: true, message: 'Status broadcast update ignored' });
    }

    // Ensure we have a valid contact phone number
    if (!parsed.cleanNumber || parsed.cleanNumber.length < 10) {
      return NextResponse.json({ 
        success: true, 
        message: 'Non-message event or missing contact phone number' 
      });
    }

    // 4. Find or Create Chat in wa_chats
    let { data: chat } = await adminDb
      .from('wa_chats')
      .select('id, contact_name, unread_count')
      .eq('instance_id', instance.id)
      .eq('contact_number', parsed.cleanNumber)
      .maybeSingle();

    const snippet = parsed.text || (parsed.mediaUrl ? `[${parsed.messageType}]` : 'Incoming Message');

    if (!chat) {
      const { data: newChat, error: chatErr } = await adminDb
        .from('wa_chats')
        .insert([{
          instance_id: instance.id,
          contact_number: parsed.cleanNumber,
          contact_name: parsed.contactName || parsed.cleanNumber,
          last_message: snippet,
          last_message_type: parsed.messageType,
          last_message_at: nowIso,
          unread_count: 1,
          status: 'OPEN'
        }])
        .select('id, contact_name, unread_count')
        .single();

      if (chatErr) {
        console.error('Webhook wa_chats insert error:', chatErr);
        return NextResponse.json({ error: chatErr.message }, { status: 500 });
      }
      chat = newChat;
    } else {
      // Increment unread count and update last message
      const nextUnread = (chat.unread_count || 0) + 1;
      const updateData = {
        last_message: snippet,
        last_message_type: parsed.messageType,
        last_message_at: nowIso,
        unread_count: nextUnread
      };

      if (parsed.contactName && (!chat.contact_name || chat.contact_name === parsed.cleanNumber)) {
        updateData.contact_name = parsed.contactName;
      }

      await adminDb
        .from('wa_chats')
        .update(updateData)
        .eq('id', chat.id);
    }

    // 5. Insert Message into wa_messages
    const { data: newMsg, error: msgErr } = await adminDb
      .from('wa_messages')
      .insert([{
        chat_id: chat.id,
        instance_id: instance.id,
        whatsapp_message_id: parsed.messageId,
        direction: 'INCOMING',
        message_type: parsed.messageType,
        message_text: parsed.text || '',
        media_url: parsed.mediaUrl,
        from_number: parsed.cleanNumber,
        to_number: 'system',
        status: 'RECEIVED',
        received_at: nowIso
      }])
      .select()
      .single();

    if (msgErr) {
      console.error('Webhook wa_messages insert error:', msgErr);
      return NextResponse.json({ error: msgErr.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      messageId: newMsg.id,
      chatId: chat.id,
      contactNumber: parsed.cleanNumber
    });
  } catch (error) {
    console.error('Webhook Execution Error:', error);
    return NextResponse.json({ error: 'Webhook processing error' }, { status: 500 });
  }
}
