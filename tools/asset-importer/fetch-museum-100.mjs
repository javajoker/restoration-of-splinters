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
  [/Shang dynasty/i, '商代'],
  [/Zhou dynasty/i, '周代'],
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
  [/Flanders|Flemish/i, '佛兰德斯'],
  [/England|British/i, '英国'],
  [/Germany|German/i, '德国'],
  [/Spain|Spanish/i, '西班牙'],
  [/America|United States/i, '美国'],
  [/Greece|Greek|Attic|South Italian|Apulian|Corinthian/i, '古希腊'],
  [/Rome|Roman/i, '古罗马'],
  [/Iran|Persia|Safavid|Kashan|Nishapur/i, '波斯'],
  [/Turkey|Ottoman|Iznik/i, '奥斯曼'],
  [/Egypt/i, '古埃及'],
  [/Peru|Moche|Nazca|Maya|Mexico/i, '古美洲'],
  [/India/i, '印度'],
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
  [/saucer/i, '瓷碟'],
  [/dish|plate/i, '瓷盘'],
  [/ewer/i, '执壶'],
  [/pitcher|jug/i, '单柄壶'],
  [/teapot/i, '茶壶'],
  [/cup|beaker|goblet/i, '古杯'],
  [/censer|incense/i, '香炉'],
  [/pillow/i, '瓷枕'],
  [/basin|washer/i, '瓷洗'],
  [/horse/i, '陶马'],
  [/camel/i, '陶骆驼'],
  [/guardian|lokapala|warrior/i, '镇墓天王俑'],
  [/lady|woman|dancer|musician|attendant|official/i, '彩绘人物俑'],
  [/lion|dog|dragon|phoenix|bird|duck|ram|boar|ox|cat|elephant/i, '瑞兽器'],
  [/box/i, '盖盒'],
  [/krater/i, '双耳混酒缸'],
  [/amphora/i, '双耳细颈瓶'],
  [/hydria/i, '三耳汲水瓶'],
  [/lekythos/i, '细颈香油瓶'],
  [/oinochoe/i, '葡萄酒壶'],
  [/kylix/i, '双耳浅足杯'],
  [/flask/i, '扁壶'],
  [/urn/i, '礼仪宝坛'],
  [/tureen/i, '双耳汤盅'],
  [/candlestick/i, '古烛台'],
  [/vessel|pot|tripod|ding|gui|zun|hu\b/i, '古礼器'],
];

const MOTIF_ZH = [
  [/blue[- ]and[- ]white|underglaze blue/i, '青花'],
  [/celadon|longquan/i, '龙泉青瓷'],
  [/famille rose/i, '粉彩'],
  [/famille verte/i, '五彩'],
  [/sancai|three[- ]color/i, '三彩'],
  [/jun ware/i, '钧窑'],
  [/ding ware/i, '定窑'],
  [/cizhou/i, '磁州窑'],
  [/guan ware/i, '官窑'],
  [/ru ware/i, '汝窑'],
  [/jian ware|hare'?s fur/i, '建窑'],
  [/imari|arita|nabeshima/i, '伊万里'],
  [/kakiemon/i, '柿右卫门'],
  [/iznik/i, '伊兹尼克'],
  [/majolica|maiolica/i, '马约利卡'],
  [/lustre|luster/i, '虹彩釉'],
  [/turquoise/i, '孔雀蓝釉'],
  [/cobalt/i, '霁蓝釉'],
  [/iron[- ]brown|black[- ]glazed/i, '黑釉'],
  [/red[- ]figure/i, '红绘'],
  [/black[- ]figure/i, '黑绘'],
  [/gilt|gold/i, '鎏金'],
  [/bronze/i, '青铜'],
  [/glass/i, '琉璃'],
  [/dragon/i, '龙纹'],
  [/phoenix/i, '凤纹'],
  [/lotus/i, '缠枝莲'],
  [/peony/i, '牡丹'],
  [/floral|flower/i, '花卉'],
  [/landscape/i, '山水'],
  [/lion/i, '狮耳'],
];

const PAINTING_REJECT_RE =
  /\b(shell|fan|bowl|plate|dish|box|tray|screen|lacquer|ceramic|pottery|porcelain|vessel|fragment|lid|cover|scroll|hanging scroll|handscroll|album|textile|tapestry|tile|medallion|miniature|triptych|diptych|altarpiece|stained glass|fresco|icon|roundel|tondo|oval)\b/i;

const MULTI_OBJECT_RE =
  /\b(pair|two|set of|trio|four|five|six|group of|matching|and cover|with cover)\b/i;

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
    candidate = `${eraTag}${motifs.join('')}${form}`.slice(0, 16);
  } else {
    candidate = shortEn.length <= 22 ? shortEn : `${shortEn.slice(0, 20)}…`;
  }

  if (usedNames.has(candidate)) {
    const count = usedNames.get(candidate) + 1;
    usedNames.set(candidate, count);
    candidate = `${candidate}·${count}`;
  } else {
    usedNames.set(candidate, 1);
  }
  return candidate;
}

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
    const combined = `${rawTitle} ${tech} ${culture}`.toLowerCase();
    if (/blue[- ]and[- ]white|underglaze blue/.test(combined)) {
      sentences.push('器身胎质洁白致密，釉下青花发色清雅沉着，笔触流畅自然，尽显古典制瓷神韵。');
    } else if (/celadon|longquan/.test(combined)) {
      sentences.push('通体满施温润青釉，釉色如春水含烟、质若美玉，体现东方陶瓷崇尚清雅内敛之美。');
    } else if (/sancai|three[- ]color|tang/.test(combined)) {
      sentences.push('造型饱满生动，低温铅釉在窑火中自然流淌交融，折射出盛唐气度恢宏的艺术风貌。');
    } else if (/famille rose|famille verte|enamel|iznik|maiolica/.test(combined)) {
      sentences.push('器表彩绘纹饰繁复华美、设色柔润明快，展现出极高的彩瓷绘饰与烧造水准。');
    } else if (/jun|guan|ru|song|ding|cizhou|jian/.test(combined)) {
      sentences.push('器形线条端庄克制，不尚繁缛雕琢而以釉色与比例取胜，蕴含宋韵极简风雅。');
    } else if (/red[- ]figure|black[- ]figure|greek|attic|italian/.test(combined)) {
      sentences.push('器型修长均衡，以古希腊经典红绘或黑绘技法描绘神话与生活场景，兼具实用与礼仪价值。');
    } else if (/iran|persia|luster|turquoise/.test(combined)) {
      sentences.push('施以瑰丽釉彩与几何缠枝纹样，光线流转间呈现迷人的虹彩光泽与异域工艺美学。');
    } else if (/glass/.test(combined)) {
      sentences.push('器体晶莹通透、线条圆融流畅，呈现古代玻璃吹制与装饰工艺的精湛造诣。');
    } else {
      sentences.push('器型比例匀称考究，胎釉结合温润细腻，每一处弧线都凝聚着古代匠人的专注与巧思。');
    }
    if (tech) {
      sentences.push(`原馆藏工艺记录：${rawTitle}（${tech}）。`);
    }
  } else {
    const artistPart = creator ? `由 ${creator} 创作于${eraZh}` : `创作于${eraZh}`;
    sentences.push(`名作《${rawTitle}》${artistPart}，现为克利夫兰艺术博物馆 CC0 永久典藏（${accNo}）。`);
    const combined = `${rawTitle} ${tech} ${culture} ${wall}`.toLowerCase();
    if (/oil on canvas|oil on wood|oil on panel/.test(combined)) {
      sentences.push('画家以细腻饱满的油彩笔触层叠光影与肌理，色彩层次丰富而富有戏剧张力，耐人细赏。');
    } else if (/woodblock|ukiyo|japan/.test(combined)) {
      sentences.push('采用传统浮世绘木版套印技法，构图简洁大胆而富有装饰节奏，设色清丽雅致。');
    } else if (/watercolor|gouache|pastel/.test(combined)) {
      sentences.push('设色通透灵动，善用留白与柔和晕染勾勒出诗意的光影氛围。');
    } else {
      sentences.push('构图严谨而富有叙事感染力，光影与细节刻画入微，是馆藏中颇具代表性的艺术佳作。');
    }
    if (funFact) {
      sentences.push(`馆藏札记：${funFact.slice(0, 110)}${funFact.length > 110 ? '…' : ''}`);
    } else if (wall) {
      sentences.push(`展签摘要：${wall.slice(0, 100)}${wall.length > 100 ? '…' : ''}`);
    }
  }
  return sentences.join(' ');
}

async function ensureVisionBinary() {
  try {
    await fs.access(REMOVE_BG_BIN);
    return;
  } catch {
    console.log('[museum-500] 正在编译 macOS Vision 自动去背景工具...');
    await execFileAsync('swiftc', ['-O', SWIFT_SRC, '-o', REMOVE_BG_BIN]);
  }
}

async function fetchCmaBatch(params) {
  const qs = new URLSearchParams({ cc0: '1', has_image: '1', ...params });
  const url = `${CMA_API}?${qs.toString()}`;
  const { stdout } = await execFileAsync('curl', ['-fsSL', '--max-time', '30', url], {
    maxBuffer: 32 * 1024 * 1024,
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
 * 严格单件去底器物质检：
 * 1) 四角全透明  2) 外缘透明度 >= 72%  3) 实心占比 18%~86%  4) 中轴连通性 >= 10%（剔除并排双件）
 * 轮廓压缩至最多 58 顶点、3 位小数，兼顾高精度与 500 关极轻包体
 */
async function auditCeramicCutout(pngPath) {
  const meta = await sharp(pngPath).metadata();
  if (!meta.width || !meta.height) return null;
  const aspect = meta.width / meta.height;
  if (aspect > 1.75 || aspect < 0.48) return null;

  const sw = Math.min(180, meta.width);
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

  // 中轴连通性检测：剔除左右成对双件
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

  const rawContour = extractNormalizedAlphaContour(alpha, w, h, 32, 58);
  if (!rawContour || rawContour.length < 10) return null;
  const compactContour = rawContour.map(([nx, ny]) => [
    Number(nx.toFixed(3)),
    Number(ny.toFixed(3)),
  ]);
  return { contourPolygon: compactContour };
}

/**
 * 严格满幅名画质检（剔除带棚拍灰/白/黑底的非满幅物体与装裱白边）
 */
async function auditFullBleedPainting(jpgPath) {
  const meta = await sharp(jpgPath).metadata();
  if (!meta.width || !meta.height) return false;
  const aspect = meta.width / meta.height;
  if (aspect > 1.72 || aspect < 0.56) return false;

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

  const allFlat = corners.every((c) => c.std < 5.5 && c.sat < 16);
  const maxCornerDiff = Math.max(
    ...corners.map(
      (c) =>
        Math.abs(c.meanR - corners[0].meanR) +
        Math.abs(c.meanG - corners[0].meanG) +
        Math.abs(c.meanB - corners[0].meanB)
    )
  );
  if (allFlat && maxCornerDiff < 28) return false;
  return true;
}

function assignLevelDifficulty(order1Based, totalCount) {
  const stage1End = Math.round(totalCount * 0.16); // 80 关
  const stage2End = Math.round(totalCount * 0.52); // 180 关 (81..260)

  let stage = 1;
  let fragmentCount = 8;
  let halo = 20;
  let threshold = 0.62;

  if (order1Based <= stage1End) {
    stage = 1;
    fragmentCount = Math.round(6 + ((order1Based - 1) / Math.max(1, stage1End - 1)) * 8);
    halo = 20;
    threshold = 0.62;
  } else if (order1Based <= stage2End) {
    stage = 2;
    fragmentCount = Math.round(
      15 + ((order1Based - stage1End - 1) / Math.max(1, stage2End - stage1End - 1)) * 15
    );
    halo = 15;
    threshold = 0.7;
  } else {
    stage = 3;
    fragmentCount = Math.round(
      32 + ((order1Based - stage2End - 1) / Math.max(1, totalCount - stage2End - 1)) * 22
    );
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
  const countIdx = process.argv.indexOf('--count');
  const TARGET_TOTAL = countIdx >= 0 ? Math.max(20, Number(process.argv[countIdx + 1]) || 500) : 500;
  const TARGET_CERAMICS = Math.round(TARGET_TOTAL * 0.64); // 320 去背景单体器物
  const TARGET_PAINTINGS = TARGET_TOTAL - TARGET_CERAMICS; // 180 满幅名画

  await ensureVisionBinary();

  console.log(`[museum-500] 目标 ${TARGET_TOTAL} 关（去背景器物 ${TARGET_CERAMICS} + 满幅名画 ${TARGET_PAINTINGS}），开始拉取克利夫兰博物馆 CC0 馆藏池...`);

  // 分页批量查询，确保有充足高质量冗余池通过严格质检
  const [
    cnCer1, cnCer2, cnCer3,
    worldCer1, worldCer2, worldCer3, worldCer4,
    glass1,
    euPnt1, euPnt2, euPnt3,
    usPnt1, usPnt2,
    jpPrt1, jpPrt2,
  ] = await Promise.all([
    fetchCmaBatch({ department: 'Chinese Art', type: 'Ceramic', limit: '100', skip: '0' }),
    fetchCmaBatch({ department: 'Chinese Art', type: 'Ceramic', limit: '100', skip: '100' }),
    fetchCmaBatch({ department: 'Chinese Art', type: 'Ceramic', limit: '100', skip: '200' }),
    fetchCmaBatch({ type: 'Ceramic', limit: '100', skip: '0' }),
    fetchCmaBatch({ type: 'Ceramic', limit: '100', skip: '100' }),
    fetchCmaBatch({ type: 'Ceramic', limit: '100', skip: '200' }),
    fetchCmaBatch({ type: 'Ceramic', limit: '100', skip: '300' }),
    fetchCmaBatch({ type: 'Glass', limit: '100', skip: '0' }),
    fetchCmaBatch({ department: 'European Painting and Sculpture', type: 'Painting', limit: '100', skip: '0' }),
    fetchCmaBatch({ department: 'European Painting and Sculpture', type: 'Painting', limit: '100', skip: '100' }),
    fetchCmaBatch({ department: 'European Painting and Sculpture', type: 'Painting', limit: '100', skip: '200' }),
    fetchCmaBatch({ department: 'American Painting and Sculpture', type: 'Painting', limit: '100', skip: '0' }),
    fetchCmaBatch({ department: 'American Painting and Sculpture', type: 'Painting', limit: '80', skip: '100' }),
    fetchCmaBatch({ department: 'Japanese Art', type: 'Print', limit: '100', skip: '0' }),
    fetchCmaBatch({ department: 'Japanese Art', type: 'Print', limit: '80', skip: '100' }),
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

  const ceramicPool = [
    ...filterCommon(cnCer1),
    ...filterCommon(cnCer2),
    ...filterCommon(cnCer3),
    ...filterCommon(worldCer1),
    ...filterCommon(worldCer2),
    ...filterCommon(worldCer3),
    ...filterCommon(worldCer4),
    ...filterCommon(glass1),
  ].filter((item) => !MULTI_OBJECT_RE.test(String(item.title || '')));

  const paintingPool = [
    ...filterCommon(euPnt1).map((x) => ({ ...x, _cat: 'oil' })),
    ...filterCommon(euPnt2).map((x) => ({ ...x, _cat: 'oil' })),
    ...filterCommon(euPnt3).map((x) => ({ ...x, _cat: 'oil' })),
    ...filterCommon(usPnt1).map((x) => ({ ...x, _cat: 'oil' })),
    ...filterCommon(usPnt2).map((x) => ({ ...x, _cat: 'oil' })),
    ...filterCommon(jpPrt1).map((x) => ({ ...x, _cat: 'painting' })),
    ...filterCommon(jpPrt2).map((x) => ({ ...x, _cat: 'painting' })),
  ].filter((item) => !PAINTING_REJECT_RE.test(`${item.title || ''} ${item.technique || ''}`));

  console.log(`[museum-500] 候选池就绪：去底器物候选 ${ceramicPool.length} 件，满幅画作候选 ${paintingPool.length} 幅`);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'splinters-museum-500-'));
  const outPublicDir = path.join(PROJECT_ROOT, 'public/assets/imported');
  const outLevelsDir = path.join(outPublicDir, 'levels');
  await fs.rm(outLevelsDir, { recursive: true, force: true });
  await fs.mkdir(outLevelsDir, { recursive: true });

  const acceptedCeramics = [];
  const acceptedPaintings = [];

  try {
    // 1. 分轮次下载 + Vision 去背景 + 单体严检，直至凑够 TARGET_CERAMICS (320 件)
    const maxCerTry = Math.min(ceramicPool.length, Math.round(TARGET_CERAMICS * 1.75));
    const roundSize = 120;
    for (let offset = 0; offset < maxCerTry && acceptedCeramics.length < TARGET_CERAMICS; offset += roundSize) {
      const slice = ceramicPool.slice(offset, Math.min(maxCerTry, offset + roundSize));
      console.log(
        `[museum-500] 瓷器轮次 ${Math.floor(offset / roundSize) + 1}：下载 ${slice.length} 件（当前已通过 ${acceptedCeramics.length}/${TARGET_CERAMICS}）...`
      );
      const downloaded = (
        await runWithConcurrency(slice, 12, async (item, i) => {
          const tag = offset + i;
          const rawPath = path.join(tmpDir, `cer_${tag}.jpg`);
          const cutPath = path.join(tmpDir, `cer_${tag}.png`);
          try {
            await downloadFile(item.images.web.url, rawPath);
            return { item, rawPath, cutPath };
          } catch {
            return null;
          }
        })
      ).filter(Boolean);

      const batches = [];
      for (let i = 0; i < downloaded.length; i += 15) {
        batches.push(downloaded.slice(i, i + 15));
      }
      await runWithConcurrency(batches, 4, async (batch) => {
        const cliArgs = [];
        for (const e of batch) cliArgs.push(e.rawPath, e.cutPath);
        try {
          await execFileAsync(REMOVE_BG_BIN, cliArgs, { maxBuffer: 12 * 1024 * 1024 });
        } catch {
          // Skip individual failures
        }
      });

      const auditedList = await runWithConcurrency(downloaded, 8, async (e) => {
        try {
          await fs.access(e.cutPath);
          const audited = await auditCeramicCutout(e.cutPath);
          if (!audited) return null;
          return {
            item: e.item,
            srcPath: e.cutPath,
            is25D: true,
            category: 'ceramic',
            contourPolygon: audited.contourPolygon,
          };
        } catch {
          return null;
        }
      });

      for (const okItem of auditedList) {
        if (!okItem) continue;
        if (acceptedCeramics.length >= TARGET_CERAMICS) break;
        acceptedCeramics.push(okItem);
      }
      console.log(`[museum-500] 累计严格质检通过单体去底器物：${acceptedCeramics.length}/${TARGET_CERAMICS}`);
    }

    // 2. 下载并严检满幅名画（凑齐剩余关数）
    const needPaintings = Math.max(TARGET_PAINTINGS, TARGET_TOTAL - acceptedCeramics.length);
    const maxPaintTry = Math.min(paintingPool.length, Math.round(needPaintings * 1.65));
    const paintRound = 100;
    for (let offset = 0; offset < maxPaintTry && acceptedPaintings.length < needPaintings; offset += paintRound) {
      const slice = paintingPool.slice(offset, Math.min(maxPaintTry, offset + paintRound));
      console.log(
        `[museum-500] 名画轮次 ${Math.floor(offset / paintRound) + 1}：下载并质检 ${slice.length} 幅（当前已通过 ${acceptedPaintings.length}/${needPaintings}）...`
      );
      const checked = await runWithConcurrency(slice, 12, async (item, i) => {
        const rawPath = path.join(tmpDir, `pnt_${offset + i}.jpg`);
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
      });

      for (const p of checked) {
        if (!p) continue;
        if (acceptedPaintings.length >= needPaintings) break;
        acceptedPaintings.push(p);
      }
      console.log(`[museum-500] 累计质检通过满幅名画：${acceptedPaintings.length}/${needPaintings}`);
    }

    // 3. 按 2 瓷器 : 1 名画 黄金节奏交错编排全部 500 关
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

    console.log(`[museum-500] 正在并发导出 ${prepared.length} 关优化 WebP 大图（≤800px）与缩略图（≤220px）...`);
    let exportedCount = 0;
    const manifestLevels = await runWithConcurrency(prepared, 10, async (entry) => {
      const id = `museum-${String(entry.order).padStart(3, '0')}`;
      const mainFilename = `${id}.webp`;
      const thumbFilename = `${id}.thumb.webp`;

      const srcMeta = await sharp(entry.srcPath).rotate().metadata();
      const maxDim = 800;
      const scale = Math.min(1, maxDim / Math.max(srcMeta.width, srcMeta.height));
      const outW = Math.max(120, Math.round(srcMeta.width * scale));
      const outH = Math.max(120, Math.round(srcMeta.height * scale));

      await sharp(entry.srcPath)
        .rotate()
        .resize(outW, outH, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 80, alphaQuality: 90 })
        .toFile(path.join(outLevelsDir, mainFilename));

      await sharp(entry.srcPath)
        .rotate()
        .resize(220, 220, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 72, alphaQuality: 84 })
        .toFile(path.join(outLevelsDir, thumbFilename));

      exportedCount++;
      if (exportedCount % 100 === 0) {
        console.log(`[museum-500] 已导出 ${exportedCount}/${prepared.length} 关...`);
      }

      const diff = assignLevelDifficulty(entry.order, prepared.length);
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
    await fs.writeFile(manifestPath, `${JSON.stringify(manifest)}\n`, 'utf8');

    console.log(
      `[museum-500] 全部完成！共生成 ${manifestLevels.length} 关（去背景单体器物 ${manifestLevels.filter((x) => x.is25D).length} 关 + 满幅名画 ${manifestLevels.filter((x) => !x.is25D).length} 关）`
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[museum-500] 采集失败:', err);
  process.exitCode = 1;
});
