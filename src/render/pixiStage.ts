import { Application, Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';
import type { QualityMode, TableMaterialId } from '../config/gameConfig';
import { getImportedTableOverrides } from '../config/levelRegistry';
import { KintsugiVfxSystem } from './kintsugiVfx';
import { generateTableCanvas } from './proceduralArt';

export class PixiGameStage {
  readonly app = new Application();
  readonly worldRoot = new Container();
  readonly tableLayer = new Container();
  readonly showcaseLayer = new Container();
  readonly boardLayer = new Container();
  readonly hintLayer = new Container();
  readonly vfx = new KintsugiVfxSystem();
  readonly hintGfx = new Graphics();

  private hostEl: HTMLElement | null = null;
  private tableSprite: Sprite | null = null;
  private tableTextureCache = new Map<TableMaterialId, Texture>();
  private shakeTimeLeft = 0;
  private shakeDuration = 0;
  private shakeAmplitude = 0;
  private width = 390;
  private height = 640;
  private initialized = false;
  private resizeObserver: ResizeObserver | null = null;
  private onResizeCb: ((w: number, h: number) => void) | null = null;

  async init(
    hostEl: HTMLElement,
    initialTable: TableMaterialId,
    qualityMode: QualityMode
  ): Promise<void> {
    this.hostEl = hostEl;
    let rect = hostEl.getBoundingClientRect();
    // 若容器刚从 display:none 切换为可见，等待一帧确保 CSS 布局已算出真实满屏尺寸
    if (rect.width < 10 || rect.height < 10) {
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      rect = hostEl.getBoundingClientRect();
    }
    this.width = Math.max(240, Math.round(rect.width || 390));
    this.height = Math.max(320, Math.round(rect.height || 640));

    const maxDpr = qualityMode === 'high' ? 2 : 1.5;
    await this.app.init({
      width: this.width,
      height: this.height,
      backgroundColor: 0x160f0c,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, maxDpr),
      powerPreference: 'high-performance',
    });

    hostEl.innerHTML = '';
    const canvas = this.app.canvas;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    hostEl.appendChild(canvas);

    this.boardLayer.sortableChildren = true;
    this.hintLayer.addChild(this.hintGfx);
    this.worldRoot.addChild(
      this.tableLayer,
      this.showcaseLayer,
      this.boardLayer,
      this.hintLayer,
      this.vfx.container
    );
    this.app.stage.addChild(this.worldRoot);

    this.initialized = true;
    await this.setTableMaterial(initialTable);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(hostEl);
  }

  get stageWidth(): number {
    return this.width;
  }

  get stageHeight(): number {
    return this.height;
  }

  setOnResize(cb: ((w: number, h: number) => void) | null): void {
    this.onResizeCb = cb;
  }

  /**
   * 同步测量宿主容器当前真实尺寸并立即重设 PixiJS 渲染器尺寸（杜绝首帧未满屏）
   */
  syncSizeNow(): void {
    this.handleResize();
  }

  private handleResize(): void {
    if (!this.initialized || !this.hostEl) return;
    const rect = this.hostEl.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width));
    const h = Math.max(320, Math.round(rect.height));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.app.renderer.resize(w, h);
    if (this.tableSprite) {
      this.tableSprite.width = w;
      this.tableSprite.height = h;
    }
    this.onResizeCb?.(w, h);
  }

  async setTableMaterial(materialId: TableMaterialId): Promise<void> {
    if (!this.initialized) return;
    let tex = this.tableTextureCache.get(materialId);
    if (!tex) {
      const importedOverrides = getImportedTableOverrides();
      const customUrl = importedOverrides[materialId];
      if (customUrl) {
        try {
          tex = await Assets.load<Texture>(customUrl);
        } catch {
          tex = Texture.from(generateTableCanvas(materialId, 540, 960));
        }
      } else {
        tex = Texture.from(generateTableCanvas(materialId, 540, 960));
      }
      this.tableTextureCache.set(materialId, tex);
    }

    if (!this.tableSprite) {
      this.tableSprite = new Sprite(tex);
      this.tableLayer.addChild(this.tableSprite);
    } else {
      this.tableSprite.texture = tex;
    }
    this.tableSprite.width = this.width;
    this.tableSprite.height = this.height;
  }

  triggerScreenShake(amplitudePx = 6, durationSec = 0.18): void {
    this.shakeAmplitude = Math.max(this.shakeAmplitude, amplitudePx);
    this.shakeDuration = Math.max(0.05, durationSec);
    this.shakeTimeLeft = this.shakeDuration;
  }

  updateShakeAndVfx(dtSec: number): void {
    this.vfx.update(dtSec);
    if (this.shakeTimeLeft > 0) {
      this.shakeTimeLeft = Math.max(0, this.shakeTimeLeft - dtSec);
      const ratio = this.shakeTimeLeft / this.shakeDuration;
      const amp = this.shakeAmplitude * ratio;
      this.worldRoot.position.set(
        (Math.random() - 0.5) * 2 * amp,
        (Math.random() - 0.5) * 2 * amp
      );
      if (this.shakeTimeLeft === 0) {
        this.shakeAmplitude = 0;
        this.worldRoot.position.set(0, 0);
      }
    }
  }

  clearBoard(): void {
    this.showcaseLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.boardLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.hintGfx.clear();
    this.vfx.clear();
  }

  destroy(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.clearBoard();
    for (const tex of this.tableTextureCache.values()) {
      tex.destroy(true);
    }
    this.tableTextureCache.clear();
    if (this.initialized) {
      this.app.destroy(true, { children: true });
      this.initialized = false;
    }
  }
}
