'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BookUser,
  Bot,
  Building2,
  CalendarCheck,
  Check,
  CheckCircle,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Copy,
  Crown,
  ExternalLink,
  FileText,
  GitMerge,
  Globe,
  Headphones,
  Home,
  IndianRupee,
  LayoutDashboard,
  Lightbulb,
  ListChecks,
  Mail,
  Menu,
  MessageCircle,
  MessageSquare,
  Navigation,
  Phone,
  PhoneCall,
  PieChart,
  Printer,
  Search,
  Send,
  Settings2,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Target,
  TrendingUp,
  Truck,
  UserCheck,
  UserPlus,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import styles from './UserGuide.module.css';

const ICON_MAP = {
  Archive,
  BookOpen,
  BookUser,
  Bot,
  Building2,
  CalendarCheck,
  CheckCircle,
  CheckSquare,
  Clock,
  Crown,
  FileText,
  GitMerge,
  Globe,
  Headphones,
  Home,
  IndianRupee,
  LayoutDashboard,
  Mail,
  MessageCircle,
  MessageSquare,
  Navigation,
  Phone,
  PhoneCall,
  PieChart,
  Send,
  Settings2,
  Shield,
  ShieldCheck,
  Sliders,
  Sparkles,
  Target,
  TrendingUp,
  Truck,
  UserPlus,
  Users,
  WifiOff,
};

const LANG_STORAGE_KEY = 'spc_user_guide_lang';

const UI_TEXT = {
  en: {
    backToCrm: 'Back to CRM',
    brandTitle: 'SPC User Guide',
    brandSub: 'How to use every module',
    print: 'Print',
    searchPlaceholder: 'Search modules, tabs, stages... ( / )',
    allModules: 'All Modules',
    myAssigned: 'My Assigned',
    overviewNav: 'Overview & Quick Start',
    heroKicker: 'Interactive CRM Handbook',
    heroTitle: 'Learn how every module works — step by step',
    heroSubtitle:
      'Pick a daily role workflow below or select any module from the left directory to see who uses it, prerequisites, numbered steps, every tab/stage explained and pro tips.',
    modulesLabel: 'Modules Covered',
    categoriesLabel: 'Categories',
    quickStartTitle: 'Quick-Start Workflows by Role',
    quickStartSub: 'Click any step to jump straight into that module guide.',
    openGuide: 'Read Guide',
    openModule: 'Open Module',
    copyLink: 'Copy Link',
    copied: 'Copied!',
    whoUses: 'Who Uses This Module',
    prerequisites: 'Before You Start (Prerequisites)',
    stepByStep: 'Step-by-Step How to Use',
    tabsTitle: 'Tabs, Views & Stages Reference',
    tipsTitle: 'Pro Tips & Common Mistakes to Avoid',
    relatedTitle: 'Connected / Next Modules',
    prevModule: 'Previous',
    nextModule: 'Next',
    assignedBadge: 'Assigned',
    masterBadge: 'Master Admin Only',
    noResults: 'No modules match your search or filter.',
    resetFilters: 'Reset Filters',
    menuTitle: 'Modules Directory',
    tabsCount: 'tabs/views',
    stepsCount: 'steps',
    viewAll: 'Overview',
  },
  hi: {
    backToCrm: 'CRM par Wapas',
    brandTitle: 'SPC User Guide',
    brandSub: 'Har module kaise use karein',
    print: 'Print',
    searchPlaceholder: 'Module, tab ya stage search karein... ( / )',
    allModules: 'Sabhi Modules',
    myAssigned: 'Mere Assigned',
    overviewNav: 'Overview & Quick Start',
    heroKicker: 'Interactive CRM Handbook',
    heroTitle: 'Har module ka istemal seekhein — seedhe step-by-step',
    heroSubtitle:
      'Neeche apne role ka daily workflow chunein ya left sidebar se koi bhi module kholkar dekhein: kaun use karta hai, prerequisites, numbered steps, saare tabs/stages aur pro tips.',
    modulesLabel: 'Total Modules',
    categoriesLabel: 'Categories',
    quickStartTitle: 'Role-Wise Quick Start Flows',
    quickStartSub: 'Kisi bhi step par click karke seedha us module ki guide kholein.',
    openGuide: 'Guide Padhein',
    openModule: 'Module Kholein',
    copyLink: 'Link Copy',
    copied: 'Copy ho gaya!',
    whoUses: 'Yeh Module Kaun Use Karta Hai',
    prerequisites: 'Shuru Karne Se Pehle (Prerequisites)',
    stepByStep: 'Kaise Use Karein (Step-by-Step)',
    tabsTitle: 'Saare Tabs, Views & Stages Ki Jankari',
    tipsTitle: 'Pro Tips & Common Galtiyan Jinse Bachein',
    relatedTitle: 'Related / Agle Modules',
    prevModule: 'Pichhla',
    nextModule: 'Agla',
    assignedBadge: 'Assigned',
    masterBadge: 'Sirf Master Admin',
    noResults: 'Aapke search ya filter ke hisaab se koi module nahi mila.',
    resetFilters: 'Filter Reset Karein',
    menuTitle: 'Modules Directory',
    tabsCount: 'tabs/views',
    stepsCount: 'steps',
    viewAll: 'Overview',
  },
};

function renderIcon(name, size = 18) {
  const Icon = ICON_MAP[name] || BookOpen;
  return <Icon size={size} />;
}

function moduleMatchesAssigned(mod, assignedSet) {
  if (!assignedSet) return true;
  if (mod.id === 'home') return true;
  if (mod.id === 'softphone') return assignedSet.has('callcenter') || assignedSet.has('softphone');
  if (mod.id === 'report') return assignedSet.has('registration') || assignedSet.has('report');
  return assignedSet.has(mod.id);
}

function moduleMatchesQuery(mod, rawQuery) {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const parts = [
    mod.id,
    mod.title?.en,
    mod.title?.hi,
    mod.tagline?.en,
    mod.tagline?.hi,
    mod.whoUses?.en,
    mod.whoUses?.hi,
    ...(mod.prerequisites?.en || []),
    ...(mod.prerequisites?.hi || []),
    ...(mod.steps || []).flatMap((s) => [s.title?.en, s.title?.hi, s.detail?.en, s.detail?.hi]),
    ...(mod.tabs || []).flatMap((t) => [t.name, t.desc?.en, t.desc?.hi]),
    ...(mod.tips?.en || []),
    ...(mod.tips?.hi || []),
  ];
  return parts.some((p) => String(p || '').toLowerCase().includes(q));
}

export default function UserGuideClient({
  modules = [],
  categories = [],
  quickStartFlows = [],
  userContext = {},
}) {
  const [lang, setLang] = useState('hi');
  const [selectedId, setSelectedId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState('all');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const searchInputRef = useRef(null);

  const t = UI_TEXT[lang] || UI_TEXT.hi;
  const isAdminOrMaster = Boolean(userContext.isMasterAdmin || userContext.isAdmin);

  const assignedSet = useMemo(() => {
    if (isAdminOrMaster || !Array.isArray(userContext.assignedModuleIds)) return null;
    return new Set(userContext.assignedModuleIds);
  }, [isAdminOrMaster, userContext.assignedModuleIds]);

  const moduleMap = useMemo(() => {
    const map = new Map();
    modules.forEach((m) => map.set(m.id, m));
    return map;
  }, [modules]);

  const categoryMap = useMemo(() => {
    const map = new Map();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  // Restore saved language & deep-linked hash safely after mount
  useEffect(() => {
    try {
      const savedLang = window.localStorage.getItem(LANG_STORAGE_KEY);
      if (savedLang === 'en' || savedLang === 'hi') {
        setLang(savedLang);
      }
    } catch (_e) {}

    const syncFromHash = () => {
      const hash = window.location.hash || '';
      const match = hash.match(/^#module=([a-z0-9_]+)$/i);
      if (match && moduleMap.has(match[1])) {
        setSelectedId(match[1]);
      } else if (!hash) {
        setSelectedId(null);
      }
    };

    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, [moduleMap]);

  // "/" keyboard shortcut to focus search
  useEffect(() => {
    const onKeyDown = (e) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleLangChange = (nextLang) => {
    setLang(nextLang);
    try {
      window.localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch (_e) {}
  };

  const selectModule = (id) => {
    setSelectedId(id);
    setDrawerOpen(false);
    if (typeof window !== 'undefined') {
      const nextUrl = id ? `#module=${encodeURIComponent(id)}` : window.location.pathname;
      window.history.replaceState(null, '', nextUrl);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleCopyLink = (id) => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}${window.location.pathname}#module=${encodeURIComponent(id)}`;
    navigator.clipboard?.writeText(url).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    }).catch(() => {});
  };

  const filteredModules = useMemo(() => {
    return modules.filter((mod) => {
      if (scopeFilter === 'assigned' && !moduleMatchesAssigned(mod, assignedSet)) {
        return false;
      }
      return moduleMatchesQuery(mod, searchQuery);
    });
  }, [modules, scopeFilter, assignedSet, searchQuery]);

  const groupedCategories = useMemo(() => {
    return categories
      .map((cat) => ({
        ...cat,
        items: filteredModules.filter((m) => m.categoryId === cat.id),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [categories, filteredModules]);

  const selectedModule = selectedId ? moduleMap.get(selectedId) || null : null;
  const selectedCategory = selectedModule ? categoryMap.get(selectedModule.categoryId) : null;

  const { prevModule, nextModule } = useMemo(() => {
    if (!selectedModule) return { prevModule: null, nextModule: null };
    const idx = modules.findIndex((m) => m.id === selectedModule.id);
    return {
      prevModule: idx > 0 ? modules[idx - 1] : null,
      nextModule: idx >= 0 && idx < modules.length - 1 ? modules[idx + 1] : null,
    };
  }, [modules, selectedModule]);

  const roleLabel = userContext.isMasterAdmin
    ? 'Master Admin'
    : userContext.userRole || 'User';

  return (
    <div className={styles.shell}>
      {/* Sticky Header */}
      <header className={styles.topBar}>
        <div className={styles.topLeft}>
          <button
            type="button"
            className={styles.mobileMenuBtn}
            onClick={() => setDrawerOpen(true)}
            aria-label={t.menuTitle}
          >
            <Menu size={18} />
          </button>

          <Link href="/home" className={styles.backLink}>
            <ArrowLeft size={15} />
            <span className={styles.backLinkText}>{t.backToCrm}</span>
          </Link>

          <button
            type="button"
            className={styles.brandBtn}
            onClick={() => selectModule(null)}
          >
            <span className={styles.brandIcon}>
              <BookOpen size={18} />
            </span>
            <span className={styles.brandText}>
              <span className={styles.brandTitle}>{t.brandTitle}</span>
              <span className={styles.brandSub}>{t.brandSub}</span>
            </span>
          </button>
        </div>

        <div className={styles.topRight}>
          <span
            className={`${styles.roleChip} ${userContext.isMasterAdmin ? styles.roleChipMaster : ''}`}
            title={userContext.userCompany || ''}
          >
            {userContext.isMasterAdmin ? <Crown size={13} /> : <UserCheck size={13} />}
            {roleLabel}
          </span>

          <div className={styles.langToggle} role="group" aria-label="Language switch">
            <button
              type="button"
              className={`${styles.langBtn} ${lang === 'hi' ? styles.langBtnActive : ''}`}
              onClick={() => handleLangChange('hi')}
            >
              Hinglish
            </button>
            <button
              type="button"
              className={`${styles.langBtn} ${lang === 'en' ? styles.langBtnActive : ''}`}
              onClick={() => handleLangChange('en')}
            >
              English
            </button>
          </div>

          <button
            type="button"
            className={styles.iconActionBtn}
            onClick={() => window.print()}
            title={t.print}
          >
            <Printer size={15} />
            <span className={styles.printLabel}>{t.print}</span>
          </button>
        </div>
      </header>

      {/* Main Split */}
      <div className={styles.body}>
        <div
          className={`${styles.drawerBackdrop} ${drawerOpen ? styles.drawerBackdropOpen : ''}`}
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />

        {/* Sidebar TOC */}
        <aside className={`${styles.sidebar} ${drawerOpen ? styles.sidebarOpen : ''}`}>
          <div className={styles.sidebarCloseMobile}>
            <span>{t.menuTitle}</span>
            <button
              type="button"
              className={styles.drawerCloseBtn}
              onClick={() => setDrawerOpen(false)}
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>

          <div className={styles.sidebarTop}>
            <div className={styles.searchWrap}>
              <Search size={14} className={styles.searchIcon} />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPlaceholder}
                className={styles.searchInput}
                aria-label={t.searchPlaceholder}
              />
              {searchQuery && (
                <button
                  type="button"
                  className={styles.clearSearchBtn}
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                >
                  <X size={12} />
                </button>
              )}
            </div>

            {assignedSet && (
              <div className={styles.filterRow}>
                <button
                  type="button"
                  className={`${styles.filterPill} ${scopeFilter === 'all' ? styles.filterPillActive : ''}`}
                  onClick={() => setScopeFilter('all')}
                >
                  {t.allModules}
                </button>
                <button
                  type="button"
                  className={`${styles.filterPill} ${scopeFilter === 'assigned' ? styles.filterPillActive : ''}`}
                  onClick={() => setScopeFilter('assigned')}
                >
                  {t.myAssigned}
                </button>
              </div>
            )}
          </div>

          <nav className={styles.sidebarScroll} aria-label="Module guide navigation">
            <button
              type="button"
              className={`${styles.tocHomeBtn} ${!selectedModule ? styles.tocItemActive : ''}`}
              onClick={() => selectModule(null)}
            >
              <Compass size={16} />
              <span>{t.overviewNav}</span>
            </button>

            {groupedCategories.length === 0 ? (
              <div style={{ padding: '18px 12px', fontSize: '0.8rem', color: 'var(--text-secondary, #64748b)' }}>
                {t.noResults}
              </div>
            ) : (
              groupedCategories.map((cat) => (
                <div key={cat.id} className={styles.tocGroup}>
                  <div className={styles.tocGroupHeader}>
                    <span>{cat.title[lang]}</span>
                    <span className={styles.tocGroupCount}>{cat.items.length}</span>
                  </div>
                  {cat.items.map((mod) => {
                    const active = selectedModule?.id === mod.id;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        className={`${styles.tocItem} ${active ? styles.tocItemActive : ''}`}
                        onClick={() => selectModule(mod.id)}
                      >
                        {renderIcon(mod.iconName, 14)}
                        <span className={styles.tocItemLabel}>{mod.title[lang]}</span>
                        {mod.masterAdminOnly && <span className={styles.masterDot} title={t.masterBadge} />}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </nav>
        </aside>

        {/* Main Content */}
        <main className={styles.main}>
          {!selectedModule ? (
            <>
              {/* Overview Hero */}
              <section className={styles.hero}>
                <div className={styles.heroKicker}>
                  <Sparkles size={13} />
                  {t.heroKicker}
                  {userContext.userCompany ? ` · ${userContext.userCompany}` : ''}
                </div>
                <h1 className={styles.heroTitle}>{t.heroTitle}</h1>
                <p className={styles.heroSubtitle}>{t.heroSubtitle}</p>
                <div className={styles.heroStats}>
                  <span className={styles.statPill}>
                    <BookOpen size={14} /> {modules.length} {t.modulesLabel}
                  </span>
                  <span className={styles.statPill}>
                    <LayoutDashboard size={14} /> {categories.length} {t.categoriesLabel}
                  </span>
                  <span className={styles.statPill}>
                    <ListChecks size={14} /> {quickStartFlows.length} Role Workflows
                  </span>
                  <span className={styles.statPill}>
                    <Globe size={14} /> English + Hinglish
                  </span>
                </div>
              </section>

              {/* Quick Start Flows (only shown when no search query active) */}
              {!searchQuery.trim() && quickStartFlows.length > 0 && (
                <section className={styles.sectionBlock}>
                  <div className={styles.sectionHeader}>
                    <div>
                      <h2 className={styles.sectionTitle}>
                        <Compass size={19} /> {t.quickStartTitle}
                      </h2>
                      <p className={styles.sectionSub}>{t.quickStartSub}</p>
                    </div>
                  </div>

                  <div className={styles.flowGrid}>
                    {quickStartFlows.map((flow) => (
                      <div
                        key={flow.id}
                        className={`${styles.flowCard} ${flow.masterAdminOnly ? styles.flowCardMaster : ''}`}
                      >
                        <div className={styles.flowHead}>
                          <span className={styles.flowIcon}>{renderIcon(flow.iconName, 17)}</span>
                          <div>
                            <h3 className={styles.flowTitle}>{flow.title[lang]}</h3>
                            <p className={styles.flowSub}>{flow.subtitle[lang]}</p>
                          </div>
                        </div>

                        <div className={styles.flowSteps}>
                          {flow.steps.map((step, i) => {
                            const exists = moduleMap.has(step.moduleId);
                            if (!exists) return null;
                            return (
                              <button
                                key={`${flow.id}-${step.moduleId}-${i}`}
                                type="button"
                                className={styles.flowStepBtn}
                                onClick={() => selectModule(step.moduleId)}
                              >
                                <span className={styles.flowStepNum}>{i + 1}</span>
                                <span className={styles.flowStepText}>
                                  <span className={styles.flowStepLabel}>{step.label[lang]}</span>
                                  <span className={styles.flowStepNote}>{step.note[lang]}</span>
                                </span>
                                <ChevronRight size={14} />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Category Directory Grids */}
              {groupedCategories.length === 0 ? (
                <div className={styles.emptyState}>
                  <Search size={28} style={{ opacity: 0.45, marginBottom: 8 }} />
                  <div>{t.noResults}</div>
                  <button
                    type="button"
                    className={styles.emptyResetBtn}
                    onClick={() => {
                      setSearchQuery('');
                      setScopeFilter('all');
                    }}
                  >
                    {t.resetFilters}
                  </button>
                </div>
              ) : (
                groupedCategories.map((cat) => (
                  <section key={cat.id} className={styles.sectionBlock}>
                    <div className={styles.sectionHeader}>
                      <div>
                        <h2 className={styles.sectionTitle}>
                          {renderIcon(cat.iconName, 19)} {cat.title[lang]}
                        </h2>
                        <p className={styles.sectionSub}>{cat.description[lang]}</p>
                      </div>
                    </div>

                    <div className={styles.moduleGrid}>
                      {cat.items.map((mod) => {
                        const isAssigned = Boolean(assignedSet && moduleMatchesAssigned(mod, assignedSet));
                        return (
                          <button
                            key={mod.id}
                            type="button"
                            className={styles.moduleCard}
                            onClick={() => selectModule(mod.id)}
                          >
                            <div className={styles.moduleCardTop}>
                              <span className={styles.moduleIcon}>{renderIcon(mod.iconName, 18)}</span>
                              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                                {mod.masterAdminOnly ? (
                                  <span className={`${styles.badge} ${styles.badgeMaster}`}>
                                    <Crown size={11} /> {t.masterBadge}
                                  </span>
                                ) : isAssigned ? (
                                  <span className={`${styles.badge} ${styles.badgeAssigned}`}>
                                    {t.assignedBadge}
                                  </span>
                                ) : null}
                                <span className={styles.badge}>{mod.badge[lang]}</span>
                              </div>
                            </div>

                            <h3 className={styles.moduleCardTitle}>{mod.title[lang]}</h3>
                            <p className={styles.moduleCardDesc}>{mod.tagline[lang]}</p>

                            <div className={styles.moduleCardFooter}>
                              <span>
                                {(mod.steps || []).length} {t.stepsCount} · {(mod.tabs || []).length} {t.tabsCount}
                              </span>
                              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                                {t.openGuide} <ArrowRight size={13} />
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
            </>
          ) : (
            /* Single Module Detail View */
            <article className={styles.detailWrap}>
              <div className={styles.detailTopBar}>
                <div className={styles.breadcrumb}>
                  <button
                    type="button"
                    className={styles.breadcrumbBtn}
                    onClick={() => selectModule(null)}
                  >
                    {t.viewAll}
                  </button>
                  <ChevronRight size={13} />
                  <span>{selectedCategory?.title[lang]}</span>
                  <ChevronRight size={13} />
                  <strong style={{ color: 'var(--text-primary, #0f172a)' }}>
                    {selectedModule.title[lang]}
                  </strong>
                </div>

                <div className={styles.detailActions}>
                  <button
                    type="button"
                    className={styles.iconActionBtn}
                    onClick={() => handleCopyLink(selectedModule.id)}
                  >
                    {copiedId === selectedModule.id ? <Check size={14} /> : <Copy size={14} />}
                    {copiedId === selectedModule.id ? t.copied : t.copyLink}
                  </button>
                  <a href={selectedModule.path} className={styles.openModuleBtn}>
                    {t.openModule} <ExternalLink size={14} />
                  </a>
                </div>
              </div>

              <section className={styles.detailHero}>
                <div className={styles.detailHeroHead}>
                  <span className={styles.detailIconLg}>
                    {renderIcon(selectedModule.iconName, 26)}
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className={styles.detailBadges}>
                      <span className={styles.badge}>{selectedModule.badge[lang]}</span>
                      {selectedModule.masterAdminOnly && (
                        <span className={`${styles.badge} ${styles.badgeMaster}`}>
                          <Crown size={11} /> {t.masterBadge}
                        </span>
                      )}
                      {assignedSet && moduleMatchesAssigned(selectedModule, assignedSet) && (
                        <span className={`${styles.badge} ${styles.badgeAssigned}`}>
                          {t.assignedBadge}
                        </span>
                      )}
                    </div>
                    <h1 className={styles.detailTitle}>{selectedModule.title[lang]}</h1>
                    <p className={styles.detailTagline}>{selectedModule.tagline[lang]}</p>
                  </div>
                </div>

                <div className={styles.metaGrid}>
                  <div className={styles.metaBox}>
                    <div className={styles.metaLabel}>
                      <Users size={13} /> {t.whoUses}
                    </div>
                    <p className={styles.metaText}>{selectedModule.whoUses[lang]}</p>
                  </div>
                  <div className={styles.metaBox}>
                    <div className={styles.metaLabel}>
                      <CheckCircle size={13} /> {t.prerequisites}
                    </div>
                    <ul className={styles.metaList}>
                      {(selectedModule.prerequisites?.[lang] || []).map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </section>

              {/* Step-by-Step */}
              <section className={styles.cardPanel}>
                <h2 className={styles.panelTitle}>
                  <ListChecks size={19} /> {t.stepByStep}
                </h2>
                <div className={styles.stepsList}>
                  {(selectedModule.steps || []).map((step, idx) => (
                    <div key={idx} className={styles.stepItem}>
                      <span className={styles.stepNumber}>{idx + 1}</span>
                      <div>
                        <h3 className={styles.stepTitle}>{step.title[lang]}</h3>
                        <p className={styles.stepDetail}>{step.detail[lang]}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Tabs / Stages */}
              {selectedModule.tabs?.length > 0 && (
                <section className={styles.cardPanel}>
                  <h2 className={styles.panelTitle}>
                    <LayoutDashboard size={19} /> {t.tabsTitle}
                  </h2>
                  <div className={styles.tabsGrid}>
                    {selectedModule.tabs.map((tab) => (
                      <div key={tab.id} className={styles.tabTile}>
                        <div className={styles.tabTileName}>{tab.name}</div>
                        <div className={styles.tabTileDesc}>{tab.desc[lang]}</div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Pro Tips */}
              {selectedModule.tips?.[lang]?.length > 0 && (
                <section className={styles.tipsBox}>
                  <h2 className={styles.tipsTitle}>
                    <Lightbulb size={18} /> {t.tipsTitle}
                  </h2>
                  <ul className={styles.tipsList}>
                    {selectedModule.tips[lang].map((tip, idx) => (
                      <li key={idx}>{tip}</li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Related Modules */}
              {selectedModule.relatedIds?.some((id) => moduleMap.has(id)) && (
                <section className={styles.cardPanel}>
                  <h2 className={styles.panelTitle}>
                    <GitMerge size={18} /> {t.relatedTitle}
                  </h2>
                  <div className={styles.relatedRow}>
                    {selectedModule.relatedIds
                      .filter((id) => moduleMap.has(id))
                      .map((relId) => {
                        const rel = moduleMap.get(relId);
                        return (
                          <button
                            key={relId}
                            type="button"
                            className={styles.relatedChip}
                            onClick={() => selectModule(relId)}
                          >
                            {renderIcon(rel.iconName, 14)}
                            <span>{rel.title[lang]}</span>
                            <ArrowRight size={13} />
                          </button>
                        );
                      })}
                  </div>
                </section>
              )}

              {/* Previous / Next Navigation */}
              <div className={styles.pager}>
                {prevModule ? (
                  <button
                    type="button"
                    className={styles.pagerBtn}
                    onClick={() => selectModule(prevModule.id)}
                  >
                    <span className={styles.pagerHint} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <ChevronLeft size={13} /> {t.prevModule}
                    </span>
                    <span className={styles.pagerTitle}>{prevModule.title[lang]}</span>
                  </button>
                ) : (
                  <div />
                )}

                {nextModule ? (
                  <button
                    type="button"
                    className={`${styles.pagerBtn} ${styles.pagerBtnRight}`}
                    onClick={() => selectModule(nextModule.id)}
                  >
                    <span className={styles.pagerHint} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {t.nextModule} <ChevronRight size={13} />
                    </span>
                    <span className={styles.pagerTitle}>{nextModule.title[lang]}</span>
                  </button>
                ) : (
                  <div />
                )}
              </div>
            </article>
          )}
        </main>
      </div>
    </div>
  );
}
