const catalogManager = require('../../utils/catalogManager');
const storage = require('../../utils/storage');
const audio = require('../../utils/audio');

const PAGE_SIZE = 40;

Page({
  data: {
    statusBarHeight: 24,
    navBarHeight: 44,
    safeBottom: 0,
    clearedCount: 0,
    totalLevels: 20,
    onlyCleared: false,
    keyword: '',
    visibleItems: [],
    hasMore: false,
    activeItem: null,
    activeImageSrc: '',
    zoomPct: 100,
    zoomScale: 1,
  },

  _allDecorated: [],
  _limit: PAGE_SIZE,

  onLoad(query) {
    const app = getApp();
    this.setData({
      statusBarHeight: app.globalData.statusBarHeight || 24,
      navBarHeight: app.globalData.navBarHeight || 44,
      safeBottom: app.globalData.safeBottom || 0,
    });
    this.reloadList(query && query.focus ? decodeURIComponent(query.focus) : '');
  },

  reloadList(focusId = '') {
    const all = catalogManager.getAllLevels();
    const gMap = storage.loadGalleryMap();
    const decorated = all.map((lvl) => {
      const rec = gMap[lvl.id];
      const unlocked = !!rec;
      const bestStars = rec ? rec.bestStars || 1 : 0;
      const isPainting = lvl.category === 'painting' || lvl.category === 'oil';
      return {
        ...lvl,
        title: lvl.name || lvl.id,
        subtitle: lvl.era || '',
        pieceCount: lvl.fragmentCount || 12,
        kind: isPainting ? 'painting' : 'ceramic',
        orderText: String(lvl.order).padStart(3, '0'),
        unlocked,
        bestStars,
        starsText: bestStars > 0 ? '★'.repeat(bestStars) : '',
        thumb: catalogManager.getThumbUrl(lvl),
        description:
          lvl.description ||
          `${lvl.name || lvl.id}（${lvl.era || '传世馆藏'}），现收录于珍宝阁。`,
      };
    });

    decorated.sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
      return (a.order || 0) - (b.order || 0);
    });

    this._allDecorated = decorated;
    this.setData({
      clearedCount: Object.keys(gMap).length,
      totalLevels: all.length,
    });
    this.applyFilter(true);

    if (focusId) {
      const target = decorated.find((d) => d.id === focusId);
      if (target) this.openItemDetail(target);
    }
  },

  applyFilter(reset = true) {
    if (reset) this._limit = PAGE_SIZE;
    const kw = (this.data.keyword || '').trim().toLowerCase();
    const filtered = this._allDecorated.filter((item) => {
      if (this.data.onlyCleared && !item.unlocked) return false;
      if (!kw) return true;
      return `${item.order} ${item.title} ${item.subtitle || ''} ${item.description}`.toLowerCase().includes(kw);
    });

    this.setData({
      visibleItems: filtered.slice(0, this._limit),
      hasMore: filtered.length > this._limit,
    });
  },

  onToggleOnlyCleared() {
    audio.playClick();
    this.setData({ onlyCleared: !this.data.onlyCleared }, () => this.applyFilter(true));
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value || '' }, () => this.applyFilter(true));
  },

  onLoadMore() {
    this._limit += PAGE_SIZE;
    this.applyFilter(false);
  },

  onInspect(e) {
    audio.playClick();
    const id = e.currentTarget.dataset.id;
    const item = this._allDecorated.find((d) => d.id === id);
    if (item) this.openItemDetail(item);
  },

  async openItemDetail(item) {
    this.setData({
      activeItem: item,
      activeImageSrc: item.thumb,
      zoomPct: 100,
      zoomScale: 1,
    });
    try {
      const res = await catalogManager.ensureLevelImage(item);
      if (this.data.activeItem && this.data.activeItem.id === item.id) {
        this.setData({ activeImageSrc: res.localPath });
      }
    } catch {
      // 离线查看时保持缩略图展示
    }
  },

  onZoomChange(e) {
    const pct = Number(e.detail.value || 100);
    this.setData({
      zoomPct: pct,
      zoomScale: Number((pct / 100).toFixed(2)),
    });
  },

  onCloseDetail() {
    this.setData({ activeItem: null });
  },

  onPlayActive() {
    if (!this.data.activeItem) return;
    const id = this.data.activeItem.id;
    audio.playClick();
    wx.navigateTo({ url: `/pages/play/play?id=${encodeURIComponent(id)}` });
  },

  noop() {},

  onBack() {
    audio.playClick();
    wx.navigateBack({
      fail() {
        wx.redirectTo({ url: '/pages/home/home' });
      },
    });
  },
});
