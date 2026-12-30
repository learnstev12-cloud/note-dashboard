/* 產生 sample(input, opts)：支援舊版單供應商設定，也支援新版多供應商＋雙角色模型設定
   （『病歷資料整理』organizeModel 與『撰寫病歷』writeModel）。
   若無法取得帳號詳細可用模型清單，下拉選單仍保底提供 Google Gemini 與 Anthropic Claude。 */
import { PROVIDERS, FALLBACK_MODELS } from './providers.js';

const KEY = 'edboard_ai_cfg';
const DEFAULT_ORGANIZE = 'gemini:gemini-2.5-flash';
const DEFAULT_WRITE = 'anthropic:claude-sonnet-4-5';

const loadRawCfg = () => {
  try { return JSON.parse(sessionStorage.getItem(KEY) || localStorage.getItem(KEY) || 'null'); }
  catch (e) { return null; }
};
const loadCfg = () => loadRawCfg();

function normalizeUiCfg(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const keys = Object.assign({ gemini: '', anthropic: '', openai: '' }, r.keys || {});
  const bases = Object.assign({ gemini: '', anthropic: '', openai: '' }, r.bases || {});
  const discovered = Object.assign({ gemini: [], anthropic: [], openai: [], proxy: [] }, r.discovered || {});
  /* 舊版單一 provider/apiKey/model 設定自動相容遷移 */
  if (r.provider && r.provider !== 'proxy' && r.apiKey && !keys[r.provider]) keys[r.provider] = r.apiKey;
  if (r.provider && r.provider !== 'proxy' && r.baseUrl && !bases[r.provider]) bases[r.provider] = r.baseUrl;
  const legacyWrite = r.provider && r.model ? (r.provider + ':' + r.model) : '';
  const legacyOrg = r.provider && r.quickModel ? (r.provider + ':' + r.quickModel) : '';
  return {
    mode: r.mode === 'proxy' ? 'proxy' : 'direct',
    proxyUrl: r.proxyUrl || '',
    proxyToken: r.proxyToken || '',
    keys, bases, discovered,
    organizeModel: r.organizeModel || legacyOrg || legacyWrite || DEFAULT_ORGANIZE,
    writeModel: r.writeModel || legacyWrite || DEFAULT_WRITE,
    maxTokens: r.maxTokens || 8192
  };
}
const loadUiCfg = () => normalizeUiCfg(loadRawCfg());

function saveCfg(cfg, remember) {
  try {
    sessionStorage.removeItem(KEY); localStorage.removeItem(KEY);
    (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(cfg));
  } catch (e) { /* 沒有儲存空間 */ }
}
function clearCfg() {
  try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch (e) { /* 忽略 */ }
}

const fail = (code, msg) => Object.assign(new Error(msg || code), { code });

function inferProvider(modelId, fallback = 'anthropic') {
  const m = String(modelId || '').toLowerCase();
  if (/gemini/.test(m)) return 'gemini';
  if (/claude/.test(m)) return 'anthropic';
  if (/gpt|o[134]-|llama|qwen|mistral/.test(m)) return 'openai';
  return fallback;
}

function parseModelSpec(spec, fallbackProvider = 'anthropic') {
  const s = String(spec || '').trim();
  if (!s) return { provider: '', model: '' };
  const idx = s.indexOf(':');
  if (idx > 0) {
    const p = s.slice(0, idx), m = s.slice(idx + 1);
    if (PROVIDERS[p] && m) return { provider: p, model: m };
  }
  return { provider: inferProvider(s, fallbackProvider), model: s };
}

function getSelectableModelGroups(rawCfg) {
  const cfg = normalizeUiCfg(rawCfg);
  const groups = [];

  if (cfg.mode === 'proxy') {
    const list = Array.isArray(cfg.discovered.proxy) ? cfg.discovered.proxy : [];
    if (list.length) {
      const byP = {};
      for (const m of list) {
        const p = m.provider || inferProvider(m.id, 'gemini');
        (byP[p] = byP[p] || []).push({ spec: p + ':' + m.id, id: m.id, name: m.name || m.id, provider: p });
      }
      for (const p of Object.keys(byP)) {
        const label = (PROVIDERS[p] && PROVIDERS[p].label) || p;
        groups.push({ provider: p, label: label + '（Proxy 可用 ' + byP[p].length + ' 個）', source: 'discovered', options: byP[p] });
      }
      return groups;
    }
    /* Proxy 尚未載入清單：仍保底提供 Gemini 與 Claude */
    ['gemini', 'anthropic'].forEach(p => {
      groups.push({
        provider: p,
        label: PROVIDERS[p].label + '（預設可選）',
        source: 'fallback',
        options: FALLBACK_MODELS[p].map(m => ({ spec: p + ':' + m.id, id: m.id, name: m.name, provider: p }))
      });
    });
    return groups;
  }

  /* Direct 模式：有載入帳號可用清單就用帳號清單；否則至少保底顯示 Gemini 與 Claude */
  const order = ['gemini', 'anthropic', 'openai'];
  for (const p of order) {
    const disc = Array.isArray(cfg.discovered[p]) ? cfg.discovered[p] : [];
    const hasCred = !!((cfg.keys[p] || '').trim() || /^https?:\/\/(localhost|127\.0\.0\.1)/.test(cfg.bases[p] || ''));
    if (disc.length) {
      groups.push({
        provider: p,
        label: PROVIDERS[p].label + '（帳號可用 ' + disc.length + ' 個）',
        source: 'discovered',
        options: disc.map(m => ({ spec: p + ':' + m.id, id: m.id, name: m.name || m.id, provider: p }))
      });
    } else if (p === 'gemini' || p === 'anthropic' || hasCred) {
      groups.push({
        provider: p,
        label: PROVIDERS[p].label + '（預設可選）',
        source: 'fallback',
        options: FALLBACK_MODELS[p].map(m => ({ spec: p + ':' + m.id, id: m.id, name: m.name, provider: p }))
      });
    }
  }
  return groups;
}

async function discoverAvailableModels(rawCfg) {
  const cfg = normalizeUiCfg(rawCfg);
  const discovered = Object.assign({ gemini: [], anthropic: [], openai: [], proxy: [] }, cfg.discovered);
  const errors = {};
  let totalCount = 0;

  if (cfg.mode === 'proxy') {
    if (!cfg.proxyUrl) return { discovered, errors: { proxy: '請先填寫 Proxy Base URL' }, totalCount: 0 };
    try {
      const list = await PROVIDERS.proxy.listModels({ proxyUrl: cfg.proxyUrl, proxyToken: cfg.proxyToken });
      discovered.proxy = list;
      totalCount = list.length;
    } catch (e) {
      errors.proxy = e.code || e.message;
    }
    return { discovered, errors, totalCount };
  }

  const targets = ['gemini', 'anthropic', 'openai'].filter(p =>
    (cfg.keys[p] || '').trim() || /^https?:\/\/(localhost|127\.0\.0\.1)/.test(cfg.bases[p] || '')
  );
  if (!targets.length) return { discovered, errors: { all: '尚未填入 API Key，目前顯示 Gemini / Claude 預設選單' }, totalCount: 0 };

  await Promise.all(targets.map(async p => {
    try {
      const list = await PROVIDERS[p].listModels({ apiKey: cfg.keys[p], baseUrl: cfg.bases[p] });
      discovered[p] = list;
      totalCount += list.length;
    } catch (e) {
      errors[p] = e.code || e.message;
    }
  }));
  return { discovered, errors, totalCount };
}

function getTaskModelInfo(rawCfg, task = 'write') {
  const cfg = normalizeUiCfg(rawCfg);
  const isOrg = task === 'organize' || task === 'quick';
  const spec = isOrg ? cfg.organizeModel : cfg.writeModel;
  const { provider, model } = parseModelSpec(spec, isOrg ? 'gemini' : 'anthropic');
  const shortLabel = model ? model.replace(/^models\//, '') : (provider === 'gemini' ? 'Gemini' : 'Claude');
  return { provider, model, spec: provider + ':' + model, shortLabel };
}

function createSample(getCfg, opt = {}) {
  return async function sample(input, opts = {}) {
    const cfg = getCfg();
    if (!cfg) throw fail('no_key', '還沒選供應商');

    const task = opts.task || (opts.modelTier === 'quick' ? 'organize' : 'write');
    const quick = task === 'organize' || opts.modelTier === 'quick';
    const isMulti = cfg.mode === 'proxy' || !!(cfg.keys || cfg.writeModel || cfg.organizeModel);

    let provider = '', model = '', apiKey = '', baseUrl = '';
    if (opts.modelSpec) {
      const p = parseModelSpec(opts.modelSpec, cfg.provider || 'anthropic');
      provider = p.provider; model = p.model;
    } else if (isMulti) {
      const spec = quick ? (cfg.organizeModel || cfg.writeModel || cfg.quickModel || cfg.model) : (cfg.writeModel || cfg.model);
      const p = parseModelSpec(spec, cfg.provider || (quick ? 'gemini' : 'anthropic'));
      provider = p.provider; model = p.model;
    } else {
      /* 舊版單一供應商結構完全相容（保留 no_key / no_model 行為） */
      provider = cfg.provider;
      model = (quick && cfg.quickModel) || cfg.model;
    }

    if (cfg.mode === 'proxy') {
      if (!cfg.proxyUrl) throw fail('no_key', '尚未設定 Proxy Base URL');
      if (!provider || !model) throw fail('no_model', '還沒選模型');
      const prompt = opt.scrub ? opt.scrub(input, opts.pid) : input;
      try {
        const r = await PROVIDERS.proxy.stream(cfg, {
          prompt, provider, model, maxTokens: cfg.maxTokens || opt.maxTokens || 8192, signal: opts.signal,
          onText: t => { if (opts.onText) opts.onText({ text: t }); }
        });
        return { text: r.text, truncated: r.truncated, modelApplied: r.model, providerApplied: provider, taskApplied: task, modelTierApplied: quick ? 'quick' : 'default' };
      } catch (e) {
        if (e && e.name === 'AbortError') throw fail('cancelled');
        if (e && !e.code) throw fail('unavailable', e.message);
        throw e;
      }
    }

    const P = PROVIDERS[provider];
    if (!P) throw fail('no_key', '還沒選供應商');
    apiKey = (cfg.keys && cfg.keys[provider]) || (cfg.provider === provider ? cfg.apiKey : '') || '';
    baseUrl = (cfg.bases && cfg.bases[provider]) || (cfg.provider === provider ? cfg.baseUrl : '') || '';
    const local = /^https?:\/\/(localhost|127\.0\.0\.1)/.test(baseUrl);
    if (!apiKey && !local) throw fail('no_key', '還沒填 ' + P.label + ' 的 API key');
    if (!model) throw fail('no_model', '還沒選模型');

    const prompt = opt.scrub ? opt.scrub(input, opts.pid) : input;
    try {
      const r = await P.stream({ apiKey, baseUrl }, {
        prompt, model, maxTokens: cfg.maxTokens || opt.maxTokens || 8192, signal: opts.signal,
        onText: t => { if (opts.onText) opts.onText({ text: t }); }
      });
      return { text: r.text, truncated: r.truncated, modelApplied: r.model, providerApplied: provider, taskApplied: task, modelTierApplied: quick ? 'quick' : 'default' };
    } catch (e) {
      if (e && e.name === 'AbortError') throw fail('cancelled');
      if (e && !e.code) throw fail('unavailable', e.message);
      throw e;
    }
  };
}

export { KEY, DEFAULT_ORGANIZE, DEFAULT_WRITE, loadCfg, loadUiCfg, normalizeUiCfg, saveCfg, clearCfg, parseModelSpec, getSelectableModelGroups, discoverAvailableModels, getTaskModelInfo, createSample };
