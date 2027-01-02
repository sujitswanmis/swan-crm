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
  const apiKeyPlaceholder = '<CRM_WEBHOOK_API_KEY>';
  const [envStatus, setEnvStatus] = useState({ loading: true, webhookConfigured: null, cronConfigured: null });
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [activeCodeTab, setActiveCodeTab] = useState('curl');

  // Server-enforced reference defaults (matches /api/webhooks/leads/route.js)
  const defaultSource = 'Website Webhook';
  const defaultStage = '1;01>New Stage>New Lead';

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setOrigin(window.location.origin);
    }
    let mounted = true;
    fetch('/api/system/health', { cache: 'no-store', credentials: 'same-origin' })
      .then((r) => r.json())
      .then((json) => {
        if (!mounted) return;
        setEnvStatus({
          loading: false,
          webhookConfigured: typeof json?.env?.webhookApiKeyConfigured === 'boolean' ? json.env.webhookApiKeyConfigured : null,
          cronConfigured: typeof json?.env?.cronSecretConfigured === 'boolean' ? json.env.cronSecretConfigured : null,
        });
      })
      .catch(() => {
        if (mounted) setEnvStatus({ loading: false, webhookConfigured: null, cronConfigured: null });
      });
    return () => {
      mounted = false;
    };
  }, []);

  const webhookEndpoint = `${origin || 'https://crm.newswan.in'}/api/webhooks/leads`;

  const handleCopyUrl = () => {
    navigator.clipboard.writeText(webhookEndpoint);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  const curlCode = `curl -X POST "${webhookEndpoint}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ${apiKeyPlaceholder}" \\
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
    "Authorization": "Bearer ${apiKeyPlaceholder}"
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
        <div
          className={`inline-flex items-center gap-2 rounded-full border border-solid px-3.5 py-1.5 text-[0.8rem] font-semibold ${
            envStatus.webhookConfigured === true
              ? 'border-[var(--spc-view-success-border)] bg-emerald-500/10 text-[var(--spc-view-success)]'
              : envStatus.webhookConfigured === false
              ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
              : 'border-line bg-raised text-muted'
          }`}
        >
          <span
            className={`inline-block h-2 w-2 rounded-full shrink-0 ${
              envStatus.webhookConfigured === true
                ? 'bg-emerald-500'
                : envStatus.webhookConfigured === false
                ? 'bg-amber-500'
                : 'bg-slate-400'
            }`}
          />
          {envStatus.loading
            ? 'Checking Server Env...'
            : envStatus.webhookConfigured === true
            ? 'Server Env Ready: CRM_WEBHOOK_API_KEY Set'
            : envStatus.webhookConfigured === false
            ? 'Missing Server Env: CRM_WEBHOOK_API_KEY'
            : 'Webhook Gateway Active (Env Unknown)'}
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

            {/* Secret API Key Row — Truthful Server Env Governance */}
            <div>
              <label className="block text-[0.75rem] font-semibold text-muted mb-1.5 uppercase tracking-wider">
                Authentication Secret (Managed on Server Environment)
              </label>
              <div className={`rounded-xl border border-solid px-3.5 py-3 text-[0.83rem] flex flex-wrap items-center justify-between gap-2 ${
                envStatus.webhookConfigured === true
                  ? 'border-emerald-500/35 bg-emerald-500/[0.08] text-emerald-800 dark:text-emerald-200'
                  : envStatus.webhookConfigured === false
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                  : 'border-line bg-raised text-muted'
              }`}>
                <div className="flex items-center gap-2 min-w-0">
                  {envStatus.webhookConfigured === true ? (
                    <ShieldCheck size={16} className="shrink-0" />
                  ) : (
                    <AlertCircle size={16} className="shrink-0" />
                  )}
                  <span>
                    <strong className="font-mono">CRM_WEBHOOK_API_KEY</strong>:{' '}
                    {envStatus.loading
                      ? 'Checking server configuration...'
                      : envStatus.webhookConfigured === true
                      ? 'Configured on server (value hidden for security).'
                      : envStatus.webhookConfigured === false
                      ? 'Not configured — endpoint returns HTTP 503 until set in deployment env vars.'
                      : 'Could not verify env flag right now.'}
                  </span>
                </div>
                {envStatus.cronConfigured !== null && (
                  <span className="text-[0.75rem] font-semibold rounded-full bg-surface border border-solid border-line px-2.5 py-0.5 text-ink shrink-0">
                    CRON_SECRET: {envStatus.cronConfigured ? 'Set' : 'Missing'}
                  </span>
                )}
              </div>
              <p className="m-0 mt-1.5 text-[0.76rem] text-muted leading-relaxed">
                For security, API keys are never generated or stored in browser <code className="font-mono">localStorage</code>. Rotate <code className="font-mono text-ink">CRM_WEBHOOK_API_KEY</code> directly in your hosting environment variables and redeploy.
              </p>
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

        {/* Section 4: Active Server-Side Behavior (Read-Only Reference) */}
        <div className="crm-saas-card p-4 sm:p-5 min-w-0">
          <div className="flex items-center gap-2.5 mb-1.5">
            <ShieldCheck size={20} className="text-accent shrink-0" />
            <h3 className="m-0 text-base font-semibold text-ink">
              Active Server Ingestion Behavior (Read-Only)
            </h3>
          </div>
          <p className="m-0 mb-4 text-[0.85rem] text-muted">
            Current defaults enforced directly by <code className="font-mono text-ink">/api/webhooks/leads</code> on the server.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-[0.82rem]">
            <div className="rounded-xl border border-solid border-line bg-raised/60 p-3">
              <div className="text-[0.7rem] font-bold uppercase tracking-wider text-muted">Default Source</div>
              <div className="mt-1 font-semibold text-ink">{defaultSource}</div>
            </div>
            <div className="rounded-xl border border-solid border-line bg-raised/60 p-3">
              <div className="text-[0.7rem] font-bold uppercase tracking-wider text-muted">Default Stage</div>
              <div className="mt-1 font-semibold text-ink">{defaultStage}</div>
            </div>
            <div className="rounded-xl border border-solid border-line bg-raised/60 p-3">
              <div className="text-[0.7rem] font-bold uppercase tracking-wider text-muted">Phone Deduplication</div>
              <div className="mt-1 font-semibold text-emerald-700 dark:text-emerald-300">Enabled (Logs Note)</div>
            </div>
            <div className="rounded-xl border border-solid border-line bg-raised/60 p-3">
              <div className="text-[0.7rem] font-bold uppercase tracking-wider text-muted">Rate Limit</div>
              <div className="mt-1 font-semibold text-ink">60 req / min / IP</div>
            </div>
          </div>

          <div className="mt-4 flex items-start gap-2 rounded-xl border border-dashed border-line-strong bg-raised px-3.5 py-2.5 text-[0.78rem] text-muted">
            <AlertCircle size={15} className="text-accent shrink-0 mt-0.5" />
            <span>
              Dynamic DB-backed custom defaults and multi-key rotation are planned for a future update. Until then, browser-only overrides have been removed so this page matches actual server behavior.
            </span>
          </div>
        </div>

      </div>
    </div>
  );
}
