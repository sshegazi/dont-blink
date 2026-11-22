import { SAMPLE_FILES, isSample, type SampleId, type SoundId } from './horrorLibrary';
import { NullAudio, type AudioOutput } from './audio';

/**
 * Sound for the game. Signal flow (as the glass-encounter brief asks):
 *
 *   room tone (looping sample) ──▶ ambient gain ──┐
 *   one-shot samples + synth   ──▶ effects gain ──┼──▶ master ──▶ limiter ──▶ speakers
 *
 * The glass-room sounds are recorded samples made for this project (public/assets/dont-blink/glass/
 * audio), played at unity gain. Whisper, distorted voice and the flatline are synthesized. If the
 * samples cannot be loaded, a synthesized drone replaces the room tone and sample cues are skipped.
 * The compressor at the end acts as a limiter on top of the master volume cap in config.
 *
 * Not unit-tested (jsdom has no Web Audio). It is checked by ear: see docs/glass-encounter.md.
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

/** Drone fallback level at ambient 1. The room tone itself plays at unity gain. */
const DRONE_NORMAL = 0.18;
const BASE = `${import.meta.env?.BASE_URL ?? '/'}assets/dont-blink/glass/audio/`;

class WebAudioEngine implements AudioOutput {
  private master: GainNode;
  private ambient: GainNode;
  private effects: GainNode;
  private noise: AudioBuffer;
  private samples = new Map<SampleId, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private droneGain: GainNode | null = null;
  private roomTone: AudioBufferSourceNode | null = null;
  private ambientLevel = 0;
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
        const [room, ...buffers] = await Promise.all([load('room-tone.wav'), ...ids.map((id) => load(SAMPLE_FILES[id]))]);
        ids.forEach((id, i) => this.samples.set(id, buffers[i]!));
        const src = this.ctx.createBufferSource();
        src.buffer = room!;
        src.loop = true; // 18 s seamless loop: the only loop in the room
        src.connect(this.ambient);
        src.start();
        this.roomTone = src;
        this.status = 'ready';
      } catch {
        this.status = 'fallback';
        this.startDrone();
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
    const scale = this.roomTone ? 1 : DRONE_NORMAL;
    this.ambient.gain.setTargetAtTime(this.ambientLevel * scale, this.ctx.currentTime, 0.4);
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
      out.gain.setValueAtTime(gain, t);
    } else switch (sound) {
      case 'whisper': this.whisper(out, add, t, dur, gain); break;
      case 'voice': this.voice(out, add, t, dur, gain); break;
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

  /** Fallback when the room tone cannot be loaded: a low, slowly beating drone. */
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
}
