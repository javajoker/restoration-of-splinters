/**
 * Marching Squares + Ramer-Douglas-Peucker 离线 Alpha 轮廓提取器
 * 输出屏幕坐标系正有向面积、归一化 [0, 1] 多边形顶点数组
 */

function signedArea(poly) {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    sum += x1 * y2 - x2 * y1;
  }
  return sum * 0.5;
}

function pointToSegDistSq(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return (p[0] - a[0]) ** 2 + (p[1] - a[1]) ** 2;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  const px = a[0] + t * dx;
  const py = a[1] + t * dy;
  return (p[0] - px) ** 2 + (p[1] - py) ** 2;
}

function simplifyClosedPolygon(poly, epsilon) {
  if (poly.length <= 4) return poly;
  const rdp = (pts, epsSq) => {
    if (pts.length <= 2) return pts;
    let maxDistSq = 0;
    let index = 0;
    const first = pts[0];
    const last = pts[pts.length - 1];
    for (let i = 1; i < pts.length - 1; i++) {
      const d = pointToSegDistSq(pts[i], first, last);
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
 * @param {Uint8Array} alphaGrid
 * @param {number} width
 * @param {number} height
 * @param {number} alphaThreshold
 * @param {number} targetMaxVertices
 * @returns {number[][] | null}
 */
export function extractNormalizedAlphaContour(
  alphaGrid,
  width,
  height,
  alphaThreshold = 32,
  targetMaxVertices = 92
) {
  if (width < 2 || height < 2) return null;

  let transparentCount = 0;
  const total = width * height;
  for (let i = 0; i < total; i++) {
    if (alphaGrid[i] < alphaThreshold) transparentCount++;
  }
  if (transparentCount / total < 0.02) {
    return null;
  }

  const pw = width + 2;
  const ph = height + 2;
  const solid = (x, y) => {
    const ix = x - 1;
    const iy = y - 1;
    if (ix < 0 || iy < 0 || ix >= width || iy >= height) return 0;
    return alphaGrid[iy * width + ix] >= alphaThreshold ? 1 : 0;
  };

  const adjacency = new Map();
  const keyToPt = new Map();

  const addSeg = (x1, y1, x2, y2) => {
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

  for (let y = 0; y < ph - 1; y++) {
    for (let x = 0; x < pw - 1; x++) {
      const mask =
        (solid(x, y) << 3) |
        (solid(x + 1, y) << 2) |
        (solid(x + 1, y + 1) << 1) |
        solid(x, y + 1);
      if (mask === 0 || mask === 15) continue;

      const tx = 2 * x + 1, ty = 2 * y;
      const rx = 2 * x + 2, ry = 2 * y + 1;
      const bx = 2 * x + 1, by = 2 * y + 2;
      const lx = 2 * x, ly = 2 * y + 1;

      switch (mask) {
        case 1: addSeg(bx, by, lx, ly); break;
        case 2: addSeg(rx, ry, bx, by); break;
        case 3: addSeg(rx, ry, lx, ly); break;
        case 4: addSeg(tx, ty, rx, ry); break;
        case 5: addSeg(tx, ty, lx, ly); addSeg(bx, by, rx, ry); break;
        case 6: addSeg(tx, ty, bx, by); break;
        case 7: addSeg(tx, ty, lx, ly); break;
        case 8: addSeg(lx, ly, tx, ty); break;
        case 9: addSeg(bx, by, tx, ty); break;
        case 10: addSeg(lx, ly, bx, by); addSeg(rx, ry, tx, ty); break;
        case 11: addSeg(rx, ry, tx, ty); break;
        case 12: addSeg(lx, ly, rx, ry); break;
        case 13: addSeg(bx, by, rx, ry); break;
        case 14: addSeg(lx, ly, bx, by); break;
      }
    }
  }

  const visitedEdges = new Set();
  let bestLoop = [];
  let bestArea = 0;

  for (const [startKey, neighbors] of adjacency.entries()) {
    for (const firstNext of neighbors) {
      const startEdge = `${startKey}->${firstNext}`;
      if (visitedEdges.has(startEdge)) continue;

      const loop = [];
      let curr = startKey;
      let next = firstNext;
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
        const a = Math.abs(signedArea(loop));
        if (a > bestArea) {
          bestArea = a;
          bestLoop = loop;
        }
      }
    }
  }

  if (bestLoop.length < 3) return null;

  let eps = Math.max(width, height) * 0.004;
  let simplified = simplifyClosedPolygon(bestLoop, eps);
  let attempts = 0;
  while (simplified.length > targetMaxVertices && attempts++ < 12) {
    eps *= 1.35;
    simplified = simplifyClosedPolygon(bestLoop, eps);
  }

  const normalized = simplified.map(([x, y]) => [
    Math.max(0, Math.min(1, Number((x / width).toFixed(5)))),
    Math.max(0, Math.min(1, Number((y / height).toFixed(5)))),
  ]);

  return signedArea(normalized) < 0 ? normalized.reverse() : normalized;
}
