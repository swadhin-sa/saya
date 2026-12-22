import * as vscode from 'vscode';
import { LocalGateway } from './gateway';
import { ByomStore } from './store';
import { TelemetryStore } from './telemetry';

export function registerByomTools(
  context: vscode.ExtensionContext,
  store: ByomStore,
  gateway: LocalGateway,
  telemetry: TelemetryStore
): void {
  if (!vscode.lm || typeof vscode.lm.registerTool !== 'function') {
    return;
  }

  context.subscriptions.push(
    vscode.lm.registerTool('sya_status', {
      async invoke() {
        const status = gateway.getStatus();
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(JSON.stringify(status, null, 2)),
        ]);
      },
    })
  );

  context.subscriptions.push(
    vscode.lm.registerTool<{ limit?: number }>('sya_stats', {
      async invoke(options) {
        const limit = typeof options.input?.limit === 'number' ? options.input.limit : 10;
        const stats = telemetry.snapshot(limit);
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(JSON.stringify(stats, null, 2)),
        ]);
      },
    })
  );

  context.subscriptions.push(
    vscode.lm.registerTool('sya_routes', {
      async invoke() {
        const routes = store.getRoutes();
        return new vscode.LanguageModelToolResult([
          new vscode.LanguageModelTextPart(JSON.stringify(routes, null, 2)),
        ]);
      },
    })
  );
}
