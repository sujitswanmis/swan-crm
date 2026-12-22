'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Search, Check, X, MapPin, Phone, Building2, ChevronDown } from 'lucide-react';
import { B2B_OPERATIONAL_STATUSES } from '@/components/Party/StageConfigModal';

const resolvePartnerOperationalStatus = (party) => {
  if (!party) return { id: 'Draft', label: '📝 Draft', color: '#94a3b8', bg: 'rgba(100, 116, 139, 0.15)', border: '#64748b', substage: '' };
  const rawStatus = party.activation_status || party.operational_status?.status || party.party_status || party.final_status || 'Draft';
  const substage = party.activation_substage || party.operational_status?.substage || '';

  const found = B2B_OPERATIONAL_STATUSES?.find(s => s.id === rawStatus);
  if (found) {
    return {
      id: found.id,
      label: found.label,
      color: found.color,
      bg: found.bg,
      border: found.border,
      substage
    };
  }

  if (rawStatus === 'Active') {
    return { id: 'Active', label: '🟢 Active', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.15)', border: '#16a34a', substage };
  }
  if (rawStatus === 'Draft' || rawStatus === 'Draft_From_Lead') {
    return { id: 'Draft', label: '📝 Draft', color: '#94a3b8', bg: 'rgba(100, 116, 139, 0.15)', border: '#64748b', substage };
  }
  return {
    id: rawStatus,
    label: rawStatus,
    color: '#d97706',
    bg: 'rgba(217, 119, 6, 0.15)',
    border: '#d97706',
    substage
  };
};

function maskPhoneNumber(phone) {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length >= 4) {
    return `xxxxxx${digits.slice(-4)}`;
  }
  return String(phone);
}

export default function SearchablePartySelect({
  parties = [],
  selectedId = '',
  onChange = () => {},
  placeholder = 'Type to search by firm name, code, district, mobile...',
  label = 'Select Channel Partner',
  required = false,
  color = '#ef4444',
  emptyNotice = 'No matching channel partner found',
  disabled = false,
  className = '',
  style
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [displayLimit, setDisplayLimit] = useState(50);
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  // Close on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Auto focus input when opened
  useEffect(() => {
    if (isOpen && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [isOpen]);

  // Find currently selected party
  const selectedParty = useMemo(() => {
    if (!selectedId) return null;
    return parties.find(p => String(p.id) === String(selectedId)) || null;
  }, [parties, selectedId]);

  // Filter parties based on search term (all matching)
  const allMatchingParties = useMemo(() => {
    if (!searchTerm.trim()) {
      return parties;
    }
    const q = searchTerm.trim().toLowerCase();
    return parties.filter(p => {
      const firm = (p.firm_name || '').toLowerCase();
      const code = (
        p.party_universal_code ||
        p.distributor_code ||
        p.dealer_code ||
        p.sub_dealer_code ||
        p.external_sap_code ||
        ''
      ).toLowerCase();
      const location = (
        p.district_name ||
        p.district ||
        p.city_village ||
        p.city ||
        p.state_name ||
        p.state ||
        ''
      ).toLowerCase();
      const mobile = (
        p.primary_mobile ||
        p.biz_contact_no_1 ||
        p.contact_mobile_1_1 ||
        p.phone ||
        ''
      ).toLowerCase();

      return firm.includes(q) || code.includes(q) || location.includes(q) || mobile.includes(q);
    });
  }, [parties, searchTerm]);

  // Infinite scroll sliced parties
  const filteredParties = useMemo(() => {
    return allMatchingParties.slice(0, displayLimit);
  }, [allMatchingParties, displayLimit]);

  // Reset display limit when search changes
  useEffect(() => {
    setDisplayLimit(50);
  }, [searchTerm]);

  // Infinite scroll trigger on dropdown scroll
  const handleDropdownScroll = (e) => {
    const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
    if (scrollTop + clientHeight >= scrollHeight - 35) {
      if (displayLimit < allMatchingParties.length) {
        setDisplayLimit(prev => prev + 50);
      }
    }
  };

  const handleSelect = (party) => {
    onChange(party ? party.id : '');
    setIsOpen(false);
    setSearchTerm('');
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange('');
    setSearchTerm('');
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative w-full ${className}`.trim()} style={style}>
      {label && (
        <label className="flex items-center justify-between text-[13px] font-semibold text-muted mb-1.5">
          <span>
            {label} {required && <span style={{ color }}>*</span>}
          </span>
          {selectedParty && (
            <span className="text-xs text-emerald-500 font-semibold inline-flex items-center gap-1">
              <Check size={12} /> Partner Selected
            </span>
          )}
        </label>
      )}

      {/* Selected Card View (When not actively searching) */}
      {selectedParty && !isOpen ? (
        (() => {
          const selOpStatus = resolvePartnerOperationalStatus(selectedParty);
          const selTier = selectedParty.party_type || selectedParty.tier || 'Partner';
          const isSelDist = selTier === 'Distributor';

          return (
            <div
              className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border-[1.5px] border-solid bg-canvas gap-3 transition-all"
              style={{ borderColor: `${color}40` }}
            >
              <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
                <span
                  className="text-xs font-extrabold px-2 py-0.5 rounded font-mono tracking-wide shrink-0"
                  style={{ backgroundColor: `${color}1f`, color }}
                >
                  {selectedParty.party_universal_code || selectedParty.distributor_code || selectedParty.dealer_code || 'CODE'}
                </span>

                <span
                  className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded-xs shrink-0 ${
                    isSelDist ? 'bg-sky-400/20 text-sky-400' : 'bg-emerald-500/20 text-emerald-500'
                  }`}
                >
                  {selTier}
                </span>

                <span
                  className="inline-flex items-center gap-1 text-[10.5px] font-extrabold px-1.5 py-0.5 rounded-xs border border-solid shrink-0"
                  style={{
                    background: selOpStatus.bg,
                    color: selOpStatus.color,
                    borderColor: selOpStatus.border
                  }}
                  title={`S08 Operational Status: ${selOpStatus.label}${selOpStatus.substage ? ' (' + selOpStatus.substage + ')' : ''}`}
                >
                  {selOpStatus.label}
                </span>

                <span className="font-bold text-ink text-sm truncate">
                  {selectedParty.firm_name}
                </span>

                {(selectedParty.district_name || selectedParty.district || selectedParty.state_name) && (
                  <span className="text-xs text-muted inline-flex items-center gap-1 shrink-0">
                    <MapPin size={12} className="opacity-70" />
                    {[selectedParty.district_name || selectedParty.district, selectedParty.state_name || selectedParty.state].filter(Boolean).join(', ')}
                  </span>
                )}

                {(selectedParty.primary_mobile || selectedParty.biz_contact_no_1) && (
                  <span className="text-xs text-muted inline-flex items-center gap-1 shrink-0">
                    <Phone size={12} className="opacity-70" />
                    {maskPhoneNumber(selectedParty.primary_mobile || selectedParty.biz_contact_no_1)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setIsOpen(true);
                    setSearchTerm('');
                  }}
                  className="crm-saas-btn-secondary bg-transparent border border-solid border-line text-ink px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer inline-flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Search size={12} />
                  Change
                </button>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={handleClear}
                  title="Clear selection"
                  className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center rounded transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          );
        })()
      ) : (
        /* Search Box & Trigger */
        <div className="relative">
          <div className="relative flex items-center">
            <Search
              size={15}
              className="absolute left-3 text-muted pointer-events-none"
            />
            <input
              ref={inputRef}
              type="text"
              disabled={disabled}
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                if (!isOpen) setIsOpen(true);
              }}
              onFocus={() => setIsOpen(true)}
              placeholder={placeholder}
              className={`w-full py-2.5 pl-9 bg-canvas border-[1.5px] border-solid border-line rounded-lg text-ink text-sm outline-none box-border transition-all placeholder:text-muted ${
                selectedParty ? 'pr-26' : 'pr-8'
              } ${disabled ? 'opacity-65 cursor-not-allowed' : ''}`}
              style={isOpen ? { borderColor: color, boxShadow: `0 0 0 3px ${color}20` } : undefined}
            />

            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className={`absolute bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1 inline-flex items-center transition-colors ${
                  selectedParty ? 'right-[5.2rem]' : 'right-2.5'
                }`}
              >
                <X size={13} />
              </button>
            )}

            {selectedParty && (
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setSearchTerm('');
                }}
                className="absolute right-2 text-[11.5px] font-semibold px-2 py-1 bg-raised hover:bg-surface-subtle border border-solid border-line rounded-md cursor-pointer text-muted hover:text-ink transition-colors"
              >
                Keep Current
              </button>
            )}

            {!selectedParty && !searchTerm && (
              <ChevronDown
                size={14}
                className="absolute right-3 text-muted pointer-events-none"
              />
            )}
          </div>

          {/* Floating Dropdown Results */}
          {isOpen && (
            <div
              onScroll={handleDropdownScroll}
              className="crm-saas-card absolute top-[calc(100%+4px)] left-0 right-0 max-h-[300px] overflow-y-auto bg-surface border border-solid border-line rounded-xl shadow-2xl z-[99999] py-1"
            >
              <div className="sticky top-0 z-10 px-3.5 py-1.5 text-[11.5px] font-semibold text-muted border-b border-solid border-line flex justify-between items-center bg-canvas">
                <span>
                  {parties.length === 0
                    ? 'No channel partners loaded'
                    : `Showing ${Math.min(filteredParties.length, allMatchingParties.length)} of ${allMatchingParties.length} partner(s)`}
                </span>
                {filteredParties.length < allMatchingParties.length ? (
                  <span className="text-[11px] text-accent font-bold">📜 Scroll down for more...</span>
                ) : (
                  <span className="text-[11px] opacity-80">All loaded</span>
                )}
              </div>

              {filteredParties.length === 0 ? (
                <div className="py-5 px-4 text-[13.5px] text-muted text-center">
                  {emptyNotice} {searchTerm ? `for "${searchTerm}"` : ''}
                </div>
              ) : (
                filteredParties.map(p => {
                  const isCurrent = String(p.id) === String(selectedId);
                  const code = p.party_universal_code || p.distributor_code || p.dealer_code || 'CODE';
                  const loc = [p.district_name || p.district, p.state_name || p.state].filter(Boolean).join(', ');
                  const phone = p.primary_mobile || p.biz_contact_no_1 || p.phone;
                  const opStatus = resolvePartnerOperationalStatus(p);
                  const partyTier = p.party_type || p.tier || 'Partner';
                  const isDist = partyTier === 'Distributor';

                  return (
                    <div
                      key={p.id}
                      onClick={() => handleSelect(p)}
                      className={`px-3.5 py-2 cursor-pointer flex items-center justify-between gap-2.5 border-b border-solid border-line transition-colors ${
                        isCurrent ? 'hover:brightness-95' : 'bg-transparent hover:bg-raised'
                      }`}
                      style={isCurrent ? { backgroundColor: `${color}14` } : undefined}
                    >
                      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`text-[11.5px] font-extrabold px-1.5 py-0.5 rounded font-mono ${
                              isCurrent ? 'text-white' : 'bg-raised text-ink'
                            }`}
                            style={isCurrent ? { backgroundColor: color } : undefined}
                          >
                            {code}
                          </span>
                          <span
                            className={`text-[10.5px] font-bold px-1.5 py-0.5 rounded-xs ${
                              isDist ? 'bg-sky-400/20 text-sky-400' : 'bg-emerald-500/20 text-emerald-500'
                            }`}
                          >
                            {partyTier}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 text-[10.5px] font-extrabold px-1.5 py-0.5 rounded-xs border border-solid"
                            style={{
                              background: opStatus.bg,
                              color: opStatus.color,
                              borderColor: opStatus.border
                            }}
                            title={`S08 Operational Status: ${opStatus.label}${opStatus.substage ? ' (' + opStatus.substage + ')' : ''}`}
                          >
                            {opStatus.label}
                          </span>
                          <span className="font-bold text-[13.5px] text-ink">
                            {p.firm_name}
                          </span>
                          {p.external_sap_code && (
                            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-xs bg-accent/12 text-accent">
                              ERP: {p.external_sap_code}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5 text-xs text-muted">
                          {loc && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={11} className="opacity-70" />
                              {loc}
                            </span>
                          )}
                          {phone && (
                            <span className="inline-flex items-center gap-1">
                              <Phone size={11} className="opacity-70" />
                              {maskPhoneNumber(phone)}
                            </span>
                          )}
                        </div>
                      </div>

                      {isCurrent && (
                        <div className="flex items-center shrink-0" style={{ color }}>
                          <Check size={16} />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
