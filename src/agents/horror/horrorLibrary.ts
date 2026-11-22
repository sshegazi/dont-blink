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
  | 'approach'   // the Watcher lunges into the lens (climax)
  | 'scare'      // the colour breaks: the held, full-screen jumpscare frame (smeared, posterized, red)
  | 'cling';     // a tall thin figure clings high in the corner of the corridor, unannounced

import { RECORDED, type RecordedId } from './soundBank.generated';

/** The kit's original four WAVs, plus the CC0 recorded bank (src/agents/horror/soundBank.generated.ts). */
export type SampleId = 'latch' | 'impact' | 'breath' | 'scrape' | RecordedId;
export type SynthId =
  | 'whisper' | 'voice' | 'flatline' | 'wind' | 'scream' | 'screech' | 'creak' | 'clank'
  | 'scuttle' | 'growl' | 'buzz' | 'footsteps' | 'riser' | 'static' | 'tape' | 'click';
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
/**
 * Where a sound comes from, around the player (who faces the screen). The game turns these into
 * 3D positions (HRTF panning where the browser supports it, plain stereo otherwise). 'watcher'
 * means wherever the Watcher is standing right now.
 */
export type Place =
  | 'center' | 'front' | 'front_far' | 'left' | 'right' | 'above'
  | 'behind' | 'behind_left' | 'behind_right' | 'beside_left' | 'beside_right'
  | 'far_left' | 'far_right' | 'watcher';

export interface AudioCue {
  kind: 'audio';
  sound: SoundId;
  atMs: number;
  durationMs: number;
  /** 0..1 before master volume and intensity scaling. */
  gain: number;
  /** Where it comes from (default: in front, at the screen). */
  pos?: Place;
  /** If set, the sound travels from `pos` to here over its duration (footsteps approaching). */
  to?: Place;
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
/**
 * Sudden complete silence: every sound in the world (drone, heartbeat, ambience, effects) cuts out
 * at once and comes back after durationMs. Jumpscare stingers are not affected, which is the point:
 * the scream lands in silence.
 */
export interface SilenceCue { kind: 'silence'; atMs: number; durationMs: number }
export type Cue = VisualCue | AudioCue | AmbientCue | SceneCue | SilenceCue;

export interface Script { cues: readonly Cue[]; reduced?: readonly Cue[] }

/** Sample lengths in ms (from the WAV files), used for cue durations and checked by tests. */
export const SAMPLE_MS: Record<SampleId, number> = {
  latch: 1650, impact: 1400, breath: 3050, scrape: 2650,
  ...(Object.fromEntries(Object.entries(RECORDED).map(([k, v]) => [k, v.ms])) as Record<RecordedId, number>),
};

export const SAMPLE_FILES: Record<SampleId, string> = {
  latch: 'far-latch.wav', impact: 'glass-contact.wav', breath: 'breath-through-glass.wav', scrape: 'caster-settles.wav',
  ...(Object.fromEntries(Object.keys(RECORDED).map((k) => [k, `sfx/${k}.mp3`])) as Record<RecordedId, string>),
};

/** Jumpscare stingers: they bypass silence and duck everything else while they play. */
export const isStinger = (s: SoundId): boolean => s.startsWith('sting_') || s === 'bass_hit';

const flash = (atMs: number): VisualCue => ({ kind: 'visual', effect: 'flash', atMs, durationMs: 220, flash: true });
const v = (effect: VisualEffect, atMs: number, durationMs: number): VisualCue => ({ kind: 'visual', effect, atMs, durationMs });
const a = (sound: SoundId, atMs: number, durationMs: number, gain: number, pos?: Place, to?: Place): AudioCue =>
  ({ kind: 'audio', sound, atMs, durationMs, gain, ...(pos ? { pos } : {}), ...(to ? { to } : {}) });
/** A placed sound (3D), optionally travelling from `pos` to `to`. */
const p = a;

export const HORROR_SCRIPTS: Readonly<Record<string, Script>> = {
  silence: { cues: [
    { kind: 'silence', atMs: 0, durationMs: 3400 },
  ] },
  whisper: { cues: [
    a('whisper', 0, 3500, 0.6),
    a('whisper_ghost', 400, 3000, 0.22, 'behind_right'),
    { kind: 'ambient', atMs: 0, level: 0.5 },
  ] },
  footsteps: { cues: [
    // Heavy, uneven steps coming up behind you... and stopping.
    p('footsteps', 0, 4500, 0.9, 'behind_left', 'behind'),
    { kind: 'ambient', atMs: 0, level: 0.4 },
  ] },
  breathing: { cues: [
    p('breath_wet', 0, 3100, 0.7, 'behind'),
    { kind: 'ambient', atMs: 0, level: 0.3 },
  ] },
  darken: { cues: [
    { kind: 'scene', atMs: 0, dark: 0.55 },
    v('cling', 600, 3200),
    a('wind', 0, 4000, 0.3),
    p('pipe_groan', 300, 3600, 0.5, 'far_left'),
  ] },
  false_alarm: { cues: [
    // Everything builds as if something is about to happen, then cuts to silence. Nothing comes.
    a('riser', 0, 4000, 0.8),
    { kind: 'ambient', atMs: 0, level: 1.3 },
    { kind: 'silence', atMs: 4000, durationMs: 500 },
  ] },
  distorted_voice: { cues: [
    p('voice', 0, 3000, 0.55, 'behind'),
    p('radio', 200, 2600, 0.35, 'right'),
    { kind: 'ambient', atMs: 0, level: 0.4 },
  ] },
  watcher_appears: { cues: [
    // A tape glitch, and when the picture settles someone is standing at the far end. It clicks.
    v('glitch', 0, 350),
    a('static', 0, 350, 0.35),
    { kind: 'scene', atMs: 150, watcher: 1 },
    p('click', 700, 2600, 0.45, 'watcher'),
    { kind: 'ambient', atMs: 0, level: 0.6 },
  ] },
  watcher_step: {
    // Heavy, irregular footsteps coming down the corridor; the feed drops out; it is closer.
    cues: [
      p('footsteps', 0, 1100, 0.9, 'watcher', 'front'),
      v('blackout', 900, 380),
      a('impact', 1100, SAMPLE_MS.impact, 0.55),
      { kind: 'scene', atMs: 1200, watcher: 'closer' },
      a('static', 1200, 250, 0.4),
    ],
    reduced: [
      p('footsteps', 0, 1100, 0.5, 'watcher', 'front'),
      v('blackout', 900, 380),
      { kind: 'scene', atMs: 1200, watcher: 'closer' },
      a('static', 1200, 250, 0.2),
    ],
  },
  unfold: { cues: [
    // At the end of the corridor something crouched stands up, joint by joint: you hear the joints.
    v('unfold', 0, 5000),
    p('bone_crunch', 600, SAMPLE_MS.bone_crunch, 0.6, 'front'),
    p('creak', 900, 2400, 0.45, 'front'),
    p('bone_snap', 1800, SAMPLE_MS.bone_snap, 0.6, 'front'),
    p('growl_deep', 2500, 2000, 0.5, 'front'),
    p('bone_crunch', 3000, SAMPLE_MS.bone_crunch, 0.6, 'front'),
    v('blackout', 4600, 400),
  ] },
  cam_cut: { cues: [
    // CAM 2, high in the corner: the crawler is on the ceiling, right above camera 1.
    a('static', 0, 400, 0.5),
    v('cam2', 0, 3500),
    a('tape', 0, 3500, 0.3),
    p('click', 900, 2000, 0.5, 'above'),
    a('static', 3150, 350, 0.5),
  ] },
  flicker: {
    // The lights die and buzz and flash three times; something stands in the corridor.
    // Flashes at 0.6 s, 1.15 s and 2.1 s: never more than 2 in any second.
    cues: [
      { kind: 'scene', atMs: 0, dark: 0.85 },
      p('buzz', 0, 3000, 0.55, 'above'),
      v('silhouette', 300, 2400),
      flash(600), flash(1150), flash(2100),
      p('breath_wet', 1200, 1500, 0.5, 'front'),
      { kind: 'scene', atMs: 2800, dark: 0.4 },
    ],
    reduced: [
      { kind: 'scene', atMs: 0, dark: 0.65 },
      p('buzz', 0, 3000, 0.3, 'above'),
      v('silhouette', 300, 2400),
      { kind: 'scene', atMs: 2800, dark: 0.4 },
    ],
  },
  crawler_rush: {
    // It scuttles across the ceiling toward you... a whisper beside you... silence... it is in the lens.
    cues: [
      p('scuttle', 0, 1050, 1, 'front_far', 'above'),
      v('crawler', 0, 3300),
      p('whisper', 650, 350, 0.35, 'beside_left'),
      { kind: 'silence', atMs: 1050, durationMs: 400 },
      a('sting_crawler', 1450, 1850, 1),
      flash(1450),
      v('jolt', 1450, 450),
      v('scare', 1450, 1850),
      v('blackout', 3300, 600),
      { kind: 'silence', atMs: 3300, durationMs: 700 },
    ],
    reduced: [
      p('scuttle', 0, 1050, 0.5, 'front_far', 'above'),
      v('crawler', 0, 3300),
      { kind: 'silence', atMs: 1050, durationMs: 400 },
      a('sting_crawler', 1450, 1850, 0.35),
      v('blackout', 3300, 600),
    ],
  },
  face_reveal: {
    // Black. LOW LIGHT. Wet breathing right in front of the lens. Something inhales beside you.
    // A whisper. Silence. The image has crept up: it was there all along. It screams.
    cues: [
      { kind: 'ambient', atMs: 0, level: 0 },
      v('lowlight', 0, 6000),
      p('breath_wet', 700, 2600, 0.55, 'center'),
      p('inhale', 2500, SAMPLE_MS.inhale, 0.7, 'beside_left'),
      p('whisper', 3050, 300, 0.3, 'beside_right'),
      { kind: 'silence', atMs: 3400, durationMs: 500 },
      a('sting_face', 3900, 2100, 1),
      flash(3900),
      v('jolt', 3900, 450),
      v('scare', 3900, 2100),
      v('blackout', 6000, 600),
      { kind: 'silence', atMs: 6000, durationMs: 600 },
    ],
    reduced: [
      { kind: 'ambient', atMs: 0, level: 0.3 },
      v('lowlight', 0, 6000),
      p('breath_wet', 700, 2600, 0.35, 'center'),
      { kind: 'silence', atMs: 3400, durationMs: 500 },
      a('sting_face', 3900, 2100, 0.35),
      v('blackout', 6000, 600),
    ],
  },
  the_approach: {
    // Darkness, heavy uneven footsteps coming closer, and each flash it is closer. The heart races.
    // A whisper beside you. Silence. It is in the lens.
    // Flashes at 0.6, 1.3, 2.0 and 2.6 s: at most 2 in any second.
    cues: [
      { kind: 'ambient', atMs: 0, level: 0.6 },
      { kind: 'scene', atMs: 0, dark: 0.9 },
      p('footsteps', 0, 2200, 1, 'front_far', 'front'),
      p('growl_deep', 300, 1800, 0.55, 'front'),
      { kind: 'scene', atMs: 500, watcher: 2 },
      flash(600),
      { kind: 'scene', atMs: 1200, watcher: 3 },
      flash(1300),
      { kind: 'scene', atMs: 1900, watcher: 4 },
      flash(2000),
      p('whisper', 2050, 250, 0.35, 'beside_right'),
      { kind: 'silence', atMs: 2250, durationMs: 350 },
      v('approach', 2600, 2000),
      flash(2600),
      a('sting_approach', 2600, 2000, 1),
      v('scare', 2600, 2000),
      v('blackout', 4600, 900),
      { kind: 'silence', atMs: 4600, durationMs: 900 },
      { kind: 'scene', atMs: 5500, watcher: 0, dark: 0.45 },
    ],
    reduced: [
      { kind: 'ambient', atMs: 0, level: 0.3 },
      { kind: 'scene', atMs: 0, dark: 0.7 },
      p('footsteps', 0, 2200, 0.5, 'front_far', 'front'),
      { kind: 'scene', atMs: 500, watcher: 2 },
      { kind: 'scene', atMs: 1200, watcher: 3 },
      { kind: 'scene', atMs: 1900, watcher: 4 },
      { kind: 'silence', atMs: 2250, durationMs: 350 },
      v('approach', 2600, 2000),
      a('sting_approach', 2600, 2000, 0.35),
      v('blackout', 4600, 900),
      { kind: 'scene', atMs: 5500, watcher: 0, dark: 0.45 },
    ],
  },
};

/** Sound played by the agent when a run ends in a blink (not part of any Director event). */
export const ELIMINATION_SOUND: AudioCue = { kind: 'audio', sound: 'flatline', atMs: 0, durationMs: 1600, gain: 0.35 };

export const cueEnd = (c: Cue): number => (c.kind === 'ambient' || c.kind === 'scene' ? c.atMs : c.atMs + c.durationMs);
export const isSample = (s: SoundId): s is SampleId => s in SAMPLE_MS;
