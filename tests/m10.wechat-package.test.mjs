import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

describe('M10: WeChat Mini-Program Core Bundle, 20-Bundled Baseline & 500-Level CDN Pack Integration', () => {
  it('loads CJS core-bundle.js, syncs 20 -> 500 levels incrementally with 0-byte re-sync, and keeps main package < 2MB', () => {
    const root = process.cwd();
    const coreBundle = require(path.join(root, 'miniprogram/lib/core-bundle.js'));
    const bundledPack = require(path.join(root, 'miniprogram/data/bundled-pack.js'));

    expect(bundledPack.packId).toBe('pack-001-020');
    expect(bundledPack.levels).toHaveLength(20);
    expect(bundledPack.levels[0].bundled).toBe(true);
    expect(bundledPack.levels[0].imageUrl.startsWith('assets/bundled/levels/')).toBe(true);

    // 验证 core-bundle.js 在 CommonJS 环境下可正常执行有机锯齿碎裂与复合体管理
    const shatter = coreBundle.generateVoronoiShatter({
      width: 240,
      height: 240,
      fragmentCount: 10,
      seed: 12345,
    });
    const mgr = new coreBundle.CompositeManager(shatter, 15);
    expect(mgr.totalFragmentCount).toBe(10);
    expect(mgr.groupCount).toBe(10);

    // 验证真实生成的 public/cdn/catalog.index.json 增量拉取后 5 组远程分包（跳过已内置的 pack-001-020）
    const indexPath = path.join(root, 'public/cdn/catalog.index.json');
    const remoteIndex = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    expect(remoteIndex.totalLevels).toBe(500);
    expect(remoteIndex.bundledCount).toBe(20);

    const baselineState = {
      catalogVersion: '1.0.0',
      installedPacks: {
        [bundledPack.packId]: {
          version: bundledPack.version,
          sha256: bundledPack.sha256,
          levels: bundledPack.levels,
        },
      },
      updatedAt: Date.now(),
    };

    const plan = coreBundle.computeIncrementalSyncPlan(baselineState, remoteIndex);
    expect(plan.upToDate).toBe(false);
    expect(plan.packsToDownload.map((p) => p.packId)).toEqual([
      'pack-021-100',
      'pack-101-200',
      'pack-201-300',
      'pack-301-400',
      'pack-401-500',
    ]);

    const downloaded = plan.packsToDownload.map((meta) =>
      JSON.parse(fs.readFileSync(path.join(root, 'public/cdn', meta.url), 'utf8'))
    );
    const applied = coreBundle.applyIncrementalPacks(baselineState, remoteIndex, downloaded, plan);
    expect(applied.allLevels).toHaveLength(500);
    expect(applied.allLevels[0].order).toBe(1);
    expect(applied.allLevels[499].order).toBe(500);

    // 二次同步应完全跳过（0 字节）
    const secondPlan = coreBundle.computeIncrementalSyncPlan(applied.nextState, remoteIndex);
    expect(secondPlan.upToDate).toBe(true);
    expect(secondPlan.totalDownloadBytes).toBe(0);

    // 验证所有案台预设包含合法的 CSS 颜色字符串（避免 CanvasGradient addColorStop 报非法颜色）
    for (const preset of coreBundle.TABLE_PRESET_LIST) {
      expect(preset.baseColor).toMatch(/^#[0-9a-fA-F]{6}$/);
      expect(preset.vignetteColor).toMatch(/^#[0-9a-fA-F]{6}$/);
    }

    // 验证 miniprogram 主包总大小严格小于微信 2.00 MB 上限
    const calcSize = (dir) => {
      let sum = 0;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) sum += calcSize(full);
        else if (!entry.name.endsWith('.md')) sum += fs.statSync(full).size;
      }
      return sum;
    };
    const miniBytes = calcSize(path.join(root, 'miniprogram'));
    expect(miniBytes).toBeLessThan(2 * 1024 * 1024);
  });
});
