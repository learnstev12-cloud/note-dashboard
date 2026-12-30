/* 後端安全代理範本（Cloudflare Workers / 標準 Fetch Handler）。
   - 將 API Key 放在伺服器環境變數（GEMINI_API_KEY / ANTHROPIC_API_KEY / OPENAI_API_KEY），瀏覽器不留存金鑰
   - 支援 Bearer Token 身分驗證（PROXY_AUTH_TOKEN）
   - 滑動視窗限流（RATE_LIMIT_PER_MIN，預設 30 req/min）
   - 伺服器端二次去識別化（serverScrubPhi）
   - 只記錄 metadata 稽核 log（時間、端點、模型、去識別化命中數），不記錄病歷內容 */

const DEFAULT_CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, authorization'
};

const jsonRes = (body, status = 200, extraHeaders = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: Object.assign({ 'content-type': 'application/json; charset=utf-8' }, DEFAULT_CORS, extraHeaders)
  });

function serverScrubPhi(input) {
  let text = String(input == null ? '' : input);
  let hits = 0;
  const sub = () => { hits++; return '[REDACTED]'; };
  text = text
    .replace(/\b[A-Z][12]\d{8}\b/g, sub)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, sub)
    .replace(/(^|\D)09\d{2}[\s\-]?\d{3}[\s\-]?\d{3}(?!\d)/g, (_, pre) => pre + sub())
    .replace(/(^|\D)0\d{1,2}[\s\-]\d{3,4}[\s\-]\d{4}(?!\d)/g, (_, pre) => pre + sub())
    .replace(/(?:病歷號碼?|身分證(?:字號)?|姓名|地址|住址|生日|出生日期|MRN|Chart\s*(?:No\.?|#)|Patient(?:'s)?\s+Name)\s*[:：]\s*[^\n,，;；|｜]+/gi, sub)
    .replace(/\(#\d{3,6}\)/g, sub)
    .replace(/(^|\D)\d{7,}(?!\d)/g, (_, pre) => pre + sub());
  return { text, hits };
}

function createRateLimiter({ limit = 30, windowMs = 60000 } = {}) {
  const buckets = new Map();
  return function check(key, now = Date.now()) {
    const arr = (buckets.get(key) || []).filter(t => now - t < windowMs);
    if (arr.length >= limit) {
      buckets.set(key, arr);
      return { ok: false, remaining: 0, retryAfterMs: Math.max(0, windowMs - (now - arr[0])) };
    }
    arr.push(now);
    buckets.set(key, arr);
    return { ok: true, remaining: limit - arr.length, retryAfterMs: 0 };
  };
}

const defaultLimiter = createRateLimiter();

const FALLBACK = {
  gemini: [
    { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
    { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' }
  ],
  anthropic: [
    { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5' },
    { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5' }
  ],
  openai: [
    { id: 'gpt-4.1', name: 'GPT-4.1' },
    { id: 'gpt-4.1-mini', name: 'GPT-4.1 mini' }
  ]
};

async function* readSse(res) {
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf = (buf + dec.decode(value, { stream: true })).replace(/\r\n/g, '\n');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trimStart()).join('\n');
      if (data && data !== '[DONE]') { try { yield JSON.parse(data); } catch (e) {} }
    }
  }
}

async function listUpstreamModels(env, fetchImpl) {
  const models = [];
  if (env.GEMINI_API_KEY) {
    try {
      const r = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': env.GEMINI_API_KEY } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const list = ((await r.json()).models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => ({ provider: 'gemini', id: String(m.name).replace(/^models\//, ''), name: m.displayName || m.name }));
      models.push(...(list.length ? list : FALLBACK.gemini.map(m => Object.assign({ provider: 'gemini' }, m))));
    } catch (e) {
      models.push(...FALLBACK.gemini.map(m => Object.assign({ provider: 'gemini' }, m)));
    }
  }
  if (env.ANTHROPIC_API_KEY) {
    try {
      const r = await fetchImpl('https://api.anthropic.com/v1/models?limit=100', {
        headers: { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const list = ((await r.json()).data || []).map(m => ({ provider: 'anthropic', id: m.id, name: m.display_name || m.id }));
      models.push(...(list.length ? list : FALLBACK.anthropic.map(m => Object.assign({ provider: 'anthropic' }, m))));
    } catch (e) {
      models.push(...FALLBACK.anthropic.map(m => Object.assign({ provider: 'anthropic' }, m)));
    }
  }
  if (env.OPENAI_API_KEY) {
    try {
      const r = await fetchImpl('https://api.openai.com/v1/models', { headers: { authorization: 'Bearer ' + env.OPENAI_API_KEY } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const list = ((await r.json()).data || []).map(m => ({ provider: 'openai', id: m.id, name: m.id }));
      models.push(...(list.length ? list : FALLBACK.openai.map(m => Object.assign({ provider: 'openai' }, m))));
    } catch (e) {
      models.push(...FALLBACK.openai.map(m => Object.assign({ provider: 'openai' }, m)));
    }
  }
  return models;
}

async function handleProxyRequest(request, env = {}, deps = {}) {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: DEFAULT_CORS });

  const url = new URL(request.url);
  const fetchImpl = deps.fetch || globalThis.fetch;
  const limiter = deps.limiter || (env.RATE_LIMIT_PER_MIN ? createRateLimiter({ limit: +env.RATE_LIMIT_PER_MIN }) : defaultLimiter);
  const audit = deps.audit || (entry => console.log(JSON.stringify(entry)));

  if (env.PROXY_AUTH_TOKEN) {
    const auth = request.headers.get('authorization') || '';
    if (auth !== 'Bearer ' + env.PROXY_AUTH_TOKEN) return jsonRes({ error: 'unauthorized' }, 401);
  }

  const clientKey = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'anon';
  const rl = limiter(clientKey);
  if (!rl.ok) return jsonRes({ error: 'rate_limited', retryAfterMs: rl.retryAfterMs }, 429);

  if (request.method === 'GET' && url.pathname.endsWith('/api/models')) {
    const models = await listUpstreamModels(env, fetchImpl);
    audit({ ts: new Date().toISOString(), route: '/api/models', count: models.length });
    return jsonRes({ models });
  }

  if (request.method === 'POST' && url.pathname.endsWith('/api/stream')) {
    let body;
    try { body = await request.json(); } catch (e) { return jsonRes({ error: 'invalid_json' }, 400); }
    const provider = String(body.provider || '').toLowerCase();
    const model = String(body.model || '').trim();
    const maxTokens = Math.min(Math.max(+body.maxTokens || 4096, 64), 16384);
    if (!provider || !model || !body.prompt) return jsonRes({ error: 'missing_fields' }, 400);

    const { text: scrubbed, hits } = serverScrubPhi(body.prompt);
    audit({ ts: new Date().toISOString(), route: '/api/stream', provider, model, scrubbedHits: hits });

    let upstream;
    if (provider === 'anthropic') {
      if (!env.ANTHROPIC_API_KEY) return jsonRes({ error: 'provider_not_configured' }, 400);
      upstream = await fetchImpl('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model, max_tokens: maxTokens, stream: true, messages: [{ role: 'user', content: scrubbed }] })
      });
    } else if (provider === 'gemini') {
      if (!env.GEMINI_API_KEY) return jsonRes({ error: 'provider_not_configured' }, 400);
      upstream = await fetchImpl('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':streamGenerateContent?alt=sse', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: scrubbed }] }], generationConfig: { maxOutputTokens: maxTokens } })
      });
    } else if (provider === 'openai') {
      if (!env.OPENAI_API_KEY) return jsonRes({ error: 'provider_not_configured' }, 400);
      upstream = await fetchImpl('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.OPENAI_API_KEY },
        body: JSON.stringify({ model, stream: true, max_completion_tokens: maxTokens, messages: [{ role: 'user', content: scrubbed }] })
      });
    } else {
      return jsonRes({ error: 'unsupported_provider' }, 400);
    }

    if (!upstream.ok) return jsonRes({ error: 'upstream_error', status: upstream.status }, upstream.status);

    const enc = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        let truncated = false;
        try {
          for await (const ev of readSse(upstream)) {
            let delta = '';
            if (provider === 'anthropic') {
              if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') delta = ev.delta.text;
              else if (ev.type === 'message_delta' && ev.delta && ev.delta.stop_reason === 'max_tokens') truncated = true;
            } else if (provider === 'gemini') {
              const cand = (ev.candidates || [])[0];
              if (cand) {
                for (const pt of (cand.content && cand.content.parts) || []) if (pt.text && !pt.thought) delta += pt.text;
                if (cand.finishReason === 'MAX_TOKENS') truncated = true;
              }
            } else if (provider === 'openai') {
              const ch = (ev.choices || [])[0];
              if (ch && ch.delta && ch.delta.content) delta = ch.delta.content;
              if (ch && ch.finish_reason === 'length') truncated = true;
            }
            if (delta) controller.enqueue(enc.encode('data: ' + JSON.stringify({ type: 'delta', text: delta }) + '\n\n'));
          }
          controller.enqueue(enc.encode('data: ' + JSON.stringify({ type: 'done', truncated, model }) + '\n\n'));
          controller.enqueue(enc.encode('data: [DONE]\n\n'));
        } catch (e) {
          controller.enqueue(enc.encode('data: ' + JSON.stringify({ type: 'error', error: String(e.message || e) }) + '\n\n'));
        } finally {
          controller.close();
        }
      }
    });
    return new Response(stream, {
      status: 200,
      headers: Object.assign({ 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' }, DEFAULT_CORS)
    });
  }

  return jsonRes({ error: 'not_found' }, 404);
}

export default { fetch: (req, env) => handleProxyRequest(req, env) };
export { serverScrubPhi, createRateLimiter, handleProxyRequest };
