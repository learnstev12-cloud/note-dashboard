/* 入院病歷模組：支援上傳文字檔（自動偵測 UTF-8／Big5）、純文字貼上、
   Pass 1 確定性解析（民國年換算、舒張壓/收縮壓反轉修正、時序事件、藥物整併、漏值與矛盾偵測）、
   去識別化、Pass 2 AI 串流產生／修訂 9 段式英文入院病歷、確定性檢核與看板同步。 */
const DEPT_MAP = [
  ['神內', '神經內科'], ['神外', '神經外科'], ['心內', '心臟內科'],
  ['胸內', '胸腔內科'], ['胸腔', '胸腔內科'], ['腸胃', '胃腸肝膽科'],
  ['肝膽', '胃腸肝膽科'], ['腎臟', '腎臟內科'], ['感染', '感染科'],
  ['新陳', '新陳代謝科'], ['內分泌', '新陳代謝科'], ['血腫', '血液腫瘤科'],
  ['一般內', '一般內科'], ['一般外', '一般外科'], ['骨科', '骨科'],
  ['兒科', '小兒科'], ['婦產', '婦產科'], ['急診', '急診醫學科'],
  ['加護', '加護病房'], ['ICU', '加護病房']
];

const PURPOSE_META = [
  ['onset', '發病與到院前基線'],
  ['triage', '初診檢傷與初步處置'],
  ['diagnostic', '檢查判讀與團隊啟動'],
  ['consult', '跨科專科會診評估'],
  ['treatment', '治療給藥與留觀簽床'],
  ['reassess', '病程追蹤與病情演變'],
  ['transfer', '轉入病房與住院交接']
];
const PURPOSE_LABEL = Object.fromEntries(PURPOSE_META);

const ADMIT_SECS = [
  ['info', 'ADMIT_INFO', 'ADMISSION INFO（入院基本資訊）'],
  ['cc', 'CC', 'CHIEF COMPLAINT（主訴）'],
  ['pi', 'PI', 'PRESENT ILLNESS & ED COURSE（現病史與急診經過）'],
  ['pmh', 'PMH', 'PAST, MEDICATION & PERSONAL HISTORY（過去病史、用藥與個人史）'],
  ['ros', 'ROS', 'REVIEW OF SYSTEMS（系統回顧）'],
  ['pe', 'PE', 'PHYSICAL & NEUROLOGICAL EXAMINATION（理學與神經學檢查）'],
  ['lab', 'LAB_IMG', 'LABORATORY, ECG & IMAGING（檢驗、心電圖與影像）'],
  ['assess', 'ASSESSMENT', 'IMPRESSION / PROBLEM LIST & ICD-10（入院診斷與評估）'],
  ['plan', 'PLAN', 'ADMISSION PLAN（入院處置計畫）']
];

const PROGRESS_SECS = [
  ['s', 'SUBJECTIVE', 'S — SUBJECTIVE（主觀症狀與病程變化）'],
  ['o', 'OBJECTIVE', 'O — OBJECTIVE（生命徵象、理學檢查、新檢驗與影像）'],
  ['a', 'ASSESSMENT', 'A — ASSESSMENT（問題清單與臨床評估）'],
  ['p', 'PLAN', 'P — PLAN（處置與追蹤計畫）']
];

const HIS_HEADING_DEFS = [
  ['cc', /^Chief\s+Complaints?(?:\s*[:：])?$/i],
  ['pi', /^Present\s+Illness(?:\s*[:：])?$/i],
  ['personal', /^Personal\s+History(?:\s*[:：])?$/i],
  ['family', /^Family\s+History(?:\s*[:：])?$/i],
  ['allergy', /^Allergy(?:\s+History)?(?:\s*[:：])?$/i],
  ['pmh', /^Past\s+(?:Medical\s+)?History(?:\s*[:：])?$/i],
  ['med', /^Medication\s+History(?:\s*[:：])?$/i],
  ['social', /^Social\/Economic\s+Evaluation(?:\s*[:：])?$/i],
  ['psych', /^Psychological\s+Evaluation(?:\s*[:：])?$/i],
  ['nutrition', /^Nutritional\s+Evaluation(?:\s*[:：])?$/i],
  ['functional', /^Functional\s+Assessment(?:\s*[:：])?$/i],
  ['ros', /^Review\s+of\s+(?:the\s+)?Systems?(?:\s*[:：])?$/i],
  ['pe', /^Physical\s+Examination(?:\s*[:：])?$/i],
  ['neuro', /^Neurological\s+Examination(?:\s*[:：])?$/i],
  ['lab', /^Laboratory\s+findings?(?:\s*[:：])?$/i],
  ['labInterp', /^Laboratory\s+Interpretation(?:\s*[:：])?$/i],
  ['micro', /^Micro-?organism\s+findings?(?:\s*[:：])?$/i],
  ['image', /^(?:Image|Imaging)\s+findings?(?:\s*[:：])?$/i],
  ['ecg', /^(?:ECG|EKG)\s+findings?(?:\s*[:：])?$/i],
  ['comp', /^Complementary\s+Examinations?(?:\s*[:：])?$/i],
  ['pathology', /^Pathology\s+Reports?(?:\s*[:：])?$/i],
  ['reasoning', /^Clinical\s+and\s+Diagnostic\s+Reasoning(?:\s*[:：])?$/i],
  ['impressions', /^Impressions?(?:\s*[:：])?$/i],
  ['plan', /^Plan\s*\(\s*Management\s*\)(?:\s*[:：])?$/i]
];

const HIS_OPT_WORDS = new Set([
  'yes', 'no', 'normal', 'abnormal', 'unremarkable', 'absent', 'present',
  'none', 'mild', 'moderate', 'moderate to severe', 'uncomplicated',
  'end-organ damage', 'none or diet-controlled', 'localized', 'metastatic',
  'not performed', 'performed', 'pink', 'pale', 'cyanotic', 'yellowish discolorated',
  'petechia', 'vitiligo', 'anicteric', 'icteric', 'injected', 'regular', 'irregular',
  'non-palpable', 'palpable', 'normo-active', 'enlarged', 'intact',
  'acutely ill-looking', 'fair-looking', 'chronic ill-looking', 'wasting', 'cachectic',
  'residential home', 'nursing home', 'homeless', 'well', 'poor',
  'self', 'parents', 'couple', 'children', 'nursing workers', 'sufficient', 'insufficient',
  'stable', 'psychotic symptom', 'dementia', 'severely depressed', 'moderately depressed',
  'mildly depressed', 'can not be assessed', 'n/a'
]);

const HIS_RUBRIC_RE = /^(?:Does not open eyes|Opens eyes in response to|Opens eyes spontaneously|Makes no sounds|Makes sounds$|Words$|Confused, disoriented|Oriented, converses normally|E:\s*Endotracheal Intubation|T:\s*Tracheostomy|A:\s*Aphasia|Makes no movements|Extension to painful|Abnormal flexion to|Flexion\s*\/\s*Withdrawal|Localizes to painful|Obeys commands|Needs help with bathing|Bathes self completely|Needs help with dressing|Get clothes from closets|Needs help transferring|Goes to toilet,|Needs help in moving|Moves in and out of bed|Is partially or totally incontinent|Exercises complete self control|Needs Partial or total help|Gets food from plate|Score of [06]\s*=|1\t2\t3\t4\t5\t6|eyes\t?$|verbal\t?$|motor\t?$|>\s*20\s*\(0 Point|18\.5\s*-\s*20\s*\(1 Point|<\s*18\.5\s*\(2 Point|<\s*5%\s*\(0 Point|5\s*-\s*10%\s*\(1 Point|>\s*10%\s*\(2 Point|No Change\s*\(0 Point|Yes\s*\(2 Point|Examimation Reports)/i;

const HIS_REF_RE = /^(?:\d+(?:\.\d+)?\s*[~～\-]\s*\d+(?:\.\d+)?|[<>≦≧≤≥]\s*\d+(?:\.\d+)?)$/;

function isHisOptionLine(line) {
  const t = String(line || '').trim().toLowerCase();
  return HIS_OPT_WORDS.has(t);
}

function cleanHisFormNoise(rawText) {
  const rawLines = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const out = [];
  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) {
      if (out.length && out[out.length - 1] !== '') out.push('');
      continue;
    }
    if (HIS_RUBRIC_RE.test(trimmed)) continue;
    /* Collapse consecutive unselected radio/checkbox option stacks */
    if (isHisOptionLine(trimmed)) {
      let j = i;
      while (j < rawLines.length && (isHisOptionLine(rawLines[j]) || !rawLines[j].trim())) j++;
      const optCount = rawLines.slice(i, j).filter(l => isHisOptionLine(l)).length;
      if (optCount >= 2) {
        /* Drop preceding label only when it is a pure unselected prompt (not a section heading, not a numeric score) */
        if (out.length) {
          const prev = out[out.length - 1].trim();
          const isHeading = HIS_HEADING_DEFS.some(([, re]) => re.test(prev));
          const isKeep = /[:：]\s*\S|points?|score|total|\d|gcs|bmi|pupil|light reflex|routine/i.test(prev);
          if (prev && !isHeading && !isKeep && prev.length <= 65) out.pop();
        }
        i = j - 1;
        continue;
      }
      continue;
    }
    /* Pair standalone numeric score right below "(points)" label */
    if (/\(points\)$/i.test(trimmed) && i + 1 < rawLines.length && /^\d+(?:\.\d+)?$/.test(rawLines[i + 1].trim())) {
      out.push(trimmed + ': ' + rawLines[i + 1].trim());
      i++;
      continue;
    }
    out.push(rawLines[i]);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function extractHisSections(rawText) {
  const lines = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const sections = {};
  let cur = null, matchedCount = 0;
  for (const raw of lines) {
    const t = raw.trim();
    let hit = null;
    for (const [key, re] of HIS_HEADING_DEFS) {
      if (re.test(t)) {
        /* Inside radiology "Image finding", keep "IMPRESSION:" as part of the imaging report */
        if (cur === 'image' && key === 'impressions' && /^IMPRESSION\s*[:：]$/i.test(t)) continue;
        hit = key; break;
      }
    }
    if (hit) {
      if (!sections[hit]) { sections[hit] = []; matchedCount++; }
      cur = hit;
      continue;
    }
    if (cur) sections[cur].push(raw);
  }
  const out = {};
  for (const k of Object.keys(sections)) out[k] = sections[k].join('\n').trim();
  return { matchedCount, sections: out };
}

function extractHisTableVitals(peText) {
  const v = {};
  if (!peText) return v;
  const lines = String(peText).split('\n').map(l => l.trim()).filter(Boolean);
  const hdrIdx = lines.findIndex(l => /BT\s*\(℃\)|BT\s*\(°C\)/i.test(l) && /BP\s*\(mmHg\)/i.test(l));
  if (hdrIdx >= 0) {
    const tokens = [];
    for (let i = hdrIdx + 1; i < Math.min(lines.length, hdrIdx + 14); i++) {
      if (/^(?:Consciousness|NRS|Skin|HEENT|Glasgow)/i.test(lines[i])) break;
      lines[i].split(/\t+/).forEach(tok => { const c = tok.trim(); if (c) tokens.push(c); });
    }
    /* Expected sequence: 36.3, 147, /, 85, 76, 16 (or 36.3, 147/85, 76, 16) */
    const slashIdx = tokens.indexOf('/');
    if (slashIdx >= 2 && /^\d{2,3}$/.test(tokens[slashIdx - 1]) && /^\d{2,3}$/.test(tokens[slashIdx + 1])) {
      if (/^(?:3\d|4[0-2])(?:\.\d+)?$/.test(tokens[slashIdx - 2])) v.bt = parseFloat(tokens[slashIdx - 2]);
      v.sbp = +tokens[slashIdx - 1];
      v.dbp = +tokens[slashIdx + 1];
      if (tokens[slashIdx + 2] && /^\d{2,3}$/.test(tokens[slashIdx + 2])) v.hr = +tokens[slashIdx + 2];
      if (tokens[slashIdx + 3] && /^\d{1,2}$/.test(tokens[slashIdx + 3])) v.rr = +tokens[slashIdx + 3];
    } else if (tokens.length >= 4 && /^\d{2,3}\/\d{2,3}$/.test(tokens[1])) {
      if (/^(?:3\d|4[0-2])(?:\.\d+)?$/.test(tokens[0])) v.bt = parseFloat(tokens[0]);
      const bp = tokens[1].split('/');
      v.sbp = +bp[0]; v.dbp = +bp[1];
      if (/^\d{2,3}$/.test(tokens[2])) v.hr = +tokens[2];
      if (/^\d{1,2}$/.test(tokens[3])) v.rr = +tokens[3];
    }
  }
  const gcsM = String(peText).match(/Total\s+GCS\s*[:：]\s*(\d{1,2})\s*\(\s*Eyes\s*[:：]\s*([1-4])\s*Verbal\s*[:：]\s*([1-5]|T|E|A)\s*Motor\s*[:：]\s*([1-6])\s*\)/i);
  if (gcsM) {
    v.gcs = +gcsM[1];
    v.gcsText = 'E' + gcsM[2] + 'V' + gcsM[3].toUpperCase() + 'M' + gcsM[4];
  }
  return v;
}

function extractMustAndKatz(text) {
  const res = { heightCm: null, weightKg: null, bmi: null, mustScore: null, katzScore: null, aacci: null };
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
  const hwIdx = lines.findIndex(l => /Height\s*\(\s*cm\s*\)/i.test(l) && /Weight\s*\(\s*kg\s*\)/i.test(l));
  if (hwIdx >= 0) {
    const nums = [];
    for (let i = hwIdx + 1; i < Math.min(lines.length, hwIdx + 6); i++) {
      const cells = lines[i].split(/\t+/).map(c => c.trim()).filter(Boolean);
      if (cells.every(c => /^\d+(?:\.\d+)?$/.test(c))) nums.push(...cells.map(Number));
      else break;
    }
    if (nums.length >= 2 && nums[0] >= 50 && nums[0] <= 240 && nums[1] >= 2 && nums[1] <= 300) {
      res.heightCm = nums[0]; res.weightKg = nums[1];
      if (nums[2] >= 10 && nums[2] <= 80) res.bmi = nums[2];
    }
  }
  const mustM = String(text || '').match(/MUST[\s\S]{0,600}?Total\s+score\s*[:：]\s*(\d+)/i);
  if (mustM) res.mustScore = +mustM[1];
  const katzM = String(text || '').match(/Katz[\s\S]{0,2000}?Total\s+Points\s*[\t :：]+\s*(\d+)/i);
  if (katzM) res.katzScore = +katzM[1];
  const aacciM = String(text || '').match(/Age-adjusted\s+Charlson\s+Comorbidity\s+Index\s*(?:\(\s*points\s*\))?\s*[:：\n\t ]+(\d+)/i);
  if (aacciM) res.aacci = +aacciM[1];
  return res;
}

function evalRefFlag(valStr, refStr) {
  if (!refStr || !/^-?\d+(?:\.\d+)?$/.test(String(valStr).trim())) return '';
  const v = parseFloat(valStr);
  const r = String(refStr).trim();
  let m;
  if ((m = r.match(/^(\d+(?:\.\d+)?)\s*[~～\-]\s*(\d+(?:\.\d+)?)$/))) {
    if (v > parseFloat(m[2])) return ' (H)';
    if (v < parseFloat(m[1])) return ' (L)';
  } else if ((m = r.match(/^[<≦≤]\s*(\d+(?:\.\d+)?)$/))) {
    if (v >= parseFloat(m[1])) return ' (H)';
  } else if ((m = r.match(/^[>≧≥]\s*(\d+(?:\.\d+)?)$/))) {
    if (v <= parseFloat(m[1])) return ' (L)';
  }
  return '';
}

function shortHisLabLabel(rawLabel, cat) {
  let l = String(rawLabel || '').trim()
    .replace(/\(Blood\)/i, '')
    .replace(/,?\s*Sodium/i, '')
    .replace(/,?\s*Potassium/i, '')
    .replace(/^eGFR-CKD-EPI$/i, 'eGFR')
    .replace(/\s+/g, ' ').trim();
  if (cat === 'Urine' && !/^Urine\b/i.test(l)) l = 'Urine ' + l;
  return l;
}

function parseHisTabularLabs(labText) {
  const entries = [];
  if (!labText) return entries;
  const lines = String(labText).replace(/\r/g, '').split('\n');
  let cat = '';
  let headers = [];
  for (const raw of lines) {
    const t = raw.trim();
    if (!t) continue;
    if (/^Blood$/i.test(t)) { cat = 'Blood'; headers = []; continue; }
    if (/^Urine$/i.test(t)) { cat = 'Urine'; headers = []; continue; }
    const dm = t.match(/^(\d{4}[-/]\d{2}[-/]\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?)\t+(.+)$/);
    if (dm && headers.length) {
      const vals = dm[2].split('\t').map(v => v.trim());
      const count = Math.min(headers.length, vals.length);
      for (let i = 0; i < count; i++) {
        const h = headers[i], val = vals[i];
        if (!val || /^Urine Routine/i.test(val)) continue;
        const flag = evalRefFlag(val, h.ref);
        entries.push({
          cat: cat || 'Lab',
          ts: dm[1],
          name: shortHisLabLabel(h.name, cat),
          value: val,
          ref: h.ref || '',
          flag,
          formatted: shortHisLabLabel(h.name, cat) + ': ' + val + flag
        });
      }
      headers = [];
      continue;
    }
    if (HIS_REF_RE.test(t)) {
      if (headers.length) headers[headers.length - 1].ref = t;
      continue;
    }
    const parts = t.split('\t').map(p => p.trim()).filter(Boolean);
    for (const p of parts) {
      if (HIS_REF_RE.test(p)) {
        if (headers.length) headers[headers.length - 1].ref = p;
      } else {
        headers.push({ name: p, ref: '' });
      }
    }
  }
  return entries;
}

function classifyClinicalPaste(rawText, hasExistingAdmission = false) {
  const s = String(rawText || '').trim();
  if (!s) {
    return {
      kind: hasExistingAdmission ? 'progress' : 'admission',
      subKind: 'empty',
      confidence: 'low',
      noiseLinesRemoved: 0,
      label: hasExistingAdmission ? '新增 Progress Note' : '建立新的 Admission Note',
      reason: '請貼上臨床文字或上傳 .txt 檔案'
    };
  }
  const his = extractHisSections(s);
  const cleaned = cleanHisFormNoise(s);
  const noiseLinesRemoved = Math.max(0, s.split('\n').length - cleaned.split('\n').length);
  const hasEdSummary = /◎\s*Chief\s*Complaint/i.test(s) && /◎\s*Present\s*Illness/i.test(s);
  const hasEdBundle = hasEdSummary && (/-{5,}/.test(s) || /被會科別|開立住院許可證|Progress\s*Note/i.test(s));
  const isSoap = /(?:^|\n)\s*(?:\[?\s*SUBJECTIVE\s*\]?|Subjective\s*[:：]|S\s*[:：]|<Progress note>)/i.test(s)
    && /(?:^|\n)\s*(?:\[?\s*OBJECTIVE\s*\]?|Objective\s*[:：]|O\s*[:：]|Plan\s*[:：]|P\s*[:：]|Assessment\s*[:：]|A\s*[:：])/i.test(s);
  const hasLabImg = parseHisTabularLabs(s).length > 0 || /\b(?:WBC|Hb|HGB|PLT|Cr|Creatinine|Na|K|ALT|GPT|AST|GOT|CRP|Troponin|MRI|MRA|CT|CTA|CXR|EKG|ECG)\b/i.test(s);
  const hasCC = /(?:^|\n)\s*(?:◎\s*)?Chief\s*Complaint/i.test(s);

  if (his.matchedCount >= 4) {
    return {
      kind: 'admission',
      subKind: 'his_admission_note',
      confidence: 'high',
      noiseLinesRemoved,
      label: '建立新的 Admission Note（HIS 入院病歷）',
      reason: '偵測到 ' + his.matchedCount + ' 個完整入院病歷段落（Chief Complaint、Present Illness、PE、Lab/Image、Plan 等）' + (noiseLinesRemoved > 10 ? '，將自動過濾 ' + noiseLinesRemoved + ' 行未勾選表單雜訊' : '')
    };
  }
  if (hasEdBundle) {
    return {
      kind: 'admission',
      subKind: 'ed_bundle',
      confidence: 'high',
      noiseLinesRemoved,
      label: '建立新的 Admission Note（急診轉住院彙整）',
      reason: '偵測到急診 Summary、會診或醫囑彙整格式'
    };
  }
  if (hasExistingAdmission) {
    return {
      kind: 'progress',
      subKind: isSoap ? 'soap_progress' : (hasLabImg ? 'lab_img_update' : 'clinical_update'),
      confidence: 'high',
      noiseLinesRemoved,
      label: '新增 Progress Note（住院病程紀錄 SOAP）',
      reason: isSoap
        ? '目前已載入入院病歷，且此段為 SOAP 病程紀錄格式'
        : (hasLabImg ? '目前已載入入院病歷，偵測到新檢驗／影像或病程追蹤，建議新增一筆 Progress Note' : '目前已載入入院病歷基準，建議新增一筆 Progress Note 紀錄後續病程')
    };
  }
  if (isSoap && !hasCC) {
    return {
      kind: 'progress',
      subKind: 'soap_progress',
      confidence: 'medium',
      noiseLinesRemoved,
      label: '建立 Progress Note（SOAP 病程紀錄）',
      reason: '偵測到 SOAP 病程格式（亦可手動切換為建立 Admission Note）'
    };
  }
  return {
    kind: 'admission',
    subKind: 'initial_clinical',
    confidence: 'medium',
    noiseLinesRemoved,
    label: '建立新的 Admission Note（新入院基準）',
    reason: '目前尚無入院病歷基準，預設建立新的 Admission Note（亦可手動切換為 Progress Note）'
  };
}

const pad2 = n => String(n).padStart(2, '0');
const escHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const halfWidth = s => String(s == null ? '' : s).replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/．/g, '.').replace(/：/g, ':').replace(/％/g, '%').replace(/／/g, '/');

function parseFilenameMeta(filename) {
  const base = String(filename || '').replace(/^.*[\\/]/, '').replace(/\.(?:txt|md|log|csv)$/i, '').trim();
  if (!base) return { dept: '', chartNo: '' };
  let dept = '';
  for (const [prefix, full] of DEPT_MAP) {
    if (base.toUpperCase().includes(prefix.toUpperCase())) { dept = full; break; }
  }
  const m = base.match(/([A-Za-z]?\d{6,10})/);
  return { dept, chartNo: m ? m[1] : '' };
}

function decodeUploadedBuffer(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (e) {
    try { text = new TextDecoder('big5').decode(bytes); }
    catch (e2) { text = new TextDecoder('utf-8').decode(bytes); }
  }
  return text.replace(/^\uFEFF/, '');
}

function normalizeRocDates(text) {
  let s = String(text || '');
  /* 民國115年12月26日22時00分 / 115年12月27日15時42分02秒 */
  s = s.replace(/民國\s*(\d{2,3})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(\d{1,2})\s*時\s*(\d{1,2})\s*分(?:\s*\d{1,2}\s*秒)?)?/g,
    (_, y, mo, d, h, mi) => (+y + 1911) + '/' + pad2(mo) + '/' + pad2(d) + (h != null ? ' ' + pad2(h) + ':' + pad2(mi) : ''));
  s = s.replace(/(^|[^\d])(1[0-3]\d)\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*(\d{1,2})\s*時\s*(\d{1,2})\s*分(?:\s*\d{1,2}\s*秒)?)?/g,
    (_, pre, y, mo, d, h, mi) => pre + (+y + 1911) + '/' + pad2(mo) + '/' + pad2(d) + (h != null ? ' ' + pad2(h) + ':' + pad2(mi) : ''));
  /* 3-part ROC dates only: 115-12-27 or 115/12/27 (never matches 2-part BP or drug doses) */
  s = s.replace(/(^|[^\d\/\-])(1[0-3]\d)[-\/](0?[1-9]|1[0-2])[-\/](0?[1-9]|[12]\d|3[01])(?![\d\/\-])/g,
    (_, pre, y, mo, d) => pre + (+y + 1911) + '/' + pad2(mo) + '/' + pad2(d));
  return s;
}

function fixReversedBpText(s) {
  /* 台灣 HIS 常見「舒張壓/收縮壓 :94/215mmHg」反轉格式 -> BP:215/94mmHg */
  return String(s || '').replace(/舒張壓\s*[\/／]\s*收縮壓\s*[:：]?\s*(\d{2,3})\s*[\/／]\s*(\d{2,3})/g,
    (_, dbp, sbp) => 'BP:' + sbp + '/' + dbp);
}

function extractVitalsFromChunk(rawChunk) {
  const s = fixReversedBpText(halfWidth(rawChunk));
  const v = {};
  let m;
  if ((m = s.match(/\bTPR\s*[:=]?\s*(\d{2}(?:\.\d+)?)\s*\/\s*(\d{2,3})\s*\/\s*(\d{1,2})/i))) {
    v.bt = parseFloat(m[1]); v.hr = +m[2]; v.rr = +m[3];
  }
  if (v.bt == null && (m = s.match(/(?:\bBT|體溫|\bTemp(?:erature)?)\s*[:=]?\s*((?:3\d|4[0-2])(?:\.\d+)?)/i))) v.bt = parseFloat(m[1]);
  if (v.hr == null && (m = s.match(/(?:\bHR|\bPR|脈搏|心跳|心率|\bPulse)\s*[:=]?\s*(\d{2,3})/i))) v.hr = +m[1];
  if (v.rr == null && (m = s.match(/(?:\bRR|呼吸(?:次數|速率)?|\bResp(?:iratory\s+rate)?)\s*[:=]?\s*(\d{1,2})/i))) v.rr = +m[1];
  if ((m = s.match(/(?:\bBP|\bSBP|血壓|blood\s+pressure)\s*[:=]?\s*(\d{2,3})\s*\/\s*(\d{2,3})/i))) {
    if (+m[1] >= 40 && +m[1] <= 300 && +m[2] >= 20 && +m[2] <= 200) { v.sbp = +m[1]; v.dbp = +m[2]; }
  }
  if ((m = s.match(/(?:SpO2|SpO₂|SaO2|血氧(?:濃度|飽和度)?|oxygen\s+saturation)\s*[:=]?\s*(\d{2,3})\s*%?/i))) v.spo2 = +m[1];
  if ((m = s.match(/Total\s+GCS\s*[:：]\s*(\d{1,2})\s*\(\s*Eyes\s*[:：]\s*([1-4])\s*Verbal\s*[:：]\s*([1-5]|T|E|A)\s*Motor\s*[:：]\s*([1-6])\s*\)/i))) {
    v.gcs = +m[1]; v.gcsText = 'E' + m[2] + 'V' + m[3].toUpperCase() + 'M' + m[4];
  } else if ((m = s.match(/E\s*:?\s*([1-4])\s*V\s*:?\s*([1-5]|T|E|A)\s*M\s*:?\s*([1-6])/i))) {
    v.gcsText = 'E' + m[1] + 'V' + m[2].toUpperCase() + 'M' + m[3];
    if (/\d/.test(m[2])) v.gcs = +m[1] + +m[2] + +m[3];
  } else if ((m = s.match(/\bGCS\s*[:=]?\s*(\d{1,2})\b/i))) {
    v.gcs = +m[1];
  }
  return v;
}

function fmtVitals(v) {
  if (!v || typeof v !== 'object') return '';
  const p = [];
  if (v.bt != null) p.push('BT ' + v.bt + '°C');
  if (v.hr != null) p.push('HR ' + v.hr);
  if (v.rr != null) p.push('RR ' + v.rr);
  if (v.sbp != null) p.push('BP ' + v.sbp + (v.dbp != null ? '/' + v.dbp : '') + ' mmHg');
  if (v.spo2 != null) p.push('SpO2 ' + v.spo2 + '%');
  if (v.gcsText || v.gcs != null) p.push('GCS ' + (v.gcsText || v.gcs));
  return p.join(', ');
}

const ADMIN_ORDER_RE = /^(?:醫令用帳|病人轉送|住院_一般病房|<Order renew>|留觀等住院|急診留觀|transfer to obn|admit to\b|Activity\s*:|Condition\s*:|Vital sign\s*:|Allergy\s*:|Check eyetone|Diet\s*:|IVF\s*:|Drug\s*:|Impression\s*:|-\s*一般病房|-\s*其他未達|\[穩定\]|\d{4}\/\d{2}\/\d{2}.*(?:開立住院許可證|啟動CVA|急診會診))/i;
const LAB_ORDER_DEF = [
  ['CBC', /\bCBC\b/i],
  ['DC (WBC)', /\bDC\s*\(\s*WBC|\bCBC\s*\+\s*DC/i],
  ['PT', /Prothrombin\s*time|\bPT\s*\/\s*a?PTT|\bPT\b/i],
  ['aPTT', /\ba?PTT\b/i],
  ['Creatinine', /Creatinine|\bCr\b|\bCREA\b/i],
  ['Na', /\bNa\b/],
  ['K', /\bK\b(?![A-Za-z])/],
  ['Glucose', /Glucose/i],
  ['GPT/ALT', /\bGPT\b|\bALT\b/i],
  ['GOT/AST', /\bGOT\b|\bAST\b/i],
  ['CRP', /\bCRP\b/i],
  ['Troponin', /Troponin/i],
  ['Lipase', /Lipase/i],
  ['Amylase', /Amylase/i],
  ['Finger-stick glucose', /Finger\s*stick|快速血糖/i],
  ['U/A', /\bU\/A\b|Urine\s*routine/i],
  ['Blood culture', /Blood\s*culture|血液培養/i]
];

const NUMERIC_LAB_PATTERNS = [
  ['WBC', /\bWBC\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*[A-Za-z0-9\/\^µμ%]+)?)/i],
  ['HGB', /\b(?:HGB|Hb)\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*g\/dL)?)/i],
  ['HCT', /\bHCT\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*%)?)/i],
  ['PLT', /\bPLT\b\s*[:=]?\s*(\d+(?:\.\d+)?)/i],
  ['NEU', /\b(?:NEU|Neutrophils?)\b\s*[:=]?\s*(\d+(?:\.\d+)?\s*%?)/i],
  ['PT', /\b(?:Prothrombin\s*time|PT)\b\s*[:=]\s*(\d+(?:\.\d+)?(?:\s*(?:sec|s))?)/i],
  ['INR', /\bINR\b\s*[:=]?\s*(\d+(?:\.\d+)?)/i],
  ['APTT', /\ba?PTT\b\s*[:=]\s*(\d+(?:\.\d+)?(?:\s*(?:sec|s))?)/i],
  ['BUN', /\bBUN\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*mg\/dL)?)/i],
  ['Creatinine', /\b(?:CREA|Creatinine|Cr)\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*mg\/dL)?)/i],
  ['eGFR', /\beGFR\b\s*[:=]?\s*(\d+(?:\.\d+)?)/i],
  ['Na', /\bNa\b\s*[:=]?\s*(\d{2,3}(?:\.\d+)?(?:\s*m(?:Eq|mol)\/L)?)/i],
  ['K', /\bK\b\s*[:=]?\s*(\d(?:\.\d+)?(?:\s*m(?:Eq|mol)\/L)?)/i],
  ['Ca', /\bCa\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*mg\/dL)?)/i],
  ['Glucose', /\b(?:Glu(?:cose)?(?:\s*\(random\))?|Finger\s*stick)\b\s*[:=]?\s*(\d{2,4}(?:\.\d+)?(?:\s*mg\/dL)?)/i],
  ['GOT/AST', /\b(?:GOT|AST)\b(?:\s*\([A-Z]+\))?\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*U\/L)?)/i],
  ['GPT/ALT', /\b(?:GPT|ALT)\b(?:\s*\([A-Z]+\))?\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*U\/L)?)/i],
  ['CRP', /\bCRP\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*mg\/dL)?)/i],
  ['Amylase', /\bAmylase\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*U\/L)?)/i],
  ['Lipase', /\bLipase\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*U\/L)?)/i],
  ['Triglyceride', /\bTriglyceride\b\s*[:=]?\s*(\d+(?:\.\d+)?(?:\s*mg\/dL)?)/i],
  ['Troponin', /\bTroponin(?:-[IT])?\b\s*[:=]?\s*(\d+(?:\.\d+)?)/i],
  ['Lactate', /\bLactate\b\s*[:=]?\s*(\d+(?:\.\d+)?)/i]
];

function extractNumericLabs(text) {
  const found = [];
  const seen = new Set();
  for (const line of String(text || '').split('\n')) {
    /* Skip order-only lines such as "(緊急生化)Creatinine" or "CBC+DC" */
    if (/^\s*\(緊急|已開立|STAT|QD|BID/i.test(line)) continue;
    for (const [name, re] of NUMERIC_LAB_PATTERNS) {
      if (seen.has(name)) continue;
      const m = line.match(re);
      if (m && m[1]) {
        /* Reject date/time accidental matches like "Cr: 12/27" or "K 2026" */
        const val = m[1].trim();
        if (/^20\d{2}$/.test(val)) continue;
        if (name === 'Creatinine' && +parseFloat(val) > 30) continue;
        if (name === 'K' && (+parseFloat(val) < 1 || +parseFloat(val) > 12)) continue;
        if (name === 'Na' && (+parseFloat(val) < 90 || +parseFloat(val) > 190)) continue;
        if (name === 'Glucose' && (+parseFloat(val) < 15 || +parseFloat(val) > 2000)) continue;
        seen.add(name);
        const flag = /\((H|L)\)/i.exec(line);
        found.push(name + ': ' + val + (flag ? ' (' + flag[1].toUpperCase() + ')' : ''));
      }
    }
  }
  return found;
}

function consolidateMedications(medLines) {
  const buckets = new Map();
  const add = (key, label, entry) => {
    if (!buckets.has(key)) buckets.set(key, { label, entries: [] });
    const b = buckets.get(key);
    if (!b.entries.includes(entry)) b.entries.push(entry);
  };
  let aspirinStatCaps = 0, aspirinMaint = '';
  let clopStatTabs = 0, clopMaint = '';

  for (const raw of medLines) {
    const line = String(raw || '').trim();
    if (!line) continue;
    const doseM = line.match(/(\d+(?:\.\d+)?)\s*(Cap|Tab|Bag|Amp|Vial|mg|mL|ml)/i);
    const freqM = line.match(/\b(STAT|QDAC|QD|BID|TID|QID|Q\d+H|HS|PRN|IVD)\b/ig);
    const freqStr = freqM ? freqM.join(' ') : '';
    const timeM = line.match(/^(\d{2}\/\d{2}\s+\d{2}:\d{2})/);
    const clean = line.replace(/^\d{2}\/\d{2}\s+\d{2}:\d{2}\s*/, '');

    if (/Aspirin|Bokey/i.test(clean)) {
      if (/STAT/i.test(clean)) {
        const cm = clean.match(/(\d+)\s*Cap/i);
        aspirinStatCaps += cm ? +cm[1] : 1;
      } else if (/QD/i.test(clean)) {
        aspirinMaint = '100 mg PO ' + (/QDAC/i.test(clean) ? 'QDAC' : 'QD');
      }
      continue;
    }
    if (/Clopidogrel|Colton/i.test(clean)) {
      if (/STAT/i.test(clean)) {
        const tm = clean.match(/(\d+)\s*Tab/i);
        clopStatTabs += tm ? +tm[1] : 1;
      } else if (/QD/i.test(clean)) {
        clopMaint = '75 mg PO QD';
      }
      continue;
    }
    if (/Famotidine/i.test(clean)) {
      add('famotidine', 'Famotidine 20 mg', (doseM ? doseM[1] + ' ' + doseM[2].toLowerCase() + ' ' : '') + (clean.includes('PO') ? 'PO ' : '') + (freqStr || ''));
      continue;
    }
    if (/Forxiga|Dapagliflozin/i.test(clean)) {
      add('dapagliflozin', 'Dapagliflozin (Forxiga 10 mg)', (freqStr || 'ordered'));
      continue;
    }
    if (/Lodiglit|pioglitazone.*metformin/i.test(clean)) {
      add('lodiglit', 'Pioglitazone/Metformin (Lodiglit 15/850 mg)', (freqStr || 'ordered'));
      continue;
    }
    if (/Normal\s*Saline|Sodium\s*Chloride\s*0\.9%/i.test(clean)) {
      const rate = clean.match(/run\s*\d+\s*m[lL]\/hr/i);
      add('ns', '0.9% Normal Saline 500 mL', 'IVD' + (rate ? ' (' + rate[0] + ')' : ''));
      continue;
    }
    add('raw:' + clean.toLowerCase().slice(0, 28), clean.replace(/\s+/g, ' '), timeM ? timeM[1] : '');
  }

  const out = [];
  if (aspirinStatCaps || aspirinMaint) {
    const parts = [];
    if (aspirinStatCaps) parts.push((aspirinStatCaps * 100) + ' mg PO STAT');
    if (aspirinMaint) parts.push(aspirinMaint);
    out.push('Aspirin (Bokey EM 100 mg): ' + parts.join(', '));
  }
  if (clopStatTabs || clopMaint) {
    const parts = [];
    if (clopStatTabs) parts.push((clopStatTabs * 75) + ' mg PO STAT (' + clopStatTabs + ' tab' + (clopStatTabs > 1 ? 's' : '') + ')');
    if (clopMaint) parts.push(clopMaint);
    out.push('Clopidogrel (Colton 75 mg): ' + parts.join(', '));
  }
  for (const [, b] of buckets) {
    const detail = b.entries.filter(Boolean).join('; ');
    out.push(b.label + (detail ? ': ' + detail : ''));
  }
  return out;
}

function splitMajorBlocks(normText) {
  const parts = normText.split(/\n\s*-{5,}\s*\n/);
  const blocks = { summary: '', progress: '', consult: '', orders: '' };
  const extras = [];
  for (const p of parts) {
    const t = p.trim();
    if (!t) continue;
    if (/◎\s*Chief\s*Complaint|◎\s*Present\s*Illness/i.test(t) && !blocks.summary) blocks.summary = t;
    else if (/^Progress\s*Note/i.test(t) || /^\[\d{2}:\d{2}\]/m.test(t)) blocks.progress = (blocks.progress ? blocks.progress + '\n\n' : '') + t;
    else if (/被會科別|\[Neurological\s*examination\]/i.test(t)) blocks.consult = (blocks.consult ? blocks.consult + '\n\n' : '') + t;
    else if (/^\d{2}\/\d{2}\s+\d{2}:\d{2}\s*\n/m.test(t)) blocks.orders = (blocks.orders ? blocks.orders + '\n\n' : '') + t;
    else extras.push(t);
  }
  if (!blocks.summary && !blocks.progress && !blocks.consult && !blocks.orders) {
    blocks.summary = normText;
  } else if (extras.length) {
    blocks.summary = (blocks.summary ? blocks.summary + '\n\n' : '') + extras.join('\n\n');
  }
  return blocks;
}

function extractAtSection(block, heading) {
  const re = new RegExp('◎\\s*' + heading + '\\s*[:：]?\\s*\\n?([\\s\\S]*?)(?=\\n\\s*◎|$)', 'i');
  const m = String(block || '').match(re);
  return m ? m[1].trim() : '';
}

function parseProgressTimeline(progressText) {
  const events = [];
  if (!progressText) return events;
  let curDate = '';
  const lines = progressText.replace(/\r/g, '').split('\n');
  let cur = null;
  const flush = () => {
    if (!cur) return;
    const body = cur.lines.join('\n').trim();
    const vitals = extractVitalsFromChunk(body);
    events.push({ date: cur.date, time: cur.time, ts: (cur.date ? cur.date + ' ' : '') + cur.time, body, vitals });
    cur = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (/^(\d{4}\/\d{2}\/\d{2})$/.test(line)) { curDate = line; continue; }
    const tm = line.match(/^\[(\d{1,2}:\d{2})\]$/);
    if (tm) { flush(); cur = { date: curDate, time: pad2(tm[1].split(':')[0]) + ':' + tm[1].split(':')[1], lines: [] }; continue; }
    if (cur) cur.lines.push(raw);
  }
  flush();
  return events;
}

function parseOrderLog(orderText) {
  const entries = [];
  if (!orderText) return entries;
  const lines = orderText.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const ts = lines[i].trim().match(/^(\d{2}\/\d{2}\s+\d{2}:\d{2})$/);
    if (ts && i + 1 < lines.length) {
      let item = lines[i + 1].trim();
      i++;
      /* Capture continuation line like "run 60 ml/hr" */
      if (i + 1 < lines.length && /^run\s+\d+/i.test(lines[i + 1].trim())) {
        item += ' ' + lines[i + 1].trim();
        i++;
      }
      if (item && !ADMIN_ORDER_RE.test(item)) entries.push({ ts: ts[1], item });
    }
  }
  return entries;
}

function parseAdmissionSource(rawText, filename = '') {
  const raw = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const norm = normalizeRocDates(raw);
  const fnMeta = parseFilenameMeta(filename);
  const blocks = splitMajorBlocks(norm);

  /* Chart number */
  let chartNo = '';
  const cnM = norm.match(/(?:病歷號(?:碼)?|MRN|Chart\s*(?:No\.?|#))\s*[:：]?\s*([A-Za-z]?\d{5,12})/i);
  chartNo = cnM ? cnM[1] : fnMeta.chartNo;

  /* Check Web-HIS Admission Note plain-heading structure */
  const hisInfo = extractHisSections(norm);
  const isHis = hisInfo.matchedCount >= 3;
  const hs = hisInfo.sections;
  const cleanedNorm = isHis ? cleanHisFormNoise(norm) : norm;

  /* Department */
  let dept = '';
  const deptM = norm.match(/收治\s*([㐀-鿿]{2,8}科)/) || norm.match(/被會科別\s*[:：]\s*([㐀-鿿]{2,8}科)/);
  if (deptM) dept = deptM[1];
  else if (/admitted\s+to\s+the\s+neurology\s+ward|neurology\s+consultation/i.test(norm)) dept = '神經內科';
  else if (/cardiology\s+(?:ward|consultation)/i.test(norm)) dept = '心臟內科';
  else if (/pulmon|chest\s+medicine/i.test(norm)) dept = '胸腔內科';
  else if (/gastroenterology/i.test(norm)) dept = '胃腸肝膽科';
  else if (/nephrology/i.test(norm)) dept = '腎臟內科';
  else if (/infectious\s+disease/i.test(norm)) dept = '感染科';
  else dept = fnMeta.dept;

  /* Ward / bed */
  const wardM = norm.match(/admit\s+to\s+([A-Za-z0-9\-]+)/i) || norm.match(/轉入病房\s*[:：]?\s*([A-Za-z0-9\-]+)/);
  const ward = wardM ? wardM[1] : '';

  /* Age & Sex */
  let age = '', sex = '';
  let m;
  if ((m = norm.match(/(\d{1,3})\s*[- ]?year[- ]?old\s+(male|female)/i))) {
    age = m[1]; sex = /^m/i.test(m[2]) ? 'M' : 'F';
  } else if ((m = norm.match(/(?:年齡|Age)\s*[:：]?\s*(\d{1,3})\s*歲?/i))) {
    age = m[1];
  } else if ((m = norm.match(/(\d{1,3})\s*(?:歲|y\/o)\s*(男|女|male|female|M|F)?/i))) {
    age = m[1]; if (m[2]) sex = /^(男|m)/i.test(m[2]) ? 'M' : 'F';
  }
  if (!sex && (m = norm.match(/(?:性別|Sex|Gender)\s*[:：]?\s*(男|女|Male|Female|M|F)/i))) {
    sex = /^(男|m)/i.test(m[1]) ? 'M' : 'F';
  }

  /* TTAS, Weight, Height, BMI, MUST, Katz, AACCI */
  const ttasM = norm.match(/檢傷(?:級數)?\s*[:：]?\s*([1-5])/) || norm.match(/檢傷([1-5])級/);
  const ttas = ttasM ? +ttasM[1] : null;
  const mustKatz = extractMustAndKatz(norm);
  const wtM = norm.match(/體重\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:kg|公斤)/i) || norm.match(/\bBW\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*kg?/i);
  const weightKg = wtM ? parseFloat(wtM[1]) : mustKatz.weightKg;
  const htM = norm.match(/身高\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:cm|公分)/i) || norm.match(/\bBH\s*[:：=]?\s*(\d+(?:\.\d+)?)\s*cm?/i);
  const heightCm = htM ? parseFloat(htM[1]) : mustKatz.heightCm;

  /* Timeline & Vitals trajectory */
  const timeline = parseProgressTimeline(blocks.progress);
  const vitalsTimeline = [];
  for (const ev of timeline) {
    if (Object.keys(ev.vitals).length) {
      vitalsTimeline.push({ ts: ev.ts, vitals: ev.vitals });
    }
  }
  const hisEdVitals = isHis && hs.pi ? extractVitalsFromChunk(hs.pi) : {};
  const hisWardVitals = isHis && hs.pe ? Object.assign({}, extractVitalsFromChunk(hs.pe), extractHisTableVitals(hs.pe)) : {};
  const summaryVitals = extractVitalsFromChunk(extractAtSection(blocks.summary, 'Physical Examination'));
  let vitalsInitial, vitalsLatest;
  if (isHis && Object.keys(hisEdVitals).length) {
    vitalsInitial = hisEdVitals;
    vitalsLatest = Object.keys(hisWardVitals).length ? Object.assign({}, hisEdVitals, hisWardVitals) : hisEdVitals;
  } else if (isHis && Object.keys(hisWardVitals).length) {
    vitalsInitial = hisWardVitals;
    vitalsLatest = hisWardVitals;
  } else {
    vitalsInitial = vitalsTimeline.length ? Object.assign({}, summaryVitals, vitalsTimeline[0].vitals) : summaryVitals;
    vitalsLatest = vitalsTimeline.length > 1
      ? Object.assign({}, vitalsInitial, vitalsTimeline[vitalsTimeline.length - 1].vitals)
      : vitalsInitial;
  }

  /* Admit timestamp */
  let admitTime = '';
  const admitEv = timeline.slice().reverse().find(e => /admit\s+to/i.test(e.body));
  if (admitEv) admitTime = admitEv.ts;
  else if (timeline.length) admitTime = timeline[timeline.length - 1].ts;
  else if (isHis && hs.lab) {
    const dtM = hs.lab.match(/(\d{4}[-/]\d{2}[-/]\d{2})/);
    if (dtM) admitTime = dtM[1].replace(/-/g, '/');
  }

  /* Summary sections (support both ◎ ED Summary and Web-HIS plain headings) */
  const ccEn = (extractAtSection(blocks.summary, 'Chief Complaint') || (isHis && hs.cc) || '').replace(/\s+/g, ' ').trim();
  const ccZhM = norm.match(/主訴\s*[:：]\s*([^\n]+)/);
  const ccZh = ccZhM ? ccZhM[1].trim() : '';
  const edPi = extractAtSection(blocks.summary, 'Present Illness') || (isHis && hs.pi) || '';
  const edPmh = extractAtSection(blocks.summary, 'Past History') || (isHis && hs.pmh ? cleanHisFormNoise(hs.pmh) : '');
  const edAllergy = extractAtSection(blocks.summary, 'Allergy History') || (isHis && hs.allergy) || '';
  const edPe = extractAtSection(blocks.summary, 'Physical Examination') || (isHis && hs.pe ? cleanHisFormNoise(hs.pe) : '');
  const edImp = extractAtSection(blocks.summary, 'Impression') || (isHis && hs.impressions) || '';
  const hisNeuroExam = isHis && hs.neuro ? cleanHisFormNoise(hs.neuro) : '';
  const hisImaging = isHis && hs.image ? hs.image.trim() : '';
  const hisEcg = isHis && hs.ecg ? hs.ecg.trim() : '';
  const hisImpressions = isHis && hs.impressions ? hs.impressions.trim() : '';
  const hisReasoning = isHis && hs.reasoning ? hs.reasoning.trim() : '';
  const hisPlan = isHis && hs.plan ? hs.plan.trim() : '';
  const hisLabInterp = isHis && hs.labInterp ? hs.labInterp.trim() : '';

  /* ICD-10 list from top summary & progress notes */
  const icdSet = new Map();
  for (const match of norm.matchAll(/\b([A-Z]\d{2}(?:\.\d{1,4})?)\s*[_:\-–]?\s*([A-Za-z][A-Za-z0-9 ,\-()\/]{3,80})/g)) {
    const code = match[1], desc = match[2].trim();
    if (/^(?:BT|HR|RR|BP|PO|IV|IM|SC|QD|BID|TID|GCS|NS|CT|MR|EKG)/.test(code)) continue;
    if (/^(?:Brain|Chest|Normal|Subject|Object|Plan|Adult|Acute|Stroke|Tab|Cap|Bag|MMHG)/i.test(desc) && !/infarction|diabetes|hypertens|pancreat|sepsis|pneumon|fracture/i.test(desc)) continue;
    if (!icdSet.has(code)) icdSet.set(code, desc);
  }
  const icdList = Array.from(icdSet.entries()).map(([code, desc]) => ({ code, desc }));

  /* Multi-consult extraction */
  const consults = [];
  if (blocks.consult) {
    const consultChunks = blocks.consult.split(/(?=\n\s*被會科別\s*[:：])/).map(x => x.trim()).filter(Boolean);
    for (const chunk of consultChunks) {
      const cDeptM = chunk.match(/被會科別\s*[:：]\s*([^\s]+)/);
      const cTimeM = chunk.match(/日期\s*[:：]\s*(\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2})/);
      const cReplyTimeM = chunk.match(/回覆時間\s*[:：]?\s*(\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2})/) || chunk.match(/抵達時間\s*[:：]?\s*(\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2})/);
      const reqM = chunk.match(/\bRequest\s*\n([\s\S]*?)(?=\n\s*(?:Request\s*Detail|Reply)\b|$)/i);
      const replyIdx = chunk.indexOf('Reply');
      const reply = replyIdx >= 0 ? chunk.slice(replyIdx + 5).trim() : chunk;
      const neM = reply.match(/\[Neurological\s*examination\]([\s\S]*?)(?=\n\s*\[|$)/i);
      const imM = reply.match(/\[Imaging\]([\s\S]*?)(?=\n\s*\[|$)/i);
      const impM = reply.match(/\[Impression\]([\s\S]*?)(?=\n\s*\[|$)/i);
      const sugM = reply.match(/\[Suggestions\]([\s\S]*?)(?=\n\s*\[|$)/i);
      consults.push({
        dept: cDeptM ? cDeptM[1] : '',
        reqTime: cTimeM ? cTimeM[1] : '',
        replyTime: cReplyTimeM ? cReplyTimeM[1] : '',
        time: (cReplyTimeM && cReplyTimeM[1]) || (cTimeM && cTimeM[1]) || '',
        request: reqM ? reqM[1].replace(/\s+/g, ' ').trim() : '',
        reply,
        neuroExam: neM ? neM[1].trim() : '',
        imaging: imM ? imM[1].trim() : '',
        impression: impM ? impM[1].trim() : '',
        suggestions: sugM ? sugM[1].trim() : ''
      });
    }
  }

  /* Stroke-specific metrics */
  const lkwM = norm.match(/最後正常時間\s*[:：]\s*([^\n]+)/) || norm.match(/Symptom\s*onset\s*[:：]\s*([^\n]+)/i);
  const lkw = lkwM ? lkwM[1].trim() : '';
  const mrsM = norm.match(/pre[- ]?(?:Stroke\s*)?mRS\s*[:：]\s*(\d)/i);
  const preMrs = mrsM ? +mrsM[1] : null;
  const nihssTotalM = norm.match(/\[TOTAL\]\s*:\s*(\d+)/i) || norm.match(/\bNIHSS\s*[:：]\s*(\d+)/i);
  const nihss = nihssTotalM ? +nihssTotalM[1] : null;
  const nihssItems = [];
  for (const nm of norm.matchAll(/\[(\d{1,2}[A-C]?)\]\s*:\s*(\d+)/g)) {
    if (+nm[2] > 0) nihssItems.push('[' + nm[1] + ']:' + nm[2]);
  }

  /* PMH / Home Meds / Allergy / Social */
  const pmhLines = new Set();
  if (edPmh && !isHis) edPmh.split('\n').map(l => l.trim()).filter(Boolean).forEach(l => pmhLines.add(l));
  if (isHis && edPi) {
    const histM = edPi.match(/with\s+a\s+history\s+of\s+([^.\n]+)/i);
    if (histM) histM[1].split(/,\s*|\s+and\s+/i).map(x => x.trim()).filter(Boolean).forEach(x => pmhLines.add(x));
  }
  if (isHis && hs.pmh) {
    const otherM = hs.pmh.match(/Other\s+History\s*\n([^\n]+)/i);
    if (otherM && !/^nil$/i.test(otherM[1].trim())) pmhLines.add(otherM[1].trim());
  }
  const underlyingM = norm.match(/underlying\s*diseases?\s*of\s*[:：]?\s*([\s\S]*?)(?=\n\s*\n|No history|Baseline|Symptom)/i);
  const homeMeds = [];
  if (underlyingM) {
    for (const l of underlyingM[1].split('\n')) {
      const cl = l.replace(/^#\s*/, '').trim();
      if (!cl) continue;
      pmhLines.add(cl);
      const medPart = cl.match(/,\s*([A-Za-z][A-Za-z0-9 \-]+(?:tab|cap|QD|BID|TID).*)$/i);
      if (medPart && !homeMeds.includes(medPart[1].trim())) homeMeds.push(medPart[1].trim());
    }
  }
  if (isHis && hs.med && hs.med.trim() && !/^nil$/i.test(hs.med.trim())) {
    hs.med.split('\n').map(l => l.trim()).filter(Boolean).forEach(l => { if (!homeMeds.includes(l)) homeMeds.push(l); });
  }
  const pmh = Array.from(pmhLines);
  const allergy = /No Known Allergies|\bNKA\b|\bNKDA\b/i.test(edAllergy + '\n' + norm) ? ['NKDA'] : (edAllergy ? [edAllergy.trim()] : []);
  const socM = norm.match(/No history of smoking[^\n.]*\.?/i) || norm.match(/TOCC\s*[:：][^\n]+/);
  const socialHx = socM ? socM[0].trim() : '';

  /* Reported Imaging / ECG / Numeric Labs (inline + HIS tabular Blood/Urine) */
  const studiesReported = [];
  const addStudy = s => { const cl = s.trim(); if (cl && !studiesReported.some(x => x.toLowerCase() === cl.toLowerCase())) studiesReported.push(cl); };
  for (const mImg of norm.matchAll(/(?:brain\s*(?:ct|mri|mra)|ct\s+(?:head|brain|chest|abd(?:omen)?|aorta|angiography)|cta\s+[a-z]+|mri|mra|cxr|ekg|ecg)\s*[:：]\s*([^\n]+)/ig)) {
    const val = mImg[1].trim();
    if (/^\d{2}:\d{2}|心電圖室執行/i.test(val)) continue;
    addStudy(mImg[0].replace(/\s+/g, ' ').trim());
  }
  if (hisImaging) {
    const impM = hisImaging.match(/IMPRESSION\s*:\s*([\s\S]*?)(?=\n\s*Note:|$)/i);
    const hdrM = hisImaging.match(/^\([^\n]+\)\s*([^\n]+)/);
    if (impM) addStudy((hdrM ? hdrM[0].trim() + ' — ' : 'Imaging: ') + impM[1].replace(/\s+/g, ' ').trim());
    else addStudy('Imaging: ' + hisImaging.replace(/\s+/g, ' ').slice(0, 220));
  }
  if (hisEcg) addStudy('ECG: ' + hisEcg.replace(/\s+/g, ' ').trim());
  const tabularLabs = isHis && hs.lab ? parseHisTabularLabs(hs.lab) : parseHisTabularLabs(norm);
  const inlineLabs = extractNumericLabs(norm);
  const numericLabs = tabularLabs.length ? tabularLabs.map(x => x.formatted) : inlineLabs;
  for (const l of numericLabs) addStudy(l);

  /* Orders & Medications */
  const rawOrderEntries = parseOrderLog(blocks.orders);
  const orderItems = [];
  const medRawLines = [];
  const medRegex = /\b(?:PO|IVD|IVP|IVF|IM|SC|STAT|QD|QDAC|BID|TID|QID)\b|Bokey|Colton|Clopidogrel|Aspirin|Famotidine|Forxiga|Dapagliflozin|Lodiglit|Metformin|Normal\s*Saline/i;
  const orderCandidatePool = rawOrderEntries.length ? rawOrderEntries.map(e => e.ts + ' ' + e.item) : [];
  if (!orderCandidatePool.length) {
    /* Fallback: extract orders from Progress Notes [HH:MM] blocks */
    for (const ev of timeline) {
      for (const l of ev.body.split('\n')) {
        const t = l.trim();
        if (!t || ADMIN_ORDER_RE.test(t) || /^(?:Subject|Object|Plan|Assessment|體溫|意識|主訴|#P#)/i.test(t)) continue;
        if (medRegex.test(t) || /\(緊急|Brain CT|Chest PA|EKG|Finger stick|IV Cath/i.test(t)) orderCandidatePool.push(ev.time + ' ' + t);
      }
    }
  }
  const seenOrder = new Set();
  for (const line of orderCandidatePool) {
    const clean = line.replace(/^\d{2}\/\d{2}\s+\d{2}:\d{2}\s*/, '').replace(/^\d{2}:\d{2}\s*/, '').trim();
    if (!clean || ADMIN_ORDER_RE.test(clean)) continue;
    if (/會診|啟動CVA|開立住院|admit|transfer|Order renew/i.test(clean)) continue;
    if (medRegex.test(clean) && !/Finger\s*stick|Brain\s*CT|Chest\s*PA|EKG|緊急血液|緊急生化/i.test(clean)) {
      medRawLines.push(line);
    } else if (!seenOrder.has(clean.toLowerCase())) {
      seenOrder.add(clean.toLowerCase());
      orderItems.push(clean);
    }
  }
  const medsSummary = consolidateMedications(medRawLines);

  /* Detect ordered labs missing numeric values */
  const missingLabValues = [];
  const orderHaystack = orderItems.join('\n') + '\n' + blocks.progress;
  const numHaystack = numericLabs.join('\n');
  for (const [label, re] of LAB_ORDER_DEF) {
    if (re.test(orderHaystack)) {
      const escLab = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const hasVal = new RegExp('^' + escLab + '\\s*:', 'im').test(numHaystack)
        || new RegExp('^' + escLab.split('/')[0] + '\\s*:', 'im').test(numHaystack)
        || (label === 'DC (WBC)' && /^WBC\s*:/im.test(numHaystack))
        || (label === 'CBC' && /^(?:WBC|HGB|Hb|PLT|Platelet)\s*:/im.test(numHaystack))
        || (label === 'PT' && /^PT\s*(?:INR|second)?\s*:/im.test(numHaystack))
        || (label === 'aPTT' && /^APTT\s*:/im.test(numHaystack))
        || (label === 'GPT/ALT' && /^(?:ALT|GPT)/im.test(numHaystack))
        || (label === 'Finger-stick glucose' && /(?:Random\s+)?Glucose\s*:/im.test(numHaystack));
      if (!hasVal && !missingLabValues.includes(label)) missingLabValues.push(label);
    }
  }

  /* (A) Record Conflicts & Missing Data (documentation discrepancies / unattached values / unsupported codes) */
  const recordConflicts = [];
  const edFallPos = /fallen\s*down|fall\b(?!\s*risk)/i.test(edPi) && !/denied[^\n.]*fall|no\s+fall/i.test(edPi);
  const cFallNeg = consults.some(c => /denied[^\n.]*falls?/i.test(c.reply));
  if (edFallPos && cFallNeg) {
    recordConflicts.push({
      kind: 'conflict',
      level: 'warn',
      title: '跌倒病史前後不一致',
      detail: '急診 Summary 記載 "fallen down without head injury"，神經內科會診則記 "denied recent falls"，請住院醫師覆核實際經過。'
    });
  }
  const edSmokePos = /(?:抽菸|smoking)\s*[:：]?\s*(?:有|yes|\+|\d+\s*(?:pack|支|包))/i.test(edPi + '\n' + edPmh);
  const cSmokeNeg = consults.some(c => /No\s+history\s+of\s+smoking/i.test(c.reply));
  if (edSmokePos && cSmokeNeg) {
    recordConflicts.push({
      kind: 'conflict',
      level: 'warn',
      title: '抽菸史前後不一致',
      detail: '急診紀錄提及抽菸史，專科會診則記 "No history of smoking"，請覆核確認。'
    });
  }
  const edFnfAbn = /Finger\s*to\s*nose[\s\S]{0,30}Abnormal|abnormal\s+finger-to-nose/i.test(edPe + '\n' + edPi);
  const cFnfNorm = consults.some(c => /Finger-nose-finger[\s\S]{0,25}No\s*dysmetria/i.test(c.neuroExam)) || /Finger-nose-finger[\s\S]{0,25}No\s*dysmetria/i.test(hisNeuroExam);
  const edSensPos = /Sensory\s*impairment[\s\S]{0,20}Present/i.test(edPe);
  const cSensNeg = consults.some(c => /No\s*sensory\s*deficit/i.test(c.neuroExam)) || /No\s*sensory\s*deficit/i.test(hisNeuroExam);
  if ((edFnfAbn && cFnfNorm) || (edSensPos && cSensNeg)) {
    const items = [];
    if (edFnfAbn && cFnfNorm) items.push('FNF 異常 vs No dysmetria');
    if (edSensPos && cSensNeg) items.push('Sensory impairment (+) vs No sensory deficit');
    recordConflicts.push({
      kind: 'conflict',
      level: 'warn',
      title: '神經學檢查紀錄衝突（急診 vs 會診）',
      detail: items.join('；') + '。屬同日檢查紀錄差異，入院病歷建議並陳或採專科會診結果並標註 [待確認]。'
    });
  }
  if (/I11\.0/.test(norm) && !/heart\s*failure|\bCHF\b|\bHFrEF\b|\bHFpEF\b/i.test(edPmh + '\n' + (consults[0] ? consults[0].reply : ''))) {
    recordConflicts.push({
      kind: 'coding',
      level: 'warn',
      title: 'ICD-10 I11.0（心衰竭）未見病史佐證',
      detail: '帳務/診斷碼出現 I11.0 Hypertensive heart disease with heart failure，但病史與理學檢查未記載心衰竭症狀，應標註 [待確認]。'
    });
  }
  if (missingLabValues.length) {
    recordConflicts.push({
      kind: 'missing_data',
      level: 'warn',
      title: '已開立但未附數值之檢驗（共 ' + missingLabValues.length + ' 項）',
      detail: missingLabValues.join('、') + '：原文僅見醫令未附報告數值，AI 不得編造，統一標示 [待確認]。'
    });
  }

  /* (B) Patient Condition Changes over Time (improved vs worsened / new finding) */
  const conditionChanges = [];
  const hasNegPrefix = (text, idx) => /(?:^|[\s,.;:()\/])(?:no|not|without|denied|denies|negative|無|未|沒有)\s+(?:new\s+|significant\s+)?$/i.test(text.slice(Math.max(0, idx - 24), idx));
  let bpImprovedLogged = false, hypoChangedLogged = false, feverChangedLogged = false;
  let chestChangedLogged = false, chokeLogged = false, improveSeen = new Set();
  const baseChestNormal = /Breathing\s*sound\s*:\s*[\s\S]{0,20}Normal\s*\(\+\)|clear\s+breath/i.test(edPe);
  const initNoChoke = /Dysphagia\s*\(-\)|no\s*choking/i.test(norm);

  for (let i = 0; i < timeline.length; i++) {
    const ev = timeline[i];
    const body = ev.body || '';
    const evDept = /留觀|OBN|obn|transfer to obn|Progress note/i.test(body) ? '急診留觀 (OBN)' : '急診醫學科';

    /* Vital signs trajectory (compare follow-up vitals against initial triage vitals) */
    if (i > 0 && ev.vitals && Object.keys(ev.vitals).length) {
      const v = ev.vitals, vi = vitalsInitial || {};
      if (!bpImprovedLogged && (vi.sbp >= 180 || vi.dbp >= 110) && v.sbp != null && v.sbp < 160 && v.sbp >= 90) {
        bpImprovedLogged = true;
        conditionChanges.push({
          direction: 'improved', ts: ev.ts, dept: evDept, domain: '生命徵象',
          title: '高血壓明顯回穩',
          before: 'BP ' + vi.sbp + (vi.dbp != null ? '/' + vi.dbp : '') + ' mmHg',
          after: 'BP ' + v.sbp + (v.dbp != null ? '/' + v.dbp : '') + ' mmHg',
          detail: '相較檢傷極高血壓，追蹤複測已下降至穩定區間。'
        });
      }
      if (!hypoChangedLogged && vi.sbp != null && v.sbp != null) {
        if (vi.sbp < 90 && v.sbp >= 100) {
          hypoChangedLogged = true;
          conditionChanges.push({
            direction: 'improved', ts: ev.ts, dept: evDept, domain: '生命徵象',
            title: '低血壓回升穩定',
            before: 'BP ' + vi.sbp + (vi.dbp != null ? '/' + vi.dbp : '') + ' mmHg',
            after: 'BP ' + v.sbp + (v.dbp != null ? '/' + v.dbp : '') + ' mmHg',
            detail: '複測血壓已回升。'
          });
        } else if (vi.sbp >= 100 && v.sbp < 90) {
          hypoChangedLogged = true;
          conditionChanges.push({
            direction: 'worsened', ts: ev.ts, dept: evDept, domain: '生命徵象',
            title: '新出現低血壓',
            before: 'BP ' + vi.sbp + (vi.dbp != null ? '/' + vi.dbp : '') + ' mmHg',
            after: 'BP ' + v.sbp + (v.dbp != null ? '/' + v.dbp : '') + ' mmHg',
            detail: '複測血壓下降至休克警戒值，須密切追蹤灌流。'
          });
        }
      }
      if (!feverChangedLogged && v.bt != null) {
        if (vi.bt != null && vi.bt >= 38.0 && v.bt < 37.5) {
          feverChangedLogged = true;
          conditionChanges.push({
            direction: 'improved', ts: ev.ts, dept: evDept, domain: '生命徵象',
            title: '體溫退燒改善',
            before: 'BT ' + vi.bt + '°C', after: 'BT ' + v.bt + '°C',
            detail: '複測體溫已恢復正常範圍。'
          });
        } else if ((vi.bt == null || vi.bt < 37.8) && v.bt >= 38.0) {
          feverChangedLogged = true;
          conditionChanges.push({
            direction: 'worsened', ts: ev.ts, dept: evDept, domain: '生命徵象',
            title: '新出現發燒',
            before: vi.bt != null ? 'BT ' + vi.bt + '°C' : '未發燒', after: 'BT ' + v.bt + '°C',
            detail: '追蹤複測出現發燒，須評估感染源。'
          });
        }
      }
    }

    /* Chest auscultation new finding */
    if (!chestChangedLogged && baseChestNormal) {
      const cm = body.match(/\b(coarse\s+breathing\s+sound|crackles?|rales?|wheezing)\b/i);
      if (cm && !hasNegPrefix(body, cm.index)) {
        chestChangedLogged = true;
        conditionChanges.push({
          direction: 'worsened', ts: ev.ts, dept: evDept, domain: '理學檢查',
          title: '肺部聽診新出現異常音',
          before: '呼吸音正常（Normal(+), Crackles(-)）',
          after: cm[1],
          detail: '夜間追蹤聽診由正常轉為 ' + cm[1] + '，宜併入嗆咳與呼吸道／心肺風險追蹤。'
        });
      }
    }

    /* Newly developed swallowing risk (choking / dysphagia) */
    if (!chokeLogged && initNoChoke) {
      const chm = body.match(/\b(easy\s+choking|choking|dysphagia)\b|嗆咳/i);
      if (chm && !hasNegPrefix(body, chm.index)) {
        chokeLogged = true;
        conditionChanges.push({
          direction: 'worsened', ts: ev.ts, dept: evDept, domain: '吞嚥功能',
          title: '新出現吞嚥嗆咳風險（' + chm[0] + '）',
          before: '先前紀錄：Dysphagia (-) / no choking',
          after: chm[0],
          detail: '屬病程演變之新發警訊，須列入吞嚥篩檢與誤吸防護計畫。'
        });
      }
    }

    /* Documented symptom improvement */
    for (const im of body.matchAll(/\b(?:improvement\s+in|improved|resolved|subsided|relieved)\s+([^\n.;,]+)/ig)) {
      if (hasNegPrefix(body, im.index)) continue;
      const target = im[1].trim();
      const key = target.toLowerCase().slice(0, 24);
      if (improveSeen.has(key)) continue;
      improveSeen.add(key);
      conditionChanges.push({
        direction: 'improved', ts: ev.ts, dept: evDept, domain: '症狀病程',
        title: (/weakness/i.test(target) ? '肢體無力症狀改善' : '症狀改善：' + target),
        before: '初診：' + target,
        after: '改善（' + im[0].trim() + '）',
        detail: '病程追蹤紀錄顯示 ' + im[0].trim() + (/no\s+new\s+focal\s+sign/i.test(body) ? '，且無新發局部神經學缺損。' : '。')
      });
    }

    /* Unnegated general worsening / progression */
    for (const wm of body.matchAll(/\b(?:progression\s+of|worsening\s+of|deterioration\s+of)\s+([^\n.;,]+)/ig)) {
      if (hasNegPrefix(body, wm.index)) continue;
      conditionChanges.push({
        direction: 'worsened', ts: ev.ts, dept: evDept, domain: '症狀病程',
        title: '病況惡化：' + wm[1].trim(),
        before: '先前狀態',
        after: wm[0].trim(),
        detail: '病程追蹤記載 ' + wm[0].trim() + '，須即時重新評估處置。'
      });
    }
  }

  /* Backward-compatible combined list */
  const discrepancies = recordConflicts.concat(conditionChanges);

  /* Build Unified Multi-Department Categorized Timeline */
  const unifiedTimeline = [];
  const parseSortKey = (ts) => {
    const m = String(ts || '').match(/(\d{4})\/(\d{2})\/(\d{2})(?:\s+(\d{1,2}):(\d{2}))?/);
    if (!m) return '9999/99/99 99:99';
    return m[1] + '/' + m[2] + '/' + m[3] + ' ' + (m[4] ? pad2(m[4]) + ':' + m[5] : '23:59');
  };
  const changesAtTs = ts => conditionChanges.filter(ch => ch.ts === ts);
  const cleanSnippet = (t, max = 110) => {
    const s = String(t || '').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max) + '…' : s;
  };

  /* 1. Pre-arrival onset / LKW */
  if (lkw) {
    const lkwNormM = lkw.match(/(\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2})/);
    const lkwTs = lkwNormM ? lkwNormM[1] : lkw;
    unifiedTimeline.push({
      ts: lkwTs,
      sortKey: parseSortKey(lkwTs),
      dept: '到院前病史',
      deptGroup: '到院前病史',
      purpose: 'onset',
      purposeLabel: PURPOSE_LABEL.onset,
      title: '症狀發作 / 最後正常時間（LKW）',
      summary: [ccEn || ccZh || '發病', preMrs != null ? 'Pre-mRS ' + preMrs : ''].filter(Boolean).join(' · '),
      raw: 'LKW: ' + lkw + (edPi ? '\n' + edPi : ''),
      changeBadges: []
    });
  }

  /* 2. Progress Note events (classified by purpose & care phase) */
  let inObn = false;
  for (let i = 0; i < timeline.length; i++) {
    const ev = timeline[i];
    const body = ev.body || '';
    if (/transfer\s+to\s+obn|急診留觀|留觀等住院/i.test(body)) inObn = true;
    const isWardTransfer = /admit\s+to\b|病人轉送\s*Order/i.test(body);
    const isTriage = /#P#檢傷|檢傷級數/i.test(body);
    const isDiagnostic = /brain\s*ct\s*:|cxr\s*:|ekg\s*:|啟動CVA|急診會診/i.test(body);
    const isConsultSummary = /neuro\s*consultation|\[Impression\]|\[Suggestions\]/i.test(body);
    const isOrderOnly = !/Subject\s*:|Object\s*:/i.test(body) && /(?:Bokey|Colton|Forxiga|Lodiglit|Famotidine|Tab\b|Cap\b|開立住院許可證)/i.test(body);

    let purpose = 'reassess';
    let dept = inObn ? '急診留觀 (OBN)' : '急診醫學科';
    let deptGroup = inObn ? '急診留觀 (OBN)' : '急診醫學科';
    let title = '病程追蹤紀錄';
    let summary = '';

    if (isWardTransfer) {
      purpose = 'transfer';
      const toWard = ward || ((body.match(/admit\s+to\s+([A-Za-z0-9\-]+)/i) || [])[1] || '');
      dept = '急診 → ' + (dept || '') + (toWard ? ' ' + toWard : '');
      dept = '急診醫學科 → ' + (deptM ? deptM[1] : '住院病房') + (toWard ? ' (' + toWard + ')' : '');
      deptGroup = deptM ? deptM[1] : '住院病房';
      title = '轉入病房與住院轉送' + (toWard ? '（' + toWard + '）' : '');
      const lvl = /三級/.test(body) ? '穩定三級（傳送人員）' : (/二級/.test(body) ? '二級' : (/一級/.test(body) ? '一級' : ''));
      summary = [toWard ? '床號 ' + toWard : '', lvl, /一般病房無手術/.test(body) ? '一般病房無手術' : ''].filter(Boolean).join(' · ') || cleanSnippet(body);
    } else if (isTriage) {
      purpose = 'triage';
      dept = '急診醫學科';
      deptGroup = '急診醫學科';
      title = '檢傷入診與初步處置' + (ttas ? '（TTAS ' + ttas + '）' : '');
      const vTxt = fmtVitals(ev.vitals);
      const initOrdCount = body.split('\n').filter(l => /\(緊急|Brain CT|Chest PA|EKG|Finger stick|Normal Saline|IV Cath/i.test(l)).length;
      summary = [vTxt, weightKg != null ? 'BW ' + weightKg + ' kg' : '', ccZh ? '主訴：' + ccZh : '', initOrdCount ? '開立急診初步檢查／輸液 ' + initOrdCount + ' 項' : ''].filter(Boolean).join(' · ');
    } else if (isDiagnostic) {
      purpose = 'diagnostic';
      const cTarget = (body.match(/照會\s*([㐀-鿿]{2,8}科)/) || [])[1];
      dept = cTarget ? '急診醫學科 → ' + cTarget : '急診醫學科';
      deptGroup = '急診醫學科';
      title = '影像判讀、啟動團隊與發起會診';
      const finds = [];
      for (const fm of body.matchAll(/(?:brain\s*ct|cxr|ekg|ecg)\s*:\s*([^\n]+)/ig)) finds.push(fm[0].trim());
      if (/啟動CVA小組/.test(body)) finds.push('啟動 CVA 小組');
      if (cTarget) finds.push('照會 ' + cTarget);
      summary = finds.join(' · ') || cleanSnippet(body);
    } else if (isConsultSummary) {
      purpose = 'treatment';
      dept = '急診留觀 (OBN)';
      deptGroup = '急診留觀 (OBN)';
      title = '依會診建議補齊藥物（Loading 執行）';
      const impM = body.match(/\[Impression\][\s\S]{0,80}/i);
      const medsHere = body.split('\n').filter(l => /Bokey|Colton|Clopidogrel|Aspirin|Forxiga|Lodiglit|Famotidine/i.test(l) && !/^#/.test(l.trim())).map(l => l.trim());
      summary = [medsHere.length ? '執行醫囑：' + Array.from(new Set(medsHere)).join('、') : '', impM ? cleanSnippet(impM[0], 60) : ''].filter(Boolean).join(' · ') || cleanSnippet(body);
    } else if (isOrderOnly) {
      purpose = 'treatment';
      dept = inObn ? '急診留觀 (OBN)' : '急診醫學科';
      deptGroup = inObn ? '急診留觀 (OBN)' : '急診醫學科';
      const isPerm = /開立住院許可證/.test(body);
      const isChronic = /Forxiga|Lodiglit/i.test(body);
      title = isPerm ? '開立住院許可、轉入留觀與急性用藥' : (isChronic ? '續開慢性病用藥（DM）' : '留觀給藥與醫囑更新');
      const bits = [];
      if (isPerm) bits.push('收治 ' + (deptM ? deptM[1] : '住院科別'));
      if (/transfer to obn|急診留觀/i.test(body)) bits.push('轉入急診留觀 (OBN)');
      const uniqMeds = Array.from(new Set(body.split('\n').filter(l => /Bokey|Colton|Famotidine|Forxiga|Lodiglit|Normal Saline/i.test(l)).map(l => l.trim())));
      if (uniqMeds.length) bits.push('開立：' + uniqMeds.join('、'));
      if (/dual antiplatelet|dural antiplatelet/i.test(body)) bits.push('啟用 DAPT');
      summary = bits.join(' · ') || cleanSnippet(body);
    } else {
      purpose = 'reassess';
      dept = inObn ? '急診留觀 (OBN)' : '急診醫學科';
      deptGroup = inObn ? '急診留觀 (OBN)' : '急診醫學科';
      const subj = ((body.match(/Subject\s*:\s*([\s\S]*?)(?=\n\s*(?:Object|Plan|Assessment)\s*:|$)/i) || [])[1] || '').replace(/<Progress note>/ig, '').replace(/\s+/g, ' ').trim();
      const obj = ((body.match(/Object\s*:\s*([\s\S]*?)(?=\n\s*(?:Plan|Assessment)\s*:|$)/i) || [])[1] || '').replace(/\s+/g, ' ').trim();
      const plan = ((body.match(/Plan\s*:\s*([\s\S]*?)(?=\n\s*(?:Assessment)\s*:|$)/i) || [])[1] || '').replace(/\s+/g, ' ').trim();
      const chHere = changesAtTs(ev.ts);
      title = chHere.length ? '病程追蹤（偵測到狀況改變）' : '病程追蹤評估';
      summary = [subj ? 'S: ' + cleanSnippet(subj, 55) : '', obj ? 'O: ' + cleanSnippet(obj, 65) : '', plan ? 'P: ' + cleanSnippet(plan, 45) : ''].filter(Boolean).join(' ｜ ') || cleanSnippet(body);
    }

    unifiedTimeline.push({
      ts: ev.ts,
      sortKey: parseSortKey(ev.ts),
      dept,
      deptGroup,
      purpose,
      purposeLabel: PURPOSE_LABEL[purpose],
      title,
      summary,
      raw: body,
      vitals: ev.vitals,
      changeBadges: changesAtTs(ev.ts).map(c => ({ direction: c.direction, title: c.title }))
    });
  }

  /* 3. Specialist Consultation Replies (multi-department records) */
  for (const c of consults) {
    const cTs = c.replyTime || c.reqTime || c.time || '';
    const cDept = c.dept || '專科';
    const sumParts = [];
    if (nihss != null) sumParts.push('NIHSS ' + nihss + (nihssItems.length ? ' (' + nihssItems.join(',') + ')' : ''));
    if (preMrs != null) sumParts.push('mRS ' + preMrs);
    if (c.impression) sumParts.push(cleanSnippet(c.impression.replace(/\n+/g, ' '), 65));
    if (c.suggestions) sumParts.push('建議：' + cleanSnippet(c.suggestions.replace(/\n+/g, ' '), 75));
    unifiedTimeline.push({
      ts: cTs,
      sortKey: parseSortKey(cTs),
      dept: cDept + '（專科會診）',
      deptGroup: cDept,
      purpose: 'consult',
      purposeLabel: PURPOSE_LABEL.consult,
      title: cDept + ' 專科會診回覆',
      summary: sumParts.join(' ｜ ') || cleanSnippet(c.reply),
      raw: (c.request ? 'Request: ' + c.request + '\n\n' : '') + c.reply,
      changeBadges: []
    });
  }

  /* 4. Top Summary / ED-to-Ward Handoff Summary */
  const sumHdrM = blocks.summary.match(/^(\d{4}\/\d{2}\/\d{2})\s+([㐀-鿿]{2,8}科)/m);
  if (sumHdrM && (blocks.progress || blocks.consult)) {
    const sumDate = sumHdrM[1], sumDept = sumHdrM[2];
    const icdBrief = icdList.slice(0, 3).map(x => x.code).join(', ');
    unifiedTimeline.push({
      ts: sumDate + '（交接摘要）',
      sortKey: sumDate + ' 23:58',
      dept: sumDept + '（出觀／交接摘要）',
      deptGroup: sumDept,
      purpose: 'transfer',
      purposeLabel: PURPOSE_LABEL.transfer,
      title: sumDept + ' 急診摘要與住院交接',
      summary: [ccEn ? 'CC: ' + cleanSnippet(ccEn, 45) : '', icdBrief ? 'ICD: ' + icdBrief : '', edImp ? 'Imp: ' + cleanSnippet(edImp, 45) : ''].filter(Boolean).join(' ｜ '),
      raw: blocks.summary.slice(0, 1200),
      changeBadges: []
    });
  }

  /* HIS Admission Note timeline synthesis when no ED progress log exists */
  if (isHis && !unifiedTimeline.length) {
    const labDate = (tabularLabs[0] && tabularLabs[0].ts) ? tabularLabs[0].ts.replace('T', ' ').replace(/-/g, '/') : (admitTime || '入院當日');
    if (edPi) {
      unifiedTimeline.push({
        ts: '到院前 ~ 急診初診', sortKey: '0001/01/01 00:00',
        dept: '急診醫學科', deptGroup: '急診醫學科',
        purpose: 'triage', purposeLabel: PURPOSE_LABEL.triage,
        title: '主訴與急診到院初評',
        summary: [ccEn, fmtVitals(hisEdVitals)].filter(Boolean).join(' ｜ '),
        raw: edPi.slice(0, 1200), changeBadges: []
      });
    }
    if (tabularLabs.length || hisImaging || hisEcg) {
      unifiedTimeline.push({
        ts: labDate, sortKey: '0001/01/02 00:00',
        dept: '檢驗與影像報告', deptGroup: '急診醫學科',
        purpose: 'diagnostic', purposeLabel: PURPOSE_LABEL.diagnostic,
        title: '檢驗數據、心電圖與影像判讀',
        summary: [tabularLabs.length ? '結構化檢驗 ' + tabularLabs.length + ' 項' : '', hisEcg ? 'ECG: ' + hisEcg : '', hisImaging ? 'Imaging 已附報告' : ''].filter(Boolean).join(' · '),
        raw: [tabularLabs.map(x => x.formatted).join('\n'), hisImaging, hisEcg].filter(Boolean).join('\n\n').slice(0, 1400), changeBadges: []
      });
    }
    if (Object.keys(hisWardVitals).length || hisNeuroExam || hisPlan) {
      unifiedTimeline.push({
        ts: admitTime || '入院評估', sortKey: '0001/01/03 00:00',
        dept: dept || '住院病房', deptGroup: dept || '住院病房',
        purpose: 'transfer', purposeLabel: PURPOSE_LABEL.transfer,
        title: '入院理學／神經學檢查與處置計畫',
        summary: [fmtVitals(hisWardVitals), hisImpressions ? hisImpressions.replace(/\n+/g, ' ').slice(0, 80) : ''].filter(Boolean).join(' ｜ '),
        raw: [hisNeuroExam, hisImpressions, hisPlan].filter(Boolean).join('\n\n').slice(0, 1400), changeBadges: []
      });
    }
    if (hisEdVitals.sbp >= 180 && hisWardVitals.sbp != null && hisWardVitals.sbp < 160) {
      conditionChanges.push({
        direction: 'improved', ts: admitTime || '入院複測', dept: dept || '住院病房', domain: '生命徵象',
        title: '高血壓明顯回穩（急診 → 入院）',
        before: 'BP ' + hisEdVitals.sbp + (hisEdVitals.dbp != null ? '/' + hisEdVitals.dbp : '') + ' mmHg',
        after: 'BP ' + hisWardVitals.sbp + (hisWardVitals.dbp != null ? '/' + hisWardVitals.dbp : '') + ' mmHg',
        detail: '相較急診初診血壓，入院病房生命徵象已明顯回穩。'
      });
    }
  }

  unifiedTimeline.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  /* Group by purpose (clinical stage order) */
  const timelineByPurpose = PURPOSE_META
    .map(([purpose, label]) => ({ purpose, label, items: unifiedTimeline.filter(it => it.purpose === purpose) }))
    .filter(g => g.items.length > 0);

  /* Group by department */
  const deptMap = new Map();
  for (const it of unifiedTimeline) {
    const key = it.deptGroup || it.dept || '其他';
    if (!deptMap.has(key)) deptMap.set(key, []);
    deptMap.get(key).push(it);
  }
  const timelineByDept = Array.from(deptMap.entries()).map(([deptName, items]) => ({ dept: deptName, items }));

  /* Collect physician names for scrubbing */
  const staffNames = new Set();
  for (const sm of norm.matchAll(/(?:急診醫學科|神經內科|神經外科|心臟內科|胸腔內科|胃腸肝膽科|腎臟內科|感染科|一般內科|一般外科|骨科|小兒科|婦產科|照會\s*[㐀-鿿]{2,8}科|收治[㐀-鿿]{2,8}科)\s*([㐀-鿿]{2,4})(?:\s*醫師)?/g)) {
    if (sm[1] && !/醫師|科別|日期|病房/.test(sm[1])) staffNames.add(sm[1]);
  }
  for (const sm2 of norm.matchAll(/被會科別\s*[:：]\s*[^\s]+\s+日期\s*[:：]\s*\S+\s+\S+\s+([㐀-鿿]{2,4})\s*(?:\(#\d+\))?/g)) {
    if (sm2[1]) staffNames.add(sm2[1]);
  }
  for (const sm3 of norm.matchAll(/([㐀-鿿]{2,4})\s*醫師/g)) {
    if (sm3[1] && !/急診|神經|內科|外科|主治|住院|值班|收治|照會/.test(sm3[1])) staffNames.add(sm3[1]);
  }

  /* Extract likely patient name if labeled */
  const pNameM = norm.match(/(?:病患姓名|病人姓名|姓名)\s*[:：]\s*([㐀-鿿]{2,4})/);
  const patientName = pNameM ? pNameM[1] : '';

  return {
    filename, chartNo, dept, ward, admitTime,
    isHisAdmission: isHis,
    patientName, age, sex, ttas, weightKg, heightCm,
    bmi: mustKatz.bmi, mustScore: mustKatz.mustScore, katzScore: mustKatz.katzScore, aacci: mustKatz.aacci,
    vitalsInitial, vitalsLatest, vitalsTimeline,
    ccEn, ccZh, lkw, preMrs, nihss, nihssItems,
    pmh, homeMeds, allergy, socialHx,
    edPi, edPe, edImp, icdList,
    hisNeuroExam, hisImaging, hisEcg, hisImpressions, hisReasoning, hisPlan, hisLabInterp,
    consults, timeline: unifiedTimeline, timelineByPurpose, timelineByDept,
    studiesReported, numericLabs, tabularLabs,
    numericLabsCount: numericLabs.length,
    orders: orderItems, medsSummary, missingLabValues,
    recordConflicts, conditionChanges, discrepancies,
    staffNames: Array.from(staffNames),
    rawNormalized: cleanedNorm
  };
}

function reEsc(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function scrubAdmissionText(text, parsed, baseScrub) {
  let out = typeof baseScrub === 'function' ? baseScrub(text) : String(text || '');
  const p = parsed || {};
  /* Chart number + leading-zero stripped variant */
  if (p.chartNo && p.chartNo.length >= 4) {
    const vars = new Set([p.chartNo, p.chartNo.replace(/^0+/, '')].filter(x => x.length >= 5));
    for (const c of vars) out = out.replace(new RegExp('(^|\\D)' + reEsc(c) + '(?!\\d)', 'gi'), '$1[已移除病歷號]');
  }
  /* Patient name */
  if (p.patientName && p.patientName.length >= 2) {
    out = out.replace(new RegExp(reEsc(p.patientName), 'g'), '[已移除姓名]');
  }
  /* Physician / staff names & badge numbers */
  for (const sn of (p.staffNames || [])) {
    if (sn && sn.length >= 2) out = out.replace(new RegExp(reEsc(sn), 'g'), '[醫師]');
  }
  out = out.replace(/\(#\d{3,6}\)/g, '(#已移除)');
  /* Generic ID/phone/ROC ID patterns */
  out = out.replace(/\b[A-Z][12]\d{8}\b/g, '[已移除證號]')
    .replace(/(^|\D)09\d{2}[\s\-]?\d{3}[\s\-]?\d{3}(?!\d)/g, '$1[已移除電話]')
    .replace(/(?:病歷號(?:碼)?|身分證(?:字號)?|MRN)\s*[:：]?\s*[A-Za-z0-9\-]+/gi, '[已移除號碼]');
  return out;
}

function parsedDigestText(p) {
  const lines = [
    '收治科別：' + (p.dept || '[待確認]') + (p.ward ? ' / 病房 ' + p.ward : '') + (p.admitTime ? ' / 入院時間 ' + p.admitTime : ''),
    '年齡性別：' + (p.age || '?') + (p.sex || '') + (p.ttas ? ' / TTAS ' + p.ttas : '') + (p.weightKg != null ? ' / BW ' + p.weightKg + ' kg' : ''),
    '主訴：' + (p.ccEn || p.ccZh || '[待確認]'),
    p.lkw ? '最後正常時間（LKW）：' + p.lkw : '',
    p.preMrs != null ? 'Pre-stroke mRS：' + p.preMrs : '',
    p.nihss != null ? 'NIHSS：' + p.nihss + (p.nihssItems.length ? ' (' + p.nihssItems.join(', ') + ')' : '') : '',
    fmtVitals(p.vitalsInitial) ? '檢傷生命徵象：' + fmtVitals(p.vitalsInitial) : '',
    fmtVitals(p.vitalsLatest) !== fmtVitals(p.vitalsInitial) && fmtVitals(p.vitalsLatest) ? '最新生命徵象：' + fmtVitals(p.vitalsLatest) : '',
    p.pmh.length ? '過去病史：' + p.pmh.join('；') : '',
    p.homeMeds.length ? '平時用藥：' + p.homeMeds.join('；') : '',
    p.allergy.length ? '過敏史：' + p.allergy.join('、') : '',
    p.socialHx ? '個人史／TOCC：' + p.socialHx : '',
    p.studiesReported.length ? '已有結果之檢查：' + p.studiesReported.join('；') : '',
    p.missingLabValues.length ? '已開立但未附數值之檢驗（嚴禁編造，須標 [待確認]）：' + p.missingLabValues.join('、') : '',
    p.medsSummary.length ? '急診已給／開立藥物整併：' + p.medsSummary.join('；') : '',
    p.conditionChanges && p.conditionChanges.length ? '病人病程狀況改變（依時間區分改善與新發／惡化）：\n' + p.conditionChanges.map(c => '- [' + (c.direction === 'improved' ? '改善' : '惡化/新變化') + ' ' + c.ts + ' ' + c.dept + '] ' + c.title + '（' + c.before + ' → ' + c.after + '）').join('\n') : '',
    p.recordConflicts && p.recordConflicts.length ? '跨紀錄矛盾與資料缺漏檢核（須核對並標 [待確認]，不可擅自編造）：\n' + p.recordConflicts.map(d => '- [' + d.title + '] ' + d.detail).join('\n') : '',
    p.timeline && p.timeline.length ? '跨科別時序病程（含目的分類）：\n' + p.timeline.map(t => '- [' + t.ts + ' | ' + t.dept + ' | ' + t.purposeLabel + '] ' + t.title + '：' + t.summary).join('\n') : ''
  ];
  return lines.filter(Boolean).join('\n');
}

function buildAdmissionOrganizePrompt(parsed, scrubbedRaw) {
  return [
    '你是醫院住院醫師的「病歷資料整理助理」。請將下列去識別化的急診／會診／醫囑原始資料，整理成結構化中文臨床摘要，包含：',
    '1. 核心問題與時間軸（區分不同科別與目的）',
    '2. 病人病程狀況改變（明確區分 ↑ 變好／改善 與 ↓ 變壞／新發異常）',
    '3. 跨紀錄矛盾與資料缺漏（未附報告數值的檢驗一律列為待確認，嚴禁編造）',
    '4. 已給藥物與處置整併',
    '',
    'Pass 1 初步結構化參考：',
    parsedDigestText(parsed),
    '',
    '去識別化原始資料：',
    String(scrubbedRaw || '').slice(0, 18000)
  ].join('\n');
}

function buildAdmissionPrompt(parsed, scrubbedRaw, extraNote = '', aiOrganized = '') {
  return [
    '你是醫院住院醫師的英文入院病歷助理（Admission Note）。請依據下列「Pass 1 結構化檢核摘要」' + (aiOrganized ? '、「AI 病歷資料整理摘要」' : '') + '與「去識別化急診原始資料」，撰寫一份標準 9 段式英文入院病歷。',
    '',
    '嚴格規則：',
    '1. 只能使用下方提供的事實，絕對不可編造檢驗數值、藥物劑量或未記載的病史。凡原文缺漏或僅見醫令未附結果者（如未附數值的抽血報告），必須寫 [待確認: 項目]。',
    '2. 檢傷生命徵象與體重（BW）必須全部列出且不可遺漏或改寫數值（例如 BP 已修正為 收縮壓/舒張壓）。',
    '3. Present Illness 採完整多段英文敘事（不限 300 字），依時間順序整合 LKW、急診經過、會診結論與病情變化（特別注意新發症狀如 easy choking）。',
    '4. 跨紀錄矛盾（例如跌倒病史或神經學檢查不一致）必須明確並陳並標註 [待確認]，不可擅自二選一抹除風險。',
    '5. ICD-10 採保守編碼，無臨床證據的帳務診斷碼（如無心衰竭證據的 I11.0）須標示 [待確認]。',
    '6. 嚴格輸出以下 9 個方括號標籤，不要加 Markdown 或額外前言：',
    '[ADMIT_INFO]\n[CC]\n[PI]\n[PMH]\n[ROS]\n[PE]\n[LAB_IMG]\n[ASSESSMENT]\n[PLAN]',
    '',
    '=== Pass 1 結構化檢核摘要（強制約束） ===',
    parsedDigestText(parsed),
    aiOrganized ? '\n=== AI 病歷資料整理摘要 ===\n' + aiOrganized : '',
    extraNote ? '\n醫師補充：' + extraNote : '',
    '',
    '=== 去識別化原始資料 ===',
    String(scrubbedRaw || '').slice(0, 18000)
  ].filter(Boolean).join('\n');
}

function buildAdmissionRevisePrompt(parsed, currentNote, instr) {
  return [
    '你是醫院住院醫師的英文入院病歷助理。請依醫師指示修訂這份 9 段式入院病歷，其他未點名段落維持原樣；嚴禁編造數值。',
    '輸出格式維持：[ADMIT_INFO] [CC] [PI] [PMH] [ROS] [PE] [LAB_IMG] [ASSESSMENT] [PLAN]',
    '',
    '醫師修改指示：' + instr,
    '',
    'Pass 1 結構化約束：\n' + parsedDigestText(parsed),
    '',
    '目前入院病歷：\n' + ADMIT_SECS.map(([k, tag]) => '[' + tag + ']\n' + (currentNote[k] || '')).join('\n')
  ].join('\n');
}

function fmtNowTs() {
  const d = new Date();
  return d.getFullYear() + '/' + pad2(d.getMonth() + 1) + '/' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

function composeSourceWithUpdates(rawText, updates) {
  const base = String(rawText || '').trim();
  const list = Array.isArray(updates) ? updates.filter(u => u && String(u.text || '').trim()) : [];
  if (!list.length) return base;
  const chunks = list.map(u => {
    const ts = String(u.ts || fmtNowTs());
    const dm = ts.match(/^(\d{4}\/\d{2}\/\d{2})\s+(\d{1,2}:\d{2})/);
    const dateLine = dm ? dm[1] : (new Date().getFullYear() + '/' + pad2(new Date().getMonth() + 1) + '/' + pad2(new Date().getDate()));
    const timeLine = dm ? pad2(dm[2].split(':')[0]) + ':' + dm[2].split(':')[1] : '00:00';
    return dateLine + '\n[' + timeLine + ']\n<Progress note>\n' + String(u.text).trim();
  });
  return base + '\n\n-------------------------\nProgress Note\n' + chunks.join('\n\n');
}

function buildAdmissionAugmentPrompt(parsed, currentNote, newInfo, updates = [], aiOrganized = '') {
  const upHist = (updates || []).filter(u => u && u.text).map(u => '- [' + (u.ts || '') + '] ' + String(u.text).trim()).join('\n');
  return [
    '你是醫院住院醫師的英文入院病歷助理。請以「目前 9 段式入院病歷」（含醫師已手動修改的內容）為基底，整合新資訊並重新生成完整 9 段式入院病歷。',
    '整合原則：',
    '1. 保留現有病歷中已確認且未受新資訊影響的內容與手動修訂。',
    '2. 將「本次新增臨床資訊」同步整合到所有受影響段落（[ADMIT_INFO] [CC] [PI] [PMH] [ROS] [PE] [LAB_IMG] [ASSESSMENT] [PLAN]）。',
    '3. 若新資訊含檢驗數值或影像報告，請填入 [LAB_IMG] 並移除該項原本的 [待確認]；嚴禁編造未提供的數值。',
    '4. 若新資訊為病程變化、治療反應或會診建議，請依時間順序寫入 [PI] 與 [PLAN]；若與原紀錄矛盾且未能確認，請並陳並標 [待確認]。',
    '5. 輸出格式嚴格維持：[ADMIT_INFO] [CC] [PI] [PMH] [ROS] [PE] [LAB_IMG] [ASSESSMENT] [PLAN]',
    '',
    '=== 本次新增臨床資訊 ===',
    String(newInfo || '').trim(),
    upHist ? '\n=== 歷次補充紀錄 ===\n' + upHist : '',
    '',
    '=== 目前 9 段式入院病歷（基底） ===',
    ADMIT_SECS.map(([k, tag]) => '[' + tag + ']\n' + (currentNote && currentNote[k] || '')).join('\n'),
    '',
    '=== Pass 1 更新後結構化檢核摘要 ===',
    parsedDigestText(parsed),
    aiOrganized ? '\n=== AI 病歷資料整理摘要 ===\n' + aiOrganized : ''
  ].filter(Boolean).join('\n');
}

function augmentMockAdmissionNote(parsed, currentNote, newInfo) {
  const base = currentNote ? Object.assign({}, currentNote) : buildMockAdmissionNote(parsed);
  const cleanedInfo = cleanHisFormNoise(String(newInfo || '').trim());
  const p = parsed || {};
  const ts = fmtNowTs();
  const compact = cleanedInfo.replace(/\s+/g, ' ').trim();
  const snippet = compact.length > 320 ? compact.slice(0, 320) + '…' : compact;

  /* 1. PI: append concise chronological update without overwriting manual edits */
  if (snippet) {
    base.pi = [String(base.pi || '').trim(), 'Clinical Update / Newly Integrated Information (' + ts + '): ' + snippet].filter(Boolean).join('\n\n');
  }

  /* 2. LAB_IMG: rebuild Reported Studies & Pending Labs from refreshed Pass 1 parsed state */
  const labLines = [];
  if (p.studiesReported && p.studiesReported.length) {
    labLines.push('Reported Studies:\n' + p.studiesReported.map(s => '- ' + s).join('\n'));
  }
  if (p.missingLabValues && p.missingLabValues.length) {
    labLines.push('Pending / Unattached Numeric Lab Results (DO NOT assume values):\n' + p.missingLabValues.map(l => '- ' + l + ': [待確認: numeric value not attached in source]').join('\n'));
  }
  const extraStudyLines = cleanedInfo.split('\n').map(l => l.trim()).filter(l => l.length <= 200 && /\b(?:mri|mra|ct|cta|echo|duplex|us|x-?ray|ekg|ecg|wbc|hgb|hb|plt|crea|creatinine|na|k|gpt|got|ast|alt|crp|troponin|lipase|glucose|hba1c|ldl|pt|aptt|inr)\b/i.test(l));
  if (extraStudyLines.length) {
    const joined = labLines.join('\n');
    const missingFromReported = extraStudyLines.filter(l => !joined.toLowerCase().includes(l.toLowerCase().slice(0, 18)));
    if (missingFromReported.length) {
      labLines.push('Newly Added Reports:\n' + missingFromReported.slice(0, 12).map(l => '- ' + l).join('\n'));
    }
  }
  if (labLines.length) base.lab = labLines.join('\n\n');

  /* 3. PMH / Med / Allergy if mentioned */
  if (/病史|past\s*history|pmh|高血壓|糖尿病|中風|用藥|平時服|過敏|allerg|nkda/i.test(cleanedInfo)) {
    base.pmh = [String(base.pmh || '').trim(), 'Additional Collateral History / Update: ' + snippet].filter(Boolean).join('\n');
  }

  /* 4. PE / Vitals if mentioned */
  const newV = extractVitalsFromChunk(cleanedInfo);
  if (Object.keys(newV).length || /\b(?:pe|muscle\s*power|nihss|gcs|pupil|crackles|rale|wheez|dysarthria|aphasia)\b|聽診|壓痛|肌力/i.test(cleanedInfo)) {
    const vStr = fmtVitals(newV);
    base.pe = [String(base.pe || '').trim(), 'Updated Examination / Vitals (' + ts + '): ' + (vStr ? vStr + ' — ' : '') + snippet].filter(Boolean).join('\n');
  }

  /* 5. Assessment if imaging/diagnosis/consult conclusion mentioned */
  if (/\b(?:infarction|hemorrhage|stroke|sepsis|pneumonia|fracture|mri|ct|diagnosis|impression|acute)\b|診斷|結論|會診/i.test(cleanedInfo)) {
    base.assess = [String(base.assess || '').trim(), '- Updated finding to integrate: ' + snippet].filter(Boolean).join('\n');
  }

  /* 6. Plan: preserve manual edits and add follow-up integration note */
  const planExtra = '   - Reconcile & act on newly integrated update: ' + snippet;
  if (String(base.plan || '').trim()) {
    base.plan = String(base.plan).trim() + '\n' + planExtra;
  } else {
    base.plan = '1. Updated Plan:\n' + planExtra;
  }

  /* Remove stale pending-lab lines in plan that are now resolved */
  if (p.missingLabValues && p.missingLabValues.length === 0) {
    base.plan = String(base.plan).replace(/^\s*-\s*Review unattached ED labs[^\n]*\n?/gim, '');
  }

  return base;
}

/* ---- SOAP Progress Note Engine ---- */
function buildProgressNotePrompt(admissionParsed, admissionNote, priorProgressNotes, cleanedNewInput) {
  const baseAssess = (admissionNote && admissionNote.assess) || (admissionParsed && (admissionParsed.hisImpressions || admissionParsed.edImp)) || '[待確認]';
  const basePlan = (admissionNote && admissionNote.plan) || (admissionParsed && admissionParsed.hisPlan) || '';
  const prior = (priorProgressNotes || []).slice(-2).map((pn, i) =>
    '[' + (pn.ts || 'Note ' + (i + 1)) + '] A: ' + String(pn.soap && pn.soap.a || '').replace(/\s+/g, ' ').slice(0, 180)
  ).join('\n');
  return [
    '你是醫院住院醫師的英文住院病程紀錄助理（Progress Note / SOAP）。',
    '請根據下方「入院病歷基準（Admission Note）」與「本次新增臨床資訊」，撰寫一則簡潔、精準的英文 SOAP 病程紀錄。',
    '嚴格規則：',
    '1. 嚴禁編造未提供的數值、檢查結果或藥物劑量；未確認者寫 [待確認]。',
    '2. 生命徵象、新檢驗數值與影像報告放進 [OBJECTIVE]；主觀症狀變化與病程經過放進 [SUBJECTIVE]；問題清單評估放進 [ASSESSMENT]；後續追蹤與處置放進 [PLAN]。',
    '3. 嚴格輸出以下 4 個標籤，不要加 Markdown 或額外前言：',
    '[SUBJECTIVE]\n[OBJECTIVE]\n[ASSESSMENT]\n[PLAN]',
    '',
    '=== 入院病歷基準摘要 ===',
    'CC: ' + ((admissionNote && admissionNote.cc) || (admissionParsed && admissionParsed.ccEn) || '[待確認]'),
    'Assessment:\n' + String(baseAssess).slice(0, 900),
    basePlan ? 'Initial Plan (excerpt):\n' + String(basePlan).slice(0, 700) : '',
    prior ? '\n=== 先前 Progress Notes 摘要 ===\n' + prior : '',
    '',
    '=== 本次新增臨床資訊 ===',
    String(cleanedNewInput || '').trim()
  ].filter(Boolean).join('\n');
}

function parseProgressNote(text) {
  const map = { SUBJECTIVE: 's', OBJECTIVE: 'o', ASSESSMENT: 'a', PLAN: 'p' };
  const out = {};
  let cur = null;
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const clean = raw.replace(/^\s*#+\s*/, '').replace(/\*\*/g, '');
    const m = clean.match(/^\s*\[\s*(SUBJECTIVE|OBJECTIVE|ASSESSMENT|PLAN)\s*\]\s*[:：]?\s*(.*)$/i);
    if (m) {
      cur = map[m[1].toUpperCase()];
      out[cur] = out[cur] || [];
      if (m[2].trim()) out[cur].push(m[2].trim());
      continue;
    }
    if (cur) out[cur].push(raw);
  }
  if (!Object.keys(out).length) return null;
  return {
    s: (out.s || []).join('\n').trim(),
    o: (out.o || []).join('\n').trim(),
    a: (out.a || []).join('\n').trim(),
    p: (out.p || []).join('\n').trim()
  };
}

function formatProgressNoteText(pn) {
  if (!pn) return '';
  const soap = pn.soap || pn;
  const header = pn.ts ? '=== PROGRESS NOTE (' + pn.ts + ') ===\n' : '=== PROGRESS NOTE ===\n';
  return header + PROGRESS_SECS.map(([k, tag]) => '[' + tag + ']\n' + String(soap[k] || '').trim()).join('\n\n');
}

function buildMockProgressNote(admissionParsed, admissionNote, rawInput) {
  const cleaned = cleanHisFormNoise(String(rawInput || '').trim());
  const lines = cleaned.split('\n').map(l => l.trim()).filter(Boolean);
  const vitals = Object.assign({}, extractVitalsFromChunk(cleaned), extractHisTableVitals(cleaned));
  const tabLabs = parseHisTabularLabs(cleaned).map(x => x.formatted);
  const inlineLabs = extractNumericLabs(cleaned);
  const labs = tabLabs.length ? tabLabs : inlineLabs;

  const sLines = [], oLines = [], aLines = [], pLines = [];
  let bucket = '';
  for (const l of lines) {
    if (/^(?:S|Subjective)\s*[:：]/i.test(l)) { bucket = 's'; sLines.push(l.replace(/^(?:S|Subjective)\s*[:：]\s*/i, '')); continue; }
    if (/^(?:O|Objective)\s*[:：]/i.test(l)) { bucket = 'o'; oLines.push(l.replace(/^(?:O|Objective)\s*[:：]\s*/i, '')); continue; }
    if (/^(?:A|Assessment)\s*[:：]/i.test(l)) { bucket = 'a'; aLines.push(l.replace(/^(?:A|Assessment)\s*[:：]\s*/i, '')); continue; }
    if (/^(?:P|Plan)\s*[:：]/i.test(l)) { bucket = 'p'; pLines.push(l.replace(/^(?:P|Plan)\s*[:：]\s*/i, '')); continue; }
    if (bucket === 's') sLines.push(l);
    else if (bucket === 'o') oLines.push(l);
    else if (bucket === 'a') aLines.push(l);
    else if (bucket === 'p') pLines.push(l);
    else {
      if (/\b(?:mri|mra|ct|cta|cxr|ekg|ecg|echo|duplex|us|culture)\b/i.test(l)) oLines.push(l);
      else if (/\b(?:add|start|hold|continue|keep|arrange|consult|monitor|follow\s*up|dc|d\/c|change|increase|decrease)\b|建議|調整|改用|停用|會診|追蹤|續開/i.test(l)) pLines.push(l);
      else if (/\b(?:improved|worsened|stable|denies|denied|complains?|pain|weakness|choking|fever|cough|dyspnea|dizzy)\b|改善|惡化|穩定|自訴|主訴|嗆咳|發燒|喘|無力/i.test(l)) sLines.push(l);
      else if (l.length <= 160 && !/\d{4}[-/]\d{2}[-/]\d{2}\t/.test(l)) oLines.push(l);
    }
  }

  const s = sLines.filter(Boolean).join('\n') || 'Patient reassessed during ward round [待確認: document interval subjective symptoms].';
  const oParts = [];
  if (fmtVitals(vitals)) oParts.push('Vital Signs: ' + fmtVitals(vitals));
  if (labs.length) oParts.push('Labs:\n' + labs.map(x => '- ' + x).join('\n'));
  const extraO = oLines.filter(Boolean).filter(x => !labs.some(lb => x.includes(lb.split(':')[0])));
  if (extraO.length) oParts.push(extraO.slice(0, 12).join('\n'));
  const o = oParts.join('\n') || '[待確認: interval physical exam / vital signs]';

  const baseAssess = (admissionNote && admissionNote.assess) || (admissionParsed && (admissionParsed.hisImpressions || admissionParsed.edImp)) || '';
  const aParts = [];
  if (aLines.length) aParts.push(aLines.join('\n'));
  if (baseAssess) {
    const firstLines = baseAssess.split('\n').map(x => x.trim()).filter(Boolean).slice(0, 4).join('\n');
    aParts.push('Active problems (per admission note):\n' + firstLines);
  }
  const a = aParts.join('\n\n') || '[待確認: clinical assessment]';

  const p = pLines.filter(Boolean).join('\n') || '- Continue current management and follow up pending studies / interval clinical status [待確認]';
  return { s, o, a, p };
}

function parseAdmissionNote(text) {
  const map = {};
  for (const [k, tag] of ADMIT_SECS) map[tag] = k;
  const out = {};
  let cur = null;
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const clean = raw.replace(/^\s*#+\s*/, '').replace(/\*\*/g, '');
    const m = clean.match(/^\s*\[\s*(ADMIT_INFO|CC|PI|PMH|ROS|PE|LAB_IMG|ASSESSMENT|PLAN)\s*\]\s*[:：]?\s*(.*)$/i);
    if (m) {
      cur = map[m[1].toUpperCase()];
      out[cur] = out[cur] || [];
      if (m[2].trim()) out[cur].push(m[2].trim());
      continue;
    }
    if (cur) out[cur].push(raw);
  }
  const hasAny = Object.keys(out).length >= 3;
  if (!hasAny) return null;
  const res = {};
  for (const [k] of ADMIT_SECS) res[k] = (out[k] || []).join('\n').trim();
  return res;
}

function formatAdmissionText(note) {
  if (!note) return '';
  return ADMIT_SECS
    .filter(([k]) => String(note[k] || '').trim())
    .map(([k, , label]) => '=== ' + label.replace(/（.*）/, '') + ' ===\n' + String(note[k]).trim())
    .join('\n\n');
}

function buildMockAdmissionNote(parsed, reviseInstr = '') {
  const p = parsed || {};
  const sexWord = p.sex === 'F' ? 'female' : (p.sex === 'M' ? 'male' : 'patient');
  const ageStr = p.age ? p.age + '-year-old ' : '';
  const hasStroke = /stroke|infarction|weakness|dysarthria/i.test((p.ccEn || '') + ' ' + (p.edImp || '') + ' ' + p.icdList.map(i => i.code).join(' '));
  const c = (p.consults && p.consults[0]) || null;

  const info = [
    'Department: ' + (p.dept || '[待確認]'),
    'Ward / Bed: ' + (p.ward || '[待確認]'),
    'Admission Date/Time: ' + (p.admitTime || '[待確認]'),
    'Source: ' + (p.isHisAdmission ? 'HIS Admission Note (form noise cleaned & structured)' : ('ED Summary, Progress Notes' + (c ? ', ' + (c.dept || 'Specialist') + ' Consultation' : '') + ' & Order Logs')),
    'Patient Profile: ' + ageStr + sexWord + (p.ttas ? ' | Triage TTAS ' + p.ttas : '') + (p.heightCm != null ? ' | BH ' + p.heightCm + ' cm' : '') + (p.weightKg != null ? ' | BW ' + p.weightKg + ' kg' : '') + (p.bmi != null ? ' | BMI ' + p.bmi : ''),
    ...((p.aacci != null || p.katzScore != null || p.mustScore != null) ? ['Scores: ' + [p.aacci != null ? 'AACCI ' + p.aacci : '', p.mustScore != null ? 'MUST ' + p.mustScore : '', p.katzScore != null ? 'Katz ADL ' + p.katzScore + '/6' : ''].filter(Boolean).join(' | ')] : []),
    ...(p.preMrs != null || p.lkw ? ['Baseline / LKW: ' + [p.preMrs != null ? 'Pre-stroke mRS ' + p.preMrs : '', p.lkw ? 'LKW ' + p.lkw : ''].filter(Boolean).join(' | ')] : [])
  ].join('\n');

  const cc = p.ccEn || p.ccZh || '[待確認]';

  const piParts = [];
  if (p.isHisAdmission && p.edPi) {
    piParts.push(p.edPi.trim());
  } else {
    piParts.push(
      'This ' + ageStr + sexWord + (p.pmh.length ? ' with a history of ' + p.pmh.join(', ') : '') +
      ' presented to the ED with ' + (p.ccEn || p.ccZh || '[待確認]') +
      (p.lkw ? ' (last known well: ' + p.lkw + ')' : '') + '.'
    );
    if (p.edPi) {
      piParts.push('Per ED summary: ' + p.edPi.replace(/^TOCC[^\n]*\n?/im, '').replace(/\n+/g, '; ').trim());
    }
  }
  if (p.discrepancies.some(d => d.title.includes('跌倒'))) {
    piParts.push('Note discrepancy: ED summary documented a fall without head injury, whereas the neurology consultation documented denial of recent falls [待確認: reconcile fall history].');
  }
  if (!p.isHisAdmission && p.timeline.length) {
    const courseItems = [];
    if (p.lkw) courseItems.push('onset/LKW ' + p.lkw);
    if (hasStroke && /CVA小组|CVA小組/.test(p.rawNormalized)) courseItems.push('CVA team activated in ED');
    if (c && c.dept) courseItems.push(c.dept + ' consulted' + (c.time ? ' (' + c.time + ')' : ''));
    if (p.medsSummary.length) courseItems.push('ED treatments included ' + p.medsSummary.slice(0, 3).join('; '));
    if (fmtVitals(p.vitalsLatest) !== fmtVitals(p.vitalsInitial) && fmtVitals(p.vitalsLatest)) {
      courseItems.push('reassessed vitals improved to ' + fmtVitals(p.vitalsLatest));
    }
    if (/easy\s*choking/i.test(p.rawNormalized)) {
      courseItems.push('subsequent ED progress note documented improvement in right-sided weakness but newly noted easy choking [待確認: formal swallowing reassessment]');
    }
    if (p.ward) courseItems.push('transferred/admitted to ' + p.ward);
    piParts.push('ED Course: ' + courseItems.join('; ') + '.');
  }
  if (p.conditionChanges && p.conditionChanges.length) {
    const imp = p.conditionChanges.filter(c => c.direction === 'improved').map(c => c.title + ' (' + c.before + ' -> ' + c.after + ')');
    const wor = p.conditionChanges.filter(c => c.direction === 'worsened').map(c => c.title + ' (' + c.after + ')');
    if (imp.length) piParts.push('Observed Improvements: ' + imp.join('; ') + '.');
    if (wor.length) piParts.push('New / Worsening Findings: ' + wor.join('; ') + ' [待確認: monitor & address in ward plan].');
  }
  if (reviseInstr) piParts.push('[Revised note per instruction: ' + reviseInstr + ']');
  const pi = piParts.join('\n\n');

  const pmh = [
    'Past Medical History: ' + (p.pmh.length ? p.pmh.join('; ') : '[待確認]') + (p.aacci != null ? ' (AACCI ' + p.aacci + ' points)' : ''),
    'Home Medications: ' + (p.homeMeds.length ? p.homeMeds.join('; ') : (p.isHisAdmission ? 'Nil (per admission form)' : '[待確認]')),
    'Allergies: ' + (p.allergy.length ? p.allergy.join(', ') : '[待確認]'),
    'Personal / Social History: ' + (p.socialHx || (p.katzScore != null ? 'Katz ADL ' + p.katzScore + '/6 (independent)' : '[待確認]'))
  ].join('\n');

  const ros = hasStroke
    ? [
        '- Neurological: positive for right-sided weakness and dysarthria; denied headache, numbness, or tinnitus' + (/easy\s*choking/i.test(p.rawNormalized) ? '; newly noted easy choking [待確認]' : ''),
        '- Constitutional / Infectious: no fever, no chills',
        '- Cardiopulmonary / GI: denied chest pain, chest tightness, nausea, or vomiting'
      ].join('\n')
    : '- Positive & pertinent negative symptoms per PI [待確認: complete full ROS on admission]';

  const peLines = [
    (p.isHisAdmission ? 'ED Arrival Vital Signs: ' : 'Initial Triage Vital Signs: ') + (fmtVitals(p.vitalsInitial) || '[待確認]') + (p.weightKg != null ? ' | BW ' + p.weightKg + ' kg' : ''),
    ...(fmtVitals(p.vitalsLatest) !== fmtVitals(p.vitalsInitial) && fmtVitals(p.vitalsLatest) ? [(p.isHisAdmission ? 'Ward Admission Vital Signs: ' : 'Latest ED Vital Signs: ') + fmtVitals(p.vitalsLatest)] : [])
  ];
  if (p.edPe && !p.isHisAdmission) {
    peLines.push('General / HEENT / Neck / Chest / Heart / Abdomen: ' + (/coarse\s*breathing\s*sound/i.test(p.rawNormalized) ? 'alert, E4V5M6; initial chest clear (later ED note: coarse breathing sound [待確認]); regular heartbeat without murmur; soft abdomen without tenderness; no pitting edema.' : 'per ED physical examination record.'));
  } else if (p.isHisAdmission) {
    peLines.push('General Physical Exam: per structured admission form (unselected radio options removed; pupils/reflexes & key positives preserved).');
  }
  if (p.hisNeuroExam) {
    peLines.push('', 'Neurological Examination:', p.hisNeuroExam);
  } else if (c && c.neuroExam) {
    peLines.push('', 'Neurological Examination (' + (c.dept || 'Consult') + (p.nihss != null ? ', NIHSS ' + p.nihss + (p.nihssItems.length ? ' [' + p.nihssItems.join(', ') + ']' : '') : '') + '):', c.neuroExam);
  }
  if (p.discrepancies.some(d => d.title.includes('神經學檢查'))) {
    peLines.push('[待確認: reconcile ED finger-to-nose abnormal finding vs admission/specialist exam showing no dysmetria]');
  }
  const pe = peLines.join('\n');

  const labLines = [];
  if (p.studiesReported.length) labLines.push('Reported Studies:\n' + p.studiesReported.map(s => '- ' + s).join('\n'));
  if (p.hisLabInterp) labLines.push('Interpretation: ' + p.hisLabInterp);
  if (p.missingLabValues.length) labLines.push('Pending / Unattached Numeric Lab Results (DO NOT assume values):\n' + p.missingLabValues.map(l => '- ' + l + ': [待確認: numeric value not attached in source]').join('\n'));
  if (!labLines.length) labLines.push('[待確認: attach lab and imaging results]');
  const lab = labLines.join('\n\n');

  const assessLines = [];
  if (p.hisImpressions) {
    assessLines.push(p.hisImpressions);
    if (p.hisReasoning) assessLines.push('', p.hisReasoning.replace(/\n{2,}/g, '\n'));
  } else if (c && c.impression) {
    assessLines.push(c.impression);
  } else if (p.edImp) {
    assessLines.push(p.edImp);
  }
  if (p.icdList.length) {
    assessLines.push('ICD-10 Reference:');
    for (const icd of p.icdList) {
      const flag = icd.code === 'I11.0' && p.discrepancies.some(d => d.title.includes('I11.0')) ? ' [待確認: no clinical HF documented]' : '';
      assessLines.push('- ' + icd.code + ' ' + icd.desc + flag);
    }
  }
  if (!assessLines.length) assessLines.push('[待確認: primary admission diagnosis]');
  const assess = assessLines.join('\n');

  let plan = '';
  if (p.hisPlan) {
    plan = p.hisPlan + (reviseInstr ? '\n\nRevision applied: ' + reviseInstr : '');
  } else {
    const planLines = [
      '1. Active / Acute Management:',
      ...(p.medsSummary.length ? p.medsSummary.map(m => '   - ' + m) : ['   - Continue acute supportive care [待確認]']),
      '2. Diagnostics & Follow-up:',
      ...(p.missingLabValues.length ? ['   - Review unattached ED labs (' + p.missingLabValues.join(', ') + ') [待確認]'] : []),
      ...(hasStroke ? ['   - Arrange stroke workup (brain MRI/MRA, carotid duplex, echocardiography, lipid/HbA1c panel) per neurology ward protocol [待確認]'] : ['   - Follow up pending diagnostic workup [待確認]']),
      '3. Monitoring & Safety Precautions:',
      '   - Serial vital signs and neurological monitoring',
      ...(/easy\s*choking/i.test(p.rawNormalized) ? ['   - Bedside swallowing screen / aspiration precaution given newly noted easy choking [待確認]'] : []),
      ...(hasStroke ? ['   - Monitor glycemic control (hold/review metformin if contrast study planned) and blood pressure targets'] : [])
    ];
    if (reviseInstr) planLines.push('4. Revision applied: ' + reviseInstr);
    plan = planLines.join('\n');
  }

  return { info, cc, pi, pmh, ros, pe, lab, assess, plan };
}

function auditAdmissionNote(parsed, note) {
  const warnings = [];
  if (!parsed || !note) return warnings;
  const fullPe = (note.info || '') + '\n' + (note.pe || '');
  const vi = parsed.vitalsInitial || {};
  const hasNum = (txt, x) => new RegExp('(^|[^0-9.])' + String(x).replace(/\./g, '\\.') + '(?![0-9])').test(txt);
  const missV = [];
  [['BT', vi.bt], ['HR', vi.hr], ['RR', vi.rr], ['SpO2', vi.spo2]].forEach(([k, v]) => {
    if (v != null && !hasNum(fullPe, v)) missV.push(k + ' ' + v);
  });
  if (vi.sbp != null && (!hasNum(fullPe, vi.sbp) || (vi.dbp != null && !hasNum(fullPe, vi.dbp)))) {
    missV.push('BP ' + vi.sbp + (vi.dbp != null ? '/' + vi.dbp : ''));
  }
  if (parsed.weightKg != null && !hasNum(fullPe, parsed.weightKg)) missV.push('BW ' + parsed.weightKg + ' kg');
  if (missV.length) warnings.push('入院病歷漏帶檢傷生命徵象／體重：' + missV.join('、'));

  if (/easy\s*choking/i.test(parsed.rawNormalized || '') && !/chok|dysphag|swallow/i.test((note.pi || '') + (note.ros || '') + (note.plan || ''))) {
    warnings.push('原文病程新出現 easy choking，但入院病歷未提及吞嚥嗆咳風險。');
  }

  if (parsed.numericLabsCount === 0 && parsed.missingLabValues.length > 0) {
    const labText = String(note.lab || '');
    const fab = labText.split('\n').filter(l => !/待確認/.test(l) && /\b(?:WBC|HGB|PLT|CREA|Creatinine|Na|K|GPT|ALT|PT|aPTT)\s*[:=]\s*\d/i.test(l));
    if (fab.length) warnings.push('疑似幻覺數值：原文未附抽血數值，但 [LAB_IMG] 出現未標 [待確認] 的檢驗數字（' + fab[0].trim().slice(0, 40) + '）。');
  }

  const vague = String(note.plan || '').split('\n').filter(l => /^\s*(?:[-•*]|\d+\.)?\s*(?:evaluate|further\s+work-?up)\s*$/i.test(l)).length;
  if (vague) warnings.push('Plan 有過於空泛的項目（evaluate / further work-up），請具體化處置。');

  return warnings;
}

/* ---- Interactive #admit UI state & mount ---- */
const state = {
  filename: '',
  rawText: '',
  inputText: '',
  pasteModeOverride: '',
  alsoUpdateAdmission: false,
  extraNote: '',
  augmentInput: '',
  updates: [],
  parsed: null,
  aiOrganized: '',
  aiOrganizedModel: '',
  organizing: false,
  note: null,
  noteModel: '',
  prevNote: null,
  prevSnapshot: null,
  prevWorkspace: null,
  progressNotes: [],
  outTab: 'admission',
  running: false,
  streamText: '',
  err: '',
  ctl: null,
  sourcePatientId: null,
  copyConfirmAt: 0,
  tlMode: 'time'
};

const SAMPLE_PROGRESS_TEXT = [
  'S: Patient feels right upper/lower limb weakness slightly improved since admission; mild dysarthria persists. No choking today, no fever or headache.',
  'O: BT 36.4, BP 138/78 mmHg, HR 72, RR 16, SpO2 97%, GCS E4V5M6. Muscle power RU/RL 4+/5, LU/LL 5/5.',
  'Labs: HbA1c: 9.2%, LDL: 128 mg/dL, Triglyceride: 165 mg/dL',
  'Brain MRI: acute lacunar infarction at left corona radiata / pons; no hemorrhagic transformation.',
  'P: Continue Aspirin + Clopidogrel, start high-intensity statin, optimize glycemic control, keep rehab consult within 72h.'
].join('\n');

function getEffectivePasteMode() {
  const cls = classifyClinicalPaste(state.inputText, !!state.note);
  if (state.pasteModeOverride === 'admission' || state.pasteModeOverride === 'progress') {
    return { mode: state.pasteModeOverride, cls };
  }
  return { mode: cls.kind, cls };
}

function loadRawForAdmission(text, filename = '') {
  state.inputText = String(text || '');
  state.rawText = state.inputText;
  state.filename = filename || '';
  state.pasteModeOverride = '';
  state.err = '';
  state.outTab = 'admission';
  if (state.inputText.trim()) {
    state.parsed = parseAdmissionSource(state.inputText, state.filename);
  } else {
    state.parsed = null;
  }
}

function loadFromPatient(p) {
  if (!p) return;
  const lines = [
    (p.shiftKey ? p.shiftKey.replace('_', ' ') + ' ' : '') + '看板病人轉寫入院病歷',
    '病歷號：' + (p.chartNo || ''),
    p.name ? '姓名：' + p.name : '',
    '年齡：' + (p.age || '') + ' 性別：' + (p.sex || '') + (p.ttas ? ' 檢傷：' + p.ttas : ''),
    '主訴：' + (p.complaint || '')
  ];
  if (p.vitals) {
    const v = p.vitals;
    lines.push('Vital Signs: ' + [
      v.bt != null ? 'BT:' + v.bt : '',
      v.hr != null ? 'HR:' + v.hr : '',
      v.rr != null ? 'RR:' + v.rr : '',
      v.sbp != null ? 'BP:' + v.sbp + (v.dbp != null ? '/' + v.dbp : '') : '',
      v.spo2 != null ? 'SpO2:' + v.spo2 + '%' : '',
      v.gcsText || (v.gcs != null ? 'GCS ' + v.gcs : '')
    ].filter(Boolean).join(' '));
  }
  if (p.chart) {
    lines.push('', '◎Chief Complaint:\n' + (p.chart.cc || ''));
    lines.push('◎Present Illness:\n' + (p.chart.pi || ''));
    lines.push('◎Past History:\n' + (p.chart.ph || ''));
    lines.push('◎Allergy History:\n' + (p.chart.allergy || ''));
    lines.push('◎Physical Examination:\n' + (p.chart.pe || ''));
    if (p.chart.plan) lines.push('◎Plan(s):\n' + p.chart.plan);
    if (p.chart.icd) lines.push('◎Impression:\n' + p.chart.icd);
  }
  if ((p.notes || []).length) {
    lines.push('', '----------------------', 'Progress Note');
    p.notes.forEach(n => lines.push('[' + (n.time || '00:00') + ']\n' + (n.text || n.raw || '')));
  }
  if ((p.orders || []).length) {
    lines.push('', '-------------------------');
    p.orders.forEach(o => lines.push('01/01 00:00\n' + o.name + (o.result ? ' ' + o.result : '')));
  }
  state.filename = (p.dispo && p.dispo.detail ? p.dispo.detail : '') + (p.chartNo || '') + '.txt';
  state.rawText = lines.filter(x => x !== undefined).join('\n');
  state.inputText = state.rawText;
  state.pasteModeOverride = '';
  state.updates = Array.isArray(p.admissionUpdates) ? p.admissionUpdates.slice() : [];
  state.progressNotes = Array.isArray(p.progressNotes) ? p.progressNotes.slice() : [];
  state.augmentInput = '';
  state.prevSnapshot = null;
  state.parsed = parseAdmissionSource(composeSourceWithUpdates(state.rawText, state.updates), state.filename);
  state.note = p.admissionNote || null;
  state.outTab = 'admission';
  state.sourcePatientId = p.id;
  state.err = '';
}

function buildMaskNo(no, masked) {
  const s = String(no || '');
  return masked && s.length > 3 ? '…' + s.slice(-3) : s;
}

let activeCtx = null;
let activeEl = null;

function renderTimelineItem(e) {
  const isSpec = /專科會診/.test(e.dept || '');
  const chBadges = (e.changeBadges || []).map(b =>
    '<span class="adm-badge ' + (b.direction === 'improved' ? 'b-up' : 'b-down') + '">' +
    (b.direction === 'improved' ? '↑ 改善' : '↓ 新變化') + '</span>'
  ).join('');
  return '<div class="adm-tl-item">' +
    '<div class="adm-tl-meta">' +
      '<span class="mono tiny">' + escHtml(e.ts) + '</span>' +
      '<span class="adm-badge b-dept' + (isSpec ? ' spec' : '') + '">' + escHtml(e.dept || '') + '</span>' +
      '<span class="adm-badge b-purp">' + escHtml(e.purposeLabel || '') + '</span>' +
      chBadges +
    '</div>' +
    '<div class="adm-tl-title">' + escHtml(e.title || '') + '</div>' +
    '<div class="adm-tl-sum">' + escHtml(e.summary || '') + '</div>' +
    (e.raw ? '<details class="adm-raw-det"><summary>查看原文</summary><pre>' + escHtml(e.raw) + '</pre></details>' : '') +
  '</div>';
}

function renderTimelineContent(p) {
  if (!p || !(p.timeline || []).length) {
    return '<p class="tiny muted" style="margin:0">未偵測到時序病程紀錄。</p>';
  }
  if (state.tlMode === 'purpose') {
    return (p.timelineByPurpose || []).map(g =>
      '<div class="adm-tl-group"><div class="adm-tl-gh">' + escHtml(g.label) + ' <span class="muted">(' + g.items.length + ')</span></div>' +
      g.items.map(renderTimelineItem).join('') + '</div>'
    ).join('');
  }
  if (state.tlMode === 'dept') {
    return (p.timelineByDept || []).map(g =>
      '<div class="adm-tl-group"><div class="adm-tl-gh">' + escHtml(g.dept) + ' <span class="muted">(' + g.items.length + ')</span></div>' +
      g.items.map(renderTimelineItem).join('') + '</div>'
    ).join('');
  }
  return p.timeline.map(renderTimelineItem).join('');
}

function renderAdmitUI() {
  if (!activeEl || !activeCtx) return;
  const masked = !!(activeCtx.getMask && activeCtx.getMask());
  const p = state.parsed;
  const warnings = p && state.note ? auditAdmissionNote(p, state.note) : [];
  const pendingCount = state.note ? (formatAdmissionText(state.note).match(/\[待確認/g) || []).length : 0;
  const { mode: effMode, cls: pasteCls } = getEffectivePasteMode();
  const hasInput = !!String(state.inputText || '').trim();
  const augCls = state.augmentInput.trim() ? classifyClinicalPaste(state.augmentInput, !!state.note) : null;

  let digestHtml = '<p class="tiny muted" style="margin:0">貼上純文字或上傳 .txt 檔後，會先執行 <b>Pass 1 確定性解析</b>（不經 AI），自動校正民國年、反轉血壓格式、整併藥物，並區分「病程狀況改變」、「紀錄矛盾」與「跨科時序病程」。</p>';
  if (p) {
    const chgs = p.conditionChanges || [];
    const upN = chgs.filter(c => c.direction === 'improved').length;
    const downN = chgs.filter(c => c.direction === 'worsened').length;
    const chgHtml = chgs.length
      ? chgs.map(c =>
          '<div class="adm-chg ' + (c.direction === 'improved' ? 'up' : 'down') + '">' +
            '<div class="adm-chg-top">' +
              '<span class="adm-badge ' + (c.direction === 'improved' ? 'b-up' : 'b-down') + '">' + (c.direction === 'improved' ? '↑ 變好／改善' : '↓ 變壞／新發異常') + '</span>' +
              '<span class="mono tiny">' + escHtml(c.ts) + '</span>' +
              '<span class="tiny">' + escHtml(c.dept || '') + '</span>' +
            '</div>' +
            '<b>' + escHtml(c.title) + '</b>' +
            '<div class="tiny" style="margin-top:2px">' + escHtml(c.before + ' → ' + c.after) + '</div>' +
            '<div class="tiny muted">' + escHtml(c.detail) + '</div>' +
          '</div>'
        ).join('')
      : '<p class="small muted" style="margin:0">目前資料未偵測到明顯的跨時間生命徵象或症狀改變。</p>';

    const confs = p.recordConflicts || [];
    const confHtml = confs.length
      ? confs.map(d => {
          const kindLabel = d.kind === 'coding' ? '診斷碼待確認' : (d.kind === 'missing_data' ? '資料缺漏防幻覺' : '紀錄矛盾');
          return '<div class="adm-warn' + (d.level === 'red' ? ' bad' : '') + '">' +
            '<div class="adm-chg-top"><span class="adm-badge b-conflict">' + escHtml(kindLabel) + '</span><b>' + escHtml(d.title) + '</b></div>' +
            '<div>' + escHtml(d.detail) + '</div>' +
          '</div>';
        }).join('')
      : '<p class="small t-green" style="margin:0">未偵測到跨紀錄矛盾或資料缺漏。</p>';

    const tlTabs = '<div class="adm-tl-tabs" role="tablist" aria-label="時序病程檢視方式">' +
      [['time', '時間軸全覽'], ['purpose', '依目的分類'], ['dept', '依科別分類']].map(([k, lb]) =>
        '<button type="button" class="chip sm" data-adm-tlmode="' + k + '" aria-pressed="' + (state.tlMode === k) + '">' + lb + '</button>'
      ).join('') +
    '</div>';

    digestHtml =
      '<div class="adm-kv">' +
        '<div><span>病歷號</span><b class="mono">' + escHtml(buildMaskNo(p.chartNo, masked) || '未偵測') + '</b></div>' +
        '<div><span>科別 / 病房</span><b>' + escHtml([p.dept || '未偵測', p.ward].filter(Boolean).join(' · ')) + '</b></div>' +
        '<div><span>年齡性別</span><b>' + escHtml((p.age || '?') + (p.sex || '') + (p.ttas ? ' · 檢傷 ' + p.ttas : '') + (p.weightKg != null ? ' · ' + p.weightKg + ' kg' : '')) + '</b></div>' +
        '<div><span>LKW / NIHSS</span><b>' + escHtml([p.lkw || '未記載', p.nihss != null ? 'NIHSS ' + p.nihss : '', p.preMrs != null ? 'mRS ' + p.preMrs : ''].filter(Boolean).join(' · ')) + '</b></div>' +
      '</div>' +
      (fmtVitals(p.vitalsInitial) ? '<div class="adm-sub"><b>檢傷生命徵象（已校正收縮/舒張壓）：</b>' + escHtml(fmtVitals(p.vitalsInitial)) + '</div>' : '') +
      (fmtVitals(p.vitalsLatest) !== fmtVitals(p.vitalsInitial) && fmtVitals(p.vitalsLatest) ? '<div class="adm-sub"><b>最新複測生命徵象：</b>' + escHtml(fmtVitals(p.vitalsLatest)) + '</div>' : '') +
      (p.studiesReported.length ? '<div class="adm-sub"><b>已有報告：</b>' + escHtml(p.studiesReported.slice(0, 6).join('；')) + '</div>' : '') +
      (p.medsSummary.length ? '<div class="adm-sub"><b>藥物整併（' + p.medsSummary.length + ' 項）：</b>' + escHtml(p.medsSummary.join('；')) + '</div>' : '') +
      '<div class="blk" style="margin-top:10px"><h3>病人病程狀況改變（改善 ' + upN + ' · 新變化／惡化 ' + downN + '）</h3>' + chgHtml + '</div>' +
      '<div class="blk" style="margin-top:10px"><h3>跨紀錄矛盾與資料缺漏檢核（' + confs.length + '）</h3>' + confHtml + '</div>' +
      '<div class="blk" style="margin-top:10px"><div class="blk-h"><h3>跨科別時序病程整理（' + (p.timeline || []).length + ' 筆）</h3></div>' + tlTabs +
        '<div class="adm-tl" id="adm-tl-box">' + renderTimelineContent(p) + '</div>' +
      '</div>';
  }

  let outputHtml = '';
  if (state.running) {
    outputHtml = '<pre class="stream" id="adm-stream">' + escHtml(state.streamText || '正在串流產生 9 段式英文入院病歷…') + '</pre>' +
      '<div class="row2" style="margin-top:8px"><button class="btn sm" id="adm-stop" type="button">停止</button></div>';
  } else if (state.note) {
    const auditHtml = warnings.length
      ? '<div class="blk" style="margin-top:0"><h3>Pass 2 確定性檢核警示</h3>' + warnings.map(w => '<p class="warn" style="margin:0 0 4px">' + escHtml(w) + '</p>').join('') + '</div>'
      : '<p class="small t-green" style="margin:0 0 8px">Pass 2 檢核通過：檢傷生命徵象與體重已帶入、無未標記之疑似幻覺抽血數值。</p>';

    const secsHtml = ADMIT_SECS.map(([k, , label], idx) =>
      '<div class="sec' + (idx === 0 ? ' first' : '') + '">' +
        '<div class="sec-h"><span class="k">' + escHtml(label) + '</span><span class="sp"></span>' +
        '<button class="btn ghost sm" type="button" data-adm-copy="' + k + '">複製本段</button></div>' +
        '<textarea class="cta" data-adm-sec="' + k + '" rows="2" aria-label="' + escHtml(label) + '">' + escHtml(state.note[k] || '') + '</textarea>' +
      '</div>'
    ).join('');

    const missingHint = p && (p.missingLabValues || []).length
      ? '<p class="tiny muted" style="margin:0">待補檢驗數值：' + escHtml(p.missingLabValues.join('、')) + '（貼上報告後重新生成可自動填入並解除 [待確認]）</p>'
      : '';
    const augLogHtml = state.updates.length
      ? '<details class="regen-log"><summary>已整合 ' + state.updates.length + ' 筆補充新資訊</summary><ul>' + state.updates.map(u => '<li><span class="mono muted">' + escHtml(u.ts || '') + '</span> ' + escHtml(u.text) + '</li>').join('') + '</ul></details>'
      : '';

    const augWarnHtml = augCls && augCls.subKind === 'his_admission_note'
      ? '<div class="adm-warn" style="margin:0"><b>偵測到這是一份完整的 HIS 入院病歷</b>（非單純補充更新），若直接整合會混淆內容。<div style="margin-top:6px"><button type="button" class="btn primary sm" id="adm-aug-promote">改為建立新的 Admission Note</button></div></div>'
      : '';
    outputHtml = auditHtml +
      (pendingCount ? '<p class="tiny muted" style="margin:0 0 6px">目前尚有 <b>' + pendingCount + '</b> 處 <code>[待確認]</code> 標記，全部複製時會二次提醒。</p>' : '') +
      secsHtml +
      '<div class="regen-box" id="adm-aug-box"><h3>補充短資訊並重新生成 Admission Note（以現有 9 段為基底）</h3>' +
        missingHint + augWarnHtml +
        '<textarea class="ta" id="adm-aug-in" rows="3" placeholder="貼上單項新檢驗數值（如 WBC、Creatinine）、新影像報告（如 Brain MRI）或家屬補充病史；若要貼完整查房／新病程，建議在左側貼上並選「新增 Progress Note (SOAP)」。">' + escHtml(state.augmentInput || '') + '</textarea>' +
        '<div class="row2">' +
          '<button class="btn primary sm" id="adm-aug-btn" type="button">AI 整合新資訊重新生成</button>' +
          '<button class="btn sm" id="adm-aug-off-btn" type="button">離線整合重新生成</button>' +
        '</div>' +
        augLogHtml +
      '</div>' +
      '<div class="blk"><h3>請 AI 修訂這份入院病歷</h3>' +
        '<div class="addrow"><input class="in" id="adm-rev-in" placeholder="例：Plan 補上復健科會診與 NPO 評估" enterkeyhint="send">' +
        '<button class="btn sm" id="adm-rev-btn" type="button">修訂</button></div>' +
        ((state.prevNote || state.prevWorkspace) ? '<div class="row2" style="margin-top:6px"><button class="btn ghost sm" id="adm-undo-btn" type="button" style="flex:0 0 auto">復原上一版</button></div>' : '') +
      '</div>';
  } else {
    outputHtml = '<p class="small muted" style="margin:0">貼上任何急診彙整或 HIS 入院病歷後，系統會自動判斷並提供「建立新的 Admission Note」或「新增 Progress Note (SOAP)」。未設定 API Key 時可直接按「結構化匯入／離線草稿」。</p>';
  }

  let progressHtml = '';
  if (state.running && state.outTab === 'progress') {
    progressHtml = '<pre class="stream" id="adm-stream">' + escHtml(state.streamText || '正在產生 SOAP Progress Note…') + '</pre>' +
      '<div class="row2" style="margin-top:8px"><button class="btn sm" id="adm-stop" type="button">停止</button></div>';
  } else if (state.progressNotes.length) {
    progressHtml = state.progressNotes.slice().reverse().map((pn, revIdx) => {
      const idx = state.progressNotes.length - 1 - revIdx;
      const soap = pn.soap || {};
      return '<div class="adm-pn-card" style="border:1px solid var(--line-strong);border-radius:10px;padding:10px 12px;margin-bottom:10px;background:var(--bg)">' +
        '<div class="card-h" style="margin-bottom:6px"><b>Progress Note #' + (idx + 1) + '</b><span class="mono tiny muted">' + escHtml(pn.ts || '') + '</span>' + (pn.model ? '<span class="sub">' + escHtml(pn.model) + '</span>' : '') + '<span class="sp"></span>' +
          '<button class="btn sm" type="button" data-adm-pn-copy="' + idx + '">複製 SOAP</button>' +
          '<button class="x" type="button" data-adm-pn-del="' + idx + '" aria-label="刪除此筆 Progress Note">✕</button>' +
        '</div>' +
        PROGRESS_SECS.map(([k, , label]) =>
          '<div class="sec" style="padding:4px 0"><div class="sec-h" style="min-height:28px"><span class="k">' + escHtml(label) + '</span></div>' +
          '<textarea class="cta" data-adm-pn-idx="' + idx + '" data-adm-pn-sec="' + k + '" rows="2">' + escHtml(soap[k] || '') + '</textarea></div>'
        ).join('') +
      '</div>';
    }).join('');
  } else {
    progressHtml = '<p class="small muted" style="margin:0">尚未建立 Progress Note。在左側貼上查房變化、新檢驗或影像報告，系統會自動辨識並提示「新增 Progress Note (SOAP)」。</p>';
  }

  const intentBarHtml = hasInput ? (
    '<div class="regen-box" id="adm-intent-bar" style="margin-top:10px">' +
      '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">' +
        '<span class="adm-badge ' + (effMode === 'admission' ? 'b-dept spec' : 'b-up') + '">建議：' + escHtml(pasteCls.label) + '</span>' +
        (pasteCls.noiseLinesRemoved > 10 ? '<span class="tag amber">自動過濾 ' + pasteCls.noiseLinesRemoved + ' 行表單雜訊</span>' : '') +
      '</div>' +
      '<p class="tiny muted" style="margin:0">' + escHtml(pasteCls.reason) + '</p>' +
      '<div class="seg" role="group" aria-label="處理方式">' +
        '<button type="button" data-adm-mode="admission" aria-pressed="' + (effMode === 'admission') + '">建立新的 Admission Note</button>' +
        '<button type="button" data-adm-mode="progress" aria-pressed="' + (effMode === 'progress') + '">新增 Progress Note (SOAP)</button>' +
      '</div>' +
      (effMode === 'progress'
        ? '<label class="tiny muted" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer"><input type="checkbox" id="adm-also-upd"' + (state.alsoUpdateAdmission ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--accent)">同時將此筆新資訊整合更新至原 Admission Note</label>'
        : '') +
      '<div class="row2">' +
        (effMode === 'admission'
          ? '<button class="btn primary" id="adm-gen-btn" type="button"' + (state.running || state.organizing ? ' disabled' : '') + '>' + (state.note ? 'AI 建立新的 Admission Note' : 'AI 建立 Admission Note') + '</button>' +
            '<button class="btn" id="adm-offline-btn" type="button"' + (state.running || state.organizing ? ' disabled' : '') + '>結構化匯入／離線草稿</button>' +
            '<button class="btn" id="adm-org-btn" type="button"' + (state.running || state.organizing ? ' disabled' : '') + '>' + (state.organizing ? 'AI 整理中…' : 'AI 整理摘要') + '</button>'
          : '<button class="btn primary" id="adm-pn-ai-btn" type="button"' + (state.running || state.organizing ? ' disabled' : '') + '>AI 新增 Progress Note (SOAP)</button>' +
            '<button class="btn" id="adm-pn-off-btn" type="button"' + (state.running || state.organizing ? ' disabled' : '') + '>離線產生 Progress Note</button>') +
        '<button class="btn ghost sm" id="adm-parse-btn" type="button" style="flex:0 0 auto">僅更新 Pass 1</button>' +
      '</div>' +
    '</div>'
  ) : '';

  activeEl.innerHTML =
    '<div class="page-h"><h1>入院／病程產生器</h1><span class="sub">智慧辨識 Admission Note 或 Progress Note，自動過濾 Web-HIS 表單雜訊</span></div>' +
    '<div class="adm-cols">' +
      '<div class="adm-col">' +
        '<section class="card">' +
          '<div class="card-h"><h2>1. 貼上或上傳臨床資料</h2><span class="sp"></span>' +
            '<button class="btn sm" id="adm-load-sample" type="button">急診轉住院範本</button>' +
            '<button class="btn sm" id="adm-load-pn-sample" type="button">Progress Note 範本</button>' +
            '<button class="btn ghost sm" id="adm-clear-input" type="button">清空輸入</button>' +
            '<button class="btn ghost sm" id="adm-clear" type="button">全部重置</button></div>' +
          '<div class="adm-drop" id="adm-drop">' +
            '<input type="file" id="adm-file" accept=".txt,.md,.log,.csv,text/plain" hidden>' +
            '<div><b>拖放文字檔至此</b>，或 <button class="btn sm" id="adm-pick" type="button">選擇 .txt 檔案</button></div>' +
            '<span class="tiny muted" id="adm-fname">' + escHtml(state.filename ? '目前來源：' + state.filename + '（' + state.inputText.length + ' 字元）' : '支援 UTF-8 / Big5 · 可直接整份貼上 Web-HIS 入院病歷或查房 SOAP') + '</span>' +
          '</div>' +
          '<label class="field" style="margin-top:10px"><span>純文字內容（貼上後會自動判斷建立 Admission Note 或新增 Progress Note）</span>' +
            '<textarea class="ta mono" id="adm-raw" rows="8" style="font-size:12px" placeholder="直接貼上 Web-HIS 整份 Admission Note、急診轉住院文字，或新出爐的檢驗／影像／查房紀錄...">' + escHtml(state.inputText) + '</textarea></label>' +
          '<div data-ai-role-bar="admit" style="margin-top:10px"></div>' +
          intentBarHtml +
          (state.err ? '<p class="err" style="margin:8px 0 0">' + escHtml(state.err) + '</p>' : '') +
        '</section>' +
        (state.organizing || state.aiOrganized
          ? '<section class="card"><div class="card-h"><h2>AI 病歷資料整理摘要</h2>' + (state.aiOrganizedModel ? '<span class="sub">模型：' + escHtml(state.aiOrganizedModel) + '</span>' : '') + '</div><pre class="stream" id="adm-org-out">' + escHtml(state.aiOrganized || '整理中…') + '</pre></section>'
          : '') +
        '<section class="card"><div class="card-h"><h2>2. Pass 1 結構化解析摘要</h2><span class="sub">確定性規則，送 AI 前先鎖定事實</span></div>' + digestHtml + '</section>' +
      '</div>' +
      '<div class="adm-col">' +
        '<section class="card" id="adm-out-card">' +
          '<div class="card-h">' +
            '<div class="seg" role="tablist" aria-label="輸出切換">' +
              '<button type="button" data-adm-outtab="admission" aria-pressed="' + (state.outTab !== 'progress') + '">Admission Note' + (state.note ? ' ✓' : '') + '</button>' +
              '<button type="button" data-adm-outtab="progress" aria-pressed="' + (state.outTab === 'progress') + '">Progress Notes (' + state.progressNotes.length + ')</button>' +
            '</div>' +
            (state.outTab !== 'progress' && state.noteModel ? '<span class="sub">模型：' + escHtml(state.noteModel) + '</span>' : '') +
            '<span class="sp"></span>' +
            ((state.note || state.progressNotes.length) && !state.running
              ? '<button class="btn sm" id="adm-sync-btn" type="button">同步至看板</button>' +
                (state.outTab !== 'progress' && state.note ? '<button class="btn sm" id="adm-dl-btn" type="button">下載 .txt</button><button class="btn primary sm" id="adm-copy-all" type="button">全部複製</button>' : '')
              : '') +
          '</div>' +
          (state.outTab === 'progress' ? progressHtml : outputHtml) +
        '</section>' +
      '</div>' +
    '</div>';

  activeEl.querySelectorAll('textarea.cta').forEach(t => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; });
  wireAdmitEvents();
}

function parseNow(showToast) {
  const src = state.inputText.trim() || state.rawText.trim();
  if (!src) { state.parsed = null; return; }
  state.rawText = src;
  state.parsed = parseAdmissionSource(composeSourceWithUpdates(state.rawText, state.updates), state.filename);
  if (showToast && activeCtx) {
    activeCtx.toast('已解析：' + (state.parsed.chartNo || (state.parsed.isHisAdmission ? 'HIS 入院病歷' : '未偵測病歷號')) + ' · 檢驗 ' + (state.parsed.numericLabsCount || 0) + ' 項 · 狀況改變 ' + (state.parsed.conditionChanges || []).length + ' · 紀錄矛盾 ' + (state.parsed.recordConflicts || []).length);
  }
}

async function handleFile(file) {
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    const txt = decodeUploadedBuffer(buf);
    state.inputText = txt;
    state.filename = file.name || 'upload.txt';
    state.pasteModeOverride = '';
    state.err = '';
    const cls = classifyClinicalPaste(txt, !!state.note);
    if (cls.kind === 'admission') {
      state.rawText = txt;
      state.parsed = parseAdmissionSource(txt, state.filename);
    }
    if (activeCtx) activeCtx.toast('已讀入檔案：建議「' + cls.label + '」', 3000);
    renderAdmitUI();
  } catch (e) {
    state.err = '讀取檔案失敗：' + (e.message || e);
    renderAdmitUI();
  }
}

const SYNTHETIC_ED_STROKE_SAMPLE = `2026/12/28 急診醫學科 林示範
◎Chief Complaint:
Sudden-onset right-sided weakness and slurred speech
◎Present Illness:
This 73-year-old male with underlying HTN and T2DM had fallen down without head injury before arrival. Symptom onset was 民國115年12月26日22時00分.
TOCC: no fever, no cough.
◎Past History:
HTN
T2DM
◎Allergy History:
No Known Allergies
◎Physical Examination:
Vital signs: BT: 36.5 HR: 73 RR: 16 BP: 215/94 SpO2: 95% GCS E4V5M6
Breathing sound :
Normal(+) Crackles(-)
Sensory impairment :
Present
Finger to nose test :
Abnormal
◎Impression:
Suspected acute ischemic stroke
I63.9 Cerebral infarction, unspecified
I11.0 Hypertensive heart disease with heart failure
-------------------------
Progress Note
2026/12/27
[14:30]
#P#檢傷
檢傷級數: 2
體重: 70 kg
主訴: 右側肢體無力、講話不清
舒張壓/收縮壓 :94/215mmHg
BT: 36.5 HR: 73 RR: 16 SpO2: 95% E4V5M6
(緊急血液)CBC+DC
(緊急生化)Creatinine
(緊急生化)Na
(緊急生化)K
(緊急生化)GPT
Prothrombin time (PT) / aPTT
Finger stick glucose
Brain CT (non-contrast)
Chest PA
EKG
0.9% Normal Saline 500 mL IVD
[15:10]
Brain CT: No intracranial hemorrhage. Suspected chronic small vessel change.
CXR: No active lung lesion.
EKG: Normal sinus rhythm.
啟動CVA小組
115-12-27 15:42 急診會診(30分鐘) 照會 神經內科 陳示範醫師
[16:16]
115-12-27 16:16 開立住院許可證 收治神經內科陳示範醫師。
transfer to obn
Bokey EM 100mg 3 Cap PO STAT
Colton 75mg 4 Tab PO STAT
Famotidine 20mg 1 Tab PO BID
[17:10]
Neuro consultation completed.
[Impression] Minor ischemic stroke, suspected left subcortical infarction
Bokey EM 100mg 1 Cap PO QDAC
Colton 75mg 1 Tab PO QD
Forxiga 10mg 1 Tab PO QD
Lodiglit 15/850mg 1 Tab PO QD
[22:30]
<Progress note>
Subject:
Patient reported improvement in right-side weakness. No new focal sign.
Object:
BP: 141/87 mmHg HR: 76 RR: 16 BT: 36.4 SpO2: 96%
Chest: coarse breathing sound noted.
Newly noted easy choking when drinking water.
Plan:
Keep close monitoring and swallowing precaution.
2026/12/28
[08:15]
admit to 0706S
病人轉送 Order: 一般病房無手術 穩定三級（傳送人員）
-------------------------
被會科別：神經內科 日期：2026/12/27 15:42 陳示範 (#9001)
回覆時間：2026/12/27 15:55
Request
Evaluate suspected acute ischemic stroke.
Reply
最後正常時間：民國115年12月26日22時00分
pre-Stroke mRS: 1
[TOTAL]: 5
[4]: 1
[5B]: 1
[6B]: 1
[10]: 2
Patient denied recent falls. No history of smoking.
[Neurological examination]
GCS: E4V5M6, alert
Dysarthria (+), Dysphagia (-)
Muscle power RU/LU/RL/LL = 4/5/4/5
Finger-nose-finger test: No dysmetria
No sensory deficit
[Impression]
Minor ischemic stroke, suspected left subcortical infarction
[Suggestions]
1. Dual antiplatelet therapy (Aspirin + Clopidogrel)
2. Admit to neurology ward for stroke workup`;

async function loadSyntheticStrokeSample() {
  state.err = '';
  const txt = (typeof window !== 'undefined' && window.__DEMO_SAMPLE_STROKE__) || SYNTHETIC_ED_STROKE_SAMPLE;
  state.filename = '合成範本_神內00990101.txt';
  state.inputText = txt;
  state.rawText = txt;
  state.pasteModeOverride = '';
  state.updates = [];
  state.augmentInput = '';
  state.prevSnapshot = null;
  state.prevNote = null;
  state.note = null;
  state.noteModel = '';
  state.aiOrganized = '';
  state.aiOrganizedModel = '';
  state.outTab = 'admission';
  parseNow(true);
  renderAdmitUI();
}

async function runOrganize() {
  const src = state.inputText.trim() || state.rawText.trim();
  if (!src) { activeCtx.toast('請先上傳文字檔或貼上病歷內容'); return; }
  state.rawText = src;
  state.parsed = parseAdmissionSource(state.rawText, state.filename);
  state.err = '';
  const sample = await activeCtx.getSample();
  if (!sample) {
    state.err = '尚未設定 AI 模型：請先到「設定」填入 API Key 或設定 Proxy。';
    renderAdmitUI();
    return;
  }
  const cleaned = cleanHisFormNoise(state.rawText);
  const scrubbed = scrubAdmissionText(cleaned, state.parsed, activeCtx.scrubPrompt);
  const prompt = buildAdmissionOrganizePrompt(state.parsed, scrubbed);
  state.organizing = true; state.aiOrganized = ''; state.aiOrganizedModel = '';
  renderAdmitUI();
  try {
    const res = await sample(prompt, {
      task: 'organize',
      modelTier: 'quick',
      onText: ({ text }) => {
        state.aiOrganized = text;
        const el = activeEl && activeEl.querySelector('#adm-org-out');
        if (el) { el.textContent = text; el.scrollTop = el.scrollHeight; }
      }
    });
    state.aiOrganized = res.text;
    state.aiOrganizedModel = res.modelApplied || '';
    state.organizing = false;
    renderAdmitUI();
    activeCtx.toast('已完成 AI 病歷資料整理（' + (state.aiOrganizedModel || 'organize') + '）', 2800);
  } catch (e) {
    state.organizing = false;
    if (e && e.code !== 'cancelled') state.err = e.message || String(e);
    renderAdmitUI();
  }
}

async function runGenerate(useOfflineOnly) {
  const src = state.inputText.trim() || state.rawText.trim();
  if (!src) { activeCtx.toast('請先上傳文字檔或貼上病歷內容'); return; }
  state.err = '';
  const prevWs = state.note ? { rawText: state.rawText, parsed: state.parsed, note: Object.assign({}, state.note), updates: state.updates.slice(), noteModel: state.noteModel } : null;
  state.rawText = src;
  state.updates = [];
  state.parsed = parseAdmissionSource(state.rawText, state.filename);
  state.outTab = 'admission';

  if (useOfflineOnly) {
    state.prevWorkspace = prevWs;
    state.prevNote = prevWs ? prevWs.note : null;
    state.note = buildMockAdmissionNote(state.parsed);
    state.noteModel = state.parsed.isHisAdmission ? 'HIS 結構化匯入（免 Key）' : '離線結構化引擎';
    state.inputText = '';
    state.pasteModeOverride = '';
    renderAdmitUI();
    activeCtx.toast('已建立新的 Admission Note（9 段式）');
    return;
  }

  const sample = await activeCtx.getSample();
  if (!sample) {
    state.err = '尚未設定 AI API Key：請到「設定」填入金鑰，或先按「結構化匯入／離線草稿」免 Key 建立。';
    renderAdmitUI();
    return;
  }

  const cleaned = cleanHisFormNoise(state.rawText);
  const scrubbed = scrubAdmissionText(cleaned, state.parsed, activeCtx.scrubPrompt);
  const prompt = buildAdmissionPrompt(state.parsed, scrubbed, state.extraNote, state.aiOrganized);
  const ctl = new AbortController();
  state.running = true; state.streamText = ''; state.ctl = ctl;
  renderAdmitUI();

  try {
    const res = await sample(prompt, {
      task: 'write',
      modelTier: 'default', signal: ctl.signal,
      onText: ({ text }) => {
        state.streamText = text;
        const s = activeEl && activeEl.querySelector('#adm-stream');
        if (s) { s.textContent = text; s.scrollTop = s.scrollHeight; }
      }
    });
    const parsedNote = parseAdmissionNote(res.text);
    if (!parsedNote) throw new Error('模型輸出格式不符，請重試或改用「結構化匯入／離線草稿」。');
    state.prevWorkspace = prevWs;
    state.prevNote = prevWs ? prevWs.note : null;
    state.note = parsedNote;
    state.noteModel = res.modelApplied || '';
    state.inputText = '';
    state.pasteModeOverride = '';
    state.running = false;
    renderAdmitUI();
    const aud = auditAdmissionNote(state.parsed, state.note);
    activeCtx.toast(aud.length ? '新的 Admission Note 已建立（檢核提醒 ' + aud.length + ' 項）' : '新的 Admission Note 已建立，Pass 2 檢核通過', 3000);
  } catch (e) {
    state.running = false;
    if (e && e.code !== 'cancelled') state.err = e.message || String(e);
    renderAdmitUI();
  }
}

async function runProgressNote(useOfflineOnly) {
  const src = String(state.inputText || '').trim();
  if (!src) { if (activeCtx) activeCtx.toast('請先貼上本次查房、新檢驗或病程資訊'); return; }
  state.err = '';
  const cleaned = cleanHisFormNoise(src);
  const ts = fmtNowTs();
  state.outTab = 'progress';

  const commitProgress = (soap, modelName) => {
    state.progressNotes.push({ id: 'pn_' + Date.now().toString(36), ts, model: modelName || '', rawInput: cleaned.slice(0, 2000), soap });
    if (state.alsoUpdateAdmission && state.note) {
      const nextUpdates = state.updates.concat([{ id: 'u_' + Date.now().toString(36), ts, text: cleaned.slice(0, 1200) }]);
      const nextParsed = parseAdmissionSource(composeSourceWithUpdates(state.rawText, nextUpdates), state.filename);
      state.prevSnapshot = { note: Object.assign({}, state.note), updates: state.updates.slice(), parsed: state.parsed };
      state.prevNote = state.prevSnapshot.note;
      state.updates = nextUpdates;
      state.parsed = nextParsed;
      state.note = augmentMockAdmissionNote(nextParsed, state.note, cleaned);
    }
    state.inputText = '';
    state.pasteModeOverride = '';
  };

  if (useOfflineOnly) {
    const soap = buildMockProgressNote(state.parsed, state.note, cleaned);
    commitProgress(soap, '離線 SOAP 整理');
    renderAdmitUI();
    if (activeCtx) activeCtx.toast('已新增一筆 Progress Note (SOAP)' + (state.alsoUpdateAdmission && state.note ? '，並同步更新 Admission Note' : ''), 3000);
    return;
  }

  const sample = await activeCtx.getSample();
  if (!sample) {
    state.err = '尚未設定 AI API Key：請到「設定」填入金鑰，或改按「離線產生 Progress Note」。';
    renderAdmitUI();
    return;
  }

  const scrubbedIn = scrubAdmissionText(cleaned, state.parsed, activeCtx.scrubPrompt);
  const prompt = buildProgressNotePrompt(state.parsed, state.note, state.progressNotes, scrubbedIn);
  const ctl = new AbortController();
  state.running = true; state.streamText = ''; state.ctl = ctl;
  renderAdmitUI();

  try {
    const res = await sample(prompt, {
      task: 'write',
      modelTier: 'default', signal: ctl.signal,
      onText: ({ text }) => {
        state.streamText = text;
        const s = activeEl && activeEl.querySelector('#adm-stream');
        if (s) { s.textContent = text; s.scrollTop = s.scrollHeight; }
      }
    });
    const soap = parseProgressNote(res.text);
    if (!soap) throw new Error('模型回覆格式不符，請重試或改用「離線產生 Progress Note」。');
    commitProgress(soap, res.modelApplied || '');
    state.running = false;
    renderAdmitUI();
    if (activeCtx) activeCtx.toast('已新增一筆 Progress Note (SOAP)', 3000);
  } catch (e) {
    state.running = false;
    if (e && e.code !== 'cancelled') state.err = e.message || String(e);
    renderAdmitUI();
  }
}

async function runAugment(useOfflineOnly) {
  if (!state.note) return;
  const inp = activeEl && activeEl.querySelector('#adm-aug-in');
  const info = String(inp ? inp.value : state.augmentInput).trim();
  if (!info) {
    if (activeCtx) activeCtx.toast('請先輸入或貼上要補充的新資訊');
    if (inp) inp.focus();
    return;
  }
  state.augmentInput = info;
  state.err = '';

  const prevSnap = {
    note: Object.assign({}, state.note),
    updates: state.updates.slice(),
    parsed: state.parsed
  };
  const nextUpdates = state.updates.concat([{ id: 'u_' + Date.now().toString(36), ts: fmtNowTs(), text: info }]);
  const nextParsed = parseAdmissionSource(composeSourceWithUpdates(state.rawText, nextUpdates), state.filename);

  if (useOfflineOnly) {
    state.prevSnapshot = prevSnap;
    state.prevNote = prevSnap.note;
    state.updates = nextUpdates;
    state.parsed = nextParsed;
    state.note = augmentMockAdmissionNote(nextParsed, prevSnap.note, info);
    state.noteModel = '離線整合引擎';
    state.augmentInput = '';
    renderAdmitUI();
    const aud = auditAdmissionNote(state.parsed, state.note);
    if (activeCtx) activeCtx.toast(aud.length ? '已離線整合重新生成（檢核提醒 ' + aud.length + ' 項）' : '已離線整合新資訊重新生成入院病歷', 3000);
    return;
  }

  const sample = await activeCtx.getSample();
  if (!sample) {
    state.err = '尚未設定 AI API Key：請到「設定」填入金鑰，或改按「離線整合重新生成」。';
    renderAdmitUI();
    return;
  }

  const scrubbedInfo = scrubAdmissionText(info, nextParsed, activeCtx.scrubPrompt);
  const scrubbedNote = {};
  for (const [k] of ADMIT_SECS) scrubbedNote[k] = scrubAdmissionText(state.note[k] || '', nextParsed, activeCtx.scrubPrompt);
  const prompt = buildAdmissionAugmentPrompt(nextParsed, scrubbedNote, scrubbedInfo, nextUpdates, state.aiOrganized);

  const ctl = new AbortController();
  state.running = true; state.streamText = ''; state.ctl = ctl;
  renderAdmitUI();
  try {
    const res = await sample(prompt, {
      task: 'write',
      modelTier: 'default', signal: ctl.signal,
      onText: ({ text }) => {
        state.streamText = text;
        const s = activeEl && activeEl.querySelector('#adm-stream');
        if (s) { s.textContent = text; s.scrollTop = s.scrollHeight; }
      }
    });
    const parsedNote = parseAdmissionNote(res.text);
    if (!parsedNote) throw new Error('模型回覆格式不符，請重試或改用「離線整合重新生成」。');
    state.prevSnapshot = prevSnap;
    state.prevNote = prevSnap.note;
    state.updates = nextUpdates;
    state.parsed = nextParsed;
    state.note = parsedNote;
    if (res.modelApplied) state.noteModel = res.modelApplied;
    state.augmentInput = '';
    state.running = false;
    renderAdmitUI();
    const aud = auditAdmissionNote(state.parsed, state.note);
    if (activeCtx) activeCtx.toast(aud.length ? '已整合新資訊重新生成（檢核提醒 ' + aud.length + ' 項）' : '已整合新資訊並重新生成入院病歷', 3000);
  } catch (e) {
    state.running = false;
    if (e && e.code !== 'cancelled') state.err = e.message || String(e);
    renderAdmitUI();
  }
}

async function runRevise() {
  const inp = activeEl && activeEl.querySelector('#adm-rev-in');
  const instr = (inp ? inp.value : '').trim();
  if (!instr || !state.note) { activeCtx.toast('請輸入修訂指示'); return; }
  const sample = await activeCtx.getSample();
  if (!sample) {
    state.prevNote = Object.assign({}, state.note);
    state.note = buildMockAdmissionNote(state.parsed, instr);
    renderAdmitUI();
    activeCtx.toast('已以離線引擎套用修訂指示');
    return;
  }
  const ctl = new AbortController();
  state.running = true; state.streamText = ''; state.ctl = ctl;
  renderAdmitUI();
  try {
    const res = await sample(buildAdmissionRevisePrompt(state.parsed, state.note, instr), {
      task: 'write',
      modelTier: 'default', signal: ctl.signal,
      onText: ({ text }) => {
        state.streamText = text;
        const s = activeEl && activeEl.querySelector('#adm-stream');
        if (s) { s.textContent = text; s.scrollTop = s.scrollHeight; }
      }
    });
    const parsedNote = parseAdmissionNote(res.text);
    if (!parsedNote) throw new Error('修訂回覆格式不符');
    state.prevNote = Object.assign({}, state.note);
    state.note = parsedNote;
    if (res.modelApplied) state.noteModel = res.modelApplied;
    state.running = false;
    renderAdmitUI();
    activeCtx.toast('已完成修訂');
  } catch (e) {
    state.running = false;
    if (e && e.code !== 'cancelled') state.err = e.message || String(e);
    renderAdmitUI();
  }
}

function syncToBoard() {
  if (!state.parsed || !state.note || !activeCtx) return;
  const p = state.parsed;
  const chartNo = p.chartNo || ('ADM-' + String(Date.now()).slice(-5));
  const existing = (state.sourcePatientId && activeCtx.Store.patients[state.sourcePatientId])
    || Object.values(activeCtx.Store.patients).find(x => x.chartNo === chartNo && !x.closedAt);
  const now = Date.now();
  const dispo = { type: '住院', detail: [p.dept, p.ward].filter(Boolean).join(' '), at: now };

  if (existing) {
    activeCtx.Store.patch(existing.id, {
      admissionNote: state.note ? Object.assign({}, state.note) : existing.admissionNote || null,
      admissionUpdates: state.updates.slice(),
      progressNotes: state.progressNotes.slice(),
      dispo
    });
    state.sourcePatientId = existing.id;
    activeCtx.toast('已更新看板病人 #' + existing.seq + ' 的入院病歷' + (state.progressNotes.length ? '與 ' + state.progressNotes.length + ' 筆 Progress Note' : ''));
  } else {
    const sk = activeCtx.shiftKey(activeCtx.currentShift());
    const seq = Object.values(activeCtx.Store.patients).filter(x => x.shiftKey === sk).reduce((m, x) => Math.max(m, x.seq || 0), 0) + 1;
    const pid = 'p-adm-' + Date.now().toString(36);
    const vitals = Object.assign({}, p.vitalsInitial || {});
    const orders = (p.orders || []).slice(0, 20).map((name, i) => ({ id: 'o-a-' + i + '-' + Date.now().toString(36), name, cat: activeCtx.orderCat(name), at: now, seenAt: null, batch: 'adm' }));
    const meds = (p.medsSummary || []).slice(0, 15).map((name, i) => ({ id: 'm-a-' + i + '-' + Date.now().toString(36), name, at: now }));
    activeCtx.Store.create({
      id: pid, shiftKey: sk, seq, createdAt: now, updatedAt: now,
      chartNo, name: p.patientName || '', age: p.age || '', sex: p.sex || '', ttas: p.ttas || null,
      complaint: p.ccZh || p.ccEn || '住院轉寫病人', vitals, triageRaw: '',
      pack: activeCtx.detectPack((p.ccZh || '') + ' ' + (p.ccEn || ''), p.age || ''),
      intake: { story: '', q: {}, ph: p.pmh.slice(0, 6), med: p.homeMeds.slice(0, 6), allergy: p.allergy.slice(), peFind: [], peText: '', note: '' },
      chart: null,
      admissionNote: state.note ? Object.assign({}, state.note) : null,
      admissionUpdates: state.updates.slice(),
      progressNotes: state.progressNotes.slice(),
      orders, meds, notes: [], checks: {}, dispo, consult: null, discharge: {}, closedAt: null
    });
    state.sourcePatientId = pid;
    activeCtx.toast('已建立看板病人 #' + seq + ' 並附加入院病歷' + (state.progressNotes.length ? '與 ' + state.progressNotes.length + ' 筆 Progress Note' : ''));
  }
}

function downloadTxt() {
  if (!state.note) return;
  const text = formatAdmissionText(state.note);
  const name = ((state.parsed && state.parsed.chartNo) || 'admission') + '_admission_note.txt';
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function wireAdmitEvents() {
  const $ = s => activeEl.querySelector(s);
  const pick = $('#adm-pick'), fileIn = $('#adm-file'), drop = $('#adm-drop');
  if (pick && fileIn) pick.onclick = () => fileIn.click();
  if (fileIn) fileIn.onchange = () => { if (fileIn.files && fileIn.files[0]) handleFile(fileIn.files[0]); };
  if (drop) {
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => {
      e.preventDefault(); drop.classList.remove('over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
    };
  }
  const rawEl = $('#adm-raw');
  let rawDebounce = null;
  if (rawEl) {
    rawEl.oninput = () => {
      state.inputText = rawEl.value;
      clearTimeout(rawDebounce);
      rawDebounce = setTimeout(() => {
        const pos = [rawEl.selectionStart, rawEl.selectionEnd];
        renderAdmitUI();
        const nextRaw = activeEl && activeEl.querySelector('#adm-raw');
        if (nextRaw) { nextRaw.focus({ preventScroll: true }); try { nextRaw.setSelectionRange(pos[0], pos[1]); } catch (e) {} }
      }, 280);
    };
  }
  const sampleBtn = $('#adm-load-sample'); if (sampleBtn) sampleBtn.onclick = loadSyntheticStrokeSample;
  const pnSampleBtn = $('#adm-load-pn-sample'); if (pnSampleBtn) pnSampleBtn.onclick = () => {
    state.inputText = SAMPLE_PROGRESS_TEXT;
    state.pasteModeOverride = '';
    renderAdmitUI();
  };
  const clearInputBtn = $('#adm-clear-input'); if (clearInputBtn) clearInputBtn.onclick = () => { state.inputText = ''; state.pasteModeOverride = ''; state.err = ''; renderAdmitUI(); };
  const clearBtn = $('#adm-clear'); if (clearBtn) clearBtn.onclick = () => {
    state.filename = ''; state.rawText = ''; state.inputText = ''; state.pasteModeOverride = ''; state.alsoUpdateAdmission = false;
    state.augmentInput = ''; state.updates = []; state.progressNotes = []; state.outTab = 'admission';
    state.parsed = null; state.aiOrganized = ''; state.aiOrganizedModel = '';
    state.note = null; state.noteModel = ''; state.prevNote = null; state.prevSnapshot = null; state.prevWorkspace = null;
    state.err = ''; state.sourcePatientId = null; renderAdmitUI();
  };
  activeEl.querySelectorAll('[data-adm-mode]').forEach(btn => {
    btn.onclick = () => { state.pasteModeOverride = btn.dataset.admMode; renderAdmitUI(); };
  });
  activeEl.querySelectorAll('[data-adm-outtab]').forEach(btn => {
    btn.onclick = () => { state.outTab = btn.dataset.admOuttab; renderAdmitUI(); };
  });
  const alsoUpd = $('#adm-also-upd'); if (alsoUpd) alsoUpd.onchange = () => { state.alsoUpdateAdmission = alsoUpd.checked; };
  const parseBtn = $('#adm-parse-btn'); if (parseBtn) parseBtn.onclick = () => { parseNow(true); renderAdmitUI(); };
  const orgBtn = $('#adm-org-btn'); if (orgBtn) orgBtn.onclick = runOrganize;
  const genBtn = $('#adm-gen-btn'); if (genBtn) genBtn.onclick = () => runGenerate(false);
  const offBtn = $('#adm-offline-btn'); if (offBtn) offBtn.onclick = () => runGenerate(true);
  const pnAiBtn = $('#adm-pn-ai-btn'); if (pnAiBtn) pnAiBtn.onclick = () => runProgressNote(false);
  const pnOffBtn = $('#adm-pn-off-btn'); if (pnOffBtn) pnOffBtn.onclick = () => runProgressNote(true);
  const stopBtn = $('#adm-stop'); if (stopBtn) stopBtn.onclick = () => { if (state.ctl) state.ctl.abort(); };
  const augIn = $('#adm-aug-in'); if (augIn) augIn.oninput = () => { state.augmentInput = augIn.value; };
  const augPromote = $('#adm-aug-promote'); if (augPromote) augPromote.onclick = () => {
    loadRawForAdmission(state.augmentInput, '');
    state.augmentInput = '';
    renderAdmitUI();
    if (activeCtx) activeCtx.toast('已移至左側輸入區，請確認建立新的 Admission Note');
  };
  const augBtn = $('#adm-aug-btn'); if (augBtn) augBtn.onclick = () => runAugment(false);
  const augOffBtn = $('#adm-aug-off-btn'); if (augOffBtn) augOffBtn.onclick = () => runAugment(true);
  const revBtn = $('#adm-rev-btn'); if (revBtn) revBtn.onclick = runRevise;
  const revIn = $('#adm-rev-in'); if (revIn) revIn.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); runRevise(); } };
  const undoBtn = $('#adm-undo-btn'); if (undoBtn) undoBtn.onclick = () => {
    if (state.prevSnapshot) {
      const curSnap = { note: Object.assign({}, state.note), updates: state.updates.slice(), parsed: state.parsed };
      state.note = state.prevSnapshot.note;
      state.updates = state.prevSnapshot.updates;
      state.parsed = state.prevSnapshot.parsed;
      state.prevSnapshot = curSnap;
      state.prevNote = curSnap.note;
    } else if (state.prevWorkspace) {
      const curWs = { rawText: state.rawText, parsed: state.parsed, note: Object.assign({}, state.note), updates: state.updates.slice(), noteModel: state.noteModel };
      state.rawText = state.prevWorkspace.rawText;
      state.parsed = state.prevWorkspace.parsed;
      state.note = state.prevWorkspace.note;
      state.updates = state.prevWorkspace.updates;
      state.noteModel = state.prevWorkspace.noteModel;
      state.prevWorkspace = curWs;
      state.prevNote = curWs.note;
    } else if (state.prevNote) {
      const tmp = state.note; state.note = state.prevNote; state.prevNote = tmp;
    } else return;
    renderAdmitUI(); activeCtx.toast('已換回上一版');
  };
  activeEl.querySelectorAll('[data-adm-pn-copy]').forEach(btn => {
    btn.onclick = () => {
      const pn = state.progressNotes[+btn.dataset.admPnCopy];
      if (pn) activeCtx.copyText(formatProgressNoteText(pn), '已複製 Progress Note (SOAP)');
    };
  });
  activeEl.querySelectorAll('[data-adm-pn-del]').forEach(btn => {
    btn.onclick = () => {
      state.progressNotes.splice(+btn.dataset.admPnDel, 1);
      renderAdmitUI();
    };
  });
  activeEl.querySelectorAll('[data-adm-pn-idx]').forEach(ta => {
    ta.oninput = () => {
      ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 2) + 'px';
      const pn = state.progressNotes[+ta.dataset.admPnIdx];
      if (pn && pn.soap) pn.soap[ta.dataset.admPnSec] = ta.value;
    };
  });
  const syncBtn = $('#adm-sync-btn'); if (syncBtn) syncBtn.onclick = syncToBoard;
  const dlBtn = $('#adm-dl-btn'); if (dlBtn) dlBtn.onclick = downloadTxt;
  const copyAll = $('#adm-copy-all');
  if (copyAll) copyAll.onclick = () => {
    const text = formatAdmissionText(state.note);
    const pending = (text.match(/\[待確認/g) || []).length;
    if (pending && Date.now() - state.copyConfirmAt > 5000) {
      state.copyConfirmAt = Date.now();
      activeCtx.toast('尚有 ' + pending + ' 處 [待確認]，5 秒內再按一次全部複製', 3000);
      return;
    }
    state.copyConfirmAt = 0;
    activeCtx.copyText(text, '已複製完整 9 段式入院病歷');
  };
  activeEl.querySelectorAll('[data-adm-tlmode]').forEach(btn => {
    btn.onclick = () => {
      state.tlMode = btn.dataset.admTlmode;
      activeEl.querySelectorAll('[data-adm-tlmode]').forEach(b => b.setAttribute('aria-pressed', String(b === btn)));
      const box = activeEl.querySelector('#adm-tl-box');
      if (box && state.parsed) box.innerHTML = renderTimelineContent(state.parsed);
    };
  });
  activeEl.querySelectorAll('[data-adm-copy]').forEach(btn => {
    btn.onclick = () => activeCtx.copyText(state.note[btn.dataset.admCopy] || '', '已複製本段');
  });
  activeEl.querySelectorAll('[data-adm-sec]').forEach(ta => {
    ta.oninput = () => {
      ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 2) + 'px';
      if (state.note) state.note[ta.dataset.admSec] = ta.value;
    };
  });
}

function mount(el, ctx) {
  activeEl = el; activeCtx = ctx;
  renderAdmitUI();
}
function onMaskChange() {
  if (activeEl && activeEl.isConnected && activeCtx) renderAdmitUI();
}

const EDAdmission = {
  ADMIT_SECS, PROGRESS_SECS, DEPT_MAP, PURPOSE_META,
  parseFilenameMeta, decodeUploadedBuffer, normalizeRocDates,
  cleanHisFormNoise, extractHisSections, extractHisTableVitals, extractMustAndKatz, parseHisTabularLabs,
  classifyClinicalPaste,
  parseAdmissionSource, scrubAdmissionText,
  buildAdmissionOrganizePrompt, buildAdmissionPrompt, buildAdmissionRevisePrompt,
  composeSourceWithUpdates, buildAdmissionAugmentPrompt, augmentMockAdmissionNote,
  buildProgressNotePrompt, parseProgressNote, formatProgressNoteText, buildMockProgressNote,
  parseAdmissionNote, formatAdmissionText,
  buildMockAdmissionNote, auditAdmissionNote,
  loadFromPatient, loadRawForAdmission, loadSyntheticStrokeSample,
  mount, onMaskChange,
  _state: state
};
if (typeof window !== 'undefined') window.EDAdmission = EDAdmission;

export { EDAdmission, PURPOSE_META, PROGRESS_SECS, parseFilenameMeta, decodeUploadedBuffer, normalizeRocDates, cleanHisFormNoise, extractHisSections, extractHisTableVitals, extractMustAndKatz, parseHisTabularLabs, classifyClinicalPaste, parseAdmissionSource, scrubAdmissionText, buildAdmissionOrganizePrompt, buildAdmissionPrompt, buildAdmissionRevisePrompt, composeSourceWithUpdates, buildAdmissionAugmentPrompt, augmentMockAdmissionNote, buildProgressNotePrompt, parseProgressNote, formatProgressNoteText, buildMockProgressNote, parseAdmissionNote, formatAdmissionText, buildMockAdmissionNote, auditAdmissionNote };
