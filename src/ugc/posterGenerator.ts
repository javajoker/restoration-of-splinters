import type { SerializedSegment } from '../storage/db';

export interface PosterPayload {
  title: string;
  era: string;
  stars: 1 | 2 | 3;
  timeSec: number;
  fragmentCount: number;
  artworkSource: CanvasImageSource & { width: number; height: number };
  cracks: SerializedSegment[];
  cracksDisplayWidth: number;
  cracksDisplayHeight: number;
  showKintsugi: boolean;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}分${String(rem).padStart(2, '0')}秒` : `${rem}秒`;
}

/**
 * 离屏 Canvas 合成 1080×1620 带金缮裂纹与朱砂印章水印的竖版艺术分享长图
 */
export async function generateKintsugiPoster(payload: PosterPayload): Promise<Blob> {
  const W = 1080;
  const H = 1620;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法初始化海报画布');

  // 1. 宋韵紫檀深褐渐层背景
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#1D1410');
  bg.addColorStop(0.55, '#150F0C');
  bg.addColorStop(1, '#0E0A08');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 2. 双层细金装裱外框
  ctx.strokeStyle = 'rgba(230, 194, 122, 0.42)';
  ctx.lineWidth = 3;
  ctx.strokeRect(42, 42, W - 84, H - 84);
  ctx.strokeStyle = 'rgba(230, 194, 122, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(56, 56, W - 112, H - 112);

  // 3. 顶部典藏水印标题
  ctx.fillStyle = '#E6C27A';
  ctx.font = '600 34px "Songti SC", "Noto Serif SC", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.fillText('碎 境 重 构  ·  金 缮 典 藏', W / 2, 134);

  ctx.fillStyle = 'rgba(175, 164, 147, 0.72)';
  ctx.font = '400 20px Georgia, serif';
  ctx.fillText('RESTORATION OF SPLINTERS', W / 2, 174);

  // 4. 中央文物画框区域
  const frameX = 110;
  const frameY = 224;
  const frameW = W - 220;
  const frameH = 920;

  const frameBg = ctx.createRadialGradient(W / 2, frameY + frameH / 2, 60, W / 2, frameY + frameH / 2, 540);
  frameBg.addColorStop(0, '#2B201A');
  frameBg.addColorStop(1, '#140E0B');
  ctx.fillStyle = frameBg;
  ctx.fillRect(frameX, frameY, frameW, frameH);
  ctx.strokeStyle = 'rgba(230, 194, 122, 0.25)';
  ctx.lineWidth = 2;
  ctx.strokeRect(frameX, frameY, frameW, frameH);

  // 计算居中适应尺寸
  const pad = 56;
  const availW = frameW - pad * 2;
  const availH = frameH - pad * 2;
  const srcW = Math.max(1, payload.artworkSource.width);
  const srcH = Math.max(1, payload.artworkSource.height);
  const scale = Math.min(availW / srcW, availH / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const drawX = frameX + (frameW - drawW) / 2;
  const drawY = frameY + (frameH - drawH) / 2;

  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 16;
  ctx.drawImage(payload.artworkSource, drawX, drawY, drawW, drawH);
  ctx.restore();

  // 叠加真实本次通关的金缮裂纹
  if (payload.showKintsugi && payload.cracks.length > 0) {
    const sx = drawW / Math.max(1, payload.cracksDisplayWidth);
    const sy = drawH / Math.max(1, payload.cracksDisplayHeight);

    ctx.save();
    ctx.translate(drawX, drawY);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 深金底影
    ctx.strokeStyle = 'rgba(92, 62, 18, 0.78)';
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    for (const s of payload.cracks) {
      ctx.moveTo(s.ax * sx, s.ay * sy);
      ctx.lineTo(s.bx * sx, s.by * sy);
    }
    ctx.stroke();

    // 暖金主线
    ctx.strokeStyle = '#E8BE67';
    ctx.lineWidth = 3.6;
    ctx.stroke();

    // 金属细高光
    ctx.strokeStyle = 'rgba(255, 247, 220, 0.75)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.restore();
  }

  // 5. 下方馆藏铭牌信息区
  const cardY = 1192;
  ctx.fillStyle = '#F2ECE1';
  ctx.font = '600 50px "Songti SC", "Noto Serif SC", Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText(payload.title.slice(0, 14), 116, cardY + 56);

  ctx.fillStyle = '#AFA493';
  ctx.font = '400 28px "Songti SC", "Noto Serif SC", sans-serif';
  ctx.fillText(payload.era, 116, cardY + 106);

  // 星级徽记
  const starsText = '★'.repeat(payload.stars) + '☆'.repeat(3 - payload.stars);
  ctx.fillStyle = '#F2CA74';
  ctx.font = '400 40px sans-serif';
  ctx.fillText(starsText, 116, cardY + 174);

  // 修复参数与日期
  const today = new Date();
  const dateStr = `${today.getFullYear()}.${String(today.getMonth() + 1).padStart(2, '0')}.${String(today.getDate()).padStart(2, '0')}`;
  ctx.fillStyle = '#C9BEAD';
  ctx.font = '400 26px "PingFang SC", sans-serif';
  ctx.fillText(
    `共 ${payload.fragmentCount} 片碎境  ·  修复耗时 ${formatDuration(payload.timeSec)}`,
    116,
    cardY + 232
  );
  ctx.fillStyle = 'rgba(175, 164, 147, 0.75)';
  ctx.font = '400 22px Georgia, serif';
  ctx.fillText(`金缮修成于 ${dateStr}`, 116, cardY + 276);

  // 6. 右下角朱砂印章「金缮既成」
  const sealSize = 112;
  const sealX = W - 116 - sealSize;
  const sealY = cardY + 148;
  ctx.save();
  ctx.fillStyle = '#B83B2A';
  ctx.fillRect(sealX, sealY, sealSize, sealSize);
  ctx.strokeStyle = '#F2ECE1';
  ctx.lineWidth = 3;
  ctx.strokeRect(sealX + 8, sealY + 8, sealSize - 16, sealSize - 16);
  ctx.fillStyle = '#F7EFE4';
  ctx.font = '700 34px "Songti SC", "Noto Serif SC", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('金', sealX + sealSize * 0.7, sealY + sealSize * 0.33);
  ctx.fillText('缮', sealX + sealSize * 0.7, sealY + sealSize * 0.69);
  ctx.fillText('既', sealX + sealSize * 0.32, sealY + sealSize * 0.33);
  ctx.fillText('成', sealX + sealSize * 0.32, sealY + sealSize * 0.69);
  ctx.restore();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('长图导出失败'));
      },
      'image/png'
    );
  });
}
