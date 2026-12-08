import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from '@/lib/serverAuthGuard';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function timingSafeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractClientIp(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}

function normalizePhone(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return digits;
}

export async function POST(request) {
  try {
    if (!supabaseUrl || !supabaseServiceKey) {
      return NextResponse.json(
        { success: false, error: 'Database service configuration missing' },
        { status: 500 }
      );
    }

    const clientIp = extractClientIp(request);
    const rate = checkRateLimit(`lead_webhook:${clientIp}`, {
      maxRequests: 60,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many requests. Please slow down.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
      );
    }

    // 1. Authenticate Request (strictly require configured CRM_WEBHOOK_API_KEY)
    const validKey = String(process.env.CRM_WEBHOOK_API_KEY || '').trim();
    if (!validKey) {
      return NextResponse.json(
        { success: false, error: 'Lead webhook API key is not configured on the server' },
        { status: 503 }
      );
    }

    const authHeader = request.headers.get('authorization') || '';
    const xApiKey = request.headers.get('x-api-key') || '';
    const bearerToken = authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const token = String(bearerToken || xApiKey || '').trim();

    if (!token || !timingSafeEqualStr(token, validKey)) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Invalid or missing API Key' },
        { status: 401 }
      );
    }

    // 2. Parse Body
    let body = {};
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON payload' },
        { status: 400 }
      );
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON payload' },
        { status: 400 }
      );
    }

    const name = String(body.name || body.full_name || body.contact_name || '').trim().slice(0, 150);
    const rawPhone = String(body.phone || body.mobile || body.contact_number || body.phone_number || '').trim().slice(0, 40);
    const email = String(body.email || body.email_address || '').trim().toLowerCase().slice(0, 200);
    const source = String(body.source || body.lead_source || 'Website Webhook').trim().slice(0, 100);
    const company = String(body.company || body.firm_name || body.business_name || '').trim().slice(0, 200);
    const city = String(body.city || body.city_name || body.district || '').trim().slice(0, 100);
    const state = String(body.state || body.state_name || '').trim().slice(0, 100);
    const notes = String(body.notes || body.message || body.inquiry || body.requirement || '').trim().slice(0, 4000);

    const normalizedPhone = normalizePhone(rawPhone);

    if (!normalizedPhone && !email && !name) {
      return NextResponse.json(
        { success: false, error: 'Missing lead identifier. At least phone, email, or name is required.' },
        { status: 400 }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // 3. Optional duplicate check if phone is provided
    if (normalizedPhone && normalizedPhone.length === 10) {
      const { data: existingLeads } = await supabase
        .from('leads')
        .select('id, lead_ref_id, name, phone, status, created_at')
        .or(`phone.ilike.%${normalizedPhone}%,business_contact_1.ilike.%${normalizedPhone}%`)
        .limit(1);

      if (existingLeads && existingLeads.length > 0) {
        const existing = existingLeads[0];
        // If existing lead found, add note/activity record
        if (notes) {
          try {
            await supabase.from('lead_notes').insert([{
              lead_id: existing.id,
              note_text: `[Inbound Webhook Resubmission]: ${notes} (Source: ${source})`,
              created_by: 'System Webhook'
            }]);
          } catch {
            // Non-blocking note insertion
          }
        }

        return NextResponse.json({
          success: true,
          status: 'duplicate_updated',
          message: 'Existing lead found. Inbound submission logged.',
          lead_id: existing.id,
          lead_ref_id: existing.lead_ref_id
        });
      }
    }

    // 4. Create New Lead
    const leadPayload = {
      name: name || 'Website Visitor',
      phone: normalizedPhone || rawPhone,
      email: email || null,
      company: company || null,
      source: source,
      city_name: city || null,
      state_name: state || null,
      status: '1;01>New Stage>New Lead',
      created_by: 'Inbound Webhook API',
      entry_by: 'System Webhook',
      created_at: new Date().toISOString()
    };

    const { data: newLead, error: insertError } = await supabase
      .from('leads')
      .insert([leadPayload])
      .select()
      .single();

    if (insertError) {
      console.error('Webhook Lead Insertion Error:', insertError);
      return NextResponse.json(
        { success: false, error: insertError.message || 'Database insertion failed' },
        { status: 500 }
      );
    }

    // 5. Generate formatted lead_ref_id
    let leadRefId = `LD-${Date.now().toString().slice(-6)}`;
    try {
      const { count } = await supabase.from('leads').select('*', { count: 'exact', head: true });
      const d = new Date();
      const dateStr = d.toISOString().split('T')[0].replace(/-/g, '');
      const seq = String(count || 1).padStart(7, '0');
      leadRefId = `${dateStr}${seq}`;
      await supabase.from('leads').update({ lead_ref_id: leadRefId }).eq('id', newLead.id);
    } catch {
      // Non-blocking fallback
    }

    // 6. Log initial note if notes/requirement provided
    if (notes && newLead.id) {
      try {
        await supabase.from('lead_notes').insert([{
          lead_id: newLead.id,
          note_text: `Inquiry / Requirement: ${notes}`,
          created_by: 'System Webhook'
        }]);
      } catch {
        // Non-blocking
      }
    }

    // 7. Non-blocking Mobile / Desktop Push Alert for New Inbound Lead
    try {
      const { resolveApproverUserIds, triggerPushAlert } = await import('@/utils/fcmPushSender');
      const { buildNotificationUrl, mapLeadStatusToStageCode } = await import('@/utils/notificationDeepLink');
      const leadTenantId = newLead.tenant_id || '00000000-0000-0000-0000-000000000001';
      const leadCompany = newLead.our_company || '';
      const stageCode = mapLeadStatusToStageCode(newLead.status || 'NEW');
      const targetUserIds = newLead.assigned_to
        ? [newLead.assigned_to]
        : await resolveApproverUserIds({ tenantId: leadTenantId, company: leadCompany });
      if (targetUserIds.length > 0) {
        await triggerPushAlert({
          userIds: targetUserIds,
          tenantId: leadTenantId,
          company: leadCompany,
          title: `📥 New Inbound Lead (${stageCode}): ${company || name || 'Website Visitor'}`,
          body: `Source: ${source || 'Webhook'}${normalizedPhone || rawPhone ? ` • 📞 ${normalizedPhone || rawPhone}` : ''}`,
          url: buildNotificationUrl('/leads', {
            stage: stageCode,
            leadId: newLead.id,
            q: leadRefId || normalizedPhone || rawPhone || company || name || ''
          }),
          tag: `lead-webhook-${newLead.id}`,
          data: { type: 'lead_webhook_created', leadId: String(newLead.id), leadRefId: String(leadRefId), stage: stageCode }
        });
      }
    } catch {}

    return NextResponse.json({
      success: true,
      status: 'created',
      message: 'Lead created successfully via Inbound Webhook',
      lead_id: newLead.id,
      lead_ref_id: leadRefId
    });

  } catch (err) {
    console.error('Unhandled Webhook Error:', err);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
