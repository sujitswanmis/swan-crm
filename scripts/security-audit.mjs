import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const errors = [];

function logPass(label, detail = '') {
  console.log(`[PASS] ${label}${detail ? ` — ${detail}` : ''}`);
}

function logFail(label, detail = '') {
  console.error(`[FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
  errors.push(`${label}: ${detail}`);
}

// 1. Server Actions Auth Coverage
function checkServerActionsAuth() {
  const actionsDir = path.join(ROOT, 'src', 'app', 'actions');
  const publicAllowlist = new Set(['loginOtp.js', 'portfolioInquiry.js']);
  const authPattern = /(serverAuthGuard|auth\.getUser\s*\(|requireSessionAccess|requireMasterIntegrationAccess|requireSaasMaster|requireSaasTenant)/;
  const missing = [];
  let checked = 0;

  if (!fs.existsSync(actionsDir)) {
    logFail('Server Actions Directory', 'src/app/actions directory not found');
    return;
  }

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && /\.(js|mjs|ts)$/.test(entry.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        if (/^[\s\uFEFF]*['"]use server['"]\s*;?/m.test(content)) {
          checked += 1;
          const rel = path.relative(actionsDir, fullPath).replace(/\\/g, '/');
          if (publicAllowlist.has(rel)) continue;
          if (!authPattern.test(content)) {
            missing.push(rel);
          }
        }
      }
    }
  }

  walk(actionsDir);

  if (missing.length > 0) {
    logFail('Server Actions Auth Coverage', `Missing auth guard in: ${missing.join(', ')}`);
  } else {
    logPass('Server Actions Auth Coverage', `${checked} 'use server' file(s) verified`);
  }
}

// 2. Config JSON Secrets Check
function checkConfigJsonSecrets() {
  const configDir = path.join(ROOT, 'src', 'config');
  const secretKeyPattern = /(password|api_token|api_key|bearer_token|secret|private_key)/i;
  const leaked = [];
  let filesChecked = 0;

  if (!fs.existsSync(configDir)) {
    logFail('Config JSON Secrets', 'src/config directory not found');
    return;
  }

  function inspectNode(node, fileName, keyPath = '') {
    if (Array.isArray(node)) {
      node.forEach((item, idx) => inspectNode(item, fileName, `${keyPath}[${idx}]`));
      return;
    }
    if (!node || typeof node !== 'object') return;

    for (const [k, v] of Object.entries(node)) {
      const nextPath = keyPath ? `${keyPath}.${k}` : k;
      if (typeof v === 'string' && secretKeyPattern.test(k)) {
        const trimmed = v.trim();
        const isPlaceholder =
          trimmed === '' ||
          /^\{\{.*\}\}$/.test(trimmed) ||
          /^\$\{.*\}$/.test(trimmed) ||
          /^<.*>$/.test(trimmed) ||
          /^YOUR_[A-Z0-9_]+$/.test(trimmed);
        if (!isPlaceholder) {
          leaked.push(`${fileName}:${nextPath}`);
        }
      } else if (v && typeof v === 'object') {
        inspectNode(v, fileName, nextPath);
      }
    }
  }

  for (const file of fs.readdirSync(configDir)) {
    if (!file.endsWith('.json')) continue;
    filesChecked += 1;
    const fullPath = path.join(configDir, file);
    try {
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      inspectNode(parsed, file);
    } catch (err) {
      leaked.push(`${file} (JSON parse error: ${err.message})`);
    }
  }

  if (leaked.length > 0) {
    logFail('Config JSON Secrets Check', `Non-empty secret(s) detected: ${leaked.join(', ')}`);
  } else {
    logPass('Config JSON Secrets Check', `${filesChecked} JSON file(s) clean`);
  }
}

// 3. HTTP Security Headers Check
function checkSecurityHeaders() {
  const nextConfigPath = path.join(ROOT, 'next.config.mjs');
  if (!fs.existsSync(nextConfigPath)) {
    logFail('Security Headers Check', 'next.config.mjs not found');
    return;
  }
  const content = fs.readFileSync(nextConfigPath, 'utf8');
  const requiredHeaders = [
    'Strict-Transport-Security',
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Referrer-Policy',
    'Permissions-Policy',
    'Content-Security-Policy',
  ];
  const missing = requiredHeaders.filter((h) => !content.includes(h));
  if (missing.length > 0) {
    logFail('Security Headers Check', `Missing header(s) in next.config.mjs: ${missing.join(', ')}`);
  } else {
    logPass('Security Headers Check', `All ${requiredHeaders.length} HTTP security headers configured`);
  }
}

// 4. Critical API Routes Auth Check
function checkCriticalApiRoutes() {
  const criticalRoutes = [
    'src/app/api/chat/route.js',
    'src/app/api/tts/route.js',
    'src/app/api/ai/admin/route.js',
    'src/app/api/ai/settings/route.js',
    'src/app/api/ai/models/route.js',
    'src/app/api/ai/campaigns/route.js',
    'src/app/api/ai/campaign/create/route.js',
    'src/app/api/system/health/route.js',
    'src/app/api/debug-schema/route.js',
    'src/app/api/admin/change-password/route.js',
    'src/app/api/admin/impersonate-token/route.js',
    'src/app/api/plivo/admin/settings/route.js',
    'src/app/api/plivo/admin/numbers/route.js',
    'src/app/api/plivo/controls/kick/route.js',
    'src/app/api/plivo/controls/hangup-conference/route.js',
    'src/app/api/plivo/session-status/route.js',
  ];

  const unguarded = [];
  for (const rel of criticalRoutes) {
    const fullPath = path.join(ROOT, rel);
    if (!fs.existsSync(fullPath)) {
      unguarded.push(`${rel} (missing)`);
      continue;
    }
    const content = fs.readFileSync(fullPath, 'utf8');
    if (!content.includes('serverAuthGuard')) {
      unguarded.push(rel);
    }
  }

  if (unguarded.length > 0) {
    logFail('Critical API Routes Auth Check', `Missing serverAuthGuard in: ${unguarded.join(', ')}`);
  } else {
    logPass('Critical API Routes Auth Check', `${criticalRoutes.length} critical route(s) verified`);
  }
}

// 5. Webhook Bypass & Hardcoded Key Check
function checkWebhookBypassPatterns() {
  const leadWebhookPath = path.join(ROOT, 'src', 'app', 'api', 'webhooks', 'leads', 'route.js');
  if (!fs.existsSync(leadWebhookPath)) {
    logFail('Webhook Bypass Check', 'src/app/api/webhooks/leads/route.js not found');
    return;
  }
  const content = fs.readFileSync(leadWebhookPath, 'utf8');
  if (
    content.includes('sk_crm_live_9b2a8d7e6f5c4b3a2910') ||
    content.includes("startsWith('sk_crm_live_')") ||
    content.includes('startsWith("sk_crm_live_")')
  ) {
    logFail('Webhook Bypass Check', 'Unsafe hardcoded fallback key or prefix bypass found in leads webhook');
  } else if (!content.includes('timingSafeEqual')) {
    logFail('Webhook Bypass Check', 'Missing timingSafeEqual verification in leads webhook');
  } else {
    logPass('Webhook Bypass Check', 'Lead webhook strictly enforces timing-safe CRM_WEBHOOK_API_KEY');
  }
}

console.log('=== CRM Security Audit ===');
checkServerActionsAuth();
checkConfigJsonSecrets();
checkSecurityHeaders();
checkCriticalApiRoutes();
checkWebhookBypassPatterns();

if (errors.length > 0) {
  console.error(`\nSecurity audit failed with ${errors.length} issue(s).`);
  process.exit(1);
}

console.log('\nAll security audit checks passed.');
process.exit(0);
