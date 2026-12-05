import {
  applyIncrementalPacks,
  computeIncrementalSyncPlan,
  resolveVersionedAssetUrl,
  type LevelPackPayload,
  type LocalCatalogCacheState,
  type SyncProgressEvent,
  type VersionedCatalogIndex,
  type VersionedLevelEntry,
} from './versionedCatalog';
import { applyDynamicCatalogLevels, getAllLevels } from '../../config/levelRegistry';

const WEB_CATALOG_STORAGE_KEY = 'splinters_web_catalog_state_v1';

export interface WebCatalogSyncResult {
  ok: boolean;
  offline: boolean;
  upToDate: boolean;
  catalogVersion: string;
  totalLevels: number;
  bundledCount: number;
  remoteCount: number;
  downloadedPackCount: number;
  downloadedBytes: number;
  error?: string;
}

export interface AssetLoadProgress {
  percent: number;
  label: string;
  loadedKB: number;
  totalKB: number;
  source: 'bundled' | 'cached' | 'cdn';
}

const loadedBlobUrlCache = new Map<string, string>();
const versionedMetaById = new Map<string, { packId: string; assetVersion: string; bundled: boolean }>();

let currentCatalogVersion = '1.0.0';
let currentBundledCount = 20;
let currentTotalLevels = 500;

function readSavedState(): LocalCatalogCacheState | null {
  try {
    const raw = localStorage.getItem(WEB_CATALOG_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalCatalogCacheState;
    if (parsed && parsed.installedPacks && typeof parsed.catalogVersion === 'string') {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function writeSavedState(state: LocalCatalogCacheState): void {
  try {
    localStorage.setItem(WEB_CATALOG_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors (500-level metadata is ~280KB, well inside 5MB localStorage)
  }
}

function buildBaselineStateFromBundled(): LocalCatalogCacheState {
  const first20 = getAllLevels()
    .filter((l) => l.order <= 20 && l.source.type === 'image')
    .map<VersionedLevelEntry>((l) => ({
      id: l.id,
      order: l.order,
      name: l.name,
      era: l.era,
      description: l.description,
      category: l.category === 'ugc' ? 'painting' : l.category,
      stage: l.stage,
      is25D: l.is25D,
      defaultTable: l.defaultTable,
      fragmentCount: l.fragmentCount,
      imageUrl: l.source.type === 'image' ? l.source.imageUrl : '',
      thumbUrl: l.source.type === 'image' ? l.source.thumbUrl : undefined,
      webImageUrl: l.source.type === 'image' ? l.source.imageUrl : '',
      webThumbUrl: l.source.type === 'image' ? l.source.thumbUrl : undefined,
      width: l.source.type === 'image' ? l.source.width : 512,
      height: l.source.type === 'image' ? l.source.height : 512,
      contourPolygon: l.source.type === 'image' ? l.source.contourPolygon : undefined,
      configOverride: l.configOverride,
      targetTime3StarSec: l.targetTime3StarSec,
      packId: 'pack-001-020',
      assetVersion: '1.0.0',
      bundled: true,
    }));

  return {
    catalogVersion: '1.0.0',
    installedPacks: {
      'pack-001-020': {
        version: '1.0.0',
        sha256: 'baseline-v1',
        levels: first20,
      },
    },
    updatedAt: Date.now(),
  };
}

function hydrateMetaIndex(levels: readonly VersionedLevelEntry[]): void {
  versionedMetaById.clear();
  let bundled = 0;
  for (const lvl of levels) {
    if (lvl.bundled) bundled++;
    versionedMetaById.set(lvl.id, {
      packId: lvl.packId,
      assetVersion: lvl.assetVersion,
      bundled: lvl.bundled,
    });
  }
  currentBundledCount = bundled || 20;
  currentTotalLevels = levels.length || getAllLevels().length;
}

export function getWebCatalogMeta(): {
  catalogVersion: string;
  totalLevels: number;
  bundledCount: number;
  remoteCount: number;
} {
  return {
    catalogVersion: currentCatalogVersion,
    totalLevels: currentTotalLevels,
    bundledCount: currentBundledCount,
    remoteCount: Math.max(0, currentTotalLevels - currentBundledCount),
  };
}

export function getWebLevelCacheStatus(levelId: string, order: number): 'bundled' | 'cached' | 'cloud' {
  const meta = versionedMetaById.get(levelId);
  if (meta?.bundled || order <= 20) return 'bundled';
  const cacheKey = `${levelId}@${meta?.assetVersion ?? '1.1.0'}`;
  return loadedBlobUrlCache.has(cacheKey) ? 'cached' : 'cloud';
}

export function getWebLevelAssetMeta(levelId: string, order: number): {
  packId: string;
  assetVersion: string;
  bundled: boolean;
} {
  return (
    versionedMetaById.get(levelId) ?? {
      packId: order <= 20 ? 'pack-001-020' : 'pack-remote',
      assetVersion: order <= 20 ? '1.0.0' : currentCatalogVersion,
      bundled: order <= 20,
    }
  );
}

export function getWebCatalogInfo(): {
  catalogVersion: string;
  totalLevels: number;
  bundledCount: number;
  remoteCount: number;
} {
  return getWebCatalogMeta();
}

export function getLevelAssetMeta(
  levelId: string,
  order: number,
  _imageUrl?: string
): {
  packId: string;
  assetVersion: string;
  bundled: boolean;
  cached: boolean;
} {
  const meta = getWebLevelAssetMeta(levelId, order);
  const status = getWebLevelCacheStatus(levelId, order);
  return {
    ...meta,
    cached: status === 'cached',
  };
}

/**
 * Web H5 启动版本增量同步：
 * 请求 ./cdn/catalog.index.json，对比本地缓存分包的 version + sha256，
 * 仅拉取新增或变更的分包，版本一致时 0 字节跳过。
 */
export async function syncWebCatalog(
  onProgress?: (ev: SyncProgressEvent) => void
): Promise<WebCatalogSyncResult> {
  const emit = (ev: SyncProgressEvent) => onProgress?.(ev);
  const localState = readSavedState() ?? buildBaselineStateFromBundled();
  currentCatalogVersion = localState.catalogVersion;

  const existingLevels = Object.values(localState.installedPacks).flatMap((p) => p.levels);
  hydrateMetaIndex(existingLevels);

  emit({
    phase: 'bundled',
    percent: 14,
    message: '内置前 20 关离线馆藏已就绪，正在核对动态版本…',
    loadedPacks: 0,
    totalPacks: 0,
    loadedBytes: 0,
    totalBytes: 0,
  });

  let remoteIndex: VersionedCatalogIndex;
  try {
    emit({
      phase: 'index',
      percent: 24,
      message: '正在拉取 CDN 动态关卡版本索引…',
      loadedPacks: 0,
      totalPacks: 0,
      loadedBytes: 0,
      totalBytes: 0,
    });
    const resp = await fetch(`./cdn/catalog.index.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    remoteIndex = (await resp.json()) as VersionedCatalogIndex;
    if (!remoteIndex || !Array.isArray(remoteIndex.packs)) {
      throw new Error('catalog.index.json 格式无效');
    }
  } catch (err) {
    emit({
      phase: 'offline',
      percent: 100,
      message: `离线模式：使用本地馆藏（共 ${getAllLevels().length} 关）`,
      loadedPacks: 0,
      totalPacks: 0,
      loadedBytes: 0,
      totalBytes: 0,
    });
    return {
      ok: false,
      offline: true,
      upToDate: false,
      catalogVersion: currentCatalogVersion,
      totalLevels: getAllLevels().length,
      bundledCount: currentBundledCount,
      remoteCount: Math.max(0, getAllLevels().length - currentBundledCount),
      downloadedPackCount: 0,
      downloadedBytes: 0,
      error: err instanceof Error ? err.message : '网络异常',
    };
  }

  const plan = computeIncrementalSyncPlan(localState, remoteIndex);
  if (plan.upToDate) {
    const allLevels = Object.values(localState.installedPacks)
      .flatMap((p) => p.levels)
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    if (allLevels.length > 0) {
      applyDynamicCatalogLevels(allLevels);
      hydrateMetaIndex(allLevels);
    }
    currentCatalogVersion = remoteIndex.catalogVersion;
    emit({
      phase: 'done',
      percent: 100,
      message: `当前已是最新版本 v${remoteIndex.catalogVersion}（共 ${currentTotalLevels} 关，0 字节增量）`,
      loadedPacks: 0,
      totalPacks: 0,
      loadedBytes: 0,
      totalBytes: 0,
    });
    return {
      ok: true,
      offline: false,
      upToDate: true,
      catalogVersion: remoteIndex.catalogVersion,
      totalLevels: currentTotalLevels,
      bundledCount: currentBundledCount,
      remoteCount: Math.max(0, currentTotalLevels - currentBundledCount),
      downloadedPackCount: 0,
      downloadedBytes: 0,
    };
  }

  const totalPacks = plan.packsToDownload.length;
  const totalBytes = Math.max(1, plan.totalDownloadBytes);
  let loadedBytes = 0;
  const downloadedPacks: LevelPackPayload[] = [];

  for (let i = 0; i < totalPacks; i++) {
    const meta = plan.packsToDownload[i];
    const packUrl = resolveVersionedAssetUrl('./cdn', meta.url, meta.version);
    const pctBefore = 28 + Math.round((i / Math.max(1, totalPacks)) * 64);
    emit({
      phase: 'packs',
      percent: pctBefore,
      message: `增量同步分包 ${meta.packId} (v${meta.version} · ${i + 1}/${totalPacks})…`,
      loadedPacks: i,
      totalPacks,
      loadedBytes,
      totalBytes,
    });

    const packResp = await fetch(packUrl);
    if (!packResp.ok) {
      throw new Error(`分包 ${meta.packId} 下载失败 (HTTP ${packResp.status})`);
    }
    const payload = (await packResp.json()) as LevelPackPayload;
    downloadedPacks.push(payload);
    loadedBytes += meta.sizeBytes || 0;

    const pctAfter = 28 + Math.round(((i + 1) / Math.max(1, totalPacks)) * 64);
    emit({
      phase: 'packs',
      percent: pctAfter,
      message: `已同步分包 ${meta.packId}（${i + 1}/${totalPacks}）`,
      loadedPacks: i + 1,
      totalPacks,
      loadedBytes,
      totalBytes,
    });
  }

  const applied = applyIncrementalPacks(localState, remoteIndex, downloadedPacks, plan);
  writeSavedState(applied.nextState);
  currentCatalogVersion = applied.nextState.catalogVersion;

  // 精准失效版本变更关卡的 Blob 缓存
  for (const invalidId of applied.invalidatedLevelIds) {
    for (const [k, blobUrl] of loadedBlobUrlCache.entries()) {
      if (k.startsWith(`${invalidId}@`)) {
        URL.revokeObjectURL(blobUrl);
        loadedBlobUrlCache.delete(k);
      }
    }
  }

  applyDynamicCatalogLevels(applied.allLevels);
  hydrateMetaIndex(applied.allLevels);

  emit({
    phase: 'done',
    percent: 100,
    message: `增量更新完成！目录 v${currentCatalogVersion}（共 ${currentTotalLevels} 关）`,
    loadedPacks: totalPacks,
    totalPacks,
    loadedBytes,
    totalBytes,
  });

  return {
    ok: true,
    offline: false,
    upToDate: false,
    catalogVersion: currentCatalogVersion,
    totalLevels: currentTotalLevels,
    bundledCount: currentBundledCount,
    remoteCount: Math.max(0, currentTotalLevels - currentBundledCount),
    downloadedPackCount: totalPacks,
    downloadedBytes: loadedBytes,
  };
}

/**
 * 流式下载单关高清文物原图并实时回报 0%~100% 字节进度 + 本地 Blob 内存缓存
 */
export async function fetchLevelImageWithProgress(
  levelId: string,
  order: number,
  rawImageUrl: string,
  onProgress?: (p: AssetLoadProgress) => void
): Promise<string> {
  const meta = getWebLevelAssetMeta(levelId, order);
  const cacheKey = `${levelId}@${meta.assetVersion}`;
  const isBundled = meta.bundled || order <= 20;

  const existing = loadedBlobUrlCache.get(cacheKey);
  if (existing) {
    onProgress?.({
      percent: 100,
      label: isBundled ? '内置离线资源秒开' : `本地缓存命中 (v${meta.assetVersion})`,
      loadedKB: 0,
      totalKB: 0,
      source: isBundled ? 'bundled' : 'cached',
    });
    return existing;
  }

  const source: 'bundled' | 'cdn' = isBundled ? 'bundled' : 'cdn';
  const versionedUrl = resolveVersionedAssetUrl('', rawImageUrl, meta.assetVersion);

  onProgress?.({
    percent: 8,
    label: isBundled ? '正在读取主包内置文物原图…' : `正在从 CDN 下载高清文物 (v${meta.assetVersion})…`,
    loadedKB: 0,
    totalKB: 0,
    source,
  });

  const resp = await fetch(versionedUrl);
  if (!resp.ok) {
    throw new Error(`无法下载关卡资源 (HTTP ${resp.status})`);
  }

  const contentLength = Number(resp.headers.get('content-length') || 0);
  const totalKB = contentLength > 0 ? Math.max(1, Math.round(contentLength / 1024)) : 0;

  let blob: Blob;
  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let received = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const copy = new Uint8Array(value.byteLength);
        copy.set(value);
        chunks.push(copy);
        received += value.byteLength;
        const loadedKB = Math.max(1, Math.round(received / 1024));
        const pct =
          contentLength > 0
            ? Math.max(10, Math.min(95, Math.round((received / contentLength) * 90) + 5))
            : Math.min(90, 20 + Math.round(received / 2048));
        onProgress?.({
          percent: pct,
          label:
            totalKB > 0
              ? `正在加载高清文物 (${loadedKB} KB / ${totalKB} KB)…`
              : `正在加载高清文物 (${loadedKB} KB)…`,
          loadedKB,
          totalKB,
          source,
        });
      }
    }
    blob = new Blob(chunks, { type: resp.headers.get('content-type') || 'image/webp' });
  } else {
    blob = await resp.blob();
  }

  const blobUrl = URL.createObjectURL(blob);
  loadedBlobUrlCache.set(cacheKey, blobUrl);

  onProgress?.({
    percent: 100,
    label: '高清文物加载完成，正在构建碎裂几何…',
    loadedKB: totalKB || Math.max(1, Math.round(blob.size / 1024)),
    totalKB: totalKB || Math.max(1, Math.round(blob.size / 1024)),
    source,
  });

  return blobUrl;
}
