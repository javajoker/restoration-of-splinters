import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);

function findFilesByExt(dir, ext) {
  const found = [];
  if (!fs.existsSync(dir)) return found;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...findFilesByExt(full, ext));
    else if (entry.name.toLowerCase().endsWith(ext)) found.push(full);
  }
  return found;
}

describe('M10: WeChat Mini-Program Core Bundle, 20-Bundled Baseline, Splash Art & Zero-WebP PNG/JPG ZIP Integration', () => {
  it('loads CJS core-bundle.js, uses zero WebP in miniprogram & CDN ZIPs, syncs 20 -> 500 levels with 0-byte re-sync, and keeps main package < 2MB', () => {
    const root = process.cwd();
    const coreBundle = require(path.join(root, 'miniprogram/lib/core-bundle.js'));
    const bundledPack = require(path.join(root, 'miniprogram/data/bundled-pack.js'));

    expect(bundledPack.packId).toBe('pack-001-020');
    expect(bundledPack.levels).toHaveLength(20);
    expect(bundledPack.levels[0].bundled).toBe(true);
    expect(bundledPack.levels[0].imageUrl).toMatch(/^assets\/bundled\/levels\/.+\.(png|jpg)$/);
    expect(bundledPack.levels[0].thumbUrl).toMatch(/^assets\/bundled\/levels\/.+\.thumb\.(png|jpg)$/);

    // 验证开机手绘画面与应用 Logo / Web Favicon / Manifest 均已正确生成（零 SVG）
    expect(fs.existsSync(path.join(root, 'public/assets/ui/splash-bg.webp'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'miniprogram/assets/ui/splash-bg.jpg'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'miniprogram/assets/ui/logo.png'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/favicon.ico'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/favicon-32x32.png'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/apple-touch-icon.png'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/icons/icon-192.png'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/icons/logo-512.png'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'public/manifest.webmanifest'))).toBe(true);

    // 严格校验 miniprogram/ 与 cdn-dist/ 中均无任何 .webp 文件（避免微信真机打包忽略或离线解码兼容问题）
    expect(findFilesByExt(path.join(root, 'miniprogram'), '.webp')).toEqual([]);
    if (fs.existsSync(path.join(root, 'cdn-dist'))) {
      expect(findFilesByExt(path.join(root, 'cdn-dist'), '.webp')).toEqual([]);
    }

    // 验证 project.config.json 显式包含 assets/ 且关闭无依赖文件过滤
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
    expect(remoteIndex.metaBundleUrl).toMatch(/^packs\/catalog-all\.v.+\.zip$/);
    expect(remoteIndex.metaBundleSha256).toHaveLength(16);

    const metaZipPath = path.join(root, 'public/cdn', remoteIndex.metaBundleUrl);
    expect(fs.existsSync(metaZipPath)).toBe(true);
    const metaListing = execFileSync('unzip', ['-Z1', metaZipPath], { encoding: 'utf8' });
    expect(metaListing).toContain('pack-021-040.v1.1.0.json');
    expect(metaListing).toContain('pack-481-500.v1.1.0.json');
    execFileSync('unzip', ['-t', '-q', metaZipPath]);

    const remotePacks = remoteIndex.packs.filter((p) => !p.bundled);
    expect(remotePacks).toHaveLength(24);
    for (const rp of remotePacks) {
      expect(rp.bundleUrl).toMatch(/^bundles\/pack-\d{3}-\d{3}\.v.+\.zip$/);
      expect(rp.bundleSha256).toHaveLength(16);
      expect(rp.bundleSizeBytes).toBeGreaterThan(10000);
    }

    // 验证本地生成的 ZIP 压缩包结构完整、零 .webp 且同时含主图与 thumb 缩略图
    const sampleZipPath = path.join(root, 'cdn-dist', remotePacks[0].bundleUrl);
    if (fs.existsSync(sampleZipPath)) {
      const listing = execFileSync('unzip', ['-Z1', sampleZipPath], { encoding: 'utf8' });
      expect(listing).not.toContain('.webp');
      expect(listing).toMatch(/museum-021__v1\.1\.0\.(png|jpg)/);
      expect(listing).toMatch(/museum-021__v1\.1\.0\.thumb\.(png|jpg)/);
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
    expect(applied.allLevels.every((l) => !l.imageUrl.endsWith('.webp') && !l.thumbUrl.endsWith('.webp'))).toBe(true);

    // 二次同步应完全跳过（0 字节）
    const secondPlan = coreBundle.computeIncrementalSyncPlan(applied.nextState, remoteIndex);
    expect(secondPlan.upToDate).toBe(true);
    expect(secondPlan.totalDownloadBytes).toBe(0);

    // 验证所有案台预设包含合法的 CSS 颜色字符串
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

  it('classifies all 500 levels into 6 chronological vertical epochs x 5 horizontal categories without anomalies', () => {
    const root = process.cwd();
    const taxonomy = require(path.join(root, 'miniprogram/utils/galleryTaxonomy.js'));
    const imported = JSON.parse(
      fs.readFileSync(path.join(root, 'src/config/importedLevels.generated.json'), 'utf8')
    );
    const levels = imported.levels;
    expect(levels).toHaveLength(500);

    const enriched = levels.map((lvl, idx) =>
      taxonomy.enrichArtifactForGallery({
        ...lvl,
        title: lvl.name,
        subtitle: lvl.era,
        orderText: String(lvl.order).padStart(3, '0'),
        unlocked: idx < 12,
      })
    );

    // 所有 500 关年份解析均合理且无油画错落到远古纪元
    for (const item of enriched) {
      expect(Number.isFinite(item.year)).toBe(true);
      expect(item.year).toBeGreaterThanOrEqual(-3500);
      expect(item.year).toBeLessThanOrEqual(2026);
      if (item.disciplineId === 'oil_painting') {
        expect(item.year).toBeGreaterThanOrEqual(1200);
      }
    }

    const catStats = taxonomy.buildCategoryStats(enriched);
    const allStat = catStats.find((c) => c.id === 'all');
    expect(allStat.totalCount).toBe(500);
    expect(allStat.clearedCount).toBe(12);
    const sumByCat = catStats
      .filter((c) => c.id !== 'all')
      .reduce((acc, c) => acc + c.totalCount, 0);
    expect(sumByCat).toBe(500);

    // 全景叙事时间轴覆盖全部 6 大历史纪元，且纪元总数合计 500 件
    const fullTimeline = taxonomy.buildNarrativeTimeline(enriched, { activeCategory: 'all' });
    expect(fullTimeline.sections).toHaveLength(6);
    expect(fullTimeline.sections[0].id).toBe('ancient');
    expect(fullTimeline.sections[5].id).toBe('modern');
    expect(fullTimeline.sections.reduce((acc, s) => acc + s.totalCount, 0)).toBe(500);

    // 同一纪元（如明代与文艺复兴）内同时存在多个横向品类轨道形成同代对话
    const mingSec = fullTimeline.sections.find((s) => s.id === 'ming_renaissance');
    expect(mingSec.lanes.length).toBeGreaterThanOrEqual(4);

    // 切换单一横向品类（如中华古瓷），每个纪元仅输出该品类单轨
    const cnTimeline = taxonomy.buildNarrativeTimeline(enriched, { activeCategory: 'cn_ceramic' });
    expect(cnTimeline.sections.length).toBeGreaterThanOrEqual(5);
    for (const sec of cnTimeline.sections) {
      expect(sec.lanes).toHaveLength(1);
      expect(sec.lanes[0].categoryId).toBe('cn_ceramic');
    }

    // 仅看已修复过滤精确匹配 12 件
    const clearedTimeline = taxonomy.buildNarrativeTimeline(enriched, {
      activeCategory: 'all',
      onlyCleared: true,
    });
    expect(clearedTimeline.filteredItems).toHaveLength(12);
    expect(clearedTimeline.sections.reduce((acc, s) => acc + s.totalCount, 0)).toBe(12);
  });
});
