import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { compile, load } from './saas-access.test.mjs';

const cashfreeMod = load(await compile('src/lib/cashfree.js'), {
  'server-only': {},
  'node:crypto': crypto,
}, {
  process: {
    env: {
      CASHFREE_ENV: 'SANDBOX',
      CASHFREE_APP_ID: 'test-app',
      CASHFREE_SECRET_KEY: 'test-secret-key-123',
      CASHFREE_WEBHOOK_TOLERANCE_SECONDS: '300',
    },
  },
  AbortSignal,
});

test('Cashfree webhook HMAC verification accepts fresh valid signatures and rejects tampered/replayed ones', () => {
  const ts = String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'CF_TEST_1', order_amount: 100.00 } } });
  const sig = crypto.createHmac('sha256', 'test-secret-key-123').update(`${ts}${rawBody}`).digest('base64');

  assert.equal(cashfreeMod.verifyCashfreeWebhookSignature({ rawBody, timestamp: ts, signature: sig }).valid, true);
  assert.equal(cashfreeMod.verifyCashfreeWebhookSignature({ rawBody: rawBody + ' ', timestamp: ts, signature: sig }).valid, false);
  const oldTs = String(Math.floor(Date.now() / 1000) - 999);
  const oldSig = crypto.createHmac('sha256', 'test-secret-key-123').update(`${oldTs}${rawBody}`).digest('base64');
  assert.equal(cashfreeMod.verifyCashfreeWebhookSignature({ rawBody, timestamp: oldTs, signature: oldSig }).valid, false);
});

test('Cashfree currency guard strictly enforces INR', () => {
  assert.equal(cashfreeMod.verifyCashfreeOrderCurrency({ order_currency: 'INR' }, 'INR'), true);
  assert.equal(cashfreeMod.verifyCashfreeOrderCurrency({ order_currency: 'inr' }, 'INR'), true);
  assert.equal(cashfreeMod.verifyCashfreeOrderCurrency({ order_currency: 'USD' }, 'INR'), false);
  assert.equal(cashfreeMod.verifyCashfreeOrderCurrency({}, 'INR'), false);
});

test('M3 migration 83 enforces idempotency, currency check, immutable docs, and M2 activation contract', async () => {
  const fs = await import('node:fs');
  const sql = fs.readFileSync('migrations/83_saas_m3_checkout_invoices_activation.sql', 'utf8');
  assert.match(sql, /saas_block_immutable_doc_mutation/);
  assert.match(sql, /Currency mismatch: expected INR/);
  assert.match(sql, /Duplicate payment reference detected/);
  assert.match(sql, /'paid', true/);
  assert.match(sql, /'onboarded', true/);
  assert.match(sql, /'lifecycleStatus', 'ACTIVE'/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
});

test('M3 settlement requires matching order, tenant, payment and amount before activation',async()=>{
  const gateway={order_id:'ORDER',order_status:'PAID',order_amount:123,order_currency:'INR'};
  const payment={cf_payment_id:'P1',payment_status:'SUCCESS',payment_currency:'INR',payment_amount:123};
  let payments=[],activations=0;
  const settlement=load(await compile('src/lib/cashfreeSettlement.js'),{
    'server-only':{},'node:crypto':crypto,'@/lib/saasBilling':{},'@/lib/saasAccess':{},
    '@/lib/cashfree':{...cashfreeMod,fetchCashfreeOrder:async()=>gateway,fetchCashfreePayments:async()=>payments},
  });
  const stored={id:'local',merchant_order_id:'ORDER',tenant_id:'own',checkout_id:'chk',amount_paise:12300,status:'PENDING',currency:'INR'};
  const admin={
    from(){return {select(){return this;},eq(){return this;},maybeSingle:async()=>({data:stored}),update(){return this;},upsert:async()=>({})};},
    async rpc(name,args){assert.equal(name,'saas_activate_paid_checkout');assert.equal(args.p_verified_amount_paise,12300);activations++;return {data:{taxInvoiceNumber:'TI-1'}};},
  };
  const settle=(tenantIdConstraint='own')=>settlement.reconcileAndSettleCashfreeOrder(admin,{merchantOrderId:'ORDER',tenantIdConstraint});
  await assert.rejects(settle('other'),/not allowed/);
  await assert.rejects(settle(),/confirmation/);
  payments=[{...payment,payment_amount:100}];
  await assert.rejects(settle(),/confirmation/);
  payments=[payment];
  gateway.order_currency='USD';
  assert.equal((await settle()).status,'NEEDS_MANUAL_REVIEW');
  assert.equal(activations,0);
  gateway.order_currency='INR';
  assert.equal((await settle()).paidInvoiceNumber,'TI-1');
  assert.equal(activations,1);
});
