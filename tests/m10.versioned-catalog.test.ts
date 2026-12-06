import { describe, expect, it } from 'vitest';
import { getAllLevels } from '../src/config/levelRegistry';
import {
  buildCategoryStats,
  buildNarrativeTimeline,
  enrichArtifactForGallery,
} from '../src/core/catalog/galleryTaxonomy';
import {
  applyIncrementalPacks,
  compareSemver,
  computeIncrementalSyncPlan,
  resolveVersionedAssetUrl,
  type LocalCatalogCacheState,
  type VersionedCatalogIndex,
  type VersionedLevelEntry,
} from '../src/core/catalog/versionedCatalog';

function makeLevel(order: number, packId: string, version: string, bundled: boolean): VersionedLevelEntry {
  const id = `museum-${String(order).padStart(3, '0')}`;
  return {
    id,
    order,
    name: `珍品 ${order}`,
    era: '宋代',
    description: '馆藏赏析',
    category: 'ceramic',
    stage: order <= 80 ? 1 : order <= 260 ? 2 : 3,
    is25D: true,
    defaultTable: 'xuanpaper',
    fragmentCount: 10,
    imageUrl: `assets/imported/levels/${id}.webp`,
    thumbUrl: `assets/imported/levels/${id}.thumb.webp`,
    width: 600,
    height: 600,
    packId,
    assetVersion: version,
    bundled,
  };
}

describe('M10: Dynamic Versioned Catalog & Incremental Sync Protocol', () => {
  it('compares semantic versions and builds versioned CDN URLs cleanly', () => {
    expect(compareSemver('1.2.0', '1.1.9')).toBe(1);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.1', '1.1.0')).toBe(-1);

    expect(resolveVersionedAssetUrl('https://cdn.example.com/', 'levels/a.webp', '1.2.0')).toBe(
      'https://cdn.example.com/levels/a.webp?v=1.2.0'
    );
    expect(resolveVersionedAssetUrl('.', './assets/a.webp', '1.1.0')).toBe(
      './assets/a.webp?v=1.1.0'
    );
  });

  it('skips unchanged bundled pack, incrementally downloads only new/updated CDN packs, and invalidates changed level caches', () => {
    const bundledLevels = Array.from({ length: 20 }, (_, i) =>
      makeLevel(i + 1, 'pack-001-020', '1.0.0', true)
    );
    const localV1: LocalCatalogCacheState = {
      catalogVersion: '1.0.0',
      installedPacks: {
        'pack-001-020': {
          version: '1.0.0',
          sha256: 'hash-p1-v1',
          levels: bundledLevels,
        },
      },
      updatedAt: 1000,
    };

    // 远端升级至 v1.1.0：新增 pack-021-100（不重复下载已内置且 sha256 相同的 pack-001-020！）
    const remoteV11: VersionedCatalogIndex = {
      schemaVersion: 1,
      catalogVersion: '1.1.0',
      minClientVersion: '1.0.0',
      generatedAt: '2026-12-05T00:00:00Z',
      cdnBaseUrl: 'https://cdn.test',
      bundledCount: 20,
      totalLevels: 22,
      packs: [
        {
          packId: 'pack-001-020',
          version: '1.0.0',
          range: [1, 20],
          levelCount: 20,
          bundled: true,
          sha256: 'hash-p1-v1',
          sizeBytes: 50000,
          url: 'packs/pack-001-020.v1.0.0.json',
        },
        {
          packId: 'pack-021-100',
          version: '1.1.0',
          range: [21, 100],
          levelCount: 2,
          bundled: false,
          sha256: 'hash-p2-v11',
          sizeBytes: 12000,
          url: 'packs/pack-021-100.v1.1.0.json',
        },
      ],
      deltas: [
        {
          fromVersion: '1.0.0',
          toVersion: '1.1.0',
          addedPackIds: ['pack-021-100'],
          updatedPackIds: [],
          removedPackIds: [],
          removedLevelIds: [],
        },
      ],
    };

    const plan1 = computeIncrementalSyncPlan(localV1, remoteV11);
    expect(plan1.upToDate).toBe(false);
    expect(plan1.packsToDownload.map((p) => p.packId)).toEqual(['pack-021-100']);
    expect(plan1.totalDownloadBytes).toBe(12000);

    const applied1 = applyIncrementalPacks(
      localV1,
      remoteV11,
      [
        {
          schemaVersion: 1,
          packId: 'pack-021-100',
          version: '1.1.0',
          sha256: 'hash-p2-v11',
          levels: [
            makeLevel(21, 'pack-021-100', '1.1.0', false),
            makeLevel(22, 'pack-021-100', '1.1.0', false),
          ],
        },
      ],
      plan1
    );
    expect(applied1.allLevels).toHaveLength(22);
    expect(applied1.invalidatedLevelIds).toEqual([]);

    // 再次检测同版本 v1.1.0 -> 0 字节下载（upToDate = true）
    const planUpToDate = computeIncrementalSyncPlan(applied1.nextState, remoteV11);
    expect(planUpToDate.upToDate).toBe(true);
    expect(planUpToDate.packsToDownload).toHaveLength(0);

    // 远端发布 v1.2.0：仅修改 pack-021-100 的内容哈希并下架 museum-022 -> 精准增量下载 + 失效旧图缓存
    const remoteV12: VersionedCatalogIndex = {
      ...remoteV11,
      catalogVersion: '1.2.0',
      packs: [
        remoteV11.packs[0],
        {
          ...remoteV11.packs[1],
          version: '1.2.0',
          sha256: 'hash-p2-v12',
          levelCount: 1,
        },
      ],
      deltas: [
        {
          fromVersion: '1.1.0',
          toVersion: '1.2.0',
          addedPackIds: [],
          updatedPackIds: ['pack-021-100'],
          removedPackIds: [],
          removedLevelIds: ['museum-022'],
        },
      ],
    };

    const plan2 = computeIncrementalSyncPlan(applied1.nextState, remoteV12);
    expect(plan2.packsToDownload.map((p) => p.packId)).toEqual(['pack-021-100']);
    expect(plan2.removedLevelIds).toEqual(['museum-022']);

    const applied2 = applyIncrementalPacks(
      applied1.nextState,
      remoteV12,
      [
        {
          schemaVersion: 1,
          packId: 'pack-021-100',
          version: '1.2.0',
          sha256: 'hash-p2-v12',
          levels: [makeLevel(21, 'pack-021-100', '1.2.0', false)],
        },
      ],
      plan2
    );
    expect(applied2.allLevels).toHaveLength(21);
    expect(applied2.invalidatedLevelIds).toContain('museum-021');
    expect(applied2.invalidatedLevelIds).toContain('museum-022');
  });

  it('organizes all 500 Web levels into 6 chronological vertical epochs x 5 horizontal categories', () => {
    const allLevels = getAllLevels();
    expect(allLevels).toHaveLength(500);

    const enriched = allLevels.map((lvl, idx) =>
      enrichArtifactForGallery({
        id: lvl.id,
        order: lvl.order,
        name: lvl.name,
        era: lvl.era,
        category: lvl.category,
        description: lvl.description,
        unlocked: idx < 15,
      })
    );

    const stats = buildCategoryStats(enriched);
    expect(stats.find((s) => s.id === 'all')?.totalCount).toBe(500);
    expect(stats.find((s) => s.id === 'all')?.clearedCount).toBe(15);

    const timeline = buildNarrativeTimeline(enriched, { activeCategory: 'all' });
    expect(timeline.sections).toHaveLength(6);
    expect(timeline.sections.reduce((acc, s) => acc + s.totalCount, 0)).toBe(500);

    const oilTimeline = buildNarrativeTimeline(enriched, { activeCategory: 'oil_painting' });
    expect(oilTimeline.filteredItems).toHaveLength(180);
    expect(
      oilTimeline.sections.every((s) => s.lanes.length === 1 && s.lanes[0].categoryId === 'oil_painting')
    ).toBe(true);
  });
});
