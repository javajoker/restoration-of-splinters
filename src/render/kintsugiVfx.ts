import { Container, Graphics } from 'pixi.js';
import type { Segment } from '../core/geometry/types';

interface GoldParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: number;
}

interface SeamSweep {
  segments: Segment[];
  elapsed: number;
  duration: number;
}

interface DustRing {
  x: number;
  y: number;
  elapsed: number;
  duration: number;
  maxRadius: number;
}

/**
 * 在复合刚体组局部 seamGfx 上重绘拼合过程中的纤细裂纹线型（参考图 3）
 * - 默认模式（useGold = false）：极细雅致古瓷灰细线（0.95px），既清晰展现已拼碎片结构又不突兀
 * - 金缮金线模式（useGold = true）：纤细暖金丝线（1.15px）
 * - 通关完成时由 LevelController 消融隐藏并切换无裂纹完整原图（参考图 4）
 */
export function redrawKintsugiSeams(
  gfx: Graphics,
  segments: readonly Segment[],
  useGold: boolean,
  shimmerBoost = 0
): void {
  gfx.clear();
  if (segments.length === 0) return;

  if (shimmerBoost > 0.05) {
    // 通关瞬态流金辉光
    for (const s of segments) {
      gfx.moveTo(s.ax, s.ay);
      gfx.lineTo(s.bx, s.by);
    }
    gfx.stroke({
      color: 0xffe8a3,
      width: 2.2 + shimmerBoost * 1.4,
      alpha: Math.min(0.95, 0.35 + shimmerBoost * 0.6),
      cap: 'round',
      join: 'round',
    });
    return;
  }

  if (useGold) {
    for (const s of segments) {
      gfx.moveTo(s.ax, s.ay);
      gfx.lineTo(s.bx, s.by);
    }
    gfx.stroke({ color: 0x8b6724, width: 1.8, alpha: 0.48, cap: 'round', join: 'round' });

    for (const s of segments) {
      gfx.moveTo(s.ax, s.ay);
      gfx.lineTo(s.bx, s.by);
    }
    gfx.stroke({ color: 0xe2ba66, width: 1.05, alpha: 0.9, cap: 'round', join: 'round' });
    return;
  }

  // 图 3 风格：纤细、克制的古瓷拼合细线（~0.95px），拼接完成后彻底消融为无瑕原图
  for (const s of segments) {
    gfx.moveTo(s.ax, s.ay);
    gfx.lineTo(s.bx, s.by);
  }
  gfx.stroke({
    color: 0x4b5664,
    width: 0.95,
    alpha: 0.62,
    cap: 'round',
    join: 'round',
  });
}

/**
 * 实时动效系统：撞击烟尘波纹、接缝流金扫光、金粉迸发粒子与通关光晕
 */
export class KintsugiVfxSystem {
  readonly container = new Container();
  private readonly gfx = new Graphics();
  private particles: GoldParticle[] = [];
  private sweeps: SeamSweep[] = [];
  private dustRings: DustRing[] = [];

  constructor() {
    this.container.addChild(this.gfx);
  }

  emitImpactBurst(cx: number, cy: number, radius: number): void {
    this.dustRings.push({
      x: cx,
      y: cy,
      elapsed: 0,
      duration: 0.48,
      maxRadius: Math.max(80, radius * 0.95),
    });

    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.2;
      const spd = 90 + Math.random() * 210;
      this.particles.push({
        x: cx + Math.cos(ang) * 14,
        y: cy + Math.sin(ang) * 14,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        maxLife: 0.35 + Math.random() * 0.35,
        size: 2 + Math.random() * 2.8,
        color: i % 3 === 0 ? 0xf3e5ce : 0xcab89d,
      });
    }
  }

  emitKintsugiSnap(worldSegments: readonly Segment[]): void {
    if (worldSegments.length === 0) return;
    this.sweeps.push({
      segments: [...worldSegments],
      elapsed: 0,
      duration: 0.36,
    });

    for (const s of worldSegments) {
      const count = Math.max(4, Math.min(10, Math.round(Math.hypot(s.bx - s.ax, s.by - s.ay) / 14)));
      for (let i = 0; i < count; i++) {
        const t = Math.random();
        const x = s.ax + (s.bx - s.ax) * t;
        const y = s.ay + (s.by - s.ay) * t;
        const ang = Math.random() * Math.PI * 2;
        const spd = 35 + Math.random() * 85;
        this.particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 15,
          life: 0,
          maxLife: 0.42 + Math.random() * 0.32,
          size: 1.8 + Math.random() * 2.2,
          color: i % 2 === 0 ? 0xfff2be : 0xe6be68,
        });
      }
    }
  }

  emitVictoryCelebration(cx: number, cy: number, radius: number): void {
    this.dustRings.push({
      x: cx,
      y: cy,
      elapsed: 0,
      duration: 0.9,
      maxRadius: Math.max(140, radius * 1.15),
    });

    for (let i = 0; i < 42; i++) {
      const ang = (i / 42) * Math.PI * 2 + Math.random() * 0.15;
      const spd = 55 + Math.random() * 145;
      this.particles.push({
        x: cx + Math.cos(ang) * (radius * 0.35),
        y: cy + Math.sin(ang) * (radius * 0.35),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 24,
        life: 0,
        maxLife: 0.8 + Math.random() * 0.6,
        size: 2.2 + Math.random() * 2.8,
        color: i % 3 === 0 ? 0xfff8d9 : 0xebc26b,
      });
    }
  }

  clear(): void {
    this.particles = [];
    this.sweeps = [];
    this.dustRings = [];
    this.gfx.clear();
  }

  update(dtSec: number): void {
    const dt = Math.min(dtSec, 0.05);
    this.gfx.clear();

    // 1. 烟尘/金光扩散波纹环
    for (let i = this.dustRings.length - 1; i >= 0; i--) {
      const ring = this.dustRings[i];
      ring.elapsed += dt;
      if (ring.elapsed >= ring.duration) {
        this.dustRings.splice(i, 1);
        continue;
      }
      const p = ring.elapsed / ring.duration;
      const ease = 1 - Math.pow(1 - p, 3);
      const r = 18 + ring.maxRadius * ease;
      const alpha = (1 - p) * 0.42;
      this.gfx.circle(ring.x, ring.y, r);
      this.gfx.stroke({ color: 0xf4dca0, width: 3.5 * (1 - p) + 1, alpha });
    }

    // 2. 金缮缝合瞬间的高速流金光扫
    for (let i = this.sweeps.length - 1; i >= 0; i--) {
      const sw = this.sweeps[i];
      sw.elapsed += dt;
      if (sw.elapsed >= sw.duration) {
        this.sweeps.splice(i, 1);
        continue;
      }
      const p = sw.elapsed / sw.duration;
      const fade = 1 - p;
      const expand = Math.min(1, p * 1.45);
      for (const s of sw.segments) {
        const mx = (s.ax + s.bx) * 0.5;
        const my = (s.ay + s.by) * 0.5;
        const p1x = mx + (s.ax - mx) * expand;
        const p1y = my + (s.ay - my) * expand;
        const p2x = mx + (s.bx - mx) * expand;
        const p2y = my + (s.by - my) * expand;

        this.gfx.moveTo(p1x, p1y);
        this.gfx.lineTo(p2x, p2y);
        this.gfx.stroke({ color: 0xffe79b, width: 10 * fade + 2, alpha: fade * 0.38, cap: 'round' });

        this.gfx.moveTo(p1x, p1y);
        this.gfx.lineTo(p2x, p2y);
        this.gfx.stroke({ color: 0xffffff, width: 3 * fade + 1, alpha: fade * 0.95, cap: 'round' });
      }
    }

    // 3. 金粉与微尘粒子
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      const alpha = 1 - pt.life / pt.maxLife;
      this.gfx.circle(pt.x, pt.y, pt.size * (0.5 + 0.5 * alpha));
      this.gfx.fill({ color: pt.color, alpha: alpha * 0.9 });
    }
  }
}
