/* 設定頁的「AI 模型與安全連線」面板 ＋ 行內雙角色模型下拉選單列（病歷資料整理 / 撰寫病歷）。
   若無法取得帳號詳細可用模型清單，下拉選單仍保底提供 Google Gemini 與 Anthropic Claude。 */
import {
  KEY, loadUiCfg, saveCfg, clearCfg,
  getSelectableModelGroups, discoverAvailableModels,
  getTaskModelInfo, createSample
} from './sample.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const listeners = new Set();

function onAiCfgChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notifyAiCfgChange(cfg) {
  for (const fn of listeners) { try { fn(cfg); } catch (e) {} }
}

function isRemembered() {
  try { return !!localStorage.getItem(KEY); } catch (e) { return false; }
}

function renderRoleOptions(cfg, selectedSpec) {
  const groups = getSelectableModelGroups(cfg);
  const allSpecs = new Set();
  const html = groups.map(g =>
    '<optgroup label="' + esc(g.label) + '">' +
      g.options.map(o => {
        allSpecs.add(o.spec);
        return '<option value="' + esc(o.spec) + '"' + (o.spec === selectedSpec ? ' selected' : '') + '>' + esc(o.name) + '</option>';
      }).join('') +
    '</optgroup>'
  ).join('');
  if (selectedSpec && !allSpecs.has(selectedSpec)) {
    return '<option value="' + esc(selectedSpec) + '" selected>' + esc(selectedSpec) + '（目前設定）</option>' + html;
  }
  return html;
}

function getRoleShortLabel(task) {
  return getTaskModelInfo(loadUiCfg(), task).shortLabel;
}

/* 行內雙角色下拉列：掛在 #admit 與病人頁 #sec-intake，與設定頁雙向即時同步 */
function mountTaskModelBar(el) {
  function draw(statusMsg) {
    const cfg = loadUiCfg();
    const orgInfo = getTaskModelInfo(cfg, 'organize');
    const wrtInfo = getTaskModelInfo(cfg, 'write');
    el.innerHTML =
      '<div class="ai-role-bar">' +
        '<label class="ai-role-item"><span>病歷資料整理</span>' +
          '<select class="in ai-role-sel" data-role-sel="organize">' + renderRoleOptions(cfg, orgInfo.spec) + '</select>' +
        '</label>' +
        '<label class="ai-role-item"><span>撰寫病歷</span>' +
          '<select class="in ai-role-sel" data-role-sel="write">' + renderRoleOptions(cfg, wrtInfo.spec) + '</select>' +
        '</label>' +
        '<button type="button" class="btn sm ai-role-refresh" data-role-refresh="1">↻ 載入可用模型</button>' +
      '</div>' +
      (statusMsg ? '<p class="tiny muted" style="margin:4px 0 0">' + esc(statusMsg) + '</p>' : '');

    el.querySelectorAll('[data-role-sel]').forEach(sel => {
      sel.onchange = () => {
        const next = loadUiCfg();
        if (sel.dataset.roleSel === 'organize') next.organizeModel = sel.value;
        else next.writeModel = sel.value;
        saveCfg(next, isRemembered());
        notifyAiCfgChange(next);
      };
    });
    const rf = el.querySelector('[data-role-refresh]');
    if (rf) rf.onclick = async () => {
      const cur = loadUiCfg();
      draw('載入可用模型中…');
      const r = await discoverAvailableModels(cur);
      cur.discovered = r.discovered;
      saveCfg(cur, isRemembered());
      notifyAiCfgChange(cur);
      if (r.totalCount > 0) draw('已更新帳號可用模型（共 ' + r.totalCount + ' 個）');
      else draw('無法取得詳細清單（已提供 Gemini / Claude 預設選單）');
    };
  }
  const unsub = onAiCfgChange(() => { if (!el.isConnected) { unsub(); return; } draw(); });
  draw();
}

function mountAiSettings(el, onChange) {
  let cur = loadUiCfg();
  let remember = isRemembered();
  const $ = s => el.querySelector(s);

  function readInputs() {
    if ($('#ai-proxy-url')) cur.proxyUrl = $('#ai-proxy-url').value.trim();
    if ($('#ai-proxy-tok')) cur.proxyToken = $('#ai-proxy-tok').value.trim();
    if ($('#ai-k-gemini')) cur.keys.gemini = $('#ai-k-gemini').value.trim();
    if ($('#ai-k-anthropic')) cur.keys.anthropic = $('#ai-k-anthropic').value.trim();
    if ($('#ai-k-openai')) cur.keys.openai = $('#ai-k-openai').value.trim();
    if ($('#ai-b-openai')) cur.bases.openai = $('#ai-b-openai').value.trim();
    if ($('#ai-org')) cur.organizeModel = $('#ai-org').value;
    if ($('#ai-wrt')) cur.writeModel = $('#ai-wrt').value;
    if ($('#ai-r')) remember = $('#ai-r').checked;
  }

  function draw(msg) {
    const isProxy = cur.mode === 'proxy';
    el.innerHTML =
      '<div class="card-h"><h2>AI 模型與安全連線</h2><span class="sub">可分別指定「病歷資料整理」與「撰寫病歷」模型</span></div>' +
      '<div class="seg" role="group" aria-label="連線模式" style="margin-bottom:10px">' +
        '<button type="button" id="ai-mode-direct" aria-pressed="' + (!isProxy) + '">自帶 API Key（直連）</button>' +
        '<button type="button" id="ai-mode-proxy" aria-pressed="' + isProxy + '">後端安全代理（Proxy）</button>' +
      '</div>' +
      (isProxy
        ? '<label class="field"><span>Proxy Base URL（例：https://your-worker.workers.dev）</span><input class="in" id="ai-proxy-url" value="' + esc(cur.proxyUrl) + '" placeholder="https://..."></label>' +
          '<label class="field" style="margin-top:8px"><span>存取權杖 Bearer Token（選填）</span><input class="in" id="ai-proxy-tok" type="password" autocomplete="off" value="' + esc(cur.proxyToken) + '"></label>' +
          '<p class="tiny muted" style="margin:6px 0 0">Proxy 模式不在瀏覽器存放 API Key，並由伺服器端執行二次去識別化與限流稽核（範本見 <code>proxy/worker.js</code>）。</p>'
        : '<div class="row2" style="gap:8px">' +
            '<label class="field"><span>Google Gemini API Key</span><input class="in" id="ai-k-gemini" type="password" autocomplete="off" value="' + esc(cur.keys.gemini) + '" placeholder="AIza..."></label>' +
            '<label class="field"><span>Anthropic（Claude）API Key</span><input class="in" id="ai-k-anthropic" type="password" autocomplete="off" value="' + esc(cur.keys.anthropic) + '" placeholder="sk-ant-..."></label>' +
          '</div>' +
          '<div class="row2" style="gap:8px;margin-top:8px">' +
            '<label class="field"><span>OpenAI／相容端點 Key（選填）</span><input class="in" id="ai-k-openai" type="password" autocomplete="off" value="' + esc(cur.keys.openai) + '" placeholder="sk-..."></label>' +
            '<label class="field"><span>OpenAI Base URL（選填）</span><input class="in" id="ai-b-openai" value="' + esc(cur.bases.openai) + '" placeholder="https://api.openai.com/v1"></label>' +
          '</div>'
      ) +
      '<div class="row2" style="margin:10px 0">' +
        '<button class="btn sm" id="ai-load" type="button">↻ 載入帳號可用模型</button>' +
      '</div>' +
      '<div class="row2" style="gap:8px">' +
        '<label class="field"><span>病歷資料整理模型（整理、臨時紀錄、縮短 PI）</span><select class="in" id="ai-org">' + renderRoleOptions(cur, cur.organizeModel) + '</select></label>' +
        '<label class="field"><span>撰寫病歷模型（急診／入院病歷、修訂與問答）</span><select class="in" id="ai-wrt">' + renderRoleOptions(cur, cur.writeModel) + '</select></label>' +
      '</div>' +
      '<p class="tiny muted" style="margin:6px 0 0">尚未填入 Key 或無法取得帳號詳細清單時，仍保底提供 <b>Google Gemini</b> 與 <b>Anthropic Claude</b> 選項供直接切換。</p>' +
      '<label class="tiny" style="display:block;margin:8px 0"><input id="ai-r" type="checkbox"' + (remember ? ' checked' : '') + '> 記住這台裝置（Key 存在瀏覽器；公用電腦請勿勾選）</label>' +
      '<div class="row2" style="gap:6px">' +
        '<button class="btn primary sm" id="ai-save" type="button">儲存設定</button>' +
        '<button class="btn sm" id="ai-test-org" type="button">測整理模型</button>' +
        '<button class="btn sm" id="ai-test-wrt" type="button">測撰寫模型</button>' +
        '<button class="btn ghost sm" id="ai-clear" type="button">清除</button>' +
      '</div>' +
      '<p class="tiny muted" id="ai-msg" style="margin:8px 0 0">' + esc(msg || '') + '</p>';
    wire();
  }

  function wire() {
    $('#ai-mode-direct').onclick = () => { readInputs(); cur.mode = 'direct'; draw('已切換為直連模式'); };
    $('#ai-mode-proxy').onclick = () => { readInputs(); cur.mode = 'proxy'; draw('已切換為後端安全代理模式'); };
    $('#ai-load').onclick = async () => {
      readInputs();
      draw('載入帳號可用模型中…');
      const r = await discoverAvailableModels(cur);
      cur.discovered = r.discovered;
      if (r.totalCount > 0) {
        draw('已載入共 ' + r.totalCount + ' 個可用模型' + (Object.keys(r.errors).length ? '（部分供應商失敗：' + Object.keys(r.errors).join(', ') + '）' : ''));
      } else {
        draw('無法取得詳細清單（已提供 Gemini / Claude 預設選單）' + (Object.values(r.errors).length ? '：' + Object.values(r.errors).join('；') : ''));
      }
    };
    $('#ai-save').onclick = () => {
      readInputs();
      saveCfg(cur, remember);
      notifyAiCfgChange(cur);
      draw('已儲存並同步至病歷與入院頁面');
      if (onChange) onChange(Object.assign({}, cur));
    };
    const runTest = async task => {
      readInputs();
      draw('測試' + (task === 'organize' ? '整理' : '撰寫') + '模型中…');
      try {
        const s = createSample(() => Object.assign({}, cur, { maxTokens: 64 }));
        const r = await s('Reply with the single word OK.', { task });
        draw('連線成功（' + r.providerApplied + ' / ' + r.modelApplied + '）');
      } catch (e) {
        draw('測試失敗：' + (e.code || '') + ' ' + String(e.message).slice(0, 120));
      }
    };
    $('#ai-test-org').onclick = () => runTest('organize');
    $('#ai-test-wrt').onclick = () => runTest('write');
    $('#ai-clear').onclick = () => {
      clearCfg();
      cur = loadUiCfg();
      remember = false;
      notifyAiCfgChange(cur);
      draw('已清除儲存設定');
      if (onChange) onChange(null);
    };
  }

  draw();
}

export { mountAiSettings, mountTaskModelBar, onAiCfgChange, notifyAiCfgChange, getRoleShortLabel, renderRoleOptions };
