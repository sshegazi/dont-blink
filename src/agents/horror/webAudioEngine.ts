import { SAMPLE_FILES, isSample, isStinger, type SampleId, type SoundId } from './horrorLibrary';
import { NullAudio, type AudioOutput, type Vec3, type Where } from './audio';

/**
 * Sound for the game, in layers:
 *
 *   BED      drone + electrical hum (always on, scaled by ambient and tension)       ─┐
 *   DREAD    distorted voices + industrial noise (only near the top of the tension)  ─┤
 *   HEART    heartbeat, faster and louder with tension                                ─┼─▶ world ─▶ duck ─┐
 *   EFFECTS  one-shots: recorded CC0 clips + synthesis, each placed in 3D (HRTF)      ─┘  (silence)       ├─▶ master ─▶ limiter
 *   STINGER  jumpscare stingers: bypass the silence, duck the world while they play ────────────────────┘
 *
 * Contrast is the point: silence() cuts the world to nothing in about 12 ms, and the stinger then
 * lands in that silence. The limiter at the end is a safety ceiling, not the loudness: the clips are
 * levelled offline (scripts/build-sfx.py) and the stingers arrive well above the bed. At most
 * MAX_VOICES one-shots play at once (the oldest fades out).
 *
 * Spatial: every one-shot can be placed (and moved) around the listener with an HRTF PannerNode,
 * plus a lowpass that dulls far sounds the way air does. Without PannerNode it falls back to stereo.
 *
 * Not unit-tested (jsdom has no Web Audio). It is measured with offline renders: docs/audio-design.md.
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
/** The kit's four original samples are mastered quietly (about -38 dB RMS); the CC0 bank is levelled already. */
const KIT_BOOST = 5;
const KIT = new Set<SampleId>(['latch', 'impact', 'breath', 'scrape']);
/** Level of the recorded bank relative to the synthesized sounds. */
const BANK_GAIN = 1.6;
const MAX_VOICES = 8;
const BASE = `${import.meta.env?.BASE_URL ?? '/'}assets/dont-blink/audio/`;

interface Voice { stop: () => void; stinger: boolean }

export class WebAudioEngine implements AudioOutput {
  private master: GainNode;
  private world: GainNode;      // silence() target
  private duck: GainNode;       // lowered under stingers
  private ambient: GainNode;
  private effects: GainNode;
  private stingers: GainNode;
  private heart: GainNode;
  private hum: GainNode;
  private dread: GainNode;
  private noise: AudioBuffer;
  private samples = new Map<SampleId, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private droneGain: GainNode | null = null;
  private ambientLevel = 0;
  private tension = 0;
  private silentUntil = 0;
  private nextBeat = 0;
  private dreadStarted = false;
  private voices: Voice[] = [];
  private shaper: Float32Array<ArrayBuffer>;
  status: 'loading' | 'ready' | 'fallback' = 'loading';

  constructor(private ctx: BaseAudioContext, realtime = true) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.15;
    limiter.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(limiter);
    this.virtualBass(limiter);
    this.duck = ctx.createGain();
    this.duck.connect(this.master);
    this.world = ctx.createGain();
    this.world.connect(this.duck);
    this.stingers = ctx.createGain();
    this.stingers.connect(this.master);

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    this.ambient = ctx.createGain();
    this.ambient.gain.value = 0;
    this.ambient.connect(this.world);
    this.effects = ctx.createGain();
    this.effects.connect(this.world);
    this.heart = ctx.createGain();
    this.heart.gain.value = 0;
    this.heart.connect(this.world);
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    this.hum.connect(this.ambient);
    this.dread = ctx.createGain();
    this.dread.gain.value = 0;
    this.dread.connect(this.world);

    // Shared hard-clipping curve for screams, growls and the distorted voices.
    this.shaper = new Float32Array(2048);
    for (let i = 0; i < this.shaper.length; i++) { const x = (i / 1024) - 1; this.shaper[i] = Math.tanh(x * 9); }
    this.startDrone();
    this.startHum();
    if (realtime && typeof window !== 'undefined') window.setInterval(() => this.pump(), 50);
  }

  preload(): Promise<void> {
    this.loading ??= (async () => {
      const load = async (id: SampleId) => {
        const res = await fetch(BASE + SAMPLE_FILES[id]);
        if (!res.ok) throw new Error(`${SAMPLE_FILES[id]}: HTTP ${res.status}`);
        this.samples.set(id, await this.ctx.decodeAudioData(await res.arrayBuffer()));
      };
      const results = await Promise.allSettled((Object.keys(SAMPLE_FILES) as SampleId[]).map(load));
      // Synthesized sounds always work; a missing clip is skipped rather than replaced by something wrong.
      this.status = results.every((r) => r.status === 'fulfilled') ? 'ready' : 'fallback';
      this.startDread();
      this.setAmbient(this.ambientLevel);
    })();
    return this.loading;
  }

  unlock(): void {
    const c = this.ctx as AudioContext;
    if (typeof c.resume === 'function' && c.state === 'suspended') void c.resume();
  }

  setMaster(volume: number): void {
    this.master.gain.setTargetAtTime(Math.max(0, volume), this.ctx.currentTime, 0.05);
  }

  setAmbient(level: number): void {
    this.ambientLevel = Math.max(0, level);
    this.ambient.gain.setTargetAtTime(this.ambientLevel * DRONE_NORMAL, this.ctx.currentTime, 0.4);
    this.applyTension();
  }

  setTension(level: number): void {
    this.tension = Math.max(0, Math.min(1, level));
    this.applyTension();
  }

  silence(durationMs: number): void {
    const t = this.ctx.currentTime;
    this.silentUntil = Math.max(this.silentUntil, t + durationMs / 1000);
    const g = this.world.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0, t + 0.012);              // a cut, not a fade
    g.setValueAtTime(0, this.silentUntil);
    g.linearRampToValueAtTime(1, this.silentUntil + 0.6); // the world creeps back
  }

  /** Schedules heartbeats ahead. Called every 50 ms (realtime) or by the offline renderer. */
  pump(): void {
    const t = this.ctx.currentTime;
    if (this.nextBeat < t) this.nextBeat = t + 0.05;
    while (this.nextBeat < t + 0.3) {
      const k = this.tension;
      if (k >= 0.15 && this.ambientLevel > 0 && this.nextBeat >= this.silentUntil) this.beat(this.nextBeat, k);
      this.nextBeat += 60 / (56 + 84 * k);                 // 56 bpm at rest .. 140 at the end
    }
  }

  play(sound: SoundId, gain: number, durationMs: number, where?: Where): () => void {
    const t = this.ctx.currentTime;
    const sting = isStinger(sound);
    const out = this.ctx.createGain();
    out.gain.value = 0;
    const sources: AudioScheduledSourceNode[] = [];
    const add = <T extends AudioScheduledSourceNode>(s: T): T => { sources.push(s); return s; };
    let dur = durationMs / 1000;

    if (isSample(sound)) {
      const buf = this.samples.get(sound);
      if (!buf) return () => {};
      const src = add(this.ctx.createBufferSource());
      src.buffer = buf;
      src.connect(out);
      dur = Math.min(dur, buf.duration);
      const level = gain * (KIT.has(sound) ? KIT_BOOST : BANK_GAIN);
      out.gain.setValueAtTime(level, t);
      // End exactly when the cue ends: a short fade instead of letting a tail run on.
      if (dur < buf.duration - 0.02) {
        out.gain.setValueAtTime(level, t + Math.max(0, dur - 0.12));
        out.gain.linearRampToValueAtTime(0, t + dur);
      }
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
      case 'click': this.clicks(out, add, t, dur, gain); break;
    }
    sources.forEach((s) => s.start(t));
    sources.forEach((s) => s.stop(t + dur + 0.1));

    // Route: placed in 3D (or not), then to the stinger bus or the world.
    const dest = sting ? this.stingers : this.effects;
    if (where) { const [first, last] = this.place(where, t, dur); out.connect(first); last.connect(dest); }
    else out.connect(dest);
    if (sting) this.duckUnder(t, Math.min(dur, 2.5));

    let stopped = false;
    const voice: Voice = { stinger: sting, stop: () => {} };
    const stop = () => {
      if (stopped) return;
      stopped = true;
      this.voices = this.voices.filter((v) => v !== voice);
      const now = this.ctx.currentTime;
      out.gain.cancelScheduledValues(now);
      out.gain.setValueAtTime(out.gain.value, now);
      out.gain.linearRampToValueAtTime(0, now + 0.04);
      sources.forEach((s) => { try { s.stop(now + 0.06); } catch { /* already stopped */ } });
    };
    voice.stop = stop;
    sources[0]?.addEventListener('ended', () => {
      if (!stopped) { stopped = true; this.voices = this.voices.filter((v) => v !== voice); out.disconnect(); }
    });
    // Never more than MAX_VOICES effects at once: the oldest non-stinger fades out.
    this.voices.push(voice);
    const effectsPlaying = this.voices.filter((v) => !v.stinger);
    if (effectsPlaying.length > MAX_VOICES) effectsPlaying[0]!.stop();
    return stop;
  }

  // ---- mixing ------------------------------------------------------------------
  /** Air absorption (far = duller) into an HRTF panner, moving from `from` to `to` over the sound. */
  private place(where: Where, t: number, dur: number): [AudioNode, AudioNode] {
    const air = this.ctx.createBiquadFilter();
    air.type = 'lowpass';
    const cutoff = (v: Vec3) => Math.max(900, 20000 / (1 + Math.hypot(v.x, v.y, v.z) / 3));
    air.frequency.setValueAtTime(cutoff(where.from), t);
    if (where.to) air.frequency.linearRampToValueAtTime(cutoff(where.to), t + dur);
    if (typeof this.ctx.createPanner !== 'function') {
      const sp = this.ctx.createStereoPanner();
      const pan = (v: Vec3) => Math.max(-1, Math.min(1, v.x / 4));
      sp.pan.setValueAtTime(pan(where.from), t);
      if (where.to) sp.pan.linearRampToValueAtTime(pan(where.to), t + dur);
      air.connect(sp);
      return [air, sp];
    }
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = 1;
    p.maxDistance = 60;
    p.rolloffFactor = 1;
    const setAt = (v: Vec3, at: number, ramp: boolean) => {
      if (p.positionX) {
        const params: [AudioParam, number][] = [[p.positionX, v.x], [p.positionY, v.y], [p.positionZ, v.z]];
        for (const [param, val] of params) { if (ramp) param.linearRampToValueAtTime(val, at); else param.setValueAtTime(val, at); }
      } else p.setPosition(v.x, v.y, v.z);
    };
    setAt(where.from, t, false);
    if (where.to) setAt(where.to, t + dur, true);
    air.connect(p);
    return [air, p];
  }

  /**
   * Psychoacoustic bass ("missing fundamental"): laptop and small booth speakers reproduce almost nothing
   * below about 100-150 Hz, so the heartbeat, the drone and the impact under every stinger would vanish.
   * The low band is split off, bent by an asymmetric curve into its harmonics (about 150-650 Hz, which
   * small speakers can play), and mixed back in: the ear hears the low note from its harmonics.
   */
  private virtualBass(into: AudioNode): void {
    const low = this.ctx.createBiquadFilter();
    low.type = 'lowpass'; low.frequency.value = 140; low.Q.value = 0.7;
    const drive = this.ctx.createGain();
    drive.gain.value = 3;
    const bend = this.ctx.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < curve.length; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(1.8 * x) + 0.35 * x * x; } // even + odd harmonics
    bend.curve = curve;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 150; hp.Q.value = 0.7;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 650; lp.Q.value = 0.7;
    const level = this.ctx.createGain();
    level.gain.value = 0.4;
    this.master.connect(low).connect(drive).connect(bend).connect(hp).connect(lp).connect(level).connect(into);
  }

  /** Stingers push everything else down for their length, then let it back up. */
  private duckUnder(t: number, dur: number): void {
    const g = this.duck.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(0.18, t + 0.01);
    g.setValueAtTime(0.18, t + dur);
    g.linearRampToValueAtTime(1, t + dur + 1.2);
  }

  /** Tension shapes the layers: the electrical hum grows, the heart gets louder, dread comes in near the top. */
  private applyTension(): void {
    const t = this.ctx.currentTime, k = this.tension, on = this.ambientLevel > 0 ? 1 : 0;
    this.hum.gain.setTargetAtTime(on * (0.35 + 0.9 * k), t, 0.8);
    this.heart.gain.setTargetAtTime(on * (0.12 + 0.75 * k * k), t, 0.5);
    const d = Math.max(0, (k - 0.7) / 0.3);
    this.dread.gain.setTargetAtTime(on * 0.5 * d * d, t, 1.2);
  }

  /**
   * One heartbeat: a low "lub" and a softer "dub". The body is a falling low sine (felt on big speakers
   * and headphones); a short muffled thump in the 120-320 Hz band on top is what a laptop speaker can
   * actually play, so the heart is heard everywhere.
   */
  private beat(at: number, k: number): void {
    for (const [off, f0, level] of [[0, 62, 1], [0.15 - 0.05 * k, 52, 0.6]] as const) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, at + off);
      o.frequency.exponentialRampToValueAtTime(34, at + off + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0, at + off);
      g.gain.linearRampToValueAtTime(level, at + off + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, at + off + 0.2);
      o.connect(g).connect(this.heart);
      o.start(at + off);
      o.stop(at + off + 0.22);
      // the audible thump: band-limited noise burst, like a pulse heard through the chest
      const n = this.noiseSource();
      const bpf = this.ctx.createBiquadFilter();
      bpf.type = 'bandpass'; bpf.frequency.value = 190; bpf.Q.value = 1.6;
      const tg = this.ctx.createGain();
      tg.gain.setValueAtTime(0, at + off);
      tg.gain.linearRampToValueAtTime(level * 1.4, at + off + 0.008);
      tg.gain.exponentialRampToValueAtTime(0.001, at + off + 0.09);
      n.connect(bpf).connect(tg).connect(this.heart);
      n.start(at + off);
      n.stop(at + off + 0.12);
    }
  }

  /** The electrical layer: mains hum with harmonics and a crackling fluorescent buzz. */
  private startHum(): void {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    lp.connect(this.hum);
    [[50, 0.18], [100, 0.12], [150, 0.07], [250, 0.03]].forEach(([f, a]) => {
      const o = this.osc(f === 100 ? 'square' : 'sine', f!);
      const g = this.ctx.createGain();
      g.gain.value = a!;
      o.connect(g).connect(lp);
      o.start();
    });
    // the tubes: band-limited noise, chopped by a slow random-ish tremolo
    const n = this.noiseSource();
    const bpf = this.ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.frequency.value = 3200;
    bpf.Q.value = 2.5;
    const crackle = this.ctx.createGain();
    crackle.gain.value = 0.02;
    const lfo = this.osc('sawtooth', 0.37);
    const lfoAmt = this.ctx.createGain();
    lfoAmt.gain.value = 0.015;
    lfo.connect(lfoAmt).connect(crackle.gain);
    n.connect(bpf).connect(crackle).connect(this.hum);
    n.start();
    lfo.start();
  }

  /** Final moments: reversed, distorted voices and grinding industrial noise, faded in by tension. */
  private startDread(): void {
    if (this.dreadStarted) return;
    this.dreadStarted = true;
    const voices = this.samples.get('whisper_rev');
    if (voices) {
      const src = this.ctx.createBufferSource();
      src.buffer = voices;
      src.loop = true;
      src.playbackRate.value = 0.82;
      const ws = this.ctx.createWaveShaper();
      ws.curve = this.shaper;
      const pre = this.ctx.createGain();
      pre.gain.value = 0.25;
      const post = this.ctx.createGain();
      post.gain.value = 0.12;
      src.connect(pre).connect(ws).connect(post).connect(this.dread);
      src.start();
    }
    const n = this.noiseSource();
    const bpf = this.ctx.createBiquadFilter();
    bpf.type = 'bandpass';
    bpf.frequency.value = 180;
    bpf.Q.value = 1.4;
    const grind = this.osc('sawtooth', 0.11);
    const amt = this.ctx.createGain();
    amt.gain.value = 120;
    grind.connect(amt).connect(bpf.frequency);
    const ng = this.ctx.createGain();
    ng.gain.value = 0.5;
    n.connect(bpf).connect(ng).connect(this.dread);
    n.start();
    grind.start();
  }

  /** Throat clicking: irregular bursts of short, wet clicks. */
  private clicks(out: GainNode, add: <T extends AudioScheduledSourceNode>(s: T) => T, t: number, dur: number, gain: number) {
    let at = t + 0.05;
    while (at < t + dur - 0.1) {
      const burst = 3 + Math.floor(Math.random() * 6);
      for (let i = 0; i < burst && at < t + dur - 0.05; i++) {
        const src = add(this.noiseSource());
        const bpf = this.ctx.createBiquadFilter();
        bpf.type = 'bandpass';
        bpf.frequency.value = 900 + Math.random() * 1600;
        bpf.Q.value = 9;
        const g = this.ctx.createGain();
        g.gain.value = 0;
        g.gain.setValueAtTime(0, at);
        g.gain.linearRampToValueAtTime(1.6, at + 0.002);
        g.gain.exponentialRampToValueAtTime(0.001, at + 0.03);
        src.connect(bpf).connect(g).connect(out);
        at += 0.035 + Math.random() * 0.05;
      }
      at += 0.25 + Math.random() * 0.6;
    }
    out.gain.setValueAtTime(gain, t);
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
