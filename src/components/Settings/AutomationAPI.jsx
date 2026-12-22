import MasterDataTable from '../MasterAdmin/MasterDataTable';
import React, { useState, useEffect } from 'react';
import { 
  Workflow, 
  Webhook, 
  Code, 
  Copy, 
  CheckCircle, 
  Eye, 
  EyeOff, 
  RefreshCw, 
  ShieldCheck, 
  Save, 
  Globe, 
  Layers, 
  Check, 
  Terminal,
  AlertCircle
} from 'lucide-react';

export default function AutomationAPI() {
  const [origin, setOrigin] = useState('');
  const [apiKey, setApiKey] = useState('sk_crm_live_9b2a8d7e6f5c4b3a2910');
  const [showKey, setShowKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [activeCodeTab, setActiveCodeTab] = useState('curl');
  const [confirmRoll, setConfirmRoll] = useState(false);

  // Ingestion settings
  const [defaultSource, setDefaultSource] = useState('Website Webhook');
  const [defaultStage, setDefaultStage] = useState('1;01>New Stage>New Lead');
  const [dedupePhone, setDedupePhone] = useState(true);
  const [notifyOnLead, setNotifyOnLead] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
      const storedKey = localStorage.getItem('crm_webhook_api_key');
      if (storedKey) setApiKey(storedKey);
      const storedSettings = localStorage.getItem('crm_webhook_settings');
      if (storedSettings) {
        try {
          const parsed = JSON.parse(storedSettings);
          if (parsed.defaultSource) setDefaultSource(parsed.defaultSource);
          if (parsed.defaultStage) setDefaultStage(parsed.defaultStage);
          if (typeof parsed.dedupePhone === 'boolean') setDedupePhone(parsed.dedupePhone);
          if (typeof parsed.notifyOnLead === 'boolean') setNotifyOnLead(parsed.notifyOnLead);
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const webhookEndpoint = `${origin || 'https://crm.newswan.in'}/api/webhooks/leads`;

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(webhookEndpoint);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const handleCopyKey = () => {
    navigator.clipboard.writeText(apiKey);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  const handleRollKey = () => {
    const chars = 'abcdef0123456789';
    let rand = '';
    for (let i = 0; i < 20; i++) {
      rand += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    const newKey = `sk_crm_live_${rand}`;
    setApiKey(newKey);
    localStorage.setItem('crm_webhook_api_key', newKey);
    setConfirmRoll(false);
  };

  const handleSaveSettings = () => {
    setSaving(true);
    const settings = {
      defaultSource,
      defaultStage,
      dedupePhone,
      notifyOnLead
    };
    localStorage.setItem('crm_webhook_settings', JSON.stringify(settings));
    setTimeout(() => {
      setSaving(false);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 2500);
    }, 600);
  };

  const curlCode = `curl -X POST "${webhookEndpoint}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiKey}" \\
  -d '{
    "name": "Rajesh Kumar",
    "phone": "9876543210",
    "email": "rajesh@example.com",
    "company": "Apex Manufacturing Ltd",
    "city": "Ludhiana",
    "source": "${defaultSource}",
    "notes": "Interested in sheet metal components and CNC machining"
  }'`;

  const jsCode = `const response = await fetch("${webhookEndpoint}", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "Authorization": "Bearer ${apiKey}"
  },
  body: JSON.stringify({
    name: "Rajesh Kumar",
    phone: "9876543210",
    email: "rajesh@example.com",
    company: "Apex Manufacturing Ltd",
    city: "Ludhiana",
    source: "${defaultSource}",
    notes: "Interested in sheet metal components and CNC machining"
  })
});

const data = await response.json();
console.log(data);`;

  const jsonCode = `{
  "name": "Rajesh Kumar",
  "phone": "9876543210",
  "email": "rajesh@example.com",
  "company": "Apex Manufacturing Ltd",
  "city": "Ludhiana",
  "state": "Punjab",
  "source": "${defaultSource}",
  "notes": "Interested in sheet metal components and CNC machining"
}`;

  const responseCode = `{
  "success": true,
  "status": "created",
  "message": "Lead created successfully via Inbound Webhook",
  "lead_id": 10428,
  "lead_ref_id": "202610170010428"
}`;

  const getActiveCode = () => {
    if (activeCodeTab === 'curl') return curlCode;
    if (activeCodeTab === 'javascript') return jsCode;
    if (activeCodeTab === 'json') return jsonCode;
    return responseCode;
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(getActiveCode());
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div className="w-full min-w-0 box-border">
      <div className="mb-5 flex justify-between items-start flex-wrap gap-3">
        <div className="min-w-0">
          <h2 className="m-0 flex items-center gap-2 text-lg font-bold text-ink">
            <Workflow size={20} className="text-accent shrink-0" /> Inbound webhooks &amp; API
          </h2>
          <p className="mt-1 mb-0 text-sm text-muted">
            Send leads to CRM from websites, forms, WordPress or Zapier.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-solid border-[var(--spc-view-success-border)] bg-emerald-500/10 px-3.5 py-1.5 text-[0.8rem] font-semibold text-[var(--spc-view-success)]">
          <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
          Webhook Gateway: Active &amp; Listening
        </div>
      </div>

      <div className="flex flex-col gap-5">
        
        {/* Section 1: Inbound Webhook Endpoint & Secret Key */}
        <div className="crm-saas-card p-4 sm:p-5 min-w-0">
          <div className="flex items-center gap-2.5 mb-1.5">
            <Webhook size={20} className="text-accent shrink-0" />
            <h3 className="m-0 text-base font-semibold text-ink">
              Live Inbound Lead Webhook Endpoint
            </h3>
          </div>
          <p className="m-0 mb-5 text-[0.85rem] text-muted leading-relaxed">
            Configure this HTTPS endpoint in your forms, Zapier, or landing page webhooks. All incoming POST requests are parsed and saved straight to your Lead Pool.
          </p>

          <div className="flex flex-col gap-4">
            {/* Endpoint Row */}
            <div>
              <label className="block text-[0.75rem] font-semibold text-muted mb-1.5 uppercase tracking-wider">
                Webhook URL (POST)
              </label>
              <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center">
                <span className="inline-flex items-center justify-center rounded-lg bg-blue-600 px-3 py-2.5 text-[0.75rem] font-bold tracking-wider text-white shrink-0">
                  POST
                </span>
                <div className="flex-1 min-w-0 rounded-xl border border-solid border-line bg-raised px-3.5 py-2.5 font-mono text-[0.85rem] text-ink overflow-x-auto whitespace-nowrap">
                  {webhookEndpoint}
                </div>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className={copiedUrl
                    ? 'inline-flex items-center gap-1.5 rounded-xl border border-solid border-emerald-500 bg-emerald-500 px-4 py-2.5 text-[0.85rem] font-semibold text-white cursor-pointer transition-colors shrink-0'
                    : 'crm-saas-btn-secondary inline-flex items-center gap-1.5 border border-solid px-4 py-2.5 text-[0.85rem] cursor-pointer shrink-0'}
                >
                  {copiedUrl ? <CheckCircle size={16} /> : <Copy size={16} />}
                  {copiedUrl ? 'Copied' : 'Copy Endpoint'}
                </button>
              </div>
            </div>

            {/* Secret API Key Row */}
            <div>
              <label className="block text-[0.75rem] font-semibold text-muted mb-1.5 uppercase tracking-wider">
                Secret Bearer API Key
              </label>
              <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center">
                <div className="flex-1 min-w-0 flex items-center justify-between gap-2 rounded-xl border border-solid border-line bg-raised px-3.5 py-2.5 font-mono text-[0.85rem] text-ink overflow-x-auto">
                  <span className="tabular-nums truncate">{showKey ? apiKey : '••••••••••••••••••••••••••••••••••••••••'}</span>
                  <button
                    type="button"
                    onClick={() => setShowKey(!showKey)}
                    className="border-0 bg-transparent cursor-pointer text-muted hover:text-ink px-1 py-0 flex items-center shrink-0 transition-colors"
                    title={showKey ? 'Hide Secret Key' : 'Reveal Secret Key'}
                  >
                    {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleCopyKey}
                  className={copiedKey
                    ? 'inline-flex items-center gap-1.5 rounded-xl border border-solid border-emerald-500 bg-emerald-500 px-4 py-2.5 text-[0.85rem] font-semibold text-white cursor-pointer transition-colors shrink-0'
                    : 'crm-saas-btn-secondary inline-flex items-center gap-1.5 border border-solid px-4 py-2.5 text-[0.85rem] cursor-pointer shrink-0'}
                >
                  {copiedKey ? <CheckCircle size={16} /> : <Copy size={16} />}
                  {copiedKey ? 'Copied' : 'Copy Key'}
                </button>
                {!confirmRoll ? (
                  <button
                    type="button"
                    onClick={() => setConfirmRoll(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-solid border-[var(--spc-view-danger-border)] bg-transparent hover:bg-rose-500/10 px-4 py-2.5 text-[0.85rem] font-semibold text-[var(--spc-view-danger)] cursor-pointer transition-colors shrink-0"
                  >
                    <RefreshCw size={14} />
                    Roll Key
                  </button>
                ) : (
                  <div className="flex gap-1.5 items-center shrink-0">
                    <button
                      type="button"
                      onClick={handleRollKey}
                      className="rounded-xl border-0 bg-rose-600 hover:bg-rose-700 px-3.5 py-2.5 text-[0.82rem] font-semibold text-white cursor-pointer transition-colors"
                    >
                      Confirm Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRoll(false)}
                      className="crm-saas-btn-secondary border border-solid px-3 py-2.5 text-[0.82rem] text-muted cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Security Notice */}
            <div className="flex items-center gap-2 rounded-xl border border-dashed border-line-strong bg-raised px-3.5 py-2.5 text-[0.8rem] text-muted">
              <ShieldCheck size={16} className="text-[var(--spc-view-success)] shrink-0" />
              <span>
                <strong className="text-ink">Authorization Header:</strong> Include <code className="font-mono text-ink">Authorization: Bearer &lt;API_KEY&gt;</code> or <code className="font-mono text-ink">x-api-key: &lt;API_KEY&gt;</code> in all webhook requests.
              </span>
            </div>
          </div>
        </div>

        {/* Section 2: Developer Integration & Schema */}
        <div className="crm-saas-card p-4 sm:p-5 min-w-0">
          <div className="flex justify-between items-center mb-4 flex-wrap gap-3">
            <div className="flex items-center gap-2.5">
              <Code size={20} className="text-accent shrink-0" />
              <h3 className="m-0 text-base font-semibold text-ink">
                Developer Integration &amp; Payload Spec
              </h3>
            </div>
            
            {/* Code Tabs */}
            <div className="crm-saas-pill-track flex-wrap">
              {[
                { id: 'curl', label: 'cURL' },
                { id: 'javascript', label: 'JavaScript' },
                { id: 'json', label: 'JSON Body' },
                { id: 'response', label: '200 Response' }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveCodeTab(tab.id)}
                  className={activeCodeTab === tab.id
                    ? 'border-0 rounded-lg px-3 py-1.5 text-[0.8rem] font-semibold cursor-pointer bg-surface text-accent shadow-xs transition-all tabular-nums'
                    : 'border-0 rounded-lg px-3 py-1.5 text-[0.8rem] font-semibold cursor-pointer bg-transparent text-muted hover:text-ink transition-all tabular-nums'}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Code Viewer Container */}
          <div className="relative">
            <pre className="m-0 rounded-xl border border-solid border-slate-800 bg-slate-950 p-4 pr-24 font-mono text-[0.84rem] leading-relaxed text-slate-200 overflow-x-auto tabular-nums">
              <code>{getActiveCode()}</code>
            </pre>
            <button
              type="button"
              onClick={handleCopyCode}
              className="absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-lg border border-solid border-white/20 bg-white/10 hover:bg-white/20 px-3 py-1.5 text-[0.75rem] font-semibold text-white cursor-pointer transition-colors"
            >
              {copiedCode ? <Check size={14} /> : <Copy size={14} />}
              {copiedCode ? 'Copied' : 'Copy'}
            </button>
          </div>

          {/* Schema Mapping Table */}
          <div className="mt-5">
            <h4 className="m-0 mb-2.5 text-[0.88rem] font-semibold text-ink">
              Supported Payload Fields
            </h4>
            <MasterDataTable id="ConfigMaster/payload" label="Webhook payload fields" widths={[150, 125, 155, 280]} tiles={false}>
              <table className="w-full border-collapse text-left text-[0.82rem]">
                <thead>
                  <tr className="bg-raised border-b border-solid border-line">
                    <th className="px-3.5 py-2.5 font-semibold text-muted">Field Name</th>
                    <th className="px-3.5 py-2.5 font-semibold text-muted">Type</th>
                    <th className="px-3.5 py-2.5 font-semibold text-muted">Requirement</th>
                    <th className="px-3.5 py-2.5 font-semibold text-muted">Description &amp; Aliases</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-accent">name</td>
                    <td className="px-3.5 py-2.5 text-muted">string</td>
                    <td className="px-3.5 py-2.5 font-semibold text-[var(--spc-view-success)]">Required*</td>
                    <td className="px-3.5 py-2.5 text-ink">Lead full name. Also accepts <code className="font-mono">full_name</code>, <code className="font-mono">contact_name</code>.</td>
                  </tr>
                  <tr className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-accent">phone</td>
                    <td className="px-3.5 py-2.5 text-muted">string</td>
                    <td className="px-3.5 py-2.5 font-semibold text-[var(--spc-view-success)]">Required*</td>
                    <td className="px-3.5 py-2.5 text-ink">10-digit mobile number. Also accepts <code className="font-mono">mobile</code>, <code className="font-mono">contact_number</code>.</td>
                  </tr>
                  <tr className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-accent">email</td>
                    <td className="px-3.5 py-2.5 text-muted">string</td>
                    <td className="px-3.5 py-2.5 text-muted">Optional</td>
                    <td className="px-3.5 py-2.5 text-ink">Valid email address. Also accepts <code className="font-mono">email_address</code>.</td>
                  </tr>
                  <tr className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-accent">company</td>
                    <td className="px-3.5 py-2.5 text-muted">string</td>
                    <td className="px-3.5 py-2.5 text-muted">Optional</td>
                    <td className="px-3.5 py-2.5 text-ink">Company, business, or firm name. Also accepts <code className="font-mono">firm_name</code>.</td>
                  </tr>
                  <tr className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-accent">city</td>
                    <td className="px-3.5 py-2.5 text-muted">string</td>
                    <td className="px-3.5 py-2.5 text-muted">Optional</td>
                    <td className="px-3.5 py-2.5 text-ink">City, town, or district. Also accepts <code className="font-mono">city_name</code>, <code className="font-mono">district</code>.</td>
                  </tr>
                  <tr className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-accent">source</td>
                    <td className="px-3.5 py-2.5 text-muted">string</td>
                    <td className="px-3.5 py-2.5 text-muted">Optional</td>
                    <td className="px-3.5 py-2.5 text-ink">Source label (e.g. Website Form, Google Ads, Zapier). Defaults to setting below.</td>
                  </tr>
                  <tr className="hover:bg-raised/60 transition-colors">
                    <td className="px-3.5 py-2.5 font-mono font-semibold text-accent">notes</td>
                    <td className="px-3.5 py-2.5 text-muted">string</td>
                    <td className="px-3.5 py-2.5 text-muted">Optional</td>
                    <td className="px-3.5 py-2.5 text-ink">Inquiry requirement, message, or notes. Logged automatically as lead notes.</td>
                  </tr>
                </tbody>
              </table>
            </MasterDataTable>
            <div className="mt-2 text-[0.75rem] text-muted">
              * At least one contact identifier (<code className="font-mono">phone</code> or <code className="font-mono">email</code> or <code className="font-mono">name</code>) is required per payload.
            </div>
          </div>
        </div>

        {/* Section 3: Supported No-Code & Form Connectors */}
        <div className="crm-saas-card p-4 sm:p-5 min-w-0">
          <div className="flex items-center gap-2.5 mb-1.5">
            <Layers size={20} className="text-accent shrink-0" />
            <h3 className="m-0 text-base font-semibold text-ink">
              Zero-Code Integration Guides
            </h3>
          </div>
          <p className="m-0 mb-5 text-[0.85rem] text-muted">
            Easily attach this webhook to your existing landing pages or CMS forms without custom programming.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* WordPress / CF7 */}
            <div className="rounded-xl border border-solid border-line bg-raised p-4 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <Globe size={18} className="text-sky-600 shrink-0" />
                <strong className="text-[0.9rem] text-ink">WordPress &amp; Webflow</strong>
              </div>
              <p className="m-0 text-[0.8rem] text-muted leading-relaxed">
                Use WPForms Webhooks or CF7 Webhook plugin. Set Action URL to your Webhook endpoint and add Authorization header.
              </p>
            </div>

            {/* Elementor Forms */}
            <div className="rounded-xl border border-solid border-line bg-raised p-4 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <Workflow size={18} className="text-violet-500 shrink-0" />
                <strong className="text-[0.9rem] text-ink">Elementor Pro Forms</strong>
              </div>
              <p className="m-0 text-[0.8rem] text-muted leading-relaxed">
                In Elementor form settings, select <em>Actions After Submit &gt; Webhook</em>. Paste the Webhook URL and send form fields.
              </p>
            </div>

            {/* Zapier & Make */}
            <div className="rounded-xl border border-solid border-line bg-raised p-4 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <Terminal size={18} className="text-orange-500 shrink-0" />
                <strong className="text-[0.9rem] text-ink">Zapier &amp; Make (Integromat)</strong>
              </div>
              <p className="m-0 text-[0.8rem] text-muted leading-relaxed">
                Create a zap with <em>Webhooks by Zapier &gt; Custom Request (POST)</em>, paste the endpoint, and pass mapped JSON values.
              </p>
            </div>

            {/* Meta Lead Ads */}
            <div className="rounded-xl border border-solid border-line bg-raised p-4 min-w-0">
              <div className="flex items-center gap-2 mb-2">
                <ShieldCheck size={18} className="text-emerald-500 shrink-0" />
                <strong className="text-[0.9rem] text-ink">Meta &amp; Google Ads</strong>
              </div>
              <p className="m-0 text-[0.8rem] text-muted leading-relaxed">
                Bridge your Facebook Instant Forms or Google Lead Extension directly into this webhook via Zapier or Make webhook listener.
              </p>
            </div>
          </div>
        </div>

        {/* Section 4: Webhook Ingestion Configuration & Defaults */}
        <div className="crm-saas-card p-4 sm:p-5 min-w-0">
          <div className="flex items-center gap-2.5 mb-1.5">
            <Save size={20} className="text-accent shrink-0" />
            <h3 className="m-0 text-base font-semibold text-ink">
              Incoming Webhook Defaults &amp; Lead Routing
            </h3>
          </div>
          <p className="m-0 mb-5 text-[0.85rem] text-muted">
            Configure default attributes applied to all leads arriving via this webhook.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-[0.82rem] font-semibold text-muted mb-1.5">
                Default Lead Source
              </label>
              <input
                type="text"
                value={defaultSource}
                onChange={(e) => setDefaultSource(e.target.value)}
                placeholder="e.g. Website Webhook, Landing Page"
                className="crm-saas-input w-full box-border border border-solid bg-raised px-3.5 py-2.5 text-[0.88rem] text-ink"
              />
              <span className="mt-1 block text-[0.75rem] text-muted">
                Used when the payload doesn&apos;t provide a specific <code className="font-mono">source</code>.
              </span>
            </div>

            <div>
              <label className="block text-[0.82rem] font-semibold text-muted mb-1.5">
                Default Pipeline Stage
              </label>
              <select
                value={defaultStage}
                onChange={(e) => setDefaultStage(e.target.value)}
                className="crm-saas-input w-full box-border border border-solid bg-raised px-3.5 py-2.5 text-[0.88rem] text-ink"
              >
                <option value="1;01>New Stage>New Lead">1;01&gt;New Stage&gt;New Lead</option>
                <option value="1;02>New Stage>In Review">1;02&gt;New Stage&gt;In Review</option>
                <option value="2;01>Contacted>Attempted Contact">2;01&gt;Contacted&gt;Attempted Contact</option>
              </select>
              <span className="mt-1 block text-[0.75rem] text-muted">
                Initial status assigned to ingested leads.
              </span>
            </div>
          </div>

          <div className="mt-5 flex flex-col gap-3">
            <label className="flex items-start sm:items-center gap-2.5 text-[0.85rem] text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={dedupePhone}
                onChange={(e) => setDedupePhone(e.target.checked)}
                className="mt-0.5 sm:mt-0 h-4 w-4 shrink-0 cursor-pointer accent-accent border border-solid border-line-strong rounded"
              />
              <span>
                <strong>Smart Deduplication:</strong> If an existing lead matches the phone number, log the new submission into lead notes instead of creating duplicate records.
              </span>
            </label>

            <label className="flex items-start sm:items-center gap-2.5 text-[0.85rem] text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnLead}
                onChange={(e) => setNotifyOnLead(e.target.checked)}
                className="mt-0.5 sm:mt-0 h-4 w-4 shrink-0 cursor-pointer accent-accent border border-solid border-line-strong rounded"
              />
              <span>
                <strong>Instant Alert:</strong> Dispatch immediate dashboard notification to sales desk when an inbound lead is captured.
              </span>
            </label>
          </div>

          <div className="mt-6 flex flex-wrap justify-end items-center gap-4">
            {saveSuccess && (
              <span className="inline-flex items-center gap-1.5 text-[0.85rem] font-semibold text-[var(--spc-view-success)]">
                <CheckCircle size={16} />
                Settings saved successfully!
              </span>
            )}
            <button
              type="button"
              onClick={handleSaveSettings}
              disabled={saving}
              className="crm-saas-btn-primary border-0 inline-flex items-center gap-2 px-6 py-2.5 text-[0.9rem] cursor-pointer disabled:opacity-70 disabled:cursor-not-allowed"
            >
              <Save size={16} />
              {saving ? 'Saving...' : 'Save Configuration'}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
