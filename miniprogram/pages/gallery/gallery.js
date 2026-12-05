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
    isZoomFullscreen: false,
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

  onShow() {
    if (this._allDecorated.length > 0) {
      this.reloadList('');
    }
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
      if (target && target.unlocked) this.openItemDetail(target);
    }
  },

  applyFilter(reset = true) {
    if (reset) this._limit = PAGE_SIZE;
    const kw = (this.data.keyword || '').trim().toLowerCase();
    const filtered = this._allDecorated.filter((item) => {
      if (this.data.onlyCleared && !item.unlocked) return false;
      if (!kw) return true;
      if (!item.unlocked) {
        return `${item.order} ${item.orderText}`.includes(kw);
      }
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
    if (!item) return;

    // 未通关修复的藏品不可查看细节，明确提示先前往修复
    if (!item.unlocked) {
      wx.showModal({
        title: '尚未修复此珍藏',
        content: `No.${item.orderText} 藏品尚未通关修复，暂无法查看高清细节与馆藏赏析。请先前往修复台完成拼合复原！`,
        confirmText: '前往修复',
        cancelText: '暂不',
        confirmColor: '#c99b2e',
        success(res) {
          if (res.confirm) {
            wx.navigateTo({
              url: `/pages/play/play?id=${encodeURIComponent(item.id)}`,
            });
          }
        },
      });
      return;
    }

    this.openItemDetail(item);
  },

  async openItemDetail(item) {
    this.setData({
      activeItem: item,
      activeImageSrc: item.thumb,
      zoomPct: 100,
      zoomScale: 1,
      isZoomFullscreen: false,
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
    const pct = Math.max(100, Math.min(300, Number(e.detail.value || 100)));
    const scale = Number((pct / 100).toFixed(2));
    this.setData({
      zoomPct: pct,
      zoomScale: scale,
      isZoomFullscreen: pct > 105,
    });
  },

  onQuickZoom(e) {
    audio.playClick();
    const pct = Number(e.currentTarget.dataset.pct || 100);
    const scale = Number((pct / 100).toFixed(2));
    this.setData({
      zoomPct: pct,
      zoomScale: scale,
      isZoomFullscreen: pct > 105,
    });
  },

  onEnterFullscreenZoom() {
    audio.playClick();
    this.setData({
      zoomPct: 200,
      zoomScale: 2,
      isZoomFullscreen: true,
    });
  },

  onResetZoom() {
    audio.playClick();
    this.setData({
      zoomPct: 100,
      zoomScale: 1,
      isZoomFullscreen: false,
    });
  },

  onPinchScale(e) {
    const rawScale = Number(e.detail && e.detail.scale ? e.detail.scale : 1);
    const clamped = Math.max(1, Math.min(3, rawScale));
    const pct = Math.round(clamped * 100);
    const isZoomFs = pct > 105;
    if (Math.abs(pct - this.data.zoomPct) >= 4 || isZoomFs !== this.data.isZoomFullscreen) {
      this.setData({
        zoomPct: pct,
        isZoomFullscreen: isZoomFs,
      });
    }
  },

  onToggleImmersive() {
    if (this.data.isZoomFullscreen) {
      // 全屏缩放时轻点恢复信息卡或复位
      this.setData({
        zoomPct: 100,
        zoomScale: 1,
        isZoomFullscreen: false,
      });
    } else {
      this.setData({
        isZoomFullscreen: true,
      });
    }
  },

  onCloseDetail() {
    this.setData({
      activeItem: null,
      zoomPct: 100,
      zoomScale: 1,
      isZoomFullscreen: false,
    });
  },

  onPlayActive() {
    if (!this.data.activeItem) return;
    const id = this.data.activeItem.id;
    audio.playClick();
    wx.navigateTo({ url: `/pages/play/play?id=${encodeURIComponent(id)}` });
  },

  onBack() {
    audio.playClick();
    wx.navigateBack({
      fail() {
        wx.redirectTo({ url: '/pages/home/home' });
      },
    });
  },
});
