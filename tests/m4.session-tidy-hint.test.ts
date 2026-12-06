import { describe, expect, it } from 'vitest';
import { CompositeManager } from '../src/core/gameplay/compositeGroup';
import { CooldownTracker, HintAssistant } from '../src/core/gameplay/hintSystem';
import {
  calculateStarRating,
  restoreManagerFromSnapshot,
  serializeProgressSnapshot,
} from '../src/core/gameplay/scoringAndSave';
import { computeTidyLayoutPlan, estimateOcclusionRatio } from '../src/core/gameplay/tidyLayout';
import { generateVoronoiShatter } from '../src/core/geometry/voronoiShatter';

describe('M4: Star Rating, Cooldowns, Tidy Layout, Hint & Progress Restore', () => {
  it('computes 1~3 stars accurately based on time, hints, and rotation mode', () => {
    const s3 = calculateStarRating({
      fragmentCount: 16,
      elapsedSec: 40,
      hintUsedCount: 0,
      allowRotation: false,
    });
    expect(s3.stars).toBe(3);

    const s2ByHint = calculateStarRating({
      fragmentCount: 16,
      elapsedSec: 30,
      hintUsedCount: 1,
      allowRotation: false,
    });
    expect(s2ByHint.stars).toBe(2);

    const s1 = calculateStarRating({
      fragmentCount: 16,
      elapsedSec: 400,
      hintUsedCount: 3,
      allowRotation: false,
    });
    expect(s1.stars).toBe(1);

    const rotTarget = calculateStarRating({
      fragmentCount: 16,
      elapsedSec: 70,
      hintUsedCount: 0,
      allowRotation: true,
    });
    expect(rotTarget.target3StarSec).toBeGreaterThan(s3.target3StarSec);
    expect(rotTarget.stars).toBe(3);
  });

  it('enforces configurable hint and tidy cooldowns including 0s debug bypass', () => {
    const cd = new CooldownTracker(30);
    expect(cd.isReady).toBe(true);
    expect(cd.trigger()).toBe(true);
    expect(cd.isReady).toBe(false);
    expect(cd.trigger()).toBe(false);

    cd.tick(15);
    expect(cd.remaining).toBeCloseTo(15, 2);
    expect(cd.progressRatio).toBeCloseTo(0.5, 2);

    cd.tick(16);
    expect(cd.isReady).toBe(true);

    // 改为 0 秒冷却（配置项热更新）
    cd.setCooldownSec(0);
    expect(cd.trigger()).toBe(true);
    expect(cd.isReady).toBe(true);
  });

  it('detects occluded shards under a large group and tidies them into visible edge slots', () => {
    const shatter = generateVoronoiShatter({
      width: 260,
      height: 260,
      fragmentCount: 12,
      seed: 777,
    });
    const manager = new CompositeManager(shatter, 15);
    // 将所有碎片放到同一位置模拟完全堆叠，并合并其中 3 块作为最高层主复合体
    const nbs = Array.from(shatter.adjacency.get(0)!);
    manager.mergeGroups(nbs[0], 0);
    const mainGroup = manager.getGroup(0)!;
    // 把另一块孤立碎片强行压在主复合体下方完全重合
    const other = manager.getAllGroups().find((g) => g.groupId !== mainGroup.groupId)!;
    const mainCenter = manager.getGroupWorldCentroid(mainGroup.groupId);
    const otherCenter = manager.getGroupWorldCentroid(other.groupId);
    manager.translateGroup(other.groupId, mainCenter[0] - otherCenter[0], mainCenter[1] - otherCenter[1]);
    manager.bringToFront(mainGroup.groupId);

    const occ = estimateOcclusionRatio(manager, other, manager.getAllGroups());
    expect(occ).toBeGreaterThan(0.4);

    const safeBounds = { minX: 24, minY: 24, maxX: 366, maxY: 616 };
    const plans = computeTidyLayoutPlan(manager, safeBounds, 0.4);
    expect(plans.length).toBeGreaterThanOrEqual(1);
    expect(plans.some((p) => p.groupId === other.groupId)).toBe(true);

    // 执行重整后，所有碎片均匀分布于整个案台（含中央区域）且彼此不再互相压叠（遮挡率降为 0）
    for (const p of plans) {
      manager.setGroupTransform(p.groupId, p.toTx, p.toTy);
    }
    const occAfter = estimateOcclusionRatio(manager, other, manager.getAllGroups());
    expect(occAfter).toBe(0);
    for (const g of manager.getAllGroups()) {
      expect(g.worldAABB.minX).toBeGreaterThanOrEqual(safeBounds.minX - 1);
      expect(g.worldAABB.maxX).toBeLessThanOrEqual(safeBounds.maxX + 1);
      expect(g.worldAABB.minY).toBeGreaterThanOrEqual(safeBounds.minY - 1);
      expect(g.worldAABB.maxY).toBeLessThanOrEqual(safeBounds.maxY + 1);
    }
  });

  it('triggers HintAssistant, brings adjacent pair to front, and expires after 3s', () => {
    const shatter = generateVoronoiShatter({
      width: 240,
      height: 240,
      fragmentCount: 10,
      seed: 333,
    });
    const manager = new CompositeManager(shatter, 15);
    const hint = new HintAssistant(20);

    const r1 = hint.triggerHint(manager);
    expect(r1.triggered).toBe(true);
    expect(r1.pair?.sharedEdges.length).toBeGreaterThanOrEqual(1);
    expect(hint.currentHighlight).not.toBeNull();

    // 冷却中不可重复触发
    const r2 = hint.triggerHint(manager);
    expect(r2.triggered).toBe(false);
    expect(r2.reason).toBe('cooldown');

    // 3 秒后高亮消失，但 CD 仍剩余 17 秒
    hint.tick(3.1);
    expect(hint.currentHighlight).toBeNull();
    expect(hint.cooldown.remaining).toBeCloseTo(16.9, 1);
  });

  it('serializes and restores full gameplay progress losslessly', () => {
    const shatter = generateVoronoiShatter({
      width: 280,
      height: 320,
      fragmentCount: 14,
      seed: 555,
    });
    const manager = new CompositeManager(shatter, 15);
    const nb = Array.from(shatter.adjacency.get(0)!)[0];
    manager.setGroupTransform(0, 42, 88, Math.PI / 4);
    manager.setGroupTransform(nb, 42, 88, Math.PI / 4);
    manager.mergeGroups(nb, 0);

    const snapshot = serializeProgressSnapshot({
      levelId: 'level-006',
      isUgc: false,
      imageWidth: 620,
      imageHeight: 880,
      allowRotation: true,
      tableMaterial: 'velvet',
      manager,
      elapsedSec: 53,
      moveCount: 19,
      hintUsedCount: 1,
    });

    const restored = restoreManagerFromSnapshot(snapshot, 15);
    expect(restored.totalFragmentCount).toBe(manager.totalFragmentCount);
    expect(restored.groupCount).toBe(manager.groupCount);
    expect(restored.mergedCount).toBe(1);
    expect(restored.getGroup(0)?.tx).toBeCloseTo(42, 4);
    expect(restored.getGroup(0)?.rotationRad).toBeCloseTo(Math.PI / 4, 4);
    expect(restored.getMergedEdgeKeys().length).toBe(manager.getMergedEdgeKeys().length);
  });
});
