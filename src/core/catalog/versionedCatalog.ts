import type { ImportedLevelEntry } from '../../config/levelRegistry';

/**
 * 动态版本化关卡条目（含所属分包、资产版本号与是否主包内置）
 */
export interface VersionedLevelEntry extends ImportedLevelEntry {
  packId: string;
  assetVersion: string;
  bundled: boolean;
  /** Web H5 相对资源路径（可选，优先于小程序内置路径） */
  webImageUrl?: string;
  webThumbUrl?: string;
}

/**
 * 关卡分包元信息（每个分包独立版本号 + SHA-256 指纹，实现按包增量拉取）
 */
export interface LevelPackMeta {
  packId: string;
  version: string;
  range: [number, number];
  levelCount: number;
  bundled: boolean;
  sha256: string;
  sizeBytes: number;
  url: string;
  /** 可选：该分包完整资源压缩包（内含本包全部主图 + 缩略图，供小程序按需 ZIP 下载与离线解压） */
  bundleUrl?: string;
  bundleSha256?: string;
  bundleSizeBytes?: number;
}

/**
 * 关卡分包下载体（cdn-dist/packs/pack-xxx.vX.Y.Z.json）
 */
export interface LevelPackPayload {
  schemaVersion: 1;
  packId: string;
  version: string;
  sha256: string;
  levels: VersionedLevelEntry[];
}

/**
 * 跨版本增量变更摘要（用于快速识别版本间新增/变更/移除的分包与失效关卡）
 */
export interface CatalogDeltaEntry {
  fromVersion: string;
  toVersion: string;
  addedPackIds: string[];
  updatedPackIds: string[];
  removedPackIds: string[];
  removedLevelIds: string[];
}

/**
 * 动态关卡版本主索引（CDN 根目录 catalog.index.json）
 */
export interface VersionedCatalogIndex {
  schemaVersion: 1;
  catalogVersion: string;
  minClientVersion: string;
  generatedAt: string;
  cdnBaseUrl: string;
  bundledCount: number;
  totalLevels: number;
  packs: LevelPackMeta[];
  deltas: CatalogDeltaEntry[];
  /** 可选：全量目录元数据压缩包（ZIP 模式一次拉取全部目录清单，避免 N 次单文件 JSON 请求） */
  metaBundleUrl?: string;
  metaBundleSha256?: string;
  metaBundleSizeBytes?: number;
}

/**
 * 客户端本地持久化缓存状态
 */
export interface LocalCatalogCacheState {
  catalogVersion: string;
  installedPacks: Record<
    string,
    {
      version: string;
      sha256: string;
      levels: VersionedLevelEntry[];
    }
  >;
  updatedAt: number;
}

export interface IncrementalSyncPlan {
  upToDate: boolean;
  fromVersion: string;
  toVersion: string;
  packsToDownload: LevelPackMeta[];
  packIdsToRemove: string[];
  removedLevelIds: string[];
  totalDownloadBytes: number;
}

export interface SyncProgressEvent {
  phase: 'bundled' | 'index' | 'packs' | 'done' | 'offline';
  percent: number;
  message: string;
  loadedPacks: number;
  totalPacks: number;
  loadedBytes: number;
  totalBytes: number;
}

/**
 * 语义化版本号比较（a > b 返回 1，a < b 返回 -1，相等返回 0）
 */
export function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * 拼接带版本号防旧缓存的 CDN 资源完整 URL
 */
export function resolveVersionedAssetUrl(
  cdnBaseUrl: string,
  relPath: string,
  assetVersion?: string
): string {
  const isAbs = /^https?:\/\//i.test(relPath);
  const base = cdnBaseUrl.replace(/\/+$/, '');
  const cleanRel = relPath.replace(/^\.?\//, '');
  const rawUrl = isAbs ? relPath : base ? `${base}/${cleanRel}` : `./${cleanRel}`;
  if (!assetVersion) return rawUrl;
  const sep = rawUrl.includes('?') ? '&' : '?';
  return `${rawUrl}${sep}v=${encodeURIComponent(assetVersion)}`;
}

/**
 * 根据本地已安装分包指纹与远端 catalog.index.json 计算最小增量下载计划：
 * - 本地已内置或已缓存且 version + sha256 均一致的分包直接跳过（0 字节下载）
 * - 仅拉取新增或版本/指纹变更的分包
 * - 自动清理远端已移除的废弃分包与关卡
 */
export function computeIncrementalSyncPlan(
  localState: LocalCatalogCacheState,
  remoteIndex: VersionedCatalogIndex
): IncrementalSyncPlan {
  const remotePackIds = new Set(remoteIndex.packs.map((p) => p.packId));
  const packsToDownload: LevelPackMeta[] = [];

  for (const remotePack of remoteIndex.packs) {
    const localPack = localState.installedPacks[remotePack.packId];
    const unchanged =
      localPack &&
      localPack.version === remotePack.version &&
      localPack.sha256 === remotePack.sha256 &&
      localPack.levels.length === remotePack.levelCount;

    if (!unchanged) {
      packsToDownload.push(remotePack);
    }
  }

  const packIdsToRemove = Object.keys(localState.installedPacks).filter(
    (pid) => !remotePackIds.has(pid)
  );

  // 汇总 delta 中显式下架的关卡 ID
  const removedLevelSet = new Set<string>();
  for (const delta of remoteIndex.deltas ?? []) {
    if (
      compareSemver(delta.fromVersion, localState.catalogVersion) >= 0 &&
      compareSemver(delta.toVersion, remoteIndex.catalogVersion) <= 0
    ) {
      for (const lid of delta.removedLevelIds ?? []) {
        removedLevelSet.add(lid);
      }
    }
  }

  const totalDownloadBytes = packsToDownload.reduce((sum, p) => sum + (p.sizeBytes || 0), 0);
  const upToDate =
    packsToDownload.length === 0 &&
    packIdsToRemove.length === 0 &&
    removedLevelSet.size === 0 &&
    localState.catalogVersion === remoteIndex.catalogVersion;

  return {
    upToDate,
    fromVersion: localState.catalogVersion,
    toVersion: remoteIndex.catalogVersion,
    packsToDownload,
    packIdsToRemove,
    removedLevelIds: [...removedLevelSet],
    totalDownloadBytes,
  };
}

/**
 * 将本次增量下载的分包应用到本地缓存状态，同时返回因 assetVersion 变更需要清除本地图片缓存的关卡 ID 列表
 */
export function applyIncrementalPacks(
  localState: LocalCatalogCacheState,
  remoteIndex: VersionedCatalogIndex,
  downloadedPacks: readonly LevelPackPayload[],
  plan: IncrementalSyncPlan
): {
  nextState: LocalCatalogCacheState;
  allLevels: VersionedLevelEntry[];
  invalidatedLevelIds: string[];
} {
  const prevAssetVersions = new Map<string, string>();
  for (const pack of Object.values(localState.installedPacks)) {
    for (const lvl of pack.levels) {
      prevAssetVersions.set(lvl.id, lvl.assetVersion);
    }
  }

  const nextInstalled: LocalCatalogCacheState['installedPacks'] = {
    ...localState.installedPacks,
  };

  for (const pid of plan.packIdsToRemove) {
    delete nextInstalled[pid];
  }

  for (const pack of downloadedPacks) {
    nextInstalled[pack.packId] = {
      version: pack.version,
      sha256: pack.sha256,
      levels: pack.levels,
    };
  }

  const removedSet = new Set(plan.removedLevelIds);
  const byId = new Map<string, VersionedLevelEntry>();
  const invalidatedLevelIds: string[] = [];

  for (const pack of Object.values(nextInstalled)) {
    for (const lvl of pack.levels) {
      if (removedSet.has(lvl.id)) continue;
      const oldVer = prevAssetVersions.get(lvl.id);
      if (oldVer && oldVer !== lvl.assetVersion) {
        invalidatedLevelIds.push(lvl.id);
      }
      byId.set(lvl.id, lvl);
    }
  }

  for (const rid of plan.removedLevelIds) {
    invalidatedLevelIds.push(rid);
  }

  const allLevels = [...byId.values()].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const nextState: LocalCatalogCacheState = {
    catalogVersion: remoteIndex.catalogVersion,
    installedPacks: nextInstalled,
    updatedAt: Date.now(),
  };

  return { nextState, allLevels, invalidatedLevelIds };
}
