import {
  pointInPolygon,
  transformPoint,
  type Vec2,
} from '../geometry/types';
import type { SafeBounds } from '../physics/fallAndScatter';
import type { CompositeGroup, CompositeManager } from './compositeGroup';

export interface TidyMovePlan {
  groupId: number;
  fromTx: number;
  fromTy: number;
  toTx: number;
  toTy: number;
}

/**
 * 估算非最大复合组被更高 zIndex 碎片遮挡的比例（网格采样法，高效稳定）
 */
export function estimateOcclusionRatio(
  manager: CompositeManager,
  target: CompositeGroup,
  allGroups: readonly CompositeGroup[]
): number {
  const higherGroups = allGroups.filter(
    (g) =>
      g.groupId !== target.groupId &&
      g.zIndex > target.zIndex &&
      g.worldAABB.minX <= target.worldAABB.maxX &&
      g.worldAABB.maxX >= target.worldAABB.minX &&
      g.worldAABB.minY <= target.worldAABB.maxY &&
      g.worldAABB.maxY >= target.worldAABB.minY
  );
  if (higherGroups.length === 0) return 0;

  // 在 target 碎片内采样约 16~24 个内部测试点
  const samplePoints: Vec2[] = [];
  for (const fid of target.fragmentIds) {
    const frag = manager.fragmentsById.get(fid);
    if (!frag) continue;
    // 质心 + 向每个顶点插值 0.55 的内部点
    samplePoints.push(transformPoint(frag.centroid, target.tx, target.ty, target.rotationRad));
    const stride = Math.max(1, Math.floor(frag.polygon.length / 5));
    for (let i = 0; i < frag.polygon.length; i += stride) {
      const vx = frag.centroid[0] + (frag.polygon[i][0] - frag.centroid[0]) * 0.55;
      const vy = frag.centroid[1] + (frag.polygon[i][1] - frag.centroid[1]) * 0.55;
      samplePoints.push(transformPoint([vx, vy], target.tx, target.ty, target.rotationRad));
    }
    if (samplePoints.length >= 24) break;
  }

  if (samplePoints.length === 0) return 0;

  let occluded = 0;
  for (const [wx, wy] of samplePoints) {
    let covered = false;
    for (const upper of higherGroups) {
      if (
        wx < upper.worldAABB.minX ||
        wx > upper.worldAABB.maxX ||
        wy < upper.worldAABB.minY ||
        wy > upper.worldAABB.maxY
      ) {
        continue;
      }
      const dx = wx - upper.tx;
      const dy = wy - upper.ty;
      const cos = Math.cos(-upper.rotationRad);
      const sin = Math.sin(-upper.rotationRad);
      const localPt: Vec2 = [dx * cos - dy * sin, dx * sin + dy * cos];
      for (const ufid of upper.fragmentIds) {
        const ufrag = manager.fragmentsById.get(ufid);
        if (ufrag && pointInPolygon(localPt, ufrag.polygon)) {
          covered = true;
          break;
        }
      }
      if (covered) break;
    }
    if (covered) occluded++;
  }

  return occluded / samplePoints.length;
}

/**
 * 【重整桌面】规划被压底层（遮挡率 >= 40%）的孤立/小碎片平滑散排至四周可视空白区域
 */
export function computeTidyLayoutPlan(
  manager: CompositeManager,
  safeBounds: SafeBounds,
  occlusionThreshold = 0.4
): TidyMovePlan[] {
  const all = manager.getAllGroups();
  if (all.length <= 1) return [];

  // 找出碎片数最多的主复合体，保持主拼图区稳定不被打乱
  let mainGroup = all[0];
  for (const g of all) {
    if (
      g.fragmentIds.size > mainGroup.fragmentIds.size ||
      (g.fragmentIds.size === mainGroup.fragmentIds.size && g.zIndex > mainGroup.zIndex)
    ) {
      mainGroup = g;
    }
  }

  const candidates = all.filter((g) => g.groupId !== mainGroup.groupId);
  let toMove = candidates.filter(
    (g) => estimateOcclusionRatio(manager, g, all) >= occlusionThreshold
  );

  // 若无显著遮挡碎片，则对所有未合并的单块孤立碎片执行边缘规整（提升实用性）
  if (toMove.length === 0) {
    toMove = candidates.filter((g) => g.fragmentIds.size === 1);
  }
  if (toMove.length === 0) {
    toMove = candidates.slice(0, Math.min(4, candidates.length));
  }

  // 在安全区四周边缘生成均匀泊位候选点（左右两侧优先，其次上下两缘）
  const padX = Math.min(46, (safeBounds.maxX - safeBounds.minX) * 0.14);
  const padY = Math.min(46, (safeBounds.maxY - safeBounds.minY) * 0.12);
  const leftX = safeBounds.minX + padX * 0.45;
  const rightX = safeBounds.maxX - padX * 0.45;
  const topY = safeBounds.minY + padY * 0.45;
  const bottomY = safeBounds.maxY - padY * 0.45;

  const slots: Vec2[] = [];
  const sideRows = Math.max(4, Math.ceil(toMove.length / 2) + 1);
  for (let i = 0; i < sideRows; i++) {
    const t = sideRows === 1 ? 0.5 : i / (sideRows - 1);
    const y = topY + (bottomY - topY) * t;
    slots.push([leftX, y]);
    slots.push([rightX, y]);
  }
  const topCols = 4;
  for (let i = 1; i < topCols; i++) {
    const x = leftX + ((rightX - leftX) * i) / topCols;
    slots.push([x, topY]);
    slots.push([x, bottomY]);
  }

  // 过滤掉与主复合体包围盒重叠过深的泊位
  const mainBox = mainGroup.worldAABB;
  const filteredSlots = slots.filter(
    ([sx, sy]) =>
      sx < mainBox.minX - 10 ||
      sx > mainBox.maxX + 10 ||
      sy < mainBox.minY - 10 ||
      sy > mainBox.maxY + 10
  );
  const usableSlots = filteredSlots.length >= toMove.length ? filteredSlots : slots;

  const usedSlotIdx = new Set<number>();
  const plans: TidyMovePlan[] = [];

  for (const group of toMove) {
    const curC = manager.getGroupWorldCentroid(group.groupId);
    let bestIdx = -1;
    let bestDist = Infinity;

    for (let i = 0; i < usableSlots.length; i++) {
      if (usedSlotIdx.has(i)) continue;
      const d = Math.hypot(usableSlots[i][0] - curC[0], usableSlots[i][1] - curC[1]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) {
      bestIdx = plans.length % usableSlots.length;
    } else {
      usedSlotIdx.add(bestIdx);
    }

    const [targetCx, targetCy] = usableSlots[bestIdx];
    const halfW = Math.min(
      (safeBounds.maxX - safeBounds.minX) * 0.38,
      (group.worldAABB.maxX - group.worldAABB.minX) * 0.5
    );
    const halfH = Math.min(
      (safeBounds.maxY - safeBounds.minY) * 0.38,
      (group.worldAABB.maxY - group.worldAABB.minY) * 0.5
    );
    const minCx = Math.max(safeBounds.minX, safeBounds.minX - 10 + halfW);
    const maxCx = Math.min(safeBounds.maxX, safeBounds.maxX + 10 - halfW);
    const minCy = Math.max(safeBounds.minY, safeBounds.minY - 10 + halfH);
    const maxCy = Math.min(safeBounds.maxY, safeBounds.maxY + 10 - halfH);

    const clampedCx = Math.max(minCx, Math.min(maxCx, targetCx));
    const clampedCy = Math.max(minCy, Math.min(maxCy, targetCy));
    const dx = clampedCx - curC[0];
    const dy = clampedCy - curC[1];

    plans.push({
      groupId: group.groupId,
      fromTx: group.tx,
      fromTy: group.ty,
      toTx: group.tx + dx,
      toTy: group.ty + dy,
    });
  }

  return plans;
}
