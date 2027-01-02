'use client';

import React from 'react';
import { Smartphone, Check, X } from 'lucide-react';
import { PLATFORM_ACCESS_OPTIONS } from '@/utils/permissionUtils';

/**
 * Normalizes an optional platforms map ({ web, windows, android, ios }) into explicit booleans.
 * Missing or undefined flags default to true for backward compatibility.
 */
export function resolveNormalizedPlatforms(platformsMap = null, parentPlatformsMap = null) {
  const result = {};
  for (const opt of PLATFORM_ACCESS_OPTIONS) {
    const parentAllowed = !parentPlatformsMap || parentPlatformsMap[opt.key] !== false;
    const selfAllowed = !platformsMap || platformsMap[opt.key] !== false;
    result[opt.key] = parentAllowed && selfAllowed;
  }
  return result;
}

/**
 * Checks whether any platform has been explicitly disabled.
 */
export function hasPlatformRestrictions(platformsMap = null) {
  if (!platformsMap || typeof platformsMap !== 'object') return false;
  return PLATFORM_ACCESS_OPTIONS.some(opt => platformsMap[opt.key] === false);
}

/**
 * Toggles a single platform key inside an optional platforms map.
 * Returns null if all 4 platforms are enabled (keeps JSON clean & backward compatible).
 */
export function togglePlatformKeyInMap(existingMap = null, platformKey) {
  const normalized = resolveNormalizedPlatforms(existingMap);
  normalized[platformKey] = !normalized[platformKey];
  return hasPlatformRestrictions(normalized) ? normalized : null;
}

/**
 * Cleans an optional platforms map for persistence: returns undefined when all 4 are allowed.
 */
export function cleanPlatformsForSave(existingMap = null) {
  if (!hasPlatformRestrictions(existingMap)) return undefined;
  return resolveNormalizedPlatforms(existingMap);
}

/**
 * Layer 1: User / Role Global Login Device Allowance Bar.
 */
export function AllowedPlatformsBar({ allowedPlatforms = null, onTogglePlatform, onAllowAll }) {
  const normalized = resolveNormalizedPlatforms(allowedPlatforms);
  const restrictedCount = PLATFORM_ACCESS_OPTIONS.filter(opt => !normalized[opt.key]).length;

  return (
    <div className="crm-saas-card shrink-0 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-1.5 md:gap-2 border-0 border-b border-solid border-line bg-raised px-3 py-2 md:px-5 md:py-3">
        <div className="flex flex-wrap items-center gap-1.5 md:gap-2 text-[0.8rem] md:text-[0.9rem] font-bold text-ink">
          <Smartphone size={15} className="shrink-0 text-blue-600" />
          <span className="md:hidden">Allowed Devices</span>
          <span className="hidden md:inline">Allowed Login Devices / Platforms (Layer 1)</span>
          <span
            className={`inline-flex items-center rounded-full border border-solid px-2 py-0.5 text-[0.65rem] md:text-[0.7rem] font-bold tabular-nums ${
              restrictedCount === 0
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-600'
            }`}
          >
            <span className="md:hidden">{4 - restrictedCount}/4 ON</span>
            <span className="hidden md:inline">{restrictedCount === 0 ? 'All 4 Platforms Allowed' : `${4 - restrictedCount}/4 Enabled`}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden md:inline text-[0.74rem] text-muted">
            Uncheck a device to block CRM login from that platform
          </span>
          {restrictedCount > 0 && typeof onAllowAll === 'function' && (
            <button
              type="button"
              onClick={onAllowAll}
              className="cursor-pointer rounded-md border border-solid border-blue-500/30 bg-blue-500/10 px-2 py-0.5 md:px-2.5 md:py-1 text-[0.68rem] md:text-[0.72rem] font-semibold text-blue-600 transition-colors hover:bg-blue-500/20"
            >
              Allow All
            </button>
          )}
        </div>
      </div>

      {/* Compact 2×2 mobile toggle grid; full bordered cards on md+ */}
      <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(195px,1fr))] gap-1.5 md:gap-2.5 p-2.5 md:p-4">
        {PLATFORM_ACCESS_OPTIONS.map(opt => {
          const isChecked = normalized[opt.key];
          return (
            <label
              key={opt.key}
              className={`flex cursor-pointer select-none items-center gap-1.5 md:gap-2.5 rounded-lg border border-solid px-2 py-1.5 md:px-3 md:py-2 transition-all ${
                isChecked ? '' : 'border-red-500/30 bg-red-500/10'
              }`}
              style={
                isChecked
                  ? {
                      borderColor: opt.color,
                      backgroundColor: `${opt.color}14`
                    }
                  : undefined
              }
            >
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => onTogglePlatform(opt.key)}
                className="h-3.5 w-3.5 md:h-[1.05rem] md:w-[1.05rem] shrink-0 cursor-pointer border-0"
                style={{ accentColor: opt.color }}
              />
              <span className="text-[0.85rem] md:text-[0.95rem] leading-none">{opt.emoji}</span>
              <div className="min-w-0 flex-1">
                <div className={`text-[0.74rem] md:text-[0.82rem] font-bold truncate ${isChecked ? 'text-ink' : 'text-red-600'}`}>
                  <span className="md:hidden">{opt.shortLabel}</span>
                  <span className="hidden md:inline">{opt.label}</span>
                </div>
                <div
                  className={`hidden md:block text-[0.69rem] font-semibold ${isChecked ? '' : 'text-red-600'}`}
                  style={isChecked ? { color: opt.color } : undefined}
                >
                  {isChecked ? 'Login Allowed' : 'Blocked on this Device'}
                </div>
              </div>
              <span
                className={`md:hidden text-[0.62rem] font-bold px-1.5 py-0.5 rounded-full shrink-0 ${
                  isChecked ? 'text-emerald-700 dark:text-emerald-300 bg-emerald-500/12' : 'text-red-600 bg-red-500/15'
                }`}
              >
                {isChecked ? 'ON' : 'OFF'}
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Layer 2: Compact 4-Platform Toggle Pills rendered inside the Matrix table cell.
 */
export function PlatformRowPills({
  platforms = null,
  parentPlatforms = null,
  disabled = false,
  compact = false,
  onToggle
}) {
  const effective = resolveNormalizedPlatforms(platforms, parentPlatforms);

  return (
    <div
      className={`${compact ? 'grid grid-cols-4 gap-1 w-full' : 'flex flex-nowrap items-center justify-center gap-1'} ${
        disabled ? 'opacity-45' : 'opacity-100'
      }`}
    >
      {PLATFORM_ACCESS_OPTIONS.map(opt => {
        const parentBlocked = parentPlatforms && parentPlatforms[opt.key] === false;
        const allowed = effective[opt.key];
        const pillDisabled = disabled || parentBlocked;

        return (
          <button
            key={opt.key}
            type="button"
            disabled={pillDisabled}
            onClick={() => !pillDisabled && onToggle(opt.key)}
            title={
              parentBlocked
                ? `${opt.label}: Blocked at parent module level`
                : `${opt.label}: ${allowed ? 'Enabled (click to hide on this platform)' : 'Hidden (click to allow on this platform)'}`
            }
            className={`inline-flex items-center justify-center gap-0.5 whitespace-nowrap rounded-md border border-solid font-bold leading-snug transition-all ${
              compact ? 'px-1.5 py-1 text-[0.66rem] min-h-[28px]' : 'px-1.5 py-0.5 text-[0.68rem]'
            } ${
              pillDisabled ? 'cursor-not-allowed' : 'cursor-pointer'
            } ${
              allowed
                ? 'no-underline'
                : 'border-line-strong bg-raised text-muted line-through'
            }`}
            style={
              allowed
                ? {
                    borderColor: `${opt.color}66`,
                    backgroundColor: `${opt.color}14`,
                    color: opt.color
                  }
                : undefined
            }
          >
            <span>{opt.shortLabel}</span>
            {allowed ? <Check size={9} strokeWidth={3} /> : <X size={9} strokeWidth={2.5} />}
          </button>
        );
      })}
    </div>
  );
}
