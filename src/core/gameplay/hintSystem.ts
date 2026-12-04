import type { SharedEdgeInfo } from '../geometry/types';
import type { CompositeGroup, CompositeManager } from './compositeGroup';

export interface ActiveHintHighlight {
  groupAId: number;
  groupBId: number;
  sharedEdges: SharedEdgeInfo[];
  remainingSec: number;
  durationSec: number;
}

/**
 * 通用可配置冷却控制器（用于【金石观微】提示 CD 与【重整桌面】防连点 CD）
 */
export class CooldownTracker {
  private cooldownSec: number;
  private remainingSec = 0;

  constructor(cooldownSec: number) {
    this.cooldownSec = Math.max(0, cooldownSec);
  }

  setCooldownSec(seconds: number): void {
    this.cooldownSec = Math.max(0, seconds);
    if (this.remainingSec > this.cooldownSec) {
      this.remainingSec = this.cooldownSec;
    }
  }

  get totalCooldownSec(): number {
    return this.cooldownSec;
  }

  get remaining(): number {
    return this.remainingSec;
  }

  get isReady(): boolean {
    return this.remainingSec <= 0.001;
  }

  /**
   * 剩余冷却进度比例 [0, 1]（0 表示已就绪）
   */
  get progressRatio(): number {
    if (this.cooldownSec <= 0) return 0;
    return Math.min(1, Math.max(0, this.remainingSec / this.cooldownSec));
  }

  trigger(): boolean {
    if (!this.isReady) return false;
    this.remainingSec = this.cooldownSec;
    return true;
  }

  reset(): void {
    this.remainingSec = 0;
  }

  tick(dtSec: number): void {
    if (this.remainingSec > 0) {
      this.remainingSec = Math.max(0, this.remainingSec - Math.max(0, dtSec));
    }
  }
}

/**
 * 【金石观微】局内提示辅助器：
 * 检索一对最佳未合并逻辑邻接组，置顶两者并高亮其共享匹配边缘 3 秒，接入可配置 CD 与激励视频跳过回调
 */
export class HintAssistant {
  readonly cooldown: CooldownTracker;
  private activeHint: ActiveHintHighlight | null = null;
  private readonly highlightDurationSec = 3.0;

  constructor(cooldownSeconds: number) {
    this.cooldown = new CooldownTracker(cooldownSeconds);
  }

  get currentHighlight(): ActiveHintHighlight | null {
    return this.activeHint;
  }

  setCooldownSeconds(seconds: number): void {
    this.cooldown.setCooldownSec(seconds);
  }

  triggerHint(
    manager: CompositeManager,
    bypassCooldown = false
  ): {
    triggered: boolean;
    reason?: 'cooldown' | 'none_available';
    pair?: { groupA: CompositeGroup; groupB: CompositeGroup; sharedEdges: SharedEdgeInfo[] };
  } {
    if (!bypassCooldown && !this.cooldown.isReady) {
      return { triggered: false, reason: 'cooldown' };
    }

    const pair = manager.findUnmergedAdjacentPair();
    if (!pair) {
      return { triggered: false, reason: 'none_available' };
    }

    if (!bypassCooldown) {
      this.cooldown.trigger();
    }

    manager.bringToFront(pair.groupA.groupId);
    manager.bringToFront(pair.groupB.groupId);

    this.activeHint = {
      groupAId: pair.groupA.groupId,
      groupBId: pair.groupB.groupId,
      sharedEdges: pair.sharedEdges,
      remainingSec: this.highlightDurationSec,
      durationSec: this.highlightDurationSec,
    };

    return { triggered: true, pair };
  }

  clearHighlight(): void {
    this.activeHint = null;
  }

  tick(dtSec: number): void {
    this.cooldown.tick(dtSec);
    if (this.activeHint) {
      this.activeHint.remainingSec = Math.max(0, this.activeHint.remainingSec - dtSec);
      if (this.activeHint.remainingSec <= 0) {
        this.activeHint = null;
      }
    }
  }
}
