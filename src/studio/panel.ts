import crypto from 'crypto';
import * as vscode from 'vscode';
import { ReplayCache } from '../cache';
import { runDoctor } from '../doctor';
import { LocalGateway } from '../gateway';
import { detectLocalModels } from '../localDetector';
import { PROVIDER_PRESETS } from '../presets';
import { SmartRouter } from '../router';
import { maskSecret, randomNonce, validateUpstreamUrl } from '../security';
import { ByomStore } from '../store';
import { TelemetryStore } from '../telemetry';
import {
  DiscoveredLocalModel,
  DoctorReport,
  ModelConfig,
  ProviderConfig,
  ProviderProtocol,
  TierName,
} from '../types';
import { getStudioHtml } from './webviewHtml';

type IncomingMsg =
  | { type: 'ready' }
  | { type: 'refresh' }
  | { type: 'toggleGateway' }
  | { type: 'detectLocal' }
  | { type: 'runDoctor' }
  | { type: 'clearCache' }
  | { type: 'resetStats' }
  | { type: 'clearCooldowns'; providerId?: string }
  | { type: 'copyText'; text: string; label?: string }
  | { type: 'addPreset'; presetId: string; apiKey?: string; importSamples?: boolean }
  | {
      type: 'saveProvider';
      provider: {
        id?: string;
        name: string;
        protocol: ProviderProtocol;
        baseUrl: string;
        isLocal: boolean;
        enabled?: boolean;
        note?: string;
        extraHeaders?: Record<string, string>;
      };
      apiKey?: string;
    }
  | { type: 'toggleProvider'; providerId: string; enabled: boolean }
  | { type: 'deleteProvider'; providerId: string }
  | { type: 'addProviderKey'; providerId: string; apiKey: string }
  | { type: 'clearProviderKeys'; providerId: string }
  | {
      type: 'saveModel';
      model: {
        id?: string;
        providerId: string;
        modelId: string;
        displayName: string;
        family?: string;
        enabled?: boolean;
        fast?: boolean;
        maxInputTokens?: number;
        maxOutputTokens?: number;
        supportsToolCalling?: boolean;
        supportsVision?: boolean;
        systemPrompt?: string;
        fallbacks?: string[];
        inputPerMillion?: number;
        outputPerMillion?: number;
      };
    }
  | { type: 'toggleModel'; modelId: string; field: 'enabled' | 'fast'; value: boolean }
  | { type: 'deleteModel'; modelId: string }
  | { type: 'testModel'; modelId: string }
  | { type: 'updateRoute'; tier: TierName; primaryModelId: string; fallbackModelIds: string[] }
  | { type: 'generateGatewayToken' }
  | { type: 'clearGatewayToken' };

export class ByomStudioPanel {
  private panel: vscode.WebviewPanel | undefined;
  private lastDoctor: DoctorReport | undefined;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly store: ByomStore,
    private readonly gateway: LocalGateway,
    private readonly router: SmartRouter,
    private readonly telemetry: TelemetryStore,
    private readonly cache: ReplayCache,
    private readonly allowRemoteHttp: () => boolean,
    private readonly onStatusChanged: () => void
  ) {}

  dispose(): void {
    this.panel?.dispose();
    this.panel = undefined;
  }

  show(): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
      void this.postSnapshot();
      return;
    }

    const panel = vscode.window.createWebviewPanel(
      'syaStudio',
      'sya',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [],
      }
    );

    const nonce = randomNonce();
    panel.webview.html = getStudioHtml(panel.webview.cspSource, nonce);

    panel.onDidDispose(() => {
      this.panel = undefined;
    });

    panel.webview.onDidReceiveMessage(
      (msg: IncomingMsg) => {
        void this.handleMessage(msg);
      },
      undefined,
      this.context.subscriptions
    );

    this.panel = panel;
  }

  refresh(): void {
    if (this.panel) {
      void this.postSnapshot();
    }
  }

  showDoctorReport(report: DoctorReport): void {
    this.lastDoctor = report;
    if (!this.panel) {
      this.show();
    }
    void this.panel?.webview.postMessage({ type: 'doctor', report });
    void this.panel?.webview.postMessage({ type: 'switchTab', tab: 'gateway' });
  }

  async importDetectedModels(detected: DiscoveredLocalModel[]): Promise<number> {
    let imported = 0;
    const providerMap = new Map<string, ProviderConfig>();
    for (const p of this.store.getProviders()) {
      providerMap.set(p.id, p);
    }

    for (const d of detected) {
      const providerId = `local-${d.runtimeId}`;
      if (!providerMap.has(providerId)) {
        const provider: ProviderConfig = {
          id: providerId,
          name: `${d.runtimeName} (Local)`,
          protocol: d.protocol,
          baseUrl: d.baseUrl,
          enabled: true,
          isLocal: true,
          presetId: d.runtimeId,
          keyCount: 0,
        };
        await this.store.upsertProvider(provider);
        providerMap.set(providerId, provider);
      }

      const internalId = `${providerId}:${d.modelId}`;
      if (!this.store.getModel(internalId)) {
        await this.store.upsertModel({
          id: internalId,
          providerId,
          modelId: d.modelId,
          displayName: d.displayName,
          family: d.modelId.split(':')[0] || d.modelId,
          enabled: true,
          fast: true,
          maxInputTokens: 32768,
          maxOutputTokens: 8192,
          supportsToolCalling: true,
          supportsVision: false,
        });
        imported += 1;
      }
    }

    this.refresh();
    return imported;
  }

  private async postSnapshot(): Promise<void> {
    if (!this.panel) return;
    const providers = this.store.getProviders();
    const maskedKeys: Record<string, string[]> = {};
    for (const p of providers) {
      const keys = await this.store.getProviderKeys(p.id);
      maskedKeys[p.id] = keys.map(maskSecret);
    }

    const gatewayToken = await this.store.getGatewayAuthToken();
    await this.panel.webview.postMessage({
      type: 'snapshot',
      data: {
        gateway: this.gateway.getStatus(),
        hasGatewayToken: Boolean(gatewayToken),
        maskedGatewayToken: gatewayToken ? maskSecret(gatewayToken) : '',
        providers,
        maskedKeys,
        models: this.store.getModels(),
        routes: this.store.getRoutes(),
        stats: this.telemetry.snapshot(40),
        presets: PROVIDER_PRESETS,
        doctor: this.lastDoctor ?? null,
      },
    });
  }

  private notify(level: 'info' | 'error', text: string): void {
    void this.panel?.webview.postMessage({ type: 'toast', level, text });
  }

  private async handleMessage(msg: IncomingMsg): Promise<void> {
    try {
      switch (msg.type) {
        case 'ready':
        case 'refresh':
          await this.postSnapshot();
          break;

        case 'toggleGateway':
          if (this.gateway.isRunning()) {
            await this.gateway.stop();
            this.notify('info', 'Local gateway stopped.');
          } else {
            await this.gateway.start();
            this.notify('info', `Gateway listening on ${this.gateway.getUrl()}`);
          }
          this.onStatusChanged();
          await this.postSnapshot();
          break;

        case 'detectLocal': {
          this.notify('info', 'Scanning localhost for Ollama, LM Studio, vLLM, and llama.cpp...');
          const res = await detectLocalModels(1500);
          if (res.detected.length === 0) {
            this.notify(
              'info',
              res.reachableRuntimes.length > 0
                ? `Found ${res.reachableRuntimes.join(', ')}, but no models are pulled/loaded.`
                : 'No local LLM runtimes detected on default ports.'
            );
          } else {
            const count = await this.importDetectedModels(res.detected);
            this.notify(
              'info',
              `Detected ${res.detected.length} model(s) (${res.reachableRuntimes.join(', ')}); imported ${count} new.`
            );
          }
          await this.postSnapshot();
          break;
        }

        case 'runDoctor': {
          const report = await runDoctor(this.store, this.gateway, this.allowRemoteHttp());
          this.lastDoctor = report;
          await this.panel?.webview.postMessage({ type: 'doctor', report });
          this.notify('info', `Doctor finished: ${report.summary.toUpperCase()}`);
          break;
        }

        case 'clearCache':
          this.cache.clear();
          this.notify('info', 'Replay cache cleared.');
          await this.postSnapshot();
          break;

        case 'resetStats':
          this.telemetry.reset();
          this.notify('info', 'Telemetry counters reset.');
          await this.postSnapshot();
          break;

        case 'clearCooldowns':
          this.store.clearCooldowns(msg.providerId);
          this.notify('info', msg.providerId ? 'Cleared cooldown for provider.' : 'Cleared all cooldowns.');
          await this.postSnapshot();
          break;

        case 'copyText':
          await vscode.env.clipboard.writeText(msg.text);
          this.notify('info', `Copied ${msg.label ?? 'to clipboard'}.`);
          break;

        case 'addPreset': {
          const preset = PROVIDER_PRESETS.find((p) => p.id === msg.presetId);
          if (!preset) {
            this.notify('error', `Unknown preset: ${msg.presetId}`);
            return;
          }
          const providerId = this.store.getProvider(preset.id)
            ? `${preset.id}-${crypto.randomBytes(2).toString('hex')}`
            : preset.id;
          const urlCheck = validateUpstreamUrl(preset.baseUrl, { allowRemoteHttp: this.allowRemoteHttp() });
          if (!urlCheck.ok) {
            this.notify('error', urlCheck.reason ?? 'Invalid preset URL');
            return;
          }

          await this.store.upsertProvider({
            id: providerId,
            name: preset.name,
            protocol: preset.protocol,
            baseUrl: urlCheck.normalized ?? preset.baseUrl,
            enabled: true,
            isLocal: preset.isLocal,
            presetId: preset.id,
            keyCount: 0,
            extraHeaders: preset.extraHeaders,
            note: preset.docsHint,
          });

          if (msg.apiKey?.trim()) {
            await this.store.addProviderKey(providerId, msg.apiKey.trim());
          }

          if (msg.importSamples !== false && preset.sampleModels.length > 0) {
            for (const s of preset.sampleModels) {
              await this.store.upsertModel({
                id: `${providerId}:${s.modelId}`,
                providerId,
                modelId: s.modelId,
                displayName: s.displayName,
                family: s.family,
                enabled: true,
                fast: Boolean(s.fast),
                maxInputTokens: s.maxInputTokens,
                maxOutputTokens: s.maxOutputTokens,
                supportsToolCalling: s.supportsToolCalling,
                supportsVision: s.supportsVision,
                pricing: s.pricing,
              });
            }
          }

          this.notify('info', `Added ${preset.name}${preset.sampleModels.length ? ` with ${preset.sampleModels.length} model(s)` : ''}.`);
          await this.postSnapshot();
          break;
        }

        case 'saveProvider': {
          const p = msg.provider;
          const urlCheck = validateUpstreamUrl(p.baseUrl, { allowRemoteHttp: this.allowRemoteHttp() });
          if (!urlCheck.ok) {
            this.notify('error', urlCheck.reason ?? 'Invalid URL');
            return;
          }
          const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom';
          const id = p.id?.trim() || `${slug}-${crypto.randomBytes(2).toString('hex')}`;
          const existing = this.store.getProvider(id);
          await this.store.upsertProvider({
            id,
            name: p.name.trim(),
            protocol: p.protocol,
            baseUrl: urlCheck.normalized ?? p.baseUrl.trim(),
            enabled: p.enabled ?? existing?.enabled ?? true,
            isLocal: Boolean(p.isLocal),
            keyCount: existing?.keyCount ?? 0,
            presetId: existing?.presetId,
            extraHeaders: p.extraHeaders ?? existing?.extraHeaders,
            note: p.note,
          });
          if (msg.apiKey?.trim()) {
            await this.store.addProviderKey(id, msg.apiKey.trim());
          }
          this.notify('info', `Saved provider "${p.name.trim()}".`);
          await this.postSnapshot();
          break;
        }

        case 'toggleProvider': {
          const existing = this.store.getProvider(msg.providerId);
          if (existing) {
            await this.store.upsertProvider({ ...existing, enabled: msg.enabled });
            await this.postSnapshot();
          }
          break;
        }

        case 'deleteProvider':
          await this.store.deleteProvider(msg.providerId);
          this.notify('info', 'Provider and its models deleted.');
          await this.postSnapshot();
          break;

        case 'addProviderKey': {
          if (!msg.apiKey.trim()) return;
          const count = await this.store.addProviderKey(msg.providerId, msg.apiKey.trim());
          this.notify('info', `API key saved to SecretStorage (pool size: ${count}).`);
          await this.postSnapshot();
          break;
        }

        case 'clearProviderKeys':
          await this.store.setProviderKeys(msg.providerId, []);
          this.notify('info', 'Removed stored API keys for provider.');
          await this.postSnapshot();
          break;

        case 'saveModel': {
          const m = msg.model;
          if (!m.providerId || !m.modelId.trim()) {
            this.notify('error', 'Provider and Model ID are required.');
            return;
          }
          const id = m.id?.trim() || `${m.providerId}:${m.modelId.trim()}`;
          const existing = this.store.getModel(id);
          const pricing =
            typeof m.inputPerMillion === 'number' || typeof m.outputPerMillion === 'number'
              ? {
                  inputPerMillion: Number(m.inputPerMillion ?? existing?.pricing?.inputPerMillion ?? 0),
                  outputPerMillion: Number(m.outputPerMillion ?? existing?.pricing?.outputPerMillion ?? 0),
                }
              : existing?.pricing;

          const config: ModelConfig = {
            id,
            providerId: m.providerId,
            modelId: m.modelId.trim(),
            displayName: m.displayName.trim() || m.modelId.trim(),
            family: m.family?.trim() || m.modelId.trim().split('/')[0] || 'custom',
            enabled: m.enabled ?? existing?.enabled ?? true,
            fast: m.fast ?? existing?.fast ?? false,
            maxInputTokens: Number(m.maxInputTokens ?? existing?.maxInputTokens ?? 128000),
            maxOutputTokens: Number(m.maxOutputTokens ?? existing?.maxOutputTokens ?? 8192),
            supportsToolCalling: m.supportsToolCalling ?? existing?.supportsToolCalling ?? true,
            supportsVision: m.supportsVision ?? existing?.supportsVision ?? false,
            systemPrompt: m.systemPrompt?.trim() || undefined,
            fallbacks: m.fallbacks ?? existing?.fallbacks,
            pricing,
          };
          await this.store.upsertModel(config);
          this.notify('info', `Saved model "${config.displayName}".`);
          await this.postSnapshot();
          break;
        }

        case 'toggleModel': {
          const existing = this.store.getModel(msg.modelId);
          if (existing) {
            await this.store.upsertModel({ ...existing, [msg.field]: msg.value });
            await this.postSnapshot();
          }
          break;
        }

        case 'deleteModel':
          await this.store.deleteModel(msg.modelId);
          this.notify('info', 'Model removed.');
          await this.postSnapshot();
          break;

        case 'testModel': {
          this.notify('info', `Testing ${msg.modelId}...`);
          const start = Date.now();
          const res = await this.router.complete({
            model: msg.modelId,
            messages: [{ role: 'user', parts: [{ type: 'text', text: 'Reply with exactly: OK' }] }],
            maxTokens: 24,
            temperature: 0,
            stream: false,
            source: 'vscode-lm',
          });
          const ms = Date.now() - start;
          this.notify(
            'info',
            `✓ ${res.resolvedModel} responded in ${ms}ms${res.cached ? ' (cached)' : ''}: "${res.text.trim().slice(0, 60)}"`
          );
          await this.postSnapshot();
          break;
        }

        case 'updateRoute':
          await this.store.updateRoute(msg.tier, {
            primaryModelId: msg.primaryModelId,
            fallbackModelIds: msg.fallbackModelIds,
          });
          this.notify('info', `Updated "${msg.tier}" tier route.`);
          await this.postSnapshot();
          break;

        case 'generateGatewayToken': {
          const token = `sya_${crypto.randomBytes(18).toString('base64url')}`;
          await this.store.setGatewayAuthToken(token);
          await vscode.env.clipboard.writeText(token);
          this.notify('info', 'Generated new gateway bearer token (saved in SecretStorage & copied).');
          await this.postSnapshot();
          break;
        }

        case 'clearGatewayToken':
          await this.store.setGatewayAuthToken(undefined);
          this.notify('info', 'Cleared gateway bearer token.');
          await this.postSnapshot();
          break;
      }
    } catch (err) {
      this.notify('error', err instanceof Error ? err.message : String(err));
      await this.postSnapshot();
    }
  }
}
