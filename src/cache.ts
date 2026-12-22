import crypto from 'crypto';
import { CanonicalChatRequest, CanonicalChatResponse } from './types';

interface CacheEntry {
  key: string;
  value: CanonicalChatResponse;
  expiresAt: number;
}

/**
 * Bounded LRU + TTL replay cache for identical non-streaming requests.
 */
export class ReplayCache {
  private readonly entries = new Map<string, CacheEntry>();
  private readonly maxEntries: number;

  constructor(maxEntries = 128) {
    this.maxEntries = maxEntries;
  }

  computeKey(req: CanonicalChatRequest, resolvedModelId: string): string {
    const payload = JSON.stringify({
      model: resolvedModelId,
      messages: req.messages,
      tools: req.tools ?? null,
      temperature: req.temperature ?? null,
      maxTokens: req.maxTokens ?? null,
    });
    return crypto.createHash('sha256').update(payload).digest('hex');
  }

  get(key: string): CanonicalChatResponse | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    if (Date.now() > entry.expiresAt) {
      this.entries.delete(key);
      return undefined;
    }
    // Refresh LRU order
    this.entries.delete(key);
    this.entries.set(key, entry);
    return { ...entry.value, cached: true };
  }

  set(key: string, value: CanonicalChatResponse, ttlSeconds: number): void {
    if (ttlSeconds <= 0) {
      return;
    }
    if (this.entries.has(key)) {
      this.entries.delete(key);
    } else if (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey !== undefined) {
        this.entries.delete(oldestKey);
      }
    }
    this.entries.set(key, {
      key,
      value: { ...value, cached: false },
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  clear(): void {
    this.entries.clear();
  }

  size(): number {
    this.prune();
    return this.entries.size;
  }

  private prune(): void {
    const now = Date.now();
    for (const [k, entry] of this.entries) {
      if (now > entry.expiresAt) {
        this.entries.delete(k);
      }
    }
  }
}
