export interface NextLevelCandidate {
  id: string;
  order: number;
  /** 是否已在离线索引/本地分包中就绪（缺省视为 true） */
  offlineReady?: boolean;
}

export interface PickNextLevelOptions<T extends NextLevelCandidate> {
  allLevels: readonly T[];
  currentId: string;
  clearedIds: ReadonlySet<string>;
  randomNextLevel: boolean;
  rng?: () => number;
}

/**
 * 计算通关后的下一关目标（无论随机还是顺序，均自动跳过已通关关卡、绝不重复）：
 * - 随机模式（默认 randomNextLevel = true）：
 *   1. 严格在「未通关且非当前关」的关卡中抽取；
 *   2. 优先在「离线索引包已就绪」的未通关关卡池中随机选取（确保离线畅玩与秒开）；
 *   3. 若离线池已全部通关，则平滑回退到其余未通关关卡；全部通关返回 null。
 * - 顺序模式（randomNextLevel = false）：
 *   1. 在「未通关且非当前关」的关卡中，按关号升序取当前关之后的第一个未通关关卡；
 *   2. 若当前关之后均已通关，则自动回绕取最靠前的未通关关卡；全部通关返回 null。
 */
export function pickNextLevel<T extends NextLevelCandidate>(
  opts: PickNextLevelOptions<T>
): T | null {
  const { allLevels, currentId, clearedIds, randomNextLevel, rng = Math.random } = opts;
  if (!allLevels || allLevels.length === 0) return null;

  const uncleared = allLevels
    .filter((l) => l.id !== currentId && !clearedIds.has(l.id))
    .sort((a, b) => a.order - b.order);
  if (uncleared.length === 0) return null;

  if (!randomNextLevel) {
    const current = allLevels.find((l) => l.id === currentId);
    const currentOrder = current ? current.order : -Infinity;
    const nextAfter = uncleared.find((l) => l.order > currentOrder);
    return nextAfter ?? uncleared[0] ?? null;
  }

  const offlineUncleared = uncleared.filter((l) => l.offlineReady !== false);
  const pool = offlineUncleared.length > 0 ? offlineUncleared : uncleared;

  const r = Math.max(0, Math.min(0.9999999, rng()));
  const pickIdx = Math.floor(r * pool.length);
  return pool[pickIdx] ?? pool[0] ?? null;
}
