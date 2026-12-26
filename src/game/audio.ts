class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  public unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public setMuted(m: boolean): void {
    this.muted = m;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private tone(
    type: OscillatorType,
    freqStart: number,
    freqEnd: number,
    duration: number,
    volume: number,
    delay = 0
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(30, freqStart), now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playAttack(): void {
    this.tone('triangle', 680, 210, 0.14, 0.12);
    this.tone('sine', 1020, 420, 0.09, 0.06);
  }

  public playBurst(): void {
    this.tone('sawtooth', 190, 58, 0.38, 0.14);
    this.tone('sine', 520, 960, 0.22, 0.09);
  }

  public playNova(): void {
    this.tone('sine', 240, 880, 0.26, 0.12);
    this.tone('sawtooth', 140, 42, 0.65, 0.16, 0.12);
    this.tone('triangle', 760, 190, 0.55, 0.11, 0.12);
  }

  public playJump(isDouble: boolean): void {
    if (isDouble) {
      this.tone('sine', 420, 790, 0.15, 0.09);
    } else {
      this.tone('sine', 240, 460, 0.12, 0.08);
    }
  }

  public playDash(): void {
    this.tone('triangle', 520, 1280, 0.13, 0.08);
    this.tone('sine', 300, 150, 0.16, 0.05);
  }

  public playCrystal(gold = false): void {
    const notes = gold ? [587, 740, 880, 1175] : [523, 659, 784];
    notes.forEach((n, idx) => {
      this.tone('sine', n, n * 1.04, 0.2, 0.09, idx * 0.055);
    });
  }

  public playHit(): void {
    this.tone('square', 220, 95, 0.08, 0.06);
  }

  public playKO(): void {
    this.tone('triangle', 440, 660, 0.18, 0.11);
    this.tone('triangle', 660, 880, 0.28, 0.12, 0.11);
  }
}

export const soundEngine = new SoundEngine();
