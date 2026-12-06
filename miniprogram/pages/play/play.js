const core = require('../../lib/core-bundle');
const catalogManager = require('../../utils/catalogManager');
const storage = require('../../utils/storage');
const audio = require('../../utils/audio');

const ACCIDENT_SCENARIOS = [
  {
    id: 'cat-push',
    bgPath: '/assets/accidents/bg-study-cabinet.jpg',
    actorPath: '/assets/accidents/mischievous-cat.png',
    caption: '坏猫悄悄跳上多宝格，一爪把馆藏珍宝推下了案台！',
    shelfRatioY: 0.6,
  },
  {
    id: 'dog-chase',
    bgPath: '/assets/accidents/bg-living-console.jpg',
    actorPath: '/assets/accidents/dog-chase.png',
    caption: '顽皮小柴犬追逐打闹冲过玄关，撞翻了案头器物！',
    shelfRatioY: 0.62,
  },
  {
    id: 'toddler-poke',
    bgPath: '/assets/accidents/bg-nursery-shelf.jpg',
    actorPath: '/assets/accidents/curious-toddler.png',
    caption: '好奇的小宝宝踮脚攀高轻戳一下，器物应声跌落！',
    shelfRatioY: 0.6,
  },
  {
    id: 'tom-jerry-chase',
    bgPath: '/assets/accidents/bg-kitchen-dresser.jpg',
    actorPath: '/assets/accidents/mouse-dash.png',
    caption: '猫鼠大作战一路狂飙掀翻柜面，珍宝飞落地面！',
    shelfRatioY: 0.61,
  },
];

function resolveCssColor(val, fallback) {
  if (typeof val === 'string' && val.trim()) {
    return val.trim();
  }
  if (typeof val === 'number' && Number.isFinite(val)) {
    return `#${Math.max(0, Math.floor(val)).toString(16).padStart(6, '0')}`;
  }
  return fallback;
}

Page({
  data: {
    statusBarHeight: 24,
    safeBottom: 0,
    orderText: '001',
    levelTitle: '',
    levelSubtitle: '',
    levelDescription: '',
    pieceCount: 12,
    mergedCount: 0,
    totalMerges: 11,
    phase: 'loading',
    accidentCaption: '',
    loading: true,
    loadPercent: 0,
    loadStatusText: '准备加载关卡资源…',
    loadMetaText: '',
    loadSourceTag: 'bundled',
    loadSourceLabel: '内置',
    loadError: '',
    hintCd: 0,
    tidyCd: 0,
    starsText: '★★★',
    durationText: '00:00',
    hasNextLevel: false,
    nextLevelLabel: '下一件珍藏 →',
    canvasStyle: '',
  },

  _level: null,
  _nextLevelTarget: null,
  _config: null,
  _tablePreset: null,
  _canvas: null,
  _ctx: null,
  _dpr: 2,
  _w: 375,
  _h: 520,
  _canvasLeft: 0,
  _canvasTop: 0,
  _rafId: null,
  _lastTs: 0,
  _destroyed: false,

  _artworkImg: null,
  _introBgImg: null,
  _introActorImg: null,
  _scenario: null,
  _introElapsed: 0,

  _artW: 260,
  _artH: 260,
  _originX: 50,
  _originY: 160,
  _safeBounds: { minX: 16, minY: 96, maxX: 359, maxY: 560 },

  _manager: null,
  _velocities: [],
  _tidyAnims: [],
  _hintAssistant: null,
  _tidyCdTracker: null,
  _hintFlash: null,
  _hintCount: 0,
  _startPlayTs: 0,
  _completeAlpha: 0,

  _dragGroupId: null,
  _dragLastX: 0,
  _dragLastY: 0,
  _touchDownX: 0,
  _touchDownY: 0,
  _touchDownTs: 0,
  _dragMoved: false,
  _activeProximity: 0,

  _cdInterval: null,

  onLoad(query) {
    const app = getApp();
    this.setData({
      statusBarHeight: app.globalData.statusBarHeight || 24,
      safeBottom: app.globalData.safeBottom || 0,
    });

    const id = query && query.id ? decodeURIComponent(query.id) : '';
    const all = catalogManager.getAllLevels();
    const level = catalogManager.getLevelById(id) || all[0];
    if (!level) {
      wx.showToast({ title: '关卡不存在', icon: 'none' });
      wx.navigateBack();
      return;
    }

    this._level = level;
    const userCfg = storage.loadConfig();
    const lvlOverride = level.configOverride || {};
    this._config = core.resolveGameConfig(lvlOverride, {
      ...userCfg,
      halo_expand_range:
        userCfg.halo_expand_range !== core.DEFAULT_GAME_CONFIG.halo_expand_range
          ? userCfg.halo_expand_range
          : lvlOverride.halo_expand_range !== undefined
          ? lvlOverride.halo_expand_range
          : userCfg.halo_expand_range,
      snap_overlap_threshold:
        userCfg.snap_overlap_threshold !== core.DEFAULT_GAME_CONFIG.snap_overlap_threshold
          ? userCfg.snap_overlap_threshold
          : lvlOverride.snap_overlap_threshold !== undefined
          ? lvlOverride.snap_overlap_threshold
          : userCfg.snap_overlap_threshold,
    });
    this._tablePreset = core.getTablePreset(this._config.table_material);
    this._hintAssistant = new core.HintAssistant(this._config.hint_cooldown_seconds);
    this._tidyCdTracker = new core.CooldownTracker(this._config.tidy_cooldown_seconds);

    const cacheStatus = catalogManager.getLevelCacheStatus(level);
    const cacheLabel =
      cacheStatus === 'bundled' ? '主包内置' : cacheStatus === 'cached' ? '本地缓存' : 'CDN 增量';
    const fragCount = level.fragmentCount || 12;

    this.setData({
      orderText: String(level.order).padStart(3, '0'),
      levelTitle: level.name || level.id,
      levelSubtitle: level.era || '',
      levelDescription:
        level.description ||
        `${level.name || level.id}（${level.era || '传世馆藏'}），现已完整重现馆藏风貌。`,
      pieceCount: fragCount,
      totalMerges: Math.max(1, fragCount - 1),
      loadSourceTag: cacheStatus,
      loadSourceLabel: cacheLabel,
      hasNextLevel: all.length > 1,
      nextLevelLabel: this._config.random_next_level !== false ? '随机下一关 →' : '下一件珍藏 →',
    });

    this.initCanvasAndLoad();
  },

  onUnload() {
    this._destroyed = true;
    this.stopLoop();
    if (this._cdInterval) {
      clearInterval(this._cdInterval);
      this._cdInterval = null;
    }
    this.autosaveProgress();
  },

  initCanvasAndLoad() {
    const query = wx.createSelectorQuery();
    query.select('#canvasHost').boundingClientRect();
    query.select('#gameCanvas').fields({ node: true, size: true });
    query.exec((res) => {
      if (this._destroyed || !res || !res[1] || !res[1].node) return;
      const hostRect = res[0] || {};
      const canvas = res[1].node;
      const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
      const dpr = Math.min(2, win.pixelRatio || 2);
      const w = Math.max(200, Math.round(hostRect.width || res[1].width || win.windowWidth || 375));
      const h = Math.max(240, Math.round(hostRect.height || res[1].height || (win.windowHeight || 667) - 160));

      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      ctx.setTransform ? ctx.setTransform(dpr, 0, 0, dpr, 0, 0) : ctx.scale(dpr, dpr);

      this._canvas = canvas;
      this._ctx = ctx;
      this._dpr = dpr;
      this._w = w;
      this._h = h;
      this._canvasLeft = hostRect.left || 0;
      this._canvasTop = hostRect.top || 0;
      this._safeBounds = {
        minX: 14,
        minY: 14,
        maxX: w - 14,
        maxY: h - 14,
      };

      this.setData({ canvasStyle: `width: ${w}px; height: ${h}px;` });
      this.loadLevelAssets();
    });
  },

  syncCanvasSize() {
    if (this._destroyed || !this._canvas) return;
    const query = wx.createSelectorQuery();
    query.select('#canvasHost').boundingClientRect();
    query.exec((res) => {
      if (this._destroyed || !this._canvas || !res || !res[0]) return;
      const rect = res[0];
      const w = Math.max(200, Math.round(rect.width || this._w));
      const h = Math.max(180, Math.round(rect.height || this._h));
      this._canvasLeft = rect.left || 0;
      this._canvasTop = rect.top || 0;
      if (w === this._w && h === this._h) return;
      this._w = w;
      this._h = h;
      this._canvas.width = Math.round(w * this._dpr);
      this._canvas.height = Math.round(h * this._dpr);
      if (this._ctx.setTransform) {
        this._ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
      } else {
        this._ctx.scale(this._dpr, this._dpr);
      }
      this._safeBounds = {
        minX: 14,
        minY: 14,
        maxX: w - 14,
        maxY: h - 14,
      };
      this.setData({ canvasStyle: `width: ${w}px; height: ${h}px;` });
    });
  },

  loadCanvasImage(src) {
    return new Promise((resolve, reject) => {
      if (!this._canvas) {
        reject(new Error('Canvas 未初始化'));
        return;
      }

      // 主包静态路径（如 /assets/accidents/... 或 assets/bundled/...）先镜像至 USER_DATA_PATH，
      // 彻底解决安卓微信真机在无 CDN / 离线模式下 Canvas 2D 无法直接加载主包路径的问题
      let resolvedSrc = src;
      if (
        typeof src === 'string' &&
        (src.startsWith('/assets/') || src.startsWith('assets/'))
      ) {
        resolvedSrc = catalogManager.resolvePackageAssetToUserPath(src);
      }

      const tryLoadSrc = (candidateSrc, onFail) => {
        const img = this._canvas.createImage();
        img.onload = () => resolve(img);
        img.onerror = onFail;
        img.src = candidateSrc;
      };

      const fallbackToBase64 = () => {
        try {
          const fs = wx.getFileSystemManager();
          const readTargets = [resolvedSrc];
          if (typeof src === 'string' && src !== resolvedSrc) {
            readTargets.push(src.replace(/^\/+/, ''));
          }
          for (const target of readTargets) {
            try {
              const b64 = fs.readFileSync(target, 'base64');
              if (b64) {
                const lowerTarget = target.toLowerCase();
                const mime =
                  lowerTarget.endsWith('.jpg') || lowerTarget.endsWith('.jpeg')
                    ? 'image/jpeg'
                    : 'image/png';
                tryLoadSrc(`data:${mime};base64,${b64}`, () =>
                  reject(new Error(`图片解码失败: ${src}`))
                );
                return;
              }
            } catch {
              // continue
            }
          }
          reject(new Error(`图片解码失败: ${src}`));
        } catch {
          reject(new Error(`图片解码失败: ${src}`));
        }
      };

      tryLoadSrc(resolvedSrc, () => {
        // 二级兜底：尝试 wx.getImageInfo 解析真机本地路径，再失败则走 base64
        if (typeof wx.getImageInfo === 'function') {
          wx.getImageInfo({
            src: typeof src === 'string' && src.startsWith('assets/') ? `/${src}` : src,
            success(info) {
              if (info && info.path && info.path !== resolvedSrc) {
                tryLoadSrc(info.path, fallbackToBase64);
              } else {
                fallbackToBase64();
              }
            },
            fail: fallbackToBase64,
          });
        } else {
          fallbackToBase64();
        }
      });
    });
  },

  async loadLevelAssets() {
    this.setData({
      loading: true,
      loadPercent: 5,
      loadStatusText: '正在检查本地与 CDN 资源版本…',
      loadMetaText: `分包 ${this._level.packId || 'pack-001-020'} · 资源版本 v${this._level.assetVersion || '1.0.0'}`,
      loadError: '',
    });

    try {
      const assetRes = await catalogManager.ensureLevelImage(this._level, (p) => {
        if (this._destroyed) return;
        const meta =
          p.totalKB > 0
            ? `已传输 ${p.downloadedKB} KB / ${p.totalKB} KB · v${this._level.assetVersion || '1.1.0'}`
            : `资源版本 v${this._level.assetVersion || '1.0.0'}`;
        this.setData({
          loadPercent: p.percent,
          loadStatusText: p.label,
          loadMetaText: meta,
        });
      });

      if (this._destroyed) return;
      this.setData({
        loadPercent: 98,
        loadStatusText: '正在解码高清纹理并构建断裂几何…',
      });

      const artworkImg = await this.loadCanvasImage(assetRes.localPath);
      if (this._destroyed) return;
      this._artworkImg = artworkImg;

      const scenIdx = Math.floor(Math.random() * ACCIDENT_SCENARIOS.length);
      const scenario = ACCIDENT_SCENARIOS[scenIdx];
      this._scenario = scenario;

      const [bgImg, actorImg] = await Promise.all([
        this.loadCanvasImage(scenario.bgPath).catch(() => null),
        this.loadCanvasImage(scenario.actorPath).catch(() => null),
      ]);
      if (this._destroyed) return;
      this._introBgImg = bgImg;
      this._introActorImg = actorImg;

      this.buildPuzzleGeometry();

      this.setData({
        loadPercent: 100,
        loading: false,
        accidentCaption: scenario.caption,
      });

      const saved = storage.loadProgress(this._level.id);
      if (saved && Array.isArray(saved.groups) && saved.groups.length > 1) {
        this._manager.restoreGroups(saved.groups, saved.mergedEdgeKeys || []);
        this._hintCount = saved.hintCount || 0;
        this._startPlayTs = Date.now() - (saved.elapsedMs || 0);
        this.setData({
          phase: 'playing',
          mergedCount: this._manager.mergedCount,
          totalMerges: this._manager.totalMergesRequired,
        });
      } else {
        this._introElapsed = 0;
        this.setData({ phase: 'intro' });
      }

      this.startCooldownTicker();
      this.startLoop();
    } catch (err) {
      if (this._destroyed) return;
      this.setData({
        loadError: err && err.message ? err.message : '加载关卡资源失败，请检查网络或 CDN 地址',
        loadStatusText: '加载中断',
      });
    }
  },

  onRetryLoad() {
    this.loadLevelAssets();
  },

  buildPuzzleGeometry() {
    const imgW = this._artworkImg.width || 600;
    const imgH = this._artworkImg.height || 600;
    const availW = this._safeBounds.maxX - this._safeBounds.minX;
    const availH = this._safeBounds.maxY - this._safeBounds.minY;
    const maxW = availW * 0.8;
    const maxH = availH * 0.62;
    const scale = Math.min(maxW / imgW, maxH / imgH);

    this._artW = Math.max(120, Math.round(imgW * scale));
    this._artH = Math.max(120, Math.round(imgH * scale));
    this._originX = Math.round((this._w - this._artW) * 0.5);
    this._originY = Math.round(this._safeBounds.minY + (availH - this._artH) * 0.42);

    const contour =
      this._level.contourPolygon && this._level.contourPolygon.length >= 3
        ? core.scaleNormalizedContour(this._level.contourPolygon, this._artW, this._artH)
        : core.rectBoundary(this._artW, this._artH);

    const shatter = core.generateVoronoiShatter({
      width: this._artW,
      height: this._artH,
      fragmentCount: this._level.fragmentCount || 12,
      seed: (this._level.order || 1) * 7919 + 202601,
      boundary: contour,
      haloExpandRange: this._config.halo_expand_range,
    });

    this._manager = new core.CompositeManager(shatter, this._config.halo_expand_range);
    this._hintAssistant = new core.HintAssistant(this._config.hint_cooldown_seconds);
    this._hintCount = 0;
    this._hintFlash = null;
    this._tidyAnims = [];
    this._completeAlpha = 0;

    this.setData({
      mergedCount: 0,
      totalMerges: this._manager.totalMergesRequired,
    });
  },

  triggerShatterAndScatter() {
    if (!this._manager) return;
    audio.playShatter();
    this._velocities = core.createScatterVelocities(
      this._manager,
      this._originX,
      this._originY,
      this._config.shatter_bounciness,
      this._tablePreset,
      this._config.allow_rotation,
      this._config.rotation_step_deg,
      (this._level.order || 1) * 131 + (Date.now() % 997),
      this._safeBounds
    );
    this._startPlayTs = Date.now();
    this.setData({ phase: 'scattering' });
  },

  onSkipIntro() {
    if (this.data.phase !== 'intro') return;
    this.triggerShatterAndScatter();
  },

  startCooldownTicker() {
    if (this._cdInterval) clearInterval(this._cdInterval);
    this._cdInterval = setInterval(() => {
      if (this._destroyed) return;
      const hRem = this._hintAssistant ? Math.ceil(this._hintAssistant.cooldown.remaining) : 0;
      const tRem = this._tidyCdTracker ? Math.ceil(this._tidyCdTracker.remaining) : 0;
      if (hRem !== this.data.hintCd || tRem !== this.data.tidyCd) {
        this.setData({ hintCd: hRem, tidyCd: tRem });
      }
    }, 250);
  },

  startLoop() {
    this.stopLoop();
    this._lastTs = Date.now();
    const tick = () => {
      if (this._destroyed || !this._canvas) return;
      const now = Date.now();
      const dtSec = Math.min(0.05, Math.max(0.001, (now - this._lastTs) / 1000));
      this._lastTs = now;
      this.update(dtSec, now);
      this.render(now);
      this._rafId = this._canvas.requestAnimationFrame(tick);
    };
    this._rafId = this._canvas.requestAnimationFrame(tick);
  },

  stopLoop() {
    if (this._rafId && this._canvas && this._canvas.cancelAnimationFrame) {
      this._canvas.cancelAnimationFrame(this._rafId);
    }
    this._rafId = null;
  },

  update(dtSec, now) {
    if (this._hintAssistant) this._hintAssistant.cooldown.tick(dtSec);
    if (this._tidyCdTracker) this._tidyCdTracker.tick(dtSec);

    if (this.data.phase === 'intro') {
      this._introElapsed += dtSec;
      if (this._introElapsed >= 2.25) {
        this.triggerShatterAndScatter();
      }
      return;
    }

    if (this.data.phase === 'scattering') {
      const settled = core.stepScatterPhysics(
        this._manager,
        this._velocities,
        dtSec,
        this._tablePreset,
        this._safeBounds,
        this._config.allow_rotation
      );
      if (settled) {
        this.setData({ phase: 'playing' });
        this.autosaveProgress();
      }
      return;
    }

    if (this._tidyAnims.length > 0) {
      const remain = [];
      for (const a of this._tidyAnims) {
        a.elapsed += dtSec;
        const u = Math.min(1, a.elapsed / a.duration);
        const ease = 1 - Math.pow(1 - u, 3);
        this._manager.setGroupTransform(
          a.groupId,
          a.fromTx + (a.toTx - a.fromTx) * ease,
          a.fromTy + (a.toTy - a.fromTy) * ease
        );
        if (u < 1) remain.push(a);
      }
      this._tidyAnims = remain;
    }

    if (this._hintFlash && now > this._hintFlash.expiresAt) {
      this._hintFlash = null;
    }

    if (this.data.phase === 'completed') {
      this._completeAlpha = Math.min(1, this._completeAlpha + dtSec * 2.2);
    }
  },

  render(now) {
    const ctx = this._ctx;
    if (!ctx) return;

    if (this.data.phase === 'intro') {
      this.renderIntroScene(ctx);
      return;
    }

    this.renderTableBackground(ctx);

    if (this.data.phase === 'completed') {
      this.renderCompletedArtwork(ctx, now);
      return;
    }

    if (!this._manager || !this._artworkImg) return;

    const groups = this._manager.getAllGroups().sort((a, b) => a.zIndex - b.zIndex);
    for (const g of groups) {
      const isDragging = g.groupId === this._dragGroupId;
      this.drawGroup(ctx, g, isDragging, now);
    }

    // 【金石观微】与 Web App 保持一致：仅高亮两块待拼合碎片对应的匹配断口边（流金辉光），不画整块虚线外框
    if (this._hintFlash && this._hintFlash.sharedEdges) {
      this.renderHintEdges(ctx, now);
    }
  },

  renderHintEdges(ctx, now) {
    const flash = this._hintFlash;
    if (!flash || !this._manager) return;
    const remainingSec = Math.max(0, (flash.expiresAt - now) / 1000);
    if (remainingSec <= 0) return;

    const gA = this._manager.getGroup(flash.groupAId);
    const gB = this._manager.getGroup(flash.groupBId);
    if (!gA || !gB) return;

    const pulse = 0.55 + 0.45 * Math.sin(now * 0.009);
    const fade = Math.min(1, remainingSec * 1.5);
    const alpha = pulse * fade;

    const drawForGroup = (g) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const traceSegments = () => {
        ctx.beginPath();
        for (const edge of flash.sharedEdges) {
          for (const s of edge.segments || []) {
            const p1 = core.transformPoint([s.ax, s.ay], g.tx, g.ty, g.rotationRad);
            const p2 = core.transformPoint([s.bx, s.by], g.tx, g.ty, g.rotationRad);
            ctx.moveTo(p1[0], p1[1]);
            ctx.lineTo(p2[0], p2[1]);
          }
        }
      };

      // 外层暖金柔和光晕（与 Web 端 9px #ffe48c 一致）
      traceSegments();
      ctx.strokeStyle = `rgba(255, 228, 140, ${(alpha * 0.42).toFixed(3)})`;
      ctx.lineWidth = 9;
      ctx.stroke();

      // 中层鎏金主线（在古宣素案浅底上同样清晰醒目）
      traceSegments();
      ctx.strokeStyle = `rgba(218, 168, 48, ${(alpha * 0.88).toFixed(3)})`;
      ctx.lineWidth = 4.2;
      ctx.stroke();

      // 内层高光亮白金芯（与 Web 端 #fff8dc 一致）
      traceSegments();
      ctx.strokeStyle = `rgba(255, 248, 220, ${(alpha * 0.96).toFixed(3)})`;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.restore();
    };

    drawForGroup(gA);
    drawForGroup(gB);
  },

  renderTableBackground(ctx) {
    const preset = this._tablePreset || core.getTablePreset('xuanpaper');
    const c1 = resolveCssColor(preset.baseColor, '#F5F0E3');
    const c2 = resolveCssColor(preset.vignetteColor, '#E5DCC6');
    const grad = ctx.createLinearGradient(0, 0, 0, Math.max(1, this._h));
    grad.addColorStop(0, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this._w, this._h);

    ctx.save();
    ctx.strokeStyle =
      preset.id === 'xuanpaper' ? 'rgba(138, 114, 78, 0.22)' : 'rgba(212, 175, 55, 0.16)';
    ctx.lineWidth = 1;
    const b = this._safeBounds;
    ctx.strokeRect(b.minX - 6, b.minY - 6, b.maxX - b.minX + 12, b.maxY - b.minY + 12);
    ctx.restore();
  },

  renderIntroScene(ctx) {
    const t = this._introElapsed;
    const scen = this._scenario || ACCIDENT_SCENARIOS[0];

    ctx.fillStyle = '#1a1511';
    ctx.fillRect(0, 0, this._w, this._h);

    if (this._introBgImg) {
      const iw = this._introBgImg.width || 450;
      const ih = this._introBgImg.height || 800;
      const coverScale = Math.max(this._w / iw, this._h / ih);
      const dw = iw * coverScale;
      const dh = ih * coverScale;
      const dx = (this._w - dw) * 0.5;
      const dy = (this._h - dh) * 0.5;
      ctx.drawImage(this._introBgImg, dx, dy, dw, dh);
    }

    const shelfY = this._h * (scen.shelfRatioY || 0.6);
    const artDispScale = 0.64;
    const aw = this._artW * artDispScale;
    const ah = this._artH * artDispScale;
    let ax = this._w * 0.4;
    let ay = shelfY - ah * 0.52;
    let aRot = 0;

    if (t >= 0.92 && t < 1.35) {
      const u = (t - 0.92) / 0.43;
      ax -= u * 34;
      aRot = -u * 0.42;
      ay += u * 10;
    } else if (t >= 1.35) {
      const u = Math.min(1, (t - 1.35) / 0.85);
      const p = u * u;
      ax -= 34 + u * 48;
      ay += 10 + p * (this._h * 0.46);
      aRot = -0.42 - u * 0.85;
    }

    if (this._artworkImg) {
      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(aRot);
      ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
      ctx.shadowBlur = 16;
      ctx.shadowOffsetY = 8;
      ctx.drawImage(this._artworkImg, -aw * 0.5, -ah * 0.5, aw, ah);
      ctx.restore();
    }

    if (this._introActorImg) {
      const actorTargetW = Math.min(220, this._w * 0.52);
      const actorRatio = (this._introActorImg.height || 300) / (this._introActorImg.width || 300);
      const actorH = actorTargetW * actorRatio;
      const enterU = Math.min(1, t / 0.92);
      const easeIn = 1 - Math.pow(1 - enterU, 3);
      const pushKick = t >= 0.92 && t <= 1.45 ? Math.sin(((t - 0.92) / 0.53) * Math.PI) * 24 : 0;
      const actorX = this._w * 1.05 - easeIn * (this._w * 0.36) - pushKick;
      const actorY = shelfY - actorH * 0.44;
      ctx.save();
      ctx.drawImage(
        this._introActorImg,
        actorX - actorTargetW * 0.5,
        actorY - actorH * 0.5,
        actorTargetW,
        actorH
      );
      ctx.restore();
    }

    if (t > 2.05) {
      const flash = Math.min(0.85, ((t - 2.05) / 0.2) * 0.85);
      ctx.fillStyle = `rgba(255, 246, 224, ${flash})`;
      ctx.fillRect(0, 0, this._w, this._h);
    }
  },

  drawGroup(ctx, group, isDragging, now) {
    ctx.save();
    ctx.translate(group.tx, group.ty);
    ctx.rotate(group.rotationRad);

    if (isDragging) {
      const pulse = 0.55 + 0.45 * Math.sin(now * 0.008);
      const near = this._activeProximity;
      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle =
        near > 0.35
          ? `rgba(232, 194, 86, ${(0.55 + 0.4 * pulse).toFixed(2)})`
          : 'rgba(180, 152, 96, 0.52)';
      for (const halo of group.localHaloPolygons || []) {
        if (!halo || halo.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(halo[0][0], halo[0][1]);
        for (let i = 1; i < halo.length; i++) {
          ctx.lineTo(halo[i][0], halo[i][1]);
        }
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const fid of group.fragmentIds) {
      const frag = this._manager.fragmentsById.get(fid);
      if (!frag || !frag.polygon || frag.polygon.length < 3) continue;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(frag.polygon[0][0], frag.polygon[0][1]);
      for (let i = 1; i < frag.polygon.length; i++) {
        ctx.lineTo(frag.polygon[i][0], frag.polygon[i][1]);
      }
      ctx.closePath();

      ctx.save();
      ctx.shadowColor = isDragging ? 'rgba(0, 0, 0, 0.42)' : 'rgba(0, 0, 0, 0.2)';
      ctx.shadowBlur = isDragging ? 14 : 5;
      ctx.shadowOffsetY = isDragging ? 7 : 2;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.01)';
      ctx.fill();
      ctx.restore();

      ctx.clip();
      ctx.drawImage(this._artworkImg, 0, 0, this._artW, this._artH);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(frag.polygon[0][0], frag.polygon[0][1]);
      for (let i = 1; i < frag.polygon.length; i++) {
        ctx.lineTo(frag.polygon[i][0], frag.polygon[i][1]);
      }
      ctx.closePath();
      ctx.strokeStyle =
        this._tablePreset && this._tablePreset.id === 'xuanpaper'
          ? 'rgba(116, 98, 76, 0.36)'
          : 'rgba(236, 212, 160, 0.32)';
      ctx.lineWidth = 0.85;
      ctx.stroke();
      ctx.restore();
    }

    const sealed = this._manager.getGroupSealedSegments(group.groupId);
    if (sealed.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(196, 152, 62, 0.72)';
      ctx.lineWidth = 0.95;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (const seg of sealed) {
        ctx.moveTo(seg.ax, seg.ay);
        ctx.lineTo(seg.bx, seg.by);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  },

  renderCompletedArtwork(ctx, now) {
    if (!this._artworkImg) return;
    const pad = 20;
    const availW = Math.max(120, this._w - pad * 2);
    const availH = Math.max(140, this._h - pad * 2);
    const scale = Math.min((availW * 0.86) / this._artW, (availH * 0.88) / this._artH, 1.2);
    const dw = this._artW * scale;
    const dh = this._artH * scale;
    const dx = (this._w - dw) * 0.5;
    const dy = (this._h - dh) * 0.5;

    ctx.save();
    const glow = ctx.createRadialGradient(
      this._w * 0.5,
      this._h * 0.5,
      16,
      this._w * 0.5,
      this._h * 0.5,
      Math.max(40, Math.max(dw, dh) * 0.72)
    );
    glow.addColorStop(0, `rgba(218, 180, 76, ${(0.24 * this._completeAlpha).toFixed(2)})`);
    glow.addColorStop(1, 'rgba(218, 180, 76, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, this._w, this._h);

    ctx.shadowColor = 'rgba(0, 0, 0, 0.34)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.drawImage(this._artworkImg, dx, dy, dw, dh);

    const sweep = ((now % 3200) / 3200) * (dw + 160) - 80;
    const sheen = ctx.createLinearGradient(dx + sweep - 40, dy, dx + sweep + 40, dy + dh);
    sheen.addColorStop(0, 'rgba(255, 248, 220, 0)');
    sheen.addColorStop(0.5, 'rgba(255, 248, 220, 0.14)');
    sheen.addColorStop(1, 'rgba(255, 248, 220, 0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(dx, dy, dw, dh);
    ctx.restore();
  },

  getTouchPoint(e) {
    const touch = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
    if (!touch) return null;
    if (typeof touch.x === 'number' && typeof touch.y === 'number') {
      return { x: touch.x, y: touch.y };
    }
    return {
      x: (touch.clientX || 0) - this._canvasLeft,
      y: (touch.clientY || 0) - this._canvasTop,
    };
  },

  onCanvasTouchStart(e) {
    if (this.data.phase === 'intro') {
      this.triggerShatterAndScatter();
      return;
    }
    if (this.data.phase !== 'playing' || !this._manager) return;

    const pt = this.getTouchPoint(e);
    if (!pt) return;

    const hit = this._manager.hitTest(pt.x, pt.y, 10);
    if (!hit) return;

    this._tidyAnims = [];
    this._manager.bringToFront(hit.groupId);
    this._dragGroupId = hit.groupId;
    this._dragLastX = pt.x;
    this._dragLastY = pt.y;
    this._touchDownX = pt.x;
    this._touchDownY = pt.y;
    this._touchDownTs = Date.now();
    this._dragMoved = false;
    this._activeProximity = 0;
  },

  onCanvasTouchMove(e) {
    if (this.data.phase !== 'playing' || this._dragGroupId === null || !this._manager) return;
    const pt = this.getTouchPoint(e);
    if (!pt) return;

    const dx = pt.x - this._dragLastX;
    const dy = pt.y - this._dragLastY;
    this._dragLastX = pt.x;
    this._dragLastY = pt.y;

    if (Math.hypot(pt.x - this._touchDownX, pt.y - this._touchDownY) > 6) {
      this._dragMoved = true;
    }

    this._manager.translateGroup(this._dragGroupId, dx, dy);
    core.clampGroupToSafeBounds(this._manager, this._dragGroupId, this._safeBounds);

    const evalRes = this._manager.evaluateSnap(this._dragGroupId, this.getSnapParams());
    this._activeProximity = evalRes.closestProximityScore || 0;
  },

  onCanvasTouchEnd() {
    if (this.data.phase !== 'playing' || this._dragGroupId === null || !this._manager) return;
    const gid = this._dragGroupId;
    this._dragGroupId = null;
    this._activeProximity = 0;

    const elapsedTap = Date.now() - this._touchDownTs;
    if (!this._dragMoved && elapsedTap < 260 && this._config.allow_rotation) {
      const stepRad = ((this._config.rotation_step_deg || 45) * Math.PI) / 180;
      this._manager.rotateGroupAroundCentroid(gid, stepRad);
      audio.playClick();
    }

    this.resolveSnapAndChain(gid);
  },

  getSnapParams() {
    return {
      haloExpandRange: this._config.halo_expand_range,
      snapOverlapThreshold: this._config.snap_overlap_threshold,
      allowRotation: this._config.allow_rotation,
      rotationSnapToleranceDeg: this._config.rotation_snap_tolerance_deg,
    };
  },

  resolveSnapAndChain(startGroupId) {
    const params = this.getSnapParams();
    let currentId = startGroupId;
    let chain = 0;

    while (chain < 12) {
      const evalRes = this._manager.evaluateSnap(currentId, params);
      if (!evalRes.bestSnap) break;
      const targetId = evalRes.bestSnap.targetGroupId;
      const merge = this._manager.mergeGroups(currentId, targetId);
      if (!merge) break;

      audio.playSnap(chain);
      currentId = merge.mergedGroup.groupId;
      core.clampGroupToSafeBounds(this._manager, currentId, this._safeBounds);
      chain++;

      if (merge.isCleared) {
        this.handleLevelComplete();
        return;
      }
    }

    if (chain > 0) {
      this._hintFlash = null;
      this.setData({ mergedCount: this._manager.mergedCount });
      this.autosaveProgress();
    }
  },

  handleLevelComplete() {
    const durationSec = Math.max(1, Math.round((Date.now() - (this._startPlayTs || Date.now())) / 1000));
    const rating = core.calculateStarRating({
      fragmentCount: this._manager.totalFragmentCount,
      elapsedSec: durationSec,
      hintUsedCount: this._hintCount,
      allowRotation: this._config.allow_rotation,
      customTarget3StarSec: this._level.targetTime3StarSec,
    });
    const stars = rating.stars;

    storage.clearProgress(this._level.id);
    storage.saveGalleryRecord({
      levelId: this._level.id,
      order: this._level.order,
      title: this._level.name || this._level.id,
      subtitle: this._level.era || '',
      description: this._level.description || '',
      pieceCount: this._manager.totalFragmentCount,
      stars,
      durationSec,
    });

    const min = String(Math.floor(durationSec / 60)).padStart(2, '0');
    const sec = String(durationSec % 60).padStart(2, '0');
    audio.playComplete();

    const nextTarget = this.selectNextLevel();
    this._nextLevelTarget = nextTarget;
    const isRandom = storage.loadConfig().random_next_level !== false;

    this.setData(
      {
        phase: 'completed',
        mergedCount: this._manager.totalMergesRequired,
        starsText: '★'.repeat(stars) + '☆'.repeat(Math.max(0, 3 - stars)),
        durationText: `${min}:${sec}`,
        hasNextLevel: !!nextTarget,
        nextLevelLabel: isRandom ? '随机下一关 →' : '下一件珍藏 →',
      },
      () => {
        setTimeout(() => this.syncCanvasSize(), 60);
      }
    );
  },

  selectNextLevel() {
    const all = catalogManager.getAllLevels();
    const gMap = storage.loadGalleryMap();
    const clearedIds = new Set(Object.keys(gMap));
    if (this._level && this._level.id) clearedIds.add(this._level.id);

    const cfg = storage.loadConfig();
    const candidates = all.map((lvl) => {
      const status = catalogManager.getLevelCacheStatus(lvl);
      return {
        ...lvl,
        offlineReady: status === 'bundled' || status === 'cached',
      };
    });

    return core.pickNextLevel({
      allLevels: candidates,
      currentId: this._level ? this._level.id : '',
      clearedIds,
      randomNextLevel: cfg.random_next_level !== false,
    });
  },

  autosaveProgress() {
    if (!this._manager || this.data.phase !== 'playing' || this._manager.isCleared) return;
    const groups = this._manager.getAllGroups().map((g) => ({
      groupId: g.groupId,
      fragmentIds: Array.from(g.fragmentIds),
      tx: g.tx,
      ty: g.ty,
      rotationRad: g.rotationRad,
      zIndex: g.zIndex,
    }));
    storage.saveProgress(this._level.id, {
      groups,
      mergedEdgeKeys: this._manager.getMergedEdgeKeys(),
      hintCount: this._hintCount,
      elapsedMs: Math.max(0, Date.now() - (this._startPlayTs || Date.now())),
    });
  },

  onTidy() {
    if (this.data.phase !== 'playing' || !this._manager || !this._tidyCdTracker) return;
    if (!this._tidyCdTracker.isReady) return;
    const plans = core.computeTidyLayoutPlan(this._manager, this._safeBounds, 0.4);
    if (plans.length === 0) return;

    this._tidyCdTracker.trigger();
    audio.playClick();
    this._tidyAnims = plans.map((p) => ({
      ...p,
      elapsed: 0,
      duration: 0.34,
    }));
    this.setData({ tidyCd: Math.ceil(this._tidyCdTracker.remaining) });
  },

  onHint() {
    if (this.data.phase !== 'playing' || !this._hintAssistant || !this._manager) return;
    const res = this._hintAssistant.triggerHint(this._manager, false);
    if (!res.triggered || !res.pair) {
      if (res.reason === 'cooldown') {
        wx.showToast({
          title: `金石观微冷却中 (${Math.ceil(this._hintAssistant.cooldown.remaining)}s)`,
          icon: 'none',
        });
      }
      return;
    }
    this._hintCount++;
    audio.playSnap(1);
    const { groupA, groupB, sharedEdges } = res.pair;
    this._manager.bringToFront(groupA.groupId);
    this._manager.bringToFront(groupB.groupId);
    this._hintFlash = {
      groupAId: groupA.groupId,
      groupBId: groupB.groupId,
      sharedEdges: sharedEdges || [],
      expiresAt: Date.now() + 3400,
    };
    this.setData({ hintCd: Math.ceil(this._hintAssistant.cooldown.remaining) });
  },

  onRestart() {
    if (!this._artworkImg) return;
    audio.playClick();
    storage.clearProgress(this._level.id);
    this.buildPuzzleGeometry();
    this._introElapsed = 0;
    this.setData({ phase: 'intro' });
  },

  onBack() {
    audio.playClick();
    wx.navigateBack({
      fail() {
        wx.redirectTo({ url: '/pages/home/home' });
      },
    });
  },

  onOpenGallery() {
    audio.playClick();
    wx.redirectTo({
      url: `/pages/gallery/gallery?focus=${encodeURIComponent(this._level.id)}`,
    });
  },

  onNextLevel() {
    audio.playClick();
    const next = this._nextLevelTarget || this.selectNextLevel();
    if (next) {
      wx.redirectTo({ url: `/pages/play/play?id=${encodeURIComponent(next.id)}` });
    } else {
      wx.showToast({ title: '恭喜！当前全部关卡均已修复完成', icon: 'none' });
      this.onBack();
    }
  },

  onShareAppMessage() {
    return {
      title: this._level
        ? `我正在修复 No.${String(this._level.order).padStart(3, '0')}《${this._level.name}》，一起来破镜重圆！`
        : '《碎境重构》· 500 关博物馆珍品金缮修复',
      path: this._level
        ? `/pages/play/play?id=${encodeURIComponent(this._level.id)}`
        : '/pages/splash/splash',
      imageUrl: '/assets/ui/logo.png',
    };
  },
});
