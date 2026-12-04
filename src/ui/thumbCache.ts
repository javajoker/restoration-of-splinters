import type { LevelDefinition } from '../config/builtinLevels';
import { generateProceduralArtwork } from '../render/proceduralArt';
import type { UgcWorkRecord } from '../storage/db';

const levelThumbCache = new Map<string, string>();
const ugcUrlCache = new Map<string, string>();

/**
 * 获取关卡缩略图 URL（程序化关卡自动缩略图缓存，外部图片直接返回 thumbUrl/imageUrl）
 */
export function getLevelThumbUrl(level: LevelDefinition): string {
  const cached = levelThumbCache.get(level.id);
  if (cached) return cached;

  if (level.source.type === 'image') {
    const url = level.source.thumbUrl || level.source.imageUrl;
    levelThumbCache.set(level.id, url);
    return url;
  }

  if (level.source.type === 'procedural') {
    const art = generateProceduralArtwork(level.source.generatorKey);
    const scale = Math.min(1, 260 / Math.max(art.width, art.height));
    const c = document.createElement('canvas');
    c.width = Math.max(48, Math.round(art.width * scale));
    c.height = Math.max(48, Math.round(art.height * scale));
    const ctx = c.getContext('2d')!;
    ctx.drawImage(art.canvas, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/png');
    levelThumbCache.set(level.id, dataUrl);
    return dataUrl;
  }

  return '';
}

export function getUgcThumbUrl(work: UgcWorkRecord): string {
  const key = `thumb:${work.ugcId}`;
  const cached = ugcUrlCache.get(key);
  if (cached) return cached;
  const url = URL.createObjectURL(work.thumbBlob);
  ugcUrlCache.set(key, url);
  return url;
}

export function getUgcFullUrl(work: UgcWorkRecord): string {
  const key = `full:${work.ugcId}`;
  const cached = ugcUrlCache.get(key);
  if (cached) return cached;
  const url = URL.createObjectURL(work.imageBlob);
  ugcUrlCache.set(key, url);
  return url;
}

export function revokeUgcUrls(ugcId: string): void {
  for (const prefix of ['thumb:', 'full:']) {
    const k = `${prefix}${ugcId}`;
    const u = ugcUrlCache.get(k);
    if (u) {
      URL.revokeObjectURL(u);
      ugcUrlCache.delete(k);
    }
  }
}

/**
 * 加载任意官方关卡或 UGC 作品的完整高清 Canvas（供珍宝阁检视与海报生成复用）
 */
export async function loadFullArtworkCanvas(
  source:
    | { kind: 'level'; level: LevelDefinition }
    | { kind: 'ugc'; work: UgcWorkRecord }
): Promise<HTMLCanvasElement> {
  if (source.kind === 'level' && source.level.source.type === 'procedural') {
    return generateProceduralArtwork(source.level.source.generatorKey).canvas;
  }

  const url =
    source.kind === 'ugc'
      ? getUgcFullUrl(source.work)
      : source.level.source.type === 'image'
        ? source.level.source.imageUrl
        : '';

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      c.getContext('2d')!.drawImage(img, 0, 0);
      resolve(c);
    };
    img.onerror = () => reject(new Error('无法加载作品原图'));
    img.src = url;
  });
}
