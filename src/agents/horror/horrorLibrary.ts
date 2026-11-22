/**
 * The horror event library as DATA (CLAUDE.md convention: events are entries, not hard-coded
 * branches). Each event in EVENT_FRAMES (src/ai/kb/eventFrames.ts) has one script here: a list of
 * timed cues, and optionally a gentler script for reduced effects.
 *
 * Cue kinds:
 *  - audio:   a sound. Glass-room sounds are recorded samples (public/assets/dont-blink/glass/audio);
 *             whisper, voice and flatline are synthesized.
 *  - scene:   a PERSISTENT change to the room: who is in the pane, the far lamp, mist on the glass.
 *             It outlives the event; the Hollow stays in the pane until the run ends.
 *  - ambient: room-tone level until the event ends (0 = silent, 1 = normal).
 *  - visual:  a short transient effect on top of the room.
 *
 * Every cue ends inside the frame's durationMs (checked by tests), so the time the Director and the
 * Knowledge Base reason about is the time the player actually experiences.
 */
export type VisualEffect = 'jolt';
export type SampleId = 'caster' | 'latch' | 'glass_contact' | 'breath';
export type SynthId = 'whisper' | 'voice' | 'flatline';
export type SoundId = SampleId | SynthId;
export type PaneState = 'empty' | 'listening' | 'contact';
export type LampState = 'normal' | 'dipped';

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
  /** 'listening' never replaces 'contact' (no snapping back between poses). */
  pane?: PaneState;
  /** 'toggle' flips the far lamp between normal and dipped. */
  lamp?: LampState | 'toggle';
  /** Breath mist on the near glass, 0..1. It fades slowly on its own. */
  mist?: number;
}
export type Cue = VisualCue | AudioCue | AmbientCue | SceneCue;

export interface Script { cues: readonly Cue[]; reduced?: readonly Cue[] }

/** Sample lengths in ms (from the WAV files), used for cue durations and checked by tests. */
export const SAMPLE_MS: Record<SampleId, number> = { caster: 2650, latch: 1650, glass_contact: 1400, breath: 3050 };

export const SAMPLE_FILES: Record<SampleId, string> = {
  caster: 'caster-settles.wav', latch: 'far-latch.wav', glass_contact: 'glass-contact.wav', breath: 'breath-through-glass.wav',
};

export const HORROR_SCRIPTS: Readonly<Record<string, Script>> = {
  caster: { cues: [
    { kind: 'audio', sound: 'caster', atMs: 0, durationMs: SAMPLE_MS.caster, gain: 1 },
    { kind: 'ambient', atMs: 0, level: 0.75 },
  ] },
  latch: { cues: [
    { kind: 'audio', sound: 'latch', atMs: 0, durationMs: SAMPLE_MS.latch, gain: 1 },
    { kind: 'scene', atMs: 180, lamp: 'toggle' },
  ] },
  whisper: { cues: [
    { kind: 'audio', sound: 'whisper', atMs: 0, durationMs: 3500, gain: 0.45 },
    { kind: 'ambient', atMs: 0, level: 0.5 },
  ] },
  silence: { cues: [
    { kind: 'ambient', atMs: 0, level: 0 },
  ] },
  sighting_silent: { cues: [
    { kind: 'scene', atMs: 0, pane: 'listening' },
    { kind: 'ambient', atMs: 0, level: 0.6 },
  ] },
  sighting_breath: {
    cues: [
      { kind: 'scene', atMs: 0, pane: 'listening' },
      { kind: 'audio', sound: 'breath', atMs: 1200, durationMs: SAMPLE_MS.breath, gain: 1 },
      { kind: 'scene', atMs: 1300, mist: 1 },
    ],
    reduced: [
      { kind: 'scene', atMs: 0, pane: 'listening' },
      { kind: 'audio', sound: 'breath', atMs: 1200, durationMs: SAMPLE_MS.breath, gain: 0.5 },
      { kind: 'scene', atMs: 1300, mist: 0.6 },
    ],
  },
  distorted_voice: { cues: [
    { kind: 'audio', sound: 'voice', atMs: 0, durationMs: 3000, gain: 0.45 },
    { kind: 'ambient', atMs: 0, level: 0.4 },
  ] },
  close_contact: {
    // Room tone drops out, then one impact on the right pane; the breath follows 0.44 s later
    // (the brief's demo timing: impact 8.58 s, breath 9.02 s). The subject stays in the pane.
    cues: [
      { kind: 'ambient', atMs: 0, level: 0.15 },
      { kind: 'scene', atMs: 400, pane: 'contact' },
      { kind: 'audio', sound: 'glass_contact', atMs: 400, durationMs: SAMPLE_MS.glass_contact, gain: 1 },
      { kind: 'visual', effect: 'jolt', atMs: 400, durationMs: 350 },
      { kind: 'audio', sound: 'breath', atMs: 840, durationMs: SAMPLE_MS.breath, gain: 1 },
      { kind: 'scene', atMs: 900, mist: 1 },
    ],
    // Reduced effects: the listening pose and a softened breath. No impact sound, no jolt.
    reduced: [
      { kind: 'ambient', atMs: 0, level: 0.5 },
      { kind: 'scene', atMs: 400, pane: 'listening' },
      { kind: 'audio', sound: 'breath', atMs: 500, durationMs: SAMPLE_MS.breath, gain: 0.45 },
      { kind: 'scene', atMs: 600, mist: 0.6 },
    ],
  },
};

/** Sound played by the agent when a run ends in a blink (not part of any Director event). */
export const ELIMINATION_SOUND: AudioCue = { kind: 'audio', sound: 'flatline', atMs: 0, durationMs: 1600, gain: 0.35 };

export const cueEnd = (c: Cue): number => (c.kind === 'ambient' || c.kind === 'scene' ? c.atMs : c.atMs + c.durationMs);
export const isSample = (s: SoundId): s is SampleId => s in SAMPLE_MS;
