import { RequestMetric, StatsSnapshot } from './types';

export class TelemetryStore {
  private readonly startedAt = Date.now();
  private readonly maxRecent: number;
  private readonly recent: RequestMetric[] = [];

  private totalRequests = 0;
  private successfulRequests = 0;
  private failedRequests = 0;
  private cachedRequests = 0;
  private totalInputTokens = 0;
  private totalOutputTokens = 0;
  private totalEstimatedCostUsd = 0;
  private totalLatencyMs = 0;

  private readonly byModel = new Map<
    string,
    {
      requests: number;
      errors: number;
      cached: number;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
      totalLatencyMs: number;
    }
  >();

  private readonly byProvider = new Map<
    string,
    {
      requests: number;
      errors: number;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
      totalLatencyMs: number;
    }
  >();

  constructor(maxRecent = 200) {
    this.maxRecent = maxRecent;
  }

  record(metric: RequestMetric): void {
    this.totalRequests += 1;
    if (metric.status === 'ok' || metric.status === 'cached') {
      this.successfulRequests += 1;
    } else if (metric.status === 'error') {
      this.failedRequests += 1;
    }
    if (metric.cached || metric.status === 'cached') {
      this.cachedRequests += 1;
    }

    this.totalInputTokens += metric.inputTokens;
    this.totalOutputTokens += metric.outputTokens;
    this.totalEstimatedCostUsd += metric.estimatedCostUsd;
    this.totalLatencyMs += metric.latencyMs;

    const mKey = metric.resolvedModel || metric.requestedModel;
    const mAgg = this.byModel.get(mKey) ?? {
      requests: 0,
      errors: 0,
      cached: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      totalLatencyMs: 0,
    };
    mAgg.requests += 1;
    if (metric.status === 'error') mAgg.errors += 1;
    if (metric.cached) mAgg.cached += 1;
    mAgg.inputTokens += metric.inputTokens;
    mAgg.outputTokens += metric.outputTokens;
    mAgg.costUsd += metric.estimatedCostUsd;
    mAgg.totalLatencyMs += metric.latencyMs;
    this.byModel.set(mKey, mAgg);

    const pKey = metric.providerName || metric.providerId || 'unknown';
    const pAgg = this.byProvider.get(pKey) ?? {
      requests: 0,
      errors: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      totalLatencyMs: 0,
    };
    pAgg.requests += 1;
    if (metric.status === 'error') pAgg.errors += 1;
    pAgg.inputTokens += metric.inputTokens;
    pAgg.outputTokens += metric.outputTokens;
    pAgg.costUsd += metric.estimatedCostUsd;
    pAgg.totalLatencyMs += metric.latencyMs;
    this.byProvider.set(pKey, pAgg);

    this.recent.unshift(metric);
    if (this.recent.length > this.maxRecent) {
      this.recent.length = this.maxRecent;
    }
  }

  snapshot(limit = 30): StatsSnapshot {
    const byModelObj: StatsSnapshot['byModel'] = {};
    for (const [k, v] of this.byModel) {
      byModelObj[k] = {
        requests: v.requests,
        errors: v.errors,
        cached: v.cached,
        inputTokens: v.inputTokens,
        outputTokens: v.outputTokens,
        costUsd: v.costUsd,
        avgLatencyMs: v.requests > 0 ? Math.round(v.totalLatencyMs / v.requests) : 0,
      };
    }

    const byProviderObj: StatsSnapshot['byProvider'] = {};
    for (const [k, v] of this.byProvider) {
      byProviderObj[k] = {
        requests: v.requests,
        errors: v.errors,
        inputTokens: v.inputTokens,
        outputTokens: v.outputTokens,
        costUsd: v.costUsd,
        avgLatencyMs: v.requests > 0 ? Math.round(v.totalLatencyMs / v.requests) : 0,
      };
    }

    return {
      startedAt: this.startedAt,
      totalRequests: this.totalRequests,
      successfulRequests: this.successfulRequests,
      failedRequests: this.failedRequests,
      cachedRequests: this.cachedRequests,
      cacheHitRate:
        this.totalRequests > 0
          ? Number(((this.cachedRequests / this.totalRequests) * 100).toFixed(1))
          : 0,
      totalInputTokens: this.totalInputTokens,
      totalOutputTokens: this.totalOutputTokens,
      totalEstimatedCostUsd: Number(this.totalEstimatedCostUsd.toFixed(6)),
      avgLatencyMs:
        this.totalRequests > 0 ? Math.round(this.totalLatencyMs / this.totalRequests) : 0,
      byModel: byModelObj,
      byProvider: byProviderObj,
      recent: this.recent.slice(0, Math.max(1, limit)),
    };
  }

  reset(): void {
    this.recent.length = 0;
    this.totalRequests = 0;
    this.successfulRequests = 0;
    this.failedRequests = 0;
    this.cachedRequests = 0;
    this.totalInputTokens = 0;
    this.totalOutputTokens = 0;
    this.totalEstimatedCostUsd = 0;
    this.totalLatencyMs = 0;
    this.byModel.clear();
    this.byProvider.clear();
  }
}
