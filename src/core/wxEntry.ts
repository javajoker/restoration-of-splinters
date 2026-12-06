/**
 * 微信小程序共享核心算法打包入口（编译为 CommonJS 供 miniprogram/lib/core-bundle.js 直接 require）
 * 复用与 Web H5 完全一致的几何碎裂、修正吸附、打乱平铺、重整、提示、评星与动态版本增量同步引擎。
 */
export {
  DEFAULT_GAME_CONFIG,
  resolveGameConfig,
  sanitizeGameConfig,
  type GameConfig,
  type TableMaterialId,
} from '../config/gameConfig';
export { getTablePreset, TABLE_PRESET_LIST, TABLE_PRESETS } from '../config/tables';
export {
  applyIncrementalPacks,
  compareSemver,
  computeIncrementalSyncPlan,
  resolveVersionedAssetUrl,
  type CatalogDeltaEntry,
  type IncrementalSyncPlan,
  type LevelPackMeta,
  type LevelPackPayload,
  type LocalCatalogCacheState,
  type SyncProgressEvent,
  type VersionedCatalogIndex,
  type VersionedLevelEntry,
} from './catalog/versionedCatalog';
export { CompositeManager, type CompositeGroup, type MergeResult } from './gameplay/compositeGroup';
export { CooldownTracker, HintAssistant } from './gameplay/hintSystem';
export {
  pickNextLevel,
  type NextLevelCandidate,
  type PickNextLevelOptions,
} from './gameplay/nextLevelPicker';
export { calculateStarRating } from './gameplay/scoringAndSave';
export { computeTidyLayoutPlan, estimateOcclusionRatio } from './gameplay/tidyLayout';
export { rectBoundary, scaleNormalizedContour } from './geometry/contour';
export { computeGroupHaloPolygons, offsetPolygonOutward } from './geometry/haloOffset';
export {
  computeAABB,
  createSeededRng,
  edgeKey,
  pointInPolygon,
  transformPoint,
  transformPolygon,
  wrapAngleRad,
} from './geometry/types';
export { generateVoronoiShatter } from './geometry/voronoiShatter';
export {
  clampGroupToSafeBounds,
  createScatterVelocities,
  stepScatterPhysics,
} from './physics/fallAndScatter';
