import * as vscode from 'vscode';
import { SmartRouter } from './router';
import { estimateTokens } from './security';
import { ByomStore } from './store';
import {
  CanonicalContentPart,
  CanonicalMessage,
  CanonicalToolDef,
} from './types';

export interface ByomLanguageModelInfo extends vscode.LanguageModelChatInformation {
  byomModelId: string;
  isTierAlias?: boolean;
}

function convertMessageParts(
  content: readonly (
    | vscode.LanguageModelTextPart
    | vscode.LanguageModelToolResultPart
    | vscode.LanguageModelToolCallPart
    | vscode.LanguageModelDataPart
    | unknown
  )[]
): CanonicalContentPart[] {
  const parts: CanonicalContentPart[] = [];

  for (const part of content) {
    if (part instanceof vscode.LanguageModelTextPart) {
      if (part.value) {
        parts.push({ type: 'text', text: part.value });
      }
    } else if (part instanceof vscode.LanguageModelToolCallPart) {
      parts.push({
        type: 'tool_call',
        id: part.callId,
        name: part.name,
        input: part.input,
      });
    } else if (part instanceof vscode.LanguageModelToolResultPart) {
      const resultText = part.content
        .map((c) => {
          if (c instanceof vscode.LanguageModelTextPart) return c.value;
          try {
            return JSON.stringify(c);
          } catch {
            return String(c);
          }
        })
        .join('\n');
      parts.push({
        type: 'tool_result',
        toolCallId: part.callId,
        content: resultText,
      });
    } else if (part instanceof vscode.LanguageModelDataPart) {
      if (part.mimeType.startsWith('image/')) {
        parts.push({
          type: 'image',
          mimeType: part.mimeType,
          dataBase64: Buffer.from(part.data).toString('base64'),
        });
      } else {
        const asText = Buffer.from(part.data).toString('utf8');
        if (asText) {
          parts.push({ type: 'text', text: asText });
        }
      }
    }
  }

  return parts;
}

function convertMessages(messages: readonly vscode.LanguageModelChatRequestMessage[]): CanonicalMessage[] {
  const out: CanonicalMessage[] = [];
  for (const msg of messages) {
    const role: CanonicalMessage['role'] =
      msg.role === vscode.LanguageModelChatMessageRole.Assistant ? 'assistant' : 'user';
    const parts = convertMessageParts(msg.content);
    if (parts.length > 0) {
      out.push({ role, parts });
    }
  }
  return out;
}

function convertTools(
  tools: readonly vscode.LanguageModelChatTool[] | undefined
): CanonicalToolDef[] | undefined {
  if (!tools || tools.length === 0) {
    return undefined;
  }
  return tools.map((t) => ({
    name: t.name,
    description: t.description,
    parameters:
      t.inputSchema && typeof t.inputSchema === 'object'
        ? (t.inputSchema as Record<string, unknown>)
        : { type: 'object', properties: {} },
  }));
}

export class ByomChatProvider implements vscode.LanguageModelChatProvider<ByomLanguageModelInfo> {
  private readonly emitter = new vscode.EventEmitter<void>();
  public readonly onDidChangeLanguageModelChatInformation = this.emitter.event;
  private readonly storeSub: { dispose(): void };

  constructor(
    private readonly store: ByomStore,
    private readonly router: SmartRouter
  ) {
    this.storeSub = this.store.onDidChange(() => {
      this.emitter.fire();
    });
  }

  dispose(): void {
    this.storeSub.dispose();
    this.emitter.dispose();
  }

  notifyChanged(): void {
    this.emitter.fire();
  }

  provideLanguageModelChatInformation(
    _options: vscode.PrepareLanguageModelChatModelOptions,
    _token: vscode.CancellationToken
  ): vscode.ProviderResult<ByomLanguageModelInfo[]> {
    const items: ByomLanguageModelInfo[] = [];

    for (const model of this.store.getEnabledModels()) {
      const provider = this.store.getProvider(model.providerId);
      const badge = model.fast ? ' ⚡' : '';
      items.push({
        id: model.id,
        name: `${model.displayName}${badge}`,
        family: model.family || model.modelId,
        version: '1.0.0',
        detail: provider ? provider.name : model.providerId,
        tooltip: `${model.displayName} via ${provider?.name ?? model.providerId} (${provider?.protocol ?? 'openai'})`,
        maxInputTokens: model.maxInputTokens || 128000,
        maxOutputTokens: model.maxOutputTokens || 8192,
        capabilities: {
          toolCalling: model.supportsToolCalling,
          imageInput: model.supportsVision,
        },
        byomModelId: model.id,
      });
    }

    // Also expose bound tier aliases (flash_lite, flash, pro) in the native picker
    const routes = this.store.getRoutes();
    for (const tier of ['flash_lite', 'flash', 'pro'] as const) {
      const route = routes[tier];
      if (!route.primaryModelId) continue;
      const target = this.store.getModel(route.primaryModelId);
      if (!target || !target.enabled) continue;
      items.push({
        id: `tier:${tier}`,
        name: `sya ${tier} → ${target.displayName}`,
        family: `sya-${tier}`,
        version: '1.0.0',
        detail: 'Smart Router',
        tooltip: `${route.description} (Primary: ${target.displayName}, Fallbacks: ${route.fallbackModelIds.length})`,
        maxInputTokens: target.maxInputTokens || 128000,
        maxOutputTokens: target.maxOutputTokens || 8192,
        capabilities: {
          toolCalling: target.supportsToolCalling,
          imageInput: target.supportsVision,
        },
        byomModelId: tier,
        isTierAlias: true,
      });
    }

    return items;
  }

  async provideLanguageModelChatResponse(
    model: ByomLanguageModelInfo,
    messages: readonly vscode.LanguageModelChatRequestMessage[],
    options: vscode.ProvideLanguageModelChatResponseOptions,
    progress: vscode.Progress<vscode.LanguageModelResponsePart>,
    token: vscode.CancellationToken
  ): Promise<void> {
    const abort = new AbortController();
    const cancelSub = token.onCancellationRequested(() => abort.abort());

    try {
      const modelOptions = (options.modelOptions ?? {}) as Record<string, unknown>;
      const temperature =
        typeof modelOptions.temperature === 'number' ? modelOptions.temperature : undefined;
      const maxTokens =
        typeof modelOptions.max_tokens === 'number'
          ? modelOptions.max_tokens
          : typeof modelOptions.maxTokens === 'number'
            ? modelOptions.maxTokens
            : undefined;

      const canonicalReq = {
        model: model.byomModelId,
        messages: convertMessages(messages),
        tools: convertTools(options.tools),
        temperature,
        maxTokens,
        stream: true,
        source: 'vscode-lm' as const,
      };

      for await (const chunk of this.router.stream(canonicalReq, abort.signal)) {
        if (token.isCancellationRequested) break;
        if (chunk.type === 'text' && chunk.text) {
          progress.report(new vscode.LanguageModelTextPart(chunk.text));
        } else if (chunk.type === 'tool_call') {
          const inputObj =
            chunk.input && typeof chunk.input === 'object' ? chunk.input : { value: chunk.input };
          progress.report(new vscode.LanguageModelToolCallPart(chunk.id, chunk.name, inputObj));
        }
      }
    } finally {
      cancelSub.dispose();
    }
  }

  async provideTokenCount(
    _model: ByomLanguageModelInfo,
    text: string | vscode.LanguageModelChatRequestMessage,
    _token: vscode.CancellationToken
  ): Promise<number> {
    if (typeof text === 'string') {
      return estimateTokens(text);
    }
    let total = 0;
    for (const part of text.content) {
      if (part instanceof vscode.LanguageModelTextPart) {
        total += estimateTokens(part.value);
      } else if (part instanceof vscode.LanguageModelToolCallPart) {
        total += estimateTokens(JSON.stringify(part.input ?? {}));
      } else if (part instanceof vscode.LanguageModelToolResultPart) {
        for (const c of part.content) {
          if (c instanceof vscode.LanguageModelTextPart) {
            total += estimateTokens(c.value);
          }
        }
      }
    }
    return total;
  }
}
