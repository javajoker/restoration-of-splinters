export type Vec2 = [number, number];
export type Polygon = Vec2[];

export interface AABB {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Segment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export interface FragmentData {
  id: number;
  polygon: Polygon;
  centroid: Vec2;
  area: number;
  localAABB: AABB;
  haloPolygon: Polygon;
}

export interface SharedEdgeInfo {
  a: number;
  b: number;
  segments: Segment[];
  totalLength: number;
}

export interface ShatterResult {
  seed: number;
  width: number;
  height: number;
  boundary: Polygon;
  fragments: FragmentData[];
  adjacency: Map<number, Set<number>>;
  sharedEdges: Map<string, SharedEdgeInfo>;
}

export function edgeKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

/**
 * Mulberry32 确定性伪随机数生成器，用于关卡碎片复现与存档恢复
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 屏幕坐标系（+X 右，+Y 下）有向面积；> 0 表示视觉顺时针（标准正序）
 */
export function signedPolygonArea(poly: Polygon): number {
  const n = poly.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % n];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

export function polygonArea(poly: Polygon): number {
  return Math.abs(signedPolygonArea(poly));
}

/**
 * 统一多边形顶点顺序为屏幕坐标系正有向面积（便于外法线 = (dy/len, -dx/len)）
 */
export function ensurePositiveArea(poly: Polygon): Polygon {
  const cleaned = removeDuplicateConsecutive(poly);
  if (cleaned.length < 3) return cleaned;
  return signedPolygonArea(cleaned) < 0 ? [...cleaned].reverse() : cleaned;
}

export function removeDuplicateConsecutive(poly: Polygon, eps = 1e-4): Polygon {
  if (poly.length === 0) return [];
  const out: Polygon = [];
  for (const pt of poly) {
    const prev = out[out.length - 1];
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > eps) {
      out.push([pt[0], pt[1]]);
    }
  }
  while (
    out.length > 1 &&
    Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps
  ) {
    out.pop();
  }
  return out;
}

export function polygonCentroid(poly: Polygon): Vec2 {
  const n = poly.length;
  if (n === 0) return [0, 0];
  let areaSum = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % n];
    const cross = x1 * y2 - x2 * y1;
    areaSum += cross;
    cx += (x1 + x2) * cross;
    cy += (y1 + y2) * cross;
  }
  if (Math.abs(areaSum) < 1e-6) {
    let sx = 0;
    let sy = 0;
    for (const [x, y] of poly) {
      sx += x;
      sy += y;
    }
    return [sx / n, sy / n];
  }
  const factor = 1 / (3 * areaSum);
  return [cx * factor, cy * factor];
}

export function computeAABB(points: readonly Vec2[]): AABB {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

export function mergeAABBs(aabbs: readonly AABB[]): AABB {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of aabbs) {
    if (b.minX < minX) minX = b.minX;
    if (b.minY < minY) minY = b.minY;
    if (b.maxX > maxX) maxX = b.maxX;
    if (b.maxY > maxY) maxY = b.maxY;
  }
  return { minX, minY, maxX, maxY };
}

export function aabbIntersects(a: AABB, b: AABB, expand = 0): boolean {
  return (
    a.minX - expand <= b.maxX + expand &&
    a.maxX + expand >= b.minX - expand &&
    a.minY - expand <= b.maxY + expand &&
    a.maxY + expand >= b.minY - expand
  );
}

export function pointInPolygon(pt: Vec2, poly: Polygon): boolean {
  const [px, py] = pt;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersects =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

export function transformPoint(pt: Vec2, tx: number, ty: number, rotationRad: number): Vec2 {
  if (rotationRad === 0) {
    return [pt[0] + tx, pt[1] + ty];
  }
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  return [pt[0] * cos - pt[1] * sin + tx, pt[0] * sin + pt[1] * cos + ty];
}

export function transformPolygon(
  poly: Polygon,
  tx: number,
  ty: number,
  rotationRad: number
): Polygon {
  if (rotationRad === 0) {
    return poly.map(([x, y]) => [x + tx, y + ty]);
  }
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  return poly.map(([x, y]) => [x * cos - y * sin + tx, x * sin + y * cos + ty]);
}

export function wrapAngleRad(angle: number): number {
  let a = (angle + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

export function segmentLength(s: Segment): number {
  return Math.hypot(s.bx - s.ax, s.by - s.ay);
}
