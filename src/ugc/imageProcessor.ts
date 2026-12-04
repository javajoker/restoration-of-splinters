export interface ProcessedUgcImage {
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
}

/**
 * 计算安全等比下采样尺寸：长边不超过 1920，短边不超过 1080（兼容横屏与竖屏照片）
 */
export function computeSafeImageDimensions(
  srcWidth: number,
  srcHeight: number,
  maxLongSide = 1920,
  maxShortSide = 1080
): { width: number; height: number } {
  const longSide = Math.max(srcWidth, srcHeight);
  const shortSide = Math.min(srcWidth, srcHeight);
  const scale = Math.min(1, maxLongSide / Math.max(1, longSide), maxShortSide / Math.max(1, shortSide));
  return {
    width: Math.max(64, Math.round(srcWidth * scale)),
    height: Math.max(64, Math.round(srcHeight * scale)),
  };
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('无法导出压缩图片'));
      },
      type,
      quality
    );
  });
}

async function decodeImageFile(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement
    }
  }

  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(url),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('图片格式无法解析，请选择 JPG / PNG / WebP 图片'));
    };
    img.src = url;
  });
}

/**
 * 读取本地相册图片，安全等比下采样至最大 1920x1080 并生成珍宝阁缩略图
 */
export async function processUgcImageFile(file: File): Promise<ProcessedUgcImage> {
  const decoded = await decodeImageFile(file);
  try {
    const { width, height } = computeSafeImageDimensions(decoded.width, decoded.height);
    const mainCanvas = document.createElement('canvas');
    mainCanvas.width = width;
    mainCanvas.height = height;
    const ctx = mainCanvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 上下文不可用');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(decoded.source, 0, 0, width, height);

    const hasTransparency = file.type === 'image/png' || file.type === 'image/webp';
    const mime = hasTransparency ? 'image/png' : 'image/jpeg';
    const imageBlob = await canvasToBlob(mainCanvas, mime, 0.88);

    // 生成宽/高最大 360px 的缩略图
    const thumbScale = Math.min(1, 360 / Math.max(width, height));
    const tw = Math.max(48, Math.round(width * thumbScale));
    const th = Math.max(48, Math.round(height * thumbScale));
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = tw;
    thumbCanvas.height = th;
    const tCtx = thumbCanvas.getContext('2d')!;
    tCtx.imageSmoothingEnabled = true;
    tCtx.imageSmoothingQuality = 'high';
    tCtx.drawImage(mainCanvas, 0, 0, tw, th);
    const thumbBlob = await canvasToBlob(thumbCanvas, mime, 0.82);

    return { imageBlob, thumbBlob, width, height };
  } finally {
    decoded.cleanup();
  }
}
