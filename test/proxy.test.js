/* 後端安全代理（proxy/worker.js）測試：二次去識別化、Token 驗證、限流、/api/models 與 /api/stream */
import assert from 'node:assert/strict';
import { serverScrubPhi, createRateLimiter, handleProxyRequest } from '../proxy/worker.js';

const enc = new TextEncoder();
const makeStream = chunks => new ReadableStream({ start(c) { chunks.forEach(x => c.enqueue(enc.encode(x))); c.close(); } });
const t = async (name, fn) => {
  try { await fn(); console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name, e); process.exitCode = 1; }
};

await t('serverScrubPhi：移除身分證、手機、Email、姓名、病歷號、員編與長數字', async () => {
  const input = '姓名：王大明\n病歷號：00990101\nA123456789 0912-345-678 test@hospital.tw (#9001) 987654321';
  const r = serverScrubPhi(input);
  assert.ok(r.hits >= 6, 'expected >=6 hits, got ' + r.hits);
  for (const leaked of ['王大明', '00990101', 'A123456789', '0912-345-678', 'test@hospital.tw', '#9001', '987654321']) {
    assert.ok(!r.text.includes(leaked), 'PHI leaked: ' + leaked);
  }
});

await t('PROXY_AUTH_TOKEN 驗證與限流 429', async () => {
  const env = { PROXY_AUTH_TOKEN: 'secret-tok', GEMINI_API_KEY: 'gk' };
  const bad = await handleProxyRequest(new Request('https://p.test/api/models'), env, { limiter: createRateLimiter({ limit: 2 }) });
  assert.equal(bad.status, 401);

  const limiter = createRateLimiter({ limit: 1 });
  const okReq = () => new Request('https://p.test/api/models', { headers: { authorization: 'Bearer secret-tok', 'cf-connecting-ip': '1.2.3.4' } });
  const r1 = await handleProxyRequest(okReq(), env, {
    limiter,
    audit: () => {},
    fetch: async () => new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] }] }))
  });
  assert.equal(r1.status, 200);
  const body = await r1.json();
  assert.equal(body.models[0].id, 'gemini-2.5-flash');

  const r2 = await handleProxyRequest(okReq(), env, { limiter, audit: () => {} });
  assert.equal(r2.status, 429);
});

await t('/api/stream：伺服器端先去識別再轉發至上游，並記錄不含病歷內文之稽核', async () => {
  const audits = [];
  let sentBody = '';
  const res = await handleProxyRequest(
    new Request('https://p.test/api/stream', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'anthropic', model: 'claude-sonnet-4-5', prompt: '姓名：張三 病歷號：00998877 胸悶痛' })
    }),
    { ANTHROPIC_API_KEY: 'sk-ant-srv' },
    {
      limiter: createRateLimiter({ limit: 10 }),
      audit: entry => audits.push(entry),
      fetch: async (url, init) => {
        sentBody = init.body;
        return new Response(makeStream(['data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"OK"}}\n\n']), { status: 200 });
      }
    }
  );
  assert.equal(res.status, 200);
  const outText = await res.text();
  assert.ok(outText.includes('"text":"OK"'));
  assert.ok(!sentBody.includes('張三') && !sentBody.includes('00998877'), 'upstream must receive scrubbed prompt');
  assert.equal(audits.length, 1);
  assert.ok(!JSON.stringify(audits[0]).includes('胸悶痛'), 'audit log must not store clinical text');
});
