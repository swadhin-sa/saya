import { createDefaultRoutes } from './presets';
import {
  ByomPersistedState,
  CooldownEntry,
  ModelConfig,
  ProviderConfig,
  TierName,
  TierRoute,
} from './types';

export interface StateStorageAdapter {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): Thenable<void> | Promise<void>;
}

export interface SecretStorageAdapter {
  get(key: string): Thenable<string | undefined> | Promise<string | undefined>;
  store(key: string, value: string): Thenable<void> | Promise<void>;
  delete(key: string): Thenable<void> | Promise<void>;
}

export function createInMemoryStorage(): StateStorageAdapter {
  const map = new Map<string, unknown>();
  return {
    get<T>(key: string): T | undefined {
      return map.get(key) as T | undefined;
    },
    async update(key: string, value: unknown): Promise<void> {
      map.set(key, value);
    },
  };
}

export function createInMemorySecrets(): SecretStorageAdapter {
  const map = new Map<string, string>();
  return {
    async get(key: string): Promise<string | undefined> {
      return map.get(key);
    },
    async store(key: string, value: string): Promise<void> {
      map.set(key, value);
    },
    async delete(key: string): Promise<void> {
      map.delete(key);
    },
  };
}

const STATE_KEY = 'sya.state.v1';
const GATEWAY_TOKEN_SECRET_KEY = 'sya.gateway.authToken';

function keyPoolSecretKey(providerId: string): string {
  return `sya.provider.${providerId}.keys`;
}

export class ByomStore {
  private state: ByomPersistedState;
  private readonly listeners = new Set<() => void>();
  private readonly keyCursor = new Map<string, number>();
  private readonly cooldowns = new Map<string, CooldownEntry>();

  constructor(
    private readonly globalState: StateStorageAdapter,
    private readonly secrets: SecretStorageAdapter
  ) {
    const saved = this.globalState.get<ByomPersistedState>(STATE_KEY);
    if (saved && Array.isArray(saved.providers) && Array.isArray(saved.models)) {
      this.state = {
        version: saved.version ?? 1,
        providers: saved.providers,
        models: saved.models,
        routes: {
          ...createDefaultRoutes(),
          ...(saved.routes ?? {}),
        },
      };
    } else {
      this.state = {
        version: 1,
        providers: [],
        models: [],
        routes: createDefaultRoutes(),
      };
    }
  }

  onDidChange(listener: () => void): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  private async persist(): Promise<void> {
    await this.globalState.update(STATE_KEY, this.state);
    for (const listener of this.listeners) {
      listener();
    }
  }

  getState(): ByomPersistedState {
    return this.state;
  }

  getProviders(): ProviderConfig[] {
    return [...this.state.providers];
  }

  getProvider(providerId: string): ProviderConfig | undefined {
    return this.state.providers.find((p) => p.id === providerId);
  }

  async upsertProvider(provider: ProviderConfig): Promise<void> {
    const idx = this.state.providers.findIndex((p) => p.id === provider.id);
    if (idx >= 0) {
      this.state.providers[idx] = { ...this.state.providers[idx], ...provider };
    } else {
      this.state.providers.push({ ...provider });
    }
    await this.persist();
  }

  async deleteProvider(providerId: string): Promise<void> {
    this.state.providers = this.state.providers.filter((p) => p.id !== providerId);
    const removedModelIds = new Set(
      this.state.models.filter((m) => m.providerId === providerId).map((m) => m.id)
    );
    this.state.models = this.state.models.filter((m) => m.providerId !== providerId);

    // Clean references in tier routes
    for (const tier of Object.keys(this.state.routes) as TierName[]) {
      const route = this.state.routes[tier];
      if (route.primaryModelId && removedModelIds.has(route.primaryModelId)) {
        route.primaryModelId = undefined;
      }
      route.fallbackModelIds = route.fallbackModelIds.filter((id) => !removedModelIds.has(id));
    }

    await this.secrets.delete(keyPoolSecretKey(providerId));
    for (const k of this.cooldowns.keys()) {
      if (k.startsWith(`${providerId}:`)) {
        this.cooldowns.delete(k);
      }
    }
    await this.persist();
  }

  getModels(): ModelConfig[] {
    return [...this.state.models];
  }

  getEnabledModels(): ModelConfig[] {
    const enabledProviders = new Set(
      this.state.providers.filter((p) => p.enabled).map((p) => p.id)
    );
    return this.state.models.filter((m) => m.enabled && enabledProviders.has(m.providerId));
  }

  getModel(modelId: string): ModelConfig | undefined {
    return this.state.models.find((m) => m.id === modelId);
  }

  async upsertModel(model: ModelConfig): Promise<void> {
    const idx = this.state.models.findIndex((m) => m.id === model.id);
    if (idx >= 0) {
      this.state.models[idx] = { ...this.state.models[idx], ...model };
    } else {
      this.state.models.push({ ...model });
    }
    await this.persist();
  }

  async deleteModel(modelId: string): Promise<void> {
    this.state.models = this.state.models.filter((m) => m.id !== modelId);
    for (const tier of Object.keys(this.state.routes) as TierName[]) {
      const route = this.state.routes[tier];
      if (route.primaryModelId === modelId) {
        route.primaryModelId = undefined;
      }
      route.fallbackModelIds = route.fallbackModelIds.filter((id) => id !== modelId);
    }
    await this.persist();
  }

  getRoutes(): Record<TierName, TierRoute> {
    return this.state.routes;
  }

  async updateRoute(tier: TierName, update: Partial<Pick<TierRoute, 'primaryModelId' | 'fallbackModelIds'>>): Promise<void> {
    const existing = this.state.routes[tier];
    this.state.routes[tier] = {
      ...existing,
      primaryModelId: update.primaryModelId === '' ? undefined : update.primaryModelId ?? existing.primaryModelId,
      fallbackModelIds: update.fallbackModelIds ?? existing.fallbackModelIds,
    };
    await this.persist();
  }

  /**
   * Resolves a requested model ID (internal ID, tier alias, or raw upstream model ID)
   * into an ordered candidate chain (primary + fallbacks), deduplicated.
   */
  resolveCandidateChain(requestedModel: string): ModelConfig[] {
    const enabledModels = this.getEnabledModels();
    const byId = new Map(enabledModels.map((m) => [m.id, m]));
    const chainIds: string[] = [];

    const lower = requestedModel.trim().toLowerCase();
    if (lower === 'flash' || lower === 'flash_lite' || lower === 'pro') {
      const route = this.state.routes[lower as TierName];
      if (route.primaryModelId) {
        chainIds.push(route.primaryModelId);
      }
      chainIds.push(...route.fallbackModelIds);
    } else {
      const direct = byId.get(requestedModel);
      if (direct) {
        chainIds.push(direct.id);
        if (direct.fallbacks?.length) {
          chainIds.push(...direct.fallbacks);
        }
      } else {
        // Allow matching by raw upstream modelId or displayName
        const byUpstream = enabledModels.find(
          (m) => m.modelId === requestedModel || m.displayName.toLowerCase() === lower
        );
        if (byUpstream) {
          chainIds.push(byUpstream.id);
          if (byUpstream.fallbacks?.length) {
            chainIds.push(...byUpstream.fallbacks);
          }
        }
      }
    }

    const seen = new Set<string>();
    const result: ModelConfig[] = [];
    for (const id of chainIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      const model = byId.get(id);
      if (model) {
        result.push(model);
      }
    }
    return result;
  }

  // -------------------------------------------------------------------------
  // SecretStorage API Key Pool & Rotation
  // -------------------------------------------------------------------------

  async getProviderKeys(providerId: string): Promise<string[]> {
    const raw = await this.secrets.get(keyPoolSecretKey(providerId));
    if (!raw) {
      return [];
    }
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((k) => String(k).trim()).filter(Boolean);
      }
    } catch {
      const trimmed = raw.trim();
      return trimmed ? [trimmed] : [];
    }
    return [];
  }

  async setProviderKeys(providerId: string, keys: string[]): Promise<void> {
    const cleaned = keys.map((k) => k.trim()).filter(Boolean);
    if (cleaned.length === 0) {
      await this.secrets.delete(keyPoolSecretKey(providerId));
    } else {
      await this.secrets.store(keyPoolSecretKey(providerId), JSON.stringify(cleaned));
    }
    const provider = this.getProvider(providerId);
    if (provider) {
      provider.keyCount = cleaned.length;
      await this.persist();
    }
  }

  async addProviderKey(providerId: string, apiKey: string): Promise<number> {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      return (await this.getProviderKeys(providerId)).length;
    }
    const existing = await this.getProviderKeys(providerId);
    if (!existing.includes(trimmed)) {
      existing.push(trimmed);
    }
    await this.setProviderKeys(providerId, existing);
    return existing.length;
  }

  async getGatewayAuthToken(): Promise<string | undefined> {
    const token = await this.secrets.get(GATEWAY_TOKEN_SECRET_KEY);
    return token?.trim() || undefined;
  }

  async setGatewayAuthToken(token: string | undefined): Promise<void> {
    const trimmed = token?.trim();
    if (!trimmed) {
      await this.secrets.delete(GATEWAY_TOKEN_SECRET_KEY);
    } else {
      await this.secrets.store(GATEWAY_TOKEN_SECRET_KEY, trimmed);
    }
  }

  /**
   * Selects available key indices in round-robin order, skipping keys in cooldown.
   */
  async getAvailableKeyCandidates(providerId: string): Promise<Array<{ keyIndex: number; apiKey: string }>> {
    const keys = await this.getProviderKeys(providerId);
    if (keys.length === 0) {
      // Local providers often need no key
      return [{ keyIndex: 0, apiKey: '' }];
    }

    const start = this.keyCursor.get(providerId) ?? 0;
    this.keyCursor.set(providerId, (start + 1) % keys.length);

    const ordered: Array<{ keyIndex: number; apiKey: string }> = [];
    for (let offset = 0; offset < keys.length; offset += 1) {
      const idx = (start + offset) % keys.length;
      if (!this.isOnCooldown(providerId, idx)) {
        ordered.push({ keyIndex: idx, apiKey: keys[idx] });
      }
    }
    return ordered;
  }

  markCooldown(providerId: string, keyIndex: number, durationSeconds: number, reason: string, statusCode?: number): void {
    const key = `${providerId}:${keyIndex}`;
    this.cooldowns.set(key, {
      providerId,
      keyIndex,
      until: Date.now() + Math.max(1, durationSeconds) * 1000,
      reason,
      statusCode,
    });
  }

  clearCooldowns(providerId?: string): void {
    if (!providerId) {
      this.cooldowns.clear();
      return;
    }
    for (const k of this.cooldowns.keys()) {
      if (k.startsWith(`${providerId}:`)) {
        this.cooldowns.delete(k);
      }
    }
  }

  isOnCooldown(providerId: string, keyIndex: number): boolean {
    const key = `${providerId}:${keyIndex}`;
    const entry = this.cooldowns.get(key);
    if (!entry) return false;
    if (Date.now() >= entry.until) {
      this.cooldowns.delete(key);
      return false;
    }
    return true;
  }

  getActiveCooldowns(): CooldownEntry[] {
    const now = Date.now();
    const out: CooldownEntry[] = [];
    for (const [k, entry] of this.cooldowns) {
      if (now >= entry.until) {
        this.cooldowns.delete(k);
      } else {
        out.push(entry);
      }
    }
    return out;
  }
}
