import { BUILTIN_LEVELS, type LevelDefinition } from './builtinLevels';
import type { TableMaterialId } from './gameConfig';
import importedManifestRaw from './importedLevels.generated.json';
import type { Polygon } from '../core/geometry/types';

export interface ImportedLevelEntry {
  id: string;
  replaceExisting?: boolean;
  order?: number;
  name: string;
  era: string;
  description: string;
  category: 'ceramic' | 'painting' | 'oil';
  stage: 1 | 2 | 3;
  is25D: boolean;
  defaultTable: TableMaterialId;
  fragmentCount: number;
  imageUrl: string;
  thumbUrl?: string;
  width: number;
  height: number;
  contourPolygon?: Polygon;
  configOverride?: LevelDefinition['configOverride'];
  targetTime3StarSec?: number;
}

export interface ImportedAssetsManifest {
  generatedAt: string | null;
  replaceBuiltins?: boolean;
  sourceAttribution?: string;
  levels: ImportedLevelEntry[];
  tables: Partial<Record<TableMaterialId, string>>;
  audio: Record<string, string>;
}

const importedManifest = importedManifestRaw as unknown as ImportedAssetsManifest;

function buildLevelList(): LevelDefinition[] {
  const byId = new Map<string, LevelDefinition>();
  const useImportedOnly =
    Boolean(importedManifest.replaceBuiltins) && (importedManifest.levels?.length ?? 0) > 0;

  if (!useImportedOnly) {
    for (const lvl of BUILTIN_LEVELS) {
      byId.set(lvl.id, lvl);
    }
  }

  let nextOrder = useImportedOnly ? 1 : BUILTIN_LEVELS.length + 1;
  for (const ext of importedManifest.levels ?? []) {
    const existing = byId.get(ext.id);
    const order = ext.order ?? existing?.order ?? nextOrder++;
    const def: LevelDefinition = {
      id: ext.id,
      order,
      name: ext.name || existing?.name || ext.id,
      era: ext.era || existing?.era || '典藏臻品',
      description: ext.description || existing?.description || '外部导入艺术珍品。',
      category: ext.category || existing?.category || 'painting',
      stage: ext.stage || existing?.stage || 2,
      is25D: ext.is25D,
      defaultTable: ext.defaultTable || existing?.defaultTable || 'rosewood',
      fragmentCount: ext.fragmentCount || existing?.fragmentCount || 16,
      configOverride: ext.configOverride ?? existing?.configOverride,
      targetTime3StarSec: ext.targetTime3StarSec ?? existing?.targetTime3StarSec,
      source: {
        type: 'image',
        imageUrl: ext.imageUrl,
        thumbUrl: ext.thumbUrl,
        width: ext.width,
        height: ext.height,
        contourPolygon: ext.contourPolygon,
      },
    };
    byId.set(def.id, def);
  }

  return Array.from(byId.values()).sort((a, b) => a.order - b.order);
}

let cachedLevels: LevelDefinition[] | null = null;

/**
 * 应用动态版本增量同步后的关卡清单（Web 端优先使用 webImageUrl / webThumbUrl）
 */
export function applyDynamicCatalogLevels(
  entries: ReadonlyArray<
    ImportedLevelEntry & { webImageUrl?: string; webThumbUrl?: string }
  >
): void {
  if (!entries || entries.length === 0) return;
  const byId = new Map<string, LevelDefinition>();
  let nextOrder = 1;
  for (const ext of entries) {
    const order = ext.order ?? nextOrder++;
    const imgUrl = ext.webImageUrl || ext.imageUrl;
    const thumbUrl = ext.webThumbUrl || ext.thumbUrl;
    const normalizedImg = imgUrl.startsWith('./') || imgUrl.startsWith('/') || /^https?:\/\//.test(imgUrl)
      ? imgUrl
      : `./${imgUrl}`;
    const normalizedThumb = thumbUrl
      ? thumbUrl.startsWith('./') || thumbUrl.startsWith('/') || /^https?:\/\//.test(thumbUrl)
        ? thumbUrl
        : `./${thumbUrl}`
      : undefined;

    byId.set(ext.id, {
      id: ext.id,
      order,
      name: ext.name || ext.id,
      era: ext.era || '典藏臻品',
      description: ext.description || '博物馆典藏臻品。',
      category: ext.category || 'painting',
      stage: ext.stage || 2,
      is25D: ext.is25D,
      defaultTable: ext.defaultTable || 'xuanpaper',
      fragmentCount: ext.fragmentCount || 16,
      configOverride: ext.configOverride,
      targetTime3StarSec: ext.targetTime3StarSec,
      source: {
        type: 'image',
        imageUrl: normalizedImg,
        thumbUrl: normalizedThumb,
        width: ext.width,
        height: ext.height,
        contourPolygon: ext.contourPolygon,
      },
    });
  }
  cachedLevels = Array.from(byId.values()).sort((a, b) => a.order - b.order);
}

export function getAllLevels(): LevelDefinition[] {
  if (!cachedLevels) {
    cachedLevels = buildLevelList();
  }
  return cachedLevels;
}

export function getLevelById(id: string): LevelDefinition | undefined {
  return getAllLevels().find((l) => l.id === id);
}

export function getNextLevel(currentId: string): LevelDefinition | undefined {
  const all = getAllLevels();
  const idx = all.findIndex((l) => l.id === currentId);
  return idx >= 0 && idx + 1 < all.length ? all[idx + 1] : undefined;
}

export function getImportedTableOverrides(): Partial<Record<TableMaterialId, string>> {
  return importedManifest.tables ?? {};
}

export function getImportedAudioOverrides(): Record<string, string> {
  return importedManifest.audio ?? {};
}
