'use client';

import styles from './PartyMaster.module.css';

import React, { useState, useEffect, useMemo } from 'react';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { checkPartyAndLeadDuplicates } from '@/app/actions/partyMaster';
import { formatBranchStandard } from '@/utils/branchAccess';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import {
  X,
  Check,
  CheckCircle2,
  Lock,
  ShieldCheck,
  Building2,
  Users,
  Search,
  Trash2,
  FileText,
  AlertTriangle
} from 'lucide-react';
import { ALL_INDIAN_STATES, INDIAN_STATE_DISTRICTS } from '@/config/indianStateDistricts';
import { PRODUCT_GROUPS } from '@/config/productCatalog';
import LocationNameSelect from '@/components/SalesTargets/LocationNameSelect';
export { PRODUCT_GROUPS };

export const ALL_CLIENT_TEAM_ROLES = [
  { id: 'NSM', label: 'NSM (National Sales Manager)' },
  { id: 'RSM', label: 'RSM (Regional Sales Manager)' },
  { id: 'ASM', label: 'ASM (Area Sales Manager)' },
  { id: 'Sales Executive', label: 'Sales Executive (TSE / Field Rep)' },
  { id: 'Telecaller', label: 'Telecaller (Order Taking & Followup)' },
  { id: 'Sales Coordinator', label: 'Sales Coordinator (Backend Desk)' },
  { id: 'CRM', label: 'CRM (Relationship Manager)' },
  { id: 'Service Person', label: 'Service Person (Service & Technical Support)' }
];

export const B2B_OPERATIONAL_STATUSES = [
  {
    id: 'Active',
    label: '🟢 Active',
    name: 'Active',
    icon: '🟢',
    color: '#16a34a',
    bg: 'rgba(22, 163, 74, 0.12)',
    border: '#16a34a',
    gradient: 'linear-gradient(135deg, #16a34a, #15803d)',
    category: 'Live Business',
    desc: 'Fully operational channel partner. Commercial factory billing and dispatches allowed.',
    defaultSubStage: 'Regular (Credit Allowed)',
    subStages: [
      { id: 'Regular (Credit Allowed)', label: 'Regular (Credit Allowed)', hint: 'Full Credit & Orders Allowed according to S05 credit limit' },
      { id: 'Advance Payment (Stop Credit)', label: 'Advance Payment (Stop Credit)', hint: 'Credit stopped, factory billing allowed strictly on 100% advance payment (RTGS/NEFT/IMPS)' },
      { id: 'Seasonal Counter (Rabi/Kharif)', label: 'Seasonal Counter (Rabi/Kharif)', hint: 'Active in peak agri season, paused during off-season' }
    ]
  },
  {
    id: 'Hold',
    label: '🔴 Hold',
    name: 'Hold',
    icon: '🔴',
    color: '#d97706',
    bg: 'rgba(217, 119, 6, 0.12)',
    border: '#d97706',
    gradient: 'linear-gradient(135deg, #d97706, #b45309)',
    category: 'Temporary Restraint',
    desc: 'Orders / dispatches paused pending compliance, payment, or management review.',
    defaultSubStage: 'Payment Overdue (Ledger Block)',
    subStages: [
      { id: 'Payment Overdue (Ledger Block)', label: 'Payment Overdue (Ledger Block)', hint: 'Overdue balance outstanding, ledger locked until cleared' },
      { id: 'Security / PDC Pending', label: 'Security / PDC Pending', hint: 'PDC expired or security deposit commitment unfulfilled' },
      { id: 'Under Notice / Review', label: 'Under Notice / Review', hint: 'Audit, policy violation inquiry, or management verification underway' }
    ]
  },
  {
    id: 'Lost',
    label: '💔 Lost',
    name: 'Lost',
    icon: '💔',
    color: '#dc2626',
    bg: 'rgba(220, 38, 38, 0.12)',
    border: '#dc2626',
    gradient: 'linear-gradient(135deg, #dc2626, #b91c1c)',
    category: 'Discontinued (Swan Side Issues)',
    desc: 'Partner left due to company issues — Prime Win-Back Target.',
    defaultSubStage: 'Service Issues',
    subStages: [
      { id: 'Service Issues', label: '🛠️ Service Issues', hint: 'सर्विस / फील्ड इंजीनियर असंतोष / समय पर रिपेयर नहीं' },
      { id: 'Product Issues', label: '📦 Product Issues', hint: 'मॉडल / साइज / स्पेसिफिकेशन क्षेत्रीय मांग अनुसार नहीं जमा' },
      { id: 'Quality Issues', label: '⚙️ Quality Issues', hint: 'क्वालिटी / बार-बार ब्रेकडाउन व मैन्युफैक्चरिंग डिफेक्ट्स' },
      { id: 'Delivery Issues', label: '🚚 Delivery Issues', hint: 'सीजन में लेट डिलीवरी / समय पर गाड़ी व माल नहीं पहुंचा' },
      { id: 'Margin Issues', label: '💰 Margin Issues', hint: 'डीलर कमीशन / मार्जिन कम लगा या इंसेंटिव विवाद' },
      { id: 'Price Issues', label: '🏷️ Price Issues', hint: 'कंपटीटर से रेट महंगा लगा / मार्केट में रेट कंपटीशन' }
    ]
  },
  {
    id: 'Surrender',
    label: '📁 Surrender',
    name: 'Surrender',
    icon: '📁',
    color: '#64748b',
    bg: 'rgba(100, 116, 139, 0.12)',
    border: '#64748b',
    gradient: 'linear-gradient(135deg, #64748b, #475569)',
    category: 'Partner Voluntary Exit',
    desc: 'Dealer-initiated voluntary exit, formally closed / NOC released.',
    defaultSubStage: 'Business Closed',
    subStages: [
      { id: 'Business Closed', label: 'Business Closed', hint: 'दुकान / फर्म का काम बंद कर दिया' },
      { id: 'Switched to Other Brand', label: 'Switched to Other Brand', hint: 'दूसरे ब्रांड की एक्सक्लूसिव डीलरशिप ले ली' },
      { id: 'Switched to Other Business', label: 'Switched to Other Business', hint: 'कृषि उपकरण छोड़ दूसरा कारोबार शुरू किया' }
    ]
  },
  {
    id: 'Terminated',
    label: '🛑 Terminated',
    name: 'Terminated',
    icon: '🛑',
    color: '#b91c1c',
    bg: 'rgba(185, 28, 28, 0.14)',
    border: '#b91c1c',
    gradient: 'linear-gradient(135deg, #b91c1c, #991b1b)',
    category: 'Company Revocation',
    desc: 'Contract revoked due to breach, misconduct, or continuous non-performance.',
    defaultSubStage: 'Target Failure / Non-Performance',
    subStages: [
      { id: 'Target Failure / Non-Performance', label: 'Target Failure / Non-Performance', hint: 'लगातार कई तिमाहियों से टारगेट पूरा नहीं किया' },
      { id: 'Territory Breach / Cross-Selling', label: 'Territory Breach / Cross-Selling', hint: 'अधिकृत जिले/क्षेत्र के बाहर दूसरे के इलाके में माल बेचा' },
      { id: 'Promoting Competitor Brand', label: 'Promoting Competitor Brand', hint: 'प्रतिद्वंदी ब्रांड को सक्रिय प्रमोट किया / कंपनी को धोखा' },
      { id: 'Agreement & Policy Breach', label: 'Agreement & Policy Breach', hint: 'डीलरशिप एग्रीमेंट व कंपनी नियमों की गंभीर अवहेलना' },
      { id: 'Market Misconduct / Customer Complaints', label: 'Market Misconduct / Customer Complaints', hint: 'किसानों या मार्केट में बदनामी व वित्तीय धोखाधड़ी शिकायतें' }
    ]
  },
  {
    id: 'Blacklisted',
    label: '⛔ Blacklisted',
    name: 'Blacklisted',
    icon: '⛔',
    color: '#0f172a',
    bg: 'rgba(15, 23, 42, 0.15)',
    border: '#0f172a',
    gradient: 'linear-gradient(135deg, #1e293b, #0f172a)',
    category: 'Permanent Ban',
    desc: 'Permanently Banned / Legal Action / Cheque Bounce (138 NI Act).',
    defaultSubStage: 'Cheque Bounce / Legal 138 Case',
    subStages: [
      { id: 'Cheque Bounce / Legal 138 Case', label: 'Cheque Bounce / Legal 138 Case', hint: 'चेक बाउंस / 138 NI Act कानूनी केस दर्ज' },
      { id: 'Fake / Duplicate Spares Selling', label: 'Fake / Duplicate Spares Selling', hint: 'नकली पार्ट्स बेचना / स्वान ब्रांड की पाइरेसी' },
      { id: 'Financial Fraud / Defaulter', label: 'Financial Fraud / Defaulter', hint: 'कंपनी का पैसा दबाकर भागना / दिवालिया घोषित' }
    ]
  }
];

export const STAGE_THEME_MAP = {
  s01: {
    stage: 'S01',
    badge: 'STAGE S01',
    name: 'Party Master Creation',
    color: '#0284c7', // Sky Blue
    bg: 'rgba(2, 132, 199, 0.14)',
    border: 'rgba(2, 132, 199, 0.35)',
    gradient: 'linear-gradient(135deg, #0284c7, #0369a1)',
    shadow: '0 4px 14px rgba(2, 132, 199, 0.35)'
  },
  s02: {
    stage: 'S02',
    badge: 'STAGE S02',
    name: 'Distributor Registration',
    color: '#2563eb', // Royal Blue
    bg: 'rgba(37, 99, 235, 0.14)',
    border: 'rgba(37, 99, 235, 0.35)',
    gradient: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
    shadow: '0 4px 14px rgba(37, 99, 235, 0.35)'
  },
  s03: {
    stage: 'S03',
    badge: 'STAGE S03',
    name: 'Dealer Registration',
    color: '#059669', // Emerald Green
    bg: 'rgba(5, 150, 105, 0.14)',
    border: 'rgba(5, 150, 105, 0.35)',
    gradient: 'linear-gradient(135deg, #059669, #047857)',
    shadow: '0 4px 14px rgba(5, 150, 105, 0.35)'
  },
  s04: {
    stage: 'S04',
    badge: 'STAGE S04',
    name: 'Sub-Dealer Registration',
    color: '#d97706', // Amber Gold
    bg: 'rgba(217, 119, 6, 0.14)',
    border: 'rgba(217, 119, 6, 0.35)',
    gradient: 'linear-gradient(135deg, #d97706, #b45309)',
    shadow: '0 4px 14px rgba(217, 119, 6, 0.35)'
  },
  s05: {
    stage: 'S05',
    badge: 'STAGE S05',
    name: 'Commercial Security Details',
    color: '#ea580c', // Orange
    bg: 'rgba(234, 88, 12, 0.14)',
    border: 'rgba(234, 88, 12, 0.35)',
    gradient: 'linear-gradient(135deg, #ea580c, #c2410c)',
    shadow: '0 4px 14px rgba(234, 88, 12, 0.35)'
  },
  s06: {
    stage: 'S06',
    badge: 'STAGE S06',
    name: 'Product Auth & Territory',
    color: '#0891b2', // Cyan / Teal
    bg: 'rgba(8, 145, 178, 0.14)',
    border: 'rgba(8, 145, 178, 0.35)',
    gradient: 'linear-gradient(135deg, #0891b2, #0e7490)',
    shadow: '0 4px 14px rgba(8, 145, 178, 0.35)'
  },
  s07: {
    stage: 'S07',
    badge: 'STAGE S07',
    name: 'Sales Team Assignment',
    color: '#7c3aed', // Purple / Violet
    bg: 'rgba(124, 58, 237, 0.14)',
    border: 'rgba(124, 58, 237, 0.35)',
    gradient: 'linear-gradient(135deg, #7c3aed, #6d28d9)',
    shadow: '0 4px 14px rgba(124, 58, 237, 0.35)'
  },
  s08: {
    stage: 'S08',
    badge: 'STAGE S08',
    name: 'Party Activation & Status',
    color: '#16a34a', // Emerald / Green
    bg: 'rgba(22, 163, 74, 0.14)',
    border: 'rgba(22, 163, 74, 0.35)',
    gradient: 'linear-gradient(135deg, #16a34a, #15803d)',
    shadow: '0 4px 14px rgba(22, 163, 74, 0.35)'
  }
};

/**
 * Reusable Chip / Tag Input Component
 */
export function ChipInput({ chips = [], onChange, placeholder = 'Type and press Enter...', suggestions = [] }) {
  const [inputVal, setInputVal] = useState('');
  const [showDropdown, setShowDropdown] = useState(false);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      const val = inputVal.trim();
      if (val && !chips.includes(val)) {
        onChange([...chips, val]);
        setInputVal('');
        setShowDropdown(false);
      }
    }
  };

  const addChip = (val) => {
    if (val && !chips.includes(val)) {
      onChange([...chips, val]);
      setInputVal('');
      setShowDropdown(false);
    }
  };

  const removeChip = (indexToRemove) => {
    onChange(chips.filter((_, idx) => idx !== indexToRemove));
  };

  const activeSuggestions = inputVal
    ? suggestions.filter(s => s.toLowerCase().includes(inputVal.toLowerCase()) && !chips.includes(s))
    : suggestions.filter(s => !chips.includes(s)).slice(0, 10);

  return (
    <div className="relative">
      <div className="flex flex-wrap gap-1.5 items-center p-1.5 bg-surface border border-solid border-line-strong rounded-lg min-h-[40px]">
        {chips.map((chip, idx) => (
          <span
            key={idx}
            className="inline-flex items-center gap-1 bg-sky-500/15 border border-solid border-sky-600/60 text-sky-700 dark:text-sky-300 rounded px-2 py-0.5 text-xs font-bold"
          >
            {chip}
            <X
              size={12}
              className="cursor-pointer hover:text-red-500 transition-colors"
              onClick={() => removeChip(idx)}
            />
          </span>
        ))}
        <input
          type="text"
          value={inputVal}
          onChange={e => {
            setInputVal(e.target.value);
            setShowDropdown(true);
          }}
          onFocus={() => setShowDropdown(true)}
          onBlur={() => setShowDropdown(false)}
          onKeyDown={handleKeyDown}
          placeholder={chips.length === 0 ? placeholder : ''}
          className="flex-1 min-w-[120px] bg-transparent border-0 text-ink outline-none text-xs"
        />
      </div>

      {showDropdown && activeSuggestions.length > 0 && (
        <div className="absolute top-full left-0 right-0 z-[1000] bg-surface border border-solid border-line-strong rounded-lg mt-1 max-h-[160px] overflow-y-auto shadow-lg">
          {activeSuggestions.map((s, i) => (
            <div
              key={i}
              onMouseDown={(e) => {
                e.preventDefault();
                addChip(s);
              }}
              className="px-3 py-2 text-xs text-ink cursor-pointer border-0 border-b border-solid border-line last:border-b-0 bg-transparent hover:bg-raised transition-colors"
            >
              + {s}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Reusable Searchable Party Select (Combobox) for S03 Parent Distributor & S04 Parent Dealer
 */
function SearchablePartySelect({
  label,
  placeholder = 'Search by Firm Name, Code, City...',
  selectedId,
  options = [],
  onChange,
  color = '#059669',
  required = false,
  emptyNotice = 'No matching party found'
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [isOpen, setIsOpen] = useState(false);

  const selectedParty = options.find(p => p.id === selectedId);

  const filtered = options.filter(p => {
    if (!searchTerm.trim()) return true;
    const q = searchTerm.toLowerCase();
    const code = (p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || p.external_sap_code || '').toLowerCase();
    const firm = (p.firm_name || '').toLowerCase();
    const city = (p.city_village || p.district_name || p.district || p.state_name || p.state || '').toLowerCase();
    const phone = (p.primary_mobile || p.biz_contact_no_1 || p.contact_mobile_1_1 || '').toLowerCase();
    return code.includes(q) || firm.includes(q) || city.includes(q) || phone.includes(q);
  });

  return (
    <div className="mb-2">
      <label
        className="flex items-center justify-between text-xs font-bold mb-1.5"
        style={{ color }}
      >
        <span>{label} {required && '*'}</span>
        {selectedParty && (
          <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
            <Check size={12} /> Active Parent Selected
          </span>
        )}
      </label>

      {/* Selected Card View */}
      {selectedParty && !isOpen ? (
        <div
          className="flex items-center justify-between px-3.5 py-2.5 rounded-lg border-[1.5px] border-solid gap-3 flex-wrap"
          style={{ borderColor: color, background: `${color}12` }}
        >
          <div className="flex items-center gap-2.5 flex-wrap">
            <span
              className="text-xs font-extrabold px-2 py-0.5 rounded text-white font-mono tabular-nums"
              style={{ background: color }}
            >
              {selectedParty.distributor_code || selectedParty.dealer_code || selectedParty.party_universal_code || 'CODE'}
            </span>
            <span className="font-extrabold text-ink text-sm">
              {selectedParty.firm_name}
            </span>
            <span className="text-xs text-muted">
              📍 {selectedParty.district_name || selectedParty.district || selectedParty.state_name || selectedParty.state || 'Punjab'}
            </span>
            {(selectedParty.primary_mobile || selectedParty.biz_contact_no_1) && (
              <span className="text-xs text-muted tabular-nums">
                📞 {selectedParty.primary_mobile || selectedParty.biz_contact_no_1}
              </span>
            )}
            {selectedParty.external_sap_code && (
              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-solid border-indigo-500/30 tabular-nums">
                ERP: {selectedParty.external_sap_code}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setIsOpen(true);
              setSearchTerm('');
            }}
            className="bg-transparent border border-solid px-2.5 py-1 rounded-md text-xs font-bold cursor-pointer flex items-center gap-1 whitespace-nowrap hover:bg-raised transition-colors"
            style={{ borderColor: color, color }}
          >
            Change / Search
          </button>
        </div>
      ) : (
        /* Search Input and Floating Dropdown */
        <div className="relative">
          <div className="relative flex items-center">
            <Search size={16} className="absolute left-3 text-muted pointer-events-none" />
            <input
              type="text"
              autoFocus={isOpen}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onFocus={() => setIsOpen(true)}
              placeholder={placeholder}
              className={`crm-saas-input w-full py-2.5 pl-9 ${selectedParty ? 'pr-24' : 'pr-4'} bg-canvas border-[1.5px] border-solid rounded-lg text-sm text-ink outline-none box-border`}
              style={{
                borderColor: isOpen ? color : undefined,
                boxShadow: isOpen ? `0 0 0 3px ${color}25` : undefined
              }}
            />
            {selectedParty && (
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  setSearchTerm('');
                }}
                className="absolute right-2 text-[11px] font-bold px-2 py-1 bg-slate-500/15 hover:bg-slate-500/25 border border-solid border-line-strong rounded cursor-pointer text-muted hover:text-ink transition-colors"
              >
                Keep Current
              </button>
            )}
          </div>

          {isOpen && (
            <>
              <div
                onClick={() => setIsOpen(false)}
                className="fixed inset-0 z-[999]"
              />
              <div className="absolute top-[calc(100%+4px)] left-0 right-0 max-h-[260px] overflow-y-auto bg-surface border-[1.5px] border-solid border-line-strong rounded-lg shadow-xl z-[1000] py-1">
                {filtered.length === 0 ? (
                  <div className="py-3.5 px-4 text-sm text-muted text-center">
                    {emptyNotice} {searchTerm ? `for "${searchTerm}"` : ''}
                  </div>
                ) : (
                  filtered.map(p => {
                    const isCurrent = p.id === selectedId;
                    const code = p.distributor_code || p.dealer_code || p.sub_dealer_code || p.party_universal_code || 'CODE';
                    const loc = [p.district_name || p.district, p.state_name || p.state].filter(Boolean).join(', ');
                    return (
                      <div
                        key={p.id}
                        onClick={() => {
                          onChange(p.id);
                          setIsOpen(false);
                          setSearchTerm('');
                        }}
                        className="px-3.5 py-2.5 cursor-pointer flex items-center justify-between border-0 border-b border-solid border-line last:border-b-0 bg-transparent hover:bg-raised transition-colors"
                        style={isCurrent ? { background: `${color}18` } : undefined}
                      >
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-[11px] font-extrabold px-1.5 py-0.5 rounded font-mono tabular-nums ${
                                isCurrent ? 'text-white' : 'bg-slate-500/15 text-ink'
                              }`}
                              style={isCurrent ? { background: color } : undefined}
                            >
                              {code}
                            </span>
                            <span className="font-bold text-sm text-ink">
                              {p.firm_name}
                            </span>
                            {p.external_sap_code && (
                              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 tabular-nums">
                                ERP: {p.external_sap_code}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted pl-0.5 tabular-nums">
                            {loc ? `📍 ${loc}` : ''} {(p.primary_mobile || p.biz_contact_no_1) ? `• 📞 ${p.primary_mobile || p.biz_contact_no_1}` : ''}
                          </div>
                        </div>

                        {isCurrent && (
                          <span
                            className="text-xs font-extrabold flex items-center gap-1"
                            style={{ color }}
                          >
                            <Check size={14} /> Selected
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 3-Tier Action Buttons Component for Stages S01-S08
 * Save as Draft (📝), Confirm Partial (⚡), Save & Confirm Stage (✓)
 */
function StageActionButtons({
  onClose,
  onSave,
  stageLabel = 'Stage',
  isSubmitting = false,
  cancelBtnClassName = '',
  submitBtnClassName = '',
  customColor,
  customShadow
}) {
  return (
    <div className="flex justify-between items-center gap-3 mt-6 pt-4 border-0 border-t border-solid border-line flex-wrap">
      <button
        type="button"
        onClick={onClose}
        className={cancelBtnClassName}
      >
        <X size={15} /> Close [Esc]
      </button>

      <div className="flex items-center gap-2.5 flex-wrap">
        {/* 1. Save as Draft */}
        <button
          type="button"
          onClick={(e) => onSave(e, 'DRAFT')}
          disabled={isSubmitting}
          title="Save entered details into database without strict validation. Stage remains Draft/WIP."
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold cursor-pointer disabled:cursor-not-allowed bg-slate-500/12 hover:bg-slate-500/22 border-[1.5px] border-solid border-slate-500 text-ink transition-colors"
        >
          <FileText size={15} className="text-slate-500" /> Save as Draft
        </button>

        {/* 2. Confirm Partial */}
        <button
          type="button"
          onClick={(e) => onSave(e, 'PARTIAL')}
          disabled={isSubmitting}
          title="Provisional approval: saves data, marks stage as Partial, flags pending compliance."
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold cursor-pointer disabled:cursor-not-allowed bg-amber-500/15 hover:bg-amber-500/25 border-[1.5px] border-solid border-amber-500 text-amber-700 dark:text-amber-300 transition-colors"
        >
          <AlertTriangle size={15} className="text-amber-600 dark:text-amber-400" /> Confirm Partial
        </button>

        {/* 3. Save & Confirm Stage */}
        <button
          type="button"
          onClick={(e) => onSave(e, 'CONFIRM')}
          disabled={isSubmitting}
          title="100% full verification: strict validation, marks stage Confirmed and unlocks next stage."
          className={submitBtnClassName}
          style={{
            background: customColor || 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
            boxShadow: customShadow || '0 2px 8px rgba(16, 185, 129, 0.35)'
          }}
        >
          <CheckCircle2 size={16} /> Save &amp; Confirm {stageLabel}
        </button>
      </div>
    </div>
  );
}

export default function StageConfigModal({
  isOpen,
  activeTab,
  onClose,
  onSwitchTab,
  modalParty,
  tenantId = null,
  userCompany = '',
  onDeleteParty,
  approvals = {},
  // S01
  s00Form,
  setS00Form,
  s00ContactTab,
  setS00ContactTab,
  s00Districts = [],
  locationStates = [],
  handleS00StateChange,
  handleS00Submit,
  // S02
  s01DistForm,
  setS01DistForm,
  handleS01DistSubmit,
  // S03
  s02DealerForm,
  setS02DealerForm,
  activeDistributors = [],
  handleS02DealerSubmit,
  // S04
  s03SubDealerForm,
  setS03SubDealerForm,
  activeDealers = [],
  parties = [],
  handleS03SubDealerSubmit,
  // S05
  s04CommForm,
  setS04CommForm,
  handleS04CommercialSubmit,
  // S06
  s05TerritoryForm,
  setS05TerritoryForm,
  s05Districts = [],
  s06ProductCategory,
  setS06ProductCategory,
  s05SelectedProducts = [],
  setS05SelectedProducts,
  handleS05StateChange,
  handleS05CombinedSubmit,
  // S07
  s06TeamMap = {},
  setS06TeamMap,
  employeeNames = [],
  handleS06TeamSubmit,
  // S08
  s08ActivationStatus,
  setS08ActivationStatus,
  s08SubStage = '',
  setS08SubStage,
  s08Remarks,
  setS08Remarks,
  handleS07Activation,
  activationErrors = []
}) {
  const [productSearch, setProductSearch] = useState('');
  const [tenantBranches, setTenantBranches] = useState([]);
  const [serverDupResult, setServerDupResult] = useState({
    partyDuplicates: {},
    leadDuplicates: {},
    gstinDuplicates: {}
  });
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState(false);

  const S01_PHONE_FIELDS = useMemo(() => ([
    { key: 'biz_contact_no_1', label: 'Business Contact 1' },
    { key: 'biz_contact_no_2', label: 'Business Contact 2' },
    { key: 'biz_alt_no_1', label: 'Business Alt 1' },
    { key: 'biz_alt_no_2', label: 'Business Alt 2' },
    { key: 'contact_mobile_1_1', label: 'Contact 1 Mobile 1' },
    { key: 'contact_mobile_1_2', label: 'Contact 1 Mobile 2' },
    { key: 'contact_alt_mobile_1_1', label: 'Contact 1 Alt 1' },
    { key: 'contact_alt_mobile_1_2', label: 'Contact 1 Alt 2' },
    { key: 'contact_mobile_2_1', label: 'Contact 2 Mobile 1' },
    { key: 'contact_mobile_2_2', label: 'Contact 2 Mobile 2' },
    { key: 'contact_alt_mobile_2_1', label: 'Contact 2 Alt 1' },
    { key: 'contact_alt_mobile_2_2', label: 'Contact 2 Alt 2' },
    { key: 'contact_mobile_3_1', label: 'Contact 3 Mobile 1' },
    { key: 'contact_mobile_3_2', label: 'Contact 3 Mobile 2' },
    { key: 'contact_alt_mobile_3_1', label: 'Contact 3 Alt 1' },
    { key: 'contact_alt_mobile_3_2', label: 'Contact 3 Alt 2' }
  ]), []);

  const normalizePhone10 = (raw) => {
    const digits = String(raw || '').replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : '';
  };

  const enteredS01Phones = useMemo(() => {
    if (!isOpen || activeTab !== 's01' || !s00Form) return [];
    const list = [];
    for (const f of S01_PHONE_FIELDS) {
      const ph = normalizePhone10(s00Form[f.key]);
      if (ph && ph !== '0000000000') {
        list.push({ key: f.key, label: f.label, phone: ph });
      }
    }
    return list;
  }, [isOpen, activeTab, s00Form, S01_PHONE_FIELDS]);

  const enteredS01Gstin = useMemo(() => {
    if (!isOpen || activeTab !== 's01' || !s00Form) return '';
    const g = String(s00Form.gstin || '').trim().toUpperCase();
    return g.length >= 10 ? g : '';
  }, [isOpen, activeTab, s00Form]);

  const enteredS01PhonesKey = useMemo(
    () => Array.from(new Set(enteredS01Phones.map(x => x.phone))).sort().join(','),
    [enteredS01Phones]
  );

  // Instant local lookup against loaded parties (catches all phone fields + GSTIN even with +91/formatting)
  const localPartyDuplicates = useMemo(() => {
    const byPhone = {};
    const byGstin = {};
    if (!isOpen || activeTab !== 's01' || (!enteredS01PhonesKey && !enteredS01Gstin)) {
      return { byPhone, byGstin };
    }
    const targetPhoneSet = new Set(enteredS01PhonesKey ? enteredS01PhonesKey.split(',') : []);
    const selfId = modalParty?.id || null;

    for (const p of (parties || [])) {
      if (!p || (selfId && p.id === selfId)) continue;
      if (enteredS01Gstin && !byGstin[enteredS01Gstin]) {
        const pg = String(p.gstin || '').trim().toUpperCase();
        if (pg && pg === enteredS01Gstin) {
          byGstin[enteredS01Gstin] = {
            partyId: p.id,
            partyCode: p.party_universal_code || 'PARTY',
            firmName: p.firm_name || p.legal_name || 'Existing Party'
          };
        }
      }
      if (targetPhoneSet.size > 0) {
        const meta = p.meta || {};
        const candidatePhones = [
          p.primary_mobile,
          p.biz_contact_no_1, p.biz_contact_no_2, p.biz_alt_no_1, p.biz_alt_no_2,
          p.contact_mobile_1_1, p.contact_mobile_1_2, p.contact_alt_mobile_1_1, p.contact_alt_mobile_1_2,
          p.contact_mobile_2_1, p.contact_mobile_2_2, p.contact_alt_mobile_2_1, p.contact_alt_mobile_2_2,
          p.contact_mobile_3_1, p.contact_mobile_3_2, p.contact_alt_mobile_3_1, p.contact_alt_mobile_3_2,
          meta.biz_contact_no_1, meta.biz_contact_no_2, meta.biz_alt_no_1, meta.biz_alt_no_2,
          meta.contact_mobile_1_1, meta.contact_mobile_2_1, meta.contact_mobile_3_1
        ];
        for (const rawPh of candidatePhones) {
          const ph = normalizePhone10(rawPh);
          if (ph && targetPhoneSet.has(ph) && !byPhone[ph]) {
            byPhone[ph] = {
              partyId: p.id,
              partyCode: p.party_universal_code || 'PARTY',
              firmName: p.firm_name || p.legal_name || 'Existing Party'
            };
          }
        }
      }
    }
    return { byPhone, byGstin };
  }, [isOpen, activeTab, parties, modalParty?.id, enteredS01PhonesKey, enteredS01Gstin]);

  // Debounced server lookup against DB Party Master, Party Contacts, Lead Data & GSTIN
  useEffect(() => {
    if (!isOpen || activeTab !== 's01') {
      setServerDupResult({ partyDuplicates: {}, leadDuplicates: {}, gstinDuplicates: {} });
      setIsCheckingDuplicates(false);
      return;
    }
    const uniquePhones = enteredS01PhonesKey ? enteredS01PhonesKey.split(',') : [];
    const gstins = enteredS01Gstin ? [enteredS01Gstin] : [];
    if (uniquePhones.length === 0 && gstins.length === 0) {
      setServerDupResult({ partyDuplicates: {}, leadDuplicates: {}, gstinDuplicates: {} });
      setIsCheckingDuplicates(false);
      return;
    }

    let isCancelled = false;
    setIsCheckingDuplicates(true);
    const timer = setTimeout(async () => {
      try {
        const res = await checkPartyAndLeadDuplicates(uniquePhones, tenantId || undefined, gstins);
        if (!isCancelled && res) {
          setServerDupResult({
            partyDuplicates: res.partyDuplicates || {},
            leadDuplicates: res.leadDuplicates || {},
            gstinDuplicates: res.gstinDuplicates || {}
          });
        }
      } catch {
        // Non-blocking fallback: localPartyDuplicates still protects Party Master
      } finally {
        if (!isCancelled) setIsCheckingDuplicates(false);
      }
    }, 400);

    return () => {
      isCancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, activeTab, enteredS01PhonesKey, enteredS01Gstin, tenantId]);

  // Combined live duplicate summary for S01 form
  const s01DuplicateSummary = useMemo(() => {
    const selfId = modalParty?.id || null;
    const partyMatches = [];
    const leadMatches = [];
    const byField = {};
    const seenPartyKeys = new Set();
    const seenLeadKeys = new Set();

    for (const item of enteredS01Phones) {
      const serverParty = serverDupResult.partyDuplicates?.[item.phone];
      const validServerParty = serverParty && (!selfId || serverParty.partyId !== selfId) ? serverParty : null;
      const partyMatch = localPartyDuplicates.byPhone[item.phone] || validServerParty || null;
      const leadMatch = serverDupResult.leadDuplicates?.[item.phone] || null;

      if (partyMatch || leadMatch) {
        byField[item.key] = { partyMatch, leadMatch };
      }
      if (partyMatch && !seenPartyKeys.has(`PHONE:${item.phone}`)) {
        seenPartyKeys.add(`PHONE:${item.phone}`);
        partyMatches.push({
          field: item.key,
          label: item.label,
          value: item.phone,
          matchType: 'PHONE',
          ...partyMatch
        });
      }
      if (leadMatch && !seenLeadKeys.has(item.phone)) {
        seenLeadKeys.add(item.phone);
        leadMatches.push({
          field: item.key,
          label: item.label,
          value: item.phone,
          ...leadMatch
        });
      }
    }

    if (enteredS01Gstin) {
      const serverGstin = serverDupResult.gstinDuplicates?.[enteredS01Gstin];
      const validServerGstin = serverGstin && (!selfId || serverGstin.partyId !== selfId) ? serverGstin : null;
      const gstinMatch = localPartyDuplicates.byGstin[enteredS01Gstin] || validServerGstin || null;
      if (gstinMatch) {
        byField.gstin = { partyMatch: gstinMatch, leadMatch: null };
        partyMatches.push({
          field: 'gstin',
          label: 'GSTIN',
          value: enteredS01Gstin,
          matchType: 'GSTIN',
          ...gstinMatch
        });
      }
    }

    return {
      partyMatches,
      leadMatches,
      byField,
      hasPartyDuplicate: partyMatches.length > 0,
      hasLeadDuplicate: leadMatches.length > 0
    };
  }, [enteredS01Phones, enteredS01Gstin, localPartyDuplicates, serverDupResult, modalParty?.id]);

  useEffect(() => {
    if (!isOpen) return;
    let isMounted = true;
    getTenantBranches(tenantId || userCompany || s00Form?.our_company || 'New Swan Group')
      .then(res => {
        if (isMounted && res?.success && Array.isArray(res.branches)) {
          const activeBranches = res.branches.filter(b => b.is_active !== false);
          setTenantBranches(activeBranches);
          if (!modalParty && !s00Form?.our_company && activeBranches.length > 0) {
            const firstCode = activeBranches[0].custom_code || activeBranches[0].legacy_code || activeBranches[0].branch_code || '';
            if (firstCode) {
              setS00Form(prev => (prev.our_company ? prev : { ...prev, our_company: firstCode }));
            }
          }
        }
      })
      .catch(() => {});
    return () => { isMounted = false; };
  }, [isOpen, tenantId, userCompany, s00Form?.our_company, modalParty, setS00Form]);

  if (!isOpen || !['s01', 's02', 's03', 's04', 's05', 's06', 's07', 's08'].includes(activeTab)) {
    return null;
  }

  // Gatekeeper verification logic
  let isGatekeeperLocked = false;
  let lockReason = '';
  let targetUnlockTab = 's01';
  let targetUnlockLabel = 'S01 Party Master Creation';

  if (modalParty) {
    if (activeTab === 's01') {
      if (modalParty?.source_lead_id && !approvals.s00) {
        isGatekeeperLocked = true;
        lockReason = 'This partner originated from Lead Data Stage 07. S00 Lead Transfer must be confirmed before creating S01 details.';
        targetUnlockTab = 's00';
        targetUnlockLabel = 'S00 Transfered to Party Master';
      }
    } else if (activeTab === 's02') {
      if (!approvals.s01) {
        isGatekeeperLocked = true;
        lockReason = 'S01 Party Master Creation must be Confirmed & Approved first.';
        targetUnlockTab = 's01';
        targetUnlockLabel = 'S01 Party Master Creation';
      }
    } else if (activeTab === 's03') {
      if (!approvals.s01) {
        isGatekeeperLocked = true;
        lockReason = 'S01 Party Master Creation must be Confirmed & Approved first.';
        targetUnlockTab = 's01';
        targetUnlockLabel = 'S01 Party Master Creation';
      }
    } else if (activeTab === 's04') {
      if (!approvals.s01) {
        isGatekeeperLocked = true;
        lockReason = 'S01 Party Master Creation must be Confirmed & Approved first.';
        targetUnlockTab = 's01';
        targetUnlockLabel = 'S01 Party Master Creation';
      }
    } else if (activeTab === 's05') {
      if (!approvals.s01 || !approvals.tier) {
        isGatekeeperLocked = true;
        lockReason = 'Channel Tier Registration (S02 Distributor / S03 Dealer / S04 Sub-Dealer) must be Confirmed & Approved first.';
        targetUnlockTab = modalParty?.party_type === 'Distributor' ? 's02' : (modalParty?.party_type === 'Dealer' ? 's03' : 's04');
        targetUnlockLabel = modalParty?.party_type === 'Distributor' ? 'S02 Distributor Registration' : (modalParty?.party_type === 'Dealer' ? 'S03 Dealer Registration' : 'S04 Sub-Dealer Registration');
      }
    } else if (activeTab === 's06') {
      if (!approvals.s05) {
        isGatekeeperLocked = true;
        lockReason = 'S05 Commercial Security Details must be Confirmed & Approved first.';
        targetUnlockTab = 's05';
        targetUnlockLabel = 'S05 Commercial Security Details';
      }
    } else if (activeTab === 's07') {
      if (!approvals.s06) {
        isGatekeeperLocked = true;
        lockReason = 'S06 Product Auth & Territory Allocation must be Confirmed & Approved first.';
        targetUnlockTab = 's06';
        targetUnlockLabel = 'S06 Product Auth & Territory';
      }
    } else if (activeTab === 's08') {
      if (!approvals.s01 || !approvals.tier || !approvals.s05 || !approvals.s06 || !approvals.s07) {
        isGatekeeperLocked = true;
        lockReason = 'Pre-Flight Verification Incomplete: All stages (S01 through S07) must be Confirmed & Approved before activating this Channel Partner.';
        if (!approvals.s01) { targetUnlockTab = 's01'; targetUnlockLabel = 'S01 Party Master'; }
        else if (!approvals.tier) { targetUnlockTab = modalParty?.party_type === 'Distributor' ? 's02' : (modalParty?.party_type === 'Dealer' ? 's03' : 's04'); targetUnlockLabel = 'Tier Registration'; }
        else if (!approvals.s05) { targetUnlockTab = 's05'; targetUnlockLabel = 'S05 Commercial Security'; }
        else if (!approvals.s06) { targetUnlockTab = 's06'; targetUnlockLabel = 'S06 Product & Territory'; }
        else if (!approvals.s07) { targetUnlockTab = 's07'; targetUnlockLabel = 'S07 Sales Team'; }
      }
    }
  }

  const stageTitles = {
    s01: 'Party Master Creation (Firm Identity & 22 Contact Channels)',
    s02: 'Distributor Registration (Level 1 Master Channel Hub)',
    s03: 'Dealer Registration (Level 2 Authorized Showroom)',
    s04: 'Sub-Dealer Registration (Level 3 Retail Counter)',
    s05: 'Commercial Security Details & Billing Route',
    s06: 'Product Authorization & Territory Allocation',
    s07: 'Sales & Service Team Assignment (8 Dedicated Roles)',
    s08: 'Partner Activation & Final Status Desk'
  };

  const currentTheme = STAGE_THEME_MAP[activeTab] || STAGE_THEME_MAP.s01;

  // Reusable theme-adaptive class tokens for all modal forms
  const cardCls = 'crm-saas-card bg-canvas border border-solid border-line rounded-xl p-4 mb-4';
  const inputCls = 'crm-saas-input w-full px-3 py-2 bg-surface border border-solid border-line-strong rounded-lg text-ink text-xs';
  const labelCls = 'block mb-1.5 text-muted font-semibold text-xs';
  const sectionHeaderCls = 'text-sm font-extrabold mb-3';
  const cancelBtnCls = 'crm-saas-btn-secondary inline-flex items-center gap-1.5 px-4 py-2.5 bg-surface border border-solid border-line-strong rounded-lg text-muted hover:text-ink font-semibold text-xs cursor-pointer transition-colors';
  const submitBtnCls = 'inline-flex items-center gap-1.5 px-5 py-2.5 border-0 rounded-lg text-white font-extrabold text-xs cursor-pointer transition-all hover:brightness-110';
  const locationInputStyle = {
    width: '100%',
    padding: '0.5rem 0.75rem',
    background: 'var(--bg-surface, #ffffff)',
    border: '1px solid var(--border-light, #cbd5e1)',
    borderRadius: '8px',
    color: 'var(--text-primary, #0f172a)',
    fontSize: '0.8rem'
  };
  const branchTriggerStyle = {
    border: '1px solid rgba(245, 158, 11, 0.4)',
    background: 'rgba(245, 158, 11, 0.05)',
    fontWeight: 600,
    minHeight: '36px',
    borderRadius: '8px'
  };

  return (
    <div className={`${styles.dialog} crm-saas-modal-backdrop fixed inset-0 z-[9999] flex items-center justify-center p-2`}>
      <div
        className={`crm-saas-modal w-full ${activeTab === 's01' ? 'max-w-[1140px]' : 'max-w-[960px]'} max-h-[calc(100dvh-16px)] flex flex-col overflow-hidden rounded-2xl border border-solid border-line-strong border-t-4 bg-surface text-ink shadow-2xl`}
        style={{ borderTopColor: currentTheme.color }}
      >
        {/* Sticky Header */}
        <div className="px-4 py-3 border-0 border-b border-solid border-line bg-canvas flex justify-between items-center shrink-0 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="px-2.5 py-1.5 rounded-lg font-extrabold text-[11px] tracking-wider border border-solid shrink-0 tabular-nums"
              style={{
                background: currentTheme.bg,
                borderColor: currentTheme.border,
                color: currentTheme.color
              }}
            >
              {currentTheme.badge} ACTION
            </div>
            <div className="min-w-0">
              <h3 className="m-0 text-base font-extrabold text-ink tracking-tight">
                {stageTitles[activeTab]}
              </h3>
              <div className="m-0 mt-0.5 text-xs text-muted flex items-center gap-1.5 flex-wrap">
                {modalParty ? (
                  <>
                    <span className="font-bold tabular-nums" style={{ color: currentTheme.color }}>
                      {modalParty.party_universal_code || modalParty.distributor_code || modalParty.dealer_code || modalParty.sub_dealer_code || 'Partner'}
                    </span>
                    <span>•</span>
                    <span className="text-ink font-semibold">{modalParty.firm_name}</span>
                    <span
                      className={`text-[11px] px-1.5 py-0.5 rounded font-bold ${
                        modalParty.party_type === 'Distributor'
                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                          : modalParty.party_type === 'Dealer'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {modalParty.party_type}
                    </span>
                    {(modalParty?.our_company || s00Form.our_company) && (
                      <span
                        className={`text-[11px] px-1.5 py-0.5 rounded font-extrabold border border-solid ${
                          (modalParty?.our_company || s00Form.our_company).startsWith('NSTL')
                            ? 'bg-pink-500/15 text-pink-600 dark:text-pink-400 border-pink-500/35'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35'
                        }`}
                      >
                        🏢 {(modalParty?.our_company || s00Form.our_company).startsWith('NSTL') ? 'NSTLP' : (modalParty?.our_company || s00Form.our_company)}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="font-bold" style={{ color: currentTheme.color }}>+ Direct Channel Partner Onboarding</span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="bg-surface hover:bg-red-500/15 border border-solid border-line-strong hover:border-red-500 rounded-lg text-muted hover:text-red-500 px-3 py-1.5 cursor-pointer text-xs font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <X size={15} /> Close [Esc]
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-3 overflow-y-auto flex-1">
          {/* Gatekeeper Check */}
          {isGatekeeperLocked ? (
            <div className="bg-red-500/10 border-[1.5px] border-solid border-red-500 rounded-xl p-6 text-center my-4">
              <div className="flex items-center justify-center gap-2 text-red-600 dark:text-red-400 text-lg font-extrabold mb-2">
                <Lock size={22} /> Stage Gatekeeper Rule: Prerequisite Pending Confirmation
              </div>
              <p className="m-0 mx-auto mb-5 text-red-700 dark:text-red-300 text-sm max-w-[600px]">
                {lockReason}
              </p>
              <button
                type="button"
                onClick={() => onSwitchTab(targetUnlockTab)}
                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 border-0 text-white font-bold rounded-lg cursor-pointer text-sm inline-flex items-center gap-1.5 shadow-md transition-colors"
              >
                ← Go to {targetUnlockLabel} to Approve &amp; Confirm
              </button>
            </div>
          ) : (
            <>
              {/* Stage Audit Banner (Shows Last Employee & Timestamp) */}
              {modalParty?.stage_audit?.[activeTab] ? (
                <div className="bg-sky-500/8 border border-solid border-sky-500/25 rounded-lg px-3.5 py-2 mb-2.5 flex items-center justify-between flex-wrap gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    {modalParty.stage_audit[activeTab].status === 'DRAFT' ? (
                      <span className="text-[11px] font-extrabold px-2 py-0.5 rounded bg-slate-500/20 text-slate-600 dark:text-slate-300">
                        📝 DRAFT
                      </span>
                    ) : modalParty.stage_audit[activeTab].status === 'PARTIAL' ? (
                      <span className="text-[11px] font-extrabold px-2 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300">
                        ⚡ PARTIAL
                      </span>
                    ) : (
                      <span className="text-[11px] font-extrabold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                        ✓ CONFIRMED
                      </span>
                    )}
                    <span className="text-sky-700 dark:text-sky-400 font-extrabold">👤 By:</span>
                    <span className="font-bold text-ink">
                      {modalParty.stage_audit[activeTab].emp_name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-muted">
                    <span>🕒 Timestamp (IST):</span>
                    <span className="font-mono font-bold text-sky-700 dark:text-sky-400 tabular-nums">
                      {modalParty.stage_audit[activeTab].timestamp}
                    </span>
                  </div>
                </div>
              ) : modalParty?.last_activity ? (
                <div className="bg-canvas border border-solid border-line rounded-lg px-3.5 py-1.5 mb-2.5 flex items-center justify-between flex-wrap gap-2 text-[11px] text-muted">
                  <div>
                    Last Known Activity: <strong className="text-ink">{modalParty.last_activity.emp_name}</strong>
                  </div>
                  <div className="font-mono tabular-nums">
                    {modalParty.last_activity.timestamp}
                  </div>
                </div>
              ) : null}

              {/* ========================================================= */}
              {/* STAGE S01 FORM */}
              {/* ========================================================= */}
              {activeTab === 's01' && (
                <form
                  onSubmit={(e) => {
                    if (s01DuplicateSummary.hasPartyDuplicate) {
                      e.preventDefault();
                      return;
                    }
                    handleS00Submit(e);
                  }}
                >
                  {/* Live Duplicate Detection Banner (Party Master + Lead Data + GSTIN) */}
                  {(s01DuplicateSummary.hasPartyDuplicate || s01DuplicateSummary.hasLeadDuplicate || isCheckingDuplicates) && (
                    <div className="flex flex-col gap-2 mb-2.5">
                      {s01DuplicateSummary.hasPartyDuplicate && (
                        <div className="px-3.5 py-3 rounded-xl bg-red-500/12 border-[1.5px] border-solid border-red-500/55 text-red-700 dark:text-red-300 text-xs">
                          <div className="flex items-center gap-1.5 font-extrabold mb-1">
                            <AlertTriangle size={15} />
                            Duplicate Already Exists in Party Master — Save Blocked
                          </div>
                          {s01DuplicateSummary.partyMatches.map((m, idx) => (
                            <div key={`${m.matchType}-${m.value}-${idx}`} className="text-xs leading-relaxed">
                              • <strong>{m.label}</strong> (<code className="font-mono tabular-nums">{m.value}</code>) matches existing Party{' '}
                              <strong className="tabular-nums">{m.partyCode}</strong> — <strong>{m.firmName}</strong>
                            </div>
                          ))}
                        </div>
                      )}

                      {s01DuplicateSummary.hasLeadDuplicate && (
                        <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 border-[1.5px] border-solid border-amber-500/50 text-amber-800 dark:text-amber-300 text-xs">
                          <div className="flex items-center gap-1.5 font-extrabold mb-1">
                            <AlertTriangle size={15} />
                            Matching Record Found in Lead Data
                          </div>
                          {s01DuplicateSummary.leadMatches.map((m, idx) => (
                            <div key={`lead-${m.value}-${idx}`} className="text-xs leading-relaxed">
                              • <strong>{m.label}</strong> (<code className="font-mono tabular-nums">{m.value}</code>) exists in Lead{' '}
                              <strong className="tabular-nums">{m.leadRefId}</strong> ({m.company || m.name || 'Lead'}) — Stage: <strong>{m.status}</strong>
                            </div>
                          ))}
                        </div>
                      )}

                      {isCheckingDuplicates && !s01DuplicateSummary.hasPartyDuplicate && !s01DuplicateSummary.hasLeadDuplicate && (
                        <div className="text-xs text-muted font-semibold">
                          🔍 Checking Party Master &amp; Lead Data for duplicates...
                        </div>
                      )}
                    </div>
                  )}

                  {/* Basic Firm Details */}
                  <div className={cardCls}>
                    <div className={sectionHeaderCls} style={{ color: currentTheme.color }}>Basic Firm Details</div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5 text-xs">
                      <div>
                        <label className={labelCls}>Party Tier *</label>
                        <select
                          value={s00Form.party_type}
                          onChange={e => setS00Form({ ...s00Form, party_type: e.target.value })}
                          className={inputCls}
                        >
                          <option value="Distributor">Level 1: Distributor (Super Stockist)</option>
                          <option value="Dealer">Level 2: Dealer (Authorized Showroom)</option>
                          <option value="Sub-Dealer">Level 3: Sub-Dealer (Retail Counter)</option>
                        </select>
                      </div>
                      <div>
                        <UniversalBranchSelect
                          label="Our Company / Branch"
                          required
                          value={s00Form.our_company || ''}
                          onChange={val => setS00Form({ ...s00Form, our_company: val })}
                          branches={tenantBranches}
                          placeholder="Select Company / Branch"
                          triggerStyle={branchTriggerStyle}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Firm / Trade Name *</label>
                        <input
                          type="text"
                          required
                          value={s00Form.firm_name}
                          onChange={e => setS00Form({ ...s00Form, firm_name: e.target.value })}
                          placeholder="e.g. Kisan Agro Machinery"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Legal Registered Name</label>
                        <input
                          type="text"
                          value={s00Form.legal_name}
                          onChange={e => setS00Form({ ...s00Form, legal_name: e.target.value })}
                          placeholder="As per GST/PAN"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Constitution Type</label>
                        <select
                          value={s00Form.constitution_type}
                          onChange={e => setS00Form({ ...s00Form, constitution_type: e.target.value })}
                          className={inputCls}
                        >
                          <option value="PROPRIETORSHIP">Proprietorship</option>
                          <option value="PARTNERSHIP">Partnership</option>
                          <option value="PVT_LTD">Pvt. Ltd.</option>
                          <option value="LTD">Public Ltd.</option>
                          <option value="LLP">LLP</option>
                        </select>
                      </div>
                      <div>
                        <label className="flex items-center justify-between mb-1.5 text-muted font-semibold text-xs">
                          <span>Tenant Custom / ERP ID</span>
                          <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold">Tally / Custom Software</span>
                        </label>
                        <input
                          type="text"
                          value={s00Form.external_sap_code || ''}
                          onChange={e => setS00Form({ ...s00Form, external_sap_code: e.target.value })}
                          placeholder="e.g. ERP-1049, TLY-88"
                          className={`${inputCls} tabular-nums ${
                            s00Form.external_sap_code ? 'border-indigo-500/45 bg-indigo-500/5' : ''
                          }`}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>GSTIN</label>
                        <input
                          type="text"
                          value={s00Form.gstin}
                          onChange={e => setS00Form({ ...s00Form, gstin: e.target.value })}
                          placeholder="15-digit GSTIN"
                          className={`${inputCls} tabular-nums ${
                            s01DuplicateSummary.byField.gstin?.partyMatch ? 'border-[1.5px] border-red-500' : ''
                          }`}
                        />
                        {s01DuplicateSummary.byField.gstin?.partyMatch && (
                          <div className="mt-1 text-[11px] font-bold text-red-600 dark:text-red-400 tabular-nums">
                            ⚠ Duplicate GSTIN: {s01DuplicateSummary.byField.gstin.partyMatch.partyCode} ({s01DuplicateSummary.byField.gstin.partyMatch.firmName})
                          </div>
                        )}
                      </div>
                      <div>
                        <label className={labelCls}>PAN</label>
                        <input
                          type="text"
                          value={s00Form.pan}
                          onChange={e => setS00Form({ ...s00Form, pan: e.target.value })}
                          placeholder="10-digit PAN"
                          className={`${inputCls} tabular-nums`}
                        />
                      </div>

                      {/* State Name (Location Master) */}
                      <div>
                        <label className={`${labelCls} font-bold`} style={{ color: currentTheme.color }}>
                          State Name * <span className="text-[11px] text-muted font-medium">(Location Master)</span>
                        </label>
                        <select
                          value={s00Form.state_name}
                          onChange={e => handleS00StateChange(e.target.value)}
                          className={`${inputCls} border-[1.5px]`}
                          style={{ borderColor: currentTheme.color }}
                        >
                          {(locationStates.length > 0 ? locationStates.map(s => s.state_name || s.name) : ALL_INDIAN_STATES).map(s => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </div>

                      {/* District Name (Location Master) */}
                      <div>
                        <label className={`${labelCls} font-bold`} style={{ color: currentTheme.color }}>
                          District Name * <span className="text-[11px] text-muted font-medium">(Location Master)</span>
                        </label>
                        <select
                          required
                          value={s00Form.district_name}
                          onChange={e => setS00Form({ ...s00Form, district_name: e.target.value })}
                          className={`${inputCls} border-[1.5px]`}
                          style={{ borderColor: currentTheme.color }}
                        >
                          <option value="">-- Select District --</option>
                          {s00Districts.map(d => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      </div>

                      {/* PIN Code */}
                      <div>
                        <label className={labelCls}>PIN Code</label>
                        <input
                          type="text"
                          maxLength={6}
                          value={s00Form.pincode || ''}
                          onChange={e => setS00Form({ ...s00Form, pincode: e.target.value })}
                          placeholder="e.g. 141401"
                          className={`${inputCls} tabular-nums`}
                        />
                      </div>

                      {/* Location Name */}
                      <div>
                        <label className={labelCls}>Location Name</label>
                        <LocationNameSelect
                          value={s00Form.city_village || ''}
                          locationId={s00Form.sales_target_location_id || ''}
                          stateName={s00Form.state_name || ''}
                          districtName={s00Form.district_name || ''}
                          branchCode={s00Form.our_company || 'All'}
                          onChange={(sel) => setS00Form({
                            ...s00Form,
                            city_village: sel.location_name,
                            sales_target_location_id: sel.sales_target_location_id || ''
                          })}
                          placeholder="e.g. Khanna"
                          style={locationInputStyle}
                        />
                      </div>

                      {/* Tehsil Name */}
                      <div>
                        <label className={labelCls}>Tehsil Name</label>
                        <input
                          type="text"
                          value={s00Form.tehsil || ''}
                          onChange={e => setS00Form({ ...s00Form, tehsil: e.target.value })}
                          placeholder="e.g. Khanna"
                          className={inputCls}
                        />
                      </div>

                      {/* Block Name */}
                      <div>
                        <label className={labelCls}>Block Name</label>
                        <input
                          type="text"
                          value={s00Form.block_name || ''}
                          onChange={e => setS00Form({ ...s00Form, block_name: e.target.value })}
                          placeholder="e.g. Samrala"
                          className={inputCls}
                        />
                      </div>

                      {/* Full Address */}
                      <div className="sm:col-span-2">
                        <label className={labelCls}>Full Address</label>
                        <input
                          type="text"
                          value={s00Form.address || ''}
                          onChange={e => setS00Form({ ...s00Form, address: e.target.value })}
                          placeholder="Shop / Plot No., Industrial Area / Mandi, Full Postal Address..."
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Sub-Tabs for Business Contacts vs Person 1 vs Person 2 vs Person 3 */}
                  <div className="flex flex-wrap gap-1.5 border-0 border-b border-solid border-line pb-2 mb-2.5">
                    <button
                      type="button"
                      onClick={() => setS00ContactTab('biz')}
                      className={`px-3 py-1.5 rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
                        s00ContactTab === 'biz'
                          ? 'bg-sky-600 border-sky-600 text-white'
                          : 'bg-surface border-line-strong text-muted hover:text-ink hover:bg-raised'
                      }`}
                    >
                      🏢 Business Contacts (Official Firm)
                    </button>
                    <button
                      type="button"
                      onClick={() => setS00ContactTab('person1')}
                      className={`px-3 py-1.5 rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
                        s00ContactTab === 'person1'
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-surface border-line-strong text-muted hover:text-ink hover:bg-raised'
                      }`}
                    >
                      👤 Contact Person 1 (Primary Key Official)
                    </button>
                    <button
                      type="button"
                      onClick={() => setS00ContactTab('person2')}
                      className={`px-3 py-1.5 rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
                        s00ContactTab === 'person2'
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'bg-surface border-line-strong text-muted hover:text-ink hover:bg-raised'
                      }`}
                    >
                      👥 Contact Person 2 (Secondary / Accounts)
                    </button>
                    <button
                      type="button"
                      onClick={() => setS00ContactTab('person3')}
                      className={`px-3 py-1.5 rounded-lg border border-solid text-xs font-bold cursor-pointer transition-colors ${
                        s00ContactTab === 'person3'
                          ? 'bg-violet-600 border-violet-600 text-white'
                          : 'bg-surface border-line-strong text-muted hover:text-ink hover:bg-raised'
                      }`}
                    >
                      👤 Contact Person 3 (Additional Key Official)
                    </button>
                  </div>

                  {/* TAB A: BUSINESS CONTACTS */}
                  {s00ContactTab === 'biz' && (
                    <div className={`${cardCls} border-[1.5px] border-sky-600/35`}>
                      <div className={`${sectionHeaderCls} text-sky-600 dark:text-sky-400`}>
                        Official Business Communication Channels
                      </div>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5 text-xs">
                        <div>
                          <label className={labelCls}>Business Contact Number 1 *</label>
                          <input
                            type="text"
                            required
                            value={s00Form.biz_contact_no_1}
                            onChange={e => setS00Form({ ...s00Form, biz_contact_no_1: e.target.value })}
                            placeholder="Main business phone"
                            className={`${inputCls} tabular-nums ${
                              s01DuplicateSummary.byField.biz_contact_no_1?.partyMatch
                                ? 'border-[1.5px] border-red-500'
                                : s01DuplicateSummary.byField.biz_contact_no_1?.leadMatch
                                  ? 'border-[1.5px] border-amber-500'
                                  : ''
                            }`}
                          />
                          {s01DuplicateSummary.byField.biz_contact_no_1?.partyMatch && (
                            <div className="mt-1 text-[11px] font-bold text-red-600 dark:text-red-400 tabular-nums">
                              ⚠ Duplicate Party: {s01DuplicateSummary.byField.biz_contact_no_1.partyMatch.partyCode} ({s01DuplicateSummary.byField.biz_contact_no_1.partyMatch.firmName})
                            </div>
                          )}
                          {!s01DuplicateSummary.byField.biz_contact_no_1?.partyMatch && s01DuplicateSummary.byField.biz_contact_no_1?.leadMatch && (
                            <div className="mt-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                              ⚠ In Lead Data: {s01DuplicateSummary.byField.biz_contact_no_1.leadMatch.leadRefId} ({s01DuplicateSummary.byField.biz_contact_no_1.leadMatch.status})
                            </div>
                          )}
                        </div>
                        <div>
                          <label className={labelCls}>Business Contact Number 2</label>
                          <input
                            type="text"
                            value={s00Form.biz_contact_no_2}
                            onChange={e => setS00Form({ ...s00Form, biz_contact_no_2: e.target.value })}
                            placeholder="Second office phone"
                            className={`${inputCls} tabular-nums ${
                              s01DuplicateSummary.byField.biz_contact_no_2?.partyMatch
                                ? 'border-[1.5px] border-red-500'
                                : s01DuplicateSummary.byField.biz_contact_no_2?.leadMatch
                                  ? 'border-[1.5px] border-amber-500'
                                  : ''
                            }`}
                          />
                          {s01DuplicateSummary.byField.biz_contact_no_2?.partyMatch && (
                            <div className="mt-1 text-[11px] font-bold text-red-600 dark:text-red-400 tabular-nums">
                              ⚠ Duplicate Party: {s01DuplicateSummary.byField.biz_contact_no_2.partyMatch.partyCode} ({s01DuplicateSummary.byField.biz_contact_no_2.partyMatch.firmName})
                            </div>
                          )}
                        </div>
                        <div>
                          <label className={labelCls}>Business Alternate Number 1</label>
                          <input
                            type="text"
                            value={s00Form.biz_alt_no_1}
                            onChange={e => setS00Form({ ...s00Form, biz_alt_no_1: e.target.value })}
                            placeholder="Alternate landline / mobile"
                            className={`${inputCls} tabular-nums ${
                              s01DuplicateSummary.byField.biz_alt_no_1?.partyMatch
                                ? 'border-[1.5px] border-red-500'
                                : s01DuplicateSummary.byField.biz_alt_no_1?.leadMatch
                                  ? 'border-[1.5px] border-amber-500'
                                  : ''
                            }`}
                          />
                          {s01DuplicateSummary.byField.biz_alt_no_1?.partyMatch && (
                            <div className="mt-1 text-[11px] font-bold text-red-600 dark:text-red-400 tabular-nums">
                              ⚠ Duplicate Party: {s01DuplicateSummary.byField.biz_alt_no_1.partyMatch.partyCode} ({s01DuplicateSummary.byField.biz_alt_no_1.partyMatch.firmName})
                            </div>
                          )}
                        </div>
                        <div>
                          <label className={labelCls}>Business Alternate Number 2</label>
                          <input
                            type="text"
                            value={s00Form.biz_alt_no_2}
                            onChange={e => setS00Form({ ...s00Form, biz_alt_no_2: e.target.value })}
                            placeholder="Secondary alternate"
                            className={`${inputCls} tabular-nums ${
                              s01DuplicateSummary.byField.biz_alt_no_2?.partyMatch
                                ? 'border-[1.5px] border-red-500'
                                : s01DuplicateSummary.byField.biz_alt_no_2?.leadMatch
                                  ? 'border-[1.5px] border-amber-500'
                                  : ''
                            }`}
                          />
                          {s01DuplicateSummary.byField.biz_alt_no_2?.partyMatch && (
                            <div className="mt-1 text-[11px] font-bold text-red-600 dark:text-red-400 tabular-nums">
                              ⚠ Duplicate Party: {s01DuplicateSummary.byField.biz_alt_no_2.partyMatch.partyCode} ({s01DuplicateSummary.byField.biz_alt_no_2.partyMatch.firmName})
                            </div>
                          )}
                        </div>
                        <div>
                          <label className={labelCls}>Business Contact Mail ID 1</label>
                          <input type="email" value={s00Form.biz_email_1} onChange={e => setS00Form({ ...s00Form, biz_email_1: e.target.value })} placeholder="orders@domain.com" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Business Contact Mail ID 2</label>
                          <input type="email" value={s00Form.biz_email_2} onChange={e => setS00Form({ ...s00Form, biz_email_2: e.target.value })} placeholder="accounts@domain.com" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Business Alternate Mail ID 1</label>
                          <input type="email" value={s00Form.biz_alt_email_1} onChange={e => setS00Form({ ...s00Form, biz_alt_email_1: e.target.value })} placeholder="support@domain.com" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Business Alternate Mail ID 2</label>
                          <input type="email" value={s00Form.biz_alt_email_2} onChange={e => setS00Form({ ...s00Form, biz_alt_email_2: e.target.value })} placeholder="mgmt@domain.com" className={inputCls} />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB B: CONTACT PERSON 1 */}
                  {s00ContactTab === 'person1' && (
                    <div className={`${cardCls} border-[1.5px] border-emerald-600/35`}>
                      <div className={`${sectionHeaderCls} text-emerald-600 dark:text-emerald-400`}>
                        Contact Person 1 (Primary Key Official / Director / Proprietor)
                      </div>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5 text-xs">
                        <div className="sm:col-span-2">
                          <label className={labelCls}>Contact Person Name 1 *</label>
                          <input type="text" required value={s00Form.contact_person_name_1} onChange={e => setS00Form({ ...s00Form, contact_person_name_1: e.target.value })} placeholder="e.g. Sardar Gurdeep Singh" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Mobile 1.1 *</label>
                          <input type="text" required value={s00Form.contact_mobile_1_1} onChange={e => setS00Form({ ...s00Form, contact_mobile_1_1: e.target.value })} placeholder="10-digit primary mobile" className={`${inputCls} tabular-nums`} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Mobile 1.2</label>
                          <input type="text" value={s00Form.contact_mobile_1_2} onChange={e => setS00Form({ ...s00Form, contact_mobile_1_2: e.target.value })} placeholder="Second mobile" className={`${inputCls} tabular-nums`} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Alternate Mobile 1.1</label>
                          <input type="text" value={s00Form.contact_alt_mobile_1_1} onChange={e => setS00Form({ ...s00Form, contact_alt_mobile_1_1: e.target.value })} placeholder="Home / Alternate 1" className={`${inputCls} tabular-nums`} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Alternate Mobile 1.2</label>
                          <input type="text" value={s00Form.contact_alt_mobile_1_2} onChange={e => setS00Form({ ...s00Form, contact_alt_mobile_1_2: e.target.value })} placeholder="Alternate 2" className={`${inputCls} tabular-nums`} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Mail ID 1.2</label>
                          <input type="email" value={s00Form.contact_email_1_2} onChange={e => setS00Form({ ...s00Form, contact_email_1_2: e.target.value })} placeholder="person1@domain.com" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Alternate Mail ID 1.1</label>
                          <input type="email" value={s00Form.contact_alt_email_1_1} onChange={e => setS00Form({ ...s00Form, contact_alt_email_1_1: e.target.value })} placeholder="alt.person1@domain.com" className={inputCls} />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB C: CONTACT PERSON 2 */}
                  {s00ContactTab === 'person2' && (
                    <div className={`${cardCls} border-[1.5px] border-amber-600/35`}>
                      <div className={`${sectionHeaderCls} text-amber-600 dark:text-amber-400`}>
                        Contact Person 2 (Secondary Official / Showroom Manager / Partner)
                      </div>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5 text-xs">
                        <div className="sm:col-span-2">
                          <label className={labelCls}>Contact Person Name 2</label>
                          <input type="text" value={s00Form.contact_person_name_2} onChange={e => setS00Form({ ...s00Form, contact_person_name_2: e.target.value })} placeholder="e.g. Balwinder Kaur" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Mobile 2.1</label>
                          <input type="text" value={s00Form.contact_mobile_2_1} onChange={e => setS00Form({ ...s00Form, contact_mobile_2_1: e.target.value })} placeholder="Secondary person mobile" className={`${inputCls} tabular-nums`} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Mobile 2.2</label>
                          <input type="text" value={s00Form.contact_mobile_2_2} onChange={e => setS00Form({ ...s00Form, contact_mobile_2_2: e.target.value })} placeholder="Alternative mobile" className={`${inputCls} tabular-nums`} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Alternate Mobile 2.1</label>
                          <input type="text" value={s00Form.contact_alt_mobile_2_1} onChange={e => setS00Form({ ...s00Form, contact_alt_mobile_2_1: e.target.value })} placeholder="Home / Alternate 1" className={`${inputCls} tabular-nums`} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Alternate Mobile 2.2</label>
                          <input type="text" value={s00Form.contact_alt_mobile_2_2} onChange={e => setS00Form({ ...s00Form, contact_alt_mobile_2_2: e.target.value })} placeholder="Alternate 2" className={`${inputCls} tabular-nums`} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Mail ID 2.2</label>
                          <input type="email" value={s00Form.contact_email_2_2} onChange={e => setS00Form({ ...s00Form, contact_email_2_2: e.target.value })} placeholder="person2@domain.com" className={inputCls} />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Alternate Mail ID 2.1</label>
                          <input type="email" value={s00Form.contact_alt_email_2_1} onChange={e => setS00Form({ ...s00Form, contact_alt_email_2_1: e.target.value })} placeholder="alt.person2@domain.com" className={inputCls} />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB D: CONTACT PERSON 3 */}
                  {s00ContactTab === 'person3' && (
                    <div className={`${cardCls} border-[1.5px] border-violet-500/35`}>
                      <div className={`${sectionHeaderCls} text-violet-600 dark:text-violet-400`}>
                        Contact Person 3 (Additional Key Official / Field Representative / Alternate)
                      </div>
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5 text-xs">
                        <div className="sm:col-span-2">
                          <label className={labelCls}>Contact Person Name 3</label>
                          <input
                            type="text"
                            value={s00Form.contact_person_name_3 || ''}
                            onChange={e => setS00Form({ ...s00Form, contact_person_name_3: e.target.value })}
                            placeholder="e.g. Jaspreet Singh"
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Mobile 3.1</label>
                          <input
                            type="text"
                            value={s00Form.contact_mobile_3_1 || ''}
                            onChange={e => setS00Form({ ...s00Form, contact_mobile_3_1: e.target.value })}
                            placeholder="Additional mobile"
                            className={`${inputCls} tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Mobile 3.2</label>
                          <input
                            type="text"
                            value={s00Form.contact_mobile_3_2 || ''}
                            onChange={e => setS00Form({ ...s00Form, contact_mobile_3_2: e.target.value })}
                            placeholder="Second mobile"
                            className={`${inputCls} tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Alternate Mobile 3.1</label>
                          <input
                            type="text"
                            value={s00Form.contact_alt_mobile_3_1 || ''}
                            onChange={e => setS00Form({ ...s00Form, contact_alt_mobile_3_1: e.target.value })}
                            placeholder="Home / Alternate 1"
                            className={`${inputCls} tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Alternate Mobile 3.2</label>
                          <input
                            type="text"
                            value={s00Form.contact_alt_mobile_3_2 || ''}
                            onChange={e => setS00Form({ ...s00Form, contact_alt_mobile_3_2: e.target.value })}
                            placeholder="Alternate 2"
                            className={`${inputCls} tabular-nums`}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Mail ID 3.1</label>
                          <input
                            type="email"
                            value={s00Form.contact_email_3_1 || ''}
                            onChange={e => setS00Form({ ...s00Form, contact_email_3_1: e.target.value })}
                            placeholder="person3@domain.com"
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label className={labelCls}>Contact Person Alternate Mail ID 3.2</label>
                          <input
                            type="email"
                            value={s00Form.contact_email_3_2 || s00Form.contact_alt_email_3_1 || ''}
                            onChange={e => setS00Form({ ...s00Form, contact_email_3_2: e.target.value, contact_alt_email_3_1: e.target.value })}
                            placeholder="alt.person3@domain.com"
                            className={inputCls}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex justify-between items-center mt-2 flex-wrap gap-2">
                    <div>
                      {modalParty?.id && onDeleteParty && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onDeleteParty(modalParty);
                          }}
                          className="px-4 py-2.5 bg-red-500/15 hover:bg-red-500 border border-solid border-red-500 rounded-lg text-red-600 dark:text-red-400 hover:text-white font-bold text-xs cursor-pointer inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Trash2 size={15} /> Delete Party
                        </button>
                      )}
                    </div>
                    <div className="flex gap-2.5 items-center flex-wrap">
                      <button
                        type="button"
                        onClick={onClose}
                        className={cancelBtnCls}
                      >
                        <X size={15} /> Close [Esc]
                      </button>
                      <button
                        type="button"
                        disabled={s01DuplicateSummary.hasPartyDuplicate}
                        onClick={(e) => {
                          if (s01DuplicateSummary.hasPartyDuplicate) return;
                          handleS00Submit(e, 'DRAFT');
                        }}
                        title={s01DuplicateSummary.hasPartyDuplicate ? 'Blocked: Duplicate Party already exists' : 'Save entered firm details as Draft without strict validation'}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 bg-slate-500/12 hover:bg-slate-500/22 border-[1.5px] border-solid border-slate-500 text-ink transition-colors"
                      >
                        <FileText size={15} className="text-slate-500" /> Save as Draft
                      </button>
                      <button
                        type="button"
                        disabled={s01DuplicateSummary.hasPartyDuplicate}
                        onClick={(e) => {
                          if (s01DuplicateSummary.hasPartyDuplicate) return;
                          handleS00Submit(e, 'PARTIAL');
                        }}
                        title={s01DuplicateSummary.hasPartyDuplicate ? 'Blocked: Duplicate Party already exists' : 'Provisional confirmation: save S01 and mark as Partial'}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 bg-amber-500/15 hover:bg-amber-500/25 border-[1.5px] border-solid border-amber-500 text-amber-700 dark:text-amber-300 transition-colors"
                      >
                        <AlertTriangle size={15} className="text-amber-600 dark:text-amber-400" /> Confirm Partial
                      </button>
                      <button
                        type="submit"
                        disabled={s01DuplicateSummary.hasPartyDuplicate}
                        onClick={(e) => {
                          if (s01DuplicateSummary.hasPartyDuplicate) {
                            e.preventDefault();
                            return;
                          }
                          handleS00Submit(e, 'CONFIRM');
                        }}
                        title={s01DuplicateSummary.hasPartyDuplicate ? 'Blocked: Duplicate Party already exists' : 'Save & Confirm S01 Details'}
                        className={`${submitBtnCls} disabled:cursor-not-allowed disabled:opacity-45`}
                        style={{
                          background: currentTheme.gradient,
                          boxShadow: currentTheme.shadow
                        }}
                      >
                        <CheckCircle2 size={16} /> Save &amp; Confirm S01 Details
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* ========================================================= */}
              {/* STAGE S02 FORM */}
              {/* ========================================================= */}
              {activeTab === 's02' && (
                <form onSubmit={handleS01DistSubmit}>
                  {modalParty?.party_type && modalParty.party_type !== 'Distributor' && (
                    <div className="bg-amber-500/15 border border-solid border-amber-500 rounded-lg p-3 mb-2.5 text-xs text-amber-800 dark:text-amber-300 flex items-center flex-wrap gap-2">
                      <span>ℹ️ Notice: Current partner is registered as a <strong>{modalParty.party_type}</strong>. S02 is reserved for Distributors.</span>
                      <button
                        type="button"
                        onClick={() => onSwitchTab(modalParty.party_type === 'Dealer' ? 's03' : 's04')}
                        className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 border-0 rounded text-slate-950 font-bold cursor-pointer transition-colors"
                      >
                        Go to {modalParty.party_type === 'Dealer' ? 'S03 Dealer Registration' : 'S04 Sub-Dealer Registration'} ➔
                      </button>
                    </div>
                  )}

                  <div className={cardCls}>
                    <div className={sectionHeaderCls} style={{ color: currentTheme.color }}>
                      Distributor Territory Jurisdiction &amp; Operational Region
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-2.5 text-sm">
                      <div>
                        <label className={labelCls}>Jurisdiction Zone (Macro-Region) *</label>
                        <select
                          value={s01DistForm.zone || 'North Zone'}
                          onChange={e => setS01DistForm({ ...s01DistForm, zone: e.target.value })}
                          className={inputCls}
                        >
                          <option value="North Zone">North Zone (Punjab, Haryana, HP, J&amp;K, Rajasthan)</option>
                          <option value="Central Zone">Central Zone (MP, UP, Chhattisgarh)</option>
                          <option value="West Zone">West Zone (Gujarat, Maharashtra)</option>
                          <option value="South Zone">South Zone (Karnataka, AP, Telangana, TN)</option>
                          <option value="East Zone">East Zone (Bihar, WB, Odisha, Assam)</option>
                        </select>
                      </div>

                      <div>
                        <label className={labelCls}>Primary Assigned State *</label>
                        <select
                          value={s01DistForm.state || modalParty?.state_name || 'Punjab'}
                          onChange={e => setS01DistForm({ ...s01DistForm, state: e.target.value })}
                          className={inputCls}
                        >
                          {(locationStates.length > 0 ? locationStates.map(s => s.state_name || s.name) : ALL_INDIAN_STATES).map(s => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </div>

                      <div className="col-span-full">
                        {(() => {
                          const currentDistState = s01DistForm.state || modalParty?.state_name || 'Punjab';
                          const availableDistricts = INDIAN_STATE_DISTRICTS[currentDistState] || [];
                          const chips = Array.isArray(s01DistForm.districts)
                            ? s01DistForm.districts
                            : (s01DistForm.district
                                ? (typeof s01DistForm.district === 'string' ? s01DistForm.district.split(',').map(s => s.trim()).filter(Boolean) : [])
                                : (modalParty?.district_name ? modalParty.district_name.split(',').map(s => s.trim()).filter(Boolean) : []));

                          const handleChipsChange = (newChips) => {
                            setS01DistForm({
                              ...s01DistForm,
                              districts: newChips,
                              district: newChips.join(', ')
                            });
                          };

                          return (
                            <div>
                              <div className="flex justify-between items-center mb-1.5 flex-wrap gap-1.5">
                                <label className="mb-0 flex items-center gap-2 text-muted font-semibold text-xs">
                                  <span>Assigned Headquarter / Primary District(s) *</span>
                                  <span
                                    className={`text-[11px] font-bold px-1.5 py-0.5 rounded tabular-nums ${
                                      chips.length > 0
                                        ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                        : 'bg-red-500/15 text-red-600 dark:text-red-400'
                                    }`}
                                  >
                                    {chips.length > 0 ? `${chips.length} District${chips.length > 1 ? 's' : ''} Selected` : 'No District Added'}
                                  </span>
                                </label>
                                <span className="text-[11px] text-muted">
                                  Type district &amp; press Enter, or click suggested chips
                                </span>
                              </div>

                              <ChipInput
                                chips={chips}
                                onChange={handleChipsChange}
                                placeholder="Type district / HQ name and press Enter (e.g. Ludhiana, Bathinda, Karnal)..."
                                suggestions={availableDistricts}
                              />

                              {/* Quick pick popular districts for selected state */}
                              {availableDistricts.length > 0 && (
                                <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[11px] text-muted font-semibold">
                                    Suggested for {currentDistState}:
                                  </span>
                                  {availableDistricts.slice(0, 12).map(distName => {
                                    const isSelected = chips.includes(distName);
                                    return (
                                      <button
                                        key={distName}
                                        type="button"
                                        onClick={() => {
                                          if (isSelected) {
                                            handleChipsChange(chips.filter(c => c !== distName));
                                          } else {
                                            handleChipsChange([...chips, distName]);
                                          }
                                        }}
                                        className={`text-[11px] px-2.5 py-0.5 rounded-full border border-solid cursor-pointer inline-flex items-center gap-1 transition-colors ${
                                          isSelected
                                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold'
                                            : 'border-line-strong bg-surface text-ink hover:bg-raised font-medium'
                                        }`}
                                      >
                                        {isSelected ? '✓ ' : '+ '}{distName}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </div>
                    </div>
                  </div>

                  <StageActionButtons
                    onClose={onClose}
                    onSave={(e, mode) => handleS01DistSubmit(e, mode)}
                    stageLabel="S02 Distributor Details"
                    cancelBtnClassName={cancelBtnCls}
                    submitBtnClassName={submitBtnCls}
                    customColor={currentTheme.gradient}
                    customShadow={currentTheme.shadow}
                  />
                </form>
              )}

              {/* ========================================================= */}
              {/* STAGE S03 FORM */}
              {/* ========================================================= */}
              {activeTab === 's03' && (
                <form onSubmit={handleS02DealerSubmit}>
                  <div className={cardCls}>
                    <div className={sectionHeaderCls} style={{ color: currentTheme.color }}>
                      Dealer Hierarchy Tagging &amp; Showroom Details
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-2.5 text-sm">
                      <div className="sm:col-span-2">
                        <SearchablePartySelect
                          label="Parent Distributor (Strict Hierarchy Tagging)"
                          placeholder="Search active distributor by firm name, code, district, city..."
                          selectedId={s02DealerForm.parent_distributor_id}
                          options={activeDistributors}
                          onChange={(partyId) => setS02DealerForm({ ...s02DealerForm, parent_distributor_id: partyId })}
                          color="#059669"
                          required={true}
                          emptyNotice="No active Parent Distributor found"
                        />
                      </div>

                      <div>
                        <label className={labelCls}>Dealership Type</label>
                        <select
                          value={s02DealerForm.dealership_type}
                          onChange={e => setS02DealerForm({ ...s02DealerForm, dealership_type: e.target.value })}
                          className={inputCls}
                        >
                          <option value="Swan Exclusive Dealer">Swan Exclusive Dealer</option>
                          <option value="Multi-Brand Agro Showroom">Multi-Brand Agro Showroom</option>
                          <option value="Authorized Spares &amp; Implements">Authorized Spares &amp; Implements</option>
                        </select>
                      </div>

                      <div>
                        <label className={labelCls}>Showroom Area (Sq. Ft)</label>
                        <input
                          type="number"
                          value={s02DealerForm.showroom_area_sqft}
                          onChange={e => setS02DealerForm({ ...s02DealerForm, showroom_area_sqft: Number(e.target.value) })}
                          className={`${inputCls} tabular-nums`}
                        />
                      </div>
                    </div>
                  </div>

                  <StageActionButtons
                    onClose={onClose}
                    onSave={(e, mode) => handleS02DealerSubmit(e, mode)}
                    stageLabel="S03 Dealer Mapping"
                    cancelBtnClassName={cancelBtnCls}
                    submitBtnClassName={submitBtnCls}
                    customColor={currentTheme.gradient}
                    customShadow={currentTheme.shadow}
                  />
                </form>
              )}

              {/* ========================================================= */}
              {/* STAGE S04 FORM */}
              {/* ========================================================= */}
              {activeTab === 's04' && (
                <form onSubmit={handleS03SubDealerSubmit}>
                  <div className={cardCls}>
                    <div className={sectionHeaderCls} style={{ color: currentTheme.color }}>
                      Sub-Dealer Multi-Tier Hierarchy Placement
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-2.5 text-sm">
                      <div className="sm:col-span-2">
                        <SearchablePartySelect
                          label="Parent Dealer (Mandatory Retail Counter Placement)"
                          placeholder="Search active parent dealer by firm name, code, district, city..."
                          selectedId={s03SubDealerForm.parent_dealer_id}
                          options={activeDealers}
                          onChange={(partyId) => setS03SubDealerForm({ ...s03SubDealerForm, parent_dealer_id: partyId })}
                          color="#d97706"
                          required={true}
                          emptyNotice="No active Parent Dealer found"
                        />
                      </div>

                      {/* AUTO-DERIVED READ-ONLY DISTRIBUTOR CARD */}
                      <div className="sm:col-span-2 bg-amber-500/8 border-[1.5px] border-solid border-amber-600/35 rounded-xl p-3">
                        <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400 font-bold text-xs">
                          <Lock size={15} /> Auto-Derived Parent Distributor (System Enforced / Read-Only)
                        </div>
                        {s03SubDealerForm.parent_dealer_id ? (
                          (() => {
                            const selDlr = parties.find(p => p.id === s03SubDealerForm.parent_dealer_id);
                            const distName = selDlr?.parent_distributor?.firm_name || (selDlr?.parent_distributor_id ? 'Tagged Distributor' : 'Direct Company');
                            return (
                              <div className="mt-1.5 text-base font-bold text-ink">
                                👑 {distName} <span className="text-xs text-muted font-medium">(Derived from {selDlr?.firm_name})</span>
                              </div>
                            );
                          })()
                        ) : (
                          <div className="mt-1.5 text-muted text-xs">
                            Please select a Parent Dealer above to auto-identify Distributor.
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <StageActionButtons
                    onClose={onClose}
                    onSave={(e, mode) => handleS03SubDealerSubmit(e, mode)}
                    stageLabel="S04 Sub-Dealer Mapping"
                    cancelBtnClassName={cancelBtnCls}
                    submitBtnClassName={submitBtnCls}
                    customColor={currentTheme.gradient}
                    customShadow={currentTheme.shadow}
                  />
                </form>
              )}

              {/* ========================================================= */}
              {/* STAGE S05 FORM */}
              {/* ========================================================= */}
              {activeTab === 's05' && (
                <form onSubmit={handleS04CommercialSubmit}>
                  {/* Direct vs Distributor Billing Route Selector */}
                  <div className={`${cardCls} border-[1.5px] border-orange-600/35 mb-2.5`}>
                    <div className={`${sectionHeaderCls} text-orange-600 dark:text-orange-400`}>
                      ⚡ Billing Route Selection (Company vs Distributor Billing)
                    </div>
                    <div className="flex gap-3 flex-wrap">
                      <label className="flex items-center gap-2 cursor-pointer text-ink text-xs">
                        <input
                          type="radio"
                          name="billing_route"
                          value="DIRECT_COMPANY_BILLING"
                          checked={s04CommForm.billing_route_type === 'DIRECT_COMPANY_BILLING'}
                          onChange={() => setS04CommForm({ ...s04CommForm, billing_route_type: 'DIRECT_COMPANY_BILLING' })}
                          className="border border-solid border-line-strong"
                        />
                        <span className="font-semibold">Direct Company Billing (Swan Agro Ltd.)</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-ink text-xs">
                        <input
                          type="radio"
                          name="billing_route"
                          value="DISTRIBUTOR_BILLED"
                          checked={s04CommForm.billing_route_type === 'DISTRIBUTOR_BILLED'}
                          onChange={() => setS04CommForm({ ...s04CommForm, billing_route_type: 'DISTRIBUTOR_BILLED' })}
                          className="border border-solid border-line-strong"
                        />
                        <span className="font-semibold">Distributor Billed (via Tagged Distributor Godown)</span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer text-ink text-xs">
                        <input
                          type="radio"
                          name="billing_route"
                          value="DEALER_BILLED"
                          checked={s04CommForm.billing_route_type === 'DEALER_BILLED'}
                          onChange={() => setS04CommForm({ ...s04CommForm, billing_route_type: 'DEALER_BILLED' })}
                          className="border border-solid border-line-strong"
                        />
                        <span className="font-semibold">Dealer Billed (via Tagged Dealer)</span>
                      </label>
                    </div>

                    {s04CommForm.billing_route_type === 'DIRECT_COMPANY_BILLING' && (
                      <div className="mt-2 text-xs text-emerald-700 dark:text-emerald-400 font-semibold tabular-nums">
                        ℹ️ Direct Billing selected: Tagged Distributor will automatically receive a <strong>{s04CommForm.distributor_commission_percent || 2.5}%</strong> Territory Override Commission.
                      </div>
                    )}
                    {s04CommForm.billing_route_type === 'DISTRIBUTOR_BILLED' && (
                      <div className="mt-2 text-xs text-sky-700 dark:text-sky-400 font-semibold">
                        ℹ️ Distributor Billing selected: Tagged Distributor fulfills orders and bills directly from their godown.
                      </div>
                    )}
                    {s04CommForm.billing_route_type === 'DEALER_BILLED' && (
                      <div className="mt-2 text-xs text-amber-700 dark:text-amber-400 font-semibold">
                        ℹ️ Dealer Billing selected: Tagged Dealer supplies and bills this Sub-Dealer counter directly.
                      </div>
                    )}
                  </div>

                  <div className={cardCls}>
                    <div className={sectionHeaderCls} style={{ color: currentTheme.color }}>Security Deposit &amp; Commercial Terms</div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5 text-sm">
                      <div>
                        <label className={labelCls}>Security Deposit (₹)</label>
                        <input
                          type="number"
                          value={s04CommForm.security_deposit_amount}
                          onChange={e => setS04CommForm({ ...s04CommForm, security_deposit_amount: Number(e.target.value) })}
                          className={`${inputCls} tabular-nums`}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Security Deposit Date *</label>
                        <input
                          type="date"
                          value={s04CommForm.security_deposit_date}
                          onChange={e => setS04CommForm({ ...s04CommForm, security_deposit_date: e.target.value })}
                          className={`${inputCls} tabular-nums`}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Security Mode</label>
                        <select
                          value={s04CommForm.security_mode}
                          onChange={e => setS04CommForm({ ...s04CommForm, security_mode: e.target.value })}
                          className={inputCls}
                        >
                          <option value="Cheque">Security Cheques</option>
                          <option value="Bank Guarantee">Bank Guarantee</option>
                          <option value="Fixed Deposit">Fixed Deposit Lien</option>
                          <option value="Cash">Cash Deposit</option>
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Cheque / Receipt No.</label>
                        <input
                          type="text"
                          value={s04CommForm.receipt_no}
                          onChange={e => setS04CommForm({ ...s04CommForm, receipt_no: e.target.value })}
                          placeholder="e.g. CHQ-402911"
                          className={`${inputCls} tabular-nums`}
                        />
                      </div>
                    </div>
                  </div>

                  {/* First Billing Milestone */}
                  <div className={`${cardCls} mt-2`}>
                    <div className={`${sectionHeaderCls} text-emerald-600 dark:text-emerald-400`}>
                      📦 First Billing Milestone (Billing 1st Date, Amount &amp; Status)
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5 text-sm">
                      <div>
                        <label className={labelCls}>Billing 1st Date</label>
                        <input
                          type="date"
                          value={s04CommForm.billing_first_date || ''}
                          onChange={e => setS04CommForm({ ...s04CommForm, billing_first_date: e.target.value })}
                          className={`${inputCls} tabular-nums`}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Billing 1st Amount (₹)</label>
                        <input
                          type="number"
                          value={s04CommForm.billing_first_amount ?? ''}
                          onChange={e => setS04CommForm({ ...s04CommForm, billing_first_amount: e.target.value === '' ? '' : Number(e.target.value) })}
                          placeholder="e.g. 250000"
                          className={`${inputCls} tabular-nums`}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Billing 1st Status</label>
                        <select
                          value={s04CommForm.billing_first_status || 'Pending'}
                          onChange={e => setS04CommForm({ ...s04CommForm, billing_first_status: e.target.value })}
                          className={inputCls}
                        >
                          <option value="Pending">⏳ Pending (Order / Billing Awaited)</option>
                          <option value="Billed">📄 Billed (Invoice Generated)</option>
                          <option value="Dispatched">🚚 Dispatched (Goods in Transit)</option>
                          <option value="Delivered">📦 Delivered (Stock Received by Partner)</option>
                          <option value="Paid">✅ Paid (Payment Received / Settled)</option>
                          <option value="On Hold">⏸️ On Hold (Credit / Commercial Review)</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  <StageActionButtons
                    onClose={onClose}
                    onSave={(e, mode) => handleS04CommercialSubmit(e, mode)}
                    stageLabel="S05 Commercial Details"
                    cancelBtnClassName={cancelBtnCls}
                    submitBtnClassName={submitBtnCls}
                    customColor={currentTheme.gradient}
                    customShadow={currentTheme.shadow}
                  />
                </form>
              )}

              {/* ========================================================= */}
              {/* STAGE S06 FORM */}
              {/* ========================================================= */}
              {activeTab === 's06' && (
                <form onSubmit={handleS05CombinedSubmit}>
                  {/* 1. Product Authorization & Category */}
                  <div className={`${cardCls} mb-2.5`}>
                    <div className="flex justify-between items-center mb-2.5 border-0 border-b border-solid border-line pb-2 flex-wrap gap-2">
                      <div>
                        <div className={sectionHeaderCls} style={{ color: currentTheme.color }}>
                          1. Product Category &amp; Machinery Authorization
                        </div>
                        <p className="m-0 mt-0.5 text-xs text-muted">
                          Select product line category (Implement, Spare Part, or Both) and specify authorized machinery.
                        </p>
                      </div>
                    </div>

                    {/* Product Category Dropdown Field */}
                    <div className="mb-2.5 bg-surface p-3 rounded-xl border-[1.5px] border-solid border-cyan-600/35">
                      <label className="block mb-1.5 text-cyan-700 dark:text-cyan-400 font-extrabold text-xs">
                        Product Category *
                      </label>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <select
                          value={s06ProductCategory}
                          onChange={e => {
                            const val = e.target.value;
                            setS06ProductCategory(val);
                            if (val === 'Spare Part') {
                              setS05SelectedProducts(['SPARE_PARTS']);
                            } else if (val === 'Implement') {
                              setS05SelectedProducts(prev => {
                                const filtered = prev.filter(x => x !== 'SPARE_PARTS');
                                return filtered.length > 0 ? filtered : ['ROTAVATOR'];
                              });
                            } else if (val === 'Both') {
                              setS05SelectedProducts(prev => prev.includes('SPARE_PARTS') ? prev : [...prev, 'SPARE_PARTS']);
                            }
                          }}
                          className={`${inputCls} w-full sm:max-w-[320px] border-[1.5px] border-cyan-600 font-bold text-sm cursor-pointer`}
                        >
                          <option value="Implement">Implement</option>
                          <option value="Spare Part">Spare Part</option>
                          <option value="Both">Both</option>
                        </select>

                        <span
                          className={`text-xs font-bold px-3 py-1.5 rounded-lg border border-solid ${
                            s06ProductCategory === 'Implement'
                              ? 'bg-cyan-600/12 text-cyan-700 dark:text-cyan-300 border-cyan-600'
                              : s06ProductCategory === 'Spare Part'
                              ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-600'
                              : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-600'
                          }`}
                        >
                          {s06ProductCategory === 'Implement' && '🚜 Farm Implements (Rotavator, Mulcher, Laser Leveller, etc.)'}
                          {s06ProductCategory === 'Spare Part' && '⚙️ Genuine Blades, Gearbox & Spare Parts only'}
                          {s06ProductCategory === 'Both' && '✨ Both Implements & Genuine Spare Parts'}
                        </span>
                      </div>
                    </div>

                    {/* Header bar with counter, search & select all */}
                    <div className="flex justify-between items-center flex-wrap gap-2 mb-2.5">
                      <div className="text-xs font-bold text-ink flex items-center gap-2">
                        <span>Select Allowed Products ({s06ProductCategory === 'Both' ? 'All Products' : s06ProductCategory + 's'}):</span>
                        <span className="text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-cyan-600/15 text-cyan-700 dark:text-cyan-300 border border-solid border-cyan-600/30 tabular-nums">
                          {s05SelectedProducts.length} selected
                        </span>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {/* Filter Search */}
                        <div className="relative w-full sm:w-[210px]">
                          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                          <input
                            type="text"
                            value={productSearch}
                            onChange={e => setProductSearch(e.target.value)}
                            placeholder="Search 37 products..."
                            className={`${inputCls} py-1.5 pl-7 pr-2.5 text-xs`}
                          />
                        </div>

                        {/* Select All */}
                        <button
                          type="button"
                          onClick={() => {
                            const applicable = PRODUCT_GROUPS.filter(p => {
                              if (s06ProductCategory === 'Implement') return p.category === 'Implement';
                              if (s06ProductCategory === 'Spare Part') return p.category === 'Spare Part';
                              return true;
                            }).map(p => p.id);
                            setS05SelectedProducts(Array.from(new Set([...s05SelectedProducts, ...applicable])));
                          }}
                          className="px-2.5 py-1.5 rounded-md border border-solid border-cyan-600/40 bg-cyan-600/10 hover:bg-cyan-600/20 text-cyan-700 dark:text-cyan-300 text-xs font-bold cursor-pointer transition-colors"
                        >
                          ✓ Select All
                        </button>

                        {/* Clear */}
                        <button
                          type="button"
                          onClick={() => {
                            if (s06ProductCategory === 'Both') {
                              setS05SelectedProducts([]);
                            } else if (s06ProductCategory === 'Implement') {
                              setS05SelectedProducts(s05SelectedProducts.filter(id => {
                                const p = PRODUCT_GROUPS.find(x => x.id === id);
                                return p && p.category !== 'Implement';
                              }));
                            } else {
                              setS05SelectedProducts(s05SelectedProducts.filter(id => id !== 'SPARE_PARTS'));
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-md border border-solid border-line-strong bg-surface hover:bg-raised text-muted hover:text-ink text-xs font-bold cursor-pointer transition-colors"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    {/* Scrollable Products Grid */}
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-2.5 max-h-[340px] overflow-y-auto pr-1">
                      {PRODUCT_GROUPS.filter(p => {
                        if (s06ProductCategory === 'Implement' && p.category !== 'Implement') return false;
                        if (s06ProductCategory === 'Spare Part' && p.category !== 'Spare Part') return false;
                        if (productSearch.trim()) {
                          const q = productSearch.trim().toLowerCase();
                          return p.name.toLowerCase().includes(q) || (p.subCategory && p.subCategory.toLowerCase().includes(q));
                        }
                        return true;
                      }).map(p => {
                        const isChecked = s05SelectedProducts.includes(p.id) ||
                          s05SelectedProducts.includes(p.name) ||
                          (p.id.startsWith('ROTAVATOR_') && s05SelectedProducts.includes('ROTAVATOR')) ||
                          (p.id === 'LASER_LAND_LEVELLER' && s05SelectedProducts.includes('LASER_LEVELLER')) ||
                          (p.id === 'EXTRA_HEAVY_DUTY_CULTIVATOR' && s05SelectedProducts.includes('CULTIVATOR_TILLER')) ||
                          (p.id === 'HEAVY_DUTY_DISC_HARROW' && s05SelectedProducts.includes('DISC_HARROW'));

                        return (
                          <div
                            key={p.id}
                            onClick={() => {
                              if (isChecked) {
                                setS05SelectedProducts(s05SelectedProducts.filter(x =>
                                  x !== p.id && x !== p.name && x !== 'ROTAVATOR' && x !== 'LASER_LEVELLER' && x !== 'CULTIVATOR_TILLER' && x !== 'DISC_HARROW'
                                ));
                              } else {
                                setS05SelectedProducts([...s05SelectedProducts, p.id]);
                              }
                            }}
                            className={`p-2.5 rounded-lg border border-solid cursor-pointer flex items-center justify-between gap-2 transition-all ${
                              isChecked
                                ? 'border-[1.5px] border-cyan-600 bg-cyan-600/10 text-ink'
                                : 'border-line bg-surface hover:bg-raised text-ink'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className={`w-[18px] h-[18px] rounded border-[1.5px] border-solid flex items-center justify-center shrink-0 transition-colors ${
                                  isChecked ? 'border-cyan-600 bg-cyan-600' : 'border-line-strong bg-transparent'
                                }`}
                              >
                                {isChecked && <Check size={12} color="#fff" />}
                              </div>
                              <span className="font-semibold text-xs whitespace-nowrap overflow-hidden text-ellipsis" title={p.name}>
                                {p.name}
                              </span>
                            </div>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-bold shrink-0 ${
                                p.category === 'Implement'
                                  ? 'bg-cyan-600/12 text-cyan-700 dark:text-cyan-300'
                                  : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {p.subCategory || p.category}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* 2. Territory Allocation */}
                  <div className={cardCls}>
                    <div className={`${sectionHeaderCls} text-emerald-600 dark:text-emerald-400`}>
                      2. Geographic Territory &amp; Market Coverage
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2.5 text-xs">
                      <div>
                        <label className={labelCls}>
                          State * <span className="text-[11px] text-muted font-medium">(Location Master)</span>
                        </label>
                        <select
                          value={s05TerritoryForm.state}
                          onChange={e => handleS05StateChange(e.target.value)}
                          className={`${inputCls} border-[1.5px] border-cyan-600/45`}
                        >
                          {(locationStates.length > 0 ? locationStates.map(s => s.state_name || s.name) : ALL_INDIAN_STATES).map(s => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>
                          District * <span className="text-[11px] text-muted font-medium">(Location Master)</span>
                        </label>
                        <select
                          required
                          value={s05TerritoryForm.district}
                          onChange={e => setS05TerritoryForm({ ...s05TerritoryForm, district: e.target.value })}
                          className={`${inputCls} border-[1.5px] border-cyan-600/45`}
                        >
                          <option value="">-- Select District --</option>
                          {s05Districts.map(d => (
                            <option key={d} value={d}>{d}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className={labelCls}>Tehsil / Area</label>
                        <input
                          type="text"
                          value={s05TerritoryForm.tehsil_area}
                          onChange={e => setS05TerritoryForm({ ...s05TerritoryForm, tehsil_area: e.target.value })}
                          placeholder="e.g. Khanna"
                          className={inputCls}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Territory Type</label>
                        <select
                          value={s05TerritoryForm.territory_type}
                          onChange={e => setS05TerritoryForm({ ...s05TerritoryForm, territory_type: e.target.value })}
                          className={inputCls}
                        >
                          <option value="Exclusive">Exclusive (Single authorized dealer in this area)</option>
                          <option value="Shared">Shared Territory</option>
                          <option value="Open">Open Territory</option>
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <label className={`${labelCls} text-emerald-600 dark:text-emerald-400 font-bold`}>
                          Market Coverage Areas (Type Mandi / Areas &amp; press Enter to create chips)
                        </label>
                        <ChipInput
                          chips={s05TerritoryForm.market_coverage_chips}
                          onChange={newChips => setS05TerritoryForm({ ...s05TerritoryForm, market_coverage_chips: newChips })}
                          placeholder="Type mandi, market or village and press Enter..."
                          suggestions={['Khanna Grain Market', 'Samrala Chowk', 'Doraha Bypass', 'Sahnewal Mandi', 'Payal Road']}
                        />
                      </div>
                    </div>
                  </div>

                  <StageActionButtons
                    onClose={onClose}
                    onSave={(e, mode) => handleS05CombinedSubmit(e, mode)}
                    stageLabel="S06 Products &amp; Territory"
                    cancelBtnClassName={cancelBtnCls}
                    submitBtnClassName={submitBtnCls}
                    customColor={currentTheme.gradient}
                    customShadow={currentTheme.shadow}
                  />
                </form>
              )}

              {/* ========================================================= */}
              {/* STAGE S07 FORM */}
              {/* ========================================================= */}
              {activeTab === 's07' && (
                <form onSubmit={handleS06TeamSubmit}>
                  <p className="m-0 mb-2.5 text-muted text-xs">
                    Assign dedicated personnel for all 8 organizational roles. Type or pick multiple persons as chips.
                  </p>

                  <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,310px),1fr))] gap-2.5 text-xs">
                    {ALL_CLIENT_TEAM_ROLES.map(role => (
                      <div
                        key={role.id}
                        className="crm-saas-card bg-surface p-3 rounded-xl border border-solid border-line"
                      >
                        <div className="flex justify-between items-center mb-1.5">
                          <span className="font-bold text-violet-700 dark:text-violet-300">{role.label}</span>
                          <span className="text-[11px] text-muted tabular-nums">{s06TeamMap[role.id]?.length || 0} Assigned</span>
                        </div>
                        <ChipInput
                          chips={s06TeamMap[role.id] || []}
                          onChange={newChips => setS06TeamMap({ ...s06TeamMap, [role.id]: newChips })}
                          placeholder={`Search or type ${role.id} employee...`}
                          suggestions={employeeNames}
                        />
                      </div>
                    ))}
                  </div>

                  <StageActionButtons
                    onClose={onClose}
                    onSave={(e, mode) => handleS06TeamSubmit(e, mode)}
                    stageLabel="S07 Sales & Service Team"
                    cancelBtnClassName={cancelBtnCls}
                    submitBtnClassName={submitBtnCls}
                    customColor={currentTheme.gradient}
                    customShadow={currentTheme.shadow}
                  />
                </form>
              )}

              {/* ========================================================= */}
              {/* STAGE S08 FORM */}
              {/* ========================================================= */}
              {activeTab === 's08' && (
                <div>
                  {activationErrors.length > 0 && (
                    <div className="bg-red-500/12 border-[1.5px] border-solid border-red-500 rounded-xl p-3 mb-2.5">
                      <div className="font-bold text-red-600 dark:text-red-400 mb-1.5 text-xs">❌ Cannot Activate Partner:</div>
                      <ul className="m-0 pl-5 text-red-700 dark:text-red-300 text-xs">
                        {activationErrors.map((err, i) => <li key={i} className="mb-1">{err}</li>)}
                      </ul>
                    </div>
                  )}

                  {/* Pre-Flight Checklist Card */}
                  <div className={`${cardCls} mb-2.5`}>
                    <h4 className="m-0 mb-3 text-ink text-sm font-bold flex items-center gap-1.5">
                      <ShieldCheck size={18} className="text-emerald-600 dark:text-emerald-400" /> Pre-Flight Verification Checklist
                    </h4>
                    
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-2 text-xs">
                      <div className="flex items-center gap-2 text-ink">
                        <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" /> S01 Party Master Identity &amp; 22 Contacts
                      </div>
                      <div className="flex items-center gap-2 text-ink">
                        <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" /> S02/S03/S04 Hierarchy Placement Validated
                      </div>
                      <div className="flex items-center gap-2 text-ink">
                        <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" /> S05 Commercial Security &amp; Billing Route
                      </div>
                      <div className="flex items-center gap-2 text-ink">
                        <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" /> S06 Product Authorizations &amp; Territory
                      </div>
                      <div className="flex items-center gap-2 text-ink">
                        <CheckCircle2 size={16} className="text-emerald-600 dark:text-emerald-400 shrink-0" /> S07 Sales &amp; Service Team (8 Dedicated Roles)
                      </div>
                      <div className="flex items-center gap-2 text-ink">
                        <ShieldCheck size={16} className="text-cyan-600 dark:text-cyan-400 shrink-0" /> Indian Standard Time (IST) Audit Logging
                      </div>
                    </div>
                  </div>

                  {/* 2-Tier B2B Operational Status Architecture */}
                  {(() => {
                    const currentStatusObj = B2B_OPERATIONAL_STATUSES.find(s => s.id === s08ActivationStatus) || B2B_OPERATIONAL_STATUSES[0];
                    const activeSub = s08SubStage || currentStatusObj.defaultSubStage;

                    const handleSelectMainStatus = (statusId) => {
                      setS08ActivationStatus(statusId);
                      const targetStatus = B2B_OPERATIONAL_STATUSES.find(s => s.id === statusId);
                      if (targetStatus && setS08SubStage) {
                        const isCurrentSubValid = targetStatus.subStages.some(sub => sub.id === s08SubStage);
                        if (!isCurrentSubValid) {
                          setS08SubStage(targetStatus.defaultSubStage || targetStatus.subStages[0]?.id || '');
                        }
                      }
                    };

                    return (
                      <>
                        {/* Tier 1: 6 Main Operational Status Cards */}
                        <div className="mb-2.5">
                          <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                            <label className="text-sm font-extrabold text-ink">
                              Tier 1: Set Channel Partner Operational Status *
                            </label>
                            <span className="text-xs text-muted font-semibold tabular-nums">
                              6 Enterprise B2B Categories
                            </span>
                          </div>

                          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-2.5">
                            {B2B_OPERATIONAL_STATUSES.map(st => {
                              const isSel = s08ActivationStatus === st.id;
                              return (
                                <div
                                  key={st.id}
                                  onClick={() => handleSelectMainStatus(st.id)}
                                  className={`p-3 rounded-xl border-solid cursor-pointer transition-all relative ${
                                    isSel ? 'border-2' : 'border-[1.5px] border-line bg-surface hover:bg-raised'
                                  }`}
                                  style={isSel ? {
                                    borderColor: st.border,
                                    background: st.bg,
                                    boxShadow: `0 2px 10px ${st.color}25`
                                  } : undefined}
                                >
                                  <div className="flex items-center justify-between mb-1.5">
                                    <span
                                      className={`font-extrabold text-sm ${isSel ? '' : 'text-ink'}`}
                                      style={isSel ? { color: st.color } : undefined}
                                    >
                                      {st.label}
                                    </span>
                                    <div
                                      className={`w-4 h-4 rounded-full border-2 border-solid flex items-center justify-center ${
                                        isSel ? '' : 'border-line-strong'
                                      }`}
                                      style={isSel ? { borderColor: st.color } : undefined}
                                    >
                                      {isSel && <div className="w-2 h-2 rounded-full" style={{ background: st.color }} />}
                                    </div>
                                  </div>
                                  <div
                                    className={`text-[10px] font-extrabold uppercase mb-1 ${isSel ? '' : 'text-muted'}`}
                                    style={isSel ? { color: st.color } : undefined}
                                  >
                                    {st.category}
                                  </div>
                                  <p className="m-0 text-xs text-muted leading-snug">
                                    {st.desc}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Tier 2: Dynamic Sub-Stage Selector */}
                        <div
                          className="mb-2.5 p-3 rounded-xl border-[1.5px] border-solid"
                          style={{
                            background: currentStatusObj.bg,
                            borderColor: currentStatusObj.border
                          }}
                        >
                          <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                            <div>
                              <div className="text-sm font-extrabold text-ink">
                                Tier 2: Specific Operational Sub-Stage / Root Cause for {currentStatusObj.label} *
                              </div>
                              <div className="text-xs text-muted mt-0.5">
                                Choose the exact commercial classification or operational reason
                              </div>
                            </div>
                            <span
                              className="text-[11px] font-extrabold px-2.5 py-1 rounded text-white"
                              style={{ background: currentStatusObj.color }}
                            >
                              {currentStatusObj.category}
                            </span>
                          </div>

                          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,230px),1fr))] gap-2.5">
                            {currentStatusObj.subStages.map(sub => {
                              const isSubSel = activeSub === sub.id;
                              return (
                                <div
                                  key={sub.id}
                                  onClick={() => setS08SubStage && setS08SubStage(sub.id)}
                                  className={`p-3 rounded-lg border-solid cursor-pointer transition-all ${
                                    isSubSel ? 'border-2 bg-surface' : 'border-[1.5px] border-line-strong bg-surface/75 hover:bg-surface'
                                  }`}
                                  style={isSubSel ? {
                                    borderColor: currentStatusObj.color,
                                    boxShadow: `0 2px 8px ${currentStatusObj.color}35`
                                  } : undefined}
                                >
                                  <div className="flex items-center justify-between mb-1">
                                    <span
                                      className={`font-extrabold text-xs ${isSubSel ? '' : 'text-ink'}`}
                                      style={isSubSel ? { color: currentStatusObj.color } : undefined}
                                    >
                                      {sub.label}
                                    </span>
                                    <div
                                      className={`w-3.5 h-3.5 rounded-full border-2 border-solid flex items-center justify-center shrink-0 ${
                                        isSubSel ? '' : 'border-line-strong'
                                      }`}
                                      style={isSubSel ? { borderColor: currentStatusObj.color } : undefined}
                                    >
                                      {isSubSel && <div className="w-1.5 h-1.5 rounded-full" style={{ background: currentStatusObj.color }} />}
                                    </div>
                                  </div>
                                  <p className="m-0 text-[11px] text-muted leading-snug">
                                    {sub.hint}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Remarks */}
                        <div className="mb-2">
                          <label className={labelCls}>
                            Activation Remarks / Decision Notes
                          </label>
                          <textarea
                            rows="3"
                            value={s08Remarks}
                            onChange={e => setS08Remarks(e.target.value)}
                            placeholder="Enter reasons, special credit remarks, or audit notes for this status change..."
                            className={`${inputCls} resize-y`}
                          />
                        </div>

                        <div className="flex justify-between items-center gap-2.5 mt-3 pt-4 border-0 border-t border-solid border-line flex-wrap">
                          <button
                            type="button"
                            onClick={onClose}
                            className={cancelBtnCls}
                          >
                            <X size={15} /> Close [Esc]
                          </button>

                          <div className="flex items-center gap-2.5 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleS07Activation('DRAFT')}
                              title="Save remarks as Draft without activating partner"
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold cursor-pointer bg-slate-500/12 hover:bg-slate-500/22 border-[1.5px] border-solid border-slate-500 text-ink transition-colors"
                            >
                              <FileText size={15} className="text-slate-500" /> Save as Draft
                            </button>

                            <button
                              type="button"
                              onClick={() => handleS07Activation('PARTIAL')}
                              title="Provisional activation status: save remarks and mark as Partial"
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold cursor-pointer bg-amber-500/15 hover:bg-amber-500/25 border-[1.5px] border-solid border-amber-500 text-amber-700 dark:text-amber-300 transition-colors"
                            >
                              <AlertTriangle size={15} className="text-amber-600 dark:text-amber-400" /> Confirm Partial
                            </button>

                            <button
                              type="button"
                              onClick={() => handleS07Activation('CONFIRM')}
                              className="px-5 py-2.5 border-0 rounded-lg text-white font-extrabold text-sm cursor-pointer flex items-center gap-2 shadow-lg hover:brightness-110 transition-all"
                              style={{ background: currentStatusObj.gradient || 'linear-gradient(135deg, #16a34a, #15803d)' }}
                            >
                              <CheckCircle2 size={18} /> Confirm &amp; Set Status: &quot;{s08ActivationStatus}&quot; {activeSub ? `(${activeSub})` : ''}
                            </button>
                          </div>
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
