import nodemailer from 'nodemailer';
import { runAsTrustedServerJob } from '@/lib/serverAuthGuard';
import { sendText as sendUnofficialWhatsAppText } from '@/app/actions/whatsappUnofficialAdapter';
import { formatCurrencyINR } from '@/lib/vendorManagement';

function sanitizeEnvUrl() {
  return String(
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.VERCEL_PROJECT_PRODUCTION_URL ||
    ''
  ).trim().replace(/\/+$/, '');
}

export function resolvePortalUrl(settings = null, fallbackOrigin = '') {
  const custom = String(settings?.portal_base_url || '').trim().replace(/\/+$/, '');
  if (custom) {
    return custom.endsWith('/vendor-portal') ? custom : `${custom}/vendor-portal`;
  }
  const base = String(fallbackOrigin || sanitizeEnvUrl() || '').trim().replace(/\/+$/, '');
  if (!base) return '/vendor-portal';
  const withProto = /^https?:\/\//i.test(base) ? base : `https://${base}`;
  return `${withProto}/vendor-portal`;
}

async function resolveTenantSmtp(db, tenantId) {
  const norm = String(tenantId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  const keys = [
    norm ? `messaging_email_config_${norm}` : null,
    'messaging_email_config',
  ].filter(Boolean);

  for (const key of keys) {
    const { data, error } = await db
      .from('system_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();
    if (error || !data?.value) continue;
    const accounts = Array.isArray(data.value.smtp_accounts) ? data.value.smtp_accounts : [];
    const active = accounts.find((a) => a?.enabled !== false && a?.is_default && a?.host && a?.username && a?.password)
      || accounts.find((a) => a?.enabled !== false && a?.host && a?.username && a?.password)
      || (data.value.smtp?.enabled !== false && data.value.smtp?.host && data.value.smtp?.username && data.value.smtp?.password ? data.value.smtp : null);
    if (active) return active;
  }
  return null;
}

async function resolveConnectedWhatsAppInstance(db) {
  const { data, error } = await db
    .from('whatsapp_instances')
    .select('instance_key, status')
    .eq('status', 'CONNECTED')
    .order('last_connected_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data?.instance_key) return null;
  return data.instance_key;
}

async function insertNotificationLog(db, row) {
  try {
    await db.from('vm_notification_logs').insert(row);
  } catch (err) {
    console.warn('vm_notification_logs insert warning:', err?.message);
  }
}

export async function dispatchVendorNotification({
  db,
  tenantId,
  settings = null,
  vendor,
  po = null,
  eventType = 'PO_SENT',
  subject = '',
  messageText = '',
  htmlBody = '',
  channels = null,
}) {
  const results = [];
  const wantEmail = channels ? channels.includes('EMAIL') : settings?.notify_email_enabled !== false;
  const wantWhatsApp = channels ? channels.includes('WHATSAPP') : settings?.notify_whatsapp_enabled !== false;

  // Always log Portal in-app alert so vendor sees it immediately after login
  await insertNotificationLog(db, {
    tenant_id: tenantId,
    event_type: eventType,
    channel: 'PORTAL',
    vendor_id: vendor?.id || null,
    po_id: po?.id || null,
    recipient: vendor?.portal_username || vendor?.vendor_code || vendor?.company_name || '',
    subject,
    message_preview: String(messageText || '').slice(0, 500),
    status: 'SENT',
  });
  results.push({ channel: 'PORTAL', status: 'SENT' });

  // 1. Email via existing tenant SMTP (read-only lookup, zero edits to email_config)
  if (wantEmail) {
    const recipient = String(vendor?.email || '').trim();
    if (!recipient) {
      await insertNotificationLog(db, {
        tenant_id: tenantId,
        event_type: eventType,
        channel: 'EMAIL',
        vendor_id: vendor?.id || null,
        po_id: po?.id || null,
        recipient: '',
        subject,
        message_preview: String(messageText || '').slice(0, 500),
        status: 'SKIPPED',
        error_message: 'Vendor email address is missing.',
      });
      results.push({ channel: 'EMAIL', status: 'SKIPPED', error: 'Vendor email missing' });
    } else {
      try {
        const smtp = await resolveTenantSmtp(db, tenantId);
        if (!smtp) {
          await insertNotificationLog(db, {
            tenant_id: tenantId,
            event_type: eventType,
            channel: 'EMAIL',
            vendor_id: vendor?.id || null,
            po_id: po?.id || null,
            recipient,
            subject,
            message_preview: String(messageText || '').slice(0, 500),
            status: 'SKIPPED',
            error_message: 'No active SMTP account found in Email Configuration.',
          });
          results.push({ channel: 'EMAIL', status: 'SKIPPED', error: 'SMTP not configured' });
        } else {
          const transporter = nodemailer.createTransport({
            host: smtp.host,
            port: Number(smtp.port) || 587,
            secure: Boolean(smtp.secure) || Number(smtp.port) === 465,
            auth: { user: smtp.username, pass: smtp.password },
          });
          await transporter.sendMail({
            from: `"${smtp.from_name || settings?.company_legal_name || 'Procurement Team'}" <${smtp.from_email || smtp.username}>`,
            to: recipient,
            replyTo: smtp.reply_to || smtp.from_email || smtp.username,
            subject,
            text: messageText,
            html: htmlBody || `<pre style="font-family:Inter,Arial,sans-serif;white-space:pre-wrap;line-height:1.6;">${String(messageText || '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</pre>`,
          });
          await insertNotificationLog(db, {
            tenant_id: tenantId,
            event_type: eventType,
            channel: 'EMAIL',
            vendor_id: vendor?.id || null,
            po_id: po?.id || null,
            recipient,
            subject,
            message_preview: String(messageText || '').slice(0, 500),
            status: 'SENT',
          });
          results.push({ channel: 'EMAIL', status: 'SENT' });
        }
      } catch (err) {
        await insertNotificationLog(db, {
          tenant_id: tenantId,
          event_type: eventType,
          channel: 'EMAIL',
          vendor_id: vendor?.id || null,
          po_id: po?.id || null,
          recipient,
          subject,
          message_preview: String(messageText || '').slice(0, 500),
          status: 'FAILED',
          error_message: String(err?.message || 'Email send failed'),
        });
        results.push({ channel: 'EMAIL', status: 'FAILED', error: err?.message });
      }
    }
  }

  // 2. WhatsApp via existing whatsappUnofficialAdapter (read-only call, zero edits to locked WA module)
  if (wantWhatsApp) {
    const phone = String(vendor?.phone || '').replace(/\D/g, '');
    if (!phone || phone.length < 10) {
      await insertNotificationLog(db, {
        tenant_id: tenantId,
        event_type: eventType,
        channel: 'WHATSAPP',
        vendor_id: vendor?.id || null,
        po_id: po?.id || null,
        recipient: vendor?.phone || '',
        subject,
        message_preview: String(messageText || '').slice(0, 500),
        status: 'SKIPPED',
        error_message: 'Valid vendor WhatsApp number is missing.',
      });
      results.push({ channel: 'WHATSAPP', status: 'SKIPPED', error: 'Vendor phone missing' });
    } else {
      try {
        const instanceKey = await resolveConnectedWhatsAppInstance(db);
        if (!instanceKey) {
          await insertNotificationLog(db, {
            tenant_id: tenantId,
            event_type: eventType,
            channel: 'WHATSAPP',
            vendor_id: vendor?.id || null,
            po_id: po?.id || null,
            recipient: phone,
            subject,
            message_preview: String(messageText || '').slice(0, 500),
            status: 'SKIPPED',
            error_message: 'No connected WhatsApp instance found.',
          });
          results.push({ channel: 'WHATSAPP', status: 'SKIPPED', error: 'No connected WA instance' });
        } else {
          const waRes = await runAsTrustedServerJob(() =>
            sendUnofficialWhatsAppText(instanceKey, phone, messageText, tenantId)
          );
          await insertNotificationLog(db, {
            tenant_id: tenantId,
            event_type: eventType,
            channel: 'WHATSAPP',
            vendor_id: vendor?.id || null,
            po_id: po?.id || null,
            recipient: phone,
            subject,
            message_preview: String(messageText || '').slice(0, 500),
            status: waRes?.success ? 'SENT' : 'FAILED',
            error_message: waRes?.success ? '' : String(waRes?.error || 'WhatsApp dispatch failed'),
          });
          results.push({
            channel: 'WHATSAPP',
            status: waRes?.success ? 'SENT' : 'FAILED',
            error: waRes?.error || '',
          });
        }
      } catch (err) {
        await insertNotificationLog(db, {
          tenant_id: tenantId,
          event_type: eventType,
          channel: 'WHATSAPP',
          vendor_id: vendor?.id || null,
          po_id: po?.id || null,
          recipient: phone,
          subject,
          message_preview: String(messageText || '').slice(0, 500),
          status: 'FAILED',
          error_message: String(err?.message || 'WhatsApp send failed'),
        });
        results.push({ channel: 'WHATSAPP', status: 'FAILED', error: err?.message });
      }
    }
  }

  return results;
}

export function buildPoNotificationMessage({ po, vendor, settings, portalUrl, eventLabel = 'New Purchase Order Issued' }) {
  const company = settings?.company_legal_name || 'Our Company';
  const items = Array.isArray(po?.line_items) ? po.line_items : [];
  const itemLines = items
    .slice(0, 8)
    .map((i, idx) => `${idx + 1}. ${i.name} (${i.qty} ${i.uom}) — ${formatCurrencyINR(i.line_total)}`)
    .join('\n');
  const extraCount = items.length > 8 ? `\n... +${items.length - 8} more item(s)` : '';
  const dueLine = po?.order_type === 'SERVICE'
    ? `Service Period: ${po?.service_start_date || '-'} to ${po?.service_end_date || '-'}`
    : `Expected Delivery: ${po?.expected_delivery_date || 'As agreed'}`;

  const subject = `${eventLabel}: ${po?.po_number}${po?.revision > 0 ? ` (Rev-${po.revision})` : ''} — ${company}`;
  const text = [
    `Hello ${vendor?.primary_contact_name || vendor?.company_name},`,
    ``,
    `${eventLabel} from *${company}*.`,
    ``,
    `*PO Number:* ${po?.po_number}${po?.revision > 0 ? ` (Rev-${po.revision})` : ''}`,
    `*Type:* ${po?.order_type}`,
    `*PO Date:* ${po?.po_date}`,
    `*${dueLine}*`,
    `*Total Value (incl. GST):* ${formatCurrencyINR(po?.grand_total)}`,
    `*Payment Terms:* ${po?.payment_terms || 'Net 30'}`,
    ``,
    `*Items Summary:*`,
    itemLines + extraCount,
    ``,
    `Please login to the Vendor Portal to Accept/Reject this PO, submit dispatch/service updates & upload invoice:`,
    `${portalUrl}`,
    `Username: ${vendor?.portal_username || vendor?.vendor_code}`,
    ``,
    `Thank you,\n${company} Procurement Team`,
  ].join('\n');

  return { subject, text };
}

export function buildPaymentNotificationMessage({ invoice, po, vendor, settings, portalUrl }) {
  const company = settings?.company_legal_name || 'Our Company';
  const subject = `Payment Released for Invoice ${invoice?.invoice_number} — ${company}`;
  const text = [
    `Hello ${vendor?.primary_contact_name || vendor?.company_name},`,
    ``,
    `Payment update from *${company}*:`,
    `*Invoice No:* ${invoice?.invoice_number}`,
    `*PO No:* ${po?.po_number || '-'}`,
    `*Payment Status:* ${invoice?.payment_status}`,
    `*Paid Amount:* ${formatCurrencyINR(invoice?.paid_amount)}`,
    `*Payment Mode:* ${invoice?.payment_mode || 'Bank Transfer'}`,
    `*UTR / Ref No:* ${invoice?.utr_number || '-'}`,
    ``,
    `View full ledger on Vendor Portal: ${portalUrl}`,
    ``,
    `Thank you,\n${company} Accounts Team`,
  ].join('\n');
  return { subject, text };
}
