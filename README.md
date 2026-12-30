# 急診看板（ed-board）

單頁網頁，沒有建置步驟。原本只能在 claude.ai 裡跑；這個版本加了一層 `window.claude` 轉接，讓它能在你自己的網址上跑，使用者用自己的 API key 選模型，並可選擇登入後雲端同步。

## 架構

```
index.html                     看板主體與路由／UI（已拆出 core/ 核心模組，無建置步驟）
core/clinical-data.js          29 套主訴問診套餐（PACKS）、16 項決策工具（SCORES）與抗生素參考
core/parsers.js                檢傷解析（含反轉血壓修正）、醫囑貼上解析、過敏交叉比對與病歷解析
core/scrub.js                  前端個資／病歷號／姓名／稱謂去識別化模組
core/shift.js                  班別計算（移除硬編碼排班，改由設定頁自訂白班／夜班日期）
admission/admission.js         入院病歷產生器（UTF-8/Big5 上傳、狀況改變 vs 紀錄矛盾、跨科時序分類）
runtime/shim.js                補上 window.claude.use('sample' | 'db') 與 window.EDAI 雙角色選單同步
runtime/config.js              Firebase 設定；維持 null＝本機模式
ai/providers.js                Anthropic、Gemini、OpenAI、後端 Proxy 轉接器與預設可用模型保底清單
ai/sample.js                   雙角色模型路由（病歷資料整理 / 撰寫病歷）、動態模型偵測與保底選單
ai/settings-ui.js              設定頁 AI 面板（直連 / Proxy）＋ 行內雙角色下拉列（mountTaskModelBar）
db/firestore.js                Google 登入（深／淺色主題＋切換帳號／登出＋本機退回）＋完整 doc().get()
proxy/worker.js                Cloudflare Workers 後端安全代理範本（Bearer Token、限流、二次 PHI 過濾、稽核）
test/*.test.js                 5 大測試套件（ai、admission、firestore、proxy、clinical-regression）
```

資料流：看板 → `getSample()`（先過姓名／病歷號過濾 `scrubPrompt`）→ `shim` 的 sample → 供應商 API。
看板其他程式（病歷、修改、臨時紀錄、問問題）都沒動，因為介面一樣：`sample(prompt, { modelTier, signal, onText })` → `{ text, truncated, modelApplied, modelTierApplied }`。

## 入院病歷產生器（`admission/admission.js`）

頂列新增「入院」頁面（`#admit`），支援上傳 `.txt` 文字檔（自動偵測 UTF-8／Big5 編碼）或貼上純文字（亦可從看板病人頁去向為「住院／ICU」時一鍵「轉寫入院病歷」）：
- **Pass 1 確定性解析**：自動提取檔名科別／病歷號、換算民國年（`115-12-27`、`民國115年12月26日22時00分`）、修正台灣 HIS 反轉血壓格式（`舒張壓/收縮壓 :94/215` → `BP 215/94`）、整併藥物劑量、區分已有報告 vs 僅見醫令缺數值之檢驗，並偵測跨紀錄矛盾與病程新變化（如 `easy choking`）。
- **去識別化**：送出 AI 前移除病歷號（含去前導零變體）、病人姓名、醫師姓名與員工編號（如 `#9001`）。
- **Pass 2 產生與檢核**：串流生成 9 段式英文入院病歷（若未設定 API Key 也可按「離線結構化草稿」免 Key 產出初稿），搭配 `auditAdmissionNote` 檢查漏帶生命徵象、體重與疑似幻覺數值，並支援下載 `.txt` 與「同步至看板」。

## 本機開發（Antigravity／VS Code）

```
npm test           # 轉接器測試
npm run dev        # 起一個靜態伺服器（或用 VS Code Live Server）
```
開啟後到「設定」→「AI 模型」：選供應商、貼 key、載入模型清單、選模型、測試連線。
`config.js` 是 null 時，病人資料存在這個瀏覽器（localStorage），不需要登入。

## 開放給使用者（GitHub Pages）

1. 推到 GitHub，Settings → Pages 選分支與根目錄。
2. 使用者自己在設定頁貼 key。key 預設只存在該分頁（sessionStorage），勾「記住這台裝置」才存 localStorage。**不要把任何 key 放進程式或 repo。**
3. 要登入與雲端同步：
   - Firebase 建專案，開 Authentication 的 Google 登入，建 Firestore 資料庫。
   - Authentication → Settings → 授權網域，加入你的 GitHub Pages 網域。
   - 把 `firestore.rules` 貼到 Firestore 規則。
   - 把 web app 設定貼進 `runtime/config.js`。
4. 登入只管「資料」；模型與 key 是每位使用者在自己瀏覽器設定的，不會寫進資料庫。

## 改過 index.html 的 5 處

1. 載入 `config.js`、`shim.js`（放在主程式 `<script>` 前）。
2. `Store.init`：有 shim 但沒設定 Firebase 時存本機。
3. `aiError`：新增 `no_key`、`no_model`、`bad_key`、`bad_request`、`unavailable` 的說明。
4. `modelLabel`：自帶 key 時顯示實際模型名稱。
5. 設定頁：自帶 key 時多一張 `#ai-settings` 卡片；「Sonnet（預設）」改稱「主要模型」。

## 已知限制（接手前先看）

- **只驗證過**：轉接器的串流解析、截斷判斷、錯誤代碼（假 fetch 測試 8 項）、全部檔案的語法。**沒有**在瀏覽器實際跑過，**沒有**用真的 API key 打過三家，**Firebase 部分沒有對真專案執行過**。請先用測試專案和測試資料。
- 三家 API 的格式是依文件與常見用法寫的（Anthropic 的瀏覽器標頭有查證）；OpenAI 相容格式沒有逐項對最新文件。供應商改版時只需改 `providers.js`。
- 瀏覽器直連的 key 在開發者工具看得到，這是「自帶 key」模式的本質。要避免，需要自己的後端代理（見下）。
- 設定頁「快速／主要」下面那段說明文字仍寫 Sonnet 與 Claude 額度，自帶 key 時不準確，之後可依 `window.claude.byok` 換字。
- `effort`、`cache` 這類 claude.ai 專用參數在自帶 key 模式下被忽略。Gemini 的思考型模型會把思考也算進輸出上限，截斷時調高 `maxTokens`。

## 個資與合規

- 病人資料上雲端前，先確認院內規定與個資法、醫療法的要求。Firestore 可選亞洲區域，但資料位置與合規要自己確認。
- 送給模型前會先過 `scrubPrompt`（病歷號、身分證、電話、姓名）；這層是 regex，不保證抓得到所有識別資訊，使用者要知道。
- 這是輔助整理病歷的工具，輸出要由醫師覆核。

## 之後可以做

- **後端代理**（Cloudflare Workers、Vercel 等）：key 放伺服器、依登入身分限流、在伺服器端再做一次去識別。前端只要把 `providers.js` 的 base URL 指向代理即可。
- **提示詞回歸測試**：建 3–5 個標準病例，每次改提示詞後跑一遍，比對漏項與幻覺（對應研究報告的 IE 評測法）。
