export type ShareOutcome = 'shared' | 'downloaded';

export interface IPlatformAdapter {
  readonly platformName: 'web' | 'wechat' | 'douyin';
  readonly supportsNativeHaptic: boolean;
  vibrate(pattern: number | number[]): void;
  setVisualFallbackShakeHandler(handler: ((intensity: number) => void) | null): void;
  shareImage(blob: Blob, title: string, filename: string): Promise<ShareOutcome>;
  showRewardedAd?(placement: string): Promise<boolean>;
  onHide(callback: () => void): () => void;
}
