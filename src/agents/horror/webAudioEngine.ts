import type { SoundId } from './horrorLibrary';
import { NullAudio, type AudioOutput } from './audio';

/**
 * Every sound in the game is synthesized here from oscillators and noise, so there are no audio
 * files to license or load. A compressor at the end of the chain acts as a limiter: even the
 * jumpscare cannot exceed a fixed peak, on top of the master volume cap in config.
 *
 * Not unit-tested (jsdom has no Web Audio). It is checked by ear: see docs/horror-agent.md.
 */
export function createAudio(): AudioOutput {
  const Ctor: typeof AudioContext | undefined =
    typeof window !== 'undefined'
      ? (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
      : undefined;
  if (!Ctor) return new NullAudio();
  try {
    return new WebAudioEngine(new Ctor());
  } catch {
    return new NullAudio();
  }
}

const AMBIENT_NORMAL = 0.18;

class WebAudioEngine implements AudioOutput {
  private master: GainNode;
  private ambient: GainNode;
  private noise: AudioBuffer;

  constructor(private ctx: AudioContext) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(limiter);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.ambient = ctx.createGain();
    this.ambient.gain.value = 0;
    this.ambient.connect(this.master);
    this.startDrone();
  }

  unlock(): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMaster(volume: number): void {
    this.master.gain.setTargetAtTime(Math.max(0, volume), this.ctx.currentTime, 0.05);
  }

  setAmbient(level: number): void {
    this.ambient.gain.setTargetAtTime(Math.max(0, level) * AMBIENT_NORMAL, this.ctx.currentTime, 0.4);
  }

  play(sound: SoundId, gain: number, durationMs: number): () => void {
    const t = this.ctx.currentTime;
    const dur = durationMs / 1000;
    const out = this.ctx.createGain();
    out.gain.value = 0;
    out.connect(this.master);
    const sources: AudioScheduledSourceNode[] = [];
    const add = <T extends AudioScheduledSourceNode>(s: T): T => { sources.push(s); return s; };

    switch (sound) {
      case 'whisper': this.whisper(out, add, t, dur, gain); break;
      case 'static': this.staticNoise(out, add, t, dur, gain); break;
      case 'voice': this.voice(out, add, t, dur, gain); break;
      case 'stinger': this.stinger(out, add, t, dur, gain); break;
      case 'thump': this.thump(out, add, t, dur, gain); break;
      case 'alarm': this.alarm(out, add, t, dur, gain); break;
      case 'error_beep': this.errorBeep(out, add, t, dur, gain); break;
      case 'flatline': this.flatline(out, add, t, dur, gain); break;
    }
    sources.forEach((s) => s.start(t));
    sources.forEach((s) => s.stop(t + dur + 0.1));

    let stopped = false;
    const stop = () => {
      if (stopped) return;
      stopped = true;
      const now = this.ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setTargetAtTime(0, now, 0.02);
      sources.forEach((s) => { try { s.stop(now + 0.1); } catch { /* already stopped */ } });
      setTimeout(() => out.disconnect(), 300);
    };
    sources[0]?.addEventListener('ended', () => { if (!stopped) { stopped = true; out.disconnect(); } });
    return stop;
  }

  // ---- building blocks -------------------------------------------------------
  private noiseSource(): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    return s;
  }

  private osc(type: OscillatorType, freq: number): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    return o;
  }

  /** Attack-hold-release envelope on a gain param. */
  private env(p: AudioParam, t: number, dur: number, peak: number, attack = 0.05, release = 0.3): void {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(peak, t + Math.min(attack, dur / 2));
    p.setValueAtTime(peak, t + Math.max(attack, dur - release));
    p.linearRampToValueAtTime(0, t + dur);
  }

  /** Low, slowly beating drone under the whole run. Always running; its gain is the ambient level. */
  private startDrone(): void {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 220;
    lp.connect(this.ambient);
    [41.2, 41.7, 61.8].forEach((f, i) => {
      const o = this.osc(i === 2 ? 'triangle' : 'sawtooth', f);
      const g = this.ctx.createGain();
      g.gain.value = i === 2 ? 0.25 : 0.4;
      o.connect(g).connect(lp);
      o.start();
    });
    const n = this.noiseSource();
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 140;
    bp.Q.value = 0.7;
    const ng = this.ctx.createGain();
    ng.gain.value = 0.3;
    n.connect(bp).connect(ng).connect(lp);
    n.start();
  }

  // ---- sounds ------------------------------------------------------------------
  private whisper(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const n = add(this.noiseSource());
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 4;
    bp.frequency.setValueAtTime(2400, t);
    for (let k = 0.15; k < dur; k += 0.22) bp.frequency.setValueAtTime(1800 + Math.random() * 2200, t + k);
    // Syllable-like amplitude: a 5 Hz tremolo.
    const syl = this.ctx.createGain();
    syl.gain.value = 0.5;
    const lfo = add(this.osc('sine', 5.3));
    const lfoAmt = this.ctx.createGain();
    lfoAmt.gain.value = 0.5;
    lfo.connect(lfoAmt).connect(syl.gain);
    // The voice moves from one ear to the other.
    const pan = this.ctx.createStereoPanner();
    pan.pan.setValueAtTime(-0.9, t);
    pan.pan.linearRampToValueAtTime(0.9, t + dur);
    n.connect(bp).connect(syl).connect(pan).connect(out);
    this.env(out.gain, t, dur, gain, 0.4, 0.8);
  }

  private staticNoise(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const n = add(this.noiseSource());
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 900;
    const crackle = this.ctx.createGain();
    for (let k = 0; k < dur; k += 0.05) crackle.gain.setValueAtTime(0.5 + Math.random() * 0.5, t + k);
    n.connect(hp).connect(crackle).connect(out);
    this.env(out.gain, t, dur, gain, 0.02, 0.15);
  }

  private voice(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const src = add(this.osc('sawtooth', 120));
    src.frequency.setValueAtTime(120, t);
    src.frequency.exponentialRampToValueAtTime(55, t + dur);
    const vib = add(this.osc('sine', 6));
    const vibAmt = this.ctx.createGain();
    vibAmt.gain.value = 8;
    vib.connect(vibAmt).connect(src.frequency);
    const shaper = this.ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const x = (i / 512) - 1; curve[i] = Math.tanh(x * 6); }
    shaper.curve = curve;
    const mix = this.ctx.createGain();
    mix.gain.value = 0.5;
    src.connect(shaper);
    [650, 1100, 2400].forEach((f) => {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = 6;
      shaper.connect(bp).connect(mix);
    });
    // Mouth-like opening and closing.
    const mouth = this.ctx.createGain();
    for (let k = 0; k < dur; k += 0.18) mouth.gain.setValueAtTime(Math.random() < 0.7 ? 1 : 0.15, t + k);
    mix.connect(mouth).connect(out);
    this.env(out.gain, t, dur, gain, 0.1, 0.5);
  }

  private stinger(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    // Dissonant cluster + noise burst + a falling sub-bass hit, all with a fast attack.
    [233, 247, 311, 466, 494].forEach((f) => {
      const o = add(this.osc('sawtooth', f));
      o.frequency.setValueAtTime(f, t);
      o.frequency.exponentialRampToValueAtTime(f * 0.8, t + dur);
      const g = this.ctx.createGain();
      g.gain.value = 0.18;
      o.connect(g).connect(out);
    });
    const n = add(this.noiseSource());
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.6, t);
    ng.gain.exponentialRampToValueAtTime(0.01, t + 0.5);
    n.connect(ng).connect(out);
    this.thumpInto(out, add, t, 0.9);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(gain, t + 0.01);
    out.gain.exponentialRampToValueAtTime(0.001, t + dur);
  }

  private thump(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    this.thumpInto(out, add, t, dur);
    out.gain.setValueAtTime(gain, t);
  }

  private thumpInto(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number) {
    const o = add(this.osc('sine', 90));
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(32, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(out);
  }

  private alarm(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const o = add(this.osc('square', 660));
    for (let k = 0, hi = true; k < dur; k += 0.4, hi = !hi) o.frequency.setValueAtTime(hi ? 660 : 520, t + k);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    o.connect(lp).connect(out);
    this.env(out.gain, t, dur, gain, 0.02, 0.2);
  }

  private errorBeep(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const o = add(this.osc('square', 880));
    o.frequency.setValueAtTime(880, t);
    o.frequency.setValueAtTime(440, t + dur / 2);
    o.connect(out);
    this.env(out.gain, t, dur, gain * 0.6, 0.005, 0.05);
  }

  private flatline(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const o = add(this.osc('sine', 1000));
    o.connect(out);
    this.env(out.gain, t, dur, gain, 0.01, 0.4);
  }
}
