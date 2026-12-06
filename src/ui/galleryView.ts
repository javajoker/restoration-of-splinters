import type { ArtifactCategory, LevelDefinition } from '../config/builtinLevels';
import {
  buildCategoryStats,
  buildNarrativeTimeline,
  enrichArtifactForGallery,
  GALLERY_CATEGORIES,
  type EnrichedArtifact,
  type GalleryDisciplineId,
  type GalleryEpochId,
} from '../core/catalog/galleryTaxonomy';
import type { GalleryItemRecord, SerializedSegment, UgcWorkRecord } from '../storage/db';
import { getLevelThumbUrl, getUgcThumbUrl, loadFullArtworkCanvas } from './thumbCache';

export type GalleryTab = 'all' | 'ugc' | GalleryDisciplineId | ArtifactCategory;
type ActiveCategoryTab = GalleryDisciplineId | 'ugc';
type GalleryViewMode = 'timeline' | 'grid';

export interface InspectorTarget {
  kind: 'level' | 'ugc';
  id: string;
  title: string;
  era: string;
  description: string;
  stars: 1 | 2 | 3;
  bestTimeSec: number;
  fragmentCount: number;
  cracks: SerializedSegment[];
  cracksDisplayWidth: number;
  cracksDisplayHeight: number;
  epochAct?: string;
  epochTitle?: string;
  disciplineName?: string;
  yearLabel?: string;
  level?: LevelDefinition;
  ugcWork?: UgcWorkRecord;
}

export interface GalleryCallbacks {
  onReplayLevel: (level: LevelDefinition) => void;
  onReplayUgc: (work: UgcWorkRecord) => void;
  onDeleteUgc: (ugcId: string) => Promise<void>;
  onSharePoster: (
    target: InspectorTarget,
    canvas: HTMLCanvasElement,
    showKintsugi: boolean
  ) => Promise<void>;
  onOpenUgcCreate: () => void;
}

interface GalleryLevelItem {
  id: string;
  order: number;
  name: string;
  era: string;
  category: string;
  description: string;
  unlocked: boolean;
  level: LevelDefinition;
  rec?: GalleryItemRecord;
}

function escapeHtml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}分${String(rem).padStart(2, '0')}秒` : `${rem}秒`;
}

function normalizeTab(tab?: GalleryTab): ActiveCategoryTab {
  if (!tab || tab === 'all') return 'all';
  if (tab === 'ugc') return 'ugc';
  if (tab === 'ceramic') return 'cn_ceramic';
  if (tab === 'oil' || tab === 'painting') return 'oil_painting';
  if (GALLERY_CATEGORIES.some((c) => c.id === tab)) {
    return tab as GalleryDisciplineId;
  }
  return 'all';
}

export class GalleryView {
  readonly listEl: HTMLDivElement;
  readonly inspectorEl: HTMLDivElement;

  private activeTab: ActiveCategoryTab = 'all';
  private viewMode: GalleryViewMode = 'timeline';
  private onlyCleared = false;
  private keyword = '';
  private activeEpochId: GalleryEpochId | '' = '';
  private pageLimit = 40;
  private expandedLanes: Record<string, boolean> = {};

  private cb: GalleryCallbacks;
  private enrichedLevels: EnrichedArtifact<GalleryLevelItem>[] = [];
  private galleryMap = new Map<string, GalleryItemRecord>();
  private ugcWorks: UgcWorkRecord[] = [];

  // Inspector zoom/pan state
  private currentTarget: InspectorTarget | null = null;
  private currentArtworkCanvas: HTMLCanvasElement | null = null;
  private showKintsugi = false;
  private scale = 1;
  private panX = 0;
  private panY = 0;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private lastTapTime = 0;
  private movedDuringPointer = false;
  private readonly lockedDialog: HTMLDialogElement;
  private pendingLockedAction: (() => void) | null = null;

  constructor(cb: GalleryCallbacks) {
    this.cb = cb;
    this.listEl = document.createElement('div');
    this.listEl.className = 'screen';
    this.listEl.innerHTML = `
      <div class="home-header">
        <div>
          <h1 class="brand-title" style="font-size:20px;">珍 宝 阁 · 文 明 长 卷</h1>
          <p class="brand-sub" data-gallery-count>已收录 0 件传世器物</p>
        </div>
        <button type="button" class="chip-btn" style="flex:0 0 auto;" data-new-ugc>＋ 私家印记</button>
      </div>

      <div class="gallery-cat-bar" data-gallery-cats></div>

      <div class="gallery-narrative-banner" data-narrative-banner>
        <div class="gn-head">
          <span class="gn-kicker" data-gn-kicker>纵观千年纪元 × 横览东西品类</span>
          <span class="gn-stat" data-gn-stat>已藏 0 / 0</span>
        </div>
        <p class="gn-tagline" data-gn-tagline></p>
        <div class="gn-progress-track">
          <div class="gn-progress-fill" data-gn-fill style="width:0%;"></div>
        </div>
      </div>

      <div class="gallery-controls" data-gallery-controls>
        <div class="g-mode-switch" role="group" aria-label="珍宝阁视图模式">
          <button type="button" class="g-mode-btn active" data-view-mode="timeline">时间轴</button>
          <button type="button" class="g-mode-btn" data-view-mode="grid">网格</button>
        </div>
        <button type="button" class="g-filter-chip" data-toggle-cleared>全部馆藏</button>
        <input
          type="search"
          class="g-search-input"
          placeholder="检索文物 / 朝代 / 品类…"
          data-gallery-search
        />
      </div>

      <div class="gallery-epoch-anchors" data-epoch-anchors></div>

      <div class="level-grid-wrap gallery-scroll-host" data-gallery-scroll>
        <div data-gallery-content></div>
      </div>
    `;

    this.inspectorEl = document.createElement('div');
    this.inspectorEl.className = 'screen inspector-screen';
    this.inspectorEl.innerHTML = `
      <div class="inspector-top">
        <button type="button" class="icon-btn" data-ins-back aria-label="返回珍宝阁">←</button>
        <div class="inspector-zoom-controls" role="group" aria-label="缩放控制">
          <button type="button" class="active" data-zoom-preset="1">100%</button>
          <button type="button" data-zoom-preset="2">200%</button>
          <button type="button" data-zoom-preset="3">300%</button>
        </div>
        <div class="state-toggle" role="group" aria-label="修复状态切换">
          <button type="button" class="active" data-state="flawless">无瑕原貌</button>
          <button type="button" data-state="kintsugi">金缮裂纹</button>
        </div>
      </div>
      <button type="button" class="zoom-indicator" data-zoom-badge title="点击复位 100%">100%</button>
      <div class="inspector-viewport" data-ins-viewport>
        <div class="inspector-canvas-stack" data-ins-stack>
          <img class="inspector-base-img" data-ins-img alt="藏品原貌" />
          <canvas class="inspector-kintsugi-canvas" data-ins-cracks></canvas>
        </div>
      </div>
      <div class="inspector-bottom">
        <div class="ins-curator-tags" data-ins-curator-tags></div>
        <div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;">
          <div style="font-family:var(--font-serif);font-size:18px;color:var(--gold-bright);" data-ins-title></div>
          <div class="stars-inline" style="font-size:14px;" data-ins-stars></div>
        </div>
        <div style="font-size:12px;color:var(--gold-main);margin-top:3px;" data-ins-meta></div>
        <p class="inspector-desc" data-ins-desc></p>
        <div style="display:flex;gap:8px;margin-top:10px;" data-ins-actions></div>
      </div>
    `;

    this.lockedDialog = document.createElement('dialog');
    this.lockedDialog.className = 'app-dialog';
    this.lockedDialog.innerHTML = `
      <div class="dialog-header">
        <h2 class="dialog-title">尚未修复此珍藏</h2>
        <button type="button" class="icon-btn" data-lock-close aria-label="关闭">✕</button>
      </div>
      <div class="dialog-body">
        <p class="dialog-hint" data-lock-msg style="font-size:13px;line-height:1.7;color:var(--text-main);"></p>
        <div style="display:flex;gap:10px;margin-top:8px;">
          <button type="button" class="btn" style="flex:1;" data-lock-cancel>暂不</button>
          <button type="button" class="btn btn-gold" style="flex:1.4;" data-lock-go>前往修复 →</button>
        </div>
      </div>
    `;
    this.listEl.appendChild(this.lockedDialog);
    this.lockedDialog
      .querySelector('[data-lock-close]')!
      .addEventListener('click', () => this.lockedDialog.close());
    this.lockedDialog
      .querySelector('[data-lock-cancel]')!
      .addEventListener('click', () => this.lockedDialog.close());
    this.lockedDialog.querySelector('[data-lock-go]')!.addEventListener('click', () => {
      const fn = this.pendingLockedAction;
      this.pendingLockedAction = null;
      this.lockedDialog.close();
      fn?.();
    });

    this.bindListEvents();
    this.bindInspectorEvents();
  }

  private bindListEvents(): void {
    this.listEl.querySelector('[data-new-ugc]')!.addEventListener('click', () => {
      this.cb.onOpenUgcCreate();
    });

    this.listEl.querySelectorAll<HTMLButtonElement>('[data-view-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.viewMode === 'grid' ? 'grid' : 'timeline';
        if (mode === this.viewMode) return;
        this.viewMode = mode;
        this.listEl.querySelectorAll<HTMLButtonElement>('[data-view-mode]').forEach((b) => {
          b.classList.toggle('active', b.dataset.viewMode === mode);
        });
        this.renderView();
      });
    });

    const clearedBtn = this.listEl.querySelector<HTMLButtonElement>('[data-toggle-cleared]')!;
    clearedBtn.addEventListener('click', () => {
      this.onlyCleared = !this.onlyCleared;
      this.pageLimit = 40;
      clearedBtn.classList.toggle('active', this.onlyCleared);
      clearedBtn.textContent = this.onlyCleared ? '✓ 仅已修复' : '全部馆藏';
      this.renderView();
    });

    const searchInput = this.listEl.querySelector<HTMLInputElement>('[data-gallery-search]')!;
    searchInput.addEventListener('input', () => {
      this.keyword = searchInput.value;
      this.pageLimit = 40;
      this.renderView();
    });
  }

  private bindInspectorEvents(): void {
    const viewport = this.inspectorEl.querySelector<HTMLElement>('[data-ins-viewport]')!;
    const stack = this.inspectorEl.querySelector<HTMLElement>('[data-ins-stack]')!;
    const crackCanvas = this.inspectorEl.querySelector<HTMLCanvasElement>('[data-ins-cracks]')!;
    const zoomBadge = this.inspectorEl.querySelector<HTMLElement>('[data-zoom-badge]')!;

    const applyTransform = () => {
      stack.style.transform = `translate3d(${this.panX}px, ${this.panY}px, 0) scale(${this.scale})`;
      const pct = Math.round(this.scale * 100);
      const isZoomed = this.scale > 1.05;
      zoomBadge.textContent = isZoomed ? `${pct}% · 复位` : `${pct}%`;
      this.inspectorEl.classList.toggle('zoom-fullscreen', isZoomed);
      this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-zoom-preset]').forEach((b) => {
        const preset = Number(b.dataset.zoomPreset || 1);
        const match =
          preset === 1
            ? this.scale <= 1.05
            : preset === 2
              ? this.scale > 1.05 && this.scale <= 2.3
              : this.scale > 2.3;
        b.classList.toggle('active', match);
      });
    };

    const resetTransform = () => {
      this.scale = 1;
      this.panX = 0;
      this.panY = 0;
      applyTransform();
    };

    this.inspectorEl.querySelector('[data-ins-back]')!.addEventListener('click', () => {
      if (this.scale > 1.05) {
        resetTransform();
        return;
      }
      this.closeInspector();
    });

    zoomBadge.addEventListener('click', () => {
      if (this.scale > 1.05) {
        resetTransform();
      }
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-zoom-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const targetScale = Number(btn.dataset.zoomPreset || 1);
        this.scale = Math.max(1, Math.min(3, targetScale));
        if (this.scale <= 1.05) {
          this.panX = 0;
          this.panY = 0;
        }
        applyTransform();
      });
    });

    this.inspectorEl.querySelectorAll<HTMLButtonElement>('[data-state]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.showKintsugi = btn.dataset.state === 'kintsugi';
        this.inspectorEl
          .querySelectorAll('[data-state]')
          .forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        crackCanvas.style.opacity = this.showKintsugi ? '1' : '0';
      });
    });

    viewport.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.12 : 0.89;
        this.scale = Math.max(1, Math.min(3, this.scale * factor));
        if (this.scale <= 1.02) {
          this.panX = 0;
          this.panY = 0;
        }
        applyTransform();
      },
      { passive: false }
    );

    viewport.addEventListener('pointerdown', (e) => {
      viewport.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      this.movedDuringPointer = false;
      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });

    viewport.addEventListener('pointermove', (e) => {
      const prev = this.activePointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      if (Math.hypot(dx, dy) > 3) this.movedDuringPointer = true;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
        const pts = [...this.activePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this.lastPinchDist > 10) {
          const ratio = dist / this.lastPinchDist;
          this.scale = Math.max(1, Math.min(3, this.scale * ratio));
        }
        this.lastPinchDist = dist;
        applyTransform();
      } else if (this.activePointers.size === 1 && this.scale > 1.02) {
        const maxPan = 220 * (this.scale - 1);
        this.panX = Math.max(-maxPan, Math.min(maxPan, this.panX + dx));
        this.panY = Math.max(-maxPan, Math.min(maxPan, this.panY + dy));
        applyTransform();
      }
    });

    const handleUp = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.lastPinchDist = 0;
      }
      if (this.activePointers.size === 0 && !this.movedDuringPointer) {
        const now = performance.now();
        if (now - this.lastTapTime < 280) {
          resetTransform();
          this.lastTapTime = 0;
        } else {
          this.lastTapTime = now;
          this.inspectorEl.classList.toggle('ui-clean');
        }
      }
    };

    viewport.addEventListener('pointerup', handleUp);
    viewport.addEventListener('pointercancel', handleUp);
  }

  updateData(
    levels: LevelDefinition[],
    galleryItems: GalleryItemRecord[],
    ugcWorks: UgcWorkRecord[],
    initialTab?: GalleryTab
  ): void {
    this.galleryMap.clear();
    for (const item of galleryItems) {
      this.galleryMap.set(item.levelId, item);
    }
    this.ugcWorks = ugcWorks;

    this.enrichedLevels = levels.map((level) => {
      const rec = this.galleryMap.get(level.id);
      return enrichArtifactForGallery<GalleryLevelItem>({
        id: level.id,
        order: level.order,
        name: level.name,
        era: level.era,
        category: level.category,
        description: level.description,
        unlocked: Boolean(rec),
        level,
        rec,
      });
    });

    if (initialTab) {
      this.activeTab = normalizeTab(initialTab);
    }

    const totalUnlocked = galleryItems.length + ugcWorks.filter((u) => u.cleared).length;
    this.listEl.querySelector('[data-gallery-count]')!.textContent =
      `已修复收录 ${totalUnlocked} / ${levels.length} 件 · 私家印记 ${ugcWorks.length} 件`;

    this.renderCategoryBar();
    this.renderView();
  }

  private selectCategory(tab: ActiveCategoryTab): void {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    this.pageLimit = 40;
    this.expandedLanes = {};
    this.renderCategoryBar();
    this.renderView();
    this.listEl.querySelector<HTMLElement>('[data-gallery-scroll]')?.scrollTo({ top: 0 });
  }

  private renderCategoryBar(): void {
    const bar = this.listEl.querySelector<HTMLElement>('[data-gallery-cats]')!;
    const stats = buildCategoryStats(this.enrichedLevels);
    const ugcCleared = this.ugcWorks.filter((w) => w.cleared).length;

    const pillsHtml = stats
      .map(
        (cat) => `
          <button
            type="button"
            class="g-cat-pill ${this.activeTab === cat.id ? 'active' : ''}"
            data-cat-id="${cat.id}"
          >
            <span class="g-cat-dot" style="background:${cat.accent};"></span>
            <span class="g-cat-name">${cat.name}</span>
            <span class="g-cat-count">${cat.clearedCount}/${cat.totalCount}</span>
          </button>
        `
      )
      .join('');

    const ugcPillHtml = `
      <button
        type="button"
        class="g-cat-pill ${this.activeTab === 'ugc' ? 'active' : ''}"
        data-cat-id="ugc"
      >
        <span class="g-cat-dot" style="background:#e06d5a;"></span>
        <span class="g-cat-name">私家印记</span>
        <span class="g-cat-count">${ugcCleared}/${this.ugcWorks.length}</span>
      </button>
    `;

    bar.innerHTML = pillsHtml + ugcPillHtml;
    bar.querySelectorAll<HTMLButtonElement>('[data-cat-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectCategory(btn.dataset.catId as ActiveCategoryTab);
      });
    });
  }

  private renderView(): void {
    const controlsEl = this.listEl.querySelector<HTMLElement>('[data-gallery-controls]')!;
    const anchorsEl = this.listEl.querySelector<HTMLElement>('[data-epoch-anchors]')!;
    const contentEl = this.listEl.querySelector<HTMLElement>('[data-gallery-content]')!;
    const kickerEl = this.listEl.querySelector<HTMLElement>('[data-gn-kicker]')!;
    const statEl = this.listEl.querySelector<HTMLElement>('[data-gn-stat]')!;
    const taglineEl = this.listEl.querySelector<HTMLElement>('[data-gn-tagline]')!;
    const fillEl = this.listEl.querySelector<HTMLElement>('[data-gn-fill]')!;

    if (this.activeTab === 'ugc') {
      controlsEl.style.display = 'none';
      anchorsEl.style.display = 'none';
      const ugcCleared = this.ugcWorks.filter((w) => w.cleared).length;
      const pct = this.ugcWorks.length > 0 ? Math.round((ugcCleared / this.ugcWorks.length) * 100) : 0;
      kickerEl.textContent = '私家印记 · 专属光阴馆';
      statEl.textContent = `已修复 ${ugcCleared} / ${this.ugcWorks.length}`;
      taglineEl.textContent = '导入个人相册珍贵画面，亲手摔碎并金缮复原，定格独一无二的器物记忆';
      fillEl.style.width = `${pct}%`;
      this.renderUgcGrid(contentEl);
      return;
    }

    controlsEl.style.display = 'flex';

    const stats = buildCategoryStats(this.enrichedLevels);
    const activeStat = stats.find((s) => s.id === this.activeTab) ?? stats[0];
    const progressPct =
      activeStat.totalCount > 0 ? Math.round((activeStat.clearedCount / activeStat.totalCount) * 100) : 0;

    kickerEl.textContent =
      this.activeTab === 'all'
        ? '纵观千年纪元 × 横览东西品类'
        : `${activeStat.name} · 千年演进脉络`;
    statEl.textContent = `已藏 ${activeStat.clearedCount} / ${activeStat.totalCount}`;
    taglineEl.textContent = activeStat.tagline;
    fillEl.style.width = `${progressPct}%`;

    const result = buildNarrativeTimeline(this.enrichedLevels, {
      activeCategory: this.activeTab,
      onlyCleared: this.onlyCleared,
      keyword: this.keyword,
      expandedLanes: this.expandedLanes,
      lanePreviewLimit: this.activeTab === 'all' ? 12 : 20,
    });

    if (this.viewMode === 'timeline') {
      if (result.sections.length > 1) {
        anchorsEl.style.display = 'flex';
        if (!result.sections.some((s) => s.id === this.activeEpochId)) {
          this.activeEpochId = result.sections[0].id;
        }
        anchorsEl.innerHTML = result.sections
          .map(
            (s) => `
              <button
                type="button"
                class="g-epoch-anchor ${this.activeEpochId === s.id ? 'active' : ''}"
                data-jump-epoch="${s.id}"
                data-anchor-id="${s.anchorId}"
              >
                <span class="gea-act">${s.act}</span>
                <span>${s.title}</span>
                <span class="gea-cnt">${s.totalCount}</span>
              </button>
            `
          )
          .join('');
        anchorsEl.querySelectorAll<HTMLButtonElement>('[data-jump-epoch]').forEach((btn) => {
          btn.addEventListener('click', () => {
            this.activeEpochId = btn.dataset.jumpEpoch as GalleryEpochId;
            anchorsEl
              .querySelectorAll<HTMLButtonElement>('[data-jump-epoch]')
              .forEach((b) => b.classList.toggle('active', b === btn));
            const targetEl = this.listEl.querySelector<HTMLElement>(`#${btn.dataset.anchorId}`);
            targetEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        });
      } else {
        anchorsEl.style.display = 'none';
      }

      this.renderTimeline(contentEl, result.sections);
    } else {
      anchorsEl.style.display = 'none';
      this.renderFlatGrid(contentEl, result.filteredItems);
    }
  }

  private renderTimeline(
    host: HTMLElement,
    sections: ReturnType<typeof buildNarrativeTimeline<GalleryLevelItem>>['sections']
  ): void {
    host.innerHTML = '';
    if (sections.length === 0) {
      host.innerHTML = `
        <div class="gallery-empty-panel">
          <div class="gep-title">当前筛选条件下暂无馆藏</div>
          <div class="gep-sub">${this.onlyCleared ? '去修复台复原一件珍宝后，它将点亮于此处时间轴' : '请尝试切换品类或清除检索关键词'}</div>
          <button type="button" class="chip-btn" style="flex:0 0 auto;margin-top:10px;" data-reset-gallery>重置筛选</button>
        </div>
      `;
      host.querySelector('[data-reset-gallery]')?.addEventListener('click', () => this.resetFilters());
      return;
    }

    const root = document.createElement('div');
    root.className = 'web-timeline-root';

    const spine = document.createElement('div');
    spine.className = 'web-timeline-spine';
    root.appendChild(spine);

    for (const sec of sections) {
      const block = document.createElement('section');
      block.className = 'web-epoch-block';
      block.id = sec.anchorId;

      block.innerHTML = `
        <div class="web-epoch-header">
          <div class="web-epoch-node"></div>
          <div class="web-epoch-card">
            <div class="wec-meta-row">
              <span class="wec-act-badge">${sec.act} · ${sec.milestone}</span>
              <span class="wec-period">${sec.periodLabel}</span>
            </div>
            <div class="wec-title-row">
              <h2 class="wec-title">${sec.title}</h2>
              <span class="wec-progress">已藏 ${sec.clearedCount} / ${sec.totalCount}</span>
            </div>
            <p class="wec-narrative">${sec.narrative}</p>
            <div class="wec-mini-bar">
              <div class="wec-mini-fill" style="width:${sec.progressPct}%;"></div>
            </div>
          </div>
        </div>
      `;

      const lanesWrap = document.createElement('div');
      lanesWrap.className = 'web-epoch-lanes';

      for (const lane of sec.lanes) {
        const laneEl = document.createElement('div');
        laneEl.className = 'web-discipline-lane';

        const headEl = document.createElement('div');
        headEl.className = 'wdl-head';
        headEl.innerHTML = `
          <div class="wdl-head-left">
            <span class="wdl-dot" style="background:${lane.accent};"></span>
            <span class="wdl-name">${lane.categoryName}</span>
            <span class="wdl-count">${lane.clearedCount}/${lane.totalCount} 件</span>
          </div>
          ${
            this.activeTab === 'all'
              ? `<button type="button" class="wdl-focus-btn" data-focus-cat="${lane.categoryId}">看此品类脉络 →</button>`
              : ''
          }
        `;
        headEl.querySelector<HTMLButtonElement>('[data-focus-cat]')?.addEventListener('click', () => {
          this.selectCategory(lane.categoryId);
        });
        laneEl.appendChild(headEl);

        const trackEl = document.createElement('div');
        trackEl.className = 'wdl-cards-track';

        for (const item of lane.items) {
          trackEl.appendChild(this.createLaneCard(item));
        }

        if (lane.hasMore) {
          const moreCard = document.createElement('button');
          moreCard.type = 'button';
          moreCard.className = 'wdl-more-card';
          moreCard.innerHTML = `
            <span class="wdl-more-plus">+${lane.remainingCount}</span>
            <span class="wdl-more-label">展开本栏全部</span>
            <span class="wdl-more-sub">共 ${lane.totalCount} 件</span>
          `;
          moreCard.addEventListener('click', () => {
            this.expandedLanes[lane.laneKey] = true;
            this.renderView();
          });
          trackEl.appendChild(moreCard);
        }

        laneEl.appendChild(trackEl);
        lanesWrap.appendChild(laneEl);
      }

      block.appendChild(lanesWrap);
      root.appendChild(block);
    }

    const epilogue = document.createElement('div');
    epilogue.className = 'web-timeline-epilogue';
    epilogue.innerHTML = `
      <span class="wte-dot"></span>
      <span>—— 五千年器物与丹青脉络至此合卷，静候下一件珍品复原归阁 ——</span>
    `;
    root.appendChild(epilogue);

    host.appendChild(root);
  }

  private createLaneCard(item: EnrichedArtifact<GalleryLevelItem>): HTMLButtonElement {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `wdl-card ${item.unlocked ? 'unlocked' : 'locked'}`;
    const thumbUrl = getLevelThumbUrl(item.level);
    const orderText = String(item.order).padStart(3, '0');
    const isPainting = item.category === 'oil' || item.category === 'painting';
    const starsStr = item.rec ? '★'.repeat(item.rec.bestStars) : '';

    card.innerHTML = `
      <div class="wdl-thumb-box ${isPainting ? 'painting' : 'ceramic'}">
        <img src="${thumbUrl}" alt="${escapeHtml(item.name)}" loading="lazy" decoding="async" class="${item.unlocked ? '' : 'wdl-locked-img'}" />
        ${item.unlocked ? '' : '<div class="wdl-lock-overlay"><span class="wdl-lock-icon">🔒</span><span class="wdl-lock-pill">待修复</span></div>'}
        <span class="wdl-year-badge">${escapeHtml(item.yearLabel)}</span>
        ${
          item.unlocked
            ? `<span class="wdl-star-badge">${starsStr}</span>`
            : `<span class="wdl-order-badge">No.${orderText}</span>`
        }
      </div>
      <div class="wdl-card-body">
        <div class="wdl-card-title">${escapeHtml(item.unlocked ? item.name : `未收录珍品 · ${orderText}`)}</div>
        <div class="wdl-card-sub">${escapeHtml(item.unlocked ? item.era : `${item.level.fragmentCount}片 · 点击修复`)}</div>
      </div>
    `;
    card.addEventListener('click', () => this.handleArtifactClick(item));
    return card;
  }

  private renderFlatGrid(
    host: HTMLElement,
    filteredItems: EnrichedArtifact<GalleryLevelItem>[]
  ): void {
    host.innerHTML = '';
    if (filteredItems.length === 0) {
      host.innerHTML = `
        <div class="gallery-empty-panel">
          <div class="gep-title">当前筛选条件下暂无馆藏</div>
          <button type="button" class="chip-btn" style="flex:0 0 auto;margin-top:10px;" data-reset-gallery>重置筛选</button>
        </div>
      `;
      host.querySelector('[data-reset-gallery]')?.addEventListener('click', () => this.resetFilters());
      return;
    }

    const sorted = filteredItems.slice().sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
      if (a.year !== b.year) return a.year - b.year;
      return a.order - b.order;
    });

    const visible = sorted.slice(0, this.pageLimit);
    const grid = document.createElement('div');
    grid.className = 'level-grid';
    const frag = document.createDocumentFragment();

    for (const item of visible) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `level-card ${item.unlocked ? 'cleared' : ''}`;
      const thumbUrl = getLevelThumbUrl(item.level);
      const orderText = String(item.order).padStart(3, '0');
      card.innerHTML = `
        <div class="level-thumb-box">
          <img src="${thumbUrl}" alt="${escapeHtml(item.name)}" loading="lazy" decoding="async" class="${item.unlocked ? '' : 'gallery-locked-img'}" />
          <span class="level-badge">${escapeHtml(item.yearLabel)} · ${orderText}</span>
          ${item.unlocked ? '<span class="seal-cleared">缮</span>' : ''}
        </div>
        <div class="level-card-body">
          <div class="level-card-name">${escapeHtml(item.unlocked ? item.name : `未收录珍品 · No.${orderText}`)}</div>
          <div class="level-card-meta">
            <span>${escapeHtml(item.unlocked ? `${item.epochTitle} · ${item.disciplineShort}` : `${item.epochTitle} · ${item.level.fragmentCount}片`)}</span>
            <span class="stars-inline">${item.rec ? '★'.repeat(item.rec.bestStars) : '☆☆☆'}</span>
          </div>
        </div>
      `;
      card.addEventListener('click', () => this.handleArtifactClick(item));
      frag.appendChild(card);
    }

    const remaining = sorted.length - visible.length;
    if (remaining > 0) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'load-more-btn';
      moreBtn.textContent = `加载更多珍品（剩余 ${remaining} 件）`;
      moreBtn.addEventListener('click', () => {
        this.pageLimit += 40;
        this.renderView();
      });
      frag.appendChild(moreBtn);
    }

    grid.appendChild(frag);
    host.appendChild(grid);
  }

  private renderUgcGrid(host: HTMLElement): void {
    host.innerHTML = '';
    const grid = document.createElement('div');
    grid.className = 'level-grid';

    if (this.ugcWorks.length === 0) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">尚未创建私家印记。<br/>点击右上角「＋ 私家印记」导入相册照片，亲手摔碎并金缮珍藏。</div>`;
      host.appendChild(grid);
      return;
    }

    for (const work of this.ugcWorks) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `level-card ${work.cleared ? 'cleared' : ''}`;
      const thumbUrl = getUgcThumbUrl(work);
      const stars = work.bestStars ? '★'.repeat(work.bestStars) : '修复中';
      card.innerHTML = `
        <div class="level-thumb-box">
          <img src="${thumbUrl}" alt="${escapeHtml(work.name)}" />
          <span class="level-badge">${work.fragmentCount}片</span>
          ${work.cleared ? '<span class="seal-cleared">藏</span>' : ''}
        </div>
        <div class="level-card-body">
          <div class="level-card-name">${escapeHtml(work.name)}</div>
          <div class="level-card-meta">
            <span>${work.cleared ? formatDuration(work.bestTimeSec ?? 0) : '点击继续/重玩'}</span>
            <span class="stars-inline">${stars}</span>
          </div>
        </div>
      `;
      card.addEventListener('click', () => {
        if (work.cleared) {
          void this.openInspector({
            kind: 'ugc',
            id: work.ugcId,
            title: work.name,
            era: '私家印记 · 自定义藏品',
            description: `本地相册珍藏，共 ${work.fragmentCount} 片碎境修复而成。`,
            stars: work.bestStars ?? 3,
            bestTimeSec: work.bestTimeSec ?? 0,
            fragmentCount: work.fragmentCount,
            cracks: work.latestCracks ?? [],
            cracksDisplayWidth: work.latestDisplayWidth ?? work.width,
            cracksDisplayHeight: work.latestDisplayHeight ?? work.height,
            epochAct: '私家典藏',
            epochTitle: '专属印记',
            disciplineName: '私家印记',
            ugcWork: work,
          });
        } else {
          this.openLockedPrompt(
            `私家印记《${work.name}》尚未修复完成，暂无法查看高清细节。请先前往修复台完成拼合复原！`,
            () => this.cb.onReplayUgc(work)
          );
        }
      });
      grid.appendChild(card);
    }

    host.appendChild(grid);
  }

  private handleArtifactClick(item: EnrichedArtifact<GalleryLevelItem>): void {
    const orderText = String(item.order).padStart(3, '0');
    if (item.unlocked && item.rec) {
      void this.openInspector({
        kind: 'level',
        id: item.id,
        title: item.name,
        era: item.era,
        description: item.description,
        stars: item.rec.bestStars,
        bestTimeSec: item.rec.bestTimeSec,
        fragmentCount: item.level.fragmentCount,
        cracks: item.rec.latestCracks,
        cracksDisplayWidth: item.rec.latestDisplayWidth,
        cracksDisplayHeight: item.rec.latestDisplayHeight,
        epochAct: item.epochAct,
        epochTitle: item.epochTitle,
        disciplineName: item.disciplineName,
        yearLabel: item.yearLabel,
        level: item.level,
      });
    } else {
      this.openLockedPrompt(
        `No.${orderText}（${item.epochTitle} · ${item.disciplineName}）尚未通关修复，暂无法查看高清细节与馆藏赏析。请先前往修复台完成拼合复原！`,
        () => this.cb.onReplayLevel(item.level)
      );
    }
  }

  private resetFilters(): void {
    this.activeTab = 'all';
    this.onlyCleared = false;
    this.keyword = '';
    this.pageLimit = 40;
    this.expandedLanes = {};

    const clearedBtn = this.listEl.querySelector<HTMLButtonElement>('[data-toggle-cleared]');
    if (clearedBtn) {
      clearedBtn.classList.remove('active');
      clearedBtn.textContent = '全部馆藏';
    }
    const searchInput = this.listEl.querySelector<HTMLInputElement>('[data-gallery-search]');
    if (searchInput) {
      searchInput.value = '';
    }
    this.renderCategoryBar();
    this.renderView();
  }

  private openLockedPrompt(message: string, onConfirm: () => void): void {
    this.pendingLockedAction = onConfirm;
    this.lockedDialog.querySelector('[data-lock-msg]')!.textContent = message;
    if (!this.lockedDialog.open) {
      this.lockedDialog.showModal();
    }
  }

  async openInspector(target: InspectorTarget): Promise<void> {
    this.currentTarget = target;
    this.showKintsugi = false;
    this.scale = 1;
    this.panX = 0;
    this.panY = 0;
    this.inspectorEl.classList.remove('ui-clean', 'zoom-fullscreen');

    const imgEl = this.inspectorEl.querySelector<HTMLImageElement>('[data-ins-img]')!;
    const crackCanvas = this.inspectorEl.querySelector<HTMLCanvasElement>('[data-ins-cracks]')!;
    const stack = this.inspectorEl.querySelector<HTMLElement>('[data-ins-stack]')!;
    const zoomBadge = this.inspectorEl.querySelector<HTMLElement>('[data-zoom-badge]')!;

    stack.style.transform = 'translate3d(0px, 0px, 0) scale(1)';
    zoomBadge.textContent = '100%';
    crackCanvas.style.opacity = '0';

    this.inspectorEl.querySelectorAll('[data-state]').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.state === 'flawless');
    });

    const tagsEl = this.inspectorEl.querySelector<HTMLElement>('[data-ins-curator-tags]')!;
    const tagBits: string[] = [];
    if (target.epochAct && target.epochTitle) {
      tagBits.push(`<span class="ins-ctag">${escapeHtml(`${target.epochAct} · ${target.epochTitle}`)}</span>`);
    }
    if (target.disciplineName) {
      tagBits.push(`<span class="ins-ctag gold">${escapeHtml(target.disciplineName)}</span>`);
    }
    if (target.yearLabel) {
      tagBits.push(`<span class="ins-ctag">${escapeHtml(target.yearLabel)}</span>`);
    }
    tagsEl.innerHTML = tagBits.join('');

    this.inspectorEl.querySelector('[data-ins-title]')!.textContent = target.title;
    this.inspectorEl.querySelector('[data-ins-stars]')!.textContent =
      '★'.repeat(target.stars) + '☆'.repeat(3 - target.stars);
    this.inspectorEl.querySelector('[data-ins-meta]')!.textContent =
      `${target.era} · 最佳 ${formatDuration(target.bestTimeSec)} · 双指/滚轮可放大至 300%`;
    this.inspectorEl.querySelector('[data-ins-desc]')!.textContent = target.description;

    const actions = this.inspectorEl.querySelector<HTMLElement>('[data-ins-actions]')!;
    actions.innerHTML = `
      <button type="button" class="btn" data-ins-share>分享长图</button>
      <button type="button" class="btn btn-gold" data-ins-reshuffle>重新摔碎</button>
      ${target.kind === 'ugc' ? '<button type="button" class="btn" style="flex:0 0 auto;color:#f08878;" data-ins-del>删除</button>' : ''}
    `;

    actions.querySelector('[data-ins-share]')!.addEventListener('click', () => {
      if (this.currentTarget && this.currentArtworkCanvas) {
        void this.cb.onSharePoster(this.currentTarget, this.currentArtworkCanvas, this.showKintsugi);
      }
    });
    actions.querySelector('[data-ins-reshuffle]')!.addEventListener('click', () => {
      this.closeInspector();
      if (target.kind === 'level' && target.level) {
        this.cb.onReplayLevel(target.level);
      } else if (target.kind === 'ugc' && target.ugcWork) {
        this.cb.onReplayUgc(target.ugcWork);
      }
    });
    actions.querySelector('[data-ins-del]')?.addEventListener('click', async () => {
      if (target.kind === 'ugc') {
        this.closeInspector();
        await this.cb.onDeleteUgc(target.id);
      }
    });

    const fullCanvas = await loadFullArtworkCanvas(
      target.kind === 'level'
        ? { kind: 'level', level: target.level! }
        : { kind: 'ugc', work: target.ugcWork! }
    );
    this.currentArtworkCanvas = fullCanvas;
    imgEl.src = fullCanvas.toDataURL('image/png');

    crackCanvas.width = fullCanvas.width;
    crackCanvas.height = fullCanvas.height;
    const ctx = crackCanvas.getContext('2d')!;
    ctx.clearRect(0, 0, crackCanvas.width, crackCanvas.height);

    if (target.cracks.length > 0) {
      const sx = fullCanvas.width / Math.max(1, target.cracksDisplayWidth);
      const sy = fullCanvas.height / Math.max(1, target.cracksDisplayHeight);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.strokeStyle = 'rgba(84, 54, 14, 0.78)';
      ctx.lineWidth = Math.max(4, fullCanvas.width * 0.008);
      ctx.beginPath();
      for (const s of target.cracks) {
        ctx.moveTo(s.ax * sx, s.ay * sy);
        ctx.lineTo(s.bx * sx, s.by * sy);
      }
      ctx.stroke();

      ctx.strokeStyle = '#EAC16B';
      ctx.lineWidth = Math.max(2.2, fullCanvas.width * 0.0046);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 248, 224, 0.75)';
      ctx.lineWidth = Math.max(1, fullCanvas.width * 0.0018);
      ctx.stroke();
    }

    this.inspectorEl.classList.add('active');
  }

  closeInspector(): void {
    this.inspectorEl.classList.remove('active', 'zoom-fullscreen', 'ui-clean');
  }
}
