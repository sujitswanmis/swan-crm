import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  requireAdminUser,
  assertCanManageTargetUser,
  resolveUserTenantId,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

export const dynamic = 'force-dynamic';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export async function GET(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['aiadmin'] });
    const { searchParams } = new URL(req.url);
    const company = actor.isMaster ? (searchParams.get('company') || '') : (actor.company || '');

    const { data: users, error: userError } = await supabase
      .from('user_roles')
      .select('user_id, emp_name, email, role, module_access, company, tenant_id');
    if (userError) throw userError;

    let filteredUsers = users || [];
    if (!actor.isMaster) {
      filteredUsers = filteredUsers.filter(
        (u) => resolveUserTenantId(u, u.email) === actor.tenantId
      );
    } else if (company && company.toLowerCase() !== 'all') {
      const cLower = company.toLowerCase().trim();
      const isSwanGroup = cLower.includes('swan') || ['nsmlr', 'nstlp', 'nse'].includes(cLower);

      filteredUsers = filteredUsers.filter((u) => {
        const uComp = (u.company || '').toLowerCase().trim();
        if (isSwanGroup) {
          return uComp.includes('swan') || ['nsmlr', 'nstlp', 'nse', ''].includes(uComp);
        }
        return uComp === cLower;
      });
    }

    const { data: usages, error: usageError } = await supabase.from('ai_token_usage').select('*');
    if (usageError) throw usageError;

    const usageMap = {};
    if (usages) {
      usages.forEach((u) => (usageMap[u.user_id] = u));
    }

    const merged = filteredUsers.map((u) => {
      const ma = u.module_access || {};
      return {
        ...u,
        id: u.user_id,
        name: u.emp_name,
        ai_models: ma.ai_models || ['gpt-4o-mini'],
        premium_limit: ma.premium_limit || 10000,
        total_tokens: usageMap[u.user_id]?.total_tokens || 0,
        token_limit: usageMap[u.user_id]?.token_limit || 100000,
      };
    });

    return NextResponse.json({ users: merged });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Error fetching AI admin stats:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const actor = await requireAdminUser({ allowModuleKeys: ['aiadmin'], requireWrite: true });
    const { userId, tokenLimit, premiumLimit, aiModels } = await req.json();
    if (!userId) return NextResponse.json({ error: 'Missing userId' }, { status: 400 });

    const { data: targetUser, error: targetErr } = await supabase
      .from('user_roles')
      .select('user_id, email, role, company, tenant_id, module_access')
      .eq('user_id', userId)
      .maybeSingle();

    if (targetErr || !targetUser) {
      return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
    }

    assertCanManageTargetUser(actor, targetUser);

    if (tokenLimit !== undefined) {
      const { data: existing } = await supabase
        .from('ai_token_usage')
        .select('total_tokens')
        .eq('user_id', userId)
        .single();

      const { error: usageError } = await supabase.from('ai_token_usage').upsert({
        user_id: userId,
        token_limit: parseInt(tokenLimit, 10),
        total_tokens: existing?.total_tokens || 0,
      });

      if (usageError) throw usageError;
    }

    if (aiModels || premiumLimit !== undefined) {
      const newModuleAccess = { ...(targetUser.module_access || {}) };
      if (aiModels) newModuleAccess.ai_models = aiModels;
      if (premiumLimit !== undefined) newModuleAccess.premium_limit = parseInt(premiumLimit, 10);

      const { error: roleError } = await supabase
        .from('user_roles')
        .update({ module_access: newModuleAccess })
        .eq('user_id', userId);
      if (roleError) throw roleError;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Error updating AI settings:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
