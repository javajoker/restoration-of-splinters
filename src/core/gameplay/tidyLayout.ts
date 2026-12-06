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
 * 估算某个复合组被更高 zIndex 碎片遮挡的比例（网格采样法，高效稳定）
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

  const samplePoints: Vec2[] = [];
  for (const fid of target.fragmentIds) {
    const frag = manager.fragmentsById.get(fid);
    if (!frag) continue;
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

interface PackBox {
  group: CompositeGroup;
  w: number;
  h: number;
  boxCx: number;
  boxCy: number;
  targetCx: number;
  targetCy: number;
}

interface ShelfRow {
  items: PackBox[];
  widthSum: number;
  maxH: number;
}

function packIntoShelves(items: readonly PackBox[], availW: number, gap: number): ShelfRow[] {
  const rows: ShelfRow[] = [];
  let cur: ShelfRow | null = null;

  for (const item of items) {
    const needed = cur ? cur.widthSum + gap + item.w : item.w;
    if (!cur || (cur.items.length > 0 && needed > availW)) {
      cur = { items: [item], widthSum: item.w, maxH: item.h };
      rows.push(cur);
    } else {
      cur.items.push(item);
      cur.widthSum += gap + item.w;
      if (item.h > cur.maxH) cur.maxH = item.h;
    }
  }
  return rows;
}

/**
 * 【重整桌面】全域防压叠均铺算法：
 * 充分利用整个安全案台（含中央区域），通过「自适应多行货架装箱 + 成对包围盒排斥松弛」
 * 尽可能让每一块碎片/复合体彼此完全分离、互不压叠，并确保所有碎片完整落于安全边界内。
 */
export function computeTidyLayoutPlan(
  manager: CompositeManager,
  safeBounds: SafeBounds,
  _occlusionThreshold = 0.4
): TidyMovePlan[] {
  const all = manager.getAllGroups();
  if (all.length <= 1) return [];

  const availW = Math.max(80, safeBounds.maxX - safeBounds.minX);
  const availH = Math.max(80, safeBounds.maxY - safeBounds.minY);

  const boxes: PackBox[] = all.map((g) => {
    const rawW = Math.max(12, g.worldAABB.maxX - g.worldAABB.minX);
    const rawH = Math.max(12, g.worldAABB.maxY - g.worldAABB.minY);
    const boxCx = (g.worldAABB.minX + g.worldAABB.maxX) * 0.5;
    const boxCy = (g.worldAABB.minY + g.worldAABB.maxY) * 0.5;
    return {
      group: g,
      w: Math.min(rawW, availW),
      h: Math.min(rawH, availH),
      boxCx,
      boxCy,
      targetCx: boxCx,
      targetCy: boxCy,
    };
  });

  // 按高度降序（再按面积降序）排布，优先为大块已拼复合体分配整洁行槽，最大化全域空间利用率
  boxes.sort((a, b) => b.h - a.h || b.w * b.h - a.w * a.h || a.group.groupId - b.group.groupId);

  // 1. 自适应挑选最大无重叠间距（优先宽松舒展，高密场景平滑收紧）
  const gapCandidates = [14, 10, 7, 4, 2, 0];
  let bestRows: ShelfRow[] = packIntoShelves(boxes, availW, 0);
  let chosenGap = 0;

  for (const gap of gapCandidates) {
    const rows = packIntoShelves(boxes, availW, gap);
    const totalH =
      rows.reduce((sum, r) => sum + r.maxH, 0) + Math.max(0, rows.length - 1) * gap;
    bestRows = rows;
    chosenGap = gap;
    if (totalH <= availH) {
      break;
    }
  }

  // 2. 将所有行均匀铺满整个安全案台（横向 space-evenly，纵向充分利用中央与上下空间）
  const rowCount = bestRows.length;
  const rawTotalH =
    bestRows.reduce((sum, r) => sum + r.maxH, 0) + Math.max(0, rowCount - 1) * chosenGap;

  if (rawTotalH <= availH) {
    // 空间充足：零重叠均布全桌面
    const extraY = availH - rawTotalH;
    const vStep = extraY / (rowCount + 1);
    let cursorY = safeBounds.minY + vStep;

    for (const row of bestRows) {
      const rowCy = cursorY + row.maxH * 0.5;
      const itemsW = row.items.reduce((s, it) => s + it.w, 0);
      const extraX = Math.max(0, availW - itemsW);
      const hStep = extraX / (row.items.length + 1);
      let cursorX = safeBounds.minX + hStep;

      for (const item of row.items) {
        item.targetCx = cursorX + item.w * 0.5;
        item.targetCy = rowCy;
        cursorX += item.w + hStep;
      }
      cursorY += row.maxH + chosenGap + vStep;
    }
  } else {
    // 极高密度满载场景（如 60 块大碎片）：按比例压缩行距后做迭代排斥松弛，将重叠降至物理极限最小
    const firstHalfH = bestRows[0].maxH * 0.5;
    const lastHalfH = bestRows[rowCount - 1].maxH * 0.5;
    const minRowY = safeBounds.minY + firstHalfH;
    const maxRowY = Math.max(minRowY, safeBounds.maxY - lastHalfH);

    for (let rIdx = 0; rIdx < rowCount; rIdx++) {
      const row = bestRows[rIdx];
      const t = rowCount === 1 ? 0.5 : rIdx / (rowCount - 1);
      const rowCy = minRowY + (maxRowY - minRowY) * t;
      const itemsW = row.items.reduce((s, it) => s + it.w, 0);
      const extraX = Math.max(0, availW - itemsW);
      const hStep = extraX / (row.items.length + 1);
      let cursorX = safeBounds.minX + hStep;

      for (const item of row.items) {
        item.targetCx = cursorX + item.w * 0.5;
        item.targetCy = rowCy;
        cursorX += item.w + hStep;
      }
    }

    // 24 轮成对 AABB 最小穿透轴排斥松弛 + 安全区约束
    const pad = 2;
    for (let iter = 0; iter < 24; iter++) {
      let moved = false;
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i];
          const b = boxes[j];
          const dx = b.targetCx - a.targetCx;
          const dy = b.targetCy - a.targetCy;
          const overlapX = (a.w + b.w) * 0.5 + pad - Math.abs(dx);
          const overlapY = (a.h + b.h) * 0.5 + pad - Math.abs(dy);
          if (overlapX > 0.5 && overlapY > 0.5) {
            moved = true;
            if (overlapX < overlapY) {
              const dir = dx === 0 ? (i % 2 === 0 ? 1 : -1) : Math.sign(dx);
              const shift = overlapX * 0.52;
              a.targetCx -= dir * shift;
              b.targetCx += dir * shift;
            } else {
              const dir = dy === 0 ? (j % 2 === 0 ? 1 : -1) : Math.sign(dy);
              const shift = overlapY * 0.52;
              a.targetCy -= dir * shift;
              b.targetCy += dir * shift;
            }
          }
        }
      }
      for (const item of boxes) {
        const minCx = safeBounds.minX + item.w * 0.5;
        const maxCx = Math.max(minCx, safeBounds.maxX - item.w * 0.5);
        const minCy = safeBounds.minY + item.h * 0.5;
        const maxCy = Math.max(minCy, safeBounds.maxY - item.h * 0.5);
        item.targetCx = Math.max(minCx, Math.min(maxCx, item.targetCx));
        item.targetCy = Math.max(minCy, Math.min(maxCy, item.targetCy));
      }
      if (!moved) break;
    }
  }

  // 3. 最终安全边界夹紧并生成平滑位移方案
  const plans: TidyMovePlan[] = [];
  for (const item of boxes) {
    const minCx = safeBounds.minX + item.w * 0.5;
    const maxCx = Math.max(minCx, safeBounds.maxX - item.w * 0.5);
    const minCy = safeBounds.minY + item.h * 0.5;
    const maxCy = Math.max(minCy, safeBounds.maxY - item.h * 0.5);
    const finalCx = Math.max(minCx, Math.min(maxCx, item.targetCx));
    const finalCy = Math.max(minCy, Math.min(maxCy, item.targetCy));
    const dx = finalCx - item.boxCx;
    const dy = finalCy - item.boxCy;

    plans.push({
      groupId: item.group.groupId,
      fromTx: item.group.tx,
      fromTy: item.group.ty,
      toTx: item.group.tx + dx,
      toTy: item.group.ty + dy,
    });
  }

  return plans;
}
