#!/usr/bin/env node
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { extractNormalizedAlphaContour } from './contour.mjs';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '../..');

const CMA_API = 'https://openaccess-api.clevelandart.org/api/artworks/';
const SWIFT_SRC = path.join(__dirname, 'remove-bg.swift');
const REMOVE_BG_BIN = path.join(os.tmpdir(), 'splinters-remove-bg');

const ERA_REPLACEMENTS = [
  [/Northern Song/i, '北宋'],
  [/Southern Song/i, '南宋'],
  [/Song dynasty/i, '宋代'],
  [/Yuan dynasty/i, '元代'],
  [/Ming dynasty/i, '明代'],
  [/Qing dynasty/i, '清代'],
  [/Tang dynasty/i, '唐代'],
  [/Han dynasty/i, '汉代'],
  [/Six Dynasties/i, '六朝'],
  [/Jin dynasty/i, '金代'],
  [/Liao dynasty/i, '辽代'],
  [/Edo period/i, '日本江户'],
  [/Meiji period/i, '日本明治'],
  [/Momoyama/i, '日本桃山'],
  [/Joseon/i, '朝鲜王朝'],
  [/Goryeo/i, '高丽王朝'],
  [/China/i, '中国'],
  [/Jingdezhen/i, '景德镇'],
  [/Japan/i, '日本'],
  [/Korea/i, '韩国'],
  [/France|French/i, '法国'],
  [/Italy|Italian/i, '意大利'],
  [/Netherlands|Dutch/i, '荷兰'],
  [/England|British/i, '英国'],
  [/Germany|German/i, '德国'],
  [/Spain|Spanish/i, '西班牙'],
  [/America|United States/i, '美国'],
  [/Greece|Greek|Attic|South Italian|Apulian/i, '古希腊'],
  [/Iran|Persia|Safavid|Kashan/i, '波斯'],
  [/Egypt/i, '古埃及'],
  [/Peru|Moche|Nazca/i, '古安第斯'],
];

const CERAMIC_TYPE_ZH = [
  [/meiping/i, '梅瓶'],
  [/baluster vase/i, '观音尊'],
  [/bottle/i, '长颈瓶'],
  [/vase/i, '瓷瓶'],
  [/covered jar/i, '盖罐'],
  [/jar/i, '瓷罐'],
  [/stem ?cup/i, '高足杯'],
  [/tea ?bowl/i, '茶盏'],
  [/bowl/i, '瓷碗'],
  [/charger/i, '大瓷盘'],
  [/saucer/i, '碟'],
  [/dish|plate/i, '瓷盘'],
  [/ewer/i, '执壶'],
  [/pitcher|jug/i, '单柄壶'],
  [/teapot/i, '茶壶'],
  [/cup|beaker/i, '瓷杯'],
  [/censer|incense/i, '香炉'],
  [/pillow/i, '瓷枕'],
  [/basin|washer/i, '瓷洗'],
  [/horse/i, '陶马'],
  [/camel/i, '陶骆驼'],
  [/guardian|lokapala|warrior/i, '镇墓天王俑'],
  [/lady|woman|dancer|musician|attendant|official/i, '彩绘仕女人物俑'],
  [/lion|dog|dragon|phoenix|bird|duck|ram|boar|ox/i, '瑞兽陶塑'],
  [/box/i, '瓷盖盒'],
  [/krater/i, '双耳混酒陶缸'],
  [/amphora/i, '双耳细颈陶瓶'],
  [/hydria/i, '三耳汲水陶瓶'],
  [/lekythos/i, '细颈香油瓶'],
  [/oinochoe/i, '葡萄酒陶壶'],
  [/kylix/i, '双耳浅足酒杯'],
  [/flask/i, '扁壶'],
  [/pot|vessel/i, '古陶礼器'],
];

const MOTIF_ZH = [
  [/blue[- ]and[- ]white|underglaze blue/i, '青花'],
  [/celadon|longquan/i, '龙泉青瓷'],
  [/famille rose/i, '粉彩'],
  [/famille verte/i, '五彩'],
  [/sancai|three[- ]color/i, '三彩'],
  [/jun ware/i, '钧窑'],
  [/ding ware/i, '定窑白釉'],
  [/cizhou/i, '磁州窑'],
  [/guan ware/i, '官窑'],
  [/ru ware/i, '汝窑天青'],
  [/jian ware|hare'?s fur/i, '建窑兔毫'],
  [/imari|arita|nabeshima/i, '伊万里'],
  [/kakiemon/i, '柿右卫门'],
  [/lustre|luster/i, '虹彩釉'],
  [/turquoise/i, '孔雀蓝釉'],
  [/cobalt/i, '霁蓝釉'],
  [/iron[- ]brown|black[- ]glazed/i, '黑釉'],
  [/red[- ]figure/i, '红绘'],
  [/black[- ]figure/i, '黑绘'],
  [/dragon/i, '龙纹'],
  [/phoenix/i, '凤纹'],
  [/lotus/i, '缠枝莲'],
  [/peony/i, '牡丹'],
  [/chrysanthemum/i, '秋菊'],
  [/floral|flower/i, '花卉'],
  [/cloud/i, '祥云'],
  [/landscape/i, '山水'],
  [/lion/i, '狮耳'],
];

const PAINTING_REJECT_RE =
  /\b(shell|fan|bowl|plate|dish|box|tray|screen|lacquer|ceramic|pottery|porcelain|vessel|fragment|lid|cover|scroll|hanging scroll|handscroll|album|textile|tapestry|tile|medallion|miniature|triptych|diptych|altarpiece|stained glass|fresco)\b/i;

function formatEraZh(item) {
  const culture = Array.isArray(item.culture) ? item.culture[0] || '' : String(item.culture || '');
  const date = item.creation_date || '';
  const combined = `${culture} ${date}`;
  const tags = [];
  for (const [re, zh] of ERA_REPLACEMENTS) {
    if (re.test(combined) && !tags.includes(zh)) {
      tags.push(zh);
      if (tags.length >= 2) break;
    }
  }
  const dateShort = date ? date.replace(/\s*\(.*?\)/g, '').slice(0, 18) : '';
  if (tags.length > 0 && dateShort) return `${tags.join(' · ')} (${dateShort})`;
  if (tags.length > 0) return tags.join(' · ');
  return dateShort || '克利夫兰艺术博物馆藏';
}

function formatArtworkName(item, isCeramic, usedNames) {
  const rawTitle = String(item.title || '').replace(/\s+/g, ' ').trim();
  const shortEn = rawTitle.split(/[:;(]/)[0].trim();

  let candidate = '';
  if (isCeramic) {
    const motifs = [];
    for (const [re, zh] of MOTIF_ZH) {
      if (re.test(`${rawTitle} ${item.technique || ''}`) && !motifs.includes(zh)) {
        motifs.push(zh);
        if (motifs.length >= 2) break;
      }
    }
    let form = '古瓷雅器';
    for (const [re, zh] of CERAMIC_TYPE_ZH) {
      if (re.test(rawTitle)) {
        form = zh;
        break;
      }
    }
    const eraTag = formatEraZh(item).split(' ')[0].replace(/·.*/, '').slice(0, 4);
    const motifStr = motifs.join('');
    candidate = `${eraTag}${motifStr}${form}`.slice(0, 16);
  } else {
    candidate = shortEn.length <= 22 ? shortEn : `${shortEn.slice(0, 20)}…`;
  }

  // 去重：若出现重名则附加精致序号标识，避免百关列表同名
  if (usedNames.has(candidate)) {
    const count = usedNames.get(candidate) + 1;
    usedNames.set(candidate, count);
    const roman = ['Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ'];
    candidate = `${candidate} ${roman[count - 2] || `#${count}`}`;
  } else {
    usedNames.set(candidate, 1);
  }
  return candidate;
}

/**
 * 为每件真实馆藏撰写富有文化温度与艺术赏析价值的中文介绍（供通关交代卡与珍宝阁检视页展示）
 */
function buildCuratorialDescription(item, isCeramic, zhName, eraZh) {
  const rawTitle = String(item.title || '').replace(/\s+/g, ' ').trim();
  const creator = item.creators?.[0]?.description?.replace(/\s+/g, ' ').trim() || '';
  const tech = String(item.technique || '').replace(/\s+/g, ' ').trim();
  const culture = Array.isArray(item.culture) ? item.culture[0] || '' : String(item.culture || '');
  const wall = String(item.wall_description || '').replace(/\s+/g, ' ').trim();
  const funFact = String(item.fun_fact || '').replace(/\s+/g, ' ').trim();
  const accNo = item.accession_number || '';

  const sentences = [];

  if (isCeramic) {
    sentences.push(`此件《${zhName}》出自${eraZh}，现永久珍藏于克利夫兰艺术博物馆（馆藏号 ${accNo}）。`);

    // 根据工艺与文化特征生成中文工艺赏析
    const combined = `${rawTitle} ${tech} ${culture}`.toLowerCase();
    if (/blue[- ]and[- ]white|underglaze blue/.test(combined)) {
      sentences.push('器身胎质洁白致密，以钴料在釉下绘制雅致青花纹饰，入窑高温烧成后蓝白分明、清逸隽永。');
    } else if (/celadon|longquan/.test(combined)) {
      sentences.push('通体施温润青釉，釉层肥厚如玉、光泽内敛沉静，尽显东方陶瓷崇尚自然淡雅的审美意趣。');
    } else if (/sancai|three[- ]color|tang/.test(combined)) {
      sentences.push('造型饱满生动，釉彩在烧造中自然流淌交融，折射出盛唐开放包容、气度恢宏的工艺风尚。');
    } else if (/famille rose|famille verte|enamel/.test(combined)) {
      sentences.push('器表施以精致彩绘釉料，设色明丽柔润、层次丰富细腻，展现极高的官窑彩瓷烧造水准。');
    } else if (/jun|guan|ru|song|ding|cizhou|jian/.test(combined)) {
      sentences.push('器形线条端庄克制，不尚繁缛雕琢而以釉色与比例取胜，蕴含宋韵文人极简风雅之美。');
    } else if (/red[- ]figure|black[- ]figure|greek|attic|italian/.test(combined)) {
      sentences.push('器型修长典雅，以古希腊经典的红绘或黑绘技法勾勒神话叙事与几何纹带，兼具实用与礼仪价值。');
    } else if (/iran|persia|luster|turquoise/.test(combined)) {
      sentences.push('施以瑰丽低温釉彩与伊斯兰几何缠枝图案，釉面在光线流转间呈现迷人的金属光泽与异域风情。');
    } else {
      sentences.push('器型比例匀称考究，胎釉结合紧密温润，每一处弧线与细节都凝聚着古代陶工的匠心技艺。');
    }

    if (tech) {
      sentences.push(`原馆藏工艺记录：${rawTitle}（${tech}）。`);
    }
  } else {
    const artistPart = creator ? `由 ${creator} 创作于${eraZh}` : `创作于${eraZh}`;
    sentences.push(`名作《${rawTitle}》${artistPart}，现为克利夫兰艺术博物馆 CC0 永久典藏（${accNo}）。`);

    const combined = `${rawTitle} ${tech} ${culture} ${wall}`.toLowerCase();
    if (/oil on canvas|oil on wood|oil on panel/.test(combined)) {
      sentences.push('画家以饱满的油彩笔触层叠光影与肌理，色彩过渡微妙而富有戏剧张力，经得起放大细赏。');
    } else if (/woodblock|ukiyo|japan/.test(combined)) {
      sentences.push('采用传统浮世绘木版套印工艺，构图极具装饰感与节奏张力，色彩清雅明快。');
    } else if (/watercolor|gouache|pastel/.test(combined)) {
      sentences.push('画面设色通透灵动，巧妙利用留白与柔和晕染营造出诗意的光影氛围。');
    } else {
      sentences.push('构图严谨而富有叙事感染力，人物神态或山川光影刻画入微，是馆藏中极具代表性的艺术佳作。');
    }

    if (funFact) {
      sentences.push(`馆藏札记：${funFact.slice(0, 120)}${funFact.length > 120 ? '…' : ''}`);
    } else if (wall) {
      sentences.push(`展签摘要：${wall.slice(0, 110)}${wall.length > 110 ? '…' : ''}`);
    }
  }

  return sentences.join(' ');
}

async function ensureVisionBinary() {
  try {
    await fs.access(REMOVE_BG_BIN);
    return;
  } catch {
    console.log('[museum] 正在编译 macOS Vision 自动去背景工具...');
    await execFileAsync('swiftc', ['-O', SWIFT_SRC, '-o', REMOVE_BG_BIN]);
  }
}

async function fetchCmaBatch(params) {
  const qs = new URLSearchParams({ cc0: '1', has_image: '1', ...params });
  const url = `${CMA_API}?${qs.toString()}`;
  const { stdout } = await execFileAsync('curl', ['-fsSL', '--max-time', '25', url], {
    maxBuffer: 24 * 1024 * 1024,
  });
  return JSON.parse(stdout).data || [];
}

async function downloadFile(url, destPath) {
  await execFileAsync('curl', ['-fsSL', '--max-time', '25', '-o', destPath, url]);
}

async function runWithConcurrency(items, concurrency, worker) {
  const results = [];
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => next()));
  return results;
}

/**
 * 严格检测去背景瓷器 PNG：
 * 1) 四角必须彻底透明（防止背景没去掉）
 * 2) 外缘 3px 边框透明度 >= 72%
 * 3) 实心面积在 18%~86% 之间
 */
async function auditCeramicCutout(pngPath) {
  const meta = await sharp(pngPath).metadata();
  if (!meta.width || !meta.height) return null;
  const aspect = meta.width / meta.height;
  if (aspect > 1.75 || aspect < 0.48) return null;

  const sw = Math.min(200, meta.width);
  const sh = Math.max(24, Math.round((meta.height / meta.width) * sw));
  const { data: rgba, info } = await sharp(pngPath)
    .resize(sw, sh, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const alpha = new Uint8Array(w * h);
  let opaque = 0;
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = rgba[i * 4 + 3];
    if (alpha[i] >= 32) opaque++;
  }
  const solidRatio = opaque / alpha.length;
  if (solidRatio > 0.86 || solidRatio < 0.18) return null;

  // 严格检查四角 6x6 必须全透明
  const checkCornerTransparent = (cx, cy) => {
    let sum = 0;
    let cnt = 0;
    for (let y = cy; y < Math.min(h, cy + 6); y++) {
      for (let x = cx; x < Math.min(w, cx + 6); x++) {
        sum += alpha[y * w + x];
        cnt++;
      }
    }
    return cnt > 0 && sum / cnt < 10;
  };
  if (
    !checkCornerTransparent(0, 0) ||
    !checkCornerTransparent(w - 6, 0) ||
    !checkCornerTransparent(0, h - 6) ||
    !checkCornerTransparent(w - 6, h - 6)
  ) {
    return null;
  }

  // 检查四边外圈透明度
  let borderTotal = 0;
  let borderTrans = 0;
  for (let x = 0; x < w; x++) {
    for (const y of [0, 1, h - 2, h - 1]) {
      borderTotal++;
      if (alpha[y * w + x] < 24) borderTrans++;
    }
  }
  for (let y = 0; y < h; y++) {
    for (const x of [0, 1, w - 2, w - 1]) {
      borderTotal++;
      if (alpha[y * w + x] < 24) borderTrans++;
    }
  }
  if (borderTrans / Math.max(1, borderTotal) < 0.72) return null;

  // 剔除左右并排双件（如成对镇墓俑/成对瓷瓶，中轴透明带会导致单轮廓仅切到其中一件）
  const midX0 = Math.floor(w * 0.46);
  const midX1 = Math.max(midX0 + 1, Math.ceil(w * 0.54));
  let midTotal = 0;
  let midOpaque = 0;
  for (let y = 0; y < h; y++) {
    for (let x = midX0; x < midX1; x++) {
      midTotal++;
      if (alpha[y * w + x] >= 32) midOpaque++;
    }
  }
  if (midOpaque / Math.max(1, midTotal) < 0.1) return null;

  const contourPolygon = extractNormalizedAlphaContour(alpha, w, h, 32, 92);
  if (!contourPolygon || contourPolygon.length < 12) return null;

  return { contourPolygon };
}

/**
 * 严格检测油画/名画是否为真正满幅画布（剔除带灰色摄影棚背景的贝壳、扇面、器物或装裱宽边，如原 003/005）
 */
async function auditFullBleedPainting(jpgPath) {
  const meta = await sharp(jpgPath).metadata();
  if (!meta.width || !meta.height) return false;
  const aspect = meta.width / meta.height;
  if (aspect > 1.75 || aspect < 0.55) return false;

  const { data: rgb, info } = await sharp(jpgPath)
    .resize(120, 120, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const w = info.width;
  const h = info.height;
  const patchStats = (x0, y0) => {
    let rS = 0, gS = 0, bS = 0, cnt = 0;
    const vals = [];
    for (let y = y0; y < y0 + 10; y++) {
      for (let x = x0; x < x0 + 10; x++) {
        const i = (y * w + x) * 3;
        const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
        rS += r; gS += g; bS += b; cnt++;
        vals.push((r + g + b) / 3);
      }
    }
    const meanR = rS / cnt, meanG = gS / cnt, meanB = bS / cnt;
    const meanL = (meanR + meanG + meanB) / 3;
    const variance = vals.reduce((s, v) => s + (v - meanL) ** 2, 0) / cnt;
    const sat = Math.max(meanR, meanG, meanB) - Math.min(meanR, meanG, meanB);
    return { meanR, meanG, meanB, std: Math.sqrt(variance), sat };
  };

  const corners = [
    patchStats(2, 2),
    patchStats(w - 12, 2),
    patchStats(2, h - 12),
    patchStats(w - 12, h - 12),
  ];

  // 若四个角都是低方差、低饱和度且颜色几乎一致的灰/白/黑棚拍背景，果断淘汰！
  const allFlat = corners.every((c) => c.std < 5.5 && c.sat < 16);
  const maxCornerDiff = Math.max(
    ...corners.map(
      (c) =>
        Math.abs(c.meanR - corners[0].meanR) +
        Math.abs(c.meanG - corners[0].meanG) +
        Math.abs(c.meanB - corners[0].meanB)
    )
  );
  if (allFlat && maxCornerDiff < 28) {
    return false;
  }

  return true;
}

function assignLevelDifficulty(order1Based) {
  let stage = 1;
  let fragmentCount = 8;
  let halo = 20;
  let threshold = 0.62;

  if (order1Based <= 20) {
    stage = 1;
    fragmentCount = Math.round(6 + ((order1Based - 1) / 19) * 8);
    halo = 20;
    threshold = 0.62;
  } else if (order1Based <= 60) {
    stage = 2;
    fragmentCount = Math.round(15 + ((order1Based - 21) / 39) * 15);
    halo = 15;
    threshold = 0.7;
  } else {
    stage = 3;
    fragmentCount = Math.round(32 + ((order1Based - 61) / 39) * 22);
    halo = 11;
    threshold = 0.74;
  }

  return {
    stage,
    fragmentCount,
    defaultTable: 'xuanpaper',
    configOverride: {
      halo_expand_range: halo,
      snap_overlap_threshold: threshold,
    },
  };
}

async function main() {
  const TARGET_TOTAL = 100;
  const TARGET_CERAMICS = 65;
  const TARGET_PAINTINGS = 35;

  await ensureVisionBinary();

  console.log('[museum] 正在检索克利夫兰艺术博物馆 (CC0) 瓷器与满幅名画候选池...');
  const [cnCeramics1, cnCeramics2, worldCeramics, euPaintings, usPaintings, jpPrints] =
    await Promise.all([
      fetchCmaBatch({ department: 'Chinese Art', type: 'Ceramic', limit: '100' }),
      fetchCmaBatch({ department: 'Chinese Art', type: 'Ceramic', limit: '60', skip: '100' }),
      fetchCmaBatch({ type: 'Ceramic', limit: '90', skip: '20' }),
      fetchCmaBatch({ department: 'European Painting and Sculpture', type: 'Painting', limit: '70' }),
      fetchCmaBatch({ department: 'American Painting and Sculpture', type: 'Painting', limit: '45' }),
      fetchCmaBatch({ department: 'Japanese Art', type: 'Print', limit: '30' }),
    ]);

  const seenIds = new Set();
  const filterCommon = (arr) =>
    arr.filter((item) => {
      if (!item?.id || seenIds.has(item.id)) return false;
      const web = item.images?.web;
      if (!web?.url) return false;
      const w = Number(web.width || 0);
      const h = Number(web.height || 0);
      if (w < 320 || h < 320) return false;
      const ratio = w / h;
      if (ratio > 1.75 || ratio < 0.48) return false;
      seenIds.add(item.id);
      return true;
    });

  const ceramicPool = [...filterCommon(cnCeramics1), ...filterCommon(cnCeramics2), ...filterCommon(worldCeramics)].filter(
    (item) => !/\b(pair|two|set of|trio|four|five|group of)\b/i.test(String(item.title || ''))
  );
  const paintingPool = [
    ...filterCommon(euPaintings).map((x) => ({ ...x, _cat: 'oil' })),
    ...filterCommon(usPaintings).map((x) => ({ ...x, _cat: 'oil' })),
    ...filterCommon(jpPrints).map((x) => ({ ...x, _cat: 'painting' })),
  ].filter((item) => {
    const checkStr = `${item.title || ''} ${item.technique || ''}`;
    // 严格剔除贝壳、扇面、立轴装裱等非满幅画布（彻底杜绝 003 / 005 类带灰底藏品）
    return !PAINTING_REJECT_RE.test(checkStr);
  });

  console.log(`[museum] 候选池就绪：瓷器 ${ceramicPool.length} 件，满幅画作 ${paintingPool.length} 幅`);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'splinters-museum-v2-'));
  const outPublicDir = path.join(PROJECT_ROOT, 'public/assets/imported');
  const outLevelsDir = path.join(outPublicDir, 'levels');
  await fs.rm(outLevelsDir, { recursive: true, force: true });
  await fs.mkdir(outLevelsDir, { recursive: true });

  const acceptedCeramics = [];
  const acceptedPaintings = [];

  try {
    // 1. 分批下载 + Vision 抠图 + 严格四角透明质检，直到凑齐 65 件干净去底瓷器
    const ceramicCandidates = ceramicPool.slice(0, 120);
    console.log(`[museum] 下载 ${ceramicCandidates.length} 件候选瓷器原图...`);
    const dlCeramics = (
      await runWithConcurrency(ceramicCandidates, 8, async (item, idx) => {
        const rawPath = path.join(tmpDir, `cer_${idx}.jpg`);
        const cutPath = path.join(tmpDir, `cer_${idx}.png`);
        try {
          await downloadFile(item.images.web.url, rawPath);
          return { item, rawPath, cutPath };
        } catch {
          return null;
        }
      })
    ).filter(Boolean);

    console.log(`[museum] 使用 macOS Vision 批量去背景 (${dlCeramics.length} 件)...`);
    const batches = [];
    for (let i = 0; i < dlCeramics.length; i += 12) {
      batches.push(dlCeramics.slice(i, i + 12));
    }
    await runWithConcurrency(batches, 3, async (batch) => {
      const cliArgs = [];
      for (const e of batch) cliArgs.push(e.rawPath, e.cutPath);
      try {
        await execFileAsync(REMOVE_BG_BIN, cliArgs, { maxBuffer: 8 * 1024 * 1024 });
      } catch {
        // 个别图片跳过
      }
    });

    for (const e of dlCeramics) {
      if (acceptedCeramics.length >= TARGET_CERAMICS) break;
      try {
        await fs.access(e.cutPath);
        const audited = await auditCeramicCutout(e.cutPath);
        if (!audited) continue;
        acceptedCeramics.push({
          item: e.item,
          srcPath: e.cutPath,
          is25D: true,
          category: 'ceramic',
          contourPolygon: audited.contourPolygon,
        });
      } catch {
        continue;
      }
    }
    console.log(`[museum] 严格去背景质检通过瓷器：${acceptedCeramics.length} 件`);

    // 2. 下载并严格质检满幅名画（剔除一切带灰底/白边棚拍图）
    const needPaintings = Math.max(TARGET_PAINTINGS, TARGET_TOTAL - acceptedCeramics.length);
    const paintCandidates = paintingPool.slice(0, needPaintings + 40);
    console.log(`[museum] 下载并质检 ${paintCandidates.length} 幅满幅名画...`);
    const dlPaintings = (
      await runWithConcurrency(paintCandidates, 8, async (item, idx) => {
        const rawPath = path.join(tmpDir, `pnt_${idx}.jpg`);
        try {
          await downloadFile(item.images.web.url, rawPath);
          const ok = await auditFullBleedPainting(rawPath);
          if (!ok) return null;
          return {
            item,
            srcPath: rawPath,
            is25D: false,
            category: item._cat || 'oil',
            contourPolygon: undefined,
          };
        } catch {
          return null;
        }
      })
    ).filter(Boolean);

    for (const p of dlPaintings) {
      if (acceptedPaintings.length >= needPaintings) break;
      acceptedPaintings.push(p);
    }
    console.log(`[museum] 满幅名画质检通过：${acceptedPaintings.length} 幅`);

    // 3. 交错编排 100 关（前 10 关穿插精美的去底古瓷与满幅油画/浮世绘）
    const combined = [];
    let ci = 0;
    let pi = 0;
    while (combined.length < TARGET_TOTAL && (ci < acceptedCeramics.length || pi < acceptedPaintings.length)) {
      if (ci < acceptedCeramics.length) combined.push(acceptedCeramics[ci++]);
      if (combined.length < TARGET_TOTAL && ci < acceptedCeramics.length) {
        combined.push(acceptedCeramics[ci++]);
      }
      if (combined.length < TARGET_TOTAL && pi < acceptedPaintings.length) {
        combined.push(acceptedPaintings[pi++]);
      }
    }

    const usedNames = new Map();
    const prepared = combined.map((entry, idx) => {
      const order = idx + 1;
      const era = formatEraZh(entry.item);
      const name = formatArtworkName(entry.item, entry.is25D, usedNames);
      const description = buildCuratorialDescription(entry.item, entry.is25D, name, era);
      return { ...entry, order, era, name, description };
    });

    console.log(`[museum] 导出 ${prepared.length} 关发布级 WebP 大图与缩略图...`);
    const manifestLevels = await runWithConcurrency(prepared, 6, async (entry) => {
      const id = `museum-${String(entry.order).padStart(3, '0')}`;
      const mainFilename = `${id}.webp`;
      const thumbFilename = `${id}.thumb.webp`;

      const srcMeta = await sharp(entry.srcPath).rotate().metadata();
      const maxDim = 920;
      const scale = Math.min(1, maxDim / Math.max(srcMeta.width, srcMeta.height));
      const outW = Math.max(120, Math.round(srcMeta.width * scale));
      const outH = Math.max(120, Math.round(srcMeta.height * scale));

      await sharp(entry.srcPath)
        .rotate()
        .resize(outW, outH, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 84, alphaQuality: 92 })
        .toFile(path.join(outLevelsDir, mainFilename));

      await sharp(entry.srcPath)
        .rotate()
        .resize(260, 260, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 76, alphaQuality: 88 })
        .toFile(path.join(outLevelsDir, thumbFilename));

      const diff = assignLevelDifficulty(entry.order);
      return {
        id,
        order: entry.order,
        name: entry.name,
        era: entry.era,
        description: entry.description,
        category: entry.category,
        stage: diff.stage,
        is25D: entry.is25D,
        defaultTable: diff.defaultTable,
        fragmentCount: diff.fragmentCount,
        imageUrl: `./assets/imported/levels/${mainFilename}`,
        thumbUrl: `./assets/imported/levels/${thumbFilename}`,
        width: outW,
        height: outH,
        ...(entry.contourPolygon ? { contourPolygon: entry.contourPolygon } : {}),
        configOverride: diff.configOverride,
      };
    });

    const manifestPath = path.join(PROJECT_ROOT, 'src/config/importedLevels.generated.json');
    const manifest = {
      generatedAt: new Date().toISOString(),
      replaceBuiltins: true,
      sourceAttribution: 'Cleveland Museum of Art Open Access Collection (CC0 1.0 Public Domain)',
      levels: manifestLevels,
      tables: {},
      audio: {},
    };
    await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

    console.log(
      `[museum] 全部质检完成！共 ${manifestLevels.length} 关（去背景瓷器 ${manifestLevels.filter((x) => x.is25D).length} 关 + 满幅名画 ${manifestLevels.filter((x) => !x.is25D).length} 关），全部配备中文馆藏赏析描述。`
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[museum] 采集失败:', err);
  process.exitCode = 1;
});
