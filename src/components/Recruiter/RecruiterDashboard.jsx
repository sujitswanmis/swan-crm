'use client';
import { PagedWorkspaceDataTable } from '@/components/common/WorkspaceDataTable';

import MobileTableView, { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { createClient } from '@/utils/supabase/client';
import { 
  Plus, Briefcase, Users, Search, ChevronRight, UserPlus, Filter, RefreshCw, Calendar, 
  FileText, CheckCircle2, ClipboardList, Star, Award, TrendingUp, Clock, AlertTriangle, 
  RotateCcw, Building2, Target, Check, ChevronDown, CheckCircle, XCircle, X,
  Activity, BarChart3, LayoutDashboard, CheckSquare, Sparkles, UserCheck, ShieldCheck, 
  ThumbsUp, ArrowUpRight, CalendarDays, Layers, SlidersHorizontal, Eye, Loader2, Lock, Copy, Columns3
} from 'lucide-react';
import DateRangePicker, { computeDateRange } from '@/components/common/DateRangePicker';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import UniversalFilterBar, { UFB_SELECT_CLASS } from '@/components/common/UniversalFilterBar';
import ColumnSelectorModal from '@/components/TableControls/ColumnSelectorModal';
import MultiColumnFilterModal from '@/components/TableControls/MultiColumnFilterModal';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';
import CandidateProfilePanel from './CandidateProfilePanel';
import CandidateStageHistoryModal from './CandidateStageHistoryModal';
import PositionDetailsPanel from './PositionDetailsPanel';
import { getRecruitersList, getTeamMembers } from '@/app/actions/team';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { crmPrompt } from '@/components/common/GlobalAlertDialog';
import SearchableEmployeeSelect from '@/components/common/SearchableEmployeeSelect';
import SearchableSelect from '@/components/common/SearchableSelect';
import { formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';
import { showSyncToast } from '@/utils/offlineSync';
import { subscribeModuleDeepLink } from '@/utils/notificationDeepLink';
import { submitRecruiterChange, useRecruiterLists, RECRUITER_SYNC_EVENT } from '@/utils/recruiterLocalDb';
import { getLatestCandidateRemarks } from '@/app/actions/recruitment';
import { getRecruiterPipelineConfig } from '@/app/actions/recruiterConfig';
import { useTableColumnResize, ColumnResizer } from '@/utils/tableColumnResize';
import { ALL_INDIAN_DISTRICTS } from '@/constants/indianLocations';

const LOCAL_HUBS = [
  'Ludhiana', 'Raian (Ludhiana)', 'Paharuwal', 'Sahnewal', 'Khanna', 'Doraha', 'Mandi Gobindgarh',
  'Chandigarh', 'Mohali (SAS Nagar)', 'Panchkula', 'Ambala', 'Jalandhar', 'Amritsar', 'Patiala', 'Bathinda',
  'Hoshiarpur', 'Kapurthala', 'Phagwara', 'Nawanshahr', 'Ropar (Rupnagar)', 'Fatehgarh Sahib', 'Malerkotla', 'Sangrur',
  'Delhi NCR', 'Gurugram (Gurgaon)', 'Noida', 'Greater Noida', 'Faridabad', 'Ghaziabad', 'Sonipat', 'Panipat', 'Karnal', 'Kurukshetra',
  'Jaipur', 'Ahmedabad', 'Vadodara', 'Surat', 'Rajkot', 'Pune', 'Mumbai', 'Navi Mumbai', 'Thane', 'Nashik', 'Aurangabad',
  'Bengaluru (Bangalore)', 'Chennai', 'Coimbatore', 'Hyderabad', 'Secunderabad', 'Visakhapatnam', 'Vijayawada',
  'Kolkata', 'Howrah', 'Bhubaneswar', 'Cuttack', 'Ranchi', 'Jamshedpur', 'Patna', 'Gaya',
  'Lucknow', 'Kanpur', 'Agra', 'Varanasi', 'Prayagraj (Allahabad)', 'Meerut', 'Bareilly', 'Aligarh', 'Moradabad',
  'Dehradun', 'Haridwar', 'Roorkee', 'Rishikesh', 'Baddi (Solan)', 'Shimla', 'Solan', 'Dharamshala', 'Kullu',
  'Indore', 'Bhopal', 'Gwalior', 'Jabalpur', 'Raipur', 'Bilaspur', 'Nagpur'
];

const MASTER_CITIES = Array.from(new Set([...LOCAL_HUBS, ...(ALL_INDIAN_DISTRICTS || [])]));

const EXPERIENCE_LEVEL_OPTIONS = [
  'Fresher / 0 Years',
  '0 - 1 Year',
  '1 - 2 Years',
  '2 - 3 Years',
  '3 - 5 Years',
  '5 - 7 Years',
  '7 - 10 Years',
  '10+ Years'
];

const NOTICE_PERIOD_OPTIONS = [
  'Immediate Joiner (0 Days)',
  '7 Days',
  '15 Days',
  '30 Days (1 Month)',
  '45 Days',
  '60 Days (2 Months)',
  '90 Days (3 Months)'
];

export const formatPositionCode = (pos) => {
  if (!pos) return '';
  if (typeof pos === 'string') {
    return pos.startsWith('POS-') ? pos : `POS-${pos.substring(0, 8).toUpperCase()}`;
  }
  if (pos.position_code) return pos.position_code;
  if (pos.id) return `POS-${String(pos.id).substring(0, 8).toUpperCase()}`;
  return '';
};

export const STANDARD_POSTING_SOURCES = [
  'Naukri.com',
  'LinkedIn',
  'Indeed',
  'apna',
  'Foundit (Monster)',
  'WorkIndia',
  'WhatsApp Groups / Broadcast',
  'Employee Referral',
  'Campus / College Placement',
  'Social Media (Instagram / FB)',
  'Newspaper / Offline Print',
  'Walk-in Drive'
];

const RECRUITER_POSITIONS_DEFAULT_COL_WIDTHS = {
  actions: 140,
  title: 220,
  position_id: 130,
  department: 160,
  branch: 200,
  openings: 100,
  salary: 160,
  status: 130,
  deadline: 130,
  planned_tat: 155,
  actual_logged: 155,
  delay_status: 145,
  interviewer: 160,
  recruiter: 170,
  jd: 240,
  posting_status: 160,
  posting_sources: 220,
  apply_link: 160,
  created_by: 130
};

const RECRUITER_POSITIONS_MIN_COL_WIDTHS = {
  actions: 110,
  title: 120,
  position_id: 90,
  department: 100,
  branch: 110,
  openings: 70,
  salary: 110,
  status: 90,
  deadline: 90,
  planned_tat: 110,
  actual_logged: 110,
  delay_status: 100,
  interviewer: 100,
  recruiter: 110,
  jd: 130,
  posting_status: 120,
  posting_sources: 140,
  apply_link: 100,
  created_by: 90
};

const RECRUITER_CANDIDATES_COLUMN_KEYS = [
  'actions',
  'name',
  'applying_for',
  'salary',
  'stage_status',
  'details',
  'last_remark',
  'planned_tat',
  'actual_logged',
  'delay_status',
  'date'
];

const RECRUITER_CANDIDATES_DEFAULT_COL_WIDTHS = {
  actions: 90,
  name: 178,
  applying_for: 116,
  salary: 96,
  stage_status: 140,
  details: 124,
  last_remark: 132,
  planned_tat: 92,
  actual_logged: 92,
  delay_status: 96,
  date: 88
};

const RECRUITER_CANDIDATES_MIN_COL_WIDTHS = {
  actions: 56,
  name: 115,
  applying_for: 90,
  salary: 78,
  stage_status: 105,
  details: 92,
  last_remark: 100,
  planned_tat: 78,
  actual_logged: 78,
  delay_status: 82,
  date: 76
};

const RECRUITER_CANDIDATES_COLUMNS_META = [
  { key: 'actions', label: 'Actions' },
  { key: 'name', label: 'Candidate Name' },
  { key: 'applying_for', label: 'Applying For' },
  { key: 'salary', label: 'Salary Range' },
  { key: 'stage_status', label: 'Stage Status' },
  { key: 'details', label: 'Stage Details' },
  { key: 'last_remark', label: 'Last Remark' },
  { key: 'planned_tat', label: 'Planned Target' },
  { key: 'actual_logged', label: 'Actual Logged' },
  { key: 'delay_status', label: 'Delay Status' },
  { key: 'date', label: 'Date Applied' }
];

const RECRUITER_CANDIDATES_FILTER_COLUMNS = [
  { key: 'candidate_code', label: 'Candidate ID' },
  { key: 'name', label: 'Candidate Name' },
  { key: 'phone', label: 'Phone' },
  { key: 'email', label: 'Email' },
  { key: 'position', label: 'Job Position' },
  { key: 'department', label: 'Department' },
  { key: 'stage', label: 'Current Stage' },
  { key: 'status', label: 'Candidate Status' },
  { key: 'interviewer', label: 'Interviewer' },
  { key: 'last_remark', label: 'Last Remark' },
  { key: 'delay_status', label: 'Delay Status' },
  { key: 'city', label: 'Current City' },
  { key: 'notice_period', label: 'Notice Period' },
  { key: 'recruiter', label: 'Assigned Recruiter' },
  { key: 'expected_salary', label: 'Expected Salary' },
  { key: 'date_applied', label: 'Date Applied (DD/MM/YYYY)' }
];

const RECRUITER_CAND_COL_PREFS_KEY = 'recruiter_candidates_column_prefs_v1';

export const POSITION_VACANCY_REASONS = [
  'New Position',
  'Replacement',
  'Resigned'
];

export const POSITION_JOB_TYPES = [
  'Full Time (Permanent)',
  'On-Roll',
  'Contract / Vendor (Off-Roll)',
  'Apprentice (NAPS / NATS)',
  'Trainee / Intern'
];

export const POSITION_EXPERIENCES = [
  'Any Experience',
  'Fresher (No Experience)',
  '0 - 1 Year',
  '1 - 2 Years',
  '2 - 3 Years',
  '3 - 5 Years',
  '5 - 7 Years',
  '7 - 10 Years',
  '10 - 15 Years',
  '15+ Years'
];

export const QUALIFICATION_CATEGORIES = [
  {
    category: 'Basic Education & Schooling',
    options: [
      'Uneducated',
      'Class 5',
      'Class 8',
      'Below 10th',
      '10th Pass (Matriculation)',
      '12th Pass - Non-Medical (PCM)',
      '12th Pass - Medical (PCB)',
      '12th Pass - Commerce',
      '12th Pass - Arts / Humanities'
    ]
  },
  {
    category: 'ITI & Vocational Trades',
    options: [
      'ITI - Fitter / Turner / Machinist',
      'ITI - Welder (Gas & Electric)',
      'ITI - Electrician / Wireman',
      'ITI - Motor Mechanic / Automobile / Diesel',
      'ITI - Tool & Die Maker',
      'ITI - Draughtsman (Mechanical / Civil)',
      'ITI - COPA / Computer Operator',
      'ITI - Other Vocational Trade'
    ]
  },
  {
    category: 'Polytechnic & Diploma (3 Years)',
    options: [
      'Diploma in Mechanical Engineering',
      'Diploma in Production / Industrial Engineering',
      'Diploma in Automobile Engineering',
      'Diploma in Electrical Engineering',
      'Diploma in Electronics & Communication',
      'Diploma in Tool & Die Making',
      'Diploma in Civil Engineering',
      'Diploma in Computer Science / IT',
      'Diploma - Other Technical Discipline'
    ]
  },
  {
    category: 'Graduation - Engineering & Technology (B.Tech / B.E.)',
    options: [
      'B.Tech / B.E. - Mechanical Engineering',
      'B.Tech / B.E. - Production / Industrial Engineering',
      'B.Tech / B.E. - Automobile Engineering',
      'B.Tech / B.E. - Electrical / Electronics Engineering',
      'B.Tech / B.E. - Computer Science / IT',
      'B.Tech / B.E. - Civil Engineering',
      'B.Tech / B.E. - Mechatronics / Robotics',
      'B.Tech / B.E. - Chemical / Metallurgy',
      'B.Tech / B.E. - Other Engineering Branch'
    ]
  },
  {
    category: 'Graduation - Commerce, Arts, Science & Management',
    options: [
      'B.Com (Bachelor of Commerce)',
      'B.Com (Honours)',
      'BBA (Bachelor of Business Administration)',
      'BCA (Bachelor of Computer Applications)',
      'B.Sc (Bachelor of Science)',
      'B.Sc - Agriculture / Forestry',
      'B.Sc - Computer Science / IT',
      'BA (Bachelor of Arts)',
      'BA (Honours)',
      'Any Graduate'
    ]
  },
  {
    category: 'Post Graduation (Master’s Degree)',
    options: [
      'MBA - Human Resources (HR)',
      'MBA - Marketing & Sales',
      'MBA - Operations & Supply Chain',
      'MBA - Finance & Accounts',
      'PGDM (Post Graduate Diploma in Management)',
      'MCA (Master of Computer Applications)',
      'M.Tech / M.E. - Mechanical Engineering',
      'M.Tech / M.E. - Other Branch',
      'M.Com (Master of Commerce)',
      'M.Sc (Master of Science)',
      'MA (Master of Arts)',
      'Any Post Graduate'
    ]
  },
  {
    category: 'Professional Certifications & Doctorate',
    options: [
      'CA (Chartered Accountant)',
      'CS (Company Secretary)',
      'ICWA / CMA (Cost Accountant)',
      'Ph.D / Doctorate',
      'Any Qualification (No Minimum Bar)'
    ]
  }
];

export const SKILLS_CATEGORIES = [
  {
    category: '🏭 Production & Machining',
    skills: [
      'CNC Operating', 'CNC Programming', 'VMC Operating', 'VMC Programming',
      'Lathe Machine Operator', 'Conventional Milling', 'Grinding (Surface / Cylindrical)',
      'Drilling & Tapping', 'Power Press Operator', 'Hydraulic Press',
      'Laser Cutting Machine', 'CNC Bending Machine', 'Shearing Machine',
      'Sheet Metal Stamping', 'Press Tool Operations', 'Die Casting (HPDC / LPDC)',
      'Plastic Injection Moulding', 'MIG / MAG Welding', 'TIG Welding',
      'Arc Welding', 'Spot Welding', 'Robotic Welding', 'Powder Coating & Painting',
      'Electroplating & Phosphating', 'Heat Treatment Operations', 'Assembly Line Operations',
      'Overhead Crane Operating', 'Forklift Operating', 'Packing & Dispatch'
    ]
  },
  {
    category: '🔍 Quality Assurance & Testing',
    skills: [
      'Quality Inspection (IQC / IPQC / FQC)', 'Pre-Dispatch Inspection (PDI)',
      'CMM Inspection', 'Optical Profile Projector', 'Vernier Caliper & Micrometer',
      'Height Gauge & Bore Gauge', '7 QC Tools', '5S / Kaizen Implementation',
      'IATF 16949 / ISO 9001', 'ISO 14001 / ISO 45001', 'PPAP (Part Approval)',
      'APQP (Product Quality Planning)', 'FMEA (Failure Mode Effects)', 'MSA (Measurement Analysis)',
      'SPC (Process Control)', 'Calibration & Gauge R&R', 'Raw Material Testing',
      'Tensile & Hardness Testing', 'Root Cause Analysis (RCA)', 'CAPA Implementation',
      '8D Problem Solving', 'Poka-Yoke (Mistake Proofing)', 'TPM (Total Productive Maintenance)'
    ]
  },
  {
    category: '📐 Design, Tooling & CAD/CAM',
    skills: [
      'AutoCAD 2D / 3D', 'SolidWorks', 'Siemens NX (Unigraphics)', 'CATIA',
      'Creo / Pro-Engineer', 'Autodesk Inventor', 'Mastercam', 'Delcam / PowerMill',
      'Press Tool Design', 'Plastic Mould Design', 'Jigs & Fixtures Design',
      'Tool & Die Making', 'GD&T (Geometric Dimensioning)', 'Reverse Engineering',
      'Bill of Materials (BOM)', 'Rapid Prototyping / 3D Printing'
    ]
  },
  {
    category: '⚡ Electrical, PLC & Maintenance',
    skills: [
      'Machine Maintenance (Mechanical)', 'Electrical Maintenance', 'Preventive Maintenance',
      'Breakdown Maintenance', 'PLC Programming (Siemens / Mitsubishi)', 'SCADA Systems',
      'VFD / AC Drives', 'HMI Programming', 'Control Panel Wiring',
      'Pneumatics & Hydraulics', 'Substation & HT / LT Panels', 'Transformer Maintenance',
      'DG Set Maintenance', 'Air Compressor Maintenance', 'Motor Rewinding',
      'Industrial Automation'
    ]
  },
  {
    category: '📊 Accounts, Finance & Taxation',
    skills: [
      'Tally Prime', 'Tally ERP 9', 'SAP ERP (FICO / MM)', 'Busy Accounting',
      'Marg ERP', 'MS Excel (VLOOKUP / Pivot / Formulas)', 'GST Returns (GSTR-1, 3B, 9)',
      'TDS & TCS Compliance', 'Accounts Payable (AP)', 'Accounts Receivable (AR)',
      'Bank Reconciliation (BRS)', 'Balance Sheet & P&L', 'Invoicing & E-Way Bill',
      'E-Invoicing Compliance', 'Statutory & Tax Audit', 'Cost Accounting & Budgeting',
      'Cash Flow Management', 'MIS Reporting'
    ]
  },
  {
    category: '👥 HR, Admin & Statutory Compliance',
    skills: [
      'HR Recruitment & Talent Sourcing', 'Candidate Screening & Interviewing',
      'Payroll Processing & Salary Slip', 'PF & ESIC Compliance', 'Factory Act & Labour Laws',
      'Gratuity & Bonus Calculation', 'Time Office & Attendance Management',
      'Biometric Software Systems', 'Contract Labour Management', 'HR Generalist Operations',
      'Employee Grievance Handling', 'Disciplinary & Domestic Enquiry',
      'Office Administration', 'Facility Management', 'Industrial Safety & Fire Fighting',
      'EHS Compliance'
    ]
  },
  {
    category: '📦 Store, Purchase & Logistics',
    skills: [
      'Purchase Procurement', 'Vendor Development & Sourcing', 'Price & Contract Negotiation',
      'Purchase Order (PO) Management', 'Store & Inventory Management', 'Material Inward (GRN)',
      'FIFO & Bin Card System', 'Dispatch & Logistics Coordination', 'Vehicle Tracking & Fleet',
      'Packing & Dispatch Documentation', 'Supply Chain Management',
      'Production Planning & Control (PPC)', 'Material Requirement Planning (MRP)'
    ]
  },
  {
    category: '💼 Sales, Marketing & Business Development',
    skills: [
      'B2B Industrial Sales', 'OEM Sales & Business Development', 'Key Account Management',
      'Industrial Quotations & Tenders', 'Cold Calling & Lead Generation',
      'Client Relationship Management', 'Customer Complaints Resolution',
      'Sales Pitch & Presentations', 'Market Research & Competitor Analysis',
      'Export-Import (EXIM) Documentation'
    ]
  },
  {
    category: '💻 IT, Software & Computer Support',
    skills: [
      'Computer Hardware & Networking', 'LAN / WAN & Wi-Fi Configuration',
      'CCTV & Surveillance System', 'System Administration (Windows Server)',
      'IT Desktop Support', 'Data Entry & Fast Typing', 'MIS Reporting & Google Sheets',
      'Web Development', 'SQL / Database Management', 'Cybersecurity Basics'
    ]
  }
];

export const MASTER_SKILLS_LIBRARY = Array.from(new Set(SKILLS_CATEGORIES.flatMap(c => c.skills)));

export const POPULAR_QUICK_SKILLS = [
  'AutoCAD',
  'SolidWorks',
  'CNC / VMC',
  'Quality Inspection',
  'IATF 16949',
  'CMM Inspection',
  'Tally Prime',
  'MS Excel',
  'PLC Programming',
  'Machine Maintenance',
  'MIG / TIG Welding',
  'Purchase Procurement',
  'HR Recruitment',
  'GST Filing'
];

export const POSITION_URGENCIES = [
  '🔴 Critical / Urgent',
  '🟠 High Priority',
  '🟡 Medium Priority',
  '🟢 Low Priority',
  '⚪ Pipeline / Future'
];

export const POSITION_WORK_MODES = [
  'On-Site (Plant / Office)',
  'Field Work (Sales / Site)',
  'Hybrid',
  'Work From Home'
];

export const POSITION_SHIFT_TYPES = [
  'General Shift (Day)',
  'Rotational Shifts (A, B, C)',
  'Night Shift Only'
];

export const POSITION_GENDERS = [
  'No Preference (Any)',
  'Male Only',
  'Female Only'
];

function formatISTDateTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).format(d);
}

function formatCompactISTDateTime(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).format(d);
}

function formatCompactSalaryShort(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 100000) {
    const l = num / 100000;
    return `${Number.isInteger(l) ? l : l.toFixed(1)}L`;
  }
  if (num >= 1000) {
    const k = num / 1000;
    return `${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return num.toLocaleString('en-IN');
}

function formatDDMMYYYY(val) {
  if (!val) return '';
  const str = String(val).trim();
  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  const d = new Date(str);
  if (isNaN(d.getTime())) return str;
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getFullYear()}`;
}

function cleanPhoneDisplay(val) {
  if (!val) return '';
  return String(val).replace(/^(?:phone|mob|mobile|tel|ph)\s*[:=-]\s*/i, '').trim();
}

function isTerminalCandidateStatus(status) {
  const s = String(status || '').toLowerCase();
  return (
    s.includes('rejected') ||
    s.includes('failed') ||
    s.includes('dropped') ||
    s.includes('declined') ||
    s.includes('no show') ||
    s.includes('early left') ||
    s.includes('resigned')
  );
}

function getStageNumber(stageId) {
  if (!stageId) return -1;
  const match = String(stageId).match(/\d+/);
  return match ? parseInt(match[0], 10) : -1;
}

function getSlaDelayInfo(plannedDateObj, actualDateObj = null) {
  if (!plannedDateObj || isNaN(plannedDateObj.getTime())) {
    return { isDelayed: false, badgeText: '🟢 On Track', color: '#166534', bg: '#dcfce7' };
  }
  const compareTime = actualDateObj && !isNaN(actualDateObj.getTime()) ? actualDateObj.getTime() : Date.now();
  const diffMs = compareTime - plannedDateObj.getTime();
  
  if (diffMs > 0) {
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const days = Math.floor(diffHours / 24);
    const hours = diffHours % 24;
    const durStr = days > 0 ? `${days}d ${hours}h` : `${hours}h`;
    return {
      isDelayed: true,
      badgeText: `🔴 Delayed (${durStr})`,
      color: '#991b1b',
      bg: '#fee2e2'
    };
  } else {
    return {
      isDelayed: false,
      badgeText: '🟢 On Track',
      color: '#166534',
      bg: '#dcfce7'
    };
  }
}

const getStatusOptions = (stage) => {
  switch (stage) {
    case 'S02':
      return ['Awaiting Screening', 'Resume Selected', 'Resume Rejected', 'No Response', 'ReSchedule'];
    case 'S03':
      return ['Interview Scheduled', 'Interview Cleared', 'Interview Rejected', 'No Response', 'ReSchedule'];
    case 'S04':
      return ['Test Pending', 'Test Passed', 'Test Failed', 'No Response', 'ReSchedule'];
    case 'S05':
      return ['No Response', 'ReSchedule', 'Final Pending', 'Final Rejected', 'Final Confirmed'];
    case 'S06':
      return ['Negotiation Pending', 'Salary Agreed', 'Salary Rejected', 'No Response', 'ReSchedule'];
    case 'S07':
      return ['Shortlisted', 'Dropped', 'No Response', 'ReSchedule'];
    case 'S08':
      return ['LOI Released', 'LOI Accepted', 'LOI Declined', 'No Response', 'ReSchedule'];
    case 'S09':
      return ['Joining Pending', 'Joined', 'No Show', 'No Response', 'ReSchedule'];
    default:
      return ['Pending', 'No Response', 'ReSchedule'];
  }
};

const DEFAULT_DEPARTMENTS = [
  "Accounts & Finance", "Administration", "Audit", "Dispatch", "Director",
  "Corporate Strategy and Planning", "Electrical & Maintenance", "Human Resource",
  "Human Resource & Administration", "Information Technology", "Logistics",
  "Manufacturing Engineering", "Marketing", "Operations", "Production",
  "Purchase", "Quality Assurance", "Research & Development", "Sales",
  "Sales & Marketing", "Service", "Store", "Tool Room", "Training and Development",
  "Transport", "Security", "Production Planning and Control", "Vendor Development"
];

function SearchableQualificationSelect({ value, onChange, placeholder = "Select or type qualification..." }) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState(value || '');

  useEffect(() => {
    setSearch(value || '');
  }, [value]);

  const filtered = useMemo(() => {
    const q = (search || '').trim().toLowerCase();
    if (!q) return QUALIFICATION_CATEGORIES;
    const res = [];
    for (const cat of QUALIFICATION_CATEGORIES) {
      const matched = cat.options.filter(opt => opt.toLowerCase().includes(q));
      if (matched.length > 0) {
        res.push({ category: cat.category, options: matched });
      }
    }
    return res;
  }, [search]);

  return (
    <div className="relative w-full">
      <div className="relative flex items-center">
        <input
          type="text"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            onChange(e.target.value);
            setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onBlur={() => {
            setTimeout(() => setIsOpen(false), 250);
          }}
          placeholder={placeholder}
          className="crm-saas-input w-full box-border py-2 pr-9 pl-3 text-[13px] text-ink"
        />
        <button
          type="button"
          tabIndex={-1}
          onClick={() => setIsOpen(prev => !prev)}
          className="absolute right-2 bg-transparent border-0 cursor-pointer text-muted hover:text-ink flex items-center text-xs p-1 transition-colors"
        >
          ▾
        </button>
      </div>

      {isOpen && filtered.length > 0 && (
        <div className="absolute top-[calc(100%+4px)] left-0 right-0 z-[1000] bg-surface border border-solid border-line rounded-xl shadow-xl max-h-[260px] overflow-y-auto">
          {filtered.map(cat => (
            <div key={cat.category}>
              <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted bg-canvas border-b border-solid border-line">
                {cat.category}
              </div>
              {cat.options.map(opt => (
                <div
                  key={opt}
                  onMouseDown={() => {
                    setSearch(opt);
                    onChange(opt);
                    setIsOpen(false);
                  }}
                  className="px-3.5 py-2 cursor-pointer text-[13px] text-ink border-b border-solid border-line/60 hover:bg-canvas transition-colors"
                >
                  {opt}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function InteractiveSkillTagInput({ value, onChange }) {
  const [inputVal, setInputVal] = useState('');
  const [isOpen, setIsOpen] = useState(false);

  // Parse comma-separated value into array of trimmed strings
  const currentSkills = useMemo(() => {
    if (!value) return [];
    return value.split(',').map(s => s.trim()).filter(Boolean);
  }, [value]);

  const addSkill = (skill) => {
    const clean = skill.trim();
    if (!clean) return;
    if (!currentSkills.some(s => s.toLowerCase() === clean.toLowerCase())) {
      const next = [...currentSkills, clean];
      onChange(next.join(', '));
    }
    setInputVal('');
  };

  const addMultipleSkills = (skillsArray) => {
    const existingLower = new Set(currentSkills.map(s => s.toLowerCase()));
    const toAdd = [];
    for (const s of skillsArray) {
      const clean = s.trim();
      if (clean && !existingLower.has(clean.toLowerCase())) {
        toAdd.push(clean);
        existingLower.add(clean.toLowerCase());
      }
    }
    if (toAdd.length > 0) {
      onChange([...currentSkills, ...toAdd].join(', '));
    }
    setInputVal('');
  };

  const removeSkill = (indexToRemove) => {
    const next = currentSkills.filter((_, i) => i !== indexToRemove);
    onChange(next.join(', '));
  };

  const matchingSuggestions = useMemo(() => {
    const q = inputVal.trim().toLowerCase();
    if (!q) return [];
    return MASTER_SKILLS_LIBRARY.filter(s => 
      s.toLowerCase().includes(q) && 
      !currentSkills.some(cs => cs.toLowerCase() === s.toLowerCase())
    ).slice(0, 15);
  }, [inputVal, currentSkills]);

  const isExactMatch = useMemo(() => {
    const q = inputVal.trim().toLowerCase();
    if (!q) return true;
    return MASTER_SKILLS_LIBRARY.some(s => s.toLowerCase() === q) || 
           currentSkills.some(s => s.toLowerCase() === q);
  }, [inputVal, currentSkills]);

  return (
    <div className="flex flex-col gap-2 w-full">
      {/* Container box with active tags and input */}
      <div className="relative flex flex-wrap gap-1.5 items-center px-2.5 py-1.5 rounded-lg border border-solid border-line bg-surface min-h-[42px] focus-within:border-accent transition-colors">
        {currentSkills.map((sk, idx) => (
          <span
            key={idx}
            className="inline-flex items-center gap-1 text-xs font-semibold bg-accent/10 text-accent border border-solid border-accent/25 px-2.5 py-0.5 rounded-full"
          >
            <span>{sk}</span>
            <button
              type="button"
              tabIndex={-1}
              onClick={() => removeSkill(idx)}
              className="border-0 bg-transparent cursor-pointer px-0.5 text-xs text-accent inline-flex items-center hover:opacity-75"
              title="Remove skill"
            >
              ✕
            </button>
          </span>
        ))}

        <div className="flex-1 min-w-0 w-full sm:w-auto sm:min-w-[160px] flex items-center relative">
          <input
            type="text"
            value={inputVal}
            onChange={(e) => {
              const val = e.target.value;
              if (val.includes(',')) {
                const parts = val.split(',');
                addMultipleSkills(parts);
              } else {
                setInputVal(val);
                setIsOpen(true);
              }
            }}
            onFocus={() => setIsOpen(true)}
            onBlur={() => {
              setTimeout(() => setIsOpen(false), 280);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (inputVal.trim()) {
                  addSkill(inputVal);
                }
              } else if (e.key === 'Backspace' && !inputVal && currentSkills.length > 0) {
                removeSkill(currentSkills.length - 1);
              }
            }}
            onPaste={(e) => {
              const pasted = e.clipboardData?.getData('text');
              if (pasted && (pasted.includes(',') || pasted.includes('\n'))) {
                e.preventDefault();
                const parts = pasted.split(/[,\n]+/).map(s => s.trim()).filter(Boolean);
                addMultipleSkills(parts);
              }
            }}
            placeholder={currentSkills.length === 0 ? "Type skill (AutoCAD, CNC, Tally...) or click ▾" : "Add more skills..."}
            className="border-0 outline-none bg-transparent text-[13px] w-full p-1 text-ink placeholder:text-muted"
          />

          <button
            type="button"
            tabIndex={-1}
            onClick={() => setIsOpen(prev => !prev)}
            className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink text-xs px-1.5 py-1 flex items-center rounded transition-colors"
            title="Browse all skills"
          >
            ▾
          </button>
        </div>

        {/* Dropdown Popup */}
        {isOpen && (
          <div className="absolute top-[calc(100%+6px)] left-0 right-0 z-[1050] bg-surface border border-solid border-line rounded-xl shadow-xl max-h-[270px] overflow-y-auto">
            {/* If user typed something not matching, allow ➕ Add custom skill */}
            {inputVal.trim() && !isExactMatch && (
              <div
                onMouseDown={() => addSkill(inputVal)}
                className="px-3.5 py-2.5 cursor-pointer text-[13px] font-semibold bg-accent/10 text-accent border-b border-solid border-line flex items-center gap-1.5 hover:bg-accent/15 transition-colors"
              >
                <span>➕ Add custom skill: <strong>"{inputVal.trim()}"</strong></span>
              </div>
            )}

            {/* If user is typing: show matching suggestions */}
            {inputVal.trim() ? (
              matchingSuggestions.length > 0 ? (
                matchingSuggestions.map(s => (
                  <div
                    key={s}
                    onMouseDown={() => addSkill(s)}
                    className="px-3.5 py-2 cursor-pointer text-[13px] border-b border-solid border-line/60 text-ink flex items-center justify-between hover:bg-canvas transition-colors"
                  >
                    <span>{s}</span>
                    <span className="text-[11px] text-accent font-semibold">+ Add</span>
                  </div>
                ))
              ) : !isExactMatch ? null : (
                <div className="p-3 text-xs text-muted text-center">
                  No more matching skills
                </div>
              )
            ) : (
              /* If input is empty: show CATEGORIZED browse list */
              <div>
                <div className="px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted bg-canvas border-b border-solid border-line">
                  Browse All Skills by Department (Click to Add)
                </div>
                {SKILLS_CATEGORIES.map(cat => (
                  <div key={cat.category}>
                    <div className="px-3 py-1.5 text-[11px] font-bold text-muted bg-canvas border-b border-solid border-line flex items-center gap-1">
                      {cat.category}
                    </div>
                    {cat.skills.filter(s => !currentSkills.some(cs => cs.toLowerCase() === s.toLowerCase())).map(sk => (
                      <div
                        key={sk}
                        onMouseDown={() => addSkill(sk)}
                        className="px-3.5 py-2 cursor-pointer text-xs text-ink border-b border-solid border-line/60 flex items-center justify-between hover:bg-canvas transition-colors"
                      >
                        <span>{sk}</span>
                        <span className="text-[11px] text-accent font-medium">+ Add</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Quick Add Popular Chips */}
      <div className="flex flex-wrap gap-1.5 items-center">
        <span className="text-[11px] font-semibold text-muted">Popular:</span>
        {POPULAR_QUICK_SKILLS.map(quick => {
          const isAdded = currentSkills.some(cs => cs.toLowerCase() === quick.toLowerCase());
          return (
            <button
              key={quick}
              type="button"
              tabIndex={-1}
              onClick={() => {
                if (isAdded) {
                  const idx = currentSkills.findIndex(cs => cs.toLowerCase() === quick.toLowerCase());
                  if (idx >= 0) removeSkill(idx);
                } else {
                  addSkill(quick);
                }
              }}
              className={`text-[11px] px-2 py-0.5 rounded-full border border-solid cursor-pointer font-semibold transition-all ${
                isAdded
                  ? 'border-accent bg-accent text-white'
                  : 'border-line bg-canvas text-muted hover:text-ink hover:border-line-strong'
              }`}
            >
              {isAdded ? `✓ ${quick}` : `+ ${quick}`}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// =========================================================================
// RECRUITER INSTANT LOCAL CACHE & SWR (STALE-WHILE-REVALIDATE) HELPERS
// =========================================================================
const RECRUITER_CACHE_KEYS = {
  departments: 'recruiter_departments_cache',
  recruiters: (comp) => `recruiter_recruiters_cache_${comp || 'all'}`
};

function readLocalCache(key, fallback = []) {
  if (typeof window === 'undefined' || !key) return fallback;
  try {
    const raw = sessionStorage.getItem(key) || localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeLocalCache(key, data) {
  if (typeof window === 'undefined' || !key) return;
  try {
    const serialized = JSON.stringify(data);
    sessionStorage.setItem(key, serialized);
    localStorage.setItem(key, serialized);
  } catch (_) {}
}

export default function RecruiterDashboard({ 
  viewerId,
  userRole, 
  userName, 
  selectedStage = 'positions', 
  recruiterAccess = null, 
  moduleAccess = null,
  isAdmin = false,
  userCompany = '',
  tenantId = null,
  adminCompanyFilter = 'All',
  onSelectStage = null
}) {
  const supabase = useMemo(() => createClient(), []);

  const isSuperOrAdmin = Boolean(
    isAdmin ||
    userRole === 'admin' ||
    userRole === 'Admin' ||
    userRole === 'superadmin' ||
    userRole === 'masteradmin' ||
    userRole === 'Master Admin' ||
    (typeof userRole === 'string' && userRole.toLowerCase().includes('admin')) ||
    moduleAccess?.is_master_admin === true
  );

  const effectiveTenantId = useMemo(() => {
    if (tenantId) return tenantId;
    const c = String(userCompany || '').toLowerCase().trim();
    const SWAN_COMPANIES = ['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl'];
    if (!c || SWAN_COMPANIES.includes(c)) return '00000000-0000-0000-0000-000000000001';
    return null;
  }, [tenantId, userCompany]);

  // Compute which stages this user can access
  const canAccessStage = (stageId) => {
    if (isSuperOrAdmin) return true;
    if (!recruiterAccess) return true; // fallback: allow all if no access config
    if (recruiterAccess.is_manager) return true; // full access
    const steps = recruiterAccess.assigned_steps_view || recruiterAccess.assigned_steps || [];
    if (steps.length === 0) return true; // no restriction set
    return steps.includes(stageId);
  };

  // Compute if user has edit permission for a stage
  const canEditStage = (stageId) => {
    if (isSuperOrAdmin) return true;
    if (!recruiterAccess) return true; // fallback: allow all if no access config
    if (recruiterAccess.is_manager) return true; // full access
    const steps = recruiterAccess.assigned_steps_edit || recruiterAccess.assigned_steps || [];
    if (steps.length === 0) return true; // no restriction set
    return steps.includes(stageId);
  };

  const canAccessDashboard = isSuperOrAdmin || !!(recruiterAccess?.is_manager);
  const canAccessAllStages = canAccessDashboard;

  // Power check: only Manager, Admin, or users with can_decrease_recruiter_stage can revert/demote stages
  const canDecreaseStage = useMemo(() => {
    return isSuperOrAdmin || 
      recruiterAccess?.is_manager === true || 
      recruiterAccess?.can_decrease_stage === true || 
      moduleAccess?.can_decrease_recruiter_stage === true ||
      moduleAccess?.recruiter?.can_decrease_stage === true ||
      moduleAccess?.recruiter?.is_manager === true ||
      moduleAccess?.is_master_admin === true;
  }, [isSuperOrAdmin, recruiterAccess, moduleAccess]);

  const isManagerOrAdmin = useMemo(() => {
    return isSuperOrAdmin || 
      recruiterAccess?.is_manager === true || 
      userRole === 'manager' || 
      userRole === 'Manager' || 
      userRole === 'hr_manager' || 
      userRole === 'HR Manager' ||
      moduleAccess?.recruiter?.is_manager === true ||
      moduleAccess?.can_decrease_recruiter_stage === true;
  }, [isSuperOrAdmin, recruiterAccess, userRole, moduleAccess]);
  
  // Table View Preference (Table vs Tiles)
  const currentTableId = (selectedStage === 'S00' || selectedStage === 'S01') 
    ? 'Recruiter/RecruiterDashboard-1' 
    : 'Recruiter/RecruiterDashboard-2';
  const [recruiterTableView, setRecruiterTableView] = useTableViewPreference(currentTableId);

  // Data State - Initialized synchronously from fast local cache for 0ms Instant Mount
  const recruiterScope = useMemo(() => ({
    userId: viewerId,
    tenantId: effectiveTenantId,
    filter: adminCompanyFilter,
    autoAssign: canAccessDashboard,
    permissions: JSON.stringify([userRole, isSuperOrAdmin, recruiterAccess, moduleAccess?.assigned_branch_scope, moduleAccess?.assigned_branch_codes, moduleAccess?.assigned_branches])
  }), [viewerId, effectiveTenantId, adminCompanyFilter, userRole, isSuperOrAdmin, canAccessDashboard, recruiterAccess,
    moduleAccess?.assigned_branch_scope, moduleAccess?.assigned_branch_codes, moduleAccess?.assigned_branches]);
  const { rows, loading, error: syncError, manual: isBackgroundSyncing, loadData } = useRecruiterLists(recruiterScope, supabase);
  const { positions, candidates } = rows;
  const [departments, setDepartments] = useState(() => readLocalCache(RECRUITER_CACHE_KEYS.departments, DEFAULT_DEPARTMENTS));
  const submitChange = async (operation, payload, options) => {
    const result = await submitRecruiterChange(recruiterScope, operation, payload, options);
    if (result?.queued) showSyncToast('Recruiter change saved offline. It will sync when you reconnect.', 'success');
    return result;
  };
  const savePosition = payload => submitChange('position:save', payload);
  const saveCandidate = (payload, options) => submitChange('candidate:save', payload, options);
  const [recruitersList, setRecruitersList] = useState(() => readLocalCache(RECRUITER_CACHE_KEYS.recruiters(userCompany), []));

  // Column Resizing Hooks (Lead Data Pattern)
  const {
    colWidths: posColWidths,
    resizingCol: posResizingCol,
    handleResizeStart: handlePosResizeStart,
    resetColWidth: resetPosColWidth,
    getTotalTableWidth: getPosTotalTableWidth
  } = useTableColumnResize(
    'recruiter_positions_table_col_widths',
    RECRUITER_POSITIONS_DEFAULT_COL_WIDTHS,
    RECRUITER_POSITIONS_MIN_COL_WIDTHS
  );

  const {
    colWidths: candColWidths,
    resizingCol: candResizingCol,
    handleResizeStart: handleCandResizeStart,
    resetColWidth: resetCandColWidth
  } = useTableColumnResize(
    'recruiter_candidates_table_col_widths_v8',
    RECRUITER_CANDIDATES_DEFAULT_COL_WIDTHS,
    RECRUITER_CANDIDATES_MIN_COL_WIDTHS
  );

  // Column visibility/order & Multi-Column Filter state (Candidates table)
  const [isCandColumnModalOpen, setIsCandColumnModalOpen] = useState(false);
  const [isCandMultiFilterOpen, setIsCandMultiFilterOpen] = useState(false);
  const [candColumnOrder, setCandColumnOrder] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = JSON.parse(localStorage.getItem(RECRUITER_CAND_COL_PREFS_KEY) || '{}');
        if (Array.isArray(saved.order) && saved.order.length > 0) {
          const validKeys = new Map(RECRUITER_CANDIDATES_COLUMNS_META.map(c => [c.key, c]));
          const ordered = [];
          saved.order.forEach(k => {
            if (validKeys.has(k)) {
              ordered.push(validKeys.get(k));
              validKeys.delete(k);
            }
          });
          validKeys.forEach(c => ordered.push(c));
          return ordered;
        }
      } catch (_) {}
    }
    return RECRUITER_CANDIDATES_COLUMNS_META;
  });
  const [candVisibleColumns, setCandVisibleColumns] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = JSON.parse(localStorage.getItem(RECRUITER_CAND_COL_PREFS_KEY) || '{}');
        if (Array.isArray(saved.visible) && saved.visible.length > 0) {
          const allowed = new Set(RECRUITER_CANDIDATES_COLUMN_KEYS);
          const filtered = saved.visible.filter(k => allowed.has(k));
          if (filtered.length > 0) return filtered;
        }
      } catch (_) {}
    }
    return RECRUITER_CANDIDATES_COLUMN_KEYS;
  });
  const [candMultiFilterRules, setCandMultiFilterRules] = useState({});
  const [candMultiFilterCondition, setCandMultiFilterCondition] = useState('AND');

  const visibleOrderedCandColumns = useMemo(() => {
    const visSet = new Set(candVisibleColumns.length ? candVisibleColumns : ['actions']);
    const list = candColumnOrder.filter(col => visSet.has(col.key));
    return list.length > 0 ? list : [RECRUITER_CANDIDATES_COLUMNS_META[0]];
  }, [candColumnOrder, candVisibleColumns]);
  const candLastVisibleColKey = visibleOrderedCandColumns[visibleOrderedCandColumns.length - 1]?.key || 'date';
  const candTableTotalWidth = visibleOrderedCandColumns.reduce(
    (sum, col) => sum + (Number(candColWidths[col.key]) || RECRUITER_CANDIDATES_DEFAULT_COL_WIDTHS[col.key] || 100),
    0
  );
  const candHiddenColumnCount = Math.max(0, RECRUITER_CANDIDATES_COLUMN_KEYS.length - visibleOrderedCandColumns.length);
  const candMultiFilterCount = Object.keys(candMultiFilterRules).filter(k => candMultiFilterRules[k]?.value && String(candMultiFilterRules[k].value).trim() !== '').length;

  const handleApplyCandColumns = useCallback((nextVisible, nextOrder) => {
    const safeOrder = (Array.isArray(nextOrder) && nextOrder.length > 0)
      ? nextOrder
      : RECRUITER_CANDIDATES_COLUMNS_META;
    const safeVisible = (Array.isArray(nextVisible) && nextVisible.length > 0)
      ? nextVisible
      : ['actions'];
    setCandColumnOrder(safeOrder);
    setCandVisibleColumns(safeVisible);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          RECRUITER_CAND_COL_PREFS_KEY,
          JSON.stringify({ visible: safeVisible, order: safeOrder.map(c => c.key) })
        );
      } catch (_) {}
    }
  }, []);

  const handleResetCandColumns = useCallback(() => {
    setCandColumnOrder(RECRUITER_CANDIDATES_COLUMNS_META);
    setCandVisibleColumns(RECRUITER_CANDIDATES_COLUMN_KEYS);
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(RECRUITER_CAND_COL_PREFS_KEY);
      } catch (_) {}
    }
  }, []);
  
  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const pendingDeepLinkRef = useRef(null);
  const [selectedPositionFilter, setSelectedPositionFilter] = useState('All');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState('All');
  const [selectedRecruiterFilter, setSelectedRecruiterFilter] = useState('All');
  const [selectedAllStagesPillFilter, setSelectedAllStagesPillFilter] = useState('All');
  const [candDatePreset, setCandDatePreset] = useState('all');
  const [candStartDate, setCandStartDate] = useState('');
  const [candEndDate, setCandEndDate] = useState('');
  const [candDelayFilter, setCandDelayFilter] = useState('All');
  const [candDeptFilter, setCandDeptFilter] = useState('All');
  const [candBranchFilter, setCandBranchFilter] = useState('All');
  const [candResumeFilter, setCandResumeFilter] = useState('All');
  const [candInterviewerFilter, setCandInterviewerFilter] = useState('All');
  const [candSalaryMinFilter, setCandSalaryMinFilter] = useState('');
  const [candSalaryMaxFilter, setCandSalaryMaxFilter] = useState('');
  const [candCityFilter, setCandCityFilter] = useState('All');
  const [candNoticeFilter, setCandNoticeFilter] = useState('All');
  const [candFollowupFilter, setCandFollowupFilter] = useState('All');
  const [candNoRespReasonFilter, setCandNoRespReasonFilter] = useState('All');
  const [latestRemarksByCandidate, setLatestRemarksByCandidate] = useState({});
  const [remarksRefreshTick, setRemarksRefreshTick] = useState(0);

  // Standard Table Pagination State (synced with Config Master > Page Navigation Rules)
  const [pageSize, setPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const settings = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (settings.defaultPageSize) {
          return settings.defaultPageSize === 'All' ? 100000 : parseInt(settings.defaultPageSize, 10);
        }
      } catch (e) {}
    }
    return 15;
  });
  const [currentPage, setCurrentPage] = useState(1);

  // Sync pageSize with crm_page_nav_updated & crm_config_updated window events
  useEffect(() => {
    const handleNavConfigUpdate = () => {
      try {
        const cached = localStorage.getItem('crmPageNavSettings');
        if (cached) {
          const settings = JSON.parse(cached);
          if (settings.defaultPageSize !== undefined) {
            const defSize = settings.defaultPageSize === 'All' ? 100000 : parseInt(settings.defaultPageSize, 10);
            if (defSize) {
              setPageSize(defSize);
              setCurrentPage(1);
            }
          }
        }
      } catch (e) {}
    };
    window.addEventListener('crm_page_nav_updated', handleNavConfigUpdate);
    window.addEventListener('crm_config_updated', handleNavConfigUpdate);
    return () => {
      window.removeEventListener('crm_page_nav_updated', handleNavConfigUpdate);
      window.removeEventListener('crm_config_updated', handleNavConfigUpdate);
    };
  }, []);

  // Reset stage-specific filters and pagination when switching active stage
  useEffect(() => {
    const dl = pendingDeepLinkRef.current;
    const keepDeepLinkSearch = Boolean(dl && (!dl.stage || dl.stage === selectedStage || selectedStage === 'all_stages'));
    setSelectedStatusFilter('All');
    setSelectedAllStagesPillFilter('All');
    setSearchTerm(keepDeepLinkSearch ? (dl.q || '') : '');
    setSelectedPositionFilter('All');
    setSelectedRecruiterFilter('All');
    setCurrentPage(1);
  }, [selectedStage]);

  // Opt-in notification deep-link listener for exact S00-S12 stage + search + auto-open profile/position
  useEffect(() => {
    return subscribeModuleDeepLink('recruiter', (payload) => {
      if (!payload) return;
      pendingDeepLinkRef.current = { ...payload, openHandled: false };
      if (payload.stage && onSelectStage && payload.stage !== selectedStage && canAccessStage(payload.stage)) {
        onSelectStage(payload.stage);
      }
      if (payload.q) {
        setSearchTerm(String(payload.q));
      }
    });
  }, [selectedStage, onSelectStage]);

  useEffect(() => {
    const dl = pendingDeepLinkRef.current;
    if (!dl || dl.openHandled) return;
    const cid = dl.candidateId ? String(dl.candidateId) : '';
    const pid = dl.positionId ? String(dl.positionId) : '';
    const qClean = (dl.q || '').trim().toLowerCase();

    if (cid || qClean) {
      const candMatch = (candidates || []).find((c) => {
        if (cid && String(c.id) === cid) return true;
        if (!qClean) return false;
        return String(c.candidate_code || '').trim().toLowerCase() === qClean ||
          String(c.name || '').trim().toLowerCase() === qClean ||
          String(c.phone || '').trim().toLowerCase() === qClean;
      });
      if (candMatch) {
        dl.openHandled = true;
        setSelectedCandidate(candMatch);
        setCandidateProfileInitialView('details');
        setIsProfileOpen(true);
        return;
      }
    }

    if (pid || qClean) {
      const posMatch = (positions || []).find((p) => {
        if (pid && String(p.id) === pid) return true;
        if (!qClean) return false;
        const posCode = p.id ? `pos-${String(p.id).substring(0, 8).toLowerCase()}` : '';
        return posCode === qClean || String(p.title || '').trim().toLowerCase() === qClean;
      });
      if (posMatch) {
        dl.openHandled = true;
        setSelectedPositionForDetails(posMatch);
        setIsPositionDetailsOpen(true);
      }
    }
  }, [candidates, positions, selectedStage]);

  // Automatic Page Reset: Whenever user searches or alters filters, reset to page 1
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm, selectedPositionFilter, selectedStatusFilter, selectedRecruiterFilter, selectedAllStagesPillFilter,
    candDatePreset, candStartDate, candEndDate, candDelayFilter, candDeptFilter, candBranchFilter,
    candResumeFilter, candInterviewerFilter, candSalaryMinFilter, candSalaryMaxFilter, candCityFilter, candNoticeFilter,
    candFollowupFilter, candNoRespReasonFilter, candMultiFilterRules, candMultiFilterCondition
  ]);

  // Dashboard Sub-Tab Navigation with URL Route Sync
  const resolveSubTabFromUrl = useCallback(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.toLowerCase();
      if (path.includes('/daily-activity') || path.includes('/daily_activity')) return 'daily_activity';
      if (path.includes('/scoring')) return 'scoring';
      if (path.includes('/overview')) return 'overview';
      const params = new URLSearchParams(window.location.search);
      const tabParam = (params.get('subtab') || params.get('tab') || '').toLowerCase();
      if (tabParam === 'daily-activity' || tabParam === 'daily_activity') return 'daily_activity';
      if (tabParam === 'scoring') return 'scoring';
      if (tabParam === 'overview') return 'overview';
    }
    return 'overview';
  }, []);

  const [dashboardSubTab, setDashboardSubTab] = useState(resolveSubTabFromUrl);

  const handleSwitchSubTab = useCallback((tab) => {
    setDashboardSubTab(tab);
    if (typeof window !== 'undefined') {
      const targetUrl = tab === 'overview' 
        ? '/recruiter/overview' 
        : tab === 'daily_activity' 
        ? '/recruiter/daily-activity' 
        : '/recruiter/scoring';
      window.history.pushState(null, '', targetUrl);
    }
  }, []);

  // Listen to browser Back/Forward (popstate)
  useEffect(() => {
    const handlePopState = () => {
      setDashboardSubTab(resolveSubTabFromUrl());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [resolveSubTabFromUrl]);

  // Dashboard Interactive Multi-Filter State (Strict IST)
  const [dashDatePreset, setDashDatePreset] = useState('all');
  const [dashStartDate, setDashStartDate] = useState('');
  const [dashEndDate, setDashEndDate] = useState('');
  const [dashBranchFilter, setDashBranchFilter] = useState('All');
  const [dashDeptFilter, setDashDeptFilter] = useState('All');
  const [dashPosFilter, setDashPosFilter] = useState('All');
  const [dashRecruiterFilter, setDashRecruiterFilter] = useState('All');
  const [dashStatusFilter, setDashStatusFilter] = useState('All');

  // Daily Activity Sub-Tab Filters (Strict IST)
  const [dailyDatePreset, setDailyDatePreset] = useState('today');
  const [dailyCustomStart, setDailyCustomStart] = useState('');
  const [dailyCustomEnd, setDailyCustomEnd] = useState('');

  // Job Requirement Scoring Sub-Tab Filters & Sorting
  const [reqSearch, setReqSearch] = useState('');
  const [reqFulfillmentFilter, setReqFulfillmentFilter] = useState('All');
  const [reqDeptFilter, setReqDeptFilter] = useState('All');
  const [reqRecruiterFilter, setReqRecruiterFilter] = useState('All');
  const [reqSort, setReqSort] = useState('score_desc');

  const handleResetDashFilters = () => {
    setDashDatePreset('all');
    setDashStartDate('');
    setDashEndDate('');
    setDashBranchFilter('All');
    setDashDeptFilter('All');
    setDashPosFilter('All');
    setDashRecruiterFilter('All');
    setDashStatusFilter('All');
  };
  
  // Modals & Panels State
  const [isPositionModalOpen, setIsPositionModalOpen] = useState(false);
  const [isCandidateModalOpen, setIsCandidateModalOpen] = useState(false);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [candidateProfileInitialView, setCandidateProfileInitialView] = useState('details');

  // Candidate Stage History Table Modal State
  const [selectedCandidateForHistory, setSelectedCandidateForHistory] = useState(null);
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);

  // Position Details Drawer State
  const [selectedPositionForDetails, setSelectedPositionForDetails] = useState(null);
  const [isPositionDetailsOpen, setIsPositionDetailsOpen] = useState(false);

  // Admin Quick Stage Change Modal State
  const [stageChangeCandidate, setStageChangeCandidate] = useState(null);
  const [isStageChangeModalOpen, setIsStageChangeModalOpen] = useState(false);
  const [targetStageOverride, setTargetStageOverride] = useState('S02');
  const [stageOverrideReason, setStageOverrideReason] = useState('');
  const [isOverridingStage, setIsOverridingStage] = useState(false);
  
  // Edit Position State
  const [editingPosition, setEditingPosition] = useState(null);
  const [editPositionForm, setEditPositionForm] = useState({});
  const [savingEditPos, setSavingEditPos] = useState(false);
  const [copiedPosId, setCopiedPosId] = useState(null);
  const [copiedTableToken, setCopiedTableToken] = useState(null);
  const copiedTableTimerRef = useRef(null);

  const handleCopyTableId = async (e, token, text) => {
    e.stopPropagation();
    e.preventDefault();
    if (!text) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedTableToken(token);
      if (copiedTableTimerRef.current) clearTimeout(copiedTableTimerRef.current);
      copiedTableTimerRef.current = setTimeout(() => setCopiedTableToken(null), 1500);
    } catch (err) {
      console.warn('Clipboard copy failed:', err);
    }
  };

  // S01 Job Description "View More" Modal State
  const [selectedJdPosition, setSelectedJdPosition] = useState(null);

  // S01 Job Posting Channels Checklist Modal State
  const [editingChannelsPos, setEditingChannelsPos] = useState(null);
  const [tempChannels, setTempChannels] = useState([]);
  const [savingChannels, setSavingChannels] = useState(false);

  // S01 Posting Status Instant Saving State
  const [savingPostingStatus, setSavingPostingStatus] = useState({});


  const handleUpdatePostingStatus = async (positionId, newPostingStatus) => {
    setSavingPostingStatus(prev => ({ ...prev, [positionId]: true }));
    try {
      const res = await savePosition({
        id: positionId,
        posting_status: newPostingStatus
      });
      if (!res.success) throw new Error(res.error);
    } catch (err) {
      alert("Error updating posting status: " + err.message);
    } finally {
      setSavingPostingStatus(prev => ({ ...prev, [positionId]: false }));
    }
  };

  const handleOpenChannelsModal = (pos) => {
    setEditingChannelsPos(pos);
    setTempChannels(Array.isArray(pos.posting_sources) ? [...pos.posting_sources] : []);
  };

  const handleToggleChannel = (channel) => {
    setTempChannels(prev => 
      prev.includes(channel) 
        ? prev.filter(c => c !== channel) 
        : [...prev, channel]
    );
  };

  const handleSelectAllChannels = () => {
    setTempChannels([...STANDARD_POSTING_SOURCES]);
  };

  const handleClearAllChannels = () => {
    setTempChannels([]);
  };

  const handleSaveChannels = async () => {
    if (!editingChannelsPos) return;
    setSavingChannels(true);
    try {
      const res = await savePosition({
        id: editingChannelsPos.id,
        posting_sources: tempChannels
      });
      if (!res.success) throw new Error(res.error);
      setEditingChannelsPos(null);
    } catch (err) {
      alert("Error saving posting channels: " + err.message);
    } finally {
      setSavingChannels(false);
    }
  };

  const handleCopyApplyLink = async (posId) => {
    try {
      const link = `${window.location.origin}/apply/${posId}`;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(link);
      } else {
        const ta = document.createElement('textarea');
        ta.value = link;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedPosId(posId);
      setTimeout(() => setCopiedPosId(null), 2500);
    } catch (err) {
      console.warn('Clipboard writeText failed:', err);
      await crmPrompt('Copy the application link below:', `${window.location.origin}/apply/${posId}`);
    }
  };
  
  // Form State
  const [newPosition, setNewPosition] = useState({ 
    title: '', 
    department: '', 
    branch_code: '',
    openings: 1, 
    jd_text: '', 
    deadline_date: '', 
    interviewer_name: '', 
    recruiter_assigned: 'All', 
    salary_min: '', 
    salary_max: '',
    job_type: 'Full Time (Permanent)',
    vacancy_reason: 'New Position',
    experience_required: 'Any Experience',
    min_qualification: 'Any Qualification (No Minimum Bar)',
    urgency: '🟡 Medium Priority',
    work_mode: 'On-Site (Plant / Office)',
    shift_type: 'General Shift (Day)',
    gender_preference: 'No Preference (Any)',
    key_skills: '',
    posting_status: 'Draft',
    posting_sources: []
  });
  const branchCacheKey = useMemo(() => `recruiter_branches_${userCompany || 'all'}`, [userCompany]);
  const teamCacheKey = useMemo(() => `recruiter_team_${userCompany || 'all'}_${effectiveTenantId || 'default'}`, [userCompany, effectiveTenantId]);

  const [availableBranches, setAvailableBranches] = useState(() => readLocalCache(`recruiter_branches_${userCompany || 'all'}`, []));
  const [teamMembers, setTeamMembers] = useState(() => readLocalCache(`recruiter_team_${userCompany || 'all'}_${effectiveTenantId || 'default'}`, []));

  // Load Available Branches (SWR pattern)
  useEffect(() => {
    async function loadBranches() {
      try {
        const res = await getTenantBranches(userCompany || 'New Swan Group');
        if (res?.success && Array.isArray(res.branches)) {
          const activeBranches = res.branches.filter(b => b.is_active !== false);
          setAvailableBranches(activeBranches);
          writeLocalCache(branchCacheKey, activeBranches);
        }
      } catch (e) {
        console.warn('Failed to load branches in RecruiterDashboard:', e);
      }
    }
    loadBranches();
  }, [userCompany, branchCacheKey]);

  // Load Team Members for Interviewer Search & Select (SWR pattern)
  useEffect(() => {
    async function loadTeam() {
      try {
        const members = await getTeamMembers(userCompany, effectiveTenantId);
        if (Array.isArray(members)) {
          const mappedMembers = members.map(m => ({
            ...m,
            id: m.user_id || m.id,
            email: m.email || '',
            name: m.emp_name || m.name || m.email || 'Employee',
            emp_name: m.emp_name || m.name || m.email || 'Employee',
            department: m.department || m.emp_department || 'General',
            designation: m.emp_designation || m.designation || 'Staff'
          }));
          setTeamMembers(mappedMembers);
          writeLocalCache(teamCacheKey, mappedMembers);
        }
      } catch (e) {
        console.warn('Failed to load team members in RecruiterDashboard:', e);
      }
    }
    loadTeam();
  }, [userCompany, effectiveTenantId, teamCacheKey]);

  // Set default branch for newPosition
  useEffect(() => {
    if (availableBranches.length > 0 && !newPosition.branch_code) {
      const defaultBranch = (adminCompanyFilter && adminCompanyFilter !== 'All') 
        ? adminCompanyFilter 
        : (availableBranches[0]?.code || 'TNT00002-B0002');
      setNewPosition(prev => ({ ...prev, branch_code: prev.branch_code || defaultBranch }));
    }
  }, [availableBranches, adminCompanyFilter, newPosition.branch_code]);
  const [newCandidate, setNewCandidate] = useState({ 
    name: '', 
    email: '', 
    phone: '', 
    alternate_phone: '',
    position_id: '', 
    current_city: '',
    total_experience: '',
    highest_qualification: '',
    current_salary: '',
    expected_salary_min: '', 
    expected_salary_max: '',
    notice_period: '',
    cover_note: '',
    resume_url: '' 
  });
  const [showCandidateCityDropdown, setShowCandidateCityDropdown] = useState(false);
  const [isRegisteringCandidate, setIsRegisteringCandidate] = useState(false);

  const candidateCitySuggestions = useMemo(() => {
    const q = (newCandidate.current_city || '').trim().toLowerCase();
    if (!q || q.length < 1) return [];
    return MASTER_CITIES.filter(c => c.toLowerCase().includes(q)).slice(0, 8);
  }, [newCandidate.current_city]);
  const [uploadingResume, setUploadingResume] = useState(false);
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: null,
    confirmText: '',
    cancelText: ''
  });

  const handleResumeUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploadingResume(true);
    const fileExt = file.name.split('.').pop();
    const fileName = `${Date.now()}-${Math.random().toString(36).substring(2, 15)}.${fileExt}`;
    const filePath = `resumes/${fileName}`;

    try {
      const { error: uploadError } = await supabase.storage
        .from('recruitment_resumes')
        .upload(filePath, file);

      if (uploadError) {
        console.error('Upload error details:', uploadError);
        alert(`Error uploading resume: ${uploadError.message}\n\nPlease verify that the 'recruitment_resumes' storage bucket exists in your Supabase project and is set to Public.`);
        setUploadingResume(false);
        return;
      }

      const { data: publicUrlData } = supabase.storage
        .from('recruitment_resumes')
        .getPublicUrl(filePath);

      setNewCandidate(prev => ({ ...prev, resume_url: publicUrlData.publicUrl }));
    } catch (err) {
      console.error('Resume upload error:', err);
      alert('An unexpected error occurred during upload: ' + err.message);
    } finally {
      setUploadingResume(false);
    }
  };


  const [pipelineConfig, setPipelineConfig] = useState(null);

  // Load dynamic pipeline config from Settings > Recruiter Config
  useEffect(() => {
    async function fetchPipelineConfig() {
      try {
        const res = await getRecruiterPipelineConfig(effectiveTenantId, adminCompanyFilter);
        if (res?.success && res.config) {
          setPipelineConfig(res.config);
        }
      } catch (err) {
        console.warn('Failed to load recruiter pipeline config:', err);
      }
    }
    fetchPipelineConfig();

    const handleConfigUpdated = (e) => {
      if (e?.detail?.config) {
        setPipelineConfig(e.detail.config);
      } else {
        fetchPipelineConfig();
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('crm_recruiter_config_updated', handleConfigUpdated);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('crm_recruiter_config_updated', handleConfigUpdated);
      }
    };
  }, [effectiveTenantId, adminCompanyFilter]);

  const STAGES = useMemo(() => {
    if (pipelineConfig?.stages && Array.isArray(pipelineConfig.stages)) {
      return pipelineConfig.stages
        .filter(s => s.is_enabled !== false)
        .map(s => ({
          id: s.id,
          label: s.name || `${s.id} — ${s.short_code}`,
          color: s.color || '#cbd5e1',
          textColor: s.textColor || '#334155',
          tat_hours: s.tat_hours || 24,
          status_options: s.status_options || []
        }));
    }
    return [
      { id: 'S02', label: 'S02: Resume Filtered', color: '#cbd5e1', textColor: '#334155', tat_hours: 24, status_options: ['Awaiting Screening', 'Resume Selected', 'Resume Rejected', 'No Response', 'ReSchedule'] },
      { id: 'S03', label: 'S03: Interview Executed', color: '#fef9c3', textColor: '#854d0e', tat_hours: 48, status_options: ['Interview Scheduled', 'Interview Cleared', 'Interview Rejected', 'No Response', 'ReSchedule'] },
      { id: 'S04', label: 'S04: Test Results', color: '#dbeafe', textColor: '#1e40af', tat_hours: 24, status_options: ['Test Pending', 'Test Passed', 'Test Failed', 'No Response', 'ReSchedule'] },
      { id: 'S05', label: 'S05: Final Confirmation', color: '#ffedd5', textColor: '#c2410c', tat_hours: 48, status_options: ['No Response', 'ReSchedule', 'Final Pending', 'Final Rejected', 'Final Confirmed'] },
      { id: 'S06', label: 'S06: Salary Negotiation', color: '#f5d0fe', textColor: '#86198f', tat_hours: 24, status_options: ['Negotiation Pending', 'Salary Agreed', 'Salary Rejected', 'No Response', 'ReSchedule'] },
      { id: 'S07', label: 'S07: Shortlisted', color: '#e0e7ff', textColor: '#3730a3', tat_hours: 24, status_options: ['Shortlisted', 'Dropped', 'No Response', 'ReSchedule'] },
      { id: 'S08', label: 'S08: LOI Released', color: '#e0f2fe', textColor: '#0369a1', tat_hours: 24, status_options: ['LOI Released', 'LOI Accepted', 'LOI Declined', 'No Response', 'ReSchedule'] },
      { id: 'S09', label: 'S09: Joined', color: '#dcfce7', textColor: '#166534', tat_hours: 48, status_options: ['Joining Pending', 'Joined', 'No Show', 'No Response', 'ReSchedule'] },
      { id: 'S10', label: 'S10: Document Collection', color: '#fed7aa', textColor: '#9a3412', tat_hours: 48, status_options: ['Pending Documents', 'Documents Submitted', 'KYC & Verification Completed', 'Discrepancy Found', 'Hold', 'ReSchedule'] },
      { id: 'S11', label: 'S11: Employee ID & Final Mapping', color: '#c7d2fe', textColor: '#312e81', tat_hours: 24, status_options: ['Mapping Pending', 'Employee ID Generated', 'Biometric Enrolled', 'System & Email Created', 'Handover Completed', 'Hold'] },
      { id: 'S12', label: 'S12: Employee Working Rating', color: '#fef08a', textColor: '#713f12', tat_hours: 720, status_options: ['Under Probation', '30-Day Review Completed', '60-Day Review Completed', 'Confirmed (Good)', 'Average (Needs Monitoring)', 'Probation Extended', 'Early Left / Resigned'] }
    ];
  }, [pipelineConfig]);

  // Candidate stages strictly exclude S00 and S01 (which belong only to Job Positions)
  const CANDIDATE_STAGES = useMemo(() => {
    return STAGES.filter(s => s.id !== 'S00' && s.id !== 'S01');
  }, [STAGES]);

  const getStatusOptions = useCallback((stageId) => {
    const found = STAGES.find(s => s.id === stageId);
    if (found?.status_options && Array.isArray(found.status_options) && found.status_options.length > 0) {
      return found.status_options;
    }
    switch (stageId) {
      case 'S00': return ['Pending Review', 'Requirement Verified', 'Hold', 'Cancelled'];
      case 'S01': return ['Drafting JD', 'JD Approved', 'Posted on Job Boards', 'Application Window Open'];
      case 'S02': return ['Awaiting Screening', 'Resume Selected', 'Resume Rejected', 'No Response', 'ReSchedule'];
      case 'S03': return ['Interview Scheduled', 'Interview Cleared', 'Interview Rejected', 'No Response', 'ReSchedule'];
      case 'S04': return ['Test Pending', 'Test Passed', 'Test Failed', 'No Response', 'ReSchedule'];
      case 'S05': return ['No Response', 'ReSchedule', 'Final Pending', 'Final Rejected', 'Final Confirmed'];
      case 'S06': return ['Negotiation Pending', 'Salary Agreed', 'Salary Rejected', 'No Response', 'ReSchedule'];
      case 'S07': return ['Shortlisted', 'Dropped', 'No Response', 'ReSchedule'];
      case 'S08': return ['LOI Released', 'LOI Accepted', 'LOI Declined', 'No Response', 'ReSchedule'];
      case 'S09': return ['Joining Pending', 'Joined', 'No Show', 'No Response', 'ReSchedule'];
      case 'S10': return ['Pending Documents', 'Documents Submitted', 'KYC & Verification Completed', 'Discrepancy Found', 'Hold', 'ReSchedule'];
      case 'S11': return ['Mapping Pending', 'Employee ID Generated', 'Biometric Enrolled', 'System & Email Created', 'Handover Completed', 'Hold'];
      case 'S12': return ['Under Probation', '30-Day Review Completed', '60-Day Review Completed', 'Confirmed (Good)', 'Average (Needs Monitoring)', 'Probation Extended', 'Early Left / Resigned'];
      default: return ['Pending', 'No Response', 'ReSchedule'];
    }
  }, [STAGES]);

  // Load recruiters list using server action (bypasses RLS) with SWR cache
  const loadRecruiters = useCallback(async () => {
    try {
      const data = await getRecruitersList(userCompany);
      if (Array.isArray(data) && data.length > 0) {
        setRecruitersList(data);
        writeLocalCache(RECRUITER_CACHE_KEYS.recruiters(userCompany), data);
      }
    } catch (e) {
      console.error('Failed to load recruiters list:', e);
    }
  }, [userCompany]);

  const fetchDepartments = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('departments')
        .select('name')
        .order('name', { ascending: true });
      if (!error && data && data.length > 0) {
        const names = data.map(d => d.name);
        setDepartments(names);
        writeLocalCache(RECRUITER_CACHE_KEYS.departments, names);
      } else {
        setDepartments(DEFAULT_DEPARTMENTS);
      }
    } catch (e) {
      console.error('Error fetching departments:', e);
      setDepartments(DEFAULT_DEPARTMENTS);
    }
  }, [supabase]);

  useEffect(() => {
    if (!viewerId || navigator.onLine === false) return;
    Promise.resolve().then(() => {
      loadRecruiters();
      fetchDepartments();
    });
    const channel = supabase.channel('recruiter_departments_changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'departments' }, fetchDepartments)
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [viewerId, supabase, loadRecruiters, fetchDepartments]);

  // Handle Position Creation
  const handleCreatePosition = async (e) => {
    e.preventDefault();
    if (!newPosition.title || !newPosition.department) return;

    try {

      const selectedBranchCode = newPosition.branch_code || (adminCompanyFilter !== 'All' ? adminCompanyFilter : (availableBranches[0]?.code || 'TNT00002-B0002'));

      const res = await savePosition({
        ...newPosition,
        branch_code: selectedBranchCode,
        deadline_date: newPosition.deadline_date || null,
        salary_min: newPosition.salary_min ? parseInt(newPosition.salary_min) : null,
        salary_max: newPosition.salary_max ? parseInt(newPosition.salary_max) : null,
        status: selectedStage === 'S01' ? 'S01' : 'S00'
      });

      if (!res.success) throw new Error(res.error);
      setNewPosition({ 
        title: '', 
        department: '', 
        branch_code: selectedBranchCode, 
        openings: 1, 
        jd_text: '', 
        deadline_date: '', 
        interviewer_name: '', 
        recruiter_assigned: 'All', 
        salary_min: '', 
        salary_max: '',
        job_type: 'Full Time (Permanent)',
        vacancy_reason: 'New Position',
        experience_required: 'Any Experience',
        min_qualification: 'Any Qualification (No Minimum Bar)',
        urgency: '🟡 Medium Priority',
        work_mode: 'On-Site (Plant / Office)',
        shift_type: 'General Shift (Day)',
        gender_preference: 'No Preference (Any)',
        key_skills: ''
      });
      setIsPositionModalOpen(false);
      loadData();
    } catch (err) {
      alert("Error creating position: " + err.message);
    }
  };

  // Handle Claim Position (S00 'All' positions can be claimed by any recruiter)
  const handleClaimPosition = async (positionId) => {
    try {
      const claimant = userName || 'Recruiter';
      const res = await savePosition({
        id: positionId,
        recruiter_assigned: claimant
      });

      if (!res.success) throw new Error(res.error);
      loadData();
    } catch (err) {
      alert('Error claiming position: ' + err.message);
    }
  };

  // Handle Release Position back to Open Pool with mandatory reason
  const handleReleasePosition = async (positionId, reason) => {
    try {
      const res = await submitChange('position:release', { id: positionId, reason });
      if (!res.success) throw new Error(res.error);
      await loadData();
    } catch (err) {
      alert('Error releasing position: ' + err.message);
    }
  };

  // Open Candidate Modal with Pre-Selected Position
  const handleOpenAddCandidateForPosition = (pos) => {
    setNewCandidate(prev => ({
      ...prev,
      position_id: pos.id
    }));
    setIsCandidateModalOpen(true);
  };

  // Handle Admin Stage Override
  const handleConfirmAdminStageOverride = async () => {
    if (!stageChangeCandidate || !targetStageOverride) return;
    if (!stageOverrideReason.trim()) {
      alert('Mandatory Reason Required: Please enter the reason for overriding candidate stage.');
      return;
    }
    setIsOverridingStage(true);
    try {
      const defaultStatus = getStatusOptions(targetStageOverride)[0];
      const res = await submitChange('candidate:override', {
        id: stageChangeCandidate.id,
        current_stage: targetStageOverride,
        candidate_status: defaultStatus,
        reason: stageOverrideReason.trim()
      });
      if (!res.success) throw new Error(res.error);
      setIsStageChangeModalOpen(false);
      setStageChangeCandidate(null);
      setStageOverrideReason('');
      await loadData();
    } catch (err) {
      alert('Error changing candidate stage: ' + err.message);
    } finally {
      setIsOverridingStage(false);
    }
  };

  // Open Edit Position Modal
  const handleOpenEditPosition = (pos) => {
    setEditingPosition(pos);
    setEditPositionForm({
      title: pos.title || '',
      department: pos.department || '',
      branch_code: pos.branch_code || pos.workspace_branch_code || '',
      openings: pos.openings || 1,
      jd_text: pos.jd_text || '',
      deadline_date: pos.deadline_date ? String(pos.deadline_date).split('T')[0] : '',
      interviewer_name: pos.interviewer_name || '',
      recruiter_assigned: pos.recruiter_assigned || 'All',
      salary_min: pos.salary_min !== null && pos.salary_min !== undefined ? pos.salary_min.toString() : '',
      salary_max: pos.salary_max !== null && pos.salary_max !== undefined ? pos.salary_max.toString() : '',
      job_type: pos.job_type || 'Full Time (Permanent)',
      vacancy_reason: pos.vacancy_reason || 'New Position',
      experience_required: pos.experience_required || 'Any Experience',
      min_qualification: pos.min_qualification || 'Any Qualification (No Minimum Bar)',
      urgency: pos.urgency || '🟡 Medium Priority',
      work_mode: pos.work_mode || 'On-Site (Plant / Office)',
      shift_type: pos.shift_type || 'General Shift (Day)',
      gender_preference: pos.gender_preference || 'No Preference (Any)',
      key_skills: pos.key_skills || '',
      posting_status: pos.posting_status || 'Draft',
      posting_sources: Array.isArray(pos.posting_sources) ? [...pos.posting_sources] : []
    });
  };

  // Save Edited Position
  const handleSaveEditPosition = async (e) => {
    e.preventDefault();
    if (!editPositionForm.title || !editPositionForm.department) return;
    setSavingEditPos(true);
    try {
      const res = await savePosition({
        id: editingPosition.id,
        ...editPositionForm,
        deadline_date: editPositionForm.deadline_date || null,
        salary_min: editPositionForm.salary_min ? parseInt(editPositionForm.salary_min, 10) : null,
        salary_max: editPositionForm.salary_max ? parseInt(editPositionForm.salary_max, 10) : null
      });

      if (!res.success) throw new Error(res.error);
      setEditingPosition(null);
      loadData();
    } catch (err) {
      alert('Error saving position: ' + err.message);
    } finally {
      setSavingEditPos(false);
    }
  };

  // Handle Candidate Registration
  const handleCreateCandidate = async (e) => {
    e.preventDefault();
    if (!newCandidate.name || !newCandidate.position_id) {
      alert('Please enter candidate name and select target job position.');
      return;
    }

    setIsRegisteringCandidate(true);
    try {

      const res = await saveCandidate({
        ...newCandidate,
        current_salary: newCandidate.current_salary ? parseInt(newCandidate.current_salary, 10) : null,
        expected_salary_min: newCandidate.expected_salary_min ? parseInt(newCandidate.expected_salary_min, 10) : null,
        expected_salary_max: newCandidate.expected_salary_max ? parseInt(newCandidate.expected_salary_max, 10) : null
      });

      if (!res.success) throw new Error(res.error);

      

      setNewCandidate({ 
        name: '', 
        email: '', 
        phone: '', 
        alternate_phone: '',
        position_id: '', 
        current_city: '',
        total_experience: '',
        highest_qualification: '',
        current_salary: '',
        expected_salary_min: '', 
        expected_salary_max: '',
        notice_period: '',
        cover_note: '',
        resume_url: '' 
      });
      setIsCandidateModalOpen(false);
      loadData();
    } catch (err) {
      alert("Error creating candidate: " + err.message);
    } finally {
      setIsRegisteringCandidate(false);
    }
  };

  // Update Candidate Stage from table dropdown
  const handleUpdateCandidateStage = async (candidateId, newStage) => {
    try {
      const cand = candidates.find(c => c.id === candidateId);
      const currentStage = cand?.current_stage || 'S02';
      const isDemotion = getStageNumber(newStage) < getStageNumber(currentStage);

      if (isDemotion && !canDecreaseStage) {
        alert(`Stage Demotion Restricted: Only Manager, Admin, or users with 'Demote / Decrease Recruiter Stage Power' can revert a candidate from ${currentStage} back to ${newStage}.`);
        return;
      }

      if (newStage === 'S00' || newStage === 'S01') {
        alert("Invalid Stage: Candidates cannot be placed in S00 or S01 (Job Positions only). Candidate pipeline starts at S02.");
        return;
      }

      const defaultStatus = getStatusOptions(newStage)[0];

      const res = await saveCandidate({
        id: candidateId,
        current_stage: newStage,
        candidate_status: defaultStatus
      }, { candidateId, note: `Stage changed to ${newStage} (Status reset to ${defaultStatus})` });

      if (!res.success) throw new Error(res.error);

      loadData();
    } catch (e) {
      alert("Error updating stage: " + e.message);
    }
  };

  // Update Candidate Status (with audit logging)
  const handleUpdateCandidateStatus = async (candidateId, newStatus) => {
    try {
      const targetCand = candidates.find(c => c.id === candidateId);
      const res = await saveCandidate({
        id: candidateId,
        candidate_status: newStatus
      }, { candidateId, note: `Status set to ${newStatus} in stage ${targetCand?.current_stage || 'S02'}` });

      if (!res.success) throw new Error(res.error);

      loadData();
    } catch (e) {
      alert("Error updating status: " + e.message);
    }
  };


  // Toggle Position Status
  const handleTogglePositionStatus = async (positionId, currentStatus) => {
    const nextStatus = currentStatus === 'S00' ? 'S01' : 'S00';
    try {
      const res = await savePosition({
        id: positionId,
        status: nextStatus
      });

      if (!res.success) throw new Error(res.error);
      loadData();
    } catch (e) {
      alert("Error updating position status: " + e.message);
    }
  };

  // Dashboard Overview Stats & Openings
  const s00Positions = useMemo(() => positions.filter(p => p.status === 'S00'), [positions]);
  const s01Positions = useMemo(() => positions.filter(p => p.status === 'S01'), [positions]);
  const s00Openings = useMemo(() => s00Positions.reduce((sum, p) => sum + (parseInt(p.openings, 10) || 1), 0), [s00Positions]);
  const s01Openings = useMemo(() => s01Positions.reduce((sum, p) => sum + (parseInt(p.openings, 10) || 1), 0), [s01Positions]);
  const s09Candidates = useMemo(() => candidates.filter(c => c.current_stage === 'S09'), [candidates]);

  // Pool of candidates in the active stage for baseline count
  const stageCandidatesPool = useMemo(() => {
    return candidates.filter(c => {
      if (!canAccessStage(c.current_stage)) return false;
      if (selectedStage === 'all_stages') return true;
      return c.current_stage === selectedStage;
    });
  }, [candidates, selectedStage, recruiterAccess, isAdmin]);

  // Pool of positions in the active stage for baseline count
  const stagePositionsPool = useMemo(() => {
    if (!canAccessStage(selectedStage)) return [];
    return positions.filter(pos => !pos.restricted_position && pos.status === selectedStage);
  }, [positions, selectedStage, recruiterAccess, isAdmin]);

  // Dynamic filter options for Candidates view (All Stages & S02-S12)
  const candFilterOptions = useMemo(() => {
    const deptSet = new Set();
    const interviewerSet = new Set();
    const citySet = new Set();
    const noticeSet = new Set(NOTICE_PERIOD_OPTIONS);

    positions.forEach(p => {
      if (p.department) deptSet.add(p.department);
    });

    stageCandidatesPool.forEach(c => {
      const pos = positions.find(p => p.id === c.position_id) || c.recruitment_positions;
      if (pos?.department) deptSet.add(pos.department);
      if (c.interviewer_name && c.interviewer_name.trim()) interviewerSet.add(c.interviewer_name.trim());

      let prof = (c.applicant_profile && typeof c.applicant_profile === 'object') ? c.applicant_profile : null;
      if (!prof && c.joining_details) {
        try {
          const parsed = typeof c.joining_details === 'string' ? JSON.parse(c.joining_details) : c.joining_details;
          prof = parsed?.applicant_profile || null;
        } catch (_) {}
      }
      const city = (prof?.current_city || c.current_city || '').trim();
      const notice = (prof?.notice_period || c.notice_period || '').trim();
      if (city) citySet.add(city);
      if (notice) noticeSet.add(notice);
    });

    const targetStages = selectedStage === 'all_stages'
      ? (selectedAllStagesPillFilter !== 'All'
          ? CANDIDATE_STAGES.filter(st => st.id === selectedAllStagesPillFilter)
          : CANDIDATE_STAGES)
      : CANDIDATE_STAGES.filter(st => st.id === selectedStage);

    const knownStageIds = new Set(CANDIDATE_STAGES.map(st => st.id));
    const statusGroups = targetStages.map(st => {
      const optsSet = new Set(getStatusOptions(st.id));
      const stageCands = stageCandidatesPool.filter(c => (c.current_stage || 'S02') === st.id);
      stageCands.forEach(c => {
        if (c.candidate_status) optsSet.add(c.candidate_status);
      });
      const rawName = (st.label || st.name || st.id).replace(/^S\d+\s*[—–-]\s*/, '').trim();
      const stageLabel = rawName && rawName !== st.id ? `${st.id} — ${rawName}` : st.id;
      const items = Array.from(optsSet).map(label => ({
        label,
        value: selectedStage === 'all_stages' ? `${st.id}::${label}` : label,
        count: stageCands.filter(c => c.candidate_status === label).length
      }));
      return {
        stageId: st.id,
        stageLabel,
        items
      };
    });

    if (selectedStage === 'all_stages' && selectedAllStagesPillFilter === 'All') {
      const otherCands = stageCandidatesPool.filter(c => !knownStageIds.has(c.current_stage || 'S02'));
      if (otherCands.length > 0) {
        const otherSet = new Set(otherCands.map(c => c.candidate_status).filter(Boolean));
        if (otherSet.size > 0) {
          statusGroups.push({
            stageId: 'Other',
            stageLabel: 'Other / Custom Stages',
            items: Array.from(otherSet).map(label => ({
              label,
              value: label,
              count: otherCands.filter(c => c.candidate_status === label).length
            }))
          });
        }
      }
    }

    const noRespReasonSet = new Set([
      'Call Not Picked / Ringing',
      'Switched Off',
      'Call Busy / Disconnected',
      'Number Unreachable / Network Issue',
      'Invalid / Wrong Number',
      'WhatsApp Sent — Awaiting Reply',
      'Call Later / Busy Right Now'
    ]);
    stageCandidatesPool.forEach(c => {
      try {
        const parsed = typeof c.joining_details === 'string' ? JSON.parse(c.joining_details) : c.joining_details;
        const sr = (parsed?.no_response_details?.substatus || '').trim();
        if (sr) noRespReasonSet.add(sr);
      } catch (_) {}
    });

    return {
      departments: Array.from(deptSet).sort((a, b) => a.localeCompare(b)),
      interviewers: Array.from(interviewerSet).sort((a, b) => a.localeCompare(b)),
      cities: Array.from(citySet).sort((a, b) => a.localeCompare(b)),
      notices: Array.from(noticeSet),
      noResponseReasons: Array.from(noRespReasonSet),
      statusGroups
    };
  }, [positions, stageCandidatesPool, selectedStage, selectedAllStagesPillFilter, CANDIDATE_STAGES, getStatusOptions]);

  // Filtered Candidates — respects stage-wise access, search, position, status, recruiter, all-stages pill & extended filters
  const filteredCandidates = useMemo(() => {
    const startMs = (candDatePreset !== 'all' && candStartDate)
      ? new Date(`${candStartDate}T00:00:00+05:30`).getTime()
      : null;
    const endMs = (candDatePreset !== 'all' && candEndDate)
      ? new Date(`${candEndDate}T23:59:59+05:30`).getTime()
      : null;
    const salMinNum = candSalaryMinFilter !== '' && !Number.isNaN(Number(candSalaryMinFilter))
      ? Number(candSalaryMinFilter)
      : null;
    const salMaxNum = candSalaryMaxFilter !== '' && !Number.isNaN(Number(candSalaryMaxFilter))
      ? Number(candSalaryMaxFilter)
      : null;

    return candidates.filter(c => {
      // Stage access gate: user must have access to this candidate's stage
      if (!canAccessStage(c.current_stage)) return false;

      let matchesStage = false;
      if (selectedStage === 'all_stages') {
        matchesStage = selectedAllStagesPillFilter === 'All' || c.current_stage === selectedAllStagesPillFilter;
      } else {
        matchesStage = c.current_stage === selectedStage;
      }
      if (!matchesStage) return false;

      const parentPos = positions.find(p => p.id === c.position_id) || c.recruitment_positions;
      let prof = (c.applicant_profile && typeof c.applicant_profile === 'object') ? c.applicant_profile : null;
      if (!prof && c.joining_details) {
        try {
          const parsed = typeof c.joining_details === 'string' ? JSON.parse(c.joining_details) : c.joining_details;
          prof = parsed?.applicant_profile || null;
        } catch (_) {}
      }
      const candCity = (prof?.current_city || c.current_city || '').trim();
      const candNotice = (prof?.notice_period || c.notice_period || '').trim();
      
      const cleanSearch = searchTerm.toLowerCase().trim();
      const posCode = c.position_id ? `POS-${c.position_id.substring(0, 8).toUpperCase()}` : '';
      const posTitle = parentPos?.title || '';
      const posDept = parentPos?.department || '';

      const matchesSearch = !cleanSearch ||
        (c.name || '').toLowerCase().includes(cleanSearch) ||
        (c.email || '').toLowerCase().includes(cleanSearch) ||
        (c.phone || '').includes(cleanSearch) ||
        posTitle.toLowerCase().includes(cleanSearch) ||
        posDept.toLowerCase().includes(cleanSearch) ||
        posCode.toLowerCase().includes(cleanSearch) ||
        (c.candidate_code || '').toLowerCase().includes(cleanSearch) ||
        candCity.toLowerCase().includes(cleanSearch) ||
        (c.interviewer_name || '').toLowerCase().includes(cleanSearch) ||
        (c.salary_negotiation_details || '').toLowerCase().includes(cleanSearch);
      if (!matchesSearch) return false;
      
      const matchesPosition = 
        selectedPositionFilter === 'All' || c.position_id === selectedPositionFilter;
      if (!matchesPosition) return false;

      let matchesStatus = true;
      if (selectedStatusFilter && selectedStatusFilter !== 'All') {
        const sepIdx = selectedStatusFilter.indexOf('::');
        if (sepIdx !== -1) {
          const stId = selectedStatusFilter.slice(0, sepIdx);
          const stLabel = selectedStatusFilter.slice(sepIdx + 2);
          matchesStatus = (c.current_stage || 'S02') === stId && c.candidate_status === stLabel;
        } else {
          matchesStatus = c.candidate_status === selectedStatusFilter;
        }
      }
      if (!matchesStatus) return false;

      if (selectedRecruiterFilter && selectedRecruiterFilter !== 'All') {
        const filterLower = selectedRecruiterFilter.toLowerCase();
        const recTarget = (parentPos?.recruiter_assigned || c.recruiter_assigned || c.created_by || '').toLowerCase();
        if (!recTarget.includes(filterLower)) return false;
      }

      if (startMs !== null || endMs !== null) {
        const createdMs = c.created_at ? new Date(c.created_at).getTime() : 0;
        if (startMs !== null && createdMs < startMs) return false;
        if (endMs !== null && createdMs > endMs) return false;
      }

      if (candDelayFilter !== 'All') {
        if (isTerminalCandidateStatus(c.candidate_status)) return false;
        const cCreated = c.created_at ? new Date(c.created_at) : null;
        const sObj = STAGES.find(s => s.id === (c.current_stage || 'S02'));
        const tat = sObj?.tat_hours || 24;
        const planned = cCreated ? new Date(cCreated.getTime() + tat * 3600000) : null;
        const actualForSla = c.current_stage === 'S09'
          ? (c.actual_joining_date ? new Date(`${c.actual_joining_date}T23:59:59+05:30`) : new Date(c.updated_at || c.created_at))
          : null;
        const slaInfo = getSlaDelayInfo(planned, actualForSla);
        if (candDelayFilter === 'delayed' && !slaInfo.isDelayed) return false;
        if (candDelayFilter === 'on_track' && slaInfo.isDelayed) return false;
      }

      if (candFollowupFilter !== 'All' || candNoRespReasonFilter !== 'All') {
        let parsedJd = null;
        if (c.joining_details) {
          try {
            parsedJd = typeof c.joining_details === 'string' ? JSON.parse(c.joining_details) : c.joining_details;
          } catch (_) {}
        }
        const nrObj = parsedJd?.no_response_details || null;
        const rsObj = parsedJd?.reschedule_details || null;

        if (candNoRespReasonFilter !== 'All') {
          if (c.candidate_status !== 'No Response') return false;
          const reason = (nrObj?.substatus || 'Call Not Picked / Ringing').trim();
          if (reason.toLowerCase() !== candNoRespReasonFilter.toLowerCase()) return false;
        }

        if (candFollowupFilter !== 'All') {
          const cbRaw = c.candidate_status === 'No Response'
            ? nrObj?.next_callback_at
            : (c.candidate_status === 'ReSchedule' ? rsObj?.reschedule_date : '');
          if (candFollowupFilter === 'none') {
            if (cbRaw) return false;
          } else {
            if (!cbRaw) return false;
            const cbTime = new Date(cbRaw).getTime();
            if (isNaN(cbTime)) return false;
            const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
            const startToday = new Date(`${todayStr}T00:00:00+05:30`).getTime();
            const endToday = new Date(`${todayStr}T23:59:59+05:30`).getTime();
            if (candFollowupFilter === 'today' && (cbTime < startToday || cbTime > endToday)) return false;
            if (candFollowupFilter === 'overdue' && cbTime >= startToday) return false;
            if (candFollowupFilter === 'upcoming' && cbTime <= endToday) return false;
          }
        }
      }

      if (candDeptFilter !== 'All' && posDept !== candDeptFilter) return false;

      if (candBranchFilter !== 'All') {
        const bVal = String(parentPos?.branch_code || parentPos?.workspace_branch_code || parentPos?.company || c.branch_code || c.workspace_branch_code || '').toLowerCase();
        if (!bVal || !bVal.includes(String(candBranchFilter).toLowerCase())) return false;
      }

      if (candResumeFilter === 'has' && !c.resume_url) return false;
      if (candResumeFilter === 'none' && c.resume_url) return false;

      if (candInterviewerFilter !== 'All') {
        const iv = (c.interviewer_name || '').trim();
        if (candInterviewerFilter === 'unassigned') {
          if (iv) return false;
        } else if (iv.toLowerCase() !== candInterviewerFilter.toLowerCase()) {
          return false;
        }
      }

      if (salMinNum !== null || salMaxNum !== null) {
        const cMin = c.expected_salary_min != null && c.expected_salary_min !== '' ? Number(c.expected_salary_min) : null;
        const cMax = c.expected_salary_max != null && c.expected_salary_max !== '' ? Number(c.expected_salary_max) : null;
        if (cMin === null && cMax === null) return false;
        const effMin = cMin !== null ? cMin : cMax;
        const effMax = cMax !== null ? cMax : cMin;
        if (salMinNum !== null && effMax < salMinNum) return false;
        if (salMaxNum !== null && effMin > salMaxNum) return false;
      }

      if (candCityFilter !== 'All' && candCity.toLowerCase() !== candCityFilter.toLowerCase()) return false;
      if (candNoticeFilter !== 'All' && candNotice.toLowerCase() !== candNoticeFilter.toLowerCase()) return false;

      const activeRuleEntries = Object.entries(candMultiFilterRules || {}).filter(
        ([, rule]) => rule && rule.value !== undefined && String(rule.value).trim() !== ''
      );
      if (activeRuleEntries.length > 0) {
        const evalRule = ([fieldKey, rule]) => {
          const target = String(rule.value || '').trim().toLowerCase();
          const cond = rule.condition || 'contains';
          let rawVal = '';
          if (fieldKey === 'candidate_code') rawVal = c.candidate_code || '';
          else if (fieldKey === 'name') rawVal = c.name || '';
          else if (fieldKey === 'phone') rawVal = cleanPhoneDisplay(c.phone || '');
          else if (fieldKey === 'email') rawVal = c.email || '';
          else if (fieldKey === 'position') rawVal = parentPos?.title || c.recruitment_positions?.title || '';
          else if (fieldKey === 'department') rawVal = posDept || '';
          else if (fieldKey === 'stage') rawVal = c.current_stage || 'S02';
          else if (fieldKey === 'status') rawVal = c.candidate_status || '';
          else if (fieldKey === 'interviewer') rawVal = c.interviewer_name || '';
          else if (fieldKey === 'last_remark') rawVal = latestRemarksByCandidate[c.id]?.text || '';
          else if (fieldKey === 'delay_status') {
            if (isTerminalCandidateStatus(c.candidate_status)) {
              rawVal = 'Closed';
            } else {
              const cCreated = c.created_at ? new Date(c.created_at) : null;
              const sObj = STAGES.find(s => s.id === (c.current_stage || 'S02'));
              const planned = cCreated ? new Date(cCreated.getTime() + (sObj?.tat_hours || 24) * 3600000) : null;
              const actualForSla = c.current_stage === 'S09'
                ? (c.actual_joining_date ? new Date(`${c.actual_joining_date}T23:59:59+05:30`) : new Date(c.updated_at || c.created_at))
                : null;
              rawVal = getSlaDelayInfo(planned, actualForSla).isDelayed ? 'Delayed' : 'On Track';
            }
          } else if (fieldKey === 'city') rawVal = candCity || '';
          else if (fieldKey === 'notice_period') rawVal = candNotice || '';
          else if (fieldKey === 'recruiter') rawVal = parentPos?.recruiter_assigned || '';
          else if (fieldKey === 'expected_salary') {
            rawVal = [c.expected_salary_min, c.expected_salary_max].filter(v => v != null && v !== '').join(' - ');
          } else if (fieldKey === 'date_applied') {
            rawVal = c.created_at ? formatDDMMYYYY(c.created_at) : '';
          }
          const haystack = String(rawVal || '').trim().toLowerCase();
          if (cond === 'equal') return haystack === target;
          if (cond === 'not_equal') return haystack !== target;
          if (cond === 'start_with') return haystack.startsWith(target);
          return haystack.includes(target);
        };
        const matched = candMultiFilterCondition === 'OR'
          ? activeRuleEntries.some(evalRule)
          : activeRuleEntries.every(evalRule);
        if (!matched) return false;
      }

      return true;
    });
  }, [
    candidates, selectedStage, searchTerm, selectedPositionFilter, selectedStatusFilter, selectedRecruiterFilter,
    selectedAllStagesPillFilter, positions, recruiterAccess, isAdmin,
    candDatePreset, candStartDate, candEndDate, candDelayFilter, candDeptFilter, candBranchFilter,
    candResumeFilter, candInterviewerFilter, candSalaryMinFilter, candSalaryMaxFilter, candCityFilter, candNoticeFilter,
    candFollowupFilter, candNoRespReasonFilter, candMultiFilterRules, candMultiFilterCondition, latestRemarksByCandidate
  ]);

  // Filtered Positions — respects stage-wise access, search, position, recruiter, urgency/status
  const filteredPositions = useMemo(() => {
    if (!canAccessStage(selectedStage)) return [];
    let list = positions.filter(pos => pos.status === selectedStage);

    const cleanSearch = searchTerm.toLowerCase().trim();
    if (cleanSearch) {
      list = list.filter(pos => {
        const posCode = pos.id ? `POS-${pos.id.substring(0, 8).toUpperCase()}` : '';
        return (
          (pos.title || '').toLowerCase().includes(cleanSearch) ||
          (pos.department || '').toLowerCase().includes(cleanSearch) ||
          posCode.toLowerCase().includes(cleanSearch) ||
          (pos.recruiter_assigned || '').toLowerCase().includes(cleanSearch) ||
          (pos.branch_code || '').toLowerCase().includes(cleanSearch)
        );
      });
    }

    if (selectedPositionFilter && selectedPositionFilter !== 'All') {
      list = list.filter(pos => pos.id === selectedPositionFilter);
    }

    if (selectedRecruiterFilter && selectedRecruiterFilter !== 'All') {
      const filterLower = selectedRecruiterFilter.toLowerCase();
      list = list.filter(pos => (pos.recruiter_assigned || '').toLowerCase().includes(filterLower));
    }

    if (selectedStatusFilter && selectedStatusFilter !== 'All') {
      list = list.filter(pos => {
        if (selectedStatusFilter === 'Assigned') return Boolean(pos.recruiter_assigned && pos.recruiter_assigned !== 'All');
        if (selectedStatusFilter === 'Unassigned') return !pos.recruiter_assigned || pos.recruiter_assigned === 'All';

        if (selectedStage === 'S01') {
          const posJoinedCount = candidates.filter(c => c.position_id === pos.id && (c.current_stage === 'S09' || c.current_stage >= 'S09')).length;
          const posOpenings = parseInt(pos.openings, 10) || 1;
          const isAutoClosed = posJoinedCount >= posOpenings;
          const effectiveStatus = isAutoClosed ? 'Closed' : (pos.posting_status || 'Draft');

          if (['Draft', 'Posted', 'Paused', 'Closed'].includes(selectedStatusFilter)) {
            return effectiveStatus === selectedStatusFilter;
          }
        }

        return (pos.urgency || '') === selectedStatusFilter;
      });
    }

    return list;
  }, [positions, candidates, selectedStage, searchTerm, selectedPositionFilter, selectedRecruiterFilter, selectedStatusFilter, recruiterAccess, isAdmin]);

  const candMoreFilterCount = (
    (candDeptFilter !== 'All' ? 1 : 0) +
    (candBranchFilter !== 'All' ? 1 : 0) +
    (candResumeFilter !== 'All' ? 1 : 0) +
    (candInterviewerFilter !== 'All' ? 1 : 0) +
    ((candSalaryMinFilter !== '' || candSalaryMaxFilter !== '') ? 1 : 0) +
    (candCityFilter !== 'All' ? 1 : 0) +
    (candNoticeFilter !== 'All' ? 1 : 0) +
    (candFollowupFilter !== 'All' ? 1 : 0) +
    (candNoRespReasonFilter !== 'All' ? 1 : 0)
  );

  const getCandMultiFilterUniqueValues = useCallback((fieldKey) => {
    const vals = new Set();
    candidates.forEach(c => {
      const parentPos = positions.find(p => p.id === c.position_id) || c.recruitment_positions || null;
      let v = '';
      if (fieldKey === 'stage') v = c.current_stage || '';
      else if (fieldKey === 'status') v = c.candidate_status || '';
      else if (fieldKey === 'department') v = parentPos?.department || '';
      else if (fieldKey === 'position') v = parentPos?.title || '';
      else if (fieldKey === 'interviewer') v = c.interviewer_name || '';
      else if (fieldKey === 'delay_status') {
        if (isTerminalCandidateStatus(c.candidate_status)) v = 'Closed';
        else {
          const cCreated = c.created_at ? new Date(c.created_at) : null;
          const sObj = STAGES.find(s => s.id === (c.current_stage || 'S02'));
          const planned = cCreated ? new Date(cCreated.getTime() + (sObj?.tat_hours || 24) * 3600000) : null;
          const actualForSla = c.current_stage === 'S09'
            ? (c.actual_joining_date ? new Date(`${c.actual_joining_date}T23:59:59+05:30`) : new Date(c.updated_at || c.created_at))
            : null;
          v = getSlaDelayInfo(planned, actualForSla).isDelayed ? 'Delayed' : 'On Track';
        }
      } else if (fieldKey === 'city') v = c.current_city || '';
      else if (fieldKey === 'notice_period') v = c.notice_period || '';
      else if (fieldKey === 'recruiter') v = parentPos?.recruiter_assigned || '';
      if (v && String(v).trim()) vals.add(String(v).trim());
    });
    return [...vals].sort((a, b) => a.localeCompare(b));
  }, [candidates, positions, STAGES]);

  const candInlineFilterCount = (
    (selectedPositionFilter !== 'All' ? 1 : 0) +
    (selectedRecruiterFilter !== 'All' ? 1 : 0) +
    (selectedStatusFilter !== 'All' ? 1 : 0) +
    (candDelayFilter !== 'All' ? 1 : 0) +
    (candDatePreset !== 'all' ? 1 : 0) +
    candMultiFilterCount
  );

  const isAnyCandidateFilterActive = Boolean(
    searchTerm ||
    candInlineFilterCount > 0 ||
    candMoreFilterCount > 0 ||
    selectedAllStagesPillFilter !== 'All'
  );

  const handleClearCandidateFilters = useCallback(() => {
    setSearchTerm('');
    setSelectedPositionFilter('All');
    setSelectedStatusFilter('All');
    setSelectedRecruiterFilter('All');
    setSelectedAllStagesPillFilter('All');
    setCandDatePreset('all');
    setCandStartDate('');
    setCandEndDate('');
    setCandDelayFilter('All');
    setCandDeptFilter('All');
    setCandBranchFilter('All');
    setCandResumeFilter('All');
    setCandInterviewerFilter('All');
    setCandSalaryMinFilter('');
    setCandSalaryMaxFilter('');
    setCandCityFilter('All');
    setCandNoticeFilter('All');
    setCandFollowupFilter('All');
    setCandNoRespReasonFilter('All');
    setCandMultiFilterRules({});
    setCandMultiFilterCondition('AND');
  }, []);

  // S00 & S01 Paginated Positions (Page Navigation Rules)
  const validPositionPage = useMemo(() => {
    const size = (pageSize === 100000 || pageSize === 'All') ? (filteredPositions.length || 1) : (Number(pageSize) || 15);
    const maxPage = Math.max(1, Math.ceil(filteredPositions.length / size));
    return Math.min(Math.max(1, currentPage), maxPage);
  }, [filteredPositions.length, currentPage, pageSize]);

  const paginatedPositions = useMemo(() => {
    if (pageSize === 100000 || pageSize === 'All') return filteredPositions;
    const size = Number(pageSize) || 15;
    const startIndex = (validPositionPage - 1) * size;
    return filteredPositions.slice(startIndex, startIndex + size);
  }, [filteredPositions, validPositionPage, pageSize]);

  // all_stages & S02-S12 Paginated Candidates (Page Navigation Rules)
  const validCandidatePage = useMemo(() => {
    const size = (pageSize === 100000 || pageSize === 'All') ? (filteredCandidates.length || 1) : (Number(pageSize) || 15);
    const maxPage = Math.max(1, Math.ceil(filteredCandidates.length / size));
    return Math.min(Math.max(1, currentPage), maxPage);
  }, [filteredCandidates.length, currentPage, pageSize]);

  const paginatedCandidates = useMemo(() => {
    if (pageSize === 100000 || pageSize === 'All') return filteredCandidates;
    const size = Number(pageSize) || 15;
    const startIndex = (validCandidatePage - 1) * size;
    return filteredCandidates.slice(startIndex, startIndex + size);
  }, [filteredCandidates, validCandidatePage, pageSize]);

  // Fetch latest remarks from recruitment_candidate_notes for visible candidates
  const paginatedCandIdsKey = useMemo(
    () => paginatedCandidates.map(c => c.id).filter(Boolean).join(','),
    [paginatedCandidates]
  );

  useEffect(() => {
    if (selectedStage === 'dashboard' || selectedStage === 'S00' || selectedStage === 'S01') return;
    if (!paginatedCandIdsKey) return;
    let active = true;
    const ids = paginatedCandIdsKey.split(',').filter(Boolean);
    getLatestCandidateRemarks(ids, recruiterScope).then(res => {
      if (!active) return;
      if (!res?.success) {
        if (process.env.NODE_ENV !== 'production') console.warn('getLatestCandidateRemarks:', res?.error);
        return;
      }
      setLatestRemarksByCandidate(prev => ({ ...prev, ...(res.remarksByCandidate || {}) }));
    }).catch((err) => {
      if (process.env.NODE_ENV !== 'production') console.warn('getLatestCandidateRemarks error:', err);
    });
    return () => { active = false; };
  }, [paginatedCandIdsKey, selectedStage, recruiterScope, remarksRefreshTick]);

  useEffect(() => {
    const onSync = () => setRemarksRefreshTick(t => t + 1);
    if (typeof window !== 'undefined') {
      window.addEventListener(RECRUITER_SYNC_EVENT, onSync);
      return () => window.removeEventListener(RECRUITER_SYNC_EVENT, onSync);
    }
    return undefined;
  }, []);

  // Dashboard Specific Filtered Positions (Strict IST)
  const dashFilteredPositions = useMemo(() => {
    let list = positions;
    if (dashBranchFilter && dashBranchFilter !== 'All') {
      list = list.filter(p => (p.branch_code || p.workspace_branch_code) === dashBranchFilter || (p.company && p.company === dashBranchFilter));
    }
    if (dashDeptFilter && dashDeptFilter !== 'All') {
      list = list.filter(p => (p.department || '') === dashDeptFilter);
    }
    if (dashRecruiterFilter && dashRecruiterFilter !== 'All') {
      const filterLower = dashRecruiterFilter.toLowerCase();
      const matchedRec = recruitersList.find(r => 
        (r.emp_name && r.emp_name.toLowerCase() === filterLower) ||
        (r.email && r.email.toLowerCase() === filterLower) ||
        (r.name && r.name.toLowerCase() === filterLower)
      );
      const emailLower = matchedRec?.email?.toLowerCase();
      const nameLower = (matchedRec?.emp_name || matchedRec?.name || '').toLowerCase();

      list = list.filter(p => {
        const target = (p.recruiter_assigned || p.created_by || '').toLowerCase();
        return target.includes(filterLower) || 
               (nameLower && target.includes(nameLower)) || 
               (emailLower && target.includes(emailLower));
      });
    }
    if (dashDatePreset !== 'all' && (dashStartDate || dashEndDate)) {
      const start = dashStartDate ? new Date(`${dashStartDate}T00:00:00+05:30`).getTime() : 0;
      const end = dashEndDate ? new Date(`${dashEndDate}T23:59:59+05:30`).getTime() : Infinity;
      list = list.filter(p => {
        const t = p.created_at ? new Date(p.created_at).getTime() : 0;
        return t >= start && t <= end;
      });
    }
    return list;
  }, [positions, dashBranchFilter, dashDeptFilter, dashRecruiterFilter, dashDatePreset, dashStartDate, dashEndDate, recruitersList]);

  // Dashboard Specific Filtered Candidates (Strict IST)
  const dashFilteredCandidates = useMemo(() => {
    let list = candidates;
    if (dashBranchFilter && dashBranchFilter !== 'All') {
      list = list.filter(c => (c.branch_code || c.workspace_branch_code) === dashBranchFilter || (c.company && c.company === dashBranchFilter));
    }
    if (dashDeptFilter && dashDeptFilter !== 'All') {
      list = list.filter(c => (c.recruitment_positions?.department || '') === dashDeptFilter);
    }
    if (dashPosFilter && dashPosFilter !== 'All') {
      list = list.filter(c => c.position_id === dashPosFilter);
    }
    if (dashRecruiterFilter && dashRecruiterFilter !== 'All') {
      const filterLower = dashRecruiterFilter.toLowerCase();
      const matchedRec = recruitersList.find(r => 
        (r.emp_name && r.emp_name.toLowerCase() === filterLower) ||
        (r.email && r.email.toLowerCase() === filterLower) ||
        (r.name && r.name.toLowerCase() === filterLower)
      );
      const emailLower = matchedRec?.email?.toLowerCase();
      const nameLower = (matchedRec?.emp_name || matchedRec?.name || '').toLowerCase();

      list = list.filter(c => {
        const p = positions.find(pos => pos.id === c.position_id);
        const target = (p?.recruiter_assigned || c.created_by || '').toLowerCase();
        return target.includes(filterLower) || 
               (nameLower && target.includes(nameLower)) || 
               (emailLower && target.includes(emailLower));
      });
    }
    if (dashDatePreset !== 'all' && (dashStartDate || dashEndDate)) {
      const start = dashStartDate ? new Date(`${dashStartDate}T00:00:00+05:30`).getTime() : 0;
      const end = dashEndDate ? new Date(`${dashEndDate}T23:59:59+05:30`).getTime() : Infinity;
      list = list.filter(c => {
        const t = c.created_at ? new Date(c.created_at).getTime() : 0;
        return t >= start && t <= end;
      });
    }
    if (dashStatusFilter && dashStatusFilter !== 'All') {
      if (dashStatusFilter === 'active_pipeline') {
        list = list.filter(c => c.current_stage >= 'S02' && c.current_stage <= 'S08');
      } else if (dashStatusFilter === 'delayed') {
        list = list.filter(c => {
          const cCreated = c.created_at ? new Date(c.created_at) : null;
          const sObj = STAGES.find(s => s.id === (c.current_stage || 'S02'));
          const tat = sObj?.tat_hours || 24;
          const planned = cCreated ? new Date(cCreated.getTime() + tat * 3600000) : null;
          const info = getSlaDelayInfo(planned, c.current_stage === 'S09' ? new Date(c.updated_at || c.created_at) : null);
          return info.isDelayed;
        });
      } else if (dashStatusFilter === 'rejected') {
        list = list.filter(c => {
          const s = (c.candidate_status || '').toLowerCase();
          return s.includes('reject') || s.includes('fail') || s.includes('drop') || s.includes('decline');
        });
      } else {
        list = list.filter(c => c.current_stage === dashStatusFilter);
      }
    }
    return list;
  }, [candidates, dashBranchFilter, dashDeptFilter, dashPosFilter, dashRecruiterFilter, dashDatePreset, dashStartDate, dashEndDate, dashStatusFilter, positions, STAGES, recruitersList]);

  // Dynamic S05 Stage Label
  const s05Stage = useMemo(() => STAGES.find(s => s.id === 'S05'), [STAGES]);
  const s05Name = s05Stage?.label || 'S05 — Final Confirmation';

  // Has Active Dash Filters
  const hasActiveDashFilters = useMemo(() => {
    return dashDatePreset !== 'all' ||
      dashBranchFilter !== 'All' ||
      dashDeptFilter !== 'All' ||
      dashPosFilter !== 'All' ||
      dashRecruiterFilter !== 'All' ||
      dashStatusFilter !== 'All';
  }, [dashDatePreset, dashBranchFilter, dashDeptFilter, dashPosFilter, dashRecruiterFilter, dashStatusFilter]);

  // Dashboard Metrics & Scoring Computations
  const dashStats = useMemo(() => {
    const s00Pos = dashFilteredPositions.filter(p => p.status === 'S00');
    const s01Pos = dashFilteredPositions.filter(p => p.status === 'S01');
    const s00Openings = s00Pos.reduce((acc, p) => acc + (p.openings || 1), 0);
    const s01Openings = s01Pos.reduce((acc, p) => acc + (p.openings || 1), 0);
    const activePipeline = dashFilteredCandidates.filter(c => c.current_stage >= 'S02' && c.current_stage <= 'S08');
    const joined = dashFilteredCandidates.filter(c => c.current_stage === 'S09');
    const totalApplicants = dashFilteredCandidates.length;

    const joinRatio = totalApplicants > 0 ? Math.round((joined.length / totalApplicants) * 100) : 0;

    // Interview Scoring Calculation
    const ratedCandidates = dashFilteredCandidates.filter(c => {
      const r = c.interview_rating || c.evaluation?.interview_rating;
      return r !== null && r !== undefined && r !== '' && !isNaN(parseFloat(r));
    });
    const avgInterviewRating = ratedCandidates.length > 0
      ? (ratedCandidates.reduce((acc, c) => acc + parseFloat(c.interview_rating || c.evaluation?.interview_rating), 0) / ratedCandidates.length).toFixed(1)
      : null;

    // Test Scoring Calculation
    const s04Plus = dashFilteredCandidates.filter(c => c.current_stage >= 'S04');
    const testPassedCount = s04Plus.filter(c => {
      const st = (c.candidate_status || '').toLowerCase();
      const tr = (c.test_results || c.technical_score || '').toLowerCase();
      return st.includes('pass') || st.includes('clear') || c.current_stage > 'S04' || tr.includes('pass') || (parseInt(tr) >= 50);
    }).length;
    const testPassRate = s04Plus.length > 0 ? Math.round((testPassedCount / s04Plus.length) * 100) : null;

    // SLA & TAT Health
    const slaInfoList = dashFilteredCandidates.map(c => {
      const cCreated = c.created_at ? new Date(c.created_at) : null;
      const sObj = STAGES.find(s => s.id === (c.current_stage || 'S02'));
      const tat = sObj?.tat_hours || 24;
      const planned = cCreated ? new Date(cCreated.getTime() + tat * 3600000) : null;
      return getSlaDelayInfo(planned, c.current_stage === 'S09' ? new Date(c.updated_at || c.created_at) : null);
    });
    const delayedCount = slaInfoList.filter(s => s.isDelayed).length;
    const onTrackCount = totalApplicants - delayedCount;
    const onTrackPct = totalApplicants > 0 ? Math.round((onTrackCount / totalApplicants) * 100) : 100;

    // Stage-wise Clearance Rates
    const s02Count = dashFilteredCandidates.filter(c => c.current_stage >= 'S02').length;
    const s03Count = dashFilteredCandidates.filter(c => c.current_stage >= 'S03').length;
    const s04Count = s04Plus.length;
    const s05Count = dashFilteredCandidates.filter(c => c.current_stage >= 'S05').length;
    const s06Count = dashFilteredCandidates.filter(c => c.current_stage >= 'S06').length;
    const s08Count = dashFilteredCandidates.filter(c => c.current_stage >= 'S08').length;

    const interviewClearRate = s03Count > 0 ? Math.round((dashFilteredCandidates.filter(c => c.current_stage >= 'S04' || (c.candidate_status || '').toLowerCase().includes('clear')).length / s03Count) * 100) : 0;
    const finalConfirmationRate = s05Count > 0 ? Math.round((dashFilteredCandidates.filter(c => c.current_stage >= 'S06' || c.ed_approval_status === 'Approved').length / s05Count) * 100) : 0;
    const loiAcceptRate = s08Count > 0 ? Math.round((joined.length / s08Count) * 100) : 0;

    // Top Evaluated Candidates
    const topCandidates = [...dashFilteredCandidates].sort((a, b) => {
      const scoreA = parseFloat(a.interview_rating || a.evaluation?.interview_rating || 0);
      const scoreB = parseFloat(b.interview_rating || b.evaluation?.interview_rating || 0);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    }).slice(0, 5);

    // Department Breakdown
    const deptMap = {};
    positions.forEach(p => {
      const d = p.department || 'General';
      if (!deptMap[d]) deptMap[d] = { openings: 0, candidates: 0, joined: 0 };
      deptMap[d].openings += (p.openings || 1);
    });
    candidates.forEach(c => {
      const d = c.recruitment_positions?.department || 'General';
      if (!deptMap[d]) deptMap[d] = { openings: 0, candidates: 0, joined: 0 };
      deptMap[d].candidates += 1;
      if (c.current_stage === 'S09') deptMap[d].joined += 1;
    });

    return {
      s00Pos, s01Pos, s00Openings, s01Openings,
      activePipeline, joined, totalApplicants, joinRatio,
      avgInterviewRating, testPassRate,
      delayedCount, onTrackCount, onTrackPct,
      interviewClearRate, finalConfirmationRate, loiAcceptRate,
      topCandidates, deptMap
    };
  }, [dashFilteredPositions, dashFilteredCandidates, positions, candidates, STAGES]);

  // Recruiter Performance & Workload Metrics (Direct Cards & Evaluation)
  const recruiterMetrics = useMemo(() => {
    const recMap = new Map();

    // 1. Seed with registered recruiters from recruitersList
    (recruitersList || []).forEach(r => {
      const key = (r.emp_name || r.name || r.email || '').trim().toLowerCase();
      if (!key) return;
      recMap.set(key, {
        key,
        name: r.emp_name || r.name || r.email || 'Recruiter',
        email: r.email || '',
        emp_id: r.emp_id || '',
        branch_code: r.branch_code || r.work_location_name || '',
        positionsCount: 0,
        openingsCount: 0,
        candidatesCount: 0,
        pipelineCount: 0,
        joinedCount: 0,
        delayedCount: 0,
        ratings: [],
        testPassedCount: 0,
        testTotalCount: 0,
        recommendedCount: 0,
        todayActionCount: 0
      });
    });

    // 2. Discover any additional assigned recruiters from positions
    positions.forEach(p => {
      const assigned = (p.recruiter_assigned || '').trim();
      if (assigned && assigned.toLowerCase() !== 'all' && assigned.toLowerCase() !== 'unassigned') {
        const key = assigned.toLowerCase();
        if (!recMap.has(key)) {
          recMap.set(key, {
            key,
            name: assigned,
            email: '',
            emp_id: '',
            branch_code: p.branch_code || '',
            positionsCount: 0,
            openingsCount: 0,
            candidatesCount: 0,
            pipelineCount: 0,
            joinedCount: 0,
            delayedCount: 0,
            ratings: [],
            testPassedCount: 0,
            testTotalCount: 0,
            recommendedCount: 0,
            todayActionCount: 0
          });
        }
      }
    });

    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

    // 3. Aggregate Positions per recruiter
    positions.forEach(p => {
      const assigned = (p.recruiter_assigned || '').trim().toLowerCase();
      if (!assigned || assigned === 'all' || assigned === 'unassigned') return;
      for (const [k, rec] of recMap.entries()) {
        if (k === assigned || rec.name.toLowerCase() === assigned || (rec.email && rec.email.toLowerCase() === assigned)) {
          rec.positionsCount += 1;
          rec.openingsCount += (parseInt(p.openings, 10) || 1);
        }
      }
    });

    // 4. Aggregate Candidates per recruiter
    candidates.forEach(c => {
      const pos = positions.find(p => p.id === c.position_id);
      const assigned = (pos?.recruiter_assigned || c.created_by || '').trim().toLowerCase();
      let matchedRec = null;

      for (const [k, rec] of recMap.entries()) {
        if (assigned && (k === assigned || rec.name.toLowerCase() === assigned || (rec.email && rec.email.toLowerCase() === assigned))) {
          matchedRec = rec;
          break;
        }
      }

      if (matchedRec) {
        matchedRec.candidatesCount += 1;
        if (c.current_stage >= 'S02' && c.current_stage <= 'S08') {
          matchedRec.pipelineCount += 1;
        }
        if (c.current_stage === 'S09') {
          matchedRec.joinedCount += 1;
        }

        // SLA
        const cCreated = c.created_at ? new Date(c.created_at) : null;
        const sObj = STAGES.find(s => s.id === (c.current_stage || 'S02'));
        const tat = sObj?.tat_hours || 24;
        const planned = cCreated ? new Date(cCreated.getTime() + tat * 3600000) : null;
        const sla = getSlaDelayInfo(planned, c.current_stage === 'S09' ? new Date(c.updated_at || c.created_at) : null);
        if (sla.isDelayed) matchedRec.delayedCount += 1;

        // Rating
        const r = c.interview_rating || c.evaluation?.interview_rating;
        if (r !== null && r !== undefined && r !== '' && !isNaN(parseFloat(r))) {
          matchedRec.ratings.push(parseFloat(r));
        }

        // Test
        if (c.current_stage >= 'S04') {
          matchedRec.testTotalCount += 1;
          const st = (c.candidate_status || '').toLowerCase();
          const tr = (c.test_results || c.technical_score || '').toLowerCase();
          if (st.includes('pass') || st.includes('clear') || c.current_stage > 'S04' || tr.includes('pass') || (parseInt(tr, 10) >= 50)) {
            matchedRec.testPassedCount += 1;
          }
        }

        // Recommendation
        const recTag = (c.evaluation_recommendation || c.evaluation?.recommendation || '').toLowerCase();
        if (recTag.includes('hire') || recTag.includes('strong')) {
          matchedRec.recommendedCount += 1;
        }

        // Today's action in IST
        const cUpdated = c.updated_at ? new Date(c.updated_at) : (c.created_at ? new Date(c.created_at) : null);
        if (cUpdated) {
          const cDateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(cUpdated);
          if (cDateStr === todayStr) {
            matchedRec.todayActionCount += 1;
          }
        }
      }
    });

    return Array.from(recMap.values()).map(r => {
      const avgRating = r.ratings.length > 0
        ? (r.ratings.reduce((a, b) => a + b, 0) / r.ratings.length).toFixed(1)
        : null;
      const testPassRate = r.testTotalCount > 0
        ? Math.round((r.testPassedCount / r.testTotalCount) * 100)
        : null;
      const joinRate = r.candidatesCount > 0
        ? Math.round((r.joinedCount / r.candidatesCount) * 100)
        : 0;
      const onTrackPct = r.candidatesCount > 0
        ? Math.round(((r.candidatesCount - r.delayedCount) / r.candidatesCount) * 100)
        : 100;

      let workloadLevel = 'Normal';
      let workloadColor = '#10b981';
      let workloadBg = '#dcfce7';
      if (r.pipelineCount > 8 || r.openingsCount > 10) {
        workloadLevel = 'High Workload';
        workloadColor = '#b45309';
        workloadBg = '#fef3c7';
      }
      if (r.pipelineCount > 15 || r.openingsCount > 20) {
        workloadLevel = 'Overloaded';
        workloadColor = '#991b1b';
        workloadBg = '#fee2e2';
      }

      let badge = 'Active Recruiter';
      if (avgRating && parseFloat(avgRating) >= 4.0 && joinRate >= 30) badge = '🏆 Top Performer';
      else if (onTrackPct >= 90 && r.candidatesCount > 3) badge = '⚡ High Velocity';
      else if (avgRating && parseFloat(avgRating) >= 3.5) badge = '🎯 High Quality';

      return {
        ...r,
        avgRating,
        testPassRate,
        joinRate,
        onTrackPct,
        workloadLevel,
        workloadColor,
        workloadBg,
        badge
      };
    }).sort((a, b) => b.candidatesCount - a.candidatesCount);
  }, [recruitersList, positions, candidates, STAGES]);

  // Daily Activity Computed in Strict IST
  const dailyActivityStats = useMemo(() => {
    const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    
    let startMs = 0;
    let endMs = Infinity;

    if (dailyDatePreset === 'today') {
      startMs = new Date(`${todayStr}T00:00:00+05:30`).getTime();
      endMs = new Date(`${todayStr}T23:59:59+05:30`).getTime();
    } else if (dailyDatePreset === 'yesterday') {
      const y = new Date(Date.now() - 86400000);
      const yStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(y);
      startMs = new Date(`${yStr}T00:00:00+05:30`).getTime();
      endMs = new Date(`${yStr}T23:59:59+05:30`).getTime();
    } else if (dailyDatePreset === 'this_week') {
      const now = new Date();
      const day = now.getDay();
      const diffToMon = (day === 0 ? -6 : 1) - day;
      const mon = new Date(now.getTime() + diffToMon * 86400000);
      const monStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(mon);
      startMs = new Date(`${monStr}T00:00:00+05:30`).getTime();
      endMs = new Date(`${todayStr}T23:59:59+05:30`).getTime();
    } else if (dailyDatePreset === 'this_month') {
      const [year, month] = todayStr.split('-');
      startMs = new Date(`${year}-${month}-01T00:00:00+05:30`).getTime();
      endMs = new Date(`${todayStr}T23:59:59+05:30`).getTime();
    } else if (dailyDatePreset === 'custom' && (dailyCustomStart || dailyCustomEnd)) {
      startMs = dailyCustomStart ? new Date(`${dailyCustomStart}T00:00:00+05:30`).getTime() : 0;
      endMs = dailyCustomEnd ? new Date(`${dailyCustomEnd}T23:59:59+05:30`).getTime() : Infinity;
    }

    const sourcedInPeriod = dashFilteredCandidates.filter(c => {
      const t = c.created_at ? new Date(c.created_at).getTime() : 0;
      return t >= startMs && t <= endMs;
    });

    const actionedInPeriod = dashFilteredCandidates.filter(c => {
      const t = c.updated_at ? new Date(c.updated_at).getTime() : (c.created_at ? new Date(c.created_at).getTime() : 0);
      return t >= startMs && t <= endMs;
    });

    const interviewsInPeriod = actionedInPeriod.filter(c => c.current_stage >= 'S03');
    const testsInPeriod = actionedInPeriod.filter(c => c.current_stage >= 'S04');
    const joinsInPeriod = actionedInPeriod.filter(c => c.current_stage === 'S09');

    // Build timeline events
    const timeline = [];
    actionedInPeriod.forEach(c => {
      const pos = positions.find(p => p.id === c.position_id);
      const eventTime = c.updated_at ? new Date(c.updated_at) : (c.created_at ? new Date(c.created_at) : new Date());
      const sObj = STAGES.find(s => s.id === c.current_stage);
      
      timeline.push({
        id: `act-${c.id}-${eventTime.getTime()}`,
        candidate: c,
        candidateName: c.name,
        candidateCode: c.candidate_code,
        positionTitle: pos?.title || 'Unknown Position',
        recruiter: pos?.recruiter_assigned || c.created_by || 'Unassigned',
        stage: c.current_stage,
        stageLabel: sObj?.label || c.current_stage,
        status: c.candidate_status || 'Pending',
        timestamp: eventTime,
        timeFormatted: new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit', month: 'short', year: 'numeric',
          hour: '2-digit', minute: '2-digit', hour12: true
        }).format(eventTime)
      });
    });

    timeline.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());

    return {
      sourcedCount: sourcedInPeriod.length,
      actionedCount: actionedInPeriod.length,
      interviewsCount: interviewsInPeriod.length,
      testsCount: testsInPeriod.length,
      joinsCount: joinsInPeriod.length,
      timeline: timeline.slice(0, 50)
    };
  }, [dashFilteredCandidates, positions, dailyDatePreset, dailyCustomStart, dailyCustomEnd, STAGES]);

  // Created Job Requirements Scoring & Fulfillment Leaderboard Data
  const positionScoringData = useMemo(() => {
    const scoredPositions = dashFilteredPositions.map(pos => {
      const openings = parseInt(pos.openings, 10) || 1;
      const posCandidates = dashFilteredCandidates.filter(c => c.position_id === pos.id);
      
      const totalApplicants = posCandidates.length;
      const screenedCount = posCandidates.filter(c => c.current_stage >= 'S02').length;
      const interviewedCount = posCandidates.filter(c => c.current_stage >= 'S03').length;
      const testedCount = posCandidates.filter(c => c.current_stage >= 'S04').length;
      const finalConfirmedCount = posCandidates.filter(c => c.current_stage >= 'S05').length;
      const offeredCount = posCandidates.filter(c => c.current_stage >= 'S08').length;
      const joinedCount = posCandidates.filter(c => c.current_stage === 'S09').length;

      const fulfillmentPct = Math.min(100, Math.round((joinedCount / openings) * 100));
      const isFulfilled = joinedCount >= openings;

      // SLA & Deadline check
      let isOverdue = false;
      let daysRemaining = null;
      let deadlineFormatted = 'No Deadline';

      if (pos.deadline_date) {
        const dDate = new Date(`${pos.deadline_date}T23:59:59+05:30`);
        deadlineFormatted = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: '2-digit', month: 'short', year: 'numeric'
        }).format(dDate);

        const now = new Date();
        const diffMs = dDate.getTime() - now.getTime();
        daysRemaining = Math.round(diffMs / (1000 * 60 * 60 * 24));

        if (!isFulfilled && diffMs < 0) {
          isOverdue = true;
        }
      }

      // Requirement Delivery Score (0 to 100)
      const fillScore = (fulfillmentPct / 100) * 50;
      const pipeScore = Math.min(30, (interviewedCount * 10) + (screenedCount * 3));
      const slaScore = isFulfilled ? 20 : isOverdue ? 0 : 20;

      const totalScore = Math.min(100, Math.round(fillScore + pipeScore + slaScore));

      // Grade & Badges
      let grade = 'Grade B';
      let gradeBg = '#dbeafe';
      let gradeColor = '#1e40af';
      let gradeIcon = '⚡';

      if (isFulfilled || totalScore >= 90) {
        grade = 'Grade A+ (Fulfilled)';
        gradeBg = '#dcfce7';
        gradeColor = '#166534';
        gradeIcon = '🏆';
      } else if (totalScore >= 75) {
        grade = 'Grade A (High Velocity)';
        gradeBg = '#e0e7ff';
        gradeColor = '#3730a3';
        gradeIcon = '⚡';
      } else if (totalScore >= 50) {
        grade = 'Grade B (In Progress)';
        gradeBg = '#fef9c3';
        gradeColor = '#854d0e';
        gradeIcon = '🟡';
      } else if (isOverdue || totalScore < 35) {
        grade = 'Grade D (Critical / Delayed)';
        gradeBg = '#fee2e2';
        gradeColor = '#991b1b';
        gradeIcon = '🔴';
      } else {
        grade = 'Grade C (Awaiting Actions)';
        gradeBg = '#f1f5f9';
        gradeColor = '#475569';
        gradeIcon = '⏳';
      }

      return {
        ...pos,
        openings,
        totalApplicants,
        screenedCount,
        interviewedCount,
        testedCount,
        finalConfirmedCount,
        offeredCount,
        joinedCount,
        fulfillmentPct,
        isFulfilled,
        isOverdue,
        daysRemaining,
        deadlineFormatted,
        totalScore,
        grade,
        gradeBg,
        gradeColor,
        gradeIcon
      };
    });

    const totalRequirements = scoredPositions.length;
    const totalOpenings = scoredPositions.reduce((sum, p) => sum + p.openings, 0);
    const totalJoined = scoredPositions.reduce((sum, p) => sum + p.joinedCount, 0);
    const fulfilledRequirementsCount = scoredPositions.filter(p => p.isFulfilled).length;
    const overallFulfillmentRate = totalOpenings > 0 ? Math.round((totalJoined / totalOpenings) * 100) : 0;
    
    const overdueRequirementsCount = scoredPositions.filter(p => p.isOverdue).length;
    const onTimeRequirementsCount = totalRequirements - overdueRequirementsCount;
    const onTimeRate = totalRequirements > 0 ? Math.round((onTimeRequirementsCount / totalRequirements) * 100) : 100;

    let filtered = scoredPositions.filter(p => {
      if (reqSearch.trim()) {
        const q = reqSearch.toLowerCase().trim();
        const code = (p.id || '').toLowerCase();
        const title = (p.title || '').toLowerCase();
        const dept = (p.department || '').toLowerCase();
        const rec = (p.recruiter_assigned || '').toLowerCase();
        if (!code.includes(q) && !title.includes(q) && !dept.includes(q) && !rec.includes(q)) {
          return false;
        }
      }

      if (reqFulfillmentFilter === 'fulfilled' && !p.isFulfilled) return false;
      if (reqFulfillmentFilter === 'in_progress' && (p.isFulfilled || p.isOverdue)) return false;
      if (reqFulfillmentFilter === 'unfilled' && p.joinedCount > 0) return false;
      if (reqFulfillmentFilter === 'overdue' && !p.isOverdue) return false;

      if (reqDeptFilter !== 'All' && p.department !== reqDeptFilter) return false;

      if (reqRecruiterFilter !== 'All') {
        const recLower = reqRecruiterFilter.toLowerCase();
        const pRec = (p.recruiter_assigned || '').toLowerCase();
        if (!pRec.includes(recLower)) return false;
      }

      return true;
    });

    filtered.sort((a, b) => {
      if (reqSort === 'score_desc') return b.totalScore - a.totalScore;
      if (reqSort === 'score_asc') return a.totalScore - b.totalScore;
      if (reqSort === 'openings_desc') return b.openings - a.openings;
      if (reqSort === 'deadline_near') {
        const dA = a.deadline_date ? new Date(a.deadline_date).getTime() : Infinity;
        const dB = b.deadline_date ? new Date(b.deadline_date).getTime() : Infinity;
        return dA - dB;
      }
      if (reqSort === 'title_asc') return (a.title || '').localeCompare(b.title || '');
      return b.totalScore - a.totalScore;
    });

    return {
      allScoredPositions: scoredPositions,
      filteredPositions: filtered,
      totalRequirements,
      totalOpenings,
      totalJoined,
      fulfilledRequirementsCount,
      overallFulfillmentRate,
      overdueRequirementsCount,
      onTimeRequirementsCount,
      onTimeRate
    };
  }, [dashFilteredPositions, dashFilteredCandidates, reqSearch, reqFulfillmentFilter, reqDeptFilter, reqRecruiterFilter, reqSort]);

  return (
    <div data-spc-module-theme className="flex min-w-0 flex-col h-full gap-2.5">

      {/* ACCESS DENIED guard for specific stages */}
      {selectedStage !== 'dashboard' && selectedStage !== 'all_stages' && !canAccessStage(selectedStage) ? (
        <div className="flex flex-1 flex-col justify-center items-center gap-4 p-10 text-center">
          <div className="w-14 h-14 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center">
            <Lock size={28} />
          </div>
          <h2 className="text-ink text-lg font-bold m-0">Access Restricted</h2>
          <p className="text-muted max-w-[400px] leading-relaxed text-sm m-0">
            You do not have permission to view <strong>{selectedStage}</strong>. 
            Please contact your administrator to grant access to this stage.
          </p>
        </div>
      ) : selectedStage === 'dashboard' && !canAccessDashboard ? (
        <div className="flex flex-1 flex-col justify-center items-center gap-4 p-10 text-center">
          <div className="w-14 h-14 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center">
            <Lock size={28} />
          </div>
          <h2 className="text-ink text-lg font-bold m-0">Dashboard Restricted</h2>
          <p className="text-muted max-w-[400px] leading-relaxed text-sm m-0">
            The Recruiter Dashboard overview requires Full Access or Manager-level permission.
          </p>
        </div>
      ) : selectedStage === 'all_stages' && !canAccessAllStages ? (
        <div className="flex flex-1 flex-col justify-center items-center gap-4 p-10 text-center">
          <div className="w-14 h-14 rounded-full bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center">
            <Lock size={28} />
          </div>
          <h2 className="text-ink text-lg font-bold m-0">All Stages Restricted</h2>
          <p className="text-muted max-w-[400px] leading-relaxed text-sm m-0">
            Viewing all stages requires Full Access or Manager-level permission.
          </p>
        </div>
      ) : (
      <>
      {/* Bar 1: Ultra-compact single-line KPI + Action Bar (hidden on dashboard where sub-tabs carry Refresh) */}
      {selectedStage !== 'dashboard' && (
      <div className="crm-saas-card px-2.5 py-1.5 flex justify-between items-center flex-wrap gap-2">
        <div className="flex items-center flex-wrap gap-2 min-w-0">
          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <div className="w-6 h-6 rounded-md bg-accent/12 border border-solid border-accent/25 text-accent flex items-center justify-center shrink-0">
              {selectedStage === 'S00' || selectedStage === 'S01' ? (
                <Briefcase size={13} />
              ) : (
                <Users size={13} />
              )}
            </div>
            <span className="text-[13px] font-bold text-ink whitespace-nowrap">
              {selectedStage === 'all_stages' ? 'Recruiter' : selectedStage}
            </span>
          </div>

          <div className="md:pl-2 md:border-0 md:border-l md:border-solid md:border-line flex items-center gap-1.5 text-[12px] md:text-[11.5px] tabular-nums">
            {selectedStage === 'S00' || selectedStage === 'S01' ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-solid border-sky-500/25 text-sky-700 dark:text-sky-300 font-semibold whitespace-nowrap shrink-0">
                Positions: <strong className="tabular-nums">{filteredPositions.length}</strong>
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 border border-solid border-sky-500/25 text-sky-700 dark:text-sky-300 font-semibold whitespace-nowrap shrink-0">
                  Total: <strong className="tabular-nums">{stageCandidatesPool.length}</strong>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-solid border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-semibold whitespace-nowrap shrink-0">
                  Showing: <strong className="tabular-nums">{filteredCandidates.length}</strong>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex gap-1.5 items-center flex-wrap md:ml-auto shrink-0">
          <button
            type="button"
            onClick={() => loadData(true)}
            className={`px-2.5 py-1 rounded-lg border border-solid border-line bg-surface hover:bg-raised cursor-pointer inline-flex items-center gap-1 text-xs font-semibold transition ${
              isBackgroundSyncing ? 'text-accent' : 'text-ink'
            }`}
            title={isBackgroundSyncing ? "Syncing fresh data from Supabase..." : "Refresh Data"}
          >
            <RefreshCw size={12} className={isBackgroundSyncing ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <TableViewToggle view={recruiterTableView} onChange={setRecruiterTableView} style={{ marginLeft: 0 }} />

          {selectedStage === 'S00' || selectedStage === 'S01' ? (
            <button
              type="button"
              onClick={() => setIsPositionModalOpen(true)}
              disabled={!canEditStage(selectedStage)}
              className="crm-saas-btn-primary text-xs px-3 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Plus size={13} /> <span>Create Position</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setIsCandidateModalOpen(true)}
              disabled={!canEditStage('S02')}
              className="crm-saas-btn-primary text-xs px-3 py-1 rounded-lg inline-flex items-center gap-1 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <UserPlus size={13} /> <span>Add Candidate</span>
            </button>
          )}
        </div>
      </div>
      )}

      {syncError && (
        <p role="status" className="text-xs text-red-700 bg-red-50 border border-solid border-red-200 rounded-lg px-2.5 py-1 m-0">
          {syncError}
        </p>
      )}
      {loading && positions.length === 0 && candidates.length === 0 ? (
        <div className="flex flex-1 justify-center items-center h-[300px] text-sm text-muted">
          Loading recruiter workspace...
        </div>
      ) : selectedStage === 'dashboard' ? (
        /* ==================== TAB: RECRUITER DASHBOARD ==================== */
        <div className="flex flex-col gap-2.5">

          {/* Compact Single-Line Multi-Filter Bar (Strict IST) */}
          <div className="crm-saas-card p-2 flex flex-wrap items-center gap-2">
            <div className="w-full sm:w-auto sm:min-w-[155px]" title="Date Range (Strict IST)">
              <DateRangePicker
                preset={dashDatePreset}
                startDate={dashStartDate}
                endDate={dashEndDate}
                onChange={({ preset, startDate, endDate }) => {
                  setDashDatePreset(preset);
                  setDashStartDate(startDate);
                  setDashEndDate(endDate);
                }}
                allowAllTime={true}
                title="Select IST Date Range"
              />
            </div>

            <div className="w-full sm:w-auto sm:min-w-[160px]" title="Branch / Plant">
              <UniversalBranchSelect
                mode="filter"
                allValue="All"
                allLabel="All Branches"
                value={dashBranchFilter}
                onChange={(val) => setDashBranchFilter(val || 'All')}
                branches={availableBranches}
                placeholder="All Branches"
                triggerStyle={{ padding: '0.35rem 0.6rem', minHeight: '34px', borderRadius: '8px', fontSize: '0.78rem' }}
              />
            </div>

            <select
              aria-label="Department"
              value={dashDeptFilter}
              onChange={(e) => setDashDeptFilter(e.target.value)}
              className="crm-saas-input flex-1 min-w-[140px] sm:flex-none h-[34px] text-xs py-1 px-2 text-ink"
            >
              <option value="All">All Departments ({departments.length})</option>
              {departments.map((d, idx) => (
                <option key={`dash-dept-${d}-${idx}`} value={d}>{d}</option>
              ))}
            </select>

            <select
              aria-label="Position / Role"
              value={dashPosFilter}
              onChange={(e) => setDashPosFilter(e.target.value)}
              className="crm-saas-input flex-1 min-w-[135px] sm:flex-none h-[34px] text-xs py-1 px-2 text-ink"
            >
              <option value="All">All Positions ({positions.length})</option>
              {positions.map((p, idx) => {
                const posCode = formatPositionCode(p);
                return (
                  <option key={p.id || `dash-pos-${idx}`} value={p.id}>
                    {posCode ? `[${posCode}] ` : ''}{p.title} ({p.department})
                  </option>
                );
              })}
            </select>

            <select
              aria-label="Recruiter"
              value={dashRecruiterFilter}
              onChange={(e) => setDashRecruiterFilter(e.target.value)}
              className="crm-saas-input flex-1 min-w-[135px] sm:flex-none h-[34px] text-xs py-1 px-2 text-ink"
            >
              <option value="All">All Recruiters ({recruitersList.length})</option>
              {recruitersList.map((r, idx) => {
                const displayName = r.emp_name
                  ? (r.emp_id && !r.emp_name.includes(r.emp_id) ? `${r.emp_name} (${r.emp_id})` : r.emp_name)
                  : (r.name || r.email);
                const recVal = r.emp_name || r.name || r.email;
                return (
                  <option key={r.id || r.user_id || r.emp_id || `dash-rec-${idx}`} value={recVal}>
                    {displayName}
                  </option>
                );
              })}
            </select>

            <select
              aria-label="Pipeline Status"
              value={dashStatusFilter}
              onChange={(e) => setDashStatusFilter(e.target.value)}
              className="crm-saas-input flex-1 min-w-[130px] sm:flex-none h-[34px] text-xs py-1 px-2 text-ink"
            >
              <option value="All">All Statuses</option>
              <option value="active_pipeline">⏳ Active Pipeline (S02–S08)</option>
              {CANDIDATE_STAGES.map(s => (
                <option key={s.id} value={s.id}>{s.label || s.id}</option>
              ))}
              <option value="delayed">⚠️ SLA Overdue / Delayed</option>
              <option value="rejected">🔴 Dropped / Rejected</option>
            </select>

            {hasActiveDashFilters && (
              <button
                type="button"
                onClick={handleResetDashFilters}
                className="crm-saas-btn-secondary h-[34px] px-2.5 text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                title="Reset all filters to default"
              >
                <RotateCcw size={12} /> Reset
              </button>
            )}
          </div>

          {/* Sub-Tab Navigation Switcher + Refresh */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="crm-saas-pill-track flex md:inline-flex items-center gap-1 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap max-w-full md:w-fit">
              <button
                type="button"
                onClick={() => handleSwitchSubTab('overview')}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-0 text-xs font-bold cursor-pointer transition-all ${
                  dashboardSubTab === 'overview'
                    ? 'bg-accent text-white shadow-sm'
                    : 'bg-transparent text-muted hover:text-ink hover:bg-surface/60'
                }`}
              >
                <LayoutDashboard size={13} /> Recruiter Dashboard Overview
              </button>

              <button
                type="button"
                onClick={() => handleSwitchSubTab('daily_activity')}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-0 text-xs font-bold cursor-pointer transition-all ${
                  dashboardSubTab === 'daily_activity'
                    ? 'bg-accent text-white shadow-sm'
                    : 'bg-transparent text-muted hover:text-ink hover:bg-surface/60'
                }`}
              >
                <Activity size={13} /> Recruiter Daily Activity
              </button>

              <button
                type="button"
                onClick={() => handleSwitchSubTab('scoring')}
                className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border-0 text-xs font-bold cursor-pointer transition-all ${
                  dashboardSubTab === 'scoring'
                    ? 'bg-accent text-white shadow-sm'
                    : 'bg-transparent text-muted hover:text-ink hover:bg-surface/60'
                }`}
              >
                <Award size={13} /> Recruiter Scoring
              </button>
            </div>

            <button
              type="button"
              onClick={() => loadData(true)}
              className={`ml-auto px-2.5 py-1.5 rounded-lg border border-solid border-line bg-surface hover:bg-raised cursor-pointer inline-flex items-center gap-1 text-xs font-semibold transition shrink-0 ${
                isBackgroundSyncing ? 'text-accent' : 'text-ink'
              }`}
              title={isBackgroundSyncing ? "Syncing fresh data from Supabase..." : "Refresh Data"}
            >
              <RefreshCw size={12} className={isBackgroundSyncing ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </button>
          </div>

          {/* ========================================================= */}
          {/* SUB-TAB 1: RECRUITER DASHBOARD OVERVIEW                    */}
          {/* ========================================================= */}
          {dashboardSubTab === 'overview' && (
            <div className="flex flex-col gap-2.5">
              {/* 6 Compact Executive Reporting KPI Cards */}
              <div className="lux-stagger grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
                <ExecutiveKpiCard
                  label="Total Requirements"
                  value={dashStats.s00Pos.length}
                  sub={`${dashStats.s00Openings} Pending JD`}
                  icon={Briefcase}
                  tone="indigo"
                  compact
                  onClick={onSelectStage ? () => onSelectStage('S00') : undefined}
                />
                <ExecutiveKpiCard
                  label="Active Job JDs (S01)"
                  value={dashStats.s01Pos.length}
                  sub={`${dashStats.s01Openings} Openings Live`}
                  icon={FileText}
                  tone="emerald"
                  compact
                  onClick={onSelectStage ? () => onSelectStage('S01') : undefined}
                />
                <ExecutiveKpiCard
                  label="Active Pipeline"
                  value={dashStats.activePipeline.length}
                  sub={`S02–S08 (${dashStats.totalApplicants} Total)`}
                  icon={Users}
                  tone="blue"
                  compact
                  onClick={onSelectStage ? () => onSelectStage('all_stages') : undefined}
                />
                <ExecutiveKpiCard
                  label="Total Joined (S09)"
                  value={dashStats.joined.length}
                  sub={`${dashStats.joinRatio}% Join Ratio`}
                  icon={CheckCircle2}
                  tone="teal"
                  compact
                  onClick={onSelectStage ? () => onSelectStage('S09') : undefined}
                />
                <ExecutiveKpiCard
                  label="Scoring Index"
                  value={dashStats.avgInterviewRating ? `⭐ ${dashStats.avgInterviewRating}` : (dashStats.testPassRate !== null ? `${dashStats.testPassRate}%` : 'N/A')}
                  sub={dashStats.testPassRate !== null ? `Pass: ${dashStats.testPassRate}%` : (dashStats.avgInterviewRating ? 'Avg Rating' : 'Awaiting Eval')}
                  icon={Star}
                  tone="violet"
                  compact
                  title="Click to open Created Job Requirements Scoring & Fulfillment Leaderboard"
                  onClick={() => handleSwitchSubTab('scoring')}
                />
                <ExecutiveKpiCard
                  label="SLA & TAT Health"
                  value={`${dashStats.onTrackPct}%`}
                  sub={dashStats.delayedCount > 0 ? `⚠️ ${dashStats.delayedCount} Delayed` : '🟢 100% On Track'}
                  icon={Clock}
                  tone={dashStats.delayedCount > 0 ? 'amber' : 'emerald'}
                  compact
                />
              </div>

              {/* Direct Visible Recruiter Performance & Workload Cards Grid */}
              <div className="crm-saas-card p-3 flex flex-col gap-2">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Users size={18} className="text-accent shrink-0" />
                    <h3 className="text-base font-bold m-0 text-ink">
                      Recruiter Workload &amp; Performance Cards
                    </h3>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-canvas text-muted font-semibold tabular-nums">
                      {recruiterMetrics.length} Active Recruiters
                    </span>
                  </div>
                  <span className="text-xs text-muted">
                    Directly visible • Click any card to filter dashboard by that recruiter
                  </span>
                </div>

                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4">
                  {recruiterMetrics.map(rec => {
                    const isSelected = dashRecruiterFilter.toLowerCase() === rec.name.toLowerCase() || (rec.email && dashRecruiterFilter.toLowerCase() === rec.email.toLowerCase());
                    return (
                      <div
                        key={rec.key}
                        onClick={() => {
                          if (isSelected) {
                            setDashRecruiterFilter('All');
                          } else {
                            setDashRecruiterFilter(rec.name);
                          }
                        }}
                        className={`p-4 rounded-xl border border-solid cursor-pointer flex flex-col gap-3.5 transition-all ${
                          isSelected
                            ? 'border-2 border-accent bg-accent/5 shadow-md ring-1 ring-accent/20'
                            : 'border-line bg-surface hover:border-line-strong hover:shadow-sm'
                        }`}
                        title={isSelected ? "Click to clear recruiter filter" : `Click to filter dashboard by ${rec.name}`}
                      >
                        {/* Top: Name, Branch, Workload */}
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-accent text-white flex items-center justify-center font-extrabold text-sm shrink-0">
                              {rec.name.substring(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-ink truncate">
                                {rec.name}
                              </div>
                              <div className="text-xs text-muted break-words md:truncate">
                                {rec.branch_code || (rec.emp_id ? `ID: ${rec.emp_id}` : 'Recruiter')}
                              </div>
                            </div>
                          </div>

                          <span
                            className="text-[11px] px-2 py-0.5 rounded-full font-bold shrink-0"
                            style={{ backgroundColor: rec.workloadBg, color: rec.workloadColor }}
                          >
                            {rec.workloadLevel}
                          </span>
                        </div>

                        {/* Middle: 3 Stat Columns */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-2.5 bg-canvas rounded-lg text-center tabular-nums">
                          <div>
                            <div className="text-[11px] text-muted font-semibold">Positions</div>
                            <div className="text-base font-extrabold text-ink mt-0.5">
                              {rec.positionsCount}
                            </div>
                            <div className="text-[10px] text-muted">{rec.openingsCount} Openings</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-muted font-semibold">Pipeline</div>
                            <div className="text-base font-extrabold text-blue-600 dark:text-blue-400 mt-0.5">
                              {rec.pipelineCount}
                            </div>
                            <div className="text-[10px] text-muted">{rec.candidatesCount} Total</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-muted font-semibold">Joined (S09)</div>
                            <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {rec.joinedCount}
                            </div>
                            <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">{rec.joinRate}% Ratio</div>
                          </div>
                        </div>

                        {/* Bottom: Score & SLA */}
                        <div className="flex justify-between items-center text-xs tabular-nums">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-amber-700 dark:text-amber-400">
                              {rec.avgRating ? `⭐ ${rec.avgRating}` : '⭐ Unrated'}
                            </span>
                            <span className="text-muted text-[11px]">
                              ({rec.ratings.length} scored)
                            </span>
                          </div>

                          <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                            rec.onTrackPct >= 90
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300'
                          }`}>
                            {rec.onTrackPct}% SLA On-Track
                          </span>
                        </div>

                        {isSelected && (
                          <div className="text-[11px] text-accent font-bold text-center -mt-1">
                            ✓ Active Filter Applied • Click to clear
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {recruiterMetrics.length === 0 && (
                    <div className="p-8 text-center text-sm text-muted col-span-full">
                      No recruiters registered or assigned yet.
                    </div>
                  )}
                </div>
              </div>

              {/* Pipeline Breakdown, Scoring & Conversion Grid */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))] gap-6">

                {/* Column 1: Funnel & Stage Conversion Rates */}
                <div className="flex flex-col gap-6">

                  {/* Funnel Pipeline */}
                  <div className="crm-saas-card p-6 flex flex-col gap-5">
                    <div className="flex justify-between items-center">
                      <div className="flex items-center gap-2">
                        <TrendingUp size={18} className="text-accent shrink-0" />
                        <h3 className="text-base font-bold m-0 text-ink">Recruitment Funnel Pipeline</h3>
                      </div>
                      <span className="text-xs text-muted">Click stage to view</span>
                    </div>

                    <div className="flex flex-col gap-3">
                      {STAGES.map(stage => {
                        let countText = '';
                        let pct = 0;
                        if (stage.id === 'S00') {
                          const cnt = dashStats.s00Pos.length;
                          countText = `${cnt} Requirement${cnt === 1 ? '' : 's'} (${dashStats.s00Openings} Openings)`;
                          pct = dashFilteredPositions.length > 0 ? (cnt / dashFilteredPositions.length) * 100 : 0;
                        } else if (stage.id === 'S01') {
                          const cnt = dashStats.s01Pos.length;
                          countText = `${cnt} Active Posting${cnt === 1 ? '' : 's'} (${dashStats.s01Openings} Openings)`;
                          pct = dashFilteredPositions.length > 0 ? (cnt / dashFilteredPositions.length) * 100 : 0;
                        } else {
                          const cnt = dashFilteredCandidates.filter(c => c.current_stage === stage.id).length;
                          countText = `${cnt} Candidate${cnt === 1 ? '' : 's'}`;
                          pct = dashFilteredCandidates.length > 0 ? (cnt / dashFilteredCandidates.length) * 100 : 0;
                        }

                        return (
                          <div
                            key={stage.id}
                            onClick={() => onSelectStage && onSelectStage(stage.id)}
                            className={`flex flex-col gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-canvas transition-colors ${onSelectStage ? 'cursor-pointer' : 'cursor-default'}`}
                            title={`Open ${stage.label}`}
                          >
                            <div className="flex justify-between text-[13px] font-semibold tabular-nums">
                              <span className="text-ink">{stage.label}</span>
                              <span className="text-muted">{countText}</span>
                            </div>
                            <div className="h-2 bg-canvas rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all duration-500 ease-in-out"
                                style={{ width: `${pct}%`, backgroundColor: stage.textColor || 'var(--accent-color)' }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Stage Clearance & Conversion Rates Widget */}
                  <div className="crm-saas-card p-6 flex flex-col gap-4.5">
                    <div className="flex items-center gap-2">
                      <Award size={18} className="text-emerald-500 shrink-0" />
                      <h3 className="text-base font-bold m-0 text-ink">
                        Stage Clearance &amp; Conversion Rates (%)
                      </h3>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2 md:gap-3">

                      {/* S02 Screening */}
                      <div className="p-2.5 md:p-3 rounded-xl bg-canvas border border-solid border-line tabular-nums">
                        <div className="text-[11px] font-semibold text-muted">S02 Screening</div>
                        <div className="text-xl font-extrabold text-ink mt-1">
                          {dashFilteredCandidates.length > 0 ? '100%' : '0%'}
                        </div>
                        <div className="text-[11px] text-muted mt-0.5">
                          {dashFilteredCandidates.length} Screened
                        </div>
                      </div>

                      {/* S03 Interview Clearance */}
                      <div className="p-2.5 md:p-3 rounded-xl bg-canvas border border-solid border-line tabular-nums">
                        <div className="text-[11px] font-semibold text-muted">S03 Interview Clear</div>
                        <div className="text-xl font-extrabold text-amber-700 dark:text-amber-400 mt-1">
                          {dashStats.interviewClearRate}%
                        </div>
                        <div className="text-[11px] text-muted mt-0.5">
                          Passed Interview Round
                        </div>
                      </div>

                      {/* S04 Test Clearance */}
                      <div className="p-2.5 md:p-3 rounded-xl bg-canvas border border-solid border-line tabular-nums">
                        <div className="text-[11px] font-semibold text-muted">S04 Skill Test Pass</div>
                        <div className="text-xl font-extrabold text-blue-700 dark:text-blue-400 mt-1">
                          {dashStats.testPassRate !== null ? `${dashStats.testPassRate}%` : 'N/A'}
                        </div>
                        <div className="text-[11px] text-muted mt-0.5">
                          Cleared Assessment
                        </div>
                      </div>

                      {/* S05 Final Confirmation Rate */}
                      <div className="p-2.5 md:p-3 rounded-xl bg-canvas border border-solid border-line tabular-nums">
                        <div className="text-[11px] font-semibold text-muted">{s05Name} Rate</div>
                        <div className="text-xl font-extrabold text-orange-700 dark:text-orange-400 mt-1">
                          {dashStats.finalConfirmationRate}%
                        </div>
                        <div className="text-[11px] text-muted mt-0.5">
                          Confirmed &amp; Approved
                        </div>
                      </div>

                      {/* S08 LOI Acceptance */}
                      <div className="p-2.5 md:p-3 rounded-xl bg-canvas border border-solid border-line tabular-nums">
                        <div className="text-[11px] font-semibold text-muted">S08 LOI Acceptance</div>
                        <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-400 mt-1">
                          {dashStats.loiAcceptRate}%
                        </div>
                        <div className="text-[11px] text-muted mt-0.5">
                          Offer Accepted &amp; Joined
                        </div>
                      </div>

                    </div>
                  </div>

                </div>

                {/* Column 2: Scoring Leaderboard & Department Tracker */}
                <div className="flex flex-col gap-6">

                  {/* Candidate Scoring Leaderboard */}
                  <div className="crm-saas-card p-6 flex flex-col gap-4">
                    <div className="flex justify-between items-center">
                      <div className="flex items-center gap-2">
                        <Star size={18} className="text-amber-500 shrink-0" />
                        <h3 className="text-base font-bold m-0 text-ink">Top Evaluated Candidates</h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSwitchSubTab('scoring')}
                        className="text-xs text-accent bg-transparent border-0 cursor-pointer font-semibold flex items-center gap-1 hover:underline"
                      >
                        View All Scores <ArrowUpRight size={13} />
                      </button>
                    </div>

                    <div className="flex flex-col gap-2">
                      {dashStats.topCandidates.map(cand => {
                        const rating = cand.interview_rating || cand.evaluation?.interview_rating;
                        const rec = cand.evaluation_recommendation || cand.evaluation?.recommendation;
                        const testScore = cand.technical_score || cand.test_results;

                        return (
                          <div
                            key={cand.id}
                            onClick={() => { setSelectedCandidate(cand); setIsProfileOpen(true); }}
                            className="flex justify-between items-center px-2.5 py-2.5 border-b border-solid border-line/70 cursor-pointer rounded-lg hover:bg-canvas transition-colors gap-2"
                          >
                            <div className="flex flex-col gap-0.5 min-w-0">
                              <div className="text-sm font-bold text-ink truncate">
                                {cand.name}
                              </div>
                              <div className="text-xs text-muted break-words md:truncate">
                                {cand.recruitment_positions?.title || 'Position'} {cand.candidate_code ? `• ${cand.candidate_code}` : ''}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end tabular-nums">
                              {rating ? (
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 font-bold">
                                  ⭐ {rating} / 5
                                </span>
                              ) : testScore ? (
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300 font-bold">
                                  📝 {testScore}
                                </span>
                              ) : (
                                <span className="text-[11px] px-2 py-0.5 rounded-full bg-canvas text-muted">
                                  In Review
                                </span>
                              )}

                              {rec && (
                                <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                                  rec.includes('Strong') || rec.includes('Hire')
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                                    : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-500/15 dark:text-yellow-300'
                                }`}>
                                  {rec}
                                </span>
                              )}

                              <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-canvas text-muted font-semibold">
                                {cand.current_stage}
                              </span>
                            </div>
                          </div>
                        );
                      })}

                      {dashStats.topCandidates.length === 0 && (
                        <p className="text-[13px] text-muted italic m-0">
                          No candidates found matching the selected filters.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Department Hiring Progress */}
                  <div className="crm-saas-card p-6 flex flex-col gap-4">
                    <div className="flex justify-between items-center">
                      <div className="flex items-center gap-2">
                        <Building2 size={18} className="text-accent shrink-0" />
                        <h3 className="text-base font-bold m-0 text-ink">Department Fulfillment Progress</h3>
                      </div>
                      <span className="text-xs text-muted">Openings vs Hired</span>
                    </div>

                    <div className="flex flex-col gap-3.5">
                      {Object.entries(dashStats.deptMap).slice(0, 5).map(([deptName, info]) => {
                        const fillPct = info.openings > 0 ? Math.min(Math.round((info.joined / info.openings) * 100), 100) : 0;
                        return (
                          <div key={deptName} className="flex flex-col gap-1.5">
                            <div className="flex justify-between text-xs font-semibold tabular-nums">
                              <span className="text-ink">{deptName}</span>
                              <span className="text-muted">
                                {info.joined} / {info.openings} Filled ({info.candidates} in pipe)
                              </span>
                            </div>
                            <div className="h-1.5 bg-canvas rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${fillPct === 100 ? 'bg-emerald-500' : 'bg-accent'}`}
                                style={{ width: `${fillPct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}

                      {Object.keys(dashStats.deptMap).length === 0 && (
                        <p className="text-[13px] text-muted italic m-0">
                          No department data available.
                        </p>
                      )}
                    </div>
                  </div>

                </div>

              </div>

              {/* Quick Summary / Recent Entries */}
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,360px),1fr))] gap-6">

                {/* Recent Requirements */}
                <div className="crm-saas-card p-6 flex flex-col gap-4">
                  <div className="flex justify-between items-center">
                    <h3 className="text-base font-bold m-0 text-ink">Filtered Requirements</h3>
                    <span className="text-xs text-muted tabular-nums">{dashFilteredPositions.length} total</span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {dashFilteredPositions.slice(0, 5).map(pos => (
                      <div
                        key={pos.id}
                        onClick={() => onSelectStage && onSelectStage(pos.status || 'S00')}
                        className={`flex justify-between items-center px-2 py-2 border-b border-solid border-line/70 rounded-lg hover:bg-canvas transition-colors gap-2 ${
                          onSelectStage ? 'cursor-pointer' : 'cursor-default'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-ink truncate">{pos.title}</div>
                          <div className="text-xs text-muted truncate tabular-nums">
                            {pos.department} {pos.openings ? `• ${pos.openings} opening${pos.openings > 1 ? 's' : ''}` : ''}
                          </div>
                        </div>
                        <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold shrink-0 ${
                          pos.status === 'S00'
                            ? 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                        }`}>
                          {pos.status === 'S00' ? 'S00: Requirement' : 'S01: JD Posted'}
                        </span>
                      </div>
                    ))}
                    {dashFilteredPositions.length === 0 && <p className="text-[13px] text-muted italic m-0">No requirements found matching filters.</p>}
                  </div>
                </div>

                {/* Recent Applicants with Evaluation Badges */}
                <div className="crm-saas-card p-6 flex flex-col gap-4">
                  <div className="flex justify-between items-center">
                    <h3 className="text-base font-bold m-0 text-ink">Recent Filtered Candidates</h3>
                    <span className="text-xs text-muted tabular-nums">{dashFilteredCandidates.length} total</span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {dashFilteredCandidates.slice(0, 5).map(cand => {
                      const rating = cand.interview_rating || cand.evaluation?.interview_rating;
                      const cCreated = cand.created_at ? new Date(cand.created_at) : null;
                      const sObj = STAGES.find(s => s.id === (cand.current_stage || 'S02'));
                      const tat = sObj?.tat_hours || 24;
                      const planned = cCreated ? new Date(cCreated.getTime() + tat * 3600000) : null;
                      const sla = getSlaDelayInfo(planned, cand.current_stage === 'S09' ? new Date(cand.updated_at || cand.created_at) : null);

                      return (
                        <div
                          key={cand.id}
                          onClick={() => onSelectStage && onSelectStage(cand.current_stage || 'S02')}
                          className={`flex justify-between items-center px-2 py-2 border-b border-solid border-line/70 rounded-lg hover:bg-canvas transition-colors gap-2 ${
                            onSelectStage ? 'cursor-pointer' : 'cursor-default'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-ink truncate">{cand.name}</div>
                            <div className="text-xs text-muted break-words md:truncate">
                              {cand.recruitment_positions?.title || 'Unknown Position'} {cand.candidate_code ? `• ${cand.candidate_code}` : ''}
                            </div>
                          </div>
                          <div className="flex gap-1.5 items-center shrink-0 flex-wrap justify-end tabular-nums">
                            {rating && (
                              <span className="text-[11px] px-2 py-0.5 bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 rounded-full font-bold">
                                ⭐ {rating}
                              </span>
                            )}
                            <span className="text-[11px] px-1.5 py-0.5 bg-canvas rounded-md font-semibold text-muted">
                              {cand.current_stage}
                            </span>
                            <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                              cand.candidate_status?.includes('Rejected') || cand.candidate_status?.includes('Failed')
                                ? 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300'
                                : cand.candidate_status?.includes('Cleared') || cand.candidate_status?.includes('Passed') || cand.candidate_status?.includes('Approved') || cand.candidate_status?.includes('Joined')
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-500/15 dark:text-yellow-300'
                            }`}>
                              {cand.candidate_status || 'Pending'}
                            </span>
                            <span
                              className="text-[11px] px-2 py-0.5 rounded-full font-bold"
                              style={{ background: sla.bg, color: sla.color }}
                            >
                              {sla.isDelayed ? '⚠️ SLA Delay' : '🟢 On Track'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                    {dashFilteredCandidates.length === 0 && <p className="text-[13px] text-muted italic m-0">No candidates found matching filters.</p>}
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* ========================================================= */}
          {/* SUB-TAB 2: RECRUITER DAILY ACTIVITY                        */}
          {/* ========================================================= */}
          {dashboardSubTab === 'daily_activity' && (
            <div className="flex flex-col gap-6">

              {/* Daily Filter Bar (Strict IST) */}
              <div className="crm-saas-card p-3 flex flex-col gap-2">
                <div className="flex justify-between items-center flex-wrap gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-lg bg-accent/10 text-accent flex items-center justify-center shrink-0">
                      <Activity size={16} />
                    </div>
                    <div>
                      <span className="text-sm font-bold text-ink">
                        Daily Operations &amp; Team Workload (Strict IST / Asia/Kolkata)
                      </span>
                      <div className="hidden md:block text-xs text-muted mt-0.5">
                        Tracking real-time candidate actions, interview throughput, and recruiter capacity.
                      </div>
                    </div>
                  </div>

                  {/* Preset Pills */}
                  <div className="flex items-center gap-1.5 w-full md:w-auto flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap">
                    {[
                      { id: 'today', label: 'Today (IST)' },
                      { id: 'yesterday', label: 'Yesterday' },
                      { id: 'this_week', label: 'This Week' },
                      { id: 'this_month', label: 'This Month' },
                      { id: 'all', label: 'All Time' },
                      { id: 'custom', label: 'Custom Range' }
                    ].map(p => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => setDailyDatePreset(p.id)}
                        className={`shrink-0 px-3 py-1.5 rounded-lg border border-solid text-xs font-semibold cursor-pointer transition-all ${
                          dailyDatePreset === p.id
                            ? 'bg-accent text-white border-accent shadow-xs'
                            : 'bg-canvas text-muted border-line hover:text-ink hover:border-line-strong'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Custom Date Inputs if 'custom' is active */}
                {dailyDatePreset === 'custom' && (
                  <div className="flex gap-3 items-center flex-wrap border-t border-solid border-line pt-3">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 w-full sm:w-auto min-w-0">
                      <label className="text-xs text-muted font-semibold">Start Date (IST):</label>
                      <input
                        type="date"
                        value={dailyCustomStart}
                        onChange={(e) => setDailyCustomStart(e.target.value)}
                        className="crm-saas-input w-full sm:w-auto min-w-0 py-1.5 px-2.5 text-xs text-ink"
                      />
                    </div>
                    <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 w-full sm:w-auto min-w-0">
                      <label className="text-xs text-muted font-semibold">End Date (IST):</label>
                      <input
                        type="date"
                        value={dailyCustomEnd}
                        onChange={(e) => setDailyCustomEnd(e.target.value)}
                        className="crm-saas-input w-full sm:w-auto min-w-0 py-1.5 px-2.5 text-xs text-ink"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 5 Daily Operational Counters */}
              <div className="lux-stagger grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-2 md:gap-4">
                <ExecutiveKpiCard
                  label="Candidates Sourced"
                  value={dailyActivityStats.sourcedCount}
                  sub="In selected period"
                  icon={UserPlus}
                  tone="blue"
                />
                <ExecutiveKpiCard
                  label="Candidate Updates / Actions"
                  value={dailyActivityStats.actionedCount}
                  sub="Stage movements & notes"
                  icon={CheckSquare}
                  tone="indigo"
                />
                <ExecutiveKpiCard
                  label="Interviews Conducted (S03+)"
                  value={dailyActivityStats.interviewsCount}
                  sub="Interview rounds held"
                  icon={Users}
                  tone="amber"
                />
                <ExecutiveKpiCard
                  label="Skill Tests Evaluated (S04+)"
                  value={dailyActivityStats.testsCount}
                  sub="Technical assessments"
                  icon={FileText}
                  tone="violet"
                />
                <ExecutiveKpiCard
                  label="Candidates Joined (S09)"
                  value={dailyActivityStats.joinsCount}
                  sub="Successful placements"
                  icon={CheckCircle2}
                  tone="emerald"
                />
              </div>

              {/* Recruiter Daily Workload Grid */}
              <div className="crm-saas-card p-3 flex flex-col gap-2">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Users size={18} className="text-accent shrink-0" />
                    <h3 className="text-base font-bold m-0 text-ink">
                      Recruiter Today's Output &amp; Capacity
                    </h3>
                  </div>
                  <span className="text-xs text-muted">Strict Indian Standard Time (IST)</span>
                </div>

                <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-4">
                  {recruiterMetrics.map(rec => (
                    <div
                      key={`daily-${rec.key}`}
                      className="p-4 rounded-xl border border-solid border-line bg-canvas flex flex-col gap-3"
                    >
                      <div className="flex justify-between items-center gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-accent text-white flex items-center justify-center font-bold text-xs shrink-0">
                            {rec.name.substring(0, 2).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="text-[13px] font-bold text-ink truncate">{rec.name}</div>
                            <div className="text-[11px] text-muted truncate">{rec.branch_code || 'General'}</div>
                          </div>
                        </div>

                        <span
                          className="text-[11px] px-2 py-0.5 rounded-full font-bold shrink-0"
                          style={{ backgroundColor: rec.workloadBg, color: rec.workloadColor }}
                        >
                          {rec.workloadLevel}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-center text-xs bg-surface p-2 rounded-lg border border-solid border-line tabular-nums">
                        <div>
                          <div className="text-muted text-[10px] font-medium">Today's Actions</div>
                          <div className="font-extrabold text-accent text-[15px]">{rec.todayActionCount}</div>
                        </div>
                        <div>
                          <div className="text-muted text-[10px] font-medium">Pipeline</div>
                          <div className="font-extrabold text-blue-600 dark:text-blue-400 text-[15px]">{rec.pipelineCount}</div>
                        </div>
                        <div>
                          <div className="text-muted text-[10px] font-medium">Openings</div>
                          <div className="font-extrabold text-ink text-[15px]">{rec.openingsCount}</div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Realtime Candidate Activity Stream / Movement Timeline */}
              <div className="crm-saas-card p-3 flex flex-col gap-2">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Clock size={18} className="text-accent shrink-0" />
                    <h3 className="text-base font-bold m-0 text-ink">
                      Candidate Activity &amp; Movement Stream
                    </h3>
                  </div>
                  <span className="text-xs text-muted tabular-nums">
                    {dailyActivityStats.timeline.length} recent activity events in period
                  </span>
                </div>

                <div className="flex flex-col gap-2.5">
                  {dailyActivityStats.timeline.map((ev) => (
                    <div
                      key={ev.id}
                      className="flex justify-between items-center px-4 py-3 rounded-xl border border-solid border-line bg-canvas flex-wrap gap-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-wrap">
                        <div className="text-xs text-muted font-semibold min-w-[135px] tabular-nums">
                          📅 {ev.timeFormatted}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-bold text-ink">
                            {ev.candidateName} {ev.candidateCode ? `(${ev.candidateCode})` : ''}
                          </div>
                          <div className="text-xs text-muted">
                            {ev.positionTitle} • Assigned to: <strong className="text-ink">{ev.recruiter}</strong>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] px-2 py-1 rounded-md bg-surface border border-solid border-line font-bold text-accent">
                          {ev.stageLabel}
                        </span>

                        <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-bold ${
                          ev.status.includes('Joined') || ev.status.includes('Cleared') || ev.status.includes('Approved')
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                            : ev.status.includes('Rejected') || ev.status.includes('Failed')
                            ? 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300'
                            : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-500/15 dark:text-yellow-300'
                        }`}>
                          {ev.status}
                        </span>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCandidate(ev.candidate);
                            setIsProfileOpen(true);
                          }}
                          className="crm-saas-btn-secondary px-2.5 py-1 text-xs font-semibold"
                        >
                          View Candidate
                        </button>
                      </div>
                    </div>
                  ))}

                  {dailyActivityStats.timeline.length === 0 && (
                    <div className="p-10 text-center text-sm text-muted italic">
                      No candidate movements or actions recorded for this date period.
                    </div>
                  )}
                </div>
              </div>

            </div>
          )}

          {/* ========================================================= */}
          {/* SUB-TAB 3: RECRUITER SCORING                               */}
          {/* ========================================================= */}
          {dashboardSubTab === 'scoring' && (
            <div className="flex flex-col gap-6">

              {/* 4 Executive Requirement KPI Summary Cards */}
              <div className="lux-stagger grid grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2 md:gap-4">
                <ExecutiveKpiCard
                  label="Total Job Requirements"
                  value={positionScoringData.totalRequirements}
                  sub={`${positionScoringData.totalOpenings} Total Openings Target`}
                  icon={Briefcase}
                  tone="indigo"
                />
                <ExecutiveKpiCard
                  label="Overall Fulfillment Rate"
                  value={`${positionScoringData.overallFulfillmentRate}%`}
                  sub={`${positionScoringData.totalJoined} Hired / ${positionScoringData.totalOpenings} Openings`}
                  icon={CheckCircle2}
                  tone="emerald"
                />
                <ExecutiveKpiCard
                  label="100% Fulfilled Requirements"
                  value={positionScoringData.fulfilledRequirementsCount}
                  sub={`Out of ${positionScoringData.totalRequirements} Total Positions`}
                  icon={Award}
                  tone="blue"
                />
                <ExecutiveKpiCard
                  label="On-Time SLA Delivery"
                  value={`${positionScoringData.onTimeRate}%`}
                  sub={positionScoringData.overdueRequirementsCount > 0 ? `⚠️ ${positionScoringData.overdueRequirementsCount} Overdue Deadline` : '✅ All Positions Within SLA'}
                  icon={Clock}
                  tone={positionScoringData.overdueRequirementsCount > 0 ? 'amber' : 'emerald'}
                />
              </div>

              {/* Recruiter Requirement Delivery Scorecards Grid */}
              <div className="crm-saas-card p-3 flex flex-col gap-2">
                <div className="flex justify-between items-center flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <Award size={18} className="text-indigo-500 shrink-0" />
                    <h3 className="text-base font-bold m-0 text-ink">
                      Recruiter Requirement Delivery &amp; Fulfillment Scorecards
                    </h3>
                  </div>
                  <span className="text-xs text-muted">
                    Assigned Job Requirements • Openings vs Hired • SLA Compliance
                  </span>
                </div>

                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4">
                  {recruiterMetrics.map(rec => {
                    const recPositions = positionScoringData.allScoredPositions.filter(p => {
                      const pRec = (p.recruiter_assigned || '').trim().toLowerCase();
                      return pRec && (pRec === rec.key || pRec === rec.name.toLowerCase() || (rec.email && pRec === rec.email.toLowerCase()));
                    });
                    const recOpenings = recPositions.reduce((s, p) => s + p.openings, 0);
                    const recJoined = recPositions.reduce((s, p) => s + p.joinedCount, 0);
                    const recFulfillment = recOpenings > 0 ? Math.round((recJoined / recOpenings) * 100) : 0;
                    const recAvgScore = recPositions.length > 0 ? Math.round(recPositions.reduce((s, p) => s + p.totalScore, 0) / recPositions.length) : null;

                    return (
                      <div
                        key={`score-rec-${rec.key}`}
                        className="p-4 rounded-xl border border-solid border-line bg-surface flex flex-col gap-3.5 shadow-xs"
                      >
                        <div className="flex justify-between items-start gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-indigo-500 text-white flex items-center justify-center font-extrabold text-sm shrink-0">
                              {rec.name.substring(0, 2).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-ink truncate">
                                {rec.name}
                              </div>
                              <div className="text-xs text-muted truncate">
                                {rec.branch_code || 'General Staff'}
                              </div>
                            </div>
                          </div>

                          <span className="text-[11px] px-2.5 py-0.5 rounded-full font-bold bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 shrink-0 tabular-nums">
                            {recPositions.length} Requirements
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-2.5 bg-canvas rounded-lg text-center tabular-nums">
                          <div>
                            <div className="text-[10px] text-muted font-medium">Openings Target</div>
                            <div className="text-base font-extrabold text-ink mt-0.5">
                              {recOpenings}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-muted font-medium">Hired / Joined</div>
                            <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-400 mt-0.5">
                              {recJoined}
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] text-muted font-medium">Health Score</div>
                            <div className="text-base font-extrabold text-indigo-700 dark:text-indigo-400 mt-0.5">
                              {recAvgScore !== null ? `${recAvgScore}%` : '—'}
                            </div>
                          </div>
                        </div>

                        <div className="flex justify-between items-center text-xs tabular-nums">
                          <span className="text-muted">
                            Fulfillment:{' '}
                            <strong className={recFulfillment >= 80 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                              {recFulfillment}%
                            </strong>
                          </span>
                          <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                            rec.onTrackPct >= 90
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                              : 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300'
                          }`}>
                            {rec.onTrackPct}% SLA Compliance
                          </span>
                        </div>
                      </div>
                    );
                  })}
                  {recruiterMetrics.length === 0 && (
                    <div className="p-8 text-center text-sm text-muted col-span-full">
                      No recruiters registered or assigned yet.
                    </div>
                  )}
                </div>
              </div>

              {/* Comprehensive Created Job Requirements Scoring & Fulfillment Leaderboard */}
              <div className="crm-saas-card p-3 flex flex-col gap-2">
                <div className="flex justify-between items-center flex-wrap gap-3">
                  <div>
                    <h3 className="text-base font-bold m-0 text-ink flex items-center gap-2">
                      <Briefcase size={18} className="text-indigo-500 shrink-0" /> Created Job Requirements Scoring &amp; Fulfillment Leaderboard
                    </h3>
                    <div className="text-xs text-muted mt-1 tabular-nums">
                      Showing {positionScoringData.filteredPositions.length} of {positionScoringData.totalRequirements} created job requirements ranked by fulfillment rate, pipeline velocity &amp; deadline health.
                    </div>
                  </div>

                  {/* Global Universal Search & Filter Bar */}
                  <UniversalFilterBar
                    variant="embedded"
                    className="w-full"
                    searchValue={reqSearch}
                    onSearchChange={setReqSearch}
                    searchPlaceholder="Search requirement, role, dept..."
                    searchAriaLabel="Search job requirements"
                    filterSheetTitle="Requirement Filters"
                    activeFilterCount={
                      (reqFulfillmentFilter !== 'All' ? 1 : 0) +
                      (reqDeptFilter !== 'All' ? 1 : 0) +
                      (reqRecruiterFilter !== 'All' ? 1 : 0) +
                      (reqSort !== 'score_desc' ? 1 : 0)
                    }
                    onReset={() => {
                      setReqSearch('');
                      setReqFulfillmentFilter('All');
                      setReqDeptFilter('All');
                      setReqRecruiterFilter('All');
                      setReqSort('score_desc');
                    }}
                    filters={
                      <>
                        <select
                          aria-label="Fulfillment filter"
                          value={reqFulfillmentFilter}
                          onChange={(e) => setReqFulfillmentFilter(e.target.value)}
                          className={UFB_SELECT_CLASS}
                        >
                          <option value="All">All Requirements</option>
                          <option value="fulfilled">🏆 100% Fulfilled</option>
                          <option value="in_progress">🟡 In Progress</option>
                          <option value="unfilled">⏳ Unfilled (0 Joined)</option>
                          <option value="overdue">🔴 Overdue Deadline</option>
                        </select>

                        <select
                          aria-label="Department filter"
                          value={reqDeptFilter}
                          onChange={(e) => setReqDeptFilter(e.target.value)}
                          className={UFB_SELECT_CLASS}
                        >
                          <option value="All">All Departments</option>
                          {departments.map((d, idx) => (
                            <option key={`req-score-dept-${d}-${idx}`} value={d}>{d}</option>
                          ))}
                        </select>
                      </>
                    }
                    moreFilters={
                      <>
                        <select
                          aria-label="Recruiter filter"
                          value={reqRecruiterFilter}
                          onChange={(e) => setReqRecruiterFilter(e.target.value)}
                          className={`${UFB_SELECT_CLASS} w-full`}
                        >
                          <option value="All">All Recruiters</option>
                          {recruiterMetrics.map(r => (
                            <option key={`req-score-rec-${r.key}`} value={r.name}>{r.name}</option>
                          ))}
                        </select>

                        <select
                          aria-label="Sort requirements"
                          value={reqSort}
                          onChange={(e) => setReqSort(e.target.value)}
                          className={`${UFB_SELECT_CLASS} w-full`}
                        >
                          <option value="score_desc">Highest Health Score (Top)</option>
                          <option value="score_asc">Lowest Health Score</option>
                          <option value="openings_desc">Most Openings Target</option>
                          <option value="deadline_near">Urgent / Nearing Deadline</option>
                          <option value="title_asc">Position Title (A-Z)</option>
                        </select>
                      </>
                    }
                  />
                </div>

                {/* Table */}
              <PagedWorkspaceDataTable
                key={JSON.stringify([reqSearch, reqFulfillmentFilter, reqDeptFilter, reqRecruiterFilter, reqSort,
                  dashDatePreset, dashStartDate, dashEndDate, dashBranchFilter, dashDeptFilter, dashPosFilter, dashRecruiterFilter, dashStatusFilter])}
                id="recruiter_requirement_scores" label="Job requirement scores"
                rows={positionScoringData.filteredPositions}
                empty="No job requirements found matching the scoring filters."
                columns={[
                  ['requirement', 'Requirement & Code', 195], ['department', 'Department & Branch', 180],
                  ['owner', 'Assigned Recruiter', 160], ['hired', 'Openings vs Hired', 130, 95, 'center'],
                  ['pipeline', 'Candidate Pipeline', 185, 130, 'center'], ['sla', 'Target Deadline & SLA', 175, 120, 'center'],
                  ['score', 'Health Score & Grade', 145, 100, 'center'], ['stage', 'Stage', 140, 95, 'center'],
                  ['action', 'Action', 155, 120, 'center']
                ]}>
                {(pos, idx) => {
                        return (
                          <tr
                            key={pos.id || `req-score-row-${idx}`}
                            className={`hover:bg-canvas transition-colors ${idx % 2 === 1 ? 'bg-canvas/40' : ''}`}
                          >
                            {/* Requirement & Code */}
                            <td className="px-4 py-3">
                              <div className="font-bold text-ink">{pos.title}</div>
                              <div className="text-[11px] text-muted font-mono">
                                {pos.position_code || pos.id}
                              </div>
                            </td>

                            {/* Department & Branch */}
                            <td className="px-4 py-3">
                              <div className="font-semibold text-ink">
                                {pos.department || 'General'}
                              </div>
                              <div className="text-[11px] text-muted">
                                {pos.workspace_branch_code || pos.branch_code || 'All Branches'}
                              </div>
                            </td>

                            {/* Assigned Recruiter */}
                            <td className="px-4 py-3">
                              <div className="font-semibold text-ink">
                                {pos.recruiter_assigned || 'Unassigned'}
                              </div>
                            </td>

                            {/* Openings vs Hired Progress */}
                            <td className="px-4 py-3 min-w-[150px] tabular-nums">
                              <div className="flex justify-between text-xs mb-1">
                                <span className={`font-bold ${pos.isFulfilled ? 'text-emerald-700 dark:text-emerald-400' : 'text-ink'}`}>
                                  {pos.joinedCount} / {pos.openings} Hired
                                </span>
                                <span className={`font-extrabold ${pos.isFulfilled ? 'text-emerald-700 dark:text-emerald-400' : 'text-accent'}`}>
                                  {pos.fulfillmentPct}%
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-line rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    pos.isFulfilled ? 'bg-green-500' : (pos.isOverdue ? 'bg-red-500' : 'bg-accent')
                                  }`}
                                  style={{ width: `${pos.fulfillmentPct}%` }}
                                />
                              </div>
                            </td>

                            {/* Candidate Pipeline Depth */}
                            <td className="px-4 py-3 text-center tabular-nums">
                              <div className="flex gap-1.5 justify-center flex-wrap">
                                <span title="Total Candidates" className="text-[11px] px-1.5 py-0.5 rounded bg-canvas text-muted font-semibold">
                                  👥 {pos.totalApplicants}
                                </span>
                                <span title="Interviewed" className="text-[11px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300 font-semibold">
                                  🎤 {pos.interviewedCount}
                                </span>
                                <span title="Joined" className="text-[11px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 font-bold">
                                  ✅ {pos.joinedCount}
                                </span>
                              </div>
                            </td>

                            {/* Target Deadline & SLA */}
                            <td className="px-4 py-3 text-center tabular-nums">
                              <div className="text-xs font-semibold text-ink">
                                {pos.deadlineFormatted}
                              </div>
                              <div className="mt-1">
                                {pos.isFulfilled ? (
                                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300 font-bold">
                                    ✓ Fulfilled
                                  </span>
                                ) : pos.isOverdue ? (
                                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300 font-bold">
                                    ⚠️ Overdue ({Math.abs(pos.daysRemaining || 0)}d)
                                  </span>
                                ) : pos.daysRemaining !== null ? (
                                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300 font-bold">
                                    ⏳ {pos.daysRemaining} days left
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-muted">
                                    Ongoing
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Health Score & Grade */}
                            <td className="px-4 py-3 text-center tabular-nums">
                              <div
                                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-bold text-xs"
                                style={{ backgroundColor: pos.gradeBg, color: pos.gradeColor }}
                              >
                                <span>{pos.gradeIcon}</span>
                                <span>{pos.grade}</span>
                              </div>
                              <div className="text-[11px] text-muted mt-1 font-semibold">
                                Score: {pos.totalScore} / 100
                              </div>
                            </td>

                            {/* Stage */}
                            <td className="px-4 py-3 text-center">
                              <span className="text-[11px] px-2 py-0.5 rounded-md bg-canvas text-muted font-bold">
                                {pos.status || 'S01'}
                              </span>
                            </td>

                            {/* Action */}
                            <td className="px-4 py-3 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedPositionForDetails(pos);
                                  setIsPositionDetailsOpen(true);
                                }}
                                className="px-3 py-1.5 rounded-lg border border-solid border-accent bg-accent/10 hover:bg-accent hover:text-white text-accent text-xs font-bold cursor-pointer transition-colors"
                              >
                                View Requirement
                              </button>
                            </td>
                          </tr>
                        );
                }}
              </PagedWorkspaceDataTable>
              </div>

            </div>
          )}

        </div>
      ) : selectedStage === 'S00' || selectedStage === 'S01' ? (
        /* ==================== TAB: JOB POSITIONS ==================== */
        <div className="flex min-w-0 flex-col gap-2 h-full">

          {/* Top Search & Filter Bar with Status & Priority Count Pills */}
          <div className="crm-saas-card px-4 py-3.5 flex flex-col gap-3">

            {/* Global Universal Search & Filter Bar (Job Positions) */}
            <UniversalFilterBar
              variant="embedded"
              searchValue={searchTerm}
              onSearchChange={setSearchTerm}
              searchPlaceholder="Search openings by role, position code (POS-xxxx), department, recruiter..."
              searchAriaLabel="Search job openings"
              filterSheetTitle="Position Filters"
              activeFilterCount={(selectedPositionFilter !== 'All' ? 1 : 0) + (selectedRecruiterFilter !== 'All' ? 1 : 0) + (selectedStatusFilter !== 'All' ? 1 : 0)}
              onReset={isAnyCandidateFilterActive ? handleClearCandidateFilters : undefined}
              filters={
                <>
                  <select
                    aria-label="Job position filter"
                    value={selectedPositionFilter}
                    onChange={e => setSelectedPositionFilter(e.target.value)}
                    className={`${UFB_SELECT_CLASS} sm:max-w-[230px]`}
                  >
                    <option value="All">All Job Positions</option>
                    {positions.map(p => {
                      const posCode = formatPositionCode(p);
                      return (
                        <option key={p.id} value={p.id}>
                          {posCode ? `[${posCode}] ` : ''}{p.title} ({p.department})
                        </option>
                      );
                    })}
                  </select>

                  <select
                    aria-label="Recruiter filter"
                    value={selectedRecruiterFilter}
                    onChange={e => setSelectedRecruiterFilter(e.target.value)}
                    className={`${UFB_SELECT_CLASS} sm:max-w-[220px]`}
                  >
                    <option value="All">All Recruiters ({recruitersList.length})</option>
                    {recruitersList.map((r, idx) => {
                      const recVal = r.emp_name || r.name || r.email;
                      const displayName = r.emp_name
                        ? (r.emp_id && !r.emp_name.includes(r.emp_id) ? `${r.emp_name} (${r.emp_id})` : r.emp_name)
                        : (r.name || r.email);
                      return (
                        <option key={r.id || r.user_id || `pos-rec-${idx}`} value={recVal}>
                          👤 {displayName}
                        </option>
                      );
                    })}
                  </select>
                </>
              }
              actions={
                <span className="text-[13px] text-muted font-semibold whitespace-nowrap tabular-nums">
                  Showing <strong className="text-ink">{filteredPositions.length}</strong> of {stagePositionsPool.length} openings
                </span>
              }
            />

            {/* Bottom Row: Status / Urgency Count Pills */}
            <div className="flex gap-2 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap pb-0.5 items-center">
              <span className="shrink-0 text-[11px] font-bold text-muted uppercase tracking-wider whitespace-nowrap">
                Status / Priority:
              </span>

              {/* All Openings / Requirements Pill */}
              <button
                type="button"
                onClick={() => setSelectedStatusFilter('All')}
                className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 border border-solid whitespace-nowrap transition-all tabular-nums ${
                  selectedStatusFilter === 'All'
                    ? 'border-accent bg-accent text-white'
                    : 'border-line bg-canvas text-ink hover:border-line-strong'
                }`}
              >
                <span>{selectedStage === 'S00' ? 'All Requirements' : 'All Openings'}</span>
                <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${
                  selectedStatusFilter === 'All'
                    ? 'bg-white/25 text-white'
                    : 'bg-surface text-muted'
                }`}>
                  {stagePositionsPool.length}
                </span>
              </button>

              {/* S01 Specific Posting Status Pills */}
              {selectedStage === 'S01' ? (
                <>
                  {[
                    { key: 'Posted', label: '🟢 Posted / Live', color: '#16a34a' },
                    { key: 'Draft', label: '🟡 Draft JD', color: '#ca8a04' },
                    { key: 'Paused', label: '🟠 Paused', color: '#ea580c' },
                    { key: 'Closed', label: '🔴 Closed / Fulfilled', color: '#dc2626' }
                  ].map(opt => {
                    const count = stagePositionsPool.filter(pos => {
                      const posJoinedCount = candidates.filter(c => c.position_id === pos.id && (c.current_stage === 'S09' || c.current_stage >= 'S09')).length;
                      const posOpenings = parseInt(pos.openings, 10) || 1;
                      const isAutoClosed = posJoinedCount >= posOpenings;
                      const effectiveStatus = isAutoClosed ? 'Closed' : (pos.posting_status || 'Draft');
                      return effectiveStatus === opt.key;
                    }).length;

                    const isActive = selectedStatusFilter === opt.key;

                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setSelectedStatusFilter(curr => curr === opt.key ? 'All' : opt.key)}
                        className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 border border-solid whitespace-nowrap transition-all tabular-nums ${
                          isActive ? 'text-white' : 'border-line bg-canvas text-ink hover:border-line-strong'
                        }`}
                        style={isActive ? { borderColor: opt.color, backgroundColor: opt.color } : undefined}
                      >
                        <span>{opt.label}</span>
                        <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${
                          isActive ? 'bg-white/25 text-white' : 'bg-surface text-muted'
                        }`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}

                  <div className="w-px h-4 bg-line mx-1 shrink-0" />

                  {/* S01 Secondary Urgency & Assignment Pills */}
                  {[
                    { key: '🔴 High Urgency', label: 'High Urgency', color: '#ef4444' },
                    { key: 'Assigned', label: '👤 Assigned', color: '#3b82f6' },
                    { key: 'Unassigned', label: '⚠️ Unassigned', color: '#64748b' }
                  ].map(opt => {
                    const count = stagePositionsPool.filter(pos => {
                      if (opt.key === 'Assigned') return Boolean(pos.recruiter_assigned && pos.recruiter_assigned !== 'All');
                      if (opt.key === 'Unassigned') return !pos.recruiter_assigned || pos.recruiter_assigned === 'All';
                      return (pos.urgency || '') === opt.key;
                    }).length;

                    const isActive = selectedStatusFilter === opt.key;

                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setSelectedStatusFilter(curr => curr === opt.key ? 'All' : opt.key)}
                        className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 border border-solid whitespace-nowrap transition-all tabular-nums ${
                          isActive ? 'text-white' : 'border-line bg-canvas text-ink hover:border-line-strong'
                        }`}
                        style={isActive ? { borderColor: opt.color, backgroundColor: opt.color } : undefined}
                      >
                        <span>{opt.label}</span>
                        <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${
                          isActive ? 'bg-white/25 text-white' : 'bg-surface text-muted'
                        }`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </>
              ) : (
                /* S00 Specific Priority & Assignment Pills */
                <>
                  {[
                    { key: '🔴 High Urgency', label: 'High Urgency', color: '#ef4444' },
                    { key: '🟡 Medium Priority', label: 'Medium Priority', color: '#f59e0b' },
                    { key: '🟢 Normal', label: 'Normal Priority', color: '#10b981' },
                    { key: 'Assigned', label: '👤 Assigned', color: '#3b82f6' },
                    { key: 'Unassigned', label: '⚠️ Unassigned', color: '#64748b' }
                  ].map(opt => {
                    const count = stagePositionsPool.filter(pos => {
                      if (opt.key === 'Assigned') return Boolean(pos.recruiter_assigned && pos.recruiter_assigned !== 'All');
                      if (opt.key === 'Unassigned') return !pos.recruiter_assigned || pos.recruiter_assigned === 'All';
                      return (pos.urgency || '') === opt.key;
                    }).length;

                    const isActive = selectedStatusFilter === opt.key;

                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setSelectedStatusFilter(curr => curr === opt.key ? 'All' : opt.key)}
                        className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 border border-solid whitespace-nowrap transition-all tabular-nums ${
                          isActive ? 'text-white' : 'border-line bg-canvas text-ink hover:border-line-strong'
                        }`}
                        style={isActive ? { borderColor: opt.color, backgroundColor: opt.color } : undefined}
                      >
                        <span>{opt.label}</span>
                        <span className={`px-1.5 py-0.5 rounded-full text-[11px] font-bold ${
                          isActive ? 'bg-white/25 text-white' : 'bg-surface text-muted'
                        }`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </>
              )}
            </div>

          </div>

          {/* Job Positions Table Wrapper */}
          <div className="min-w-0 w-full overflow-auto max-h-[clamp(15rem,60dvh,46rem)] bg-surface rounded-xl border border-solid border-line relative shadow-xs">
          {filteredPositions.length === 0 ? (
            <div className="text-center p-12 text-muted">
              <h3 className="text-base font-bold text-ink m-0 mb-1.5">No Job Openings in this stage</h3>
              <p className="text-sm m-0">Either create a new position or shift existing positions to change their status.</p>
            </div>
          ) : (
            <MobileTableView id="Recruiter/RecruiterDashboard-1" hideToggle={true} view={recruiterTableView}><table data-column-resize-managed="true" className="w-full border-collapse text-left table-fixed" style={{ minWidth: `${getPosTotalTableWidth() - (selectedStage === 'S01' ? 0 : posColWidths.apply_link)}px` }}>
              <thead className="sticky top-0 z-10 bg-surface">
                <tr className="bg-surface border-b border-solid border-line">
                  <th style={{ width: `${posColWidths.actions || 140}px` }} className="px-3 py-2 text-[13px] font-bold text-muted text-center sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-center pr-2">
                      <span className="whitespace-normal break-words leading-snug">Actions</span>
                    </div>
                    <ColumnResizer colKey="actions" isResizing={posResizingCol === 'actions'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.title}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Job Title</span>
                    </div>
                    <ColumnResizer colKey="title" isResizing={posResizingCol === 'title'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.position_id}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Position Code</span>
                    </div>
                    <ColumnResizer colKey="position_id" isResizing={posResizingCol === 'position_id'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.department}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Department</span>
                    </div>
                    <ColumnResizer colKey="department" isResizing={posResizingCol === 'department'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.branch || 180}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Branch / Plant</span>
                    </div>
                    <ColumnResizer colKey="branch" isResizing={posResizingCol === 'branch'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.openings}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Openings</span>
                    </div>
                    <ColumnResizer colKey="openings" isResizing={posResizingCol === 'openings'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.salary}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Salary Range</span>
                    </div>
                    <ColumnResizer colKey="salary" isResizing={posResizingCol === 'salary'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.status}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Stage</span>
                    </div>
                    <ColumnResizer colKey="status" isResizing={posResizingCol === 'status'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.posting_status || 160}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">{selectedStage === 'S01' ? '📢 Posting Status' : 'Requirement Status'}</span>
                    </div>
                    <ColumnResizer colKey="posting_status" isResizing={posResizingCol === 'posting_status'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.posting_sources || 220}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">{selectedStage === 'S01' ? '🌐 Posting Channels' : 'Stage Details / Remarks'}</span>
                    </div>
                    <ColumnResizer colKey="posting_sources" isResizing={posResizingCol === 'posting_sources'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.jd}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Job Description (JD)</span>
                    </div>
                    <ColumnResizer colKey="jd" isResizing={posResizingCol === 'jd'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  {selectedStage === 'S01' && (
                    <th style={{ width: `${posColWidths.apply_link}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                      <div className="flex items-center justify-between pr-2">
                        <span className="whitespace-normal break-words leading-snug">🔗 Apply Link</span>
                      </div>
                      <ColumnResizer colKey="apply_link" isResizing={posResizingCol === 'apply_link'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                    </th>
                  )}
                  <th style={{ width: `${posColWidths.deadline}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Deadline</span>
                    </div>
                    <ColumnResizer colKey="deadline" isResizing={posResizingCol === 'deadline'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.planned_tat || 155}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">⏱️ Planned Target (IST)</span>
                    </div>
                    <ColumnResizer colKey="planned_tat" isResizing={posResizingCol === 'planned_tat'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.actual_logged || 155}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">📅 Actual Logged (IST)</span>
                    </div>
                    <ColumnResizer colKey="actual_logged" isResizing={posResizingCol === 'actual_logged'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.delay_status || 145}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">⚡ Delay Status</span>
                    </div>
                    <ColumnResizer colKey="delay_status" isResizing={posResizingCol === 'delay_status'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.interviewer}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Interviewer</span>
                    </div>
                    <ColumnResizer colKey="interviewer" isResizing={posResizingCol === 'interviewer'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ width: `${posColWidths.recruiter}px` }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">🎯 Recruiter Assigned</span>
                    </div>
                    <ColumnResizer colKey="recruiter" isResizing={posResizingCol === 'recruiter'} onResizeStart={handlePosResizeStart} onReset={resetPosColWidth} />
                  </th>
                  <th style={{ minWidth: RECRUITER_POSITIONS_MIN_COL_WIDTHS.created_by }} className="px-3 py-2 text-[13px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle">
                    <div className="flex items-center justify-between pr-2">
                      <span className="whitespace-normal break-words leading-snug">Created By</span>
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {paginatedPositions.map(pos => {
                  const posDeadlineObj = pos.deadline_date ? new Date(pos.deadline_date) : null;
                  const posCreatedObj = pos.created_at ? new Date(pos.created_at) : null;
                  const posPlannedObj = posDeadlineObj || (posCreatedObj ? new Date(posCreatedObj.getTime() + (24 * 60 * 60 * 1000)) : null);
                  const posActualObj = pos.updated_at ? new Date(pos.updated_at) : posCreatedObj;
                  const posPlannedStr = formatISTDateTime(posPlannedObj) || (pos.deadline_date ? new Date(pos.deadline_date).toLocaleDateString() : 'N/A');
                  const posActualStr = formatISTDateTime(posActualObj) || 'N/A';
                  const posDelay = getSlaDelayInfo(posPlannedObj, pos.status === 'S01' ? posActualObj : null);

                  return (
                    <tr key={pos.id} className="hover:bg-canvas/70 transition-colors">
                      <td style={{ width: `${posColWidths.actions || 140}px` }} className="px-3 py-2.5 text-center box-border align-top">
                        <div className="inline-flex flex-col items-center gap-1.5 justify-center">
                          {/* 👁️ Position Details */}
                          <button
                            type="button"
                            onClick={() => { setSelectedPositionForDetails(pos); setIsPositionDetailsOpen(true); }}
                            title="👁️ View Full Position Specs & Linked Applicants"
                            className="px-2 py-1.5 rounded-md border border-solid border-line bg-surface hover:bg-canvas cursor-pointer text-sm leading-none transition-colors"
                          >
                            👁️
                          </button>

                          {/* 👤+ Add Candidate */}
                          <button
                            type="button"
                            onClick={() => handleOpenAddCandidateForPosition(pos)}
                            title="👤+ Add Candidate for this Job Opening"
                            className="px-2 py-1.5 rounded-md border border-solid border-emerald-500 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer text-sm leading-none transition-colors"
                          >
                            👤+
                          </button>

                          {/* ✏️ Edit */}
                          <button
                            type="button"
                            onClick={() => handleOpenEditPosition(pos)}
                            disabled={!canEditStage(pos.status)}
                            title="✏️ Edit Position"
                            className="px-2 py-1.5 rounded-md border border-solid border-indigo-500 bg-surface hover:bg-indigo-50 dark:hover:bg-indigo-500/15 text-sm leading-none transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            ✏️
                          </button>

                          {/* 🙋 Claim / 🔓 Release */}
                          {(!pos.recruiter_assigned || pos.recruiter_assigned === 'All') ? (
                            <button
                              type="button"
                              onClick={() => handleClaimPosition(pos.id)}
                              disabled={!canEditStage(pos.status)}
                              title="🙋 Claim this Position"
                              className="px-2 py-1.5 rounded-md border border-solid border-emerald-500 bg-emerald-500 hover:bg-emerald-600 text-white text-sm leading-none transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              🙋
                            </button>
                          ) : (pos.recruiter_assigned?.toLowerCase().trim() === (userName || '').toLowerCase().trim()) ? (
                            <button
                              type="button"
                              onClick={() => { setSelectedPositionForDetails(pos); setIsPositionDetailsOpen(true); }}
                              disabled={!canEditStage(pos.status)}
                              title="🔓 Release Position back to Open Pool"
                              className="px-2 py-1.5 rounded-md border border-solid border-orange-500 bg-orange-50 dark:bg-orange-500/15 text-orange-700 dark:text-orange-300 text-sm leading-none transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              🔓
                            </button>
                          ) : null}
                        </div>
                      </td>
                      <td style={{ width: `${posColWidths.title}px` }} className="px-4 py-3 text-[13px] text-ink box-border whitespace-normal break-words leading-snug align-top">
                        <div className="flex flex-col gap-1.5">
                          <span className="font-bold text-ink" title={pos.title}>{pos.title}</span>
                          <div className="flex flex-wrap gap-1 items-center">
                            {pos.urgency && (
                              <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-canvas border border-solid border-line">
                                {pos.urgency}
                              </span>
                            )}
                            {pos.job_type && (
                              <span className="text-[11px] text-muted px-1.5 py-0.5 rounded bg-canvas border border-solid border-line">
                                💼 {pos.job_type}
                              </span>
                            )}
                            {pos.vacancy_reason && (
                              <span className="text-[11px] text-muted px-1.5 py-0.5 rounded bg-canvas border border-solid border-line">
                                🏷️ {pos.vacancy_reason}
                              </span>
                            )}
                            {pos.experience_required && pos.experience_required !== 'Any Experience' && (
                              <span className="text-[11px] text-muted px-1.5 py-0.5 rounded bg-canvas border border-solid border-line">
                                ⏳ {pos.experience_required}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td style={{ width: `${posColWidths.position_id}px` }} className="px-4 py-3 text-xs font-mono text-muted box-border align-top">
                        <div className="flex items-center gap-1 overflow-hidden">
                          <span className="whitespace-nowrap md:truncate" title={`Full ID: ${pos.id}`}>{pos.id ? `POS-${pos.id.substring(0, 8).toUpperCase()}` : 'N/A'}</span>
                          {pos.id && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(`POS-${pos.id.substring(0, 8).toUpperCase()}`);
                                alert('Position Code copied!');
                              }}
                              className="bg-transparent border-0 cursor-pointer px-1 py-0.5 text-muted hover:text-ink text-xs shrink-0"
                              title="Copy Position Code"
                            >
                              📋
                            </button>
                          )}
                        </div>
                      </td>
                      <td style={{ width: `${posColWidths.department}px` }} className="px-4 py-3 text-[13px] text-ink box-border whitespace-normal break-words leading-snug align-top" title={pos.department}>{pos.department}</td>
                      <td style={{ width: `${posColWidths.branch || 200}px` }} className="px-4 py-3 text-xs text-muted box-border whitespace-normal break-words align-top">
                        {(() => {
                          const rawVal = pos.branch_code || pos.workspace_branch_code || pos.company || '';
                          if (!rawVal || rawVal === 'All Branches') {
                            return (
                              <span className="inline-block px-2 py-0.5 rounded bg-canvas border border-solid border-line text-xs font-semibold">
                                All Branches
                              </span>
                            );
                          }
                          const standardStr = formatBranchStandard(rawVal, availableBranches);
                          const branchTooltip = formatBranchTooltip(rawVal, availableBranches) || standardStr;

                          return (
                            <span
                              className="inline-block w-fit text-[12px] font-bold font-mono text-ink bg-canvas border border-solid border-line px-2 py-0.5 rounded whitespace-nowrap"
                              title={branchTooltip}
                            >
                              {standardStr}
                            </span>
                          );
                        })()}
                      </td>
                      <td style={{ width: `${posColWidths.openings}px` }} className="px-4 py-3 text-[13px] font-semibold text-ink box-border align-top tabular-nums">{pos.openings}</td>
                      <td style={{ width: `${posColWidths.salary}px` }} className="px-4 py-3 text-[13px] text-ink box-border whitespace-normal break-words leading-snug align-top tabular-nums">
                        {pos.salary_min || pos.salary_max ? (
                          <span title={`${pos.salary_min ? `₹${pos.salary_min.toLocaleString('en-IN')}` : '0'} - ${pos.salary_max ? `₹${pos.salary_max.toLocaleString('en-IN')}` : 'Any'} / month`}>
                            {pos.salary_min ? `₹${pos.salary_min.toLocaleString('en-IN')}` : '0'} - {pos.salary_max ? `₹${pos.salary_max.toLocaleString('en-IN')}` : 'Any'} / month
                          </span>
                        ) : (
                          <span className="italic text-muted">Not Disclosed</span>
                        )}
                      </td>
                      {/* 8. Stage */}
                      <td style={{ width: `${posColWidths.status}px` }} className="px-4 py-3 text-[13px] box-border align-top">
                        <div className="flex flex-col gap-1.5">
                          <span className={`text-[11px] px-2 py-0.5 rounded-full font-bold inline-block whitespace-normal break-words leading-snug text-center ${
                            pos.status === 'S00'
                              ? 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                          }`}>
                            {pos.status === 'S00' ? 'S00: Requirement' : 'S01: Posted & Active'}
                          </span>

                          {/* Live Applicants Funnel Badge */}
                          {(() => {
                            const appCount = candidates.filter(c => c.position_id === pos.id).length;
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedPositionForDetails(pos);
                                  setIsPositionDetailsOpen(true);
                                }}
                                title="Click to view applicants in details"
                                className={`text-[11px] px-2 py-0.5 rounded-lg border border-solid border-line cursor-pointer font-semibold inline-flex items-center gap-1 tabular-nums transition-colors ${
                                  appCount > 0
                                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300 hover:bg-blue-100'
                                    : 'bg-canvas text-muted hover:text-ink'
                                }`}
                              >
                                👥 {appCount} {appCount === 1 ? 'Applicant' : 'Applicants'}
                              </button>
                            );
                          })()}
                        </div>
                      </td>

                      {/* 9. Stage Status (Posting Status in S01 / Requirement Status in S00) */}
                      <td style={{ width: `${posColWidths.posting_status || 160}px` }} className="px-3.5 py-3 text-xs box-border align-middle">
                        {selectedStage === 'S01' ? (() => {
                          const posJoinedCount = candidates.filter(c => c.position_id === pos.id && (c.current_stage === 'S09' || c.current_stage >= 'S09')).length;
                          const posOpenings = parseInt(pos.openings, 10) || 1;
                          const isAutoClosed = posJoinedCount >= posOpenings;
                          const effectiveStatus = isAutoClosed ? 'Closed' : (pos.posting_status || 'Draft');

                          const pillClass = effectiveStatus === 'Posted'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                            : effectiveStatus === 'Closed'
                            ? 'bg-red-50 text-red-700 border-red-300 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30'
                            : effectiveStatus === 'Paused'
                            ? 'bg-orange-50 text-orange-700 border-orange-300 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30'
                            : 'bg-yellow-50 text-yellow-700 border-yellow-300 dark:bg-yellow-500/15 dark:text-yellow-300 dark:border-yellow-500/30';
                          const dotClass = effectiveStatus === 'Posted' ? 'bg-green-500' : effectiveStatus === 'Closed' ? 'bg-red-500' : effectiveStatus === 'Paused' ? 'bg-orange-500' : 'bg-yellow-500';
                          const label = effectiveStatus === 'Posted' ? 'Posted' : effectiveStatus === 'Closed' ? 'Closed' : effectiveStatus === 'Paused' ? 'Paused' : 'Draft';

                          return (
                            <div className="flex flex-col gap-1 tabular-nums">
                              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border border-solid w-fit whitespace-nowrap ${pillClass}`}>
                                <span className={`w-[7px] h-[7px] rounded-full shrink-0 ${dotClass}`} />
                                {label}
                              </span>
                              <div className={`text-[11px] font-semibold ${isAutoClosed ? 'text-red-700 dark:text-red-400' : 'text-muted'}`}>
                                {isAutoClosed ? (
                                  <span>🎉 {posJoinedCount}/{posOpenings} Fulfilled (Closed)</span>
                                ) : (
                                  <span>🎯 {posJoinedCount}/{posOpenings} Joined</span>
                                )}
                              </div>
                            </div>
                          );
                        })() : (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-blue-50 text-blue-700 border border-solid border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0" />
                            Requirement Open
                          </span>
                        )}
                      </td>

                      {/* 10. Stage Details / Remarks (Posting Channels in S01 / Vacancy Details in S00) */}
                      <td style={{ width: `${posColWidths.posting_sources || 220}px` }} className="px-3.5 py-3 text-xs box-border align-middle">
                        {selectedStage === 'S01' ? (() => {
                          const sources = Array.isArray(pos.posting_sources) ? pos.posting_sources : [];
                          return (
                            <div className="flex gap-1 flex-wrap items-center">
                              {sources.length > 0 ? (
                                <>
                                  {sources.slice(0, 3).map((src, i) => (
                                    <span key={i} className="text-[11px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300 font-semibold whitespace-nowrap">
                                      {src}
                                    </span>
                                  ))}
                                  {sources.length > 3 && (
                                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-canvas border border-solid border-line text-muted font-semibold" title={sources.slice(3).join(', ')}>
                                      +{sources.length - 3} more
                                    </span>
                                  )}
                                </>
                              ) : (
                                <span className="text-xs text-muted italic">
                                  No channels tagged
                                </span>
                              )}
                            </div>
                          );
                        })() : (
                          <div className="text-xs text-muted leading-snug">
                            <div>🏷️ {pos.vacancy_reason || 'New Position'}</div>
                            <div className="text-[11px]">💼 {pos.job_type || 'Full Time'}</div>
                          </div>
                        )}
                      </td>

                      {/* 11. Job Description (JD) */}
                      <td style={{ width: `${posColWidths.jd}px` }} className="px-3.5 py-3 text-xs text-muted box-border align-top leading-snug">
                        {pos.jd_text ? (
                          <div>
                            <div className="line-clamp-3 whitespace-pre-line break-words leading-snug" title={pos.jd_text}>
                              {pos.jd_text}
                            </div>
                            {pos.jd_text.length > 70 && (
                              <button
                                type="button"
                                onClick={() => setSelectedJdPosition(pos)}
                                className="mt-1.5 px-2 py-0.5 rounded-md border border-solid border-line bg-canvas text-accent text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 hover:border-accent/50 transition-colors"
                                title="👁️ View Full Job Description"
                              >
                                👁️ View More
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="italic text-orange-700 dark:text-orange-400">⚠️ No JD logged — please edit.</span>
                        )}
                      </td>

                      {/* 12. Apply Link (S01 only) */}
                      {selectedStage === 'S01' && (
                        <td style={{ width: `${posColWidths.apply_link}px` }} className="px-4 py-3 text-[13px] box-border align-middle">
                          <div className="flex gap-1.5 items-center">
                            <button
                              type="button"
                              onClick={() => handleCopyApplyLink(pos.id)}
                              className={`text-xs px-2.5 py-1 rounded-md border border-solid cursor-pointer font-semibold text-white inline-flex items-center gap-1 transition-all ${
                                copiedPosId === pos.id
                                  ? 'bg-emerald-500 border-emerald-500'
                                  : 'bg-accent border-accent hover:opacity-90'
                              }`}
                              title="Copy application link"
                            >
                              {copiedPosId === pos.id ? 'Copied! ✓' : 'Copy'}
                            </button>
                            <a
                              href={`/apply/${pos.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-accent no-underline hover:underline text-xs font-semibold"
                            >
                              Open ↗
                            </a>
                          </div>
                        </td>
                      )}

                      {/* 13. Deadline */}
                      <td style={{ width: `${posColWidths.deadline}px` }} className="px-4 py-3 text-[13px] text-ink box-border whitespace-nowrap align-top tabular-nums">
                        {pos.deadline_date ? new Date(pos.deadline_date).toLocaleDateString() : <span className="italic text-muted">None</span>}
                      </td>

                      {/* 14. Planned TAT */}
                      <td style={{ width: `${posColWidths.planned_tat || 155}px` }} className="px-4 py-3 text-xs text-ink box-border whitespace-normal break-words leading-snug align-top tabular-nums">
                        <div className="font-semibold">{posPlannedStr}</div>
                        <div className="text-[11px] text-muted">Target Deadline</div>
                      </td>

                      {/* 15. Actual Logged */}
                      <td style={{ width: `${posColWidths.actual_logged || 155}px` }} className="px-4 py-3 text-xs text-ink box-border whitespace-normal break-words leading-snug align-top tabular-nums">
                        <div className="font-semibold">{posActualStr}</div>
                        <div className="text-[11px] text-muted">IST Entry</div>
                      </td>

                      {/* 16. Delay Status */}
                      <td style={{ width: `${posColWidths.delay_status || 145}px` }} className="px-4 py-3 text-xs box-border align-top">
                        <span
                          className="inline-block px-2 py-0.5 rounded-full font-bold text-[11px] whitespace-normal break-words leading-snug"
                          style={{ background: posDelay.bg, color: posDelay.color }}
                        >
                          {posDelay.badgeText}
                        </span>
                      </td>

                      {/* 17. Interviewer */}
                      <td style={{ width: `${posColWidths.interviewer}px` }} className="px-4 py-3 text-[13px] text-ink box-border whitespace-normal break-words leading-snug align-top" title={pos.interviewer_name || 'Not Assigned'}>
                        {pos.interviewer_name || <span className="italic text-muted">Not Assigned</span>}
                      </td>

                      {/* 18. Recruiter Assigned */}
                      <td style={{ width: `${posColWidths.recruiter}px` }} className="px-4 py-3 text-[13px] box-border align-top">
                        {pos.recruiter_assigned && pos.recruiter_assigned !== 'All' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300 text-xs max-w-full whitespace-normal break-words leading-snug" title={pos.recruiter_assigned}>👤 {pos.recruiter_assigned}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-semibold bg-yellow-100 text-yellow-800 dark:bg-yellow-500/15 dark:text-yellow-300 text-xs whitespace-normal break-words leading-snug">📢 All Recruiters</span>
                        )}
                      </td>
                    <td style={{ width: `${posColWidths.created_by}px` }} className="px-4 py-3 text-xs text-muted box-border truncate" title={pos.created_by || 'System'}>{pos.created_by || 'System'}</td>
                  </tr>
                );
              })}
              </tbody>
            </table></MobileTableView>
          )}
          </div>

          {/* Standard Bottom Table Pagination for Positions (S00 & S01) */}
          {filteredPositions.length > 0 && (
            <div className="mt-2">
              <StandardTablePagination
                currentPage={validPositionPage}
                totalRecords={filteredPositions.length}
                pageSize={pageSize === 'All' ? 100000 : Number(pageSize)}
                onPageChange={(p) => setCurrentPage(p)}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setCurrentPage(1);
                }}
              />
            </div>
          )}
        </div>
      ) : (
        /* ==================== TAB: CANDIDATE PIPELINE ==================== */
        <div className="flex min-w-0 flex-col gap-2 h-full">

          {/* Bar 2: Row 1 = Slim Single-Row Stage Pills, Row 2 = Embedded UniversalFilterBar */}
          <div className="crm-saas-card px-2.5 py-1.5 flex flex-col gap-1.5">

            {/* Row 1: Compact Single-Row Stage Pills (Click-to-Filter) */}
            <div className="flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-1 md:gap-0.5 bg-raised p-[3px] rounded-xl border border-solid border-line">
              {selectedStage === 'all_stages' ? (
                <>
                  {/* All Stages Pill */}
                  <button
                    type="button"
                    aria-pressed={selectedAllStagesPillFilter === 'All'}
                    onClick={() => setSelectedAllStagesPillFilter('All')}
                    className={`shrink-0 md:flex-1 justify-center px-2.5 md:px-1.5 py-1 rounded-lg border-0 cursor-pointer inline-flex items-center gap-1 text-xs font-semibold whitespace-nowrap transition tabular-nums ${
                      selectedAllStagesPillFilter === 'All'
                        ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink hover:bg-surface'
                    }`}
                  >
                    <span>All</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[11px] md:text-[10px] font-bold leading-none ${
                      selectedAllStagesPillFilter === 'All'
                        ? 'bg-white/25 text-white'
                        : 'bg-surface text-ink'
                    }`}>
                      {stageCandidatesPool.length}
                    </span>
                  </button>

                  {/* Each Stage Pill (S02 - S12) — short crisp code with full title tooltip */}
                  {CANDIDATE_STAGES.map(st => {
                    const count = candidates.filter(c => c.current_stage === st.id).length;
                    const isActive = selectedAllStagesPillFilter === st.id;
                    const fullName = st.label ? st.label.replace(/^S\d+\s*[—–-]\s*/, '') : (st.name || st.id);

                    return (
                      <button
                        key={st.id}
                        type="button"
                        title={`${st.id} — ${fullName}`}
                        aria-pressed={isActive}
                        onClick={() => {
                          const nextStage = selectedAllStagesPillFilter === st.id ? 'All' : st.id;
                          setSelectedAllStagesPillFilter(nextStage);
                          if (nextStage !== 'All' && selectedStatusFilter.includes('::') && !selectedStatusFilter.startsWith(`${nextStage}::`)) {
                            setSelectedStatusFilter('All');
                          }
                        }}
                        className={`shrink-0 md:flex-1 justify-center px-2 md:px-1 py-1 rounded-lg cursor-pointer inline-flex items-center gap-1 border border-solid text-xs whitespace-nowrap transition tabular-nums ${
                          isActive
                            ? 'border-accent bg-accent/15 text-ink font-bold shadow-xs'
                            : 'border-transparent bg-transparent text-muted hover:text-ink hover:bg-surface font-medium'
                        }`}
                      >
                        <span className="text-[11px] md:text-[10.5px] font-bold">{st.id}</span>
                        <span className={`px-1.5 py-0.5 rounded-full text-[11px] md:text-[10px] font-bold leading-none ${
                          isActive ? 'bg-accent text-white' : 'bg-surface text-ink'
                        }`}>
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </>
              ) : (
                <>
                  {/* All in Current Stage */}
                  <button
                    type="button"
                    onClick={() => setSelectedStatusFilter('All')}
                    className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1 border-0 whitespace-nowrap transition tabular-nums ${
                      selectedStatusFilter === 'All'
                        ? 'bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] shadow-xs'
                        : 'bg-transparent text-muted hover:text-ink hover:bg-surface'
                    }`}
                  >
                    <span>All</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-bold leading-none ${
                      selectedStatusFilter === 'All' ? 'bg-white/25 text-white' : 'bg-surface text-ink'
                    }`}>
                      {stageCandidatesPool.length}
                    </span>
                  </button>

                  {/* Stage-Specific Status Options */}
                  {(() => {
                    const standardOpts = getStatusOptions(selectedStage);
                    const existingStatuses = Array.from(new Set(stageCandidatesPool.map(c => c.candidate_status).filter(Boolean)));
                    const combined = Array.from(new Set([...standardOpts, ...existingStatuses]));

                    return combined.map(statusLabel => {
                      const count = stageCandidatesPool.filter(c => c.candidate_status === statusLabel).length;
                      const isActive = selectedStatusFilter === statusLabel;

                      let dotClass = 'bg-slate-500';
                      const lower = statusLabel.toLowerCase();
                      if (lower.includes('reject') || lower.includes('drop') || lower.includes('failed') || lower.includes('decline') || lower.includes('no show')) {
                        dotClass = 'bg-red-500';
                      } else if (lower.includes('selected') || lower.includes('passed') || lower.includes('approved') || lower.includes('agreed') || lower.includes('shortlist') || lower.includes('accepted') || lower.includes('joined') || lower.includes('completed')) {
                        dotClass = 'bg-emerald-500';
                      } else if (lower.includes('schedule') || lower.includes('pending') || lower.includes('negotiat') || lower.includes('review') || lower.includes('hold')) {
                        dotClass = 'bg-amber-500';
                      }

                      return (
                        <button
                          key={statusLabel}
                          type="button"
                          onClick={() => setSelectedStatusFilter(curr => curr === statusLabel ? 'All' : statusLabel)}
                          className={`shrink-0 px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer inline-flex items-center gap-1 border border-solid whitespace-nowrap transition tabular-nums ${
                            isActive
                              ? 'border-accent bg-accent/15 text-ink shadow-xs'
                              : 'border-transparent bg-transparent text-muted hover:text-ink hover:bg-surface'
                          }`}
                        >
                          <span className={`w-[7px] h-[7px] rounded-full inline-block shrink-0 ${isActive ? 'bg-accent' : dotClass}`} />
                          <span>{statusLabel}</span>
                          <span className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-bold leading-none ${
                            isActive ? 'bg-accent text-white' : 'bg-surface text-ink'
                          }`}>
                            {count}
                          </span>
                        </button>
                      );
                    });
                  })()}
                </>
              )}
            </div>

            {/* Row 2: Global Universal Search & Filter Bar (Candidates) */}
            <UniversalFilterBar
              variant="embedded"
              className="pt-1 border-0 border-t border-solid border-line"
              searchValue={searchTerm}
              onSearchChange={setSearchTerm}
              searchPlaceholder="Search name, phone, ID..."
              searchAriaLabel="Search candidates"
              searchClassName="sm:flex-[0_1_175px] lg:flex-[0_1_190px] min-w-[145px]"
              filterSheetTitle="Candidate Filters"
              activeFilterCount={candInlineFilterCount + candMoreFilterCount}
              moreFilterCount={candMoreFilterCount}
              onReset={handleClearCandidateFilters}
              showResetAlways={true}
              resetLabel="Reset"
              actions={
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setIsCandColumnModalOpen(false);
                        setIsCandMultiFilterOpen(prev => !prev);
                      }}
                      title="Advanced Multi-Column Filter (AND / OR)"
                      aria-label="Advanced Multi-Column Filter"
                      className={`h-9 w-9 p-0 rounded-lg border border-solid inline-flex items-center justify-center cursor-pointer relative transition-colors ${
                        candMultiFilterCount > 0 || isCandMultiFilterOpen
                          ? 'border-accent bg-accent/10 text-accent'
                          : 'border-line bg-surface hover:bg-raised text-ink'
                      }`}
                    >
                      <Filter size={15} />
                      {candMultiFilterCount > 0 && (
                        <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-white text-[10px] font-bold leading-none inline-flex items-center justify-center tabular-nums">
                          {candMultiFilterCount}
                        </span>
                      )}
                    </button>
                    <MultiColumnFilterModal
                      isOpen={isCandMultiFilterOpen}
                      onClose={() => setIsCandMultiFilterOpen(false)}
                      columns={RECRUITER_CANDIDATES_FILTER_COLUMNS}
                      filterRules={candMultiFilterRules}
                      conditionType={candMultiFilterCondition}
                      onApply={(rules, cond) => {
                        setCandMultiFilterRules(rules || {});
                        setCandMultiFilterCondition(cond || 'AND');
                      }}
                      onResetAll={() => {
                        setCandMultiFilterRules({});
                        setCandMultiFilterCondition('AND');
                      }}
                      getUniqueValues={getCandMultiFilterUniqueValues}
                    />
                  </div>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setIsCandMultiFilterOpen(false);
                        setIsCandColumnModalOpen(prev => !prev);
                      }}
                      title="Column Settings (Show / Hide / Reorder)"
                      aria-label="Column Settings"
                      className={`h-9 w-9 p-0 rounded-lg border border-solid inline-flex items-center justify-center cursor-pointer relative transition-colors ${
                        candHiddenColumnCount > 0 || isCandColumnModalOpen
                          ? 'border-accent bg-accent/10 text-accent'
                          : 'border-line bg-surface hover:bg-raised text-ink'
                      }`}
                    >
                      <Columns3 size={15} />
                      {candHiddenColumnCount > 0 && (
                        <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-white text-[10px] font-bold leading-none inline-flex items-center justify-center tabular-nums">
                          {candHiddenColumnCount}
                        </span>
                      )}
                    </button>
                    <ColumnSelectorModal
                      isOpen={isCandColumnModalOpen}
                      onClose={() => setIsCandColumnModalOpen(false)}
                      columns={candColumnOrder}
                      visibleColumns={candVisibleColumns}
                      onApply={handleApplyCandColumns}
                      onReset={handleResetCandColumns}
                    />
                  </div>
                </div>
              }
              filters={
                <>
                  <div className="w-full sm:w-auto sm:min-w-[125px]" title="Date Applied Range (Strict IST)">
                    <DateRangePicker
                      preset={candDatePreset}
                      startDate={candStartDate}
                      endDate={candEndDate}
                      onChange={({ preset, startDate, endDate }) => {
                        setCandDatePreset(preset);
                        setCandStartDate(startDate);
                        setCandEndDate(endDate);
                      }}
                      allowAllTime={true}
                      title="Filter by Date Applied (IST)"
                    />
                  </div>

                  <select
                    aria-label="Stage status filter"
                    value={selectedStatusFilter}
                    onChange={e => setSelectedStatusFilter(e.target.value)}
                    className={`${UFB_SELECT_CLASS} sm:max-w-[140px]`}
                  >
                    <option value="All">All Statuses</option>
                    {selectedStage === 'all_stages' ? (
                      candFilterOptions.statusGroups.map(grp => (
                        <optgroup key={grp.stageId} label={grp.stageLabel}>
                          {grp.items.map(item => (
                            <option key={item.value} value={item.value}>
                              {grp.stageId === 'Other' ? `${item.label} (${item.count})` : `${grp.stageId} · ${item.label} (${item.count})`}
                            </option>
                          ))}
                        </optgroup>
                      ))
                    ) : (
                      (candFilterOptions.statusGroups[0]?.items || []).map(item => (
                        <option key={item.value} value={item.value}>
                          {item.label} ({item.count})
                        </option>
                      ))
                    )}
                  </select>

                  <select
                    aria-label="SLA delay filter"
                    value={candDelayFilter}
                    onChange={e => setCandDelayFilter(e.target.value)}
                    className={`${UFB_SELECT_CLASS} sm:max-w-[96px]`}
                  >
                    <option value="All">All SLA</option>
                    <option value="delayed">🔴 Delayed</option>
                    <option value="on_track">🟢 On Track</option>
                  </select>

                  <select
                    aria-label="Job position filter"
                    value={selectedPositionFilter}
                    onChange={e => setSelectedPositionFilter(e.target.value)}
                    className={`${UFB_SELECT_CLASS} sm:max-w-[145px]`}
                  >
                    <option value="All">All Job Positions</option>
                    {positions.map(p => {
                      const posCode = formatPositionCode(p);
                      return (
                        <option key={p.id} value={p.id}>
                          {posCode ? `[${posCode}] ` : ''}{p.title} ({p.department})
                        </option>
                      );
                    })}
                  </select>

                  <select
                    aria-label="Recruiter filter"
                    value={selectedRecruiterFilter}
                    onChange={e => setSelectedRecruiterFilter(e.target.value)}
                    className={`${UFB_SELECT_CLASS} sm:max-w-[125px]`}
                  >
                    <option value="All">Recruiters ({recruitersList.length})</option>
                    {recruitersList.map((r, idx) => {
                      const recVal = r.emp_name || r.name || r.email;
                      const displayName = r.emp_name
                        ? (r.emp_id && !r.emp_name.includes(r.emp_id) ? `${r.emp_name} (${r.emp_id})` : r.emp_name)
                        : (r.name || r.email);
                      return (
                        <option key={r.id || r.user_id || `cand-rec-${idx}`} value={recVal}>
                          👤 {displayName}
                        </option>
                      );
                    })}
                  </select>
                </>
              }
              moreFilters={
                <div className="flex flex-col gap-2.5 min-w-[240px]">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">Department</label>
                    <select
                      aria-label="Department filter"
                      value={candDeptFilter}
                      onChange={e => setCandDeptFilter(e.target.value)}
                      className={`${UFB_SELECT_CLASS} w-full`}
                    >
                      <option value="All">All Departments</option>
                      {candFilterOptions.departments.map(dept => (
                        <option key={dept} value={dept}>{dept}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">Branch / Plant</label>
                    <UniversalBranchSelect
                      mode="filter"
                      allValue="All"
                      allLabel="All Branches"
                      value={candBranchFilter}
                      onChange={(val) => setCandBranchFilter(val || 'All')}
                      branches={availableBranches}
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">Resume</label>
                    <select
                      aria-label="Resume filter"
                      value={candResumeFilter}
                      onChange={e => setCandResumeFilter(e.target.value)}
                      className={`${UFB_SELECT_CLASS} w-full`}
                    >
                      <option value="All">All Candidates</option>
                      <option value="has">Has Resume</option>
                      <option value="none">No Resume</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">Interviewer</label>
                    <select
                      aria-label="Interviewer filter"
                      value={candInterviewerFilter}
                      onChange={e => setCandInterviewerFilter(e.target.value)}
                      className={`${UFB_SELECT_CLASS} w-full`}
                    >
                      <option value="All">All Interviewers</option>
                      <option value="unassigned">Not Assigned</option>
                      {candFilterOptions.interviewers.map(iv => (
                        <option key={iv} value={iv}>{iv}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">Expected Salary (₹/month)</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="0"
                        placeholder="Min ₹"
                        value={candSalaryMinFilter}
                        onChange={e => setCandSalaryMinFilter(e.target.value)}
                        className="crm-saas-input h-9 w-1/2 px-2 text-[12px] text-ink box-border tabular-nums"
                      />
                      <input
                        type="number"
                        min="0"
                        placeholder="Max ₹"
                        value={candSalaryMaxFilter}
                        onChange={e => setCandSalaryMaxFilter(e.target.value)}
                        className="crm-saas-input h-9 w-1/2 px-2 text-[12px] text-ink box-border tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">Current City</label>
                    <select
                      aria-label="Current city filter"
                      value={candCityFilter}
                      onChange={e => setCandCityFilter(e.target.value)}
                      className={`${UFB_SELECT_CLASS} w-full`}
                    >
                      <option value="All">All Cities</option>
                      {candFilterOptions.cities.map(city => (
                        <option key={city} value={city}>{city}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">Notice Period</label>
                    <select
                      aria-label="Notice period filter"
                      value={candNoticeFilter}
                      onChange={e => setCandNoticeFilter(e.target.value)}
                      className={`${UFB_SELECT_CLASS} w-full`}
                    >
                      <option value="All">All Notice Periods</option>
                      {candFilterOptions.notices.map(np => (
                        <option key={np} value={np}>{np}</option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">Follow-up / Callback</label>
                    <select
                      aria-label="Follow-up callback filter"
                      value={candFollowupFilter}
                      onChange={e => setCandFollowupFilter(e.target.value)}
                      className={`${UFB_SELECT_CLASS} w-full`}
                    >
                      <option value="All">All Candidates</option>
                      <option value="today">Today&apos;s Callbacks</option>
                      <option value="overdue">Overdue Callbacks</option>
                      <option value="upcoming">Upcoming Callbacks</option>
                      <option value="none">Callback Not Set</option>
                    </select>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-semibold text-muted">No Response Reason</label>
                    <select
                      aria-label="No response reason filter"
                      value={candNoRespReasonFilter}
                      onChange={e => setCandNoRespReasonFilter(e.target.value)}
                      className={`${UFB_SELECT_CLASS} w-full`}
                    >
                      <option value="All">All Reasons</option>
                      {candFilterOptions.noResponseReasons.map(nr => (
                        <option key={nr} value={nr}>{nr}</option>
                      ))}
                    </select>
                  </div>
                </div>
              }
            />

          </div>

          {/* Candidates Table */}
          {filteredCandidates.length === 0 ? (
            <div className="crm-saas-card py-8 px-4 text-center text-muted">
              <h3 className="text-sm font-bold text-ink m-0 mb-1">No Candidates in this Stage</h3>
              <p className="text-xs m-0">Either add a new candidate or update existing candidates' stages to shift them here.</p>
            </div>
          ) : (
            <div className="min-w-0 w-full overflow-auto max-h-[clamp(15rem,60dvh,46rem)] bg-surface rounded-xl border border-solid border-line relative shadow-xs">
              <MobileTableView id="Recruiter/RecruiterDashboard-2" hideToggle={true} view={recruiterTableView}><table
                data-column-resize-managed="true"
                className="border-collapse text-left table-fixed"
                style={{
                  width: '100%',
                  minWidth: `${candTableTotalWidth}px`,
                  tableLayout: 'fixed'
                }}
              >
                <colgroup>
                  {visibleOrderedCandColumns.map((col) => (
                    <col
                      key={col.key}
                      style={
                        col.key === candLastVisibleColKey
                          ? { width: 'auto' }
                          : { width: `${Number(candColWidths[col.key]) || RECRUITER_CANDIDATES_DEFAULT_COL_WIDTHS[col.key]}px` }
                      }
                    />
                  ))}
                </colgroup>
                <thead className="sticky top-0 z-10 bg-surface">
                  <tr className="bg-surface border-b border-solid border-line">
                    {visibleOrderedCandColumns.map((col) => {
                      const isLast = col.key === candLastVisibleColKey;
                      const colWidth = Number(candColWidths[col.key]) || RECRUITER_CANDIDATES_DEFAULT_COL_WIDTHS[col.key];
                      const headerMeta = {
                        actions: { label: 'Actions', title: 'Actions', center: true, nowrap: true },
                        name: { label: 'Candidate Name', title: 'Candidate Name' },
                        applying_for: { label: 'Applying For', title: 'Applying For' },
                        salary: { label: 'Salary Range', title: 'Salary Range (Position Budget, Current, Expected, Actual)' },
                        stage_status: { label: 'Stage Status', title: 'Stage Status' },
                        details: { label: 'Stage Details', title: 'Stage Details' },
                        last_remark: { label: 'Last Remark', title: 'Last Remark (latest HR note or call remark)' },
                        planned_tat: { label: '⏱️ Planned Target', title: '⏱️ Planned Target (IST)' },
                        actual_logged: { label: '📅 Actual Logged', title: '📅 Actual Logged (IST)' },
                        delay_status: { label: '⚡ Delay Status', title: '⚡ Delay Status' },
                        date: { label: 'Date Applied', title: 'Date Applied' }
                      }[col.key] || { label: col.label, title: col.label };
                      return (
                        <th
                          key={col.key}
                          style={isLast ? { minWidth: `${colWidth}px` } : { width: `${colWidth}px` }}
                          className={`${col.key === 'actions' ? 'px-1.5 text-center' : 'px-2'} py-1.5 text-[11px] font-bold text-muted sticky top-0 z-10 bg-surface shadow-[inset_0_-1px_0_var(--border-light)] box-border align-middle`}
                        >
                          <div className={`flex items-center ${headerMeta.center ? 'justify-center' : 'justify-between'} ${isLast || headerMeta.center ? '' : 'pr-2'} overflow-hidden min-w-0`}>
                            <span
                              className={`${headerMeta.nowrap ? 'whitespace-nowrap' : 'whitespace-normal [overflow-wrap:anywhere]'} leading-tight`}
                              title={headerMeta.title}
                            >
                              {headerMeta.label}
                            </span>
                          </div>
                          {!isLast && (
                            <ColumnResizer
                              colKey={col.key}
                              isResizing={candResizingCol === col.key}
                              onResizeStart={handleCandResizeStart}
                              onReset={resetCandColWidth}
                            />
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {paginatedCandidates.map(cand => {
                    const candCreatedObj = cand.created_at ? new Date(cand.created_at) : null;
                    const candStageObj = STAGES.find(s => s.id === (cand.current_stage || 'S02'));
                    const stageTatHours = candStageObj?.tat_hours || 24;
                    const candPlannedObj = candCreatedObj ? new Date(candCreatedObj.getTime() + (stageTatHours * 60 * 60 * 1000)) : null;
                    const candActualObj = cand.updated_at ? new Date(cand.updated_at) : candCreatedObj;
                    const candPlannedStr = formatISTDateTime(candPlannedObj) || 'N/A';
                    const candActualStr = formatISTDateTime(candActualObj) || 'N/A';
                    const candPlannedCompactStr = formatCompactISTDateTime(candPlannedObj) || 'N/A';
                    const candActualCompactStr = formatCompactISTDateTime(candActualObj) || 'N/A';
                    const candIsTerminal = isTerminalCandidateStatus(cand.candidate_status);
                    const candS09ActualObj = cand.current_stage === 'S09'
                      ? (cand.actual_joining_date ? new Date(`${cand.actual_joining_date}T23:59:59+05:30`) : candActualObj)
                      : null;
                    const candDelay = candIsTerminal
                      ? { isDelayed: false, badgeText: '⚪ Closed', color: '#475569', bg: '#e2e8f0' }
                      : getSlaDelayInfo(candPlannedObj, candS09ActualObj);
                    const candLatestNote = latestRemarksByCandidate[cand.id] || null;

                    // Resolve linked position & applicant profile for salary/code display
                    const linkedPos = positions.find(p => p.id === cand.position_id) || cand.recruitment_positions || null;
                    const posCodeStr = cand.position_id ? `POS-${cand.position_id.substring(0, 8).toUpperCase()}` : '';
                    let parsedDetailsObj = null;
                    if (cand.joining_details) {
                      try {
                        parsedDetailsObj = typeof cand.joining_details === 'string' ? JSON.parse(cand.joining_details) : cand.joining_details;
                      } catch (_) {}
                    }
                    const candProfObj = (cand.applicant_profile && typeof cand.applicant_profile === 'object')
                      ? cand.applicant_profile
                      : (parsedDetailsObj?.applicant_profile || {});
                    const currentSalaryVal = candProfObj?.current_salary || cand.current_salary || null;

                    const formatShortSalaryRange = (minV, maxV) => {
                      if (!minV && !maxV) return null;
                      if (minV && maxV) return `₹${formatCompactSalaryShort(minV)}–${formatCompactSalaryShort(maxV)}/m`;
                      if (minV) return `₹${formatCompactSalaryShort(minV)}+/m`;
                      return `≤₹${formatCompactSalaryShort(maxV)}/m`;
                    };
                    const formatFullSalaryRange = (minV, maxV) => {
                      if (!minV && !maxV) return '';
                      return `${minV ? `₹${Number(minV).toLocaleString('en-IN')}` : '0'} - ${maxV ? `₹${Number(maxV).toLocaleString('en-IN')}` : 'Any'} / month`;
                    };
                    const posBudgetShort = formatShortSalaryRange(linkedPos?.salary_min, linkedPos?.salary_max);
                    const posBudgetFull = formatFullSalaryRange(linkedPos?.salary_min, linkedPos?.salary_max);
                    const expSalaryShort = formatShortSalaryRange(cand.expected_salary_min, cand.expected_salary_max);
                    const expSalaryFull = formatFullSalaryRange(cand.expected_salary_min, cand.expected_salary_max);

                    // Compute stage details cell
                    let stageDetailsText = <span className="italic text-muted">No remarks logged.</span>;
                    let stageDetailsTitle = 'No remarks logged.';
                    if (cand.current_stage === 'S02') {
                      stageDetailsText = <span className="text-muted">Registered in S02 - Resume Filtered</span>;
                      stageDetailsTitle = 'Registered in S02 - Resume Filtered';
                    } else if (cand.current_stage === 'S03') {
                      stageDetailsTitle = `Interviewer: ${cand.interviewer_name || 'Not assigned'}${cand.interview_feedback ? ` | Feedback: "${cand.interview_feedback}"` : ' | Feedback: Pending comments'}`;
                      stageDetailsText = (
                        <div className="flex flex-col gap-0 min-w-0">
                          <div className="whitespace-normal [overflow-wrap:anywhere]">🗣️ <strong>{cand.interviewer_name || 'Not assigned'}</strong></div>
                          <div className="whitespace-normal [overflow-wrap:anywhere]">
                            {cand.interview_feedback ? (
                              <span className="italic">"{cand.interview_feedback}"</span>
                            ) : (
                              <span className="text-orange-700 dark:text-orange-400 italic">Pending comments</span>
                            )}
                          </div>
                        </div>
                      );
                    } else if (cand.current_stage === 'S04') {
                      stageDetailsTitle = cand.test_results ? `Test Score: ${cand.test_results}` : 'Test Results Awaiting Update';
                      stageDetailsText = cand.test_results ? (
                        <span className="whitespace-normal [overflow-wrap:anywhere]">📊 Test Score: <strong className="tabular-nums">{cand.test_results}</strong></span>
                      ) : (
                        <span className="text-blue-700 dark:text-blue-400">Test Results Awaiting Update</span>
                      );
                    } else if (cand.current_stage === 'S05') {
                      stageDetailsTitle = `ED Approval: ${cand.ed_approval_status}`;
                      stageDetailsText = (
                        <span className="whitespace-normal [overflow-wrap:anywhere]">
                          🔑 ED:{' '}
                          <strong className={
                            cand.ed_approval_status === 'Approved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : cand.ed_approval_status === 'Rejected'
                              ? 'text-red-700 dark:text-red-400'
                              : 'text-orange-700 dark:text-orange-400'
                          }>
                            {cand.ed_approval_status}
                          </strong>
                        </span>
                      );
                    } else if (cand.current_stage === 'S06') {
                      stageDetailsTitle = [
                        cand.actual_salary ? `Actual Salary: ₹${cand.actual_salary.toLocaleString('en-IN')} / month` : null,
                        `Structure: ${cand.salary_negotiation_details || 'Negotiation in progress'}`
                      ].filter(Boolean).join(' | ');
                      stageDetailsText = (
                        <div className="flex flex-col gap-0 tabular-nums min-w-0">
                          {cand.actual_salary && <div className="font-semibold text-emerald-700 dark:text-emerald-400 whitespace-normal [overflow-wrap:anywhere]">💵 ₹{cand.actual_salary.toLocaleString('en-IN')}/mo</div>}
                          <div className="whitespace-normal [overflow-wrap:anywhere]">💰 {cand.salary_negotiation_details || <span className="text-fuchsia-700 dark:text-fuchsia-400 italic">Negotiation in progress</span>}</div>
                        </div>
                      );
                    } else if (cand.current_stage === 'S07') {
                      stageDetailsTitle = 'Structure Approved (ED Shortlisted)';
                      stageDetailsText = <span className="text-emerald-700 dark:text-emerald-400 font-semibold whitespace-normal [overflow-wrap:anywhere]">✓ Structure Approved (ED Shortlisted)</span>;
                    } else if (cand.current_stage === 'S08') {
                      const fmtJoin = formatDDMMYYYY(cand.joining_date);
                      stageDetailsTitle = `Offer/LOI Status: ${cand.loi_status}${fmtJoin ? ` | Expected Joining: ${fmtJoin}` : ''}`;
                      stageDetailsText = (
                        <div className="flex flex-col gap-0 tabular-nums min-w-0">
                          <span className="whitespace-normal [overflow-wrap:anywhere]">✉️ LOI: <strong>{cand.loi_status}</strong></span>
                          {fmtJoin && <span className="text-muted text-[10px] whitespace-normal [overflow-wrap:anywhere]">📅 Join: <strong>{fmtJoin}</strong></span>}
                        </div>
                      );
                    } else if (cand.current_stage === 'S09') {
                      const fmtJoined = formatDDMMYYYY(cand.actual_joining_date);
                      const s09StatusLower = String(cand.candidate_status || '').toLowerCase();
                      const rawDetailsText = cand.joining_details && !String(cand.joining_details).trim().startsWith('{')
                        ? String(cand.joining_details).trim()
                        : '';
                      const s09FallbackLabel = s09StatusLower.includes('no show')
                        ? 'Candidate did not join'
                        : s09StatusLower.includes('pending')
                        ? 'Awaiting candidate joining'
                        : 'Joined - Awaiting onboarding checklist';
                      const s09FallbackClass = s09StatusLower.includes('no show')
                        ? 'text-red-700 dark:text-red-400'
                        : s09StatusLower.includes('pending')
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400';
                      stageDetailsTitle = [
                        fmtJoined ? `Joined Date: ${fmtJoined}` : null,
                        rawDetailsText ? `Details: ${rawDetailsText}` : s09FallbackLabel
                      ].filter(Boolean).join(' | ');
                      stageDetailsText = (
                        <div className="flex flex-col gap-0 tabular-nums min-w-0">
                          {fmtJoined && <span className="text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold whitespace-normal [overflow-wrap:anywhere]">📅 Joined: {fmtJoined}</span>}
                          {rawDetailsText ? (
                            <span className="whitespace-normal [overflow-wrap:anywhere]">🤝 {rawDetailsText}</span>
                          ) : (
                            <span className={`${s09FallbackClass} whitespace-normal [overflow-wrap:anywhere]`}>{s09FallbackLabel}</span>
                          )}
                        </div>
                      );
                    } else if (cand.current_stage === 'S10') {
                      const s10Data = parsedDetailsObj?.s10_doc_collection || {};
                      const collectedCount = Object.values(s10Data.checklist || {}).filter(Boolean).length;
                      stageDetailsTitle = `Docs: ${cand.candidate_status || s10Data.status || 'Pending Documents'} (${collectedCount}/8 Collected)`;
                      stageDetailsText = (
                        <div className="flex flex-col gap-0 tabular-nums min-w-0">
                          <div className="whitespace-normal [overflow-wrap:anywhere]">📁 <strong>{cand.candidate_status || s10Data.status || 'Pending Documents'}</strong></div>
                          <div className={`text-[10px] ${collectedCount >= 8 ? 'text-emerald-700 dark:text-emerald-400' : 'text-orange-700 dark:text-orange-400'}`}>
                            ✓ {collectedCount}/8 Docs
                          </div>
                        </div>
                      );
                    } else if (cand.current_stage === 'S11') {
                      const s11Data = parsedDetailsObj?.s11_emp_mapping || {};
                      stageDetailsTitle = `Emp ID: ${s11Data.employee_id || cand.employee_id || 'Pending Generation'}${s11Data.assigned_branch ? ` | ${s11Data.assigned_branch}` : ''}${s11Data.reporting_manager ? ` | HOD: ${s11Data.reporting_manager}` : ''}`;
                      stageDetailsText = (
                        <div className="flex flex-col gap-0 min-w-0">
                          <div className="whitespace-normal [overflow-wrap:anywhere]">🆔 <strong className="text-indigo-800 dark:text-indigo-300 font-mono">{s11Data.employee_id || cand.employee_id || 'Pending'}</strong></div>
                          {(s11Data.assigned_branch || s11Data.reporting_manager) && (
                            <div className="text-[10px] text-muted whitespace-normal [overflow-wrap:anywhere]">
                              {s11Data.assigned_branch ? `📍 ${s11Data.assigned_branch}` : ''}{s11Data.assigned_branch && s11Data.reporting_manager ? ' · ' : ''}{s11Data.reporting_manager ? `👤 ${s11Data.reporting_manager}` : ''}
                            </div>
                          )}
                        </div>
                      );
                    } else if (cand.current_stage === 'S12') {
                      const s12Data = parsedDetailsObj?.s12_working_rating || {};
                      const ratingVal = s12Data.rating ? Number(s12Data.rating) : null;
                      stageDetailsTitle = `Rating: ${ratingVal ? ratingVal.toFixed(1) : 'Awaiting Review'} | ${s12Data.probation_status || cand.candidate_status || 'Under Probation'}${s12Data.remarks ? ` | "${s12Data.remarks}"` : ''}`;
                      stageDetailsText = (
                        <div className="flex flex-col gap-0 tabular-nums min-w-0">
                          <div className="whitespace-normal [overflow-wrap:anywhere]">
                            ⭐ {ratingVal ? (
                              <strong className="text-amber-700 dark:text-amber-400">{'⭐'.repeat(Math.min(5, Math.max(1, Math.round(ratingVal))))} ({ratingVal.toFixed(1)})</strong>
                            ) : (
                              <span className="text-muted">Awaiting Review</span>
                            )}
                          </div>
                          <div className={`text-[10px] font-semibold whitespace-normal [overflow-wrap:anywhere] ${s12Data.probation_status?.includes('Confirmed') ? 'text-emerald-700 dark:text-emerald-400' : 'text-indigo-700 dark:text-indigo-400'}`}>
                            {s12Data.probation_status || cand.candidate_status || 'Under Probation'}
                          </div>
                          {s12Data.remarks && <div className="text-[10px] italic text-muted whitespace-normal [overflow-wrap:anywhere]">"{s12Data.remarks}"</div>}
                        </div>
                      );
                    }

                    const candCopyToken = `cand-${cand.id}`;
                    const posCopyToken = `pos-${cand.id}`;

                    const candCellsByKey = {
                      actions: (
                        <td key="actions" className="px-1 py-1.5 text-center box-border align-middle overflow-hidden">
                          <div className="flex flex-wrap items-center gap-1 justify-center">
                            {/* 📝 Edit & Profile Details */}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCandidate(cand);
                                setCandidateProfileInitialView('details');
                                setIsProfileOpen(true);
                              }}
                              title="📝 Edit Candidate Profile & Submit Stage Form"
                              className="w-[22px] h-[22px] p-0 inline-flex items-center justify-center rounded border border-solid border-line bg-surface hover:bg-canvas cursor-pointer text-[11px] leading-none transition-colors shrink-0"
                            >
                              📝
                            </button>

                            {/* 📜 Stage History & Audit Table */}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCandidateForHistory(cand);
                                setIsHistoryModalOpen(true);
                              }}
                              title="📜 View Candidate Stage History & Audit Table"
                              className="w-[22px] h-[22px] p-0 inline-flex items-center justify-center rounded border border-solid border-line bg-surface hover:bg-canvas cursor-pointer text-[11px] leading-none transition-colors shrink-0"
                            >
                              📜
                            </button>

                            {/* 🔀 Stage Force-Change (Admin / Manager Only) */}
                            <button
                              type="button"
                              onClick={() => {
                                if (!isManagerOrAdmin) {
                                  alert("🔒 Stage Force-Change is restricted to Admin & HR Manager only. Standard recruiters must advance stages by submitting evaluations in Edit (📝).");
                                  return;
                                }
                                setStageChangeCandidate(cand);
                                setTargetStageOverride(cand.current_stage || 'S02');
                                setStageOverrideReason('');
                                setIsStageChangeModalOpen(true);
                              }}
                              title={isManagerOrAdmin ? "🔀 Admin / Manager Force Stage Change" : "🔒 Stage Force-Change (Admin/Manager Only)"}
                              className={`w-[22px] h-[22px] p-0 inline-flex items-center justify-center rounded border border-solid border-line text-[11px] leading-none transition-colors shrink-0 ${
                                isManagerOrAdmin
                                  ? 'bg-surface hover:bg-canvas cursor-pointer opacity-100'
                                  : 'bg-canvas cursor-not-allowed opacity-45'
                              }`}
                            >
                              🔀
                            </button>
                          </div>
                        </td>
                      ),
                      name: (
                        <td key="name" className="px-2 py-1.5 box-border align-middle overflow-hidden">
                          <div className="flex flex-wrap items-center gap-1 mb-0.5 min-w-0">
                            {cand.candidate_code && (
                              <span
                                className="inline-flex items-center gap-1 max-w-full text-[9.5px] font-mono px-1 py-0 rounded bg-canvas border border-solid border-line text-muted leading-[14px]"
                                title={`Candidate ID: ${cand.candidate_code}`}
                              >
                                <span className="whitespace-normal [overflow-wrap:anywhere]">{cand.candidate_code}</span>
                                <button
                                  type="button"
                                  data-no-row-dblclick="true"
                                  onClick={(e) => handleCopyTableId(e, candCopyToken, cand.candidate_code)}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                  title={copiedTableToken === candCopyToken ? 'Copied!' : 'Copy Candidate ID'}
                                  aria-label="Copy Candidate ID"
                                  className={`p-0 bg-transparent border-0 cursor-pointer inline-flex items-center justify-center shrink-0 transition-colors ${
                                    copiedTableToken === candCopyToken ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted hover:text-accent'
                                  }`}
                                >
                                  {copiedTableToken === candCopyToken ? <Check size={10} /> : <Copy size={10} />}
                                </button>
                              </span>
                            )}
                            {cand.resume_url ? (
                              <a
                                href={cand.resume_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                data-no-row-dblclick="true"
                                onClick={(e) => e.stopPropagation()}
                                onDoubleClick={(e) => e.stopPropagation()}
                                title="View Resume"
                                aria-label="View Resume"
                                className="w-[18px] h-[18px] inline-flex items-center justify-center rounded bg-canvas border border-solid border-line hover:border-accent text-accent no-underline shrink-0 transition-colors"
                              >
                                <FileText size={11} />
                              </a>
                            ) : (
                              <span
                                title="No Resume Uploaded"
                                aria-label="No Resume Uploaded"
                                className="w-[18px] h-[18px] inline-flex items-center justify-center rounded bg-canvas/60 border border-solid border-line text-muted opacity-40 shrink-0"
                              >
                                <FileText size={11} />
                              </span>
                            )}
                          </div>
                          <div>
                            <span
                              className="font-semibold text-ink text-[12px] leading-[15px] whitespace-normal [overflow-wrap:anywhere]"
                              title={cand.name}
                            >
                              {cand.name}
                            </span>
                          </div>
                          {cand.phone && (
                            <div className="text-[10.5px] leading-[13px] text-muted mt-0.5 tabular-nums whitespace-normal [overflow-wrap:anywhere]" title={cleanPhoneDisplay(cand.phone)}>
                              📞 {cleanPhoneDisplay(cand.phone)}
                            </div>
                          )}
                          {cand.email && (
                            <div className="text-[10.5px] leading-[13px] text-muted mt-0.5 whitespace-normal [overflow-wrap:anywhere]" title={cand.email}>
                              ✉️ {cand.email}
                            </div>
                          )}
                          {(cand.total_experience || cand.current_city || cand.highest_qualification || cand.notice_period) && (
                            <div className="text-[9.5px] leading-[12px] text-muted mt-0.5 flex flex-wrap gap-x-1.5 gap-y-0.5 items-center min-w-0">
                              {cand.total_experience && <span className="whitespace-normal [overflow-wrap:anywhere]" title={`Total Experience: ${cand.total_experience}`}>💼 {cand.total_experience}</span>}
                              {cand.highest_qualification && <span className="whitespace-normal [overflow-wrap:anywhere]" title={`Highest Qualification: ${cand.highest_qualification}`}>🎓 {cand.highest_qualification}</span>}
                              {cand.current_city && <span className="whitespace-normal [overflow-wrap:anywhere]" title={`Current City: ${cand.current_city}`}>📍 {cand.current_city}</span>}
                              {cand.notice_period && <span className="text-sky-600 dark:text-sky-400 whitespace-normal [overflow-wrap:anywhere]" title={`Notice Period: ${cand.notice_period}`}>⏳ {cand.notice_period}</span>}
                            </div>
                          )}
                        </td>
                      ),
                      applying_for: (
                        <td key="applying_for" className="px-2 py-1.5 text-ink box-border align-middle overflow-hidden">
                          {posCodeStr && (
                            <div className="mb-0.5">
                              <span
                                className="inline-flex items-center gap-1 max-w-full text-[9.5px] font-mono px-1 py-0 rounded bg-canvas border border-solid border-line text-muted leading-[14px]"
                                title={`Position ID: ${posCodeStr} (Full: ${cand.position_id})`}
                              >
                                <span className="whitespace-normal [overflow-wrap:anywhere]">{posCodeStr}</span>
                                <button
                                  type="button"
                                  data-no-row-dblclick="true"
                                  onClick={(e) => handleCopyTableId(e, posCopyToken, posCodeStr)}
                                  onDoubleClick={(e) => e.stopPropagation()}
                                  title={copiedTableToken === posCopyToken ? 'Copied!' : 'Copy Position ID'}
                                  aria-label="Copy Position ID"
                                  className={`p-0 bg-transparent border-0 cursor-pointer inline-flex items-center justify-center shrink-0 transition-colors ${
                                    copiedTableToken === posCopyToken ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted hover:text-accent'
                                  }`}
                                >
                                  {copiedTableToken === posCopyToken ? <Check size={10} /> : <Copy size={10} />}
                                </button>
                              </span>
                            </div>
                          )}
                          <div className="text-[11.5px] font-semibold leading-[14px] whitespace-normal [overflow-wrap:anywhere]" title={linkedPos?.title || cand.recruitment_positions?.title || 'Unknown'}>
                            {linkedPos?.title || cand.recruitment_positions?.title || 'Unknown'}
                          </div>
                          {(linkedPos?.department || cand.recruitment_positions?.department) && (
                            <div className="text-[10px] leading-[13px] text-muted mt-0.5 whitespace-normal [overflow-wrap:anywhere]" title={linkedPos?.department || cand.recruitment_positions?.department}>
                              {linkedPos?.department || cand.recruitment_positions?.department}
                            </div>
                          )}
                        </td>
                      ),
                      salary: (
                        <td key="salary" className="px-2 py-1.5 box-border align-middle overflow-hidden tabular-nums">
                          <div className="flex flex-col gap-0.5 text-[10px] leading-[13px]">
                            <div
                              className="whitespace-normal [overflow-wrap:anywhere]"
                              title={posBudgetFull ? `Position Budget: ${posBudgetFull}` : 'Position Budget: Not set'}
                            >
                              <span className="text-muted font-medium">Pos: </span>
                              <span className={posBudgetShort ? 'text-ink font-semibold' : 'text-muted/60'}>
                                {posBudgetShort || '—'}
                              </span>
                            </div>
                            <div
                              className="whitespace-normal [overflow-wrap:anywhere]"
                              title={currentSalaryVal ? `Current Salary: ₹${Number(currentSalaryVal).toLocaleString('en-IN')} / month` : 'Current Salary: Not set'}
                            >
                              <span className="text-muted font-medium">Cur: </span>
                              <span className={currentSalaryVal ? 'text-sky-700 dark:text-sky-400 font-semibold' : 'text-muted/60'}>
                                {currentSalaryVal ? `₹${formatCompactSalaryShort(currentSalaryVal)}/m` : '—'}
                              </span>
                            </div>
                            <div
                              className="whitespace-normal [overflow-wrap:anywhere]"
                              title={expSalaryFull ? `Expected Salary: ${expSalaryFull}` : 'Expected Salary: Not set'}
                            >
                              <span className="text-muted font-medium">Exp: </span>
                              <span className={expSalaryShort ? 'text-teal-700 dark:text-teal-400 font-semibold' : 'text-muted/60'}>
                                {expSalaryShort || '—'}
                              </span>
                            </div>
                            <div
                              className="whitespace-normal [overflow-wrap:anywhere]"
                              title={cand.actual_salary ? `Actual / Negotiated Salary: ₹${Number(cand.actual_salary).toLocaleString('en-IN')} / month` : 'Actual / Negotiated Salary: Not set'}
                            >
                              <span className="text-muted font-medium">Act: </span>
                              <span className={cand.actual_salary ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : 'text-muted/60'}>
                                {cand.actual_salary ? `₹${formatCompactSalaryShort(cand.actual_salary)}/m` : '—'}
                              </span>
                            </div>
                          </div>
                        </td>
                      ),
                      stage_status: (
                        <td key="stage_status" className="px-2 py-1.5 box-border align-middle overflow-hidden">
                          {(() => {
                            const statusText = cand.candidate_status || getStatusOptions(cand.current_stage || 'S02')[0] || 'Pending';
                            const isNegative = statusText.includes('Rejected') || statusText.includes('Failed') || statusText.includes('Dropped') || statusText.includes('No Show') || statusText.includes('Declined');
                            const isPositive = statusText.includes('Cleared') || statusText.includes('Passed') || statusText.includes('Approved') || statusText.includes('Agreed') || statusText.includes('Shortlisted') || statusText.includes('Joined') || statusText.includes('Selected') || statusText.includes('Accepted');
                            const isNoResponse = statusText === 'No Response';
                            const isReSchedule = statusText === 'ReSchedule';

                            const statusPillClass = isNoResponse
                              ? 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30'
                              : isReSchedule
                              ? 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30'
                              : isNegative
                              ? 'bg-red-100 text-red-800 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30'
                              : isPositive
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                              : 'bg-yellow-100 text-yellow-800 border-yellow-200 dark:bg-yellow-500/15 dark:text-yellow-300 dark:border-yellow-500/30';
                            const dotClass = isNoResponse ? 'bg-orange-500' : isReSchedule ? 'bg-indigo-500' : isNegative ? 'bg-red-500' : isPositive ? 'bg-green-500' : 'bg-yellow-500';

                            const reschedObj = parsedDetailsObj?.reschedule_details || null;
                            const noRespObj = parsedDetailsObj?.no_response_details || null;

                            return (
                              <div className="flex flex-col gap-0.5 items-start min-w-0">
                                <div className="flex flex-wrap items-center gap-1 max-w-full min-w-0">
                                  {/* Current Stage Badge */}
                                  <span
                                    className="text-[10px] px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-0.5 whitespace-normal [overflow-wrap:anywhere] leading-tight max-w-full"
                                    style={{ background: candStageObj?.color || '#cbd5e1', color: candStageObj?.textColor || '#334155' }}
                                    title={candStageObj?.name || cand.current_stage || 'S02'}
                                  >
                                    <span>{candStageObj?.id || cand.current_stage || 'S02'}</span>
                                    {candStageObj?.name?.split(' — ')[1] && (
                                      <span className="opacity-90">• {candStageObj.name.split(' — ')[1]}</span>
                                    )}
                                  </span>

                                  {/* Stage Status Badge */}
                                  <span
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold border border-solid whitespace-normal [overflow-wrap:anywhere] leading-tight max-w-full ${statusPillClass}`}
                                    title={statusText}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} />
                                    <span>{statusText}</span>
                                  </span>
                                </div>

                                {/* Dependent Sub-Status Badge when No Response */}
                                {isNoResponse && (
                                  <div className="flex flex-col gap-0.5 max-w-full min-w-0">
                                    <span
                                      className="text-[9.5px] text-orange-700 dark:text-orange-300 font-semibold bg-orange-50 dark:bg-orange-500/15 border border-solid border-orange-200 dark:border-orange-500/30 px-1.5 py-0.5 rounded inline-flex items-center gap-1 max-w-full leading-tight whitespace-normal [overflow-wrap:anywhere]"
                                      title={noRespObj?.remarks ? `Note: ${noRespObj.remarks}` : (noRespObj?.substatus || 'No Response Reason')}
                                    >
                                      <span>
                                        📞 {noRespObj?.substatus || 'Call Not Picked / Ringing'}
                                        {Number(noRespObj?.attempt_count || 0) > 0 ? ` · #${noRespObj.attempt_count}` : ''}
                                      </span>
                                    </span>
                                    {noRespObj?.next_callback_at && (
                                      <span
                                        className="text-[9px] text-orange-700/90 dark:text-orange-300/90 font-medium tabular-nums whitespace-normal [overflow-wrap:anywhere]"
                                        title={`Next Callback: ${formatISTDateTime(noRespObj.next_callback_at)}`}
                                      >
                                        ⏰ {formatCompactISTDateTime(noRespObj.next_callback_at)}
                                      </span>
                                    )}
                                  </div>
                                )}

                                {/* Dependent Rescheduled Date & Time Badge when ReSchedule */}
                                {isReSchedule && (
                                  <span
                                    className="text-[9.5px] text-indigo-700 dark:text-indigo-300 font-semibold bg-indigo-100 dark:bg-indigo-500/15 border border-solid border-indigo-200 dark:border-indigo-500/30 px-1.5 py-0.5 rounded inline-flex items-center gap-1 max-w-full leading-tight tabular-nums whitespace-normal [overflow-wrap:anywhere]"
                                    title={reschedObj?.reschedule_remarks || 'Rescheduled target'}
                                  >
                                    <span>📅 {reschedObj?.reschedule_date ? formatCompactISTDateTime(reschedObj.reschedule_date) : 'Date Not Set (Edit 📝)'}</span>
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                      ),
                      details: (
                        <td
                          key="details"
                          className="px-2 py-1.5 text-[11px] leading-[14px] text-ink box-border align-middle overflow-hidden whitespace-normal [overflow-wrap:anywhere]"
                          title={stageDetailsTitle}
                        >
                          {stageDetailsText}
                        </td>
                      ),
                      last_remark: (
                        <td
                          key="last_remark"
                          className="px-2 py-1.5 text-[10.5px] leading-[13.5px] text-ink box-border align-middle overflow-hidden whitespace-normal [overflow-wrap:anywhere]"
                          title={
                            candLatestNote
                              ? `By ${candLatestNote.created_by}${candLatestNote.created_at ? ` • ${formatISTDateTime(candLatestNote.created_at)}` : ''}: ${candLatestNote.text}`
                              : (cand.candidate_status === 'No Response' && parsedDetailsObj?.no_response_details?.remarks)
                              ? `No Response: ${parsedDetailsObj.no_response_details.remarks}`
                              : (cand.candidate_status === 'ReSchedule' && parsedDetailsObj?.reschedule_details?.reschedule_remarks)
                              ? `ReSchedule: ${parsedDetailsObj.reschedule_details.reschedule_remarks}`
                              : 'No remarks logged yet'
                          }
                        >
                          {candLatestNote ? (
                            <div className="flex flex-col gap-0.5 min-w-0">
                              <div className="text-[10.5px] text-ink line-clamp-2 whitespace-normal [overflow-wrap:anywhere]">
                                💬 {candLatestNote.text}
                              </div>
                              <div className="text-[9.5px] text-muted leading-[12px] whitespace-normal [overflow-wrap:anywhere]">
                                {candLatestNote.created_by}
                                {candLatestNote.created_at ? ` · ${formatCompactISTDateTime(candLatestNote.created_at)}` : ''}
                              </div>
                            </div>
                          ) : (cand.candidate_status === 'No Response' && parsedDetailsObj?.no_response_details?.remarks) ? (
                            <div className="text-[10.5px] text-orange-700 dark:text-orange-300 italic line-clamp-2 whitespace-normal [overflow-wrap:anywhere]">
                              💬 {parsedDetailsObj.no_response_details.remarks}
                            </div>
                          ) : (cand.candidate_status === 'ReSchedule' && parsedDetailsObj?.reschedule_details?.reschedule_remarks) ? (
                            <div className="text-[10.5px] text-indigo-700 dark:text-indigo-300 italic line-clamp-2 whitespace-normal [overflow-wrap:anywhere]">
                              💬 {parsedDetailsObj.reschedule_details.reschedule_remarks}
                            </div>
                          ) : (
                            <span className="text-muted/60">—</span>
                          )}
                        </td>
                      ),
                      planned_tat: (
                        <td key="planned_tat" className="px-2 py-1.5 text-ink box-border align-middle overflow-hidden tabular-nums">
                          <div className="font-semibold text-[10.5px] leading-[13px] whitespace-normal [overflow-wrap:anywhere]" title={candPlannedStr}>{candPlannedCompactStr}</div>
                          <div className="text-[9.5px] leading-[12px] text-muted mt-0.5 whitespace-normal [overflow-wrap:anywhere]">{candStageObj?.id || 'Stage'} Target ({stageTatHours}h)</div>
                        </td>
                      ),
                      actual_logged: (
                        <td key="actual_logged" className="px-2 py-1.5 text-ink box-border align-middle overflow-hidden tabular-nums">
                          <div className="font-semibold text-[10.5px] leading-[13px] whitespace-normal [overflow-wrap:anywhere]" title={candActualStr}>{candActualCompactStr}</div>
                          <div className="text-[9.5px] leading-[12px] text-muted mt-0.5 whitespace-normal [overflow-wrap:anywhere]">IST Entry</div>
                        </td>
                      ),
                      delay_status: (
                        <td key="delay_status" className="px-2 py-1.5 box-border align-middle overflow-hidden">
                          <span
                            className="inline-flex items-center max-w-full px-1.5 py-0.5 rounded-full font-bold text-[10px] leading-tight whitespace-normal [overflow-wrap:anywhere]"
                            style={{ background: candDelay.bg, color: candDelay.color }}
                            title={candDelay.badgeText}
                          >
                            {candDelay.badgeText}
                          </span>
                        </td>
                      ),
                      date: (
                        <td key="date" className="px-2 py-1.5 text-[10.5px] text-muted box-border whitespace-normal [overflow-wrap:anywhere] tabular-nums align-middle overflow-hidden">
                          {new Date(cand.created_at).toLocaleDateString()}
                        </td>
                      )
                    };

                    return (
                      <tr
                        key={cand.id}
                        onDoubleClick={(e) => {
                          if (e.target.closest('button, a, input, select, textarea, [data-no-row-dblclick]')) return;
                          setSelectedCandidate(cand);
                          setCandidateProfileInitialView('details');
                          setIsProfileOpen(true);
                        }}
                        title="Double-click row to update candidate"
                        className="hover:bg-canvas/70 transition-colors cursor-pointer"
                      >
                        {visibleOrderedCandColumns.map(col => candCellsByKey[col.key])}
                      </tr>
                    );
                  })}
                </tbody>
              </table></MobileTableView>
            </div>
          )}

          {/* Standard Bottom Table Pagination for Candidates (all_stages & S02-S12) */}
          {filteredCandidates.length > 0 && (
            <div className="mt-2">
              <StandardTablePagination
                currentPage={validCandidatePage}
                totalRecords={filteredCandidates.length}
                pageSize={pageSize === 'All' ? 100000 : Number(pageSize)}
                onPageChange={(p) => setCurrentPage(p)}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setCurrentPage(1);
                }}
              />
            </div>
          )}
        </div>
      )}

      {/* Profile/Detail Slide Panel */}
      {selectedCandidate && (
        <CandidateProfilePanel
          recruiterScope={recruiterScope}
          candidate={selectedCandidate}
          linkedPosition={positions.find(p => p.id === selectedCandidate.position_id) || selectedCandidate.recruitment_positions || null}
          teamMembers={teamMembers}
          isOpen={isProfileOpen}
          onClose={() => { setIsProfileOpen(false); setSelectedCandidate(null); }}
          onCandidateUpdate={() => { loadData(); setRemarksRefreshTick(t => t + 1); }}
          canEdit={canEditStage(selectedCandidate.current_stage)}
          canDecreaseStage={canDecreaseStage}
          stagesConfig={CANDIDATE_STAGES}
          pipelineConfig={pipelineConfig}
          initialView={candidateProfileInitialView}
        />
      )}

      {/* Candidate Stage History Table Modal */}
      {selectedCandidateForHistory && (
        <CandidateStageHistoryModal
          recruiterScope={recruiterScope}
          candidate={selectedCandidateForHistory}
          isOpen={isHistoryModalOpen}
          onClose={() => {
            setIsHistoryModalOpen(false);
            setSelectedCandidateForHistory(null);
          }}
          stagesConfig={CANDIDATE_STAGES}
          pipelineConfig={pipelineConfig}
        />
      )}

      {/* Position Details Slide Panel */}
      {selectedPositionForDetails && (
        <PositionDetailsPanel
          position={selectedPositionForDetails}
          isOpen={isPositionDetailsOpen}
          onClose={() => { setIsPositionDetailsOpen(false); setSelectedPositionForDetails(null); }}
          candidates={candidates}
          onSelectCandidate={(cand) => {
            setSelectedCandidate(cand);
            setCandidateProfileInitialView('details');
            setIsProfileOpen(true);
          }}
          userName={userName}
          canEdit={canEditStage(selectedPositionForDetails.status)}
          onAddCandidateForPosition={handleOpenAddCandidateForPosition}
          onOpenEditPosition={handleOpenEditPosition}
          onClaimPosition={handleClaimPosition}
          onReleasePosition={handleReleasePosition}
          branches={availableBranches}
        />
      )}

      {/* Admin / Manager Quick Stage Change Modal */}
      {isStageChangeModalOpen && stageChangeCandidate && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4">
          <div className="crm-saas-modal w-[480px] max-w-[95vw] p-6">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-base font-bold m-0 text-ink flex items-center gap-1.5">
                🔀 Admin / Manager Stage Change
              </h3>
              <button
                type="button"
                onClick={() => setIsStageChangeModalOpen(false)}
                className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-md flex items-center"
              >
                <X size={18} />
              </button>
            </div>

            <p className="text-[13px] text-muted mt-0 mb-4">
              Candidate: <strong className="text-ink">{stageChangeCandidate.name}</strong> • Current Stage: <strong className="text-accent">{stageChangeCandidate.current_stage || 'S02'}</strong>
            </p>

            <div className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-muted">Target Stage</label>
                <select
                  value={targetStageOverride}
                  onChange={e => setTargetStageOverride(e.target.value)}
                  className="crm-saas-input p-2 text-[13px] font-semibold text-ink"
                >
                  {CANDIDATE_STAGES.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name || s.id}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-muted">
                  Mandatory Override Reason *
                </label>
                <textarea
                  value={stageOverrideReason}
                  onChange={e => setStageOverrideReason(e.target.value)}
                  placeholder="e.g. Direct walk-in approved by MD, Lateral transfer, Candidate verified offline..."
                  rows={3}
                  className="crm-saas-input p-2.5 text-[13px] resize-y text-ink"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => setIsStageChangeModalOpen(false)}
                className="crm-saas-btn-secondary px-4 py-2 text-[13px]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmAdminStageOverride}
                disabled={isOverridingStage || !stageOverrideReason.trim()}
                className="crm-saas-btn-primary px-4 py-2 text-[13px] font-bold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isOverridingStage ? 'Applying...' : 'Apply Stage Change 🔀'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add Job Position */}
      {isPositionModalOpen && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4">
          <div className="crm-saas-modal w-[920px] max-w-[96vw] max-h-[92vh] h-auto flex flex-col p-0 overflow-hidden">

            {/* Pinned Sticky Header */}
            <div className="px-6 py-4 border-b border-solid border-line bg-surface flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent/10 text-accent flex items-center justify-center shrink-0">
                  <Briefcase size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold m-0 text-ink">Create Job Requirement</h3>
                  <p className="mt-0.5 mb-0 text-xs text-muted">Log department requirement, set qualifications, urgency &amp; roles (S00 stage)</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPositionModalOpen(false)}
                className="border-0 bg-transparent cursor-pointer text-xl text-muted hover:text-ink px-2 py-1 rounded-md transition-colors"
                title="Close"
              >✕</button>
            </div>

            {/* Form enclosing Scrollable Body and Pinned Footer */}
            <form onSubmit={handleCreatePosition} className="flex flex-col flex-1 min-h-0 overflow-hidden m-0">

              {/* Scrollable Form Body */}
              <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-4.5 box-border">

                {/* Position Title (Full Width) */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Position Title *</label>
                  <input required type="text" value={newPosition.title} onChange={e => setNewPosition(prev => ({ ...prev, title: e.target.value }))} placeholder="e.g. Sales Manager, Quality Engineer, CNC Operator" className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink" />
                </div>

                {/* Row 2: Department & Branch / Plant (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Department *</label>
                    <SearchableSelect
                      required
                      value={newPosition.department}
                      onChange={(val) => setNewPosition(prev => ({ ...prev, department: val }))}
                      options={[{ value: '', label: 'Select Department' }, ...departments.map(d => ({ value: d, label: d }))]}
                      placeholder="Select Department"
                      searchPlaceholder="Search department…"
                    />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Branch / Plant *</label>
                    <UniversalBranchSelect
                      mode="form"
                      value={newPosition.branch_code}
                      onChange={(val) => setNewPosition(prev => ({ ...prev, branch_code: val }))}
                      branches={availableBranches}
                      placeholder="Select Branch / Plant"
                    />
                  </div>
                </div>

                {/* Row 3: Job Type & Vacancy Reason (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Job Type / Employment Type *</label>
                    <select value={newPosition.job_type} onChange={e => setNewPosition(prev => ({ ...prev, job_type: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_JOB_TYPES.map(jt => <option key={jt} value={jt}>{jt}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Vacancy Reason *</label>
                    <select value={newPosition.vacancy_reason} onChange={e => setNewPosition(prev => ({ ...prev, vacancy_reason: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_VACANCY_REASONS.map(vr => <option key={vr} value={vr}>{vr}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 4: No. of Openings & Required Experience (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">No. of Openings *</label>
                    <input required type="number" min="1" value={newPosition.openings} onChange={e => setNewPosition(prev => ({ ...prev, openings: parseInt(e.target.value, 10) || 1 }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink tabular-nums" />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Required Experience *</label>
                    <select value={newPosition.experience_required} onChange={e => setNewPosition(prev => ({ ...prev, experience_required: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_EXPERIENCES.map(exp => <option key={exp} value={exp}>{exp}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 5: Minimum Qualification (Full Width) */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Minimum Qualification * (Select or Type)</label>
                  <SearchableQualificationSelect
                    value={newPosition.min_qualification}
                    onChange={(val) => setNewPosition(prev => ({ ...prev, min_qualification: val }))}
                    placeholder="Select or type qualification (e.g. Class 8, ITI, Diploma, B.Tech...)"
                  />
                </div>

                {/* Row 6: Salary Min & Salary Max (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Salary Range Min (₹/month)</label>
                    <input type="number" value={newPosition.salary_min} onChange={e => setNewPosition(prev => ({ ...prev, salary_min: e.target.value }))} placeholder="e.g. 35000" className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink tabular-nums" />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Salary Range Max (₹/month)</label>
                    <input type="number" value={newPosition.salary_max} onChange={e => setNewPosition(prev => ({ ...prev, salary_max: e.target.value }))} placeholder="e.g. 60000" className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink tabular-nums" />
                  </div>
                </div>

                {/* Row 7: Hiring Urgency & Work Mode (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Hiring Urgency / Priority</label>
                    <select value={newPosition.urgency} onChange={e => setNewPosition(prev => ({ ...prev, urgency: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_URGENCIES.map(u => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Work Mode / Location Type</label>
                    <select value={newPosition.work_mode} onChange={e => setNewPosition(prev => ({ ...prev, work_mode: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_WORK_MODES.map(wm => <option key={wm} value={wm}>{wm}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 8: Shift Type & Gender Preference (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Shift Type</label>
                    <select value={newPosition.shift_type} onChange={e => setNewPosition(prev => ({ ...prev, shift_type: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_SHIFT_TYPES.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Gender Preference</label>
                    <select value={newPosition.gender_preference} onChange={e => setNewPosition(prev => ({ ...prev, gender_preference: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_GENDERS.map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 9: Deadline Date & Interviewer Name (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Deadline Date</label>
                    <input type="date" value={newPosition.deadline_date || ''} onChange={e => setNewPosition(prev => ({ ...prev, deadline_date: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink tabular-nums" />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Interviewer Name</label>
                    <SearchableEmployeeSelect
                      employees={teamMembers}
                      selectedEmail={newPosition.interviewer_name || ''}
                      onSelect={(emp) => setNewPosition(prev => ({ ...prev, interviewer_name: emp ? (emp.emp_name || emp.name || emp.email) : '' }))}
                      placeholder="Search interviewer..."
                    />
                  </div>
                </div>

                {/* Recruiter Assigned (Full Width) */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">🎯 Assign Recruiter (HR Recruitment Team)</label>
                  <select
                    value={newPosition.recruiter_assigned || 'All'}
                    onChange={e => setNewPosition(prev => ({ ...prev, recruiter_assigned: e.target.value }))}
                    className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink"
                  >
                    <option value="All">📢 All Recruiters (Anyone can Claim)</option>
                    {recruitersList.map(r => (
                      <option key={r.user_id || r.emp_id} value={r.emp_name}>
                        {r.emp_name}{r.emp_id && !r.emp_name.includes(r.emp_id) ? ` (${r.emp_id})` : ''}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-muted italic">Select "All" if unsure — any recruiter can claim it from S00.</span>
                </div>

                {/* Key Skills / Tags (Full Width) */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Key Skills / Tags (Type &amp; Auto-Suggest or Click Popular)</label>
                  <InteractiveSkillTagInput
                    value={newPosition.key_skills || ''}
                    onChange={(val) => setNewPosition(prev => ({ ...prev, key_skills: val }))}
                  />
                </div>

                {/* Job Description (Full Width) */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Job Description (JD Summary)</label>
                  <textarea rows="3" value={newPosition.jd_text} onChange={e => setNewPosition(prev => ({ ...prev, jd_text: e.target.value }))} placeholder="Key roles and qualifications required..." className="crm-saas-input w-full box-border py-2 px-3 resize-y text-[13px] text-ink" />
                </div>

              </div>

              {/* Pinned Sticky Footer - NEVER SCROLLS AWAY */}
              <div className="px-6 py-3.5 border-t border-solid border-line bg-surface flex justify-between items-center shrink-0 gap-4 flex-wrap">
                <div className="text-xs text-muted">
                  * Required fields must be completed
                </div>
                <div className="flex gap-3 items-center">
                  <button
                    type="button"
                    onClick={() => setIsPositionModalOpen(false)}
                    className="crm-saas-btn-secondary px-5 py-2 text-[13px] font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="crm-saas-btn-primary px-6 py-2 text-[13px] font-semibold"
                  >
                    Create Requirement
                  </button>
                </div>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Position */}
      {editingPosition && (
        <div className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4">
          <div className="crm-saas-modal w-[920px] max-w-[96vw] max-h-[92vh] h-auto flex flex-col p-0 overflow-hidden">

            {/* Pinned Sticky Header */}
            <div className="px-6 py-4 border-b border-solid border-line bg-surface flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center text-lg shrink-0">
                  ✏️
                </div>
                <div>
                  <h3 className="text-lg font-bold m-0 text-ink">Edit Position — {editingPosition.title}</h3>
                  <p className="mt-0.5 mb-0 text-xs text-muted">Update requirement details, target experience, skills or assigned recruiter</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingPosition(null)}
                className="border-0 bg-transparent cursor-pointer text-xl text-muted hover:text-ink px-2 py-1 rounded-md transition-colors"
                title="Close"
              >✕</button>
            </div>

            <form onSubmit={handleSaveEditPosition} className="flex flex-col flex-1 min-h-0 overflow-hidden m-0">

              {/* Scrollable Form Body */}
              <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-4.5 box-border">

                {/* Position Title */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Position Title *</label>
                  <input required type="text" value={editPositionForm.title} onChange={e => setEditPositionForm(prev => ({ ...prev, title: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink" />
                </div>

                {/* Row 2: Department & Branch / Plant (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Department *</label>
                    <SearchableSelect
                      value={editPositionForm.department}
                      onChange={(val) => setEditPositionForm(prev => ({ ...prev, department: val }))}
                      options={[{ value: '', label: 'Select Department' }, ...departments.map(d => ({ value: d, label: d }))]}
                      placeholder="Select Department"
                      searchPlaceholder="Search department…"
                    />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Branch / Plant *</label>
                    <UniversalBranchSelect
                      mode="form"
                      value={editPositionForm.branch_code}
                      onChange={(val) => setEditPositionForm(prev => ({ ...prev, branch_code: val }))}
                      branches={availableBranches}
                      placeholder="Select Branch / Plant"
                    />
                  </div>
                </div>

                {/* Row 3: Job Type & Vacancy Reason (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Job Type / Employment Type *</label>
                    <select value={editPositionForm.job_type || 'Full Time (Permanent)'} onChange={e => setEditPositionForm(prev => ({ ...prev, job_type: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_JOB_TYPES.map(jt => <option key={jt} value={jt}>{jt}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Vacancy Reason *</label>
                    <select value={editPositionForm.vacancy_reason || 'New Position'} onChange={e => setEditPositionForm(prev => ({ ...prev, vacancy_reason: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_VACANCY_REASONS.map(vr => <option key={vr} value={vr}>{vr}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 4: No. of Openings & Required Experience (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">No. of Openings *</label>
                    <input type="number" min="1" value={editPositionForm.openings} onChange={e => setEditPositionForm(prev => ({ ...prev, openings: parseInt(e.target.value, 10) || 1 }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink tabular-nums" />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Required Experience *</label>
                    <select value={editPositionForm.experience_required || 'Any Experience'} onChange={e => setEditPositionForm(prev => ({ ...prev, experience_required: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_EXPERIENCES.map(exp => <option key={exp} value={exp}>{exp}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 5: Minimum Qualification (Full Width) */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Minimum Qualification * (Select or Type)</label>
                  <SearchableQualificationSelect
                    value={editPositionForm.min_qualification || ''}
                    onChange={(val) => setEditPositionForm(prev => ({ ...prev, min_qualification: val }))}
                    placeholder="Select or type qualification (e.g. Class 8, ITI, Diploma, B.Tech...)"
                  />
                </div>

                {/* Row 6: Salary Min & Salary Max (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Salary Range Min (₹/month)</label>
                    <input type="number" value={editPositionForm.salary_min || ''} onChange={e => setEditPositionForm(prev => ({ ...prev, salary_min: e.target.value }))} placeholder="e.g. 35000" className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink tabular-nums" />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Salary Range Max (₹/month)</label>
                    <input type="number" value={editPositionForm.salary_max || ''} onChange={e => setEditPositionForm(prev => ({ ...prev, salary_max: e.target.value }))} placeholder="e.g. 60000" className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink tabular-nums" />
                  </div>
                </div>

                {/* Row 7: Hiring Urgency & Work Mode (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Hiring Urgency / Priority</label>
                    <select value={editPositionForm.urgency || '🟡 Medium Priority'} onChange={e => setEditPositionForm(prev => ({ ...prev, urgency: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_URGENCIES.map(u => <option key={u} value={u}>{u}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Work Mode / Location Type</label>
                    <select value={editPositionForm.work_mode || 'On-Site (Plant / Office)'} onChange={e => setEditPositionForm(prev => ({ ...prev, work_mode: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_WORK_MODES.map(wm => <option key={wm} value={wm}>{wm}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 8: Shift Type & Gender Preference (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Shift Type</label>
                    <select value={editPositionForm.shift_type || 'General Shift (Day)'} onChange={e => setEditPositionForm(prev => ({ ...prev, shift_type: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_SHIFT_TYPES.map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Gender Preference</label>
                    <select value={editPositionForm.gender_preference || 'No Preference (Any)'} onChange={e => setEditPositionForm(prev => ({ ...prev, gender_preference: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink">
                      {POSITION_GENDERS.map(g => <option key={g} value={g}>{g}</option>)}
                    </select>
                  </div>
                </div>

                {/* Row 9: Deadline Date & Interviewer Name (2-Column Grid) */}
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,280px),1fr))] gap-4 w-full">
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Deadline Date</label>
                    <input type="date" value={editPositionForm.deadline_date || ''} onChange={e => setEditPositionForm(prev => ({ ...prev, deadline_date: e.target.value }))} className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink tabular-nums" />
                  </div>
                  <div className="flex flex-col gap-1 min-w-0">
                    <label className="text-xs font-semibold text-muted">Interviewer Name</label>
                    <SearchableEmployeeSelect
                      employees={teamMembers}
                      selectedEmail={editPositionForm.interviewer_name || ''}
                      onSelect={(emp) => setEditPositionForm(prev => ({ ...prev, interviewer_name: emp ? (emp.emp_name || emp.name || emp.email) : '' }))}
                      placeholder="Search interviewer..."
                    />
                  </div>
                </div>

                {/* Recruiter Assigned */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">🎯 Assign Recruiter (HR Recruitment Team)</label>
                  <select
                    value={editPositionForm.recruiter_assigned || 'All'}
                    onChange={e => setEditPositionForm(prev => ({ ...prev, recruiter_assigned: e.target.value }))}
                    className="crm-saas-input w-full box-border py-2 px-3 text-[13px] text-ink"
                  >
                    <option value="All">📢 All Recruiters (Anyone can Claim)</option>
                    {recruitersList.map(r => (
                      <option key={r.user_id || r.emp_id} value={r.emp_name}>
                        {r.emp_name}{r.emp_id && !r.emp_name.includes(r.emp_id) ? ` (${r.emp_id})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Key Skills / Tags */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Key Skills / Tags (Type &amp; Auto-Suggest or Click Popular)</label>
                  <InteractiveSkillTagInput
                    value={editPositionForm.key_skills || ''}
                    onChange={(val) => setEditPositionForm(prev => ({ ...prev, key_skills: val }))}
                  />
                </div>

                {/* S01 Posting Status & Channels Checklist */}
                <div className="flex flex-col gap-3 p-4 rounded-xl bg-canvas border border-solid border-line">
                  <div className="flex justify-between items-center flex-wrap gap-2">
                    <label className="text-[13px] font-bold text-ink flex items-center gap-1.5">
                      📢 S01 Job Posting Status
                    </label>
                    <select
                      value={editPositionForm.posting_status || 'Draft'}
                      onChange={e => setEditPositionForm(prev => ({ ...prev, posting_status: e.target.value }))}
                      className="crm-saas-input py-1.5 px-3 font-bold text-[13px] text-ink"
                    >
                      <option value="Draft">🟡 Draft</option>
                      <option value="Posted">🟢 Posted</option>
                      <option value="Paused">🟠 Paused</option>
                      <option value="Closed">🔴 Closed</option>
                    </select>
                  </div>

                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <label className="text-xs font-semibold text-muted">
                        🌐 Job Posting Channels (Where is this position posted?)
                      </label>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditPositionForm(prev => ({ ...prev, posting_sources: [...STANDARD_POSTING_SOURCES] }))}
                          className="text-[11px] px-2 py-0.5 rounded border border-solid border-line bg-surface hover:bg-canvas text-ink cursor-pointer font-semibold"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditPositionForm(prev => ({ ...prev, posting_sources: [] }))}
                          className="text-[11px] px-2 py-0.5 rounded border border-solid border-line bg-surface hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer font-semibold text-red-600 dark:text-red-400"
                        >
                          Clear
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-2">
                      {STANDARD_POSTING_SOURCES.map(source => {
                        const isChecked = Array.isArray(editPositionForm.posting_sources) && editPositionForm.posting_sources.includes(source);
                        return (
                          <label
                            key={source}
                            onClick={() => {
                              const curr = Array.isArray(editPositionForm.posting_sources) ? editPositionForm.posting_sources : [];
                              const next = curr.includes(source) ? curr.filter(s => s !== source) : [...curr, source];
                              setEditPositionForm(prev => ({ ...prev, posting_sources: next }));
                            }}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border border-solid cursor-pointer text-xs select-none transition-colors ${
                              isChecked
                                ? 'border-accent bg-accent/10 font-bold text-accent'
                                : 'border-line bg-surface font-medium text-ink hover:border-line-strong'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => {}}
                              className="w-3.5 h-3.5 cursor-pointer accent-accent"
                            />
                            <span>{source}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* JD */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Job Description (JD Summary)</label>
                  <textarea
                    rows="4"
                    value={editPositionForm.jd_text}
                    onChange={e => setEditPositionForm(prev => ({ ...prev, jd_text: e.target.value }))}
                    placeholder="Add detailed job roles, skills required, experience, qualifications etc..."
                    className="crm-saas-input w-full box-border py-2 px-3 resize-y text-[13px] text-ink"
                  />
                </div>

              </div>

              {/* Pinned Sticky Footer - NEVER SCROLLS AWAY */}
              <div className="px-6 py-3.5 border-t border-solid border-line bg-surface flex justify-between items-center shrink-0 gap-4 flex-wrap">
                <div className="text-xs text-muted font-mono">
                  ID: {editingPosition.id ? `POS-${editingPosition.id.substring(0, 8).toUpperCase()}` : ''}
                </div>
                <div className="flex gap-3 items-center">
                  <button
                    type="button"
                    onClick={() => setEditingPosition(null)}
                    className="crm-saas-btn-secondary px-5 py-2 text-[13px] font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEditPos}
                    className="crm-saas-btn-primary px-6 py-2 text-[13px] font-semibold disabled:opacity-60"
                  >
                    {savingEditPos ? 'Saving...' : '💾 Save Changes'}
                  </button>
                </div>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Candidate (Full ATS Rich Profile matching /apply/[id]) */}
      {isCandidateModalOpen && (
        <div
          className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4"
          onClick={() => setIsCandidateModalOpen(false)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="crm-saas-modal w-[840px] max-w-[96vw] max-h-[92vh] h-auto flex flex-col overflow-hidden p-0"
          >
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-solid border-line flex justify-between items-center bg-surface shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-accent/10 flex items-center justify-center text-accent shrink-0">
                  <UserPlus size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold m-0 text-ink">Register Candidate Profile</h3>
                  <p className="m-0 text-xs text-muted">Direct S02 (Resume Filtered) registration with complete ATS applicant profile</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCandidateModalOpen(false)}
                className="bg-transparent border-0 cursor-pointer p-1.5 text-muted hover:text-ink rounded-md flex items-center transition-colors"
                title="Close"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleCreateCandidate} className="flex-1 overflow-y-auto px-6 py-5 flex flex-col gap-4.5 m-0">

              {/* Card 1: Job Requirement / Target Position */}
              <div className="p-4 rounded-xl flex flex-col gap-2.5 bg-canvas border border-solid border-line">
                <label className="text-[13px] font-bold text-ink flex items-center gap-1.5">
                  <Briefcase size={14} className="text-accent shrink-0" /> Applying For Job Position *
                </label>
                <select
                  required
                  value={newCandidate.position_id}
                  onChange={e => setNewCandidate({...newCandidate, position_id: e.target.value})}
                  className="crm-saas-input w-full box-border py-2 px-3 font-semibold text-[13px] text-ink"
                >
                  <option value="">Select Open Job Position...</option>
                  {positions.map(pos => {
                    const posCode = formatPositionCode(pos);
                    return (
                      <option key={pos.id} value={pos.id}>
                        {posCode ? `[${posCode}] ` : ''}{pos.title} — {pos.department} ({pos.openings || 1} Openings) [{pos.branch_code || 'NSMLR'}]
                      </option>
                    );
                  })}
                </select>
                {newCandidate.position_id && (() => {
                  const selectedPos = positions.find(p => p.id === newCandidate.position_id);
                  if (!selectedPos) return null;
                  const posCode = formatPositionCode(selectedPos);
                  return (
                    <div className="flex gap-2 flex-wrap text-xs mt-0.5 tabular-nums">
                      {posCode && (
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-500/15 border border-solid border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300 font-bold font-mono">
                          {posCode}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-md bg-surface border border-solid border-line text-muted">
                        Dept: <strong className="text-ink">{selectedPos.department}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-surface border border-solid border-line text-muted">
                        Branch: <strong className="text-ink">{formatBranchStandard(selectedPos.branch_code || selectedPos.workspace_branch_code)}</strong>
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-500/15 border border-solid border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300 font-semibold">
                        {selectedPos.openings || 1} Vacancies Open
                      </span>
                    </div>
                  );
                })()}
              </div>

              {/* Card 2: Candidate Personal & Contact Information */}
              <div className="crm-saas-card p-4 flex flex-col gap-3">
                <h4 className="text-[13px] font-bold m-0 text-accent flex items-center gap-1.5">
                  <Users size={14} /> Candidate Contact &amp; Personal Details
                </h4>

                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Candidate Full Name *</label>
                  <input
                    required
                    type="text"
                    value={newCandidate.name}
                    onChange={e => setNewCandidate({...newCandidate, name: e.target.value})}
                    placeholder="e.g. Rahul Sharma"
                    className="crm-saas-input w-full box-border p-2 text-[13px] text-ink"
                  />
                </div>

                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3 w-full">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted">Primary Mobile Number *</label>
                    <input
                      required
                      type="tel"
                      maxLength={10}
                      value={newCandidate.phone}
                      onChange={e => setNewCandidate({...newCandidate, phone: e.target.value.replace(/[^0-9]/g, '')})}
                      placeholder="10-digit mobile"
                      className="crm-saas-input w-full box-border p-2 text-[13px] text-ink tabular-nums"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted">Alternate Mobile Number</label>
                    <input
                      type="tel"
                      maxLength={10}
                      value={newCandidate.alternate_phone}
                      onChange={e => setNewCandidate({...newCandidate, alternate_phone: e.target.value.replace(/[^0-9]/g, '')})}
                      placeholder="Optional 10-digit"
                      className="crm-saas-input w-full box-border p-2 text-[13px] text-ink tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3 w-full">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted">Email Address</label>
                    <input
                      type="email"
                      value={newCandidate.email}
                      onChange={e => setNewCandidate({...newCandidate, email: e.target.value})}
                      placeholder="candidate@gmail.com"
                      className="crm-saas-input w-full box-border p-2 text-[13px] text-ink"
                    />
                  </div>

                  {/* Current City with Search Autocomplete */}
                  <div className="flex flex-col gap-1 relative">
                    <label className="text-xs font-semibold text-muted">City / Location (Search or Type)</label>
                    <input
                      type="text"
                      value={newCandidate.current_city}
                      onChange={e => {
                        setNewCandidate({...newCandidate, current_city: e.target.value});
                        setShowCandidateCityDropdown(true);
                      }}
                      onFocus={() => setShowCandidateCityDropdown(true)}
                      onBlur={() => setTimeout(() => setShowCandidateCityDropdown(false), 200)}
                      placeholder="e.g. Ludhiana, Raian, Chandigarh..."
                      className="crm-saas-input w-full box-border p-2 text-[13px] text-ink"
                    />
                    {showCandidateCityDropdown && candidateCitySuggestions.length > 0 && (
                      <div className="absolute top-full left-0 right-0 z-50 bg-surface border border-solid border-line rounded-xl shadow-xl max-h-[160px] overflow-y-auto mt-1">
                        {candidateCitySuggestions.map(city => (
                          <div
                            key={city}
                            onMouseDown={() => {
                              setNewCandidate(prev => ({ ...prev, current_city: city }));
                              setShowCandidateCityDropdown(false);
                            }}
                            className="px-3 py-2 text-[13px] text-ink cursor-pointer border-b border-solid border-line/60 hover:bg-canvas transition-colors"
                          >
                            📍 {city}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Card 3: Experience & Qualification (Categorized) */}
              <div className="crm-saas-card p-4 flex flex-col gap-3">
                <h4 className="text-[13px] font-bold m-0 text-accent flex items-center gap-1.5">
                  <Award size={14} /> Professional &amp; Educational Background
                </h4>

                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3 w-full">
                  {/* Total Experience */}
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted">Total Experience</label>
                    <select
                      value={newCandidate.total_experience}
                      onChange={e => setNewCandidate({...newCandidate, total_experience: e.target.value})}
                      className="crm-saas-input w-full box-border p-2 text-[13px] text-ink"
                    >
                      <option value="">Select Experience Level...</option>
                      {EXPERIENCE_LEVEL_OPTIONS.map(opt => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  </div>

                  {/* Highest Qualification with Categorized Optgroups */}
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted">Highest Qualification</label>
                    <select
                      value={newCandidate.highest_qualification}
                      onChange={e => setNewCandidate({...newCandidate, highest_qualification: e.target.value})}
                      className="crm-saas-input w-full box-border p-2 text-[13px] text-ink"
                    >
                      <option value="">Select Qualification...</option>
                      {QUALIFICATION_CATEGORIES.map(cat => (
                        <optgroup key={cat.category} label={cat.category}>
                          {cat.options.map(opt => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-3 w-full">
                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted">Current Monthly Salary (₹/month)</label>
                    <input
                      type="number"
                      value={newCandidate.current_salary}
                      onChange={e => setNewCandidate({...newCandidate, current_salary: e.target.value})}
                      placeholder="e.g. 25000"
                      className="crm-saas-input w-full box-border p-2 text-[13px] text-ink tabular-nums"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-semibold text-muted">Expected Salary Min - Max (₹/month)</label>
                    <div className="flex gap-1.5">
                      <input
                        type="number"
                        value={newCandidate.expected_salary_min}
                        onChange={e => setNewCandidate({...newCandidate, expected_salary_min: e.target.value})}
                        placeholder="Min"
                        className="crm-saas-input w-1/2 box-border p-2 text-[13px] text-ink tabular-nums"
                      />
                      <input
                        type="number"
                        value={newCandidate.expected_salary_max}
                        onChange={e => setNewCandidate({...newCandidate, expected_salary_max: e.target.value})}
                        placeholder="Max"
                        className="crm-saas-input w-1/2 box-border p-2 text-[13px] text-ink tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                {/* Notice Period */}
                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Notice Period / Availability</label>
                  <select
                    value={newCandidate.notice_period}
                    onChange={e => setNewCandidate({...newCandidate, notice_period: e.target.value})}
                    className="crm-saas-input w-full box-border p-2 text-[13px] text-ink"
                  >
                    <option value="">Select Notice Period...</option>
                    {NOTICE_PERIOD_OPTIONS.map(opt => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Card 4: Key Skills, Remarks & Resume Upload */}
              <div className="crm-saas-card p-4 flex flex-col gap-3">
                <h4 className="text-[13px] font-bold m-0 text-accent flex items-center gap-1.5">
                  <FileText size={14} /> Key Skills, Remarks &amp; Resume
                </h4>

                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Key Skills / Candidate Remarks</label>
                  <textarea
                    rows={2}
                    value={newCandidate.cover_note}
                    onChange={e => setNewCandidate({...newCandidate, cover_note: e.target.value})}
                    placeholder="Enter candidate summary, CNC/VMC machines operated, ERP skills, communication proficiency..."
                    className="crm-saas-input w-full box-border p-2 text-[13px] resize-y text-ink"
                  />
                </div>

                <div className="flex flex-col gap-1 w-full">
                  <label className="text-xs font-semibold text-muted">Resume / CV Link or Upload Document</label>
                  <div className="flex gap-2 items-center w-full">
                    <input
                      type="url"
                      value={newCandidate.resume_url}
                      onChange={e => setNewCandidate({...newCandidate, resume_url: e.target.value})}
                      placeholder="Paste resume link (Drive, Dropbox) or click Upload"
                      className="crm-saas-input flex-1 w-full box-border p-2 text-[13px] min-w-0 text-ink"
                    />
                    <label className={`crm-saas-btn-secondary inline-flex px-4 py-2 text-[13px] font-semibold whitespace-nowrap select-none ${uploadingResume ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}>
                      {uploadingResume ? 'Uploading...' : 'Upload File'}
                      <input type="file" accept=".pdf,.doc,.docx,.rtf,.txt" onChange={handleResumeUpload} className="hidden" disabled={uploadingResume} />
                    </label>
                  </div>
                  {newCandidate.resume_url && (
                    <div className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 mt-0.5 font-medium">
                      <CheckCircle size={12} /> Resume file attached
                    </div>
                  )}
                </div>
              </div>

              {/* Modal Sticky Footer */}
              <div className="flex gap-3 justify-between items-center border-t border-solid border-line pt-3.5 mt-1 flex-wrap">
                <span className="text-xs text-muted">
                  Entry Stage: <strong className="text-ink">S02 — Resume Filtered</strong>
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setIsCandidateModalOpen(false)}
                    className="crm-saas-btn-secondary px-4 py-2 text-[13px] font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isRegisteringCandidate || uploadingResume}
                    className="crm-saas-btn-primary px-5 py-2 font-semibold text-[13px] flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {isRegisteringCandidate ? (
                      <>
                        <Loader2 size={15} className="animate-spin" />
                        <span>Registering...</span>
                      </>
                    ) : (
                      <>
                        <UserPlus size={15} />
                        <span>Register Candidate</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Custom Confirmation Modal */}
      {confirmModal.isOpen && (
        <div
          className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4"
          onClick={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
        >
          <div
            className="crm-saas-modal w-full max-w-[420px] p-6 flex flex-col gap-5 z-[10000]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-col gap-2">
              <h3 className="m-0 text-lg font-bold text-ink">
                {confirmModal.title}
              </h3>
              <p className="m-0 text-sm text-muted leading-relaxed">
                {confirmModal.message}
              </p>
            </div>

            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
                className="crm-saas-btn-secondary px-4 py-2 text-[13px] font-semibold"
              >
                {confirmModal.cancelText || 'Cancel'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (confirmModal.onConfirm) {
                    await confirmModal.onConfirm();
                  }
                  setConfirmModal(prev => ({ ...prev, isOpen: false }));
                }}
                className="crm-saas-btn-primary px-5 py-2 text-[13px] font-bold"
              >
                {confirmModal.confirmText || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Full Job Description (JD) Preview & Copy */}
      {selectedJdPosition && (
        <div
          className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4"
          onClick={() => setSelectedJdPosition(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="crm-saas-modal w-[720px] max-w-[95vw] max-h-[85vh] flex flex-col p-0 overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-solid border-line flex justify-between items-center bg-surface shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center text-lg shrink-0">
                  📄
                </div>
                <div>
                  <h3 className="text-base font-bold m-0 text-ink">
                    Job Description — {selectedJdPosition.title}
                  </h3>
                  <p className="mt-0.5 mb-0 text-xs text-muted tabular-nums">
                    {selectedJdPosition.department} • {selectedJdPosition.openings || 1} Openings • {selectedJdPosition.branch_code || selectedJdPosition.workspace_branch_code || 'All Plants'}
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setSelectedJdPosition(null)} className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-md flex items-center" title="Close">
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 bg-canvas">
              <div className="bg-surface p-5 rounded-xl border border-solid border-line whitespace-pre-wrap break-words leading-relaxed text-[13px] text-ink">
                {selectedJdPosition.jd_text || 'No Job Description content logged.'}
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 border-t border-solid border-line flex justify-between items-center bg-surface shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(selectedJdPosition.jd_text || '');
                    alert('Job Description copied to clipboard! ✓');
                  } catch (e) {
                    await crmPrompt('Copy JD text below:', selectedJdPosition.jd_text || '');
                  }
                }}
                className="crm-saas-btn-secondary px-4 py-2 text-[13px] font-semibold inline-flex items-center gap-1.5"
              >
                📋 Copy Full JD
              </button>
              <button
                type="button"
                onClick={() => setSelectedJdPosition(null)}
                className="crm-saas-btn-primary px-5 py-2 text-[13px] font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Job Posting Channels / Sources Checklist */}
      {editingChannelsPos && (
        <div
          className="crm-saas-modal-backdrop fixed inset-0 z-[9999] flex justify-center items-center p-4"
          onClick={() => setEditingChannelsPos(null)}
        >
          <div
            onClick={e => e.stopPropagation()}
            className="crm-saas-modal w-[640px] max-w-[95vw] max-h-[88vh] flex flex-col p-0 overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-solid border-line flex justify-between items-center bg-surface shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center text-lg shrink-0">
                  🌐
                </div>
                <div>
                  <h3 className="text-base font-bold m-0 text-ink">
                    Tag Job Posting Channels
                  </h3>
                  <p className="mt-0.5 mb-0 text-xs text-muted">
                    Mark where this JD is active ({editingChannelsPos.title})
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setEditingChannelsPos(null)} className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded-md flex items-center" title="Close">
                <X size={18} />
              </button>
            </div>

            {/* Quick Actions Bar */}
            <div className="px-6 py-2.5 bg-canvas border-b border-solid border-line flex justify-between items-center shrink-0">
              <span className="text-xs font-semibold text-muted tabular-nums">
                Active: <strong className="text-accent">{tempChannels.length}</strong> of {STANDARD_POSTING_SOURCES.length} channels
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleSelectAllChannels}
                  className="text-xs px-2.5 py-1 rounded border border-solid border-line bg-surface hover:bg-canvas text-ink cursor-pointer font-semibold"
                >
                  Select All
                </button>
                <button
                  type="button"
                  onClick={handleClearAllChannels}
                  className="text-xs px-2.5 py-1 rounded border border-solid border-line bg-surface hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer font-semibold text-red-600 dark:text-red-400"
                >
                  Clear All
                </button>
              </div>
            </div>

            {/* Checklist Grid */}
            <div className="flex-1 overflow-y-auto px-6 py-5 grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3">
              {STANDARD_POSTING_SOURCES.map(source => {
                const isChecked = tempChannels.includes(source);
                return (
                  <label
                    key={source}
                    onClick={() => handleToggleChannel(source)}
                    className={`flex items-center gap-2.5 px-3.5 py-3 rounded-lg border border-solid cursor-pointer transition-all select-none ${
                      isChecked
                        ? 'border-accent bg-accent/10'
                        : 'border-line bg-surface hover:border-line-strong'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => {}}
                      className="w-4 h-4 cursor-pointer accent-accent"
                    />
                    <span className={`text-[13px] ${isChecked ? 'font-bold text-accent' : 'font-medium text-ink'}`}>
                      {source}
                    </span>
                  </label>
                );
              })}
            </div>

            {/* Footer */}
            <div className="px-6 py-3.5 border-t border-solid border-line flex justify-end gap-3 bg-surface shrink-0">
              <button
                type="button"
                onClick={() => setEditingChannelsPos(null)}
                className="crm-saas-btn-secondary px-5 py-2 text-[13px] font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveChannels}
                disabled={savingChannels}
                className="crm-saas-btn-primary px-6 py-2 text-[13px] font-semibold disabled:opacity-60"
              >
                {savingChannels ? 'Saving...' : '💾 Save Channels'}
              </button>
            </div>
          </div>
        </div>
      )}


      </>
      )}

    </div>
  );
}
