import { escapeHtml, formatPaiseINR } from '@/lib/saasMoney';

export const DOC_TYPE_LABELS = {
  QUOTATION: 'Quotation',
  PROFORMA: 'Proforma Invoice',
  TAX_INVOICE: 'Tax Invoice',
  PAYMENT_RECEIPT: 'Payment Receipt',
  CREDIT_NOTE: 'Credit Note',
  REFUND_RECORD: 'Refund Record',
  CANCELLATION_RECORD: 'Cancellation Record',
};

function fmtIstDate(val) {
  if (!val) return '—';
  try {
    return new Date(val).toLocaleDateString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

/**
 * Generates a professional, strictly escaped, print-ready HTML/PDF invoice document.
 * Zero new npm dependencies; works directly in browsers ("Print / Save as PDF").
 */
export function renderBillingDocumentHtml(doc) {
  const title = DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type;
  const seller = doc.seller_snapshot || {};
  const buyer = doc.buyer_snapshot || {};
  const lines = Array.isArray(doc.line_items_json) ? doc.line_items_json : [];

  const rowsHtml = lines.map((item, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>${escapeHtml(item.label || item.description || 'Item')}</td>
      <td class="mono">${escapeHtml(item.hsn_sac || doc.hsn_sac || '998314')}</td>
      <td class="num">${escapeHtml(item.quantity ?? 1)}</td>
      <td class="num">${escapeHtml(formatPaiseINR(item.ratePaise ?? 0))}</td>
      <td class="num"><b>${escapeHtml(formatPaiseINR(item.amountPaise ?? 0))}</b></td>
    </tr>
  `).join('');

  const taxRows = doc.gst_mode === 'CGST_SGST'
    ? `
      <tr><td>CGST (${escapeHtml((Number(doc.gst_rate || 0) / 2).toFixed(2))}%)</td><td class="num">${escapeHtml(formatPaiseINR(doc.cgst_paise))}</td></tr>
      <tr><td>SGST (${escapeHtml((Number(doc.gst_rate || 0) / 2).toFixed(2))}%)</td><td class="num">${escapeHtml(formatPaiseINR(doc.sgst_paise))}</td></tr>
    `
    : doc.gst_mode === 'IGST'
      ? `<tr><td>IGST (${escapeHtml(Number(doc.gst_rate || 0).toFixed(2))}%)</td><td class="num">${escapeHtml(formatPaiseINR(doc.igst_paise))}</td></tr>`
      : `<tr><td>Tax (${escapeHtml(doc.gst_mode)})</td><td class="num">${escapeHtml(formatPaiseINR(0))}</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(title)} — ${escapeHtml(doc.doc_number)}</title>
<style>
  *{box-sizing:border-box}
  body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;background:#f8fafc;margin:0;padding:24px;line-height:1.45}
  .sheet{max-width:860px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:32px;box-shadow:0 4px 20px rgba(15,23,42,.06)}
  .top{display:flex;justify-content:space-between;gap:24px;border-bottom:2px solid #0f172a;padding-bottom:18px;margin-bottom:22px;flex-wrap:wrap}
  .brand h1{margin:0;font-size:22px;letter-spacing:-.02em}
  .brand p{margin:4px 0 0;color:#475569;font-size:13px}
  .badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;background:#eef2ff;color:#3730a3;text-transform:uppercase;letter-spacing:.04em}
  .status{background:${doc.status === 'PAID' ? '#dcfce7' : doc.status === 'CANCELLED' ? '#fee2e2' : '#fef3c7'};color:${doc.status === 'PAID' ? '#166534' : doc.status === 'CANCELLED' ? '#991b1b' : '#92400e'}}
  .meta{text-align:right;font-size:13px}
  .meta .docno{font-size:16px;font-weight:800;margin:6px 0}
  .grid{display:grid;grid-template-columns:1fr 1fr;gap:20px;margin-bottom:22px;font-size:13px}
  .box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px}
  .box h3{margin:0 0 8px;font-size:11px;text-transform:uppercase;color:#64748b;letter-spacing:.05em}
  table{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:18px}
  th,td{padding:10px 8px;border-bottom:1px solid #e2e8f0;text-align:left;vertical-align:top}
  th{background:#f1f5f9;font-size:11px;text-transform:uppercase;color:#475569}
  .num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .mono{font-family:ui-monospace,monospace;font-size:12px}
  .totals{max-width:340px;margin-left:auto}
  .totals td{border:none;padding:5px 6px}
  .grand td{border-top:2px solid #0f172a;padding-top:10px;font-size:16px;font-weight:800}
  .footer{border-top:1px dashed #cbd5e1;padding-top:14px;margin-top:20px;font-size:12px;color:#475569;display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap}
  .print-btn{position:fixed;right:24px;bottom:24px;background:#0f172a;color:#fff;border:none;border-radius:8px;padding:10px 18px;font-weight:600;cursor:pointer}
  @media print{body{background:#fff;padding:0}.sheet{border:none;box-shadow:none;padding:0}.print-btn{display:none}}
  @media (max-width:600px){.grid{grid-template-columns:1fr}.meta{text-align:left}}
</style>
</head>
<body>
<button class="print-btn" onclick="window.print()">Print / Save PDF</button>
<main class="sheet">
  <div class="top">
    <div class="brand">
      <span class="badge">${escapeHtml(title)}</span>
      <span class="badge status">${escapeHtml(doc.status)}</span>
      <h1>${escapeHtml(seller.legal_name || 'SUPUJA CREATIONS')}</h1>
      <p>${escapeHtml(seller.trade_name || 'SPC Workspace')} ${seller.gstin ? '· GSTIN: ' + escapeHtml(seller.gstin) : ''}</p>
      ${seller.address ? `<p>${escapeHtml(seller.address)} ${escapeHtml(seller.pincode || '')}</p>` : ''}
      <p>${escapeHtml(seller.email || '')} ${seller.phone ? '· ' + escapeHtml(seller.phone) : ''}</p>
    </div>
    <div class="meta">
      <div class="docno">${escapeHtml(doc.doc_number)}</div>
      <div><b>Financial Year:</b> ${escapeHtml(doc.fy_code)}</div>
      <div><b>Issued (IST):</b> ${escapeHtml(fmtIstDate(doc.issued_at))}</div>
      ${doc.period_start ? `<div><b>Period:</b> ${escapeHtml(fmtIstDate(doc.period_start))} – ${escapeHtml(fmtIstDate(doc.period_end))}</div>` : ''}
      <div><b>Type:</b> ${escapeHtml(doc.buyer_type)} · ${escapeHtml(doc.gst_mode)}</div>
    </div>
  </div>

  <div class="grid">
    <div class="box">
      <h3>Billed To</h3>
      <div><b>${escapeHtml(buyer.company_name || 'Workspace')}</b></div>
      ${buyer.tenant_code ? `<div>Tenant Code: <span class="mono">${escapeHtml(buyer.tenant_code)}</span></div>` : ''}
      ${buyer.address ? `<div>${escapeHtml(buyer.address)}</div>` : ''}
      ${buyer.gstin ? `<div>GSTIN: <span class="mono">${escapeHtml(buyer.gstin)}</span></div>` : ''}
      ${buyer.email ? `<div>${escapeHtml(buyer.email)}</div>` : ''}
      <div>Place of Supply: <b>${escapeHtml(doc.place_of_supply_state || '—')}</b></div>
    </div>
    <div class="box">
      <h3>Payment & Bank Details</h3>
      ${doc.payment_reference ? `<div>Ref / UTR: <span class="mono"><b>${escapeHtml(doc.payment_reference)}</b></span></div>` : '<div>Status: <b>Pending Settlement</b></div>'}
      ${doc.payment_mode ? `<div>Mode: ${escapeHtml(doc.payment_mode)}</div>` : ''}
      ${seller.bank_name ? `<div>Bank: ${escapeHtml(seller.bank_name)}</div>` : ''}
      ${seller.bank_account_number ? `<div>A/C: <span class="mono">${escapeHtml(seller.bank_account_number)}</span> ${seller.bank_ifsc ? '· IFSC: ' + escapeHtml(seller.bank_ifsc) : ''}</div>` : ''}
      ${seller.upi_vpa ? `<div>UPI: <span class="mono">${escapeHtml(seller.upi_vpa)}</span></div>` : ''}
    </div>
  </div>

  <table>
    <thead>
      <tr><th>#</th><th>Description</th><th>HSN/SAC</th><th class="num">Qty</th><th class="num">Rate</th><th class="num">Amount</th></tr>
    </thead>
    <tbody>${rowsHtml || '<tr><td colspan="6">Summary entry — see notes below.</td></tr>'}</tbody>
  </table>

  <table class="totals">
    <tr><td>Subtotal</td><td class="num">${escapeHtml(formatPaiseINR(doc.subtotal_paise))}</td></tr>
    ${doc.discount_paise > 0 ? `<tr><td>Cycle / Promotional Discount</td><td class="num">-${escapeHtml(formatPaiseINR(doc.discount_paise))}</td></tr>` : ''}
    ${doc.credit_paise > 0 ? `<tr><td>Credit Applied</td><td class="num">-${escapeHtml(formatPaiseINR(doc.credit_paise))}</td></tr>` : ''}
    <tr><td><b>Taxable Value</b></td><td class="num"><b>${escapeHtml(formatPaiseINR(doc.taxable_paise))}</b></td></tr>
    ${taxRows}
    ${doc.round_off_paise ? `<tr><td>Round Off</td><td class="num">${escapeHtml(formatPaiseINR(doc.round_off_paise))}</td></tr>` : ''}
    <tr class="grand"><td>Grand Total</td><td class="num">${escapeHtml(formatPaiseINR(doc.total_paise))}</td></tr>
  </table>

  ${doc.notes ? `<div class="box"><h3>Notes</h3><div>${escapeHtml(doc.notes)}</div></div>` : ''}

  <div class="footer">
    <div>This is a computer-generated immutable billing record. Any corrections are issued via Credit Note or Cancellation Record.</div>
    <div>Generated in IST (Asia/Kolkata)</div>
  </div>
</main>
</body>
</html>`;
}

// Draw immutable snapshots only. Raster pages preserve non-Latin customer names
// with the host's fonts. The HTML view remains available for accessible text.
export async function renderBillingPdf(doc, sharp) {
  const seller = doc.seller_snapshot || {};
  const buyer = doc.buyer_snapshot || {};
  const inr = amount => 'INR ' + (Number(amount || 0)/100).toFixed(2);
  const rows = [];
  function row(label, value = '', strong = false) {
    const text = String(label || '').replace(/[\u0000-\u001f]+/g,' ');
    const parts = Array.from(text);
    const max = value ? 50 : 71;
    do {
      rows.push([parts.splice(0,max).join(''),value,strong]);
      value = '';
    } while (parts.length);
  }
  row(seller.legal_name || seller.trade_name || 'SPC Workspace',fmtIstDate(doc.issued_at)+' IST',true);
  row([seller.address,seller.pincode,seller.state_name].filter(Boolean).join(', '));
  row([seller.gstin && 'GSTIN '+seller.gstin,seller.email,seller.phone].filter(Boolean).join('  /  '));
  row('Bill to   '+(buyer.company_name || buyer.tenant_code || ''),doc.buyer_type,true);
  row([buyer.address,buyer.state,buyer.gstin && 'GSTIN '+buyer.gstin].filter(Boolean).join('  /  '));
  row('Place of supply   '+(doc.place_of_supply_state || '—'),doc.gst_mode);
  if (doc.period_start) row('Period   '+fmtIstDate(doc.period_start)+' to '+fmtIstDate(doc.period_end));
  row('Item   /   SAC   /   Quantity × rate','Amount',true);
  for (const item of doc.line_items_json || []) {
    row([item.label,item.hsn_sac || doc.hsn_sac,(item.quantity || 1)+' × '+inr(item.ratePaise ?? item.amountPaise)].join('   /   '),inr(item.amountPaise));
  }
  const prorated = Number(doc.taxable_paise)+Number(doc.credit_paise || 0)-Number(doc.setup_paise || 0);
  if (doc.subtotal_paise) row('Cycle subtotal',inr(doc.subtotal_paise));
  if (doc.discount_paise) row('Cycle discount',inr(-doc.discount_paise));
  const adjustment=prorated-(doc.subtotal_paise||0)+(doc.discount_paise||0);
  if (doc.subtotal_paise && adjustment) row('Existing term and proration adjustment',inr(adjustment));
  if (doc.setup_paise) row('One-time setup',inr(doc.setup_paise));
  if (doc.credit_paise) row('Credit applied',inr(-doc.credit_paise));
  row('Taxable value',inr(doc.taxable_paise),true);
  for (const key of ['cgst','sgst','igst','round_off']) {
    if (doc[key+'_paise']) row(key==='round_off'?'Rounding':key.toUpperCase()+' '+Number(doc.gst_rate)/(key==='igst'?1:2)+'%',inr(doc[key+'_paise']));
  }
  row('Total',inr(doc.total_paise),true);
  if (doc.payment_reference) row('Payment   '+doc.payment_reference,doc.payment_mode);
  if (doc.notes) row(doc.notes);

  const pages = [];
  while (rows.length) pages.push(rows.splice(0,27));
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',null];
  const stream = (meta,bytes) => Buffer.concat([Buffer.from('<< '+meta+' /Length '+bytes.length+' >>\nstream\n'),bytes,Buffer.from('\nendstream')]);
  const pageIds = [];
  for (const [index,page] of pages.entries()) {
    const text=(x,y,val,size,right=false)=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'" text-anchor="'+(right?'end':'start')+'">'+escapeHtml(String(val ?? ''))+'</text>';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1785" height="2526" viewBox="0 0 595 842">'+
      '<rect width="595" height="842" fill="white"/><g font-family="sans-serif" fill="#163357">'+
      text(32,42,DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type,19)+text(562,42,doc.doc_number,12,true)+
      text(32,66,'SPC Workspace   /   FY '+doc.fy_code,10)+text(562,66,doc.status,10,true)+
      page.map(([label,value,bold],i)=>{
        const y=102+i*25;
        return (bold?'<rect x="26" y="'+(y-15)+'" width="543" height="22" fill="#eaf1fb"/>':'')+
          text(32,y,label,10)+text(562,y,value,10,true);
      }).join('')+text(562,812,'Page '+(index+1)+' / '+pages.length,10,true)+'</g></svg>';
    const image=await sharp(Buffer.from(svg)).jpeg({quality:94,chromaSubsampling:'4:4:4'}).toBuffer();
    const id=objects.length+1;
    pageIds.push(id+' 0 R');
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Sheet '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R >>',
      stream('',Buffer.from('q 595 0 0 842 0 0 cm /Sheet Do Q')),
      stream('/Type /XObject /Subtype /Image /Width 1785 /Height 2526 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',image));
  }
  objects[1]='<< /Type /Pages /Kids ['+pageIds.join(' ')+'] /Count '+pages.length+' >>';
  const chunks=[Buffer.from('%PDF-1.4\n')];
  let offset=chunks[0].length;
  const entries=['0000000000 65535 f '];
  for (const [i,obj] of objects.entries()) {
    entries.push(String(offset).padStart(10,'0')+' 00000 n ');
    const block=Buffer.concat([Buffer.from((i+1)+' 0 obj\n'),Buffer.from(obj),Buffer.from('\nendobj\n')]);
    chunks.push(block);
    offset+=block.length;
  }
  chunks.push(Buffer.from('xref\n0 '+entries.length+'\n'+entries.join('\n')+'\ntrailer\n<< /Size '+entries.length+' /Root 1 0 R >>\nstartxref\n'+offset+'\n%%EOF\n'));
  return Buffer.concat(chunks);
}
