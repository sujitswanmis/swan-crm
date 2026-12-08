import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { checkRateLimit } from '@/lib/serverAuthGuard';
import { resolveAiTenantContext } from '@/lib/aiChatContext';
import { retrieveAuthorizedKnowledge } from '@/lib/aiKnowledgeEngine';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

const MAX_PUBLIC_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 2000;

function extractClientIp(req) {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.headers.get('x-real-ip')?.trim() || 'unknown';
}

export async function POST(req) {
  try {
    const clientIp = extractClientIp(req);
    const rate = checkRateLimit(`public_chat:${clientIp}`, {
      maxRequests: 15,
      windowMs: 10 * 60_000,
    });
    if (!rate.allowed) {
      return NextResponse.json(
        { error: 'Too many requests. Please try again later.' },
        {
          status: 429,
          headers: { 'Retry-After': String(rate.retryAfterSec) },
        }
      );
    }

    const body = await req.json().catch(() => null);
    const messages = body?.messages;

    if (!messages || !Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json({ error: 'Messages array is required' }, { status: 400 });
    }
    if (messages.length > MAX_PUBLIC_MESSAGES) {
      return NextResponse.json(
        { error: `Conversation history exceeds limit of ${MAX_PUBLIC_MESSAGES} messages` },
        { status: 400 }
      );
    }

    const sanitizedMessages = messages
      .filter((m) => m && typeof m === 'object' && (m.role === 'user' || m.role === 'assistant' || m.role === 'ai'))
      .map((m) => {
        const rawContent = typeof m.content === 'string'
          ? m.content
          : Array.isArray(m.content)
            ? m.content.filter((c) => c?.type === 'text').map((c) => String(c.text || '')).join(' ')
            : '';
        return {
          role: m.role === 'ai' ? 'assistant' : m.role,
          content: rawContent.slice(0, MAX_MESSAGE_CHARS).trim(),
        };
      })
      .filter((m) => m.content.length > 0);

    if (sanitizedMessages.length === 0) {
      return NextResponse.json({ error: 'At least one valid user or assistant message is required' }, { status: 400 });
    }

    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: 'Chat service is currently unavailable' }, { status: 500 });
    }

    // --- Shared RAG Knowledge Base Retrieval (Customer Chatbot / Public Only) ---
    let knowledgeContext = "";
    try {
      const lastUserMsg = [...sanitizedMessages].reverse().find(m => m.role === 'user');
      if (lastUserMsg) {
        const queryText = lastUserMsg.content;
        if (queryText.trim().length > 4) {
          const tenantCtx = await resolveAiTenantContext(
            supabase,
            body?.tenantId || body?.company || 'TNT00002'
          );
          const rag = await retrieveAuthorizedKnowledge({
            supabase,
            query: queryText,
            tenant: tenantCtx,
            branch: body?.branch || 'all',
            channel: 'customer_chatbot',
            openAiEmbeddingKey: apiKey,
            maxChunks: 3,
            maxCharsPerChunk: 1200,
            forVoice: false,
          });
          knowledgeContext = rag.contextPrompt || "";
        }
      }
    } catch (err) {
      console.error('RAG Error:', err);
    }

    const systemPrompt = `You are the Public AI Assistant for New Swan. You are extremely helpful, friendly, and professional. 
Current Date and Time (IST): ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}${knowledgeContext}
- Use the provided company knowledge base to answer questions about New Swan's products, services, company details, etc.
- You do NOT have access to CRM internal tools or databases (like leads, users, sales activity) to preserve security.
- Keep your answers clear, concise, and focused on helping customers learn about Swan.
- Always write responses using advanced, beautiful Markdown formatting:
  * Use clear headings (### or ####) for separate sections.
  * Use bullet points or numbered lists for lists/points.
  * Use bold text for emphasis.
  * Use Markdown tables (| Header | Header |) for stats, lists, comparisons.
  * Keep layout clean, readable, and easy to scan. NEVER use raw HTML tags.`;

    const currentMessages = [
      { role: 'system', content: systemPrompt },
      ...sanitizedMessages
    ];

    const payload = {
      model: 'gpt-4o-mini',
      messages: currentMessages,
      temperature: 0.7,
      max_tokens: 1000
    };

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify(payload)
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('OpenAI API Error:', response.status, errorData);
      return NextResponse.json(
        { error: 'Unable to generate a response right now. Please try again.' },
        { status: response.status >= 500 ? 502 : response.status }
      );
    }

    const data = await response.json();
    const finalContent = data.choices[0].message.content;

    return NextResponse.json({ content: finalContent });

  } catch (error) {
    console.error('Public Chat API Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
