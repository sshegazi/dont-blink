/**
 * The horror event library as DATA (CLAUDE.md convention: events are entries, not hard-coded
 * branches). Each event in EVENT_FRAMES (src/ai/kb/eventFrames.ts) has one script here: a list of
 * timed cues, and optionally a gentler script for reduced effects.
 *
 * Cue kinds:
 *  - audio:   a sound. Recorded samples (public/assets/dont-blink/audio) or synthesized ones.
 *  - scene:   a PERSISTENT change: how close the Watcher stands (0 = not there .. 4 = at the
 *             camera) and how dark the corridor is.
 *  - ambient: background drone level until the event ends (0 = silent, 1 = normal).
 *  - visual:  a transient action for the 3D camera feed (src/ui/horror3d): flashes, cuts,
 *             creatures moving, the low-light reveal, the final lunge.
 *
 * Safety: every `flash` cue goes through the Horror Agent's flash limiter (max 3 per second) and is
 * never shown with reduced effects. Every cue ends inside the frame's durationMs (tests check it).
 */
export type VisualEffect =
  | 'flash'      // the lights flash once (limited)
  | 'blackout'   // the feed goes black
  | 'glitch'     // the tape tears for a moment
  | 'jolt'       // the camera is knocked
  | 'silhouette' // something stands in the middle of the corridor (seen in the flashes)
  | 'unfold'     // a crouched thing at the end of the corridor slowly stands up
  | 'cam2'       // the feed cuts to camera 2, high in a corner, looking back at camera 1
  | 'crawler'    // the crawler comes along the ceiling and drops at the camera
  | 'lowlight'   // darkness, LOW LIGHT, the exposure creeps up: the Face is right there
  | 'approach';  // the Face lunges into the lens (climax)

export type SampleId = 'latch' | 'impact' | 'breath' | 'scrape';
export type SynthId =
  | 'whisper' | 'voice' | 'flatline' | 'wind' | 'scream' | 'screech' | 'creak' | 'clank'
  | 'scuttle' | 'growl' | 'buzz' | 'footsteps' | 'riser' | 'static' | 'tape';
export type SoundId = SampleId | SynthId;
/** 0 = no Watcher, 1 = far end of the corridor ... 4 = right in front of the camera. */
export type WatcherDistance = 0 | 1 | 2 | 3 | 4;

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
  /** A distance, or 'closer' (one step, never past 3 outside the climax). */
  watcher?: WatcherDistance | 'closer';
  /** How dark the corridor is, 0..1. Persists until changed. */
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
const v = (effect: VisualEffect, atMs: number, durationMs: number): VisualCue => ({ kind: 'visual', effect, atMs, durationMs });
const a = (sound: SoundId, atMs: number, durationMs: number, gain: number): AudioCue => ({ kind: 'audio', sound, atMs, durationMs, gain });

export const HORROR_SCRIPTS: Readonly<Record<string, Script>> = {
  silence: { cues: [
    { kind: 'ambient', atMs: 0, level: 0 },
  ] },
  whisper: { cues: [
    a('whisper', 0, 3500, 0.6),
    { kind: 'ambient', atMs: 0, level: 0.5 },
  ] },
  footsteps: { cues: [
    // Slow steps somewhere in the dark, coming closer... and stopping.
    a('footsteps', 0, 4500, 0.9),
    { kind: 'ambient', atMs: 0, level: 0.4 },
  ] },
  breathing: { cues: [
    a('breath', 0, SAMPLE_MS.breath, 1),
    { kind: 'ambient', atMs: 0, level: 0.3 },
  ] },
  darken: { cues: [
    { kind: 'scene', atMs: 0, dark: 0.55 },
    a('wind', 0, 4000, 0.3),
  ] },
  false_alarm: { cues: [
    // Everything builds as if something is about to happen, then cuts to silence. Nothing comes.
    a('riser', 0, 4000, 0.8),
    { kind: 'ambient', atMs: 0, level: 1.3 },
    { kind: 'ambient', atMs: 4000, level: 0 },
  ] },
  distorted_voice: { cues: [
    a('voice', 0, 3000, 0.55),
    { kind: 'ambient', atMs: 0, level: 0.4 },
  ] },
  watcher_appears: { cues: [
    // A tape glitch, and when the picture settles someone is standing at the far end.
    v('glitch', 0, 350),
    a('static', 0, 350, 0.35),
    { kind: 'scene', atMs: 150, watcher: 1 },
    { kind: 'ambient', atMs: 0, level: 0.6 },
  ] },
  watcher_step: {
    // The feed drops out for a third of a second. When it comes back, it is closer.
    cues: [
      v('blackout', 0, 380),
      { kind: 'scene', atMs: 300, watcher: 'closer' },
      a('impact', 300, SAMPLE_MS.impact, 0.55),
      a('static', 300, 250, 0.4),
    ],
    reduced: [
      v('blackout', 0, 380),
      { kind: 'scene', atMs: 300, watcher: 'closer' },
      a('static', 300, 250, 0.2),
    ],
  },
  unfold: { cues: [
    // At the end of the corridor something crouched starts to stand up, joint by joint, too tall.
    v('unfold', 0, 5000),
    a('creak', 600, 3000, 0.55),
    a('growl', 2500, 2000, 0.45),
    v('blackout', 4600, 400),
  ] },
  cam_cut: { cues: [
    // CAM 2, high in the corner: the crawler is on the ceiling, right above camera 1.
    a('static', 0, 400, 0.5),
    v('cam2', 0, 3500),
    a('tape', 0, 3500, 0.3),
    a('static', 3150, 350, 0.5),
  ] },
  flicker: {
    // The lights die and buzz and flash three times; something stands in the corridor.
    // Flashes at 0.6 s, 1.15 s and 2.1 s: never more than 2 in any second.
    cues: [
      { kind: 'scene', atMs: 0, dark: 0.85 },
      a('buzz', 0, 3000, 0.55),
      v('silhouette', 300, 2400),
      flash(600), flash(1150), flash(2100),
      { kind: 'scene', atMs: 2800, dark: 0.4 },
    ],
    reduced: [
      { kind: 'scene', atMs: 0, dark: 0.65 },
      a('buzz', 0, 3000, 0.3),
      v('silhouette', 300, 2400),
      { kind: 'scene', atMs: 2800, dark: 0.4 },
    ],
  },
  crawler_rush: {
    cues: [
      a('scuttle', 0, 1500, 1),
      v('crawler', 0, 1800),
      flash(1450),
      a('screech', 1450, 1200, 1),
      a('impact', 1450, SAMPLE_MS.impact, 1),
      v('jolt', 1450, 400),
      v('blackout', 1800, 600),
    ],
    reduced: [
      a('scuttle', 0, 1500, 0.5),
      v('crawler', 0, 1800),
      a('screech', 1450, 1200, 0.35),
      v('blackout', 1800, 600),
    ],
  },
  face_reveal: {
    // The picture goes black. LOW LIGHT. The exposure creeps up... it has been standing right
    // there the whole time. Then its mouth opens.
    cues: [
      { kind: 'ambient', atMs: 0, level: 0 },
      v('lowlight', 0, 5400),
      a('breath', 700, SAMPLE_MS.breath, 0.8),
      flash(3900),
      a('scream', 3900, 1300, 1),
      a('impact', 3900, SAMPLE_MS.impact, 1),
      v('jolt', 3900, 400),
    ],
    reduced: [
      { kind: 'ambient', atMs: 0, level: 0.3 },
      v('lowlight', 0, 5400),
      a('breath', 700, SAMPLE_MS.breath, 0.5),
      a('scream', 3900, 1300, 0.35),
    ],
  },
  the_approach: {
    // Darkness. Each flash, the Watcher is closer. Then it is in the lens.
    // Flashes at 0.6, 1.3, 2.0 and 2.6 s: at most 2 in any second.
    cues: [
      { kind: 'ambient', atMs: 0, level: 0 },
      { kind: 'scene', atMs: 0, dark: 0.9 },
      a('growl', 0, 2400, 0.6),
      { kind: 'scene', atMs: 500, watcher: 2 },
      flash(600),
      { kind: 'scene', atMs: 1200, watcher: 3 },
      flash(1300),
      { kind: 'scene', atMs: 1900, watcher: 4 },
      flash(2000),
      v('approach', 2600, 1500),
      flash(2600),
      a('scream', 2600, 1800, 1),
      a('impact', 2600, SAMPLE_MS.impact, 1),
      v('blackout', 4100, 900),
      { kind: 'scene', atMs: 5000, watcher: 0, dark: 0.45 },
    ],
    reduced: [
      { kind: 'ambient', atMs: 0, level: 0.3 },
      { kind: 'scene', atMs: 0, dark: 0.7 },
      { kind: 'scene', atMs: 500, watcher: 2 },
      { kind: 'scene', atMs: 1200, watcher: 3 },
      { kind: 'scene', atMs: 1900, watcher: 4 },
      v('approach', 2600, 1500),
      a('scream', 2600, 1800, 0.35),
      v('blackout', 4100, 900),
      { kind: 'scene', atMs: 5000, watcher: 0, dark: 0.45 },
    ],
  },
};

/** Sound played by the agent when a run ends in a blink (not part of any Director event). */
export const ELIMINATION_SOUND: AudioCue = { kind: 'audio', sound: 'flatline', atMs: 0, durationMs: 1600, gain: 0.35 };

export const cueEnd = (c: Cue): number => (c.kind === 'ambient' || c.kind === 'scene' ? c.atMs : c.atMs + c.durationMs);
export const isSample = (s: SoundId): s is SampleId => s in SAMPLE_MS;
