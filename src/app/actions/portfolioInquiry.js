'use server';

import { headers } from 'next/headers';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from '@/lib/serverAuthGuard';

const adminClient = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export async function submitPortfolioInquiry(formData) {
  try {
    let clientIp = 'unknown';
    try {
      const h = await headers();
      const fwd = h.get('x-forwarded-for');
      clientIp = (fwd ? fwd.split(',')[0]?.trim() : h.get('x-real-ip')?.trim()) || 'unknown';
    } catch {}

    const rate = checkRateLimit(`portfolio_inquiry:${clientIp}`, {
      maxRequests: 5,
      windowMs: 15 * 60_000,
    });
    if (!rate.allowed) {
      return {
        success: false,
        error: 'Too many inquiries submitted. Please wait a few minutes before trying again.',
      };
    }

    const safeInput = formData && typeof formData === 'object' ? formData : {};
    const name = String(safeInput.name || '').trim().slice(0, 120);
    const phone = String(safeInput.phone || '').trim().slice(0, 30);
    const email = String(safeInput.email || '').trim().slice(0, 150);
    const company = String(safeInput.company || '').trim().slice(0, 150);
    const service = String(safeInput.service || '').trim().slice(0, 150);
    const message = String(safeInput.message || '').trim().slice(0, 2000);

    if (!name || !phone) {
      return { success: false, error: 'Name and Phone / WhatsApp number are required.' };
    }

    const payload = {
      name,
      phone,
      email,
      company: company || 'Direct Client Inquiry',
      service_required: service || 'General Automation Inquiry',
      notes: `[Website Inquiry via supujacreations.com]\nService: ${service || 'Not specified'}\nMessage: ${message || 'No additional details'}\nSubmitted At: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`,
      status: 'NEW',
      source: 'Website Portfolio',
      created_at: new Date().toISOString()
    };

    // Attempt to insert into leads table if available
    try {
      const { data, error } = await adminClient.from('leads').insert([payload]).select();
      if (error) {
        console.warn('Could not insert directly to leads table, logging locally:', error.message);
      } else {
        try {
          const { resolveApproverUserIds, triggerPushAlert } = await import('@/utils/fcmPushSender');
          const { buildNotificationUrl, mapLeadStatusToStageCode } = await import('@/utils/notificationDeepLink');
          const inquiryTenantId = data?.[0]?.tenant_id || 'TNT00001';
          const stageCode = mapLeadStatusToStageCode(data?.[0]?.status || 'NEW');
          const adminIds = await resolveApproverUserIds({ tenantId: inquiryTenantId, company: 'SuPuja Creations' });
          if (adminIds.length > 0) {
            await triggerPushAlert({
              userIds: adminIds,
              tenantId: inquiryTenantId,
              company: 'SuPuja Creations',
              title: `🌐 New Portfolio Inquiry: ${payload.company || payload.name}`,
              body: `${payload.name} (${payload.phone}) • ${payload.service_required}`,
              url: buildNotificationUrl('/leads', {
                stage: stageCode,
                leadId: data?.[0]?.id || '',
                q: payload.phone || payload.company || payload.name || ''
              }),
              tag: `portfolio-inquiry-${data?.[0]?.id || Date.now()}`,
              data: { type: 'portfolio_inquiry', leadId: String(data?.[0]?.id || ''), stage: stageCode }
            });
          }
        } catch {}
      }
    } catch (dbErr) {
      console.warn('Database lead insert skipped:', dbErr.message);
    }

    return { 
      success: true, 
      message: 'Thank you! Your inquiry has been received. Sujit Kumar Gupta / SuPuja Creations team will connect with you shortly.' 
    };
  } catch (err) {
    console.error('Portfolio inquiry error:', err);
    return { success: false, error: 'Failed to submit inquiry. Please connect via WhatsApp or email directly.' };
  }
}
