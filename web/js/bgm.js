/**
 * Gravity Marbles BGM — 纯 Web Audio API 程序合成（v2）
 * 
 * 风格：科幻史诗 · 太空探索节奏
 * 结构：32秒一个大循环（16s Ambient + 16s Groove）
 *   A段（Ambient）：厚重 pad + 心跳 bass + 稀疏琶音 → 氛围感
 *   B段（Groove） ：pad 更亮 + 连续 bassline + 密集琶音 + hi-hat → 带劲
 * 无外部音频文件，首次用户交互后解锁播放
 */

let ctx = null;
let masterGain = null;
let bgmPlaying = false;
let bgmVolume = 0.30;

// C 小调五声音阶（神秘感+史诗感）
const SCALE     = [261.63, 293.66, 329.63, 392.00, 440.00];  // C4 D4 E4 G4 A4
const SCALE_OCT = SCALE.map(f => f * 2);                     // C5 D5 E5 G5 A5
const BASS_NOTES = [
  65.41,  73.42,  82.41,  98.00,  // C2 Eb2 G2 Bb2  (Cmin7)
  73.42,  82.41,  98.00, 110.00,  // Eb2 G2 Bb2 A2  (Abmaj9)
  65.41,  73.42,  98.00, 110.00,  // C2 Eb2 Bb2 A2  (Cmin6)
  58.27,  73.42,  87.31,  98.00,  // Bb1 Eb2 Ab2 G2 (Fmaj7 on Bb bass)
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

function playTone(freq, start, dur, opts = {}) {
  const {
    type = "sine", vol = 0.2, attack = 0.01, release = 0.35,
    filterFreq = null, detune = 0, channel = masterGain, phase = 0,
  } = opts;

  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  if (detune) osc.detune.value = detune;
  osc.phase = phase;

  const gain = ctx.createGain();
  const t = start;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(vol, t + attack);
  gain.gain.setValueAtTime(vol, t + Math.max(attack, dur - release));
  gain.gain.linearRampToValueAtTime(0, t + dur);

  let node = osc;
  if (filterFreq) {
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = filterFreq;
    f.Q.value = 1.4;
    osc.connect(f);
    f.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(channel);

  osc.start(t);
  osc.stop(t + dur + 0.15);
}

// Hi-hat：白噪音 + 高通 + 极短 ADSR
function playHat(start, vol = 0.08, dur = 0.05) {
  const bufferSize = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / bufferSize);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = 7000;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(vol, start + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(masterGain);
  src.start(start);
  src.stop(start + dur + 0.02);
}

// ---------- 每 32s 一个完整循环：16s Ambient + 16s Groove ----------
function scheduleLoop() {
  const now = ctx.currentTime;
  const PHASE = 16.0;   // A 段长度
  const CYCLE = 32.0;   // 完整循环

  // ====== A 段：Ambient 厚铺垫（持续整个 32s，缓慢演化）======
  // 和弦做两次演变：A 段用 Cmin7，B 段转 Fmaj7 感觉（同 root）
  const chordA = [130.81, 155.56, 196.00, 233.08];  // C3 Eb3 G3 Bb3
  const chordB = [130.81, 174.61, 220.00, 261.63];  // C3 F3 A3 C4

  // A 段 pad
  chordA.forEach((f, i) => {
    playTone(f, now, CYCLE * 1.05, {
      type: "sine",
      vol: 0.09 + i * 0.005,
      attack: 2.5, release: 3.0,
      detune: (Math.random() - 0.5) * 7,
    });
    playTone(f, now + 0.5, CYCLE * 1.05, {
      type: "triangle",
      vol: 0.045,
      attack: 3.0, release: 3.5,
      detune: (Math.random() - 0.5) * 9,
      filterFreq: f * 2.2,
    });
  });

  // A→B 过渡：在 14s 处渐入 B chord，让 pad 慢慢变"亮"
  chordB.forEach((f, i) => {
    playTone(f, now + 14.0, CYCLE * 0.8, {
      type: "sine",
      vol: 0.06,
      attack: 4.0, release: 4.0,
      detune: (Math.random() - 0.5) * 6,
    });
  });

  // ====== A 段节奏：心跳 bass（4s 一次，给"引力能量呼吸"感）======
  for (let beat = 1; beat <= 4; beat++) {
    const t = now + beat * 7 - 1.0;   // 在每个 Groove 开始前 1s 出现
    playTone(41.20, t, 0.6, {        // E1
      type: "sine", vol: 0.22, attack: 0.02, release: 0.45,
    });
  }

  // ====== 琶音：A 段稀疏（前 16s），B 段密集（后 16s）======
  // 每条琶音 8 个音 / 16s / 4 拍 = 每拍 2 个音
  const bpm2s = 0.5;  // 两个琶音之间 0.5s（BPM=120 八分音符）

  // A 段琶音（稀疏：只弹主音阶，音长 1.2s）
  for (let i = 0; i < 6; i++) {
    const pick = SCALE[Math.floor(Math.random() * SCALE.length)];
    playTone(pick, now + 1.0 + i * 2.5, 1.2, {
      type: "triangle", vol: 0.09 + Math.random() * 0.04,
      attack: 0.03, release: 0.8,
      filterFreq: pick * 1.4,
    });
  }

  // B 段琶音（密集：两个八度来回跳，音长 0.5s，连续 16s）
  // 4 种 pattern × 4s
  const arpPatterns = [
    [0, 2, 4, 2, 1, 3, 4, 3],   // 下上
    [0, 4, 2, 4, 1, 3, 0, 3],   // 跳步
    [0, 1, 2, 3, 4, 3, 2, 1],   // 上上下下
    [4, 3, 2, 3, 4, 2, 1, 2],   // 倒序
  ];
  const pickedPattern = arpPatterns[Math.floor(Math.random() * arpPatterns.length)];
  for (let bar = 0; bar < 4; bar++) {
    const scale = bar % 2 === 0 ? SCALE : SCALE_OCT;  // 每 bar 切八度
    for (let step = 0; step < 8; step++) {
      const t = now + PHASE + bar * 4 + step * 0.5;
      const pick = scale[pickedPattern[step]];
      playTone(pick, t, 0.45, {
        type: "triangle", vol: 0.12,
        attack: 0.008, release: 0.3,
        filterFreq: pick * 1.2,
      });
    }
  }

  // ====== B 段：连续 bassline（每 0.5s 一个八分音符）======
  for (let bar = 0; bar < 4; bar++) {
    const notes = BASS_NOTES[bar];  // 每 bar 4 个低音
    for (let step = 0; step < 8; step++) {
      const t = now + PHASE + bar * 4 + step * 0.5;
      const isOffBeat = step % 2 === 1;
      const freq = notes[Math.floor(step / 2)];
      playTone(freq, t, 0.4, {
        type: "sine",
        vol: isOffBeat ? 0.10 : 0.18,  // off-beat 稍弱
        attack: 0.005, release: 0.25,
        filterFreq: freq * 3,
      });
    }
  }

  // ====== B 段：Hi-hat（八分节拍，连续 16s）======
  for (let bar = 0; bar < 4; bar++) {
    for (let step = 0; step < 8; step++) {
      const t = now + PHASE + bar * 4 + step * 0.5;
      const vol = step === 0 || step === 4 ? 0.10 : 0.05;  // 强拍略响
      playHat(t, vol);
    }
  }

  // ====== B 段：偶发 high 点缀（副歌亮声）======
  for (let i = 0; i < 8; i++) {
    const pick = SCALE_OCT[Math.floor(Math.random() * SCALE_OCT.length)] * 4;
    playTone(pick,
      now + PHASE + Math.random() * PHASE, 0.25, {
        type: "sine", vol: 0.04,
        attack: 0.005, release: 0.2,
      });
  }

  // ====== B 段结尾 → 下一个周期 A 段：做一次"下坠"过渡音 ======
  playTone(49.00, now + CYCLE - 0.8, 0.8, {   // B1
    type: "triangle", vol: 0.14,
    attack: 0.4, release: 0.35,
    filterFreq: 300,
  });

  // ====== 下一个周期（无缝调度）======
  setTimeout(scheduleLoop, CYCLE * 1000 - 400);
}

// ---------- 公开 API ----------

export function startBGM() {
  if (bgmPlaying) return;
  ensureCtx();
  scheduleLoop();
  bgmPlaying = true;
  console.log("[bgm] playing");
}

export function pauseBGM() {
  if (!ctx || !bgmPlaying) return;
  masterGain.gain.cancelScheduledValues(ctx.currentTime);
  masterGain.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.2);
  bgmPlaying = false;
}

export function resumeBGM() {
  if (!ctx || bgmPlaying) return;
  masterGain.gain.cancelScheduledValues(ctx.currentTime);
  masterGain.gain.linearRampToValueAtTime(bgmVolume, ctx.currentTime + 0.2);
  bgmPlaying = true;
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
