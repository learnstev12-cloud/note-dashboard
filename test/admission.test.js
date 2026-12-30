/* 入院病歷解析、去識別化與檢核測試。執行：npm test */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseAdmissionSource,
  scrubAdmissionText,
  cleanHisFormNoise,
  classifyClinicalPaste,
  composeSourceWithUpdates,
  buildAdmissionAugmentPrompt,
  augmentMockAdmissionNote,
  buildProgressNotePrompt,
  parseProgressNote,
  formatProgressNoteText,
  buildMockProgressNote,
  buildMockAdmissionNote,
  formatAdmissionText,
  parseAdmissionNote,
  auditAdmissionNote
} from '../admission/admission.js';

import { SYNTHETIC_STROKE_SAMPLE } from './fixtures/synthetic-stroke.js';

const sampleText = SYNTHETIC_STROKE_SAMPLE;

const t = (name, fn) => {
  try { fn(); console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name, e); process.exitCode = 1; }
};

t('parseAdmissionSource：解析合成腦中風樣本基本資料、反轉血壓、時序、藥物、漏值與矛盾', () => {
  const p = parseAdmissionSource(sampleText, '神內00990101.txt');
  assert.equal(p.chartNo, '00990101');
  assert.equal(p.dept, '神經內科');
  assert.equal(p.ward, '0706S');
  assert.equal(p.age, '73');
  assert.equal(p.sex, 'M');
  assert.equal(p.ttas, 2);
  assert.equal(p.weightKg, 70);
  assert.equal(p.vitalsInitial.sbp, 215);
  assert.equal(p.vitalsInitial.dbp, 94);
  assert.equal(p.vitalsLatest.sbp, 141);
  assert.equal(p.vitalsLatest.dbp, 87);
  assert.equal(p.nihss, 5);
  assert.equal(p.preMrs, 1);
  assert.ok(p.lkw.includes('2026/12/26 22:00'), 'expected normalized ROC LKW, got: ' + p.lkw);
  assert.ok(p.studiesReported.some(s => /brain ct/i.test(s)), 'missing Brain CT report');
  assert.ok(p.studiesReported.some(s => /cxr/i.test(s)), 'missing CXR report');
  assert.ok(p.studiesReported.some(s => /ekg/i.test(s)), 'missing EKG report');
  const medJoined = p.medsSummary.join(' | ');
  for (const name of ['Aspirin', 'Clopidogrel', 'Famotidine', 'Forxiga', 'Lodiglit']) {
    assert.ok(medJoined.includes(name), 'missing consolidated med: ' + name + ' in ' + medJoined);
  }
  assert.ok(p.missingLabValues.includes('Creatinine'), 'Creatinine should be flagged missing numeric value');
  assert.ok(p.missingLabValues.includes('CBC'), 'CBC should be flagged missing numeric value');
  const confJoined = p.recordConflicts.map(d => d.title).join(' | ');
  assert.ok(confJoined.includes('跌倒'), 'recordConflicts should detect fall-history conflict');
  assert.ok(confJoined.includes('神經學檢查'), 'recordConflicts should detect neuro exam conflict');
  assert.ok(confJoined.includes('I11.0'), 'recordConflicts should flag unsupported I11.0');
  assert.ok(confJoined.includes('未附數值'), 'recordConflicts should flag missing lab values');
  assert.ok(!confJoined.includes('easy choking'), 'easy choking belongs in conditionChanges, not recordConflicts');
  assert.ok(!confJoined.includes('高血壓'), 'BP stabilization belongs in conditionChanges, not recordConflicts');

  const chgUp = p.conditionChanges.filter(c => c.direction === 'improved').map(c => c.title + ' ' + c.after).join(' | ');
  const chgDown = p.conditionChanges.filter(c => c.direction === 'worsened').map(c => c.title + ' ' + c.after).join(' | ');
  assert.ok(chgUp.includes('141/87'), 'conditionChanges improved should include BP stabilization');
  assert.ok(chgUp.includes('weakness'), 'conditionChanges improved should include right-side weakness improvement');
  assert.ok(chgDown.includes('coarse breathing sound'), 'conditionChanges worsened should include coarse breathing sound');
  assert.ok(chgDown.includes('easy choking'), 'conditionChanges worsened should include easy choking');

  const purposes = new Set(p.timeline.map(e => e.purpose));
  for (const req of ['onset', 'triage', 'diagnostic', 'consult', 'treatment', 'reassess', 'transfer']) {
    assert.ok(purposes.has(req), 'missing timeline purpose: ' + req);
  }
  const consultEv = p.timeline.find(e => e.purpose === 'consult');
  assert.ok(consultEv && consultEv.dept.includes('神經內科'), 'timeline must include 神經內科 specialist consult reply');
  assert.ok(consultEv.ts.includes('15:55'), 'consult reply timestamp should be 15:55, got: ' + consultEv.ts);
  assert.ok(p.timelineByPurpose.length >= 6, 'timelineByPurpose should group stages');
  assert.ok(p.timelineByDept.some(g => g.dept === '神經內科'), 'timelineByDept must include 神經內科');
  assert.ok(p.timelineByDept.some(g => g.dept === '急診醫學科'), 'timelineByDept must include 急診醫學科');
  assert.ok(p.timelineByDept.some(g => g.dept.includes('留觀')), 'timelineByDept must include 急診留觀 (OBN)');
});

t('scrubAdmissionText：移除病歷號、去前導零號碼、醫師姓名與員編', () => {
  const p = parseAdmissionSource(sampleText, '神內00990101.txt');
  const scrubbed = scrubAdmissionText(sampleText, p);
  for (const token of ['00990101', '990101', '林示範', '陳示範', '#9001']) {
    assert.ok(!scrubbed.includes(token), 'PHI/staff token leaked: ' + token);
  }
});

t('buildMockAdmissionNote + format + parseAdmissionNote + auditAdmissionNote：完整 9 段且通過檢核', () => {
  const p = parseAdmissionSource(sampleText, '神內00990101.txt');
  const note = buildMockAdmissionNote(p);
  const tagged = Object.entries({
    info: 'ADMIT_INFO', cc: 'CC', pi: 'PI', pmh: 'PMH',
    ros: 'ROS', pe: 'PE', lab: 'LAB_IMG', assess: 'ASSESSMENT', plan: 'PLAN'
  }).map(([k, tag]) => '[' + tag + ']\n' + note[k]).join('\n');
  const reparsed = parseAdmissionNote(tagged);
  assert.ok(reparsed, 'reparsed should not be null');
  assert.ok(reparsed.pe.includes('215/94'), 'PE must keep corrected initial BP');
  assert.ok(reparsed.pe.includes('141/87'), 'PE must keep latest BP');
  assert.ok((reparsed.info + reparsed.pe).includes('70 kg'), 'Note must keep weight 70 kg');
  assert.ok(reparsed.lab.includes('[待確認'), 'Missing labs must be flagged [待確認]');
  assert.ok(reparsed.pi.includes('easy choking'), 'PI must reflect easy choking');
  const warnings = auditAdmissionNote(p, reparsed);
  assert.equal(warnings.length, 0, 'Expected 0 audit warnings, got: ' + warnings.join('; '));
  assert.ok(formatAdmissionText(reparsed).includes('ADMISSION INFO'));
});

t('parseAdmissionSource：有數值的檢驗報告不會誤標漏值', () => {
  const labSample = [
    '病歷號：12345678',
    '年齡：43 歲 性別：男',
    '主訴：左上腹痛',
    'Vital Signs: BT:38.3 HR:105 RR:20 BP:88/50 SpO2:96%',
    'WBC: 19.18 x10^3/uL (H)',
    'CREA: 0.74 mg/dL',
    'Lipase: 1580 U/L (H)'
  ].join('\n');
  const p = parseAdmissionSource(labSample, '一般內12345678.txt');
  assert.equal(p.numericLabsCount, 3);
  assert.ok(!p.missingLabValues.includes('Creatinine'));
  assert.ok(!p.missingLabValues.includes('Lipase'));
  assert.ok(p.studiesReported.some(s => s.includes('1580')));
});

t('composeSourceWithUpdates + augmentMockAdmissionNote + buildAdmissionAugmentPrompt：補入新檢驗與影像並保留手動修訂', () => {
  const initialParsed = parseAdmissionSource(sampleText, '神內00990101.txt');
  assert.ok(initialParsed.missingLabValues.includes('Creatinine'));
  assert.ok(initialParsed.missingLabValues.includes('CBC'));

  const baseNote = buildMockAdmissionNote(initialParsed);
  baseNote.plan += '\n   - Manual physician edit: Notify family regarding stroke prognosis.';

  const newInfo = 'WBC: 7.8 x10^3/uL, HGB: 14.1 g/dL, PLT: 210, Creatinine: 0.92 mg/dL, Na: 138 mEq/L, K: 4.1 mEq/L, GPT: 22 U/L\nBrain MRI: acute left pontine infarction';
  const updates = [{ id: 'u1', ts: '2026/12/28 09:30', text: newInfo }];
  const combinedSource = composeSourceWithUpdates(sampleText, updates);
  const nextParsed = parseAdmissionSource(combinedSource, '神內00990101.txt');

  assert.ok(!nextParsed.missingLabValues.includes('Creatinine'), 'Creatinine should be resolved after update');
  assert.ok(!nextParsed.missingLabValues.includes('CBC'), 'CBC should be resolved after update');
  assert.ok(!nextParsed.missingLabValues.includes('GPT/ALT'), 'GPT/ALT should be resolved after update');
  assert.ok(nextParsed.studiesReported.some(s => /brain mri/i.test(s)), 'Brain MRI should be extracted into studiesReported');

  const updatedNote = augmentMockAdmissionNote(nextParsed, baseNote, newInfo);
  assert.ok(updatedNote.pi.includes('acute left pontine infarction'), 'PI should integrate new Brain MRI finding');
  assert.ok(updatedNote.lab.includes('0.92 mg/dL'), 'LAB_IMG should include newly provided Creatinine value');
  assert.ok(updatedNote.lab.includes('Brain MRI'), 'LAB_IMG should include Brain MRI');
  assert.ok(updatedNote.plan.includes('Manual physician edit: Notify family'), 'Manual edit in plan must be preserved');

  const scrubbedInfo = scrubAdmissionText(newInfo + ' 病歷號：00990101', nextParsed);
  const augPrompt = buildAdmissionAugmentPrompt(nextParsed, updatedNote, scrubbedInfo, updates);
  assert.ok(augPrompt.includes('整合新資訊並重新生成'), 'Prompt should include augmentation instruction');
  assert.ok(augPrompt.includes('Manual physician edit'), 'Prompt should preserve base note manual edit');
  assert.ok(!augPrompt.includes('00990101'), 'Prompt must not leak chart number');

  const warnings = auditAdmissionNote(nextParsed, updatedNote);
  assert.equal(warnings.length, 0, 'Expected 0 audit warnings after valid augmentation, got: ' + warnings.join('; '));
});

t('Web-HIS Admission Note 回歸：智慧分類、去除表單雜訊、解析表格檢驗／雙時點血壓與完整 9 段病歷', () => {
  const hisSample = [
    'Chief Complaint',
    'Sudden-onset right-sided weakness and slurred speech.',
    '',
    'Present Illness',
    'A 73-year-old male with a history of hypertension and type 2 diabetes mellitus was admitted to the hospital due to a stroke. On arrival at the emergency department, the patient\'s level of consciousness was E4V5M6 (Glasgow Coma Scale). Vital signs were as follows: temperature 36.5 °C, blood pressure 215/94 mmHg, pulse 73 beats per minute, respiratory rate 16 breaths per minute, and oxygen saturation 95% while breathing ambient air. Physical examination revealed dysarthria, right-sided weakness (muscle power 4/5 in upper and lower extremities), and an abnormal finger-to-nose test. Neurology consultation was obtained, and the patient was admitted to the neurology ward.',
    '',
    'Personal History',
    'Allergy',
    'No Known Allergies',
    'Past History',
    'Age-adjusted Charlson Comorbidity Index (AACCI)',
    'Myocardial infarction', 'Yes', 'No',
    'Leukemia', 'Yes', 'No',
    'AIDS', 'Yes', 'No',
    'Age-adjusted Charlson Comorbidity Index (points)',
    '3',
    'Other History', 'Nil',
    'Medication History', 'Nil',
    'Nutritional Evaluation',
    'Malnutrition Universal Screening Tool, MUST',
    'Height(cm)\tWeight(kg)\tBody Mass Index(BMI)',
    '170', '70', '24.22',
    'Total score： 0',
    'Functional Assessment',
    'Katz Index of Independence in Activities of Daily Living',
    'BATHING', 'Points：(1)',
    'Needs help with bathing more than one part of the body.',
    'Total Points\t6',
    'Score of 6 = High, the patient is independent.',
    'Review of the System',
    'General', 'Unremarkable', 'Abnormal',
    'Skin', 'Normal', 'Abnormal',
    'Physical Examination',
    'Vital signs',
    'BT(℃)\tBP (mmHg)\tPR(/min)\tRR(/min)\tTool\tPain score',
    '36.3', '147', '/', '85', '76', '16',
    'Total GCS： 15 ( Eyes：4 Verbal：5 Motor：6)',
    'Neurological Examination',
    'GCS: E4V5M6, alert',
    'Dysarthria (+)',
    'Muscle power RU/LU/RL/LL = 4/5/4/5',
    'Finger-nose-finger test: No dysmetria',
    'No sensory deficit',
    'Laboratory findings',
    'Blood',
    'Random Glucose(Blood)', '80~140',
    'Neutrophil', '40.0~74.0',
    'PT INR', '<1.20',
    'MNPT\tAPTT', '32.0~45.1',
    '2026-12-27T15:05\t262\t72.9\t1.00\t13.4\t32.8',
    'Creatinine(Blood)', '0.70~1.30',
    'eGFR-CKD-EPI\tALT(GPT)', '<45',
    'Na, Sodium(Blood)', '136~145',
    'K, Potassium', '3.5~5.1',
    '2026-12-27T15:05\t0.90\t90.2\t13\t139\t3.9',
    'RBC x10^6/ul', '4.70~6.10',
    'Hb g/dl', '14.0~18.0',
    'Hct %', '42.0~52.0',
    'MCV fl', '80.0~99.0',
    'MCH pg', '27.0~34.0',
    '2026-12-27T15:05\t5.39\t15.8\t45.3\t84.0\t29.3',
    'MCHC g/dl', '31.0~37.0',
    'RDW-CV %', '11.0~16.0',
    'WBC x10^3/ul', '4.80~10.80',
    'Lymphocyte %', '19.0~48.0',
    'Monocyte %', '3.4~9.0',
    '2026-12-27T15:05\t34.9\t12.1\t9.77\t20.7\t5.1',
    'Eosinophil %', '0.0~7.0',
    'Basophil %', '0.0~1.5',
    'Platelet x10^3/ul', '130~400',
    'PT second', '11.0~15.0',
    '2026-12-27T15:05\t0.8\t0.5\t147\t13.4',
    'Urine',
    'Urine Routine\tColor\tTurbidity\tSpecific Gravity', '1.003~1.035',
    'PH', '5.0~8.0',
    '2026-12-28T20:59\tUrine Routine & Sediment(Sysmex)\tSTRAW\t-\t1.036\t5.5',
    'Glucose\tProtein\tOccult blood\tKetone\tUrobilinogen',
    '2026-12-28T20:59\t4+(>2000 mg/dL)\t+/-(<30 mg/dL)\t+/-(<0.06 mg/dL)\t3+(>80 mg/dL)\tNormal(≦1.5 mg/dL)',
    'Image finding',
    '(2026/12/27) Brain CT Routine(-C)',
    'IMPRESSION:',
    'No evidence of intracranial hemorrhage. Lacunar infarctions in bilateral basal ganglia and left pons.',
    'ECG finding',
    'Sinus rhythm.',
    'Impressions',
    '1. Cerebral infarction',
    '2. Hypertension',
    '3. Hyperglycemia',
    'Plan (Management)',
    '- Aspirin + Clopidogrel for secondary stroke prevention'
  ].join('\n');

  const cls = classifyClinicalPaste(hisSample, true);
  assert.equal(cls.kind, 'admission', 'Full HIS note must classify as admission even with existing note');
  assert.equal(cls.subKind, 'his_admission_note');

  const cleaned = cleanHisFormNoise(hisSample);
  assert.ok(!cleaned.includes('Leukemia\nYes\nNo'), 'Unselected radio items must be removed');
  assert.ok(!cleaned.includes('Needs help with bathing'), 'Katz rubric must be removed');
  assert.ok(cleaned.includes('3'), 'AACCI score must be preserved');

  const p = parseAdmissionSource(hisSample, '');
  assert.equal(p.isHisAdmission, true);
  assert.equal(p.dept, '神經內科');
  assert.equal(p.age, '73');
  assert.equal(p.sex, 'M');
  assert.equal(p.heightCm, 170);
  assert.equal(p.weightKg, 70);
  assert.equal(p.bmi, 24.22);
  assert.equal(p.aacci, 3);
  assert.equal(p.katzScore, 6);
  assert.equal(p.vitalsInitial.sbp, 215);
  assert.equal(p.vitalsInitial.dbp, 94);
  assert.equal(p.vitalsLatest.sbp, 147);
  assert.equal(p.vitalsLatest.dbp, 85);
  assert.ok(p.ccEn.includes('right-sided weakness'), 'ccEn must be extracted');
  assert.ok(p.numericLabs.some(l => l.includes('Random Glucose: 262 (H)')), 'Glucose 262 (H) parsed');
  assert.ok(p.numericLabs.some(l => l.includes('Creatinine: 0.90')), 'Creatinine parsed');
  assert.ok(p.numericLabs.some(l => l.includes('ALT(GPT): 13')), 'ALT(GPT) parsed');
  assert.ok(p.numericLabs.some(l => l.includes('WBC') && l.includes('9.77')), 'WBC parsed');
  assert.ok(p.numericLabs.some(l => l.includes('Platelet') && l.includes('147')), 'PLT parsed');
  assert.ok(p.numericLabs.some(l => l.includes('Urine Glucose: 4+(>2000 mg/dL)')), 'Urine glucose parsed');
  assert.ok(p.numericLabs.some(l => l.includes('Urine Specific Gravity: 1.036 (H)')), 'Urine SG (H) parsed');
  assert.ok(p.studiesReported.some(s => /Lacunar infarctions/i.test(s)), 'Brain CT impression extracted');
  assert.ok(p.studiesReported.some(s => /Sinus rhythm/i.test(s)), 'ECG extracted');
  assert.ok(p.conditionChanges.some(c => c.direction === 'improved' && c.after.includes('147/85')), 'BP stabilization detected');
  assert.ok(p.recordConflicts.some(c => c.title.includes('神經學檢查')), 'FNF discrepancy detected between PI and Neuro exam');

  const note = buildMockAdmissionNote(p);
  const fullTxt = formatAdmissionText(note);
  assert.ok(fullTxt.length < 8000, 'Generated note should be concise and not explode, got: ' + fullTxt.length);
  assert.ok(!fullTxt.includes('Needs help with bathing'), 'No form rubric noise in output note');
  assert.ok(note.cc.includes('right-sided weakness'));
  assert.ok(note.pe.includes('215/94') && note.pe.includes('147/85'));
  assert.ok(note.lab.includes('0.90') && note.lab.includes('Lacunar infarctions'));
  assert.ok(note.assess.includes('Cerebral infarction'));
  assert.ok(note.plan.includes('Aspirin + Clopidogrel'));
  const warnings = auditAdmissionNote(p, note);
  assert.equal(warnings.length, 0, 'Expected 0 audit warnings for HIS Admission Note, got: ' + warnings.join('; '));
});

t('classifyClinicalPaste + SOAP Progress Note 生成與格式解析', () => {
  const admParsed = parseAdmissionSource(sampleText, '神內00990101.txt');
  const admNote = buildMockAdmissionNote(admParsed);
  const followUp = [
    'S: Right limb weakness improved slightly today. No choking, no fever.',
    'O: BT 36.4, BP 136/78 mmHg, HR 70, RR 16, SpO2 98%',
    'Brain MRI: acute left pontine lacunar infarction, no hemorrhage.',
    'HbA1c: 9.2%, LDL: 128 mg/dL',
    'P: Start high-intensity statin, continue DAPT, arrange rehab.'
  ].join('\n');

  const cls = classifyClinicalPaste(followUp, true);
  assert.equal(cls.kind, 'progress', 'Ward follow-up should classify as progress when Admission Note exists');

  const soap = buildMockProgressNote(admParsed, admNote, followUp);
  assert.ok(soap.s.includes('improved'), 'S should capture subjective improvement');
  assert.ok(soap.o.includes('136/78') && soap.o.includes('Brain MRI'), 'O should capture vitals and MRI');
  assert.ok(soap.a.length > 0, 'A should inherit active problems');
  assert.ok(soap.p.includes('statin'), 'P should capture plan update');

  const prompt = buildProgressNotePrompt(admParsed, admNote, [], followUp);
  assert.ok(prompt.includes('[SUBJECTIVE]') && prompt.includes('Admission Note'));
  const formatted = formatProgressNoteText({ ts: '2026/12/29 09:00', soap });
  const reparsed = parseProgressNote(formatted);
  assert.ok(reparsed && reparsed.o.includes('136/78') && reparsed.p.includes('statin'));
});
