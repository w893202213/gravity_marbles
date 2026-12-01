/**
 * Gravity Marbles BGM — 纯 Web Audio API 程序合成（v3）
 *
 * 风格：科幻史诗 · 太空探索节奏
 * 结构：32秒循环（16s Ambient + 16s Groove）
 *
 * v3 修复：彻底可关闭 —— 暂停时 clearTimeout + stop 所有 node + 监听 visibilitychange
 */

let ctx = null;
let masterGain = null;
let bgmPlaying = false;
let bgmVolume = 0.30;
let nextLoopTimer = null;      // scheduleLoop 的 timeoutId（可 clear）
let activeOscillators = new Set();  // 当前所有在响的 OscillatorNode（可 stop 全部）

// C 小调五声音阶
const SCALE     = [261.63, 293.66, 329.63, 392.00, 440.00];
const SCALE_OCT = SCALE.map(f => f * 2);
const BASS_NOTES = [
  65.41,  73.42,  82.41,  98.00,
  73.42,  82.41,  98.00, 110.00,
  65.41,  73.42,  98.00, 110.00,
  58.27,  73.42,  87.31,  98.00,
];

function ensureCtx() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = bgmVolume;
    masterGain.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
}

// 创建并跟踪一个 OscillatorNode，方便 cleanup
function trackOsc(osc) {
  activeOscillators.add(osc);
  osc.addEventListener("stop", () => activeOscillators.delete(osc));
}

function stopAllNodes() {
  for (const osc of [...activeOscillators]) {
    try { osc.stop(); osc.disconnect(); } catch (_) {}
  }
  activeOscillators.clear();
}

function clearLoopTimer() {
  if (nextLoopTimer !== null) {
    clearTimeout(nextLoopTimer);
    nextLoopTimer = null;
  }
}

function playTone(freq, start, dur, opts = {}) {
  if (!bgmPlaying || !ctx) return;  // 已暂停就不再排
  const {
    type = "sine", vol = 0.2, attack = 0.01, release = 0.35,
    filterFreq = null, detune = 0, channel = masterGain,
  } = opts;

  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  if (detune) osc.detune.value = detune;
  trackOsc(osc);

  const gain = ctx.createGain();
  const t = start;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(vol, t + attack);
  gain.gain.setValueAtTime(vol, t + Math.max(attack, dur - release));
  gain.gain.linearRampToValueAtTime(0, t + dur);

  if (filterFreq) {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = filterFreq;
    f.Q.value = 1.4;
    osc.connect(f); f.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(channel);
  osc.start(t);
  osc.stop(t + dur + 0.2);
}

function playHat(start, vol = 0.08, dur = 0.05) {
  if (!bgmPlaying || !ctx) return;
  const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  trackOsc(src);

  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = 7000;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(vol, start + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  src.connect(filter); filter.connect(gain); gain.connect(masterGain);
  src.start(start);
  src.stop(start + dur + 0.02);
}

function scheduleLoop() {
  if (!bgmPlaying || !ctx) return;  // 暂停就不再续
  const now = ctx.currentTime;
  const PHASE = 16.0;
  const CYCLE = 32.0;

  // A 段 pad（持续 32s）
  const chordA = [130.81, 155.56, 196.00, 233.08];
  const chordB = [130.81, 174.61, 220.00, 261.63];
  chordA.forEach((f, i) => {
    playTone(f, now, CYCLE * 1.05, { type: "sine",   vol: 0.09 + i * 0.005, attack: 2.5, release: 3.0, detune: (Math.random() - 0.5) * 7 });
    playTone(f, now + 0.5, CYCLE * 1.05, { type: "triangle", vol: 0.045, attack: 3.0, release: 3.5, detune: (Math.random() - 0.5) * 9, filterFreq: f * 2.2 });
  });
  chordB.forEach((f) => {
    playTone(f, now + 14.0, CYCLE * 0.8, { type: "sine", vol: 0.06, attack: 4.0, release: 4.0, detune: (Math.random() - 0.5) * 6 });
  });

  // 心跳 bass（4 次，在 B 段开始前 1s）
  for (let beat = 1; beat <= 4; beat++) {
    playTone(41.20, now + beat * 7 - 1.0, 0.6, { type: "sine", vol: 0.22, attack: 0.02, release: 0.45 });
  }

  // A 段稀疏琶音（6 个）
  for (let i = 0; i < 6; i++) {
    const pick = SCALE[Math.floor(Math.random() * SCALE.length)];
    playTone(pick, now + 1.0 + i * 2.5, 1.2, { type: "triangle", vol: 0.09 + Math.random() * 0.04, attack: 0.03, release: 0.8, filterFreq: pick * 1.4 });
  }

  // B 段密集琶音（4 bars × 8 steps，4 种 pattern）
  const patterns = [
    [0, 2, 4, 2, 1, 3, 4, 3],
    [0, 4, 2, 4, 1, 3, 0, 3],
    [0, 1, 2, 3, 4, 3, 2, 1],
    [4, 3, 2, 3, 4, 2, 1, 2],
  ];
  const picked = patterns[Math.floor(Math.random() * patterns.length)];
  for (let bar = 0; bar < 4; bar++) {
    const scale = bar % 2 === 0 ? SCALE : SCALE_OCT;
    for (let step = 0; step < 8; step++) {
      playTone(scale[picked[step]], now + PHASE + bar * 4 + step * 0.5, 0.45, { type: "triangle", vol: 0.12, attack: 0.008, release: 0.3, filterFreq: scale[picked[step]] * 1.2 });
    }
  }

  // B 段连续 bassline
  for (let bar = 0; bar < 4; bar++) {
    const notes = BASS_NOTES[bar];
    for (let step = 0; step < 8; step++) {
      const isOffBeat = step % 2 === 1;
      playTone(notes[Math.floor(step / 2)], now + PHASE + bar * 4 + step * 0.5, 0.4, { type: "sine", vol: isOffBeat ? 0.10 : 0.18, attack: 0.005, release: 0.25, filterFreq: notes[Math.floor(step / 2)] * 3 });
    }
  }

  // B 段 hi-hat
  for (let bar = 0; bar < 4; bar++) {
    for (let step = 0; step < 8; step++) {
      const t = now + PHASE + bar * 4 + step * 0.5;
      playHat(t, (step === 0 || step === 4) ? 0.10 : 0.05);
    }
  }

  // B 段 high 点缀
  for (let i = 0; i < 8; i++) {
    const pick = SCALE_OCT[Math.floor(Math.random() * SCALE_OCT.length)] * 4;
    playTone(pick, now + PHASE + Math.random() * PHASE, 0.25, { type: "sine", vol: 0.04, attack: 0.005, release: 0.2 });
  }

  // 结尾下坠过渡
  playTone(49.00, now + CYCLE - 0.8, 0.8, { type: "triangle", vol: 0.14, attack: 0.4, release: 0.35, filterFreq: 300 });

  // 无缝续排 —— 但只在 bgmPlaying 时
  nextLoopTimer = setTimeout(scheduleLoop, CYCLE * 1000 - 400);
}

// ---------- 公开 API ----------

export function startBGM() {
  if (bgmPlaying) return;
  ensureCtx();
  bgmPlaying = true;
  scheduleLoop();
  console.log("[bgm] playing");
}

export function pauseBGM() {
  if (!bgmPlaying) return;
  bgmPlaying = false;
  clearLoopTimer();           // 1. 停止后续续排
  stopAllNodes();             // 2. 停掉所有正在响的 oscillator
  if (ctx && masterGain) {
    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setValueAtTime(0, ctx.currentTime);  // 立即静音（已停 node 但以防万一）
  }
  console.log("[bgm] paused");
}

export function resumeBGM() {
  if (bgmPlaying) return;
  ensureCtx();
  bgmPlaying = true;
  if (masterGain) {
    masterGain.gain.cancelScheduledValues(ctx.currentTime);
    masterGain.gain.setValueAtTime(bgmVolume, ctx.currentTime);
  }
  scheduleLoop();
}

// 彻底销毁（页面关闭/隐藏时调用）
export function stopBGMCompletely() {
  bgmPlaying = false;
  clearLoopTimer();
  stopAllNodes();
  if (ctx) {
    try { ctx.close(); } catch (_) {}
    ctx = null;
    masterGain = null;
  }
}

export function setBGMVolume(v) {
  bgmVolume = Math.max(0, Math.min(1, v));
  if (ctx && masterGain && bgmPlaying) {
    masterGain.gain.value = bgmVolume;
  }
}

export function isBGMPaused() {
  return !bgmPlaying;
}

// ---------- 生命周期自动管理 ----------
// 页面隐藏/关闭时自动静音（防止"关了标签页还在响"）
if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      pauseBGM();
    }
  });
  window.addEventListener("beforeunload", () => {
    stopBGMCompletely();
  });
  window.addEventListener("pagehide", () => {
    stopBGMCompletely();
  });
}
