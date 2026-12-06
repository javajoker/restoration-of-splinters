const catalogManager = require('../../utils/catalogManager');
const storage = require('../../utils/storage');
const audio = require('../../utils/audio');
const taxonomy = require('../../utils/galleryTaxonomy');

const PAGE_SIZE = 40;
const LANE_PREVIEW_LIMIT = 12;

/**
 * 仅保留 WXML 卡片渲染所需的轻量字段，避免把整关几何轮廓数据塞进 setData
 */
function toCardViewModel(item) {
  return {
    id: item.id,
    order: item.order,
    orderText: item.orderText,
    title: item.title,
    subtitle: item.subtitle,
    pieceCount: item.pieceCount,
    kind: item.kind,
    unlocked: item.unlocked,
    starsText: item.starsText,
    thumb: item.thumb,
    yearLabel: item.yearLabel,
    disciplineId: item.disciplineId,
    disciplineShort: item.disciplineShort,
    epochTitle: item.epochTitle,
  };
}

Page({
  data: {
    statusBarHeight: 24,
    navBarHeight: 44,
    safeBottom: 0,
    clearedCount: 0,
    totalLevels: 20,

    // 视图与分类状态
    viewMode: 'timeline', // 'timeline' 纵向时间轴×横向品类 | 'grid' 经典网格
    categories: [],
    activeCategory: 'all',
    activeCategoryMeta: taxonomy.GALLERY_CATEGORIES[0],
    activeClearedCount: 0,
    activeTotalCount: 0,
    activeProgressPct: 0,
    activeEpochId: '',
    scrollIntoEpoch: '',

    onlyCleared: false,
    keyword: '',

    // 渲染数据
    timelineSections: [],
    visibleItems: [],
    hasMore: false,

    // 全屏赏鉴态
    activeItem: null,
    activeImageSrc: '',
    zoomPct: 100,
    zoomScale: 1,
    isZoomFullscreen: false,
  },

  _allDecorated: [],
  _itemById: {},
  _limit: PAGE_SIZE,
  _expandedLanes: {},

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
    const byId = {};

    const decorated = all.map((lvl) => {
      const rec = gMap[lvl.id];
      const unlocked = !!rec;
      const bestStars = rec ? rec.bestStars || 1 : 0;
      const isPainting = lvl.category === 'painting' || lvl.category === 'oil';
      const enriched = taxonomy.enrichArtifactForGallery({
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
      });
      byId[enriched.id] = enriched;
      return enriched;
    });

    this._allDecorated = decorated;
    this._itemById = byId;

    const categoryStats = taxonomy.buildCategoryStats(decorated);
    this.setData({
      clearedCount: Object.keys(gMap).length,
      totalLevels: all.length,
      categories: categoryStats,
    });
    this.applyFilter(true);

    if (focusId) {
      const target = byId[focusId];
      if (target && target.unlocked) this.openItemDetail(target);
    }
  },

  applyFilter(reset = true) {
    if (reset) {
      this._limit = PAGE_SIZE;
    }

    const activeCat = this.data.activeCategory || 'all';
    const catStats = this.data.categories.find((c) => c.id === activeCat);
    const activeClearedCount = catStats ? catStats.clearedCount : this.data.clearedCount;
    const activeTotalCount = catStats ? catStats.totalCount : this.data.totalLevels;
    const activeProgressPct =
      activeTotalCount > 0 ? Math.round((activeClearedCount / activeTotalCount) * 100) : 0;

    const res = taxonomy.buildNarrativeTimeline(this._allDecorated, {
      activeCategory: activeCat,
      onlyCleared: this.data.onlyCleared,
      keyword: this.data.keyword,
      expandedLanes: this._expandedLanes,
      lanePreviewLimit: activeCat === 'all' ? LANE_PREVIEW_LIMIT : 20,
    });

    const timelineSections = res.sections.map((sec) => ({
      ...sec,
      lanes: sec.lanes.map((lane) => ({
        ...lane,
        items: lane.items.map(toCardViewModel),
      })),
    }));

    const gridSorted = res.filteredItems.slice().sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
      if (a.year !== b.year) return a.year - b.year;
      return (a.order || 0) - (b.order || 0);
    });

    const firstEpochId = timelineSections.length > 0 ? timelineSections[0].id : '';
    const keepEpoch = timelineSections.some((s) => s.id === this.data.activeEpochId)
      ? this.data.activeEpochId
      : firstEpochId;

    this.setData({
      activeCategoryMeta: res.activeCategoryMeta,
      activeClearedCount,
      activeTotalCount,
      activeProgressPct,
      activeEpochId: keepEpoch,
      timelineSections,
      visibleItems: gridSorted.slice(0, this._limit).map(toCardViewModel),
      hasMore: gridSorted.length > this._limit,
    });
  },

  onSelectCategory(e) {
    const id = e.currentTarget.dataset.id || 'all';
    if (id === this.data.activeCategory) return;
    audio.playClick();
    this._expandedLanes = {};
    this.setData(
      {
        activeCategory: id,
        scrollIntoEpoch: '',
      },
      () => this.applyFilter(true)
    );
  },

  onSwitchViewMode(e) {
    const mode = e.currentTarget.dataset.mode === 'grid' ? 'grid' : 'timeline';
    if (mode === this.data.viewMode) return;
    audio.playClick();
    this.setData({ viewMode: mode, scrollIntoEpoch: '' });
  },

  onJumpEpoch(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    audio.playClick();
    this.setData({
      activeEpochId: id,
      scrollIntoEpoch: `epoch-${id}`,
    });
  },

  onExpandLane(e) {
    const laneKey = e.currentTarget.dataset.lanekey;
    if (!laneKey) return;
    audio.playClick();
    this._expandedLanes[laneKey] = true;
    this.applyFilter(false);
  },

  onToggleOnlyCleared() {
    audio.playClick();
    this.setData({ onlyCleared: !this.data.onlyCleared }, () => this.applyFilter(true));
  },

  onSearch(e) {
    this.setData({ keyword: e.detail.value || '' }, () => this.applyFilter(true));
  },

  onResetFilters() {
    audio.playClick();
    this._expandedLanes = {};
    this.setData(
      {
        activeCategory: 'all',
        onlyCleared: false,
        keyword: '',
        scrollIntoEpoch: '',
      },
      () => this.applyFilter(true)
    );
  },

  onLoadMore() {
    this._limit += PAGE_SIZE;
    this.applyFilter(false);
  },

  onInspect(e) {
    audio.playClick();
    const id = e.currentTarget.dataset.id;
    const item = this._itemById[id];
    if (!item) return;

    // 未通关修复的藏品不可查看细节，明确提示先前往修复
    if (!item.unlocked) {
      wx.showModal({
        title: '尚未修复此珍藏',
        content: `No.${item.orderText}（${item.epochTitle} · ${item.disciplineName}）尚未通关修复，暂无法查看高清细节与馆藏赏析。请先前往修复台完成拼合复原！`,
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
      activeItem: {
        id: item.id,
        orderText: item.orderText,
        pieceCount: item.pieceCount,
        starsText: item.starsText,
        title: item.title,
        subtitle: item.subtitle,
        description: item.description,
        epochAct: item.epochAct,
        epochTitle: item.epochTitle,
        disciplineName: item.disciplineName,
        yearLabel: item.yearLabel,
      },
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
