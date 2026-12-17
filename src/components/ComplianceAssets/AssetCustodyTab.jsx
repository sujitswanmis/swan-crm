'use client';

import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';

import React, { useState, useMemo } from 'react';
import { UserCheck, ArrowRightLeft, RotateCcw, CheckCircle2, QrCode, X, Users, Printer, ChevronDown, ChevronRight, AlertTriangle, Download, Upload, Plus, History, Camera, PenTool } from 'lucide-react';
import { exportAssetCustodyExcel } from './ComplianceAssetsExcelExport';
import { ASSET_STATUS_OPTIONS, formatEmployeeDisplay, formatINR, formatISTDate, formatISTDateTime, getAssetStatusMeta, getISTTodayISO, getPrioritizedAccessories } from '@/lib/complianceAssets';
import {
  acknowledgeAssetReceipt,
  acknowledgeMultipleAssets,
  issueMultipleAssets,
  recordAssetCustodyAction,
  returnMultipleAssets,
} from '@/app/actions/complianceAssets';
import EmployeeSearchPicker from './EmployeeSearchPicker';
import SignaturePadBox from './SignaturePadBox';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { STICKY_TH_BASE_STYLE, useComplianceTablePagination } from './useComplianceTableState';

function formatHolderNameDashId(name = '', empCode = '') {
  const code = String(empCode || '').trim();
  const baseClean = formatEmployeeDisplay(name, code, 'clean_name');
  const altMatch = String(baseClean || '').match(/^(.*?)\s*[-–]\s*(\d{3,10})$/);
  if (altMatch && code && altMatch[2] !== code) {
    return { label: `${altMatch[1].trim()} - ${code}`, mismatchCode: altMatch[2] };
  }
  return {
    label: code && baseClean && baseClean !== '—' ? `${baseClean} - ${code}` : (baseClean || code || 'Employee'),
    mismatchCode: '',
  };
}

function compressCustodyPhoto(file, maxWidth = 1100) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

const CUSTODY_MANAGE_DEFAULT_WIDTHS = {
  asset: 230,
  status: 120,
  emp: 215,
  issued: 165,
  actions: 220,
};
const CUSTODY_MANAGE_MIN_WIDTHS = {
  asset: 150,
  status: 90,
  emp: 140,
  issued: 120,
  actions: 160,
};

const CUSTODY_INNER_DEFAULT_WIDTHS = {
  tag: 190,
  cat: 160,
  acc: 115,
  issued: 145,
  actions: 230,
};
const CUSTODY_INNER_MIN_WIDTHS = {
  tag: 135,
  cat: 115,
  acc: 95,
  issued: 120,
  actions: 225,
};

const TRAIL_DEFAULT_WIDTHS = { ts: 165, action: 110, asset: 200, emp: 180, cond: 90, acc: 145, actor: 160 };
const TRAIL_MIN_WIDTHS = { ts: 125, action: 90, asset: 135, emp: 130, cond: 75, acc: 100, actor: 120 };

const inputStyle = {
  width: '100%',
  padding: '7px 10px',
  borderRadius: 8,
  border: '1px solid var(--spc-view-border, #cbd5e1)',
  fontSize: 13,
  background: 'var(--spc-view-surface, #fff)',
  color: 'var(--spc-view-ink, #0f172a)',
};

export default function AssetCustodyTab({
  tenantId,
  assets = [],
  myAssets = [],
  custodyLogs = [],
  employees = [],
  exitClearanceAlerts = [],
  initialExitFilter = false,
  isSelfOnly = false,
  canWrite = false,
  canExport = false,
  onOpenImport = null,
  onReload,
  onOpenQr,
  onOpenHistory = null,
  onOpenHolderReceipt,
  onToast,
}) {
  const holdingsView = useComplianceView('holdings');
  const deskView = useComplianceView('desk');
  const trailView = useComplianceView('trail');
  const [viewMode, setViewMode] = useState(() =>
    isSelfOnly ? 'mine' : (assets.some((a) => a.status === 'ASSIGNED') ? 'by_user' : 'manage')
  );
  const [search, setSearch] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [exitOnlyFilter, setExitOnlyFilter] = useState(() =>
    Boolean(initialExitFilter || (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('exitFilter') === '1'))
  );
  const [mySearch, setMySearch] = useState('');
  const [trailSearch, setTrailSearch] = useState('');
  const [trailActionFilter, setTrailActionFilter] = useState('ALL');
  const [expandOverrides, setExpandOverrides] = useState({});
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [actionModal, setActionModal] = useState(null); // { asset, actionType: 'ISSUE' | 'RETURN' | 'TRANSFER' | 'RETIRE' }
  const [bulkReturnGroup, setBulkReturnGroup] = useState(null);
  const [bulkIssueModal, setBulkIssueModal] = useState(false);
  const [bulkAssetSearch, setBulkAssetSearch] = useState('');
  const [bulkSelectedIds, setBulkSelectedIds] = useState([]);
  const [bulkCondition, setBulkCondition] = useState('');
  const [selectedEmp, setSelectedEmp] = useState(null);
  const [issuedDate, setIssuedDate] = useState(() => getISTTodayISO());
  const [conditionGrade, setConditionGrade] = useState('GOOD');
  const [accessories, setAccessories] = useState([]);
  const [returnStatus, setReturnStatus] = useState('AVAILABLE');
  const [remarks, setRemarks] = useState('');
  const [showCustodySign, setShowCustodySign] = useState(false);
  const [custodyReceiverSign, setCustodyReceiverSign] = useState('');
  const [custodyEmpSign, setCustodyEmpSign] = useState('');
  const [custodyPhoto, setCustodyPhoto] = useState('');
  const [saving, setSaving] = useState(false);

  const assetById = useMemo(() => new Map((assets || []).map((a) => [a.id, a])), [assets]);

  const exitAssetMap = useMemo(
    () => new Map((exitClearanceAlerts || []).filter((x) => x?.asset?.id).map((x) => [x.asset.id, x.employeeInfo || {}])),
    [exitClearanceAlerts]
  );

  const allHolderGroups = useMemo(() => {
    const map = new Map();
    for (const a of assets || []) {
      if (a.status !== 'ASSIGNED') continue;
      const code = String(a.assigned_emp_code || '').trim().toUpperCase();
      const uid = a.assigned_user_id ? String(a.assigned_user_id).trim() : '';
      const email = String(a.assigned_email || '').trim().toLowerCase();
      const empName = String(a.assigned_emp_name || '').trim();
      const groupKey = uid ? `uid:${uid}` : (code ? `code:${code}` : (email ? `email:${email}` : `name:${empName.toLowerCase()}`));
      if (!groupKey || groupKey === 'name:') continue;

      if (!map.has(groupKey)) {
        map.set(groupKey, {
          key: groupKey,
          emp_user_id: uid || null,
          emp_code: String(a.assigned_emp_code || '').trim(),
          emp_name: empName || code || email || 'Employee',
          emp_email: email,
          department: a.assigned_department || 'General',
          branch_name: a.branch_name || 'Head Office',
          assets: [],
          totalCost: 0,
          totalValue: 0,
          ackedCount: 0,
          pendingAckCount: 0,
          hasExitAlert: false,
          exitStatus: '',
        });
      }
      const g = map.get(groupKey);
      if (!g.emp_code && a.assigned_emp_code) g.emp_code = String(a.assigned_emp_code).trim();
      if (!g.emp_user_id && uid) g.emp_user_id = uid;
      if (!g.emp_email && email) g.emp_email = email;
      g.assets.push(a);
      g.totalCost += Number(a.purchase_cost || 0);
      g.totalValue += Number(a.current_value ?? a.purchase_cost ?? 0);
      if (a.acknowledged_at) g.ackedCount += 1;
      else g.pendingAckCount += 1;
      const exitInfo = exitAssetMap.get(a.id);
      if (exitInfo) {
        g.hasExitAlert = true;
        if (!g.exitStatus && exitInfo.emp_status) g.exitStatus = exitInfo.emp_status;
      }
    }

    return Array.from(map.values()).sort((a, b) => Number(b.hasExitAlert) - Number(a.hasExitAlert) || b.assets.length - a.assets.length || a.emp_name.localeCompare(b.emp_name));
  }, [assets, exitAssetMap]);

  const exitRecoveryHoldersCount = useMemo(
    () => allHolderGroups.filter((g) => g.hasExitAlert).length,
    [allHolderGroups]
  );

  const holderGroups = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return allHolderGroups.filter((g) => {
      if (exitOnlyFilter && !g.hasExitAlert) return false;
      if (!q) return true;
      return (
        String(g.emp_code || '').toLowerCase().includes(q) ||
        String(g.emp_name || '').toLowerCase().includes(q) ||
        String(g.department || '').toLowerCase().includes(q) ||
        g.assets.some((a) =>
          String(a.asset_tag || '').toLowerCase().includes(q) ||
          String(a.asset_name || '').toLowerCase().includes(q) ||
          String(a.serial_or_imei || a.registration_no || '').toLowerCase().includes(q)
        )
      );
    });
  }, [allHolderGroups, exitOnlyFilter, userSearch]);

  const toggleGroupExpand = (key, currentExpanded) => {
    setExpandOverrides((prev) => ({
      ...prev,
      [key]: !currentExpanded,
    }));
  };

  const filteredAllocationAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assets
      .filter((a) => a.status !== 'RETIRED' && a.status !== 'DEREGISTERED')
      .filter((a) => {
        if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
        if (!q) return true;
        return (
          String(a.asset_tag || '').toLowerCase().includes(q) ||
          String(a.asset_name || '').toLowerCase().includes(q) ||
          String(a.asset_category || '').toLowerCase().includes(q) ||
          String(a.serial_or_imei || a.registration_no || '').toLowerCase().includes(q) ||
          String(a.assigned_emp_name || '').toLowerCase().includes(q) ||
          String(a.assigned_emp_code || '').toLowerCase().includes(q) ||
          String(a.branch_name || '').toLowerCase().includes(q)
        );
      });
  }, [assets, search, statusFilter]);

  const filteredMyAssets = useMemo(() => {
    const q = mySearch.trim().toLowerCase();
    if (!q) return myAssets || [];
    return (myAssets || []).filter((a) =>
      String(a.asset_tag || '').toLowerCase().includes(q) ||
      String(a.asset_name || '').toLowerCase().includes(q) ||
      String(a.asset_category || '').toLowerCase().includes(q) ||
      String(a.serial_or_imei || a.registration_no || '').toLowerCase().includes(q)
    );
  }, [myAssets, mySearch]);

  const filteredTrailLogs = useMemo(() => {
    const q = trailSearch.trim().toLowerCase();
    return (custodyLogs || []).filter((log) => {
      if (trailActionFilter !== 'ALL' && log.action_type !== trailActionFilter) return false;
      if (!q) return true;
      const assetObj = assetById.get(log.asset_id);
      return (
        String(log.emp_name || '').toLowerCase().includes(q) ||
        String(log.emp_code || '').toLowerCase().includes(q) ||
        String(log.actor_name || '').toLowerCase().includes(q) ||
        String(log.remarks || '').toLowerCase().includes(q) ||
        String(assetObj?.asset_tag || '').toLowerCase().includes(q) ||
        String(assetObj?.asset_name || '').toLowerCase().includes(q)
      );
    });
  }, [custodyLogs, trailSearch, trailActionFilter, assetById]);

  const myPag = useComplianceTablePagination(filteredMyAssets, `mine|${mySearch}`, 12);
  const trailPag = useComplianceTablePagination(filteredTrailLogs, `trail|${trailSearch}|${trailActionFilter}`);
  const trailResize = useTableColumnResize('crm_comp_custody_trail_widths', TRAIL_DEFAULT_WIDTHS, TRAIL_MIN_WIDTHS);
  const trailTotalMinWidth = Object.values(trailResize.colWidths).reduce((sum, w) => sum + (Number(w) || 110), 0);

  const holderPag = useComplianceTablePagination(holderGroups, `by_user|${userSearch}|${exitOnlyFilter ? 'exit' : 'all'}`);
  const managePag = useComplianceTablePagination(filteredAllocationAssets, `manage|${search}|${statusFilter}`);
  const manageResize = useTableColumnResize(
    'crm_comp_custody_manage_widths',
    CUSTODY_MANAGE_DEFAULT_WIDTHS,
    CUSTODY_MANAGE_MIN_WIDTHS
  );
  const innerResize = useTableColumnResize(
    'crm_comp_custody_inner_widths_v2',
    CUSTODY_INNER_DEFAULT_WIDTHS,
    CUSTODY_INNER_MIN_WIDTHS
  );
  const manageTotalMinWidth = Object.values(manageResize.colWidths).reduce((sum, w) => sum + (Number(w) || 120), 0);
  const innerTotalMinWidth = Object.values(innerResize.colWidths).reduce((sum, w) => sum + (Number(w) || 120), 0);

  const openBulkIssueModal = () => {
    setSelectedEmp(null);
    setIssuedDate(getISTTodayISO());
    setBulkSelectedIds([]);
    setBulkAssetSearch('');
    setBulkCondition('');
    setRemarks('');
    setBulkIssueModal(true);
  };

  const bulkEligibleAssets = useMemo(() => {
    const q = bulkAssetSearch.trim().toLowerCase();
    return (assets || [])
      .filter((a) => !['RETIRED', 'LOST', 'DEREGISTERED'].includes(a.status))
      .filter((a) => {
        if (!q) return true;
        return (
          String(a.asset_tag || '').toLowerCase().includes(q) ||
          String(a.asset_name || '').toLowerCase().includes(q) ||
          String(a.asset_category || '').toLowerCase().includes(q) ||
          String(a.serial_or_imei || a.registration_no || '').toLowerCase().includes(q) ||
          String(a.branch_name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const aAvail = a.status === 'AVAILABLE' ? 0 : 1;
        const bAvail = b.status === 'AVAILABLE' ? 0 : 1;
        if (aAvail !== bAvail) return aAvail - bAvail;
        return String(a.asset_tag || '').localeCompare(String(b.asset_tag || ''));
      });
  }, [assets, bulkAssetSearch]);

  const handleBulkIssueSubmit = async (e) => {
    e.preventDefault();
    if (!selectedEmp) {
      onToast('Please select an employee by Emp ID / Name.', 'error');
      return;
    }
    if (bulkSelectedIds.length === 0) {
      onToast('Select at least one asset to issue.', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await issueMultipleAssets({
        assetIds: bulkSelectedIds,
        empUserId: selectedEmp.user_id || null,
        empEmail: selectedEmp.email || '',
        empName: selectedEmp.emp_name || '',
        empCode: selectedEmp.emp_code || '',
        department: selectedEmp.department || '',
        conditionGrade: bulkCondition,
        issuedAt: issuedDate,
        remarks,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        onToast(`Issued ${res.count} asset(s) to ${selectedEmp.emp_name}.`, 'success');
        setBulkIssueModal(false);
        await onReload();
      } else {
        onToast(res.error || 'Bulk issue failed.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const resetCustodySignDrafts = () => {
    setShowCustodySign(false);
    setCustodyReceiverSign('');
    setCustodyEmpSign('');
    setCustodyPhoto('');
  };

  const openCustodyModal = (asset, actionType) => {
    setActionModal({ asset, actionType });
    setSelectedEmp(null);
    setIssuedDate(getISTTodayISO());
    setConditionGrade(asset.condition_grade || 'GOOD');
    setAccessories(Array.isArray(asset.accessories_json) ? asset.accessories_json : []);
    setReturnStatus('AVAILABLE');
    setRemarks('');
    resetCustodySignDrafts();
  };

  const toggleAccessory = (acc) => {
    setAccessories((prev) => (prev.includes(acc) ? prev.filter((x) => x !== acc) : [...prev, acc]));
  };

  const handleCustodyPhotoSelect = async (file) => {
    if (!file) return;
    try {
      const compressed = await compressCustodyPhoto(file);
      setCustodyPhoto(compressed);
    } catch (err) {
      onToast?.(err?.message || 'Could not process condition photo.', 'error');
    }
  };

  const submitCustodyAction = async ({ openQrAfter = false } = {}) => {
    if (!actionModal) return;
    const isAssignAction = actionModal.actionType === 'ISSUE' || actionModal.actionType === 'TRANSFER';
    const emp = selectedEmp;
    if (isAssignAction && !emp) {
      onToast('Please select an employee by Emp ID / Name.', 'error');
      return;
    }
    const targetAsset = actionModal.asset;
    const currentActionType = actionModal.actionType;
    setSaving(true);
    try {
      const res = await recordAssetCustodyAction({
        assetId: targetAsset.id,
        actionType: currentActionType,
        empUserId: emp?.user_id || null,
        empEmail: emp?.email || '',
        empName: emp?.emp_name || '',
        empCode: emp?.emp_code || '',
        department: emp?.department || '',
        conditionGrade,
        accessories,
        nextStatusAfterReturn: returnStatus,
        issuedAt: isAssignAction ? issuedDate : null,
        remarks,
        issuerSignDataUrl: custodyReceiverSign,
        employeeSignDataUrl: custodyEmpSign,
        photoDataUrl: custodyPhoto,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        const verb = currentActionType === 'RETURN'
          ? 'returned to pool'
          : currentActionType === 'RETIRE'
            ? 'retired from service'
            : currentActionType === 'TRANSFER'
              ? `transferred to ${emp.emp_name}`
              : `issued to ${emp.emp_name}`;
        onToast(`Asset ${targetAsset.asset_tag} ${verb}.`, 'success');
        setActionModal(null);
        resetCustodySignDrafts();
        await onReload();
        if (openQrAfter && onOpenQr) {
          if (currentActionType === 'RETURN') {
            onOpenQr(res.asset || targetAsset, {
              receiptMode: 'return',
              autoOpenSign: true,
              returnContext: {
                empName: res.previousHolder?.empName || targetAsset.assigned_emp_name || '',
                empCode: res.previousHolder?.empCode || targetAsset.assigned_emp_code || '',
                empEmail: res.previousHolder?.email || targetAsset.assigned_email || '',
                department: res.previousHolder?.department || targetAsset.assigned_department || '',
                returnedAt: new Date().toISOString(),
              },
            });
          } else if (currentActionType === 'ISSUE' || currentActionType === 'TRANSFER') {
            onOpenQr(res.asset || targetAsset, { receiptMode: 'handover', autoOpenSign: true });
          }
        }
      } else {
        onToast(res.error || 'Custody update failed.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCustodySubmit = async (e) => {
    e.preventDefault();
    await submitCustodyAction({ openQrAfter: false });
  };

  const submitBulkReturn = async ({ openQrAfter = false } = {}) => {
    if (!bulkReturnGroup) return;
    const snapshotGroup = bulkReturnGroup;
    setSaving(true);
    try {
      const res = await returnMultipleAssets({
        assetIds: snapshotGroup.assets.map((a) => a.id),
        nextStatusAfterReturn: returnStatus,
        conditionGrade,
        remarks: remarks || `Bulk return from ${snapshotGroup.emp_name}`,
        issuerSignDataUrl: custodyReceiverSign,
        employeeSignDataUrl: custodyEmpSign,
        photoDataUrl: custodyPhoto,
        requestedTenantId: tenantId,
      });
      if (res.success) {
        onToast(`Returned ${res.count} asset(s) from ${snapshotGroup.emp_name}.`, 'success');
        setBulkReturnGroup(null);
        resetCustodySignDrafts();
        await onReload();
        if (openQrAfter && onOpenHolderReceipt) {
          onOpenHolderReceipt(
            {
              ...snapshotGroup,
              emp_code: res.previousHolder?.empCode || snapshotGroup.emp_code,
              emp_name: res.previousHolder?.empName || snapshotGroup.emp_name,
              receiptMode: 'return',
            },
            { receiptMode: 'return', autoOpenSign: true }
          );
        }
      } else {
        onToast(res.error || 'Bulk return failed.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleBulkReturnSubmit = async (e) => {
    e.preventDefault();
    await submitBulkReturn({ openQrAfter: false });
  };

  const handleAcknowledge = async (asset) => {
    const res = await acknowledgeAssetReceipt(asset.id, tenantId);
    if (res.success) {
      onToast(`Acknowledged receipt of ${asset.asset_tag} (${asset.asset_name}).`, 'success');
      await onReload();
    } else {
      onToast(res.error || 'Acknowledgement failed.', 'error');
    }
  };

  const handleAcknowledgeAll = async () => {
    const pendingIds = myAssets.filter((a) => !a.acknowledged_at).map((a) => a.id);
    if (pendingIds.length === 0) return;
    setSaving(true);
    try {
      const res = await acknowledgeMultipleAssets(pendingIds, tenantId);
      if (res.success) {
        onToast(`Acknowledged receipt of ${res.count} pending asset(s).`, 'success');
        await onReload();
      } else {
        onToast(res.error || 'Bulk acknowledgement failed.', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const pendingMyCount = myAssets.filter((a) => !a.acknowledged_at).length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* View Switcher */}
      <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {!isSelfOnly && (
          <>
            <button
              type="button"
              onClick={() => setViewMode('by_user')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, border: viewMode === 'by_user' ? '1px solid #0f766e' : '1px solid var(--spc-view-border, #cbd5e1)', background: viewMode === 'by_user' ? '#f0fdfa' : 'transparent', color: viewMode === 'by_user' ? '#0f766e' : 'var(--spc-view-ink, #334155)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              <Users size={14} /> By Employee ({holderGroups.length} Holders)
            </button>
            <button
              type="button"
              onClick={() => setViewMode('manage')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, border: viewMode === 'manage' ? '1px solid #0f766e' : '1px solid var(--spc-view-border, #cbd5e1)', background: viewMode === 'manage' ? '#f0fdfa' : 'transparent', color: viewMode === 'manage' ? '#0f766e' : 'var(--spc-view-ink, #334155)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              <ArrowRightLeft size={14} /> Asset-Wise Desk ({assets.filter((a) => a.status !== 'RETIRED' && a.status !== 'DEREGISTERED').length})
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => setViewMode('mine')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 8, border: viewMode === 'mine' ? '1px solid #0f766e' : '1px solid var(--spc-view-border, #cbd5e1)', background: viewMode === 'mine' ? '#f0fdfa' : 'transparent', color: viewMode === 'mine' ? '#0f766e' : 'var(--spc-view-ink, #334155)', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
        >
          <UserCheck size={14} /> My Issued Assets ({myAssets.length})
        </button>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginLeft: 'auto', alignItems: 'center' }}>
          {canExport && (
            <button
              type="button"
              onClick={async () => {
                await exportAssetCustodyExcel({
                  holderGroups,
                  assets,
                  custodyLogs,
                  myAssets,
                  isSelfOnly: Boolean(isSelfOnly || viewMode === 'mine'),
                });
                onToast('Exported Custody Report to Excel.', 'success');
              }}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'transparent', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}
            >
              <Download size={14} /> Export Excel
            </button>
          )}
          {canWrite && !isSelfOnly && (
            <button
              type="button"
              onClick={openBulkIssueModal}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              <Plus size={14} /> Issue Multiple Assets
            </button>
          )}
          {canWrite && !isSelfOnly && onOpenImport && (
            <button
              type="button"
              onClick={onOpenImport}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
            >
              <Upload size={14} /> Bulk Issue / Return (Excel)
            </button>
          )}
        </div>
      </div>

      {viewMode === 'mine' ? (
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Company Assets Currently Issued To You ({myAssets.length})</h3>
              {myAssets.length > 0 && (
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  Total Value: {formatINR(myAssets.reduce((s, a) => s + Number(a.current_value ?? a.purchase_cost ?? 0), 0))} · Pending Ack: {pendingMyCount}
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                value={mySearch}
                onChange={(e) => setMySearch(e.target.value)}
                placeholder="Search my assets..."
                style={{ ...inputStyle, width: 190 }}
              />
              {pendingMyCount > 1 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleAcknowledgeAll}
                  style={{ padding: '7px 13px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                >
                  {saving ? 'Acknowledging...' : `Acknowledge All Pending (${pendingMyCount})`}
                </button>
              )}
            </div>
          </div>
          {filteredMyAssets.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>No company assets currently assigned to your Emp ID.</div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: 12 }}>
                {myPag.visibleRows.map((a) => (
                <div key={a.id} style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, padding: 14 }}>
                  <div style={{ fontWeight: 800, color: '#2563eb', fontSize: 13 }}>{a.asset_tag}</div>
                  <div style={{ fontWeight: 700, fontSize: 15, marginTop: 2 }}>{a.asset_name}</div>
                  <div style={{ fontSize: 11, color: '#64748b', marginTop: 4 }}>
                    {a.asset_category} · S/N: {a.serial_or_imei || a.registration_no || '—'} · Issued {formatISTDate(a.assigned_at)}
                  </div>
                  {Array.isArray(a.accessories_json) && a.accessories_json.length > 0 && (
                    <div style={{ fontSize: 10, color: '#475569', marginTop: 4 }}>
                      Accessories: {a.accessories_json.join(', ')}
                    </div>
                  )}
                  <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {a.acknowledged_at ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: '#15803d', background: '#dcfce7', padding: '4px 10px', borderRadius: 99 }}>
                        <CheckCircle2 size={12} /> Acknowledged ({formatISTDate(a.acknowledged_at)})
                      </span>
                    ) : (
                      <button type="button" onClick={() => handleAcknowledge(a)} style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                        Acknowledge Receipt
                      </button>
                    )}
                    {onOpenQr && (
                      <button type="button" onClick={() => onOpenQr(a)} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                        <QrCode size={12} /> Sign &amp; Receipt
                      </button>
                    )}
                  </div>
                </div>
              ))}
              </div>
              {filteredMyAssets.length > 0 && (
                <div style={{ marginTop: 12, border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
                  <StandardTablePagination
                    currentPage={myPag.currentPage}
                    totalRecords={myPag.totalRecords}
                    pageSize={myPag.pageSize}
                    onPageChange={myPag.onPageChange}
                    onPageSizeChange={myPag.onPageSizeChange}
                  />
                </div>
              )}
            </>
          )}
        </div>
      ) : viewMode === 'by_user' ? (
        <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>
                Employee-Wise Asset Holdings ({holderGroups.length} Employees)
              </h3>
              <div style={{ fontSize: 11, color: 'var(--spc-view-muted, #64748b)', marginTop: 2 }}>
                Grouped by Emp ID — ek employee ko issue kiye gaye saare items (2–15+) ek hi jagah dekhein, print karein, ya return karein.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {(exitRecoveryHoldersCount > 0 || exitOnlyFilter) && (
                <button
                  type="button"
                  onClick={() => setExitOnlyFilter((v) => !v)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '6px 11px',
                    borderRadius: 8,
                    border: exitOnlyFilter ? '1.5px solid #dc2626' : '1px solid #fca5a5',
                    background: exitOnlyFilter ? '#dc2626' : '#fef2f2',
                    color: exitOnlyFilter ? '#fff' : '#b91c1c',
                    fontSize: 11,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  <AlertTriangle size={12} /> Exit Recovery Due ({exitRecoveryHoldersCount})
                </button>
              )}
              <input
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search Emp ID, name, dept, or asset tag..."
                style={{ ...inputStyle, width: 230 }}
              />
              {holderPag.visibleRows.length > 0 && (() => {
                const defaultExp = holderPag.visibleRows.length <= 5;
                const allExpanded = holderPag.visibleRows.every((g) =>
                  Object.prototype.hasOwnProperty.call(expandOverrides, g.key) ? expandOverrides[g.key] : defaultExp
                );
                return (
                  <button
                    type="button"
                    onClick={() => {
                      const next = !allExpanded;
                      setExpandOverrides((prev) => {
                        const patch = { ...prev };
                        for (const g of holderPag.visibleRows) patch[g.key] = next;
                        return patch;
                      });
                    }}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '6px 10px', borderRadius: 8, border: '1px solid var(--spc-view-border, #cbd5e1)', background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #334155)', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                  >
                    {allExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                    {allExpanded ? 'Collapse All' : 'Expand All'}
                  </button>
                );
              })()}
              {holdingsView.toggle}
            </div>
          </div>

          {holderGroups.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--spc-view-muted, #64748b)', fontSize: 13 }}>
              No assigned assets found.{' '}
              <button
                type="button"
                onClick={() => setViewMode('manage')}
                style={{ color: '#0f766e', fontWeight: 700, background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}
              >
                Open Asset-Wise Desk to Issue Assets
              </button>
            </div>
          ) : (
            <div
              style={holdingsView.props.view === 'tiles'
                ? { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(420px, 1fr))', gap: 12, alignItems: 'start' }
                : { display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              {holderPag.visibleRows.map((g) => {
                const defaultExpanded = holderPag.visibleRows.length <= 5;
                const isExpanded = Object.prototype.hasOwnProperty.call(expandOverrides, g.key)
                  ? expandOverrides[g.key]
                  : defaultExpanded;
                const holderIdentity = formatHolderNameDashId(g.emp_name, g.emp_code);
                return (
                  <div
                    key={g.key}
                    style={{
                      border: g.hasExitAlert ? '1.5px solid #fca5a5' : '1px solid var(--spc-view-border, #e2e8f0)',
                      borderRadius: 10,
                      overflow: 'hidden',
                      background: g.hasExitAlert ? '#fef2f2' : 'var(--spc-view-bg, #f8fafc)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 10,
                        padding: '11px 14px',
                        background: g.hasExitAlert ? '#fee2e2' : 'var(--spc-view-surface, #fff)',
                        borderBottom: isExpanded ? '1px solid var(--spc-view-border, #e2e8f0)' : 'none',
                      }}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleGroupExpand(g.key, isExpanded)}
                        style={{ display: 'flex', alignItems: 'center', gap: 8, background: 'none', border: 'none', cursor: 'pointer', padding: 0, textAlign: 'left', color: 'inherit', flex: '1 1 280px', minWidth: 0 }}
                      >
                        {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: 14, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <span>{holderIdentity.label}</span>
                            {holderIdentity.mismatchCode && (
                              <span
                                title={`Saved name ends in ${holderIdentity.mismatchCode}. Verify employee ID ${g.emp_code} before issuing a receipt.`}
                                style={{ padding: '1px 6px', borderRadius: 6, background: '#fffbeb', border: '1px solid #f59e0b', color: '#92400e', fontSize: 10, fontWeight: 700 }}
                              >
                                Name ID: {holderIdentity.mismatchCode}
                              </span>
                            )}
                            {g.hasExitAlert && (
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 99, background: '#dc2626', color: '#fff', fontSize: 10, fontWeight: 800 }}>
                                <AlertTriangle size={11} /> Exit Clearance Due{g.exitStatus ? ` · ${g.exitStatus}` : ''}
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                            {g.department} · {g.branch_name} · Total Value: <strong>{formatINR(g.totalValue)}</strong> · Ack: <strong style={{ color: g.pendingAckCount > 0 ? '#b45309' : '#15803d' }}>{g.ackedCount} ✓ / {g.pendingAckCount} Pending</strong>
                          </div>
                          {!isExpanded && g.assets.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                              {g.assets.slice(0, 3).map((a) => (
                                <span key={a.id} style={{ fontSize: 10, padding: '1px 7px', borderRadius: 6, background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', fontWeight: 700 }}>
                                  {a.asset_tag} · {a.asset_name}{(a.serial_or_imei || a.registration_no) ? ` (${a.serial_or_imei || a.registration_no})` : ''}
                                </span>
                              ))}
                              {g.assets.length > 3 && (
                                <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 6, background: '#f1f5f9', color: '#475569', fontWeight: 700 }}>
                                  +{g.assets.length - 3} more
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </button>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ padding: '4px 10px', borderRadius: 99, background: '#dbeafe', color: '#1d4ed8', fontSize: 11, fontWeight: 800 }}>
                          {g.assets.length} {g.assets.length === 1 ? 'Item' : 'Items'}
                        </span>
                        {typeof onOpenHolderReceipt === 'function' && (
                          <button
                            type="button"
                            onClick={() => onOpenHolderReceipt(g)}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            <Printer size={12} /> {g.assets.length === 1 ? 'Sign / Receipt' : `Combined Receipt (${g.assets.length})`}
                          </button>
                        )}
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() => {
                              setReturnStatus('AVAILABLE');
                              setConditionGrade('GOOD');
                              setRemarks('');
                              resetCustodySignDrafts();
                              setBulkReturnGroup(g);
                            }}
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: '1px solid #dc2626', background: '#fef2f2', color: '#b91c1c', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                          >
                            <RotateCcw size={11} /> {g.assets.length === 1 ? 'Return' : `Return All (${g.assets.length})`}
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div style={holdingsView.props.view === 'tiles' ? { overflow: 'visible', background: 'var(--spc-view-surface, #fff)' } : { overflow: 'auto', maxHeight: 360, background: 'var(--spc-view-surface, #fff)' }}>
                        <MobileTableView {...holdingsView.props}>
                        <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: innerTotalMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                          <thead>
                            <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)', fontSize: 11 }}>
                              <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 12px', width: innerResize.colWidths.tag, minWidth: CUSTODY_INNER_MIN_WIDTHS.tag }}>
                                Asset Tag &amp; Name
                                <ColumnResizer colKey="tag" isResizing={innerResize.resizingCol === 'tag'} onResizeStart={innerResize.handleResizeStart} onReset={innerResize.resetColWidth} />
                              </th>
                              <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 12px', width: innerResize.colWidths.cat, minWidth: CUSTODY_INNER_MIN_WIDTHS.cat }}>
                                Category / Serial / SIM
                                <ColumnResizer colKey="cat" isResizing={innerResize.resizingCol === 'cat'} onResizeStart={innerResize.handleResizeStart} onReset={innerResize.resetColWidth} />
                              </th>
                              <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 12px', width: innerResize.colWidths.acc, minWidth: CUSTODY_INNER_MIN_WIDTHS.acc }}>
                                Accessories
                                <ColumnResizer colKey="acc" isResizing={innerResize.resizingCol === 'acc'} onResizeStart={innerResize.handleResizeStart} onReset={innerResize.resetColWidth} />
                              </th>
                              <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 12px', width: innerResize.colWidths.issued, minWidth: CUSTODY_INNER_MIN_WIDTHS.issued }}>
                                Issued &amp; Ack (IST)
                                <ColumnResizer colKey="issued" isResizing={innerResize.resizingCol === 'issued'} onResizeStart={innerResize.handleResizeStart} onReset={innerResize.resetColWidth} />
                              </th>
                              <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 12px', textAlign: 'right', minWidth: CUSTODY_INNER_MIN_WIDTHS.actions }}>
                                Item Actions
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {g.assets.map((a) => (
                              <tr key={a.id} style={{ borderBottom: '1px dashed var(--spc-view-border, #e2e8f0)' }}>
                                <td style={{ padding: '8px 12px' }}>
                                  <div style={{ fontWeight: 700, color: '#2563eb' }}>{a.asset_tag} <span style={{ color: 'var(--spc-view-ink, #0f172a)' }}>· {a.asset_name}</span></div>
                                  <div style={{ fontSize: 10, color: '#64748b' }}>{a.branch_name} · Val: {formatINR(a.current_value ?? a.purchase_cost)}</div>
                                </td>
                                <td style={{ padding: '8px 12px', fontSize: 11 }}>
                                  <div>{a.asset_category}</div>
                                  <div style={{ color: '#64748b' }}>{a.serial_or_imei || a.registration_no || '—'}</div>
                                </td>
                                <td style={{ padding: '8px 12px', fontSize: 11 }}>
                                  {Array.isArray(a.accessories_json) && a.accessories_json.length > 0 ? a.accessories_json.join(', ') : '—'}
                                </td>
                                <td style={{ padding: '8px 12px', fontSize: 11 }}>
                                  <div>{formatISTDateTime(a.assigned_at)}</div>
                                  <div style={{ fontSize: 10, fontWeight: 700, color: a.acknowledged_at ? '#15803d' : '#b45309' }}>
                                    {a.acknowledged_at ? `Ack ✓ (${formatISTDate(a.acknowledged_at)})` : 'Ack Pending'}
                                  </div>
                                </td>
                                <td style={{ padding: '8px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                                  <button type="button" onClick={() => onOpenQr(a)} title="Print QR Sticker & Receipt" style={{ padding: '4px 6px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 4 }}>
                                    <QrCode size={12} />
                                  </button>
                                  {onOpenHistory && (
                                    <button type="button" onClick={() => onOpenHistory(a)} title="Assignment History" style={{ padding: '4px 6px', borderRadius: 6, border: '1px solid #c7d2fe', background: '#eef2ff', color: '#3730a3', cursor: 'pointer', marginRight: 4 }}>
                                      <History size={12} />
                                    </button>
                                  )}
                                  {canWrite && (
                                    <>
                                      <button type="button" onClick={() => openCustodyModal(a, 'TRANSFER')} style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #4f46e5', background: '#eef2ff', color: '#3730a3', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 4 }}>
                                        Transfer
                                      </button>
                                      <button type="button" onClick={() => openCustodyModal(a, 'RETURN')} style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #dc2626', background: '#fef2f2', color: '#b91c1c', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                                        Return
                                      </button>
                                    </>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        </MobileTableView>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {holderGroups.length > 0 && (
            <div style={{ marginTop: 12, border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
              <StandardTablePagination
                currentPage={holderPag.currentPage}
                totalRecords={holderPag.totalRecords}
                pageSize={holderPag.pageSize}
                onPageChange={holderPag.onPageChange}
                onPageSizeChange={holderPag.onPageSizeChange}
              />
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Issue / Return Operations Table */}
          <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Active Asset Allocation & Return Control ({filteredAllocationAssets.length})</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search asset tag, name, employee..."
                  style={{ ...inputStyle, width: 210 }}
                />
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ ...inputStyle, width: 150 }}>
                  <option value="ALL">All Statuses</option>
                  {ASSET_STATUS_OPTIONS.filter((opt) => !['RETIRED', 'DEREGISTERED'].includes(opt.value)).map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </select>
                {deskView.toggle}
              </div>
            </div>
            <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
              <div style={deskView.props.view === 'tiles' ? { overflow: 'visible' } : { overflow: 'auto', maxHeight: 'calc(100vh - 330px)', minHeight: 200 }}>
                <MobileTableView {...deskView.props}>
                <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: manageTotalMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)' }}>
                      <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: manageResize.colWidths.asset, minWidth: CUSTODY_MANAGE_MIN_WIDTHS.asset }}>
                        Asset
                        <ColumnResizer colKey="asset" isResizing={manageResize.resizingCol === 'asset'} onResizeStart={manageResize.handleResizeStart} onReset={manageResize.resetColWidth} />
                      </th>
                      <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: manageResize.colWidths.status, minWidth: CUSTODY_MANAGE_MIN_WIDTHS.status }}>
                        Status
                        <ColumnResizer colKey="status" isResizing={manageResize.resizingCol === 'status'} onResizeStart={manageResize.handleResizeStart} onReset={manageResize.resetColWidth} />
                      </th>
                      <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: manageResize.colWidths.emp, minWidth: CUSTODY_MANAGE_MIN_WIDTHS.emp }}>
                        Assigned Employee
                        <ColumnResizer colKey="emp" isResizing={manageResize.resizingCol === 'emp'} onResizeStart={manageResize.handleResizeStart} onReset={manageResize.resetColWidth} />
                      </th>
                      <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', width: manageResize.colWidths.issued, minWidth: CUSTODY_MANAGE_MIN_WIDTHS.issued }}>
                        Issued Date / Ack
                        <ColumnResizer colKey="issued" isResizing={manageResize.resizingCol === 'issued'} onResizeStart={manageResize.handleResizeStart} onReset={manageResize.resetColWidth} />
                      </th>
                      <th style={{ ...STICKY_TH_BASE_STYLE, padding: '9px 10px', textAlign: 'right', minWidth: CUSTODY_MANAGE_MIN_WIDTHS.actions }}>
                        Custody Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {managePag.visibleRows.map((a) => (
                    <tr key={a.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                      <td style={{ padding: '9px 10px' }}>
                        <div style={{ fontWeight: 700 }}>{a.asset_tag} · {a.asset_name}</div>
                        <div style={{ fontSize: 11, color: '#64748b' }}>{a.asset_category} · {a.branch_name}</div>
                      </td>
                      <td style={{ padding: '9px 10px', fontWeight: 700 }}>{getAssetStatusMeta(a.status).shortLabel}</td>
                      <td style={{ padding: '9px 10px' }}>
                        <div>{a.assigned_emp_name ? `${formatEmployeeDisplay(a.assigned_emp_name, a.assigned_emp_code, 'name_code')} (${a.assigned_department || 'Staff'})` : 'Available in Pool'}</div>
                        {Array.isArray(a.accessories_json) && a.accessories_json.length > 0 && (
                          <div style={{ fontSize: 10, color: '#475569', marginTop: 2 }}>
                            Accessories: {a.accessories_json.join(', ')}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '9px 10px', fontSize: 11 }}>
                        {a.assigned_at ? (
                          <>
                            {formatISTDateTime(a.assigned_at)}{' '}
                            <span style={{ color: a.acknowledged_at ? '#15803d' : '#b45309', fontWeight: 700 }}>
                              · {a.acknowledged_at ? 'Ack ✓' : 'Ack Pending'}
                            </span>
                          </>
                        ) : '—'}
                      </td>
                      <td style={{ padding: '9px 10px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        <button type="button" onClick={() => onOpenQr(a)} title="Print Handover Receipt" style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', marginRight: 6 }}>
                          <QrCode size={12} />
                        </button>
                        {onOpenHistory && (
                          <button type="button" onClick={() => onOpenHistory(a)} title="Assignment History" style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid #c7d2fe', background: '#eef2ff', color: '#3730a3', cursor: 'pointer', marginRight: 6 }}>
                            <History size={12} />
                          </button>
                        )}
                        {canWrite && ['AVAILABLE', 'ACTIVE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY'].includes(a.status) && (
                          <button type="button" onClick={() => openCustodyModal(a, 'ISSUE')} style={{ padding: '5px 11px', borderRadius: 7, border: 'none', background: '#0f766e', color: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 6 }}>
                            Issue to Employee
                          </button>
                        )}
                        {canWrite && a.status === 'ASSIGNED' && (
                          <>
                            <button type="button" onClick={() => openCustodyModal(a, 'TRANSFER')} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid #4f46e5', background: '#eef2ff', color: '#3730a3', fontSize: 11, fontWeight: 700, cursor: 'pointer', marginRight: 6 }}>
                              Transfer
                            </button>
                            <button type="button" onClick={() => openCustodyModal(a, 'RETURN')} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 11px', borderRadius: 7, border: '1px solid #dc2626', background: '#fef2f2', color: '#b91c1c', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                              <RotateCcw size={11} /> Return Asset
                            </button>
                          </>
                        )}
                        {canWrite && ['AVAILABLE', 'ACTIVE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY', 'IN_REPAIR'].includes(a.status) && (
                          <button type="button" onClick={() => openCustodyModal(a, 'RETIRE')} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid #64748b', background: '#f1f5f9', color: '#334155', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                            Retire
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  </tbody>
                </table>
                </MobileTableView>
              </div>
              <StandardTablePagination
                currentPage={managePag.currentPage}
                totalRecords={managePag.totalRecords}
                pageSize={managePag.pageSize}
                onPageChange={managePag.onPageChange}
                onPageSizeChange={managePag.onPageSizeChange}
              />
            </div>
          </div>

          {/* Custody Timeline */}
          <div style={{ background: 'var(--spc-view-surface, #fff)', border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 12, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700 }}>Handover &amp; Return Trail ({filteredTrailLogs.length})</h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  value={trailSearch}
                  onChange={(e) => setTrailSearch(e.target.value)}
                  placeholder="Search asset, Emp ID, remarks..."
                  style={{ ...inputStyle, width: 205 }}
                />
                <select value={trailActionFilter} onChange={(e) => setTrailActionFilter(e.target.value)} style={{ ...inputStyle, width: 145 }}>
                  <option value="ALL">All Actions</option>
                  <option value="ISSUE">ISSUE</option>
                  <option value="TRANSFER">TRANSFER</option>
                  <option value="RETURN">RETURN</option>
                  <option value="ACKNOWLEDGE">ACKNOWLEDGE</option>
                  <option value="RETIRE">RETIRE</option>
                </select>
                {trailView.toggle}
              </div>
            </div>
            {filteredTrailLogs.length === 0 ? (
              <div style={{ fontSize: 12, color: '#64748b' }}>No handover history recorded yet.</div>
            ) : (
              <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden' }}>
                <div style={trailView.props.view === 'tiles' ? { overflow: 'visible' } : { overflow: 'auto', maxHeight: 340, minHeight: 160 }}>
                  <MobileTableView {...trailView.props}>
                  <table data-column-resize-managed="true" style={{ tableLayout: 'fixed', width: '100%', minWidth: trailTotalMinWidth, borderCollapse: 'collapse', fontSize: 12 }}>
                    <thead>
                      <tr style={{ textAlign: 'left', color: 'var(--spc-view-muted, #64748b)', fontSize: 11 }}>
                        <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: trailResize.colWidths.ts, minWidth: TRAIL_MIN_WIDTHS.ts }}>
                          Date &amp; Time (IST)
                          <ColumnResizer colKey="ts" isResizing={trailResize.resizingCol === 'ts'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: trailResize.colWidths.action, minWidth: TRAIL_MIN_WIDTHS.action }}>
                          Action
                          <ColumnResizer colKey="action" isResizing={trailResize.resizingCol === 'action'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: trailResize.colWidths.asset, minWidth: TRAIL_MIN_WIDTHS.asset }}>
                          Asset
                          <ColumnResizer colKey="asset" isResizing={trailResize.resizingCol === 'asset'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: trailResize.colWidths.emp, minWidth: TRAIL_MIN_WIDTHS.emp }}>
                          Employee
                          <ColumnResizer colKey="emp" isResizing={trailResize.resizingCol === 'emp'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: trailResize.colWidths.cond, minWidth: TRAIL_MIN_WIDTHS.cond }}>
                          Condition
                          <ColumnResizer colKey="cond" isResizing={trailResize.resizingCol === 'cond'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', width: trailResize.colWidths.acc, minWidth: TRAIL_MIN_WIDTHS.acc }}>
                          Accessories
                          <ColumnResizer colKey="acc" isResizing={trailResize.resizingCol === 'acc'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th style={{ ...STICKY_TH_BASE_STYLE, padding: '8px 10px', minWidth: TRAIL_MIN_WIDTHS.actor }}>
                          Processed By / Remarks
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {trailPag.visibleRows.map((log) => {
                        const assetObj = assetById.get(log.asset_id);
                        const accList = Array.isArray(log.accessories_json) ? log.accessories_json : [];
                        return (
                          <tr key={log.id} style={{ borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                            <td style={{ padding: '8px 10px', fontSize: 11, whiteSpace: 'nowrap' }}>{formatISTDateTime(log.created_at)}</td>
                            <td style={{ padding: '8px 10px', fontWeight: 700, fontSize: 11 }}>{log.action_type}</td>
                            <td style={{ padding: '8px 10px', fontWeight: 700, color: '#2563eb' }}>
                              {assetObj ? `${assetObj.asset_tag} · ${assetObj.asset_name}` : 'Asset'}
                            </td>
                            <td style={{ padding: '8px 10px' }}>
                              {formatEmployeeDisplay(log.emp_name || 'Employee', log.emp_code, 'code_name')}
                            </td>
                            <td style={{ padding: '8px 10px', fontSize: 11 }}>{log.condition_grade || '—'}</td>
                            <td style={{ padding: '8px 10px', fontSize: 11 }}>{accList.length > 0 ? accList.join(', ') : '—'}</td>
                            <td style={{ padding: '8px 10px', fontSize: 11 }}>
                              <div style={{ fontWeight: 600 }}>{log.actor_name || 'Admin'}</div>
                              {log.remarks && <div style={{ fontSize: 10, color: '#64748b' }}>{log.remarks}</div>}
                              {log.action_type === 'RETURN' && assetObj && onOpenQr && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenQr(assetObj, {
                                      receiptMode: 'return',
                                      autoOpenSign: true,
                                      returnContext: {
                                        empName: log.emp_name || 'Employee',
                                        empCode: log.emp_code || '',
                                        empEmail: log.emp_email || '',
                                        department: log.department || '',
                                        returnedAt: log.created_at,
                                      },
                                    })
                                  }
                                  style={{ marginTop: 4, display: 'inline-flex', alignItems: 'center', gap: 4, padding: '2px 7px', borderRadius: 6, border: '1px solid #f59e0b', background: '#fffbeb', color: '#92400e', fontSize: 10, fontWeight: 700, cursor: 'pointer' }}
                                >
                                  <QrCode size={10} /> Return Sign / Receipt
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  </MobileTableView>
                </div>
                <StandardTablePagination
                  currentPage={trailPag.currentPage}
                  totalRecords={trailPag.totalRecords}
                  pageSize={trailPag.pageSize}
                  onPageChange={trailPag.onPageChange}
                  onPageSizeChange={trailPag.onPageSizeChange}
                />
              </div>
            )}
          </div>
        </>
      )}

      {/* Issue / Transfer / Return Modal */}
      {actionModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleCustodySubmit} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: showCustodySign ? 660 : 490, maxHeight: '92vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                {actionModal.actionType === 'RETURN'
                  ? 'Return Asset to Pool'
                  : actionModal.actionType === 'RETIRE'
                    ? 'Retire Company Asset'
                    : actionModal.actionType === 'TRANSFER'
                      ? 'Transfer Asset to Employee'
                      : 'Issue Asset to Employee'} — {actionModal.asset.asset_tag}
              </h3>
              <button type="button" onClick={() => setActionModal(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            {(actionModal.actionType === 'RETURN' || actionModal.actionType === 'TRANSFER') && actionModal.asset.assigned_emp_name && (
              <div style={{ marginBottom: 10, padding: '8px 10px', borderRadius: 8, background: actionModal.actionType === 'TRANSFER' ? '#eef2ff' : '#fffbeb', border: actionModal.actionType === 'TRANSFER' ? '1px solid #c7d2fe' : '1px solid #fde68a', fontSize: 11, fontWeight: 700, color: actionModal.actionType === 'TRANSFER' ? '#3730a3' : '#92400e' }}>
                {actionModal.actionType === 'TRANSFER' ? 'Current Holder (Releasing Asset): ' : 'Returning Employee: '}
                {formatEmployeeDisplay(actionModal.asset.assigned_emp_name, actionModal.asset.assigned_emp_code, 'name_code')}
                {actionModal.asset.assigned_department ? ` · ${actionModal.asset.assigned_department}` : ''}
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {(actionModal.actionType === 'ISSUE' || actionModal.actionType === 'TRANSFER') ? (
                <>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>Select Employee (Emp ID / Name) *</label>
                    <EmployeeSearchPicker
                      required
                      employees={employees}
                      userId={selectedEmp?.user_id || null}
                      empCode={selectedEmp?.emp_code || ''}
                      value={selectedEmp?.email || ''}
                      fallbackName={selectedEmp?.emp_name || ''}
                      emptyLabel="-- Select Active Employee --"
                      placeholder="Type Emp ID, name, dept, or branch..."
                      onChange={(emp) => setSelectedEmp(emp || null)}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>Issue / Handover Date</label>
                    <input
                      type="date"
                      value={issuedDate}
                      onChange={(e) => setIssuedDate(e.target.value)}
                      style={inputStyle}
                    />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700, display: 'block', marginBottom: 4 }}>Accessories Handed Over</label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {(() => {
                        const { ordered, recommended } = getPrioritizedAccessories(actionModal.asset.asset_category);
                        return ordered.map((acc) => {
                          const checked = accessories.includes(acc);
                          const isRec = recommended.has(acc);
                          return (
                            <button
                              key={acc}
                              type="button"
                              onClick={() => toggleAccessory(acc)}
                              style={{
                                padding: '4px 9px',
                                borderRadius: 99,
                                fontSize: 11,
                                fontWeight: checked || isRec ? 700 : 500,
                                border: checked ? '1px solid #0f766e' : isRec ? '1px dashed #4f46e5' : '1px solid #cbd5e1',
                                background: checked ? '#f0fdfa' : isRec ? '#eef2ff' : 'transparent',
                                color: checked ? '#0f766e' : isRec ? '#3730a3' : 'inherit',
                                cursor: 'pointer',
                              }}
                            >
                              {checked ? '✓ ' : '+ '}{acc}
                            </button>
                          );
                        });
                      })()}
                    </div>
                  </div>
                </>
              ) : actionModal.actionType === 'RETURN' ? (
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Post-Return Status</label>
                  <select value={returnStatus} onChange={(e) => setReturnStatus(e.target.value)} style={inputStyle}>
                    <option value="AVAILABLE">Available (Ready for Re-Issue)</option>
                    <option value="SAFE_CUSTODY">Safe Custody (SIM / Vault Custody)</option>
                    <option value="HOLD">Hold</option>
                    <option value="INACTIVE">InActive</option>
                    <option value="IN_REPAIR">Send to Repair / Maintenance</option>
                    <option value="DEREGISTERED">DeRegistered (SIM Closed)</option>
                  </select>
                </div>
              ) : (
                <div style={{ padding: '8px 10px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', fontSize: 12, color: '#991b1b' }}>
                  Retiring this asset will mark it permanently inactive (`RETIRED`) and remove it from active issue/pool workflows.
                </div>
              )}

              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Condition Grade</label>
                <select value={conditionGrade} onChange={(e) => setConditionGrade(e.target.value)} style={inputStyle}>
                  {['NEW', 'GOOD', 'FAIR', 'DAMAGED'].map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Remarks / Damage Notes</label>
                <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Handover / inspection notes..." style={inputStyle} />
              </div>

              {(actionModal.actionType === 'RETURN' || actionModal.actionType === 'TRANSFER') && (
                <div style={{ border: '1px dashed var(--spc-view-border, #cbd5e1)', borderRadius: 10, padding: 10, background: 'var(--spc-view-bg, #f8fafc)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      onClick={() => setShowCustodySign((s) => !s)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 7, border: '1px solid #0f766e', background: showCustodySign ? '#f0fdfa' : '#fff', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                    >
                      <PenTool size={12} />
                      {showCustodySign
                        ? 'Hide Signature Pads'
                        : actionModal.actionType === 'RETURN'
                          ? 'Capture Return Signatures & Photo (Optional)'
                          : 'Outgoing Holder Release Sign (Optional)'}
                    </button>
                    <span style={{ fontSize: 10, color: '#64748b' }}>
                      {actionModal.actionType === 'RETURN'
                        ? 'Remote ho to neeche "Return & Open QR Receipt" se link bhej sakte hain'
                        : 'Naye holder ka Ack/QR sign Transfer ke baad open hoga'}
                    </span>
                  </div>

                  {showCustodySign && (
                    <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                        <SignaturePadBox
                          key={`modal_emp:${actionModal.asset.id}:${actionModal.actionType}`}
                          label={actionModal.actionType === 'RETURN'
                            ? `Returned By (${actionModal.asset.assigned_emp_name || 'Employee'})`
                            : `Released By (${actionModal.asset.assigned_emp_name || 'Current Holder'})`}
                          onChange={setCustodyEmpSign}
                        />
                        <SignaturePadBox
                          key={`modal_recv:${actionModal.asset.id}:${actionModal.actionType}`}
                          label={actionModal.actionType === 'RETURN' ? 'Received By (Admin / IT)' : 'Verified By (Admin / IT)'}
                          onChange={setCustodyReceiverSign}
                        />
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                          <Camera size={12} /> {custodyPhoto ? 'Retake Condition Photo' : 'Attach Condition Photo'}
                          <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => handleCustodyPhotoSelect(e.target.files?.[0])} />
                        </label>
                        {custodyPhoto && (
                          <span style={{ fontSize: 11, fontWeight: 700, color: '#15803d' }}>Photo attached ✓</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setActionModal(null)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                {onOpenQr && actionModal.actionType !== 'RETIRE' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => submitCustodyAction({ openQrAfter: true })}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 13px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                  >
                    <QrCode size={13} />
                    {actionModal.actionType === 'RETURN'
                      ? 'Return & Open Return QR Receipt'
                      : actionModal.actionType === 'TRANSFER'
                        ? 'Transfer & Open New Holder QR'
                        : 'Issue & Open QR Receipt'}
                  </button>
                )}
                <button type="submit" disabled={saving} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: (actionModal.actionType === 'RETURN' || actionModal.actionType === 'RETIRE') ? '#dc2626' : '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  {saving
                    ? 'Updating...'
                    : actionModal.actionType === 'RETURN'
                      ? 'Confirm Return'
                      : actionModal.actionType === 'RETIRE'
                        ? 'Confirm Retire'
                        : actionModal.actionType === 'TRANSFER'
                          ? 'Confirm Transfer'
                          : 'Confirm Issue'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      {/* Bulk Return Modal */}
      {bulkReturnGroup && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleBulkReturnSubmit} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: showCustodySign ? 660 : 480, maxHeight: '92vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                Return All Assets ({bulkReturnGroup.assets.length}) — {bulkReturnGroup.emp_name}
              </h3>
              <button type="button" onClick={() => setBulkReturnGroup(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>
            <div style={{ fontSize: 12, color: '#475569', marginBottom: 10 }}>
              Items: <strong>{bulkReturnGroup.assets.map((a) => a.asset_tag).join(', ')}</strong>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Post-Return Status</label>
                  <select value={returnStatus} onChange={(e) => setReturnStatus(e.target.value)} style={inputStyle}>
                    <option value="AVAILABLE">Available (Ready for Re-Issue)</option>
                    <option value="SAFE_CUSTODY">Safe Custody (SIM / Vault Custody)</option>
                    <option value="HOLD">Hold</option>
                    <option value="INACTIVE">InActive</option>
                    <option value="IN_REPAIR">Send to Repair / Maintenance</option>
                    <option value="DEREGISTERED">DeRegistered (SIM Closed)</option>
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Condition Grade</label>
                  <select value={conditionGrade} onChange={(e) => setConditionGrade(e.target.value)} style={inputStyle}>
                    {['NEW', 'GOOD', 'FAIR', 'DAMAGED'].map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Remarks / Clearance Notes</label>
                <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Exit clearance / Role transfer" style={inputStyle} />
              </div>
              <div style={{ border: '1px dashed var(--spc-view-border, #cbd5e1)', borderRadius: 10, padding: 10, background: 'var(--spc-view-bg, #f8fafc)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setShowCustodySign((s) => !s)}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 10px', borderRadius: 7, border: '1px solid #0f766e', background: showCustodySign ? '#f0fdfa' : '#fff', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                  >
                    <PenTool size={12} /> {showCustodySign ? 'Hide Signature Pads' : 'Capture Clearance Signatures & Photo (Optional)'}
                  </button>
                  <span style={{ fontSize: 10, color: '#64748b' }}>Remote employee ke liye QR link bhi generate ho sakta hai</span>
                </div>
                {showCustodySign && (
                  <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                      <SignaturePadBox
                        key={`bulk_ret_emp:${bulkReturnGroup.emp_code || bulkReturnGroup.emp_name}`}
                        label={`Returned By (${bulkReturnGroup.emp_name})`}
                        onChange={setCustodyEmpSign}
                      />
                      <SignaturePadBox
                        key={`bulk_ret_recv:${bulkReturnGroup.emp_code || bulkReturnGroup.emp_name}`}
                        label="Received By (Admin / IT)"
                        onChange={setCustodyReceiverSign}
                      />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '5px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                        <Camera size={12} /> {custodyPhoto ? 'Retake Condition Photo' : 'Attach Condition Photo'}
                        <input type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => handleCustodyPhotoSelect(e.target.files?.[0])} />
                      </label>
                      {custodyPhoto && (
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#15803d' }}>Photo attached ✓</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                <button type="button" onClick={() => setBulkReturnGroup(null)} style={{ padding: '7px 12px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
                {onOpenHolderReceipt && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => submitBulkReturn({ openQrAfter: true })}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '7px 13px', borderRadius: 8, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                  >
                    <QrCode size={13} /> Return All &amp; Open Clearance QR
                  </button>
                )}
                <button type="submit" disabled={saving} style={{ padding: '7px 14px', borderRadius: 8, border: 'none', background: '#dc2626', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                  {saving ? 'Returning...' : `Confirm Return All (${bulkReturnGroup.assets.length})`}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Issue Multiple Assets Modal */}
      {bulkIssueModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.58)', zIndex: 1050, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <form onSubmit={handleBulkIssueSubmit} style={{ background: 'var(--spc-view-surface, #fff)', color: 'var(--spc-view-ink, #0f172a)', borderRadius: 14, width: '100%', maxWidth: 680, maxHeight: '90vh', overflowY: 'auto', padding: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800 }}>
                Issue Multiple Assets to Employee ({bulkSelectedIds.length} Selected)
              </h3>
              <button type="button" onClick={() => setBulkIssueModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}><X size={18} /></button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 12 }}>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Select Employee (Emp ID / Name) *</label>
                <EmployeeSearchPicker
                  required
                  employees={employees}
                  userId={selectedEmp?.user_id || null}
                  empCode={selectedEmp?.emp_code || ''}
                  value={selectedEmp?.email || ''}
                  fallbackName={selectedEmp?.emp_name || ''}
                  emptyLabel="-- Select Active Employee --"
                  placeholder="Type Emp ID, name, dept, or branch..."
                  onChange={(emp) => setSelectedEmp(emp || null)}
                />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Issue / Handover Date</label>
                <input type="date" value={issuedDate} onChange={(e) => setIssuedDate(e.target.value)} style={inputStyle} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Condition Grade</label>
                <select value={bulkCondition} onChange={(e) => setBulkCondition(e.target.value)} style={inputStyle}>
                  <option value="">Keep Each Asset&apos;s Existing</option>
                  {['NEW', 'GOOD', 'FAIR', 'DAMAGED'].map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <label style={{ fontSize: 11, fontWeight: 700 }}>Remarks</label>
                <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. New joiner IT kit / Desk allocation" style={inputStyle} />
              </div>
            </div>

            <div style={{ border: '1px solid var(--spc-view-border, #e2e8f0)', borderRadius: 10, overflow: 'hidden', marginBottom: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: '8px 10px', background: 'var(--spc-view-bg, #f8fafc)', borderBottom: '1px solid var(--spc-view-border, #e2e8f0)' }}>
                <input
                  value={bulkAssetSearch}
                  onChange={(e) => setBulkAssetSearch(e.target.value)}
                  placeholder="Search available assets by tag, name, category, serial..."
                  style={{ ...inputStyle, width: 280 }}
                />
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    onClick={() => {
                      const availIds = bulkEligibleAssets.filter((a) => a.status === 'AVAILABLE').map((a) => a.id);
                      setBulkSelectedIds((prev) => Array.from(new Set([...prev, ...availIds])));
                    }}
                    style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Select Pool Available
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkSelectedIds([])}
                    style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: 'transparent', fontSize: 11, cursor: 'pointer' }}
                  >
                    Clear ({bulkSelectedIds.length})
                  </button>
                </div>
              </div>
              <div style={{ maxHeight: 240, overflowY: 'auto' }}>
                {bulkEligibleAssets.length === 0 ? (
                  <div style={{ padding: 18, textAlign: 'center', fontSize: 12, color: '#64748b' }}>No eligible assets match your search.</div>
                ) : (
                  bulkEligibleAssets.map((a) => {
                    const checked = bulkSelectedIds.includes(a.id);
                    return (
                      <label
                        key={a.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 10,
                          padding: '8px 12px',
                          borderBottom: '1px solid rgba(226, 232, 240, 0.6)',
                          background: checked ? '#f0fdfa' : 'transparent',
                          cursor: 'pointer',
                          fontSize: 12,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setBulkSelectedIds((prev) =>
                                prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                              )
                            }
                          />
                          <div>
                            <div style={{ fontWeight: 700 }}>
                              <span style={{ color: '#2563eb' }}>{a.asset_tag}</span> · {a.asset_name}
                            </div>
                            <div style={{ fontSize: 11, color: '#64748b' }}>
                              {a.asset_category} {a.serial_or_imei ? `· ${a.serial_or_imei}` : ''} · {a.branch_name}
                            </div>
                          </div>
                        </div>
                        <span
                          style={{
                            padding: '2px 8px',
                            borderRadius: 99,
                            fontSize: 10,
                            fontWeight: 700,
                            background: a.status === 'AVAILABLE' ? '#dcfce7' : a.status === 'ASSIGNED' ? '#dbeafe' : '#fef3c7',
                            color: a.status === 'AVAILABLE' ? '#15803d' : a.status === 'ASSIGNED' ? '#1d4ed8' : '#b45309',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {a.status === 'ASSIGNED' ? `Reassign (${a.assigned_emp_code || a.assigned_emp_name || 'Staff'})` : a.status}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setBulkIssueModal(false)} style={{ padding: '7px 14px', borderRadius: 8, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer', fontSize: 12 }}>Cancel</button>
              <button type="submit" disabled={saving || bulkSelectedIds.length === 0} style={{ padding: '7px 16px', borderRadius: 8, border: 'none', background: '#0f766e', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', opacity: saving || bulkSelectedIds.length === 0 ? 0.5 : 1 }}>
                {saving ? 'Issuing...' : `Issue ${bulkSelectedIds.length} Selected Item(s)`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
