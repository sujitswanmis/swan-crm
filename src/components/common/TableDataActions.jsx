'use client';

import React, { createContext, useContext, useMemo, useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Download,
  Upload,
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Loader2,
  Check
} from 'lucide-react';
import { canUserExportData, canUserImportData } from '@/utils/permissionUtils';

const DataPowerContext = createContext({
  canExport: false,
  canImport: false,
  provided: false
});

export function DataPowerProvider({ moduleAccess, userRole, userEmail = '', children }) {
  const value = useMemo(
    () => ({
      canExport: canUserExportData(moduleAccess, userRole, userEmail),
      canImport: canUserImportData(moduleAccess, userRole, userEmail),
      provided: true
    }),
    [moduleAccess, userRole, userEmail]
  );

  return <DataPowerContext.Provider value={value}>{children}</DataPowerContext.Provider>;
}

/**
 * Resolve effective Import / Export powers.
 * Always enforces Manage Access -> Additional Powers (`can_export_data` / `can_import_data`).
 * Optional `canExportOverride` / `canImportOverride` can ONLY make access stricter (`&&`).
 */
export function useDataPowers({
  moduleAccess,
  userRole,
  userEmail = '',
  canExportOverride = true,
  canImportOverride = true
} = {}) {
  const ctx = useContext(DataPowerContext);
  const baseExport = ctx.provided
    ? ctx.canExport
    : moduleAccess !== undefined || userRole !== undefined
      ? canUserExportData(moduleAccess, userRole, userEmail)
      : false;
  const baseImport = ctx.provided
    ? ctx.canImport
    : moduleAccess !== undefined || userRole !== undefined
      ? canUserImportData(moduleAccess, userRole, userEmail)
      : false;

  return {
    canExport: Boolean(baseExport) && Boolean(canExportOverride),
    canImport: Boolean(baseImport) && Boolean(canImportOverride)
  };
}

const SIZE_CLASSES = {
  xs: { h: 'h-[30px]', px: 'px-2.5', caretPx: 'px-1.5', text: 'text-[11.5px]', icon: 13 },
  sm: { h: 'h-9', px: 'px-3', caretPx: 'px-2', text: 'text-[13px]', icon: 14 }
};

/**
 * Clean SaaS Split Export Button:
 * - Left click: instant 1-click Excel (.xlsx) download (or CSV if only CSV provided).
 * - Right caret: portal dropdown (never clipped by overflow-hidden) with Excel (.xlsx) / CSV (.csv) + optional scope.
 * - Automatically hidden when Manage Access -> Additional Powers (`can_export_data`) is OFF.
 */
export function ExportSplitButton({
  onExportExcel,
  onExportCsv,
  filteredCount,
  totalCount,
  scope = 'filtered',
  onScopeChange,
  disabled = false,
  exporting = false,
  label = 'Export',
  size = 'sm',
  allowExport = true,
  title,
  className = ''
}) {
  const { canExport } = useDataPowers({ canExportOverride: allowExport });
  const [open, setOpen] = useState(false);
  const [internalBusy, setInternalBusy] = useState(false);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 });
  const containerRef = useRef(null);
  const menuRef = useRef(null);

  const updateMenuPosition = useCallback(() => {
    if (!containerRef.current || typeof window === 'undefined') return;
    const rect = containerRef.current.getBoundingClientRect();
    const menuWidth = 230;
    const estHeight = 200;
    const left = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const shouldFlipUp = rect.bottom + estHeight + 12 > window.innerHeight && rect.top > estHeight + 20;
    const top = shouldFlipUp ? Math.max(8, rect.top - (menuRef.current?.offsetHeight || estHeight) - 6) : rect.bottom + 6;
    setMenuPos({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    updateMenuPosition();
    const onPointerDown = (e) => {
      const inTrigger = containerRef.current && containerRef.current.contains(e.target);
      const inMenu = menuRef.current && menuRef.current.contains(e.target);
      if (!inTrigger && !inMenu) {
        setOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onViewportChange = () => updateMenuPosition();
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onViewportChange);
    window.addEventListener('scroll', onViewportChange, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onViewportChange);
      window.removeEventListener('scroll', onViewportChange, true);
    };
  }, [open, updateMenuPosition]);

  if (!canExport || (!onExportExcel && !onExportCsv)) return null;

  const isBusy = Boolean(exporting || internalBusy);
  const sz = SIZE_CLASSES[size] || SIZE_CLASSES.sm;
  const hasScopeToggle = typeof onScopeChange === 'function' && totalCount !== undefined;
  const hasBothFormats = Boolean(onExportExcel && onExportCsv);
  const showDropdown = hasBothFormats || hasScopeToggle;

  const runHandler = async (fn, fmt) => {
    if (!fn || isBusy || disabled) return;
    setOpen(false);
    try {
      const result = fn(scope, fmt);
      if (result && typeof result.then === 'function') {
        setInternalBusy(true);
        await result;
      }
    } finally {
      setInternalBusy(false);
    }
  };

  const primaryHandler = onExportExcel || onExportCsv;
  const primaryFormat = onExportExcel ? 'xlsx' : 'csv';
  const singleLabel =
    !showDropdown && label === 'Export'
      ? onExportExcel
        ? 'Export Excel'
        : 'Export CSV'
      : label;

  const scopeSummary =
    filteredCount !== undefined && totalCount !== undefined
      ? scope === 'all'
        ? `Exporting all ${Number(totalCount).toLocaleString('en-IN')} rows`
        : `Exporting ${Number(filteredCount).toLocaleString('en-IN')} filtered rows`
      : filteredCount !== undefined
        ? `Exporting ${Number(filteredCount).toLocaleString('en-IN')} rows`
        : null;

  const menuElement =
    open && showDropdown && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{ top: menuPos.top, left: menuPos.left }}
            className="fixed z-[100080] w-[230px] rounded-xl border border-solid border-line bg-surface shadow-2xl p-1.5 text-left"
          >
            {scopeSummary && (
              <div className="px-2.5 py-1.5 text-[10.5px] font-semibold text-muted border-0 border-b border-solid border-line mb-1">
                {scopeSummary}
              </div>
            )}

            {hasScopeToggle && (
              <div className="px-1.5 pb-1.5 mb-1 border-0 border-b border-solid border-line">
                <div className="text-[10px] font-bold uppercase tracking-wider text-muted px-1 mb-1">
                  Scope
                </div>
                <div className="grid grid-cols-2 gap-1 bg-canvas rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => onScopeChange('filtered')}
                    className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md border-0 text-[11px] font-semibold cursor-pointer transition-colors ${
                      scope !== 'all'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    {scope !== 'all' && <Check size={11} className="text-accent" />}
                    Filtered{filteredCount !== undefined ? ` (${filteredCount})` : ''}
                  </button>
                  <button
                    type="button"
                    onClick={() => onScopeChange('all')}
                    className={`flex items-center justify-center gap-1 py-1 px-1.5 rounded-md border-0 text-[11px] font-semibold cursor-pointer transition-colors ${
                      scope === 'all'
                        ? 'bg-surface text-ink shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    {scope === 'all' && <Check size={11} className="text-accent" />}
                    All ({totalCount})
                  </button>
                </div>
              </div>
            )}

            {onExportExcel && (
              <button
                type="button"
                role="menuitem"
                onClick={() => runHandler(onExportExcel, 'xlsx')}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border-0 bg-transparent hover:bg-raised text-ink text-xs font-semibold cursor-pointer text-left transition-colors"
              >
                <FileSpreadsheet size={15} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div>Excel (.xlsx)</div>
                  <div className="text-[10px] font-normal text-muted">Formatted sheet</div>
                </div>
              </button>
            )}

            {onExportCsv && (
              <button
                type="button"
                role="menuitem"
                onClick={() => runHandler(onExportCsv, 'csv')}
                className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border-0 bg-transparent hover:bg-raised text-ink text-xs font-semibold cursor-pointer text-left transition-colors"
              >
                <FileText size={15} className="text-sky-600 dark:text-sky-400 shrink-0" />
                <div className="min-w-0">
                  <div>CSV (.csv)</div>
                  <div className="text-[10px] font-normal text-muted">Raw / fast export</div>
                </div>
              </button>
            )}
          </div>,
          document.body
        )
      : null;

  return (
    <div ref={containerRef} className={`relative inline-flex shrink-0 ${className}`.trim()}>
      <div
        className={`inline-flex items-stretch rounded-lg border border-solid border-line bg-surface overflow-hidden shadow-xs ${
          disabled ? 'opacity-60' : ''
        }`}
      >
        <button
          type="button"
          disabled={disabled || isBusy}
          title={title || (onExportExcel ? 'Download Excel (.xlsx)' : 'Download CSV (.csv)')}
          onClick={() => runHandler(primaryHandler, primaryFormat)}
          className={`inline-flex items-center gap-1.5 ${sz.h} ${sz.px} ${sz.text} font-semibold text-ink bg-transparent hover:bg-raised border-0 cursor-pointer disabled:cursor-not-allowed whitespace-nowrap transition-colors`}
        >
          {isBusy ? (
            <Loader2 size={sz.icon} className="animate-spin text-accent shrink-0" />
          ) : (
            <Download size={sz.icon} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span>{isBusy ? 'Exporting...' : singleLabel}</span>
        </button>

        {showDropdown && (
          <button
            type="button"
            disabled={disabled || isBusy}
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label="More export options"
            onClick={() => setOpen((prev) => !prev)}
            className={`inline-flex items-center justify-center ${sz.h} ${sz.caretPx} bg-transparent hover:bg-raised text-muted hover:text-ink border-0 border-l border-solid border-line cursor-pointer disabled:cursor-not-allowed transition-colors`}
          >
            <ChevronDown size={13} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {menuElement}
    </div>
  );
}

/**
 * Clean Import trigger button.
 * Automatically hidden when Manage Access -> Additional Powers (`can_import_data`) is OFF.
 */
export function ImportActionButton({
  onClick,
  label = 'Import',
  disabled = false,
  loading = false,
  size = 'sm',
  allowImport = true,
  title = 'Bulk import from Excel (.xlsx) or CSV',
  className = ''
}) {
  const { canImport } = useDataPowers({ canImportOverride: allowImport });
  if (!canImport || !onClick) return null;

  const sz = SIZE_CLASSES[size] || SIZE_CLASSES.sm;
  return (
    <button
      type="button"
      disabled={disabled || loading}
      onClick={onClick}
      title={title}
      className={`inline-flex items-center gap-1.5 ${sz.h} ${sz.px} ${sz.text} font-semibold rounded-lg border border-solid border-line bg-surface hover:bg-raised text-ink cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors ${className}`.trim()}
    >
      {loading ? (
        <Loader2 size={sz.icon} className="animate-spin text-accent shrink-0" />
      ) : (
        <Upload size={sz.icon} className="text-accent shrink-0" />
      )}
      <span>{label}</span>
    </button>
  );
}

/**
 * Clean formatted `.xlsx` Template download button for use inside Import modals.
 * Respects `can_import_data` Additional Power.
 */
export function TemplateDownloadButton({
  onClick,
  label = 'Download Template (.xlsx)',
  disabled = false,
  loading = false,
  allowImport = true,
  title = 'Download formatted Excel (.xlsx) import template',
  className = ''
}) {
  const { canImport } = useDataPowers({ canImportOverride: allowImport });
  if (!canImport || !onClick) return null;

  return (
    <button
      type="button"
      disabled={disabled || loading}
      onClick={onClick}
      title={title}
      className={`inline-flex items-center gap-1.5 h-9 px-3 text-[13px] font-semibold rounded-lg border border-solid border-emerald-500/35 bg-emerald-500/10 hover:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap shrink-0 transition-colors ${className}`.trim()}
    >
      {loading ? (
        <Loader2 size={14} className="animate-spin shrink-0" />
      ) : (
        <FileSpreadsheet size={14} className="shrink-0" />
      )}
      <span>{label}</span>
    </button>
  );
}
