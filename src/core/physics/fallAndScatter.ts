import type { TablePreset } from '../../config/tables';
import type { CompositeManager } from '../gameplay/compositeGroup';
import { createSeededRng, wrapAngleRad, type Vec2 } from '../geometry/types';

export interface SafeBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DropPhaseState {
  phase: 'showcase' | 'falling' | 'impact';
  elapsedSec: number;
  scale: number;
  shadowOffsetY: number;
  shadowAlpha: number;
  rotationRad: number;
}

export interface ShardVelocity {
  groupId: number;
  /** 撞击瞬间起始坐标 */
  startTx: number;
  startTy: number;
  /** 爆发期过渡顶点（模拟碎裂瞬间的径向弹跳冲力） */
  burstTx: number;
  burstTy: number;
  /** 最终打乱次序后均匀平铺在台面上的目标坐标 */
  targetTx: number;
  targetTy: number;
  targetRotationRad: number;
  elapsedSec: number;
  durationSec: number;
}

export const SHOWCASE_DURATION_SEC = 1.55;
export const FALL_DURATION_SEC = 0.42;

/**
 * 俯视伪 3D 下坠动画状态计算（1.55s 悬停展示 → 0.42s 重力加速落向台面）
 */
export function evaluateDropPhase(elapsedSec: number, angularSeed: number): DropPhaseState {
  const omega = (angularSeed >= 0.5 ? 1 : -1) * (0.05 + (angularSeed % 0.1));

  if (elapsedSec < SHOWCASE_DURATION_SEC) {
    const breathe = Math.sin(elapsedSec * 2.8) * 0.012;
    return {
      phase: 'showcase',
      elapsedSec,
      scale: 1.24 + breathe,
      shadowOffsetY: 38 + breathe * 120,
      shadowAlpha: 0.22,
      rotationRad: Math.sin(elapsedSec * 1.4) * 0.015,
    };
  }

  const fallElapsed = elapsedSec - SHOWCASE_DURATION_SEC;
  if (fallElapsed < FALL_DURATION_SEC) {
    const u = Math.min(1, fallElapsed / FALL_DURATION_SEC);
    const p = u * u;
    return {
      phase: 'falling',
      elapsedSec,
      scale: 1.24 - 0.24 * p,
      shadowOffsetY: 38 * (1 - p) + 4,
      shadowAlpha: 0.22 + 0.3 * p,
      rotationRad: omega * u,
    };
  }

  return {
    phase: 'impact',
    elapsedSec,
    scale: 1.0,
    shadowOffsetY: 4,
    shadowAlpha: 0.52,
    rotationRad: omega,
  };
}

/**
 * 在安全操作台面生成均匀平铺网格泊位，并通过 Fisher-Yates 彻底打乱碎片空间次序与层叠次序
 */
function buildShuffledEvenSlots(
  count: number,
  bounds: SafeBounds,
  rng: () => number
): Vec2[] {
  const availW = Math.max(120, bounds.maxX - bounds.minX);
  const availH = Math.max(160, bounds.maxY - bounds.minY);
  const aspect = availW / availH;

  const cols = Math.max(2, Math.round(Math.sqrt(count * aspect)));
  const rows = Math.max(1, Math.ceil(count / cols));
  const cellW = availW / cols;
  const cellH = availH / rows;

  const slots: Vec2[] = [];
  for (let r = 0; r < rows; r++) {
    const itemsInRow = r === rows - 1 ? count - r * cols : cols;
    const rowOffsetX = ((cols - itemsInRow) * cellW) * 0.5;
    for (let c = 0; c < itemsInRow; c++) {
      const jitterRatio = count <= 10 ? 0.08 : 0.16;
      const jitterX = (rng() - 0.5) * cellW * jitterRatio;
      const jitterY = (rng() - 0.5) * cellH * jitterRatio;
      const sx = bounds.minX + rowOffsetX + (c + 0.5) * cellW + jitterX;
      const sy = bounds.minY + (r + 0.5) * cellH + jitterY;
      slots.push([sx, sy]);
    }
  }

  // Fisher-Yates 彻底打乱槽位次序
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  return slots;
}

/**
 * 撞击瞬间：
 * 1. 先按原图位姿重置所有碎片；
 * 2. 生成均匀平铺台面的网格泊位，Fisher-Yates 打乱碎片顺序与 zIndex 层级；
 * 3. 为每块碎片规划“爆发飞溅 → 平滑均匀平铺落位”轨迹（完整包围盒不越出视口边界）。
 */
export function createScatterVelocities(
  manager: CompositeManager,
  originX: number,
  originY: number,
  shatterBounciness: number,
  table: TablePreset,
  allowRotation: boolean,
  rotationStepDeg: number,
  seed: number,
  safeBounds?: SafeBounds
): ShardVelocity[] {
  const rng = createSeededRng(seed ^ 0x9e3779b9);
  const centerX = originX + manager.shatter.width * 0.5;
  const centerY = originY + manager.shatter.height * 0.5;
  const stepRad = (rotationStepDeg * Math.PI) / 180;
  const stepCount = Math.max(1, Math.round(360 / Math.max(1, rotationStepDeg)));

  const groups = manager.getAllGroups();
  for (const g of groups) {
    manager.setGroupTransform(g.groupId, originX, originY, 0);
  }

  // 打乱 zIndex 堆叠层级顺序
  const zOrderIds = groups.map((g) => g.groupId);
  for (let i = zOrderIds.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [zOrderIds[i], zOrderIds[j]] = [zOrderIds[j], zOrderIds[i]];
  }
  for (const gid of zOrderIds) {
    manager.bringToFront(gid);
  }

  // 根据所有碎片尺寸计算平铺区域安全边界，保证每片都能完整显示在台面内
  const fallbackBounds: SafeBounds = {
    minX: Math.max(16, originX - 45),
    minY: Math.max(16, originY - 60),
    maxX: originX + manager.shatter.width + 45,
    maxY: originY + manager.shatter.height + 60,
  };
  const bounds = safeBounds ?? fallbackBounds;

  // 为了避免边缘裁切，平铺网格中心点自动按典型碎片半宽/半高向内收紧
  let avgHalfW = 0;
  let avgHalfH = 0;
  for (const g of groups) {
    avgHalfW += (g.worldAABB.maxX - g.worldAABB.minX) * 0.5;
    avgHalfH += (g.worldAABB.maxY - g.worldAABB.minY) * 0.5;
  }
  avgHalfW = groups.length > 0 ? avgHalfW / groups.length : 28;
  avgHalfH = groups.length > 0 ? avgHalfH / groups.length : 28;

  const availW = bounds.maxX - bounds.minX;
  const availH = bounds.maxY - bounds.minY;
  const insetX = Math.min(availW * 0.16, Math.max(8, avgHalfW * 0.85));
  const insetY = Math.min(availH * 0.14, Math.max(8, avgHalfH * 0.85));

  const tilingBounds: SafeBounds = {
    minX: bounds.minX + insetX,
    minY: bounds.minY + insetY,
    maxX: bounds.maxX - insetX,
    maxY: bounds.maxY - insetY,
  };

  const slots = buildShuffledEvenSlots(groups.length, tilingBounds, rng);

  // 二次检验：尽量避免原图空间顺序与槽位顺序完全一致
  if (groups.length >= 4) {
    let sameSpotCount = 0;
    for (let i = 0; i < groups.length; i++) {
      const c = manager.getGroupWorldCentroid(groups[i].groupId);
      if (Math.hypot(slots[i][0] - c[0], slots[i][1] - c[1]) < 36) sameSpotCount++;
    }
    if (sameSpotCount > groups.length * 0.4) {
      const shifted = slots.shift()!;
      slots.push(shifted);
    }
  }

  const burstPower = 55 * shatterBounciness * table.bounceMultiplier;
  const baseDuration = 0.56 + (1 - Math.min(0.96, table.slideDamping)) * 0.6;
  const velocities: ShardVelocity[] = [];

  groups.forEach((group, idx) => {
    const worldC = manager.getGroupWorldCentroid(group.groupId);
    const halfW = Math.min(availW * 0.36, (group.worldAABB.maxX - group.worldAABB.minX) * 0.5);
    const halfH = Math.min(availH * 0.36, (group.worldAABB.maxY - group.worldAABB.minY) * 0.5);

    const rawSlot = slots[idx];
    const minCx = Math.max(bounds.minX, bounds.minX - 8 + halfW);
    const maxCx = Math.min(bounds.maxX, bounds.maxX + 8 - halfW);
    const minCy = Math.max(bounds.minY, bounds.minY - 8 + halfH);
    const maxCy = Math.min(bounds.maxY, bounds.maxY + 8 - halfH);

    const finalCx = Math.max(minCx, Math.min(maxCx, rawSlot[0]));
    const finalCy = Math.max(minCy, Math.min(maxCy, rawSlot[1]));

    let targetRotationRad = 0;
    if (allowRotation) {
      const k = 1 + Math.floor(rng() * Math.max(1, stepCount - 1));
      targetRotationRad = wrapAngleRad(k * stepRad);
    }

    // 计算目标旋转角下的精确 (targetTx, targetTy)，保证旋转后质心仍精准落在 (finalCx, finalCy)
    const cosR = Math.cos(targetRotationRad);
    const sinR = Math.sin(targetRotationRad);
    const rotLcX = group.localCentroid[0] * cosR - group.localCentroid[1] * sinR;
    const rotLcY = group.localCentroid[0] * sinR + group.localCentroid[1] * cosR;
    const targetTx = finalCx - rotLcX;
    const targetTy = finalCy - rotLcY;

    // 爆发中继控制点：沿径向微弹再飞向打乱后的平铺槽位，兼具破碎爽感与均匀次序
    let rdx = worldC[0] - centerX;
    let rdy = worldC[1] - centerY;
    const rLen = Math.hypot(rdx, rdy);
    if (rLen < 4) {
      const a = rng() * Math.PI * 2;
      rdx = Math.cos(a);
      rdy = Math.sin(a);
    } else {
      rdx /= rLen;
      rdy /= rLen;
    }

    const burstTx = (originX + targetTx) * 0.5 + rdx * burstPower;
    const burstTy = (originY + targetTy) * 0.5 + rdy * burstPower;

    velocities.push({
      groupId: group.groupId,
      startTx: originX,
      startTy: originY,
      burstTx,
      burstTy,
      targetTx,
      targetTy,
      targetRotationRad,
      elapsedSec: 0,
      durationSec: baseDuration + rng() * 0.14,
    });
  });

  return velocities;
}

/**
 * 推进一帧“爆发碎裂 → 打乱均匀平铺”二次贝塞尔缓动轨迹，返回是否已全部落位静止
 */
export function stepScatterPhysics(
  manager: CompositeManager,
  velocities: ShardVelocity[],
  dtSec: number,
  _table: TablePreset,
  safeBounds: SafeBounds,
  allowRotation: boolean
): boolean {
  const dt = Math.min(dtSec, 0.05);
  let allSettled = true;

  for (const item of velocities) {
    const group = manager.getGroup(item.groupId);
    if (!group) continue;

    item.elapsedSec += dt;
    const rawT = Math.min(1, item.elapsedSec / Math.max(0.12, item.durationSec));
    if (rawT < 1) allSettled = false;

    // Ease-Out Cubic 驱动二次贝塞尔曲线：开局极速炸开，收尾柔和落定
    const u = 1 - Math.pow(1 - rawT, 3);
    const inv = 1 - u;

    const tx =
      inv * inv * item.startTx +
      2 * inv * u * item.burstTx +
      u * u * item.targetTx;
    const ty =
      inv * inv * item.startTy +
      2 * inv * u * item.burstTy +
      u * u * item.targetTy;

    const rot = allowRotation ? wrapAngleRad(item.targetRotationRad * u) : 0;
    manager.setGroupTransform(item.groupId, tx, ty, rot);

    if (rawT < 1) {
      clampGroupToSafeBounds(manager, item.groupId, safeBounds);
    }
  }

  return allSettled;
}

/**
 * 将碎片组中心点钳制到操作台安全边界内（拖拽防丢）
 */
export function clampGroupToSafeBounds(
  manager: CompositeManager,
  groupId: number,
  safeBounds: SafeBounds
): Vec2 {
  const group = manager.getGroup(groupId);
  if (!group) return [0, 0];
  const c = manager.getGroupWorldCentroid(groupId);
  const clampedX = Math.max(safeBounds.minX, Math.min(safeBounds.maxX, c[0]));
  const clampedY = Math.max(safeBounds.minY, Math.min(safeBounds.maxY, c[1]));
  if (clampedX !== c[0] || clampedY !== c[1]) {
    manager.translateGroup(groupId, clampedX - c[0], clampedY - c[1]);
  }
  return [clampedX, clampedY];
}
