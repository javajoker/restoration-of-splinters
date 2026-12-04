import type { GameConfig, TableMaterialId } from './gameConfig';
import type { Polygon } from '../core/geometry/types';

export type ArtifactCategory = 'ceramic' | 'painting' | 'oil' | 'ugc';
export type DifficultyStage = 1 | 2 | 3;

export type LevelSource =
  | { type: 'procedural'; generatorKey: string }
  | {
      type: 'image';
      imageUrl: string;
      thumbUrl?: string;
      width: number;
      height: number;
      contourPolygon?: Polygon;
    }
  | {
      type: 'ugc';
      ugcId: string;
      imageBlob: Blob;
      width: number;
      height: number;
    };

export interface LevelDefinition {
  id: string;
  order: number;
  name: string;
  era: string;
  description: string;
  category: ArtifactCategory;
  stage: DifficultyStage;
  is25D: boolean;
  defaultTable: TableMaterialId;
  fragmentCount: number;
  configOverride?: Partial<GameConfig>;
  targetTime3StarSec?: number;
  source: LevelSource;
}

export const BUILTIN_LEVELS: readonly LevelDefinition[] = [
  // 阶段一：初试身手 (01 - 05)
  {
    id: 'level-001',
    order: 1,
    name: '素釉青瓷圆盘',
    era: '宋 · 龙泉窑',
    description: '釉色如春水初生，温润似玉，器形圆融端庄，最宜初试金缮之艺。',
    category: 'ceramic',
    stage: 1,
    is25D: true,
    defaultTable: 'rosewood',
    fragmentCount: 6,
    configOverride: { halo_expand_range: 20, snap_overlap_threshold: 0.6 },
    source: { type: 'procedural', generatorKey: 'celadon-plate' },
  },
  {
    id: 'level-002',
    order: 2,
    name: '彩陶几何纹钵',
    era: '新石器 · 仰韶文化',
    description: '红陶细泥烧制，黑彩锯齿与旋涡纹饰古朴奔放，见证远古先民的审美秩序。',
    category: 'ceramic',
    stage: 1,
    is25D: true,
    defaultTable: 'basalt',
    fragmentCount: 8,
    configOverride: { halo_expand_range: 20, snap_overlap_threshold: 0.6 },
    source: { type: 'procedural', generatorKey: 'painted-pottery-bowl' },
  },
  {
    id: 'level-003',
    order: 3,
    name: '朱砂金箔抽象屏',
    era: '东方装饰 · 屏风小品',
    description: '朱砂底色之上洒以碎金流云与墨色孤峰，大色块构成鲜明视觉层次。',
    category: 'painting',
    stage: 1,
    is25D: false,
    defaultTable: 'velvet',
    fragmentCount: 9,
    configOverride: { halo_expand_range: 20, snap_overlap_threshold: 0.6 },
    source: { type: 'procedural', generatorKey: 'cinnabar-gold-screen' },
  },
  {
    id: 'level-004',
    order: 4,
    name: '几何色块静物画',
    era: '现代 · 构成静物',
    description: '暖赭、钴蓝与琥珀色块交错铺陈陶壶与果盘，轮廓清晰明快。',
    category: 'oil',
    stage: 1,
    is25D: false,
    defaultTable: 'rosewood',
    fragmentCount: 10,
    configOverride: { halo_expand_range: 20, snap_overlap_threshold: 0.6 },
    source: { type: 'procedural', generatorKey: 'geometric-still-life' },
  },
  {
    id: 'level-005',
    order: 5,
    name: '甜白釉暗花葵口碟',
    era: '明 · 永乐御窑',
    description: '胎体轻薄迎光见影，十瓣葵口宛若初绽白莲，内壁微浮暗刻缠枝纹。',
    category: 'ceramic',
    stage: 1,
    is25D: true,
    defaultTable: 'velvet',
    fragmentCount: 12,
    configOverride: { halo_expand_range: 20, snap_overlap_threshold: 0.6 },
    source: { type: 'procedural', generatorKey: 'sweet-white-saucer' },
  },

  // 阶段二：匠心修复 (06 - 10)
  {
    id: 'level-006',
    order: 6,
    name: '青花缠枝莲纹梅瓶',
    era: '明 · 景德镇窑',
    description: '小口短颈、丰肩敛腹，苏麻离青料发色浓艳沉着，缠枝宝相莲纹舒展灵动。',
    category: 'ceramic',
    stage: 2,
    is25D: true,
    defaultTable: 'rosewood',
    fragmentCount: 16,
    configOverride: { halo_expand_range: 15, snap_overlap_threshold: 0.7 },
    source: { type: 'procedural', generatorKey: 'blue-white-meiping' },
  },
  {
    id: 'level-007',
    order: 7,
    name: '青绿千里江山小景',
    era: '北宋 · 青绿山水',
    description: '石青石绿层染叠嶂群峰，金赭坡脚与苍翠松烟相映成趣，气象万千。',
    category: 'painting',
    stage: 2,
    is25D: false,
    defaultTable: 'rosewood',
    fragmentCount: 18,
    configOverride: { halo_expand_range: 15, snap_overlap_threshold: 0.7 },
    source: { type: 'procedural', generatorKey: 'green-mountains-scroll' },
  },
  {
    id: 'level-008',
    order: 8,
    name: '景德镇青花釉里红瓷盘',
    era: '清 · 景德镇官窑',
    description: '青花勾勒枝叶与海水纹，釉里红点染团花瑞果，红蓝交辉华贵典雅。',
    category: 'ceramic',
    stage: 2,
    is25D: true,
    defaultTable: 'velvet',
    fragmentCount: 20,
    configOverride: { halo_expand_range: 15, snap_overlap_threshold: 0.7 },
    source: { type: 'procedural', generatorKey: 'underglaze-red-blue-plate' },
  },
  {
    id: 'level-009',
    order: 9,
    name: '浮世波涛红日图',
    era: '江户 · 浮世版画',
    description: '普鲁士蓝巨浪翻卷如爪，绯红旭日悬于浅金天际，线条张力十足。',
    category: 'painting',
    stage: 2,
    is25D: false,
    defaultTable: 'basalt',
    fragmentCount: 22,
    configOverride: { halo_expand_range: 15, snap_overlap_threshold: 0.7 },
    source: { type: 'procedural', generatorKey: 'ukiyoe-red-wave' },
  },
  {
    id: 'level-010',
    order: 10,
    name: '粉彩百蝶葫芦瓶',
    era: '清 · 乾隆御窑',
    description: '双腹束腰如祥瑞葫芦，粉彩折枝花卉间彩蝶翩跹，寓意福禄绵长。',
    category: 'ceramic',
    stage: 2,
    is25D: true,
    defaultTable: 'velvet',
    fragmentCount: 26,
    configOverride: { halo_expand_range: 15, snap_overlap_threshold: 0.7 },
    source: { type: 'procedural', generatorKey: 'famille-rose-gourd' },
  },

  // 阶段三：传世孤品 (11 - 15)
  {
    id: 'level-011',
    order: 11,
    name: '汝窑天青无纹水仙盆',
    era: '北宋 · 汝官窑',
    description: '通体满施天青釉，雨过天青云破处，极简无纹却见釉光微澜，至难至美。',
    category: 'ceramic',
    stage: 3,
    is25D: true,
    defaultTable: 'rosewood',
    fragmentCount: 36,
    configOverride: { halo_expand_range: 10, snap_overlap_threshold: 0.75 },
    source: { type: 'procedural', generatorKey: 'ru-narcissus-basin' },
  },
  {
    id: 'level-012',
    order: 12,
    name: '寒江独钓水墨长卷',
    era: '南宋 · 院体水墨',
    description: '大片宣纸留白中仅一叶孤舟与淡墨远山，全凭气韵与墨色浓淡辨识碎片。',
    category: 'painting',
    stage: 3,
    is25D: false,
    defaultTable: 'basalt',
    fragmentCount: 40,
    configOverride: { halo_expand_range: 10, snap_overlap_threshold: 0.75 },
    source: { type: 'procedural', generatorKey: 'ink-winter-river' },
  },
  {
    id: 'level-013',
    order: 13,
    name: '钧窑月白釉紫斑玉壶春瓶',
    era: '宋 · 钧官窑',
    description: '入窑一色、出窑万彩，月白乳浊釉面自然窑变出瑰丽玫瑰紫红斑霞。',
    category: 'ceramic',
    stage: 3,
    is25D: true,
    defaultTable: 'velvet',
    fragmentCount: 45,
    configOverride: { halo_expand_range: 10, snap_overlap_threshold: 0.75 },
    source: { type: 'procedural', generatorKey: 'jun-yuhuchun-vase' },
  },
  {
    id: 'level-014',
    order: 14,
    name: '星夜漩涡古典油画',
    era: '后印象派 · 油画',
    description: '厚涂笔触旋转交织出深蓝星云与金色弦月，高密度碎片极富挑战性。',
    category: 'oil',
    stage: 3,
    is25D: false,
    defaultTable: 'basalt',
    fragmentCount: 50,
    configOverride: { halo_expand_range: 10, snap_overlap_threshold: 0.75 },
    source: { type: 'procedural', generatorKey: 'starry-swirl-oil' },
  },
  {
    id: 'level-015',
    order: 15,
    name: '龙泉窑粉青凤耳尊',
    era: '南宋 · 龙泉哥弟窑',
    description: '直颈盘口两侧雕塑展翅凤耳，通体粉青厚釉光泽莹润，六十片终极雅玩。',
    category: 'ceramic',
    stage: 3,
    is25D: true,
    defaultTable: 'rosewood',
    fragmentCount: 60,
    configOverride: { halo_expand_range: 10, snap_overlap_threshold: 0.75 },
    source: { type: 'procedural', generatorKey: 'longquan-phoenix-zun' },
  },
];
