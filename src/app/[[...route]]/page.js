import { Suspense } from 'react';
import { createClient } from '@/utils/supabase/server';
import CRMContainer from '@/components/CRMContainer';
import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { getTenantEntitlements, getTenantSubscription } from '@/app/actions/saasSubscription';
import {
  THEME_PREFS_COOKIE_KEY,
  enforceThemeAccess,
  normalizeThemePreferences,
  parseThemePrefsCookie,
} from '@/config/crmTheme';
import {
  consumeImpersonateLaunchToken,
  createImpersonateSessionToken,
  verifyImpersonateSessionToken,
} from '@/lib/impersonateStore';
import {
  assertCanManageTargetUser,
  isMasterAdminRole,
  resolveUserTenantId,
} from '@/lib/serverAuthGuard';

// Next.js config to ensure this page stays dynamic (always fetches latest data)
export const dynamic = 'force-dynamic';

export default async function Home({ params, searchParams }) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const route = resolvedParams?.route;
  const impToken = resolvedSearchParams?.imp_token;
  const impSession = resolvedSearchParams?.imp_session;
  const viewAsUserId = resolvedSearchParams?.view_as || resolvedSearchParams?.impersonate;

  let initialTheme = 'default';
  let cookieThemePreferences = null;
  let initialSidebarCollapsed = false;
  let initialExpandedCategories = null;
  let cookieStore;
  try {
    cookieStore = await cookies();
    initialTheme = cookieStore.get('crm-theme')?.value || 'default';
    cookieThemePreferences = parseThemePrefsCookie(cookieStore.get(THEME_PREFS_COOKIE_KEY)?.value);
    initialSidebarCollapsed = cookieStore.get('crm-sidebar-collapsed')?.value === 'true';
    const rawCategories = cookieStore.get('crm-expanded-categories')?.value;
    if (rawCategories) {
      try {
        initialExpandedCategories = JSON.parse(decodeURIComponent(rawCategories));
      } catch (_e) {}
    }
  } catch (_e) {}

  const supabase = await createClient();
  
  // 1. Get logged in user
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const dbThemePreferences =
    user.user_metadata?.crm_theme_preferences && typeof user.user_metadata.crm_theme_preferences === 'object'
      ? user.user_metadata.crm_theme_preferences
      : null;
  const resolvedThemeSource = dbThemePreferences || cookieThemePreferences || null;
  const initialThemePreferences = resolvedThemeSource
    ? normalizeThemePreferences(resolvedThemeSource, initialTheme)
    : null;
  const resolvedInitialTheme = initialThemePreferences?.preset || initialTheme;

  // 2. Get user role and permissions using admin client to bypass any RLS misconfigurations
  const { createClient: createSupabaseClient } = require('@supabase/supabase-js');
  const adminClient = createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  const { data: roleData, error: roleError } = await adminClient
    .from('user_roles')
    .select('*')
    .eq('user_id', user.id)
    .single();

  const userEmailLower = (user.email || '').toLowerCase().trim();
  const isMasterAdminEmail = userEmailLower === 'supujacreations@gmail.com';
  const callerRole = isMasterAdminEmail ? 'Admin' : (roleData?.role || 'agent');
  const isAdmin = isMasterAdminEmail || callerRole === 'admin' || callerRole === 'Admin';
  const isCallerMaster = isMasterAdminEmail || isMasterAdminRole(user, roleData);
  const actorForGuard = {
    user,
    roleRow: roleData,
    isMaster: isCallerMaster,
    isAdmin: isCallerMaster || isAdmin,
    tenantId: resolveUserTenantId(roleData, user.email),
  };

  if (callerRole === 'customer') {
    redirect('/chat');
  }

  let effectiveRoleData = roleData;
  let isImpersonating = false;
  let impersonatorAdmin = null;
  let impersonationSessionToken = null;

  if (impToken) {
    if (!actorForGuard.isAdmin) {
      redirect('/auth/impersonate/expired?reason=invalid');
    }
    const consumed = await consumeImpersonateLaunchToken(adminClient, impToken, {
      currentAdminId: user.id,
      adminEmail: user.email,
      adminName: roleData?.emp_name || user.email,
    });
    if (!consumed.valid) {
      redirect(`/auth/impersonate/expired?reason=${consumed.reason || 'expired'}`);
    }
    const { data: targetRoleData } = await adminClient
      .from('user_roles')
      .select('*')
      .eq('user_id', consumed.targetUserId)
      .maybeSingle();

    if (!targetRoleData) {
      redirect('/auth/impersonate/expired?reason=invalid');
    }
    try {
      assertCanManageTargetUser(actorForGuard, targetRoleData, { allowCustomer: false });
    } catch {
      redirect('/auth/impersonate/expired?reason=invalid');
    }

    effectiveRoleData = targetRoleData;
    isImpersonating = true;
    impersonatorAdmin = roleData?.emp_name || user.email;
    impersonationSessionToken = createImpersonateSessionToken({
      adminId: user.id,
      targetUserId: targetRoleData.user_id,
    }).token;
  } else if (impSession) {
    if (!actorForGuard.isAdmin) {
      redirect('/auth/impersonate/expired?reason=invalid');
    }
    const verified = verifyImpersonateSessionToken(impSession, user.id);
    if (!verified.valid) {
      redirect(`/auth/impersonate/expired?reason=${verified.reason || 'expired'}`);
    }
    const { data: targetRoleData } = await adminClient
      .from('user_roles')
      .select('*')
      .eq('user_id', verified.targetUserId)
      .maybeSingle();

    if (!targetRoleData) {
      redirect('/auth/impersonate/expired?reason=invalid');
    }
    try {
      assertCanManageTargetUser(actorForGuard, targetRoleData, { allowCustomer: false });
    } catch {
      redirect('/auth/impersonate/expired?reason=invalid');
    }

    effectiveRoleData = targetRoleData;
    isImpersonating = true;
    impersonatorAdmin = roleData?.emp_name || user.email;
    impersonationSessionToken = impSession;
  } else if (viewAsUserId && actorForGuard.isAdmin) {
    // Legacy backward-compatibility with hardened guard + immediate upgrade to imp_session
    const { data: targetRoleData } = await adminClient
      .from('user_roles')
      .select('*')
      .eq('user_id', viewAsUserId)
      .maybeSingle();

    if (targetRoleData) {
      try {
        assertCanManageTargetUser(actorForGuard, targetRoleData, { allowCustomer: false });
        effectiveRoleData = targetRoleData;
        isImpersonating = true;
        impersonatorAdmin = roleData?.emp_name || user.email;
        impersonationSessionToken = createImpersonateSessionToken({
          adminId: user.id,
          targetUserId: targetRoleData.user_id,
        }).token;
      } catch {}
    }
  }

  const isMasterAdminUser = isMasterAdminEmail && !isImpersonating;
  const userRole = isMasterAdminUser ? 'Admin' : (effectiveRoleData?.role || 'agent');
  const canImportExport = isMasterAdminUser || userRole === 'admin' || userRole === 'Admin' || effectiveRoleData?.can_import_export;
  const canRead = isMasterAdminUser || userRole === 'admin' || userRole === 'Admin' || effectiveRoleData?.can_read !== false;
  const canWrite = isMasterAdminUser || userRole === 'admin' || userRole === 'Admin' || effectiveRoleData?.can_write !== false;
  const effectiveEmailLower = String(
    effectiveRoleData?.email ||
    effectiveRoleData?.emp_official_mail_id ||
    (isImpersonating ? '' : user.email) ||
    ''
  ).toLowerCase().trim();
  let userTenantId = effectiveRoleData?.tenant_id;
  const compLower = String(effectiveRoleData?.company || '').toLowerCase().trim();
  if (compLower.includes('supuja') || effectiveEmailLower.includes('supuja')) {
    userTenantId = '0a37b8e8-1c28-4e19-8891-951fc3f8f8af';
  } else if (compLower.includes('testing') || effectiveEmailLower.includes('testing') || effectiveEmailLower === 'sujitswanmis@gmail.com') {
    userTenantId = '922d3e72-6588-457f-a562-4f1bdbf10d98';
  } else if (!userTenantId) {
    userTenantId = '00000000-0000-0000-0000-000000000001';
  }
  let tenantEntitlements = null;
  let tenantSubscription = null;
  try {
    const [entRes, subRes] = await Promise.all([
      getTenantEntitlements(userTenantId),
      getTenantSubscription(userTenantId)
    ]);
    tenantEntitlements = entRes?.entitlements || null;
    tenantSubscription = subRes?.subscription || null;
  } catch (_e) {
    tenantEntitlements = null;
    tenantSubscription = null;
  }

  const rawModuleAccess = effectiveRoleData?.module_access || {};
  const resolvedTrackingPolicy =
    rawModuleAccess?.tracking_policy && (!effectiveRoleData?.tracking_policy || effectiveRoleData.tracking_policy === 'PUNCH_ONLY')
      ? rawModuleAccess.tracking_policy
      : (effectiveRoleData?.tracking_policy || rawModuleAccess?.tracking_policy || 'PUNCH_ONLY');
  const moduleAccess = {
    ...rawModuleAccess,
    tracking_policy: resolvedTrackingPolicy,
    vehicle_type: effectiveRoleData?.vehicle_type || rawModuleAccess?.vehicle_type || 'BIKE',
    conveyance_rate_per_km: effectiveRoleData?.conveyance_rate_per_km ?? rawModuleAccess?.conveyance_rate_per_km ?? 4.5,
    _tenantEntitlements: tenantEntitlements,
    _tenantId: userTenantId
  };
  const isApproved = isMasterAdminUser || effectiveRoleData?.is_approved;
  let userCompany = effectiveRoleData?.company || '';
  if (!userCompany || userCompany.toLowerCase() === 'default') {
    if (userTenantId === '0a37b8e8-1c28-4e19-8891-951fc3f8f8af' || effectiveEmailLower.includes('supuja')) {
      userCompany = 'SuPuja Creations';
    } else if (userTenantId === '922d3e72-6588-457f-a562-4f1bdbf10d98' || effectiveEmailLower.includes('testing')) {
      userCompany = 'Testing New Swan Group';
    } else {
      userCompany = 'New Swan Group';
    }
  }
  const userName = effectiveRoleData?.emp_name || effectiveRoleData?.email?.split('@')[0] || 'User';
  const effectiveUserId = effectiveRoleData?.user_id || user.id;
  const effectiveUserEmail = effectiveRoleData?.email || effectiveRoleData?.emp_official_mail_id || user.email;
  const themeAccessContext = {
    userRole,
    moduleAccess,
    userEmail: effectiveUserEmail,
    isMasterAdmin: isMasterAdminUser,
  };
  const safeInitialThemePreferences = enforceThemeAccess(
    isImpersonating ? null : initialThemePreferences,
    themeAccessContext,
    initialTheme
  );
  const safeInitialTheme = safeInitialThemePreferences.preset;

  // Resolve the layout only after the effective tenant and user are known.
  const navigationCookie = `crm-nav-${encodeURIComponent(userTenantId || 'default')}.${encodeURIComponent(effectiveUserId)}`;
  const savedPosition = cookieStore?.get(navigationCookie)?.value;
  const initialNavigationPosition = ['left', 'right', 'top', 'bottom'].includes(savedPosition) ? savedPosition : 'left';

  // 2.5. Check Approval Status (also blocks DRAFT / PENDING_APPROVAL tenant admins until Master Admin approves)
  const isTenantPendingApproval = !isMasterAdminUser && ['DRAFT', 'PENDING_APPROVAL'].includes(String(tenantSubscription?.status || '').toUpperCase());
  if (isTenantPendingApproval || (!isApproved && userRole !== 'admin' && userRole !== 'Admin')) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: '#f8fafc' }}>
        <div className="card" style={{ padding: '3rem', width: '100%', maxWidth: '500px', textAlign: 'center' }}>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 600, marginBottom: '1rem', color: '#b45309' }}>⏳ Account Pending Approval</h1>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '2rem', lineHeight: '1.5' }}>
            Your account has been created successfully, but it requires Admin approval before you can access the CRM. Please contact your administrator.
          </p>
          <form action="/auth/logout" method="POST" style={{ display: 'inline' }}>
            <button className="btn-primary" style={{ padding: '0.75rem 2rem', background: '#3b82f6' }}>Go Back</button>
          </form>
        </div>
      </div>
    );
  }

  // 3. Leads are now fetched on the client side for instant page load
  let allLeads = [];
  // Scoped photo/policy resolves after mount; it must never delay the operational workspace
  // or display the administrator's auth avatar while previewing another employee.
  const userAvatar = null;

  return (
    <div>
      <Suspense fallback={
        <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--bg-primary, #f8fafc)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1rem' }}>
            <div style={{ width: '40px', height: '40px', border: '3px solid var(--border-light, #e2e8f0)', borderTopColor: 'var(--accent-color, #3b82f6)', borderRadius: '50%', animation: 'spin 1s linear infinite' }} />
            <span style={{ fontSize: '14px', color: 'var(--text-secondary, #64748b)', fontWeight: 500 }}>Loading workspace...</span>
          </div>
        </div>
      }>
        <CRMContainer 
          initialLeads={allLeads || []} 
          userRole={userRole} 
          canImportExport={canImportExport}
          canRead={canRead}
          canWrite={canWrite}
          moduleAccess={moduleAccess}
          userId={effectiveUserId}
          userEmail={effectiveUserEmail}
          userCompany={userCompany}
          userName={userName}
          initialAvatar={userAvatar}
          isImpersonating={isImpersonating}
          impersonatorAdmin={impersonatorAdmin}
          impersonatedUser={isImpersonating ? effectiveRoleData : null}
          impersonationSessionToken={impersonationSessionToken}
          initialRoute={Array.isArray(route) ? route.join('/') : (route || '')}
          initialSearchParams={resolvedSearchParams}
          initialTheme={safeInitialTheme}
          initialThemePreferences={isImpersonating ? null : (initialThemePreferences ? safeInitialThemePreferences : null)}
          initialSidebarCollapsed={initialSidebarCollapsed}
          initialNavigationPosition={initialNavigationPosition}
          initialExpandedCategories={initialExpandedCategories}
          tenantId={userTenantId}
          tenantEntitlements={tenantEntitlements}
          tenantSubscription={tenantSubscription}
        />
      </Suspense>
    </div>
  );
}
