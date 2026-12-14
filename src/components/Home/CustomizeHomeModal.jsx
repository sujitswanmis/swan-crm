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
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-2 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Customize My Home Dashboard"
        className="w-full max-w-[920px] max-h-[92vh] flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink shadow-2xl"
      >
        {/* Header */}
        <div
          className="px-4 sm:px-6 py-3.5 border-b border-line flex items-center justify-between gap-2"
          style={{ background: 'linear-gradient(135deg, rgba(37, 99, 235, 0.09) 0%, rgba(99, 102, 241, 0.06) 100%)' }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs"
              style={{ background: isMaster ? 'linear-gradient(135deg, #d97706 0%, #b45309 100%)' : 'linear-gradient(135deg, #2563eb 0%, #4f46e5 100%)' }}
            >
              {isMaster ? <Crown size={18} /> : <Sliders size={18} />}
            </div>
            <div className="min-w-0">
              <h2 className="m-0 text-base sm:text-lg font-bold text-ink leading-tight">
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
            className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1.5 rounded-lg shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-3 sm:px-5 pt-2.5 bg-surface-subtle border-b border-line flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-2 sm:pb-0">
            {tabs.map(t => {
              const isActive = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold rounded-t-lg border-0 cursor-pointer whitespace-nowrap transition-all"
                  style={{
                    backgroundColor: isActive ? 'var(--bg-surface, #ffffff)' : 'transparent',
                    color: isActive ? 'var(--accent-color, #4f46e5)' : 'var(--text-secondary, #64748b)',
                    borderBottom: isActive ? '2.5px solid var(--accent-color, #4f46e5)' : '2.5px solid transparent'
                  }}
                >
                  {t.icon}
                  <span>{t.label}</span>
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded-full tabular-nums"
                    style={{
                      backgroundColor: isActive ? 'color-mix(in srgb, var(--accent-color, #4f46e5) 14%, transparent)' : 'var(--bg-primary, #f1f5f9)',
                      color: isActive ? 'var(--accent-color, #4f46e5)' : 'var(--text-secondary, #64748b)'
                    }}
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
            className="bg-transparent border-0 text-muted hover:text-ink font-semibold cursor-pointer text-xs flex items-center gap-1 pb-2"
            title="Restore role-based default Home widgets & shortcuts"
          >
            <RotateCcw size={12} />
            <span>Reset Defaults</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-4 sm:p-5 overflow-y-auto flex-1">
          {/* TAB 1: MODULE CARDS */}
          {activeTab === 'cards' && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    type="text"
                    value={cardSearch}
                    onChange={(e) => setCardSearch(e.target.value)}
                    placeholder="Search permitted module cards (e.g. Party, Field Force, SaaS, Audit, Analytics)..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-line bg-canvas text-ink text-xs outline-none"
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
                      className="px-2.5 py-1 rounded-full text-[11px] font-semibold cursor-pointer border transition-all"
                      style={{
                        backgroundColor: active ? 'var(--accent-color, #4f46e5)' : 'var(--bg-primary, #f8fafc)',
                        color: active ? '#ffffff' : 'var(--text-secondary, #475569)',
                        borderColor: active ? 'var(--accent-color, #4f46e5)' : 'var(--border-light, #e2e8f0)'
                      }}
                    >
                      {cat === 'ALL' ? 'All Categories' : cat}
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {filteredWidgets.map(widget => {
                  const isSelected = selectedWidgets.includes(widget.id);
                  return (
                    <div
                      key={widget.id}
                      onClick={() => toggleInList(setSelectedWidgets, widget.id)}
                      className="flex items-start justify-between gap-2.5 p-3 rounded-xl cursor-pointer transition-all"
                      style={{
                        border: isSelected ? `1.5px solid ${widget.color}` : '1px solid var(--border-light)',
                        backgroundColor: isSelected ? `${widget.color}12` : 'var(--bg-primary)'
                      }}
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
                              className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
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
                        className="w-5 h-5 rounded-md flex items-center justify-center text-white shrink-0 mt-0.5"
                        style={{
                          border: isSelected ? `2px solid ${widget.color}` : '2px solid var(--border-strong, #cbd5e1)',
                          backgroundColor: isSelected ? widget.color : 'transparent'
                        }}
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
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    type="text"
                    value={shortcutSearch}
                    onChange={(e) => setShortcutSearch(e.target.value)}
                    placeholder="Search ANY permitted module, sub-tab or stage (e.g. HOD Approvals, Audit Logs, Live GPS, S05, Campaigns)..."
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-line bg-canvas text-ink text-xs outline-none"
                  />
                </div>
                <div className="flex items-center gap-1">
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
                      className="px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer border"
                      style={{
                        backgroundColor: shortcutFilter === f.id ? 'var(--accent-color, #4f46e5)' : 'var(--bg-primary, #f8fafc)',
                        color: shortcutFilter === f.id ? '#ffffff' : 'var(--text-secondary, #475569)',
                        borderColor: shortcutFilter === f.id ? 'var(--accent-color, #4f46e5)' : 'var(--border-light, #e2e8f0)'
                      }}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              {groupedShortcuts.length === 0 ? (
                <div className="p-8 text-center text-xs text-muted border border-dashed border-line rounded-xl">
                  No matching permitted pages or sub-tabs found.
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {groupedShortcuts.map(([groupName, items]) => (
                    <div key={groupName} className="p-3 rounded-xl border border-line bg-canvas">
                      <div className="text-[11px] font-bold text-muted uppercase tracking-wide mb-2 flex items-center justify-between">
                        <span>{groupName}</span>
                        <span>{items.filter(i => selectedShortcuts.includes(i.id)).length}/{items.length} pinned</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {items.map(item => {
                          const pinned = selectedShortcuts.includes(item.id);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => toggleInList(setSelectedShortcuts, item.id)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-all"
                              style={{
                                border: pinned ? `1.5px solid ${item.color}` : '1px solid var(--border-light, #cbd5e1)',
                                backgroundColor: pinned ? `${item.color}18` : 'var(--bg-surface, #ffffff)',
                                color: pinned ? item.color : 'var(--text-primary, #1e293b)'
                              }}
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
            <div className="flex flex-col gap-3">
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {permittedActions.map(action => {
                  const active = selectedActions.includes(action.id);
                  return (
                    <div
                      key={action.id}
                      onClick={() => toggleInList(setSelectedActions, action.id)}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl cursor-pointer transition-all"
                      style={{
                        border: active ? `1.5px solid ${action.tint}` : '1px solid var(--border-light)',
                        backgroundColor: active ? action.bg : 'var(--bg-primary)'
                      }}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs sm:text-sm" style={{ color: active ? action.tint : 'var(--text-primary)' }}>
                            {action.label}
                          </span>
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-surface border border-line text-muted">
                            {action.category}
                          </span>
                        </div>
                        <p className="mt-0.5 mb-0 text-[11px] text-muted">{action.description}</p>
                      </div>
                      <div
                        className="w-5 h-5 rounded-md flex items-center justify-center text-white shrink-0"
                        style={{
                          border: active ? `2px solid ${action.tint}` : '2px solid var(--border-strong, #cbd5e1)',
                          backgroundColor: active ? action.tint : 'transparent'
                        }}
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
                <div className="flex flex-col gap-2">
                  <div className="text-xs font-bold text-muted uppercase tracking-wide">
                    Your Custom Cards ({draftCustomCards.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {draftCustomCards.map(card => (
                      <div
                        key={card.id}
                        className="p-3 rounded-xl border bg-canvas flex items-start justify-between gap-2"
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
                          <div className="mt-1.5 text-[10px] font-semibold text-muted">
                            {(card.actionIds?.length || 0)} Popups • {(card.shortcutIds?.length || 0)} Page Links
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleEditCustomCard(card)}
                            className="p-1.5 rounded-lg border border-line bg-surface text-ink cursor-pointer"
                            title="Edit card"
                          >
                            <Edit3 size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteCustomCard(card.id)}
                            className="p-1.5 rounded-lg border border-line bg-surface text-red-600 cursor-pointer"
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
              <div className="p-3.5 rounded-xl border border-line bg-canvas flex flex-col gap-3">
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">Card Title *</label>
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => { setCustomTitle(e.target.value); setCustomFormError(''); }}
                      placeholder="e.g. Morning Sales Routine / Master Daily Check"
                      className="w-full px-3 py-1.5 rounded-lg border border-line bg-surface text-ink text-xs outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-muted mb-1">Short Note (Optional)</label>
                    <input
                      type="text"
                      value={customDesc}
                      onChange={(e) => setCustomDesc(e.target.value)}
                      placeholder="e.g. Quick daily jumps & popups"
                      className="w-full px-3 py-1.5 rounded-lg border border-line bg-surface text-ink text-xs outline-none"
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
                      className="w-5 h-5 rounded-full cursor-pointer flex items-center justify-center border-0"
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
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                            style={{
                              border: checked ? `1.5px solid ${act.tint}` : '1px solid var(--border-light)',
                              backgroundColor: checked ? act.bg : 'var(--bg-surface)',
                              color: checked ? act.tint : 'var(--text-primary)'
                            }}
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
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
                    <input
                      type="text"
                      value={customItemSearch}
                      onChange={(e) => setCustomItemSearch(e.target.value)}
                      placeholder="Filter permitted pages & sub-tabs..."
                      className="w-full pl-8 pr-3 py-1 rounded-lg border border-line bg-surface text-ink text-xs outline-none"
                    />
                  </div>
                  <div className="max-h-[150px] overflow-y-auto p-2 rounded-lg border border-line bg-surface flex flex-wrap gap-1.5">
                    {filteredCustomPickerShortcuts.map(sc => {
                      const checked = customShortcutIds.includes(sc.id);
                      return (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => { toggleInList(setCustomShortcutIds, sc.id); setCustomFormError(''); }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold cursor-pointer"
                          style={{
                            border: checked ? `1.5px solid ${customColor}` : '1px solid var(--border-light)',
                            backgroundColor: checked ? `${customColor}16` : 'var(--bg-primary)',
                            color: checked ? customColor : 'var(--text-primary)'
                          }}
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
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border-0 text-white text-xs font-bold cursor-pointer shadow-xs"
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
        <div className="px-4 sm:px-6 py-3 border-t border-line bg-canvas flex items-center justify-between gap-2.5 flex-wrap">
          <span className="text-[11px] text-muted">
            {selectedWidgets.length} cards • {selectedActions.length} popups • {selectedShortcuts.length} pinned pages • {draftCustomCards.length} custom cards
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg border border-line bg-surface text-ink font-semibold text-xs sm:text-sm cursor-pointer hover:border-line-strong"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveAll}
              className="px-5 py-1.5 rounded-lg border-0 bg-accent hover:bg-accent-hover text-white font-bold text-xs sm:text-sm cursor-pointer shadow-sm transition-colors"
            >
              Save Home Workspace
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
