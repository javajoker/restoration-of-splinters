import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GAME_CONFIG,
  loadGameConfig,
  resolveGameConfig,
  sanitizeGameConfig,
  saveGameConfig,
} from '../src/config/gameConfig';
import { getTablePreset, TABLE_PRESET_LIST } from '../src/config/tables';
import { WebPlatformAdapter } from '../src/platform/webAdapter';
import { SplintersStorage } from '../src/storage/db';

describe('M1: GameConfig & Tables', () => {
  it('has allow_rotation disabled by default and configurable cooldowns', () => {
    expect(DEFAULT_GAME_CONFIG.allow_rotation).toBe(false);
    expect(DEFAULT_GAME_CONFIG.hint_cooldown_seconds).toBe(30);
    expect(DEFAULT_GAME_CONFIG.tidy_cooldown_seconds).toBe(1);
    expect(DEFAULT_GAME_CONFIG.snap_overlap_threshold).toBe(0.7);
  });

  it('clamps numeric bounds and sanitizes invalid values', () => {
    const clean = sanitizeGameConfig({
      halo_expand_range: 999,
      snap_overlap_threshold: 0.05,
      long_press_duration: 12.6,
      fragment_count: 200,
      hint_cooldown_seconds: -5,
      tidy_cooldown_seconds: 99,
      rotation_step_deg: 27,
      allow_rotation: true,
    });
    expect(clean.halo_expand_range).toBe(40);
    expect(clean.snap_overlap_threshold).toBe(0.4);
    expect(clean.long_press_duration).toBe(50);
    expect(clean.fragment_count).toBe(64);
    expect(clean.hint_cooldown_seconds).toBe(0);
    expect(clean.tidy_cooldown_seconds).toBe(30);
    expect(clean.rotation_step_deg).toBe(45);
    expect(clean.allow_rotation).toBe(true);
  });

  it('resolves three-tier config overrides and persists to storage', () => {
    const map = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        map.set(k, v);
      },
    };
    saveGameConfig({ allow_rotation: true, hint_cooldown_seconds: 15 }, mockStorage);
    const loaded = loadGameConfig(mockStorage);
    expect(loaded.allow_rotation).toBe(true);
    expect(loaded.hint_cooldown_seconds).toBe(15);

    const levelResolved = resolveGameConfig(loaded, {
      halo_expand_range: 20,
      snap_overlap_threshold: 0.6,
    });
    expect(levelResolved.allow_rotation).toBe(true);
    expect(levelResolved.hint_cooldown_seconds).toBe(15);
    expect(levelResolved.halo_expand_range).toBe(20);
    expect(levelResolved.snap_overlap_threshold).toBe(0.6);
  });

  it('defines three table presets with distinct physical bounce multipliers', () => {
    expect(TABLE_PRESET_LIST).toHaveLength(3);
    expect(getTablePreset('basalt').bounceMultiplier).toBeGreaterThan(
      getTablePreset('rosewood').bounceMultiplier
    );
    expect(getTablePreset('velvet').bounceMultiplier).toBeLessThan(
      getTablePreset('rosewood').bounceMultiplier
    );
  });
});

describe('M1: Platform Adapter & IndexedDB Storage', () => {
  it('handles haptic fallback safely in non-mobile/node environment', () => {
    const adapter = new WebPlatformAdapter();
    let fallbackIntensity = 0;
    adapter.setVisualFallbackShakeHandler((val) => {
      fallbackIntensity = val;
    });
    adapter.vibrate(40);
    if (!adapter.supportsNativeHaptic) {
      expect(fallbackIntensity).toBeGreaterThan(0);
    }
  });

  it('persists progress, gallery (best record + latest cracks), and ugc works', async () => {
    const db = new SplintersStorage(`splinters_test_${Date.now()}`);
    const progressRes = await db.saveProgress({
      levelId: 'level-001',
      isUgc: false,
      seed: 12345,
      imageWidth: 800,
      imageHeight: 800,
      displayWidth: 300,
      displayHeight: 300,
      allowRotation: false,
      tableMaterial: 'rosewood',
      fragments: [],
      adjacency: [],
      sharedEdges: [],
      groups: [],
      mergedEdgeKeys: [],
      elapsedSec: 42,
      moveCount: 15,
      hintUsedCount: 0,
      updatedAt: 1000,
    });
    expect(progressRes.ok).toBe(true);
    const loadedProgress = await db.getProgress('level-001');
    expect(loadedProgress?.elapsedSec).toBe(42);

    // First clear: 2 stars, 60s
    await db.upsertGalleryItem('level-001', {
      stars: 2,
      timeSec: 60,
      moves: 20,
      cracks: [{ ax: 0, ay: 0, bx: 10, by: 10 }],
      displayWidth: 300,
      displayHeight: 300,
    });
    // Replay clear: 3 stars, 45s -> updates cracks & best stars/time
    const updated = await db.upsertGalleryItem('level-001', {
      stars: 3,
      timeSec: 45,
      moves: 18,
      cracks: [{ ax: 5, ay: 5, bx: 20, by: 20 }],
      displayWidth: 300,
      displayHeight: 300,
    });
    expect(updated.ok).toBe(true);
    expect(updated.data?.bestStars).toBe(3);
    expect(updated.data?.bestTimeSec).toBe(45);
    expect(updated.data?.clearCount).toBe(2);
    expect(updated.data?.latestCracks[0].ax).toBe(5);

    // UGC CRUD
    const blob = new Blob(['test-image'], { type: 'image/png' });
    const ugcRes = await db.saveUgcWork({
      ugcId: 'ugc-1',
      name: '我的瓷瓶',
      fragmentCount: 12,
      allowRotation: false,
      tableMaterial: 'velvet',
      imageBlob: blob,
      thumbBlob: blob,
      width: 500,
      height: 500,
      cleared: false,
      createdAt: 2000,
      updatedAt: 2000,
    });
    expect(ugcRes.ok).toBe(true);
    const ugcList = await db.getAllUgcWorks();
    expect(ugcList).toHaveLength(1);
    expect(ugcList[0].name).toBe('我的瓷瓶');

    await db.deleteUgcWork('ugc-1');
    expect(await db.getUgcWork('ugc-1')).toBeUndefined();
    await db.close();
  });
});
