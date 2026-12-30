/* 班別計算模組（已移除硬編碼排班日期，改由設定頁自訂白班／夜班日期） */
const WEEK = ['日','一','二','三','四','五','六'];
const pad = n => String(n).padStart(2, '0');
const ymd = ms => { const d = new Date(ms); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };

function parseDateList(raw) {
  if (Array.isArray(raw)) return raw.map(s => String(s || '').trim()).filter(Boolean);
  return String(raw || '').split(/[\s,;，；、\n]+/).map(s => s.trim()).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s));
}

function autoShift(ms, scheduleCfg) {
  const cfg = scheduleCfg && typeof scheduleCfg === 'object' ? scheduleCfg : {};
  const day = parseDateList(cfg.day);
  const night = parseDateList(cfg.night);
  const h = new Date(ms).getHours(), today = ymd(ms), yest = ymd(ms - 86400000);
  if (h < 12 && night.includes(yest)) return { date: yest, name: '夜班' };
  if (day.includes(today)) return { date: today, name: '白班' };
  if (night.includes(today)) return { date: today, name: '夜班' };
  if (h < 8) return { date: yest, name: '夜班' };
  return { date: today, name: h < 20 ? '白班' : '夜班' };
}
const shiftKey = s => s.date + '_' + s.name;
const parseKey = k => { const i = String(k).indexOf('_'); return { date: k.slice(0, i), name: k.slice(i + 1) }; };
function shiftLabel(s) {
  const [y, m, d] = s.date.split('-').map(Number);
  if (!y) return s.date + ' ' + s.name;
  return m + '/' + d + '（' + WEEK[new Date(y, m - 1, d).getDay()] + '）' + s.name;
}

export { WEEK, ymd, parseDateList, autoShift, shiftKey, parseKey, shiftLabel };
