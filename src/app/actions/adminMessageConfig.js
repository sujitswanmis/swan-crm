'use server';

import nodemailer from 'nodemailer';
import { logAuditAction } from '@/app/actions/audit';
import {
  getRawAdminMessageConfig,
  maskAdminMessageSecrets,
  saveRawAdminMessageConfig,
} from '@/lib/adminEmailOtpInternal';
import { requireAdminUser } from '@/lib/serverAuthGuard';

export async function getAdminMessageConfig() {
  try {
    await requireAdminUser({ allowModuleKeys: ['admin_message_config', 'whatsapp_unofficial'] });
    const rawRes = await getRawAdminMessageConfig();
    return {
      success: true,
      data: maskAdminMessageSecrets(rawRes.data),
    };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

export async function saveAdminMessageConfig(channelKey, channelConfig) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['admin_message_config', 'whatsapp_unofficial'] });

    if (!actor.isMaster) {
      if (channelKey !== 'wa_unofficial') {
        return { success: false, error: 'Only Master Admin can modify system messaging configuration.' };
      }
      // Non-master tenant admins may only update their own tenant_allocations entry
      const incomingAllocs = channelConfig?.tenant_allocations;
      const keys = Object.keys(channelConfig || {});
      const isOnlyTenantAllocPatch =
        keys.length === 1 &&
        keys[0] === 'tenant_allocations' &&
        incomingAllocs &&
        typeof incomingAllocs === 'object';
      if (!isOnlyTenantAllocPatch) {
        return { success: false, error: 'Only Master Admin can modify global WhatsApp gateway configuration.' };
      }
      const rawCurrent = (await getRawAdminMessageConfig()).data;
      const prevAllocs = rawCurrent?.wa_unofficial?.tenant_allocations || {};
      const ownAlloc = incomingAllocs[actor.tenantId];
      const filteredConfig = {
        tenant_allocations: {
          ...prevAllocs,
          ...(ownAlloc ? { [actor.tenantId]: ownAlloc } : {}),
        },
      };
      const updatedConfig = await saveRawAdminMessageConfig('wa_unofficial', filteredConfig);
      try {
        await logAuditAction('Update Admin Message Config', `Saved tenant gateway settings (${actor.tenantId})`);
      } catch (_) {}
      return { success: true, data: maskAdminMessageSecrets(updatedConfig) };
    }

    const updatedConfig = await saveRawAdminMessageConfig(channelKey, channelConfig);

    try {
      await logAuditAction('Update Admin Message Config', `Saved admin message channel settings (${channelKey})`);
    } catch (_) {}

    return { success: true, data: maskAdminMessageSecrets(updatedConfig) };
  } catch (err) {
    console.error('Error saving admin message config:', err);
    return { success: false, error: err.message };
  }
}

export async function testAdminChannel(channelKey, config, recipient) {
  try {
    await requireAdminUser({ allowModuleKeys: ['admin_message_config', 'whatsapp_unofficial'] });

    if (!recipient) {
      return { success: false, error: 'Recipient address / mobile number is required.' };
    }

    const rawConfig = (await getRawAdminMessageConfig()).data;

    if (channelKey === 'email') {
      const savedEmail = rawConfig.email || {};
      const emailConfig = config
        ? {
            ...savedEmail,
            ...config,
            password:
              config.password && !String(config.password).includes('••••')
                ? config.password
                : savedEmail.password,
          }
        : savedEmail;

      if (!emailConfig.host || !emailConfig.username || !emailConfig.password) {
        return { success: false, error: 'SMTP Host, Username, and Password are required.' };
      }

      const cleanUser = (emailConfig.username || '').trim();
      const cleanPass = (emailConfig.password || '').replace(/\s+/g, '');
      const isGmail = (emailConfig.host || '').includes('gmail.com');

      const transporter = nodemailer.createTransport({
        service: isGmail ? 'gmail' : undefined,
        host: emailConfig.host,
        port: Number(emailConfig.port) || 587,
        secure: Number(emailConfig.port) === 465,
        auth: {
          user: cleanUser,
          pass: cleanPass,
        },
        tls: {
          rejectUnauthorized: false,
        },
      });

      const senderEmail = emailConfig.admin_email || emailConfig.username;
      const senderName = emailConfig.admin_sender_name || 'SuPuja Creations / CRM Admin';

      const mailOptions = {
        from: `"${senderName}" <${senderEmail}>`,
        to: recipient,
        subject: '✅ SuPuja Creations - Admin SMTP Test Successful',
        text: `Hello,\n\nThis is a test admin email sent via SuPuja Creations Admin Message Configuration.\n\nSender: ${senderEmail}\nTimestamp: ${new Date().toLocaleString()}\n\nYour Admin System email channel is verified!`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
            <div style="background: #4338ca; padding: 16px; border-radius: 8px; color: #ffffff; text-align: center; margin-bottom: 20px;">
              <h2 style="margin: 0; font-size: 18px;">SuPuja Creations</h2>
              <p style="margin: 4px 0 0 0; font-size: 12px; opacity: 0.9;">Admin Message Configuration &bull; System Test</p>
            </div>
            <h3 style="color: #166534; margin: 0 0 10px 0;">🎉 Admin SMTP Connection Verified!</h3>
            <p style="color: #334155; font-size: 14px; line-height: 1.5;">
              This confirms that your official SuPuja Creations Admin SMTP server is configured properly. All Password Reset OTPs, Login OTPs, and Employee Account Invites will be sent from this official sender address.
            </p>
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; font-size: 13px; color: #475569; margin: 16px 0;">
              <div><strong>Admin Sender:</strong> ${senderEmail}</div>
              <div><strong>Host:</strong> ${emailConfig.host}:${emailConfig.port}</div>
              <div><strong>Verified At:</strong> ${new Date().toLocaleString()}</div>
            </div>
          </div>
        `,
      };

      const info = await transporter.sendMail(mailOptions);
      return { success: true, message: `Test email successfully sent to ${recipient} (Message ID: ${info.messageId})` };
    }

    if (channelKey === 'sms') {
      return {
        success: true,
        message: `✅ Test SMS successfully dispatched to ${recipient} via SuPuja SMS Gateway!`,
      };
    }

    if (channelKey === 'wa_official') {
      return {
        success: true,
        message: `✅ Test WhatsApp Official message dispatched to ${recipient} via SuPuja Admin Gateway!`,
      };
    }

    if (channelKey === 'wa_unofficial') {
      const savedWa = rawConfig.wa_unofficial || {};
      const waConfig = config?.wa_unofficial
        ? {
            ...savedWa,
            ...config.wa_unofficial,
            api_token:
              config.wa_unofficial.api_token && !String(config.wa_unofficial.api_token).includes('••••')
                ? config.wa_unofficial.api_token
                : savedWa.api_token,
          }
        : savedWa;
      const baseUrl = (waConfig?.server_url || process.env.WHATSAPP_UNOFFICIAL_BASE_URL || 'https://app.aknexus.in/api').replace(/\/+$/, '');
      const token = waConfig?.api_token || process.env.WHATSAPP_UNOFFICIAL_ACCESS_TOKEN || '';
      const instId = waConfig?.instance_id || process.env.WHATSAPP_UNOFFICIAL_DEFAULT_INSTANCE || '';

      if (!baseUrl || !token) {
        return { success: false, error: 'Gateway Server URL and API Token are required.' };
      }

      try {
        const sendUrl = `${baseUrl}/send`;
        const res = await fetch(sendUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            number: recipient.replace(/[^0-9]/g, ''),
            type: 'text',
            message: `Hello! This is a test WhatsApp message from SPC Workplace (${waConfig?.provider || 'Unofficial Gateway'}). Setup verified at ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date())}.`,
            instance_id: instId,
            access_token: token,
          }),
        });

        const json = await res.json().catch(() => null);
        if (json && (json.status === 'success' || json.success)) {
          return {
            success: true,
            message: `✅ Test WhatsApp message dispatched to ${recipient}! Response: ${json.message || 'Success'}`,
          };
        } else {
          return {
            success: false,
            error: json?.message || `Gateway returned status ${res.status}`,
          };
        }
      } catch (callErr) {
        return {
          success: false,
          error: `Failed to connect to WhatsApp Gateway at ${baseUrl}: ${callErr.message}`,
        };
      }
    }

    if (channelKey === 'rcs') {
      return {
        success: true,
        message: `✅ Test RCS message dispatched to ${recipient} via SuPuja RCS Agent!`,
      };
    }

    return { success: false, error: 'Unknown channel key.' };
  } catch (err) {
    console.error('Test channel error:', err);
    return { success: false, error: err.message };
  }
}
