/**
 * 珍宝阁策展分类与时间轴叙事引擎（Web H5 端，与小程序端 galleryTaxonomy.js 100% 同源标准）
 * - 纵向时间轴：6 大历史纪元（公元前 3300 年至今）
 * - 横向品类：5 大博物馆门类（中华古瓷 / 东亚雅瓷 / 古韵陶礼 / 西洋瓷艺 / 泰西油画）
 */

export type GalleryDisciplineId =
  | 'all'
  | 'cn_ceramic'
  | 'east_asia'
  | 'ancient_world'
  | 'euro_ceramic'
  | 'oil_painting';

export type GalleryEpochId =
  | 'ancient'
  | 'tang'
  | 'song_yuan'
  | 'ming_renaissance'
  | 'qing_baroque'
  | 'modern';

export interface GalleryCategoryMeta {
  id: GalleryDisciplineId;
  name: string;
  shortName: string;
  accent: string;
  tagline: string;
}

export interface GalleryCategoryStat extends GalleryCategoryMeta {
  totalCount: number;
  clearedCount: number;
}

export interface GalleryEpochMeta {
  id: GalleryEpochId;
  act: string;
  title: string;
  periodLabel: string;
  milestone: string;
  minYear: number;
  maxYear: number;
  narrative: string;
}

export interface ArtifactBaseInput {
  id: string;
  order: number;
  name: string;
  era: string;
  category: string;
  description?: string;
  unlocked: boolean;
}

export type EnrichedArtifact<T extends ArtifactBaseInput> = T & {
  year: number;
  yearLabel: string;
  disciplineId: Exclude<GalleryDisciplineId, 'all'>;
  disciplineName: string;
  disciplineShort: string;
  disciplineAccent: string;
  epochId: GalleryEpochId;
  epochTitle: string;
  epochAct: string;
};

export interface NarrativeLane<T extends ArtifactBaseInput> {
  laneKey: string;
  categoryId: Exclude<GalleryDisciplineId, 'all'>;
  categoryName: string;
  categoryShort: string;
  accent: string;
  totalCount: number;
  clearedCount: number;
  hasMore: boolean;
  remainingCount: number;
  isExpanded: boolean;
  items: EnrichedArtifact<T>[];
}

export interface NarrativeEpochSection<T extends ArtifactBaseInput> {
  id: GalleryEpochId;
  anchorId: string;
  act: string;
  title: string;
  periodLabel: string;
  milestone: string;
  narrative: string;
  totalCount: number;
  clearedCount: number;
  progressPct: number;
  lanes: NarrativeLane<T>[];
}

export const GALLERY_CATEGORIES: readonly GalleryCategoryMeta[] = [
  {
    id: 'all',
    name: '全部品类',
    shortName: '全景',
    accent: '#e3c25f',
    tagline: '纵贯五千年文明长卷，横览东西方古瓷、陶礼与传世油画的同代对话',
  },
  {
    id: 'cn_ceramic',
    name: '中华古瓷',
    shortName: '中华古瓷',
    accent: '#78b7a4',
    tagline: '自彩陶釉陶肇始，经盛唐三彩、宋元名窑至明清官窑，见证窑火千年的东方美学',
  },
  {
    id: 'east_asia',
    name: '东亚雅瓷',
    shortName: '东亚雅瓷',
    accent: '#8cb4d9',
    tagline: '高丽翡翠青瓷、朝鲜素净白瓷与日本桃山江户茶陶，一衣带水间的器韵流转',
  },
  {
    id: 'ancient_world',
    name: '古韵陶礼',
    shortName: '古韵陶礼',
    accent: '#d88c5b',
    tagline: '古希腊红绘彩陶、古罗马与波斯伊斯兰釉陶及古美洲礼器，铭刻早期文明神性',
  },
  {
    id: 'euro_ceramic',
    name: '西洋瓷艺',
    shortName: '西洋瓷艺',
    accent: '#c89bc9',
    tagline: '从意大利锡釉马约利卡到英法德宫廷瓷艺，折射欧洲对东方白瓷的追慕与革新',
  },
  {
    id: 'oil_painting',
    name: '泰西油画',
    shortName: '泰西油画',
    accent: '#e0a96d',
    tagline: '文艺复兴人文觉醒、荷兰黄金时代与巴洛克洛可可光影，凝驻数百年西洋画史',
  },
];

const CATEGORY_MAP: Record<GalleryDisciplineId, GalleryCategoryMeta> = GALLERY_CATEGORIES.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<GalleryDisciplineId, GalleryCategoryMeta>
);

export const GALLERY_EPOCHS: readonly GalleryEpochMeta[] = [
  {
    id: 'ancient',
    act: '第一幕',
    title: '远古至汉魏',
    periodLabel: '公元前3300 – 580年',
    milestone: '泥火肇始',
    minYear: -4000,
    maxYear: 580,
    narrative:
      '泥火初开，礼器肇始。黄河彩陶、汉代釉陶与古希腊红绘陶、古罗马及古美洲礼器在地球两端各自点亮文明微光。',
  },
  {
    id: 'tang',
    act: '第二幕',
    title: '隋唐盛世',
    periodLabel: '581 – 959年',
    milestone: '丝路流光',
    minYear: 581,
    maxYear: 959,
    narrative:
      '南青北白成势，盛唐三彩气象万千；海陆丝路车马不绝，中华瓷韵与中亚波斯彩陶遥相辉映。',
  },
  {
    id: 'song_yuan',
    act: '第三幕',
    title: '宋元风雅',
    periodLabel: '960 – 1367年',
    milestone: '雨过天青',
    minYear: 960,
    maxYear: 1367,
    narrative:
      '宋代名窑臻于极简风雅，高丽青瓷承韵东传，元青花以苏麻离青开启青白交辉的陶瓷新纪元。',
  },
  {
    id: 'ming_renaissance',
    act: '第四幕',
    title: '明代与文艺复兴',
    periodLabel: '1368 – 1643年',
    milestone: '人文交辉',
    minYear: 1368,
    maxYear: 1643,
    narrative:
      '景德镇青花远渡重洋，意大利文艺复兴与尼德兰油画群星璀璨，欧洲锡釉彩陶亦在贸易浪潮中勃兴。',
  },
  {
    id: 'qing_baroque',
    act: '第五幕',
    title: '清盛世与巴洛克·洛可可',
    periodLabel: '1644 – 1799年',
    milestone: '盛世华章',
    minYear: 1644,
    maxYear: 1799,
    narrative:
      '康雍乾御窑粉彩单色釉巧夺天工，江户瓷与欧洲宫廷瓷争奇斗艳，荷兰黄金时代与洛可可画派流光溢彩。',
  },
  {
    id: 'modern',
    act: '第六幕',
    title: '近代变革与新艺',
    periodLabel: '1800年至今',
    milestone: '百年新艺',
    minYear: 1800,
    maxYear: 2100,
    narrative:
      '传统窑火与古典画笔步入近代浪潮，东西方匠艺在百年风云中交融重塑，终成传世馆藏。',
  },
];

export function parseArtifactYear(eraStr: string, rawCategory?: string): number {
  const s = String(eraStr || '');

  const bceCe = s.match(/(\d{1,4})\s*(?:BCE|BC)\s*[–-]\s*(?:c\.\s*)?(\d{1,4})\s*(?:CE|AD)/i);
  if (bceCe) {
    return Math.round((-parseInt(bceCe[1], 10) + parseInt(bceCe[2], 10)) / 2);
  }

  const bce = s.match(/(\d{1,4})\s*(?:[–-]\s*(?:c\.\s*)?(\d{1,4}))?\s*(?:BCE|BC)\b/i);
  if (bce) {
    const a = parseInt(bce[1], 10);
    const b = bce[2] ? parseInt(bce[2], 10) : a;
    return -Math.round((a + b) / 2);
  }

  const cent = s.match(/(\d{1,2})(?:st|nd|rd|th)\s*century/i);
  if (cent) {
    return (parseInt(cent[1], 10) - 1) * 100 + 50;
  }

  const range = s.match(/(\d{2,4})s?\s*[–-]\s*(?:c\.\s*)?(\d{2,4})s?/);
  if (range) {
    let a = parseInt(range[1], 10);
    let b = parseInt(range[2], 10);
    if (b < 100 && a >= 1000) {
      b = Math.floor(a / 100) * 100 + b;
    }
    return Math.round((a + b) / 2);
  }

  const single = s.match(/(\d{3,4})(s?)/);
  if (single) {
    let y = parseInt(single[1], 10);
    if ((rawCategory === 'oil' || rawCategory === 'painting') && y >= 130 && y <= 200) {
      y = y * 10;
    } else if (single[2] === 's') {
      y += 50;
    }
    return y;
  }

  if (s.includes('商') || s.includes('周')) return -1000;
  if (s.includes('汉')) return 50;
  if (s.includes('唐')) return 750;
  if (s.includes('北宋')) return 1050;
  if (s.includes('南宋')) return 1200;
  if (s.includes('宋') || s.includes('辽') || s.includes('金')) return 1120;
  if (s.includes('元')) return 1320;
  if (s.includes('明')) return 1520;
  if (s.includes('清')) return 1740;
  if (s.includes('高丽')) return 1180;
  if (s.includes('朝鲜')) return 1650;
  if (s.includes('江户')) return 1750;
  return 1600;
}

export function formatYearLabel(year: number): string {
  if (!Number.isFinite(year)) return '古韵传世';
  if (year < 0) return `前${Math.abs(year)}年`;
  return `${year}年`;
}

export function classifyArtifactCategory(item: {
  category?: string;
  era?: string;
  name?: string;
}): Exclude<GalleryDisciplineId, 'all'> {
  if (item.category === 'oil' || item.category === 'painting') {
    return 'oil_painting';
  }
  const txt = `${item.era || ''} ${item.name || ''}`;
  if (/(中国|商|周|汉代|魏|晋|南北朝|隋|唐代|五代|宋代|北宋|南宋|辽代|金代|元代|明代|清代)/.test(txt)) {
    return 'cn_ceramic';
  }
  if (/(韩国|高丽|朝鲜|日本|江户|桃山|明治|室町|越南|泰国)/.test(txt)) {
    return 'east_asia';
  }
  if (/(古希腊|古罗马|古埃及|波斯|奥斯曼|伊斯兰|古美洲|叙利亚|伊朗|土耳其|秘鲁|墨西哥|美索不达米亚)/.test(txt)) {
    return 'ancient_world';
  }
  if (/(意大利|法国|英国|德国|荷兰|佛兰德斯|西班牙|欧洲|奥地利|瑞士|比利时|瑞典|俄国|美国)/.test(txt)) {
    return 'euro_ceramic';
  }
  return 'ancient_world';
}

export function resolveEpochByYear(year: number): GalleryEpochMeta {
  for (const ep of GALLERY_EPOCHS) {
    if (year >= ep.minYear && year <= ep.maxYear) {
      return ep;
    }
  }
  return year < 0 ? GALLERY_EPOCHS[0] : GALLERY_EPOCHS[GALLERY_EPOCHS.length - 1];
}

export function enrichArtifactForGallery<T extends ArtifactBaseInput>(item: T): EnrichedArtifact<T> {
  const year = parseArtifactYear(item.era, item.category);
  const disciplineId = classifyArtifactCategory(item);
  const meta = CATEGORY_MAP[disciplineId];
  const epoch = resolveEpochByYear(year);
  return {
    ...item,
    year,
    yearLabel: formatYearLabel(year),
    disciplineId,
    disciplineName: meta.name,
    disciplineShort: meta.shortName,
    disciplineAccent: meta.accent,
    epochId: epoch.id,
    epochTitle: epoch.title,
    epochAct: epoch.act,
  };
}

export function buildCategoryStats<T extends ArtifactBaseInput>(
  enrichedItems: EnrichedArtifact<T>[]
): GalleryCategoryStat[] {
  const counts: Record<GalleryDisciplineId, { total: number; cleared: number }> = {
    all: { total: 0, cleared: 0 },
    cn_ceramic: { total: 0, cleared: 0 },
    east_asia: { total: 0, cleared: 0 },
    ancient_world: { total: 0, cleared: 0 },
    euro_ceramic: { total: 0, cleared: 0 },
    oil_painting: { total: 0, cleared: 0 },
  };
  for (const item of enrichedItems) {
    counts.all.total += 1;
    if (item.unlocked) counts.all.cleared += 1;
    counts[item.disciplineId].total += 1;
    if (item.unlocked) counts[item.disciplineId].cleared += 1;
  }
  return GALLERY_CATEGORIES.map((cat) => ({
    ...cat,
    totalCount: counts[cat.id].total,
    clearedCount: counts[cat.id].cleared,
  }));
}

export function buildNarrativeTimeline<T extends ArtifactBaseInput>(
  enrichedItems: EnrichedArtifact<T>[],
  options: {
    activeCategory?: GalleryDisciplineId;
    onlyCleared?: boolean;
    keyword?: string;
    expandedLanes?: Record<string, boolean>;
    lanePreviewLimit?: number;
  } = {}
): {
  filteredItems: EnrichedArtifact<T>[];
  sections: NarrativeEpochSection<T>[];
  activeCategoryMeta: GalleryCategoryMeta;
} {
  const activeCategory: GalleryDisciplineId = options.activeCategory ?? 'all';
  const onlyCleared = Boolean(options.onlyCleared);
  const kw = String(options.keyword ?? '').trim().toLowerCase();
  const expandedLanes = options.expandedLanes ?? {};
  const lanePreviewLimit = options.lanePreviewLimit ?? 12;

  const filtered = enrichedItems.filter((item) => {
    if (activeCategory !== 'all' && item.disciplineId !== activeCategory) return false;
    if (onlyCleared && !item.unlocked) return false;
    if (!kw) return true;
    const orderText = String(item.order).padStart(3, '0');
    if (!item.unlocked) {
      return `${item.order} ${orderText} ${item.epochTitle} ${item.disciplineName}`
        .toLowerCase()
        .includes(kw);
    }
    return `${item.order} ${orderText} ${item.name} ${item.era} ${item.epochTitle} ${item.disciplineName} ${item.description ?? ''}`
      .toLowerCase()
      .includes(kw);
  });

  const sections: NarrativeEpochSection<T>[] = [];
  const laneCats = GALLERY_CATEGORIES.filter(
    (c): c is GalleryCategoryMeta & { id: Exclude<GalleryDisciplineId, 'all'> } => c.id !== 'all'
  );

  for (const ep of GALLERY_EPOCHS) {
    const epItems = filtered.filter((i) => i.epochId === ep.id);
    if (epItems.length === 0) continue;

    epItems.sort((a, b) => {
      if (a.unlocked !== b.unlocked) return a.unlocked ? -1 : 1;
      if (a.year !== b.year) return a.year - b.year;
      return a.order - b.order;
    });

    const clearedInEpoch = epItems.filter((i) => i.unlocked).length;
    const progressPct = Math.round((clearedInEpoch / epItems.length) * 100);

    const targetCats =
      activeCategory === 'all' ? laneCats : laneCats.filter((c) => c.id === activeCategory);
    const lanes: NarrativeLane<T>[] = [];

    for (const cat of targetCats) {
      const catItems = epItems.filter((i) => i.disciplineId === cat.id);
      if (catItems.length === 0) continue;
      const laneKey = `${ep.id}__${cat.id}`;
      const isExpanded = Boolean(expandedLanes[laneKey]);
      const shown = isExpanded ? catItems : catItems.slice(0, lanePreviewLimit);
      lanes.push({
        laneKey,
        categoryId: cat.id,
        categoryName: cat.name,
        categoryShort: cat.shortName,
        accent: cat.accent,
        totalCount: catItems.length,
        clearedCount: catItems.filter((i) => i.unlocked).length,
        hasMore: catItems.length > shown.length,
        remainingCount: Math.max(0, catItems.length - shown.length),
        isExpanded,
        items: shown,
      });
    }

    sections.push({
      id: ep.id,
      anchorId: `web-epoch-${ep.id}`,
      act: ep.act,
      title: ep.title,
      periodLabel: ep.periodLabel,
      milestone: ep.milestone,
      narrative: ep.narrative,
      totalCount: epItems.length,
      clearedCount: clearedInEpoch,
      progressPct,
      lanes,
    });
  }

  return {
    filteredItems: filtered,
    sections,
    activeCategoryMeta: CATEGORY_MAP[activeCategory] ?? CATEGORY_MAP.all,
  };
}
