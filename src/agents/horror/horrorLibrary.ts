/**
 * The horror event library as DATA (CLAUDE.md convention: events are entries, not hard-coded
 * branches). Each event in EVENT_FRAMES (src/ai/kb/eventFrames.ts) has one script here: a list of
 * timed cues, and optionally a gentler script for reduced effects.
 *
 * Cue kinds:
 *  - audio:   a sound. Recorded samples (public/assets/dont-blink/audio) or synthesized ones.
 *  - scene:   a PERSISTENT change: the gate (closed / ajar / open) and how dark the screen is.
 *  - ambient: background drone level until the event ends (0 = silent, 1 = normal).
 *  - visual:  a transient effect: shadows, eyes, the figure, flashes, the face, the crawl, the leap.
 *
 * Safety: every `flash` cue goes through the Horror Agent's flash limiter (max 3 per second) and is
 * never shown with reduced effects. Every cue ends inside the frame's durationMs (tests check it).
 */
export type VisualEffect =
  | 'shadow'   // a tall shape drifts past behind the bars
  | 'eyes'     // pale eyes open in the dark behind the gate
  | 'figure'   // something tall stands behind the gate (seen against the flashes)
  | 'rattle'   // the gate shakes on its hinges
  | 'flash'    // the lights flash once (limited)
  | 'blackout' // total darkness
  | 'face'     // a face at the bars
  | 'crawl'    // the creature crawls out of the gate toward the screen, fast
  | 'leap';    // it leaps at the screen: full-screen face

export type SampleId = 'latch' | 'impact' | 'breath' | 'scrape';
export type SynthId = 'whisper' | 'voice' | 'flatline' | 'wind' | 'scream' | 'screech' | 'creak' | 'clank' | 'scuttle' | 'growl' | 'buzz';
export type SoundId = SampleId | SynthId;
export type GateState = 'closed' | 'ajar' | 'open';

export interface VisualCue {
  kind: 'visual';
  effect: VisualEffect;
  atMs: number;
  durationMs: number;
  /** A sudden brightness jump. Goes through the flash limiter; reduced effects never flash. */
  flash?: boolean;
}
export interface AudioCue {
  kind: 'audio';
  sound: SoundId;
  atMs: number;
  durationMs: number;
  /** 0..1 before master volume and intensity scaling. */
  gain: number;
}
export interface AmbientCue { kind: 'ambient'; atMs: number; level: number }
export interface SceneCue {
  kind: 'scene';
  atMs: number;
  /** The gate never closes again during a run: 'ajar' never replaces 'open'. */
  gate?: GateState;
  /** How dark the whole screen is, 0..1. Persists until changed. */
  dark?: number;
}
export type Cue = VisualCue | AudioCue | AmbientCue | SceneCue;

export interface Script { cues: readonly Cue[]; reduced?: readonly Cue[] }

/** Sample lengths in ms (from the WAV files), used for cue durations and checked by tests. */
export const SAMPLE_MS: Record<SampleId, number> = { latch: 1650, impact: 1400, breath: 3050, scrape: 2650 };

export const SAMPLE_FILES: Record<SampleId, string> = {
  latch: 'far-latch.wav', impact: 'glass-contact.wav', breath: 'breath-through-glass.wav', scrape: 'caster-settles.wav',
};

const flash = (atMs: number): VisualCue => ({ kind: 'visual', effect: 'flash', atMs, durationMs: 220, flash: true });

export const HORROR_SCRIPTS: Readonly<Record<string, Script>> = {
  wind: { cues: [
    { kind: 'audio', sound: 'wind', atMs: 0, durationMs: 5000, gain: 0.7 },
    { kind: 'ambient', atMs: 0, level: 0.7 },
  ] },
  whisper: { cues: [
    { kind: 'audio', sound: 'whisper', atMs: 0, durationMs: 3500, gain: 0.6 },
    { kind: 'ambient', atMs: 0, level: 0.5 },
  ] },
  silence: { cues: [
    { kind: 'ambient', atMs: 0, level: 0 },
  ] },
  darken: { cues: [
    { kind: 'scene', atMs: 0, dark: 0.55 },
    { kind: 'audio', sound: 'wind', atMs: 0, durationMs: 4000, gain: 0.35 },
  ] },
  shadow_pass: { cues: [
    { kind: 'visual', effect: 'shadow', atMs: 0, durationMs: 4000 },
    { kind: 'audio', sound: 'wind', atMs: 0, durationMs: 4000, gain: 0.35 },
    { kind: 'audio', sound: 'breath', atMs: 900, durationMs: SAMPLE_MS.breath, gain: 0.7 },
  ] },
  breathing: { cues: [
    { kind: 'audio', sound: 'breath', atMs: 0, durationMs: SAMPLE_MS.breath, gain: 1 },
    { kind: 'ambient', atMs: 0, level: 0.35 },
  ] },
  eyes: { cues: [
    { kind: 'visual', effect: 'eyes', atMs: 0, durationMs: 3200 },
    { kind: 'audio', sound: 'whisper', atMs: 300, durationMs: 2800, gain: 0.4 },
    { kind: 'ambient', atMs: 0, level: 0.4 },
  ] },
  distorted_voice: { cues: [
    { kind: 'audio', sound: 'voice', atMs: 0, durationMs: 3000, gain: 0.55 },
    { kind: 'ambient', atMs: 0, level: 0.4 },
  ] },
  gate_rattle: {
    cues: [
      { kind: 'visual', effect: 'rattle', atMs: 0, durationMs: 1800 },
      { kind: 'audio', sound: 'latch', atMs: 0, durationMs: SAMPLE_MS.latch, gain: 1 },
      { kind: 'audio', sound: 'clank', atMs: 100, durationMs: 1400, gain: 0.85 },
      { kind: 'audio', sound: 'impact', atMs: 250, durationMs: SAMPLE_MS.impact, gain: 0.9 },
    ],
    reduced: [
      { kind: 'visual', effect: 'rattle', atMs: 0, durationMs: 1800 },
      { kind: 'audio', sound: 'latch', atMs: 0, durationMs: SAMPLE_MS.latch, gain: 0.6 },
      { kind: 'audio', sound: 'clank', atMs: 100, durationMs: 1400, gain: 0.45 },
    ],
  },
  gate_creak: { cues: [
    { kind: 'audio', sound: 'creak', atMs: 0, durationMs: 4000, gain: 0.85 },
    { kind: 'scene', atMs: 200, gate: 'ajar' },
    { kind: 'ambient', atMs: 0, level: 0.5 },
  ] },
  flicker: {
    // The lights die, buzz, and flash three times; something tall stands behind the gate.
    // Flashes at 0.6 s, 1.15 s and 2.1 s: never more than 2 in any second.
    cues: [
      { kind: 'scene', atMs: 0, dark: 0.85 },
      { kind: 'audio', sound: 'buzz', atMs: 0, durationMs: 3000, gain: 0.55 },
      { kind: 'visual', effect: 'figure', atMs: 300, durationMs: 2400 },
      flash(600), flash(1150), flash(2100),
      { kind: 'scene', atMs: 2800, dark: 0.4 },
    ],
    reduced: [
      { kind: 'scene', atMs: 0, dark: 0.65 },
      { kind: 'audio', sound: 'buzz', atMs: 0, durationMs: 3000, gain: 0.3 },
      { kind: 'visual', effect: 'figure', atMs: 300, durationMs: 2400 },
      { kind: 'scene', atMs: 2800, dark: 0.4 },
    ],
  },
  face_flash: {
    // Blackout, then a face is right there at the bars with a scream.
    cues: [
      { kind: 'ambient', atMs: 0, level: 0 },
      { kind: 'visual', effect: 'blackout', atMs: 0, durationMs: 450 },
      { kind: 'visual', effect: 'face', atMs: 400, durationMs: 700 },
      flash(400),
      { kind: 'audio', sound: 'screech', atMs: 400, durationMs: 1200, gain: 1 },
      { kind: 'audio', sound: 'impact', atMs: 400, durationMs: SAMPLE_MS.impact, gain: 0.9 },
    ],
    reduced: [
      { kind: 'ambient', atMs: 0, level: 0.3 },
      { kind: 'visual', effect: 'face', atMs: 400, durationMs: 1200 },
      { kind: 'audio', sound: 'screech', atMs: 400, durationMs: 1200, gain: 0.35 },
    ],
  },
  the_crawl: {
    // Silence and darkness, the latch, the gate bursts open, it crawls out fast and leaps.
    cues: [
      { kind: 'ambient', atMs: 0, level: 0 },
      { kind: 'scene', atMs: 0, dark: 0.85 },
      { kind: 'audio', sound: 'growl', atMs: 0, durationMs: 2400, gain: 0.75 },
      { kind: 'visual', effect: 'rattle', atMs: 700, durationMs: 450 },
      { kind: 'audio', sound: 'latch', atMs: 700, durationMs: SAMPLE_MS.latch, gain: 1 },
      { kind: 'scene', atMs: 1150, gate: 'open' },
      { kind: 'audio', sound: 'impact', atMs: 1150, durationMs: SAMPLE_MS.impact, gain: 1 },
      { kind: 'audio', sound: 'creak', atMs: 1150, durationMs: 900, gain: 1 },
      flash(1150),
      { kind: 'visual', effect: 'crawl', atMs: 1400, durationMs: 1100 },
      { kind: 'audio', sound: 'scuttle', atMs: 1400, durationMs: 1100, gain: 1 },
      flash(1900), // a glimpse of it halfway out (flashes at 1.15, 1.9 and 2.5 s: at most 2 in any second)
      { kind: 'visual', effect: 'leap', atMs: 2500, durationMs: 1400 },
      flash(2500),
      { kind: 'audio', sound: 'scream', atMs: 2500, durationMs: 1800, gain: 1 },
      { kind: 'audio', sound: 'impact', atMs: 2500, durationMs: SAMPLE_MS.impact, gain: 1 },
      { kind: 'visual', effect: 'blackout', atMs: 3900, durationMs: 900 },
      { kind: 'scene', atMs: 4800, dark: 0.45 },
    ],
    reduced: [
      { kind: 'ambient', atMs: 0, level: 0.3 },
      { kind: 'scene', atMs: 0, dark: 0.65 },
      { kind: 'audio', sound: 'latch', atMs: 700, durationMs: SAMPLE_MS.latch, gain: 0.6 },
      { kind: 'scene', atMs: 1150, gate: 'open' },
      { kind: 'audio', sound: 'creak', atMs: 1150, durationMs: 900, gain: 0.5 },
      { kind: 'visual', effect: 'crawl', atMs: 1400, durationMs: 1100 },
      { kind: 'visual', effect: 'leap', atMs: 2500, durationMs: 1400 },
      { kind: 'audio', sound: 'scream', atMs: 2500, durationMs: 1800, gain: 0.35 },
      { kind: 'visual', effect: 'blackout', atMs: 3900, durationMs: 900 },
      { kind: 'scene', atMs: 4800, dark: 0.45 },
    ],
  },
};

/** Sound played by the agent when a run ends in a blink (not part of any Director event). */
export const ELIMINATION_SOUND: AudioCue = { kind: 'audio', sound: 'flatline', atMs: 0, durationMs: 1600, gain: 0.35 };

export const cueEnd = (c: Cue): number => (c.kind === 'ambient' || c.kind === 'scene' ? c.atMs : c.atMs + c.durationMs);
export const isSample = (s: SoundId): s is SampleId => s in SAMPLE_MS;
