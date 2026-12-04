import type { Graphics } from 'pixi.js';
import type { Polygon } from '../core/geometry/types';

/**
 * 沿多边形外轮廓绘制带呼吸微光的抗锯齿外延感应虚线框（Detection Halo）
 * proximityScore ∈ [0, 1]：接近逻辑邻居时暖金渐强给予磁力预告感
 */
export function drawDetectionHalo(
  gfx: Graphics,
  halos: readonly Polygon[],
  timeSec: number,
  proximityScore = 0
): void {
  gfx.clear();
  if (halos.length === 0) return;

  const breathe = 0.55 + 0.35 * Math.sin(timeSec * 4.0);
  const boost = Math.min(1, proximityScore * 1.15);
  const alpha = Math.min(0.98, breathe * 0.72 + boost * 0.45);
  const strokeWidth = 1.8 + boost * 1.2;
  const color = boost > 0.35 ? 0xffe8a3 : 0xe6c27a;
  const dashLen = 8;
  const gapLen = 6;
  const phaseOffset = (timeSec * 22) % (dashLen + gapLen);

  // 柔和外发光底圈
  for (const poly of halos) {
    if (poly.length < 3) continue;
    gfx.poly(
      poly.flatMap(([x, y]) => [x, y]),
      true
    );
    gfx.stroke({
      color,
      width: strokeWidth + 3.5,
      alpha: alpha * 0.22,
      join: 'round',
    });
  }

  // 流动抗锯齿虚线
  for (const poly of halos) {
    const n = poly.length;
    if (n < 3) continue;
    let carry = phaseOffset;

    for (let i = 0; i < n; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % n];
      const dx = x2 - x1;
      const dy = y2 - y1;
      const segLen = Math.hypot(dx, dy);
      if (segLen < 0.5) continue;

      const ux = dx / segLen;
      const uy = dy / segLen;
      let dist = 0;
      const cycle = dashLen + gapLen;

      while (dist < segLen) {
        const posInCycle = (dist + carry) % cycle;
        if (posInCycle < dashLen) {
          const remainDash = dashLen - posInCycle;
          const end = Math.min(segLen, dist + remainDash);
          gfx.moveTo(x1 + ux * dist, y1 + uy * dist);
          gfx.lineTo(x1 + ux * end, y1 + uy * end);
          dist = end;
        } else {
          const remainGap = cycle - posInCycle;
          dist += remainGap;
        }
      }
      carry = (carry + segLen) % cycle;
    }

    gfx.stroke({
      color,
      width: strokeWidth,
      alpha,
      cap: 'round',
      join: 'round',
    });
  }
}
