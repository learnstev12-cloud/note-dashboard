/* 去識別化模組：病歷號（含舊病歷號）、身分證、電話、標籤欄位、姓名與稱謂過濾。 */
const halfDigitsLocal = s => String(s == null ? '' : s).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/．/g, '.');
const ID_STOP = '性別|年齡|姓名|病歷號|生日|出生|電話|手機|地址|住址|身分證|床號|科別|血型|檢體|檢傷|主訴|醫師|日期';
const ID_VALUE = '(?:(?!\\s+(?:' + ID_STOP + '))[^\\t\\n，,。;；｜|])+';
const DATE_VALUE = '\\d{2,4}\\s*[\\/.\\-年]\\s*\\d{1,2}\\s*[\\/.\\-月]\\s*\\d{1,2}\\s*日?';
const ID_RES = [
  // 姓名、地址：冒號、Tab、空白都算分隔，值取到行尾或下一個標籤
  new RegExp('(?:姓名|住址|地址)\\s*[:：\\s]\\s*' + ID_VALUE, 'g'),
  new RegExp('(?:病患|患者|病人(?=\\s*[:：]\\s*[^\\d\\s]))\\s*[:：]\\s*' + ID_VALUE, 'g'),
  // 電話：標籤後要接數字才算；只有冒號時其他寫法也算
  /(?:電話|手機)(?:號碼)?\s*[:：]?\s*\(?\d[\d()（）+\-\s]{5,}\d/g,
  /(?:電話|手機)(?:號碼)?\s*[:：]\s*[^\s，,。;；、｜|]+/g,
  // 生日：標籤後接日期；有冒號時其他寫法也算
  new RegExp('(?:生日|出生日期|出生|DOB)\\s*[:：]?\\s*' + DATE_VALUE, 'gi'),
  /(?:生日|出生日期|出生)\s*[:：]\s*[^\s，,。;；、｜|]+/g,
  // 號碼類
  /(?:病歷號碼?|身分證(?:字號)?|床號)\s*[:：]?\s*[A-Za-z0-9\-]+/g,
  /\bMRN\b\s*[:：]?\s*[A-Za-z0-9\-]+/g,
  /\bChart\s*(?:No\.?|#)\s*[:：]?\s*[A-Za-z0-9\-]+/gi,
  /(^|[\n\t ])(?:ID|Bed)\s*[:：]\s*[A-Za-z0-9\-]+/g,
  // 英文姓名：要有冒號、在一格的開頭、值是大寫開頭的字，避免吃掉 Patient denied ...、Drug Name: ...
  /(^|[\n\t，,;；｜|])\s*(?:Patient(?:'s)?(?:\s+Name)?|Name)\s*[:：]\s*[A-Z][A-Za-z.\-]*(?:[ ,]+[A-Z][A-Za-z.\-]*){0,3}/g
];
const reEsc = s => s.replace(/[.*+?^$\{\}()|[\]\\]/g, '\\$&');
/* ===== 姓名：只存在資料庫，不進 patientFacts、不送 Claude、不匯出 ===== */
/* 台灣常見姓氏，用來擋「王先生」「陳阿嬤」。只放真的是姓的字：老、小、大不能放（「老先生跌倒」會被濾掉），
   照顧、結石、連、對方這類常接在稱呼前面的字也拿掉（顧、石、連、方、史、官、任、章…） */
const SURNAMES = '陳林黃張李王吳劉蔡楊許鄭謝洪郭邱曾廖賴徐周葉蘇莊呂江何蕭羅高潘簡朱鍾鐘游彭詹胡施沈余盧梁趙顏柯翁魏孫戴范宋鄧杜傅侯曹薛丁卓阮馬董温溫唐藍蔣古紀姚馮歐程湯黎田康姜白汪鄒尤巫涂凃龔嚴韓袁金童陸夏柳邵錢伍倪于譚駱熊甘秦毛萬俞雷饒粘尹武陶凌';
const SURNAME_2 = ['歐陽', '張簡', '范姜', '司馬', '諸葛', '上官'];
/* 也常當詞尾的姓（健康阿公、體溫、血壓高、年紀、療程、兒童、一周、蛋白、喝湯）：只有前面不是中文字才當成姓 */
const SURNAME_SOFT = '康溫温高白紀程童周湯田金甘毛萬于余何夏武雷古鐘鍾';
const NAME_TITLES = '先生|小姐|太太|女士|伯伯|阿姨|阿公|阿嬤';
/* 檢傷寫「不詳」「無名氏」這類不是名字，不存、也不拿去過濾（不然「病史不詳」會被吃掉） */
const NAME_PLACEHOLDER = /^(?:不詳|未知|不明|無名氏|無|未填|待查|unknown|n\/?a)$/i;
const hasCJK = s => /[㐀-鿿]/.test(s);
const cleanName = s => { const t = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40); return NAME_PLACEHOLDER.test(t) ? '' : t; };
/* 中文名字中間可能被打了空白；英文名字整個字比對、不分大小寫 */
function nameSrc(n) {
  if (hasCJK(n)) return Array.from(n.replace(/\s+/g, '')).map(reEsc).join('\\s*');
  return (/^\w/.test(n) ? '\\b' : '') + n.split(' ').map(reEsc).join('[\\s,]+') + (/\w$/.test(n) ? '\\b' : '');
}
function surnameOf(n) {
  const s = cleanName(n).replace(/\s+/g, '');
  if (!s || !hasCJK(s.charAt(0))) return '';
  return SURNAME_2.includes(s.slice(0, 2)) ? s.slice(0, 2) : s.charAt(0);
}
/* 主訴裡的姓名（檢傷沒冒號時會連著抓進來）：連標籤一起拿掉 */
function stripName(cc, name) {
  const n = cleanName(name), s = String(cc == null ? '' : cc);
  if (n.length < 2 || !s) return s.trim();
  return s.replace(new RegExp('(?:(?:病患姓名|病人姓名|姓名|Name)\\s*[:：]?\\s*)?' + nameSrc(n), 'gi'), ' ')
    .replace(/\s{2,}/g, ' ').replace(/^[\s,，;；、:：]+|[\s,，;；、:：]+$/g, '').trim();
}
/* 這位病人用過的姓名：目前的，加上改掉或清掉的舊姓名（nameOld 只給過濾用：不顯示、不匯出、不進 patientFacts） */
const namesOf = p => [p && p.name].concat(p && Array.isArray(p.nameOld) ? p.nameOld : []).map(cleanName).filter(n => n.replace(/\s+/g, '').length >= 2);
/* 姓名改掉或清掉時記下舊的，紀錄裡留著的舊寫法才擋得到 */
function nameOldPart(p, next) {
  const was = cleanName(p && p.name);
  if (was.replace(/\s+/g, '').length < 2 || was === cleanName(next)) return null;
  const list = Array.isArray(p.nameOld) ? p.nameOld.filter(n => n !== was) : [];
  return list.concat([was]).slice(-5);
}
/* 自由文字裡的姓名換成 rep（連「姓名：」標籤）；保留換行 */
function dropNames(t, names, rep) {
  let s = String(t == null ? '' : t);
  if (!names.length) return s;
  names.slice().sort((a, b) => b.length - a.length).forEach(n => { s = s.replace(new RegExp('(?:(?:病患姓名|病人姓名|姓名|Name)[ \\t]*[:：]?[ \\t]*)?' + nameSrc(n), hasCJK(n) ? 'g' : 'gi'), rep); });
  return rep ? s : s.replace(/[ \t]{2,}/g, ' ');
}
/* 檢傷原文只抓有標籤的姓名，抓不到就是空的，不猜。s 是 parseTriage 換過全形冒號的字串 */
const NAME_VALUE_STOP = /\s+(?=[㐀-鿿]{2,6}\s*[:=])|\s+(?=[A-Za-z]+\s*[:=])|\s+(?=(?:性別|年齡|病歷號|生日|出生|電話|手機|地址|住址|身分證|床號|床位|診間|科別|血型|檢傷|主訴|醫師|日期|BT|HR|PR|RR|BP|SpO2|SPO2|GCS|TTAS)(?![A-Za-z]))|\s*\d/;
function nameValue(rest) {
  const v = rest.split(/[\t\n,，;；、|｜。()（）]/)[0].split(NAME_VALUE_STOP)[0].trim();
  if (!v) return '';
  const tk = v.split(/\s+/);
  if (hasCJK(tk[0])) {
    // 王 小明：姓和名中間被打了空白
    const n = tk[0].length === 1 && /^[㐀-鿿]{1,3}$/.test(tk[1] || '') && !/^[男女]/.test(tk[1]) ? tk[0] + tk[1] : tk[0];
    return /^[㐀-鿿][㐀-鿿‧·・．]{1,9}$/.test(n) ? cleanName(n) : '';
  }
  return /^[A-Za-z][A-Za-z.'\- ]{1,39}$/.test(v) && (v.match(/[A-Za-z]/g) || []).length >= 2 ? cleanName(v) : '';
}
function triageName(s) {
  let m;
  const zh = /(病患姓名|病人姓名|姓名)[ \t]*(?::[ \t]*|[ \t]+)/g;
  while ((m = zh.exec(s))) {
    // 「聯絡人姓名」「醫師姓名」不是病人：前面緊接著別的中文字就跳過
    const before = m.index ? s.charAt(m.index - 1) : '';
    if (m[1] === '姓名' && /[㐀-鿿A-Za-z]/.test(before)) continue;
    const n = nameValue(s.slice(m.index + m[0].length));
    if (n) return n;
  }
  const en = /(^|[\n\t,，;；|｜])[ \t]*(?:Patient(?:'s)?[ \t]+)?Name[ \t]*:[ \t]*/gi;
  while ((m = en.exec(s))) {
    const n = nameValue(s.slice(m.index + m[0].length));
    if (n) return n;
  }
  return '';
}
/* pid：這份 prompt 是哪位病人的；他的姓接稱呼一律擋，其他病人的姓照常用姓氏規則 */
function scrubPromptWithPatients(input, pid, patients, onScrubbed) {
  if (typeof input !== 'string') return input;
  // 全形英數字轉半形；數字中間的各種破折號（－、–、—…）當成 -，710－4483 才比得到
  let out = input.replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0)).replace(/(\d)[ \t]*[－‐‑‒–—―﹣−][ \t]*(?=\d)/g, '$1-'), n = 0;
  const hit = () => { n++; return '[已移除]'; };
  // 改過的病歷號也算：紀錄裡可能還留著舊的
  const known = new Set(Object.values(patients || {}).reduce((a, p) => a.concat([p.chartNo], Array.isArray(p.chartNoOld) ? p.chartNoOld : []), []).map(c => halfDigitsLocal(c || '').trim()).map(c => (/^[A-Za-z0-9\s\-.]+$/.test(c) ? c.replace(/[\s\-.]+/g, '') : c)).filter(c => c.length >= 4));
  for (const c of known) {
    // 6 碼以上的英數病歷號，也抓寫成 710-4483、710 4483、710.4483 的（短的會誤中 BP 120 80）
    const body = /^[A-Za-z0-9]{6,}$/.test(c) ? c.split('').join('[\\s\\-.]*') : reEsc(c);
    out = out.replace(new RegExp((/^\d/.test(c) ? '(^|\\D)' : '()') + body + (/\d$/.test(c) ? '(?!\\d)' : ''), 'gi'), (m, pre) => pre + hit());
  }
  out = out.replace(/\b[A-Z][12]\d{8}\b/g, hit).replace(/(^|\D)\d{7,}(?!\d)/g, (m, pre) => pre + hit())
    .replace(/(^|\D)09\d{2}[\s\-]?\d{3}[\s\-]?\d{3}(?!\d)/g, (m, pre) => pre + hit())
    .replace(/(^|\D)0\d{1,2}[\s\-]\d{3,4}[\s\-]\d{4}(?!\d)/g, (m, pre) => pre + hit());
  for (const re of ID_RES) out = out.replace(re, (m, pre) => (typeof pre === 'string' ? pre : '') + hit());
  // 所有病人的全名（2 字以上，含改掉的舊姓名），長的先比，免得「王小明」先被「王小」吃一半
  const names = Array.from(new Set(Object.values(patients || {}).reduce((a, p) => a.concat(namesOf(p)), []))).sort((a, b) => b.length - a.length);
  for (const nm of names) out = out.replace(new RegExp(nameSrc(nm), hasCJK(nm) ? 'g' : 'gi'), hit);
  // 姓＋稱呼：這位病人的姓一律擋；其他病人的姓不在常見詞尾裡的也一律擋。
  // 常見姓氏裡也會當詞尾的字（健康、體溫、血壓高、兩周、10分鐘），前面接著中文字就不算
  const own = new Set(SURNAME_2), mine = namesOf(pid && patients ? patients[pid] : null);
  names.forEach(nm => { const s = surnameOf(nm); if (s && !/^[老小大阿]$/.test(s) && (mine.includes(nm) || SURNAME_SOFT.indexOf(s) < 0)) own.add(s); });
  const loose = SURNAMES.split('').filter(c => !own.has(c) && SURNAME_SOFT.indexOf(c) < 0);
  const soft = SURNAME_SOFT.split('').filter(c => !own.has(c));
  const alt = a => a.sort((x, y) => y.length - x.length).map(reEsc).join('|');
  out = out.replace(new RegExp('(?:' + alt(Array.from(own).concat(loose)) + ')\\s?(?:' + NAME_TITLES + ')', 'g'), hit);
  if (soft.length) out = out.replace(new RegExp('(^|[^㐀-鿿])(?:' + alt(soft) + ')\\s?(?:' + NAME_TITLES + ')', 'g'), (m, pre) => pre + hit());
  if (n && typeof onScrubbed === "function") onScrubbed(n);
  return out;
}

export { ID_STOP, ID_VALUE, DATE_VALUE, ID_RES, reEsc, SURNAMES, SURNAME_2, SURNAME_SOFT, NAME_TITLES, NAME_PLACEHOLDER, hasCJK, cleanName, nameSrc, surnameOf, stripName, namesOf, nameOldPart, dropNames, nameValue, triageName, scrubPromptWithPatients };
