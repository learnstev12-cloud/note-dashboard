/* Google OAuth2（GIS）＋ 擁有者帳號驗證 ＋ Google Drive 專屬資料庫轉接器。
   設計原則：
   1. 僅有 ownerEmail（預設 learnstev12@gmail.com）且 email_verified !== false 可存取 Drive 病歷與開發清單。
   2. 任何其他 Google 帳號登入後，立即丟棄 token、不呼叫 Drive API，並顯示存取受限畫面。
   3. 病歷與設定儲存於擁有者本人的 Google Drive（急診看板_EDBoard/edboard-store.json），公開 repo 不含任何病歷資料。
   4. 包裝成與看板 Store 相容的 collection(name).onSnapshot / doc(path).get|onSnapshot|set|update|delete 介面。 */

const OWNER_EMAIL_DEFAULT = 'learnstev12@gmail.com';
const DRIVE_SCOPE = 'openid email profile https://www.googleapis.com/auth/drive.file';
const CLIENT_ID_KEY = 'edboard_google_client_id';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

const isObj = x => !!x && typeof x === 'object' && !Array.isArray(x);
const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
function deepMerge(a, b) {
  for (const k of Object.keys(b)) {
    if (isObj(b[k]) && isObj(a[k])) deepMerge(a[k], b[k]);
    else a[k] = clone(b[k]);
  }
  return a;
}

function wrapDriveErr(e) {
  const status = e && (e.status || e.code);
  let code = 'unavailable';
  if (status === 401 || status === 403 || status === 'revoked') code = 'revoked';
  else if (status === 429 || status === 'quota_exceeded') code = 'quota_exceeded';
  return Object.assign(new Error((e && e.message) || 'Google Drive error'), { code, status: status || 0 });
}

function verifyOwnerProfile(profile, ownerEmail = OWNER_EMAIL_DEFAULT) {
  if (!profile || typeof profile.email !== 'string') return false;
  if (profile.email_verified === false) return false;
  const expected = String(ownerEmail || OWNER_EMAIL_DEFAULT).trim().toLowerCase();
  return profile.email.trim().toLowerCase() === expected;
}

function createDriveClient({ getToken, fetchFn = fetch }) {
  async function authFetch(url, opts = {}) {
    const token = await getToken();
    if (!token) throw wrapDriveErr({ status: 401, message: '尚未取得 Google 授權 token' });
    const headers = Object.assign({ Authorization: 'Bearer ' + token }, opts.headers || {});
    const res = await fetchFn(url, Object.assign({}, opts, { headers }));
    if (!res.ok) {
      let detail = '';
      try { detail = await res.text(); } catch (e) {}
      throw wrapDriveErr({ status: res.status, message: 'Drive HTTP ' + res.status + (detail ? ': ' + detail.slice(0, 180) : '') });
    }
    return res;
  }

  const escQ = s => String(s || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");

  async function findByName(name, mimeType, parentId) {
    const clauses = ["name = '" + escQ(name) + "'", 'trashed = false'];
    if (mimeType) clauses.push("mimeType = '" + escQ(mimeType) + "'");
    if (parentId) clauses.push("'" + escQ(parentId) + "' in parents");
    const q = encodeURIComponent(clauses.join(' and '));
    const res = await authFetch(DRIVE_API + '/files?q=' + q + '&fields=files(id,name,modifiedTime)&pageSize=5&spaces=drive');
    const json = await res.json();
    return (json && Array.isArray(json.files) && json.files[0]) || null;
  }

  async function createJsonFile(name, parentId, data) {
    const boundary = 'edboard_' + Date.now().toString(36);
    const meta = { name, mimeType: 'application/json', parents: parentId ? [parentId] : undefined };
    const body = [
      '--' + boundary,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(meta),
      '--' + boundary,
      'Content-Type: application/json; charset=UTF-8',
      '',
      JSON.stringify(data, null, 2),
      '--' + boundary + '--'
    ].join('\r\n');
    const res = await authFetch(DRIVE_UPLOAD + '/files?uploadType=multipart&fields=id,name,modifiedTime', {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body
    });
    return res.json();
  }

  async function ensureStoreFile(folderName = '急診看板_EDBoard', fileName = 'edboard-store.json') {
    let folder = await findByName(folderName, 'application/vnd.google-apps.folder');
    if (!folder) {
      const res = await authFetch(DRIVE_API + '/files?fields=id,name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: folderName, mimeType: 'application/vnd.google-apps.folder' })
      });
      folder = await res.json();
    }
    let file = await findByName(fileName, null, folder.id);
    if (!file) {
      file = await createJsonFile(fileName, folder.id, { version: 1, updatedAt: Date.now(), patients: {}, settings: {} });
    }
    return { folderId: folder.id, fileId: file.id, modifiedTime: file.modifiedTime || '' };
  }

  async function readStore(fileId) {
    const res = await authFetch(DRIVE_API + '/files/' + encodeURIComponent(fileId) + '?alt=media');
    const json = await res.json();
    return {
      patients: isObj(json && json.patients) ? json.patients : {},
      settings: isObj(json && json.settings) ? json.settings : {},
      updatedAt: (json && typeof json.updatedAt === 'number') ? json.updatedAt : 0
    };
  }

  async function writeStore(fileId, data) {
    const payload = {
      version: 1,
      updatedAt: Date.now(),
      patients: isObj(data && data.patients) ? data.patients : {},
      settings: isObj(data && data.settings) ? data.settings : {}
    };
    const res = await authFetch(DRIVE_UPLOAD + '/files/' + encodeURIComponent(fileId) + '?uploadType=media&fields=id,modifiedTime', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=UTF-8' },
      body: JSON.stringify(payload)
    });
    return res.json();
  }

  async function createBackup(folderId, data) {
    const d = new Date(), p = n => String(n).padStart(2, '0');
    const name = 'edboard-backup-' + d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + '.json';
    return createJsonFile(name, folderId, {
      version: 1,
      backupAt: Date.now(),
      patients: isObj(data && data.patients) ? data.patients : {},
      settings: isObj(data && data.settings) ? data.settings : {}
    });
  }

  return { ensureStoreFile, readStore, writeStore, createBackup };
}

function createGDriveAdapter({ client, fileId, folderId, ownerEmail = OWNER_EMAIL_DEFAULT, initialData = null, flushMs = 200 }) {
  let state = {
    patients: clone((initialData && initialData.patients) || {}),
    settings: clone((initialData && initialData.settings) || {})
  };
  const colSubs = new Set();
  const docSubs = new Map();
  let flushTimer = null;
  let flushWaiters = [];
  let inFlight = Promise.resolve();

  function emitPatients() {
    const docs = Object.keys(state.patients).map(id => {
      const snap = clone(state.patients[id]);
      return { id, exists: true, data: () => clone(snap) };
    });
    const payload = { docs, metadata: { fromCache: false } };
    for (const cb of colSubs) { try { cb.ok(payload); } catch (e) { console.error(e); } }
    for (const [path, set] of docSubs) {
      if (path.indexOf('patients/') !== 0) continue;
      const id = path.slice(9), exists = Object.prototype.hasOwnProperty.call(state.patients, id);
      const val = exists ? clone(state.patients[id]) : undefined;
      for (const cb of set) { try { cb.ok({ id, exists, data: () => clone(val), metadata: { fromCache: false } }); } catch (e) {} }
    }
  }

  function emitSettings() {
    const set = docSubs.get('settings/main');
    if (!set) return;
    const val = clone(state.settings);
    for (const cb of set) { try { cb.ok({ id: 'main', exists: true, data: () => clone(val), metadata: { fromCache: false } }); } catch (e) {} }
  }

  function emitError(err) {
    const wrapped = wrapDriveErr(err);
    for (const cb of colSubs) { try { if (cb.bad) cb.bad(wrapped); } catch (e) {} }
    for (const set of docSubs.values()) for (const cb of set) { try { if (cb.bad) cb.bad(wrapped); } catch (e) {} }
  }

  function scheduleFlush() {
    return new Promise((resolve, reject) => {
      flushWaiters.push({ resolve, reject });
      if (flushTimer) return;
      flushTimer = setTimeout(() => {
        flushTimer = null;
        const waiters = flushWaiters;
        flushWaiters = [];
        const snapshot = clone(state);
        inFlight = inFlight.then(() => client.writeStore(fileId, snapshot)).then(
          res => { waiters.forEach(w => w.resolve(res)); },
          err => {
            const wrapped = wrapDriveErr(err);
            emitError(wrapped);
            waiters.forEach(w => w.reject(wrapped));
          }
        );
      }, flushMs);
    });
  }

  async function pullLatest() {
    const remote = await client.readStore(fileId);
    state = {
      patients: clone(remote.patients || {}),
      settings: clone(remote.settings || {})
    };
    emitPatients();
    emitSettings();
    return state;
  }

  async function backupNow() {
    return client.createBackup(folderId, clone(state));
  }

  return {
    ownerEmail,
    fileId,
    folderId,
    pullLatest,
    backupNow,
    collection: name => ({
      onSnapshot(ok, bad) {
        if (name !== 'patients') { ok({ docs: [], metadata: { fromCache: false } }); return () => {}; }
        const rec = { ok, bad };
        colSubs.add(rec);
        const docs = Object.keys(state.patients).map(id => {
          const snap = clone(state.patients[id]);
          return { id, exists: true, data: () => clone(snap) };
        });
        ok({ docs, metadata: { fromCache: false } });
        return () => colSubs.delete(rec);
      }
    }),
    doc: path => {
      const [c, id] = String(path).split('/');
      const isSettings = c === 'settings' && id === 'main';
      return {
        async get() {
          if (isSettings) return { id, exists: true, data: () => clone(state.settings) };
          const exists = c === 'patients' && Object.prototype.hasOwnProperty.call(state.patients, id);
          return { id, exists, data: () => (exists ? clone(state.patients[id]) : undefined) };
        },
        onSnapshot(ok, bad) {
          const rec = { ok, bad };
          if (!docSubs.has(path)) docSubs.set(path, new Set());
          docSubs.get(path).add(rec);
          if (isSettings) {
            const val = clone(state.settings);
            ok({ id, exists: true, data: () => clone(val), metadata: { fromCache: false } });
          } else {
            const exists = c === 'patients' && Object.prototype.hasOwnProperty.call(state.patients, id);
            const val = exists ? clone(state.patients[id]) : undefined;
            ok({ id, exists, data: () => clone(val), metadata: { fromCache: false } });
          }
          return () => { const s = docSubs.get(path); if (s) s.delete(rec); };
        },
        set(d) {
          if (isSettings) { state.settings = clone(d || {}); emitSettings(); }
          else if (c === 'patients') { state.patients[id] = clone(d || {}); emitPatients(); }
          return scheduleFlush();
        },
        update(d) {
          if (isSettings) {
            if (!isObj(state.settings)) state.settings = {};
            deepMerge(state.settings, d || {});
            emitSettings();
          } else if (c === 'patients') {
            if (!isObj(state.patients[id])) state.patients[id] = {};
            deepMerge(state.patients[id], d || {});
            emitPatients();
          }
          return scheduleFlush();
        },
        delete() {
          if (isSettings) { state.settings = {}; emitSettings(); }
          else if (c === 'patients') { delete state.patients[id]; emitPatients(); }
          return scheduleFlush();
        }
      };
    }
  };
}

function getConfiguredClientId() {
  const conf = (typeof window !== 'undefined' && window.EDBOARD_AUTH) || {};
  if (conf.googleClientId && String(conf.googleClientId).trim()) return String(conf.googleClientId).trim();
  try { return String(localStorage.getItem(CLIENT_ID_KEY) || '').trim(); } catch (e) { return ''; }
}
function saveClientId(id) {
  try {
    const v = String(id || '').trim();
    if (v) localStorage.setItem(CLIENT_ID_KEY, v);
    else localStorage.removeItem(CLIENT_ID_KEY);
  } catch (e) {}
}

let gisLoadPromise = null;
function loadGisScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.google && window.google.accounts && window.google.accounts.oauth2) return Promise.resolve();
  if (!gisLoadPromise) {
    gisLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = GIS_SRC; s.async = true; s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => { gisLoadPromise = null; reject(new Error('無法載入 Google Identity Services，請檢查網路或廣告阻擋器')); };
      document.head.appendChild(s);
    });
  }
  return gisLoadPromise;
}

function escH(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

let gateEl = null;
function hideGate() { if (gateEl) { gateEl.remove(); gateEl = null; } }
function showGate({ ownerEmail, deniedEmail = '', err = '', clientId = '', onLogin, onGuest, onSaveClientId }) {
  hideGate();
  gateEl = document.createElement('div');
  gateEl.id = 'ed-login-overlay';
  gateEl.style.cssText = 'position:fixed;inset:0;z-index:99;display:flex;align-items:center;justify-content:center;padding:20px;background:var(--bg,#0F1216);color:var(--ink,#E8EAEE);font:15px/1.5 system-ui,-apple-system,sans-serif;overflow:auto';
  const deniedHtml = deniedEmail
    ? '<div role="alert" style="margin:0 0 14px;padding:10px 12px;border-radius:10px;background:var(--red-soft,#3A1E1B);color:var(--red,#FF9C8F);font-size:13px;text-align:left">' +
        '<b>存取受限：</b>目前登入帳號 <code>' + escH(deniedEmail) + '</code> 非此看板擁有者（僅限 <code>' + escH(ownerEmail) + '</code>）。<br>' +
        '無法存取擁有者的任何病人紀錄、自訂清單或「開發清單」。</div>'
    : '';
  const hasCid = !!String(clientId || '').trim();
  gateEl.innerHTML =
    '<div style="width:min(100%,440px);background:var(--surface,#171B21);border:1px solid var(--line,#2A3039);border-radius:16px;padding:24px;text-align:center;box-shadow:0 12px 32px rgba(0,0,0,.28)">' +
      '<h2 style="margin:0 0 6px;font-size:21px;font-weight:700">急診看板（ED Board）</h2>' +
      '<p style="margin:0 0 16px;font-size:13px;color:var(--ink-3,#9AA2AE)">所有病歷紀錄與「開發清單」僅限擁有者 <b>' + escH(ownerEmail) + '</b> 登入後從個人 Google Drive 讀取。其他帳號無法存取任何資料。</p>' +
      deniedHtml +
      '<button id="gd-login" type="button" style="width:100%;min-height:44px;font-size:15px;font-weight:600;padding:10px 18px;border-radius:10px;border:0;background:var(--accent,#8299F2);color:var(--accent-ink,#0F1216);cursor:pointer">' + (deniedEmail ? '切換至擁有者 Google 帳號' : '使用 Google 帳號登入（同步 Drive）') + '</button>' +
      '<button id="gd-guest" type="button" style="width:100%;min-height:40px;margin-top:10px;font-size:13px;padding:8px 14px;border-radius:10px;border:1px solid var(--line-strong,#3B434E);background:transparent;color:var(--ink-2,#C2C7D0);cursor:pointer">訪客空白試用（無法存取任何歷史病歷，關閉即清除）</button>' +
      '<details' + (hasCid ? '' : ' open') + ' style="margin-top:16px;text-align:left;font-size:12px;color:var(--ink-3,#9AA2AE);border-top:1px solid var(--line,#2A3039);padding-top:12px">' +
        '<summary style="cursor:pointer;color:var(--accent,#8299F2);font-weight:600">Google OAuth Client ID 設定（擁有者首次設定）</summary>' +
        '<p style="margin:8px 0 6px;line-height:1.5">在 Google Cloud Console 啟用 <b>Google Drive API</b>，建立「網頁應用程式」OAuth 用戶端 ID，並將授權 JavaScript 來源加入 <code>' + escH(location.origin) + '</code>。</p>' +
        '<div style="display:flex;gap:6px;margin-top:6px"><input id="gd-cid" value="' + escH(clientId) + '" placeholder="xxxx.apps.googleusercontent.com" style="flex:1;min-width:0;min-height:36px;border-radius:8px;border:1px solid var(--line-strong,#3B434E);background:var(--bg,#0F1216);color:var(--ink,#E8EAEE);padding:0 8px;font-size:12px"><button id="gd-cid-save" type="button" style="min-height:36px;padding:0 12px;border-radius:8px;border:1px solid var(--line-strong,#3B434E);background:var(--surface-2,#20252D);color:var(--ink,#E8EAEE);font-size:12px;cursor:pointer">儲存</button></div>' +
      '</details>' +
      '<p id="gd-err" role="alert" style="margin:12px 0 0;font-size:13px;color:var(--red,#FF9C8F)">' + escH(err) + '</p>' +
    '</div>';
  document.body.appendChild(gateEl);
  gateEl.querySelector('#gd-login').onclick = () => {
    const inp = gateEl.querySelector('#gd-cid');
    if (inp && inp.value.trim()) onSaveClientId(inp.value.trim());
    onLogin(inp ? inp.value.trim() : clientId);
  };
  gateEl.querySelector('#gd-guest').onclick = onGuest;
  gateEl.querySelector('#gd-cid-save').onclick = () => {
    const inp = gateEl.querySelector('#gd-cid');
    const v = inp ? inp.value.trim() : '';
    onSaveClientId(v);
    const e = gateEl.querySelector('#gd-err');
    if (e) { e.style.color = 'var(--green,#74D69F)'; e.textContent = v ? '已儲存 Client ID，請按上方「使用 Google 帳號登入」' : '已清除 Client ID'; }
  };
}

async function openGDriveDb() {
  const conf = (typeof window !== 'undefined' && window.EDBOARD_AUTH) || {};
  const ownerEmail = String(conf.ownerEmail || OWNER_EMAIL_DEFAULT).trim();
  const folderName = conf.driveFolderName || '急診看板_EDBoard';
  const fileName = conf.driveFileName || 'edboard-store.json';

  if (typeof window !== 'undefined' && window.__edGuestMode) return null;

  let accessToken = '';
  let tokenExpAt = 0;

  async function requestToken(cid, prompt = 'select_account') {
    await loadGisScript();
    return new Promise((resolve, reject) => {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: cid,
        scope: DRIVE_SCOPE,
        callback: resp => {
          if (resp && resp.error) { reject(new Error(resp.error_description || resp.error)); return; }
          if (!resp || !resp.access_token) { reject(new Error('未取得 Google 授權 token')); return; }
          accessToken = resp.access_token;
          tokenExpAt = Date.now() + ((+resp.expires_in || 3500) - 60) * 1000;
          resolve(resp.access_token);
        },
        error_callback: err => reject(new Error((err && err.type) || 'Google 登入視窗已取消'))
      });
      tokenClient.requestAccessToken({ prompt });
    });
  }

  async function fetchUserProfile(token) {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: 'Bearer ' + token }
    });
    if (!res.ok) throw new Error('無法驗證 Google 帳號資訊（HTTP ' + res.status + '）');
    return res.json();
  }

  return new Promise(resolve => {
    const renderGate = (opts = {}) => {
      showGate({
        ownerEmail,
        deniedEmail: opts.deniedEmail || '',
        err: opts.err || '',
        clientId: getConfiguredClientId(),
        onSaveClientId: saveClientId,
        onGuest: () => {
          accessToken = '';
          window.__edGuestMode = true;
          window.EDAuth = {
            provider: 'guest',
            ownerEmail,
            isOwner: false,
            accessDenied: !!opts.deniedEmail,
            user: opts.deniedEmail ? { email: opts.deniedEmail, displayName: opts.deniedEmail } : null,
            loginOwner() { window.__edGuestMode = false; location.reload(); },
            signOut() { accessToken = ''; window.__edGuestMode = false; location.reload(); },
            switchAccount() { window.__edGuestMode = false; location.reload(); }
          };
          hideGate();
          resolve(null);
        },
        onLogin: async cidInput => {
          const cid = String(cidInput || getConfiguredClientId()).trim();
          if (!cid) {
            renderGate({ err: '請先在下方展開「Google OAuth Client ID 設定」填入 Client ID，或暫時選擇訪客空白試用。' });
            return;
          }
          try {
            const btn = gateEl && gateEl.querySelector('#gd-login');
            if (btn) { btn.disabled = true; btn.textContent = '驗證 Google 帳號中…'; }
            const tok = await requestToken(cid, 'select_account');
            const profile = await fetchUserProfile(tok);
            if (!verifyOwnerProfile(profile, ownerEmail)) {
              /* 嚴格拒絕非擁有者：立即丟棄 token，絕不觸碰 Google Drive */
              accessToken = '';
              tokenExpAt = 0;
              try {
                if (window.google && window.google.accounts && window.google.accounts.oauth2) {
                  window.google.accounts.oauth2.revoke(tok, () => {});
                }
              } catch (e) {}
              renderGate({ deniedEmail: profile && profile.email ? profile.email : '未知帳號' });
              return;
            }
            if (btn) btn.textContent = '連線擁有者 Google Drive…';
            const client = createDriveClient({
              getToken: async () => {
                if (accessToken && Date.now() < tokenExpAt) return accessToken;
                return requestToken(cid, '');
              }
            });
            const meta = await client.ensureStoreFile(folderName, fileName);
            const initialData = await client.readStore(meta.fileId);
            const adapter = createGDriveAdapter({ client, fileId: meta.fileId, folderId: meta.folderId, ownerEmail, initialData });

            window.__edGuestMode = false;
            window.EDAuth = {
              provider: 'gdrive',
              ownerEmail,
              isOwner: true,
              accessDenied: false,
              driveFolderName: folderName,
              driveFileName: fileName,
              user: { email: profile.email, displayName: profile.name || profile.email },
              async syncNow() { return adapter.pullLatest(); },
              async backupNow() { return adapter.backupNow(); },
              async signOut() {
                const tokToRevoke = accessToken;
                accessToken = ''; tokenExpAt = 0;
                try {
                  if (tokToRevoke && window.google && window.google.accounts && window.google.accounts.oauth2) {
                    window.google.accounts.oauth2.revoke(tokToRevoke, () => {});
                  }
                } catch (e) {}
                location.reload();
              },
              async switchAccount() {
                accessToken = ''; tokenExpAt = 0;
                location.reload();
              }
            };
            hideGate();
            resolve(adapter);
          } catch (e) {
            renderGate({ err: (e && e.message) || String(e) });
          }
        }
      });
    };
    renderGate();
  });
}

export { OWNER_EMAIL_DEFAULT, DRIVE_SCOPE, CLIENT_ID_KEY, verifyOwnerProfile, createDriveClient, createGDriveAdapter, getConfiguredClientId, saveClientId, openGDriveDb };
