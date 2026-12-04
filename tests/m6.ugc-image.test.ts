import { describe, expect, it } from 'vitest';
import { computeSafeImageDimensions } from '../src/ugc/imageProcessor';

describe('M6: UGC Image Processor Dimension Safeguards', () => {
  it('downscales oversized landscape and portrait images within 1920x1080 preserving aspect ratio', () => {
    const land = computeSafeImageDimensions(4000, 3000);
    expect(Math.max(land.width, land.height)).toBeLessThanOrEqual(1920);
    expect(Math.min(land.width, land.height)).toBeLessThanOrEqual(1080);
    expect(land.width / land.height).toBeCloseTo(4 / 3, 2);

    const portrait = computeSafeImageDimensions(2160, 3840);
    expect(portrait.height).toBe(1920);
    expect(portrait.width).toBe(1080);

    const small = computeSafeImageDimensions(640, 480);
    expect(small.width).toBe(640);
    expect(small.height).toBe(480);
  });
});
