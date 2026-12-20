/**
 * All sounds are synthesised with Web Audio — no audio files to download or license.
 * The context is created lazily on the first user gesture (required by iOS/Chrome autoplay rules).
 */

type Ctx = AudioContext;

class Sfx {
  private ctx: Ctx | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private scratchGain: GainNode | null = null;
  private scratchFilter: BiquadFilterNode | null = null;
  private scratchSrc: AudioBufferSourceNode | null = null;
  enabled = true;

  /** Call from a user gesture handler. Safe to call repeatedly. */
  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const AC: typeof AudioContext | undefined =
          window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.6;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      // iOS reports 'interrupted' after calls/Siri; anything but 'running' needs a resume
      if (this.ctx.state !== 'running') void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
    this.scratchStop();
  }

  resume() {
    if (this.enabled && this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => {});
  }

  setEnabled(on: boolean) {
    this.enabled = on;
    if (!on) this.suspend();
  }

  private ready(): Ctx | null {
    if (!this.enabled || !this.ctx || !this.master) return null;
    return this.ctx;
  }

  private tone(freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.25, slideTo?: number) {
    const ctx = this.ready();
    if (!ctx) return;
    const t = ctx.currentTime + start;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(start: number, dur: number, freq: number, vol = 0.2) {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    const t = ctx.currentTime + start;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 1.2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  /** Continuous scratching sound; `speed` in CSS px/ms. */
  scratch(speed: number) {
    const ctx = this.ready();
    if (!ctx || !this.noise) return;
    if (!this.scratchSrc) {
      this.scratchSrc = ctx.createBufferSource();
      this.scratchSrc.buffer = this.noise;
      this.scratchSrc.loop = true;
      this.scratchFilter = ctx.createBiquadFilter();
      this.scratchFilter.type = 'bandpass';
      this.scratchFilter.Q.value = 0.9;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 900;
      this.scratchGain = ctx.createGain();
      this.scratchGain.gain.value = 0;
      this.scratchSrc.connect(this.scratchFilter).connect(hp).connect(this.scratchGain).connect(this.master!);
      this.scratchSrc.start();
    }
    const s = Math.min(1, speed / 2.2);
    const t = ctx.currentTime;
    this.scratchFilter!.frequency.setTargetAtTime(1800 + s * 3200, t, 0.03);
    this.scratchGain!.gain.setTargetAtTime(0.05 + s * 0.22, t, 0.02);
    this.scratchGain!.gain.setTargetAtTime(0, t + 0.09, 0.05);
  }

  scratchStop() {
    if (this.ctx && this.scratchGain) this.scratchGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
  }

  click() {
    this.burst(0, 0.04, 3000, 0.15);
    this.tone(880, 0, 0.06, 'triangle', 0.08);
  }

  buy() {
    this.tone(660, 0, 0.08, 'triangle', 0.12);
    this.tone(990, 0.06, 0.1, 'triangle', 0.12);
  }

  denied() {
    this.tone(180, 0, 0.12, 'square', 0.06, 140);
  }

  coin(i = 0) {
    const base = 1318 + (i % 5) * 60;
    this.tone(base, 0, 0.07, 'square', 0.05);
    this.tone(base * 1.5, 0.05, 0.16, 'square', 0.05);
  }

  lose() {
    this.tone(330, 0, 0.14, 'triangle', 0.12, 260);
    this.tone(247, 0.12, 0.22, 'triangle', 0.1, 200);
  }

  /** Win jingle; longer and brighter for higher prize levels (1..7). */
  win(level: number) {
    const scale = [523, 587, 659, 784, 880, 1047, 1175, 1319, 1568, 1760];
    const notes = Math.min(scale.length, 2 + level);
    for (let i = 0; i < notes; i++) this.tone(scale[i], i * 0.07, 0.18, 'triangle', 0.16);
    if (level >= 4) {
      const t = notes * 0.07;
      this.tone(1047, t, 0.5, 'triangle', 0.14);
      this.tone(1319, t, 0.5, 'triangle', 0.1);
      this.tone(1568, t, 0.5, 'triangle', 0.1);
    }
    if (level >= 6) {
      for (let i = 0; i < 8; i++) {
        this.coin(i);
        this.burst(0.5 + i * 0.06, 0.08, 6000, 0.05);
      }
    }
  }

  /** A key zone of the card popped open. */
  pop() {
    this.tone(1568, 0, 0.06, 'sine', 0.09, 2093);
    this.burst(0, 0.05, 5000, 0.06);
  }

  sparkle() {
    [1568, 2093, 2637, 3136].forEach((f, i) => this.tone(f, i * 0.05, 0.25, 'sine', 0.07));
  }

  envelope() {
    this.tone(1175, 0, 0.12, 'sine', 0.12);
    this.tone(1568, 0.1, 0.25, 'sine', 0.12);
  }

  prestige() {
    [262, 330, 392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, i * 0.09, 0.6, 'triangle', 0.1));
  }

  meow() {
    this.tone(700, 0, 0.28, 'sawtooth', 0.04, 1100);
    this.tone(1100, 0.2, 0.25, 'sawtooth', 0.035, 600);
  }
}

export const sfx = new Sfx();
