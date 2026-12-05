const core = require('../lib/core-bundle');
const cdnConfig = require('../data/cdn-config');

const CONFIG_KEY = 'splinters_wx_config_v1';
const GALLERY_KEY = 'splinters_wx_gallery_v1';
const SAVE_PREFIX = 'splinters_wx_save_';

let cachedConfig = null;

function defaultConfig() {
  return {
    ...core.DEFAULT_GAME_CONFIG,
    sound_enabled: true,
    haptics_enabled: true,
    cdn_base_url: cdnConfig.defaultCdnBaseUrl,
    cdn_download_mode: 'zip', // 'zip' 按需分包压缩包（含主图+缩略图） | 'single' 单关按需下载
  };
}

function loadConfig() {
  if (cachedConfig) return { ...cachedConfig };
  try {
    const raw = wx.getStorageSync(CONFIG_KEY);
    if (raw && typeof raw === 'object') {
      const sanitized = core.sanitizeGameConfig(raw);
      cachedConfig = {
        ...defaultConfig(),
        ...sanitized,
        sound_enabled: raw.sound_enabled !== false,
        haptics_enabled: raw.haptics_enabled !== false,
        cdn_base_url:
          typeof raw.cdn_base_url === 'string' && raw.cdn_base_url.trim()
            ? raw.cdn_base_url.trim().replace(/\/+$/, '')
            : cdnConfig.defaultCdnBaseUrl,
        cdn_download_mode: raw.cdn_download_mode === 'single' ? 'single' : 'zip',
      };
      return { ...cachedConfig };
    }
  } catch {
    // fallback
  }
  cachedConfig = defaultConfig();
  return { ...cachedConfig };
}

function saveConfig(patch) {
  const prev = loadConfig();
  const merged = { ...prev, ...patch };
  const sanitized = core.sanitizeGameConfig(merged);
  cachedConfig = {
    ...merged,
    ...sanitized,
    cdn_base_url:
      typeof merged.cdn_base_url === 'string' && merged.cdn_base_url.trim()
        ? merged.cdn_base_url.trim().replace(/\/+$/, '')
        : cdnConfig.defaultCdnBaseUrl,
    cdn_download_mode: merged.cdn_download_mode === 'single' ? 'single' : 'zip',
  };
  try {
    wx.setStorageSync(CONFIG_KEY, cachedConfig);
  } catch {
    // ignore quota error
  }
  return { ...cachedConfig };
}

function loadGalleryMap() {
  try {
    const raw = wx.getStorageSync(GALLERY_KEY);
    if (raw && typeof raw === 'object') return raw;
  } catch {
    // ignore
  }
  return {};
}

function getGalleryRecord(levelId) {
  const map = loadGalleryMap();
  return map[levelId] || null;
}

function saveGalleryRecord(record) {
  const map = loadGalleryMap();
  const prev = map[record.levelId];
  const merged = {
    ...record,
    bestStars: Math.max(prev ? prev.bestStars || 1 : 0, record.stars || 1),
    bestDurationSec:
      prev && prev.bestDurationSec
        ? Math.min(prev.bestDurationSec, record.durationSec)
        : record.durationSec,
    clearedAt: Date.now(),
  };
  map[record.levelId] = merged;
  try {
    wx.setStorageSync(GALLERY_KEY, map);
  } catch {
    // ignore
  }
  return merged;
}

function getAllGalleryRecords() {
  const map = loadGalleryMap();
  return Object.values(map).sort((a, b) => (b.clearedAt || 0) - (a.clearedAt || 0));
}

function loadProgress(levelId) {
  try {
    const raw = wx.getStorageSync(`${SAVE_PREFIX}${levelId}`);
    if (raw && typeof raw === 'object') return raw;
  } catch {
    // ignore
  }
  return null;
}

function saveProgress(levelId, snapshot) {
  try {
    wx.setStorageSync(`${SAVE_PREFIX}${levelId}`, {
      ...snapshot,
      updatedAt: Date.now(),
    });
  } catch {
    // ignore
  }
}

function clearProgress(levelId) {
  try {
    wx.removeStorageSync(`${SAVE_PREFIX}${levelId}`);
  } catch {
    // ignore
  }
}

module.exports = {
  loadConfig,
  saveConfig,
  loadGalleryMap,
  getGalleryRecord,
  saveGalleryRecord,
  getAllGalleryRecords,
  loadProgress,
  saveProgress,
  clearProgress,
};
