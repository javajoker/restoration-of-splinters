const catalogManager = require('../../utils/catalogManager');

Page({
  data: {
    percent: 8,
    phaseIndex: 1,
    catalogVersion: '1.0.0',
    totalLevels: 20,
    statusMessage: '正在唤醒修古工作台…',
    syncDetail: '',
    ready: false,
    offline: false,
  },

  _autoNavTimer: null,
  _navigated: false,

  onLoad() {
    const meta = catalogManager.getCatalogMeta();
    this.setData({
      catalogVersion: meta.catalogVersion,
      totalLevels: meta.totalLevels,
    });
    this.startBootSync();
  },

  onUnload() {
    if (this._autoNavTimer) {
      clearTimeout(this._autoNavTimer);
      this._autoNavTimer = null;
    }
  },

  async startBootSync() {
    this.setData({
      percent: 10,
      phaseIndex: 1,
      ready: false,
      offline: false,
      syncDetail: '',
    });

    const result = await catalogManager.syncCatalog((ev) => {
      let phaseIndex = 1;
      if (ev.phase === 'index') phaseIndex = 2;
      else if (ev.phase === 'packs') phaseIndex = 3;
      else if (ev.phase === 'done' || ev.phase === 'offline') phaseIndex = 4;

      const meta = catalogManager.getCatalogMeta();
      const kbStr =
        ev.totalBytes > 0
          ? `增量传输 ${(ev.loadedBytes / 1024).toFixed(1)} KB / ${(ev.totalBytes / 1024).toFixed(1)} KB`
          : '';

      this.setData({
        percent: Math.max(this.data.percent, ev.percent || 0),
        phaseIndex,
        catalogVersion: meta.catalogVersion,
        totalLevels: meta.totalLevels,
        statusMessage: ev.message,
        syncDetail: kbStr,
      });
    });

    const app = getApp();
    app.globalData.catalogReady = true;
    app.globalData.lastSyncSummary = result;

    const meta = catalogManager.getCatalogMeta();
    const modeName = result.mode === 'single' ? '索引-单文件模式' : '分包压缩包 ZIP 模式';
    const detail = result.offline
      ? '无法连接 CDN，已启用主包内置与本地缓存离线可玩模式'
      : result.upToDate
      ? `${modeName}：本地版本一致，本次 0 字节增量跳过`
      : result.mode === 'zip'
      ? `${modeName}：1 个目录压缩包同步完成（${(result.downloadedBytes / 1024).toFixed(1)} KB）`
      : `${modeName}：本次增量更新 ${result.downloadedPackCount} 个分包（${(result.downloadedBytes / 1024).toFixed(1)} KB）`;

    this.setData({
      percent: 100,
      phaseIndex: 4,
      catalogVersion: meta.catalogVersion,
      totalLevels: meta.totalLevels,
      ready: true,
      offline: !!result.offline,
      syncDetail: detail,
    });

    // 在线同步成功时 550ms 自动平滑进入主殿；离线时保留按钮供用户选择重试或直接离线游玩
    if (!result.offline) {
      this._autoNavTimer = setTimeout(() => {
        this.enterHome();
      }, 550);
    }
  },

  retrySync() {
    this.startBootSync();
  },

  enterHome() {
    if (this._navigated) return;
    this._navigated = true;
    if (this._autoNavTimer) {
      clearTimeout(this._autoNavTimer);
      this._autoNavTimer = null;
    }
    wx.redirectTo({
      url: '/pages/home/home',
    });
  },
});
