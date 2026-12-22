'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Filter, ChevronDown, ChevronUp, X, RotateCcw, Search } from 'lucide-react';

// Columns that have predefined/categorical values where a select dropdown is helpful
const CATEGORICAL_COLUMNS = new Set([
  'status', 'priority', 'source', 'source_name', 'our_company',
  'state_name', 'district_name', 'city_name', 'business_type',
  'assigned_to', 'assigned_to_name', 'created_by', 'entry_by'
]);

export default function MultiColumnFilterModal({
  isOpen,
  onClose,
  columns = [], // Array of { key: string, label: string }
  filterRules = {}, // { [key]: { condition: 'contains'|'start_with'|'equal'|'not_equal', value: string } }
  conditionType = 'AND', // 'AND' | 'OR'
  onApply,
  onResetAll,
  getUniqueValues = null
}) {
  const [draftRules, setDraftRules] = useState(filterRules);
  const [draftConditionType, setDraftConditionType] = useState(conditionType);
  const [expandedColumn, setExpandedColumn] = useState(null);
  const [searchFieldTerm, setSearchFieldTerm] = useState('');
  const [tooltipVisible, setTooltipVisible] = useState(false);
  const [alignment, setAlignment] = useState('left');
  const modalRef = useRef(null);
  const prevIsOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && modalRef.current) {
      const parentRect = modalRef.current.parentElement?.getBoundingClientRect();
      if (parentRect && typeof window !== 'undefined') {
        if (window.innerWidth - parentRect.left < 340) {
          setAlignment('right');
        } else {
          setAlignment('left');
        }
      }
    }
  }, [isOpen]);

  // Keep latest props in refs to avoid capturing stale values on open
  const filterRulesRef = useRef(filterRules);
  filterRulesRef.current = filterRules;
  const conditionTypeRef = useRef(conditionType);
  conditionTypeRef.current = conditionType;
  const columnsRef = useRef(columns);
  columnsRef.current = columns;

  // Sync state ONLY when transitioning from closed to open.
  // This guarantees that background realtime updates from other agents will NEVER wipe out active filter rules!
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setDraftRules(filterRulesRef.current || {});
      setDraftConditionType(conditionTypeRef.current || 'AND');
      setSearchFieldTerm('');
      if (columnsRef.current && columnsRef.current.length > 0) {
        setExpandedColumn(columnsRef.current[0].key);
      }
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen]);

  // Outside click to close
  useEffect(() => {
    const handleOutside = (e) => {
      if (modalRef.current && !modalRef.current.contains(e.target)) {
        onClose();
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const toggleAccordion = (key) => {
    setExpandedColumn(prev => (prev === key ? null : key));
  };

  const handleRuleChange = (key, field, val) => {
    setDraftRules(prev => {
      const current = prev[key] || { condition: 'contains', value: '' };
      const updated = { ...current, [field]: val };
      if (!updated.value && field === 'value') {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: updated };
    });
  };

  const handleResetSingle = (key) => {
    setDraftRules(prev => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleResetAll = () => {
    setDraftRules({});
    if (onResetAll) {
      onResetAll();
    }
  };

  const handleApply = () => {
    const cleanRules = {};
    Object.keys(draftRules).forEach(key => {
      if (draftRules[key]?.value && String(draftRules[key].value).trim() !== '') {
        cleanRules[key] = {
          condition: draftRules[key].condition || 'contains',
          value: String(draftRules[key].value).trim()
        };
      }
    });

    if (onApply) {
      onApply(cleanRules, draftConditionType);
    }
    onClose();
  };

  const activeRulesCount = Object.keys(draftRules).filter(k => draftRules[k]?.value && String(draftRules[k].value).trim() !== '').length;

  const filteredColumns = columns.filter(col =>
    col.label.toLowerCase().includes(searchFieldTerm.toLowerCase()) ||
    col.key.toLowerCase().includes(searchFieldTerm.toLowerCase())
  );

  return (
    <div
      ref={modalRef}
      className={`crm-saas-modal absolute top-full mt-1.5 w-[320px] max-w-[90vw] max-h-[min(540px,calc(100vh-130px))] z-[99999] flex flex-col overflow-hidden ${
        alignment === 'right' ? 'right-0 left-auto' : 'left-0 right-auto'
      }`}
    >
      {/* Header matching Image 2 */}
      <div className="px-4 py-3 border-b border-solid border-line flex items-center justify-between bg-surface shrink-0">
        <div className="flex items-center gap-2">
          <Filter size={16} className="text-accent shrink-0" />
          <span className="font-bold text-base text-ink">
            Filters
          </span>

          {/* OR / AND Toggle Switch */}
          <div
            className="relative flex items-center"
            onMouseEnter={() => setTooltipVisible(true)}
            onMouseLeave={() => setTooltipVisible(false)}
          >
            <button
              type="button"
              onClick={() => setDraftConditionType(prev => prev === 'AND' ? 'OR' : 'AND')}
              className={`flex items-center rounded-full p-0.5 w-12 h-[22px] border-0 cursor-pointer transition-colors duration-200 relative ${
                draftConditionType === 'AND' ? 'bg-accent' : 'bg-line-strong'
              }`}
              title="Toggle between AND / OR logic for all applied filters"
            >
              <div
                className={`w-[18px] h-[18px] rounded-full bg-white shadow-sm transition-transform duration-200 ${
                  draftConditionType === 'AND' ? 'translate-x-[26px]' : 'translate-x-0'
                }`}
              />
              <span
                className={`absolute text-[0.65rem] font-bold ${
                  draftConditionType === 'AND' ? 'text-white left-[5px]' : 'text-ink left-[23px]'
                }`}
              >
                {draftConditionType}
              </span>
            </button>

            {/* Tooltip Box */}
            {tooltipVisible && (
              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 bg-slate-900 text-white rounded-md px-2 py-1.5 text-[0.7rem] whitespace-normal w-[190px] shadow-lg z-[100000] leading-snug text-center">
                Turn on this toggle to apply <strong>OR / AND</strong> condition on applied filters
              </div>
            )}
          </div>
        </div>

        {/* Cancel and Apply Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-0 text-accent hover:text-accent-hover hover:bg-raised rounded-md cursor-pointer text-[0.85rem] font-medium px-2 py-1 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="crm-saas-btn-primary border-0 px-3 py-1.5 cursor-pointer text-[0.82rem]"
          >
            Apply
          </button>
        </div>
      </div>

      {/* Field Search Bar */}
      <div className="px-3 py-1.5 border-b border-solid border-line bg-raised shrink-0">
        <div className="relative flex items-center">
          <Search size={13} className="absolute left-2 text-muted pointer-events-none" />
          <input
            type="text"
            placeholder="Search filter fields..."
            value={searchFieldTerm}
            onChange={e => setSearchFieldTerm(e.target.value)}
            className="crm-saas-input w-full py-1.5 pr-2 pl-7 text-xs border border-solid"
          />
        </div>
      </div>

      {/* Accordion Columns List (Properly Constrained & Scrolling) */}
      <div className="flex-1 overflow-y-auto py-0.5 flex flex-col">
        {filteredColumns.map(col => {
          const isOpenCol = expandedColumn === col.key;
          const currentRule = draftRules[col.key] || { condition: 'contains', value: '' };
          const hasActiveFilter = Boolean(currentRule.value && String(currentRule.value).trim() !== '');
          const isCategorical = CATEGORICAL_COLUMNS.has(col.key);
          const isSelectMode = isCategorical && (currentRule.condition === 'equal' || currentRule.condition === 'not_equal');
          // ⚡ PERF FIX: Only compute unique values when this column's accordion is open AND in select mode.
          // Cap dropdown <select> rendering at 400 unique values to prevent freezing on high-cardinality columns.
          const MAX_SELECT_OPTIONS = 400;
          const allUniqueOptions = (isOpenCol && isSelectMode && typeof getUniqueValues === 'function')
            ? getUniqueValues(col.key).filter(Boolean)
            : [];
          const hasTooManyOptions = allUniqueOptions.length > MAX_SELECT_OPTIONS;
          const uniqueOptions = hasTooManyOptions ? [] : allUniqueOptions;


          return (
            <div
              key={col.key}
              className="border-b border-solid border-line"
            >
              {/* Accordion Header */}
              <div
                onClick={() => toggleAccordion(col.key)}
                className={`px-4 py-2.5 flex items-center justify-between cursor-pointer transition-colors ${
                  hasActiveFilter ? 'bg-accent/10' : 'bg-transparent hover:bg-raised'
                }`}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[0.85rem] ${
                      hasActiveFilter ? 'font-bold text-accent' : 'font-medium text-ink'
                    }`}
                  >
                    {col.label}
                  </span>
                  {hasActiveFilter && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-accent shrink-0"
                      title="Filter is active for this column"
                    />
                  )}
                </div>
                {isOpenCol ? <ChevronUp size={15} className="text-muted" /> : <ChevronDown size={15} className="text-muted" />}
              </div>

              {/* Accordion Body matching Image 2 */}
              {isOpenCol && (
                <div className="px-4 pt-2.5 pb-3.5 bg-surface border-t border-solid border-line">
                  {/* Condition Radio Buttons */}
                  <div className="flex flex-col gap-1.5 mb-2.5">
                    <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                      <input
                        type="radio"
                        name={`condition_${col.key}`}
                        checked={currentRule.condition === 'contains' || !currentRule.condition}
                        onChange={() => handleRuleChange(col.key, 'condition', 'contains')}
                        className="accent-accent w-[0.95rem] h-[0.95rem] cursor-pointer border border-solid border-line-strong"
                      />
                      <span>Contains</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                      <input
                        type="radio"
                        name={`condition_${col.key}`}
                        checked={currentRule.condition === 'start_with'}
                        onChange={() => handleRuleChange(col.key, 'condition', 'start_with')}
                        className="accent-accent w-[0.95rem] h-[0.95rem] cursor-pointer border border-solid border-line-strong"
                      />
                      <span>Start With</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                      <input
                        type="radio"
                        name={`condition_${col.key}`}
                        checked={currentRule.condition === 'equal'}
                        onChange={() => handleRuleChange(col.key, 'condition', 'equal')}
                        className="accent-accent w-[0.95rem] h-[0.95rem] cursor-pointer border border-solid border-line-strong"
                      />
                      <span>Equal</span>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
                      <input
                        type="radio"
                        name={`condition_${col.key}`}
                        checked={currentRule.condition === 'not_equal'}
                        onChange={() => handleRuleChange(col.key, 'condition', 'not_equal')}
                        className="accent-accent w-[0.95rem] h-[0.95rem] cursor-pointer border border-solid border-line-strong"
                      />
                      <span>Not Equal</span>
                    </label>
                  </div>

                  {/* Clean Input or Select (NO native datalist popup!) */}
                  <div className="relative mb-2">
                    {isSelectMode && uniqueOptions.length > 0 ? (
                      <select
                        value={currentRule.value || ''}
                        onChange={e => handleRuleChange(col.key, 'value', e.target.value)}
                        className={`crm-saas-input w-full px-2.5 py-1.5 text-xs border border-solid cursor-pointer ${
                          currentRule.value ? 'text-ink' : 'text-muted'
                        }`}
                      >
                        <option value="">Please Select</option>
                        {uniqueOptions.map((uVal, idx) => (
                          <option key={idx} value={uVal} className="text-ink bg-surface">
                            {uVal}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        placeholder={hasTooManyOptions ? `Type value (${allUniqueOptions.length} options)...` : 'Search..'}
                        value={currentRule.value || ''}
                        onChange={e => handleRuleChange(col.key, 'value', e.target.value)}
                        className="crm-saas-input w-full px-2.5 py-1.5 text-xs border border-solid"
                      />
                    )}
                  </div>

                  {/* Reset Link for this column */}
                  <div>
                    <button
                      type="button"
                      onClick={() => handleResetSingle(col.key)}
                      className="bg-transparent border-0 text-accent hover:underline text-xs font-medium cursor-pointer p-0"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {filteredColumns.length === 0 && (
          <div className="p-6 text-center text-xs text-muted">
            No columns match "{searchFieldTerm}"
          </div>
        )}
      </div>

      {/* Global Reset Footer */}
      <div className="px-3.5 py-2 border-t border-solid border-line flex items-center justify-between bg-raised shrink-0">
        <button
          type="button"
          onClick={handleResetAll}
          className="bg-transparent border-0 text-rose-600 dark:text-rose-400 hover:underline cursor-pointer text-xs font-semibold flex items-center gap-1 p-0"
        >
          <RotateCcw size={12} /> Clear All Filters
        </button>

        <span className="text-xs text-muted tabular-nums">
          {activeRulesCount} active {activeRulesCount === 1 ? 'filter' : 'filters'}
        </span>
      </div>
    </div>
  );
}
