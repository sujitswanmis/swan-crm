import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aiReadiness, aiWebhookAuthorized, normalizeAiCallbackData, normalizeAiOutcome, normalizeAiNumber,
  normalizeIstDeadline, triggerAiCall, validAiTriggerUrl, syncAiCallOutcomeToCrmLead
} from '../src/lib/aiCallCenter.js';
import {
  mapLeadRow,
  mapCsvOrSubmittedContact,
  enrichCampaignContacts,
  extractValidMobiles,
  formatLeadStage,
} from '../src/lib/aiCampaignContacts.js';

const env = {
  PLIVO_AI_AGENT_OUTBOUND_URL: 'https://agent.example.net/trigger',
  PLIVO_AUTH_ID: 'account', PLIVO_AUTH_TOKEN: 'token',
  PLIVO_FROM_NUMBER: '+919876543210',
  AI_CALL_CENTER_WEBHOOK_SECRET: '0123456789abcdef0123456789abcdef'
};

test('placeholder agent URL blocks calling and complete setup passes', () => {
  assert.equal(validAiTriggerUrl('https://your-vercel-app.vercel.app/api/ai/agent'), false);
  assert.equal(aiReadiness({ ...env, PLIVO_AI_AGENT_OUTBOUND_URL: 'https://your-vercel-app.vercel.app/agent' }).outgoingReady, false);
  assert.equal(aiReadiness(env).outgoingReady, true);
});

test('webhooks reject missing or wrong secrets', () => {
  assert.equal(aiWebhookAuthorized(new Request('https://crm.example/api/ai/call/result'), env.AI_CALL_CENTER_WEBHOOK_SECRET), false);
  assert.equal(aiWebhookAuthorized(new Request('https://crm.example/api/ai/call/result?token=wrong'), env.AI_CALL_CENTER_WEBHOOK_SECRET), false);
  assert.equal(aiWebhookAuthorized(new Request(`https://crm.example/api/ai/call/result?token=${env.AI_CALL_CENTER_WEBHOOK_SECRET}`), env.AI_CALL_CENTER_WEBHOOK_SECRET), true);
});

test('Indian numbers and callback times are normalized', () => {
  assert.equal(normalizeAiNumber('9876543210'), '+919876543210');
  assert.equal(normalizeAiNumber('12345'), null);
  assert.equal(normalizeAiOutcome('call back'), 'Callback');
  assert.equal(normalizeIstDeadline('2026-10-16 15:30:00'), '2026-10-16T15:30:00.000+05:30');
});

test('agent trigger receives contact identity and campaign context', async () => {
  let called = false;
  await triggerAiCall({
    contact: { id: 'contact-1', mobile: '9876543210', name: 'Asha' },
    campaign: { id: 'campaign-1', language: 'Hindi', script: 'Ask about product' },
    callLogId: 'log-1', env,
    fetcher: async (url, options) => {
      called = true;
      assert.equal(url, env.PLIVO_AI_AGENT_OUTBOUND_URL);
      assert.match(options.headers.Authorization, /^Basic /);
      const body = JSON.parse(options.body);
      assert.equal(body.to, '+919876543210');
      assert.equal(body.call_log_id, 'log-1');
      assert.equal(body.script, 'Ask about product');
      return { ok: true, json: async () => ({ request_uuid: 'request-1' }) };
    }
  });
  assert.equal(called, true);
});

test('Plivo hangup event extracts renamed conversation node variables', () => {
  const data = normalizeAiCallbackData({ data: { object: {
    call_uuid: 'call-1', event_name: 'hangup', event_data: {
      'Start.http.params.call_log_id': 'log-1',
      'Start.http.params.contact_id': 'contact-1',
      'Hindi Call Screening.ai_result': 'Callback',
      'Hindi Call Screening.preferred_callback_datetime': '2026-10-16 15:30:00',
      call_duration: '42'
    }
  } } });
  assert.deepEqual(data, {
    event_name: 'hangup', call_log_id: 'log-1', contact_id: 'contact-1', call_uuid: 'call-1',
    ai_result: 'Callback', callback_datetime: '2026-10-16 15:30:00', duration_seconds: '42',
    recording_url: null, transcript: null, ai_summary: null
  });
});

test('Plivo recording event extracts its URL and call identity', () => {
  const data = normalizeAiCallbackData({ data: { object: {
    call_uuid: 'call-1', event_name: 'recording', event_data: { recording_url: 'https://example.test/recording.mp3' }
  } } });
  assert.equal(data.call_uuid, 'call-1');
  assert.equal(data.recording_url, 'https://example.test/recording.mp3');
  assert.equal(data.ai_result, null);
});

test('existing flat callbacks keep their field names', () => {
  const flat = { call_log_id: 'log-1', ai_result: 'Interested', duration_seconds: 30 };
  assert.deepEqual(normalizeAiCallbackData(flat), flat);
});

test('nativeVoiceReady validates workspace Plivo + AI provider readiness cleanly', () => {
  const nativeOnly = aiReadiness({}, {
    telephony: { authId: 'MA123', authToken: 'tok123', fromNumber: '9876543210' },
    aiConfig: { openai: { api_key: 'sk-test-123' } },
  });
  assert.equal(nativeOnly.nativeVoiceReady, true);
  assert.deepEqual(nativeOnly.nativeMissing, []);

  const missingKey = aiReadiness({}, {
    telephony: { authId: 'MA123', authToken: 'tok123', fromNumber: '9876543210' },
    aiConfig: {},
  });
  assert.equal(missingKey.nativeVoiceReady, false);
  assert.equal(missingKey.nativeMissing.includes('AI_PROVIDER_API_KEY'), true);
});

test('Plivo Record callback payload normalizes RecordUrl and CallUUID', () => {
  const rec = normalizeAiCallbackData({
    CallUUID: 'uuid-999',
    RecordUrl: 'https://media.plivo.com/rec/999.mp3',
    RecordingDuration: '48',
  });
  assert.equal(rec.call_uuid, 'uuid-999');
  assert.equal(rec.recording_url, 'https://media.plivo.com/rec/999.mp3');
  assert.equal(rec.duration_seconds, '48');
});

test('syncAiCallOutcomeToCrmLead writes only verified leads columns (requirement, follow_up_date, state_name, district_name)', async () => {
  const insertedPayloads = [];
  const tenantId = '00000000-0000-0000-0000-000000000001';
  const visitedScopes = [];
  const foreignLead = { id: 'other-tenant-lead', tenant_id: '40000000-0000-4000-8000-000000000002' };
  const fakeAdmin = {
    from(table) {
      if (table === 'leads') {
        return {
          select() {
            let selectedTenant;
            return {
              eq(column, value) {
                visitedScopes.push(['leads', column, value]);
                if (column === 'tenant_id') selectedTenant = value;
                return this;
              },
              or() {
                return {
                  limit: async () => ({
                    data: !selectedTenant || selectedTenant === foreignLead.tenant_id ? [foreignLead] : [],
                  }),
                };
              },
            };
          },
          insert(payload) {
            insertedPayloads.push(payload);
            return {
              select() {
                return { maybeSingle: async () => ({ data: { id: 'lead-101' } }) };
              },
            };
          },
        };
      }
      return {
        update() {
          return {
            eq(column, value) {
              visitedScopes.push([table, column, value]);
              return this;
            },
          };
        },
      };
    },
  };

  const leadId = await syncAiCallOutcomeToCrmLead(fakeAdmin, {
    tenantId,
    phone: '9876543210',
    name: 'Rajesh Sharma',
    companyName: 'Kisan Agro',
    stateName: 'Punjab',
    districtName: 'Ludhiana',
    requirement: 'Rotavator Dealership',
    outcome: 'Interested',
    summary: 'Interested in district distributorship',
    callbackDatetime: '2026-12-10T11:00:00.000+05:30',
    callLogId: 'call-1',
  });

  assert.equal(leadId, 'lead-101');
  assert.equal(insertedPayloads.length, 1);
  assert.equal(insertedPayloads[0].tenant_id, tenantId);
  assert.deepEqual(visitedScopes, [
    ['leads', 'tenant_id', tenantId],
    ['ai_call_logs', 'id', 'call-1'],
    ['ai_call_logs', 'tenant_id', tenantId],
  ]);
  assert.equal(insertedPayloads[0].state_name, 'Punjab');
  assert.equal(insertedPayloads[0].district_name, 'Ludhiana');
  assert.equal(insertedPayloads[0].follow_up_date, '2026-12-10T11:00:00.000+05:30');
  assert.match(insertedPayloads[0].requirement, /Rotavator Dealership/);
  assert.equal('notes' in insertedPayloads[0], false);
  assert.equal('next_follow_up_date' in insertedPayloads[0], false);
});

test('mapLeadRow keeps Business Name and CP Name strictly separated and extracts all labeled Biz/CP contacts', () => {
  const dealerLead = mapLeadRow({
    id: 'lead-dealer-1',
    lead_ref_id: '202612090052795',
    name: '',
    company: 'Sri Sri Tractor Parts',
    cp1_name: null,
    cp2_name: 'Ramesh Reddy',
    phone: '',
    business_contact_1: '9441288950',
    business_contact_2: '9949022699',
    cp2_mobile_1: '9885012345',
    business_email_1: 'srisritractorparts@gmail.com',
    state_name: 'Telangana',
    district_name: 'Karimnagar',
    requirement: 'Spare Parts',
    status: '2;03>Contact Stage>Call not connected',
    our_company: 'NSMLR',
    source: 'Other',
    source_name: 'Mahindra',
  }, new Set(['9441288950']));

  assert.equal(dealerLead.company_name, 'Sri Sri Tractor Parts');
  assert.equal(dealerLead.cp1_name, '');
  assert.equal(dealerLead.cp2_name, 'Ramesh Reddy');
  assert.equal(dealerLead.name, 'Ramesh Reddy');
  assert.equal(dealerLead.mobile, '9441288950');
  assert.equal(dealerLead.mobile_label, 'Business Contact 1');
  assert.equal(dealerLead.business_contacts.length, 2);
  assert.equal(dealerLead.cp_contacts.length, 1);
  assert.equal(dealerLead.all_contacts.length, 3);
  assert.equal(dealerLead.stage, 'Call not connected');
  assert.equal(dealerLead.alreadyInCampaign, true);

  // When no CP name exists anywhere, `name` must remain empty instead of duplicating firm name
  const noCpLead = mapLeadRow({
    id: 'lead-dealer-2',
    name: '',
    company: 'R.R. Enterprises',
    phone: '9978',
    business_contact_1: '99 ***** 78',
  });
  assert.equal(noCpLead.company_name, 'R.R. Enterprises');
  assert.equal(noCpLead.name, '');
  assert.equal(noCpLead.hasValidMobile, false);
  assert.equal(noCpLead.mobile, '');
});

test('mapCsvOrSubmittedContact parses CRM LeadTable CSV export headers without merging numbers or copying Business Name', () => {
  assert.deepEqual(extractValidMobiles('9441288950 | 9949022699'), ['9441288950', '9949022699']);

  const parsed = mapCsvOrSubmittedContact({
    'Business Name': 'Mehta Tractor',
    'CP Name in AIO': 'Omprakash Mehta | Suresh Mehta',
    'Business Contact in AIO': '9785402515 | 9829011223',
    'State': 'Rajasthan',
    'Location Name': 'Kota',
    'Requirement': 'Spare Parts',
    'Status': '1;01>New Stage>New Lead',
  }, 'csv');

  assert.equal(parsed.company_name, 'Mehta Tractor');
  assert.equal(parsed.name, 'Omprakash Mehta');
  assert.equal(parsed.mobile, '9785402515');
  assert.equal(parsed.state, 'Rajasthan');
  assert.equal(parsed.district, 'Kota');
  assert.equal(parsed.custom_1, 'New Lead');
  assert.equal(formatLeadStage('1;01>New Stage>New Lead'), 'New Lead');
});

test('enrichCampaignContacts repairs stale duplicated name using live CRM lead record', () => {
  const leadsById = new Map([
    ['lead-1', {
      id: 'lead-1',
      lead_ref_id: '202612090052746',
      name: '',
      company: 'Kabra Agri Works',
      business_contact_1: '9890834396',
      business_email_1: 'abhikabra2008@gmail.com',
      state_name: 'Rajasthan',
      district_name: 'Bhilwara',
      requirement: 'Spare Parts',
      status: '2;03>Contact Stage>Call not connected',
      our_company: 'NSMLR',
      source_name: 'Mahindra',
    }],
  ]);
  const enriched = enrichCampaignContacts([
    {
      id: 'cc-1',
      lead_id: 'lead-1',
      source_type: 'leads',
      name: 'Kabra Agri Works',
      company_name: 'Kabra Agri Works',
      mobile: '9890834396',
    },
  ], leadsById);

  assert.equal(enriched[0].company_name, 'Kabra Agri Works');
  assert.equal(enriched[0].name, null);
  assert.equal(enriched[0].lead_details.business_emails[0], 'abhikabra2008@gmail.com');
  assert.equal(enriched[0].lead_details.stage, 'Call not connected');
});
