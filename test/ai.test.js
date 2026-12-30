/* 用假的 fetch 測三個轉接器的串流解析、截斷判斷、錯誤代碼。執行：npm test */
import assert from 'node:assert/strict';
import { createSample, getSelectableModelGroups, discoverAvailableModels } from '../ai/sample.js';
import { PROVIDERS } from '../ai/providers.js';

const enc = new TextEncoder();
const stream = chunks => new ReadableStream({ start(c) { chunks.forEach(x => c.enqueue(enc.encode(x))); c.close(); } });
const sseBody = evs => evs.map(e => 'data: ' + JSON.stringify(e) + '\n\n');
const mock = (status, chunks, seen) => async (url, init) => { if (seen) seen.push({ url, init }); return new Response(status === 200 ? stream(chunks) : String(status), { status }); };
const t = async (name, fn) => { try { await fn(); console.log('ok  ', name); } catch (e) { console.log('FAIL', name, e); process.exitCode = 1; } };

await t('anthropic：串流＋標頭＋不截斷', async () => {
  const seen = [], parts = [];
  globalThis.fetch = mock(200, sseBody([
    { type: 'content_block_delta', delta: { type: 'text_delta', text: '[CC]\nab' } },
    { type: 'content_block_delta', delta: { type: 'text_delta', text: 'c' } },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' } }]), seen);
  const s = createSample(() => ({ provider: 'anthropic', apiKey: 'k', model: 'm1', quickModel: 'm2' }));
  const r = await s('hi', { onText: o => parts.push(o.text) });
  assert.equal(r.text, '[CC]\nabc'); assert.equal(r.truncated, false); assert.equal(r.modelApplied, 'm1');
  assert.equal(parts.at(-1), '[CC]\nabc');
  assert.equal(seen[0].init.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(JSON.parse(seen[0].init.body).model, 'm1');
});
await t('anthropic：max_tokens 算截斷；quick 用快速模型', async () => {
  const seen = [];
  globalThis.fetch = mock(200, sseBody([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'x' } }, { type: 'message_delta', delta: { stop_reason: 'max_tokens' } }]), seen);
  const r = await createSample(() => ({ provider: 'anthropic', apiKey: 'k', model: 'm1', quickModel: 'm2' }))('hi', { modelTier: 'quick' });
  assert.equal(r.truncated, true); assert.equal(r.modelTierApplied, 'quick'); assert.equal(JSON.parse(seen[0].init.body).model, 'm2');
});
await t('gemini：串流、key 放標頭、MAX_TOKENS 算截斷', async () => {
  const seen = [];
  globalThis.fetch = mock(200, sseBody([{ candidates: [{ content: { parts: [{ text: 'a' }] } }] }, { candidates: [{ content: { parts: [{ text: 'b' }] }, finishReason: 'MAX_TOKENS' }] }]), seen);
  const r = await createSample(() => ({ provider: 'gemini', apiKey: 'k', model: 'g1' }))('hi');
  assert.equal(r.text, 'ab'); assert.equal(r.truncated, true);
  assert.ok(seen[0].url.includes(':streamGenerateContent?alt=sse')); assert.equal(seen[0].init.headers['x-goog-api-key'], 'k'); assert.ok(!seen[0].url.includes('key='));
});
await t('openai：官方用 max_completion_tokens，相容端點用 max_tokens；length 算截斷', async () => {
  const seen = [];
  const evs = sseBody([{ choices: [{ delta: { content: 'hi' } }] }, { choices: [{ delta: {}, finish_reason: 'length' }] }]).concat(['data: [DONE]\n\n']);
  globalThis.fetch = mock(200, evs, seen);
  const r = await createSample(() => ({ provider: 'openai', apiKey: 'k', model: 'o1' }))('x');
  assert.equal(r.text, 'hi'); assert.equal(r.truncated, true); assert.ok('max_completion_tokens' in JSON.parse(seen[0].init.body));
  globalThis.fetch = mock(200, evs, seen);
  await createSample(() => ({ provider: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'llama' }))('x'); /* 本機端點不用 key */
  assert.ok('max_tokens' in JSON.parse(seen[1].init.body));
});
await t('事件被切在中間也能解析（\\r\\n 與拆包）', async () => {
  const full = 'data: ' + JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: 'ok' } }) + '\r\n\r\n';
  globalThis.fetch = mock(200, [full.slice(0, 20), full.slice(20, 50), full.slice(50)]);
  assert.equal((await createSample(() => ({ provider: 'anthropic', apiKey: 'k', model: 'm' }))('x')).text, 'ok');
});
await t('錯誤代碼：401、429、400、500、沒 key、沒模型、取消', async () => {
  const run = (status, cfg) => createSample(() => cfg)('x').then(() => null, e => e.code);
  const ok = { provider: 'anthropic', apiKey: 'k', model: 'm' };
  globalThis.fetch = mock(401, []); assert.equal(await run(401, ok), 'bad_key');
  globalThis.fetch = mock(429, []); assert.equal(await run(429, ok), 'rate_limited');
  globalThis.fetch = mock(400, []); assert.equal(await run(400, ok), 'bad_request');
  globalThis.fetch = mock(500, []); assert.equal(await run(500, ok), 'unavailable');
  assert.equal(await run(0, { provider: 'anthropic', model: 'm' }), 'no_key');
  assert.equal(await run(0, { provider: 'anthropic', apiKey: 'k' }), 'no_model');
  globalThis.fetch = async () => { throw Object.assign(new Error('aborted'), { name: 'AbortError' }); };
  assert.equal(await run(0, ok), 'cancelled');
  globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
  assert.equal(await run(0, ok), 'unavailable');
});
await t('scrub 會在送出前套用', async () => {
  const seen = [];
  globalThis.fetch = mock(200, sseBody([{ type: 'content_block_delta', delta: { type: 'text_delta', text: 'x' } }]), seen);
  await createSample(() => ({ provider: 'anthropic', apiKey: 'k', model: 'm' }), { scrub: s => s.replace('王大明', '[已移除]') })('王大明 腹痛');
  assert.ok(JSON.parse(seen[0].init.body).messages[0].content.startsWith('[已移除]'));
});
await t('listModels：解析三家格式', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ data: [{ id: 'a', display_name: 'A' }] })); assert.deepEqual(await PROVIDERS.anthropic.listModels({ apiKey: 'k' }), [{ id: 'a', name: 'A' }]);
  globalThis.fetch = async () => new Response(JSON.stringify({ models: [{ name: 'models/g1', displayName: 'G1', supportedGenerationMethods: ['generateContent'] }, { name: 'models/e', supportedGenerationMethods: ['embedContent'] }] })); assert.deepEqual(await PROVIDERS.gemini.listModels({ apiKey: 'k' }), [{ id: 'g1', name: 'G1' }]);
  globalThis.fetch = async () => new Response(JSON.stringify({ data: [{ id: 'o1' }] })); assert.deepEqual(await PROVIDERS.openai.listModels({ apiKey: 'k' }), [{ id: 'o1', name: 'o1' }]);
});

await t('雙角色模型路由：病歷資料整理（Gemini）與撰寫病歷（Claude）獨立呼叫', async () => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init });
    if (String(url).includes('generativelanguage.googleapis.com')) {
      return new Response(stream(sseBody([{ candidates: [{ content: { parts: [{ text: '整理完成' }] } }] }])), { status: 200 });
    }
    return new Response(stream(sseBody([{ type: 'content_block_delta', delta: { type: 'text_delta', text: '病歷完成' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } }])), { status: 200 });
  };
  const multiCfg = {
    mode: 'direct',
    keys: { gemini: 'g-key', anthropic: 'a-key', openai: '' },
    bases: { gemini: '', anthropic: '', openai: '' },
    discovered: { gemini: [], anthropic: [], openai: [], proxy: [] },
    organizeModel: 'gemini:gemini-2.5-flash',
    writeModel: 'anthropic:claude-sonnet-4-5'
  };
  const sample = createSample(() => multiCfg);
  const rOrg = await sample('整理資料', { task: 'organize' });
  const rWrt = await sample('寫病歷', { task: 'write' });
  assert.equal(rOrg.providerApplied, 'gemini');
  assert.equal(rOrg.modelApplied, 'gemini-2.5-flash');
  assert.equal(rOrg.text, '整理完成');
  assert.equal(rWrt.providerApplied, 'anthropic');
  assert.equal(rWrt.modelApplied, 'claude-sonnet-4-5');
  assert.equal(rWrt.text, '病歷完成');
  assert.ok(seen[0].url.includes('gemini-2.5-flash'));
  assert.equal(seen[0].init.headers['x-goog-api-key'], 'g-key');
  assert.equal(seen[1].init.headers['x-api-key'], 'a-key');
});

await t('無法取得帳號可用模型時，下拉選單仍保底提供 Gemini 與 Claude', async () => {
  const groups = getSelectableModelGroups({ mode: 'direct', keys: { gemini: '', anthropic: '' }, discovered: {} });
  const providers = groups.map(g => g.provider);
  assert.ok(providers.includes('gemini'), 'must include Gemini fallback');
  assert.ok(providers.includes('anthropic'), 'must include Claude fallback');
  assert.ok(groups.every(g => g.options.length > 0));
});

await t('discoverAvailableModels：動態載入帳號實際可用模型', async () => {
  globalThis.fetch = async url => {
    if (String(url).includes('googleapis')) {
      return new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.5-pro-exp', displayName: 'Gemini 2.5 Pro Exp', supportedGenerationMethods: ['generateContent'] }] }));
    }
    return new Response(JSON.stringify({ data: [{ id: 'claude-sonnet-4-5-custom', display_name: 'Claude Sonnet Custom' }] }));
  };
  const r = await discoverAvailableModels({ mode: 'direct', keys: { gemini: 'gk', anthropic: 'ak' } });
  assert.equal(r.totalCount, 2);
  const groups = getSelectableModelGroups({ mode: 'direct', keys: { gemini: 'gk', anthropic: 'ak' }, discovered: r.discovered });
  assert.ok(groups.find(g => g.provider === 'gemini').options.some(o => o.id === 'gemini-2.5-pro-exp'));
  assert.ok(groups.find(g => g.provider === 'anthropic').options.some(o => o.id === 'claude-sonnet-4-5-custom'));
});

await t('proxy 模式：透過 /api/models 與 /api/stream 轉接', async () => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url, init });
    if (String(url).endsWith('/api/models')) {
      return new Response(JSON.stringify({ models: [{ provider: 'gemini', id: 'gemini-2.5-flash', name: 'Gemini Flash' }] }));
    }
    return new Response(stream(sseBody([{ type: 'delta', text: 'proxy-ok' }, { type: 'done', truncated: false, model: 'gemini-2.5-flash' }]).concat(['data: [DONE]\n\n'])), { status: 200 });
  };
  const proxyCfg = { mode: 'proxy', proxyUrl: 'https://proxy.example.com', proxyToken: 'tok123', organizeModel: 'gemini:gemini-2.5-flash', writeModel: 'gemini:gemini-2.5-flash' };
  const list = await PROVIDERS.proxy.listModels(proxyCfg);
  assert.equal(list[0].id, 'gemini-2.5-flash');
  const r = await createSample(() => proxyCfg)('hello', { task: 'write' });
  assert.equal(r.text, 'proxy-ok');
  assert.equal(seen[1].init.headers.authorization, 'Bearer tok123');
});
