'use client';

import React, { useEffect, useState } from 'react';
import { getTenantUsageWallet } from '@/app/actions/saasUsageBilling';
import s from './TenantSubscriptionCenter.module.css';

const fmt = paise => new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: Number(paise || 0) % 100 === 0 ? 0 : 2,
}).format(Number(paise || 0) / 100);

export default function SaasUsageBillingPanel({ tenantId, onCheckout }) {
  const [amount,setAmount]=useState(500);
  const [state, setState] = useState({ loading: true, error: '', migrationPending: false, wallet: null, lowBalance: false, transactions: [], rates: [] });

  useEffect(() => {
    let active = true;
    getTenantUsageWallet(tenantId)
      .then(res => {
        if (!active) return;
        if (!res?.success) {
          setState(prev => ({ ...prev, loading: false, error: res?.error || 'Could not load usage wallet.' }));
          return;
        }
        setState({ loading: false, error: '', ...res });
      })
      .catch(() => active && setState(prev => ({ ...prev, loading: false, error: 'Unable to load usage wallet.' })));
    return () => { active = false; };
  }, [tenantId]);

  if (state.loading) return <small>Loading usage billing…</small>;
  if (state.migrationPending) return <small>Metered usage billing wallet will activate after migration 84 is applied.</small>;
  if (state.error) return <p role="alert">{state.error}</p>;

  return (
    <section className={s.stack} aria-label="Metered usage billing">
      <article className={s.card}>
        <div className={s.line}>
          <h3>Prepaid Usage Wallet</h3>
          <strong>{fmt(state.wallet?.balance_paise || 0)}</strong>
        </div>
        <small>Software licence charges are billed separately from metered calls, WhatsApp, SMS, AI and storage consumption.</small>
        <div className={s.row}>
          <label>Top-up amount (₹)<input type="number" min="100" max="1000000" step="1" value={amount}
            onChange={e=>setAmount(Number(e.target.value))}/></label>
          <button type="button" disabled={!Number.isInteger(amount)||amount<100||amount>1000000}
            onClick={()=>onCheckout({purchaseKind:'WALLET_TOPUP',walletTopupPaise:amount*100})}>Review top-up</button>
        </div>
        {state.lowBalance && <p role="alert">Low balance alert — wallet is at or below {fmt(state.wallet?.low_balance_threshold_paise || 50000)}.</p>}
      </article>
      <article className={s.card}>
        <h3>Service Rate Card</h3>
        {(state.rates || []).map(rate => (
          <div key={rate.service_code} className={s.line}>
            <span>{rate.display_name} ({rate.unit_label})</span>
            <b>{rate.is_enabled ? fmt(rate.selling_price_paise) : 'Disabled (Pending approval)'}</b>
          </div>
        ))}
      </article>
      <article className={s.card}>
        <h3>Wallet Transactions</h3>
        {!state.transactions?.length && <small>No usage or top-up transactions recorded yet.</small>}
        {(state.transactions || []).map(tx => (
          <div key={tx.id} className={s.line}>
            <span>{tx.txn_type} · {tx.reason}</span>
            <b>{tx.amount_paise > 0 ? '+' : ''}{fmt(tx.amount_paise)}</b>
          </div>
        ))}
      </article>
    </section>
  );
}
