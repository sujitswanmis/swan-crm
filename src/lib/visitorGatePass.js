/**
 * Pure domain helpers for Visitor Management & Gate Pass (In/Out).
 * Zero React / Next / DB imports so safe on both server and client.
 */

export const VGP_IST_TZ = 'Asia/Kolkata';

export const VISITOR_TYPES = [
  'GUEST',
  'VENDOR',
  'CONTRACTOR',
  'INTERVIEW',
  'DELIVERY',
  'VIP',
  'GOVERNMENT',
  'OTHER',
];

export const EMP_PASS_TYPES = [
  { value: 'OFFICIAL', label: 'Official Work', defaultReturn: true },
  { value: 'PERSONAL', label: 'Personal Urgent', defaultReturn: true },
  { value: 'LUNCH_BREAK', label: 'Short / Lunch Break', defaultReturn: true },
  { value: 'MEDICAL', label: 'Medical', defaultReturn: true },
  { value: 'EARLY_EXIT', label: 'Early Exit / Half Day', defaultReturn: false },
  { value: 'OTHER', label: 'Other', defaultReturn: true },
];

export const PARTY_TYPES = [
  'VENDOR',
  'CUSTOMER',
  'BRANCH',
  'CONTRACTOR',
  'JOB_WORKER',
  'TRANSPORTER',
  'OTHER',
];

export const REF_DOC_TYPES = [
  'CHALLAN',
  'PO',
  'SO',
  'INVOICE',
  'JOB_WORK',
  'REPAIR',
  'SAMPLE',
  'TRANSFER',
  'OTHER',
];

export const MATERIAL_UNITS = ['Nos', 'Pcs', 'Kg', 'Gm', 'Ltr', 'Mtr', 'Box', 'Set', 'Roll', 'Bag', 'Pair', 'Drum'];

export const ITEM_CONDITIONS = ['GOOD', 'OK', 'USED', 'DAMAGED', 'FOR_REPAIR', 'SCRAP'];

export const DEFAULT_VGP_SETTINGS = {
  gates_json: [
    { name: 'Main Gate', branch_name: 'Head Office', type: 'ALL' },
    { name: 'Material Gate', branch_name: 'Head Office', type: 'MATERIAL' },
  ],
  visitor_prefix: 'VP',
  employee_prefix: 'EP',
  rgp_prefix: 'RGP',
  nrgp_prefix: 'NRGP',
  require_visitor_approval: true,
  require_employee_approval: true,
  require_rgp_approval: true,
  require_nrgp_approval: true,
  pass_validity_hours: 12,
  default_rgp_due_days: 7,
  id_proof_types_json: ['Aadhaar Card', 'Driving License', 'PAN Card', 'Voter ID', 'Passport', 'Company ID'],
  purposes_json: [
    'Business Meeting',
    'Vendor Visit',
    'Interview',
    'Client Visit',
    'Audit / Inspection',
    'Delivery / Pickup',
    'Maintenance / AMC',
    'Official Work',
    'Personal Urgent',
    'Medical',
  ],
  vehicle_types_json: ['Walk-In', 'Two Wheeler', 'Car / SUV', 'Pickup / Mini Truck', 'Truck / Container', 'Auto / Tempo'],
  print_footer_note: 'This is a computer-generated gate pass. Please present at Security Gate during entry/exit.',
};

export const STATUS_META = {
  DRAFT: { label: 'Draft', tone: 'slate' },
  PRE_REGISTERED: { label: 'Pre-Registered', tone: 'sky' },
  PENDING_APPROVAL: { label: 'Pending Approval', tone: 'amber' },
  APPROVED: { label: 'Approved', tone: 'indigo' },
  REJECTED: { label: 'Rejected', tone: 'rose' },
  CHECKED_IN: { label: 'Inside (Checked In)', tone: 'emerald' },
  CHECKED_OUT: { label: 'Checked Out', tone: 'slate' },
  OUT: { label: 'Outside Gate', tone: 'orange' },
  PARTIALLY_RETURNED: { label: 'Partially Returned', tone: 'amber' },
  RETURNED: { label: 'Returned', tone: 'emerald' },
  CLOSED_EARLY_EXIT: { label: 'Early Exit Closed', tone: 'slate' },
  CLOSED: { label: 'Closed', tone: 'emerald' },
  EXPIRED: { label: 'Expired', tone: 'rose' },
  CANCELLED: { label: 'Cancelled', tone: 'slate' },
};

export function getStatusMeta(status) {
  const key = String(status || '').trim().toUpperCase();
  return STATUS_META[key] || { label: key || 'Unknown', tone: 'slate' };
}

export function getISTTodayISO() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VGP_IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export function getISTDateISOFromValue(val) {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: VGP_IST_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function addDaysISO(baseISO, days = 7) {
  const clean = String(baseISO || getISTTodayISO()).slice(0, 10);
  const parts = clean.split('-').map(Number);
  const d = parts.length === 3 && !parts.some(Number.isNaN)
    ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]))
    : new Date();
  d.setUTCDate(d.getUTCDate() + Math.round(Number(days) || 0));
  return d.toISOString().slice(0, 10);
}

export function formatISTDate(val) {
  if (!val) return '—';
  const raw = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, d] = raw.split('-');
    return `${d}/${m}/${y}`;
  }
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: VGP_IST_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(dt);
}

export function formatISTDateTime(val) {
  if (!val) return '—';
  const dt = new Date(val);
  if (Number.isNaN(dt.getTime())) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: VGP_IST_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(dt);
}

export function formatDurationMinutes(mins) {
  const n = Number(mins);
  if (!Number.isFinite(n) || n < 0) return '—';
  const rounded = Math.round(n);
  if (rounded < 60) return `${rounded}m`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatINR(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(n);
}

export function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '—';
  if (digits.length <= 4) return '****';
  return `${'*'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

export function sanitizeIdLast4(raw) {
  const clean = String(raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (!clean) return '';
  return clean.slice(-4);
}

export function deriveBranchShortCode(branchName) {
  const raw = String(branchName || '').trim();
  if (!raw) return 'HO';
  const lower = raw.toLowerCase();
  if (lower === 'head office' || lower === 'headquarters' || lower === 'hq') return 'HO';
  const words = raw
    .replace(/[()]/g, ' ')
    .split(/[\s/&_-]+/)
    .map((w) => w.replace(/[^a-zA-Z0-9]/g, ''))
    .filter((w) => w.length > 0 && !['the', 'and', 'of'].includes(w.toLowerCase()));
  if (words.length >= 2) {
    return words.map((w) => w[0].toUpperCase()).join('').slice(0, 6) || 'HO';
  }
  return words[0]?.toUpperCase().slice(0, 6) || 'HO';
}

export function cleanPrefix(raw, fallback = 'VP') {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
  return cleaned || fallback;
}

export function generateNextPassCode({ branchName = 'Head Office', prefix = 'VP', existingCodes = [], year = null }) {
  const yr = year || Number(getISTTodayISO().slice(0, 4)) || new Date().getFullYear();
  const branchCode = deriveBranchShortCode(branchName);
  const pfx = cleanPrefix(prefix, 'VP');
  const base = `${branchCode}-${pfx}-${yr}-`;
  const seen = new Set();
  let maxSeq = 0;
  for (const raw of existingCodes || []) {
    const code = String(raw || '').trim().toUpperCase();
    if (!code) continue;
    seen.add(code);
    if (code.startsWith(base)) {
      const num = parseInt(code.slice(base.length), 10);
      if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
    }
  }
  let next = maxSeq + 1;
  let candidate = `${base}${String(next).padStart(4, '0')}`;
  while (seen.has(candidate)) {
    next += 1;
    candidate = `${base}${String(next).padStart(4, '0')}`;
  }
  return candidate;
}

export function getDaysOverdueRgp(pass) {
  if (!pass || pass.pass_type !== 'RGP') return 0;
  if (!['OUT', 'PARTIALLY_RETURNED'].includes(pass.status)) return 0;
  if (!pass.expected_return_date) return 0;
  const today = getISTTodayISO();
  const due = String(pass.expected_return_date).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) return 0;
  const tMs = Date.parse(`${today}T00:00:00Z`);
  const dMs = Date.parse(`${due}T00:00:00Z`);
  if (Number.isNaN(tMs) || Number.isNaN(dMs)) return 0;
  const diffDays = Math.floor((tMs - dMs) / 86400000);
  return diffDays > 0 ? diffDays : 0;
}

export function isEmployeePassOverdue(pass, nowMs = Date.now()) {
  if (!pass || pass.status !== 'OUT' || !pass.will_return) return false;
  if (!pass.expected_return_at) return false;
  const expMs = Date.parse(pass.expected_return_at);
  if (Number.isNaN(expMs)) return false;
  return nowMs > expMs;
}

export function getEmployeeOverdueMinutes(pass, nowMs = Date.now()) {
  if (!isEmployeePassOverdue(pass, nowMs)) return 0;
  const expMs = Date.parse(pass.expected_return_at);
  return Math.max(0, Math.floor((nowMs - expMs) / 60000));
}

export function computeMaterialTotals(items = []) {
  const clean = Array.isArray(items) ? items : [];
  let totalQtyOut = 0;
  let totalQtyReturned = 0;
  let totalValue = 0;
  for (const item of clean) {
    const qOut = Math.max(0, Number(item?.qty_out) || 0);
    const qRet = Math.max(0, Number(item?.qty_returned) || 0);
    const rate = Math.max(0, Number(item?.unit_rate) || 0);
    totalQtyOut += qOut;
    totalQtyReturned += qRet;
    totalValue += qOut * rate;
  }
  return {
    total_items_count: clean.length,
    total_qty_out: Number(totalQtyOut.toFixed(3)),
    total_qty_returned: Number(totalQtyReturned.toFixed(3)),
    total_value: Number(totalValue.toFixed(2)),
  };
}

export function safeNum(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function extractTokenFromScanInput(raw) {
  const txt = String(raw || '').trim();
  if (!txt) return { token: '', code: '' };
  try {
    if (txt.includes('/gate-pass') || txt.includes('?t=')) {
      const url = new URL(txt.startsWith('http') ? txt : `https://local.invalid${txt.startsWith('/') ? '' : '/'}${txt}`);
      const t = url.searchParams.get('t') || '';
      if (t) return { token: t.trim(), code: '' };
    }
  } catch {}
  if (txt.startsWith('VGP1:')) {
    return { token: txt.slice(5).trim(), code: '' };
  }
  // Signed token shape: base64url.base64url
  if (/^[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}$/.test(txt)) {
    return { token: txt, code: '' };
  }
  return { token: '', code: txt.toUpperCase() };
}

export function buildPassQrUrl(origin, token) {
  const base = String(origin || '').replace(/\/+$/, '');
  const t = encodeURIComponent(String(token || '').trim());
  return base ? `${base}/gate-pass?t=${t}` : `/gate-pass?t=${t}`;
}

export function canVisitorCheckIn(pass) {
  if (!pass) return false;
  if (pass.status === 'APPROVED') return true;
  if (pass.status === 'PRE_REGISTERED' && !pass.approval_required) return true;
  return false;
}

export function canVisitorCheckOut(pass) {
  return Boolean(pass && pass.status === 'CHECKED_IN');
}

export function canEmployeeGoOut(pass) {
  return Boolean(pass && pass.status === 'APPROVED');
}

export function canEmployeeReturnIn(pass) {
  return Boolean(pass && pass.status === 'OUT' && pass.will_return);
}

export function canMaterialDispatchOut(pass) {
  return Boolean(pass && pass.status === 'APPROVED');
}

export function canMaterialRecordReturn(pass) {
  return Boolean(pass && pass.pass_type === 'RGP' && ['OUT', 'PARTIALLY_RETURNED'].includes(pass.status));
}

export function mergeVgpSettings(row) {
  if (!row || typeof row !== 'object') return { ...DEFAULT_VGP_SETTINGS };
  return {
    ...DEFAULT_VGP_SETTINGS,
    ...row,
    gates_json: Array.isArray(row.gates_json) && row.gates_json.length ? row.gates_json : DEFAULT_VGP_SETTINGS.gates_json,
    id_proof_types_json: Array.isArray(row.id_proof_types_json) && row.id_proof_types_json.length ? row.id_proof_types_json : DEFAULT_VGP_SETTINGS.id_proof_types_json,
    purposes_json: Array.isArray(row.purposes_json) && row.purposes_json.length ? row.purposes_json : DEFAULT_VGP_SETTINGS.purposes_json,
    vehicle_types_json: Array.isArray(row.vehicle_types_json) && row.vehicle_types_json.length ? row.vehicle_types_json : DEFAULT_VGP_SETTINGS.vehicle_types_json,
  };
}
