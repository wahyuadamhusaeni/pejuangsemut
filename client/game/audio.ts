// Audio engine: semua suara disintesis dengan WebAudio (tanpa file aset).

type OscType = OscillatorType;

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private musicOn = false;
  enabled = true;

  private ensure(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) {
      try {
        const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return null;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = 0.16;
        this.musicGain.connect(this.master);
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  /** Panggil dari gesture user pertama supaya audio diizinkan browser. */
  unlock(): void {
    this.ensure();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(on ? 0.5 : 0, this.ctx.currentTime, 0.05);
    }
    if (on) this.ensure();
  }

  private tone(
    freq: number,
    dur: number,
    type: OscType = 'sine',
    gain = 0.2,
    when = 0,
    freqEnd?: number,
    dest?: AudioNode,
  ): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + Math.min(0.015, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(dest ?? this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  private noise(dur: number, gain = 0.25, filterFreq = 900, when = 0, q = 0.8): void {
    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    const t0 = ctx.currentTime + when;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, filterFreq * 0.25), t0 + dur);
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.master);
    src.start(t0);
  }

  click(): void {
    this.tone(660, 0.06, 'triangle', 0.14);
    this.tone(990, 0.05, 'sine', 0.08, 0.025);
  }

  select(): void {
    this.tone(520, 0.07, 'triangle', 0.12);
    this.tone(780, 0.08, 'sine', 0.1, 0.05);
  }

  error(): void {
    this.tone(200, 0.12, 'square', 0.08);
    this.tone(150, 0.16, 'square', 0.08, 0.1);
  }

  tick(): void {
    this.tone(880, 0.04, 'square', 0.05);
  }

  /** Langkah kaki kecil (sangat pelan). */
  step(): void {
    this.tone(120 + Math.random() * 30, 0.035, 'triangle', 0.045, 0, 70);
  }

  pop(): void {
    this.tone(300, 0.09, 'sine', 0.16, 0, 700);
  }

  shoot(kind: 'pop' | 'boom' | 'fizz' = 'pop'): void {
    if (kind === 'fizz') {
      this.noise(0.22, 0.16, 3200);
      this.tone(980, 0.18, 'sawtooth', 0.08, 0, 380);
    } else if (kind === 'boom') {
      this.tone(160, 0.32, 'square', 0.2, 0, 52);
      this.noise(0.34, 0.3, 1100);
    } else {
      this.tone(210, 0.16, 'triangle', 0.22, 0, 70);
      this.noise(0.16, 0.2, 1500);
    }
  }

  explode(size = 1): void {
    const s = Math.max(0.5, Math.min(1.8, size));
    this.noise(0.5 * s, 0.42, 700 * s);
    this.tone(120 / s, 0.42 * s, 'sine', 0.36, 0, 36);
    this.tone(70 / s, 0.5 * s, 'triangle', 0.28, 0.02, 28);
  }

  hit(): void {
    this.tone(260, 0.12, 'square', 0.14, 0, 90);
    this.noise(0.1, 0.18, 2000);
  }

  ko(): void {
    this.tone(520, 0.16, 'triangle', 0.18, 0, 320);
    this.tone(320, 0.2, 'triangle', 0.16, 0.14, 120);
    this.noise(0.3, 0.18, 500, 0.05);
  }

  coin(): void {
    this.tone(988, 0.08, 'square', 0.09);
    this.tone(1319, 0.14, 'square', 0.09, 0.07);
  }

  buy(): void {
    this.tone(660, 0.08, 'triangle', 0.14);
    this.tone(880, 0.09, 'triangle', 0.14, 0.07);
    this.tone(1320, 0.16, 'triangle', 0.14, 0.14);
  }

  levelUp(): void {
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.16, i * 0.09));
  }

  win(): void {
    const notes = [523, 659, 784, 1047, 784, 1047, 1319];
    notes.forEach((f, i) => {
      this.tone(f, 0.22, 'triangle', 0.18, i * 0.12);
      this.tone(f / 2, 0.22, 'sine', 0.1, i * 0.12);
    });
  }

  lose(): void {
    const notes = [392, 349, 311, 262];
    notes.forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.16, i * 0.18, f * 0.96));
  }

  /** Musik latar ceria sederhana (pentatonik) dengan loop scheduler. */
  startMusic(): void {
    if (this.musicOn) return;
    this.musicOn = true;
    const melody = [523, 659, 784, 659, 587, 659, 784, 880, 784, 659, 587, 523, 440, 523, 587, 659];
    const bass = [131, 131, 147, 147, 165, 165, 147, 147];
    const stepMs = 300;
    const tick = () => {
      if (!this.musicOn || !this.enabled) return;
      const i = this.musicStep % melody.length;
      const f = melody[i]!;
      // mainkan hanya saat ctx aktif
      if (this.ctx && this.ctx.state === 'running' && this.musicGain) {
        this.tone(f, 0.26, 'triangle', 0.11, 0, undefined, this.musicGain);
        if (i % 2 === 0) this.tone(f * 0.5, 0.3, 'sine', 0.08, 0, undefined, this.musicGain);
        if (i % 4 === 0) {
          const b = bass[Math.floor(i / 4) % bass.length]!;
          this.tone(b, 0.5, 'sine', 0.16, 0, undefined, this.musicGain);
        }
      }
      this.musicStep++;
    };
    this.musicTimer = window.setInterval(tick, stepMs);
  }

  stopMusic(): void {
    this.musicOn = false;
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }
}

export const audio = new AudioEngine();
