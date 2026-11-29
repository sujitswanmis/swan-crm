import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getModulePermissions, getSubItemPermissions } from '../src/utils/permissionUtils.js';
import { ROLE_PRESETS } from '../src/components/UserManagement/utils/rolePresets.js';

const SUB_TABS = ['dashboard', 'locations', 'assignments', 'targets'];

// 1. Strict Default-Deny in permissionUtils.js
{
  // Admin & Master Admin get full access
  for (const role of ['admin', 'master_admin']) {
    const modPerm = getModulePermissions({}, role, 'sales_target_locations');
    assert.equal(modPerm.view, true, `${role} should view sales_target_locations`);
    for (const sub of SUB_TABS) {
      assert.equal(getSubItemPermissions({}, role, 'sales_target_locations', sub).view, true, `${role} should view ${sub}`);
    }
  }

  // Non-admin with empty / unset / manager-like object without view: true MUST be denied
  for (const role of ['telecaller', 'sales_executive', 'manager', 'hod', 'hr']) {
    assert.equal(getModulePermissions({}, role, 'sales_target_locations').view, false, `${role} unset denied`);
    assert.equal(
      getModulePermissions({ sales_target_locations: { is_manager: true } }, role, 'sales_target_locations').view,
      false,
      `${role} without view:true denied even with is_manager`
    );
    for (const sub of SUB_TABS) {
      assert.equal(
        getSubItemPermissions({ sales_target_locations: { view: true, is_manager: true } }, role, 'sales_target_locations', sub).view,
        false,
        `${role} must NOT inherit sub-tab ${sub} without explicit sub_items grant`
      );
    }
  }

  // Explicit opt-in grants ONLY the checked sub-tab
  const explicitAccess = {
    sales_target_locations: {
      view: true,
      add: true,
      edit: false,
      sub_items: {
        dashboard: { view: true },
        locations: { view: false }
      }
    }
  };
  assert.equal(getSubItemPermissions(explicitAccess, 'sales_executive', 'sales_target_locations', 'dashboard').view, true);
  assert.equal(getSubItemPermissions(explicitAccess, 'sales_executive', 'sales_target_locations', 'locations').view, false);
  assert.equal(getSubItemPermissions(explicitAccess, 'sales_executive', 'sales_target_locations', 'targets').view, false);
}

// 2. Role Presets Verification (Strictly Admin & Master Admin Only)
{
  assert.ok(ROLE_PRESETS.length > 0, 'ROLE_PRESETS should not be empty');
  for (const preset of ROLE_PRESETS) {
    const expected = ['master_admin', 'admin'].includes(preset.key);
    const stl = preset.presetData.sales_target_locations;
    assert.ok(stl, `Preset ${preset.key} must define sales_target_locations`);
    assert.equal(stl.view, expected, `Preset ${preset.key} view must be ${expected}`);
    for (const sub of SUB_TABS) {
      assert.equal(stl.sub_items?.[sub]?.view, expected, `Preset ${preset.key} sub-tab ${sub} must be ${expected}`);
    }
  }
}

// 3. 1:1 Sub-Tab Sync between modulesConfig.jsx and SalesTargetLocationsModule.jsx
{
  const modCfg = fs.readFileSync(path.resolve('src/config/modulesConfig.jsx'), 'utf8');
  const modUi = fs.readFileSync(path.resolve('src/components/SalesTargets/SalesTargetLocationsModule.jsx'), 'utf8');
  for (const sub of SUB_TABS) {
    assert.ok(modCfg.includes(`id: '${sub}'`), `modulesConfig.jsx must register ${sub}`);
    assert.ok(modUi.includes(`id: '${sub}'`), `SalesTargetLocationsModule.jsx must render ${sub}`);
  }
}

console.log('ALL sales-target-locations tests PASSED!');
