import 'server-only';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import fs from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';

const CONFIG_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'admin_message_settings.json');

function getAdminClient() {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

export const DEFAULT_ADMIN_MESSAGE_CONFIG = {
  wa_official: {
    enabled: true,
    provider: 'Meta Cloud API (SuPuja Creations)',
    api_key: '',
    phone_number_id: '',
    waba_id: '',
    otp_template_name: 'supuja_admin_otp_auth',
    invite_template_name: 'supuja_admin_employee_invite',
  },
  wa_unofficial: {
    enabled: true,
    provider: 'aknexus',
    server_url: process.env.WHATSAPP_UNOFFICIAL_BASE_URL || 'https://app.aknexus.in/api',
    instance_id: process.env.WHATSAPP_UNOFFICIAL_DEFAULT_INSTANCE || '',
    api_token: process.env.WHATSAPP_UNOFFICIAL_ACCESS_TOKEN || '',
    phone_id: '',
    max_scanned_instances: 5,
  },
  sms: {
    enabled: true,
    provider: 'Fast2SMS / DLT Transactional Gateway',
    api_key: '',
    sender_id: 'SUPUJA',
    entity_id: '',
    otp_dlt_template_id: '',
    otp_sms_format:
      'Your SuPuja SPC Workplace verification OTP is {#var#}. Valid for 10 mins. Do not share with anyone.',
  },
  rcs: {
    enabled: false,
    agent_id: 'supuja-creations-rcs-bot',
    bearer_token: '',
    webhook_url: '',
  },
  email: {
    enabled: true,
    host: 'smtp.gmail.com',
    port: 587,
    secure: false,
    username: '',
    password: '',
    admin_sender_name: 'SuPuja Creations / CRM Admin',
    admin_email: '',
    templates: {
      password_reset_otp: {
        subject: '🔐 [SuPuja Creations] Password Reset OTP: {{otp}}',
        body: `Hello {{name}},

You have requested to reset your password for the SPC Workplace account.

Your 6-Digit Admin Security OTP Code is:
👉 {{otp}} 👈

This code is valid for 10 minutes. If you did not request this, please contact your CRM administrator immediately.

Regards,
SuPuja Creations / CRM Admin Team`,
      },
      login_otp: {
        subject: '🔑 [SuPuja Creations] Login Verification OTP: {{otp}}',
        body: `Hello {{name}},

Your 6-Digit Login Verification Code for SPC Workplace is:
👉 {{otp}} 👈

Enter this code on the login screen to complete your sign in.

Regards,
SuPuja Creations / Authentication Gateway`,
      },
      signup_verification_otp: {
        subject: '📝 [SuPuja Creations] Workspace Signup Verification OTP: {{otp}}',
        body: `Hello {{name}},

You (or someone using your email) requested a new Workspace Free Trial registration on SPC Workspace (SuPuja Creations).

Your 6-Digit Email Verification Code is:
👉 {{otp}} 👈

Enter this code on the Workspace Signup screen to verify your email address. This is NOT a login attempt on an existing account.

Regards,
SuPuja Creations / Workspace Onboarding`,
      },
      welcome_employee: {
        subject: '👋 Welcome to SPC Workplace - Account Created (SuPuja Creations)',
        body: `Hello {{name}},

Welcome! Your official SPC Workplace account has been registered by the administration.

Account Details:
- Employee ID: {{emp_id}}
- Official Email: {{email}}

Please click the link below to set your account password and get started:
{{reset_link}}

Regards,
SuPuja Creations Administration`,
      },
      welcome_tenant: {
        subject: '🏢 Welcome to SPC Workspace — {{company}} Approved ({{tenant_code}})',
        body: `Hello {{name}},

Congratulations! Your company workspace "{{company}}" has been approved and activated on SPC Workspace (SuPuja Creations).

Workspace Details:
- Tenant Code: {{tenant_code}}
- Admin Login Email: {{email}}
- Trial Plan: {{trial_days}} Days ({{seats}} Seats)

Sign in now using the email & password you created during registration:
{{login_url}}

Regards,
SuPuja Creations / Workspace Onboarding Team`,
      },
    },
  },
};

function maskSecretValue(val) {
  if (!val || typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.includes('••••')) return trimmed;
  if (trimmed.length <= 6) return '••••••';
  return `${trimmed.slice(0, 2)}••••••••${trimmed.slice(-2)}`;
}

export function maskAdminMessageSecrets(config) {
  if (!config || typeof config !== 'object') return config;
  const cloned = JSON.parse(JSON.stringify(config));

  if (cloned.wa_official) {
    cloned.wa_official.is_configured = Boolean(cloned.wa_official.api_key);
    cloned.wa_official.api_key = maskSecretValue(cloned.wa_official.api_key);
  }
  if (cloned.wa_unofficial) {
    cloned.wa_unofficial.is_configured = Boolean(cloned.wa_unofficial.api_token);
    cloned.wa_unofficial.api_token = maskSecretValue(cloned.wa_unofficial.api_token);
    if (cloned.wa_unofficial.tenant_allocations && typeof cloned.wa_unofficial.tenant_allocations === 'object') {
      for (const [tid, alloc] of Object.entries(cloned.wa_unofficial.tenant_allocations)) {
        if (alloc && typeof alloc === 'object') {
          cloned.wa_unofficial.tenant_allocations[tid] = {
            ...alloc,
            api_token: maskSecretValue(alloc.api_token || ''),
            ...(alloc.access_token ? { access_token: maskSecretValue(alloc.access_token) } : {}),
          };
        }
      }
    }
  }
  if (cloned.sms) {
    cloned.sms.is_configured = Boolean(cloned.sms.api_key);
    cloned.sms.api_key = maskSecretValue(cloned.sms.api_key);
  }
  if (cloned.rcs) {
    cloned.rcs.is_configured = Boolean(cloned.rcs.bearer_token);
    cloned.rcs.bearer_token = maskSecretValue(cloned.rcs.bearer_token);
  }
  if (cloned.email) {
    cloned.email.is_configured = Boolean(cloned.email.password);
    cloned.email.password = maskSecretValue(cloned.email.password);
  }

  return cloned;
}

function resolveSecret(incoming, existing) {
  if (incoming === undefined) return existing || '';
  if (typeof incoming === 'string' && incoming.includes('••••')) return existing || '';
  return typeof incoming === 'string' ? incoming : (existing || '');
}

export function preserveMaskedSecrets(incomingConfig, existingConfig) {
  const base = existingConfig || DEFAULT_ADMIN_MESSAGE_CONFIG;
  const next = JSON.parse(JSON.stringify(incomingConfig || {}));

  if (next.wa_official) {
    next.wa_official.api_key = resolveSecret(next.wa_official.api_key, base.wa_official?.api_key);
  }
  if (next.wa_unofficial) {
    next.wa_unofficial.api_token = resolveSecret(next.wa_unofficial.api_token, base.wa_unofficial?.api_token);
    if (next.wa_unofficial.tenant_allocations && typeof next.wa_unofficial.tenant_allocations === 'object') {
      const existingAllocs = base.wa_unofficial?.tenant_allocations || {};
      for (const [tid, alloc] of Object.entries(next.wa_unofficial.tenant_allocations)) {
        if (alloc && typeof alloc === 'object') {
          const prevAlloc = existingAllocs[tid] || {};
          alloc.api_token = resolveSecret(alloc.api_token, prevAlloc.api_token);
          if (alloc.access_token !== undefined) {
            alloc.access_token = resolveSecret(alloc.access_token, prevAlloc.access_token);
          }
        }
      }
    }
  }
  if (next.sms) {
    next.sms.api_key = resolveSecret(next.sms.api_key, base.sms?.api_key);
  }
  if (next.rcs) {
    next.rcs.bearer_token = resolveSecret(next.rcs.bearer_token, base.rcs?.bearer_token);
  }
  if (next.email) {
    next.email.password = resolveSecret(next.email.password, base.email?.password);
  }

  return next;
}

async function readConfigFile() {
  try {
    const raw = await fs.readFile(CONFIG_FILE_PATH, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function writeConfigFile(data) {
  try {
    await fs.writeFile(CONFIG_FILE_PATH, JSON.stringify(data, null, 2), 'utf-8');
  } catch (e) {
    console.warn('Could not write to local admin_message_settings.json:', e.message);
  }
}

function mergeWithDefaults(src) {
  return {
    wa_official: { ...DEFAULT_ADMIN_MESSAGE_CONFIG.wa_official, ...(src?.wa_official || {}) },
    wa_unofficial: { ...DEFAULT_ADMIN_MESSAGE_CONFIG.wa_unofficial, ...(src?.wa_unofficial || {}) },
    sms: { ...DEFAULT_ADMIN_MESSAGE_CONFIG.sms, ...(src?.sms || {}) },
    rcs: { ...DEFAULT_ADMIN_MESSAGE_CONFIG.rcs, ...(src?.rcs || {}) },
    email: {
      ...DEFAULT_ADMIN_MESSAGE_CONFIG.email,
      ...(src?.email || {}),
      templates: {
        ...DEFAULT_ADMIN_MESSAGE_CONFIG.email.templates,
        ...(src?.email?.templates || {}),
      },
    },
  };
}

export async function getRawAdminMessageConfig() {
  const fileConfig = await readConfigFile();
  const adminClient = getAdminClient();

  try {
    const { data, error } = await adminClient
      .from('admin_message_settings')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!error && data && data.config) {
      return { success: true, data: mergeWithDefaults(data.config) };
    }
  } catch {
    // Table may not exist yet
  }

  if (fileConfig) {
    return { success: true, data: mergeWithDefaults(fileConfig) };
  }

  return { success: true, data: DEFAULT_ADMIN_MESSAGE_CONFIG };
}

export async function saveRawAdminMessageConfig(channelKey, channelConfig) {
  const currentRes = await getRawAdminMessageConfig();
  const currentConfig = currentRes.data || DEFAULT_ADMIN_MESSAGE_CONFIG;

  let candidateConfig;
  if (channelKey === 'all') {
    candidateConfig = channelConfig;
  } else {
    candidateConfig = {
      ...currentConfig,
      [channelKey]: {
        ...currentConfig[channelKey],
        ...channelConfig,
      },
    };
  }

  const updatedConfig = preserveMaskedSecrets(candidateConfig, currentConfig);

  await writeConfigFile(updatedConfig);

  try {
    const adminClient = getAdminClient();
    const { data: existing } = await adminClient
      .from('admin_message_settings')
      .select('id')
      .limit(1)
      .maybeSingle();

    if (existing) {
      await adminClient
        .from('admin_message_settings')
        .update({
          config: updatedConfig,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existing.id);
    } else {
      await adminClient.from('admin_message_settings').insert([
        {
          config: updatedConfig,
          created_at: new Date().toISOString(),
        },
      ]);
    }
  } catch (dbErr) {
    console.warn('Supabase admin_message_settings write notice (saved to config file):', dbErr.message);
  }

  return updatedConfig;
}

export async function sendAdminAccountEmailOtp(toEmail, otpCode, templateKey = 'password_reset_otp', context = {}) {
  try {
    const configRes = await getRawAdminMessageConfig();
    const emailConfig = configRes.data?.email;
    if (!emailConfig || !emailConfig.host || !emailConfig.username || !emailConfig.password) {
      return { success: false, error: 'SuPuja Creations Admin SMTP is not configured.' };
    }

    const tpls = emailConfig.templates || DEFAULT_ADMIN_MESSAGE_CONFIG.email.templates;
    const template =
      tpls[templateKey] ||
      tpls.password_reset_otp ||
      DEFAULT_ADMIN_MESSAGE_CONFIG.email.templates.password_reset_otp;

    const vars = {
      name: context.name || 'User',
      otp: otpCode,
      company: context.company || 'SuPuja Creations / SPC Workplace',
      email: toEmail,
      emp_id: context.emp_id || '',
      reset_link: context.reset_link || '',
      tenant_code: context.tenant_code || '',
      trial_days: context.trial_days || '',
      seats: context.seats || '',
      login_url: context.login_url || '',
    };

    let subject = template.subject || '🔐 Security OTP: {{otp}}';
    let body = template.body || 'Your OTP is {{otp}}';

    Object.keys(vars).forEach((k) => {
      const reg = new RegExp(`{{${k}}}`, 'g');
      subject = subject.replace(reg, vars[k]);
      body = body.replace(reg, vars[k]);
    });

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
      to: toEmail,
      subject,
      text: body,
      html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 28px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h2 style="margin: 0; color: #4338ca; font-size: 22px; font-weight: 700;">SuPuja Creations</h2>
            <p style="margin: 4px 0 0 0; font-size: 13px; color: #64748b;">SPC Workplace &bull; Official Administrative Security</p>
          </div>
          <div style="padding: 22px; background: #f8fafc; border-radius: 10px; border: 1px solid #e2e8f0;">
            <p style="font-size: 15px; color: #1e293b; margin: 0 0 12px 0;">Hello <strong>${vars.name}</strong>,</p>
            <p style="font-size: 14px; color: #475569; line-height: 1.5; margin: 0 0 20px 0;">
              ${
                templateKey === 'welcome_tenant'
                  ? `Congratulations! Your workspace <strong>${vars.company}</strong> (${vars.tenant_code || 'Active'}) has been approved and activated by SuPuja Creations.`
                  : vars.reset_link
                    ? 'Your CRM Administrator has sent you a password setup & activation link for your SPC Workplace account. Click the button below to create your password:'
                    : context.purpose_text ||
                      (templateKey === 'signup_verification_otp'
                        ? 'Please use the verification code below to confirm your email for a new SPC Workspace trial registration (this is not an existing-account login):'
                        : 'Please use the verification code below for your SPC Workplace account:')
              }
            </p>
            ${
              templateKey === 'welcome_tenant'
                ? `
              <div style="background: #ffffff; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin: 16px 0; font-size: 13px; color: #334155; line-height: 1.7;">
                <div><strong>Workspace Code:</strong> ${vars.tenant_code || '-'}</div>
                <div><strong>Admin Login Email:</strong> ${vars.email}</div>
                <div><strong>Trial Plan:</strong> ${vars.trial_days || '3'} Days (${vars.seats || '3'} Seats)</div>
              </div>
              ${
                vars.login_url
                  ? `<div style="text-align: center; margin: 22px 0;">
                      <a href="${vars.login_url}" style="display: inline-block; background: #4338ca; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 700; font-size: 15px; box-shadow: 0 4px 6px -1px rgba(67, 56, 202, 0.3);">
                        🏢 Sign In to Your Workspace
                      </a>
                    </div>`
                  : ''
              }
            `
                : vars.reset_link
                  ? `
              <div style="text-align: center; margin: 24px 0;">
                <a href="${vars.reset_link}" style="display: inline-block; background: #4338ca; color: #ffffff; text-decoration: none; padding: 12px 28px; border-radius: 8px; font-weight: 700; font-size: 15px; box-shadow: 0 4px 6px -1px rgba(67, 56, 202, 0.3);">
                  🔑 Click to Create / Reset Password
                </a>
              </div>
              <div style="background: #ffffff; border: 1px dashed #cbd5e1; border-radius: 6px; padding: 12px; text-align: center; margin-top: 16px;">
                <span style="font-size: 12px; color: #64748b;">Alternative 6-Digit Security Code:</span>
                <div style="font-size: 22px; font-weight: 800; letter-spacing: 4px; color: #312e81; margin-top: 4px;">${otpCode}</div>
              </div>
            `
                  : `
              <div style="text-align: center; margin: 24px 0;">
                <span style="display: inline-block; font-size: 30px; font-weight: 800; letter-spacing: 6px; color: #312e81; background: #e0e7ff; padding: 12px 28px; border-radius: 8px; border: 2px dashed #4338ca;">
                  ${otpCode}
                </span>
              </div>
            `
            }
            <p style="font-size: 12px; color: #94a3b8; text-align: center; margin: 18px 0 0 0;">
              ${
                templateKey === 'welcome_tenant'
                  ? 'Thank you for choosing SPC Workspace by SuPuja Creations.'
                  : '⏳ Valid for security purposes. If you did not request this, please contact your CRM administrator immediately.'
              }
            </p>
          </div>
          <p style="font-size: 11px; color: #94a3b8; text-align: center; margin-top: 22px;">
            Official Administrative Dispatch &bull; SPC Workplace Security
          </p>
        </div>
      `,
    };

    const info = await transporter.sendMail(mailOptions);
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.error('sendAdminAccountEmailOtp Error:', err);
    return { success: false, error: err.message };
  }
}
