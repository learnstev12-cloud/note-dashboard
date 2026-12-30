/* 讓看板在 claude.ai 外面也能跑：補上 window.claude.use('sample' | 'db') 與雙角色模型介面 window.EDAI。
   在 claude.ai 裡已經有 window.claude，這支不會動它。 */
(function () {
  if (window.claude) return;
  const here = document.currentScript.src;
  const mod = p => import(new URL(p, here).href);

  window.claude = {
    byok: true,
    async use(name) {
      /* 不在這裡過濾姓名：getSample() 已經在外面包了 scrubPrompt */
      if (name === 'sample') { const m = await mod('../ai/sample.js'); return m.createSample(m.loadUiCfg); }
      if (name === 'db') {
        if (window.EDBOARD_AUTH && window.EDBOARD_AUTH.provider === 'gdrive') {
          const m = await mod('../db/gdrive.js');
          return m.openGDriveDb();
        }
        const m = await mod('../db/firestore.js');
        return m.openDb();
      }
      return null;
    }
  };

  /* 預先載入 AI 設定 UI，提供同步標籤與雙角色下拉選單 */
  Promise.all([mod('../ai/sample.js'), mod('../ai/settings-ui.js')]).then(([sMod, uMod]) => {
    window.EDAI = {
      loadUiCfg: sMod.loadUiCfg,
      saveCfg: sMod.saveCfg,
      getTaskModelInfo: sMod.getTaskModelInfo,
      getRoleShortLabel: uMod.getRoleShortLabel,
      onChange: uMod.onAiCfgChange,
      mountAiSettings: uMod.mountAiSettings,
      mountTaskModelBar: uMod.mountTaskModelBar
    };
    scanMounts();
  }).catch(() => {});

  function scanMounts() {
    if (!window.EDAI) return;
    const settingsEl = document.getElementById('ai-settings');
    if (settingsEl && !settingsEl.dataset.m) {
      settingsEl.dataset.m = '1';
      window.EDAI.mountAiSettings(settingsEl);
    }
    document.querySelectorAll('[data-ai-role-bar]').forEach(el => {
      if (!el.dataset.m) {
        el.dataset.m = '1';
        window.EDAI.mountTaskModelBar(el);
      }
    });
  }

  new MutationObserver(scanMounts).observe(document.documentElement, { childList: true, subtree: true });
})();
