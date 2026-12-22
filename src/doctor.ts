import { LocalGateway } from './gateway';
import { detectLocalModels } from './localDetector';
import { validateUpstreamUrl } from './security';
import { ByomStore } from './store';
import { DoctorCheck, DoctorReport } from './types';

export async function runDoctor(
  store: ByomStore,
  gateway: LocalGateway,
  allowRemoteHttp: boolean
): Promise<DoctorReport> {
  const checks: DoctorCheck[] = [];

  // 1. Gateway status & loopback probe
  const status = gateway.getStatus();
  if (status.running) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${status.url}/health`, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        checks.push({
          name: 'Local Gateway',
          status: 'pass',
          detail: `Listening and healthy at ${status.url} (uptime ${Math.round(status.uptimeMs / 1000)}s).`,
        });
      } else {
        checks.push({
          name: 'Local Gateway',
          status: 'warn',
          detail: `Listening at ${status.url}, but /health returned HTTP ${res.status}.`,
        });
      }
    } catch (err) {
      checks.push({
        name: 'Local Gateway',
        status: 'fail',
        detail: `Failed probing ${status.url}/health: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  } else {
    checks.push({
      name: 'Local Gateway',
      status: 'warn',
      detail: 'Gateway is currently stopped. Start it from sya or run "sya: Start / Stop Local Gateway".',
    });
  }

  // 2. Auth token consistency
  if (status.authRequired) {
    const token = await store.getGatewayAuthToken();
    checks.push({
      name: 'Gateway Auth Token',
      status: token ? 'pass' : 'warn',
      detail: token
        ? 'Bearer token authentication is enabled and configured in SecretStorage.'
        : 'Auth token requirement is enabled, but no token is stored yet (all loopback requests currently allowed).',
    });
  } else {
    checks.push({
      name: 'Gateway Auth Token',
      status: 'pass',
      detail: 'Loopback-only access (bearer auth disabled).',
    });
  }

  // 3. Providers & URL safety
  const providers = store.getProviders();
  if (providers.length === 0) {
    checks.push({
      name: 'Providers',
      status: 'warn',
      detail: 'No providers configured yet. Add a preset or detect local runtimes in sya.',
    });
  } else {
    let invalidUrls = 0;
    let missingKeys = 0;
    for (const p of providers) {
      const check = validateUpstreamUrl(p.baseUrl, { allowRemoteHttp });
      if (!check.ok) {
        invalidUrls += 1;
        checks.push({
          name: `Provider URL: ${p.name}`,
          status: 'fail',
          detail: check.reason ?? 'Invalid URL',
        });
      }
      if (p.enabled && !p.isLocal && p.keyCount === 0) {
        missingKeys += 1;
      }
    }
    if (invalidUrls === 0) {
      checks.push({
        name: 'Provider URLs (SSRF Guard)',
        status: 'pass',
        detail: `All ${providers.length} provider URL(s) passed SSRF validation.`,
      });
    }
    if (missingKeys > 0) {
      checks.push({
        name: 'Remote API Keys',
        status: 'warn',
        detail: `${missingKeys} enabled remote provider(s) have no API keys saved in SecretStorage.`,
      });
    } else if (providers.some((p) => p.enabled && !p.isLocal)) {
      checks.push({
        name: 'Remote API Keys',
        status: 'pass',
        detail: 'All enabled remote providers have at least one API key in SecretStorage.',
      });
    }
  }

  // 4. Models
  const enabledModels = store.getEnabledModels();
  checks.push({
    name: 'Enabled Models',
    status: enabledModels.length > 0 ? 'pass' : 'warn',
    detail:
      enabledModels.length > 0
        ? `${enabledModels.length} model(s) active and registered in VS Code Chat model picker.`
        : 'No enabled models yet. Enable or add models in BYOM Studio.',
  });

  // 5. Tier routes
  const routes = store.getRoutes();
  const boundTiers = (['flash_lite', 'flash', 'pro'] as const).filter((t) => Boolean(routes[t].primaryModelId));
  checks.push({
    name: 'Smart Tier Routes',
    status: boundTiers.length > 0 ? 'pass' : 'warn',
    detail:
      boundTiers.length > 0
        ? `Bound tiers: ${boundTiers.join(', ')}.`
        : 'No tier aliases (flash_lite, flash, pro) assigned yet.',
  });

  // 6. Cooldowns
  const cooldowns = store.getActiveCooldowns();
  if (cooldowns.length > 0) {
    checks.push({
      name: 'Rate-Limit Cooldowns',
      status: 'warn',
      detail: `${cooldowns.length} key(s) currently cooling down due to recent HTTP 429/503 responses.`,
    });
  } else {
    checks.push({
      name: 'Rate-Limit Cooldowns',
      status: 'pass',
      detail: 'No providers or keys are in cooldown.',
    });
  }

  // 7. Local runtimes scan
  const local = await detectLocalModels(1000);
  checks.push({
    name: 'Local Runtimes',
    status: 'pass',
    detail:
      local.reachableRuntimes.length > 0
        ? `Detected ${local.reachableRuntimes.join(', ')} with ${local.detected.length} model(s).`
        : 'No local runtimes detected on default ports (Ollama 11434, LM Studio 1234, vLLM 8000, llama.cpp 8080).',
  });

  const hasFail = checks.some((c) => c.status === 'fail');
  const hasWarn = checks.some((c) => c.status === 'warn');
  return {
    timestamp: Date.now(),
    summary: hasFail ? 'issues' : hasWarn ? 'degraded' : 'healthy',
    checks,
  };
}
