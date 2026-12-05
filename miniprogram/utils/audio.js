const storage = require('./storage');

let webAudioCtx = null;

function getAudioCtx() {
  if (webAudioCtx) return webAudioCtx;
  if (typeof wx !== 'undefined' && typeof wx.createWebAudioContext === 'function') {
    try {
      webAudioCtx = wx.createWebAudioContext();
    } catch {
      webAudioCtx = null;
    }
  }
  return webAudioCtx;
}

function playTone(freqStart, freqEnd, durationSec, gainPeak = 0.14, type = 'sine') {
  const cfg = storage.loadConfig();
  if (!cfg.sound_enabled) return;
  const ctx = getAudioCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // ignore unsupported audio context ops
  }
}

function vibrate(type = 'light') {
  const cfg = storage.loadConfig();
  if (!cfg.haptics_enabled) return;
  try {
    wx.vibrateShort({ type });
  } catch {
    // ignore
  }
}

function playShatter() {
  playTone(620, 140, 0.24, 0.18, 'triangle');
  playTone(1380, 420, 0.16, 0.1, 'sine');
  vibrate('medium');
}

function playSnap(chainIndex = 0) {
  const base = 523.25 * Math.pow(1.06, Math.min(8, chainIndex));
  playTone(base, base * 1.25, 0.16, 0.16, 'sine');
  playTone(base * 2, base * 2.02, 0.12, 0.07, 'triangle');
  vibrate('light');
}

function playComplete() {
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, idx) => {
    setTimeout(() => {
      playTone(n, n * 1.01, 0.32, 0.14, 'sine');
    }, idx * 95);
  });
  vibrate('heavy');
}

function playClick() {
  playTone(440, 390, 0.06, 0.06, 'sine');
}

module.exports = {
  vibrate,
  playShatter,
  playSnap,
  playComplete,
  playClick,
};
