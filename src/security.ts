import crypto from 'crypto';

const BLOCKED_METADATA_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
  'metadata.goog',
  '100.100.100.200',
]);

export function isLoopbackHostname(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === '::1' || h === '0:0:0:0:0:0:0:1') {
    return true;
  }
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) {
    return true;
  }
  return false;
}

export interface UrlValidationResult {
  ok: boolean;
  normalized?: string;
  reason?: string;
  isLoopback?: boolean;
}

/**
 * SSRF guard for upstream provider URLs.
 * - Rejects non-http(s) schemes and cloud metadata hosts.
 * - Allows http:// for loopback hosts (Ollama, LM Studio, vLLM, llama.cpp).
 * - Requires https:// for remote hosts unless allowRemoteHttp is explicitly enabled.
 */
export function validateUpstreamUrl(
  rawUrl: string,
  options: { allowRemoteHttp?: boolean } = {}
): UrlValidationResult {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: false, reason: 'URL is empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: `Invalid URL: ${trimmed}` };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: `Disallowed URL scheme "${parsed.protocol}". Use https: or loopback http:.` };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (BLOCKED_METADATA_HOSTS.has(host) || host.startsWith('169.254.')) {
    return { ok: false, reason: `Blocked link-local/metadata host "${host}" (SSRF guard).` };
  }

  const loopback = isLoopbackHostname(host);
  if (parsed.protocol === 'http:' && !loopback && !options.allowRemoteHttp) {
    return {
      ok: false,
      reason: `Remote host "${host}" must use HTTPS (or enable sya.security.allowRemoteHttp).`,
    };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Embedded credentials in upstream URL are not allowed.' };
  }

  const normalized = parsed.toString().replace(/\/+$/, '');
  return { ok: true, normalized, isLoopback: loopback };
}

export function sanitizeHeaders(headers?: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headers) {
    return out;
  }
  const forbidden = new Set(['host', 'content-length', 'connection', 'transfer-encoding']);
  for (const [k, v] of Object.entries(headers)) {
    const key = k.trim();
    if (!key || forbidden.has(key.toLowerCase())) {
      continue;
    }
    // Strip CR/LF to prevent header injection
    out[key] = String(v).replace(/[\r\n]/g, '');
  }
  return out;
}

export function maskSecret(secret: string): string {
  const s = secret.trim();
  if (!s) {
    return '';
  }
  if (s.length <= 8) {
    return '••••';
  }
  return `${s.slice(0, 4)}…${s.slice(-4)}`;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) {
    // Still execute a dummy compare to keep timing flatter
    crypto.timingSafeEqual(ab, ab);
    return false;
  }
  return crypto.timingSafeEqual(ab, bb);
}

export function safeJsonParse<T = unknown>(text: string): { ok: true; value: T } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(text) as T };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }
  return Math.max(1, Math.ceil(text.length / 4));
}

export function randomNonce(): string {
  return crypto.randomBytes(16).toString('base64');
}
