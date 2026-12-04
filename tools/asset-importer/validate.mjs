#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

function resolvePublicAssetPath(publicDir, urlPath) {
  const normalized = urlPath.replace(/^\.?\//, '');
  return path.join(publicDir, normalized);
}

/**
 * 校验外部导入关卡清单与对应 public/ 静态文件的完整性
 */
export async function validateImportedAssets(options = {}) {
  const projectRoot = options.projectRoot ?? PROJECT_ROOT;
  const publicDir = options.publicDir ?? path.join(projectRoot, 'public');
  const manifestPath =
    options.manifestPath ?? path.join(projectRoot, 'src/config/importedLevels.generated.json');

  const errors = [];
  let manifest;
  try {
    const raw = await fs.readFile(manifestPath, 'utf8');
    manifest = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      errors: [`无法解析外部资源清单 ${manifestPath}: ${err instanceof Error ? err.message : err}`],
    };
  }

  if (!Array.isArray(manifest.levels)) {
    errors.push('清单缺少 levels 数组字段');
    return { ok: false, errors };
  }

  const seenIds = new Set();
  for (const lvl of manifest.levels) {
    if (!lvl.id || typeof lvl.id !== 'string') {
      errors.push('存在缺少合法 id 的关卡条目');
      continue;
    }
    if (seenIds.has(lvl.id)) {
      errors.push(`存在重复关卡 id: ${lvl.id}`);
    }
    seenIds.add(lvl.id);

    if (!lvl.imageUrl) {
      errors.push(`关卡 ${lvl.id} 缺少 imageUrl`);
    } else {
      const absImg = resolvePublicAssetPath(publicDir, lvl.imageUrl);
      try {
        await fs.access(absImg);
      } catch {
        errors.push(`关卡 ${lvl.id} 图像文件缺失: ${absImg}`);
      }
    }

    if (lvl.thumbUrl) {
      const absThumb = resolvePublicAssetPath(publicDir, lvl.thumbUrl);
      try {
        await fs.access(absThumb);
      } catch {
        errors.push(`关卡 ${lvl.id} 缩略图文件缺失: ${absThumb}`);
      }
    }

    if (lvl.contourPolygon) {
      if (!Array.isArray(lvl.contourPolygon) || lvl.contourPolygon.length < 3) {
        errors.push(`关卡 ${lvl.id} contourPolygon 顶点数不足 3 个`);
      } else {
        for (const pt of lvl.contourPolygon) {
          if (
            !Array.isArray(pt) ||
            pt.length !== 2 ||
            pt[0] < -0.01 ||
            pt[0] > 1.01 ||
            pt[1] < -0.01 ||
            pt[1] > 1.01
          ) {
            errors.push(`关卡 ${lvl.id} contourPolygon 存在越界坐标`);
            break;
          }
        }
      }
    }
  }

  for (const [k, url] of Object.entries(manifest.tables ?? {})) {
    if (typeof url !== 'string') continue;
    const abs = resolvePublicAssetPath(publicDir, url);
    try {
      await fs.access(abs);
    } catch {
      errors.push(`案台纹理 ${k} 文件缺失: ${abs}`);
    }
  }

  for (const [k, url] of Object.entries(manifest.audio ?? {})) {
    if (typeof url !== 'string') continue;
    const abs = resolvePublicAssetPath(publicDir, url);
    try {
      await fs.access(abs);
    } catch {
      errors.push(`自定义音频 ${k} 文件缺失: ${abs}`);
    }
  }

  return {
    ok: errors.length === 0,
    levelCount: manifest.levels.length,
    errors,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  validateImportedAssets()
    .then((res) => {
      if (!res.ok) {
        console.error('[assets:validate] 校验未通过：');
        for (const e of res.errors) console.error('  -', e);
        process.exitCode = 1;
        return;
      }
      console.log(`[assets:validate] 校验通过（已导入外部关卡 ${res.levelCount} 个）。`);
    })
    .catch((err) => {
      console.error('[assets:validate] 异常：', err);
      process.exitCode = 1;
    });
}
