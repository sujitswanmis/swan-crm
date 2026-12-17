import { getSubItemPermissions } from '@/utils/permissionUtils';
import { NextResponse } from 'next/server';
import {
  DEFAULT_SWAN_TENANT_ID,
  getOptionalAuthenticatedUser,
  SUPUJA_TENANT_ID,
  UUID_RE,
} from '@/lib/serverAuthGuard';
import { createHandoverSignToken } from '@/lib/complianceHandoverToken';
import { extractLatestSignatureMetaFromLogs, formatEmployeeDisplay } from '@/lib/complianceAssets';

export const dynamic = 'force-dynamic';

const STORAGE_BUCKET = 'compliance_asset_docs';

function normEmail(v) {
  return String(v || '').trim().toLowerCase();
}

function normCode(v) {
  return String(v || '').trim().toUpperCase();
}

function isAssetAssignedToActor(asset, actorIds) {
  if (!asset) return false;
  if (actorIds.userId && asset.assigned_user_id) return String(asset.assigned_user_id) === actorIds.userId;
  if (!asset.assigned_user_id && actorIds.legacyCode && normCode(asset.assigned_emp_code) === actorIds.legacyCode) return true;
  if (actorIds.empCode && asset.assigned_emp_code && normCode(asset.assigned_emp_code) === actorIds.empCode) return true;
  if (actorIds.email && asset.assigned_email && normEmail(asset.assigned_email) === actorIds.email) return true;
  return false;
}

function isAssetPoolEligibleForHandover(asset) {
  if (!asset) return false;
  const st = String(asset.status || '').toUpperCase();
  if (['AVAILABLE', 'RETIRED', 'LOST', 'INACTIVE', 'SAFE_CUSTODY', 'DEREGISTERED'].includes(st)) return false;
  return Boolean(asset.assigned_user_id || asset.assigned_emp_code || asset.assigned_emp_name);
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const auth = await getOptionalAuthenticatedUser({ allowCustomer: false });
    if (!auth?.user?.id || auth.isCustomer) {
      return NextResponse.json(
        { success: false, error: 'Please sign in with an active workplace account.' },
        { status: 401 }
      );
    }

    const db = auth.adminClient;
    let tenantId = auth.tenantId;
    const requestedTenantId = body?.requestedTenantId;
    if (auth.isMaster && requestedTenantId && UUID_RE.test(String(requestedTenantId).trim())) {
      tenantId = String(requestedTenantId).trim();
    }

    const isHqOrDefault = tenantId === DEFAULT_SWAN_TENANT_ID || tenantId === SUPUJA_TENANT_ID;
    if (!auth.isMaster && !isHqOrDefault) {
      const { data: ent } = await db
        .from('tenant_entitlements')
        .select('is_enabled')
        .eq('tenant_id', tenantId)
        .eq('module_key', 'COMPLIANCE_ASSETS')
        .maybeSingle();
      if (!ent || ent.is_enabled !== true) {
        return NextResponse.json(
          { success: false, error: 'Compliance Vault & Company Assets add-on is not enabled.' },
          { status: 403 }
        );
      }
    }

    const validIds = Array.from(
      new Set((Array.isArray(body?.assetIds) ? body.assetIds : []).filter((id) => UUID_RE.test(String(id))))
    );
    if (validIds.length === 0) {
      return NextResponse.json({
        success: true,
        meta: {},
        urls: { issuerUrl: '', employeeUrl: '', photoUrl: '' },
        tempLink: null,
      });
    }

    const moduleAccess = auth.roleRow?.module_access || {};
    const mod = moduleAccess?.compliance_assets;
    const isPrivileged = auth.isMaster || auth.isAdmin;
    const section = getSubItemPermissions(moduleAccess, auth.roleRow?.role, 'compliance_assets', 'asset_custody');
    const canWrite = isPrivileged || mod === true || (mod?.view && section.view && (section.add || section.edit));
    const actorIds = {
      userId: String(auth.user.id),
      empCode: normCode(auth.roleRow?.emp_id) || normCode(auth.roleRow?.emp_code),
      legacyCode: normCode(auth.roleRow?.emp_code),
      email: normEmail(auth.user.email || auth.roleRow?.email || auth.roleRow?.emp_official_mail_id),
    };

    const { data: rows, error: fErr } = await db
      .from('company_assets')
      .select('id, asset_tag, status, assigned_user_id, assigned_emp_code, assigned_email, assigned_emp_name')
      .eq('tenant_id', tenantId)
      .in('id', validIds);
    if (fErr) throw fErr;
    if (rows?.length !== validIds.length) {
      return NextResponse.json({ success: false, error: 'Selected asset(s) not found.' }, { status: 404 });
    }
    if (!canWrite && !rows.every((r) => isAssetAssignedToActor(r, actorIds))) {
      return NextResponse.json(
        { success: false, error: 'You do not have permission to view signatures for this asset.' },
        { status: 403 }
      );
    }

    const includeSignatures = body?.includeSignatures !== false;
    const includeTempLink = body?.includeTempLink !== false;
    const receiptMode = body?.receiptMode === 'return' ? 'return' : 'handover';

    let meta = {};
    let urls = { issuerUrl: '', employeeUrl: '', photoUrl: '' };
    if (includeSignatures) {
      const { data: logs, error: lErr } = await db
        .from('asset_custody_logs')
        .select('asset_id, action_type, handover_photo_path, created_at')
        .eq('tenant_id', tenantId)
        .in('asset_id', validIds)
        .order('created_at', { ascending: false })
        .limit(100);
      if (lErr) throw lErr;

      meta = extractLatestSignatureMetaFromLogs(logs || [], validIds, receiptMode);
      const rawPaths = [meta.issuerSignPath, meta.employeeSignPath, meta.photoPath]
        .map((p) => String(p || '').trim())
        .filter((p) => p && p.startsWith(`${tenantId}/`));
      const uniquePaths = Array.from(new Set(rawPaths));

      if (uniquePaths.length > 0) {
        const { data: signedList, error: sErr } = await db.storage
          .from(STORAGE_BUCKET)
          .createSignedUrls(uniquePaths, 600);
        if (!sErr && Array.isArray(signedList)) {
          const urlMap = {};
          for (const item of signedList) {
            if (item?.path && item?.signedUrl) urlMap[item.path] = item.signedUrl;
          }
          urls = {
            issuerUrl: urlMap[meta.issuerSignPath] || '',
            employeeUrl: urlMap[meta.employeeSignPath] || '',
            photoUrl: urlMap[meta.photoPath] || '',
          };
        }
      }
    }

    let tempLink = null;
    let holder = null;
    let poolBlockedReason = '';
    if (includeTempLink) {
      if (receiptMode === 'handover' && !rows.every(isAssetPoolEligibleForHandover)) {
        poolBlockedReason = 'Asset abhi Company Pool me hai (unassigned). Handover Sign se pehle Issue & Custody se employee ko Issue karein.';
      } else {
        const originHeader = request.headers?.get('origin') || '';
        const cleanOrigin = String(body?.origin || originHeader || '').trim().replace(/\/+$/, '');
        // Return receipts describe the previous holder, even after the asset is reissued.
        let empCode = body?.empCode || rows[0]?.assigned_emp_code || '';
        let empName = body?.empName || rows[0]?.assigned_emp_name || '';
        if (receiptMode === 'handover' && rows[0].assigned_user_id) {
          const { data: user, error } = await db.from('user_roles')
            .select('emp_id, emp_code, emp_name')
            .eq('tenant_id', tenantId).eq('user_id', rows[0].assigned_user_id).maybeSingle();
          if (error) throw error;
          empCode = String(user?.emp_id ?? '').trim() || String(user?.emp_code ?? '').trim() || empCode;
          if (user?.emp_name) {
            const name = user.emp_name.trim();
            const label = String(user.emp_id ?? '').trim() ? name.replace(/\s+[-–]\s+\d{3,10}$/, '') : name;
            empName = formatEmployeeDisplay(label, empCode, 'clean_name');
          }
        }
        holder = { empCode, empName };
        const { token, expiresAt } = createHandoverSignToken({
          tenantId,
          assetIds: validIds,
          empCode,
          empName,
          ttlHours: body?.expiresHours ?? 24,
          allowIssuerSign: Boolean(canWrite && body?.allowIssuerSign !== false),
          mode: receiptMode,
        });
        const relPath = `/sign-handover?t=${encodeURIComponent(token)}`;
        tempLink = {
          token,
          path: relPath,
          url: cleanOrigin ? `${cleanOrigin}${relPath}` : relPath,
          expiresAt,
          allowIssuerSign: Boolean(canWrite && body?.allowIssuerSign !== false),
        };
      }
    }

    return NextResponse.json({
      success: true,
      meta,
      urls,
      holder,
      tempLink,
      poolBlockedReason,
    });
  } catch (err) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load handover bundle.' },
      { status: 500 }
    );
  }
}
