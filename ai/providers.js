/* 三家供應商轉接器 ＋ 後端 Proxy 轉接器 ＋ 預設可用模型清單（無法取得帳號清單時保底提供 Gemini 與 Claude）。
   共同介面：
   listModels(cfg) -> [{ id, name, provider? }]
   stream(cfg, { prompt, model, maxTokens, signal, onText }) -> { text, truncated, model }
   錯誤都帶 e.code：bad_key、rate_limited、bad_request、unavailable、refused */
const err = (code, msg, status) => Object.assign(new Error(msg || code), { code, status });
const trim = u => String(u || '').replace(/\/+$/, '');

const FALLBACK_MODELS = {
  gemini: [
    { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
    { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
    { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash' }
  ],
  anthropic: [
    { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' },
    { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5' },
    { id: 'claude-opus-4-5', name: 'Claude Opus 4.5' }
  ],
  openai: [
    { id: 'gpt-4.1', name: 'GPT-4.1' },
    { id: 'gpt-4.1-mini', name: 'GPT-4.1 mini' }
  ]
};

async function check(res) {
  if (res.ok) return;
  let body = '';
  try { body = (await res.text()).slice(0, 300); } catch (e) { /* 沒有內容 */ }
  const s = res.status;
  throw err(s === 401 || s === 403 ? 'bad_key' : s === 429 ? 'rate_limited' : s === 400 ? 'bad_request' : 'unavailable', 'HTTP ' + s + ' ' + body, s);
}

/* 讀 Server-Sent Events，每次丟出一筆解析好的 JSON */
async function* sse(res) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf = (buf + dec.decode(value, { stream: true })).replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
      if (data && data !== '[DONE]') { try { yield JSON.parse(data); } catch (e) { /* 不是 JSON 的行略過 */ } }
    }
  }
}

const aHeaders = c => ({ 'x-api-key': c.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
const anthropic = {
  label: 'Anthropic（Claude）', defaultBase: 'https://api.anthropic.com',
  async listModels(c) {
    const res = await fetch(trim(c.baseUrl || this.defaultBase) + '/v1/models?limit=100', { headers: aHeaders(c) });
    await check(res);
    return ((await res.json()).data || []).map(m => ({ id: m.id, name: m.display_name || m.id }));
  },
  async stream(c, { prompt, model, maxTokens, signal, onText }) {
    const res = await fetch(trim(c.baseUrl || this.defaultBase) + '/v1/messages', {
      method: 'POST', signal, headers: Object.assign({ 'content-type': 'application/json' }, aHeaders(c)),
      body: JSON.stringify({ model, max_tokens: maxTokens, stream: true, messages: [{ role: 'user', content: prompt }] })
    });
    await check(res);
    let text = '', truncated = false;
    for await (const ev of sse(res)) {
      if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') { text += ev.delta.text; onText(text); }
      else if (ev.type === 'message_delta' && ev.delta && ev.delta.stop_reason) {
        if (ev.delta.stop_reason === 'refusal') throw err('refused');
        truncated = ev.delta.stop_reason === 'max_tokens';
      } else if (ev.type === 'error') throw err('unavailable', JSON.stringify(ev.error || ev));
    }
    return { text, truncated, model };
  }
};

const gemini = {
  label: 'Google Gemini', defaultBase: 'https://generativelanguage.googleapis.com',
  async listModels(c) {
    const res = await fetch(trim(c.baseUrl || this.defaultBase) + '/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': c.apiKey } });
    await check(res);
    return ((await res.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => ({ id: String(m.name).replace(/^models\//, ''), name: m.displayName || m.name }));
  },
  async stream(c, { prompt, model, maxTokens, signal, onText }) {
    const res = await fetch(trim(c.baseUrl || this.defaultBase) + '/v1beta/models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse', {
      method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': c.apiKey },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: maxTokens } })
    });
    await check(res);
    let text = '', truncated = false;
    for await (const ev of sse(res)) {
      if (ev.promptFeedback && ev.promptFeedback.blockReason) throw err('refused');
      const cand = (ev.candidates || [])[0];
      if (!cand) continue;
      for (const p of (cand.content && cand.content.parts) || []) if (p.text && !p.thought) { text += p.text; onText(text); }
      if (cand.finishReason === 'MAX_TOKENS') truncated = true;
      else if (cand.finishReason === 'SAFETY' || cand.finishReason === 'PROHIBITED_CONTENT') throw err('refused');
    }
    return { text, truncated, model };
  }
};

/* OpenAI Chat Completions 格式。Groq、OpenRouter、Ollama、LM Studio 等相容端點填 Base URL 就能用 */
const oHeaders = c => Object.assign({ 'content-type': 'application/json' }, c.apiKey ? { authorization: 'Bearer ' + c.apiKey } : {});
const openai = {
  label: 'OpenAI 或相容端點', defaultBase: 'https://api.openai.com/v1',
  async listModels(c) {
    const res = await fetch(trim(c.baseUrl || this.defaultBase) + '/models', { headers: oHeaders(c) });
    await check(res);
    return ((await res.json()).data || []).map(m => ({ id: m.id, name: m.id }));
  },
  async stream(c, { prompt, model, maxTokens, signal, onText }) {
    const base = trim(c.baseUrl || this.defaultBase);
    const tokenKey = /api\.openai\.com/.test(base) ? 'max_completion_tokens' : 'max_tokens';
    const res = await fetch(base + '/chat/completions', {
      method: 'POST', signal, headers: oHeaders(c),
      body: JSON.stringify({ model, stream: true, [tokenKey]: maxTokens, messages: [{ role: 'user', content: prompt }] })
    });
    await check(res);
    let text = '', truncated = false;
    for await (const ev of sse(res)) {
      const ch = (ev.choices || [])[0];
      if (!ch) continue;
      if (ch.delta && ch.delta.content) { text += ch.delta.content; onText(text); }
      if (ch.finish_reason === 'length') truncated = true;
      else if (ch.finish_reason === 'content_filter') throw err('refused');
    }
    return { text, truncated, model };
  }
};

/* 後端安全代理轉接器（proxy/worker.js） */
const pHeaders = c => Object.assign({ 'content-type': 'application/json' }, c.proxyToken ? { authorization: 'Bearer ' + c.proxyToken } : {});
const proxy = {
  label: '後端安全代理（Proxy）', defaultBase: '',
  async listModels(c) {
    const base = trim(c.proxyUrl || c.baseUrl);
    if (!base) throw err('bad_request', '請填入 Proxy Base URL');
    const res = await fetch(base + '/api/models', { headers: pHeaders(c) });
    await check(res);
    return ((await res.json()).models || []).map(m => ({ provider: m.provider, id: m.id, name: m.name || m.id }));
  },
  async stream(c, { prompt, provider, model, maxTokens, signal, onText }) {
    const base = trim(c.proxyUrl || c.baseUrl);
    if (!base) throw err('no_key', '尚未設定 Proxy Base URL');
    const res = await fetch(base + '/api/stream', {
      method: 'POST', signal, headers: pHeaders(c),
      body: JSON.stringify({ provider, model, prompt, maxTokens })
    });
    await check(res);
    let text = '', truncated = false, outModel = model;
    for await (const ev of sse(res)) {
      if (ev.type === 'delta' && ev.text) { text += ev.text; onText(text); }
      else if (ev.type === 'done') { truncated = !!ev.truncated; if (ev.model) outModel = ev.model; }
      else if (ev.type === 'error') throw err('unavailable', ev.error || 'proxy_error');
    }
    return { text, truncated, model: outModel };
  }
};

const PROVIDERS = { anthropic, gemini, openai, proxy };

export { PROVIDERS, FALLBACK_MODELS, check, sse };
