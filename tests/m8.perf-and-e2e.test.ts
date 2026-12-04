import { describe, expect, it } from 'vitest';
import { getLevelById } from '../src/config/levelRegistry';
import { CompositeManager } from '../src/core/gameplay/compositeGroup';
import {
  calculateStarRating,
  restoreManagerFromSnapshot,
  serializeProgressSnapshot,
} from '../src/core/gameplay/scoringAndSave';
import { computeTidyLayoutPlan } from '../src/core/gameplay/tidyLayout';
import { scaleNormalizedContour } from '../src/core/geometry/contour';
import { generateVoronoiShatter } from '../src/core/geometry/voronoiShatter';

describe('M8: 60-Fragment Stress, Full Assembly Closure & Save Round-Trip', () => {
  it('completes 60-shard irregular porcelain shatter with organic jagged edges, sub-1ms snap, tidy layout, mid-game restore, and full clear', () => {
    const lvl500 = getLevelById('museum-500')!;
    expect(lvl500).toBeDefined();
    expect(lvl500.fragmentCount).toBeGreaterThanOrEqual(50);

    // 凤耳尊近似异形轮廓
    const zunContour = scaleNormalizedContour(
      [
        [0.74, 0.04],
        [0.74, 0.09],
        [0.65, 0.14],
        [0.78, 0.22],
        [0.76, 0.36],
        [0.66, 0.40],
        [0.82, 0.50],
        [0.84, 0.72],
        [0.77, 0.88],
        [0.79, 0.96],
        [0.21, 0.96],
        [0.23, 0.88],
        [0.16, 0.72],
        [0.18, 0.50],
        [0.34, 0.40],
        [0.24, 0.36],
        [0.22, 0.22],
        [0.35, 0.14],
        [0.26, 0.09],
        [0.26, 0.04],
      ],
      280,
      390
    );

    const tShatterStart = performance.now();
    const shatter = generateVoronoiShatter({
      width: 280,
      height: 390,
      fragmentCount: 60,
      boundary: zunContour,
      seed: 20261204,
      haloExpandRange: 10,
    });
    const shatterMs = performance.now() - tShatterStart;
    expect(shatterMs).toBeLessThan(250);
    expect(shatter.fragments.length).toBeGreaterThanOrEqual(45);

    const manager = new CompositeManager(shatter, 10);
    // 模拟散开
    manager.getAllGroups().forEach((g, idx) => {
      manager.setGroupTransform(g.groupId, 40 + (idx % 7) * 28, 60 + Math.floor(idx / 7) * 32, 0);
    });

    // 1. 满载单帧吸附耗时 < 1ms
    const snapParams = {
      haloExpandRange: 10,
      snapOverlapThreshold: 0.75,
      allowRotation: false,
      rotationSnapToleranceDeg: 15,
    };
    const tSnapStart = performance.now();
    const frames = 200;
    for (let i = 0; i < frames; i++) {
      const g = manager.getAllGroups()[i % manager.groupCount];
      manager.evaluateSnap(g.groupId, snapParams);
    }
    const avgSnapMs = (performance.now() - tSnapStart) / frames;
    expect(avgSnapMs).toBeLessThan(1.0);

    // 2. 重整桌面在 60 块场景下正常运行
    const tidyPlan = computeTidyLayoutPlan(manager, { minX: 24, minY: 24, maxX: 366, maxY: 616 }, 0.4);
    expect(Array.isArray(tidyPlan)).toBe(true);

    // 3. 模拟合并一半后执行中途存档序列化并完整恢复
    const halfTarget = Math.floor(manager.totalFragmentCount / 2);
    while (manager.groupCount > halfTarget) {
      const pair = manager.findUnmergedAdjacentPair();
      expect(pair).not.toBeNull();
      const { groupA, groupB } = pair!;
      manager.setGroupTransform(groupA.groupId, groupB.tx, groupB.ty, groupB.rotationRad);
      const evalRes = manager.evaluateSnap(groupA.groupId, snapParams);
      expect(evalRes.bestSnap).not.toBeNull();
      manager.mergeGroups(groupA.groupId, groupB.groupId);
    }

    const saveSnap = serializeProgressSnapshot({
      levelId: lvl500.id,
      isUgc: false,
      imageWidth: 640,
      imageHeight: 900,
      allowRotation: false,
      tableMaterial: 'rosewood',
      manager,
      elapsedSec: 75,
      moveCount: 38,
      hintUsedCount: 0,
    });

    const restored = restoreManagerFromSnapshot(saveSnap, 10);
    expect(restored.groupCount).toBe(manager.groupCount);
    expect(restored.mergedCount).toBe(manager.mergedCount);
    expect(restored.getAllSealedSegments().length).toBe(manager.getAllSealedSegments().length);

    // 4. 在恢复后的管理器上继续拼接直至连通分量 = 1 完整通关
    while (!restored.isCleared) {
      const pair = restored.findUnmergedAdjacentPair();
      expect(pair).not.toBeNull();
      const { groupA, groupB } = pair!;
      restored.setGroupTransform(groupA.groupId, groupB.tx, groupB.ty, groupB.rotationRad);
      const res = restored.mergeGroups(groupA.groupId, groupB.groupId);
      expect(res).not.toBeNull();
    }

    expect(restored.groupCount).toBe(1);
    expect(restored.mergedCount).toBe(restored.totalMergesRequired);
    expect(restored.getAllSealedSegments().length).toBeGreaterThanOrEqual(restored.totalMergesRequired);

    const rating = calculateStarRating({
      fragmentCount: restored.totalFragmentCount,
      elapsedSec: 120,
      hintUsedCount: 0,
      allowRotation: false,
    });
    expect(rating.stars).toBe(3);
  });
});
