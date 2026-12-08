import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  requireAuthenticatedUser,
  requireAdminUser,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const ALLOWED_ROLE_PERMISSION_KEYS = new Set([
  'admin',
  'manager',
  'sales',
  'agent',
  'hod',
  'hr',
  'telecaller',
  'field_executive',
]);

export async function GET() {
  try {
    await requireAuthenticatedUser();

    const { data, error } = await supabase
      .from('global_role_permissions')
      .select('*');

    if (error) throw error;

    const permissionsMap = {};
    if (data) {
      data.forEach((role) => {
        if (!role?.id || String(role.id).startsWith('ai_config_')) return;
        permissionsMap[role.id] = role.permissions;
      });
    }

    return NextResponse.json({ permissions: permissionsMap });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Error fetching global role permissions:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    const actor = await requireAdminUser({
      allowModuleKeys: ['user_management_new', 'settings'],
      requireWrite: true,
    });

    const { roleId, permissions } = await request.json();

    if (
      !roleId ||
      typeof roleId !== 'string' ||
      roleId.length > 100 ||
      !permissions ||
      typeof permissions !== 'object' ||
      Array.isArray(permissions)
    ) {
      return NextResponse.json({ error: 'Missing or invalid roleId or permissions' }, { status: 400 });
    }

    const cleanRoleId = roleId.trim();
    if (cleanRoleId.startsWith('ai_config_')) {
      return NextResponse.json({ error: 'Forbidden config target' }, { status: 403 });
    }

    if (!actor.isMaster && !ALLOWED_ROLE_PERMISSION_KEYS.has(cleanRoleId.toLowerCase())) {
      return NextResponse.json({ error: 'Only Master Admin can modify global system configuration keys.' }, { status: 403 });
    }

    const { error } = await supabase
      .from('global_role_permissions')
      .upsert({ id: cleanRoleId, permissions });

    if (error) throw error;

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Error updating role permissions:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
