import {
  aabbIntersects,
  edgeKey,
  segmentLength,
  transformPoint,
  wrapAngleRad,
  type AABB,
  type FragmentData,
  type SharedEdgeInfo,
  type ShatterResult,
} from './types';

export interface SnapGroupLike {
  groupId: number;
  fragmentIds: ReadonlySet<number>;
  tx: number;
  ty: number;
  rotationRad: number;
  worldAABB: AABB;
}

export interface SnapParams {
  haloExpandRange: number;
  snapOverlapThreshold: number;
  allowRotation: boolean;
  rotationSnapToleranceDeg: number;
}

export interface SnapCandidate {
  movingGroupId: number;
  targetGroupId: number;
  matchScore: number;
  targetTx: number;
  targetTy: number;
  /** 最短旋转路径对应的目标弧度（避免跨越 ±π 绕远路） */
  targetRotationRad: number;
  sharedEdges: SharedEdgeInfo[];
}

export interface SnapEvaluation {
  bestSnap: SnapCandidate | null;
  /** 最接近但尚未达到吸附阈值时的贴合度（用于外延框接近发光提示） */
  closestProximityScore: number;
}

/**
 * 评估拖动组 moving 与目标组 target 之间的修正版共享边贴合度：
 * - 完美拼合位姿得分严格 = 1.00
 * - 叠压覆盖在对方主体上方时触发防误吸拦截
 * - 完全基于逻辑几何坐标运算，天然实现非可见层穿透吸附
 */
export function evaluatePairSnapScore(
  moving: SnapGroupLike,
  target: SnapGroupLike,
  sharedEdges: readonly SharedEdgeInfo[],
  fragmentsById: ReadonlyMap<number, FragmentData>,
  params: SnapParams
): { score: number; seamGap: number; stacked: boolean; targetRotationRad: number } {
  const deltaRot = wrapAngleRad(moving.rotationRad - target.rotationRad);
  const tolRad = (params.rotationSnapToleranceDeg * Math.PI) / 180;

  if (params.allowRotation && Math.abs(deltaRot) > tolRad) {
    return {
      score: 0,
      seamGap: Infinity,
      stacked: false,
      targetRotationRad: target.rotationRad,
    };
  }

  const D = Math.max(4, params.haloExpandRange);
  const cosT = Math.cos(target.rotationRad);
  const sinT = Math.sin(target.rotationRad);

  let weightedScoreSum = 0;
  let totalEdgeLength = 0;
  let weightedGapSum = 0;
  let stackingVote = 0;

  for (const edge of sharedEdges) {
    const movingFragId = moving.fragmentIds.has(edge.a) ? edge.a : edge.b;
    const targetFragId = movingFragId === edge.a ? edge.b : edge.a;
    const movingFrag = fragmentsById.get(movingFragId);
    const targetFrag = fragmentsById.get(targetFragId);
    if (!movingFrag || !targetFrag) continue;

    // 从 target 指向 moving 的本地方向参考向量（用于识别正负法向：拉开 vs 叠压推入）
    const refDx = movingFrag.centroid[0] - targetFrag.centroid[0];
    const refDy = movingFrag.centroid[1] - targetFrag.centroid[1];

    for (const seg of edge.segments) {
      const len = segmentLength(seg);
      if (len < 1e-3) continue;

      const midLocal: [number, number] = [(seg.ax + seg.bx) * 0.5, (seg.ay + seg.by) * 0.5];
      const mWorldMoving = transformPoint(midLocal, moving.tx, moving.ty, moving.rotationRad);
      const mWorldTarget = transformPoint(midLocal, target.tx, target.ty, target.rotationRad);

      const gapX = mWorldMoving[0] - mWorldTarget[0];
      const gapY = mWorldMoving[1] - mWorldTarget[1];
      const gap = Math.hypot(gapX, gapY);

      // 边局部单位切向量与朝向 moving 侧的单位法向量
      const txLocal = (seg.bx - seg.ax) / len;
      const tyLocal = (seg.by - seg.ay) / len;
      let nxLocal = -tyLocal;
      let nyLocal = txLocal;
      if (nxLocal * refDx + nyLocal * refDy < 0) {
        nxLocal = -nxLocal;
        nyLocal = -nyLocal;
      }

      // 旋转到 target 所在世界方向
      const txWorld = txLocal * cosT - tyLocal * sinT;
      const tyWorld = txLocal * sinT + tyLocal * cosT;
      const nxWorld = nxLocal * cosT - nyLocal * sinT;
      const nyWorld = nxLocal * sinT + nyLocal * cosT;

      // signedNormal > 0 表示两片分离；signedNormal < 0 表示 moving 向 target 内部叠压推进
      const signedNormal = gapX * nxWorld + gapY * nyWorld;
      const absTangent = Math.abs(gapX * txWorld + gapY * tyWorld);

      // 防叠压校验：向对方内部推入超过 0.75 * D 视为叠压覆盖而非拼合
      if (signedNormal < -0.75 * D) {
        stackingVote += len;
      }

      const ovNormal = Math.max(0, 1 - Math.abs(signedNormal) / (2 * D));
      const effectiveSpan = Math.max(len, 1.5 * D);
      const ovTangent = Math.max(0, 1 - absTangent / effectiveSpan);

      weightedScoreSum += len * ovNormal * ovTangent;
      weightedGapSum += len * gap;
      totalEdgeLength += len;
    }
  }

  if (totalEdgeLength < 1e-3) {
    return {
      score: 0,
      seamGap: Infinity,
      stacked: false,
      targetRotationRad: target.rotationRad,
    };
  }

  // 若超过一半共享边处于明显叠压状态，拦截误吸
  const stacked = stackingVote > totalEdgeLength * 0.5;
  if (stacked) {
    return {
      score: 0,
      seamGap: weightedGapSum / totalEdgeLength,
      stacked: true,
      targetRotationRad: target.rotationRad,
    };
  }

  const baseRatio = weightedScoreSum / totalEdgeLength;
  const angleFactor = params.allowRotation
    ? Math.max(0, 1 - Math.abs(deltaRot) / (2 * Math.max(1e-4, tolRad)))
    : 1;

  const score = baseRatio * angleFactor;
  const seamGap = weightedGapSum / totalEdgeLength;
  const targetRotationRad = moving.rotationRad - deltaRot;

  return { score, seamGap, stacked: false, targetRotationRad };
}

/**
 * 两级筛选吸附检测（Broad-Phase AABB -> 拓扑邻接表过滤 -> Narrow-Phase 共享边贴合度）
 */
export function findBestSnapCandidate(
  moving: SnapGroupLike,
  allGroups: readonly SnapGroupLike[],
  shatter: ShatterResult,
  fragmentsById: ReadonlyMap<number, FragmentData>,
  params: SnapParams
): SnapEvaluation {
  let bestSnap: SnapCandidate | null = null;
  let closestProximityScore = 0;

  const D = params.haloExpandRange;
  const maxAllowedGap = D * 1.45;

  for (const target of allGroups) {
    if (target.groupId === moving.groupId) continue;

    // 第一级（Broad-Phase）：外延包围盒 AABB 粗筛
    if (!aabbIntersects(moving.worldAABB, target.worldAABB, D)) {
      continue;
    }

    // 第二级前筛：拓扑邻接校验（仅检索两复合体间的逻辑共享断裂边）
    const betweenEdges: SharedEdgeInfo[] = [];
    for (const fidA of moving.fragmentIds) {
      const neighbors = shatter.adjacency.get(fidA);
      if (!neighbors) continue;
      for (const fidB of neighbors) {
        if (!target.fragmentIds.has(fidB)) continue;
        const info = shatter.sharedEdges.get(edgeKey(fidA, fidB));
        if (info) betweenEdges.push(info);
      }
    }
    if (betweenEdges.length === 0) continue;

    // 第二级精算：修正版共享边贴合度 + 角度与防叠压校验
    const result = evaluatePairSnapScore(moving, target, betweenEdges, fragmentsById, params);
    if (result.score > closestProximityScore) {
      closestProximityScore = result.score;
    }

    if (
      !result.stacked &&
      result.score >= params.snapOverlapThreshold &&
      result.seamGap <= maxAllowedGap
    ) {
      if (!bestSnap || result.score > bestSnap.matchScore) {
        bestSnap = {
          movingGroupId: moving.groupId,
          targetGroupId: target.groupId,
          matchScore: result.score,
          targetTx: target.tx,
          targetTy: target.ty,
          targetRotationRad: result.targetRotationRad,
          sharedEdges: betweenEdges,
        };
      }
    }
  }

  return { bestSnap, closestProximityScore };
}
