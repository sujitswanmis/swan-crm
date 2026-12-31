'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createClient } from '@/utils/supabase/client';
import { logAuditAction } from '@/app/actions/audit';
import { getLeadCallHistory, getTeamMembers } from '@/app/actions/team';
import { enqueueOfflineAction, canPerformOfflineAction, sanitizeLeadPayloadForDb, showSyncToast } from '@/utils/offlineSync';
import { normalizeLeadRecord, normalizeEmployeeName } from '@/utils/dataSanitizer';
import { X, Send, Play, Pause, Phone, Volume2, RotateCw, Mic, MicOff, Check, Loader2, ChevronLeft, ChevronRight, ChevronDown, Minus, Maximize2, Minimize2, Building2, Navigation, MapPin, AlertTriangle, ShieldCheck, CheckCircle2, Image as ImageIcon, Calendar, Search } from 'lucide-react';
import { triggerWhatsappAutomationForStage } from '@/app/actions/whatsapp';
import { triggerEmailAutomationForStage } from '@/app/actions/emailConfig';
import { sendLeadToParty } from '@/app/actions/partyHandoff';
import { getFieldHistoryForLead, createFieldTask, updateFieldTask, getLeadFieldAssignmentSummaries } from '@/app/actions/fieldTasks';
import MaskedPhoneDisplay from '@/components/common/MaskedPhoneDisplay';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import { getTenantProducts } from '@/app/actions/tenantProducts';
import {
  resolveCanonicalProductTenant,
  isProductActiveFlag,
  getCachedActiveProductsSync,
  syncTenantProductsDelta
} from '@/utils/tenantProductsLocalDb';
import LeadWorkSessionBar, { LeadWorkSessionsHistoryList, isAdminOrSuperAdminRole } from './LeadWorkSessionBar';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

// Standard 7 CRM Stages Fallback Definition
const DEFAULT_STAGES = [
  { name: '01 - New Stage', substages: ['New Lead', 'Assigned', 'Contact Pending'] },
  { name: '02 - Contact Stage', substages: ['Contacted', 'Wrong Number', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '03 - Qualification Stage', substages: ['Interested', 'Qualified', 'Unqualified', 'Need Identified', 'Budget Confirmed', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '04 - Follow Up Stage', substages: ['Catalog Shared', 'Follow Up Required', 'Next Follow Up Set', 'Follow Up Done', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '05 - Sales Process Stage', substages: ['Visit Require Sales Person', 'Before Visit Conference Call Pending', 'Before Visit Conference Call Done', 'Visit Confirmation Date', 'Task Assigned in TrackWick', 'Meeting Pending', 'Meeting Done', 'Negotiation Pending', 'Negotiation Done', 'Client Documentation Pending', 'Client Documentation Done', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '06 - Conversion Stage', substages: ['Token Amount Pending', 'Token Amount Deposited', 'Client Details Pending', 'Client Details Received', 'Billing 1st Quotation Pending', 'Billing 1st Quotation Sent', 'Quotation Revision Required', 'Quotation Approved by Client', 'Billing 1st Advance Payment Pending', 'Billing 1st Advance Paid', 'Payment Verification Pending', 'Payment Verified', 'Order Confirmed', 'Stock Availability Check', 'Stock Not Available', 'Production Planning Required', 'Delivery Date Confirmed', 'Final Billing 1st Pending', 'Final Billing 1st Done', 'Ready for Dispatch', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '07 - Final Stage', substages: ['Converted - Out for Delivery', 'Converted - Order Received', 'Converted - Final Feedback From Client', 'Won', 'Lost After Quotation', 'Lost Due to Price Issue', 'Lost Due to Payment Issue', 'Lost Due to Stock Issue', 'Hold - Client Side', 'Hold - Company Side', 'Duplicate Lead', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '08 - Transfer to Party', substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred'] }
];

const DEFAULT_CLIENT_STATUSES = ['None', 'Hot', 'Warm', 'Cold', 'Active', 'InActive', 'Hold', 'In-Progress'];

const DEFAULT_PRIORITIES = [
  'LP00: None', 'LP01: Immediate', 'LP02: High', 'LP03: Medium', 
  'LP04: Low', 'LP05: Cold', 'LP06: Disqualified', 'LP07: Irrelevant', 
  'LP08: Invalid', 'LP09: Spam', 'LP10: Archive', 'LP11: Competitor Dealer', 'LP12: Competitor Distributor'
];

const INVESTMENT_OPTIONS = [
  'Below 1 Lakh',
  '1 Lakh - 5 Lakh',
  '5 Lakh - 10 Lakh',
  '10 Lakh - 25 Lakh',
  '25 Lakh - 50 Lakh',
  'Above 50 Lakh'
];

const BUYING_TIMELINE_OPTIONS = [
  'Immediate',
  'Within 7 Days',
  'Within 15 Days',
  'Within 30 Days',
  'Within 60 Days',
  'After 60 Days',
  'Not Decided'
];

const DEFAULT_BUSINESS_TYPES = [
  'Dealer',
  'Distributor',
  'Retailer',
  'Farmer',
  'Trader',
  'Manufacturer',
  'Service Provider',
  'Other'
];

const CALLING_STATUS_OPTIONS = [
  'Pending Confirmation',
  'Call Allowed',
  'Do Not Call'
];

const PRODUCT_CATEGORY_OPTIONS = [
  'Implements',
  'Sparepart',
  'Both'
];

function normalizeInterestedProducts(raw) {
  if (!raw) return [];
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        list = Array.isArray(parsed) ? parsed : [trimmed];
      } catch {
        list = trimmed.split(',').map(v => v.trim());
      }
    } else {
      list = trimmed.split(',').map(v => v.trim());
    }
  }
  const seen = new Set();
  const result = [];
  for (const item of list) {
    const label = typeof item === 'object' && item !== null
      ? String(item.name || item.label || '').trim()
      : String(item || '').trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(label);
  }
  return result;
}

function classifyProductBucket(product) {
  const cat = String(product?.category || '').trim().toLowerCase();
  if (!cat) return 'Other';
  if (cat.includes('spare')) return 'Sparepart';
  if (cat.includes('implement') || cat.includes('primary') || cat.includes('secondary')) return 'Implements';
  return 'Other';
}

function filterActiveProductsByCategory(products = [], category = '') {
  if (!category) return [];
  const seenNames = new Set();
  const filtered = [];
  for (const p of products) {
    if (!isProductActiveFlag(p)) continue;
    const name = String(p?.name || '').trim();
    if (!name) continue;
    const bucket = classifyProductBucket(p);
    const matches = category === 'Both'
      ? (bucket === 'Implements' || bucket === 'Sparepart')
      : bucket === category;
    if (!matches) continue;
    const dedupeKey = name.toLowerCase();
    if (seenNames.has(dedupeKey)) continue;
    seenNames.add(dedupeKey);
    filtered.push({
      id: p.id || name,
      name,
      sku: String(p.sku || '').trim(),
      category: String(p.category || '').trim(),
      sub_category: String(p.sub_category || '').trim(),
      bucket
    });
  }
  filtered.sort((a, b) => {
    if (a.bucket !== b.bucket) return a.bucket.localeCompare(b.bucket);
    return a.name.localeCompare(b.name);
  });
  return filtered;
}

const stagePrefix = /^S?0?([1-8])(?:\s*[-–—:]\s*|$)/i;
const statusKey = text => text.trim().replace(/\s+/g, ' ').toLowerCase();

// Resolve identity before hiding disabled stages. Both History controls use these same values.
function historyStageGroups(stages) {
  const list = stages?.length ? stages : DEFAULT_STAGES;
  return list.flatMap((stage, index) => {
    if (!stage?.name || !Array.isArray(stage.substages)) return [];
    const label = stage.name.trim();
    const number = Number(label.match(stagePrefix)?.[1] || index + 1);
    const name = label.replace(stagePrefix, '').trim() || label;
    const options = stage.substages.flatMap((sub, i) => {
      const title = typeof sub === 'string' ? sub.split('>').pop().trim() : '';
      if (!title) return [];
      const value = `${number};${String(i + 1).padStart(2, '0')}>${name}>${title}`;
      return [{ title, value }];
    });
    return [{ number, label, name, enabled: stage.enabled !== false, options }];
  });
}

export function formatStatusWithNumbers(rawStatus, stages) {
  if (!rawStatus || rawStatus === 'None') return rawStatus || 'None';
  const text = rawStatus.trim();
  if (/^\d+;\d+>/.test(text)) return rawStatus;

  let groups = historyStageGroups(stages);
  const split = text.lastIndexOf('>');
  const parent = split < 0 ? '' : text.slice(0, split).trim();
  const prefix = (parent || text).match(stagePrefix);
  let title = text.slice(split + 1).trim();
  if (prefix) {
    groups = groups.filter(group => group.number === Number(prefix[1]));
    if (!parent) title = text.slice(prefix[0].length).trim();
  } else if (parent) {
    groups = groups.filter(group => statusKey(group.name) === statusKey(parent));
  }
  const matches = groups.flatMap(group => group.options.filter(option => statusKey(option.title) === statusKey(title)));
  // An unqualified "No Response" can belong to several stages. Never guess.
  return matches.length === 1 ? matches[0].value : rawStatus;
}

function HistoryStageOptions({ groups, selected }) {
  const enabled = groups.filter(group => group.enabled);
  const showOriginal = selected && !enabled.some(group => group.options.some(option => option.value === selected));
  return (
    <>
      {showOriginal && <option value={selected} disabled>{selected}</option>}
      {enabled.map(group => (
        <optgroup key={group.number} label={group.label}>
          {group.options.map(({ value }) => <option key={value} value={value}>{value}</option>)}
        </optgroup>
      ))}
    </>
  );
}

function statusOnSelection(value, mode) {
  const lower = value.toLowerCase();
  const won = mode === 'history'
    ? statusKey(value.split('>').pop()) === 'won'
    : (lower.trim() === 'won' || lower.includes('>won')) && !lower.includes('transferred');
  return won
    ? '8;01>Transfer to Party>Pending Confirmation'
    : value;
}

// Keep the existing Field Task picker independent from Update History.
const formatLegacyStatus = (rawStatus, stagesList = DEFAULT_STAGES) => {
  if (!rawStatus || rawStatus === 'None') return rawStatus || 'None';
  if (/^\d+;\d+>/.test(rawStatus)) return rawStatus;
  const clean = rawStatus.includes('>') ? rawStatus.split('>').pop().trim() : rawStatus.trim();
  const list = (stagesList && stagesList.length > 0) ? stagesList : DEFAULT_STAGES;
  for (let i = 0; i < list.length; i++) {
    const stageObj = list[i];
    const stageNum = i + 1;
    const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
    const substages = stageObj.substages || [];
    for (let j = 0; j < substages.length; j++) {
      const sub = substages[j];
      const subClean = sub.includes('>') ? sub.split('>').pop().trim() : sub.trim();
      if (clean.toLowerCase() === subClean.toLowerCase() || rawStatus.toLowerCase().includes(subClean.toLowerCase())) {
        const subNum = String(j + 1).padStart(2, '0');
        return `${stageNum};${subNum}>${cleanStageName}>${subClean}`;
      }
    }
  }
  return rawStatus;
};

const ORDER_PIPELINE_STAGE_OPTIONS = [
  'S01 - Order Confirmation',
  'S02 - PI Generation',
  'S03 - PI Shared',
  'S04 - Request Advance Payment',
  'S05 - Receive Advance Payment',
  'S06 - Check Stock & Production',
  'S07 - Product Partial & Full Status',
  'S08 - Quality Check (PDI)',
  'S09 - Request 70% Balance',
  'S10 - Receive 70% Balance',
  'S11 - Ready for Dispatch',
  'S12 - Dispatch Material',
  'S13 - Material Delivered (POD)',
];

const FIELD_TASK_STAGE_CONFIG = {
  'Lead Data Pipeline': {
    fieldLabel: 'Lead Status (S01 - S08)',
    shortLabel: 'Lead Status',
    useLeadStages: true,
  },
  'Order Taking': {
    fieldLabel: 'Order Pipeline Stage (S01 - S13)',
    shortLabel: 'Order Stage',
    options: ORDER_PIPELINE_STAGE_OPTIONS,
  },
  'Material Checking': {
    fieldLabel: 'Material Checking Stage',
    shortLabel: 'Material Stage',
    options: [
      'Incoming Material Inspection',
      'Quantity & Quality Verification',
      'Shortage / Damage Check',
      'S08 - Quality Check (PDI)',
      'S11 - Ready for Dispatch',
      'S12 - Dispatch Material',
      'S13 - Material Delivered (POD)',
    ],
  },
  'Product Demonstration': {
    fieldLabel: 'Product Demo Stage',
    shortLabel: 'Demo Stage',
    options: [
      'Demo Scheduled / Pre-Visit',
      'On-Site Product Demonstration',
      'Live Machine / Technical Trial',
      'Technical Q&A & Comparison',
      'Demo Completed - Quotation Next',
    ],
  },
  'Payment Collection': {
    fieldLabel: 'Payment Collection Stage',
    shortLabel: 'Payment Stage',
    options: [
      'Token Amount Collection',
      'S04 - Request Advance Payment',
      'S05 - Receive Advance Payment',
      'S09 - Request 70% Balance',
      'S10 - Receive 70% Balance',
      'Outstanding Invoice Recovery',
      'Cheque / NEFT / UPI Pickup',
    ],
  },
};

const TASK_PRIORITY_OPTIONS = [
  { value: 'CRITICAL', emoji: '🔴', label: 'Critical', bg: '#fef2f2', color: '#dc2626', border: '#fecaca', badgeClass: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30' },
  { value: 'URGENT', emoji: '🟠', label: 'Urgent', bg: '#fff7ed', color: '#ea580c', border: '#fed7aa', badgeClass: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30' },
  { value: 'HIGH', emoji: '🟡', label: 'High', bg: '#fefce8', color: '#ca8a04', border: '#fef08a', badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  { value: 'MEDIUM', emoji: '🔵', label: 'Medium', bg: '#eff6ff', color: '#2563eb', border: '#bfdbfe', badgeClass: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30' },
  { value: 'LOW', emoji: '🟢', label: 'Low', bg: '#f0fdf4', color: '#16a34a', border: '#bbf7d0', badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
];

function getTaskPriorityMeta(priority) {
  const normalized = String(priority || 'MEDIUM').toUpperCase();
  return TASK_PRIORITY_OPTIONS.find((opt) => opt.value === normalized) || TASK_PRIORITY_OPTIONS[3];
}

function formatIsoToDatetimeLocalIST(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hh = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hh}:${map.minute}`;
}

function parseDatetimeLocalISTToIso(localStr) {
  if (!localStr) return null;
  const trimmed = String(localStr).trim();
  if (!trimmed) return null;
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }
  const normalized = trimmed.length === 16 ? `${trimmed}:00+05:30` : `${trimmed}+05:30`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function getDefaultFieldVisitStage(purpose, currentLeadStage = '') {
  const cfg = FIELD_TASK_STAGE_CONFIG[purpose];
  if (!cfg) return '';
  if (cfg.useLeadStages) return currentLeadStage || '';
  return cfg.options?.[0] || '';
}

function renderLeadStageOptgroups(stagesList, selectedVal, keyPrefix = 'stage') {
  const list = (stagesList && stagesList.length > 0) ? stagesList : DEFAULT_STAGES;
  const hasSelected = selectedVal && list.some(s =>
    s.substages?.some(sub => sub === selectedVal || sub.includes(selectedVal) || selectedVal.includes(sub))
  );
  return (
    <>
      {selectedVal && !hasSelected && (
        <option value={selectedVal}>{formatLegacyStatus(selectedVal, list)}</option>
      )}
      {list.filter(s => s && s.enabled !== false).map((stageObj, i) => {
        const stageNum = i + 1;
        const cleanStageName = stageObj.name.replace(/^\d+\s*-\s*/, '');
        return (
          <optgroup key={`${keyPrefix}-stage-${i}`} label={stageObj.name}>
            {(stageObj.substages || []).map((sub, j) => {
              const subNum = String(j + 1).padStart(2, '0');
              const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
              const val = sub.startsWith(prefix) ? sub : `${prefix}${sub.includes('>') ? sub.split('>').pop() : sub}`;
              return (
                <option key={`${keyPrefix}-sub-${val}`} value={val}>
                  {val}
                </option>
              );
            })}
          </optgroup>
        );
      })}
    </>
  );
}

// High-accuracy Devanagari to Hinglish transliterator for Sales & Telecalling
const HINGLISH_DICT = {
  'कॉल': 'call', 'कोल': 'call', 'कॉलिंग': 'calling', 'कट': 'cut',
  'नॉट': 'not', 'पिक्ड': 'picked', 'पिक': 'pick', 'कस्टमर': 'customer',
  'क्लाइंट': 'client', 'इंटरेस्टेड': 'interested', 'इंट्रेस्टेड': 'interested',
  'अनइंटरेस्टेड': 'not interested', 'कोटेशन': 'quotation', 'कोट': 'quote',
  'फोन': 'phone', 'नंबर': 'number', 'स्विच': 'switch', 'ऑफ': 'off',
  'ऑन': 'on', 'रॉन्ग': 'wrong', 'फॉलो': 'follow', 'अप': 'up',
  'मीटिंग': 'meeting', 'मैसेज': 'message', 'व्हाट्सएप': 'whatsapp',
  'डिटेल': 'detail', 'डिटेल्स': 'details', 'पेमेंट': 'payment',
  'बिल': 'bill', 'ऑर्डर': 'order', 'प्राइस': 'price', 'रेट': 'rate',
  'डिस्काउंट': 'discount', 'लोकेशन': 'location', 'एड्रेस': 'address',
  'डील': 'deal', 'डन': 'done', 'कैंसिल': 'cancel', 'बिजी': 'busy',
  'रिजेक्ट': 'reject', 'रिजेक्टेड': 'rejected', 'सेंड': 'send',
  'रिसीव्ड': 'received', 'डिस्कस': 'discuss', 'डिस्कशन': 'discussion',
  'रिक्वायरमेंट': 'requirement', 'प्रोडक्ट': 'product', 'सैंपल': 'sample',
  'कंपनी': 'company', 'ऑफिस': 'office', 'स्टाफ': 'staff', 'मैनेजर': 'manager',
  'सर': 'sir', 'मैडम': 'madam', 'नहीं': 'nahi', 'नही': 'nahi',
  'ना': 'na', 'उठाया': 'uthaya', 'उठा': 'utha', 'रहा': 'raha',
  'रही': 'rahi', 'रहे': 'rahe', 'है': 'hai', 'हैं': 'hain',
  'था': 'tha', 'थी': 'thi', 'थे': 'the', 'होगा': 'hoga',
  'होगी': 'hogi', 'होंगे': 'honge', 'बोला': 'bola', 'बोले': 'bole',
  'बोली': 'boli', 'कहा': 'kaha', 'बात': 'baat', 'हुई': 'hui',
  'हुआ': 'hua', 'हुए': 'hue', 'करो': 'karo', 'करना': 'karna',
  'करने': 'karne', 'किया': 'kiya', 'देंगे': 'denge', 'दिया': 'diya',
  'दिए': 'diye', 'भेजो': 'bhejo', 'भेजा': 'bheja', 'भेज': 'bhej',
  'दीजिये': 'dijiye', 'दीजिए': 'dijiye', 'कीजिये': 'kijiye',
  'कीजिए': 'kijiye', 'बाद': 'baad', 'में': 'me', 'से': 'se',
  'को': 'ko', 'का': 'ka', 'की': 'ki', 'के': 'ke', 'पर': 'par',
  'और': 'aur', 'या': 'ya', 'भी': 'bhi', 'तो': 'to', 'कल': 'kal',
  'आज': 'aaj', 'परसों': 'parson', 'सुबह': 'subah', 'शाम': 'shaam',
  'दोपहर': 'dopahar', 'रात': 'raat', 'बजे': 'baje', 'दिन': 'din',
  'महीने': 'mahine', 'साल': 'saal', 'पैसा': 'paisa', 'पैसे': 'paise',
  'रुपये': 'rupaye', 'हजार': 'hazar', 'लाख': 'lakh', 'करोड़': 'crore',
  'ओके': 'ok', 'हाँ': 'haan', 'हां': 'haan'
};

const DEV_VOWELS = {
  '\u0905': 'a', '\u0906': 'aa', '\u0907': 'i', '\u0908': 'ee', '\u0909': 'u', '\u090A': 'oo',
  '\u090B': 'ri', '\u090E': 'e', '\u090F': 'e', '\u0910': 'ai', '\u0911': 'o', '\u0912': 'o',
  '\u0913': 'o', '\u0914': 'au'
};

const DEV_CONSONANTS = {
  '\u0915': 'k', '\u0916': 'kh', '\u0917': 'g', '\u0918': 'gh', '\u0919': 'ng',
  '\u091A': 'ch', '\u091B': 'chh', '\u091C': 'j', '\u091D': 'jh', '\u091E': 'ny',
  '\u091F': 't', '\u0920': 'th', '\u0921': 'd', '\u0922': 'dh', '\u0923': 'n',
  '\u0924': 't', '\u0925': 'th', '\u0926': 'd', '\u0927': 'dh', '\u0928': 'n',
  '\u092A': 'p', '\u092B': 'ph', '\u092C': 'b', '\u092D': 'bh', '\u092E': 'm',
  '\u092F': 'y', '\u0930': 'r', '\u0931': 'r', '\u0932': 'l', '\u0933': 'l',
  '\u0935': 'v', '\u0936': 'sh', '\u0937': 'sh', '\u0938': 's', '\u0939': 'h',
  '\u0958': 'q', '\u0959': 'kh', '\u095A': 'gh', '\u095B': 'z', '\u095C': 'd',
  '\u095D': 'dh', '\u095E': 'f', '\u095F': 'y'
};

const DEV_MATRAS = {
  '\u093E': 'a', '\u093F': 'i', '\u0940': 'ee', '\u0941': 'u', '\u0942': 'oo',
  '\u0943': 'ri', '\u0945': 'e', '\u0946': 'e', '\u0947': 'e', '\u0948': 'ai',
  '\u0949': 'o', '\u094A': 'o', '\u094B': 'o', '\u094C': 'au'
};

const transliterateDevanagariWord = (word) => {
  if (HINGLISH_DICT[word]) return HINGLISH_DICT[word];
  let res = '';
  const len = word.length;
  for (let i = 0; i < len; i++) {
    const ch = word[i];
    if (DEV_VOWELS[ch]) {
      res += DEV_VOWELS[ch];
      continue;
    }
    if (DEV_CONSONANTS[ch]) {
      const cons = DEV_CONSONANTS[ch];
      const next = i + 1 < len ? word[i + 1] : null;
      if (next === '\u094D') {
        res += cons;
        i++;
      } else if (next && DEV_MATRAS[next]) {
        res += cons + DEV_MATRAS[next];
        i++;
      } else if (next === '\u093C') {
        res += cons;
        i++;
      } else if (i === len - 1) {
        res += cons;
      } else {
        res += cons + 'a';
      }
      continue;
    }
    if (ch === '\u0902' || ch === '\u0901') {
      res += 'n';
      continue;
    }
    if (ch === '\u0903') {
      res += 'h';
      continue;
    }
    res += ch;
  }
  return res;
};

export const hindiToHinglish = (text) => {
  if (!text) return '';
  return text.replace(/[\u0900-\u097F]+/g, (match) => transliterateDevanagariWord(match));
};

// Strict IST Timezone Formatter
const formatIST = (isoString) => {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    return d.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    }) + ' IST';
  } catch (e) {
    return String(isoString);
  }
};

const formatDuration = (seconds) => {
  if (!seconds || seconds <= 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

const getCallStatusBadge = (status, hangupCause, talkDuration) => {
  const cause = (hangupCause || '').toLowerCase();
  const st = (status || '').toLowerCase();

  if (talkDuration > 0 || st === 'connected' || cause === 'customer_hangup') {
    return {
      label: 'Connected',
      bg: '#ecfdf5',
      color: '#059669',
      border: '#a7f3d0',
      badgeClass: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
    };
  }
  if (cause === 'busy' || cause.includes('busy')) {
    return {
      label: 'Customer Busy',
      bg: '#fffbeb',
      color: '#d97706',
      border: '#fde68a',
      badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
    };
  }
  if (cause === 'rejected' || cause.includes('reject') || cause.includes('cancel')) {
    return {
      label: 'Cut / Declined',
      bg: '#fef2f2',
      color: '#dc2626',
      border: '#fecaca',
      badgeClass: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
    };
  }
  if (cause === 'no_answer' || cause.includes('timeout') || cause.includes('no-answer')) {
    return {
      label: 'No Answer',
      bg: '#f8fafc',
      color: '#64748b',
      border: '#cbd5e1',
      badgeClass: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30'
    };
  }
  if (cause === 'failed' || st === 'failed') {
    return {
      label: 'Failed / Unreachable',
      bg: '#fef2f2',
      color: '#dc2626',
      border: '#fecaca',
      badgeClass: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
    };
  }
  return {
    label: st ? st.toUpperCase() : 'CALL',
    bg: '#f1f5f9',
    color: '#475569',
    border: '#cbd5e1',
    badgeClass: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30'
  };
};

function CallAudioPlayer({ audioUrl }) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const audioRef = useRef(null);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (isPlaying) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else {
      document.querySelectorAll('audio').forEach(el => {
        if (el !== audioRef.current) el.pause();
      });
      audioRef.current.play().then(() => setIsPlaying(true)).catch(e => console.error("Audio play error:", e));
    }
  };

  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration);
    }
  };

  const handleSeek = (e) => {
    const time = parseFloat(e.target.value);
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setCurrentTime(time);
    }
  };

  const formatSec = (sec) => {
    if (isNaN(sec) || !isFinite(sec)) return '00:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div className="mt-2.5 flex items-center gap-3 rounded-lg border border-solid border-line bg-surface px-3 py-2.5">
      <audio
        ref={audioRef}
        src={audioUrl}
        preload="metadata"
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
      />

      <button
        type="button"
        onClick={togglePlay}
        title={isPlaying ? "Pause Recording" : "Play Recording"}
        className={`inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 text-white shadow-xs transition-all ${
          isPlaying ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
        }`}
      >
        {isPlaying ? <Pause size={14} fill="#ffffff" /> : <Play size={14} fill="#ffffff" className="ml-0.5" />}
      </button>

      <div className="flex flex-1 flex-col gap-[3px]">
        <input
          type="range"
          min={0}
          max={duration || 100}
          step={0.1}
          value={currentTime}
          onChange={handleSeek}
          className="h-1 w-full cursor-pointer border-0 accent-emerald-600"
        />
        <div className="flex justify-between font-mono text-[0.72rem] text-muted tabular-nums">
          <span>{formatSec(currentTime)}</span>
          <span>{formatSec(duration)}</span>
        </div>
      </div>

      <a
        href={audioUrl}
        target="_blank"
        rel="noreferrer"
        download
        title="Download / Open Audio"
        className="inline-flex shrink-0 items-center justify-center rounded p-1 text-muted no-underline transition-colors hover:bg-raised hover:text-ink"
      >
        <Volume2 size={16} />
      </a>
    </div>
  );
}

const leadProfileControlStyles = `
  .lead-profile-window-control {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 36px;
    min-height: 36px;
    padding: 0.35rem;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--text-secondary);
    cursor: pointer;
  }
  .lead-profile-window-control:hover {
    background: var(--bg-primary);
    color: var(--text-primary);
  }
  .lead-profile-window-control:focus-visible {
    outline: 2px solid var(--accent-color, #2563eb);
    outline-offset: -2px;
  }
`;

export function MinimizedLeadProfiles({ profiles, onRestore, onClose }) {
  return (
    <div className="lead-profile-dock" role="group" aria-label="Minimized lead profiles">
      {profiles.map(({ id, name, reference }) => {
        const label = name || 'Unnamed Lead';
        const identity = reference ? `${label} · #${reference}` : label;

        return (
          <div key={id} className="lead-profile-dock-entry">
            <button
              type="button"
              className="lead-profile-window-control lead-profile-dock-restore"
              onClick={() => onRestore(id)}
              title={identity}
              aria-label={`Restore lead profile for ${identity}`}
              autoFocus
            >
              <Maximize2 size={16} aria-hidden="true" />
              <span className="lead-profile-dock-identity">
                <span className="lead-profile-dock-name">{label}</span>
                {reference && <span className="lead-profile-dock-reference">#{reference}</span>}
              </span>
            </button>
            <button
              type="button"
              className="lead-profile-window-control"
              onClick={() => onClose(id)}
              title="Close lead profile"
              aria-label={`Close minimized lead profile for ${identity}`}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        );
      })}
      <style>{`
        ${leadProfileControlStyles}
        .lead-profile-dock {
          position: fixed;
          right: max(0.75rem, env(safe-area-inset-right));
          bottom: calc(4.5rem + env(safe-area-inset-bottom));
          z-index: 900;
          display: grid;
          gap: 0.35rem;
          width: min(19rem, calc(100% - 1.5rem));
          max-height: min(36dvh, 16rem);
          overflow: auto;
          padding: 0.25rem;
          box-sizing: border-box;
          overscroll-behavior: contain;
          scrollbar-width: thin;
        }
        .lead-profile-dock-entry {
          display: flex;
          align-items: center;
          gap: 0.2rem;
          min-width: 0;
          padding: 0.25rem;
          border: 1px solid var(--border-light);
          border-radius: 8px;
          background: var(--bg-surface);
          box-shadow: 0 2px 5px rgba(0, 0, 0, 0.16);
        }
        .lead-profile-dock-restore {
          flex: 1;
          min-width: 0;
          justify-content: flex-start;
          gap: 0.5rem;
          text-align: left;
          color: var(--text-primary);
        }
        .lead-profile-dock-restore svg {
          flex-shrink: 0;
        }
        .lead-profile-dock-identity {
          display: grid;
          gap: 0.1rem;
          min-width: 0;
        }
        .lead-profile-dock-name,
        .lead-profile-dock-reference {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .lead-profile-dock-name {
          font-weight: 600;
        }
        .lead-profile-dock-reference {
          color: var(--text-secondary);
          font-size: 0.75rem;
        }
      `}</style>
    </div>
  );
}

function historyContactText(value) {
  const text = String(value ?? '').trim();
  return /^(?:-|null|undefined)$/i.test(text) ? '' : text;
}

function historyContacts(lead) {
  const groups = [];
  const firstOwner = new Map();
  function addGroup(owner, name, slots, emails) {
    const phones = new Map();
    for (const [label, ...fields] of slots) {
      for (const field of fields) {
        if (!field) continue;
        for (const part of String(field).split(/[,|/;\r\n]+/)) {
          const phone = normalizeIndianPhoneNumber(part);
          if (!phone || phones.has(phone)) continue;
          const sharedWith = firstOwner.get(phone);
          // An aggregate list has no reliable person mapping. Only show its extra numbers.
          if (sharedWith && owner === 'Other') continue;
          phones.set(phone, { label, phone, sharedWith });
          if (!sharedWith) firstOwner.set(phone, owner === 'Business' ? label : owner + ' ' + label);
        }
      }
    }
    const addresses = [...new Set(emails.map(historyContactText).filter(Boolean))];
    if (name || phones.size || addresses.length) {
      groups.push({ owner, name, phones: [...phones.values()], emails: addresses });
    }
  }

  addGroup('Business', '', [
    ['Business 1', lead.business_contact_1],
    ['Business 2', lead.business_contact_2],
    ['Business Alt 1', lead.business_alt_1],
    ['Business Alt 2', lead.business_alt_2],
    ['Business', lead.business_contact_aio, lead.business_contact_in_aio, lead['Business Contact in AIO']]
  ], [lead.business_email_1, lead.business_email_2, lead.business_alt_email_1, lead.business_alt_email_2, lead.business_email]);

  // Registration stores CP1's primary fields as name, phone and email.
  for (const n of [1, 2, 3]) {
    const prefix = 'cp' + n;
    const name = (n === 1 && historyContactText(lead.name)) || historyContactText(lead[prefix + '_name']);
    addGroup('CP' + n, name, [
      ['Mobile 1', n === 1 && lead.phone, lead[prefix + '_mobile_1']],
      ['Mobile 2', lead[prefix + '_mobile_2']],
      ['Alt 1', lead[prefix + '_alt_1']],
      ['Alt 2', lead[prefix + '_alt_2']]
    ], [n === 1 ? lead.email : null, lead[prefix + '_email_1'], lead[prefix + '_email_2']]);
  }
  addGroup('Other', '', [
    ['Mobile', lead.mobile, lead.contact_no_2, lead.cp_mobile_aio, lead.cp_mobile_in_aio, lead['CP Mobile in AIO']]
  ], []);
  return groups;
}

function callHistoryContact(number) {
  const phone = normalizeIndianPhoneNumber(number);
  if (!phone) return;
  if (typeof window.__crm_direct_call !== 'function') {
    showSyncToast('Softphone unavailable. Check your calling access and connection.', 'warning', 4500);
    return;
  }
  window.__crm_direct_call(phone, { source: 'lead-data' });
}

function HistoryContacts({ lead }) {
  const groups = useMemo(() => historyContacts(lead), [lead]);
  return (
    <div className="lead-history-contacts" role="group" aria-label="Lead contacts">
      {groups.map(({ owner, name, phones, emails }) => (
        <div className="lead-history-contact-group" key={owner} role="group" aria-label={owner}>
          {owner !== 'Business' && (
            <strong className="lead-history-person">
              <span>{owner}</span>{name}
            </strong>
          )}
          {phones.map(({ label, phone, sharedWith }) => (
            <div key={phone} className="lead-history-phone" role="group"
              aria-label={owner === 'Business' ? label : owner + ' ' + label}>
              <span>{label}</span>
              {sharedWith
                ? <span>xxxxxx{phone.slice(-4)} · Same as {sharedWith}</span>
                : <MaskedPhoneDisplay phone={phone} size="sm" onCall={callHistoryContact} />}
            </div>
          ))}
          {emails.map(email => <span className="lead-history-email" key={email}>✉️ {email}</span>)}
        </div>
      ))}
      {!groups.some(group => group.phones.length) && <span>No phone number available</span>}
    </div>
  );
}

function historyHeaderLead(lead, activeLead) {
  // Prev/Next can render before the previous lead's state has been replaced.
  return lead.id && lead.id === activeLead?.id ? activeLead : lead;
}

export default function LeadProfilePanel({
    leadWorkspace = false,
  lead, 
  isOpen = true, 
  mode, 
  onClose, 
  onLeadUpdate, 
  onUpdateLead, 
  userName,
  userRole,
  userId,
  company = 'TNT00001',
  teamMembers = [],
  stages: propStages,
  onNextLead,
  onPrevLead,
  hasNextLead = false,
  hasPrevLead = false,
  currentLeadIndex,
  totalLeadsCount,
  onFieldTaskAssigned,
  onMinimizeProfile,
  restoredProfileDraft,
  onWorkSessionChanged,
  moduleAccess = null
}) {
  const supabase = useMemo(() => createClient(), []);
  const [activeLead, setActiveLead] = useState(lead);
  const currentLead = activeLead || lead || {};
  const canManageWindow = Boolean(onMinimizeProfile) && mode === 'history';
  const [isMaximized, setIsMaximized] = useState(restoredProfileDraft?.isMaximized ?? false);

  useEffect(() => {
    setActiveLead(lead);
  }, [lead]);

  const [notes, setNotes] = useState([]);
  const [callLogs, setCallLogs] = useState([]);
  const [fieldVisits, setFieldVisits] = useState([]);
  const [showFieldAssignModal, setShowFieldAssignModal] = useState(false);
  const [selectedFieldExecutive, setSelectedFieldExecutive] = useState('');
  const [fieldVisitDate, setFieldVisitDate] = useState('');
  const [fieldVisitPurpose, setFieldVisitPurpose] = useState('Lead Data Pipeline');
  const [fieldVisitStage, setFieldVisitStage] = useState('');
  const [fieldVisitPriority, setFieldVisitPriority] = useState('MEDIUM');
  const [fieldVisitDescription, setFieldVisitDescription] = useState('');
  const [isSchedulingField, setIsSchedulingField] = useState(false);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState(null);
  const [isLoadingCalls, setIsLoadingCalls] = useState(false);
  const [historyFilter, setHistoryFilter] = useState('all');
  const [internalTeamMembers, setInternalTeamMembers] = useState([]);
  const [fieldExecSearch, setFieldExecSearch] = useState('');
  const [isFieldDropdownOpen, setIsFieldDropdownOpen] = useState(false);
  const [fieldTaskSuccessModal, setFieldTaskSuccessModal] = useState(null);
  const [fieldAssignError, setFieldAssignError] = useState('');
  const [editingFieldTask, setEditingFieldTask] = useState(null);
  const [editTaskExec, setEditTaskExec] = useState('');
  const [editTaskPurpose, setEditTaskPurpose] = useState('Lead Data Pipeline');
  const [editTaskStage, setEditTaskStage] = useState('');
  const [editTaskPriority, setEditTaskPriority] = useState('MEDIUM');
  const [editTaskDate, setEditTaskDate] = useState('');
  const [editTaskStatus, setEditTaskStatus] = useState('SCHEDULED');
  const [editTaskDesc, setEditTaskDesc] = useState('');
  const [editTaskError, setEditTaskError] = useState('');
  const [isUpdatingFieldTask, setIsUpdatingFieldTask] = useState(false);
  const workSessionBarRef = useRef(null);
  const [workSessions, setWorkSessions] = useState([]);
  const [workSessionTotals, setWorkSessionTotals] = useState({ totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 });
  const isAdminUser = useMemo(() => isAdminOrSuperAdminRole(userRole), [userRole]);
  const isLeadWorkCheckInEnabled = moduleAccess?.require_lead_work_checkin !== false;
  const isWorkCheckInExempt = useMemo(
    () => mode !== 'history' || isAdminUser || !isLeadWorkCheckInEnabled,
    [mode, isAdminUser, isLeadWorkCheckInEnabled]
  );
  const [isWorkCheckedIn, setIsWorkCheckedIn] = useState(false);
  const isWorkLocked = mode === 'history' && !isWorkCheckInExempt && !isWorkCheckedIn;

  const handleWorkSessionsChange = useCallback((list, totals) => {
    setWorkSessions(list || []);
    setWorkSessionTotals(totals || { totalSeconds: 0, totalActiveSeconds: 0, sessionCount: 0 });
  }, []);

  const handleWorkCheckInChange = useCallback((val) => {
    setIsWorkCheckedIn(prev => (prev === val ? prev : val));
  }, []);

  const requireWorkCheckIn = (actionLabel = 'अपडेट') => {
    if (isWorkCheckInExempt) return true;
    if (workSessionBarRef.current?.isCheckedIn?.()) return true;
    workSessionBarRef.current?.pulseCheckInHint?.(actionLabel);
    showSyncToast(`🔒 कृपया ${actionLabel} करने से पहले ऊपर "Check-In to Work" पर क्लिक करें।`, 'warning', 3500);
    return false;
  };

  const triggerSafeAutoCheckout = useCallback((reason) => {
    workSessionBarRef.current?.autoCheckout?.(reason);
  }, []);

  const handleSafeClose = useCallback(() => {
    triggerSafeAutoCheckout('auto_close');
    if (onClose) onClose();
  }, [triggerSafeAutoCheckout, onClose]);

  const handleSafeNextLead = useCallback(() => {
    triggerSafeAutoCheckout('auto_next_lead');
    if (onNextLead) onNextLead();
  }, [triggerSafeAutoCheckout, onNextLead]);

  const handleSafePrevLead = useCallback(() => {
    triggerSafeAutoCheckout('auto_prev_lead');
    if (onPrevLead) onPrevLead();
  }, [triggerSafeAutoCheckout, onPrevLead]);

  useEffect(() => {
    const comp = company || lead?.company || 'TNT00002';
    if ((showFieldAssignModal || editingFieldTask) && (!teamMembers || teamMembers.length === 0)) {
      getTeamMembers(comp).then(res => {
        if (res && res.length > 0) setInternalTeamMembers(res);
      }).catch(err => console.error(err));
    }
  }, [showFieldAssignModal, editingFieldTask, teamMembers, company, lead?.company]);

  const effectiveTeamMembers = (teamMembers && teamMembers.length > 0) ? teamMembers : internalTeamMembers;

  useEffect(() => {
    setFieldVisits([]);
    if (!lead?.id || !isOpen) return;
    let cancelled = false;
    getFieldHistoryForLead(lead.id).then(res => {
      if (!cancelled) setFieldVisits(res || []);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [lead?.id, isOpen]);
  const [newNote, setNewNote] = useState(restoredProfileDraft?.note ?? '');
  const [followUpDate, setFollowUpDate] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState({});

  // Status management states
  const formatPanelStatus = mode === 'history' ? formatStatusWithNumbers : formatLegacyStatus;
  const [stages, setStages] = useState(propStages || DEFAULT_STAGES);
  const [rawStatus, setCurrentStatus] = useState(lead?.status);
  const currentStatus = useMemo(() => formatPanelStatus(rawStatus, stages), [formatPanelStatus, rawStatus, stages]);
  const isLeadInS08 = Boolean(currentStatus && (
    currentStatus.startsWith('8;') || 
    currentStatus.startsWith('08') || 
    currentStatus.toLowerCase().includes('transfer to party')
  ));
  const isLeadPendingTransfer = Boolean(isLeadInS08 && currentStatus.toLowerCase().includes('pending'));
  const isLeadFrozen = Boolean(isLeadInS08 && !isLeadPendingTransfer);
  const [statusForNewNote, setStatusForNewNote] = useState(restoredProfileDraft?.status ?? '');
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [statusUpdateSuccess, setStatusUpdateSuccess] = useState(false);
  const historyGroups = useMemo(() => mode === 'history' ? historyStageGroups(stages) : [], [mode, stages]);

  // Client & Lead Attributes states
  const [currentPriority, setCurrentPriority] = useState(lead?.lead_priority || lead?.priority || 'LP00: None');
  const [currentClientStatus, setCurrentClientStatus] = useState(lead?.client_status || lead?.clientStatus || 'None');
  const [currentBusinessType, setCurrentBusinessType] = useState(lead?.business_type || '');
  const [currentRequirement, setCurrentRequirement] = useState(lead?.requirement || '');
  const [currentInvestment, setCurrentInvestment] = useState(lead?.investment || '');
  const [currentBuyingTimeline, setCurrentBuyingTimeline] = useState(lead?.buying_timeline || '');
  const [currentCallingStatus, setCurrentCallingStatus] = useState(lead?.calling_status || 'Pending Confirmation');
  const [currentProductCategory, setCurrentProductCategory] = useState(lead?.product_category || '');
  const [currentInterestedProducts, setCurrentInterestedProducts] = useState(() => normalizeInterestedProducts(lead?.interested_products));
  const [isProductDropdownOpen, setIsProductDropdownOpen] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [catalogProducts, setCatalogProducts] = useState(
    () => getCachedActiveProductsSync(lead?.tenant_id || lead?.our_company || company || '') || []
  );
  const [isLoadingProducts, setIsLoadingProducts] = useState(false);
  const [productsLoadError, setProductsLoadError] = useState('');
  const productDropdownRef = useRef(null);
  const productFetchSeqRef = useRef(0);
  const productSaveTimerRef = useRef(null);
  const pendingProductsSaveRef = useRef(null);
  const flushProductsSaveRef = useRef(null);
  const activeLeadIdRef = useRef(lead?.id || null);
  const [savingField, setSavingField] = useState(null);
  const [savedFieldSuccess, setSavedFieldSuccess] = useState(null);
  const [clientStatuses, setClientStatuses] = useState(DEFAULT_CLIENT_STATUSES);
  const [priorities, setPriorities] = useState(DEFAULT_PRIORITIES);
  const [businessTypes, setBusinessTypes] = useState(DEFAULT_BUSINESS_TYPES);
  const [isTransferringParty, setIsTransferringParty] = useState(false);
  const [transferredPartyCode, setTransferredPartyCode] = useState(null);

  const handleTransferToPartyMaster = async () => {
    if (!lead || isTransferringParty) return;
    const ok = await crmConfirm(
      `Kya aap "${lead.company || lead.name}" ko Party Master (S00) me confirm & transfer karna chahte hain?\n\nConfirm hone ke baad Party Master S00 me draft ban jayega aur lead freeze ho jayegi.`
    );
    if (!ok) return;

    setIsTransferringParty(true);
    try {
      const res = await sendLeadToParty(lead.id, userId);
      if (res && res.success) {
        setTransferredPartyCode(res.partyCode);
        const newSt = res.newStatus || '8;02>Transfer to Party>Transferred to Party Master';
        setCurrentStatus(newSt);
        notifyLeadUpdate({ ...lead, status: newSt });
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('party_transferred_updated'));
        }
        alert(`Lead successfully confirmed & transferred to Party Master (S00) with Code: ${res.partyCode || 'PTY'}! It is now frozen in 08 - Transfer to Party.`);
      }
    } catch (err) {
      alert(err?.message || 'Failed to transfer lead to Party Master');
    } finally {
      setIsTransferringParty(false);
    }
  };

  // Voice-to-Text (Speech Recognition) states
  const [isListening, setIsListening] = useState(false);
  const [speechLang, setSpeechLang] = useState('hi-IN'); // 'hi-IN' (Hindi to Hinglish) or 'en-IN' (English)
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechError, setSpeechError] = useState(null);
  const [listeningTarget, setListeningTarget] = useState('note'); // 'note' | 'requirement'
  const listeningTargetRef = useRef('note');
  const isExplicitlyListeningRef = useRef(false);
  const latestInterimRef = useRef('');
  const recognitionRef = useRef(null);

  const notifyLeadUpdate = (updatedLeadObj) => {
    setActiveLead(prev => ({ ...(prev || {}), ...updatedLeadObj }));
    if (onLeadUpdate) {
      onLeadUpdate(updatedLeadObj);
    } else if (onUpdateLead) {
      onUpdateLead(updatedLeadObj);
    }
  };

  // Keyboard navigation: Alt+Left / Alt+Right for Prev/Next lead, Esc to close
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      const isInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        if (hasPrevLead) handleSafePrevLead();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        if (hasNextLead) handleSafeNextLead();
      } else if (!isInput && e.key === 'ArrowLeft') {
        if (hasPrevLead) handleSafePrevLead();
      } else if (!isInput && e.key === 'ArrowRight') {
        if (hasNextLead) handleSafeNextLead();
      } else if (e.key === 'Escape') {
        if (previewPhotoUrl) {
          setPreviewPhotoUrl(null);
          return;
        }
        if (editingFieldTask) {
          setEditingFieldTask(null);
          return;
        }
        if (showFieldAssignModal) {
          setShowFieldAssignModal(false);
          return;
        }
        if (fieldTaskSuccessModal) {
          setFieldTaskSuccessModal(null);
          return;
        }
        handleSafeClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, hasNextLead, hasPrevLead, handleSafeNextLead, handleSafePrevLead, handleSafeClose, previewPhotoUrl, editingFieldTask, showFieldAssignModal, fieldTaskSuccessModal]);

  useEffect(() => {
    const l = activeLead || lead;
    if (l?.status) {
      setCurrentStatus(l.status);
    }
    if (l) {
      setCurrentClientStatus(l.client_status || l.clientStatus || 'None');
      setCurrentPriority(l.priority || 'LP00: None');
      setCurrentBusinessType(l.business_type || '');
      setCurrentRequirement(l.requirement || '');
      setCurrentInvestment(l.investment || '');
      setCurrentBuyingTimeline(l.buying_timeline || '');
      setCurrentCallingStatus(l.calling_status || 'Pending Confirmation');
      setCurrentProductCategory(l.product_category || '');
      setCurrentInterestedProducts(normalizeInterestedProducts(l.interested_products));
    }
  }, [lead?.id, activeLead?.status, activeLead?.client_status, activeLead?.clientStatus, activeLead?.priority, activeLead?.business_type, activeLead?.requirement, activeLead?.investment, activeLead?.buying_timeline, activeLead?.calling_status, activeLead?.product_category, activeLead?.interested_products, stages]);

  useEffect(() => {
    activeLeadIdRef.current = lead?.id || null;
  }, [lead?.id]);

  useEffect(() => {
    return () => {
      if (productSaveTimerRef.current) {
        clearTimeout(productSaveTimerRef.current);
        productSaveTimerRef.current = null;
      }
      if (pendingProductsSaveRef.current) {
        flushProductsSaveRef.current?.();
      }
    };
  }, []);

  // Canonical tenant key ensures NSMLR, NSTLP, and tenant UUID all share ONE LocalDB cache entry
  const rawProductTenantInput = String(activeLead?.tenant_id || lead?.tenant_id || activeLead?.our_company || lead?.our_company || company || '').trim();
  const canonicalProductTenant = useMemo(() => resolveCanonicalProductTenant(rawProductTenantInput), [rawProductTenantInput]);
  const productTenantKey = canonicalProductTenant.key;
  const productTenantId = canonicalProductTenant.tenantId;

  const loadActiveCatalogProducts = useCallback(async (forceRefresh = false) => {
    if (!productTenantKey) return;
    const seq = ++productFetchSeqRef.current;
    const syncCached = getCachedActiveProductsSync(productTenantId || productTenantKey);
    const hasSyncCache = Array.isArray(syncCached) && syncCached.length > 0;
    if (hasSyncCache) {
      setCatalogProducts(syncCached);
      setProductsLoadError('');
    }
    if (forceRefresh || !hasSyncCache) {
      setIsLoadingProducts(true);
    }
    setProductsLoadError('');
    try {
      const outcome = await syncTenantProductsDelta({
        supabase,
        tenantInput: productTenantId || productTenantKey,
        forceFull: forceRefresh,
        fallbackLoader: (meta) => getTenantProducts(meta.tenantId || meta.key, 'ALL'),
        onCached: (activeCached) => {
          if (seq === productFetchSeqRef.current && Array.isArray(activeCached) && activeCached.length > 0) {
            setCatalogProducts(activeCached);
            setProductsLoadError('');
            if (!forceRefresh) setIsLoadingProducts(false);
          }
        }
      });
      if (seq !== productFetchSeqRef.current) return;
      if (outcome?.success) {
        setCatalogProducts(Array.isArray(outcome.products) ? outcome.products : []);
        setProductsLoadError('');
      } else {
        setProductsLoadError(outcome?.error || 'Could not load active product list.');
      }
    } catch (err) {
      if (seq === productFetchSeqRef.current) {
        setProductsLoadError(err?.message || 'Could not load active product list.');
      }
    } finally {
      if (seq === productFetchSeqRef.current) setIsLoadingProducts(false);
    }
  }, [productTenantKey, productTenantId, supabase]);

  useEffect(() => {
    if (!isOpen || !productTenantKey) return;
    loadActiveCatalogProducts(false);
  }, [isOpen, productTenantKey, loadActiveCatalogProducts]);

  useEffect(() => {
    if (typeof window === 'undefined' || !isOpen) return;
    const onProductsUpdated = () => { loadActiveCatalogProducts(true); };
    window.addEventListener('crm_products_updated', onProductsUpdated);
    return () => window.removeEventListener('crm_products_updated', onProductsUpdated);
  }, [isOpen, loadActiveCatalogProducts]);

  useEffect(() => {
    if (!isProductDropdownOpen) return;
    const handleOutside = (e) => {
      if (productDropdownRef.current && !productDropdownRef.current.contains(e.target)) {
        if (pendingProductsSaveRef.current) flushProductsSaveRef.current?.();
        setIsProductDropdownOpen(false);
      }
    };
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        if (pendingProductsSaveRef.current) flushProductsSaveRef.current?.();
        setIsProductDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isProductDropdownOpen]);

  const categoryActiveProducts = useMemo(
    () => filterActiveProductsByCategory(catalogProducts, currentProductCategory),
    [catalogProducts, currentProductCategory]
  );

  const visibleProductOptions = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return categoryActiveProducts;
    return categoryActiveProducts.filter(p =>
      p.name.toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      p.sub_category.toLowerCase().includes(q) ||
      p.category.toLowerCase().includes(q)
    );
  }, [categoryActiveProducts, productSearch]);

  useEffect(() => {
    if (propStages && propStages.length > 0) {
      setStages(propStages);
    }
    const loadConfig = () => {
      try {
        const saved = localStorage.getItem('crm_config');
        if (saved) {
          const parsed = JSON.parse(saved);
          if ((!propStages || propStages.length === 0) && parsed.stages && parsed.stages.length > 0 && typeof parsed.stages[0] === 'object' && parsed.stages[0].substages) {
            setStages(parsed.stages);
          }
          if (parsed.clientStatuses && Array.isArray(parsed.clientStatuses) && parsed.clientStatuses.length > 0) {
            setClientStatuses(parsed.clientStatuses);
          }
          if (parsed.priorities && Array.isArray(parsed.priorities) && parsed.priorities.length > 0) {
            setPriorities(parsed.priorities);
          }
          if (parsed.businessTypes && Array.isArray(parsed.businessTypes) && parsed.businessTypes.length > 0) {
            setBusinessTypes(parsed.businessTypes);
          }
        }
      } catch (e) {}
    };
    loadConfig();
    if (typeof window !== 'undefined') {
      window.addEventListener('crm_config_updated', loadConfig);
      return () => window.removeEventListener('crm_config_updated', loadConfig);
    }
  }, [propStages]);

  // Robust Speech Recognition Controller with Hindi-to-Hinglish Transliteration
  const stopListening = () => {
    isExplicitlyListeningRef.current = false;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.stop();
      } catch (e) {}
      recognitionRef.current = null;
    }

    // Immediately commit any pending interim transcript converted to Hinglish
    if (latestInterimRef.current) {
      const pending = hindiToHinglish(latestInterimRef.current).trim();
      if (pending) {
        if (listeningTargetRef.current === 'requirement') {
          setCurrentRequirement(prev => {
            const t = (prev || '').trim();
            return t ? `${t} ${pending}` : pending;
          });
        } else {
          setNewNote(prev => {
            const t = (prev || '').trim();
            return t ? `${t} ${pending}` : pending;
          });
        }
      }
      latestInterimRef.current = '';
    }

    setIsListening(false);
    setInterimTranscript('');
  };

  const handleMinimizeProfile = () => {
    const pendingNote = listeningTargetRef.current === 'note' && latestInterimRef.current
      ? hindiToHinglish(latestInterimRef.current).trim()
      : '';
    if (isListening) stopListening();
    triggerSafeAutoCheckout('auto_minimize');

    onMinimizeProfile({
      name: currentLead.name,
      reference: currentLead.lead_ref_id,
      draft: {
        note: pendingNote ? [newNote.trim(), pendingNote].filter(Boolean).join(' ') : newNote,
        status: statusForNewNote,
        isMaximized
      }
    });
  };

  const startListening = (target = 'note', langToUse = speechLang) => {
    if (typeof window === 'undefined') return;
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert('Voice dictation is not supported in this browser. Please use Google Chrome or Microsoft Edge.');
      return;
    }

    // Mark that user actively wants to listen
    isExplicitlyListeningRef.current = true;
    stopListening();
    isExplicitlyListeningRef.current = true;

    try {
      const recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = langToUse || 'hi-IN';

      listeningTargetRef.current = target;
      setListeningTarget(target);
      setSpeechError(null);
      latestInterimRef.current = '';

      recognition.onstart = () => {
        setIsListening(true);
        setSpeechError(null);
      };

      recognition.onresult = (event) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalChunk += transcript;
          } else {
            interimChunk += transcript;
          }
        }

        if (finalChunk) {
          latestInterimRef.current = '';
          const convertedFinal = hindiToHinglish(finalChunk).trim();
          if (convertedFinal) {
            if (listeningTargetRef.current === 'requirement') {
              setCurrentRequirement(prev => {
                const trimmed = (prev || '').trim();
                return trimmed ? `${trimmed} ${convertedFinal}` : convertedFinal;
              });
            } else {
              setNewNote(prev => {
                const trimmed = (prev || '').trim();
                return trimmed ? `${trimmed} ${convertedFinal}` : convertedFinal;
              });
            }
          }
        } else {
          latestInterimRef.current = interimChunk;
        }

        const convertedInterim = hindiToHinglish(interimChunk);
        setInterimTranscript(convertedInterim);
      };

      recognition.onerror = (e) => {
        console.warn('SpeechRecognition error:', e.error);
        if (e.error === 'not-allowed') {
          setSpeechError('Microphone permission denied. Please allow microphone in your browser settings.');
          stopListening();
        } else if (e.error === 'no-speech') {
          // Do NOT stop listening on silence!
        } else if (e.error === 'network') {
          console.warn('Speech recognition network retry...');
        } else {
          setSpeechError(`Voice: ${e.error}`);
        }
      };

      recognition.onend = () => {
        // Automatically restart if user hasn't clicked Stop
        if (isExplicitlyListeningRef.current) {
          try {
            recognition.start();
          } catch (err) {
            setTimeout(() => {
              if (isExplicitlyListeningRef.current && recognitionRef.current) {
                try {
                  recognitionRef.current.start();
                } catch (e) {}
              }
            }, 100);
          }
        } else {
          stopListening();
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      console.warn('Could not start speech recognition:', err);
      setSpeechError('Failed to initialize microphone.');
      setIsListening(false);
      isExplicitlyListeningRef.current = false;
    }
  };

  const toggleSpeechRecognition = (target = 'note') => {
    if (isListening && listeningTargetRef.current === target) {
      stopListening();
    } else {
      startListening(target, speechLang);
    }
  };

  const toggleSpeechLanguage = () => {
    const nextLang = speechLang.startsWith('en') ? 'hi-IN' : 'en-IN';
    setSpeechLang(nextLang);
    if (isListening) {
      startListening(listeningTargetRef.current, nextLang);
    }
  };

  // Stop listening when modal closes or unmounts
  useEffect(() => {
    return () => {
      stopListening();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopListening();
    }
  }, [isOpen]);

  const handleStatusUpdate = async (newStatus) => {
    if (!newStatus || isUpdatingStatus || !lead?.id) return;
    if (!requireWorkCheckIn('Lead Status अपडेट')) return;
    workSessionBarRef.current?.recordAction?.('status_changed');

    const formattedNewStatus = formatPanelStatus(statusOnSelection(newStatus, mode), stages);
    if (formattedNewStatus === currentStatus) return;

    const oldStatus = currentStatus || formatPanelStatus(currentLead.status, stages) || '01 - New Stage';
    const nowIso = new Date().toISOString();
    const actor = normalizeEmployeeName(userName || 'Agent');
    const noteText = `Status changed from ${oldStatus} to ${formattedNewStatus}`;

    const statusNote = {
      id: `local_note_${Date.now()}`,
      lead_id: currentLead.id || lead.id,
      note_text: noteText,
      created_by: actor,
      created_at: nowIso
    };

    setCurrentStatus(formattedNewStatus);
    setNotes(prev => [statusNote, ...prev]);

    const updatedLeadObj = {
      ...currentLead,
      status: formattedNewStatus,
      last_status: formattedNewStatus,
      updated_at: nowIso,
      last_timestamp: nowIso,
      latest_remark: noteText,
      is_offline_pending: false
    };

    notifyLeadUpdate(updatedLeadObj);

    setIsUpdatingStatus(true);
    try {
      const { error: updateError } = await supabase.from('leads').update({
        status: formattedNewStatus
      }).eq('id', lead.id);

      if (updateError) {
        console.error('Lead status update error from Supabase:', updateError);
        throw updateError;
      }

      const { data: insertedNote, error: noteError } = await supabase.from('lead_notes').insert([{
        lead_id: lead.id,
        note_text: noteText,
        created_by: actor
      }]).select().single();

      if (noteError) {
        console.warn('Note insert warning in Supabase:', noteError.message || noteError);
      } else if (insertedNote) {
        setNotes(prev => prev.map(n => n.id === statusNote.id ? insertedNote : n));
      }

      try {
        await logAuditAction('Stage Changed', `Changed status of lead "${lead.company || lead.name || lead.lead_ref_id || lead.id}" to "${formattedNewStatus}" via History Panel`);
      } catch (e) {}

      try {
        triggerWhatsappAutomationForStage(lead.id, formattedNewStatus);
        triggerEmailAutomationForStage(lead.id, formattedNewStatus);
      } catch (e) {}

      // Automatic Transfer to Party Master S00 only when status explicitly indicates transfer (not pending)
      const isTransferStatus = (formattedNewStatus || '').toLowerCase().includes('transferred to party master') || 
                               (formattedNewStatus || '').toLowerCase().includes('transfer to party master');
      if (isTransferStatus) {
        try {
          const transferRes = await sendLeadToParty(lead.id, userId);
          if (transferRes?.success) {
            setTransferredPartyCode(transferRes.partyCode);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('party_transferred_updated'));
            }
          }
        } catch (transErr) {
          console.warn("Automatic transfer to party master notice from profile panel:", transErr.message || transErr);
        }
      }

      setStatusUpdateSuccess(true);
      showSyncToast(`✅ Saved to Supabase: Status changed to "${formattedNewStatus}"!`, 'success', 3500);
      setTimeout(() => setStatusUpdateSuccess(false), 2000);
    } catch (err) {
      console.error('Status update failed, enqueueing offline fallback:', err?.message || err?.details || JSON.stringify(err));
      try {
        const check = canPerformOfflineAction('leadStatusUpdate');
        if (check.allowed) {
          await enqueueOfflineAction('update', 'lead', {
            id: lead.id,
            status: formattedNewStatus
          });
          await enqueueOfflineAction('create', 'lead_note', {
            lead_id: lead.id,
            note_text: noteText,
            created_by: actor
          });
          showSyncToast(`⚠️ Cloud save failed (${err?.message || 'Network issue'}). Saved in Offline Sync Center & auto-syncing!`, 'warning', 6000);
        } else {
          showSyncToast(check.reason, 'error', 6000);
        }
      } catch (queueErr) {
        console.warn('Offline fallback queue error:', queueErr);
        showSyncToast(`❌ Error saving status: ${err?.message || 'Unknown error'}`, 'error', 6000);
      }
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleAttributeUpdate = async (fieldKey, newValue, displayLabel) => {
    if (!currentLead || !currentLead.id || !fieldKey) return;

    const storedVal = (currentLead[fieldKey] !== undefined && currentLead[fieldKey] !== null) ? String(currentLead[fieldKey]).trim() : '';
    const cleanNewVal = (newValue !== undefined && newValue !== null) ? String(newValue).trim() : '';

    if (savingField === fieldKey) return;
    if (storedVal === cleanNewVal) return;
    if (!requireWorkCheckIn(displayLabel || 'Lead Detail अपडेट')) return;
    workSessionBarRef.current?.recordAction?.('field_updated');

    if (fieldKey === 'client_status') setCurrentClientStatus(newValue);
    else if (fieldKey === 'priority') setCurrentPriority(newValue);
    else if (fieldKey === 'business_type') setCurrentBusinessType(newValue);
    else if (fieldKey === 'requirement') setCurrentRequirement(newValue);
    else if (fieldKey === 'investment') setCurrentInvestment(newValue);
    else if (fieldKey === 'buying_timeline') setCurrentBuyingTimeline(newValue);

    const nowIso = new Date().toISOString();
    const actor = normalizeEmployeeName(userName || 'Agent');
    const label = displayLabel || fieldKey;
    const noteText = `${label} updated to: ${newValue || 'None'}`;

    const newLocalNote = {
      id: `local_attr_${Date.now()}`,
      lead_id: currentLead.id,
      note_text: noteText,
      created_by: actor,
      created_at: nowIso
    };

    setNotes(prev => [newLocalNote, ...prev]);

    const updatedLeadObj = {
      ...currentLead,
      [fieldKey]: newValue,
      updated_at: nowIso,
      last_timestamp: nowIso,
      is_offline_pending: false
    };

    notifyLeadUpdate(updatedLeadObj);

    setSavingField(fieldKey);
    try {
      const updatePayload = {
        [fieldKey]: newValue
      };

      const { error: updateError } = await supabase.from('leads').update(updatePayload).eq('id', lead.id);
      if (updateError) {
        if (updateError.code === 'PGRST204' && fieldKey === 'client_status') {
          console.warn('client_status column does not exist on leads table yet. Please run migrations/24_add_client_status.sql in Supabase SQL editor.');
        } else {
          throw updateError;
        }
      }

      const { data: insertedNote, error: noteError } = await supabase.from('lead_notes').insert([{
        lead_id: lead.id,
        note_text: noteText,
        created_by: actor
      }]).select().single();

      if (!noteError && insertedNote) {
        setNotes(prev => prev.map(n => n.id === newLocalNote.id ? insertedNote : n));
      }

      try {
        await logAuditAction('Update Lead', `Updated ${label} of lead "${lead.company || lead.name || lead.lead_ref_id || lead.id}" to "${newValue}" via History Panel`);
      } catch (e) {}

      setSavedFieldSuccess(fieldKey);
      showSyncToast(`✅ Saved to Supabase: ${label} updated to "${newValue}"!`, 'success', 3500);
      setTimeout(() => setSavedFieldSuccess(null), 2000);
    } catch (err) {
      console.error(`${fieldKey} update failed, enqueueing offline fallback:`, err?.message || err?.details || JSON.stringify(err));
      try {
        const check = canPerformOfflineAction('profileEdit');
        if (check.allowed) {
          await enqueueOfflineAction('update', 'lead', {
            id: lead.id,
            [fieldKey]: newValue
          });
          await enqueueOfflineAction('create', 'lead_note', {
            lead_id: lead.id,
            note_text: noteText,
            created_by: actor
          });
          showSyncToast(`⚠️ Cloud save failed (${err?.message || 'Network issue'}). Saved in Offline Sync Center & auto-syncing!`, 'warning', 6000);
        } else {
          showSyncToast(check.reason, 'error', 6000);
        }
      } catch (queueErr) {
        console.warn('Offline fallback queue error:', queueErr);
        showSyncToast(`❌ Error saving ${label}: ${err?.message || 'Unknown error'}`, 'error', 6000);
      }
    } finally {
      setSavingField(null);
    }
  };

  // Atomic updater for Calling Status & Product Category (+ auto-clear incompatible products)
  const saveLeadAttributesPatch = async (patchObj, spinnerKey, displayLabel, noteTextOverride) => {
    if (!currentLead || !currentLead.id || !patchObj || Object.keys(patchObj).length === 0) return false;
    if (savingField === spinnerKey) return false;
    if (!requireWorkCheckIn(displayLabel || 'Lead Detail अपडेट')) return false;
    workSessionBarRef.current?.recordAction?.('field_updated');

    const prevCallingStatus = currentCallingStatus;
    const prevCategory = currentProductCategory;
    const prevProducts = currentInterestedProducts;

    if (patchObj.calling_status !== undefined) setCurrentCallingStatus(patchObj.calling_status || 'Pending Confirmation');
    if (patchObj.product_category !== undefined) setCurrentProductCategory(patchObj.product_category || '');
    if (patchObj.interested_products !== undefined) setCurrentInterestedProducts(normalizeInterestedProducts(patchObj.interested_products));

    const nowIso = new Date().toISOString();
    const actor = normalizeEmployeeName(userName || 'Agent');
    const label = displayLabel || spinnerKey;
    const noteText = noteTextOverride || `${label} updated`;

    const newLocalNote = {
      id: `local_attr_${Date.now()}`,
      lead_id: currentLead.id,
      note_text: noteText,
      created_by: actor,
      created_at: nowIso
    };
    setNotes(prev => [newLocalNote, ...prev]);

    const updatedLeadObj = {
      ...currentLead,
      ...patchObj,
      updated_at: nowIso,
      last_timestamp: nowIso,
      is_offline_pending: false
    };
    notifyLeadUpdate(updatedLeadObj);

    setSavingField(spinnerKey);
    try {
      const { error: updateError } = await supabase.from('leads').update(patchObj).eq('id', lead.id);
      if (updateError) {
        if (updateError.code === 'PGRST204') {
          if (patchObj.calling_status !== undefined) setCurrentCallingStatus(prevCallingStatus);
          if (patchObj.product_category !== undefined) setCurrentProductCategory(prevCategory);
          if (patchObj.interested_products !== undefined) setCurrentInterestedProducts(prevProducts);
          setNotes(prev => prev.filter(n => n.id !== newLocalNote.id));
          notifyLeadUpdate({ ...currentLead });
          showSyncToast('⚠️ Database columns missing. Please run migrations/20261219_leads_calling_and_product_fields.sql in Supabase SQL Editor.', 'warning', 7000);
          return false;
        }
        throw updateError;
      }

      const { data: insertedNote, error: noteError } = await supabase.from('lead_notes').insert([{
        lead_id: lead.id,
        note_text: noteText,
        created_by: actor
      }]).select().single();

      if (!noteError && insertedNote) {
        setNotes(prev => prev.map(n => n.id === newLocalNote.id ? insertedNote : n));
      }

      Promise.resolve(
        logAuditAction('Update Lead', `${noteText} for lead "${lead.company || lead.name || lead.lead_ref_id || lead.id}" via History Panel`)
      ).catch(() => {});

      setSavedFieldSuccess(spinnerKey);
      showSyncToast(`✅ ${noteText}`, 'success', 3500);
      setTimeout(() => setSavedFieldSuccess(null), 2000);
      return true;
    } catch (err) {
      console.error(`${spinnerKey} update failed, enqueueing offline fallback:`, err?.message || err?.details || JSON.stringify(err));
      try {
        const check = canPerformOfflineAction('profileEdit');
        if (check.allowed) {
          await enqueueOfflineAction('update', 'lead', { id: lead.id, ...patchObj });
          await enqueueOfflineAction('create', 'lead_note', { lead_id: lead.id, note_text: noteText, created_by: actor });
          showSyncToast(`⚠️ Cloud save failed (${err?.message || 'Network issue'}). Saved in Offline Sync Center & auto-syncing!`, 'warning', 6000);
          return true;
        }
        showSyncToast(check.reason, 'error', 6000);
        return false;
      } catch (queueErr) {
        console.warn('Offline fallback queue error:', queueErr);
        showSyncToast(`❌ Error saving ${label}: ${err?.message || 'Unknown error'}`, 'error', 6000);
        return false;
      }
    } finally {
      setSavingField(null);
    }
  };

  const handleCallingStatusChange = async (nextVal) => {
    const cleanVal = String(nextVal || 'Pending Confirmation').trim();
    const stored = String(currentLead?.calling_status || 'Pending Confirmation').trim();
    if (cleanVal === stored && currentCallingStatus === cleanVal) return;
    await saveLeadAttributesPatch(
      { calling_status: cleanVal },
      'calling_status',
      'Calling Status',
      `Calling Status updated to: ${cleanVal}`
    );
  };

  const handleProductCategoryChange = async (nextCat) => {
    const cleanCat = String(nextCat || '').trim();
    if (cleanCat === String(currentProductCategory || '').trim()) return;

    if (productSaveTimerRef.current) {
      clearTimeout(productSaveTimerRef.current);
      productSaveTimerRef.current = null;
    }
    const baseSelected = pendingProductsSaveRef.current?.leadId === currentLead?.id
      ? pendingProductsSaveRef.current.nextList
      : currentInterestedProducts;
    pendingProductsSaveRef.current = null;

    const patch = { product_category: cleanCat || null };
    let noteText = `Product Category updated to: ${cleanCat || 'None'}`;

    if (baseSelected.length > 0) {
      if (!cleanCat) {
        patch.interested_products = [];
        noteText += ` (Cleared ${baseSelected.length} selected product${baseSelected.length > 1 ? 's' : ''})`;
      } else if (catalogProducts.length > 0) {
        const validSet = new Set(filterActiveProductsByCategory(catalogProducts, cleanCat).map(p => p.name.toLowerCase()));
        const kept = baseSelected.filter(name => validSet.has(name.toLowerCase()));
        if (kept.length !== baseSelected.length) {
          patch.interested_products = kept;
          const removedCount = baseSelected.length - kept.length;
          noteText += ` (Removed ${removedCount} incompatible product${removedCount > 1 ? 's' : ''})`;
        } else if (baseSelected !== currentInterestedProducts) {
          patch.interested_products = baseSelected;
        }
      }
    }

    setProductSearch('');
    setIsProductDropdownOpen(false);
    await saveLeadAttributesPatch(patch, 'product_category', 'Product Category', noteText);
  };

  const flushPendingProductsSave = async () => {
    if (productSaveTimerRef.current) {
      clearTimeout(productSaveTimerRef.current);
      productSaveTimerRef.current = null;
    }
    const pending = pendingProductsSaveRef.current;
    pendingProductsSaveRef.current = null;
    if (!pending || !pending.leadId) return true;

    const { leadId: targetLeadId, category: targetCategory, nextList, leadSnapshot, prevSavedList } = pending;
    const cleanNext = normalizeInterestedProducts(nextList);
    const prevKey = normalizeInterestedProducts(prevSavedList).slice().sort().join('||').toLowerCase();
    const nextKey = cleanNext.slice().sort().join('||').toLowerCase();
    if (prevKey === nextKey) return true;

    const isSameLeadOpen = activeLeadIdRef.current === targetLeadId;
    const nowIso = new Date().toISOString();
    const actor = normalizeEmployeeName(userName || 'Agent');
    const preview = cleanNext.length === 0
      ? 'None'
      : (cleanNext.length <= 3 ? cleanNext.join(', ') : `${cleanNext.slice(0, 3).join(', ')} (+${cleanNext.length - 3} more)`);
    const noteText = `Product List (${targetCategory || 'All'}) updated (${cleanNext.length}): ${preview}`;

    const localNoteId = `local_prod_${Date.now()}`;
    const updatedLeadObj = {
      ...(leadSnapshot || {}),
      id: targetLeadId,
      interested_products: cleanNext,
      updated_at: nowIso,
      last_timestamp: nowIso,
      is_offline_pending: false
    };

    if (isSameLeadOpen) {
      setNotes(prev => [{ id: localNoteId, lead_id: targetLeadId, note_text: noteText, created_by: actor, created_at: nowIso }, ...prev]);
      notifyLeadUpdate(updatedLeadObj);
      setSavingField('interested_products');
    } else if (typeof onLeadUpdate === 'function') {
      onLeadUpdate(updatedLeadObj);
    }

    try {
      const { error: updateError } = await supabase
        .from('leads')
        .update({ interested_products: cleanNext })
        .eq('id', targetLeadId);
      if (updateError) {
        if (updateError.code === 'PGRST204') {
          if (isSameLeadOpen) {
            setCurrentInterestedProducts(normalizeInterestedProducts(prevSavedList));
            setNotes(prev => prev.filter(n => n.id !== localNoteId));
          }
          showSyncToast('⚠️ Database columns missing. Please run migrations/20261219_leads_calling_and_product_fields.sql in Supabase SQL Editor.', 'warning', 7000);
          return false;
        }
        throw updateError;
      }

      const { data: insertedNote, error: noteError } = await supabase
        .from('lead_notes')
        .insert([{ lead_id: targetLeadId, note_text: noteText, created_by: actor }])
        .select()
        .single();
      if (!noteError && insertedNote && activeLeadIdRef.current === targetLeadId) {
        setNotes(prev => prev.map(n => n.id === localNoteId ? insertedNote : n));
      }

      Promise.resolve(
        logAuditAction('Update Lead', `${noteText} for lead "${leadSnapshot?.company || leadSnapshot?.name || leadSnapshot?.lead_ref_id || targetLeadId}" via History Panel`)
      ).catch(() => {});

      if (activeLeadIdRef.current === targetLeadId) {
        setSavedFieldSuccess('interested_products');
        showSyncToast(`✅ ${noteText}`, 'success', 3000);
        setTimeout(() => setSavedFieldSuccess(null), 1800);
      }
      return true;
    } catch (err) {
      console.error('interested_products update failed, enqueueing offline fallback:', err?.message || err?.details || JSON.stringify(err));
      try {
        const check = canPerformOfflineAction('profileEdit');
        if (check.allowed) {
          await enqueueOfflineAction('update', 'lead', { id: targetLeadId, interested_products: cleanNext });
          await enqueueOfflineAction('create', 'lead_note', { lead_id: targetLeadId, note_text: noteText, created_by: actor });
          showSyncToast(`⚠️ Cloud save failed (${err?.message || 'Network issue'}). Saved in Offline Sync Center & auto-syncing!`, 'warning', 6000);
          return true;
        }
        showSyncToast(check.reason, 'error', 6000);
        return false;
      } catch (queueErr) {
        console.warn('Offline fallback queue error:', queueErr);
        showSyncToast(`❌ Error saving Product List: ${err?.message || 'Unknown error'}`, 'error', 6000);
        return false;
      }
    } finally {
      if (activeLeadIdRef.current === targetLeadId) {
        setSavingField(null);
      }
    }
  };

  useEffect(() => {
    flushProductsSaveRef.current = flushPendingProductsSave;
  });

  const scheduleProductsAutoSave = (nextList, immediate = false) => {
    if (!currentLead?.id) return;
    if (!requireWorkCheckIn('Interested Products अपडेट')) return;
    workSessionBarRef.current?.recordAction?.('field_updated');

    const cleanNext = normalizeInterestedProducts(nextList);
    const prevSaved = pendingProductsSaveRef.current?.leadId === currentLead.id
      ? pendingProductsSaveRef.current.prevSavedList
      : normalizeInterestedProducts(currentLead?.interested_products);

    setCurrentInterestedProducts(cleanNext);
    pendingProductsSaveRef.current = {
      leadId: currentLead.id,
      category: currentProductCategory,
      nextList: cleanNext,
      prevSavedList: prevSaved,
      leadSnapshot: currentLead
    };

    if (productSaveTimerRef.current) {
      clearTimeout(productSaveTimerRef.current);
      productSaveTimerRef.current = null;
    }
    if (immediate) {
      flushPendingProductsSave();
    } else {
      productSaveTimerRef.current = setTimeout(() => {
        productSaveTimerRef.current = null;
        flushPendingProductsSave();
      }, 600);
    }
  };

  const callFetchSeqRef = useRef(0);
  const followUpTimerRef = useRef(null);

  const refreshNotesFromDb = useCallback(async (targetLeadId) => {
    const lid = targetLeadId || lead?.id;
    if (!lid || typeof supabase?.from !== 'function') return;
    let allNotes = [];
    let from = 0;
    const pageSize = 1000;
    while (true) {
      const { data, error } = await supabase
        .from('lead_notes')
        .select('*')
        .eq('lead_id', lid)
        .order('created_at', { ascending: false })
        .range(from, from + pageSize - 1);
      if (error || !data || data.length === 0) break;
      allNotes = [...allNotes, ...data];
      if (data.length < pageSize) break;
      from += pageSize;
    }
    if (lid !== lead?.id) return;
    const seen = new Set();
    const deduped = allNotes.filter(n => {
      if (!n) return false;
      const idKey = n.id ? String(n.id) : `${n.created_at}_${n.note_text}`;
      if (seen.has(idKey)) return false;
      seen.add(idKey);
      return true;
    });
    setNotes(deduped);
  }, [lead?.id, supabase]);

  const fetchCalls = async (sourceLeadOverride = null) => {
    const src = sourceLeadOverride || (activeLead?.id === lead?.id ? activeLead : lead);
    if (!src) return;
    const targetId = src.id;
    const seq = ++callFetchSeqRef.current;
    setIsLoadingCalls(true);
    try {
      const rawList = [
        src.phone,
        src.cp1_mobile_1,
        src.business_contact_1,
        src.business_contact_2,
        src.business_alt_1,
        src.business_alt_2,
        src.cp1_mobile_2,
        src.cp1_alt_1,
        src.cp1_alt_2,
        src.cp2_mobile_1,
        src.cp2_mobile_2,
        src.cp2_alt_1,
        src.cp2_alt_2,
        src.cp3_mobile_1,
        src.cp3_mobile_2,
        src.cp3_alt_1,
        src.cp3_alt_2,
        src.mobile,
        src.contact_no_2,
        src.business_contact_in_aio,
        src.cp_mobile_in_aio,
        src['Business Contact in AIO'],
        src['CP Mobile in AIO'],
        src.business_contact_aio,
        src.cp_mobile_aio
      ];

      const res = await getLeadCallHistory(rawList, { leadId: targetId });
      if (seq === callFetchSeqRef.current && targetId === lead?.id && res && res.success && Array.isArray(res.data)) {
        setCallLogs(res.data);
      }
    } catch (err) {
      console.error("Error fetching call logs for lead:", err);
    } finally {
      if (seq === callFetchSeqRef.current) setIsLoadingCalls(false);
    }
  };

  useEffect(() => {
    if (!lead || !isOpen) return;

    if (followUpTimerRef.current) {
      clearTimeout(followUpTimerRef.current);
      followUpTimerRef.current = null;
    }

    setCurrentStatus(lead.status);
    setTransferredPartyCode(null);
    setCurrentClientStatus(lead.client_status || lead.clientStatus || 'None');
    setCurrentPriority(lead.priority || 'LP00: None');
    setCurrentBusinessType(lead.business_type || '');
    setCurrentRequirement(lead.requirement || '');
    if (pendingProductsSaveRef.current && pendingProductsSaveRef.current.leadId !== lead.id) {
      flushProductsSaveRef.current?.();
    }
    setCurrentInvestment(lead.investment || '');
    setCurrentBuyingTimeline(lead.buying_timeline || '');
    setCurrentCallingStatus(lead.calling_status || 'Pending Confirmation');
    setCurrentProductCategory(lead.product_category || '');
    setCurrentInterestedProducts(normalizeInterestedProducts(lead.interested_products));
    setIsProductDropdownOpen(false);
    setProductSearch('');
    setSavingField(null);
    setSavedFieldSuccess(null);
    setNewNote(restoredProfileDraft?.note ?? '');
    setStatusForNewNote(restoredProfileDraft?.status ?? '');
    if (restoredProfileDraft) setIsMaximized(restoredProfileDraft.isMaximized);
    setInterimTranscript('');
    setCallLogs([]);

    // Immediately seed with existing notes (deduplicated)
    if (Array.isArray(lead.lead_notes)) {
      const seen = new Set();
      const deduped = lead.lead_notes.filter(n => {
        if (!n) return false;
        const idKey = n.id ? String(n.id) : `${n.created_at}_${n.note_text}`;
        if (seen.has(idKey)) return false;
        seen.add(idKey);
        return true;
      });
      setNotes([...deduped].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)));
    } else {
      setNotes([]);
    }

    // Set initial mode
    setIsEditing(mode === 'edit');
    
    // Set follow up date in strict IST (Asia/Kolkata)
    if (lead.follow_up_date) {
      setFollowUpDate(formatIsoToDatetimeLocalIST(lead.follow_up_date));
    } else {
      setFollowUpDate('');
    }

    // Initialize edit form
    setEditForm({
      name: lead.name,
      company: lead.company || '',
      email: lead.email || '',
      phone: lead.phone || '',
      business_type: lead.business_type || '',
      deal_value: lead.deal_value || 0,
      source: lead.source || 'Website'
    });

    refreshNotesFromDb(lead.id);
    fetchCalls(lead);

    // Fetch fresh lead details directly from Supabase on panel open to guarantee zero stale data
    let isMounted = true;
    const fetchFreshLead = async () => {
      try {
        const { data, error } = await supabase
          .from('leads')
          .select('*')
          .eq('id', lead.id)
          .single();

        if (!error && data && isMounted) {
          setActiveLead(prev => ({ ...(prev || {}), ...data }));
          if (data.status) setCurrentStatus(data.status);
          if (data.client_status !== undefined) setCurrentClientStatus(data.client_status || 'None');
          if (data.priority !== undefined) setCurrentPriority(data.priority || 'LP00: None');
          if (data.business_type !== undefined) setCurrentBusinessType(data.business_type || '');
          if (data.requirement !== undefined) setCurrentRequirement(data.requirement || '');
          if (data.investment !== undefined) setCurrentInvestment(data.investment || '');
          if (data.buying_timeline !== undefined) setCurrentBuyingTimeline(data.buying_timeline || '');
          if (data.calling_status !== undefined) setCurrentCallingStatus(data.calling_status || 'Pending Confirmation');
          if (data.product_category !== undefined) setCurrentProductCategory(data.product_category || '');
          if (data.interested_products !== undefined) setCurrentInterestedProducts(normalizeInterestedProducts(data.interested_products));
          setFollowUpDate(data.follow_up_date ? formatIsoToDatetimeLocalIST(data.follow_up_date) : '');
          fetchCalls(data);
          setEditForm(prev => ({
            ...prev,
            name: data.name || prev.name || '',
            company: data.company || '',
            email: data.email || '',
            phone: data.phone || '',
            business_type: data.business_type || '',
            deal_value: data.deal_value || 0,
            source: data.source || 'Website'
          }));
        }
      } catch (err) {
        console.warn('Could not fetch fresh lead row from Supabase:', err);
      }
    };
    fetchFreshLead();

    // Subscribe to lead updates in realtime
    const leadChannel = supabase
      .channel(`lead-data-${lead.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'leads', filter: `id=eq.${lead.id}` }, (payload) => {
        if (payload?.new) {
          setActiveLead(prev => ({ ...(prev || {}), ...payload.new }));
        }
      })
      .subscribe();

    // Subscribe to new notes
    const noteChannel = supabase
      .channel(`notes-${lead.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'lead_notes', filter: `lead_id=eq.${lead.id}` }, (payload) => {
        setNotes((prev) => {
          if (prev.some(note => note.id === payload.new.id)) return prev;
          return [payload.new, ...prev];
        });
      })
      .subscribe();

    // Build set of 10-digit phone numbers for this lead (split on real delimiters, never spaces)
    const leadPhoneDigits = new Set();
    [
      lead.phone,
      lead.cp1_mobile_1,
      lead.business_contact_1,
      lead.business_contact_2,
      lead.business_alt_1,
      lead.business_alt_2,
      lead.cp1_mobile_2,
      lead.cp1_alt_1,
      lead.cp1_alt_2,
      lead.cp2_mobile_1,
      lead.cp2_mobile_2,
      lead.cp2_alt_1,
      lead.cp2_alt_2,
      lead.cp3_mobile_1,
      lead.cp3_mobile_2,
      lead.cp3_alt_1,
      lead.cp3_alt_2,
      lead.mobile,
      lead.contact_no_2,
      lead.business_contact_in_aio,
      lead.cp_mobile_in_aio,
      lead['Business Contact in AIO'],
      lead['CP Mobile in AIO'],
      lead.business_contact_aio,
      lead.cp_mobile_aio
    ].forEach(item => {
      if (!item) return;
      String(item).split(/[,;|/\r\n]+/).forEach(tok => {
        const d = tok.replace(/\D/g, '');
        if (d.length >= 10) leadPhoneDigits.add(d.slice(-10));
      });
    });

    let callDebounceTimer = null;
    const debouncedFetchCalls = () => {
      if (callDebounceTimer) clearTimeout(callDebounceTimer);
      callDebounceTimer = setTimeout(() => {
        if (isMounted) fetchCalls();
      }, 1000);
    };

    // Subscribe to call session updates strictly for this lead's numbers (never company-wide when lead has no phones)
    const callChannel = supabase
      .channel(`lead-calls-${lead.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'call_sessions' }, (payload) => {
        if (leadPhoneDigits.size === 0) return;
        const row = payload?.new || payload?.old;
        if (!row) return;
        const custNum = row.customer_number ? String(row.customer_number).replace(/\D/g, '').slice(-10) : '';
        const agentNum = row.agent_number ? String(row.agent_number).replace(/\D/g, '').slice(-10) : '';
        if ((custNum.length === 10 && leadPhoneDigits.has(custNum)) || (agentNum.length === 10 && leadPhoneDigits.has(agentNum))) {
          debouncedFetchCalls();
        }
      })
      .subscribe();

    const handleCallEnded = () => {
      debouncedFetchCalls();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('crm:call-ended', handleCallEnded);
    }

    return () => {
      isMounted = false;
      if (callDebounceTimer) clearTimeout(callDebounceTimer);
      if (followUpTimerRef.current) {
        clearTimeout(followUpTimerRef.current);
        followUpTimerRef.current = null;
      }
      supabase.removeChannel(leadChannel);
      supabase.removeChannel(noteChannel);
      supabase.removeChannel(callChannel);
      if (typeof window !== 'undefined') {
        window.removeEventListener('crm:call-ended', handleCallEnded);
      }
    };
  }, [lead?.id, isOpen, restoredProfileDraft]);

  // Unified chronological timeline of notes & calls with strict key uniqueness
  const unifiedHistory = useMemo(() => {
    const list = [];
    const seenIds = new Set();

    // Format notes
    (notes || []).forEach((n, idx) => {
      const rawId = n.id ? String(n.id) : `idx_${idx}`;
      const uniqueId = `note_${rawId}`;
      if (seenIds.has(uniqueId)) return;
      seenIds.add(uniqueId);
      list.push({
        id: uniqueId,
        type: 'note',
        createdAt: n.created_at,
        text: n.note_text,
        createdBy: n.created_by,
        raw: n
      });
    });

    // Format calls
    (callLogs || []).forEach((c, idx) => {
      const rawId = c.id ? String(c.id) : `idx_${idx}`;
      const uniqueId = `call_${rawId}`;
      if (seenIds.has(uniqueId)) return;
      seenIds.add(uniqueId);
      list.push({
        id: uniqueId,
        type: 'call',
        createdAt: c.created_at || c.start_time,
        customerNumber: c.customer_number,
        callDirection: c.call_direction || 'outbound',
        isAiCall: Boolean(c.is_ai_call),
        aiSummary: c.ai_summary || '',
        status: c.status,
        hangupCause: c.hangup_cause,
        talkDuration: c.talk_duration_sec || 0,
        ringingDuration: c.ringing_duration_sec || 0,
        recordingUrl: c.recording_url,
        agentName: c.call_agents?.display_name || '',
        raw: c
      });
    });

    (fieldVisits || []).forEach(v => {
      const keyPrefix = v.entry_type === 'TASK' ? 'field_task' : 'field_visit';
      list.push({
        id: `${keyPrefix}_${v.id}`,
        type: 'field_visit',
        createdAt: v.created_at || v.check_in_time || v.scheduled_start_time,
        data: v
      });
    });

    // Sort descending (latest on top)
    list.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));

    if (historyFilter === 'calls') return list.filter(item => item.type === 'call');
    if (historyFilter === 'notes') return list.filter(item => item.type === 'note');
    if (historyFilter === 'field_visits') return list.filter(item => item.type === 'field_visit');
    return list;
  }, [notes, callLogs, fieldVisits, historyFilter]);

  const handleAddNote = async (e) => {
    e.preventDefault();
    const pendingInterim = (isListening && listeningTarget === 'note' && latestInterimRef.current)
      ? latestInterimRef.current.trim()
      : '';
    const combinedNoteText = [newNote.trim(), pendingInterim].filter(Boolean).join(' ').trim();
    if (!combinedNoteText && !statusForNewNote) return;
    if (!requireWorkCheckIn('Remark सेव')) return;
    workSessionBarRef.current?.recordAction?.('remark_added');

    if (isListening) {
      stopListening();
    }

    const actor = normalizeEmployeeName(userName || 'Agent');
    const nowIso = new Date().toISOString();
    const noteContent = combinedNoteText;
    const prevStatusSnapshot = currentStatus;
    const statusToUpdate = statusForNewNote && statusForNewNote !== currentStatus
      ? statusOnSelection(statusForNewNote, mode)
      : null;

    let localNotesToAdd = [];
    let createdNote = null;
    let statusNote = null;

    if (noteContent) {
      createdNote = {
        id: `local_note_${Date.now()}`,
        lead_id: lead.id,
        note_text: noteContent,
        created_by: actor,
        created_at: nowIso
      };
      localNotesToAdd.push(createdNote);
    }

    if (statusToUpdate) {
      statusNote = {
        id: `local_note_${Date.now() + 1}`,
        lead_id: lead.id,
        note_text: `Status changed from ${prevStatusSnapshot} to ${statusToUpdate}`,
        created_by: actor,
        created_at: nowIso
      };
      localNotesToAdd.push(statusNote);
      setCurrentStatus(statusToUpdate);
    }

    const updatedNotes = [...localNotesToAdd, ...notes];
    setNotes(updatedNotes);

    const updatedLeadObj = {
      ...currentLead,
      ...(statusToUpdate ? {
        status: statusToUpdate,
        last_status: prevStatusSnapshot || statusToUpdate
      } : {}),
      updated_at: nowIso,
      last_timestamp: nowIso,
      latest_remark: noteContent || `Status changed to ${statusToUpdate}`,
      lead_notes: updatedNotes,
      is_offline_pending: false
    };

    notifyLeadUpdate(updatedLeadObj);

    setNewNote('');
    setStatusForNewNote('');
    setInterimTranscript('');

    let noteSavedInCloud = false;
    let statusSavedInCloud = false;

    try {
      if (noteContent) {
        const { data: inserted, error: noteError } = await supabase
          .from('lead_notes')
          .insert([{ lead_id: lead.id, note_text: noteContent, created_by: actor }])
          .select()
          .single();

        if (noteError) throw noteError;
        noteSavedInCloud = true;
        if (inserted && createdNote) {
          setNotes((current) => current.map(n => n.id === createdNote.id ? inserted : n));
        }

        try {
          logAuditAction('Add Note', `Added note for lead "${currentLead.company || currentLead.name || currentLead.lead_ref_id || lead.id}": "${noteContent.substring(0, 50)}${noteContent.length > 50 ? '...' : ''}"`);
        } catch (e) {}
      }

      if (statusToUpdate) {
        const { error: statusError } = await supabase.from('leads').update({
          status: statusToUpdate,
          updated_at: nowIso
        }).eq('id', lead.id);

        if (statusError) throw statusError;
        statusSavedInCloud = true;

        const { data: insertedStatusNote } = await supabase
          .from('lead_notes')
          .insert([{
            lead_id: lead.id,
            note_text: `Status changed from ${prevStatusSnapshot} to ${statusToUpdate}`,
            created_by: actor
          }])
          .select()
          .single();

        if (insertedStatusNote && statusNote) {
          setNotes((current) => current.map(n => n.id === statusNote.id ? insertedStatusNote : n));
        }

        try {
          await logAuditAction('Stage Changed', `Changed status of lead "${currentLead.company || currentLead.name || currentLead.lead_ref_id || lead.id}" to "${statusToUpdate}" via History Panel`);
        } catch (e) {}

        try {
          triggerWhatsappAutomationForStage(lead.id, statusToUpdate);
          triggerEmailAutomationForStage(lead.id, statusToUpdate);
        } catch (e) {}

        const isTransferStatus = (statusToUpdate || '').toLowerCase().includes('transferred to party master') ||
                                 (statusToUpdate || '').toLowerCase().includes('transfer to party master');
        if (isTransferStatus) {
          try {
            const transferRes = await sendLeadToParty(lead.id, userId);
            if (transferRes?.success) {
              setTransferredPartyCode(transferRes.partyCode);
              if (typeof window !== 'undefined') {
                window.dispatchEvent(new CustomEvent('party_transferred_updated'));
              }
            }
          } catch (transErr) {
            console.warn("Automatic transfer to party master notice from note update:", transErr.message || transErr);
          }
        }
      }

      if (noteContent && statusToUpdate) {
        showSyncToast(`✅ Saved to Supabase: Note added & stage updated to "${statusToUpdate}"!`, 'success', 3500);
      } else if (noteContent) {
        showSyncToast('✅ Saved to Supabase: Note added successfully!', 'success', 3500);
      } else if (statusToUpdate) {
        showSyncToast(`✅ Saved to Supabase: Status changed to "${statusToUpdate}"!`, 'success', 3500);
      }
    } catch (netErr) {
      console.warn('Network addNote/status update failed, enqueueing offline fallback:', netErr?.message || netErr);
      try {
        if (noteContent && !noteSavedInCloud) {
          const check = canPerformOfflineAction('leadNotes');
          if (check.allowed) {
            await enqueueOfflineAction('create', 'lead_note', { lead_id: lead.id, note_text: noteContent, created_by: actor });
          }
        }
        if (statusToUpdate && !statusSavedInCloud) {
          const check = canPerformOfflineAction('leadStatusUpdate');
          if (check.allowed) {
            await enqueueOfflineAction('update', 'lead', { id: lead.id, status: statusToUpdate });
          }
        }
        showSyncToast(`⚠️ Cloud save failed (${netErr?.message || 'Network issue'}). Saved in Offline Sync Center & auto-syncing!`, 'warning', 6000);
      } catch (queueErr) {
        console.warn('Offline fallback queue error:', queueErr);
        showSyncToast(`❌ Error saving note/status: ${netErr?.message || 'Unknown error'}`, 'error', 6000);
      }
    }
  };

  const handleFollowUpChange = async (e) => {
    const newDate = e.target.value;
    if (!requireWorkCheckIn('Follow-up अपडेट')) return;
    workSessionBarRef.current?.recordAction?.('followup_updated');
    const actor = normalizeEmployeeName(userName || 'System');
    const targetLeadId = currentLead.id || lead.id;

    if (followUpTimerRef.current) {
      clearTimeout(followUpTimerRef.current);
      followUpTimerRef.current = null;
    }

    if (!newDate) {
      setFollowUpDate('');
      const noteText = 'Follow-up date cleared';
      notifyLeadUpdate({ ...currentLead, follow_up_date: null, next_follow_up_date: null, is_offline_pending: false });

      try {
        const { error: updateError } = await supabase.from('leads').update({ follow_up_date: null }).eq('id', targetLeadId);
        if (updateError) throw updateError;

        const { data: insertedNote } = await supabase
          .from('lead_notes')
          .insert([{ lead_id: targetLeadId, note_text: noteText, created_by: actor }])
          .select()
          .single();
        if (insertedNote) {
          setNotes(prev => prev.some(n => n.id === insertedNote.id) ? prev : [insertedNote, ...prev]);
        }
        showSyncToast('✅ Saved to Supabase: Follow-up date cleared!', 'success', 3500);
      } catch (netErr) {
        console.warn('Network follow-up update failed, fallback to offline:', netErr);
        const check = canPerformOfflineAction('leadFollowUp');
        if (check.allowed) {
          await enqueueOfflineAction('update', 'lead', { id: targetLeadId, follow_up_date: null });
          await enqueueOfflineAction('create', 'lead_note', { lead_id: targetLeadId, note_text: noteText, created_by: actor });
          showSyncToast('⚠️ Cloud save failed. Follow-up clear saved in Offline Sync Center & auto-syncing!', 'warning', 6000);
        } else {
          showSyncToast(check.reason, 'error', 6000);
        }
      }
      return;
    }

    setFollowUpDate(newDate);
    const isoDateStr = parseDatetimeLocalISTToIso(newDate);
    if (!isoDateStr) return;

    const istParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }).formatToParts(new Date(isoDateStr));
    const pMap = {};
    for (const p of istParts) {
      if (p.type !== 'literal') pMap[p.type] = p.value;
    }
    const hh = pMap.hour === '24' ? '00' : pMap.hour;
    const formattedDate = `${pMap.day}/${pMap.month}/${pMap.year} ${hh}:${pMap.minute} IST`;
    const noteText = `Follow-up scheduled for: ${formattedDate}`;

    notifyLeadUpdate({ ...currentLead, follow_up_date: isoDateStr, next_follow_up_date: isoDateStr, is_offline_pending: false });

    // Debounce DB write by 650ms so clicking date -> hour -> minute creates 1 clean IST note instead of 3-5 duplicates
    followUpTimerRef.current = setTimeout(async () => {
      try {
        const { error: updateError } = await supabase.from('leads').update({ follow_up_date: isoDateStr }).eq('id', targetLeadId);
        if (updateError) throw updateError;

        const { data: insertedNote } = await supabase
          .from('lead_notes')
          .insert([{ lead_id: targetLeadId, note_text: noteText, created_by: actor }])
          .select()
          .single();
        if (insertedNote) {
          setNotes(prev => prev.some(n => n.id === insertedNote.id) ? prev : [insertedNote, ...prev]);
        }
        try {
          logAuditAction('Set Follow-up', `Scheduled follow-up for lead "${currentLead.company || currentLead.name || currentLead.lead_ref_id || targetLeadId}" on ${formattedDate}`);
        } catch(e) {}
        showSyncToast(`✅ Saved to Supabase: Follow-up scheduled for ${formattedDate}!`, 'success', 3500);
      } catch (netErr) {
        console.warn('Network follow-up update failed, fallback to offline:', netErr);
        const check = canPerformOfflineAction('leadFollowUp');
        if (check.allowed) {
          await enqueueOfflineAction('update', 'lead', { id: targetLeadId, follow_up_date: isoDateStr });
          await enqueueOfflineAction('create', 'lead_note', { lead_id: targetLeadId, note_text: noteText, created_by: actor });
          showSyncToast(`⚠️ Cloud save failed. Follow-up scheduled for ${formattedDate} saved in Offline Sync Center & auto-syncing!`, 'warning', 6000);
        } else {
          showSyncToast(check.reason, 'error', 6000);
        }
      }
    }, 650);
  };

  const handleEditChange = (e) => {
    setEditForm({ ...editForm, [e.target.name]: e.target.value });
  };

  const handleSaveEdit = async () => {
    if (!requireWorkCheckIn('Profile Edit सेव')) return;
    workSessionBarRef.current?.recordAction?.('profile_edited');
    const rawNormalized = normalizeLeadRecord({ ...editForm });
    const cleanForm = sanitizeLeadPayloadForDb(rawNormalized, true);
    const actor = normalizeEmployeeName(userName || 'System');

    const updatedLeadObj = { ...currentLead, ...cleanForm, is_offline_pending: false };
    notifyLeadUpdate(updatedLeadObj);
    setIsEditing(false);

    try {
      let updateError = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        if (Object.keys(cleanForm).length === 0) break;
        const { error } = await supabase.from('leads').update(cleanForm).eq('id', lead.id);
        if (!error) {
          updateError = null;
          break;
        }
        const match = error.message && error.message.match(/Could not find the '([^']+)' column/i);
        if (match && match[1] && cleanForm[match[1]] !== undefined) {
          console.warn(`Removing invalid column '${match[1]}' and retrying profile update...`);
          delete cleanForm[match[1]];
          updateError = error;
        } else {
          updateError = error;
          break;
        }
      }
      if (updateError) throw updateError;
      
      await supabase.from('lead_notes').insert([{
        lead_id: lead.id,
        note_text: `Profile updated`,
        created_by: actor
      }]);
      try {
        logAuditAction('Update Lead', `Updated profile of lead "${lead.company || lead.name || lead.lead_ref_id || lead.id}"`);
      } catch(e) {}
      showSyncToast('✅ Saved to Supabase: Lead profile updated successfully!', 'success', 4000);
    } catch (netErr) {
      console.error('Network profile update failed:', netErr);
      const isRealOffline = (typeof navigator !== 'undefined' && !navigator.onLine) ||
        (netErr && (
          netErr.name === 'TypeError' ||
          /failed to fetch|network\s*error|load\s*failed/i.test(netErr.message || '')
        ));

      if (isRealOffline) {
        const check = canPerformOfflineAction('profileEdit');
        if (check.allowed) {
          await enqueueOfflineAction('update', 'lead', { ...cleanForm, id: lead.id });
          showSyncToast('⚡ Offline: Profile changes saved in Sync Center. Will sync to Supabase once online!', 'info', 5000);
        } else {
          showSyncToast(check.reason, 'error', 6000);
        }
      } else {
        showSyncToast(`❌ Failed to update profile: ${netErr.message || 'Database error occurred'}`, 'error', 6000);
      }
    }
  };

  if (!isOpen || !lead) return null;

  const fillViewport = canManageWindow && isMaximized;
  const resizeLabel = fillViewport ? 'Restore normal size' : 'Maximize lead profile';
  const isHistory = mode === 'history';
  const historyHeader = isHistory && !isEditing;
  const headerLead = isHistory ? historyHeaderLead(lead, activeLead) : currentLead;
  const heading = (isHistory
    ? historyContactText(headerLead.company) || historyContactText(headerLead.business_name)
      || historyContactText(headerLead.name) || historyContactText(headerLead.cp1_name)
    : headerLead.name) || 'Unnamed Lead';
  const subtitle = headerLead.company;
  const referenceBadge = headerLead.lead_ref_id ? (
    <span className="rounded-full border border-solid border-line bg-canvas px-2 py-0.5 font-mono text-[0.7rem] font-semibold text-muted tabular-nums">
      REF: #{headerLead.lead_ref_id}
    </span>
  ) : null;

  return (
    <div data-lead-profile={leadWorkspace || undefined}
      className={`fixed inset-0 z-[9999] flex items-center justify-center bg-slate-900/65 backdrop-blur-xs animate-[fadeInLeadModal_0.2s_ease-out] ${
        canManageWindow ? 'lead-profile-window ' : ''
      }${
        fillViewport
          ? 'pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)]'
          : 'p-4'
      }`}
      >
        {/* Centered Modal Card */}
        <div 
          className={`z-[10000] flex flex-col overflow-hidden border border-solid border-line bg-surface shadow-[0_25px_60px_-15px_rgba(0,0,0,0.35)] animate-[scaleInLeadModal_0.2s_ease-out] ${
            fillViewport ? 'h-full w-full rounded-none' : 'h-[min(860px,92vh)] w-[min(980px,96vw)] rounded-2xl'
          }`}
          onClick={e => e.stopPropagation()}
        >
          {/* Header with Navigation Bar */}
          <div style={historyHeader ? { display: 'grid' } : undefined} className={`items-center justify-between border-b border-solid border-line bg-surface ${
            historyHeader
              ? 'lead-history-header'
              : leadWorkspace
                ? 'flex flex-wrap gap-3 px-3 py-2'
                : 'flex flex-wrap gap-3 px-5 py-3.5'
          }`}>
            {isEditing ? (
              <div className="mr-2 flex flex-1 flex-col gap-1.5">
                <input name="name" value={editForm.name} onChange={handleEditChange} className="crm-saas-input rounded-md px-2 py-1 text-[1.1rem] font-semibold" />
                <div className="flex gap-2">
                  <input name="company" value={editForm.company} onChange={handleEditChange} placeholder="Company" className="crm-saas-input w-1/2 rounded px-2 py-1 text-[0.8rem]" />
                  <input name="phone" value={editForm.phone} onChange={handleEditChange} placeholder="Phone" className="crm-saas-input w-1/2 rounded px-2 py-1 text-[0.8rem] tabular-nums" />
                </div>
                <input name="email" value={editForm.email} onChange={handleEditChange} placeholder="Email" className="crm-saas-input w-full rounded px-2 py-1 text-[0.8rem]" />
              </div>
            ) : historyHeader ? (
              <div className="lead-history-identity">{referenceBadge}</div>
            ) : (
              <div className="flex min-w-0 sm:min-w-[220px] flex-auto flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="m-0 text-[1.15rem] font-bold text-ink [overflow-wrap:anywhere]">
                    {heading}
                  </h2>
                  {referenceBadge}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[0.78rem] text-muted">
                  {subtitle && <span className="font-semibold text-ink">{subtitle}</span>}
                  {subtitle && (currentLead.phone || currentLead.email) && <span>•</span>}
                  {currentLead.phone && <MaskedPhoneDisplay phone={currentLead.phone} size="sm" />}
                  {headerLead.email && <span>•</span>}
                  {headerLead.email && <span className="[overflow-wrap:anywhere]">✉️ {headerLead.email}</span>}
                </div>
              </div>
            )}

            {/* Center: Next / Prev Navigation Controls */}
            {(onNextLead || onPrevLead || totalLeadsCount > 0) && (
              <div className={historyHeader ? 'lead-history-nav' : 'flex items-center gap-1.5 rounded-lg border border-solid border-line bg-canvas px-1.5 py-[3px]'}>
                <button
                  type="button"
                  onClick={handleSafePrevLead}
                  disabled={!hasPrevLead}
                  title="Previous Lead (Alt + Left Arrow)"
                  className={`inline-flex items-center gap-[3px] rounded-md border border-solid border-line px-2.5 py-1 text-[0.76rem] font-semibold transition-all ${
                    hasPrevLead
                      ? 'cursor-pointer bg-surface text-ink opacity-100 shadow-xs hover:border-line-strong hover:bg-raised'
                      : 'cursor-not-allowed bg-transparent text-muted opacity-40 shadow-none'
                  }`}
                >
                  <ChevronLeft size={14} />
                  <span>Prev</span>
                </button>

                {totalLeadsCount > 0 && (
                  <span
                    className="px-1.5 text-[0.74rem] font-semibold whitespace-nowrap text-muted tabular-nums"
                    style={historyHeader ? { minWidth: `calc(${String(totalLeadsCount).length * 2 + 2}ch + 1.2rem)` } : undefined}
                  >
                    <b className="text-accent">{currentLeadIndex || 1}</b> / {totalLeadsCount}
                  </span>
                )}

                <button
                  type="button"
                  onClick={handleSafeNextLead}
                  disabled={!hasNextLead}
                  title="Next Lead (Alt + Right Arrow)"
                  className={`inline-flex items-center gap-[3px] rounded-md border border-solid border-line px-2.5 py-1 text-[0.76rem] font-semibold transition-all ${
                    hasNextLead
                      ? 'cursor-pointer bg-surface text-ink opacity-100 shadow-xs hover:border-line-strong hover:bg-raised'
                      : 'cursor-not-allowed bg-transparent text-muted opacity-40 shadow-none'
                  }`}
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            )}

            {/* Right Action Buttons */}
            <div className={historyHeader ? 'lead-history-actions' : 'flex items-center gap-2'}>
              <button
                type="button"
                onClick={() => {
                  if (!requireWorkCheckIn('Field Visit Assign')) return;
                  setFieldVisitStage(getDefaultFieldVisitStage(fieldVisitPurpose, currentStatus));
                  setFieldVisitPriority('MEDIUM');
                  setShowFieldAssignModal(true);
                }}
                className={`flex items-center gap-1 rounded-md border border-solid border-blue-500/40 bg-blue-500/10 px-2.5 py-1 text-[0.76rem] font-semibold text-blue-700 transition-colors hover:bg-blue-500/20 dark:text-blue-300 ${
                  isWorkLocked ? 'cursor-not-allowed opacity-55' : 'cursor-pointer opacity-100'
                }`}
                title="Assign Field Force Visit"
              >
                🚗 Field Visit
              </button>

              {mode !== 'history' && !isEditing && (
                <button 
                  onClick={() => setIsEditing(true)} 
                  className="flex cursor-pointer items-center gap-1 rounded-md border border-solid border-line bg-surface px-2.5 py-1 text-[0.76rem] font-medium text-ink transition-colors hover:border-line-strong hover:bg-raised"
                >
                  ✏️ Edit
                </button>
              )}
              {isEditing && (
                <div className="flex gap-1.5">
                  <button onClick={() => { setIsEditing(false); if(mode==='edit') onClose(); }} className="cursor-pointer rounded-md border border-solid border-line bg-surface px-2.5 py-1 text-[0.76rem] font-medium text-ink transition-colors hover:bg-raised">Cancel</button>
                  <button onClick={handleSaveEdit} className="cursor-pointer rounded-md border-0 bg-accent px-2.5 py-1 text-[0.76rem] font-semibold text-white transition-opacity hover:opacity-90">Save</button>
                </div>
              )}
              {canManageWindow ? (
                <div className="lead-profile-window-controls" role="group" aria-label="Lead profile window controls">
                  <button
                    type="button"
                    className="lead-profile-window-control"
                    onClick={handleMinimizeProfile}
                    autoFocus={Boolean(restoredProfileDraft)}
                    title="Minimize lead profile"
                    aria-label="Minimize lead profile"
                  >
                    <Minus size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="lead-profile-window-control"
                    onClick={() => setIsMaximized(maximized => !maximized)}
                    title={resizeLabel}
                    aria-label={resizeLabel}
                  >
                    {fillViewport ? <Minimize2 size={17} aria-hidden="true" /> : <Maximize2 size={17} aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    className="lead-profile-window-control"
                    onClick={handleSafeClose}
                    title="Close (Esc)"
                    aria-label="Close lead profile"
                  >
                    <X size={19} aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleSafeClose}
                  title="Close (Esc)"
                  className="inline-flex cursor-pointer items-center justify-center rounded-md border-0 bg-transparent p-1.5 text-muted transition-colors hover:bg-raised hover:text-ink"
                >
                  <X size={19} />
                </button>
              )}
            </div>
          </div>

          {mode === 'history' && (
            <LeadWorkSessionBar leadWorkspace={leadWorkspace}
              ref={workSessionBarRef}
              lead={currentLead}
              userId={userId}
              userName={userName}
              userRole={userRole}
              tenantId={company || 'TNT00001'}
              isExempt={isWorkCheckInExempt}
              isAdminUser={isAdminUser}
              checkInDisabledByAccess={!isAdminUser && !isLeadWorkCheckInEnabled}
              onSessionsChange={handleWorkSessionsChange}
              onOpenWorkLogsTab={() => setHistoryFilter('work_time')}
              onCheckInStateChange={handleWorkCheckInChange}
              onSessionSummaryUpdated={onWorkSessionChanged}
            />
          )}

          {/* Field Assignment Mini Modal */}
          {showFieldAssignModal && (
            <div className="crm-saas-modal-backdrop z-[10001]">
              <div className="crm-saas-modal flex w-[min(440px,94vw)] flex-col gap-3 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="m-0 text-base font-bold text-ink">
                    Assign Field Visit Task
                  </h3>
                  <button onClick={() => setShowFieldAssignModal(false)} className="cursor-pointer rounded-md border-0 bg-transparent p-1 text-muted hover:bg-raised hover:text-ink">
                    <X size={18} />
                  </button>
                </div>

                <div className="text-xs text-muted">
                  Assign field executive to visit <strong>{currentLead.company || currentLead.name}</strong> on site.
                </div>

                <div className="flex flex-col gap-3">
                  <div className="relative">
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-xs font-bold text-ink">
                        Select Field Executive *
                      </label>
                      <span className="text-[11px] text-muted tabular-nums">
                        {(effectiveTeamMembers || []).length} Executives
                      </span>
                    </div>

                    {(() => {
                      const selectedMember = (effectiveTeamMembers || []).find(m => (m.user_id || m.id) === selectedFieldExecutive);
                      const filtered = (effectiveTeamMembers || []).filter(m => {
                        if (!fieldExecSearch.trim()) return true;
                        const q = fieldExecSearch.toLowerCase();
                        const name = String(m.emp_name || m.name || m.email || '').toLowerCase();
                        const role = String(m.role || '').toLowerCase();
                        const comp = String(m.company || '').toLowerCase();
                        return name.includes(q) || role.includes(q) || comp.includes(q);
                      });

                      return (
                        <div className="relative">
                          {/* Dropdown Trigger Box */}
                          <div
                            onClick={() => setIsFieldDropdownOpen(prev => !prev)}
                            className={`box-border flex w-full cursor-pointer items-center justify-between rounded-lg border border-solid bg-surface px-3 py-2 text-[13px] transition-colors ${
                              isFieldDropdownOpen
                                ? 'border-accent ring-2 ring-accent/15'
                                : 'border-line-strong hover:border-accent/60'
                            } ${selectedMember ? 'text-ink' : 'text-muted'}`}
                          >
                            <span className={`truncate ${selectedMember ? 'font-semibold' : 'font-normal'}`}>
                              {selectedMember
                                ? `${selectedMember.emp_name || selectedMember.name} (${selectedMember.role || 'Executive'}${selectedMember.company ? ` • ${selectedMember.company}` : ''})`
                                : '-- Choose Field Executive --'}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {selectedMember && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedFieldExecutive('');
                                    setFieldExecSearch('');
                                  }}
                                  className="cursor-pointer rounded border-0 bg-red-500/15 px-1.5 py-0.5 text-[11px] font-bold text-red-700 hover:bg-red-500/25 dark:text-red-300"
                                  title="Clear selection"
                                >
                                  ✕ Clear
                                </button>
                              )}
                              <ChevronDown size={15} className={`text-muted transition-transform ${isFieldDropdownOpen ? 'rotate-180' : ''}`} />
                            </div>
                          </div>

                          {/* Floating Popover Dropdown */}
                          {isFieldDropdownOpen && (
                            <>
                              {/* Invisible backdrop to close on outside click */}
                              <div
                                onClick={() => setIsFieldDropdownOpen(false)}
                                className="fixed inset-0 z-[90]"
                              />

                              <div className="absolute top-full right-0 left-0 z-[100] mt-1 rounded-xl border border-solid border-line-strong bg-surface p-2 shadow-xl">
                                {/* Search input inside dropdown */}
                                <div className="relative mb-1.5">
                                  <Search size={14} className="pointer-events-none absolute top-2.5 left-2.5 text-muted" />
                                  <input
                                    type="text"
                                    autoFocus
                                    value={fieldExecSearch}
                                    onChange={(e) => setFieldExecSearch(e.target.value)}
                                    placeholder="🔍 Search executive by name, ID or role..."
                                    className="crm-saas-input box-border w-full py-2 pr-2.5 pl-[30px] text-xs"
                                  />
                                </div>

                                {/* Filtered Executives List */}
                                <div className="max-h-[180px] overflow-y-auto">
                                  {filtered.length === 0 ? (
                                    <div className="p-3.5 text-center text-xs text-muted">
                                      {effectiveTeamMembers.length === 0
                                        ? 'Loading team members...'
                                        : `No executive found matching "${fieldExecSearch}"`}
                                    </div>
                                  ) : (
                                    filtered.map(m => {
                                      const id = m.user_id || m.id;
                                      const name = m.emp_name || m.name || m.email || id;
                                      const role = m.role || 'Executive';
                                      const isCurrentSelected = id === selectedFieldExecutive;
                                      return (
                                        <div
                                          key={id}
                                          onClick={() => {
                                            setSelectedFieldExecutive(id);
                                            setIsFieldDropdownOpen(false);
                                            setFieldExecSearch('');
                                          }}
                                          className={`mb-0.5 flex cursor-pointer items-center justify-between rounded-md px-2.5 py-2 transition-colors ${
                                            isCurrentSelected
                                              ? 'bg-blue-500/10'
                                              : 'bg-transparent hover:bg-raised'
                                          }`}
                                        >
                                          <div>
                                            <div className={`text-[13px] ${isCurrentSelected ? 'font-bold text-blue-700 dark:text-blue-300' : 'font-semibold text-ink'}`}>
                                              {name}
                                            </div>
                                            <div className="text-[11px] text-muted">
                                              {role} {m.company ? `• ${m.company}` : ''}
                                            </div>
                                          </div>
                                          {isCurrentSelected && (
                                            <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">✓ Selected</span>
                                          )}
                                        </div>
                                      );
                                    })
                                  )}
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted">
                      Visit Purpose / Task Type *
                    </label>
                    <select
                      value={fieldVisitPurpose}
                      onChange={(e) => {
                        const nextPurpose = e.target.value;
                        setFieldVisitPurpose(nextPurpose);
                        setFieldVisitStage(getDefaultFieldVisitStage(nextPurpose, currentStatus));
                      }}
                      className="crm-saas-input box-border w-full rounded-lg px-2.5 py-2 text-[13px]"
                    >
                      <option value="Lead Data Pipeline">Lead Data Pipeline (S01 - S08)</option>
                      <option value="Order Taking">Order Taking & Delivery</option>
                      <option value="Material Checking">Material Checking & Receiving</option>
                      <option value="Product Demonstration">Product Demonstration / Visit</option>
                      <option value="Payment Collection">Payment Collection</option>
                    </select>
                  </div>

                  {(() => {
                    const stageCfg = FIELD_TASK_STAGE_CONFIG[fieldVisitPurpose];
                    if (!stageCfg) return null;
                    return (
                      <div>
                        <label className="mb-1 block text-xs font-semibold text-muted">
                          {stageCfg.fieldLabel} *
                        </label>
                        <select
                          value={fieldVisitStage}
                          onChange={(e) => setFieldVisitStage(e.target.value)}
                          className="crm-saas-input box-border w-full rounded-lg px-2.5 py-2 text-[13px]"
                        >
                          {stageCfg.useLeadStages
                            ? renderLeadStageOptgroups(stages, fieldVisitStage, 'assign')
                            : stageCfg.options.map((opt) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                        </select>
                        {stageCfg.useLeadStages && (
                          <div className="mt-1 text-[11px] text-muted">
                            Assign ke time ka Lead Status task ke saath save hoga (CRM Lead stage visit complete hone par update hoga).
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted">
                      Task Priority *
                    </label>
                    <select
                      value={fieldVisitPriority}
                      onChange={(e) => setFieldVisitPriority(e.target.value)}
                      className="crm-saas-input box-border w-full rounded-lg px-2.5 py-2 text-[13px]"
                    >
                      {TASK_PRIORITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.emoji} {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted">
                      Scheduled Visit Date & Time (IST)
                    </label>
                    <input
                      type="datetime-local"
                      value={fieldVisitDate}
                      onChange={(e) => setFieldVisitDate(e.target.value)}
                      className="crm-saas-input box-border w-full rounded-lg px-2.5 py-2 text-[13px] tabular-nums"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted">
                      Task Description / Instructions *
                    </label>
                    <textarea
                      rows={3}
                      value={fieldVisitDescription}
                      onChange={(e) => setFieldVisitDescription(e.target.value)}
                      placeholder="Field executive ko batayein ki is visit par kya kaam karna hai (e.g. demo dena, quotation share karna, site inspection, payment collection)..."
                      className="crm-saas-input box-border w-full resize-y rounded-lg px-2.5 py-2 font-inherit text-[13px]"
                    />
                  </div>
                </div>

                {fieldAssignError && (
                  <div className="rounded-lg border border-solid border-red-500/30 bg-red-500/10 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                    ⚠️ {fieldAssignError}
                  </div>
                )}

                <div className="mt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFieldAssignModal(false);
                      setFieldAssignError('');
                    }}
                    className="crm-saas-btn-secondary cursor-pointer rounded-lg px-3.5 py-2 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isSchedulingField}
                    onClick={async () => {
                      if (!selectedFieldExecutive) {
                        setFieldAssignError('Please select a Field Executive first.');
                        return;
                      }
                      const trimmedDesc = fieldVisitDescription.trim();
                      if (!trimmedDesc) {
                        setFieldAssignError('Please enter Task Description / Instructions for the field executive.');
                        return;
                      }
                      setFieldAssignError('');
                      setIsSchedulingField(true);
                      try {
                        const stageCfg = FIELD_TASK_STAGE_CONFIG[fieldVisitPurpose];
                        const resolvedTaskStage = fieldVisitStage || getDefaultFieldVisitStage(fieldVisitPurpose, currentStatus);
                        const taskStageLabel = stageCfg?.shortLabel || 'Stage';
                        const taskFormDetails = {
                          description: trimmedDesc,
                          task_stage: resolvedTaskStage,
                          task_stage_label: taskStageLabel,
                          ...(stageCfg?.useLeadStages ? {
                            lead_status: resolvedTaskStage,
                            lead_status_at_assign: currentStatus || ''
                          } : {})
                        };

                        const scheduledIso = parseDatetimeLocalISTToIso(fieldVisitDate) || new Date().toISOString();
                        const res = await createFieldTask({
                          company: company || lead.tenant_id || 'TNT00001',
                          lead_id: lead.id,
                          party_name: lead.company || lead.name || 'Lead Party',
                          party_phone: lead.phone || '',
                          party_address: lead.address || '',
                          assigned_by_user_id: userId,
                          assigned_to_user_id: selectedFieldExecutive,
                          task_type: fieldVisitPurpose,
                          priority: fieldVisitPriority || 'MEDIUM',
                          scheduled_start_time: scheduledIso,
                          form_details: taskFormDetails
                        });
                        if (res.success) {
                          workSessionBarRef.current?.recordAction?.('field_visit_assigned');
                          const assignedMember = (effectiveTeamMembers || []).find(m => (m.user_id || m.id) === selectedFieldExecutive);
                          const executiveName = assignedMember?.emp_name || assignedMember?.name || 'Field Executive';
                          setFieldTaskSuccessModal({
                            taskCode: res.task?.task_code || '',
                            leadName: lead.company || lead.name || 'Lead Party',
                            executiveName,
                            role: assignedMember?.role || 'Executive',
                            taskType: fieldVisitPurpose,
                            priority: res.task?.priority || fieldVisitPriority || 'MEDIUM',
                            taskStage: resolvedTaskStage,
                            taskStageLabel,
                            taskDescription: trimmedDesc,
                            scheduledTime: fieldVisitDate
                              ? new Date(scheduledIso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
                              : 'Immediate / Today'
                          });
                          getLeadFieldAssignmentSummaries([lead.id]).then(sMap => {
                            const refreshed = sMap?.[lead.id];
                            onFieldTaskAssigned?.(lead.id, refreshed || {
                              field_person_name: executiveName,
                              field_task_code: res.task?.task_code || null,
                              field_task_status: res.task?.status || 'SCHEDULED',
                              field_connectivity_mode: null,
                              is_geofence_flagged: false,
                              field_scheduled_time: res.task?.scheduled_start_time || null
                            });
                          }).catch(() => {
                            onFieldTaskAssigned?.(lead.id, {
                              field_person_name: executiveName,
                              field_task_code: res.task?.task_code || null,
                              field_task_status: res.task?.status || 'SCHEDULED',
                              field_connectivity_mode: null,
                              is_geofence_flagged: false,
                              field_scheduled_time: res.task?.scheduled_start_time || null
                            });
                          });
                          setShowFieldAssignModal(false);
                          setSelectedFieldExecutive('');
                          setFieldVisitDate('');
                          setFieldVisitPriority('MEDIUM');
                          setFieldVisitDescription('');
                          getFieldHistoryForLead(lead.id).then(d => setFieldVisits(d || []));
                        } else {
                          setFieldAssignError(`Error: ${res.error}`);
                        }
                      } catch (err) {
                        setFieldAssignError(err?.message || 'Failed to assign field task');
                      } finally {
                        setIsSchedulingField(false);
                      }
                    }}
                    className="crm-saas-btn-primary cursor-pointer rounded-lg px-3.5 py-2 text-xs font-bold"
                  >
                    {isSchedulingField ? 'Assigning...' : 'Assign Field Task'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Centered Success Popup Modal */}
          {fieldTaskSuccessModal && (
            <div className="crm-saas-modal-backdrop z-[10002]">
              <div className="crm-saas-modal flex w-[min(420px,92vw)] flex-col items-center gap-3.5 px-6 pt-7 pb-6 text-center">
                {/* Large Green Check Icon */}
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 ring-8 ring-emerald-500/10 dark:text-emerald-400">
                  <CheckCircle2 size={36} />
                </div>

                <div>
                  <h3 className="m-0 mb-1.5 text-[18px] font-extrabold text-ink">
                    Field Visit Task Assigned!
                  </h3>
                  <p className="m-0 text-[13px] leading-relaxed text-muted">
                    Task has been assigned and dispatched to executive's mobile app.
                  </p>
                </div>

                {/* Details Card */}
                <div className="box-border flex w-full flex-col gap-2 rounded-xl border border-solid border-line bg-canvas p-3.5 text-left text-xs">
                  {fieldTaskSuccessModal.taskCode && (
                    <div className="flex items-center justify-between border-b border-solid border-line pb-1.5">
                      <span className="font-semibold text-muted">Task ID:</span>
                      <span className="rounded-md border border-solid border-blue-500/30 bg-blue-500/15 px-2 py-0.5 font-mono text-xs font-extrabold text-blue-700 tabular-nums dark:text-blue-300">
                        {fieldTaskSuccessModal.taskCode}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-b border-solid border-line pb-1.5">
                    <span className="font-semibold text-muted">Client / Party:</span>
                    <strong className="text-ink">{fieldTaskSuccessModal.leadName}</strong>
                  </div>
                  <div className="flex justify-between border-b border-solid border-line pb-1.5">
                    <span className="font-semibold text-muted">Assigned To:</span>
                    <strong className="text-accent">{fieldTaskSuccessModal.executiveName} ({fieldTaskSuccessModal.role})</strong>
                  </div>
                  <div className="flex justify-between border-b border-solid border-line pb-1.5">
                    <span className="font-semibold text-muted">Task Purpose:</span>
                    <span className="font-semibold text-ink">{fieldTaskSuccessModal.taskType}</span>
                  </div>
                  {(() => {
                    const pMeta = getTaskPriorityMeta(fieldTaskSuccessModal.priority);
                    return (
                      <div className="flex items-center justify-between border-b border-solid border-line pb-1.5">
                        <span className="font-semibold text-muted">Task Priority:</span>
                        <span className={`rounded-full border border-solid px-2 py-0.5 text-[11px] font-bold ${pMeta.badgeClass}`}>
                          {pMeta.emoji} {pMeta.label.toUpperCase()}
                        </span>
                      </div>
                    );
                  })()}
                  {fieldTaskSuccessModal.taskStage && (
                    <div className="flex items-center justify-between gap-2 border-b border-solid border-line pb-1.5">
                      <span className="font-semibold text-muted">{fieldTaskSuccessModal.taskStageLabel || 'Stage'}:</span>
                      <span className="text-right font-bold text-sky-700 dark:text-sky-300">{fieldTaskSuccessModal.taskStage}</span>
                    </div>
                  )}
                  <div className={`flex justify-between ${fieldTaskSuccessModal.taskDescription ? 'border-b border-solid border-line pb-1.5' : ''}`}>
                    <span className="font-semibold text-muted">Schedule:</span>
                    <span className="font-bold text-emerald-700 tabular-nums dark:text-emerald-300">📅 {fieldTaskSuccessModal.scheduledTime}</span>
                  </div>
                  {fieldTaskSuccessModal.taskDescription && (
                    <div className="flex flex-col gap-1 pt-0.5">
                      <span className="font-semibold text-muted">Instructions / Description:</span>
                      <div className="rounded-md border border-solid border-line bg-surface px-2.5 py-2 leading-relaxed whitespace-pre-wrap text-ink">
                        {fieldTaskSuccessModal.taskDescription}
                      </div>
                    </div>
                  )}
                </div>

                {/* Big Done Button in Center */}
                <button
                  type="button"
                  onClick={() => setFieldTaskSuccessModal(null)}
                  className="crm-saas-btn-primary mt-1 w-full cursor-pointer rounded-xl py-2.5 text-sm font-bold"
                >
                  OK, Great!
                </button>
              </div>
            </div>
          )}

          {/* Edit Field Visit Task Modal (Creator or Admin) */}
          {editingFieldTask && (
            <div className="crm-saas-modal-backdrop z-[10003]">
              <div className="crm-saas-modal flex max-h-[90vh] w-[min(480px,95vw)] flex-col gap-3 overflow-y-auto p-5">
                <div className="flex items-center justify-between border-b border-solid border-line pb-2.5">
                  <div>
                    <h4 className="m-0 text-base font-bold text-ink">
                      Edit Field Task ({editingFieldTask.task_code || 'TASK'})
                    </h4>
                    <p className="m-0 mt-0.5 text-xs text-muted">
                      Reassign executive, update priority, reschedule (IST), or edit instructions.
                    </p>
                  </div>
                  <button type="button" onClick={() => setEditingFieldTask(null)} className="cursor-pointer rounded-md border-0 bg-transparent p-1 text-muted hover:bg-raised hover:text-ink">
                    <X size={18} />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted">
                      Field Executive *
                    </label>
                    <select
                      value={editTaskExec}
                      onChange={(e) => setEditTaskExec(e.target.value)}
                      className="crm-saas-input box-border w-full rounded-lg px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="">-- Select Executive --</option>
                      {(effectiveTeamMembers || []).map((m) => {
                        const mId = m.user_id || m.id;
                        return (
                          <option key={mId} value={mId}>
                            {m.emp_name || m.name || m.email} ({m.role || 'Executive'})
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted">
                      Task Priority *
                    </label>
                    <select
                      value={editTaskPriority}
                      onChange={(e) => setEditTaskPriority(e.target.value)}
                      className="crm-saas-input box-border w-full rounded-lg px-2.5 py-1.5 text-[13px]"
                    >
                      {TASK_PRIORITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.emoji} {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted">
                      Visit Purpose / Task Type *
                    </label>
                    <select
                      value={editTaskPurpose}
                      onChange={(e) => {
                        const nextP = e.target.value;
                        setEditTaskPurpose(nextP);
                        setEditTaskStage(getDefaultFieldVisitStage(nextP, currentStatus));
                      }}
                      className="crm-saas-input box-border w-full rounded-lg px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="Lead Data Pipeline">Lead Data Pipeline (S01 - S08)</option>
                      <option value="Order Taking">Order Taking &amp; Delivery</option>
                      <option value="Material Checking">Material Checking &amp; Receiving</option>
                      <option value="Product Demonstration">Product Demonstration / Visit</option>
                      <option value="Payment Collection">Payment Collection</option>
                      {!FIELD_TASK_STAGE_CONFIG[editTaskPurpose] && editTaskPurpose && (
                        <option value={editTaskPurpose}>{editTaskPurpose}</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-muted">
                      Task Status
                    </label>
                    <select
                      value={editTaskStatus}
                      onChange={(e) => setEditTaskStatus(e.target.value)}
                      className="crm-saas-input box-border w-full rounded-lg px-2.5 py-1.5 text-[13px]"
                    >
                      <option value="SCHEDULED">⏳ SCHEDULED</option>
                      <option value="PENDING">🕒 PENDING</option>
                      <option value="IN_PROGRESS">🚗 IN PROGRESS</option>
                      <option value="CANCELLED">❌ CANCELLED</option>
                    </select>
                  </div>
                </div>

                {(() => {
                  const stageCfg = FIELD_TASK_STAGE_CONFIG[editTaskPurpose];
                  if (!stageCfg) return null;
                  return (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-muted">
                        {stageCfg.fieldLabel}
                      </label>
                      <select
                        value={editTaskStage}
                        onChange={(e) => setEditTaskStage(e.target.value)}
                        className="crm-saas-input box-border w-full rounded-lg px-2.5 py-1.5 text-[13px]"
                      >
                        {stageCfg.useLeadStages
                          ? renderLeadStageOptgroups(stages, editTaskStage, 'edit-task')
                          : stageCfg.options.map((opt) => (
                              <option key={opt} value={opt}>{opt}</option>
                            ))}
                      </select>
                    </div>
                  );
                })()}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted">
                    Scheduled Visit Date &amp; Time (IST)
                  </label>
                  <input
                    type="datetime-local"
                    value={editTaskDate}
                    onChange={(e) => setEditTaskDate(e.target.value)}
                    className="crm-saas-input box-border w-full rounded-lg px-2.5 py-1.5 text-[13px] tabular-nums"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-muted">
                    Task Description / Instructions *
                  </label>
                  <textarea
                    rows={3}
                    value={editTaskDesc}
                    onChange={(e) => setEditTaskDesc(e.target.value)}
                    className="crm-saas-input box-border w-full resize-y rounded-lg px-2.5 py-2 font-inherit text-[13px]"
                  />
                </div>

                {editTaskError && (
                  <div className="rounded-lg border border-solid border-red-500/30 bg-red-500/10 px-2.5 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                    ⚠️ {editTaskError}
                  </div>
                )}

                <div className="mt-1 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingFieldTask(null)}
                    className="crm-saas-btn-secondary cursor-pointer rounded-lg px-3.5 py-2 text-xs"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isUpdatingFieldTask}
                    onClick={async () => {
                      if (!editTaskExec) {
                        setEditTaskError('Please select a Field Executive.');
                        return;
                      }
                      const trimmed = editTaskDesc.trim();
                      if (!trimmed) {
                        setEditTaskError('Please enter Task Description / Instructions.');
                        return;
                      }
                      setEditTaskError('');
                      setIsUpdatingFieldTask(true);
                      try {
                        const stageCfg = FIELD_TASK_STAGE_CONFIG[editTaskPurpose];
                        const resolvedStage = editTaskStage || getDefaultFieldVisitStage(editTaskPurpose, currentStatus);
                        const scheduledIso = parseDatetimeLocalISTToIso(editTaskDate);
                        const res = await updateFieldTask({
                          taskId: editingFieldTask.id,
                          actorUserId: userId,
                          updates: {
                            assigned_to_user_id: editTaskExec,
                            task_type: editTaskPurpose,
                            priority: editTaskPriority,
                            status: editTaskStatus,
                            ...(scheduledIso ? { scheduled_start_time: scheduledIso } : {}),
                            form_details: {
                              description: trimmed,
                              task_stage: resolvedStage,
                              task_stage_label: stageCfg?.shortLabel || 'Stage',
                              ...(stageCfg?.useLeadStages ? { lead_status: resolvedStage } : {})
                            }
                          }
                        });
                        if (res?.success) {
                          setEditingFieldTask(null);
                          const [refreshedHistory, summaryMap] = await Promise.all([
                            getFieldHistoryForLead(lead.id),
                            getLeadFieldAssignmentSummaries([lead.id])
                          ]);
                          setFieldVisits(refreshedHistory || []);
                          if (summaryMap?.[lead.id]) {
                            onFieldTaskAssigned?.(lead.id, summaryMap[lead.id]);
                          }
                        } else {
                          setEditTaskError(res?.error || 'Failed to update task');
                        }
                      } catch (err) {
                        setEditTaskError(err?.message || 'Error updating task');
                      } finally {
                        setIsUpdatingFieldTask(false);
                      }
                    }}
                    className="crm-saas-btn-primary cursor-pointer rounded-lg px-3.5 py-2 text-xs font-bold"
                  >
                    {isUpdatingFieldTask ? 'Saving...' : 'Save Task Updates'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Photo Zoom Modal */}
          {previewPhotoUrl && (
            <div
              onClick={() => setPreviewPhotoUrl(null)}
              className="fixed inset-0 z-[10002] flex items-center justify-center bg-black/85 p-5"
            >
              <div className="relative max-h-[90vh] max-w-[90vw]">
                <img src={previewPhotoUrl} alt="Watermark Zoom" className="max-h-[90vh] max-w-full rounded-lg shadow-2xl" />
                <button
                  onClick={() => setPreviewPhotoUrl(null)}
                  className="absolute -top-3 -right-3 flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border-0 bg-white font-bold text-black shadow-md hover:bg-slate-100"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* Modal 2-Column Responsive Body */}
          <div className="lead-modal-body flex flex-1 overflow-hidden">
            
            {/* LEFT COLUMN: Parameters & Requirements */}
            <div className="lead-modal-left flex w-full md:w-[45%] min-w-0 md:min-w-[320px] md:max-w-[440px] flex-col gap-3 overflow-y-auto border-0 md:border-r border-b md:border-b-0 border-solid border-line bg-canvas p-3 sm:p-5 text-[0.85rem]">
          
          {historyHeader ? (
            <section className="lead-history-summary" aria-label="Business and contact details">
              <h2 title={heading}>{heading}</h2>
              <HistoryContacts key={headerLead.id} lead={headerLead} />
            </section>
          ) : (
          <div className="mb-4 flex justify-end">
            {isEditing ? (
              <div className="flex gap-2">
                <button onClick={() => { setIsEditing(false); if(mode==='edit') onClose(); }} className="cursor-pointer rounded border border-solid border-line bg-surface px-3 py-1 text-ink transition-colors hover:bg-raised">Cancel</button>
                <button onClick={handleSaveEdit} className="cursor-pointer rounded border-0 bg-accent px-3 py-1 font-medium text-white transition-opacity hover:opacity-90">Save Changes</button>
              </div>
            ) : (
              <button onClick={() => setIsEditing(true)} className="flex cursor-pointer items-center gap-1 rounded border border-solid border-line bg-surface px-3 py-1 text-ink transition-colors hover:border-line-strong hover:bg-raised">
                ✏️ Edit Details
              </button>
            )}
          </div>
          )}

          {/* Structured Lead & Client Parameters (2-column grid with 3 rows) */}
          {isWorkLocked && (
            <div className="flex items-center gap-1.5 rounded-md border border-solid border-amber-500/35 bg-amber-500/15 px-2.5 py-2 text-[0.73rem] font-semibold text-amber-800 dark:text-amber-300">
              🔒 Read-Only Mode — Status / Details अपडेट करने के लिए ऊपर &quot;Check-In to Work&quot; दबाएँ
            </div>
          )}
          <div className="mb-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            
            {/* 1. Lead Status (CRM Stage with Stage & Sub-number) */}
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
                📊 Lead Status:
                {isLeadFrozen && (
                  <span className="text-[0.68rem] font-extrabold text-emerald-700 dark:text-emerald-300">
                    🔒 Stage Frozen (S08)
                  </span>
                )}
                {isLeadPendingTransfer && (
                  <span className="text-[0.68rem] font-extrabold text-amber-700 dark:text-amber-300">
                    ⏳ S08 Pending Confirmation
                  </span>
                )}
                {isUpdatingStatus && <Loader2 size={11} className="animate-spin" />}
                {statusUpdateSuccess && <Check size={12} className="text-emerald-500" title="Status updated!" />}
              </span>
              <select
                value={currentStatus}
                disabled={isWorkLocked || isLeadFrozen || isUpdatingStatus}
                onChange={(e) => handleStatusUpdate(e.target.value)}
                className={`w-full truncate rounded-md border border-solid px-2 py-1.5 text-[0.76rem] font-semibold outline-none transition-colors ${
                  isLeadFrozen
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : isLeadPendingTransfer
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : isWorkLocked
                        ? 'border-line bg-canvas text-ink'
                        : 'border-line bg-surface text-ink hover:border-line-strong focus:border-accent'
                } ${isWorkLocked ? 'opacity-65' : 'opacity-100'} ${
                  (isWorkLocked || isLeadFrozen) ? 'cursor-not-allowed' : (isUpdatingStatus ? 'cursor-wait' : 'cursor-pointer')
                }`}
                title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : isLeadFrozen ? "Sales stage is locked because this lead is transferred to Party Master. Profile details remain editable." : isLeadPendingTransfer ? "Lead Won. Waiting for Party Master confirmation below." : currentStatus}
              >
                {mode === 'history'
                  ? <HistoryStageOptions groups={historyGroups} selected={currentStatus} />
                  : renderLeadStageOptgroups(stages, currentStatus, 'top')}
              </select>
            </div>

            {/* 2. Client Status */}
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
                🏷️ Client Status:
                {savingField === 'client_status' && <Loader2 size={11} className="animate-spin" />}
                {savedFieldSuccess === 'client_status' && <Check size={12} className="text-emerald-500" title="Saved!" />}
              </span>
              <select
                value={currentClientStatus}
                disabled={isWorkLocked || savingField === 'client_status'}
                onChange={(e) => handleAttributeUpdate('client_status', e.target.value, 'Client Status')}
                className={`w-full truncate rounded-md border border-solid border-line px-2 py-1.5 text-[0.76rem] font-medium text-ink outline-none transition-colors ${
                  isWorkLocked ? 'cursor-not-allowed bg-canvas opacity-65' : savingField === 'client_status' ? 'cursor-wait bg-surface opacity-100' : 'cursor-pointer bg-surface opacity-100 hover:border-line-strong focus:border-accent'
                }`}
                title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : currentClientStatus}
              >
                {!clientStatuses.includes(currentClientStatus) && currentClientStatus && (
                  <option value={currentClientStatus}>{currentClientStatus}</option>
                )}
                {clientStatuses.map((st) => (
                  <option key={`cstatus-${st}`} value={st}>{st}</option>
                ))}
              </select>
            </div>

            {/* 3. Lead Priority */}
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
                ⚡ Lead Priority:
                {savingField === 'priority' && <Loader2 size={11} className="animate-spin" />}
                {savedFieldSuccess === 'priority' && <Check size={12} className="text-emerald-500" title="Saved!" />}
              </span>
              <select
                value={currentPriority}
                disabled={isWorkLocked || savingField === 'priority'}
                onChange={(e) => handleAttributeUpdate('priority', e.target.value, 'Lead Priority')}
                className={`w-full truncate rounded-md border border-solid border-line px-2 py-1.5 text-[0.76rem] font-medium text-ink outline-none transition-colors ${
                  isWorkLocked ? 'cursor-not-allowed bg-canvas opacity-65' : savingField === 'priority' ? 'cursor-wait bg-surface opacity-100' : 'cursor-pointer bg-surface opacity-100 hover:border-line-strong focus:border-accent'
                }`}
                title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : currentPriority}
              >
                {!priorities.includes(currentPriority) && currentPriority && (
                  <option value={currentPriority}>{currentPriority}</option>
                )}
                {priorities.map((pr) => (
                  <option key={`prio-${pr}`} value={pr}>{pr}</option>
                ))}
              </select>
            </div>

            {/* 4. Business Type */}
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
                🏢 Business Type:
                {savingField === 'business_type' && <Loader2 size={11} className="animate-spin" />}
                {savedFieldSuccess === 'business_type' && <Check size={12} className="text-emerald-500" title="Saved!" />}
              </span>
              <select
                value={currentBusinessType}
                disabled={isWorkLocked || savingField === 'business_type'}
                onChange={(e) => handleAttributeUpdate('business_type', e.target.value, 'Business Type')}
                className={`w-full truncate rounded-md border border-solid border-line px-2 py-1.5 text-[0.76rem] font-medium text-ink outline-none transition-colors ${
                  isWorkLocked ? 'cursor-not-allowed bg-canvas opacity-65' : savingField === 'business_type' ? 'cursor-wait bg-surface opacity-100' : 'cursor-pointer bg-surface opacity-100 hover:border-line-strong focus:border-accent'
                }`}
                title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : currentBusinessType}
              >
                <option value="">Select Business Type...</option>
                {!businessTypes.includes(currentBusinessType) && currentBusinessType && (
                  <option value={currentBusinessType}>{currentBusinessType}</option>
                )}
                {businessTypes.map((bt) => (
                  <option key={`bt-${bt}`} value={bt}>{bt}</option>
                ))}
              </select>
            </div>

            {/* 5. Investment Size */}
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
                💰 Investment Size:
                {savingField === 'investment' && <Loader2 size={11} className="animate-spin" />}
                {savedFieldSuccess === 'investment' && <Check size={12} className="text-emerald-500" title="Saved!" />}
              </span>
              <select
                value={currentInvestment}
                disabled={isWorkLocked || savingField === 'investment'}
                onChange={(e) => handleAttributeUpdate('investment', e.target.value, 'Investment Size')}
                className={`w-full truncate rounded-md border border-solid border-line px-2 py-1.5 text-[0.76rem] font-medium text-ink outline-none transition-colors ${
                  isWorkLocked ? 'cursor-not-allowed bg-canvas opacity-65' : savingField === 'investment' ? 'cursor-wait bg-surface opacity-100' : 'cursor-pointer bg-surface opacity-100 hover:border-line-strong focus:border-accent'
                }`}
                title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : currentInvestment}
              >
                <option value="">Select Investment...</option>
                {!INVESTMENT_OPTIONS.includes(currentInvestment) && currentInvestment && (
                  <option value={currentInvestment}>{currentInvestment}</option>
                )}
                {INVESTMENT_OPTIONS.map((inv) => (
                  <option key={`inv-${inv}`} value={inv}>{inv}</option>
                ))}
              </select>
            </div>

            {/* 6. Buying Timeline */}
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
                ⏳ Buying Timeline:
                {savingField === 'buying_timeline' && <Loader2 size={11} className="animate-spin" />}
                {savedFieldSuccess === 'buying_timeline' && <Check size={12} className="text-emerald-500" title="Saved!" />}
              </span>
              <select
                value={currentBuyingTimeline}
                disabled={isWorkLocked || savingField === 'buying_timeline'}
                onChange={(e) => handleAttributeUpdate('buying_timeline', e.target.value, 'Buying Timeline')}
                className={`w-full truncate rounded-md border border-solid border-line px-2 py-1.5 text-[0.76rem] font-medium text-ink outline-none transition-colors ${
                  isWorkLocked ? 'cursor-not-allowed bg-canvas opacity-65' : savingField === 'buying_timeline' ? 'cursor-wait bg-surface opacity-100' : 'cursor-pointer bg-surface opacity-100 hover:border-line-strong focus:border-accent'
                }`}
                title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : currentBuyingTimeline}
              >
                <option value="">Select Timeline...</option>
                {!BUYING_TIMELINE_OPTIONS.includes(currentBuyingTimeline) && currentBuyingTimeline && (
                  <option value={currentBuyingTimeline}>{currentBuyingTimeline}</option>
                )}
                {BUYING_TIMELINE_OPTIONS.map((tm) => (
                  <option key={`tm-${tm}`} value={tm}>{tm}</option>
                ))}
              </select>
            </div>

            {/* 7. Calling Status */}
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
                📞 Calling Status:
                {savingField === 'calling_status' && <Loader2 size={11} className="animate-spin" />}
                {savedFieldSuccess === 'calling_status' && <Check size={12} className="text-emerald-500" title="Saved!" />}
              </span>
              <select
                value={currentCallingStatus || 'Pending Confirmation'}
                disabled={isWorkLocked || savingField === 'calling_status'}
                onChange={(e) => handleCallingStatusChange(e.target.value)}
                className={`w-full truncate rounded-md border border-solid px-2 py-1.5 text-[0.76rem] outline-none transition-colors ${
                  currentCallingStatus === 'Do Not Call'
                    ? 'border-red-500 bg-red-500/10 font-bold text-red-700 dark:text-red-300'
                    : currentCallingStatus === 'Call Allowed'
                      ? 'border-emerald-500 bg-emerald-500/10 font-semibold text-emerald-700 dark:text-emerald-300'
                      : 'border-amber-500/70 bg-amber-500/10 font-semibold text-amber-800 dark:text-amber-300'
                } ${
                  isWorkLocked ? 'cursor-not-allowed bg-canvas opacity-65' : savingField === 'calling_status' ? 'cursor-wait' : 'cursor-pointer'
                }`}
                title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : (currentCallingStatus || 'Pending Confirmation')}
              >
                {!CALLING_STATUS_OPTIONS.includes(currentCallingStatus) && currentCallingStatus && (
                  <option value={currentCallingStatus}>{currentCallingStatus}</option>
                )}
                {CALLING_STATUS_OPTIONS.map((opt) => (
                  <option key={`callst-${opt}`} value={opt}>{opt}</option>
                ))}
              </select>
            </div>

            {/* 8. Product Category */}
            <div className="flex flex-col gap-1">
              <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
                📦 Product Category:
                {savingField === 'product_category' && <Loader2 size={11} className="animate-spin" />}
                {savedFieldSuccess === 'product_category' && <Check size={12} className="text-emerald-500" title="Saved!" />}
              </span>
              <select
                value={currentProductCategory}
                disabled={isWorkLocked || savingField === 'product_category'}
                onChange={(e) => handleProductCategoryChange(e.target.value)}
                className={`w-full truncate rounded-md border border-solid border-line px-2 py-1.5 text-[0.76rem] font-medium text-ink outline-none transition-colors ${
                  isWorkLocked ? 'cursor-not-allowed bg-canvas opacity-65' : savingField === 'product_category' ? 'cursor-wait bg-surface opacity-100' : 'cursor-pointer bg-surface opacity-100 hover:border-line-strong focus:border-accent'
                }`}
                title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : currentProductCategory}
              >
                <option value="">Select Category...</option>
                {!PRODUCT_CATEGORY_OPTIONS.includes(currentProductCategory) && currentProductCategory && (
                  <option value={currentProductCategory}>{currentProductCategory}</option>
                )}
                {PRODUCT_CATEGORY_OPTIONS.map((cat) => (
                  <option key={`pcat-${cat}`} value={cat}>{cat}</option>
                ))}
              </select>
            </div>

            {/* 9. Dependent Active Product List (LocalDB + Delta Sync from Settings > Sales & CRM Setup > Product List) */}
            <div ref={productDropdownRef} className="relative col-span-2 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
                  🛠️ Product List (Active):
                  {currentProductCategory && !isLoadingProducts && (
                    <span className="rounded-full bg-raised px-1.5 py-0.5 text-[0.67rem] font-bold text-muted tabular-nums">
                      {categoryActiveProducts.length} active
                    </span>
                  )}
                  {(savingField === 'interested_products' || isLoadingProducts) && <Loader2 size={11} className="animate-spin" />}
                  {savedFieldSuccess === 'interested_products' && <Check size={12} className="text-emerald-500" title="Saved!" />}
                </span>
                <button
                  type="button"
                  disabled={isLoadingProducts || !productTenantKey}
                  onClick={() => loadActiveCatalogProducts(true)}
                  title="Refresh active products from Settings > Sales & CRM Setup > Product List"
                  className={`inline-flex items-center gap-1 border-0 bg-transparent px-1 py-0.5 text-[0.68rem] font-semibold text-muted hover:text-ink ${
                    isLoadingProducts ? 'cursor-wait' : 'cursor-pointer'
                  }`}
                >
                  <RotateCw size={11} /> Sync
                </button>
              </div>

              <button
                type="button"
                disabled={isWorkLocked || !currentProductCategory || savingField === 'interested_products'}
                onClick={() => {
                  if (isProductDropdownOpen) {
                    if (pendingProductsSaveRef.current) flushPendingProductsSave();
                    setIsProductDropdownOpen(false);
                  } else {
                    setProductSearch('');
                    if (catalogProducts.length === 0 && !isLoadingProducts) loadActiveCatalogProducts(false);
                    setIsProductDropdownOpen(true);
                  }
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-md border border-solid px-2.5 py-1.5 text-left text-[0.76rem] font-medium transition-colors ${
                  isProductDropdownOpen ? 'border-accent' : 'border-line'
                } ${
                  (isWorkLocked || !currentProductCategory)
                    ? 'cursor-not-allowed bg-canvas text-muted opacity-65'
                    : 'cursor-pointer bg-surface text-ink hover:border-line-strong'
                }`}
              >
                <span className="truncate">
                  {!currentProductCategory
                    ? 'Pehle Product Category select karein...'
                    : currentInterestedProducts.length > 0
                      ? `${currentInterestedProducts.length} product${currentInterestedProducts.length > 1 ? 's' : ''} selected`
                      : `Select active ${currentProductCategory} product(s)...`}
                </span>
                <ChevronDown size={14} className="shrink-0 opacity-75" />
              </button>

              {productsLoadError && (
                <span className="text-[0.68rem] text-red-600 dark:text-red-400">{productsLoadError}</span>
              )}

              {currentInterestedProducts.length > 0 && (
                <div className="mt-0.5 flex flex-wrap gap-1.5">
                  {currentInterestedProducts.map((prodName) => {
                    const isStillActive = categoryActiveProducts.some(p => p.name.toLowerCase() === prodName.toLowerCase());
                    return (
                      <span
                        key={`sel-prod-${prodName}`}
                        title={isStillActive ? prodName : `${prodName} (Saved — currently inactive or outside selected category)`}
                        className={`inline-flex max-w-full items-center gap-1 rounded-full border border-solid px-2 py-0.5 text-[0.69rem] font-semibold ${
                          isStillActive
                            ? 'border-blue-500/35 bg-blue-500/10 text-blue-800 dark:text-blue-200'
                            : 'border-amber-500/45 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        <span className="max-w-[220px] truncate">
                          {prodName}{!isStillActive ? ' (inactive)' : ''}
                        </span>
                        {!isWorkLocked && (
                          <button
                            type="button"
                            disabled={savingField === 'interested_products'}
                            onClick={() => scheduleProductsAutoSave(currentInterestedProducts.filter(n => n !== prodName), true)}
                            aria-label={`Remove ${prodName}`}
                            className="inline-flex cursor-pointer items-center border-0 bg-transparent p-0 text-inherit hover:opacity-75"
                          >
                            <X size={11} />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              )}

              {isProductDropdownOpen && currentProductCategory && (
                <div className="absolute top-full right-0 left-0 z-[60] mt-1 flex flex-col gap-1.5 rounded-lg border border-solid border-line bg-surface p-2 text-ink shadow-xl">
                  <div className="flex items-center justify-between gap-1.5 border-0 border-b border-solid border-line pb-1.5">
                    <span className="text-[0.71rem] font-semibold text-muted">
                      {savingField === 'interested_products'
                        ? 'Saving...'
                        : `${currentInterestedProducts.length} selected (auto-saves)`}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {currentInterestedProducts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => scheduleProductsAutoSave([], false)}
                          className="cursor-pointer border-0 bg-transparent px-1 py-0.5 text-[0.72rem] font-semibold text-red-600 hover:underline dark:text-red-400"
                        >
                          Clear
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (pendingProductsSaveRef.current) flushPendingProductsSave();
                          setIsProductDropdownOpen(false);
                        }}
                        className="cursor-pointer rounded-md border-0 bg-accent px-2.5 py-1 text-[0.72rem] font-semibold text-white hover:opacity-90"
                      >
                        Done
                      </button>
                    </div>
                  </div>

                  <div className="relative flex items-center">
                    <Search size={13} className="pointer-events-none absolute left-2 text-muted" />
                    <input
                      type="text"
                      value={productSearch}
                      onChange={(e) => setProductSearch(e.target.value)}
                      placeholder={`Search ${categoryActiveProducts.length} active products (name, SKU)...`}
                      className="box-border w-full rounded-md border border-solid border-line bg-canvas py-1.5 pr-2 pl-7 text-[0.75rem] text-ink outline-none focus:border-accent"
                    />
                  </div>

                  <div className="flex max-h-[165px] flex-col gap-0.5 overflow-y-auto">
                    {isLoadingProducts ? (
                      <div className="p-3 text-center text-[0.75rem] text-muted">
                        Loading active products...
                      </div>
                    ) : visibleProductOptions.length === 0 ? (
                      <div className="p-3 text-center text-[0.75rem] text-muted">
                        {categoryActiveProducts.length === 0
                          ? `No active products found for "${currentProductCategory}".`
                          : 'No matching products found.'}
                      </div>
                    ) : (
                      <>
                        {visibleProductOptions.slice(0, 120).map((item) => {
                          const checked = currentInterestedProducts.some(n => n.toLowerCase() === item.name.toLowerCase());
                          return (
                            <label
                              key={`opt-prod-${item.id}`}
                              className={`flex cursor-pointer items-start gap-2 rounded-md px-1.5 py-1 text-[0.74rem] text-ink transition-colors ${
                                checked ? 'bg-blue-500/10' : 'hover:bg-raised'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  const next = currentInterestedProducts.some(n => n.toLowerCase() === item.name.toLowerCase())
                                    ? currentInterestedProducts.filter(n => n.toLowerCase() !== item.name.toLowerCase())
                                    : [...currentInterestedProducts, item.name];
                                  scheduleProductsAutoSave(next, false);
                                }}
                                className="mt-0.5 shrink-0 cursor-pointer"
                              />
                              <span className="flex min-w-0 flex-col leading-tight">
                                <span className={`break-words ${checked ? 'font-semibold' : 'font-medium'}`}>{item.name}</span>
                                <span className="text-[0.65rem] text-muted">
                                  {[item.bucket, item.sub_category, item.sku].filter(Boolean).join(' • ')}
                                </span>
                              </span>
                            </label>
                          );
                        })}
                        {visibleProductOptions.length > 120 && (
                          <div className="px-1.5 py-1 text-center text-[0.68rem] text-muted">
                            Showing first 120 of {visibleProductOptions.length} — type in search to narrow down.
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Stage 08 Frozen Banner or Stage 07/08 Transfer to Party Master Action */}
          {isLeadFrozen ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-solid border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5">
              <div>
                <div className="flex items-center gap-1.5 text-[0.82rem] font-bold text-emerald-700 dark:text-emerald-300">
                  <Building2 size={15} /> 🔒 Stage 08: Transferred to Party Master (Locked)
                  {transferredPartyCode && (
                    <span className="rounded bg-emerald-600 px-1.5 py-0.5 font-mono text-[0.72rem] text-white tabular-nums">
                      {transferredPartyCode}
                    </span>
                  )}
                </div>
                <div className="text-[0.72rem] text-muted">
                  Sales stage is locked. You can freely edit and update client profile details, contacts, address, and GST.
                </div>
              </div>
              <span className="flex items-center gap-1 rounded-md border border-solid border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1.5 text-[0.74rem] font-extrabold text-emerald-700 dark:text-emerald-300">
                ✅ S00 SYNCED
              </span>
            </div>
          ) : isLeadPendingTransfer ? (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-solid border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5">
              <div>
                <div className="flex items-center gap-1.5 text-[0.82rem] font-bold text-amber-700 dark:text-amber-300">
                  <Building2 size={15} /> ⏳ Stage 08: Pending Confirmation
                </div>
                <div className="text-[0.72rem] text-muted">
                  Review profile details. Click confirm below to create draft in Party Master S00 and freeze lead.
                </div>
              </div>
              <button
                type="button"
                disabled={isTransferringParty}
                onClick={handleTransferToPartyMaster}
                className={`flex items-center gap-1.5 rounded-md border-0 bg-gradient-to-br from-emerald-500 to-emerald-600 px-3.5 py-2 text-[0.78rem] font-bold text-white shadow-[0_2px_8px_rgba(16,185,129,0.3)] transition-opacity hover:opacity-95 ${
                  isTransferringParty ? 'cursor-wait' : 'cursor-pointer'
                }`}
              >
                {isTransferringParty ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Transferring...
                  </>
                ) : (
                  <>🚀 Confirm & Transfer to Party Master (S00)</>
                )}
              </button>
            </div>
          ) : Boolean(isLeadInS08 && !isLeadFrozen) && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-solid border-blue-500/35 bg-blue-500/10 px-3.5 py-2.5">
              <div>
                <div className="flex items-center gap-1.5 text-[0.82rem] font-bold text-sky-700 dark:text-sky-300">
                  <Building2 size={15} /> Stage 08 Onboarding: Transfer to Party Master
                </div>
                <div className="text-[0.72rem] text-muted">
                  Transfer this won deal into S00 Party Master Queue. Lead will be frozen and advanced to S08.
                </div>
              </div>
              <button
                type="button"
                disabled={isTransferringParty}
                onClick={handleTransferToPartyMaster}
                className={`flex items-center gap-1.5 rounded-md border-0 bg-gradient-to-br from-blue-600 to-blue-700 px-3.5 py-2 text-[0.78rem] font-bold text-white shadow-[0_2px_8px_rgba(37,99,235,0.3)] transition-opacity hover:opacity-95 ${
                  isTransferringParty ? 'cursor-wait' : 'cursor-pointer'
                }`}
              >
                {isTransferringParty ? (
                  <>
                    <Loader2 size={13} className="animate-spin" /> Transferring...
                  </>
                ) : (
                  <>Transfer to Party Master (S00) ➔</>
                )}
              </button>
            </div>
          )}

          {/* 7. Next Follow-up Date */}
          <div className="mb-3 flex flex-col gap-1 rounded-md border border-solid border-line bg-surface px-2.5 py-2">
            <span className="flex items-center gap-1.5 text-[0.75rem] font-semibold text-muted">
              🗓️ Next Follow-up Date:
            </span>
            <input 
              type="datetime-local" 
              value={followUpDate} 
              disabled={isWorkLocked}
              onChange={handleFollowUpChange}
              className={`box-border w-full rounded-md border border-solid border-line bg-canvas px-2 py-1 text-[0.75rem] text-ink tabular-nums outline-none transition-colors focus:border-accent ${
                isWorkLocked ? 'cursor-not-allowed opacity-65' : 'cursor-pointer opacity-100'
              }`}
              title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : 'Next Follow-up Date'}
            />
          </div>

          {/* 7. Detailed Requirement with Voice Dictation & Quick Save */}
          <div className="mb-3 flex flex-col gap-1.5 rounded-lg border border-solid border-line bg-surface px-3 py-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[0.76rem] font-semibold text-muted">
                📝 Detailed Requirement:
                {savingField === 'requirement' && <Loader2 size={11} className="animate-spin" />}
                {savedFieldSuccess === 'requirement' && <Check size={12} className="text-emerald-500" title="Saved!" />}
              </span>
              <div className="flex items-center gap-1.5">
                {/* Voice Language Toggle (EN / HI) */}
                <button
                  type="button"
                  disabled={isWorkLocked}
                  onClick={toggleSpeechLanguage}
                  title={`Click to switch speech language (Current: ${speechLang.startsWith('en') ? 'English' : 'Hindi'})`}
                  className={`rounded border border-solid border-line px-1.5 py-0.5 text-[0.66rem] font-bold select-none transition-colors ${
                    speechLang === 'hi-IN'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'bg-canvas text-accent hover:bg-raised'
                  } ${isWorkLocked ? 'cursor-not-allowed opacity-55' : 'cursor-pointer opacity-100'}`}
                >
                  {speechLang.startsWith('en') ? 'EN' : 'HI'}
                </button>

                <button
                  type="button"
                  disabled={isWorkLocked}
                  onClick={() => toggleSpeechRecognition('requirement')}
                  title={isListening && listeningTarget === 'requirement' ? "Stop voice dictation" : "Dictate requirement with voice"}
                  className={`inline-flex items-center gap-[3px] rounded border border-solid px-1.5 py-0.5 text-[0.7rem] transition-all ${
                    isListening && listeningTarget === 'requirement'
                      ? 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-300'
                      : 'border-line bg-canvas text-muted hover:border-line-strong hover:text-ink'
                  } ${isWorkLocked ? 'cursor-not-allowed opacity-55' : 'cursor-pointer opacity-100'}`}
                >
                  {isListening && listeningTarget === 'requirement' ? (
                    <>
                      <MicOff size={11} />
                      <span className="font-semibold">Stop</span>
                    </>
                  ) : (
                    <>
                      <Mic size={11} />
                      <span>Voice</span>
                    </>
                  )}
                </button>

                {currentRequirement !== (currentLead.requirement || '') && (
                  <button
                    type="button"
                    onClick={() => handleAttributeUpdate('requirement', currentRequirement, 'Detailed Requirement')}
                    disabled={isWorkLocked || savingField === 'requirement'}
                    className={`inline-flex items-center gap-[3px] rounded border-0 bg-accent px-2 py-0.5 text-[0.7rem] font-semibold text-white transition-opacity hover:opacity-90 ${
                      isWorkLocked ? 'cursor-not-allowed opacity-55' : savingField === 'requirement' ? 'cursor-wait opacity-100' : 'cursor-pointer opacity-100'
                    }`}
                  >
                    Save
                  </button>
                )}
              </div>
            </div>
            
            <textarea
              value={currentRequirement}
              disabled={isWorkLocked}
              placeholder={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : 'Enter client requirements, product details, model, specifications...'}
              onChange={(e) => setCurrentRequirement(e.target.value)}
              onBlur={() => {
                if (currentRequirement !== (currentLead.requirement || '')) {
                  handleAttributeUpdate('requirement', currentRequirement, 'Detailed Requirement');
                }
              }}
              rows={2}
              className={`box-border w-full resize-y rounded border border-solid border-line bg-canvas px-2 py-1.5 font-inherit text-[0.76rem] leading-[1.4] text-ink outline-none transition-colors focus:border-accent ${
                isWorkLocked ? 'cursor-not-allowed opacity-65' : 'cursor-text opacity-100'
              }`}
            />
            {isListening && listeningTarget === 'requirement' && interimTranscript && (
              <div className="text-[0.72rem] text-red-600 italic dark:text-red-400">
                🎙️ Dictating: {interimTranscript}...
              </div>
            )}
          </div>

          {/* Secondary Metadata Row (Deal Value, Source, Company) or Edit Inputs */}
          {isEditing ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 border-0 border-t border-dashed border-line pt-2">
              <div className="flex flex-col">
                <span className="mb-1 text-[0.72rem] text-muted">Value (₹):</span>
                <input type="number" name="deal_value" value={editForm.deal_value} onChange={handleEditChange} className="crm-saas-input rounded p-1 text-[0.76rem] tabular-nums" />
              </div>
              <div className="flex flex-col">
                <span className="mb-1 text-[0.72rem] text-muted">Source:</span>
                <select name="source" value={editForm.source} onChange={handleEditChange} className="crm-saas-input rounded p-1 text-[0.76rem]">
                  <option value="Website">Website</option>
                  <option value="Google Ads">Google Ads</option>
                  <option value="Facebook">Facebook</option>
                  <option value="Referral">Referral</option>
                  <option value="Cold Call">Cold Call</option>
                </select>
              </div>
              <div className="flex flex-col">
                <span className="mb-1 text-[0.72rem] text-muted">Company:</span>
                <select name="our_company" value={editForm.our_company === 'NSTL' ? 'NSTLP' : (editForm.our_company || '')} onChange={handleEditChange} className="crm-saas-input rounded p-1 text-[0.76rem]">
                  <option value="">None</option>
                  <option value="NSMLR">NSMLR</option>
                  <option value="NSTLP">NSTLP</option>
                </select>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between border-t border-dashed border-line pt-2 text-[0.75rem] text-muted">
              <div className="tabular-nums">Value: <b className="text-ink">₹{currentLead.deal_value || 0}</b></div>
              <div>Source: <b className="text-ink">{currentLead.source || 'N/A'}</b></div>
            </div>
          )}
        </div>

          {/* RIGHT COLUMN: Interaction History & Notes Composer */}
          <div className="lead-modal-right flex flex-1 flex-col overflow-hidden bg-surface">
            {/* Show Notes Section only if mode is history or not editing */}
            {(!isEditing || mode === 'history') && (
              <>
                {/* Notes & Call History Section */}
                <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 flex items-center gap-2 text-base font-semibold text-ink">
                  Interaction & Call History
                  <button
                    type="button"
                    onClick={() => {
                      fetchCalls();
                      refreshNotesFromDb();
                      workSessionBarRef.current?.reloadSessions?.();
                      if (lead?.id) {
                        getFieldHistoryForLead(lead.id).then(d => setFieldVisits(d || [])).catch(() => {});
                      }
                    }}
                    title="Refresh Interaction & Call History"
                    className="inline-flex cursor-pointer items-center rounded border-0 bg-transparent p-0.5 text-muted transition-colors hover:bg-raised hover:text-ink"
                  >
                    <RotateCw size={14} className={isLoadingCalls ? 'animate-spin' : ''} />
                  </button>
                </h3>

                {/* Filter Pills */}
                <div className="crm-saas-pill-track flex-wrap rounded-lg p-[3px]">
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('all')}
                    className={`cursor-pointer rounded border-0 px-2 py-[3px] text-[0.72rem] font-semibold tabular-nums transition-colors ${
                      historyFilter === 'all' ? 'bg-accent text-white' : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    All ({notes.length + callLogs.length + fieldVisits.length + workSessions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('calls')}
                    className={`cursor-pointer rounded border-0 px-2 py-[3px] text-[0.72rem] font-semibold tabular-nums transition-colors ${
                      historyFilter === 'calls' ? 'bg-emerald-600 text-white' : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    📞 Calls ({callLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('notes')}
                    className={`cursor-pointer rounded border-0 px-2 py-[3px] text-[0.72rem] font-semibold tabular-nums transition-colors ${
                      historyFilter === 'notes' ? 'bg-accent text-white' : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    📝 Notes ({notes.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('field_visits')}
                    className={`cursor-pointer rounded border-0 px-2 py-[3px] text-[0.72rem] font-semibold tabular-nums transition-colors ${
                      historyFilter === 'field_visits' ? 'bg-blue-600 text-white' : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    🚗 Field Visits ({fieldVisits.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('work_time')}
                    className={`cursor-pointer rounded border-0 px-2 py-[3px] text-[0.72rem] font-semibold tabular-nums transition-colors ${
                      historyFilter === 'work_time' ? 'bg-teal-700 text-white' : 'bg-transparent text-muted hover:text-ink'
                    }`}
                  >
                    ⏱️ Work Time ({workSessions.length})
                  </button>
                </div>
              </div>
              
              {historyFilter === 'work_time' ? (
                <LeadWorkSessionsHistoryList sessions={workSessions} totals={workSessionTotals} />
              ) : unifiedHistory.length === 0 ? (
                <p className="m-0 text-[0.85rem] text-muted italic">
                  No interaction or call history yet.
                </p>
              ) : (
                unifiedHistory.map(item => {
                  if (item.type === 'call') {
                    const badge = getCallStatusBadge(item.status, item.hangupCause, item.talkDuration);
                    return (
                      <div
                        key={item.id}
                        className="flex flex-col gap-2 rounded-lg border border-solid border-line bg-raised px-4 py-3.5"
                      >
                        {/* Call Header */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-2">
                            <div className={`inline-flex h-6 w-6 items-center justify-center rounded-full ${
                              item.talkDuration > 0
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-500/15 text-red-700 dark:text-red-300'
                            }`}>
                              <Phone size={12} strokeWidth={2.5} />
                            </div>
                            <span className="text-[0.88rem] font-semibold text-ink tabular-nums">
                              {item.isAiCall ? '🤖 AI Voice Call' : item.callDirection === 'inbound' ? '📲 Inbound Call' : 'Outbound Call'} ({item.customerNumber})
                            </span>
                          </div>
                          <span className={`rounded-full border border-solid px-2 py-0.5 text-[0.72rem] font-semibold ${badge.badgeClass}`}>
                            {badge.label}
                          </span>
                        </div>

                        {/* Call Metrics */}
                        <div className="flex flex-wrap gap-3 text-[0.78rem] text-muted tabular-nums">
                          <span>⏱️ <b>Talk Duration:</b> {formatDuration(item.talkDuration)}</span>
                          {item.ringingDuration > 0 && <span>🔔 Ringing: {item.ringingDuration}s</span>}
                          {item.agentName && <span>👤 Agent: {item.agentName}</span>}
                        </div>

                        {/* Call Recording Play/Pause Audio Player */}
                        {item.recordingUrl ? (
                          <CallAudioPlayer audioUrl={item.recordingUrl} />
                        ) : item.talkDuration > 0 ? (
                          <div className="mt-0.5 inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-1 text-[0.75rem] text-amber-700 dark:text-amber-300">
                            <span>⏳ Recording process ho rahi hai...</span>
                          </div>
                        ) : null}

                        {/* IST Timestamp */}
                        <div className="mt-1 flex justify-end text-[0.72rem] text-muted tabular-nums">
                          <span>📅 {formatIST(item.createdAt)}</span>
                        </div>
                      </div>
                    );
                  }

                  if (item.type === 'field_visit') {
                    const v = item.data;
                    const isSelfCheckInCode = String(v.task_code || '').toUpperCase().startsWith('CHK-');
                    const taskCodeBadge = v.task_code ? (
                      <span
                        title={isSelfCheckInCode ? 'Field Executive Self Check-In Visit' : 'Assigned Field Task'}
                        className={`rounded border border-solid px-2 py-0.5 font-mono text-[0.74rem] font-extrabold tabular-nums ${
                          isSelfCheckInCode
                            ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'border-blue-500/30 bg-surface text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        {isSelfCheckInCode ? `🏃 ${v.task_code}` : v.task_code}
                      </span>
                    ) : null;

                    if (v.entry_type === 'TASK') {
                      const matchedExec = (effectiveTeamMembers || []).find(
                        m => (m.user_id || m.id) === v.assigned_to_user_id
                      );
                      const execName = v.assigned_to_name || matchedExec?.emp_name || matchedExec?.name || 'Field Executive';
                      const statusUpper = String(v.status || 'SCHEDULED').toUpperCase();
                      const statusColorMap = {
                        SCHEDULED: { pillClass: 'bg-blue-600 text-white', cardClass: 'bg-blue-500/10 border-blue-500/30', descBorderClass: 'border-blue-500/25', label: isSelfCheckInCode ? '🏃 SELF CHECK-IN' : '📅 TASK ASSIGNED' },
                        PENDING: { pillClass: 'bg-blue-600 text-white', cardClass: 'bg-blue-500/10 border-blue-500/30', descBorderClass: 'border-blue-500/25', label: isSelfCheckInCode ? '🏃 SELF CHECK-IN' : '📅 TASK PENDING' },
                        IN_PROGRESS: {
                          pillClass: isSelfCheckInCode ? 'bg-emerald-700 text-white' : 'bg-amber-600 text-white',
                          cardClass: isSelfCheckInCode ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-amber-500/10 border-amber-500/30',
                          descBorderClass: isSelfCheckInCode ? 'border-emerald-500/25' : 'border-amber-500/25',
                          label: isSelfCheckInCode ? '🏃 SELF VISIT IN PROGRESS' : '🚗 VISIT IN PROGRESS'
                        },
                        COMPLETED: { pillClass: 'bg-emerald-600 text-white', cardClass: 'bg-emerald-500/10 border-emerald-500/30', descBorderClass: 'border-emerald-500/25', label: isSelfCheckInCode ? '✅ SELF VISIT COMPLETED' : '✅ TASK COMPLETED' },
                        CANCELLED: { pillClass: 'bg-red-600 text-white', cardClass: 'bg-red-500/10 border-red-500/30', descBorderClass: 'border-red-500/25', label: '❌ TASK CANCELLED' }
                      };
                      const styleCfg = statusColorMap[statusUpper] || statusColorMap.SCHEDULED;
                      const pMeta = getTaskPriorityMeta(v.priority);
                      const isAdminRole = ['admin', 'superadmin', 'super_admin', 'masteradmin', 'master_admin', 'tenant_admin'].includes(String(userRole || '').toLowerCase());
                      const canEditTask = statusUpper !== 'COMPLETED' && ((userId && String(v.assigned_by_user_id || '') === String(userId)) || isAdminRole);

                      return (
                        <div
                          key={item.id}
                          className={`flex flex-col gap-2 rounded-lg border border-solid px-4 py-3.5 ${styleCfg.cardClass}`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`rounded-full px-2 py-0.5 text-[0.72rem] font-bold ${styleCfg.pillClass}`}>
                                {styleCfg.label}
                              </span>
                              {taskCodeBadge}
                              <span className={`rounded-full border border-solid px-2 py-0.5 text-[0.7rem] font-bold ${pMeta.badgeClass}`}>
                                {pMeta.emoji} {pMeta.label.toUpperCase()}
                              </span>
                              <span className="text-[0.88rem] font-semibold text-ink">
                                {v.task_type || 'Field Visit'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <span className="text-[0.72rem] font-bold text-muted">
                                Status: {statusUpper}
                              </span>
                              {canEditTask && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingFieldTask(v);
                                    setEditTaskExec(v.assigned_to_user_id || '');
                                    setEditTaskPurpose(v.task_type || 'Lead Data Pipeline');
                                    setEditTaskStage(v.form_details?.task_stage || v.form_details?.lead_status || '');
                                    setEditTaskPriority(String(v.priority || 'MEDIUM').toUpperCase());
                                    setEditTaskStatus(statusUpper);
                                    setEditTaskDate(formatIsoToDatetimeLocalIST(v.scheduled_start_time));
                                    setEditTaskDesc(v.form_details?.description || v.form_details?.issue_description || '');
                                    setEditTaskError('');
                                  }}
                                  className="cursor-pointer rounded border border-solid border-blue-500/40 bg-surface px-2 py-0.5 text-[0.7rem] font-bold text-blue-700 transition-colors hover:bg-blue-500/10 dark:text-blue-300"
                                  title="Edit, Reassign or Reschedule this task"
                                >
                                  ✏️ Edit
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap gap-3.5 text-[0.78rem] text-ink">
                            <span>👤 Assigned To: <b>{execName}</b></span>
                            {v.assigned_by_name && <span>🧑‍💼 Assigned By: <b>{v.assigned_by_name}</b></span>}
                          </div>

                          {(v.form_details?.task_stage || v.form_details?.lead_status || v.form_details?.lead_status_at_assign) && (
                            <div className="inline-flex items-center gap-1.5 self-start rounded-md border border-solid border-sky-500/30 bg-sky-500/10 px-2 py-1 text-[0.76rem] font-semibold text-sky-700 dark:text-sky-300">
                              <span>🏷️ {v.form_details?.task_stage_label || (v.form_details?.lead_status ? 'Lead Status' : 'Stage')}:</span>
                              <span>{v.form_details?.task_stage || v.form_details?.lead_status || v.form_details?.lead_status_at_assign}</span>
                            </div>
                          )}

                          {(v.form_details?.description || v.form_details?.issue_description) && (
                            <div className={`rounded-md border border-solid bg-surface/85 px-2.5 py-1.5 text-[0.8rem] leading-relaxed whitespace-pre-wrap text-ink ${styleCfg.descBorderClass}`}>
                              <b>📋 Task Instructions:</b> {v.form_details?.description || v.form_details?.issue_description}
                            </div>
                          )}

                          <div className="mt-1 flex flex-wrap justify-between gap-1.5 text-[0.72rem] text-muted tabular-nums">
                            <span>🗓️ Scheduled: <b>{v.scheduled_start_time ? formatIST(v.scheduled_start_time) : 'Immediate'}</b></span>
                            <span>📅 Assigned: {formatIST(item.createdAt)}</span>
                          </div>
                        </div>
                      );
                    }

                    const isFlagged = v.is_geofence_flagged;
                    return (
                      <div
                        key={item.id}
                        className={`flex flex-col gap-2 rounded-lg border border-solid px-4 py-3.5 ${
                          isFlagged
                            ? 'border-red-500/30 bg-red-500/10'
                            : 'border-emerald-500/30 bg-emerald-500/10'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full px-2 py-0.5 text-[0.72rem] font-bold text-white ${
                              isFlagged ? 'bg-red-600' : 'bg-emerald-600'
                            }`}>
                              {isFlagged ? '🚨 GEOFENCE FLAGGED' : '🟢 FIELD VISIT'}
                            </span>
                            {taskCodeBadge}
                            <span className="text-[0.88rem] font-semibold text-ink">
                              Mode: {v.connectivity_mode?.replace('_', ' ')}
                            </span>
                          </div>
                          <span className="text-[0.75rem] font-semibold text-muted tabular-nums">
                            ⏱️ Duration: {v.duration_minutes || 0} mins
                          </span>
                        </div>

                        {isFlagged && (
                          <div className="rounded bg-red-500/15 px-2 py-1 text-[0.75rem] font-semibold text-red-700 dark:text-red-300">
                            {v.geofence_flag_reason || `Checked in ${v.distance_from_party_meters}m away (>200m limit)`}
                          </div>
                        )}

                        {v.discussion_notes && (
                          <div className="text-[0.85rem] whitespace-pre-wrap text-ink">
                            📝 <b>Notes:</b> {v.discussion_notes}
                          </div>
                        )}

                        <div className="flex flex-wrap gap-3 text-[0.78rem] text-muted tabular-nums">
                          {v.outcome_status && <span>Status: <b>{v.outcome_status}</b></span>}
                          {v.order_value > 0 && <span>Order: <b>₹{v.order_value}</b></span>}
                          {v.payment_collected > 0 && <span>Payment: <b>₹{v.payment_collected}</b> ({v.payment_mode})</span>}
                        </div>

                        {/* Photos & Signature Preview */}
                        {v.photo_watermark_urls && v.photo_watermark_urls.length > 0 && (
                          <div className="mt-1 flex items-center gap-2">
                            <span className="text-[0.75rem] text-muted">📷 Photos:</span>
                            {v.photo_watermark_urls.map((url, i) => (
                              <img
                                key={i}
                                src={url}
                                alt="Watermarked visit"
                                onClick={() => setPreviewPhotoUrl(url)}
                                className="h-10 w-10 cursor-pointer rounded border border-solid border-line-strong object-cover transition-transform hover:scale-105"
                                title="Click to view full photo"
                              />
                            ))}
                          </div>
                        )}

                        <div className="mt-1 flex justify-between text-[0.72rem] text-muted tabular-nums">
                          <span>📍 GPS: {v.check_in_lat ? `${Number(v.check_in_lat).toFixed(4)}°N, ${Number(v.check_in_lng).toFixed(4)}°E` : 'N/A'}</span>
                          <span>📅 {formatIST(item.createdAt)}</span>
                        </div>
                      </div>
                    );
                  }

                  // Note item
                  return (
                    <div key={item.id} className="rounded-lg border border-solid border-line bg-raised p-4 text-[0.9rem]">
                      <p className="m-0 mb-2 whitespace-pre-wrap text-ink">{item.text}</p>
                      <div className="flex justify-between text-[0.75rem] text-muted tabular-nums">
                        <span>👤 {item.createdBy}</span>
                        <span>📅 {formatIST(item.createdAt)}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Add Note & Voice Dictation Area */}
            <div className="border-t border-solid border-line bg-canvas px-6 py-5">
              {isWorkLocked && (
                <div className="mb-2 rounded-md border border-solid border-amber-500/35 bg-amber-500/15 px-2.5 py-1.5 text-[0.74rem] font-semibold text-amber-800 dark:text-amber-300">
                  🔒 Remark / Status अपडेट करने के लिए ऊपर &quot;Check-In to Work&quot; दबाएँ
                </div>
              )}
              {/* Optional Quick Status Transition Bar */}
              <div className={`mb-2 flex items-center justify-between gap-2 ${historyHeader ? 'flex-wrap' : ''}`}>
                <span className="text-[0.75rem] font-semibold text-muted">
                  Add Remark / Note
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[0.7rem] text-muted">Status:</span>
                  <select
                    value={statusForNewNote}
                    disabled={isWorkLocked || isLeadFrozen}
                    onChange={e => setStatusForNewNote(e.target.value)}
                    className={`max-w-[170px] rounded border border-solid px-1.5 py-0.5 text-[0.72rem] outline-none ${
                      isLeadFrozen
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : isWorkLocked
                          ? 'border-line bg-canvas text-ink'
                          : 'border-line bg-surface text-ink'
                    } ${isWorkLocked ? 'opacity-60' : 'opacity-100'} ${
                      (isWorkLocked || isLeadFrozen) ? 'cursor-not-allowed' : 'cursor-pointer'
                    }`}
                    title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : isLeadFrozen ? "Status locked for transferred party" : "Change status with remark"}
                  >
                    <option value="">{isLeadFrozen ? 'Locked (Transferred to Party)' : `Keep current (${currentStatus})`}</option>
                    {mode === 'history'
                      ? <HistoryStageOptions groups={historyGroups} />
                      : renderLeadStageOptgroups(stages, '', 'note')}
                  </select>
                </div>
              </div>

              {/* Realtime Voice Dictation Status */}
              {isListening && listeningTarget === 'note' && (
                <div className="mb-2 flex items-center gap-2 rounded-md bg-red-500/15 px-2 py-1 text-[0.74rem] text-red-700 animate-[fadeIn_0.2s_ease-out] dark:text-red-300">
                  <span className="inline-block h-2 w-2 rounded-full bg-red-500 animate-[pulse-dot_1s_infinite]" />
                  <span className="font-semibold">Listening in {speechLang === 'hi-IN' ? 'Hindi ➔ Hinglish' : 'English'}...</span>
                  {interimTranscript && <span className="truncate text-red-900 italic dark:text-red-200">"{interimTranscript}"</span>}
                </div>
              )}

              {speechError && (
                <div className="mb-2 rounded bg-red-500/10 px-2 py-1 text-[0.72rem] text-red-700 dark:text-red-300">
                  ⚠️ {speechError}
                </div>
              )}

              <form onSubmit={handleAddNote} className="flex items-center gap-1.5">
                <input 
                  type="text" 
                  value={newNote} 
                  disabled={isWorkLocked}
                  onChange={e => setNewNote(e.target.value)} 
                  placeholder={isWorkLocked ? 'Read-Only — ऊपर "Check-In to Work" दबाकर अनलॉक करें' : (isListening && listeningTarget === 'note' ? "Listening... speak now..." : "Type or dictate remark...")} 
                  className={`flex-1 rounded-lg border-solid px-3 py-2.5 text-[0.84rem] text-ink outline-none transition-colors ${
                    isListening && listeningTarget === 'note' ? 'border-2 border-red-500' : 'border border-line focus:border-accent'
                  } ${isWorkLocked ? 'cursor-not-allowed bg-canvas opacity-65' : 'cursor-text bg-surface opacity-100'}`}
                />

                {/* Voice Language Toggle (EN / HI) */}
                <button
                  type="button"
                  disabled={isWorkLocked}
                  onClick={toggleSpeechLanguage}
                  title={`Click to switch speech language (Current: ${speechLang.startsWith('en') ? 'English' : 'Hindi'})`}
                  className={`inline-flex h-[38px] items-center justify-center rounded-md border border-solid border-line px-2 text-[0.68rem] font-bold select-none transition-colors ${
                    speechLang === 'hi-IN'
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : 'bg-surface text-accent hover:bg-raised'
                  } ${isWorkLocked ? 'cursor-not-allowed opacity-55' : 'cursor-pointer opacity-100'}`}
                >
                  {speechLang.startsWith('en') ? 'EN' : 'HI'}
                </button>

                {/* Microphone Toggle Button */}
                <button
                  type="button"
                  disabled={isWorkLocked}
                  onClick={() => toggleSpeechRecognition('note')}
                  title={isListening && listeningTarget === 'note' ? "Stop Voice Dictation" : "Dictate note with Voice"}
                  className={`inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg transition-all ${
                    isListening && listeningTarget === 'note'
                      ? 'border-0 bg-red-500 text-white shadow-[0_0_10px_rgba(239,68,68,0.5)]'
                      : 'border border-solid border-line bg-surface text-accent hover:bg-raised'
                  } ${isWorkLocked ? 'cursor-not-allowed opacity-55' : 'cursor-pointer opacity-100'}`}
                >
                  {isListening && listeningTarget === 'note' ? <MicOff size={18} /> : <Mic size={18} />}
                </button>

                {/* Send Note Button */}
                <button 
                  type="submit" 
                  disabled={isWorkLocked || (!newNote.trim() && !statusForNewNote)}
                  title="Send Note"
                  className={`inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-lg border-0 text-white transition-opacity ${
                    (isWorkLocked || (!newNote.trim() && !statusForNewNote))
                      ? 'cursor-not-allowed bg-line'
                      : 'cursor-pointer bg-accent hover:opacity-90'
                  }`}
                >
                  <Send size={16} />
                </button>
              </form>
              <style>{`
                @keyframes pulse-dot {
                  0% { opacity: 1; transform: scale(1); }
                  50% { opacity: 0.3; transform: scale(0.8); }
                  100% { opacity: 1; transform: scale(1); }
                }
              `}</style>
            </div>
          </>
        )}
      </div>
    </div>

    <style>{`
      @keyframes fadeInLeadModal {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes scaleInLeadModal {
        from { opacity: 0; transform: scale(0.96); }
        to { opacity: 1; transform: scale(1); }
      }
      .lead-profile-window-controls {
        display: inline-flex;
        align-items: center;
        gap: 0.15rem;
      }
      .lead-history-header {
        grid-template-columns: minmax(0, 1fr) auto auto;
        grid-template-areas: "identity nav actions";
        gap: 0.5rem 0.75rem;
        padding: 0.65rem 1.25rem;
        flex-shrink: 0;
      }
      .lead-history-identity { grid-area: identity; white-space: nowrap; }
      .lead-history-nav {
        grid-area: nav;
        justify-self: end;
        display: flex;
        align-items: center;
        gap: 0.4rem;
        padding: 3px 6px;
        border-radius: 8px;
        border: 1px solid var(--border-light);
        background: var(--bg-primary);
      }
      .lead-history-nav > span {
        font-variant-numeric: tabular-nums;
        text-align: center;
      }
      .lead-history-actions {
        grid-area: actions;
        justify-self: end;
        display: flex;
        align-items: center;
        gap: 0.5rem;
        white-space: nowrap;
      }
      [data-lead-profile] .lead-history-header {
        border-width: 0 0 1px;
        padding: 8px 12px;
        gap: 8px;
      }
      [data-lead-profile] .lead-modal-left {
        border-width: 0 1px 0 0;
        padding: 12px;
        gap: 8px;
        box-sizing: border-box;
      }
      [data-lead-profile] .lead-history-summary {
        margin: -12px -12px 0;
        padding: 12px 12px 8px;
      }
      [data-lead-profile] .lead-history-contacts {
        height: auto;
        max-height: clamp(7.25rem, 16vh, 10rem);
      }
      .lead-history-summary {
        flex: none;
        margin: -1.25rem -1.25rem 0;
        padding: 1.25rem 1.25rem 0.8rem;
        background: var(--bg-surface);
        border-bottom: 2px solid var(--border-light);
        min-width: 0;
      }
      .lead-history-summary h2 {
        margin: 0 0 0.55rem;
        font-size: 1.15rem;
        line-height: 1.5rem;
        font-weight: 700;
        color: var(--text-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .lead-history-contacts {
        min-width: 0;
        height: clamp(7.25rem, 16vh, 10rem);
        overflow-y: auto;
        scrollbar-width: thin;
        font-size: 0.78rem;
        color: var(--text-secondary);
      }
      .lead-history-contact-group {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.3rem 0.45rem;
        overflow-wrap: anywhere;
      }
      .lead-history-contact-group + .lead-history-contact-group {
        margin-top: 0.3rem;
        padding-top: 0.3rem;
        border-top: 1px solid var(--border-light);
      }
      .lead-history-person, .lead-history-phone {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.35rem;
        min-width: 0;
      }
      .lead-history-person { color: var(--text-primary); }
      .lead-history-person > span {
        color: var(--accent-color, #2563eb);
        font-size: 0.7rem;
      }
      .lead-history-phone {
        background: var(--bg-primary);
        border: 1px solid var(--border-light);
        padding: 0.2rem 0.4rem;
        border-radius: 7px;
        font-size: 0.72rem;
      }
      .lead-history-phone > span:first-child { font-weight: 600; }
      .lead-history-contacts > span { line-height: calc(24px + 0.4rem); }
      @media (max-width: 740px) {
        .lead-history-header {
          grid-template-columns: minmax(0, 1fr) auto;
          grid-template-areas: "identity actions" "nav nav";
          padding: 0.5rem 0.8rem;
        }
        .lead-history-nav { justify-self: stretch; justify-content: space-between; }
      }
      @media (max-width: 460px) {
        .lead-history-header {
          grid-template-columns: minmax(0, 1fr);
          grid-template-areas: "identity" "actions" "nav";
          row-gap: 0.35rem;
        }
        .lead-history-actions { justify-self: stretch; justify-content: space-between; }
      }
      ${leadProfileControlStyles}
      @media (max-width: 768px) {
        .lead-history-header ~ .lead-modal-body > .lead-modal-right form > input {
          min-width: 0;
        }
        .lead-history-header ~ .lead-modal-body > .lead-modal-left {
          flex: none;
          min-width: 0 !important;
          overflow-y: visible !important;
        }
        .lead-profile-window .lead-modal-left {
          min-width: 0 !important;
        }
        .lead-modal-body {
          flex-direction: column !important;
          overflow-y: auto !important;
        }
        .lead-modal-left {
          width: 100% !important;
          max-width: 100% !important;
          border-right: none !important;
          border-bottom: 1px solid var(--border-light) !important;
        }
        .lead-modal-right {
          width: 100% !important;
          overflow: visible !important;
        }
      }
    `}</style>
  </div>
</div>
  );
}
