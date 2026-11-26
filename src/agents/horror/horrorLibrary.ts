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
  | 'cam3'       // the feed cuts to CAM 03, the stairwell (pose: where the figure is)
  | 'cam4'       // the feed cuts to CAM 04, the intake room
  | 'cam5'       // the feed cuts to CAM 05, the long pale west-wing hallway
  | 'crawler'    // the crawler comes along the ceiling and drops at the camera
  | 'lowlight'   // darkness, LOW LIGHT, the exposure creeps up: the Face is right there
  | 'approach'   // the Watcher lunges into the lens (climax)
  | 'scare'      // the hit: full screen, the creature rushes the lens, one red frame, it holds, then the cut
  | 'surge'      // the corridor lights surge harsh and white (always paired with a limited flash)
  | 'radiance'   // the WHOLE screen glows with radiant light (only while a limited flash is lit)
  | 'ambush_face'    // no warning: the face is simply at the lens of whichever camera is on screen
  | 'standoff'   // the Watcher stands right in front of the camera, blank, head tilting, as if puzzled by it
  | 'snatch'     // the crawler drops from the ceiling onto the Watcher and tears it away
  | 'ambush_crawler' // no warning: the crawler hangs right in front of whichever camera is on screen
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
  /** For the other cameras: the figure in that room. 0 nobody, 1 far and facing the camera, 2 far with its back
   *  turned (facing the wall), 3 much closer, facing the camera. */
  pose?: 0 | 1 | 2 | 3;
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

export interface Take { cues: readonly Cue[]; reduced?: readonly Cue[] }
/** `cues`/`reduced` is the event's script; `takes`, if present, are alternative versions the agent picks between. */
export interface Script extends Take { takes?: readonly Take[] }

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
/** A cut to another camera, with its room's figure posed (see VisualCue.pose). */
const cut = (effect: 'cam3' | 'cam4' | 'cam5', atMs: number, durationMs: number, pose: 0 | 1 | 2 | 3): VisualCue => ({ kind: 'visual', effect, atMs, durationMs, pose });
const a = (sound: SoundId, atMs: number, durationMs: number, gain: number, pos?: Place, to?: Place): AudioCue =>
  ({ kind: 'audio', sound, atMs, durationMs, gain, ...(pos ? { pos } : {}), ...(to ? { to } : {}) });
/** A placed sound (3D), optionally travelling from `pos` to `to`. */
const p = a;

/** How long the creature takes to come at the lens; the stingers hit exactly this far in (scripts/build-sfx.py RUSH). */
export const RUSH_MS = 380;

/**
 * The end of every jumpscare, starting at `at` (the end of the silence): the stinger and the rush together, the hit
 * RUSH_MS later with one red flash and the knock, the hold, then a hard cut to black with silence after it.
 * `creature` is the visual that carries the creature (crawler, lowlight or approach), kept on screen until the cut.
 */
function hit(at: number, sting: RecordedId, creature?: VisualEffect): Cue[] {
  const ms = RECORDED[sting].ms;
  return [
    a(sting, at, ms, 1),
    v('scare', at, ms),
    ...(creature === 'approach' ? [v('approach', at, ms)] : []),
    flash(at + RUSH_MS),
    v('jolt', at + RUSH_MS, 350),
    v('blackout', at + ms, 600),
    { kind: 'silence', atMs: at + ms, durationMs: 600 },
  ];
}

/**
 * An ambush hit: NO silence before it, no rush. At `at` the creature is simply at the lens (of whichever camera is on
 * screen) with the instant stinger, one red flash, the whole screen blazing, the knock; then the cut to black.
 * `early` puts the creature on screen that long before the scream (the camera cut: you see it, then it screams).
 */
function ambushHit(at: number, sting: RecordedId, creature: 'ambush_face' | 'ambush_crawler', early = 0): Cue[] {
  const ms = RECORDED[sting].ms;
  return [
    v(creature, at - early, ms + early),
    a(sting, at, ms, 1),
    flash(at),
    v('radiance', at, 300),
    v('jolt', at, 350),
    v('blackout', at + ms, 500),
    { kind: 'silence', atMs: at + ms, durationMs: 500 },
  ];
}
function ambushReduced(at: number, sting: RecordedId, creature: 'ambush_face' | 'ambush_crawler', early = 0): Cue[] {
  const ms = RECORDED[sting].ms;
  return [v(creature, at - early, ms + early), a(sting, at, ms, 0.35), v('blackout', at + ms, 500)];
}

/**
 * A tour of the other cameras: each cut lasts ~1.3 s with a burst of static between, then back to CAM 01, where the
 * Watcher has come one step closer while you were looking elsewhere.
 */
function tourTake(cuts: readonly (readonly ['cam3' | 'cam4' | 'cam5', 0 | 1 | 2 | 3])[], soft = false): Cue[] {
  const out: Cue[] = [];
  let t = 0;
  for (const [cam, pose] of cuts) {
    out.push(cut(cam, t, 1300, pose), a('static', t, 160, soft ? 0.15 : 0.3));
    if (!soft) out.push(v('glitch', t, 140));
    t += 1300;
  }
  out.push(a('static', t, 160, soft ? 0.15 : 0.3), { kind: 'scene', atMs: t, watcher: 'closer' });
  if (!soft) out.push(v('glitch', t, 160));
  return out;
}

// The crawler: 0-1.3 s it comes along the corridor (ceiling, floor or wall, by take), a whisper, silence, the hit.
/** When the crawler's / the face's rush starts (the 3D feed stages the creature around these). */
export const CRAWL_HIT = 1650;
function crawlerTake(_take: number, sting: RecordedId): Cue[] {
  return [
    p('scuttle', 0, 1250, 1, 'front_far', 'above'),
    v('crawler', 0, CRAWL_HIT + RECORDED[sting].ms),
    p('whisper', 800, 350, 0.35, 'beside_left'),
    { kind: 'silence', atMs: 1250, durationMs: 400 },
    ...hit(CRAWL_HIT, sting),
  ];
}
function crawlerReduced(sting: RecordedId): Cue[] {
  return [
    p('scuttle', 0, 1250, 0.5, 'front_far', 'above'),
    v('crawler', 0, CRAWL_HIT + RECORDED[sting].ms),
    { kind: 'silence', atMs: 1250, durationMs: 400 },
    a(sting, CRAWL_HIT, RECORDED[sting].ms, 0.35),
    v('blackout', CRAWL_HIT + RECORDED[sting].ms, 600),
  ];
}
// The face: black, LOW LIGHT, wet breathing at the lens, an inhale beside you, a whisper, silence, the hit.
export const FACE_HIT = 3600;
function faceTake(sting: RecordedId): Cue[] {
  return [
    { kind: 'ambient', atMs: 0, level: 0 },
    v('lowlight', 0, FACE_HIT + RECORDED[sting].ms),
    p('breath_wet', 700, 2600, 0.55, 'center'),
    p('inhale', 2500, SAMPLE_MS.inhale, 0.7, 'beside_left'),
    p('whisper', 3050, 300, 0.3, 'beside_right'),
    { kind: 'silence', atMs: 3200, durationMs: 400 },
    ...hit(FACE_HIT, sting),
  ];
}
function faceReduced(sting: RecordedId): Cue[] {
  return [
    { kind: 'ambient', atMs: 0, level: 0.3 },
    v('lowlight', 0, FACE_HIT + RECORDED[sting].ms),
    p('breath_wet', 700, 2600, 0.35, 'center'),
    { kind: 'silence', atMs: 3200, durationMs: 400 },
    a(sting, FACE_HIT, RECORDED[sting].ms, 0.35),
    v('blackout', FACE_HIT + RECORDED[sting].ms, 600),
  ];
}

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
  // ---- The jumpscares ---------------------------------------------------------------------------------
  // Every scare ends the same way: silence, then a 380 ms RUSH (the creature comes at the lens, the stinger's rising
  // part), the HIT on the frame it fills the screen (one red flash, through the limiter), a ~0.6 s hold at lens
  // distance while it screams, and a hard cut to black. Each scare has several TAKES (different entries, faces and
  // sounds); the Horror Agent picks one at random and never the same take twice in a row.
  crawler_rush: {
    cues: crawlerTake(0, 'sting_crawler'),
    takes: [
      // 0: upside down along the ceiling, then it drops into the lens head first
      { cues: crawlerTake(0, 'sting_crawler'), reduced: crawlerReduced('sting_crawler') },
      // 1: low on the floor, then it rears up into the lens from below
      { cues: crawlerTake(1, 'sting_crawler_b'), reduced: crawlerReduced('sting_crawler_b') },
      // 2: sideways along the left wall, then it leaps across into the lens
      { cues: crawlerTake(2, 'sting_crawler_c'), reduced: crawlerReduced('sting_crawler_c') },
    ],
    reduced: crawlerReduced('sting_crawler'),
  },
  face_reveal: {
    cues: faceTake('sting_face'),
    takes: [
      // 0: the image creeps up and it is right there, smiling; it lunges the last few centimetres
      { cues: faceTake('sting_face'), reduced: faceReduced('sting_face') },
      // 1: the image creeps up and there is NOTHING there... then it comes in from the side
      { cues: faceTake('sting_face_b'), reduced: faceReduced('sting_face_b') },
    ],
    reduced: faceReduced('sting_face'),
  },
  the_approach: {
    // Darkness, heavy uneven footsteps coming closer, and each flash it is closer. The heart races.
    // A whisper beside you. Silence. It comes at you. Flashes at 0.6, 1.3, 2.0 and 3.0 s: at most 2 in any second.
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
      ...hit(2600, 'sting_approach', 'approach'),
      { kind: 'scene', atMs: 4750, watcher: 0, dark: 0.45 },
    ],
    reduced: [
      { kind: 'ambient', atMs: 0, level: 0.3 },
      { kind: 'scene', atMs: 0, dark: 0.7 },
      p('footsteps', 0, 2200, 0.5, 'front_far', 'front'),
      { kind: 'scene', atMs: 500, watcher: 2 },
      { kind: 'scene', atMs: 1200, watcher: 3 },
      { kind: 'scene', atMs: 1900, watcher: 4 },
      { kind: 'silence', atMs: 2250, durationMs: 350 },
      v('approach', 2600, RECORDED.sting_approach.ms),
      a('sting_approach', 2600, RECORDED.sting_approach.ms, 0.35),
      v('blackout', 2600 + RECORDED.sting_approach.ms, 700),
      { kind: 'scene', atMs: 4750, watcher: 0, dark: 0.45 },
    ],
  },
  // ---- Scares with NO tell (no whisper, no silence first): the pattern of the others stops being a warning ----
  ambush: {
    cues: ambushHit(500, 'sting_ambush', 'ambush_face'),
    takes: [
      // 0: nothing happens... and it is right there
      { cues: ambushHit(500, 'sting_ambush', 'ambush_face'), reduced: ambushReduced(500, 'sting_ambush', 'ambush_face') },
      // 1: the lights fail and flash once on an empty corridor; the second flash, it is in the lens
      { cues: [
        { kind: 'scene', atMs: 0, dark: 0.9 }, a('buzz', 0, 1300, 0.4, 'above'), flash(400),
        ...ambushHit(1100, 'sting_ambush_b', 'ambush_crawler'),
        { kind: 'scene', atMs: 2300, dark: 0.5 },
      ], reduced: [
        { kind: 'scene', atMs: 0, dark: 0.8 }, a('buzz', 0, 1300, 0.3, 'above'),
        ...ambushReduced(1100, 'sting_ambush_b', 'ambush_crawler'),
        { kind: 'scene', atMs: 2300, dark: 0.5 },
      ] },
      // 2: the tape tears for a moment, and in the tear it is there
      { cues: [v('glitch', 250, 300), a('static', 250, 250, 0.3), ...ambushHit(450, 'sting_ambush_c', 'ambush_face')],
        reduced: [a('static', 250, 250, 0.2), ...ambushReduced(450, 'sting_ambush_c', 'ambush_face')] },
    ],
    reduced: ambushReduced(500, 'sting_ambush', 'ambush_face'),
  },
  cam_ambush: {
    cues: [v('cam2', 0, 1100), a('static', 0, 200, 0.3), ...ambushHit(380, 'sting_ambush_b', 'ambush_crawler', 380)],
    takes: [
      // 0: the feed cuts to CAM 02... and it is already hanging right in front of that camera; then it screams
      { cues: [v('cam2', 0, 1100), a('static', 0, 200, 0.3), ...ambushHit(380, 'sting_ambush_b', 'ambush_crawler', 380)],
        reduced: [v('cam2', 0, 1100), ...ambushReduced(380, 'sting_ambush_b', 'ambush_crawler', 380)] },
      // 1: CAM 02 shows the corridor from behind: empty. The feed cuts back to CAM 01: it is at the lens
      { cues: [v('cam2', 0, 1700), a('static', 0, 200, 0.3), a('static', 1700, 150, 0.3),
        ...ambushHit(1700, 'sting_ambush', 'ambush_face')],
        reduced: [v('cam2', 0, 1700), ...ambushReduced(1700, 'sting_ambush', 'ambush_face')] },
      // 2: the feed cuts to the stairwell... and the face is already right in front of that camera
      { cues: [cut('cam3', 0, 1500, 0), a('static', 0, 200, 0.3), ...ambushHit(380, 'sting_ambush_c', 'ambush_face', 380)],
        reduced: [cut('cam3', 0, 1500, 0), ...ambushReduced(380, 'sting_ambush_c', 'ambush_face', 380)] },
    ],
    reduced: [v('cam2', 0, 1100), ...ambushReduced(380, 'sting_ambush_b', 'ambush_crawler', 380)],
  },
  standoff: {
    // The Watcher is suddenly right there, a metre from the lens: still, blank, its head tilting as if the camera
    // puzzles it. Nothing happens. Breathing. Then the crawler drops from the ceiling onto it and tears it away,
    // and turns to the lens and screams. (Flashes at 2.7 s and 3.1 s: 2 in that second.)
    cues: [
      { kind: 'scene', atMs: 0, dark: 0.75 },
      v('standoff', 0, 3100),
      p('breath_close', 400, 2200, 0.45, 'front'),
      v('snatch', 2700, 400),
      flash(2700),
      a('bone_crunch', 2700, 900, 0.9, 'above'),
      a('growl_beast', 2720, 800, 0.8, 'above'),
      ...ambushHit(3100, 'sting_ambush_b', 'ambush_crawler'),
      { kind: 'scene', atMs: 3100, watcher: 1, dark: 0.45 }, // it was dragged away... and it is back at the far end, watching
    ],
    reduced: [
      { kind: 'scene', atMs: 0, dark: 0.7 },
      v('standoff', 0, 3100),
      p('breath_close', 400, 2200, 0.3, 'front'),
      v('snatch', 2700, 400),
      a('bone_crunch', 2700, 900, 0.4, 'above'),
      ...ambushReduced(3100, 'sting_ambush_b', 'ambush_crawler'),
      { kind: 'scene', atMs: 3100, watcher: 1, dark: 0.45 }, // it was dragged away... and it is back at the far end, watching
    ],
  },
  // ---- The other cameras: the feed cycles through the facility, then back to CAM 01, where the Watcher has moved ----
  cam_tour: {
    cues: tourTake([[ 'cam3', 1 ], [ 'cam4', 2 ]]),
    takes: [
      // something at the bottom of the stairs, looking up; someone in the corner facing the wall; back: it is closer
      { cues: tourTake([['cam3', 1], ['cam4', 2]]), reduced: tourTake([['cam3', 1], ['cam4', 2]], true) },
      // the corner, the empty hall... the corner again: it has turned around and come closer
      { cues: tourTake([['cam4', 2], ['cam5', 0], ['cam4', 3]]), reduced: tourTake([['cam4', 2], ['cam5', 0], ['cam4', 3]], true) },
      // something far down the pale hallway; the stairwell, empty; the hallway again: it is much closer
      { cues: tourTake([['cam5', 1], ['cam3', 0], ['cam5', 3]]), reduced: tourTake([['cam5', 1], ['cam3', 0], ['cam5', 3]], true) },
    ],
    reduced: tourTake([['cam3', 1], ['cam4', 2]], true),
  },
  // ---- Overtime (only after pacing.overtimeMs: for visitors who will not blink) --------------------------
  surge: {
    // The lights surge, harsh and white, three times (0, 0.7 and 1.4 s: at most 2 in any second), and in between
    // the dark is darker. Bright light makes eyes want to close.
    cues: [
      { kind: 'scene', atMs: 0, dark: 0.85 },
      a('buzz', 0, 2200, 0.45, 'above'),
      flash(0), v('surge', 0, 450), v('radiance', 0, 400),
      flash(700), v('surge', 700, 450), v('radiance', 700, 400),
      flash(1400), v('surge', 1400, 450), v('radiance', 1400, 400),
      p('whisper', 1900, 400, 0.35, 'beside_left'),
      { kind: 'scene', atMs: 2400, dark: 0.5 },
    ],
    reduced: [
      { kind: 'scene', atMs: 0, dark: 0.7 },
      a('buzz', 0, 2200, 0.3, 'above'),
      { kind: 'scene', atMs: 2400, dark: 0.5 },
    ],
  },
  the_return: {
    // It came back. The lights die, fast footsteps, it is suddenly halfway down the corridor in a flash... silence.
    cues: [
      { kind: 'ambient', atMs: 0, level: 0.4 },
      { kind: 'scene', atMs: 0, dark: 0.95 },
      p('footsteps', 0, 1400, 1, 'front_far', 'front'),
      { kind: 'scene', atMs: 700, watcher: 3 },
      flash(800),
      { kind: 'silence', atMs: 1400, durationMs: 400 },
      ...hit(1800, 'sting_return', 'approach'),
      { kind: 'scene', atMs: 3950, watcher: 2, dark: 0.5 }, // it retreats halfway and stays there, watching
    ],
    reduced: [
      { kind: 'scene', atMs: 0, dark: 0.8 },
      p('footsteps', 0, 1400, 0.5, 'front_far', 'front'),
      { kind: 'scene', atMs: 700, watcher: 3 },
      { kind: 'silence', atMs: 1400, durationMs: 400 },
      v('approach', 1800, RECORDED.sting_return.ms),
      a('sting_return', 1800, RECORDED.sting_return.ms, 0.35),
      v('blackout', 1800 + RECORDED.sting_return.ms, 700),
      { kind: 'scene', atMs: 3950, watcher: 2, dark: 0.5 }, // it retreats halfway and stays there, watching
    ],
  },
};

/** Sound played by the agent when a run ends in a blink (not part of any Director event). */
export const ELIMINATION_SOUND: AudioCue = { kind: 'audio', sound: 'flatline', atMs: 0, durationMs: 1600, gain: 0.35 };

export const cueEnd = (c: Cue): number => (c.kind === 'ambient' || c.kind === 'scene' ? c.atMs : c.atMs + c.durationMs);
export const isSample = (s: SoundId): s is SampleId => s in SAMPLE_MS;
