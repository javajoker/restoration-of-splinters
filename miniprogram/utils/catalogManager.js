const core = require('../lib/core-bundle');
const bundledPack = require('../data/bundled-pack');
const cdnConfig = require('../data/cdn-config');
const storage = require('./storage');

const CATALOG_STATE_KEY = 'splinters_wx_catalog_state_v1';
const CACHE_DIR = `${wx.env.USER_DATA_PATH}/splinters_cache`;

let catalogState = null;
let allLevelsCache = [];
let levelByIdMap = new Map();
let lastRemoteIndex = null;

function ensureCacheDir() {
  const fs = wx.getFileSystemManager();
  try {
    fs.accessSync(CACHE_DIR);
  } catch {
    try {
      fs.mkdirSync(CACHE_DIR, true);
    } catch {
      // ignore if already created concurrently
    }
  }
}

function safeFileKey(levelId, assetVersion) {
  const cleanId = String(levelId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanVer = String(assetVersion || '1.0.0').replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `${cleanId}__v${cleanVer}.webp`;
}

function getCachedFilePath(level) {
  return `${CACHE_DIR}/${safeFileKey(level.id, level.assetVersion)}`;
}

function fileExists(filePath) {
  const fs = wx.getFileSystemManager();
  try {
    fs.accessSync(filePath);
    return true;
  } catch {
    return false;
  }
}

function rebuildLevelIndex() {
  const byId = new Map();
  if (catalogState && catalogState.installedPacks) {
    Object.values(catalogState.installedPacks).forEach((pack) => {
      (pack.levels || []).forEach((lvl) => {
        byId.set(lvl.id, lvl);
      });
    });
  }
  allLevelsCache = Array.from(byId.values()).sort((a, b) => (a.order || 0) - (b.order || 0));
  levelByIdMap = byId;
}

function createBaselineState() {
  return {
    catalogVersion: cdnConfig.bundledCatalogVersion || '1.0.0',
    installedPacks: {
      [bundledPack.packId]: {
        version: bundledPack.version,
        sha256: bundledPack.sha256,
        levels: bundledPack.levels,
      },
    },
    updatedAt: Date.now(),
  };
}

function initLocalBaseline() {
  ensureCacheDir();
  if (catalogState) return catalogState;

  try {
    const saved = wx.getStorageSync(CATALOG_STATE_KEY);
    if (saved && saved.installedPacks && saved.installedPacks[bundledPack.packId]) {
      catalogState = saved;
    } else {
      catalogState = createBaselineState();
    }
  } catch {
    catalogState = createBaselineState();
  }

  // 保证前 20 关内置基线始终完整可用（若主包有更新则优先以主包基线为准）
  const localBundled = catalogState.installedPacks[bundledPack.packId];
  if (
    !localBundled ||
    core.compareSemver(bundledPack.version, localBundled.version) > 0
  ) {
    catalogState.installedPacks[bundledPack.packId] = {
      version: bundledPack.version,
      sha256: bundledPack.sha256,
      levels: bundledPack.levels,
    };
  }

  rebuildLevelIndex();
  return catalogState;
}

function persistState() {
  try {
    wx.setStorageSync(CATALOG_STATE_KEY, catalogState);
  } catch {
    // ignore storage pressure
  }
}

function getCdnBaseUrl() {
  const cfg = storage.loadConfig();
  return (cfg.cdn_base_url || cdnConfig.defaultCdnBaseUrl || '').replace(/\/+$/, '');
}

function requestJson(url, timeout = 8000) {
  return new Promise((resolve, reject) => {
    wx.request({
      url,
      method: 'GET',
      dataType: 'json',
      timeout,
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data && typeof res.data === 'object') {
          resolve(res.data);
        } else {
          reject(new Error(`HTTP ${res.statusCode} (${url})`));
        }
      },
      fail(err) {
        reject(new Error(err && err.errMsg ? err.errMsg : '网络请求失败'));
      },
    });
  });
}

function evictInvalidatedImages(levelIds) {
  if (!levelIds || levelIds.length === 0) return;
  const fs = wx.getFileSystemManager();
  try {
    const files = fs.readdirSync(CACHE_DIR);
    const idPrefixes = levelIds.map((id) => `${String(id).replace(/[^a-zA-Z0-9_-]/g, '_')}__v`);
    files.forEach((fname) => {
      if (idPrefixes.some((p) => fname.startsWith(p))) {
        try {
          fs.unlinkSync(`${CACHE_DIR}/${fname}`);
        } catch {
          // ignore
        }
      }
    });
  } catch {
    // ignore
  }
}

function evictOlderVersionForLevel(level) {
  const fs = wx.getFileSystemManager();
  const keepName = safeFileKey(level.id, level.assetVersion);
  const prefix = `${String(level.id).replace(/[^a-zA-Z0-9_-]/g, '_')}__v`;
  try {
    const files = fs.readdirSync(CACHE_DIR);
    files.forEach((fname) => {
      if (fname.startsWith(prefix) && fname !== keepName) {
        try {
          fs.unlinkSync(`${CACHE_DIR}/${fname}`);
        } catch {
          // ignore
        }
      }
    });
  } catch {
    // ignore
  }
}

/**
 * 动态版本增量同步主流程：
 * 1. 先立即可用主包内置 20 关 + 本地已缓存分包；
 * 2. 请求 CDN catalog.index.json，对比各分包 version + sha256 计算最小增量下载计划；
 * 3. 仅下载新增/版本变更分包，版本一致时 0 字节跳过；
 * 4. 清理失效图片缓存，持久化最新分包状态。
 */
async function syncCatalog(onProgress) {
  initLocalBaseline();
  const emit = (ev) => {
    if (typeof onProgress === 'function') onProgress(ev);
  };

  emit({
    phase: 'bundled',
    percent: 12,
    message: `本地内置 ${bundledPack.levels.length} 关已就绪，正在核对远端版本…`,
    loadedPacks: 0,
    totalPacks: 0,
    loadedBytes: 0,
    totalBytes: 0,
  });

  const cdnBase = getCdnBaseUrl();
  const indexUrl = `${cdnBase}/${cdnConfig.indexPath}?t=${Date.now()}`;

  let remoteIndex;
  try {
    emit({
      phase: 'index',
      percent: 22,
      message: '正在连接 CDN 拉取动态关卡版本索引…',
      loadedPacks: 0,
      totalPacks: 0,
      loadedBytes: 0,
      totalBytes: 0,
    });
    remoteIndex = await requestJson(indexUrl, 7000);
    if (!remoteIndex || !Array.isArray(remoteIndex.packs)) {
      throw new Error('catalog.index.json 格式无效');
    }
    lastRemoteIndex = remoteIndex;
  } catch (err) {
    emit({
      phase: 'offline',
      percent: 100,
      message: `离线模式：当前可游玩本地 ${allLevelsCache.length} 关（${err.message}）`,
      loadedPacks: 0,
      totalPacks: 0,
      loadedBytes: 0,
      totalBytes: 0,
    });
    return {
      ok: false,
      offline: true,
      error: err.message,
      catalogVersion: catalogState.catalogVersion,
      totalLevels: allLevelsCache.length,
      downloadedPackCount: 0,
      downloadedBytes: 0,
    };
  }

  const plan = core.computeIncrementalSyncPlan(catalogState, remoteIndex);
  if (plan.upToDate) {
    emit({
      phase: 'done',
      percent: 100,
      message: `馆藏目录已是最新 v${remoteIndex.catalogVersion}（共 ${allLevelsCache.length} 关，0 字节增量）`,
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
      totalLevels: allLevelsCache.length,
      downloadedPackCount: 0,
      downloadedBytes: 0,
    };
  }

  const totalPacks = plan.packsToDownload.length;
  const totalBytes = Math.max(1, plan.totalDownloadBytes);
  let loadedBytes = 0;
  const downloadedPacks = [];

  for (let i = 0; i < totalPacks; i++) {
    const meta = plan.packsToDownload[i];
    const packUrl = core.resolveVersionedAssetUrl(cdnBase, meta.url, meta.version);
    const pctBefore = 25 + Math.round((i / Math.max(1, totalPacks)) * 68);
    emit({
      phase: 'packs',
      percent: pctBefore,
      message: `增量同步分包 ${meta.packId} (v${meta.version} · ${i + 1}/${totalPacks})…`,
      loadedPacks: i,
      totalPacks,
      loadedBytes,
      totalBytes,
    });

    const payload = await requestJson(packUrl, 12000);
    downloadedPacks.push(payload);
    loadedBytes += meta.sizeBytes || 0;

    const pctAfter = 25 + Math.round(((i + 1) / Math.max(1, totalPacks)) * 68);
    emit({
      phase: 'packs',
      percent: pctAfter,
      message: `已完成分包 ${meta.packId}（${i + 1}/${totalPacks}）`,
      loadedPacks: i + 1,
      totalPacks,
      loadedBytes,
      totalBytes,
    });
  }

  const applied = core.applyIncrementalPacks(catalogState, remoteIndex, downloadedPacks, plan);
  catalogState = applied.nextState;
  persistState();
  rebuildLevelIndex();
  evictInvalidatedImages(applied.invalidatedLevelIds);

  emit({
    phase: 'done',
    percent: 100,
    message: `增量更新完成！目录 v${catalogState.catalogVersion}（共 ${allLevelsCache.length} 关）`,
    loadedPacks: totalPacks,
    totalPacks,
    loadedBytes,
    totalBytes,
  });

  return {
    ok: true,
    offline: false,
    upToDate: false,
    catalogVersion: catalogState.catalogVersion,
    totalLevels: allLevelsCache.length,
    downloadedPackCount: totalPacks,
    downloadedBytes: loadedBytes,
    invalidatedCount: applied.invalidatedLevelIds.length,
  };
}

function getAllLevels() {
  initLocalBaseline();
  return allLevelsCache;
}

function getLevelById(id) {
  initLocalBaseline();
  return levelByIdMap.get(id) || null;
}

function getCatalogMeta() {
  initLocalBaseline();
  const bundledCount = allLevelsCache.filter((l) => l.bundled).length;
  return {
    catalogVersion: catalogState.catalogVersion,
    totalLevels: allLevelsCache.length,
    bundledCount,
    remoteCount: Math.max(0, allLevelsCache.length - bundledCount),
    cdnBaseUrl: getCdnBaseUrl(),
    lastRemoteVersion: lastRemoteIndex ? lastRemoteIndex.catalogVersion : catalogState.catalogVersion,
  };
}

function getLevelCacheStatus(level) {
  if (!level) return 'cloud';
  if (level.bundled && String(level.imageUrl).startsWith('assets/bundled/')) {
    return 'bundled';
  }
  return fileExists(getCachedFilePath(level)) ? 'cached' : 'cloud';
}

function getThumbUrl(level) {
  if (!level) return '';
  if (level.bundled && String(level.thumbUrl || '').startsWith('assets/bundled/')) {
    return `/${level.thumbUrl}`;
  }
  const cdnBase = getCdnBaseUrl();
  return core.resolveVersionedAssetUrl(cdnBase, level.thumbUrl || level.imageUrl, level.assetVersion);
}

/**
 * 加载单个关卡主图资源，并实时回调 0~100% 进度：
 * - 前 20 关主包内置资源：0ms 秒开；
 * - 已缓存 CDN 关卡（版本号匹配）：0ms 秒开；
 * - 未缓存或新版本 CDN 关卡：wx.downloadFile 实时回报 progress + 写入 USER_DATA_PATH 持久缓存。
 */
function ensureLevelImage(level, onProgress) {
  initLocalBaseline();
  const report = (percent, label, downloadedKB = 0, totalKB = 0) => {
    if (typeof onProgress === 'function') {
      onProgress({ percent, label, downloadedKB, totalKB });
    }
  };

  if (level.bundled && String(level.imageUrl).startsWith('assets/bundled/')) {
    const localPkgPath = `/${level.imageUrl}`;
    report(100, '内置主包资源秒开', 0, 0);
    return Promise.resolve({
      localPath: localPkgPath,
      source: 'bundled',
    });
  }

  const cachedPath = getCachedFilePath(level);
  if (fileExists(cachedPath)) {
    report(100, `本地缓存命中 (v${level.assetVersion || '1.1.0'})`, 0, 0);
    return Promise.resolve({
      localPath: cachedPath,
      source: 'cached',
    });
  }

  const cdnBase = getCdnBaseUrl();
  const remoteUrl = core.resolveVersionedAssetUrl(cdnBase, level.imageUrl, level.assetVersion);
  report(5, '正在向 CDN 请求高清文物原图…', 0, 0);

  return new Promise((resolve, reject) => {
    const task = wx.downloadFile({
      url: remoteUrl,
      timeout: 15000,
      success(res) {
        if (res.statusCode !== 200 || !res.tempFilePath) {
          reject(new Error(`CDN 下载失败 (HTTP ${res.statusCode})`));
          return;
        }
        report(96, '正在校验并写入本地持久缓存…', 0, 0);
        const fs = wx.getFileSystemManager();
        try {
          ensureCacheDir();
          fs.saveFileSync(res.tempFilePath, cachedPath);
          evictOlderVersionForLevel(level);
          report(100, '资源加载完成，准备进入修复台', 0, 0);
          resolve({
            localPath: cachedPath,
            source: 'cdn',
          });
        } catch {
          // 存储空间满时回退使用临时路径，保证可玩性
          report(100, '资源加载完成', 0, 0);
          resolve({
            localPath: res.tempFilePath,
            source: 'cdn-temp',
          });
        }
      },
      fail(err) {
        reject(new Error(err && err.errMsg ? err.errMsg : '网络异常，无法下载关卡资源'));
      },
    });

    if (task && typeof task.onProgressUpdate === 'function') {
      task.onProgressUpdate((p) => {
        const pct = Math.max(5, Math.min(95, p.progress || 0));
        const downKB = Math.round((p.totalBytesWritten || 0) / 1024);
        const totalKB = Math.round((p.totalBytesExpectedToWrite || 0) / 1024);
        const detail =
          totalKB > 0
            ? `正在从 CDN 下载高清文物 (${downKB} KB / ${totalKB} KB)…`
            : `正在从 CDN 下载高清文物 (${pct}%)…`;
        report(pct, detail, downKB, totalKB);
      });
    }
  });
}

function clearImageCache() {
  const fs = wx.getFileSystemManager();
  let removed = 0;
  try {
    const files = fs.readdirSync(CACHE_DIR);
    files.forEach((f) => {
      try {
        fs.unlinkSync(`${CACHE_DIR}/${f}`);
        removed++;
      } catch {
        // ignore
      }
    });
  } catch {
    // ignore
  }
  return removed;
}

module.exports = {
  initLocalBaseline,
  syncCatalog,
  getAllLevels,
  getLevelById,
  getCatalogMeta,
  getLevelCacheStatus,
  getThumbUrl,
  ensureLevelImage,
  clearImageCache,
};
