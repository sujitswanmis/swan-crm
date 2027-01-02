'use server';

import { createClient } from '@/utils/supabase/server';
import { getAdminClient } from '@/utils/supabase/adminClient';
import {
  canUseAdminOnlyThemes,
  getThemeContrastIssues,
  isAdminOnlyTheme,
  normalizeThemePreferences,
  resolveThemePalette,
} from '@/config/crmTheme';
import { getThemeConfigPermissions } from '@/utils/permissionUtils';

/**
 * Persists the current user's Theme Config preferences (preset, applyAcrossCrm,
 * and custom colors) to Supabase Auth user_metadata so theme settings survive
 * browser restarts, storage clears, domain switches, and cross-device logins.
 */
export async function saveThemePreferencesAction(rawPreferences) {
  try {
    const supabase = await createClient();
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) {
      return { success: false, error: 'Please sign in again to save theme preferences.' };
    }

    const adminClient = getAdminClient();
    const { data: roleRow } = await adminClient
      .from('user_roles')
      .select('role, module_access')
      .eq('user_id', user.id)
      .maybeSingle();

    const userEmailLower = String(user.email || '').toLowerCase().trim();
    const isMasterEmail = userEmailLower === 'supujacreations@gmail.com';
    const effectiveRole = isMasterEmail ? 'Admin' : (roleRow?.role || 'agent');
    const access = getThemeConfigPermissions(
      roleRow?.module_access || {},
      effectiveRole,
      'all',
      user.email || ''
    );

    if (!access?.edit) {
      return { success: false, error: 'Theme Config edit permission is required.' };
    }

    const clean = normalizeThemePreferences(rawPreferences);
    const canUseAdminThemes = canUseAdminOnlyThemes({
      userRole: effectiveRole,
      moduleAccess: roleRow?.module_access || {},
      userEmail: user.email || '',
      isMasterAdmin: isMasterEmail,
    });
    if (isAdminOnlyTheme(clean.preset) && !canUseAdminThemes) {
      return { success: false, error: 'Cyber HUD theme is restricted to Master Admin and Tenant Admins.' };
    }
    if (clean.applyAcrossCrm && getThemeContrastIssues(resolveThemePalette(clean)).length > 0) {
      return { success: false, error: 'Low contrast theme colors cannot be saved.' };
    }

    const existingMeta =
      user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : {};

    const { error: updateError } = await adminClient.auth.admin.updateUserById(user.id, {
      user_metadata: {
        ...existingMeta,
        crm_theme_preferences: clean,
      },
    });

    if (updateError) {
      console.warn('saveThemePreferencesAction update failed:', updateError.message);
      return { success: false, error: 'Could not sync theme preferences to server.' };
    }

    return { success: true, preferences: clean };
  } catch (err) {
    console.warn('saveThemePreferencesAction error:', err?.message || err);
    return { success: false, error: 'Could not sync theme preferences to server.' };
  }
}
