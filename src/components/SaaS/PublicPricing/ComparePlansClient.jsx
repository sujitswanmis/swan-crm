'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import SaasPlanMatrix from '@/components/SaaS/SaasPlanMatrix';
import { PublicNav } from './PublicPricingClient';
import s from './PublicPricing.module.css';

const modeLabel = mode => ({
  included: 'Included',
  addon: 'Add-on',
  limited: 'Limited',
  read_only: 'Read-only',
  locked: '—',
}[mode] || '—');

export default function ComparePlansClient({ catalog }) {
  const [months, setMonths] = useState(12);
  const plans = useMemo(() => catalog.plans || [], [catalog.plans]);

  function exportCsv() {
    const header = ['Category', 'Feature', 'Add-on Rate', ...plans.map(p => `${p.name} (Rs ${p.rate}/u/m)`)];
    const rows = [header];
    for (const f of catalog.features || []) {
      rows.push([
        f.kind === 'module' ? 'Module' : 'Control',
        f.label,
        `${f.rate}/${f.unit}`,
        ...plans.map(p => modeLabel(p.access?.[f.code])),
      ]);
    }
    const csv = rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `SPC-Plan-Comparison-Rev${catalog.revision || 0}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const routerNav = path => { if (typeof window !== 'undefined') window.location.assign(path); };

  return (
    <div className={s.page}>
      <PublicNav />
      <main className={`${s.container} max-md:px-3! max-md:py-4! max-md:pb-10!`}>
        <style dangerouslySetInnerHTML={{ __html: `
          @media (max-width: 767.98px) {
            .pub-compare-wrap { width: 100%; min-width: 0; }
            .pub-compare-wrap [role="group"] { flex-wrap: nowrap !important; overflow-x: auto !important; white-space: nowrap; scrollbar-width: none; max-width: 100%; }
            .pub-compare-wrap [role="group"]::-webkit-scrollbar { display: none; }
            .pub-compare-wrap [role="group"] > button { flex: 0 0 auto !important; white-space: nowrap !important; }
            .pub-compare-wrap [class*="controlsRight"] { width: 100%; }
            .pub-compare-wrap [class*="controlsRight"] > * { width: 100%; min-width: 0; }
            .pub-compare-wrap [class*="subActions"] { flex-wrap: nowrap !important; overflow-x: auto !important; white-space: nowrap; scrollbar-width: none; width: 100%; }
            .pub-compare-wrap [class*="subActions"]::-webkit-scrollbar { display: none; }
            .pub-compare-wrap [class*="subActions"] > button { flex: 0 0 auto !important; white-space: nowrap !important; }
            .pub-compare-wrap table button, .pub-compare-wrap table a { white-space: normal; word-break: break-word; line-height: 1.2; padding: 6px 4px; box-sizing: border-box; max-width: 100%; }
          }
        ` }} />
        <section className={`${s.hero} max-md:mb-4!`}>
          <h1 className="m-0 max-md:text-[22px]! max-md:leading-tight! max-md:mb-2!">Compare All Plans Side-by-Side</h1>
          <p className="m-0 max-md:text-[13px]! max-md:leading-snug!">Inspect every module, control, attendance mode, branch limit, standalone value and add-on fee from the published catalog.</p>
        </section>

        <div className="pub-compare-wrap">
        <SaasPlanMatrix
          catalog={catalog}
          defaultView="matrix"
          months={months}
          onMonthsChange={setMonths}
          onExportCsv={exportCsv}
          onBuildCustom={() => routerNav(`/build-your-plan?mode=custom&months=${months}`)}
          onConfigureHybrid={planId => routerNav(`/build-your-plan?plan=${planId}&months=${months}`)}
          renderCardFooter={(plan, { isPopular }) => (
            <Link href={`/workspace-signup?intent=buy&plan=${plan.id}&months=${months}`} className={isPopular ? s.ctaPrimary : s.ctaSecondary}>
              Choose {plan.name}
            </Link>
          )}
          renderMatrixCta={plan => (
            <Link href={`/workspace-signup?intent=buy&plan=${plan.id}&months=${months}`} className={s.ctaPrimary}>
              Choose {plan.name}
            </Link>
          )}
        />
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap gap-2.5 md:gap-3 mt-5 md:mt-[22px]">
          <Link href="/build-your-plan" className={`${s.ctaPrimary} w-full sm:w-auto`}>Build Your Custom / Hybrid Plan</Link>
          <Link href="/contact-sales" className={`${s.ctaSecondary} w-full sm:w-auto`}>Request Enterprise Quote</Link>
        </div>
      </main>
    </div>
  );
}
