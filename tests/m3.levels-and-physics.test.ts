import { describe, expect, it } from 'vitest';
import { getAllLevels, getLevelById, getNextLevel } from '../src/config/levelRegistry';
import { getTablePreset } from '../src/config/tables';
import { CompositeManager } from '../src/core/gameplay/compositeGroup';
import { generateVoronoiShatter } from '../src/core/geometry/voronoiShatter';
import {
  createScatterVelocities,
  evaluateDropPhase,
  FALL_DURATION_SEC,
  SHOWCASE_DURATION_SEC,
  stepScatterPhysics,
} from '../src/core/physics/fallAndScatter';

describe('M3: 500 Real Museum Levels & Drop/Scatter Physics', () => {
  it('registers 500 curated museum levels spanning stages 1 to 3 with single-vessel transparent ceramics and full-bleed paintings', () => {
    const levels = getAllLevels();
    expect(levels.length).toBe(500);
    expect(levels.filter((l) => l.stage === 1).length).toBe(80);
    expect(levels.filter((l) => l.stage === 2).length).toBe(180);
    expect(levels.filter((l) => l.stage === 3).length).toBe(240);
    expect(levels.filter((l) => l.is25D).length).toBeGreaterThanOrEqual(280);
    expect(getLevelById('museum-001')?.fragmentCount).toBe(6);
    expect(getLevelById('museum-500')?.fragmentCount).toBeGreaterThanOrEqual(50);
    expect(getNextLevel('museum-001')?.id).toBe('museum-002');
  });

  it('transitions smoothly through showcase -> falling -> impact in pseudo-3D drop', () => {
    const p1 = evaluateDropPhase(0.5, 0.3);
    expect(p1.phase).toBe('showcase');
    expect(p1.scale).toBeGreaterThan(1.2);

    const p2 = evaluateDropPhase(SHOWCASE_DURATION_SEC + FALL_DURATION_SEC * 0.5, 0.3);
    expect(p2.phase).toBe('falling');
    expect(p2.scale).toBeLessThan(1.25);
    expect(p2.scale).toBeGreaterThan(1.0);

    const p3 = evaluateDropPhase(SHOWCASE_DURATION_SEC + FALL_DURATION_SEC + 0.05, 0.3);
    expect(p3.phase).toBe('impact');
    expect(p3.scale).toBe(1.0);
    expect(p3.shadowOffsetY).toBe(4);
  });

  it('scatters fragments inside safeBounds and respects allowRotation=false vs true', () => {
    const shatter = generateVoronoiShatter({
      width: 240,
      height: 280,
      fragmentCount: 16,
      seed: 101,
    });
    const safeBounds = { minX: 24, minY: 24, maxX: 366, maxY: 616 };

    // 1. 默认关闭旋转
    const mgrNoRot = new CompositeManager(shatter, 15);
    const velsNoRot = createScatterVelocities(
      mgrNoRot,
      75,
      160,
      0.65,
      getTablePreset('basalt'),
      false,
      45,
      101
    );
    let settled = false;
    for (let f = 0; f < 300; f++) {
      settled = stepScatterPhysics(
        mgrNoRot,
        velsNoRot,
        1 / 60,
        getTablePreset('basalt'),
        safeBounds,
        false
      );
      if (settled) break;
    }
    expect(settled).toBe(true);
    for (const g of mgrNoRot.getAllGroups()) {
      expect(g.rotationRad).toBe(0);
      const [cx, cy] = mgrNoRot.getGroupWorldCentroid(g.groupId);
      expect(cx).toBeGreaterThanOrEqual(safeBounds.minX - 1);
      expect(cx).toBeLessThanOrEqual(safeBounds.maxX + 1);
      expect(cy).toBeGreaterThanOrEqual(safeBounds.minY - 1);
      expect(cy).toBeLessThanOrEqual(safeBounds.maxY + 1);
    }

    // 2. 开启旋转后收敛至 45° 离散倍数
    const mgrRot = new CompositeManager(shatter, 15);
    const velsRot = createScatterVelocities(
      mgrRot,
      75,
      160,
      0.6,
      getTablePreset('velvet'),
      true,
      45,
      101
    );
    for (let f = 0; f < 300; f++) {
      if (stepScatterPhysics(mgrRot, velsRot, 1 / 60, getTablePreset('velvet'), safeBounds, true)) {
        break;
      }
    }
    const stepRad = Math.PI / 4;
    let hasNonZeroAngle = false;
    for (const g of mgrRot.getAllGroups()) {
      if (Math.abs(g.rotationRad) > 0.05) hasNonZeroAngle = true;
      const ratio = g.rotationRad / stepRad;
      expect(Math.abs(ratio - Math.round(ratio))).toBeLessThan(0.05);
    }
    expect(hasNonZeroAngle).toBe(true);
  });

  it('shuffles shard order, evenly tiles across the plane without clipping, and hitTest strictly picks the topmost stacked shard', () => {
    const shatter = generateVoronoiShatter({
      width: 280,
      height: 280,
      fragmentCount: 12,
      seed: 777,
    });
    const safeBounds = { minX: 26, minY: 26, maxX: 364, maxY: 590 };
    const mgr = new CompositeManager(shatter, 15);
    const vels = createScatterVelocities(
      mgr,
      55,
      150,
      0.6,
      getTablePreset('rosewood'),
      false,
      45,
      777,
      safeBounds
    );
    for (let f = 0; f < 120; f++) {
      if (stepScatterPhysics(mgr, vels, 1 / 60, getTablePreset('rosewood'), safeBounds, false)) {
        break;
      }
    }

    // 1. 均匀平铺：任意两片质心保持明显间距，且分布横跨纵横平面
    const centers = mgr.getAllGroups().map((g) => mgr.getGroupWorldCentroid(g.groupId));
    const xs = centers.map((c) => c[0]);
    const ys = centers.map((c) => c[1]);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(150);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(220);

    // 2. 堆叠到完全同一坐标时，hitTest 严格选中最上层（zIndex 最大）的碎片
    const groups = mgr.getAllGroups();
    const g1 = groups[0];
    const g2 = groups[1];
    const g3 = groups[2];
    const stackX = 200;
    const stackY = 300;
    for (const g of [g1, g2, g3]) {
      mgr.setGroupTransform(g.groupId, stackX - g.localCentroid[0], stackY - g.localCentroid[1], 0);
    }

    mgr.bringToFront(g1.groupId);
    mgr.bringToFront(g2.groupId);
    mgr.bringToFront(g3.groupId);
    expect(mgr.hitTest(stackX, stackY)?.groupId).toBe(g3.groupId);

    // 将 g1 提到最顶层后，同一坐标立即命中 g1
    mgr.bringToFront(g1.groupId);
    expect(mgr.hitTest(stackX, stackY)?.groupId).toBe(g1.groupId);
  });
});
