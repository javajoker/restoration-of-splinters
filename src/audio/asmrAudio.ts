import type { TableMaterialId } from '../config/gameConfig';
import { getImportedAudioOverrides } from '../config/levelRegistry';
import { getTablePreset } from '../config/tables';
import type { GameAudioHooks } from '../core/gameplay/levelController';

export type SoundCueKey =
  | 'impact'
  | 'pickup'
  | 'rotate'
  | 'snap'
  | 'tidy'
  | 'hint'
  | 'victory';

/**
 * Web Audio API 程序化拟真 ASMR 音效引擎
 * 支持外部导入音频文件热覆盖 + 移动端首次手势自动解锁 + 防削波总线压缩
 */
export class AsmrAudioEngine implements GameAudioHooks {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private customBuffers = new Map<SoundCueKey, AudioBuffer>();
  private loadingCustom = new Set<SoundCueKey>();
  private enabled = true;
  private unlockBound = false;

  constructor(initialEnabled = true) {
    this.enabled = initialEnabled;
    this.bindAutoUnlock();
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.82 : 0, this.ctx.currentTime, 0.015);
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  private bindAutoUnlock(): void {
    if (this.unlockBound || typeof window === 'undefined') return;
    this.unlockBound = true;
    const unlock = () => {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.preloadCustomOverrides();
    };
    window.addEventListener('pointerdown', unlock, { passive: true, once: true });
    window.addEventListener('touchstart', unlock, { passive: true, once: true });
    window.addEventListener('keydown', unlock, { passive: true, once: true });
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.knee.value = 18;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? 0.82 : 0;
      this.masterGain.connect(comp);
      comp.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.2);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // 轻微粉红化白噪，听感更温润自然
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.18) * 1.4));
    }
    return buf;
  }

  private preloadCustomOverrides(): void {
    const overrides = getImportedAudioOverrides();
    const keys: SoundCueKey[] = ['impact', 'pickup', 'rotate', 'snap', 'tidy', 'hint', 'victory'];
    for (const key of keys) {
      const url = overrides[key];
      if (!url || this.customBuffers.has(key) || this.loadingCustom.has(key)) continue;
      this.loadingCustom.add(key);
      void this.loadCustomAudio(key, url);
    }
  }

  private async loadCustomAudio(key: SoundCueKey, url: string): Promise<void> {
    try {
      const ctx = this.ensureContext();
      if (!ctx) return;
      const res = await fetch(url);
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.customBuffers.set(key, decoded);
    } catch {
      // 回落到程序化合成音效
    } finally {
      this.loadingCustom.delete(key);
    }
  }

  private tryPlayCustom(key: SoundCueKey, volume = 0.85): boolean {
    const buf = this.customBuffers.get(key);
    if (!buf || !this.ctx || !this.masterGain) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.masterGain);
    src.start();
    return true;
  }

  /**
   * 坠落触地 + 瓷器脆裂晶莹高频混响
   */
  playImpact(tableId: TableMaterialId): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (this.tryPlayCustom('impact', 0.95)) return;

    const preset = getTablePreset(tableId);
    const now = ctx.currentTime;

    // 1. 台面闷响低频撞击
    const thudOsc = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thudOsc.type = 'triangle';
    thudOsc.frequency.setValueAtTime(tableId === 'velvet' ? 95 : 145, now);
    thudOsc.frequency.exponentialRampToValueAtTime(38, now + 0.14);
    thudGain.gain.setValueAtTime(0.45, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    thudOsc.connect(thudGain);
    thudGain.connect(this.masterGain);
    thudOsc.start(now);
    thudOsc.stop(now + 0.19);

    // 2. 滤波碎裂瞬态噪声
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(preset.impactFilterFreqHz * 2.2, now);
      filter.Q.value = 1.4;
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.42, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now);
      noise.stop(now + 0.26);
    }

    // 3. 7 个错峰瓷片高频谐振晶莹脆裂音
    const freqs = [2120, 2680, 3150, 3690, 4210, 4880, 5340];
    freqs.forEach((f, idx) => {
      const t0 = now + idx * 0.014 + Math.random() * 0.01;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f * (0.95 + Math.random() * 0.1), t0);
      const peak = (0.095 - idx * 0.008) * preset.ceramicRingGain;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.max(0.02, peak), t0 + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.16 + idx * 0.028);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(t0);
      osc.stop(t0 + 0.38);
    });
  }

  /**
   * 按压选中：瓷片轻离丝绒/案面的微弱摩擦音
   */
  playPickup(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.tryPlayCustom('pickup', 0.65)) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(980, now);
    bp.Q.value = 2.6;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.14, now + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.06);
  }

  /**
   * 轻点旋转：短促清润木石轻叩音
   */
  playRotate(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (this.tryPlayCustom('rotate', 0.7)) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(175, now + 0.038);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /**
   * 达标吸附：清脆明亮玉石咬合“叮”声 + 15ms 机械阻尼瞬态
   */
  playSnap(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (this.tryPlayCustom('snap', 0.9)) return;

    const now = ctx.currentTime;
    // 1. 短促瓷口咬合咔哒瞬态
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(920, now);
    clickOsc.frequency.exponentialRampToValueAtTime(280, now + 0.018);
    clickGain.gain.setValueAtTime(0.24, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
    clickOsc.connect(clickGain);
    clickGain.connect(this.masterGain);
    clickOsc.start(now);
    clickOsc.stop(now + 0.025);

    // 2. 玉石“叮”三阶泛音列 (G6 + G7 + D8)
    const harmonics: [number, number, number][] = [
      [1567.98, 0.22, 0.36],
      [3135.96, 0.09, 0.24],
      [4698.63, 0.045, 0.16],
    ];
    for (const [freq, amp, decay] of harmonics) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + 0.006);
      g.gain.setValueAtTime(0.0001, now + 0.006);
      g.gain.linearRampToValueAtTime(amp, now + 0.011);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.011 + decay);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + 0.006);
      osc.stop(now + 0.02 + decay);
    }
  }

  /**
   * 重整桌面：柔和丝绸/微风扫掠滑移声
   */
  playTidy(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || !this.noiseBuffer) return;
    if (this.tryPlayCustom('tidy', 0.7)) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(480, now);
    bp.frequency.exponentialRampToValueAtTime(1650, now + 0.18);
    bp.Q.value = 1.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.26);
  }

  /**
   * 金石观微提示：清亮古磬单响
   */
  playHint(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (this.tryPlayCustom('hint', 0.8)) return;

    const now = ctx.currentTime;
    const freqs: [number, number][] = [
      [1046.5, 0.2],
      [2093.0, 0.07],
      [2637.0, 0.035],
    ];
    for (const [f, amp] of freqs) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.72);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.75);
    }
  }

  /**
   * 通关达成：东方五声音阶古筝扫弦琶音 + 温暖大提琴低音和弦
   */
  playVictory(): void {
    if (!this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (this.tryPlayCustom('victory', 0.92)) return;

    const now = ctx.currentTime;
    // 1. 温暖低音大提琴铺底 (C3 + G3)
    for (const bassFreq of [130.81, 196.0]) {
      const osc = ctx.createOscillator();
      const lpf = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(bassFreq, now);
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(420, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.095, now + 0.25);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 2.1);
      osc.connect(lpf);
      lpf.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 2.15);
    }

    // 2. 五声音阶古筝拨弦扫弦 (C4 D4 E4 G4 A4 C5 E5)
    const guzheng = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 659.25];
    guzheng.forEach((freq, idx) => {
      const t0 = now + idx * 0.085;
      const osc = ctx.createOscillator();
      const overtone = ctx.createOscillator();
      const g = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t0);
      overtone.type = 'sine';
      overtone.frequency.setValueAtTime(freq * 2, t0);

      const overGain = ctx.createGain();
      overGain.gain.value = 0.25;

      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 1.35);

      osc.connect(g);
      overtone.connect(overGain);
      overGain.connect(g);
      g.connect(this.masterGain!);

      osc.start(t0);
      overtone.start(t0);
      osc.stop(t0 + 1.4);
      overtone.stop(t0 + 1.4);
    });
  }
}

export const asmrAudio = new AsmrAudioEngine(true);
