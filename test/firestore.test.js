/* Firestore 轉接器測試（驗證補齊的 doc().get()、merge update 與錯誤代碼對應） */
import assert from 'node:assert/strict';
import { adapter, wrap } from '../db/firestore.js';

const t = async (name, fn) => {
  try { await fn(); console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name, e); process.exitCode = 1; }
};

await t('adapter.doc().get/set/update/delete 皆正常運作且路徑隔離於 users/{uid}', async () => {
  const calls = [];
  const mem = new Map();
  const mockF = {
    collection: (fs, ...segs) => ({ path: segs.join('/') }),
    doc: (fs, ...segs) => ({ path: segs.join('/') }),
    onSnapshot: () => () => {},
    getDoc: async r => {
      calls.push(['getDoc', r.path]);
      return { id: r.path.split('/').pop(), exists: () => mem.has(r.path), data: () => mem.get(r.path) };
    },
    setDoc: async (r, d, opts) => {
      calls.push(['setDoc', r.path, opts || null]);
      if (opts && opts.merge && mem.has(r.path)) mem.set(r.path, Object.assign({}, mem.get(r.path), d));
      else mem.set(r.path, Object.assign({}, d));
    },
    deleteDoc: async r => {
      calls.push(['deleteDoc', r.path]);
      mem.delete(r.path);
    }
  };
  const db = adapter(mockF, {}, 'u-123');
  const dref = db.doc('patients/p1');
  const emptySnap = await dref.get();
  assert.equal(emptySnap.exists, false);
  await dref.set({ chartNo: '001', age: '50' });
  await dref.update({ age: '51' });
  const snap = await dref.get();
  assert.equal(snap.exists, true);
  assert.deepEqual(snap.data(), { chartNo: '001', age: '51' });
  await dref.delete();
  assert.equal((await dref.get()).exists, false);
  assert.equal(calls[0][1], 'users/u-123/patients/p1');
  assert.deepEqual(calls[2][2], { merge: true });
});

await t('wrap：將 Firebase 錯誤代碼轉為 Store 認識的代碼', async () => {
  assert.equal(wrap({ code: 'permission-denied', message: 'no' }).code, 'not_granted');
  assert.equal(wrap({ code: 'unauthenticated', message: 'expired' }).code, 'revoked');
  assert.equal(wrap({ code: 'resource-exhausted', message: 'quota' }).code, 'resource_exhausted');
});
