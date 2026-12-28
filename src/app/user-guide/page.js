import { redirect } from 'next/navigation';
import { createClient } from '@/utils/supabase/server';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import UserGuideClient from '@/components/UserGuide/UserGuideClient';
import {
  USER_GUIDE_CATEGORIES,
  USER_GUIDE_MODULES,
  ROLE_QUICK_START_FLOWS,
} from '@/components/UserGuide/userGuideData';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'User Guide | SPC Workspace CRM',
  description: 'Step-by-step usage guide for every SPC Workspace CRM module in English & Hinglish.',
};

function extractAssignedModuleIds(moduleAccess) {
  const assigned = new Set(['home']);
  if (!moduleAccess || typeof moduleAccess !== 'object') {
    return Array.from(assigned);
  }

  for (const [key, value] of Object.entries(moduleAccess)) {
    if (key.startsWith('_')) continue;
    if (value === true) {
      assigned.add(key);
    } else if (Array.isArray(value) && value.length > 0) {
      assigned.add(key);
    } else if (value && typeof value === 'object') {
      const hasAccess =
        value.enabled === true ||
        value.access === true ||
        value.view === true ||
        value.read === true ||
        value.write === true ||
        Object.values(value).some((v) => v === true || (Array.isArray(v) && v.length > 0));
      if (hasAccess) {
        assigned.add(key);
      }
    }
  }

  return Array.from(assigned);
}

export default async function UserGuidePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?next=/user-guide');
  }

  const adminClient = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const { data: roleData } = await adminClient
    .from('user_roles')
    .select('role, emp_name, company, module_access, is_approved')
    .eq('user_id', user.id)
    .maybeSingle();

  const userEmailLower = (user.email || '').toLowerCase().trim();
  const isMasterAdmin = userEmailLower === 'supujacreations@gmail.com';
  const userRole = isMasterAdmin ? 'Admin' : (roleData?.role || 'agent');
  const isAdmin = isMasterAdmin || userRole === 'admin' || userRole === 'Admin';

  if (userRole === 'customer') {
    redirect('/chat');
  }

  const userName = roleData?.emp_name || user.email?.split('@')[0] || 'User';
  const userCompany =
    roleData?.company && String(roleData.company).toLowerCase() !== 'default'
      ? roleData.company
      : userEmailLower.includes('supuja')
        ? 'SuPuja Creations'
        : 'SPC Workspace';

  const visibleModules = USER_GUIDE_MODULES.filter(
    (mod) => isMasterAdmin || !mod.masterAdminOnly
  );
  const visibleModuleIds = new Set(visibleModules.map((m) => m.id));

  const sanitizedModules = visibleModules.map((mod) => ({
    ...mod,
    relatedIds: (mod.relatedIds || []).filter((id) => visibleModuleIds.has(id)),
  }));

  const visibleCategories = USER_GUIDE_CATEGORIES.filter(
    (cat) => isMasterAdmin || !cat.masterAdminOnly
  );

  const visibleFlows = ROLE_QUICK_START_FLOWS.filter(
    (flow) => isMasterAdmin || !flow.masterAdminOnly
  ).map((flow) => ({
    ...flow,
    steps: (flow.steps || []).filter((step) => visibleModuleIds.has(step.moduleId)),
  }));

  const assignedModuleIds = isAdmin
    ? null
    : extractAssignedModuleIds(roleData?.module_access);

  return (
    <UserGuideClient
      modules={sanitizedModules}
      categories={visibleCategories}
      quickStartFlows={visibleFlows}
      userContext={{
        userName,
        userRole,
        userCompany,
        isMasterAdmin,
        isAdmin,
        assignedModuleIds,
      }}
    />
  );
}
