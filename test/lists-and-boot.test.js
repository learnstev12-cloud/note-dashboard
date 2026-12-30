import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const stripMod = code => code
  .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*$/gm, '')
  .replace(/^\s*import\s+['"][^'"]+['"];\s*$/gm, '')
  .replace(/^\s*export\s+default\s+[\s\S]*$/gm, '')
  .replace(/^\s*export\s*\{[\s\S]*?\};\s*$/gm, '');

function makeEl(id = '', tag = 'DIV') {
  const el = {
    id, tagName: tag, innerHTML: '', textContent: '', value: '', className: '',
    dataset: {}, style: {}, children: [], parentElement: null, hidden: false,
    classList: { add(){}, remove(){}, toggle(){}, contains(){ return false; } },
    setAttribute(k, v) { this[k] = v; }, getAttribute(k) { return this[k] || null; },
    removeAttribute() {},
    appendChild(c) { this.children.push(c); c.parentElement = this; return c; },
    insertAdjacentHTML() {}, remove() {}, focus() {}, select() {}, click() {},
    addEventListener() {}, removeEventListener() {},
    querySelector(sel) { return sel.startsWith('#') ? (els[sel.slice(1)] || null) : null; },
    querySelectorAll() { return []; },
    closest() { return null; },
    getBoundingClientRect() { return { top: 0, left: 0, width: 100, height: 30 }; }
  };
  return el;
}

const els = {};
const getEl = id => (els[id] || (els[id] = makeEl(id)));
['topbar', 'view', 'toast', 'undo', 'undo-msg'].forEach(getEl);

const storage = new Map();
const sandbox = {
  console,
  setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
  requestAnimationFrame: () => 1,
  addEventListener() {}, removeEventListener() {}, scrollTo() {}, scrollBy() {},
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  getComputedStyle: () => ({ top: '0px' }),
  innerHeight: 800, innerWidth: 1280, scrollY: 0,
  Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Map, Set, WeakMap, Promise, Error, TypeError, ReferenceError,
  Uint8Array, TextDecoder, TextEncoder, URL,
  Blob: class {}, FileReader: class {}, Event: class {}, CustomEvent: class {},
  AbortController: class { abort() {} signal = {}; },
  MutationObserver: class { observe() {} disconnect() {} },
  localStorage: {
    getItem: k => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k)
  },
  location: { hash: '#board', href: 'http://localhost:3000/', protocol: 'http:', reload() {} },
  history: { replaceState() {} },
  navigator: { clipboard: { writeText: async () => {} } },
  confirm: () => true, alert: () => {}, prompt: () => '',
  fetch: async () => ({ ok: false, status: 404, json: async () => ({}), text: async () => '' }),
  document: {
    body: makeEl('body', 'BODY'),
    documentElement: makeEl('html', 'HTML'),
    head: makeEl('head', 'HEAD'),
    activeElement: null,
    hidden: false,
    getElementById: id => getEl(id),
    createElement: tag => makeEl('', tag.toUpperCase()),
    querySelector: sel => (sel.startsWith('#') ? getEl(sel.slice(1)) : null),
    querySelectorAll: () => [],
    addEventListener() {}, removeEventListener() {}
  }
};
const capturedPrompts = [];
sandbox.claude = {
  byok: true,
  async use(name) {
    if (name !== 'sample') return null;
    return async (input, opts = {}) => {
      capturedPrompts.push({ input, opts });
      const text = [
        '[CC]', 'Chest pain with elevated troponin',
        '[PI]', '65 y/o male with HTN and chest tightness. Retest Troponin 0.48 ng/mL; CTA excluded aortic dissection; cardiology advised CCU admission.',
        '[PH]', 'HTN',
        '[MED]', 'None',
        '[ALLERGY]', 'NKDA',
        '[PE]', 'Vital signs: BT 36.5, HR 102, RR 20, BP 145/88, SpO2 96%, GCS E4V5M6\nManual PE note preserved: mild diaphoresis',
        '[PLAN]', '- Admit to CCU per cardiology consultation',
        '[ICD10]', '- I21.4 NSTEMI',
        '[ORDERS]', '- Repeat Troponin｜追蹤趨勢',
        '[DDX]', '- NSTEMI',
        '[REDFLAGS]', '- 密切監測胸痛與心電圖變化'
      ].join('\n');
      if (opts.onText) opts.onText({ text });
      return { text, truncated: false, modelApplied: 'mock-claude', modelTierApplied: 'default' };
    };
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.__MOD__ = {};

vm.createContext(sandbox);

/* Load extracted core modules in the same order as index.html */
const shiftSrc = stripMod(read('core/shift.js'));
const scrubSrc = stripMod(read('core/scrub.js'));
const clinicalSrc = stripMod(read('core/clinical-data.js'));
const parsersSrc = stripMod(read('core/parsers.js'));
const admitSrc = stripMod(read('admission/admission.js'));

vm.runInContext(`
  window.__MOD__.shift = (function(){ ${shiftSrc}\n return { WEEK, ymd, parseDateList, autoShift, shiftKey, parseKey, shiftLabel }; })();
  window.__MOD__.scrub = (function(){ ${scrubSrc}\n return { ID_STOP, ID_VALUE, DATE_VALUE, ID_RES, reEsc, SURNAMES, SURNAME_2, SURNAME_SOFT, NAME_TITLES, NAME_PLACEHOLDER, hasCJK, cleanName, nameSrc, surnameOf, stripName, namesOf, nameOldPart, dropNames, nameValue, triageName, scrubPromptWithPatients }; })();
  window.__MOD__.clinical = (function(){ ${clinicalSrc}\n return { isObj, halfDigits, CN_DIGIT, cnNum, parseAge, numVal, S, M, T, TX, TM, N, SC, SEC, R, ONSET, ONSET_T, COURSE, PATTERN, SEV, YN, isF, fertile, notF, ageLt, triY, hasOpt, probIn, peTick, PREG_OPTS, PREG, LMP_F, ANTICO, ANTICO_LAST, TET_OPTS, TETANUS, PE_OPTS, SI_NOW, PRIOR_SA, HIST_SRC, REFUSE, CAPACITY, ABD_LOC, appyArea, isBurn, pedSz, PO, PACKS, PACK_ORDER, ANAPH_RE, EXPOSE_RE, ZOSTER_RE, FEVER_RE, KID_FEVER_RE, routePack, detectPack, packOf, VIT_GROUPS, vitalsLogOf, latestVitals, triOf, negStrip, triB, pfHas, ageNum, ynB, notAdult, legSwell, scoreItems, SCORES, shownQ, triSrcShown, scoreAnswers, scoreResults, findQ, MDR_HOSP, MDR_NH, MDR_HD, MDR_MRSA, MDR_PSA, MDR_ESBL, ABX_MDR, ABX_FOOT, ABX_PEDS_FOOT, ABX, ABX_PEDS, ABX_PACKS, ABX_PEDS_PACKS, isPeds, abxShown, abxTier, abxMdrLines, abxSummary }; })();
  window.__MOD__.parsers = (function(){
    const { vitalsLogOf, latestVitals } = window.__MOD__.clinical;
    const { triageName } = window.__MOD__.scrub;
    ${parsersSrc}
    return { norm, CN_NUM, SEX_RES, CC_STOP, VITAL_START, BED_RE, parseTriage, vitalItems, vitalsHTML, vitalsAbnormal, vitalsText, retestItems, CT_ABBR, orderCat, CAT_LABEL, needsConsent, isCT, CONTRAST_BOTH, CONTRAST_NO, CONTRAST_YES, isContrast, isHcg, METFORMIN, TOPICAL, TOPICAL_OK, DRUG_CLASSES, allergyClasses, allergyList, realAllergies, medConflict, GROUP_WIN, clusterByTime, resultOf, rowResult, trackRows, medKind, MED_FLUID, timeToday, parseOrderPaste, SEC_TAG, usesPlan, chartSecs, chartToTagged, chartDx, parseChart, chartText };
  })();
  (function(){ ${admitSrc} })();
`, sandbox, { filename: 'modules.js' });

/* Extract main module script from index.html and replace imports with __MOD__ */
const indexHtml = read('index.html');
const modMatch = indexHtml.match(/<script type="module">([\s\S]*?)<\/script>/);
assert.ok(modMatch, 'index.html should contain <script type="module">');
let mainCode = modMatch[1].replace(
  /import\s+\{[\s\S]*?\}\s+from\s+'\.\/core\/clinical-data\.js';\s*import\s+\{[\s\S]*?\}\s+from\s+'\.\/core\/scrub\.js';\s*import\s+\{[\s\S]*?\}\s+from\s+'\.\/core\/parsers\.js';\s*import\s+\{[\s\S]*?\}\s+from\s+'\.\/core\/shift\.js';\s*import\s+'\.\/admission\/admission\.js';/,
  () => `
    const { isObj, halfDigits, CN_DIGIT, cnNum, parseAge, numVal, S, M, T, TX, TM, N, SC, SEC, R, ONSET, ONSET_T, COURSE, PATTERN, SEV, YN, isF, fertile, notF, ageLt, triY, hasOpt, probIn, peTick, PREG_OPTS, PREG, LMP_F, ANTICO, ANTICO_LAST, TET_OPTS, TETANUS, PE_OPTS, SI_NOW, PRIOR_SA, HIST_SRC, REFUSE, CAPACITY, ABD_LOC, appyArea, isBurn, pedSz, PO, PACKS, PACK_ORDER, ANAPH_RE, EXPOSE_RE, ZOSTER_RE, FEVER_RE, KID_FEVER_RE, routePack, detectPack, packOf, VIT_GROUPS, vitalsLogOf, latestVitals, triOf, negStrip, triB, pfHas, ageNum, ynB, notAdult, legSwell, scoreItems, SCORES, shownQ, triSrcShown, scoreAnswers, scoreResults, findQ, MDR_HOSP, MDR_NH, MDR_HD, MDR_MRSA, MDR_PSA, MDR_ESBL, ABX_MDR, ABX_FOOT, ABX_PEDS_FOOT, ABX, ABX_PEDS, ABX_PACKS, ABX_PEDS_PACKS, isPeds, abxShown, abxTier, abxMdrLines, abxSummary } = window.__MOD__.clinical;
    const { ID_STOP, ID_VALUE, DATE_VALUE, ID_RES, reEsc, SURNAMES, SURNAME_2, SURNAME_SOFT, NAME_TITLES, NAME_PLACEHOLDER, hasCJK, cleanName, nameSrc, surnameOf, stripName, namesOf, nameOldPart, dropNames, nameValue, triageName, scrubPromptWithPatients } = window.__MOD__.scrub;
    const { norm, CN_NUM, SEX_RES, CC_STOP, VITAL_START, BED_RE, parseTriage, vitalItems, vitalsHTML, vitalsAbnormal, vitalsText, retestItems, CT_ABBR, orderCat, CAT_LABEL, needsConsent, isCT, CONTRAST_BOTH, CONTRAST_NO, CONTRAST_YES, isContrast, isHcg, METFORMIN, TOPICAL, TOPICAL_OK, DRUG_CLASSES, allergyClasses, allergyList, realAllergies, medConflict, GROUP_WIN, clusterByTime, resultOf, rowResult, trackRows, medKind, MED_FLUID, timeToday, parseOrderPaste, SEC_TAG, usesPlan, chartSecs, chartToTagged, chartDx, parseChart, chartText } = window.__MOD__.parsers;
    const { WEEK, ymd, parseDateList, autoShift: calcAutoShift, shiftKey, parseKey, shiftLabel } = window.__MOD__.shift;
  `
);

/* Run index.html main script — will throw ReferenceError if any identifier is missing */
vm.runInContext(mainCode, sandbox, { filename: 'index-main.js' });
const ed = sandbox.__ed;
assert.ok(ed, 'window.__ed must exist after boot');

/* 1. Boot render checks */
assert.ok(els.topbar.innerHTML.includes('看板'), 'topbar renders 看板 nav');
assert.ok(els.topbar.innerHTML.includes('清單'), 'topbar renders 清單 nav');
assert.ok(els.view.innerHTML.length > 50, 'board renders non-empty HTML');

/* 2. Prompt helpers exist and work */
const now = Date.now();
const sk = sandbox.__MOD__.shift.shiftKey(ed.currentShift());
const p1 = {
  id: 'p_t1', shiftKey: sk, seq: 1, createdAt: now - 3600000, updatedAt: now - 60000,
  chartNo: '1234567', name: '王小明', age: '65', sex: 'M', ttas: 2,
  complaint: '胸悶冒冷汗', vitals: { bt: 36.5, hr: 102, rr: 20, sbp: 145, dbp: 88, spo2: 96, gcs: 15, gcsText: 'E4V5M6' },
  pack: 'chest', intake: { story: 'chest pain', q: {}, ph: ['HTN'], med: [], allergy: ['NKDA'], peFind: [], peText: '', note: '' },
  chart: { cc: 'Chest pain', pi: '65 y/o male with HTN.', ph: 'HTN', med: 'None', allergy: 'NKDA', pe: 'BT 36.5', plan: '- ECG', icd: 'R07.9 Chest pain' },
  orders: [], meds: [], notes: [], checks: {}, dispo: { type: '住院', detail: '神內', at: now }, consult: null, discharge: {}, closedAt: null
};
const p2 = {
  id: 'p_t2', shiftKey: '2026-01-01_白班', seq: 2, createdAt: now - 20 * 86400000, updatedAt: now - 20 * 86400000,
  chartNo: '7654321', name: '陳大華', age: '50', sex: 'F', ttas: 3,
  complaint: '頭暈嘔吐', vitals: { bt: 36.7, hr: 84, rr: 18, sbp: 130, dbp: 80, spo2: 98 },
  pack: 'dizzy', intake: { story: 'vertigo', q: {}, ph: [], med: [], allergy: ['NKDA'], peFind: [], peText: '', note: '' },
  chart: null, orders: [], meds: [], notes: [], checks: {}, dispo: { type: '出院', detail: '', at: now - 20 * 86400000 }, consult: null, discharge: { diag: true, meds: true, followup: true, edu: true }, closedAt: now - 20 * 86400000
};
ed.Store.create(p1);
ed.Store.create(p2);

assert.ok(ed.revisePrompt(p1, '加註喘').includes('加註喘'), 'revisePrompt works');
assert.ok(ed.shortenPrompt('long text').includes('long text'), 'shortenPrompt works');
assert.ok(ed.notePrompt(p1, '12:00', '穩定').includes('12:00'), 'notePrompt works');
assert.ok(ed.askPrompt(p1, '下一步？').includes('下一步？'), 'askPrompt works');

/* 3. Custom list lifecycle */
const teach = ed.ensureListByName('教學個案');
assert.ok(teach && teach.id, 'created list 教學個案');
const teachDup = ed.ensureListByName('  教學個案 ');
assert.equal(teachDup.id, teach.id, 'deduplicates trimmed list name');
assert.equal(ed.customLists().length, 1);

/* Move open patient p1 to custom list (without closing) -> removed from #board and #handoff */
assert.ok(ed.boardHTML().includes('1234567'), 'p1 initially on board');
assert.ok(ed.handoffLines(true).some(l => l.includes('1234567')), 'p1 initially in handoff');
ed.movePatientToList(ed.Store.patients.p_t1, teach.id, { close: false });
assert.ok(!ed.boardHTML().includes('1234567'), 'p1 hidden from main board once moved to custom list');
assert.ok(!ed.handoffLines(true).some(l => l.includes('1234567')), 'p1 excluded from default handoff once moved to custom list');
assert.ok(ed.listsHTML().includes('1234567'), 'p1 shown in #lists');
assert.equal(ed.listCount(teach.id), 1);

/* Close p1 into another custom list */
const follow = ed.ensureListByName('待追蹤報告');
ed.movePatientToList(ed.Store.patients.p_t1, follow.id, { close: true });
assert.ok(ed.Store.patients.p_t1.closedAt > 0, 'p1 closed when moved with close:true');
assert.equal(ed.Store.patients.p_t1.listId, follow.id);

/* Export custom list works and excludes other lists */
const ex = ed.exportText('list:' + follow.id);
assert.equal(ex.count, 1);
assert.ok(ex.text.includes('===== 自訂清單 | 待追蹤報告 ====='));
assert.ok(ex.text.includes('1234567'));
assert.ok(!ex.text.includes('7654321'));

/* Retention protects patients filed in custom lists */
assert.equal(ed.oldClosed().length, 1, 'unlisted old closed p2 appears in oldClosed');
ed.movePatientToList(ed.Store.patients.p_t2, follow.id);
assert.equal(ed.oldClosed().length, 0, 'custom-list old closed p2 protected from oldClosed pruning');

/* Rename list */
assert.equal(ed.renameCustomList(follow.id, '神內重點追蹤'), true);
assert.equal(ed.findList(follow.id).name, '神內重點追蹤');
assert.equal(ed.renameCustomList(follow.id, '教學個案'), false, 'reject duplicate name on rename');

/* Move patient back to main board (pinBoard keeps closed old-shift patient visible) */
ed.movePatientToList(ed.Store.patients.p_t2, '');
assert.equal(ed.Store.patients.p_t2.listId, '');
assert.equal(ed.Store.patients.p_t2.pinBoard, true);
assert.ok(ed.boardHTML().includes('已結案'), 'board shows 已結案 counter including pinned patient');

/* Delete list returns remaining patients safely back to main board */
const returned = ed.deleteCustomList(follow.id);
assert.equal(returned, 1, '1 patient returned from deleted list');
assert.equal(ed.findList(follow.id), null);
assert.equal(ed.Store.patients.p_t1.listId, '');
assert.equal(ed.Store.patients.p_t1.pinBoard, true);
assert.ok(ed.patientList(ed.Store.patients.p_t1) === null, 'orphan-safe patientList returns null');

/* Sheet open/close works cleanly */
ed.openListSheet('p_t1');
assert.ok(els['list-backdrop'] && els['list-backdrop'].innerHTML.includes('移動結案病人清單'), 'list sheet renders');
ed.closeListSheet();

/* Boot watchdog script check */
const watchdogMatch = indexHtml.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/);
assert.ok(watchdogMatch, 'index.html includes classic boot watchdog script');
new vm.Script(watchdogMatch[1]);

/* 4. ED Chart new-info regeneration */
const chartBaseTime = Date.now() - 1800000;
const pReg = {
  id: 'p_reg', shiftKey: sk, seq: 9, createdAt: chartBaseTime - 600000, updatedAt: chartBaseTime,
  chartNo: '1234567', name: '王小明', age: '65', sex: 'M', ttas: 2,
  complaint: '胸悶冒冷汗', vitals: { bt: 36.5, hr: 102, rr: 20, sbp: 145, dbp: 88, spo2: 96, gcs: 15, gcsText: 'E4V5M6' },
  vitalsLog: [{ id: 'vl1', at: chartBaseTime + 600000, sbp: 132, dbp: 80, hr: 94 }],
  pack: 'chest', intake: { story: 'chest pain', q: {}, ph: ['HTN'], med: [], allergy: ['NKDA'], peFind: [], peText: '', note: '' },
  chart: {
    cc: 'Chest pain', pi: '65 y/o male with HTN.', ph: 'HTN', med: 'None', allergy: 'NKDA',
    pe: 'Vital signs: BT 36.5, HR 102, RR 20, BP 145/88, SpO2 96%, GCS E4V5M6\nManual PE note preserved: mild diaphoresis',
    plan: '- Follow up Troponin [待確認]', icd: 'R07.9 Chest pain',
    at: chartBaseTime, model: 'old-model', tier: 'default', factsKey: ''
  },
  orders: [{ id: 'o_t1', name: 'Troponin', cat: 'lab', at: chartBaseTime, seenAt: chartBaseTime + 700000, result: '0.48 ng/mL' }],
  meds: [], notes: [], checks: {}, dispo: null, consult: null, discharge: {}, closedAt: null
};
ed.Store.create(pReg);
const newEv = ed.chartNewEvents(ed.Store.patients.p_reg);
assert.ok(newEv.some(e => e.key === 'vitals'), 'chartNewEvents detects new retest vitals');
assert.ok(newEv.some(e => e.key === 'results' && e.text.includes('0.48')), 'chartNewEvents detects new lab result');

await ed.regenerateWithInfo(ed.Store.patients.p_reg, 'Troponin 0.48 ng/mL，CTA 排除剝離，心內會診建議收 CCU（王小明 1234567）');
assert.equal(capturedPrompts.length, 1, 'regenerateWithInfo calls AI sample once');
const sent = capturedPrompts[0].input;
assert.ok(sent.includes('整合新資訊並重新生成完整急診病歷'), 'prompt uses augmentation mode');
assert.ok(sent.includes('Manual PE note preserved'), 'prompt includes manual edit from existing chart');
assert.ok(!sent.includes('王小明') && !sent.includes('1234567'), 'prompt scrubs PHI name and chartNo');

const pAfter = ed.Store.patients.p_reg;
assert.ok(ed.hasPrev(pAfter.chart), 'previous chart version saved for undo');
assert.equal(pAfter.chartUpdates.length, 1, 'supplement history persisted on patient');
assert.equal(ed.factsStale(pAfter.chart, pAfter), false, 'factsStale is false right after regeneration');
assert.ok(pAfter.chart.plan.includes('CCU'), 'regenerated chart incorporates new plan');

/* 5. Owner-only isolation: guest/non-owner cannot see 開發清單 or owner Drive history */
sandbox.EDAuth = { provider: 'guest', isOwner: false, accessDenied: true, user: { email: 'other@gmail.com' } };
assert.equal(ed.isOwner(), false, 'other@gmail.com must not be owner');
ed.renderTop(true);
assert.ok(!els.topbar.innerHTML.includes('開發清單'), 'non-owner topbar must hide 開發清單');
ed.Store.useGuest();
assert.equal(Object.keys(ed.Store.patients).length, 0, 'guest mode must start completely empty without reading owner records');
sandbox.location.hash = '#dev';
ed.render();
assert.ok(els.view.innerHTML.includes('僅限擁有者存取'), 'non-owner #dev must show access-denied message');
assert.ok(!els.view.innerHTML.includes('已完成里程碑'), 'non-owner #dev must not leak milestones');

sandbox.EDAuth = { provider: 'gdrive', isOwner: true, accessDenied: false, user: { email: 'learnstev12@gmail.com' } };
assert.equal(ed.isOwner(), true, 'learnstev12@gmail.com must be owner');
ed.Store.mode = 'db'; ed.Store.ready = true; ed.Store.confirmed = true;
ed.renderTop(true);
assert.ok(els.topbar.innerHTML.includes('開發清單'), 'owner topbar must show 開發清單');
assert.ok(els.topbar.innerHTML.includes('Drive 已同步'), 'owner topbar reflects Drive sync');
sandbox.location.hash = '#dev';
ed.render();
assert.ok(els.view.innerHTML.includes('已完成里程碑'), 'owner #dev shows milestones');
assert.ok(ed.listsHTML().includes('所有歷史病人'), 'owner #lists shows 所有歷史病人 tab');

console.log('lists-and-boot.test.js: all checks passed');
