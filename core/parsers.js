/* 解析與規則模組：檢傷原文（含台灣 HIS 反轉血壓修正）、生命徵象標記、醫囑貼上解析、過敏交叉比對與病歷標籤解析。 */
import { vitalsLogOf, latestVitals } from './clinical-data.js';
import { triageName } from './scrub.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const hhmm = ms => { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const norm = s => String(s || '').toLowerCase().replace(/[\s()（）\[\]［］・·,，.。_\-–—]/g, '');
const nowMs = () => Date.now() + (typeof window !== 'undefined' && window.__timeOffset || 0);

const CN_NUM = { '一':1, '二':2, '三':3, '四':4, '五':5 };
const SEX_RES = [/(男|女)性(?!別)/, /歲\s*之?\s*(男|女)/, /(男|女)\s*[,，、]?\s*\d{1,3}\s*歲/, /(?:^|[^\w.])\d{1,3}\s*(?:y\/o|yo|y|歲)?\s*([MF])(?![A-Za-z0-9])/, /\b(female|male)\b/i];
const CC_STOP = /\t|\s+(?=[㐀-鿿]{2,6}\s*[:=：])|[\s,，;；、]+(?=(?:體溫|脈搏|心跳|呼吸|血壓|血氧|疼痛|BT|HR|PR|RR|BP|SBP|SpO2|SPO2|GCS|TTAS|檢傷|T|P|R)\s*[:=：]\s*[\dE第]|(?:BT|HR|PR|RR|BP|SpO2|SPO2|GCS|TTAS)\s*[\dE])/;
const VITAL_START = /^(?:體溫|脈搏|心跳|呼吸|血壓|血氧|疼痛|BT|HR|RR|BP|SpO2|SPO2|GCS|TTAS|檢傷)/i;
/* 床號、診間的值會被當成生命徵象（床號 R12 → RR 12、診間 P12 → HR 12），解析前先拿掉。
   有冒號：拿掉冒號後那一段（那一段又有冒號就是下一個欄位，不拿）；沒冒號：只拿英數字，生命徵象標籤和 T36.5 這種留著；診間昏倒這種句子不動 */
const BED_RE = /(?:床號|床位|診間)[ \t]*(?:[:=][ \t]*(?![^\s,，;；、|｜]*[:=])[^\s,，;；、|｜]*|(?!(?:BT|Temp|Temperature|HR|PR|Pulse|RR|Resp|BP|SBP|DBP|SpO2|SaO2|O2|GCS|Pain|NRS|TTAS|Triage|Level|Age|Sex|Gender|CC)(?![A-Za-z0-9]))[A-Za-z0-9][A-Za-z0-9\-]*(?![A-Za-z0-9\-.:=]))/gi;
function parseTriage(t) {
  const r = { vitals: {} };
  if (!t) return r;
  const s = String(t).replace(/舒張壓\s*[\/／]\s*收縮壓\s*[:：]?\s*(\d{2,3})\s*[\/／]\s*(\d{2,3})/g, (_, d, sb) => 'BP:' + sb + '/' + d).replace(/：/g, ':').replace(/％/g, '%').replace(/／/g, '/').replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(BED_RE, ' ');
  let m;
  if ((m = s.match(/(?:TTAS|檢傷(?:分級|級數|級別|等級)?|分級|級數|Triage(?:\s*level)?|Level)\s*:?\s*(?:第\s*)?([1-5一二三四五])/i))) r.ttas = CN_NUM[m[1]] || +m[1];
  else if ((m = s.match(/第\s*([1-5一二三四五])\s*級/))) r.ttas = CN_NUM[m[1]] || +m[1];
  const ageVal = x => { const t = String(x).replace(/\s+/g, ''); return /^\d+$/.test(t) ? +t : t; };
  if ((m = s.match(/(?:年齡|Age)\s*:?\s*(\d{1,3}\s*歲\s*\d{1,2}\s*個?月(?:\s*\d{1,2}\s*[天日])?|\d{1,2}\s*個?月\s*\d{1,2}\s*[天日]|\d{1,3}\s*y\s*\d{1,2}\s*mo?\b|\d{1,3}\s*(?:個月大?|月大?|週大?|周大?|天大?|日|mos?\b|months?\b|wks?\b|weeks?\b|days?\b|m\/o|w\/o|d\/o)|\d{1,3})/i))) r.age = ageVal(m[1]);
  else if ((m = s.match(/(\d{1,3}\s*歲\s*\d{1,2}\s*個?月)/))) r.age = ageVal(m[1]);
  else if ((m = s.match(/(\d{1,2}\s*(?:個月|週|周|天)大|\d{1,2}\s*[mwd]\/o)/i))) r.age = ageVal(m[1]);
  else if ((m = s.match(/(\d{1,3})\s*(?:歲|y\/o|yo\b|y(?=[\s,，MF]|$))/i))) r.age = +m[1];
  else if ((m = s.match(/(?:^|[^\w.])(\d{1,3})\s*([MF])(?![A-Za-z0-9])/))) { r.age = +m[1]; r.sex = m[2]; }
  if ((m = s.match(/(?:性別|Sex|Gender)\s*:?\s*(男|女|Male|Female|M|F)/i))) r.sex = /^(男|M)/i.test(m[1]) ? 'M' : 'F';
  else if (!r.sex) {
    for (const re of SEX_RES) { const mm = s.match(re); if (mm) { r.sex = (mm[1] === '男' || /^m/i.test(mm[1])) ? 'M' : 'F'; break; } }
  }
  if ((m = s.match(/(?:主訴|Chief\s*complaints?)\s*:?\s*([^\n]+)/i)) || (m = s.match(/\bCC\s*:\s*([^\n]+)/i))) {
    const c = m[1].split(CC_STOP)[0].trim().replace(/[,，;；。]+$/, '');
    if (c && !VITAL_START.test(c)) r.complaint = c;
  }
  const v = r.vitals;
  if ((m = s.match(/(?:\bBT|體溫|\bTemp(?:erature)?|\bT)\s*[:=]?\s*((?:3\d|4[0-2])(?:\.\d+)?)/i))) v.bt = parseFloat(m[1]);
  if ((m = s.match(/(?:\bHR|\bPR|脈搏|心跳|心率|\bPulse|\bP)\s*[:=]?\s*(\d{2,3})\b/i))) v.hr = +m[1];
  if ((m = s.match(/(?:\bRR|呼吸(?:次數|速率)?|\bResp|\bR)\s*[:=]?\s*(\d{1,2})\b/i))) v.rr = +m[1];
  if ((m = s.match(/(?:\bBP|\bSBP|血壓)\s*[:=]?\s*(\d{2,3})\s*\/\s*(\d{2,3})/i)) || (m = s.match(/(?:^|[^\d\/])(\d{2,3})\s*\/\s*(\d{2,3})(?![\d\/])/))) {
    if (+m[1] >= 50 && +m[1] <= 300 && +m[2] >= 20 && +m[2] <= 200) { v.sbp = +m[1]; v.dbp = +m[2]; }
  }
  if (v.sbp == null && (m = s.match(/(?:\bSBP|收縮壓)\s*[:=]?\s*(\d{2,3})/i)) && +m[1] >= 50 && +m[1] <= 300) {
    v.sbp = +m[1];
    const d = s.match(/(?:\bDBP|舒張壓)\s*[:=]?\s*(\d{2,3})/i);
    if (d && +d[1] >= 20 && +d[1] <= 200) v.dbp = +d[1];
  }
  if ((m = s.match(/(?:SpO2|SpO₂|SaO2|血氧(?:飽和度)?|O2\s*sat)[ \t]*[:=]?[ \t]*(\d{2,3})/i))) v.spo2 = +m[1];
  if ((m = s.match(/E\s*([1-4])\s*V\s*([1-5]|T|E|A)\s*M\s*([1-6])/i))) {
    v.gcsText = 'E' + m[1] + 'V' + m[2].toUpperCase() + 'M' + m[3];
    if (/\d/.test(m[2])) v.gcs = +m[1] + +m[2] + +m[3];
  } else if ((m = s.match(/GCS\s*[:=]?\s*(\d{1,2})/i))) v.gcs = +m[1];
  if ((m = s.match(/(?:Pain(?:\s*score)?|疼痛(?:指數|分數)?|NRS)\s*[:=]?\s*(\d{1,2})/i))) v.pain = +m[1];
  const nm = triageName(s);
  if (nm) r.name = nm;
  return r;
}
/* 每一項的文字和是否異常：頁頭上色、看板卡片都看這裡，異常門檻只有這一份 */
function vitalItems(v) {
  if (!v) return [];
  const out = [];
  const add = (txt, ab) => out.push({ txt, ab: !!ab });
  if (v.bt != null) add('BT ' + v.bt, v.bt < 36 || v.bt >= 38);
  if (v.hr != null) add('HR ' + v.hr, v.hr > 100 || v.hr < 50);
  if (v.rr != null) add('RR ' + v.rr, v.rr > 24 || v.rr < 10);
  if (v.sbp != null) add('BP ' + v.sbp + (v.dbp != null ? '/' + v.dbp : ''), v.sbp < 90 || v.sbp >= 160 || v.dbp >= 100);
  if (v.spo2 != null) add('SpO₂ ' + v.spo2 + '%', v.spo2 < 94);
  if (v.gcsText || v.gcs != null) add('GCS ' + (v.gcsText || v.gcs), v.gcs != null && v.gcs < 15);
  if (v.pain != null) add('Pain ' + v.pain, false);
  return out;
}
const vitalsHTML = v => vitalItems(v).map(x => (x.ab ? '<span class="ab">' + esc(x.txt) + '</span>' : esc(x.txt))).join(' · ');
const vitalsAbnormal = v => vitalItems(v).filter(x => x.ab).map(x => x.txt);
function vitalsText(v) {
  if (!v) return '';
  const p = [];
  if (v.bt != null) p.push('BT ' + v.bt);
  if (v.hr != null) p.push('HR ' + v.hr);
  if (v.rr != null) p.push('RR ' + v.rr);
  if (v.sbp != null) p.push('BP ' + v.sbp + (v.dbp != null ? '/' + v.dbp : ''));
  if (v.spo2 != null) p.push('SpO2 ' + v.spo2 + '%');
  if (v.gcsText || v.gcs != null) p.push('GCS ' + (v.gcsText || v.gcs));
  if (v.pain != null) p.push('Pain ' + v.pain);
  return p.join(' ');
}
/* 複測：由舊到新。p.vitals 永遠是檢傷值；舊病人沒有這個欄位 */
// vitalsLogOf imported from clinical-data
// p => (Array.isArray(p && p.vitalsLog) ? p.vitalsLog : []).filter(isObj).slice().sort((a, b) => (a.at || 0) - (b.at || 0));
/* BP、GCS 是一組，換了就整組換：新的收縮壓不能配到舊的舒張壓，GCS 15 也不能配到舊的 E3V4M6 */
// [['bt'], ['hr'], ['rr'], ['sbp', 'dbp'], ['spo2'], ['gcs', 'gcsText'], ['pain']];
/* 最新的生命徵象：有複測就用最新一筆，這筆沒量的項目往前一筆補（只量 BP 時 HR 不會不見），最後才是檢傷值 */

/* 寫病歷和匯出用的複測文字，一筆一項、帶時間 */
const THRESH_DEFAULT = { poc:[10,20], ecg:[10,20], xray:[30,60], img:[45,90], lab:[45,75], task:[30,60], consult:[30,60] };
const minsSinceLocal = ms => Math.max(0, Math.floor((nowMs() - ms) / 60000));
const retestItems = p => vitalsLogOf(p).filter(r => vitalsText(r)).map(r => (r.at ? hhmm(r.at) + ' ' : '') + vitalsText(r));

/* CT 的各種寫法：CTPA、CECT 這些也要走同意書、驗孕、顯影劑防呆 */
const CT_ABBR = /\b(?:CT|CTA|CTPA|CTV|CTU|CCTA|CECT|NCCT|HRCT|LDCT)\b/i;
function orderCat(n) {
  if (/finger.?stick|POCT|one.?touch|dextrostix|血糖機|指尖血糖|快篩血糖/i.test(n)) return 'poc';
  if (/\bECG\b|\bEKG\b|心電圖/i.test(n)) return 'ecg';
  if (CT_ABBR.test(n) || /\bMRI\b|\bMRA\b|sono|echo|doppler|超音波|電腦斷層|斷層|磁振|磁共振|核磁|\bEEG\b|腦波/i.test(n)) return 'img';
  if (/\bCXR\b|X-?ray|\bKUB\b|[XＸ]\s?光|film|攝影/i.test(n)) return 'xray';
  if (/toxoid|破傷風|tetanus|換藥|縫合|suture|foley|導尿|鼻胃管|\bNG\b|插管|intubat|splint|副木|石膏|清創|debride|packing|填塞|cautery|燒灼|irrigat|沖洗|fluorescein|眼壓|切開引流|I&D|洗胃|charcoal|\bLP\b|腰椎穿刺|lumbar puncture/i.test(n)) return 'task';
  return 'lab';
}
const CAT_LABEL = { poc:'床邊', ecg:'ECG', xray:'X 光', img:'影像', lab:'檢驗', task:'處置' };
const needsConsent = n => CT_ABBR.test(n) || /\bMRI\b|\bMRA\b|電腦斷層|斷層|磁振|磁共振|核磁/i.test(n);
const isCT = n => CT_ABBR.test(n) || /電腦斷層|斷層/i.test(n);
/* 顯影劑：先看「有無都做」，再看排除字，再看有打的寫法，最後才看 C+。沒把握時寧可多提醒（without oral contrast 不算排除，可能還有打 IV） */
const CONTRAST_BOTH = /with\s*(?:and|&|\/|or)\s*without|\bw\s*\/\s*(?:and\s*|&\s*)?w\s*\/?\s*o\b|有\s*[\/／、及和或]?\s*無\s*(?:打\s*)?(?:顯影|造影)/i;
const CONTRAST_NO = /\b(?:without|w\s*\/\s*o|wo|no)\s*(?:(?:IV|i\.v\.)\s*)?(?:contrast|enhanc)|\bnon[- ]?(?:contrast|enhanc)|\bun[- ]?enhanc|[無沒不未免非](?:打|含|用|需|須|要|使用|注射|施打)?\s*(?:顯影|造影劑)|平掃/i;
const CONTRAST_YES = /\b(?:CTA|CTPA|CTV|CTU|CCTA|CECT|MRA)\b|contrast|\benhanc|顯影|造影劑|angiogra|\bangio\b|血管攝影|血管造影|\bCT\s+(?:veno|perfusion|urogra|entero)/i;
function isContrast(n) {
  n = String(n || '');
  if (CONTRAST_BOTH.test(n)) return true;
  if (CONTRAST_NO.test(n)) return false;
  if (CONTRAST_YES.test(n)) return true;
  // C+ 要是獨立的一段：CBC+DC 的 C 前面是字母、C/S 的 C 後面是斜線都不算；C+T+L spine、C+A+P 是部位，+ C-spine 也是
  if (!/(?:^|[^A-Za-z0-9])C\s*[+＋](?![TLSAP]\b)|[+＋]\s*C(?![A-Za-z0-9\/\-－–+＋]|\s*spine)/i.test(n)) return false;
  // 有影像字眼才算；手打 abd C+ 沒寫 CT 時 C+ 要在最後，Protein C + S 才不會誤判
  return needsConsent(n) || /C\s*[+＋]\s*[)）]?\s*$|[(（]\s*[+＋]\s*C\s*[)）]\s*$/i.test(n);
}
const isHcg = n => /hCG|\bUPT\b|驗孕|妊娠|pregnan|\bpreg\b/i.test(n);
/* metformin 和常見複方，商品名待核對院內處方集 */
const METFORMIN = /metformin|formin\b|glucophage|二甲雙胍|janumet|velmetia|galvus\s*-?\s*met|eucreas|kombiglyze|komboglyze|trajenta\s*-?\s*duo|jentadueto|xigduo|synjardy|jardiance\s*-?\s*duo|glucovance|actoplus|invokamet|vokanamet|segluromet/i;
const TOPICAL = /\boint(?:ment)?\b|\bcream\b|\bgel\b|\blotion\b|藥膏|軟膏|乳膏|凝膠|乳液|eye ?drops?|ear ?drops?|點眼|眼藥|滴耳/i;
const TOPICAL_OK = /\bTOPI(?:CAL)?\b|\bEXT\b|外用|局部|\bO[UDS]\b|\bA[UDS]\b/i;
/* 系統貼出來多半是商品名，所以學名和商品名都要有；商品名待核對院內處方集 */
const DRUG_CLASSES = {
  pen: /penicillin|amoxicillin|ampicillin|augmentin|\bcuram|clavulan|unasyn|sulbactam|piperacillin|tazocin|oxacillin|cloxacillin|dicloxacillin|benzathine|盤尼西林|安莫西林/i,
  ceph: /cef|ceph|rocephin|zinacef|keflex|頭孢/i,
  nsaid: /ibuprofen|brufen|diclofenac|voren|cataflam|ketorolac|naproxen|naposin|mefenamic|ponstan|celecoxib|celebrex|etoricoxib|arcoxia|indomethacin|ketoprofen|piroxicam|meloxicam|\bmobic|aspirin|bokey|acetylsalicylic|\bNSAID|非類固醇/i,
  sulfa: /sulfamethoxazole|TMP[- \/]?SMX|baktar|bactrim|sulfasalazine|\bsulfa|磺胺/i
};
/* 過敏寫的可能是類別、學名或商品名：藥物對照表判斷一次，再加上只有過敏才會這樣寫的口語 */
function allergyClasses(a) {
  const c = [];
  if (DRUG_CLASSES.pen.test(a) || /\bPCN\b|amoxi|ampi/i.test(a)) c.push('pen');
  if (DRUG_CLASSES.ceph.test(a)) c.push('ceph');
  if (DRUG_CLASSES.nsaid.test(a) || /NSAID|止痛藥/i.test(a)) c.push('nsaid');
  if (DRUG_CLASSES.sulfa.test(a) || /sulfa/i.test(a)) c.push('sulfa');
  return c;
}
const allergyList = p => ((p.intake && p.intake.allergy) || []).filter(Boolean);
const realAllergies = p => allergyList(p).filter(a => !/^(NKDA|無|none|no known.*)$/i.test(a.trim()));
function medConflict(med, allergies) {
  let soft = null;
  const ml = med.toLowerCase();
  for (const a of allergies) {
    const al = a.toLowerCase().trim();
    const min = /[^\x00-\x7F]/.test(al) ? 2 : 3;
    if (al.length >= min && ml.includes(al)) return { level: 'red', allergy: a };
    const ac = allergyClasses(a);
    for (const c of ac) if (DRUG_CLASSES[c].test(med)) return { level: 'red', allergy: a };
    if (!soft && ac.includes('pen') && DRUG_CLASSES.ceph.test(med)) soft = { level: 'yellow', allergy: a };
    if (!soft && ac.includes('ceph') && DRUG_CLASSES.pen.test(med)) soft = { level: 'yellow', allergy: a };
  }
  return soft;
}
const GROUP_WIN = 5 * 60000;
function clusterByTime(list, getAt) {
  const sorted = list.slice().sort((a, b) => (getAt(a) || 0) - (getAt(b) || 0));
  const groups = [];
  for (const it of sorted) {
    const t = getAt(it) || 0, g = groups[groups.length - 1];
    if (g && t - g.start <= GROUP_WIN) g.items.push(it); else groups.push({ start: t, items: [it] });
  }
  return groups;
}
/* 已看時記的一句結果：自由文字，舊資料沒有這個欄位。送 Claude 前一樣經過 scrubPrompt */
const resultOf = o => (o && typeof o.result === 'string' ? o.result.replace(/\s+/g, ' ').trim() : '');
const rowResult = r => r.items.map(resultOf).filter(Boolean).join('；');
function trackRows(p) {
  const orders = p.orders || [], rows = [];
  for (const g of clusterByTime(orders.filter(o => o.cat === 'lab'), o => o.at)) {
    rows.push({ key: 'lab@' + g.items[0].id, ids: g.items.map(o => o.id), names: g.items.map(o => o.name), items: g.items, cat: 'lab', at: g.start, allSeen: g.items.every(o => !!o.seenAt), seenAt: Math.max.apply(null, g.items.map(o => o.seenAt || 0)) });
  }
  for (const o of orders) if (o.cat !== 'lab') rows.push({ key: o.id, ids: [o.id], names: [o.name], items: [o], cat: o.cat, at: o.at, allSeen: !!o.seenAt, seenAt: o.seenAt || 0 });
  rows.sort((a, b) => (a.at || 0) - (b.at || 0));
  for (const r of rows) {
    r.group = r.items.length > 1;
    r.label = r.names.join('、');
    r.short = r.group ? '檢驗 ' + r.names.length + ' 項' : r.label;
    r.preview = r.names.slice(0, 3).join('、') + (r.names.length > 3 ? '…' : '');
    if (r.allSeen) { r.status = 'seen'; continue; }
    const m = minsSinceLocal(r.at), th = THRESH_DEFAULT[r.cat] || THRESH_DEFAULT.lab;
    r.mins = m; r.status = m >= th[1] ? 'red' : (m >= th[0] ? 'yellow' : 'wait');
  }
  return rows;
}
function medKind(n) {
  if (MED_FLUID.test(n) || /drip|點滴|輸液|pump|(?:^|[^A-Za-z])(?:IVF|IVD)(?![A-Za-z0-9])/i.test(n)) return '點滴';
  if (TOPICAL.test(n) || /(?:^|[^A-Za-z])(?:TOPI(?:CAL)?|EXT)(?![A-Za-z0-9])|外用/i.test(n)) return '外用';
  if (/(?:^|[^A-Za-z])(?:INH|NEB)(?![A-Za-z0-9])|吸入|噴霧/i.test(n)) return '吸入';
  if (/(?:^|[^A-Za-z])(?:IV|IVP|IM|SC|SQ|inj)(?![A-Za-z0-9])|注射|針劑/i.test(n)) return '針劑';
  if (/(?:^|[^A-Za-z])PO(?![A-Za-z0-9])|口服|\btabs?\b|\bcaps?\b|錠|粒|顆|膠囊|syrup|糖漿|\d#/i.test(n)) return '口服';
  return '藥物';
}

const P_SPLIT = /\t|\s{2,}|｜|\|/;
const P_DATE = /^(?:\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2}|\d{2,3}\/\d{1,2}\/\d{1,2})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;
const P_TIME_CELL = /^\d{1,2}:\d{2}(?::\d{2})?$/;
const P_CODE = /^(?:\d{5}[A-Z]|\d{6,}|[A-Z]{1,4}\d{3,}[A-Z]?)$/;
const P_STATUS = /^(?:已執行|未執行|已開立|開立|已報到|待報到|報到|已完成|完成|已送出|送出|已收件|收件|已審核|審核|已確認|確認|執行中|待執行|已簽收|已列印|新開|新增|待收|已採檢|採檢|已排程|排程|健保|自費|急件?|常規|一般)$/;
const P_CANCEL = /已取消|作廢|退藥|已停用|(?:^|[^A-Za-z])D\/C(?![A-Za-z])/;
const P_QTY = /^(?:\d+(?:\.\d+)?|[x×]\s*\d+|\d+\s*(?:次|組|項|個|份|天|日)|ST|STAT|ASAP|ONCE|NOW)$/i;
const P_MED_DROP = /^(?:\d+(?:\.\d+)?|ST|[x×]\s*\d+|\d+\s*(?:天|日))$/i;
const P_UNIT = /^(?:mg|mcg|µg|μg|g|gm|ml|mL|cc|IU|mEq|#|tabs?|caps?|amps?|vials?|puffs?|粒|顆|錠|支|包|瓶|滴|噴|片)$/i;
const P_HEADER_WORDS = /序號|項目|名稱|醫囑|代碼|代號|數量|單位|頻次|頻率|途徑|劑量|天數|狀態|開立|醫師|執行|備註|時間|類別|藥名|用法|總量|規格|日期/g;
const P_SECTION = /^[【\[(（]?\s*(?:檢驗|檢查|藥物|藥囑|藥品|處置|醫囑|放射|影像|一般醫囑|Labs?|Exams?|Imaging|Medications?|Meds|Orders?)\s*[】\])）]?\s*[:：]?\s*/i;
const P_IGNORE = /^(?:監測|測量|量血壓|觀察|臥床|禁食|NPO(?![A-Za-z])|飲食|衛教|護理|會診|照會|轉介|床號|備註|病危|病重|DNR|約束|轉床|轉科)/i;
const EXAM_STRONG = /\bCT\b|\bCTA\b|\bMRI\b|\bMRA\b|\bCXR\b|\bKUB\b|X-?ray|sono|echo|doppler|\bECG\b|\bEKG\b|電腦斷層|斷層|磁振|磁共振|核磁|超音波|[XＸ]\s?光|心電圖/i;
const EXAM_HINT = /\b(?:CBC|DC|BCS|CRP|PCT|Troponin|CK-?MB|CK|NT-?proBNP|BNP|D-?dimer|PT|aPTT|INR|ABG|VBG|Lactate|Lipase|Amylase|GOT|GPT|AST|ALT|ALP|T-?bil|D-?bil|BUN|Cr|Creatinine|eGFR|Na|K|Cl|Ca|Mg|Glucose|HbA1c|TSH|fT4|U\/A|UA|Urine|Stool|culture|hCG|finger-?stick|One-?touch|POCT|Ammonia|NH3|Ethanol|Tox)\b|血液|血球|生化|尿液|糞便|培養|檢驗|血糖|驗孕|妊娠|血型|凝血|電解質|心肌|肝功能|腎功能/i;
const MED_ROUTE = /(?:^|[^A-Za-z])(?:PO|IV|IVD|IVP|IVF|IVA|IM|SC|SQ|SL|TOPI(?:CAL)?|EXT|INH|NEB|OU|OD|OS)(?![A-Za-z0-9])/i;
const MED_DOSE = /\d+(?:\.\d+)?\s*(?:mg|mcg|µg|μg|g|gm|ml|mL|cc|IU|mEq|#|tabs?|caps?|amps?|vials?|puffs?|粒|顆|錠|支|包|瓶|滴|噴|片)(?![A-Za-z])/i;
const MED_FLUID = /(?:^|[^A-Za-z])(?:N\/S|NS|D5W|D5S|D10W|D50W?|LR|Ringer|Lactated|Taita|Normal\s*saline)(?![A-Za-z])|生理食鹽水|葡萄糖液/i;
const MED_WORD = /藥膏|軟膏|乳膏|眼藥|注射|口服|外用|膠囊|糖漿|針劑|點滴|\boint(?:ment)?\b|\bcream\b|\bgel\b|\blotion\b|\bsyrup\b|\binj\b/i;
const MED_FREQ = /(?:^|[^A-Za-z])(?:QD|BID|TID|QID|Q\d+H|HS|PRN|QOD)(?![A-Za-z0-9])/i;
function pasteKindOf(line) {
  if (CT_ABBR.test(line) || EXAM_STRONG.test(line)) return 'order';
  if (MED_ROUTE.test(line) || MED_DOSE.test(line) || MED_FLUID.test(line) || MED_WORD.test(line)) return 'med';
  if (MED_FREQ.test(line) && !EXAM_HINT.test(line)) return 'med';
  return 'order';
}
function timeToday(h, m) {
  const d = new Date(nowMs()); d.setHours(h, m, 0, 0);
  let t = d.getTime(); if (t - nowMs() > 10 * 60000) t -= 86400000;
  return t;
}
function splitTop(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of s) {
    if ('(（[［'.includes(ch)) depth++;
    if (')）]］'.includes(ch)) depth = Math.max(0, depth - 1);
    if (depth === 0 && ',，、;；'.includes(ch)) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out.map(x => x.trim()).filter(Boolean);
}
function tidyOrder(s) {
  return String(s)
    .replace(/^\s*(?:\d+[.)、]|[-•*·]|□|■|☐|☑|✔|✓)\s*/, '')
    .replace(/(?:^|\s)(?:\d{4}[\/.-]\d{1,2}[\/.-]\d{1,2}|\d{2,3}\/\d{1,2}\/\d{1,2})(?=\s|$)/g, ' ')
    .replace(/(?:^|\s)\d{1,2}:\d{2}(?::\d{2})?(?=\s|$)/g, ' ')
    .replace(/(?:^|\s)\d{5}[A-Z](?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ').trim()
    .replace(P_SECTION, '').trim();
}
function parseOrderPaste(text, p) {
  const items = [], seen = new Set();
  const doneO = new Set(((p && p.orders) || []).map(o => norm(o.name)));
  const doneM = new Set(((p && p.meds) || []).map(m => norm(m.name)));
  const push = (kind, name, at) => {
    name = String(name).replace(/\s+/g, ' ').replace(/^[\s,，;；:：\-–]+|[\s,，;；:：\-–]+$/g, '').trim();
    if (!name || !/[A-Za-z\u3400-\u9fff]/.test(name)) return;
    const key = kind + ':' + norm(name);
    if (seen.has(key)) return; seen.add(key);
    items.push({ key, kind, name, at, dup: (kind === 'order' ? doneO : doneM).has(norm(name)) });
  };
  const cn = String((p && p.chartNo) || '').trim();
  for (const raw0 of String(text || '').replace(/\r/g, '').split('\n')) {
    let raw = raw0.replace(/\u00a0/g, ' ');
    if (cn.length >= 4) raw = raw.split(cn).join(' ');
    if (!raw.trim() || P_CANCEL.test(raw)) continue;
    if ((raw.match(P_HEADER_WORDS) || []).length >= 2 && !/\d/.test(raw)) continue;
    const tm = raw.match(/(?:^|[^\d:])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d:])/);
    const at = tm ? timeToday(+tm[1], +tm[2]) : null;
    let cells = raw.split(P_SPLIT).map(c => c.trim()).filter(Boolean);
    const merged = [];
    for (const c of cells) {
      if (merged.length && P_UNIT.test(c) && /^\d+(?:\.\d+)?$/.test(merged[merged.length - 1])) merged[merged.length - 1] += c;
      else merged.push(c);
    }
    cells = merged.filter(c => !P_DATE.test(c) && !P_TIME_CELL.test(c) && !P_CODE.test(c) && !P_STATUS.test(c));
    if (cells.length >= 2 && cells.some(c => /[a-z\u3400-\u9fff]/.test(c))) cells = cells.filter(c => !/^[A-Z0-9]{4,10}$/.test(c));
    if (cells.length >= 3 && /^\d{1,3}$/.test(cells[0])) cells = cells.slice(1);
    if (!cells.length) continue;
    const line = tidyOrder(cells.join(' '));
    if (!line || P_IGNORE.test(line)) continue;
    if (pasteKindOf(line) === 'med') {
      const mc = cells.length > 1 ? cells.filter(c => !P_MED_DROP.test(c)) : cells;
      push('med', tidyOrder(mc.join(' ')), at);
    } else {
      const oc = cells.filter(c => !P_QTY.test(c));
      const nm = tidyOrder(oc.join(' ')).split(' ').filter(w => !/^(?:ST|STAT|ASAP|ONCE|[x×]\d+)$/i.test(w)).join(' ');
      const parts = splitTop(nm);
      if (parts.length >= 2 && parts.every(x => x.length <= 40)) parts.forEach(x => push('order', x, at));
      else push('order', nm, at);
    }
  }
  return items;
}

const SEC_TAG = { cc: 'CC', pi: 'PI', ph: 'PH', med: 'MED', allergy: 'ALLERGY', pe: 'PE', trauma: 'TRAUMA', impression: 'IMPRESSION', plan: 'PLAN', icd: 'ICD10' };
const usesPlan = c => !!c && (c.plan != null || c.impression == null);
const chartSecs = c => ['cc', 'pi', 'ph', 'med', 'allergy', 'pe'].concat(c && c.trauma != null ? ['trauma'] : [], usesPlan(c) ? ['plan', 'icd'] : ['impression']);
function chartToTagged(c) {
  const out = [];
  chartSecs(c).forEach(k => out.push('[' + SEC_TAG[k] + ']', c[k]));
  return out.join('\n');
}
/* 看板、頁頭、交班的一句診斷：舊病歷用 Impression，新病歷用第一個 ICD-10 的診斷名 */
function chartDx(c) {
  if (!c) return '';
  if (String(c.impression || '').trim()) return String(c.impression).trim();
  const first = String(c.icd || '').split('\n').map(x => x.trim()).filter(Boolean)[0] || '';
  return first.replace(/^[-•*]\s*/, '').replace(/^[A-Z]\d[0-9A-Z](?:\.[0-9A-Z]{1,4})?\s*[-–:：|｜]?\s*/, '').trim();
}
const TAGS = 'CC|PI|PH|MED|ALLERGY|PE|TRAUMA|IMPRESSION|PLAN|ICD10|ORDERS|DDX|REDFLAGS';
const LABELS = [
  ['CC', /^(?:chief\s*complaints?|C\.?C\.?)\s*[:：]/i],
  ['PI', /^(?:present\s*illness|P\.?I\.?|HPI)\s*[:：]/i],
  ['PH', /^(?:past\s*(?:medical\s*)?history|PMH)\s*[:：]/i],
  ['MED', /^(?:medications?)\s*[:：]/i],
  ['ALLERGY', /^(?:allerg(?:y|ies))\s*[:：]/i],
  ['PE', /^(?:physical\s*exam(?:ination)?|P\.?E\.?)\s*[:：]/i],
  ['TRAUMA', /^(?:trauma\s*sheet)\s*[:：]?/i],
  ['IMPRESSION', /^(?:impression|assessment)\s*[:：]/i],
  ['PLAN', /^(?:plan)\s*[:：]/i],
  ['ICD10', /^(?:ICD[- ]?10(?:[- ]?CM)?(?:\s*\(suggested\))?)\s*[:：]/i],
  ['ORDERS', /^(?:建議檢查|suggested\s*orders?)\s*[:：]?\s*$/i],
  ['DDX', /^(?:鑑別診斷|DDx|differential\s*diagnosis)\s*[:：]?\s*$/i],
  ['REDFLAGS', /^(?:red\s*flags?)\s*[:：]?\s*$/i]
];
function parseChart(text) {
  const out = {};
  let cur = null;
  const tagRe = new RegExp('^\\s*\\[\\s*(' + TAGS + ')\\s*\\]\\s*\\**\\s*[:：]?\\s*(.*)$', 'i');
  for (const raw of String(text || '').replace(/\r/g, '').split('\n')) {
    const line = raw.replace(/^\s*#+\s*/, '').replace(/^\s*\*\*\s*/, '').replace(/\*\*/g, '');
    let key = null, rest = '';
    const m = line.match(tagRe);
    if (m) { key = m[1].toUpperCase(); rest = m[2]; }
    else for (const [k, re] of LABELS) { const mm = line.trim().match(re); if (mm) { key = k; rest = line.trim().slice(mm[0].length); break; } }
    if (key) { cur = key; out[cur] = out[cur] || []; if (rest.trim()) out[cur].push(rest.trim()); continue; }
    if (cur) out[cur].push(raw);
  }
  if (!out.PI && !out.CC) return null;
  const t = k => (out[k] || []).join('\n').replace(/```\w*/g, '').trim();
  const list = k => (out[k] || []).map(l => l.replace(/^\s*(?:[-•*]|\d+[.)])\s*/, '').trim()).filter(l => l && !/^(無|none)$/i.test(l));
  const r = { cc: t('CC'), pi: t('PI'), ph: t('PH'), med: t('MED'), allergy: t('ALLERGY'), pe: t('PE') };
  if (out.TRAUMA) r.trauma = t('TRAUMA');
  // 新格式有 PLAN 就不留 Impression；舊格式（或沒有 PLAN 的回覆）照舊放 Impression
  if (out.PLAN || !out.IMPRESSION) r.plan = t('PLAN'); else r.impression = t('IMPRESSION');
  if (out.PLAN || out.ICD10 || !out.IMPRESSION) r.icd = list('ICD10').map(l => l.replace(/\s*[｜|]\s*/g, ' ')).join('\n');
  return Object.assign(r, {
    suggest: list('ORDERS').map(l => { const parts = l.split(/[｜|]/); return { name: (parts[0] || '').trim(), why: parts.slice(1).join('｜').trim() }; }).filter(x => x.name),
    ddx: list('DDX'), redflags: list('REDFLAGS')
  });
}
function chartText(c) {
  if (!c) return '';
  return [
    'Chief Complaint: ' + (c.cc || ''),
    'Present Illness: ' + (c.pi || ''),
    'Past History: ' + (c.ph || ''),
    'Medication: ' + (c.med || ''),
    'Allergy: ' + (c.allergy || ''),
    'Physical Examination:', (c.pe || '')
  ].concat(c.trauma != null ? ['Trauma Sheet:', String(c.trauma || '')] : [],
    usesPlan(c) ? ['Plan:', String(c.plan || ''), 'ICD-10:', String(c.icd || '')] : ['Impression: ' + (c.impression || '')]).join('\n');
}

export { norm, CN_NUM, SEX_RES, CC_STOP, VITAL_START, BED_RE, parseTriage, vitalItems, vitalsHTML, vitalsAbnormal, vitalsText, retestItems, CT_ABBR, orderCat, CAT_LABEL, needsConsent, isCT, CONTRAST_BOTH, CONTRAST_NO, CONTRAST_YES, isContrast, isHcg, METFORMIN, TOPICAL, TOPICAL_OK, DRUG_CLASSES, allergyClasses, allergyList, realAllergies, medConflict, GROUP_WIN, clusterByTime, resultOf, rowResult, trackRows, medKind, MED_FLUID, timeToday, parseOrderPaste, SEC_TAG, usesPlan, chartSecs, chartToTagged, chartDx, parseChart, chartText };
