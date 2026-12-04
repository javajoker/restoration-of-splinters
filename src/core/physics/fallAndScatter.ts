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
  vx: number;
  vy: number;
  vRot: number;
  targetRotationRad: number;
}

export const SHOWCASE_DURATION_SEC = 1.55;
export const FALL_DURATION_SEC = 0.42;

/**
 * 俯视伪 3D 下坠动画状态计算（1.55s 悬停展示 → 0.42s 重力加速落向台面）
 */
export function evaluateDropPhase(elapsedSec: number, angularSeed: number): DropPhaseState {
  const omega = (angularSeed >= 0.5 ? 1 : -1) * (0.05 + (angularSeed % 0.1));

  if (elapsedSec < SHOWCASE_DURATION_SEC) {
    // 展示期微幅悬浮呼吸
    const breathe = Math.sin(elapsedSec * 2.8) * 0.012;
    return {
      phase: 'showcase',
      elapsedSec,
      scale: 1.26 + breathe,
      shadowOffsetY: 40 + breathe * 120,
      shadowAlpha: 0.22,
      rotationRad: Math.sin(elapsedSec * 1.4) * 0.015,
    };
  }

  const fallElapsed = elapsedSec - SHOWCASE_DURATION_SEC;
  if (fallElapsed < FALL_DURATION_SEC) {
    const u = Math.min(1, fallElapsed / FALL_DURATION_SEC);
    // 重力加速度曲线 h(u) = 1 - u^2
    const p = u * u;
    return {
      phase: 'falling',
      elapsedSec,
      scale: 1.26 - 0.26 * p,
      shadowOffsetY: 40 * (1 - p) + 4,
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
 * 撞击瞬间根据应力中心、台面材质和 shatter_bounciness 生成各碎片初速度与可选离散目标旋转角
 */
export function createScatterVelocities(
  manager: CompositeManager,
  originX: number,
  originY: number,
  shatterBounciness: number,
  table: TablePreset,
  allowRotation: boolean,
  rotationStepDeg: number,
  seed: number
): ShardVelocity[] {
  const rng = createSeededRng(seed ^ 0x9e3779b9);
  const centerX = originX + manager.shatter.width * 0.5;
  const centerY = originY + manager.shatter.height * 0.5;
  const stepRad = (rotationStepDeg * Math.PI) / 180;
  const stepCount = Math.max(1, Math.round(360 / Math.max(1, rotationStepDeg)));

  const baseSpeed = 420 * shatterBounciness * table.bounceMultiplier;
  const velocities: ShardVelocity[] = [];

  for (const group of manager.getAllGroups()) {
    manager.setGroupTransform(group.groupId, originX, originY, 0);

    const worldC = manager.getGroupWorldCentroid(group.groupId);
    let dx = worldC[0] - centerX;
    let dy = worldC[1] - centerY;
    const dist = Math.hypot(dx, dy);
    if (dist < 4) {
      const randAng = rng() * Math.PI * 2;
      dx = Math.cos(randAng);
      dy = Math.sin(randAng);
    } else {
      dx /= dist;
      dy /= dist;
    }

    const jitterAng = (rng() - 0.5) * 0.55;
    const cosJ = Math.cos(jitterAng);
    const sinJ = Math.sin(jitterAng);
    const dirX = dx * cosJ - dy * sinJ;
    const dirY = dx * sinJ + dy * cosJ;

    const speedFactor = 0.65 + rng() * 0.75;
    const vx = dirX * baseSpeed * speedFactor;
    const vy = dirY * baseSpeed * speedFactor;

    let targetRotationRad = 0;
    let vRot = 0;
    if (allowRotation) {
      // 离散步进角（默认 45° 整数倍），避免 0° 占比过高
      const k = 1 + Math.floor(rng() * Math.max(1, stepCount - 1));
      targetRotationRad = wrapAngleRad(k * stepRad);
      vRot = targetRotationRad * 3.2;
    }

    velocities.push({
      groupId: group.groupId,
      vx,
      vy,
      vRot,
      targetRotationRad,
    });
  }

  return velocities;
}

/**
 * 推进一帧散射滑移物理，返回是否已全部静止
 */
export function stepScatterPhysics(
  manager: CompositeManager,
  velocities: ShardVelocity[],
  dtSec: number,
  table: TablePreset,
  safeBounds: SafeBounds,
  allowRotation: boolean
): boolean {
  const frameScale = Math.min(dtSec, 0.05) * 60;
  const damping = Math.pow(table.slideDamping, frameScale);
  let movingCount = 0;

  for (const vel of velocities) {
    const group = manager.getGroup(vel.groupId);
    if (!group) continue;

    manager.translateGroup(group.groupId, vel.vx * dtSec, vel.vy * dtSec);

    if (allowRotation) {
      const diff = wrapAngleRad(vel.targetRotationRad - group.rotationRad);
      const step = diff * Math.min(1, dtSec * 8.5);
      manager.rotateGroupAroundCentroid(group.groupId, step);
      if (Math.abs(diff) > 0.015) {
        movingCount++;
      } else if (Math.abs(diff) > 0) {
        manager.rotateGroupAroundCentroid(group.groupId, diff);
      }
    }

    // 安全区边界弹性反弹，杜绝碎片飞出可视操作台
    const center = manager.getGroupWorldCentroid(group.groupId);
    let bounced = false;
    if (center[0] < safeBounds.minX) {
      manager.translateGroup(group.groupId, safeBounds.minX - center[0], 0);
      vel.vx = Math.abs(vel.vx) * 0.45;
      bounced = true;
    } else if (center[0] > safeBounds.maxX) {
      manager.translateGroup(group.groupId, -(center[0] - safeBounds.maxX), 0);
      vel.vx = -Math.abs(vel.vx) * 0.45;
      bounced = true;
    }

    if (center[1] < safeBounds.minY) {
      manager.translateGroup(group.groupId, 0, safeBounds.minY - center[1]);
      vel.vy = Math.abs(vel.vy) * 0.45;
      bounced = true;
    } else if (center[1] > safeBounds.maxY) {
      manager.translateGroup(group.groupId, 0, -(center[1] - safeBounds.maxY));
      vel.vy = -Math.abs(vel.vy) * 0.45;
      bounced = true;
    }

    vel.vx *= damping;
    vel.vy *= damping;

    const speed = Math.hypot(vel.vx, vel.vy);
    if (speed > 8 || bounced) {
      movingCount++;
    } else {
      vel.vx = 0;
      vel.vy = 0;
    }
  }

  return movingCount === 0;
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
