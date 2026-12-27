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
      <main className={s.container}>
        <section className={s.hero}>
          <h1>Compare All Plans Side-by-Side</h1>
          <p>Inspect every module, control, attendance mode, branch limit, standalone value and add-on fee from the published catalog.</p>
        </section>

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

        <div style={{ display: 'flex', gap: 12, marginTop: 22, flexWrap: 'wrap' }}>
          <Link href="/build-your-plan" className={s.ctaPrimary}>Build Your Custom / Hybrid Plan</Link>
          <Link href="/contact-sales" className={s.ctaSecondary}>Request Enterprise Quote</Link>
        </div>
      </main>
    </div>
  );
}
