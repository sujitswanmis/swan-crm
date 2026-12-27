export function filterMetrics({items,docs,orders,funnel,tenants},{startDate,endDate,planId,cycleMonths}) {
  const start=startDate ? Date.parse(startDate+'T00:00:00+05:30') : -Infinity;
  const end=endDate ? Date.parse(endDate+'T23:59:59.999+05:30') : Infinity;
  if(!(start<=end)) throw new Error('Check report dates.');
  const within=date=>Date.parse(date)>=start && Date.parse(date)<=end;
  const matches=s=>(!planId || s?.planId===planId) && (!cycleMonths || Number(s?.months)===Number(cycleMonths));
  const selected=orders.filter(o=>matches(o.selection_json));
  const ids=new Set(selected.map(o=>o.id));
  const workspace=items.filter(i=>matches(i.terms));
  const tenantIds=new Set([...workspace,...selected].map(i=>i.tenant_id));
  const scoped=Boolean(planId || cycleMonths);
  return {
    activeWorkspaceItems:workspace,
    tenants:scoped ? tenants.filter(t=>tenantIds.has(t.id)):tenants,
    billingDocs:docs.filter(d=>within(d.issued_at) && (!scoped || ids.has(d.checkout_id))),
    funnelEvents:funnel.filter(f=>within(f.occurred_at) && (!planId || f.plan_id===planId) &&
      (!cycleMonths || Number(f.meta_json?.months)===Number(cycleMonths))),
  };
}
