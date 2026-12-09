/**
 * Unified Multi-Provider Chat + Tool-Calling + Vision Engine
 * Supports OpenAI, Google Gemini (v1beta generateContent), and Anthropic Claude (v1/messages)
 */

function parseDataUrlImage(url) {
  if (typeof url !== 'string') return null;
  const match = url.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/);
  if (!match) return null;
  return {
    mimeType: match[1].toLowerCase(),
    data: match[2].replace(/[\r\n]/g, '')
  };
}

function extractPartsFromContent(content) {
  const texts = [];
  const images = [];

  if (typeof content === 'string') {
    if (content.trim()) texts.push(content);
  } else if (Array.isArray(content)) {
    for (const item of content) {
      if (!item) continue;
      if (item.type === 'text' && item.text) {
        texts.push(item.text);
      } else if (item.type === 'image_url' && item.image_url?.url) {
        const parsed = parseDataUrlImage(item.image_url.url);
        if (parsed) {
          images.push(parsed);
        } else {
          texts.push(`[Image Attachment: ${item.image_url.url}]`);
        }
      }
    }
  } else if (content != null) {
    texts.push(String(content));
  }

  return { text: texts.join('\n'), images };
}

function sanitizeSchemaForGemini(schema) {
  if (!schema || typeof schema !== 'object') {
    return { type: 'object', properties: {} };
  }

  const out = {};
  if (schema.type) out.type = schema.type;
  if (schema.description) out.description = schema.description;
  if (Array.isArray(schema.enum)) out.enum = schema.enum;
  if (Array.isArray(schema.required) && schema.required.length > 0) {
    out.required = schema.required;
  }

  if (schema.type === 'object' || schema.properties) {
    out.type = 'object';
    out.properties = {};
    if (schema.properties && typeof schema.properties === 'object') {
      for (const [k, v] of Object.entries(schema.properties)) {
        out.properties[k] = sanitizeSchemaForGemini(v);
      }
    }
  } else if (schema.type === 'array' || schema.items) {
    out.type = 'array';
    out.items = sanitizeSchemaForGemini(schema.items || { type: 'string' });
  }

  return out;
}

function resolveClaudeModelName(model) {
  const m = String(model || 'claude-3-5-sonnet').trim();
  if (m === 'claude-3-5-sonnet') return 'claude-3-5-sonnet-20241022';
  if (m === 'claude-3-5-haiku') return 'claude-3-5-haiku-20241022';
  return m;
}

async function runOpenAiChat({ resolvedModel, apiKey, systemPrompt, messages, tools, executeToolFn }) {
  const currentMessages = [
    { role: 'system', content: systemPrompt },
    ...messages.map(m => ({
      role: m.role === 'ai' ? 'assistant' : m.role,
      content: m.content
    }))
  ];

  let totalTokensUsed = 0;
  let finalContent = '';

  const isReasoning =
    resolvedModel.startsWith('o1') ||
    resolvedModel.startsWith('o3') ||
    resolvedModel.startsWith('o4') ||
    resolvedModel.includes('thinking');

  for (let turn = 0; turn < 5; turn++) {
    const payload = {
      model: resolvedModel,
      messages: currentMessages
    };

    if (tools.length > 0) {
      payload.tools = tools;
      payload.tool_choice = 'auto';
    }

    if (isReasoning) {
      payload.max_completion_tokens = 2500;
    } else {
      payload.temperature = 0.5;
      payload.max_tokens = 1800;
    }

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const err = new Error(errData.error?.message || `OpenAI API returned status ${res.status}`);
      err.status = res.status;
      throw err;
    }

    const data = await res.json();
    const choice = data.choices?.[0];
    totalTokensUsed += data.usage?.total_tokens || 0;

    if (choice?.finish_reason === 'tool_calls' && Array.isArray(choice.message?.tool_calls) && choice.message.tool_calls.length > 0) {
      currentMessages.push(choice.message);

      const toolMessages = await Promise.all(
        choice.message.tool_calls.map(async (tc) => {
          const result = await executeToolFn(tc.function.name, tc.function.arguments);
          return {
            role: 'tool',
            tool_call_id: tc.id,
            name: tc.function.name,
            content: result
          };
        })
      );
      currentMessages.push(...toolMessages);
      continue;
    }

    finalContent = choice?.message?.content || 'No response generated.';
    break;
  }

  return { content: finalContent, totalTokensUsed };
}

async function runGeminiChat({ resolvedModel, apiKey, systemPrompt, messages, tools, executeToolFn }) {
  const geminiContents = [];

  for (const msg of messages) {
    if (msg.role === 'system') continue;
    const gRole = msg.role === 'assistant' || msg.role === 'ai' ? 'model' : 'user';
    const { text, images } = extractPartsFromContent(msg.content);
    const parts = [];
    if (text.trim()) parts.push({ text });
    for (const img of images) {
      parts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
    }
    if (parts.length === 0) continue;

    const prev = geminiContents[geminiContents.length - 1];
    if (prev && prev.role === gRole) {
      prev.parts.push(...parts);
    } else {
      geminiContents.push({ role: gRole, parts });
    }
  }

  // Gemini requires conversation to start with a user turn
  while (geminiContents.length > 0 && geminiContents[0].role !== 'user') {
    geminiContents.shift();
  }
  if (geminiContents.length === 0) {
    geminiContents.push({ role: 'user', parts: [{ text: 'Hello' }] });
  }

  const geminiTools = tools.length > 0
    ? [{
        functionDeclarations: tools.map(t => ({
          name: t.function.name,
          description: t.function.description,
          parameters: sanitizeSchemaForGemini(t.function.parameters)
        }))
      }]
    : undefined;

  let totalTokensUsed = 0;
  let finalContent = '';

  for (let turn = 0; turn < 5; turn++) {
    const payload = {
      contents: geminiContents,
      generationConfig: {
        temperature: 0.5,
        maxOutputTokens: 2048
      }
    };
    if (systemPrompt) {
      payload.systemInstruction = { parts: [{ text: systemPrompt }] };
    }
    if (geminiTools) {
      payload.tools = geminiTools;
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(resolvedModel)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }
    );

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const err = new Error(errData.error?.message || `Google Gemini API returned status ${res.status}`);
      err.status = res.status;
      throw err;
    }

    const data = await res.json();
    totalTokensUsed += data.usageMetadata?.totalTokenCount || 250;

    const candidateContent = data.candidates?.[0]?.content;
    const parts = candidateContent?.parts || [];
    const fnCalls = parts.filter(p => p.functionCall);

    if (fnCalls.length > 0) {
      // Preserve exact model candidate content (including any thoughtSignature)
      geminiContents.push({
        role: 'model',
        parts
      });

      const fnResponseParts = await Promise.all(
        fnCalls.map(async (p) => {
          const fc = p.functionCall;
          const rawResult = await executeToolFn(fc.name, fc.args || {});
          let parsedObj;
          try {
            const parsed = JSON.parse(rawResult);
            parsedObj = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
              ? parsed
              : { result: parsed };
          } catch (_) {
            parsedObj = { result: String(rawResult) };
          }
          return {
            functionResponse: {
              name: fc.name,
              response: parsedObj
            }
          };
        })
      );

      geminiContents.push({
        role: 'user',
        parts: fnResponseParts
      });
      continue;
    }

    finalContent = parts
      .filter(p => typeof p.text === 'string' && !p.thought)
      .map(p => p.text)
      .join('')
      .trim() || 'No response generated by Gemini.';
    break;
  }

  return { content: finalContent, totalTokensUsed };
}

async function runClaudeChat({ resolvedModel, apiKey, systemPrompt, messages, tools, executeToolFn }) {
  const claudeMessages = [];

  for (const msg of messages) {
    if (msg.role === 'system') continue;
    const cRole = msg.role === 'assistant' || msg.role === 'ai' ? 'assistant' : 'user';
    const { text, images } = extractPartsFromContent(msg.content);
    const blocks = [];

    for (const img of images) {
      blocks.push({
        type: 'image',
        source: {
          type: 'base64',
          media_type: img.mimeType,
          data: img.data
        }
      });
    }
    if (text.trim()) {
      blocks.push({ type: 'text', text });
    }
    if (blocks.length === 0) continue;

    const prev = claudeMessages[claudeMessages.length - 1];
    if (prev && prev.role === cRole) {
      prev.content.push(...blocks);
    } else {
      claudeMessages.push({ role: cRole, content: blocks });
    }
  }

  while (claudeMessages.length > 0 && claudeMessages[0].role !== 'user') {
    claudeMessages.shift();
  }
  if (claudeMessages.length === 0) {
    claudeMessages.push({ role: 'user', content: [{ type: 'text', text: 'Hello' }] });
  }

  const claudeTools = tools.length > 0
    ? tools.map(t => ({
        name: t.function.name,
        description: t.function.description,
        input_schema: t.function.parameters || { type: 'object', properties: {} }
      }))
    : undefined;

  const modelName = resolveClaudeModelName(resolvedModel);
  let totalTokensUsed = 0;
  let finalContent = '';

  for (let turn = 0; turn < 5; turn++) {
    const payload = {
      model: modelName,
      max_tokens: 2048,
      messages: claudeMessages
    };
    if (systemPrompt) payload.system = systemPrompt;
    if (claudeTools) payload.tools = claudeTools;

    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json'
      },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const err = new Error(errData.error?.message || `Anthropic Claude API returned status ${res.status}`);
      err.status = res.status;
      throw err;
    }

    const data = await res.json();
    totalTokensUsed += (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0);

    const blocks = Array.isArray(data.content) ? data.content : [];
    const toolUses = blocks.filter(b => b.type === 'tool_use');

    if (toolUses.length > 0) {
      claudeMessages.push({ role: 'assistant', content: blocks });

      const toolResults = await Promise.all(
        toolUses.map(async (tu) => {
          const rawResult = await executeToolFn(tu.name, tu.input || {});
          return {
            type: 'tool_result',
            tool_use_id: tu.id,
            content: String(rawResult)
          };
        })
      );

      claudeMessages.push({ role: 'user', content: toolResults });
      continue;
    }

    finalContent = blocks
      .filter(b => b.type === 'text' && b.text)
      .map(b => b.text)
      .join('\n')
      .trim() || 'No response generated by Claude.';
    break;
  }

  return { content: finalContent, totalTokensUsed };
}

export async function runProviderChatWithTools({
  provider,
  resolvedModel,
  apiKey,
  systemPrompt,
  messages,
  tools = [],
  executeToolFn
}) {
  if (provider === 'gemini') {
    return runGeminiChat({ resolvedModel, apiKey, systemPrompt, messages, tools, executeToolFn });
  }
  if (provider === 'claude') {
    return runClaudeChat({ resolvedModel, apiKey, systemPrompt, messages, tools, executeToolFn });
  }
  return runOpenAiChat({ resolvedModel, apiKey, systemPrompt, messages, tools, executeToolFn });
}

export function parseVoiceStructuredReply(rawText = '') {
  const cleaned = String(rawText || '').trim();
  const escalateMatch = cleaned.match(/\[\[ESCALATE(?::([^\]]*))?\]\]/i);
  const outcomeMatch = cleaned.match(/\[\[OUTCOME:([A-Za-z0-9 _-]+)\]\]/i);
  const endCallMatch = cleaned.match(/\[\[END_CALL\]\]/i);
  const spokenReply = cleaned
    .replace(/\[\[ESCALATE(?::[^\]]*)?\]\]/gi, '')
    .replace(/\[\[OUTCOME:[^\]]+\]\]/gi, '')
    .replace(/\[\[END_CALL\]\]/gi, '')
    .replace(/[*_`#>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    spokenReply: spokenReply || (endCallMatch
      ? 'Dhanyawad sir, aapka din shubh ho!'
      : 'Maaf kijiye, main aapko abhi humare specialist se connect kar raha hoon.'),
    shouldEscalate: Boolean(escalateMatch),
    escalationReason: escalateMatch?.[1]?.trim() || (escalateMatch ? 'Unanswered or requested transfer' : ''),
    outcomeHint: outcomeMatch?.[1]?.trim() || null,
    shouldHangup: Boolean(endCallMatch),
  };
}

/**
 * Low-latency, concise conversational completion strictly tuned for spoken phone audio.
 */
export async function runVoiceConversationalReply({
  provider = 'openai',
  resolvedModel = 'gpt-4o-mini',
  apiKey,
  systemPrompt,
  conversationHistory = [],
  userUtterance = '',
  maxTokens = 65,
  indiaEndpoint = '',
  onSentence = null,
}) {
  const cleanMsgs = [
    ...conversationHistory.slice(-24).map((m) => ({
      role: m.role === 'ai' || m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.content || '').slice(0, 420),
    })),
    ...(userUtterance ? [{ role: 'user', content: String(userUtterance).slice(0, 420) }] : []),
  ];

  let rawText = '';
  let totalTokensUsed = 0;

  if (provider === 'gemini') {
    const contents = cleanMsgs.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
    const endpoint = indiaEndpoint && indiaEndpoint.startsWith('https://')
      ? indiaEndpoint
      : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(resolvedModel || 'gemini-2.0-flash')}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.3, maxOutputTokens: maxTokens },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error?.message || `Gemini Voice HTTP ${res.status}`);
    }
    const data = await res.json();
    totalTokensUsed = data.usageMetadata?.totalTokenCount || 120;
    rawText = (data.candidates?.[0]?.content?.parts || [])
      .filter((p) => typeof p.text === 'string' && !p.thought)
      .map((p) => p.text)
      .join(' ')
      .trim();
  } else if (provider === 'claude') {
    const modelName = resolveClaudeModelName(resolvedModel);
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        model: modelName,
        max_tokens: maxTokens,
        temperature: 0.3,
        system: systemPrompt,
        messages: cleanMsgs.length ? cleanMsgs : [{ role: 'user', content: 'Hello' }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error?.message || `Claude Voice HTTP ${res.status}`);
    }
    const data = await res.json();
    totalTokensUsed = (data.usage?.input_tokens || 0) + (data.usage?.output_tokens || 0);
    rawText = (data.content || [])
      .filter((b) => b.type === 'text' && b.text)
      .map((b) => b.text)
      .join(' ')
      .trim();
  } else {
    const endpoint = indiaEndpoint && indiaEndpoint.startsWith('https://')
      ? indiaEndpoint
      : 'https://api.openai.com/v1/chat/completions';
    const headers = endpoint.includes('openai.azure.com')
      ? { 'Content-Type': 'application/json', 'api-key': apiKey }
      : { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` };

    const useStream = typeof onSentence === 'function' || endpoint === 'https://api.openai.com/v1/chat/completions';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: resolvedModel || 'gpt-4o-mini',
        temperature: 0.3,
        max_tokens: maxTokens,
        stream: useStream,
        messages: [{ role: 'system', content: systemPrompt }, ...cleanMsgs],
      }),
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      throw new Error(errData.error?.message || `OpenAI Voice HTTP ${res.status}`);
    }

    if (useStream && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let emittedSentenceCount = 0;
      let cursor = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const dataStr = trimmed.slice(5).trim();
          if (dataStr === '[DONE]') continue;
          try {
            const parsed = JSON.parse(dataStr);
            const delta = parsed.choices?.[0]?.delta?.content || '';
            if (delta) {
              rawText += delta;
              if (typeof onSentence === 'function' && emittedSentenceCount === 0) {
                const candidate = rawText.slice(cursor);
                const endMatch = candidate.match(/^([\s\S]{18,}?[।.?!])(?:\s|$)/);
                if (endMatch && !candidate.includes('[[')) {
                  emittedSentenceCount += 1;
                  cursor += endMatch[0].length;
                  Promise.resolve(onSentence(endMatch[1].trim())).catch(() => {});
                }
              }
            }
            if (parsed.usage?.total_tokens) {
              totalTokensUsed = parsed.usage.total_tokens;
            }
          } catch (_) {}
        }
      }
      if (!totalTokensUsed) {
        totalTokensUsed = Math.max(40, Math.ceil((systemPrompt.length + rawText.length) / 4));
      }
    } else {
      const data = await res.json();
      totalTokensUsed = data.usage?.total_tokens || 120;
      rawText = data.choices?.[0]?.message?.content || '';
    }
  }

  return {
    ...parseVoiceStructuredReply(rawText),
    rawText,
    totalTokensUsed,
  };
}
