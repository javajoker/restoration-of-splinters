const core = require('../lib/core-bundle');
const bundledPack = require('../data/bundled-pack');
const cdnConfig = require('../data/cdn-config');
const storage = require('./storage');

const CATALOG_STATE_KEY = 'splinters_wx_catalog_state_v3';
const CACHE_DIR = `${wx.env.USER_DATA_PATH}/splinters_cache`;
const META_DIR = `${wx.env.USER_DATA_PATH}/splinters_meta`;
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
  ensureDir(META_DIR);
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

function isZipMode() {
  const cfg = storage.loadConfig();
  return cfg.cdn_download_mode !== 'single';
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
      // try next format
    }
  }
  return `/${noLead}`;
}

/**
 * 通过 1 个目录元数据 ZIP 压缩包一次性拉取所有变更分包的 JSON（避免 N 次单文件请求！）
 */
function downloadAndExtractMetaBundle(cdnBase, remoteIndex, packsToDownload, onProgress) {
  return new Promise((resolve, reject) => {
    const zipUrl = core.resolveVersionedAssetUrl(
      cdnBase,
      remoteIndex.metaBundleUrl,
      remoteIndex.catalogVersion
    );
    const totalBytes = remoteIndex.metaBundleSizeBytes || 0;

    if (typeof onProgress === 'function') {
      onProgress({
        phase: 'packs',
        percent: 32,
        message: `ZIP 模式：正在拉取全量目录压缩包 (v${remoteIndex.catalogVersion})…`,
        loadedPacks: 0,
        totalPacks: packsToDownload.length,
        loadedBytes: 0,
        totalBytes,
      });
    }

    const task = wx.downloadFile({
      url: zipUrl,
      timeout: 20000,
      success(res) {
        if (res.statusCode !== 200 || !res.tempFilePath) {
          reject(new Error(`目录压缩包下载失败 (HTTP ${res.statusCode})`));
          return;
        }
        ensureCacheDir();
        const fs = wx.getFileSystemManager();
        fs.unzip({
          zipFilePath: res.tempFilePath,
          targetPath: META_DIR,
          success() {
            try {
              const payloads = [];
              for (const meta of packsToDownload) {
                const fname = String(meta.url || '').split('/').pop();
                const jsonText = fs.readFileSync(`${META_DIR}/${fname}`, 'utf8');
                payloads.push(JSON.parse(jsonText));
              }
              try {
                fs.unlinkSync(res.tempFilePath);
              } catch {
                // ignore
              }
              resolve({
                payloads,
                downloadedBytes: totalBytes || 0,
              });
            } catch (readErr) {
              reject(new Error(`解析目录压缩包失败: ${readErr.message || readErr}`));
            }
          },
          fail(err) {
            reject(new Error(err && err.errMsg ? `解压目录压缩包失败: ${err.errMsg}` : '解压失败'));
          },
        });
      },
      fail(err) {
        reject(new Error(err && err.errMsg ? err.errMsg : '网络异常，无法下载目录压缩包'));
      },
    });

    if (task && typeof task.onProgressUpdate === 'function' && typeof onProgress === 'function') {
      task.onProgressUpdate((p) => {
        const pct = Math.max(32, Math.min(84, 32 + Math.round((p.progress || 0) * 0.52)));
        onProgress({
          phase: 'packs',
          percent: pct,
          message: `ZIP 模式：正在下载目录压缩包 (${p.progress || 0}%)…`,
          loadedPacks: 0,
          totalPacks: packsToDownload.length,
          loadedBytes: p.totalBytesWritten || 0,
          totalBytes: p.totalBytesExpectedToWrite || totalBytes,
        });
      });
    }
  });
}

/**
 * 动态版本增量目录同步：
 * - ZIP 模式下（默认）：
 *   1. 请求 catalog.index.json；
 *   2. 目录有变更时仅拉取 1 个 catalog-all.vX.Y.Z.zip 解压全部清单（零单文件 JSON 轮询）；
 *   3. 默认增量抓取全部缺失或版本/SHA-256 变更的远程章节 ZIP 并解压至本地缓存（已最新章节 0 字节跳过），
 *      支持 opts.shouldAbort() 随时中断并保留已完成章节，下次开机无缝续传！
 * - 单文件模式下：仅按需拉取变更分包的 JSON（不拉取任何 ZIP）。
 */
async function syncCatalog(onProgress, opts = {}) {
  initLocalBaseline();
  const emit = (ev) => {
    if (typeof onProgress === 'function') onProgress(ev);
  };
  const fetchAllBundles = opts.fetchAllBundles !== false;
  const shouldAbort = typeof opts.shouldAbort === 'function' ? opts.shouldAbort : () => false;

  emit({
    phase: 'bundled',
    percent: 8,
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
      percent: 16,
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
      mode: isZipMode() ? 'zip' : 'single',
      catalogVersion: catalogState.catalogVersion,
      totalLevels: allLevelsCache.length,
      downloadedPackCount: 0,
      updatedBundleCount: 0,
      skippedBundleCount: 0,
      downloadedBytes: 0,
    };
  }

  const nextPacksMeta = {};
  remoteIndex.packs.forEach((p) => {
    nextPacksMeta[p.packId] = p;
  });
  catalogState.packsMeta = nextPacksMeta;

  const plan = core.computeIncrementalSyncPlan(catalogState, remoteIndex);
  let downloadedPackCount = 0;
  let loadedBytes = 0;
  let invalidatedCount = 0;

  if (!plan.upToDate) {
    const totalPacks = plan.packsToDownload.length;
    let downloadedPacks = [];

    // ZIP 模式：通过单个 catalog-all.vX.Y.Z.zip 一次完成全部目录更新（绝不发 N 次单文件 JSON 请求！）
    if (isZipMode() && remoteIndex.metaBundleUrl && totalPacks > 0) {
      const zipRes = await downloadAndExtractMetaBundle(
        cdnBase,
        remoteIndex,
        plan.packsToDownload,
        (ev) => {
          emit({
            ...ev,
            percent: Math.min(24, Math.max(18, Math.round(18 + ((ev.percent - 32) / 52) * 6))),
          });
        }
      );
      downloadedPacks = zipRes.payloads;
      loadedBytes += zipRes.downloadedBytes;
      downloadedPackCount = totalPacks;
    } else {
      const totalBytes = Math.max(1, plan.totalDownloadBytes);
      for (let i = 0; i < totalPacks; i++) {
        const meta = plan.packsToDownload[i];
        const packUrl = core.resolveVersionedAssetUrl(cdnBase, meta.url, meta.version);
        const pctBefore = 25 + Math.round((i / Math.max(1, totalPacks)) * 68);
        emit({
          phase: 'packs',
          percent: pctBefore,
          message: `单文件模式：同步分包 ${meta.packId} (v${meta.version} · ${i + 1}/${totalPacks})…`,
          loadedPacks: i,
          totalPacks,
          loadedBytes,
          totalBytes,
        });

        const payload = await requestJson(packUrl, 12000);
        downloadedPacks.push(payload);
        loadedBytes += meta.sizeBytes || 0;
        downloadedPackCount++;
      }
    }

    const applied = core.applyIncrementalPacks(catalogState, remoteIndex, downloadedPacks, plan);
    catalogState = {
      ...applied.nextState,
      packsMeta: nextPacksMeta,
      extractedBundles: catalogState.extractedBundles || {},
    };
    catalogState.installedPacks[bundledPack.packId] = {
      version: bundledPack.version,
      sha256: bundledPack.sha256,
      levels: bundledPack.levels,
    };
    invalidatedCount = applied.invalidatedLevelIds.length;
    evictInvalidatedImages(applied.invalidatedLevelIds);
    persistState();
    rebuildLevelIndex();
  } else {
    persistState();
  }

  // ZIP 模式下：按版本/SHA-256 增量抓取全部未下载或有新版本更新的章节 ZIP（已最新章节 0 字节跳过！）
  let updatedBundleCount = 0;
  let skippedBundleCount = 0;
  let abortedEarly = false;
  let bundleFailError = '';

  if (isZipMode()) {
    const remoteZipPacks = remoteIndex.packs.filter((p) => !p.bundled && p.bundleUrl);
    const bundlesToFetch = [];

    for (const meta of remoteZipPacks) {
      const localExtracted =
        catalogState.extractedBundles && catalogState.extractedBundles[meta.packId];
      const installedPack = catalogState.installedPacks && catalogState.installedPacks[meta.packId];
      const sampleLevel =
        installedPack && Array.isArray(installedPack.levels) ? installedPack.levels[0] : null;
      const diskIntact = sampleLevel
        ? fileExists(getCachedMainPath(sampleLevel)) && fileExists(getCachedThumbPath(sampleLevel))
        : Boolean(localExtracted);

      const isUpToDateLocal =
        Boolean(localExtracted) &&
        diskIntact &&
        localExtracted.version === meta.version &&
        (!meta.bundleSha256 || localExtracted.bundleSha256 === meta.bundleSha256);

      if (isUpToDateLocal) {
        skippedBundleCount++;
      } else if (fetchAllBundles || Boolean(localExtracted)) {
        bundlesToFetch.push(meta);
      }
    }

    if (bundlesToFetch.length > 0) {
      const totalBundleBytes = bundlesToFetch.reduce(
        (sum, m) => sum + (m.bundleSizeBytes || 0),
        0
      );
      let fetchedBundleBytes = 0;

      for (let i = 0; i < bundlesToFetch.length; i++) {
        if (shouldAbort()) {
          abortedEarly = true;
          break;
        }

        const meta = bundlesToFetch[i];
        const packBytes = meta.bundleSizeBytes || 0;
        const rangeText =
          Array.isArray(meta.range) && meta.range.length === 2
            ? `${meta.range[0]}–${meta.range[1]}关`
            : meta.packId;

        try {
          await downloadAndUnzipPack(meta, (p) => {
            const subRatio = Math.max(0, Math.min(1, (p.percent || 0) / 100));
            const overallRatio = (i + subRatio) / bundlesToFetch.length;
            const pct = Math.max(25, Math.min(99, 25 + Math.round(overallRatio * 74)));
            const approxLoaded = fetchedBundleBytes + Math.round(packBytes * subRatio);
            emit({
              phase: 'packs',
              percent: pct,
              message: `ZIP 增量缓存 (${i + 1}/${bundlesToFetch.length}) · 第${rangeText}`,
              loadedPacks: i,
              totalPacks: bundlesToFetch.length,
              loadedBytes: approxLoaded,
              totalBytes: totalBundleBytes,
            });
          });
          fetchedBundleBytes += packBytes;
          loadedBytes += packBytes;
          updatedBundleCount++;
        } catch (bundleErr) {
          bundleFailError = bundleErr && bundleErr.message ? bundleErr.message : '部分压缩包下载中断';
          break;
        }
      }
    }
  }

  const trulyUpToDate =
    plan.upToDate && updatedBundleCount === 0 && !abortedEarly && !bundleFailError;

  emit({
    phase: 'done',
    percent: 100,
    message: trulyUpToDate
      ? `馆藏与离线包已是最新 v${catalogState.catalogVersion}（跳过 ${skippedBundleCount} 包 · 0 字节增量）`
      : abortedEarly
      ? `已缓存 ${getOfflineReadyCount()} 关，其余章节稍后按需/下次开机自动续传`
      : bundleFailError
      ? `已缓存 ${getOfflineReadyCount()} 关（${bundleFailError}）`
      : isZipMode()
      ? `ZIP 全量增量同步完成！已离线就绪 ${getOfflineReadyCount()}/${allLevelsCache.length} 关`
      : `单文件增量更新完成！目录 v${catalogState.catalogVersion}（共 ${allLevelsCache.length} 关）`,
    loadedPacks: updatedBundleCount || downloadedPackCount,
    totalPacks: updatedBundleCount || downloadedPackCount,
    loadedBytes,
    totalBytes: loadedBytes,
  });

  return {
    ok: true,
    offline: false,
    upToDate: trulyUpToDate,
    abortedEarly,
    bundleFailError,
    mode: isZipMode() ? 'zip' : 'single',
    catalogVersion: catalogState.catalogVersion,
    totalLevels: allLevelsCache.length,
    offlineReadyCount: getOfflineReadyCount(),
    downloadedPackCount,
    updatedBundleCount,
    skippedBundleCount,
    downloadedBytes: loadedBytes,
    invalidatedCount,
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

function getPackMeta(packId) {
  initLocalBaseline();
  return (catalogState.packsMeta && catalogState.packsMeta[packId]) || null;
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
  if (fileExists(getCachedMainPath(level))) {
    return 'cached';
  }
  return 'cloud';
}

/**
 * 缩略图路径：
 * - 主包内置：/assets/bundled/levels/...
 * - 本地离线缓存命中：wxfile://usr/splinters_cache/...thumb.{png,jpg}
 * - 未缓存远程关卡：
 *   * ZIP 模式下返回空字符串 ''（杜绝列表滚动触发几十个单文件缩略图 HTTP 请求，改由卡片显示 ZIP 分包待下载态，解压后全章节离线秒显！）
 *   * 单文件模式下按需返回版本化 CDN 缩略图 URL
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
  if (isZipMode()) {
    return '';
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

        report(88, `正在解压 ${rangeLabel}（含全部 20 关高清图与缩略图）…`, 0, 0);
        ensureCacheDir();
        const fs = wx.getFileSystemManager();
        fs.unzip({
          zipFilePath: res.tempFilePath,
          targetPath: CACHE_DIR,
          success() {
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
              // ignore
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

async function downloadPackZipById(packId, onProgress) {
  initLocalBaseline();
  const meta = getPackMeta(packId);
  if (!meta || !meta.bundleUrl) {
    throw new Error(`分包 ${packId} 缺少 ZIP 压缩包信息，请先检查更新`);
  }
  return downloadAndUnzipPack(meta, onProgress);
}

/**
 * 加载单个关卡资源：
 * - 主包 1~20 关：镜像至 USER_DATA_PATH 离线秒开；
 * - 本地已缓存最新版本：离线秒开；
 * - ZIP 模式下：严格按需下载并解压本章节 20 关 ZIP 压缩包（含主图 + 缩略图，绝不发单文件图片请求）；
 * - 单关模式下：按需下载该关主图与缩略图并持久化缓存。
 */
async function ensureLevelImage(level, onProgress) {
  initLocalBaseline();
  const report = (percent, label, downloadedKB = 0, totalKB = 0) => {
    if (typeof onProgress === 'function') {
      onProgress({ percent, label, downloadedKB, totalKB });
    }
  };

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
  const packMeta = getPackMeta(level.packId);
  const extractedInfo =
    (catalogState.extractedBundles && catalogState.extractedBundles[level.packId]) || null;
  const bundleNeedsVersionUpdate =
    packMeta &&
    packMeta.bundleUrl &&
    extractedInfo &&
    (extractedInfo.version !== packMeta.version ||
      (packMeta.bundleSha256 && extractedInfo.bundleSha256 !== packMeta.bundleSha256));

  if (fileExists(cachedMain) && !bundleNeedsVersionUpdate) {
    if (!isZipMode() && !fileExists(cachedThumb) && level.thumbUrl) {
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

  // ZIP 模式：严格通过章节 ZIP 压缩包一次性下载解压（零单图请求！）
  if (isZipMode() && packMeta && packMeta.bundleUrl) {
    try {
      await downloadAndUnzipPack(packMeta, onProgress);
      if (fileExists(cachedMain)) {
        report(100, '分包 ZIP 已离线缓存，本章节 20 关均可离线畅玩', 0, 0);
        return {
          localPath: cachedMain,
          source: 'zip',
        };
      }
      throw new Error(`压缩包解压后未找到关卡主图 (${level.id})`);
    } catch (zipErr) {
      if (fileExists(cachedMain)) {
        report(100, '离线模式：使用本地已缓存版本', 0, 0);
        return {
          localPath: cachedMain,
          source: 'cached',
        };
      }
      throw zipErr;
    }
  }

  // 单关按需下载模式（同时缓存主图 + 缩略图）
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
  [CACHE_DIR, META_DIR].forEach((dir) => {
    try {
      const files = fs.readdirSync(dir);
      files.forEach((f) => {
        try {
          fs.unlinkSync(`${dir}/${f}`);
          removed++;
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }
  });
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
  getPackMeta,
  getCatalogMeta,
  getLevelCacheStatus,
  getThumbUrl,
  ensureLevelImage,
  downloadPackZipById,
  resolvePackageAssetToUserPath,
  clearImageCache,
};
