'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Factory, LogOut, RefreshCw, CheckCircle2, XCircle, Calendar,
  Truck, FileText, IndianRupee, Bell, KeyRound, X,
} from 'lucide-react';
import { formatCurrencyINR, WORKFLOW_STATUS_META, MATCH_STATUS_META } from '@/lib/vendorManagement';

const cardStyle = {
  background: '#fff',
  border: '1px solid #e2e8f0',
  borderRadius: 14,
  boxShadow: '0 1px 3px rgba(15, 23, 42, 0.05)',
};
const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  borderRadius: 9,
  border: '1px solid #cbd5e1',
  fontSize: 13.5,
  background: '#fff',
  color: '#0f172a',
};
const btnBase = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 6,
  padding: '8px 13px',
  borderRadius: 9,
  border: '1px solid #cbd5e1',
  background: '#fff',
  color: '#1e293b',
  fontSize: 12.5,
  fontWeight: 600,
  cursor: 'pointer',
};

export default function VendorPortalPage() {
  const [checking, setChecking] = useState(true);
  const [vendor, setVendor] = useState(null);
  const [portalData, setPortalData] = useState({
    company: {}, purchaseOrders: [], dispatches: [], grnReceipts: [], invoices: [], rateCards: [], notifications: [], rfqs: [], myQuotes: [], debitNotes: [],
  });
  const [quoteModal, setQuoteModal] = useState(null);
  const [tab, setTab] = useState('pos');
  const [loginForm, setLoginForm] = useState({ username: '', secret: '', tenantCode: '' });
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [ackModal, setAckModal] = useState(null);
  const [dispatchModal, setDispatchModal] = useState(null);
  const [invModal, setInvModal] = useState(null);
  const [secretForm, setSecretForm] = useState({ currentSecret: '', newSecret: '', secretType: 'PIN' });
  const [busy, setBusy] = useState(false);

  const notify = (text, kind = 'ok') => {
    setToast({ text, kind });
    setTimeout(() => setToast((prev) => (prev?.text === text ? null : prev)), 4500);
  };

  const loadPortalData = useCallback(async () => {
    const res = await fetch('/api/vendor-portal/data', { cache: 'no-store' });
    if (res.status === 401) {
      setVendor(null);
      return;
    }
    const json = await res.json().catch(() => null);
    if (json?.success && json.data) {
      setVendor(json.data.vendor);
      setPortalData({
        company: json.data.company || {},
        purchaseOrders: json.data.purchaseOrders || [],
        dispatches: json.data.dispatches || [],
        grnReceipts: json.data.grnReceipts || [],
        invoices: json.data.invoices || [],
        rateCards: json.data.rateCards || [],
        notifications: json.data.notifications || [],
        rfqs: json.data.rfqs || [],
        myQuotes: json.data.myQuotes || [],
        debitNotes: json.data.debitNotes || [],
      });
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/vendor-portal/auth', { cache: 'no-store' });
        const json = await res.json().catch(() => null);
        if (json?.authenticated) {
          setVendor(json.vendor);
          await loadPortalData();
        }
      } finally {
        setChecking(false);
      }
    })();
  }, [loadPortalData]);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError('');
    try {
      const res = await fetch('/api/vendor-portal/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setLoginError(json?.error || 'Login failed.');
      } else {
        setVendor(json.vendor);
        await loadPortalData();
      }
    } catch {
      setLoginError('Network error. Please try again.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/vendor-portal/auth', { method: 'DELETE' });
    setVendor(null);
    setLoginForm({ username: '', secret: '', tenantCode: '' });
  };

  const callAction = async (payload) => {
    setBusy(true);
    try {
      const res = await fetch('/api/vendor-portal/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        notify(json?.error || 'Action failed.', 'error');
        return false;
      }
      return json;
    } finally {
      setBusy(false);
    }
  };

  const poMap = useMemo(() => Object.fromEntries((portalData.purchaseOrders || []).map((p) => [p.id, p])), [portalData.purchaseOrders]);

  if (checking) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc', color: '#475569' }}>
        Loading Vendor Portal...
      </div>
    );
  }

  // LOGIN SCREEN
  if (!vendor) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: 'linear-gradient(135deg, #fffbeb 0%, #f8fafc 50%, #e0f2fe 100%)' }}>
        <form onSubmit={handleLogin} style={{ ...cardStyle, width: 'min(420px, 100%)', padding: 28, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: 'linear-gradient(135deg, #d97706, #b45309)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Factory size={22} />
            </div>
            <div>
              <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#0f172a' }}>Vendor Self-Service Portal</h1>
              <p style={{ margin: '2px 0 0', fontSize: 12.5, color: '#64748b' }}>Login with your Vendor Code / Email / Phone & PIN/Password</p>
            </div>
          </div>

          {loginError && (
            <div style={{ padding: '10px 12px', borderRadius: 9, background: '#fee2e2', color: '#991b1b', fontSize: 12.5, fontWeight: 600 }}>
              {loginError}
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Username / Vendor Code / Email / Phone *</label>
            <input style={inputStyle} required value={loginForm.username} onChange={(e) => setLoginForm((p) => ({ ...p, username: e.target.value }))} placeholder="e.g. vnd-0001 or email@vendor.com" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Password / PIN *</label>
            <input style={inputStyle} type="password" required value={loginForm.secret} onChange={(e) => setLoginForm((p) => ({ ...p, secret: e.target.value }))} placeholder="Enter your Password or PIN" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 4 }}>Company Code (optional)</label>
            <input style={inputStyle} value={loginForm.tenantCode} onChange={(e) => setLoginForm((p) => ({ ...p, tenantCode: e.target.value.toUpperCase() }))} placeholder="e.g. TNT00001" />
          </div>

          <button type="submit" disabled={loginBusy} style={{ ...btnBase, background: '#d97706', borderColor: '#d97706', color: '#fff', padding: '11px 16px', fontSize: 14, fontWeight: 700 }}>
            {loginBusy ? 'Signing In...' : 'Login to Vendor Portal'}
          </button>
          <div style={{ fontSize: 11.5, color: '#64748b', textAlign: 'center' }}>
            Protected by encrypted session cookies & brute-force lockout.
          </div>
        </form>
      </div>
    );
  }

  const totalOpenValue = portalData.purchaseOrders.filter((p) => !['COMPLETED', 'CANCELLED'].includes(p.workflow_status)).reduce((s, p) => s + Number(p.grand_total || 0), 0);
  const totalPaid = portalData.invoices.reduce((s, i) => s + Number(i.paid_amount || 0), 0);
  const totalDue = portalData.invoices.filter((i) => i.payment_status !== 'PAID').reduce((s, i) => s + Math.max(0, Number(i.total_amount || 0) - Number(i.paid_amount || 0)), 0);

  return (
    <div style={{ minHeight: '100vh', background: '#f8fafc', padding: '16px 20px 40px', color: '#0f172a' }}>
      <div style={{ maxWidth: 1180, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 16 }}>
        {/* Header */}
        <div style={{ ...cardStyle, padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 42, height: 42, borderRadius: 11, background: 'linear-gradient(135deg, #d97706, #b45309)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Factory size={20} />
            </div>
            <div>
              <div style={{ fontWeight: 800, fontSize: 17 }}>{vendor.company_name} <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>({vendor.vendor_code})</span></div>
              <div style={{ fontSize: 12, color: '#64748b' }}>Supplier Portal for <strong>{portalData.company?.company_legal_name || 'Client Company'}</strong></div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" style={btnBase} onClick={loadPortalData}><RefreshCw size={14} /> Refresh</button>
            <button type="button" style={{ ...btnBase, color: '#b91c1c', borderColor: '#fecaca' }} onClick={handleLogout}><LogOut size={14} /> Logout</button>
          </div>
        </div>

        {toast && (
          <div style={{ padding: '10px 14px', borderRadius: 10, fontSize: 13, fontWeight: 600, background: toast.kind === 'error' ? '#fee2e2' : '#dcfce7', color: toast.kind === 'error' ? '#991b1b' : '#166534' }}>
            {toast.text}
          </div>
        )}

        {vendor.portal_must_change_secret && (
          <div style={{ padding: '10px 14px', borderRadius: 10, fontSize: 13, background: '#fef3c7', color: '#92400e', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <span><strong>Security Recommendation:</strong> You are using a generated PIN. Please change your Password/PIN under Security tab.</span>
            <button type="button" style={btnBase} onClick={() => setTab('security')}><KeyRound size={13} /> Change Now</button>
          </div>
        )}

        {/* KPIs */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <div style={{ ...cardStyle, padding: 14 }}><div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Total POs</div><div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{portalData.purchaseOrders.length}</div></div>
          <div style={{ ...cardStyle, padding: 14 }}><div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Open PO Value</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 4 }}>{formatCurrencyINR(totalOpenValue)}</div></div>
          <div style={{ ...cardStyle, padding: 14 }}><div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Pending Payment</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 4, color: '#b45309' }}>{formatCurrencyINR(totalDue)}</div></div>
          <div style={{ ...cardStyle, padding: 14 }}><div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Total Paid</div><div style={{ fontSize: 20, fontWeight: 800, marginTop: 4, color: '#15803d' }}>{formatCurrencyINR(totalPaid)}</div></div>
        </div>

        {/* Tabs */}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {[
            { id: 'pos', label: 'Purchase Orders', icon: FileText },
            { id: 'rfqs', label: `RFQs / Quotes (${portalData.rfqs.length})`, icon: FileText },
            { id: 'invoices', label: 'Invoices & Payments (UTR)', icon: IndianRupee },
            { id: 'debit_notes', label: `Debit Notes (${portalData.debitNotes.length})`, icon: XCircle },
            { id: 'alerts', label: 'Alerts', icon: Bell },
            { id: 'security', label: 'Profile & Password', icon: KeyRound },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button key={t.id} type="button" onClick={() => setTab(t.id)} style={{ ...btnBase, background: active ? '#d97706' : '#fff', borderColor: active ? '#d97706' : '#cbd5e1', color: active ? '#fff' : '#334155' }}>
                <Icon size={14} /> {t.label}
              </button>
            );
          })}
        </div>

        {/* PO Tab */}
        {tab === 'pos' && (
          <div style={{ ...cardStyle, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                  <th style={{ padding: 12 }}>PO #</th>
                  <th style={{ padding: 12 }}>Type / Date</th>
                  <th style={{ padding: 12 }}>Due Date</th>
                  <th style={{ padding: 12 }}>Total</th>
                  <th style={{ padding: 12 }}>Status</th>
                  <th style={{ padding: 12 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {portalData.purchaseOrders.length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: 32, textAlign: 'center', color: '#64748b' }}>No Purchase Orders assigned yet.</td></tr>
                ) : portalData.purchaseOrders.map((po) => {
                  const meta = WORKFLOW_STATUS_META[po.workflow_status] || WORKFLOW_STATUS_META.SENT;
                  return (
                    <tr key={po.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: 12 }}><strong>{po.po_number}</strong>{po.revision > 0 ? ` (Rev-${po.revision})` : ''}<div style={{ fontSize: 11, color: '#64748b' }}>{(po.line_items || []).length} item(s)</div></td>
                      <td style={{ padding: 12 }}>{po.order_type}<div style={{ fontSize: 11, color: '#64748b' }}>{po.po_date}</div></td>
                      <td style={{ padding: 12 }}>{po.order_type === 'SERVICE' ? (po.service_end_date || '-') : (po.expected_delivery_date || '-')}</td>
                      <td style={{ padding: 12 }}><strong>{formatCurrencyINR(po.grand_total)}</strong></td>
                      <td style={{ padding: 12 }}><span style={{ padding: '3px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: meta.color, background: meta.bg }}>{meta.label}</span></td>
                      <td style={{ padding: 12 }}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {po.vendor_ack_status === 'PENDING' && !['COMPLETED', 'CANCELLED'].includes(po.workflow_status) && (
                            <>
                              <button type="button" style={{ ...btnBase, background: '#16a34a', borderColor: '#16a34a', color: '#fff', padding: '5px 9px', fontSize: 11.5 }} onClick={async () => {
                                const res = await callAction({ action: 'po_ack', poId: po.id, status: 'ACCEPTED' });
                                if (res) { notify(`Accepted ${po.po_number}!`); await loadPortalData(); }
                              }}><CheckCircle2 size={12} /> Accept</button>
                              <button type="button" style={{ ...btnBase, padding: '5px 9px', fontSize: 11.5 }} onClick={() => setAckModal({ poId: po.id, poNumber: po.po_number, status: 'DATE_PROPOSED', proposedDate: '', remarks: '' })}>
                                <Calendar size={12} /> New Date
                              </button>
                              <button type="button" style={{ ...btnBase, background: '#dc2626', borderColor: '#dc2626', color: '#fff', padding: '5px 9px', fontSize: 11.5 }} onClick={() => setAckModal({ poId: po.id, poNumber: po.po_number, status: 'REJECTED', proposedDate: '', remarks: '' })}>
                                <XCircle size={12} /> Reject
                              </button>
                            </>
                          )}
                          {!['CANCELLED', 'VENDOR_REJECTED'].includes(po.workflow_status) && (
                            <>
                              <button type="button" style={{ ...btnBase, padding: '5px 9px', fontSize: 11.5 }} onClick={() => setDispatchModal({
                                poId: po.id, poNumber: po.po_number, isService: po.order_type === 'SERVICE',
                                updateKind: po.order_type === 'SERVICE' ? 'SERVICE_PROGRESS' : 'DISPATCH',
                                dispatchDate: new Date().toISOString().slice(0, 10), challanNo: '', transporterName: '', lrDocketNo: '', vehicleNo: '', ewayBillNo: '', serviceCompletionPct: 50, partial: false, remarks: '',
                              })}><Truck size={12} /> {po.order_type === 'SERVICE' ? 'Update Progress' : 'Dispatch'}</button>
                              <button type="button" style={{ ...btnBase, background: '#d97706', borderColor: '#d97706', color: '#fff', padding: '5px 9px', fontSize: 11.5 }} onClick={() => setInvModal({
                                poId: po.id, poNumber: po.po_number, invoiceNumber: '', invoiceDate: new Date().toISOString().slice(0, 10),
                                taxableAmount: Number(po.taxable_total || 0).toFixed(2),
                                taxAmount: (Number(po.cgst_total || 0) + Number(po.sgst_total || 0) + Number(po.igst_total || 0)).toFixed(2),
                                remarks: '',
                              })}><FileText size={12} /> Submit Invoice</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Invoices & UTR Tab */}
        {tab === 'invoices' && (
          <div style={{ ...cardStyle, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                  <th style={{ padding: 12 }}>Invoice #</th>
                  <th style={{ padding: 12 }}>PO #</th>
                  <th style={{ padding: 12 }}>Total</th>
                  <th style={{ padding: 12 }}>Verification</th>
                  <th style={{ padding: 12 }}>Payment Status</th>
                  <th style={{ padding: 12 }}>Paid / UTR</th>
                </tr>
              </thead>
              <tbody>
                {portalData.invoices.length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: 32, textAlign: 'center', color: '#64748b' }}>No invoices submitted yet.</td></tr>
                ) : portalData.invoices.map((inv) => {
                  const mm = MATCH_STATUS_META[inv.match_status] || MATCH_STATUS_META.PENDING;
                  return (
                    <tr key={inv.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: 12 }}><strong>{inv.invoice_number}</strong><div style={{ fontSize: 11, color: '#64748b' }}>{inv.invoice_date}</div></td>
                      <td style={{ padding: 12 }}>{poMap[inv.po_id]?.po_number || '-'}</td>
                      <td style={{ padding: 12 }}><strong>{formatCurrencyINR(inv.total_amount)}</strong></td>
                      <td style={{ padding: 12 }}><span style={{ padding: '3px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: mm.color, background: mm.bg }}>{mm.label}</span></td>
                      <td style={{ padding: 12 }}><strong>{inv.payment_status}</strong></td>
                      <td style={{ padding: 12 }}>{formatCurrencyINR(inv.paid_amount)}{inv.utr_number && <div style={{ fontSize: 11, fontFamily: 'monospace', color: '#475569' }}>UTR: {inv.utr_number}</div>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* RFQs Tab (Phase 2) */}
        {tab === 'rfqs' && (
          <div style={{ ...cardStyle, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                  <th style={{ padding: 12 }}>RFQ #</th>
                  <th style={{ padding: 12 }}>Title</th>
                  <th style={{ padding: 12 }}>Due Date</th>
                  <th style={{ padding: 12 }}>Status</th>
                  <th style={{ padding: 12 }}>My Quote</th>
                  <th style={{ padding: 12 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {portalData.rfqs.length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: 32, textAlign: 'center', color: '#64748b' }}>No quotation requests (RFQs) right now.</td></tr>
                ) : portalData.rfqs.map((r) => {
                  const mq = portalData.myQuotes.find((q) => q.rfq_id === r.id);
                  return (
                    <tr key={r.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: 12 }}><strong>{r.rfq_number}</strong></td>
                      <td style={{ padding: 12 }}>{r.title}<div style={{ fontSize: 11, color: '#64748b' }}>{(r.line_items || []).length} item(s)</div></td>
                      <td style={{ padding: 12 }}>{r.due_date || '-'}</td>
                      <td style={{ padding: 12 }}><strong>{r.status}</strong></td>
                      <td style={{ padding: 12 }}>{mq ? formatCurrencyINR(mq.grand_total) : 'Not Quoted'}</td>
                      <td style={{ padding: 12 }}>
                        {r.status === 'OPEN' && (
                          <button type="button" style={{ ...btnBase, background: '#d97706', borderColor: '#d97706', color: '#fff', padding: '5px 10px', fontSize: 11.5 }} onClick={() => setQuoteModal({
                            rfqId: r.id,
                            rfqNumber: r.rfq_number,
                            title: r.title,
                            deliveryDays: mq?.delivery_days ?? 7,
                            creditDays: mq?.credit_days ?? 30,
                            validTill: mq?.valid_till || '',
                            remarks: mq?.remarks || '',
                            lineItems: (mq?.line_items || r.line_items || []).map((l) => ({
                              material_id: l.material_id || null,
                              item_code: l.item_code || '',
                              name: l.name,
                              uom: l.uom || 'Pcs',
                              qty: Number(l.qty) || 1,
                              unit_rate: Number(l.unit_rate || l.estimated_rate || 0),
                              gst_rate: Number(l.gst_rate ?? 18),
                            })),
                          })}>
                            {mq ? 'Update Quote' : 'Submit Quote'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Debit Notes Tab (Phase 2) */}
        {tab === 'debit_notes' && (
          <div style={{ ...cardStyle, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                  <th style={{ padding: 12 }}>Debit Note #</th>
                  <th style={{ padding: 12 }}>Date</th>
                  <th style={{ padding: 12 }}>Reason</th>
                  <th style={{ padding: 12 }}>Amount</th>
                  <th style={{ padding: 12 }}>Status</th>
                  <th style={{ padding: 12 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {portalData.debitNotes.length === 0 ? (
                  <tr><td colSpan={6} style={{ padding: 32, textAlign: 'center', color: '#64748b' }}>No debit notes issued.</td></tr>
                ) : portalData.debitNotes.map((dn) => (
                  <tr key={dn.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: 12 }}><strong>{dn.debit_note_number}</strong></td>
                    <td style={{ padding: 12 }}>{dn.issue_date}</td>
                    <td style={{ padding: 12 }}>{dn.reason}</td>
                    <td style={{ padding: 12 }}><strong>{formatCurrencyINR(dn.total_amount)}</strong></td>
                    <td style={{ padding: 12 }}>{dn.status}</td>
                    <td style={{ padding: 12 }}>
                      {dn.status === 'ISSUED' && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" style={{ ...btnBase, background: '#16a34a', borderColor: '#16a34a', color: '#fff', padding: '5px 9px', fontSize: 11.5 }} onClick={async () => {
                            const res = await callAction({ action: 'ack_debit_note', debitNoteId: dn.id, dispute: false });
                            if (res) { notify('Debit Note acknowledged.'); await loadPortalData(); }
                          }}>Acknowledge</button>
                          <button type="button" style={{ ...btnBase, padding: '5px 9px', fontSize: 11.5 }} onClick={async () => {
                            const remarks = window.prompt('Enter dispute reason:');
                            if (!remarks) return;
                            const res = await callAction({ action: 'ack_debit_note', debitNoteId: dn.id, dispute: true, remarks });
                            if (res) { notify('Dispute submitted.'); await loadPortalData(); }
                          }}>Dispute</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Alerts Tab */}
        {tab === 'alerts' && (
          <div style={{ ...cardStyle, padding: 16, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {portalData.notifications.length === 0 ? (
              <div style={{ textAlign: 'center', color: '#64748b', padding: 20 }}>No alerts yet.</div>
            ) : portalData.notifications.map((n) => (
              <div key={n.id} style={{ padding: 12, borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <div style={{ fontWeight: 700, fontSize: 13.5 }}>{n.subject}</div>
                <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{new Date(n.created_at).toLocaleString('en-IN')}</div>
                <pre style={{ margin: '6px 0 0', fontSize: 12, whiteSpace: 'pre-wrap', fontFamily: 'inherit', color: '#334155' }}>{n.message_preview}</pre>
              </div>
            ))}
          </div>
        )}

        {/* Security / Profile Tab */}
        {tab === 'security' && (
          <form onSubmit={async (e) => {
            e.preventDefault();
            const res = await callAction({ action: 'change_secret', ...secretForm });
            if (res) {
              notify('Password/PIN updated successfully!');
              setSecretForm({ currentSecret: '', newSecret: '', secretType: secretForm.secretType });
              await loadPortalData();
            }
          }} style={{ ...cardStyle, padding: 20, maxWidth: 480, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Change Portal Password / PIN</h3>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Current Password / PIN</label>
              <input style={inputStyle} type="password" required value={secretForm.currentSecret} onChange={(e) => setSecretForm((p) => ({ ...p, currentSecret: e.target.value }))} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>New Secret Type</label>
              <select style={inputStyle} value={secretForm.secretType} onChange={(e) => setSecretForm((p) => ({ ...p, secretType: e.target.value }))}>
                <option value="PIN">PIN (4–6 digits)</option>
                <option value="PASSWORD">Password (6+ characters)</option>
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>New {secretForm.secretType}</label>
              <input style={inputStyle} type="password" required value={secretForm.newSecret} onChange={(e) => setSecretForm((p) => ({ ...p, newSecret: e.target.value }))} />
            </div>
            <button type="submit" disabled={busy} style={{ ...btnBase, background: '#d97706', borderColor: '#d97706', color: '#fff' }}>Update Credentials</button>
          </form>
        )}
      </div>

      {/* Ack Modal */}
      {ackModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 99 }} onClick={() => setAckModal(null)}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={async (e) => {
            e.preventDefault();
            const res = await callAction({ action: 'po_ack', ...ackModal });
            if (res) { notify('Response sent to buyer!'); setAckModal(null); await loadPortalData(); }
          }} style={{ ...cardStyle, width: 'min(440px, 100%)', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>{ackModal.status === 'REJECTED' ? 'Reject PO' : 'Propose New Date'} — {ackModal.poNumber}</h3>
              <button type="button" style={btnBase} onClick={() => setAckModal(null)}><X size={14} /></button>
            </div>
            {ackModal.status === 'DATE_PROPOSED' && (
              <input style={inputStyle} type="date" required value={ackModal.proposedDate} onChange={(e) => setAckModal((p) => ({ ...p, proposedDate: e.target.value }))} />
            )}
            <textarea style={{ ...inputStyle, minHeight: 80 }} required placeholder="Enter remarks / reason..." value={ackModal.remarks} onChange={(e) => setAckModal((p) => ({ ...p, remarks: e.target.value }))} />
            <button type="submit" disabled={busy} style={{ ...btnBase, background: '#d97706', borderColor: '#d97706', color: '#fff' }}>Submit Response</button>
          </form>
        </div>
      )}

      {/* Dispatch / Service Update Modal */}
      {dispatchModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 99 }} onClick={() => setDispatchModal(null)}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={async (e) => {
            e.preventDefault();
            const res = await callAction({ action: 'submit_dispatch', ...dispatchModal });
            if (res) { notify('Update submitted successfully!'); setDispatchModal(null); await loadPortalData(); }
          }} style={{ ...cardStyle, width: 'min(520px, 100%)', padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>{dispatchModal.isService ? 'Service Progress' : 'Dispatch Details'} — {dispatchModal.poNumber}</h3>
              <button type="button" style={btnBase} onClick={() => setDispatchModal(null)}><X size={14} /></button>
            </div>
            <input style={inputStyle} type="date" value={dispatchModal.dispatchDate} onChange={(e) => setDispatchModal((p) => ({ ...p, dispatchDate: e.target.value }))} />
            <input style={inputStyle} placeholder="Challan / Invoice / Ref No." value={dispatchModal.challanNo} onChange={(e) => setDispatchModal((p) => ({ ...p, challanNo: e.target.value }))} />
            {dispatchModal.isService ? (
              <>
                <select style={inputStyle} value={dispatchModal.updateKind} onChange={(e) => setDispatchModal((p) => ({ ...p, updateKind: e.target.value }))}>
                  <option value="SERVICE_PROGRESS">In Progress</option>
                  <option value="SERVICE_COMPLETED">Completed</option>
                </select>
                <input style={inputStyle} type="number" min="0" max="100" placeholder="Completion %" value={dispatchModal.serviceCompletionPct} onChange={(e) => setDispatchModal((p) => ({ ...p, serviceCompletionPct: Number(e.target.value) }))} />
              </>
            ) : (
              <>
                <input style={inputStyle} placeholder="Transporter Name" value={dispatchModal.transporterName} onChange={(e) => setDispatchModal((p) => ({ ...p, transporterName: e.target.value }))} />
                <input style={inputStyle} placeholder="LR / Docket No." value={dispatchModal.lrDocketNo} onChange={(e) => setDispatchModal((p) => ({ ...p, lrDocketNo: e.target.value }))} />
                <input style={inputStyle} placeholder="Vehicle No." value={dispatchModal.vehicleNo} onChange={(e) => setDispatchModal((p) => ({ ...p, vehicleNo: e.target.value.toUpperCase() }))} />
                <input style={inputStyle} placeholder="E-Way Bill No." value={dispatchModal.ewayBillNo} onChange={(e) => setDispatchModal((p) => ({ ...p, ewayBillNo: e.target.value }))} />
                <label style={{ fontSize: 12.5 }}><input type="checkbox" checked={dispatchModal.partial} onChange={(e) => setDispatchModal((p) => ({ ...p, partial: e.target.checked }))} /> Partial Dispatch</label>
              </>
            )}
            <textarea style={{ ...inputStyle, minHeight: 70 }} placeholder="Remarks..." value={dispatchModal.remarks} onChange={(e) => setDispatchModal((p) => ({ ...p, remarks: e.target.value }))} />
            <button type="submit" disabled={busy} style={{ ...btnBase, background: '#d97706', borderColor: '#d97706', color: '#fff' }}>Submit Update</button>
          </form>
        </div>
      )}

      {/* Quote Submit Modal (Phase 2) */}
      {quoteModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 99 }} onClick={() => setQuoteModal(null)}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={async (e) => {
            e.preventDefault();
            const res = await callAction({ action: 'submit_rfq_quote', ...quoteModal });
            if (res) { notify('Quotation submitted successfully!'); setQuoteModal(null); await loadPortalData(); }
          }} style={{ ...cardStyle, width: 'min(680px, 100%)', maxHeight: '90vh', overflowY: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Submit Quotation — {quoteModal.rfqNumber}</h3>
              <button type="button" style={btnBase} onClick={() => setQuoteModal(null)}><X size={14} /></button>
            </div>
            <div style={{ fontSize: 12.5, color: '#64748b' }}>{quoteModal.title}</div>
            {quoteModal.lineItems.map((l, idx) => (
              <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
                <div><strong>{l.name}</strong> ({l.qty} {l.uom})</div>
                <input style={inputStyle} type="number" step="0.01" min="0.01" required placeholder="Rate ₹" value={l.unit_rate} onChange={(e) => {
                  const next = [...quoteModal.lineItems];
                  next[idx] = { ...next[idx], unit_rate: e.target.value };
                  setQuoteModal((p) => ({ ...p, lineItems: next }));
                }} />
                <input style={inputStyle} type="number" step="0.1" min="0" placeholder="GST %" value={l.gst_rate} onChange={(e) => {
                  const next = [...quoteModal.lineItems];
                  next[idx] = { ...next[idx], gst_rate: e.target.value };
                  setQuoteModal((p) => ({ ...p, lineItems: next }));
                }} />
                <div style={{ fontWeight: 700, textAlign: 'right' }}>{formatCurrencyINR((Number(l.qty) || 0) * (Number(l.unit_rate) || 0) * (1 + (Number(l.gst_rate) || 0) / 100))}</div>
              </div>
            ))}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <input style={inputStyle} type="number" min="0" placeholder="Delivery Days" value={quoteModal.deliveryDays} onChange={(e) => setQuoteModal((p) => ({ ...p, deliveryDays: Number(e.target.value) }))} />
              <input style={inputStyle} type="number" min="0" placeholder="Credit Days" value={quoteModal.creditDays} onChange={(e) => setQuoteModal((p) => ({ ...p, creditDays: Number(e.target.value) }))} />
              <input style={inputStyle} type="date" value={quoteModal.validTill} onChange={(e) => setQuoteModal((p) => ({ ...p, validTill: e.target.value }))} />
            </div>
            <textarea style={{ ...inputStyle, minHeight: 60 }} placeholder="Remarks / terms..." value={quoteModal.remarks} onChange={(e) => setQuoteModal((p) => ({ ...p, remarks: e.target.value }))} />
            <button type="submit" disabled={busy} style={{ ...btnBase, background: '#d97706', borderColor: '#d97706', color: '#fff' }}>Submit Official Quote</button>
          </form>
        </div>
      )}

      {/* Invoice Submit Modal */}
      {invModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 99 }} onClick={() => setInvModal(null)}>
          <form onClick={(e) => e.stopPropagation()} onSubmit={async (e) => {
            e.preventDefault();
            const res = await callAction({ action: 'submit_invoice', ...invModal });
            if (res) { notify(`Invoice submitted! Verification: ${res.match?.status || 'PENDING'}`); setInvModal(null); await loadPortalData(); }
          }} style={{ ...cardStyle, width: 'min(480px, 100%)', padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>Submit Invoice — {invModal.poNumber}</h3>
              <button type="button" style={btnBase} onClick={() => setInvModal(null)}><X size={14} /></button>
            </div>
            <input style={inputStyle} required placeholder="Invoice Number *" value={invModal.invoiceNumber} onChange={(e) => setInvModal((p) => ({ ...p, invoiceNumber: e.target.value }))} />
            <input style={inputStyle} type="date" required value={invModal.invoiceDate} onChange={(e) => setInvModal((p) => ({ ...p, invoiceDate: e.target.value }))} />
            <input style={inputStyle} type="number" step="0.01" required placeholder="Taxable Amount ₹ *" value={invModal.taxableAmount} onChange={(e) => setInvModal((p) => ({ ...p, taxableAmount: e.target.value }))} />
            <input style={inputStyle} type="number" step="0.01" required placeholder="GST Tax Amount ₹ *" value={invModal.taxAmount} onChange={(e) => setInvModal((p) => ({ ...p, taxAmount: e.target.value }))} />
            <div style={{ fontSize: 13, fontWeight: 700 }}>Total Bill: {formatCurrencyINR((Number(invModal.taxableAmount) || 0) + (Number(invModal.taxAmount) || 0))}</div>
            <textarea style={{ ...inputStyle, minHeight: 65 }} placeholder="Remarks / bank ref..." value={invModal.remarks} onChange={(e) => setInvModal((p) => ({ ...p, remarks: e.target.value }))} />
            <button type="submit" disabled={busy} style={{ ...btnBase, background: '#d97706', borderColor: '#d97706', color: '#fff' }}>Submit Invoice</button>
          </form>
        </div>
      )}
    </div>
  );
}
