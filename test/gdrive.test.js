/* Google OAuth 擁有者驗證與 Google Drive 轉接器測試 */
import assert from 'node:assert/strict';
import { verifyOwnerProfile, createDriveClient, createGDriveAdapter } from '../db/gdrive.js';

const t = async (name, fn) => {
  try { await fn(); console.log('ok  ', name); }
  catch (e) { console.log('FAIL', name, e); process.exitCode = 1; }
};

await t('verifyOwnerProfile：僅允許 learnstev12@gmail.com 且 email 已驗證', async () => {
  assert.equal(verifyOwnerProfile({ email: 'learnstev12@gmail.com', email_verified: true }), true);
  assert.equal(verifyOwnerProfile({ email: 'LearnStev12@Gmail.COM', email_verified: true }), true);
  assert.equal(verifyOwnerProfile({ email: 'learnstev12@gmail.com', email_verified: false }), false);
  assert.equal(verifyOwnerProfile({ email: 'other@gmail.com', email_verified: true }), false);
  assert.equal(verifyOwnerProfile(null), false);
});

await t('createDriveClient：自動建立資料夾與儲存檔、讀寫 JSON、建立備份與 401 錯誤轉換', async () => {
  const files = new Map();
  let nextId = 1;
  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    const method = (opts.method || 'GET').toUpperCase();
    if (u.includes('/drive/v3/files?q=')) {
      const q = decodeURIComponent(u.split('q=')[1].split('&')[0]);
      const nameM = q.match(/name = '([^']+)'/);
      const found = Array.from(files.values()).filter(f => f.name === (nameM && nameM[1]));
      return new Response(JSON.stringify({ files: found.map(({ id, name, modifiedTime }) => ({ id, name, modifiedTime })) }), { status: 200 });
    }
    if (u.includes('/drive/v3/files?fields=') && method === 'POST') {
      const body = JSON.parse(opts.body);
      const id = 'f' + (nextId++);
      const rec = { id, name: body.name, mimeType: body.mimeType, modifiedTime: '2026-12-31T01:00:00Z', content: '' };
      files.set(id, rec);
      return new Response(JSON.stringify({ id, name: rec.name }), { status: 200 });
    }
    if (u.includes('/upload/drive/v3/files?uploadType=multipart') && method === 'POST') {
      const parts = String(opts.body).split('\r\n\r\n');
      const meta = JSON.parse(parts[1].split('\r\n--')[0]);
      const content = parts[2].split('\r\n--')[0];
      const id = 'f' + (nextId++);
      const rec = { id, name: meta.name, modifiedTime: '2026-12-31T01:01:00Z', content };
      files.set(id, rec);
      return new Response(JSON.stringify({ id, name: rec.name, modifiedTime: rec.modifiedTime }), { status: 200 });
    }
    if (u.includes('?alt=media')) {
      const id = u.match(/files\/([^?]+)/)[1];
      return new Response(files.get(id).content, { status: 200 });
    }
    if (u.includes('/upload/drive/v3/files/') && method === 'PATCH') {
      const id = u.match(/files\/([^?]+)/)[1];
      files.get(id).content = opts.body;
      return new Response(JSON.stringify({ id, modifiedTime: '2026-12-31T01:02:00Z' }), { status: 200 });
    }
    return new Response('not found', { status: 404 });
  };

  const client = createDriveClient({ getToken: async () => 'tok_owner', fetchFn: mockFetch });
  const meta = await client.ensureStoreFile('急診看板_EDBoard', 'edboard-store.json');
  assert.ok(meta.folderId && meta.fileId);

  const initial = await client.readStore(meta.fileId);
  assert.deepEqual(initial.patients, {});

  await client.writeStore(meta.fileId, { patients: { p1: { chartNo: '00990101' } }, settings: { tier: 'default' } });
  const after = await client.readStore(meta.fileId);
  assert.equal(after.patients.p1.chartNo, '00990101');

  const bk = await client.createBackup(meta.folderId, after);
  assert.ok(bk.name.startsWith('edboard-backup-'));

  const unauthClient = createDriveClient({ getToken: async () => 'bad_tok', fetchFn: async () => new Response('unauthorized', { status: 401 }) });
  await assert.rejects(() => unauthClient.readStore(meta.fileId), e => e.code === 'revoked');
});

await t('createGDriveAdapter：set / 深合併 update / delete / pullLatest 完整相容 Store 介面', async () => {
  let stored = { patients: {}, settings: {} };
  const mockClient = {
    readStore: async () => JSON.parse(JSON.stringify(stored)),
    writeStore: async (_, data) => { stored = JSON.parse(JSON.stringify(data)); return { ok: true }; },
    createBackup: async () => ({ id: 'bk1', name: 'edboard-backup.json' })
  };
  const db = createGDriveAdapter({ client: mockClient, fileId: 'f1', folderId: 'd1', flushMs: 5 });

  let snaps = [];
  db.collection('patients').onSnapshot(s => snaps.push(s.docs.map(d => ({ id: d.id, data: d.data() }))));
  await db.doc('patients/p1').set({ chartNo: 'A1', intake: { ph: ['HTN'], note: 'keep' } });
  await db.doc('patients/p1').update({ intake: { note: 'updated' } });
  const g1 = await db.doc('patients/p1').get();
  assert.equal(g1.exists, true);
  assert.deepEqual(g1.data().intake, { ph: ['HTN'], note: 'updated' }, 'update must deep-merge nested objects');
  assert.equal(stored.patients.p1.intake.note, 'updated', 'flushed to Google Drive mock');

  await db.doc('patients/p1').delete();
  const g2 = await db.doc('patients/p1').get();
  assert.equal(g2.exists, false);

  stored = { patients: { p2: { chartNo: 'B2' } }, settings: { devTodos: [{ id: 't1', text: 'test', done: false }] } };
  await db.pullLatest();
  const g3 = await db.doc('patients/p2').get();
  assert.equal(g3.data().chartNo, 'B2');
  const gs = await db.doc('settings/main').get();
  assert.equal(gs.data().devTodos[0].text, 'test');
});
