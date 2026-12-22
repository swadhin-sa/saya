export type ProviderProtocol = 'openai' | 'anthropic' | 'gemini';

export type TierName = 'flash_lite' | 'flash' | 'pro';

export interface ProviderConfig {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  enabled: boolean;
  isLocal: boolean;
  /** Preset ID if created from a built-in preset */
  presetId?: string;
  /** Number of stored API keys (actual secrets live only in SecretStorage) */
  keyCount: number;
  /** Optional custom non-secret headers (e.g., HTTP-Referer, X-Title for OpenRouter) */
  extraHeaders?: Record<string, string>;
  /** Optional note shown in BYOM Studio */
  note?: string;
}

export interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
}

export interface ModelConfig {
  /** Unique internal identifier (usually providerId:modelId) */
  id: string;
  /** Provider ID owning this model */
  providerId: string;
  /** Upstream model name sent to the provider API */
  modelId: string;
  /** Friendly display name shown in VS Code model picker and Studio */
  displayName: string;
  family: string;
  enabled: boolean;
  /** Opt-in Fast tag for priority/quick filter */
  fast: boolean;
  maxInputTokens: number;
  maxOutputTokens: number;
  supportsToolCalling: boolean;
  supportsVision: boolean;
  /** Optional system prompt prepended on requests to this model */
  systemPrompt?: string;
  /** Optional estimated pricing for telemetry cost calculations */
  pricing?: ModelPricing;
  /** Optional fallback model IDs (internal IDs) if this model fails/rate-limits */
  fallbacks?: string[];
}

export interface TierRoute {
  tier: TierName;
  primaryModelId?: string;
  fallbackModelIds: string[];
  description: string;
}

export interface ProviderPreset {
  id: string;
  name: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  isLocal: boolean;
  requiresKey: boolean;
  keyPlaceholder: string;
  docsHint: string;
  extraHeaders?: Record<string, string>;
  sampleModels: Array<{
    modelId: string;
    displayName: string;
    family: string;
    maxInputTokens: number;
    maxOutputTokens: number;
    supportsToolCalling: boolean;
    supportsVision: boolean;
    fast?: boolean;
    pricing?: ModelPricing;
  }>;
}

export interface ByomPersistedState {
  version: number;
  providers: ProviderConfig[];
  models: ModelConfig[];
  routes: Record<TierName, TierRoute>;
}

export interface CooldownEntry {
  providerId: string;
  keyIndex: number;
  until: number;
  reason: string;
  statusCode?: number;
}

export interface RequestMetric {
  id: string;
  timestamp: number;
  source: 'vscode-lm' | 'gateway-openai' | 'gateway-anthropic';
  requestedModel: string;
  resolvedModel: string;
  providerId: string;
  providerName: string;
  keyIndex: number;
  status: 'ok' | 'error' | 'cached' | 'cancelled';
  statusCode?: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  cached: boolean;
  error?: string;
  attempts: number;
}

export interface StatsSnapshot {
  startedAt: number;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  cachedRequests: number;
  cacheHitRate: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  totalEstimatedCostUsd: number;
  avgLatencyMs: number;
  byModel: Record<
    string,
    {
      requests: number;
      errors: number;
      cached: number;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
      avgLatencyMs: number;
    }
  >;
  byProvider: Record<
    string,
    {
      requests: number;
      errors: number;
      inputTokens: number;
      outputTokens: number;
      costUsd: number;
      avgLatencyMs: number;
    }
  >;
  recent: RequestMetric[];
}

export interface GatewayStatusSnapshot {
  running: boolean;
  host: string;
  port: number;
  url: string;
  uptimeMs: number;
  authRequired: boolean;
  cacheEnabled: boolean;
  cacheEntries: number;
  activeProviders: number;
  totalProviders: number;
  enabledModels: number;
  totalModels: number;
  activeCooldowns: CooldownEntry[];
}

export interface DoctorCheck {
  name: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface DoctorReport {
  timestamp: number;
  summary: 'healthy' | 'degraded' | 'issues';
  checks: DoctorCheck[];
}

export interface DiscoveredLocalModel {
  runtimeId: string;
  runtimeName: string;
  protocol: ProviderProtocol;
  baseUrl: string;
  modelId: string;
  displayName: string;
}

// ---------------------------------------------------------------------------
// Canonical internal chat representation used across translators & router
// ---------------------------------------------------------------------------

export type CanonicalRole = 'system' | 'user' | 'assistant' | 'tool';

export type CanonicalContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; dataBase64: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; toolCallId: string; name?: string; content: string; isError?: boolean };

export interface CanonicalMessage {
  role: CanonicalRole;
  parts: CanonicalContentPart[];
}

export interface CanonicalToolDef {
  name: string;
  description?: string;
  parameters: Record<string, unknown>;
}

export interface CanonicalChatRequest {
  model: string;
  messages: CanonicalMessage[];
  tools?: CanonicalToolDef[];
  temperature?: number;
  maxTokens?: number;
  stream: boolean;
  source: RequestMetric['source'];
}

export type CanonicalStreamChunk =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'tool_call'; id: string; name: string; input: unknown }
  | { type: 'usage'; inputTokens: number; outputTokens: number }
  | { type: 'done'; finishReason?: string };

export interface CanonicalChatResponse {
  text: string;
  thinking?: string;
  toolCalls: Array<{ id: string; name: string; input: unknown }>;
  inputTokens: number;
  outputTokens: number;
  finishReason?: string;
  resolvedModel: string;
  providerId: string;
  cached?: boolean;
}
