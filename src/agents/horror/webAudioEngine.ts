import { SAMPLE_FILES, isSample, type SampleId, type SoundId } from './horrorLibrary';
import { NullAudio, type AudioOutput } from './audio';

/**
 * Sound for the game:
 *
 *   drone (synthesized, always on) ──▶ ambient gain ──┐
 *   one-shots: samples + synthesized ─▶ effects gain ──┼──▶ master ──▶ limiter ──▶ speakers
 *
 * Recorded samples (public/assets/dont-blink/audio, made for this project) give the corridor its metal:
 * the latch, an impact, breathing, a scraping wheel. Everything else is synthesized here: wind,
 * whispers, creaking joints, chain clanks, electrical buzz, scuttling, growls, the screech and
 * the scream. The scream is built to be LOUD; the compressor at the end is a hard limiter, so even
 * the scream cannot exceed a fixed peak, on top of the master volume cap in config.
 *
 * Not unit-tested (jsdom has no Web Audio). It is checked by ear: see docs/horror-design.md.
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

/** Drone level at ambient 1. */
const DRONE_NORMAL = 0.18;
/** The recorded samples are mastered quietly (about -38 dB RMS); this brings them level with the mix. */
const SAMPLE_BOOST = 5;
const BASE = `${import.meta.env?.BASE_URL ?? '/'}assets/dont-blink/audio/`;

class WebAudioEngine implements AudioOutput {
  private master: GainNode;
  private ambient: GainNode;
  private effects: GainNode;
  private noise: AudioBuffer;
  private samples = new Map<SampleId, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private droneGain: GainNode | null = null;
  private ambientLevel = 0;
  private shaper: Float32Array<ArrayBuffer>;
  status: 'loading' | 'ready' | 'fallback' = 'loading';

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
    this.effects = ctx.createGain();
    this.effects.gain.value = 1;
    this.effects.connect(this.master);

    // Shared hard-clipping curve for screams and growls.
    this.shaper = new Float32Array(2048);
    for (let i = 0; i < this.shaper.length; i++) { const x = (i / 1024) - 1; this.shaper[i] = Math.tanh(x * 9); }
    this.startDrone();
  }

  preload(): Promise<void> {
    this.loading ??= (async () => {
      try {
        const load = async (file: string) => {
          const res = await fetch(BASE + file);
          if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
          return this.ctx.decodeAudioData(await res.arrayBuffer());
        };
        const ids = Object.keys(SAMPLE_FILES) as SampleId[];
        const buffers = await Promise.all(ids.map((id) => load(SAMPLE_FILES[id])));
        ids.forEach((id, i) => this.samples.set(id, buffers[i]!));
        this.status = 'ready';
      } catch {
        this.status = 'fallback'; // synthesized sounds still play; sample cues are skipped
      }
      this.setAmbient(this.ambientLevel);
    })();
    return this.loading;
  }

  unlock(): void {
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMaster(volume: number): void {
    this.master.gain.setTargetAtTime(Math.max(0, volume), this.ctx.currentTime, 0.05);
  }

  setAmbient(level: number): void {
    this.ambientLevel = Math.max(0, level);
    this.ambient.gain.setTargetAtTime(this.ambientLevel * DRONE_NORMAL, this.ctx.currentTime, 0.4);
  }

  play(sound: SoundId, gain: number, durationMs: number): () => void {
    const t = this.ctx.currentTime;
    const dur = durationMs / 1000;
    const out = this.ctx.createGain();
    out.gain.value = 0;
    out.connect(this.effects);
    const sources: AudioScheduledSourceNode[] = [];
    const add = <T extends AudioScheduledSourceNode>(s: T): T => { sources.push(s); return s; };

    if (isSample(sound)) {
      const buf = this.samples.get(sound);
      if (!buf) return () => {}; // samples not loaded: skip rather than play something wrong
      const src = add(this.ctx.createBufferSource());
      src.buffer = buf;
      src.connect(out);
      out.gain.setValueAtTime(gain * SAMPLE_BOOST, t);
    } else switch (sound) {
      case 'whisper': this.whisper(out, add, t, dur, gain); break;
      case 'voice': this.voice(out, add, t, dur, gain); break;
      case 'flatline': this.flatline(out, add, t, dur, gain); break;
      case 'wind': this.wind(out, add, t, dur, gain); break;
      case 'scream': this.scream(out, add, t, dur, gain, false); break;
      case 'screech': this.scream(out, add, t, dur, gain, true); break;
      case 'creak': this.creak(out, add, t, dur, gain); break;
      case 'clank': this.clank(out, add, t, dur, gain); break;
      case 'scuttle': this.scuttle(out, add, t, dur, gain); break;
      case 'growl': this.growl(out, add, t, dur, gain); break;
      case 'buzz': this.buzz(out, add, t, dur, gain); break;
      case 'footsteps': this.footsteps(out, add, t, dur, gain); break;
      case 'riser': this.riser(out, add, t, dur, gain); break;
      case 'static': this.staticBurst(out, add, t, dur, gain); break;
      case 'tape': this.tape(out, add, t, dur, gain); break;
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

  /** The bed under everything: a low, slowly beating drone. Its gain is the ambient level. */
  private startDrone(): void {
    if (this.droneGain) return;
    this.droneGain = this.ctx.createGain();
    this.droneGain.connect(this.ambient);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 220;
    lp.connect(this.droneGain);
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






  private flatline(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const o = add(this.osc('sine', 1000));
    o.connect(out);
    this.env(out.gain, t, dur, gain, 0.01, 0.4);
  }

  // ---- new horror sounds ---------------------------------------------------------
  private distort(): WaveShaperNode {
    const w = this.ctx.createWaveShaper();
    w.curve = this.shaper;
    w.oversample = '4x';
    return w;
  }

  /** Wind through the corridor: two noise bands that wander, gusting, drifting between the ears. */
  private wind(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const pan = this.ctx.createStereoPanner();
    pan.pan.setValueAtTime(-0.6, t);
    pan.pan.linearRampToValueAtTime(0.6, t + dur);
    pan.connect(out);
    [[380, 1.2, 0.7], [1600, 9, 0.35]].forEach(([f, q, g]) => {
      const n = add(this.noiseSource());
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = q!;
      for (let k = 0; k <= dur; k += 0.4) bp.frequency.setTargetAtTime(f! * (0.6 + Math.random() * 0.9), t + k, 0.3); // howl wanders
      const gg = this.ctx.createGain();
      for (let k = 0; k <= dur; k += 0.5) gg.gain.setTargetAtTime(g! * (0.35 + Math.random() * 0.65), t + k, 0.25); // gusts
      n.connect(bp).connect(gg).connect(pan);
    });
    this.env(out.gain, t, dur, gain, 0.8, 1.2);
  }

  /**
   * The scream: three distorted saw voices through vocal formants, a rising-then-falling contour with
   * wide vibrato, ring-modulated for something not human, plus a rasp of noise and a sub hit.
   * The screech is the short, high version used for the face at the bars.
   */
  private scream(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number, short: boolean) {
    const base = short ? 760 : 480;
    const mix = this.ctx.createGain();
    mix.gain.value = 0.5;
    const ring = this.ctx.createGain();
    ring.gain.value = 0;
    const ringOsc = add(this.osc('sine', short ? 93 : 67));
    ringOsc.connect(ring.gain);
    const dist = this.distort();
    mix.connect(dist).connect(ring);
    const formants = this.ctx.createGain();
    formants.gain.value = 0.9;
    [900, 1500, 2900].forEach((f, i) => {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = f;
      bp.Q.value = 3;
      const g = this.ctx.createGain();
      g.gain.value = [1, 0.8, 0.55][i]!;
      ring.connect(bp).connect(g).connect(formants);
    });
    // a bit of the raw distorted signal on top keeps it harsh
    const raw = this.ctx.createGain();
    raw.gain.value = 0.25;
    ring.connect(raw).connect(out);
    formants.connect(out);
    [1, 1.19, 1.5].forEach((ratio) => {
      const o = add(this.osc('sawtooth', base * ratio));
      const p = o.frequency;
      p.setValueAtTime(base * ratio * 0.7, t);
      p.exponentialRampToValueAtTime(base * ratio * 1.9, t + 0.12);           // the shriek
      p.exponentialRampToValueAtTime(base * ratio * 0.55, t + dur);            // falling, dying
      const vib = add(this.osc('sine', 7 + Math.random() * 3));
      const depth = this.ctx.createGain();
      depth.gain.value = base * ratio * 0.06;
      vib.connect(depth).connect(p);
      o.connect(mix);
    });
    const rasp = add(this.noiseSource());
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1800;
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.6, t);
    rg.gain.exponentialRampToValueAtTime(0.05, t + dur);
    rasp.connect(hp).connect(rg).connect(out);
    if (!short) {
      const sub = add(this.osc('sine', 70));
      sub.frequency.setValueAtTime(90, t);
      sub.frequency.exponentialRampToValueAtTime(30, t + 0.6);
      const sg = this.ctx.createGain();
      sg.gain.setValueAtTime(1.2, t);
      sg.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
      sub.connect(sg).connect(out);
    }
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(gain * 1.4, t + 0.015);                  // instant attack
    out.gain.setValueAtTime(gain * 1.4, t + dur * 0.55);
    out.gain.exponentialRampToValueAtTime(0.001, t + dur);
  }

  /** Creaking (the unfolding thing's joints): stick-slip, a low buzz whose pitch jumps irregularly, through a resonant filter. */
  private creak(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const o = add(this.osc('sawtooth', 60));
    let k = 0;
    while (k < dur) {
      o.frequency.setValueAtTime(35 + Math.random() * 70, t + k);
      k += 0.025 + Math.random() * 0.07;
    }
    const res = this.ctx.createBiquadFilter();
    res.type = 'bandpass';
    res.Q.value = 14;
    res.frequency.setValueAtTime(700, t);
    res.frequency.linearRampToValueAtTime(1300, t + dur);
    const am = this.ctx.createGain();
    for (let j = 0; j < dur; j += 0.06) am.gain.setValueAtTime(Math.random() < 0.8 ? 0.4 + Math.random() * 0.6 : 0.05, t + j);
    o.connect(res).connect(am).connect(out);
    const body = this.ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 300;
    o.connect(body).connect(am);
    this.env(out.gain, t, dur, gain * 0.32, 0.05, 0.3);
  }

  /** Iron and chain: a few inharmonic metallic strikes with fast decay. */
  private clank(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const hits = [0, 0.11 + Math.random() * 0.05, 0.27 + Math.random() * 0.08, 0.5 + Math.random() * 0.2];
    hits.filter((h) => h < dur).forEach((h, n) => {
      const strength = n === 0 ? 1 : 0.55 / n;
      [1, 2.76, 5.4, 8.93].forEach((r, i) => {
        const o = add(this.osc(i === 0 ? 'triangle' : 'sine', 210 * r * (0.97 + Math.random() * 0.06)));
        const g = this.ctx.createGain();
        g.gain.value = 0; // silent until its strike (a GainNode starts at 1 otherwise)
        g.gain.setValueAtTime(0, t + h);
        g.gain.linearRampToValueAtTime(strength * [0.5, 0.33, 0.2, 0.12][i]!, t + h + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0005, t + h + 0.5 / (i + 1));
        o.connect(g).connect(out);
      });
    });
    out.gain.setValueAtTime(gain, t);
  }

  /** Scuttling: clicks of claws on concrete, getting faster, over a low rumble. */
  private scuttle(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const n = add(this.noiseSource());
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 2;
    const clicks = this.ctx.createGain();
    clicks.gain.value = 0;
    let k = 0, gap = 0.09;
    while (k < dur) {
      clicks.gain.setValueAtTime(0.9, t + k);
      clicks.gain.setValueAtTime(0, t + k + 0.012);
      k += gap * (0.6 + Math.random() * 0.8);
      gap = Math.max(0.03, gap * 0.93); // it speeds up as it comes closer
    }
    const pan = this.ctx.createStereoPanner();
    pan.pan.setValueAtTime(-0.3, t);
    pan.pan.linearRampToValueAtTime(0, t + dur);
    n.connect(bp).connect(clicks).connect(pan).connect(out);
    const rumble = add(this.osc('sawtooth', 48));
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 180;
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.2, t);
    rg.gain.linearRampToValueAtTime(0.7, t + dur);
    rumble.connect(lp).connect(rg).connect(out);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(gain * 0.45, t + dur * 0.9); // louder as it gets closer
  }

  /** A low, wet growl from the dark, slowly rising. */
  private growl(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const o = add(this.osc('sawtooth', 58));
    o.frequency.setValueAtTime(52, t);
    o.frequency.linearRampToValueAtTime(74, t + dur);
    const rough = add(this.osc('square', 27));
    const ra = this.ctx.createGain();
    ra.gain.value = 0.5;
    const am = this.ctx.createGain();
    am.gain.value = 0.5;
    rough.connect(ra).connect(am.gain);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    o.connect(this.distort()).connect(am).connect(lp).connect(out);
    const n = add(this.noiseSource());
    const nb = this.ctx.createBiquadFilter();
    nb.type = 'bandpass';
    nb.frequency.value = 300;
    nb.Q.value = 1.5;
    const ng = this.ctx.createGain();
    ng.gain.value = 0.25;
    n.connect(nb).connect(ng).connect(am);
    this.env(out.gain, t, dur, gain * 0.1, dur * 0.6, 0.2);
  }

  /** Failing lights: mains hum with crackle and sudden zaps. */
  private buzz(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const hum = add(this.osc('square', 100));
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const hg = this.ctx.createGain();
    for (let k = 0; k < dur; k += 0.05) hg.gain.setValueAtTime(Math.random() < 0.15 ? 0 : 0.05 + Math.random() * 0.04, t + k);
    hum.connect(lp).connect(hg).connect(out);
    const n = add(this.noiseSource());
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const zap = this.ctx.createGain();
    zap.gain.value = 0;
    for (const z of [0.6, 1.15, 2.1, Math.random() * dur, Math.random() * dur]) {
      if (z >= dur) continue;
      zap.gain.setValueAtTime(0.35, t + z);
      zap.gain.exponentialRampToValueAtTime(0.01, t + z + 0.12);
    }
    n.connect(hp).connect(zap).connect(out);
    this.env(out.gain, t, dur, gain, 0.02, 0.2);
  }

  /** Slow, heavy steps on concrete somewhere down the corridor: each one closer, then they stop. */
  private footsteps(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const pan = this.ctx.createStereoPanner();
    pan.pan.setValueAtTime(0.5, t);
    pan.pan.linearRampToValueAtTime(-0.1, t + dur);
    pan.connect(out);
    const steps = Math.max(3, Math.floor((dur - 0.8) / 0.62));
    for (let i = 0; i < steps; i++) {
      const at = t + 0.15 + i * 0.62 + (Math.random() - 0.5) * 0.06;
      const level = 0.25 + 0.75 * (i / Math.max(1, steps - 1)); // closer each step
      const thud = this.osc('sine', 85); // started and stopped on its own beat, not with the rest
      thud.frequency.setValueAtTime(110, at);
      thud.frequency.exponentialRampToValueAtTime(45, at + 0.14);
      const tg = this.ctx.createGain();
      tg.gain.value = 0;
      tg.gain.setValueAtTime(0, at);
      tg.gain.linearRampToValueAtTime(level, at + 0.008);
      tg.gain.exponentialRampToValueAtTime(0.001, at + 0.22);
      thud.connect(tg).connect(pan);
      thud.start(at); thud.stop(at + 0.25);
      const grit = add(this.noiseSource());
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1800; bp.Q.value = 0.8;
      const gg = this.ctx.createGain();
      gg.gain.value = 0;
      gg.gain.setValueAtTime(0, at);
      gg.gain.linearRampToValueAtTime(level * 0.35, at + 0.005);
      gg.gain.exponentialRampToValueAtTime(0.001, at + 0.09);
      grit.connect(bp).connect(gg).connect(pan);
    }
    this.env(out.gain, t, dur, gain, 0.02, 0.3);
  }

  /** A rising cluster: everything says something is about to happen. Ends abruptly. */
  private riser(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    [0, 0.07, 0.13, 0.31].forEach((detune) => {
      const o = add(this.osc('sawtooth', 110));
      o.frequency.setValueAtTime(110 * (1 + detune), t);
      o.frequency.exponentialRampToValueAtTime(880 * (1 + detune), t + dur);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(300, t);
      lp.frequency.exponentialRampToValueAtTime(6000, t + dur);
      const g = this.ctx.createGain();
      g.gain.value = 0.12;
      o.connect(lp).connect(g).connect(out);
    });
    const n = add(this.noiseSource());
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(400, t);
    hp.frequency.exponentialRampToValueAtTime(5000, t + dur);
    const ng = this.ctx.createGain();
    ng.gain.value = 0.18;
    n.connect(hp).connect(ng).connect(out);
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(gain, t + dur * 0.97);
    out.gain.setValueAtTime(gain, t + dur * 0.97);
    out.gain.linearRampToValueAtTime(0, t + dur); // cut, not a fade
  }

  /** A burst of tape static: the feed tearing. */
  private staticBurst(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const n = add(this.noiseSource());
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.4;
    const chop = this.ctx.createGain();
    for (let k = 0; k < dur; k += 0.02) chop.gain.setValueAtTime(Math.random() < 0.25 ? 0.15 : 1, t + k);
    n.connect(bp).connect(chop).connect(out);
    this.env(out.gain, t, dur, gain, 0.005, 0.03);
  }

  /** Camcorder tape hum: mains hum, motor whine and hiss, for the other camera. */
  private tape(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    const hum = add(this.osc('sine', 60));
    const hg = this.ctx.createGain(); hg.gain.value = 0.5;
    hum.connect(hg).connect(out);
    const whine = add(this.osc('sine', 3150));
    whine.frequency.setValueAtTime(3150, t);
    for (let k = 0; k < dur; k += 0.3) whine.frequency.setTargetAtTime(3100 + Math.random() * 120, t + k, 0.2); // wow and flutter
    const wg = this.ctx.createGain(); wg.gain.value = 0.04;
    whine.connect(wg).connect(out);
    const n = add(this.noiseSource());
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 4000;
    const ng = this.ctx.createGain(); ng.gain.value = 0.25;
    n.connect(hp).connect(ng).connect(out);
    this.env(out.gain, t, dur, gain, 0.05, 0.1);
  }
}
