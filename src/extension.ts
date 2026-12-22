import * as vscode from 'vscode';
import { ReplayCache } from './cache';
import { runDoctor } from './doctor';
import { GatewayConfig, LocalGateway } from './gateway';
import { ByomChatProvider } from './lmProvider';
import { detectLocalModels } from './localDetector';
import { RouterRuntimeOptions, SmartRouter } from './router';
import { ByomStore } from './store';
import { ByomStudioPanel } from './studio/panel';
import { TelemetryStore } from './telemetry';
import { registerByomTools } from './tools';

function readConfig(): {
  gatewayEnabled: boolean;
  gateway: GatewayConfig;
  router: RouterRuntimeOptions;
} {
  const cfg = vscode.workspace.getConfiguration('sya');
  const cacheEnabled = cfg.get<boolean>('cache.enabled', true);
  return {
    gatewayEnabled: cfg.get<boolean>('gateway.enabled', true),
    gateway: {
      host: cfg.get<string>('gateway.host', '127.0.0.1'),
      port: cfg.get<number>('gateway.port', 24180),
      requireAuthToken: cfg.get<boolean>('gateway.requireAuthToken', false),
      cacheEnabled,
    },
    router: {
      cacheEnabled,
      cacheTtlSeconds: cfg.get<number>('cache.ttlSeconds', 300),
      cooldownSeconds: cfg.get<number>('routing.cooldownSeconds', 60),
      allowRemoteHttp: cfg.get<boolean>('security.allowRemoteHttp', false),
    },
  };
}

let activeGateway: LocalGateway | undefined;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const output = vscode.window.createOutputChannel('sya');
  context.subscriptions.push(output);

  const store = new ByomStore(context.globalState, context.secrets);
  const telemetry = new TelemetryStore(200);
  const cache = new ReplayCache(128);

  const router = new SmartRouter(store, telemetry, cache, () => readConfig().router);
  const gateway = new LocalGateway(store, router, telemetry, cache, () => readConfig().gateway);
  activeGateway = gateway;

  const lmProvider = new ByomChatProvider(store, router);
  context.subscriptions.push(lmProvider);

  // Register native VS Code Language Model Chat Provider (BYOK model picker)
  if (vscode.lm && typeof vscode.lm.registerLanguageModelChatProvider === 'function') {
    context.subscriptions.push(
      vscode.lm.registerLanguageModelChatProvider('sya', lmProvider)
    );
    output.appendLine('Registered LanguageModelChatProvider: sya');
  } else {
    output.appendLine('WARNING: vscode.lm.registerLanguageModelChatProvider not available in this VS Code version.');
  }

  // Register built-in telemetry tools (sya_status, sya_stats, sya_routes)
  registerByomTools(context, store, gateway, telemetry);

  // Status bar item
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  statusBar.command = 'sya.openStudio';
  context.subscriptions.push(statusBar);

  const updateStatusBar = () => {
    const status = gateway.getStatus();
    const stats = telemetry.snapshot(1);
    const icon = status.running ? '$(radio-tower)' : '$(circle-slash)';
    statusBar.text = `${icon} sya ${status.enabledModels}m`;
    statusBar.tooltip = [
      `sya (BYOM Studio)`,
      `Gateway: ${status.running ? `ON (${status.url})` : 'OFF'}`,
      `Models: ${status.enabledModels} enabled / ${status.totalModels} total`,
      `Requests: ${stats.totalRequests} (${stats.cacheHitRate}% cache hit)`,
      `Click to open sya`,
    ].join('\n');
    statusBar.show();
  };

  const studio = new ByomStudioPanel(context, store, gateway, router, telemetry, cache, () => readConfig().router.allowRemoteHttp, updateStatusBar);
  context.subscriptions.push(studio);

  context.subscriptions.push(
    store.onDidChange(() => {
      updateStatusBar();
      studio.refresh();
    })
  );

  // Commands
  context.subscriptions.push(
    vscode.commands.registerCommand('sya.openStudio', () => {
      studio.show();
    }),
    vscode.commands.registerCommand('sya.detectLocal', async () => {
      const { detected, reachableRuntimes } = await detectLocalModels(1500);
      if (detected.length === 0) {
        vscode.window.showInformationMessage(
          reachableRuntimes.length > 0
            ? `Found ${reachableRuntimes.join(', ')}, but no models were listed.`
            : 'No local LLM runtimes detected on default ports (Ollama, LM Studio, vLLM, llama.cpp).'
        );
        return;
      }
      const imported = await studio.importDetectedModels(detected);
      vscode.window.showInformationMessage(
        `sya: Detected ${detected.length} local model(s) across ${reachableRuntimes.join(', ')}. Imported ${imported} new model(s).`
      );
    }),
    vscode.commands.registerCommand('sya.toggleGateway', async () => {
      try {
        if (gateway.isRunning()) {
          await gateway.stop();
          vscode.window.showInformationMessage('sya local gateway stopped.');
        } else {
          await gateway.start();
          vscode.window.showInformationMessage(`sya local gateway listening on ${gateway.getUrl()}`);
        }
      } catch (err) {
        vscode.window.showErrorMessage(`sya gateway error: ${err instanceof Error ? err.message : String(err)}`);
      }
      updateStatusBar();
      studio.refresh();
    }),
    vscode.commands.registerCommand('sya.runDoctor', async () => {
      const report = await runDoctor(store, gateway, readConfig().router.allowRemoteHttp);
      output.appendLine(`\n--- sya Doctor (${new Date(report.timestamp).toISOString()}) [${report.summary.toUpperCase()}] ---`);
      for (const c of report.checks) {
        output.appendLine(`[${c.status.toUpperCase()}] ${c.name}: ${c.detail}`);
      }
      output.show(true);
      studio.showDoctorReport(report);
    }),
    vscode.commands.registerCommand('sya.addApiKey', async () => {
      const providers = store.getProviders();
      if (providers.length === 0) {
        const open = await vscode.window.showInformationMessage(
          'No sya providers configured yet. Open sya Studio to add one?',
          'Open Studio'
        );
        if (open === 'Open Studio') studio.show();
        return;
      }
      const picked = await vscode.window.showQuickPick(
        providers.map((p) => ({ label: p.name, description: `${p.protocol} • ${p.keyCount} key(s)`, id: p.id })),
        { placeHolder: 'Select provider to add an API key to (stored in VS Code SecretStorage)' }
      );
      if (!picked) return;
      const key = await vscode.window.showInputBox({
        prompt: `Enter API key for ${picked.label}`,
        password: true,
        ignoreFocusOut: true,
      });
      if (!key?.trim()) return;
      const count = await store.addProviderKey(picked.id, key.trim());
      vscode.window.showInformationMessage(`Added API key to ${picked.label} (pool size: ${count}).`);
    }),
    vscode.commands.registerCommand('sya.copyGatewayUrl', async () => {
      const url = `${gateway.getUrl()}/v1`;
      await vscode.env.clipboard.writeText(url);
      vscode.window.showInformationMessage(`Copied sya gateway URL: ${url}`);
    })
  );

  // React to config changes
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(async (e) => {
      if (!e.affectsConfiguration('sya.gateway')) return;
      const cfg = readConfig();
      if (!cfg.gatewayEnabled) {
        await gateway.stop();
      } else {
        try {
          await gateway.restart();
        } catch (err) {
          output.appendLine(`Failed restarting gateway: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      updateStatusBar();
      studio.refresh();
    })
  );

  // Start gateway if enabled
  if (readConfig().gatewayEnabled) {
    try {
      await gateway.start();
      output.appendLine(`sya local gateway started at ${gateway.getUrl()}`);
    } catch (err) {
      output.appendLine(`Could not start sya gateway: ${err instanceof Error ? err.message : String(err)}`);
      vscode.window.showWarningMessage(
        `sya local gateway failed to start on port ${readConfig().gateway.port}: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  updateStatusBar();
}

export async function deactivate(): Promise<void> {
  if (activeGateway) {
    await activeGateway.stop();
    activeGateway = undefined;
  }
}
