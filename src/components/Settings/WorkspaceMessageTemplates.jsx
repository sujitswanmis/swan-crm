'use client';

import React, { useState, useEffect } from 'react';
import {
  MessageSquare, Save, Phone, Mail, Sparkles, CheckCircle2,
  Copy, RefreshCw, Send, Eye, FileText, Check, AlertCircle, HelpCircle
} from 'lucide-react';
import { getTenantMessageTemplates, saveTenantMessageTemplates } from '@/app/actions/tenantMessageTemplates';

const VARIABLE_TAGS = [
  { tag: '{{name}}', label: 'Client / Lead Name' },
  { tag: '{{company}}', label: 'Your Company Name' },
  { tag: '{{phone}}', label: 'Client Phone' },
  { tag: '{{quote_no}}', label: 'Quotation / Ref #' },
  { tag: '{{invoice_no}}', label: 'Invoice Number' },
  { tag: '{{amount}}', label: 'Amount (₹)' }
];

export default function WorkspaceMessageTemplates({ userCompany = '' }) {
  const effectiveCompany = userCompany || 'Swan Hosting';
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState(null);
  const [activeTplKey, setActiveTplKey] = useState('welcome');

  const [senderPhone, setSenderPhone] = useState('');
  const [senderEmail, setSenderEmail] = useState('');

  const [templates, setTemplates] = useState({
    welcome: {
      enabled: true,
      title: 'Lead Welcome & Initial Greeting',
      content: 'Namaste {{name}} Ji! Thank you for contacting {{company}}. Our representative will get in touch with you shortly. You can also reply to this message for immediate assistance.'
    },
    followup: {
      enabled: true,
      title: 'Follow-Up Reminder',
      content: 'Hello {{name}} Ji, this is a follow-up reminder from {{company}} regarding our discussion about your requirement. Kindly let us know a suitable time to connect today.'
    },
    quotation: {
      enabled: true,
      title: 'Quotation / Proposal Shared',
      content: 'Dear {{name}}, your quotation #{{quote_no}} from {{company}} has been generated and sent to your email. Please review the proposal and let us know your confirmation.'
    },
    payment: {
      enabled: true,
      title: 'Payment Receipt & Invoice Confirmation',
      content: 'Dear {{name}}, we have received your payment of ₹{{amount}} for Invoice #{{invoice_no}}. Thank you for your business with {{company}}!'
    }
  });

  useEffect(() => {
    loadData();
  }, [effectiveCompany]);

  const loadData = async () => {
    setLoading(true);
    try {
      const res = await getTenantMessageTemplates(effectiveCompany);
      if (res.success) {
        if (res.templates) setTemplates(res.templates);
        if (res.senderPhone) setSenderPhone(res.senderPhone);
        if (res.senderEmail) setSenderEmail(res.senderEmail);
      }
    } catch (e) {
      console.error('Error loading message templates:', e);
    } finally {
      setLoading(false);
    }
  };

  const handleInsertTag = (tag) => {
    const curContent = templates[activeTplKey]?.content || '';
    setTemplates({
      ...templates,
      [activeTplKey]: {
        ...templates[activeTplKey],
        content: curContent + (curContent.endsWith(' ') ? '' : ' ') + tag + ' '
      }
    });
  };

  const handleSave = async () => {
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await saveTenantMessageTemplates({
        company: effectiveCompany,
        templates,
        senderPhone,
        senderEmail
      });

      if (res.success) {
        setSaveMessage(res.message);
        setTimeout(() => setSaveMessage(null), 3500);
      } else {
        alert(res.error || 'Failed to save templates');
      }
    } catch (err) {
      alert(err.message || 'Error saving templates');
    } finally {
      setSaving(false);
    }
  };

  // Live WhatsApp preview renderer
  const previewText = React.useMemo(() => {
    const raw = templates[activeTplKey]?.content || '';
    return raw
      .replace(/{{name}}/g, 'Rahul Sharma')
      .replace(/{{company}}/g, effectiveCompany)
      .replace(/{{phone}}/g, '+91 98765 43210')
      .replace(/{{quote_no}}/g, 'QT-2026-089')
      .replace(/{{invoice_no}}/g, 'INV-2026-041')
      .replace(/{{amount}}/g, '25,000');
  }, [templates, activeTplKey, effectiveCompany]);

  if (loading) {
    return (
      <div className="p-12 text-center text-muted">
        <RefreshCw size={24} className="animate-spin mx-auto mb-3 text-accent" />
        <div className="text-sm">Loading message templates for {effectiveCompany}...</div>
      </div>
    );
  }

  const currentTpl = templates[activeTplKey] || { enabled: true, title: '', content: '' };

  return (
    <div className="w-full box-border space-y-5">
      {/* Header */}
      <div>
        <h2 className="m-0 flex items-center gap-3 text-xl font-bold tracking-tight text-ink">
          <MessageSquare size={22} className="text-accent shrink-0" />
          Message & WhatsApp Templates
        </h2>
        <p className="m-0 mt-1 text-sm text-muted">
          Configure your workspace&apos;s official WhatsApp, SMS, and Email response templates for leads, follow-ups, and quotation dispatches.
        </p>
      </div>

      {saveMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-solid border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-[var(--spc-view-success)]">
          <CheckCircle2 size={16} className="shrink-0" />
          {saveMessage}
        </div>
      )}

      {/* Section 1: Sender Identity */}
      <div className="crm-saas-card p-5">
        <h3 className="m-0 mb-3.5 flex items-center gap-2 text-sm font-semibold text-ink">
          <Phone size={16} className="text-emerald-500 shrink-0" />
          Sender Contact Channels ({effectiveCompany})
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted">
              Official WhatsApp Helpline Number
            </label>
            <input
              type="text"
              value={senderPhone}
              onChange={(e) => setSenderPhone(e.target.value)}
              placeholder="+91 98765 XXXXX"
              className="crm-saas-input box-border w-full border border-solid border-line bg-surface px-3 py-2 text-sm text-ink tabular-nums"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted">
              Customer Support / Dispatch Email
            </label>
            <input
              type="email"
              value={senderEmail}
              onChange={(e) => setSenderEmail(e.target.value)}
              placeholder="sales@yourcompany.com"
              className="crm-saas-input box-border w-full border border-solid border-line bg-surface px-3 py-2 text-sm text-ink"
            />
          </div>
        </div>
      </div>

      {/* Section 2: Template Type Tabs */}
      <div className="crm-saas-pill-track flex-wrap">
        {Object.keys(templates).map((key) => {
          const t = templates[key];
          const isActive = activeTplKey === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTplKey(key)}
              className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-2 text-xs transition-all border border-solid ${
                isActive
                  ? 'border-accent bg-accent font-semibold text-white shadow-sm'
                  : 'border-transparent bg-transparent font-medium text-muted hover:bg-surface hover:text-ink'
              }`}
            >
              <span>{t.title}</span>
              <span
                className={`h-2 w-2 rounded-full ${t.enabled ? 'bg-emerald-400' : 'bg-slate-400'}`}
              />
            </button>
          );
        })}
      </div>

      {/* Section 3: Template Editor & Live Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.4fr_1fr] gap-5 items-start">
        {/* Editor Box */}
        <div className="crm-saas-card p-5">
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
            <h4 className="m-0 text-sm font-bold text-ink">
              {currentTpl.title}
            </h4>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-muted">
              <input
                type="checkbox"
                checked={currentTpl.enabled}
                onChange={(e) => {
                  setTemplates({
                    ...templates,
                    [activeTplKey]: { ...currentTpl, enabled: e.target.checked }
                  });
                }}
                className="h-4 w-4 cursor-pointer rounded border border-solid border-line accent-[var(--accent-color)]"
              />
              Enable Template
            </label>
          </div>

          {/* Quick Insert Variables */}
          <div className="mb-3">
            <span className="mb-1.5 block text-[11px] font-bold uppercase tracking-wide text-muted">
              Insert Variable Tags:
            </span>
            <div className="flex flex-wrap gap-1.5">
              {VARIABLE_TAGS.map(v => (
                <button
                  key={v.tag}
                  type="button"
                  onClick={() => handleInsertTag(v.tag)}
                  title={v.label}
                  className="cursor-pointer rounded-md border border-solid border-line-strong bg-raised px-2 py-0.5 font-mono text-[11px] font-semibold text-ink transition-colors hover:border-accent hover:bg-accent/10 hover:text-accent"
                >
                  +{v.tag}
                </button>
              ))}
            </div>
          </div>

          {/* Textarea */}
          <textarea
            rows={5}
            value={currentTpl.content}
            onChange={(e) => {
              setTemplates({
                ...templates,
                [activeTplKey]: { ...currentTpl, content: e.target.value }
              });
            }}
            placeholder="Write message template..."
            className="crm-saas-input box-border w-full resize-y border border-solid border-line bg-surface px-3 py-2.5 text-sm leading-relaxed text-ink"
          />
          <div className="mt-1.5 text-xs text-muted tabular-nums">
            Character Count: {currentTpl.content?.length || 0}
          </div>
        </div>

        {/* Live Preview Box (WhatsApp Chat Bubble) */}
        <div className="rounded-2xl border border-solid border-line bg-raised p-5">
          <div className="mb-3 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-muted">
            <Eye size={14} className="shrink-0" />
            Live WhatsApp Preview:
          </div>

          <div className="rounded-lg rounded-bl-none border-0 border-l-4 border-solid border-l-emerald-500 bg-surface p-3.5 text-xs leading-relaxed text-ink whitespace-pre-wrap break-words shadow-sm">
            {previewText}
            <div className="mt-1.5 text-right text-[10px] text-muted tabular-nums">
              10:30 AM ✓✓
            </div>
          </div>

          <div className="mt-3.5 rounded-lg border border-solid border-line bg-surface px-3 py-2 text-xs text-muted">
            💡 <strong className="text-ink">Note:</strong> When sent to a real customer, variables like <code className="rounded bg-raised px-1 py-0.5 font-mono text-[11px]">{'{{name}}'}</code> will be dynamically replaced with the customer&apos;s actual details.
          </div>
        </div>
      </div>

      {/* Save Button */}
      <div className="flex justify-end pt-1">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="crm-saas-btn-primary inline-flex cursor-pointer items-center gap-2 border-0 px-7 py-2.5 text-sm disabled:cursor-not-allowed disabled:opacity-70"
        >
          <Save size={16} />
          {saving ? 'Saving...' : 'Save All Templates'}
        </button>
      </div>
    </div>
  );
}
