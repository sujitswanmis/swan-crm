'use client';

import { MobileTableView, useComplianceView } from './ComplianceRecordTiles';
import UniversalFilterBar, { UFB_SELECT_CLASS, UFB_BTN_CLASS } from '@/components/common/UniversalFilterBar';

import React, { useState, useMemo } from 'react';
import { UserCheck, ArrowRightLeft, RotateCcw, CheckCircle2, QrCode, X, Users, Printer, ChevronDown, ChevronRight, AlertTriangle, Download, Upload, Plus, History, Camera, PenTool } from 'lucide-react';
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
import { ExportSplitButton, ImportActionButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadCsvRows } from '@/utils/excelTemplateBuilder';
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

const inputClass =
  'px-3 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] text-[13px] bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 placeholder:text-[var(--spc-view-muted,#94a3b8)]';
const fullInputClass = `w-full ${inputClass}`;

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
  syncControls = null,
}) {
  const holdingsView = useComplianceView('holdings');
  const { canExport: canExportPower } = useDataPowers({
    canExportOverride: canExport,
    canImportOverride: canWrite && !isSelfOnly && Boolean(onOpenImport),
  });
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

  const handleExportCustodyExcel = async () => {
    if (!canExportPower) return;
    const { exportAssetCustodyExcel } = await import('./ComplianceAssetsExcelExport');
    await exportAssetCustodyExcel({
      holderGroups,
      assets,
      custodyLogs,
      myAssets,
      isSelfOnly: Boolean(isSelfOnly || viewMode === 'mine'),
    });
    onToast('Exported Custody Report to Excel.', 'success');
  };

  const handleExportCustodyCsv = () => {
    if (!canExportPower) return;
    const todayIso = getISTTodayISO();
    if (isSelfOnly || viewMode === 'mine') {
      const headers = [
        { header: 'Asset Tag', key: 'tag' },
        { header: 'Asset Name', key: 'name' },
        { header: 'Category', key: 'cat' },
        { header: 'Serial / IMEI', key: 'serial' },
        { header: 'Condition', key: 'cond' },
        { header: 'Accessories', key: 'acc' },
        { header: 'Issued At (IST)', key: 'issuedAt' },
        { header: 'Acknowledged At (IST)', key: 'ackAt' },
      ];
      const rows = (myAssets || []).map((a) => ({
        tag: a.asset_tag || '',
        name: a.asset_name || '',
        cat: a.asset_category || '',
        serial: a.serial_or_imei || a.registration_no || '',
        cond: a.condition_grade || '',
        acc: Array.isArray(a.accessories_json) ? a.accessories_json.join(', ') : '',
        issuedAt: formatISTDateTime(a.assigned_at),
        ackAt: a.acknowledged_at ? formatISTDateTime(a.acknowledged_at) : 'Pending',
      }));
      downloadCsvRows({ filename: `My-Issued-Assets-${todayIso}.csv`, headers, rows });
      onToast('Exported My Issued Assets to CSV.', 'success');
      return;
    }

    const headers = [
      { header: 'Emp ID', key: 'empCode' },
      { header: 'Employee Name', key: 'empName' },
      { header: 'Department', key: 'dept' },
      { header: 'Branch', key: 'branch' },
      { header: 'Total Items', key: 'count' },
      { header: 'Ack Count', key: 'ack' },
      { header: 'Pending Ack', key: 'pending' },
      { header: 'Total Value (INR)', key: 'val' },
      { header: 'Asset Tags', key: 'tags' },
      { header: 'Exit Alert', key: 'exit' },
    ];
    const rows = (holderGroups || []).map((g) => {
      const list = g.assets || g.items || [];
      return {
        empCode: g.emp_code || '',
        empName: g.emp_name || '',
        dept: g.department || '',
        branch: g.branch_name || '',
        count: list.length,
        ack: g.ackedCount ?? g.ackCount ?? 0,
        pending: g.pendingAckCount ?? g.pendingCount ?? 0,
        val: Number(g.totalValue || 0),
        tags: list.map((i) => `${i.asset_tag} (${i.asset_name})`).join(', '),
        exit: g.hasExitAlert ? 'EXIT DUE' : 'Active',
      };
    });
    downloadCsvRows({ filename: `Asset-Custody-Report-${todayIso}.csv`, headers, rows });
    onToast('Exported Custody Report to CSV.', 'success');
  };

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
    <div className="flex flex-col gap-2">
      {/* Compact Bar 1: View Switcher */}
      <div className="crm-saas-card px-2.5 py-1.5 flex items-center gap-2 flex-wrap">
        <div className="flex md:inline-flex items-center gap-0.5 p-[3px] rounded-xl bg-[var(--spc-view-raised,#f1f5f9)] border border-solid border-[var(--spc-view-border,#e2e8f0)] flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap w-full md:w-auto max-w-full">
          {!isSelfOnly && (
            <>
              <button
                type="button"
                onClick={() => setViewMode('by_user')}
                className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-solid text-[11.5px] cursor-pointer transition-all duration-150 ${
                  viewMode === 'by_user'
                    ? 'border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-surface,#fff)] text-teal-700 font-bold shadow-sm'
                    : 'border-transparent bg-transparent text-[var(--spc-view-muted,#64748b)] hover:text-[var(--spc-view-text,#0f172a)] font-medium'
                }`}
              >
                <Users size={13} /> By Employee ({holderGroups.length})
              </button>
              <button
                type="button"
                onClick={() => setViewMode('manage')}
                className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-solid text-[11.5px] cursor-pointer transition-all duration-150 ${
                  viewMode === 'manage'
                    ? 'border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-surface,#fff)] text-teal-700 font-bold shadow-sm'
                    : 'border-transparent bg-transparent text-[var(--spc-view-muted,#64748b)] hover:text-[var(--spc-view-text,#0f172a)] font-medium'
                }`}
              >
                <ArrowRightLeft size={13} /> Asset-Wise Desk ({assets.filter((a) => a.status !== 'RETIRED' && a.status !== 'DEREGISTERED').length})
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setViewMode('mine')}
            className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-solid text-[11.5px] cursor-pointer transition-all duration-150 ${
              viewMode === 'mine'
                ? 'border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-surface,#fff)] text-teal-700 font-bold shadow-sm'
                : 'border-transparent bg-transparent text-[var(--spc-view-muted,#64748b)] hover:text-[var(--spc-view-text,#0f172a)] font-medium'
            }`}
          >
            <UserCheck size={13} /> My Issued ({myAssets.length})
          </button>
        </div>

        <div className="flex gap-1.5 flex-wrap ml-auto items-center">
          {syncControls}
          <ExportSplitButton
            size="xs"
            label="Export"
            allowExport={canExport}
            onExportExcel={handleExportCustodyExcel}
            onExportCsv={handleExportCustodyCsv}
          />
          <ImportActionButton
            size="xs"
            allowImport={canWrite && !isSelfOnly && Boolean(onOpenImport)}
            label="Import"
            onClick={onOpenImport}
          />
          {canWrite && !isSelfOnly && (
            <button
              type="button"
              onClick={openBulkIssueModal}
              className="h-8 inline-flex items-center gap-1.5 px-3 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors whitespace-nowrap"
            >
              <Plus size={13} /> Issue Multiple Assets
            </button>
          )}
        </div>
      </div>

      {viewMode === 'mine' ? (
        <div className="crm-saas-card p-2.5 flex flex-col gap-2">
          <UniversalFilterBar
            variant="embedded"
            searchValue={mySearch}
            onSearchChange={setMySearch}
            searchPlaceholder="Search my assets..."
            searchAriaLabel="Search my issued assets"
            filters={
              <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
                My Assets: {myAssets.length} · {formatINR(myAssets.reduce((s, a) => s + Number(a.current_value ?? a.purchase_cost ?? 0), 0))} · Pending Ack: {pendingMyCount}
              </span>
            }
            primaryAction={pendingMyCount > 1 ? {
              label: saving ? 'Acknowledging...' : `Acknowledge All Pending (${pendingMyCount})`,
              mobileLabel: saving ? 'Saving…' : `Ack (${pendingMyCount})`,
              icon: CheckCircle2,
              disabled: saving,
              onClick: handleAcknowledgeAll,
              className: 'bg-teal-700 hover:bg-teal-800'
            } : null}
          />
          {filteredMyAssets.length === 0 ? (
            <div className="p-10 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-[var(--spc-view-muted,#64748b)] text-[13px]">No company assets currently assigned to your Emp ID.</div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(285px,1fr))] gap-3.5">
                {myPag.visibleRows.map((a) => (
                <div key={a.id} className="border border-solid border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]/50 hover:bg-[var(--spc-view-surface,#fff)] hover:shadow-md transition-all duration-150 rounded-2xl p-4">
                  <div className="font-bold text-indigo-600 font-mono text-xs">{a.asset_tag}</div>
                  <div className="font-bold text-[15px] text-[var(--spc-view-text,#0f172a)] mt-0.5">{a.asset_name}</div>
                  <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-1 tabular-nums">
                    {a.asset_category} · S/N: {a.serial_or_imei || a.registration_no || '—'} · Issued {formatISTDate(a.assigned_at)}
                  </div>
                  {Array.isArray(a.accessories_json) && a.accessories_json.length > 0 && (
                    <div className="text-[11px] text-[var(--spc-view-muted,#475569)] mt-1.5">
                      Accessories: {a.accessories_json.join(', ')}
                    </div>
                  )}
                  <div className="mt-3.5 pt-3 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] flex gap-2 flex-wrap items-center">
                    {a.acknowledged_at ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-solid border-emerald-200 px-2.5 py-1 rounded-full">
                        <CheckCircle2 size={12} /> Acknowledged ({formatISTDate(a.acknowledged_at)})
                      </span>
                    ) : (
                      <button type="button" onClick={() => handleAcknowledge(a)} className="px-3 py-1.5 rounded-xl border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors">
                        Acknowledge Receipt
                      </button>
                    )}
                    {onOpenQr && (
                      <button type="button" onClick={() => onOpenQr(a)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] text-[11px] font-semibold cursor-pointer transition-colors">
                        <QrCode size={12} /> Sign &amp; Receipt
                      </button>
                    )}
                  </div>
                </div>
              ))}
              </div>
              {filteredMyAssets.length > 0 && (
                <div className="mt-4 border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl max-md:overflow-visible overflow-hidden px-3 py-1">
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
      ) : viewMode === 'by_user' ? (() => {
        const defaultExp = holderPag.visibleRows.length <= 5;
        const allExpanded = holderPag.visibleRows.length > 0 && holderPag.visibleRows.every((g) =>
          Object.prototype.hasOwnProperty.call(expandOverrides, g.key) ? expandOverrides[g.key] : defaultExp
        );
        const toggleExpandAll = () => {
          const next = !allExpanded;
          setExpandOverrides((prev) => {
            const patch = { ...prev };
            for (const g of holderPag.visibleRows) patch[g.key] = next;
            return patch;
          });
        };
        return (
        <div className="crm-saas-card p-2.5 flex flex-col gap-2">
          <UniversalFilterBar
            variant="embedded"
            searchValue={userSearch}
            onSearchChange={setUserSearch}
            searchPlaceholder="Search Emp ID, name, dept, or asset tag..."
            searchAriaLabel="Search employee asset holdings"
            filterSheetTitle="Holdings Filters"
            activeFilterCount={exitOnlyFilter ? 1 : 0}
            onReset={() => { setUserSearch(''); setExitOnlyFilter(false); }}
            filters={
              <>
                <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
                  {holderGroups.length} Employees
                </span>
                {(exitRecoveryHoldersCount > 0 || exitOnlyFilter) && (
                  <button
                    type="button"
                    onClick={() => setExitOnlyFilter((v) => !v)}
                    className={`h-9 inline-flex items-center gap-1.5 px-3 rounded-lg border-solid text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                      exitOnlyFilter
                        ? 'border border-red-600 bg-red-600 text-white shadow-sm'
                        : 'border border-red-200 bg-red-50 hover:bg-red-100 text-red-700'
                    }`}
                  >
                    <AlertTriangle size={12} /> Exit Recovery Due ({exitRecoveryHoldersCount})
                  </button>
                )}
              </>
            }
            actions={holderPag.visibleRows.length > 0 ? (
              <button
                type="button"
                onClick={toggleExpandAll}
                className={UFB_BTN_CLASS}
              >
                {allExpanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                {allExpanded ? 'Collapse All' : 'Expand All'}
              </button>
            ) : null}
            mobileMoreItems={holderPag.visibleRows.length > 0 ? [{
              key: 'toggle_expand',
              label: allExpanded ? 'Collapse All' : 'Expand All',
              icon: allExpanded ? ChevronDown : ChevronRight,
              onClick: toggleExpandAll,
            }] : undefined}
            viewToggle={holdingsView.toggle}
          />

          {holderGroups.length === 0 ? (
            <div className="p-10 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-[var(--spc-view-muted,#64748b)] text-[13px]">
              No assigned assets found.{' '}
              <button
                type="button"
                onClick={() => setViewMode('manage')}
                className="text-teal-700 font-bold bg-transparent border-0 cursor-pointer underline"
              >
                Open Asset-Wise Desk to Issue Assets
              </button>
            </div>
          ) : (
            <div
              className={holdingsView.props.view === 'tiles'
                ? 'grid grid-cols-1 md:grid-cols-[repeat(auto-fill,minmax(420px,1fr))] gap-3.5 items-start'
                : 'flex flex-col gap-3.5'}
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
                    className={`border-solid rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.03)] ${
                      g.hasExitAlert
                        ? 'border-[1.5px] border-red-300 bg-red-50/50'
                        : 'border border-[var(--spc-view-border,#e2e8f0)] bg-[var(--spc-view-raised,#f8fafc)]'
                    }`}
                  >
                    <div
                      className={`flex justify-between items-center flex-wrap gap-3 px-4 py-3.5 ${
                        g.hasExitAlert ? 'bg-red-50' : 'bg-[var(--spc-view-surface,#fff)]'
                      } ${isExpanded ? 'border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]' : 'border-0'}`}
                    >
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() => toggleGroupExpand(g.key, isExpanded)}
                        className="flex items-center gap-2.5 bg-transparent border-0 cursor-pointer p-0 text-left text-inherit flex-[1_1_280px] min-w-0"
                      >
                        <span className="w-6 h-6 rounded-lg bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#475569)] inline-flex items-center justify-center shrink-0">
                          {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        </span>
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-[var(--spc-view-text,#0f172a)] flex items-center gap-2 flex-wrap">
                            <span>{holderIdentity.label}</span>
                            {holderIdentity.mismatchCode && (
                              <span
                                title={`Saved name ends in ${holderIdentity.mismatchCode}. Verify employee ID ${g.emp_code} before issuing a receipt.`}
                                className="px-2 py-0.5 rounded-md bg-amber-50 border border-solid border-amber-300 text-amber-800 text-[10px] font-bold"
                              >
                                Name ID: {holderIdentity.mismatchCode}
                              </span>
                            )}
                            {g.hasExitAlert && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold">
                                <AlertTriangle size={11} /> Exit Clearance Due{g.exitStatus ? ` · ${g.exitStatus}` : ''}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5 tabular-nums">
                            {g.department} · {g.branch_name} · Total Value: <strong className="text-[var(--spc-view-text,#0f172a)]">{formatINR(g.totalValue)}</strong> · Ack: <strong className={g.pendingAckCount > 0 ? 'text-amber-700' : 'text-emerald-700'}>{g.ackedCount} ✓ / {g.pendingAckCount} Pending</strong>
                          </div>
                          {!isExpanded && g.assets.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {g.assets.slice(0, 3).map((a) => (
                                <span key={a.id} className="text-[10px] px-2 py-0.5 rounded-md bg-indigo-50 border border-solid border-indigo-200/80 text-indigo-800 font-semibold">
                                  {a.asset_tag} · {a.asset_name}{(a.serial_or_imei || a.registration_no) ? ` (${a.serial_or_imei || a.registration_no})` : ''}
                                </span>
                              ))}
                              {g.assets.length > 3 && (
                                <span className="text-[10px] px-2 py-0.5 rounded-md bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#475569)] font-semibold">
                                  +{g.assets.length - 3} more
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2.5 py-1 rounded-full bg-indigo-50 border border-solid border-indigo-200 text-indigo-700 text-[11px] font-bold tabular-nums">
                          {g.assets.length} {g.assets.length === 1 ? 'Item' : 'Items'}
                        </span>
                        {typeof onOpenHolderReceipt === 'function' && (
                          <button
                            type="button"
                            onClick={() => onOpenHolderReceipt(g)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-solid border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-semibold cursor-pointer transition-colors"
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
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold cursor-pointer transition-colors"
                          >
                            <RotateCcw size={11} /> {g.assets.length === 1 ? 'Return' : `Return All (${g.assets.length})`}
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className={`bg-[var(--spc-view-surface,#fff)] ${holdingsView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[360px]'}`}>
                        <MobileTableView {...holdingsView.props}>
                        <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: innerTotalMinWidth }}>
                          <thead>
                            <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                              <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: innerResize.colWidths.tag, minWidth: CUSTODY_INNER_MIN_WIDTHS.tag }}>
                                Asset Tag &amp; Name
                                <ColumnResizer colKey="tag" isResizing={innerResize.resizingCol === 'tag'} onResizeStart={innerResize.handleResizeStart} onReset={innerResize.resetColWidth} />
                              </th>
                              <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: innerResize.colWidths.cat, minWidth: CUSTODY_INNER_MIN_WIDTHS.cat }}>
                                Category / Serial / SIM
                                <ColumnResizer colKey="cat" isResizing={innerResize.resizingCol === 'cat'} onResizeStart={innerResize.handleResizeStart} onReset={innerResize.resetColWidth} />
                              </th>
                              <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: innerResize.colWidths.acc, minWidth: CUSTODY_INNER_MIN_WIDTHS.acc }}>
                                Accessories
                                <ColumnResizer colKey="acc" isResizing={innerResize.resizingCol === 'acc'} onResizeStart={innerResize.handleResizeStart} onReset={innerResize.resetColWidth} />
                              </th>
                              <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: innerResize.colWidths.issued, minWidth: CUSTODY_INNER_MIN_WIDTHS.issued }}>
                                Issued &amp; Ack (IST)
                                <ColumnResizer colKey="issued" isResizing={innerResize.resizingCol === 'issued'} onResizeStart={innerResize.handleResizeStart} onReset={innerResize.resetColWidth} />
                              </th>
                              <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, minWidth: CUSTODY_INNER_MIN_WIDTHS.actions }}>
                                Item Actions
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {g.assets.map((a) => (
                              <tr key={a.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                                <td className="px-3 py-2.5">
                                  <div className="font-bold text-indigo-600 font-mono text-xs">{a.asset_tag} <span className="font-sans text-[var(--spc-view-text,#0f172a)] font-semibold">· {a.asset_name}</span></div>
                                  <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] mt-0.5 tabular-nums">{a.branch_name} · Val: {formatINR(a.current_value ?? a.purchase_cost)}</div>
                                </td>
                                <td className="px-3 py-2.5 text-[11px]">
                                  <div className="font-medium">{a.asset_category}</div>
                                  <div className="text-[var(--spc-view-muted,#64748b)] font-mono">{a.serial_or_imei || a.registration_no || '—'}</div>
                                </td>
                                <td className="px-3 py-2.5 text-[11px] text-[var(--spc-view-muted,#475569)]">
                                  {Array.isArray(a.accessories_json) && a.accessories_json.length > 0 ? a.accessories_json.join(', ') : '—'}
                                </td>
                                <td className="px-3 py-2.5 text-[11px] tabular-nums">
                                  <div>{formatISTDateTime(a.assigned_at)}</div>
                                  <div className={`text-[10px] font-semibold mt-0.5 ${a.acknowledged_at ? 'text-emerald-700' : 'text-amber-700'}`}>
                                    {a.acknowledged_at ? `Ack ✓ (${formatISTDate(a.acknowledged_at)})` : 'Ack Pending'}
                                  </div>
                                </td>
                                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                  <button type="button" onClick={() => onOpenQr(a)} title="Print QR Sticker & Receipt" className="px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer mr-1 transition-colors">
                                    <QrCode size={12} />
                                  </button>
                                  {onOpenHistory && (
                                    <button type="button" onClick={() => onOpenHistory(a)} title="Assignment History" className="px-2 py-1 rounded-lg border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer mr-1 transition-colors">
                                      <History size={12} />
                                    </button>
                                  )}
                                  {canWrite && (
                                    <>
                                      <button type="button" onClick={() => openCustodyModal(a, 'TRANSFER')} className="px-2.5 py-1 rounded-lg border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold cursor-pointer mr-1 transition-colors">
                                        Transfer
                                      </button>
                                      <button type="button" onClick={() => openCustodyModal(a, 'RETURN')} className="px-2.5 py-1 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold cursor-pointer transition-colors">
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
            <div className="mt-4 border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl max-md:overflow-visible overflow-hidden px-3 py-1">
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
        );
      })() : (
        <>
          {/* Issue / Return Operations Table */}
          <div className="crm-saas-card p-2.5 flex flex-col gap-2">
            <UniversalFilterBar
              variant="embedded"
              searchValue={search}
              onSearchChange={setSearch}
              searchPlaceholder="Search asset tag, name, employee..."
              searchAriaLabel="Search active asset allocations"
              filterSheetTitle="Allocation Filters"
              activeFilterCount={statusFilter !== 'ALL' ? 1 : 0}
              onReset={() => { setSearch(''); setStatusFilter('ALL'); }}
              filters={
                <>
                  <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
                    Allocations: {filteredAllocationAssets.length}
                  </span>
                  <select aria-label="Allocation status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                    <option value="ALL">All Statuses</option>
                    {ASSET_STATUS_OPTIONS.filter((opt) => !['RETIRED', 'DEREGISTERED'].includes(opt.value)).map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </>
              }
              viewToggle={deskView.toggle}
            />
            <div className="border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden">
              <div className={deskView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[calc(100vh-235px)] min-h-[180px]'}>
                <MobileTableView {...deskView.props}>
                <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: manageTotalMinWidth }}>
                  <thead>
                    <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                      <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: manageResize.colWidths.asset, minWidth: CUSTODY_MANAGE_MIN_WIDTHS.asset }}>
                        Asset
                        <ColumnResizer colKey="asset" isResizing={manageResize.resizingCol === 'asset'} onResizeStart={manageResize.handleResizeStart} onReset={manageResize.resetColWidth} />
                      </th>
                      <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: manageResize.colWidths.status, minWidth: CUSTODY_MANAGE_MIN_WIDTHS.status }}>
                        Status
                        <ColumnResizer colKey="status" isResizing={manageResize.resizingCol === 'status'} onResizeStart={manageResize.handleResizeStart} onReset={manageResize.resetColWidth} />
                      </th>
                      <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: manageResize.colWidths.emp, minWidth: CUSTODY_MANAGE_MIN_WIDTHS.emp }}>
                        Assigned Employee
                        <ColumnResizer colKey="emp" isResizing={manageResize.resizingCol === 'emp'} onResizeStart={manageResize.handleResizeStart} onReset={manageResize.resetColWidth} />
                      </th>
                      <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: manageResize.colWidths.issued, minWidth: CUSTODY_MANAGE_MIN_WIDTHS.issued }}>
                        Issued Date / Ack
                        <ColumnResizer colKey="issued" isResizing={manageResize.resizingCol === 'issued'} onResizeStart={manageResize.handleResizeStart} onReset={manageResize.resetColWidth} />
                      </th>
                      <th className="px-3 py-2.5 text-right" style={{ ...STICKY_TH_BASE_STYLE, minWidth: CUSTODY_MANAGE_MIN_WIDTHS.actions }}>
                        Custody Action
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {managePag.visibleRows.map((a) => (
                    <tr key={a.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[var(--spc-view-text,#0f172a)]"><span className="font-mono text-indigo-600">{a.asset_tag}</span> · {a.asset_name}</div>
                        <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-0.5">{a.asset_category} · {a.branch_name}</div>
                      </td>
                      <td className="px-3 py-2.5 font-semibold">{getAssetStatusMeta(a.status).shortLabel}</td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{a.assigned_emp_name ? `${formatEmployeeDisplay(a.assigned_emp_name, a.assigned_emp_code, 'name_code')} (${a.assigned_department || 'Staff'})` : 'Available in Pool'}</div>
                        {Array.isArray(a.accessories_json) && a.accessories_json.length > 0 && (
                          <div className="text-[10px] text-[var(--spc-view-muted,#475569)] mt-0.5">
                            Accessories: {a.accessories_json.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] tabular-nums">
                        {a.assigned_at ? (
                          <>
                            {formatISTDateTime(a.assigned_at)}{' '}
                            <span className={`font-semibold ${a.acknowledged_at ? 'text-emerald-700' : 'text-amber-700'}`}>
                              · {a.acknowledged_at ? 'Ack ✓' : 'Ack Pending'}
                            </span>
                          </>
                        ) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button type="button" onClick={() => onOpenQr(a)} title="Print Handover Receipt" className="px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer mr-1.5 transition-colors">
                          <QrCode size={12} />
                        </button>
                        {onOpenHistory && (
                          <button type="button" onClick={() => onOpenHistory(a)} title="Assignment History" className="px-2 py-1 rounded-lg border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 cursor-pointer mr-1.5 transition-colors">
                            <History size={12} />
                          </button>
                        )}
                        {canWrite && ['AVAILABLE', 'ACTIVE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY'].includes(a.status) && (
                          <button type="button" onClick={() => openCustodyModal(a, 'ISSUE')} className="px-3 py-1 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer mr-1.5 transition-colors">
                            Issue to Employee
                          </button>
                        )}
                        {canWrite && a.status === 'ASSIGNED' && (
                          <>
                            <button type="button" onClick={() => openCustodyModal(a, 'TRANSFER')} className="px-2.5 py-1 rounded-lg border border-solid border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[11px] font-semibold cursor-pointer mr-1.5 transition-colors">
                              Transfer
                            </button>
                            <button type="button" onClick={() => openCustodyModal(a, 'RETURN')} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-[11px] font-semibold cursor-pointer transition-colors">
                              <RotateCcw size={11} /> Return Asset
                            </button>
                          </>
                        )}
                        {canWrite && ['AVAILABLE', 'ACTIVE', 'INACTIVE', 'HOLD', 'SAFE_CUSTODY', 'IN_REPAIR'].includes(a.status) && (
                          <button type="button" onClick={() => openCustodyModal(a, 'RETIRE')} className="px-2.5 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f1f5f9)] hover:bg-slate-200 text-[var(--spc-view-muted,#334155)] text-[11px] font-semibold cursor-pointer transition-colors">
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
              <div className="border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] px-3 py-1">
                <StandardTablePagination
                  currentPage={managePag.currentPage}
                  totalRecords={managePag.totalRecords}
                  pageSize={managePag.pageSize}
                  onPageChange={managePag.onPageChange}
                  onPageSizeChange={managePag.onPageSizeChange}
                />
              </div>
            </div>
          </div>

          {/* Custody Timeline */}
          <div className="crm-saas-card p-2.5 flex flex-col gap-2">
            <UniversalFilterBar
              variant="embedded"
              searchValue={trailSearch}
              onSearchChange={setTrailSearch}
              searchPlaceholder="Search asset, Emp ID, remarks..."
              searchAriaLabel="Search custody trail"
              filterSheetTitle="Custody Trail Filters"
              activeFilterCount={trailActionFilter !== 'ALL' ? 1 : 0}
              onReset={() => { setTrailSearch(''); setTrailActionFilter('ALL'); }}
              filters={
                <>
                  <span className="px-2 py-0.5 rounded-md border border-solid border-line bg-raised text-[11.5px] font-semibold text-ink tabular-nums whitespace-nowrap">
                    Handover Trail: {filteredTrailLogs.length}
                  </span>
                  <select aria-label="Trail action" value={trailActionFilter} onChange={(e) => setTrailActionFilter(e.target.value)} className={UFB_SELECT_CLASS}>
                    <option value="ALL">All Actions</option>
                    <option value="ISSUE">ISSUE</option>
                    <option value="TRANSFER">TRANSFER</option>
                    <option value="RETURN">RETURN</option>
                    <option value="ACKNOWLEDGE">ACKNOWLEDGE</option>
                    <option value="RETIRE">RETIRE</option>
                  </select>
                </>
              }
              viewToggle={trailView.toggle}
            />
            {filteredTrailLogs.length === 0 ? (
              <div className="p-6 text-center rounded-xl border border-dashed border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-raised,#f8fafc)]/50 text-xs text-[var(--spc-view-muted,#64748b)]">No handover history recorded yet.</div>
            ) : (
              <div className="border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden">
                <div className={trailView.props.view === 'tiles' ? 'overflow-visible' : 'overflow-auto max-h-[420px] min-h-[160px]'}>
                  <MobileTableView {...trailView.props}>
                  <table data-column-resize-managed="true" className="table-fixed w-full border-collapse text-xs" style={{ minWidth: trailTotalMinWidth }}>
                    <thead>
                      <tr className="bg-[var(--spc-view-raised,#f8fafc)] text-left text-[11px] font-semibold uppercase tracking-wider text-[var(--spc-view-muted,#64748b)]">
                        <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: trailResize.colWidths.ts, minWidth: TRAIL_MIN_WIDTHS.ts }}>
                          Date &amp; Time (IST)
                          <ColumnResizer colKey="ts" isResizing={trailResize.resizingCol === 'ts'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: trailResize.colWidths.action, minWidth: TRAIL_MIN_WIDTHS.action }}>
                          Action
                          <ColumnResizer colKey="action" isResizing={trailResize.resizingCol === 'action'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: trailResize.colWidths.asset, minWidth: TRAIL_MIN_WIDTHS.asset }}>
                          Asset
                          <ColumnResizer colKey="asset" isResizing={trailResize.resizingCol === 'asset'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: trailResize.colWidths.emp, minWidth: TRAIL_MIN_WIDTHS.emp }}>
                          Employee
                          <ColumnResizer colKey="emp" isResizing={trailResize.resizingCol === 'emp'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: trailResize.colWidths.cond, minWidth: TRAIL_MIN_WIDTHS.cond }}>
                          Condition
                          <ColumnResizer colKey="cond" isResizing={trailResize.resizingCol === 'cond'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, width: trailResize.colWidths.acc, minWidth: TRAIL_MIN_WIDTHS.acc }}>
                          Accessories
                          <ColumnResizer colKey="acc" isResizing={trailResize.resizingCol === 'acc'} onResizeStart={trailResize.handleResizeStart} onReset={trailResize.resetColWidth} />
                        </th>
                        <th className="px-3 py-2.5" style={{ ...STICKY_TH_BASE_STYLE, minWidth: TRAIL_MIN_WIDTHS.actor }}>
                          Processed By / Remarks
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {trailPag.visibleRows.map((log) => {
                        const assetObj = assetById.get(log.asset_id);
                        const accList = Array.isArray(log.accessories_json) ? log.accessories_json : [];
                        return (
                          <tr key={log.id} className="border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] hover:bg-[var(--spc-view-info-bg,#f8fafc)] transition-colors">
                            <td className="px-3 py-2.5 text-[11px] whitespace-nowrap tabular-nums text-[var(--spc-view-muted,#475569)]">{formatISTDateTime(log.created_at)}</td>
                            <td className="px-3 py-2.5 font-bold text-[11px]">{log.action_type}</td>
                            <td className="px-3 py-2.5 font-semibold text-indigo-600">
                              {assetObj ? `${assetObj.asset_tag} · ${assetObj.asset_name}` : 'Asset'}
                            </td>
                            <td className="px-3 py-2.5">
                              {formatEmployeeDisplay(log.emp_name || 'Employee', log.emp_code, 'code_name')}
                            </td>
                            <td className="px-3 py-2.5 text-[11px]">{log.condition_grade || '—'}</td>
                            <td className="px-3 py-2.5 text-[11px] text-[var(--spc-view-muted,#475569)]">{accList.length > 0 ? accList.join(', ') : '—'}</td>
                            <td className="px-3 py-2.5 text-[11px]">
                              <div className="font-semibold text-[var(--spc-view-text,#0f172a)]">{log.actor_name || 'Admin'}</div>
                              {log.remarks && <div className="text-[10px] text-[var(--spc-view-muted,#64748b)] mt-0.5">{log.remarks}</div>}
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
                                  className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-solid border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[10px] font-semibold cursor-pointer transition-colors"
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
                <div className="border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] px-3 py-1">
                  <StandardTablePagination
                    currentPage={trailPag.currentPage}
                    totalRecords={trailPag.totalRecords}
                    pageSize={trailPag.pageSize}
                    onPageChange={trailPag.onPageChange}
                    onPageSizeChange={trailPag.onPageSizeChange}
                  />
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Issue / Transfer / Return Modal */}
      {actionModal && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-2.5 md:p-4">
          <form onSubmit={handleCustodySubmit} className={`bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-h-[92vh] overflow-y-auto p-4 md:p-6 ${showCustodySign ? 'max-w-[680px]' : 'max-w-[510px]'}`}>
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">
                {actionModal.actionType === 'RETURN'
                  ? 'Return Asset to Pool'
                  : actionModal.actionType === 'RETIRE'
                    ? 'Retire Company Asset'
                    : actionModal.actionType === 'TRANSFER'
                      ? 'Transfer Asset to Employee'
                      : 'Issue Asset to Employee'} — {actionModal.asset.asset_tag}
              </h3>
              <button type="button" onClick={() => setActionModal(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            {(actionModal.actionType === 'RETURN' || actionModal.actionType === 'TRANSFER') && actionModal.asset.assigned_emp_name && (
              <div className={`mb-3.5 px-3 py-2.5 rounded-xl border border-solid text-xs font-semibold ${
                actionModal.actionType === 'TRANSFER'
                  ? 'bg-indigo-50/80 border-indigo-200 text-indigo-800'
                  : 'bg-amber-50/80 border-amber-200 text-amber-800'
              }`}>
                {actionModal.actionType === 'TRANSFER' ? 'Current Holder (Releasing Asset): ' : 'Returning Employee: '}
                {formatEmployeeDisplay(actionModal.asset.assigned_emp_name, actionModal.asset.assigned_emp_code, 'name_code')}
                {actionModal.asset.assigned_department ? ` · ${actionModal.asset.assigned_department}` : ''}
              </div>
            )}
            <div className="flex flex-col gap-3">
              {(actionModal.actionType === 'ISSUE' || actionModal.actionType === 'TRANSFER') ? (
                <>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Select Employee (Emp ID / Name) *</label>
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
                    <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Issue / Handover Date</label>
                    <input
                      type="date"
                      value={issuedDate}
                      onChange={(e) => setIssuedDate(e.target.value)}
                      className={fullInputClass}
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] block mb-1.5">Accessories Handed Over</label>
                    <div className="flex flex-wrap gap-1.5">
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
                              className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer transition-colors ${
                                checked
                                  ? 'font-bold border border-solid border-teal-500 bg-teal-50 text-teal-800'
                                  : isRec
                                    ? 'font-semibold border border-dashed border-indigo-400 bg-indigo-50 text-indigo-700'
                                    : 'font-medium border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-transparent text-[var(--spc-view-text,#334155)] hover:bg-[var(--spc-view-raised,#f8fafc)]'
                              }`}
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
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Post-Return Status</label>
                  <select value={returnStatus} onChange={(e) => setReturnStatus(e.target.value)} className={fullInputClass}>
                    <option value="AVAILABLE">Available (Ready for Re-Issue)</option>
                    <option value="SAFE_CUSTODY">Safe Custody (SIM / Vault Custody)</option>
                    <option value="HOLD">Hold</option>
                    <option value="INACTIVE">InActive</option>
                    <option value="IN_REPAIR">Send to Repair / Maintenance</option>
                    <option value="DEREGISTERED">DeRegistered (SIM Closed)</option>
                  </select>
                </div>
              ) : (
                <div className="px-3 py-2.5 rounded-xl bg-red-50 border border-solid border-red-200 text-xs text-red-800">
                  Retiring this asset will mark it permanently inactive (`RETIRED`) and remove it from active issue/pool workflows.
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Condition Grade</label>
                <select value={conditionGrade} onChange={(e) => setConditionGrade(e.target.value)} className={fullInputClass}>
                  {['NEW', 'GOOD', 'FAIR', 'DAMAGED'].map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Remarks / Damage Notes</label>
                <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="Handover / inspection notes..." className={fullInputClass} />
              </div>

              {(actionModal.actionType === 'RETURN' || actionModal.actionType === 'TRANSFER') && (
                <div className="border border-dashed border-[var(--spc-view-border,#cbd5e1)] rounded-xl p-3 bg-[var(--spc-view-raised,#f8fafc)]/70">
                  <div className="flex justify-between items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setShowCustodySign((s) => !s)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-teal-200 text-teal-800 text-[11px] font-semibold cursor-pointer transition-colors ${
                        showCustodySign ? 'bg-teal-50' : 'bg-[var(--spc-view-surface,#fff)] hover:bg-teal-50'
                      }`}
                    >
                      <PenTool size={12} />
                      {showCustodySign
                        ? 'Hide Signature Pads'
                        : actionModal.actionType === 'RETURN'
                          ? 'Capture Return Signatures & Photo (Optional)'
                          : 'Outgoing Holder Release Sign (Optional)'}
                    </button>
                    <span className="text-[10px] text-[var(--spc-view-muted,#64748b)]">
                      {actionModal.actionType === 'RETURN'
                        ? 'Remote ho to neeche "Return & Open QR Receipt" se link bhej sakte hain'
                        : 'Naye holder ka Ack/QR sign Transfer ke baad open hoga'}
                    </span>
                  </div>

                  {showCustodySign && (
                    <div className="mt-3 flex flex-col gap-3">
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3">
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
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f1f5f9)] text-xs font-semibold cursor-pointer transition-colors">
                          <Camera size={12} /> {custodyPhoto ? 'Retake Condition Photo' : 'Attach Condition Photo'}
                          <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => handleCustodyPhotoSelect(e.target.files?.[0])} />
                        </label>
                        {custodyPhoto && (
                          <span className="text-[11px] font-bold text-emerald-700">Photo attached ✓</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-3.5 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] flex-wrap">
                <button type="button" onClick={() => setActionModal(null)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer text-xs font-semibold">Cancel</button>
                {onOpenQr && actionModal.actionType !== 'RETIRE' && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => submitCustodyAction({ openQrAfter: true })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-solid border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <QrCode size={13} />
                    {actionModal.actionType === 'RETURN'
                      ? 'Return & Open Return QR Receipt'
                      : actionModal.actionType === 'TRANSFER'
                        ? 'Transfer & Open New Holder QR'
                        : 'Issue & Open QR Receipt'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className={`px-4 py-2 rounded-xl border-0 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors ${
                    actionModal.actionType === 'RETURN' || actionModal.actionType === 'RETIRE' ? 'bg-red-600 hover:bg-red-700' : 'bg-teal-700 hover:bg-teal-800'
                  }`}
                >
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
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1000] flex items-center justify-center p-2.5 md:p-4">
          <form onSubmit={handleBulkReturnSubmit} className={`bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-h-[92vh] overflow-y-auto p-4 md:p-6 ${showCustodySign ? 'max-w-[680px]' : 'max-w-[500px]'}`}>
            <div className="flex justify-between items-center pb-3.5 mb-3.5 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">
                Return All Assets ({bulkReturnGroup.assets.length}) — {bulkReturnGroup.emp_name}
              </h3>
              <button type="button" onClick={() => setBulkReturnGroup(null)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>
            <div className="px-3 py-2 rounded-xl bg-[var(--spc-view-raised,#f8fafc)] border border-solid border-[var(--spc-view-border,#e2e8f0)] text-xs text-[var(--spc-view-muted,#475569)] mb-4">
              Items: <strong className="text-[var(--spc-view-text,#0f172a)] font-mono">{bulkReturnGroup.assets.map((a) => a.asset_tag).join(', ')}</strong>
            </div>
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Post-Return Status</label>
                  <select value={returnStatus} onChange={(e) => setReturnStatus(e.target.value)} className={fullInputClass}>
                    <option value="AVAILABLE">Available (Ready for Re-Issue)</option>
                    <option value="SAFE_CUSTODY">Safe Custody (SIM / Vault Custody)</option>
                    <option value="HOLD">Hold</option>
                    <option value="INACTIVE">InActive</option>
                    <option value="IN_REPAIR">Send to Repair / Maintenance</option>
                    <option value="DEREGISTERED">DeRegistered (SIM Closed)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Condition Grade</label>
                  <select value={conditionGrade} onChange={(e) => setConditionGrade(e.target.value)} className={fullInputClass}>
                    {['NEW', 'GOOD', 'FAIR', 'DAMAGED'].map((g) => <option key={g} value={g}>{g}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Remarks / Clearance Notes</label>
                <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Exit clearance / Role transfer" className={fullInputClass} />
              </div>
              <div className="border border-dashed border-[var(--spc-view-border,#cbd5e1)] rounded-xl p-3 bg-[var(--spc-view-raised,#f8fafc)]/70">
                <div className="flex justify-between items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShowCustodySign((s) => !s)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-teal-200 text-teal-800 text-[11px] font-semibold cursor-pointer transition-colors ${
                      showCustodySign ? 'bg-teal-50' : 'bg-[var(--spc-view-surface,#fff)] hover:bg-teal-50'
                    }`}
                  >
                    <PenTool size={12} /> {showCustodySign ? 'Hide Signature Pads' : 'Capture Clearance Signatures & Photo (Optional)'}
                  </button>
                  <span className="text-[10px] text-[var(--spc-view-muted,#64748b)]">Remote employee ke liye QR link bhi generate ho sakta hai</span>
                </div>
                {showCustodySign && (
                  <div className="mt-3 flex flex-col gap-3">
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3">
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
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f1f5f9)] text-xs font-semibold cursor-pointer transition-colors">
                        <Camera size={12} /> {custodyPhoto ? 'Retake Condition Photo' : 'Attach Condition Photo'}
                        <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => handleCustodyPhotoSelect(e.target.files?.[0])} />
                      </label>
                      {custodyPhoto && (
                        <span className="text-[11px] font-bold text-emerald-700">Photo attached ✓</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
              <div className="flex justify-end gap-2.5 pt-3.5 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)] flex-wrap">
                <button type="button" onClick={() => setBulkReturnGroup(null)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer text-xs font-semibold">Cancel</button>
                {onOpenHolderReceipt && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => submitBulkReturn({ openQrAfter: true })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-solid border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <QrCode size={13} /> Return All &amp; Open Clearance QR
                  </button>
                )}
                <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl border-0 bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors">
                  {saving ? 'Returning...' : `Confirm Return All (${bulkReturnGroup.assets.length})`}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Bulk Issue Multiple Assets Modal */}
      {bulkIssueModal && (
        <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px] z-[1050] flex items-center justify-center p-2.5 md:p-4">
          <form onSubmit={handleBulkIssueSubmit} className="bg-[var(--spc-view-surface,#fff)] text-[var(--spc-view-text,#0f172a)] border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-2xl shadow-2xl w-full max-w-[700px] max-h-[90vh] overflow-y-auto p-4 md:p-6">
            <div className="flex justify-between items-center pb-3.5 mb-4 border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <h3 className="m-0 text-base font-extrabold tracking-tight">
                Issue Multiple Assets to Employee ({bulkSelectedIds.length} Selected)
              </h3>
              <button type="button" onClick={() => setBulkIssueModal(false)} className="w-8 h-8 rounded-lg inline-flex items-center justify-center bg-transparent hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-muted,#64748b)] border-0 cursor-pointer"><X size={18} /></button>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-3.5 mb-4">
              <div className="col-span-full">
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Select Employee (Emp ID / Name) *</label>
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
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Issue / Handover Date</label>
                <input type="date" value={issuedDate} onChange={(e) => setIssuedDate(e.target.value)} className={fullInputClass} />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Condition Grade</label>
                <select value={bulkCondition} onChange={(e) => setBulkCondition(e.target.value)} className={fullInputClass}>
                  <option value="">Keep Each Asset&apos;s Existing</option>
                  {['NEW', 'GOOD', 'FAIR', 'DAMAGED'].map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div className="col-span-full">
                <label className="block text-[11px] font-semibold text-[var(--spc-view-muted,#475569)] mb-1">Remarks</label>
                <input value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. New joiner IT kit / Desk allocation" className={fullInputClass} />
              </div>
            </div>

            <div className="border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl overflow-hidden mb-5">
              <div className="flex justify-between items-center flex-wrap gap-2 px-3 py-2.5 bg-[var(--spc-view-raised,#f8fafc)] border-0 border-b border-solid border-[var(--spc-view-border,#e2e8f0)]">
                <input
                  value={bulkAssetSearch}
                  onChange={(e) => setBulkAssetSearch(e.target.value)}
                  placeholder="Search available assets by tag, name, category, serial..."
                  className={`${inputClass} w-full sm:w-[290px]`}
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const availIds = bulkEligibleAssets.filter((a) => a.status === 'AVAILABLE').map((a) => a.id);
                      setBulkSelectedIds((prev) => Array.from(new Set([...prev, ...availIds])));
                    }}
                    className="px-3 py-1.5 rounded-lg border border-solid border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    Select Pool Available
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkSelectedIds([])}
                    className="px-3 py-1.5 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f1f5f9)] text-[var(--spc-view-text,#0f172a)] text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    Clear ({bulkSelectedIds.length})
                  </button>
                </div>
              </div>
              <div className="max-h-[250px] overflow-y-auto">
                {bulkEligibleAssets.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[var(--spc-view-muted,#64748b)]">No eligible assets match your search.</div>
                ) : (
                  bulkEligibleAssets.map((a) => {
                    const checked = bulkSelectedIds.includes(a.id);
                    return (
                      <label
                        key={a.id}
                        className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 border-0 border-b border-solid border-[var(--spc-view-border,#f1f5f9)] cursor-pointer text-xs transition-colors ${
                          checked ? 'bg-teal-50/70' : 'bg-transparent hover:bg-[var(--spc-view-raised,#f8fafc)]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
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
                            <div className="font-semibold">
                              <span className="font-mono text-indigo-600">{a.asset_tag}</span> · {a.asset_name}
                            </div>
                            <div className="text-[11px] text-[var(--spc-view-muted,#64748b)]">
                              {a.asset_category} {a.serial_or_imei ? `· ${a.serial_or_imei}` : ''} · {a.branch_name}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap ${
                            a.status === 'AVAILABLE'
                              ? 'bg-emerald-50 text-emerald-700'
                              : a.status === 'ASSIGNED'
                                ? 'bg-blue-50 text-blue-700'
                                : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {a.status === 'ASSIGNED' ? `Reassign (${a.assigned_emp_code || a.assigned_emp_name || 'Staff'})` : a.status}
                        </span>
                      </label>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-3.5 border-0 border-t border-solid border-[var(--spc-view-border,#e2e8f0)]">
              <button type="button" onClick={() => setBulkIssueModal(false)} className="px-4 py-2 rounded-xl border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer text-xs font-semibold">Cancel</button>
              <button
                type="submit"
                disabled={saving || bulkSelectedIds.length === 0}
                className={`px-4 py-2 rounded-xl border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shadow-sm transition-colors ${
                  saving || bulkSelectedIds.length === 0 ? 'opacity-50' : 'opacity-100'
                }`}
              >
                {saving ? 'Issuing...' : `Issue ${bulkSelectedIds.length} Selected Item(s)`}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
