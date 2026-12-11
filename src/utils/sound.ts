class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    gainVal: number,
    delay = 0
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);

    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playMove() {
    this.playTone(210, 110, 0.08, 'triangle', 0.16);
  }

  playCapture() {
    this.playTone(290, 90, 0.12, 'sawtooth', 0.14);
    this.playTone(140, 70, 0.1, 'triangle', 0.16, 0.015);
  }

  playCheck() {
    this.playTone(540, 440, 0.16, 'sine', 0.14);
    this.playTone(720, 580, 0.18, 'triangle', 0.1, 0.06);
  }

  playMobilize() {
    this.playTone(340, 460, 0.09, 'triangle', 0.12);
    this.playTone(460, 620, 0.11, 'triangle', 0.12, 0.08);
  }

  playGameOver(win: boolean) {
    if (win) {
      this.playTone(392, 392, 0.16, 'triangle', 0.12, 0);
      this.playTone(493.88, 493.88, 0.16, 'triangle', 0.12, 0.1);
      this.playTone(587.33, 587.33, 0.3, 'triangle', 0.14, 0.2);
    } else {
      this.playTone(330, 311, 0.2, 'triangle', 0.12, 0);
      this.playTone(261.63, 240, 0.3, 'triangle', 0.12, 0.14);
    }
  }
}

export const soundEngine = new SoundEngine();
