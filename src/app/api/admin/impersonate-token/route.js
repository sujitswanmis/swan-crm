import { NextResponse } from 'next/server';
import { createImpersonateLaunchToken } from '@/lib/impersonateStore';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import {
  requireAdminUser,
  assertCanManageTargetUser,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

const getAdminClient = () => {
  return createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
};

/**
 * POST /api/admin/impersonate-token
 * Generates a one-time temporary impersonation link (expires in 5 minutes, single use).
 * Body: { targetUserId }
 */
export async function POST(request) {
  try {
    const actor = await requireAdminUser();
    if (!actor.isMaster && !actor.isAdmin) {
      return NextResponse.json({ error: 'Permission denied.' }, { status: 403 });
    }

    const adminClient = getAdminClient();
    const body = await request.json();
    const { targetUserId } = body;

    if (!targetUserId) {
      return NextResponse.json({ error: 'targetUserId required.' }, { status: 400 });
    }

    const { data: targetUser, error: targetError } = await adminClient
      .from('user_roles')
      .select('user_id, email, emp_official_mail_id, emp_name, role, company, tenant_id, module_access')
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (targetError || !targetUser) {
      return NextResponse.json({ error: 'Target employee not found.' }, { status: 404 });
    }

    assertCanManageTargetUser(actor, targetUser, { allowCustomer: false });

    const targetEmail = targetUser.email || targetUser.emp_official_mail_id || '';
    const targetName = targetUser.emp_name || targetEmail || 'Employee';
    const targetRole = targetUser.role || 'agent';

    const launch = createImpersonateLaunchToken({
      adminId: actor.user.id,
      targetUserId: targetUser.user_id,
      targetName,
      targetRole,
    });

    try {
      await adminClient.from('audit_logs').insert([
        {
          user_id: actor.user.id,
          emp_name: String(actor.roleRow?.emp_name || actor.user.email || 'Admin').slice(0, 120),
          email: String(actor.roleRow?.email || actor.user.email || 'admin').slice(0, 200),
          action: 'Impersonate Link Generated',
          target: `User: ${targetName} (${targetRole}) | jti:${launch.jti}`.slice(0, 500),
          ip_address: 'Web App',
          platform: 'Web App',
        },
      ]);
    } catch (auditErr) {
      console.error('impersonate-token audit log warning:', auditErr?.message || auditErr);
    }

    return NextResponse.json({
      success: true,
      key: launch.jti,
      token: launch.token,
      launchUrl: `/?imp_token=${encodeURIComponent(launch.token)}`,
      expiresAt: launch.expiresAt,
      ttlSeconds: launch.ttlSeconds,
      targetName,
      targetRole,
    });
  } catch (err) {
    if (err?.status) return authErrorResponse(err);
    console.error('impersonate-token error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
