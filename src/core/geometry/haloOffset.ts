import polygonClipping from 'polygon-clipping';
import { ensurePositiveArea, removeDuplicateConsecutive, type Polygon, type Vec2 } from './types';

/**
 * 沿屏幕坐标系正序多边形的外法线方向向外扩展 distance（含 Miter 尖角限幅，防止尖角爆炸）
 */
export function offsetPolygonOutward(
  poly: Polygon,
  distance: number,
  miterLimit = 2.0
): Polygon {
  const clean = ensurePositiveArea(poly);
  const n = clean.length;
  if (n < 3 || distance <= 0) return clean;

  // 计算每条边的单位外法线（屏幕坐标 +Y 向下，正序时外法线 = (dy/len, -dx/len)）
  const normals: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const [x1, y1] = clean[i];
    const [x2, y2] = clean[(i + 1) % n];
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) {
      normals.push([0, -1]);
    } else {
      normals.push([dy / len, -dx / len]);
    }
  }

  const out: Polygon = [];
  for (let i = 0; i < n; i++) {
    const nPrev = normals[(i - 1 + n) % n];
    const nCurr = normals[i];
    const [vx, vy] = clean[i];

    const dot = nPrev[0] * nCurr[0] + nPrev[1] * nCurr[1];
    const bx = nPrev[0] + nCurr[0];
    const by = nPrev[1] + nCurr[1];
    const bLen = Math.hypot(bx, by);

    // 凸尖角检查：若两条法线夹角过大导致 miter 超过限幅，则做斜面倒角（bevel）
    const denom = 1 + dot;
    if (bLen < 1e-4 || denom < 1e-3) {
      out.push([vx + nPrev[0] * distance, vy + nPrev[1] * distance]);
      out.push([vx + nCurr[0] * distance, vy + nCurr[1] * distance]);
      continue;
    }

    const miterScale = Math.min(miterLimit, Math.SQRT2 / Math.sqrt(denom));
    const scale = (distance * miterScale) / bLen;
    if (miterScale >= miterLimit * 0.98 && dot < -0.2) {
      // 极尖凸角采用双点倒角，视觉更平滑
      out.push([vx + nPrev[0] * distance, vy + nPrev[1] * distance]);
      out.push([vx + nCurr[0] * distance, vy + nCurr[1] * distance]);
    } else {
      out.push([vx + bx * scale, vy + by * scale]);
    }
  }

  return removeDuplicateConsecutive(out, 0.5);
}

/**
 * 将复合刚体组内的所有多边形求并集后，向外扩展生成统一的外延虚线框轮廓列表
 */
export function computeGroupHaloPolygons(polygons: readonly Polygon[], distance: number): Polygon[] {
  if (polygons.length === 0) return [];
  if (polygons.length === 1) {
    return [offsetPolygonOutward(polygons[0], distance)];
  }

  try {
    // 稍微膨胀 0.35px 再求 union，消除浮点缝隙确保相邻碎片无缝合并为单一外轮廓
    const toRing = (p: Polygon): [number, number][] => {
      const expanded = offsetPolygonOutward(p, 0.35, 1.5);
      if (expanded.length < 3) return [];
      return [...expanded, expanded[0]];
    };

    const inputs = polygons
      .map((p) => toRing(p))
      .filter((r) => r.length >= 4)
      .map((r) => [[r]] as polygonClipping.MultiPolygon);

    if (inputs.length === 0) return [];

    const merged = polygonClipping.union(inputs[0], ...inputs.slice(1));
    const halos: Polygon[] = [];
    for (const polyWithHoles of merged) {
      const exterior = polyWithHoles[0];
      if (!exterior || exterior.length < 4) continue;
      const openRing: Polygon = exterior.slice(0, -1).map(([x, y]) => [x, y]);
      halos.push(offsetPolygonOutward(openRing, Math.max(0, distance - 0.35)));
    }
    return halos.length > 0 ? halos : polygons.map((p) => offsetPolygonOutward(p, distance));
  } catch {
    return polygons.map((p) => offsetPolygonOutward(p, distance));
  }
}
