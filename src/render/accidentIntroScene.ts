import { Assets, Container, Graphics, Sprite, Texture } from 'pixi.js';

export type AccidentScenarioId =
  | 'cat-push'
  | 'dog-chase'
  | 'toddler-poke'
  | 'tom-jerry-chase';

export interface AccidentScenarioMeta {
  id: AccidentScenarioId;
  caption: string;
  bgUrl: string;
  ledgeYRatio: number;
  artifactXRatio: number;
}

export const ACCIDENT_SCENARIOS: readonly AccidentScenarioMeta[] = [
  {
    id: 'cat-push',
    caption: '哎呀！坏笑猫主子又手痒推翻了珍品…',
    bgUrl: './assets/accidents/bg-study-cabinet.webp',
    ledgeYRatio: 0.61,
    artifactXRatio: 0.36,
  },
  {
    id: 'dog-chase',
    caption: '不好！猫狗追逐，小柴犬刹不住车撞翻了边柜！',
    bgUrl: './assets/accidents/bg-living-console.webp',
    ledgeYRatio: 0.62,
    artifactXRatio: 0.44,
  },
  {
    id: 'toddler-poke',
    caption: '糟了！好奇小宝宝踮脚伸手碰掉了藏品！',
    bgUrl: './assets/accidents/bg-nursery-shelf.webp',
    ledgeYRatio: 0.6,
    artifactXRatio: 0.4,
  },
  {
    id: 'tom-jerry-chase',
    caption: '大事不妙！猫鼠大追逐掀翻了展示台！',
    bgUrl: './assets/accidents/bg-kitchen-dresser.webp',
    ledgeYRatio: 0.61,
    artifactXRatio: 0.42,
  },
];

let lastPickedIdx = -1;

export function pickRandomAccidentScenario(): AccidentScenarioMeta {
  let idx = Math.floor(Math.random() * ACCIDENT_SCENARIOS.length);
  if (idx === lastPickedIdx) {
    idx = (idx + 1) % ACCIDENT_SCENARIOS.length;
  }
  lastPickedIdx = idx;
  return ACCIDENT_SCENARIOS[idx];
}

export interface AccidentIntroTickResult {
  done: boolean;
  impactTriggered: boolean;
}

const textureCache = new Map<string, Texture>();

async function loadCachedTexture(url: string): Promise<Texture | null> {
  const existing = textureCache.get(url);
  if (existing) return existing;
  try {
    const tex = await Assets.load<Texture>(url);
    textureCache.set(url, tex);
    return tex;
  } catch {
    return null;
  }
}

/**
 * 全屏绘本级多场景随机意外开局演出引擎（零 SVG，纯生成写实绘本背景图 + 多帧角色动画）
 * 支持动态 resize，确保任意屏幕比例 100% 满屏铺满不裁切。
 */
export class AccidentIntroScene {
  readonly container = new Container();
  readonly scenario: AccidentScenarioMeta;

  private readonly bgLayer = new Container();
  private readonly fallbackBg = new Graphics();
  private bgSprite: Sprite | null = null;
  private readonly artifactShadow = new Graphics();
  private readonly artifactSprite: Sprite;
  private primaryActor: Sprite | null = null;
  private secondaryActor: Sprite | null = null;

  private stageW: number;
  private stageH: number;
  private readonly displayW: number;
  private readonly artworkTexture: Texture;

  private ledgeY = 0;
  private startArtX = 0;
  private startArtY = 0;
  private baseArtScaleX = 1;
  private baseArtScaleY = 1;
  private artClampW = 120;
  private artClampH = 120;

  private elapsedSec = 0;
  private nudgeFired = false;
  private impactFired = false;
  private readonly onNudge?: () => void;
  private readonly onBumpShake?: () => void;

  static readonly TOTAL_DURATION_SEC = 2.05;

  constructor(options: {
    stageWidth: number;
    stageHeight: number;
    artworkTexture: Texture;
    displayWidth: number;
    displayHeight: number;
    scenario?: AccidentScenarioMeta;
    onNudge?: () => void;
    onBumpShake?: () => void;
  }) {
    this.scenario = options.scenario ?? pickRandomAccidentScenario();
    this.stageW = options.stageWidth;
    this.stageH = options.stageHeight;
    this.displayW = options.displayWidth;
    this.artworkTexture = options.artworkTexture;
    this.onNudge = options.onNudge;
    this.onBumpShake = options.onBumpShake;

    this.artifactSprite = new Sprite(options.artworkTexture);
    this.artifactSprite.anchor.set(0.5);

    this.bgLayer.addChild(this.fallbackBg);
    this.container.addChild(this.bgLayer, this.artifactShadow, this.artifactSprite);

    this.layout(this.stageW, this.stageH);
    void this.loadAssets();
  }

  /**
   * 响应式全屏重排：背景图按 CSS cover 语义严密铺满整个视口，杜绝留黑边或局部渲染
   */
  layout(stageWidth: number, stageHeight: number): void {
    this.stageW = Math.max(240, stageWidth);
    this.stageH = Math.max(320, stageHeight);

    this.fallbackBg.clear();
    this.fallbackBg.rect(0, 0, this.stageW, this.stageH);
    this.fallbackBg.fill({ color: 0xefe3ce });

    if (this.bgSprite) {
      const tex = this.bgSprite.texture;
      const coverScale = Math.max(
        this.stageW / Math.max(1, tex.width),
        this.stageH / Math.max(1, tex.height)
      );
      this.bgSprite.anchor.set(0.5);
      this.bgSprite.scale.set(coverScale);
      this.bgSprite.position.set(this.stageW * 0.5, this.stageH * 0.5);
    }

    this.ledgeY = this.stageH * this.scenario.ledgeYRatio;

    const maxArtW = Math.min(this.displayW * 0.85, this.stageW * 0.44);
    const maxArtH = this.stageH * 0.28;
    const artScale = Math.min(
      maxArtW / Math.max(1, this.artworkTexture.width),
      maxArtH / Math.max(1, this.artworkTexture.height)
    );
    this.baseArtScaleX = artScale;
    this.baseArtScaleY = artScale;
    this.artClampW = this.artworkTexture.width * artScale;
    this.artClampH = this.artworkTexture.height * artScale;

    this.startArtX = this.stageW * this.scenario.artifactXRatio;
    this.startArtY = this.ledgeY - this.artClampH * 0.46;

    this.artifactShadow.clear();
    this.artifactShadow.ellipse(0, 0, this.artClampW * 0.36, Math.max(6, this.artClampH * 0.07));
    this.artifactShadow.fill({ color: 0x26150a, alpha: 0.34 });

    if (this.elapsedSec === 0) {
      this.artifactSprite.scale.set(this.baseArtScaleX, this.baseArtScaleY);
      this.artifactSprite.position.set(this.startArtX, this.startArtY);
      this.artifactShadow.position.set(this.startArtX, this.ledgeY + 3);
    }

    this.syncActorScales();
  }

  private syncActorScales(): void {
    const id = this.scenario.id;
    if (this.primaryActor) {
      const tex = this.primaryActor.texture;
      const targetW =
        id === 'cat-push'
          ? this.stageW * 0.64
          : id === 'dog-chase'
            ? this.stageW * 0.56
            : id === 'toddler-poke'
              ? this.stageW * 0.54
              : this.stageW * 0.52;
      const s = targetW / Math.max(1, tex.width);
      this.primaryActor.scale.set(s);
    }
    if (this.secondaryActor) {
      const tex = this.secondaryActor.texture;
      const targetW = id === 'tom-jerry-chase' ? this.stageW * 0.25 : this.stageW * 0.44;
      const s = targetW / Math.max(1, tex.width);
      this.secondaryActor.scale.set(s);
    }
  }

  private async loadAssets(): Promise<void> {
    const bgTex = await loadCachedTexture(this.scenario.bgUrl);
    if (this.container.destroyed) return;
    if (bgTex) {
      this.bgSprite = new Sprite(bgTex);
      this.bgLayer.addChild(this.bgSprite);
    }

    const id = this.scenario.id;
    if (id === 'cat-push') {
      const catTex = await loadCachedTexture('./assets/ui/mischievous-cat.webp');
      if (!this.container.destroyed && catTex) {
        this.primaryActor = new Sprite(catTex);
        this.primaryActor.anchor.set(0.5, 0.94);
        this.container.addChildAt(this.primaryActor, 1);
      }
    } else if (id === 'dog-chase') {
      const [dogTex, catTex] = await Promise.all([
        loadCachedTexture('./assets/accidents/dog-chase.webp'),
        loadCachedTexture('./assets/ui/mischievous-cat.webp'),
      ]);
      if (!this.container.destroyed) {
        if (catTex) {
          this.secondaryActor = new Sprite(catTex);
          this.secondaryActor.anchor.set(0.5, 0.94);
          this.container.addChildAt(this.secondaryActor, 1);
        }
        if (dogTex) {
          this.primaryActor = new Sprite(dogTex);
          this.primaryActor.anchor.set(0.5, 0.94);
          this.container.addChild(this.primaryActor);
        }
      }
    } else if (id === 'toddler-poke') {
      const kidTex = await loadCachedTexture('./assets/accidents/curious-toddler.webp');
      if (!this.container.destroyed && kidTex) {
        this.primaryActor = new Sprite(kidTex);
        this.primaryActor.anchor.set(0.5, 0.96);
        this.container.addChild(this.primaryActor);
      }
    } else {
      // tom-jerry-chase
      const [catTex, mouseTex] = await Promise.all([
        loadCachedTexture('./assets/ui/mischievous-cat.webp'),
        loadCachedTexture('./assets/accidents/mouse-dash.webp'),
      ]);
      if (!this.container.destroyed) {
        if (mouseTex) {
          this.secondaryActor = new Sprite(mouseTex);
          this.secondaryActor.anchor.set(0.5, 0.92);
          this.container.addChild(this.secondaryActor);
        }
        if (catTex) {
          this.primaryActor = new Sprite(catTex);
          this.primaryActor.anchor.set(0.5, 0.94);
          this.container.addChildAt(this.primaryActor, 1);
        }
      }
    }

    this.layout(this.stageW, this.stageH);
  }

  update(dtSec: number): AccidentIntroTickResult {
    this.elapsedSec += Math.min(dtSec, 0.05);
    const t = this.elapsedSec;
    const total = AccidentIntroScene.TOTAL_DURATION_SEC;

    switch (this.scenario.id) {
      case 'cat-push':
        this.animateCatPush(t, total);
        break;
      case 'dog-chase':
        this.animateDogChase(t, total);
        break;
      case 'toddler-poke':
        this.animateToddlerPoke(t, total);
        break;
      case 'tom-jerry-chase':
        this.animateTomJerryChase(t, total);
        break;
    }

    if (t >= total && !this.impactFired) {
      this.impactFired = true;
      return { done: true, impactTriggered: true };
    }
    return { done: t >= total, impactTriggered: false };
  }

  private fireNudge(withBumpShake = false): void {
    if (this.nudgeFired) return;
    this.nudgeFired = true;
    this.onNudge?.();
    if (withBumpShake) {
      this.onBumpShake?.();
    }
  }

  private animateArtifactFall(fallU: number, dirSign = -1): void {
    const u = Math.max(0, Math.min(1, fallU));
    const grav = u * u;
    this.artifactSprite.position.set(
      this.startArtX + dirSign * (32 + u * 56),
      this.startArtY + 10 + grav * (this.stageH * 0.65)
    );
    this.artifactSprite.rotation = dirSign * (0.28 + u * 0.68);
    const sBoost = 1 + u * 0.14;
    this.artifactSprite.scale.set(this.baseArtScaleX * sBoost, this.baseArtScaleY * sBoost);
    this.artifactShadow.alpha = Math.max(0, 0.2 * (1 - u * 3));
  }

  /** 意外 1：坏笑猫咪从右侧探身伸爪推落 */
  private animateCatPush(t: number, total: number): void {
    const baseX = this.stageW * 0.78;
    const baseY = this.ledgeY + 8;

    if (t < 0.62) {
      const u = t / 0.62;
      if (this.primaryActor) {
        this.primaryActor.position.set(baseX + (1 - u) * 52, baseY + Math.sin(t * 7) * 2.5);
        this.primaryActor.rotation = -0.02 + Math.sin(t * 5) * 0.025;
      }
      return;
    }

    if (t < 1.04) {
      const u = (t - 0.62) / 0.42;
      const lunge = Math.sin(u * Math.PI);
      if (this.primaryActor) {
        this.primaryActor.position.set(baseX - lunge * 54, baseY - lunge * 7);
        this.primaryActor.rotation = -lunge * 0.12;
      }
      if (u >= 0.34) {
        this.fireNudge(false);
        const pushU = (u - 0.34) / 0.66;
        const ease = 1 - Math.pow(1 - pushU, 2);
        this.artifactSprite.position.set(this.startArtX - ease * 32, this.startArtY + ease * 10);
        this.artifactSprite.rotation = -ease * 0.28;
        this.artifactShadow.position.set(this.startArtX - ease * 28, this.ledgeY + 3);
      }
      return;
    }

    if (this.primaryActor) {
      this.primaryActor.position.set(baseX, baseY);
      this.primaryActor.rotation = 0.06;
    }
    this.animateArtifactFall((t - 1.04) / (total - 1.04), -1);
  }

  /** 意外 2：猫狗追逐，小柴犬刹不住车猛撞边柜震落藏品 */
  private animateDogChase(t: number, total: number): void {
    // 惊慌逃跑的猫率先从右向左疾驰掠过台面后方
    if (this.secondaryActor) {
      const catU = Math.min(1.4, t / 0.85);
      const cx = this.stageW * (1.18 - catU * 1.45);
      const bounce = Math.abs(Math.sin(t * 18)) * 18;
      this.secondaryActor.position.set(cx, this.ledgeY - 4 - bounce);
      this.secondaryActor.rotation = -0.1 + Math.sin(t * 18) * 0.08;
    }

    // 小柴犬紧追其后在 0.88s 处刹不住车一头撞上木边柜！
    const dogY = this.stageH * 0.86;
    if (t < 0.88) {
      const u = t / 0.88;
      const ease = 1 - Math.pow(1 - u, 1.6);
      if (this.primaryActor) {
        const dx = this.stageW * (1.25 - ease * 0.62);
        const hop = Math.abs(Math.sin(t * 19)) * 14;
        this.primaryActor.position.set(dx, dogY - hop);
        this.primaryActor.rotation = -0.08;
      }
      return;
    }

    this.fireNudge(true);

    // 撞柜瞬间背景与边柜猛烈震晃，柴犬弹回发懵
    const after = t - 0.88;
    if (after < 0.25) {
      const shake = Math.sin(after * 55) * (1 - after / 0.25) * 9;
      this.bgLayer.position.set(shake, Math.abs(shake) * 0.3);
      if (this.primaryActor) {
        this.primaryActor.position.set(this.stageW * 0.63 + after * 48, dogY);
        this.primaryActor.rotation = 0.14;
      }
      const wob = after / 0.25;
      this.artifactSprite.position.set(this.startArtX - wob * 32, this.startArtY + wob * 10);
      this.artifactSprite.rotation = -wob * 0.28 + Math.sin(after * 45) * 0.1;
      return;
    }

    this.bgLayer.position.set(0, 0);
    if (this.primaryActor) {
      this.primaryActor.position.set(this.stageW * 0.69, dogY);
      this.primaryActor.rotation = 0.08;
    }
    this.animateArtifactFall((after - 0.25) / (total - 1.13), -1);
  }

  /** 意外 3：可爱小宝宝踮脚爬高伸手好奇碰掉 */
  private animateToddlerPoke(t: number, total: number): void {
    const standX = this.stageW * 0.66;
    const floorY = this.stageH * 0.92;

    if (t < 0.68) {
      const u = t / 0.68;
      const ease = 1 - Math.pow(1 - u, 2);
      if (this.primaryActor) {
        const waddle = Math.sin(t * 14) * 5;
        this.primaryActor.position.set(standX + (1 - ease) * 65, floorY - ease * 36 + Math.abs(waddle));
        this.primaryActor.rotation = Math.sin(t * 14) * 0.04;
      }
      return;
    }

    if (t < 1.08) {
      // 踮起小脚丫努力往上伸出小手戳了一下器物！
      const u = (t - 0.68) / 0.4;
      const reach = Math.sin(u * Math.PI);
      if (this.primaryActor) {
        this.primaryActor.position.set(standX - reach * 22, floorY - 36 - reach * 34);
        this.primaryActor.rotation = -reach * 0.07;
      }
      if (u >= 0.4) {
        this.fireNudge(false);
        const pushU = (u - 0.4) / 0.6;
        this.artifactSprite.position.set(this.startArtX - pushU * 32, this.startArtY + pushU * 10);
        this.artifactSprite.rotation = -pushU * 0.28;
      }
      return;
    }

    if (this.primaryActor) {
      // 闯祸后可爱地小退一步定格
      this.primaryActor.position.set(standX + 12, floorY - 24);
      this.primaryActor.rotation = 0.05;
    }
    this.animateArtifactFall((t - 1.08) / (total - 1.08), -1);
  }

  /** 意外 4：经典猫鼠大追逐（小老鼠灵巧跳过，猫咪猛扑刹不住撞翻展品） */
  private animateTomJerryChase(t: number, total: number): void {
    // 机灵小老鼠叼着奶酪先在 0~0.95s 灵巧飞跃过展品跑进左墙洞
    if (this.secondaryActor) {
      const mU = Math.min(1.25, t / 0.88);
      const mx = this.stageW * (1.12 - mU * 1.28);
      const leap = Math.sin(Math.min(1, mU) * Math.PI) * 34 + Math.abs(Math.sin(t * 22)) * 8;
      this.secondaryActor.position.set(mx, this.ledgeY + 2 - leap);
      this.secondaryActor.rotation = -0.06 + Math.sin(t * 22) * 0.08;
    }

    // 奶牛猫紧随其后猛扑，在 0.92s 直接撞飞台面上的展品！
    const catY = this.ledgeY + 8;
    if (t < 0.92) {
      const u = Math.max(0, (t - 0.18) / 0.74);
      if (this.primaryActor) {
        const cx = this.stageW * (1.28 - u * 0.66);
        const pounce = Math.abs(Math.sin(t * 16)) * 16;
        this.primaryActor.position.set(cx, catY - pounce);
        this.primaryActor.rotation = -0.14;
      }
      return;
    }

    this.fireNudge(true);
    const after = t - 0.92;
    if (this.primaryActor) {
      const skid = Math.min(1, after / 0.35);
      this.primaryActor.position.set(this.stageW * (0.62 - skid * 0.1), catY);
      this.primaryActor.rotation = -0.14 + skid * 0.24;
    }

    if (after < 0.22) {
      const p = after / 0.22;
      this.artifactSprite.position.set(this.startArtX - p * 32, this.startArtY + p * 10);
      this.artifactSprite.rotation = -p * 0.28;
      return;
    }
    this.animateArtifactFall((after - 0.22) / (total - 1.14), -1);
  }

  destroy(): void {
    this.container.destroy({ children: true });
  }
}
