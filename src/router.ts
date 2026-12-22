import crypto from 'crypto';
import { ReplayCache } from './cache';
import { estimateTokens, sanitizeHeaders, validateUpstreamUrl } from './security';
import { ByomStore } from './store';
import { TelemetryStore } from './telemetry';
import {
  buildAnthropicRequest,
  buildGeminiRequest,
  buildOpenAiRequest,
  parseAnthropicResponse,
  parseAnthropicSse,
  parseGeminiResponse,
  parseGeminiSse,
  parseOpenAiResponse,
  parseOpenAiSse,
  UpstreamHttpRequest,
} from './translators';
import {
  CanonicalChatRequest,
  CanonicalChatResponse,
  CanonicalStreamChunk,
  ModelConfig,
  ProviderConfig,
} from './types';

export interface RouterRuntimeOptions {
  cacheEnabled: boolean;
  cacheTtlSeconds: number;
  cooldownSeconds: number;
  allowRemoteHttp: boolean;
}

export class SmartRouter {
  constructor(
    private readonly store: ByomStore,
    private readonly telemetry: TelemetryStore,
    private readonly cache: ReplayCache,
    private readonly getOptions: () => RouterRuntimeOptions
  ) {}

  private buildRequest(
    provider: ProviderConfig,
    model: ModelConfig,
    apiKey: string,
    req: CanonicalChatRequest
  ): UpstreamHttpRequest {
    const extra = sanitizeHeaders(provider.extraHeaders);
    if (provider.protocol === 'anthropic') {
      return buildAnthropicRequest(provider.baseUrl, model.modelId, apiKey, extra, req, model.systemPrompt);
    }
    if (provider.protocol === 'gemini') {
      return buildGeminiRequest(provider.baseUrl, model.modelId, apiKey, extra, req, model.systemPrompt);
    }
    return buildOpenAiRequest(provider.baseUrl, model.modelId, apiKey, extra, req, model.systemPrompt);
  }

  private estimateCost(model: ModelConfig, inputTokens: number, outputTokens: number): number {
    if (!model.pricing) return 0;
    const inCost = (inputTokens / 1_000_000) * model.pricing.inputPerMillion;
    const outCost = (outputTokens / 1_000_000) * model.pricing.outputPerMillion;
    return Number((inCost + outCost).toFixed(6));
  }

  private estimatePromptTokens(req: CanonicalChatRequest): number {
    let total = 0;
    for (const msg of req.messages) {
      for (const p of msg.parts) {
        if (p.type === 'text') total += estimateTokens(p.text);
        else if (p.type === 'tool_result') total += estimateTokens(p.content);
        else if (p.type === 'tool_call') total += estimateTokens(JSON.stringify(p.input ?? ''));
      }
    }
    return total;
  }

  async complete(req: CanonicalChatRequest, signal?: AbortSignal): Promise<CanonicalChatResponse> {
    const opts = this.getOptions();
    const candidates = this.store.resolveCandidateChain(req.model);
    if (candidates.length === 0) {
      throw new Error(
        `No enabled model matched "${req.model}". Add/enable a model or assign a tier route in sya.`
      );
    }

    const start = Date.now();
    const primary = candidates[0];

    // Check replay cache for non-streaming calls
    const cacheKey = opts.cacheEnabled ? this.cache.computeKey(req, primary.id) : '';
    if (opts.cacheEnabled) {
      const hit = this.cache.get(cacheKey);
      if (hit) {
        const provider = this.store.getProvider(hit.providerId);
        this.telemetry.record({
          id: crypto.randomUUID(),
          timestamp: Date.now(),
          source: req.source,
          requestedModel: req.model,
          resolvedModel: hit.resolvedModel,
          providerId: hit.providerId,
          providerName: provider?.name ?? hit.providerId,
          keyIndex: -1,
          status: 'cached',
          latencyMs: Date.now() - start,
          inputTokens: hit.inputTokens,
          outputTokens: hit.outputTokens,
          estimatedCostUsd: 0,
          cached: true,
          attempts: 0,
        });
        return hit;
      }
    }

    let attempts = 0;
    const errors: string[] = [];

    for (const model of candidates) {
      const provider = this.store.getProvider(model.providerId);
      if (!provider || !provider.enabled) continue;

      const urlCheck = validateUpstreamUrl(provider.baseUrl, { allowRemoteHttp: opts.allowRemoteHttp });
      if (!urlCheck.ok) {
        errors.push(`${provider.name}: ${urlCheck.reason}`);
        continue;
      }

      const keyCandidates = await this.store.getAvailableKeyCandidates(provider.id);
      if (keyCandidates.length === 0) {
        errors.push(`${provider.name}: all API keys are currently on cooldown.`);
        continue;
      }

      for (const kc of keyCandidates) {
        attempts += 1;
        const upstream = this.buildRequest(provider, model, kc.apiKey, { ...req, stream: false });
        try {
          const res = await fetch(upstream.url, {
            method: 'POST',
            headers: upstream.headers,
            body: upstream.body,
            signal,
          });

          if (!res.ok) {
            const errText = (await res.text().catch(() => '')).slice(0, 400);
            const msg = `${provider.name}/${model.modelId} HTTP ${res.status}: ${errText}`;
            errors.push(msg);
            if (res.status === 429 || res.status === 503) {
              this.store.markCooldown(provider.id, kc.keyIndex, opts.cooldownSeconds, `HTTP ${res.status}`, res.status);
            }
            continue;
          }

          const json = (await res.json()) as Record<string, unknown>;
          const parsed =
            provider.protocol === 'anthropic'
              ? parseAnthropicResponse(json, model.id, provider.id)
              : provider.protocol === 'gemini'
                ? parseGeminiResponse(json, model.id, provider.id)
                : parseOpenAiResponse(json, model.id, provider.id);

          if (parsed.inputTokens === 0) parsed.inputTokens = this.estimatePromptTokens(req);
          if (parsed.outputTokens === 0) parsed.outputTokens = estimateTokens(parsed.text);

          const cost = this.estimateCost(model, parsed.inputTokens, parsed.outputTokens);
          this.telemetry.record({
            id: crypto.randomUUID(),
            timestamp: Date.now(),
            source: req.source,
            requestedModel: req.model,
            resolvedModel: model.id,
            providerId: provider.id,
            providerName: provider.name,
            keyIndex: kc.keyIndex,
            status: 'ok',
            statusCode: res.status,
            latencyMs: Date.now() - start,
            inputTokens: parsed.inputTokens,
            outputTokens: parsed.outputTokens,
            estimatedCostUsd: cost,
            cached: false,
            attempts,
          });

          if (opts.cacheEnabled && cacheKey) {
            this.cache.set(cacheKey, parsed, opts.cacheTtlSeconds);
          }

          return parsed;
        } catch (err) {
          if (signal?.aborted) {
            throw err;
          }
          const msg = `${provider.name}/${model.modelId}: ${err instanceof Error ? err.message : String(err)}`;
          errors.push(msg);
        }
      }
    }

    const finalError = errors.join(' | ') || 'All candidate providers failed.';
    this.telemetry.record({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      source: req.source,
      requestedModel: req.model,
      resolvedModel: primary.id,
      providerId: primary.providerId,
      providerName: this.store.getProvider(primary.providerId)?.name ?? primary.providerId,
      keyIndex: -1,
      status: 'error',
      latencyMs: Date.now() - start,
      inputTokens: this.estimatePromptTokens(req),
      outputTokens: 0,
      estimatedCostUsd: 0,
      cached: false,
      error: finalError,
      attempts,
    });
    throw new Error(finalError);
  }

  async *stream(
    req: CanonicalChatRequest,
    signal?: AbortSignal
  ): AsyncGenerator<CanonicalStreamChunk & { resolvedModel?: string; providerId?: string }> {
    const opts = this.getOptions();
    const candidates = this.store.resolveCandidateChain(req.model);
    if (candidates.length === 0) {
      throw new Error(
        `No enabled model matched "${req.model}". Add/enable a model or assign a tier route in sya.`
      );
    }

    const start = Date.now();
    const primary = candidates[0];
    let attempts = 0;
    const errors: string[] = [];

    for (const model of candidates) {
      const provider = this.store.getProvider(model.providerId);
      if (!provider || !provider.enabled) continue;

      const urlCheck = validateUpstreamUrl(provider.baseUrl, { allowRemoteHttp: opts.allowRemoteHttp });
      if (!urlCheck.ok) {
        errors.push(`${provider.name}: ${urlCheck.reason}`);
        continue;
      }

      const keyCandidates = await this.store.getAvailableKeyCandidates(provider.id);
      if (keyCandidates.length === 0) {
        errors.push(`${provider.name}: all API keys are currently on cooldown.`);
        continue;
      }

      for (const kc of keyCandidates) {
        attempts += 1;
        const upstream = this.buildRequest(provider, model, kc.apiKey, { ...req, stream: true });
        try {
          const res = await fetch(upstream.url, {
            method: 'POST',
            headers: upstream.headers,
            body: upstream.body,
            signal,
          });

          if (!res.ok || !res.body) {
            const errText = (await res.text().catch(() => '')).slice(0, 400);
            errors.push(`${provider.name}/${model.modelId} HTTP ${res.status}: ${errText}`);
            if (res.status === 429 || res.status === 503) {
              this.store.markCooldown(provider.id, kc.keyIndex, opts.cooldownSeconds, `HTTP ${res.status}`, res.status);
            }
            continue;
          }

          const parser =
            provider.protocol === 'anthropic'
              ? parseAnthropicSse(res.body, signal)
              : provider.protocol === 'gemini'
                ? parseGeminiSse(res.body, signal)
                : parseOpenAiSse(res.body, signal);

          let inputTokens = 0;
          let outputTokens = 0;
          let collectedText = '';

          for await (const chunk of parser) {
            if (chunk.type === 'text') collectedText += chunk.text;
            if (chunk.type === 'usage') {
              inputTokens = chunk.inputTokens || inputTokens;
              outputTokens = chunk.outputTokens || outputTokens;
            }
            yield { ...chunk, resolvedModel: model.id, providerId: provider.id };
          }

          if (inputTokens === 0) inputTokens = this.estimatePromptTokens(req);
          if (outputTokens === 0) outputTokens = estimateTokens(collectedText);

          this.telemetry.record({
            id: crypto.randomUUID(),
            timestamp: Date.now(),
            source: req.source,
            requestedModel: req.model,
            resolvedModel: model.id,
            providerId: provider.id,
            providerName: provider.name,
            keyIndex: kc.keyIndex,
            status: signal?.aborted ? 'cancelled' : 'ok',
            statusCode: res.status,
            latencyMs: Date.now() - start,
            inputTokens,
            outputTokens,
            estimatedCostUsd: this.estimateCost(model, inputTokens, outputTokens),
            cached: false,
            attempts,
          });
          return;
        } catch (err) {
          if (signal?.aborted) {
            this.telemetry.record({
              id: crypto.randomUUID(),
              timestamp: Date.now(),
              source: req.source,
              requestedModel: req.model,
              resolvedModel: model.id,
              providerId: provider.id,
              providerName: provider.name,
              keyIndex: kc.keyIndex,
              status: 'cancelled',
              latencyMs: Date.now() - start,
              inputTokens: this.estimatePromptTokens(req),
              outputTokens: 0,
              estimatedCostUsd: 0,
              cached: false,
              attempts,
            });
            return;
          }
          errors.push(`${provider.name}/${model.modelId}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    const finalError = errors.join(' | ') || 'All candidate providers failed.';
    this.telemetry.record({
      id: crypto.randomUUID(),
      timestamp: Date.now(),
      source: req.source,
      requestedModel: req.model,
      resolvedModel: primary.id,
      providerId: primary.providerId,
      providerName: this.store.getProvider(primary.providerId)?.name ?? primary.providerId,
      keyIndex: -1,
      status: 'error',
      latencyMs: Date.now() - start,
      inputTokens: this.estimatePromptTokens(req),
      outputTokens: 0,
      estimatedCostUsd: 0,
      cached: false,
      error: finalError,
      attempts,
    });
    throw new Error(finalError);
  }
}
