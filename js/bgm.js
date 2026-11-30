/**
 * Gravity Marbles BGM — 纯 Web Audio API 程序合成
 * 
 * 风格：赛博星空 ambient —— 温暖低频 pad + 闪烁高频 arpeggio + 微妙心跳脉冲
 * 无外部音频文件，首次用户交互后解锁播放
 */

let ctx = null;
let masterGain = null;
let bgmNodes = [];
let bgmStarted = false;
let bgmPlaying = false;
let bgmVolume = 0.28;

// C 小调五声音阶（ambient 常用，自带神秘/太空感）
const SCALE = [261.63, 293.66, 329.63, 392.00, 440.00];  // C4 D4 E4 G4 A4
const SCALE_OCT = SCALE.map(f => f * 2);                 // C5 D5 E5 G5 A5

function ensureCtx() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = ctx.createGain();
    masterGain.gain.value = bgmVolume;
    masterGain.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
}

// ---------- 单个音：带 ADSR 的 oscillator + 可选 filter ----------
function playTone(freq, startTime, duration, opts = {}) {
  const {
    type = "sine",
    vol = 0.3,
    attack = 0.05,
    release = 0.4,
    filterFreq = null,
    detune = 0,
  } = opts;

  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  if (detune) osc.detune.value = detune;

  const gain = ctx.createGain();
  const t = startTime;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(vol, t + attack);
  gain.gain.setValueAtTime(vol, t + Math.max(attack, duration - release));
  gain.gain.linearRampToValueAtTime(0, t + duration);

  let node = osc;
  if (filterFreq) {
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.2;
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }
  gain.connect(masterGain);

  osc.start(t);
  osc.stop(t + duration + 0.1);
  bgmNodes.push(osc);
  return osc;
}

// ---------- 背景循环（每 12 秒一轮，无缝衔接）----------
function scheduleLoop() {
  const now = ctx.currentTime;
  const BAR = 12.0;

  // Pad 层：温暖低频和弦（Cmin7），柔和缓慢起伏
  // Cmin7 = C Eb G Bb → 3 half-spaces + 4 + 3
  const padChord = [
    [130.81, 155.56, 196.00, 233.08],  // C3 Eb3 G3 Bb3
    [146.83, 174.61, 220.00, 261.63],  // D3 F3 A3 C4
  ];
  const chord = padChord[Math.floor(Math.random() * padChord.length)];
  chord.forEach(f => {
    // detune 让 pad 更"厚"
    playTone(f, now, BAR * 1.1, {
      type: "sine",
      vol: 0.08,
      attack: 1.5,
      release: 2.0,
      detune: (Math.random() - 0.5) * 6,
    });
    playTone(f, now + 0.3, BAR * 1.1, {
      type: "triangle",
      vol: 0.04,
      attack: 2.0,
      release: 2.5,
      detune: (Math.random() - 0.5) * 8,
      filterFreq: f * 2.5,
    });
  });

  // Arpeggio 层：高频闪烁的五声音阶琶音
  // 随机选 4 个起点，每个起点弹 5 个音 = 20 个音 / 12 秒
  const pickScale = Math.random() < 0.5 ? SCALE : SCALE_OCT;
  const pattern = [];
  for (let i = 0; i < 5; i++) {
    // 每次弹 1 个音，时间随机分散在 12 秒内
    pattern.push({
      freq: pickScale[Math.floor(Math.random() * pickScale.length)],
      t: 0.5 + Math.random() * (BAR - 1.0),
      vol: 0.09 + Math.random() * 0.06,
    });
  }
  pattern.forEach(p => {
    playTone(p.freq, now + p.t, 0.9, {
      type: "triangle",
      vol: p.vol,
      attack: 0.02,
      release: 0.6,
      filterFreq: p.freq * 1.5,
    });
  });

  // 低频"心跳"脉冲 — 每 4 秒一次，模拟引力能量
  for (let i = 1; i <= 3; i++) {
    playTone(41.20, now + i * 4 - 0.15, 0.4, {  // E1
      type: "sine",
      vol: 0.18,
      attack: 0.02,
      release: 0.3,
    });
  }

  // 微妙随机高频点缀（偶尔的"星星闪烁"）
  for (let i = 0; i < 3; i++) {
    const t = now + Math.random() * BAR;
    playTone(SCALE_OCT[Math.floor(Math.random() * SCALE_OCT.length)] * 4,
      t, 0.3, {
        type: "sine",
        vol: 0.025,
        attack: 0.01,
        release: 0.25,
      });
  }

  // 循环调度（在当前 BAR 快结束时排下一轮）
  setTimeout(scheduleLoop, BAR * 1000 - 300);
}

export function startBGM() {
  if (bgmPlaying) return;
  ensureCtx();
  scheduleLoop();
  bgmPlaying = true;
  bgmStarted = true;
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
  if (ctx && masterGain) {
    masterGain.gain.value = bgmVolume;
  }
}

export function isBGMPaused() {
  return !bgmPlaying;
}
