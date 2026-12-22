'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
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

export default function WorkspaceSignupPage() {
  const [companyName, setCompanyName] = useState('');
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminMobile, setAdminMobile] = useState('');
  const [gstin, setGstin] = useState('');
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
  const [modules, setModules] = useState([]);
  const [selectedModules, setSelectedModules] = useState([
    'LEADS_ONLY',
    'TASK_DELEGATION',
    'SMART_CHECKLIST',
    'ATTENDANCE',
  ]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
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
        setModules(list);
        if (res?.defaults?.trialDays) setTrialDays(res.defaults.trialDays);
        if (res?.defaults?.seats) setTrialSeats(res.defaults.seats);
        if (Array.isArray(res?.defaults?.starterModules) && res.defaults.starterModules.length > 0) {
          const valid = res.defaults.starterModules.filter(code => list.some(m => m.process_code === code));
          if (valid.length > 0) setSelectedModules(valid);
        }
      })
      .catch(() => {
        /* keep starter defaults */
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });
    return () => { active = false; };
  }, []);

  const toggleModule = (code) => {
    setSelectedModules(prev => {
      if (prev.includes(code)) {
        return prev.filter(c => c !== code);
      }
      // Prevent conflicting Combo + Standalone Leads/Calling selection
      if (code === 'LEADS_WITH_CALLING') {
        return [...prev.filter(c => c !== 'LEADS_ONLY' && c !== 'CALLING_STANDALONE'), code];
      }
      if (code === 'LEADS_ONLY' || code === 'CALLING_STANDALONE') {
        return [...prev.filter(c => c !== 'LEADS_WITH_CALLING'), code];
      }
      return [...prev, code];
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!isEmailVerified) {
      setErrorMsg('Please verify your official email address using OTP first.');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and Confirm Password do not match.');
      return;
    }
    if (selectedModules.length === 0) {
      setErrorMsg('Please select at least one CRM module.');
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
        emailVerifiedToken,
        requestedModules: selectedModules,
        requestedSeats: trialSeats,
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
        {/* Brand Header (Matches /login SPC Pearl & Midnight Themes) */}
        <header
          style={{
            padding: '1.15rem 1.5rem',
            borderBottom: '1px solid var(--login-line)',
            background: 'var(--login-raised)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', minWidth: 0 }}>
              <div
                style={{
                  display: 'inline-grid',
                  placeItems: 'center',
                  padding: '0.32rem 0.6rem',
                  border: '1px solid #e4dcd0',
                  borderRadius: '0.65rem',
                  background: '#ffffff',
                  flexShrink: 0,
                }}
              >
                <img
                  src="/supuja-logo.png"
                  alt="SuPuja Creations"
                  style={{ display: 'block', width: '4.5rem', height: '2.35rem', objectFit: 'contain' }}
                />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--login-accent)', letterSpacing: '0.02em', textTransform: 'uppercase' }}>
                  SPC Workspace • Company Registration
                </div>
                <h1 style={{ margin: '0.1rem 0 0 0', fontSize: 'clamp(1.1rem, 2.2vw, 1.38rem)', fontWeight: 800, color: 'var(--login-text)', lineHeight: 1.2 }}>
                  Create Workspace ({trialDays}-Day Free Trial)
                </h1>
              </div>
            </div>

            <Link
              href="/login"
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
              <ArrowLeft size={14} /> Back to Login
            </Link>
          </div>

          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', marginTop: '0.75rem', fontSize: '0.74rem' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--login-accent-soft)', color: 'var(--login-accent)', border: '1px solid var(--login-line)', padding: '0.22rem 0.65rem', borderRadius: '999px', fontWeight: 700 }}>
              <Clock size={12} /> {trialDays}-Day Free Trial
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--login-accent-soft)', color: 'var(--login-accent)', border: '1px solid var(--login-line)', padding: '0.22rem 0.65rem', borderRadius: '999px', fontWeight: 700 }}>
              <Users size={12} /> Fixed {trialSeats} Seats (1 Admin + {Math.max(0, trialSeats - 1)} Staff)
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', background: 'var(--login-surface)', color: 'var(--login-muted)', border: '1px solid var(--login-line)', padding: '0.22rem 0.65rem', borderRadius: '999px', fontWeight: 600 }}>
              <ShieldCheck size={12} /> Manual Admin Approval Required
            </span>
          </div>
        </header>

        {/* Form Body */}
        <div style={{ padding: '1.25rem 1.5rem 1.1rem' }}>
          {successData ? (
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
                <div>Trial Pack: <strong>{successData.request?.trial_days || trialDays} Days • {successData.request?.requested_seats || trialSeats} Seats</strong></div>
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

              {/* Symmetrical 2-Column (4x2) Input Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '0.78rem 1rem' }}>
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
                  <label htmlFor="ws-admin-mobile" style={labelStyle}><Phone size={13} /> Mobile Number (10-digit) *</label>
                  <input
                    id="ws-admin-mobile"
                    name="ws_signup_mobile"
                    type="tel"
                    autoComplete="off"
                    required
                    maxLength={10}
                    value={adminMobile}
                    onChange={e => setAdminMobile(e.target.value.replace(/\D/g, '').slice(0, 10))}
                    placeholder="e.g. 9876543210"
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
                <div>
                  <label style={labelStyle}><Users size={13} /> Free Trial Seats Included</label>
                  <div
                    style={{
                      ...inputStyle,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: 'var(--login-raised)',
                      border: '1px solid var(--login-line)',
                      fontWeight: 700,
                      fontSize: '0.84rem',
                    }}
                  >
                    <span>{trialSeats} Seats (1 Admin + {Math.max(0, trialSeats - 1)} Staff)</span>
                    <span style={{ fontSize: '0.7rem', color: 'var(--login-muted)', fontWeight: 600 }}>Extra after approval</span>
                  </div>
                </div>
                <div>
                  <label htmlFor="ws-gstin" style={labelStyle}>GSTIN (Optional)</label>
                  <input
                    id="ws-gstin"
                    name="ws_gstin"
                    type="text"
                    autoComplete="off"
                    maxLength={15}
                    value={gstin}
                    onChange={e => setGstin(e.target.value.toUpperCase())}
                    placeholder="e.g. 03ABCDE1234F1Z5"
                    style={inputStyle}
                  />
                </div>
              </div>

              {/* Module Selection */}
              <div style={{ border: '1px solid var(--login-line)', borderRadius: '0.85rem', padding: '0.8rem 0.95rem', background: 'var(--login-raised)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.4rem', marginBottom: '0.58rem' }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: 800, color: 'var(--login-text)', display: 'flex', alignItems: 'center', gap: '0.38rem' }}>
                    <Layers size={14} style={{ color: 'var(--login-accent)' }} /> Select Requested Modules ({selectedModules.length} Selected)
                  </div>
                  <span style={{ fontSize: '0.71rem', color: 'var(--login-muted)', fontWeight: 600 }}>
                    ₹0 due today • Rates apply only after {trialDays}-day trial
                  </span>
                </div>

                {loadingCatalog ? (
                  <div style={{ fontSize: '0.8rem', color: 'var(--login-muted)', padding: '0.5rem 0' }}>Loading CRM modules...</div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(215px, 1fr))', gap: '0.45rem', maxHeight: '215px', overflowY: 'auto', paddingRight: '0.15rem' }}>
                    {modules.map(mod => {
                      const checked = selectedModules.includes(mod.process_code);
                      return (
                        <label
                          key={mod.process_code}
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: '0.45rem',
                            padding: '0.48rem 0.62rem',
                            borderRadius: '0.6rem',
                            border: `1px solid ${checked ? 'var(--login-accent)' : 'var(--login-line)'}`,
                            background: checked ? 'var(--login-accent-soft)' : 'var(--login-surface)',
                            cursor: 'pointer',
                            fontSize: '0.75rem',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleModule(mod.process_code)}
                            style={{ marginTop: '2px', accentColor: '#785321', flexShrink: 0 }}
                          />
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, color: 'var(--login-text)', lineHeight: 1.25 }}>{mod.display_name}</div>
                            <div style={{ fontSize: '0.68rem', color: 'var(--login-muted)', marginTop: '1px' }}>
                              ₹{Number(mod.monthly_rate_per_user || 0).toLocaleString('en-IN')}/u/mo
                              {mod.requires_approval_note ? ' • Approval needed' : ''}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || !isEmailVerified || !hasPasswordLen || !passwordsMatch}
                style={{
                  width: '100%',
                  height: '44px',
                  borderRadius: '0.7rem',
                  border: 'none',
                  background: 'var(--login-accent-fill)',
                  color: 'var(--login-on-accent)',
                  fontSize: '0.92rem',
                  fontWeight: 800,
                  cursor: submitting || !isEmailVerified || !hasPasswordLen || !passwordsMatch ? 'not-allowed' : 'pointer',
                  opacity: submitting || !isEmailVerified || !hasPasswordLen || !passwordsMatch ? 0.65 : 1,
                }}
              >
                {submitting
                  ? 'Submitting Registration Request...'
                  : `Request ${trialDays}-Day Free Trial (${trialSeats} Seats)`}
              </button>

              <p style={{ margin: 0, textAlign: 'center', fontSize: '0.72rem', color: 'var(--login-muted)' }}>
                <ShieldCheck size={12} style={{ verticalAlign: 'middle', marginRight: '4px', color: 'var(--login-accent)' }} />
                No payment required for trial • Trial starts after Master Admin approval • Upgrade anytime via Cashfree PG
              </p>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
