/* 擁有者 Google 帳號驗證與 Google Drive 雲端儲存設定。
   公開部署（GitHub Pages）預設只有 ownerEmail 本人登入後才能存取
   儲存在其 Google Drive 的所有病人紀錄與「開發清單」。
   其他帳號登入或未登入訪客均無法讀取任何歷史病歷，僅可使用空白暫時試用模式。

   設定方式（二選一）：
   1. 在 Google Cloud Console 建立「OAuth 用戶端 ID（網頁應用程式）」，
      將授權的 JavaScript 來源加入：https://learnstev12-cloud.github.io（及本機開發網址），
      並啟用 Google Drive API，再將 client_id 填入下方 googleClientId。
   2. 或直接於網站登入畫面／「設定」頁面貼上 OAuth Client ID（只存於瀏覽器）。 */
window.EDBOARD_AUTH = {
  provider: 'gdrive',
  ownerEmail: 'learnstev12@gmail.com',
  googleClientId: '301018022753-0jn3vok8v09jgv2srjv3mhijppt17mif.apps.googleusercontent.com',
  driveFolderName: '急診看板_EDBoard',
  driveFileName: 'edboard-store.json'
};

/* 若改用 Firebase Auth + Firestore，可在這裡填入 Firebase Web App 設定 */
window.EDBOARD_FIREBASE = null;
