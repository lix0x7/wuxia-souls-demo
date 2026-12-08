// 音频：全部用 Web Audio 实时合成，不加载任何音频文件。
// 三类声音：
//   1. 音效（挥刀、命中、弹反……）：噪声经过滤波器 + 简单振荡器
//   2. 环境音：循环噪声做风声，随机短噪声做篝火噼啪
//   3. 音乐：Karplus-Strong 算法合成的拨弦（古筝味）随机弹五声音阶；Boss 战切换成战鼓

const PENTATONIC = [146.83, 174.61, 196, 220, 261.63, 293.66, 349.23, 392, 440, 523.25];

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.bossMode = false;
    this.nextNoteTime = 0;
    this.nextBeatTime = 0;
    this.nextCrackle = 0;
    this.beat = 0;
  }

  // 浏览器要求音频上下文必须由用户手势创建，所以在点击"开始"时调用
  start() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);
    this.sfx = ctx.createGain();
    this.sfx.connect(this.master);
    this.music = ctx.createGain();
    this.music.gain.value = 0.35;
    this.music.connect(this.master);
    this.noise = this._makeNoise();
    this.strings = this._makeStrings();
    this._startWind();
    this.nextNoteTime = ctx.currentTime + 1.5;
    this.nextBeatTime = ctx.currentTime + 1.5;
  }

  setBossMode(on) {
    this.bossMode = on;
  }

  _makeNoise() {
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 2, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  // Karplus-Strong：一段噪声在延迟线里反复"取平均"，高频逐渐消失，听起来像拨弦
  _makeStrings() {
    const rate = this.ctx.sampleRate;
    const buffers = {};
    for (const freq of PENTATONIC) {
      const period = Math.round(rate / freq);
      const length = Math.floor(rate * 1.4);
      const buffer = this.ctx.createBuffer(1, length, rate);
      const d = buffer.getChannelData(0);
      for (let i = 0; i < period; i++) d[i] = Math.random() * 2 - 1;
      for (let i = period; i < length; i++) d[i] = (d[i - period] + d[i - period + 1]) * 0.5 * 0.996;
      buffers[freq] = buffer;
    }
    return buffers;
  }

  _startWind() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.Q.value = 0.8;
    // 用低频振荡器缓慢改变滤波频率，风声就有起伏
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 220;
    lfo.connect(lfoGain).connect(filter.frequency);
    const gain = ctx.createGain();
    gain.gain.value = 0.1;
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    lfo.start();
  }

  // 一段经过滤波的噪声
  _noiseBurst({ duration, filterType, freq, freqEnd = 0, gain, q = 1, when = 0 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(freq, t);
    if (freqEnd) filter.frequency.exponentialRampToValueAtTime(freqEnd, t + duration);
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter).connect(g).connect(this.sfx);
    src.start(t);
    src.stop(t + duration + 0.05);
  }

  // 一个振荡器音
  _tone({ type, freq, freqEnd = 0, duration, gain, when = 0, dest = this.sfx }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g).connect(dest);
    osc.start(t);
    osc.stop(t + duration + 0.05);
  }

  swing() {
    this._noiseBurst({ duration: 0.22, filterType: 'bandpass', freq: 500, freqEnd: 2500, gain: 0.5, q: 0.8 });
  }

  hit() {
    this._tone({ type: 'sine', freq: 140, freqEnd: 45, duration: 0.18, gain: 0.9 });
    this._noiseBurst({ duration: 0.12, filterType: 'lowpass', freq: 1800, gain: 0.6 });
  }

  block() {
    this._tone({ type: 'triangle', freq: 820, freqEnd: 700, duration: 0.12, gain: 0.4 });
    this._tone({ type: 'square', freq: 1230, freqEnd: 1100, duration: 0.08, gain: 0.15 });
    this._noiseBurst({ duration: 0.08, filterType: 'highpass', freq: 3000, gain: 0.4 });
  }

  parry() {
    [1320, 1980, 2640].forEach((f, i) => this._tone({ type: 'sine', freq: f, duration: 0.5 - i * 0.1, gain: 0.3, when: i * 0.02 }));
    this._noiseBurst({ duration: 0.25, filterType: 'highpass', freq: 4000, gain: 0.5 });
  }

  step() {
    this._noiseBurst({ duration: 0.07, filterType: 'lowpass', freq: 600, gain: 0.25 });
  }

  roll() {
    this._noiseBurst({ duration: 0.35, filterType: 'lowpass', freq: 900, freqEnd: 300, gain: 0.4 });
  }

  heal() {
    [523, 659, 784].forEach((f, i) => this._tone({ type: 'sine', freq: f, duration: 0.6, gain: 0.2, when: i * 0.12 }));
  }

  death() {
    this._tone({ type: 'sawtooth', freq: 110, freqEnd: 30, duration: 1.4, gain: 0.3 });
  }

  roar() {
    this._tone({ type: 'sawtooth', freq: 70, freqEnd: 45, duration: 1.3, gain: 0.5 });
    this._noiseBurst({ duration: 1.2, filterType: 'lowpass', freq: 400, gain: 0.5 });
  }

  shockwave() {
    this._tone({ type: 'sine', freq: 90, freqEnd: 25, duration: 0.6, gain: 1 });
    this._noiseBurst({ duration: 0.5, filterType: 'lowpass', freq: 500, gain: 0.7 });
  }

  wave() {
    this._noiseBurst({ duration: 0.4, filterType: 'bandpass', freq: 300, freqEnd: 1500, gain: 0.5, q: 2 });
  }

  exhausted() {
    this._tone({ type: 'square', freq: 220, duration: 0.08, gain: 0.1 });
  }

  swap() {
    this._tone({ type: 'square', freq: 900, freqEnd: 600, duration: 0.06, gain: 0.15 });
    this._noiseBurst({ duration: 0.08, filterType: 'highpass', freq: 3500, gain: 0.3 });
  }

  guardBreak() {
    this._tone({ type: 'square', freq: 300, freqEnd: 120, duration: 0.3, gain: 0.3 });
    this._noiseBurst({ duration: 0.2, filterType: 'highpass', freq: 2000, gain: 0.5 });
  }

  _pluck(freq, when, gain) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.strings[freq];
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.music);
    src.start(when);
  }

  _drum(when, gain) {
    this._tone({ type: 'sine', freq: 80, freqEnd: 40, duration: 0.3, gain, when: when - this.ctx.currentTime, dest: this.music });
  }

  // 每帧调用：提前 0.5 秒排好接下来的音符与鼓点
  update() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    while (this.nextNoteTime < now + 0.5) {
      if (!this.bossMode) {
        this._pluck(PENTATONIC[Math.floor(Math.random() * PENTATONIC.length)], this.nextNoteTime, 0.5);
        this.nextNoteTime += 0.5 + Math.random() * 0.9;
      } else {
        this.nextNoteTime += 1;
      }
    }
    while (this.nextBeatTime < now + 0.5) {
      if (this.bossMode) {
        this._drum(this.nextBeatTime, this.beat % 4 === 0 ? 1 : 0.5);
        this.beat++;
      }
      this.nextBeatTime += 0.5;
    }
    if (now > this.nextCrackle) {
      this._noiseBurst({ duration: 0.03, filterType: 'highpass', freq: 2500, gain: 0.08 });
      this.nextCrackle = now + 0.05 + Math.random() * 0.25;
    }
  }
}
