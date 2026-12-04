import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { runAssetImport } from '../tools/asset-importer/index.mjs';
import { validateImportedAssets } from '../tools/asset-importer/validate.mjs';

const tempDirs = [];

async function makeTempDir() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'splinters-import-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('M7: External Image Import & Release Packaging CLI', () => {
  it('imports opaque painting + transparent 2.5D porcelain PNG, extracts alpha contour, optimizes WebP/thumbs, and passes validation', async () => {
    const tmp = await makeTempDir();
    const inputDir = path.join(tmp, 'input');
    const levelsIn = path.join(inputDir, 'levels');
    const tablesIn = path.join(inputDir, 'tables');
    await fs.mkdir(levelsIn, { recursive: true });
    await fs.mkdir(tablesIn, { recursive: true });

    // 1. 生成一张 2400x1600 不透明矩形测试名画 JPG
    await sharp({
      create: {
        width: 2400,
        height: 1600,
        channels: 3,
        background: { r: 165, g: 58, b: 42 },
      },
    })
      .jpeg({ quality: 80 })
      .toFile(path.join(levelsIn, 'scroll.jpg'));

    // 2. 生成一张 512x512 带透明背景的圆形瓷盘 PNG
    const size = 512;
    const rgba = Buffer.alloc(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const d = Math.hypot(x - size / 2, y - size / 2);
        if (d <= size * 0.4) {
          rgba[idx] = 152;
          rgba[idx + 1] = 198;
          rgba[idx + 2] = 186;
          rgba[idx + 3] = 255;
        } else {
          rgba[idx + 3] = 0;
        }
      }
    }
    await sharp(rgba, { raw: { width: size, height: size, channels: 4 } })
      .png()
      .toFile(path.join(levelsIn, 'porcelain.png'));

    // 3. 生成一张自定义桌案贴图
    await sharp({
      create: {
        width: 600,
        height: 800,
        channels: 3,
        background: { r: 30, g: 45, b: 48 },
      },
    })
      .png()
      .toFile(path.join(tablesIn, 'velvet.png'));

    // 写入批量导入 manifest.json
    await fs.writeFile(
      path.join(inputDir, 'manifest.json'),
      JSON.stringify({
        outputFormat: 'webp',
        maxWidth: 1600,
        quality: 85,
        items: [
          {
            id: 'level-006',
            replaceExisting: true,
            file: 'porcelain.png',
            name: '测试真图青瓷盘',
            era: '宋 · 外部导入',
            category: 'ceramic',
            stage: 2,
            fragmentCount: 18,
          },
        ],
      }),
      'utf8'
    );

    const publicDir = path.join(tmp, 'public');
    const outPublicDir = path.join(publicDir, 'assets/imported');
    const manifestOutPath = path.join(tmp, 'importedLevels.generated.json');

    const res = await runAssetImport({
      projectRoot: tmp,
      input: inputDir,
      outPublicDir,
      manifestOutPath,
      clean: true,
    });

    expect(res.skipped).toBe(false);
    expect(res.importedLevelsCount).toBe(2);
    expect(res.importedTablesCount).toBe(1);

    const ceramicEntry = res.manifest.levels.find((l) => l.id === 'level-006');
    const paintingEntry = res.manifest.levels.find((l) => l.id === 'ext-scroll');

    expect(ceramicEntry.is25D).toBe(true);
    expect(ceramicEntry.contourPolygon).toBeDefined();
    expect(ceramicEntry.contourPolygon.length).toBeGreaterThanOrEqual(12);
    expect(ceramicEntry.contourPolygon.length).toBeLessThanOrEqual(92);

    expect(paintingEntry.is25D).toBe(false);
    expect(paintingEntry.contourPolygon).toBeUndefined();
    expect(paintingEntry.width).toBeLessThanOrEqual(1600);
    expect(paintingEntry.height).toBeLessThanOrEqual(1080);

    const validation = await validateImportedAssets({
      projectRoot: tmp,
      publicDir,
      manifestPath: manifestOutPath,
    });
    expect(validation.ok).toBe(true);
    expect(validation.levelCount).toBe(2);
    expect(validation.errors).toEqual([]);
  });
});
