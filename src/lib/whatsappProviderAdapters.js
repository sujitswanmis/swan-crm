import 'server-only';

// All URLs used with provider credentials are constructed here on the server.
export class ProviderIssue extends Error {}
const fail = message => { throw new ProviderIssue(message); };
const get = (url, headers, timeout = 12000) => fetch(url, {
  headers, redirect:'error', cache:'no-store', signal:AbortSignal.timeout(timeout)
});
async function readJSON(response) {
  if (!response.ok) fail('Provider returned HTTP ' + response.status + '. Check credentials and permissions.');
  const body = await response.json();
  if (body?.error || body?.success === false) fail('The provider declined this request.');
  return body;
}

export function twilioRequest(credentials, message) {
  const { account_sid:sid, api_key:token, from_number:from } = credentials;
  if (!/^AC[a-f0-9]{32}$/i.test(sid || '') || !token) fail('Check the Twilio Account SID and Auth Token.');
  const base = 'https://api.twilio.com/2010-04-01/Accounts/' + sid;
  const headers = { Authorization:'Basic ' + Buffer.from(sid + ':' + token).toString('base64') };
  if (!message) return { url:base + '/Balance.json', headers };
  if (!/^\+?[1-9]\d{9,14}$/.test(from || '') || !/^HX[a-f0-9]{32}$/i.test(message.name || '')) {
    fail('Set a WhatsApp From number and use an approved Twilio Content SID as campaign ID.');
  }
  const body = new URLSearchParams({ To:'whatsapp:+' + message.phone,
    From:'whatsapp:+' + from.replace(/^\+/,''), ContentSid:message.name });
  if (message.values.length) body.set('ContentVariables',JSON.stringify(Object.fromEntries(message.values.map((v,i)=>[i+1,v]))));
  return { url:base + '/Messages.json', headers, body };
}

export async function getWallet(credentials) {
  const {url,headers} = twilioRequest(credentials);
  const data = await readJSON(await get(url,headers));
  if (!/^-?\d+(\.\d+)?$/.test(String(data.balance)) || !/^[A-Z]{3}$/.test(data.currency || '') ||
      (data.account_sid && data.account_sid !== credentials.account_sid)) fail('Wallet balance is unavailable.');
  return { amount:Number(data.balance), currency:data.currency, asOf:new Date().toISOString() };
}

function graph(c) {
  if (!/^v\d+\.\d+$/.test(c.api_version || '') || !c.access_token || !/^\d+$/.test(c.phone_number_id || '')) {
    fail('Save the Meta phone number ID, Graph version and access token.');
  }
  return 'https://graph.facebook.com/' + c.api_version + '/';
}

export async function downloadMetaMedia(c, id) {
  if (!/^\d{1,64}$/.test(id || '')) fail('Missing media reference.');
  const headers = { Authorization:'Bearer ' + c.access_token };
  const meta = await readJSON(await get(graph(c) + id + '?phone_number_id=' + c.phone_number_id,headers));
  const url = new URL(meta.url);
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !/(^|\.)(fbsbx\.com|facebook\.com|fbcdn\.net)$/.test(url.hostname)) fail('Invalid media location.');
  return get(url,headers,30000);
}

export function approvedTemplates(rows) {
  if (!Array.isArray(rows) || rows.length > 2000) fail('Expected a list of up to 2,000 templates.');
  const unique = new Map();
  for (const item of rows) {
    if (String(item?.status || '').toUpperCase() !== 'APPROVED') continue;
    const name = String(item.name || item.elementName || item.element_name || '').trim();
    const language = String(item.language?.code || item.language || item.languageCode || '').trim();
    const component = Array.isArray(item.components) && item.components.find(part => part?.type === 'BODY');
    const body = component?.text ?? item.body ?? item.bodyText ?? item.body_text ?? item.message_body;
    if (!/^[a-zA-Z0-9_.-]{1,512}$/.test(name) || !/^[a-zA-Z_-]{2,20}$/.test(language) ||
        typeof body !== 'string' || !body.trim() || body.length > 10000) fail('Approved templates require name, language and body text.');
    const key = name + '/' + language;
    if (unique.has(key) && unique.get(key).body !== body) fail('Conflicting template versions. Check the provider export.');
    unique.set(key, { name, language, body, category:String(item.category || '').slice(0,50) });
  }
  return [...unique.values()].sort((a,b) => a.name.localeCompare(b.name) || a.language.localeCompare(b.language));
}

export function templateSource(provider,c) {
  if (provider === 'meta') {
    if (!/^\d+$/.test(c.waba_id || '')) fail('Save the Meta WABA ID first.');
    return graph(c) + c.waba_id + '/message_templates';
  }
  if (provider === 'wati' && c.access_token) {
    const base = new URL(c.endpoint_url);
    if (base.protocol !== 'https:' || base.username || base.password || base.port ||
        !/^[a-z0-9.-]+\.wati\.io$/.test(base.hostname)) fail('Check the WATI host.');
    const path = base.pathname.split('/api/')[0].replace(/\/+$/,'');
    if (path && !/^\/\d+$/.test(path)) fail('Check the WATI tenant path.');
    return base.origin + path + '/api/ext/v3/messageTemplates';
  }
  fail('Use an approved template export for this provider.');
}

export async function fetchApproved(provider,c) {
  const endpoint = templateSource(provider,c);
  const headers = { Authorization:'Bearer ' + c.access_token.replace(/^Bearer\s+/i,'') };
  let cursor = '';
  const records = [];
  const deadline = Date.now() + 20000;
  for (let page=1;page<=20;page++) {
    const query = provider === 'meta' ? new URLSearchParams({fields:'name,status,language,components,category',limit:'100',
      ...(cursor && { after:cursor }) }) : new URLSearchParams({page_number:String(page),page_size:'100'});
    if (Date.now() >= deadline) fail('Sync timed out. Previous results retained.');
    const result = await readJSON(await get(endpoint + '?' + query,headers,Math.max(1,deadline-Date.now())));
    const rows = [result.data?.items,result.data?.messageTemplates,result.data?.message_templates,result.messageTemplates,
      result.message_templates,result.items,result.data,result].find(Array.isArray);
    if (!rows || rows.some(row => !row?.status)) fail('Unexpected template response. Previous results retained.');
    records.push(...rows);
    if (provider === 'meta') {
      if (!result.paging?.next) return approvedTemplates(records);
      const next = result.paging.cursors?.after;
      if (!next || next === cursor) fail('Invalid provider cursor.');
      cursor = next;
    } else if (rows.length < 100 || page * 100 >= Number(result.total_count ?? result.data?.total_count)) {
      return approvedTemplates(records);
    }
  }
  fail('Template list exceeded the page limit. Previous results retained.');
}

export function gupshupRequest(c,message) {
  if (!c.api_key || !c.app_name || !/^\+?[1-9]\d{9,14}$/.test(c.source_number || '')) {
    fail('Set Gupshup app name, source number and API key.');
  }
  const body = new URLSearchParams({channel:'whatsapp', source:c.source_number.replace(/^\+/,''),
    destination:message.phone,'src.name':c.app_name,template:JSON.stringify({id:message.name,params:message.values})});
  return { url:'https://api.gupshup.io/wa/api/v1/template/msg', headers:{apikey:c.api_key}, body };
}
