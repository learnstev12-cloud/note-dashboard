/* 標準臨床病例回歸測試（5 大核心案例：胸痛 ACS、育齡腹痛、眩暈 HINTS、高齡敗血症過敏、合成入院病歷） */
import assert from 'node:assert/strict';
import { SYNTHETIC_STROKE_SAMPLE } from './fixtures/synthetic-stroke.js';
import { routePack, scoreResults, ABX, abxMdrLines } from '../core/clinical-data.js';
import { parseTriage, isContrast, isCT, isHcg, medConflict, parseOrderPaste, parseChart } from '../core/parsers.js';
import { scrubPromptWithPatients } from '../core/scrub.js';
import { autoShift } from '../core/shift.js';
import { parseAdmissionSource, buildMockAdmissionNote, auditAdmissionNote } from '../admission/admission.js';

const t = (name, fn) => {
  try { fn(); console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name, e); process.exitCode = 1; }
};

t('病例 1：胸痛 ACS / 主動脈剝離 + 顯影劑防呆 + 反轉血壓修正', () => {
  const tri = parseTriage('檢傷級數：第二級 年齡：62歲 性別：男 床號：R12 主訴：胸悶痛冒冷汗放射至左肩 BT:36.7 HR:108 RR:22 舒張壓/收縮壓 :94/158mmHg SpO2:95% GCS E4V5M6');
  assert.equal(tri.ttas, 2);
  assert.equal(tri.vitals.rr, 22, 'bed R12 must not overwrite RR');
  assert.equal(tri.vitals.sbp, 158);
  assert.equal(tri.vitals.dbp, 94);
  assert.equal(routePack('胸悶痛冒冷汗', '62'), 'chest');
  assert.equal(isContrast('CTA aorta'), true);
  assert.equal(isCT('CTA aorta'), true);
  const p = {
    age: '62', sex: 'M', pack: 'chest', vitals: tri.vitals,
    intake: { q: { heartHx: '高度懷疑', heartEcg: '明顯 ST 偏移', heartTrop: '1–3 倍正常上限', wellsLikely: '否' }, ph: ['HTN', 'DM'], peFind: [] }
  };
  const heart = scoreResults(p).find(r => r.name === 'HEART');
  assert.equal(heart.level, 'bad');
});

t('病例 2：育齡女性右下腹痛（Alvarado + 懷孕警戒）', () => {
  assert.equal(routePack('臍周痛轉移至右下腹 1 天', '28'), 'abd');
  assert.equal(isHcg('urine hCG'), true);
  const p = {
    age: '28', sex: 'F', pack: 'abd', vitals: { bt: 38.2, hr: 104, rr: 18, sbp: 116, dbp: 72, spo2: 99 },
    intake: { q: { migrate: '有轉移（臍周→右下腹）', sx: { '噁心': 'y', '食慾差': 'y' }, preg: '可能懷孕', abdPe: '已做完', wbc10: '是', leftShift: '是' }, peFind: ['RLQ 壓痛', '反彈痛'] }
  };
  const alv = scoreResults(p).find(r => r.name.includes('Alvarado'));
  assert.ok(alv && alv.level === 'warn');
});

t('病例 3：急性持續性眩暈 HINTS 中樞徵象與複測生命徵象', () => {
  assert.equal(routePack('天旋地轉走路不穩', '74'), 'dizzy');
  const p = {
    age: '74', sex: 'M', pack: 'dizzy', vitals: { sbp: 182, dbp: 102, hr: 88 },
    vitalsLog: [{ at: Date.now(), sbp: 168, dbp: 94, hr: 84 }],
    intake: { q: { vtype: '天旋地轉', dzPattern: '持續', gait: '無法站立或行走', hintsHit: '雙側正常', hintsNys: '方向改變、垂直或純旋轉', hintsSkew: '沒有' }, peFind: ['方向改變眼振'] }
  };
  const hints = scoreResults(p).find(r => r.name === 'HINTS');
  assert.equal(hints.level, 'bad');
});

t('病例 4：高齡發燒敗血症 qSOFA + 抗生素過敏衝突 + 醫囑貼上分類', () => {
  const p = {
    age: '81', sex: 'F', pack: 'fever', vitals: { bt: 39.1, hr: 116, rr: 24, sbp: 96, dbp: 58, spo2: 94, gcs: 14 },
    intake: { q: { sx: { '意識改變': 'y' } }, allergy: ['penicillin', 'sulfa'] }
  };
  const qsofa = scoreResults(p).find(r => r.name.includes('qSOFA'));
  assert.equal(qsofa.level, 'bad');
  assert.equal(medConflict('Piperacillin/tazobactam 4.5g IV', ['penicillin']).level, 'red');
  assert.equal(medConflict('Ceftriaxone 2g IV', ['penicillin']).level, 'yellow');
  const uti = ABX.find(x => x.id === 'uti');
  assert.ok(abxMdrLines(uti, ['曾培養出 ESBL']).some(l => l.includes('Meropenem')));
  const pasted = parseOrderPaste('2026/12/29 10:00\tCBC+DC\n2026/12/29 10:01\tMeropenem 1g IV q8h', { chartNo: '6641209' });
  assert.equal(pasted.filter(x => x.kind === 'order').length, 1);
  assert.equal(pasted.filter(x => x.kind === 'med').length, 1);
});

t('病例 5：合成 Admission 樣本回歸 + 自訂班表 + 去識別化 + parseChart', () => {
  const parsed = parseAdmissionSource(SYNTHETIC_STROKE_SAMPLE, '神內00990101.txt');
  const note = buildMockAdmissionNote(parsed);
  assert.equal(auditAdmissionNote(parsed, note).length, 0);

  const scrubbed = scrubPromptWithPatients('王大明 00990101 腹痛', 'p1', { p1: { chartNo: '00990101', name: '王大明' } });
  assert.ok(!scrubbed.includes('王大明') && !scrubbed.includes('00990101'));

  /* 自訂班表取代硬編碼 SCHEDULE */
  const custom = autoShift(new Date('2026-12-29T09:00:00').getTime(), { day: ['2026-12-29'], night: [] });
  assert.deepEqual(custom, { date: '2026-12-29', name: '白班' });
  const nightFollow = autoShift(new Date('2026-12-30T09:00:00').getTime(), { day: [], night: ['2026-12-29'] });
  assert.deepEqual(nightFollow, { date: '2026-12-29', name: '夜班' });

  const ch = parseChart('[CC]\nChest pain\n[PI]\nAcute onset\n[PE]\nBP 120/80\n[PLAN]\n- ECG\n[ICD10]\n- R07.9 Chest pain');
  assert.equal(ch.cc, 'Chest pain');
});
