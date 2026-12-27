import {compile,load} from './saas-access.test.mjs';
import crypto from 'node:crypto';
const config=load(await compile('src/config/saasPlanCatalog.js'),{});
const catalog=config.createPlanCatalog();
const money=load(await compile('src/lib/saasMoney.js'),{'node:crypto':crypto});
const pricing=load(await compile('src/lib/saasPlanPricing.js'),{'../config/saasPlanCatalog.js':config});
const checkout=load(await compile('src/lib/saasCheckout.js'),{'@/lib/saasPlanPricing':pricing,'@/lib/saasMoney':money,'@/config/saasPlanCatalog':config});
const opts={planId:'lite',users:5,branches:1,months:1,quantities:{},timing:'renewal'};
const result=checkout.buildServerCheckoutQuote({catalog,catalogRevision:1,selection:opts,workspace:{planId:'lite',users:5,months:1,term:495,start:'2027-04-01T00:00:00+05:30',end:'2027-05-01T00:00:00+05:30'},now:new Date('2027-04-15T00:00:00+05:30')});

import { test } from 'node:test';
import assert from 'node:assert/strict';
test('renew from the paid boundary, reject financial overrides',()=>{
  assert.equal(result.termStart,'2027-04-30T18:30:00.000Z');
  for(const patch of [{dealPaise:1},{exemptTax:true},{purchaseKind:'SCHEDULED_DOWNGRADE'},{usagePaise:1}]) {
    assert.throws(()=>checkout.buildServerCheckoutQuote({catalog,catalogRevision:1,selection:{...opts,...patch}}));
  }
});
import {createRequire} from 'node:module';
const {randomUUID}=crypto;
import fs from 'node:fs';
let PGlite;
try { ({PGlite}=createRequire(import.meta.url)('@electric-sql/pglite')); } catch { /* optional SQL test runtime */ }
const migrations = fs.readdirSync('migrations').filter(f => /^8[1-9]_saas.*\.sql$/.test(f)).sort();
const sql = file => fs.readFileSync('migrations/' + file, 'utf8');

async function createLegacySchema(db, t) {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
create table tenants(id uuid primary key,tenant_code text,name text,status text check(status in ('TRIAL','DRAFT','ACTIVE','GRACE_PERIOD','READ_ONLY','SUSPENDED','ARCHIVED')),primary_contact_email text,gstin text,updated_at timestamptz);
create table user_roles(user_id uuid,tenant_id uuid,role text,is_approved boolean,emp_status text);
create table tenant_branches(id text,tenant_id uuid,tenant_code text,is_active boolean);

create table tenant_subscriptions(id uuid primary key default gen_random_uuid(),tenant_id uuid,plan_name text,user_seat_limit int,valid_from timestamptz,valid_until timestamptz,status text,billing_cycle text,amount numeric,created_at timestamptz default now());
create table tenant_entitlements(tenant_id uuid,module_key text,is_enabled boolean,config_json jsonb,primary key(tenant_id,module_key));
create table saas_billing_events(invoice jsonb);
insert into tenants(id,tenant_code,name) values ('${t}','TNT00003','Test');
`);
  await db.exec(sql('76_cashfree_payment_gateway.sql'));
}

async function migrate(db) {
  assert.deepEqual(migrations.map(f => Number(f.slice(0, 2))), [81,82,83,84,85,86,87,88,89]);
  for (const file of migrations) await db.exec(sql(file));
}

test('M5 preserves legacy data across migration, transaction rollback and backup restore', { skip: !PGlite }, async () => {
  const db = new PGlite();
  const tenant = randomUUID();
  const snapshot = async database => (await database.query(`
    SELECT row_to_json(t) AS tenant, row_to_json(s) AS subscription,
           row_to_json(e) AS entitlement, invoice
    FROM tenants t JOIN tenant_subscriptions s ON s.tenant_id=t.id
    JOIN tenant_entitlements e ON e.tenant_id=t.id CROSS JOIN saas_billing_events
  `)).rows;
  const assertRecovered = async (database, original) => {
    assert.deepEqual(await snapshot(database), original);
    const { rows } = await database.query("SELECT to_regclass('public.saas_plan_versions') AS versions");
    assert.equal(rows[0].versions, null);
  };
  try {
    await createLegacySchema(db, tenant);
    await db.query(`INSERT INTO tenant_subscriptions
      (tenant_id,plan_name,user_seat_limit,status,billing_cycle,amount,valid_until)
      VALUES ($1,'LEGACY',9,'ACTIVE','YEARLY',1234,now()+interval '8 months')`, [tenant]);
    await db.query("INSERT INTO tenant_entitlements VALUES ($1,'ATTENDANCE',true,'{}')", [tenant]);
    await db.exec(`INSERT INTO saas_billing_events(invoice) VALUES ('{"number":"PRE-1","amount":1234}')`);
    const original = await snapshot(db);
    assert.equal(original.length, 1);
    const backup = await db.dumpDataDir('none');

    // Rehearse rollback in a single transaction, then run the original scripts as shipped.
    await db.exec('BEGIN');
    for (const file of migrations) {
      const body = sql(file).replace(/^\s*BEGIN;\s*$/im, '').replace(/^\s*COMMIT;\s*$/im, '');
      await db.exec(body);
    }
    assert.deepEqual(await snapshot(db), original);
    await db.exec('ROLLBACK');
    await assertRecovered(db, original);

    await migrate(db);
    assert.deepEqual(await snapshot(db), original);
    assert.deepEqual((await db.query('SELECT revision FROM saas_plan_versions')).rows, []);
    const restored = new PGlite({ loadDataDir: backup });
    try {
      await assertRecovered(restored, original);
    } finally {
      await restored.close();
    }
  } finally {
    await db.close();
  }
});

test('M5 queued licence requests respect the seat cap, request replay and tenant boundary', { skip: !PGlite }, async () => {
  const db = new PGlite();
  const tenant = randomUUID(), actor = randomUUID(), outsider = randomUUID(), item = randomUUID();
  const staff = Array.from({ length: 15 }, () => randomUUID());
  try {
    await createLegacySchema(db, tenant);
    await migrate(db);
    const { rows: [version] } = await db.query(`INSERT INTO saas_plan_versions
      (request_id,actor_id,operation,effective_at,catalog)
      VALUES (gen_random_uuid(),$1,'publish',now(),$2) RETURNING revision`, [actor, JSON.stringify(catalog)]);
    await db.query(`INSERT INTO saas_subscription_items
      (id,tenant_id,revision,item_code,quantity,terms,valid_from,valid_until) VALUES
      (gen_random_uuid(),$1,$2,'WORKSPACE',5,'{"paid":true,"onboarded":true,"branchLimit":1}',now(),now()+interval '1 month'),
      ($3,$1,$2,'CHECKLIST',5,'{"paid":true,"onboarded":true,"perUser":true}',now(),now()+interval '1 month')`,
      [tenant, version.revision, item]);
    for (const id of [...staff, outsider]) {
      await db.query("INSERT INTO user_roles VALUES ($1,$2,'agent',true,'Active')",
        [id, id === outsider ? randomUUID() : tenant]);
    }
    const assign = (to, request = randomUUID()) => db.query('SELECT saas_center_change($1,$2,$3,$4)',
      [tenant, actor, request, JSON.stringify({ kind: 'assign', item, to })]);
    await assert.rejects(assign(outsider), /active workspace employee/i);
    const request = randomUUID();
    await Promise.all([assign(staff[0], request), assign(staff[0], request)]);
    // PGlite queues on one connection. This checks replay and capacity under a burst.
    const attempts = await Promise.allSettled(staff.slice(1).map(id => assign(id)));
    assert.equal(attempts.filter(result => result.status === 'fulfilled').length, 4);
    for (const result of attempts.filter(result => result.status === 'rejected')) {
      assert.match(result.reason.message, /no licence available/i);
    }
    const { rows } = await db.query(`SELECT user_id FROM saas_license_assignments
      WHERE tenant_id=$1 AND item_id=$2 AND released_at IS NULL`, [tenant, item]);
    assert.equal(rows.length, 5);
    assert.equal(new Set(rows.map(row => row.user_id)).size, 5);
    assert.ok(rows.every(row => staff.includes(row.user_id)));
    assert.ok(rows.some(row => row.user_id === staff[0]));
  } finally {
    await db.close();
  }
});

test('paid control activation, assignment, release and downgrade use the actual billing SQL', {skip:!PGlite}, async () => {
  const db = new PGlite();
  const tenant = randomUUID(), actor = randomUUID(), employee = randomUUID();
  const rows = async (sql, args=[]) => (await db.query(sql,args)).rows;
  try {
    await createLegacySchema(db, tenant);
    await migrate(db);
    await rows(`INSERT INTO saas_plan_versions(request_id,actor_id,operation,effective_at,catalog)
      VALUES(gen_random_uuid(),$1,'publish',now(),$2)`,[actor, JSON.stringify(catalog)]);
    await rows("INSERT INTO user_roles VALUES ($1,$2,'agent',true,'Active')",[employee,tenant]);
    const [taxConfig] = await rows('SELECT * FROM saas_tax_config');
    const snapshot = async () => (await rows("SELECT saas_center_snapshot($1,now()) AS state",[tenant]))[0].state;
    const flags = async () => Object.fromEntries((await rows(
      "SELECT module_key,is_enabled FROM tenant_entitlements WHERE tenant_id=$1",[tenant]
    )).map(r=>[r.module_key,r.is_enabled]));
    const purchase = async (quantities,workspace=null) => {
      const quote = checkout.buildServerCheckoutQuote({catalog,catalogRevision:1,taxConfig,
        buyer:{state:'Punjab'},selection:{...opts,quantities},workspace});
      const payload = checkout.checkoutPayload(quote,taxConfig,{});
      const [{res}] = await rows("SELECT saas_create_checkout($1,$2,$3,$4) AS res",
        [tenant,actor,randomUUID(),JSON.stringify(payload)]);
      await rows("SELECT saas_activate_paid_checkout($1,$2,$3,'UPI',$4,'INR','MANUAL_OFFLINE','test payment')",
        [res.checkout.id,actor,randomUUID(),res.checkout.total_paise]);
    };
    await purchase({GEO:1,ROLES:1});
    const initial = await snapshot();
    const geo = initial.items.find(item=>item.code==='GEO');
    assert.equal(geo.quantity,1);
    assert.equal((await flags()).PLAN_CONTROL_GEO,true);
    assert.equal((await flags()).PLAN_CONTROL_ROLES,true);
    assert.equal((await flags()).PLAN_CONTROL_AUDIT,false);
    const change = data => rows('SELECT saas_center_change($1,$2,$3,$4)',
      [tenant,actor,randomUUID(),JSON.stringify({...data,item:geo.id})]);
    await change({kind:'assign',to:employee});
    assert.deepEqual((await snapshot()).items.find(i=>i.id===geo.id).assigned,[employee]);
    await change({kind:'release',from:employee});
    await purchase({},initial.workspace);
    assert.equal((await flags()).PLAN_CONTROL_GEO,true);
    const [job] = await rows("SELECT id FROM saas_scheduled_changes WHERE tenant_id=$1 AND status='SCHEDULED'",[tenant]);
    await db.exec("BEGIN; UPDATE saas_subscription_items SET valid_until=now() WHERE valid_until>now(); UPDATE saas_checkouts SET term_start_ist=now() WHERE term_start_ist>now(); UPDATE saas_scheduled_changes SET effective_at=now(); COMMIT;");
    const [{status}] = await rows("SELECT saas_apply_due_term($1) AS status",[job.id]);
    assert.equal(status,'APPLIED');
    const after = await flags();
    assert.equal(after.PLAN_CONTROL_GEO,false);
    assert.equal(after.PLAN_CONTROL_ROLES,false);
    assert.equal(after.ATTENDANCE,true);
  } finally {
    await db.close();
  }
});

test('checkout to receipt, seat carryover, replay and future renewal in PostgreSQL',{skip:!PGlite},async()=>{
const db=new PGlite();
const t=randomUUID(),a=randomUUID();
const query=async (sql,args=[])=>(await db.query(sql,args)).rows;
try{
await createLegacySchema(db,t);
await migrate(db);
await query("INSERT INTO saas_plan_versions(request_id,actor_id,operation,effective_at,catalog) VALUES(gen_random_uuid(),$1,'publish',now(),$2)",[a,JSON.stringify(catalog)]);
const taxConfig=(await query("select * from saas_tax_config"))[0];
async function make(selection,workspace=null){
 const quote=checkout.buildServerCheckoutQuote({catalog,catalogRevision:1,selection,workspace,taxConfig,buyer:{state:'Punjab'}});
 const payload=checkout.checkoutPayload(quote,taxConfig,{});
 return (await query('select saas_create_checkout($1,$2,$3,$4) as res',[t,a,randomUUID(),JSON.stringify(payload)]))[0].res.checkout;
}
const activate=async (chk,reference=randomUUID())=>(await query("select saas_activate_paid_checkout($1,$2,$3,'UPI',$4,'INR','MANUAL_OFFLINE','test payment') as res",[chk.id,a,reference,chk.total_paise]))[0].res;
const enq=(await query("insert into saas_sales_enquiries(enquiry_code,company_name,contact_name,contact_email) values('DEMO','Test','Admin','buyer@example.com') returning id"))[0];
const issueQuote=async()=> (await query("insert into saas_sales_quotations(enquiry_id,quote_code,share_token_hash,status,selection_json,sanitized_summary_json,total_paise,valid_until,created_by) values ($1,'Q',$2,'APPROVED',$3,'{}',49500,now()+interval '1 day',$4) returning *",[enq.id,randomUUID(),opts,a]))[0];
const oldQuote=await issueQuote(),revision=await issueQuote();
assert.equal(revision.version_number,2);
assert.equal(revision.quote_code,oldQuote.quote_code);
assert.equal((await query("select status from saas_sales_quotations where id=$1",[oldQuote.id]))[0].status,'SUPERSEDED');
const registration={intent:'trial',selection:opts,termsAccepted:true,consent:true,emailHash:'hash',referralCode:'REF'};
await db.exec("insert into saas_partners(partner_code,partner_name,contact_email,commission_percent) values ('X','Partner','partner@example.com',10);insert into saas_referral_codes(code,partner_id,is_active) select 'REF',id,true from saas_partners; update saas_referral_settings set program_enabled=true;");
const register=details=>query("insert into saas_workspace_requests(company_name,admin_name,admin_email,admin_mobile,encrypted_password,commercial) values ('A','Buyer','buyer@example.com','0000000000','test',$1) returning id",[details]);
await assert.rejects(register({...registration,termsAccepted:false}),/consent/i);
await assert.rejects(register({...registration,intent:'buy',quoteId:oldQuote.id}),/current quotation/i);
await query("update saas_sales_quotations set status='ACCEPTED' where id=$1",[revision.id]);
const paidSignup=(await register({...registration,intent:'buy',quoteId:revision.id}))[0];
assert.equal((await query("select * from saas_trial_records")).length,0);
await query("update saas_workspace_requests set status='REJECTED' where id=$1",[paidSignup.id]);
const request=(await register(registration))[0];
await query("insert into tenant_subscriptions(tenant_id,status,valid_until) values ($1,'TRIAL',now()+interval '3 days')",[t]);
await query("update saas_workspace_requests set approved_tenant_id=$1,approved_trial_days=3,approved_seats=3,status='APPROVED' where id=$2",[t,request.id]);
assert.equal((await query('select status from saas_trial_records'))[0].status,'ACTIVE');
await query("insert into tenant_branches values ('A',$1,'TNT00003',true)",[t]);
await assert.rejects(query("insert into tenant_branches values ('B',$1,'TNT00003',true)",[t]),/branch limit/i);
await assert.rejects(register(registration),/already been requested/);
await assert.rejects(query("select saas_set_lifecycle_status($1,$2,'ACTIVE','trial extension',8)",[t,a]),/policy exceeded/);
await query("select saas_set_lifecycle_status($1,$2,'ACTIVE','trial extension',4)",[t,a]);
await assert.rejects(query("select saas_set_lifecycle_status($1,$2,'ACTIVE','trial extension',4)",[t,a]),/policy exceeded/);
await db.exec("SET ROLE authenticated");
await assert.rejects(query('select saas_claim_gateway_checkout($1,$2)',[randomUUID(),t]),/permission denied/);
await db.exec('RESET ROLE; SET ROLE service_role');
await query("select saas_checkout_usage($1)",[t]);
const expired=await make(opts);
const first=await make(opts);
await assert.rejects(activate(expired),/superseded/);
await assert.rejects(query('select saas_claim_gateway_checkout($1,$2)',[first.id,randomUUID()]),/no rows/);
await assert.rejects(query("select saas_activate_paid_checkout($1,$2,'bad','UPI',1,'INR','MANUAL_OFFLINE','test payment')",[first.id,a]),/amount mismatch/);


assert.equal(first.status,'QUOTED');
const ref=randomUUID();
assert.equal((await activate(first,ref)).status,'ACTIVATED');
assert.equal((await activate(first,ref)).alreadyActivated,true);
assert.equal((await query("select id from saas_billing_documents where payment_reference=$1",[ref])).length,2);
await assert.rejects(activate(first),/reference/i);
const snapshot=async()=>(await query("select saas_center_snapshot($1,'1970-01-01') as s",[t]))[0].s;
const prev=await snapshot();
await db.exec('RESET ROLE');
await query("insert into user_roles values ($1,$2,'agent',true,'Active')",[a,t]);
await query("select saas_center_change($1,$2,$3,$4)",[t,a,randomUUID(),JSON.stringify({kind:'assign',item:prev.items[0].id,to:a})]);
const up=await make({...opts,timing:'now',users:6},prev.workspace);
await assert.rejects(activate(up,ref),/Duplicate payment/);
await activate(up);
const current=await snapshot();
assert.equal(current.items.length,2);
assert.ok(current.items.every(pool=>pool.quantity===6));
assert.equal(current.items.filter(pool=>pool.assigned.includes(a)).length,1);
const wallet=await make({purchaseKind:'WALLET_TOPUP',walletTopupPaise:10000});
const claim=()=>query('select saas_claim_gateway_checkout($1,$2)',[wallet.id,t]);
await claim();
await claim();
const payWallet=()=>query("select saas_activate_paid_checkout($1,$2,'TEST_BANK_REF','UPI',$3,'INR','CASHFREE','confirmed')",[wallet.id,a,wallet.total_paise]);
await payWallet();
await payWallet();
const balance=async()=>Number((await query('select balance_paise from saas_usage_wallets where tenant_id=$1',[t]))[0].balance_paise);
assert.equal(await balance(),10000);
const refund=()=>query("select saas_record_refund($1,null,'REF-0001',$2,$3,'Confirmed via bank',null)",[wallet.id,wallet.total_paise,a]);
await refund();
await refund();
assert.equal(await balance(),0);
assert.equal((await query("select id from saas_billing_documents where doc_type in ('REFUND_RECORD','CREDIT_NOTE')")).length,2);
await assert.rejects(query("select saas_record_refund($1,null,'REF-0002',100,$2,'Confirmed via bank',null)",[wallet.id,a]),/exceeds/);
const renewal=await make({...opts,users:7},current.workspace);
await activate(renewal);
assert.equal((await snapshot()).workspace.users,6);
assert.equal((await query('select user_seat_limit from tenant_subscriptions'))[0].user_seat_limit,6);
const job=(await query("select id from saas_scheduled_changes where status='SCHEDULED'"))[0];
const run=async()=>(await query("select saas_apply_due_term($1) as status",[job.id]))[0].status;
assert.equal(await run(),'SCHEDULED');
// Advance only the fixture's term boundary, keeping real database time.
await db.exec("select pg_sleep(0.01)");
await db.exec("begin; update saas_subscription_items set valid_until=now() where valid_until>now(); update saas_checkouts set term_start_ist=now() where term_start_ist>now(); update saas_scheduled_changes set effective_at=now(); commit");
assert.equal(await run(),'APPLIED');
assert.equal(await run(),'APPLIED');
assert.equal((await snapshot()).workspace.users,7);
assert.equal((await snapshot()).items.length,2);
assert.equal((await snapshot()).items.filter(i=>i.assigned.includes(a)).length,1);
assert.equal((await query('select status from saas_trial_records'))[0].status,'CONVERTED');
assert.equal((await query('select * from saas_referral_commissions')).length,1);
await query("select saas_set_lifecycle_status($1,$2,'REACTIVATED','test extension',10)",[t,a]);
assert.equal((await query('select distinct valid_until from saas_subscription_items where valid_until>now()')).length,1);
await query("select saas_set_lifecycle_status($1,$2,'CANCELLED','cancel test',0)",[t,a]);
assert.equal((await query('select status from tenants'))[0].status,'SUSPENDED');
await query("select saas_set_lifecycle_status($1,$2,'REACTIVATED','reactivate test',0)",[t,a]);
const offer=(await query("insert into saas_coupons(code,display_name,coupon_type,discount_percent,total_redemption_limit) values ('FULL','Full','PERCENT',100,1) returning *"))[0];
const funded=async()=>{
 const q=checkout.buildServerCheckoutQuote({catalog,catalogRevision:1,selection:{...opts,users:7},taxConfig,buyer:{state:'Punjab'},workspace:(await snapshot()).workspace});
 checkout.applyPromotion(q,{couponCode:'FULL',discountPaise:q.breakdown.recurringPaise},offer,{state:'Punjab'},taxConfig,catalog);
 const payload=checkout.checkoutPayload(q,taxConfig,{});
 payload.breakdown_json.couponVersion=(await query("select updated_at::text as version from saas_coupons where code='FULL'"))[0].version;
 return (await query('select saas_commercial_checkout($1,$2,$3,$4) as res',[t,a,randomUUID(),JSON.stringify(payload)]))[0].res.checkout;
};
const cancelled=await funded();
const fresh=await funded();
await assert.rejects(query("select saas_finalize_coupon_redemption($1,'REDEEMED')",[cancelled.coupon_reservation_key]),/no longer valid/);
const settle=()=>query("select saas_activate_paid_checkout($1,$2,'FUNDED','CREDIT_DISCOUNT',0,'INR','MANUAL_OFFLINE','fully funded')",[fresh.id,a]);
await settle();await settle();
assert.equal((await query("select * from saas_coupon_redemptions where status='REDEEMED'")).length,1);
await query("insert into payment_gateway_orders(tenant_id,environment,purpose,merchant_order_id,source_invoice_number,idempotency_request_id,amount,status,checkout_id,currency_verified,created_by) values ($1,'SANDBOX','RENEWAL_PROFORMA','TEST-ORDER','invoice',gen_random_uuid(),$2,'PAID',$3,true,$4)",[t,first.total_paise/100,first.id,a]);
const hold=ref=>query("select saas_request_refund('TEST-ORDER',$1,$2,$3,'duplicate guard') as result",[ref,first.total_paise,a]);
await hold('PENDING-001');
assert.equal((await hold('PENDING-001'))[0].result.reused,true);
await assert.rejects(hold('PENDING-002'),/remaining balance/);
await query("select saas_record_refund(null,'TEST-ORDER','PENDING-001',$1,null,'confirmed refund','{}')",[first.total_paise]);
assert.equal((await query('select status from saas_referral_commissions'))[0].status,'REVERSED');
}finally{await db.close();}
});
