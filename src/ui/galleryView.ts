import type { ArtifactCategory, LevelDefinition } from '../config/builtinLevels';
import type { GalleryItemRecord, SerializedSegment, UgcWorkRecord } from '../storage/db';
import { getLevelThumbUrl, getUgcThumbUrl, loadFullArtworkCanvas } from './thumbCache';

export type GalleryTab = 'all' | ArtifactCategory;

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
  level?: LevelDefinition;
  ugcWork?: UgcWorkRecord;
}

export interface GalleryCallbacks {
  onReplayLevel: (level: LevelDefinition) => void;
  onReplayUgc: (work: UgcWorkRecord) => void;
  onDeleteUgc: (ugcId: string) => Promise<void>;
  onSharePoster: (target: InspectorTarget, canvas: HTMLCanvasElement, showKintsugi: boolean) => Promise<void>;
  onOpenUgcCreate: () => void;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}分${String(rem).padStart(2, '0')}秒` : `${rem}秒`;
}

export class GalleryView {
  readonly listEl: HTMLDivElement;
  readonly inspectorEl: HTMLDivElement;
  private activeTab: GalleryTab = 'all';
  private pageLimit = 40;
  private cb: GalleryCallbacks;
  private levels: LevelDefinition[] = [];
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
          <h1 class="brand-title" style="font-size:20px;">珍 宝 阁</h1>
          <p class="brand-sub" data-gallery-count>已收录 0 件传世器物</p>
        </div>
        <button type="button" class="chip-btn" style="flex:0 0 auto;" data-new-ugc>＋ 私家印记</button>
      </div>
      <div class="gallery-tabs" data-gallery-tabs>
        <button type="button" class="gallery-tab active" data-tab="all">全部藏品</button>
        <button type="button" class="gallery-tab" data-tab="ceramic">陶瓷器物</button>
        <button type="button" class="gallery-tab" data-tab="painting">传世书画</button>
        <button type="button" class="gallery-tab" data-tab="oil">古典油画</button>
        <button type="button" class="gallery-tab" data-tab="ugc">私家印记</button>
      </div>
      <div class="level-grid-wrap">
        <div class="level-grid" data-gallery-grid></div>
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
    this.lockedDialog.querySelector('[data-lock-close]')!.addEventListener('click', () => this.lockedDialog.close());
    this.lockedDialog.querySelector('[data-lock-cancel]')!.addEventListener('click', () => this.lockedDialog.close());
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
    this.listEl.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab as GalleryTab;
        this.pageLimit = 40;
        this.listEl.querySelectorAll('[data-tab]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.renderGrid();
        this.listEl.querySelector('.level-grid-wrap')?.scrollTo({ top: 0 });
      });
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
          preset === 1 ? this.scale <= 1.05 : preset === 2 ? this.scale > 1.05 && this.scale <= 2.3 : this.scale > 2.3;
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
        this.inspectorEl.querySelectorAll('[data-state]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        crackCanvas.style.opacity = this.showKintsugi ? '1' : '0';
      });
    });

    // PC 滚轮缩放（100% ~ 300%）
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

    // 移动端双指缩放 + 单指平移 + 双击复位 + 单击纯净无 UI 赏玩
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
    this.levels = levels;
    this.galleryMap.clear();
    for (const item of galleryItems) {
      this.galleryMap.set(item.levelId, item);
    }
    this.ugcWorks = ugcWorks;
    if (initialTab) {
      this.activeTab = initialTab;
      this.listEl.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => {
        b.classList.toggle('active', b.dataset.tab === initialTab);
      });
    }

    const totalUnlocked = galleryItems.length + ugcWorks.filter((u) => u.cleared).length;
    this.listEl.querySelector('[data-gallery-count]')!.textContent =
      `已收录 ${totalUnlocked} 件珍品 · 私家印记 ${ugcWorks.length} 件`;

    this.renderGrid();
  }

  private renderGrid(): void {
    const grid = this.listEl.querySelector<HTMLElement>('[data-gallery-grid]')!;
    grid.innerHTML = '';

    if (this.activeTab === 'ugc') {
      if (this.ugcWorks.length === 0) {
        grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">尚未创建私家印记。<br/>点击右上角「＋ 私家印记」导入相册照片，亲手摔碎并金缮珍藏。</div>`;
        return;
      }
      for (const work of this.ugcWorks) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'level-card';
        const thumbUrl = getUgcThumbUrl(work);
        const stars = work.bestStars ? '★'.repeat(work.bestStars) : '修复中';
        card.innerHTML = `
          <div class="level-thumb-box">
            <img src="${thumbUrl}" alt="${work.name}" />
            <span class="level-badge">${work.fragmentCount}片</span>
            ${work.cleared ? '<span class="seal-cleared">藏</span>' : ''}
          </div>
          <div class="level-card-body">
            <div class="level-card-name">${work.name}</div>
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
      return;
    }

    const filteredLevels = (
      this.activeTab === 'all'
        ? [...this.levels]
        : this.levels.filter((l) => l.category === this.activeTab)
    ).sort((a, b) => {
      // 已解锁藏品置顶优先赏玩
      const aUnlocked = this.galleryMap.has(a.id) ? 0 : 1;
      const bUnlocked = this.galleryMap.has(b.id) ? 0 : 1;
      return aUnlocked - bUnlocked || a.order - b.order;
    });

    const visibleLevels = filteredLevels.slice(0, this.pageLimit);
    const frag = document.createDocumentFragment();

    for (const level of visibleLevels) {
      const rec = this.galleryMap.get(level.id);
      const unlocked = Boolean(rec);
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card';
      const thumbUrl = getLevelThumbUrl(level);
      card.innerHTML = `
        <div class="level-thumb-box">
          <img src="${thumbUrl}" alt="${level.name}" loading="lazy" decoding="async" class="${unlocked ? '' : 'gallery-locked-img'}" />
          <span class="level-badge">No.${String(level.order).padStart(3, '0')}</span>
          ${unlocked ? '<span class="seal-cleared">缮</span>' : ''}
        </div>
        <div class="level-card-body">
          <div class="level-card-name">${unlocked ? level.name : '未收录珍品'}</div>
          <div class="level-card-meta">
            <span>${unlocked ? formatDuration(rec!.bestTimeSec) : `${level.fragmentCount}片 · 待修复`}</span>
            <span class="stars-inline">${unlocked ? '★'.repeat(rec!.bestStars) : '☆☆☆'}</span>
          </div>
        </div>
      `;
      card.addEventListener('click', () => {
        if (unlocked && rec) {
          void this.openInspector({
            kind: 'level',
            id: level.id,
            title: level.name,
            era: level.era,
            description: level.description,
            stars: rec.bestStars,
            bestTimeSec: rec.bestTimeSec,
            fragmentCount: level.fragmentCount,
            cracks: rec.latestCracks,
            cracksDisplayWidth: rec.latestDisplayWidth,
            cracksDisplayHeight: rec.latestDisplayHeight,
            level,
          });
        } else {
          this.openLockedPrompt(
            `No.${String(level.order).padStart(3, '0')} 藏品尚未通关修复，暂无法查看高清细节与馆藏赏析。请先前往修复台完成拼合复原！`,
            () => this.cb.onReplayLevel(level)
          );
        }
      });
      frag.appendChild(card);
    }

    const remaining = filteredLevels.length - visibleLevels.length;
    if (remaining > 0) {
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'load-more-btn';
      moreBtn.textContent = `加载更多珍品（剩余 ${remaining} 件）`;
      moreBtn.addEventListener('click', () => {
        this.pageLimit += 40;
        this.renderGrid();
      });
      frag.appendChild(moreBtn);
    }
    grid.appendChild(frag);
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

    // 绘制与原图等比例的金缮裂纹层，确保放大至 300% 时依然清晰锐利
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
