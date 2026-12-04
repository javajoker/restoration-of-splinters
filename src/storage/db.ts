import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { TableMaterialId } from '../config/gameConfig';

export interface SerializedSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export interface SerializedFragmentPoly {
  id: number;
  centroid: [number, number];
  polygon: [number, number][];
}

export interface SerializedGroupState {
  groupId: number;
  fragmentIds: number[];
  tx: number;
  ty: number;
  rotationRad: number;
  zIndex: number;
}

export interface SaveProgressRecord {
  levelId: string;
  isUgc: boolean;
  seed: number;
  imageWidth: number;
  imageHeight: number;
  displayWidth: number;
  displayHeight: number;
  allowRotation: boolean;
  tableMaterial: TableMaterialId;
  fragments: SerializedFragmentPoly[];
  adjacency: [number, number][];
  sharedEdges: Array<{ a: number; b: number; segments: SerializedSegment[] }>;
  groups: SerializedGroupState[];
  mergedEdgeKeys: string[];
  elapsedSec: number;
  moveCount: number;
  hintUsedCount: number;
  updatedAt: number;
}

export interface GalleryItemRecord {
  levelId: string;
  bestStars: 1 | 2 | 3;
  bestTimeSec: number;
  bestMoves: number;
  clearCount: number;
  latestCracks: SerializedSegment[];
  latestDisplayWidth: number;
  latestDisplayHeight: number;
  unlockedAt: number;
  updatedAt: number;
}

export interface UgcWorkRecord {
  ugcId: string;
  name: string;
  fragmentCount: 12 | 24 | 48;
  allowRotation: boolean;
  tableMaterial: TableMaterialId;
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  cleared: boolean;
  bestStars?: 1 | 2 | 3;
  bestTimeSec?: number;
  bestMoves?: number;
  latestCracks?: SerializedSegment[];
  latestDisplayWidth?: number;
  latestDisplayHeight?: number;
  createdAt: number;
  updatedAt: number;
}

interface SplintersDBSchema extends DBSchema {
  progress: {
    key: string;
    value: SaveProgressRecord;
    indexes: { 'by-updated': number };
  };
  gallery: {
    key: string;
    value: GalleryItemRecord;
    indexes: { 'by-updated': number };
  };
  ugc_works: {
    key: string;
    value: UgcWorkRecord;
    indexes: { 'by-created': number };
  };
}

export interface StorageResult<T = void> {
  ok: boolean;
  data?: T;
  error?: 'quota_exceeded' | 'unavailable' | 'unknown';
  message?: string;
}

const DB_NAME = 'splinters_db';
const DB_VERSION = 1;

export class SplintersStorage {
  private dbPromise: Promise<IDBPDatabase<SplintersDBSchema>> | null = null;
  private readonly dbName: string;

  constructor(dbName = DB_NAME) {
    this.dbName = dbName;
  }

  private getDb(): Promise<IDBPDatabase<SplintersDBSchema>> {
    if (!this.dbPromise) {
      this.dbPromise = openDB<SplintersDBSchema>(this.dbName, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('progress')) {
            const store = db.createObjectStore('progress', { keyPath: 'levelId' });
            store.createIndex('by-updated', 'updatedAt');
          }
          if (!db.objectStoreNames.contains('gallery')) {
            const store = db.createObjectStore('gallery', { keyPath: 'levelId' });
            store.createIndex('by-updated', 'updatedAt');
          }
          if (!db.objectStoreNames.contains('ugc_works')) {
            const store = db.createObjectStore('ugc_works', { keyPath: 'ugcId' });
            store.createIndex('by-created', 'createdAt');
          }
        },
      });
    }
    return this.dbPromise;
  }

  private handleError<T>(err: unknown): StorageResult<T> {
    const name = (err as DOMException)?.name ?? '';
    if (name === 'QuotaExceededError') {
      return {
        ok: false,
        error: 'quota_exceeded',
        message: '设备本地存储空间不足，请清理部分私家印记或浏览器缓存后重试。',
      };
    }
    if (typeof indexedDB === 'undefined') {
      return {
        ok: false,
        error: 'unavailable',
        message: '当前浏览器环境不支持 IndexedDB 本地存储。',
      };
    }
    return {
      ok: false,
      error: 'unknown',
      message: err instanceof Error ? err.message : String(err),
    };
  }

  // --- Progress Store ---

  async saveProgress(record: SaveProgressRecord): Promise<StorageResult> {
    try {
      const db = await this.getDb();
      await db.put('progress', record);
      return { ok: true };
    } catch (err) {
      return this.handleError(err);
    }
  }

  async getProgress(levelId: string): Promise<SaveProgressRecord | undefined> {
    try {
      const db = await this.getDb();
      return await db.get('progress', levelId);
    } catch {
      return undefined;
    }
  }

  async getLatestProgress(): Promise<SaveProgressRecord | undefined> {
    try {
      const db = await this.getDb();
      const all = await db.getAllFromIndex('progress', 'by-updated');
      return all.length > 0 ? all[all.length - 1] : undefined;
    } catch {
      return undefined;
    }
  }

  async deleteProgress(levelId: string): Promise<void> {
    try {
      const db = await this.getDb();
      await db.delete('progress', levelId);
    } catch {
      // Ignore cleanup errors
    }
  }

  // --- Gallery Store ---

  async upsertGalleryItem(
    levelId: string,
    payload: {
      stars: 1 | 2 | 3;
      timeSec: number;
      moves: number;
      cracks: SerializedSegment[];
      displayWidth: number;
      displayHeight: number;
    }
  ): Promise<StorageResult<GalleryItemRecord>> {
    try {
      const db = await this.getDb();
      const existing = await db.get('gallery', levelId);
      const now = Date.now();
      const next: GalleryItemRecord = existing
        ? {
            levelId,
            bestStars: Math.max(existing.bestStars, payload.stars) as 1 | 2 | 3,
            bestTimeSec: Math.min(existing.bestTimeSec, payload.timeSec),
            bestMoves: Math.min(existing.bestMoves, payload.moves),
            clearCount: existing.clearCount + 1,
            latestCracks: payload.cracks,
            latestDisplayWidth: payload.displayWidth,
            latestDisplayHeight: payload.displayHeight,
            unlockedAt: existing.unlockedAt,
            updatedAt: now,
          }
        : {
            levelId,
            bestStars: payload.stars,
            bestTimeSec: payload.timeSec,
            bestMoves: payload.moves,
            clearCount: 1,
            latestCracks: payload.cracks,
            latestDisplayWidth: payload.displayWidth,
            latestDisplayHeight: payload.displayHeight,
            unlockedAt: now,
            updatedAt: now,
          };
      await db.put('gallery', next);
      return { ok: true, data: next };
    } catch (err) {
      return this.handleError(err);
    }
  }

  async getGalleryItem(levelId: string): Promise<GalleryItemRecord | undefined> {
    try {
      const db = await this.getDb();
      return await db.get('gallery', levelId);
    } catch {
      return undefined;
    }
  }

  async getAllGalleryItems(): Promise<GalleryItemRecord[]> {
    try {
      const db = await this.getDb();
      return await db.getAll('gallery');
    } catch {
      return [];
    }
  }

  // --- UGC Store ---

  async saveUgcWork(record: UgcWorkRecord): Promise<StorageResult<UgcWorkRecord>> {
    try {
      const db = await this.getDb();
      await db.put('ugc_works', record);
      return { ok: true, data: record };
    } catch (err) {
      return this.handleError(err);
    }
  }

  async getUgcWork(ugcId: string): Promise<UgcWorkRecord | undefined> {
    try {
      const db = await this.getDb();
      return await db.get('ugc_works', ugcId);
    } catch {
      return undefined;
    }
  }

  async getAllUgcWorks(): Promise<UgcWorkRecord[]> {
    try {
      const db = await this.getDb();
      const all = await db.getAllFromIndex('ugc_works', 'by-created');
      return all.reverse();
    } catch {
      return [];
    }
  }

  async deleteUgcWork(ugcId: string): Promise<void> {
    try {
      const db = await this.getDb();
      await db.delete('ugc_works', ugcId);
      await db.delete('progress', ugcId);
    } catch {
      // Ignore cleanup errors
    }
  }

  async close(): Promise<void> {
    if (this.dbPromise) {
      const db = await this.dbPromise;
      db.close();
      this.dbPromise = null;
    }
  }
}

export const storage = new SplintersStorage();
