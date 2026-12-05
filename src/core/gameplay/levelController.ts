import { Graphics, Sprite, Texture } from 'pixi.js';
import type { LevelDefinition } from '../../config/builtinLevels';
import type { GameConfig } from '../../config/gameConfig';
import { getTablePreset } from '../../config/tables';
import type { IPlatformAdapter } from '../../platform/adapter';
import { AccidentIntroScene } from '../../render/accidentIntroScene';
import {
  buildBatchedFragmentsGeometry,
  createGroupVisual,
  redrawGroupBevel,
  redrawGroupShadow,
  syncGroupVisualTransform,
  type GroupVisual,
} from '../../render/fragmentMesh';
import { drawDetectionHalo } from '../../render/haloRenderer';
import { redrawKintsugiSeams } from '../../render/kintsugiVfx';
import type { PixiGameStage } from '../../render/pixiStage';
import { generateProceduralArtwork } from '../../render/proceduralArt';
import type { SaveProgressRecord, SerializedSegment } from '../../storage/db';
import {
  fetchLevelImageWithProgress,
  type AssetLoadProgress,
} from '../catalog/webCatalogClient';
import { extractContourFromSource, scaleNormalizedContour } from '../geometry/contour';
import {
  transformPoint,
  wrapAngleRad,
  type Polygon,
  type Segment,
} from '../geometry/types';
import { generateVoronoiShatter } from '../geometry/voronoiShatter';
import {
  clampGroupToSafeBounds,
  createScatterVelocities,
  stepScatterPhysics,
  type SafeBounds,
  type ShardVelocity,
} from '../physics/fallAndScatter';
import { CompositeManager } from './compositeGroup';
import { CooldownTracker, HintAssistant } from './hintSystem';
import {
  calculateStarRating,
  restoreManagerFromSnapshot,
  serializeProgressSnapshot,
  type StarRatingResult,
} from './scoringAndSave';
import { computeTidyLayoutPlan } from './tidyLayout';

export type SessionPhase =
  | 'idle'
  | 'showcase'
  | 'falling'
  | 'scattering'
  | 'assembling'
  | 'victory_anim'
  | 'cleared';

export interface HudSnapshot {
  phase: SessionPhase;
  levelId: string;
  levelName: string;
  mergedCount: number;
  totalMergesRequired: number;
  elapsedSec: number;
  moveCount: number;
  hintUsedCount: number;
  hintCooldownRemaining: number;
  hintCooldownTotal: number;
  tidyCooldownRemaining: number;
  tidyCooldownTotal: number;
  allowRotation: boolean;
  hasActiveTargetForRotate: boolean;
  introCaption: string;
}

export interface VictoryPayload {
  level: LevelDefinition;
  stars: 1 | 2 | 3;
  rating: StarRatingResult;
  elapsedSec: number;
  moveCount: number;
  hintUsedCount: number;
  cracks: SerializedSegment[];
  displayWidth: number;
  displayHeight: number;
  artworkCanvas: HTMLCanvasElement;
}

export interface GameAudioHooks {
  playImpact?(tableId: GameConfig['table_material']): void;
  playPickup?(): void;
  playRotate?(): void;
  playSnap?(): void;
  playTidy?(): void;
  playHint?(): void;
  playVictory?(): void;
}

interface SnapAnim {
  movingGroupId: number;
  targetGroupId: number;
  fromTx: number;
  fromTy: number;
  fromRot: number;
  toTx: number;
  toTy: number;
  toRot: number;
  elapsed: number;
  duration: number;
  chainDepth: number;
}

interface RotateAnim {
  groupId: number;
  fromRot: number;
  deltaRot: number;
  appliedRot: number;
  elapsed: number;
  duration: number;
}

interface TidyAnimItem {
  groupId: number;
  fromTx: number;
  fromTy: number;
  toTx: number;
  toTy: number;
}

interface TidyAnim {
  items: TidyAnimItem[];
  elapsed: number;
  duration: number;
}

interface VictoryAnim {
  groupId: number;
  fromTx: number;
  fromTy: number;
  fromRot: number;
  fromScale: number;
  toTx: number;
  toTy: number;
  toScale: number;
  elapsed: number;
  duration: number;
}

export class LevelController {
  private readonly stage: PixiGameStage;
  private readonly platform: IPlatformAdapter;
  private audioHooks: GameAudioHooks;

  private config: GameConfig;
  private currentLevel: LevelDefinition | null = null;
  private phase: SessionPhase = 'idle';
  private paused = false;

  private artworkCanvas: HTMLCanvasElement | null = null;
  private artworkTexture: Texture | null = null;
  private displayWidth = 260;
  private displayHeight = 260;
  private originX = 65;
  private originY = 160;

  private manager: CompositeManager | null = null;
  private visuals = new Map<number, GroupVisual>();

  // Drop & scatter state
  private accidentIntro: AccidentIntroScene | null = null;
  private victorySprite: Sprite | null = null;
  private victoryShadow: Graphics | null = null;
  private scatterVelocities: ShardVelocity[] = [];

  // Pointer gesture state
  private activePointerId: number | null = null;
  private pointerState: 'idle' | 'pressing' | 'selected_hold' | 'dragging' = 'idle';
  private activeGroupId: number | null = null;
  private lastTouchedGroupId: number | null = null;
  private pointerDownPos: [number, number] = [0, 0];
  private pointerLastPos: [number, number] = [0, 0];
  private pointerDownTimeMs = 0;
  private longPressTimer: number | null = null;
  private currentProximityScore = 0;

  // Active animations
  private snapAnim: SnapAnim | null = null;
  private rotateAnim: RotateAnim | null = null;
  private tidyAnim: TidyAnim | null = null;
  private victoryAnim: VictoryAnim | null = null;

  // Assistants & timers
  private hintAssistant: HintAssistant;
  private tidyCooldown: CooldownTracker;
  private elapsedSec = 0;
  private moveCount = 0;
  private hintUsedCount = 0;
  private totalTimeSec = 0;
  private hudEmitAccum = 0;

  // Callbacks
  private onHudUpdate: ((snapshot: HudSnapshot) => void) | null = null;
  private onVictory: ((payload: VictoryPayload) => void) | null = null;
  private onAutoSave: ((record: SaveProgressRecord) => void) | null = null;

  private tickerFn: (() => void) | null = null;
  private pointerBound = false;

  constructor(
    stage: PixiGameStage,
    platform: IPlatformAdapter,
    initialConfig: GameConfig,
    audioHooks: GameAudioHooks = {}
  ) {
    this.stage = stage;
    this.platform = platform;
    this.config = { ...initialConfig };
    this.audioHooks = audioHooks;
    this.hintAssistant = new HintAssistant(this.config.hint_cooldown_seconds);
    this.tidyCooldown = new CooldownTracker(this.config.tidy_cooldown_seconds);

    this.platform.setVisualFallbackShakeHandler((intensity) => {
      this.stage.triggerScreenShake(2.5 + intensity * 3.5, 0.12);
    });
    this.stage.setOnResize((w, h) => {
      this.accidentIntro?.layout(w, h);
    });
  }

  setAudioHooks(hooks: GameAudioHooks): void {
    this.audioHooks = hooks;
  }

  setCallbacks(cbs: {
    onHudUpdate?: (snapshot: HudSnapshot) => void;
    onVictory?: (payload: VictoryPayload) => void;
    onAutoSave?: (record: SaveProgressRecord) => void;
  }): void {
    this.onHudUpdate = cbs.onHudUpdate ?? null;
    this.onVictory = cbs.onVictory ?? null;
    this.onAutoSave = cbs.onAutoSave ?? null;
  }

  getCurrentPhase(): SessionPhase {
    return this.phase;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  /**
   * 实时应用配置热更新（桌案材质、金缮开关、外延框宽度、CD 冷却时间、旋转开关等）
   */
  async applyLiveConfig(nextConfig: GameConfig): Promise<void> {
    const prevTable = this.config.table_material;
    const prevHalo = this.config.halo_expand_range;
    const prevKintsugi = this.config.kintsugi_effect;

    this.config = { ...nextConfig };
    this.hintAssistant.setCooldownSeconds(this.config.hint_cooldown_seconds);
    this.tidyCooldown.setCooldownSec(this.config.tidy_cooldown_seconds);

    if (prevTable !== this.config.table_material) {
      await this.stage.setTableMaterial(this.config.table_material);
    }
    if (this.manager && Math.abs(prevHalo - this.config.halo_expand_range) > 0.1) {
      this.manager.setHaloExpandRange(this.config.halo_expand_range);
    }
    if (this.manager && prevKintsugi !== this.config.kintsugi_effect) {
      for (const [gid, vis] of this.visuals.entries()) {
        const segs = this.manager.getGroupSealedSegments(gid);
        redrawKintsugiSeams(vis.seamGfx, segs, this.config.kintsugi_effect);
      }
    }
    this.emitHud();
  }

  private getSafeBounds(): SafeBounds {
    const padX = 24;
    const topReserve = Math.max(72, Math.round(this.stage.stageHeight * 0.095));
    const bottomReserve = Math.max(92, Math.round(this.stage.stageHeight * 0.135));
    return {
      minX: padX,
      minY: topReserve,
      maxX: Math.max(padX + 80, this.stage.stageWidth - padX),
      maxY: Math.max(topReserve + 120, this.stage.stageHeight - bottomReserve),
    };
  }

  /**
   * 启动新关卡或从存档快照恢复
   */
  async startLevel(
    level: LevelDefinition,
    config: GameConfig,
    savedRecord?: SaveProgressRecord,
    onLoadProgress?: (p: AssetLoadProgress) => void
  ): Promise<void> {
    this.cleanupCurrentSession();
    this.stage.syncSizeNow();
    this.currentLevel = level;
    this.config = { ...config };
    this.paused = false;

    this.hintAssistant = new HintAssistant(this.config.hint_cooldown_seconds);
    this.tidyCooldown = new CooldownTracker(this.config.tidy_cooldown_seconds);
    await this.stage.setTableMaterial(this.config.table_material);

    // 1. 加载或生成高清艺术品源画布（向 UI 实时汇报 0~100% 关卡资源加载进度）
    const loaded = await this.loadLevelArtworkCanvas(level, onLoadProgress);
    this.artworkCanvas = loaded.canvas;
    this.artworkTexture = Texture.from(loaded.canvas);

    // 计算操作台中央 80% 安全区内的展品适中显示尺寸，确保各碎片大小适中、手指易选中
    const safe = this.getSafeBounds();
    const safeW = safe.maxX - safe.minX;
    const safeH = safe.maxY - safe.minY;
    const maxW = safeW * 0.8;
    const maxH = safeH * 0.66;
    const scale = Math.min(maxW / loaded.width, maxH / loaded.height);
    this.displayWidth = Math.round(loaded.width * scale);
    this.displayHeight = Math.round(loaded.height * scale);
    this.originX = Math.round(safe.minX + (safeW - this.displayWidth) * 0.5);
    this.originY = Math.round(safe.minY + (safeH - this.displayHeight) * 0.5);

    if (savedRecord && savedRecord.fragments.length >= 4) {
      // 从中途存档无缝恢复
      this.displayWidth = savedRecord.displayWidth;
      this.displayHeight = savedRecord.displayHeight;
      this.originX = Math.round((this.stage.stageWidth - this.displayWidth) * 0.5);
      this.originY = Math.round((this.stage.stageHeight - this.displayHeight) * 0.46);
      this.elapsedSec = savedRecord.elapsedSec;
      this.moveCount = savedRecord.moveCount;
      this.hintUsedCount = savedRecord.hintUsedCount;
      this.config.allow_rotation = savedRecord.allowRotation;

      this.manager = restoreManagerFromSnapshot(savedRecord, this.config.halo_expand_range);
      this.buildAllGroupVisuals();
      this.phase = 'assembling';
    } else {
      // 新局：生成 Voronoi 碎片，先播放完整展品悬停展示 → 俯视伪3D下坠 → 撞击破碎
      let boundary: Polygon | undefined;
      if (loaded.contourPolygon) {
        boundary = scaleNormalizedContour(
          loaded.contourPolygon,
          this.displayWidth,
          this.displayHeight
        );
      }

      const seed = Math.floor(Math.random() * 0xffffffff);
      const shatter = generateVoronoiShatter({
        width: this.displayWidth,
        height: this.displayHeight,
        fragmentCount: level.fragmentCount,
        boundary,
        seed,
        haloExpandRange: this.config.halo_expand_range,
      });

      this.manager = new CompositeManager(shatter, this.config.halo_expand_range);
      this.elapsedSec = 0;
      this.moveCount = 0;
      this.hintUsedCount = 0;

      this.setupCatIntroScene();
      this.phase = 'showcase';
    }

    this.bindPointerEvents();
    this.startLoop();
    this.emitHud();
  }

  private async loadLevelArtworkCanvas(
    level: LevelDefinition,
    onLoadProgress?: (p: AssetLoadProgress) => void
  ): Promise<{
    canvas: HTMLCanvasElement;
    width: number;
    height: number;
    contourPolygon?: Polygon;
  }> {
    if (level.source.type === 'procedural') {
      onLoadProgress?.({
        percent: 100,
        label: '程序化藏品纹理就绪',
        loadedKB: 0,
        totalKB: 0,
        source: 'bundled',
      });
      return generateProceduralArtwork(level.source.generatorKey);
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    let revokeAfterLoad = false;
    let objectUrl: string | null = null;
    if (level.source.type === 'ugc') {
      onLoadProgress?.({
        percent: 60,
        label: '正在读取私家印记本地图像…',
        loadedKB: Math.round(level.source.imageBlob.size / 1024),
        totalKB: Math.round(level.source.imageBlob.size / 1024),
        source: 'cached',
      });
      objectUrl = URL.createObjectURL(level.source.imageBlob);
      revokeAfterLoad = true;
      img.src = objectUrl;
    } else {
      try {
        const cachedBlobUrl = await fetchLevelImageWithProgress(
          level.id,
          level.order,
          level.source.imageUrl,
          onLoadProgress
        );
        img.src = cachedBlobUrl;
      } catch {
        // 回退直接加载原始地址
        img.src = level.source.imageUrl;
      }
    }

    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`无法加载关卡图片: ${level.name}`));
    });
    if (revokeAfterLoad && objectUrl) URL.revokeObjectURL(objectUrl);

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || level.source.width;
    canvas.height = img.naturalHeight || level.source.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    let contourPolygon: Polygon | undefined;
    if (level.source.type === 'image' && level.source.contourPolygon) {
      contourPolygon = level.source.contourPolygon;
    } else if (level.is25D) {
      contourPolygon = extractContourFromSource(canvas) ?? undefined;
    }

    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      contourPolygon,
    };
  }

  private setupCatIntroScene(): void {
    if (!this.artworkTexture) return;
    this.stage.syncSizeNow();
    this.stage.showcaseLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.accidentIntro = new AccidentIntroScene({
      stageWidth: this.stage.stageWidth,
      stageHeight: this.stage.stageHeight,
      artworkTexture: this.artworkTexture,
      displayWidth: this.displayWidth,
      displayHeight: this.displayHeight,
      onNudge: () => {
        this.audioHooks.playRotate?.();
        this.platform.vibrate(14);
      },
      onBumpShake: () => {
        this.stage.triggerScreenShake(5, 0.16);
      },
    });
    this.stage.showcaseLayer.addChild(this.accidentIntro.container);
  }

  private buildAllGroupVisuals(): void {
    if (!this.manager || !this.artworkTexture || !this.currentLevel) return;
    this.stage.boardLayer.removeChildren();
    this.visuals.clear();

    for (const group of this.manager.getAllGroups()) {
      const frags = Array.from(group.fragmentIds)
        .map((id) => this.manager!.fragmentsById.get(id)!)
        .filter(Boolean);
      const sealed = this.manager.getGroupSealedSegments(group.groupId);
      const vis = createGroupVisual(
        group,
        frags,
        this.artworkTexture,
        this.displayWidth,
        this.displayHeight,
        this.currentLevel.is25D,
        sealed
      );
      redrawKintsugiSeams(vis.seamGfx, sealed, this.config.kintsugi_effect);
      this.visuals.set(group.groupId, vis);
      this.stage.boardLayer.addChild(vis.root);
    }
    this.stage.boardLayer.sortChildren();
  }

  private rebuildSingleGroupVisual(groupId: number): void {
    if (!this.manager || !this.artworkTexture || !this.currentLevel) return;
    const group = this.manager.getGroup(groupId);
    const vis = this.visuals.get(groupId);
    if (!group || !vis) return;

    const frags = Array.from(group.fragmentIds)
      .map((id) => this.manager!.fragmentsById.get(id)!)
      .filter(Boolean);
    const sealed = this.manager.getGroupSealedSegments(groupId);

    const newGeom = buildBatchedFragmentsGeometry(frags, this.displayWidth, this.displayHeight);
    const oldGeom = vis.mesh.geometry;
    vis.mesh.geometry = newGeom;
    oldGeom.destroy();

    redrawGroupShadow(vis.shadowGfx, frags, vis.isSelected);
    redrawGroupBevel(vis.bevelGfx, frags, this.currentLevel.is25D, sealed);
    redrawKintsugiSeams(vis.seamGfx, sealed, this.config.kintsugi_effect);
    syncGroupVisualTransform(vis, group);
    this.stage.boardLayer.sortChildren();
  }

  // --- 主循环 ---

  private startLoop(): void {
    if (this.tickerFn) {
      this.stage.app.ticker.remove(this.tickerFn);
    }
    this.tickerFn = () => {
      const dtSec = Math.min(this.stage.app.ticker.deltaMS / 1000, 0.05);
      this.update(dtSec);
    };
    this.stage.app.ticker.add(this.tickerFn);
  }

  private update(dtSec: number): void {
    this.totalTimeSec += dtSec;
    this.stage.updateShakeAndVfx(dtSec);

    if (this.paused) return;

    if (this.phase === 'showcase' || this.phase === 'falling') {
      this.updateDropSequence(dtSec);
      return;
    }

    if (this.phase === 'scattering') {
      this.updateScatterSequence(dtSec);
      return;
    }

    if (this.phase === 'assembling') {
      this.elapsedSec += dtSec;
      this.hintAssistant.tick(dtSec);
      this.tidyCooldown.tick(dtSec);

      this.updateSnapAnim(dtSec);
      this.updateRotateAnim(dtSec);
      this.updateTidyAnim(dtSec);
      this.updateSelectedHalo();
      this.updateHintOverlay();

      this.hudEmitAccum += dtSec;
      if (this.hudEmitAccum >= 0.2) {
        this.hudEmitAccum = 0;
        this.emitHud();
      }
      return;
    }

    if (this.phase === 'victory_anim') {
      this.updateVictoryAnim(dtSec);
    }
  }

  private updateDropSequence(dtSec: number): void {
    if (!this.accidentIntro) {
      this.triggerImpactShatter();
      return;
    }
    const res = this.accidentIntro.update(dtSec);
    if (res.impactTriggered || res.done) {
      this.triggerImpactShatter();
    }
  }

  private triggerImpactShatter(): void {
    if (!this.manager) return;
    if (this.accidentIntro) {
      this.accidentIntro.destroy();
      this.accidentIntro = null;
    }
    this.stage.showcaseLayer.removeChildren().forEach((c) => c.destroy({ children: true }));

    const tablePreset = getTablePreset(this.config.table_material);
    this.scatterVelocities = createScatterVelocities(
      this.manager,
      this.originX,
      this.originY,
      this.config.shatter_bounciness,
      tablePreset,
      this.config.allow_rotation,
      this.config.rotation_step_deg,
      this.manager.shatter.seed,
      this.getSafeBounds()
    );
    this.buildAllGroupVisuals();

    const cx = this.originX + this.displayWidth * 0.5;
    const cy = this.originY + this.displayHeight * 0.5;
    this.stage.triggerScreenShake(6.5, 0.2);
    this.stage.vfx.emitImpactBurst(cx, cy, Math.max(this.displayWidth, this.displayHeight) * 0.55);
    this.audioHooks.playImpact?.(this.config.table_material);
    this.platform.vibrate(40);

    this.phase = 'scattering';
    this.emitHud();
  }

  private updateScatterSequence(dtSec: number): void {
    if (!this.manager) return;
    const tablePreset = getTablePreset(this.config.table_material);
    const settled = stepScatterPhysics(
      this.manager,
      this.scatterVelocities,
      dtSec,
      tablePreset,
      this.getSafeBounds(),
      this.config.allow_rotation
    );

    for (const group of this.manager.getAllGroups()) {
      const vis = this.visuals.get(group.groupId);
      if (vis) syncGroupVisualTransform(vis, group);
    }

    if (settled) {
      this.phase = 'assembling';
      this.emitHud();
      this.triggerAutoSave();
    }
  }

  // --- 交互手势状态机 ---

  private bindPointerEvents(): void {
    if (this.pointerBound) return;
    const canvas = this.stage.app.canvas;
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.pointerBound = true;
  }

  private unbindPointerEvents(): void {
    if (!this.pointerBound) return;
    const canvas = this.stage.app.canvas;
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.pointerBound = false;
  }

  private getStageCoords(e: PointerEvent): [number, number] {
    const rect = this.stage.app.canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * this.stage.stageWidth;
    const y = ((e.clientY - rect.top) / Math.max(1, rect.height)) * this.stage.stageHeight;
    return [x, y];
  }

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.paused || !this.manager) return;
    // 开局猫咪推落剧情演出时，轻点屏幕可快速跳过直达碎裂平铺
    if (this.phase === 'showcase' || this.phase === 'falling') {
      if (e.isPrimary) {
        this.triggerImpactShatter();
      }
      return;
    }
    if (this.phase !== 'assembling') return;
    if (!e.isPrimary || this.activePointerId !== null) return;
    if (this.snapAnim || this.rotateAnim || this.tidyAnim) return;

    const [wx, wy] = this.getStageCoords(e);
    const hit = this.manager.hitTest(wx, wy);
    if (!hit) return;

    this.activePointerId = e.pointerId;
    this.activeGroupId = hit.groupId;
    this.lastTouchedGroupId = hit.groupId;
    this.pointerDownPos = [wx, wy];
    this.pointerLastPos = [wx, wy];
    this.pointerDownTimeMs = performance.now();
    this.pointerState = 'pressing';
    this.currentProximityScore = 0;

    // 启动长按判定计时器（默认 150ms）
    this.clearLongPressTimer();
    this.longPressTimer = window.setTimeout(() => {
      if (this.pointerState === 'pressing' && this.activeGroupId !== null) {
        this.enterSelectedState(this.activeGroupId);
        this.pointerState = 'selected_hold';
      }
    }, this.config.long_press_duration);

    this.emitHud();
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.activePointerId === null || e.pointerId !== this.activePointerId) return;
    if (this.paused || this.phase !== 'assembling' || !this.manager || this.activeGroupId === null) {
      return;
    }

    const [wx, wy] = this.getStageCoords(e);
    const totalMove = Math.hypot(wx - this.pointerDownPos[0], wy - this.pointerDownPos[1]);

    if (this.pointerState === 'pressing') {
      if (totalMove > 5) {
        this.clearLongPressTimer();
        this.enterSelectedState(this.activeGroupId);
        this.pointerState = 'dragging';
      } else {
        return;
      }
    } else if (this.pointerState === 'selected_hold') {
      this.pointerState = 'dragging';
    }

    const dx = wx - this.pointerLastPos[0];
    const dy = wy - this.pointerLastPos[1];
    this.pointerLastPos = [wx, wy];

    this.manager.translateGroup(this.activeGroupId, dx, dy);
    clampGroupToSafeBounds(this.manager, this.activeGroupId, this.getSafeBounds());

    const group = this.manager.getGroup(this.activeGroupId);
    const vis = this.visuals.get(this.activeGroupId);
    if (group && vis) {
      syncGroupVisualTransform(vis, group);
    }

    // 实时执行两级碰撞筛选 + 非可见层逻辑穿透吸附判定
    this.evaluateAndMaybeStartSnap(this.activeGroupId, true);
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.activePointerId === null || e.pointerId !== this.activePointerId) return;
    this.clearLongPressTimer();

    const gid = this.activeGroupId;
    const prevState = this.pointerState;
    const elapsedMs = performance.now() - this.pointerDownTimeMs;

    this.activePointerId = null;
    this.activeGroupId = null;
    this.pointerState = 'idle';
    this.currentProximityScore = 0;

    if (gid === null || !this.manager) return;

    if (prevState === 'pressing' && elapsedMs < this.config.long_press_duration) {
      // 轻点手势：旋转开启时触发 45° 顺时针步进旋转；关闭时仅置顶
      this.manager.bringToFront(gid);
      const g = this.manager.getGroup(gid);
      const vis = this.visuals.get(gid);
      if (g && vis) {
        syncGroupVisualTransform(vis, g);
        this.stage.boardLayer.sortChildren();
      }

      if (this.config.allow_rotation) {
        this.startGroupStepRotation(gid);
      }
      return;
    }

    // 释放选中态
    this.exitSelectedState(gid);
    this.moveCount++;
    // 抬起瞬间补测一次最终吸附
    const snapped = this.evaluateAndMaybeStartSnap(gid, false);
    if (!snapped) {
      this.emitHud();
      this.triggerAutoSave();
    }
  };

  private clearLongPressTimer(): void {
    if (this.longPressTimer !== null) {
      window.clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private enterSelectedState(groupId: number): void {
    if (!this.manager) return;
    this.manager.bringToFront(groupId);
    const group = this.manager.getGroup(groupId);
    const vis = this.visuals.get(groupId);
    if (!group || !vis) return;

    vis.isSelected = true;
    vis.liftScale = 1.05;
    const frags = Array.from(group.fragmentIds).map((id) => this.manager!.fragmentsById.get(id)!);
    redrawGroupShadow(vis.shadowGfx, frags, true);
    syncGroupVisualTransform(vis, group);
    this.stage.boardLayer.sortChildren();

    this.audioHooks.playPickup?.();
    this.platform.vibrate(15);
  }

  private exitSelectedState(groupId: number): void {
    if (!this.manager) return;
    const group = this.manager.getGroup(groupId);
    const vis = this.visuals.get(groupId);
    if (!group || !vis) return;

    vis.isSelected = false;
    vis.liftScale = 1.0;
    vis.haloGfx.clear();
    const frags = Array.from(group.fragmentIds).map((id) => this.manager!.fragmentsById.get(id)!);
    redrawGroupShadow(vis.shadowGfx, frags, false);
    syncGroupVisualTransform(vis, group);
  }

  private updateSelectedHalo(): void {
    if (!this.manager || this.activeGroupId === null) return;
    if (this.pointerState !== 'selected_hold' && this.pointerState !== 'dragging') return;
    const group = this.manager.getGroup(this.activeGroupId);
    const vis = this.visuals.get(this.activeGroupId);
    if (!group || !vis) return;

    drawDetectionHalo(
      vis.haloGfx,
      group.localHaloPolygons,
      this.totalTimeSec,
      this.currentProximityScore
    );
  }

  // --- 吸附、旋转、重整与提示动画 ---

  private evaluateAndMaybeStartSnap(groupId: number, hijackPointer: boolean, chainDepth = 0): boolean {
    if (!this.manager) return false;
    const evaluation = this.manager.evaluateSnap(groupId, {
      haloExpandRange: this.config.halo_expand_range,
      snapOverlapThreshold: this.config.snap_overlap_threshold,
      allowRotation: this.config.allow_rotation,
      rotationSnapToleranceDeg: this.config.rotation_snap_tolerance_deg,
    });

    this.currentProximityScore = evaluation.closestProximityScore;
    if (!evaluation.bestSnap) return false;

    // 触发自动吸附：劫持手指控制权，启动 120ms Ease-Out 归位动画
    if (hijackPointer) {
      this.clearLongPressTimer();
      this.activePointerId = null;
      this.activeGroupId = null;
      this.pointerState = 'idle';
      this.currentProximityScore = 0;
      this.moveCount++;
    }
    this.exitSelectedState(groupId);

    const moving = this.manager.getGroup(groupId)!;
    const snap = evaluation.bestSnap;
    this.snapAnim = {
      movingGroupId: snap.movingGroupId,
      targetGroupId: snap.targetGroupId,
      fromTx: moving.tx,
      fromTy: moving.ty,
      fromRot: moving.rotationRad,
      toTx: snap.targetTx,
      toTy: snap.targetTy,
      toRot: snap.targetRotationRad,
      elapsed: 0,
      duration: Math.max(0.05, this.config.lerp_snap_duration / 1000),
      chainDepth,
    };
    return true;
  }

  private updateSnapAnim(dtSec: number): void {
    if (!this.snapAnim || !this.manager) return;
    const anim = this.snapAnim;
    anim.elapsed += dtSec;
    const t = Math.min(1, anim.elapsed / anim.duration);
    const ease = 1 - Math.pow(1 - t, 3); // Ease-Out Cubic

    const rotDiff = wrapAngleRad(anim.toRot - anim.fromRot);
    const curTx = anim.fromTx + (anim.toTx - anim.fromTx) * ease;
    const curTy = anim.fromTy + (anim.toTy - anim.fromTy) * ease;
    const curRot = wrapAngleRad(anim.fromRot + rotDiff * ease);

    this.manager.setGroupTransform(anim.movingGroupId, curTx, curTy, curRot);
    const g = this.manager.getGroup(anim.movingGroupId);
    const vis = this.visuals.get(anim.movingGroupId);
    if (g && vis) syncGroupVisualTransform(vis, g);

    if (t >= 1) {
      this.snapAnim = null;
      this.completeMerge(anim.movingGroupId, anim.targetGroupId, anim.chainDepth);
    }
  }

  private completeMerge(movingGroupId: number, targetGroupId: number, chainDepth: number): void {
    if (!this.manager) return;
    const result = this.manager.mergeGroups(movingGroupId, targetGroupId);
    if (!result) return;

    // 销毁被合并组的旧视觉容器，重建合并后主复合体的合批 Mesh 与金缮接缝
    const removedVis = this.visuals.get(result.removedGroupId);
    if (removedVis) {
      this.stage.boardLayer.removeChild(removedVis.root);
      removedVis.root.destroy({ children: true });
      this.visuals.delete(result.removedGroupId);
    }

    const survivor = result.mergedGroup;
    this.lastTouchedGroupId = survivor.groupId;
    this.rebuildSingleGroupVisual(survivor.groupId);
    this.hintAssistant.clearHighlight();

    // 发射接缝流金特效 + 玉石咬合音效 + 双点震动
    const worldSeams: Segment[] = [];
    for (const edge of result.newlySealedEdges) {
      for (const s of edge.segments) {
        const p1 = transformPoint([s.ax, s.ay], survivor.tx, survivor.ty, survivor.rotationRad);
        const p2 = transformPoint([s.bx, s.by], survivor.tx, survivor.ty, survivor.rotationRad);
        worldSeams.push({ ax: p1[0], ay: p1[1], bx: p2[0], by: p2[1] });
      }
    }
    this.stage.vfx.emitKintsugiSnap(worldSeams);
    this.audioHooks.playSnap?.();
    this.platform.vibrate([10, 25, 10]);

    this.emitHud();

    if (result.isCleared) {
      this.beginVictorySequence(survivor.groupId);
      return;
    }

    // 链式吸附（最多 4 层）
    if (chainDepth < 4) {
      const chained = this.evaluateAndMaybeStartSnap(survivor.groupId, false, chainDepth + 1);
      if (chained) return;
    }

    this.triggerAutoSave();
  }

  /**
   * 外部/底部辅助旋转按钮调用：旋转最近选中的碎片组一档（仅在开启旋转时有效）
   */
  rotateLastTouchedGroup(): boolean {
    if (!this.config.allow_rotation || this.phase !== 'assembling' || !this.manager) return false;
    if (this.snapAnim || this.rotateAnim || this.tidyAnim) return false;

    const targetId =
      this.lastTouchedGroupId !== null && this.manager.getGroup(this.lastTouchedGroupId)
        ? this.lastTouchedGroupId
        : this.manager.getAllGroups().sort((a, b) => b.zIndex - a.zIndex)[0]?.groupId;

    if (targetId === undefined) return false;
    this.startGroupStepRotation(targetId);
    return true;
  }

  private startGroupStepRotation(groupId: number): void {
    if (!this.manager) return;
    const g = this.manager.getGroup(groupId);
    if (!g) return;

    const deltaRad = (this.config.rotation_step_deg * Math.PI) / 180;
    this.rotateAnim = {
      groupId,
      fromRot: g.rotationRad,
      deltaRot: deltaRad,
      appliedRot: 0,
      elapsed: 0,
      duration: 0.1,
    };
    this.audioHooks.playRotate?.();
    this.platform.vibrate(8);
  }

  private updateRotateAnim(dtSec: number): void {
    if (!this.rotateAnim || !this.manager) return;
    const anim = this.rotateAnim;
    anim.elapsed += dtSec;
    const t = Math.min(1, anim.elapsed / anim.duration);
    const ease = 1 - Math.pow(1 - t, 3);
    const targetApplied = anim.deltaRot * ease;
    const stepDelta = targetApplied - anim.appliedRot;
    anim.appliedRot = targetApplied;

    this.manager.rotateGroupAroundCentroid(anim.groupId, stepDelta);
    clampGroupToSafeBounds(this.manager, anim.groupId, this.getSafeBounds());
    const g = this.manager.getGroup(anim.groupId);
    const vis = this.visuals.get(anim.groupId);
    if (g && vis) syncGroupVisualTransform(vis, g);

    if (t >= 1) {
      const gid = anim.groupId;
      this.rotateAnim = null;
      this.moveCount++;
      const snapped = this.evaluateAndMaybeStartSnap(gid, false);
      if (!snapped) {
        this.emitHud();
        this.triggerAutoSave();
      }
    }
  }

  /**
   * 【重整桌面】按钮动作
   */
  triggerTidy(): boolean {
    if (this.phase !== 'assembling' || !this.manager) return false;
    if (this.snapAnim || this.tidyAnim) return false;
    if (!this.tidyCooldown.trigger()) return false;

    const plans = computeTidyLayoutPlan(this.manager, this.getSafeBounds(), 0.4);
    if (plans.length === 0) return false;

    for (const p of plans) {
      this.manager.bringToFront(p.groupId);
    }
    this.tidyAnim = {
      items: plans,
      elapsed: 0,
      duration: 0.32,
    };
    this.audioHooks.playTidy?.();
    this.platform.vibrate(12);
    this.emitHud();
    return true;
  }

  private updateTidyAnim(dtSec: number): void {
    if (!this.tidyAnim || !this.manager) return;
    const anim = this.tidyAnim;
    anim.elapsed += dtSec;
    const t = Math.min(1, anim.elapsed / anim.duration);
    const ease = 1 - Math.pow(1 - t, 3);

    for (const item of anim.items) {
      const g = this.manager.getGroup(item.groupId);
      if (!g) continue;
      const nx = item.fromTx + (item.toTx - item.fromTx) * ease;
      const ny = item.fromTy + (item.toTy - item.fromTy) * ease;
      this.manager.setGroupTransform(item.groupId, nx, ny);
      const vis = this.visuals.get(item.groupId);
      if (vis) syncGroupVisualTransform(vis, g);
    }

    if (t >= 1) {
      this.tidyAnim = null;
      this.triggerAutoSave();
    }
  }

  /**
   * 【金石观微】按钮动作（受可配置 hint_cooldown_seconds 约束，预留激励视频回调钩子）
   */
  async triggerHint(): Promise<boolean> {
    if (this.phase !== 'assembling' || !this.manager) return false;
    if (this.snapAnim) return false;

    let bypassCd = false;
    if (!this.hintAssistant.cooldown.isReady && this.platform.showRewardedAd) {
      bypassCd = await this.platform.showRewardedAd('hint_skip_cd');
    }

    const res = this.hintAssistant.triggerHint(this.manager, bypassCd);
    if (!res.triggered || !res.pair) return false;

    this.hintUsedCount++;
    const visA = this.visuals.get(res.pair.groupA.groupId);
    const visB = this.visuals.get(res.pair.groupB.groupId);
    if (visA) syncGroupVisualTransform(visA, res.pair.groupA);
    if (visB) syncGroupVisualTransform(visB, res.pair.groupB);

    this.audioHooks.playHint?.();
    this.platform.vibrate(15);
    this.emitHud();
    return true;
  }

  private updateHintOverlay(): void {
    this.stage.hintGfx.clear();
    const active = this.hintAssistant.currentHighlight;
    if (!active || !this.manager) return;

    const gA = this.manager.getGroup(active.groupAId);
    const gB = this.manager.getGroup(active.groupBId);
    if (!gA || !gB) return;

    const pulse = 0.55 + 0.45 * Math.sin(this.totalTimeSec * 9.0);
    const fade = Math.min(1, active.remainingSec * 1.5);
    const alpha = pulse * fade;

    const drawForGroup = (g: typeof gA) => {
      for (const edge of active.sharedEdges) {
        for (const s of edge.segments) {
          const p1 = transformPoint([s.ax, s.ay], g.tx, g.ty, g.rotationRad);
          const p2 = transformPoint([s.bx, s.by], g.tx, g.ty, g.rotationRad);
          this.stage.hintGfx.moveTo(p1[0], p1[1]);
          this.stage.hintGfx.lineTo(p2[0], p2[1]);
          this.stage.hintGfx.stroke({ color: 0xffe48c, width: 9, alpha: alpha * 0.35, cap: 'round' });
          this.stage.hintGfx.moveTo(p1[0], p1[1]);
          this.stage.hintGfx.lineTo(p2[0], p2[1]);
          this.stage.hintGfx.stroke({ color: 0xfff8dc, width: 3.2, alpha: alpha * 0.96, cap: 'round' });
        }
      }
    };

    drawForGroup(gA);
    drawForGroup(gB);
  }

  // --- 通关收尾推镜演出 ---

  private beginVictorySequence(survivorGroupId: number): void {
    if (!this.manager) return;
    const g = this.manager.getGroup(survivorGroupId);
    if (!g) return;

    this.phase = 'victory_anim';
    this.stage.hintGfx.clear();

    const targetScale = Math.min(
      (this.stage.stageWidth * 0.78) / this.displayWidth,
      (this.stage.stageHeight * 0.52) / this.displayHeight,
      1.18
    );
    const targetTx = (this.stage.stageWidth - this.displayWidth) * 0.5;
    const targetTy = (this.stage.stageHeight - this.displayHeight) * 0.28;

    // 预建无裂纹完整原图 Sprite 与柔影，在通关流金演出中平滑消融所有接缝、呈现完整无瑕图片
    this.stage.showcaseLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    if (this.artworkTexture) {
      const shadow = new Graphics();
      shadow.ellipse(0, 0, this.displayWidth * 0.44, this.displayHeight * 0.44);
      shadow.fill({ color: 0x050403, alpha: 0.34 });
      shadow.alpha = 0;

      const sprite = new Sprite(this.artworkTexture);
      sprite.anchor.set(0.5);
      sprite.width = this.displayWidth;
      sprite.height = this.displayHeight;
      sprite.alpha = 0;

      const worldC = transformPoint(
        [this.displayWidth * 0.5, this.displayHeight * 0.5],
        g.tx,
        g.ty,
        g.rotationRad
      );
      shadow.position.set(worldC[0], worldC[1] + 10);
      sprite.position.set(worldC[0], worldC[1]);
      sprite.rotation = g.rotationRad;

      this.stage.showcaseLayer.addChild(shadow, sprite);
      this.victoryShadow = shadow;
      this.victorySprite = sprite;
    }

    this.victoryAnim = {
      groupId: survivorGroupId,
      fromTx: g.tx,
      fromTy: g.ty,
      fromRot: g.rotationRad,
      fromScale: 1.0,
      toTx: targetTx,
      toTy: targetTy,
      toScale: targetScale,
      elapsed: 0,
      duration: 0.85,
    };

    this.audioHooks.playVictory?.();
    this.platform.vibrate([30, 30, 50, 30, 80]);
    this.stage.vfx.emitVictoryCelebration(
      this.stage.stageWidth * 0.5,
      this.stage.stageHeight * 0.42,
      Math.max(this.displayWidth, this.displayHeight) * 0.5
    );
    this.emitHud();
  }

  private updateVictoryAnim(dtSec: number): void {
    if (!this.victoryAnim || !this.manager || !this.currentLevel || !this.artworkCanvas) return;
    const anim = this.victoryAnim;
    anim.elapsed += dtSec;
    const t = Math.min(1, anim.elapsed / anim.duration);
    const ease = 1 - Math.pow(1 - t, 3);

    const g = this.manager.getGroup(anim.groupId);
    const vis = this.visuals.get(anim.groupId);
    if (g && vis) {
      const rotDiff = wrapAngleRad(0 - anim.fromRot);
      const curTx = anim.fromTx + (anim.toTx - anim.fromTx) * ease;
      const curTy = anim.fromTy + (anim.toTy - anim.fromTy) * ease;
      const curRot = wrapAngleRad(anim.fromRot + rotDiff * ease);
      const curScale = anim.fromScale + (anim.toScale - anim.fromScale) * ease;

      this.manager.setGroupTransform(anim.groupId, curTx, curTy, curRot);
      vis.liftScale = curScale;
      syncGroupVisualTransform(vis, g);

      // 前半段金光闪过修复接缝，后半段彻底消融为无裂纹完整原图
      const shimmer = t < 0.5 ? Math.sin((t / 0.5) * Math.PI) : 0;
      if (shimmer > 0.02) {
        redrawKintsugiSeams(
          vis.seamGfx,
          this.manager.getGroupSealedSegments(anim.groupId),
          true,
          shimmer
        );
        vis.seamGfx.alpha = shimmer;
      } else {
        vis.seamGfx.clear();
      }

      const blend = Math.max(0, Math.min(1, (t - 0.3) / 0.55));
      vis.root.alpha = 1 - blend;

      if (this.victorySprite && this.victoryShadow && this.artworkTexture) {
        const worldCenter = transformPoint(
          [this.displayWidth * 0.5, this.displayHeight * 0.5],
          curTx,
          curTy,
          curRot
        );
        // 与 vis.root 以 localCentroid 为缩放中心保持精确重合
        const pivotWorld = transformPoint(g.localCentroid, curTx, curTy, curRot);
        const cx = pivotWorld[0] + (worldCenter[0] - pivotWorld[0]) * curScale;
        const cy = pivotWorld[1] + (worldCenter[1] - pivotWorld[1]) * curScale;

        this.victorySprite.position.set(cx, cy);
        this.victorySprite.rotation = curRot;
        this.victorySprite.scale.set(
          (this.displayWidth / this.artworkTexture.width) * curScale,
          (this.displayHeight / this.artworkTexture.height) * curScale
        );
        this.victorySprite.alpha = blend;

        this.victoryShadow.position.set(cx, cy + 12 * curScale);
        this.victoryShadow.scale.set(curScale);
        this.victoryShadow.alpha = blend * 0.85;
      }
    }

    if (t >= 1) {
      if (vis) {
        vis.root.visible = false;
        vis.seamGfx.clear();
      }
      if (this.victorySprite && this.victoryShadow) {
        this.victorySprite.alpha = 1;
        this.victoryShadow.alpha = 0.85;
      }
      this.victoryAnim = null;
      this.phase = 'cleared';
      const rating = calculateStarRating({
        fragmentCount: this.manager.totalFragmentCount,
        elapsedSec: Math.round(this.elapsedSec),
        hintUsedCount: this.hintUsedCount,
        allowRotation: this.config.allow_rotation,
        customTarget3StarSec: this.currentLevel.targetTime3StarSec,
      });

      const cracks = this.manager.getAllSealedSegments().map((s) => ({
        ax: s.ax,
        ay: s.ay,
        bx: s.bx,
        by: s.by,
      }));

      this.emitHud();
      this.onVictory?.({
        level: this.currentLevel,
        stars: rating.stars,
        rating,
        elapsedSec: Math.max(1, Math.round(this.elapsedSec)),
        moveCount: this.moveCount,
        hintUsedCount: this.hintUsedCount,
        cracks,
        displayWidth: this.displayWidth,
        displayHeight: this.displayHeight,
        artworkCanvas: this.artworkCanvas,
      });
    }
  }

  // --- 存档与快照 ---

  buildSaveSnapshot(): SaveProgressRecord | null {
    if (!this.currentLevel || !this.manager || !this.artworkCanvas) return null;
    if (this.phase !== 'assembling' && this.phase !== 'scattering') return null;
    if (this.manager.isCleared) return null;

    return serializeProgressSnapshot({
      levelId: this.currentLevel.id,
      isUgc: this.currentLevel.category === 'ugc',
      imageWidth: this.artworkCanvas.width,
      imageHeight: this.artworkCanvas.height,
      allowRotation: this.config.allow_rotation,
      tableMaterial: this.config.table_material,
      manager: this.manager,
      elapsedSec: Math.round(this.elapsedSec),
      moveCount: this.moveCount,
      hintUsedCount: this.hintUsedCount,
    });
  }

  triggerAutoSave(): void {
    const snap = this.buildSaveSnapshot();
    if (snap) {
      this.onAutoSave?.(snap);
    }
  }

  private emitHud(): void {
    if (!this.onHudUpdate || !this.currentLevel) return;
    this.onHudUpdate({
      phase: this.phase,
      levelId: this.currentLevel.id,
      levelName: this.currentLevel.name,
      mergedCount: this.manager?.mergedCount ?? 0,
      totalMergesRequired: this.manager?.totalMergesRequired ?? 1,
      elapsedSec: Math.round(this.elapsedSec),
      moveCount: this.moveCount,
      hintUsedCount: this.hintUsedCount,
      hintCooldownRemaining: this.hintAssistant.cooldown.remaining,
      hintCooldownTotal: this.hintAssistant.cooldown.totalCooldownSec,
      tidyCooldownRemaining: this.tidyCooldown.remaining,
      tidyCooldownTotal: this.tidyCooldown.totalCooldownSec,
      allowRotation: this.config.allow_rotation,
      hasActiveTargetForRotate: this.phase === 'assembling' && (this.manager?.groupCount ?? 0) > 1,
      introCaption: this.accidentIntro?.scenario.caption ?? '',
    });
  }

  cleanupCurrentSession(): void {
    this.clearLongPressTimer();
    this.unbindPointerEvents();
    if (this.tickerFn) {
      this.stage.app.ticker.remove(this.tickerFn);
      this.tickerFn = null;
    }
    this.activePointerId = null;
    this.activeGroupId = null;
    this.lastTouchedGroupId = null;
    this.pointerState = 'idle';
    this.snapAnim = null;
    this.rotateAnim = null;
    this.tidyAnim = null;
    this.victoryAnim = null;
    if (this.accidentIntro) {
      this.accidentIntro.destroy();
      this.accidentIntro = null;
    }
    this.victorySprite = null;
    this.victoryShadow = null;
    this.stage.clearBoard();
    this.visuals.clear();
    if (this.artworkTexture) {
      this.artworkTexture.destroy(true);
      this.artworkTexture = null;
    }
    this.artworkCanvas = null;
    this.manager = null;
    this.phase = 'idle';
  }
}
