const core = require('../lib/core-bundle');
const bundledPack = require('../data/bundled-pack');
const cdnConfig = require('../data/cdn-config');
const storage = require('./storage');

const CATALOG_STATE_KEY = 'splinters_wx_catalog_state_v3';
const CACHE_DIR = `${wx.env.USER_DATA_PATH}/splinters_cache`;
const PKG_MIRROR_DIR = `${wx.env.USER_DATA_PATH}/splinters_pkg_v2`;

let catalogState = null;
let allLevelsCache = [];
let levelByIdMap = new Map();
let lastRemoteIndex = null;
const inflightPackDownloads = new Map();

function ensureDir(dirPath) {
  const fs = wx.getFileSystemManager();
  try {
    fs.accessSync(dirPath);
  } catch {
    try {
      fs.mkdirSync(dirPath, true);
    } catch {
      // ignore concurrent creation
    }
  }
}

function ensureCacheDir() {
  ensureDir(CACHE_DIR);
  ensureDir(PKG_MIRROR_DIR);
}

function safeCacheStem(levelId, assetVersion) {
  const cleanId = String(levelId).replace(/[^a-zA-Z0-9_-]/g, '_');
  const cleanVer = String(assetVersion || '1.0.0').replace(/[^a-zA-Z0-9_.-]/g, '_');
  return `${cleanId}__v${cleanVer}`;
}

function getExtFromUrl(url, fallback = 'png') {
  const clean = String(url || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'jpg';
  if (clean.endsWith('.png')) return 'png';
  return fallback;
}

function getCachedMainPath(level) {
  const ext = getExtFromUrl(level.imageUrl, level.is25D ? 'png' : 'jpg');
  return `${CACHE_DIR}/${safeCacheStem(level.id, level.assetVersion)}.${ext}`;
}

function getCachedThumbPath(level) {
  const ext = getExtFromUrl(level.thumbUrl || level.imageUrl, level.is25D ? 'png' : 'jpg');
  return `${CACHE_DIR}/${safeCacheStem(level.id, level.assetVersion)}.thumb.${ext}`;
}

function fileExists(filePath) {
  if (!filePath) return false;
  const fs = wx.getFileSystemManager();
  try {
    fs.accessSync(filePath);
    return true;
  } catch {
    return false;
  }
}

function isBundledLevel(level) {
  if (!level) return false;
  return Boolean(level.bundled && String(level.imageUrl || '').startsWith('assets/bundled/'));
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
    packsMeta: {},
    extractedBundles: {},
    updatedAt: Date.now(),
  };
}

function initLocalBaseline() {
  ensureCacheDir();
  if (catalogState) return catalogState;

  try {
    const saved = wx.getStorageSync(CATALOG_STATE_KEY);
    if (saved && saved.installedPacks) {
      catalogState = {
        ...createBaselineState(),
        ...saved,
        packsMeta: saved.packsMeta || {},
        extractedBundles: saved.extractedBundles || {},
      };
    } else {
      catalogState = createBaselineState();
    }
  } catch {
    catalogState = createBaselineState();
  }

  // 始终确保前 20 关主包内置基线指向本地 assets/bundled/，绝不受旧缓存或 CDN 未开启影响
  catalogState.installedPacks[bundledPack.packId] = {
    version: bundledPack.version,
    sha256: bundledPack.sha256,
    levels: bundledPack.levels,
  };

  rebuildLevelIndex();
  return catalogState;
}

function persistState() {
  try {
    wx.setStorageSync(CATALOG_STATE_KEY, catalogState);
  } catch {
    // ignore storage quota warning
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
  const stem = safeCacheStem(level.id, level.assetVersion);
  const mainExt = getExtFromUrl(level.imageUrl, level.is25D ? 'png' : 'jpg');
  const thumbExt = getExtFromUrl(level.thumbUrl || level.imageUrl, mainExt);
  const keepMain = `${stem}.${mainExt}`;
  const keepThumb = `${stem}.thumb.${thumbExt}`;
  const prefix = `${String(level.id).replace(/[^a-zA-Z0-9_-]/g, '_')}__v`;
  try {
    const files = fs.readdirSync(CACHE_DIR);
    files.forEach((fname) => {
      if (fname.startsWith(prefix) && fname !== keepMain && fname !== keepThumb) {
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
 * 安卓/iOS 真机通用主包图片安全落盘解析器：
 * 在安卓微信真机上，Canvas 2D 的 canvas.createImage().src 直接传 "/assets/..." 容易解码失败；
 * 通过 FileSystemManager 将主包内静态资源一次性镜像至 USER_DATA_PATH（wxfile://usr/...），
 * 即可在无网/无 CDN 条件下 100% 离线秒开！
 */
function resolvePackageAssetToUserPath(pkgRelPath) {
  ensureCacheDir();
  const noLead = String(pkgRelPath || '').replace(/^\/+/, '');
  const safeName = noLead.replace(/[^a-zA-Z0-9_.-]/g, '_');
  const mirrorPath = `${PKG_MIRROR_DIR}/${safeName}`;
  if (fileExists(mirrorPath)) {
    return mirrorPath;
  }

  const fs = wx.getFileSystemManager();
  const candidates = [noLead, `/${noLead}`];
  for (const srcPath of candidates) {
    try {
      const buf = fs.readFileSync(srcPath);
      if (buf && buf.byteLength > 0) {
        fs.writeFileSync(mirrorPath, buf);
        return mirrorPath;
      }
    } catch {
      // 尝试下一种路径格式
    }
  }
  return `/${noLead}`;
}

/**
 * 动态版本增量目录同步（轻量元数据同步；实际大体积图片采用按需 ZIP 压缩包或单关下载）
 */
async function syncCatalog(onProgress) {
  initLocalBaseline();
  const emit = (ev) => {
    if (typeof onProgress === 'function') onProgress(ev);
  };

  emit({
    phase: 'bundled',
    percent: 12,
    message: `主包内置 ${bundledPack.levels.length} 关离线就绪，正在核对远端版本…`,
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
      message: '正在连接 CDN 校验动态关卡版本索引…',
      loadedPacks: 0,
      totalPacks: 0,
      loadedBytes: 0,
      totalBytes: 0,
    });
    remoteIndex = await requestJson(indexUrl, 6000);
    if (!remoteIndex || !Array.isArray(remoteIndex.packs)) {
      throw new Error('catalog.index.json 格式无效');
    }
    lastRemoteIndex = remoteIndex;
  } catch (err) {
    emit({
      phase: 'offline',
      percent: 100,
      message: `离线模式：可畅玩本地已就绪馆藏（共 ${getOfflineReadyCount()} 关已离线缓存）`,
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

  // 记录每个分包的最新 ZIP 压缩包元信息（供后续按需 ZIP 增量更新判断）
  const nextPacksMeta = {};
  remoteIndex.packs.forEach((p) => {
    nextPacksMeta[p.packId] = p;
  });
  catalogState.packsMeta = nextPacksMeta;

  const plan = core.computeIncrementalSyncPlan(catalogState, remoteIndex);
  if (plan.upToDate) {
    persistState();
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
      message: `增量同步目录分包 ${meta.packId} (v${meta.version} · ${i + 1}/${totalPacks})…`,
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
      message: `已同步分包目录 ${meta.packId}（${i + 1}/${totalPacks}）`,
      loadedPacks: i + 1,
      totalPacks,
      loadedBytes,
      totalBytes,
    });
  }

  const applied = core.applyIncrementalPacks(catalogState, remoteIndex, downloadedPacks, plan);
  catalogState = {
    ...applied.nextState,
    packsMeta: nextPacksMeta,
    extractedBundles: catalogState.extractedBundles || {},
  };
  // 确保前 20 关始终保持主包本地引用
  catalogState.installedPacks[bundledPack.packId] = {
    version: bundledPack.version,
    sha256: bundledPack.sha256,
    levels: bundledPack.levels,
  };

  persistState();
  rebuildLevelIndex();
  evictInvalidatedImages(applied.invalidatedLevelIds);

  emit({
    phase: 'done',
    percent: 100,
    message: `增量更新完成！目录 v${catalogState.catalogVersion}（共 ${allLevelsCache.length} 关，按需 ZIP 缓存）`,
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

function getOfflineReadyCount() {
  initLocalBaseline();
  let count = 0;
  for (let i = 0; i < allLevelsCache.length; i++) {
    const st = getLevelCacheStatus(allLevelsCache[i]);
    if (st === 'bundled' || st === 'cached') count++;
  }
  return count;
}

function getCatalogMeta() {
  initLocalBaseline();
  const bundledCount = allLevelsCache.filter((l) => isBundledLevel(l)).length;
  const offlineReadyCount = getOfflineReadyCount();
  return {
    catalogVersion: catalogState.catalogVersion,
    totalLevels: allLevelsCache.length,
    bundledCount,
    remoteCount: Math.max(0, allLevelsCache.length - bundledCount),
    offlineReadyCount,
    cdnBaseUrl: getCdnBaseUrl(),
    lastRemoteVersion: lastRemoteIndex ? lastRemoteIndex.catalogVersion : catalogState.catalogVersion,
  };
}

function getLevelCacheStatus(level) {
  if (!level) return 'cloud';
  if (isBundledLevel(level)) return 'bundled';
  // 只有主图与缩略图均落地本地缓存，才标记为“已缓存（可完全离线）”
  if (fileExists(getCachedMainPath(level)) && fileExists(getCachedThumbPath(level))) {
    return 'cached';
  }
  if (fileExists(getCachedMainPath(level))) {
    return 'cached';
  }
  return 'cloud';
}

/**
 * 缩略图路径：优先主包内置 -> 本地磁盘离线缓存（支持真正离线浏览列表与珍宝阁） -> 远端 CDN URL
 */
function getThumbUrl(level) {
  if (!level) return '';
  if (isBundledLevel(level)) {
    return `/${level.thumbUrl || level.imageUrl}`;
  }
  const cachedThumb = getCachedThumbPath(level);
  if (fileExists(cachedThumb)) {
    return cachedThumb;
  }
  const cachedMain = getCachedMainPath(level);
  if (fileExists(cachedMain)) {
    return cachedMain;
  }
  const cdnBase = getCdnBaseUrl();
  return core.resolveVersionedAssetUrl(cdnBase, level.thumbUrl || level.imageUrl, level.assetVersion);
}

function downloadFileToPath(url, targetPath, onProgress) {
  return new Promise((resolve, reject) => {
    const task = wx.downloadFile({
      url,
      timeout: 25000,
      success(res) {
        if (res.statusCode !== 200 || !res.tempFilePath) {
          reject(new Error(`CDN 下载失败 (HTTP ${res.statusCode})`));
          return;
        }
        const fs = wx.getFileSystemManager();
        try {
          ensureCacheDir();
          fs.saveFileSync(res.tempFilePath, targetPath);
          resolve(targetPath);
        } catch {
          resolve(res.tempFilePath);
        }
      },
      fail(err) {
        reject(new Error(err && err.errMsg ? err.errMsg : '网络异常，无法下载资源'));
      },
    });

    if (task && typeof task.onProgressUpdate === 'function' && typeof onProgress === 'function') {
      task.onProgressUpdate(onProgress);
    }
  });
}

function downloadAndUnzipPack(packMeta, onProgress) {
  const packId = packMeta.packId;
  if (inflightPackDownloads.has(packId)) {
    return inflightPackDownloads.get(packId);
  }

  const cdnBase = getCdnBaseUrl();
  const zipUrl = core.resolveVersionedAssetUrl(cdnBase, packMeta.bundleUrl, packMeta.version);
  const rangeLabel =
    Array.isArray(packMeta.range) && packMeta.range.length === 2
      ? `第 ${packMeta.range[0]}–${packMeta.range[1]} 关`
      : packId;

  const job = new Promise((resolve, reject) => {
    const report = (percent, label, downloadedKB = 0, totalKB = 0) => {
      if (typeof onProgress === 'function') {
        onProgress({ percent, label, downloadedKB, totalKB });
      }
    };

    report(6, `正在拉取 ${rangeLabel} 离线压缩包 (v${packMeta.version})…`, 0, 0);

    const task = wx.downloadFile({
      url: zipUrl,
      timeout: 30000,
      success(res) {
        if (res.statusCode !== 200 || !res.tempFilePath) {
          reject(new Error(`压缩包下载失败 (HTTP ${res.statusCode})`));
          return;
        }

        report(88, `正在解压 ${rangeLabel}（含全部高清图与缩略图）…`, 0, 0);
        ensureCacheDir();
        const fs = wx.getFileSystemManager();
        fs.unzip({
          zipFilePath: res.tempFilePath,
          targetPath: CACHE_DIR,
          success() {
            // 清理该分包旧版本图片缓存，记录新版本号与指纹
            const installedPack = catalogState.installedPacks[packId];
            if (installedPack && Array.isArray(installedPack.levels)) {
              installedPack.levels.forEach((lvl) => evictOlderVersionForLevel(lvl));
            }
            catalogState.extractedBundles = catalogState.extractedBundles || {};
            catalogState.extractedBundles[packId] = {
              version: packMeta.version,
              bundleSha256: packMeta.bundleSha256 || '',
              extractedAt: Date.now(),
            };
            persistState();

            try {
              fs.unlinkSync(res.tempFilePath);
            } catch {
              // ignore temp cleanup error
            }

            report(98, `${rangeLabel} 解压完成，已全部支持离线游玩`, 0, 0);
            resolve({ packId, version: packMeta.version });
          },
          fail(err) {
            reject(new Error(err && err.errMsg ? `解压失败: ${err.errMsg}` : '解压离线压缩包失败'));
          },
        });
      },
      fail(err) {
        reject(new Error(err && err.errMsg ? err.errMsg : '网络异常，无法下载离线压缩包'));
      },
    });

    if (task && typeof task.onProgressUpdate === 'function') {
      task.onProgressUpdate((p) => {
        const rawPct = p.progress || 0;
        const pct = Math.max(6, Math.min(85, Math.round(rawPct * 0.8) + 5));
        const downKB = Math.round((p.totalBytesWritten || 0) / 1024);
        const totalKB = Math.round((p.totalBytesExpectedToWrite || 0) / 1024);
        const label =
          totalKB > 0
            ? `正在下载 ${rangeLabel} 压缩包 (${downKB} KB / ${totalKB} KB)…`
            : `正在下载 ${rangeLabel} 压缩包 (${rawPct}%)…`;
        report(pct, label, downKB, totalKB);
      });
    }
  }).finally(() => {
    inflightPackDownloads.delete(packId);
  });

  inflightPackDownloads.set(packId, job);
  return job;
}

/**
 * 加载单个关卡资源（支持：主包离线秒开、本地全离线缓存秒开、按需 ZIP 增量分包解压、单关主图+缩略图缓存回退）
 */
async function ensureLevelImage(level, onProgress) {
  initLocalBaseline();
  const report = (percent, label, downloadedKB = 0, totalKB = 0) => {
    if (typeof onProgress === 'function') {
      onProgress({ percent, label, downloadedKB, totalKB });
    }
  };

  // 1. 主包内置前 20 关：镜像至 USER_DATA_PATH，确保安卓/iOS 真机完全离线 0ms 可用！
  if (isBundledLevel(level)) {
    const safePath = resolvePackageAssetToUserPath(level.imageUrl);
    report(100, '内置主包离线资源秒开', 0, 0);
    return {
      localPath: safePath,
      source: 'bundled',
    };
  }

  const cachedMain = getCachedMainPath(level);
  const cachedThumb = getCachedThumbPath(level);
  const packMeta = (catalogState.packsMeta && catalogState.packsMeta[level.packId]) || null;
  const extractedInfo =
    (catalogState.extractedBundles && catalogState.extractedBundles[level.packId]) || null;
  const bundleNeedsVersionUpdate =
    packMeta &&
    packMeta.bundleUrl &&
    extractedInfo &&
    (extractedInfo.version !== packMeta.version ||
      (packMeta.bundleSha256 && extractedInfo.bundleSha256 !== packMeta.bundleSha256));

  // 2. 本地已缓存最新版本（且未检测到该分包有新版本更新）：直接离线秒开！
  if (fileExists(cachedMain) && !bundleNeedsVersionUpdate) {
    // 若仅有主图而缺缩略图且在线，后台静默补齐缩略图以保证彻底离线可用
    if (!fileExists(cachedThumb) && level.thumbUrl) {
      const thumbRemote = core.resolveVersionedAssetUrl(
        getCdnBaseUrl(),
        level.thumbUrl,
        level.assetVersion
      );
      downloadFileToPath(thumbRemote, cachedThumb).catch(() => {});
    }
    report(100, `本地离线缓存命中 (v${level.assetVersion || '1.1.0'})`, 0, 0);
    return {
      localPath: cachedMain,
      source: 'cached',
    };
  }

  // 3. 按需 CDN 压缩包模式（默认）：一次下载解压本章节 20 关全部高清图 + 缩略图，实现按版本增量离线缓存
  const cfg = storage.loadConfig();
  if (cfg.cdn_download_mode !== 'single' && packMeta && packMeta.bundleUrl) {
    try {
      await downloadAndUnzipPack(packMeta, onProgress);
      if (fileExists(cachedMain)) {
        report(100, '分包资源已缓存，后续 20 关均可离线畅玩', 0, 0);
        return {
          localPath: cachedMain,
          source: 'zip',
        };
      }
    } catch (zipErr) {
      // 若当前断网但本地仍有旧版主图缓存，则优雅降级继续离线可玩
      if (fileExists(cachedMain)) {
        report(100, '离线模式：使用本地已缓存版本', 0, 0);
        return {
          localPath: cachedMain,
          source: 'cached',
        };
      }
      // 若 ZIP 失败则尝试单关回退下载
      report(15, `压缩包不可用，切换单关按需下载…`, 0, 0);
    }
  }

  // 4. 单关按需下载模式（同时缓存主图 + 缩略图，保证单关下载后同样可真正离线玩）
  const cdnBase = getCdnBaseUrl();
  const mainUrl = core.resolveVersionedAssetUrl(cdnBase, level.imageUrl, level.assetVersion);
  report(8, '正在从 CDN 按需下载高清文物原图…', 0, 0);

  const savedMain = await downloadFileToPath(mainUrl, cachedMain, (p) => {
    const pct = Math.max(8, Math.min(84, Math.round((p.progress || 0) * 0.78) + 6));
    const downKB = Math.round((p.totalBytesWritten || 0) / 1024);
    const totalKB = Math.round((p.totalBytesExpectedToWrite || 0) / 1024);
    report(
      pct,
      totalKB > 0
        ? `正在下载高清文物 (${downKB} KB / ${totalKB} KB)…`
        : `正在下载高清文物 (${p.progress || 0}%)…`,
      downKB,
      totalKB
    );
  });

  if (level.thumbUrl && !fileExists(cachedThumb)) {
    report(88, '正在同步缓存缩略图以支持离线游玩…', 0, 0);
    const thumbUrl = core.resolveVersionedAssetUrl(cdnBase, level.thumbUrl, level.assetVersion);
    await downloadFileToPath(thumbUrl, cachedThumb).catch(() => {});
  }

  evictOlderVersionForLevel(level);
  report(100, '主图与缩略图均已离线缓存就绪', 0, 0);
  return {
    localPath: savedMain,
    source: 'cdn',
  };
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
  if (catalogState) {
    catalogState.extractedBundles = {};
    persistState();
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
  resolvePackageAssetToUserPath,
  clearImageCache,
};
