'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MapPin, ChevronDown, Search, X, UserCheck } from 'lucide-react';
import { getSalesTargetLocations } from '@/app/actions/salesTargetLocations';
import {
  buildSalesTargetScopeKey,
  getSalesTargetSnapshot,
  saveSalesTargetSnapshot,
  mergeDeltaRows,
  SALES_TARGET_LOCATIONS_UPDATED_EVENT
} from '@/utils/salesTargetLocationCache';

function normalizeLoc(v) {
  return String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Reusable searchable Location Name selector connected to Sales Target Location Master.
 * Hydrates in 0ms from LocalDB snapshot and refreshes via delta sync.
 * Allows custom typing when allowCustom=true so employees are never blocked.
 */
export default function LocationNameSelect({
  value = '',
  locationId = '',
  onChange = () => {},
  stateName = '',
  districtName = '',
  tenantId = null,
  branchCode = 'All',
  placeholder = 'Select or type Location Name...',
  disabled = false,
  required = false,
  style = {},
  showAssignedBadge = true,
  allowCustom = true,
  name = 'city_name'
}) {
  const scopeKey = useMemo(() => buildSalesTargetScopeKey(tenantId || 'default', branchCode || 'All'), [tenantId, branchCode]);
  const [locations, setLocations] = useState(() => {
    const snap = getSalesTargetSnapshot(scopeKey);
    return Array.isArray(snap?.locations) ? snap.locations.filter(l => l.status !== 'INACTIVE') : [];
  });
  const [isOpen, setIsOpen] = useState(false);
  const [draftQuery, setDraftQuery] = useState(null);
  const containerRef = useRef(null);
  const searchQuery = draftQuery !== null ? draftQuery : (value || '');

  useEffect(() => {
    let active = true;
    const loadLocations = async () => {
      const snap = getSalesTargetSnapshot(scopeKey);
      if (snap?.locations?.length > 0 && active) {
        setLocations(snap.locations.filter(l => l.status !== 'INACTIVE'));
      }
      try {
        const res = await getSalesTargetLocations({
          tenantId: tenantId || undefined,
          branchCode: branchCode || 'All',
          since: snap?.lastSyncLocationsAt || null
        });
        if (!active || res?.migrationPending) return;
        const merged = snap?.lastSyncLocationsAt
          ? mergeDeltaRows(snap?.locations || [], res?.locations || [])
          : (res?.locations || []);
        setLocations(merged.filter(l => l.status !== 'INACTIVE'));
        saveSalesTargetSnapshot(scopeKey, {
          ...(snap || {}),
          locations: merged,
          lastSyncLocationsAt: res?.serverTime || new Date().toISOString()
        });
      } catch (_) {}
    };

    loadLocations();
    const onUpdated = () => loadLocations();
    window.addEventListener(SALES_TARGET_LOCATIONS_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(SALES_TARGET_LOCATIONS_UPDATED_EVENT, onUpdated);
    };
  }, [scopeKey, tenantId, branchCode]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
        setDraftQuery(null);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const selectedMasterLocation = useMemo(() => {
    if (locationId) {
      const byId = locations.find(l => l.id === locationId);
      if (byId) return byId;
    }
    const norm = normalizeLoc(value);
    if (!norm) return null;
    const normSt = normalizeLoc(stateName);
    const normDist = normalizeLoc(districtName);
    return (
      locations.find(l =>
        l.location_name_normalized === norm &&
        (!normDist || normalizeLoc(l.district_name) === normDist) &&
        (!normSt || normalizeLoc(l.state_name) === normSt)
      ) ||
      locations.find(l => l.location_name_normalized === norm) ||
      null
    );
  }, [locations, locationId, value, stateName, districtName]);

  const sortedFilteredOptions = useMemo(() => {
    const q = normalizeLoc(searchQuery);
    const normSt = normalizeLoc(stateName);
    const normDist = normalizeLoc(districtName);

    const scored = locations.map(loc => {
      const locNameNorm = normalizeLoc(loc.location_name);
      const locDistNorm = normalizeLoc(loc.district_name);
      const locStateNorm = normalizeLoc(loc.state_name);

      if (q && !locNameNorm.includes(q) && !locDistNorm.includes(q) && !locStateNorm.includes(q) && !(loc.location_code || '').toLowerCase().includes(q)) {
        return null;
      }

      let score = 0;
      if (normDist && locDistNorm === normDist) score += 20;
      if (normSt && locStateNorm === normSt) score += 10;
      if (q && locNameNorm.startsWith(q)) score += 5;
      return { loc, score };
    }).filter(Boolean);

    scored.sort((a, b) => b.score - a.score || (a.loc.location_name || '').localeCompare(b.loc.location_name || ''));
    return scored.map(s => s.loc);
  }, [locations, searchQuery, stateName, districtName]);

  const handleSelectOption = (loc) => {
    setDraftQuery(null);
    setIsOpen(false);
    onChange({
      location_name: loc.location_name,
      sales_target_location_id: loc.id,
      state_name: loc.state_name || '',
      district_name: loc.district_name || '',
      primary_salesperson: loc.primary_salesperson_name || null
    });
  };

  const handleInputChange = (e) => {
    const text = e.target.value;
    setDraftQuery(text);
    setIsOpen(true);
    if (allowCustom) {
      const exact = locations.find(l =>
        normalizeLoc(l.location_name) === normalizeLoc(text) &&
        (!districtName || normalizeLoc(l.district_name) === normalizeLoc(districtName))
      );
      onChange({
        location_name: text,
        sales_target_location_id: exact ? exact.id : '',
        state_name: exact?.state_name || '',
        district_name: exact?.district_name || '',
        primary_salesperson: exact?.primary_salesperson_name || null
      });
    }
  };

  const handleClear = (e) => {
    e.stopPropagation();
    setDraftQuery(null);
    onChange({
      location_name: '',
      sales_target_location_id: '',
      state_name: '',
      district_name: '',
      primary_salesperson: null
    });
  };

  const { padding: _ignoredPad, paddingLeft: _ignoredPadL, paddingRight: _ignoredPadR, ...safeStyle } = style || {};

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <MapPin size={14} className="absolute left-[0.65rem] text-muted pointer-events-none" />
        <input
          type="text"
          name={name}
          value={searchQuery}
          required={required}
          disabled={disabled}
          onFocus={() => !disabled && setIsOpen(true)}
          onChange={handleInputChange}
          placeholder={placeholder}
          autoComplete="off"
          style={Object.keys(safeStyle).length > 0 ? safeStyle : undefined}
          className={`w-full rounded-[7px] border border-solid border-line text-ink text-[0.88rem] outline-none box-border py-[0.55rem] pr-[2.2rem] pl-8 transition ${
            disabled ? 'bg-raised cursor-not-allowed' : 'bg-surface focus:border-accent'
          }`}
        />
        {searchQuery && !disabled && (
          <button
            type="button"
            onClick={handleClear}
            title="Clear Location Name"
            className="absolute right-[1.65rem] bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-0.5 flex items-center"
          >
            <X size={13} />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setIsOpen(prev => !prev)}
          className={`absolute right-[0.4rem] bg-transparent border-0 text-muted p-0.5 flex items-center ${
            disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:text-ink'
          }`}
        >
          <ChevronDown size={15} />
        </button>
      </div>

      {showAssignedBadge && selectedMasterLocation?.primary_salesperson_name && (
        <div className="mt-[0.3rem] inline-flex items-center gap-[0.3rem] text-[0.72rem] font-semibold text-[var(--spc-view-success,#0f766e)] bg-[var(--spc-view-success-bg,rgba(13,148,136,0.1))] border border-solid border-[var(--spc-view-success-border,rgba(13,148,136,0.25))] px-2 py-[0.15rem] rounded-full">
          <UserCheck size={12} />
          <span>Area Owner: {selectedMasterLocation.primary_salesperson_name}</span>
        </div>
      )}

      {isOpen && !disabled && (
        <div className="absolute top-[calc(100%+4px)] left-0 right-0 bg-surface border border-solid border-line rounded-lg shadow-[0_12px_28px_rgba(0,0,0,0.18)] z-[9999] max-h-[240px] flex flex-col overflow-hidden">
          <div className="px-[0.65rem] py-[0.4rem] text-[0.72rem] font-semibold text-muted border-0 border-b border-solid border-line bg-raised flex justify-between items-center gap-2">
            <span className="inline-flex items-center gap-[0.3rem]">
              <Search size={11} /> Target Location Name Master ({sortedFilteredOptions.length})
            </span>
            {(districtName || stateName) && (
              <span>{[districtName, stateName].filter(Boolean).join(', ')}</span>
            )}
          </div>

          <div className="overflow-y-auto max-h-[200px]">
            {sortedFilteredOptions.length === 0 ? (
              <div className="p-3 text-[0.8rem] text-muted text-center">
                {locations.length === 0
                  ? 'No Location Names in master yet — typed value will still be saved.'
                  : 'No matching master Location Name — typed value will still be saved.'}
              </div>
            ) : (
              sortedFilteredOptions.slice(0, 80).map(loc => {
                const isSelected = selectedMasterLocation?.id === loc.id;
                return (
                  <div
                    key={loc.id}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectOption(loc);
                    }}
                    className={`px-3 py-2 cursor-pointer flex justify-between items-center gap-2 text-[0.82rem] border-0 border-b border-solid border-line transition-colors ${
                      isSelected
                        ? 'bg-[var(--spc-view-success-bg,rgba(13,148,136,0.1))] text-[var(--spc-view-success,#0f766e)]'
                        : 'bg-transparent text-ink hover:bg-raised'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold overflow-hidden text-ellipsis whitespace-nowrap">
                        {loc.location_name}
                      </div>
                      <div className="text-[0.72rem] text-muted">
                        {[loc.district_name, loc.state_name, loc.location_code].filter(Boolean).join(' • ')}
                      </div>
                    </div>
                    {loc.primary_salesperson_name && (
                      <span className="text-[0.7rem] font-semibold text-[var(--spc-view-success,#0f766e)] bg-[var(--spc-view-success-bg,rgba(13,148,136,0.1))] px-[0.45rem] py-[0.12rem] rounded-full shrink-0">
                        {loc.primary_salesperson_name}
                      </span>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
