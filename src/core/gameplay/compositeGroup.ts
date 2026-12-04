import { computeGroupHaloPolygons } from '../geometry/haloOffset';
import {
  findBestSnapCandidate,
  type SnapCandidate,
  type SnapEvaluation,
  type SnapGroupLike,
  type SnapParams,
} from '../geometry/snapJudge';
import {
  computeAABB,
  edgeKey,
  mergeAABBs,
  pointInPolygon,
  transformPoint,
  transformPolygon,
  wrapAngleRad,
  type AABB,
  type FragmentData,
  type Polygon,
  type Segment,
  type SharedEdgeInfo,
  type ShatterResult,
  type Vec2,
} from '../geometry/types';

export interface CompositeGroup extends SnapGroupLike {
  groupId: number;
  fragmentIds: Set<number>;
  tx: number;
  ty: number;
  rotationRad: number;
  zIndex: number;
  /** 本地原图坐标系下的复合体加权质心（用于旋转中心与安全区约束） */
  localCentroid: Vec2;
  /** 本地原图坐标系下合并后的外延虚线框多边形列表 */
  localHaloPolygons: Polygon[];
  /** 世界坐标系包围盒（实时维护，供 Broad-Phase 粗筛） */
  worldAABB: AABB;
}

export interface MergeResult {
  mergedGroup: CompositeGroup;
  removedGroupId: number;
  newlySealedEdges: SharedEdgeInfo[];
  remainingGroupCount: number;
  isCleared: boolean;
}

export class CompositeManager {
  readonly shatter: ShatterResult;
  readonly fragmentsById = new Map<number, FragmentData>();
  private readonly groups = new Map<number, CompositeGroup>();
  private readonly mergedEdgeKeys = new Set<string>();
  private haloExpandRange: number;
  private topZIndex = 0;

  constructor(shatter: ShatterResult, haloExpandRange = 15) {
    this.shatter = shatter;
    this.haloExpandRange = haloExpandRange;

    for (const frag of shatter.fragments) {
      this.fragmentsById.set(frag.id, frag);
      const group: CompositeGroup = {
        groupId: frag.id,
        fragmentIds: new Set([frag.id]),
        tx: 0,
        ty: 0,
        rotationRad: 0,
        zIndex: ++this.topZIndex,
        localCentroid: [...frag.centroid] as Vec2,
        localHaloPolygons: [frag.haloPolygon],
        worldAABB: { ...frag.localAABB },
      };
      this.groups.set(group.groupId, group);
    }
  }

  get groupCount(): number {
    return this.groups.size;
  }

  get totalFragmentCount(): number {
    return this.shatter.fragments.length;
  }

  get mergedCount(): number {
    return Math.max(0, this.totalFragmentCount - this.groupCount);
  }

  get totalMergesRequired(): number {
    return Math.max(0, this.totalFragmentCount - 1);
  }

  get isCleared(): boolean {
    return this.groupCount <= 1;
  }

  getAllGroups(): CompositeGroup[] {
    return [...this.groups.values()];
  }

  getGroup(groupId: number): CompositeGroup | undefined {
    return this.groups.get(groupId);
  }

  getMergedEdgeKeys(): string[] {
    return [...this.mergedEdgeKeys];
  }

  getAllSealedSegments(): Segment[] {
    const out: Segment[] = [];
    for (const key of this.mergedEdgeKeys) {
      const edge = this.shatter.sharedEdges.get(key);
      if (edge) out.push(...edge.segments);
    }
    return out;
  }

  getGroupSealedSegments(groupId: number): Segment[] {
    const g = this.groups.get(groupId);
    if (!g || g.fragmentIds.size < 2) return [];
    const out: Segment[] = [];
    for (const key of this.mergedEdgeKeys) {
      const edge = this.shatter.sharedEdges.get(key);
      if (edge && g.fragmentIds.has(edge.a) && g.fragmentIds.has(edge.b)) {
        out.push(...edge.segments);
      }
    }
    return out;
  }

  setHaloExpandRange(distance: number): void {
    if (Math.abs(this.haloExpandRange - distance) < 0.01) return;
    this.haloExpandRange = distance;
    for (const group of this.groups.values()) {
      this.rebuildGroupHalo(group);
    }
  }

  setGroupTransform(groupId: number, tx: number, ty: number, rotationRad?: number): void {
    const g = this.groups.get(groupId);
    if (!g) return;
    g.tx = tx;
    g.ty = ty;
    if (rotationRad !== undefined) {
      g.rotationRad = wrapAngleRad(rotationRad);
    }
    this.updateWorldAABB(g);
  }

  translateGroup(groupId: number, dx: number, dy: number): void {
    const g = this.groups.get(groupId);
    if (!g) return;
    g.tx += dx;
    g.ty += dy;
    this.updateWorldAABB(g);
  }

  /**
   * 围绕复合体当前世界质心原地旋转指定弧度（保证旋转时中心不漂移）
   */
  rotateGroupAroundCentroid(groupId: number, deltaRad: number): void {
    const g = this.groups.get(groupId);
    if (!g) return;
    const worldCenterBefore = transformPoint(g.localCentroid, g.tx, g.ty, g.rotationRad);
    const nextRot = wrapAngleRad(g.rotationRad + deltaRad);
    const rotatedLocal = transformPoint(g.localCentroid, 0, 0, nextRot);
    g.rotationRad = nextRot;
    g.tx = worldCenterBefore[0] - rotatedLocal[0];
    g.ty = worldCenterBefore[1] - rotatedLocal[1];
    this.updateWorldAABB(g);
  }

  getGroupWorldCentroid(groupId: number): Vec2 {
    const g = this.groups.get(groupId);
    if (!g) return [0, 0];
    return transformPoint(g.localCentroid, g.tx, g.ty, g.rotationRad);
  }

  bringToFront(groupId: number): number {
    const g = this.groups.get(groupId);
    if (!g) return this.topZIndex;
    g.zIndex = ++this.topZIndex;
    return g.zIndex;
  }

  /**
   * 按 zIndex 严格从顶层向下执行精确多边形命中检测：
   * Pass 1：精确多边形包含检测，堆叠到同一坐标时严格选中最上层（zIndex 最大）碎片；
   * Pass 2：仅当手指落在空白处时，在 touchSlopPx（默认 8px）范围内按最上层优先容错命中，提升移动端小碎片点选舒适度。
   */
  hitTest(worldX: number, worldY: number, touchSlopPx = 8): CompositeGroup | null {
    const sorted = this.getAllGroups().sort((a, b) => b.zIndex - a.zIndex || b.groupId - a.groupId);

    // Pass 1: 严格多边形内部命中（最上层绝对优先）
    for (const g of sorted) {
      if (
        worldX < g.worldAABB.minX ||
        worldX > g.worldAABB.maxX ||
        worldY < g.worldAABB.minY ||
        worldY > g.worldAABB.maxY
      ) {
        continue;
      }
      const dx = worldX - g.tx;
      const dy = worldY - g.ty;
      const cos = Math.cos(-g.rotationRad);
      const sin = Math.sin(-g.rotationRad);
      const localPt: Vec2 = [dx * cos - dy * sin, dx * sin + dy * cos];

      for (const fid of g.fragmentIds) {
        const frag = this.fragmentsById.get(fid);
        if (frag && pointInPolygon(localPt, frag.polygon)) {
          return g;
        }
      }
    }

    if (touchSlopPx <= 0) return null;

    // Pass 2: 移动端手指容错吸附命中（仅在未直接点中任何多边形内部时触发，仍保持最上层优先）
    const slopSq = touchSlopPx * touchSlopPx;
    for (const g of sorted) {
      if (
        worldX < g.worldAABB.minX - touchSlopPx ||
        worldX > g.worldAABB.maxX + touchSlopPx ||
        worldY < g.worldAABB.minY - touchSlopPx ||
        worldY > g.worldAABB.maxY + touchSlopPx
      ) {
        continue;
      }
      const dx = worldX - g.tx;
      const dy = worldY - g.ty;
      const cos = Math.cos(-g.rotationRad);
      const sin = Math.sin(-g.rotationRad);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;

      for (const fid of g.fragmentIds) {
        const frag = this.fragmentsById.get(fid);
        if (!frag) continue;
        const poly = frag.polygon;
        for (let i = 0; i < poly.length; i++) {
          const [ax, ay] = poly[i];
          const [bx, by] = poly[(i + 1) % poly.length];
          const ex = bx - ax;
          const ey = by - ay;
          const lenSq = ex * ex + ey * ey;
          const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((lx - ax) * ex + (ly - ay) * ey) / lenSq)) : 0;
          const px = ax + t * ex;
          const py = ay + t * ey;
          if ((lx - px) ** 2 + (ly - py) ** 2 <= slopSq) {
            return g;
          }
        }
      }
    }

    return null;
  }

  /**
   * 检测当前拖动复合体与场上其他复合体是否存在可吸附目标（含非可见层穿透）
   */
  evaluateSnap(movingGroupId: number, params: SnapParams): SnapEvaluation {
    const moving = this.groups.get(movingGroupId);
    if (!moving) return { bestSnap: null, closestProximityScore: 0 };
    return findBestSnapCandidate(
      moving,
      this.getAllGroups(),
      this.shatter,
      this.fragmentsById,
      params
    );
  }

  /**
   * 将 movingGroupId 合并至 targetGroupId（对齐至 target 的位姿并统一刚体组）
   */
  mergeGroups(movingGroupId: number, targetGroupId: number): MergeResult | null {
    if (movingGroupId === targetGroupId) return null;
    const moving = this.groups.get(movingGroupId);
    const target = this.groups.get(targetGroupId);
    if (!moving || !target) return null;

    // 收集双方间新封闭的共享断裂边
    const newlySealedEdges: SharedEdgeInfo[] = [];
    for (const fidA of moving.fragmentIds) {
      const neighbors = this.shatter.adjacency.get(fidA);
      if (!neighbors) continue;
      for (const fidB of neighbors) {
        if (!target.fragmentIds.has(fidB)) continue;
        const key = edgeKey(fidA, fidB);
        if (!this.mergedEdgeKeys.has(key)) {
          this.mergedEdgeKeys.add(key);
          const info = this.shatter.sharedEdges.get(key);
          if (info) newlySealedEdges.push(info);
        }
      }
    }

    // 合并碎片集合，保留较高渲染层级并置于顶层
    for (const fid of moving.fragmentIds) {
      target.fragmentIds.add(fid);
    }
    this.groups.delete(movingGroupId);

    target.zIndex = ++this.topZIndex;
    this.recomputeLocalCentroid(target);
    this.rebuildGroupHalo(target);
    this.updateWorldAABB(target);

    return {
      mergedGroup: target,
      removedGroupId: movingGroupId,
      newlySealedEdges,
      remainingGroupCount: this.groups.size,
      isCleared: this.groups.size <= 1,
    };
  }

  /**
   * 链式吸附检测：一次融合后立刻检测新复合体是否还与相邻组满足吸附
   */
  findChainSnap(groupId: number, params: SnapParams): SnapCandidate | null {
    return this.evaluateSnap(groupId, params).bestSnap;
  }

  /**
   * 从存档恢复复合分组状态
   */
  restoreGroups(
    savedGroups: Array<{
      groupId: number;
      fragmentIds: number[];
      tx: number;
      ty: number;
      rotationRad: number;
      zIndex: number;
    }>,
    mergedEdgeKeys: string[]
  ): void {
    this.groups.clear();
    this.mergedEdgeKeys.clear();
    for (const k of mergedEdgeKeys) {
      this.mergedEdgeKeys.add(k);
    }
    this.topZIndex = 0;

    for (const sg of savedGroups) {
      const validIds = sg.fragmentIds.filter((id) => this.fragmentsById.has(id));
      if (validIds.length === 0) continue;
      this.topZIndex = Math.max(this.topZIndex, sg.zIndex);
      const group: CompositeGroup = {
        groupId: sg.groupId,
        fragmentIds: new Set(validIds),
        tx: sg.tx,
        ty: sg.ty,
        rotationRad: wrapAngleRad(sg.rotationRad),
        zIndex: sg.zIndex,
        localCentroid: [0, 0],
        localHaloPolygons: [],
        worldAABB: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      };
      this.recomputeLocalCentroid(group);
      this.rebuildGroupHalo(group);
      this.updateWorldAABB(group);
      this.groups.set(group.groupId, group);
    }
  }

  /**
   * 获取一对当前尚未合并的逻辑邻接组及共享边（供【金石观微】提示使用）
   */
  findUnmergedAdjacentPair(): {
    groupA: CompositeGroup;
    groupB: CompositeGroup;
    sharedEdges: SharedEdgeInfo[];
  } | null {
    const groupByFrag = new Map<number, CompositeGroup>();
    for (const g of this.groups.values()) {
      for (const fid of g.fragmentIds) {
        groupByFrag.set(fid, g);
      }
    }

    let best: {
      groupA: CompositeGroup;
      groupB: CompositeGroup;
      sharedEdges: SharedEdgeInfo[];
      priority: number;
    } | null = null;

    const visitedPairs = new Set<string>();
    for (const edge of this.shatter.sharedEdges.values()) {
      const gA = groupByFrag.get(edge.a);
      const gB = groupByFrag.get(edge.b);
      if (!gA || !gB || gA.groupId === gB.groupId) continue;
      const pk = edgeKey(gA.groupId, gB.groupId);
      if (visitedPairs.has(pk)) continue;
      visitedPairs.add(pk);

      const between: SharedEdgeInfo[] = [];
      for (const fidA of gA.fragmentIds) {
        for (const nb of this.shatter.adjacency.get(fidA) ?? []) {
          if (gB.fragmentIds.has(nb)) {
            const info = this.shatter.sharedEdges.get(edgeKey(fidA, nb));
            if (info) between.push(info);
          }
        }
      }
      if (between.length === 0) continue;

      // 优先提示最大主复合体与周边单片的拼接，或物理距离最近的邻接对
      const cA = this.getGroupWorldCentroid(gA.groupId);
      const cB = this.getGroupWorldCentroid(gB.groupId);
      const dist = Math.hypot(cA[0] - cB[0], cA[1] - cB[1]);
      const sizeBonus = Math.max(gA.fragmentIds.size, gB.fragmentIds.size) * 18;
      const priority = sizeBonus - dist * 0.12;

      if (!best || priority > best.priority) {
        best = { groupA: gA, groupB: gB, sharedEdges: between, priority };
      }
    }

    return best
      ? { groupA: best.groupA, groupB: best.groupB, sharedEdges: best.sharedEdges }
      : null;
  }

  private recomputeLocalCentroid(group: CompositeGroup): void {
    let areaSum = 0;
    let cx = 0;
    let cy = 0;
    for (const fid of group.fragmentIds) {
      const f = this.fragmentsById.get(fid);
      if (!f) continue;
      areaSum += f.area;
      cx += f.centroid[0] * f.area;
      cy += f.centroid[1] * f.area;
    }
    if (areaSum > 0) {
      group.localCentroid = [cx / areaSum, cy / areaSum];
    }
  }

  private rebuildGroupHalo(group: CompositeGroup): void {
    const polys: Polygon[] = [];
    for (const fid of group.fragmentIds) {
      const f = this.fragmentsById.get(fid);
      if (f) polys.push(f.polygon);
    }
    group.localHaloPolygons = computeGroupHaloPolygons(polys, this.haloExpandRange);
  }

  private updateWorldAABB(group: CompositeGroup): void {
    const aabbs: AABB[] = [];
    for (const fid of group.fragmentIds) {
      const f = this.fragmentsById.get(fid);
      if (!f) continue;
      const worldPoly = transformPolygon(f.polygon, group.tx, group.ty, group.rotationRad);
      aabbs.push(computeAABB(worldPoly));
    }
    group.worldAABB =
      aabbs.length > 0 ? mergeAABBs(aabbs) : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
}
