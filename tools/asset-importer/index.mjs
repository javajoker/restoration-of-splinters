#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { extractNormalizedAlphaContour } from './contour.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const AUDIO_EXTS = new Set(['.mp3', '.ogg', '.wav', '.m4a']);
const VALID_TABLES = new Set(['xuanpaper', 'rosewood', 'basalt', 'velvet']);
const VALID_AUDIO_CUES = new Set(['impact', 'pickup', 'rotate', 'snap', 'tidy', 'hint', 'victory']);

function slugifyId(filename) {
  const base = path.basename(filename, path.extname(filename));
  const ascii = base
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return ascii || `ext-${Math.abs(hashString(base)).toString(36)}`;
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h | 0;
}

async function exists(p) {
  try {
    await fs.access(p);
    return true;
  } catch {
    return false;
  }
}

function parseCliArgs(argv) {
  const args = {
    input: path.join(PROJECT_ROOT, 'assets-import'),
    config: null,
    file: null,
    id: null,
    replace: null,
    name: null,
    era: null,
    description: null,
    category: null,
    stage: null,
    fragments: null,
    table: null,
    maxSize: 1600,
    format: 'webp',
    quality: 88,
    clean: false,
    dryRun: false,
    ifExists: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    const next = () => argv[++i];
    switch (token) {
      case '--input': args.input = path.resolve(next()); break;
      case '--config': args.config = path.resolve(next()); break;
      case '--file': args.file = path.resolve(next()); break;
      case '--id': args.id = next(); break;
      case '--replace': args.replace = next(); break;
      case '--name': args.name = next(); break;
      case '--era': args.era = next(); break;
      case '--description': args.description = next(); break;
      case '--category': args.category = next(); break;
      case '--stage': args.stage = Number(next()); break;
      case '--fragments': args.fragments = Number(next()); break;
      case '--table': args.table = next(); break;
      case '--max-size': args.maxSize = Math.min(1920, Math.max(256, Number(next()) || 1600)); break;
      case '--format': args.format = next() === 'png' ? 'png' : 'webp'; break;
      case '--quality': args.quality = Math.min(100, Math.max(40, Number(next()) || 88)); break;
      case '--clean': args.clean = true; break;
      case '--dry-run': args.dryRun = true; break;
      case '--if-exists': args.ifExists = true; break;
    }
  }
  return args;
}

async function processLevelImage(srcPath, itemMeta, opts) {
  const { outLevelsDir, publicUrlPrefix, maxSize, format, quality, dryRun } = opts;
  const img = sharp(srcPath).rotate();
  const meta = await img.metadata();
  if (!meta.width || !meta.height) {
    throw new Error(`无法读取图像尺寸: ${srcPath}`);
  }

  // 安全等比缩放（最长边 <= maxSize <= 1920）
  const scale = Math.min(1, maxSize / Math.max(meta.width, meta.height));
  const outW = Math.max(64, Math.round(meta.width * scale));
  const outH = Math.max(64, Math.round(meta.height * scale));

  // 离线提取 Alpha 轮廓（220px 降采样扫描）
  const sampleScale = Math.min(1, 220 / Math.max(outW, outH));
  const sw = Math.max(8, Math.round(outW * sampleScale));
  const sh = Math.max(8, Math.round(outH * sampleScale));
  const { data: rawRgba, info: rawInfo } = await sharp(srcPath)
    .rotate()
    .resize(sw, sh, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const alphaGrid = new Uint8Array(rawInfo.width * rawInfo.height);
  for (let i = 0; i < alphaGrid.length; i++) {
    alphaGrid[i] = rawRgba[i * 4 + 3];
  }
  const contourPolygon = extractNormalizedAlphaContour(alphaGrid, rawInfo.width, rawInfo.height, 32, 92);
  const detected25D = contourPolygon !== null;

  const id = itemMeta.id;
  const ext = format === 'png' ? 'png' : 'webp';
  const mainFilename = `${id}.${ext}`;
  const thumbFilename = `${id}.thumb.${ext}`;

  if (!dryRun) {
    await fs.mkdir(outLevelsDir, { recursive: true });
    const mainPipe = sharp(srcPath).rotate().resize(outW, outH, { fit: 'inside', withoutEnlargement: true });
    if (ext === 'png') {
      await mainPipe.png({ compressionLevel: 9 }).toFile(path.join(outLevelsDir, mainFilename));
    } else {
      await mainPipe.webp({ quality, alphaQuality: 95 }).toFile(path.join(outLevelsDir, mainFilename));
    }

    const thumbPipe = sharp(srcPath).rotate().resize(360, 360, { fit: 'inside', withoutEnlargement: true });
    if (ext === 'png') {
      await thumbPipe.png({ compressionLevel: 9 }).toFile(path.join(outLevelsDir, thumbFilename));
    } else {
      await thumbPipe.webp({ quality: Math.max(72, quality - 6), alphaQuality: 90 }).toFile(path.join(outLevelsDir, thumbFilename));
    }
  }

  const is25D = typeof itemMeta.is25D === 'boolean' ? itemMeta.is25D : detected25D;
  const stage = [1, 2, 3].includes(itemMeta.stage) ? itemMeta.stage : 2;
  const fragmentCount = Number.isFinite(itemMeta.fragmentCount)
    ? Math.max(6, Math.min(64, Math.round(itemMeta.fragmentCount)))
    : stage === 1
      ? 10
      : stage === 3
        ? 36
        : 16;

  return {
    id,
    ...(itemMeta.replaceExisting ? { replaceExisting: true } : {}),
    ...(Number.isFinite(itemMeta.order) ? { order: itemMeta.order } : {}),
    name: itemMeta.name || path.basename(srcPath, path.extname(srcPath)),
    era: itemMeta.era || '外部典藏',
    description: itemMeta.description || '外部导入高清艺术珍品，经金缮工艺修复收藏。',
    category: ['ceramic', 'painting', 'oil'].includes(itemMeta.category)
      ? itemMeta.category
      : is25D
        ? 'ceramic'
        : 'painting',
    stage,
    is25D,
    defaultTable: VALID_TABLES.has(itemMeta.defaultTable) ? itemMeta.defaultTable : 'rosewood',
    fragmentCount,
    imageUrl: `${publicUrlPrefix}/levels/${mainFilename}`,
    thumbUrl: `${publicUrlPrefix}/levels/${thumbFilename}`,
    width: outW,
    height: outH,
    ...(contourPolygon ? { contourPolygon } : {}),
    ...(itemMeta.configOverride ? { configOverride: itemMeta.configOverride } : {}),
    ...(itemMeta.targetTime3StarSec ? { targetTime3StarSec: itemMeta.targetTime3StarSec } : {}),
  };
}

/**
 * 外部图像、台面纹理与音频导入主函数（同时支持 CLI 与自动化测试调用）
 */
export async function runAssetImport(options = {}) {
  const projectRoot = options.projectRoot ?? PROJECT_ROOT;
  const outPublicDir = options.outPublicDir ?? path.join(projectRoot, 'public/assets/imported');
  const manifestOutPath =
    options.manifestOutPath ?? path.join(projectRoot, 'src/config/importedLevels.generated.json');
  const publicUrlPrefix = options.publicUrlPrefix ?? './assets/imported';
  const maxSize = Math.min(1920, Math.max(256, options.maxSize ?? 1600));
  const format = options.format === 'png' ? 'png' : 'webp';
  const quality = options.quality ?? 88;
  const dryRun = Boolean(options.dryRun);
  const clean = Boolean(options.clean);

  // 读取已有清单（非 --clean 模式下支持增量追加/更新）
  let existingManifest = { generatedAt: null, levels: [], tables: {}, audio: {} };
  if (!clean && (await exists(manifestOutPath))) {
    try {
      existingManifest = JSON.parse(await fs.readFile(manifestOutPath, 'utf8'));
    } catch {
      existingManifest = { generatedAt: null, levels: [], tables: {}, audio: {} };
    }
  }

  if (clean && !dryRun) {
    await fs.rm(outPublicDir, { recursive: true, force: true });
    existingManifest = { generatedAt: null, levels: [], tables: {}, audio: {} };
  }

  const levelsById = new Map((existingManifest.levels ?? []).map((l) => [l.id, l]));
  const tablesMap = { ...(existingManifest.tables ?? {}) };
  const audioMap = { ...(existingManifest.audio ?? {}) };

  const outLevelsDir = path.join(outPublicDir, 'levels');
  const outTablesDir = path.join(outPublicDir, 'tables');
  const outAudioDir = path.join(outPublicDir, 'audio');

  let importedLevelsCount = 0;
  let importedTablesCount = 0;
  let importedAudioCount = 0;

  // 模式 A：单张快速导入 (--file)
  if (options.file) {
    if (!(await exists(options.file))) {
      throw new Error(`找不到指定图像文件: ${options.file}`);
    }
    const id = options.replace || options.id || `ext-${slugifyId(options.file)}`;
    const entry = await processLevelImage(
      options.file,
      {
        id,
        replaceExisting: Boolean(options.replace),
        name: options.name,
        era: options.era,
        description: options.description,
        category: options.category,
        stage: options.stage,
        fragmentCount: options.fragments,
        defaultTable: options.table,
      },
      { outLevelsDir, publicUrlPrefix, maxSize, format, quality, dryRun }
    );
    levelsById.set(entry.id, entry);
    importedLevelsCount++;
  } else {
    // 模式 B：批量目录导入 (--input)
    const inputDir = options.input ?? path.join(projectRoot, 'assets-import');
    if (!(await exists(inputDir))) {
      if (options.ifExists) {
        return { skipped: true, importedLevelsCount: 0, importedTablesCount: 0, importedAudioCount: 0 };
      }
      throw new Error(`外部素材目录不存在: ${inputDir}`);
    }

    const configPath = options.config ?? path.join(inputDir, 'manifest.json');
    let batchConfig = { items: [] };
    if (await exists(configPath)) {
      batchConfig = JSON.parse(await fs.readFile(configPath, 'utf8'));
    }

    const effectiveMaxSize = Math.min(1920, batchConfig.maxWidth ?? maxSize);
    const effectiveFormat = batchConfig.outputFormat === 'png' ? 'png' : format;
    const effectiveQuality = batchConfig.quality ?? quality;

    const configuredFiles = new Set();
    const levelsDir = path.join(inputDir, 'levels');

    // B1. 先处理 manifest.json 中显式声明的条目
    for (const item of batchConfig.items ?? []) {
      const candidateInLevels = path.join(levelsDir, item.file);
      const candidateInRoot = path.join(inputDir, item.file);
      const srcPath = (await exists(candidateInLevels))
        ? candidateInLevels
        : (await exists(candidateInRoot))
          ? candidateInRoot
          : null;
      if (!srcPath) {
        throw new Error(`manifest.json 引用的图像不存在: ${item.file}`);
      }
      configuredFiles.add(path.resolve(srcPath));
      const id = item.id || `ext-${slugifyId(item.file)}`;
      const entry = await processLevelImage(
        srcPath,
        { ...item, id },
        {
          outLevelsDir,
          publicUrlPrefix,
          maxSize: effectiveMaxSize,
          format: effectiveFormat,
          quality: effectiveQuality,
          dryRun,
        }
      );
      levelsById.set(entry.id, entry);
      importedLevelsCount++;
    }

    // B2. 自动扫描 levels/ 下未在 manifest.json 中列出的新增图像
    if (await exists(levelsDir)) {
      const files = (await fs.readdir(levelsDir)).sort();
      for (const fname of files) {
        const ext = path.extname(fname).toLowerCase();
        if (!IMAGE_EXTS.has(ext)) continue;
        const abs = path.resolve(levelsDir, fname);
        if (configuredFiles.has(abs)) continue;
        const id = `ext-${slugifyId(fname)}`;
        const entry = await processLevelImage(
          abs,
          { id },
          {
            outLevelsDir,
            publicUrlPrefix,
            maxSize: effectiveMaxSize,
            format: effectiveFormat,
            quality: effectiveQuality,
            dryRun,
          }
        );
        levelsById.set(entry.id, entry);
        importedLevelsCount++;
      }
    }

    // B3. 可选桌面贴图覆盖 tables/
    const tablesDir = path.join(inputDir, 'tables');
    if (await exists(tablesDir)) {
      const files = await fs.readdir(tablesDir);
      for (const fname of files) {
        const ext = path.extname(fname).toLowerCase();
        const key = path.basename(fname, ext).toLowerCase();
        if (!IMAGE_EXTS.has(ext) || !VALID_TABLES.has(key)) continue;
        const outName = `${key}.webp`;
        if (!dryRun) {
          await fs.mkdir(outTablesDir, { recursive: true });
          await sharp(path.join(tablesDir, fname))
            .rotate()
            .resize(1080, 1920, { fit: 'inside', withoutEnlargement: true })
            .webp({ quality: 86 })
            .toFile(path.join(outTablesDir, outName));
        }
        tablesMap[key] = `${publicUrlPrefix}/tables/${outName}`;
        importedTablesCount++;
      }
    }

    // B4. 可选自定义音频覆盖 audio/
    const audioDir = path.join(inputDir, 'audio');
    if (await exists(audioDir)) {
      const files = await fs.readdir(audioDir);
      for (const fname of files) {
        const ext = path.extname(fname).toLowerCase();
        const key = path.basename(fname, ext).toLowerCase();
        if (!AUDIO_EXTS.has(ext) || !VALID_AUDIO_CUES.has(key)) continue;
        const outName = `${key}${ext}`;
        if (!dryRun) {
          await fs.mkdir(outAudioDir, { recursive: true });
          await fs.copyFile(path.join(audioDir, fname), path.join(outAudioDir, outName));
        }
        audioMap[key] = `${publicUrlPrefix}/audio/${outName}`;
        importedAudioCount++;
      }
    }
  }

  const totalImported = importedLevelsCount + importedTablesCount + importedAudioCount;
  const nextManifest = {
    generatedAt: totalImported > 0 || clean ? new Date().toISOString() : existingManifest.generatedAt,
    levels: [...levelsById.values()],
    tables: tablesMap,
    audio: audioMap,
  };

  if (!dryRun && (totalImported > 0 || clean)) {
    await fs.mkdir(path.dirname(manifestOutPath), { recursive: true });
    await fs.writeFile(manifestOutPath, `${JSON.stringify(nextManifest, null, 2)}\n`, 'utf8');
  }

  return {
    skipped: false,
    dryRun,
    importedLevelsCount,
    importedTablesCount,
    importedAudioCount,
    manifest: nextManifest,
  };
}

// CLI 直接执行入口
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const args = parseCliArgs(process.argv.slice(2));
  runAssetImport(args)
    .then((res) => {
      if (res.skipped) {
        console.log('[assets:import] 未检测到外部素材目录，跳过导入（保持内置程序化关卡）。');
        return;
      }
      console.log(
        `[assets:import] ${res.dryRun ? '(Dry Run) ' : ''}完成导入：关卡图像 ${res.importedLevelsCount} 张，案台纹理 ${res.importedTablesCount} 张，音频 ${res.importedAudioCount} 个。`
      );
    })
    .catch((err) => {
      console.error('[assets:import] 导入失败：', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    });
}
