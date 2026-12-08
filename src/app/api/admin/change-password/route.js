import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { logAuditAction } from '@/app/actions/audit';
import {
  requireAdminUser,
  assertCanManageTargetUser,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

export async function POST(req) {
  try {
    const actor = await requireAdminUser({
      allowModuleKeys: ['user_management_new', 'team'],
      requireWrite: true,
    });

    const { userId, newPassword } = await req.json();

    if (!userId || !newPassword) {
      return NextResponse.json({ error: 'Missing userId or newPassword' }, { status: 400 });
    }

    if (String(newPassword).length < 6) {
      return NextResponse.json({ error: 'Password must be at least 6 characters' }, { status: 400 });
    }

    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { data: targetUser, error: targetErr } = await supabaseAdmin
      .from('user_roles')
      .select('user_id, email, emp_official_mail_id, role, company, tenant_id, module_access')
      .eq('user_id', userId)
      .maybeSingle();

    if (targetErr || !targetUser) {
      return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
    }

    assertCanManageTargetUser(actor, targetUser);

    const { data, error } = await supabaseAdmin.auth.admin.updateUserById(
      userId,
      { password: newPassword }
    );

    if (error) {
      throw error;
    }

    try {
      const targetEmail = data?.user?.email || userId;
      await logAuditAction('Admin Reset Password', `Admin changed login password for user ${targetEmail}`);
    } catch (_) {}

    return NextResponse.json({ success: true, message: 'Password updated successfully' }, { status: 200 });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Change password error:', error);
    return NextResponse.json({ error: error.message || 'Failed to update password' }, { status: 500 });
  }
}
