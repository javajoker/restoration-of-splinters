#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const BUNDLED_COUNT = 20;
const PACK_RANGES = [
  [1, 20],
  [21, 100],
  [101, 200],
  [201, 300],
  [301, 400],
  [401, 500],
];

function sha256Short(str) {
  return crypto.createHash('sha256').update(str).digest('hex').slice(0, 16);
}

async function dirSizeBytes(dir) {
  let total = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        total += await dirSizeBytes(full);
      } else {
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

  const cdnRoot = path.join(PROJECT_ROOT, 'cdn-dist');
  const cdnPacksDir = path.join(cdnRoot, 'packs');
  const cdnLevelsDir = path.join(cdnRoot, 'assets/imported/levels');
  const publicCdnDir = path.join(PROJECT_ROOT, 'public/cdn');
  const publicCdnPacksDir = path.join(publicCdnDir, 'packs');

  await Promise.all([
    fs.mkdir(miniLibDir, { recursive: true }),
    fs.mkdir(miniDataDir, { recursive: true }),
    fs.rm(miniBundledLevelsDir, { recursive: true, force: true }).then(() =>
      fs.mkdir(miniBundledLevelsDir, { recursive: true })
    ),
    fs.rm(miniAccidentsDir, { recursive: true, force: true }).then(() =>
      fs.mkdir(miniAccidentsDir, { recursive: true })
    ),
    fs.rm(cdnRoot, { recursive: true, force: true }).then(() =>
      Promise.all([
        fs.mkdir(cdnPacksDir, { recursive: true }),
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

  // 2. 为小程序主包轻量压缩 4 套意外背景图 + 4 个角色立绘（确保整包 < 2MB）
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

  // 3. 拆分前 20 关至小程序主包（轻量化 WebP 控制体积）+ 后 480 关全部输出至 cdn-dist/
  const packsMeta = [];
  let bundledPackPayload = null;

  for (const [start, end] of PACK_RANGES) {
    const slice = allLevels.filter((l) => l.order >= start && l.order <= end);
    if (slice.length === 0) continue;

    const bundled = end <= BUNDLED_COUNT;
    const packId = `pack-${String(start).padStart(3, '0')}-${String(end).padStart(3, '0')}`;
    const packVersion = bundled ? '1.0.0' : catalogVersion;
    const versionedLevels = [];

    for (const lvl of slice) {
      const srcMain = path.join(PROJECT_ROOT, 'public', lvl.imageUrl.replace(/^\.?\//, ''));
      const srcThumb = path.join(PROJECT_ROOT, 'public', (lvl.thumbUrl || lvl.imageUrl).replace(/^\.?\//, ''));
      const mainName = path.basename(srcMain);
      const thumbName = path.basename(srcThumb);

      if (bundled) {
        // 小程序主包前 20 关做适度移动端压缩（宽/高 <= 640px，缩略图 <= 160px），保证 20 关总计仅 ~550KB！
        await sharp(srcMain)
          .resize(640, 640, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 74, alphaQuality: 84 })
          .toFile(path.join(miniBundledLevelsDir, mainName));
        await sharp(srcThumb)
          .resize(160, 160, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 68, alphaQuality: 80 })
          .toFile(path.join(miniBundledLevelsDir, thumbName));
      }

      // 全量关卡同样同步至 cdn-dist（支持热更新与 Web/小程序统一 CDN 访问）
      await fs.copyFile(srcMain, path.join(cdnLevelsDir, mainName));
      await fs.copyFile(srcThumb, path.join(cdnLevelsDir, thumbName));

      versionedLevels.push({
        ...lvl,
        imageUrl: bundled ? `assets/bundled/levels/${mainName}` : `assets/imported/levels/${mainName}`,
        thumbUrl: bundled ? `assets/bundled/levels/${thumbName}` : `assets/imported/levels/${thumbName}`,
        // Web 端始终对应 public/assets/imported/levels/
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

    packsMeta.push({
      packId,
      version: packVersion,
      range: [start, end],
      levelCount: versionedLevels.length,
      bundled,
      sha256,
      sizeBytes: Buffer.byteLength(packJsonStr, 'utf8'),
      url: `packs/${packFileName}`,
    });
  }

  // 4. 生成动态版本索引 catalog.index.json（含 deltas 增量记录）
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

  // Web H5 端 public/cdn/catalog.index.json 使用相对路径 ./ 以便本地/静态站零配置开箱体验版本增量加载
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
      const cdnMb = (res.cdnDistBytes / (1024 * 1024)).toFixed(2);
      console.log(`[wx:build] 构建完成！版本 v${res.catalogVersion}`);
      console.log(`  - 小程序内置主包：前 ${res.bundledCount} 关 + 4 套意外场景 + 核心算法包 = ${miniMb} MB (微信主包上限 2.00 MB)`);
      console.log(`  - CDN 动态分包 (${res.packCount} 个分包，含第 21~${res.totalLevels} 关)：${cdnMb} MB -> cdn-dist/`);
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
