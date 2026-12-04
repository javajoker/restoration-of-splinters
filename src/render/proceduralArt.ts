import type { TableMaterialId } from '../config/gameConfig';
import type { LevelDefinition } from '../config/builtinLevels';
import { getImportedTableOverrides } from '../config/levelRegistry';
import { getTablePreset } from '../config/tables';
import { extractContourFromSource } from '../core/geometry/contour';
import { ensurePositiveArea, type Polygon } from '../core/geometry/types';

export interface ProceduralArtOutput {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  contourPolygon?: Polygon;
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function makeCircleContour(cx = 0.5, cy = 0.5, rx = 0.45, ry = 0.45, steps = 56): Polygon {
  const pts: Polygon = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return ensurePositiveArea(pts);
}

function makeLobedContour(lobes = 10, rx = 0.45, amp = 0.025, steps = 80): Polygon {
  const pts: Polygon = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const r = rx + Math.cos(a * lobes) * amp;
    pts.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]);
  }
  return ensurePositiveArea(pts);
}

/**
 * 通过右侧轮廓控制点 (xOffFromCenter, y) 自动生成左右对称花瓶/器皿归一化轮廓
 */
function makeSymmetricProfile(rightHalf: [number, number][]): Polygon {
  const pts: Polygon = [];
  for (const [rx, y] of rightHalf) {
    pts.push([0.5 + rx, y]);
  }
  for (let i = rightHalf.length - 1; i >= 0; i--) {
    const [rx, y] = rightHalf[i];
    pts.push([0.5 - rx, y]);
  }
  return ensurePositiveArea(pts);
}

function traceContour(ctx: CanvasRenderingContext2D, contour: Polygon, w: number, h: number): void {
  ctx.beginPath();
  contour.forEach(([nx, ny], idx) => {
    const x = nx * w;
    const y = ny * h;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
}

function addPorcelainGlazeSheen(ctx: CanvasRenderingContext2D, w: number, h: number, tint = 'rgba(255,255,255,0.28)'): void {
  const sheen = ctx.createLinearGradient(w * 0.12, h * 0.08, w * 0.85, h * 0.92);
  sheen.addColorStop(0, tint);
  sheen.addColorStop(0.28, 'rgba(255,255,255,0.08)');
  sheen.addColorStop(0.55, 'rgba(0,0,0,0.0)');
  sheen.addColorStop(1, 'rgba(10,14,18,0.24)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // 左上釉面点高光
  const spec = ctx.createRadialGradient(w * 0.34, h * 0.28, 4, w * 0.34, h * 0.28, w * 0.24);
  spec.addColorStop(0, 'rgba(255,255,255,0.42)');
  spec.addColorStop(0.45, 'rgba(255,255,255,0.08)');
  spec.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = spec;
  ctx.fillRect(0, 0, w, h);
}

function drawFloralMedallion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  petals: number,
  stroke: string,
  fill: string
): void {
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < petals; i++) {
    ctx.rotate((Math.PI * 2) / petals);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(radius * 0.36, -radius * 0.5, 0, -radius);
    ctx.quadraticCurveTo(-radius * 0.36, -radius * 0.5, 0, 0);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = Math.max(1.5, radius * 0.05);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = stroke;
  ctx.fill();
  ctx.restore();
}

function addSubtleGrain(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.05): void {
  ctx.save();
  for (let i = 0; i < 900; i++) {
    const x = ((i * 733) % 997) / 997 * w;
    const y = ((i * 419) % 991) / 991 * h;
    ctx.fillStyle = i % 2 === 0 ? `rgba(255,250,240,${alpha})` : `rgba(20,15,10,${alpha})`;
    ctx.fillRect(x, y, 2, 2);
  }
  ctx.restore();
}

/**
 * 15 个内置精选关卡程序化高清艺术品与 2.5D 异形瓷器生成器
 */
export function generateProceduralArtwork(generatorKey: string): ProceduralArtOutput {
  switch (generatorKey) {
    case 'celadon-plate': {
      const w = 720, h = 720;
      const [c, ctx] = createCanvas(w, h);
      const contour = makeCircleContour(0.5, 0.5, 0.45, 0.45, 64);
      ctx.save();
      traceContour(ctx, contour, w, h);
      ctx.clip();
      const bg = ctx.createRadialGradient(w * 0.42, h * 0.38, 20, w * 0.5, h * 0.5, w * 0.46);
      bg.addColorStop(0, '#CFE5D9');
      bg.addColorStop(0.55, '#8FB7A8');
      bg.addColorStop(0.88, '#6B9687');
      bg.addColorStop(1, '#4C6F63');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // 盘心双弦纹与莲瓣暗刻
      ctx.strokeStyle = 'rgba(235, 248, 240, 0.55)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w * 0.36, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w * 0.25, 0, Math.PI * 2);
      ctx.stroke();

      drawFloralMedallion(ctx, w / 2, h / 2, 130, 8, 'rgba(68,104,92,0.55)', 'rgba(220,242,232,0.35)');
      // 冰裂开片微纹
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(w / 2 + Math.cos(a) * 90, h / 2 + Math.sin(a) * 90);
        ctx.lineTo(w / 2 + Math.cos(a + 0.15) * 280, h / 2 + Math.sin(a + 0.15) * 280);
        ctx.stroke();
      }
      addPorcelainGlazeSheen(ctx, w, h);
      ctx.restore();
      return { canvas: c, width: w, height: h, contourPolygon: contour };
    }

    case 'painted-pottery-bowl': {
      const w = 720, h = 600;
      const [c, ctx] = createCanvas(w, h);
      const contour = makeSymmetricProfile([
        [0.44, 0.12],
        [0.46, 0.28],
        [0.42, 0.52],
        [0.32, 0.76],
        [0.22, 0.90],
        [0.18, 0.94],
      ]);
      ctx.save();
      traceContour(ctx, contour, w, h);
      ctx.clip();
      const grad = ctx.createLinearGradient(w * 0.1, 0, w * 0.9, 0);
      grad.addColorStop(0, '#8A482F');
      grad.addColorStop(0.32, '#CD7C54');
      grad.addColorStop(0.6, '#B86642');
      grad.addColorStop(1, '#6D341F');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 黑彩几何纹带
      ctx.fillStyle = '#241B17';
      ctx.fillRect(0, h * 0.13, w, 18);
      ctx.fillRect(0, h * 0.56, w, 14);
      ctx.strokeStyle = '#241B17';
      ctx.lineWidth = 8;
      // 锯齿与旋涡几何纹
      for (let x = 60; x < w - 40; x += 96) {
        ctx.beginPath();
        ctx.arc(x, h * 0.36, 34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x, h * 0.36, 14, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(x - 48, h * 0.52);
        ctx.lineTo(x, h * 0.22);
        ctx.lineTo(x + 48, h * 0.52);
        ctx.stroke();
      }
      addSubtleGrain(ctx, w, h, 0.08);
      addPorcelainGlazeSheen(ctx, w, h, 'rgba(255,235,210,0.18)');
      ctx.restore();
      return { canvas: c, width: w, height: h, contourPolygon: contour };
    }

    case 'cinnabar-gold-screen': {
      const w = 680, h = 860;
      const [c, ctx] = createCanvas(w, h);
      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, '#8E2820');
      bg.addColorStop(0.5, '#A93429');
      bg.addColorStop(1, '#621914');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // 鎏金太阳
      const sun = ctx.createRadialGradient(w * 0.68, h * 0.24, 10, w * 0.68, h * 0.24, 130);
      sun.addColorStop(0, '#FCE49E');
      sun.addColorStop(0.75, '#D9A74A');
      sun.addColorStop(1, 'rgba(217,167,74,0)');
      ctx.fillStyle = sun;
      ctx.beginPath();
      ctx.arc(w * 0.68, h * 0.24, 130, 0, Math.PI * 2);
      ctx.fill();

      // 墨色与金边几何山峦
      const drawPeak = (pts: [number, number][], fill: string, stroke: string) => {
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 4;
        ctx.stroke();
      };
      drawPeak([[0, h], [w * 0.35, h * 0.36], [w * 0.78, h]], '#1E1A18', '#E4BE72');
      drawPeak([[w * 0.28, h], [w * 0.74, h * 0.44], [w, h * 0.85], [w, h]], '#2E2520', '#F0CF86');

      // 金箔流云带
      ctx.strokeStyle = 'rgba(244, 212, 132, 0.75)';
      ctx.lineWidth = 6;
      for (let row = 0; row < 3; row++) {
        ctx.beginPath();
        const baseY = h * (0.58 + row * 0.11);
        ctx.moveTo(0, baseY);
        ctx.bezierCurveTo(w * 0.3, baseY - 45, w * 0.65, baseY + 45, w, baseY - 10);
        ctx.stroke();
      }
      // 边框金线
      ctx.strokeStyle = '#E5C075';
      ctx.lineWidth = 10;
      ctx.strokeRect(20, 20, w - 40, h - 40);
      addSubtleGrain(ctx, w, h, 0.06);
      return { canvas: c, width: w, height: h };
    }

    case 'geometric-still-life': {
      const w = 680, h = 840;
      const [c, ctx] = createCanvas(w, h);
      ctx.fillStyle = '#E9DFCE';
      ctx.fillRect(0, 0, w, h);

      // 构成主义大色块背景
      ctx.fillStyle = '#274C6B';
      ctx.fillRect(0, 0, w * 0.52, h * 0.62);
      ctx.fillStyle = '#D48A3B';
      ctx.fillRect(w * 0.52, 0, w * 0.48, h * 0.46);
      ctx.fillStyle = '#4B3226';
      ctx.fillRect(0, h * 0.62, w, h * 0.38);

      // 桌布斜切
      ctx.fillStyle = '#C9543C';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.72);
      ctx.lineTo(w * 0.68, h * 0.62);
      ctx.lineTo(w, h * 0.88);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();

      // 陶壶静物
      ctx.fillStyle = '#F2E7D3';
      ctx.beginPath();
      ctx.ellipse(w * 0.42, h * 0.56, 118, 155, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#213B52';
      ctx.fillRect(w * 0.36, h * 0.25, 86, 130);

      // 琥珀果盘与水果
      ctx.fillStyle = '#E5B24E';
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.67, 76, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2B6E5C';
      ctx.beginPath();
      ctx.arc(w * 0.64, h * 0.74, 48, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#1D1815';
      ctx.lineWidth = 6;
      ctx.strokeRect(18, 18, w - 36, h - 36);
      addSubtleGrain(ctx, w, h, 0.05);
      return { canvas: c, width: w, height: h };
    }

    case 'sweet-white-saucer': {
      const w = 720, h = 720;
      const [c, ctx] = createCanvas(w, h);
      const contour = makeLobedContour(10, 0.44, 0.026, 90);
      ctx.save();
      traceContour(ctx, contour, w, h);
      ctx.clip();
      const grad = ctx.createRadialGradient(w * 0.44, h * 0.4, 30, w * 0.5, h * 0.5, w * 0.48);
      grad.addColorStop(0, '#FDFBF5');
      grad.addColorStop(0.62, '#EFECE2');
      grad.addColorStop(0.9, '#D8D2C4');
      grad.addColorStop(1, '#B4AD9E');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 暗花缠枝纹
      ctx.strokeStyle = 'rgba(175, 165, 146, 0.55)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(w / 2 + Math.cos(a) * 110, h / 2 + Math.sin(a) * 110);
        ctx.lineTo(w / 2 + Math.cos(a) * 305, h / 2 + Math.sin(a) * 305);
        ctx.stroke();
      }
      drawFloralMedallion(ctx, w / 2, h / 2, 118, 10, 'rgba(182,168,142,0.7)', 'rgba(255,255,252,0.65)');
      // 金口沿微饰
      traceContour(ctx, contour, w, h);
      ctx.strokeStyle = '#D5B26E';
      ctx.lineWidth = 10;
      ctx.stroke();
      addPorcelainGlazeSheen(ctx, w, h, 'rgba(255,255,255,0.34)');
      ctx.restore();
      return { canvas: c, width: w, height: h, contourPolygon: contour };
    }

    case 'blue-white-meiping': {
      const w = 620, h = 880;
      const [c, ctx] = createCanvas(w, h);
      const contour = makeSymmetricProfile([
        [0.10, 0.04],
        [0.11, 0.08],
        [0.08, 0.13],
        [0.24, 0.19],
        [0.38, 0.30],
        [0.37, 0.46],
        [0.30, 0.66],
        [0.23, 0.84],
        [0.25, 0.94],
        [0.24, 0.96],
      ]);
      ctx.save();
      traceContour(ctx, contour, w, h);
      ctx.clip();
      const body = ctx.createLinearGradient(w * 0.12, 0, w * 0.88, 0);
      body.addColorStop(0, '#CBD3DC');
      body.addColorStop(0.32, '#F7F9FC');
      body.addColorStop(0.68, '#E4EBF2');
      body.addColorStop(1, '#A4B2C2');
      ctx.fillStyle = body;
      ctx.fillRect(0, 0, w, h);

      // 青花卷草肩纹与仰莲胫纹
      ctx.fillStyle = '#1E4686';
      ctx.fillRect(0, h * 0.16, w, 12);
      ctx.fillRect(0, h * 0.25, w, 8);
      ctx.fillRect(0, h * 0.77, w, 10);
      ctx.fillRect(0, h * 0.88, w, 14);

      // 腹部青花缠枝莲大团花
      drawFloralMedallion(ctx, w * 0.5, h * 0.45, 96, 8, '#173A73', 'rgba(34,82,158,0.45)');
      drawFloralMedallion(ctx, w * 0.28, h * 0.58, 62, 6, '#1C4484', 'rgba(42,96,176,0.4)');
      drawFloralMedallion(ctx, w * 0.72, h * 0.58, 62, 6, '#1C4484', 'rgba(42,96,176,0.4)');

      // 缠枝藤蔓曲线
      ctx.strokeStyle = '#1E4A8F';
      ctx.lineWidth = 5;
      for (let i = 0; i < 4; i++) {
        ctx.beginPath();
        ctx.moveTo(w * 0.12, h * (0.34 + i * 0.12));
        ctx.bezierCurveTo(w * 0.38, h * (0.28 + i * 0.12), w * 0.62, h * (0.42 + i * 0.12), w * 0.88, h * (0.35 + i * 0.12));
        ctx.stroke();
      }
      // 底部莲瓣纹
      for (let x = w * 0.22; x <= w * 0.78; x += 56) {
        ctx.beginPath();
        ctx.moveTo(x - 24, h * 0.88);
        ctx.quadraticCurveTo(x, h * 0.75, x + 24, h * 0.88);
        ctx.strokeStyle = '#183C78';
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      addPorcelainGlazeSheen(ctx, w, h, 'rgba(255,255,255,0.38)');
      ctx.restore();
      return { canvas: c, width: w, height: h, contourPolygon: contour };
    }

    case 'green-mountains-scroll': {
      const w = 720, h = 880;
      const [c, ctx] = createCanvas(w, h);
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#DFCEAC');
      sky.addColorStop(0.45, '#CBB68E');
      sky.addColorStop(1, '#A6906A');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      const mountainLayer = (yBase: number, peaks: number[], colorTop: string, colorBot: string) => {
        ctx.beginPath();
        ctx.moveTo(0, h);
        const step = w / (peaks.length - 1);
        peaks.forEach((p, i) => {
          const x = i * step;
          const y = yBase - p;
          if (i === 0) ctx.lineTo(x, y);
          else {
            const prevX = (i - 1) * step;
            const prevY = yBase - peaks[i - 1];
            ctx.quadraticCurveTo((prevX + x) / 2, Math.min(prevY, y) - 35, x, y);
          }
        });
        ctx.lineTo(w, h);
        ctx.closePath();
        const g = ctx.createLinearGradient(0, yBase - 240, 0, h);
        g.addColorStop(0, colorTop);
        g.addColorStop(0.55, colorBot);
        g.addColorStop(1, '#7D6644');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = 'rgba(32, 48, 44, 0.55)';
        ctx.lineWidth = 3;
        ctx.stroke();
      };

      mountainLayer(h * 0.48, [40, 170, 120, 230, 150, 90], '#2E666B', '#4A8972');
      // 雾带
      ctx.fillStyle = 'rgba(232, 220, 194, 0.52)';
      ctx.fillRect(0, h * 0.47, w, 68);
      mountainLayer(h * 0.68, [90, 210, 140, 180, 240, 110], '#1F565C', '#3A7D60');
      // 碧水波纹与亭台点缀
      ctx.fillStyle = 'rgba(218, 206, 178, 0.65)';
      ctx.fillRect(0, h * 0.74, w, h * 0.26);
      ctx.strokeStyle = 'rgba(65, 95, 86, 0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const y = h * 0.77 + i * 14;
        ctx.beginPath();
        ctx.moveTo(w * 0.1 + (i % 3) * 60, y);
        ctx.lineTo(w * 0.75 + (i % 2) * 80, y);
        ctx.stroke();
      }
      // 朱砂题印
      ctx.fillStyle = '#A83226';
      ctx.fillRect(w - 86, 48, 34, 62);
      addSubtleGrain(ctx, w, h, 0.06);
      return { canvas: c, width: w, height: h };
    }

    case 'underglaze-red-blue-plate': {
      const w = 740, h = 740;
      const [c, ctx] = createCanvas(w, h);
      const contour = makeCircleContour(0.5, 0.5, 0.45, 0.45, 64);
      ctx.save();
      traceContour(ctx, contour, w, h);
      ctx.clip();
      const bg = ctx.createRadialGradient(w * 0.46, h * 0.42, 30, w / 2, h / 2, w * 0.46);
      bg.addColorStop(0, '#FAF8F4');
      bg.addColorStop(0.7, '#EAECEF');
      bg.addColorStop(1, '#BCC4CE');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // 青花双圈口沿
      ctx.strokeStyle = '#1D478A';
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w * 0.41, 0, Math.PI * 2);
      ctx.stroke();
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w * 0.37, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(w / 2, h / 2, w * 0.24, 0, Math.PI * 2);
      ctx.stroke();

      // 釉里红中心大团花 + 六瓣青花外环
      drawFloralMedallion(ctx, w / 2, h / 2, 136, 8, '#8E2328', 'rgba(176,46,52,0.68)');
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const fx = w / 2 + Math.cos(a) * 224;
        const fy = h / 2 + Math.sin(a) * 224;
        drawFloralMedallion(
          ctx,
          fx,
          fy,
          38,
          6,
          i % 2 === 0 ? '#1C468A' : '#9B282E',
          i % 2 === 0 ? 'rgba(32,78,150,0.45)' : 'rgba(182,52,58,0.52)'
        );
      }
      addPorcelainGlazeSheen(ctx, w, h);
      ctx.restore();
      return { canvas: c, width: w, height: h, contourPolygon: contour };
    }

    case 'ukiyoe-red-wave': {
      const w = 720, h = 860;
      const [c, ctx] = createCanvas(w, h);
      const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
      sky.addColorStop(0, '#E8D5B0');
      sky.addColorStop(1, '#F3E7CC');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // 绯红旭日
      ctx.fillStyle = '#C9382B';
      ctx.beginPath();
      ctx.arc(w * 0.68, h * 0.26, 108, 0, Math.PI * 2);
      ctx.fill();

      // 远富士剪影
      ctx.beginPath();
      ctx.moveTo(w * 0.25, h * 0.65);
      ctx.lineTo(w * 0.52, h * 0.42);
      ctx.lineTo(w * 0.80, h * 0.65);
      ctx.closePath();
      ctx.fillStyle = '#1D395B';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(w * 0.45, h * 0.48);
      ctx.lineTo(w * 0.52, h * 0.42);
      ctx.lineTo(w * 0.59, h * 0.48);
      ctx.closePath();
      ctx.fillStyle = '#F7F3E8';
      ctx.fill();

      // 普鲁士蓝翻卷巨浪
      const wave = (yOff: number, color: string) => {
        ctx.beginPath();
        ctx.moveTo(0, h);
        ctx.lineTo(0, yOff);
        ctx.bezierCurveTo(w * 0.28, yOff - 220, w * 0.52, yOff - 140, w * 0.58, yOff + 20);
        ctx.bezierCurveTo(w * 0.72, yOff + 110, w * 0.86, yOff - 40, w, yOff + 40);
        ctx.lineTo(w, h);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
        ctx.strokeStyle = '#F4EFE2';
        ctx.lineWidth = 8;
        ctx.stroke();
      };
      wave(h * 0.52, '#1A4574');
      wave(h * 0.68, '#102F52');
      wave(h * 0.82, '#2B6194');
      addSubtleGrain(ctx, w, h, 0.06);
      return { canvas: c, width: w, height: h };
    }

    case 'famille-rose-gourd': {
      const w = 620, h = 900;
      const [c, ctx] = createCanvas(w, h);
      const contour = makeSymmetricProfile([
        [0.09, 0.04],
        [0.10, 0.10],
        [0.24, 0.20],
        [0.26, 0.32],
        [0.15, 0.42],
        [0.17, 0.46],
        [0.34, 0.58],
        [0.39, 0.74],
        [0.31, 0.89],
        [0.22, 0.96],
      ]);
      ctx.save();
      traceContour(ctx, contour, w, h);
      ctx.clip();
      const grad = ctx.createLinearGradient(w * 0.1, 0, w * 0.9, 0);
      grad.addColorStop(0, '#E3D4BC');
      grad.addColorStop(0.35, '#FFF8EA');
      grad.addColorStop(0.7, '#F5E7CE');
      grad.addColorStop(1, '#C5B090');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 束腰鎏金彩带
      ctx.fillStyle = '#C99A44';
      ctx.fillRect(0, h * 0.41, w, 34);
      ctx.fillStyle = '#B74352';
      ctx.fillRect(0, h * 0.425, w, 10);

      // 粉彩花卉与蝴蝶色斑
      const spots: [number, number, number, string, string][] = [
        [w * 0.5, h * 0.26, 56, '#C44569', 'rgba(232,126,158,0.6)'],
        [w * 0.36, h * 0.66, 72, '#D25272', 'rgba(242,155,176,0.62)'],
        [w * 0.64, h * 0.72, 66, '#43896B', 'rgba(116,184,152,0.55)'],
        [w * 0.52, h * 0.82, 54, '#D98E32', 'rgba(244,196,104,0.6)'],
      ];
      for (const [x, y, r, st, fi] of spots) {
        drawFloralMedallion(ctx, x, y, r, 6, st, fi);
      }
      addPorcelainGlazeSheen(ctx, w, h, 'rgba(255,255,255,0.36)');
      ctx.restore();
      return { canvas: c, width: w, height: h, contourPolygon: contour };
    }

    case 'ru-narcissus-basin': {
      const w = 820, h = 540;
      const [c, ctx] = createCanvas(w, h);
      const contour = makeSymmetricProfile([
        [0.44, 0.16],
        [0.47, 0.30],
        [0.45, 0.56],
        [0.40, 0.76],
        [0.37, 0.90],
        [0.27, 0.90],
        [0.24, 0.80],
      ]);
      ctx.save();
      traceContour(ctx, contour, w, h);
      ctx.clip();
      const skyBlue = ctx.createRadialGradient(w * 0.42, h * 0.34, 40, w * 0.5, h * 0.5, w * 0.52);
      skyBlue.addColorStop(0, '#C7DFDF');
      skyBlue.addColorStop(0.5, '#9ABEC2');
      skyBlue.addColorStop(0.85, '#789FA6');
      skyBlue.addColorStop(1, '#587A82');
      ctx.fillStyle = skyBlue;
      ctx.fillRect(0, 0, w, h);

      // 盆口椭圆内壁微渐变（极简无纹）
      ctx.beginPath();
      ctx.ellipse(w * 0.5, h * 0.25, w * 0.38, h * 0.08, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(92, 128, 134, 0.45)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(232, 245, 245, 0.65)';
      ctx.lineWidth = 4;
      ctx.stroke();

      addPorcelainGlazeSheen(ctx, w, h, 'rgba(245,255,255,0.32)');
      ctx.restore();
      return { canvas: c, width: w, height: h, contourPolygon: contour };
    }

    case 'ink-winter-river': {
      const w = 700, h = 880;
      const [c, ctx] = createCanvas(w, h);
      const paper = ctx.createLinearGradient(0, 0, 0, h);
      paper.addColorStop(0, '#EBE3D2');
      paper.addColorStop(0.6, '#DFD5C0');
      paper.addColorStop(1, '#CFC4AE');
      ctx.fillStyle = paper;
      ctx.fillRect(0, 0, w, h);

      // 淡墨远山留白
      const wash = ctx.createLinearGradient(0, h * 0.16, 0, h * 0.44);
      wash.addColorStop(0, 'rgba(46, 52, 54, 0.42)');
      wash.addColorStop(1, 'rgba(46, 52, 54, 0)');
      ctx.fillStyle = wash;
      ctx.beginPath();
      ctx.moveTo(0, h * 0.42);
      ctx.quadraticCurveTo(w * 0.25, h * 0.14, w * 0.56, h * 0.36);
      ctx.quadraticCurveTo(w * 0.82, h * 0.22, w, h * 0.40);
      ctx.lineTo(w, h * 0.48);
      ctx.lineTo(0, h * 0.48);
      ctx.closePath();
      ctx.fill();

      // 一叶孤舟与钓翁（核心锚点）
      ctx.fillStyle = '#252624';
      ctx.beginPath();
      ctx.moveTo(w * 0.28, h * 0.72);
      ctx.quadraticCurveTo(w * 0.46, h * 0.77, w * 0.64, h * 0.71);
      ctx.quadraticCurveTo(w * 0.46, h * 0.73, w * 0.28, h * 0.72);
      ctx.fill();
      // 蓑笠钓翁
      ctx.beginPath();
      ctx.arc(w * 0.45, h * 0.68, 16, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = '#2A2C2A';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(w * 0.47, h * 0.69);
      ctx.lineTo(w * 0.68, h * 0.62);
      ctx.stroke();

      // 轻波水痕与朱红闲章
      ctx.strokeStyle = 'rgba(55, 60, 58, 0.22)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 8; i++) {
        ctx.beginPath();
        ctx.moveTo(w * 0.18 + i * 24, h * 0.78 + i * 11);
        ctx.lineTo(w * 0.56 + i * 20, h * 0.78 + i * 11);
        ctx.stroke();
      }
      ctx.fillStyle = '#A63429';
      ctx.fillRect(58, 66, 26, 52);
      addSubtleGrain(ctx, w, h, 0.07);
      return { canvas: c, width: w, height: h };
    }

    case 'jun-yuhuchun-vase': {
      const w = 620, h = 880;
      const [c, ctx] = createCanvas(w, h);
      const contour = makeSymmetricProfile([
        [0.19, 0.05],
        [0.12, 0.14],
        [0.11, 0.28],
        [0.24, 0.44],
        [0.37, 0.62],
        [0.35, 0.78],
        [0.22, 0.90],
        [0.24, 0.96],
      ]);
      ctx.save();
      traceContour(ctx, contour, w, h);
      ctx.clip();
      const base = ctx.createLinearGradient(0, 0, w, h);
      base.addColorStop(0, '#CFE2EB');
      base.addColorStop(0.45, '#9BC1D4');
      base.addColorStop(1, '#5F849E');
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);

      // 钧窑自然窑变玫瑰紫红斑霞
      const splash = (x: number, y: number, r: number, col1: string, col2: string) => {
        const g = ctx.createRadialGradient(x, y, 8, x, y, r);
        g.addColorStop(0, col1);
        g.addColorStop(0.6, col2);
        g.addColorStop(1, 'rgba(130,60,110,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      };
      splash(w * 0.36, h * 0.62, 165, 'rgba(148, 42, 86, 0.82)', 'rgba(122, 62, 128, 0.45)');
      splash(w * 0.64, h * 0.56, 135, 'rgba(166, 52, 92, 0.72)', 'rgba(110, 74, 148, 0.38)');
      splash(w * 0.52, h * 0.24, 88, 'rgba(138, 48, 96, 0.55)', 'rgba(105, 86, 148, 0.22)');
      addPorcelainGlazeSheen(ctx, w, h, 'rgba(255,255,255,0.40)');
      ctx.restore();
      return { canvas: c, width: w, height: h, contourPolygon: contour };
    }

    case 'starry-swirl-oil': {
      const w = 720, h = 880;
      const [c, ctx] = createCanvas(w, h);
      const night = ctx.createLinearGradient(0, 0, 0, h);
      night.addColorStop(0, '#13264B');
      night.addColorStop(0.55, '#1D4178');
      night.addColorStop(1, '#0F1B33');
      ctx.fillStyle = night;
      ctx.fillRect(0, 0, w, h);

      // 厚涂星云漩涡笔触
      const swirl = (cx: number, cy: number, maxR: number, col: string) => {
        ctx.strokeStyle = col;
        ctx.lineWidth = 10;
        ctx.lineCap = 'round';
        for (let r = 24; r < maxR; r += 22) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0.2, Math.PI * 1.65);
          ctx.stroke();
        }
      };
      swirl(w * 0.36, h * 0.34, 155, 'rgba(112, 178, 228, 0.55)');
      swirl(w * 0.68, h * 0.42, 120, 'rgba(155, 208, 238, 0.48)');

      // 金色弦月与星光环
      const stars: [number, number, number][] = [
        [w * 0.78, h * 0.18, 62],
        [w * 0.22, h * 0.16, 36],
        [w * 0.52, h * 0.22, 42],
        [w * 0.24, h * 0.54, 34],
      ];
      for (const [sx, sy, sr] of stars) {
        const g = ctx.createRadialGradient(sx, sy, 4, sx, sy, sr);
        g.addColorStop(0, '#FFF2A6');
        g.addColorStop(0.45, '#E9B949');
        g.addColorStop(1, 'rgba(233,185,73,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }

      // 前景深暗柏树剪影
      ctx.fillStyle = '#0D1917';
      ctx.beginPath();
      ctx.moveTo(w * 0.12, h);
      ctx.bezierCurveTo(w * 0.08, h * 0.68, w * 0.22, h * 0.52, w * 0.19, h * 0.30);
      ctx.bezierCurveTo(w * 0.27, h * 0.52, w * 0.32, h * 0.72, w * 0.29, h);
      ctx.closePath();
      ctx.fill();
      addSubtleGrain(ctx, w, h, 0.08);
      return { canvas: c, width: w, height: h };
    }

    case 'longquan-phoenix-zun':
    default: {
      const w = 640, h = 900;
      const [c, ctx] = createCanvas(w, h);
      const contour = makeSymmetricProfile([
        [0.24, 0.04],
        [0.24, 0.09],
        [0.15, 0.14],
        [0.28, 0.22], // 凤耳外翼
        [0.26, 0.36],
        [0.16, 0.40],
        [0.32, 0.50],
        [0.34, 0.72],
        [0.27, 0.88],
        [0.29, 0.96],
      ]);
      ctx.save();
      traceContour(ctx, contour, w, h);
      ctx.clip();
      const grad = ctx.createLinearGradient(w * 0.12, 0, w * 0.88, 0);
      grad.addColorStop(0, '#638C81');
      grad.addColorStop(0.32, '#B6DDD0');
      grad.addColorStop(0.66, '#87B5A7');
      grad.addColorStop(1, '#4B6F65');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // 弦纹与剔刻凤羽暗纹
      ctx.strokeStyle = 'rgba(232, 248, 242, 0.52)';
      ctx.lineWidth = 4;
      for (const yRatio of [0.14, 0.42, 0.48, 0.86]) {
        ctx.beginPath();
        ctx.moveTo(w * 0.14, h * yRatio);
        ctx.lineTo(w * 0.86, h * yRatio);
        ctx.stroke();
      }
      // 腹部暗刻浮雕莲瓣
      for (let x = w * 0.22; x <= w * 0.78; x += 48) {
        ctx.beginPath();
        ctx.moveTo(x - 20, h * 0.86);
        ctx.quadraticCurveTo(x, h * 0.56, x + 20, h * 0.86);
        ctx.strokeStyle = 'rgba(58, 92, 83, 0.35)';
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      addPorcelainGlazeSheen(ctx, w, h, 'rgba(255,255,255,0.36)');
      ctx.restore();
      return { canvas: c, width: w, height: h, contourPolygon: contour };
    }
  }
}

/**
 * 四款案台材质程序化高质感背景纹理生成（含古宣素案、紫檀木案、玄武岩石、天青丝绒）
 */
export function generateTableCanvas(materialId: TableMaterialId, width = 540, height = 960): HTMLCanvasElement {
  const preset = getTablePreset(materialId);
  const [canvas, ctx] = createCanvas(width, height);

  ctx.fillStyle = preset.baseColor;
  ctx.fillRect(0, 0, width, height);

  if (materialId === 'xuanpaper') {
    // 温润宣纸纤维微噪点纹理（呼应图 2 / 3 / 4 清雅博物馆素案）
    for (let i = 0; i < 2400; i++) {
      const x = (((i * 757) % 1009) / 1009) * width;
      const y = (((i * 491) % 1013) / 1013) * height;
      const len = 2 + (i % 5);
      ctx.fillStyle = i % 3 === 0 ? 'rgba(175, 160, 132, 0.09)' : 'rgba(255, 253, 245, 0.25)';
      ctx.fillRect(x, y, len, 1.5);
    }

    // 淡雅宣纸四边柔和晕染
    const edgeGrad = ctx.createRadialGradient(
      width * 0.5,
      height * 0.48,
      Math.min(width, height) * 0.2,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    edgeGrad.addColorStop(0, 'rgba(255, 253, 246, 0.25)');
    edgeGrad.addColorStop(1, 'rgba(216, 206, 184, 0.35)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, width, height);

    // 素雅青花四角折枝花影点缀
    const corners: [number, number][] = [
      [width - 26, 26],
      [26, height - 26],
      [width - 26, height - 26],
    ];
    for (const [cx, cy] of corners) {
      drawFloralMedallion(ctx, cx, cy, 48, 8, 'rgba(116, 138, 164, 0.24)', 'rgba(154, 174, 198, 0.14)');
    }

    // 纤细雅笺内框
    ctx.strokeStyle = 'rgba(164, 152, 130, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(10, 10, width - 20, height - 20);
    return canvas;
  }

  if (materialId === 'rosewood') {
    // 细腻直纹紫檀木纹
    for (let x = 0; x < width; x += 6) {
      const wave = Math.sin(x * 0.045) * 0.5 + 0.5;
      ctx.fillStyle = `rgba(74, 46, 34, ${0.08 + wave * 0.12})`;
      ctx.fillRect(x, 0, 3, height);
    }
    ctx.strokeStyle = 'rgba(18, 10, 7, 0.22)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 42; i++) {
      const bx = (i / 42) * width;
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.bezierCurveTo(bx + 12, height * 0.33, bx - 10, height * 0.66, bx + 4, height);
      ctx.stroke();
    }
  } else if (materialId === 'basalt') {
    // 细颗粒哑光玄武岩石纹
    for (let i = 0; i < 2400; i++) {
      const x = ((i * 787) % 1009) / 1009 * width;
      const y = ((i * 541) % 1013) / 1013 * height;
      const r = 1 + (i % 3);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.12)';
      ctx.fillRect(x, y, r, r);
    }
  } else {
    // 深青色吸光丝绒微噪点
    for (let i = 0; i < 2000; i++) {
      const x = ((i * 613) % 997) / 997 * width;
      const y = ((i * 389) % 991) / 991 * height;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(120, 195, 198, 0.04)' : 'rgba(4, 12, 14, 0.10)';
      ctx.fillRect(x, y, 2, 2);
    }
  }

  // 四周柔光暗角，聚焦台面中心
  const vignette = ctx.createRadialGradient(
    width * 0.5,
    height * 0.48,
    Math.min(width, height) * 0.15,
    width * 0.5,
    height * 0.5,
    Math.max(width, height) * 0.72
  );
  vignette.addColorStop(0, 'rgba(255, 245, 225, 0.06)');
  vignette.addColorStop(0.65, 'rgba(0, 0, 0, 0.08)');
  vignette.addColorStop(1, preset.vignetteColor);
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);

  // 雅致案台细金内框线
  ctx.strokeStyle = 'rgba(230, 194, 122, 0.12)';
  ctx.lineWidth = 1;
  ctx.strokeRect(14, 14, width - 28, height - 28);

  return canvas;
}

function loadHtmlImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = url;
  });
}

function imageToCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const [canvas, ctx] = createCanvas(img.naturalWidth || img.width, img.naturalHeight || img.height);
  ctx.drawImage(img, 0, 0);
  return canvas;
}

/**
 * 统一加载桌面材质纹理（支持外部导入表贴图热覆盖，失败时回落程序化纹理）
 */
export async function loadTableTextureSource(materialId: TableMaterialId): Promise<HTMLCanvasElement> {
  const overrides = getImportedTableOverrides();
  const url = overrides[materialId];
  if (url) {
    try {
      const img = await loadHtmlImage(url);
      return imageToCanvas(img);
    } catch {
      // Fallback to procedural table texture
    }
  }
  return generateTableCanvas(materialId, 512, 512);
}

/**
 * 统一加载任意关卡（内置程序化 / 外部导入图片 / UGC Blob）为 Canvas 与可选异形轮廓
 */
export async function loadLevelArtwork(level: LevelDefinition): Promise<ProceduralArtOutput> {
  if (level.source.type === 'procedural') {
    return generateProceduralArtwork(level.source.generatorKey);
  }
  if (level.source.type === 'image') {
    const img = await loadHtmlImage(level.source.imageUrl);
    const canvas = imageToCanvas(img);
    const contour =
      level.source.contourPolygon ?? (level.is25D ? extractContourFromSource(canvas) ?? undefined : undefined);
    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
      contourPolygon: contour,
    };
  }
  // UGC Blob
  const blobUrl = URL.createObjectURL(level.source.imageBlob);
  try {
    const img = await loadHtmlImage(blobUrl);
    const canvas = imageToCanvas(img);
    return {
      canvas,
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}
