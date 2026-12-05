const core = require('../../lib/core-bundle');
const catalogManager = require('../../utils/catalogManager');
const storage = require('../../utils/storage');
const audio = require('../../utils/audio');

const PAGE_SIZE = 40;

Page({
  data: {
    statusBarHeight: 24,
    navBarHeight: 44,
    safeBottom: 0,
    catalogVersion: '1.0.0',
    totalLevels: 20,
    bundledCount: 20,
    remoteCount: 0,
    offlineReadyCount: 20,
    clearedCount: 0,
    syncing: false,
    activeStage: 0,
    searchKeyword: '',
    jumpOrder: '',
    stageTabs: [
      { id: 0, label: '全部馆藏' },
      { id: 1, label: '初试身手' },
      { id: 2, label: '匠心修复' },
      { id: 3, label: '传世孤品' },
    ],
    visibleLevels: [],
    filteredCount: 0,
    hasMore: false,
    showSettings: false,
    config: {},
    cdnInput: '',
    tablePresets: core.TABLE_PRESET_LIST,
  },

  _filteredLevels: [],
  _displayLimit: PAGE_SIZE,

  onLoad() {
    const app = getApp();
    this.setData({
      statusBarHeight: app.globalData.statusBarHeight || 24,
      navBarHeight: app.globalData.navBarHeight || 44,
      safeBottom: app.globalData.safeBottom || 0,
    });
  },

  onShow() {
    this.refreshState();
  },

  refreshState() {
    const meta = catalogManager.getCatalogMeta();
    const cfg = storage.loadConfig();
    const galleryMap = storage.loadGalleryMap();
    this.setData({
      catalogVersion: meta.catalogVersion,
      totalLevels: meta.totalLevels,
      bundledCount: meta.bundledCount,
      remoteCount: meta.remoteCount,
      offlineReadyCount: meta.offlineReadyCount || meta.bundledCount,
      clearedCount: Object.keys(galleryMap).length,
      config: cfg,
      cdnInput: cfg.cdn_base_url || '',
    });
    this.applyFilter(false);
  },

  applyFilter(resetLimit = true) {
    if (resetLimit) this._displayLimit = PAGE_SIZE;
    const all = catalogManager.getAllLevels();
    const galleryMap = storage.loadGalleryMap();
    const stage = this.data.activeStage;
    const kw = (this.data.searchKeyword || '').trim().toLowerCase();

    this._filteredLevels = all.filter((lvl) => {
      if (stage !== 0 && lvl.stage !== stage) return false;
      if (!kw) return true;
      const hay = `${lvl.order} ${lvl.name || ''} ${lvl.era || ''} ${lvl.description || ''}`.toLowerCase();
      return hay.includes(kw);
    });

    const slice = this._filteredLevels.slice(0, this._displayLimit).map((lvl) => {
      const cacheStatus = catalogManager.getLevelCacheStatus(lvl);
      const cacheLabel =
        cacheStatus === 'bundled' ? '内置' : cacheStatus === 'cached' ? '已缓存' : '云端';
      const rec = galleryMap[lvl.id];
      const cleared = !!rec;
      const bestStars = rec ? rec.bestStars || 1 : 0;
      const bestSec = rec && rec.bestDurationSec ? Math.max(1, Math.round(rec.bestDurationSec)) : 0;
      const bestTimeText =
        bestSec >= 60
          ? `${Math.floor(bestSec / 60)}分${String(bestSec % 60).padStart(2, '0')}秒`
          : `${bestSec}秒`;
      const isPainting = lvl.category === 'painting' || lvl.category === 'oil';
      return {
        id: lvl.id,
        order: lvl.order,
        orderText: String(lvl.order).padStart(3, '0'),
        title: lvl.name || lvl.id,
        subtitleShort: (lvl.era || '').slice(0, 10),
        pieceCount: lvl.fragmentCount || 12,
        kind: isPainting ? 'painting' : 'ceramic',
        displayThumb: catalogManager.getThumbUrl(lvl),
        cacheStatus,
        cacheLabel,
        cleared,
        bestStars,
        bestTimeText,
        starsText: bestStars > 0 ? '★'.repeat(bestStars) + '☆'.repeat(Math.max(0, 3 - bestStars)) : '',
      };
    });

    this.setData({
      visibleLevels: slice,
      filteredCount: this._filteredLevels.length,
      hasMore: slice.length < this._filteredLevels.length,
    });
  },

  onSelectStage(e) {
    audio.playClick();
    const stage = Number(e.currentTarget.dataset.stage || 0);
    this.setData({ activeStage: stage }, () => this.applyFilter(true));
  },

  onSearchInput(e) {
    this.setData({ searchKeyword: e.detail.value || '' }, () => this.applyFilter(true));
  },

  onJumpInput(e) {
    this.setData({ jumpOrder: e.detail.value || '' });
  },

  onJumpLevel() {
    const num = Number.parseInt(this.data.jumpOrder, 10);
    if (!Number.isFinite(num) || num < 1) {
      wx.showToast({ title: '请输入关卡序号', icon: 'none' });
      return;
    }
    const target = catalogManager.getAllLevels().find((l) => l.order === num);
    if (!target) {
      wx.showToast({ title: `当前目录未包含第 ${num} 关`, icon: 'none' });
      return;
    }
    audio.playClick();
    wx.navigateTo({ url: `/pages/play/play?id=${encodeURIComponent(target.id)}` });
  },

  onLoadMore() {
    this._displayLimit += PAGE_SIZE;
    this.applyFilter(false);
  },

  onOpenLevel(e) {
    audio.playClick();
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/play/play?id=${encodeURIComponent(id)}` });
  },

  openGallery() {
    audio.playClick();
    wx.navigateTo({ url: '/pages/gallery/gallery' });
  },

  async checkIncrementalUpdate() {
    if (this.data.syncing) return;
    audio.playClick();
    this.setData({ syncing: true });
    wx.showLoading({ title: '核对动态版本…', mask: false });

    const res = await catalogManager.syncCatalog();
    wx.hideLoading();
    this.setData({ syncing: false });
    this.refreshState();

    if (res.offline) {
      wx.showToast({ title: '离线模式，使用本地馆藏', icon: 'none' });
    } else if (res.upToDate) {
      wx.showToast({ title: `已是最新 v${res.catalogVersion}`, icon: 'success' });
    } else {
      wx.showToast({
        title: `增量更新 ${res.downloadedPackCount} 包成功`,
        icon: 'success',
      });
    }
  },

  openSettings() {
    audio.playClick();
    const cfg = storage.loadConfig();
    this.setData({
      showSettings: true,
      config: cfg,
      cdnInput: cfg.cdn_base_url || '',
    });
  },

  closeSettings() {
    this.setData({ showSettings: false });
  },

  noop() {},

  onSelectTable(e) {
    audio.playClick();
    const id = e.currentTarget.dataset.id;
    const next = storage.saveConfig({ table_material: id });
    this.setData({ config: next });
  },

  onToggleRotation(e) {
    const next = storage.saveConfig({ allow_rotation: !!e.detail.value });
    this.setData({ config: next });
  },

  onAdjustHintCd(e) {
    const delta = Number(e.currentTarget.dataset.delta || 0);
    const cur = this.data.config.hint_cooldown_seconds || 30;
    const next = storage.saveConfig({
      hint_cooldown_seconds: Math.max(5, Math.min(180, cur + delta)),
    });
    this.setData({ config: next });
  },

  onToggleSound(e) {
    const val = !!e.detail.value;
    const next = storage.saveConfig({ sound_enabled: val, haptics_enabled: val });
    this.setData({ config: next });
  },

  onSelectDownloadMode(e) {
    audio.playClick();
    const mode = e.currentTarget.dataset.mode === 'single' ? 'single' : 'zip';
    const next = storage.saveConfig({ cdn_download_mode: mode });
    this.setData({ config: next });
    wx.showToast({
      title: mode === 'zip' ? '已切换：按需分包压缩包模式' : '已切换：单关按需缓存模式',
      icon: 'none',
    });
  },

  onCdnInput(e) {
    this.setData({ cdnInput: e.detail.value || '' });
  },

  onSaveCdn() {
    const url = (this.data.cdnInput || '').trim().replace(/\/+$/, '');
    if (!url) return;
    const next = storage.saveConfig({ cdn_base_url: url });
    this.setData({ config: next });
    wx.showToast({ title: 'CDN 地址已更新', icon: 'success' });
  },

  onClearImageCache() {
    const removed = catalogManager.clearImageCache();
    this.applyFilter(false);
    wx.showToast({ title: `已清理 ${removed} 个缓存文件`, icon: 'none' });
  },
});
