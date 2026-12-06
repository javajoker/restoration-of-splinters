export type TableMaterialId = 'xuanpaper' | 'rosewood' | 'basalt' | 'velvet';
export type QualityMode = 'high' | 'balanced';

export interface GameConfig {
  halo_expand_range: number;
  snap_overlap_threshold: number;
  long_press_duration: number;
  fragment_count: number;
  allow_rotation: boolean;
  rotation_step_deg: number;
  rotation_snap_tolerance_deg: number;
  shatter_bounciness: number;
  kintsugi_effect: boolean;
  lerp_snap_duration: number;
  hint_cooldown_seconds: number;
  tidy_cooldown_seconds: number;
  table_material: TableMaterialId;
  sound_enabled: boolean;
  haptic_enabled: boolean;
  quality_mode: QualityMode;
  /** 下一关随机开关（默认 true：优先在离线索引包中的未通关关卡随机抽取） */
  random_next_level: boolean;
}

export const CONFIG_STORAGE_KEY = 'splinters:game_config:v1';

export const DEFAULT_GAME_CONFIG: Readonly<GameConfig> = Object.freeze({
  halo_expand_range: 15,
  snap_overlap_threshold: 0.7,
  long_press_duration: 150,
  fragment_count: 16,
  allow_rotation: false,
  rotation_step_deg: 45,
  rotation_snap_tolerance_deg: 15,
  shatter_bounciness: 0.6,
  kintsugi_effect: false,
  lerp_snap_duration: 120,
  hint_cooldown_seconds: 30,
  tidy_cooldown_seconds: 1,
  table_material: 'xuanpaper',
  sound_enabled: true,
  haptic_enabled: true,
  quality_mode: 'high',
  random_next_level: true,
});

export interface NumericRange {
  min: number;
  max: number;
  integer?: boolean;
}

export const CONFIG_NUMERIC_BOUNDS: Record<
  | 'halo_expand_range'
  | 'snap_overlap_threshold'
  | 'long_press_duration'
  | 'fragment_count'
  | 'rotation_step_deg'
  | 'rotation_snap_tolerance_deg'
  | 'shatter_bounciness'
  | 'lerp_snap_duration'
  | 'hint_cooldown_seconds'
  | 'tidy_cooldown_seconds',
  NumericRange
> = {
  halo_expand_range: { min: 5, max: 40 },
  snap_overlap_threshold: { min: 0.4, max: 0.9 },
  long_press_duration: { min: 50, max: 500, integer: true },
  fragment_count: { min: 6, max: 64, integer: true },
  rotation_step_deg: { min: 15, max: 90, integer: true },
  rotation_snap_tolerance_deg: { min: 5, max: 30 },
  shatter_bounciness: { min: 0.1, max: 1.0 },
  lerp_snap_duration: { min: 60, max: 300, integer: true },
  hint_cooldown_seconds: { min: 0, max: 180, integer: true },
  tidy_cooldown_seconds: { min: 0, max: 30, integer: true },
};

const VALID_TABLES: readonly TableMaterialId[] = ['xuanpaper', 'rosewood', 'basalt', 'velvet'];
const VALID_QUALITIES: readonly QualityMode[] = ['high', 'balanced'];
const VALID_ROTATION_STEPS = [15, 30, 45, 90];

function clampNumber(value: unknown, fallback: number, range: NumericRange): number {
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) {
    return fallback;
  }
  const clamped = Math.min(range.max, Math.max(range.min, value));
  return range.integer ? Math.round(clamped) : Number(clamped.toFixed(4));
}

export function sanitizeGameConfig(partial?: Partial<GameConfig> | null): GameConfig {
  const input = partial ?? {};
  const rawStep = clampNumber(
    input.rotation_step_deg,
    DEFAULT_GAME_CONFIG.rotation_step_deg,
    CONFIG_NUMERIC_BOUNDS.rotation_step_deg
  );
  const rotationStep = VALID_ROTATION_STEPS.includes(rawStep)
    ? rawStep
    : DEFAULT_GAME_CONFIG.rotation_step_deg;

  return {
    halo_expand_range: clampNumber(
      input.halo_expand_range,
      DEFAULT_GAME_CONFIG.halo_expand_range,
      CONFIG_NUMERIC_BOUNDS.halo_expand_range
    ),
    snap_overlap_threshold: clampNumber(
      input.snap_overlap_threshold,
      DEFAULT_GAME_CONFIG.snap_overlap_threshold,
      CONFIG_NUMERIC_BOUNDS.snap_overlap_threshold
    ),
    long_press_duration: clampNumber(
      input.long_press_duration,
      DEFAULT_GAME_CONFIG.long_press_duration,
      CONFIG_NUMERIC_BOUNDS.long_press_duration
    ),
    fragment_count: clampNumber(
      input.fragment_count,
      DEFAULT_GAME_CONFIG.fragment_count,
      CONFIG_NUMERIC_BOUNDS.fragment_count
    ),
    allow_rotation:
      typeof input.allow_rotation === 'boolean'
        ? input.allow_rotation
        : DEFAULT_GAME_CONFIG.allow_rotation,
    rotation_step_deg: rotationStep,
    rotation_snap_tolerance_deg: clampNumber(
      input.rotation_snap_tolerance_deg,
      DEFAULT_GAME_CONFIG.rotation_snap_tolerance_deg,
      CONFIG_NUMERIC_BOUNDS.rotation_snap_tolerance_deg
    ),
    shatter_bounciness: clampNumber(
      input.shatter_bounciness,
      DEFAULT_GAME_CONFIG.shatter_bounciness,
      CONFIG_NUMERIC_BOUNDS.shatter_bounciness
    ),
    kintsugi_effect:
      typeof input.kintsugi_effect === 'boolean'
        ? input.kintsugi_effect
        : DEFAULT_GAME_CONFIG.kintsugi_effect,
    lerp_snap_duration: clampNumber(
      input.lerp_snap_duration,
      DEFAULT_GAME_CONFIG.lerp_snap_duration,
      CONFIG_NUMERIC_BOUNDS.lerp_snap_duration
    ),
    hint_cooldown_seconds: clampNumber(
      input.hint_cooldown_seconds,
      DEFAULT_GAME_CONFIG.hint_cooldown_seconds,
      CONFIG_NUMERIC_BOUNDS.hint_cooldown_seconds
    ),
    tidy_cooldown_seconds: clampNumber(
      input.tidy_cooldown_seconds,
      DEFAULT_GAME_CONFIG.tidy_cooldown_seconds,
      CONFIG_NUMERIC_BOUNDS.tidy_cooldown_seconds
    ),
    table_material:
      typeof input.table_material === 'string' &&
      (VALID_TABLES as readonly string[]).includes(input.table_material)
        ? (input.table_material as TableMaterialId)
        : DEFAULT_GAME_CONFIG.table_material,
    sound_enabled:
      typeof input.sound_enabled === 'boolean'
        ? input.sound_enabled
        : DEFAULT_GAME_CONFIG.sound_enabled,
    haptic_enabled:
      typeof input.haptic_enabled === 'boolean'
        ? input.haptic_enabled
        : DEFAULT_GAME_CONFIG.haptic_enabled,
    quality_mode:
      typeof input.quality_mode === 'string' &&
      (VALID_QUALITIES as readonly string[]).includes(input.quality_mode)
        ? (input.quality_mode as QualityMode)
        : DEFAULT_GAME_CONFIG.quality_mode,
    random_next_level:
      typeof input.random_next_level === 'boolean'
        ? input.random_next_level
        : DEFAULT_GAME_CONFIG.random_next_level,
  };
}

/**
 * 三级配置合并：默认配置 <- 用户持久化偏好 <- 关卡/对局级覆写
 */
export function resolveGameConfig(
  userOverrides?: Partial<GameConfig> | null,
  levelOverrides?: Partial<GameConfig> | null
): GameConfig {
  return sanitizeGameConfig({
    ...DEFAULT_GAME_CONFIG,
    ...(userOverrides ?? {}),
    ...(levelOverrides ?? {}),
  });
}

export function loadGameConfig(storage?: Pick<Storage, 'getItem'>): GameConfig {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (!store) return { ...DEFAULT_GAME_CONFIG };
  try {
    const raw = store.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_GAME_CONFIG };
    const parsed = JSON.parse(raw) as Partial<GameConfig>;
    return sanitizeGameConfig(parsed);
  } catch {
    return { ...DEFAULT_GAME_CONFIG };
  }
}

type ConfigListener = (config: GameConfig) => void;
const listeners = new Set<ConfigListener>();

export function subscribeGameConfig(listener: ConfigListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyConfigListeners(config: GameConfig): void {
  for (const fn of listeners) {
    fn(config);
  }
}

export function saveGameConfig(
  config: Partial<GameConfig>,
  storage?: Pick<Storage, 'getItem' | 'setItem'>
): GameConfig {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  const current = loadGameConfig(store);
  const merged = sanitizeGameConfig({ ...current, ...config });
  if (store) {
    try {
      store.setItem(CONFIG_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      // Ignore storage quota errors in restricted environments
    }
  }
  notifyConfigListeners(merged);
  return merged;
}

export function resetGameConfig(storage?: Pick<Storage, 'removeItem'>): GameConfig {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
  if (store) {
    try {
      store.removeItem(CONFIG_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
  const fresh = { ...DEFAULT_GAME_CONFIG };
  notifyConfigListeners(fresh);
  return fresh;
}
