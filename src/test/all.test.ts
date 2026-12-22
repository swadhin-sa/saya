import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { ReplayCache } from '../cache';
import { LocalGateway } from '../gateway';
import { SmartRouter } from '../router';
import {
  maskSecret,
  sanitizeHeaders,
  timingSafeEqualStr,
  validateUpstreamUrl,
} from '../security';
import { ByomStore, createInMemorySecrets, createInMemoryStorage } from '../store';
import { getStudioHtml } from '../studio/webviewHtml';
import { TelemetryStore } from '../telemetry';
import {
  anthropicBodyToCanonical,
  buildAnthropicRequest,
  buildGeminiRequest,
  buildOpenAiRequest,
  openAiBodyToCanonical,
  parseAnthropicResponse,
  parseGeminiResponse,
  parseOpenAiResponse,
} from '../translators';

describe('security helpers', () => {
  it('allows https remote URLs and http loopback URLs', () => {
    assert.equal(validateUpstreamUrl('https://api.openai.com/v1/').ok, true);
    assert.equal(validateUpstreamUrl('https://api.openai.com/v1/').normalized, 'https://api.openai.com/v1');
    assert.equal(validateUpstreamUrl('http://127.0.0.1:11434/v1').ok, true);
    assert.equal(validateUpstreamUrl('http://localhost:1234/v1').ok, true);
  });

  it('blocks remote http unless allowed, metadata hosts, and bad schemes', () => {
    assert.equal(validateUpstreamUrl('http://example.com/v1').ok, false);
    assert.equal(validateUpstreamUrl('http://example.com/v1', { allowRemoteHttp: true }).ok, true);
    assert.equal(validateUpstreamUrl('http://169.254.169.254/latest/meta-data').ok, false);
    assert.equal(validateUpstreamUrl('https://metadata.google.internal').ok, false);
    assert.equal(validateUpstreamUrl('file:///etc/passwd').ok, false);
    assert.equal(validateUpstreamUrl('https://user:pass@api.example.com').ok, false);
  });

  it('sanitizes headers and masks secrets', () => {
    const clean = sanitizeHeaders({
      Host: 'evil.com',
      'X-Custom': 'abc\r\nInjected: 1',
      'Content-Length': '999',
    });
    assert.deepEqual(clean, { 'X-Custom': 'abcInjected: 1' });
    assert.equal(maskSecret('sk-1234567890abcdef'), 'sk-1…cdef');
    assert.equal(maskSecret('short'), '••••');
    assert.equal(timingSafeEqualStr('abc', 'abc'), true);
    assert.equal(timingSafeEqualStr('abc', 'abd'), false);
    assert.equal(timingSafeEqualStr('abc', 'abcd'), false);
  });
});

describe('replay cache', () => {
  it('stores, returns cache hit flag, and respects clear', () => {
    const cache = new ReplayCache(2);
    const req = {
      model: 'flash',
      messages: [{ role: 'user' as const, parts: [{ type: 'text' as const, text: 'hi' }] }],
      stream: false,
      source: 'gateway-openai' as const,
    };
    const key = cache.computeKey(req, 'p1:m1');
    assert.equal(cache.get(key), undefined);
    cache.set(
      key,
      { text: 'hello', toolCalls: [], inputTokens: 2, outputTokens: 3, resolvedModel: 'p1:m1', providerId: 'p1' },
      60
    );
    const hit = cache.get(key);
    assert.equal(hit?.text, 'hello');
    assert.equal(hit?.cached, true);
    cache.clear();
    assert.equal(cache.size(), 0);
  });
});

describe('translators', () => {
  it('translates OpenAI, Anthropic, and Gemini requests and responses', () => {
    const canonical = openAiBodyToCanonical(
      {
        model: 'test',
        messages: [
          { role: 'system', content: 'Be terse.' },
          { role: 'user', content: 'Check weather' },
        ],
        tools: [
          {
            type: 'function',
            function: {
              name: 'get_weather',
              description: 'Get weather',
              parameters: { type: 'object', properties: { city: { type: 'string' } } },
            },
          },
        ],
      },
      'gateway-openai'
    );

    const oa = buildOpenAiRequest('https://api.example.com/v1', 'm1', 'k1', {}, canonical);
    assert.equal(oa.url, 'https://api.example.com/v1/chat/completions');
    assert.equal(oa.headers.Authorization, 'Bearer k1');
    const oaParsed = parseOpenAiResponse(
      {
        choices: [{ message: { content: 'Sunny', reasoning_content: 'Thought' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      },
      'p:m1',
      'p'
    );
    assert.equal(oaParsed.text, 'Sunny');
    assert.equal(oaParsed.thinking, 'Thought');
    assert.equal(oaParsed.inputTokens, 10);

    const ant = buildAnthropicRequest('https://api.anthropic.com', 'claude', 'ak', {}, canonical);
    assert.equal(ant.url, 'https://api.anthropic.com/v1/messages');
    assert.equal(ant.headers['x-api-key'], 'ak');
    const antParsed = parseAnthropicResponse(
      {
        content: [
          { type: 'text', text: 'Hi' },
          { type: 'tool_use', id: 'tu_1', name: 'get_weather', input: { city: 'SF' } },
        ],
        stop_reason: 'tool_use',
        usage: { input_tokens: 8, output_tokens: 4 },
      },
      'a:claude',
      'a'
    );
    assert.equal(antParsed.toolCalls.length, 1);
    assert.equal(antParsed.toolCalls[0].name, 'get_weather');

    const gem = buildGeminiRequest('https://generativelanguage.googleapis.com', 'gemini-2.5-flash', 'gk', {}, canonical);
    assert.equal(
      gem.url,
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
    );
    assert.equal(gem.headers['x-goog-api-key'], 'gk');
    const gemParsed = parseGeminiResponse(
      {
        candidates: [{ content: { parts: [{ text: 'Cloudy' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 6, candidatesTokenCount: 2 },
      },
      'g:flash',
      'g'
    );
    assert.equal(gemParsed.text, 'Cloudy');
    assert.equal(gemParsed.outputTokens, 2);

    const fromAnt = anthropicBodyToCanonical({
      system: 'Sys',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Yo' }] }],
      model: 'pro',
    });
    assert.equal(fromAnt.messages.length, 2);
    assert.equal(fromAnt.source, 'gateway-anthropic');
  });
});

describe('SmartRouter + LocalGateway end-to-end', () => {
  it('handles 429 cooldown failover, replay caching, /v1/chat/completions, /v1/messages, and /mcp', async () => {
    let calls = 0;
    const mockUpstream = http.createServer((req, res) => {
      calls += 1;
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        // Primary model returns 429 to verify cooldown + fallback routing
        if (body.model === 'primary-model') {
          res.writeHead(429, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'rate limited' } }));
          return;
        }
        if (body.stream) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream' });
          res.write(
            `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Streamed ' } }] })}\n\n`
          );
          res.write(
            `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'OK' }, finish_reason: 'stop' }] })}\n\n`
          );
          res.write('data: [DONE]\n\n');
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            id: 'mock-1',
            choices: [{ index: 0, message: { role: 'assistant', content: 'Fallback OK' }, finish_reason: 'stop' }],
            usage: { prompt_tokens: 12, completion_tokens: 4 },
          })
        );
      });
    });

    await new Promise<void>((resolve) => mockUpstream.listen(0, '127.0.0.1', resolve));
    const upAddr = mockUpstream.address();
    assert.ok(upAddr && typeof upAddr === 'object');
    const upUrl = `http://127.0.0.1:${upAddr.port}/v1`;

    const store = new ByomStore(createInMemoryStorage(), createInMemorySecrets());
    await store.upsertProvider({
      id: 'p1',
      name: 'Mock Primary',
      protocol: 'openai',
      baseUrl: upUrl,
      enabled: true,
      isLocal: true,
      keyCount: 0,
    });
    await store.addProviderKey('p1', 'key-1');
    await store.upsertProvider({
      id: 'p2',
      name: 'Mock Fallback',
      protocol: 'openai',
      baseUrl: upUrl,
      enabled: true,
      isLocal: true,
      keyCount: 0,
    });
    await store.upsertModel({
      id: 'p1:primary',
      providerId: 'p1',
      modelId: 'primary-model',
      displayName: 'Primary',
      family: 'test',
      enabled: true,
      fast: false,
      maxInputTokens: 8192,
      maxOutputTokens: 1024,
      supportsToolCalling: true,
      supportsVision: false,
    });
    await store.upsertModel({
      id: 'p2:fallback',
      providerId: 'p2',
      modelId: 'fallback-model',
      displayName: 'Fallback',
      family: 'test',
      enabled: true,
      fast: true,
      maxInputTokens: 8192,
      maxOutputTokens: 1024,
      supportsToolCalling: true,
      supportsVision: false,
      pricing: { inputPerMillion: 1, outputPerMillion: 2 },
    });
    await store.updateRoute('pro', { primaryModelId: 'p1:primary', fallbackModelIds: ['p2:fallback'] });

    const telemetry = new TelemetryStore(50);
    const cache = new ReplayCache(32);
    const router = new SmartRouter(store, telemetry, cache, () => ({
      cacheEnabled: true,
      cacheTtlSeconds: 60,
      cooldownSeconds: 30,
      allowRemoteHttp: false,
    }));
    const gateway = new LocalGateway(store, router, telemetry, cache, () => ({
      host: '127.0.0.1',
      port: 0,
      requireAuthToken: false,
      cacheEnabled: true,
    }));

    await gateway.start();
    try {
      const gwUrl = gateway.getUrl();

      // /health
      const hRes = await fetch(`${gwUrl}/health`);
      assert.equal(hRes.status, 200);
      assert.equal(((await hRes.json()) as { ok: boolean }).ok, true);

      // /v1/models includes tier alias "pro"
      const mRes = await fetch(`${gwUrl}/v1/models`);
      const mJson = (await mRes.json()) as { data: Array<{ id: string }> };
      assert.ok(mJson.data.some((m) => m.id === 'pro'));

      // First call to "pro": hits primary (429 -> cooldown), falls back to p2:fallback
      const c1 = await fetch(`${gwUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'pro', messages: [{ role: 'user', content: 'ping' }] }),
      });
      assert.equal(c1.status, 200);
      assert.equal(c1.headers.get('x-sya-cache'), 'MISS');
      const c1Json = (await c1.json()) as { choices: Array<{ message: { content: string } }>; model: string };
      assert.equal(c1Json.model, 'p2:fallback');
      assert.equal(c1Json.choices[0].message.content, 'Fallback OK');
      assert.equal(store.isOnCooldown('p1', 0), true);
      const callsAfterFirst = calls;

      // Second identical call: served from replay cache (0 extra upstream calls!)
      const c2 = await fetch(`${gwUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'pro', messages: [{ role: 'user', content: 'ping' }] }),
      });
      assert.equal(c2.headers.get('x-sya-cache'), 'HIT');
      assert.equal(calls, callsAfterFirst);

      // Streaming call skips cache and streams chunks
      const sRes = await fetch(`${gwUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: 'pro', stream: true, messages: [{ role: 'user', content: 'stream me' }] }),
      });
      assert.equal(sRes.status, 200);
      const sseText = await sRes.text();
      assert.ok(sseText.includes('Streamed '));
      assert.ok(sseText.includes('[DONE]'));

      // Anthropic-compatible /v1/messages endpoint
      const aRes = await fetch(`${gwUrl}/v1/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'p2:fallback',
          max_tokens: 64,
          messages: [{ role: 'user', content: 'hello anthropic' }],
        }),
      });
      assert.equal(aRes.status, 200);
      const aJson = (await aRes.json()) as { type: string; content: Array<{ text: string }> };
      assert.equal(aJson.type, 'message');
      assert.equal(aJson.content[0].text, 'Fallback OK');

      // MCP JSON-RPC tools/call sya_stats
      const mcpRes = await fetch(`${gwUrl}/mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'sya_stats', arguments: { limit: 5 } },
        }),
      });
      assert.equal(mcpRes.status, 200);
      const mcpJson = (await mcpRes.json()) as { result: { content: Array<{ text: string }> } };
      const stats = JSON.parse(mcpJson.result.content[0].text);
      assert.ok(stats.totalRequests >= 3);
      assert.ok(stats.cachedRequests >= 1);
    } finally {
      await gateway.stop();
      await new Promise<void>((resolve) => mockUpstream.close(() => resolve()));
    }
  });
});

describe('BYOM Studio webview', () => {
  it('generates valid CSP HTML and syntactically valid client JS', () => {
    const html = getStudioHtml('vscode-webview://test', 'nonce123');
    assert.ok(html.includes("script-src 'nonce-nonce123'"));
    const match = html.match(/<script nonce="nonce123">([\s\S]*?)<\/script>/);
    assert.ok(match && match[1], 'Expected inline script block');
    // Compile the client script without executing it to verify zero syntax errors
    assert.doesNotThrow(() => new Function(match[1]));
  });
});
