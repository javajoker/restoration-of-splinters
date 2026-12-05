import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

describe('M10: WeChat Mini-Program Core Bundle, 20-Bundled Baseline, Splash Art & 20-Level ZIP Pack Integration', () => {
  it('loads CJS core-bundle.js, syncs 20 -> 500 levels incrementally across 24 ZIP packs with 0-byte re-sync, and keeps main package < 2MB', () => {
    const root = process.cwd();
    const coreBundle = require(path.join(root, 'miniprogram/lib/core-bundle.js'));
    const bundledPack = require(path.join(root, 'miniprogram/data/bundled-pack.js'));

    expect(bundledPack.packId).toBe('pack-001-020');
    expect(bundledPack.levels).toHaveLength(20);
    expect(bundledPack.levels[0].bundled).toBe(true);
    expect(bundledPack.levels[0].imageUrl.startsWith('assets/bundled/levels/')).toBe(true);

    // 验证开机手绘画面已正确打包（零 SVG）
    expect(fs.existsSync(path.join(root, 'public/assets/ui/splash-bg.webp'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'miniprogram/assets/ui/splash-bg.webp'))).toBe(true);

    // 验证 project.config.json 显式包含 assets/ 且关闭无依赖文件过滤，防止真机调试/上传丢弃动态引用的图片资源
    const wxCfg = JSON.parse(fs.readFileSync(path.join(root, 'miniprogram/project.config.json'), 'utf8'));
    expect(wxCfg.setting.ignoreUploadUnusedFiles).toBe(false);
    expect(wxCfg.setting.ignoreDevUnusedFiles).toBe(false);
    expect(wxCfg.packOptions.include.some((item) => item.value === 'assets')).toBe(true);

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

    // 验证真实生成的 public/cdn/catalog.index.json 含 25 个分包（1 个内置 20 关 + 24 个 20 关远程 ZIP 增量包）
    const indexPath = path.join(root, 'public/cdn/catalog.index.json');
    const remoteIndex = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    expect(remoteIndex.totalLevels).toBe(500);
    expect(remoteIndex.bundledCount).toBe(20);
    expect(remoteIndex.packs).toHaveLength(25);

    const remotePacks = remoteIndex.packs.filter((p) => !p.bundled);
    expect(remotePacks).toHaveLength(24);
    for (const rp of remotePacks) {
      expect(rp.bundleUrl).toMatch(/^bundles\/pack-\d{3}-\d{3}\.v.+\.zip$/);
      expect(rp.bundleSha256).toHaveLength(16);
      expect(rp.bundleSizeBytes).toBeGreaterThan(10000);
    }

    // 验证本地生成的 ZIP 压缩包结构完整（同时包含主图与 thumb 缩略图，可真正离线解压游玩）
    const sampleZipPath = path.join(root, 'cdn-dist', remotePacks[0].bundleUrl);
    if (fs.existsSync(sampleZipPath)) {
      const listing = execFileSync('unzip', ['-Z1', sampleZipPath], { encoding: 'utf8' });
      expect(listing).toContain('museum-021__v1.1.0.webp');
      expect(listing).toContain('museum-021__v1.1.0.thumb.webp');
      expect(listing).toContain('pack-021-040.manifest.json');
      execFileSync('unzip', ['-t', '-q', sampleZipPath]);
    }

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
    expect(plan.packsToDownload).toHaveLength(24);
    expect(plan.packsToDownload[0].packId).toBe('pack-021-040');
    expect(plan.packsToDownload[23].packId).toBe('pack-481-500');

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
