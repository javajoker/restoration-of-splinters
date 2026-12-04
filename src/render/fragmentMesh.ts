import earcut from 'earcut';
import { Container, Graphics, Mesh, MeshGeometry, type Texture } from 'pixi.js';
import type { CompositeGroup } from '../core/gameplay/compositeGroup';
import type { FragmentData, Segment } from '../core/geometry/types';

export interface GroupVisual {
  groupId: number;
  root: Container;
  shadowGfx: Graphics;
  bevelGfx: Graphics;
  mesh: Mesh<MeshGeometry>;
  seamGfx: Graphics;
  haloGfx: Graphics;
  isSelected: boolean;
  liftScale: number;
}

/**
 * 将一组碎片多边形合批三角化为单一 MeshGeometry（所有碎片共享同一张基础展品 Texture，UV 精确映射到原图）
 * 大幅降低 Draw Call（单复合体仅 1 个 Mesh，且 PixiJS 共享 Texture 自动合批，全场 Draw Call <= 10）
 */
export function buildBatchedFragmentsGeometry(
  fragments: readonly FragmentData[],
  displayWidth: number,
  displayHeight: number
): MeshGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  let vertexOffset = 0;
  for (const frag of fragments) {
    const poly = frag.polygon;
    if (poly.length < 3) continue;
    const [cx, cy] = frag.centroid;
    const flatCoords: number[] = [];
    for (const [x, y] of poly) {
      flatCoords.push(x, y);
      // 极微小 0.35px 外扩消除 WebGL 拼接多边形间的亚像素锯齿细缝
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy) || 1;
      const px = x + (dx / d) * 0.35;
      const py = y + (dy / d) * 0.35;
      positions.push(px, py);
      uvs.push(
        Math.max(0, Math.min(1, px / displayWidth)),
        Math.max(0, Math.min(1, py / displayHeight))
      );
    }

    const triIndices = earcut(flatCoords);
    for (let i = 0; i < triIndices.length; i++) {
      indices.push(triIndices[i] + vertexOffset);
    }
    vertexOffset += poly.length;
  }

  return new MeshGeometry({
    positions: new Float32Array(positions),
    uvs: new Float32Array(uvs),
    indices: new Uint32Array(indices),
  });
}

/**
 * 绘制碎片（组）的柔和浮空投影
 */
export function redrawGroupShadow(
  gfx: Graphics,
  fragments: readonly FragmentData[],
  selected: boolean
): void {
  gfx.clear();
  const ox = selected ? 6 : 2.5;
  const oy = selected ? 14 : 4.5;
  const alpha = selected ? 0.36 : 0.24;

  for (const frag of fragments) {
    if (frag.polygon.length < 3) continue;
    gfx.poly(
      frag.polygon.flatMap(([x, y]) => [x + ox, y + oy]),
      true
    );
    gfx.fill({ color: 0x050403, alpha });
  }
}

function isEdgeSealed(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  sealedSegments: readonly Segment[]
): boolean {
  if (sealedSegments.length === 0) return false;
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  for (const s of sealedSegments) {
    const dx = s.bx - s.ax;
    const dy = s.by - s.ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1) continue;
    const t = ((mx - s.ax) * dx + (my - s.ay) * dy) / lenSq;
    if (t < -0.08 || t > 1.08) continue;
    const px = s.ax + t * dx;
    const py = s.ay + t * dy;
    if (Math.hypot(mx - px, my - py) <= 2.4) {
      return true;
    }
  }
  return false;
}

/**
 * 2.5D 瓷片厚度截面层与外边界釉面微高光/暗边绘制（自动跳过已融合内部接缝，确保已拼合区域平整无裂纹）
 */
export function redrawGroupBevel(
  gfx: Graphics,
  fragments: readonly FragmentData[],
  is25D: boolean,
  sealedSegments: readonly Segment[] = []
): void {
  gfx.clear();
  for (const frag of fragments) {
    const poly = frag.polygon;
    if (poly.length < 3) continue;

    if (is25D) {
      // 1. 右下偏移绘制浅暖灰瓷胎断裂厚度底托（位于 Mesh 之下，仅在外轮廓边显现立体厚度）
      gfx.poly(
        poly.flatMap(([x, y]) => [x + 3.0, y + 3.4]),
        true
      );
      gfx.fill({ color: 0xd9cfc1, alpha: 0.9 });
    }

    // 2. 仅沿未融合的外暴露边缘绘制 45° 左上釉面高光与右下微暗边
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      if (isEdgeSealed(x1, y1, x2, y2, sealedSegments)) continue;

      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const nx = dy / len;
      const ny = -dx / len;
      const light = nx * -0.707 + ny * -0.707;

      gfx.moveTo(x1, y1);
      gfx.lineTo(x2, y2);
      if (light > 0.1) {
        gfx.stroke({
          color: 0xfff8ea,
          width: is25D ? 1.7 : 0.9,
          alpha: (is25D ? 0.38 : 0.18) * light,
        });
      } else {
        gfx.stroke({
          color: 0x161210,
          width: is25D ? 1.5 : 0.9,
          alpha: (is25D ? 0.3 : 0.16) * Math.abs(light),
        });
      }
    }
  }
}

/**
 * 创建复合刚体组的完整 PixiJS 视觉对象
 */
export function createGroupVisual(
  group: CompositeGroup,
  fragments: readonly FragmentData[],
  texture: Texture,
  displayWidth: number,
  displayHeight: number,
  is25D: boolean,
  sealedSegments: readonly Segment[] = []
): GroupVisual {
  const root = new Container();
  root.zIndex = group.zIndex;

  const shadowGfx = new Graphics();
  const bevelGfx = new Graphics();
  const geometry = buildBatchedFragmentsGeometry(fragments, displayWidth, displayHeight);
  const mesh = new Mesh({ geometry, texture });
  const seamGfx = new Graphics();
  const haloGfx = new Graphics();

  redrawGroupShadow(shadowGfx, fragments, false);
  redrawGroupBevel(bevelGfx, fragments, is25D, sealedSegments);

  root.addChild(shadowGfx, bevelGfx, mesh, seamGfx, haloGfx);

  const visual: GroupVisual = {
    groupId: group.groupId,
    root,
    shadowGfx,
    bevelGfx,
    mesh,
    seamGfx,
    haloGfx,
    isSelected: false,
    liftScale: 1,
  };
  syncGroupVisualTransform(visual, group);
  return visual;
}

/**
 * 同步复合刚体组的世界变换（围绕局部质心做选中 1.05x 浮起缩放，不破坏拼合坐标）
 */
export function syncGroupVisualTransform(visual: GroupVisual, group: CompositeGroup): void {
  const [cx, cy] = group.localCentroid;
  const s = visual.liftScale;
  const cos = Math.cos(group.rotationRad);
  const sin = Math.sin(group.rotationRad);

  // 将 pivot 设在 localCentroid，使 1.05x 浮起缩放围绕碎片组几何中心展开
  visual.root.pivot.set(cx, cy);
  visual.root.position.set(
    cx * cos - cy * sin + group.tx,
    cx * sin + cy * cos + group.ty
  );
  visual.root.rotation = group.rotationRad;
  visual.root.scale.set(s);
  visual.root.zIndex = group.zIndex;
}

/**
 * 绘制复合体内部已融合接缝的永久金缮工艺裂纹（暗金底槽 + 暖金流线 + 局部金属点光）
 */
export function redrawGroupKintsugiSeams(
  gfx: Graphics,
  seams: readonly Segment[],
  enabled: boolean
): void {
  gfx.clear();
  if (!enabled || seams.length === 0) return;

  // 底层深金凹槽阴影
  for (const s of seams) {
    gfx.moveTo(s.ax, s.ay).lineTo(s.bx, s.by);
  }
  gfx.stroke({ color: 0x5c3e12, width: 4.0, alpha: 0.78, cap: 'round', join: 'round' });

  // 中层暖金主体
  for (const s of seams) {
    gfx.moveTo(s.ax, s.ay).lineTo(s.bx, s.by);
  }
  gfx.stroke({ color: 0xe6be68, width: 2.3, alpha: 0.96, cap: 'round', join: 'round' });

  // 顶层细亮高光丝
  for (const s of seams) {
    gfx.moveTo(s.ax, s.ay).lineTo(s.bx, s.by);
  }
  gfx.stroke({ color: 0xfff3c8, width: 0.9, alpha: 0.82, cap: 'round', join: 'round' });
}
