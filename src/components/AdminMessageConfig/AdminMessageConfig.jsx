'use client';

import React, { useState, useEffect } from 'react';
import { 
  ShieldCheck, MessageSquare, Phone, Mail, Globe, 
  Settings, Send, Save, Eye, EyeOff, CheckCircle2, 
  AlertCircle, RefreshCw, Sparkles, Inbox, Key, UserCheck, 
  FileText, Shield, Layers, Radio
} from 'lucide-react';
import { 
  getAdminMessageConfig, 
  saveAdminMessageConfig, 
  testAdminChannel 
} from '@/app/actions/adminMessageConfig';
import { filterVisibleSubTabs, getSubItemPermissions } from '@/utils/permissionUtils';

const ALL_ADMIN_MSG_TABS = [
  { id: 'email', label: 'Email Setup (SMTP & OTPs)', icon: Mail },
  { id: 'wa_official', label: 'WhatsApp Official', icon: MessageSquare },
  { id: 'wa_unofficial', label: 'WhatsApp Unofficial', icon: Phone },
  { id: 'sms', label: 'SMS Configuration', icon: FileText },
  { id: 'rcs', label: 'RCS Configuration', icon: Globe }
];

export default function AdminMessageConfig({ moduleAccess = {}, userRole = 'admin', masterView = false }) {
  const rLower = String(userRole || '').trim().toLowerCase();
  const isAdmin = !userRole || rLower === 'admin' || rLower === 'superadmin' || rLower === 'masteradmin' || rLower === 'super_admin' || rLower === 'master_admin';
  const visibleTabs = isAdmin ? ALL_ADMIN_MSG_TABS : filterVisibleSubTabs(moduleAccess, userRole, 'admin_message_config', ALL_ADMIN_MSG_TABS);

  const [activeTab, setActiveTab] = useState(() => {
    return visibleTabs[0]?.id || 'email';
  });

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some(t => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [visibleTabs, activeTab]);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState(null);

  // Email Sub-state (Template selector & live preview)
  const [selectedEmailTplKey, setSelectedEmailTplKey] = useState('password_reset_otp');
  const [showSmtpPassword, setShowSmtpPassword] = useState(false);
  const [savingTab, setSavingTab] = useState(false);
  const [testRecipient, setTestRecipient] = useState('');
  const [testingChannel, setTestingChannel] = useState(false);
  const [testResponse, setTestResponse] = useState(null);

  useEffect(() => {
    loadConfig();
  }, []);

  const loadConfig = async () => {
    setLoading(true);
    const res = await getAdminMessageConfig();
    if (res.success && res.data) {
      setConfig(res.data);
    }
    setLoading(false);
  };

  const handleSaveTab = async (channelKey) => {
    if (!config) return;
    setSavingTab(true);
    const res = await saveAdminMessageConfig(channelKey, config[channelKey]);
    setSavingTab(false);
    if (res.success) {
      alert(`✅ ${getTabName(channelKey)} configuration saved successfully!`);
    } else {
      alert(`❌ Error saving: ${res.error}`);
    }
  };

  const handleTestDispatch = async (channelKey) => {
    if (!testRecipient) {
      alert("Please enter a test recipient email / mobile number.");
      return;
    }
    setTestingChannel(true);
    setTestResponse(null);
    const res = await testAdminChannel(channelKey, config[channelKey], testRecipient);
    setTestingChannel(false);
    setTestResponse(res);
  };

  const getTabName = (key) => {
    switch (key) {
      case 'wa_official': return 'WhatsApp Official';
      case 'wa_unofficial': return 'WhatsApp Unofficial';
      case 'sms': return 'SMS Configuration';
      case 'rcs': return 'RCS Configuration';
      case 'email': return 'Email Setup';
      default: return key;
    }
  };

  if (loading || !config) {
    return (
      <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
        <RefreshCw size={28} className="animate-spin" style={{ margin: '0 auto 1rem auto', color: '#4338ca' }} />
        <div>Loading SuPuja Creations Admin Message Configuration...</div>
      </div>
    );
  }

  // Preview generator for Email Templates
  const getEmailPreview = () => {
    const tpls = config.email.templates || {};
    const cur = tpls[selectedEmailTplKey] || { subject: '', body: '' };
    const dummy = {
      name: 'Pooja Verma',
      otp: '629104',
      company: selectedEmailTplKey === 'welcome_tenant' ? 'Sharma Enterprises Pvt Ltd' : 'SuPuja Creations / SPC Workplace',
      email: selectedEmailTplKey === 'welcome_tenant' ? 'owner@sharmaenterprises.in' : 'pooja.verma@supujacreations.com',
      emp_id: 'SP-1008',
      reset_link: 'https://app.supujacreations.com/auth/reset-password?token=sec_98124',
      tenant_code: 'TNT00018',
      trial_days: '3',
      seats: '3',
      login_url: 'https://app.supujacreations.com/login'
    };

    let subject = cur.subject || '';
    let body = cur.body || '';
    Object.keys(dummy).forEach(k => {
      subject = subject.replace(new RegExp(`{{${k}}}`, 'g'), dummy[k]);
      body = body.replace(new RegExp(`{{${k}}}`, 'g'), dummy[k]);
    });
    return { subject, body };
  };

  const emailPreview = getEmailPreview();

  return (
    <div className="w-full">
      
      {/* Header Banner */}
      {masterView ? (
        <div className="mb-4">
          <h2 className="m-0 text-lg font-bold">Platform messaging &amp; OTPs</h2>
          <p className="hidden md:block text-sm text-muted mt-1 mb-0">Manage delivery channels for verification codes, password resets and staff alerts.</p>
        </div>
      ) : (
      <div className="bg-gradient-to-br from-indigo-900 to-indigo-700 p-3.5 md:p-7 rounded-2xl text-white mb-4 md:mb-6 flex justify-between items-center flex-wrap gap-3 md:gap-4 shadow-lg">
        <div>
          <div className="inline-flex items-center gap-1.5 bg-white/15 px-2.5 py-0.5 rounded-full text-xs font-bold tracking-wide mb-2">
            <ShieldCheck size={14} /> <span>SUPUJA CREATIONS &bull; ADMIN INFRASTRUCTURE</span>
          </div>
          <h1 className="text-xl md:text-2xl font-extrabold m-0 tracking-tight">
            Admin Message Configuration
          </h1>
          <p className="hidden md:block mt-1.5 mb-0 text-sm text-white/90">
            Configure internal system messaging channels for Employee Account Creation, Password Reset Links, Verification OTPs, and Staff Security Alerts.
          </p>
        </div>
      </div>
      )}
      {/* Tabs Navigation */}
      {visibleTabs.length === 0 ? (
        <div className="card p-10 text-center text-muted rounded-xl border border-line bg-surface">
          <h3 className="text-red-500 font-bold text-lg mb-2 m-0">Access Denied</h3>
          <p className="text-sm m-0">You do not have permission to view any sub-tabs under Admin Message Config.</p>
        </div>
      ) : (
        <div className={masterView ? 'crm-saas-pill-track w-full overflow-x-auto no-scrollbar flex-nowrap mb-4' : 'flex gap-2 border-b border-line mb-4 md:mb-6 overflow-x-auto no-scrollbar flex-nowrap'}>
          {visibleTabs.map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setTestResponse(null);
                }}
                aria-pressed={masterView ? isActive : undefined}
                className={masterView ? "flex items-center gap-2 px-4 py-2 rounded-lg border-0 text-sm cursor-pointer whitespace-nowrap shrink-0 bg-transparent text-muted aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:font-semibold" : `flex items-center gap-2 px-4 sm:px-5 py-3 bg-transparent border-b-[3px] text-[14px] cursor-pointer whitespace-nowrap transition shrink-0 ${
                  isActive
                    ? 'border-indigo-700 dark:border-indigo-400 text-indigo-700 dark:text-indigo-400 font-bold'
                    : 'border-transparent text-muted hover:text-ink font-medium'
                }`}
              >
                <Icon size={18} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* ========================================================================= */}
      {/* 1. EMAIL SETUP TAB (SuPuja Creations Admin SMTP) */}
      {/* ========================================================================= */}
      {activeTab === 'email' && (
        <div className={masterView ? 'grid grid-cols-1 2xl:grid-cols-2 gap-4 items-start' : 'grid grid-cols-1 lg:grid-cols-2 gap-6 items-start'}>
          
          {/* SMTP Credentials Card */}
          <div className={masterView ? "crm-saas-card min-w-0" : "card"} style={{ padding: '1.5rem', borderRadius: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.25rem' }}>
              <Mail size={20} style={{ color: '#4338ca' }} />
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700 }}>
                SuPuja Creations Admin SMTP Credentials
              </h3>
            </div>

            <p style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 0, marginBottom: '1.25rem' }}>
              These credentials are used exclusively by SuPuja Creations to send official employee invitations, password reset links, and authentication OTPs.
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: masterView ? 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' : '1fr 1fr', gap: '1rem', marginBottom: '1.25rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                  SMTP Host *
                </label>
                <input
                  type="text"
                  value={config.email.host}
                  onChange={e => setConfig({ ...config, email: { ...config.email, host: e.target.value } })}
                  placeholder="smtp.gmail.com"
                  className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                  SMTP Port *
                </label>
                <input
                  type="number"
                  value={config.email.port}
                  onChange={e => setConfig({ ...config, email: { ...config.email, port: Number(e.target.value) } })}
                  placeholder="587"
                  className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                  Admin Username / Email *
                </label>
                <input
                  type="email"
                  value={config.email.username}
                  onChange={e => setConfig({ ...config, email: { ...config.email, username: e.target.value } })}
                  placeholder="admin@supujacreations.com"
                  className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                  Password / App Password *
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showSmtpPassword ? 'text' : 'password'}
                    value={config.email.password}
                    onChange={e => setConfig({ ...config, email: { ...config.email, password: e.target.value } })}
                    placeholder="••••••••••••"
                    className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem 2.2rem 0.55rem 0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setShowSmtpPassword(prev => !prev)}
                    style={{ position: 'absolute', right: '0.5rem', top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', padding: '4px', display: 'flex', alignItems: 'center', justifyContent: 'center', touchAction: 'manipulation', userSelect: 'none' }}
                    title={showSmtpPassword ? "Hide password" : "Show password"}
                  >
                    {showSmtpPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                  Admin Sender Name
                </label>
                <input
                  type="text"
                  value={config.email.admin_sender_name}
                  onChange={e => setConfig({ ...config, email: { ...config.email, admin_sender_name: e.target.value } })}
                  placeholder="SuPuja Creations / CRM Admin"
                  className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                  Admin Official Sender Email
                </label>
                <input
                  type="email"
                  value={config.email.admin_email}
                  onChange={e => setConfig({ ...config, email: { ...config.email, admin_email: e.target.value } })}
                  placeholder="Leave blank to use Username"
                  className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
                />
              </div>
            </div>

            {/* Test Connection Form */}
            <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '1.25rem' }}>
              <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#334155', marginBottom: '0.4rem' }}>
                Test SuPuja Admin SMTP Connection
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input
                  type="email"
                  value={testRecipient}
                  onChange={e => setTestRecipient(e.target.value)}
                  placeholder="Enter test email address..."
                  className={masterView ? "crm-saas-input" : undefined} style={{ flex: 1, padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem', background: '#fff' }}
                />
                <button
                  type="button"
                  onClick={() => handleTestDispatch('email')}
                  disabled={testingChannel || !testRecipient}
                  className={masterView ? "crm-saas-btn-primary" : undefined} style={{
                    padding: '0.5rem 1rem',
                    borderRadius: '6px',
                    backgroundColor: '#4338ca',
                    color: '#fff',
                    border: 'none',
                    fontWeight: 600,
                    fontSize: '0.82rem',
                    cursor: (testingChannel || !testRecipient) ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem'
                  }}
                >
                  {testingChannel ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />}
                  Test
                </button>
              </div>

              {testResponse && (
                <div style={{
                  marginTop: '0.75rem',
                  padding: '0.5rem',
                  borderRadius: '6px',
                  fontSize: '0.8rem',
                  backgroundColor: testResponse.success ? '#dcfce7' : '#fee2e2',
                  color: testResponse.success ? '#166534' : '#991b1b'
                }}>
                  {testResponse.success ? testResponse.message : testResponse.error}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => handleSaveTab('email')}
                disabled={savingTab}
                className="btn-primary"
                style={{ backgroundColor: '#4338ca', padding: '0.6rem 1.5rem', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600 }}
              >
                <Save size={16} />
                {savingTab ? 'Saving...' : 'Save Email Configuration'}
              </button>
            </div>
          </div>

          {/* Account Security Templates & Live Preview */}
          <div className={masterView ? "crm-saas-card min-w-0" : "card"} style={{ padding: '1.5rem', borderRadius: '12px' }}>
            <h3 style={{ margin: '0 0 1rem 0', fontSize: '1.1rem', fontWeight: 700 }}>
              Account Security Email Templates
            </h3>

            {/* Template selector pills */}
            <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
              {[
                { id: 'password_reset_otp', label: '🔐 Password Reset OTP' },
                { id: 'login_otp', label: '🔑 Login OTP' },
                { id: 'signup_verification_otp', label: '📝 Workspace Signup OTP' },
                { id: 'welcome_employee', label: '👋 Welcome Employee' },
                { id: 'welcome_tenant', label: '🏢 Welcome Tenant' }
              ].map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSelectedEmailTplKey(t.id)}
                  style={{
                    padding: '0.35rem 0.75rem',
                    borderRadius: '20px',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    border: selectedEmailTplKey === t.id ? '2px solid #4338ca' : '1px solid var(--border-light)',
                    backgroundColor: selectedEmailTplKey === t.id ? '#e0e7ff' : 'var(--bg-surface)',
                    color: selectedEmailTplKey === t.id ? '#3730a3' : 'var(--text-secondary)',
                    cursor: 'pointer'
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Subject editor */}
            <div style={{ marginBottom: '0.75rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                Subject:
              </label>
              <input
                type="text"
                value={config.email.templates?.[selectedEmailTplKey]?.subject || ''}
                onChange={e => {
                  const updated = { ...config.email.templates };
                  updated[selectedEmailTplKey] = { ...updated[selectedEmailTplKey], subject: e.target.value };
                  setConfig({ ...config, email: { ...config.email, templates: updated } });
                }}
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            {/* Body editor */}
            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.25rem' }}>
                Body Message:
              </label>
              <textarea
                rows={6}
                value={config.email.templates?.[selectedEmailTplKey]?.body || ''}
                onChange={e => {
                  const updated = { ...config.email.templates };
                  updated[selectedEmailTplKey] = { ...updated[selectedEmailTplKey], body: e.target.value };
                  setConfig({ ...config, email: { ...config.email, templates: updated } });
                }}
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.82rem', fontFamily: 'inherit', lineHeight: '1.4' }}
              />
            </div>

            {/* Live Preview Simulation */}
            <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
              <div style={{ fontSize: '0.75rem', fontWeight: 700, color: '#4338ca', marginBottom: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                <Inbox size={14} /> LIVE RECIPIENT INBOX PREVIEW
              </div>
              <div style={{ background: '#fff', padding: '1rem', borderRadius: '6px', border: '1px solid #e2e8f0', fontSize: '0.82rem' }}>
                <div style={{ color: '#64748b', fontSize: '0.75rem', marginBottom: '0.3rem' }}>
                  <strong>From:</strong> &quot;{config.email.admin_sender_name || 'SuPuja Creations / CRM Admin'}&quot; &lt;{config.email.admin_email || config.email.username || 'admin@supujacreations.com'}&gt;
                </div>
                <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '0.5rem' }}>
                  {emailPreview.subject}
                </div>
                <div style={{ whiteSpace: 'pre-wrap', color: '#334155', lineHeight: '1.4', background: '#f8fafc', padding: '0.75rem', borderRadius: '4px' }}>
                  {emailPreview.body}
                </div>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 2. WHATSAPP OFFICIAL TAB (SuPuja Creations Admin API) */}
      {/* ========================================================================= */}
      {activeTab === 'wa_official' && (
        <div className={masterView ? "crm-saas-card min-w-0" : "card"} style={{ padding: masterView ? 'clamp(14px, 3cqi, 24px)' : '1.75rem', borderRadius: '12px', maxWidth: '800px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.25rem' }}>
            <MessageSquare size={22} style={{ color: '#25d366' }} />
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
              SuPuja Creations Official WhatsApp Cloud API
            </h3>
          </div>

          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 0, marginBottom: '1.5rem' }}>
            Meta Cloud API settings configured by SuPuja Creations for verified WhatsApp OTP dispatch and critical staff security alerts.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: masterView ? 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' : '1fr 1fr', gap: '1.25rem', marginBottom: '1.5rem' }}>
            <div style={{ gridColumn: masterView ? '1 / -1' : 'span 2' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Meta Permanent Access Token (SuPuja Creations System) *
              </label>
              <input
                type="password"
                value={config.wa_official.api_key}
                onChange={e => setConfig({ ...config, wa_official: { ...config.wa_official, api_key: e.target.value } })}
                placeholder="EAAGm0PX4ZC50BA..."
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Phone Number ID *
              </label>
              <input
                type="text"
                value={config.wa_official.phone_number_id}
                onChange={e => setConfig({ ...config, wa_official: { ...config.wa_official, phone_number_id: e.target.value } })}
                placeholder="109823485729102"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                WhatsApp Business Account ID (WABA ID) *
              </label>
              <input
                type="text"
                value={config.wa_official.waba_id}
                onChange={e => setConfig({ ...config, wa_official: { ...config.wa_official, waba_id: e.target.value } })}
                placeholder="209485729104820"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Auth OTP Template Name
              </label>
              <input
                type="text"
                value={config.wa_official.otp_template_name}
                onChange={e => setConfig({ ...config, wa_official: { ...config.wa_official, otp_template_name: e.target.value } })}
                placeholder="supuja_admin_otp_auth"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Staff Invite Template Name
              </label>
              <input
                type="text"
                value={config.wa_official.invite_template_name}
                onChange={e => setConfig({ ...config, wa_official: { ...config.wa_official, invite_template_name: e.target.value } })}
                placeholder="supuja_admin_employee_invite"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => handleSaveTab('wa_official')}
              disabled={savingTab}
              className="btn-primary"
              style={{ backgroundColor: '#25d366', border: 'none', padding: '0.6rem 1.5rem', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, color: '#fff' }}
            >
              <Save size={16} />
              {savingTab ? 'Saving...' : 'Save Official WhatsApp API'}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 3. WHATSAPP UNOFFICIAL TAB */}
      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* 3. WHATSAPP UNOFFICIAL TAB */}
      {/* ========================================================================= */}
      {activeTab === 'wa_unofficial' && (
        <div className={masterView ? "crm-saas-card min-w-0" : "card"} style={{ padding: masterView ? 'clamp(14px, 3cqi, 24px)' : '1.75rem', borderRadius: '12px', maxWidth: '850px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.25rem', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <Phone size={24} style={{ color: '#059669' }} />
              <div>
                <h3 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 700 }}>
                  WhatsApp Unofficial Gateway &amp; BSP Setup
                </h3>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                  Configure external WhatsApp Web engines (AK Nexus, Saasyto, MyTAPI, Baileys) and manage account scan limits.
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={config.wa_unofficial?.enabled !== false}
                  onChange={e => setConfig({
                    ...config,
                    wa_unofficial: { ...config.wa_unofficial, enabled: e.target.checked }
                  })}
                  style={{ width: '16px', height: '16px', accentColor: '#059669' }}
                />
                Service Active
              </label>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: masterView ? 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' : '1fr 1fr', gap: '1.25rem', marginBottom: '1.5rem' }}>
            {/* BSP Provider Selection */}
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Select BSP Provider *
              </label>
              <select
                value={config.wa_unofficial?.provider || 'aknexus'}
                onChange={e => {
                  const prov = e.target.value;
                  let defaultUrl = config.wa_unofficial?.server_url;
                  if (prov === 'aknexus') defaultUrl = 'https://app.aknexus.in/api';
                  else if (prov === 'saasyto') defaultUrl = 'https://web.saasyto.com/api';
                  else if (prov === 'mytapi') defaultUrl = 'https://api.mytapi.com/api';
                  setConfig({
                    ...config,
                    wa_unofficial: {
                      ...config.wa_unofficial,
                      provider: prov,
                      server_url: defaultUrl
                    }
                  });
                }}
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem', background: 'var(--bg-surface)' }}
              >
                <option value="aknexus">AK Nexus (https://app.aknexus.in/api)</option>
                <option value="saasyto">Saasyto (https://web.saasyto.com/api)</option>
                <option value="mytapi">MyTAPI (https://api.mytapi.com/api)</option>
                <option value="custom">Custom / Other WhatsApp Engine</option>
              </select>
            </div>

            {/* Max Scanned Accounts Limit */}
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Max Allowed Scanned Accounts (Master Limit) *
              </label>
              <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={config.wa_unofficial?.max_scanned_instances ?? 5}
                  onChange={e => setConfig({
                    ...config,
                    wa_unofficial: {
                      ...config.wa_unofficial,
                      max_scanned_instances: parseInt(e.target.value, 10) || 0
                    }
                  })}
                  className={masterView ? "crm-saas-input" : undefined} style={{ width: '90px', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
                />
                <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                  (0 = Unlimited accounts allowed)
                </span>
              </div>
            </div>

            {/* Gateway Server Base URL */}
            <div style={{ gridColumn: masterView ? '1 / -1' : 'span 2' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Gateway Server Base URL *
              </label>
              <input
                type="text"
                value={config.wa_unofficial?.server_url || ''}
                onChange={e => setConfig({ ...config, wa_unofficial: { ...config.wa_unofficial, server_url: e.target.value } })}
                placeholder="https://app.aknexus.in/api"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
              <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.2rem', display: 'block' }}>
                API endpoints like <code>/create_instance</code>, <code>/get_qrcode</code>, and <code>/send</code> are queried from this base.
              </span>
            </div>

            {/* Gateway Access Token */}
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Gateway Access Token / API Key *
              </label>
              <input
                type="text"
                value={config.wa_unofficial?.api_token || ''}
                onChange={e => setConfig({ ...config, wa_unofficial: { ...config.wa_unofficial, api_token: e.target.value } })}
                placeholder="e.g. 6abe519e92b26"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            {/* Default / Admin Instance ID */}
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Default / Master Instance ID
              </label>
              <input
                type="text"
                value={config.wa_unofficial?.instance_id || ''}
                onChange={e => setConfig({ ...config, wa_unofficial: { ...config.wa_unofficial, instance_id: e.target.value } })}
                placeholder="e.g. 6AD37D9D501B2"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>
          </div>

          {/* Test Dispatch Form */}
          <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '1.25rem' }}>
            <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#334155', marginBottom: '0.4rem' }}>
              Test WhatsApp Unofficial Gateway Dispatch
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <input
                type="text"
                value={testRecipient}
                onChange={e => setTestRecipient(e.target.value)}
                placeholder="Enter recipient mobile with country code (e.g. 917261902348)..."
                className={masterView ? "crm-saas-input" : undefined} style={{ flex: 1, padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem', background: '#fff' }}
              />
              <button
                type="button"
                onClick={() => handleTestDispatch('wa_unofficial')}
                disabled={testingChannel || !testRecipient}
                style={{
                  padding: '0.5rem 1rem',
                  borderRadius: '6px',
                  backgroundColor: '#059669',
                  color: '#fff',
                  border: 'none',
                  fontWeight: 600,
                  fontSize: '0.82rem',
                  cursor: (testingChannel || !testRecipient) ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem'
                }}
              >
                {testingChannel ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />}
                Test Gateway
              </button>
            </div>

            {testResponse && (
              <div style={{
                marginTop: '0.75rem',
                padding: '0.5rem',
                borderRadius: '6px',
                fontSize: '0.8rem',
                backgroundColor: testResponse.success ? '#dcfce7' : '#fee2e2',
                color: testResponse.success ? '#166534' : '#991b1b'
              }}>
                {testResponse.success ? testResponse.message : testResponse.error}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => handleSaveTab('wa_unofficial')}
              disabled={savingTab}
              className="btn-primary"
              style={{ backgroundColor: '#059669', border: 'none', padding: '0.6rem 1.5rem', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, color: '#fff' }}
            >
              <Save size={16} />
              {savingTab ? 'Saving...' : 'Save Unofficial WhatsApp Settings'}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 4. SMS CONFIGURATION TAB */}
      {/* ========================================================================= */}
      {activeTab === 'sms' && (
        <div className={masterView ? "crm-saas-card min-w-0" : "card"} style={{ padding: masterView ? 'clamp(14px, 3cqi, 24px)' : '1.75rem', borderRadius: '12px', maxWidth: '800px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.25rem' }}>
            <FileText size={22} style={{ color: '#d97706' }} />
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
              SuPuja Creations DLT Transactional SMS Gateway
            </h3>
          </div>

          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 0, marginBottom: '1.5rem' }}>
            Fast2SMS / Msg91 / DLT-approved SMS gateway settings for instant mobile OTP delivery during staff login and password resets.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: masterView ? 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' : '1fr 1fr', gap: '1.25rem', marginBottom: '1.5rem' }}>
            <div style={{ gridColumn: masterView ? '1 / -1' : 'span 2' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Gateway API Authorization Key *
              </label>
              <input
                type="password"
                value={config.sms.api_key}
                onChange={e => setConfig({ ...config, sms: { ...config.sms, api_key: e.target.value } })}
                placeholder="f2s_sec_api_key_..."
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Approved Sender ID (Header) *
              </label>
              <input
                type="text"
                value={config.sms.sender_id}
                onChange={e => setConfig({ ...config, sms: { ...config.sms, sender_id: e.target.value } })}
                placeholder="SUPUJA"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Principal Entity ID (DLT)
              </label>
              <input
                type="text"
                value={config.sms.entity_id}
                onChange={e => setConfig({ ...config, sms: { ...config.sms, entity_id: e.target.value } })}
                placeholder="1401582910482019"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                DLT Content Template ID (OTP)
              </label>
              <input
                type="text"
                value={config.sms.otp_dlt_template_id}
                onChange={e => setConfig({ ...config, sms: { ...config.sms, otp_dlt_template_id: e.target.value } })}
                placeholder="1207161829104820"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div style={{ gridColumn: masterView ? '1 / -1' : 'span 2' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Registered SMS Format
              </label>
              <input
                type="text"
                value={config.sms.otp_sms_format}
                onChange={e => setConfig({ ...config, sms: { ...config.sms, otp_sms_format: e.target.value } })}
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => handleSaveTab('sms')}
              disabled={savingTab}
              className="btn-primary"
              style={{ backgroundColor: '#d97706', border: 'none', padding: '0.6rem 1.5rem', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, color: '#fff' }}
            >
              <Save size={16} />
              {savingTab ? 'Saving...' : 'Save SMS Gateway'}
            </button>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 5. RCS CONFIGURATION TAB */}
      {/* ========================================================================= */}
      {activeTab === 'rcs' && (
        <div className={masterView ? "crm-saas-card min-w-0" : "card"} style={{ padding: masterView ? 'clamp(14px, 3cqi, 24px)' : '1.75rem', borderRadius: '12px', maxWidth: '800px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1.25rem' }}>
            <Globe size={22} style={{ color: '#2563eb' }} />
            <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700 }}>
              SuPuja Creations RCS Business Messaging Agent
            </h3>
          </div>

          <p style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: 0, marginBottom: '1.5rem' }}>
            Google Jibe / Verified RCS Agent for rich, branded OTP cards with action buttons directly in the Android Messages app.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: masterView ? 'repeat(auto-fit, minmax(min(100%, 230px), 1fr))' : '1fr 1fr', gap: '1.25rem', marginBottom: '1.5rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                RCS Agent Bot ID *
              </label>
              <input
                type="text"
                value={config.rcs.agent_id}
                onChange={e => setConfig({ ...config, rcs: { ...config.rcs, agent_id: e.target.value } })}
                placeholder="supuja-creations-rcs-bot"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                Webhook Endpoint URL
              </label>
              <input
                type="text"
                value={config.rcs.webhook_url}
                onChange={e => setConfig({ ...config, rcs: { ...config.rcs, webhook_url: e.target.value } })}
                placeholder="https://app.supujacreations.com/api/rcs-webhook"
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>

            <div style={{ gridColumn: masterView ? '1 / -1' : 'span 2' }}>
              <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 600, marginBottom: '0.3rem' }}>
                RCS OAuth / Bearer Token
              </label>
              <input
                type="password"
                value={config.rcs.bearer_token}
                onChange={e => setConfig({ ...config, rcs: { ...config.rcs, bearer_token: e.target.value } })}
                placeholder="ya29.a0AfH6SM..."
                className={masterView ? "crm-saas-input" : undefined} style={{ width: '100%', padding: '0.55rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.85rem' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={() => handleSaveTab('rcs')}
              disabled={savingTab}
              className="btn-primary"
              style={{ backgroundColor: '#2563eb', border: 'none', padding: '0.6rem 1.5rem', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 600, color: '#fff' }}
            >
              <Save size={16} />
              {savingTab ? 'Saving...' : 'Save RCS Configuration'}
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
