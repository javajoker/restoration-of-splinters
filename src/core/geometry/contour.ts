import { ensurePositiveArea, polygonArea, type Polygon, type Vec2 } from './types';

/**
 * 矩形标准轮廓多边形
 */
export function rectBoundary(width: number, height: number): Polygon {
  return [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
}

/**
 * 将归一化 [0, 1] 轮廓多边形缩放到指定显示尺寸
 */
export function scaleNormalizedContour(
  normalizedPoly: Polygon,
  width: number,
  height: number
): Polygon {
  return ensurePositiveArea(normalizedPoly.map(([nx, ny]) => [nx * width, ny * height]));
}

function pointToSegmentDistSq(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  const px = a[0] + t * dx;
  const py = a[1] + t * dy;
  return (p[0] - px) ** 2 + (p[1] - py) ** 2;
}

/**
 * Ramer-Douglas-Peucker 闭合多边形简化
 */
export function simplifyClosedPolygon(poly: Polygon, epsilon: number): Polygon {
  if (poly.length <= 4) return poly;
  const rdp = (pts: Polygon, epsSq: number): Polygon => {
    if (pts.length <= 2) return pts;
    let maxDistSq = 0;
    let index = 0;
    const first = pts[0];
    const last = pts[pts.length - 1];
    for (let i = 1; i < pts.length - 1; i++) {
      const d = pointToSegmentDistSq(pts[i], first, last);
      if (d > maxDistSq) {
        maxDistSq = d;
        index = i;
      }
    }
    if (maxDistSq > epsSq) {
      const left = rdp(pts.slice(0, index + 1), epsSq);
      const right = rdp(pts.slice(index), epsSq);
      return [...left.slice(0, -1), ...right];
    }
    return [first, last];
  };

  // 找到最远点对作为拆分基准，避免闭合起点产生尖角
  let splitIdx = 0;
  let maxD = -1;
  for (let i = 1; i < poly.length; i++) {
    const d = (poly[i][0] - poly[0][0]) ** 2 + (poly[i][1] - poly[0][1]) ** 2;
    if (d > maxD) {
      maxD = d;
      splitIdx = i;
    }
  }
  const epsSq = epsilon * epsilon;
  const firstHalf = rdp(poly.slice(0, splitIdx + 1), epsSq);
  const secondHalf = rdp([...poly.slice(splitIdx), poly[0]], epsSq);
  const merged = [...firstHalf.slice(0, -1), ...secondHalf.slice(0, -1)];
  return merged.length >= 3 ? merged : poly;
}

/**
 * Marching Squares 从 Alpha 通道灰度网格提取最大闭合外边界多边形（输出归一化 [0,1] 坐标）
 */
export function extractNormalizedAlphaContour(
  alphaGrid: Uint8Array,
  width: number,
  height: number,
  alphaThreshold = 32,
  targetMaxVertices = 96
): Polygon | null {
  if (width < 2 || height < 2) return null;

  let transparentCount = 0;
  const total = width * height;
  for (let i = 0; i < total; i++) {
    if (alphaGrid[i] < alphaThreshold) transparentCount++;
  }
  // 透明像素占比不足 2% 视为完整矩形图像
  if (transparentCount / total < 0.02) {
    return null;
  }

  // 外圈加 1px 透明 padding，保证边界永远闭合
  const pw = width + 2;
  const ph = height + 2;
  const solid = (x: number, y: number): number => {
    const ix = x - 1;
    const iy = y - 1;
    if (ix < 0 || iy < 0 || ix >= width || iy >= height) return 0;
    return alphaGrid[iy * width + ix] >= alphaThreshold ? 1 : 0;
  };

  // 在网格单元中提取边界有向线段（顶点位于网格边中点，使用整数 2x 坐标避免浮点哈希漂移）
  type EdgeKey = string;
  const adjacency = new Map<EdgeKey, EdgeKey[]>();
  const keyToPt = new Map<EdgeKey, Vec2>();

  const addSeg = (x1: number, y1: number, x2: number, y2: number) => {
    const k1 = `${x1},${y1}`;
    const k2 = `${x2},${y2}`;
    if (!keyToPt.has(k1)) keyToPt.set(k1, [x1 * 0.5 - 0.5, y1 * 0.5 - 0.5]);
    if (!keyToPt.has(k2)) keyToPt.set(k2, [x2 * 0.5 - 0.5, y2 * 0.5 - 0.5]);
    let list = adjacency.get(k1);
    if (!list) {
      list = [];
      adjacency.set(k1, list);
    }
    list.push(k2);
  };

  // Marching squares cell edges (2x coordinates):
  // Top:    (2x+1, 2y)
  // Right:  (2x+2, 2y+1)
  // Bottom: (2x+1, 2y+2)
  // Left:   (2x,   2y+1)
  for (let y = 0; y < ph - 1; y++) {
    for (let x = 0; x < pw - 1; x++) {
      const tl = solid(x, y);
      const tr = solid(x + 1, y);
      const br = solid(x + 1, y + 1);
      const bl = solid(x, y + 1);
      const mask = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (mask === 0 || mask === 15) continue;

      const tx = 2 * x + 1;
      const ty = 2 * y;
      const rx = 2 * x + 2;
      const ry = 2 * y + 1;
      const bx = 2 * x + 1;
      const by = 2 * y + 2;
      const lx = 2 * x;
      const ly = 2 * y + 1;

      switch (mask) {
        case 1:
          addSeg(bx, by, lx, ly);
          break;
        case 2:
          addSeg(rx, ry, bx, by);
          break;
        case 3:
          addSeg(rx, ry, lx, ly);
          break;
        case 4:
          addSeg(tx, ty, rx, ry);
          break;
        case 5:
          addSeg(tx, ty, lx, ly);
          addSeg(bx, by, rx, ry);
          break;
        case 6:
          addSeg(tx, ty, bx, by);
          break;
        case 7:
          addSeg(tx, ty, lx, ly);
          break;
        case 8:
          addSeg(lx, ly, tx, ty);
          break;
        case 9:
          addSeg(bx, by, tx, ty);
          break;
        case 10:
          addSeg(lx, ly, bx, by);
          addSeg(rx, ry, tx, ty);
          break;
        case 11:
          addSeg(rx, ry, tx, ty);
          break;
        case 12:
          addSeg(lx, ly, rx, ry);
          break;
        case 13:
          addSeg(bx, by, rx, ry);
          break;
        case 14:
          addSeg(lx, ly, bx, by);
          break;
      }
    }
  }

  // 追踪所有闭合环，选取面积最大的外轮廓
  const visitedEdges = new Set<string>();
  let bestLoop: Polygon = [];
  let bestArea = 0;

  for (const [startKey, neighbors] of adjacency.entries()) {
    for (const firstNext of neighbors) {
      const startEdge = `${startKey}->${firstNext}`;
      if (visitedEdges.has(startEdge)) continue;

      const loop: Polygon = [];
      let curr = startKey;
      let next: string | undefined = firstNext;

      let guard = 0;
      while (next && guard++ < pw * ph * 4) {
        const ek = `${curr}->${next}`;
        if (visitedEdges.has(ek)) break;
        visitedEdges.add(ek);
        const pt = keyToPt.get(curr);
        if (pt) loop.push(pt);
        curr = next;
        if (curr === startKey) break;
        const candidates = adjacency.get(curr);
        next = candidates?.find((c) => !visitedEdges.has(`${curr}->${c}`));
      }

      if (loop.length >= 4) {
        const area = polygonArea(loop);
        if (area > bestArea) {
          bestArea = area;
          bestLoop = loop;
        }
      }
    }
  }

  if (bestLoop.length < 3) return null;

  // 自适应 RDP 简化，将顶点数控制在合理范围
  let eps = Math.max(width, height) * 0.004;
  let simplified = simplifyClosedPolygon(bestLoop, eps);
  let attempts = 0;
  while (simplified.length > targetMaxVertices && attempts++ < 12) {
    eps *= 1.35;
    simplified = simplifyClosedPolygon(bestLoop, eps);
  }

  const normalized: Polygon = simplified.map(([x, y]) => [
    Math.max(0, Math.min(1, Number((x / width).toFixed(5)))),
    Math.max(0, Math.min(1, Number((y / height).toFixed(5)))),
  ]);

  return ensurePositiveArea(normalized);
}

/**
 * 浏览器端从 HTMLCanvasElement / HTMLImageElement 提取异形透明轮廓
 */
export function extractContourFromSource(
  source: CanvasImageSource & { width: number; height: number },
  maxSampleDim = 220
): Polygon | null {
  if (typeof document === 'undefined') return null;
  const scale = Math.min(1, maxSampleDim / Math.max(source.width, source.height));
  const sw = Math.max(8, Math.round(source.width * scale));
  const sh = Math.max(8, Math.round(source.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, sw, sh);
  ctx.drawImage(source, 0, 0, sw, sh);
  const { data } = ctx.getImageData(0, 0, sw, sh);
  const alpha = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) {
    alpha[i] = data[i * 4 + 3];
  }
  return extractNormalizedAlphaContour(alpha, sw, sh, 32, 96);
}
