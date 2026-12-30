/* 登入（Google）＋ Firestore，包成看板 Store 用的資料庫介面：
   collection(name).onSnapshot、doc(path).onSnapshot／get／set／update／delete。
   每位使用者的資料在 users/{uid}/ 底下，規則見 firestore.rules。
   登入畫面支援淺／深色雙主題、本機模式退回與帳號登出／切換（window.EDAuth）。 */
const V = '10.12.2'; /* 釘住一個你確認過的版本；改用 npm＋Vite 時，把 CDN(...) 換成 'firebase/app' 這種 import */
const CDN = n => 'https://www.gstatic.com/firebasejs/' + V + '/firebase-' + n + '.js';
/* 看板的 Store 只認這些代碼：權限問題要轉成「不要一直重試」的那幾個 */
const CODE = { 'permission-denied': 'not_granted', 'unauthenticated': 'revoked', 'resource-exhausted': 'resource_exhausted', 'invalid-argument': 'invalid_argument' };
const wrap = e => Object.assign(new Error((e && e.message) || 'db error'), { code: CODE[e && e.code] || (e && e.code) || 'unavailable' });

let box = null;
function showLogin({ onLogin, onLocal }) {
  if (box) return;
  box = document.createElement('div');
  box.id = 'ed-login-overlay';
  box.style.cssText = 'position:fixed;inset:0;z-index:99;display:flex;align-items:center;justify-content:center;padding:20px;background:var(--bg,#0F1216);color:var(--ink,#E8EAEE);font:15px/1.5 system-ui,-apple-system,sans-serif';
  box.innerHTML =
    '<div style="width:min(100%,380px);background:var(--surface,#171B21);border:1px solid var(--line,#2A3039);border-radius:14px;padding:24px;text-align:center;box-shadow:0 12px 32px rgba(0,0,0,.22)">' +
      '<h2 style="margin:0 0 6px;font-size:20px;font-weight:700">急診看板</h2>' +
      '<p style="margin:0 0 18px;font-size:13px;color:var(--ink-3,#9AA2AE)">登入後即可在手機與電腦之間加密隔離同步病歷資料</p>' +
      '<button id="ed-login" type="button" style="width:100%;min-height:44px;font-size:15px;font-weight:600;padding:10px 18px;border-radius:10px;border:0;background:var(--accent,#8299F2);color:var(--accent-ink,#0F1216);cursor:pointer">用 Google 登入</button>' +
      '<button id="ed-local" type="button" style="width:100%;min-height:40px;margin-top:10px;font-size:13px;padding:8px 14px;border-radius:10px;border:1px solid var(--line-strong,#3B434E);background:transparent;color:var(--ink-2,#C2C7D0);cursor:pointer">先不登入，使用這台瀏覽器（本機模式）</button>' +
      '<p id="ed-login-err" role="alert" style="margin:12px 0 0;font-size:13px;color:var(--red,#FF9C8F)"></p>' +
    '</div>';
  document.body.appendChild(box);
  box.querySelector('#ed-login').onclick = onLogin;
  box.querySelector('#ed-local').onclick = onLocal;
}
const hideLogin = () => { if (box) { box.remove(); box = null; } };

function adapter(F, fs, uid) {
  const meta = { includeMetadataChanges: true };
  const pass = p => p.catch(e => { throw wrap(e); });
  return {
    collection: name => ({
      onSnapshot: (ok, bad) => F.onSnapshot(F.collection(fs, 'users', uid, name), meta,
        s => ok({ docs: s.docs.map(d => ({ id: d.id, exists: d.exists(), data: () => d.data() })), metadata: s.metadata }),
        e => bad && bad(wrap(e)))
    }),
    doc: path => {
      const [c, id] = path.split('/'), r = F.doc(fs, 'users', uid, c, id);
      return {
        get: () => pass(F.getDoc(r).then(s => ({ id: s.id, exists: s.exists(), data: () => s.data() }))),
        onSnapshot: (ok, bad) => F.onSnapshot(r, meta, s => ok({ exists: s.exists(), data: () => s.data(), metadata: s.metadata }), e => bad && bad(wrap(e))),
        set: d => pass(F.setDoc(r, d)),
        update: d => pass(F.setDoc(r, d, { merge: true })), /* 看板的 patch 是深合併：用 merge，不用 updateDoc（它會整個換掉巢狀物件） */
        delete: () => pass(F.deleteDoc(r))
      };
    }
  };
}

async function openDb() {
  const conf = window.EDBOARD_FIREBASE;
  if (!conf || window.__edForceLocal) return null;
  const [{ initializeApp }, A, F] = await Promise.all([import(CDN('app')), import(CDN('auth')), import(CDN('firestore'))]);
  const app = initializeApp(conf), auth = A.getAuth(app), fs = F.getFirestore(app);
  const provider = () => new A.GoogleAuthProvider();

  const user = await new Promise(resolve => {
    let settled = false;
    const unsub = A.onAuthStateChanged(auth, u => {
      if (u) {
        if (!settled) { settled = true; hideLogin(); resolve(u); }
        return;
      }
      if (settled) return;
      showLogin({
        onLogin: () => A.signInWithPopup(auth, provider()).catch(e => {
          const m = box && box.querySelector('#ed-login-err');
          if (m) m.textContent = e.code || e.message;
        }),
        onLocal: () => {
          settled = true;
          window.__edForceLocal = true;
          hideLogin();
          if (typeof unsub === 'function') unsub();
          resolve(null);
        }
      });
    });
  });

  if (!user) return null;

  window.EDAuth = {
    user: { uid: user.uid, email: user.email || '', displayName: user.displayName || '' },
    async signOut() {
      await A.signOut(auth);
      window.EDAuth.user = null;
      try { location.reload(); } catch (e) { /* 忽略 */ }
    },
    async switchAccount() {
      const p = provider();
      if (p.setCustomParameters) p.setCustomParameters({ prompt: 'select_account' });
      const res = await A.signInWithPopup(auth, p);
      if (res && res.user) {
        window.EDAuth.user = { uid: res.user.uid, email: res.user.email || '', displayName: res.user.displayName || '' };
      }
      try { location.reload(); } catch (e) { /* 忽略 */ }
    }
  };
  return adapter(F, fs, user.uid);
}

export { CODE, wrap, adapter, openDb };
