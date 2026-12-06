const catalogManager = require('../../utils/catalogManager');

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

Page({
  data: {
    percent: 8,
    phaseIndex: 1,
    catalogVersion: '1.0.0',
    totalLevels: 20,
    offlineReadyCount: 20,
    statusMessage: '正在唤醒修古工作台…',
    syncDetail: '',
    syncingPacks: false,
    ready: false,
    offline: false,
  },

  _autoNavTimer: null,
  _navigated: false,
  _abortRequested: false,

  onLoad() {
    const meta = catalogManager.getCatalogMeta();
    this.setData({
      catalogVersion: meta.catalogVersion,
      totalLevels: meta.totalLevels,
      offlineReadyCount: meta.offlineReadyCount || meta.bundledCount,
    });
    this.startBootSync();
  },

  onUnload() {
    this._abortRequested = true;
    if (this._autoNavTimer) {
      clearTimeout(this._autoNavTimer);
      this._autoNavTimer = null;
    }
  },

  async startBootSync() {
    this._abortRequested = false;
    this.setData({
      percent: 8,
      phaseIndex: 1,
      syncingPacks: false,
      ready: false,
      offline: false,
      syncDetail: '',
    });

    const result = await catalogManager.syncCatalog(
      (ev) => {
        if (this._navigated) return;
        let phaseIndex = 1;
        if (ev.phase === 'index') phaseIndex = 2;
        else if (ev.phase === 'packs') phaseIndex = 3;
        else if (ev.phase === 'done' || ev.phase === 'offline') phaseIndex = 4;

        const meta = catalogManager.getCatalogMeta();
        const sizeStr =
          ev.totalBytes > 0
            ? `已传输 ${formatBytes(ev.loadedBytes)} / ${formatBytes(ev.totalBytes)} · 已离线 ${meta.offlineReadyCount} 关`
            : '';

        this.setData({
          percent: Math.max(this.data.percent, ev.percent || 0),
          phaseIndex,
          syncingPacks: ev.phase === 'packs',
          catalogVersion: meta.catalogVersion,
          totalLevels: meta.totalLevels,
          offlineReadyCount: meta.offlineReadyCount || meta.bundledCount,
          statusMessage: ev.message,
          syncDetail: sizeStr,
        });
      },
      {
        fetchAllBundles: true,
        shouldAbort: () => this._abortRequested,
      }
    );

    if (this._navigated) return;

    const app = getApp();
    app.globalData.catalogReady = true;
    app.globalData.lastSyncSummary = result;

    const meta = catalogManager.getCatalogMeta();
    const modeName = result.mode === 'single' ? '索引-单文件模式' : '分包压缩包 ZIP 模式';
    const detail = result.offline
      ? `离线模式：已就绪本地 ${meta.offlineReadyCount} 关馆藏`
      : result.upToDate
      ? `${modeName}：全部 ${meta.offlineReadyCount} 关均为最新（0 字节增量跳过）`
      : result.mode === 'zip'
      ? `${modeName}：增量解压 ${result.updatedBundleCount || 0} 个章节包（${formatBytes(result.downloadedBytes)}），已离线就绪 ${meta.offlineReadyCount} 关`
      : `${modeName}：增量更新 ${result.downloadedPackCount} 个分包（${formatBytes(result.downloadedBytes)}）`;

    this.setData({
      percent: 100,
      phaseIndex: 4,
      syncingPacks: false,
      catalogVersion: meta.catalogVersion,
      totalLevels: meta.totalLevels,
      offlineReadyCount: meta.offlineReadyCount || meta.bundledCount,
      ready: true,
      offline: !!result.offline,
      syncDetail: detail,
    });

    if (!result.offline) {
      this._autoNavTimer = setTimeout(() => {
        this.enterHome();
      }, 550);
    }
  },

  skipWaitAndEnter() {
    this._abortRequested = true;
    this.enterHome();
  },

  retrySync() {
    this.startBootSync();
  },

  enterHome() {
    if (this._navigated) return;
    this._navigated = true;
    this._abortRequested = true;
    if (this._autoNavTimer) {
      clearTimeout(this._autoNavTimer);
      this._autoNavTimer = null;
    }
    wx.redirectTo({
      url: '/pages/home/home',
    });
  },
});
