#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import sharp from 'sharp';
import { createZipBuffer } from './zip-builder.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const BUNDLED_COUNT = 20;
const REMOTE_PACK_SIZE = 20; // 每 20 关打一个紧凑版本化 ZIP 分包（约 0.9~1.3 MB），按需秒下秒解压

function buildPackRanges(totalLevels) {
  const ranges = [[1, Math.min(BUNDLED_COUNT, totalLevels)]];
  for (let start = BUNDLED_COUNT + 1; start <= totalLevels; start += REMOTE_PACK_SIZE) {
    ranges.push([start, Math.min(totalLevels, start + REMOTE_PACK_SIZE - 1)]);
  }
  return ranges;
}

function sha256Short(bufOrStr) {
  return crypto.createHash('sha256').update(bufOrStr).digest('hex').slice(0, 16);
}

function safeCacheStem(levelId, assetVersion) {
  const cleanId = String(levelId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanVer = String(assetVersion || '1.0.0').replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `${cleanId}__v${cleanVer}`;
}

async function fileExists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

async function dirSizeBytes(dir) {
  let total = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        total += await dirSizeBytes(full);
      } else if (!e.name.endsWith('.md')) {
        const st = await fs.stat(full);
        total += st.size;
      }
    }
  } catch {
    return 0;
  }
  return total;
}

function parseArgs(argv) {
  const opts = {
    catalogVersion: '1.1.0',
    cdnBaseUrl: 'http://127.0.0.1:4180',
    previousVersion: '1.0.0',
  };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (tok === '--version' && argv[i + 1]) opts.catalogVersion = argv[++i];
    if (tok === '--cdn-base' && argv[i + 1]) opts.cdnBaseUrl = argv[++i].replace(/\/+$/, '');
    if (tok === '--prev-version' && argv[i + 1]) opts.previousVersion = argv[++i];
  }
  return opts;
}

export async function buildWechatAndCdnRelease(userOpts = {}) {
  const catalogVersion = userOpts.catalogVersion ?? '1.1.0';
  const cdnBaseUrl = (userOpts.cdnBaseUrl ?? 'http://127.0.0.1:4180').replace(/\/+$/, '');
  const previousVersion = userOpts.previousVersion ?? '1.0.0';

  const manifestPath = path.join(PROJECT_ROOT, 'src/config/importedLevels.generated.json');
  const rawManifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
  const allLevels = [...(rawManifest.levels ?? [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  if (allLevels.length < BUNDLED_COUNT) {
    throw new Error(`关卡总数不足 ${BUNDLED_COUNT} 关，请先生成博物馆馆藏。`);
  }

  const miniRoot = path.join(PROJECT_ROOT, 'miniprogram');
  const miniLibDir = path.join(miniRoot, 'lib');
  const miniDataDir = path.join(miniRoot, 'data');
  const miniBundledLevelsDir = path.join(miniRoot, 'assets/bundled/levels');
  const miniAccidentsDir = path.join(miniRoot, 'assets/accidents');
  const miniUiDir = path.join(miniRoot, 'assets/ui');

  const cdnRoot = path.join(PROJECT_ROOT, 'cdn-dist');
  const cdnPacksDir = path.join(cdnRoot, 'packs');
  const cdnBundlesDir = path.join(cdnRoot, 'bundles');
  const cdnLevelsDir = path.join(cdnRoot, 'assets/imported/levels');
  const publicCdnDir = path.join(PROJECT_ROOT, 'public/cdn');
  const publicCdnPacksDir = path.join(publicCdnDir, 'packs');

  await Promise.all([
    fs.mkdir(miniLibDir, { recursive: true }),
    fs.mkdir(miniDataDir, { recursive: true }),
    fs.mkdir(miniUiDir, { recursive: true }),
    fs.rm(miniBundledLevelsDir, { recursive: true, force: true }).then(() =>
      fs.mkdir(miniBundledLevelsDir, { recursive: true })
    ),
    fs.rm(miniAccidentsDir, { recursive: true, force: true }).then(() =>
      fs.mkdir(miniAccidentsDir, { recursive: true })
    ),
    fs.rm(cdnRoot, { recursive: true, force: true }).then(() =>
      Promise.all([
        fs.mkdir(cdnPacksDir, { recursive: true }),
        fs.mkdir(cdnBundlesDir, { recursive: true }),
        fs.mkdir(cdnLevelsDir, { recursive: true }),
      ])
    ),
    fs.rm(publicCdnDir, { recursive: true, force: true }).then(() =>
      fs.mkdir(publicCdnPacksDir, { recursive: true })
    ),
  ]);

  // 1. 打包共享核心引擎为 CommonJS（miniprogram/lib/core-bundle.js）
  await esbuild.build({
    entryPoints: [path.join(PROJECT_ROOT, 'src/core/wxEntry.ts')],
    outfile: path.join(miniLibDir, 'core-bundle.js'),
    bundle: true,
    minify: true,
    format: 'cjs',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    target: 'es2020',
  });

  // 2. 轻量压缩开机画面（若存在）+ 4 套意外背景图 + 4 个角色立绘
  const splashSrc = path.join(PROJECT_ROOT, 'public/assets/ui/splash-bg.webp');
  if (await fileExists(splashSrc)) {
    await sharp(splashSrc)
      .resize(540, 960, { fit: 'cover' })
      .webp({ quality: 78 })
      .toFile(path.join(miniUiDir, 'splash-bg.webp'));
  }

  const accidentBgFiles = [
    'bg-study-cabinet.webp',
    'bg-living-console.webp',
    'bg-nursery-shelf.webp',
    'bg-kitchen-dresser.webp',
  ];
  for (const f of accidentBgFiles) {
    await sharp(path.join(PROJECT_ROOT, 'public/assets/accidents', f))
      .resize(450, 800, { fit: 'cover' })
      .webp({ quality: 72 })
      .toFile(path.join(miniAccidentsDir, f));
  }
  const actorFiles = [
    [path.join(PROJECT_ROOT, 'public/assets/ui/mischievous-cat.webp'), 'mischievous-cat.webp'],
    [path.join(PROJECT_ROOT, 'public/assets/accidents/dog-chase.webp'), 'dog-chase.webp'],
    [path.join(PROJECT_ROOT, 'public/assets/accidents/curious-toddler.webp'), 'curious-toddler.webp'],
    [path.join(PROJECT_ROOT, 'public/assets/accidents/mouse-dash.webp'), 'mouse-dash.webp'],
  ];
  for (const [src, dst] of actorFiles) {
    await sharp(src)
      .resize(340, 340, { fit: 'inside' })
      .webp({ quality: 78, alphaQuality: 88 })
      .toFile(path.join(miniAccidentsDir, dst));
  }

  // 3. 前 20 关内置主包 + 后 480 关按每 20 关生成独立 JSON 元数据与 ZIP 离线资源包（含主图 + 缩略图）
  const packRanges = buildPackRanges(allLevels.length);
  const packsMeta = [];
  let bundledPackPayload = null;
  let totalZipBytes = 0;

  for (const [start, end] of packRanges) {
    const slice = allLevels.filter((l) => l.order >= start && l.order <= end);
    if (slice.length === 0) continue;

    const bundled = end <= BUNDLED_COUNT;
    const packId = `pack-${String(start).padStart(3, '0')}-${String(end).padStart(3, '0')}`;
    const packVersion = bundled ? '1.0.0' : catalogVersion;
    const versionedLevels = [];
    const zipEntries = [];

    for (const lvl of slice) {
      const srcMain = path.join(PROJECT_ROOT, 'public', lvl.imageUrl.replace(/^\.?\//, ''));
      const srcThumb = path.join(PROJECT_ROOT, 'public', (lvl.thumbUrl || lvl.imageUrl).replace(/^\.?\//, ''));
      const mainName = path.basename(srcMain);
      const thumbName = path.basename(srcThumb);

      if (bundled) {
        await sharp(srcMain)
          .resize(640, 640, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 74, alphaQuality: 84 })
          .toFile(path.join(miniBundledLevelsDir, mainName));
        await sharp(srcThumb)
          .resize(160, 160, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 68, alphaQuality: 80 })
          .toFile(path.join(miniBundledLevelsDir, thumbName));
      }

      // 全量单文件同步至 cdn-dist（兼容按需单图降级与 Web 访问）
      await fs.copyFile(srcMain, path.join(cdnLevelsDir, mainName));
      await fs.copyFile(srcThumb, path.join(cdnLevelsDir, thumbName));

      // 远程分包同时将主图与缩略图直接按本地缓存命名打入 ZIP（小程序 fs.unzip 一步解压即可 100% 离线玩）
      if (!bundled) {
        const stem = safeCacheStem(lvl.id, packVersion);
        const [mainBuf, thumbBuf] = await Promise.all([
          fs.readFile(srcMain),
          fs.readFile(srcThumb),
        ]);
        zipEntries.push({ name: `${stem}.webp`, data: mainBuf, compress: false });
        zipEntries.push({ name: `${stem}.thumb.webp`, data: thumbBuf, compress: false });
      }

      versionedLevels.push({
        ...lvl,
        imageUrl: bundled ? `assets/bundled/levels/${mainName}` : `assets/imported/levels/${mainName}`,
        thumbUrl: bundled ? `assets/bundled/levels/${thumbName}` : `assets/imported/levels/${thumbName}`,
        webImageUrl: `assets/imported/levels/${mainName}`,
        webThumbUrl: `assets/imported/levels/${thumbName}`,
        packId,
        assetVersion: packVersion,
        bundled,
      });
    }

    const packCoreStr = JSON.stringify(versionedLevels);
    const sha256 = sha256Short(packCoreStr);
    const payload = {
      schemaVersion: 1,
      packId,
      version: packVersion,
      sha256,
      levels: versionedLevels,
    };

    const packFileName = `${packId}.v${packVersion}.json`;
    const packJsonStr = JSON.stringify(payload);
    await fs.writeFile(path.join(cdnPacksDir, packFileName), packJsonStr, 'utf8');
    await fs.writeFile(path.join(publicCdnPacksDir, packFileName), packJsonStr, 'utf8');

    if (bundled) {
      bundledPackPayload = payload;
    }

    let bundleUrl;
    let bundleSha256;
    let bundleSizeBytes;

    if (!bundled) {
      zipEntries.push({
        name: `${packId}.manifest.json`,
        data: Buffer.from(packJsonStr, 'utf8'),
        compress: true,
      });
      const zipBuf = createZipBuffer(zipEntries);
      const zipFileName = `${packId}.v${packVersion}.zip`;
      await fs.writeFile(path.join(cdnBundlesDir, zipFileName), zipBuf);
      bundleUrl = `bundles/${zipFileName}`;
      bundleSha256 = sha256Short(zipBuf);
      bundleSizeBytes = zipBuf.length;
      totalZipBytes += zipBuf.length;
    }

    packsMeta.push({
      packId,
      version: packVersion,
      range: [start, end],
      levelCount: versionedLevels.length,
      bundled,
      sha256,
      sizeBytes: Buffer.byteLength(packJsonStr, 'utf8'),
      url: `packs/${packFileName}`,
      ...(bundleUrl ? { bundleUrl, bundleSha256, bundleSizeBytes } : {}),
    });
  }

  // 4. 生成动态版本索引 catalog.index.json（含分包 ZIP 摘要与跨版本 deltas）
  const remotePackIds = packsMeta.filter((p) => !p.bundled).map((p) => p.packId);
  const catalogIndex = {
    schemaVersion: 1,
    catalogVersion,
    minClientVersion: '1.0.0',
    generatedAt: new Date().toISOString(),
    cdnBaseUrl,
    bundledCount: BUNDLED_COUNT,
    totalLevels: allLevels.length,
    packs: packsMeta,
    deltas: [
      {
        fromVersion: previousVersion,
        toVersion: catalogVersion,
        addedPackIds: remotePackIds,
        updatedPackIds: [],
        removedPackIds: [],
        removedLevelIds: [],
      },
    ],
  };

  const indexStr = JSON.stringify(catalogIndex, null, 2);
  await fs.writeFile(path.join(cdnRoot, 'catalog.index.json'), `${indexStr}\n`, 'utf8');

  const webIndex = {
    ...catalogIndex,
    cdnBaseUrl: '.',
  };
  await fs.writeFile(path.join(publicCdnDir, 'catalog.index.json'), `${JSON.stringify(webIndex, null, 2)}\n`, 'utf8');

  // 写入小程序内置 20 关基础包模块（miniprogram/data/bundled-pack.js）
  const bundledModuleCode = `// 自动生成：内置前 ${BUNDLED_COUNT} 关离线基线分包（v1.0.0）\nmodule.exports = ${JSON.stringify(bundledPackPayload)};\n`;
  await fs.writeFile(path.join(miniDataDir, 'bundled-pack.js'), bundledModuleCode, 'utf8');

  // 写入小程序默认 CDN 配置模块（miniprogram/data/cdn-config.js）
  const cdnCfgCode = `// 发布线上小程序时，请将 defaultCdnBaseUrl 替换为你的 HTTPS 业务 CDN 域名（并在微信公众平台配置 downloadFile / request 合法域名）\nmodule.exports = {\n  clientVersion: '1.0.0',\n  bundledCatalogVersion: '1.0.0',\n  defaultCdnBaseUrl: '${cdnBaseUrl}',\n  indexPath: 'catalog.index.json'\n};\n`;
  await fs.writeFile(path.join(miniDataDir, 'cdn-config.js'), cdnCfgCode, 'utf8');

  const miniBytes = await dirSizeBytes(miniRoot);
  const cdnBytes = await dirSizeBytes(cdnRoot);

  return {
    totalLevels: allLevels.length,
    bundledCount: BUNDLED_COUNT,
    remoteCount: allLevels.length - BUNDLED_COUNT,
    packCount: packsMeta.length,
    zipPackCount: packsMeta.filter((p) => !!p.bundleUrl).length,
    totalZipBytes,
    catalogVersion,
    miniPackageBytes: miniBytes,
    cdnDistBytes: cdnBytes,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const opts = parseArgs(process.argv.slice(2));
  buildWechatAndCdnRelease(opts)
    .then((res) => {
      const miniMb = (res.miniPackageBytes / (1024 * 1024)).toFixed(2);
      const zipMb = (res.totalZipBytes / (1024 * 1024)).toFixed(2);
      const cdnMb = (res.cdnDistBytes / (1024 * 1024)).toFixed(2);
      console.log(`[wx:build] 构建完成！版本 v${res.catalogVersion}`);
      console.log(`  - 小程序内置主包：前 ${res.bundledCount} 关 + 开机画 + 4 套意外场景 + 核心包 = ${miniMb} MB (微信主包上限 2.00 MB)`);
      console.log(`  - CDN 按需 ZIP 增量分包 (${res.zipPackCount} 个压缩包，每包 20 关含主图+缩略图)：${zipMb} MB -> cdn-dist/bundles/`);
      console.log(`  - CDN 全量发布目录总计：${cdnMb} MB -> cdn-dist/`);
      if (res.miniPackageBytes > 2 * 1024 * 1024) {
        console.warn('[wx:build] 警告：miniprogram/ 目录超过 2MB，建议进一步调低内置图片质量！');
        process.exitCode = 1;
      }
    })
    .catch((err) => {
      console.error('[wx:build] 构建失败：', err);
      process.exitCode = 1;
    });
}
