function makeExhaustDistortionCurve(amount: number): Float32Array<ArrayBuffer> {
  const samples = 256;
  const buffer = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(buffer);
  const k = amount;
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
  }
  return curve;
}

export class EngineAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // BMW S58 3.0L Twin-Turbo Inline-6 harmonic bank
  private oscFund: OscillatorNode | null = null; // 0.5x chest rumble
  private oscPrimary: OscillatorNode | null = null; // 1.0x firing order (3x crank freq for I6)
  private oscSilk: OscillatorNode | null = null; // 1.5x signature inline-6 metallic zing
  private oscUpper: OscillatorNode | null = null; // 2.0x upper exhaust bark
  private engineShaper: WaveShaperNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Twin-turbo spool whistle
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;

  // Aerodynamic wind & road noise
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;

  // Drift tire screech
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;

  private enabled = false;
  private shiftCutUntil = 0;
  private pitchMult = 1.0;

  setVehiclePitch(mult: number): void {
    this.pitchMult = Math.max(0.55, Math.min(1.65, mult));
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  toggle(): boolean {
    if (this.enabled) {
      this.enabled = false;
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      }
      return false;
    }

    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return false;
      this.ctx = new AudioCtor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.ctx.destination);

      // Shared filtered pink-ish noise buffer (used by wind, tire screech, exhaust pops, crash)
      const bufSize = this.ctx.sampleRate * 2;
      this.noiseBuffer = this.ctx.createBuffer(1, bufSize, this.ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.08 * white) / 1.08;
        lastOut = data[i];
        data[i] *= 2.8;
      }

      // Engine harmonic bank -> subtle exhaust rasp waveshaper -> dynamic lowpass -> gain
      this.engineShaper = this.ctx.createWaveShaper();
      this.engineShaper.curve = makeExhaustDistortionCurve(14);
      this.engineShaper.oversample = '2x';

      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 420;
      this.engineFilter.Q.value = 2.1;

      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0.2;

      this.oscFund = this.ctx.createOscillator();
      this.oscFund.type = 'triangle';
      this.oscFund.frequency.value = 32;
      const gFund = this.ctx.createGain();
      gFund.gain.value = 0.42;

      this.oscPrimary = this.ctx.createOscillator();
      this.oscPrimary.type = 'sawtooth';
      this.oscPrimary.frequency.value = 64;
      const gPri = this.ctx.createGain();
      gPri.gain.value = 0.45;

      this.oscSilk = this.ctx.createOscillator();
      this.oscSilk.type = 'sawtooth';
      this.oscSilk.frequency.value = 96;
      const gSilk = this.ctx.createGain();
      gSilk.gain.value = 0.22;

      this.oscUpper = this.ctx.createOscillator();
      this.oscUpper.type = 'triangle';
      this.oscUpper.frequency.value = 128;
      const gUpper = this.ctx.createGain();
      gUpper.gain.value = 0.16;

      this.oscFund.connect(gFund);
      this.oscPrimary.connect(gPri);
      this.oscSilk.connect(gSilk);
      this.oscUpper.connect(gUpper);
      gFund.connect(this.engineShaper);
      gPri.connect(this.engineShaper);
      gSilk.connect(this.engineShaper);
      gUpper.connect(this.engineShaper);
      this.engineShaper.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.masterGain);

      this.oscFund.start();
      this.oscPrimary.start();
      this.oscSilk.start();
      this.oscUpper.start();

      // Twin-turbo spool whistle
      this.turboOsc = this.ctx.createOscillator();
      this.turboOsc.type = 'sine';
      this.turboOsc.frequency.value = 2400;
      const turboFilter = this.ctx.createBiquadFilter();
      turboFilter.type = 'bandpass';
      turboFilter.frequency.value = 3200;
      turboFilter.Q.value = 3.0;
      this.turboGain = this.ctx.createGain();
      this.turboGain.gain.value = 0;
      this.turboOsc.connect(turboFilter);
      turboFilter.connect(this.turboGain);
      this.turboGain.connect(this.masterGain);
      this.turboOsc.start();

      // Road & aerodynamic wind noise
      const windSource = this.ctx.createBufferSource();
      windSource.buffer = this.noiseBuffer;
      windSource.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass';
      this.windFilter.frequency.value = 480;
      this.windFilter.Q.value = 0.7;
      this.windGain = this.ctx.createGain();
      this.windGain.gain.value = 0;
      windSource.connect(this.windFilter);
      this.windFilter.connect(this.windGain);
      this.windGain.connect(this.masterGain);
      windSource.start();

      // Tire drift screech (resonant high-mid noise)
      const screechSource = this.ctx.createBufferSource();
      screechSource.buffer = this.noiseBuffer;
      screechSource.loop = true;
      this.screechFilter = this.ctx.createBiquadFilter();
      this.screechFilter.type = 'bandpass';
      this.screechFilter.frequency.value = 1480;
      this.screechFilter.Q.value = 4.6;
      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;
      screechSource.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.masterGain);
      screechSource.start();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.enabled = true;
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.32, this.ctx.currentTime, 0.1);
    }
    return true;
  }

  update(
    rpm: number,
    throttle: number,
    speedKmh: number,
    driftSlip: number,
    turboPsi: number,
    paused: boolean,
  ): void {
    if (
      !this.ctx ||
      !this.enabled ||
      !this.oscFund ||
      !this.oscPrimary ||
      !this.oscSilk ||
      !this.oscUpper ||
      !this.engineFilter ||
      !this.engineGain ||
      !this.turboOsc ||
      !this.turboGain ||
      !this.windFilter ||
      !this.windGain ||
      !this.screechFilter ||
      !this.screechGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const clampedRpm = Math.max(920, Math.min(7800, rpm));
    // BMW inline-6 fires 3 times per crankshaft revolution
    const crankHz = clampedRpm / 60;
    const fireHz = crankHz * 2.1 * this.pitchMult; // Distinct voice per car (I6 / flat-6 / V10 / 4x4 V8)

    this.oscFund.frequency.setTargetAtTime(fireHz * 0.5, now, 0.04);
    this.oscPrimary.frequency.setTargetAtTime(fireHz, now, 0.04);
    this.oscSilk.frequency.setTargetAtTime(fireHz * 1.5, now, 0.04);
    this.oscUpper.frequency.setTargetAtTime(fireHz * 2.004, now, 0.04);

    // Exhaust valve opens dynamically above 3800 rpm or heavy throttle
    const valveOpen = throttle * 0.65 + Math.max(0, (clampedRpm - 2600) / 5200) * 0.55;
    const cutoff = 260 + valveOpen * 1350;
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.05);

    // Brief ignition-cut dip during M Steptronic upshift
    const shifting = now < this.shiftCutUntil;
    const targetGain = paused ? 0.03 : shifting ? 0.06 : 0.13 + throttle * 0.18 + (clampedRpm / 7800) * 0.06;
    this.engineGain.gain.setTargetAtTime(targetGain, now, shifting ? 0.015 : 0.06);

    // Twin-turbo spool whistle
    const boostNorm = Math.max(0, Math.min(1, turboPsi / 21));
    this.turboOsc.frequency.setTargetAtTime(1900 + boostNorm * 3100, now, 0.08);
    this.turboGain.gain.setTargetAtTime(paused ? 0 : boostNorm * 0.045, now, 0.09);

    // Road & aerodynamic wind rush
    const speedFactor = Math.min(1, speedKmh / 240);
    this.windFilter.frequency.setTargetAtTime(300 + speedFactor * 960, now, 0.08);
    this.windGain.gain.setTargetAtTime(paused ? 0 : speedFactor * 0.14, now, 0.1);

    // Tire drift screech scales sharply above 0.25 slip
    const screechAmt = paused ? 0 : Math.max(0, Math.min(1, (driftSlip - 0.22) * 1.45)) * Math.min(1, speedKmh / 28);
    this.screechFilter.frequency.setTargetAtTime(1320 + screechAmt * 520, now, 0.05);
    this.screechGain.gain.setTargetAtTime(screechAmt * 0.24, now, 0.04);
  }

  triggerShift(): void {
    if (!this.ctx || !this.enabled || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.shiftCutUntil = now + 0.085;
    // Short BMW DCT/Steptronic "brap" bark on upshift
    const pop = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    pop.type = 'sawtooth';
    pop.frequency.setValueAtTime(135, now);
    pop.frequency.exponentialRampToValueAtTime(52, now + 0.09);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    pop.connect(g);
    g.connect(this.masterGain);
    pop.start(now);
    pop.stop(now + 0.11);
  }

  triggerPop(): void {
    if (!this.ctx || !this.enabled || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // 2–3 quick exhaust crackle pops on throttle lift-off
    const pops = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < pops; i++) {
      const start = now + i * (0.065 + Math.random() * 0.055);
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(340 + Math.random() * 260, start);
      filt.Q.value = 1.6;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.28 + Math.random() * 0.18, start);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.075);
      src.connect(filt);
      filt.connect(g);
      g.connect(this.masterGain);
      src.start(start);
      src.stop(start + 0.085);
    }
  }

  triggerCrash(severity: number): void {
    if (!this.ctx || !this.enabled || !this.noiseBuffer || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const amp = Math.max(0.25, Math.min(1, severity));

    // Metallic crunch noise burst
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(1800 + amp * 1200, now);
    filt.frequency.exponentialRampToValueAtTime(190, now + 0.36);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.85 * amp, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.45);

    // Low body chassis thud
    const thud = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(98, now);
    thud.frequency.exponentialRampToValueAtTime(28, now + 0.22);
    tg.gain.setValueAtTime(0.75 * amp, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    thud.connect(tg);
    tg.connect(this.masterGain);
    thud.start(now);
    thud.stop(now + 0.28);
  }

  triggerHorn(): void {
    if (!this.ctx || !this.enabled || !this.masterGain) return;
    const now = this.ctx.currentTime;
    for (const freq of [412, 518]) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const f = this.ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      f.type = 'lowpass';
      f.frequency.setValueAtTime(1600, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.02);
      g.gain.setValueAtTime(0.16, now + 0.24);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
      osc.connect(f);
      f.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.36);
    }
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
