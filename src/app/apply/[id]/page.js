'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { getPositionDetails, uploadResumeToServer, submitApplication } from '../../actions/recruitment';
import { formatBranchStandard } from '@/utils/branchAccess';
import { ALL_INDIAN_DISTRICTS } from '@/constants/indianLocations';
import { Briefcase, User, Mail, Phone, DollarSign, FileText, CheckCircle2, AlertTriangle, Loader2, Building2, UserCheck, MapPin, GraduationCap, Clock, AlignLeft, ChevronDown, Copy, Check } from 'lucide-react';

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

const QUALIFICATION_CATEGORIES = [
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
      'B.Des / B.Arch (Design / Architecture)',
      'B.Pharma / B.Sc Nursing / Medical',
      'LLB / B.A. LLB (Law Graduate)',
      'Other Bachelor Degree'
    ]
  },
  {
    category: 'Post Graduation (Master’s Degree)',
    options: [
      'MBA - Human Resources (HR)',
      'MBA - Marketing & Sales',
      'MBA - Operations & Supply Chain',
      'MBA - Finance & Accounts',
      'MBA - International Business / General',
      'PGDM (Post Graduate Diploma in Management)',
      'MCA (Master of Computer Applications)',
      'M.Tech / M.E. - Mechanical Engineering',
      'M.Tech / M.E. - Other Branch',
      'M.Com (Master of Commerce)',
      'M.Sc (Master of Science)',
      'MA (Master of Arts)',
      'LLM (Master of Law)',
      'Other Master Degree'
    ]
  },
  {
    category: 'Professional Certifications & Doctorate',
    options: [
      'CA (Chartered Accountant)',
      'CS (Company Secretary)',
      'CMA / ICWA (Cost & Management Accountant)',
      'CFA (Chartered Financial Analyst)',
      'PhD / Doctorate',
      'Other Professional Certification'
    ]
  }
];

export default function PublicApplyPage({ params: pageParams }) {
  const routerParams = useParams();
  const [resolvedId, setResolvedId] = useState(() => {
    if (routerParams?.id) return routerParams.id;
    if (pageParams && typeof pageParams.then !== 'function' && pageParams.id) return pageParams.id;
    return null;
  });

  useEffect(() => {
    if (routerParams?.id) {
      setResolvedId(routerParams.id);
    } else if (pageParams) {
      if (typeof pageParams.then === 'function') {
        pageParams.then(p => {
          if (p?.id) setResolvedId(p.id);
        }).catch(() => {});
      } else if (pageParams.id) {
        setResolvedId(pageParams.id);
      }
    }
  }, [routerParams, pageParams]);

  const positionId = resolvedId || routerParams?.id;

  const [position, setPosition] = useState(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const [success, setSuccess] = useState(false);
  const [theme, setTheme] = useState('default');

  // Form State
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    alternate_phone: '',
    current_city: '',
    total_experience: '',
    highest_qualification: '',
    current_salary: '',
    expected_salary_min: '',
    expected_salary_max: '',
    notice_period: '',
    cover_note: ''
  });

  // Autocomplete & Searchable Combobox States
  const [showCityDropdown, setShowCityDropdown] = useState(false);
  const [showQualDropdown, setShowQualDropdown] = useState(false);
  const [submittedCode, setSubmittedCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Live Filtered Cities Suggestions (Top 10 matches)
  const filteredCities = useMemo(() => {
    const q = (form.current_city || '').trim().toLowerCase();
    if (!q || q.length < 1) return [];
    return MASTER_CITIES.filter(c => c.toLowerCase().includes(q)).slice(0, 10);
  }, [form.current_city]);

  // Live Filtered Qualifications (Grouped)
  const filteredQualifications = useMemo(() => {
    const q = (form.highest_qualification || '').trim().toLowerCase();
    if (!q) {
      return QUALIFICATION_CATEGORIES;
    }
    const matched = [];
    for (const cat of QUALIFICATION_CATEGORIES) {
      const filteredOpts = cat.options.filter(opt => opt.toLowerCase().includes(q));
      if (filteredOpts.length > 0) {
        matched.push({ category: cat.category, options: filteredOpts });
      }
    }
    return matched;
  }, [form.highest_qualification]);
  
  // File State
  const [resumeFile, setResumeFile] = useState(null);
  const [resumeName, setResumeName] = useState('');
  const [uploadProgress, setUploadProgress] = useState('');

  // Synchronize Active CRM Theme
  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('crm-theme') || 'default';
      setTheme(savedTheme);
      if (typeof document !== 'undefined' && document.body) {
        Array.from(document.body.classList).forEach(c => {
          if (c.startsWith('theme-')) document.body.classList.remove(c);
        });
        if (savedTheme && savedTheme !== 'default') {
          document.body.classList.add(savedTheme);
        }
      }
    } catch (_) {}
  }, []);

  useEffect(() => {
    if (!positionId) return;

    const fetchPosition = async () => {
      try {
        const data = await getPositionDetails(positionId);
        if (data) {
          setPosition(data);
          setErrorMsg(null);
        } else {
          setErrorMsg('Job position not found or has been closed.');
        }
      } catch (err) {
        console.error('Error fetching position:', err);
        setErrorMsg('An error occurred while loading job details.');
      } finally {
        setLoading(false);
      }
    };

    fetchPosition();
  }, [positionId]);

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    if (name === 'phone' || name === 'alternate_phone') {
      const cleanDigits = value.replace(/\D/g, '').slice(0, 10);
      setForm(prev => ({ ...prev, [name]: cleanDigits }));
      return;
    }
    setForm(prev => ({ ...prev, [name]: value }));
  };

  const handleFileChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    // Validate file size (200 KB max limit)
    if (file.size > 200 * 1024) {
      alert('File size exceeds the 200 KB limit. Please upload a file under 200 KB.');
      return;
    }

    setResumeFile(file);
    setResumeName(file.name);
  };

  const fileToBase64 = (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = () => {
        const base64String = reader.result.split(',')[1];
        resolve(base64String);
      };
      reader.onerror = (error) => reject(error);
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name || !form.email || !form.phone || !form.current_city || !form.total_experience || !form.highest_qualification || !form.notice_period) {
      alert('Please fill out all required fields marked with *');
      return;
    }

    // Validate Primary Mobile Number: Exactly 10 digits
    const cleanPhone = (form.phone || '').replace(/\D/g, '');
    if (cleanPhone.length !== 10) {
      alert('Contact Mobile Number must be exactly 10 digits (na kam na zyada).');
      return;
    }

    // Validate Alternate Mobile Number if entered: Exactly 10 digits
    if (form.alternate_phone) {
      const cleanAlt = form.alternate_phone.replace(/\D/g, '');
      if (cleanAlt.length !== 10) {
        alert('Alternate Mobile Number must be exactly 10 digits.');
        return;
      }
    }

    if (!form.highest_qualification.trim()) {
      alert('Please enter or select your Highest Qualification.');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    setUploadProgress('Preparing upload...');

    try {
      let resumeUrl = '';

      if (resumeFile) {
        setUploadProgress('Uploading resume...');
        const base64Data = await fileToBase64(resumeFile);
        const uploadRes = await uploadResumeToServer(resumeFile.name, base64Data);

        if (!uploadRes.success) {
          throw new Error(`Resume upload failed: ${uploadRes.error}`);
        }
        resumeUrl = uploadRes.url;
      }

      setUploadProgress('Submitting application...');
      const submitRes = await submitApplication(positionId, {
        ...form,
        highest_qualification: form.highest_qualification.trim(),
        resume_url: resumeUrl
      });

      if (!submitRes.success) {
        throw new Error(submitRes.error || 'Failed to submit application.');
      }

      if (submitRes.candidateCode) {
        setSubmittedCode(submitRes.candidateCode);
      }
      setSuccess(true);
    } catch (err) {
      console.error(err);
      setErrorMsg(err.message || 'An unexpected error occurred during submission.');
    } finally {
      setSubmitting(false);
      setUploadProgress('');
    }
  };

  if (loading) {
    return (
      <div className={`${theme} min-h-screen flex flex-col justify-center items-center bg-canvas text-ink font-sans px-3 md:px-4 box-border`}>
        <div className="crm-saas-card px-5 py-6 md:px-8 md:py-7 flex flex-col items-center text-center max-w-[320px] w-full">
          <div className="w-12 h-12 rounded-2xl bg-accent/10 border border-solid border-accent/20 flex items-center justify-center mb-3.5">
            <Loader2 size={24} className="animate-spin text-accent" />
          </div>
          <p className="m-0 text-sm font-medium text-muted">Loading job details...</p>
        </div>
      </div>
    );
  }

  // Check if position is active (must be in S01 stage to accept applications)
  const isPositionActive = position && position.status === 'S01';

  if (errorMsg || !isPositionActive) {
    return (
      <div className={`${theme} min-h-screen flex flex-col justify-center items-center bg-canvas text-ink font-sans p-4 sm:p-8 box-border`}>
        <div className="crm-saas-card w-full max-w-[460px] p-5 sm:p-9 text-center shadow-lg">
          <div className="w-12 h-12 md:w-14 md:h-14 mx-auto mb-4 md:mb-5 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-solid border-amber-500/25 flex items-center justify-center">
            <AlertTriangle size={26} />
          </div>
          <h2 className="m-0 mb-2.5 text-lg md:text-2xl font-bold tracking-tight text-ink">Position Unavailable</h2>
          <p className="m-0 mb-6 text-sm leading-relaxed text-muted">
            {errorMsg || 'This job position is no longer active or is not accepting applications at this time.'}
          </p>
          <a
            href="/"
            className="crm-saas-btn-primary inline-flex items-center justify-center px-6 py-2.5 text-sm no-underline"
          >
            Return Home
          </a>
        </div>
      </div>
    );
  }

  const branchDisplay = position ? (
    formatBranchStandard({
      branch_code: position.branch_code,
      branch_name: position.branch_name,
      company: position.company
    }) || `${position.branch_code || 'TNT00001-B0001'} — ${position.branch_name || position.company || 'Headquarters'}`
  ) : '';

  return (
    <div className={`${theme} min-h-screen bg-canvas text-ink font-sans py-4 px-2.5 sm:py-10 sm:px-6 box-border flex flex-col justify-center items-center`}>
      <style dangerouslySetInnerHTML={{ __html: `
        @layer components {
          .apply-select option {
            background-color: var(--bg-surface, #ffffff);
            color: var(--text-primary, #0f172a);
          }
          .apply-field::placeholder {
            color: var(--text-secondary, #64748b);
            opacity: 0.72;
          }
        }
      `}} />

      <div className="crm-saas-card w-full max-w-[700px] p-4 sm:p-8 md:p-10 shadow-lg box-border">
        {success ? (
          <div className="text-center py-3 sm:py-6">
            <div className="inline-flex items-center justify-center w-14 h-14 md:w-16 md:h-16 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-solid border-emerald-500/25 mb-4 md:mb-5">
              <CheckCircle2 size={32} />
            </div>
            <h2 className="m-0 mb-2.5 text-xl sm:text-3xl font-extrabold tracking-tight text-ink">Application Submitted!</h2>
            <p className="m-0 mx-auto mb-5 md:mb-7 max-w-[460px] text-[13px] sm:text-base leading-relaxed text-muted">
              Thank you for applying, <strong className="font-semibold text-ink">{form.name}</strong>. Your details have been securely logged in our system. Our recruitment team will review your application for the <strong className="font-semibold text-ink">{position.title}</strong> role and contact you shortly.
            </p>
            <div className="mx-auto max-w-[420px] rounded-xl bg-raised border border-solid border-line p-4 md:p-5 flex flex-col gap-2.5 text-center">
              <span className="text-xs font-bold uppercase tracking-wider text-muted">
                Official Candidate Application ID
              </span>
              <div className="inline-flex items-center justify-center gap-2.5 md:gap-3 rounded-lg bg-surface border border-dashed border-accent/60 px-3 md:px-4 py-2.5 font-mono text-base md:text-lg font-extrabold tracking-wider text-accent tabular-nums break-all">
                <span>{submittedCode || `POS-${positionId.substring(0, 8).toUpperCase()}`}</span>
                <button
                  type="button"
                  onClick={() => {
                    const textToCopy = submittedCode || `POS-${positionId.substring(0, 8).toUpperCase()}`;
                    if (navigator.clipboard) {
                      navigator.clipboard.writeText(textToCopy);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2000);
                    }
                  }}
                  title="Copy Candidate ID"
                  className={`border-0 bg-transparent cursor-pointer inline-flex items-center justify-center p-1 rounded-md transition-colors hover:bg-raised ${copiedCode ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted hover:text-ink'}`}
                >
                  {copiedCode ? <Check size={18} /> : <Copy size={18} />}
                </button>
              </div>
              <span className={`text-xs ${copiedCode ? 'text-emerald-600 dark:text-emerald-400 font-medium' : 'text-muted'}`}>
                {copiedCode ? '✅ Copied to clipboard!' : 'Please save this ID for interview tracking & future communications.'}
              </span>
            </div>
          </div>
        ) : (
          <>
            {/* 1. Branch Branding & Assigned Recruiter Header */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 md:gap-3 pb-4 md:pb-5 mb-4 md:mb-6 border-0 border-b border-solid border-line">
              {/* Left: Branch Logo + Branch Standard Name */}
              <div className="flex items-center gap-2.5 md:gap-3.5 flex-1 min-w-0 sm:min-w-[220px]">
                {position.logo_url ? (
                  <img
                    src={position.logo_url}
                    alt={position.company || 'Company Logo'}
                    className="h-8 md:h-10 w-auto max-h-10 object-contain shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 md:w-11 md:h-11 rounded-xl bg-accent text-white flex items-center justify-center font-extrabold text-base shadow-sm shrink-0">
                    <Building2 size={20} />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="text-[13px] md:text-sm font-bold text-ink leading-snug">
                    {branchDisplay}
                  </div>
                  <div className="text-xs text-muted mt-0.5">
                    {position.company || 'Enterprise Workspace'}
                  </div>
                </div>
              </div>

              {/* Right: Assigned Recruiter Name Badge */}
              {position.recruiter_assigned && (
                <div className="inline-flex items-center gap-1.5 px-2.5 md:px-3 py-1 md:py-1.5 rounded-full bg-raised border border-solid border-line text-xs font-medium text-muted max-w-full">
                  <UserCheck size={14} className="text-accent shrink-0" />
                  <span>Recruiter: <strong className="font-semibold text-ink">{position.recruiter_assigned}</strong></span>
                </div>
              )}
            </div>

            {/* 2. Job Details Header */}
            <div className="pb-3 md:pb-4 mb-4 md:mb-5">
              <span className="inline-flex items-center px-2.5 md:px-3 py-1 rounded-full text-xs font-semibold tracking-wide bg-accent/10 text-accent border border-solid border-accent/25 mb-2 md:mb-2.5">
                {position.department}
              </span>
              <h1 className="m-0 text-lg sm:text-3xl font-extrabold tracking-tight text-ink leading-tight">
                Apply for {position.title}
              </h1>
              <div className="mt-3 md:mt-3.5 flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-1.5 md:gap-2 pb-0.5">
                <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-raised border border-solid border-line text-xs font-medium text-muted tabular-nums">
                  <Briefcase size={13} className="text-accent shrink-0" /> {position.openings} {position.openings > 1 ? 'Openings' : 'Opening'}
                </span>
                {position.job_type && (
                  <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-raised border border-solid border-line text-xs font-medium text-muted">
                    💼 {position.job_type}
                  </span>
                )}
                {position.experience_required && position.experience_required !== 'Any Experience' && (
                  <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-raised border border-solid border-line text-xs font-medium text-muted tabular-nums">
                    ⏳ Exp: {position.experience_required}
                  </span>
                )}
                {position.min_qualification && position.min_qualification !== 'Any / Uneducated' && (
                  <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-raised border border-solid border-line text-xs font-medium text-muted">
                    🎓 Min. Qual: {position.min_qualification}
                  </span>
                )}
                {position.work_mode && (
                  <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-raised border border-solid border-line text-xs font-medium text-muted">
                    📍 {position.work_mode}
                  </span>
                )}
                {position.shift_type && (
                  <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-raised border border-solid border-line text-xs font-medium text-muted tabular-nums">
                    🕒 Shift: {position.shift_type}
                  </span>
                )}
                {position.gender_preference && position.gender_preference !== 'No Preference (Any)' && (
                  <span className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-raised border border-solid border-line text-xs font-medium text-muted">
                    🚻 {position.gender_preference}
                  </span>
                )}
              </div>
              {position.key_skills && (
                <div className="mt-2.5 md:mt-3 flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap items-center gap-1.5 pb-0.5">
                  <span className="shrink-0 text-xs font-semibold text-muted mr-0.5">Key Skills:</span>
                  {position.key_skills.split(',').map((skill, sIdx) => {
                    const sk = skill.trim();
                    if (!sk) return null;
                    return (
                      <span
                        key={sIdx}
                        className="shrink-0 inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-accent/10 text-accent border border-solid border-accent/20"
                      >
                        {sk}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. JD summary */}
            {position.jd_text && (
              <div className="rounded-xl bg-raised border border-dashed border-line-strong p-3.5 sm:p-5 mb-5 md:mb-7">
                <h4 className="m-0 mb-2 text-xs font-bold uppercase tracking-wider text-ink">Job Description Summary</h4>
                <p className="m-0 text-[13px] md:text-sm leading-relaxed text-muted whitespace-pre-wrap">
                  {position.jd_text}
                </p>
              </div>
            )}

            {/* 4. Application Form */}
            <form onSubmit={handleSubmit} className="flex flex-col gap-5">

              {/* Row 1: Full Name */}
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                  <User size={13} className="shrink-0" /> Full Name *
                </label>
                <input
                  required
                  type="text"
                  name="name"
                  value={form.name}
                  onChange={handleInputChange}
                  placeholder="Enter your full name"
                  className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink disabled:opacity-60 disabled:cursor-not-allowed"
                  disabled={submitting}
                />
              </div>

              {/* Row 2: Email & Contact Mobile Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <Mail size={13} className="shrink-0" /> Email Address *
                  </label>
                  <input
                    required
                    type="email"
                    name="email"
                    value={form.email}
                    onChange={handleInputChange}
                    placeholder="name@example.com"
                    className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink disabled:opacity-60 disabled:cursor-not-allowed"
                    disabled={submitting}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <Phone size={13} className="shrink-0" /> Contact Mobile Number *
                  </label>
                  <input
                    required
                    type="tel"
                    name="phone"
                    value={form.phone}
                    onChange={handleInputChange}
                    placeholder="10-digit mobile number"
                    maxLength={10}
                    minLength={10}
                    pattern="[0-9]{10}"
                    inputMode="numeric"
                    className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    disabled={submitting}
                  />
                </div>
              </div>

              {/* Row 3: Alternate Mobile & Current City */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <Phone size={13} className="shrink-0" /> Alternate Mobile Number (Optional)
                  </label>
                  <input
                    type="tel"
                    name="alternate_phone"
                    value={form.alternate_phone}
                    onChange={handleInputChange}
                    placeholder="10-digit alternate mobile number"
                    maxLength={10}
                    minLength={10}
                    pattern="[0-9]{10}"
                    inputMode="numeric"
                    className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    disabled={submitting}
                  />
                </div>
                <div className="relative flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <MapPin size={13} className="shrink-0" /> Current City / Location *
                  </label>
                  <div className="relative">
                    <input
                      required
                      type="text"
                      name="current_city"
                      value={form.current_city}
                      onChange={(e) => {
                        handleInputChange(e);
                        setShowCityDropdown(true);
                      }}
                      onFocus={() => {
                        if (form.current_city) setShowCityDropdown(true);
                      }}
                      onBlur={() => {
                        setTimeout(() => setShowCityDropdown(false), 250);
                      }}
                      autoComplete="off"
                      placeholder="Type city (e.g. Ludhiana, Raian, Chandigarh...)"
                      className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink disabled:opacity-60 disabled:cursor-not-allowed"
                      disabled={submitting}
                    />

                    {/* Auto-suggest dropdown popup */}
                    {showCityDropdown && filteredCities.length > 0 && (
                      <div className="absolute top-[calc(100%+4px)] left-0 right-0 z-50 bg-surface border border-solid border-line-strong rounded-xl shadow-xl max-h-[220px] overflow-y-auto py-1">
                        {filteredCities.map((city) => (
                          <div
                            key={city}
                            onMouseDown={() => {
                              setForm(prev => ({ ...prev, current_city: city }));
                              setShowCityDropdown(false);
                            }}
                            className="px-3.5 py-2.5 cursor-pointer text-sm flex items-center gap-2 border-0 border-b border-solid border-line last:border-b-0 text-ink hover:bg-raised transition-colors"
                          >
                            <MapPin size={13} className="text-accent shrink-0" />
                            <span>{city}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 4: Total Experience & Notice Period */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <Briefcase size={13} className="shrink-0" /> Total Experience *
                  </label>
                  <select
                    required
                    name="total_experience"
                    value={form.total_experience}
                    onChange={handleInputChange}
                    className="crm-saas-input apply-select w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink cursor-pointer tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    disabled={submitting}
                  >
                    <option value="">Select Total Experience *</option>
                    <option value="Fresher (No Experience)">Fresher (No Experience)</option>
                    <option value="Less than 1 Year">Less than 1 Year</option>
                    <option value="1 - 2 Years">1 - 2 Years</option>
                    <option value="2 - 3 Years">2 - 3 Years</option>
                    <option value="3 - 5 Years">3 - 5 Years</option>
                    <option value="5 - 7 Years">5 - 7 Years</option>
                    <option value="7 - 10 Years">7 - 10 Years</option>
                    <option value="10+ Years">10+ Years</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <Clock size={13} className="shrink-0" /> Notice Period / Availability *
                  </label>
                  <select
                    required
                    name="notice_period"
                    value={form.notice_period}
                    onChange={handleInputChange}
                    className="crm-saas-input apply-select w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink cursor-pointer tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    disabled={submitting}
                  >
                    <option value="">Select Notice Period *</option>
                    <option value="Immediate Joiner (Available Now)">Immediate Joiner (Available Now)</option>
                    <option value="7 Days">7 Days</option>
                    <option value="15 Days">15 Days</option>
                    <option value="30 Days (1 Month)">30 Days (1 Month)</option>
                    <option value="45 Days">45 Days</option>
                    <option value="60 Days (2 Months)">60 Days (2 Months)</option>
                    <option value="90 Days (3 Months)">90 Days (3 Months)</option>
                    <option value="Serving Notice Period">Serving Notice Period</option>
                  </select>
                </div>
              </div>

              {/* Row 5: Highest Qualification */}
              <div className="grid grid-cols-1 gap-4">
                <div className="relative flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <GraduationCap size={13} className="shrink-0" /> Highest Qualification *
                  </label>
                  <div className="relative">
                    <input
                      required
                      type="text"
                      name="highest_qualification"
                      value={form.highest_qualification}
                      onChange={(e) => {
                        handleInputChange(e);
                        setShowQualDropdown(true);
                      }}
                      onFocus={() => {
                        setShowQualDropdown(true);
                      }}
                      onBlur={() => {
                        setTimeout(() => setShowQualDropdown(false), 250);
                      }}
                      autoComplete="off"
                      placeholder="Select or type qualification (e.g. Class 8, ITI, B.Tech...)"
                      className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas pl-3.5 pr-9 py-2.5 text-sm text-ink disabled:opacity-60 disabled:cursor-not-allowed"
                      disabled={submitting}
                    />
                    <div
                      role="button"
                      tabIndex={-1}
                      onClick={() => setShowQualDropdown(prev => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer flex items-center justify-center p-1 text-muted hover:text-ink transition-colors"
                    >
                      <ChevronDown size={16} />
                    </div>

                    {/* Grouped Searchable Dropdown Popup */}
                    {showQualDropdown && (
                      <div className="absolute top-[calc(100%+4px)] left-0 right-0 z-50 bg-surface border border-solid border-line-strong rounded-xl shadow-xl max-h-[260px] overflow-y-auto">
                        {filteredQualifications.length === 0 ? (
                          <div className="p-3 text-sm text-muted italic">
                            Custom: "{form.highest_qualification}" (Click away or press Tab to keep this)
                          </div>
                        ) : (
                          filteredQualifications.map((cat) => (
                            <div key={cat.category}>
                              <div className="sticky top-0 px-3.5 py-2 text-[11px] font-bold uppercase tracking-wider text-accent bg-raised border-0 border-b border-solid border-line">
                                {cat.category}
                              </div>
                              {cat.options.map((opt) => (
                                <div
                                  key={opt}
                                  onMouseDown={() => {
                                    setForm(prev => ({ ...prev, highest_qualification: opt }));
                                    setShowQualDropdown(false);
                                  }}
                                  className={`px-3.5 py-2.5 cursor-pointer text-sm border-0 border-b border-solid border-line last:border-b-0 hover:bg-raised transition-colors ${form.highest_qualification === opt ? 'text-accent font-semibold bg-accent/10' : 'text-ink font-normal'}`}
                                >
                                  {opt}
                                </div>
                              ))}
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 5: Current & Expected Salary */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <DollarSign size={13} className="shrink-0" /> Current Salary (₹/month)
                  </label>
                  <input
                    type="number"
                    name="current_salary"
                    value={form.current_salary}
                    onChange={handleInputChange}
                    placeholder="e.g. 25000 (optional)"
                    className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    disabled={submitting}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <DollarSign size={13} className="shrink-0" /> Exp. Salary Min (₹/month)
                  </label>
                  <input
                    type="number"
                    name="expected_salary_min"
                    value={form.expected_salary_min}
                    onChange={handleInputChange}
                    placeholder="Min salary (optional)"
                    className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    disabled={submitting}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                    <DollarSign size={13} className="shrink-0" /> Exp. Salary Max (₹/month)
                  </label>
                  <input
                    type="number"
                    name="expected_salary_max"
                    value={form.expected_salary_max}
                    onChange={handleInputChange}
                    placeholder="Max salary (optional)"
                    className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                    disabled={submitting}
                  />
                </div>
              </div>

              {/* Row 6: Resume Upload */}
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                  <FileText size={13} className="shrink-0" /> Resume / CV (Optional)
                </label>
                <div className="relative rounded-xl border-2 border-dashed border-line-strong bg-raised/70 hover:border-accent/60 hover:bg-raised transition-colors p-4 md:p-6 text-center cursor-pointer">
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx,.txt"
                    onChange={handleFileChange}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full border-0"
                    disabled={submitting}
                  />
                  <div className="text-muted text-sm">
                    {resumeName ? (
                      <span className="font-semibold text-accent break-all">📄 {resumeName}</span>
                    ) : (
                      <span>
                        Drag and drop your file here or <span className="text-accent font-semibold">Browse</span>
                        <br />
                        <span className="text-xs text-muted/85 tabular-nums">Supported formats: PDF, DOC, DOCX, TXT (Max 200 KB)</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Row 7: Brief Remarks / Cover Note */}
              <div className="flex flex-col gap-1.5">
                <label className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted">
                  <AlignLeft size={13} className="shrink-0" /> Key Skills & Remarks (Optional)
                </label>
                <textarea
                  name="cover_note"
                  rows={3}
                  value={form.cover_note}
                  onChange={handleInputChange}
                  placeholder="Share any key skills, strengths, achievements, or notes for the recruiter..."
                  className="crm-saas-input apply-field w-full box-border border border-solid border-line-strong bg-canvas px-3.5 py-2.5 text-sm text-ink resize-y min-h-[84px] font-sans leading-relaxed disabled:opacity-60 disabled:cursor-not-allowed"
                  disabled={submitting}
                />
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={submitting}
                className="crm-saas-btn-primary w-full border-0 py-3.5 px-6 text-sm sm:text-base font-bold cursor-pointer inline-flex items-center justify-center gap-2 shadow-md disabled:opacity-60 disabled:cursor-not-allowed active:scale-[0.99]"
              >
                {submitting ? (
                  <>
                    <Loader2 size={18} className="animate-spin text-white shrink-0" />
                    <span className="text-white font-bold">
                      {uploadProgress || 'Submitting Application...'}
                    </span>
                  </>
                ) : (
                  <span className="text-white font-bold">
                    Submit Application
                  </span>
                )}
              </button>

              {errorMsg && (
                <div className="mt-1 px-4 py-3 rounded-xl bg-red-500/10 border border-solid border-red-500/25 text-red-600 dark:text-red-400 text-sm font-medium flex items-center gap-2">
                  <AlertTriangle size={16} className="shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

            </form>
          </>
        )}
      </div>
    </div>
  );
}
