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
    <div ref={containerRef} style={{ position: 'relative', width: '100%' }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <MapPin size={14} style={{ position: 'absolute', left: '0.65rem', color: 'var(--text-secondary, #64748b)', pointerEvents: 'none' }} />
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
          style={{
            width: '100%',
            borderRadius: '7px',
            border: '1px solid var(--border-light, #cbd5e1)',
            backgroundColor: disabled ? 'var(--bg-secondary, #f8fafc)' : 'var(--bg-surface, #ffffff)',
            color: 'var(--text-primary, #0f172a)',
            fontSize: '0.88rem',
            outline: 'none',
            boxSizing: 'border-box',
            ...safeStyle,
            padding: '0.55rem 2.2rem 0.55rem 2rem'
          }}
        />
        {searchQuery && !disabled && (
          <button
            type="button"
            onClick={handleClear}
            title="Clear Location Name"
            style={{
              position: 'absolute',
              right: '1.65rem',
              background: 'none',
              border: 'none',
              color: 'var(--text-secondary, #94a3b8)',
              cursor: 'pointer',
              padding: '2px',
              display: 'flex',
              alignItems: 'center'
            }}
          >
            <X size={13} />
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setIsOpen(prev => !prev)}
          style={{
            position: 'absolute',
            right: '0.4rem',
            background: 'none',
            border: 'none',
            color: 'var(--text-secondary, #64748b)',
            cursor: disabled ? 'not-allowed' : 'pointer',
            padding: '2px',
            display: 'flex',
            alignItems: 'center'
          }}
        >
          <ChevronDown size={15} />
        </button>
      </div>

      {showAssignedBadge && selectedMasterLocation?.primary_salesperson_name && (
        <div style={{
          marginTop: '0.3rem',
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.3rem',
          fontSize: '0.72rem',
          fontWeight: 600,
          color: '#0f766e',
          background: 'rgba(13, 148, 136, 0.1)',
          border: '1px solid rgba(13, 148, 136, 0.25)',
          padding: '0.15rem 0.5rem',
          borderRadius: '999px'
        }}>
          <UserCheck size={12} />
          <span>Area Owner: {selectedMasterLocation.primary_salesperson_name}</span>
        </div>
      )}

      {isOpen && !disabled && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            backgroundColor: 'var(--bg-surface, #ffffff)',
            border: '1px solid var(--border-light, #cbd5e1)',
            borderRadius: '8px',
            boxShadow: '0 12px 28px rgba(0,0,0,0.18)',
            zIndex: 9999,
            maxHeight: '240px',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden'
          }}
        >
          <div style={{
            padding: '0.4rem 0.65rem',
            fontSize: '0.72rem',
            fontWeight: 600,
            color: 'var(--text-secondary, #64748b)',
            borderBottom: '1px solid var(--border-light, #e2e8f0)',
            backgroundColor: 'var(--bg-secondary, #f8fafc)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
              <Search size={11} /> Target Location Name Master ({sortedFilteredOptions.length})
            </span>
            {(districtName || stateName) && (
              <span>{[districtName, stateName].filter(Boolean).join(', ')}</span>
            )}
          </div>

          <div style={{ overflowY: 'auto', maxHeight: '200px' }}>
            {sortedFilteredOptions.length === 0 ? (
              <div style={{ padding: '0.75rem', fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)', textAlign: 'center' }}>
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
                    style={{
                      padding: '0.5rem 0.75rem',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '0.5rem',
                      fontSize: '0.82rem',
                      backgroundColor: isSelected ? 'rgba(13, 148, 136, 0.1)' : 'transparent',
                      color: isSelected ? '#0f766e' : 'var(--text-primary, #0f172a)',
                      borderBottom: '1px solid var(--border-light, #f1f5f9)'
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {loc.location_name}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary, #64748b)' }}>
                        {[loc.district_name, loc.state_name, loc.location_code].filter(Boolean).join(' • ')}
                      </div>
                    </div>
                    {loc.primary_salesperson_name && (
                      <span style={{
                        fontSize: '0.7rem',
                        fontWeight: 600,
                        color: '#0f766e',
                        background: 'rgba(13, 148, 136, 0.1)',
                        padding: '0.12rem 0.45rem',
                        borderRadius: '999px',
                        flexShrink: 0
                      }}>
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
