import type { IPlatformAdapter, ShareOutcome } from './adapter';

export class WebPlatformAdapter implements IPlatformAdapter {
  readonly platformName = 'web' as const;
  readonly supportsNativeHaptic: boolean;
  private visualShakeHandler: ((intensity: number) => void) | null = null;
  private hapticEnabled = true;

  constructor() {
    this.supportsNativeHaptic =
      typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
  }

  setHapticEnabled(enabled: boolean): void {
    this.hapticEnabled = enabled;
  }

  setVisualFallbackShakeHandler(handler: ((intensity: number) => void) | null): void {
    this.visualShakeHandler = handler;
  }

  vibrate(pattern: number | number[]): void {
    if (!this.hapticEnabled) return;

    if (this.supportsNativeHaptic) {
      try {
        navigator.vibrate(pattern);
        return;
      } catch {
        // Fallback silently on restricted browsers
      }
    }

    // iOS Safari 等不支持 navigator.vibrate 的设备优雅降级为极微弱视觉反馈
    if (this.visualShakeHandler) {
      const totalMs = Array.isArray(pattern)
        ? pattern.reduce((acc, v, idx) => (idx % 2 === 0 ? acc + v : acc), 0)
        : pattern;
      if (totalMs >= 35) {
        this.visualShakeHandler(Math.min(1, totalMs / 80));
      }
    }
  }

  async shareImage(blob: Blob, title: string, filename: string): Promise<ShareOutcome> {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        const file = new File([blob], filename, { type: blob.type || 'image/png' });
        const canShare =
          typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
        if (canShare) {
          await navigator.share({
            title,
            text: `《碎境重构》金缮修复作品：${title}`,
            files: [file],
          });
          return 'shared';
        }
      } catch (err) {
        // 用户主动取消或浏览器不支持文件分享，回落至本地下载
        if ((err as DOMException)?.name === 'AbortError') {
          return 'shared';
        }
      }
    }

    if (typeof document !== 'undefined' && typeof URL !== 'undefined') {
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }
    return 'downloaded';
  }

  onHide(callback: () => void): () => void {
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return () => {};
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        callback();
      }
    };
    const handlePageHide = () => {
      callback();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }
}

export const webPlatform = new WebPlatformAdapter();
