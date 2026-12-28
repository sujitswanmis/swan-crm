'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Plus, History, Lock, Unlock, RefreshCw, CheckCircle2, AlertCircle,
  XCircle, Share2, Printer, RotateCcw, Building2, ShieldCheck, Languages,
  KeyRound, Mail, X
} from 'lucide-react';
import SearchableProductSelect from '@/components/common/SearchableProductSelect';
import { calculateWarrantyStatus } from '@/utils/warrantyUtils';

const COPY = {
  en: {
    portalTitle: 'Party Sale Portal',
    portalSub: 'Register retail customer sale & track approval status',
    tabNew: 'New Sale Entry',
    tabHistory: 'My Submitted Sales',
    customerSection: '1. Customer Details',
    machineSection: '2. Machine & Purchase Details',
    fullName: 'Customer Full Name',
    mobile1: 'Primary Mobile (10 Digits)',
    mobile2: 'Alternate Mobile',
    email: 'Email ID (Optional)',
    state: 'State',
    district: 'District',
    pinCode: 'PIN Code',
    block: 'Block / Tehsil',
    landmark: 'Landmark',
    address: 'Full Village / Delivery Address',
    product: 'Product Model',
    chassis: 'Chassis / Machine Serial No.',
    invoiceNo: 'Invoice / Bill No.',
    purchaseDate: 'Purchase Date (IST)',
    warrantyMonths: 'Warranty (Months)',
    invoiceFile: 'Invoice / Bill Photo (PDF/Img ≤100KB)',
    chassisFile: 'Chassis Plate Photo (≤100KB)',
    warrantyPreview: 'Live Warranty Preview',
    submitBtn: 'Submit Sale for Approval',
    submitting: 'Submitting...',
    clearDraft: 'Clear Draft',
    draftRestored: 'Unsaved draft restored from this device.',
    resubmitBanner: 'Fixing rejected submission — update details and resubmit.',
    receiptTitle: 'Sale Submitted Successfully!',
    receiptSub: 'Your entry is now Pending CRM Verification. Share this slip with the customer.',
    submitAnother: 'Submit Another Sale',
    shareWhatsApp: 'Share on WhatsApp',
    unlockTitle: 'My Submitted Sales (PIN Protected)',
    unlockSub: 'Enter your 4-digit PIN to view only your party’s submitted sales & approval status.',
    unlockBtn: 'Unlock Sales List',
    unlocking: 'Verifying...',
    forgotPin: 'Forgot PIN?',
    lockBtn: 'Lock',
    fixResubmit: 'Fix & Resubmit',
    shareWarranty: 'Share Warranty Slip',
    printSlip: 'Print Slip',
    noSales: 'No sales submitted yet.'
  },
  hi: {
    portalTitle: 'पार्टी सेल पोर्टल',
    portalSub: 'ग्राहक की मशीन बिक्री दर्ज करें और अप्रूवल स्टेटस देखें',
    tabNew: 'नई सेल दर्ज करें',
    tabHistory: 'मेरी भेजी गई सेल्स',
    customerSection: '1. ग्राहक की जानकारी',
    machineSection: '2. मशीन और बिल की जानकारी',
    fullName: 'ग्राहक का पूरा नाम',
    mobile1: 'मुख्य मोबाइल (10 अंक)',
    mobile2: 'दूसरा मोबाइल नंबर',
    email: 'ईमेल आईडी (वैकल्पिक)',
    state: 'राज्य (State)',
    district: 'जिला (District)',
    pinCode: 'पिन कोड',
    block: 'ब्लॉक / तहसील',
    landmark: 'नज़दीकी पहचान (Landmark)',
    address: 'पूरा गांव / डिलीवरी पता',
    product: 'मशीन / प्रोडक्ट मॉडल',
    chassis: 'चेसिस / मशीन सीरियल नंबर',
    invoiceNo: 'बिल / इनवॉइस नंबर',
    purchaseDate: 'खरीद तारीख (IST)',
    warrantyMonths: 'वारंटी (महीने)',
    invoiceFile: 'बिल की फोटो / PDF (≤100KB)',
    chassisFile: 'चेसिस प्लेट फोटो (≤100KB)',
    warrantyPreview: 'लाइव वारंटी स्थिति',
    submitBtn: 'अप्रूवल के लिए सेल भेजें',
    submitting: 'भेजा जा रहा है...',
    clearDraft: 'ड्राफ्ट साफ करें',
    draftRestored: 'आपका अधूरा ड्राफ्ट अपने आप वापस आ गया है।',
    resubmitBanner: 'रिजेक्ट हुई एंट्री सुधारकर दोबारा भेजें।',
    receiptTitle: 'सेल सफलतापूर्वक सबमिट हो गई!',
    receiptSub: 'यह एंट्री अब कंपनी टीम के अप्रूवल के लिए पेंडिंग है।',
    submitAnother: 'दूसरी सेल दर्ज करें',
    shareWhatsApp: 'WhatsApp पर शेयर करें',
    unlockTitle: 'मेरी भेजी गई सेल्स (PIN लॉक)',
    unlockSub: 'सिर्फ अपनी पार्टी की सेल्स लिस्ट और अप्रूवल स्टेटस देखने के लिए 4-अंकों का PIN डालें।',
    unlockBtn: 'लिस्ट खोलें',
    unlocking: 'चेक हो रहा है...',
    forgotPin: 'PIN भूल गए?',
    lockBtn: 'लॉक करें',
    fixResubmit: 'सुधारकर दोबारा भेजें',
    shareWarranty: 'वारंटी स्लिप भेजें',
    printSlip: 'प्रिंट स्लिप',
    noSales: 'अभी तक कोई सेल सबमिट नहीं हुई है।'
  }
};

function getTodayIST() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function formatIST(val) {
  if (!val) return '—';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return String(val).slice(0, 16);
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true
    }).format(d);
  } catch {
    return String(val).slice(0, 16);
  }
}

async function compressFileUnder100Kb(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      if (file.size > 100 * 1024) {
        reject(new Error(`Document exceeds 100KB (${Math.round(file.size / 1024)} KB). Upload a smaller file.`));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve({ dataUrl: reader.result, sizeKb: Math.round(file.size / 1024) });
      reader.onerror = reject;
      reader.readAsDataURL(file);
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        const max = 1000;
        if (w > max || h > max) {
          if (w > h) { h = Math.round((h * max) / w); w = max; }
          else { w = Math.round((w * max) / h); h = max; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        let quality = 0.8;
        let dataUrl = canvas.toDataURL('image/jpeg', quality);
        while (dataUrl.length * 0.75 > 100 * 1024 && quality > 0.15) {
          quality -= 0.1;
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        resolve({ dataUrl, sizeKb: Math.round((dataUrl.length * 0.75) / 1024) });
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

const emptyForm = () => ({
  full_name: '',
  mobile_1: '',
  mobile_2: '',
  email_1: '',
  state_name: 'Punjab',
  district_name: '',
  pin_code: '',
  block_area_name: '',
  landmark: '',
  full_address: '',
  product_id: '',
  product_name: '',
  warranty_months: 12,
  chassis_serial_number: '',
  purchase_invoice_no: '',
  purchase_date: getTodayIST(),
  invoice_document_url: '',
  invoice_file_name: '',
  invoice_size_kb: null,
  chassis_plate_photo_url: '',
  chassis_file_name: '',
  chassis_size_kb: null,
  resubmitted_from_id: ''
});

export default function PublicPartySaleForm() {
  const searchParams = useSearchParams();
  const token = searchParams?.get('t') || '';
  const draftKey = useMemo(() => `party_sale_draft_${token.slice(-18)}`, [token]);

  const [lang, setLang] = useState('en');
  const t = COPY[lang];

  const [loading, setLoading] = useState(true);
  const [portalError, setPortalError] = useState('');
  const [workspaceName, setWorkspaceName] = useState('');
  const [party, setParty] = useState(null);
  const [products, setProducts] = useState([]);
  const [districtsByState, setDistrictsByState] = useState({});

  const [activeTab, setActiveTab] = useState('new'); // 'new' | 'history'
  const [formData, setFormData] = useState(emptyForm);
  const [draftNotice, setDraftNotice] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [receipt, setReceipt] = useState(null);

  // PIN-locked history state
  const [pinInput, setPinInput] = useState('');
  const [unlockedPin, setUnlockedPin] = useState('');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [historyRows, setHistoryRows] = useState([]);
  const [historyFilter, setHistoryFilter] = useState('ALL');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotMessage, setForgotMessage] = useState('');

  // Load portal metadata
  useEffect(() => {
    if (!token) {
      setPortalError('Missing Party Sale link token. Please use the exact link shared by the company.');
      setLoading(false);
      return;
    }
    let alive = true;
    async function init() {
      setLoading(true);
      setPortalError('');
      try {
        const res = await fetch(`/api/public/party-sale?t=${encodeURIComponent(token)}`, { cache: 'no-store' });
        const data = await res.json();
        if (!alive) return;
        if (!res.ok || !data?.success) {
          setPortalError(data?.error || 'This link is invalid or inactive.');
          return;
        }
        setWorkspaceName(data.workspaceName || 'CRM');
        setParty(data.party);
        setProducts(Array.isArray(data.products) ? data.products : []);
        setDistrictsByState(data.districtsByState || {});

        // Restore offline draft
        try {
          const saved = localStorage.getItem(draftKey);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (parsed && typeof parsed === 'object' && (parsed.full_name || parsed.mobile_1 || parsed.product_name || parsed.chassis_serial_number)) {
              setFormData(prev => ({ ...prev, ...parsed }));
              setDraftNotice(true);
            }
          }
        } catch (_) {}
      } catch {
        if (alive) setPortalError('Network error loading Party Sale Portal. Please retry.');
      } finally {
        if (alive) setLoading(false);
      }
    }
    init();
    return () => { alive = false; };
  }, [token, draftKey]);

  // Auto-save form draft to localStorage (excluding large base64 attachments)
  useEffect(() => {
    if (!party || receipt) return;
    if (!formData.full_name && !formData.mobile_1 && !formData.product_name && !formData.chassis_serial_number) return;
    try {
      const { invoice_document_url, chassis_plate_photo_url, ...lightDraft } = formData;
      localStorage.setItem(draftKey, JSON.stringify(lightDraft));
    } catch (_) {}
  }, [formData, draftKey, party, receipt]);

  const states = useMemo(() => Object.keys(districtsByState).sort(), [districtsByState]);
  const districts = useMemo(() => districtsByState[formData.state_name] || [], [districtsByState, formData.state_name]);
  const warrantyPreview = useMemo(
    () => calculateWarrantyStatus(formData.purchase_date, formData.warranty_months),
    [formData.purchase_date, formData.warranty_months]
  );

  const handleSelectProduct = (prod) => {
    if (!prod) return;
    const isLeveller = /leveller|laser land/i.test(`${prod.category || ''} ${prod.name || ''}`);
    setFormData(prev => ({
      ...prev,
      product_id: prod.id || prod.sku || prod.name || '',
      product_name: prod.name || '',
      warranty_months: isLeveller ? 24 : 12
    }));
  };

  const handleUpload = async (e, kind) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormError('');
    try {
      const res = await compressFileUnder100Kb(file);
      if (kind === 'invoice') {
        setFormData(prev => ({ ...prev, invoice_document_url: res.dataUrl, invoice_file_name: file.name, invoice_size_kb: res.sizeKb }));
      } else {
        setFormData(prev => ({ ...prev, chassis_plate_photo_url: res.dataUrl, chassis_file_name: file.name, chassis_size_kb: res.sizeKb }));
      }
    } catch (err) {
      setFormError(err.message || 'File upload failed.');
    }
  };

  const clearDraft = () => {
    try { localStorage.removeItem(draftKey); } catch (_) {}
    setFormData(emptyForm());
    setDraftNotice(false);
    setFormError('');
  };

  const handleSubmitSale = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!formData.full_name.trim()) { setFormError('Customer Full Name is required.'); return; }
    if (!/^[6-9]\d{9}$/.test(formData.mobile_1.replace(/\D/g, ''))) { setFormError('Enter a valid 10-digit Indian mobile number.'); return; }
    if (!formData.product_name.trim()) { setFormError('Please select a Product Model.'); return; }

    setSubmitting(true);
    try {
      const res = await fetch('/api/public/party-sale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action: 'submit', data: formData })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFormError(data?.error || 'Could not submit sale.');
        return;
      }
      try { localStorage.removeItem(draftKey); } catch (_) {}
      setDraftNotice(false);
      setReceipt(data.submission);
      setFormData(emptyForm());
    } catch {
      setFormError('Network error submitting sale. Your draft is saved — please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const fetchHistory = async (pinToUse) => {
    setHistoryLoading(true);
    setHistoryError('');
    try {
      const res = await fetch('/api/public/party-sale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action: 'history', pin: pinToUse })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setHistoryError(data?.error || 'Invalid PIN.');
        if (res.status === 401 || res.status === 429) setUnlockedPin('');
        return;
      }
      setUnlockedPin(pinToUse);
      setHistoryRows(Array.isArray(data.submissions) ? data.submissions : []);
      setPinInput('');
    } catch {
      setHistoryError('Network error verifying PIN.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleUnlockHistory = (e) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(pinInput.trim())) {
      setHistoryError('Enter your 4-digit numeric PIN.');
      return;
    }
    fetchHistory(pinInput.trim());
  };

  const handleForgotPin = async () => {
    setForgotBusy(true);
    setForgotMessage('');
    setHistoryError('');
    try {
      const res = await fetch('/api/public/party-sale', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, action: 'forgot_pin' })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setHistoryError(data?.error || 'Could not process PIN reset request.');
        return;
      }
      setForgotMessage(data.message || 'PIN reset request sent.');
    } catch {
      setHistoryError('Network error. Please retry.');
    } finally {
      setForgotBusy(false);
    }
  };

  const handleFixAndResubmit = (row) => {
    if (!row?.resubmit_data) return;
    setFormData({ ...emptyForm(), ...row.resubmit_data, resubmitted_from_id: row.id });
    setReceipt(null);
    setFormError('');
    setActiveTab('new');
  };

  const shareSlipWhatsApp = (entry, approved = false) => {
    const text = approved
      ? `*${workspaceName} — Warranty Registration Slip*\n` +
        `Customer ID: ${entry.approved_customer_code}\n` +
        `Customer: ${entry.full_name}\n` +
        `Machine: ${entry.product_name || '-'}\n` +
        `Chassis No: ${entry.chassis_serial_number || '-'}\n` +
        `Purchase Date: ${entry.purchase_date || '-'}\n` +
        `Warranty: ${entry.warranty_months || 12} Months (Expiry: ${entry.warranty_info?.expiryDate || '-'})\n` +
        `Partner: ${party?.firm_name || ''}${party?.party_code ? ` [${party.party_code}]` : ''}`
      : `*${workspaceName} — Sale Submission Receipt*\n` +
        `Ref No: ${entry.submission_code}\n` +
        `Status: Pending CRM Verification\n` +
        `Customer: ${entry.full_name}\n` +
        `Machine: ${entry.product_name || '-'}\n` +
        `Chassis No: ${entry.chassis_serial_number || '-'}\n` +
        `Partner: ${party?.firm_name || ''}${party?.party_code ? ` [${party.party_code}]` : ''}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  const filteredHistory = useMemo(
    () => historyRows.filter(r => historyFilter === 'ALL' || r.status === historyFilter),
    [historyRows, historyFilter]
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center text-slate-600">
          <RefreshCw size={24} className="animate-spin mx-auto mb-2 text-blue-600" />
          <p className="text-sm font-medium">Loading Party Sale Portal...</p>
        </div>
      </div>
    );
  }

  if (portalError) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white border border-red-200 rounded-2xl shadow-sm p-6 max-w-md w-full text-center">
          <XCircle size={40} className="text-red-500 mx-auto mb-3" />
          <h1 className="text-lg font-extrabold text-slate-900 m-0">Link Unavailable</h1>
          <p className="text-sm text-slate-600 mt-2 mb-0">{portalError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100 py-4 px-3 sm:py-8 sm:px-4">
      <div className="max-w-3xl mx-auto flex flex-col gap-4">
        {/* Branded Header + Locked Party Identity */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <ShieldCheck size={24} />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 m-0">
                  {workspaceName} — {t.portalTitle}
                </h1>
                <p className="text-xs text-slate-500 m-0 mt-0.5">{t.portalSub}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setLang(prev => prev === 'en' ? 'hi' : 'en')}
              className="px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Languages size={14} />
              {lang === 'en' ? 'हिंदी' : 'English'}
            </button>
          </div>

          <div className="mt-4 p-3 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <Building2 size={16} className="text-blue-700 shrink-0" />
              <div>
                <strong className="text-sm text-slate-900 block leading-tight">{party?.firm_name}</strong>
                <span className="text-xs text-slate-600">
                  {[party?.party_code, party?.city_district].filter(Boolean).join(' · ')}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-md bg-blue-600 text-white text-[11px] font-bold">{party?.party_type}</span>
              {party?.our_company && (
                <span className="px-2 py-0.5 rounded-md bg-white border border-blue-200 text-blue-800 text-[11px] font-mono font-bold">{party.our_company}</span>
              )}
            </div>
          </div>

          {/* 2 Portal Tabs */}
          <div className="grid grid-cols-2 gap-2 mt-4">
            <button
              type="button"
              onClick={() => { setActiveTab('new'); }}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 border cursor-pointer transition ${
                activeTab === 'new' ? 'bg-blue-600 text-white border-blue-600 shadow-xs' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Plus size={15} />
              {t.tabNew}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 border cursor-pointer transition ${
                activeTab === 'history' ? 'bg-blue-600 text-white border-blue-600 shadow-xs' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {unlockedPin ? <Unlock size={15} /> : <Lock size={15} />}
              {t.tabHistory}
            </button>
          </div>
        </div>

        {/* TAB 1: NEW SALE ENTRY */}
        {activeTab === 'new' && (
          receipt ? (
            <div className="bg-white border border-emerald-200 rounded-2xl p-6 shadow-xs text-center">
              <CheckCircle2 size={46} className="text-emerald-600 mx-auto mb-2" />
              <h2 className="text-xl font-extrabold text-slate-900 m-0">{t.receiptTitle}</h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1 mb-4">{t.receiptSub}</p>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-left text-xs sm:text-sm grid grid-cols-2 gap-3 max-w-lg mx-auto">
                <div><span className="text-slate-500 block text-[11px]">Reference No.</span><strong className="font-mono text-blue-700">{receipt.submission_code}</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Status</span><strong className="text-amber-700">Pending Approval</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Customer</span><strong>{receipt.full_name}</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Mobile</span><strong className="tabular-nums">{receipt.mobile_masked}</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Machine</span><strong>{receipt.product_name}</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Chassis No.</span><strong className="font-mono">{receipt.chassis_serial_number || '—'}</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Purchase Date</span><strong>{receipt.purchase_date || '—'}</strong></div>
                <div><span className="text-slate-500 block text-[11px]">Est. Warranty Expiry</span><strong>{receipt.warranty_info?.expiryDate || '—'}</strong></div>
              </div>

              <div className="flex items-center justify-center gap-2.5 mt-5 flex-wrap print:hidden">
                <button
                  type="button"
                  onClick={() => shareSlipWhatsApp(receipt, false)}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 border-0 cursor-pointer"
                >
                  <Share2 size={15} />
                  {t.shareWhatsApp}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 border border-slate-300 cursor-pointer"
                >
                  <Printer size={15} />
                  {t.printSlip}
                </button>
                <button
                  type="button"
                  onClick={() => setReceipt(null)}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 border-0 cursor-pointer"
                >
                  <Plus size={15} />
                  {t.submitAnother}
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmitSale} className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-xs flex flex-col gap-5">
              {draftNotice && (
                <div className="px-3.5 py-2 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 text-xs flex items-center justify-between gap-2">
                  <span>{t.draftRestored}</span>
                  <button type="button" onClick={clearDraft} className="underline font-bold bg-transparent border-0 text-sky-800 cursor-pointer">{t.clearDraft}</button>
                </div>
              )}

              {formData.resubmitted_from_id && (
                <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-800 text-xs flex items-center justify-between gap-2">
                  <span>{t.resubmitBanner}</span>
                  <button type="button" onClick={clearDraft} className="p-0.5 bg-transparent border-0 text-amber-800 cursor-pointer"><X size={14} /></button>
                </div>
              )}

              {formError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs sm:text-sm flex items-center gap-2">
                  <AlertCircle size={16} className="shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {/* Section 1: Customer Details */}
              <div className="flex flex-col gap-3">
                <h2 className="text-sm font-extrabold text-blue-700 m-0 pb-1.5 border-b border-slate-200">{t.customerSection}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.fullName} <span className="text-red-500">*</span></label>
                    <input type="text" required value={formData.full_name} onChange={e => setFormData({ ...formData, full_name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 outline-none focus:border-blue-500" placeholder="e.g. Ramesh Singh" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.mobile1} <span className="text-red-500">*</span></label>
                    <input type="tel" required maxLength={10} value={formData.mobile_1} onChange={e => setFormData({ ...formData, mobile_1: e.target.value.replace(/\D/g, '') })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 tabular-nums outline-none focus:border-blue-500" placeholder="9876543210" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.mobile2}</label>
                    <input type="tel" maxLength={10} value={formData.mobile_2} onChange={e => setFormData({ ...formData, mobile_2: e.target.value.replace(/\D/g, '') })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 tabular-nums outline-none focus:border-blue-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.email}</label>
                    <input type="email" value={formData.email_1} onChange={e => setFormData({ ...formData, email_1: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 outline-none focus:border-blue-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.state}</label>
                    <select value={formData.state_name} onChange={e => setFormData({ ...formData, state_name: e.target.value, district_name: '' })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white outline-none focus:border-blue-500">
                      <option value="">Select State</option>
                      {states.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.district}</label>
                    <select value={formData.district_name} onChange={e => setFormData({ ...formData, district_name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white outline-none focus:border-blue-500">
                      <option value="">Select District</option>
                      {districts.map(dst => <option key={dst} value={dst}>{dst}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.pinCode}</label>
                    <input type="text" maxLength={6} value={formData.pin_code} onChange={e => setFormData({ ...formData, pin_code: e.target.value.replace(/\D/g, '') })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 tabular-nums outline-none focus:border-blue-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.block}</label>
                    <input type="text" value={formData.block_area_name} onChange={e => setFormData({ ...formData, block_area_name: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 outline-none focus:border-blue-500" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.landmark}</label>
                    <input type="text" value={formData.landmark} onChange={e => setFormData({ ...formData, landmark: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 outline-none focus:border-blue-500" />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.address}</label>
                    <textarea rows={2} value={formData.full_address} onChange={e => setFormData({ ...formData, full_address: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 outline-none focus:border-blue-500" />
                  </div>
                </div>
              </div>

              {/* Section 2: Machine & Purchase */}
              <div className="flex flex-col gap-3">
                <h2 className="text-sm font-extrabold text-amber-700 m-0 pb-1.5 border-b border-slate-200">{t.machineSection}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.product} <span className="text-red-500">*</span></label>
                    <SearchableProductSelect
                      products={products}
                      value={formData.product_name || formData.product_id}
                      onChange={handleSelectProduct}
                      placeholder="Search product model..."
                      showPrice={false}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.chassis}</label>
                    <input type="text" value={formData.chassis_serial_number} onChange={e => setFormData({ ...formData, chassis_serial_number: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono text-slate-900 outline-none focus:border-blue-500" placeholder="e.g. RT-7FT-2026-98124" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.invoiceNo}</label>
                    <input type="text" value={formData.purchase_invoice_no} onChange={e => setFormData({ ...formData, purchase_invoice_no: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 outline-none focus:border-blue-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.purchaseDate}</label>
                    <input type="date" value={formData.purchase_date} onChange={e => setFormData({ ...formData, purchase_date: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 outline-none focus:border-blue-500" />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.warrantyMonths}</label>
                    <input type="number" min={1} max={120} value={formData.warranty_months} onChange={e => setFormData({ ...formData, warranty_months: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 tabular-nums outline-none focus:border-blue-500" />
                  </div>
                  <div className="flex items-end">
                    <div className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-500">{t.warrantyPreview}:</span>
                      <span className="text-xs font-bold" style={{ color: warrantyPreview.color }}>
                        {warrantyPreview.expiryDate || '—'} ({warrantyPreview.label})
                      </span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.invoiceFile}</label>
                    <input type="file" accept="image/*,application/pdf" onChange={e => handleUpload(e, 'invoice')} className="w-full text-xs text-slate-600" />
                    {formData.invoice_size_kb && <span className="text-[11px] text-emerald-600 font-semibold">✓ {formData.invoice_file_name} ({formData.invoice_size_kb} KB)</span>}
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">{t.chassisFile}</label>
                    <input type="file" accept="image/*" onChange={e => handleUpload(e, 'chassis')} className="w-full text-xs text-slate-600" />
                    {formData.chassis_size_kb && <span className="text-[11px] text-emerald-600 font-semibold">✓ {formData.chassis_file_name} ({formData.chassis_size_kb} KB)</span>}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-200 flex-wrap">
                <button type="button" onClick={clearDraft} className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-semibold cursor-pointer">
                  {t.clearDraft}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold border-0 cursor-pointer disabled:opacity-60 inline-flex items-center gap-1.5"
                >
                  {submitting ? <RefreshCw size={15} className="animate-spin" /> : <Plus size={15} />}
                  {submitting ? t.submitting : t.submitBtn}
                </button>
              </div>
            </form>
          )
        )}

        {/* TAB 2: PIN-LOCKED MY SUBMITTED SALES */}
        {activeTab === 'history' && (
          !unlockedPin ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-xs text-center max-w-md mx-auto w-full">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto mb-3">
                <KeyRound size={24} />
              </div>
              <h2 className="text-base font-extrabold text-slate-900 m-0">{t.unlockTitle}</h2>
              <p className="text-xs text-slate-500 mt-1 mb-4">{t.unlockSub}</p>

              {historyError && (
                <div className="mb-3 px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">{historyError}</div>
              )}
              {forgotMessage && (
                <div className="mb-3 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-1.5 justify-center">
                  <Mail size={14} className="shrink-0" />
                  <span>{forgotMessage}</span>
                </div>
              )}

              <form onSubmit={handleUnlockHistory} className="flex flex-col gap-3">
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pinInput}
                  onChange={e => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="••••"
                  className="text-center text-2xl font-extrabold tracking-[0.5em] px-4 py-3 rounded-xl border border-slate-300 text-slate-900 outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={historyLoading}
                  className="py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-bold border-0 cursor-pointer disabled:opacity-60"
                >
                  {historyLoading ? t.unlocking : t.unlockBtn}
                </button>
              </form>

              <button
                type="button"
                disabled={forgotBusy}
                onClick={handleForgotPin}
                className="mt-4 text-xs font-bold text-blue-600 hover:underline bg-transparent border-0 cursor-pointer disabled:opacity-50"
              >
                {forgotBusy ? 'Sending...' : t.forgotPin}
              </button>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-xs flex flex-col gap-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  {['ALL', 'PENDING', 'APPROVED', 'REJECTED'].map(st => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setHistoryFilter(st)}
                      className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                        historyFilter === st ? 'bg-blue-600 text-white border-blue-600' : 'bg-slate-50 text-slate-600 border-slate-200'
                      }`}
                    >
                      {st} ({st === 'ALL' ? historyRows.length : historyRows.filter(r => r.status === st).length})
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fetchHistory(unlockedPin)}
                    disabled={historyLoading}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw size={12} className={historyLoading ? 'animate-spin' : ''} />
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={() => { setUnlockedPin(''); setHistoryRows([]); setPinInput(''); }}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-red-600 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Lock size={12} />
                    {t.lockBtn}
                  </button>
                </div>
              </div>

              {filteredHistory.length === 0 ? (
                <div className="py-10 text-center text-slate-500 text-sm">{t.noSales}</div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {filteredHistory.map(row => (
                    <div key={row.id} className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/50 flex flex-col gap-2">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold text-blue-700">{row.submission_code}</span>
                            {row.approved_customer_code && (
                              <span className="font-mono text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                                {row.approved_customer_code}
                              </span>
                            )}
                          </div>
                          <strong className="text-sm text-slate-900 block mt-0.5">{row.full_name}</strong>
                          <span className="text-xs text-slate-500 tabular-nums">{row.mobile_masked} · {[row.district_name, row.state_name].filter(Boolean).join(', ')}</span>
                        </div>
                        <span className={`px-2 py-0.5 rounded-md text-xs font-bold border ${
                          row.status === 'APPROVED' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : row.status === 'REJECTED' ? 'bg-red-50 text-red-700 border-red-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}>
                          {row.status}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 flex items-center gap-x-4 gap-y-1 flex-wrap">
                        <span><strong>Machine:</strong> {row.product_name || '—'}</span>
                        <span className="font-mono"><strong>SN:</strong> {row.chassis_serial_number || '—'}</span>
                        <span><strong>Date:</strong> {row.purchase_date || '—'}</span>
                        <span><strong>Submitted:</strong> {formatIST(row.created_at)}</span>
                      </div>

                      {row.status === 'REJECTED' && row.rejection_reason && (
                        <div className="px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                          <strong>Reason:</strong> {row.rejection_reason}
                        </div>
                      )}

                      <div className="flex items-center gap-2 flex-wrap">
                        {row.status === 'APPROVED' && (
                          <button
                            type="button"
                            onClick={() => shareSlipWhatsApp(row, true)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1 border-0 cursor-pointer"
                          >
                            <Share2 size={13} />
                            {t.shareWarranty}
                          </button>
                        )}
                        {row.status === 'REJECTED' && row.resubmit_data && (
                          <button
                            type="button"
                            onClick={() => handleFixAndResubmit(row)}
                            className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1 border-0 cursor-pointer"
                          >
                            <RotateCcw size={13} />
                            {t.fixResubmit}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
}
