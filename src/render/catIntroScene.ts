import { Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';

export interface CatIntroState {
  done: boolean;
  impactTriggered: boolean;
}

/**
 * 开局剧情演出（参考图 1）：
 * 暖色画室墙面 + 复古实木柜台 + 调皮奶牛猫从右侧探身伸爪将真实博物馆器物推下木柜！
 */
export class CatPushIntroScene {
  readonly container = new Container();
  private readonly bgGfx = new Graphics();
  private readonly cabinetGfx = new Graphics();
  private readonly artifactShadow = new Graphics();
  private readonly artifactSprite: Sprite;
  private catSprite: Sprite | null = null;

  private readonly stageW: number;
  private readonly stageH: number;
  private readonly displayW: number;
  private readonly displayH: number;

  private elapsedSec = 0;
  private nudgeSoundFired = false;
  private impactFired = false;

  // 器物初始停放位置（木柜台面左侧）
  private readonly startArtX: number;
  private readonly startArtY: number;
  private readonly ledgeY: number;
  private readonly baseArtScaleX: number;
  private readonly baseArtScaleY: number;

  // 猫咪锚点位置（木柜台面右侧）
  private catBaseX = 0;
  private catBaseY = 0;
  private catBaseScale = 1;

  private readonly onNudgeSound?: () => void;

  static readonly TOTAL_DURATION_SEC = 1.88;
  private static cachedCatTexture: Texture | null = null;

  constructor(options: {
    stageWidth: number;
    stageHeight: number;
    artworkTexture: Texture;
    displayWidth: number;
    displayHeight: number;
    onNudgeSound?: () => void;
  }) {
    this.stageW = options.stageWidth;
    this.stageH = options.stageHeight;
    this.displayW = options.displayWidth;
    this.displayH = options.displayHeight;
    this.onNudgeSound = options.onNudgeSound;

    // 木柜台面高度约在视口 62% 处，上部展示画室墙面与猫咪，下部为复古实木柜与坠落空间
    this.ledgeY = this.stageH * 0.63;

    // 展品在柜台上的合理尺寸（不超过宽 46%、高 30%）
    const artW = Math.min(this.displayW * 0.78, this.stageW * 0.48);
    const artH = (this.displayH / Math.max(1, this.displayW)) * artW;
    const clampedH = Math.min(artH, this.stageH * 0.3);
    const clampedW = (this.displayW / Math.max(1, this.displayH)) * clampedH;

    this.baseArtScaleX = clampedW / Math.max(1, options.artworkTexture.width);
    this.baseArtScaleY = clampedH / Math.max(1, options.artworkTexture.height);

    this.startArtX = this.stageW * 0.34;
    this.startArtY = this.ledgeY - clampedH * 0.44;

    this.drawRoomAndCabinet();

    // 器物台面柔和投影
    this.artifactShadow.ellipse(0, 0, clampedW * 0.38, Math.max(6, clampedH * 0.08));
    this.artifactShadow.fill({ color: 0x26150a, alpha: 0.32 });
    this.artifactShadow.position.set(this.startArtX, this.ledgeY + 4);

    this.artifactSprite = new Sprite(options.artworkTexture);
    this.artifactSprite.anchor.set(0.5);
    this.artifactSprite.scale.set(this.baseArtScaleX, this.baseArtScaleY);
    this.artifactSprite.position.set(this.startArtX, this.startArtY);

    this.container.addChild(this.bgGfx, this.cabinetGfx, this.artifactShadow, this.artifactSprite);
    void this.loadCatSprite();
  }

  private drawRoomAndCabinet(): void {
    const w = this.stageW;
    const h = this.stageH;
    const ledge = this.ledgeY;

    // 1. 暖米色画室壁纸墙面
    this.bgGfx.rect(0, 0, w, ledge);
    this.bgGfx.fill({ color: 0xf1e5cf });
    // 顶部与右侧柔和暖光阴影
    this.bgGfx.rect(0, 0, w, ledge * 0.25);
    this.bgGfx.fill({ color: 0xe6d4b5, alpha: 0.35 });

    // 左上角复古装饰小油画框（呼应图 1 居家画室氛围）
    const fx = -w * 0.04;
    const fy = h * 0.08;
    const fw = w * 0.24;
    const fh = h * 0.14;
    this.bgGfx.rect(fx + 3, fy + 4, fw, fh);
    this.bgGfx.fill({ color: 0x4a3320, alpha: 0.2 });
    this.bgGfx.rect(fx, fy, fw, fh);
    this.bgGfx.fill({ color: 0x8b5e34 });
    this.bgGfx.rect(fx + 6, fy + 6, fw - 12, fh - 12);
    this.bgGfx.fill({ color: 0xdfd6bc });
    // 框内风景远山绿地色块
    this.bgGfx.rect(fx + 9, fy + 9, fw - 18, (fh - 18) * 0.55);
    this.bgGfx.fill({ color: 0xc2d1c4 });
    this.bgGfx.rect(fx + 9, fy + 9 + (fh - 18) * 0.52, fw - 18, (fh - 18) * 0.48);
    this.bgGfx.fill({ color: 0x8ea36f });

    // 2. 复古实木边柜（台面 + 抽屉面板 + 铜拉手）
    const cab = this.cabinetGfx;
    // 台面顶板（透视厚度）
    cab.rect(0, ledge - 14, w, 26);
    cab.fill({ color: 0xb67a44 });
    cab.rect(0, ledge + 12, w, 12);
    cab.fill({ color: 0x7c4b22 });

    // 木纹横线细节
    for (let y = ledge - 11; y < ledge + 11; y += 5) {
      cab.moveTo(0, y).lineTo(w, y);
      cab.stroke({ color: 0x8c5627, width: 1, alpha: 0.28 });
    }

    // 柜体立面
    cab.rect(0, ledge + 24, w, h - (ledge + 24));
    cab.fill({ color: 0x996030 });

    // 抽屉外框与雕花凹槽
    const drawerY = ledge + 36;
    const drawerH = Math.max(54, h * 0.1);
    const padX = w * 0.06;
    const panelW = (w - padX * 3) * 0.5;
    for (const dx of [padX, padX * 2 + panelW]) {
      cab.rect(dx, drawerY, panelW, drawerH);
      cab.fill({ color: 0xa66b38 });
      cab.stroke({ color: 0x673c18, width: 2 });
      cab.rect(dx + 8, drawerY + 8, panelW - 16, drawerH - 16);
      cab.stroke({ color: 0x78471f, width: 1.5, alpha: 0.7 });
      // 复古黄铜拉手
      cab.circle(dx + panelW * 0.5, drawerY + drawerH * 0.5, 8);
      cab.fill({ color: 0xcaa04b });
      cab.stroke({ color: 0x5c3d12, width: 1.5 });
    }

    // 下层柜门框
    const doorY = drawerY + drawerH + 14;
    const doorH = Math.max(80, h - doorY + 12);
    for (const dx of [padX, padX * 2 + panelW]) {
      cab.rect(dx, doorY, panelW, doorH);
      cab.fill({ color: 0xa26735 });
      cab.stroke({ color: 0x673c18, width: 2 });
      cab.rect(dx + 12, doorY + 12, panelW - 24, doorH - 24);
      cab.stroke({ color: 0x7a4820, width: 1.8, alpha: 0.75 });
    }
  }

  private async loadCatSprite(): Promise<void> {
    try {
      if (!CatPushIntroScene.cachedCatTexture) {
        CatPushIntroScene.cachedCatTexture = await Assets.load<Texture>('./assets/ui/mischievous-cat.webp');
      }
      if (this.container.destroyed) return;
      const tex = CatPushIntroScene.cachedCatTexture;
      const cat = new Sprite(tex);
      cat.anchor.set(0.5, 0.94);

      const targetW = this.stageW * 0.68;
      this.catBaseScale = targetW / Math.max(1, tex.width);
      cat.scale.set(this.catBaseScale);

      // 猫咪站在木柜右侧，抬起的前爪正好朝向左侧展品
      this.catBaseX = this.stageW * 0.78;
      this.catBaseY = this.ledgeY + 6;
      cat.position.set(this.catBaseX, this.catBaseY);

      this.catSprite = cat;
      // 置于展品之后一点或同层上方，使伸爪动作充满张力
      this.container.addChildAt(cat, 2);
    } catch {
      // 兜底：若猫咪图加载异常则不影响主流程
    }
  }

  /**
   * 推进一帧猫咪推落动画
   * 0.00~0.58s: 猫咪探身坏笑盯住器物
   * 0.58~0.96s: 猫咪猛地伸爪把器物向左推出
   * 0.96~1.88s: 器物倾斜失衡、翻滚坠下木柜直至碎裂触发
   */
  update(dtSec: number): CatIntroState {
    this.elapsedSec += Math.min(dtSec, 0.05);
    const t = this.elapsedSec;

    if (t < 0.58) {
      // Beat 1: 猫咪探身蓄力 + 坏笑轻晃
      const u = t / 0.58;
      if (this.catSprite) {
        this.catSprite.position.set(
          this.catBaseX + (1 - u) * 32,
          this.catBaseY + Math.sin(t * 7) * 2
        );
        this.catSprite.rotation = -0.02 + Math.sin(t * 5) * 0.02;
      }
      return { done: false, impactTriggered: false };
    }

    if (t < 0.96) {
      // Beat 2: 伸爪一推！
      const u = (t - 0.58) / 0.38;
      const lunge = Math.sin(u * Math.PI);
      if (this.catSprite) {
        this.catSprite.position.set(this.catBaseX - lunge * 46, this.catBaseY - lunge * 6);
        this.catSprite.rotation = -lunge * 0.1;
      }

      if (u >= 0.35) {
        if (!this.nudgeSoundFired) {
          this.nudgeSoundFired = true;
          this.onNudgeSound?.();
        }
        const pushU = (u - 0.35) / 0.65;
        const easePush = 1 - Math.pow(1 - pushU, 2);
        this.artifactSprite.position.set(
          this.startArtX - easePush * 34,
          this.startArtY + easePush * 12
        );
        this.artifactSprite.rotation = -easePush * 0.28;
        this.artifactShadow.position.set(this.startArtX - easePush * 30, this.ledgeY + 4);
        this.artifactShadow.alpha = 0.32 * (1 - easePush * 0.5);
      }
      return { done: false, impactTriggered: false };
    }

    // Beat 3: 器物滑离柜沿，重力加速旋转坠落（如图 1）
    const fallT = (t - 0.96) / (CatPushIntroScene.TOTAL_DURATION_SEC - 0.96);
    const u = Math.min(1, fallT);
    const grav = u * u;

    if (this.catSprite) {
      // 猫咪满意退回原位，歪头俯视坠落的器物
      const settle = Math.min(1, u * 2.2);
      this.catSprite.position.set(this.catBaseX, this.catBaseY);
      this.catSprite.rotation = 0.05 * settle;
    }

    this.artifactSprite.position.set(
      this.startArtX - 34 - u * 48,
      this.startArtY + 12 + grav * (this.stageH * 0.62)
    );
    this.artifactSprite.rotation = -0.28 - u * 0.58;
    const fallScale = 1 + u * 0.12;
    this.artifactSprite.scale.set(this.baseArtScaleX * fallScale, this.baseArtScaleY * fallScale);
    this.artifactShadow.alpha = Math.max(0, 0.16 * (1 - u * 3));

    if (u >= 1 && !this.impactFired) {
      this.impactFired = true;
      return { done: true, impactTriggered: true };
    }

    return { done: u >= 1, impactTriggered: false };
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
