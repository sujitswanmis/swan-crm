import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  requireAuthenticatedUser,
  requireAdminUser,
  authErrorResponse,
} from '@/lib/serverAuthGuard';
import { normalizePageNavSettings } from '@/utils/pageNavigationConfig';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

export async function GET() {
  try {
    await requireAuthenticatedUser();
    const { data, error } = await supabase
      .from('global_role_permissions')
      .select('permissions')
      .eq('id', 'crm_page_navigation_config')
      .maybeSingle();

    if (error) {
      console.error('Error reading page navigation settings:', error.message);
      return NextResponse.json({ settings: normalizePageNavSettings(null) });
    }

    const settings = normalizePageNavSettings(data?.permissions);
    return NextResponse.json({ settings });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Error in GET /api/settings/page-navigation:', error);
    return NextResponse.json({ settings: normalizePageNavSettings(null) });
  }
}

export async function POST(request) {
  try {
    await requireAdminUser({
      allowModuleKeys: ['config_master', 'settings'],
      requireWrite: true,
    });
    const body = await request.json();
    const finalSettings = normalizePageNavSettings(body);

    const { error } = await supabase
      .from('global_role_permissions')
      .upsert({
        id: 'crm_page_navigation_config',
        permissions: finalSettings
      });

    if (error) {
      console.error('Error saving page navigation settings to database:', error.message);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, settings: finalSettings });
  } catch (error) {
    if (error?.status) return authErrorResponse(error);
    console.error('Error in POST /api/settings/page-navigation:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
