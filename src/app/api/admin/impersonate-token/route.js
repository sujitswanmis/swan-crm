import { NextResponse } from 'next/server';
import { saveImpersonateToken } from '@/lib/impersonateStore';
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

    const targetEmail = targetUser.email || targetUser.emp_official_mail_id;
    if (!targetEmail) {
      return NextResponse.json({ error: 'Target employee has no registered email.' }, { status: 400 });
    }

    const linkRes = await adminClient.auth.admin.generateLink({
      type: 'magiclink',
      email: targetEmail,
    });

    if (!linkRes.data?.properties?.hashed_token) {
      return NextResponse.json({ error: 'Failed to generate session token.' }, { status: 500 });
    }

    const adminEmail = actor.roleRow?.email || actor.user.email;
    let adminRestoreToken = null;
    if (adminEmail) {
      const adminLinkRes = await adminClient.auth.admin.generateLink({
        type: 'magiclink',
        email: adminEmail,
      });
      adminRestoreToken = adminLinkRes.data?.properties?.hashed_token || null;
    }

    const oneTimeKey = saveImpersonateToken({
      tokenHash: linkRes.data.properties.hashed_token,
      adminRestoreToken,
      name: targetUser.emp_name || targetEmail,
      role: targetUser.role || 'agent',
    });

    return NextResponse.json({ key: oneTimeKey });
  } catch (err) {
    if (err?.status) return authErrorResponse(err);
    console.error('impersonate-token error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
