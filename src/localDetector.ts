import { LOCAL_RUNTIMES } from './presets';
import { DiscoveredLocalModel } from './types';

export async function detectLocalModels(timeoutMs = 1500): Promise<{
  detected: DiscoveredLocalModel[];
  reachableRuntimes: string[];
}> {
  const detected: DiscoveredLocalModel[] = [];
  const reachableRuntimes: string[] = [];

  await Promise.all(
    LOCAL_RUNTIMES.map(async (rt) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetch(rt.probeUrl, {
          method: 'GET',
          signal: controller.signal,
        });
        if (!res.ok) return;
        const json = (await res.json()) as Record<string, unknown>;
        reachableRuntimes.push(rt.name);

        if (rt.probeKind === 'ollama') {
          const models = Array.isArray(json.models) ? json.models : [];
          for (const m of models) {
            const name = String((m as Record<string, unknown>).name ?? '').trim();
            if (!name) continue;
            detected.push({
              runtimeId: rt.id,
              runtimeName: rt.name,
              protocol: 'openai',
              baseUrl: rt.baseUrl,
              modelId: name,
              displayName: `${name} (${rt.name})`,
            });
          }
        } else {
          const data = Array.isArray(json.data) ? json.data : [];
          for (const m of data) {
            const id = String((m as Record<string, unknown>).id ?? '').trim();
            if (!id) continue;
            detected.push({
              runtimeId: rt.id,
              runtimeName: rt.name,
              protocol: 'openai',
              baseUrl: rt.baseUrl,
              modelId: id,
              displayName: `${id} (${rt.name})`,
            });
          }
        }
      } catch {
        // runtime not listening locally
      } finally {
        clearTimeout(timer);
      }
    })
  );

  return { detected, reachableRuntimes };
}
