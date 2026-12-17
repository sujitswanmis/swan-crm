/**
 * SPC Workspace — Compliance, Contracts & Renewal Vault + Company Assets Engine
 * Pure IST (Asia/Kolkata, UTC+5:30) expiry evaluation & classification helpers.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

export const LICENSE_CATEGORIES = [
  'GST Registration',
  'MSME Udyam Certificate',
  'Shop & Establishment Registration',
  'Factory License',
  'Fire Safety NOC',
  'Pollution Control NOC',
  'FSSAI License',
  'ISO Certification',
  'Trade License',
  'Municipal License',
  'Import Export Code (IEC)',
  'Digital Signature (DSC)',
  'PF Registration',
  'ESIC Registration',
  'Labour License',
  'Professional Tax (PT)',
  'PAN Registration',
  'TAN Registration',
  'ROC Annual Filing',
  'Trademark Registration',
  'Weights & Measures License',
  'Vehicle RC',
  'Vehicle Permit',
  'Vehicle PUC',
  'Vehicle Fitness Certificate',
  'Other Statutory Compliance',
];

export const CONTRACT_CATEGORIES = [
  'Office Rent',
  'Godown Rent',
  'Lease Agreement',
  'Fire Insurance',
  'Stock Insurance',
  'Office Insurance',
  'Vehicle Insurance',
  'Commercial Insurance',
  'Group Health Insurance',
  'Staff Insurance',
  'AC AMC',
  'Lift AMC',
  'Generator AMC',
  'CCTV AMC',
  'IT AMC',
  'RO Water AMC',
  'Software Subscription',
  'Cloud Hosting',
  'Domain Name',
  'SSL Certificate',
  'Internet Leased Line',
  'Vendor Agreement',
  'Supplier Agreement',
  'Dealer Agreement',
  'Distributor Agreement',
  'NDA',
  'Legal Contract',
  'Logistics Agreement',
  'Security Contract',
  'Manpower Contract',
  'Other Contract',
];

export const ASSET_CATEGORIES = [
  'Laptop',
  'Desktop',
  'Monitor',
  'Keyboard',
  'Mouse',
  'Mouse Pad',
  'Laptop Bag',
  'Laptop Stand',
  'Extension Board',
  'Headset',
  'Webcam',
  'Speaker',
  'Microphone',
  'Docking Station',
  'External Hard Drive',
  'Pendrive',
  'Power Bank',
  'Mobile Phone',
  'Tablet',
  'Corporate SIM Card',
  'Desk Phone',
  'Printer',
  'Scanner',
  'Barcode Printer',
  'Biometric Device',
  'POS Machine',
  'Cash Counting Machine',
  'Paper Shredder',
  'Laminator',
  'Stapler',
  'Hole Punch',
  'Calculator',
  'CCTV Camera',
  'Networking Router',
  'Server',
  'UPS',
  'Inverter',
  'Projector',
  'Television',
  'Car',
  'Bike',
  'Commercial Vehicle',
  'GPS Tracker',
  'Machinery',
  'Plant Equipment',
  'Generator',
  'Forklift',
  'Weighing Scale',
  'Office Furniture',
  'Air Conditioner',
  'Air Purifier',
  'Water Dispenser',
  'Refrigerator',
  'Fire Extinguisher',
  'Safety Gear',
  'Tools',
  'Field Kit',
  'Access Card',
  'Office Keys',
  'Employee ID Card',
  'Other Company Asset',
];

export function mergeCategoryLists(defaults = [], custom = [], records = [], field = 'category', tailItem = '') {
  const seen = new Set();
  const body = [];
  let hasTail = false;
  const pushVal = (raw) => {
    const v = String(raw || '').trim();
    if (!v) return;
    if (tailItem && v.toLowerCase() === tailItem.toLowerCase()) {
      hasTail = true;
      return;
    }
    const key = v.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    body.push(v);
  };
  for (const d of defaults || []) pushVal(d);
  for (const c of custom || []) pushVal(c);
  for (const r of records || []) pushVal(r?.[field]);
  if (hasTail || (tailItem && (defaults || []).includes(tailItem))) body.push(tailItem);
  return body;
}

export const ASSET_STATUS_OPTIONS = [
  { value: 'AVAILABLE', label: 'Available (In Pool)', shortLabel: 'AVAILABLE', bg: '#dcfce7', color: '#15803d', simOnly: false },
  { value: 'ASSIGNED', label: 'Assigned', shortLabel: 'ASSIGNED', bg: '#dbeafe', color: '#1d4ed8', simOnly: false },
  { value: 'ACTIVE', label: 'Active', shortLabel: 'ACTIVE', bg: '#d1fae5', color: '#047857', simOnly: true },
  { value: 'INACTIVE', label: 'InActive', shortLabel: 'INACTIVE', bg: '#e2e8f0', color: '#334155', simOnly: true },
  { value: 'HOLD', label: 'Hold', shortLabel: 'HOLD', bg: '#ffedd5', color: '#c2410c', simOnly: true },
  { value: 'SAFE_CUSTODY', label: 'Safe Custody', shortLabel: 'SAFE CUSTODY', bg: '#e0f2fe', color: '#0369a1', simOnly: true },
  { value: 'IN_REPAIR', label: 'In Repair', shortLabel: 'IN REPAIR', bg: '#fef3c7', color: '#b45309', simOnly: false },
  { value: 'DEREGISTERED', label: 'DeRegistered', shortLabel: 'DEREGISTERED', bg: '#f3e8ff', color: '#6b21a8', simOnly: true },
  { value: 'RETIRED', label: 'Retired', shortLabel: 'RETIRED', bg: '#f1f5f9', color: '#475569', simOnly: false },
  { value: 'LOST', label: 'Lost', shortLabel: 'LOST', bg: '#fee2e2', color: '#b91c1c', simOnly: false },
];

export const ALL_ASSET_STATUS_VALUES = ASSET_STATUS_OPTIONS.map((s) => s.value);

export function getAssetStatusMeta(status) {
  return ASSET_STATUS_OPTIONS.find((s) => s.value === status) || ASSET_STATUS_OPTIONS[0];
}

export const COMMON_ACCESSORIES = [
  'Charger / Adapter',
  'Laptop Bag / Sleeve',
  'Mouse / Keyboard',
  'SIM Card / Tray Pin',
  'Vehicle RC Copy',
  'Vehicle Keys (2 Sets)',
  'Helmet / Toolkit',
  'Original Box / Manual',
];

export function getISTTodayISO(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: IST_TIMEZONE }).format(date);
  } catch {
    return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  }
}

export function formatISTDate(val) {
  if (!val) return '—';
  try {
    const str = String(val).trim();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T00:00:00+05:30`) : new Date(str);
    if (Number.isNaN(d.getTime())) return str;
    return d.toLocaleDateString('en-IN', {
      timeZone: IST_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return String(val);
  }
}

export function formatISTDateTime(val) {
  if (!val) return '—';
  try {
    const str = String(val).trim();
    const d = /^\d{4}-\d{2}-\d{2}$/.test(str) ? new Date(`${str}T00:00:00+05:30`) : new Date(str);
    if (Number.isNaN(d.getTime())) return str;
    const datePart = d.toLocaleDateString('en-IN', {
      timeZone: IST_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const timePart = d.toLocaleTimeString('en-IN', {
      timeZone: IST_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    return `${datePart}, ${timePart} IST`;
  } catch {
    return String(val);
  }
}

export function formatINR(amount, decimals = 0) {
  const n = Number(amount || 0);
  const safe = Number.isFinite(n) ? n : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

/**
 * Difference in calendar days (IST) between target YYYY-MM-DD and today IST.
 * Positive = days remaining; 0 = expires today; Negative = overdue by N days.
 */
export function daysUntilIST(dateStr, referenceIso = null) {
  if (!dateStr) return null;
  const cleanTarget = String(dateStr).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanTarget)) return null;
  const todayIso = referenceIso || getISTTodayISO();
  const targetMs = Date.parse(`${cleanTarget}T00:00:00+05:30`);
  const todayMs = Date.parse(`${todayIso}T00:00:00+05:30`);
  if (!Number.isFinite(targetMs) || !Number.isFinite(todayMs)) return null;
  return Math.round((targetMs - todayMs) / 86400000);
}

/**
 * Traffic-light compliance health classification (IST)
 */
export function evaluateExpiryHealth(expiryDate, workflowStatus = 'ACTIVE', referenceIso = null) {
  if (workflowStatus === 'ARCHIVED') {
    return { tier: 'ARCHIVED', label: 'Archived', daysLeft: null, bg: '#f1f5f9', color: '#475569', border: '#cbd5e1' };
  }
  const daysLeft = daysUntilIST(expiryDate, referenceIso);
  if (daysLeft === null) {
    return { tier: 'PERPETUAL', label: 'No Expiry', daysLeft: null, bg: '#ecfdf5', color: '#065f46', border: '#a7f3d0' };
  }
  if (daysLeft < 0) {
    return {
      tier: 'EXPIRED',
      label: `Expired ${Math.abs(daysLeft)}d ago`,
      daysLeft,
      bg: '#fef2f2',
      color: '#b91c1c',
      border: '#fecaca',
    };
  }
  if (daysLeft <= 15) {
    return {
      tier: 'CRITICAL',
      label: daysLeft === 0 ? 'Expires Today' : `Due in ${daysLeft}d`,
      daysLeft,
      bg: '#fff7ed',
      color: '#c2410c',
      border: '#fed7aa',
    };
  }
  if (daysLeft <= 60) {
    return {
      tier: 'UPCOMING',
      label: `Due in ${daysLeft}d`,
      daysLeft,
      bg: '#fefce8',
      color: '#a16207',
      border: '#fef08a',
    };
  }
  return {
    tier: 'HEALTHY',
    label: `${daysLeft}d left`,
    daysLeft,
    bg: '#ecfdf5',
    color: '#047857',
    border: '#a7f3d0',
  };
}

/**
 * Determine if an item should fire a reminder stage today (60D / 30D / 15D / 7D / 1D / EXPIRED)
 */
export function resolveAlertTriggerStage(expiryDate, reminderDays = [60, 30, 15, 7, 1], referenceIso = null) {
  const daysLeft = daysUntilIST(expiryDate, referenceIso);
  if (daysLeft === null) return null;
  if (daysLeft < 0) return 'EXPIRED';
  const configured = new Set((reminderDays || [60, 30, 15, 7, 1]).map((d) => Number(d)));
  if (daysLeft <= 1 && configured.has(1)) return '1D';
  if (daysLeft <= 7 && configured.has(7)) return '7D';
  if (daysLeft <= 15 && configured.has(15)) return '15D';
  if (daysLeft <= 30 && configured.has(30)) return '30D';
  if (daysLeft <= 60 && configured.has(60)) return '60D';
  return null;
}

/**
 * Compute suggested next expiry date for 1-Click Renew
 */
export function suggestNextExpiryISO(currentExpiry, frequency = 'ANNUAL') {
  const baseStr = /^\d{4}-\d{2}-\d{2}$/.test(String(currentExpiry || '').slice(0, 10))
    ? String(currentExpiry).slice(0, 10)
    : getISTTodayISO();
  const [y, m, d] = baseStr.split('-').map((x) => parseInt(x, 10));
  const months = { MONTHLY: 1, QUARTERLY: 3, HALF_YEARLY: 6, ANNUAL: 12, BIENNIAL: 24, TRIENNIAL: 36 }[frequency];
  if (!months) return '';
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

export function complianceMilestones(item) {
  if (!isContractKind(item.record_kind)) return [];
  const dates = [['Lock-in', item.lock_in_date], ['Escalation', item.escalation_date]];
  const notice = Number(item.notice_period_days);
  if (item.expiry_date && notice > 0) {
    const start = Date.parse(`${item.expiry_date}T00:00:00+05:30`);
    if (Number.isFinite(start)) dates.push(['Notice deadline', new Intl.DateTimeFormat('en-CA', {
      timeZone: IST_TIMEZONE,
    }).format(new Date(start - notice * 86400000))]);
  }
  return dates.filter(([, date]) => date && (!item.issue_date || date >= item.issue_date));
}

export function invoiceAmounts(billAmount, paidAmount) {
  const cents = (amount) => {
    const value = Number(amount || 0);
    if (!Number.isFinite(value) || value < 0 || !Number.isSafeInteger(Math.round(value * 100)) ||
        Math.abs(value * 100 - Math.round(value * 100)) > 0.0001) {
      throw new Error('Use a non-negative amount with at most two decimal places.');
    }
    return Math.round(value * 100);
  };
  const bill = cents(billAmount), paid = cents(paidAmount);
  if (paid > bill) throw new Error('Payment cannot exceed the outstanding balance.');
  return { bill: bill / 100, paid: paid / 100, outstanding: (bill - paid) / 100 };
}

export function isContractKind(kind) {
  return ['CONTRACT', 'INSURANCE', 'SUBSCRIPTION', 'RENT_LEASE', 'AMC'].includes(String(kind || '').toUpperCase());
}

/**
 * Category-aware dynamic form profile for Company Assets Register & Custody
 */
export function getAssetCategoryFormProfile(category = '') {
  const cat = String(category || '').trim();
  const c = cat.toLowerCase();
  const base = {
    badge: 'Standard IT / Company Equipment',
    nameLabel: 'Asset Name *',
    namePlaceholder: 'e.g. Dell Latitude 5440',
    showBrand: true,
    brandLabel: 'Brand / Model',
    brandPlaceholder: 'e.g. Dell Latitude 5440',
    showSerial: true,
    serialLabel: 'Serial No / Service Tag',
    serialPlaceholder: 'e.g. SN-8X92K1',
    showRegNo: false,
    requireRegNo: false,
    regLabel: 'Vehicle Reg No',
    regPlaceholder: 'e.g. PB10AB1234',
    showLocation: true,
    locationLabel: 'Desk / Room / Location',
    locationPlaceholder: 'e.g. Floor 2 · Bay A',
    showVendorInvoice: true,
    vendorLabel: 'Vendor Name',
    vendorPlaceholder: 'e.g. Authorised Dealer',
    invoiceLabel: 'Invoice / Bill Number',
    showCost: true,
    costLabel: 'Purchase Cost (₹)',
    valueLabel: 'Current Depreciated Value (₹)',
    showWarranty: true,
    warrantyLabel: 'Warranty Expiry',
    showInsurance: false,
    insuranceLabel: 'Insurance Expiry',
    showService: true,
    serviceLabel: 'Next Service / AMC Due',
    notesPlaceholder: 'Specs, configuration, or condition notes...',
    recommendedAccessories: ['Charger / Adapter', 'Original Box / Manual'],
  };

  if (['laptop', 'desktop', 'monitor', 'docking station', 'external hard drive', 'pendrive', 'laptop / desktop'].includes(c)) {
    return {
      ...base,
      badge: `${cat} · Tracks Service Tag, Warranty & Peripherals`,
      namePlaceholder: c === 'desktop' ? 'e.g. HP ProDesk i5 PC' : c === 'monitor' ? 'e.g. Dell 24-inch IPS Monitor' : 'e.g. Dell Latitude 5440 / MacBook Air M3',
      brandPlaceholder: 'e.g. Dell / HP / Lenovo · Specs',
      serialLabel: 'Serial No / Service Tag',
      serialPlaceholder: 'e.g. 5CG3192XYZ',
      recommendedAccessories: ['Charger / Adapter', 'Laptop Bag / Sleeve', 'Mouse / Keyboard', 'Original Box / Manual'],
    };
  }
  if (['keyboard', 'mouse', 'mouse pad', 'laptop bag', 'laptop stand', 'extension board', 'headset', 'webcam', 'speaker', 'microphone', 'power bank'].includes(c)) {
    return {
      ...base,
      badge: `${cat} · IT Peripheral / Desk Accessory`,
      namePlaceholder: `e.g. Logitech ${cat}`,
      brandPlaceholder: 'e.g. Logitech / Dell / Portronics',
      serialLabel: 'Serial No / Model Code',
      serialPlaceholder: 'e.g. SN-2026-01 (if any)',
      showService: false,
      recommendedAccessories: ['Original Box / Manual'],
    };
  }
  if (['stapler', 'hole punch', 'calculator', 'laminator'].includes(c)) {
    return {
      ...base,
      badge: `${cat} · Office Desk Utility`,
      namePlaceholder: `e.g. Kangaroo ${cat}`,
      brandPlaceholder: 'e.g. Kangaroo / Casio',
      serialLabel: 'Serial / Asset Code (Optional)',
      showWarranty: c === 'calculator' || c === 'laminator',
      showService: false,
      recommendedAccessories: [],
    };
  }
  if (['mobile phone', 'tablet', 'mobile phone / tablet'].includes(c)) {
    return {
      ...base,
      badge: `${cat} · Tracks IMEI, Warranty & Charger Kit`,
      namePlaceholder: c === 'tablet' ? 'e.g. Apple iPad / Samsung Tab' : 'e.g. Samsung Galaxy A55',
      brandPlaceholder: 'e.g. Samsung A55 · 8GB / 128GB',
      serialLabel: 'IMEI / Serial No',
      serialPlaceholder: 'e.g. 358912091234567',
      showService: false,
      recommendedAccessories: ['Charger / Adapter', 'SIM Card / Tray Pin', 'Original Box / Manual'],
    };
  }
  if (c === 'corporate sim card') {
    return {
      ...base,
      isSim: true,
      badge: 'Telecom SIM · Tracks Mobile No / ICCID, Operator Plan & Recharge Validity',
      nameLabel: 'SIM Label / Connection Name *',
      namePlaceholder: 'e.g. Field Sales SIM — 98765 XXXXX',
      brandLabel: 'Operator & Plan',
      brandPlaceholder: 'e.g. Jio Business ₹399 / Airtel Postpaid',
      serialLabel: 'Mobile Number / SIM ICCID',
      serialPlaceholder: 'e.g. 9876543210 / 8991000...',
      showLocation: false,
      vendorLabel: 'Telecom Provider / Circle',
      vendorPlaceholder: 'e.g. Bharti Airtel / Punjab Circle',
      invoiceLabel: 'Account / CUG Ref No',
      costLabel: 'Activation / Deposit (₹)',
      valueLabel: 'Monthly Plan Value (₹)',
      showWarranty: false,
      showInsurance: false,
      showService: true,
      serviceLabel: 'Plan / Recharge Validity Due',
      notesPlaceholder: 'e.g. CUG group, data limit, roaming/ISD status...',
      recommendedAccessories: ['SIM Card / Tray Pin', 'Original Box / Manual'],
    };
  }
  if (['car', 'bike', 'commercial vehicle', 'vehicle (car / bike / commercial)'].includes(c)) {
    return {
      ...base,
      badge: `${cat} · Tracks Registration No, Insurance, Service & Chassis`,
      namePlaceholder: c === 'bike' ? 'e.g. Hero Splendor Plus' : c === 'commercial vehicle' ? 'e.g. Tata Ace Gold' : 'e.g. Maruti Dzire VXI',
      brandLabel: 'Make / Model / Fuel',
      brandPlaceholder: 'e.g. Maruti Dzire VXI · Petrol',
      serialLabel: 'Chassis / Engine No',
      serialPlaceholder: 'e.g. MA3EJKD1S00...',
      showRegNo: true,
      requireRegNo: true,
      regLabel: 'Vehicle Reg No *',
      regPlaceholder: 'e.g. PB10AB1234',
      locationLabel: 'Assigned Hub / Parking',
      locationPlaceholder: 'e.g. Head Office Gate 2',
      showWarranty: true,
      showInsurance: true,
      insuranceLabel: 'Vehicle Insurance Expiry',
      showService: true,
      serviceLabel: 'Next Servicing / PUC Due',
      notesPlaceholder: 'e.g. PUC expiry, Fastag ID, permit validity...',
      recommendedAccessories: ['Vehicle RC Copy', 'Vehicle Keys (2 Sets)', 'Helmet / Toolkit'],
    };
  }
  if (['machinery', 'plant equipment', 'generator', 'forklift', 'weighing scale', 'machinery / plant equipment'].includes(c)) {
    return {
      ...base,
      badge: `${cat} · Tracks Machine Code, Warranty, Insurance & Preventive AMC`,
      namePlaceholder: 'e.g. CNC Lathe / Air Compressor / DG Set',
      brandLabel: 'Manufacturer / Model / Capacity',
      brandPlaceholder: 'e.g. Kirloskar 62.5 kVA',
      serialLabel: 'Machine Serial / Plate No',
      serialPlaceholder: 'e.g. KRL-2026-441',
      locationLabel: 'Plant / Bay / Floor',
      locationPlaceholder: 'e.g. Plant 1 · Line 3',
      showWarranty: true,
      showInsurance: true,
      insuranceLabel: 'Machinery Insurance Expiry',
      showService: true,
      serviceLabel: 'Next Preventive / AMC Due',
      recommendedAccessories: ['Original Box / Manual'],
    };
  }
  if (
    ['printer', 'scanner', 'barcode printer', 'biometric device', 'pos machine', 'cash counting machine', 'paper shredder', 'cctv camera', 'networking router', 'server', 'ups', 'inverter', 'projector', 'television', 'desk phone', 'printer / scanner / biometric', 'cctv / networking / server'].includes(c)
  ) {
    return {
      ...base,
      badge: `${cat} · Tracks Serial / MAC, Room Location & AMC`,
      namePlaceholder: c.includes('cctv') || c.includes('router') || c.includes('server') ? 'e.g. Hikvision NVR / Cisco Router' : `e.g. ${cat}`,
      serialLabel: 'Serial No / MAC / IP',
      serialPlaceholder: 'e.g. SN-9921 / AA:BB:CC:11:22',
      locationLabel: 'Floor / Room / Rack',
      locationPlaceholder: 'e.g. Server Room · Rack 1',
      showWarranty: true,
      showInsurance: false,
      showService: true,
      serviceLabel: 'Next AMC / Service Due',
      recommendedAccessories: ['Charger / Adapter', 'Original Box / Manual'],
    };
  }
  if (['office furniture', 'air conditioner', 'air purifier', 'water dispenser', 'refrigerator', 'office furniture & ac'].includes(c)) {
    return {
      ...base,
      badge: `${cat} · Tracks Cabin/Room, Warranty & Servicing`,
      namePlaceholder: c.includes('air conditioner') ? 'e.g. Daikin 1.5T Split AC' : `e.g. ${cat}`,
      brandPlaceholder: 'e.g. Daikin / Godrej / Blue Star',
      serialLabel: 'Serial No (if applicable)',
      serialPlaceholder: 'e.g. SN-99102',
      locationLabel: 'Room / Cabin / Floor',
      locationPlaceholder: 'e.g. Director Cabin · Floor 1',
      showWarranty: true,
      showInsurance: false,
      showService: true,
      serviceLabel: 'Next Service / Maintenance Due',
      recommendedAccessories: ['Original Box / Manual'],
    };
  }
  if (['tools', 'field kit', 'safety gear', 'fire extinguisher', 'gps tracker', 'tools / field kit'].includes(c)) {
    return {
      ...base,
      badge: `${cat} · Tracks Kit ID, Inspection & Accessories`,
      namePlaceholder: `e.g. ${cat}`,
      serialLabel: 'Serial / Kit Code',
      serialPlaceholder: 'e.g. KIT-402',
      locationLabel: 'Store / Assigned Van',
      showWarranty: true,
      showInsurance: false,
      showService: true,
      serviceLabel: c === 'fire extinguisher' ? 'Refill / Inspection Due' : 'Calibration / Inspection Due',
      recommendedAccessories: ['Helmet / Toolkit', 'Original Box / Manual'],
    };
  }
  if (['access card', 'office keys', 'employee id card', 'access card / keys / id'].includes(c)) {
    return {
      ...base,
      badge: `${cat} · Tracks Card UID / Key Code & Gate Access Zone`,
      nameLabel: 'Card / Key Name *',
      namePlaceholder: 'e.g. Main Gate RFID Card / Godown Key Set',
      brandLabel: 'Access Type / Zone',
      brandPlaceholder: 'e.g. RFID Biometric · All Floors',
      serialLabel: 'Card UID / Key Code',
      serialPlaceholder: 'e.g. RFID-00412 / KEY-B2',
      locationLabel: 'Door / Gate / Lock Location',
      locationPlaceholder: 'e.g. Main Office Gate & Vault',
      showVendorInvoice: false,
      showCost: false,
      showWarranty: false,
      showInsurance: false,
      showService: false,
      notesPlaceholder: 'e.g. Duplicate keys count, restricted doors...',
      recommendedAccessories: [],
    };
  }
  return {
    ...base,
    badge: cat ? `${cat} · Company Asset` : 'General Company Asset',
    showInsurance: true,
  };
}

export function getPrioritizedAccessories(category = '') {
  const profile = getAssetCategoryFormProfile(category);
  const rec = new Set(profile.recommendedAccessories || []);
  const ordered = [...COMMON_ACCESSORIES].sort((a, b) => (rec.has(a) === rec.has(b) ? 0 : rec.has(a) ? -1 : 1));
  return { ordered, recommended: rec };
}

/**
 * Evaluate asset warranty, insurance, and scheduled service expiries in IST.
 * Excludes RETIRED / LOST / DEREGISTERED / INACTIVE / archived assets.
 */
export function collectAssetExpiryAlerts(assets = [], referenceIso = null) {
  const todayIso = referenceIso || getISTTodayISO();
  const out = [];
  const fields = [
    { key: 'warranty_expiry', kindLabel: 'Asset Warranty', stagePrefix: 'WARRANTY' },
    { key: 'insurance_expiry', kindLabel: 'Asset Insurance', stagePrefix: 'INSURANCE' },
    { key: 'next_service_due', kindLabel: 'Asset Service Due', stagePrefix: 'SERVICE' },
  ];

  for (const asset of assets || []) {
    if (!asset || asset.is_archived || ['RETIRED', 'LOST', 'DEREGISTERED', 'INACTIVE'].includes(asset.status)) continue;
    for (const f of fields) {
      const dt = asset[f.key];
      if (!dt) continue;
      const health = evaluateExpiryHealth(dt, 'ACTIVE', todayIso);
      if (health.daysLeft === null) continue;
      out.push({
        id: `${asset.id}:${f.key}`,
        asset_id: asset.id,
        asset_tag: asset.asset_tag,
        asset_name: asset.asset_name,
        branch_name: asset.branch_name || 'Head Office',
        owner_email: asset.assigned_email || null,
        owner_name: asset.assigned_emp_name || 'Asset Pool',
        kindLabel: f.kindLabel,
        fieldKey: f.key,
        title: `${asset.asset_tag} (${asset.asset_name}) — ${f.kindLabel}`,
        category: asset.asset_category || 'Company Asset',
        expiry_date: dt,
        workflow_status: asset.status,
        health,
      });
    }
  }
  return out;
}

export const SUPPORTED_REMINDER_STAGES = [60, 30, 15, 7, 1];

export function inferRecordKindFromCategory(category = '', mode = 'licenses') {
  const c = String(category || '').toLowerCase();
  if (mode === 'licenses') {
    if (/vehicle|\brc\b|permit|\bpuc\b|fitness/.test(c)) return 'VEHICLE_DOC';
    return 'LICENSE';
  }
  if (/software|cloud|domain|\bssl\b|leased line|hosting|subscription/.test(c)) return 'SUBSCRIPTION';
  if (/\brent\b|\blease\b/.test(c)) return 'RENT_LEASE';
  if (/insurance|health|stock/.test(c)) return 'INSURANCE';
  if (/\bamc\b/.test(c)) return 'AMC';
  return 'CONTRACT';
}

export function getCategoriesForRecordKind({
  recordKind = 'LICENSE',
  mode = 'licenses',
  customCategoriesByKind = {},
  customCategories = [],
  items = [],
} = {}) {
  const kind = String(recordKind || (mode === 'contracts' ? 'CONTRACT' : 'LICENSE')).toUpperCase();
  const basePool = mode === 'contracts' ? CONTRACT_CATEGORIES : LICENSE_CATEGORIES;
  const matchingDefaults = basePool.filter((cat) => inferRecordKindFromCategory(cat, mode) === kind);

  const scopedCustom = Array.isArray(customCategoriesByKind?.[kind]) ? customCategoriesByKind[kind] : [];
  const inferredLegacyCustom = (customCategories || []).filter(
    (cat) => inferRecordKindFromCategory(cat, mode) === kind
  );
  const matchingItemRows = (items || []).filter(
    (it) => String(it?.record_kind || '').toUpperCase() === kind
  );

  const tailItem =
    kind === 'CONTRACT'
      ? 'Other Contract'
      : kind === 'LICENSE'
        ? 'Other Statutory Compliance'
        : '';

  return mergeCategoryLists(
    matchingDefaults,
    [...scopedCustom, ...inferredLegacyCustom],
    matchingItemRows,
    'category',
    tailItem
  );
}

export function getComplianceItemFormProfile(recordKind = 'LICENSE', category = '') {
  const kind = String(recordKind || 'LICENSE').toUpperCase();
  const catLabel = String(category || '').trim();
  if (kind === 'SUBSCRIPTION') {
    return {
      badge: `${catLabel || 'Software / Domain Subscription'} · Tracks Account ID, Plan Cost & Renewal`,
      titleLabel: 'Software / Tool / Domain Name *',
      titlePlaceholder: 'e.g. Aisensy WhatsApp API / Google Workspace',
      refLabel: 'Account / Subscription ID / Domain',
      refPlaceholder: 'e.g. sub_live_9821 / newswan.in',
      partyField: 'counterparty_name',
      partyLabel: 'SaaS Vendor / Registrar',
      partyPlaceholder: 'e.g. Aisensy / AWS / GoDaddy',
      issueDateLabel: 'Activation / Billing Start Date',
      expiryDateLabel: 'Next Billing / Renewal Date (IST)',
      valueLabel: 'Current Plan Value (₹)',
      feeLabel: 'Next Renewal Estimate (₹)',
      showRentDates: false,
      lockInLabel: 'Lock-in Date',
      escalationLabel: 'Escalation Date',
      showNoticePeriod: false,
      notesPlaceholder: 'e.g. Admin billing email, user seats count, corporate card used...',
    };
  }
  if (kind === 'RENT_LEASE') {
    return {
      badge: `${catLabel || 'Rent / Lease Agreement'} · Tracks Landlord, Lock-in Date, Escalation & Notice`,
      titleLabel: 'Premises / Property Title *',
      titlePlaceholder: 'e.g. Raian Warehouse Rent Agreement',
      refLabel: 'Agreement / Deed Ref No',
      refPlaceholder: 'e.g. LEASE-NSMLR-2026-01',
      partyField: 'counterparty_name',
      partyLabel: 'Landlord / Lessor Name',
      partyPlaceholder: 'e.g. ABC Industrial Estates Pvt Ltd',
      issueDateLabel: 'Lease Start Date',
      expiryDateLabel: 'Lease Expiry / Renewal Date (IST)',
      valueLabel: 'Monthly Rent / Security Deposit (₹)',
      feeLabel: 'Escalated Renewal Value (₹)',
      showRentDates: true,
      lockInLabel: 'Lock-in End Date',
      escalationLabel: 'Rent Escalation Date',
      showNoticePeriod: true,
      notesPlaceholder: 'e.g. Security deposit amount, escalation % clause, meter terms...',
    };
  }
  if (kind === 'INSURANCE') {
    return {
      badge: `${catLabel || 'Insurance Policy'} · Tracks Policy Number, Insurer / TPA & Sum Insured`,
      titleLabel: 'Insurance Policy Title *',
      titlePlaceholder: 'e.g. Factory Fire & Stock Insurance',
      refLabel: 'Policy Number',
      refPlaceholder: 'e.g. POL/2026/0098123',
      partyField: 'counterparty_name',
      partyLabel: 'Insurer / TPA Name',
      partyPlaceholder: 'e.g. New India Assurance / HDFC Ergo',
      issueDateLabel: 'Policy Risk Start Date',
      expiryDateLabel: 'Policy Expiry Date (IST)',
      valueLabel: 'Sum Insured / Coverage (₹)',
      feeLabel: 'Renewal Premium Estimate (₹)',
      showRentDates: false,
      lockInLabel: 'Lock-in Date',
      escalationLabel: 'Escalation Date',
      showNoticePeriod: false,
      notesPlaceholder: 'e.g. Broker contact, covered plants, endorsement notes...',
    };
  }
  if (kind === 'AMC') {
    return {
      badge: `${catLabel || 'AMC Contract'} · Tracks Service Vendor, SLA Coverage & Renewal`,
      titleLabel: 'AMC Contract Title *',
      titlePlaceholder: 'e.g. Plant Chiller & AC Annual AMC',
      refLabel: 'AMC / PO Reference No',
      refPlaceholder: 'e.g. AMC-2026-045',
      partyField: 'counterparty_name',
      partyLabel: 'Service Vendor / OEM',
      partyPlaceholder: 'e.g. Voltas Commercial Service',
      issueDateLabel: 'AMC Start Date',
      expiryDateLabel: 'AMC Expiry Date (IST)',
      valueLabel: 'Annual AMC Value (₹)',
      feeLabel: 'Renewal Quote (₹)',
      showRentDates: false,
      lockInLabel: 'Lock-in Date',
      escalationLabel: 'Escalation Date',
      showNoticePeriod: true,
      notesPlaceholder: 'e.g. Preventive visit schedule, spare parts coverage...',
    };
  }
  if (kind === 'CONTRACT') {
    return {
      badge: `${catLabel || 'Contract / Agreement'} · Tracks Counterparty, Lock-in, Notice & Value`,
      titleLabel: 'Contract / Agreement Title *',
      titlePlaceholder: 'e.g. Raw Material Supplier Agreement',
      refLabel: 'Contract / Agreement Ref No',
      refPlaceholder: 'e.g. AGR-2026-019',
      partyField: 'counterparty_name',
      partyLabel: 'Counterparty / Vendor Name',
      partyPlaceholder: 'e.g. Tata Motors / Vendor Name',
      issueDateLabel: 'Effective / Start Date',
      expiryDateLabel: 'Contract Expiry / Renewal Date (IST)',
      valueLabel: 'Contract Value (₹)',
      feeLabel: 'Renewal Fee Estimate (₹)',
      showRentDates: true,
      lockInLabel: 'Lock-in Date (Contract)',
      escalationLabel: 'Rate Escalation Date',
      showNoticePeriod: true,
      notesPlaceholder: 'e.g. Payment terms, SLA penalty, termination notice...',
    };
  }
  if (kind === 'VEHICLE_DOC') {
    return {
      badge: `${catLabel || 'Vehicle Statutory Document'} · Tracks RC / Permit / PUC / Fitness Validity`,
      titleLabel: 'Vehicle & Document Title *',
      titlePlaceholder: 'e.g. PB10-XX-1234 — National Permit',
      refLabel: 'Vehicle Reg / Permit / PUC No',
      refPlaceholder: 'e.g. PB10AB1234 / NP-9981',
      partyField: 'issuing_authority',
      partyLabel: 'RTO / Testing Authority',
      partyPlaceholder: 'e.g. Ludhiana RTO / Authorised PUC',
      issueDateLabel: 'Issue / Inspection Date',
      expiryDateLabel: 'Validity / Expiry Date (IST)',
      valueLabel: 'Fee / Challan Coverage (₹)',
      feeLabel: 'Renewal Fee Estimate (₹)',
      showRentDates: false,
      lockInLabel: 'Lock-in Date',
      escalationLabel: 'Escalation Date',
      showNoticePeriod: false,
      notesPlaceholder: 'e.g. Driver details, chassis no, interstate permit details...',
    };
  }
  return {
    badge: `${catLabel || 'Statutory License / NOC'} · Tracks Registration No, Issuing Authority & Renewal`,
    titleLabel: 'License / Certificate Title *',
    titlePlaceholder: 'e.g. Factory Fire Safety NOC — Plant 1',
    refLabel: 'License / Registration No',
    refPlaceholder: 'e.g. NOC/FIRE/2026/114',
    partyField: 'issuing_authority',
    partyLabel: 'Issuing Authority / Dept',
    partyPlaceholder: 'e.g. Punjab Fire Services / PPCB',
    issueDateLabel: 'Issue / Grant Date',
    expiryDateLabel: 'Expiry / Renewal Date (IST)',
    valueLabel: 'Deposit / Coverage Value (₹)',
    feeLabel: 'Renewal Govt Fee Estimate (₹)',
    showRentDates: false,
    lockInLabel: 'Lock-in Date',
    escalationLabel: 'Escalation Date',
    showNoticePeriod: false,
    notesPlaceholder: 'e.g. Inspection remarks, portal login reference...',
  };
}

export function formatEmployeeDisplay(name = '', empCode = '', style = 'name_code') {
  const rawName = String(name || '').trim();
  const code = String(empCode || '').trim();
  if (!code) return rawName || '—';

  const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let cleanName = rawName
    .replace(new RegExp(`^(?:Emp\\s+)?\\[?${escaped}\\]?\\s*[-–|·:]\\s*`, 'i'), '')
    .replace(new RegExp(`(?:\\s*[-–|·:]\\s*|\\s*\\(\\s*)${escaped}\\s*\\)?$`, 'i'), '')
    .trim();

  if (!cleanName || cleanName.toLowerCase() === code.toLowerCase()) {
    return style === 'emp_code_name' ? `Emp ${code}` : code;
  }
  if (style === 'clean_name') return cleanName;
  if (style === 'code_name') return `${code} · ${cleanName}`;
  if (style === 'emp_code_name') return `Emp ${code} · ${cleanName}`;
  return `${cleanName} (${code})`;
}

export function parseCustodySignatureMeta(raw) {
  const str = String(raw || '').trim();
  if (!str) return null;
  if (str.startsWith('{')) {
    try {
      const obj = JSON.parse(str);
      return obj && typeof obj === 'object' ? obj : null;
    } catch {
      return null;
    }
  }
  return { photoPath: str };
}

export function extractLatestSignatureMetaFromLogs(logs = [], validIds = [], receiptMode = 'handover') {
  const targetMode = receiptMode === 'return' ? 'return' : 'handover';
  const stoppedAssets = new Set();
  let merged = {};
  for (const row of logs || []) {
    if (stoppedAssets.has(row.asset_id)) continue;
    const actionType = String(row.action_type || '').toUpperCase();
    const meta = row.handover_photo_path ? parseCustodySignatureMeta(row.handover_photo_path) : null;
    if (meta) {
      const metaMode = String(meta.mode || (actionType === 'RETURN' ? 'return' : 'handover')).toLowerCase();
      if (metaMode === targetMode) {
        merged = {
          mode: targetMode,
          issuerSignPath: merged.issuerSignPath || meta.issuerSignPath || '',
          issuerName: merged.issuerName || meta.issuerName || '',
          issuerSignedAt: merged.issuerSignedAt || meta.issuerSignedAt || '',
          employeeSignPath: merged.employeeSignPath || meta.employeeSignPath || '',
          employeeName: merged.employeeName || meta.employeeName || '',
          employeeSignedAt: merged.employeeSignedAt || meta.employeeSignedAt || '',
          photoPath: merged.photoPath || meta.photoPath || '',
        };
      }
    }
    const isBoundary = targetMode === 'return'
      ? (actionType === 'ISSUE' || actionType === 'TRANSFER')
      : (actionType === 'ISSUE' || actionType === 'TRANSFER' || actionType === 'RETURN' || actionType === 'RETIRE');
    if (isBoundary) {
      stoppedAssets.add(row.asset_id);
      if (stoppedAssets.size >= validIds.length) break;
    }
    if (merged.issuerSignPath && merged.employeeSignPath && merged.photoPath) break;
  }
  return merged;
}

// Never assign an ambiguous provider match to more than one Billable ID.
export function groupBillingSims(assets, accounts) {
  const normalize = value => String(value ?? '').trim().toLowerCase();
  const words = value => normalize(value).replace(/\b(vodafone|idea)\b/g, 'vi').split(/[^a-z0-9]+/).filter(Boolean);
  const providers = new Set(['airtel', 'vi', 'jio', 'bsnl', 'tata']);
  const candidates = accounts.filter(a => a.status !== 'CLOSED' && (!a.account_type || a.account_type === 'TELECOM_POSTPAID'));
  const groups = new Map(accounts.map(a => [a.id, []]));
  const unlinked = [];
  let total = 0;
  for (const sim of assets) {
    if (sim.is_archived || !/sim/i.test(sim.asset_category || '') || ['RETIRED','DEREGISTERED','INACTIVE','LOST'].includes(sim.status)) continue;
    total++;
    if (Object.hasOwn(sim, 'billing_match_id')) {
      const group = groups.get(sim.billing_match_id);
      (group || unlinked).push(sim);
      continue;
    }
    const fields = Object.entries(sim.custom_fields_json || {});
    const explicit = normalize(sim.billable_id || fields.find(([k]) => /^(billableid|billingaccountid)$/.test(normalize(k).replace(/[^a-z]/g, '')))?.[1]);
    const tokens = new Set(words([sim.asset_name, sim.brand_model, sim.vendor_name, sim.notes,
      ...fields.filter(([k]) => /operator|carrier|provider/i.test(k)).map(([, v]) => v)].join(' ')));
    let matches = candidates.filter(account => {
      if (explicit) return normalize(account.billable_id) === explicit;
      const hint = words(account.linked_sim_provider || account.provider_name);
      const brand = hint.find(token => providers.has(token));
      return brand ? tokens.has(brand) : hint.length > 0 && hint.every(token => tokens.has(token));
    });
    if (!explicit && matches.length > 1 && sim.branch_name) {
      matches = matches.filter(a => normalize(a.branch_name) === normalize(sim.branch_name));
    }
    if (matches.length === 1) groups.get(matches[0].id).push(sim);
    else unlinked.push(sim);
  }
  return { total, groups, unlinked };
}
