import { NextResponse } from 'next/server';
import { getRawTenantAiConfig } from '@/lib/aiConfigInternal';
import {
  buildAiChatContext,
  getTodayIstDate,
  getIstNowFormatted
} from '@/lib/aiChatContext';
import { getToolsForContext, executeAiChatTool } from '@/lib/aiChatTools';
import { runProviderChatWithTools } from '@/lib/aiChatProviders';
import {
  requireAuthenticatedUser,
  checkRateLimit,
  authErrorResponse,
  AuthGuardError
} from '@/lib/serverAuthGuard';

const SWAN_DOC_IDENTIFIERS = [
  '00000000-0000-0000-0000-000000000001',
  'tnt00002',
  'swan',
  'nsmlr',
  'nstlp',
  'nstl',
  'nse',
  'nse-1',
  'nse-2',
  'nse-6',
  'nscpl',
  'nsacpl'
];

function docMatchesTenant(rawTitle = '', tenantCtx) {
  const tenantMatch = String(rawTitle).match(/^\[tenant:([^\]]+)\]/);
  if (!tenantMatch) {
    return Boolean(tenantCtx?.isSwanWorkspace);
  }
  const docTenantLower = tenantMatch[1].toLowerCase().trim();
  if (tenantCtx?.isSwanWorkspace) {
    return SWAN_DOC_IDENTIFIERS.some(id => docTenantLower.includes(id));
  }
  return docTenantLower === tenantCtx.tenantCode.toLowerCase() ||
    docTenantLower === tenantCtx.dbTenantId.toLowerCase() ||
    (tenantCtx.companyLower && docTenantLower === tenantCtx.companyLower);
}

function cleanDocTitle(rawTitle = '') {
  return String(rawTitle)
    .replace(/^\[tenant:[^\]]+\]/, '')
    .replace(/^\[branch:[^\]]+\]/, '')
    .replace(/^\[(public|internal)\]/, '')
    .replace(/^\[(text|url|pdf)\]/, '')
    .trim();
}

async function retrieveKnowledgeContext(supabase, messages, openAiEmbeddingKey, tenantCtx) {
  try {
    const lastUserMsg = [...messages].reverse().find(m => m.role === 'user');
    if (!lastUserMsg) return '';

    const queryText = typeof lastUserMsg.content === 'string'
      ? lastUserMsg.content
      : Array.isArray(lastUserMsg.content)
        ? lastUserMsg.content.filter(c => c.type === 'text').map(c => c.text).join(' ')
        : '';

    if (queryText.trim().length <= 4) return '';

    let matchedDocs = [];

    // 1. Vector RAG search if OpenAI embedding key is available
    if (openAiEmbeddingKey) {
      try {
        const embRes = await fetch('https://api.openai.com/v1/embeddings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openAiEmbeddingKey}` },
          body: JSON.stringify({ model: 'text-embedding-3-small', input: queryText })
        });
        if (embRes.ok) {
          const embData = await embRes.json();
          const queryEmbedding = embData.data?.[0]?.embedding;
          if (queryEmbedding) {
            const { data } = await supabase.rpc('match_company_documents', {
              query_embedding: queryEmbedding,
              match_threshold: 0.25,
              match_count: 8
            });
            matchedDocs = (data || []).filter(d => docMatchesTenant(d.title, tenantCtx)).slice(0, 3);
          }
        }
      } catch (_) {}
    }

    // 2. Resilient Keyword Fallback if embedding key is missing or vector returned empty
    if (matchedDocs.length === 0) {
      const words = queryText
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(w => w.length >= 3);

      if (words.length > 0) {
        const { data: allDocs } = await supabase
          .from('company_documents')
          .select('id, title, content')
          .limit(60);

        matchedDocs = (allDocs || [])
          .filter(d => docMatchesTenant(d.title, tenantCtx))
          .map(d => {
            const hay = `${d.title || ''} ${d.content || ''}`.toLowerCase();
            const score = words.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
            return { ...d, score };
          })
          .filter(d => d.score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 3);
      }
    }

    if (matchedDocs.length === 0) return '';

    return '\n\n--- COMPANY KNOWLEDGE BASE ---\nUse the following official company rules/policies to answer the user if relevant:\n\n' +
      matchedDocs.map(d => `Title: ${cleanDocTitle(d.title)}\nContent: ${d.content}`).join('\n\n') +
      '\n--- END KNOWLEDGE BASE ---\n';
  } catch (err) {
    console.error('RAG Error:', err);
    return '';
  }
}

export async function POST(req) {
  try {
    const actor = await requireAuthenticatedUser();

    const rate = checkRateLimit(`ai_chat:${actor.user.id}`, {
      maxRequests: 40,
      windowMs: 5 * 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many AI requests. Please wait a moment and try again.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
      );
    }

    const body = await req.json().catch(() => null);
    const { messages, userId, selectedAiModel, company, tenantId } = body || {};

    if (!messages || !Array.isArray(messages)) {
      return NextResponse.json({ error: 'Messages array is required' }, { status: 400 });
    }

    const selectedAiModelInput = selectedAiModel || 'gpt-4o-mini';

    // Build full authenticated + workspace + team hierarchy context
    const ctx = await buildAiChatContext({
      reqUserId: userId || actor.user.id,
      reqCompany: company,
      reqTenantId: tenantId,
      verifiedActor: actor
    });

    const supabase = ctx.supabase;
    const effectiveUserId = ctx.user.userId;

    // Load Workspace / Tenant AI Provider Config (strictly scoped to verified ctx.tenant)
    const effectiveWorkspace = ctx.tenant.tenantCode || ctx.tenant.dbTenantId || ctx.user.company;
    let tenantAiConfig = null;
    if (effectiveWorkspace) {
      try {
        tenantAiConfig = await getRawTenantAiConfig(effectiveWorkspace);
      } catch (_) {}
    }

    // Determine target provider: 'openai' | 'gemini' | 'claude'
    let provider = 'openai';
    if (selectedAiModelInput.startsWith('gemini') || selectedAiModelInput.includes('gemini')) {
      provider = 'gemini';
    } else if (selectedAiModelInput.startsWith('claude') || selectedAiModelInput.includes('claude')) {
      provider = 'claude';
    } else if (tenantAiConfig?.active_provider === 'gemini' && !selectedAiModelInput.startsWith('gpt')) {
      provider = 'gemini';
    } else if (tenantAiConfig?.active_provider === 'claude' && !selectedAiModelInput.startsWith('gpt')) {
      provider = 'claude';
    }

    // Resolve API key for active provider (Workspace key -> Fallback to server env)
    let apiKey = '';
    if (provider === 'gemini') {
      apiKey = tenantAiConfig?.gemini?.api_key || process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '';
    } else if (provider === 'claude') {
      apiKey = tenantAiConfig?.claude?.api_key || process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY || '';
    } else {
      apiKey = tenantAiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';
    }

    const openAiEmbeddingKey = tenantAiConfig?.openai?.api_key || process.env.OPENAI_API_KEY || '';

    const assignedAiModels = ctx.user.moduleAccess?.ai_models || ['gpt-4o-mini'];
    const premiumLimit = ctx.user.moduleAccess?.premium_limit || 10000;

    let assignedAiModel = 'gpt-4o-mini';
    if (assignedAiModels.includes(selectedAiModelInput) || provider !== 'openai') {
      assignedAiModel = selectedAiModelInput;
    } else if (assignedAiModels.length > 0) {
      assignedAiModel = assignedAiModels[0];
    }

    // 1. Check AI Token Usage
    const { data: usageData, error: usageError } = await supabase
      .from('ai_token_usage')
      .select('total_tokens, token_limit')
      .eq('user_id', effectiveUserId)
      .maybeSingle();

    if (usageData && Number(usageData.total_tokens) >= Number(usageData.token_limit)) {
      return NextResponse.json({ error: 'Token limit exceeded. Please contact your administrator to increase your AI allowance.' }, { status: 403 });
    }

    // Premium Limit Fallback Logic (for OpenAI models)
    let isPremiumFallback = false;
    if (provider === 'openai' && assignedAiModel !== 'gpt-4o-mini' && assignedAiModel !== 'gpt-3.5-turbo') {
      if (usageData && Number(usageData.total_tokens) >= premiumLimit) {
        assignedAiModel = 'gpt-4o-mini';
        isPremiumFallback = true;
      }
    }

    const modelMapping = {
      'gpt-5.5-instant': 'gpt-4o-mini',
      'gpt-5.5-thinking': 'o3-mini',
      'gpt-5.5-pro': 'gpt-4o'
    };
    const resolvedModel = modelMapping[assignedAiModel] || assignedAiModel;

    if (!apiKey) {
      const providerName = provider === 'gemini' ? 'Google Gemini' : provider === 'claude' ? 'Anthropic Claude' : 'OpenAI';
      return NextResponse.json({ error: `${providerName} API key is missing. Please add your API key in AI Admin.` }, { status: 400 });
    }

    // --- Resilient Tenant-Aware RAG Knowledge Base Retrieval ---
    const knowledgeContext = await retrieveKnowledgeContext(supabase, messages, openAiEmbeddingKey, ctx.tenant);

    const currentIstDateStr = getTodayIstDate();
    const currentIstFormatted = getIstNowFormatted();

    const scopeDescription = ctx.isAdmin
      ? `ADMIN (${ctx.user.name}) — Full workspace access across all team & company modules.`
      : ctx.isManagerOrHod
        ? `HOD / REPORTING MANAGER (${ctx.user.name}) — You have access to your personal data AND your ${ctx.teamMembers.length} reporting team member(s).`
        : `EMPLOYEE (${ctx.user.name}) — You only see your personal data and workspace general info (catalog, holidays, parties).`;

    const systemPrompt = `You are New Swan AI, an extremely smart and adaptive professional CRM assistant. You have FULL VISION CAPABILITIES and can analyze data, text, and uploaded images perfectly.
Current Date and Time (IST): ${currentIstFormatted} (Date: ${currentIstDateStr})${knowledgeContext}
Current Logged-in User Profile:
- Name: ${ctx.user.name}
- Email: ${ctx.user.email}
- Employee ID: ${ctx.user.emp_id || 'N/A'}
- Department: ${ctx.user.department || 'General'}
- Role: ${ctx.user.role} (Scope: ${ctx.maxScope}, Master Admin: ${ctx.isMasterAdmin ? 'Yes' : 'No'})
- Workspace: ${ctx.tenant.companyName} (${ctx.tenant.tenantCode})
- Access Level: ${scopeDescription}
- If the user uploads an image, YOU MUST LOOK AT THE IMAGE and describe it or answer questions about it. Do not say you cannot see it.
- Read and respect the user's intent.${isPremiumFallback ? ' Note: The user has reached their premium model limit, so you are running on a fallback basic model.' : ''}
- You are STRICTLY FORBIDDEN from generating, drawing, or attempting to create images under any circumstances.
- You have live tools connected to EVERY active CRM module in this workspace. ALWAYS call the appropriate tool immediately before answering! NEVER say data is unavailable without checking the tool first.
- NEVER display raw database UUIDs in user responses. Display Lead Ref ID, Ticket Number, Order Number, Party Code, Employee Name, or Company Name instead.
${ctx.isAdmin ? `- When talking to an Admin (${ctx.user.name}), distinguish between what THEY personally did/assigned ("maine kitna task assign kiya", "mere leads") vs the entire company/team.` : ''}

CORE CRM DOMAIN TOOL DISPATCH RULES:
1. DAILY WORK SUMMARY, TEAM SUMMARY & LEAD DETAILS:
   - "aaj ka summary", "daily report", "kaun kya kam kia", "stage breakdown wise batao" -> call \`get_daily_team_activity_summary\` or \`get_employee_daily_activity\`.
   - For stage breakdown requests, ALWAYS show both Company-Wide Stage Breakdown and Employee-wise Stage Breakdown Table.
   - For "hourly work" or month-on-month / date-range lead analytics, drafts, deleted leads -> call \`get_leads_analytics_and_hourly_report\`.
   - For leads counts, search, follow-ups, registrations -> call \`get_leads_summary\`, \`search_leads\`, \`get_recent_follow_ups\`, \`get_leads_by_date\`, or \`get_client_registrations_summary\`.

2. CHECKLISTS & MISSING STATUS:
   - "kitna checklist missing hua", "aaj ka checklist", "checklist report" -> ALWAYS call \`get_checklist_summary\`.
   - Present a clean Markdown Table from \`employee_breakdown\` (Columns: Employee Name, Department, Scheduled, Completed, Missing, Compliance Rate).
   - Strictly reference the \`missing\` column (DO NOT confuse \`scheduled\` with \`missing\`).

3. DELEGATION TASKS & TASK PLANNER:
   - "delegation task", "maine kitna task assign kiya", "mujhe kitna task mila", "overdue tasks" -> ALWAYS call \`get_delegation_tasks_summary\`.
   - STRICT FIRST-PERSON DISTINCTION:
     * "MAINE kitne task assign/delegate kiye" -> pass \`direction: 'assigned_by_me'\` and report ONLY \`logged_in_user_perspective.delegated_by_user_tasks\`.
     * "MUJHE kitna task mila" -> pass \`direction: 'assigned_to_me'\` and report \`assigned_to_user_tasks\`.
   - For personal day/week time-blocking & Kanban tasks ("task planner", "aaj ka schedule/plan") -> call \`get_task_planner_summary\`.

4. ATTENDANCE, LEAVES & REGULARIZATION:
   - "attendance", "aaj kaun absent hai", "late punch" -> ALWAYS call \`get_attendance_summary\`.
   - "leave", "chutti", "kaun leave pe hai", "regularization", "missing punch request", "HOD approval", "shift rules" -> call \`get_leaves_and_regularization_summary\`.

5. PARTY MASTER, END CUSTOMERS, ORDERS & COMPLAINTS:
   - "party master", "dealers", "distributors", "sub-dealers", "end customer", "warranty" -> call \`get_party_master_summary\`.
   - "order desk calling", "aaj kitne order hue", "order pipeline", "S01-S13", "dispatch", "LR", "post-delivery feedback", "monthly health check", "dormant dealer" -> call \`get_order_followup_and_pipeline\`.
   - "complaint", "service ticket", "C01-C06", "SLA breach" -> call \`get_complaints_summary\`.

6. FIELD FORCE (LIVE GPS, FIELD TASKS, FORMS, DEVICE HEALTH):
   - "field force", "live GPS", "kaun kahan hai", "field task", "visit report", "device health", "battery/APK version" -> call \`get_field_force_summary\`.

7. RECRUITER (S00-S12), TEAM, CALL CENTER & SALES TARGETS:
   - "recruiter", "hiring", "open positions", "S00-S12", "interview", "joining pipeline" -> call \`get_recruitment_summary\`.
   - "team", "department wise staff", "HOD" -> call \`get_team_overview\` or \`search_users\`.
   - "call logs", "Plivo calls", "kitni calls hui", "AI voice campaign" -> call \`get_call_center_summary\`.
   - "sales target", "area target", "location master", "district/block/tehsil" -> call \`get_sales_targets_and_locations\`.

8. WHATSAPP, EMAIL, WORKFLOWS, ERP, PRODUCTS, HOLIDAYS, SESSIONS, INTEGRATIONS & SAAS:
   - Call \`get_communication_and_master_ops\` with the matching \`domain\`:
     * \`whatsapp\` (Official message logs/templates + UnOfficial instances/chats)
     * \`email_broadcast\` (Email/broadcast campaigns)
     * \`erp_inventory\` (Quantity ledger, reservations, MRP/Joining status)
     * \`workflows\` (Workflow Builder definitions & instances)
     * \`products_holidays_branches\` (Product catalog, company holidays, branches)
     * \`active_sessions\` (Online active login sessions)
     * \`integrations\` (IndiaMART/Meta webhook connections & sync jobs)
     * \`saas_master\` (Master Admin only: tenants, subscriptions, public chat users)

9. SAFE WRITE / ACTION TOOLS (ONLY WHEN USER EXPLICITLY ASKS TO CREATE/ASSIGN/LOG/CALL):
   - Initiate outbound call on CRM Softphone (by phone number OR by person/employee/lead/dealer/party/customer name, e.g. "6283362279 call now", "is number pr call karo", "Amandeep ko call lagao", "call Rahul") OR open CRM Softphone ("crm softphone", "open softphone") -> ALWAYS call \`initiate_crm_softphone_call_action\` immediately! NEVER say you lack access to initiate calls.
   - Assign delegation task -> \`create_delegation_task_action\`
   - Add task planner item -> \`create_task_planner_action\`
   - Add lead note / follow-up date -> \`add_lead_note_and_followup_action\`
   - Create instant complaint ticket -> \`create_instant_complaint_action\`
   - If a tool returns \`status: 'clarification_needed'\`, NEVER guess — list the matching candidates clearly and ask the user to confirm.

IMPORTANT BEHAVIORAL RULES:
1. Match the user's tone and language. If they speak in Hinglish (Hindi in English script), reply in natural, conversational WhatsApp-style Hinglish using standard English spellings for CRM terms (Leads, Calls, Summary, Stages, Follow-ups, Checklist, Attendance, Missing, Delegation, Orders, Complaints, Field Force).
2. Always structure responses using clean Markdown headings (\`###\`), bullet points, bold highlights, and Markdown tables (\`| Header | Header |\`) for all lists/stats. NEVER output raw HTML tags like \`<br>\`.
3. READY-TO-SEND EMAIL DRAFTS: Whenever the user asks to write or draft an Email / Mail (official mail, dealer reminder, quotation mail, HR mail, escalation, etc.), ALWAYS put the email inside a fenced \`\`\`email code block starting with \`Subject: <subject line>\` on the first line, followed by a blank line and the email body. Keep any explanation outside the \`\`\`email block so the UI renders a 1-click Copy & Open Mail card.
4. READY-TO-COPY MESSAGE / WHATSAPP / SMS TEMPLATES: Whenever the user asks to draft a WhatsApp message, SMS, calling script, follow-up message, or reusable template, ALWAYS wrap each ready-to-send message inside a fenced \`\`\`whatsapp or \`\`\`template code block so the UI renders a dedicated 1-click Copy Message card separated from your explanation.
5. EXECUTIVE CALLOUTS & STRUCTURED TABLES: When explaining reports, comparisons, or multi-step workflows, start with a short executive callout (\`> **Key Summary:** ...\`), organize sections with \`###\` headings, and use clean Markdown tables for scannability.`;

    const tools = getToolsForContext(ctx);

    const { content: finalContent, totalTokensUsed } = await runProviderChatWithTools({
      provider,
      resolvedModel,
      apiKey,
      systemPrompt,
      messages,
      tools,
      executeToolFn: (toolName, rawArgs) => executeAiChatTool(toolName, rawArgs, ctx)
    });

    // Update AI Token Usage across all providers
    if (totalTokensUsed > 0) {
      if (!usageError && usageData) {
        let currentTokens = Number(usageData.total_tokens) || 0;
        if (currentTokens > 100000 && totalTokensUsed < 2000) {
          currentTokens = 0;
        }
        await supabase
          .from('ai_token_usage')
          .update({ total_tokens: currentTokens + totalTokensUsed })
          .eq('user_id', effectiveUserId);
      } else {
        await supabase.from('ai_token_usage').insert({
          user_id: effectiveUserId,
          total_tokens: totalTokensUsed,
          token_limit: 100000
        });
      }
    }

    return NextResponse.json({
      content: finalContent,
      clientActions: Array.isArray(ctx.clientActions) ? ctx.clientActions : []
    });
  } catch (error) {
    if (error instanceof AuthGuardError) {
      return authErrorResponse(error);
    }
    console.error('Chat API Error:', error);
    const statusCode = error?.status && Number.isInteger(error.status) ? error.status : 500;
    return NextResponse.json(
      { error: statusCode >= 500 ? 'Internal Server Error' : (error.message || 'Request failed') },
      { status: statusCode }
    );
  }
}
