'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { load as loadCashfreeSdk } from '@cashfreepayments/cashfree-js';
import { getPublishedPublicCatalog, recordPublicEvent } from '@/app/actions/saasPublic';
import { readOrder,publicOrder } from '@/lib/saasCommercial';
import PlanWizardClient from '@/components/SaaS/PublicPricing/PlanWizardClient';
import ContactSalesClient from '@/components/SaaS/PublicPricing/ContactSalesClient';
import SaasPlanMatrix from '@/components/SaaS/SaasPlanMatrix';
import {
  Building2,
  User,
  Mail,
  Phone,
  Lock,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  ArrowLeft,
  ShieldCheck,
  Users,
  Clock,
  Layers,
} from 'lucide-react';
import {
  getPublicSignupCatalog,
  issueSignupHumanChallenge,
  requestWorkspaceSignupEmailOtp,
  verifyWorkspaceSignupEmailOtp,
  submitWorkspaceSignupRequest,
} from '@/app/actions/saasSignup';
import loginStyles from '../login/login.module.css';

function formatCooldownTimer(totalSeconds) {
  const sec = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
  if (sec < 60) return `${sec}s`;
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const remSec = sec % 60;
  if (hours > 0) {
    return remSec > 0 ? `${hours}h ${minutes}m ${remSec}s` : `${hours}h ${minutes}m`;
  }
  return remSec > 0 ? `${minutes}m ${remSec}s` : `${minutes}m`;
}

function formatBranchLabel(count) {
  const n = Math.max(1, Number(count) || 1);
  return `${n} ${n === 1 ? 'branch' : 'branches'}`;
}

function formatPaiseINR(paise) {
  const val = Number(paise || 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: Math.abs(val) % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(val / 100);
}

const FEATURED_SIGNUP_IDS = ['starter', 'pro_plus', 'growth_plus', 'ultra_plus', 'infinite'];

export default function WorkspaceSignupPage() {
  const [companyName, setCompanyName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminMobile, setAdminMobile] = useState('');
  const [gstin, setGstin] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [regionType, setRegionType] = useState('NATIONAL');
  const [countryId, setCountryId] = useState('');
  const [countryName, setCountryName] = useState('India');
  const [selectedStateId, setSelectedStateId] = useState('');
  const [locationCountries, setLocationCountries] = useState([]);
  const [locationStates, setLocationStates] = useState([]);
  const [locationDistricts, setLocationDistricts] = useState([]);
  const [loadingStates, setLoadingStates] = useState(false);
  const [loadingDistricts, setLoadingDistricts] = useState(false);
  const [signupState, setSignupState] = useState('');
  const [signupDistrict, setSignupDistrict] = useState('');
  const [signupPincode, setSignupPincode] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [billingCycleMonths, setBillingCycleMonths] = useState(12);
  const [couponCode, setCouponCode] = useState('');
  const [purchase,setPurchase]=useState(null);
  const [referralCode,setReferralCode]=useState('');
  const [policy,setPolicy]=useState(null);
  const [quoteToken,setQuoteToken]=useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [analyticsConsent, setAnalyticsConsent] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const hasPasswordLen = password.length >= 8;
  const hasConfirmInput = confirmPassword.length > 0;
  const passwordsMatch = hasConfirmInput && password === confirmPassword;
  const passwordsMismatch = hasConfirmInput && password !== confirmPassword;
  const [trialDays, setTrialDays] = useState(3);
  const [trialSeats, setTrialSeats] = useState(3);
  const [pubCatalog, setPubCatalog] = useState(null);
  const [planMode, setPlanMode] = useState('fixed');
  const [intentMode, setIntentMode] = useState('trial');
  const [orderUsers, setOrderUsers] = useState(3);
  const [orderBranches, setOrderBranches] = useState(1);
  const [orderQuantities, setOrderQuantities] = useState({});
  const [activatedResult, setActivatedResult] = useState(null);
  const [verifyingOrder, setVerifyingOrder] = useState(false);
  const [modalView, setModalView] = useState(null);
  const [signupStep, setSignupStep] = useState(1);
  const formCardRef = useRef(null);
  const scrollToFormTop = () => {
    formCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  useEffect(() => {
    if (!modalView) return;
    const onKey = e => { if (e.key === 'Escape') setModalView(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalView]);
  const applyBuilderOrder = selection => {
    if (!pubCatalog) return;
    try {
      const order = publicOrder(pubCatalog, selection);
      setPurchase({ ...order, preview: pubCatalog.isPreview });
      setIntentMode('buy');
      setSelectedPlanId(selection.planId === 'custom' ? 'custom' : selection.planId);
      setOrderUsers(selection.users);
      setOrderBranches(selection.branches);
      setOrderQuantities(selection.quantities || {});
      setBillingCycleMonths(selection.months);
      setPlanMode(selection.planId === 'custom' ? 'custom' : Object.values(selection.quantities || {}).some(v => Number(v) > 0) ? 'hybrid' : 'fixed');
      setModalView(null);
    } catch (err) {
      setErrorMsg(err?.message || 'Could not apply selected plan.');
    }
  };
  const switchIntentHref = (targetIntent, overridePlanId = '') => {
    const planParam = overridePlanId || selectedPlanId || purchase?.selection?.planId || 'growth_plus';
    const qs = new URLSearchParams({
      intent: targetIntent,
      plan: planParam,
      users: String(Math.max(1, Number(orderUsers) || 1)),
      branches: String(Math.max(1, Number(orderBranches) || 1)),
      months: String([1, 3, 6, 12].includes(Number(billingCycleMonths)) ? Number(billingCycleMonths) : 12),
    });
    if (Object.keys(orderQuantities || {}).length > 0) {
      qs.set('extras', JSON.stringify(orderQuantities));
    }
    return `/workspace-signup?${qs.toString()}`;
  };
  const handleSwitchIntent = (targetIntent) => {
    setErrorMsg('');
    setIntentMode(targetIntent);
    let nextPlanId = selectedPlanId || purchase?.selection?.planId || 'growth_plus';
    if (targetIntent === 'buy') {
      if (pubCatalog) {
        try {
          const order = publicOrder(pubCatalog, {
            planId: nextPlanId,
            users: Math.max(1, Number(orderUsers) || 1),
            branches: Math.max(1, Number(orderBranches) || 1),
            months: [1, 3, 6, 12].includes(Number(billingCycleMonths)) ? Number(billingCycleMonths) : 12,
            quantities: orderQuantities || {},
          });
          nextPlanId = order.selection.planId;
          setSelectedPlanId(nextPlanId);
          setPurchase({ ...order, preview: pubCatalog.isPreview });
        } catch {
          setPurchase(null);
        }
      }
    } else {
      setPurchase(null);
      const plans = Array.isArray(pubCatalog?.plans) ? pubCatalog.plans : [];
      if (plans.length > 0) {
        const current = plans.find(p => p.id === nextPlanId);
        if (!current || !current.trial) {
          const starterTrial = plans.find(p => p.id === 'starter' && p.trial)
            || plans.find(p => p.trial)
            || current
            || plans[0];
          if (starterTrial?.id) {
            nextPlanId = starterTrial.id;
            setSelectedPlanId(nextPlanId);
          }
        }
      }
    }
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      window.history.replaceState(null, '', switchIntentHref(targetIntent, nextPlanId));
    }
  };
  const handleOrderUsersChange = (rawValue) => {
    const nextUsers = Math.max(1, Math.min(10000, Math.floor(Number(rawValue) || 1)));
    const prevUsers = Math.max(1, Number(orderUsers) || 1);
    setOrderUsers(nextUsers);
    const featMap = new Map((pubCatalog?.features || []).map(f => [f.code || f.key, f]));
    setOrderQuantities(prev => {
      if (!prev || typeof prev !== 'object') return prev;
      let changed = false;
      const next = {};
      for (const [code, rawQty] of Object.entries(prev)) {
        const qty = Math.floor(Number(rawQty) || 0);
        if (qty <= 0) continue;
        const unit = featMap.get(code)?.unit || 'user';
        if (unit === 'company') {
          next[code] = 1;
        } else if (qty === prevUsers || qty > nextUsers) {
          next[code] = nextUsers;
          if (next[code] !== qty) changed = true;
        } else {
          next[code] = qty;
        }
      }
      return changed ? next : prev;
    });
  };
  const [selectedModules, setSelectedModules] = useState([
    'LEADS_ONLY',
    'TASK_DELEGATION',
    'SMART_CHECKLIST',
    'ATTENDANCE',
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successData, setSuccessData] = useState(null);

  // Email OTP verification state
  const [otpToken, setOtpToken] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [otpMsg, setOtpMsg] = useState('');
  const [otpError, setOtpError] = useState('');
  const [emailVerifiedToken, setEmailVerifiedToken] = useState('');
  const [honeypot, setHoneypot] = useState('');
  const [humanChallenge, setHumanChallenge] = useState(null);
  const [humanAnswer, setHumanAnswer] = useState('');
  const isEmailVerified = Boolean(emailVerifiedToken);

  const refreshHumanChallenge = async () => {
    try {
      const res = await issueSignupHumanChallenge();
      if (res?.gateToken) {
        setHumanChallenge({ question: res.question, gateToken: res.gateToken });
        setHumanAnswer('');
      }
    } catch {
      /* keep existing */
    }
  };

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setTimeout(() => setOtpCooldown(c => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  const handleSendEmailOtp = async () => {
    setOtpError('');
    setOtpMsg('');
    const cleanEmail = adminEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setOtpError('Enter a valid email address first.');
      return;
    }
    if (!humanChallenge?.gateToken || !humanAnswer.trim()) {
      setOtpError('Please solve the human verification question first.');
      return;
    }
    setOtpSending(true);
    try {
      const res = await requestWorkspaceSignupEmailOtp(cleanEmail, adminName, {
        honeypot,
        gateToken: humanChallenge.gateToken,
        humanAnswer: humanAnswer.trim(),
      });
      if (res?.humanChallenge?.gateToken) {
        setHumanChallenge(res.humanChallenge);
        setHumanAnswer('');
      }
      if (!res?.success) {
        if (Number(res?.retryAfterSeconds) > 0) {
          setOtpCooldown(Math.ceil(Number(res.retryAfterSeconds)));
        }
        setOtpError(res?.error || 'Could not send OTP.');
        return;
      }
      setOtpToken(res.otpToken);
      setOtpInput('');
      setOtpCooldown(Math.max(60, Number(res.nextCooldownSeconds) || 60));
      setOtpMsg(res.message || `6-digit OTP sent to ${cleanEmail}`);
    } catch (err) {
      setOtpError(err?.message || 'Unable to send OTP.');
      refreshHumanChallenge();
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyEmailOtp = async () => {
    setOtpError('');
    setOtpMsg('');
    if (!otpToken) {
      setOtpError('Please click Send OTP first.');
      return;
    }
    if (otpInput.length !== 6) {
      setOtpError('Enter the 6-digit OTP code.');
      return;
    }
    setOtpVerifying(true);
    try {
      const res = await verifyWorkspaceSignupEmailOtp(adminEmail.trim().toLowerCase(), otpInput, otpToken);
      if (!res?.success) {
        setOtpError(res?.error || 'OTP verification failed.');
        return;
      }
      setEmailVerifiedToken(res.verifiedToken);
      setOtpToken('');
      setOtpInput('');
      setOtpMsg('Email verified successfully.');
    } catch (err) {
      setOtpError(err?.message || 'Could not verify OTP.');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleResetEmailVerification = () => {
    setEmailVerifiedToken('');
    setOtpToken('');
    setOtpInput('');
    setOtpMsg('');
    setOtpError('');
  };

  useEffect(() => {
    let active = true;
    const qsTimer = setTimeout(() => {
      if (!active || typeof window === 'undefined') return;
      const qs = new URLSearchParams(window.location.search);
      try{
        setReferralCode((qs.get('ref')||sessionStorage.getItem('saas-ref')||'').slice(0,40));
        if(sessionStorage.getItem('saas-events')==='yes') recordPublicEvent('SIGNUP_STARTED',true).catch(()=>{});
      }catch { /* Storage is optional. */ }
      const returnOrderId = String(qs.get('signup_order_id') || '').trim();
      if (/^SPCSIGN_[A-Za-z0-9]+$/.test(returnOrderId)) {
        setIntentMode('buy');
        setVerifyingOrder(true);
        fetch('/api/public/saas-signup-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: returnOrderId }),
        })
          .then(r => r.json().catch(() => ({})))
          .then(data => {
            if (!active) return;
            if (data?.status === 'ACTIVATED') setActivatedResult(data);
            else setErrorMsg(data?.error || data?.message || 'Payment verification is pending. Please refresh in a few seconds.');
          })
          .catch(() => { if (active) setErrorMsg('Could not verify payment status yet. Please refresh shortly.'); })
          .finally(() => { if (active) setVerifyingOrder(false); });
      }
      const isBuyIntent = qs.get('intent') === 'buy';
      setIntentMode(isBuyIntent ? 'buy' : 'trial');
      if (isBuyIntent) setQuoteToken(qs.get('quote') || '');
      const rawUsers = Number(qs.get('users'));
      const rawBranches = Number(qs.get('branches'));
      const m = Number(qs.get('months'));
      const safeUsers = Number.isInteger(rawUsers) && rawUsers >= 1 && rawUsers <= 10000 ? rawUsers : null;
      const safeBranches = Number.isInteger(rawBranches) && rawBranches >= 1 && rawBranches <= 1000 ? rawBranches : null;
      const safeMonths = [1, 3, 6, 12].includes(m) ? m : 12;
      if (safeUsers) setOrderUsers(safeUsers);
      if (safeBranches) setOrderBranches(safeBranches);
      setBillingCycleMonths(safeMonths);
      getPublishedPublicCatalog().then(pub => {
        if (!active) return;
        setPubCatalog(pub || null);
        const rawPlan = String(qs.get('plan') || '').trim().toLowerCase();
        const validPlan = pub?.plans?.find(p => p.id === rawPlan);
        const fallbackPlan = validPlan || (rawPlan === 'custom' ? { id: 'custom' } : null) || pub?.plans?.find(p => p.id === (isBuyIntent ? 'growth_plus' : 'starter')) || pub?.plans?.[0];
        if (isBuyIntent) {
          try {
            const parsed = readOrder(qs);
            const targetId = validPlan || rawPlan === 'custom' ? parsed.planId : (fallbackPlan?.id || 'growth_plus');
            const order = publicOrder(pub, {
              planId: targetId,
              users: safeUsers || parsed.users || 1,
              branches: safeBranches || parsed.branches || 1,
              months: safeMonths,
              quantities: parsed.quantities || {},
            });
            setSelectedPlanId(order.selection.planId);
            setOrderUsers(order.selection.users);
            setOrderBranches(order.selection.branches);
            setOrderQuantities(order.selection.quantities || {});
            setPlanMode(order.selection.planId === 'custom' ? 'custom' : Object.values(order.selection.quantities || {}).some(v => Number(v) > 0) ? 'hybrid' : 'fixed');
            setPurchase({ ...order, preview: pub.isPreview });
          } catch {
            if (fallbackPlan) {
              const order = publicOrder(pub, { planId: fallbackPlan.id, users: safeUsers || 1, branches: safeBranches || 1, months: safeMonths, quantities: {} });
              setSelectedPlanId(fallbackPlan.id);
              setOrderUsers(order.selection.users);
              setOrderBranches(order.selection.branches);
              setPurchase({ ...order, preview: pub.isPreview });
            }
          }
        } else if (fallbackPlan) {
          setSelectedPlanId(fallbackPlan.id);
        }
      }).catch(() => {
        if (isBuyIntent) setErrorMsg('Invalid purchase selection. Return to pricing.');
      });
    }, 0);
    getPublicSignupCatalog()
      .then(res => {
        if (!active) return;
        if (res?.humanChallenge?.gateToken) {
          setHumanChallenge(res.humanChallenge);
        } else {
          issueSignupHumanChallenge()
            .then(ch => {
              if (active && ch?.gateToken) {
                setHumanChallenge({ question: ch.question, gateToken: ch.gateToken });
              }
            })
            .catch(() => {});
        }
        const list = Array.isArray(res?.modules) ? res.modules : [];
        setPolicy(res?.defaults || null);
        if (res?.defaults?.trialDays) setTrialDays(res.defaults.trialDays);
        if (res?.defaults?.seats) setTrialSeats(res.defaults.seats);
        if (Array.isArray(res?.defaults?.starterModules) && res.defaults.starterModules.length > 0) {
          const valid = res.defaults.starterModules.filter(code => list.some(m => m.process_code === code));
          if (valid.length > 0) setSelectedModules(valid);
        }
      })
      .catch(() => {
        /* keep starter defaults */
      });
    return () => { active = false; clearTimeout(qsTimer); };
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      fetch('/api/public/saas-locations?level=countries').then(r => r.json()).catch(() => null),
      fetch('/api/public/saas-locations?level=states').then(r => r.json()).catch(() => null),
    ]).then(([cRes, sRes]) => {
      if (!active) return;
      const countries = Array.isArray(cRes?.items) ? cRes.items : [];
      setLocationCountries(countries);
      const india = countries.find(c => String(c.code || '').toUpperCase() === 'IND' || String(c.name || '').toLowerCase() === 'india');
      if (india?.id) setCountryId(india.id);
      if (Array.isArray(sRes?.items)) setLocationStates(sRes.items);
    });
    return () => { active = false; };
  }, []);

  const fetchStatesForCountry = async (targetCountryId = '') => {
    setLoadingStates(true);
    try {
      const qs = targetCountryId ? `level=states&countryId=${encodeURIComponent(targetCountryId)}` : 'level=states';
      const res = await fetch(`/api/public/saas-locations?${qs}`).then(r => r.json()).catch(() => null);
      setLocationStates(Array.isArray(res?.items) ? res.items : []);
    } finally {
      setLoadingStates(false);
    }
  };

  const handleRegionChange = (nextRegion) => {
    if (nextRegion === regionType) return;
    setRegionType(nextRegion);
    setSelectedStateId('');
    setSignupState('');
    setSignupDistrict('');
    setSignupPincode('');
    setLocationDistricts([]);
    if (nextRegion === 'NATIONAL') {
      const india = locationCountries.find(c => String(c.code || '').toUpperCase() === 'IND' || String(c.name || '').toLowerCase() === 'india');
      setCountryId(india?.id || '');
      setCountryName('India');
      setAdminMobile(prev => String(prev || '').replace(/\D/g, '').slice(0, 10));
      setGstin(prev => String(prev || '').slice(0, 15));
      void fetchStatesForCountry(india?.id || '');
    } else {
      setCountryId('');
      setCountryName('');
      setLocationStates([]);
    }
  };

  const handleCountrySelect = (nextCountryId) => {
    setSelectedStateId('');
    setSignupState('');
    setSignupDistrict('');
    setLocationDistricts([]);
    if (!nextCountryId || nextCountryId === '__OTHER__') {
      setCountryId(nextCountryId);
      setCountryName('');
      setLocationStates([]);
      return;
    }
    const matched = locationCountries.find(c => c.id === nextCountryId);
    setCountryId(nextCountryId);
    setCountryName(matched?.name || '');
    void fetchStatesForCountry(nextCountryId);
  };

  const handleStateSelect = async (nextStateId) => {
    setSelectedStateId(nextStateId);
    setSignupDistrict('');
    setLocationDistricts([]);
    const matched = locationStates.find(st => st.id === nextStateId);
    const nextStateName = matched?.name || '';
    setSignupState(nextStateName);
    if (!nextStateId) return;
    setLoadingDistricts(true);
    try {
      const qs = `level=districts&stateId=${encodeURIComponent(nextStateId)}&stateName=${encodeURIComponent(nextStateName)}`;
      const res = await fetch(`/api/public/saas-locations?${qs}`).then(r => r.json()).catch(() => null);
      setLocationDistricts(Array.isArray(res?.items) ? res.items : []);
    } finally {
      setLoadingDistricts(false);
    }
  };

  const validateStep1 = () => {
    if (intentMode === 'buy' && selectedPlanId === 'custom' && Object.values(orderQuantities || {}).every(v => Number(v) <= 0)) {
      setErrorMsg('Select at least one module in Custom Plan Builder before continuing.');
      return false;
    }
    if (intentMode !== 'buy' && policy?.enabled === false) {
      setErrorMsg('Free trials are currently paused. Switch to Direct Purchase to continue.');
      return false;
    }
    return true;
  };

  const validateStep2 = () => {
    if (companyName.trim().length < 2) {
      setErrorMsg('Please enter your Company / Business Name.');
      return false;
    }
    if (adminName.trim().length < 2) {
      setErrorMsg('Please enter the Administrator Full Name.');
      return false;
    }
    if (!isEmailVerified) {
      setErrorMsg('Please verify your official email address using OTP first.');
      return false;
    }
    const mobileDigits = adminMobile.replace(/\D/g, '');
    if (regionType === 'NATIONAL') {
      if (!/^[6-9]\d{9}$/.test(mobileDigits)) {
        setErrorMsg('Please enter a valid 10-digit Indian mobile number.');
        return false;
      }
    } else if (mobileDigits.length < 7 || mobileDigits.length > 15) {
      setErrorMsg('Please enter a valid international phone number (7-15 digits).');
      return false;
    }
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return false;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and Confirm Password do not match.');
      return false;
    }
    return true;
  };

  const goToStep = (targetStep) => {
    setErrorMsg('');
    if (targetStep > 1 && !validateStep1()) return;
    if (targetStep > 2 && !validateStep2()) {
      setSignupStep(2);
      scrollToFormTop();
      return;
    }
    setSignupStep(targetStep);
    scrollToFormTop();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (signupStep === 1) {
      goToStep(2);
      return;
    }
    if (signupStep === 2) {
      goToStep(3);
      return;
    }
    setErrorMsg('');
    if (!isEmailVerified) {
      setSignupStep(2);
      scrollToFormTop();
      setErrorMsg('Please verify your official email address using OTP first.');
      return;
    }
    if (password.length < 8) {
      setSignupStep(2);
      scrollToFormTop();
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setSignupStep(2);
      scrollToFormTop();
      setErrorMsg('Password and Confirm Password do not match.');
      return;
    }
    if (intentMode === 'buy' && !pubCatalog) {
      setErrorMsg('Please wait for the order summary or return to pricing.');
      return;
    }
    if (!purchase && !selectedPlanId && selectedModules.length === 0) {
      setErrorMsg('Please select at least one CRM module.');
      return;
    }
    if (!termsAccepted) {
      setErrorMsg('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }
    if (regionType === 'INTERNATIONAL' && countryName.trim().length < 2) {
      setErrorMsg('Please enter or select your Country.');
      return;
    }

    const resolvedCountry = regionType === 'NATIONAL' ? 'India' : countryName.trim();

    // Option B: Direct Cashfree PG Checkout + Atomic Auto-Activation for intent=buy
    if (intentMode === 'buy') {
      if (pubCatalog?.isPreview) {
        setErrorMsg('Online checkout is opening shortly. Please start a 3-day free trial or contact sales for immediate activation.');
        return;
      }
      setSubmitting(true);
      try {
        const orderRes = await fetch('/api/public/saas-signup-order', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            companyName,
            adminName,
            adminEmail,
            adminMobile,
            password,
            gstin,
            billingAddress,
            regionType,
            country: resolvedCountry,
            state: signupState,
            district: signupDistrict,
            pincode: signupPincode,
            couponCode,
            referralCode,
            termsAccepted,
            analyticsConsent,
            emailVerifiedToken,
            planId: selectedPlanId || purchase?.selection?.planId || 'growth_plus',
            users: Math.max(1, Number(orderUsers) || 1),
            branches: Math.max(1, Number(orderBranches) || 1),
            months: billingCycleMonths,
            quantities: orderQuantities || {},
          }),
        });
        const orderData = await orderRes.json().catch(() => ({}));
        if (!orderRes.ok || !orderData?.success || !orderData?.paymentSessionId) {
          setErrorMsg(orderData?.error || 'Could not start online checkout. Please check details and retry.');
          return;
        }
        const cfMode = orderData.checkoutMode === 'production' ? 'production' : 'sandbox';
        const cfSdk = await loadCashfreeSdk({ mode: cfMode });
        if (!cfSdk?.checkout) {
          setErrorMsg('Cashfree checkout SDK failed to load. Please retry.');
          return;
        }
        await cfSdk.checkout({
          paymentSessionId: orderData.paymentSessionId,
          redirectTarget: '_modal',
        });
        setVerifyingOrder(true);
        const verifyRes = await fetch('/api/public/saas-signup-verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ orderId: orderData.orderId }),
        });
        const verifyData = await verifyRes.json().catch(() => ({}));
        if (verifyData?.status === 'ACTIVATED') {
          setActivatedResult(verifyData);
        } else {
          setErrorMsg(verifyData?.error || verifyData?.message || 'Payment not confirmed yet. If money was deducted, activation will finish automatically via webhook.');
        }
      } catch (err) {
        setErrorMsg(err?.message || 'Unexpected error during online checkout.');
      } finally {
        setSubmitting(false);
        setVerifyingOrder(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitWorkspaceSignupRequest({
        companyName,
        adminName,
        adminEmail,
        adminMobile,
        password,
        gstin,
        billingAddress,
        regionType,
        country: resolvedCountry,
        state: signupState,
        district: signupDistrict,
        pincode: signupPincode,
        selectedPlanId: (!purchase && pubCatalog?.isPreview) ? null : (selectedPlanId || null),
        billingCycleMonths,
        couponCode,
        termsAccepted,
        analyticsConsent,
        emailVerifiedToken,
        requestedModules: selectedModules,
        requestedSeats:purchase?.selection.users || trialSeats,
        intent:purchase?'buy':'trial',branches:purchase?.selection.branches || 1,
        quantities:purchase?.selection.quantities || {},referralCode,quoteToken,
      });
      if (!res?.success) {
        setErrorMsg(res?.error || 'Could not submit workspace registration.');
        return;
      }
      setSuccessData(res);
    } catch (err) {
      setErrorMsg(err?.message || 'Unexpected error while submitting registration.');
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle = {
    width: '100%',
    height: '40px',
    padding: '0 0.78rem',
    borderRadius: '0.625rem',
    border: '1px solid var(--login-field-line)',
    fontSize: '0.88rem',
    background: 'var(--login-surface)',
    color: 'var(--login-text)',
    outline: 'none',
    boxSizing: 'border-box',
  };

  const labelStyle = {
    display: 'flex',
    alignItems: 'center',
    gap: '0.35rem',
    fontSize: '0.78rem',
    fontWeight: 700,
    color: 'var(--login-text)',
    marginBottom: '0.28rem',
  };

  return (
    <main
      className={loginStyles.screen}
      style={{ padding: 'clamp(0.75rem, 2.2vw, 1.5rem)' }}
    >
      <section
        ref={formCardRef}
        style={{
          width: 'min(100%, 960px)',
          background: 'var(--login-surface)',
          border: '1px solid var(--login-line)',
          borderTop: '3px solid var(--login-accent)',
          borderRadius: '1.15rem',
          boxShadow: '0 1px 2px rgb(0 0 0 / 6%), 0 20px 55px rgb(0 0 0 / 12%)',
          overflow: 'hidden',
        }}
      >
        <style dangerouslySetInnerHTML={{ __html: `
          .ws-header { padding: 1.15rem 1.5rem; }
          .ws-body { padding: 1.25rem 1.5rem 1.1rem; }
          .ws-header-top { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 0.85rem; }
          .ws-logo-plate { display: inline-grid; place-items: center; padding: 0.32rem 0.6rem; border: 1px solid #e4dcd0; border-radius: 0.65rem; background: #ffffff; flex-shrink: 0; }
          .ws-logo-img { display: block; width: 4.5rem; height: 2.35rem; object-fit: contain; }
          .ws-title-block { min-width: 0; }
          .ws-back-btn { justify-self: end; }
          .ws-back-short { display: none; }
          .ws-step-label-short { display: none; }
          .ws-quick-nav { scrollbar-width: none; -webkit-overflow-scrolling: touch; }
          .ws-quick-nav::-webkit-scrollbar { display: none; }
          @media (max-width: 639.98px) {
            .ws-header { padding: 0.9rem 1rem; }
            .ws-body { padding: 0.95rem 1rem 1rem; }
            .ws-header-top { grid-template-columns: auto 1fr; gap: 0.6rem 0.75rem; }
            .ws-logo-plate { padding: 0.24rem 0.45rem; }
            .ws-logo-img { width: 3.6rem; height: 1.9rem; }
            .ws-back-btn { grid-column: 2; grid-row: 1; padding: 0.38rem 0.68rem !important; font-size: 0.75rem !important; }
            .ws-back-full { display: none; }
            .ws-back-short { display: inline; }
            .ws-title-block { grid-column: 1 / -1; grid-row: 2; }
            .ws-approval-chip { display: none !important; }
            .ws-quick-nav { width: 100%; margin-left: 0 !important; flex-wrap: nowrap !important; overflow-x: auto; padding-bottom: 2px; }
          }
          @media (max-width: 519.98px) {
            .ws-step-label-full { display: none; }
            .ws-step-label-short { display: inline; }
          }
        ` }} />
        {/* Brand Header (Matches /login SPC Pearl & Midnight Themes) */}
        <header
          className="ws-header"
          style={{
            borderBottom: '1px solid var(--login-line)',
            background: 'var(--login-raised)',
          }}
        >
          <div className="ws-header-top">
            <div className="ws-logo-plate">
              <img
                src="/supuja-logo.png"
                alt="SuPuja Creations"
                className="ws-logo-img"
              />
            </div>
            <div className="ws-title-block">
              <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--login-accent)', letterSpacing: '0.02em', textTransform: 'uppercase' }}>
                SPC Workspace • Company Registration
              </div>
              <h1 style={{ margin: '0.1rem 0 0 0', fontSize: 'clamp(1.1rem, 2.2vw, 1.38rem)', fontWeight: 800, color: 'var(--login-text)', lineHeight: 1.2 }}>
                {intentMode === 'buy'
                  ? `Buy ${pubCatalog?.plans?.find(p => p.id === selectedPlanId)?.name || purchase?.quote?.name || 'Custom'} Plan — Workspace Checkout`
                  : `Start ${trialDays}-Day Free Trial${pubCatalog?.plans?.find(p => p.id === selectedPlanId)?.name ? ` — ${pubCatalog.plans.find(p => p.id === selectedPlanId).name}` : ''}`}
              </h1>
            </div>

            <Link
              href="/login"
              className="ws-back-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                padding: '0.45rem 0.85rem',
                borderRadius: '0.625rem',
                background: 'var(--login-surface)',
                color: 'var(--login-text)',
                border: '1px solid var(--login-line)',
                fontSize: '0.8rem',
                fontWeight: 700,
                textDecoration: 'none',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              <ArrowLeft size={14} />
              <span className="ws-back-full">Back to Login</span>
              <span className="ws-back-short">Login</span>
            </Link>
          </div>

          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginTop: '0.7rem', fontSize: '0.74rem' }}>
            <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--login-accent-soft)', color: 'var(--login-accent)', border: '1px solid var(--login-line)', padding: '0.22rem 0.65rem', borderRadius: '999px', fontWeight: 700 }}>
                <Clock size={12} /> {intentMode === 'buy' ? (purchase?.quote?.cycle || `${billingCycleMonths}m`) : trialDays + '-day trial'}
              </span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--login-accent-soft)', color: 'var(--login-accent)', border: '1px solid var(--login-line)', padding: '0.22rem 0.65rem', borderRadius: '999px', fontWeight: 700 }}>
                <Users size={12} /> {intentMode === 'buy' ? orderUsers : trialSeats} seats · {formatBranchLabel(intentMode === 'buy' ? orderBranches : (policy?.branches || 1))}
              </span>
              <span className="ws-approval-chip" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--login-surface)', color: 'var(--login-muted)', border: '1px solid var(--login-line)', padding: '0.22rem 0.65rem', borderRadius: '999px', fontWeight: 600 }}>
                <ShieldCheck size={12} /> {intentMode === 'buy' ? 'Instant Activation After Payment' : 'Quick Team Verification'}
              </span>
            </div>
            <nav className="ws-quick-nav" aria-label="Quick plan actions" style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center', marginLeft: 'auto' }}>
              {[
                ['pricing', 'Pricing'],
                ['compare', 'Compare Plans'],
                ['builder', 'Build Your Plan'],
                ['contact', 'Contact Sales'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setModalView(id)}
                  style={{
                    padding: '0.24rem 0.64rem',
                    borderRadius: '999px',
                    border: `1px solid ${modalView === id ? 'var(--login-accent)' : 'var(--login-line)'}`,
                    background: modalView === id ? 'var(--login-accent-soft)' : 'var(--login-surface)',
                    color: id === 'contact' || modalView === id ? 'var(--login-accent)' : 'var(--login-text)',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                  }}
                >
                  {label}
                </button>
              ))}
            </nav>
          </div>
        </header>

        {/* Form Body */}
        <div className="ws-body">
          {verifyingOrder ? (
            <div style={{ textAlign: 'center', padding: '2rem 1rem' }}>
              <strong style={{ fontSize: '1.05rem', color: 'var(--login-text)' }}>Verifying your payment &amp; activating workspace…</strong>
              <p style={{ marginTop: '0.5rem', fontSize: '0.84rem', color: 'var(--login-muted)' }}>Please do not close this tab.</p>
            </div>
          ) : activatedResult ? (
            <div style={{ textAlign: 'center', padding: '1.5rem 0.5rem' }}>
              <div style={{ width: '60px', height: '60px', borderRadius: '999px', background: 'var(--login-accent-soft)', color: 'var(--login-success)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.9rem' }}>
                <CheckCircle2 size={32} />
              </div>
              <h2 style={{ margin: '0 0 0.45rem 0', fontSize: '1.28rem', fontWeight: 800, color: 'var(--login-text)' }}>
                Workspace Activated!
              </h2>
              <p style={{ margin: '0 auto 1rem', maxWidth: '520px', fontSize: '0.88rem', color: 'var(--login-muted)' }}>
                Your payment has been verified and your SPC Workspace account is live.
              </p>
              <div style={{ background: 'var(--login-raised)', border: '1px solid var(--login-line)', borderRadius: '0.75rem', padding: '0.85rem 1.1rem', maxWidth: '460px', margin: '0 auto 1.25rem', textAlign: 'left', fontSize: '0.84rem', color: 'var(--login-text)', display: 'grid', gap: '0.3rem' }}>
                <div>Tenant Code: <strong>{activatedResult.tenantCode}</strong></div>
                <div>Login Email: <strong>{activatedResult.loginEmail}</strong></div>
                {activatedResult.taxInvoiceNumber && <div>Tax Invoice: <strong>{activatedResult.taxInvoiceNumber}</strong></div>}
                {activatedResult.receiptNumber && <div>Payment Receipt: <strong>{activatedResult.receiptNumber}</strong></div>}
              </div>
              <Link href="/login" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: 'var(--login-accent-fill)', color: 'var(--login-on-accent)', padding: '0.68rem 1.4rem', borderRadius: '0.65rem', textDecoration: 'none', fontWeight: 700, fontSize: '0.88rem' }}>
                <ArrowLeft size={16} /> Go to Login
              </Link>
            </div>
          ) : successData ? (
            <div style={{ textAlign: 'center', padding: '1.5rem 0.5rem' }}>
              <div style={{ width: '60px', height: '60px', borderRadius: '999px', background: 'var(--login-accent-soft)', color: 'var(--login-success)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 0.9rem' }}>
                <CheckCircle2 size={32} />
              </div>
              <h2 style={{ margin: '0 0 0.45rem 0', fontSize: '1.25rem', fontWeight: 800, color: 'var(--login-text)' }}>
                Workspace Registration Submitted!
              </h2>
              <p style={{ margin: '0 auto 1.15rem', maxWidth: '520px', fontSize: '0.88rem', color: 'var(--login-muted)', lineHeight: 1.55 }}>
                {successData.message}
              </p>
              <div style={{ background: 'var(--login-raised)', border: '1px solid var(--login-line)', borderRadius: '0.75rem', padding: '0.85rem 1.1rem', maxWidth: '460px', margin: '0 auto 1.25rem', textAlign: 'left', fontSize: '0.82rem', color: 'var(--login-text)', display: 'flex', flexDirection: 'column', gap: '0.28rem' }}>
                <div>Company: <strong>{successData.request?.company_name}</strong></div>
                <div>Login Email: <strong>{successData.request?.admin_email}</strong></div>
                <div>{purchase ? purchase.quote.name+' · '+purchase.quote.cycle : trialDays+'-day trial'} · {successData.request?.requested_seats} seats</div>
                <div>Status: <strong style={{ color: 'var(--login-accent)' }}>PENDING MANUAL APPROVAL</strong></div>
              </div>
              <Link
                href="/login"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  background: 'var(--login-accent-fill)',
                  color: 'var(--login-on-accent)',
                  padding: '0.68rem 1.4rem',
                  borderRadius: '0.65rem',
                  textDecoration: 'none',
                  fontWeight: 700,
                  fontSize: '0.88rem',
                }}
              >
                <ArrowLeft size={16} /> Return to Login Page
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} autoComplete="off" style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem', position: 'relative' }}>
              {/* Hidden bot-trap honeypot field */}
              <div
                aria-hidden="true"
                style={{ position: 'absolute', left: '-9999px', width: '1px', height: '1px', overflow: 'hidden', opacity: 0 }}
              >
                <label htmlFor="ws-website">Website</label>
                <input
                  id="ws-website"
                  name="ws_website_url"
                  type="text"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={e => setHoneypot(e.target.value)}
                />
              </div>
              {/* 3-Step Guided Wizard Progress Bar */}
              <nav aria-label="Signup steps" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '0.45rem' }}>
                {[
                  { num: 1, label: 'Mode & Plan', short: 'Plan' },
                  { num: 2, label: 'Business & OTP', short: 'Account' },
                  { num: 3, label: 'Location & Finish', short: 'Finish' },
                ].map(step => {
                  const isActive = signupStep === step.num;
                  const isDone = signupStep > step.num;
                  return (
                    <button
                      key={step.num}
                      type="button"
                      aria-current={isActive ? 'step' : undefined}
                      onClick={() => goToStep(step.num)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.35rem',
                        padding: '0.5rem 0.4rem',
                        borderRadius: '0.7rem',
                        border: `1.5px solid ${isActive ? 'var(--login-accent)' : isDone ? 'color-mix(in srgb, var(--login-success) 55%, var(--login-line))' : 'var(--login-line)'}`,
                        background: isActive ? 'var(--login-accent-soft)' : isDone ? 'color-mix(in srgb, var(--login-success) 8%, var(--login-surface))' : 'var(--login-surface)',
                        color: isActive ? 'var(--login-accent)' : isDone ? 'var(--login-success)' : 'var(--login-muted)',
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {isDone ? (
                        <CheckCircle2 size={14} style={{ flexShrink: 0 }} />
                      ) : (
                        <span
                          aria-hidden="true"
                          style={{
                            width: '18px',
                            height: '18px',
                            borderRadius: '999px',
                            display: 'inline-grid',
                            placeItems: 'center',
                            fontSize: '0.68rem',
                            background: isActive ? 'var(--login-accent-fill)' : 'var(--login-raised)',
                            color: isActive ? 'var(--login-on-accent)' : 'var(--login-muted)',
                            flexShrink: 0,
                          }}
                        >
                          {step.num}
                        </span>
                      )}
                      <span className="ws-step-label-full">{step.label}</span>
                      <span className="ws-step-label-short">{step.short}</span>
                    </button>
                  );
                })}
              </nav>

              {errorMsg && (
                <div
                  role="alert"
                  style={{
                    padding: '0.65rem 0.9rem',
                    borderRadius: '0.65rem',
                    background: 'color-mix(in srgb, var(--login-error) 10%, var(--login-surface))',
                    border: '1px solid color-mix(in srgb, var(--login-error) 35%, transparent)',
                    color: 'var(--login-error)',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.45rem',
                  }}
                >
                  <AlertCircle size={15} />
                  <span>{errorMsg}</span>
                </div>
              )}

              {(() => {
                const plansList = Array.isArray(pubCatalog?.plans) ? pubCatalog.plans : [];
                const chosenPlanSummary = plansList.find(p => p.id === (selectedPlanId || purchase?.selection?.planId));
                const activeCycleSummary = (pubCatalog?.cycles || []).find(c => c.months === billingCycleMonths) || { name: 'Yearly', months: 12, discount: 20 };
                let estTotalLabel = '₹0 due today';
                if (intentMode === 'buy' && pubCatalog) {
                  try {
                    const snap = publicOrder(pubCatalog, {
                      planId: selectedPlanId || purchase?.selection?.planId || 'growth_plus',
                      users: Math.max(1, Number(orderUsers) || 1),
                      branches: Math.max(1, Number(orderBranches) || 1),
                      months: billingCycleMonths,
                      quantities: orderQuantities || {},
                    });
                    const exGst = Math.round(Number(snap?.quote?.recurring || 0) * 100);
                    estTotalLabel = `${formatPaiseINR(exGst + Math.round(exGst * 0.18))} est. incl. GST`;
                  } catch {
                    estTotalLabel = 'Computed on checkout';
                  }
                }
                const summaryTitle = intentMode === 'buy'
                  ? `Direct Purchase · ${selectedPlanId === 'custom' ? 'Custom Modules' : (chosenPlanSummary?.name || 'Plan')} (${activeCycleSummary.name})`
                  : `${trialDays}-Day Free Trial · ${chosenPlanSummary?.name || 'Starter'}`;
                const summaryMeta = intentMode === 'buy'
                  ? `${orderUsers} ${Number(orderUsers) === 1 ? 'user' : 'users'} · ${formatBranchLabel(orderBranches)} · ${estTotalLabel}`
                  : `${trialSeats} ${Number(trialSeats) === 1 ? 'user' : 'users'} · ${formatBranchLabel(policy?.branches || 1)} · ${estTotalLabel}`;

                return (
                  <>
                    {/* STEP 1 — Mode & Plan Selection */}
                    {signupStep === 1 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                        <div
                          role="radiogroup"
                          aria-label="Registration mode"
                          style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                            gap: '0.6rem',
                          }}
                        >
                          {[
                            {
                              id: 'trial',
                              title: `Start ${trialDays}-Day Free Trial`,
                              subtitle: `${trialSeats} ${Number(trialSeats) === 1 ? 'user' : 'users'} · ${formatBranchLabel(policy?.branches || 1)} · ₹0 due today · Quick verification`,
                            },
                            {
                              id: 'buy',
                              title: 'Direct Purchase (Buy Now)',
                              subtitle: 'Choose plan, users & branches · Instant activation after payment',
                            },
                          ].map(option => {
                            const active = intentMode === option.id;
                            return (
                              <button
                                key={option.id}
                                type="button"
                                role="radio"
                                aria-checked={active}
                                onClick={() => handleSwitchIntent(option.id)}
                                style={{
                                  display: 'flex',
                                  flexDirection: 'column',
                                  alignItems: 'flex-start',
                                  gap: '0.2rem',
                                  padding: '0.72rem 0.9rem',
                                  borderRadius: '0.8rem',
                                  border: `1.5px solid ${active ? 'var(--login-accent)' : 'var(--login-line)'}`,
                                  background: active ? 'var(--login-accent-soft)' : 'var(--login-surface)',
                                  color: 'var(--login-text)',
                                  textAlign: 'left',
                                  cursor: 'pointer',
                                  boxShadow: active ? '0 0 0 1px color-mix(in srgb, var(--login-accent) 25%, transparent)' : 'none',
                                }}
                              >
                                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.86rem', fontWeight: 800 }}>
                                  <span
                                    aria-hidden="true"
                                    style={{
                                      width: '14px',
                                      height: '14px',
                                      borderRadius: '999px',
                                      border: `2px solid ${active ? 'var(--login-accent)' : 'var(--login-muted)'}`,
                                      background: active ? 'var(--login-accent)' : 'transparent',
                                      boxShadow: active ? 'inset 0 0 0 2.5px var(--login-surface)' : 'none',
                                      flexShrink: 0,
                                    }}
                                  />
                                  {option.title}
                                </span>
                                <span style={{ fontSize: '0.72rem', color: 'var(--login-muted)', lineHeight: 1.35, paddingLeft: '1.35rem' }}>
                                  {option.subtitle}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        {intentMode === 'buy' && pubCatalog ? (() => {
                          const plans = Array.isArray(pubCatalog.plans) ? pubCatalog.plans : [];
                          let liveOrder = purchase;
                          try {
                            liveOrder = {
                              ...publicOrder(pubCatalog, {
                                planId: selectedPlanId || purchase?.selection?.planId || 'growth_plus',
                                users: Math.max(1, Number(orderUsers) || 1),
                                branches: Math.max(1, Number(orderBranches) || 1),
                                months: billingCycleMonths,
                                quantities: orderQuantities || {},
                              }),
                              preview: pubCatalog.isPreview,
                            };
                          } catch { /* fallback to prior purchase */ }
                          const activePlan = plans.find(p => p.id === (selectedPlanId || liveOrder?.selection?.planId));
                          const activeCycle = (pubCatalog.cycles || []).find(c => c.months === billingCycleMonths) || { name: 'Yearly', months: 12, discount: 20 };
                          const cycleInfo = activePlan?.cycles?.find(c => c.months === activeCycle.months);
                          const grossPaise = Math.round(Number(liveOrder?.quote?.recurring || 0) * 100) + Math.round(Number(liveOrder?.quote?.discount || 0) * 100);
                          const discountPaise = Math.round(Number(liveOrder?.quote?.discount || 0) * 100);
                          const exGstPaise = Math.round(Number(liveOrder?.quote?.recurring || 0) * 100);
                          const estGstPaise = Math.round(exGstPaise * 0.18);
                          const estTotalPaise = exGstPaise + estGstPaise;
                          return (
                            <section style={{ padding: '0.9rem 1rem', border: '1px solid var(--login-accent)', borderRadius: '0.85rem', background: 'var(--login-raised)', display: 'grid', gap: '0.65rem' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                                <strong style={{ fontSize: '0.86rem', color: 'var(--login-text)' }}>Order Summary · {liveOrder?.quote?.name || 'Custom'} ({activeCycle.name})</strong>
                                <div style={{ display: 'flex', gap: '0.6rem', fontSize: '0.73rem', fontWeight: 700 }}>
                                  <button type="button" onClick={() => setModalView('builder')} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--login-accent)', cursor: 'pointer' }}>Customize / Hybrid</button>
                                  <button type="button" onClick={() => setModalView('compare')} style={{ background: 'none', border: 'none', padding: 0, color: 'var(--login-accent)', cursor: 'pointer' }}>Compare plans</button>
                                </div>
                              </div>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '0.5rem' }}>
                                <label style={{ fontSize: '0.72rem', fontWeight: 700, display: 'grid', gap: '0.2rem' }}>Plan
                                  <select
                                    style={inputStyle}
                                    value={selectedPlanId || liveOrder?.selection?.planId || ''}
                                    onChange={e => {
                                      const nextId = e.target.value;
                                      setSelectedPlanId(nextId);
                                      if (nextId === 'custom') {
                                        setPlanMode('custom');
                                        if (Object.values(orderQuantities || {}).every(v => Number(v) <= 0)) {
                                          setModalView('builder');
                                        }
                                      } else {
                                        setOrderQuantities({});
                                        setPlanMode('fixed');
                                      }
                                    }}
                                  >
                                    {plans.map(p => <option key={p.id} value={p.id}>{p.name} (₹{p.rate}/u/mo)</option>)}
                                    <option value="custom">Custom Modules</option>
                                  </select>
                                </label>
                                <label style={{ fontSize: '0.72rem', fontWeight: 700, display: 'grid', gap: '0.2rem' }}>Users
                                  <input type="number" min={1} max={10000} style={inputStyle} value={orderUsers} onChange={e => handleOrderUsersChange(e.target.value)} />
                                </label>
                                <label style={{ fontSize: '0.72rem', fontWeight: 700, display: 'grid', gap: '0.2rem' }}>Active Branches incl. HQ
                                  <input type="number" min={1} max={1000} style={inputStyle} value={orderBranches} onChange={e => setOrderBranches(Math.max(1, Math.min(1000, Math.floor(Number(e.target.value) || 1))))} />
                                </label>
                                <label style={{ fontSize: '0.72rem', fontWeight: 700, display: 'grid', gap: '0.2rem' }}>Billing Cycle
                                  <select style={inputStyle} value={billingCycleMonths} onChange={e => setBillingCycleMonths(Number(e.target.value))}>
                                    <option value={1}>Monthly (0% off)</option>
                                    <option value={3}>Quarterly (5% off)</option>
                                    <option value={6}>Half-Yearly (10% off)</option>
                                    <option value={12}>Yearly (20% off)</option>
                                  </select>
                                </label>
                              </div>
                              {cycleInfo && (
                                <div style={{ fontSize: '0.76rem', color: 'var(--login-muted)' }}>
                                  Per user: <strong style={{ color: 'var(--login-text)' }}>{formatPaiseINR(cycleInfo.effectiveMonthlyPaise)}/mo</strong>
                                  {activeCycle.discount > 0 && <> <span style={{ textDecoration: 'line-through' }}>{formatPaiseINR(activePlan.monthlyPaise || activePlan.rate * 100)}</span> ({activeCycle.discount}% off)</>}
                                  {' '}· Full {activeCycle.name}: {formatPaiseINR(cycleInfo.fullCyclePerUserPaise)}/user
                                </div>
                              )}
                              <div style={{ borderTop: '1px solid var(--login-line)', paddingTop: '0.5rem', display: 'grid', gap: '0.25rem', fontSize: '0.76rem', color: 'var(--login-text)' }}>
                                {(liveOrder?.quote?.lines || []).map(l => (
                                  <div key={l.label} style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                                    <span>{l.label} × {l.quantity}</span>
                                    <span>{formatPaiseINR(Math.round(Number(l.amount || 0) * 100))}/mo</span>
                                  </div>
                                ))}
                                {activeCycle.months > 1 && (
                                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--login-muted)' }}>
                                    <span>Gross ({activeCycle.months} months before discount)</span>
                                    <span>{formatPaiseINR(grossPaise)}</span>
                                  </div>
                                )}
                                {liveOrder?.quote?.pack?.amount > 0 && (
                                  <div style={{ fontSize: '0.71rem', color: 'var(--login-muted)' }}>
                                    Lowest-cost branch pack mix: <strong>{liveOrder.quote.pack.mix}</strong> (recurring per company, never multiplied by users)
                                  </div>
                                )}
                                {discountPaise > 0 && (
                                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--login-success)', fontWeight: 700 }}>
                                    <span>Cycle savings ({activeCycle.discount}%)</span>
                                    <span>−{formatPaiseINR(discountPaise)}</span>
                                  </div>
                                )}
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                                  <span>Ex-GST Subtotal</span>
                                  <span>{formatPaiseINR(exGstPaise)}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--login-muted)' }}>
                                  <span>Estimated GST (18% · CGST+SGST / IGST verified on server)</span>
                                  <span>{formatPaiseINR(estGstPaise)}</span>
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.92rem', fontWeight: 800, borderTop: '1px solid var(--login-line)', paddingTop: '0.35rem' }}>
                                  <span>Estimated Total Payable</span>
                                  <span>{formatPaiseINR(estTotalPaise)}</span>
                                </div>
                                <div style={{ fontSize: '0.7rem', color: 'var(--login-muted)' }}>
                                  One-time WhatsApp setup fee ({formatPaiseINR(pubCatalog.whatsappSetupFeePaise || 199900)}/account) is separate from cycle discounts when added. Final payable amount &amp; coupon discount are computed on the server before Cashfree payment.
                                </div>
                              </div>
                              {pubCatalog.isPreview && (
                                <div style={{ fontSize: '0.72rem', color: 'var(--login-text)', background: 'color-mix(in srgb, #f59e0b 14%, var(--login-surface))', border: '1px solid color-mix(in srgb, #f59e0b 40%, transparent)', padding: '0.48rem 0.68rem', borderRadius: '0.5rem' }}>
                                  Online checkout is opening shortly. Start a {trialDays}-day free trial now or click Contact Sales for immediate activation.
                                </div>
                              )}
                              <div style={{ fontSize: '0.73rem', textAlign: 'right' }}>
                                <button
                                  type="button"
                                  onClick={() => handleSwitchIntent('trial')}
                                  style={{ color: 'var(--login-accent)', fontWeight: 700, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.73rem' }}
                                >
                                  Want to try first? Switch to {trialDays}-Day Free Trial →
                                </button>
                              </div>
                            </section>
                          );
                        })() : (() => {
                          const plans = Array.isArray(pubCatalog?.plans) ? pubCatalog.plans : [];
                          const featured = FEATURED_SIGNUP_IDS.map(id => plans.find(p => p.id === id)).filter(Boolean);
                          const quickPlans = featured.length >= 3 ? featured : plans.slice(0, 5);
                          const chosenPlan = plans.find(p => p.id === selectedPlanId) || quickPlans[0] || plans[0] || null;
                          const activeCycle = (pubCatalog?.cycles || []).find(c => c.months === billingCycleMonths) || { name: 'Yearly', months: 12, discount: 20 };
                          const cycleInfo = chosenPlan?.cycles?.find(c => c.months === activeCycle.months) || null;
                          const attMode = chosenPlan?.access?.FIELD_FORCE === 'included' ? 'Live Tracking' : chosenPlan?.access?.GEO === 'included' ? 'Geo Attendance' : 'Normal Attendance';
                          const branchText = chosenPlan ? (chosenPlan.branches === null || chosenPlan.branches === undefined ? 'Unlimited branches' : formatBranchLabel(chosenPlan.branches)) : '';
                          return (
                            <div style={{ border: '1px solid var(--login-line)', borderRadius: '0.85rem', padding: '0.8rem 0.95rem', background: 'var(--login-raised)', display: 'grid', gap: '0.6rem' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem' }}>
                                <div style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--login-text)', display: 'flex', alignItems: 'center', gap: '0.38rem' }}>
                                  <Layers size={14} style={{ color: 'var(--login-accent)' }} /> Choose Your Plan
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setModalView('compare')}
                                  style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--login-accent)', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                                >
                                  Compare all {plans.length || 10} plans →
                                </button>
                              </div>

                              <div role="group" aria-label="Plan mode" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                                {[['fixed', 'Fixed Plan'], ['custom', 'Custom Modules'], ['hybrid', 'Hybrid (Plan + Add-ons)']].map(([mode, label]) => (
                                  <button
                                    key={mode}
                                    type="button"
                                    aria-pressed={planMode === mode}
                                    onClick={() => setPlanMode(mode)}
                                    style={{
                                      padding: '0.38rem 0.78rem',
                                      borderRadius: '999px',
                                      fontSize: '0.75rem',
                                      fontWeight: 700,
                                      cursor: 'pointer',
                                      border: `1px solid ${planMode === mode ? 'var(--login-accent)' : 'var(--login-line)'}`,
                                      background: planMode === mode ? 'var(--login-accent-fill)' : 'var(--login-surface)',
                                      color: planMode === mode ? 'var(--login-on-accent)' : 'var(--login-text)',
                                    }}
                                  >
                                    {label}
                                  </button>
                                ))}
                              </div>

                              {planMode === 'fixed' && (
                                <>
                                  {quickPlans.length > 0 && (
                                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(125px, 1fr))', gap: '0.4rem' }}>
                                      {quickPlans.map(p => {
                                        const active = chosenPlan?.id === p.id;
                                        return (
                                          <button
                                            key={p.id}
                                            type="button"
                                            aria-pressed={active}
                                            onClick={() => setSelectedPlanId(p.id)}
                                            style={{
                                              padding: '0.45rem 0.6rem',
                                              borderRadius: '0.6rem',
                                              textAlign: 'left',
                                              cursor: 'pointer',
                                              border: `1px solid ${active ? 'var(--login-accent)' : 'var(--login-line)'}`,
                                              background: active ? 'var(--login-accent-soft)' : 'var(--login-surface)',
                                              color: 'var(--login-text)',
                                            }}
                                          >
                                            <div style={{ fontSize: '0.76rem', fontWeight: 800 }}>{p.name}</div>
                                            <div style={{ fontSize: '0.7rem', color: 'var(--login-muted)' }}>₹{p.rate.toLocaleString('en-IN')}/u/mo</div>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.5rem', alignItems: 'center' }}>
                                    <select
                                      aria-label="Select fixed plan"
                                      style={inputStyle}
                                      value={chosenPlan?.id || ''}
                                      disabled={plans.length === 0}
                                      onChange={e => setSelectedPlanId(e.target.value)}
                                    >
                                      {plans.length === 0 ? (
                                        <option value="">Loading plans…</option>
                                      ) : plans.map(p => (
                                        <option key={p.id} value={p.id}>
                                          {p.name} · ₹{p.rate}/u/mo · {p.branches ?? 'Unlimited'} {p.branches === 1 ? 'branch' : 'branches'}
                                        </option>
                                      ))}
                                    </select>
                                    <select
                                      aria-label="Preferred billing cycle"
                                      style={inputStyle}
                                      value={billingCycleMonths}
                                      onChange={e => setBillingCycleMonths(Number(e.target.value))}
                                    >
                                      <option value={1}>Monthly (0% off)</option>
                                      <option value={3}>Quarterly (5% off)</option>
                                      <option value={6}>Half-Yearly (10% off)</option>
                                      <option value={12}>Yearly (20% off)</option>
                                    </select>
                                  </div>
                                  {chosenPlan && (
                                    <div style={{ fontSize: '0.73rem', color: 'var(--login-muted)', lineHeight: 1.35 }}>
                                      <strong style={{ color: 'var(--login-text)' }}>{branchText}</strong> · {attMode}
                                      {cycleInfo && (
                                        <span> · {formatPaiseINR(cycleInfo.effectiveMonthlyPaise)}/u/mo (Full {activeCycle.name}: {formatPaiseINR(cycleInfo.fullCyclePerUserPaise)}/u)</span>
                                      )}
                                      {!pubCatalog?.isPreview && !chosenPlan.trial && (
                                        <>
                                          {' · '}
                                          <button
                                            type="button"
                                            onClick={() => handleSwitchIntent('buy')}
                                            style={{ color: 'var(--login-accent)', fontWeight: 700, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.73rem' }}
                                          >
                                            Paid plan — switch to Buy Now →
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  )}
                                </>
                              )}

                              {planMode === 'custom' && (
                                <div style={{ fontSize: '0.76rem', color: 'var(--login-muted)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', padding: '0.5rem 0.65rem', borderRadius: '0.6rem', background: 'var(--login-surface)', border: '1px solid var(--login-line)' }}>
                                  <span>Pick exact individual modules, user seats &amp; branch packs right here without losing your form details.</span>
                                  <button
                                    type="button"
                                    onClick={() => setModalView('builder')}
                                    style={{ padding: '0.38rem 0.78rem', borderRadius: '0.55rem', border: '1px solid var(--login-accent)', background: 'var(--login-accent-fill)', color: 'var(--login-on-accent)', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer' }}
                                  >
                                    Open Custom Plan Builder
                                  </button>
                                </div>
                              )}

                              {planMode === 'hybrid' && (
                                <div style={{ fontSize: '0.76rem', color: 'var(--login-muted)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', padding: '0.5rem 0.65rem', borderRadius: '0.6rem', background: 'var(--login-surface)', border: '1px solid var(--login-line)' }}>
                                  <span>Start with <strong>{chosenPlan?.name || 'a base plan'}</strong> and add extra modules, users or branch packs without leaving signup.</span>
                                  <button
                                    type="button"
                                    onClick={() => setModalView('builder')}
                                    style={{ padding: '0.38rem 0.78rem', borderRadius: '0.55rem', border: '1px solid var(--login-accent)', background: 'var(--login-accent-fill)', color: 'var(--login-on-accent)', fontWeight: 800, fontSize: '0.74rem', cursor: 'pointer' }}
                                  >
                                    Configure Hybrid Plan
                                  </button>
                                </div>
                              )}
                              <div style={{ fontSize: '0.69rem', color: 'var(--login-muted)', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                                <span>₹0 due today for trial · Upgrade immediately or schedule downgrade for next renewal inside Subscription &amp; Billing.</span>
                                <button
                                  type="button"
                                  onClick={() => handleSwitchIntent('buy')}
                                  style={{ color: 'var(--login-accent)', fontWeight: 700, background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: '0.69rem' }}
                                >
                                  Ready to buy now? Switch to Checkout →
                                </button>
                              </div>
                            </div>
                          );
                        })()}

                        {intentMode !== 'buy' && policy?.enabled === false && (
                          <p role="alert" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--login-error)', fontWeight: 600 }}>
                            Free trials are currently paused. Please switch to Direct Purchase (Buy Now) above.
                          </p>
                        )}

                        <button
                          type="button"
                          onClick={() => goToStep(2)}
                          style={{
                            width: '100%',
                            height: '44px',
                            borderRadius: '0.7rem',
                            border: 'none',
                            background: 'var(--login-accent-fill)',
                            color: 'var(--login-on-accent)',
                            fontSize: '0.92rem',
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          Continue to Business &amp; OTP →
                        </button>
                      </div>
                    )}

                    {/* STEP 2 — Business Details & Email OTP */}
                    {signupStep === 2 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', padding: '0.6rem 0.85rem', borderRadius: '0.75rem', background: 'var(--login-raised)', border: '1px solid var(--login-line)', fontSize: '0.78rem' }}>
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ color: 'var(--login-text)' }}>{summaryTitle}</strong>
                            <div style={{ fontSize: '0.72rem', color: 'var(--login-muted)' }}>{summaryMeta}</div>
                          </div>
                          <button type="button" onClick={() => goToStep(1)} style={{ background: 'none', border: '1px solid var(--login-line)', borderRadius: '0.5rem', padding: '0.3rem 0.65rem', color: 'var(--login-accent)', fontWeight: 700, fontSize: '0.73rem', cursor: 'pointer' }}>
                            Change Plan
                          </button>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.45rem' }}>
                          <span style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--login-text)' }}>Business Region</span>
                          <div role="group" aria-label="Business region" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                            {[['NATIONAL', 'National (India)'], ['INTERNATIONAL', 'International']].map(([mode, label]) => (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={regionType === mode}
                                onClick={() => handleRegionChange(mode)}
                                style={{
                                  padding: '0.3rem 0.72rem',
                                  borderRadius: '999px',
                                  fontSize: '0.73rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  border: `1px solid ${regionType === mode ? 'var(--login-accent)' : 'var(--login-line)'}`,
                                  background: regionType === mode ? 'var(--login-accent-fill)' : 'var(--login-surface)',
                                  color: regionType === mode ? 'var(--login-on-accent)' : 'var(--login-text)',
                                }}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '0.78rem 1rem' }}>
                          <div>
                            <label htmlFor="ws-company" style={labelStyle}><Building2 size={13} /> Company / Business Name *</label>
                            <input
                              id="ws-company"
                              name="ws_company_name"
                              type="text"
                              autoComplete="organization"
                              required
                              value={companyName}
                              onChange={e => setCompanyName(e.target.value)}
                              placeholder="e.g. Sharma Enterprises Pvt Ltd"
                              style={inputStyle}
                            />
                          </div>
                          <div>
                            <label htmlFor="ws-admin-name" style={labelStyle}><User size={13} /> Administrator Full Name *</label>
                            <input
                              id="ws-admin-name"
                              name="ws_admin_name"
                              type="text"
                              autoComplete="off"
                              required
                              value={adminName}
                              onChange={e => setAdminName(e.target.value)}
                              placeholder="e.g. Rahul Sharma"
                              style={inputStyle}
                            />
                          </div>
                          <div>
                            <label htmlFor="ws-admin-email" style={labelStyle}><Mail size={13} /> Official Email (Login ID) *</label>
                            <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                              <input
                                id="ws-admin-email"
                                name="ws_signup_email"
                                type="email"
                                autoComplete="off"
                                required
                                disabled={isEmailVerified}
                                value={adminEmail}
                                onChange={e => {
                                  setAdminEmail(e.target.value);
                                  if (otpToken || emailVerifiedToken || otpError || otpMsg) {
                                    handleResetEmailVerification();
                                  }
                                }}
                                placeholder="e.g. owner@yourcompany.com"
                                style={{
                                  ...inputStyle,
                                  flex: 1,
                                  minWidth: 0,
                                  borderColor: isEmailVerified ? 'var(--login-success)' : 'var(--login-field-line)',
                                  background: isEmailVerified ? 'var(--login-raised)' : 'var(--login-surface)',
                                }}
                              />
                              {isEmailVerified ? (
                                <button
                                  type="button"
                                  onClick={handleResetEmailVerification}
                                  style={{
                                    height: '40px',
                                    padding: '0 0.7rem',
                                    borderRadius: '0.625rem',
                                    border: '1px solid var(--login-line)',
                                    background: 'var(--login-surface)',
                                    color: 'var(--login-muted)',
                                    fontSize: '0.75rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  Change
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={otpSending || otpCooldown > 0 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail.trim()) || !humanChallenge?.gateToken || !humanAnswer.trim()}
                                  onClick={handleSendEmailOtp}
                                  style={{
                                    height: '40px',
                                    padding: '0 0.78rem',
                                    borderRadius: '0.625rem',
                                    border: '1px solid var(--login-accent)',
                                    background: 'var(--login-accent-soft)',
                                    color: 'var(--login-accent)',
                                    fontSize: '0.76rem',
                                    fontWeight: 800,
                                    cursor: otpSending || otpCooldown > 0 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail.trim()) || !humanChallenge?.gateToken || !humanAnswer.trim() ? 'not-allowed' : 'pointer',
                                    opacity: otpSending || otpCooldown > 0 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail.trim()) || !humanChallenge?.gateToken || !humanAnswer.trim() ? 0.6 : 1,
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {otpSending ? 'Sending...' : otpCooldown > 0 ? `Wait ${formatCooldownTimer(otpCooldown)}` : otpToken ? 'Resend OTP' : 'Send OTP'}
                                </button>
                              )}
                            </div>

                            {!isEmailVerified && otpCooldown === 0 && (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', marginTop: '0.38rem', flexWrap: 'wrap' }}>
                                <span style={{ fontSize: '0.73rem', fontWeight: 700, color: 'var(--login-muted)' }}>
                                  Human Check: <strong style={{ color: 'var(--login-text)' }}>{humanChallenge?.question ? `${humanChallenge.question} =` : 'Loading...'}</strong>
                                </span>
                                <input
                                  id="ws-human-answer"
                                  name="ws_human_answer"
                                  type="text"
                                  inputMode="numeric"
                                  autoComplete="off"
                                  maxLength={4}
                                  value={humanAnswer}
                                  onChange={e => setHumanAnswer(e.target.value.replace(/\D/g, '').slice(0, 4))}
                                  placeholder="Ans"
                                  style={{ ...inputStyle, width: '68px', height: '30px', padding: '0 0.5rem', textAlign: 'center', fontWeight: 700 }}
                                />
                                <button
                                  type="button"
                                  onClick={refreshHumanChallenge}
                                  style={{
                                    height: '30px',
                                    padding: '0 0.55rem',
                                    borderRadius: '0.5rem',
                                    border: '1px solid var(--login-line)',
                                    background: 'var(--login-surface)',
                                    color: 'var(--login-muted)',
                                    fontSize: '0.7rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  New
                                </button>
                              </div>
                            )}

                            {!isEmailVerified && otpToken && (
                              <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', marginTop: '0.4rem' }}>
                                <input
                                  id="ws-email-otp"
                                  name="ws_email_otp"
                                  type="text"
                                  inputMode="numeric"
                                  autoComplete="one-time-code"
                                  maxLength={6}
                                  value={otpInput}
                                  onChange={e => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                  placeholder="Enter 6-digit Email OTP"
                                  style={{ ...inputStyle, height: '36px', letterSpacing: '0.18em', fontWeight: 700, flex: 1, minWidth: 0 }}
                                />
                                <button
                                  type="button"
                                  disabled={otpVerifying || otpInput.length !== 6}
                                  onClick={handleVerifyEmailOtp}
                                  style={{
                                    height: '36px',
                                    padding: '0 0.9rem',
                                    borderRadius: '0.6rem',
                                    border: 'none',
                                    background: 'var(--login-accent-fill)',
                                    color: 'var(--login-on-accent)',
                                    fontSize: '0.78rem',
                                    fontWeight: 800,
                                    cursor: otpVerifying || otpInput.length !== 6 ? 'not-allowed' : 'pointer',
                                    opacity: otpVerifying || otpInput.length !== 6 ? 0.6 : 1,
                                    whiteSpace: 'nowrap',
                                  }}
                                >
                                  {otpVerifying ? 'Checking...' : 'Verify OTP'}
                                </button>
                              </div>
                            )}

                            {isEmailVerified && (
                              <div role="status" style={{ marginTop: '0.24rem', fontSize: '0.72rem', fontWeight: 700, color: 'var(--login-success)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                <CheckCircle2 size={12} /> <span>Email verified</span>
                              </div>
                            )}
                            {!isEmailVerified && otpError && (
                              <div role="alert" style={{ marginTop: '0.24rem', fontSize: '0.72rem', fontWeight: 700, color: 'var(--login-error)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                <AlertCircle size={12} /> <span>{otpError}</span>
                              </div>
                            )}
                            {!isEmailVerified && !otpError && otpMsg && (
                              <div role="status" style={{ marginTop: '0.24rem', fontSize: '0.72rem', fontWeight: 600, color: 'var(--login-accent)' }}>
                                {otpMsg}
                              </div>
                            )}
                          </div>
                          <div>
                            <label htmlFor="ws-admin-mobile" style={labelStyle}>
                              <Phone size={13} /> {regionType === 'NATIONAL' ? 'Mobile Number (10-digit) *' : 'Mobile / Phone (with country code) *'}
                            </label>
                            <input
                              id="ws-admin-mobile"
                              name="ws_signup_mobile"
                              type="tel"
                              autoComplete="off"
                              required
                              maxLength={regionType === 'NATIONAL' ? 10 : 18}
                              value={adminMobile}
                              onChange={e => setAdminMobile(
                                regionType === 'NATIONAL'
                                  ? e.target.value.replace(/\D/g, '').slice(0, 10)
                                  : e.target.value.replace(/[^\d+\s-]/g, '').slice(0, 18)
                              )}
                              placeholder={regionType === 'NATIONAL' ? 'e.g. 9876543210' : 'e.g. +971 501234567'}
                              style={inputStyle}
                            />
                          </div>
                          <div>
                            <label htmlFor="ws-password" style={labelStyle}><Lock size={13} /> Create Password (min 8 chars) *</label>
                            <div style={{ position: 'relative' }}>
                              <input
                                id="ws-password"
                                name="ws_new_password"
                                type={showPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                required
                                minLength={8}
                                value={password}
                                onChange={e => setPassword(e.target.value)}
                                placeholder="At least 8 characters"
                                style={{
                                  ...inputStyle,
                                  paddingRight: '2.4rem',
                                  borderColor: password.length > 0
                                    ? (hasPasswordLen ? 'var(--login-success)' : 'var(--login-error)')
                                    : 'var(--login-field-line)',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => setShowPassword(p => !p)}
                                aria-label={showPassword ? 'Hide password' : 'Show password'}
                                style={{ position: 'absolute', right: '0.6rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--login-muted)' }}
                              >
                                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                            {password.length > 0 && (
                              <div style={{ marginTop: '0.24rem', fontSize: '0.72rem', fontWeight: 700, color: hasPasswordLen ? 'var(--login-success)' : 'var(--login-error)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                {hasPasswordLen ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                                <span>{hasPasswordLen ? 'Minimum 8 characters met' : `Need ${8 - password.length} more character${8 - password.length === 1 ? '' : 's'} (min 8)`}</span>
                              </div>
                            )}
                          </div>
                          <div>
                            <label htmlFor="ws-confirm-password" style={labelStyle}><Lock size={13} /> Confirm Password *</label>
                            <div style={{ position: 'relative' }}>
                              <input
                                id="ws-confirm-password"
                                name="ws_confirm_password"
                                type={showConfirmPassword ? 'text' : 'password'}
                                autoComplete="new-password"
                                required
                                minLength={8}
                                value={confirmPassword}
                                onChange={e => setConfirmPassword(e.target.value)}
                                placeholder="Re-enter password"
                                style={{
                                  ...inputStyle,
                                  paddingRight: '2.4rem',
                                  borderColor: passwordsMatch
                                    ? 'var(--login-success)'
                                    : passwordsMismatch
                                      ? 'var(--login-error)'
                                      : 'var(--login-field-line)',
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => setShowConfirmPassword(p => !p)}
                                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                                style={{ position: 'absolute', right: '0.6rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--login-muted)' }}
                              >
                                {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                            </div>
                            {hasConfirmInput && (
                              <div role="status" style={{ marginTop: '0.24rem', fontSize: '0.72rem', fontWeight: 700, color: passwordsMatch ? 'var(--login-success)' : 'var(--login-error)', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                                {passwordsMatch ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}
                                <span>{passwordsMatch ? 'Passwords matched' : 'Passwords do not match'}</span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => goToStep(1)}
                            style={{
                              height: '44px',
                              padding: '0 1.15rem',
                              borderRadius: '0.7rem',
                              border: '1px solid var(--login-line)',
                              background: 'var(--login-surface)',
                              color: 'var(--login-text)',
                              fontSize: '0.88rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            ← Back
                          </button>
                          <button
                            type="button"
                            onClick={() => goToStep(3)}
                            style={{
                              flex: 1,
                              minWidth: '200px',
                              height: '44px',
                              borderRadius: '0.7rem',
                              border: 'none',
                              background: 'var(--login-accent-fill)',
                              color: 'var(--login-on-accent)',
                              fontSize: '0.92rem',
                              fontWeight: 800,
                              cursor: 'pointer',
                            }}
                          >
                            Continue to Location &amp; Finish →
                          </button>
                        </div>
                      </div>
                    )}

                    {/* STEP 3 — Billing Location, Tax ID & Confirm */}
                    {signupStep === 3 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '0.5rem', padding: '0.65rem 0.85rem', borderRadius: '0.75rem', background: 'var(--login-raised)', border: '1px solid var(--login-line)', fontSize: '0.76rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ color: 'var(--login-text)' }}>{summaryTitle}</strong>
                              <div style={{ fontSize: '0.71rem', color: 'var(--login-muted)' }}>{summaryMeta}</div>
                            </div>
                            <button type="button" onClick={() => goToStep(1)} style={{ background: 'none', border: 'none', color: 'var(--login-accent)', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>Edit Plan</button>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                            <div style={{ minWidth: 0 }}>
                              <strong style={{ color: 'var(--login-text)' }}>{companyName || 'Company'}</strong>
                              <div style={{ fontSize: '0.71rem', color: 'var(--login-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{adminEmail || 'Email'} · {isEmailVerified ? 'OTP Verified' : 'Pending OTP'}</div>
                            </div>
                            <button type="button" onClick={() => goToStep(2)} style={{ background: 'none', border: 'none', color: 'var(--login-accent)', fontWeight: 700, fontSize: '0.72rem', cursor: 'pointer', whiteSpace: 'nowrap' }}>Edit Account</button>
                          </div>
                        </div>

                        <div style={{ border: '1px solid var(--login-line)', borderRadius: '0.85rem', padding: '0.85rem 0.95rem', background: 'var(--login-raised)', display: 'grid', gap: '0.65rem' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                            <div style={{ fontSize: '0.78rem', fontWeight: 800, color: 'var(--login-text)' }}>
                              Billing Location, Tax ID &amp; Consent
                            </div>
                            <div role="group" aria-label="Business region" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                              {[['NATIONAL', 'National (India)'], ['INTERNATIONAL', 'International']].map(([mode, label]) => (
                                <button
                                  key={mode}
                                  type="button"
                                  aria-pressed={regionType === mode}
                                  onClick={() => handleRegionChange(mode)}
                                  style={{
                                    padding: '0.3rem 0.72rem',
                                    borderRadius: '999px',
                                    fontSize: '0.73rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                    border: `1px solid ${regionType === mode ? 'var(--login-accent)' : 'var(--login-line)'}`,
                                    background: regionType === mode ? 'var(--login-accent-fill)' : 'var(--login-surface)',
                                    color: regionType === mode ? 'var(--login-on-accent)' : 'var(--login-text)',
                                  }}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>

                          {regionType === 'NATIONAL' ? (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.5rem' }}>
                              <select
                                aria-label="State"
                                style={inputStyle}
                                value={selectedStateId}
                                disabled={loadingStates}
                                onChange={e => void handleStateSelect(e.target.value)}
                              >
                                <option value="">{loadingStates ? 'Loading states...' : 'Select State (optional)'}</option>
                                {locationStates.map(st => (
                                  <option key={st.id} value={st.id}>{st.name}</option>
                                ))}
                              </select>
                              <select
                                aria-label="District"
                                style={inputStyle}
                                value={signupDistrict}
                                disabled={!selectedStateId || loadingDistricts}
                                onChange={e => setSignupDistrict(e.target.value)}
                              >
                                <option value="">
                                  {!selectedStateId
                                    ? 'Select State first'
                                    : loadingDistricts
                                      ? 'Loading districts...'
                                      : locationDistricts.length > 0
                                        ? 'Select District (optional)'
                                        : 'No districts found'}
                                </option>
                                {locationDistricts.map(d => (
                                  <option key={d.id} value={d.name}>{d.name}</option>
                                ))}
                              </select>
                              <input
                                style={inputStyle}
                                placeholder="Pincode"
                                maxLength={6}
                                value={signupPincode}
                                onChange={e => setSignupPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              />
                              <input
                                id="ws-gstin"
                                name="ws_gstin"
                                type="text"
                                autoComplete="off"
                                maxLength={15}
                                value={gstin}
                                onChange={e => setGstin(e.target.value.toUpperCase())}
                                placeholder="GSTIN (Optional)"
                                style={inputStyle}
                              />
                            </div>
                          ) : (() => {
                            const intlCountries = locationCountries.filter(
                              c => String(c.code || '').toUpperCase() !== 'IND' && String(c.name || '').toLowerCase() !== 'india'
                            );
                            return (
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.5rem' }}>
                                {intlCountries.length > 0 ? (
                                  <>
                                    <select
                                      aria-label="Country"
                                      style={inputStyle}
                                      value={countryId}
                                      onChange={e => handleCountrySelect(e.target.value)}
                                    >
                                      <option value="">Select Country *</option>
                                      {intlCountries.map(c => (
                                        <option key={c.id} value={c.id}>{c.name}</option>
                                      ))}
                                      <option value="__OTHER__">Other Country...</option>
                                    </select>
                                    {countryId === '__OTHER__' && (
                                      <input
                                        style={inputStyle}
                                        aria-label="Other Country Name"
                                        placeholder="Enter Country Name *"
                                        maxLength={80}
                                        value={countryName}
                                        onChange={e => setCountryName(e.target.value)}
                                      />
                                    )}
                                  </>
                                ) : (
                                  <input
                                    style={inputStyle}
                                    aria-label="Country"
                                    placeholder="Country (e.g. UAE, USA, UK) *"
                                    maxLength={80}
                                    value={countryName}
                                    onChange={e => setCountryName(e.target.value)}
                                  />
                                )}
                                {locationStates.length > 0 ? (
                                  <select
                                    aria-label="State or Province"
                                    style={inputStyle}
                                    value={selectedStateId}
                                    disabled={loadingStates}
                                    onChange={e => void handleStateSelect(e.target.value)}
                                  >
                                    <option value="">{loadingStates ? 'Loading regions...' : 'Select State / Province'}</option>
                                    {locationStates.map(st => (
                                      <option key={st.id} value={st.id}>{st.name}</option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    style={inputStyle}
                                    placeholder="State / Province / Region"
                                    maxLength={80}
                                    value={signupState}
                                    onChange={e => setSignupState(e.target.value)}
                                  />
                                )}
                                {locationDistricts.length > 0 ? (
                                  <select
                                    aria-label="City or District"
                                    style={inputStyle}
                                    value={signupDistrict}
                                    disabled={!selectedStateId || loadingDistricts}
                                    onChange={e => setSignupDistrict(e.target.value)}
                                  >
                                    <option value="">{loadingDistricts ? 'Loading cities...' : 'Select City / District'}</option>
                                    {locationDistricts.map(d => (
                                      <option key={d.id} value={d.name}>{d.name}</option>
                                    ))}
                                  </select>
                                ) : (
                                  <input
                                    style={inputStyle}
                                    placeholder="City / District"
                                    maxLength={80}
                                    value={signupDistrict}
                                    onChange={e => setSignupDistrict(e.target.value)}
                                  />
                                )}
                                <input
                                  style={inputStyle}
                                  placeholder="Postal / ZIP Code"
                                  maxLength={12}
                                  value={signupPincode}
                                  onChange={e => setSignupPincode(e.target.value.replace(/[^A-Za-z0-9\s-]/g, '').slice(0, 12).toUpperCase())}
                                />
                                <input
                                  id="ws-gstin"
                                  name="ws_gstin"
                                  type="text"
                                  autoComplete="off"
                                  maxLength={24}
                                  value={gstin}
                                  onChange={e => setGstin(e.target.value.toUpperCase())}
                                  placeholder="Tax ID / VAT / Business ID (Optional)"
                                  style={inputStyle}
                                />
                              </div>
                            );
                          })()}

                          <input style={inputStyle} placeholder="Registered Address (optional)" maxLength={240} value={billingAddress} onChange={e => setBillingAddress(e.target.value)} />
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.5rem' }}>
                            <input style={inputStyle} placeholder="Coupon Code (optional)" maxLength={40} value={couponCode} onChange={e => setCouponCode(e.target.value.toUpperCase())} />
                            <input style={inputStyle} placeholder="Referral code (optional)" maxLength={40} value={referralCode} onChange={e => setReferralCode(e.target.value.toUpperCase())} />
                          </div>
                          <label style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.35rem', fontSize: '0.75rem', color: 'var(--login-text)', cursor: 'pointer' }}>
                            <input type="checkbox" checked={termsAccepted} onChange={e => setTermsAccepted(e.target.checked)} />
                            <span>
                              I accept the{' '}
                              <a href="https://supujacreations.com/terms-and-conditions" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--login-accent)', fontWeight: 700, textDecoration: 'underline' }}>Terms of Service</a>,{' '}
                              <a href="https://supujacreations.com/privacy-policy" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--login-accent)', fontWeight: 700, textDecoration: 'underline' }}>Privacy Policy</a>
                              {' '}and{' '}
                              <a href="https://supujacreations.com/cancellation-policy" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--login-accent)', fontWeight: 700, textDecoration: 'underline' }}>Cancellation Policy</a>
                              {' '}(required)
                            </span>
                          </label>
                          <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.73rem', color: 'var(--login-muted)', cursor: 'pointer' }}>
                            <input type="checkbox" checked={analyticsConsent} onChange={e => setAnalyticsConsent(e.target.checked)} />
                            Allow anonymized product analytics to help improve onboarding (optional)
                          </label>
                        </div>

                        {(() => {
                          const blockedReasons = [];
                          if (intentMode === 'buy' && pubCatalog?.isPreview) blockedReasons.push('online checkout opening shortly');
                          if (intentMode !== 'buy' && policy?.enabled === false) blockedReasons.push('trials paused');
                          if (regionType === 'INTERNATIONAL' && countryName.trim().length < 2) blockedReasons.push('enter country');
                          if (!isEmailVerified) blockedReasons.push('verify Email OTP');
                          if (!hasPasswordLen) blockedReasons.push('enter password (min 8 chars)');
                          else if (!passwordsMatch) blockedReasons.push('confirm matching password');
                          if (!termsAccepted) blockedReasons.push('accept Terms & Privacy');
                          const isDisabled = submitting || verifyingOrder || blockedReasons.length > 0;
                          return (
                            <>
                              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  onClick={() => goToStep(2)}
                                  style={{
                                    height: '44px',
                                    padding: '0 1.15rem',
                                    borderRadius: '0.7rem',
                                    border: '1px solid var(--login-line)',
                                    background: 'var(--login-surface)',
                                    color: 'var(--login-text)',
                                    fontSize: '0.88rem',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  ← Back
                                </button>
                                <button
                                  type="submit"
                                  disabled={isDisabled}
                                  style={{
                                    flex: 1,
                                    minWidth: '220px',
                                    height: '44px',
                                    borderRadius: '0.7rem',
                                    border: isDisabled ? '1px solid var(--login-line)' : 'none',
                                    background: isDisabled ? 'var(--login-raised)' : 'var(--login-accent-fill)',
                                    color: isDisabled ? 'var(--login-muted)' : 'var(--login-on-accent)',
                                    fontSize: '0.92rem',
                                    fontWeight: 800,
                                    cursor: isDisabled ? 'not-allowed' : 'pointer',
                                  }}
                                >
                                  {submitting
                                    ? (intentMode === 'buy' ? 'Opening Cashfree Checkout...' : 'Submitting Registration Request...')
                                    : intentMode === 'buy' ? 'Pay & Activate Workspace' : `Request ${trialDays}-Day Free Trial`}
                                </button>
                              </div>
                              {!submitting && blockedReasons.length > 0 && (
                                <p style={{ margin: '-0.35rem 0 0', textAlign: 'center', fontSize: '0.71rem', color: 'var(--login-muted)' }}>
                                  To continue: {blockedReasons.join(' · ')}
                                </p>
                              )}
                            </>
                          );
                        })()}

                        <p style={{ margin: 0, textAlign: 'center', fontSize: '0.72rem', color: 'var(--login-muted)' }}>
                          <ShieldCheck size={12} style={{ verticalAlign: 'middle', marginRight: '4px', color: 'var(--login-accent)' }} />
                          {intentMode === 'buy'
                            ? 'Workspace, GST Tax Invoice & Payment Receipt activate automatically once Cashfree confirms payment.'
                            : 'Trial activates after quick verification by our team.'}
                        </p>
                      </div>
                    )}
                  </>
                );
              })()}
            </form>
          )}
        </div>
      </section>

      {modalView && (modalView === 'contact' || pubCatalog) && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            modalView === 'contact'
              ? 'Contact Sales & Enterprise Quote'
              : modalView === 'builder'
                ? 'Build Custom or Hybrid Plan'
                : modalView === 'pricing'
                  ? 'SPC Workspace Pricing'
                  : 'Compare All Plans'
          }
          onClick={e => { if (e.target === e.currentTarget) setModalView(null); }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1000,
            background: 'rgba(15, 23, 42, 0.58)',
            backdropFilter: 'blur(3px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '1rem',
          }}
        >
          <div
            style={{
              '--saas-surface': 'var(--login-surface)',
              '--saas-raised': 'var(--login-raised)',
              '--saas-text': 'var(--login-text)',
              '--saas-muted': 'var(--login-muted)',
              '--saas-line': 'var(--login-line)',
              '--saas-field-line': 'var(--login-field-line)',
              '--saas-accent': 'var(--login-accent)',
              '--saas-accent-fill': 'var(--login-accent-fill)',
              '--saas-on-accent': 'var(--login-on-accent)',
              '--saas-accent-soft': 'var(--login-accent-soft)',
              width: modalView === 'contact' ? 'min(100%, 620px)' : 'min(100%, 1180px)',
              maxHeight: '90vh',
              overflowY: 'auto',
              background: 'var(--login-surface)',
              color: 'var(--login-text)',
              borderRadius: '1rem',
              border: '1px solid var(--login-line)',
              borderTop: '3px solid var(--login-accent)',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.35)',
              padding: '0 1.15rem 1.25rem',
            }}
          >
            <div
              style={{
                position: 'sticky',
                top: 0,
                zIndex: 10,
                background: 'var(--login-surface)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '0.6rem',
                marginBottom: '0.85rem',
                borderBottom: '1px solid var(--login-line)',
                padding: '0.8rem 0 0.65rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                <div
                  style={{
                    display: 'inline-grid',
                    placeItems: 'center',
                    padding: '0.2rem 0.45rem',
                    border: '1px solid #e4dcd0',
                    borderRadius: '0.5rem',
                    background: '#ffffff',
                    flexShrink: 0,
                  }}
                >
                  <img
                    src="/supuja-logo.png"
                    alt="SuPuja Creations"
                    style={{ display: 'block', width: '3.1rem', height: '1.65rem', objectFit: 'contain' }}
                  />
                </div>
                <strong style={{ fontSize: '0.98rem', color: 'var(--login-text)' }}>
                  {modalView === 'contact'
                    ? 'Contact Sales & Enterprise Quote'
                    : modalView === 'builder'
                      ? (planMode === 'hybrid' ? 'Configure Hybrid Plan (Base + Add-ons)' : 'Build Custom Plan')
                      : modalView === 'pricing'
                        ? 'SPC Workspace Pricing'
                        : 'Compare All Plans & Select'}
                </strong>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginLeft: 'auto' }}>
                <div role="tablist" aria-label="Switch modal view" style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                  {[
                    ['pricing', 'Pricing'],
                    ['compare', 'Compare'],
                    ['builder', 'Build Plan'],
                    ['contact', 'Contact Sales'],
                  ].map(([id, label]) => {
                    const active = modalView === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setModalView(id)}
                        style={{
                          padding: '0.28rem 0.62rem',
                          borderRadius: '999px',
                          border: `1px solid ${active ? 'var(--login-accent)' : 'var(--login-line)'}`,
                          background: active ? 'var(--login-accent-fill)' : 'var(--login-raised)',
                          color: active ? 'var(--login-on-accent)' : 'var(--login-text)',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => setModalView(null)}
                  style={{
                    padding: '0.3rem 0.72rem',
                    borderRadius: '0.5rem',
                    border: '1px solid var(--login-line)',
                    background: 'var(--login-raised)',
                    color: 'var(--login-text)',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Close ✕
                </button>
              </div>
            </div>
            {modalView === 'contact' ? (
              <ContactSalesClient
                catalog={pubCatalog || { plans: [] }}
                embedded
                initialValues={{
                  companyName,
                  contactName: adminName,
                  contactEmail: adminEmail,
                  contactPhone: adminMobile,
                  planId: selectedPlanId || '',
                  userCount: intentMode === 'buy' ? orderUsers : trialSeats,
                  branchCount: intentMode === 'buy' ? orderBranches : (policy?.branches || 1),
                }}
                onClose={() => setModalView(null)}
              />
            ) : modalView === 'builder' ? (
              <PlanWizardClient
                catalog={pubCatalog}
                embedded
                initialMode={planMode}
                initialPlanId={planMode === 'hybrid' ? (selectedPlanId || 'growth_plus') : ''}
                initialMonths={billingCycleMonths}
                initialUsers={orderUsers}
                initialBranches={orderBranches}
                initialQuantities={orderQuantities}
                onSelectOrder={applyBuilderOrder}
              />
            ) : (
              <SaasPlanMatrix
                key={modalView}
                catalog={pubCatalog}
                defaultView={modalView === 'pricing' ? 'featured' : 'matrix'}
                months={billingCycleMonths}
                onMonthsChange={setBillingCycleMonths}
                onSelectPlan={planId => {
                  setSelectedPlanId(planId);
                  setPlanMode('fixed');
                  if (intentMode === 'buy') setOrderQuantities({});
                  setModalView(null);
                }}
                onBuildCustom={() => { setPlanMode('custom'); setModalView('builder'); }}
                onConfigureHybrid={planId => { setSelectedPlanId(planId); setPlanMode('hybrid'); setModalView('builder'); }}
              />
            )}
          </div>
        </div>
      )}
    </main>
  );
}
