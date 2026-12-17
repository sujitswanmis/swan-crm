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
import LeadWorkSessionBar, { LeadWorkSessionsHistoryList, isAdminOrSuperAdminRole } from './LeadWorkSessionBar';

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
  { value: 'CRITICAL', emoji: '🔴', label: 'Critical', bg: '#fef2f2', color: '#dc2626', border: '#fecaca' },
  { value: 'URGENT', emoji: '🟠', label: 'Urgent', bg: '#fff7ed', color: '#ea580c', border: '#fed7aa' },
  { value: 'HIGH', emoji: '🟡', label: 'High', bg: '#fefce8', color: '#ca8a04', border: '#fef08a' },
  { value: 'MEDIUM', emoji: '🔵', label: 'Medium', bg: '#eff6ff', color: '#2563eb', border: '#bfdbfe' },
  { value: 'LOW', emoji: '🟢', label: 'Low', bg: '#f0fdf4', color: '#16a34a', border: '#bbf7d0' },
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
      border: '#a7f3d0'
    };
  }
  if (cause === 'busy' || cause.includes('busy')) {
    return {
      label: 'Customer Busy',
      bg: '#fffbeb',
      color: '#d97706',
      border: '#fde68a'
    };
  }
  if (cause === 'rejected' || cause.includes('reject') || cause.includes('cancel')) {
    return {
      label: 'Cut / Declined',
      bg: '#fef2f2',
      color: '#dc2626',
      border: '#fecaca'
    };
  }
  if (cause === 'no_answer' || cause.includes('timeout') || cause.includes('no-answer')) {
    return {
      label: 'No Answer',
      bg: '#f8fafc',
      color: '#64748b',
      border: '#cbd5e1'
    };
  }
  if (cause === 'failed' || st === 'failed') {
    return {
      label: 'Failed / Unreachable',
      bg: '#fef2f2',
      color: '#dc2626',
      border: '#fecaca'
    };
  }
  return {
    label: st ? st.toUpperCase() : 'CALL',
    bg: '#f1f5f9',
    color: '#475569',
    border: '#cbd5e1'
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
    <div style={{
      marginTop: '0.6rem',
      padding: '0.6rem 0.75rem',
      backgroundColor: 'var(--bg-surface, #ffffff)',
      borderRadius: '8px',
      border: '1px solid var(--border-light, #e2e8f0)',
      display: 'flex',
      alignItems: 'center',
      gap: '0.75rem'
    }}>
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
        style={{
          width: '32px',
          height: '32px',
          borderRadius: '50%',
          backgroundColor: isPlaying ? '#dc2626' : '#059669',
          color: '#ffffff',
          border: 'none',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'pointer',
          flexShrink: 0,
          boxShadow: '0 2px 4px rgba(0,0,0,0.1)',
          transition: 'all 0.15s ease'
        }}
      >
        {isPlaying ? <Pause size={14} fill="#ffffff" /> : <Play size={14} fill="#ffffff" style={{ marginLeft: '2px' }} />}
      </button>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '3px' }}>
        <input
          type="range"
          min={0}
          max={duration || 100}
          step={0.1}
          value={currentTime}
          onChange={handleSeek}
          style={{
            width: '100%',
            height: '4px',
            accentColor: '#059669',
            cursor: 'pointer'
          }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', color: 'var(--text-secondary, #64748b)', fontFamily: 'monospace' }}>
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
        style={{
          color: 'var(--text-secondary, #64748b)',
          padding: '4px',
          borderRadius: '4px',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          textDecoration: 'none'
        }}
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
  const [savingField, setSavingField] = useState(null);
  const [savedFieldSuccess, setSavedFieldSuccess] = useState(null);
  const [clientStatuses, setClientStatuses] = useState(DEFAULT_CLIENT_STATUSES);
  const [priorities, setPriorities] = useState(DEFAULT_PRIORITIES);
  const [businessTypes, setBusinessTypes] = useState(DEFAULT_BUSINESS_TYPES);
  const [isTransferringParty, setIsTransferringParty] = useState(false);
  const [transferredPartyCode, setTransferredPartyCode] = useState(null);

  const handleTransferToPartyMaster = async () => {
    if (!lead || isTransferringParty) return;
    const ok = window.confirm(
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
    }
  }, [lead?.id, activeLead?.status, activeLead?.client_status, activeLead?.clientStatus, activeLead?.priority, activeLead?.business_type, activeLead?.requirement, activeLead?.investment, activeLead?.buying_timeline, stages]);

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
    setCurrentInvestment(lead.investment || '');
    setCurrentBuyingTimeline(lead.buying_timeline || '');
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
    <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '1px 7px', borderRadius: '9999px', backgroundColor: 'var(--bg-primary)', color: 'var(--text-secondary)', border: '1px solid var(--border-light)' }}>
      REF: #{headerLead.lead_ref_id}
    </span>
  ) : null;

  return (
    <div
      className={canManageWindow ? 'lead-profile-window' : undefined}
      style={{
          position: 'fixed', 
          top: 0, 
          left: 0, 
          right: 0, 
          bottom: 0, 
          backgroundColor: 'rgba(15, 23, 42, 0.65)', 
          backdropFilter: 'blur(4px)', 
          zIndex: 9999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: fillViewport ? 'env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)' : '1rem',
          animation: 'fadeInLeadModal 0.2s ease-out'
        }} 
      >
        {/* Centered Modal Card */}
        <div 
          style={{ 
            width: fillViewport ? '100%' : 'min(980px, 96vw)',
            height: fillViewport ? '100%' : 'min(860px, 92vh)',
            backgroundColor: 'var(--bg-surface)', 
            zIndex: 10000,
            borderRadius: fillViewport ? 0 : '16px',
            boxShadow: '0 25px 60px -15px rgba(0,0,0,0.35)', 
            display: 'flex', 
            flexDirection: 'column',
            overflow: 'hidden',
            border: '1px solid var(--border-light)',
            animation: 'scaleInLeadModal 0.2s ease-out'
          }}
          onClick={e => e.stopPropagation()}
        >
          {/* Header with Navigation Bar */}
          <div className={historyHeader ? 'lead-history-header' : undefined} style={{
            padding: historyHeader ? undefined : '0.85rem 1.25rem',
            borderBottom: '1px solid var(--border-light)', 
            display: historyHeader ? 'grid' : 'flex',
            justifyContent: 'space-between', 
            alignItems: 'center', 
            backgroundColor: 'var(--bg-surface)',
            gap: historyHeader ? undefined : '0.75rem',
            flexWrap: 'wrap'
          }}>
            {isEditing ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', flex: 1, marginRight: '0.5rem' }}>
                <input name="name" value={editForm.name} onChange={handleEditChange} style={{ fontSize: '1.1rem', fontWeight: 600, padding: '0.25rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)' }} />
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input name="company" value={editForm.company} onChange={handleEditChange} placeholder="Company" style={{ padding: '0.25rem 0.5rem', width: '50%', borderRadius: '4px', border: '1px solid var(--border-light)', fontSize: '0.8rem' }} />
                  <input name="phone" value={editForm.phone} onChange={handleEditChange} placeholder="Phone" style={{ padding: '0.25rem 0.5rem', width: '50%', borderRadius: '4px', border: '1px solid var(--border-light)', fontSize: '0.8rem' }} />
                </div>
                <input name="email" value={editForm.email} onChange={handleEditChange} placeholder="Email" style={{ padding: '0.25rem 0.5rem', width: '100%', borderRadius: '4px', border: '1px solid var(--border-light)', fontSize: '0.8rem' }} />
              </div>
            ) : historyHeader ? (
              <div className="lead-history-identity">{referenceBadge}</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: '220px', flex: '1 1 auto' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <h2 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)', margin: 0, overflowWrap: 'anywhere' }}>
                    {heading}
                  </h2>
                  {referenceBadge}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  {subtitle && <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{subtitle}</span>}
                  {subtitle && (currentLead.phone || currentLead.email) && <span>•</span>}
                  {currentLead.phone && <MaskedPhoneDisplay phone={currentLead.phone} size="sm" />}
                  {headerLead.email && <span>•</span>}
                  {headerLead.email && <span style={{ overflowWrap: 'anywhere' }}>✉️ {headerLead.email}</span>}
                </div>
              </div>
            )}

            {/* Center: Next / Prev Navigation Controls */}
            {(onNextLead || onPrevLead || totalLeadsCount > 0) && (
              <div className={historyHeader ? 'lead-history-nav' : undefined} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', backgroundColor: 'var(--bg-primary)', padding: '3px 6px', borderRadius: '8px', border: '1px solid var(--border-light)' }}>
                <button
                  type="button"
                  onClick={handleSafePrevLead}
                  disabled={!hasPrevLead}
                  title="Previous Lead (Alt + Left Arrow)"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '0.3rem 0.6rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-light)',
                    backgroundColor: hasPrevLead ? 'var(--bg-surface)' : 'transparent',
                    color: hasPrevLead ? 'var(--text-primary)' : 'var(--text-secondary)',
                    opacity: hasPrevLead ? 1 : 0.4,
                    cursor: hasPrevLead ? 'pointer' : 'not-allowed',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    boxShadow: hasPrevLead ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <ChevronLeft size={14} />
                  <span>Prev</span>
                </button>

                {totalLeadsCount > 0 && (
                  <span style={{
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    color: 'var(--text-secondary)',
                    padding: '0 0.4rem',
                    minWidth: historyHeader ? `calc(${String(totalLeadsCount).length * 2 + 2}ch + 1.2rem)` : undefined,
                    whiteSpace: 'nowrap'
                  }}>
                    <b style={{ color: 'var(--accent-color)' }}>{currentLeadIndex || 1}</b> / {totalLeadsCount}
                  </span>
                )}

                <button
                  type="button"
                  onClick={handleSafeNextLead}
                  disabled={!hasNextLead}
                  title="Next Lead (Alt + Right Arrow)"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '0.3rem 0.6rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-light)',
                    backgroundColor: hasNextLead ? 'var(--bg-surface)' : 'transparent',
                    color: hasNextLead ? 'var(--text-primary)' : 'var(--text-secondary)',
                    opacity: hasNextLead ? 1 : 0.4,
                    cursor: hasNextLead ? 'pointer' : 'not-allowed',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    boxShadow: hasNextLead ? '0 1px 2px rgba(0,0,0,0.05)' : 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            )}

            {/* Right Action Buttons */}
            <div className={historyHeader ? 'lead-history-actions' : undefined} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => {
                  if (!requireWorkCheckIn('Field Visit Assign')) return;
                  setFieldVisitStage(getDefaultFieldVisitStage(fieldVisitPurpose, currentStatus));
                  setFieldVisitPriority('MEDIUM');
                  setShowFieldAssignModal(true);
                }}
                style={{
                  padding: '0.3rem 0.65rem',
                  border: '1px solid #3b82f6',
                  background: '#eff6ff',
                  color: '#1d4ed8',
                  borderRadius: '6px',
                  cursor: isWorkLocked ? 'not-allowed' : 'pointer',
                  opacity: isWorkLocked ? 0.55 : 1,
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.3rem'
                }}
                title="Assign Field Force Visit"
              >
                🚗 Field Visit
              </button>

              {mode !== 'history' && !isEditing && (
                <button 
                  onClick={() => setIsEditing(true)} 
                  style={{ padding: '0.3rem 0.65rem', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', borderRadius: '6px', cursor: 'pointer', fontSize: '0.76rem', display: 'flex', alignItems: 'center', gap: '0.25rem' }}
                >
                  ✏️ Edit
                </button>
              )}
              {isEditing && (
                <div style={{ display: 'flex', gap: '0.4rem' }}>
                  <button onClick={() => { setIsEditing(false); if(mode==='edit') onClose(); }} style={{ padding: '0.3rem 0.65rem', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', borderRadius: '6px', cursor: 'pointer', fontSize: '0.76rem' }}>Cancel</button>
                  <button onClick={handleSaveEdit} style={{ padding: '0.3rem 0.65rem', border: 'none', background: 'var(--accent-color)', color: 'white', borderRadius: '6px', cursor: 'pointer', fontSize: '0.76rem' }}>Save</button>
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
                  style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0.35rem', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}
                >
                  <X size={19} />
                </button>
              )}
            </div>
          </div>

          {mode === 'history' && (
            <LeadWorkSessionBar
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
            <div style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(0,0,0,0.5)',
              zIndex: 10001,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16
            }}>
              <div style={{
                background: '#ffffff',
                borderRadius: 12,
                width: 'min(440px, 94vw)',
                padding: 20,
                boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12
              }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                    Assign Field Visit Task
                  </h3>
                  <button onClick={() => setShowFieldAssignModal(false)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                    <X size={18} />
                  </button>
                </div>

                <div style={{ fontSize: 12, color: '#64748b' }}>
                  Assign field executive to visit <strong>{currentLead.company || currentLead.name}</strong> on site.
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={{ position: 'relative' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                      <label style={{ fontSize: 12, fontWeight: 700, color: '#1e293b' }}>
                        Select Field Executive *
                      </label>
                      <span style={{ fontSize: 11, color: '#64748b' }}>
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
                        <div style={{ position: 'relative' }}>
                          {/* Dropdown Trigger Box */}
                          <div
                            onClick={() => setIsFieldDropdownOpen(prev => !prev)}
                            style={{
                              width: '100%',
                              padding: '9px 12px',
                              borderRadius: 6,
                              border: isFieldDropdownOpen ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                              fontSize: 13,
                              background: '#ffffff',
                              color: selectedMember ? '#0f172a' : '#64748b',
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              boxSizing: 'border-box',
                              boxShadow: isFieldDropdownOpen ? '0 0 0 2px rgba(37,99,235,0.1)' : 'none'
                            }}
                          >
                            <span style={{ fontWeight: selectedMember ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {selectedMember
                                ? `${selectedMember.emp_name || selectedMember.name} (${selectedMember.role || 'Executive'}${selectedMember.company ? ` • ${selectedMember.company}` : ''})`
                                : '-- Choose Field Executive --'}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                              {selectedMember && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedFieldExecutive('');
                                    setFieldExecSearch('');
                                  }}
                                  style={{
                                    background: '#fee2e2',
                                    border: 'none',
                                    color: '#dc2626',
                                    fontSize: 11,
                                    fontWeight: 700,
                                    borderRadius: 4,
                                    padding: '2px 6px',
                                    cursor: 'pointer'
                                  }}
                                  title="Clear selection"
                                >
                                  ✕ Clear
                                </button>
                              )}
                              <ChevronDown size={15} color="#64748b" style={{ transform: isFieldDropdownOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />
                            </div>
                          </div>

                          {/* Floating Popover Dropdown */}
                          {isFieldDropdownOpen && (
                            <>
                              {/* Invisible backdrop to close on outside click */}
                              <div
                                onClick={() => setIsFieldDropdownOpen(false)}
                                style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 90 }}
                              />

                              <div style={{
                                position: 'absolute',
                                top: '100%',
                                left: 0,
                                right: 0,
                                zIndex: 100,
                                background: '#ffffff',
                                border: '1px solid #cbd5e1',
                                borderRadius: 8,
                                boxShadow: '0 10px 25px -5px rgba(0,0,0,0.15), 0 8px 10px -6px rgba(0,0,0,0.1)',
                                marginTop: 4,
                                padding: 8
                              }}>
                                {/* Search input inside dropdown */}
                                <div style={{ position: 'relative', marginBottom: 6 }}>
                                  <Search size={14} color="#94a3b8" style={{ position: 'absolute', left: 10, top: 10 }} />
                                  <input
                                    type="text"
                                    autoFocus
                                    value={fieldExecSearch}
                                    onChange={(e) => setFieldExecSearch(e.target.value)}
                                    placeholder="🔍 Search executive by name, ID or role..."
                                    style={{
                                      width: '100%',
                                      padding: '8px 10px 8px 30px',
                                      borderRadius: 6,
                                      border: '1.5px solid #cbd5e1',
                                      fontSize: 12,
                                      background: '#f8fafc',
                                      color: '#0f172a',
                                      boxSizing: 'border-box',
                                      outline: 'none'
                                    }}
                                  />
                                </div>

                                {/* Filtered Executives List */}
                                <div style={{ maxHeight: 180, overflowY: 'auto' }}>
                                  {filtered.length === 0 ? (
                                    <div style={{ padding: '14px', textAlign: 'center', fontSize: 12, color: '#64748b' }}>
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
                                          style={{
                                            padding: '8px 10px',
                                            borderRadius: 6,
                                            cursor: 'pointer',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            background: isCurrentSelected ? '#eff6ff' : 'transparent',
                                            marginBottom: 2
                                          }}
                                          onMouseEnter={(e) => { if (!isCurrentSelected) e.currentTarget.style.background = '#f8fafc'; }}
                                          onMouseLeave={(e) => { if (!isCurrentSelected) e.currentTarget.style.background = 'transparent'; }}
                                        >
                                          <div>
                                            <div style={{ fontSize: 13, fontWeight: isCurrentSelected ? 700 : 600, color: isCurrentSelected ? '#1d4ed8' : '#0f172a' }}>
                                              {name}
                                            </div>
                                            <div style={{ fontSize: 11, color: '#64748b' }}>
                                              {role} {m.company ? `• ${m.company}` : ''}
                                            </div>
                                          </div>
                                          {isCurrentSelected && (
                                            <span style={{ fontSize: 11, fontWeight: 700, color: '#2563eb' }}>✓ Selected</span>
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
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                      Visit Purpose / Task Type *
                    </label>
                    <select
                      value={fieldVisitPurpose}
                      onChange={(e) => {
                        const nextPurpose = e.target.value;
                        setFieldVisitPurpose(nextPurpose);
                        setFieldVisitStage(getDefaultFieldVisitStage(nextPurpose, currentStatus));
                      }}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, background: '#ffffff', color: '#0f172a' }}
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
                        <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                          {stageCfg.fieldLabel} *
                        </label>
                        <select
                          value={fieldVisitStage}
                          onChange={(e) => setFieldVisitStage(e.target.value)}
                          style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, background: '#ffffff', color: '#0f172a' }}
                        >
                          {stageCfg.useLeadStages
                            ? renderLeadStageOptgroups(stages, fieldVisitStage, 'assign')
                            : stageCfg.options.map((opt) => (
                                <option key={opt} value={opt}>{opt}</option>
                              ))}
                        </select>
                        {stageCfg.useLeadStages && (
                          <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
                            Assign ke time ka Lead Status task ke saath save hoga (CRM Lead stage visit complete hone par update hoga).
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                      Task Priority *
                    </label>
                    <select
                      value={fieldVisitPriority}
                      onChange={(e) => setFieldVisitPriority(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, background: '#ffffff', color: '#0f172a' }}
                    >
                      {TASK_PRIORITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.emoji} {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                      Scheduled Visit Date & Time (IST)
                    </label>
                    <input
                      type="datetime-local"
                      value={fieldVisitDate}
                      onChange={(e) => setFieldVisitDate(e.target.value)}
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, boxSizing: 'border-box', background: '#ffffff', color: '#0f172a' }}
                    />
                  </div>

                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                      Task Description / Instructions *
                    </label>
                    <textarea
                      rows={3}
                      value={fieldVisitDescription}
                      onChange={(e) => setFieldVisitDescription(e.target.value)}
                      placeholder="Field executive ko batayein ki is visit par kya kaam karna hai (e.g. demo dena, quotation share karna, site inspection, payment collection)..."
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, boxSizing: 'border-box', background: '#ffffff', color: '#0f172a', resize: 'vertical', fontFamily: 'inherit' }}
                    />
                  </div>
                </div>

                {fieldAssignError && (
                  <div style={{ padding: '8px 12px', background: '#fee2e2', border: '1px solid #fecaca', borderRadius: 6, color: '#dc2626', fontSize: 12, fontWeight: 600 }}>
                    ⚠️ {fieldAssignError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowFieldAssignModal(false);
                      setFieldAssignError('');
                    }}
                    style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12, cursor: 'pointer' }}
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
                    style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#2563eb', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
                  >
                    {isSchedulingField ? 'Assigning...' : 'Assign Field Task'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Centered Success Popup Modal */}
          {fieldTaskSuccessModal && (
            <div style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.65)',
              backdropFilter: 'blur(3px)',
              zIndex: 10002,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16
            }}>
              <div style={{
                background: '#ffffff',
                borderRadius: 16,
                width: 'min(420px, 92vw)',
                padding: '28px 24px 24px',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 14
              }}>
                {/* Large Green Check Icon */}
                <div style={{
                  width: 64,
                  height: 64,
                  borderRadius: '50%',
                  background: '#dcfce7',
                  color: '#16a34a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 0 0 8px #f0fdf4'
                }}>
                  <CheckCircle2 size={36} color="#16a34a" />
                </div>

                <div>
                  <h3 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 800, color: '#0f172a' }}>
                    Field Visit Task Assigned!
                  </h3>
                  <p style={{ margin: 0, fontSize: 13, color: '#64748b', lineHeight: 1.5 }}>
                    Task has been assigned and dispatched to executive's mobile app.
                  </p>
                </div>

                {/* Details Card */}
                <div style={{
                  width: '100%',
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: 10,
                  padding: 14,
                  textAlign: 'left',
                  fontSize: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  boxSizing: 'border-box'
                }}>
                  {fieldTaskSuccessModal.taskCode && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #f1f5f9', paddingBottom: 6 }}>
                      <span style={{ color: '#64748b', fontWeight: 600 }}>Task ID:</span>
                      <span style={{
                        color: '#1d4ed8',
                        background: '#eff6ff',
                        border: '1px solid #bfdbfe',
                        padding: '2px 8px',
                        borderRadius: 6,
                        fontWeight: 800,
                        fontFamily: 'monospace',
                        fontSize: 12
                      }}>
                        {fieldTaskSuccessModal.taskCode}
                      </span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: 6 }}>
                    <span style={{ color: '#64748b', fontWeight: 600 }}>Client / Party:</span>
                    <strong style={{ color: '#0f172a' }}>{fieldTaskSuccessModal.leadName}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: 6 }}>
                    <span style={{ color: '#64748b', fontWeight: 600 }}>Assigned To:</span>
                    <strong style={{ color: '#2563eb' }}>{fieldTaskSuccessModal.executiveName} ({fieldTaskSuccessModal.role})</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9', paddingBottom: 6 }}>
                    <span style={{ color: '#64748b', fontWeight: 600 }}>Task Purpose:</span>
                    <span style={{ color: '#0f172a', fontWeight: 600 }}>{fieldTaskSuccessModal.taskType}</span>
                  </div>
                  {(() => {
                    const pMeta = getTaskPriorityMeta(fieldTaskSuccessModal.priority);
                    return (
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #f1f5f9', paddingBottom: 6 }}>
                        <span style={{ color: '#64748b', fontWeight: 600 }}>Task Priority:</span>
                        <span style={{
                          background: pMeta.bg,
                          color: pMeta.color,
                          border: `1px solid ${pMeta.border}`,
                          padding: '2px 8px',
                          borderRadius: 9999,
                          fontWeight: 700,
                          fontSize: 11
                        }}>
                          {pMeta.emoji} {pMeta.label.toUpperCase()}
                        </span>
                      </div>
                    );
                  })()}
                  {fieldTaskSuccessModal.taskStage && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, borderBottom: '1px solid #f1f5f9', paddingBottom: 6 }}>
                      <span style={{ color: '#64748b', fontWeight: 600 }}>{fieldTaskSuccessModal.taskStageLabel || 'Stage'}:</span>
                      <span style={{ color: '#0369a1', fontWeight: 700, textAlign: 'right' }}>{fieldTaskSuccessModal.taskStage}</span>
                    </div>
                  )}
                  <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: fieldTaskSuccessModal.taskDescription ? '1px solid #f1f5f9' : 'none', paddingBottom: fieldTaskSuccessModal.taskDescription ? 6 : 0 }}>
                    <span style={{ color: '#64748b', fontWeight: 600 }}>Schedule:</span>
                    <span style={{ color: '#16a34a', fontWeight: 700 }}>📅 {fieldTaskSuccessModal.scheduledTime}</span>
                  </div>
                  {fieldTaskSuccessModal.taskDescription && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, paddingTop: 2 }}>
                      <span style={{ color: '#64748b', fontWeight: 600 }}>Instructions / Description:</span>
                      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: 6, padding: '7px 9px', color: '#0f172a', lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
                        {fieldTaskSuccessModal.taskDescription}
                      </div>
                    </div>
                  )}
                </div>

                {/* Big Done Button in Center */}
                <button
                  type="button"
                  onClick={() => setFieldTaskSuccessModal(null)}
                  style={{
                    width: '100%',
                    padding: '11px',
                    borderRadius: 8,
                    background: '#2563eb',
                    color: '#ffffff',
                    border: 'none',
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: 'pointer',
                    boxShadow: '0 4px 12px rgba(37,99,235,0.3)',
                    marginTop: 4
                  }}
                >
                  OK, Great!
                </button>
              </div>
            </div>
          )}

          {/* Edit Field Visit Task Modal (Creator or Admin) */}
          {editingFieldTask && (
            <div style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 23, 42, 0.55)',
              backdropFilter: 'blur(2px)',
              zIndex: 10003,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16
            }}>
              <div style={{
                background: '#ffffff',
                borderRadius: 12,
                width: 'min(480px, 95vw)',
                maxHeight: '90vh',
                overflowY: 'auto',
                padding: 20,
                boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.25)',
                display: 'flex',
                flexDirection: 'column',
                gap: 12
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #e2e8f0', paddingBottom: 10 }}>
                  <div>
                    <h4 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                      Edit Field Task ({editingFieldTask.task_code || 'TASK'})
                    </h4>
                    <p style={{ margin: '2px 0 0', fontSize: 12, color: '#64748b' }}>
                      Reassign executive, update priority, reschedule (IST), or edit instructions.
                    </p>
                  </div>
                  <button type="button" onClick={() => setEditingFieldTask(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                    <X size={18} color="#64748b" />
                  </button>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                      Field Executive *
                    </label>
                    <select
                      value={editTaskExec}
                      onChange={(e) => setEditTaskExec(e.target.value)}
                      style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, background: '#ffffff', color: '#0f172a' }}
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
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                      Task Priority *
                    </label>
                    <select
                      value={editTaskPriority}
                      onChange={(e) => setEditTaskPriority(e.target.value)}
                      style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, background: '#ffffff', color: '#0f172a' }}
                    >
                      {TASK_PRIORITY_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.emoji} {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                      Visit Purpose / Task Type *
                    </label>
                    <select
                      value={editTaskPurpose}
                      onChange={(e) => {
                        const nextP = e.target.value;
                        setEditTaskPurpose(nextP);
                        setEditTaskStage(getDefaultFieldVisitStage(nextP, currentStatus));
                      }}
                      style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, background: '#ffffff', color: '#0f172a' }}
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
                    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                      Task Status
                    </label>
                    <select
                      value={editTaskStatus}
                      onChange={(e) => setEditTaskStatus(e.target.value)}
                      style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, background: '#ffffff', color: '#0f172a' }}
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
                      <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                        {stageCfg.fieldLabel}
                      </label>
                      <select
                        value={editTaskStage}
                        onChange={(e) => setEditTaskStage(e.target.value)}
                        style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, background: '#ffffff', color: '#0f172a' }}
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
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                    Scheduled Visit Date &amp; Time (IST)
                  </label>
                  <input
                    type="datetime-local"
                    value={editTaskDate}
                    onChange={(e) => setEditTaskDate(e.target.value)}
                    style={{ width: '100%', padding: '7px 9px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, boxSizing: 'border-box', background: '#ffffff', color: '#0f172a' }}
                  />
                </div>

                <div>
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', display: 'block', marginBottom: 4 }}>
                    Task Description / Instructions *
                  </label>
                  <textarea
                    rows={3}
                    value={editTaskDesc}
                    onChange={(e) => setEditTaskDesc(e.target.value)}
                    style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13, boxSizing: 'border-box', background: '#ffffff', color: '#0f172a', resize: 'vertical', fontFamily: 'inherit' }}
                  />
                </div>

                {editTaskError && (
                  <div style={{ padding: '8px 10px', background: '#fee2e2', border: '1px solid #fecaca', borderRadius: 6, color: '#dc2626', fontSize: 12, fontWeight: 600 }}>
                    ⚠️ {editTaskError}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={() => setEditingFieldTask(null)}
                    style={{ padding: '8px 14px', borderRadius: 6, border: '1px solid #cbd5e1', background: '#fff', fontSize: 12, cursor: 'pointer' }}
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
                    style={{ padding: '8px 14px', borderRadius: 6, border: 'none', background: '#2563eb', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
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
              style={{
                position: 'fixed',
                inset: 0,
                backgroundColor: 'rgba(0,0,0,0.85)',
                zIndex: 10002,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 20
              }}
            >
              <div style={{ position: 'relative', maxWidth: '90vw', maxHeight: '90vh' }}>
                <img src={previewPhotoUrl} alt="Watermark Zoom" style={{ maxWidth: '100%', maxHeight: '90vh', borderRadius: 8, boxShadow: '0 10px 30px rgba(0,0,0,0.5)' }} />
                <button
                  onClick={() => setPreviewPhotoUrl(null)}
                  style={{
                    position: 'absolute',
                    top: -12,
                    right: -12,
                    background: '#ffffff',
                    color: '#000',
                    border: 'none',
                    borderRadius: '50%',
                    width: 28,
                    height: 28,
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* Modal 2-Column Responsive Body */}
          <div className="lead-modal-body" style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
            
            {/* LEFT COLUMN: Parameters & Requirements */}
            <div className="lead-modal-left" style={{ 
              width: '45%', 
              maxWidth: '440px', 
              minWidth: '320px', 
              borderRight: '1px solid var(--border-light)', 
              overflowY: 'auto', 
              padding: '1.25rem', 
              display: 'flex', 
              flexDirection: 'column', 
              gap: '0.75rem', 
              backgroundColor: 'var(--bg-primary)',
              fontSize: '0.85rem'
            }}>
          
          {historyHeader ? (
            <section className="lead-history-summary" aria-label="Business and contact details">
              <h2 title={heading}>{heading}</h2>
              <HistoryContacts key={headerLead.id} lead={headerLead} />
            </section>
          ) : (
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '1rem' }}>
            {isEditing ? (
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button onClick={() => { setIsEditing(false); if(mode==='edit') onClose(); }} style={{ padding: '0.25rem 0.75rem', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', borderRadius: '4px', cursor: 'pointer' }}>Cancel</button>
                <button onClick={handleSaveEdit} style={{ padding: '0.25rem 0.75rem', border: 'none', background: 'var(--accent-color)', color: 'white', borderRadius: '4px', cursor: 'pointer' }}>Save Changes</button>
              </div>
            ) : (
              <button onClick={() => setIsEditing(true)} style={{ padding: '0.25rem 0.75rem', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', borderRadius: '4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                ✏️ Edit Details
              </button>
            )}
          </div>
          )}

          {/* Structured Lead & Client Parameters (2-column grid with 3 rows) */}
          {isWorkLocked && (
            <div style={{
              padding: '0.45rem 0.65rem',
              borderRadius: '6px',
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
              color: '#92400e',
              fontSize: '0.73rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem'
            }}>
              🔒 Read-Only Mode — Status / Details अपडेट करने के लिए ऊपर &quot;Check-In to Work&quot; दबाएँ
            </div>
          )}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem', marginBottom: '0.65rem' }}>
            
            {/* 1. Lead Status (CRM Stage with Stage & Sub-number) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <span style={{ color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 600 }}>
                📊 Lead Status:
                {isLeadFrozen && (
                  <span style={{ color: '#059669', fontSize: '0.68rem', fontWeight: 800 }}>
                    🔒 Stage Frozen (S08)
                  </span>
                )}
                {isLeadPendingTransfer && (
                  <span style={{ color: '#d97706', fontSize: '0.68rem', fontWeight: 800 }}>
                    ⏳ S08 Pending Confirmation
                  </span>
                )}
                {isUpdatingStatus && <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} />}
                {statusUpdateSuccess && <Check size={12} color="#10b981" title="Status updated!" />}
              </span>
              <select
                value={currentStatus}
                disabled={isWorkLocked || isLeadFrozen || isUpdatingStatus}
                onChange={(e) => handleStatusUpdate(e.target.value)}
                style={{
                  width: '100%',
                  padding: '0.35rem 0.5rem',
                  borderRadius: '6px',
                  border: isLeadFrozen 
                    ? '1.5px solid rgba(16, 185, 129, 0.4)' 
                    : isLeadPendingTransfer 
                      ? '1.5px solid rgba(245, 158, 11, 0.4)' 
                      : '1px solid var(--border-light, #e2e8f0)',
                  backgroundColor: isLeadFrozen 
                    ? 'rgba(16, 185, 129, 0.08)' 
                    : isLeadPendingTransfer 
                      ? 'rgba(245, 158, 11, 0.08)' 
                      : isWorkLocked
                        ? 'var(--bg-primary, #f1f5f9)'
                        : 'var(--bg-surface, #ffffff)',
                  color: isLeadFrozen 
                    ? '#059669' 
                    : isLeadPendingTransfer 
                      ? '#d97706' 
                      : 'var(--text-primary, #0f172a)',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  opacity: isWorkLocked ? 0.65 : 1,
                  cursor: (isWorkLocked || isLeadFrozen) ? 'not-allowed' : (isUpdatingStatus ? 'wait' : 'pointer'),
                  outline: 'none',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis'
                }}
                title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : isLeadFrozen ? "Sales stage is locked because this lead is transferred to Party Master. Profile details remain editable." : isLeadPendingTransfer ? "Lead Won. Waiting for Party Master confirmation below." : currentStatus}
              >
                {mode === 'history'
                  ? <HistoryStageOptions groups={historyGroups} selected={currentStatus} />
                  : renderLeadStageOptgroups(stages, currentStatus, 'top')}
              </select>
            </div>

            {/* 2. Client Status */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <span style={{ color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 600 }}>
                🏷️ Client Status:
                {savingField === 'client_status' && <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} />}
                {savedFieldSuccess === 'client_status' && <Check size={12} color="#10b981" title="Saved!" />}
              </span>
              <select
                value={currentClientStatus}
                disabled={isWorkLocked || savingField === 'client_status'}
                onChange={(e) => handleAttributeUpdate('client_status', e.target.value, 'Client Status')}
                style={{
                  width: '100%',
                  padding: '0.35rem 0.5rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  backgroundColor: isWorkLocked ? 'var(--bg-primary, #f1f5f9)' : 'var(--bg-surface, #ffffff)',
                  color: 'var(--text-primary, #0f172a)',
                  fontSize: '0.76rem',
                  fontWeight: 500,
                  opacity: isWorkLocked ? 0.65 : 1,
                  cursor: isWorkLocked ? 'not-allowed' : (savingField === 'client_status' ? 'wait' : 'pointer'),
                  outline: 'none',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis'
                }}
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <span style={{ color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 600 }}>
                ⚡ Lead Priority:
                {savingField === 'priority' && <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} />}
                {savedFieldSuccess === 'priority' && <Check size={12} color="#10b981" title="Saved!" />}
              </span>
              <select
                value={currentPriority}
                disabled={isWorkLocked || savingField === 'priority'}
                onChange={(e) => handleAttributeUpdate('priority', e.target.value, 'Lead Priority')}
                style={{
                  width: '100%',
                  padding: '0.35rem 0.5rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  backgroundColor: isWorkLocked ? 'var(--bg-primary, #f1f5f9)' : 'var(--bg-surface, #ffffff)',
                  color: 'var(--text-primary, #0f172a)',
                  fontSize: '0.76rem',
                  fontWeight: 500,
                  opacity: isWorkLocked ? 0.65 : 1,
                  cursor: isWorkLocked ? 'not-allowed' : (savingField === 'priority' ? 'wait' : 'pointer'),
                  outline: 'none',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis'
                }}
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <span style={{ color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 600 }}>
                🏢 Business Type:
                {savingField === 'business_type' && <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} />}
                {savedFieldSuccess === 'business_type' && <Check size={12} color="#10b981" title="Saved!" />}
              </span>
              <select
                value={currentBusinessType}
                disabled={isWorkLocked || savingField === 'business_type'}
                onChange={(e) => handleAttributeUpdate('business_type', e.target.value, 'Business Type')}
                style={{
                  width: '100%',
                  padding: '0.35rem 0.5rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  backgroundColor: isWorkLocked ? 'var(--bg-primary, #f1f5f9)' : 'var(--bg-surface, #ffffff)',
                  color: 'var(--text-primary, #0f172a)',
                  fontSize: '0.76rem',
                  fontWeight: 500,
                  opacity: isWorkLocked ? 0.65 : 1,
                  cursor: isWorkLocked ? 'not-allowed' : (savingField === 'business_type' ? 'wait' : 'pointer'),
                  outline: 'none',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis'
                }}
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <span style={{ color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 600 }}>
                💰 Investment Size:
                {savingField === 'investment' && <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} />}
                {savedFieldSuccess === 'investment' && <Check size={12} color="#10b981" title="Saved!" />}
              </span>
              <select
                value={currentInvestment}
                disabled={isWorkLocked || savingField === 'investment'}
                onChange={(e) => handleAttributeUpdate('investment', e.target.value, 'Investment Size')}
                style={{
                  width: '100%',
                  padding: '0.35rem 0.5rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  backgroundColor: isWorkLocked ? 'var(--bg-primary, #f1f5f9)' : 'var(--bg-surface, #ffffff)',
                  color: 'var(--text-primary, #0f172a)',
                  fontSize: '0.76rem',
                  fontWeight: 500,
                  opacity: isWorkLocked ? 0.65 : 1,
                  cursor: isWorkLocked ? 'not-allowed' : (savingField === 'investment' ? 'wait' : 'pointer'),
                  outline: 'none',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis'
                }}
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
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
              <span style={{ color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 600 }}>
                ⏳ Buying Timeline:
                {savingField === 'buying_timeline' && <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} />}
                {savedFieldSuccess === 'buying_timeline' && <Check size={12} color="#10b981" title="Saved!" />}
              </span>
              <select
                value={currentBuyingTimeline}
                disabled={isWorkLocked || savingField === 'buying_timeline'}
                onChange={(e) => handleAttributeUpdate('buying_timeline', e.target.value, 'Buying Timeline')}
                style={{
                  width: '100%',
                  padding: '0.35rem 0.5rem',
                  borderRadius: '6px',
                  border: '1px solid var(--border-light, #e2e8f0)',
                  backgroundColor: isWorkLocked ? 'var(--bg-primary, #f1f5f9)' : 'var(--bg-surface, #ffffff)',
                  color: 'var(--text-primary, #0f172a)',
                  fontSize: '0.76rem',
                  fontWeight: 500,
                  opacity: isWorkLocked ? 0.65 : 1,
                  cursor: isWorkLocked ? 'not-allowed' : (savingField === 'buying_timeline' ? 'wait' : 'pointer'),
                  outline: 'none',
                  whiteSpace: 'nowrap',
                  textOverflow: 'ellipsis'
                }}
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
          </div>

          {/* Stage 08 Frozen Banner or Stage 07/08 Transfer to Party Master Action */}
          {isLeadFrozen ? (
            <div style={{
              background: 'linear-gradient(135deg, rgba(16,185,129,0.14), rgba(5,150,105,0.06))',
              border: '1.5px solid rgba(16,185,129,0.4)',
              borderRadius: '8px',
              padding: '0.65rem 0.85rem',
              marginBottom: '0.75rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              flexWrap: 'wrap'
            }}>
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#059669', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Building2 size={15} color="#059669" /> 🔒 Stage 08: Transferred to Party Master (Locked)
                  {transferredPartyCode && (
                    <span style={{ fontSize: '0.72rem', backgroundColor: '#059669', color: '#fff', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>
                      {transferredPartyCode}
                    </span>
                  )}
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Sales stage is locked. You can freely edit and update client profile details, contacts, address, and GST.
                </div>
              </div>
              <span style={{
                padding: '0.35rem 0.65rem',
                backgroundColor: 'rgba(16,185,129,0.15)',
                color: '#059669',
                border: '1px solid rgba(16,185,129,0.3)',
                borderRadius: '6px',
                fontSize: '0.74rem',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '0.3rem'
              }}>
                ✅ S00 SYNCED
              </span>
            </div>
          ) : isLeadPendingTransfer ? (
            <div style={{
              background: 'linear-gradient(135deg, rgba(245,158,11,0.12), rgba(217,119,6,0.08))',
              border: '1.5px solid rgba(245,158,11,0.4)',
              borderRadius: '8px',
              padding: '0.65rem 0.85rem',
              marginBottom: '0.75rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              flexWrap: 'wrap'
            }}>
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#d97706', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Building2 size={15} color="#d97706" /> ⏳ Stage 08: Pending Confirmation
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Review profile details. Click confirm below to create draft in Party Master S00 and freeze lead.
                </div>
              </div>
              <button
                type="button"
                disabled={isTransferringParty}
                onClick={handleTransferToPartyMaster}
                style={{
                  padding: '0.45rem 0.9rem',
                  background: 'linear-gradient(135deg, #10b981, #059669)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  cursor: isTransferringParty ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  boxShadow: '0 2px 8px rgba(16,185,129,0.3)'
                }}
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
            <div style={{
              background: 'linear-gradient(135deg, rgba(37,99,235,0.12), rgba(16,185,129,0.12))',
              border: '1.5px solid rgba(59,130,246,0.35)',
              borderRadius: '8px',
              padding: '0.65rem 0.85rem',
              marginBottom: '0.75rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.5rem',
              flexWrap: 'wrap'
            }}>
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#38bdf8', display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <Building2 size={15} color="#38bdf8" /> Stage 08 Onboarding: Transfer to Party Master
                </div>
                <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                  Transfer this won deal into S00 Party Master Queue. Lead will be frozen and advanced to S08.
                </div>
              </div>
              <button
                type="button"
                disabled={isTransferringParty}
                onClick={handleTransferToPartyMaster}
                style={{
                  padding: '0.45rem 0.9rem',
                  background: 'linear-gradient(135deg, #2563eb, #1d4ed8)',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '6px',
                  fontWeight: 700,
                  fontSize: '0.78rem',
                  cursor: isTransferringParty ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  boxShadow: '0 2px 8px rgba(37,99,235,0.3)'
                }}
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
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', marginBottom: '0.75rem', padding: '0.45rem 0.6rem', backgroundColor: 'var(--bg-surface, #ffffff)', borderRadius: '6px', border: '1px solid var(--border-light, #e2e8f0)' }}>
            <span style={{ color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', fontWeight: 600 }}>
              🗓️ Next Follow-up Date:
            </span>
            <input 
              type="datetime-local" 
              value={followUpDate} 
              disabled={isWorkLocked}
              onChange={handleFollowUpChange}
              style={{
                width: '100%',
                padding: '0.28rem 0.4rem',
                borderRadius: '6px',
                border: '1px solid var(--border-light, #e2e8f0)',
                backgroundColor: 'var(--bg-primary, #f8fafc)',
                color: 'var(--text-primary, #0f172a)',
                fontSize: '0.75rem',
                opacity: isWorkLocked ? 0.65 : 1,
                outline: 'none',
                cursor: isWorkLocked ? 'not-allowed' : 'pointer'
              }}
              title={isWorkLocked ? 'Read-Only — Check-In to Work दबाकर अनलॉक करें' : 'Next Follow-up Date'}
            />
          </div>

          {/* 7. Detailed Requirement with Voice Dictation & Quick Save */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginBottom: '0.75rem', padding: '0.6rem 0.75rem', backgroundColor: 'var(--bg-surface, #ffffff)', borderRadius: '8px', border: '1px solid var(--border-light, #e2e8f0)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ color: 'var(--text-secondary, #64748b)', fontSize: '0.76rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                📝 Detailed Requirement:
                {savingField === 'requirement' && <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} />}
                {savedFieldSuccess === 'requirement' && <Check size={12} color="#10b981" title="Saved!" />}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                {/* Voice Language Toggle (EN / HI) */}
                <button
                  type="button"
                  disabled={isWorkLocked}
                  onClick={toggleSpeechLanguage}
                  title={`Click to switch speech language (Current: ${speechLang.startsWith('en') ? 'English' : 'Hindi'})`}
                  style={{
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    padding: '2px 5px',
                    borderRadius: '4px',
                    border: '1px solid var(--border-light, #e2e8f0)',
                    backgroundColor: speechLang === 'hi-IN' ? '#fef3c7' : 'var(--bg-primary, #f8fafc)',
                    color: speechLang === 'hi-IN' ? '#b45309' : 'var(--accent-color, #2563eb)',
                    opacity: isWorkLocked ? 0.55 : 1,
                    cursor: isWorkLocked ? 'not-allowed' : 'pointer',
                    userSelect: 'none'
                  }}
                >
                  {speechLang.startsWith('en') ? 'EN' : 'HI'}
                </button>

                <button
                  type="button"
                  disabled={isWorkLocked}
                  onClick={() => toggleSpeechRecognition('requirement')}
                  title={isListening && listeningTarget === 'requirement' ? "Stop voice dictation" : "Dictate requirement with voice"}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '3px',
                    padding: '2px 6px',
                    borderRadius: '4px',
                    fontSize: '0.7rem',
                    border: isListening && listeningTarget === 'requirement' ? '1px solid #ef4444' : '1px solid var(--border-light, #e2e8f0)',
                    backgroundColor: isListening && listeningTarget === 'requirement' ? '#fef2f2' : 'var(--bg-primary, #f8fafc)',
                    color: isListening && listeningTarget === 'requirement' ? '#dc2626' : 'var(--text-secondary, #64748b)',
                    opacity: isWorkLocked ? 0.55 : 1,
                    cursor: isWorkLocked ? 'not-allowed' : 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  {isListening && listeningTarget === 'requirement' ? (
                    <>
                      <MicOff size={11} color="#dc2626" />
                      <span style={{ fontWeight: 600 }}>Stop</span>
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
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      fontSize: '0.7rem',
                      fontWeight: 600,
                      border: 'none',
                      backgroundColor: 'var(--accent-color, #2563eb)',
                      color: '#ffffff',
                      opacity: isWorkLocked ? 0.55 : 1,
                      cursor: isWorkLocked ? 'not-allowed' : (savingField === 'requirement' ? 'wait' : 'pointer')
                    }}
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
              style={{
                width: '100%',
                padding: '0.4rem 0.5rem',
                borderRadius: '5px',
                border: '1px solid var(--border-light, #e2e8f0)',
                backgroundColor: 'var(--bg-primary, #f8fafc)',
                color: 'var(--text-primary, #0f172a)',
                fontSize: '0.76rem',
                lineHeight: 1.4,
                opacity: isWorkLocked ? 0.65 : 1,
                cursor: isWorkLocked ? 'not-allowed' : 'text',
                resize: 'vertical',
                outline: 'none',
                fontFamily: 'inherit'
              }}
            />
            {isListening && listeningTarget === 'requirement' && interimTranscript && (
              <div style={{ fontSize: '0.72rem', color: '#dc2626', fontStyle: 'italic' }}>
                🎙️ Dictating: {interimTranscript}...
              </div>
            )}
          </div>

          {/* Secondary Metadata Row (Deal Value, Source, Company) or Edit Inputs */}
          {isEditing ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '0.5rem', paddingTop: '0.5rem', borderTop: '1px dashed var(--border-light, #e2e8f0)' }}>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', marginBottom: '0.2rem' }}>Value (₹):</span>
                <input type="number" name="deal_value" value={editForm.deal_value} onChange={handleEditChange} style={{ padding: '0.25rem', fontSize: '0.76rem', borderRadius: '4px', border: '1px solid var(--border-light)' }} />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', marginBottom: '0.2rem' }}>Source:</span>
                <select name="source" value={editForm.source} onChange={handleEditChange} style={{ padding: '0.25rem', fontSize: '0.76rem', borderRadius: '4px', border: '1px solid var(--border-light)' }}>
                  <option value="Website">Website</option>
                  <option value="Google Ads">Google Ads</option>
                  <option value="Facebook">Facebook</option>
                  <option value="Referral">Referral</option>
                  <option value="Cold Call">Cold Call</option>
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span style={{ color: 'var(--text-secondary)', fontSize: '0.72rem', marginBottom: '0.2rem' }}>Company:</span>
                <select name="our_company" value={editForm.our_company === 'NSTL' ? 'NSTLP' : (editForm.our_company || '')} onChange={handleEditChange} style={{ padding: '0.25rem', fontSize: '0.76rem', borderRadius: '4px', border: '1px solid var(--border-light)' }}>
                  <option value="">None</option>
                  <option value="NSMLR">NSMLR</option>
                  <option value="NSTLP">NSTLP</option>
                </select>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'var(--text-secondary)', paddingTop: '0.5rem', borderTop: '1px dashed var(--border-light, #e2e8f0)' }}>
              <div>Value: <b style={{ color: 'var(--text-primary)' }}>₹{currentLead.deal_value || 0}</b></div>
              <div>Source: <b style={{ color: 'var(--text-primary)' }}>{currentLead.source || 'N/A'}</b></div>
            </div>
          )}
        </div>

          {/* RIGHT COLUMN: Interaction History & Notes Composer */}
          <div className="lead-modal-right" style={{ 
            flex: 1, 
            display: 'flex', 
            flexDirection: 'column', 
            overflow: 'hidden', 
            backgroundColor: 'var(--bg-surface)' 
          }}>
            {/* Show Notes Section only if mode is history or not editing */}
            {(!isEditing || mode === 'history') && (
              <>
                {/* Notes & Call History Section */}
                <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <h3 style={{ fontSize: '1rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '0.5rem', margin: 0 }}>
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
                    style={{
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '2px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      color: 'var(--text-secondary)'
                    }}
                  >
                    <RotateCw size={14} style={{ animation: isLoadingCalls ? 'spin 1s linear infinite' : 'none' }} />
                  </button>
                </h3>

                {/* Filter Pills */}
                <div style={{ display: 'flex', gap: '0.25rem', backgroundColor: 'var(--bg-primary, #f1f5f9)', padding: '3px', borderRadius: '6px' }}>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('all')}
                    style={{
                      padding: '3px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: historyFilter === 'all' ? 'var(--accent-color, #0284c7)' : 'transparent',
                      color: historyFilter === 'all' ? '#ffffff' : 'var(--text-secondary)'
                    }}
                  >
                    All ({notes.length + callLogs.length + fieldVisits.length + workSessions.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('calls')}
                    style={{
                      padding: '3px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: historyFilter === 'calls' ? '#059669' : 'transparent',
                      color: historyFilter === 'calls' ? '#ffffff' : 'var(--text-secondary)'
                    }}
                  >
                    📞 Calls ({callLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('notes')}
                    style={{
                      padding: '3px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: historyFilter === 'notes' ? 'var(--accent-color, #0284c7)' : 'transparent',
                      color: historyFilter === 'notes' ? '#ffffff' : 'var(--text-secondary)'
                    }}
                  >
                    📝 Notes ({notes.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('field_visits')}
                    style={{
                      padding: '3px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: historyFilter === 'field_visits' ? '#2563eb' : 'transparent',
                      color: historyFilter === 'field_visits' ? '#ffffff' : 'var(--text-secondary)'
                    }}
                  >
                    🚗 Field Visits ({fieldVisits.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setHistoryFilter('work_time')}
                    style={{
                      padding: '3px 8px',
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      borderRadius: '4px',
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: historyFilter === 'work_time' ? '#0f766e' : 'transparent',
                      color: historyFilter === 'work_time' ? '#ffffff' : 'var(--text-secondary)'
                    }}
                  >
                    ⏱️ Work Time ({workSessions.length})
                  </button>
                </div>
              </div>
              
              {historyFilter === 'work_time' ? (
                <LeadWorkSessionsHistoryList sessions={workSessions} totals={workSessionTotals} />
              ) : unifiedHistory.length === 0 ? (
                <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                  No interaction or call history yet.
                </p>
              ) : (
                unifiedHistory.map(item => {
                  if (item.type === 'call') {
                    const badge = getCallStatusBadge(item.status, item.hangupCause, item.talkDuration);
                    return (
                      <div
                        key={item.id}
                        style={{
                          padding: '0.85rem 1rem',
                          backgroundColor: 'var(--th-bg, #f8fafc)',
                          borderRadius: '8px',
                          border: '1px solid var(--border-light, #e2e8f0)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.45rem'
                        }}
                      >
                        {/* Call Header */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <div style={{
                              width: '24px',
                              height: '24px',
                              borderRadius: '50%',
                              backgroundColor: item.talkDuration > 0 ? '#dcfce7' : '#fee2e2',
                              color: item.talkDuration > 0 ? '#16a34a' : '#dc2626',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center'
                            }}>
                              <Phone size={12} strokeWidth={2.5} />
                            </div>
                            <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                              {item.isAiCall ? '🤖 AI Voice Call' : item.callDirection === 'inbound' ? '📲 Inbound Call' : 'Outbound Call'} ({item.customerNumber})
                            </span>
                          </div>
                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: '9999px',
                            backgroundColor: badge.bg,
                            color: badge.color,
                            border: `1px solid ${badge.border}`
                          }}>
                            {badge.label}
                          </span>
                        </div>

                        {/* Call Metrics */}
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          <span>⏱️ <b>Talk Duration:</b> {formatDuration(item.talkDuration)}</span>
                          {item.ringingDuration > 0 && <span>🔔 Ringing: {item.ringingDuration}s</span>}
                          {item.agentName && <span>👤 Agent: {item.agentName}</span>}
                        </div>

                        {/* Call Recording Play/Pause Audio Player */}
                        {item.recordingUrl ? (
                          <CallAudioPlayer audioUrl={item.recordingUrl} />
                        ) : item.talkDuration > 0 ? (
                          <div style={{
                            fontSize: '0.75rem',
                            color: '#b45309',
                            backgroundColor: '#fef3c7',
                            padding: '4px 8px',
                            borderRadius: '4px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            marginTop: '2px'
                          }}>
                            <span>⏳ Recording process ho rahi hai...</span>
                          </div>
                        ) : null}

                        {/* IST Timestamp */}
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'flex-end', marginTop: '0.2rem' }}>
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
                        style={{
                          fontSize: '0.74rem',
                          fontWeight: 800,
                          fontFamily: 'monospace',
                          padding: '2px 7px',
                          borderRadius: '5px',
                          backgroundColor: isSelfCheckInCode ? '#ecfdf5' : '#ffffff',
                          color: isSelfCheckInCode ? '#047857' : '#1d4ed8',
                          border: `1px solid ${isSelfCheckInCode ? '#a7f3d0' : '#bfdbfe'}`
                        }}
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
                        SCHEDULED: { bg: '#2563eb', cardBg: '#eff6ff', border: '#bfdbfe', label: isSelfCheckInCode ? '🏃 SELF CHECK-IN' : '📅 TASK ASSIGNED' },
                        PENDING: { bg: '#2563eb', cardBg: '#eff6ff', border: '#bfdbfe', label: isSelfCheckInCode ? '🏃 SELF CHECK-IN' : '📅 TASK PENDING' },
                        IN_PROGRESS: { bg: isSelfCheckInCode ? '#047857' : '#d97706', cardBg: isSelfCheckInCode ? '#ecfdf5' : '#fffbeb', border: isSelfCheckInCode ? '#a7f3d0' : '#fde68a', label: isSelfCheckInCode ? '🏃 SELF VISIT IN PROGRESS' : '🚗 VISIT IN PROGRESS' },
                        COMPLETED: { bg: '#16a34a', cardBg: '#f0fdf4', border: '#bbf7d0', label: isSelfCheckInCode ? '✅ SELF VISIT COMPLETED' : '✅ TASK COMPLETED' },
                        CANCELLED: { bg: '#dc2626', cardBg: '#fef2f2', border: '#fecaca', label: '❌ TASK CANCELLED' }
                      };
                      const styleCfg = statusColorMap[statusUpper] || statusColorMap.SCHEDULED;
                      const pMeta = getTaskPriorityMeta(v.priority);
                      const isAdminRole = ['admin', 'superadmin', 'super_admin', 'masteradmin', 'master_admin', 'tenant_admin'].includes(String(userRole || '').toLowerCase());
                      const canEditTask = statusUpper !== 'COMPLETED' && ((userId && String(v.assigned_by_user_id || '') === String(userId)) || isAdminRole);

                      return (
                        <div
                          key={item.id}
                          style={{
                            padding: '0.85rem 1rem',
                            backgroundColor: styleCfg.cardBg,
                            borderRadius: '8px',
                            border: `1px solid ${styleCfg.border}`,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.45rem'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                              <span style={{
                                fontSize: '0.72rem',
                                fontWeight: 700,
                                padding: '2px 8px',
                                borderRadius: '9999px',
                                backgroundColor: styleCfg.bg,
                                color: '#ffffff'
                              }}>
                                {styleCfg.label}
                              </span>
                              {taskCodeBadge}
                              <span style={{
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: '9999px',
                                backgroundColor: pMeta.bg,
                                color: pMeta.color,
                                border: `1px solid ${pMeta.border}`
                              }}>
                                {pMeta.emoji} {pMeta.label.toUpperCase()}
                              </span>
                              <span style={{ fontWeight: 600, fontSize: '0.88rem', color: '#0f172a' }}>
                                {v.task_type || 'Field Visit'}
                              </span>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#475569' }}>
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
                                  style={{
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    padding: '2px 7px',
                                    borderRadius: 5,
                                    border: '1px solid #93c5fd',
                                    background: '#ffffff',
                                    color: '#1d4ed8',
                                    cursor: 'pointer'
                                  }}
                                  title="Edit, Reassign or Reschedule this task"
                                >
                                  ✏️ Edit
                                </button>
                              )}
                            </div>
                          </div>

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.85rem', fontSize: '0.78rem', color: '#334155' }}>
                            <span>👤 Assigned To: <b>{execName}</b></span>
                            {v.assigned_by_name && <span>🧑‍💼 Assigned By: <b>{v.assigned_by_name}</b></span>}
                          </div>

                          {(v.form_details?.task_stage || v.form_details?.lead_status || v.form_details?.lead_status_at_assign) && (
                            <div style={{
                              fontSize: '0.76rem',
                              color: '#0369a1',
                              backgroundColor: '#f0f9ff',
                              border: '1px solid #bae6fd',
                              borderRadius: '6px',
                              padding: '4px 8px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              alignSelf: 'flex-start',
                              fontWeight: 600
                            }}>
                              <span>🏷️ {v.form_details?.task_stage_label || (v.form_details?.lead_status ? 'Lead Status' : 'Stage')}:</span>
                              <span>{v.form_details?.task_stage || v.form_details?.lead_status || v.form_details?.lead_status_at_assign}</span>
                            </div>
                          )}

                          {(v.form_details?.description || v.form_details?.issue_description) && (
                            <div style={{
                              fontSize: '0.8rem',
                              color: '#1e293b',
                              backgroundColor: 'rgba(255, 255, 255, 0.85)',
                              border: `1px solid ${styleCfg.border}`,
                              borderRadius: '6px',
                              padding: '6px 9px',
                              whiteSpace: 'pre-wrap',
                              lineHeight: 1.45
                            }}>
                              <b>📋 Task Instructions:</b> {v.form_details?.description || v.form_details?.issue_description}
                            </div>
                          )}

                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.2rem' }}>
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
                        style={{
                          padding: '0.85rem 1rem',
                          backgroundColor: isFlagged ? '#fef2f2' : '#f0fdf4',
                          borderRadius: '8px',
                          border: `1px solid ${isFlagged ? '#fecaca' : '#bbf7d0'}`,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.45rem'
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <span style={{
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: '9999px',
                              backgroundColor: isFlagged ? '#dc2626' : '#16a34a',
                              color: '#ffffff'
                            }}>
                              {isFlagged ? '🚨 GEOFENCE FLAGGED' : '🟢 FIELD VISIT'}
                            </span>
                            {taskCodeBadge}
                            <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                              Mode: {v.connectivity_mode?.replace('_', ' ')}
                            </span>
                          </div>
                          <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                            ⏱️ Duration: {v.duration_minutes || 0} mins
                          </span>
                        </div>

                        {isFlagged && (
                          <div style={{ fontSize: '0.75rem', color: '#b91c1c', fontWeight: 600, background: '#fee2e2', padding: '4px 8px', borderRadius: '4px' }}>
                            {v.geofence_flag_reason || `Checked in ${v.distance_from_party_meters}m away (>200m limit)`}
                          </div>
                        )}

                        {v.discussion_notes && (
                          <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                            📝 <b>Notes:</b> {v.discussion_notes}
                          </div>
                        )}

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          {v.outcome_status && <span>Status: <b>{v.outcome_status}</b></span>}
                          {v.order_value > 0 && <span>Order: <b>₹{v.order_value}</b></span>}
                          {v.payment_collected > 0 && <span>Payment: <b>₹{v.payment_collected}</b> ({v.payment_mode})</span>}
                        </div>

                        {/* Photos & Signature Preview */}
                        {v.photo_watermark_urls && v.photo_watermark_urls.length > 0 && (
                          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '4px' }}>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>📷 Photos:</span>
                            {v.photo_watermark_urls.map((url, i) => (
                              <img
                                key={i}
                                src={url}
                                alt="Watermarked visit"
                                onClick={() => setPreviewPhotoUrl(url)}
                                style={{ width: '40px', height: '40px', borderRadius: '4px', objectFit: 'cover', cursor: 'pointer', border: '1px solid #cbd5e1' }}
                                title="Click to view full photo"
                              />
                            ))}
                          </div>
                        )}

                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between', marginTop: '0.2rem' }}>
                          <span>📍 GPS: {v.check_in_lat ? `${Number(v.check_in_lat).toFixed(4)}°N, ${Number(v.check_in_lng).toFixed(4)}°E` : 'N/A'}</span>
                          <span>📅 {formatIST(item.createdAt)}</span>
                        </div>
                      </div>
                    );
                  }

                  // Note item
                  return (
                    <div key={item.id} style={{ padding: '1rem', backgroundColor: 'var(--th-bg)', borderRadius: '8px', fontSize: '0.9rem', border: '1px solid var(--border-light, #e2e8f0)' }}>
                      <p style={{ marginBottom: '0.5rem', whiteSpace: 'pre-wrap' }}>{item.text}</p>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', display: 'flex', justifyContent: 'space-between' }}>
                        <span>👤 {item.createdBy}</span>
                        <span>📅 {formatIST(item.createdAt)}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Add Note & Voice Dictation Area */}
            <div style={{ padding: '1.25rem 1.5rem', borderTop: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary, #f8fafc)' }}>
              {isWorkLocked && (
                <div style={{
                  marginBottom: '0.55rem',
                  padding: '0.4rem 0.65rem',
                  borderRadius: '6px',
                  backgroundColor: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#92400e',
                  fontSize: '0.74rem',
                  fontWeight: 600
                }}>
                  🔒 Remark / Status अपडेट करने के लिए ऊपर &quot;Check-In to Work&quot; दबाएँ
                </div>
              )}
              {/* Optional Quick Status Transition Bar */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: historyHeader ? 'wrap' : undefined, marginBottom: '0.5rem', gap: '0.5rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Add Remark / Note
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Status:</span>
                  <select
                    value={statusForNewNote}
                    disabled={isWorkLocked || isLeadFrozen}
                    onChange={e => setStatusForNewNote(e.target.value)}
                    style={{
                      fontSize: '0.72rem',
                      padding: '2px 6px',
                      borderRadius: '4px',
                      border: isLeadFrozen ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid var(--border-light)',
                      backgroundColor: isLeadFrozen ? 'rgba(16, 185, 129, 0.08)' : isWorkLocked ? 'var(--bg-primary, #f1f5f9)' : 'var(--bg-surface)',
                      color: isLeadFrozen ? '#059669' : 'var(--text-primary)',
                      maxWidth: '170px',
                      opacity: isWorkLocked ? 0.6 : 1,
                      cursor: (isWorkLocked || isLeadFrozen) ? 'not-allowed' : 'pointer'
                    }}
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
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.45rem',
                  fontSize: '0.74rem',
                  color: '#b91c1c',
                  backgroundColor: '#fee2e2',
                  padding: '4px 8px',
                  borderRadius: '6px',
                  marginBottom: '0.5rem',
                  animation: 'fadeIn 0.2s ease-out'
                }}>
                  <span style={{ display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#ef4444', animation: 'pulse-dot 1s infinite' }} />
                  <span style={{ fontWeight: 600 }}>Listening in {speechLang === 'hi-IN' ? 'Hindi ➔ Hinglish' : 'English'}...</span>
                  {interimTranscript && <span style={{ color: '#450a0a', fontStyle: 'italic', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>"{interimTranscript}"</span>}
                </div>
              )}

              {speechError && (
                <div style={{
                  fontSize: '0.72rem',
                  color: '#b91c1c',
                  backgroundColor: '#fef2f2',
                  padding: '4px 8px',
                  borderRadius: '4px',
                  marginBottom: '0.5rem'
                }}>
                  ⚠️ {speechError}
                </div>
              )}

              <form onSubmit={handleAddNote} style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <input 
                  type="text" 
                  value={newNote} 
                  disabled={isWorkLocked}
                  onChange={e => setNewNote(e.target.value)} 
                  placeholder={isWorkLocked ? 'Read-Only — ऊपर "Check-In to Work" दबाकर अनलॉक करें' : (isListening && listeningTarget === 'note' ? "Listening... speak now..." : "Type or dictate remark...")} 
                  style={{ 
                    flex: 1, 
                    padding: '0.65rem 0.8rem', 
                    borderRadius: '8px', 
                    border: isListening && listeningTarget === 'note' ? '2px solid #ef4444' : '1px solid var(--border-light)', 
                    backgroundColor: isWorkLocked ? 'var(--bg-primary, #f1f5f9)' : 'var(--bg-surface)',
                    color: 'var(--text-primary)',
                    fontSize: '0.84rem',
                    opacity: isWorkLocked ? 0.65 : 1,
                    cursor: isWorkLocked ? 'not-allowed' : 'text',
                    outline: 'none'
                  }} 
                />

                {/* Voice Language Toggle (EN / HI) */}
                <button
                  type="button"
                  disabled={isWorkLocked}
                  onClick={toggleSpeechLanguage}
                  title={`Click to switch speech language (Current: ${speechLang.startsWith('en') ? 'English' : 'Hindi'})`}
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    padding: '0 0.45rem',
                    borderRadius: '6px',
                    border: '1px solid var(--border-light)',
                    backgroundColor: speechLang === 'hi-IN' ? '#fef3c7' : 'var(--bg-surface)',
                    color: speechLang === 'hi-IN' ? '#b45309' : 'var(--accent-color)',
                    opacity: isWorkLocked ? 0.55 : 1,
                    cursor: isWorkLocked ? 'not-allowed' : 'pointer',
                    height: '38px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    userSelect: 'none'
                  }}
                >
                  {speechLang.startsWith('en') ? 'EN' : 'HI'}
                </button>

                {/* Microphone Toggle Button */}
                <button
                  type="button"
                  disabled={isWorkLocked}
                  onClick={() => toggleSpeechRecognition('note')}
                  title={isListening && listeningTarget === 'note' ? "Stop Voice Dictation" : "Dictate note with Voice"}
                  style={{
                    width: '38px',
                    height: '38px',
                    borderRadius: '8px',
                    border: isListening && listeningTarget === 'note' ? 'none' : '1px solid var(--border-light)',
                    backgroundColor: isListening && listeningTarget === 'note' ? '#ef4444' : 'var(--bg-surface)',
                    color: isListening && listeningTarget === 'note' ? '#ffffff' : 'var(--accent-color)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: isWorkLocked ? 0.55 : 1,
                    cursor: isWorkLocked ? 'not-allowed' : 'pointer',
                    flexShrink: 0,
                    boxShadow: isListening && listeningTarget === 'note' ? '0 0 10px rgba(239, 68, 68, 0.5)' : 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  {isListening && listeningTarget === 'note' ? <MicOff size={18} /> : <Mic size={18} />}
                </button>

                {/* Send Note Button */}
                <button 
                  type="submit" 
                  disabled={isWorkLocked || (!newNote.trim() && !statusForNewNote)}
                  title="Send Note"
                  style={{ 
                    width: '38px',
                    height: '38px',
                    background: (isWorkLocked || (!newNote.trim() && !statusForNewNote)) ? 'var(--border-light)' : 'var(--accent-color)', 
                    color: 'white', 
                    border: 'none', 
                    borderRadius: '8px', 
                    cursor: (isWorkLocked || (!newNote.trim() && !statusForNewNote)) ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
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
      .lead-history-nav { grid-area: nav; justify-self: end; }
      .lead-history-nav > span {
        font-variant-numeric: tabular-nums;
        text-align: center;
      }
      .lead-history-actions { grid-area: actions; justify-self: end; white-space: nowrap; }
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
