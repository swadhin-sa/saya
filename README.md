# VS Code BYOM Studio

A **Bring Your Own Model (BYOM)** VS Code extension inspired by [`minhdevtry/agy-byom`](https://github.com/minhdevtry/agy-byom) — built natively for VS Code with **zero binary patching**.

## Features

- **Native VS Code Chat Model Picker (`vscode.lm.registerLanguageModelChatProvider`)**  
  Your custom models and smart tier aliases (`flash_lite`, `flash`, `pro`) appear directly inside VS Code's native Chat / Agent model picker with streaming, tool calling, vision input, and token counting.
- **Local Loopback Gateway (`http://127.0.0.1:24180`)**  
  Use the same configured models, router, key pool, and cache from any OpenAI- or Anthropic-compatible client:
  - `GET /health` — liveness probe
  - `GET /status` — gateway status, active models, cooldowns
  - `GET /stats` — requests, tokens, estimated cost, latency, cache hit rate
  - `GET /routes` — smart tier routes and fallbacks
  - `GET /v1/models` — enabled models + tier aliases
  - `POST /v1/chat/completions` — OpenAI-compatible (streaming, tool calling, replay cache)
  - `POST /v1/messages` — Anthropic-compatible messages endpoint
  - `POST /mcp` — MCP JSON-RPC telemetry endpoint (`byom_status`, `byom_stats`, `byom_routes`)
- **BYOM Studio Webview Panel**  
  Theme-matching open canvas built with `--vscode-*` variables:
  - **Models**: instant filters (`All`, `Enabled`, `Fast`, `Off`), search, monochrome toggle switches, Fast flag, Test button, edit pricing/limits/system prompt
  - **Providers**: one-click presets (**OpenRouter**, **DeepSeek**, **Anthropic**, **OpenAI**, **Google Gemini**, **Groq**, **Ollama**, **LM Studio**, **vLLM**, **llama.cpp**, Custom OpenAI/Anthropic) + multi-key pools stored in VS Code `SecretStorage`
  - **Router**: bind `flash_lite`, `flash`, and `pro` virtual tiers with automatic fallback chains and HTTP `429`/`503` key rotation & cooldowns
  - **Stats**: KPI overview, per-model breakdown, recent request log, cache clear & stats reset
  - **Gateway**: endpoint table, copyable `curl`/MCP snippets, optional Bearer token generator, live **Doctor** diagnostics
- **One-Click Local Runtime Detection**  
  Auto-discovers local models from **Ollama** (`11434`), **LM Studio** (`1234`), **vLLM** (`8000`), and **llama.cpp** (`8080`).
- **Built-in Telemetry Language Model Tools**  
  Registers `byom_status`, `byom_stats`, and `byom_routes` as VS Code LM tools.
- **Security by Default**  
  API keys and optional gateway Bearer tokens live strictly in VS Code `SecretStorage` (never in `settings.json`). Upstream URLs pass an SSRF guard that blocks metadata hosts and requires HTTPS for remote endpoints.

## Development

```bash
npm install
npm run verify   # typecheck + esbuild bundle + unit/integration tests
```

Press **`F5`** in VS Code to launch an Extension Development Host with **VS Code BYOM Studio** loaded, then run **`BYOM: Open Studio`** from the Command Palette (or click **`BYOM 0m`** in the status bar).

To package a `.vsix`:

```bash
npm run package
```

## Commands

- `BYOM: Open Studio`
- `BYOM: Detect Local Runtimes (Ollama, LM Studio, vLLM, llama.cpp)`
- `BYOM: Start / Stop Local Gateway`
- `BYOM: Run Doctor / Verify Setup`
- `BYOM: Add or Update Provider API Key`
- `BYOM: Copy Local Gateway URL`
