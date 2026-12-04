import type { TableMaterialId } from './gameConfig';

export interface TablePreset {
  id: TableMaterialId;
  name: string;
  shortName: string;
  description: string;
  baseColor: string;
  vignetteColor: string;
  accentColor: string;
  grainAlpha: number;
  bounceMultiplier: number;
  slideDamping: number;
  impactFilterFreqHz: number;
  ceramicRingGain: number;
}

export const TABLE_PRESETS: Record<TableMaterialId, TablePreset> = {
  xuanpaper: {
    id: 'xuanpaper',
    name: '古宣素案（青花雅笺）',
    shortName: '古宣素案',
    description: '温润米白宣纸素案，四角浅青折枝花影，清晰衬托古瓷纹饰与釉彩',
    baseColor: '#F5F0E3',
    vignetteColor: '#E5DCC6',
    accentColor: '#C5D1DA',
    grainAlpha: 0.14,
    bounceMultiplier: 0.88,
    slideDamping: 0.9,
    impactFilterFreqHz: 680,
    ceramicRingGain: 1.0,
  },
  rosewood: {
    id: 'rosewood',
    name: '仿宋代紫檀木案',
    shortName: '紫檀木案',
    description: '温润木质纹理，撞击弹散均衡，沉稳木响伴随瓷裂清音',
    baseColor: '#261A15',
    vignetteColor: '#120B08',
    accentColor: '#3C281E',
    grainAlpha: 0.22,
    bounceMultiplier: 1.0,
    slideDamping: 0.92,
    impactFilterFreqHz: 520,
    ceramicRingGain: 0.95,
  },
  basalt: {
    id: 'basalt',
    name: '玄武岩石面',
    shortName: '玄武岩石',
    description: '冷峻石案质感，高弹高散射，撞击清脆高频混响更强',
    baseColor: '#262B30',
    vignetteColor: '#131619',
    accentColor: '#3A4149',
    grainAlpha: 0.26,
    bounceMultiplier: 1.25,
    slideDamping: 0.95,
    impactFilterFreqHz: 980,
    ceramicRingGain: 1.15,
  },
  velvet: {
    id: 'velvet',
    name: '深青色吸光丝绒',
    shortName: '天青丝绒',
    description: '高对比柔光丝绒台布，缓冲减弹，碎片落点更加集中',
    baseColor: '#162C30',
    vignetteColor: '#0A171A',
    accentColor: '#224146',
    grainAlpha: 0.18,
    bounceMultiplier: 0.65,
    slideDamping: 0.84,
    impactFilterFreqHz: 260,
    ceramicRingGain: 0.72,
  },
};

export const TABLE_PRESET_LIST: readonly TablePreset[] = [
  TABLE_PRESETS.xuanpaper,
  TABLE_PRESETS.rosewood,
  TABLE_PRESETS.basalt,
  TABLE_PRESETS.velvet,
];

export function getTablePreset(id: TableMaterialId): TablePreset {
  return TABLE_PRESETS[id] ?? TABLE_PRESETS.xuanpaper;
}
