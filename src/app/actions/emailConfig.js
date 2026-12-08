'use server';

import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import fs from 'fs/promises';
import path from 'path';
import nodemailer from 'nodemailer';
import { getTenantSmtpLimitsMap } from '@/app/actions/saasSubscription';
import { compileEmailTemplateHtml, resolvePublicTrackingOrigin } from '@/utils/emailTemplateCompiler';
import { PREBUILT_EMAIL_TEMPLATES } from '@/config/crmPreBuiltTemplates';
import { logAuditAction } from '@/app/actions/audit';
import {
  requireAuthenticatedOrTrustedJob,
  requireAdminUser,
  assertSameTenantOrMaster,
} from '@/lib/serverAuthGuard';

function scopeEmailTarget(actor, companyOrTenantId = '') {
  if (!actor || actor.trustedJob || actor.isMaster) return companyOrTenantId;
  const req = String(companyOrTenantId || '').trim();
  if (req) {
    assertSameTenantOrMaster(actor, req, req);
    return req;
  }
  return actor.tenantId || actor.company || '';
}

const CONFIG_FILE_PATH = path.join(process.cwd(), 'src', 'config', 'email_campaign_settings.json');

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

// Default Configuration for Email Campaign / Messaging Gateway
const DEFAULT_CONFIG = {
  smtp: {
    enabled: true,
    provider: 'Custom SMTP',
    host: '',
    port: 587,
    secure: false,
    username: '',
    password: '',
    from_name: 'SuPuja Creations Team',
    from_email: '',
    reply_to: '',
    signature: 'Best regards,\nSuPuja Creations Team'
  },
  smtp_accounts: [
    {
      id: 'smtp_primary',
      account_name: 'Primary Company Mail',
      is_default: true,
      enabled: true,
      provider: 'Custom SMTP',
      host: '',
      port: 587,
      secure: false,
      username: '',
      password: '',
      from_name: 'SuPuja Creations Team',
      from_email: '',
      reply_to: '',
      signature: 'Best regards,\nSuPuja Creations Team',
      branch: 'All Branches'
    }
  ],
  templates: PREBUILT_EMAIL_TEMPLATES,
  automations: [
    {
      id: 'auto_welcome_01',
      name: 'Auto-Welcome on Lead Creation',
      pipeline: 'sales',
      stage_id: '01 - New Stage',
      stage_label: '01 - New Stage',
      template_id: 'tpl_lead_welcome',
      is_active: true,
      delay_minutes: 0,
      created_at: new Date().toISOString()
    },
    {
      id: 'auto_recruiter_interview',
      name: 'Auto Interview Invite on S03',
      pipeline: 'recruiter',
      stage_id: 'S03',
      stage_label: 'S03 - Interview Executed',
      template_id: 'tpl_recruiter_interview',
      is_active: true,
      delay_minutes: 0,
      created_at: new Date().toISOString()
    }
  ],
  logs: []
};

// Helpers: Resolve Tenant Storage Key & File Path
function getTenantConfigStorageKey(companyOrTenantId = '') {
  const norm = String(companyOrTenantId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  if (!norm || norm === 'default' || norm === 'supuja_creations' || norm === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4') {
    return 'messaging_email_config';
  }
  return `messaging_email_config_${norm}`;
}

function getTenantConfigFilePath(companyOrTenantId = '') {
  const norm = String(companyOrTenantId || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  if (!norm || norm === 'default' || norm === 'supuja_creations' || norm === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4') {
    return CONFIG_FILE_PATH;
  }
  return path.join(process.cwd(), 'src', 'config', `email_campaign_settings_${norm}.json`);
}

// Helper: Ensure config file exists
async function ensureConfigFile(targetPath = CONFIG_FILE_PATH) {
  try {
    const dir = path.dirname(targetPath);
    await fs.mkdir(dir, { recursive: true });
    try {
      await fs.access(targetPath);
    } catch {
      await fs.writeFile(targetPath, JSON.stringify({ ...DEFAULT_CONFIG, templates: PREBUILT_EMAIL_TEMPLATES }, null, 2), 'utf8');
    }
  } catch (e) {
    console.error('ensureConfigFile error:', e);
  }
}

// Helper: Guarantee all 20+ rich Drag & Drop templates exist and upgrade legacy plain ones
function ensureRichTemplates(rawTemplates = [], companyOrTenantId = '') {
  let list = Array.isArray(rawTemplates) ? [...rawTemplates] : [];
  const comp = companyOrTenantId || 'New Swan Group';

  // Upgrade or replace any legacy plain templates with rich Drag & Drop blocks
  list = list.map(t => {
    const match = PREBUILT_EMAIL_TEMPLATES.find(p => p.id === t.id || p.template_name === t.template_name);
    if (match) {
      if (!Array.isArray(t.blocks) || t.blocks.length === 0 || t.design_preset === 'plain') {
        return {
          ...match,
          ...t,
          design_preset: 'drag_drop',
          template_type: 'marketing',
          blocks: match.blocks,
          client_name: t.client_name || comp
        };
      }
    }
    return t;
  });

  const existingIds = new Set(list.map(t => t.id));
  const existingNames = new Set(list.map(t => t.template_name));

  for (const pre of PREBUILT_EMAIL_TEMPLATES) {
    if (!existingIds.has(pre.id) && !existingNames.has(pre.template_name)) {
      list.push({
        ...pre,
        client_name: comp,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      });
      existingIds.add(pre.id);
    }
  }

  return list;
}

// Helper: Normalize multiple SMTP accounts with backward compatibility
function normalizeSmtpAccounts(rawObj = {}) {
  const legacySmtp = rawObj.smtp || DEFAULT_CONFIG.smtp;
  let accounts = Array.isArray(rawObj.smtp_accounts) && rawObj.smtp_accounts.length > 0
    ? [...rawObj.smtp_accounts]
    : [];

  if (accounts.length === 0) {
    accounts = [
      {
        id: 'smtp_primary',
        account_name: legacySmtp.provider ? `${legacySmtp.provider} (Primary)` : 'Primary Company Mail',
        is_default: true,
        enabled: legacySmtp.enabled ?? true,
        provider: legacySmtp.provider || 'Custom SMTP',
        host: legacySmtp.host || '',
        port: Number(legacySmtp.port) || 587,
        secure: legacySmtp.secure || false,
        username: legacySmtp.username || '',
        password: legacySmtp.password || '',
        from_name: legacySmtp.from_name || 'SuPuja Creations Team',
        from_email: legacySmtp.from_email || '',
        reply_to: legacySmtp.reply_to || '',
        signature: legacySmtp.signature || '',
        branch: 'All Branches'
      }
    ];
  }

  // Ensure exactly one is default
  const defaultIdx = accounts.findIndex(a => a.is_default);
  if (defaultIdx === -1 && accounts.length > 0) {
    accounts[0].is_default = true;
  }

  const defaultAccount = accounts.find(a => a.is_default) || accounts[0];
  const primarySmtp = {
    ...legacySmtp,
    ...defaultAccount
  };

  return { accounts, defaultAccount, primarySmtp };
}

// Helper: Check Tenant SMTP Account Quota from SaaS Settings
export async function getTenantSmtpQuota(companyOrTenantId = '', isMasterAdmin = false) {
  const actor = await requireAuthenticatedOrTrustedJob();
  companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
  if (isMasterAdmin && (actor.isMaster || actor.trustedJob)) {
    return { limit: 999, is_unlimited: true };
  }
  try {
    const limitsRes = await getTenantSmtpLimitsMap();
    const limitsMap = limitsRes?.limits || {};
    const normalizedKey = String(companyOrTenantId || '').trim();

    // Check direct match in limits map
    if (normalizedKey && limitsMap[normalizedKey] !== undefined) {
      return { limit: Math.max(1, Number(limitsMap[normalizedKey])), is_unlimited: false };
    }

    // Try finding tenant in tenants table by id, code, or name
    if (normalizedKey) {
      const supabase = getAdminClient();
      const { data: tenants } = await supabase
        .from('tenants')
        .select('id, name, tenant_code');

      const found = (tenants || []).find(t => 
        t.id === normalizedKey ||
        (t.tenant_code && t.tenant_code.toLowerCase() === normalizedKey.toLowerCase()) ||
        (t.name && t.name.toLowerCase() === normalizedKey.toLowerCase())
      );

      if (found) {
        // Master/HQ tenant is unlimited
        const isMasterHq = found.name === 'SuPuja Creations' || found.tenant_code === 'SUPUJA_CREATIONS' || found.id === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af' || found.id === 'e7d483b2-3fcb-4eb2-9d39-e932b7bb5ff4';
        if (isMasterHq) {
          return { limit: 999, is_unlimited: true };
        }
        const lim = limitsMap[found.id] ?? limitsMap[found.tenant_code] ?? limitsMap[found.name];
        if (lim !== undefined) {
          return { limit: Math.max(1, Number(lim)), is_unlimited: false };
        }
      }
    }

    // Default 1 SMTP account for any standard tenant
    return { limit: 1, is_unlimited: false };
  } catch (err) {
    console.error('getTenantSmtpQuota error:', err);
    return { limit: 1, is_unlimited: false };
  }
}

// Get Email Campaign & SMTP Configuration
export async function getEmailConfig(companyOrTenantId = '', isMasterAdmin = false) {
  try {
    const actor = await requireAuthenticatedOrTrustedJob();
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const effectiveMaster = Boolean(isMasterAdmin && (actor.isMaster || actor.trustedJob));
    const targetFilePath = getTenantConfigFilePath(companyOrTenantId);
    await ensureConfigFile(targetFilePath);
    
    // Fetch quota for tenant
    const quota = await getTenantSmtpQuota(companyOrTenantId, effectiveMaster);
    const storageKey = getTenantConfigStorageKey(companyOrTenantId);

    // First try Supabase system_settings
    const supabase = getAdminClient();
    const { data: dbData, error } = await supabase
      .from('system_settings')
      .select('value')
      .eq('key', storageKey)
      .maybeSingle();

    if (!error && dbData && dbData.value) {
      const { accounts, primarySmtp } = normalizeSmtpAccounts(dbData.value);
      const enrichedTemplates = ensureRichTemplates(dbData.value.templates, companyOrTenantId);
      return {
        success: true,
        data: {
          smtp: primarySmtp,
          smtp_accounts: accounts,
          smtp_limit: quota.limit,
          is_unlimited: quota.is_unlimited,
          templates: enrichedTemplates,
          automations: dbData.value.automations || DEFAULT_CONFIG.automations,
          logs: (dbData.value.logs || []).slice(0, 500)
        }
      };
    }

    // Fallback to JSON file
    try {
      const fileContent = await fs.readFile(targetFilePath, 'utf8');
      const parsed = JSON.parse(fileContent);
      const { accounts, primarySmtp } = normalizeSmtpAccounts(parsed);
      const enrichedTemplates = ensureRichTemplates(parsed.templates, companyOrTenantId);

      // Auto-sync file if missing any prebuilt templates or had plain templates
      if (enrichedTemplates.length !== (parsed.templates || []).length || (parsed.templates || []).some(t => !t.blocks || t.design_preset === 'plain')) {
        parsed.templates = enrichedTemplates;
        fs.writeFile(targetFilePath, JSON.stringify(parsed, null, 2), 'utf8').catch(err => console.error('Auto-sync templates write error:', err));
      }

      // Auto-seed Supabase system_settings if not yet stored in cloud DB (non-blocking)
      supabase.from('system_settings').upsert({
        key: storageKey,
        value: {
          smtp: primarySmtp,
          smtp_accounts: accounts,
          templates: enrichedTemplates,
          automations: parsed.automations || DEFAULT_CONFIG.automations,
          logs: (parsed.logs || []).slice(0, 500),
          updated_at: new Date().toISOString()
        },
        updated_at: new Date().toISOString()
      }, { onConflict: 'key' }).then(() => {}).catch(err => console.warn('Initial system_settings email sync notice:', err.message));

      return {
        success: true,
        data: {
          smtp: primarySmtp,
          smtp_accounts: accounts,
          smtp_limit: quota.limit,
          is_unlimited: quota.is_unlimited,
          templates: enrichedTemplates,
          automations: parsed.automations || DEFAULT_CONFIG.automations,
          logs: (parsed.logs || []).slice(0, 500)
        }
      };
    } catch {
      const { accounts, primarySmtp } = normalizeSmtpAccounts(DEFAULT_CONFIG);
      const enrichedTemplates = ensureRichTemplates(DEFAULT_CONFIG.templates, companyOrTenantId);
      return {
        success: true,
        data: {
          ...DEFAULT_CONFIG,
          smtp: primarySmtp,
          smtp_accounts: accounts,
          smtp_limit: quota.limit,
          is_unlimited: quota.is_unlimited,
          templates: enrichedTemplates
        }
      };
    }
  } catch (error) {
    console.error('getEmailConfig error:', error);
    const { accounts, primarySmtp } = normalizeSmtpAccounts(DEFAULT_CONFIG);
    return { 
      success: true, 
      data: {
        ...DEFAULT_CONFIG,
        smtp: primarySmtp,
        smtp_accounts: accounts,
        smtp_limit: 1,
        is_unlimited: false
      }
    };
  }
}

// Save Full Email Configuration (SMTP, Templates, Automations)
export async function saveEmailConfig(newConfig, companyOrTenantId = '') {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const targetFilePath = getTenantConfigFilePath(companyOrTenantId);
    await ensureConfigFile(targetFilePath);
    const supabase = getAdminClient();
    const storageKey = getTenantConfigStorageKey(companyOrTenantId);

    const { accounts, primarySmtp } = normalizeSmtpAccounts(newConfig);

    const configToSave = {
      smtp: primarySmtp,
      smtp_accounts: accounts,
      templates: newConfig.templates || DEFAULT_CONFIG.templates,
      automations: newConfig.automations || DEFAULT_CONFIG.automations,
      logs: (newConfig.logs || []).slice(0, 500),
      updated_at: new Date().toISOString()
    };

    // Save to local JSON file
    try {
      await fs.writeFile(targetFilePath, JSON.stringify(configToSave, null, 2), 'utf8');
    } catch (fsErr) {
      console.warn('saveEmailConfig local file write error:', fsErr.message);
    }

    // Save to Supabase system_settings
    try {
      await supabase
        .from('system_settings')
        .upsert({
          key: storageKey,
          value: configToSave,
          updated_at: new Date().toISOString()
        }, { onConflict: 'key' });
    } catch (dbErr) {
      console.warn('Could not sync email config to supabase system_settings:', dbErr.message);
    }

    try {
      await logAuditAction(
        'Update Email Config',
        `Saved email/SMTP configuration (${companyOrTenantId || 'workspace'} — ${accounts.length} SMTP, ${(configToSave.templates || []).length} templates)`
      );
    } catch (_) {}

    return { success: true, message: 'Email configuration saved successfully!' };
  } catch (error) {
    console.error('saveEmailConfig error:', error);
    return { success: false, error: error.message };
  }
}

// Save or Update an SMTP Server Account with Addon Quota Enforcement
export async function saveSmtpAccount(account, companyOrTenantId = '', isMasterAdmin = false) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const res = await getEmailConfig(companyOrTenantId, isMasterAdmin && actor.isMaster);
    const currentConfig = res.data;
    let accounts = currentConfig.smtp_accounts || [];

    const existingIndex = accounts.findIndex(a => a.id === account.id);
    const isNew = existingIndex < 0;
    const isDefault = account.is_default || accounts.length === 0;

    // Quota Enforcement: block adding new account if quota is reached
    const quota = await getTenantSmtpQuota(companyOrTenantId, isMasterAdmin);
    if (isNew && !quota.is_unlimited && accounts.length >= quota.limit) {
      return {
        success: false,
        error: `SMTP server limit reached! This tenant allows up to ${quota.limit} SMTP server account(s). Please purchase an SMTP Server Addon or increase quota in SaaS Studio.`
      };
    }

    if (isDefault) {
      accounts = accounts.map(a => ({ ...a, is_default: false }));
    }

    if (!isNew) {
      accounts[existingIndex] = {
        ...accounts[existingIndex],
        ...account,
        is_default: isDefault,
        updated_at: new Date().toISOString()
      };
    } else {
      accounts.push({
        ...account,
        id: account.id || `smtp_${Date.now()}`,
        is_default: isDefault,
        created_at: new Date().toISOString()
      });
    }

    if (!accounts.some(a => a.is_default) && accounts.length > 0) {
      accounts[0].is_default = true;
    }

    currentConfig.smtp_accounts = accounts;
    return await saveEmailConfig(currentConfig, companyOrTenantId);
  } catch (error) {
    console.error('saveSmtpAccount error:', error);
    return { success: false, error: error.message };
  }
}

// Delete an SMTP Server Account
export async function deleteSmtpAccount(accountId, companyOrTenantId = '') {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const res = await getEmailConfig(companyOrTenantId);
    const currentConfig = res.data;
    let accounts = currentConfig.smtp_accounts || [];

    if (accounts.length <= 1) {
      return { success: false, error: 'Cannot delete the only configured SMTP server. Add another server first.' };
    }

    const wasDefault = accounts.find(a => a.id === accountId)?.is_default;
    accounts = accounts.filter(a => a.id !== accountId);

    if (wasDefault && accounts.length > 0) {
      accounts[0].is_default = true;
    }

    currentConfig.smtp_accounts = accounts;
    return await saveEmailConfig(currentConfig, companyOrTenantId);
  } catch (error) {
    console.error('deleteSmtpAccount error:', error);
    return { success: false, error: error.message };
  }
}

// Set Default Primary SMTP Server
export async function setDefaultSmtpAccount(accountId, companyOrTenantId = '') {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const res = await getEmailConfig(companyOrTenantId);
    const currentConfig = res.data;
    let accounts = currentConfig.smtp_accounts || [];

    accounts = accounts.map(a => ({
      ...a,
      is_default: a.id === accountId
    }));

    currentConfig.smtp_accounts = accounts;
    return await saveEmailConfig(currentConfig, companyOrTenantId);
  } catch (error) {
    console.error('setDefaultSmtpAccount error:', error);
    return { success: false, error: error.message };
  }
}

// Save or Update an Email Template (Tenant Isolated)
export async function saveEmailTemplate(template, companyOrTenantId = '') {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const res = await getEmailConfig(companyOrTenantId);
    const currentConfig = res.data;
    const templates = currentConfig.templates || [];

    const existingIndex = templates.findIndex(t => t.id === template.id);
    if (existingIndex >= 0) {
      templates[existingIndex] = { ...template, updated_at: new Date().toISOString() };
    } else {
      templates.unshift({
        ...template,
        id: template.id || `tpl_${Date.now()}`,
        created_at: new Date().toISOString()
      });
    }

    currentConfig.templates = templates;
    return await saveEmailConfig(currentConfig, companyOrTenantId);
  } catch (error) {
    console.error('saveEmailTemplate error:', error);
    return { success: false, error: error.message };
  }
}

// Delete an Email Template (Tenant Isolated)
export async function deleteEmailTemplate(templateId, companyOrTenantId = '') {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const res = await getEmailConfig(companyOrTenantId);
    const currentConfig = res.data;
    currentConfig.templates = (currentConfig.templates || []).filter(t => t.id !== templateId);
    return await saveEmailConfig(currentConfig, companyOrTenantId);
  } catch (error) {
    console.error('deleteEmailTemplate error:', error);
    return { success: false, error: error.message };
  }
}

// Bulk Delete Email Templates (Tenant Isolated)
export async function deleteBulkEmailTemplates(templateIds = [], companyOrTenantId = '') {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    if (!Array.isArray(templateIds) || templateIds.length === 0) {
      return { success: true, count: 0 };
    }
    const idSet = new Set(templateIds);
    const res = await getEmailConfig(companyOrTenantId);
    const currentConfig = res.data;
    const initialLen = (currentConfig.templates || []).length;
    currentConfig.templates = (currentConfig.templates || []).filter(t => !idSet.has(t.id));
    const deletedCount = initialLen - currentConfig.templates.length;
    const saveRes = await saveEmailConfig(currentConfig, companyOrTenantId);
    if (!saveRes.success) return saveRes;
    return { success: true, count: deletedCount };
  } catch (error) {
    console.error('deleteBulkEmailTemplates error:', error);
    return { success: false, error: error.message };
  }
}

// Duplicate / Copy an Email Template
export async function duplicateEmailTemplate(templateId, companyOrTenantId = '') {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const res = await getEmailConfig(companyOrTenantId);
    const currentConfig = res.data;
    const templates = currentConfig.templates || [];
    const source = templates.find(t => t.id === templateId);
    if (!source) {
      return { success: false, error: 'Source template not found.' };
    }

    const cloned = {
      ...source,
      id: `tpl_dup_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      template_name: `${source.template_name} (Copy)`,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };

    if (Array.isArray(source.blocks)) {
      cloned.blocks = source.blocks.map(b => ({
        ...b,
        id: `blk_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
      }));
    }

    templates.unshift(cloned);
    currentConfig.templates = templates;
    const saveRes = await saveEmailConfig(currentConfig, companyOrTenantId);
    if (saveRes.success) {
      return { success: true, template: cloned, count: templates.length };
    }
    return saveRes;
  } catch (error) {
    console.error('duplicateEmailTemplate error:', error);
    return { success: false, error: error.message };
  }
}

// Seed / Merge Pre-Built Templates (20 Rich Visual Drag & Drop Designs)
export async function seedPreBuiltTemplates(companyOrTenantId = '', replaceExisting = true) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const res = await getEmailConfig(companyOrTenantId);
    const currentConfig = res.data;
    const existingTemplates = currentConfig.templates || [];

    let addedCount = 0;
    let updatedCount = 0;
    const updatedTemplates = [...existingTemplates];

    for (const pre of PREBUILT_EMAIL_TEMPLATES) {
      const idx = updatedTemplates.findIndex(t => t.id === pre.id || t.template_name === pre.template_name);
      if (idx >= 0) {
        if (replaceExisting || !Array.isArray(updatedTemplates[idx].blocks) || updatedTemplates[idx].blocks.length === 0) {
          updatedTemplates[idx] = {
            ...pre,
            client_name: companyOrTenantId || updatedTemplates[idx].client_name || 'New Swan Group',
            created_at: updatedTemplates[idx].created_at || new Date().toISOString(),
            updated_at: new Date().toISOString()
          };
          updatedCount++;
        }
      } else {
        updatedTemplates.push({
          ...pre,
          client_name: companyOrTenantId || 'New Swan Group',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        });
        addedCount++;
      }
    }

    currentConfig.templates = updatedTemplates;
    const saveRes = await saveEmailConfig(currentConfig, companyOrTenantId);
    if (saveRes.success) {
      return { success: true, count: addedCount, updated: updatedCount, total: updatedTemplates.length };
    }
    return saveRes;
  } catch (error) {
    console.error('seedPreBuiltTemplates error:', error);
    return { success: false, error: error.message };
  }
}

// Save or Update an Email Automation Rule
export async function saveEmailAutomation(automation, companyOrTenantId = '') {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const res = await getEmailConfig(companyOrTenantId);
    const currentConfig = res.data;
    const automations = currentConfig.automations || [];

    const existingIndex = automations.findIndex(a => a.id === automation.id);
    if (existingIndex >= 0) {
      automations[existingIndex] = { ...automation, updated_at: new Date().toISOString() };
    } else {
      automations.unshift({
        ...automation,
        id: automation.id || `auto_${Date.now()}`,
        created_at: new Date().toISOString()
      });
    }

    currentConfig.automations = automations;
    return await saveEmailConfig(currentConfig, companyOrTenantId);
  } catch (error) {
    console.error('saveEmailAutomation error:', error);
    return { success: false, error: error.message };
  }
}

// Delete an Email Automation Rule
export async function deleteEmailAutomation(automationId, companyOrTenantId = '') {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    const res = await getEmailConfig(companyOrTenantId);
    const currentConfig = res.data;
    currentConfig.automations = (currentConfig.automations || []).filter(a => a.id !== automationId);
    return await saveEmailConfig(currentConfig, companyOrTenantId);
  } catch (error) {
    console.error('deleteEmailAutomation error:', error);
    return { success: false, error: error.message };
  }
}

// =========================================================================
// STAGE & RECIPIENT EMAIL RESOLUTION HELPERS
// =========================================================================
function parseEmailAutomationStageServer(rawStageName) {
  const raw = String(rawStageName || '').trim();
  const match = raw.match(/^\[([A-Z_]+)(?:\|([a-z0-9_]+))?\]\s*(.*)$/i);
  if (match) {
    return {
      hasPrefix: true,
      moduleId: String(match[1] || 'leads').toLowerCase(),
      recipientId: match[2] ? String(match[2]).toLowerCase() : null,
      stageLabel: String(match[3] || '').trim(),
    };
  }
  return {
    hasPrefix: false,
    moduleId: 'leads',
    recipientId: null,
    stageLabel: raw,
  };
}

function isValidEmailAddress(val) {
  const s = String(val || '').trim();
  return Boolean(s && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));
}

function resolveLeadEmailsByPriority(lead, recipientId = null) {
  const unique = arr => Array.from(new Set((arr || []).map(v => String(v || '').trim()).filter(isValidEmailAddress)));
  const bizEmails = unique([lead.business_email_1, lead.business_email_2, lead.business_alt_email_1, lead.business_alt_email_2]);
  const cp1Emails = unique([lead.email, lead.cp1_email_2]);
  const cp2Emails = unique([lead.cp2_email_1, lead.cp2_email_2]);
  const cp3Emails = unique([lead.cp3_email_1, lead.cp3_email_2]);
  const allEmails = unique([...bizEmails, ...cp1Emails, ...cp2Emails, ...cp3Emails]);

  if (!recipientId || recipientId === 'lead_all' || recipientId === 'lead_all_emails') return allEmails;
  if (recipientId === 'lead_business' || recipientId === 'lead_business_email') {
    return bizEmails.length > 0 ? bizEmails : cp1Emails;
  }
  if (recipientId === 'lead_cp1' || recipientId === 'lead_cp1_email') {
    return cp1Emails.length > 0 ? cp1Emails : bizEmails;
  }
  if (recipientId === 'lead_cp2' || recipientId === 'lead_cp2_email') {
    return cp2Emails;
  }
  if (recipientId === 'lead_cp3' || recipientId === 'lead_cp3_email') {
    return cp3Emails;
  }
  return allEmails.slice(0, 1).length > 0 ? [allEmails[0]] : [];
}

function matchStageNameFlexible(ruleStageRaw, targetStageRaw) {
  const parsed = parseEmailAutomationStageServer(ruleStageRaw);
  const ruleStage = parsed.stageLabel.trim().toLowerCase();
  const targetStage = String(targetStageRaw || '').trim().toLowerCase();
  if (!ruleStage || !targetStage) return false;
  if (ruleStage === targetStage) return true;
  if (targetStage.includes(ruleStage)) return true;
  if (targetStage.length >= 3 && (ruleStage.startsWith(targetStage + ' ') || ruleStage.startsWith(targetStage + '-'))) return true;
  if (ruleStage.includes('>') && targetStage.includes('>')) {
    const ruleTail = ruleStage.split('>').pop().trim();
    const targetTail = targetStage.split('>').pop().trim();
    if (ruleTail && ruleTail === targetTail) return true;
  }
  return false;
}

// Helper: Resolve working SMTP config from workspace or fallback HQ config
async function resolveSmtpForWorkspace({ customSmtp = null, smtpAccountId = null, companyOrTenantId = '' }) {
  const cfgRes = await getEmailConfig(companyOrTenantId);
  const currentConfig = cfgRes.data || {};
  let smtp = customSmtp;

  if (!smtp && smtpAccountId && Array.isArray(currentConfig.smtp_accounts)) {
    smtp = currentConfig.smtp_accounts.find(a => a.id === smtpAccountId);
  }
  if (!smtp || !smtp.host || !smtp.username || !smtp.password) {
    smtp = currentConfig.smtp;
  }

  // Fallback to default/HQ config SMTP if tenant has not configured its own SMTP yet
  if ((!smtp || !smtp.host || !smtp.username || !smtp.password) && companyOrTenantId) {
    const hqRes = await getEmailConfig('');
    const hqConfig = hqRes.data || {};
    if (smtpAccountId && Array.isArray(hqConfig.smtp_accounts)) {
      smtp = hqConfig.smtp_accounts.find(a => a.id === smtpAccountId);
    }
    if (!smtp || !smtp.host || !smtp.username || !smtp.password) {
      smtp = hqConfig.smtp;
    }
  }

  return { smtp, currentConfig };
}

// Trigger Stage Automation for Email on Lead Stage Change
export async function triggerEmailAutomationForStage(leadId, newStage) {
  try {
    await requireAuthenticatedOrTrustedJob();
    if (!leadId || !newStage) return { success: false, message: 'Missing leadId or newStage' };
    const supabase = getAdminClient();
    const { data: lead, error: leadErr } = await supabase.from('leads').select('*').eq('id', leadId).maybeSingle();
    if (leadErr || !lead) return { success: false, error: 'Lead not found' };

    const companyKey = lead.our_company || lead.company || lead.tenant_id || '';
    const cfgRes = await getEmailConfig(companyKey);
    let config = cfgRes?.data;
    let automations = Array.isArray(config?.automations) ? config.automations : [];

    // Also inspect HQ/default config rules if workspace config has no matching rule
    const findLeadRule = (list) => list.find(auto => {
      if (auto.is_active === false) return false;
      if (auto.frequency && auto.frequency !== 'Once') return false;
      const parsed = parseEmailAutomationStageServer(auto.stage_name || auto.stage_id || auto.stage || '');
      if (parsed.moduleId !== 'leads' && auto.pipeline && auto.pipeline !== 'sales') return false;

      const ruleCompany = (auto.company || 'All').trim().toLowerCase();
      if (ruleCompany !== 'all' && ruleCompany !== 'all companies') {
        const leadCompany = (lead.our_company || lead.company || '').trim().toLowerCase();
        if (leadCompany && !leadCompany.includes(ruleCompany) && !ruleCompany.includes(leadCompany)) {
          return false;
        }
      }
      return matchStageNameFlexible(auto.stage_name || auto.stage_id || auto.stage || '', newStage);
    });

    let matchingRule = findLeadRule(automations);
    let ruleOwnerKey = companyKey;

    if (!matchingRule && companyKey) {
      const hqRes = await getEmailConfig('');
      const hqAutos = Array.isArray(hqRes?.data?.automations) ? hqRes.data.automations : [];
      const hqMatch = findLeadRule(hqAutos);
      if (hqMatch) {
        matchingRule = hqMatch;
        ruleOwnerKey = '';
      }
    }

    if (!matchingRule || !matchingRule.template_id) {
      return { success: true, message: 'No matching email automation rule for this stage and company.' };
    }

    const parsedRule = parseEmailAutomationStageServer(matchingRule.stage_name || matchingRule.stage_id || '');
    const targetEmails = resolveLeadEmailsByPriority(lead, parsedRule.hasPrefix ? parsedRule.recipientId : null);
    if (targetEmails.length === 0) {
      return { success: true, message: 'No valid email address on lead to trigger automation.' };
    }

    const leadData = {
      name: lead.cp1_name || lead.name || lead.company || 'Valued Partner',
      company: lead.company || lead.our_company || 'Partner',
      phone: lead.business_contact_1 || lead.phone || lead.cp1_mobile_1 || '',
      email: targetEmails[0],
      lead_ref_id: lead.lead_ref_id || '',
      requirement: lead.requirement || '',
      rep_name: lead.assigned_to || lead.our_company || 'Sales Team',
    };

    let lastRes = { success: true };
    for (const emailAddr of targetEmails) {
      lastRes = await dispatchEmailTemplateDirect({
        recipientEmail: emailAddr,
        smtpAccountId: matchingRule.smtp_account_id || null,
        templateId: matchingRule.template_id,
        data: { ...leadData, email: emailAddr },
        companyOrTenantId: ruleOwnerKey,
        logMeta: {
          module_id: 'leads',
          entity_id: lead.id,
          recipient_name: leadData.name,
          company: lead.our_company || leadData.company,
          trigger_type: 'stage_automation',
          stage_name: parsedRule.stageLabel
        }
      });
    }

    return lastRes;
  } catch (err) {
    console.error('triggerEmailAutomationForStage error:', err);
    return { success: false, error: err.message };
  }
}

// Unified Trigger for Multi-Module Email Automations (Orders, Complaints, Party, HR, etc.)
export async function triggerEmailAutomationForModule({
  moduleId,
  stageName,
  company = 'All',
  entityId = null,
  recipientEmails = [],
  entityData = {},
  recipientName = 'Partner'
}) {
  try {
    const actor = await requireAuthenticatedOrTrustedJob();
    if (!actor.trustedJob && !actor.isMaster) {
      company = actor.company || company;
    }
    const mod = String(moduleId || '').trim().toLowerCase();
    const targetStage = String(stageName || '').trim();
    if (!mod || !targetStage) return { success: false, message: 'Missing moduleId or stageName' };

    if (mod === 'leads' && entityId) {
      return await triggerEmailAutomationForStage(entityId, targetStage);
    }

    const cfgRes = await getEmailConfig(company && company !== 'All' ? company : '');
    let automations = Array.isArray(cfgRes?.data?.automations) ? cfgRes.data.automations : [];
    let ruleOwnerKey = company && company !== 'All' ? company : '';

    const findModRule = (list) => list.find(auto => {
      if (auto.is_active === false) return false;
      if (auto.frequency && auto.frequency !== 'Once') return false;
      const parsed = parseEmailAutomationStageServer(auto.stage_name || auto.stage_id || auto.stage || '');
      if (parsed.moduleId !== mod) return false;
      const ruleCompany = (auto.company || 'All').trim().toLowerCase();
      if (ruleCompany !== 'all' && ruleCompany !== 'all companies' && company && company !== 'All') {
        const compLower = String(company).trim().toLowerCase();
        if (!compLower.includes(ruleCompany) && !ruleCompany.includes(compLower)) return false;
      }
      return matchStageNameFlexible(auto.stage_name || auto.stage_id || '', targetStage);
    });

    let matchingRule = findModRule(automations);
    if (!matchingRule && ruleOwnerKey) {
      const hqRes = await getEmailConfig('');
      matchingRule = findModRule(hqRes?.data?.automations || []);
      if (matchingRule) ruleOwnerKey = '';
    }

    if (!matchingRule || !matchingRule.template_id) {
      return { success: true, message: `No matching email automation rule for ${mod} (${targetStage}).` };
    }

    const validEmails = Array.from(new Set((recipientEmails || []).map(e => String(e || '').trim()).filter(isValidEmailAddress)));
    if (validEmails.length === 0) {
      return { success: true, message: 'No valid recipient email address provided.' };
    }

    let sent = 0;
    let lastError = null;
    for (const emailAddr of validEmails) {
      const res = await dispatchEmailTemplateDirect({
        recipientEmail: emailAddr,
        smtpAccountId: matchingRule.smtp_account_id || null,
        templateId: matchingRule.template_id,
        data: { name: recipientName, company: company || 'New Swan Group', email: emailAddr, ...entityData },
        companyOrTenantId: ruleOwnerKey,
        logMeta: {
          module_id: mod,
          entity_id: entityId || '',
          recipient_name: recipientName,
          company: company || 'All',
          trigger_type: 'stage_automation',
          stage_name: targetStage
        }
      });
      if (res.success) sent++;
      else lastError = res.error;
    }

    if (sent === 0 && lastError) return { success: false, error: lastError };
    return { success: true, sentCount: sent };
  } catch (err) {
    console.error('triggerEmailAutomationForModule error:', err);
    return { success: false, error: err.message };
  }
}

// =========================================================================
// REALTIME TRACKING RECORDING HELPERS (SUPABASE + LOCAL JSON SYNC)
// =========================================================================
async function updateTrackingInSupabaseAndJson(trackingId, mutateFn) {
  let updated = false;

  // 1. Update in Supabase system_settings (serverless-safe persistent storage)
  try {
    const supabase = getAdminClient();
    const { data: settingsRows } = await supabase
      .from('system_settings')
      .select('key, value')
      .ilike('key', 'messaging_email_config%');

    for (const row of settingsRows || []) {
      const val = row.value || {};
      if (!Array.isArray(val.logs)) continue;
      const logEntry = val.logs.find(l => l.tracking_id === trackingId || l.id === trackingId);
      if (logEntry) {
        mutateFn(logEntry);
        await supabase
          .from('system_settings')
          .update({ value: val, updated_at: new Date().toISOString() })
          .eq('key', row.key);
        updated = true;
        break;
      }
    }
  } catch (dbErr) {
    console.warn('Supabase tracking update warning:', dbErr.message);
  }

  // 2. Sync local JSON fallback files (best effort, never blocks Vercel read-only FS)
  const filesToSearch = [CONFIG_FILE_PATH];
  try {
    const configDir = path.dirname(CONFIG_FILE_PATH);
    const allFiles = await fs.readdir(configDir);
    allFiles.forEach(f => {
      if (f.startsWith('email_campaign_settings') && f.endsWith('.json')) {
        const fullPath = path.join(configDir, f);
        if (!filesToSearch.includes(fullPath)) filesToSearch.push(fullPath);
      }
    });
  } catch {}

  for (const filePath of filesToSearch) {
    try {
      const content = await fs.readFile(/*turbopackIgnore: true*/ filePath, 'utf-8');
      const json = JSON.parse(content || '{}');
      if (Array.isArray(json.logs)) {
        const logEntry = json.logs.find(l => l.tracking_id === trackingId || l.id === trackingId);
        if (logEntry) {
          mutateFn(logEntry);
          await fs.writeFile(/*turbopackIgnore: true*/ filePath, JSON.stringify(json, null, 2), 'utf-8');
          updated = true;
          break;
        }
      }
    } catch {}
  }

  return updated;
}

export async function recordEmailOpen(trackingId, meta = {}) {
  try {
    if (!trackingId) return { success: false };
    const nowIST = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date());

    const updated = await updateTrackingInSupabaseAndJson(trackingId, (logEntry) => {
      logEntry.opened = true;
      logEntry.open_count = (logEntry.open_count || 0) + 1;
      logEntry.opened_at = nowIST;
      if (meta.userAgent) logEntry.last_user_agent = meta.userAgent;
      if (meta.ip) logEntry.last_ip = meta.ip;
    });

    return { success: updated };
  } catch (err) {
    console.error('recordEmailOpen error:', err);
    return { success: false, error: err.message };
  }
}

export async function recordEmailClick(trackingId, destinationUrl, meta = {}) {
  try {
    if (!trackingId) return { success: false };
    const nowIST = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date());

    const updated = await updateTrackingInSupabaseAndJson(trackingId, (logEntry) => {
      logEntry.clicked = true;
      logEntry.click_count = (logEntry.click_count || 0) + 1;
      logEntry.clicked_at = nowIST;
      logEntry.last_clicked_url = destinationUrl;
      if (meta.userAgent) logEntry.last_user_agent = meta.userAgent;
      if (meta.ip) logEntry.last_ip = meta.ip;
    });

    return { success: updated };
  } catch (err) {
    console.error('recordEmailClick error:', err);
    return { success: false, error: err.message };
  }
}

// =========================================================================
// UNIFIED REAL-DATA EMAIL DISPATCH ENGINE (TEST, AUTOMATION & CAMPAIGN)
// =========================================================================
export async function dispatchEmailTemplateDirect({
  recipientEmail,
  customSmtp = null,
  smtpAccountId = null,
  template = null,
  templateId = null,
  templateOverrides = null,
  data = null,
  companyOrTenantId = '',
  logMeta = {}
}) {
  try {
    const actor = await requireAuthenticatedOrTrustedJob();
    companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
    if (!recipientEmail || !String(recipientEmail).includes('@')) {
      return { success: false, error: 'Please provide a valid recipient email address.' };
    }

    const { smtp, currentConfig } = await resolveSmtpForWorkspace({ customSmtp, smtpAccountId, companyOrTenantId });

    if (!smtp || !smtp.host || !smtp.username || !smtp.password) {
      return { success: false, error: 'SMTP Host, Username, and Password are required to send emails.' };
    }

    const cleanUser = (smtp.username || '').trim();
    const cleanPass = (smtp.password || '').replace(/\s+/g, '');
    const isGmail = (smtp.host || '').includes('gmail.com');
    const port = Number(smtp.port) || 587;
    const isSecure = port === 465 || smtp.secure === true;

    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port,
      secure: isSecure,
      auth: {
        user: cleanUser,
        pass: cleanPass,
      },
      tls: {
        rejectUnauthorized: false
      },
      ...(isGmail && { service: 'gmail' })
    });

    const senderEmail = smtp.from_email || smtp.username;
    const senderName = smtp.from_name || `${companyOrTenantId || 'SuPuja Creations'} Messaging`;
    const companyDisplayName = logMeta?.company || companyOrTenantId || 'SuPuja Creations';

    let targetTemplate = template || templateOverrides || null;
    if (!targetTemplate && templateId && Array.isArray(currentConfig.templates)) {
      targetTemplate = currentConfig.templates.find(t => t.id === templateId);
    }
    if (!targetTemplate && templateId) {
      const pre = PREBUILT_EMAIL_TEMPLATES.find(t => t.id === templateId);
      if (pre) targetTemplate = pre;
    }

    const trackingId = `trk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();
    const nowIST = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date());

    const mergedData = {
      name: data?.name || 'Valued Partner',
      company: data?.company || companyDisplayName,
      phone: data?.phone || '',
      email: recipientEmail,
      lead_ref_id: data?.lead_ref_id || '',
      requirement: data?.requirement || '',
      rep_name: data?.rep_name || senderName,
      candidate_name: data?.candidate_name || data?.name || 'Candidate',
      job_title: data?.job_title || 'Open Position',
      ...(data || {})
    };

    let compiledEmail;
    const trackingOrigin = resolvePublicTrackingOrigin();
    if (targetTemplate) {
      compiledEmail = compileEmailTemplateHtml({
        template: targetTemplate,
        data: mergedData,
        trackingId,
        baseUrl: trackingOrigin,
        companyName: mergedData.company || companyDisplayName,
        senderName,
        signature: smtp.signature || targetTemplate.signature || ''
      });
    } else {
      compiledEmail = {
        subject: `✅ SMTP Verification Test - ${companyDisplayName}`,
        text: `Hello,\n\nThis is a test email sent from ${companyDisplayName} Email Configuration Gateway.\n\nSender: ${senderEmail}\nHost: ${smtp.host}:${port}\nDispatched At (IST): ${nowIST}\n\nYour SMTP gateway is functioning properly!`,
        html: `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 540px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background: #ffffff;">
          <div style="background: linear-gradient(135deg, #4338ca 0%, #3b82f6 100%); padding: 1.5rem; text-align: center; color: white;">
            <h2 style="margin: 0; font-size: 1.35rem; font-weight: 700;">${companyDisplayName}</h2>
            <p style="margin: 0.25rem 0 0 0; opacity: 0.9; font-size: 0.85rem;">Email Gateway Live Verification</p>
          </div>
          <div style="padding: 1.75rem;">
            <div style="background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; padding: 0.85rem 1rem; border-radius: 8px; font-weight: 600; margin-bottom: 1.25rem; display: flex; align-items: center; gap: 0.5rem;">
              <span>✅ SMTP Gateway connection verified successfully!</span>
            </div>
            <p style="color: #334155; line-height: 1.6; font-size: 0.92rem; margin: 0 0 1rem 0;">
              Your CRM email messaging gateway is properly authenticated and ready to dispatch lead, partner, and team emails.
            </p>
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 1rem; font-size: 0.82rem; color: #475569;">
              <div style="margin-bottom: 0.35rem;"><strong>From:</strong> ${senderName} &lt;${senderEmail}&gt;</div>
              <div style="margin-bottom: 0.35rem;"><strong>SMTP Host:</strong> ${smtp.host}:${port}</div>
              <div style="margin-bottom: 0.35rem;"><strong>Authentication:</strong> ${cleanUser}</div>
              <div><strong>Dispatched At (IST):</strong> ${nowIST}</div>
            </div>
          </div>
          <div style="background: #f8fafc; padding: 0.85rem; text-align: center; font-size: 0.75rem; color: #94a3b8; border-top: 1px solid #e2e8f0;">
            ${companyDisplayName} CRM • Messaging Hub
          </div>
        </div>
        `
      };
    }

    const info = await transporter.sendMail({
      from: `"${senderName}" <${senderEmail}>`,
      to: recipientEmail,
      replyTo: smtp.reply_to || senderEmail,
      subject: compiledEmail.subject,
      text: compiledEmail.text,
      html: compiledEmail.html
    });

    try {
      const freshRes = await getEmailConfig(companyOrTenantId);
      const latestConfig = freshRes?.data || currentConfig;
      const logs = Array.isArray(latestConfig.logs) ? [...latestConfig.logs] : [];
      logs.unshift({
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tracking_id: trackingId,
        recipient: recipientEmail,
        recipient_name: mergedData.name,
        company: logMeta?.company || mergedData.company || '',
        module_id: logMeta?.module_id || 'manual',
        campaign_name: logMeta?.campaign_name || '',
        stage_name: logMeta?.stage_name || '',
        trigger_type: logMeta?.trigger_type || 'manual',
        subject: compiledEmail.subject,
        template_id: targetTemplate?.id || templateId || null,
        template_name: targetTemplate ? targetTemplate.template_name : 'Direct / Verification Test',
        template_type: targetTemplate ? (targetTemplate.template_type || 'plain') : 'plain',
        message_id: info.messageId,
        status: 'Sent',
        opened: false,
        open_count: 0,
        opened_at: null,
        clicked: false,
        click_count: 0,
        clicked_at: null,
        sent_at: nowIso,
        timestamp: nowIST
      });
      latestConfig.logs = logs.slice(0, 500);
      await saveEmailConfig(latestConfig, companyOrTenantId);
    } catch (logErr) {
      console.warn('Failed to append log:', logErr);
    }

    return {
      success: true,
      trackingId,
      messageId: info.messageId,
      message: `Email sent successfully to ${recipientEmail}! (Message ID: ${info.messageId})`
    };
  } catch (error) {
    console.error('dispatchEmailTemplateDirect error:', error);
    return {
      success: false,
      error: error.message || 'Failed to dispatch email. Please check your SMTP host, port, and credentials.'
    };
  }
}

// =========================================================================
// SEND REAL-TIME LIVE TEST EMAIL (WITH TEMPLATE PREVIEW & TRACKING)
// =========================================================================
export async function sendTestEmail(
  recipientEmail,
  customSmtp = null,
  smtpAccountId = null,
  templateId = null,
  templateOverrides = null,
  companyOrTenantId = ''
) {
  const actor = await requireAdminUser({ allowModuleKeys: ['email_config', 'settings'], requireWrite: true });
  companyOrTenantId = scopeEmailTarget(actor, companyOrTenantId);
  return await dispatchEmailTemplateDirect({
    recipientEmail,
    customSmtp,
    smtpAccountId,
    templateId,
    templateOverrides,
    data: {
      name: 'Valued Client',
      company: companyOrTenantId || 'SuPuja Creations',
      phone: '+91 98765 43210',
      lead_ref_id: 'LEAD-9042',
      rep_name: `${companyOrTenantId || 'SuPuja Creations'} Team`,
      candidate_name: 'Rohit Sharma',
      job_title: 'Senior Executive'
    },
    companyOrTenantId,
    logMeta: {
      module_id: 'test',
      trigger_type: 'live_test',
      recipient_name: 'Test Recipient',
      company: companyOrTenantId || 'SuPuja Creations'
    }
  });
}
