'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { X, Send, Mail, AlertCircle, CheckCircle2, Eye } from 'lucide-react';
import { getEmailConfig, dispatchEmailTemplateDirect } from '@/app/actions/emailConfig';
import { compileEmailTemplateHtml } from '@/utils/emailTemplateCompiler';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function EmailSendModal({ lead, onClose }) {
  const [templates, setTemplates] = useState([]);
  const [smtpAccounts, setSmtpAccounts] = useState([]);
  const [selectedSmtpAccountId, setSelectedSmtpAccountId] = useState('');
  const [loading, setLoading] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [templateSearch, setTemplateSearch] = useState('');

  const discoveredEmails = useMemo(() => {
    const raw = [
      lead?.business_email_1,
      lead?.business_email_2,
      lead?.business_alt_email_1,
      lead?.business_alt_email_2,
      lead?.email,
      lead?.cp1_email_2,
      lead?.cp2_email_1,
      lead?.cp2_email_2,
      lead?.cp3_email_1,
      lead?.cp3_email_2
    ];
    return Array.from(
      new Set(
        raw
          .map(v => String(v || '').trim())
          .filter(v => EMAIL_RE.test(v))
      )
    );
  }, [lead]);

  const [selectedEmails, setSelectedEmails] = useState(() => (discoveredEmails.length > 0 ? [discoveredEmails[0]] : []));
  const [customEmailInput, setCustomEmailInput] = useState('');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    async function loadEmailSetup() {
      try {
        const companyKey = lead?.our_company || '';
        let res = await getEmailConfig(companyKey);
        let tpls = res?.data?.templates || [];
        let accounts = res?.data?.smtp_accounts || [];

        const hasValidSmtp = accounts.some(a => a.host && a.username && a.password) || (res?.data?.smtp?.host && res?.data?.smtp?.username);
        if ((tpls.length === 0 || !hasValidSmtp) && companyKey) {
          const hqRes = await getEmailConfig('');
          if (tpls.length === 0) tpls = hqRes?.data?.templates || [];
          if (!hasValidSmtp && Array.isArray(hqRes?.data?.smtp_accounts)) accounts = hqRes.data.smtp_accounts;
        }

        if (active) {
          setTemplates(tpls);
          setSmtpAccounts(accounts);
          const defAcc = accounts.find(a => a.is_default) || accounts[0];
          if (defAcc?.id) setSelectedSmtpAccountId(defAcc.id);
          if (tpls.length > 0) setSelectedTemplateId(tpls[0].id);
        }
      } catch (err) {
        console.error('Failed to load Email config for modal:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    loadEmailSetup();
    return () => { active = false; };
  }, [lead]);

  const filteredTemplates = useMemo(() => {
    if (!templateSearch.trim()) return templates;
    const q = templateSearch.toLowerCase().trim();
    return templates.filter(t =>
      (t.template_name || '').toLowerCase().includes(q) ||
      (t.subject || '').toLowerCase().includes(q) ||
      (t.category || '').toLowerCase().includes(q)
    );
  }, [templates, templateSearch]);

  const selectedTemplate = useMemo(
    () => templates.find(t => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId]
  );

  const leadData = useMemo(() => ({
    name: lead?.cp1_name || lead?.name || lead?.company || lead?.business_type || 'Valued Partner',
    company: lead?.company || lead?.our_company || lead?.business_type || 'Partner',
    phone: lead?.business_contact_1 || lead?.phone || lead?.cp1_mobile_1 || '',
    lead_ref_id: lead?.lead_ref_id || '',
    requirement: lead?.requirement || '',
    rep_name: lead?.assigned_to || lead?.our_company || 'Sales Team'
  }), [lead]);

  const compiledPreview = useMemo(() => {
    if (!selectedTemplate) return null;
    return compileEmailTemplateHtml({
      template: selectedTemplate,
      data: leadData,
      companyName: lead?.our_company || leadData.company,
      senderName: (smtpAccounts.find(a => a.id === selectedSmtpAccountId)?.from_name) || leadData.rep_name
    });
  }, [selectedTemplate, leadData, lead, smtpAccounts, selectedSmtpAccountId]);

  const handleAddCustomEmail = () => {
    const clean = customEmailInput.trim();
    if (!EMAIL_RE.test(clean)) {
      alert('Please enter a valid email address.');
      return;
    }
    if (!selectedEmails.includes(clean)) {
      setSelectedEmails(prev => [...prev, clean]);
    }
    setCustomEmailInput('');
  };

  const handleSend = async () => {
    if (!selectedTemplateId) {
      alert('Please select an email template first.');
      return;
    }
    const targetList = [...selectedEmails];
    const extraClean = customEmailInput.trim();
    if (extraClean && EMAIL_RE.test(extraClean) && !targetList.includes(extraClean)) {
      targetList.push(extraClean);
    }
    if (targetList.length === 0) {
      alert('Please select or enter at least one valid email address.');
      return;
    }

    setSending(true);
    setResult(null);

    let sentCount = 0;
    let failCount = 0;
    let lastError = null;

    for (const recipientEmail of targetList) {
      const res = await dispatchEmailTemplateDirect({
        recipientEmail,
        smtpAccountId: selectedSmtpAccountId || null,
        templateId: selectedTemplateId,
        data: { ...leadData, email: recipientEmail },
        companyOrTenantId: lead?.our_company || '',
        logMeta: {
          module_id: 'leads',
          entity_id: lead?.id || '',
          recipient_name: leadData.name,
          company: lead?.our_company || leadData.company || '',
          trigger_type: 'manual_lead_modal'
        }
      });
      if (res?.success) sentCount++;
      else {
        failCount++;
        lastError = res?.error || 'Dispatch failed';
      }
    }

    if (sentCount > 0) {
      setResult({
        type: 'success',
        message: `Email sent successfully to ${sentCount} recipient(s)${failCount > 0 ? ` (${failCount} failed: ${lastError})` : '!'}`
      });
      setTimeout(() => onClose(), 1800);
    } else {
      setResult({ type: 'error', message: lastError || 'Failed to send email.' });
    }

    setSending(false);
  };

  const allDisplayEmails = Array.from(new Set([...discoveredEmails, ...selectedEmails]));

  return (
    <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.6)', backdropFilter: 'blur(3px)', zIndex: 99999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }} onClick={onClose}>
      <div style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '12px', width: '100%', maxWidth: '640px', maxHeight: '90vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', border: '1px solid var(--border-light)' }} onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div style={{ padding: '1rem 1.35rem', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-primary)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
            <Mail size={18} color="#0284c7" />
            <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>Send Official Email</h3>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '1.25rem 1.35rem', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div style={{ fontSize: '0.88rem' }}>
            Sending to Lead: <strong>{lead?.company || lead?.name || lead?.business_type}</strong>
            {lead?.lead_ref_id && <span style={{ marginLeft: '0.5rem', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>({lead.lead_ref_id})</span>}
          </div>

          {/* Recipients Selection */}
          <div>
            <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '0.4rem' }}>Select / Add Email Address(es):</label>
            {allDisplayEmails.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', background: 'var(--bg-primary)', padding: '0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', marginBottom: '0.5rem' }}>
                {allDisplayEmails.map(em => (
                  <label key={em} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={selectedEmails.includes(em)}
                      onChange={e => {
                        if (e.target.checked) setSelectedEmails(prev => [...prev, em]);
                        else setSelectedEmails(prev => prev.filter(x => x !== em));
                      }}
                    />
                    <span>{em}</span>
                  </label>
                ))}
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.45rem' }}>
              <input
                type="email"
                placeholder={allDisplayEmails.length === 0 ? 'Enter recipient email address...' : '+ Add another email address (optional)'}
                value={customEmailInput}
                onChange={e => setCustomEmailInput(e.target.value)}
                style={{ flex: 1, padding: '0.48rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.83rem' }}
              />
              <button
                type="button"
                onClick={handleAddCustomEmail}
                style={{ padding: '0.45rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.78rem', fontWeight: 600, cursor: 'pointer' }}
              >
                + Add
              </button>
            </div>
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: '1.5rem', color: 'var(--text-secondary)', fontSize: '0.86rem' }}>Loading email templates & SMTP configuration...</div>
          ) : templates.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '1.25rem', color: '#b91c1c', backgroundColor: '#fee2e2', borderRadius: '8px', fontSize: '0.84rem' }}>
              No email templates found. Please configure templates in Communication Center &gt; Email first.
            </div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '0.35rem' }}>SMTP Server</label>
                  <select
                    value={selectedSmtpAccountId}
                    onChange={e => setSelectedSmtpAccountId(e.target.value)}
                    style={{ width: '100%', padding: '0.52rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem' }}
                  >
                    <option value="">Workspace Default SMTP</option>
                    {smtpAccounts.map(acc => (
                      <option key={acc.id} value={acc.id}>{acc.account_name} ({acc.from_email || acc.username})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '0.35rem' }}>Filter Templates</label>
                  <input
                    type="text"
                    placeholder="Search template..."
                    value={templateSearch}
                    onChange={e => setTemplateSearch(e.target.value)}
                    style={{ width: '100%', padding: '0.5rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem' }}
                  />
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '0.35rem' }}>Select Email Template ({filteredTemplates.length})</label>
                <select
                  value={selectedTemplateId}
                  onChange={e => setSelectedTemplateId(e.target.value)}
                  style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.84rem', fontWeight: 600 }}
                >
                  <option value="">-- Choose Email Template --</option>
                  {filteredTemplates.map(tpl => (
                    <option key={tpl.id} value={tpl.id}>{tpl.template_name} — {tpl.subject}</option>
                  ))}
                </select>
              </div>

              {compiledPreview && (
                <div style={{ borderRadius: '8px', border: '1px solid var(--border-light)', overflow: 'hidden' }}>
                  <div style={{ padding: '0.45rem 0.75rem', backgroundColor: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', fontSize: '0.76rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Eye size={13} color="#0284c7" />
                    <span>Preview — Subject: {compiledPreview.subject}</span>
                  </div>
                  <iframe
                    title="Lead Email Preview"
                    srcDoc={compiledPreview.html}
                    style={{ width: '100%', height: '210px', border: 'none', backgroundColor: '#fff' }}
                  />
                </div>
              )}

              {result && (
                <div style={{ padding: '0.7rem 0.9rem', borderRadius: '6px', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', fontWeight: 600, backgroundColor: result.type === 'success' ? '#dcfce7' : '#fee2e2', color: result.type === 'success' ? '#166534' : '#991b1b' }}>
                  {result.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                  <span>{result.message}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div style={{ padding: '0.9rem 1.35rem', borderTop: '1px solid var(--border-light)', display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', backgroundColor: 'var(--bg-primary)' }}>
          <button type="button" onClick={onClose} style={{ padding: '0.5rem 1rem', background: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '6px', cursor: 'pointer', fontWeight: 500, color: 'var(--text-secondary)' }}>
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={!selectedTemplateId || sending || templates.length === 0 || (selectedEmails.length === 0 && !EMAIL_RE.test(customEmailInput.trim()))}
            style={{
              padding: '0.5rem 1.35rem', background: '#0284c7', color: '#fff', border: 'none', borderRadius: '6px',
              cursor: (!selectedTemplateId || sending) ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 600,
              opacity: (!selectedTemplateId || sending || (selectedEmails.length === 0 && !EMAIL_RE.test(customEmailInput.trim()))) ? 0.6 : 1
            }}
          >
            <Send size={15} /> {sending ? 'Sending...' : 'Send Email'}
          </button>
        </div>
      </div>
    </div>
  );
}
