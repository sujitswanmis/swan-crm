import { resolveSite, validateCampus, validateSettings, workingModes } from '../utils/attendanceGeofence.js';

export async function checked(query) {
  const { data, error } = await query;
  if (error) throw new Error(error.message || 'Attendance storage unavailable');
  return data;
}

export async function tenantSites(db, tenant) {
  if (!tenant) throw new Error('Select a workspace.');
  const [workspace, sites] = await Promise.all([
    checked(db.from('tenants').select('tenant_code').eq('id', tenant).single()),
    checked(db.from('tenant_branches').select('tenant_id,tenant_code,branch_code,branch_name,custom_code,legacy_code,is_active')
      .eq('tenant_id', tenant).limit(1000))
  ]);
  if (!workspace?.tenant_code || sites.length >= 1000) throw new Error('Cannot verify workspace branch list.');
  return sites.filter(b => b.is_active !== false && b.tenant_code === workspace.tenant_code && b.branch_code?.startsWith(workspace.tenant_code + '-B'));
}

export async function employeeFenceFields(db, tenant, input) {
  if (!Object.hasOwn(input, 'attendance_working_mode')) return {};
  const mode = input.attendance_working_mode || null;
  const schema = await db.from('user_roles').select('attendance_working_mode,work_location_branch_code').limit(0);
  if (schema.error) {
    if (!mode && ['PGRST204', '42703'].includes(schema.error.code)) return {};
    throw new Error('Complete geofence database setup before assigning a working mode.');
  }
  if (mode && !workingModes.includes(mode)) throw new Error('Invalid working mode.');
  const sites = await tenantSites(db, tenant);
  const site = resolveSite(sites, input.work_location_branch_code || input.work_location_name);
  if (input.work_location_branch_code && !site) throw new Error('Select a plant in this workspace.');
  if (mode && mode !== 'FIELD' && input.tracking_policy !== 'ATTENDANCE_ONLY' &&
      !site && (input.work_location_name || !resolveSite(sites, input.branch_name || input.company))) {
    throw new Error('Map the work location to a verified plant before assigning a radius.');
  }
  if (mode && mode !== 'FIELD' && input.tracking_policy !== 'ATTENDANCE_ONLY') {
    const assignment = site || resolveSite(sites, input.branch_name || input.company);
    const settings = await readFence(db, tenant, assignment.branch_code, sites);
    if (!settings.configured || (settings.enable_geofence && !settings.geofence_locations.some(l => l.is_active))) {
      throw new Error('Configure a valid geofence policy for this plant before assigning a working mode.');
    }
  }
  return { attendance_working_mode: mode, work_location_branch_code: site?.branch_code || null };
}

function revision(rows) {
  return rows.map(r => r.revision).join(',');
}

export async function readFence(db, tenant, branch, sites) {
  if (branch !== '*' && !sites.some(b => b.branch_code === branch)) throw new Error('Check work location mapping.');
  const policies = () => checked(db.from('attendance_geofence_policies').select('branch_code,settings,revision')
    .eq('tenant_id', tenant).order('branch_code').limit(1000));
  const rows = await policies();
  let query = db.from('attendance_geofence_locations').select('*').eq('tenant_id', tenant).is('archived_at', null);
  if (branch !== '*') query = query.eq('branch_code', branch);
  const locations = await checked(query.order('id').limit(1000));
  if (rows.length >= 1000 || locations.length >= 1000) throw new Error('Incomplete policy list. Contact admin.');
  const specific = rows.find(r => r.branch_code === branch);
  const base = specific || rows.find(r => r.branch_code === '*');
  const geofence_locations = locations.map(loc => ({
    ...loc, branch_name: sites.find(b => b.branch_code === loc.branch_code)?.branch_name || loc.branch_code
  }));
  return { ...validateSettings(base?.settings || {}), geofence_locations, revision: revision(rows),
    configured: Boolean(base), inherited: !specific && !!base, branch_code: branch };
}

// Read once per workspace for the staff list. Keep GPS coordinates and addresses server-side.
export async function tenantFenceDirectory(db, tenant) {
  const sites = await tenantSites(db, tenant);
  const [policies, locations] = await Promise.all([
    checked(db.from('attendance_geofence_policies').select('branch_code,settings').eq('tenant_id', tenant).limit(1000)),
    checked(db.from('attendance_geofence_locations').select('branch_code,radius_meters,is_active')
      .eq('tenant_id', tenant).is('archived_at', null).limit(1000))
  ]);
  if (policies.length >= 1000 || locations.length >= 1000) throw new Error('Incomplete policy list.');
  const settings = new Map(policies.map(row => [row.branch_code, validateSettings(row.settings || {})]));
  const radii = new Map();
  for (const { branch_code, radius_meters, is_active } of locations) {
    if (is_active === false) continue;
    if (!radii.has(branch_code)) radii.set(branch_code, new Set());
    radii.get(branch_code).add(radius_meters);
  }
  return sites.map(({ tenant_code, branch_code, branch_name, custom_code, legacy_code }) => {
    const policy = settings.get(branch_code) ?? settings.get('*');
    return {
      tenant_code, branch_code, branch_name, custom_code, legacy_code,
      policy: policy ? {
        enabled: policy.enable_geofence, mode: policy.geofence_mode,
        hybridAction: policy.hybrid_action, appliesTo: policy.applies_to,
        radii: [...(radii.get(branch_code) || [])].sort((a, b) => a - b)
      } : null
    };
  });
}

export async function saveFence(db, tenant, branch, sites, input, actor) {
  if (!Array.isArray(input?.geofence_locations) || typeof input.revision !== 'string') throw new Error('Refresh settings first.');
  const settings = validateSettings(input);
  const locations = input.geofence_locations.map(loc => {
    validateCampus(loc);
    const site = resolveSite(sites, loc.branch_code || loc.branch_name);
    if (!site || (branch !== '*' && site.branch_code !== branch)) throw new Error('Select an authorized branch for each campus.');
    if (!loc.id || !/^[\w-]{1,100}$/.test(loc.id)) throw new Error('Invalid campus identifier.');
    return { id: loc.id, branch_code: site.branch_code, name: loc.name.trim(), latitude: loc.latitude,
      longitude: loc.longitude, radius_meters: loc.radius_meters, is_active: loc.is_active !== false,
      address: String(loc.address || '').trim() };
  });
  if (locations.length >= 1000) throw new Error('Campus list too large.');
  await checked(db.rpc('save_attendance_geofence', { p_tenant: tenant, p_branch: branch, p_locations: locations,
    p_settings: settings, p_actor: actor, p_revision: input.revision }));
  return readFence(db, tenant, branch, sites);
}

export async function employeeFence(db, actor, legacy) {
  const mode = actor.attendance_working_mode;
  const tracking = actor.tracking_policy || actor.module_access?.tracking_policy || 'PUNCH_ONLY';
  if (tracking === 'ATTENDANCE_ONLY' || mode === 'FIELD') return { mode, tracking, policy: validateSettings({}) };
  // Legacy profiles stay on their existing rules until explicitly enrolled.
  if (!mode) return { mode: 'OFFICE', tracking, legacy: true, policy: legacy || {} };
  const tenant = actor.tenant_id || actor.module_access?._tenantId;
  const sites = await tenantSites(db, tenant);
  const work = actor.work_location_branch_code || actor.work_location_name || actor.module_access?.work_location_name;
  const site = resolveSite(sites, work || actor.branch_name || actor.module_access?.branch_name || actor.company);
  if (!site) throw new Error('Work location is unmapped. Contact your admin.');
  const policy = await readFence(db, tenant, site.branch_code, sites);
  if (!policy.configured) throw new Error('Configure the work plant or workspace geofence policy first.');
  return { mode, tracking, policy };
}
