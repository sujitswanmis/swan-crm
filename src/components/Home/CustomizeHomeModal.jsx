'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  X, Check, RotateCcw, LayoutDashboard, Sliders, Search,
  Zap, Navigation, Sparkles, Plus, Trash2, Edit3, Crown
} from 'lucide-react';
import {
  getPermittedWidgets,
  getPermittedActionsCatalog,
  getPermittedShortcutsCatalog,
  getDefaultEnabledWidgetIds,
  saveUserHomePrefs
} from './homeWidgetsConfig';
import { checkIsMasterAdmin } from '@/utils/permissionUtils';

const CUSTOM_CARD_COLORS = [
  '#2563eb', '#4f46e5', '#d97706', '#16a34a',
  '#dc2626', '#0d9488', '#db2777', '#9333ea'
];

export default function CustomizeHomeModal({
  isOpen,
  onClose,
  initialTab = 'cards',
  enabledWidgetIds = [],
  enabledActionIds = [],
  pinnedShortcutIds = [],
  customCards = [],
  onSavePreferences,
  onSaveWidgets,
  moduleAccess = {},
  userRole = '',
  userEmail = '',
  tenantEntitlements = null,
  tenantId = '',
  userId = 'default'
}) {
  const isMaster = checkIsMasterAdmin(moduleAccess, userRole, userEmail);

  const permittedWidgets = useMemo(
    () => getPermittedWidgets(moduleAccess, userRole, tenantEntitlements, tenantId, userEmail),
    [moduleAccess, userRole, tenantEntitlements, tenantId, userEmail]
  );
  const permittedActions = useMemo(
    () => getPermittedActionsCatalog(moduleAccess, userRole, tenantEntitlements, tenantId, userEmail),
    [moduleAccess, userRole, tenantEntitlements, tenantId, userEmail]
  );
  const permittedShortcuts = useMemo(
    () => getPermittedShortcutsCatalog(moduleAccess, userRole, tenantEntitlements, tenantId, userEmail),
    [moduleAccess, userRole, tenantEntitlements, tenantId, userEmail]
  );

  const [activeTab, setActiveTab] = useState(initialTab || 'cards');
  const [selectedWidgets, setSelectedWidgets] = useState([]);
  const [selectedActions, setSelectedActions] = useState([]);
  const [selectedShortcuts, setSelectedShortcuts] = useState([]);
  const [draftCustomCards, setDraftCustomCards] = useState([]);

  // Filters
  const [cardSearch, setCardSearch] = useState('');
  const [cardCategory, setCardCategory] = useState('ALL');
  const [shortcutSearch, setShortcutSearch] = useState('');
  const [shortcutFilter, setShortcutFilter] = useState('ALL'); // ALL | PINNED | MODULES | SUBTABS

  // Custom Card Editor state
  const [editingCardId, setEditingCardId] = useState(null);
  const [customTitle, setCustomTitle] = useState('');
  const [customDesc, setCustomDesc] = useState('');
  const [customColor, setCustomColor] = useState('#2563eb');
  const [customActionIds, setCustomActionIds] = useState([]);
  const [customShortcutIds, setCustomShortcutIds] = useState([]);
  const [customItemSearch, setCustomItemSearch] = useState('');
  const [customFormError, setCustomFormError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab || 'cards');
    const permittedWidgetSet = new Set(permittedWidgets.map(w => w.id));
    const permittedActionSet = new Set(permittedActions.map(a => a.id));
    const permittedShortcutSet = new Set(permittedShortcuts.map(s => s.id));

    setSelectedWidgets(
      Array.isArray(enabledWidgetIds)
        ? enabledWidgetIds.filter(id => permittedWidgetSet.has(id))
        : getDefaultEnabledWidgetIds(permittedWidgets, isMaster)
    );
    setSelectedActions(
      Array.isArray(enabledActionIds)
        ? enabledActionIds.filter(id => permittedActionSet.has(id))
        : permittedActions.filter(a => a.defaultEnabled).map(a => a.id)
    );
    setSelectedShortcuts(
      Array.isArray(pinnedShortcutIds)
        ? pinnedShortcutIds.filter(id => permittedShortcutSet.has(id))
        : permittedShortcuts.filter(s => s.defaultPinned).map(s => s.id)
    );
    setDraftCustomCards(Array.isArray(customCards) ? customCards : []);
    setCardSearch('');
    setCardCategory('ALL');
    setShortcutSearch('');
    setShortcutFilter('ALL');
    resetCustomCardForm();
  }, [isOpen, initialTab, enabledWidgetIds, enabledActionIds, pinnedShortcutIds, customCards, permittedWidgets, permittedActions, permittedShortcuts, isMaster]);

  const cardCategories = useMemo(() => {
    const cats = Array.from(new Set(permittedWidgets.map(w => w.category).filter(Boolean)));
    return ['ALL', ...cats];
  }, [permittedWidgets]);

  const filteredWidgets = useMemo(() => {
    const q = cardSearch.trim().toLowerCase();
    return permittedWidgets.filter(w => {
      if (cardCategory !== 'ALL' && w.category !== cardCategory) return false;
      if (!q) return true;
      return (
        w.title.toLowerCase().includes(q) ||
        w.description.toLowerCase().includes(q) ||
        w.category.toLowerCase().includes(q)
      );
    });
  }, [permittedWidgets, cardCategory, cardSearch]);

  const filteredShortcuts = useMemo(() => {
    const q = shortcutSearch.trim().toLowerCase();
    const pinnedSet = new Set(selectedShortcuts);
    return permittedShortcuts.filter(s => {
      if (shortcutFilter === 'PINNED' && !pinnedSet.has(s.id)) return false;
      if (shortcutFilter === 'MODULES' && !s.isModuleRoot) return false;
      if (shortcutFilter === 'SUBTABS' && s.isModuleRoot) return false;
      if (!q) return true;
      return (
        s.label.toLowerCase().includes(q) ||
        s.moduleLabel.toLowerCase().includes(q) ||
        s.category.toLowerCase().includes(q)
      );
    });
  }, [permittedShortcuts, shortcutSearch, shortcutFilter, selectedShortcuts]);

  const groupedShortcuts = useMemo(() => {
    const groups = new Map();
    for (const s of filteredShortcuts) {
      const key = s.moduleLabel || s.category || 'General';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(s);
    }
    return Array.from(groups.entries());
  }, [filteredShortcuts]);

  const filteredCustomPickerShortcuts = useMemo(() => {
    const q = customItemSearch.trim().toLowerCase();
    if (!q) return permittedShortcuts.slice(0, 60);
    return permittedShortcuts.filter(s =>
      s.label.toLowerCase().includes(q) ||
      s.moduleLabel.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q)
    ).slice(0, 60);
  }, [permittedShortcuts, customItemSearch]);

  if (!isOpen) return null;

  function resetCustomCardForm() {
    setEditingCardId(null);
    setCustomTitle('');
    setCustomDesc('');
    setCustomColor('#2563eb');
    setCustomActionIds([]);
    setCustomShortcutIds([]);
    setCustomItemSearch('');
    setCustomFormError('');
  }

  const toggleInList = (setter, id) => {
    setter(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleEditCustomCard = (card) => {
    setEditingCardId(card.id);
    setCustomTitle(card.title || '');
    setCustomDesc(card.description || '');
    setCustomColor(card.color || '#2563eb');
    setCustomActionIds(Array.isArray(card.actionIds) ? card.actionIds : []);
    setCustomShortcutIds(Array.isArray(card.shortcutIds) ? card.shortcutIds : []);
    setCustomFormError('');
  };

  const handleSaveCustomCardDraft = () => {
    const cleanTitle = customTitle.trim();
    if (!cleanTitle) {
      setCustomFormError('Please enter a card title (e.g. Morning Sales Routine).');
      return;
    }
    if (customActionIds.length === 0 && customShortcutIds.length === 0) {
      setCustomFormError('Pick at least 1 Quick Action or 1 Page/Sub-Tab shortcut to add inside this card.');
      return;
    }

    const payload = {
      id: editingCardId || `custom_${Date.now()}`,
      title: cleanTitle,
      description: customDesc.trim(),
      color: customColor,
      actionIds: customActionIds,
      shortcutIds: customShortcutIds
    };

    setDraftCustomCards(prev =>
      editingCardId
        ? prev.map(c => (c.id === editingCardId ? payload : c))
        : [...prev, payload]
    );
    resetCustomCardForm();
  };

  const handleDeleteCustomCard = (cardId) => {
    setDraftCustomCards(prev => prev.filter(c => c.id !== cardId));
    if (editingCardId === cardId) resetCustomCardForm();
  };

  const handleResetDefaults = () => {
    setSelectedWidgets(getDefaultEnabledWidgetIds(permittedWidgets, isMaster));
    setSelectedActions(permittedActions.filter(a => a.defaultEnabled).map(a => a.id));
    setSelectedShortcuts(permittedShortcuts.filter(s => s.defaultPinned).map(s => s.id));
  };

  const handleSaveAll = () => {
    const nextPrefs = {
      enabledWidgetIds: selectedWidgets,
      enabledActionIds: selectedActions,
      pinnedShortcutIds: selectedShortcuts,
      customCards: draftCustomCards
    };
    saveUserHomePrefs(userId, nextPrefs);
    if (typeof onSavePreferences === 'function') {
      onSavePreferences(nextPrefs);
    } else if (typeof onSaveWidgets === 'function') {
      onSaveWidgets(selectedWidgets);
    }
    onClose();
  };

  const tabs = [
    { id: 'cards', label: 'Module Cards', count: `${selectedWidgets.length}/${permittedWidgets.length}`, icon: <LayoutDashboard size={14} /> },
    { id: 'shortcuts', label: 'Pages & Sub-Tabs', count: selectedShortcuts.length, icon: <Navigation size={14} /> },
    { id: 'actions', label: 'Quick Actions', count: `${selectedActions.length}/${permittedActions.length}`, icon: <Zap size={14} /> },
    { id: 'custom', label: 'My Custom Cards', count: draftCustomCards.length, icon: <Sparkles size={14} /> }
  ];

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/55 backdrop-blur-[3px] p-2 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Customize My Home Dashboard"
        className="w-full max-w-[940px] max-h-[92vh] flex flex-col overflow-hidden rounded-2xl border border-solid border-line bg-surface text-ink shadow-2xl"
      >
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-0 border-b border-solid border-line bg-raised/70 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0 shadow-sm ${
                isMaster
                  ? 'bg-gradient-to-br from-amber-500 to-amber-700'
                  : 'bg-gradient-to-br from-indigo-600 to-blue-600'
              }`}
            >
              {isMaster ? <Crown size={18} /> : <Sliders size={18} />}
            </div>
            <div className="min-w-0">
              <h2 className="m-0 text-base sm:text-lg font-bold text-ink tracking-tight leading-tight">
                Personal Home Studio — Add Anything You Have Access To
              </h2>
              <p className="mt-0.5 mb-0 text-xs text-muted">
                Pin permitted modules, sub-tabs, stages, direct popups, or build your own custom shortcut cards
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close customize modal"
            onClick={onClose}
            className="w-8 h-8 rounded-xl inline-flex items-center justify-center bg-transparent hover:bg-raised border-0 cursor-pointer text-muted hover:text-ink transition-colors shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-4 sm:px-6 py-3 bg-surface border-0 border-b border-solid border-line flex flex-wrap items-center justify-between gap-2.5">
          <div className="crm-saas-pill-track overflow-x-auto max-w-full">
            {tabs.map(t => {
              const isActive = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border border-solid cursor-pointer whitespace-nowrap transition-all duration-150 ${
                    isActive
                      ? 'border-line bg-surface text-accent font-bold shadow-xs'
                      : 'border-transparent bg-transparent text-muted hover:text-ink font-medium'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.5 rounded-full tabular-nums font-bold ${
                      isActive ? 'bg-accent/15 text-accent' : 'bg-surface text-muted'
                    }`}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-solid border-line bg-surface hover:bg-raised text-muted hover:text-ink font-semibold cursor-pointer text-xs transition-colors"
            title="Restore role-based default Home widgets & shortcuts"
          >
            <RotateCcw size={12} />
            <span>Reset Defaults</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-5 sm:p-6 overflow-y-auto flex-1 bg-canvas/40">
          {/* TAB 1: MODULE CARDS */}
          {activeTab === 'cards' && (
            <div className="flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[210px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    type="text"
                    value={cardSearch}
                    onChange={(e) => setCardSearch(e.target.value)}
                    placeholder="Search permitted module cards (e.g. Party, Field Force, SaaS, Audit, Analytics)..."
                    className="crm-saas-input w-full pl-9 pr-3 py-2 text-xs"
                  />
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSelectedWidgets(permittedWidgets.map(w => w.id))}
                    className="bg-transparent border-0 text-accent font-semibold cursor-pointer hover:underline"
                  >
                    Select All ({permittedWidgets.length})
                  </button>
                  <span className="text-line-strong">|</span>
                  <button
                    type="button"
                    onClick={() => setSelectedWidgets([])}
                    className="bg-transparent border-0 text-muted font-semibold cursor-pointer hover:underline"
                  >
                    Clear
                  </button>
                </div>
              </div>

              {/* Category Chips */}
              <div className="flex flex-wrap gap-1.5">
                {cardCategories.map(cat => {
                  const active = cardCategory === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCardCategory(cat)}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold cursor-pointer border border-solid transition-all ${
                        active
                          ? 'bg-accent text-white border-accent shadow-xs'
                          : 'bg-surface text-muted border-line hover:text-ink hover:border-line-strong'
                      }`}
                    >
                      {cat === 'ALL' ? 'All Categories' : cat}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredWidgets.map(widget => {
                  const isSelected = selectedWidgets.includes(widget.id);
                  return (
                    <div
                      key={widget.id}
                      onClick={() => toggleInList(setSelectedWidgets, widget.id)}
                      className={`flex items-start justify-between gap-3 p-3.5 rounded-xl border-solid cursor-pointer transition-all duration-150 ${
                        isSelected ? 'border-[1.5px] shadow-xs' : 'border border-line bg-surface hover:border-line-strong hover:shadow-xs'
                      }`}
                      style={isSelected ? { borderColor: widget.color, backgroundColor: `${widget.color}12` } : undefined}
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                          style={{ backgroundColor: `${widget.color}1a`, color: widget.color }}
                        >
                          {widget.masterAdminOnly ? <Crown size={16} /> : <LayoutDashboard size={16} />}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-xs sm:text-sm text-ink leading-snug">
                              {widget.title}
                            </span>
                            <span
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                              style={{ backgroundColor: `${widget.color}1a`, color: widget.color }}
                            >
                              {widget.category}
                            </span>
                          </div>
                          <p className="mt-1 mb-0 text-[11px] text-muted leading-snug">
                            {widget.description}
                          </p>
                        </div>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-md border-2 border-solid flex items-center justify-center text-white shrink-0 mt-0.5 transition-colors ${
                          isSelected ? '' : 'border-line-strong bg-transparent'
                        }`}
                        style={isSelected ? { borderColor: widget.color, backgroundColor: widget.color } : undefined}
                      >
                        {isSelected && <Check size={12} strokeWidth={3} />}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: INSTANT PAGES & SUB-TABS */}
          {activeTab === 'shortcuts' && (
            <div className="flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="relative flex-1 min-w-[220px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    type="text"
                    value={shortcutSearch}
                    onChange={(e) => setShortcutSearch(e.target.value)}
                    placeholder="Search ANY permitted module, sub-tab or stage (e.g. HOD Approvals, Audit Logs, Live GPS, S05, Campaigns)..."
                    className="crm-saas-input w-full pl-9 pr-3 py-2 text-xs"
                  />
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[
                    { id: 'ALL', label: `All (${permittedShortcuts.length})` },
                    { id: 'PINNED', label: `Pinned (${selectedShortcuts.length})` },
                    { id: 'MODULES', label: 'Main Modules' },
                    { id: 'SUBTABS', label: 'Sub-Tabs & Stages' }
                  ].map(f => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setShortcutFilter(f.id)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-semibold cursor-pointer border border-solid transition-all ${
                        shortcutFilter === f.id
                          ? 'bg-accent text-white border-accent shadow-xs'
                          : 'bg-surface text-muted border-line hover:text-ink hover:border-line-strong'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {groupedShortcuts.length === 0 ? (
                <div className="p-10 text-center text-xs text-muted border border-dashed border-line rounded-2xl bg-surface">
                  No matching permitted pages or sub-tabs found.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {groupedShortcuts.map(([groupName, items]) => (
                    <div key={groupName} className="p-4 rounded-2xl border border-solid border-line bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                      <div className="text-[11px] font-bold text-muted uppercase tracking-wider mb-2.5 flex items-center justify-between">
                        <span>{groupName}</span>
                        <span className="tabular-nums">{items.filter(i => selectedShortcuts.includes(i.id)).length}/{items.length} pinned</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {items.map(item => {
                          const pinned = selectedShortcuts.includes(item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => toggleInList(setSelectedShortcuts, item.id)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border-solid text-xs font-semibold cursor-pointer transition-all ${
                                pinned ? 'border-[1.5px]' : 'border border-line bg-canvas text-ink hover:border-line-strong'
                              }`}
                              style={pinned ? { borderColor: item.color, backgroundColor: `${item.color}18`, color: item.color } : undefined}
                            >
                              {pinned ? <Check size={12} strokeWidth={3} /> : <Plus size={12} />}
                              <span>{item.isModuleRoot ? `${item.label} (Main)` : item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: QUICK ACTIONS */}
          {activeTab === 'actions' && (
            <div className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between text-xs text-muted">
                <span>Choose which direct creation popups appear in your Home top Instant Action bar.</span>
                <button
                  type="button"
                  onClick={() => setSelectedActions(permittedActions.map(a => a.id))}
                  className="bg-transparent border-0 text-accent font-semibold cursor-pointer hover:underline"
                >
                  Select All
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {permittedActions.map(action => {
                  const active = selectedActions.includes(action.id);
                  return (
                    <div
                      key={action.id}
                      onClick={() => toggleInList(setSelectedActions, action.id)}
                      className={`flex items-center justify-between gap-3 p-3.5 rounded-xl border-solid cursor-pointer transition-all duration-150 ${
                        active ? 'border-[1.5px] shadow-xs' : 'border border-line bg-surface hover:border-line-strong'
                      }`}
                      style={active ? { borderColor: action.tint, backgroundColor: action.bg } : undefined}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs sm:text-sm text-ink" style={active ? { color: action.tint } : undefined}>
                            {action.label}
                          </span>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-surface border border-solid border-line text-muted">
                            {action.category}
                          </span>
                        </div>
                        <p className="mt-1 mb-0 text-[11px] text-muted">{action.description}</p>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-md border-2 border-solid flex items-center justify-center text-white shrink-0 ${
                          active ? '' : 'border-line-strong bg-transparent'
                        }`}
                        style={active ? { borderColor: action.tint, backgroundColor: action.tint } : undefined}
                      >
                        {active && <Check size={12} strokeWidth={3} />}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 4: CUSTOM CARD BUILDER */}
          {activeTab === 'custom' && (
            <div className="flex flex-col gap-4">
              {/* Saved Custom Cards List */}
              {draftCustomCards.length > 0 && (
                <div className="flex flex-col gap-2.5">
                  <div className="text-xs font-bold text-muted uppercase tracking-wider">
                    Your Custom Cards ({draftCustomCards.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {draftCustomCards.map(card => (
                      <div
                        key={card.id}
                        className="p-3.5 rounded-xl border border-solid bg-surface flex items-start justify-between gap-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
                        style={{ borderColor: `${card.color || '#4f46e5'}50` }}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: card.color || '#4f46e5' }} />
                            <span className="font-bold text-xs sm:text-sm text-ink truncate">{card.title}</span>
                          </div>
                          {card.description && (
                            <p className="mt-0.5 mb-0 text-[11px] text-muted">{card.description}</p>
                          )}
                          <div className="mt-1.5 text-[10px] font-semibold text-muted tabular-nums">
                            {(card.actionIds?.length || 0)} Popups • {(card.shortcutIds?.length || 0)} Page Links
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditCustomCard(card)}
                            className="p-1.5 rounded-lg border border-solid border-line bg-surface hover:bg-raised text-ink cursor-pointer transition-colors"
                            title="Edit card"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomCard(card.id)}
                            className="p-1.5 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer transition-colors"
                            title="Remove card"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Create / Edit Custom Card Builder */}
              <div className="p-4 sm:p-5 rounded-2xl border border-solid border-line bg-surface flex flex-col gap-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-xs sm:text-sm text-ink flex items-center gap-1.5">
                    <Sparkles size={14} style={{ color: customColor }} />
                    <span>{editingCardId ? 'Edit Custom Card' : 'Create a New Custom Home Card'}</span>
                  </div>
                  {editingCardId && (
                    <button
                      type="button"
                      onClick={resetCustomCardForm}
                      className="text-xs text-muted bg-transparent border-0 cursor-pointer hover:underline"
                    >
                      Cancel Edit
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">Card Title *</label>
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => { setCustomTitle(e.target.value); setCustomFormError(''); }}
                      placeholder="e.g. Morning Sales Routine / Master Daily Check"
                      className="crm-saas-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">Short Note (Optional)</label>
                    <input
                      type="text"
                      value={customDesc}
                      onChange={(e) => setCustomDesc(e.target.value)}
                      placeholder="e.g. Quick daily jumps & popups"
                      className="crm-saas-input w-full px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                {/* Color Swatches */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-semibold text-muted">Accent Color:</span>
                  {CUSTOM_CARD_COLORS.map(col => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setCustomColor(col)}
                      className="w-6 h-6 rounded-full cursor-pointer flex items-center justify-center border-0 transition-transform hover:scale-110"
                      style={{
                        backgroundColor: col,
                        outline: customColor === col ? `2px solid ${col}` : 'none',
                        outlineOffset: '2px'
                      }}
                    >
                      {customColor === col && <Check size={11} color="#fff" strokeWidth={3} />}
                    </button>
                  ))}
                </div>

                {/* Pick Direct Creation Popups */}
                {permittedActions.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold text-muted mb-1.5">
                      Include Direct Creation Popups ({customActionIds.length} selected):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {permittedActions.map(act => {
                        const checked = customActionIds.includes(act.id);
                        return (
                          <button
                            key={act.id}
                            type="button"
                            onClick={() => { toggleInList(setCustomActionIds, act.id); setCustomFormError(''); }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border-solid text-[11px] font-semibold cursor-pointer transition-all ${
                              checked ? 'border-[1.5px]' : 'border border-line bg-canvas text-ink hover:border-line-strong'
                            }`}
                            style={checked ? { borderColor: act.tint, backgroundColor: act.bg, color: act.tint } : undefined}
                          >
                            {checked ? <Check size={11} strokeWidth={3} /> : <Plus size={11} />}
                            <span>{act.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Pick Permitted Pages / Sub-Tabs */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="text-[11px] font-semibold text-muted">
                      Include Permitted Pages / Sub-Tabs / Stages ({customShortcutIds.length} selected):
                    </span>
                  </div>
                  <div className="relative mb-2">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                    <input
                      type="text"
                      value={customItemSearch}
                      onChange={(e) => setCustomItemSearch(e.target.value)}
                      placeholder="Filter permitted pages & sub-tabs..."
                      className="crm-saas-input w-full pl-8 pr-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="max-h-[160px] overflow-y-auto p-2.5 rounded-xl border border-solid border-line bg-canvas flex flex-wrap gap-1.5">
                    {filteredCustomPickerShortcuts.map(sc => {
                      const checked = customShortcutIds.includes(sc.id);
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => { toggleInList(setCustomShortcutIds, sc.id); setCustomFormError(''); }}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border-solid text-[11px] font-semibold cursor-pointer transition-all ${
                            checked ? 'border-[1.5px]' : 'border border-line bg-surface text-ink hover:border-line-strong'
                          }`}
                          style={checked ? { borderColor: customColor, backgroundColor: `${customColor}16`, color: customColor } : undefined}
                        >
                          {checked ? <Check size={10} strokeWidth={3} /> : <Plus size={10} />}
                          <span>{sc.isModuleRoot ? sc.label : `${sc.moduleLabel}: ${sc.label}`}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {customFormError && (
                  <div className="text-xs font-semibold text-red-600">{customFormError}</div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveCustomCardDraft}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border-0 text-white text-xs font-semibold cursor-pointer shadow-sm transition-opacity hover:opacity-95"
                    style={{ backgroundColor: customColor }}
                  >
                    <Plus size={13} />
                    <span>{editingCardId ? 'Update Custom Card' : 'Add Custom Card'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-0 border-t border-solid border-line bg-surface flex items-center justify-between gap-3 flex-wrap">
          <span className="text-xs text-muted tabular-nums">
            {selectedWidgets.length} cards • {selectedActions.length} popups • {selectedShortcuts.length} pinned pages • {draftCustomCards.length} custom cards
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="crm-saas-btn-secondary px-4 py-2 text-xs sm:text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              className="crm-saas-btn-primary px-5 py-2 text-xs sm:text-sm cursor-pointer"
            >
              Save Home Workspace
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
