export function getStudioHtml(cspSource: string, nonce: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; img-src ${cspSource} data:;" />
<title>sya</title>
<style nonce="${nonce}">
  :root {
    --bg: var(--vscode-editor-background);
    --fg: var(--vscode-editor-foreground);
    --muted: var(--vscode-descriptionForeground);
    --card: var(--vscode-editorWidget-background, var(--vscode-sideBar-background));
    --border: var(--vscode-widget-border, var(--vscode-panel-border, rgba(128,128,128,0.28)));
    --input-bg: var(--vscode-input-background);
    --input-fg: var(--vscode-input-foreground);
    --input-border: var(--vscode-input-border, rgba(128,128,128,0.35));
    --btn-bg: var(--vscode-button-background);
    --btn-fg: var(--vscode-button-foreground);
    --btn-hover: var(--vscode-button-hoverBackground);
    --btn-sec-bg: var(--vscode-button-secondaryBackground);
    --btn-sec-fg: var(--vscode-button-secondaryForeground);
    --badge-bg: var(--vscode-badge-background);
    --badge-fg: var(--vscode-badge-foreground);
    --ok: var(--vscode-testing-iconPassed, #3fb950);
    --warn: var(--vscode-editorWarning-foreground, #d29922);
    --err: var(--vscode-testing-iconFailed, #f85149);
    --radius: 8px;
  }

  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--fg);
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
    font-size: 13px;
    line-height: 1.45;
  }

  .app {
    max-width: 1120px;
    margin: 0 auto;
    padding: 20px 24px 48px;
  }

  /* Header */
  .header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--border);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .brand h1 {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }
  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 2px 9px;
    border-radius: 999px;
    border: 1px solid var(--border);
    font-size: 11px;
    cursor: pointer;
    background: var(--card);
    color: var(--fg);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--muted);
  }
  .dot.on { background: var(--ok); }
  .dot.off { background: var(--err); }
  .header-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  /* Buttons & Inputs */
  button {
    font-family: inherit;
    font-size: 12px;
    padding: 5px 11px;
    border-radius: 5px;
    border: 1px solid transparent;
    background: var(--btn-bg);
    color: var(--btn-fg);
    cursor: pointer;
    white-space: nowrap;
  }
  button:hover { background: var(--btn-hover); }
  button.sec {
    background: var(--btn-sec-bg);
    color: var(--btn-sec-fg);
    border-color: var(--border);
  }
  button.sec:hover { opacity: 0.9; }
  button.ghost {
    background: transparent;
    color: var(--fg);
    border-color: var(--border);
  }
  button.ghost:hover { background: var(--card); }
  button.danger {
    background: transparent;
    color: var(--err);
    border-color: var(--border);
  }
  button.sm {
    padding: 3px 8px;
    font-size: 11px;
  }

  input, select, textarea {
    font-family: inherit;
    font-size: 12px;
    background: var(--input-bg);
    color: var(--input-fg);
    border: 1px solid var(--input-border);
    border-radius: 5px;
    padding: 5px 8px;
    outline: none;
  }
  input:focus, select:focus, textarea:focus {
    border-color: var(--vscode-focusBorder, var(--btn-bg));
  }

  /* Tabs */
  .tabs {
    display: flex;
    gap: 4px;
    margin: 14px 0 18px;
    border-bottom: 1px solid var(--border);
  }
  .tab {
    background: transparent;
    color: var(--muted);
    border: none;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    padding: 8px 14px;
    font-size: 13px;
    font-weight: 500;
  }
  .tab:hover { background: transparent; color: var(--fg); }
  .tab.active {
    color: var(--fg);
    border-bottom-color: var(--fg);
  }

  .panel { display: none; }
  .panel.active { display: block; }

  /* Filter toolbar */
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin-bottom: 14px;
  }
  .chips { display: flex; gap: 6px; flex-wrap: wrap; }
  .chip {
    background: transparent;
    color: var(--muted);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 3px 10px;
    font-size: 11px;
  }
  .chip.active {
    background: var(--fg);
    color: var(--bg);
    border-color: var(--fg);
  }

  /* Cards & Lists */
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(310px, 1fr));
    gap: 12px;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 13px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .card-top {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 8px;
  }
  .card-title {
    font-weight: 600;
    font-size: 13px;
    word-break: break-word;
  }
  .sub {
    color: var(--muted);
    font-size: 11px;
    word-break: break-all;
  }
  .badges {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
    align-items: center;
  }
  .badge {
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 4px;
    border: 1px solid var(--border);
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .badge.solid {
    background: var(--badge-bg);
    color: var(--badge-fg);
    border-color: transparent;
  }
  .badge.ok { color: var(--ok); border-color: var(--ok); }
  .badge.warn { color: var(--warn); border-color: var(--warn); }
  .badge.err { color: var(--err); border-color: var(--err); }

  .card-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 4px;
    align-items: center;
    justify-content: space-between;
  }

  /* Monochrome toggle switch */
  .switch {
    position: relative;
    display: inline-block;
    width: 30px;
    height: 16px;
    flex-shrink: 0;
  }
  .switch input { opacity: 0; width: 0; height: 0; }
  .slider {
    position: absolute;
    inset: 0;
    background: rgba(128,128,128,0.35);
    border-radius: 999px;
    cursor: pointer;
    transition: background 0.15s;
  }
  .slider::before {
    content: "";
    position: absolute;
    height: 12px;
    width: 12px;
    left: 2px;
    top: 2px;
    border-radius: 50%;
    background: var(--bg);
    transition: transform 0.15s;
  }
  .switch input:checked + .slider { background: var(--fg); }
  .switch input:checked + .slider::before { transform: translateX(14px); }

  /* KPI Stats */
  .kpis {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 10px;
    margin-bottom: 18px;
  }
  .kpi {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 12px;
  }
  .kpi-label { font-size: 11px; color: var(--muted); }
  .kpi-val { font-size: 20px; font-weight: 600; margin-top: 3px; }

  /* Tables */
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
    margin-top: 8px;
  }
  th, td {
    text-align: left;
    padding: 7px 8px;
    border-bottom: 1px solid var(--border);
  }
  th { color: var(--muted); font-weight: 500; font-size: 11px; }

  /* Code blocks */
  pre {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 10px 12px;
    overflow-x: auto;
    font-family: var(--vscode-editor-font-family, Consolas, monospace);
    font-size: 11.5px;
    margin: 6px 0;
  }

  /* Inline form */
  .form-box {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 14px;
    margin-bottom: 16px;
  }
  .form-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 10px;
    margin-top: 10px;
  }
  .field { display: flex; flex-direction: column; gap: 4px; }
  .field label { font-size: 11px; color: var(--muted); }
  .form-footer {
    display: flex;
    gap: 8px;
    margin-top: 12px;
    justify-content: flex-end;
  }

  .empty {
    border: 1px dashed var(--border);
    border-radius: var(--radius);
    padding: 28px 20px;
    text-align: center;
    color: var(--muted);
  }

  .section-title {
    font-size: 13px;
    font-weight: 600;
    margin: 18px 0 10px;
  }

  /* Toast */
  .toast {
    position: fixed;
    bottom: 18px;
    right: 20px;
    background: var(--card);
    color: var(--fg);
    border: 1px solid var(--border);
    border-left: 3px solid var(--fg);
    border-radius: 6px;
    padding: 9px 14px;
    font-size: 12px;
    max-width: 420px;
    box-shadow: 0 4px 16px rgba(0,0,0,0.28);
    opacity: 0;
    transform: translateY(8px);
    pointer-events: none;
    transition: all 0.18s ease;
    z-index: 99;
  }
  .toast.show { opacity: 1; transform: translateY(0); }
  .toast.error { border-left-color: var(--err); }
</style>
</head>
<body>
<div class="app">
  <div class="header">
    <div class="brand">
      <h1>sya</h1>
      <span id="gwPill" class="status-pill" title="Click to copy gateway URL">
        <span id="gwDot" class="dot"></span>
        <span id="gwLabel">Gateway...</span>
      </span>
    </div>
    <div class="header-actions">
      <button class="sec" id="btnDetectLocal">Detect Local</button>
      <button class="sec" id="btnRunDoctor">Run Doctor</button>
      <button class="sec" id="btnToggleGw">Stop Gateway</button>
      <button class="ghost" id="btnRefresh">Refresh</button>
    </div>
  </div>

  <div class="tabs">
    <button class="tab active" data-tab="models">Models</button>
    <button class="tab" data-tab="providers">Providers</button>
    <button class="tab" data-tab="router">Router</button>
    <button class="tab" data-tab="stats">Stats</button>
    <button class="tab" data-tab="gateway">Gateway</button>
  </div>

  <div id="tab-models" class="panel active"></div>
  <div id="tab-providers" class="panel"></div>
  <div id="tab-router" class="panel"></div>
  <div id="tab-stats" class="panel"></div>
  <div id="tab-gateway" class="panel"></div>
</div>

<div id="toast" class="toast"></div>

<script nonce="${nonce}">
(function () {
  const vscode = acquireVsCodeApi();
  let state = null;
  let activeTab = 'models';
  let modelFilter = 'all';
  let modelSearch = '';
  let showAddModel = false;
  let showAddProvider = false;
  let editingModelId = null;

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(level, text) {
    const el = document.getElementById('toast');
    el.textContent = text;
    el.className = 'toast show' + (level === 'error' ? ' error' : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, 4200);
  }

  function switchTab(tab) {
    activeTab = tab;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'tab-' + tab));
    render();
  }

  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  document.getElementById('btnDetectLocal').addEventListener('click', () => vscode.postMessage({ type: 'detectLocal' }));
  document.getElementById('btnRunDoctor').addEventListener('click', () => {
    vscode.postMessage({ type: 'runDoctor' });
    switchTab('gateway');
  });
  document.getElementById('btnToggleGw').addEventListener('click', () => vscode.postMessage({ type: 'toggleGateway' }));
  document.getElementById('btnRefresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
  document.getElementById('gwPill').addEventListener('click', () => {
    if (state?.gateway?.url) {
      vscode.postMessage({ type: 'copyText', text: state.gateway.url + '/v1', label: 'gateway URL' });
    }
  });

  function renderHeader() {
    if (!state) return;
    const gw = state.gateway;
    document.getElementById('gwDot').className = 'dot ' + (gw.running ? 'on' : 'off');
    document.getElementById('gwLabel').textContent = gw.running ? gw.url.replace('http://', '') : 'Gateway OFF';
    document.getElementById('btnToggleGw').textContent = gw.running ? 'Stop Gateway' : 'Start Gateway';
  }

  function renderModels() {
    const root = document.getElementById('tab-models');
    const providers = state.providers || [];
    const providerMap = Object.fromEntries(providers.map(p => [p.id, p]));
    const allModels = state.models || [];

    const filtered = allModels.filter(m => {
      if (modelFilter === 'enabled' && !m.enabled) return false;
      if (modelFilter === 'fast' && !m.fast) return false;
      if (modelFilter === 'off' && m.enabled) return false;
      if (modelSearch) {
        const q = modelSearch.toLowerCase();
        const pn = (providerMap[m.providerId]?.name || '').toLowerCase();
        if (!m.displayName.toLowerCase().includes(q) && !m.modelId.toLowerCase().includes(q) && !pn.includes(q)) {
          return false;
        }
      }
      return true;
    });

    const editModel = editingModelId ? allModels.find(m => m.id === editingModelId) : null;

    let html = \`
      <div class="toolbar">
        <div class="chips">
          \${['all', 'enabled', 'fast', 'off'].map(f => \`
            <button class="chip \${modelFilter === f ? 'active' : ''}" data-filter="\${f}">
              \${f === 'all' ? 'All (' + allModels.length + ')' :
                f === 'enabled' ? 'Enabled (' + allModels.filter(x => x.enabled).length + ')' :
                f === 'fast' ? 'Fast (' + allModels.filter(x => x.fast).length + ')' :
                'Off (' + allModels.filter(x => !x.enabled).length + ')'}
            </button>\`).join('')}
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <input id="modelSearch" type="text" placeholder="Filter models..." value="\${esc(modelSearch)}" />
          <button id="btnShowAddModel">+ Add Model</button>
        </div>
      </div>\`;

    if (showAddModel || editModel) {
      if (providers.length === 0) {
        html += \`<div class="form-box">Add a provider first in the <b>Providers</b> tab (or click <b>Detect Local</b>).</div>\`;
      } else {
        const m = editModel || { providerId: providers[0].id, modelId: '', displayName: '', maxInputTokens: 128000, maxOutputTokens: 8192, supportsToolCalling: true, supportsVision: false, fast: false, systemPrompt: '' };
        html += \`
        <div class="form-box">
          <b>\${editModel ? 'Edit Model' : 'Add Custom Model'}</b>
          <div class="form-grid">
            <div class="field">
              <label>Provider</label>
              <select id="mProvider" \${editModel ? 'disabled' : ''}>
                \${providers.map(p => \`<option value="\${esc(p.id)}" \${p.id === m.providerId ? 'selected' : ''}>\${esc(p.name)} (\${p.protocol})</option>\`).join('')}
              </select>
            </div>
            <div class="field">
              <label>Upstream Model ID</label>
              <input id="mModelId" value="\${esc(m.modelId)}" placeholder="e.g. deepseek-chat" />
            </div>
            <div class="field">
              <label>Display Name</label>
              <input id="mDisplay" value="\${esc(m.displayName)}" placeholder="Shown in VS Code picker" />
            </div>
            <div class="field">
              <label>Max Input / Output Tokens</label>
              <div style="display:flex;gap:6px;">
                <input id="mMaxIn" type="number" value="\${m.maxInputTokens}" style="width:50%" />
                <input id="mMaxOut" type="number" value="\${m.maxOutputTokens}" style="width:50%" />
              </div>
            </div>
            <div class="field">
              <label>Price ($ / 1M Input / Output)</label>
              <div style="display:flex;gap:6px;">
                <input id="mPriceIn" type="number" step="0.01" value="\${m.pricing?.inputPerMillion ?? ''}" placeholder="In" style="width:50%" />
                <input id="mPriceOut" type="number" step="0.01" value="\${m.pricing?.outputPerMillion ?? ''}" placeholder="Out" style="width:50%" />
              </div>
            </div>
            <div class="field">
              <label>Capabilities</label>
              <div style="display:flex;gap:12px;padding-top:6px;font-size:12px;">
                <label><input type="checkbox" id="mTools" \${m.supportsToolCalling ? 'checked' : ''} /> Tools</label>
                <label><input type="checkbox" id="mVision" \${m.supportsVision ? 'checked' : ''} /> Vision</label>
                <label><input type="checkbox" id="mFast" \${m.fast ? 'checked' : ''} /> Fast</label>
              </div>
            </div>
          </div>
          <div class="field" style="margin-top:10px;">
            <label>Optional System Prompt Prefix</label>
            <textarea id="mSysPrompt" rows="2" placeholder="Optional instructions prepended to requests for this model...">\${esc(m.systemPrompt || '')}</textarea>
          </div>
          <div class="form-footer">
            <button class="ghost" id="btnCancelModel">Cancel</button>
            <button id="btnSaveModel">Save Model</button>
          </div>
        </div>\`;
      }
    }

    if (filtered.length === 0) {
      html += \`<div class="empty">
        \${allModels.length === 0
          ? 'No models configured yet. Click <b>Detect Local</b> for Ollama/LM Studio/vLLM, or open <b>Providers</b> to add OpenRouter, DeepSeek, Anthropic, OpenAI, or Gemini.'
          : 'No models match this filter.'}
      </div>\`;
    } else {
      html += '<div class="grid">' + filtered.map(m => {
        const p = providerMap[m.providerId];
        return \`
        <div class="card">
          <div class="card-top">
            <div>
              <div class="card-title">\${esc(m.displayName)}</div>
              <div class="sub">\${esc(m.modelId)}</div>
            </div>
            <label class="switch" title="Enable in VS Code Chat model picker">
              <input type="checkbox" data-toggle-model="\${esc(m.id)}" \${m.enabled ? 'checked' : ''} />
              <span class="slider"></span>
            </label>
          </div>
          <div class="badges">
            <span class="badge solid">\${esc(p ? p.name : m.providerId)}</span>
            <span class="badge">\${esc(p ? p.protocol : 'openai')}</span>
            \${m.fast ? '<span class="badge ok">Fast</span>' : ''}
            \${m.supportsToolCalling ? '<span class="badge">Tools</span>' : ''}
            \${m.supportsVision ? '<span class="badge">Vision</span>' : ''}
          </div>
          <div class="sub">\${Math.round(m.maxInputTokens / 1000)}k in • \${Math.round(m.maxOutputTokens / 1000)}k out\${m.pricing ? \` • $\${m.pricing.inputPerMillion}/$\${m.pricing.outputPerMillion} per 1M\` : ''}</div>
          <div class="card-actions">
            <div style="display:flex;gap:5px;">
              <button class="sec sm" data-test-model="\${esc(m.id)}">Test</button>
              <button class="ghost sm" data-fast-model="\${esc(m.id)}" data-fast-val="\${!m.fast}">\${m.fast ? 'Unmark Fast' : 'Fast'}</button>
            </div>
            <div style="display:flex;gap:5px;">
              <button class="ghost sm" data-edit-model="\${esc(m.id)}">Edit</button>
              <button class="danger sm" data-del-model="\${esc(m.id)}">Delete</button>
            </div>
          </div>
        </div>\`;
      }).join('') + '</div>';
    }

    root.innerHTML = html;

    root.querySelectorAll('[data-filter]').forEach(el => {
      el.addEventListener('click', () => { modelFilter = el.dataset.filter; renderModels(); });
    });
    const searchEl = root.querySelector('#modelSearch');
    if (searchEl) {
      searchEl.addEventListener('input', e => { modelSearch = e.target.value; renderModels(); });
      searchEl.focus();
      const len = searchEl.value.length;
      searchEl.setSelectionRange(len, len);
    }
    const addBtn = root.querySelector('#btnShowAddModel');
    if (addBtn) addBtn.addEventListener('click', () => { editingModelId = null; showAddModel = !showAddModel; renderModels(); });
    const cancelBtn = root.querySelector('#btnCancelModel');
    if (cancelBtn) cancelBtn.addEventListener('click', () => { editingModelId = null; showAddModel = false; renderModels(); });
    const saveBtn = root.querySelector('#btnSaveModel');
    if (saveBtn) {
      saveBtn.addEventListener('click', () => {
        const pIn = root.querySelector('#mPriceIn').value;
        const pOut = root.querySelector('#mPriceOut').value;
        vscode.postMessage({
          type: 'saveModel',
          model: {
            id: editModel ? editModel.id : undefined,
            providerId: editModel ? editModel.providerId : root.querySelector('#mProvider').value,
            modelId: root.querySelector('#mModelId').value,
            displayName: root.querySelector('#mDisplay').value,
            maxInputTokens: Number(root.querySelector('#mMaxIn').value) || 128000,
            maxOutputTokens: Number(root.querySelector('#mMaxOut').value) || 8192,
            supportsToolCalling: root.querySelector('#mTools').checked,
            supportsVision: root.querySelector('#mVision').checked,
            fast: root.querySelector('#mFast').checked,
            systemPrompt: root.querySelector('#mSysPrompt').value,
            inputPerMillion: pIn !== '' ? Number(pIn) : undefined,
            outputPerMillion: pOut !== '' ? Number(pOut) : undefined,
          }
        });
        editingModelId = null;
        showAddModel = false;
      });
    }
    root.querySelectorAll('[data-toggle-model]').forEach(el => {
      el.addEventListener('change', () => vscode.postMessage({ type: 'toggleModel', modelId: el.dataset.toggleModel, field: 'enabled', value: el.checked }));
    });
    root.querySelectorAll('[data-fast-model]').forEach(el => {
      el.addEventListener('click', () => vscode.postMessage({ type: 'toggleModel', modelId: el.dataset.fastModel, field: 'fast', value: el.dataset.fastVal === 'true' }));
    });
    root.querySelectorAll('[data-test-model]').forEach(el => {
      el.addEventListener('click', () => vscode.postMessage({ type: 'testModel', modelId: el.dataset.testModel }));
    });
    root.querySelectorAll('[data-edit-model]').forEach(el => {
      el.addEventListener('click', () => { editingModelId = el.dataset.editModel; showAddModel = false; renderModels(); });
    });
    root.querySelectorAll('[data-del-model]').forEach(el => {
      el.addEventListener('click', () => vscode.postMessage({ type: 'deleteModel', modelId: el.dataset.delModel }));
    });
  }

  function renderProviders() {
    const root = document.getElementById('tab-providers');
    const providers = state.providers || [];
    const maskedKeys = state.maskedKeys || {};
    const presets = state.presets || [];
    const cooldowns = state.gateway?.activeCooldowns || [];

    let html = \`
      <div class="toolbar">
        <b>Configured Providers (\${providers.length})</b>
        <button id="btnShowAddProvider">+ Custom Provider</button>
      </div>\`;

    if (showAddProvider) {
      html += \`
      <div class="form-box">
        <b>Add Custom Provider</b>
        <div class="form-grid">
          <div class="field"><label>Name</label><input id="pName" placeholder="e.g. My Gateway" /></div>
          <div class="field">
            <label>Protocol</label>
            <select id="pProtocol">
              <option value="openai">OpenAI Chat Completions</option>
              <option value="anthropic">Anthropic Messages</option>
              <option value="gemini">Google Gemini</option>
            </select>
          </div>
          <div class="field"><label>Base URL</label><input id="pUrl" placeholder="https://api.example.com/v1" /></div>
          <div class="field"><label>API Key (SecretStorage)</label><input id="pKey" type="password" placeholder="Optional for local" /></div>
        </div>
        <div style="margin-top:8px;">
          <label><input type="checkbox" id="pLocal" /> Local runtime (no key required, allows loopback HTTP)</label>
        </div>
        <div class="form-footer">
          <button class="ghost" id="btnCancelProvider">Cancel</button>
          <button id="btnSaveProvider">Save Provider</button>
        </div>
      </div>\`;
    }

    if (providers.length === 0) {
      html += '<div class="empty">No providers added yet. Pick a preset below to get started in one click.</div>';
    } else {
      html += '<div class="grid">' + providers.map(p => {
        const keys = maskedKeys[p.id] || [];
        const pCool = cooldowns.filter(c => c.providerId === p.id);
        return \`
        <div class="card">
          <div class="card-top">
            <div>
              <div class="card-title">\${esc(p.name)}</div>
              <div class="sub">\${esc(p.baseUrl)}</div>
            </div>
            <label class="switch">
              <input type="checkbox" data-toggle-provider="\${esc(p.id)}" \${p.enabled ? 'checked' : ''} />
              <span class="slider"></span>
            </label>
          </div>
          <div class="badges">
            <span class="badge solid">\${esc(p.protocol)}</span>
            <span class="badge">\${p.isLocal ? 'local' : 'remote'}</span>
            <span class="badge \${!p.isLocal && keys.length === 0 ? 'warn' : ''}">\${keys.length} key(s)</span>
            \${pCool.length > 0 ? \`<span class="badge err">\${pCool.length} cooling down</span>\` : ''}
          </div>
          \${keys.length > 0 ? \`<div class="sub">Pool: \${keys.map(k => esc(k)).join(', ')}</div>\` : ''}
          <div style="display:flex;gap:6px;margin-top:2px;">
            <input type="password" placeholder="Add API key to pool..." data-key-input="\${esc(p.id)}" style="flex:1;" />
            <button class="sec sm" data-add-key="\${esc(p.id)}">Add Key</button>
          </div>
          <div class="card-actions">
            <div style="display:flex;gap:5px;">
              \${keys.length > 0 ? \`<button class="ghost sm" data-clear-keys="\${esc(p.id)}">Clear Keys</button>\` : ''}
              \${pCool.length > 0 ? \`<button class="ghost sm" data-clear-cool="\${esc(p.id)}">Reset Cooldown</button>\` : ''}
            </div>
            <button class="danger sm" data-del-provider="\${esc(p.id)}">Delete</button>
          </div>
        </div>\`;
      }).join('') + '</div>';
    }

    html += '<div class="section-title">Quick-Add Presets</div><div class="grid">';
    html += presets.map(pr => \`
      <div class="card">
        <div class="card-top">
          <div>
            <div class="card-title">\${esc(pr.name)}</div>
            <div class="sub">\${esc(pr.docsHint)}</div>
          </div>
          <span class="badge">\${esc(pr.protocol)}</span>
        </div>
        <div class="sub">\${esc(pr.baseUrl)}</div>
        \${pr.requiresKey ? \`<input type="password" placeholder="\${esc(pr.keyPlaceholder)}" data-preset-key="\${esc(pr.id)}" />\` : ''}
        <div class="card-actions">
          <span class="sub">\${pr.sampleModels.length} sample model(s)</span>
          <button class="sec sm" data-add-preset="\${esc(pr.id)}">+ Add</button>
        </div>
      </div>\`).join('');
    html += '</div>';

    root.innerHTML = html;

    root.querySelector('#btnShowAddProvider').addEventListener('click', () => { showAddProvider = !showAddProvider; renderProviders(); });
    const cancelP = root.querySelector('#btnCancelProvider');
    if (cancelP) cancelP.addEventListener('click', () => { showAddProvider = false; renderProviders(); });
    const saveP = root.querySelector('#btnSaveProvider');
    if (saveP) {
      saveP.addEventListener('click', () => {
        vscode.postMessage({
          type: 'saveProvider',
          provider: {
            name: root.querySelector('#pName').value,
            protocol: root.querySelector('#pProtocol').value,
            baseUrl: root.querySelector('#pUrl').value,
            isLocal: root.querySelector('#pLocal').checked,
          },
          apiKey: root.querySelector('#pKey').value,
        });
        showAddProvider = false;
      });
    }

    root.querySelectorAll('[data-toggle-provider]').forEach(el => {
      el.addEventListener('change', () => vscode.postMessage({ type: 'toggleProvider', providerId: el.dataset.toggleProvider, enabled: el.checked }));
    });
    root.querySelectorAll('[data-add-key]').forEach(el => {
      el.addEventListener('click', () => {
        const id = el.dataset.addKey;
        const input = root.querySelector(\`[data-key-input="\${id}"]\`);
        if (input?.value.trim()) {
          vscode.postMessage({ type: 'addProviderKey', providerId: id, apiKey: input.value.trim() });
          input.value = '';
        }
      });
    });
    root.querySelectorAll('[data-clear-keys]').forEach(el => {
      el.addEventListener('click', () => vscode.postMessage({ type: 'clearProviderKeys', providerId: el.dataset.clearKeys }));
    });
    root.querySelectorAll('[data-clear-cool]').forEach(el => {
      el.addEventListener('click', () => vscode.postMessage({ type: 'clearCooldowns', providerId: el.dataset.clearCool }));
    });
    root.querySelectorAll('[data-del-provider]').forEach(el => {
      el.addEventListener('click', () => vscode.postMessage({ type: 'deleteProvider', providerId: el.dataset.delProvider }));
    });
    root.querySelectorAll('[data-add-preset]').forEach(el => {
      el.addEventListener('click', () => {
        const id = el.dataset.addPreset;
        const keyInput = root.querySelector(\`[data-preset-key="\${id}"]\`);
        vscode.postMessage({ type: 'addPreset', presetId: id, apiKey: keyInput ? keyInput.value.trim() : '', importSamples: true });
      });
    });
  }

  function renderRouter() {
    const root = document.getElementById('tab-router');
    const routes = state.routes || {};
    const models = (state.models || []).filter(m => m.enabled);
    const tiers = ['flash_lite', 'flash', 'pro'];

    let html = \`
      <div class="sub" style="margin-bottom:12px;">
        Bind virtual tier aliases (<code>flash_lite</code>, <code>flash</code>, <code>pro</code>) to your enabled models.
        Tier aliases appear both in VS Code's native Chat model picker and at the local gateway (<code>model: "pro"</code>).
        If the primary hits HTTP 429 or fails, the router rotates keys and then falls through your fallback chain automatically.
      </div>
      <div class="grid">\`;

    for (const tier of tiers) {
      const r = routes[tier] || { tier, primaryModelId: '', fallbackModelIds: [], description: '' };
      html += \`
        <div class="card">
          <div class="card-top">
            <div class="card-title">\${tier}</div>
            <span class="badge \${r.primaryModelId ? 'ok' : ''}">\${r.primaryModelId ? 'active' : 'unbound'}</span>
          </div>
          <div class="sub">\${esc(r.description)}</div>
          <div class="field">
            <label>Primary Model</label>
            <select data-route-primary="\${tier}">
              <option value="">-- Unbound --</option>
              \${models.map(m => \`<option value="\${esc(m.id)}" \${r.primaryModelId === m.id ? 'selected' : ''}>\${esc(m.displayName)}</option>\`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Fallback Chain (Ctrl/Cmd-click for multiple)</label>
            <select multiple size="3" data-route-fallbacks="\${tier}">
              \${models.map(m => \`<option value="\${esc(m.id)}" \${(r.fallbackModelIds || []).includes(m.id) ? 'selected' : ''}>\${esc(m.displayName)}</option>\`).join('')}
            </select>
          </div>
          <div class="card-actions">
            <span class="sub">\${(r.fallbackModelIds || []).length} fallback(s)</span>
            <button class="sec sm" data-save-route="\${tier}">Save Route</button>
          </div>
        </div>\`;
    }
    html += '</div>';

    root.innerHTML = html;
    root.querySelectorAll('[data-save-route]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tier = btn.dataset.saveRoute;
        const primary = root.querySelector(\`[data-route-primary="\${tier}"]\`).value;
        const fbSel = root.querySelector(\`[data-route-fallbacks="\${tier}"]\`);
        const fallbacks = Array.from(fbSel.selectedOptions).map(o => o.value).filter(id => id !== primary);
        vscode.postMessage({ type: 'updateRoute', tier, primaryModelId: primary, fallbackModelIds: fallbacks });
      });
    });
  }

  function renderStats() {
    const root = document.getElementById('tab-stats');
    const s = state.stats;
    const byModelRows = Object.entries(s.byModel || {});
    const recent = s.recent || [];

    let html = \`
      <div class="toolbar">
        <b>Live Telemetry</b>
        <div style="display:flex;gap:8px;">
          <button class="sec sm" id="btnClearCache">Clear Cache (\${state.gateway.cacheEntries})</button>
          <button class="ghost sm" id="btnResetStats">Reset Stats</button>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi"><div class="kpi-label">Total Requests</div><div class="kpi-val">\${s.totalRequests}</div></div>
        <div class="kpi"><div class="kpi-label">Success / Error</div><div class="kpi-val">\${s.successfulRequests} / \${s.failedRequests}</div></div>
        <div class="kpi"><div class="kpi-label">Cache Hit Rate</div><div class="kpi-val">\${s.cacheHitRate}%</div></div>
        <div class="kpi"><div class="kpi-label">Avg Latency</div><div class="kpi-val">\${s.avgLatencyMs}ms</div></div>
        <div class="kpi"><div class="kpi-label">Total Tokens</div><div class="kpi-val">\${(s.totalInputTokens + s.totalOutputTokens).toLocaleString()}</div></div>
        <div class="kpi"><div class="kpi-label">Est. Cost</div><div class="kpi-val">$\${s.totalEstimatedCostUsd.toFixed(4)}</div></div>
      </div>\`;

    if (byModelRows.length > 0) {
      html += \`<div class="section-title">By Model</div>
      <table>
        <thead><tr><th>Model</th><th>Requests</th><th>Errors</th><th>Cached</th><th>In / Out Tokens</th><th>Avg Latency</th><th>Est. Cost</th></tr></thead>
        <tbody>
          \${byModelRows.map(([k, v]) => \`
            <tr>
              <td>\${esc(k)}</td><td>\${v.requests}</td><td>\${v.errors}</td><td>\${v.cached}</td>
              <td>\${v.inputTokens.toLocaleString()} / \${v.outputTokens.toLocaleString()}</td>
              <td>\${v.avgLatencyMs}ms</td><td>$\${v.costUsd.toFixed(4)}</td>
            </tr>\`).join('')}
        </tbody>
      </table>\`;
    }

    html += \`<div class="section-title">Recent Requests</div>\`;
    if (recent.length === 0) {
      html += '<div class="empty">No requests recorded yet. Pick a sya model in VS Code Chat or call the local gateway.</div>';
    } else {
      html += \`<table>
        <thead><tr><th>Time</th><th>Source</th><th>Model</th><th>Status</th><th>Latency</th><th>Tokens</th></tr></thead>
        <tbody>
          \${recent.map(r => \`
            <tr>
              <td class="sub">\${new Date(r.timestamp).toLocaleTimeString()}</td>
              <td>\${esc(r.source)}</td>
              <td>\${esc(r.resolvedModel)}</td>
              <td><span class="badge \${r.status === 'ok' || r.status === 'cached' ? 'ok' : r.status === 'error' ? 'err' : ''}">\${esc(r.status)}</span></td>
              <td>\${r.latencyMs}ms</td>
              <td>\${r.inputTokens} / \${r.outputTokens}</td>
            </tr>\`).join('')}
        </tbody>
      </table>\`;
    }

    root.innerHTML = html;
    root.querySelector('#btnClearCache').addEventListener('click', () => vscode.postMessage({ type: 'clearCache' }));
    root.querySelector('#btnResetStats').addEventListener('click', () => vscode.postMessage({ type: 'resetStats' }));
  }

  function renderGateway() {
    const root = document.getElementById('tab-gateway');
    const gw = state.gateway;
    const base = gw.url;
    const curlSnippet = \`curl \${base}/v1/chat/completions \\\\
  -H "Content-Type: application/json" \\\\
  -d '{"model":"flash","messages":[{"role":"user","content":"Hello!"}]}'\`;
    const mcpSnippet = \`curl \${base}/mcp \\\\
  -H "Content-Type: application/json" \\\\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"sya_status","arguments":{}}}'\`;

    const doc = state.doctor;

    let html = \`
      <div class="grid">
        <div class="card">
          <div class="card-title">Local Loopback Gateway</div>
          <div class="sub">Zero binary patching. Works with VS Code Chat AND any OpenAI/Anthropic client.</div>
          <div class="badges">
            <span class="badge \${gw.running ? 'ok' : 'err'}">\${gw.running ? 'Listening' : 'Stopped'}</span>
            <span class="badge">\${esc(gw.host)}:\${gw.port}</span>
            <span class="badge">\${gw.authRequired ? 'Auth ON' : 'Auth OFF'}</span>
          </div>
          <div class="card-actions">
            <button class="sec sm" id="gwCopyUrl">Copy /v1 URL</button>
            <button class="ghost sm" id="gwClearAllCool">Reset Cooldowns</button>
          </div>
        </div>
        <div class="card">
          <div class="card-title">Bearer Auth Token</div>
          <div class="sub">Stored in VS Code SecretStorage. Enable <code>sya.gateway.requireAuthToken</code> to enforce it.</div>
          <div class="sub">\${state.hasGatewayToken ? 'Current: ' + esc(state.maskedGatewayToken) : 'No token configured.'}</div>
          <div class="card-actions">
            <button class="sec sm" id="gwGenToken">Generate & Copy</button>
            \${state.hasGatewayToken ? '<button class="danger sm" id="gwDelToken">Clear Token</button>' : ''}
          </div>
        </div>
      </div>

      <div class="section-title">Endpoints</div>
      <table>
        <thead><tr><th>Method</th><th>Path</th><th>Purpose</th></tr></thead>
        <tbody>
          <tr><td>GET</td><td><code>/health</code></td><td>Loopback liveness probe</td></tr>
          <tr><td>GET</td><td><code>/status</code></td><td>Gateway status, active models, cooldowns</td></tr>
          <tr><td>GET</td><td><code>/stats</code></td><td>Token, latency, cost, and cache hit telemetry</td></tr>
          <tr><td>GET</td><td><code>/routes</code></td><td>Tier route bindings (flash_lite, flash, pro)</td></tr>
          <tr><td>GET</td><td><code>/v1/models</code></td><td>OpenAI-compatible model & tier alias list</td></tr>
          <tr><td>POST</td><td><code>/v1/chat/completions</code></td><td>OpenAI-compatible chat (streaming, tools, cache)</td></tr>
          <tr><td>POST</td><td><code>/v1/messages</code></td><td>Anthropic-compatible messages endpoint</td></tr>
          <tr><td>POST</td><td><code>/mcp</code></td><td>MCP JSON-RPC telemetry (sya_status, sya_stats, sya_routes)</td></tr>
        </tbody>
      </table>

      <div class="section-title">Quick Test Snippets</div>
      <pre>\${esc(curlSnippet)}</pre>
      <div style="margin-bottom:10px;"><button class="ghost sm" id="btnCopyCurl">Copy curl</button></div>
      <pre>\${esc(mcpSnippet)}</pre>

      <div class="section-title" style="display:flex;justify-content:space-between;align-items:center;">
        <span>Doctor Diagnostics</span>
        <button class="sec sm" id="gwRunDoctor">Run Doctor Now</button>
      </div>
      \${!doc
        ? '<div class="empty">Run Doctor to verify gateway health, SSRF URL rules, API keys, routes, cooldowns, and local runtimes.</div>'
        : \`<div class="card">
            <div class="card-top">
              <b>Summary: \${esc(doc.summary.toUpperCase())}</b>
              <span class="sub">\${new Date(doc.timestamp).toLocaleTimeString()}</span>
            </div>
            <table>
              <tbody>
                \${doc.checks.map(c => \`
                  <tr>
                    <td style="width:70px;"><span class="badge \${c.status === 'pass' ? 'ok' : c.status === 'warn' ? 'warn' : 'err'}">\${c.status}</span></td>
                    <td style="width:190px;"><b>\${esc(c.name)}</b></td>
                    <td>\${esc(c.detail)}</td>
                  </tr>\`).join('')}
              </tbody>
            </table>
          </div>\`}\`;

    root.innerHTML = html;
    root.querySelector('#gwCopyUrl').addEventListener('click', () => vscode.postMessage({ type: 'copyText', text: base + '/v1', label: 'gateway URL' }));
    root.querySelector('#gwClearAllCool').addEventListener('click', () => vscode.postMessage({ type: 'clearCooldowns' }));
    root.querySelector('#gwGenToken').addEventListener('click', () => vscode.postMessage({ type: 'generateGatewayToken' }));
    const delTok = root.querySelector('#gwDelToken');
    if (delTok) delTok.addEventListener('click', () => vscode.postMessage({ type: 'clearGatewayToken' }));
    root.querySelector('#btnCopyCurl').addEventListener('click', () => vscode.postMessage({ type: 'copyText', text: curlSnippet, label: 'curl command' }));
    root.querySelector('#gwRunDoctor').addEventListener('click', () => vscode.postMessage({ type: 'runDoctor' }));
  }

  function render() {
    if (!state) return;
    renderHeader();
    if (activeTab === 'models') renderModels();
    else if (activeTab === 'providers') renderProviders();
    else if (activeTab === 'router') renderRouter();
    else if (activeTab === 'stats') renderStats();
    else if (activeTab === 'gateway') renderGateway();
  }

  window.addEventListener('message', event => {
    const msg = event.data;
    if (msg.type === 'snapshot') {
      state = msg.data;
      render();
    } else if (msg.type === 'toast') {
      showToast(msg.level, msg.text);
    } else if (msg.type === 'doctor') {
      if (state) {
        state.doctor = msg.report;
        if (activeTab === 'gateway') renderGateway();
      }
    } else if (msg.type === 'switchTab') {
      switchTab(msg.tab);
    }
  });

  vscode.postMessage({ type: 'ready' });
})();
</script>
</body>
</html>`;
}
