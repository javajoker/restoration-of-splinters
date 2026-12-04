import type { TableMaterialId } from '../../config/gameConfig';
import type { SaveProgressRecord } from '../../storage/db';
import { offsetPolygonOutward } from '../geometry/haloOffset';
import {
  computeAABB,
  edgeKey,
  polygonArea,
  segmentLength,
  type FragmentData,
  type SharedEdgeInfo,
  type ShatterResult,
} from '../geometry/types';
import { CompositeManager } from './compositeGroup';

export interface StarRatingInput {
  fragmentCount: number;
  elapsedSec: number;
  hintUsedCount: number;
  allowRotation: boolean;
  customTarget3StarSec?: number;
}

export interface StarRatingResult {
  stars: 1 | 2 | 3;
  target3StarSec: number;
  target2StarSec: number;
}

/**
 * 1~3 星通关评定规则：
 * - 3 星：修复耗时 <= T_3star 且未使用【金石观微】提示
 * - 2 星：耗时 <= T_2star，或仅使用 1 次提示且未严重超时
 * - 1 星：完成全部修复保底获得
 */
export function calculateStarRating(input: StarRatingInput): StarRatingResult {
  const rotMultiplier = input.allowRotation ? 1.4 : 1.0;
  const target3StarSec = Math.round(
    input.customTarget3StarSec ?? Math.max(25, input.fragmentCount * 3.5 * rotMultiplier)
  );
  const target2StarSec = Math.round(target3StarSec * 1.85);

  if (input.elapsedSec <= target3StarSec && input.hintUsedCount === 0) {
    return { stars: 3, target3StarSec, target2StarSec };
  }
  if (input.elapsedSec <= target2StarSec && input.hintUsedCount <= 2) {
    return { stars: 2, target3StarSec, target2StarSec };
  }
  if (input.hintUsedCount === 0) {
    // 没用提示即使超时也至少 2 星鼓励纯手拼玩家
    return { stars: 2, target3StarSec, target2StarSec };
  }
  return { stars: 1, target3StarSec, target2StarSec };
}

/**
 * 将当前对局完整拓扑与组位姿序列化为 IndexedDB 存档记录
 */
export function serializeProgressSnapshot(params: {
  levelId: string;
  isUgc: boolean;
  imageWidth: number;
  imageHeight: number;
  allowRotation: boolean;
  tableMaterial: TableMaterialId;
  manager: CompositeManager;
  elapsedSec: number;
  moveCount: number;
  hintUsedCount: number;
}): SaveProgressRecord {
  const { manager } = params;
  const { shatter } = manager;

  const adjacency: [number, number][] = [];
  for (const [a, nbs] of shatter.adjacency.entries()) {
    for (const b of nbs) {
      if (a < b) adjacency.push([a, b]);
    }
  }

  const sharedEdges = Array.from(shatter.sharedEdges.values()).map((e) => ({
    a: e.a,
    b: e.b,
    segments: e.segments.map((s) => ({ ax: s.ax, ay: s.ay, bx: s.bx, by: s.by })),
  }));

  const groups = manager.getAllGroups().map((g) => ({
    groupId: g.groupId,
    fragmentIds: Array.from(g.fragmentIds),
    tx: g.tx,
    ty: g.ty,
    rotationRad: g.rotationRad,
    zIndex: g.zIndex,
  }));

  return {
    levelId: params.levelId,
    isUgc: params.isUgc,
    seed: shatter.seed,
    imageWidth: params.imageWidth,
    imageHeight: params.imageHeight,
    displayWidth: shatter.width,
    displayHeight: shatter.height,
    allowRotation: params.allowRotation,
    tableMaterial: params.tableMaterial,
    fragments: shatter.fragments.map((f) => ({
      id: f.id,
      centroid: [f.centroid[0], f.centroid[1]],
      polygon: f.polygon.map(([x, y]) => [x, y]),
    })),
    adjacency,
    sharedEdges,
    groups,
    mergedEdgeKeys: manager.getMergedEdgeKeys(),
    elapsedSec: params.elapsedSec,
    moveCount: params.moveCount,
    hintUsedCount: params.hintUsedCount,
    updatedAt: Date.now(),
  };
}

/**
 * 从存档快照无损还原 ShatterResult 与 CompositeManager
 */
export function restoreManagerFromSnapshot(
  record: SaveProgressRecord,
  haloExpandRange: number
): CompositeManager {
  const fragments: FragmentData[] = record.fragments.map((sf) => ({
    id: sf.id,
    polygon: sf.polygon.map(([x, y]) => [x, y]),
    centroid: [sf.centroid[0], sf.centroid[1]],
    area: polygonArea(sf.polygon),
    localAABB: computeAABB(sf.polygon),
    haloPolygon: offsetPolygonOutward(sf.polygon, haloExpandRange),
  }));

  const adjacency = new Map<number, Set<number>>();
  for (const f of fragments) adjacency.set(f.id, new Set());
  for (const [a, b] of record.adjacency) {
    adjacency.get(a)?.add(b);
    adjacency.get(b)?.add(a);
  }

  const sharedEdges = new Map<string, SharedEdgeInfo>();
  for (const se of record.sharedEdges) {
    const totalLength = se.segments.reduce((acc, s) => acc + segmentLength(s), 0);
    sharedEdges.set(edgeKey(se.a, se.b), {
      a: se.a,
      b: se.b,
      segments: se.segments.map((s) => ({ ...s })),
      totalLength,
    });
  }

  const shatter: ShatterResult = {
    seed: record.seed,
    width: record.displayWidth,
    height: record.displayHeight,
    boundary: [
      [0, 0],
      [record.displayWidth, 0],
      [record.displayWidth, record.displayHeight],
      [0, record.displayHeight],
    ],
    fragments,
    adjacency,
    sharedEdges,
  };

  const manager = new CompositeManager(shatter, haloExpandRange);
  manager.restoreGroups(record.groups, record.mergedEdgeKeys);
  return manager;
}
