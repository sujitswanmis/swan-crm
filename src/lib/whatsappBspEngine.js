// Pure helpers shared by the gateway editor and server-side dispatch.
export function gatewayFeatures(provider, definition) {
  const apiTxt = definition?.auth_type === 'ApiTxt';
  const meta = provider === 'meta' && !apiTxt;
  const native = apiTxt || meta;
  return {
    apiTxt, meta, verification: native ? 'remote' : 'local',
    modes: native ? ['check', 'template', 'text', 'image', 'video', 'document', 'audio'] : ['check', 'template'],
    webhook: apiTxt ? 'apitxt' : meta ? 'meta' : 'signed-json',
    templateSync: meta || provider === 'wati',
    wallet: apiTxt || provider === 'twilio',
    transport: apiTxt ? 'API TXT' : provider === 'twilio' ? 'Twilio Content' : provider === 'gupshup' ? 'Gupshup template' :
      ['meta','wati','interakt','aisensy','nextel'].includes(provider) ? 'Provider API' : 'Mapped JSON',
    media: native, windowRequired: ['text', 'image', 'video', 'document', 'audio']
  };
}

export function recipientNumber(value) {
  if (!/^\+?[\d ()-]+$/.test(String(value || '').trim())) throw Error('Enter one valid WhatsApp number.');
  const digits = String(value).replace(/\D/g, '');
  if (!/^[1-9]\d{9,14}$/.test(digits)) throw Error('Check the number and country code.');
  return digits.length === 10 ? '91' + digits : digits;
}

export function freeMessage(input) {
  const type = input?.type;
  if (type === 'text') {
    const text = String(input.text || '').trim();
    if (!text || text.length > 4096) throw Error('Enter 1–4096 characters.');
    return { type, text };
  }
  if (!['image', 'video', 'document', 'audio'].includes(type)) throw Error('Unsupported media type.');
  let url;
  try { url = new URL(input.url); } catch { throw Error('Enter a public HTTPS media link.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.href.length > 2048 ||
      /(^localhost$|\.local$|^\[|^\d+\.)/i.test(url.hostname)) throw Error('Enter a public HTTPS media link.');
  const caption = String(input.caption || '').trim();
  if (caption.length > 1024) throw Error('Caption must be 1024 characters or fewer.');
  const filename = String(input.filename || '').trim();
  if (filename && (filename.length > 120 || /[\\/\r\n]/.test(filename))) throw Error('Check the document filename.');
  return { type, media_url: url.href, ...(caption && { caption }), ...(type === 'document' && filename && { filename }) };
}

export function metaBody(to, message) {
  const { type, media_url, text, ...props } = message;
  return { messaging_product: 'whatsapp', to, type,
    [type]: type === 'text' ? { body: text } : { link: media_url, ...props } };
}

// One substitution pass. User-supplied values must never be interpreted as further tokens.
export function gatewayRequest(definition, credentials, params) {
  const secret = String(credentials.api_key || credentials.access_token || credentials.auth_token || definition.auth_token || '').trim();
  const headers = { 'Content-Type': 'application/json' };
  const name = definition.auth_header_name || 'Authorization';
  const auth = definition.auth_type || 'Bearer';
  if (secret && ['Bearer', 'HeaderKey', 'Basic'].includes(auth)) {
    if (!/^[a-z0-9-]+$/i.test(name) || /^(host|content-length|connection|transfer-encoding|cookie)$/i.test(name)) throw Error('Invalid authentication header.');
    headers[name] = auth === 'HeaderKey' ? secret : auth + ' ' + secret.replace(/^(Basic|Bearer)\s+/i, '');
  }
  if (definition.id === 'gallabox') {
    if (!credentials.api_secret) throw Error('Missing gateway field API_SECRET');
    headers.apiSecret = credentials.api_secret;
  }
  if (definition.id === 'infobip' && secret) headers.Authorization = 'App ' + secret.replace(/^App\s+/i,'');
  if (definition.id === 'messagebird' && secret) headers.Authorization = 'AccessKey ' + secret.replace(/^AccessKey\s+/i,'');
  const tokens = { ...params, API_KEY: secret, AUTH_TOKEN: secret };
  for (const name of ['SENDER_ID','SENDER_NUMBER','SENDER_NAME','BOT_ID','CHANNEL_ID','NAMESPACE','TWILIO_NUMBER','USERNAME','PASSWORD']) {
    const value = credentials[name.toLowerCase()] || (name === 'TWILIO_NUMBER' && credentials.from_number) ||
      (name === 'SENDER_ID' && credentials.source_number);
    if (value) tokens[name] = value;
  }
  const format = definition.payload_format || '{"to":"{{PHONE}}","message":"{{MESSAGE}}"}';
  const missing = [...format.matchAll(/\{\{([A-Z_0-9]+)\}\}/g)].find(([,key]) => !Object.hasOwn(tokens,key));
  if (missing) throw Error('Missing gateway field ' + missing[1]);
  const body = format.replace(/\{\{([A-Z_0-9]+)\}\}/g, (token, key) =>
    Object.hasOwn(tokens, key) ? JSON.stringify(String(tokens[key] ?? '')).slice(1, -1) : token);
  try { JSON.parse(body); } catch { throw Error('Invalid gateway JSON. Check the payload mapping.'); }
  return { headers, body, method: definition.method || 'POST', redirect: 'error', cache: 'no-store' };
}

export function gatewayReceipt(data, provider, phone) {
  if (data?.error || data?.success === false || data?.result === false ||
    /^(failed|error|rejected|failure)$/i.test(data?.status) || Number(data?.status) >= 400) {
    throw Error('The gateway declined the request. Check the provider report.');
  }
  const external = {
    gupshup:data?.messageId, doubletick:data?.messages?.[0]?.messageId, gallabox:data?.messageId,
    infobip:data?.messages?.[0]?.messageId, kaleyra:data?.data?.[0]?.message_id, cm:data?.messages?.[0]?.messageId,
    messagebird:data?.id, sinch:data?.message_id, zoko:data?.messageId, yellowai:data?.data?.messageId,
    karix:data?.objects?.[0]?.uid, valuefirst:data?.MESSAGEACK?.GUID?.GUID, bhashsms:data?.requestId,
    interakt:data?.id, wati:data?.receivers?.[0]?.localMessageId, aisensy:data?.submitted_message_id,
    nextel:data?.data?.message_id, twilio:data?.sid
  };
  if (data?.messages?.[0]?.status?.groupName === 'REJECTED' || data?.receivers?.[0]?.isValidWhatsAppNumber === false ||
      data?.error_code || data?.errorCode || data?.errors?.length) throw Error('Gateway reported a rejection. Check the provider report.');
  const raw = external[provider] || data?.messages?.[0]?.id || data?.wamid || data?.message_id || data?.messageId ||
    data?.request_id || data?.requestId || data?.sid || data?.data?.messageId || data?.id;
  const requestId = typeof raw === 'string' && /^[\w.:+/=-]{1,240}$/.test(raw) ? raw : '';
  return { success: !!requestId, provider, phone, requestId,
    message: requestId ? 'Gateway accepted the request. Delivery pending.' : 'HTTP response received. Delivery is unconfirmed. Check provider history before retrying.' };
}

export function serviceWindow(timestamp, now = Date.now()) {
  const opened = Date.parse(timestamp);
  return Number.isFinite(opened) && opened <= now && now - opened < 86400000;
}

export function allowCampaignRetry(reason) {
  return !/(?:131049|131047|131026|131050|API TXT (?:304|311|403)|not confirmed|unconfirmed|could not be confirmed|check (?:provider|the provider|whatsapp)|delivery is unconfirmed|timeout|timed out|fetch failed|invalid json|unexpected (?:token|end))/i.test(String(reason));
}

export function canRetryDelivery(row, now = Date.now()) {
  if (row?.status !== 'failed' || !row.templateId || !row.gateway || !row.recipient || !row.workspaceCode) return false;
  if (String(row.failureCode) === '131049') return Date.parse(row.failedAt) + 86400000 <= now;
  return !['131050','131026','131047','304','403'].includes(String(row.failureCode));
}

// Same write for campaigns and direct sends. A missing migration must never trigger another send.
export async function writeDeliveryLog(db, row, receipt, id) {
  const write = payload => id ? db.from('whatsapp_message_logs').update(payload).eq('id', id)
    : db.from('whatsapp_message_logs').insert([payload]);
  try {
    if (!receipt?.tracking) return await write(row);
    const result = await write({ ...row, wa_delivery: receipt.tracking, wa_updated_at: new Date().toISOString() });
    if (['42703', 'PGRST204'].includes(result?.error?.code)) return await write(row);
    return result;
  } catch {
    // A storage failure after a provider submission must never trigger a second send.
    return { error: { code:'WA_LOG_UNAVAILABLE' } };
  }
}
