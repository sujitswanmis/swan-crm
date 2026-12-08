import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  requireAuthenticatedUser,
  assertCanManageTargetUser,
  authErrorResponse,
} from '@/lib/serverAuthGuard';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabase = createClient(supabaseUrl, supabaseServiceKey);

export async function GET(req) {
  try {
    const actor = await requireAuthenticatedUser({ allowCustomer: true });
    const { searchParams } = new URL(req.url);
    const requestedUserId = searchParams.get('userId');
    const targetUserId = requestedUserId && requestedUserId !== 'guest' ? requestedUserId : actor.user.id;

    if (targetUserId !== actor.user.id) {
      if (!actor.isAdmin && !actor.isMaster) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const { data: targetRow } = await supabase
        .from('user_roles')
        .select('user_id, email, role, company, tenant_id, module_access')
        .eq('user_id', targetUserId)
        .maybeSingle();
      if (targetRow) {
        assertCanManageTargetUser(actor, targetRow, { allowCustomer: true });
      } else if (!actor.isMaster) {
        return NextResponse.json({ error: 'Target user not found' }, { status: 404 });
      }
    }

    const { data, error } = await supabase
      .from('ai_sessions')
      .select('sessions')
      .eq('user_id', targetUserId)
      .maybeSingle();

    if (error) {
      throw error;
    }

    return NextResponse.json({ sessions: data ? data.sessions : [] });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Fetch History Error:', error);
    return NextResponse.json({ error: 'Failed to fetch history' }, { status: 500 });
  }
}

export async function POST(req) {
  try {
    const actor = await requireAuthenticatedUser({ allowCustomer: true });
    const { userId, sessions } = await req.json();

    if (!sessions) {
      return NextResponse.json({ error: 'Missing sessions data' }, { status: 400 });
    }

    if (userId && userId !== 'guest' && String(userId) !== String(actor.user.id)) {
      return NextResponse.json({ error: 'Cannot overwrite another user AI history' }, { status: 403 });
    }

    const { error } = await supabase
      .from('ai_sessions')
      .upsert(
        { user_id: actor.user.id, sessions, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' }
      );

    if (error) {
      throw error;
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Save History Error:', error);
    return NextResponse.json({ error: 'Failed to save history' }, { status: 500 });
  }
}
