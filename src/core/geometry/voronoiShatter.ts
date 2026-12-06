import { Delaunay } from 'd3-delaunay';
import polygonClipping from 'polygon-clipping';
import { rectBoundary } from './contour';
import { offsetPolygonOutward } from './haloOffset';
import {
  computeAABB,
  createSeededRng,
  edgeKey,
  ensurePositiveArea,
  pointInPolygon,
  polygonArea,
  polygonCentroid,
  removeDuplicateConsecutive,
  segmentLength,
  type FragmentData,
  type Polygon,
  type Segment,
  type SharedEdgeInfo,
  type ShatterResult,
  type Vec2,
} from './types';

function distPointToSegment(pt: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  const t =
    lenSq > 1e-6 ? Math.max(0, Math.min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dy) / lenSq)) : 0;
  const px = a[0] + t * dx;
  const py = a[1] + t * dy;
  return Math.hypot(pt[0] - px, pt[1] - py);
}

function isOnOuterBox(a: Vec2, b: Vec2, width: number, height: number, eps = 0.5): boolean {
  return (
    (Math.abs(a[0]) < eps && Math.abs(b[0]) < eps) ||
    (Math.abs(a[0] - width) < eps && Math.abs(b[0] - width) < eps) ||
    (Math.abs(a[1]) < eps && Math.abs(b[1]) < eps) ||
    (Math.abs(a[1] - height) < eps && Math.abs(b[1] - height) < eps)
  );
}

/**
 * 在边界裁剪与碎渣合并【之前】，对原始 Voronoi 单元的内部共享边注入有机瓷片锯齿折点：
 * - 未裁剪的 Voronoi 图中，相邻两单元共享完全一致的边端点 (A, B) / (B, A)；
 * - 先对共享边生成严格镜像一致的锯齿折线（限制在双种子菱形安全区内，杜绝自交），
 *   再统一用异形轮廓裁剪，数学上保证任意复杂/凹陷器物（如镇墓兽、耳瓶）拼合边缘 100% 严丝合缝、零错位、零重叠！
 */
function fractureRawVoronoiCells(
  rawCells: readonly { cell: Polygon; seed: Vec2 }[],
  width: number,
  height: number,
  rng: () => number
): Polygon[] {
  const q = (v: number) => Math.round(v * 50); // 0.02px 精密量化键，精确匹配 Voronoi 共享顶点
  const makeEdgeKey = (a: Vec2, b: Vec2): { key: string; forward: boolean } => {
    const ka = `${q(a[0])},${q(a[1])}`;
    const kb = `${q(b[0])},${q(b[1])}`;
    const forward = ka < kb;
    return { key: forward ? `${ka}|${kb}` : `${kb}|${ka}`, forward };
  };

  // 建立每条内部共享边到相邻两 Voronoi 单元的映射
  const edgeOwners = new Map<string, number[]>();
  for (let ci = 0; ci < rawCells.length; ci++) {
    const poly = rawCells[ci].cell;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (isOnOuterBox(a, b, width, height)) continue;
      const { key } = makeEdgeKey(a, b);
      const list = edgeOwners.get(key);
      if (list) list.push(ci);
      else edgeOwners.set(key, [ci]);
    }
  }

  // 检查折点到相邻两单元“非当前边”的最小距离，彻底避免尖角自交或跨边重叠
  const minDistToOtherCellEdges = (pt: Vec2, owners: number[], selfKey: string): number => {
    let minD = Infinity;
    for (const ci of owners) {
      const poly = rawCells[ci].cell;
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        if (makeEdgeKey(a, b).key === selfKey) continue;
        const d = distPointToSegment(pt, a, b);
        if (d < minD) minD = d;
      }
    }
    return minD;
  };

  const edgeCache = new Map<string, Vec2[]>();

  const getFracturedPoints = (a: Vec2, b: Vec2): Vec2[] => {
    if (isOnOuterBox(a, b, width, height)) return [a];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 16) return [a];

    const { key, forward } = makeEdgeKey(a, b);
    const owners = edgeOwners.get(key);
    // 仅对明确由两个 Voronoi 单元共享的内部边做锯齿化
    if (!owners || owners.length !== 2) return [a];

    let innerPts = edgeCache.get(key);
    if (!innerPts) {
      const p0 = forward ? a : b;
      const p1 = forward ? b : a;
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const segLen = Math.hypot(dx, dy) || 1;
      const nx = -dy / segLen;
      const ny = dx / segLen;

      const s0 = rawCells[owners[0]].seed;
      const s1 = rawCells[owners[1]].seed;
      const halfSeedDist = Math.hypot(s1[0] - s0[0], s1[1] - s0[1]) * 0.5;

      const kinkCount = segLen >= 60 ? 3 : segLen >= 30 ? 2 : 1;
      const maxAmp = Math.min(6.0, segLen * 0.1, halfSeedDist * 0.28);
      const pts: Vec2[] = [];

      if (maxAmp >= 1.2) {
        for (let k = 1; k <= kinkCount; k++) {
          const baseT = k / (kinkCount + 1);
          const jitterT = (rng() - 0.5) * (0.28 / (kinkCount + 1));
          const t = Math.max(0.2, Math.min(0.8, baseT + jitterT));
          const sign = k % 2 === 0 ? 1 : -1;
          const amp = (0.45 + rng() * 0.55) * maxAmp * sign * (rng() < 0.25 ? -1 : 1);
          const cand: Vec2 = [p0[0] + dx * t + nx * amp, p0[1] + dy * t + ny * amp];

          if (
            cand[0] > 0.5 &&
            cand[0] < width - 0.5 &&
            cand[1] > 0.5 &&
            cand[1] < height - 0.5 &&
            minDistToOtherCellEdges(cand, owners, key) >= 2.6
          ) {
            pts.push(cand);
          }
        }
      }

      innerPts = pts;
      edgeCache.set(key, innerPts);
    }

    return forward ? [a, ...innerPts] : [a, ...[...innerPts].reverse()];
  };

  return rawCells.map(({ cell }) => {
    const out: Polygon = [];
    for (let i = 0; i < cell.length; i++) {
      const a = cell[i];
      const b = cell[(i + 1) % cell.length];
      out.push(...getFracturedPoints(a, b));
    }
    const clean = ensurePositiveArea(removeDuplicateConsecutive(out, 0.15));
    return clean.length >= 3 ? clean : cell;
  });
}

export interface ShatterOptions {
  width: number;
  height: number;
  fragmentCount: number;
  seed?: number;
  boundary?: Polygon;
  haloExpandRange?: number;
  stressOrigin?: Vec2;
}

function toClippingMulti(poly: Polygon): polygonClipping.MultiPolygon {
  const clean = ensurePositiveArea(poly);
  const ring: [number, number][] = [...clean, clean[0]];
  return [[ring]];
}

function extractOuterPolygons(mp: polygonClipping.MultiPolygon): Polygon[] {
  const result: Polygon[] = [];
  for (const polyWithHoles of mp) {
    const outer = polyWithHoles[0];
    if (!outer || outer.length < 4) continue;
    const open: Polygon = removeDuplicateConsecutive(
      outer.slice(0, -1).map(([x, y]) => [x, y] as Vec2),
      0.25
    );
    if (open.length >= 3 && polygonArea(open) > 4) {
      result.push(ensurePositiveArea(open));
    }
  }
  return result;
}

/**
 * 在边界多边形内生成带撞击应力中心加密 + 轻度 Lloyd 松弛的种子点
 */
function generateSeedsInsideBoundary(
  boundary: Polygon,
  count: number,
  width: number,
  height: number,
  rng: () => number,
  stressOrigin?: Vec2
): Vec2[] {
  const aabb = computeAABB(boundary);
  const bw = Math.max(1, aabb.maxX - aabb.minX);
  const bh = Math.max(1, aabb.maxY - aabb.minY);
  const center = polygonCentroid(boundary);
  const origin: Vec2 = stressOrigin ?? [
    center[0] + (rng() - 0.5) * bw * 0.28,
    center[1] + (rng() - 0.5) * bh * 0.28,
  ];

  const seeds: Vec2[] = [];
  const radialTarget = Math.max(2, Math.floor(count * 0.35));

  // 1) 应力源周围放射分布
  for (let attempt = 0; attempt < radialTarget * 12 && seeds.length < radialTarget; attempt++) {
    const angle = (attempt / radialTarget) * Math.PI * 2 + (rng() - 0.5) * 0.7;
    const radius = (0.06 + Math.pow(rng(), 0.75) * 0.42) * Math.min(bw, bh);
    const pt: Vec2 = [origin[0] + Math.cos(angle) * radius, origin[1] + Math.sin(angle) * radius];
    if (pointInPolygon(pt, boundary)) {
      seeds.push(pt);
    }
  }

  // 2) 分层抖动网格填充剩余区域，避免大块空白
  const remaining = Math.max(1, count - seeds.length);
  const cols = Math.max(2, Math.ceil(Math.sqrt((remaining * bw) / bh)));
  const rows = Math.max(2, Math.ceil(remaining / cols));
  const cellW = bw / cols;
  const cellH = bh / rows;

  const gridCandidates: Vec2[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = aabb.minX + (c + 0.15 + rng() * 0.7) * cellW;
      const py = aabb.minY + (r + 0.15 + rng() * 0.7) * cellH;
      if (pointInPolygon([px, py], boundary)) {
        gridCandidates.push([px, py]);
      }
    }
  }
  // 洗牌后补齐到目标数量
  for (let i = gridCandidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [gridCandidates[i], gridCandidates[j]] = [gridCandidates[j], gridCandidates[i]];
  }
  for (const pt of gridCandidates) {
    if (seeds.length >= count) break;
    seeds.push(pt);
  }

  // 3) 兜底随机采样补满
  let fallbackAttempts = 0;
  while (seeds.length < count && fallbackAttempts++ < count * 40) {
    const pt: Vec2 = [aabb.minX + rng() * bw, aabb.minY + rng() * bh];
    if (pointInPolygon(pt, boundary)) {
      seeds.push(pt);
    }
  }

  // 4) 执行 1 轮轻度 Lloyd 松弛（权重 0.55），既保留自然尖锐裂纹又避免极窄针片
  if (seeds.length >= 3) {
    const delaunay = Delaunay.from(seeds);
    const voronoi = delaunay.voronoi([0, 0, width, height]);
    for (let i = 0; i < seeds.length; i++) {
      const cell = voronoi.cellPolygon(i);
      if (!cell || cell.length < 4) continue;
      const open: Polygon = cell.slice(0, -1).map(([x, y]) => [x, y]);
      const c = polygonCentroid(open);
      const relaxed: Vec2 = [
        seeds[i][0] * 0.45 + c[0] * 0.55,
        seeds[i][1] * 0.45 + c[1] * 0.55,
      ];
      if (pointInPolygon(relaxed, boundary)) {
        seeds[i] = relaxed;
      }
    }
  }

  return seeds;
}

/**
 * 检测两条线段是否共线且有足够长度的重叠部分，返回重合子线段
 */
function findCollinearOverlap(
  a1: Vec2,
  a2: Vec2,
  b1: Vec2,
  b2: Vec2,
  distTol = 0.85,
  minOverlap = 1.5
): Segment | null {
  const dx = a2[0] - a1[0];
  const dy = a2[1] - a1[1];
  const lenA = Math.hypot(dx, dy);
  if (lenA < minOverlap) return null;

  const ux = dx / lenA;
  const uy = dy / lenA;

  // b1 与 b2 到直线 A 的垂直距离
  const perp1 = Math.abs((b1[0] - a1[0]) * -uy + (b1[1] - a1[1]) * ux);
  const perp2 = Math.abs((b2[0] - a1[0]) * -uy + (b2[1] - a1[1]) * ux);
  if (perp1 > distTol || perp2 > distTol) return null;

  // 投影到 A 的参数区间 [0, lenA]
  const t1 = (b1[0] - a1[0]) * ux + (b1[1] - a1[1]) * uy;
  const t2 = (b2[0] - a1[0]) * ux + (b2[1] - a1[1]) * uy;
  const tMin = Math.max(0, Math.min(t1, t2));
  const tMax = Math.min(lenA, Math.max(t1, t2));

  if (tMax - tMin < minOverlap) return null;

  return {
    ax: a1[0] + ux * tMin,
    ay: a1[1] + uy * tMin,
    bx: a1[0] + ux * tMax,
    by: a1[1] + uy * tMax,
  };
}

/**
 * 提取两块多边形间的所有共享断裂边段
 */
export function extractSharedSegments(polyA: Polygon, polyB: Polygon): Segment[] {
  const segments: Segment[] = [];
  const nA = polyA.length;
  const nB = polyB.length;
  for (let i = 0; i < nA; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % nA];
    for (let j = 0; j < nB; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % nB];
      const overlap = findCollinearOverlap(a1, a2, b1, b2);
      if (overlap) {
        segments.push(overlap);
      }
    }
  }
  return segments;
}

/**
 * 构建完整拓扑邻接图与共享断裂边表
 */
export function buildTopologyGraph(fragments: readonly FragmentData[]): {
  adjacency: Map<number, Set<number>>;
  sharedEdges: Map<string, SharedEdgeInfo>;
} {
  const adjacency = new Map<number, Set<number>>();
  const sharedEdges = new Map<string, SharedEdgeInfo>();

  for (const f of fragments) {
    adjacency.set(f.id, new Set<number>());
  }

  for (let i = 0; i < fragments.length; i++) {
    const fi = fragments[i];
    for (let j = i + 1; j < fragments.length; j++) {
      const fj = fragments[j];
      // 快速 AABB 预筛
      if (
        fi.localAABB.minX - 2 > fj.localAABB.maxX + 2 ||
        fi.localAABB.maxX + 2 < fj.localAABB.minX - 2 ||
        fi.localAABB.minY - 2 > fj.localAABB.maxY + 2 ||
        fi.localAABB.maxY + 2 < fj.localAABB.minY - 2
      ) {
        continue;
      }
      const segs = extractSharedSegments(fi.polygon, fj.polygon);
      if (segs.length === 0) continue;
      const totalLength = segs.reduce((sum, s) => sum + segmentLength(s), 0);
      if (totalLength < 3.0) continue;

      adjacency.get(fi.id)!.add(fj.id);
      adjacency.get(fj.id)!.add(fi.id);
      const a = Math.min(fi.id, fj.id);
      const b = Math.max(fi.id, fj.id);
      sharedEdges.set(edgeKey(a, b), { a, b, segments: segs, totalLength });
    }
  }

  return { adjacency, sharedEdges };
}

/**
 * 将面积过小的碎渣自动合并入共享最长边的邻居，保证移动端单指可点击
 */
function mergeTinyShards(polygons: Polygon[], minArea: number): Polygon[] {
  let current = [...polygons];
  let changed = true;
  let guard = 0;

  while (changed && current.length > 2 && guard++ < 64) {
    changed = false;
    let smallestIdx = -1;
    let smallestArea = Infinity;
    for (let i = 0; i < current.length; i++) {
      const a = polygonArea(current[i]);
      if (a < minArea && a < smallestArea) {
        smallestArea = a;
        smallestIdx = i;
      }
    }
    if (smallestIdx === -1) break;

    const shard = current[smallestIdx];
    const shardCentroid = polygonCentroid(shard);
    let bestNeighborIdx = -1;
    let bestSharedLen = 0;

    for (let j = 0; j < current.length; j++) {
      if (j === smallestIdx) continue;
      const segs = extractSharedSegments(shard, current[j]);
      const totalLen = segs.reduce((acc, s) => acc + segmentLength(s), 0);
      if (totalLen > bestSharedLen) {
        bestSharedLen = totalLen;
        bestNeighborIdx = j;
      }
    }

    // 若异形裁剪导致孤立微小碎渣无共享边，则直接剔除该无效噪点碎渣
    if (bestNeighborIdx === -1) {
      let nearestDist = Infinity;
      for (let j = 0; j < current.length; j++) {
        if (j === smallestIdx) continue;
        const c = polygonCentroid(current[j]);
        const d = Math.hypot(c[0] - shardCentroid[0], c[1] - shardCentroid[1]);
        if (d < nearestDist) nearestDist = d;
      }
      if (nearestDist > 12) {
        current.splice(smallestIdx, 1);
        changed = true;
      }
      break;
    }

    try {
      // 直接精确布尔并集（因前置 Voronoi 共享边已严格对齐，无需外扩膨胀，杜绝相邻边漂移与重叠！）
      const unioned = polygonClipping.union(
        toClippingMulti(shard),
        toClippingMulti(current[bestNeighborIdx])
      );
      const mergedPolys = extractOuterPolygons(unioned);
      if (mergedPolys.length === 1) {
        current[bestNeighborIdx] = mergedPolys[0];
        current.splice(smallestIdx, 1);
        changed = true;
      } else {
        // 仅在极端浮点退化时轻度 0.05px 回退兜底
        const fallbackUnion = polygonClipping.union(
          toClippingMulti(offsetPolygonOutward(shard, 0.05, 1.2)),
          toClippingMulti(offsetPolygonOutward(current[bestNeighborIdx], 0.05, 1.2))
        );
        const fallbackPolys = extractOuterPolygons(fallbackUnion);
        if (fallbackPolys.length === 1) {
          current[bestNeighborIdx] = fallbackPolys[0];
          current.splice(smallestIdx, 1);
          changed = true;
        } else {
          break;
        }
      }
    } catch {
      break;
    }
  }

  return current;
}

/**
 * 动态 Voronoi 破碎主入口：支持矩形与任意异形轮廓裁剪、碎渣消除、邻接图与共享边构建
 */
export function generateVoronoiShatter(options: ShatterOptions): ShatterResult {
  const {
    width,
    height,
    fragmentCount,
    seed = Math.floor(Math.random() * 0x7fffffff),
    haloExpandRange = 15,
    stressOrigin,
  } = options;

  const targetCount = Math.max(4, Math.min(64, Math.round(fragmentCount)));
  const boundary = options.boundary
    ? ensurePositiveArea(options.boundary)
    : rectBoundary(width, height);
  const rng = createSeededRng(seed);

  const isRect =
    !options.boundary ||
    (boundary.length === 4 &&
      Math.abs(polygonArea(boundary) - width * height) < width * height * 0.01);

  const seeds = generateSeedsInsideBoundary(boundary, targetCount, width, height, rng, stressOrigin);
  const delaunay = Delaunay.from(seeds);
  const voronoi = delaunay.voronoi([0, 0, width, height]);
  const boundaryMulti = isRect ? null : toClippingMulti(boundary);

  const rawVoronoiCells: { cell: Polygon; seed: Vec2 }[] = [];
  for (let i = 0; i < seeds.length; i++) {
    const cell = voronoi.cellPolygon(i);
    if (!cell || cell.length < 4) continue;
    const openCell = ensurePositiveArea(
      removeDuplicateConsecutive(
        cell.slice(0, -1).map(([x, y]) => [x, y] as Vec2),
        0.15
      )
    );
    if (openCell.length < 3 || polygonArea(openCell) < 4) continue;
    rawVoronoiCells.push({ cell: openCell, seed: seeds[i] });
  }

  // 1) 在边界裁剪前对所有内部 Voronoi 共享边统一生成镜像锯齿折线（数学保证 100% 严丝合缝咬合）
  const fracturedCells = fractureRawVoronoiCells(rawVoronoiCells, width, height, rng);

  // 2) 使用同一器物边界裁剪每个已锯齿化的 Voronoi 单元
  let rawPolygons: Polygon[] = [];
  for (const cellPoly of fracturedCells) {
    if (!boundaryMulti) {
      rawPolygons.push(cellPoly);
    } else {
      try {
        const clipped = polygonClipping.intersection(toClippingMulti(cellPoly), boundaryMulti);
        const pieces = extractOuterPolygons(clipped);
        rawPolygons.push(...pieces);
      } catch {
        rawPolygons.push(cellPoly);
      }
    }
  }

  const totalArea = rawPolygons.reduce((sum, p) => sum + polygonArea(p), 0);
  // 最小碎片面积阈值：保证每块大小适中、在移动端都易于单指点选，避免极小碎渣
  const avgArea = totalArea / Math.max(1, targetCount);
  const minShardArea = Math.max(avgArea * 0.32, Math.min(avgArea * 0.45, 420));
  rawPolygons = mergeTinyShards(rawPolygons, minShardArea);

  const fragments: FragmentData[] = rawPolygons.map((polygon, id) => {
    const clean = ensurePositiveArea(polygon);
    return {
      id,
      polygon: clean,
      centroid: polygonCentroid(clean),
      area: polygonArea(clean),
      localAABB: computeAABB(clean),
      haloPolygon: offsetPolygonOutward(clean, haloExpandRange),
    };
  });

  const { adjacency, sharedEdges } = buildTopologyGraph(fragments);

  return {
    seed,
    width,
    height,
    boundary,
    fragments,
    adjacency,
    sharedEdges,
  };
}
