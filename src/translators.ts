import {
  CanonicalChatRequest,
  CanonicalChatResponse,
  CanonicalContentPart,
  CanonicalMessage,
  CanonicalStreamChunk,
} from './types';
import { safeJsonParse } from './security';

export interface UpstreamHttpRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

// ---------------------------------------------------------------------------
// SSE helper
// ---------------------------------------------------------------------------

export async function* parseSseStream(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<{ event?: string; data: string }> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEvent: string | undefined;
  let dataLines: string[] = [];

  try {
    while (true) {
      if (signal?.aborted) {
        break;
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        if (line === '') {
          if (dataLines.length > 0) {
            yield { event: currentEvent, data: dataLines.join('\n') };
            dataLines = [];
            currentEvent = undefined;
          }
          continue;
        }
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) {
          currentEvent = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
    }

    if (dataLines.length > 0) {
      yield { event: currentEvent, data: dataLines.join('\n') };
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
}

function joinTextParts(parts: CanonicalContentPart[]): string {
  return parts
    .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
    .map((p) => p.text)
    .join('');
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

// ---------------------------------------------------------------------------
// OpenAI Chat Completions Translator
// ---------------------------------------------------------------------------

export function buildOpenAiRequest(
  baseUrl: string,
  modelId: string,
  apiKey: string,
  extraHeaders: Record<string, string>,
  req: CanonicalChatRequest,
  systemPrompt?: string
): UpstreamHttpRequest {
  const base = normalizeBaseUrl(baseUrl);
  const url = base.endsWith('/chat/completions') ? base : `${base}/chat/completions`;

  const messages: Array<Record<string, unknown>> = [];
  if (systemPrompt?.trim()) {
    messages.push({ role: 'system', content: systemPrompt.trim() });
  }

  for (const msg of req.messages) {
    if (msg.role === 'system') {
      messages.push({ role: 'system', content: joinTextParts(msg.parts) });
      continue;
    }

    if (msg.role === 'tool') {
      const toolResults = msg.parts.filter(
        (p): p is Extract<CanonicalContentPart, { type: 'tool_result' }> => p.type === 'tool_result'
      );
      for (const tr of toolResults) {
        messages.push({
          role: 'tool',
          tool_call_id: tr.toolCallId,
          content: tr.content,
        });
      }
      continue;
    }

    if (msg.role === 'assistant') {
      const text = joinTextParts(msg.parts);
      const toolCalls = msg.parts
        .filter((p): p is Extract<CanonicalContentPart, { type: 'tool_call' }> => p.type === 'tool_call')
        .map((tc) => ({
          id: tc.id,
          type: 'function',
          function: {
            name: tc.name,
            arguments: typeof tc.input === 'string' ? tc.input : JSON.stringify(tc.input ?? {}),
          },
        }));
      const out: Record<string, unknown> = {
        role: 'assistant',
        content: text || (toolCalls.length > 0 ? null : ''),
      };
      if (toolCalls.length > 0) {
        out.tool_calls = toolCalls;
      }
      messages.push(out);
      continue;
    }

    // user role
    const hasImages = msg.parts.some((p) => p.type === 'image');
    const hasToolResults = msg.parts.some((p) => p.type === 'tool_result');

    if (hasToolResults) {
      for (const p of msg.parts) {
        if (p.type === 'tool_result') {
          messages.push({
            role: 'tool',
            tool_call_id: p.toolCallId,
            content: p.content,
          });
        }
      }
      const remainingText = joinTextParts(msg.parts);
      if (remainingText) {
        messages.push({ role: 'user', content: remainingText });
      }
      continue;
    }

    if (hasImages) {
      const content = msg.parts
        .map((p) => {
          if (p.type === 'text') {
            return { type: 'text', text: p.text };
          }
          if (p.type === 'image') {
            return {
              type: 'image_url',
              image_url: { url: `data:${p.mimeType};base64,${p.dataBase64}` },
            };
          }
          return null;
        })
        .filter(Boolean);
      messages.push({ role: 'user', content });
    } else {
      messages.push({ role: 'user', content: joinTextParts(msg.parts) });
    }
  }

  const body: Record<string, unknown> = {
    model: modelId,
    messages,
    stream: req.stream,
  };
  if (req.stream) {
    body.stream_options = { include_usage: true };
  }
  if (req.temperature !== undefined) {
    body.temperature = req.temperature;
  }
  if (req.maxTokens !== undefined) {
    body.max_tokens = req.maxTokens;
  }
  if (req.tools && req.tools.length > 0) {
    body.tools = req.tools.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description ?? '',
        parameters: t.parameters ?? { type: 'object', properties: {} },
      },
    }));
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  return { url, headers, body: JSON.stringify(body) };
}

export function parseOpenAiResponse(
  json: Record<string, unknown>,
  resolvedModel: string,
  providerId: string
): CanonicalChatResponse {
  const choices = Array.isArray(json.choices) ? json.choices : [];
  const first = (choices[0] ?? {}) as Record<string, unknown>;
  const message = (first.message ?? {}) as Record<string, unknown>;
  const usage = (json.usage ?? {}) as Record<string, unknown>;

  const text = typeof message.content === 'string' ? message.content : '';
  const thinking = typeof message.reasoning_content === 'string' ? message.reasoning_content : undefined;

  const toolCalls: CanonicalChatResponse['toolCalls'] = [];
  if (Array.isArray(message.tool_calls)) {
    for (const tc of message.tool_calls) {
      const t = tc as Record<string, unknown>;
      const fn = (t.function ?? {}) as Record<string, unknown>;
      const argStr = typeof fn.arguments === 'string' ? fn.arguments : '{}';
      const parsed = safeJsonParse(argStr);
      toolCalls.push({
        id: String(t.id ?? `call_${toolCalls.length}`),
        name: String(fn.name ?? ''),
        input: parsed.ok ? parsed.value : { raw: argStr },
      });
    }
  }

  return {
    text,
    thinking,
    toolCalls,
    inputTokens: Number(usage.prompt_tokens ?? 0) || 0,
    outputTokens: Number(usage.completion_tokens ?? 0) || 0,
    finishReason: typeof first.finish_reason === 'string' ? first.finish_reason : undefined,
    resolvedModel,
    providerId,
  };
}

export async function* parseOpenAiSse(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<CanonicalStreamChunk> {
  const pendingTools = new Map<number, { id: string; name: string; args: string }>();
  let finishReason: string | undefined;

  for await (const evt of parseSseStream(body, signal)) {
    if (evt.data === '[DONE]') {
      break;
    }
    const parsed = safeJsonParse<Record<string, unknown>>(evt.data);
    if (!parsed.ok) continue;
    const obj = parsed.value;

    const usage = obj.usage as Record<string, unknown> | undefined;
    if (usage) {
      yield {
        type: 'usage',
        inputTokens: Number(usage.prompt_tokens ?? 0) || 0,
        outputTokens: Number(usage.completion_tokens ?? 0) || 0,
      };
    }

    const choices = Array.isArray(obj.choices) ? obj.choices : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    if (!first) continue;

    if (typeof first.finish_reason === 'string') {
      finishReason = first.finish_reason;
    }

    const delta = (first.delta ?? {}) as Record<string, unknown>;
    if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
      yield { type: 'thinking', text: delta.reasoning_content };
    }
    if (typeof delta.content === 'string' && delta.content) {
      yield { type: 'text', text: delta.content };
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const tc of delta.tool_calls) {
        const t = tc as Record<string, unknown>;
        const idx = typeof t.index === 'number' ? t.index : 0;
        const fn = (t.function ?? {}) as Record<string, unknown>;
        const acc = pendingTools.get(idx) ?? {
          id: `call_${idx}`,
          name: '',
          args: '',
        };
        if (typeof t.id === 'string' && t.id) acc.id = t.id;
        if (typeof fn.name === 'string' && fn.name) acc.name += fn.name;
        if (typeof fn.arguments === 'string') acc.args += fn.arguments;
        pendingTools.set(idx, acc);
      }
    }
  }

  for (const [, tc] of [...pendingTools.entries()].sort((a, b) => a[0] - b[0])) {
    const parsedArgs = safeJsonParse(tc.args || '{}');
    yield {
      type: 'tool_call',
      id: tc.id,
      name: tc.name,
      input: parsedArgs.ok ? parsedArgs.value : { raw: tc.args },
    };
  }
  yield { type: 'done', finishReason };
}

// ---------------------------------------------------------------------------
// Anthropic Messages Translator
// ---------------------------------------------------------------------------

export function buildAnthropicRequest(
  baseUrl: string,
  modelId: string,
  apiKey: string,
  extraHeaders: Record<string, string>,
  req: CanonicalChatRequest,
  systemPrompt?: string
): UpstreamHttpRequest {
  const base = normalizeBaseUrl(baseUrl);
  const url = base.endsWith('/v1/messages')
    ? base
    : base.endsWith('/v1')
      ? `${base}/messages`
      : `${base}/v1/messages`;

  const systemParts: string[] = [];
  if (systemPrompt?.trim()) systemParts.push(systemPrompt.trim());

  const messages: Array<{ role: 'user' | 'assistant'; content: unknown }> = [];

  for (const msg of req.messages) {
    if (msg.role === 'system') {
      const txt = joinTextParts(msg.parts);
      if (txt) systemParts.push(txt);
      continue;
    }

    const role: 'user' | 'assistant' = msg.role === 'assistant' ? 'assistant' : 'user';
    const blocks: Array<Record<string, unknown>> = [];

    for (const part of msg.parts) {
      if (part.type === 'text' && part.text) {
        blocks.push({ type: 'text', text: part.text });
      } else if (part.type === 'image') {
        blocks.push({
          type: 'image',
          source: {
            type: 'base64',
            media_type: part.mimeType,
            data: part.dataBase64,
          },
        });
      } else if (part.type === 'tool_call') {
        blocks.push({
          type: 'tool_use',
          id: part.id,
          name: part.name,
          input: part.input && typeof part.input === 'object' ? part.input : {},
        });
      } else if (part.type === 'tool_result') {
        blocks.push({
          type: 'tool_result',
          tool_use_id: part.toolCallId,
          content: part.content,
          is_error: Boolean(part.isError),
        });
      }
    }

    if (blocks.length === 0) continue;

    // Anthropic requires alternating roles where possible; merge consecutive identical roles
    const prev = messages[messages.length - 1];
    if (prev && prev.role === role && Array.isArray(prev.content)) {
      prev.content.push(...blocks);
    } else {
      messages.push({ role, content: blocks });
    }
  }

  const body: Record<string, unknown> = {
    model: modelId,
    max_tokens: req.maxTokens ?? 4096,
    messages,
    stream: req.stream,
  };
  if (systemParts.length > 0) {
    body.system = systemParts.join('\n\n');
  }
  if (req.temperature !== undefined) {
    body.temperature = req.temperature;
  }
  if (req.tools && req.tools.length > 0) {
    body.tools = req.tools.map((t) => ({
      name: t.name,
      description: t.description ?? '',
      input_schema: t.parameters ?? { type: 'object', properties: {} },
    }));
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'anthropic-version': '2023-06-01',
    ...extraHeaders,
  };
  if (apiKey) {
    headers['x-api-key'] = apiKey;
  }

  return { url, headers, body: JSON.stringify(body) };
}

export function parseAnthropicResponse(
  json: Record<string, unknown>,
  resolvedModel: string,
  providerId: string
): CanonicalChatResponse {
  const content = Array.isArray(json.content) ? json.content : [];
  const usage = (json.usage ?? {}) as Record<string, unknown>;

  let text = '';
  let thinking = '';
  const toolCalls: CanonicalChatResponse['toolCalls'] = [];

  for (const block of content) {
    const b = block as Record<string, unknown>;
    if (b.type === 'text' && typeof b.text === 'string') {
      text += b.text;
    } else if (b.type === 'thinking' && typeof b.thinking === 'string') {
      thinking += b.thinking;
    } else if (b.type === 'tool_use') {
      toolCalls.push({
        id: String(b.id ?? `toolu_${toolCalls.length}`),
        name: String(b.name ?? ''),
        input: b.input ?? {},
      });
    }
  }

  return {
    text,
    thinking: thinking || undefined,
    toolCalls,
    inputTokens: Number(usage.input_tokens ?? 0) || 0,
    outputTokens: Number(usage.output_tokens ?? 0) || 0,
    finishReason: typeof json.stop_reason === 'string' ? json.stop_reason : undefined,
    resolvedModel,
    providerId,
  };
}

export async function* parseAnthropicSse(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<CanonicalStreamChunk> {
  const toolBlocks = new Map<number, { id: string; name: string; json: string }>();
  let inputTokens = 0;
  let outputTokens = 0;
  let finishReason: string | undefined;

  for await (const evt of parseSseStream(body, signal)) {
    const parsed = safeJsonParse<Record<string, unknown>>(evt.data);
    if (!parsed.ok) continue;
    const obj = parsed.value;
    const type = String(obj.type ?? evt.event ?? '');

    if (type === 'message_start') {
      const msg = (obj.message ?? {}) as Record<string, unknown>;
      const usage = (msg.usage ?? {}) as Record<string, unknown>;
      inputTokens = Number(usage.input_tokens ?? inputTokens) || inputTokens;
    } else if (type === 'content_block_start') {
      const idx = typeof obj.index === 'number' ? obj.index : 0;
      const block = (obj.content_block ?? {}) as Record<string, unknown>;
      if (block.type === 'tool_use') {
        toolBlocks.set(idx, {
          id: String(block.id ?? `toolu_${idx}`),
          name: String(block.name ?? ''),
          json: '',
        });
      }
    } else if (type === 'content_block_delta') {
      const idx = typeof obj.index === 'number' ? obj.index : 0;
      const delta = (obj.delta ?? {}) as Record<string, unknown>;
      if (delta.type === 'text_delta' && typeof delta.text === 'string') {
        yield { type: 'text', text: delta.text };
      } else if (delta.type === 'thinking_delta' && typeof delta.thinking === 'string') {
        yield { type: 'thinking', text: delta.thinking };
      } else if (delta.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
        const acc = toolBlocks.get(idx);
        if (acc) acc.json += delta.partial_json;
      }
    } else if (type === 'content_block_stop') {
      const idx = typeof obj.index === 'number' ? obj.index : 0;
      const acc = toolBlocks.get(idx);
      if (acc) {
        toolBlocks.delete(idx);
        const args = safeJsonParse(acc.json || '{}');
        yield {
          type: 'tool_call',
          id: acc.id,
          name: acc.name,
          input: args.ok ? args.value : { raw: acc.json },
        };
      }
    } else if (type === 'message_delta') {
      const delta = (obj.delta ?? {}) as Record<string, unknown>;
      if (typeof delta.stop_reason === 'string') finishReason = delta.stop_reason;
      const usage = (obj.usage ?? {}) as Record<string, unknown>;
      if (usage.output_tokens !== undefined) {
        outputTokens = Number(usage.output_tokens ?? outputTokens) || outputTokens;
      }
    }
  }

  if (inputTokens > 0 || outputTokens > 0) {
    yield { type: 'usage', inputTokens, outputTokens };
  }
  yield { type: 'done', finishReason };
}

// ---------------------------------------------------------------------------
// Google Gemini generateContent Translator
// ---------------------------------------------------------------------------

export function buildGeminiRequest(
  baseUrl: string,
  modelId: string,
  apiKey: string,
  extraHeaders: Record<string, string>,
  req: CanonicalChatRequest,
  systemPrompt?: string
): UpstreamHttpRequest {
  const base = normalizeBaseUrl(baseUrl);
  const action = req.stream ? 'streamGenerateContent?alt=sse' : 'generateContent';
  const modelPath = modelId.startsWith('models/') ? modelId : `models/${modelId}`;
  const url = `${base}/v1beta/${modelPath}:${action}`;

  const systemTexts: string[] = [];
  if (systemPrompt?.trim()) systemTexts.push(systemPrompt.trim());

  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];

  for (const msg of req.messages) {
    if (msg.role === 'system') {
      const txt = joinTextParts(msg.parts);
      if (txt) systemTexts.push(txt);
      continue;
    }

    const role: 'user' | 'model' = msg.role === 'assistant' ? 'model' : 'user';
    const parts: Array<Record<string, unknown>> = [];
    for (const part of msg.parts) {
      if (part.type === 'text' && part.text) {
        parts.push({ text: part.text });
      } else if (part.type === 'image') {
        parts.push({
          inlineData: {
            mimeType: part.mimeType,
            data: part.dataBase64,
          },
        });
      } else if (part.type === 'tool_call') {
        parts.push({
          functionCall: {
            name: part.name,
            args: part.input && typeof part.input === 'object' ? part.input : {},
          },
        });
      } else if (part.type === 'tool_result') {
        parts.push({
          functionResponse: {
            name: part.name || part.toolCallId,
            response: { result: part.content },
          },
        });
      }
    }
    if (parts.length > 0) {
      contents.push({ role, parts });
    }
  }

  const body: Record<string, unknown> = { contents };
  if (systemTexts.length > 0) {
    body.systemInstruction = { parts: [{ text: systemTexts.join('\n\n') }] };
  }
  const genConfig: Record<string, unknown> = {};
  if (req.temperature !== undefined) genConfig.temperature = req.temperature;
  if (req.maxTokens !== undefined) genConfig.maxOutputTokens = req.maxTokens;
  if (Object.keys(genConfig).length > 0) {
    body.generationConfig = genConfig;
  }
  if (req.tools && req.tools.length > 0) {
    body.tools = [
      {
        functionDeclarations: req.tools.map((t) => ({
          name: t.name,
          description: t.description ?? '',
          parameters: t.parameters ?? { type: 'object', properties: {} },
        })),
      },
    ];
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (apiKey) {
    headers['x-goog-api-key'] = apiKey;
  }

  return { url, headers, body: JSON.stringify(body) };
}

export function parseGeminiResponse(
  json: Record<string, unknown>,
  resolvedModel: string,
  providerId: string
): CanonicalChatResponse {
  const candidates = Array.isArray(json.candidates) ? json.candidates : [];
  const first = (candidates[0] ?? {}) as Record<string, unknown>;
  const content = (first.content ?? {}) as Record<string, unknown>;
  const parts = Array.isArray(content.parts) ? content.parts : [];
  const usage = (json.usageMetadata ?? {}) as Record<string, unknown>;

  let text = '';
  let thinking = '';
  const toolCalls: CanonicalChatResponse['toolCalls'] = [];

  for (const p of parts) {
    const part = p as Record<string, unknown>;
    if (part.thought && typeof part.text === 'string') {
      thinking += part.text;
    } else if (typeof part.text === 'string') {
      text += part.text;
    } else if (part.functionCall && typeof part.functionCall === 'object') {
      const fc = part.functionCall as Record<string, unknown>;
      toolCalls.push({
        id: `gem_${toolCalls.length}_${String(fc.name ?? 'fn')}`,
        name: String(fc.name ?? ''),
        input: fc.args ?? {},
      });
    }
  }

  return {
    text,
    thinking: thinking || undefined,
    toolCalls,
    inputTokens: Number(usage.promptTokenCount ?? 0) || 0,
    outputTokens: Number(usage.candidatesTokenCount ?? 0) || 0,
    finishReason: typeof first.finishReason === 'string' ? first.finishReason : undefined,
    resolvedModel,
    providerId,
  };
}

export async function* parseGeminiSse(
  body: ReadableStream<Uint8Array>,
  signal?: AbortSignal
): AsyncGenerator<CanonicalStreamChunk> {
  let toolCounter = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let finishReason: string | undefined;

  for await (const evt of parseSseStream(body, signal)) {
    const parsed = safeJsonParse<Record<string, unknown>>(evt.data);
    if (!parsed.ok) continue;
    const obj = parsed.value;

    const usage = obj.usageMetadata as Record<string, unknown> | undefined;
    if (usage) {
      inputTokens = Number(usage.promptTokenCount ?? inputTokens) || inputTokens;
      outputTokens = Number(usage.candidatesTokenCount ?? outputTokens) || outputTokens;
    }

    const candidates = Array.isArray(obj.candidates) ? obj.candidates : [];
    const first = candidates[0] as Record<string, unknown> | undefined;
    if (!first) continue;

    if (typeof first.finishReason === 'string') finishReason = first.finishReason;
    const content = (first.content ?? {}) as Record<string, unknown>;
    const parts = Array.isArray(content.parts) ? content.parts : [];
    for (const p of parts) {
      const part = p as Record<string, unknown>;
      if (part.thought && typeof part.text === 'string') {
        yield { type: 'thinking', text: part.text };
      } else if (typeof part.text === 'string' && part.text) {
        yield { type: 'text', text: part.text };
      } else if (part.functionCall && typeof part.functionCall === 'object') {
        const fc = part.functionCall as Record<string, unknown>;
        yield {
          type: 'tool_call',
          id: `gem_${toolCounter++}_${String(fc.name ?? 'fn')}`,
          name: String(fc.name ?? ''),
          input: fc.args ?? {},
        };
      }
    }
  }

  if (inputTokens > 0 || outputTokens > 0) {
    yield { type: 'usage', inputTokens, outputTokens };
  }
  yield { type: 'done', finishReason };
}

// ---------------------------------------------------------------------------
// Inbound OpenAI / Anthropic HTTP body -> Canonical request
// ---------------------------------------------------------------------------

export function openAiBodyToCanonical(
  body: Record<string, unknown>,
  source: CanonicalChatRequest['source']
): CanonicalChatRequest {
  const rawMsgs = Array.isArray(body.messages) ? body.messages : [];
  const messages: CanonicalMessage[] = [];

  for (const m of rawMsgs) {
    const msg = m as Record<string, unknown>;
    const role = String(msg.role ?? 'user');
    const parts: CanonicalContentPart[] = [];

    if (role === 'tool') {
      parts.push({
        type: 'tool_result',
        toolCallId: String(msg.tool_call_id ?? ''),
        content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content ?? ''),
      });
      messages.push({ role: 'tool', parts });
      continue;
    }

    if (typeof msg.content === 'string') {
      if (msg.content) parts.push({ type: 'text', text: msg.content });
    } else if (Array.isArray(msg.content)) {
      for (const c of msg.content) {
        const item = c as Record<string, unknown>;
        if (item.type === 'text' && typeof item.text === 'string') {
          parts.push({ type: 'text', text: item.text });
        } else if (item.type === 'image_url' && item.image_url && typeof item.image_url === 'object') {
          const urlStr = String((item.image_url as Record<string, unknown>).url ?? '');
          const match = /^data:([^;]+);base64,(.+)$/.exec(urlStr);
          if (match) {
            parts.push({ type: 'image', mimeType: match[1], dataBase64: match[2] });
          }
        }
      }
    }

    if (Array.isArray(msg.tool_calls)) {
      for (const tc of msg.tool_calls) {
        const t = tc as Record<string, unknown>;
        const fn = (t.function ?? {}) as Record<string, unknown>;
        const parsed = safeJsonParse(typeof fn.arguments === 'string' ? fn.arguments : '{}');
        parts.push({
          type: 'tool_call',
          id: String(t.id ?? ''),
          name: String(fn.name ?? ''),
          input: parsed.ok ? parsed.value : {},
        });
      }
    }

    const mappedRole: CanonicalMessage['role'] =
      role === 'system' || role === 'developer'
        ? 'system'
        : role === 'assistant'
          ? 'assistant'
          : 'user';
    messages.push({ role: mappedRole, parts });
  }

  const tools = Array.isArray(body.tools)
    ? body.tools
        .map((t) => {
          const item = t as Record<string, unknown>;
          const fn = (item.function ?? {}) as Record<string, unknown>;
          if (!fn.name) return null;
          return {
            name: String(fn.name),
            description: typeof fn.description === 'string' ? fn.description : undefined,
            parameters: (fn.parameters as Record<string, unknown>) ?? { type: 'object', properties: {} },
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : undefined;

  return {
    model: String(body.model ?? ''),
    messages,
    tools: tools?.length ? tools : undefined,
    temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
    maxTokens: typeof body.max_tokens === 'number' ? body.max_tokens : undefined,
    stream: Boolean(body.stream),
    source,
  };
}

export function anthropicBodyToCanonical(
  body: Record<string, unknown>
): CanonicalChatRequest {
  const messages: CanonicalMessage[] = [];
  if (typeof body.system === 'string' && body.system.trim()) {
    messages.push({ role: 'system', parts: [{ type: 'text', text: body.system }] });
  } else if (Array.isArray(body.system)) {
    const sysText = body.system
      .map((b) => (typeof b === 'object' && b && 'text' in b ? String((b as { text: unknown }).text) : ''))
      .join('');
    if (sysText.trim()) {
      messages.push({ role: 'system', parts: [{ type: 'text', text: sysText }] });
    }
  }

  const rawMsgs = Array.isArray(body.messages) ? body.messages : [];
  for (const m of rawMsgs) {
    const msg = m as Record<string, unknown>;
    const role: CanonicalMessage['role'] = msg.role === 'assistant' ? 'assistant' : 'user';
    const parts: CanonicalContentPart[] = [];

    if (typeof msg.content === 'string') {
      if (msg.content) parts.push({ type: 'text', text: msg.content });
    } else if (Array.isArray(msg.content)) {
      for (const b of msg.content) {
        const block = b as Record<string, unknown>;
        if (block.type === 'text' && typeof block.text === 'string') {
          parts.push({ type: 'text', text: block.text });
        } else if (block.type === 'image' && block.source && typeof block.source === 'object') {
          const src = block.source as Record<string, unknown>;
          if (src.type === 'base64') {
            parts.push({
              type: 'image',
              mimeType: String(src.media_type ?? 'image/png'),
              dataBase64: String(src.data ?? ''),
            });
          }
        } else if (block.type === 'tool_use') {
          parts.push({
            type: 'tool_call',
            id: String(block.id ?? ''),
            name: String(block.name ?? ''),
            input: block.input ?? {},
          });
        } else if (block.type === 'tool_result') {
          parts.push({
            type: 'tool_result',
            toolCallId: String(block.tool_use_id ?? ''),
            content:
              typeof block.content === 'string'
                ? block.content
                : JSON.stringify(block.content ?? ''),
            isError: Boolean(block.is_error),
          });
        }
      }
    }
    messages.push({ role, parts });
  }

  const tools = Array.isArray(body.tools)
    ? body.tools
        .map((t) => {
          const item = t as Record<string, unknown>;
          if (!item.name) return null;
          return {
            name: String(item.name),
            description: typeof item.description === 'string' ? item.description : undefined,
            parameters:
              (item.input_schema as Record<string, unknown>) ?? { type: 'object', properties: {} },
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
    : undefined;

  return {
    model: String(body.model ?? ''),
    messages,
    tools: tools?.length ? tools : undefined,
    temperature: typeof body.temperature === 'number' ? body.temperature : undefined,
    maxTokens: typeof body.max_tokens === 'number' ? body.max_tokens : undefined,
    stream: Boolean(body.stream),
    source: 'gateway-anthropic',
  };
}
