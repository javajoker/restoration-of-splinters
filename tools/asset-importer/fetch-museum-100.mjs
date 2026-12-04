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
  [/Northern Song dynasty/i, '北宋'],
  [/Southern Song dynasty/i, '南宋'],
  [/Song dynasty/i, '宋代'],
  [/Yuan dynasty/i, '元代'],
  [/Ming dynasty/i, '明代'],
  [/Qing dynasty/i, '清代'],
  [/Tang dynasty/i, '唐代'],
  [/Han dynasty/i, '汉代'],
  [/Jin dynasty/i, '金代'],
  [/Edo period/i, '江户时代'],
  [/Meiji period/i, '明治时代'],
  [/Joseon dynasty/i, '朝鲜王朝'],
  [/Goryeo dynasty/i, '高丽王朝'],
  [/China/i, '中国'],
  [/Jingdezhen/i, '景德镇'],
  [/Japan/i, '日本'],
  [/Korea/i, '韩国'],
  [/France/i, '法国'],
  [/Italy/i, '意大利'],
  [/Netherlands|Dutch/i, '荷兰'],
  [/England|British/i, '英国'],
  [/America|United States/i, '美国'],
  [/Greece|Greek|Attic|South Italian/i, '古希腊'],
  [/Iran|Persia/i, '波斯'],
];

const CERAMIC_TYPE_ZH = [
  [/meiping/i, '梅瓶'],
  [/vase/i, '瓷瓶'],
  [/bottle/i, '长颈瓶'],
  [/jar/i, '瓷罐'],
  [/bowl/i, '瓷碗'],
  [/dish|plate|charger|saucer/i, '瓷盘'],
  [/ewer|pitcher|jug/i, '执壶'],
  [/teapot/i, '茶壶'],
  [/cup|stemcup|beaker/i, '瓷杯'],
  [/censer|incense/i, '香炉'],
  [/pillow/i, '瓷枕'],
  [/basin|washer/i, '瓷洗'],
  [/figurine|horse|camel|figure|statue|dog|lion|bird/i, '陶俑摆件'],
  [/box/i, '盖盒'],
  [/krater|amphora|hydria|lekythos|oinochoe|kylix/i, '彩绘陶瓶'],
];

const MOTIF_ZH = [
  [/blue[- ]and[- ]white|underglaze blue/i, '青花'],
  [/celadon|longquan/i, '青瓷'],
  [/famille rose/i, '粉彩'],
  [/famille verte/i, '五彩'],
  [/sancai|three[- ]color/i, '三彩'],
  [/jun ware/i, '钧窑'],
  [/ding ware/i, '定窑'],
  [/cizhou/i, '磁州窑'],
  [/guan ware/i, '官窑'],
  [/ru ware/i, '汝窑'],
  [/dragon/i, '龙纹'],
  [/phoenix/i, '凤纹'],
  [/lotus/i, '莲纹'],
  [/peony/i, '牡丹纹'],
  [/floral|flower/i, '花卉纹'],
  [/landscape/i, '山水'],
  [/red[- ]figure/i, '红绘'],
  [/black[- ]figure/i, '黑绘'],
  [/glazed/i, '釉彩'],
];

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

function formatArtworkName(item, isCeramic) {
  const rawTitle = String(item.title || '').replace(/\s+/g, ' ').trim();
  const shortEn = rawTitle.split(/[:;(]/)[0].trim();

  if (isCeramic) {
    let motif = '';
    for (const [re, zh] of MOTIF_ZH) {
      if (re.test(rawTitle)) {
        motif += zh;
        if (motif.length >= 4) break;
      }
    }
    let form = '古瓷器物';
    for (const [re, zh] of CERAMIC_TYPE_ZH) {
      if (re.test(rawTitle)) {
        form = zh;
        break;
      }
    }
    const era = formatEraZh(item).split(' ')[0];
    const zhName = `${era ? era.slice(0, 2) : ''}${motif}${form}`;
    return zhName.length >= 4 ? zhName : shortEn.slice(0, 20);
  }

  // 名画保留简明原名，带画家姓氏
  const creator = item.creators?.[0]?.description?.split('(')[0]?.trim() || '';
  if (shortEn.length <= 22) return shortEn;
  return creator ? `${shortEn.slice(0, 18)}…` : `${shortEn.slice(0, 22)}…`;
}

function formatDescription(item) {
  const creator = item.creators?.[0]?.description || '';
  const tech = item.technique || '';
  const title = item.title || '';
  const parts = [`克利夫兰艺术博物馆 CC0 馆藏：${title}`];
  if (creator) parts.push(`作者：${creator}`);
  if (tech) parts.push(`材质工艺：${tech}`);
  return parts.join(' · ').slice(0, 180);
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
  const qs = new URLSearchParams({
    cc0: '1',
    has_image: '1',
    ...params,
  });
  const url = `${CMA_API}?${qs.toString()}`;
  const { stdout } = await execFileAsync('curl', ['-fsSL', '--max-time', '25', url], {
    maxBuffer: 16 * 1024 * 1024,
  });
  const json = JSON.parse(stdout);
  return json.data || [];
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

function assignLevelDifficulty(order1Based) {
  let stage = 1;
  let fragmentCount = 8;
  let halo = 20;
  let threshold = 0.62;

  if (order1Based <= 20) {
    stage = 1;
    // 6 -> 14 渐进
    fragmentCount = Math.round(6 + ((order1Based - 1) / 19) * 8);
    halo = 20;
    threshold = 0.62;
  } else if (order1Based <= 60) {
    stage = 2;
    // 15 -> 30 渐进
    fragmentCount = Math.round(15 + ((order1Based - 21) / 39) * 15);
    halo = 15;
    threshold = 0.7;
  } else {
    stage = 3;
    // 32 -> 54 渐进
    fragmentCount = Math.round(32 + ((order1Based - 61) / 39) * 22);
    halo = 11;
    threshold = 0.74;
  }

  const tables = ['rosewood', 'velvet', 'basalt'];
  return {
    stage,
    fragmentCount,
    defaultTable: tables[(order1Based - 1) % tables.length],
    configOverride: {
      halo_expand_range: halo,
      snap_overlap_threshold: threshold,
    },
  };
}

async function main() {
  const TARGET_TOTAL = 100;
  const TARGET_CERAMICS = 60;
  const TARGET_PAINTINGS = 40;

  await ensureVisionBinary();

  console.log('[museum] 正在从克利夫兰艺术博物馆 (CC0) 检索馆藏瓷器与传世名画...');
  const [cnCeramics, worldCeramics, cnPaintings, jpArt, euPaintings, usPaintings] = await Promise.all([
    fetchCmaBatch({ department: 'Chinese Art', type: 'Ceramic', limit: '95' }),
    fetchCmaBatch({ type: 'Ceramic', limit: '80', skip: '10' }),
    fetchCmaBatch({ department: 'Chinese Art', type: 'Painting', limit: '35' }),
    fetchCmaBatch({ department: 'Japanese Art', type: 'Print', limit: '25' }),
    fetchCmaBatch({ department: 'European Painting and Sculpture', type: 'Painting', limit: '50' }),
    fetchCmaBatch({ department: 'American Painting and Sculpture', type: 'Painting', limit: '30' }),
  ]);

  const seenIds = new Set();
  const dedup = (arr) =>
    arr.filter((item) => {
      if (!item?.id || seenIds.has(item.id)) return false;
      const web = item.images?.web;
      if (!web?.url) return false;
      const w = Number(web.width || 0);
      const h = Number(web.height || 0);
      if (w < 300 || h < 300) return false;
      const ratio = w / h;
      // 过滤超长横卷或极窄竖条，确保竖屏手机画幅展示协调
      if (ratio > 1.85 || ratio < 0.48) return false;
      seenIds.add(item.id);
      return true;
    });

  const ceramicPool = [...dedup(cnCeramics), ...dedup(worldCeramics)];
  const paintingPool = [
    ...dedup(cnPaintings).map((x) => ({ ...x, _cat: 'painting' })),
    ...dedup(jpArt).map((x) => ({ ...x, _cat: 'painting' })),
    ...dedup(euPaintings).map((x) => ({ ...x, _cat: 'oil' })),
    ...dedup(usPaintings).map((x) => ({ ...x, _cat: 'oil' })),
  ];

  console.log(`[museum] 候选池就绪：瓷器 ${ceramicPool.length} 件，画作 ${paintingPool.length} 幅`);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'splinters-museum-'));
  const outPublicDir = path.join(PROJECT_ROOT, 'public/assets/imported');
  const outLevelsDir = path.join(outPublicDir, 'levels');
  await fs.rm(outLevelsDir, { recursive: true, force: true });
  await fs.mkdir(outLevelsDir, { recursive: true });

  const acceptedCeramics = [];
  const acceptedPaintings = [];

  try {
    // 1. 下载并精准去背景处理瓷器（目标 60 件）
    const ceramicCandidates = ceramicPool.slice(0, 88);
    console.log(`[museum] 正在下载 ${ceramicCandidates.length} 件候选瓷器原图...`);
    const downloadedCeramics = (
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

    // 批量调用编译后的 macOS Vision 工具（每批 12 张，极速并行）
    console.log(`[museum] 正在使用 macOS Vision Neural Engine 批量去除 ${downloadedCeramics.length} 件瓷器背景...`);
    const batchSize = 12;
    const batches = [];
    for (let i = 0; i < downloadedCeramics.length; i += batchSize) {
      batches.push(downloadedCeramics.slice(i, i + batchSize));
    }
    await runWithConcurrency(batches, 3, async (batch) => {
      const cliArgs = [];
      for (const entry of batch) {
        cliArgs.push(entry.rawPath, entry.cutPath);
      }
      try {
        await execFileAsync(REMOVE_BG_BIN, cliArgs, { maxBuffer: 8 * 1024 * 1024 });
      } catch {
        // 个别图片失败不影响同批次成功图片
      }
    });

    // 验证抠图质量、提取归一化多边形轮廓并导出优化 WebP + 缩略图
    for (const entry of downloadedCeramics) {
      if (acceptedCeramics.length >= TARGET_CERAMICS) break;
      try {
        await fs.access(entry.cutPath);
        const meta = await sharp(entry.cutPath).metadata();
        if (!meta.width || !meta.height) continue;
        const aspect = meta.width / meta.height;
        if (aspect > 1.85 || aspect < 0.45) continue;

        // 采样 Alpha 通道验证抠图比例与闭合多边形轮廓
        const sw = Math.min(200, meta.width);
        const sh = Math.max(24, Math.round((meta.height / meta.width) * sw));
        const { data: rawRgba, info } = await sharp(entry.cutPath)
          .resize(sw, sh, { fit: 'fill' })
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true });

        const alpha = new Uint8Array(info.width * info.height);
        let opaque = 0;
        for (let i = 0; i < alpha.length; i++) {
          alpha[i] = rawRgba[i * 4 + 3];
          if (alpha[i] >= 32) opaque++;
        }
        const solidRatio = opaque / alpha.length;
        // 剔除未扣干净（>92% 实心）或扣碎（<16% 实心）的异常图
        if (solidRatio > 0.92 || solidRatio < 0.16) continue;

        const contourPolygon = extractNormalizedAlphaContour(alpha, info.width, info.height, 32, 92);
        if (!contourPolygon || contourPolygon.length < 10) continue;

        acceptedCeramics.push({
          item: entry.item,
          srcPath: entry.cutPath,
          is25D: true,
          category: 'ceramic',
          contourPolygon,
        });
      } catch {
        continue;
      }
    }

    console.log(`[museum] 高质量去背景瓷器验收通过：${acceptedCeramics.length} 件`);

    // 2. 下载名画（补足至 100 关）
    const needPaintings = Math.max(TARGET_PAINTINGS, TARGET_TOTAL - acceptedCeramics.length);
    const paintCandidates = paintingPool.slice(0, needPaintings + 18);
    console.log(`[museum] 正在下载 ${paintCandidates.length} 幅博物馆馆藏名画...`);
    const downloadedPaintings = (
      await runWithConcurrency(paintCandidates, 8, async (item, idx) => {
        const rawPath = path.join(tmpDir, `pnt_${idx}.jpg`);
        try {
          await downloadFile(item.images.web.url, rawPath);
          const meta = await sharp(rawPath).metadata();
          if (!meta.width || !meta.height) return null;
          return {
            item,
            srcPath: rawPath,
            is25D: false,
            category: item._cat || 'painting',
            contourPolygon: undefined,
          };
        } catch {
          return null;
        }
      })
    ).filter(Boolean);

    for (const p of downloadedPaintings) {
      if (acceptedPaintings.length >= needPaintings) break;
      acceptedPaintings.push(p);
    }

    // 3. 交错混排 100 关（瓷器与名画穿插编排，节奏感更丰富，第 1 关优先选用精致青花/中国瓷器）
    const combined = [];
    let ci = 0;
    let pi = 0;
    while (combined.length < TARGET_TOTAL && (ci < acceptedCeramics.length || pi < acceptedPaintings.length)) {
      if (ci < acceptedCeramics.length) combined.push(acceptedCeramics[ci++]);
      if (combined.length < TARGET_TOTAL && ci < acceptedCeramics.length && combined.length % 5 !== 4) {
        combined.push(acceptedCeramics[ci++]);
      }
      if (combined.length < TARGET_TOTAL && pi < acceptedPaintings.length) {
        combined.push(acceptedPaintings[pi++]);
      }
    }

    console.log(`[museum] 正在导出并优化 ${combined.length} 关发布级 WebP 图像与缩略图...`);
    const manifestLevels = await runWithConcurrency(combined, 6, async (entry, idx) => {
      const order = idx + 1;
      const id = `museum-${String(order).padStart(3, '0')}`;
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

      const diff = assignLevelDifficulty(order);
      return {
        id,
        order,
        name: formatArtworkName(entry.item, entry.is25D),
        era: formatEraZh(entry.item),
        description: formatDescription(entry.item),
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
      `[museum] 全部完成！已生成 ${manifestLevels.length} 关真实博物馆馆藏（去背景瓷器 ${manifestLevels.filter((x) => x.is25D).length} 关 + 传世名画 ${manifestLevels.filter((x) => !x.is25D).length} 关）`
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[museum] 采集失败:', err);
  process.exitCode = 1;
});
