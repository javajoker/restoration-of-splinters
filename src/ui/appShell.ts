import { asmrAudio } from '../audio/asmrAudio';
import type { DifficultyStage, LevelDefinition } from '../config/builtinLevels';
import {
  loadGameConfig,
  resetGameConfig,
  resolveGameConfig,
  saveGameConfig,
  type GameConfig,
} from '../config/gameConfig';
import { getAllLevels, getLevelById } from '../config/levelRegistry';
import {
  getLevelAssetMeta,
  getWebCatalogInfo,
  syncWebCatalog,
  type AssetLoadProgress,
} from '../core/catalog/webCatalogClient';
import type { SyncProgressEvent } from '../core/catalog/versionedCatalog';
import {
  LevelController,
  type HudSnapshot,
  type VictoryPayload,
} from '../core/gameplay/levelController';
import { pickNextLevel } from '../core/gameplay/nextLevelPicker';
import { webPlatform } from '../platform/webAdapter';
import { PixiGameStage } from '../render/pixiStage';
import {
  storage,
  type GalleryItemRecord,
  type SaveProgressRecord,
  type UgcWorkRecord,
} from '../storage/db';
import { generateKintsugiPoster } from '../ugc/posterGenerator';
import { GalleryView, type GalleryTab } from './galleryView';
import {
  ResumeConfirmModal,
  SettingsModal,
  SettlementModal,
  UgcCreateModal,
  type UgcCreatePayload,
} from './modals';
import { getLevelThumbUrl, revokeUgcUrls } from './thumbCache';

type ScreenId = 'splash' | 'home' | 'play' | 'gallery';

function ugcWorkToLevel(work: UgcWorkRecord): LevelDefinition {
  return {
    id: work.ugcId,
    order: 999,
    name: work.name,
    era: '私家印记 · 自定义藏品',
    description: `来自本地相册的独家藏品，共 ${work.fragmentCount} 片碎境。`,
    category: 'ugc',
    stage: work.fragmentCount <= 12 ? 1 : work.fragmentCount <= 24 ? 2 : 3,
    is25D: work.imageBlob.type === 'image/png',
    defaultTable: work.tableMaterial,
    fragmentCount: work.fragmentCount,
    configOverride: {
      allow_rotation: work.allowRotation,
      table_material: work.tableMaterial,
      halo_expand_range: work.fragmentCount <= 12 ? 18 : work.fragmentCount <= 24 ? 15 : 11,
      snap_overlap_threshold: work.fragmentCount <= 12 ? 0.62 : work.fragmentCount <= 24 ? 0.7 : 0.74,
    },
    source: {
      type: 'ugc',
      ugcId: work.ugcId,
      imageBlob: work.imageBlob,
      width: work.width,
      height: work.height,
    },
  };
}

export class AppShell {
  private readonly root: HTMLElement;
  private readonly frame: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;

  private readonly splashScreen: HTMLDivElement;
  private readonly homeScreen: HTMLDivElement;
  private readonly playScreen: HTMLDivElement;
  private readonly galleryView: GalleryView;

  private readonly settingsModal: SettingsModal;
  private readonly settlementModal: SettlementModal;
  private readonly ugcModal: UgcCreateModal;
  private readonly resumeModal: ResumeConfirmModal;

  private stage: PixiGameStage | null = null;
  private controller: LevelController | null = null;

  private userConfig: GameConfig;
  private activeScreen: ScreenId = 'splash';
  private activeStageTab: DifficultyStage = 1;
  private homeSearchQuery = '';
  private homePageLimit = 40;
  private currentLevel: LevelDefinition | null = null;
  private lastVictory: VictoryPayload | null = null;

  private galleryItems: GalleryItemRecord[] = [];
  private ugcWorks: UgcWorkRecord[] = [];
  private latestSave: SaveProgressRecord | undefined;
  private toastTimer: number | null = null;

  constructor(root: HTMLElement) {
    this.root = root;
    this.userConfig = loadGameConfig();
    asmrAudio.setEnabled(this.userConfig.sound_enabled);
    webPlatform.setHapticEnabled(this.userConfig.haptic_enabled);

    this.frame = document.createElement('div');
    this.frame.className = 'phone-frame';

    this.toastEl = document.createElement('div');
    this.toastEl.className = 'toast';
    this.toastEl.setAttribute('role', 'status');
    this.toastEl.setAttribute('aria-live', 'polite');

    this.splashScreen = this.createSplashScreen();
    this.homeScreen = this.createHomeScreen();
    this.playScreen = this.createPlayScreen();
    this.galleryView = new GalleryView({
      onReplayLevel: (lvl) => void this.launchLevel(lvl, true),
      onReplayUgc: (work) => void this.launchLevel(ugcWorkToLevel(work), true),
      onDeleteUgc: async (ugcId) => {
        await storage.deleteUgcWork(ugcId);
        revokeUgcUrls(ugcId);
        this.showToast('已从私家印记移除');
        await this.refreshDataAndViews();
      },
      onSharePoster: async (target, canvas, showKintsugi) => {
        await this.sharePosterFromCanvas({
          title: target.title,
          era: target.era,
          stars: target.stars,
          timeSec: target.bestTimeSec,
          fragmentCount: target.fragmentCount,
          artworkCanvas: canvas,
          cracks: target.cracks,
          cracksDisplayWidth: target.cracksDisplayWidth,
          cracksDisplayHeight: target.cracksDisplayHeight,
          showKintsugi,
        });
      },
      onOpenUgcCreate: () => this.ugcModal.open(this.userConfig),
    });

    this.settingsModal = new SettingsModal({
      onConfigChange: (patch) => void this.handleConfigPatch(patch),
      onResetDefaults: () => {
        this.userConfig = resetGameConfig();
        asmrAudio.setEnabled(this.userConfig.sound_enabled);
        webPlatform.setHapticEnabled(this.userConfig.haptic_enabled);
        if (this.controller && this.currentLevel) {
          const effective = this.resolveEffectiveConfig(this.currentLevel);
          void this.controller.applyLiveConfig(effective);
        }
        this.showToast('已恢复默认配置');
        return this.userConfig;
      },
      onRestartLevel: () => {
        if (this.currentLevel) {
          void this.launchLevel(this.currentLevel, true);
        }
      },
      onSaveAndExitHome: () => {
        this.saveCurrentSessionNow();
        this.controller?.cleanupCurrentSession();
        void this.showScreen('home');
      },
    });

    this.settlementModal = new SettlementModal({
      onNextLevel: () => {
        if (!this.currentLevel) return;
        const next = this.pickNextLevelTarget(this.currentLevel.id);
        if (next) void this.launchLevel(next, false);
      },
      onOpenGallery: () => {
        const isUgc = this.currentLevel?.category === 'ugc';
        this.controller?.cleanupCurrentSession();
        void this.showScreen('gallery', isUgc ? 'ugc' : 'all');
      },
      onSharePoster: () => {
        if (!this.lastVictory) return;
        void this.sharePosterFromCanvas({
          title: this.lastVictory.level.name,
          era: this.lastVictory.level.era,
          stars: this.lastVictory.stars,
          timeSec: this.lastVictory.elapsedSec,
          fragmentCount: this.lastVictory.level.fragmentCount,
          artworkCanvas: this.lastVictory.artworkCanvas,
          cracks: this.lastVictory.cracks,
          cracksDisplayWidth: this.lastVictory.displayWidth,
          cracksDisplayHeight: this.lastVictory.displayHeight,
          showKintsugi: this.userConfig.kintsugi_effect,
        });
      },
      onReplay: () => {
        if (this.currentLevel) void this.launchLevel(this.currentLevel, true);
      },
    });

    this.ugcModal = new UgcCreateModal((payload) => void this.handleCreateUgc(payload));
    this.resumeModal = new ResumeConfirmModal();

    this.frame.append(
      this.homeScreen,
      this.playScreen,
      this.galleryView.listEl,
      this.galleryView.inspectorEl,
      this.toastEl,
      this.settingsModal.el,
      this.settlementModal.el,
      this.ugcModal.el,
      this.resumeModal.el
    );

    this.root.innerHTML = '';
    this.root.append(this.frame, this.splashScreen);

    // 切后台自动存档
    webPlatform.onHide(() => this.saveCurrentSessionNow());

    // 底部导航同步放入珍宝阁页
    this.appendSharedBottomNav(this.galleryView.listEl, 'gallery');
  }

  async start(): Promise<void> {
    await this.showScreen('splash');
    await this.runBootSync();
  }

  private createSplashScreen(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'screen splash-screen';
    el.innerHTML = `
      <img class="splash-bg-img" src="./assets/ui/splash-bg.webp" alt="" />
      <div class="splash-scrim"></div>
      <div class="splash-hero">
        <img class="splash-logo-img" src="./icons/icon-192.png" alt="碎境重构 Logo" />
        <div class="splash-seal">宋韵金缮 · 博物馆修复室</div>
        <h1 class="splash-title">碎 境 重 构</h1>
        <p class="splash-sub">RESTORATION OF SPLINTERS</p>
        <p class="splash-tagline">残片逢金生新脉 · 五百珍藏待重圆</p>
      </div>
      <div class="splash-boot-card">
        <div class="splash-ver-row">
          <span>动态馆藏版本</span>
          <span class="splash-ver-pill" data-splash-ver>v1.0.0 · 20 关</span>
        </div>
        <div class="splash-progress-head">
          <span class="splash-status" data-splash-status>正在唤醒修古工作台…</span>
          <span class="splash-pct" data-splash-pct>8%</span>
        </div>
        <div class="splash-track">
          <div class="splash-fill" data-splash-fill style="width: 8%"></div>
        </div>
        <div class="splash-stages" data-splash-stages>
          <span class="splash-stage active" data-st="1">内置20关</span>
          <span class="splash-stage" data-st="2">版本校验</span>
          <span class="splash-stage" data-st="3">增量同步</span>
          <span class="splash-stage" data-st="4">开馆就绪</span>
        </div>
        <div class="splash-detail" data-splash-detail>默认主包 20 关离线可玩 · 其余关卡按版本增量同步</div>
        <button type="button" class="btn btn-gold splash-enter-btn" data-splash-enter style="display:none;">
          步入修古台
        </button>
      </div>
    `;

    el.querySelector('[data-splash-enter]')!.addEventListener('click', () => {
      void this.showScreen('home');
    });
    return el;
  }

  private updateSplashProgress(ev: SyncProgressEvent): void {
    const info = getWebCatalogInfo();
    const statusEl = this.splashScreen.querySelector<HTMLElement>('[data-splash-status]');
    const pctEl = this.splashScreen.querySelector<HTMLElement>('[data-splash-pct]');
    const fillEl = this.splashScreen.querySelector<HTMLElement>('[data-splash-fill]');
    const verEl = this.splashScreen.querySelector<HTMLElement>('[data-splash-ver]');
    const detailEl = this.splashScreen.querySelector<HTMLElement>('[data-splash-detail]');

    if (statusEl) statusEl.textContent = ev.message;
    if (pctEl) pctEl.textContent = `${ev.percent}%`;
    if (fillEl) fillEl.style.width = `${ev.percent}%`;
    if (verEl) verEl.textContent = `v${info.catalogVersion} · ${info.totalLevels} 关`;
    if (detailEl && ev.totalBytes > 0) {
      detailEl.textContent = `增量分包传输 ${(ev.loadedBytes / 1024).toFixed(1)} KB / ${(ev.totalBytes / 1024).toFixed(1)} KB`;
    }

    const stageIdx =
      ev.phase === 'bundled' ? 1 : ev.phase === 'index' ? 2 : ev.phase === 'packs' ? 3 : 4;
    this.splashScreen.querySelectorAll<HTMLElement>('[data-st]').forEach((node) => {
      const idx = Number(node.dataset.st || 1);
      node.classList.toggle('active', idx <= stageIdx);
    });
  }

  private async runBootSync(): Promise<void> {
    const enterBtn = this.splashScreen.querySelector<HTMLButtonElement>('[data-splash-enter]')!;
    const detailEl = this.splashScreen.querySelector<HTMLElement>('[data-splash-detail]')!;
    enterBtn.style.display = 'none';

    const summary = await syncWebCatalog((ev) => this.updateSplashProgress(ev));
    await this.refreshDataAndViews();

    const verEl = this.splashScreen.querySelector<HTMLElement>('[data-splash-ver]');
    if (verEl) {
      verEl.textContent = `v${summary.catalogVersion} · ${summary.totalLevels} 关`;
    }
    detailEl.textContent = summary.offline
      ? `离线模式：已就绪本地 ${summary.totalLevels} 关馆藏`
      : summary.upToDate
        ? `本地版本指纹一致，本次 0 字节增量跳过（内置 ${summary.bundledCount} + 云端 ${summary.remoteCount}）`
        : `本次按版本增量同步 ${summary.downloadedPackCount} 个分包（${(summary.downloadedBytes / 1024).toFixed(1)} KB）`;

    enterBtn.style.display = 'inline-flex';

    // 留出 600ms 展示同步完成的开机页与 100% 进度条后平滑进入主殿
    window.setTimeout(() => {
      if (this.activeScreen === 'splash') {
        void this.showScreen('home');
      }
    }, 650);
  }

  private createHomeScreen(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'screen';
    el.innerHTML = `
      <div class="home-header">
        <div class="home-brand-row">
          <img class="home-brand-logo" src="./icons/icon-192.png" alt="碎境重构" />
          <div>
            <h1 class="brand-title">碎 境 重 构</h1>
            <p class="brand-sub">RESTORATION OF SPLINTERS</p>
          </div>
        </div>
        <button type="button" class="icon-btn" data-home-settings aria-label="设置">⚙</button>
      </div>
      <div class="catalog-meta-bar" data-catalog-meta-bar>
        <div class="catalog-meta-text" data-catalog-meta-text>目录 v1.0.0 · 内置 20 / 云端 0</div>
        <button type="button" class="catalog-sync-btn" data-catalog-sync-btn>检查更新</button>
      </div>
      <div data-resume-slot></div>
      <div class="stage-tabs" role="tablist">
        <button type="button" class="stage-tab active" data-stage="1">初试身手</button>
        <button type="button" class="stage-tab" data-stage="2">匠心修复</button>
        <button type="button" class="stage-tab" data-stage="3">传世孤品</button>
      </div>
      <div class="level-search-bar">
        <input
          type="search"
          class="level-search-input"
          placeholder="搜索藏品/朝代，或输入关号(1-500)直达"
          data-home-search
        />
        <button type="button" class="chip-btn" style="flex:0 0 auto;min-width:56px;" data-home-jump>直达</button>
      </div>
      <div class="level-grid-wrap">
        <div class="level-grid" data-home-grid></div>
      </div>
    `;

    el.querySelector('[data-home-settings]')!.addEventListener('click', () => {
      this.settingsModal.open(this.userConfig, false);
    });

    el.querySelector('[data-catalog-sync-btn]')!.addEventListener('click', async () => {
      const btn = el.querySelector<HTMLButtonElement>('[data-catalog-sync-btn]')!;
      btn.disabled = true;
      btn.textContent = '同步中…';
      const summary = await syncWebCatalog();
      await this.refreshDataAndViews();
      btn.disabled = false;
      btn.textContent = '检查更新';
      if (summary.offline) {
        this.showToast('当前离线，使用本地馆藏');
      } else if (summary.upToDate) {
        this.showToast(`已是最新目录 v${summary.catalogVersion}（0 字节增量）`);
      } else {
        this.showToast(`增量同步 ${summary.downloadedPackCount} 个分包完成！`);
      }
    });

    el.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeStageTab = Number(btn.dataset.stage) as DifficultyStage;
        this.homePageLimit = 40;
        el.querySelectorAll('[data-stage]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.renderHomeGrid();
        el.querySelector('.level-grid-wrap')?.scrollTo({ top: 0 });
      });
    });

    const searchInput = el.querySelector<HTMLInputElement>('[data-home-search]')!;
    const tryJumpByNumber = () => {
      const q = searchInput.value.trim();
      const num = Number(q.replace(/^#|^no\.?/i, ''));
      if (Number.isInteger(num) && num >= 1) {
        const target = getAllLevels().find((l) => l.order === num);
        if (target) {
          void this.handleLevelCardClick(target);
          return true;
        }
        this.showToast(`未找到第 ${num} 关`);
        return true;
      }
      return false;
    };

    searchInput.addEventListener('input', () => {
      this.homeSearchQuery = searchInput.value.trim().toLowerCase();
      this.homePageLimit = 40;
      this.renderHomeGrid();
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        tryJumpByNumber();
      }
    });
    el.querySelector('[data-home-jump]')!.addEventListener('click', () => {
      if (!tryJumpByNumber()) {
        this.homeSearchQuery = searchInput.value.trim().toLowerCase();
        this.renderHomeGrid();
      }
    });

    this.appendSharedBottomNav(el, 'home');
    return el;
  }

  private appendSharedBottomNav(container: HTMLElement, active: 'home' | 'gallery'): void {
    const nav = document.createElement('nav');
    nav.className = 'home-nav';
    nav.innerHTML = `
      <button type="button" class="nav-btn ${active === 'home' ? 'active' : ''}" data-nav="home">
        <span class="nav-btn-icon">🏺</span>
        <span>修复闯关</span>
      </button>
      <button type="button" class="nav-btn" data-nav="ugc">
        <span class="nav-btn-icon">🖼</span>
        <span>自选摔碎</span>
      </button>
      <button type="button" class="nav-btn ${active === 'gallery' ? 'active' : ''}" data-nav="gallery">
        <span class="nav-btn-icon">✦</span>
        <span>珍宝阁</span>
      </button>
    `;
    nav.querySelector('[data-nav="home"]')!.addEventListener('click', () => void this.showScreen('home'));
    nav.querySelector('[data-nav="ugc"]')!.addEventListener('click', () => this.ugcModal.open(this.userConfig));
    nav.querySelector('[data-nav="gallery"]')!.addEventListener('click', () => void this.showScreen('gallery'));
    container.appendChild(nav);
  }

  private createPlayScreen(): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'screen play-screen';
    const r = 8.5;
    const circ = (2 * Math.PI * r).toFixed(2);
    el.innerHTML = `
      <header class="play-topbar">
        <div class="play-title-wrap">
          <button type="button" class="icon-btn" style="width:32px;height:32px;font-size:15px;" data-play-back aria-label="返回">←</button>
          <div class="play-level-title" data-play-title>载入中...</div>
        </div>
        <div class="progress-pill">
          <svg class="progress-ring" viewBox="0 0 22 22">
            <circle class="progress-ring-bg" cx="11" cy="11" r="${r}"></circle>
            <circle class="progress-ring-fg" cx="11" cy="11" r="${r}" stroke-dasharray="${circ}" stroke-dashoffset="${circ}" data-ring-fg></circle>
          </svg>
          <span data-progress-text>0/0 已融合</span>
        </div>
        <button type="button" class="icon-btn" style="width:34px;height:34px;" data-play-settings aria-label="设置与暂停">⚙</button>
      </header>

      <main class="play-stage-wrap">
        <div class="stage-canvas-host" data-stage-host></div>
        <div class="level-loading-overlay" data-level-loading>
          <div class="level-loading-card">
            <div class="level-loading-head">
              <span class="level-loading-code" data-ll-code>No.001</span>
              <span class="level-loading-source" data-ll-source>内置</span>
            </div>
            <div class="level-loading-title" data-ll-title>载入文物中…</div>
            <div class="level-loading-sub" data-ll-sub></div>
            <div class="level-loading-progress-head">
              <span data-ll-status>正在检查版本与缓存…</span>
              <span class="level-loading-pct" data-ll-pct>0%</span>
            </div>
            <div class="level-loading-track">
              <div class="level-loading-fill" data-ll-fill style="width: 0%"></div>
            </div>
            <div class="level-loading-meta" data-ll-meta></div>
          </div>
        </div>
        <div class="intro-caption-pill" data-intro-caption></div>
        <div class="intro-skip-pill" data-intro-tip>轻点画面跳过动画</div>
        <button type="button" class="floating-rotate-btn" data-rotate-btn>↻ 旋转 45°</button>
        <section class="completion-sheet" data-completion-sheet aria-label="修复完成交代"></section>
      </main>

      <footer class="play-bottombar">
        <button type="button" class="assist-btn" data-btn-tidy>
          <span>重整桌面</span>
          <span class="assist-btn-cd" data-tidy-sub>防遮挡散开</span>
        </button>
        <button type="button" class="assist-btn primary" data-btn-hint>
          <span>✦ 金石观微</span>
          <span class="assist-btn-cd" data-hint-sub>提示匹配边缘</span>
        </button>
        <button type="button" class="assist-btn" data-btn-gallery>
          <span>珍宝阁</span>
          <span class="assist-btn-cd">保存并赏玩</span>
        </button>
      </footer>
    `;

    el.querySelector('[data-play-back]')!.addEventListener('click', () => {
      this.saveCurrentSessionNow();
      this.controller?.cleanupCurrentSession();
      void this.showScreen('home');
    });

    el.querySelector('[data-play-settings]')!.addEventListener('click', () => {
      this.controller?.setPaused(true);
      this.settingsModal.open(this.userConfig, true);
    });

    el.querySelector('[data-rotate-btn]')!.addEventListener('click', () => {
      this.controller?.rotateLastTouchedGroup();
    });

    el.querySelector('[data-btn-tidy]')!.addEventListener('click', () => {
      const ok = this.controller?.triggerTidy();
      if (!ok) {
        this.showToast('当前碎片已清晰排布或冷却中');
      }
    });

    el.querySelector('[data-btn-hint]')!.addEventListener('click', async () => {
      const ok = await this.controller?.triggerHint();
      if (!ok) {
        this.showToast('金石观微正在蓄力冷却中');
      }
    });

    el.querySelector('[data-btn-gallery]')!.addEventListener('click', () => {
      this.saveCurrentSessionNow();
      this.controller?.cleanupCurrentSession();
      void this.showScreen('gallery');
    });

    return el;
  }

  private async ensureStageInitialized(): Promise<void> {
    if (this.stage && this.controller) return;
    const host = this.playScreen.querySelector<HTMLElement>('[data-stage-host]')!;
    this.stage = new PixiGameStage();
    await this.stage.init(host, this.userConfig.table_material, this.userConfig.quality_mode);
    this.controller = new LevelController(this.stage, webPlatform, this.userConfig, asmrAudio);
    this.controller.setCallbacks({
      onHudUpdate: (snap) => this.updatePlayHud(snap),
      onAutoSave: (record) => {
        void storage.saveProgress(record).then((res) => {
          if (!res.ok && res.message) {
            this.showToast(res.message);
          }
        });
      },
      onVictory: (payload) => void this.handleVictory(payload),
    });

    // 关闭设置弹窗后恢复对局计时
    this.settingsModal.el.addEventListener('close', () => {
      if (this.activeScreen === 'play') {
        this.controller?.setPaused(false);
      }
    });
  }

  private resolveEffectiveConfig(level: LevelDefinition): GameConfig {
    return resolveGameConfig(
      {
        ...(level.configOverride ?? {}),
      },
      {
        ...this.userConfig,
        halo_expand_range:
          this.userConfig.halo_expand_range !== 15
            ? this.userConfig.halo_expand_range
            : (level.configOverride?.halo_expand_range ?? this.userConfig.halo_expand_range),
        snap_overlap_threshold:
          this.userConfig.snap_overlap_threshold !== 0.7
            ? this.userConfig.snap_overlap_threshold
            : (level.configOverride?.snap_overlap_threshold ?? this.userConfig.snap_overlap_threshold),
        allow_rotation:
          level.category === 'ugc'
            ? (level.configOverride?.allow_rotation ?? this.userConfig.allow_rotation)
            : this.userConfig.allow_rotation,
        table_material:
          level.category === 'ugc'
            ? (level.configOverride?.table_material ?? this.userConfig.table_material)
            : this.userConfig.table_material,
      }
    );
  }

  private async handleLevelCardClick(level: LevelDefinition): Promise<void> {
    const saved = await storage.getProgress(level.id);
    if (saved && saved.groups.length > 1) {
      const merged = saved.fragments.length - saved.groups.length;
      const total = Math.max(1, saved.fragments.length - 1);
      this.resumeModal.open(level.name, `已融合 ${merged}/${total}，耗时 ${saved.elapsedSec} 秒`, (mode) => {
        if (mode === 'resume') {
          void this.launchLevel(level, false, saved);
        } else {
          void this.launchLevel(level, true);
        }
      });
    } else {
      await this.launchLevel(level, true);
    }
  }

  private async launchLevel(
    level: LevelDefinition,
    forceFresh: boolean,
    explicitSave?: SaveProgressRecord
  ): Promise<void> {
    this.currentLevel = level;
    this.lastVictory = null;
    this.playScreen.classList.remove('hud-hidden');
    this.hideCompletionSheet();

    await this.showScreen('play');
    await this.ensureStageInitialized();

    if (forceFresh) {
      await storage.deleteProgress(level.id);
    }

    const effectiveConfig = this.resolveEffectiveConfig(level);
    const titlePrefix = level.category === 'ugc' ? '私家 · ' : `No.${String(level.order).padStart(3, '0')} `;
    this.playScreen.querySelector('[data-play-title]')!.textContent = `${titlePrefix}${level.name}`;

    const assetMeta = getLevelAssetMeta(
      level.id,
      level.order,
      level.source.type === 'image' ? level.source.imageUrl : undefined
    );
    this.showLevelLoadingOverlay(level, assetMeta);

    try {
      await this.controller!.startLevel(
        level,
        effectiveConfig,
        forceFresh ? undefined : explicitSave,
        (p) => this.updateLevelLoadingProgress(p, assetMeta.assetVersion)
      );
      this.hideLevelLoadingOverlay();
    } catch (err) {
      this.hideLevelLoadingOverlay();
      this.showToast(err instanceof Error ? err.message : '关卡加载失败');
      await this.showScreen('home');
    }
  }

  private showLevelLoadingOverlay(
    level: LevelDefinition,
    meta: { bundled: boolean; packId: string; assetVersion: string; cached: boolean }
  ): void {
    const overlay = this.playScreen.querySelector<HTMLElement>('[data-level-loading]');
    if (!overlay) return;
    const srcLabel = meta.bundled ? '主包内置' : meta.cached ? '本地缓存' : 'CDN 云端';
    const srcCls = meta.bundled ? 'bundled' : meta.cached ? 'cached' : 'cdn';
    overlay.querySelector('[data-ll-code]')!.textContent =
      level.category === 'ugc' ? '私家印记' : `No.${String(level.order).padStart(3, '0')} · ${level.fragmentCount}片`;
    const srcEl = overlay.querySelector<HTMLElement>('[data-ll-source]')!;
    srcEl.textContent = srcLabel;
    srcEl.className = `level-loading-source ${srcCls}`;
    overlay.querySelector('[data-ll-title]')!.textContent = level.name;
    overlay.querySelector('[data-ll-sub]')!.textContent = level.era;
    overlay.querySelector('[data-ll-status]')!.textContent = '正在准备高清文物纹理…';
    overlay.querySelector('[data-ll-pct]')!.textContent = '5%';
    overlay.querySelector<HTMLElement>('[data-ll-fill]')!.style.width = '5%';
    overlay.querySelector('[data-ll-meta]')!.textContent = `分包 ${meta.packId} · 资源版本 v${meta.assetVersion}`;
    overlay.classList.add('visible');
  }

  private updateLevelLoadingProgress(p: AssetLoadProgress, assetVersion: string): void {
    const overlay = this.playScreen.querySelector<HTMLElement>('[data-level-loading]');
    if (!overlay) return;
    overlay.querySelector('[data-ll-status]')!.textContent = p.label;
    overlay.querySelector('[data-ll-pct]')!.textContent = `${p.percent}%`;
    overlay.querySelector<HTMLElement>('[data-ll-fill]')!.style.width = `${p.percent}%`;
    if (p.totalKB > 0) {
      overlay.querySelector('[data-ll-meta]')!.textContent =
        `已传输 ${p.loadedKB} KB / ${p.totalKB} KB · v${assetVersion}`;
    }
  }

  private hideLevelLoadingOverlay(): void {
    const overlay = this.playScreen.querySelector<HTMLElement>('[data-level-loading]');
    overlay?.classList.remove('visible');
  }

  private updatePlayHud(snap: HudSnapshot): void {
    const isIntro = snap.phase === 'showcase' || snap.phase === 'falling';
    const isVictoryAnim = snap.phase === 'victory_anim' || snap.phase === 'cleared';
    // 开局意外剧情动画与通关完整赏玩阶段均隐藏上下栏，实现 100% 满屏沉浸播放
    this.playScreen.classList.toggle('hud-hidden', isIntro || isVictoryAnim);

    const introTip = this.playScreen.querySelector<HTMLElement>('[data-intro-tip]');
    if (introTip) {
      introTip.classList.toggle('visible', isIntro);
    }
    const introCap = this.playScreen.querySelector<HTMLElement>('[data-intro-caption]');
    if (introCap) {
      introCap.textContent = snap.introCaption || '';
      introCap.classList.toggle('visible', isIntro && Boolean(snap.introCaption));
    }

    const progressText = this.playScreen.querySelector('[data-progress-text]')!;
    progressText.textContent = `${snap.mergedCount}/${snap.totalMergesRequired} 已融合`;

    const ring = this.playScreen.querySelector<SVGCircleElement>('[data-ring-fg]')!;
    const circ = 2 * Math.PI * 8.5;
    const ratio = snap.totalMergesRequired > 0 ? snap.mergedCount / snap.totalMergesRequired : 0;
    ring.style.strokeDashoffset = String((circ * (1 - ratio)).toFixed(2));

    // 旋转辅助按钮仅在开启旋转且处于拼图态时展示
    const rotBtn = this.playScreen.querySelector<HTMLButtonElement>('[data-rotate-btn]')!;
    rotBtn.classList.toggle('visible', snap.allowRotation && snap.hasActiveTargetForRotate);
    rotBtn.textContent = `↻ 旋转 ${this.userConfig.rotation_step_deg}°`;

    // 【重整桌面】按钮状态与 CD
    const tidyBtn = this.playScreen.querySelector<HTMLButtonElement>('[data-btn-tidy]')!;
    const tidySub = this.playScreen.querySelector<HTMLElement>('[data-tidy-sub]')!;
    const tidyLocked = snap.phase !== 'assembling' || snap.tidyCooldownRemaining > 0.05;
    tidyBtn.disabled = tidyLocked;
    tidySub.textContent =
      snap.tidyCooldownRemaining > 0.05
        ? `冷却 ${Math.ceil(snap.tidyCooldownRemaining)}s`
        : '防遮挡散开';

    // 【金石观微】按钮状态与可配置 CD
    const hintBtn = this.playScreen.querySelector<HTMLButtonElement>('[data-btn-hint]')!;
    const hintSub = this.playScreen.querySelector<HTMLElement>('[data-hint-sub]')!;
    const hintLocked = snap.phase !== 'assembling' || snap.hintCooldownRemaining > 0.05;
    hintBtn.disabled = hintLocked;
    hintSub.textContent =
      snap.hintCooldownRemaining > 0.05
        ? `蓄力 ${Math.ceil(snap.hintCooldownRemaining)}s`
        : snap.hintCooldownTotal === 0
          ? '无冷却可用'
          : '提示匹配边缘';
  }

  private async handleVictory(payload: VictoryPayload): Promise<void> {
    this.lastVictory = payload;
    await storage.deleteProgress(payload.level.id);

    if (payload.level.category === 'ugc') {
      const work = await storage.getUgcWork(payload.level.id);
      if (work) {
        work.cleared = true;
        work.bestStars = Math.max(work.bestStars ?? 1, payload.stars) as 1 | 2 | 3;
        work.bestTimeSec =
          work.bestTimeSec !== undefined ? Math.min(work.bestTimeSec, payload.elapsedSec) : payload.elapsedSec;
        work.bestMoves =
          work.bestMoves !== undefined ? Math.min(work.bestMoves, payload.moveCount) : payload.moveCount;
        work.latestCracks = payload.cracks;
        work.latestDisplayWidth = payload.displayWidth;
        work.latestDisplayHeight = payload.displayHeight;
        work.updatedAt = Date.now();
        await storage.saveUgcWork(work);
      }
    } else {
      await storage.upsertGalleryItem(payload.level.id, {
        stars: payload.stars,
        timeSec: payload.elapsedSec,
        moves: payload.moveCount,
        cracks: payload.cracks,
        displayWidth: payload.displayWidth,
        displayHeight: payload.displayHeight,
      });
    }

    await this.refreshDataAndViews();
    const nextCandidate =
      payload.level.category !== 'ugc' ? this.pickNextLevelTarget(payload.level.id) : null;
    this.showCompletionSheet(payload, nextCandidate);
  }

  private pickNextLevelTarget(currentId: string): LevelDefinition | null {
    const all = getAllLevels();
    const clearedIds = new Set(this.galleryItems.map((g) => g.levelId));
    clearedIds.add(currentId);
    const candidates = all.map((lvl) => {
      const meta = getLevelAssetMeta(
        lvl.id,
        lvl.order,
        lvl.source.type === 'image' ? lvl.source.imageUrl : undefined
      );
      return {
        ...lvl,
        offlineReady: meta.bundled || meta.cached,
      };
    });
    const picked = pickNextLevel({
      allLevels: candidates,
      currentId,
      clearedIds,
      randomNextLevel: this.userConfig.random_next_level,
    });
    return picked ? (getLevelById(picked.id) ?? null) : null;
  }

  private hideCompletionSheet(): void {
    const sheet = this.playScreen.querySelector<HTMLElement>('[data-completion-sheet]');
    if (sheet) {
      sheet.classList.remove('visible');
      sheet.innerHTML = '';
    }
  }

  private showCompletionSheet(payload: VictoryPayload, nextLevel: LevelDefinition | null): void {
    const hasNext = Boolean(nextLevel);
    const sheet = this.playScreen.querySelector<HTMLElement>('[data-completion-sheet]');
    if (!sheet) {
      this.settlementModal.open(payload, hasNext);
      return;
    }

    const s = Math.max(0, Math.round(payload.elapsedSec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    const timeText = m > 0 ? `${m}分${String(rem).padStart(2, '0')}秒` : `${rem}秒`;
    const starsStr = '★'.repeat(payload.stars) + '☆'.repeat(3 - payload.stars);
    const nextBtnText = this.userConfig.random_next_level ? '随机下一关 →' : '下一关 →';

    sheet.innerHTML = `
      <div class="completion-header">
        <span class="completion-badge">修补完成 · 破镜重圆</span>
        <span class="completion-stars" aria-label="${payload.stars}星">${starsStr}</span>
      </div>
      <div class="completion-title">${payload.level.name}</div>
      <div class="completion-era">${payload.level.era}</div>
      <p class="completion-desc">${payload.level.description}</p>
      <div class="completion-metrics">
        <span>共 ${payload.level.fragmentCount} 片碎境</span>
        <span>耗时 ${timeText}</span>
        <span>交互 ${payload.moveCount} 步</span>
      </div>
      <div class="completion-actions-stack">
        ${
          hasNext
            ? `<button type="button" class="btn btn-gold" style="width:100%;" data-cs-next>${nextBtnText}</button>`
            : '<button type="button" class="btn btn-gold" style="width:100%;" data-cs-replay>重新摔碎</button>'
        }
        <div class="completion-actions">
          <button type="button" class="btn" style="flex:1;" data-cs-home>返回主页</button>
          <button type="button" class="btn" style="flex:1;" data-cs-gallery>珍宝阁</button>
          <button type="button" class="btn" style="flex:1;" data-cs-share>分享长图</button>
        </div>
      </div>
    `;

    sheet.querySelector('[data-cs-home]')!.addEventListener('click', () => {
      this.hideCompletionSheet();
      this.controller?.cleanupCurrentSession();
      void this.showScreen('home');
    });
    sheet.querySelector('[data-cs-share]')!.addEventListener('click', () => {
      void this.sharePosterFromCanvas({
        title: payload.level.name,
        era: payload.level.era,
        stars: payload.stars,
        timeSec: payload.elapsedSec,
        fragmentCount: payload.level.fragmentCount,
        artworkCanvas: payload.artworkCanvas,
        cracks: payload.cracks,
        cracksDisplayWidth: payload.displayWidth,
        cracksDisplayHeight: payload.displayHeight,
        showKintsugi: false,
      });
    });
    sheet.querySelector('[data-cs-gallery]')!.addEventListener('click', () => {
      const isUgc = payload.level.category === 'ugc';
      this.hideCompletionSheet();
      this.controller?.cleanupCurrentSession();
      void this.showScreen('gallery', isUgc ? 'ugc' : 'all');
    });
    sheet.querySelector('[data-cs-next]')?.addEventListener('click', () => {
      const target = nextLevel ?? this.pickNextLevelTarget(payload.level.id);
      if (target) void this.launchLevel(target, false);
    });
    sheet.querySelector('[data-cs-replay]')?.addEventListener('click', () => {
      void this.launchLevel(payload.level, true);
    });

    requestAnimationFrame(() => sheet.classList.add('visible'));
  }

  private async handleCreateUgc(payload: UgcCreatePayload): Promise<void> {
    const now = Date.now();
    const record: UgcWorkRecord = {
      ugcId: `ugc-${now}`,
      name: payload.name,
      fragmentCount: payload.fragmentCount,
      allowRotation: payload.allowRotation,
      tableMaterial: payload.tableMaterial,
      imageBlob: payload.processed.imageBlob,
      thumbBlob: payload.processed.thumbBlob,
      width: payload.processed.width,
      height: payload.processed.height,
      cleared: false,
      createdAt: now,
      updatedAt: now,
    };
    const res = await storage.saveUgcWork(record);
    if (!res.ok) {
      this.showToast(res.message ?? '保存自选作品失败');
      return;
    }
    await this.refreshDataAndViews();
    await this.launchLevel(ugcWorkToLevel(record), true);
  }

  private async handleConfigPatch(patch: Partial<GameConfig>): Promise<void> {
    const rotChanged =
      patch.allow_rotation !== undefined && patch.allow_rotation !== this.userConfig.allow_rotation;
    this.userConfig = saveGameConfig(patch);
    asmrAudio.setEnabled(this.userConfig.sound_enabled);
    webPlatform.setHapticEnabled(this.userConfig.haptic_enabled);

    if (this.controller && this.activeScreen === 'play' && this.currentLevel) {
      const effective = resolveGameConfig(this.userConfig, {
        ...(patch.table_material ? { table_material: patch.table_material } : {}),
      });
      await this.controller.applyLiveConfig(effective);
      if (rotChanged) {
        this.showToast(
          this.userConfig.allow_rotation
            ? '已开启碎片旋转（轻点可顺时针旋转 45°，重摔后生成随机偏角）'
            : '已关闭碎片旋转'
        );
      }
    }
  }

  private saveCurrentSessionNow(): void {
    if (this.activeScreen !== 'play' || !this.controller) return;
    const snap = this.controller.buildSaveSnapshot();
    if (snap) {
      void storage.saveProgress(snap);
    }
  }

  private async sharePosterFromCanvas(args: {
    title: string;
    era: string;
    stars: 1 | 2 | 3;
    timeSec: number;
    fragmentCount: number;
    artworkCanvas: HTMLCanvasElement;
    cracks: { ax: number; ay: number; bx: number; by: number }[];
    cracksDisplayWidth: number;
    cracksDisplayHeight: number;
    showKintsugi: boolean;
  }): Promise<void> {
    this.showToast('正在装裱金缮典藏长图...');
    try {
      const blob = await generateKintsugiPoster({
        title: args.title,
        era: args.era,
        stars: args.stars,
        timeSec: args.timeSec,
        fragmentCount: args.fragmentCount,
        artworkSource: args.artworkCanvas,
        cracks: args.cracks,
        cracksDisplayWidth: args.cracksDisplayWidth,
        cracksDisplayHeight: args.cracksDisplayHeight,
        showKintsugi: args.showKintsugi,
      });
      const outcome = await webPlatform.shareImage(
        blob,
        args.title,
        `碎境重构-${args.title}.png`
      );
      this.showToast(outcome === 'shared' ? '已调起系统分享' : '金缮长图已保存至本地');
    } catch {
      this.showToast('海报生成失败，请重试');
    }
  }

  private async refreshDataAndViews(): Promise<void> {
    const [gallery, ugc, latest] = await Promise.all([
      storage.getAllGalleryItems(),
      storage.getAllUgcWorks(),
      storage.getLatestProgress(),
    ]);
    this.galleryItems = gallery;
    this.ugcWorks = ugc;
    this.latestSave = latest;
    this.renderHomeBanner();
    this.renderCatalogMetaBar();
    this.renderHomeGrid();
    this.galleryView.updateData(getAllLevels(), this.galleryItems, this.ugcWorks);
  }

  private renderCatalogMetaBar(): void {
    const el = this.homeScreen.querySelector<HTMLElement>('[data-catalog-meta-text]');
    if (!el) return;
    const info = getWebCatalogInfo();
    el.textContent = `目录 v${info.catalogVersion} · 已修复 ${this.galleryItems.length}/${info.totalLevels} · 内置 ${info.bundledCount} / 按需 ZIP ${info.remoteCount}`;
  }

  private renderHomeBanner(): void {
    const slot = this.homeScreen.querySelector<HTMLElement>('[data-resume-slot]')!;
    slot.innerHTML = '';
    if (!this.latestSave || this.latestSave.groups.length <= 1) return;

    const save = this.latestSave;
    const level = save.isUgc
      ? (() => {
          const w = this.ugcWorks.find((u) => u.ugcId === save.levelId);
          return w ? ugcWorkToLevel(w) : undefined;
        })()
      : getLevelById(save.levelId);

    if (!level) return;

    const merged = save.fragments.length - save.groups.length;
    const total = Math.max(1, save.fragments.length - 1);
    const banner = document.createElement('div');
    banner.className = 'resume-banner';
    banner.innerHTML = `
      <div>
        <div class="resume-banner-title">继续修复 · ${level.name}</div>
        <div class="resume-banner-sub">已融合 ${merged}/${total} · 耗时 ${save.elapsedSec} 秒</div>
      </div>
      <span style="color:var(--gold-bright);font-size:13px;font-weight:600;">继续 →</span>
    `;
    banner.addEventListener('click', () => void this.launchLevel(level, false, save));
    slot.appendChild(banner);
  }

  private renderHomeGrid(): void {
    const grid = this.homeScreen.querySelector<HTMLElement>('[data-home-grid]')!;
    grid.innerHTML = '';
    const allLevels = getAllLevels();
    const stageCounts: Record<DifficultyStage, number> = { 1: 0, 2: 0, 3: 0 };
    for (const l of allLevels) stageCounts[l.stage]++;
    const labels: Record<DifficultyStage, string> = {
      1: `初试身手 (${stageCounts[1]})`,
      2: `匠心修复 (${stageCounts[2]})`,
      3: `传世孤品 (${stageCounts[3]})`,
    };
    this.homeScreen.querySelectorAll<HTMLButtonElement>('[data-stage]').forEach((btn) => {
      const st = Number(btn.dataset.stage) as DifficultyStage;
      btn.textContent = labels[st];
    });

    const galleryById = new Map(this.galleryItems.map((g) => [g.levelId, g]));
    const q = this.homeSearchQuery;
    const filtered = q
      ? allLevels.filter(
          (l) =>
            String(l.order).includes(q) ||
            l.name.toLowerCase().includes(q) ||
            l.era.toLowerCase().includes(q) ||
            l.description.toLowerCase().includes(q)
        )
      : allLevels.filter((l) => l.stage === this.activeStageTab);

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">未找到匹配的馆藏关卡，试试输入关号（1~${allLevels.length}）或朝代关键词。</div>`;
      return;
    }

    const visible = filtered.slice(0, this.homePageLimit);
    const frag = document.createDocumentFragment();
    for (const level of visible) {
      const rec = galleryById.get(level.id);
      const thumbUrl = getLevelThumbUrl(level);
      const assetMeta = getLevelAssetMeta(
        level.id,
        level.order,
        level.source.type === 'image' ? level.source.imageUrl : undefined
      );
      const sourceText = assetMeta.bundled ? '内置' : assetMeta.cached ? '已缓存' : '云端';
      const sourceCls = assetMeta.bundled ? 'bundled' : assetMeta.cached ? 'cached' : 'cdn';
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `level-card${rec ? ' cleared' : ''}`;
      card.innerHTML = `
        <div class="level-thumb-box">
          <img src="${thumbUrl}" alt="${level.name}" loading="lazy" decoding="async" class="${rec ? '' : 'home-thumb-blurred'}" />
          <span class="level-badge">No.${String(level.order).padStart(3, '0')} · ${level.fragmentCount}片</span>
          <span class="level-source-pill ${sourceCls}">${sourceText}</span>
          ${rec ? '<span class="cleared-ribbon">✓ 已修复</span><span class="seal-cleared">缮</span>' : ''}
        </div>
        <div class="level-card-body">
          <div class="level-card-name">${level.name}</div>
          <div class="level-card-meta">
            <span>${rec ? `最佳 ${Math.max(1, Math.round(rec.bestTimeSec))}秒` : level.era.split('·')[0].trim()}</span>
            <span class="stars-inline">${rec ? '★'.repeat(rec.bestStars) + '☆'.repeat(3 - rec.bestStars) : '待修复'}</span>
          </div>
        </div>
      `;
      card.addEventListener('click', () => void this.handleLevelCardClick(level));
      frag.appendChild(card);
    }

    const remaining = filtered.length - visible.length;
    if (remaining > 0) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'load-more-btn';
      moreBtn.textContent = `加载更多藏品（剩余 ${remaining} 关）`;
      moreBtn.addEventListener('click', () => {
        this.homePageLimit += 40;
        this.renderHomeGrid();
      });
      frag.appendChild(moreBtn);
    }
    grid.appendChild(frag);
  }

  private async showScreen(screen: ScreenId, galleryTab?: GalleryTab): Promise<void> {
    this.activeScreen = screen;
    this.galleryView.closeInspector();
    this.splashScreen.classList.toggle('active', screen === 'splash');
    this.homeScreen.classList.toggle('active', screen === 'home');
    this.playScreen.classList.toggle('active', screen === 'play');
    this.galleryView.listEl.classList.toggle('active', screen === 'gallery');

    if (screen === 'home' || screen === 'gallery') {
      await this.refreshDataAndViews();
      if (screen === 'gallery' && galleryTab) {
        this.galleryView.updateData(getAllLevels(), this.galleryItems, this.ugcWorks, galleryTab);
      }
    }
  }

  showToast(message: string): void {
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('visible');
      this.toastTimer = null;
    }, 2200);
  }
}
