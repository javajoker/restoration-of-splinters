import { describe, expect, it } from 'vitest';
import { AsmrAudioEngine } from '../src/audio/asmrAudio';

describe('M5: ASMR Procedural Audio Engine', () => {
  it('toggles mute state cleanly and never throws in headless environment', () => {
    const engine = new AsmrAudioEngine(true);
    expect(engine.isEnabled()).toBe(true);
    expect(() => engine.playImpact('rosewood')).not.toThrow();
    expect(() => engine.playPickup()).not.toThrow();
    expect(() => engine.playRotate()).not.toThrow();
    expect(() => engine.playSnap()).not.toThrow();
    expect(() => engine.playTidy()).not.toThrow();
    expect(() => engine.playHint()).not.toThrow();
    expect(() => engine.playVictory()).not.toThrow();

    engine.setEnabled(false);
    expect(engine.isEnabled()).toBe(false);
    expect(() => engine.playSnap()).not.toThrow();
  });
});
