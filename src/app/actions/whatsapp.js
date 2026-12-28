'use server';

import { createClient } from '@/utils/supabase/server';
import { createClient as createAdminClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { getSubItemPermissions } from '@/utils/permissionUtils';
import globalCatalogData from '@/config/whatsappBspCatalog.json';
import {
  ApiTxtError, apiTxtPayload, canCheckWallet, checkApiTxt, credentialId, getApiTxtWallet, isApiTxt,
  publicGateway, resolveApiTxtScope, sealApiTxt, sendApiTxt, whatsappDirectory,
} from '@/lib/whatsappApiTxt';
import {
  requireAuthenticatedOrTrustedJob,
  requireAdminOrTrustedJob,
} from '@/lib/serverAuthGuard';

const WA_ADMIN_MODULES = ['whatsapp_official', 'whatsapp_unofficial'];
const apiTxtAdmin = () => requireAdminOrTrustedJob({ allowModuleKeys: ['whatsapp_official'], requireWrite: true });

async function readWorkspaceDirectory(actor) {
  const [tenants, branches] = await Promise.all([
    actor.adminClient.from('tenants').select('id,tenant_code,name,status'),
    actor.adminClient.from('tenant_branches').select('*')
  ]);
  if (tenants.error || branches.error || !tenants.data || !branches.data) {
    throw new ApiTxtError('Could not load the workspace directory. Refresh and try again.');
  }
  return whatsappDirectory(tenants.data, branches.data, actor);
}

// Select one authorized office. Legacy allocation keys can be company names or short plant codes.
function credentialWorkspace(directory, value, allocations, expectedTenant) {
  const label = String(value || '').trim();
  const resolve = key => directory.byCode(key) || directory.owner({ company: key }) ||
    (key.includes('_') ? directory.owner({ company: key.replaceAll('_', ' ') }) : null);
  const office = resolve(label);
  if (!office || (!office.branch && !directory.unrestricted) ||
      (expectedTenant !== undefined && (office.tenant !== expectedTenant || office.code !== label))) {
    throw new ApiTxtError('Select a valid headquarters and office for this workspace.');
  }
  const matches = Object.hasOwn(allocations, office.code) ? [office.code] :
    Object.keys(allocations).filter(k => resolve(k)?.code === office.code);
  if (matches.length > 1) throw new ApiTxtError('Multiple allocations match this office. Check the assignment first.');
  const key = matches[0] || office.code;
  const global = !office.branch && key.toUpperCase() === 'NEW_SWAN_GROUP';
  return { office, key, global };
}

async function workspaceWriter(tab, editing) {
  const actor = await requireAuthenticatedOrTrustedJob();
  if (actor.isMaster) return actor;
  const permissions = getSubItemPermissions(actor.roleRow?.module_access || {}, actor.role, 'whatsapp_official', tab);
  if (!permissions.view || !permissions[editing ? 'edit' : 'add']) {
    throw new ApiTxtError('Your WhatsApp Official permissions do not allow this change.');
  }
  return actor;
}

function workspaceFailure(error) {
  return { success: false, error: error instanceof ApiTxtError ? error.message : 'Unable to verify access or save the workspace data.' };
}

function apiTxtFailure(error) {
  return { success: false, error: error instanceof ApiTxtError ? error.message : 'Unable to verify API TXT settings or permissions.' };
}

function apiTxtAllocation(config, target, scope) {
  const allocations = config.client_allocations || {};
  const match = Object.keys(allocations).find(k => k.toUpperCase() === String(target).trim().toUpperCase());
  const tenant = scope.code?.includes('-') ? scope.code.split('-')[0] : '';
  return allocations[scope.code] || allocations[match] || (tenant ? allocations[tenant] : null);
}

function checkApiTxtGateway(config, target, scope, provider) {
  const gateway = config.custom_bsps?.find(b => b.id === provider);
  const allowed = apiTxtAllocation(config, target, scope)?.allowed_bsps;
  const available = allowed?.length ? allowed : config.enabled_providers;
  if (!isApiTxt(gateway) || !available?.includes(provider)) {
    throw new ApiTxtError('Assign API TXT to the selected workspace and save the configuration first.');
  }
}

// Settings and allocation views must never serialize the private credential store.
function publicSettings(config) {
  const { apitxt_v1: _private, ...safe } = config;
  if (Array.isArray(config.custom_bsps)) safe.custom_bsps = config.custom_bsps.map(publicGateway);
  return safe;
}

const getAdminSupabase = () => {
  return createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
};

// ==========================================
// TIER 1: GLOBAL BSP CATALOG & DEFINITION
// ==========================================
export async function getGlobalBspCatalog() {
  await requireAuthenticatedOrTrustedJob();
  return { success: true, catalog: globalCatalogData };
}

// ==========================================
// TIER 2: CLIENT / WORKSPACE ALLOCATIONS
// ==========================================
export async function getClientBspAllocations({ since = null } = {}) {
  await requireAdminOrTrustedJob({ allowModuleKeys: WA_ADMIN_MODULES });
  const supabase = await createClient();
  const { data } = await supabase.from('whatsapp_settings').select('api_key, updated_at').limit(1).single();
  const updatedAt = data?.updated_at || null;
  if (since && updatedAt && updatedAt === since) {
    return { success: true, unchanged: true, updatedAt };
  }
  let clientAllocations = {};
  if (data?.api_key && typeof data.api_key === 'string' && data.api_key.trim().startsWith('{')) {
    try {
      const parsed = JSON.parse(data.api_key);
      clientAllocations = parsed.client_allocations || {};
    } catch (_) {}
  }
  
  // Fetch all active tenants/companies from Supabase using Admin client to bypass RLS
  let tenants = [];
  try {
    const admin = getAdminSupabase();
    const { data: tList } = await admin.from('tenants').select('id, name, tenant_code').order('created_at', { ascending: true });
    tenants = tList || [];
  } catch (_) {
    try {
      const { data: tList } = await supabase.from('tenants').select('id, name, tenant_code');
      tenants = tList || [];
    } catch (_e) {}
  }

  return { success: true, allocations: clientAllocations, tenants, updatedAt };
}

export async function saveClientBspAllocations(allocations) {
  await requireAdminOrTrustedJob({ allowModuleKeys: WA_ADMIN_MODULES });
  const supabase = await createClient();
  const { data: existing } = await supabase.from('whatsapp_settings').select('*').limit(1).single();
  if (!existing) return { success: false, error: 'WhatsApp settings record not initialized' };

  let currentConfig = {};
  if (existing.api_key && typeof existing.api_key === 'string' && existing.api_key.trim().startsWith('{')) {
    try { currentConfig = JSON.parse(existing.api_key); } catch (_) {}
  }
  currentConfig.client_allocations = allocations || {};

  const jsonStr = JSON.stringify(currentConfig);
  const { error } = await supabase.from('whatsapp_settings').update({
    api_key: jsonStr,
    updated_at: new Date().toISOString()
  }).eq('id', existing.id);

  if (error) return { success: false, error: error.message };
  revalidatePath('/');
  return { success: true, allocations };
}

// ==========================================
// TIER 3: CLIENT / GLOBAL SETTINGS
// ==========================================
export async function getWhatsappSettings(clientCompany = '') {
  const actor = await requireAdminOrTrustedJob({ allowModuleKeys: WA_ADMIN_MODULES });
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('whatsapp_settings')
    .select('*')
    .limit(1)
    .single();

  if (error && error.code !== 'PGRST116') {
    console.error('Error fetching whatsapp settings:', error);
    return { success: false, error: error.message };
  }

  if (!data) return { success: true, data: null };

  let parsedConfig = null;
  if (data.api_key && typeof data.api_key === 'string' && data.api_key.trim().startsWith('{')) {
    try {
      parsedConfig = JSON.parse(data.api_key);
    } catch (_e) {}
  }

  const customBsps = Array.isArray(parsedConfig?.custom_bsps) ? parsedConfig.custom_bsps.map(publicGateway) : [];
  const clientAllocations = parsedConfig?.client_allocations || {};
  let workspace;
  try {
    const directory = await readWorkspaceDirectory(actor);
    const home = clientCompany || directory.owner({ tenant_id: actor.tenantId })?.code;
    workspace = credentialWorkspace(directory, home, clientAllocations);
  } catch (error) { return workspaceFailure(error); }
  const apiTxtProjects = {};
  let apiTxtScope = null;
  if (customBsps.some(isApiTxt)) {
    try {
      apiTxtScope = await resolveApiTxtScope(actor, workspace.office.code);
      if (apiTxtScope.code !== workspace.office.code || apiTxtScope.tenantId !== workspace.office.tenantId) {
        throw new ApiTxtError('Workspace changed. Select the office again.');
      }
      for (const bsp of customBsps.filter(isApiTxt)) {
        const stored = parsedConfig.apitxt_v1?.[credentialId(apiTxtScope, bsp.id)];
        if (stored?.sealed) apiTxtProjects[bsp.id] = stored.project;
      }
    } catch (error) { return workspaceFailure(error); }
  }
  const bspCredentials = parsedConfig?.bsp_credentials || {};

  // Normalize multi-provider structure while guaranteeing 100% backward compatibility
  let defaultEnabled = ['aisensy'];
  if (data.api_key_nstlp) defaultEnabled.push('nextel');
  if (parsedConfig?.enabled_providers && Array.isArray(parsedConfig.enabled_providers) && parsedConfig.enabled_providers.length > 0) {
    defaultEnabled = parsedConfig.enabled_providers;
  }

  let isClientScoped = false;
  let assignedBsps = [];
  let clientSpecificCreds = {};

  const isNewSwan = workspace.global;
  const alloc = clientAllocations[workspace.key];
  const parentAlloc = workspace.office.branch && !alloc ? clientAllocations[workspace.office.tenant] : null;
  const effectiveAlloc = alloc || parentAlloc;
  if (effectiveAlloc) {
    if (Array.isArray(effectiveAlloc.allowed_bsps) && effectiveAlloc.allowed_bsps.length > 0) {
      isClientScoped = true;
      assignedBsps = effectiveAlloc.allowed_bsps;
      defaultEnabled = assignedBsps;
    }
    clientSpecificCreds = alloc?.credentials || {};
  }

  const normalized = {
    ...data,
    ...(parsedConfig && (parsedConfig.apitxt_v1 || customBsps.some(isApiTxt)) ? { api_key: '' } : {}),
    workspace_code: workspace.office.code,
    workspace_tenant: workspace.office.tenant,
    global_routing: workspace.global,
    apitxt_projects: apiTxtProjects,
    apitxt_scope: apiTxtScope?.code || '',
    is_client_scoped: !isNewSwan || isClientScoped,
    assigned_bsps: assignedBsps.length > 0 ? assignedBsps : (isNewSwan ? defaultEnabled : ['aisensy', 'meta']),
    client_allocations: clientAllocations,
    bsp_credentials: isNewSwan ? {
      ...bspCredentials,
      ...(clientSpecificCreds?.bsp_credentials || {})
    } : (clientSpecificCreds?.bsp_credentials || {}),
    enabled_providers: isNewSwan ? defaultEnabled : (assignedBsps.length > 0 ? assignedBsps : ['aisensy', 'meta']),
    default_provider: clientSpecificCreds?.default_bsp || (isNewSwan ? (parsedConfig?.default_provider || parsedConfig?.provider || (data.api_key_nstlp ? 'nextel' : 'aisensy')) : (assignedBsps[0] || 'aisensy')),
    provider: clientSpecificCreds?.default_bsp || (isNewSwan ? (parsedConfig?.default_provider || parsedConfig?.provider || (data.api_key_nstlp ? 'nextel' : 'aisensy')) : (assignedBsps[0] || 'aisensy')),
    account_limit: parsedConfig?.account_limit || Math.max(1, defaultEnabled.length),
    custom_bsps: customBsps,
    meta: {
      phone_number_id: clientSpecificCreds?.meta?.phone_number_id || (isNewSwan ? parsedConfig?.meta?.phone_number_id || '' : ''),
      waba_id: clientSpecificCreds?.meta?.waba_id || (isNewSwan ? parsedConfig?.meta?.waba_id || '' : ''),
      access_token: clientSpecificCreds?.meta?.access_token || (isNewSwan ? parsedConfig?.meta?.access_token || '' : ''),
      api_version: clientSpecificCreds?.meta?.api_version || (isNewSwan ? parsedConfig?.meta?.api_version || 'v21.0' : 'v21.0')
    },
    aisensy: {
      api_key: clientSpecificCreds?.aisensy?.api_key || (isNewSwan ? (parsedConfig?.aisensy?.api_key || data.api_key_nsmlr || (typeof data.api_key === 'string' && !data.api_key.trim().startsWith('{') ? data.api_key : '')) : ''),
      user_name: clientSpecificCreds?.aisensy?.user_name || (isNewSwan ? (parsedConfig?.aisensy?.user_name || 'New Swan Group') : (clientCompany || ''))
    },
    interakt: {
      api_key: clientSpecificCreds?.interakt?.api_key || (isNewSwan ? parsedConfig?.interakt?.api_key || '' : '')
    },
    wati: {
      endpoint_url: clientSpecificCreds?.wati?.endpoint_url || (isNewSwan ? parsedConfig?.wati?.endpoint_url || '' : ''),
      access_token: clientSpecificCreds?.wati?.access_token || (isNewSwan ? parsedConfig?.wati?.access_token || '' : '')
    },
    nextel: {
      endpoint_url: clientSpecificCreds?.nextel?.endpoint_url || (isNewSwan ? parsedConfig?.nextel?.endpoint_url || data.api_key_nstlp || '' : '')
    }
  };

  if (normalized.assigned_bsps.includes(effectiveAlloc?.default_bsp)) {
    normalized.default_provider = normalized.provider = effectiveAlloc.default_bsp;
  }
  // A different tenant must never populate its form from the legacy root columns.
  if (!isNewSwan) {
    normalized.api_key = normalized.api_key_nsmlr = normalized.api_key_nstlp = '';
  }
  return { success: true, data: normalized };
}

export async function saveWhatsappSettings(payload, fallbackNstlp) {
  let writer;
  try {
    writer = await requireAdminOrTrustedJob({ allowModuleKeys: WA_ADMIN_MODULES, requireWrite: true });
  } catch (error) { return workspaceFailure(error); }
  const supabase = await createClient();
  
  // Check if setting exists first
  const { data: existing, error: readError } = await supabase.from('whatsapp_settings').select('*').limit(1).single();
  if (readError && readError.code !== 'PGRST116') return workspaceFailure(readError);
  let existingParsed = null;
  if (existing?.api_key && typeof existing.api_key === 'string' && existing.api_key.trim().startsWith('{')) {
    try { existingParsed = JSON.parse(existing.api_key); } catch (error) { return workspaceFailure(error); }
  }

  let configToSave = null;
  let credentialTarget;
  let nsmlrKey = '';
  let nstlpKey = '';

  if (typeof payload === 'object' && payload !== null) {
    const enabledList = Array.isArray(payload.enabled_providers) && payload.enabled_providers.length > 0
      ? payload.enabled_providers
      : [payload.default_provider || payload.provider || 'aisensy'];

    const primaryDefault = payload.default_provider || payload.provider || enabledList[0] || 'aisensy';

    const clientAllocs = { ...existingParsed?.client_allocations };
    const targetClient = payload.target_client || payload.client_code;
    try {
      credentialTarget = credentialWorkspace(await readWorkspaceDirectory(writer), targetClient, clientAllocs, payload.workspace_tenant);
    } catch (error) { return workspaceFailure(error); }
    const tKey = credentialTarget.key;
    const existingAlloc = clientAllocs[tKey] || {};
    clientAllocs[tKey] = {
      ...existingAlloc,
      default_bsp: payload.default_provider || existingAlloc.default_bsp || 'aisensy',
      credentials: {
        ...existingAlloc.credentials,
        meta: payload.meta || {},
        aisensy: payload.aisensy || {},
        interakt: payload.interakt || {},
        wati: payload.wati || {},
        nextel: payload.nextel || {},
        ...(payload.bsp_credentials || {}),
        bsp_credentials: payload.bsp_credentials || {}
      }
    };

    if (credentialTarget.global) {
      configToSave = {
        enabled_providers: enabledList,
        default_provider: primaryDefault,
        provider: primaryDefault,
        account_limit: Number(payload.account_limit || enabledList.length || 1),
        custom_bsps: Array.isArray(payload.custom_bsps) ? payload.custom_bsps : (existingParsed?.custom_bsps || []),
        client_allocations: clientAllocs,
        bsp_credentials: payload.bsp_credentials || {},
        meta: payload.meta || {},
        aisensy: payload.aisensy || {},
        interakt: payload.interakt || {},
        wati: payload.wati || {},
        nextel: payload.nextel || {}
      };
      nsmlrKey = payload.aisensy?.api_key || payload.api_key_nsmlr || '';
      nstlpKey = payload.nextel?.endpoint_url || payload.api_key_nstlp || '';
    } else {
      // Preserving root New Swan settings while updating client allocation
      configToSave = {
        enabled_providers: existingParsed?.enabled_providers || ['aisensy', 'nextel'],
        default_provider: existingParsed?.default_provider || 'aisensy',
        provider: existingParsed?.provider || 'aisensy',
        account_limit: existingParsed?.account_limit || 2,
        custom_bsps: Array.isArray(payload.custom_bsps) ? payload.custom_bsps : (existingParsed?.custom_bsps || []),
        client_allocations: clientAllocs,
        bsp_credentials: existingParsed?.bsp_credentials || {},
        meta: existingParsed?.meta || {},
        aisensy: existingParsed?.aisensy || {},
        interakt: existingParsed?.interakt || {},
        wati: existingParsed?.wati || {},
        nextel: existingParsed?.nextel || {}
      };
      nsmlrKey = existing?.api_key_nsmlr || '';
      nstlpKey = existing?.api_key_nstlp || '';
    }
  } else {
    // Legacy invocation: saveWhatsappSettings(nsmlrKey, nstlpKey)
    nsmlrKey = payload || '';
    nstlpKey = fallbackNstlp || '';
    const initialEnabled = ['aisensy'];
    if (nstlpKey) initialEnabled.push('nextel');
    configToSave = {
      enabled_providers: initialEnabled,
      default_provider: nstlpKey ? 'nextel' : 'aisensy',
      provider: nstlpKey ? 'nextel' : 'aisensy',
      account_limit: initialEnabled.length,
      aisensy: { api_key: nsmlrKey, user_name: 'New Swan Group' },
      nextel: { endpoint_url: nstlpKey },
      client_allocations: existingParsed?.client_allocations || {}
    };
  }

  if (existingParsed?.apitxt_v1) configToSave.apitxt_v1 = existingParsed.apitxt_v1;
  if (configToSave.custom_bsps?.some(isApiTxt)) {
    configToSave.custom_bsps = configToSave.custom_bsps.map(publicGateway);
    if (Object.keys(payload.apitxt_inputs || {}).length) {
      try {
        const actor = await apiTxtAdmin();
        if (!credentialTarget) throw new ApiTxtError('Select a workspace for API TXT.');
        const scope = await resolveApiTxtScope(actor, credentialTarget.office.code);
        if (scope.tenantId !== credentialTarget.office.tenantId || scope.code !== credentialTarget.office.code) {
          throw new ApiTxtError('Workspace changed. Select the office again.');
        }
        configToSave.apitxt_v1 = { ...existingParsed?.apitxt_v1 };
        for (const [provider, input] of Object.entries(payload.apitxt_inputs)) {
          checkApiTxtGateway(configToSave, credentialTarget.key, scope, provider);
          const id = credentialId(scope, provider);
          configToSave.apitxt_v1[id] = { ...sealApiTxt(id, input), workspace: scope.code, name: scope.name };
          const allocation = configToSave.client_allocations?.[scope.code];
          if (allocation?.allowed_bsps?.includes(provider) && payload.default_provider === provider) {
            allocation.default_bsp = provider;
          }
        }
      } catch (error) { return apiTxtFailure(error); }
    }
  }
  const jsonString = JSON.stringify(configToSave);
  
  let result;
  if (existing) {
    result = await supabase.from('whatsapp_settings').update({ 
      api_key: jsonString,
      api_key_nsmlr: nsmlrKey, 
      api_key_nstlp: nstlpKey, 
      updated_at: new Date().toISOString() 
    }).eq('id', existing.id);
  } else {
    result = await supabase.from('whatsapp_settings').insert([{ 
      api_key: jsonString,
      api_key_nsmlr: nsmlrKey,
      api_key_nstlp: nstlpKey,
      updated_at: new Date().toISOString()
    }]);
  }

  if (result.error) return { success: false, error: result.error.message };
  revalidatePath('/');
  return { success: true, data: publicSettings(configToSave) };
}

// ==========================================
// TEST CONNECTION DISPATCHER
// ==========================================
async function testingContext(workspace, provider) {
  const actor = await apiTxtAdmin();
  const engine = await import('@/lib/whatsappBspEngine');
  const hooks = await import('@/lib/whatsappWebhookEngine');
  if (!workspace?.code || !provider) throw new ApiTxtError('Select a workspace and gateway.');
  const [directory, result] = await Promise.all([
    readWorkspaceDirectory(actor), (await createClient()).from('whatsapp_settings').select('api_key').limit(1).single()
  ]);
  if (result.error || !result.data) throw new ApiTxtError('Save the gateway settings first.');
  const stored = JSON.parse(result.data.api_key || '{}');
  const { office, key } = credentialWorkspace(directory, workspace.code, stored.client_allocations || {}, workspace.tenant);
  const definition = publicGateway(stored.custom_bsps?.find(b => b.id === provider) || globalCatalogData.find(b => b.id === provider));
  const features = engine.gatewayFeatures(provider, definition);
  let scope, config, account;
  if (features.apiTxt) {
    scope = await resolveApiTxtScope(actor, office.code);
    if (scope.tenantId !== office.tenantId || scope.code !== office.code) throw new ApiTxtError('Workspace changed.');
    checkApiTxtGateway(stored, key, scope, provider);
    account = checkApiTxt(stored, provider, scope);
  } else {
    const saved = await getWhatsappSettings(office.code);
    config = saved.data;
    if (!saved.success || config.workspace_code !== office.code || config.workspace_tenant !== office.tenant ||
        !config.assigned_bsps.includes(provider)) throw new ApiTxtError('Assign the gateway to this office first.');
    account = features.meta ? config.meta.phone_number_id : '';
  }
  const binding = { tenant_id: office.tenantId, workspace: office.code, provider, adapter: features.webhook };
  return { db: actor.adminClient, engine, hooks, stored, config, features, directory, office, scope, definition, binding, account };
}

async function savedHook(db, binding) {
  const result = await db.from('wa_official_hooks').select('id,account,enabled,adapter')
    .match({ tenant_id: binding.tenant_id, workspace: binding.workspace, provider: binding.provider }).maybeSingle();
  if (result.error) throw new ApiTxtError('Webhook storage unavailable. Check the WhatsApp Official migration.');
  return result.data;
}

export async function configureWhatsappWebhook({ workspace, provider, action, secret, verifyToken, account }) {
  try {
    const ctx = await testingContext(workspace, provider);
    const { db, hooks, binding, features } = ctx;
    const current = await savedHook(db, binding);
    if (action === 'inspect') {
      const matches = current && current.adapter === binding.adapter && (!ctx.account || current.account === ctx.account);
      return { success: true, enabled: !!(matches && current.enabled), id: matches ? current.id : '',
        account: ctx.account || (matches ? current.account : '') };
    }
    if (action === 'disable') {
      if (!current || (await db.from('wa_official_hooks').update({ enabled: false }).eq('id', current.id)).error) {
        throw new ApiTxtError('Could not disable the webhook.');
      }
      return { success: true, enabled: false };
    }
    if (action !== 'save') throw new ApiTxtError('Unknown webhook action.');
    binding.account = binding.adapter === 'signed-json' ? String(account || '').trim() : ctx.account;
    if (!/^[\w.-]{1,128}$/.test(binding.account || '') || (features.meta && !/^\d+$/.test(binding.account))) {
      throw new ApiTxtError('Check the saved sender account or project.');
    }
    let sealed;
    try { sealed = hooks.protectHook(binding, secret?.trim(), verifyToken?.trim()); }
    catch { throw new ApiTxtError('Check server encryption and enter at least 16 characters per required secret.'); }
    const result = await db.from('wa_official_hooks').upsert({ ...binding, sealed, enabled:true },
      { onConflict:'tenant_id,workspace,provider' }).select('id').single();
    if (result.error) throw new ApiTxtError(result.error.code === '23505' ?
      'This sender is already linked to another workspace.' : 'Could not save webhook settings.');
    return { success: true, enabled: true, id: result.data.id, account: binding.account };
  } catch (err) { return workspaceFailure(err); }
}

function validateGateway(ctx, provider) {
  if (ctx.features.apiTxt) return;
  const { config, definition, engine } = ctx;
  const c = config[provider] || config.bsp_credentials?.[provider] || {};
  if (ctx.features.meta) {
    if (!/^\d+$/.test(c.phone_number_id || '') || !c.access_token || !/^v\d+\.\d+$/.test(c.api_version)) {
      throw new ApiTxtError('Check Meta phone ID, Graph version and access token.');
    }
  } else if (['interakt','aisensy'].includes(provider)) {
    if (!c.api_key) throw new ApiTxtError('Save a provider API key first.');
  } else if (provider === 'twilio') {
    if (!/^AC[\da-f]{32}$/i.test(c.account_sid || '') || !c.api_key || !/^\+?[1-9]\d{9,14}$/.test(c.from_number || '')) {
      throw new ApiTxtError('Save the Twilio SID, token and sender first.');
    }
  } else if (provider === 'gupshup') {
    if (!c.api_key || !c.app_name || !c.source_number) throw new ApiTxtError('Set Gupshup app, sender and key first.');
  } else if (['wati','nextel'].includes(provider)) {
    if (!c.endpoint_url || (provider === 'wati' && !c.access_token)) throw new ApiTxtError('Check endpoint and credentials.');
  } else {
    const url = c.endpoint_url || definition?.default_endpoint || definition?.endpoint_url;
    if (!definition || !/^https:\/\//i.test(url || '') || (definition.method && definition.method !== 'POST')) {
      throw new ApiTxtError('A compatible HTTPS POST gateway is required.');
    }
    if (definition.auth_type !== 'None' && !(c.api_key || c.access_token || c.auth_token)) {
      throw new ApiTxtError('Save dedicated credentials for this gateway.');
    }
    if (url.includes('{{')) throw new ApiTxtError('Replace the placeholders in the saved gateway endpoint first.');
    try { engine.gatewayRequest(definition, c, { PHONE:'', NAME:'', TEMPLATE_NAME:'', MESSAGE:'', IMAGE_URL:'',
      ...Object.fromEntries(Array.from({ length:100 }, (_,i) => ['PARAM_' + (i+1),''])) }); }
    catch (err) { throw new ApiTxtError(err.message.startsWith('Missing gateway field ') ? err.message : 'Check the saved JSON and authentication mapping.'); }
  }
}

async function checkGateway(ctx) {
  if (ctx.features.apiTxt) {
    if (!ctx.directory.assignedOffice(ctx.office)) throw new ApiTxtError('Choose an assigned office for the account check.');
    // The account endpoint verifies the key only. Never return its balance from setup.
    await getApiTxtWallet(ctx.stored, ctx.binding.provider, ctx.scope);
    return { success:true, message:'API TXT verified the saved account key. WhatsApp sender and delivery remain unverified. No message sent.' };
  }
  if (!ctx.features.meta) return { success:true, message:'Saved configuration checked locally. Provider access and delivery remain unverified. No message sent.' };
  const meta = ctx.config.meta;
  const response = await fetch('https://graph.facebook.com/' + meta.api_version + '/' + meta.phone_number_id + '?fields=id', {
    headers: { Authorization: 'Bearer ' + meta.access_token }, redirect:'error', cache:'no-store', signal: AbortSignal.timeout(10000)
  });
  if (!response.ok || (await response.json()).id !== meta.phone_number_id) throw new ApiTxtError('Meta could not verify this sender.');
  return { success:true, message:'Meta verified the saved sender. No message sent.' };
}

export async function testWhatsappProviderConnection({ provider, config, testPhone, apiTxt, workspace, mode, confirmed, input }) {
  try {
    if (!workspace && !apiTxt && provider === 'aisensy' && !mode) {
      await requireAdminOrTrustedJob({ allowModuleKeys: WA_ADMIN_MODULES });
      return config?.aisensy?.api_key ? { success: true, message: 'AiSensy key present. No message sent.' } :
        { success: false, error: 'AiSensy API Key is required.' };
    }
    const ctx = await testingContext(workspace || { code: apiTxt?.target }, provider);
    const { engine, hooks, db, directory, office, features, binding, scope, stored } = ctx;
    const kind = mode || (apiTxt ? 'template' : 'check');
    if (!features.modes.includes(kind)) throw new ApiTxtError('This test is unavailable on the selected gateway.');
    validateGateway(ctx, provider);
    if (kind === 'check') return await checkGateway(ctx);
    if ((confirmed ?? apiTxt?.confirmed) !== true) throw new ApiTxtError('Confirm a real test message first.');
    let phone, message, template, hook;
    try { phone = engine.recipientNumber(testPhone); } catch (err) { throw new ApiTxtError(err.message); }
    if (kind === 'template') {
      if (!apiTxt?.templateId || apiTxt.target !== office.code || !Array.isArray(apiTxt.values)) throw new ApiTxtError('Choose a saved template.');
      const saved = await db.from('whatsapp_templates').select('*').eq('id', apiTxt.templateId).single();
      template = saved.data;
      if (!directory.accepts(template, office, provider) || (template.campaign_name || template.template_name) !== apiTxt.name) {
        throw new ApiTxtError('Select a saved template for this gateway and workspace.');
      }
      if (features.apiTxt) apiTxtPayload(template, phone, apiTxt.values, apiTxt.language);
      else if (apiTxt.values.length !== new Set(Array.from(String(template.message_body || '').matchAll(/\{\{\s*(\d+)\s*\}\}/g), m => m[1])).size || apiTxt.values.some(v => !String(v || '').trim())) {
        throw new ApiTxtError('Enter each template variable.');
      }
    } else {
      try { message = engine.freeMessage({ ...input, type: kind }); } catch (err) { throw new ApiTxtError(err.message); }
      hook = await savedHook(db,binding);
      if (!hook?.enabled || hook.account !== ctx.account || hook.adapter !== binding.adapter ||
          !engine.serviceWindow(await hooks.recentInbound(db,hook,phone))) {
        throw new ApiTxtError('Ask the recipient to message this sender first. A signed inbound event within 24 hours is required.');
      }
    }
    if (!ctx.account) hook = await savedHook(db,binding);
    try { await hooks.claimTest(db, office.code, provider, phone, kind); }
    catch (err) { throw new ApiTxtError(err.message?.startsWith('A test was') ? err.message : 'Test protection unavailable. Check the WhatsApp Official migration.'); }
    let receipt;
    try {
      if (features.apiTxt) {
        receipt = await sendApiTxt({ config: stored, provider, scope, template, message, phone,
          language: apiTxt?.language || template?.wa_language, values: apiTxt?.values });
      } else if (message && features.meta) {
        const meta = ctx.config.meta;
        const response = await fetch('https://graph.facebook.com/' + meta.api_version + '/' + meta.phone_number_id + '/messages', {
          method:'POST', headers:{ Authorization:'Bearer ' + meta.access_token, 'Content-Type':'application/json' },
          body:JSON.stringify(engine.metaBody(phone,message)), redirect:'error', cache:'no-store', signal:AbortSignal.timeout(12000)
        });
        if (!response.ok) throw new ApiTxtError('Meta rejected the message. Check the sender report.');
        receipt = engine.gatewayReceipt(await response.json(),provider,phone);
      } else {
        const { meta, aisensy, interakt, wati, nextel, bsp_credentials, custom_bsps } = ctx.config;
        const scoped = { meta, aisensy, interakt, wati, nextel, bsp_credentials, custom_bsps };
        receipt = await dispatchWhatsappTemplateDirect({ phone, template: { ...template, provider, language: apiTxt.language },
          settings: { api_key: JSON.stringify(scoped) }, targetCompany:office.code, templateParams:apiTxt.values });
      }
    } catch (err) {
      const reason = err instanceof ApiTxtError ? err.message : 'Request unconfirmed. Check the provider report before retrying.';
      const code = reason.match(/^(?:WhatsApp|API TXT) (\d+)\b/)?.[1] || '';
      const failed = !!code && code !== '200' && !reason.includes('Check WhatsApp') || reason.startsWith('Meta rejected');
      const tracking = { provider, workspace:office.code, phone, kind, source:'test', reason, failureCode:code,
        ...(failed && { failedAt:new Date().toISOString() }) };
      await engine.writeDeliveryLog(db, { lead_id:null, template_id:template?.id || null, sent_at:new Date().toISOString(),
        status:'[MOD:general|REC:test|CO:' + office.code + '|NAME:Gateway test] ' + (failed ? 'failed for ' : 'unconfirmed for ') + phone }, { tracking });
      return { success:false, error:reason };
    }
    const tracking = { ...receipt.tracking, provider, workspace:office.code, phone, account:ctx.account || hook?.account || '',
      kind, source:'test', requestId:receipt.requestId || '' };
    const logged = await engine.writeDeliveryLog(db, { lead_id:null, template_id:template?.id || null,
      sent_at:new Date().toISOString(), status:'[MOD:general|REC:|CO:' + office.code + '|NAME:Gateway test] sent to ' + phone },
      { tracking }).catch(() => ({ error:true }));
    return { success:!!receipt.requestId, requestId:receipt.requestId,
      message:receipt.message + (logged?.error ? ' CRM logging failed. Check the provider report.' : '') };
  } catch (err) {
    return { success:false, error:err instanceof ApiTxtError ? err.message : 'Request unconfirmed. Check the provider report before retrying.' };
  }
}

// ==========================================
// TEMPLATES
// ==========================================
function maxRecordStamp(rows = []) {
  let latest = '';
  for (const row of rows) {
    const stamp = row?.updated_at || row?.created_at || '';
    if (stamp && (!latest || stamp > latest)) latest = stamp;
  }
  return latest || null;
}

export async function getWhatsappTemplates({ workspaceView = false, after = null } = {}) {
  const actor = await requireAuthenticatedOrTrustedJob();
  const supabase = await createClient();
  let data = null;
  let activeIds = null;
  let isDelta = false;
  if (workspaceView && after) {
    const [deltaRes, idsRes] = await Promise.all([
      supabase.from('whatsapp_templates').select('*').gt('updated_at', after).order('created_at', { ascending: false }),
      supabase.from('whatsapp_templates').select('id')
    ]);
    if (!deltaRes.error && !idsRes.error) {
      data = deltaRes.data || [];
      activeIds = (idsRes.data || []).map(r => r.id);
      isDelta = true;
    }
  }
  if (data === null) {
    const fullRes = await supabase.from('whatsapp_templates').select('*').order('created_at', { ascending: false });
    if (fullRes.error) return { success: false, error: fullRes.error.message };
    data = fullRes.data || [];
  }
  // Preserve the existing lead sender's call and record shape.
  if (!workspaceView) return { success: true, data };
  try {
    const [directory, settings] = await Promise.all([
      readWorkspaceDirectory(actor), actor.adminClient.from('whatsapp_settings').select('api_key').limit(1).single()
    ]);
    const raw = settings.data?.api_key;
    const config = raw?.trim().startsWith('{') ? JSON.parse(raw) : {};
    const rows = data.flatMap(row => {
      const office = directory.owner(row);
      if (!office && !actor.isMaster) return [];
      return [{ ...row, workspaceCode: office?.code || '' }];
    });
    const custom = Array.isArray(config.custom_bsps) ? config.custom_bsps : [];
    const walletGateways = new Set(['twilio', ...custom.filter(isApiTxt).map(b => b.id)]);
    const showWallet = canCheckWallet(actor) && (actor.isMaster ||
      getSubItemPermissions(actor.roleRow?.module_access || {}, actor.role, 'whatsapp_official', 'campaign_costs').view === true);
    const workspaces = directory.options.map(option => {
      const office = directory.byCode(option.code);
      const { providers, preferred } = workspaceGateways(config, office);
      const walletProviders = showWallet && directory.assignedOffice(office) ? providers.filter(id => walletGateways.has(id)) : [];
      return { ...option, providers, preferred, walletProviders };
    });
    const syncedAt = maxRecordStamp(data) || after || null;
    return { success: true, data: rows, workspaces, ...(isDelta ? { delta: true, activeIds } : {}), ...(syncedAt ? { syncedAt } : {}) };
  } catch (error) { return workspaceFailure(error); }
}

function workspaceGateways(config, target) {
  const allocations = config.client_allocations || {};
  const assigned = allocations[target.code] || allocations[target.token] || allocations[target.name] || allocations[target.tenant];
  const list = assigned?.allowed_bsps?.length ? assigned.allowed_bsps : config.enabled_providers;
  const providers = Array.isArray(list) ? list : [];
  const preferred = assigned?.default_bsp || config.default_provider;
  return { providers, preferred: providers.includes(preferred) ? preferred : providers[0] || '' };
}

export async function saveWhatsappTemplate(input) {
  try {
    const actor = await workspaceWriter('templates', !!input.id);
    const directory = await readWorkspaceDirectory(actor);
    const target = directory.byCode(input.workspaceCode);
    if (!target || (!target.branch && !directory.unrestricted)) {
      throw new ApiTxtError('Select an authorized tenant and branch.');
    }
    const provider = String(input.gateway || '').trim();
    const category = String(input.category || '').trim();
    const recipient = String(input.recipient || '').trim();
    if (![provider, category, recipient].every(v => /^[\w.-]+$/.test(v))) {
      throw new ApiTxtError('Select the gateway, purpose and recipient.');
    }
    const db = actor.adminClient;
    const settings = await db.from('whatsapp_settings').select('api_key').limit(1).single();
    const config = JSON.parse(settings.data?.api_key || '{}');
    if (!workspaceGateways(config, target).providers.includes(provider)) throw new ApiTxtError('Choose a gateway assigned to this workspace.');
    const payload = {
      template_name: String(input.template_name || '').trim(),
      campaign_name: String(input.campaign_name || '').trim(),
      message_body: String(input.message_body || '').trim(),
      image_url: String(input.image_url || '').trim(),
      company: target.code + ' [' + provider + '] {category:' + category + ',recipient:' + recipient + '}'
    };
    if (input.language && /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(input.language)) payload.wa_language = input.language;
    if (!payload.template_name || !payload.campaign_name || !payload.message_body) {
      throw new ApiTxtError('Enter the template name, approved campaign name and message body.');
    }
    let previous;
    if (input.id) {
      const result = await db.from('whatsapp_templates').select('*').eq('id', input.id).single();
      previous = result.data;
      const original = directory.owner(previous);
      if (result.error || !original || original.tenantId !== target.tenantId || (!original.branch && !directory.unrestricted)) {
        throw new ApiTxtError('The original template must belong to the selected tenant.');
      }
    }
    // Older installations only have company. Probe the schema without reading a record.
    const table = () => db.from('whatsapp_templates');
    if (previous) {
      if ('tenant_id' in previous) payload.tenant_id = target.tenantId;
      if ('branch_code' in previous) payload.branch_code = target.branch ? target.code : null;
      if ('provider' in previous) payload.provider = provider;
    } else {
      const probe = await table().select('tenant_id').limit(0);
      if (!probe.error) payload.tenant_id = target.tenantId;
      else if (!['42703', 'PGRST204'].includes(probe.error.code)) throw new Error('Template schema unavailable');
    }
    let query;
    if (previous) {
      query = table().update(payload).eq('id', previous.id);
      query = previous.company == null ? query.is('company', null) : query.eq('company', previous.company);
      if (previous.tenant_id) query = query.eq('tenant_id', previous.tenant_id);
    } else {
      query = table().insert([payload]);
    }
    const result = await query.select('id').single();
    if (result.error || !result.data?.id) throw new ApiTxtError('Template was not saved. Check the assignment and reload before retrying.');
    revalidatePath('/whatsapp_official');
    return { success: true };
  } catch (error) { return workspaceFailure(error); }
}

export async function deleteWhatsappTemplate(id) {
  await requireAdminOrTrustedJob({ allowModuleKeys: WA_ADMIN_MODULES });
  const supabase = await createClient();
  const { error } = await supabase.from('whatsapp_templates').delete().eq('id', id);
  if (error) return { success: false, error: error.message };
  revalidatePath('/');
  return { success: true };
}

// ==========================================
// AUTOMATIONS
// ==========================================
export async function getWhatsappAutomations({ after = null } = {}) {
  try {
    const actor = await requireAuthenticatedOrTrustedJob();
    const db = await createClient();
    const directory = await readWorkspaceDirectory(actor);
    let ruleRows = null;
    let activeIds = null;
    let isDelta = false;
    if (after) {
      const [deltaRules, idsRes] = await Promise.all([
        db.from('whatsapp_automations').select('*').gt('updated_at', after).order('created_at', { ascending: false }),
        db.from('whatsapp_automations').select('id')
      ]);
      if (!deltaRules.error && !idsRes.error) {
        ruleRows = deltaRules.data || [];
        activeIds = (idsRes.data || []).map(r => r.id);
        isDelta = true;
      }
    }
    const [rules, templates] = await Promise.all([
      ruleRows === null ? db.from('whatsapp_automations').select('*').order('created_at', { ascending: false }) : Promise.resolve({ data: ruleRows }),
      db.from('whatsapp_templates').select('*')
    ]);
    if (rules.error || templates.error) throw new Error('Rules unavailable');
    const byId = new Map(templates.data.map(t => [t.id, t]));
    const data = rules.data.flatMap(rule => {
      const tpl = byId.get(rule.template_id);
      const office = directory.owner(rule);
      if (!office && !actor.isMaster) return [];
      const linked = directory.accepts(tpl, office);
      return [{ ...rule, workspaceCode: office?.code || '', whatsapp_templates: linked ? {
        template_name: tpl.template_name, campaign_name: tpl.campaign_name, company: tpl.company, message_body: tpl.message_body
      } : null }];
    });
    const syncedAt = maxRecordStamp(rules.data) || after || null;
    return { success: true, data, ...(isDelta ? { delta: true, activeIds } : {}), ...(syncedAt ? { syncedAt } : {}) };
  } catch (error) { return workspaceFailure(error); }
}

export async function saveWhatsappAutomation(input) {
  try {
    const actor = await workspaceWriter('automations', !!input.id);
    const directory = await readWorkspaceDirectory(actor);
    const target = directory.byCode(input.workspaceCode);
    const db = await createClient();
    const template = await db.from('whatsapp_templates').select('*').eq('id', input.template_id).single();
    if (!target?.branch || !directory.accepts(template.data, target)) {
      throw new ApiTxtError('Choose a template for the selected tenant and branch.');
    }
    const table = () => db.from('whatsapp_automations');
    let company = target.token;
    if (input.id) {
      const { data: original } = await table().select('*').eq('id', input.id).single();
      const previous = directory.owner(original);
      if (!previous || previous.tenant !== target.tenant) throw new ApiTxtError('Check the original automation workspace.');
      if (previous.code === target.code) company = original.company;
    }
    // The existing automation runner compares company tokens literally. Never create a global rule.
    if (directory.owner({ company })?.code !== target.code) {
      throw new ApiTxtError('The branch has no unique automation code. Check its assignment.');
    }
    const payload = { stage_name: input.stage_name, template_id: template.data.id,
      frequency: input.frequency || 'Once', company, is_active: input.is_active ?? true };
    const result = input.id ? await table().update(payload).eq('id', input.id) : await table().insert([payload]);
    if (result.error) throw new ApiTxtError('The rule was not saved. Check your automation permissions.');
    return { success: true };
  } catch (error) { return workspaceFailure(error); }
}

export async function deleteWhatsappAutomation(id) {
  await requireAdminOrTrustedJob({ allowModuleKeys: WA_ADMIN_MODULES });
  const supabase = await createClient();
  const { error } = await supabase.from('whatsapp_automations').delete().eq('id', id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function bulkUpdateWhatsappAutomationStatus(ids, isActive) {
  await requireAdminOrTrustedJob({ allowModuleKeys: WA_ADMIN_MODULES });
  if (!Array.isArray(ids) || ids.length === 0) return { success: false, error: 'No automation IDs provided' };
  const supabase = await createClient();
  const { error } = await supabase
    .from('whatsapp_automations')
    .update({ is_active: !!isActive })
    .in('id', ids);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function toggleWhatsappAutomationStatus(id, isActive) {
  await requireAdminOrTrustedJob({ allowModuleKeys: WA_ADMIN_MODULES });
  if (!id) return { success: false, error: 'No automation ID provided' };
  const supabase = await createClient();
  const { error } = await supabase
    .from('whatsapp_automations')
    .update({ is_active: !!isActive })
    .eq('id', id);

  if (error) return { success: false, error: error.message };
  return { success: true };
}

// ==========================================
// INTERNAL STAGE & PARAM HELPERS
// ==========================================
function parseAutomationStageServer(rawStageName) {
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

function getRequiredTemplateParamCount(template) {
  const body = String(template?.message_body || '');
  const matches = Array.from(body.matchAll(/\{\{\s*(\d+)\s*\}\}/g));
  if (matches.length === 0) return 1;
  const maxNum = Math.max(...matches.map(m => parseInt(m[1], 10)).filter(Number.isFinite));
  return Math.max(1, Math.min(maxNum, 10));
}

function normalizeTemplateParams(template, rawParams = [], fallbackName = 'Customer') {
  const safeFallback = String(fallbackName || 'Customer').trim() || 'Customer';
  const cleaned = Array.isArray(rawParams)
    ? rawParams.map(v => String(v ?? '').trim())
    : [];
  const requiredCount = getRequiredTemplateParamCount(template);
  const out = [];
  for (let i = 0; i < requiredCount; i++) {
    const val = cleaned[i];
    out.push(val && val !== 'N/A' ? val : safeFallback);
  }
  return out;
}

function buildLeadTemplateParams(lead) {
  const bizOrName = lead.company || lead.name || lead.business_type || 'Customer';
  const bizPhone = lead.business_contact_1 || lead.phone || lead.cp1_mobile_1 || bizOrName;
  const cp1 = lead.cp1_name || lead.name || bizOrName;
  const cp2 = lead.cp2_name || cp1;
  const cp3 = lead.cp3_name || cp1;
  const req = lead.requirement || lead.business_type || 'Inquiry';
  const cp1Mob = lead.cp1_mobile_1 || lead.phone || bizPhone;
  return [bizOrName, bizPhone, cp1, cp2, cp3, req, cp1Mob];
}

function resolveLeadPhonesByPriority(lead, recipientId = null) {
  const unique = arr => Array.from(new Set((arr || []).filter(p => p && String(p).trim() !== '' && String(p).trim().toUpperCase() !== 'N/A')));
  const allPhones = unique([
    lead.phone, lead.cp1_mobile_1, lead.cp1_mobile_2, lead.cp1_alt_1, lead.cp1_alt_2,
    lead.cp2_mobile_1, lead.cp2_mobile_2, lead.cp2_alt_1, lead.cp2_alt_2,
    lead.cp3_mobile_1, lead.cp3_mobile_2, lead.cp3_alt_1, lead.cp3_alt_2,
    lead.business_contact_1, lead.business_contact_2, lead.business_alt_1, lead.business_alt_2
  ]);
  if (!recipientId || recipientId === 'lead_all') return allPhones;
  if (recipientId === 'lead_business') {
    const biz = unique([lead.business_contact_1, lead.business_contact_2, lead.business_alt_1, lead.business_alt_2]);
    return biz.length > 0 ? biz : unique([lead.phone, lead.cp1_mobile_1, lead.cp1_mobile_2]);
  }
  if (recipientId === 'lead_cp1') {
    const cp1 = unique([lead.phone, lead.cp1_mobile_1, lead.cp1_mobile_2, lead.cp1_alt_1, lead.cp1_alt_2]);
    return cp1.length > 0 ? cp1 : unique([lead.business_contact_1]);
  }
  if (recipientId === 'lead_cp2') {
    return unique([lead.cp2_mobile_1, lead.cp2_mobile_2, lead.cp2_alt_1, lead.cp2_alt_2]);
  }
  if (recipientId === 'lead_cp3') {
    return unique([lead.cp3_mobile_1, lead.cp3_mobile_2, lead.cp3_alt_1, lead.cp3_alt_2]);
  }
  return allPhones;
}

// ==========================================
// UNIFIED MULTI-BSP TEMPLATE DISPATCH ENGINE
// ==========================================
export async function dispatchWhatsappTemplateDirect({
  phone,
  template,
  settings,
  targetCompany = 'NSMLR',
  templateParams = ['Customer'],
  recipientName = 'Customer'
}) {
  const actor = await requireAuthenticatedOrTrustedJob();
  let phoneStr = String(phone || '').replace(/\D/g, '');
  if (phoneStr.length === 10) phoneStr = '91' + phoneStr;
  if (!phoneStr || phoneStr.length < 10) {
    throw new Error('Invalid recipient phone number');
  }

  let parsedProviderConfig = null;
  if (settings?.api_key && typeof settings.api_key === 'string' && settings.api_key.trim().startsWith('{')) {
    try { parsedProviderConfig = JSON.parse(settings.api_key); } catch (_e) {}
  }

  const company = String(targetCompany || 'NSMLR').trim() || 'NSMLR';
  const customBsps = Array.isArray(parsedProviderConfig?.custom_bsps) ? parsedProviderConfig.custom_bsps : [];
  let activeProvider = null;

  // OPTION A: Template-Level Specific Provider Selection
  const tplTarget = String(template?.provider || template?.company || '').trim().toLowerCase();
  // Catalog item "custom" also matches every custom_* ID by substring.
  const exactTag = tplTarget.match(/\[([^\]]+)\]/)?.[1] || tplTarget;
  const apiTxtMatch = customBsps.find(b => isApiTxt(b) &&
    (b.id?.toLowerCase() === exactTag || b.name?.toLowerCase() === exactTag));
  const exactProvider = [...customBsps, ...globalCatalogData].find(b => b.id?.toLowerCase() === exactTag);
  if (exactProvider) activeProvider = exactProvider.id;
  else if (apiTxtMatch) activeProvider = apiTxtMatch.id;
  else if (tplTarget.includes('[aisensy]') || tplTarget.includes('aisensy')) activeProvider = 'aisensy';
  else if (tplTarget.includes('[interakt]') || tplTarget.includes('interakt')) activeProvider = 'interakt';
  else if (tplTarget.includes('[meta]') || tplTarget.includes('meta')) activeProvider = 'meta';
  else if (tplTarget.includes('[wati]') || tplTarget.includes('wati')) activeProvider = 'wati';
  else if (tplTarget.includes('[nextel]') || tplTarget.includes('nextel')) activeProvider = 'nextel';
  else {
    const matchedCatalog = globalCatalogData.find(b =>
      tplTarget.includes(b.id?.toLowerCase()) ||
      (b.name && tplTarget.includes(b.name.toLowerCase()))
    );
    if (matchedCatalog) {
      activeProvider = matchedCatalog.id;
    } else {
      const matchedCustom = customBsps.find(b =>
        tplTarget.includes(b.id?.toLowerCase()) ||
        (b.name && tplTarget.includes(b.name.toLowerCase()))
      );
      if (matchedCustom) activeProvider = matchedCustom.id;
    }
  }

  // OPTION B: Company/Client Allocation Routing
  const clientAlloc = parsedProviderConfig?.client_allocations?.[company] ||
                      parsedProviderConfig?.client_allocations?.[company.toLowerCase()] ||
                      parsedProviderConfig?.client_allocations?.[company.toUpperCase()];

  if (!activeProvider && !clientAlloc?.default_bsp && parsedProviderConfig?.apitxt_v1) {
    // Resolve a name alias only for API TXT. Verify the actual scope before opening a key.
    const alias = Object.values(parsedProviderConfig.apitxt_v1).find(entry => entry.name === company);
    const candidate = alias && parsedProviderConfig.client_allocations?.[alias.workspace]?.default_bsp;
    if (customBsps.some(b => isApiTxt(b) && b.id === candidate)) activeProvider = candidate;
  }

  if (!activeProvider) {
    if (clientAlloc?.default_bsp) {
      activeProvider = clientAlloc.default_bsp;
    } else if (company.toUpperCase() === 'NSTLP' || tplTarget === 'nstlp') {
      activeProvider = 'nextel';
    } else if (company.toUpperCase() === 'NSMLR' || tplTarget === 'nsmlr') {
      activeProvider = 'aisensy';
    }
  }

  // OPTION C: Primary Default Provider Fallback
  if (!activeProvider) {
    activeProvider = parsedProviderConfig?.default_provider ||
                     parsedProviderConfig?.provider ||
                     (Array.isArray(parsedProviderConfig?.enabled_providers) ? parsedProviderConfig.enabled_providers[0] : null) ||
                     (settings?.api_key_nstlp ? 'nextel' : 'aisensy');
  }

  const matchedCatalogBsp = globalCatalogData.find(b => b.id === activeProvider);
  const matchedCustomBsp = customBsps.find(b => b.id === activeProvider || (b.name && b.name.toLowerCase() === String(activeProvider).toLowerCase()));
  const bspDefinition = matchedCustomBsp || (activeProvider !== 'aisensy' ? matchedCatalogBsp : null);

  if (isApiTxt(bspDefinition)) {
    const scope = await resolveApiTxtScope(actor, company);
    if (template?.tenant_id && template.tenant_id !== scope.tenantId) {
      throw new ApiTxtError('Template and API TXT workspace do not match.');
    }
    checkApiTxtGateway(parsedProviderConfig, company, scope, bspDefinition.id);
    try {
      return await sendApiTxt({ config: parsedProviderConfig, provider: bspDefinition.id, scope,
        template, phone: phoneStr, values: templateParams, language: template.language || template.wa_language });
    } catch (error) {
      const code = error.message?.match(/^(?:WhatsApp|API TXT) (\d+)\b/)?.[1];
      const failed = code && code !== '200' && !error.message.includes('Check WhatsApp');
      error.tracking = { workspace:scope.code, provider:bspDefinition.id, phone:phoneStr,
        reason:error instanceof ApiTxtError ? error.message : 'Check the provider report.',
        ...(failed && {failureCode:code,failedAt:new Date().toISOString()}) };
      throw error;
    }
  }

  const clientCreds = clientAlloc?.credentials || {};
  const bspCreds = clientCreds?.[activeProvider] || clientCreds?.bsp_credentials?.[activeProvider] || parsedProviderConfig?.bsp_credentials?.[activeProvider] || parsedProviderConfig?.[activeProvider] || {};

  const engine = await import('@/lib/whatsappBspEngine');
  const accepted = async (data, account = '') => {
    const result = engine.gatewayReceipt(data, activeProvider, phoneStr);
    if (!result.success) throw new ApiTxtError(result.message);
    let workspace = company;
    try {
      if (!/^TNT\d+(-B\d+)?$/.test(workspace)) {
        workspace = (await readWorkspaceDirectory(actor)).owner({ company, tenant_id: template.tenant_id })?.code || '';
      }
      if (!account && workspace && result.requestId) {
        const hook = await actor.adminClient.from('wa_official_hooks').select('account')
          .match({ workspace, provider:activeProvider, enabled:true }).maybeSingle();
        account = hook.data?.account || '';
      }
    } catch { /* Tracking must not repeat a submitted send. */ }
    return { ...result, tracking: { provider:activeProvider, account, workspace, phone:phoneStr,
      requestId:result.requestId, kind:'template' } };
  };
  const finalParams = normalizeTemplateParams(template, templateParams, recipientName);
  const primaryText = finalParams[0] || recipientName || 'Customer';

  if (activeProvider === 'meta') {
    const meta = clientCreds?.meta?.access_token ? clientCreds.meta : (parsedProviderConfig?.meta || {});
    if (!meta.phone_number_id || !meta.access_token) {
      throw new Error('Meta Cloud API Phone ID or Access Token is missing in WhatsApp Settings');
    }
    const version = meta.api_version || 'v21.0';
    const endpoint = `https://graph.facebook.com/${version}/${meta.phone_number_id}/messages`;

    const components = [];
    if (template.image_url) {
      components.push({
        type: 'header',
        parameters: [{ type: 'image', image: { link: template.image_url } }]
      });
    }
    if (/\{\{\s*\d+\s*\}\}/.test(template.message_body || '')) components.push({
      type: 'body',
      parameters: finalParams.map(val => ({ type: 'text', text: val }))
    });

    const payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: phoneStr,
      type: 'template',
      template: {
        name: template.campaign_name || template.template_name,
        language: { code: template.language || template.wa_language || 'en' },
        components
      }
    };

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${meta.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const responseData = await response.json();
    if (!response.ok || responseData.error) {
      throw new Error(responseData.error?.message || 'Failed to send Meta WhatsApp message');
    }
    return accepted(responseData, meta.phone_number_id);
  }

  if (activeProvider === 'interakt') {
    const interaktKey = clientCreds?.interakt?.api_key || parsedProviderConfig?.interakt?.api_key;
    if (!interaktKey) throw new Error('Interakt API Key is missing in WhatsApp Settings');

    const payload = {
      countryCode: '+91',
      phoneNumber: phoneStr.replace(/^91/, ''),
      type: 'Template',
      template: {
        name: template.campaign_name || template.template_name,
        languageCode: template.language || template.wa_language || 'en',
        bodyValues: /\{\{\s*\d+\s*\}\}/.test(template.message_body || '') ? finalParams : []
      }
    };

    const response = await fetch('https://api.interakt.ai/v1/public/message/', {
      method: 'POST',
      headers: {
        'Authorization': `Basic ${interaktKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const responseData = await response.json();
    if (!response.ok || responseData.result === false) {
      throw new Error(responseData.message || 'Failed to send Interakt WhatsApp message');
    }
    return accepted(responseData);
  }

  if (activeProvider === 'wati') {
    const wati = clientCreds?.wati?.access_token ? clientCreds.wati : (parsedProviderConfig?.wati || {});
    if (!wati.endpoint_url || !wati.access_token) {
      throw new Error('Wati Endpoint URL or Access Token is missing in WhatsApp Settings');
    }
    const cleanUrl = wati.endpoint_url.replace(/\/+$/, '');
    const endpoint = `${cleanUrl}/api/v1/sendTemplateMessage`;

    const payload = {
      template_name: template.campaign_name || template.template_name,
      broadcast_name: 'crm_send',
      parameters: finalParams.map((val, idx) => ({ name: idx === 0 ? 'name' : `param_${idx + 1}`, value: val })),
      receiverNumber: phoneStr
    };

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${wati.access_token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
    const responseData = await response.json();
    if (!response.ok || responseData.result === false) {
      throw new Error(responseData.info || 'Failed to send Wati WhatsApp message');
    }
    return accepted(responseData);
  }

  if (activeProvider === 'nextel') {
    const nextelUrl = clientCreds?.nextel?.endpoint_url || parsedProviderConfig?.nextel?.endpoint_url || settings?.api_key_nstlp;
    if (!nextelUrl) throw new Error('Nextel API Endpoint is not configured in settings');

    const endpoint = nextelUrl.includes('http')
      ? nextelUrl
      : `https://api.nextel.io/API_V2/Whatsapp/send_session/${nextelUrl}`;

    let payload;
    if (template.image_url) {
      payload = {
        type: 'image',
        message: template.image_url,
        caption: template.message_body || 'Image attachment',
        sender_phone: phoneStr
      };
    } else {
      payload = {
        type: 'buttonTemplate',
        templateId: template.campaign_name || template.template_name,
        templateLanguage: 'en',
        sender_phone: phoneStr,
        templateArgs: finalParams
      };
    }

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const responseData = await response.json();
    if (!response.ok || responseData.status === 'error') {
      throw new Error(responseData.message || responseData.error || 'Failed to send to ' + phoneStr);
    }
    return accepted(responseData);
  }

  if (!matchedCustomBsp && ['twilio','gupshup'].includes(activeProvider)) {
    const adapters = await import('@/lib/whatsappProviderAdapters');
    const message = { phone:phoneStr, name:template.campaign_name || template.template_name,
      values:/\{\{\s*\d+\s*\}\}/.test(template.message_body || '') ? finalParams : [] };
    // A full settings document can hold another tenant's root keys. Only the
    // server-scoped connection test supplies a standalone credentials object.
    let sender = bspCreds;
    if (parsedProviderConfig?.client_allocations) {
      const directory = await readWorkspaceDirectory(actor);
      const binding = credentialWorkspace(directory, company, parsedProviderConfig.client_allocations);
      const allocation = parsedProviderConfig.client_allocations[binding.key];
      const allowed = allocation?.allowed_bsps?.length ? allocation.allowed_bsps : parsedProviderConfig.enabled_providers;
      if (!allowed?.includes(activeProvider) || (template.tenant_id && binding.office.tenantId !== template.tenant_id) ||
          (template.company && !directory.accepts(template,binding.office,activeProvider))) {
        throw new ApiTxtError('Choose a template and gateway assigned to this office.');
      }
      sender = allocation?.credentials?.[activeProvider] || allocation?.credentials?.bsp_credentials?.[activeProvider] ||
        (binding.global ? bspCreds : {});
    }
    const request = activeProvider === 'twilio' ? adapters.twilioRequest(sender,message) : adapters.gupshupRequest(sender,message);
    const response = await fetch(request.url, { method:'POST', headers:request.headers, body:request.body,
      cache:'no-store', redirect:'error', signal:AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('Gateway HTTP ' + response.status + '. Check the provider report.');
    return accepted(await response.json());
  }

  if (bspDefinition) {
    const endpointUrl = bspCreds.endpoint_url || bspDefinition.default_endpoint || bspDefinition.endpoint_url;
    if (!endpointUrl) throw new Error('Gateway endpoint URL is missing.');
    const options = engine.gatewayRequest(bspDefinition, bspCreds, {
      PHONE: phoneStr, NAME: primaryText, TEMPLATE_NAME: template.campaign_name || template.template_name,
      MESSAGE: template.message_body, IMAGE_URL: template.image_url,
      ...Object.fromEntries(finalParams.map((value,i) => ['PARAM_' + (i+1), value]))
    });
    const response = await fetch(endpointUrl, { ...options, signal:AbortSignal.timeout(12000) });

    const responseText = await response.text();
    let responseData = null;
    try { responseData = JSON.parse(responseText); } catch (_) {}

    if (!response.ok) {
      throw new Error('Gateway HTTP ' + response.status + '. Check the provider report.');
    }
    return accepted(responseData);
  }

  // AISENSY DEFAULT INTEGRATION
  const aisensyCreds = clientCreds?.aisensy || {};
  const apiKey = aisensyCreds.api_key || parsedProviderConfig?.aisensy?.api_key || settings?.api_key_nsmlr || (typeof settings?.api_key === 'string' && !settings.api_key.trim().startsWith('{') ? settings.api_key : '');
  if (!apiKey) throw new Error('AiSensy API Key is not configured in settings');

  const endpointUrl = aisensyCreds.endpoint_url || parsedProviderConfig?.aisensy?.endpoint_url || 'https://backend.aisensy.com/campaign/t1/api/v2';

  const payload = {
    apiKey,
    campaignName: template.campaign_name || template.template_name,
    destination: phoneStr,
    userName: aisensyCreds.user_name || parsedProviderConfig?.aisensy?.user_name || company || 'New Swan Group',
    templateParams: finalParams,
    source: 'CRM App',
    media: template.image_url ? {
      url: template.image_url,
      filename: 'media_file'
    } : undefined,
    buttons: [],
    carouselCards: [],
    location: {},
    attributes: {},
    paramsFallbackValue: {
      FirstName: primaryText
    }
  };

  const response = await fetch(endpointUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });

  const responseData = await response.json();
  if (!response.ok) {
    throw new Error(responseData.errorMessage || responseData.message || 'Failed to send to ' + phoneStr);
  }
  return accepted(responseData);
}

// ==========================================
// SEND MESSAGE LOGIC (Multi-BSP & Multi-Variable)
// ==========================================
export async function sendWhatsappMessage(leadId, templateId, selectedPhones = [], overrideParams = null, overrideRecipientName = null) {
  await requireAuthenticatedOrTrustedJob();
  const supabase = getAdminSupabase();

  try {
    // 1. Get Template
    const { data: template } = await supabase.from('whatsapp_templates').select('*').eq('id', templateId).single();
    if (!template) throw new Error('Template not found');

    // 2. Get Settings (API Keys)
    const { data: settings } = await supabase.from('whatsapp_settings').select('*').limit(1).single();
    if (!settings) throw new Error('WhatsApp API settings not found');

    // 3. Get Lead
    const { data: lead } = await supabase.from('leads').select('*').eq('id', leadId).single();
    if (!lead) throw new Error('Lead not found');

    if (!selectedPhones || selectedPhones.length === 0) {
      throw new Error('No phone numbers provided');
    }

    let successCount = 0;
    let failCount = 0;
    let lastError = null;

    const company = lead.our_company || 'NSMLR';
    const recipientName = overrideRecipientName || lead.name || lead.company || lead.business_type || 'Customer';
    const paramsToUse = Array.isArray(overrideParams) && overrideParams.length > 0
      ? overrideParams
      : buildLeadTemplateParams(lead);

    for (const phone of selectedPhones) {
      try {
        const res = await dispatchWhatsappTemplateDirect({
          phone,
          template,
          settings,
          targetCompany: company,
          templateParams: paramsToUse,
          recipientName
        });

        await (await import('@/lib/whatsappBspEngine')).writeDeliveryLog(supabase, {
          lead_id: lead.id,
          template_id: template.id,
          status: 'sent to ' + res.phone,
          sent_at: new Date().toISOString()
        }, res);

        successCount++;
      } catch (err) {
        console.error(`WhatsApp Send Error for ${phone} (${company}):`, err);
        lastError = err;
        failCount++;
        await supabase.from('whatsapp_message_logs').insert([{
          lead_id: leadId,
          template_id: templateId,
          status: 'failed for ' + phone + ': ' + err.message,
          sent_at: new Date().toISOString()
        }]);
      }
    }

    if (successCount === 0 && failCount > 0) {
      return { success: false, error: 'Failed to send to all numbers: ' + (lastError?.message || 'Unknown error') };
    }

    return { success: true, message: `Gateway accepted ${successCount} request(s). Check delivery in message logs.` + (failCount > 0 ? ` Failed: ${failCount}.` : '') };

  } catch (error) {
    console.error('WhatsApp Send Error:', error);
    return { success: false, error: error.message };
  }
}

// ==========================================
// AUTOMATION TRIGGER (LEADS + MULTI-MODULE)
// ==========================================
export async function triggerWhatsappAutomationForStage(leadId, newStage) {
  await requireAuthenticatedOrTrustedJob();
  try {
    const supabase = getAdminSupabase();

    const { data: lead } = await supabase.from('leads').select('*').eq('id', leadId).single();
    if (!lead) return { success: false, error: 'Lead not found' };

    // Fetch active Once rules and match cleanly in JS so stages containing ';' or '>' and prefixed [LEADS|recipient] both match reliably
    const { data: rules, error: rulesError } = await supabase
      .from('whatsapp_automations')
      .select('*')
      .eq('frequency', 'Once')
      .eq('is_active', true);

    if (rulesError) {
      console.error('Rule fetch error:', rulesError);
      return { success: false, error: rulesError.message };
    }

    const matchingRules = (rules || []).filter(r => {
      const parsed = parseAutomationStageServer(r.stage_name);
      if (parsed.moduleId !== 'leads') return false;
      if (parsed.stageLabel !== String(newStage || '').trim()) return false;
      return !r.company || r.company === 'All' || r.company === lead.our_company;
    });

    if (matchingRules.length === 0) {
      return { success: true, message: 'No automation rule found for this stage and company.' };
    }

    // Prefer company-specific rule over global 'All' rule if both exist
    const rule = matchingRules.find(r => r.company && r.company !== 'All') || matchingRules[0];
    const parsedRule = parseAutomationStageServer(rule.stage_name);
    const targetPhones = resolveLeadPhonesByPriority(lead, parsedRule.hasPrefix ? parsedRule.recipientId : null);

    if (targetPhones.length === 0) return { success: false, error: 'No phone numbers found for automation.' };

    return await sendWhatsappMessage(
      leadId,
      rule.template_id,
      targetPhones,
      buildLeadTemplateParams(lead),
      lead.name || lead.company || 'Customer'
    );

  } catch (error) {
    console.error('Automation Trigger Error:', error);
    return { success: false, error: error.message };
  }
}

export async function triggerWhatsappAutomationForModule({
  moduleId,
  stageName,
  company = 'All',
  leadId = null,
  entityId = null,
  recipientPhones = [],
  recipientPhoneMap = null,
  templateParams = [],
  recipientName = 'Partner'
}) {
  await requireAuthenticatedOrTrustedJob();
  try {
    const mod = String(moduleId || '').trim().toLowerCase();
    const targetStage = String(stageName || '').trim();
    if (!mod || !targetStage) return { success: false, error: 'Module and stageName are required' };

    if (mod === 'leads' && leadId) {
      return await triggerWhatsappAutomationForStage(leadId, targetStage);
    }

    const admin = getAdminSupabase();
    const { data: rules, error: rulesError } = await admin
      .from('whatsapp_automations')
      .select('*')
      .eq('frequency', 'Once')
      .eq('is_active', true);

    if (rulesError) return { success: false, error: rulesError.message };

    const matchingRules = (rules || []).filter(r => {
      const parsed = parseAutomationStageServer(r.stage_name);
      if (parsed.moduleId !== mod) return false;
      if (parsed.stageLabel !== targetStage) return false;
      return !r.company || r.company === 'All' || !company || company === 'All' || r.company === company;
    });

    if (matchingRules.length === 0) {
      return { success: true, message: `No automation rule found for ${mod} (${targetStage}).` };
    }

    const rule = matchingRules.find(r => r.company && r.company !== 'All') || matchingRules[0];
    const parsedRule = parseAutomationStageServer(rule.stage_name);
    const mappedPhones =
      recipientPhoneMap &&
      typeof recipientPhoneMap === 'object' &&
      parsedRule.recipientId &&
      Array.isArray(recipientPhoneMap[parsedRule.recipientId])
        ? recipientPhoneMap[parsedRule.recipientId]
        : null;
    const rawTargetPhones = mappedPhones && mappedPhones.length > 0 ? mappedPhones : recipientPhones;
    const phones = Array.from(new Set((rawTargetPhones || []).filter(p => p && String(p).trim() !== '' && String(p).trim().toUpperCase() !== 'N/A')));
    if (phones.length === 0) {
      return { success: false, error: 'No recipient phone numbers provided for automation.' };
    }

    const [{ data: template }, { data: settings }] = await Promise.all([
      admin.from('whatsapp_templates').select('*').eq('id', rule.template_id).single(),
      admin.from('whatsapp_settings').select('*').limit(1).single()
    ]);

    if (!template || !settings) {
      return { success: false, error: 'WhatsApp template or settings missing' };
    }

    const safeComp = String(company || 'All').replace(/[|\]]/g, '');
    const safeRecName = String(recipientName || 'Partner').replace(/[|\]]/g, '').slice(0, 80);
    const metaTag = `[MOD:${mod}|REC:${entityId || ''}|CO:${safeComp}|NAME:${safeRecName}]`;

    let sent = 0;
    let failed = 0;
    let lastError = null;

    for (const phone of phones) {
      try {
        const res = await dispatchWhatsappTemplateDirect({
          phone,
          template,
          settings,
          targetCompany: company || 'NSMLR',
          templateParams: templateParams.length > 0 ? templateParams : [recipientName],
          recipientName
        });

        await (await import('@/lib/whatsappBspEngine')).writeDeliveryLog(admin, {
          lead_id: null,
          template_id: template.id,
          status: `${metaTag} sent to ${res.phone}`,
          sent_at: new Date().toISOString()
        }, res);
        sent++;
      } catch (err) {
        lastError = err;
        failed++;
        await admin.from('whatsapp_message_logs').insert([{
          lead_id: null,
          template_id: template.id,
          status: `${metaTag} failed for ${phone}: ${err.message}`,
          sent_at: new Date().toISOString()
        }]);
      }
    }

    if (sent === 0 && failed > 0) {
      return { success: false, error: lastError?.message || 'Automation dispatch failed' };
    }
    return { success: true, sentCount: sent, failedCount: failed };
  } catch (error) {
    console.error('Module Automation Trigger Error:', error);
    return { success: false, error: error.message };
  }
}
