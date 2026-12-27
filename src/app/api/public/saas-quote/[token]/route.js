import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';
import { renderBillingPdf } from '@/lib/saasInvoices';
import { escapeHtml,formatPaiseINR } from '@/lib/saasMoney';
import { signupPath } from '@/lib/saasCommercial';

export const dynamic='force-dynamic';
export const runtime='nodejs';
const headers={'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'};
const unavailable=()=>NextResponse.json({error:'Quotation unavailable.'},{status:404,headers});
async function resolveQuote(context){
  const {token}=await context.params;
  if(!/^[0-9a-f]{48}$/.test(token)) return {};
  const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const hash=createHash('sha256').update(token).digest('hex');
  const {data:q,error}=await db.from('saas_sales_quotations')
    .select('quote_code,version_number,status,sanitized_summary_json,selection_json,total_paise,valid_until,created_at')
    .eq('share_token_hash',hash).in('status',['APPROVED','SENT','ACCEPTED']).maybeSingle();
  if(error || !q) return {};
  return {db,q,hash,token};
}
export async function GET(request,context) {
  const {q,token}=await resolveQuote(context);
  if(!q) return unavailable();
  if(Date.parse(q.valid_until)<=Date.now()) return NextResponse.json({error:'Quotation expired'},{status:410,headers});
  const url=new URL(request.url);
  const s=q.sanitized_summary_json,g=s.gst||{};
  const ref=q.quote_code+' · v'+q.version_number;
  const date=new Date(q.valid_until).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'});
  const doc={doc_type:'QUOTATION',doc_number:ref,issued_at:q.created_at,buyer_snapshot:{company_name:s.company,state:s.state},
    line_items_json:s.lines||[],subtotal_paise:s.subtotal,discount_paise:s.discount,total_paise:q.total_paise,
    taxable_paise:g.taxablePaise??q.total_paise,place_of_supply_state:g.placeOfSupplyState,gst_mode:g.gstMode,
    gst_rate:g.gstRate,cgst_paise:g.cgstPaise,sgst_paise:g.sgstPaise,igst_paise:g.igstPaise,round_off_paise:g.roundOffPaise,
    notes:'Valid until '+date+' IST. Review final taxes at checkout.'};
  if(url.searchParams.get('format')==='pdf') return new Response(await renderBillingPdf(doc,sharp),{
    headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="SPC-quotation.pdf"'}});
  if(!request.headers.get('accept')?.includes('text/html')) return NextResponse.json({success:true,quotation:q},{headers});
  const esc=escapeHtml, money=amount=>esc(formatPaiseINR(amount||0));
  const accepted=q.status==='ACCEPTED';
  const action=accepted ? '<a href="'+esc(signupPath(q.selection_json,'buy',{quote:token}))+'">Continue to verified signup</a>'
    : '<form method="post"><button name="decision" value="ACCEPTED">Accept quote</button> <button name="decision" value="REJECTED">Decline</button></form>';
  const html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SPC Workspace · Quotation</title>
  <style>body{background:#eff3f8;color:#142e44;font:16px/1.6 system-ui;margin:0}main{max-width:620px;margin:5vh auto;background:white;border-top:5px solid #08796b;padding:clamp(18px,5vw,42px);overflow-wrap:anywhere}p{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px}a,button{display:inline-block;background:#075f5b;color:white;border:0;padding:12px 16px;border-radius:8px;font:inherit;margin:6px 0;cursor:pointer}button+button{background:#44556b}small{color:#49647c}</style>
  <main><b>SPC Workspace</b><p>Quotation · ${esc(ref)}<strong>${esc(q.status)}</strong></p>
  <h1>${esc(s.company)}</h1>${esc(s.plan||q.selection_json.planId)} · ${esc(s.cycle)} · ${esc(q.selection_json.users)} seats · ${esc(q.selection_json.branches)} branches
  <hr>${(s.lines||[]).map(l=>'<p>'+esc(l.label)+' × '+esc(l.quantity)+'<b>'+money(l.amountPaise)+'</b></p>').join('')}
  <p>Cycle discount <b>−${money(s.discount)}</b></p><p>${esc(g.gstMode)} GST <b>${money(g.totalTaxPaise)}</b></p>
  <p>Rounding <b>${money(g.roundOffPaise)}</b></p><h2>Total ${money(q.total_paise)}</h2>
  <small>Valid until ${esc(date)} IST · ${Math.ceil((Date.parse(q.valid_until)-Date.now())/86400000)} days remaining. Confirm final taxes at checkout.</small>
  <p><a href="?format=pdf">Download PDF</a></p>${action}</main></html>`;
  return new Response(html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
}
export async function POST(request,context){
  const {db,q,hash}=await resolveQuote(context);
  if(!q || request.headers.get('sec-fetch-site')==='cross-site') return unavailable();
  const decision=(await request.formData()).get('decision');
  if(!['ACCEPTED','REJECTED'].includes(decision)) return unavailable();
  const now=new Date().toISOString();
  const {error}=await db.from('saas_sales_quotations').update({status:decision,accepted_at:decision==='ACCEPTED'?now:null})
    .eq('share_token_hash',hash).in('status',['APPROVED','SENT']).gt('valid_until',now).select('id').single();
  if(error) return unavailable();
  if(decision==='REJECTED') return new Response('Quotation declined.',{headers});
  return NextResponse.redirect(request.url,{status:303,headers});
}
