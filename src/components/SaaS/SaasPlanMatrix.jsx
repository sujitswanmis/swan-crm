'use client';

import React, { useMemo, useState } from 'react';
import { PLAN_CYCLES, PLAN_FEATURES } from '@/config/saasPlanCatalog';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadExcelRows } from '@/utils/excelTemplateBuilder';
import s from './SaasPlanMatrix.module.css';

const PREFERRED_FEATURED_IDS = ['starter', 'pro_plus', 'growth_plus', 'ultra_plus', 'infinite'];

const MATRIX_CATEGORIES = [
  { id: 'overview', icon: '💰', label: 'Plan Overview', kind: 'overview' },
  {
    id: 'core',
    icon: '🏠',
    label: 'Core & Workspace',
    baseRows: [
      { key: 'BASE_CORE', label: 'Home, Team, Basic Settings' },
      { key: 'BASE_LOC', label: 'Location Master (View+Req; Edit: Master)' },
    ],
  },
  {
    id: 'users',
    icon: '🔐',
    label: 'User Management & Security',
    baseRows: [{ key: 'BASE_USER_MANAGE', label: 'User Manage (Add/Edit/Approve)' }],
    codes: ['ROLES', 'HIERARCHY', 'AUDIT'],
  },
  {
    id: 'views',
    icon: '📊',
    label: 'Pipeline Views & Dashboards',
    codes: ['STAGES', 'DASHBOARDS', 'BASIC', 'FULL'],
  },
  {
    id: 'productivity',
    icon: '✅',
    label: 'Productivity & Tasks',
    codes: ['SMART_CHECKLIST', 'TASK_DELEGATION', 'TASK_PLANNER'],
  },
  {
    id: 'hr',
    icon: '👥',
    label: 'HR & Field Operations',
    codes: ['ATTENDANCE', 'GEO', 'FIELD_FORCE', 'RECRUITER', 'PAYROLL_SALARY'],
  },
  {
    id: 'sales',
    icon: '📈',
    label: 'Sales & CRM',
    codes: ['LEADS_ONLY', 'PARTY_MASTER', 'DAILY_ORDER_FOLLOWUP', 'MONTHLY_PARTY_FEEDBACK', 'COMPLAINT_MANAGEMENT', 'END_CUSTOMER_MASTER'],
  },
  {
    id: 'comms',
    icon: '📞',
    label: 'Communication Center',
    codes: ['CALLING_STANDALONE', 'LEADS_WITH_CALLING', 'WHATSAPP_OFFICIAL'],
  },
  {
    id: 'compliance',
    icon: '🏢',
    label: 'Compliance & Finance',
    codes: ['COMPLIANCE_ASSETS', 'FINANCE_GST'],
  },
  {
    id: 'ai',
    icon: '🤖',
    label: 'AI Suite',
    codes: ['AI_SUITE', 'AI_VOICE_CALL_CENTER'],
  },
];

const FEATURE_LABELS = {
  AUDIT: 'User Audit System (Active Sessions + Audit Logs)',
};

const formatPaise = paise => {
  const num = Number(paise || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Math.abs(num) % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num / 100);
};

const formatBranches = (branches, short = false) => {
  if (branches === null || branches === undefined) return short ? 'Unlimited' : 'Unlimited branches';
  return `${branches} ${branches === 1 ? 'branch' : 'branches'}`;
};

const getAttendanceMode = plan => {
  if (plan?.access?.FIELD_FORCE === 'included') return 'Live';
  if (plan?.access?.GEO === 'included') return 'Geo';
  if (plan?.access?.ATTENDANCE === 'included') return 'Normal';
  return 'Optional';
};

const computeCyclePaise = (rateRupees, cycle, users = 1) => {
  const safeUsers = Math.max(1, Math.floor(Number(users) || 1));
  const grossPerUserPaise = Math.round(Number(rateRupees || 0) * 100) * cycle.months;
  const discountPerUserPaise = Number((BigInt(grossPerUserPaise) * BigInt(Math.round(cycle.discount || 0)) + 50n) / 100n);
  const fullCyclePerUserPaise = grossPerUserPaise - discountPerUserPaise;
  const effectiveMonthlyPerUserPaise = Math.round(fullCyclePerUserPaise / cycle.months);
  const grossTotalPaise = Math.round(Number(rateRupees || 0) * 100) * cycle.months * safeUsers;
  const discountTotalPaise = Number((BigInt(grossTotalPaise) * BigInt(Math.round(cycle.discount || 0)) + 50n) / 100n);
  return {
    baseMonthlyPaise: Math.round(Number(rateRupees || 0) * 100),
    effectiveMonthlyPerUserPaise,
    fullCyclePerUserPaise,
    discountTotalPaise,
    fullCycleTotalPaise: grossTotalPaise - discountTotalPaise,
  };
};

const computeStandaloneValuePaise = (plan, rates) => {
  let total = 0;
  const hasCombo = plan?.access?.LEADS_WITH_CALLING === 'included';
  for (const f of PLAN_FEATURES) {
    if (plan?.access?.[f.code] !== 'included') continue;
    if (hasCombo && (f.code === 'LEADS_ONLY' || f.code === 'CALLING_STANDALONE')) continue;
    total += Number(rates?.[f.code] ?? f.rate ?? 0) * 100;
  }
  return total;
};

const pickFeaturedPlans = plans => {
  if (!Array.isArray(plans) || plans.length === 0) return [];
  const preferred = PREFERRED_FEATURED_IDS
    .map(id => plans.find(p => p.id === id))
    .filter(Boolean);
  if (preferred.length === 5) return preferred;
  if (plans.length <= 5) return plans;
  const picked = [];
  const step = (plans.length - 1) / 4;
  for (let i = 0; i < 5; i += 1) {
    const candidate = plans[Math.round(i * step)];
    if (candidate && !picked.some(p => p.id === candidate.id)) picked.push(candidate);
  }
  return picked;
};

const pickDefaultHighlight = plans => {
  const badged = plans.find(p => p.badge === 'Most popular' || p.badge === 'Recommended');
  if (badged) return badged.id;
  if (plans.some(p => p.id === 'growth_plus')) return 'growth_plus';
  if (plans.some(p => p.id === 'growth')) return 'growth';
  return plans[Math.floor(plans.length / 2)]?.id || '';
};

const AttendanceBadge = ({ mode }) => {
  const cls = mode === 'Live' ? s.pillLive : mode === 'Geo' ? s.pillGeo : s.pillNormal;
  return <span className={cls}>{mode}</span>;
};

const ModeCell = ({ mode, code, plan }) => {
  if (mode === 'included') {
    if (code === 'LEADS_WITH_CALLING' || (plan?.access?.LEADS_WITH_CALLING === 'included' && code === 'LEADS_ONLY')) {
      return <span className={s.tickCircle} title="Included" aria-label="Included">✓</span>;
    }
    return <span className={s.tickCircle} title="Included" aria-label="Included">✓</span>;
  }
  if (mode === 'addon') return <span className={s.pillAddon}>Add-on</span>;
  if (mode === 'read_only') return <span className={s.pillNeutral}>Read-only</span>;
  if (mode === 'limited') return <span className={s.pillCombo}>Limited</span>;
  return <span className={s.dash} aria-label="Unavailable">—</span>;
};

export default function SaasPlanMatrix({
  catalog,
  defaultView = 'featured',
  months: controlledMonths,
  onMonthsChange,
  users = 1,
  onSelectPlan,
  onBuildCustom,
  onConfigureHybrid,
  onExportCsv,
  renderCardFooter,
  renderMatrixCta,
  renderCycleExtra,
  getCardNote,
}) {
  const { canExport: canExportPower } = useDataPowers();
  const plans = useMemo(() => (Array.isArray(catalog?.plans) ? catalog.plans : []), [catalog]);
  const defaults = { feature: 215, custom: 115, ...Object.fromEntries(plans.map(plan => [plan.id, 108])) };
  const minimums = Object.fromEntries(Object.keys(defaults).map(key => [key, key === 'feature' ? 130 : 96]));
  const { colWidths, handleResizeStart, resetColWidth, resizingCol } =
    useTableColumnResize('SaaS/plan-matrix', defaults, minimums);
  const width = key => Math.max(minimums[key], Number(colWidths[key]) || defaults[key]);
  const planWidth = plans.reduce((sum, plan) => sum + width(plan.id), width('custom') + 115);
  const divider = key => (
    <ColumnResizer colKey={key} isResizing={resizingCol === key}
      onResizeStart={handleResizeStart} onReset={resetColWidth} />
  );
  const cycles = useMemo(() => (Array.isArray(catalog?.cycles) && catalog.cycles.length ? catalog.cycles : PLAN_CYCLES), [catalog]);
  const rates = useMemo(() => catalog?.rates || Object.fromEntries(PLAN_FEATURES.map(f => [f.code, f.rate])), [catalog]);
  const featureMap = useMemo(() => {
    const src = Array.isArray(catalog?.features) && catalog.features.length ? catalog.features : PLAN_FEATURES;
    return Object.fromEntries(src.map(f => [f.code, { ...f, label: FEATURE_LABELS[f.code] || f.label, rate: rates[f.code] ?? f.rate }]));
  }, [catalog, rates]);

  const [internalMonths, setInternalMonths] = useState(controlledMonths ?? 12);
  const activeMonths = controlledMonths ?? internalMonths;
  const setMonths = next => {
    if (onMonthsChange) onMonthsChange(next);
    else setInternalMonths(next);
  };

  const [view, setView] = useState(defaultView);
  const [search, setSearch] = useState('');
  const [diffOnly, setDiffOnly] = useState(false);
  const [highlightId, setHighlightId] = useState(() => pickDefaultHighlight(plans));
  const [collapsed, setCollapsed] = useState({});

  const cycle = cycles.find(c => c.months === activeMonths) || cycles[cycles.length - 1] || PLAN_CYCLES[3];
  const featuredPlans = useMemo(() => pickFeaturedPlans(plans), [plans]);
  const effectiveHighlightId = plans.some(p => p.id === highlightId) ? highlightId : pickDefaultHighlight(plans);

  const minRate = plans.length ? Math.min(...plans.map(p => Number(p.rate || 0))) : 99;
  const maxRate = plans.length ? Math.max(...plans.map(p => Number(p.rate || 0))) : 1199;
  const priceRangeLabel = `${formatPaise(minRate * 100)}–${formatPaise(maxRate * 100)}`;

  const query = search.trim().toLowerCase();

  const visibleCategories = useMemo(() => {
    return MATRIX_CATEGORIES.map(cat => {
      if (cat.kind === 'overview') {
        const rows = [
          { kind: 'basePrice', key: 'base_price', label: 'Price / user / mo', active: true },
          ...(cycle.discount > 0 ? [
            { kind: 'cyclePrice', key: 'cycle_price', label: `${cycle.name} (${cycle.discount}% off) / user / mo` },
            { kind: 'cycleTotal', key: 'cycle_total', label: `Full ${cycle.name} total / user` },
          ] : []),
          { kind: 'branches', key: 'branches', label: 'Branch Limit (incl. HQ)' },
          { kind: 'attendance', key: 'attendance', label: 'Attendance Mode' },
          { kind: 'standalone', key: 'standalone', label: 'Standalone Value / user / mo' },
        ].filter(r => !query || r.label.toLowerCase().includes(query));
        return { ...cat, rows };
      }
      const baseRows = (cat.baseRows || []).map(r => ({ kind: 'includedAll', ...r }));
      const featureRows = (cat.codes || [])
        .map(code => featureMap[code])
        .filter(Boolean)
        .map(f => ({ kind: 'feature', key: f.code, code: f.code, label: f.label, rate: f.rate, unit: f.unit }));
      const rows = [...baseRows, ...featureRows].filter(r => {
        if (query && !r.label.toLowerCase().includes(query) && !(r.code || '').toLowerCase().includes(query)) return false;
        if (diffOnly && plans.length > 1) {
          if (r.kind === 'includedAll') return false;
          const unique = new Set(plans.map(p => p.access?.[r.code] || 'locked'));
          return unique.size > 1;
        }
        return true;
      });
      return { ...cat, rows };
    }).filter(cat => cat.rows.length > 0);
  }, [cycle.discount, cycle.name, diffOnly, featureMap, plans, query]);

  const totalVisibleRows = visibleCategories.reduce((sum, cat) => sum + cat.rows.length, 0);

  const toggleAll = fold => {
    const next = {};
    if (fold) {
      for (const cat of MATRIX_CATEGORIES) next[cat.id] = true;
    }
    setCollapsed(next);
  };

  const getTierHighlights = (plan, idx) => {
    const prev = idx > 0 ? featuredPlans[idx - 1] : null;
    const prevIncluded = new Set(
      prev ? PLAN_FEATURES.filter(f => prev.access?.[f.code] === 'included').map(f => f.code) : []
    );
    const newlyAdded = PLAN_FEATURES.filter(
      f => plan.access?.[f.code] === 'included' && !prevIncluded.has(f.code)
    );
    const includedTotal = PLAN_FEATURES.filter(f => plan.access?.[f.code] === 'included').length;
    if (idx === 0) {
      const core = newlyAdded.map(f => FEATURE_LABELS[f.code] || f.label);
      return { prefix: `${includedTotal} features included`, bullets: core };
    }
    const bullets = newlyAdded.map(f => FEATURE_LABELS[f.code] || f.label);
    return {
      prefix: `Everything in ${prev.name}, plus:`,
      bullets: bullets.length > 0 ? bullets : [`${includedTotal} total modules & controls`],
    };
  };

  const handleCustom = () => {
    if (onBuildCustom) onBuildCustom();
    else if (onSelectPlan) onSelectPlan('custom');
  };

  const handleHybrid = () => {
    if (onConfigureHybrid) onConfigureHybrid(effectiveHighlightId || plans[0]?.id || 'custom');
    else if (onSelectPlan) onSelectPlan(effectiveHighlightId || plans[0]?.id || 'custom');
  };

  const handleExportCsv = () => {
    if (!canExportPower || !onExportCsv) return;
    onExportCsv();
  };

  const handleExportExcel = async () => {
    if (!canExportPower) return;
    const headers = [
      'Category',
      'Feature / Metric',
      ...plans.map(p => p.name),
      'Custom',
      'Hybrid',
    ];
    const rows = [];
    for (const cat of visibleCategories) {
      for (const row of cat.rows) {
        const vals = plans.map(plan => {
          const priced = computeCyclePaise(plan.rate, cycle, users);
          if (row.kind === 'basePrice') return formatPaise(priced.baseMonthlyPaise);
          if (row.kind === 'cyclePrice') return formatPaise(priced.effectiveMonthlyPerUserPaise);
          if (row.kind === 'cycleTotal') return formatPaise(priced.fullCyclePerUserPaise);
          if (row.kind === 'branches') return formatBranches(plan.branches, true);
          if (row.kind === 'attendance') return getAttendanceMode(plan);
          if (row.kind === 'standalone') return formatPaise(computeStandaloneValuePaise(plan, rates));
          if (row.kind === 'includedAll') return 'Included';
          const mode = plan.access?.[row.code];
          if (mode === 'included') return 'Included';
          if (mode === 'addon') return 'Add-on';
          if (mode === 'read_only') return 'Read-only';
          if (mode === 'limited') return 'Limited';
          return '—';
        });
        const customVal =
          row.kind === 'basePrice' ? 'Variable'
            : row.kind === 'cyclePrice' ? 'Cycle off'
            : row.kind === 'cycleTotal' || row.kind === 'standalone' ? '—'
            : row.kind === 'branches' ? '1 + packs'
            : row.kind === 'includedAll' ? 'Included'
            : 'Pick';
        const hybridVal =
          row.kind === 'basePrice' || row.kind === 'attendance' ? 'Plan+Add'
            : row.kind === 'cyclePrice' ? 'Cycle off'
            : row.kind === 'cycleTotal' || row.kind === 'standalone' ? '—'
            : row.kind === 'branches' ? 'Base + packs'
            : row.kind === 'includedAll' ? 'Included'
            : 'Add-on';
        rows.push([cat.label, row.label, ...vals, customVal, hybridVal]);
      }
    }
    await downloadExcelRows({
      filename: `SaaS-Plan-Matrix-${cycle.months}mo-${new Date().toISOString().slice(0, 10)}.xlsx`,
      sheetName: 'Plan Matrix',
      headers,
      rows,
    });
  };

  return (
    <div className={s.wrap}>
      <div className={s.toolbar}>
        <div className={s.cycleGroup} role="group" aria-label="Billing cycle">
          {cycles.map(c => (
            <button
              key={c.months}
              type="button"
              className={`${s.cycleBtn} ${activeMonths === c.months ? s.cycleActive : ''}`}
              aria-pressed={activeMonths === c.months}
              onClick={() => setMonths(c.months)}
            >
              <span>{c.name}</span>
              {c.discount > 0 && <span className={s.savePill}>{c.discount}% off</span>}
            </button>
          ))}
        </div>

        <div className={s.controlsRight}>
          {renderCycleExtra}
          {view === 'matrix' && (
            <>
              <input
                type="search"
                className={s.searchInput}
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Filter modules (e.g., WhatsApp, GST)"
                aria-label="Filter modules"
              />
              <label className={s.toggleLabel}>
                <input type="checkbox" checked={diffOnly} onChange={e => setDiffOnly(e.target.checked)} />
                <span>Differences Only</span>
              </label>
              <select
                className={s.highlightSelect}
                value={effectiveHighlightId}
                onChange={e => setHighlightId(e.target.value)}
                aria-label="Highlight plan"
              >
                {plans.map(p => (
                  <option key={p.id} value={p.id}>★ Highlight: {p.name}</option>
                ))}
              </select>
            </>
          )}
        </div>
      </div>

      {view === 'featured' ? (
        <>
          <div className={s.featuredGrid} aria-label="Featured subscription plans">
            {featuredPlans.map((plan, idx) => {
              const isPopular = plan.id === effectiveHighlightId;
              const priced = computeCyclePaise(plan.rate, cycle, users);
              const attMode = getAttendanceMode(plan);
              const hl = getTierHighlights(plan, idx);
              const standalonePaise = computeStandaloneValuePaise(plan, rates);
              const cardNote = getCardNote ? getCardNote(plan, cycle, priced) : null;
              return (
                <article key={plan.id} className={`${s.featuredCard} ${isPopular ? s.featuredPopular : ''}`}>
                  {isPopular && <span className={s.popularRibbon}>★ {plan.badge || 'Popular'}</span>}
                  <div className={s.cardHead}>
                    <h3>{plan.name}</h3>
                    <AttendanceBadge mode={attMode} />
                  </div>
                  <div className={s.priceBlock}>
                    <div className={s.priceRow}>
                      <span className={s.priceValue}>{formatPaise(priced.effectiveMonthlyPerUserPaise)}</span>
                      <span className={s.priceUnit}>/ user / mo</span>
                      {cycle.discount > 0 && <span className={s.strikePrice}>{formatPaise(priced.baseMonthlyPaise)}</span>}
                    </div>
                    <span className={s.cycleNote}>
                      {cardNote || `Full ${cycle.name}: ${formatPaise(priced.fullCyclePerUserPaise)} / user${cycle.discount > 0 ? ` · Save ${cycle.discount}%` : ''}`}
                    </span>
                  </div>
                  <div className={s.metaPills}>
                    <span className={s.branchPill}>{formatBranches(plan.branches)} incl. HQ</span>
                  </div>
                  <ul className={s.highlights}>
                    <li><strong style={{ fontSize: 11.5, color: '#475569' }}>{hl.prefix}</strong></li>
                    {hl.bullets.map(item => (
                      <li key={item}>
                        <span className={s.miniTick} aria-hidden="true">✓</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                  {standalonePaise > priced.baseMonthlyPaise && (
                    <div className={s.valueLine}>Standalone value {formatPaise(standalonePaise)}/mo</div>
                  )}
                  <div className={s.cardFooter}>
                    {renderCardFooter ? renderCardFooter(plan, { cycle, priced, isPopular }) : (
                      <button
                        type="button"
                        className={isPopular ? s.primaryBtn : s.secondaryBtn}
                        onClick={() => onSelectPlan?.(plan.id)}
                      >
                        Choose {plan.name}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <div className={s.actionStrip}>
            <div className={s.actionStripTitle}>
              <strong>Looking for all {plans.length} plans, Custom modules or Hybrid add-ons?</strong>
              <span>Compare every feature, attendance tier, branch limit and standalone value side-by-side.</span>
            </div>
            <div className={s.actionStripBtns}>
              <button type="button" className={s.primaryBtn} onClick={() => setView('matrix')}>
                View All {plans.length} Plans ({priceRangeLabel})
              </button>
              <button type="button" className={s.secondaryBtn} onClick={handleCustom}>
                Build Custom
              </button>
              <button type="button" className={s.secondaryBtn} onClick={handleHybrid}>
                Hybrid
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className={s.subBar}>
            <div className={s.subActions}>
              <button type="button" className={s.ghostBtn} onClick={() => setView('featured')}>
                ← Featured 5 Cards
              </button>
              <button type="button" className={s.ghostBtn} onClick={() => toggleAll(false)}>Expand All</button>
              <button type="button" className={s.ghostBtn} onClick={() => toggleAll(true)}>Collapse All</button>
              {onExportCsv && canExportPower && (
                <ExportSplitButton
                  onExportExcel={handleExportExcel}
                  onExportCsv={handleExportCsv}
                  label="Export"
                  size="xs"
                />
              )}
            </div>
            <span>Showing {visibleCategories.length} categories • {totalVisibleRows} visible rows</span>
          </div>

          <div className={s.matrixShell}>
            <div className={s.tableScroll} role="region" aria-label="Compare plans" tabIndex={0}
              style={{ '--feature-width': `${width('feature')}px`, '--plans-width': `${planWidth}px` }}>
              <table className={s.table} aria-label="Plan features and prices" data-plain-table="true" data-column-resize-managed="true">
                <thead>
                  <tr>
                    <th scope="col" className={s.stickyCol}>
                      <span className={s.eyebrow}>Compare Tiers</span>
                      <div className={s.headTitle}>Category / Module (A-la-carte)</div>
                      {divider('feature')}
                    </th>
                    {plans.map(plan => {
                      const isHl = plan.id === effectiveHighlightId;
                      const priced = computeCyclePaise(plan.rate, cycle, users);
                      return (
                        <th scope="col" key={plan.id} style={{ width: width(plan.id) }} className={isHl ? s.hlHead : ''}>
                          {isHl && <span className={s.hlBadge}>★ {plan.badge || 'Popular'}</span>}
                          <div className={s.planHeadName}>{plan.name}</div>
                          <div className={s.planHeadPrice}>{formatPaise(priced.effectiveMonthlyPerUserPaise)}</div>
                          <div className={s.planHeadSub}>/ user / mo</div>
                          {divider(plan.id)}
                        </th>
                      );
                    })}
                    <th scope="col" style={{ width: width('custom') }}>
                      <div className={s.planHeadName}>Custom</div>
                      <div className={s.planHeadPrice}>Variable</div>
                      <div className={s.planHeadSub}>Flexible billing</div>
                      {divider('custom')}
                    </th>
                    <th scope="col">
                      <div className={s.planHeadName}>Hybrid</div>
                      <div className={s.planHeadPrice}>Plan+Add</div>
                      <div className={s.planHeadSub}>Flexible billing</div>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visibleCategories.map(cat => (
                    <React.Fragment key={cat.id}>
                      <tr className={s.catRow}>
                        <td colSpan={plans.length + 3}>
                          <button
                            type="button"
                            className={s.catBtn}
                            aria-expanded={!collapsed[cat.id]}
                            onClick={() => setCollapsed(prev => ({ ...prev, [cat.id]: !prev[cat.id] }))}
                          >
                            <span className={s.catLeft}>
                              <span>{collapsed[cat.id] ? '▸' : '▾'}</span>
                              <span>{cat.icon} {cat.label}</span>
                              <span className={s.catCount}>{cat.rows.length}</span>
                            </span>
                            <span className={s.catHint}>{collapsed[cat.id] ? 'Click to expand' : 'Click to fold'}</span>
                          </button>
                        </td>
                      </tr>
                      {!collapsed[cat.id] && cat.rows.map(row => (
                        <tr key={row.key} className={row.active ? s.rowActive : ''}>
                          <td className={s.stickyCol}>
                            <div className={s.featureLabelRow}>
                              <span className={s.featureLabel}>{row.label}</span>
                              {row.active && <span className={s.activeTag}>Active</span>}
                              {row.kind === 'feature' && (
                                <span className={s.featureRate} title={`₹${row.rate} / ${row.unit} / mo add-on`}>₹{row.rate}/{row.unit === 'company' ? 'co' : 'u'}</span>
                              )}
                            </div>
                          </td>
                          {plans.map(plan => {
                            const isHl = plan.id === effectiveHighlightId;
                            const priced = computeCyclePaise(plan.rate, cycle, users);
                            let cell = null;
                            if (row.kind === 'basePrice') cell = <span className={s.valStrong}>{formatPaise(priced.baseMonthlyPaise)}</span>;
                            else if (row.kind === 'cyclePrice') cell = <span className={s.valStrong}>{formatPaise(priced.effectiveMonthlyPerUserPaise)}</span>;
                            else if (row.kind === 'cycleTotal') cell = <span className={s.valMuted}>{formatPaise(priced.fullCyclePerUserPaise)}</span>;
                            else if (row.kind === 'branches') cell = <span className={s.valMuted}>{formatBranches(plan.branches, true)}</span>;
                            else if (row.kind === 'attendance') cell = <AttendanceBadge mode={getAttendanceMode(plan)} />;
                            else if (row.kind === 'standalone') {
                              const val = computeStandaloneValuePaise(plan, rates);
                              cell = <span className={s.valMuted}>{formatPaise(val)}</span>;
                            } else if (row.kind === 'includedAll') cell = <span className={s.tickCircle} aria-label="Included">✓</span>;
                            else cell = <ModeCell mode={plan.access?.[row.code]} code={row.code} plan={plan} />;
                            return <td key={plan.id} className={isHl ? s.hlCell : ''}>{cell}</td>;
                          })}
                          <td>
                            {row.kind === 'basePrice' && <span className={s.valMuted}>Variable</span>}
                            {row.kind === 'cyclePrice' && <span className={s.pillNeutral}>Cycle off</span>}
                            {row.kind === 'cycleTotal' && <span className={s.dash}>—</span>}
                            {row.kind === 'branches' && <span className={s.valMuted}>1 + packs</span>}
                            {row.kind === 'attendance' && <span className={s.pillPick}>Pick</span>}
                            {row.kind === 'standalone' && <span className={s.dash}>—</span>}
                            {row.kind === 'includedAll' && <span className={s.tickCircle} aria-label="Included">✓</span>}
                            {row.kind === 'feature' && <span className={s.pillPick}>Pick</span>}
                          </td>
                          <td>
                            {row.kind === 'basePrice' && <span className={s.pillHybrid}>Plan+Add</span>}
                            {row.kind === 'cyclePrice' && <span className={s.pillNeutral}>Cycle off</span>}
                            {row.kind === 'cycleTotal' && <span className={s.dash}>—</span>}
                            {row.kind === 'branches' && <span className={s.valMuted}>Base + packs</span>}
                            {row.kind === 'attendance' && <span className={s.pillHybrid}>Plan+Add</span>}
                            {row.kind === 'standalone' && <span className={s.dash}>—</span>}
                            {row.kind === 'includedAll' && <span className={s.tickCircle} aria-label="Included">✓</span>}
                            {row.kind === 'feature' && <span className={s.pillAddon}>Add-on</span>}
                          </td>
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                  <tr>
                    <td className={s.stickyCol}><strong>Select Plan</strong></td>
                    {plans.map(plan => {
                      const isHl = plan.id === effectiveHighlightId;
                      return (
                        <td key={plan.id} className={isHl ? s.hlCell : ''}>
                          {renderMatrixCta ? renderMatrixCta(plan, { cycle, isHl }) : (
                            <button
                              type="button"
                              className={`${s.ctaCellBtn} ${isHl ? s.ctaCellPrimary : ''}`}
                              onClick={() => onSelectPlan?.(plan.id)}
                            >
                              Choose {plan.name}
                            </button>
                          )}
                        </td>
                      );
                    })}
                    <td>
                      <button type="button" className={s.ctaCellBtn} onClick={handleCustom}>Build Custom</button>
                    </td>
                    <td>
                      <button type="button" className={s.ctaCellBtn} onClick={handleHybrid}>Hybrid</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div className={s.badgeGuide}>
              <strong>Badge Guide:</strong>
              <span className={s.guideItem}><span className={s.tickCircle}>✓</span> Included</span>
              <span className={s.guideItem}><span className={s.pillCombo}>Limited</span> Limited / Tiered</span>
              <span className={s.guideItem}><span className={s.pillPick}>Pick</span> Selectable in Custom</span>
              <span className={s.guideItem}><span className={s.pillAddon}>Add-on</span> Optional paid add-on</span>
              <span className={s.guideItem}><span className={s.pillHybrid}>Plan+Add</span> Hybrid base + add-ons</span>
              <span className={s.guideItem}><AttendanceBadge mode="Normal" /> <AttendanceBadge mode="Geo" /> <AttendanceBadge mode="Live" /> Attendance Tier</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
