import crypto from 'crypto';
import http from 'http';
import { ReplayCache } from './cache';
import { SmartRouter } from './router';
import { safeJsonParse, timingSafeEqualStr } from './security';
import { ByomStore } from './store';
import { TelemetryStore } from './telemetry';
import { anthropicBodyToCanonical, openAiBodyToCanonical } from './translators';
import { GatewayStatusSnapshot } from './types';

export interface GatewayConfig {
  host: string;
  port: number;
  requireAuthToken: boolean;
  cacheEnabled: boolean;
}

const MAX_BODY_BYTES = 8 * 1024 * 1024; // 8 MiB

function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('Request body exceeds 8 MiB limit.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function writeJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export class LocalGateway {
  private server: http.Server | undefined;
  private startedAt = 0;
  private activeHost = '127.0.0.1';
  private activePort = 24180;

  constructor(
    private readonly store: ByomStore,
    private readonly router: SmartRouter,
    private readonly telemetry: TelemetryStore,
    private readonly cache: ReplayCache,
    private readonly getConfig: () => GatewayConfig
  ) {}

  isRunning(): boolean {
    return Boolean(this.server?.listening);
  }

  getUrl(): string {
    return `http://${this.activeHost}:${this.activePort}`;
  }

  getStatus(): GatewayStatusSnapshot {
    const cfg = this.getConfig();
    const providers = this.store.getProviders();
    const models = this.store.getModels();
    const running = this.isRunning();
    return {
      running,
      host: running ? this.activeHost : cfg.host,
      port: running ? this.activePort : cfg.port,
      url: `http://${running ? this.activeHost : cfg.host}:${running ? this.activePort : cfg.port}`,
      uptimeMs: running && this.startedAt ? Date.now() - this.startedAt : 0,
      authRequired: cfg.requireAuthToken,
      cacheEnabled: cfg.cacheEnabled,
      cacheEntries: this.cache.size(),
      activeProviders: providers.filter((p) => p.enabled).length,
      totalProviders: providers.length,
      enabledModels: this.store.getEnabledModels().length,
      totalModels: models.length,
      activeCooldowns: this.store.getActiveCooldowns(),
    };
  }

  async start(): Promise<void> {
    if (this.isRunning()) return;
    const cfg = this.getConfig();
    this.activeHost = cfg.host || '127.0.0.1';
    this.activePort = cfg.port || 24180;

    const server = http.createServer((req, res) => {
      void this.handleRequest(req, res).catch((err) => {
        if (!res.headersSent) {
          writeJson(res, 500, {
            error: { message: err instanceof Error ? err.message : String(err), type: 'gateway_error' },
          });
        } else {
          res.end();
        }
      });
    });

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(this.activePort, this.activeHost, () => {
        server.off('error', reject);
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          this.activePort = addr.port;
        }
        resolve();
      });
    });

    this.server = server;
    this.startedAt = Date.now();
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    if (!server) return;
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    this.startedAt = 0;
  }

  async restart(): Promise<void> {
    await this.stop();
    await this.start();
  }

  private async isAuthorized(req: http.IncomingMessage): Promise<boolean> {
    const cfg = this.getConfig();
    if (!cfg.requireAuthToken) return true;
    const expected = await this.store.getGatewayAuthToken();
    if (!expected) return true;

    const authHeader = req.headers.authorization;
    const xApiKey = typeof req.headers['x-api-key'] === 'string' ? req.headers['x-api-key'] : '';
    let presented = '';
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      presented = authHeader.slice(7).trim();
    } else if (xApiKey) {
      presented = xApiKey.trim();
    }
    return Boolean(presented) && timingSafeEqualStr(presented, expected);
  }

  private setLoopbackCors(req: http.IncomingMessage, res: http.ServerResponse): void {
    const origin = req.headers.origin;
    if (typeof origin === 'string' && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key, anthropic-version');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
  }

  private async handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    this.setLoopbackCors(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', `http://${this.activeHost}:${this.activePort}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/health') {
      writeJson(res, 200, { ok: true, service: 'sya', uptimeMs: this.getStatus().uptimeMs });
      return;
    }

    if (!(await this.isAuthorized(req))) {
      writeJson(res, 401, { error: { message: 'Invalid or missing gateway bearer token.', type: 'auth_error' } });
      return;
    }

    if (req.method === 'GET' && pathname === '/status') {
      writeJson(res, 200, this.getStatus());
      return;
    }

    if (req.method === 'GET' && pathname === '/stats') {
      const limit = Number(url.searchParams.get('limit') ?? '20') || 20;
      writeJson(res, 200, this.telemetry.snapshot(limit));
      return;
    }

    if (req.method === 'GET' && pathname === '/routes') {
      writeJson(res, 200, this.store.getRoutes());
      return;
    }

    if (req.method === 'GET' && pathname === '/v1/models') {
      const nowSec = Math.floor(Date.now() / 1000);
      const data: Array<Record<string, unknown>> = this.store.getEnabledModels().map((m) => ({
        id: m.id,
        object: 'model',
        created: nowSec,
        owned_by: m.providerId,
        display_name: m.displayName,
        fast: m.fast,
      }));
      // Expose tier aliases (flash_lite, flash, pro) if bound
      const routes = this.store.getRoutes();
      for (const tier of ['flash_lite', 'flash', 'pro'] as const) {
        if (routes[tier]?.primaryModelId) {
          data.push({
            id: tier,
            object: 'model',
            created: nowSec,
            owned_by: 'sya-router',
            display_name: `sya Tier: ${tier} -> ${routes[tier].primaryModelId}`,
          });
        }
      }
      writeJson(res, 200, { object: 'list', data });
      return;
    }

    if (req.method === 'POST' && pathname === '/v1/chat/completions') {
      await this.handleOpenAiChat(req, res);
      return;
    }

    if (req.method === 'POST' && pathname === '/v1/messages') {
      await this.handleAnthropicMessages(req, res);
      return;
    }

    if (req.method === 'POST' && pathname === '/mcp') {
      await this.handleMcp(req, res);
      return;
    }

    writeJson(res, 404, { error: { message: `Not found: ${req.method} ${pathname}`, type: 'not_found' } });
  }

  private async handleOpenAiChat(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const raw = await readBody(req);
    const parsed = safeJsonParse<Record<string, unknown>>(raw);
    if (!parsed.ok) {
      writeJson(res, 400, { error: { message: `Invalid JSON: ${parsed.error}`, type: 'invalid_request' } });
      return;
    }

    const canonical = openAiBodyToCanonical(parsed.value, 'gateway-openai');
    const abort = new AbortController();
    req.on('close', () => abort.abort());

    if (!canonical.stream) {
      try {
        const result = await this.router.complete(canonical, abort.signal);
        const msg: Record<string, unknown> = {
          role: 'assistant',
          content: result.text || (result.toolCalls.length > 0 ? null : ''),
        };
        if (result.thinking) msg.reasoning_content = result.thinking;
        if (result.toolCalls.length > 0) {
          msg.tool_calls = result.toolCalls.map((tc) => ({
            id: tc.id,
            type: 'function',
            function: { name: tc.name, arguments: JSON.stringify(tc.input ?? {}) },
          }));
        }
        res.setHeader('X-SYA-Cache', result.cached ? 'HIT' : 'MISS');
        res.setHeader('X-SYA-Resolved-Model', result.resolvedModel);
        writeJson(res, 200, {
          id: `chatcmpl-${crypto.randomUUID()}`,
          object: 'chat.completion',
          created: Math.floor(Date.now() / 1000),
          model: result.resolvedModel,
          choices: [{ index: 0, message: msg, finish_reason: result.finishReason ?? 'stop' }],
          usage: {
            prompt_tokens: result.inputTokens,
            completion_tokens: result.outputTokens,
            total_tokens: result.inputTokens + result.outputTokens,
          },
        });
      } catch (err) {
        writeJson(res, 502, {
          error: { message: err instanceof Error ? err.message : String(err), type: 'upstream_error' },
        });
      }
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const id = `chatcmpl-${crypto.randomUUID()}`;
    const created = Math.floor(Date.now() / 1000);
    let toolIdx = 0;
    try {
      for await (const chunk of this.router.stream(canonical, abort.signal)) {
        if (chunk.type === 'text') {
          res.write(
            `data: ${JSON.stringify({
              id,
              object: 'chat.completion.chunk',
              created,
              model: chunk.resolvedModel ?? canonical.model,
              choices: [{ index: 0, delta: { content: chunk.text }, finish_reason: null }],
            })}\n\n`
          );
        } else if (chunk.type === 'thinking') {
          res.write(
            `data: ${JSON.stringify({
              id,
              object: 'chat.completion.chunk',
              created,
              model: chunk.resolvedModel ?? canonical.model,
              choices: [{ index: 0, delta: { reasoning_content: chunk.text }, finish_reason: null }],
            })}\n\n`
          );
        } else if (chunk.type === 'tool_call') {
          res.write(
            `data: ${JSON.stringify({
              id,
              object: 'chat.completion.chunk',
              created,
              model: chunk.resolvedModel ?? canonical.model,
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [
                      {
                        index: toolIdx++,
                        id: chunk.id,
                        type: 'function',
                        function: { name: chunk.name, arguments: JSON.stringify(chunk.input ?? {}) },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            })}\n\n`
          );
        } else if (chunk.type === 'done') {
          res.write(
            `data: ${JSON.stringify({
              id,
              object: 'chat.completion.chunk',
              created,
              model: chunk.resolvedModel ?? canonical.model,
              choices: [{ index: 0, delta: {}, finish_reason: chunk.finishReason ?? 'stop' }],
            })}\n\n`
          );
        }
      }
      res.write('data: [DONE]\n\n');
    } catch (err) {
      res.write(
        `data: ${JSON.stringify({
          error: { message: err instanceof Error ? err.message : String(err), type: 'upstream_error' },
        })}\n\n`
      );
    } finally {
      res.end();
    }
  }

  private async handleAnthropicMessages(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const raw = await readBody(req);
    const parsed = safeJsonParse<Record<string, unknown>>(raw);
    if (!parsed.ok) {
      writeJson(res, 400, { type: 'error', error: { type: 'invalid_request_error', message: parsed.error } });
      return;
    }

    const canonical = anthropicBodyToCanonical(parsed.value);
    const abort = new AbortController();
    req.on('close', () => abort.abort());

    if (!canonical.stream) {
      try {
        const result = await this.router.complete(canonical, abort.signal);
        const content: Array<Record<string, unknown>> = [];
        if (result.thinking) content.push({ type: 'thinking', thinking: result.thinking });
        if (result.text) content.push({ type: 'text', text: result.text });
        for (const tc of result.toolCalls) {
          content.push({ type: 'tool_use', id: tc.id, name: tc.name, input: tc.input ?? {} });
        }
        res.setHeader('X-SYA-Cache', result.cached ? 'HIT' : 'MISS');
        writeJson(res, 200, {
          id: `msg_${crypto.randomUUID()}`,
          type: 'message',
          role: 'assistant',
          model: result.resolvedModel,
          content,
          stop_reason: result.toolCalls.length > 0 ? 'tool_use' : 'end_turn',
          usage: {
            input_tokens: result.inputTokens,
            output_tokens: result.outputTokens,
          },
        });
      } catch (err) {
        writeJson(res, 502, {
          type: 'error',
          error: { type: 'api_error', message: err instanceof Error ? err.message : String(err) },
        });
      }
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    let textOpen = false;
    let blockIdx = 0;
    let outTokens = 0;
    let inTokens = 0;

    try {
      sendEvent('message_start', {
        type: 'message_start',
        message: { id: `msg_${crypto.randomUUID()}`, type: 'message', role: 'assistant', model: canonical.model, content: [], usage: { input_tokens: 0, output_tokens: 0 } },
      });

      for await (const chunk of this.router.stream(canonical, abort.signal)) {
        if (chunk.type === 'text') {
          if (!textOpen) {
            sendEvent('content_block_start', { type: 'content_block_start', index: blockIdx, content_block: { type: 'text', text: '' } });
            textOpen = true;
          }
          sendEvent('content_block_delta', { type: 'content_block_delta', index: blockIdx, delta: { type: 'text_delta', text: chunk.text } });
        } else if (chunk.type === 'tool_call') {
          if (textOpen) {
            sendEvent('content_block_stop', { type: 'content_block_stop', index: blockIdx++ });
            textOpen = false;
          }
          const idx = blockIdx++;
          sendEvent('content_block_start', { type: 'content_block_start', index: idx, content_block: { type: 'tool_use', id: chunk.id, name: chunk.name, input: {} } });
          sendEvent('content_block_delta', { type: 'content_block_delta', index: idx, delta: { type: 'input_json_delta', partial_json: JSON.stringify(chunk.input ?? {}) } });
          sendEvent('content_block_stop', { type: 'content_block_stop', index: idx });
        } else if (chunk.type === 'usage') {
          inTokens = chunk.inputTokens;
          outTokens = chunk.outputTokens;
        }
      }

      if (textOpen) {
        sendEvent('content_block_stop', { type: 'content_block_stop', index: blockIdx });
      }
      sendEvent('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { input_tokens: inTokens, output_tokens: outTokens } });
      sendEvent('message_stop', { type: 'message_stop' });
    } catch (err) {
      sendEvent('error', { type: 'error', error: { type: 'api_error', message: err instanceof Error ? err.message : String(err) } });
    } finally {
      res.end();
    }
  }

  /**
   * Minimal MCP JSON-RPC 2.0 endpoint exposing read-only BYOM telemetry tools:
   * byom_status, byom_stats, byom_routes.
   */
  private async handleMcp(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const raw = await readBody(req);
    const parsed = safeJsonParse<Record<string, unknown>>(raw);
    if (!parsed.ok) {
      writeJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: parsed.error } });
      return;
    }

    const rpc = parsed.value;
    const id = rpc.id ?? null;
    const method = String(rpc.method ?? '');
    const params = (rpc.params ?? {}) as Record<string, unknown>;

    if (method === 'initialize') {
      writeJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: '2024-11-05',
          serverInfo: { name: 'sya', version: '0.1.0' },
          capabilities: { tools: {} },
        },
      });
      return;
    }

    if (method === 'tools/list') {
      writeJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          tools: [
            { name: 'sya_status', description: 'Inspect sya gateway health, models, and cooldowns.', inputSchema: { type: 'object', properties: {} } },
            { name: 'sya_stats', description: 'Inspect sya token/cost/latency telemetry.', inputSchema: { type: 'object', properties: { limit: { type: 'number' } } } },
            { name: 'sya_routes', description: 'Inspect sya tier routes and fallbacks.', inputSchema: { type: 'object', properties: {} } },
          ],
        },
      });
      return;
    }

    if (method === 'tools/call') {
      const name = String(params.name ?? '');
      const args = (params.arguments ?? {}) as Record<string, unknown>;
      let payload: unknown;
      if (name === 'sya_status') {
        payload = this.getStatus();
      } else if (name === 'sya_stats') {
        payload = this.telemetry.snapshot(Number(args.limit ?? 10) || 10);
      } else if (name === 'sya_routes') {
        payload = this.store.getRoutes();
      } else {
        writeJson(res, 200, { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown tool: ${name}` } });
        return;
      }

      writeJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] },
      });
      return;
    }

    writeJson(res, 200, { jsonrpc: '2.0', id, error: { code: -32601, message: `Unsupported method: ${method}` } });
  }
}
