import { calculatePlanQuote } from '@/lib/saasPlanPricing';

export const cycleCodes = {1:'MONTHLY',3:'QUARTERLY',6:'HALF_YEARLY',12:'YEARLY'};

export function publishedCatalog(pub) {
  return {
    plans:pub.plans.map(p=>({...p,status:'active',visibility:'public'})),
    rates:Object.fromEntries(pub.features.map(f=>[f.code,f.rate])),
    packs:pub.packs,setup:pub.setupFee,
  };
}

export function commercialSelection(input) {
  const planId=String(input.planId || '').trim().toLowerCase();
  const users=Number(input.users), branches=Number(input.branches), months=Number(input.months);
  const quantities=input.quantities ?? {};
  if (!/^[a-z][a-z0-9_-]{0,47}$/.test(planId) || !Object.hasOwn(cycleCodes,months) ||
      !Number.isInteger(users) || users<1 || users>10000 || !Number.isInteger(branches) || branches<1 || branches>1000 ||
      typeof quantities!=='object' || Array.isArray(quantities)) throw new Error('Check plan, users, branches and cycle.');
  return {planId,users,branches,months,quantities};
}

export function publicOrder(pub,input) {
  const selection=commercialSelection(input);
  const quote=calculatePlanQuote(publishedCatalog(pub),{...selection,gst:0});
  const plan=pub.plans.find(p=>p.id===selection.planId);
  const modules=pub.features.filter(f=>f.kind==='module' && (plan?.access[f.code]==='included' || selection.quantities[f.code]>0)).map(f=>f.code);
  return {selection,quote,modules};
}

export function signupPath(input,intent='buy',extra={}) {
  const {planId,users,branches,months,quantities}=commercialSelection(input);
  return '/workspace-signup?'+new URLSearchParams({intent,plan:planId,users,branches,months,extras:JSON.stringify(quantities),...extra});
}

export function readOrder(params) {
  return commercialSelection({planId:params.get('plan') || 'lite',users:params.get('users') || 3,
    branches:params.get('branches') || 1,months:params.get('months') || 12,quantities:JSON.parse(params.get('extras')||'{}')});
}
