// PREAIM — audio.js
// Every sound is synthesised with WebAudio: no audio files, no licensed music,
// nothing to download, and it works offline at a booth.

let ctx = null;
let master = null;
let enabled = true;

function ensure() {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function setSoundEnabled(on) {
  enabled = !!on;
}

export function unlockAudio() {
  ensure();
}

function tone({ freq = 440, to = null, dur = 0.12, type = 'sine', gain = 0.5, delay = 0 }) {
  const ac = ensure();
  if (!ac || !enabled) return;
  const t0 = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (to) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g); g.connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.02);
}

function noise({ dur = 0.08, gain = 0.35, hp = 800, delay = 0 }) {
  const ac = ensure();
  if (!ac || !enabled) return;
  const t0 = ac.currentTime + delay;
  const len = Math.floor(ac.sampleRate * dur);
  const buf = ac.createBuffer(1, len, ac.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ac.createBufferSource();
  src.buffer = buf;
  const filter = ac.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = hp;
  const g = ac.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter); filter.connect(g); g.connect(master);
  src.start(t0);
}

export const sfx = {
  ui: () => tone({ freq: 660, dur: 0.05, type: 'triangle', gain: 0.25 }),
  telegraph: () => { tone({ freq: 880, dur: 0.07, type: 'sine', gain: 0.22 }); tone({ freq: 1320, dur: 0.05, type: 'sine', gain: 0.12, delay: 0.05 }); },
  lock: () => { tone({ freq: 990, dur: 0.045, type: 'triangle', gain: 0.2 }); tone({ freq: 1480, dur: 0.07, type: 'triangle', gain: 0.16, delay: 0.04 }); },
  level: () => { [440, 660, 880].forEach((f, i) => tone({ freq: f, dur: 0.12, type: 'triangle', gain: 0.26, delay: i * 0.07 })); },
  tick: () => tone({ freq: 1040, dur: 0.045, type: 'sine', gain: 0.22 }),
  peek: () => noise({ dur: 0.07, gain: 0.22, hp: 1800 }),
  hit: () => { noise({ dur: 0.06, gain: 0.5, hp: 500 }); tone({ freq: 220, to: 140, dur: 0.09, type: 'square', gain: 0.25 }); },
  headshot: () => { noise({ dur: 0.05, gain: 0.5, hp: 700 }); tone({ freq: 1320, to: 1760, dur: 0.12, type: 'triangle', gain: 0.3 }); tone({ freq: 660, dur: 0.1, type: 'sine', gain: 0.2, delay: 0.03 }); },
  miss: () => tone({ freq: 160, to: 110, dur: 0.12, type: 'sawtooth', gain: 0.2 }),
  early: () => { tone({ freq: 110, to: 80, dur: 0.16, type: 'sawtooth', gain: 0.26 }); },
  count: () => tone({ freq: 520, dur: 0.09, type: 'sine', gain: 0.3 }),
  go: () => { tone({ freq: 780, dur: 0.12, type: 'sine', gain: 0.35 }); tone({ freq: 1170, dur: 0.16, type: 'sine', gain: 0.28, delay: 0.09 }); },
  end: () => { tone({ freq: 520, dur: 0.16, type: 'triangle', gain: 0.3 }); tone({ freq: 392, dur: 0.22, type: 'triangle', gain: 0.3, delay: 0.14 }); tone({ freq: 262, dur: 0.4, type: 'triangle', gain: 0.28, delay: 0.3 }); },
  record: () => { [523, 659, 784, 1047].forEach((f, i) => tone({ freq: f, dur: 0.16, type: 'triangle', gain: 0.3, delay: i * 0.09 })); },
};
