/* 臨床知識庫模組：28 套主訴問診套餐（PACKS）、13 項決策工具（SCORES）與經驗性抗生素參考（ABX / ABX_PEDS）。 */
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const vitalsLogOf = p => (Array.isArray(p && p.vitalsLog) ? p.vitalsLog : []).filter(isObj).slice().sort((a, b) => (a.at || 0) - (b.at || 0));
const VIT_GROUPS = [['bt'], ['hr'], ['rr'], ['sbp', 'dbp'], ['spo2'], ['gcs', 'gcsText'], ['pain']];
function latestVitals(p) {
  const out = Object.assign({}, isObj(p && p.vitals) ? p.vitals : {});
  for (const r of vitalsLogOf(p)) for (const g of VIT_GROUPS) {
    if (g.some(k => r[k] != null)) for (const k of g) out[k] = r[k] != null ? r[k] : null;
  }
  return out;
}

const halfDigits = s => String(s == null ? '' : s).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/．/g, '.');
const CN_DIGIT = { '一':1, '二':2, '兩':2, '三':3, '四':4, '五':5, '六':6, '七':7, '八':8, '九':9 };
const cnNum = t => {
  const i = t.indexOf('十');
  if (i < 0) return CN_DIGIT[t] == null ? t : String(CN_DIGIT[t]);
  return String((i === 0 ? 1 : (CN_DIGIT[t.slice(0, i)] || 0)) * 10 + (CN_DIGIT[t.slice(i + 1)] || 0));
};
/* 回傳歲數；看不懂回 null。接受 72、8個月、2個月大、6週、45天、1歲2個月、1個月20天、0y2m、兩個月 */
function parseAge(a) {
  const s = halfDigits(a).trim().replace(/大$/, '').trim().replace(/[一二兩三四五六七八九十]+(?=\s*(?:個月|月|週|周|天|日|歲))/g, cnNum);
  let m;
  if ((m = s.match(/^(\d+)\s*歲\s*(\d+)\s*個?月(?:\s*(\d+)\s*[天日])?$/))) return +m[1] + +m[2] / 12 + (m[3] ? +m[3] / 365 : 0);
  if ((m = s.match(/^(\d+)\s*個?月\s*(\d+)\s*[天日]$/))) return +m[1] / 12 + +m[2] / 365;
  if ((m = s.match(/^(\d+)\s*y\s*(\d+)\s*mo?$/i))) return +m[1] + +m[2] / 12;
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*(?:個月|月|mo(?:s|nths?)?|m(?:\/o)?)$/i))) return +m[1] / 12;
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*(?:週|周|wks?|weeks?|w(?:\/o)?)$/i))) return +m[1] / 52;
  if ((m = s.match(/^(\d+)\s*(?:天|日|days?|d(?:\/o)?)$/i))) return +m[1] / 365;
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*(?:歲|y\/?o|yrs?|years?|y)?$/i))) return +m[1];
  return null;
}
/* 數值題的條件判斷：2次、28+3 這種寫法取前面的數字 */
const numVal = x => parseFloat(halfDigits(x));
const S = (id, label, opts, x) => Object.assign({ id, t: 'single', label, opts }, x || {});
const M = (id, label, opts, x) => Object.assign({ id, t: 'multi', label, opts }, x || {});
const T = (id, label, opts, x) => Object.assign({ id, t: 'tri', label, opts }, x || {});
const TX = (id, label, ph, x) => Object.assign({ id, t: 'text', label, ph: ph || '' }, x || {});
const TM = (id, label, ph, x) => Object.assign({ id, t: 'time', label, ph: ph || '例：19:00、昨晚、3 天前' }, x || {});
const N = (id, label, unit, x) => Object.assign({ id, t: 'num', label, unit: unit || '' }, x || {});
const SC = (id, label, x) => Object.assign({ id, t: 'scale', label: label || '疼痛分數（0–10）' }, x || {});
const SEC = (title, items) => ({ title, items });
const R = {
  htn: '高血壓', dm: '糖尿病', lipid: '高血脂', smoke: '抽菸', obese: '肥胖（BMI >30）', fhx: '早發心血管疾病家族史',
  cad: '曾有冠心病／支架／繞道', cva: '中風或周邊動脈疾病', surg: '近 4 週手術', trauma: '近 4 週外傷（需插管或住院）', bed: '臥床 ≥3 天',
  vte: '曾有 DVT／PE', ca: '癌症（治療中或 6 個月內）', hormone: '口服荷爾蒙／避孕藥', chf: '心臟衰竭',
  af: '心房顫動', antico: '使用抗凝血劑', antiplt: '使用抗血小板'
};
const ONSET = TM('onset', '什麼時候開始');
const ONSET_T = S('onsetType', '怎麼開始', ['突然', '漸進']);
const COURSE = S('course', '後來變化', ['越來越嚴重', '差不多', '有改善', '時好時壞']);
const PATTERN = S('pattern', '持續或間歇', ['持續', '間歇']);
const SEV = SC('sev');
const YN = ['是', '否'];
const isF = p => p.sex === 'F';
const fertile = p => { const a = parseAge(p.age); return p.sex !== 'M' && (a == null || (a >= 10 && a <= 55)); };
const notF = p => p.sex !== 'F';
const ageLt = y => (A, p) => { const a = parseAge(p.age); return a == null || a < y; };
const triY = (qid, lb) => A => (A[qid] || {})[lb] === 'y';
const hasOpt = (id, ...v) => A => (A[id] || []).some(x => v.includes(x));
const probIn = (...v) => A => v.includes(A.entProb);
const peTick = (p, lb) => ((p.intake || {}).peFind || []).includes(lb);

const PREG_OPTS = ['已確認懷孕', '可能懷孕', '否認懷孕', '已停經', '產後或流產後'];
const PREG = S('preg', '懷孕狀態', PREG_OPTS, { show: (A, p) => fertile(p) });
const LMP_F = TX('lmp', 'LMP', '例：10/20', { show: (A, p) => fertile(p) });
const ANTICO = S('antico', '抗凝血劑', ['沒有', 'warfarin', 'DOAC', '不確定']);
const ANTICO_LAST = TM('anticoLast', '抗凝血劑最後一劑', '例：今早 8:00', { show: A => ['warfarin', 'DOAC'].includes(A.antico) });
const TET_OPTS = ['5 年內', '5–10 年', '超過 10 年', '沒打完 3 劑', '不確定'];
const TETANUS = x => S('tetanus', '破傷風疫苗', TET_OPTS, x);
const PE_OPTS = ['還沒做', '已做完'];
const SI_NOW = S('siNow', '目前想死或想自殺', ['有', '沒有', '無法評估']);
const PRIOR_SA = S('priorSA', '曾經自殺或自傷', ['有', '沒有', '不清楚']);
const HIST_SRC = S('histSrc', '病史來源', ['本人', '家屬朋友', '救護人員或警察', '無人可問']);
const REFUSE = S('refuse', '拒絕評估或治療', ['有', '沒有']);
const CAPACITY = S('capacity', '決定能力', ['有能力', '能力受損', '未評估'], { show: A => A.refuse === '有' });
const ABD_LOC = ['上腹', '右上腹', '左上腹', '臍周', '右下腹', '左下腹', '下腹（恥骨上）', '瀰漫'];
const appyArea = (A, p) => {
  const loc = (A.loc || []).filter(x => ABD_LOC.includes(x));
  return !loc.length || loc.some(x => ['右下腹', '臍周', '下腹（恥骨上）', '瀰漫'].includes(x)) || (!!p && peTick(p, 'RLQ 壓痛'));
};
const isBurn = A => (A.feat || []).includes('燙傷或灼傷');
const pedSz = (A, p) => triY('sx', '抽搐')(A) || /抽搐|痙攣|抽筋|抽動|seizure|convuls/i.test((p && p.complaint) || '');

/* POCUS（床邊超音波）的發現：各套餐的 pocus 列出常看的；答案存在 intake.pocus，寫病歷時放 PE 最後一行 */
const PO = {
  peff: '心包膜積液', rv: 'RV 擴大', lvsys: '左心收縮差', aoroot: '主動脈根部 >4 cm', blines: 'B-lines', slide: 'Lung sliding 消失',
  pleff: '肋膜積液', consol: '肺實質化', ivcflat: 'IVC 塌陷', ivcfull: 'IVC 脹大不塌', dvt: 'DVT（壓不扁）',
  gs: '膽結石', gbwall: '膽囊壁增厚', murphy: 'Sonographic Murphy', hydro: '腎水腫', bladder: '膀胱尿滯留', aaa: 'AAA（>3 cm）',
  ff: '腹腔積液', iup: '子宮內妊娠（IUP）', morison: 'Morison pouch 積液', splen: '脾腎間積液', pelvis: '骨盆腔積液', ptx: '氣胸', htx: '血胸',
  absc: '膿瘍', cobble: '皮下水腫（cobblestone）', gas: '皮下氣體', joint: '關節積液', onsd: '視神經鞘 >5 mm', rd: '視網膜剝離', vh: '玻璃體出血'
};
const PACKS = [
  { id: 'chest', name: '胸痛', match: /^(?![\s\S]*(?:車禍|外傷|撞|摔|跌倒))[\s\S]*(?:胸.{0,2}(?:痛|悶|緊|不適|不舒服)|胸口|心口|心絞痛|撕裂痛|chest|angina|\bCP\b|N?STEMI|\bACS\b)/i,
    secs: [
      SEC('發作與性質', [ONSET, ONSET_T,
        S('char', '性質', ['壓迫悶痛', '刺痛', '撕裂痛', '灼熱', '說不出來']),
        M('loc', '位置', ['胸骨後', '左胸', '右胸', '上腹', '背部']),
        M('rad', '放射', ['左肩／左手', '右手', '下巴', '背部', '上腹', '沒有']),
        SEV, S('chestCourse', '現在狀況', ['持續未緩解', '間歇反覆', '已緩解']),
        TX('chestDur', '每次多久', '例：5 分鐘', { show: A => A.chestCourse === '間歇反覆' || A.chestCourse === '已緩解' }),
        S('chestWorse', '近期變頻繁或加重', YN, { show: A => A.chestCourse === '間歇反覆' }),
        M('aggr', '誘發或緩解', ['活動時加重', '深呼吸加重', '按壓加重', '姿勢改變加重', '進食後', '前傾坐姿緩解', '休息會緩解', '含 NTG 會緩解'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['冒冷汗', '喘', '噁心嘔吐', '心悸', '頭暈', '暈厥', '咳嗽', '發燒', '咳血', '單側腳腫', '肢體無力或麻', '劇烈嘔吐後發作', '近期感冒或腸胃炎'])]),
      SEC('危險因子', [T('risk', '危險因子', [R.htn, R.dm, R.lipid, R.smoke, R.obese, R.fhx, R.cad, R.cva, R.surg, R.trauma, R.bed, R.vte, R.ca, R.hormone, '古柯鹼或安非他命', R.antico, R.antiplt, '近 2 天用過 PDE5 抑制劑']),
        T('riskAo', '主動脈', ['主動脈瘤或剝離史', 'Marfan 等結締組織病', '主動脈瓣疾病或手術', '主動脈疾病家族史']), PREG]),
      SEC('HEART score', [
        S('heartHx', '病史典型程度', ['低度懷疑', '中度懷疑', '高度懷疑']),
        S('heartEcg', 'ECG', ['正常', '非特異性再極化異常', '明顯 ST 偏移']),
        S('heartTrop', 'Troponin', ['正常', '1–3 倍正常上限', '超過 3 倍']),
        S('wellsLikely', '肺栓塞最可能或同等可能', YN)])],
    scores: ['heart', 'perc', 'wells'],
    peDo: ['雙臂血壓、四肢脈搏', '心音、雜音', '肺音（兩側對稱）', '頸靜脈', '胸壁壓痛、皮疹', '上腹壓痛', '局部神經學', '下肢水腫或 DVT 徵象'],
    peFind: ['雙臂收縮壓差 >20', '胸壁壓痛（重現疼痛）', '新的心雜音', '心包摩擦音', '肺部囉音', '單側呼吸音減弱', '皮下氣腫', '頸靜脈怒張', '單側下肢腫脹', '皮膚濕冷', '脈搏不對稱', '局部神經學異常', '上腹壓痛', '胸壁帶狀皮疹'],
    pocus: [PO.peff, PO.rv, PO.lvsys, PO.aoroot, PO.blines, PO.slide, PO.pleff, PO.dvt],
    orders: ['ECG', 'Troponin', 'CBC/DC', 'BCS', 'CXR'], extra: ['Troponin #2', 'ECG #2', 'ECG 右側與後壁導程', 'D-dimer', 'PT/aPTT', 'NT-proBNP', 'Lipase', 'VBG', 'Lactate', 'urine hCG', 'CTA chest', 'CTA aorta'],
    red: 'ST 上升、撕裂痛、低血壓、雙臂血壓差大或脈搏不對稱、暈厥、局部神經學異常、單側呼吸音消失、劇烈嘔吐後胸痛' },

  { id: 'abd', name: '腹痛', match: /腹痛|下腹|上腹|臍周|腹部|腹脹|腹絞痛|肚子(?:痛|悶|脹|不舒服|不適)|肚痛|胃痛|胃悶|胃脹|便秘|解不出大便|盲腸|闌尾|膽囊|膽結石|胰臟炎|腸阻塞|疝氣|鼠蹊|abd|RLQ|RUQ|LLQ|LUQ|epigastr|appendic|cholecyst|pancreat|ileus/i,
    secs: [
      SEC('發作與性質', [ONSET, ONSET_T,
        M('loc', '位置', ABD_LOC),
        S('migrate', '疼痛轉移', ['有轉移（臍周→右下腹）', '沒有']),
        S('char', '性質', ['絞痛', '悶痛', '脹痛', '刺痛', '燒灼', '撕裂痛']),
        M('rad', '放射', ['背部', '右肩', '左肩', '胸部', '鼠蹊', '沒有']),
        SEV, PATTERN,
        M('aggr', '誘發或緩解', ['進食後加重', '空腹加重', '走路震動會痛', '解便後緩解', '嘔吐後緩解'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['噁心', '嘔吐', '食慾差', '發燒', '腹瀉', '便秘', '排氣排便停止', '黑便', '血便', '吐血', '解尿疼痛', '血尿', '黃疸', '腹脹', '胸悶或冒冷汗', '暈厥或快昏倒']),
        T('abdM', '男性', ['陰囊或睪丸痛', '陰囊腫脹'], { show: (A, p) => notF(p) })]),
      SEC('婦科', [LMP_F, PREG,
        T('gyn', '婦科', ['陰道出血', '分泌物異常', '子宮外孕或輸卵管手術史', '使用 IUD'], { show: (A, p) => fertile(p) })]),
      SEC('病史', [T('risk', '相關病史', ['腹部手術史', '已知主動脈瘤', '膽結石', '胰臟炎病史', '肝硬化或肝癌', '飲酒', R.af, R.dm, '消化性潰瘍', '長期 NSAID', '腎結石', '免疫低下', R.antico])]),
      SEC('Alvarado 用的 PE 與檢驗', [S('abdPe', '腹部 PE', PE_OPTS, { show: appyArea }), S('wbc10', 'WBC >10,000', YN, { show: appyArea }), S('leftShift', 'Left shift（中性球 >75%）', YN, { show: appyArea })])],
    scores: ['alvarado'],
    peDo: ['壓痛位置', '反彈痛', 'Murphy sign', 'McBurney point', 'CVA knocking', '腸音', '腹部搏動性腫塊', '疝氣好發處', '睪丸（男性）', '骨盆檢查（女性下腹痛）', '肛診（疑出血）'],
    peFind: ['上腹壓痛', '右上腹壓痛', '左上腹壓痛', 'RLQ 壓痛', '左下腹壓痛', '下腹壓痛', '瀰漫性壓痛', '反彈痛', '肌肉僵硬（guarding）', 'Murphy sign 陽性', 'CVA knocking 陽性', '腸音減弱', '腸音亢進', '腹脹', '腹部搏動性腫塊', '痛與壓痛不成比例', '鼠蹊部腫塊（疝氣）', '睪丸壓痛', '子宮頸舉痛', '肛診血便或黑便'],
    pocus: [PO.gs, PO.gbwall, PO.murphy, PO.hydro, PO.aaa, PO.ff, PO.iup],
    orders: ['CBC/DC', 'CRP', 'BCS', 'GOT/GPT', 'T-bil', 'Lipase', 'U/A'], extra: ['urine hCG', 'ECG', 'Troponin', 'Abdominal sono', 'KUB', 'CXR', 'CT abdomen/pelvis with contrast', 'CTA aorta', 'CTA abdomen/pelvis with contrast', 'Lactate', 'VBG', 'Finger-stick glucose', 'PT/aPTT', 'Type & screen', 'Pelvic sono', 'Scrotal doppler sono', 'Blood culture ×2'],
    red: '腹膜炎徵象、低血壓、50 歲以上劇烈腹痛（AAA）、痛與壓痛不成比例（腸缺血）、育齡女性先驗孕（子宮外孕）、突發單側下腹痛伴嘔吐（卵巢或睪丸扭轉）、上腹痛想心肌梗塞' },

  { id: 'head', name: '頭痛', match: /(?:^|[^骨指趾舌乳龜拳肩])頭(?:部)?(?:很|好|劇)?痛|頭脹|headache|migraine/i,
    secs: [
      SEC('發作與性質', [ONSET,
        S('headOnset', '多快到最痛', ['數秒內最痛（雷擊型）', '1 小時內最痛', '超過 1 小時', '漸進數天']),
        S('headPrior', '和以往頭痛比較', ['第一次這樣痛', '和以往相同', '和以往不同或更嚴重']),
        M('loc', '位置', ['前額', '頭頂', '後腦', '單側', '雙側', '眼眶周圍', '整個頭']),
        S('char', '性質', ['脈動性', '緊繃壓迫', '刺痛', '爆裂']),
        SEV, COURSE,
        M('aggr', '誘發或緩解', ['咳嗽或用力時加重', '躺下加重', '站起來加重', '睡眠中痛醒', '光線聲音會加重', '止痛藥有效'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['這輩子最痛', '用力或運動時發作', '目擊意識喪失', '發燒', '頸部痛或僵硬', '噁心嘔吐', '畏光', '視力模糊或複視', '眼紅眼痛', '意識改變', '肢體無力或麻', '講話不清', '抽搐', '近期頭部外傷', '皮疹', '咀嚼時下顎痠'])]),
      SEC('背景', [T('risk', '背景', ['偏頭痛病史', R.htn, '癌症或免疫低下', '動脈瘤、SAH 或腦手術史', '50 歲以後才開始的新頭痛', '同住者也不適（疑一氧化碳）']), ANTICO, PREG]),
      SEC('Ottawa SAH', [S('peNeck', '頸部屈曲 PE', PE_OPTS)])],
    scores: ['osah'],
    peDo: ['頸部僵硬', '瞳孔、光反射', '顏面對稱', '四肢肌力', 'Finger-nose-finger', '視力、眼底（疑顱內壓高）', '結膜、眼壓（眼痛時）', '顳動脈壓痛（≥50 歲）'],
    peFind: ['頸部僵硬', '頸部屈曲受限', '瞳孔不等大', '顏面不對稱', '單側肌力下降', '辨距不良', '視乳突水腫', '結膜充血', '顳動脈壓痛', '皮疹'],
    orders: [], extra: ['Brain CT（non-contrast）', 'CTA head & neck', 'CT venography with contrast', 'CSF study（LP）', 'CBC/DC', 'BCS', 'PT/aPTT', 'CRP', 'ESR', 'COHb', 'urine hCG', '眼壓測量'],
    red: '雷擊型頭痛、發燒加頸部僵硬、神經學異常、意識改變、50 歲以上新發頭痛（想巨細胞動脈炎：太陽穴痛、咀嚼痠痛、視力症狀，抽 ESR、CRP）、使用抗凝血劑、懷孕或產後、單眼視力下降、頭痛合併單眼紅痛（急性青光眼）、疑一氧化碳' },

  { id: 'dizzy', name: '頭暈／眩暈', match: /頭暈|頭昏|眩暈|暈眩|天旋地轉|走路不穩|站不穩|dizz|vertigo/i,
    secs: [
      SEC('哪一種暈', [S('vtype', '哪一種暈', ['天旋地轉', '頭重腳輕', '快昏倒', '走路不穩']),
        TM('lkw', '最後正常時間（LKW）'), ONSET_T,
        S('dzPattern', '持續或陣發', ['持續', '陣發']),
        S('dzDur', '每次多久', ['數秒', '數分鐘', '數小時以上'], { show: A => A.dzPattern === '陣發' }),
        M('dzTrigger', '誘發', ['轉頭或翻身', '站起來', '沒有特別誘因']),
        S('gait', '能否獨立行走', ['可正常走', '要扶才能走', '無法站立或行走'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['噁心嘔吐', '耳鳴或耳悶', '新的單側聽力下降', '耳痛或耳朵水泡', '複視', '講話不清', '吞嚥困難', '顏面麻木或嘴歪', '肢體無力或麻', '頭痛', '頸部痛', '暈厥', '胸痛或心悸', '喘', '腹痛或背痛', '黑便'])]),
      SEC('背景', [T('risk', '背景', [R.htn, R.dm, R.af, '中風病史', R.antico, '新用或調整降壓藥', '曾有類似發作', '近期頭部外傷', '同住者也不適（疑一氧化碳）']), PREG]),
      SEC('HINTS（急性持續性眩暈且有眼振時）', [
        S('hintsHit', '甩頭試驗', ['單側異常（有矯正性掃視）', '雙側正常', '雙側異常', '無法評估'], { show: A => A.dzPattern !== '陣發' }),
        S('hintsNys', '眼振', ['單一方向水平', '方向改變、垂直或純旋轉', '沒有眼振', '無法評估'], { show: A => A.dzPattern !== '陣發' }),
        S('hintsSkew', 'Skew deviation', ['沒有', '有', '無法評估'], { show: A => A.dzPattern !== '陣發' })])],
    scores: ['hints'],
    peDo: ['眼振、HINTS', 'Finger-nose-finger', 'Romberg', '獨立站立、步態', 'Tandem gait', '構音、顏面', '四肢肌力', 'Dix-Hallpike（姿勢誘發時）', 'Supine roll test', '聽力、外耳', '姿勢性血壓'],
    peFind: ['水平眼振', '方向改變眼振', '垂直眼振', '辨距不良', 'Romberg 陽性', '無法獨立站立或行走', '無法 tandem gait', '構音不清', '單側無力', '複視', 'Dix-Hallpike 陽性', 'Supine roll test 陽性', '單側聽力下降', '外耳水泡', '姿勢性低血壓'],
    orders: ['Finger-stick glucose', 'ECG', 'CBC/DC', 'BCS'], extra: ['PT/aPTT', 'Brain CT（non-contrast）', 'CTA head & neck', 'Brain MRI（non-contrast）', 'Troponin', 'COHb', 'urine hCG', 'Abdominal sono', 'CTA aorta'],
    red: '神經學異常且 LKW 24 小時內 → 院內 stroke 流程；無法獨立站立、新發單側聽損、新發頭頸痛、暈厥、胸痛、黑便；CT 陰性不排除後循環中風；頭暈合併腹痛或背痛：先排 AAA、子宮外孕（育齡女性先驗孕）；合併喘：想肺栓塞' },

  { id: 'syncope', name: '暈厥', match: /^(?![\s\S]*(?:車禍|(?:撞|摔|跌|被打|打到|打架).{0,6}(?:昏|暈|失去意識|意識喪失)|偏癱|半身不遂|失語|口齒不清|[講說]話不清|[左右單半一].{0,3}無力|肢.{0,2}無力|手腳無力|抽搐|癲癇|痙攣))[\s\S]*(?:暈倒|昏倒|暈厥|昏厥|失去意識|意識喪失|突然倒下|\bLOC\b|faint|syncope)/i,
    secs: [
      SEC('經過', [TM('onset', '發生時間'),
        S('posture', '當時在做什麼', ['久站或悶熱', '站著', '坐著', '躺著', '運動中', '站起來時', '排尿或排便時', '咳嗽時', '疼痛、驚嚇或抽血']),
        M('prodrome', '前驅症狀', ['頭暈', '冒冷汗', '眼前發黑', '噁心', '沒有']),
        S('recover', '多久恢復', ['1 分鐘內', '1–5 分鐘', '超過 5 分鐘', '還沒完全恢復']),
        S('witness', '有人目擊', YN)]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['抽搐動作', '尿失禁', '咬舌', '醒後混亂', '頭部撞擊', '胸痛', '喘', '心悸', '黑便', '單側腳腫', '咳血', '突發劇烈頭痛', '突發腹痛或背痛', '肢體無力或麻'])]),
      SEC('背景', [T('risk', '背景', [R.chf, R.cad, '心律不整或節律器', '結構性心臟病', '家族猝死史', R.vte, R.surg, R.bed, R.ca, R.hormone, R.antico, '新藥或調整藥物', '脫水或進食少', '曾經暈厥'])]),
      SEC('女性', [LMP_F, PREG, S('vagBleed', '陰道出血', YN, { show: (A, p) => fertile(p) })]),
      SEC('San Francisco Syncope Rule', [S('syncEcg', 'ECG', ['正常', '異常（非竇性或新變化）']), S('hct30', 'Hct <30%', YN)])],
    scores: ['sfsr'],
    peDo: ['姿勢性血壓', '雙臂血壓', '心音、雜音', '腹部（壓痛、搏動）', '下肢 DVT 徵象', '神經學檢查', '頭部外傷', '肛診（疑出血）'],
    peFind: ['姿勢性低血壓', '雙臂收縮壓差 >20', '心雜音', '結膜蒼白', '腹部壓痛', '腹部搏動性腫塊', '單側下肢腫脹', '神經學異常', '頭皮血腫或撕裂傷', '舌咬傷', '肛診黑便'],
    pocus: [PO.peff, PO.rv, PO.lvsys, PO.aoroot, PO.aaa, PO.ff, PO.ivcflat, PO.dvt],
    orders: ['ECG', 'Finger-stick glucose', 'CBC/DC', 'BCS'], extra: ['urine hCG', 'Troponin', 'NT-proBNP', 'D-dimer', 'CXR', 'PT/aPTT', 'VBG', 'Lactate', 'Brain CT（non-contrast）', 'CTA chest', 'CTA aorta'],
    red: '運動中或平躺時暈厥、無前驅、ECG 異常、心衰或結構性心臟病、胸痛、心悸、喘、突發腹背痛或頭痛、家族猝死史、低血壓、黑便、可能懷孕' },

  { id: 'stroke', name: '肢體無力（疑中風）', match: /單側(?:無力|麻|肢體|手腳)|半側(?:無力|麻|肢體)|半邊(?:無力|麻|手腳)|偏癱|半身不遂|一側(?:無力|麻|肢體|手腳)|[左右](?:側|半身|邊)?(?:肢體|手腳|上肢|下肢|手臂|大腿|小腿|手|腳|腿)?(?:無力|麻)|肢.{0,2}無力|手腳(?:無力|麻)|手臂無力|^\s*手臂麻|單側手臂(?:無力|麻)|雙(?:腿|腳|下肢)(?:無力|麻)|(?:arm|leg|limb|side)\s*(?:weakness|numb)|顏面(?:神經)?麻痺|面癱|臉歪|嘴角?歪|麻木|大舌頭|口齒不清|[講說]話不清|[講說]不出話|失語|中風(?!病史|史)|\bTIA\b|\bCVA\b|stroke|hemipar|hemipleg|slurred|aphasia|dysarthria|facial palsy/i,
    secs: [
      SEC('時間', [TM('lkw', '最後正常時間（LKW）'), TM('found', '發現時間'), S('wake', '發現情境', ['睡醒就有', '休息時', '活動時', '不確定']),
        S('strokeCourse', '症狀變化', ['持續未改善', '逐漸惡化', '時好時壞', '明顯改善中', '已完全恢復'])]),
      SEC('症狀', [M('deficit', '症狀', ['單側無力', '單側麻木', '講話不清', '失語', '嘴歪', '視野缺損', '複視', '頭暈', '吞嚥困難', '走路不穩', '意識改變']),
        S('side', '側別', ['左', '右', '雙側']),
        T('bilat', '雙側無力時', ['背痛或大小便異常', '由下往上進展', '眼皮下垂或越用越無力', '近期感冒或腸胃炎'], { show: A => A.side === '雙側' }),
        N('nihss', 'NIHSS', '分')]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['頭痛', '突發劇烈頭痛', '嘔吐', '抽搐', '頸部痛', '胸痛', '撕裂樣背痛', '心悸', '發燒'])]),
      SEC('背景', [T('risk', '背景', [R.af, '中風或 TIA 病史', R.htn, R.dm]),
        T('lyticRisk', '近期出血與手術', ['近期手術或出血', '近期頭部外傷', '曾顱內出血、腦瘤或 AVM']),
        ANTICO, ANTICO_LAST, S('mrs', '發病前自理', ['完全自理', '部分需協助', '完全依賴']), N('wt', '體重', 'kg'), PREG])],
    scores: [],
    peDo: ['NIHSS', '顏面', '四肢肌力', '構音', '視野', '眼球凝視', '單側忽略', 'Finger-nose-finger', '心律、雙臂血壓'],
    peFind: ['右側肢體無力', '左側肢體無力', '中樞型顏面麻痺', '周邊型顏面麻痺（額肌也無力）', '構音不清', '失語', '視野缺損', '眼睛偏向一側', '單側忽略', '感覺異常', '辨距不良', '心律不整', '雙臂收縮壓差 >20'],
    orders: ['Finger-stick glucose', 'Brain CT（non-contrast）', 'CBC/DC', 'BCS', 'PT/aPTT', 'ECG'], extra: ['CTA head & neck', 'CT perfusion with contrast', 'CT venography with contrast', 'Brain MRI（non-contrast）', 'Troponin', 'urine hCG'],
    red: 'LKW 24 小時內（含睡醒發現、LKW 不明）→ 院內 stroke 流程；意識下降、突發劇烈頭痛、胸背撕裂痛、使用抗凝血劑要立即告知上級；額肌也無力或耳部水泡，排除中風後改用耳鼻喉套餐' },

  { id: 'sob', name: '呼吸喘', match: /喘|呼吸困難|呼吸急促|呼吸短促|呼吸不順|呼吸費力|呼吸窘迫|吸不到氣|氣促|dyspnea|\bSOB\b|咳血|痰中帶血|血痰|hemoptysis/i,
    secs: [
      SEC('發作', [ONSET, ONSET_T, COURSE,
        M('when', '什麼時候喘', ['活動時', '躺下（端坐呼吸）', '夜間醒來（PND）', '休息時也喘']),
        M('sobTrig', '誘因', ['感冒或感染', '漏吃藥', '漏洗腎', '吃太鹹或水喝多', '接觸過敏原', '吸入煙霧或氣體', '嗆到', '沒有特別誘因'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['咳嗽', '有痰', '發燒', '胸痛', '喘鳴', '咳血', '下肢水腫', '單側腳腫', '體重增加', '說話困難', '意識改變', '嘴唇或舌頭腫', '全身蕁麻疹或癢', '吞嚥困難或流口水', '暈厥', '心悸', '四肢無力或眼皮下垂'])]),
      SEC('背景', [T('risk', '背景', ['COPD', '氣喘', R.chf, '冠心病', '腎病或透析', R.smoke, R.surg, R.trauma, R.bed, R.vte, R.ca, R.hormone, '免疫低下', '使用 ACEI', '曾因喘插管或住加護']), PREG]),
      SEC('Wells／CURB-65', [S('wellsLikely', '肺栓塞最可能或同等可能', YN), S('bun19', 'BUN >19 mg/dL', YN)])],
    scores: ['perc', 'wells', 'curb'],
    peDo: ['嘴唇、舌頭、咽喉', '呼吸音（兩側對稱）', '輔助呼吸肌', '氣管位置、皮下氣腫', '頸靜脈', '下肢水腫、單側腳腫', '心音'],
    peFind: ['吸氣喘鳴（stridor）', '嘴唇舌頭腫', '喘鳴（wheezing）', '囉音（crackles）', '單側呼吸音減弱', '雙側呼吸音減弱', '氣管偏移', '皮下氣腫', '使用輔助呼吸肌', '頸靜脈怒張', '下肢水腫', '單側下肢腫脹', '蕁麻疹', '發紺', '說話斷續'],
    pocus: [PO.blines, PO.slide, PO.pleff, PO.consol, PO.peff, PO.rv, PO.lvsys, PO.ivcflat, PO.ivcfull, PO.dvt],
    orders: ['CXR', 'VBG', 'CBC/DC', 'BCS', 'ECG'], extra: ['NT-proBNP', 'Troponin', 'D-dimer', 'ABG', 'CRP', 'Procalcitonin', 'Lactate', 'Blood culture ×2', 'Sputum culture', '流感快篩', 'COVID 快篩', 'PT/aPTT', 'urine hCG', 'CTA chest'],
    red: 'SpO₂ 低、說話困難、意識改變、呼吸變淺變慢、吸氣喘鳴、流口水、嘴唇舌頭腫、單側呼吸音消失、低血壓' },

  { id: 'fever', name: '發燒', match: /發燒|發高燒|高燒|發熱|畏寒|發冷|寒顫|fever|febrile|chills|\bFUO\b/i,
    secs: [
      SEC('發燒', [TM('onset', '燒幾天', '例：3 天、昨晚開始'), N('tmax', '最高體溫', '℃'), S('antipyretic', '吃過退燒藥', YN),
        TM('antipyreticT', '上次退燒藥時間', '例：19:00', { show: A => A.antipyretic === '是' }),
        S('adl', '活動力', ['和平常一樣', '變差但能自理', '臥床需要協助'])]),
      SEC('各系統', [T('sx', '症狀', ['寒顫', '咳嗽有痰', '喉嚨痛', '吞嚥困難或流口水', '流鼻水', '喘', '胸痛', '腹痛', '腹瀉', '嘔吐', '黃疸或茶色尿', '解尿疼痛或頻尿', '腰背痛', '頭痛', '頸部僵硬', '意識改變', '抽搐', '皮疹', '瘀點紫斑或牙齦出血', '皮膚紅腫熱痛', '疼痛遠超過外觀', '關節腫痛', '肌肉痛或後眼窩痛'])]),
      SEC('背景', [T('risk', '背景', [R.dm, '免疫低下（化療、類固醇、移植）', '脾臟切除', '肝硬化', '透析', '近期住院或手術', '留置導管', '人工瓣膜或植入物', '靜脈藥物使用', '長照機構或臥床', '近期旅遊', '接觸生病的人', '動物、蟲咬或野外活動', '高溫環境或劇烈活動後', '甲狀腺亢進', '抗精神病或血清素藥', '近期新藥']),
        TX('chemoLast', '上次化療距今', '例：7 天', { show: triY('risk', '免疫低下（化療、類固醇、移植）') }),
        LMP_F, PREG])],
    scores: ['qsofa'],
    peDo: ['咽喉', '肺音', '心音、雜音', '腹部壓痛', 'CVA knocking', '脊椎壓痛', '皮膚和傷口', '焦痂（腋下、鼠蹊、腰帶處）', '會陰、肛周', '導管周圍', '關節', '頸部僵硬', '意識', '四肢末梢溫度'],
    peFind: ['咽喉紅腫', '扁桃腺化膿', '張口困難或懸雍垂偏移', '肺部囉音', '新的心雜音', '腹部壓痛', 'Murphy sign 陽性', '黃疸', 'CVA knocking 陽性', '脊椎壓痛', '皮膚紅腫熱痛', '會陰或肛周紅腫', '皮疹', '瘀點或紫斑', '焦痂', '關節紅腫', '頸部僵硬', '導管周圍紅腫', '四肢冰冷或皮膚花斑'],
    pocus: [PO.consol, PO.blines, PO.pleff, PO.gbwall, PO.hydro, PO.absc, PO.ivcflat],
    orders: ['CBC/DC', 'CRP', 'BCS', 'U/A', 'CXR'], extra: ['Blood culture ×2', 'Lactate', 'Urine culture', 'Procalcitonin', 'GOT/GPT', 'T-bil', 'PT/aPTT', 'VBG', '流感快篩', 'COVID 快篩', 'Dengue NS1', 'Sputum culture', 'CSF study（LP）', 'urine hCG'],
    red: '低血壓、意識改變、qSOFA ≥2（<2 不排除敗血症）、免疫低下或化療後發燒、脾臟切除、疼痛遠超外觀、瘀點紫斑、發燒加頸部僵硬、吞嚥困難或流口水' },

  { id: 'pedsfever', name: '兒童發燒', match: null,
    secs: [
      SEC('發燒', [TM('onset', '燒幾天', '例：3 天、昨晚開始'), N('tmax', '最高體溫', '℃'), S('tmethod', '怎麼量', ['肛溫', '耳溫', '額溫', '腋溫', '沒量（摸起來燙）']), S('antipyretic', '吃過退燒藥', YN),
        S('afterAP', '退燒後活動力', ['回到平常', '仍然差'], { show: A => A.antipyretic === '是' })]),
      SEC('精神與進食', [S('activity', '活動力', ['正常', '玩得少但會玩', '一直想睡但叫得醒', '難叫醒或軟趴趴']),
        S('cry', '哭聲與安撫', ['正常好安撫', '哭聲微弱', '高音尖哭', '哭不停難安撫'], { show: ageLt(3) }),
        S('intake', '進食喝奶', ['正常', '減少', '幾乎不吃不喝']), S('urine', '尿量', ['正常', '減少', '幾乎沒尿'])]),
      SEC('症狀', [T('sx', '症狀', ['咳嗽', '流鼻水', '喘或呼吸急促', '耳朵痛或拉耳朵', '喉嚨痛', '吞嚥困難或流口水', '嘔吐', '持續嘔吐或膽汁色', '腹瀉', '血便', '解尿哭鬧或尿味重', '皮疹', '壓不退的瘀點紫斑', '口腔潰瘍或手腳紅疹', '雙眼紅或嘴唇紅裂', '抽搐', '肌抽躍（無故驚嚇）', '手腳無力', '發紫、花斑或手腳冰冷', '頸部僵硬', '不肯動某一肢或跛行']),
        S('pedSzNow', '抽搐目前狀態', ['還在抽', '已停、尚未清醒', '已停、逐漸恢復', '已恢復正常'], { show: pedSz }),
        TX('pedSzDur', '抽搐多久', '例：3 分鐘', { show: pedSz }),
        S('pedSzType', '抽搐型態', ['全身', '局部或單側'], { show: pedSz })]),
      SEC('小嬰兒（3 個月內）', [T('neo', '小嬰兒', ['體溫偏低', '皮膚水泡', '臍帶紅腫或滲液', '住過新生兒病房', '母親 GBS 陽性或產時發燒', '母親生殖器疱疹'], { show: ageLt(0.26) })]),
      SEC('背景', [S('vax', '疫苗', ['按時完成', '部分未打', '完全沒打', '不確定']),
        T('risk', '背景', ['早產', '接觸生病的人', '先天性心臟病', '免疫低下或無脾', '泌尿道異常', 'VP shunt 或留置管路', '以前熱性痙攣', '近期打過疫苗', '近期旅遊或蟲咬'])])],
    scores: ['infantFever'],
    peDo: ['精神活力、哭聲', '囟門（嬰兒）', '微血管回填、末梢溫度', '皮膚瘀點', '頸部僵硬', '鼓膜', '咽喉、口腔、手掌腳掌', '肺音、肋間凹陷', '腹部', '關節、肢體活動', '川崎徵象', '脫水徵象', '尿布區'],
    peFind: ['活力差或嗜睡', '微血管回填延遲', '皮膚花斑或手腳冰冷', '呼吸費力（肋凹、鼻翼搧動）', '鼓膜紅腫', '咽喉紅腫', '口腔潰瘍或手腳紅疹', '皮疹', '瘀點', '肺部囉音', '脫水徵象', '囟門膨出', '頸部僵硬', '腹部壓痛', '川崎徵象（眼、唇、手腳、頸）', '關節腫或肢體不動'],
    orders: [], extra: ['CBC/DC', 'CRP', 'Blood culture', 'U/A', 'Urine culture', '導尿取尿', 'BCS', 'Finger-stick glucose', 'Lactate', 'VBG', 'CXR', '流感快篩', 'COVID 快篩', 'RSV 快篩', 'Adenovirus 快篩', 'Strep A 快篩', 'Dengue NS1', 'Procalcitonin', 'Stool routine', 'CSF study（LP）', 'Abdominal sono', 'Cardiac echo', 'urine hCG'],
    red: '3 個月以下發燒或體溫偏低、活力差或難叫醒、呼吸費力、皮膚花斑、瘀點紫斑壓不退、囟門膨出、抽搐持續、脫水、腸病毒重症前兆（嗜睡、肌抽躍、持續嘔吐、手腳無力、呼吸急促）、發燒 ≥5 天想到川崎病' },

  { id: 'gi', name: '嘔吐腹瀉', match: /嘔吐|吐(?!血|痰)|噁心|腹瀉|拉肚子|下痢|水瀉|腸胃炎|腸胃型|食物中毒|N\/V|vomit|diarr/i,
    secs: [
      SEC('經過', [ONSET, COURSE, N('vomitN', '嘔吐次數', '次'), N('stoolN', '腹瀉次數', '次／天'),
        M('stool', '糞便', ['水便', '黏液', '血便', '黑便']),
        M('vomitus', '嘔吐物', ['食物', '膽汁', '糞便味', '咖啡渣', '鮮血']),
        S('poIntake', '能否喝水進食', ['正常', '只能少量', '喝水也吐'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['腹痛', '發燒', '尿量減少', '口乾', '頭暈站不穩', '暈厥', '排氣排便停止', '腹脹', '胸悶或冒冷汗', '吐後劇烈胸痛', '頭痛或頸部僵硬', '眼痛或視力模糊', '意識改變', '近期頭部外傷']),
        M('loc', '腹痛位置', ABD_LOC, { show: triY('sx', '腹痛') }),
        T('giPed', '幼兒', ['陣發性哭鬧縮腿', '果醬樣血便'], { show: (A, p) => { const a = parseAge(p.age); return a != null && a <= 5; } })]),
      SEC('接觸史', [T('expo', '接觸史', ['吃了不潔食物', '同食者也有症狀', '近期旅遊', '近期抗生素', '近期住院或住機構'])]),
      SEC('背景', [T('risk', '背景', ['腹部手術史', '疝氣', R.dm, '免疫低下', '誤食或服藥過量']), LMP_F, PREG])],
    scores: [],
    peDo: ['脫水徵象', '姿勢性血壓', '腹部壓痛', '腸音', '疝氣好發處', '頸部僵硬、意識', '肛診（疑出血）'],
    peFind: ['口乾、皮膚彈性差', '姿勢性低血壓', '腹部壓痛', '反彈痛或肌肉僵硬', '腸音亢進', '腸音減弱', '腹脹', '鼠蹊部腫塊（疝氣）', 'CVA knocking 陽性', '頸部僵硬', '意識改變', '肛診血便或黑便'],
    pocus: [PO.ivcflat],
    orders: ['BCS', 'CBC/DC'], extra: ['Finger-stick glucose', 'VBG', 'ECG', 'urine hCG', 'CRP', 'Lipase', 'GOT/GPT', 'Lactate', 'Stool routine', 'Stool culture', 'U/A', 'KUB', 'CT abdomen/pelvis with contrast'],
    red: '血便、嚴重脫水、高齡、持續嘔吐、腹膜炎徵象；膽汁性嘔吐或排氣排便停止（腸阻塞）；吐後劇烈胸痛（食道破裂）；老人上腹不適加嘔吐要做 ECG；糖尿病嘔吐想 DKA；嘔吐加頭痛或眼痛先排中樞和青光眼' },

  { id: 'gib', name: '消化道出血', match: /吐血|嘔血|黑便|柏油便|大便.{0,2}[黑血]|血便|便血|解血(?!尿)|肛門出血|咖啡渣|消化道出血|melena|hematemesis|hematochezia|GI ?bleed|UGIB|LGIB/i,
    secs: [
      SEC('出血', [ONSET, TM('lastBleed', '最後一次出血'), M('gibType', '型態', ['吐鮮血', '咖啡渣嘔吐物', '黑便', '鮮紅血便', '暗紅血便']),
        N('times', '次數', '次'), S('gibAmount', '量', ['血絲或少量', '數口或約一杯', '一碗以上', '無法估計']),
        S('bleedTrend', '趨勢', ['越來越多', '穩定', '減少', '已停'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['頭暈', '暈厥', '心悸', '冒冷汗', '喘', '腹痛', '胸痛', '發燒', '意識改變', '體重減輕'])]),
      SEC('背景', [T('risk', '背景', [R.antico, R.antiplt, '長期 NSAID', '肝硬化', '食道靜脈曲張', '消化性潰瘍', '飲酒', '曾經出血', R.chf, '主動脈瘤或人工血管手術', '近期內視鏡或腹部手術', '凝血異常', '鐵劑或鉍劑'])]),
      SEC('Glasgow-Blatchford 用的檢驗', [N('gbsBun', 'BUN', 'mg/dL'), N('gbsHb', 'Hb', 'g/dL')])],
    scores: ['gbs'],
    peDo: ['姿勢性血壓（血壓已低不做）', '結膜蒼白', '腹部壓痛', '肛診', '肝硬化徵象', '口鼻咽（出血來源）'],
    peFind: ['結膜蒼白', '姿勢性低血壓', '皮膚濕冷', '腹部壓痛', '腹膜炎徵象', '肛診黑便', '肛診鮮血', '痔瘡或肛裂', '黃疸', '蜘蛛痣', '腹水'],
    pocus: [PO.ivcflat, PO.ff],
    orders: ['CBC/DC', 'BCS', 'PT/aPTT', 'Type & screen'], extra: ['Lactate', 'Hb 追蹤', 'VBG', 'GOT/GPT', 'T-bil', 'ECG', 'Troponin', 'CXR', '鼻胃管', 'CTA abdomen/pelvis with contrast', 'urine hCG'],
    red: '低血壓、心跳快、暈厥、大量吐血、持續出血；肝硬化吐血（靜脈曲張）、抗凝血劑、主動脈手術史（主動脈腸瘻）；血便合併不穩要想上消化道出血；幼兒血便想腸套疊' },

  { id: 'gu', name: '泌尿', match: /解尿|排尿|小便|尿痛|尿急|血尿|尿血|頻尿|尿不出|解不出尿|尿滯留|尿管|尿道|腎結石|輸尿管結石|尿路結石|腎絞痛|泌尿道感染|腎盂腎炎|膀胱炎|攝護腺|睪丸|陰囊|陰莖|包皮|勃起|會陰|dysuria|hematuria|flank|renal colic|urinary retention|\bUTI\b|Foley|testic|scrot|priapism/i,
    secs: [
      SEC('症狀', [ONSET, ONSET_T, M('uri', '症狀', ['解尿疼痛', '頻尿', '急尿', '血尿', '腰痛', '恥骨上痛', '陰囊或睪丸痛', '尿不出來']),
        S('guSide', '疼痛側別', ['左', '右', '雙側'], { show: A => (A.uri || []).some(x => x === '腰痛' || x === '陰囊或睪丸痛') }),
        S('flankType', '腰痛型態', ['一陣一陣絞痛', '持續悶痛', '持續劇痛'], { show: A => (A.uri || []).includes('腰痛') }),
        TM('lastVoid', '最後一次解尿', '例：19:00', { show: A => (A.uri || []).includes('尿不出來') }), SEV]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['發燒', '寒顫', '噁心嘔吐', '痛到鼠蹊', '分泌物', '尿中有血塊', '會陰紅腫劇痛', '暈厥或快昏倒']),
        T('retn', '尿滯留', ['鞍區麻木', '下肢麻木或無力', '排便失禁'], { show: A => (A.uri || []).includes('尿不出來') }),
        T('guM', '男性', ['陰囊紅腫', '陰莖持續勃起', '包皮退不回去', '陰莖或陰囊外傷'], { show: (A, p) => notF(p) }),
        T('guF', '女性', ['陰道出血', '下腹痛'], { show: (A, p) => fertile(p) })]),
      SEC('背景', [T('risk', '背景', ['腎結石病史', '反覆泌尿道感染', '單腎或移植腎', '留置尿管', '免疫低下', '已知主動脈瘤', R.dm, R.antico]),
        T('riskM', '男性背景', ['攝護腺肥大', '近期感冒藥或抗組織胺'], { show: (A, p) => notF(p) }), LMP_F, PREG])],
    scores: [],
    peDo: ['CVA knocking', '恥骨上壓痛', '腹部壓痛', '腹部搏動性腫塊（年長腎絞痛）', '陰囊、提睪反射（男性）', '會陰皮膚', '尿滯留時：下肢肌力、鞍區感覺、肛門張力'],
    peFind: ['CVA knocking 陽性', '恥骨上壓痛', '膀胱漲', '陰囊腫脹或壓痛', '睪丸位置偏高或橫位', '提睪反射消失', '會陰紅腫或皮膚壞死', '包皮嵌頓', '攝護腺壓痛', '腹部搏動性腫塊', '下肢無力', '鞍區感覺異常', '肛門張力下降'],
    pocus: [PO.hydro, PO.bladder, PO.aaa],
    orders: ['U/A'], extra: ['CBC/DC', 'CRP', 'BCS', 'Urine culture', 'KUB', 'Renal sono', 'CT KUB（non-contrast）', 'Scrotal doppler sono', 'Bladder sono', 'Foley 導尿', 'urine hCG', 'Blood culture ×2', 'Lactate', 'CT abdomen/pelvis with contrast', 'CTA aorta', 'L-spine MRI（non-contrast）'],
    red: '發燒加腰痛（腎盂腎炎、阻塞性尿路感染）、急性陰囊痛（睪丸扭轉，不等影像先找泌尿科）、會陰紅腫劇痛（Fournier）、年長腎絞痛先排 AAA、尿滯留加鞍區麻木或下肢無力（馬尾）、持續勃起' },

  { id: 'back', name: '腰背痛', match: /^(?![\s\S]*(?:血尿|尿痛|解尿疼痛|解尿痛|頻尿|dysuria|hematuria))[\s\S]*(?:背痛|背部.{0,2}痛|下背|腰背|後背|腰痛|腰部.{0,2}痛|腰痠|腰酸|閃到腰|坐骨神經|椎間盤|腰椎|尾椎|HIVD|back pain|LBP|lumbago|sciatica)/i,
    secs: [
      SEC('發作與性質', [ONSET, ONSET_T, M('loc', '位置', ['上背', '下背', '單側腰', '脊椎正中']),
        S('char', '性質', ['痠痛僵硬', '抽痛', '電擊或麻感', '絞痛', '撕裂或刀割']),
        M('rad', '放射', ['臀部', '大腿', '小腿以下', '腹部或鼠蹊', '胸部', '沒有']),
        S('radSide', '腿痛側別', ['左', '右', '雙側'], { show: A => ['臀部', '大腿', '小腿以下'].some(x => (A.rad || []).includes(x)) }),
        SEV, COURSE,
        M('trigger', '誘發', ['搬重物', '跌倒或外傷', '沒有明顯誘因']),
        M('aggr', '加重或緩解', ['彎腰或久坐加重', '咳嗽用力加重', '走路加重、坐下緩解', '躺著會緩解', '躺著也不緩解'])]),
      SEC('Red flag', [T('sx', 'Red flag', ['尿不出來或解不乾淨', '大小便失禁', '會陰麻木（馬鞍區）', '雙腳痛或麻', '下肢無力', '暈厥或快昏倒', '撕裂痛', '腳冰冷或蒼白', '發燒', '血尿或解尿疼痛', '體重減輕', '夜間痛或休息也痛', '第一次這樣痛'])]),
      SEC('背景', [LMP_F,
        T('risk', '背景', ['主動脈瘤或主動脈疾病', R.htn, R.smoke, '癌症病史', '靜脈藥物使用', '近期感染或菌血症', '近期脊椎手術或注射', R.dm, '免疫低下', '骨質疏鬆', '長期類固醇', '腎結石病史', R.antico])])],
    scores: [],
    peDo: ['脊椎壓痛、叩痛', 'CVA knocking', '直腿抬高', '下肢肌力和感覺', '反射、Babinski', '鞍區感覺、肛門張力（疑馬尾）', '腹部搏動和股動脈、足背脈搏（疑 AAA）'],
    peFind: ['脊椎壓痛', '椎旁肌肉壓痛', 'CVA knocking 陽性', '直腿抬高陽性', '下肢無力', '感覺異常', '反射減弱', 'Babinski 陽性', '鞍區感覺減退', '肛門張力下降', '膀胱漲', '腹部搏動性腫塊', '雙側脈搏不對稱'],
    pocus: [PO.aaa, PO.hydro],
    orders: [], extra: ['L-spine X-ray', 'U/A', 'CBC/DC', 'CRP', 'ESR', 'BCS', 'PT/aPTT', 'ECG', 'urine hCG', 'Blood culture ×2', 'Post-void residual sono', 'Abdominal sono', 'Renal sono', 'L-spine MRI（non-contrast）', 'Whole spine MRI with contrast', 'CTA aorta', 'Foley 導尿'],
    red: '尿滯留或失禁、會陰麻木、雙腳無力（馬尾）；突發背痛加低血壓、暈厥或腹部搏動（AAA、剝離）；發燒、靜脈藥物、近期脊椎處置（脊椎感染）；抗凝血劑加腳無力（硬脊膜外血腫）' },

  { id: 'headinjury', name: '頭部外傷', match: /頭部(?:外傷|受傷|撞|挫傷|裂傷|撕裂|鈍傷|傷口|流血|血腫|擦傷)|頭外傷|頭皮(?!癢|屑|紅|疹|膿|帶狀|水泡|皮蛇)|[撞摔跌敲碰]到頭|撞頭|頭撞|(?:^|[^骨指趾舌乳龜拳肩鼻手腳])頭.{0,2}流血|額頭.{0,2}傷|前額.{0,3}(?:傷|撞|腫)|後腦.{0,2}(?:撞|腫|傷)|head injury|head trauma|head contusion|head\s*(?:hit|strike|lacer)|hit\s*(?:his\s*|her\s*|the\s*)?head|scalp|腦震盪|concussion/i,
    secs: [
      SEC('受傷', [S('hiMech', '機轉', ['站立高度跌倒', '高處跌落（≥3 呎約 1 公尺或 5 階）', '行人被車撞', '被拋出車外', '機車或腳踏車', '被打', '其他']),
        S('fallCause', '為什麼跌倒', ['滑倒或絆倒', '頭暈', '突然昏倒', '肢體無力', '胸痛或心悸', '不記得'], { show: A => /跌/.test(A.hiMech || '') }),
        TM('onset', '受傷時間')]),
      SEC('症狀', [T('sx', '症狀', ['意識喪失', '失憶', '受傷前失憶 ≥30 分鐘', '嘔吐 ≥2 次', '頭痛', '意識混亂', '抽搐', '視力模糊', '頸部痛', '肢體麻或無力'])]),
      SEC('背景', [T('risk', '背景', [R.antiplt, '凝血異常', '飲酒']), ANTICO, ANTICO_LAST]),
      SEC('Canadian CT Head Rule', [S('cchrGcs2h', '受傷滿 2 小時 GCS <15', ['是', '否', '未滿 2 小時']), S('cchrPe', '頭皮與顱底徵象 PE', PE_OPTS)]),
      SEC('傷口', [TETANUS({ show: (A, p) => peTick(p, '頭皮撕裂傷') })])],
    scores: ['cchr'],
    peDo: ['GCS', '瞳孔', '頭皮', '顱底骨折徵象', '頸椎壓痛', '神經學檢查'],
    peFind: ['頭皮血腫', '頭皮撕裂傷', '疑凹陷或開放性顱骨骨折', '熊貓眼', 'Battle sign', '耳鼻流出清澈液體', '鼓膜後出血', '瞳孔不等大', '局部神經學異常', '頸椎壓痛'],
    orders: [], extra: ['Brain CT（non-contrast）', 'C-spine CT（non-contrast）', 'C-spine X-ray', 'Finger-stick glucose', 'CBC/DC', 'PT/aPTT', 'Ethanol', 'Tetanus toxoid'],
    red: 'GCS 下降、瞳孔不等大、使用抗凝血劑、顱底骨折徵象、抽搐、持續嘔吐、神經學異常、頸椎壓痛' },

  { id: 'limb', name: '四肢疼痛／扭傷', match: /^(?![\s\S]*(?:胸痛|胸悶|胸背|chest|喘|呼吸|車禍|摔車|高處|暈倒|昏倒|偏癱|口齒不清|[講說]話不清|[講說]不出話|嘴角?歪|臉歪|失語|中風|stroke|\bCVA\b|[左右單半一](?:側|邊|半身)?(?:肢體|手腳|上肢|下肢|手臂|大腿|小腿|手|腳|腿)?(?:無力|麻)|肢.{0,2}無力|手臂無力|^\s*手臂麻|(?:arm|leg|limb|side)\s*(?:weakness|numb)|腰痛|腰痠|腰酸|下背|背痛|坐骨|撕裂|割傷|擦傷|刀傷|刺傷|咬傷|傷口|蜂窩|cellulitis))[\s\S]*(?:扭傷|扭到|踝|膝|手腕|手肘|肩膀|肩痛|髖|小腿痛|小腿腫|小腿緊|大腿痛|腳痛|腿痛|手痛|手指痛|手指腫|腳趾痛|腳趾腫|手臂|腳腫|腿腫|下肢痛|下肢疼痛|下肢腫|上肢痛|上肢疼痛|四肢痛|四肢疼痛|腳冰|手冰|肢體冰|腳發黑|關節|痛風|脫臼|sprain|ankle|knee|wrist|elbow|shoulder|\bhip\b|calf|leg pain|leg swelling|arm pain|limb|DVT|gout)/i,
    secs: [
      SEC('發作', [S('limbLoc', '部位', ['腳踝', '足部', '小腿', '膝蓋', '大腿', '髖部', '肩膀', '上臂或前臂', '手肘', '手腕', '手或手指', '其他']),
        S('limbSide', '側別', ['左', '右', '雙側']), S('limbMech', '機轉', ['扭到', '跌倒', '撞擊', '壓砸', '沒有外傷']), TM('onset', '受傷或開始時間'),
        S('onsetType', '怎麼開始', ['突然', '漸進'], { show: A => A.limbMech === '沒有外傷' }),
        S('char', '性質', ['腫脹鈍痛', '刺痛', '燒灼或電擊', '緊繃'], { show: A => A.limbMech === '沒有外傷' }),
        SEV, COURSE,
        M('aggr', '加重或緩解', ['承重或走路加重', '活動關節加重', '不動也痛', '夜間痛醒', '休息或抬高緩解']),
        S('nwb', '能否走 4 步', ['受傷當下和急診都走不到', '還沒試', '走得到（跛行也算）'], { show: A => ['腳踝', '足部', '小腿', '膝蓋', '大腿', '髖部'].includes(A.limbLoc) }),
        S('ottawaPalp', 'Ottawa 壓痛點', ['還沒按', '按過（有壓痛的勾在 PE）'], { show: A => ['腳踝', '足部', '膝蓋'].includes(A.limbLoc) })]),
      SEC('症狀', [T('sx', '症狀', ['肢體冰冷或蒼白', '腫脹緊繃越來越痛', '麻木或無力', '疼痛遠超過外觀', '皮膚紫黑或水泡', '發燒', '關節紅熱', '小腿腫痛', '胸痛或喘', '頭部撞擊', '腫脹', '瘀青', '變形'])]),
      SEC('背景', [LMP_F,
        T('risk', '背景', [R.antico, R.af, R.vte, R.surg, R.ca, R.dm, '周邊動脈疾病', '人工關節', '痛風', '骨質疏鬆', '長期類固醇'])])],
    scores: ['ottawa'],
    peDo: ['Ottawa 壓痛點（內外踝後緣、舟狀骨、第五蹠骨基部、髕骨、腓骨頭）', '承重', '遠端脈搏、溫度、感覺', '肌肉緊繃、被動牽拉痛', '關節紅熱、積液、活動度', '皮膚傷口'],
    peFind: ['外踝後緣或尖端壓痛', '內踝後緣或尖端壓痛', '第五蹠骨基部壓痛', '舟狀骨壓痛', '髕骨單獨壓痛', '腓骨頭壓痛', '膝蓋無法彎到 90 度', '鼻煙壺壓痛', '變形', '開放性傷口', '腫脹', '關節積液', '關節活動受限', '遠端脈搏弱', '肢體冰冷蒼白', '遠端感覺異常', '肌肉緊繃', '被動牽拉劇痛', '小腿腫脹壓痛', '皮膚紫黑或水泡', '關節紅熱'],
    pocus: [PO.joint],
    orders: [], extra: ['X-ray（部位寫在下面）', 'CBC/DC', 'CRP', 'BCS', 'CK', 'Uric acid', 'PT/aPTT', 'D-dimer', 'Blood culture ×2', 'Joint fluid analysis', 'Joint fluid culture', 'Lower limb venous doppler', 'Arterial doppler', 'CTA extremity with contrast', 'Tetanus toxoid', 'Splint（副木）'],
    red: '突發冰冷蒼白無脈（急性肢體缺血）；腫脹緊繃、被動牽拉劇痛（腔室症候群）；開放性骨折；關節紅熱加發燒（化膿性關節炎）；痛得不成比例、皮膚紫黑水泡（壞死性筋膜炎）；小腿腫痛加胸痛或喘（DVT、PE）' },

  { id: 'trauma', name: '外傷、撕裂傷', match: /^(?:(?=[\s\S]*(?:車禍|T\/A|\bMVA\b|\bMBA\b|motor vehicle|跳樓|墜樓))|(?![\s\S]*(?:偏癱|失語|口齒不清|[講說]話不清|[左右單半一].{0,3}無力|肢.{0,2}無力|手腳無力|抽搐|癲癇|鼻骨|鼻子|鼻樑|鼻梁|眼睛|眼球|眼眶|眼皮)))[\s\S]*(?:跳樓|墜樓|外傷|撕裂(?!痛|樣|性)|割傷|擦傷|挫傷|刀傷|刺傷|切傷|壓傷|夾傷|跌倒|滑倒|摔|車禍|撞|骨折|咬傷|被(?:狗|貓|蛇|人|猴|老鼠|動物).{0,2}咬|[狗貓蛇]咬|T\/A|\bMVA\b|\bMBA\b|motor vehicle|trauma|lacer|fall)/i,
    secs: [
      SEC('受傷', [S('traumaMech', '機轉', ['跌倒', '高處跌落', '車禍', '撞擊', '壓砸', '切割或刺傷', '咬傷', '運動傷害', '其他']),
        S('fallWhy', '跌倒原因', ['滑倒或絆倒', '先頭暈或昏倒', '腳突然沒力', '胸痛或心悸', '不記得'], { show: A => ['跌倒', '高處跌落'].includes(A.traumaMech) }),
        M('mvc', '車禍細節', ['機車或腳踏車', '汽車', '行人', '被拋飛', '翻車', '同車有人死亡', '沒戴安全帽或安全帶'], { show: A => A.traumaMech === '車禍' }),
        S('biter', '什麼咬的', ['狗', '貓', '人', '蛇', '野生動物', '其他'], { show: A => A.traumaMech === '咬傷' }),
        TM('onset', '受傷時間'), M('region', '受傷部位', ['頭臉', '頸', '胸', '腹或骨盆', '背或腰', '上肢', '下肢']), TX('site', '傷口位置', '例：右手掌'), SEV]),
      SEC('症狀', [T('sx', '症狀', ['頭部撞擊', '意識喪失', '不記得受傷經過', '頸部疼痛', '胸痛或喘', '腹痛', '麻木或無力', '肢體冰冷或蒼白', '腫脹緊繃越來越痛', '傷口持續出血', '傷口污染（土、鐵鏽）', '異物感', '活動受限'])]),
      SEC('背景', [TETANUS(), LMP_F,
        T('risk', '背景', [R.antico, R.antiplt, '凝血異常', R.dm, '免疫低下或脾臟切除', '受傷前飲酒或用藥'])])],
    scores: ['traumaHead'],
    peDo: ['GCS、瞳孔', '頭皮、顏面', '頸椎中線壓痛', '胸廓、呼吸音', '腹部、骨盆', '傷口長度深度', '遠端神經、血管、肌腱', '骨頭壓痛、變形', '肌肉緊繃'],
    peFind: ['撕裂傷', '擦傷', '挫傷', '腫脹', '骨頭壓痛', '變形', '開放性骨折', '遠端麻木', '遠端脈搏弱', '肌腱斷裂徵象', '異物', '肌肉緊繃', '頭皮血腫', '頸椎壓痛', '胸壁壓痛', '呼吸音減弱', '腹部壓痛或安全帶痕', '骨盆壓痛'],
    pocus: [PO.morison, PO.splen, PO.pelvis, PO.peff, PO.ptx, PO.htx],
    orders: [], extra: ['X-ray（部位寫在下面）', 'Tetanus toxoid', 'Wound irrigation（傷口沖洗）', 'Wound suture（縫合）', 'Splint（副木）', 'CXR', 'Pelvis X-ray', 'C-spine X-ray', 'FAST sono', 'Brain CT（non-contrast）', 'C-spine CT（non-contrast）', 'CT abdomen/pelvis with contrast', 'CBC/DC', 'BCS', 'PT/aPTT', 'Type & screen', 'CK', 'U/A', 'urine hCG'],
    red: '高能量機轉 → 改用 trauma sheet；低血壓、GCS 下降、抗凝血劑加頭部撞擊、肢體無脈或腔室症候群要立刻處理；頭部撞擊、昏迷過或記不得經過 → 改用頭部外傷套餐；跳樓或墜樓要問自殺意圖' },

  { id: 'palp', name: '心悸', match: /心悸|心跳|心律不整|心搏過速|心搏過緩|心臟亂跳|palpit|arrhythmia|tachycardia|bradycardia|\bP?SVT\b|\bVT\b|\bA-?f(?:ib)?\b/i,
    secs: [
      SEC('發作', [ONSET, S('onsetType', '怎麼開始', ['突然', '漸進']), S('palpEnd', '現在狀況', ['還在跳', '突然停', '慢慢停', '反覆發作']),
        TX('palpDur', '每次多久', '例：10 分鐘', { show: A => A.palpEnd && A.palpEnd !== '還在跳' }),
        S('feel', '感覺', ['很快而規則', '很快而不規則', '漏跳', '重擊感', '很慢', '說不清']),
        M('palpTrig', '誘發或緩解', ['運動中', '情緒或壓力', '休息或睡眠中', '姿勢改變', '閉氣用力可停', '沒有特別誘因'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['胸痛', '喘', '頭暈', '暈厥', '冒冷汗', '焦慮', '怕熱手抖', '體重減輕', '發燒', '黑便', '吐瀉或吃喝少', '單側腳腫', 'ICD 放電'])]),
      SEC('背景', [T('risk', '背景', [R.af, 'PSVT 或 WPW', R.chf, '冠心病或瓣膜疾病', '節律器或 ICD', '腎病或透析', '甲狀腺疾病', '控速或抗心律不整藥', '咖啡或能量飲料', '飲酒', '安非他命等毒品', '新藥（含減肥藥、感冒藥）', '家族猝死史']), PREG])],
    scores: [],
    peDo: ['心音是否規則', '頸靜脈', '甲狀腺', '下肢水腫'],
    peFind: ['心跳不規則', '心雜音', '皮膚濕冷', '肺部囉音', '頸靜脈怒張', '下肢水腫', '單側下肢腫脹', '甲狀腺腫大', '手抖', '結膜蒼白'],
    pocus: [PO.peff, PO.lvsys, PO.rv],
    orders: ['ECG', 'BCS', 'CBC/DC'], extra: ['Troponin', 'Mg', 'VBG', 'Finger-stick glucose', 'TSH', 'Free T4', 'Digoxin level', 'NT-proBNP', 'D-dimer', 'urine hCG', 'PT/aPTT', 'CXR'],
    red: '暈厥、胸痛、低血壓、意識改變、急性心衰竭、寬 QRS 或不規則寬 QRS 心搏過速、運動中發作、家族猝死史、ICD 放電、透析病人（高血鉀）' },

  { id: 'ams', name: '意識改變', match: /意識(?:改變|不清|差|變差|模糊|混亂|喪失|下降)|失去意識|昏迷|昏睡|叫不醒|答非所問|胡言亂語|嗜睡|混亂|譫妄|altered|confus|\bAMS\b|delirium|\bcoma/i,
    secs: [
      SEC('經過', [TM('lkw', '最後正常時間'), S('onsetType', '怎麼發生', ['突然', '漸進']), S('amsCourse', '病程', ['持續', '波動起伏', '逐漸惡化', '已恢復']),
        S('level', '程度', ['嗜睡', '混亂', '叫不醒', '激動']), S('baseline', '平時認知', ['正常', '輕度健忘', '失智', '不清楚']),
        TX('amsWitness', '誰發現、看到什麼'), S('odSuspect', '疑服藥過量或中毒', ['是', '否', '不確定'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['發燒', '頭痛', '頭部外傷', '抽搐', '嘔吐', '腹瀉', '肢體無力', '講話不清', '胸痛', '喘', '肌肉僵硬或顫抖', '飲酒', '尿量減少'])]),
      SEC('背景', [T('risk', '背景', ['使用胰島素或降血糖藥', '肝硬化', '腎病或透析', '中風病史', '精神科用藥', '鴉片類或安眠藥', '癲癇', '免疫低下', '近期新藥或調整藥物', '同住者也不適（疑一氧化碳）', '高溫或低溫環境']), ANTICO])],
    scores: ['qsofa'],
    peDo: ['GCS', '瞳孔', '眼位、細微抽動', '局部神經學', '頸部僵硬', '撲翼樣震顫', '肌張力、反射', '頭皮外傷', '皮膚（針孔、黃疸、紫斑、褥瘡）', '膀胱漲'],
    peFind: ['嗜睡', '意識混亂', '叫不醒', '瞳孔針尖大小', '瞳孔放大', '瞳孔不等大', '局部神經學異常', '眼位偏向或細微抽動', '頸部僵硬', '撲翼樣震顫', '肌肉僵硬或肌陣攣', '頭皮血腫或撕裂傷', '黃疸', '紫斑', '褥瘡或感染傷口', '針孔痕跡', '酒味', '膀胱漲'],
    pocus: [PO.ivcflat, PO.lvsys, PO.onsd],
    orders: ['Finger-stick glucose', 'ECG', 'BCS', 'CBC/DC', 'VBG'], extra: ['Brain CT（non-contrast）', 'U/A', 'CXR', 'CRP', 'Lactate', 'NH3', 'GOT/GPT', 'PT/aPTT', 'Troponin', 'Ca', 'Blood culture ×2', 'COHb', 'Ethanol', 'Urine drug screen', 'TSH', 'urine hCG', 'CSF study（LP）', 'EEG'],
    red: '低血糖、GCS 下降、瞳孔不等大、呼吸抑制、局部神經學異常（走 stroke 流程）、發燒加頸部僵硬、高燒加肌肉僵硬、細微抽動或抽後未醒（疑 NCSE）' },

  { id: 'seizure', name: '抽搐', match: /抽搐|(?:^|[^胃腸腹肌肉腿筋部])痙攣|癲癇|(?:眼睛|眼球|眼珠|雙眼|兩眼)(?:往|向)?上吊|翻白眼|羊癲瘋|全身抽動|四肢抽動|seizure|convuls|epilep/i,
    secs: [
      SEC('發作', [S('szNow', '目前狀態', ['還在抽', '已停、尚未清醒', '已停、逐漸恢復', '已恢復正常']),
        TM('onset', '發作時間'), S('dur', '持續多久', ['1 分鐘內', '1–5 分鐘', '超過 5 分鐘']), N('times', '24 小時內次數', '次'),
        S('interictal', '兩次之間意識', ['完全清醒', '未恢復'], { show: A => numVal(A.times) >= 2 }),
        S('szType', '型態', ['全身僵硬抖動', '局部（單側肢體或臉）', '只有失神', '不確定']),
        M('szProdrome', '發作前', ['頭暈冒汗、眼前發黑', '心悸胸悶', '怪味或似曾相識', '單側麻或抽動', '沒有']),
        S('witness', '有人目擊', YN)]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['醒後混亂', '咬舌', '尿失禁', '頭部外傷', '發燒', '頭痛', '肢體無力', '胸痛或心悸', '嘔吐腹瀉或大量喝水'])]),
      SEC('背景', [T('risk', '背景', ['癲癇病史', '漏吃或剛調整抗癲癇藥', '中風病史', '腦瘤或腦部手術', '免疫低下', '腎病或透析', '使用胰島素或降血糖藥', '飲酒或戒酒', 'BZD 或安眠藥突然停用', 'tramadol 等降閾值藥', '毒品或藥物過量', '睡眠不足', '家族猝死史']),
        S('szCompare', '和平常發作比較', ['相同', '較久或較頻繁', '型態不同'], { show: triY('risk', '癲癇病史') }), ANTICO, PREG])],
    scores: [],
    peDo: ['意識', '瞳孔、眼位', '細微抽動（眼角、手指）', '舌頭', '頸部僵硬', '局部神經學', '頭部外傷', '雙肩（後脫臼）', '心音、心律'],
    peFind: ['舌咬傷', '意識混亂', '眼位偏向', '細微抽動', '瞳孔不等大', '頸部僵硬', '局部無力（Todd’s）', '頭部外傷', '肩膀疼痛或變形', '心雜音或心律不整', '針孔痕跡'],
    orders: ['Finger-stick glucose', 'ECG', 'BCS', 'CBC/DC'], extra: ['Ca', 'Mg', '抗癲癇藥濃度', 'Brain CT（non-contrast）', 'Brain MRI（non-contrast）', 'CT venography with contrast', 'VBG', 'Lactate', 'CK', 'PT/aPTT', 'Ethanol', 'Urine drug screen', 'urine hCG', 'EEG', 'CSF study（LP）'],
    red: '超過 5 分鐘或兩次間未清醒（癲癇重積）、抽後遲未恢復或細微抽動（疑 NCSE）、新發作、局部發作、抽後神經學缺損、外傷、使用抗凝血劑、發燒加頸部僵硬、懷孕或產後' },

  { id: 'uri', name: '咳嗽／喉嚨痛', match: /^(?![\s\S]*(?:魚刺|魚骨|異物|術後|出血|血涕|鼻血))[\s\S]*(?:咳嗽|咳痰|有痰|痰|久咳|喉嚨痛|喉嚨腫|喉嚨不舒服|喉嚨癢|喉嚨乾|喉嚨紅|喉痛|咽痛|吞口水痛|流口水|扁桃腺|咽喉炎|喉炎|流鼻水|鼻涕|鼻塞|(?:^|[^型])感冒|sore throat|cough|tonsil|\bURI\b)/i,
    secs: [
      SEC('症狀', [TM('onset', '幾天了'), M('main', '上呼吸道症狀', ['喉嚨痛', '流鼻水或鼻塞', '聲音沙啞']),
        SC('sev', '喉嚨痛分數（0–10）', { show: hasOpt('main', '喉嚨痛') }),
        S('onsetType', '喉嚨痛怎麼開始', ['突然', '漸進'], { show: hasOpt('main', '喉嚨痛') }),
        S('side', '喉嚨痛側別', ['左', '右', '雙側', '中線或分不清'], { show: hasOpt('main', '喉嚨痛') })]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['發燒', '咳嗽', '有痰', '痰帶血', '咳嗽超過 2 週', '體重減輕或夜間盜汗', '喘', '胸痛', '吞嚥困難', '流口水或吞不下口水', '悶聲', '吸氣喘鳴', '張口困難', '頸部腫或轉頭痛', '口底或舌下腫', '嘴唇或舌頭腫', '耳朵痛', '肌肉痠痛', '接觸生病的人', '意識改變'])]),
      SEC('背景', [T('risk', '背景', ['COPD 或氣喘', '慢性心肺腎病', R.dm, '免疫低下（化療、類固醇）', '結核病史或接觸史', '使用抗甲狀腺藥', '近期牙痛或拔牙', '近期喉部手術或插管', '抽菸喝酒或檳榔', '吸入濃煙或誤食腐蝕物'])]),
      SEC('Centor／CURB-65', [S('peThroat', '咽喉與前頸 PE', PE_OPTS, { show: A => { const m = A.main || []; return !m.length || m.includes('喉嚨痛'); } }),
        S('bun19', 'BUN >19 mg/dL', YN, { show: triY('sx', '咳嗽') })])],
    scores: ['centor', 'curb'],
    peDo: ['呼吸型態、stridor', '張口度', '咽喉、扁桃腺、懸雍垂（兒童疑會厭炎勿壓舌）', '口底、頸部腫脹', '頸部淋巴結', '肺音'],
    peFind: ['扁桃腺腫大或化膿', '前頸淋巴結腫大壓痛', '咽喉紅', '懸雍垂偏移或扁桃腺周圍膨出', '吸氣喘鳴（stridor）', '流口水', '張口受限', '口底腫硬', '頸部腫脹壓痛', '喉部觸診壓痛', '咽喉正常但疼痛厲害', '肺部囉音', '喘鳴（wheezing）'],
    orders: [], extra: ['流感快篩', 'COVID 快篩', 'Strep A 快篩', 'CXR', 'CBC/DC', 'CRP', 'BCS', 'Neck lateral X-ray', 'CT neck with contrast'],
    red: '吸氣喘鳴、流口水、悶聲、前傾才好呼吸（會厭炎、深頸部感染）；張口困難、懸雍垂偏移（扁桃腺周圍膿瘍）；口底腫硬（Ludwig）；疼痛遠超過咽喉外觀；抗甲狀腺藥或化療加喉嚨痛發燒（白血球低下）；喘或低血氧、意識改變、低血壓' },

  { id: 'obgyn', name: '陰道出血／婦科', match: /^\s*(?:懷孕|孕婦)[\s\d週周w]*$|陰道|下體出血|不正常出血|經血|月經(?:量|過多|不止|出血|沒來|痛)|懷孕.{0,10}(?:出血|流血|腹痛|肚子痛|下腹)|孕婦.{0,10}(?:出血|流血|腹痛|肚子痛|下腹)|流產|小產|子宮外孕|產後出血|破水|陣痛|胎動|卵巢|骨盆腔發炎|vaginal|PV bleed|ectopic|miscarriage|\bPID\b/i,
    secs: [
      SEC('懷孕與出血', [TX('lmp', 'LMP', '例：10/20'), S('preg', '懷孕狀態', PREG_OPTS),
        N('gaWk', '懷孕週數', '週', { show: A => A.preg === '已確認懷孕' }),
        S('iup', '超音波確認子宮內孕', ['是', '否', '不確定'], { show: A => A.preg === '已確認懷孕' }),
        TM('onset', '什麼時候開始'),
        S('vbAmount', '出血量', ['點狀', '像月經', '比月經多（每小時濕透一片）', '大量不止'])]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['腹痛', '頭暈', '暈厥', '肩膀痛', '組織排出', '發燒', '分泌物異常']),
        M('loc', '腹痛位置', ABD_LOC, { show: triY('sx', '腹痛') }),
        S('onsetType', '腹痛怎麼開始', ['突然', '漸進'], { show: triY('sx', '腹痛') }),
        SC('sev', null, { show: triY('sx', '腹痛') }),
        T('lateP', '孕 20 週後', ['子宮收縮或陣痛', '破水', '胎動減少'], { show: A => A.preg === '已確認懷孕' && numVal(A.gaWk) >= 20 })]),
      SEC('背景', [T('risk', '背景', ['子宮外孕或輸卵管手術史', '骨盆腔發炎病史', '使用 IUD', '不孕治療', '已知前置胎盤', '近期流產或子宮內處置', '凝血異常', R.antico]),
        S('vbCause', '外傷或性侵', ['沒有', '外傷', '疑似性侵或受虐'])])],
    scores: [],
    peDo: ['姿勢性血壓', '結膜蒼白', '腹部壓痛', '確認出血來源（尿道、肛門）', '窺器和內診（孕 20 週後先超音波排前置胎盤）', '胎心音（孕 20 週後）'],
    peFind: ['結膜蒼白', '下腹壓痛', '子宮硬或壓痛', '子宮頸舉痛', '附屬器壓痛', '腹膜炎徵象', '子宮頸口開', '陰道內血塊或組織'],
    pocus: [PO.iup, PO.ff],
    orders: ['urine hCG', 'CBC/DC'], extra: ['Type & screen', 'β-hCG', 'PT/aPTT', 'BCS', 'U/A', 'Lactate', 'Pelvic sono', 'Transvaginal sono', '胎兒監測（CTG）', 'Blood culture ×2'],
    red: 'hCG 陽性且未確認子宮內孕要當子宮外孕，hCG 低也不能排除；低血壓、暈厥、腹膜炎徵象、大量出血；孕 20 週後出血：先超音波排前置胎盤、未排除前禁內診；腹痛或子宮硬壓痛想胎盤早期剝離（出血量可能被隱藏，超音波正常不能排除），立即聯絡產科、連續胎兒監測；疑性侵或受虐走通報與驗傷流程' },

  { id: 'eye', name: '眼睛', match: /^(?![\s\S]*(?:過敏|蕁麻疹|allerg))[\s\S]*(?:眼睛|眼痛|眼紅|紅眼|眼球|眼皮|眼瞼|眼眶|眼角膜|角膜|結膜|青光眼|網膜|電焊眼|針眼|麥粒腫|視力|視野|視線|看不清|看不到|看不見|失明|[左右單雙]眼|飛蚊|閃光|黑幕|複視|入眼|噴到眼|跑進眼|\beye|ocular|vision|visual loss|\bblind|amaurosis|\bCRAO\b|diplopia)/i,
    secs: [
      SEC('症狀', [S('etrauma', '外傷或暴露', ['化學物質', '尖物刺傷', '敲打磨削金屬（高速碎片）', '撞擊', '沙塵或異物', '電焊或紫外線', '沒有']),
        S('side', '側別', ['左眼', '右眼', '雙眼']), ONSET, ONSET_T,
        M('esx', '症狀', ['紅', '痛', '視力模糊', '突然看不到', '畏光', '分泌物', '異物感', '閃光', '飛蚊突然增多', '視野黑幕', '複視']),
        S('vaGrade', '視力剩多少', ['看得到字', '只看到手指', '只看到手動或光', '完全看不到'], { show: hasOpt('esx', '視力模糊', '突然看不到') }),
        TM('lkw', '最後正常時間（LKW）', undefined, { show: A => hasOpt('esx', '突然看不到')(A) || (hasOpt('esx', '視力模糊', '突然看不到')(A) && ['只看到手指', '只看到手動或光', '完全看不到'].includes(A.vaGrade)) }),
        SEV, S('epain', '痛的性質', ['異物感或刮痛', '燒灼', '深部脹痛', '搏動痛'], { show: hasOpt('esx', '痛') })]),
      SEC('化學傷或外傷', [
        S('chemType', '化學物質', ['鹼性（水泥、疏通劑）', '酸性（電池液、鹽酸）', '溶劑或消毒水', '不明'], { show: A => A.etrauma === '化學物質' }),
        TX('chemName', '物質名稱', '例：漂白水、水泥', { show: A => A.etrauma === '化學物質' }),
        S('irrig', '到院前沖洗', YN, { show: A => A.etrauma === '化學物質' }),
        N('irrigMin', '沖洗多久', '分鐘', { show: A => A.etrauma === '化學物質' && A.irrig === '是' }),
        TETANUS({ show: A => ['尖物刺傷', '敲打磨削金屬（高速碎片）', '撞擊'].includes(A.etrauma) })]),
      SEC('伴隨', [T('sx', '伴隨', ['頭痛', '噁心嘔吐', '看燈有光暈', '眼球轉動時痛', '眼球突出', '發燒', '額頭或鼻尖水泡', '一過性單眼全黑', '太陽穴痛或咀嚼痠痛', '眼皮下垂', '肢體無力或麻', '講話不清', '走路不穩'])]),
      SEC('背景', [T('risk', '背景', ['戴隱形眼鏡', '戴隱形眼鏡睡覺', '近期眼科手術或眼內注射', '青光眼病史', '遠視', '高度近視', '近期散瞳或感冒藥', '單純疱疹角膜炎史', '類固醇眼藥水', '另一眼本來就看不好', '飲用來路不明酒類', '免疫低下', R.antico])])],
    scores: [],
    peDo: ['視力（各眼，戴原矯正）', '瞳孔大小、形狀、RAPD', '結膜囊 pH（化學傷，沖洗前後）', '翻開眼瞼查異物', '螢光染色、Seidel test', '角膜混濁、浸潤', '前房：深度、積血、積膿', '眼壓（先排除開放性傷口）', '眼球運動、轉動痛', '對照視野', '眼眶骨壓痛', '顳動脈壓痛（≥50 歲）'],
    peFind: ['視力下降', '結膜充血', '角膜混濁', '角膜白點（浸潤或潰瘍）', '角膜破損（染色陽性）', 'Seidel 陽性', '前房積血', '前房積膿', '瞳孔不等大', '瞳孔中度散大固定', '瞳孔變形', 'RAPD 陽性', '眼壓高', '視野缺損', '眼球活動受限', '眼球突出', '結膜或角膜異物', '結膜囊 pH 異常', '顳動脈壓痛'],
    pocus: [PO.rd, PO.vh],
    orders: [], extra: ['Eye irrigation（生理食鹽水沖洗）', '結膜囊 pH 試紙', 'Fluorescein 染色', '眼壓測量', 'CT orbit（non-contrast）', 'CT orbit with contrast', 'Brain CT（non-contrast）', 'CTA head & neck', 'ECG', 'CBC/DC', 'BCS', 'CRP', 'ESR', 'PT/aPTT', 'Tetanus toxoid'],
    red: '化學傷先沖洗再問診；疑穿刺傷或高速金屬碎片勿壓迫眼球、勿量眼壓；突發無痛單眼視力喪失當眼中風（CRAO）：沒有神經症狀也算，立刻聯絡眼科並告知上級或 stroke 團隊，記發作時間；50 歲以上先想巨細胞動脈炎：問太陽穴痛、咀嚼痠痛、一過性單眼全黑，抽 ESR、CRP，懷疑時當天聯絡眼科並討論類固醇；三叉神經第一支帶狀疱疹（額頭、眼周、鼻尖）：查視力、紅眼、螢光染色，紅眼或視力變差當天聯絡眼科，免疫低下提高警覺；閃光飛蚊突增或視野黑幕；紅眼脹痛合併噁心、光暈；隱形眼鏡加角膜白點；眼科術後眼痛；外傷後眼球突出；眼球轉動痛合併發燒：立刻聯絡眼科。複視或視力喪失合併神經症狀 → 院內 stroke 流程' },

  { id: 'ent', name: '耳鼻喉', match: /^(?![\s\S]*(?:過敏|蕁麻疹|allerg))[\s\S]*(?:鼻血|鼻出血|鼻骨|鼻子|鼻樑|鼻梁|鼻竇|血涕|耳朵|耳痛|耳鳴|耳漏|耳悶|中耳|外耳|耳聾|突聾|重聽|聽力|聽損|聽不到|聽不見|魚刺|魚骨|異物卡|異物感|喉嚨卡|卡喉|扁桃腺術後|口腔出血|喉嚨出血|會厭|牙痛|牙齒痛|牙齦|臉腫|頸部.{0,2}腫|脖子.{0,2}腫|下巴腫|頸部膿|頸部蜂窩|深頸|口底|腮腺|吞嚥|吞不下|沙啞|顏面神經|\bbell\b|epistaxis|tinnitus|hearing loss|SSNHL|otalgia|otitis|hoarse|dysphagia|odynophagia|neck mass|neck abscess|\bear\b)/i,
    secs: [
      SEC('問題', [S('entProb', '主要問題', ['鼻出血', '口咽出血（含術後）', '吞嚥困難或頸部腫', '牙痛或臉腫', '魚刺或異物', '聲音沙啞', '耳痛或耳漏', '耳鳴或聽力下降', '顏面麻痺', '鼻部外傷', '其他']), ONSET,
        S('side', '側別', ['左', '右', '雙側', '中線或分不清']), COURSE,
        SC('sev', '疼痛分數（0–10）', { show: A => !['耳鳴或聽力下降', '聲音沙啞'].includes(A.entProb) })]),
      SEC('這個問題要問的', [
        S('bleedNow', '目前還在流', YN, { show: probIn('鼻出血', '口咽出血（含術後）', '鼻部外傷') }),
        S('bleedAmt', '出血量', ['擦拭可止', '持續滴流', '大量湧出'], { show: probIn('鼻出血', '口咽出血（含術後）') }),
        S('compress', '捏鼻加壓', ['沒壓過', '有壓，止住了', '有壓，還在流'], { show: probIn('鼻出血') }),
        N('pressMin', '壓了多久', '分鐘', { show: A => A.entProb === '鼻出血' && (A.compress || '').indexOf('有壓') === 0 }),
        T('epx', '鼻出血相關', ['血流到喉嚨或吐血', '頭暈或快昏倒', '挖鼻', '鼻部碰撞', '單側鼻塞或反覆血涕', '家族反覆流鼻血', '鼻導管氧氣或 CPAP'], { show: probIn('鼻出血') }),
        S('fbType', '什麼異物', ['魚刺', '骨頭', '假牙', '食物團', '鈕扣電池或磁鐵', '昆蟲', '其他'], { show: probIn('魚刺或異物') }),
        S('fbSite', '卡在哪裡', ['喉結以上', '喉結到胸骨上方', '胸骨後', '耳', '鼻', '說不清'], { show: probIn('魚刺或異物') }),
        T('fbx', '異物相關', ['嗆咳或窒息發作', '硬吞飯或喝醋', '胸痛或背痛'], { show: probIn('魚刺或異物') }),
        S('dysType', '吞嚥困難', ['固體較難', '固體液體都難', '完全吞不下', '喝水會嗆', '只有頸部腫'], { show: probIn('吞嚥困難或頸部腫') }),
        S('neckSite', '腫的位置', ['沒有腫', '下巴下或口底', '耳前或腮腺', '頸側', '頸前中線', '鎖骨上', '後頸'], { show: probIn('吞嚥困難或頸部腫', '牙痛或臉腫') }),
        T('neckx', '頸部與口腔相關', ['紅熱痛', '吃東西時腫痛加重', '近期牙痛或拔牙', '活動時下巴或牙痛', '體重減輕', '口腔不癒傷口或硬塊'], { show: probIn('吞嚥困難或頸部腫', '牙痛或臉腫') }),
        T('hoarsex', '沙啞相關', ['用聲過度', '吸入濃煙或熱氣', '誤食腐蝕物', '頸部撞擊或勒傷', '近期插管', '喝水嗆到', '咳血'], { show: probIn('聲音沙啞') }),
        T('earx', '耳痛相關', ['耳漏', '清水樣耳漏', '耳後紅腫或耳朵外翻', '耳廓紅腫', '耳深部劇痛', '聽力變差', '顏面無力', '頭痛或嗜睡', '挖耳或游泳進水', '吞嚥時耳痛'], { show: probIn('耳痛或耳漏') }),
        S('hearWhich', '耳朵問題', ['聽力下降', '耳鳴', '兩者都有'], { show: probIn('耳鳴或聽力下降') }),
        S('hearCourse', '聽損怎麼來的', ['起床時發現', '數秒到數小時內', '72 小時內逐漸', '超過 72 小時', '多年慢慢變差'], { show: A => A.entProb === '耳鳴或聽力下降' && A.hearWhich !== '耳鳴' }),
        T('hearx', '聽力相關', ['耳悶脹', '耳鳴跟心跳同步', '本來就有聽損或助聽器', '對側耳本來就聽不好', '耳部外傷或掌摑', '近期搭機、潛水或巨大聲響', '耳毒性藥物（化療、aminoglycoside）'], { show: probIn('耳鳴或聽力下降') }),
        S('cn7Forehead', '患側抬額頭', ['抬不起（周邊型）', '抬得起（疑中樞）', '未測'], { show: probIn('顏面麻痺') }),
        T('cn7x', '顏面麻痺相關', ['眼睛閉不緊', '味覺改變', '聲音變刺耳', '耳痛或耳漏', '腮腺或耳下腫塊', '以前發作過'], { show: probIn('顏面麻痺') }),
        Object.assign({}, PREG, { show: (A, p) => A.entProb === '顏面麻痺' && fertile(p) }),
        T('earNeuro', '耳與神經', ['耳廓或耳道水泡', '眩暈', '肢體無力或麻', '講話不清', '複視', '走路不穩'], { show: probIn('耳痛或耳漏', '耳鳴或聽力下降', '顏面麻痺') }),
        S('nasalMech', '受傷機轉', ['拳頭或肘擊', '跌倒撞擊', '球類運動', '車禍或高處墜落', '其他'], { show: probIn('鼻部外傷') }),
        T('nasalx', '鼻部外傷相關', ['鼻子外觀變形', '鼻塞加重', '清水樣鼻涕', '開放傷口', '頭部撞擊', '意識喪失', '外傷後複視', '咬合不正', '臉頰或上唇麻木'], { show: probIn('鼻部外傷') }),
        TETANUS({ show: A => A.entProb === '鼻部外傷' && (A.nasalx || {})['開放傷口'] === 'y' })]),
      SEC('呼吸道與全身', [
        T('airway', '呼吸道警訊', ['吸氣喘鳴', '流口水或吞不下口水', '悶聲', '前傾才好呼吸', '張口困難', '口底或舌下腫', '嘴唇或舌頭腫', '頸部僵硬或轉頭痛', '吞嚥疼痛'], { show: probIn('口咽出血（含術後）', '吞嚥困難或頸部腫', '牙痛或臉腫', '魚刺或異物', '聲音沙啞', '其他') }),
        T('sx', '伴隨', ['發燒', '呼吸困難'])]),
      SEC('背景', [T('risk', '背景', [R.antico, R.antiplt, R.htn, R.dm, '頭頸癌或放射治療史', '近期耳鼻喉或頸部手術', '免疫低下（化療、類固醇）', '容易出血或血液疾病', '肝硬化或透析', '抽菸喝酒或檳榔']),
        TX('anticoDetail', '抗凝血藥和最後一劑', '例：apixaban，今早 8 點', { show: A => (A.risk || {})[R.antico] === 'y' || (A.risk || {})[R.antiplt] === 'y' }),
        TX('surgDetail', '手術名稱和時間', '例：扁桃腺切除，上週', { show: triY('risk', '近期耳鼻喉或頸部手術') })])],
    scores: [],
    peDo: ['呼吸型態、stridor', '張口度', '口咽：扁桃腺、懸雍垂（兒童疑會厭炎勿壓舌）', '口底、頸部腫塊、皮下氣腫', '前鼻鏡出血點、後咽血流', '鼻中膈血腫、鼻骨壓痛變形', '耳鏡：外耳道、鼓膜', '耳屏、乳突壓痛', '耳廓、耳道、上顎水泡', 'Weber、Rinne 音叉', '顏面神經（含抬額頭）、其他腦神經', '軟式鼻咽喉內視鏡（必要時）'],
    peFind: ['吸氣喘鳴（stridor）', '張口受限', '口底腫硬', '頸部腫脹壓痛', '皮下氣腫', '鼻中膈前方出血點', '後咽血流（疑後鼻出血）', '找不到出血點', '鼻中膈血腫', '鼻骨壓痛或變形', '咽喉異物', '外耳道紅腫', '外耳道肉芽', '鼓膜紅腫', '鼓膜穿孔', '耳垢阻塞', '耳屏壓痛', '乳突紅腫壓痛', '耳廓或耳道水泡', 'Weber 偏向好耳（感音性）', 'Weber 偏向患耳（傳導性）', '周邊型顏面麻痺（額肌也無力）', '中樞型顏面麻痺（額肌未受累）'],
    orders: [], extra: ['CBC/DC', 'PT/aPTT', 'Type & screen', 'BCS', 'CRP', 'Nasal packing', 'Silver nitrate cautery', 'Neck lateral X-ray', 'Nasal bone X-ray', 'CT neck with contrast', 'Facial bone CT（non-contrast）', 'CT temporal bone（non-contrast）', 'Brain CT（non-contrast）', 'CTA head & neck', 'ECG', 'Tetanus toxoid'],
    red: '喘鳴、流口水、悶聲、前傾呼吸、張口困難、口底腫；頭頸放療史大量鼻出血；抗凝血劑持續出血；扁桃腺術後出血；鈕扣電池；鼻中膈血腫；突發聽損當天聯絡耳鼻喉；額肌未受累的顏面麻痺、聽損或顏面麻痺合併神經症狀 → 院內 stroke 流程；耳痛合併頭痛或嗜睡；車禍等高能量機轉 → trauma sheet' },

  { id: 'skin', name: '皮膚紅腫熱痛', match: /紅腫|蜂窩|化膿|膿|疔|毛囊炎|粉瘤|丹毒|壞死性筋膜炎|糖尿病足|傷口感染|水泡|帶狀疱疹|皮蛇|燙傷|灼傷|燒傷|\bburn|cellulitis|abscess|zoster|necroti|fournier/i,
    secs: [
      SEC('症狀', [TX('site', '部位', '例：左小腿'), ONSET, M('feat', '型態', ['紅', '腫', '熱', '痛', '化膿', '水泡', '燙傷或灼傷']), SEV]),
      SEC('伴隨', [T('sx', '伴隨', ['發燒', '寒顫', '頭暈或快昏倒', '意識改變', '傷口或蚊蟲叮咬', '擴散很快', '疼痛超過外觀', '皮膚紫黑或血泡', '紅腫處麻木', '沿肢體上行紅線', '眼球活動痛或視力變差', '額頭或鼻尖水泡', '眼紅']),
        TETANUS({ show: A => triY('sx', '傷口或蚊蟲叮咬')(A) || isBurn(A) })]),
      SEC('燙傷', [S('burnCause', '原因', ['熱水熱湯', '熱油', '火焰', '化學物', '電'], { show: isBurn }), N('tbsa', '面積', '% TBSA', { show: isBurn }),
        T('burnSx', '燙傷警訊', ['密閉空間或吸入濃煙', '聲音沙啞或黑痰', '環繞肢體或胸部', '電擊後昏倒或心悸'], { show: isBurn })]),
      SEC('背景', [T('risk', '背景', [R.dm, '肝硬化', '大量飲酒', '周邊動脈疾病', '免疫低下', '靜脈藥物使用', '海水河水或生海鮮', '近期手術', '反覆長膿瘍', 'SGLT2 抑制劑'])])],
    scores: ['qsofa'],
    peDo: ['紅斑範圍（畫線）', '波動感', '捻髮音', '淋巴管炎', '遠端脈搏、感覺', '會陰肛周（部位相關時）', '黏膜', '視力、紅眼、螢光染色（額頭、眼周、鼻尖帶狀疱疹）'],
    peFind: ['紅斑', '波動感（膿瘍）', '捻髮音', '水泡或瘀斑', '皮膚紫黑或壞死', '淋巴管炎', '遠端脈搏弱', '會陰或肛周紅腫', '關節活動痛', '環狀燙傷'],
    pocus: [PO.absc, PO.cobble, PO.gas],
    orders: [], extra: ['CBC/DC', 'CRP', 'BCS', 'Lactate', 'Blood culture ×2', 'Wound culture', 'CK', 'PT/aPTT', 'Soft tissue sono', 'X-ray（部位寫在下面）', 'CT with contrast（部位寫在下面）', 'Lower limb venous doppler', 'Tetanus toxoid', 'COHb'],
    red: '壞死性筋膜炎徵象（疼痛超過外觀、快速擴大、紫黑血泡、捻髮音）立即會診外科不等影像；肝硬化加海水或生海鮮接觸；會陰部紅腫；敗血症；吸入傷或環狀燙傷；三叉神經第一支帶狀疱疹（額頭、眼周、鼻尖）：查視力、紅眼、螢光染色，紅眼或視力變差當天聯絡眼科，免疫低下提高警覺' },

  { id: 'allergy', name: '過敏', match: /疹|(?:^|[^嚨睛朵])癢|過敏|紫斑|瘀點|風疹塊|血管性水腫|嘴唇腫|唇腫|舌頭腫|眼皮腫|臉腫|蜂螫|蜂叮|虎頭蜂|\brash\b|hives|urticaria|allerg|anaphyla|angioedema|purpura/i,
    secs: [
      SEC('經過', [TX('allergen', '接觸什麼', '例：蝦子、amoxicillin'), TM('onset', '多久前'), COURSE,
        M('feat', '型態', ['蕁麻疹', '紅疹或斑丘疹', '全身潮紅', '嘴唇或眼皮腫', '沒有皮疹'])]),
      SEC('伴隨', [T('sx', '伴隨', ['喉嚨緊或聲音沙啞', '舌頭或口腔腫', '喘或喘鳴', '頭暈或快昏倒', '腹痛嘔吐', '吞嚥困難', '胸悶或心悸', '發燒', '口眼生殖器黏膜破', '水泡或皮膚剝落', '皮膚痛', '紫斑或瘀點'])]),
      SEC('背景', [T('risk', '背景', ['以前發生過', '曾經 anaphylaxis', '氣喘', '使用 β-blocker', '使用 ACEI 或 ARB', '使用 ARNI 或 DPP-4 抑制劑', '近期新藥或調整藥物']),
        M('prehosp', '到院前已用藥', ['Epinephrine', '抗組織胺', '類固醇', '都沒有']),
        TM('epiT', 'Epinephrine 時間', '例：19:00', { show: hasOpt('prehosp', 'Epinephrine') })])],
    scores: ['anaph'],
    peDo: ['皮疹分布', '嘴唇、舌頭、咽喉', '口眼生殖器黏膜', 'Stridor、聲音', '呼吸音', '血壓'],
    peFind: ['蕁麻疹', '斑丘疹', '嘴唇舌頭腫', '喘鳴', '喉頭喘鳴（stridor）', '低血壓', '黏膜糜爛', '水泡或皮膚剝落', 'Nikolsky sign 陽性', '壓不退的紫斑'],
    orders: [], extra: ['CBC/DC', 'BCS', 'GOT/GPT', 'ECG', 'Troponin', 'CXR', 'VBG', 'urine hCG'],
    red: '皮膚或黏膜症狀加呼吸道、低血壓或嚴重腸胃症狀；已知過敏原接觸後低血壓、支氣管痙攣或喉部症狀（可沒有皮疹）→ anaphylaxis 流程。發燒加黏膜破損或皮膚剝落（SJS／TEN）。發燒加紫斑壓不退' },

  { id: 'tox', name: '中毒／藥物過量', match: /(?:^|[^精物])中毒|藥物中毒|(?:藥|錠|顆|疼|劑|panadol|acetaminophen).{0,6}過量|過量(?:藥|服)|大量服藥|服毒|吃太多藥|藥吃太多|吃錯藥|吞藥|(?:drug|藥物?)\s*OD\b|^\s*OD\s*$|(?:self.?harm|suicid|自殺).{0,12}(?:\bOD\b|drug|overdose)|[吃吞服喝]了?.{0,4}(?:\d{2,}\s*[顆錠粒#]|[一半整]瓶|一堆|很多|太多|大量|一把).{0,6}(?:藥|錠|普拿疼|panadol|acetaminophen|止痛|安眠)|[吃吞服]了?.{0,4}\d{2,}\s*[顆錠粒#]|(?:藥|普拿疼|panadol|acetaminophen).{0,4}\d{2,}\s*(?:顆|錠|粒|#|tabs?)|想不開.{0,4}[吃吞服喝]|自殺.{0,6}[吃吞服喝].{0,4}藥|[吃吞服喝][^，,。]{0,8}自殺|[吃吞服喝].{0,4}安眠藥|[服吃]藥自殺|誤食|誤服|誤喝|農藥|巴拉刈|有機磷|除草劑|殺蟲劑|一氧化碳|燒炭|^(?![\s\S]*(?:入眼|噴到眼|跑進眼|濺到眼|眼睛))[\s\S]*(?:腐蝕|漂白水|鹽酸|清潔劑)|毒品|吸毒|安非他命|[K愷]他命|海洛因|咖啡包|overdose|poison|carbon monoxide|organophosph|paraquat|^(?![\s\S]*(?:alcohol|etoh|ethanol))[\s\S]*intoxicat/i,
    secs: [
      SEC('經過', [HIST_SRC,
        M('agentType', '什麼類別', ['藥物', '農藥', '一氧化碳', '腐蝕劑', '酒精或毒品', '鼠藥', '其他', '不明']),
        TX('agent', '藥名或物質', '看藥袋或空瓶，留意複方含 acetaminophen'), TX('dose', '量', '例：20 顆、半瓶，不知道也記'), TM('onset', '吃下或暴露時間'),
        S('route', '途徑', ['口服', '吸入', '注射', '皮膚或眼睛']),
        S('ingestPat', '服藥型態', ['一次吞服', '數小時內分次', '多日重複超量', '不清楚'], { show: hasOpt('agentType', '藥物') }),
        S('xr', '緩釋劑型', ['是', '否', '不清楚'], { show: hasOpt('agentType', '藥物') }),
        S('pesticide', '農藥種類', ['有機磷或氨基甲酸鹽', '巴拉刈', '嘉磷塞', '固殺草', '其他', '不知道'], { show: hasOpt('agentType', '農藥') }),
        S('coSrc', '一氧化碳來源', ['燒炭', '熱水器', '火災濃煙', '車內廢氣', '其他'], { show: hasOpt('agentType', '一氧化碳') }),
        TX('coDur', '暴露多久', '例：約 2 小時、整晚', { show: hasOpt('agentType', '一氧化碳') }),
        S('caustic', '腐蝕劑種類', ['強酸', '強鹼', '漂白水', '其他或不明'], { show: hasOpt('agentType', '腐蝕劑') })]),
      SEC('意圖與安全', [
        S('intent', '意圖', ['自殺或自傷', '誤食', '吃錯或吃多', '娛樂用藥', '環境或職業暴露', '遭他人下藥', '不明']),
        Object.assign({}, SI_NOW, { show: A => ['自殺或自傷', '不明'].includes(A.intent) }),
        S('note', '遺書或事先安排', ['有', '沒有', '不清楚'], { show: A => ['自殺或自傷', '不明'].includes(A.intent) }),
        PRIOR_SA]),
      SEC('症狀', [T('sx', '症狀', ['意識改變', '頭部撞擊', '抽搐', '喘', '胸痛或心悸', '嘔吐或吐血', '口水或分泌物變多', '口乾或解不出尿', '肌肉僵硬或顫抖', '肌肉抽動或無力', '躁動或幻覺', '發燒', '視力模糊', '耳鳴']),
        T('sxAir', '呼吸道', ['口腔喉嚨灼痛', '吞嚥痛或流口水', '聲音沙啞或喘鳴', '臉部灼傷或黑痰'], { show: hasOpt('agentType', '腐蝕劑', '一氧化碳') })]),
      SEC('背景', [T('risk', '背景', ['憂鬱或精神科病史', '這次併用酒精', '酒精或藥物濫用', R.antico, '長期吃安眠藥或 BZD', '長期吃精神科藥物', '胰島素或降血糖藥', '其他人也可能暴露']),
        N('wt', '體重', 'kg'), PREG])],
    scores: [],
    peDo: ['呼吸次數和呼吸道', '核心體溫', '瞳孔', '皮膚乾濕', '氣味（蒜味、溶劑味、酒味）', '口腔灼傷、分泌物、煤灰', '肺音', '腸音', '膀胱脹', '肌張力、clonus、反射', '針孔、皮膚壓傷', '頭部外傷'],
    peFind: ['瞳孔針尖大小', '瞳孔放大', '皮膚潮濕', '皮膚乾熱', '流涎或分泌物多', '腸音亢進', '腸音減弱', '肌束顫動', '肌肉僵硬', '肌陣攣', '呼吸變慢', '肺部濕囉音或喘鳴', '膀胱脹', '蒜味或溶劑味', '口腔灼傷', '口鼻煤灰', '針孔痕跡', '皮膚壓傷', '頭部外傷'],
    orders: ['Finger-stick glucose', 'BCS', 'ECG', 'VBG', 'Acetaminophen level'], extra: ['Ethanol', 'Salicylate level', 'CBC/DC', 'COHb', 'Lactate', 'GOT/GPT', 'PT/aPTT', 'CK', 'Ca', 'Mg', 'Troponin', 'Serum osmolality', 'Cholinesterase', 'Urine paraquat（dithionite）', 'Urine drug screen', 'Methemoglobin', 'Digoxin level', 'Lithium level', 'Valproate level', 'U/A', 'urine hCG', 'CXR', 'KUB', 'Brain CT（non-contrast）'],
    red: '呼吸抑制、意識下降、抽搐、低血壓、心律不整、QRS 變寬或 QTc 延長、高體溫；腐蝕劑傷及呼吸道；巴拉刈、有機磷；CO 合併意識喪失或懷孕（SpO₂ 可能假性正常，要驗 COHb）；濃煙吸入高乳酸想氰化物；自殺意圖：不單獨留置、照會精神科、依法通報' },

  { id: 'etoh', name: '酒醉', match: /^(?![\s\S]*(?:過敏|疹))[\s\S]*(?:酒醉|喝醉|醉酒|酒精中毒|酒精戒斷|戒酒|酒後|喝酒|飲酒|酒駕|drunk|alcohol (?:intox|withdraw)|EtOH|ethanol)/i,
    secs: [
      SEC('經過', [HIST_SRC, TX('etohAmt', '喝了多少', '例：啤酒 6 罐、高粱半瓶'), TM('onset', '最後一次喝'),
        S('etohFreq', '平日喝酒', ['很少', '每週幾次', '每天', '不清楚']),
        S('etohSrc', '酒的來源', ['市售酒類', '私釀或來源不明', '工業或消毒酒精', '不清楚']),
        S('trend', '意識變化', ['越來越清醒', '沒有變化', '越來越差', '時好時壞'])]),
      SEC('外傷', [S('headHit', '頭部撞擊', ['有', '沒有', '不清楚或沒人看到'])]),
      SEC('症狀', [T('sx', '症狀', ['意識喪失', '頸部疼痛', '嘔吐', '吐血或黑便', '嘔吐後劇烈胸痛', '喘或嗆咳', '腹痛', '發燒', '抽搐', '肢體無力或麻', '複視', '視力模糊', '手抖或冒汗', '幻覺'])]),
      SEC('背景', [T('risk', '背景', ['近期停酒或減量', '以前戒斷抽搐或譫妄', '癲癇', '肝硬化或靜脈瘤', '近日很少進食', R.antico, R.antiplt, '胰島素或降血糖藥', '併用安眠藥或毒品', '精神科病史'])]),
      SEC('安全', [SI_NOW, PRIOR_SA, REFUSE, CAPACITY])],
    scores: [],
    peDo: ['GCS 和呼吸道保護', '核心體溫', '頭皮', '頸椎壓痛（酒醉不可靠）', '瞳孔和眼球運動', '四肢肌力', '手抖、冒汗', '肺音', '頸部皮下氣腫', '腹部', '肝病徵象'],
    peFind: ['酒味', '呼吸道保護差', '低體溫', '頭皮血腫或撕裂傷', '瞳孔不等大', '局部神經學異常', '眼球運動異常或眼振', '意識混亂', '手抖冒汗', '頸椎壓痛', '肺部囉音', '頸部皮下氣腫', '腹部壓痛', '黃疸或腹水'],
    orders: ['Finger-stick glucose'], extra: ['Ethanol', 'BCS', 'CBC/DC', 'ECG', 'VBG', 'Lactate', 'Mg', 'GOT/GPT', 'Lipase', 'CK', 'NH3', 'PT/aPTT', 'Serum ketone', 'Serum osmolality', 'Urine drug screen', 'Acetaminophen level', 'CXR', 'Brain CT（non-contrast）', 'C-spine CT（non-contrast）', 'C-spine X-ray', 'Tetanus toxoid'],
    red: '意識未改善或與酒量不符；頭部外傷低門檻 CT（酒醉時病史和 PE 不可靠）；低血糖、低體溫、局部神經異常、眼肌麻痺；吸入；嘔吐後胸痛；戒斷抽搐或譫妄；不明酒類加視力模糊想甲醇；拒絕治療先評估決定能力' },

  { id: 'psych', name: '精神科', match: /^(?![\s\S]*(?:跳樓|墜樓|胸|心悸|喘|呼吸|暈|昏|意識|譫妄|混亂|抽搐|無力|酒|戒斷))[\s\S]*(?:躁動|激動|幻聽|幻覺|妄想|焦慮|恐慌|agitat|panic)|^(?![\s\S]*(?:跳樓|墜樓))[\s\S]*(?:自殺|自傷|想死|割腕|(?:^|[^睛眼球珠往向])上吊|憂鬱|情緒低落|自言自語|思覺失調|精神科|精神病|psych|suicid)/i,
    secs: [
      SEC('問題', [M('psyProb', '主要問題', ['自殺意念', '自傷或自殺行為', '激動或攻擊', '幻覺或妄想', '焦慮恐慌', '情緒低落', '情緒高亢或不睡', '行為混亂']),
        TM('onset', '什麼時候開始'), S('firstEp', '第一次或復發', ['第一次', '以前有過', '不清楚']),
        S('escort', '誰陪同', ['獨自來', '家屬朋友', '警消送來', '機構或學校'])]),
      SEC('安全評估（逐題親自問）', [SI_NOW,
        S('siPlan', '有具體計畫', ['有', '沒有', '無法評估'], { show: A => A.siNow === '有' }),
        S('siAct', '打算付諸行動', ['有', '沒有', '無法評估'], { show: A => A.siNow === '有' }),
        S('siMeans', '可取得工具或藥物', ['有', '沒有', '無法評估'], { show: A => A.siNow === '有' }),
        S('attempt', '這次已經嘗試', ['有', '沒有', '無法評估']),
        M('attemptHow', '方式', ['割傷', '服藥或毒物', '上吊', '燒炭', '跳樓', '其他'], { show: A => A.attempt === '有' }),
        TM('attemptTime', '嘗試時間', undefined, { show: A => A.attempt === '有' }),
        PRIOR_SA,
        S('hiNow', '想傷害別人', ['有', '沒有', '無法評估']),
        S('cmdHalluc', '命令式幻聽', ['有', '沒有', '無法評估'], { show: hasOpt('psyProb', '幻覺或妄想') }),
        S('weapon', '身上或現場有危險物品', ['有', '沒有', '未確認'])]),
      SEC('身體原因', [T('sx', '身體症狀', ['意識波動或定向混亂', '發燒', '頭痛', '頭部撞擊', '抽搐', '肢體無力或麻', '肌肉僵硬或顫抖', '胸痛', '喘', '心悸', '近期急性病或手術'])]),
      SEC('背景', [T('risk', '背景', ['精神科病史', '最近飲酒或用毒品', '突然停酒或停安眠藥', '酒精或藥物濫用', '失智或腦部疾病', '甲狀腺疾病', '近期新藥或類固醇', '獨居或缺乏支持']),
        S('adherence', '精神科用藥', ['規律服藥', '常漏藥', '自行停藥', '沒有用藥', '不清楚']),
        REFUSE, CAPACITY, PREG])],
    scores: [],
    peDo: ['生命徵象和體溫', '定向感、注意力', '理解和判斷（決定能力）', '傷口深度、遠端感覺運動血流', '頸部勒痕', '瞳孔', '肌張力、震顫、clonus', '頸部僵硬', '四肢肌力', '甲狀腺', '冒汗、針孔'],
    peFind: ['定向感異常', '注意力不集中', '躁動', '自傷傷口', '傷及肌腱或神經血管', '頸部勒痕', '瞳孔異常', '肌肉僵硬', '震顫或 clonus', '頸部僵硬', '局部神經學異常', '甲狀腺腫大', '針孔痕跡'],
    orders: ['Finger-stick glucose'], extra: ['Ethanol', 'BCS', 'Acetaminophen level', 'ECG', 'CBC/DC', 'U/A', 'urine hCG', 'Urine drug screen', 'TSH', 'Free T4', 'CK', 'GOT/GPT', 'COHb', 'Lithium level', 'Valproate level', 'Brain CT（non-contrast）', 'Tetanus toxoid'],
    red: '有計畫、工具或已嘗試：不單獨留置、移除危險物品、照會精神科、依法通報；命令式幻聽、攻擊風險；吞藥或燒炭改中毒套餐，跳樓改外傷套餐；上吊看頸部和呼吸道；第一次發作、老人、意識波動、發燒、生命徵象異常、肌肉僵硬、抽搐先想器質性或中毒' },

  { id: 'general', name: '通用', match: null,
    secs: [
      SEC('發作', [ONSET, ONSET_T, COURSE, TX('site', '哪裡不舒服', '例：右肩'), S('char', '性質', ['悶痛', '刺痛', '絞痛', '灼熱', '脹痛']), TX('radTx', '放射到哪裡', '例：右手臂'), SEV, TX('modify', '誘發或緩解', '例：活動加重、休息緩解')]),
      SEC('伴隨症狀', [T('sx', '伴隨症狀', ['發燒', '噁心嘔吐', '胸痛', '喘', '腹痛', '頭痛', '頭暈', '暈厥', '意識改變', '肢體無力或麻', '黑便', '解尿疼痛', '體重減輕'])]),
      SEC('背景', [T('risk', '背景', ['以前發生過', '近期住院或手術', '近期外傷', '近期新藥或調整藥物', R.antico]), LMP_F])],
    scores: [],
    peDo: ['意識、定向感', '心音、雜音', '肺音', '腹部壓痛', '四肢水腫', '皮膚'],
    peFind: ['意識混亂', '局部神經學異常', '心雜音', '肺部囉音', '腹部壓痛', '下肢水腫', '脫水徵象', '皮疹'],
    orders: [], extra: ['CBC/DC', 'BCS', 'CRP', 'U/A', 'CXR', 'ECG', 'Finger-stick glucose', 'Troponin', 'Lactate', 'GOT/GPT', 'urine hCG'],
    red: '生命徵象異常、意識改變，或老人、免疫低下者症狀不典型時，提高警覺並改用對應主訴套餐' }
];
const PACK_ORDER = ['tox', 'psych', 'gib', 'obgyn', 'chest', 'syncope', 'headinjury', 'limb', 'trauma', 'stroke', 'seizure', 'ams', 'palp', 'head', 'dizzy', 'sob', 'uri', 'eye', 'ent', 'abd', 'etoh', 'gi', 'back', 'gu', 'fever', 'skin', 'allergy'];

/* 主訴偵測：index.html 的 detectPack(text, age) 直接呼叫這個函式 */
const ANAPH_RE = /過敏|蕁麻疹|風疹塊|血管性水腫|嘴唇腫|舌頭腫|蜂螫|蜂叮|虎頭蜂|allerg|anaphyla|urticaria|angioedema/i;
/* 吃、喝、打針、接觸某物之後出現呼吸道或皮膚症狀：算過敏（嗆到、噎到、異物、喝酒不算） */
const EXPOSE_RE = /^(?![\s\S]*(?:酒|嗆|噎|卡|魚刺|魚骨|異物|骨頭))[\s\S]*(?:吃|食用|喝|服|接觸|碰|擦|塗|注射|打(?=[完了]?(?:針|藥|疫苗|點滴|顯影)))[^，,。；;\n]{0,8}?(?:之後|以後|後|完)[^。；;\n]{0,12}?(?:喘|呼吸困難|呼吸急促|呼吸不順|呼吸費力|吸不到氣|喉嚨(?:腫|緊|癢)|喉頭(?:腫|緊)|疹|癢|風疹塊|嘴唇腫|唇腫|嘴巴腫|舌頭腫|眼皮腫|臉腫|臉部腫)/;
/* 單側、疼痛的紅疹或水泡（疑帶狀疱疹）：算皮膚，不算過敏 */
const ZOSTER_RE = /^(?![\s\S]*(?:全身|多處|四肢|雙側|兩側))(?=[\s\S]*(?:[左右]|單側|一側|半邊|半側|帶狀))(?=[\s\S]*(?:疹|水泡|起泡|紅斑))[\s\S]*(?:痛|疼)/;
const FEVER_RE = /發燒|發高燒|高燒|發熱|fever|febrile/i;
const KID_FEVER_RE = /(?:兒童|小兒|嬰兒|幼兒|寶寶|新生兒|小孩).{0,4}(?:發燒|發高燒|高燒|發熱)/;
function routePack(text, age) {
  const s = String(text || '');
  let r = 'general';
  for (const id of PACK_ORDER) {
    const k = PACKS.find(x => x.id === id);
    if (k.match && k.match.test(s)) { r = id; break; }
  }
  // 頭暈當伴隨症狀：同時有腹痛、背痛、喘、發燒的，走那一套（子宮外孕、AAA、肺栓塞、敗血症）
  if (r === 'dizzy') { const alt = ['abd', 'back', 'sob', 'fever'].find(id => PACKS.find(x => x.id === id).match.test(s)); if (alt) r = alt; }
  if (r === 'allergy' && !ANAPH_RE.test(s) && ZOSTER_RE.test(s)) r = 'skin';
  if (['sob', 'uri', 'gi', 'abd', 'chest', 'syncope', 'palp', 'eye', 'ent', 'skin', 'fever'].includes(r) && (ANAPH_RE.test(s) || EXPOSE_RE.test(s))) r = 'allergy';
  else if (r === 'general' && EXPOSE_RE.test(s)) r = 'allergy';
  const a = parseAge(age);
  const kid = (a != null && a < 14) || KID_FEVER_RE.test(s);
  if (r === 'seizure' && kid && (a == null || a < 6) && (FEVER_RE.test(s) || /熱性|熱痙攣/.test(s))) return 'pedsfever';
  if (kid && !['psych', 'tox', 'etoh', 'headinjury', 'limb', 'trauma', 'seizure', 'stroke', 'allergy'].includes(r) && (r === 'fever' || FEVER_RE.test(s))) r = 'pedsfever';
  return r;
}

const detectPack = (text, age) => routePack(text, age);
const packOf = p => PACKS.find(k => k.id === p.pack) || PACKS[PACKS.length - 1];

function triOf(A, lb) {
  let first;
  for (const k of Object.keys(A || {})) {
    if (k === '__old') continue;
    const v = A[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && v[lb]) { if (v[lb] === 'y') return 'y'; if (first === undefined) first = v[lb]; }
  }
  if (first !== undefined) return first;
  const o = A && A.__old;
  return o && typeof o === 'object' && o[lb] ? o[lb] : undefined;
}
/* 去掉否定句再比對主訴和自述（「沒有流口水」不算）；無法、沒辦法不是否定 */
const negStrip = s => String(s || '').replace(/(?:沒有|沒(?!辦法)|無(?!法)|否認|denied|\bno\b)\s*[^，,；;。\s]{0,12}/gi, ' ');
const triB = (A, lb) => { const x = triOf(A, lb); return x === undefined ? undefined : x === 'y'; };
const pfHas = (p, lb) => (((p.intake || {}).peFind) || []).includes(lb);
const ageNum = p => { const a = parseAge(p.age); return a == null ? undefined : a; };
const ynB = v => (v === '是' ? true : v === '否' ? false : undefined);
const notAdult = (p, name) => { const a = ageNum(p); return a !== undefined && a < 18 ? { name, text: '不適用（未滿 18 歲，依臨床判斷）', level: '' } : null; };
const legSwell = (p, A) => (pfHas(p, '單側下肢腫脹') ? true : triB(A, '單側腳腫'));
function scoreItems(list) {
  let s = 0; const hit = [], miss = [];
  for (const [nm, pt, v] of list) { if (v === undefined) miss.push(nm); else if (v) { s += pt; hit.push(nm); } }
  return { s, hit, miss };
}
const SCORES = {
  heart(p, A) {
    const nm = 'HEART', na = notAdult(p, nm);
    if (na) return na;
    const pick = (qid, opts) => { const i = opts.indexOf(A[qid]); return i < 0 ? undefined : i; };
    const age = ageNum(p), v = p.vitals || {}, ph = (p.intake || {}).ph || [];
    const chip = { [R.htn]: 'HTN', [R.dm]: 'DM' };
    const yes = l => triOf(A, l) === 'y' || ph.includes(chip[l]);
    const rfl = [R.htn, R.dm, R.lipid, R.smoke, R.obese, R.fhx];
    const rfn = rfl.filter(yes).length;
    const ath = triOf(A, R.cad) === 'y' || triOf(A, R.cva) === 'y' || ph.includes('CAD') || ph.includes('中風');
    const known = rfl.every(l => yes(l) || triOf(A, l) !== undefined) && [R.cad, R.cva].every(l => triOf(A, l) !== undefined);
    const parts = [
      ['History', pick('heartHx', ['低度懷疑', '中度懷疑', '高度懷疑'])],
      ['ECG', pick('heartEcg', ['正常', '非特異性再極化異常', '明顯 ST 偏移'])],
      ['Age', age === undefined ? undefined : (age >= 65 ? 2 : age >= 45 ? 1 : 0)],
      ['Risk', ath || rfn >= 3 ? 2 : known ? (rfn >= 1 ? 1 : 0) : undefined],
      ['Troponin', pick('heartTrop', ['正常', '1–3 倍正常上限', '超過 3 倍'])]];
    const miss = parts.filter(x => x[1] === undefined).map(x => x[0]);
    const s = parts.reduce((a, x) => a + (x[1] || 0), 0);
    const detail = parts.filter(x => x[1] !== undefined).map(x => x[0] + ' ' + x[1]).join('、');
    const dd = [A.char === '撕裂痛' && '撕裂痛', pfHas(p, '雙臂收縮壓差 >20') && '雙臂血壓差', pfHas(p, '脈搏不對稱') && '脈搏不對稱',
      ...['暈厥', '劇烈嘔吐後發作', '肢體無力或麻', '主動脈瘤或剝離史', 'Marfan 等結締組織病', '主動脈瓣疾病或手術', '主動脈疾病家族史'].filter(l => triOf(A, l) === 'y'),
      ...['單側呼吸音減弱', '皮下氣腫', '局部神經學異常', '新的心雜音'].filter(l => pfHas(p, l))].filter(Boolean);
    // 有剝離等其他原因的線索：不管幾分都講，中高分接下來的抗血小板、抗凝血對剝離有害
    const ddNote = dd.length ? '有' + dd.join('、') + '：先排除主動脈剝離（及肺栓塞、氣胸、中風等），再給抗血小板或抗凝血' : '';
    if (A.heartEcg === '明顯 ST 偏移') return { name: nm, text: 'ECG 明顯 ST 偏移：不可依 HEART 視為低風險，ST 上升走 STEMI 流程' + (ddNote ? '；' + ddNote : ''), detail, level: 'bad' };
    if (v.sbp != null && v.sbp < 90) return { name: nm, text: '低血壓、不穩定：HEART 不適用' + (ddNote ? '；' + ddNote : ''), detail, level: 'bad' };
    if (miss.length) return { name: nm, text: '目前 ' + s + ' 分（還缺 ' + miss.join('、') + '）' + (ddNote ? '；' + ddNote : ''), detail, level: ddNote ? 'warn' : '' };
    if (dd.length && s <= 3) return { name: nm, text: s + ' 分，但有' + dd.join('、') + '：HEART 只評估 ACS，先排除主動脈剝離、肺栓塞、氣胸或中風等其他原因', detail, level: 'warn' };
    if (dd.length) return { name: nm, text: ddNote + '。HEART ' + s + ' 分（' + (s <= 6 ? '中度' : '高') + '風險）只評估 ACS', detail, level: s <= 6 ? 'warn' : 'bad' };
    return { name: nm, text: s + ' 分：' + (s <= 3 ? '低風險（只評估 ACS，要連續 troponin，依院內流程）' : s <= 6 ? '中度風險' : '高風險'), detail, level: s <= 3 ? 'ok' : s <= 6 ? 'warn' : 'bad' };
  },
  perc(p, A) {
    const nm = 'PERC', na = notAdult(p, nm);
    if (na) return na;
    if (A.wellsLikely === '是') return { name: nm, text: '肺栓塞最可能或同等可能：不屬低臨床機率，PERC 不適用', level: 'warn' };
    const v = p.vitals || {}, age = ageNum(p);
    const su = triB(A, R.surg), tr = triB(A, R.trauma);
    const r = scoreItems([
      ['年齡 ≥50', 1, age === undefined ? undefined : age >= 50],
      ['HR ≥100', 1, v.hr == null ? undefined : v.hr >= 100],
      ['SpO₂ <95%', 1, v.spo2 == null ? undefined : v.spo2 < 95],
      ['單側腳腫', 1, legSwell(p, A)],
      ['咳血', 1, triB(A, '咳血')],
      ['近期手術或外傷', 1, (su || tr) ? true : (su === undefined || tr === undefined) ? undefined : false],
      ['曾有 DVT／PE', 1, triB(A, R.vte)],
      ['荷爾蒙', 1, triB(A, R.hormone)]]);
    if (r.hit.length) return { name: nm, text: '陽性（' + r.hit.join('、') + '）：不能用 PERC 排除肺栓塞', level: 'warn' };
    if (r.miss.length) return { name: nm, text: '目前都沒有（還缺 ' + r.miss.join('、') + '）', level: '' };
    if (['已確認懷孕', '可能懷孕', '產後或流產後'].includes(A.preg)) return { name: nm, text: '8 項都沒有，但懷孕或產後：PERC 未驗證，不能用來排除', level: 'warn' };
    const pregOk = !fertile(p) || !!A.preg;
    return { name: nm, text: '8 項都沒有：臨床判斷低機率（<15%）、SpO₂ 未給氧時，可不驗 D-dimer', level: A.wellsLikely === '否' && pregOk ? 'ok' : '' };
  },
  wells(p, A) {
    const nm = 'Wells（PE）', na = notAdult(p, nm);
    if (na) return na;
    const v = p.vitals || {};
    const bed = triB(A, R.bed), surg = triB(A, R.surg);
    const r = scoreItems([
      ['DVT 徵象', 3, legSwell(p, A)],
      ['PE 最可能或同等可能', 3, ynB(A.wellsLikely)],
      ['HR >100', 1.5, v.hr == null ? undefined : v.hr > 100],
      ['臥床或近期手術', 1.5, (bed || surg) ? true : (bed === undefined || surg === undefined) ? undefined : false],
      ['曾有 DVT／PE', 1.5, triB(A, R.vte)],
      ['咳血', 1, triB(A, '咳血')],
      ['癌症', 1, triB(A, R.ca)]]);
    const detail = r.hit.join('、');
    if (r.miss.length) return { name: nm, text: '目前 ' + r.s + ' 分（還缺 ' + r.miss.join('、') + '）', detail, level: '' };
    return { name: nm, text: r.s + ' 分：' + (r.s > 4 ? 'PE likely，考慮 CTA' : 'PE unlikely，要驗 D-dimer 才能排除'), detail, level: r.s > 4 ? 'warn' : '' };
  },
  qsofa(p, A) {
    const v = p.vitals || {}, age = ageNum(p), nm = 'qSOFA（疑感染時）';
    if (age !== undefined && age < 18) return { name: nm, text: '未滿 18 歲不適用，依兒童評估', level: '' };
    const amsT = triOf(A, '意識改變'), lvl = ['嗜睡', '混亂', '叫不醒', '激動'].includes(A.level);
    const known = v.gcs != null || amsT !== undefined || lvl;
    const ams = (v.gcs != null && v.gcs < 15) || amsT === 'y' || lvl;
    const r = scoreItems([
      ['RR ≥22', 1, v.rr == null ? undefined : v.rr >= 22],
      ['SBP ≤100', 1, v.sbp == null ? undefined : v.sbp <= 100],
      ['意識改變', 1, known ? ams : undefined]]);
    const text = r.s + ' 分' + (r.hit.length ? '（' + r.hit.join('、') + '）' : '') + (r.miss.length ? '，還缺 ' + r.miss.join('、') : '');
    if (r.s >= 2) return age === undefined
      ? { name: nm, text: text + '：年齡看不懂，確認是成人才適用（兒童不能用這個切點）', level: 'warn' }
      : { name: nm, text: text + '：死亡風險較高，評估器官功能', level: 'bad' };
    if (r.miss.length) return { name: nm, text, level: '' };
    return { name: nm, text: text + (age === undefined ? '：年齡未知，確認成人才適用' : '：未達 2 分，不能排除敗血症'), level: '' };
  },
  curb(p, A) {
    const nm = 'CURB-65（疑肺炎時）', na = notAdult(p, nm);
    if (na) return na;
    if (p.pack === 'uri' && triOf(A, '咳嗽') !== 'y') return null;
    const v = p.vitals || {}, age = ageNum(p);
    const known = v.gcs != null || triOf(A, '意識改變') !== undefined;
    const conf = (v.gcs != null && v.gcs < 15) || triOf(A, '意識改變') === 'y';
    const r = scoreItems([
      ['意識混亂', 1, known ? conf : undefined],
      ['BUN >19', 1, ynB(A.bun19)],
      ['RR ≥30', 1, v.rr == null ? undefined : v.rr >= 30],
      ['低血壓', 1, ((v.sbp != null && v.sbp < 90) || (v.dbp != null && v.dbp <= 60)) ? true : (v.sbp == null || v.dbp == null) ? undefined : false],
      ['年齡 ≥65', 1, age === undefined ? undefined : age >= 65]]);
    const detail = r.hit.join('、');
    if (r.miss.length) return { name: nm, text: '目前 ' + r.s + ' 分（還缺 ' + r.miss.join('、') + '）', detail, level: '' };
    return { name: nm, text: r.s + ' 分：' + (r.s <= 1 ? '肺炎死亡風險低（限確診肺炎；低血氧、呼吸窘迫、無人照顧仍考慮住院）' : r.s === 2 ? '中度，考慮住院' : '嚴重，住院並評估 ICU'), detail, level: r.s <= 1 ? '' : r.s === 2 ? 'warn' : 'bad' };
  },
  centor(p, A) {
    const v = p.vitals || {}, age = ageNum(p), nm = 'Centor（McIsaac）';
    if (Array.isArray(A.main) && A.main.length && !A.main.includes('喉嚨痛')) return null;
    if (age !== undefined && age < 3) return { name: nm, text: '未滿 3 歲不適用，依臨床判斷', level: '' };
    const strong = ['流口水或吞不下口水', '吸氣喘鳴', '悶聲', '張口困難', '口底或舌下腫', '嘴唇或舌頭腫'].filter(l => triOf(A, l) === 'y')
      .concat(['懸雍垂偏移或扁桃腺周圍膨出', '吸氣喘鳴（stridor）', '流口水', '張口受限', '口底腫硬'].filter(l => pfHas(p, l)));
    const soft = ['吞嚥困難', '頸部腫或轉頭痛'].filter(l => triOf(A, l) === 'y').concat(['頸部腫脹壓痛', '咽喉正常但疼痛厲害'].filter(l => pfHas(p, l)));
    const told = negStrip((p.complaint || '') + '，' + ((p.intake || {}).story || ''));
    if (/流口水|喘鳴|悶聲|張口困難|stridor|drool/i.test(told)) strong.push('主訴或自述提到流口水、喘鳴、悶聲或張口困難');
    else if (/吞不下/.test(told)) soft.push('主訴或自述提到吞不下');
    if (strong.length || soft.length) return { name: nm, text: '有 ' + strong.concat(soft).join('、') + '：先排除會厭炎或深頸部感染，Centor 不適用', level: strong.length ? 'bad' : 'warn' };
    const fever = v.bt != null ? (v.bt > 38 || triOf(A, '發燒') === 'y') : triB(A, '發燒');
    const cough = triOf(A, '咳嗽');
    const LN = '前頸淋巴結腫大壓痛', TON = '扁桃腺腫大或化膿';
    const peDone = A.peThroat === '已做完' || pfHas(p, LN) || pfHas(p, TON);
    const r = scoreItems([
      ['發燒 >38℃', 1, fever],
      ['沒有咳嗽', 1, cough === undefined ? undefined : cough === 'n'],
      [LN, 1, peDone ? pfHas(p, LN) : undefined],
      [TON, 1, peDone ? pfHas(p, TON) : undefined]]);
    let s = r.s; const hit = r.hit.slice(), miss = r.miss.slice();
    // 呼吸道紅旗還沒問完不能給安心結論
    if (['流口水或吞不下口水', '吸氣喘鳴', '悶聲', '張口困難', '口底或舌下腫', '嘴唇或舌頭腫'].some(l => triOf(A, l) === undefined)) miss.push('呼吸道紅旗（流口水、喘鳴、悶聲、張口困難、口底腫、嘴唇舌頭腫）');
    if (age === undefined) miss.push('年齡');
    else if (age >= 3 && age < 15) { s += 1; hit.push('3–14 歲 +1'); } else if (age >= 45) { s -= 1; hit.push('≥45 歲 −1'); }
    const detail = (hit.join('、') || '—') + '（症狀超過 3 天或單側，先排除膿瘍、Lemierre）';
    if (miss.length) return { name: nm, text: '目前 ' + s + ' 分（還缺 ' + miss.join('、') + '）', detail, level: '' };
    return { name: nm, text: s + ' 分：' + (s <= 1 ? '通常不需檢測或抗生素（限症狀 ≤3 天的急性咽炎）' : s <= 3 ? '做快篩或培養，陽性才治療' : '機率高，應檢測；原文可依臨床先治療'), detail, level: s <= 1 ? 'ok' : 'warn' };
  },
  cchr(p, A) {
    const age = ageNum(p), v = p.vitals || {}, nm = 'Canadian CT Head';
    if (age !== undefined && age < 16) return { name: nm, text: '未滿 16 歲不適用（兒童看 PECARN），依臨床判斷', level: 'warn' };
    if (v.gcs != null && v.gcs < 13) return { name: nm, text: 'GCS <13 不適用，依外傷處置', level: 'bad' };
    const anti = ['warfarin', 'DOAC'].includes(A.antico) || triOf(A, R.antico) === 'y';
    const bleed = [anti && '使用抗凝血劑', triOf(A, '凝血異常') === 'y' && '凝血異常'].filter(Boolean);
    const neuro = [triOf(A, '抽搐') === 'y' && '受傷後抽搐',
      pfHas(p, '局部神經學異常') && '局部神經學異常', pfHas(p, '瞳孔不等大') && '瞳孔不等大', v.sbp != null && v.sbp < 90 && 'SBP <90'].filter(Boolean);
    const high = [A.cchrGcs2h === '是' && '滿 2 小時 GCS <15', pfHas(p, '疑凹陷或開放性顱骨骨折') && '疑開放或凹陷骨折',
      ['熊貓眼', 'Battle sign', '耳鼻流出清澈液體', '鼓膜後出血'].some(x => pfHas(p, x)) && '顱底骨折徵象',
      triOf(A, '嘔吐 ≥2 次') === 'y' && '嘔吐 ≥2 次', age !== undefined && age >= 65 && '≥65 歲'].filter(Boolean);
    const med = [triOf(A, '受傷前失憶 ≥30 分鐘') === 'y' && '受傷前失憶 ≥30 分鐘',
      ['高處跌落（≥3 呎約 1 公尺或 5 階）', '行人被車撞', '被拋出車外'].includes(A.hiMech) && '危險機轉'].filter(Boolean);
    // 規則的排除條件不等於可以不做 CT：高風險因子要一起講，不能被「不適用」蓋掉
    if (bleed.length || neuro.length) return { name: nm,
      text: '規則不適用（' + bleed.concat(neuro).join('、') + '），不能用它排除 CT' +
        (bleed.length ? '；抗凝血或凝血異常加頭部外傷多半要做 CT 並驗 INR，依臨床判斷，衛教遲發性出血' : '') +
        (high.concat(med).length ? '；另有風險因子：' + high.concat(med).join('、') : ''),
      level: neuro.length || high.length ? 'bad' : 'warn' };
    if (high.length) return { name: nm, text: '高風險（' + high.join('、') + '）：需要 CT', level: 'bad' };
    if (med.length) return { name: nm, text: '中風險（' + med.join('、') + '）：建議 CT', level: 'warn' };
    const etohCC = /酒醉|喝醉|醉酒|酒後|EtOH/i.test(negStrip(p.complaint));
    const miss = [triOf(A, '飲酒') === undefined && !etohCC && '飲酒', !A.cchrGcs2h && '2 小時 GCS', triOf(A, '嘔吐 ≥2 次') === undefined && '嘔吐', triOf(A, '受傷前失憶 ≥30 分鐘') === undefined && '受傷前失憶', !A.hiMech && '機轉',
      !A.antico && '抗凝血劑', triOf(A, '凝血異常') === undefined && '凝血異常', triOf(A, '抽搐') === undefined && '抽搐',
      A.cchrPe !== '已做完' && '頭皮與顱底徵象 PE', age === undefined && '年齡', v.gcs == null && 'GCS'].filter(Boolean);
    if (miss.length) return { name: nm, text: '目前沒有風險因子（還缺 ' + miss.join('、') + '）', level: '' };
    if (A.antico === '不確定') return { name: nm, text: '抗凝血劑不確定：確認沒有才可依規則不做 CT', level: 'warn' };
    const inc = ['意識喪失', '失憶', '意識混亂'].map(l => triOf(A, l));
    if (!inc.includes('y')) return { name: nm, text: inc.includes(undefined) ? '目前沒有風險因子（還缺 意識喪失、失憶、混亂）' : '沒有意識喪失、失憶或混亂：不在規則適用範圍，依臨床判斷', level: '' };
    if (A.cchrGcs2h === '未滿 2 小時' || (v.gcs != null && v.gcs < 15)) return { name: nm, text: 'GCS <15 或未滿 2 小時：滿 2 小時回到 15 才可依規則不做 CT', level: 'warn' };
    if (triOf(A, '飲酒') === 'y' || etohCC) return { name: nm, text: '沒有高或中風險因子，但有飲酒：病史和意識評估不可靠，不能靠規則排除，依臨床判斷', level: 'warn' };
    if (A.hiMech === '機車或腳踏車') return { name: nm, text: '機車或腳踏車事故：規則只列被拋出車外；有彈飛或未戴安全帽時依臨床判斷', level: '' };
    return { name: nm, text: '沒有高或中風險因子：依規則可不做 CT（限受傷 24 小時內、未懷孕）', level: 'ok' };
  },
  ottawa(p, A) {
    const loc = A.limbLoc, age = ageNum(p);
    if (!['腳踝', '足部', '膝蓋'].includes(loc)) return null;
    const knee = loc === '膝蓋', nm = knee ? 'Ottawa knee' : 'Ottawa ankle／foot', minAge = knee ? 2 : 5;
    if (A.limbMech === '沒有外傷') return { name: nm, text: '只用於急性外傷，沒有外傷時不適用', level: '' };
    const stop = [(pfHas(p, '變形') || triOf(A, '變形') === 'y') && '變形', pfHas(p, '開放性傷口') && '開放性傷口', pfHas(p, '遠端脈搏弱') && '遠端脈搏弱'].filter(Boolean);
    if (stop.length) return { name: nm, text: '有' + stop.join('、') + '：不用規則，直接影像並處理', level: 'bad' };
    const urgent = [(pfHas(p, '肢體冰冷蒼白') || triOf(A, '肢體冰冷或蒼白') === 'y') && '肢體冰冷蒼白', pfHas(p, '被動牽拉劇痛') && '被動牽拉劇痛',
      (pfHas(p, '皮膚紫黑或水泡') || triOf(A, '皮膚紫黑或水泡') === 'y') && '皮膚紫黑或水泡', triOf(A, '疼痛遠超過外觀') === 'y' && '疼痛遠超過外觀'].filter(Boolean);
    if (urgent.length) return { name: nm, text: '有' + urgent.join('、') + '：疑肢體缺血、腔室症候群或壞死性筋膜炎，Ottawa 不適用，立即處理', level: 'bad' };
    if (age !== undefined && age < minAge) return { name: nm, text: '未滿 ' + minAge + ' 歲證據不足，依臨床判斷', level: '' };
    const nwb = A.nwb === '受傷當下和急診都走不到' && '無法承重';
    const hits = (knee
      ? [age !== undefined && age >= 55 && '≥55 歲', pfHas(p, '髕骨單獨壓痛') && '髕骨壓痛', pfHas(p, '腓骨頭壓痛') && '腓骨頭壓痛', pfHas(p, '膝蓋無法彎到 90 度') && '無法彎到 90 度', nwb]
      : [pfHas(p, '外踝後緣或尖端壓痛') && '外踝壓痛', pfHas(p, '內踝後緣或尖端壓痛') && '內踝壓痛', pfHas(p, '第五蹠骨基部壓痛') && '第五蹠骨基部壓痛', pfHas(p, '舟狀骨壓痛') && '舟狀骨壓痛', nwb]).filter(Boolean);
    if (hits.length) return { name: nm, text: '需要 X 光（' + hits.join('、') + '）', level: 'warn' };
    const out = [triOf(A, '麻木或無力') === 'y' && '麻木或無力', pfHas(p, '遠端感覺異常') && '遠端感覺異常',
      (pfHas(p, '肌肉緊繃') || triOf(A, '腫脹緊繃越來越痛') === 'y') && '腫脹緊繃或肌肉緊繃',
      (pfHas(p, '關節紅熱') || triOf(A, '關節紅熱') === 'y') && '關節紅熱', triOf(A, '發燒') === 'y' && '發燒'].filter(Boolean);
    if (out.length) return { name: nm, text: '有 ' + out.join('、') + '：規則不適用，依臨床判斷', level: 'warn' };
    const miss = [A.nwb !== '走得到（跛行也算）' && '能否走 4 步', A.ottawaPalp !== '按過（有壓痛的勾在 PE）' && '按壓痛點', !A.limbMech && '機轉', age === undefined && '年齡'].filter(Boolean);
    if (miss.length) return { name: nm, text: '目前沒有陽性項目（還缺 ' + miss.join('、') + '）', level: '' };
    return { name: nm, text: '都沒有：依規則可不照 X 光（限 ' + (knee ? '7' : '10') + ' 天內急性鈍傷、意識清楚、沒有其他劇痛傷）', level: 'ok' };
  },
  osah(p, A) {
    const age = ageNum(p), v = p.vitals || {}, nm = 'Ottawa SAH', onset = A.headOnset;
    if (onset === '超過 1 小時' || onset === '漸進數天') return { name: nm, text: '不是 1 小時內達最痛，規則不適用，依臨床判斷', level: '' };
    if (age !== undefined && age < 16) return { name: nm, text: '未滿 16 歲不適用，依臨床判斷', level: '' };
    const excl = [v.gcs != null && v.gcs < 15 && 'GCS <15', A.headPrior === '和以往相同' && '和以往頭痛相同',
      ...['意識改變', '肢體無力或麻', '講話不清', '抽搐', '近期頭部外傷', '動脈瘤、SAH 或腦手術史'].map(l => triOf(A, l) === 'y' && l),
      ...['瞳孔不等大', '顏面不對稱', '單側肌力下降', '辨距不良', '視乳突水腫'].map(l => pfHas(p, l) && l)].filter(Boolean);
    if (excl.length) return { name: nm, text: '不適用（' + excl.join('、') + '），依臨床判斷，不能用來排除 SAH', level: 'warn' };
    const hits = [age !== undefined && age >= 40 && '≥40 歲', triOf(A, '頸部痛或僵硬') === 'y' && '頸部痛或僵硬', triOf(A, '目擊意識喪失') === 'y' && '目擊意識喪失',
      triOf(A, '用力或運動時發作') === 'y' && '用力時發作', onset === '數秒內最痛（雷擊型）' && '雷擊型', (pfHas(p, '頸部屈曲受限') || pfHas(p, '頸部僵硬')) && '頸部僵硬或屈曲受限'].filter(Boolean);
    if (hits.length) return { name: nm, text: '有（' + hits.join('、') + '）：不能排除 SAH', level: 'warn' };
    const miss = ['頸部痛或僵硬', '目擊意識喪失', '用力或運動時發作'].filter(l => triOf(A, l) === undefined);
    if (!A.headPrior || ['意識改變', '肢體無力或麻', '講話不清', '抽搐', '近期頭部外傷', '動脈瘤、SAH 或腦手術史'].some(l => triOf(A, l) === undefined)) miss.push('排除條件（神經症狀、病史、和以往比較）');
    if (!onset) miss.push('多快到最痛');
    if (A.peNeck !== '已做完') miss.push('頸部屈曲 PE');
    if (age === undefined) miss.push('年齡');
    if (v.gcs == null) miss.push('GCS');
    if (miss.length) return { name: nm, text: '目前都沒有（還缺 ' + miss.join('、') + '）', level: '' };
    return { name: nm, text: '都沒有：可排除 SAH（限清醒、≥16 歲、14 天內新發嚴重、1 小時內達最痛的非外傷性頭痛）', level: 'ok' };
  },
  sfsr(p, A) {
    const v = p.vitals || {}, nm = 'San Francisco Syncope Rule', na = notAdult(p, nm);
    if (na) return na;
    const hits = [triOf(A, R.chf) === 'y' && '心衰病史', A.hct30 === '是' && 'Hct <30%', A.syncEcg === '異常（非竇性或新變化）' && 'ECG 異常', triOf(A, '喘') === 'y' && '喘', v.sbp != null && v.sbp < 90 && 'SBP <90'].filter(Boolean);
    if (hits.length) return { name: nm, text: '高風險（' + hits.join('、') + '）', level: 'bad' };
    const miss = [triOf(A, R.chf) === undefined && '心衰病史', !A.hct30 && 'Hct', !A.syncEcg && 'ECG', triOf(A, '喘') === undefined && '喘', v.sbp == null && 'SBP'].filter(Boolean);
    if (miss.length) return { name: nm, text: '目前都沒有（還缺 ' + miss.join('、') + '）', level: '' };
    const excl = [v.gcs != null && v.gcs < 15 && '意識未恢復', triOf(A, '抽搐動作') === 'y' && '抽搐動作'].filter(Boolean);
    if (excl.length) return { name: nm, text: '不適用（' + excl.join('、') + '），先找其他原因', level: 'warn' };
    const flags = [A.posture === '運動中' && '運動中暈厥', A.posture === '躺著' && '躺著發生',
      ...['胸痛', '心悸', '黑便', '心律不整或節律器', '結構性心臟病', '家族猝死史'].filter(l => triOf(A, l) === 'y'),
      ...['心雜音', '神經學異常', '肛診黑便'].filter(l => pfHas(p, l))].filter(Boolean);
    // 套餐自己的紅旗：SAH、主動脈、肺栓塞、中風造成的暈厥，SFSR 不適用
    const lethal = [...['突發劇烈頭痛', '突發腹痛或背痛', '咳血', '單側腳腫', '肢體無力或麻'].filter(l => triOf(A, l) === 'y'),
      ...['腹部搏動性腫塊', '單側下肢腫脹', '雙臂收縮壓差 >20'].filter(l => pfHas(p, l))];
    if (lethal.length) return { name: nm, text: '五項都沒有，但有 ' + flags.concat(lethal).join('、') + '：先排除蜘蛛網膜下腔出血、主動脈剝離或 AAA、肺栓塞、中風，不能當低風險', level: 'warn' };
    if (flags.length) return { name: nm, text: '五項都沒有，但有 ' + flags.join('、') + '：不能當低風險', level: 'warn' };
    return { name: nm, text: '五項都沒有：規則低風險，不能單獨決定離院（驗證研究敏感度不一；限初步評估後仍找不到原因者）', level: '' };
  },
  hints(p, A) {
    const nm = 'HINTS', nysPe = ['方向改變眼振', '垂直眼振'].filter(x => pfHas(p, x));
    const neuro = ['辨距不良', '無法 tandem gait', '無法獨立站立或行走', '構音不清', '單側無力', '複視'].filter(x => pfHas(p, x))
      .concat(['複視', '講話不清', '吞嚥困難', '顏面麻木或嘴歪', '肢體無力或麻'].filter(x => triOf(A, x) === 'y' && !pfHas(p, x)))
      .concat(A.gait === '無法站立或行走' ? ['無法站立或行走'] : []);
    if (neuro.length) return { name: nm, text: '有神經學異常（' + neuro.join('、') + '）：不靠 HINTS 排除，依中風流程評估', level: 'bad' };
    if (A.dzPattern === '陣發') return { name: nm, text: '陣發性頭暈不適用 HINTS（姿勢誘發時做 Dix-Hallpike）', level: '' };
    if (!A.hintsHit && !A.hintsNys && !A.hintsSkew && !nysPe.length) return { name: nm, text: '還沒做（只適用急性持續性眩暈且有眼振）', level: '' };
    if (A.hintsNys === '沒有眼振' && !nysPe.length) return A.hintsSkew === '有'
      ? { name: nm, text: '沒有眼振不適用 HINTS，但有 Skew：疑中樞，看步態和神經學', level: 'warn' }
      : { name: nm, text: '沒有眼振不適用 HINTS：看能否獨立行走和神經學', level: '' };
    const hitC = ['雙側正常', '雙側異常', '無法評估'].includes(A.hintsHit);
    const central = [hitC && A.hintsNys && '甩頭試驗' + A.hintsHit,
      (['方向改變、垂直或純旋轉', '無法評估'].includes(A.hintsNys) || nysPe.length) && (nysPe.length ? nysPe.join('、') : '眼振' + A.hintsNys),
      A.hintsSkew === '有' && 'Skew', A.hintsSkew === '無法評估' && 'Skew 無法評估', triOf(A, '新的單側聽力下降') === 'y' ? '新的單側聽力下降' : pfHas(p, '單側聽力下降') && '單側聽力下降'].filter(Boolean);
    if (central.length) return { name: nm, text: '有中樞徵象（' + central.join('、') + '）：疑後循環中風，早期 MRI 陰性也不能排除', level: 'bad' };
    if (hitC) return { name: nm, text: '甩頭試驗' + A.hintsHit + '：要確認有眼振才算中樞徵象', level: '' };
    if (A.hintsHit && A.hintsNys && A.hintsSkew) {
      if (A.gait === '要扶才能走') return { name: nm, text: '三項都偏周邊，但要扶才能走：不能當周邊，看神經學', level: 'warn' };
      const need = [A.dzPattern !== '持續' && '持續或陣發', !A.gait && '能否獨立行走',
        ['複視', '講話不清', '吞嚥困難', '顏面麻木或嘴歪', '肢體無力或麻'].some(x => triOf(A, x) === undefined) && '神經症狀'].filter(Boolean);
      return need.length
        ? { name: nm, text: '三項都偏周邊，但還不知道' + need.join('、'), level: '' }
        : { name: nm, text: '三項都偏周邊（限受過 HINTS 訓練、急性持續性眩暈且有眼振）', level: 'ok' };
    }
    return { name: nm, text: '目前沒有中樞徵象（還有項目沒做）', level: '' };
  },
  alvarado(p, A) {
    if (!appyArea(A, p)) return null;
    const v = p.vitals || {};
    const nau = triOf(A, '噁心'), vom = triOf(A, '嘔吐');
    const nv = nau === 'y' || vom === 'y' ? true : nau === 'n' && vom === 'n' ? false : undefined;
    const peItem = lb => (pfHas(p, lb) ? true : A.abdPe === '已做完' ? false : undefined);
    const r = scoreItems([
      ['疼痛轉移', 1, A.migrate ? A.migrate.indexOf('有轉移') === 0 : undefined],
      ['食慾差', 1, triB(A, '食慾差')],
      ['噁心嘔吐', 1, nv],
      ['RLQ 壓痛', 2, peItem('RLQ 壓痛')],
      ['反彈痛', 1, peItem('反彈痛')],
      ['BT ≥37.3', 1, v.bt == null ? undefined : v.bt >= 37.3],
      ['WBC >10k', 2, ynB(A.wbc10)],
      ['Left shift', 1, ynB(A.leftShift)]]);
    const detail = (r.hit.join('、') || '—') + '（女性會高估、兒童校準不穩，不單獨決定開刀）', nm = 'Alvarado（疑闌尾炎時）';
    if (r.miss.length) return { name: nm, text: '目前 ' + r.s + ' 分（還缺 ' + r.miss.join('、') + '）', detail, level: '' };
    if (r.s <= 4) {
      // 低分只講闌尾炎：育齡女性或不穩定時不給綠色
      const gyn = [['已確認懷孕', '可能懷孕', '產後或流產後'].includes(A.preg) && A.preg, triOf(A, '陰道出血') === 'y' && '陰道出血', triOf(A, '子宮外孕或輸卵管手術史') === 'y' && '子宮外孕史'].filter(Boolean);
      const unknown = p.sex === 'F' && fertile(p) && !['否認懷孕', '已停經'].includes(A.preg);
      const unstable = [triOf(A, '暈厥或快昏倒') === 'y' && '暈厥或快昏倒', v.sbp != null && v.sbp < 100 && 'SBP <100', v.hr != null && v.hr > 100 && 'HR >100'].filter(Boolean);
      if (gyn.length || unknown || unstable.length) {
        const why = gyn.concat(unstable);
        return { name: nm, text: r.s + ' 分，但' + (why.length ? '有 ' + why.join('、') : '懷孕狀態未確認') + '：' + (gyn.length || unknown ? '先驗孕排子宮外孕' : '先找不穩定的原因') + '，Alvarado 不適用於此判斷', detail, level: 'warn' };
      }
    }
    return { name: nm, text: r.s + ' 分：' + (r.s <= 4 ? '闌尾炎機會低（其他腹痛原因仍要評估）' : r.s <= 6 ? '符合但不確定，需進一步評估' : r.s <= 8 ? '可能是闌尾炎' : '極可能是闌尾炎'), detail, level: r.s <= 4 ? 'ok' : 'warn' };
  },
  gbs(p, A) {
    const v = p.vitals || {}, nm = 'Glasgow-Blatchford（上消化道出血）', na = notAdult(p, nm);
    if (na) return na;
    const type = A.gibType || [];
    if (type.length && !type.some(x => ['吐鮮血', '咖啡渣嘔吐物', '黑便'].includes(x))) return null;
    const num = x => { const n = parseFloat(x); return isNaN(n) ? undefined : n; };
    const bun = num(A.gbsBun), hb = num(A.gbsHb), sex = p.sex;
    const parts = [
      ['BUN', bun === undefined ? undefined : bun >= 70 ? 6 : bun >= 28 ? 4 : bun >= 22.4 ? 3 : bun >= 18.2 ? 2 : 0],
      ['Hb', hb === undefined || (sex !== 'M' && sex !== 'F') ? undefined : sex === 'M' ? (hb >= 13 ? 0 : hb >= 12 ? 1 : hb >= 10 ? 3 : 6) : (hb >= 12 ? 0 : hb >= 10 ? 1 : 6)],
      ['SBP', v.sbp == null ? undefined : v.sbp >= 110 ? 0 : v.sbp >= 100 ? 1 : v.sbp >= 90 ? 2 : 3],
      ['HR ≥100', v.hr == null ? undefined : v.hr >= 100 ? 1 : 0],
      ['黑便', type.length ? ((type.includes('黑便') || pfHas(p, '肛診黑便')) ? 1 : 0) : undefined],
      ['暈厥', triOf(A, '暈厥') === undefined ? undefined : triOf(A, '暈厥') === 'y' ? 2 : 0],
      ['肝病', ((p.intake || {}).ph || []).includes('肝硬化') || triOf(A, '肝硬化') === 'y' ? 2 : triOf(A, '肝硬化') === undefined ? undefined : 0],
      ['心衰竭', triOf(A, R.chf) === undefined ? undefined : triOf(A, R.chf) === 'y' ? 2 : 0]];
    const miss = parts.filter(x => x[1] === undefined).map(x => x[0]);
    const s = parts.reduce((a, x) => a + (x[1] || 0), 0);
    const detail = parts.filter(x => x[1]).map(x => x[0] + ' ' + x[1]).join('、');
    if (miss.length) return { name: nm, text: '目前 ' + s + ' 分（還缺 ' + miss.join('、') + '）', detail, level: '' };
    return { name: nm, text: s + ' 分：' + (s <= 1 ? '低風險，可考慮門診處理' : s <= 6 ? '非低風險，不符合門診處理切點' : '較可能需要內視鏡治療'), detail, level: s <= 1 ? 'ok' : s <= 6 ? 'warn' : 'bad' };
  },
  infantFever(p, A) {
    const age = ageNum(p), nm = '小嬰兒發燒分流';
    if (age === undefined || age === 0) return { name: nm, text: '年齡請填週數或月齡（例：3 週、2 個月）', level: '' };
    if (age < 22 / 365) return { name: nm, text: '21 天內：當高風險，導尿驗尿、血液培養、腦脊髓液，開始經驗性靜脈抗生素並住院，藥物和劑量依院內兒科指引（AAP 2021 適用 8–21 天；未滿 8 天不在指引範圍，同樣當高風險）', level: 'bad' };
    if (age <= 2 / 12) return { name: nm, text: '22–60 天：依 AAP 2021 分齡流程（尿液、血液培養、發炎指標決定後續）；外觀不佳、早產、免疫低下不在指引範圍，當高風險', level: 'warn' };
    if (age <= 0.25) return { name: nm, text: '61–90 天：不在 AAP 2021 範圍，依院內流程；外觀不佳當高風險', level: 'warn' };
    return null;
  },
  traumaHead(p, A) {
    return triOf(A, '頭部撞擊') === 'y' ? { name: '頭部撞擊', text: '改用頭部外傷套餐：Canadian CT Head、抗凝血劑最後一劑', level: 'warn' } : null;
  },
  anaph(p, A) {
    const v = p.vitals || {}, age = ageNum(p), nm = 'Anaphylaxis 標準', feat = Array.isArray(A.feat) ? A.feat : [];
    const skin = ['蕁麻疹', '全身潮紅', '嘴唇或眼皮腫'].some(x => feat.includes(x)) || triOf(A, '舌頭或口腔腫') === 'y' || pfHas(p, '蕁麻疹') || pfHas(p, '嘴唇舌頭腫');
    const lar = triOf(A, '喉嚨緊或聲音沙啞') === 'y' || pfHas(p, '喉頭喘鳴（stridor）');
    const resp = lar || triOf(A, '喘或喘鳴') === 'y' || pfHas(p, '喘鳴');
    const sbpCut = age === undefined || age >= 10 ? 90 : age < 1 ? 70 : 70 + 2 * age;
    const hypo = (v.sbp != null && v.sbp < sbpCut) || pfHas(p, '低血壓');
    const bpe = hypo || triOf(A, '頭暈或快昏倒') === 'y';
    const gi = triOf(A, '腹痛嘔吐') === 'y';
    const exposed = !!String(A.allergen || '').trim();
    const hits = [skin && (resp || bpe) && '皮膚加呼吸道或循環', exposed && [skin, resp, bpe, gi].filter(Boolean).length >= 2 && '接觸後兩個系統', exposed && (hypo || resp) && '接觸後低血壓、支氣管痙攣或喉部症狀'].filter(Boolean);
    if (hits.length) return { name: nm, text: '符合（' + hits.join('、') + '）：走 anaphylaxis 流程', detail: '只有喘鳴時：WAO 2020 不含常見吸入性過敏原（如塵蟎）引起的單純下呼吸道症狀', level: 'bad' };
    if (skin && gi) return { name: nm, text: '皮膚加腸胃症狀：劇烈絞痛或反覆嘔吐也符合（WAO 2020）', level: 'warn' };
    return { name: nm, text: '目前未符合；不等於排除，症狀可能快速進展', level: '' };
  }
};
const shownQ = (qd, A, p) => { try { return !qd.show || !!qd.show(A, p); } catch (e) { return false; } };
/* 有無題的答案是在哪一題答的：那題（任何套餐裡同 id、有這個選項的）現在還顯示才算。
   父題改了答案、子題藏起來的「有」不帶去別的套餐、不列、不算分。哪個套餐都找不到這題的舊資料照舊算 */
function triSrcShown(id, o, A, p) {
  let found = false;
  for (const kk of PACKS) {
    const qd = findQ(kk, id);
    if (!qd || qd.t !== 'tri' || !qd.opts.includes(o)) continue;
    found = true;
    if (shownQ(qd, A, p)) return true;
  }
  return !found;
}
/* 工具只看目前套餐畫面上有的題目。別的套餐答過的「有」留著（寧可多警告），「無」和單選不算，避免舊答案蓋掉畫面上的新答案 */
function scoreAnswers(p) {
  const k = packOf(p), it = p.intake || {}, q = isObj(it.q) ? it.q : {}, A = {}, other = {}, cur = {};
  for (const sec of k.secs || []) for (const qd of sec.items) cur[qd.id] = qd;
  for (const id of Object.keys(q)) {
    const qd = cur[id], v = q[id];
    if (!qd) { if (isObj(v)) for (const o of Object.keys(v)) if (v[o] === 'y' && triSrcShown(id, o, q, p)) other[o] = 'y'; continue; }
    if (!shownQ(qd, q, p)) continue;
    if (qd.t !== 'tri') { A[id] = v; continue; }
    if (!isObj(v)) continue;
    const m = {};
    for (const o of Object.keys(v)) { if (qd.opts.includes(o)) m[o] = v[o]; else if (v[o] === 'y' && triSrcShown(id, o, q, p)) other[o] = 'y'; }
    A[id] = m;
  }
  if (Object.keys(other).length) A.__other = other;
  return A;
}
function scoreResults(p) {
  const k = packOf(p), it = p.intake || {}, q = it.q || {};
  const hasOld = Object.keys(it.ans || {}).length > 0;
  const A = Object.assign(scoreAnswers(p), hasOld ? { __old: it.ans } : {});
  const old = hasOld && !Object.keys(q).length;
  // 工具算的是現在的狀況：有複測就用最新值
  const pv = vitalsLogOf(p).length ? Object.assign({}, p, { vitals: latestVitals(p) }) : p;
  return (k.scores || []).map(id => {
    try { return SCORES[id] ? SCORES[id](pv, A) : null; } catch (e) { console.error(e); return { name: id, text: '計算出錯，請自行評估', level: '' }; }
  }).filter(Boolean)
    .map(r => (old ? Object.assign({}, r, { text: r.text + '（舊版問診的答案只有部分算進來）', level: r.level === 'ok' ? '' : r.level }) : r));
}
function findQ(k, qid) {
  for (const sec of k.secs || []) for (const qd of sec.items) if (qd.id === qid) return qd;
  return null;
}

const MDR_HOSP = '90 天內住院且用過靜脈抗生素', MDR_NH = '安養機構', MDR_HD = '透析', MDR_MRSA = '曾培養出 MRSA', MDR_PSA = '曾培養出 Pseudomonas', MDR_ESBL = '曾培養出 ESBL';
const ABX_MDR = [MDR_HOSP, MDR_NH, MDR_HD, MDR_MRSA, MDR_PSA, MDR_ESBL];
const ABX_FOOT = '成人、腎功能正常的常用劑量。依院內抗生素指引、培養結果、腎功能調整。只供參考，不會自動開立或寫進病歷。';
const ABX_PEDS_FOOT = '兒童只列藥名，劑量依體重另查；依院內指引與培養調整。只供參考，不會自動開立或寫進病歷。';
/* tiers: [key, 顯示名稱, 建議處方（擇一）, 這個嚴重度要再加的]；mdr: [[觸發的 MDR 風險], 建議]；出處見 cite */
const ABX = [
  { id: 'cap', name: '社區肺炎', cite: 'ATS/IDSA CAP 2019；ATS CAP 更新 2025（療程、類固醇）', def: 'ward',
    tiers: [
      ['out', '門診', [
        '無共病：Amoxicillin 1 g PO TID',
        '無共病：Doxycycline 100 mg PO BID',
        '有共病：Amoxicillin/clavulanate 875/125 mg PO BID ＋ Azithromycin（第 1 天 500 mg，之後 250 mg QD）或 Doxycycline 100 mg BID',
        '有共病：Cefuroxime 500 mg PO BID ＋ Azithromycin 或 Doxycycline',
        '有共病：單用 Levofloxacin 750 mg PO QD 或 Moxifloxacin 400 mg PO QD']],
      ['ward', '住院', [
        'Ceftriaxone 1–2 g IV QD ＋ Azithromycin 500 mg IV/PO QD',
        'Ampicillin/sulbactam 1.5–3 g IV q6h ＋ Azithromycin 500 mg IV/PO QD',
        '單用 Levofloxacin 750 mg IV/PO QD 或 Moxifloxacin 400 mg IV/PO QD']],
      ['icu', '重症／ICU', [
        'Ceftriaxone 2 g IV QD ＋ Azithromycin 500 mg IV QD',
        'Ceftriaxone 2 g IV QD ＋ Levofloxacin 750 mg IV QD',
        'Ampicillin/sulbactam 3 g IV q6h ＋ Azithromycin 或 Levofloxacin']]],
    mdr: [
      [[MDR_MRSA], '加 MRSA 涵蓋：Vancomycin 15 mg/kg IV q12h（依濃度調整）或 Linezolid 600 mg IV/PO q12h'],
      [[MDR_PSA], 'β-lactam 換成抗 Pseudomonas：Piperacillin/tazobactam 4.5 g IV q6h'],
      [[MDR_PSA], 'β-lactam 換成抗 Pseudomonas：Cefepime 2 g IV q8h'],
      [[MDR_PSA], 'β-lactam 換成抗 Pseudomonas：Meropenem 1 g IV q8h'],
      [[MDR_HOSP], '重症：加上 MRSA／Pseudomonas 涵蓋並送痰和血液培養；非重症：先培養，陽性再加'],
      [[MDR_NH, MDR_HD], '只因住安養機構或透析，不需要加 MRSA／Pseudomonas（2019 起不再用 HCAP 分類）']],
    alt: ['單用 Levofloxacin 750 mg IV/PO QD 或 Moxifloxacin 400 mg IV/PO QD', '門診無共病：Doxycycline 100 mg PO BID'],
    notes: ['台灣肺炎鏈球菌對 erythromycin 不敏感率 74–83%（Hsueh 2002），不要單用 macrolide', '療程：臨床穩定後停藥；非重症 3–5 天、重症至少 5 天（ATS 2025）', '重症肺炎可考慮類固醇；非重症不要用（ATS 2025）'] },

  { id: 'asp', name: '吸入性肺炎', cite: 'ATS/IDSA CAP 2019', def: 'ward',
    tiers: [
      ['ward', '住院', [
        '照社區肺炎：Ceftriaxone 1–2 g IV QD ＋ Azithromycin 500 mg QD',
        '照社區肺炎：單用 Levofloxacin 750 mg IV/PO QD',
        '疑肺膿瘍或膿胸：Ampicillin/sulbactam 3 g IV q6h']],
      ['icu', '重症／ICU', [
        'Ceftriaxone 2 g IV QD ＋ Azithromycin 或 Levofloxacin',
        '疑肺膿瘍或膿胸：Ampicillin/sulbactam 3 g IV q6h ＋ Azithromycin 或 Levofloxacin']]],
    mdrFrom: 'cap',
    alt: ['單用 Levofloxacin 750 mg IV/PO QD 或 Moxifloxacin 400 mg IV/PO QD'],
    notes: ['不常規加抗厭氧，除非懷疑肺膿瘍或膿胸（ATS/IDSA 2019）'] },

  { id: 'uti', name: '泌尿道感染', cite: 'IDSA 複雜性 UTI 2025；膀胱炎 IDSA 2010', def: 'ward',
    tiers: [
      ['out', '門診', [
        '膀胱炎（沒發燒、沒腰痛）：Nitrofurantoin 100 mg PO BID × 5 天',
        '膀胱炎：Fosfomycin 3 g PO 單次',
        '腎盂腎炎可門診時：先給 Ceftriaxone 1 g IV 一劑，再依培養接口服',
        '口服接續：Cefpodoxime 200–400 mg PO BID',
        '口服接續：Amoxicillin/clavulanate 875/125 mg PO BID–TID',
        '口服接續（依培養）：TMP-SMX 800/160 mg PO BID',
        '口服接續（依培養）：Ciprofloxacin 500–750 mg PO BID 或 Levofloxacin 750 mg PO QD']],
      ['ward', '住院（沒有敗血症）', [
        'Ceftriaxone 1–2 g IV QD',
        'Cefepime 1–2 g IV q8–12h',
        'Piperacillin/tazobactam 4.5 g IV q6–8h',
        '12 個月內沒用過 FQ：Ciprofloxacin 400 mg IV q12h 或 Levofloxacin 750 mg IV QD']],
      ['icu', '敗血症／休克', [
        'Cefepime 2 g IV q8h',
        'Piperacillin/tazobactam 4.5 g IV q6–8h',
        '休克或 ESBL 風險：Meropenem 1 g IV q8h']]],
    mdr: [
      [[MDR_ESBL], '曾有 ESBL：沒有敗血症用 Ertapenem 1 g IV QD；敗血症用 Meropenem 1 g IV q8h'],
      [[MDR_PSA], '曾有 Pseudomonas：Cefepime 2 g IV q8h 或 Meropenem 1 g IV q8h'],
      [[MDR_HOSP, MDR_NH, MDR_HD], '避開以前尿液培養抗藥的藥；12 個月內用過 FQ 就不要選 FQ']],
    alt: ['Ciprofloxacin 400 mg IV q12h 或 Levofloxacin 750 mg IV QD', 'Aztreonam 1–2 g IV q8h'],
    notes: ['台灣門診與急診的 E. coli 約 1/4 對 ciprofloxacin、約一半對 TMP-SMX 不敏感（Wang 2015）：經驗性不首選', '敗血症選院內敏感率夠高的藥：休克 ≥90%、沒休克 ≥80%（IDSA 2025）', '療程：改善後 FQ 5–7 天、其他藥 7 天；男性疑攝護腺炎 10–14 天（IDSA 2025）', 'Nitrofurantoin、口服 fosfomycin 不適合複雜性 UTI'] },

  { id: 'bil', name: '膽道感染', cite: 'Tokyo Guidelines 2018', def: 'g2',
    tiers: [
      ['g1', '輕（Grade I）', [
        'Cefazolin 2 g IV q8h（依院內抗藥性）',
        'Ceftriaxone 1–2 g IV QD',
        'Ertapenem 1 g IV QD']],
      ['g2', '中（Grade II）', [
        'Ceftriaxone 2 g IV QD',
        'Piperacillin/tazobactam 4.5 g IV q6h',
        'Ertapenem 1 g IV QD']],
      ['g3', '重（Grade III）', [
        'Piperacillin/tazobactam 4.5 g IV q6h',
        'Cefepime 2 g IV q8h ＋ Metronidazole 500 mg IV q8h',
        'Meropenem 1 g IV q8h'], ['Vancomycin（涵蓋 Enterococcus）']]],
    extra: ['有膽腸吻合：Cefazolin、Ceftriaxone、Cefepime 要加 Metronidazole 500 mg IV q8h'],
    mdr: [
      [[MDR_HOSP, MDR_NH, MDR_HD, MDR_PSA], '醫療照護相關：用抗 Pseudomonas 的藥（Piperacillin/tazobactam、Cefepime ＋ Metronidazole 或 Meropenem）再加 Vancomycin'],
      [[MDR_ESBL], '曾有 ESBL：Meropenem 1 g IV q8h（輕中度可用 Ertapenem 1 g IV QD）']],
    alt: ['輕中度：Ciprofloxacin 400 mg IV q12h 或 Levofloxacin 750 mg IV QD ＋ Metronidazole 500 mg IV q8h', '重度：Aztreonam 2 g IV q8h ＋ Metronidazole 500 mg IV q8h'],
    notes: ['引流（ERCP、PTCD、PTGBD）才是根本，依嚴重度安排', 'Ampicillin/sulbactam：院內 E. coli 抗藥率 >20% 時不要經驗性使用', '療程：膽囊炎 Grade I–II 開刀後 24 小時內停；膽管炎控制來源後 4–7 天'] },

  { id: 'iai', name: '腹腔感染', cite: 'IDSA/SIS 2010；SIS 2017', def: 'mild',
    tiers: [
      ['mild', '輕中度', [
        'Ceftriaxone 1–2 g IV QD ＋ Metronidazole 500 mg IV q8h',
        'Cefazolin 2 g IV q8h ＋ Metronidazole 500 mg IV q8h',
        'Ertapenem 1 g IV QD']],
      ['severe', '重度／高風險', [
        'Piperacillin/tazobactam 4.5 g IV q6h',
        'Cefepime 2 g IV q8h ＋ Metronidazole 500 mg IV q8h',
        'Meropenem 1 g IV q8h']]],
    mdr: [
      [[MDR_ESBL], '曾有 ESBL：輕中度用 Ertapenem 1 g IV QD，重度用 Meropenem 1 g IV q8h'],
      [[MDR_HOSP, MDR_NH, MDR_HD, MDR_PSA], '醫療照護相關：用抗 Pseudomonas 的廣效藥，依院內菌種調整'],
      [[MDR_MRSA], '已知 MRSA：加 Vancomycin']],
    alt: ['Ciprofloxacin 400 mg IV q12h 或 Levofloxacin 750 mg IV QD ＋ Metronidazole 500 mg IV q8h（院內 E. coli 對 FQ 敏感率 >90% 才用）', '重度：Aztreonam 2 g IV q8h ＋ Metronidazole ＋ 涵蓋革蘭氏陽性的藥（如 Vancomycin）'],
    notes: ['不建議經驗性用 Ampicillin/sulbactam（社區 E. coli 抗藥率高）', '要 source control（引流或手術）；控制後療程約 4 天（SIS 2017）'] },

  { id: 'cell', name: '蜂窩性組織炎', cite: 'IDSA SSTI 2014', def: 'mod',
    tiers: [
      ['mild', '輕（口服）', [
        'Cephalexin 500 mg PO QID',
        'Dicloxacillin 500 mg PO QID',
        'Penicillin V 500 mg PO QID',
        'Clindamycin 300–450 mg PO TID–QID']],
      ['mod', '中（靜脈）', [
        'Cefazolin 1–2 g IV q8h',
        'Ceftriaxone 1 g IV QD',
        'Clindamycin 600 mg IV q8h']],
      ['sev', '重（疑壞死性）', [
        'Vancomycin 15–20 mg/kg IV q8–12h ＋ Piperacillin/tazobactam 4.5 g IV q6h'], ['疑壞死性筋膜炎：Clindamycin 600–900 mg IV q8h，立即會診外科清創']]],
    mdr: [[[MDR_MRSA], '曾有 MRSA：口服加 TMP-SMX DS 1–2 顆 BID 或 Doxycycline 100 mg BID；靜脈改 Vancomycin']],
    alt: ['輕中度：Clindamycin 300–450 mg PO TID–QID 或 600 mg IV q8h', '重度：以 Vancomycin 為主，照會感染科'],
    notes: ['接觸海水或生食海鮮、有肝硬化，疑 Vibrio vulnificus：Doxycycline 100 mg BID ＋ Ceftriaxone 1 g IV QD（或 Cefotaxime 2 g IV q8h），緊急會診外科', '畫出紅斑範圍、抬高患肢；療程 5 天，沒改善再延長'] },

  { id: 'absc', name: '膿瘍', cite: 'IDSA SSTI 2014', def: 'mod',
    tiers: [
      ['mild', '輕', ['切開引流即可，通常不需要抗生素']],
      ['mod', '中（有全身症狀）', ['切開引流＋培養；TMP-SMX DS 1–2 顆 PO BID', '切開引流＋培養；Doxycycline 100 mg PO BID']],
      ['sev', '重', ['切開引流＋培養；Vancomycin 15–20 mg/kg IV q8–12h', '切開引流＋培養；Linezolid 600 mg IV/PO q12h']]],
    altLabel: '磺胺過敏時',
    alt: ['Doxycycline 100 mg PO BID', 'Clindamycin 300–450 mg PO TID'],
    notes: ['中度以上經驗性涵蓋 MRSA；培養是 MSSA 可改 Cephalexin 或 Dicloxacillin'] },

  { id: 'mening', name: '腦膜炎', cite: 'IDSA 細菌性腦膜炎 2004', def: p => (ageNum(p) >= 50 ? 'ge50' : 'lt50'),
    tiers: [
      ['lt50', '<50 歲', ['Vancomycin 15–20 mg/kg IV q8–12h ＋ Ceftriaxone 2 g IV q12h']],
      ['ge50', '≥50 歲', ['Vancomycin 15–20 mg/kg IV q8–12h ＋ Ceftriaxone 2 g IV q12h ＋ Ampicillin 2 g IV q4h（涵蓋 Listeria）']],
      ['immuno', '免疫低下', ['Vancomycin 15–20 mg/kg IV q8–12h ＋ Cefepime 2 g IV q8h ＋ Ampicillin 2 g IV q4h', 'Vancomycin ＋ Meropenem 2 g IV q8h ＋ Ampicillin 2 g IV q4h']]],
    extra: ['Dexamethasone 0.15 mg/kg IV q6h × 2–4 天：第一劑抗生素前 10–20 分鐘或同時給；已經給過抗生素就不用'],
    alt: ['嚴重 β-lactam 過敏：Vancomycin ＋ Moxifloxacin 400 mg IV QD；要涵蓋 Listeria（≥50 歲、免疫低下）再加 TMP-SMX'],
    notes: ['先抽血液培養就給，不要為了 CT 或 LP 延誤抗生素', 'LP 前先做 CT：免疫低下、中樞神經病史、1 週內新發抽搐、乳突水腫、意識異常、局部神經學異常', '疑病毒性腦炎加 Acyclovir 10 mg/kg IV q8h'] },

  { id: 'sepsis', name: '來源不明敗血症', cite: 'Surviving Sepsis Campaign 2021（時間與涵蓋原則）；藥物是常見選擇，依院內指引', def: p => (((p.vitals || {}).sbp != null && p.vitals.sbp < 90) ? 'shock' : 'sep'),
    tiers: [
      ['sep', '敗血症（沒有休克）', [
        '社區、沒有 MDR 風險：Ceftriaxone 2 g IV QD（疑腹腔來源加 Metronidazole 500 mg IV q8h）',
        'Piperacillin/tazobactam 4.5 g IV q6h']],
      ['shock', '休克', [
        'Piperacillin/tazobactam 4.5 g IV q6h',
        'Cefepime 2 g IV q8h（疑腹腔來源加 Metronidazole 500 mg IV q8h）',
        'ESBL 風險：Meropenem 1 g IV q8h']]],
    mdr: [
      [[MDR_MRSA], '加 Vancomycin：負荷 20–35 mg/kg，之後依濃度調整（2020 vancomycin 共識）'],
      [[MDR_PSA, MDR_ESBL, MDR_HOSP], 'MDR 高風險：可用兩種抗革蘭氏陰性藥；曾有 ESBL 選 Meropenem']],
    alt: ['Aztreonam 2 g IV q8h ＋ Vancomycin（疑腹腔來源加 Metronidazole）'],
    notes: ['休克或高度懷疑：1 小時內給；可能敗血症、沒有休克：快速評估，仍懷疑就 3 小時內給', '先抽兩套血液培養，但不要因此延誤', 'β-lactam 第一劑後可延長輸注；低灌流時 3 小時內給 30 mL/kg 晶體液'] },

  { id: 'strep', name: '鏈球菌咽喉炎', cite: 'IDSA GAS 咽喉炎 2012', def: 'one',
    tiers: [['one', '門診', [
      'Amoxicillin 1 g PO QD × 10 天（或 500 mg BID）',
      'Penicillin V 500 mg PO BID × 10 天',
      'Benzathine penicillin G 1.2 MU IM 單次']]],
    alt: ['非嚴重過敏：Cephalexin 500 mg PO BID × 10 天', '嚴重過敏：Clindamycin 300 mg PO TID × 10 天', '嚴重過敏：Azithromycin 500 mg PO QD × 5 天（台灣 macrolide 抗藥率高）'],
    notes: ['Centor／McIsaac 分數高先做快篩或培養；成人快篩陰性不必再培養'] }
];
const ABX_PEDS = [
  { id: 'p-infant', name: '小嬰兒發燒（≤60 天）', cite: 'AAP 發燒嬰兒 2021', rx: ['8–21 天：Ampicillin ＋ Ceftazidime（或 Gentamicin）', '22–28 天：依 AAP 2021 分層決定，需要時同上', '29–60 天：Ceftriaxone（不懷疑腦膜炎時）'] },
  { id: 'p-aom', name: '中耳炎', cite: 'AAP 中耳炎 2013', rx: ['Amoxicillin（高劑量）', '30 天內用過 amoxicillin 或合併化膿性結膜炎：Amoxicillin/clavulanate'], alt: ['Cefdinir、Cefuroxime 或 Cefpodoxime', '不能口服：Ceftriaxone IM/IV'] },
  { id: 'p-strep', name: '鏈球菌咽喉炎', cite: 'IDSA GAS 咽喉炎 2012', rx: ['Amoxicillin 或 Penicillin V（10 天）', 'Benzathine penicillin G IM 單次'], alt: ['非嚴重過敏：Cephalexin', '嚴重過敏：Clindamycin 或 Azithromycin'] },
  { id: 'p-cap', name: '肺炎', cite: 'PIDS/IDSA 兒童 CAP 2011', rx: ['門診：Amoxicillin（高劑量）', '住院、疫苗完整：Ampicillin 或 Penicillin G', '疫苗不完整或重症：Ceftriaxone 或 Cefotaxime', '疑非典型：加 Azithromycin'], alt: ['依過敏型態：Ceftriaxone、Clindamycin 或 Levofloxacin'] },
  { id: 'p-uti', name: '泌尿道感染', cite: 'AAP 泌尿道感染 2011', rx: ['口服（依當地抗藥性）：Cephalexin、Cefixime 或 Amoxicillin/clavulanate', '靜脈：Ceftriaxone 或 Cefotaxime'], alt: ['TMP-SMX（依當地抗藥性）', '靜脈：Gentamicin'] },
  { id: 'p-cell', name: '蜂窩性組織炎', cite: 'IDSA SSTI 2014', rx: ['口服：Cephalexin', '疑 MRSA：Clindamycin 或 TMP-SMX', '靜脈：Cefazolin；重症 Vancomycin'], alt: ['Clindamycin'] },
  { id: 'p-mening', name: '腦膜炎', cite: 'IDSA 細菌性腦膜炎 2004', rx: ['1 個月以上：Vancomycin ＋ Ceftriaxone（或 Cefotaxime）', '未滿 1 個月：Ampicillin ＋ Cefotaxime（或 Gentamicin）'] }
];
const ABX_PACKS = { fever: ['sepsis', 'uti', 'cap', 'bil', 'cell'], sob: ['cap', 'asp'], uri: ['strep', 'cap'], gu: ['uti'], skin: ['cell', 'absc'], abd: ['bil', 'iai', 'uti'], ams: ['mening', 'sepsis'], pedsfever: ['sepsis', 'uti', 'cap'] };
const ABX_PEDS_PACKS = { fever: ['p-infant', 'p-aom', 'p-strep', 'p-cap', 'p-uti'], pedsfever: ['p-infant', 'p-aom', 'p-strep', 'p-cap', 'p-uti', 'p-mening'], uri: ['p-strep', 'p-aom', 'p-cap'], sob: ['p-cap'], gu: ['p-uti'], skin: ['p-cell'], ams: ['p-mening'], abd: ['p-uti'] };
const isPeds = p => { const a = ageNum(p); return a !== undefined && a < 14; };
const abxShown = p => !!(ABX_PACKS[p.pack] || (p.abx && p.abx.src));
function abxTier(src, p) {
  const keys = (src.tiers || []).map(t => t[0]); if (!keys.length) return '';
  const st = p.abx || {};
  if (st.tier && keys.includes(st.tier)) return st.tier;
  const d = typeof src.def === 'function' ? src.def(p) : src.def;
  return keys.includes(d) ? d : keys[0];
}
function abxMdrLines(src, mdr) {
  const rows = src.mdr || (src.mdrFrom ? (ABX.find(x => x.id === src.mdrFrom) || {}).mdr : null) || [];
  return rows.filter(r => r[0].some(w => mdr.includes(w))).map(r => r[1]);
}
function abxSummary(p, src, peds) {
  if (peds) return src.name + '：' + src.rx[0];
  const t = abxTier(src, p), tier = src.tiers.find(x => x[0] === t);
  return src.name + ' · ' + tier[1] + '：' + tier[2][0];
}

export { isObj, halfDigits, CN_DIGIT, cnNum, parseAge, numVal, S, M, T, TX, TM, N, SC, SEC, R, ONSET, ONSET_T, COURSE, PATTERN, SEV, YN, isF, fertile, notF, ageLt, triY, hasOpt, probIn, peTick, PREG_OPTS, PREG, LMP_F, ANTICO, ANTICO_LAST, TET_OPTS, TETANUS, PE_OPTS, SI_NOW, PRIOR_SA, HIST_SRC, REFUSE, CAPACITY, ABD_LOC, appyArea, isBurn, pedSz, PO, PACKS, PACK_ORDER, ANAPH_RE, EXPOSE_RE, ZOSTER_RE, FEVER_RE, KID_FEVER_RE, routePack, detectPack, packOf, VIT_GROUPS, vitalsLogOf, latestVitals, triOf, negStrip, triB, pfHas, ageNum, ynB, notAdult, legSwell, scoreItems, SCORES, shownQ, triSrcShown, scoreAnswers, scoreResults, findQ, MDR_HOSP, MDR_NH, MDR_HD, MDR_MRSA, MDR_PSA, MDR_ESBL, ABX_MDR, ABX_FOOT, ABX_PEDS_FOOT, ABX, ABX_PEDS, ABX_PACKS, ABX_PEDS_PACKS, isPeds, abxShown, abxTier, abxMdrLines, abxSummary };
