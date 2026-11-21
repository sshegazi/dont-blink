/**
 * The horror event library as DATA (CLAUDE.md convention: events are entries, not hard-coded
 * branches). Each event in EVENT_FRAMES (src/ai/kb/eventFrames.ts) has one script here: a list of
 * timed cues. The Horror Agent plays the cues; the UI draws the visual ones; the audio engine
 * synthesizes the sounds. Adding an event = one frame + one script, no agent code changes.
 *
 * Every cue ends inside the frame's durationMs (checked by tests), so the time the Director and
 * Knowledge Base reason about is the time the player actually experiences.
 */
export type VisualEffect =
  | 'shadow'   // a tall figure drifts across the room behind the eye
  | 'static'   // analog TV noise over the screen
  | 'eye'      // an eye opens in a corner and watches
  | 'dim'      // the light drains and turns cold
  | 'face'     // a pale face appears for a moment
  | 'distort'  // the screen tears and shifts
  | 'red'      // red emergency light and a vitals warning
  | 'error'    // a fake system error window
  | 'scare';   // full-screen face (jumpscare)

export type SoundId =
  | 'whisper' | 'static' | 'voice' | 'stinger' | 'thump' | 'alarm' | 'error_beep' | 'flatline';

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
/** Sets the background drone level (0 = silent, 1 = normal) until the event ends. */
export interface AmbientCue {
  kind: 'ambient';
  atMs: number;
  level: number;
}
export type Cue = VisualCue | AudioCue | AmbientCue;

export const HORROR_SCRIPTS: Readonly<Record<string, readonly Cue[]>> = {
  shadow: [
    { kind: 'visual', effect: 'shadow', atMs: 0, durationMs: 3000 },
    { kind: 'ambient', atMs: 0, level: 0.6 },
  ],
  tv_static: [
    { kind: 'visual', effect: 'static', atMs: 0, durationMs: 2000 },
    { kind: 'audio', sound: 'static', atMs: 0, durationMs: 2000, gain: 0.35 },
  ],
  whisper: [
    { kind: 'audio', sound: 'whisper', atMs: 0, durationMs: 3500, gain: 0.55 },
    { kind: 'ambient', atMs: 0, level: 0.5 },
  ],
  silence: [
    { kind: 'ambient', atMs: 0, level: 0 },
  ],
  eye_corner: [
    { kind: 'visual', effect: 'eye', atMs: 0, durationMs: 2500 },
  ],
  atmosphere_shift: [
    { kind: 'visual', effect: 'dim', atMs: 0, durationMs: 5000 },
    { kind: 'ambient', atMs: 0, level: 1.6 },
  ],
  creepy_face: [
    { kind: 'visual', effect: 'face', atMs: 0, durationMs: 1200 },
    { kind: 'audio', sound: 'thump', atMs: 0, durationMs: 900, gain: 0.6 },
  ],
  screen_distortion: [
    { kind: 'visual', effect: 'distort', atMs: 0, durationMs: 2500 },
    { kind: 'audio', sound: 'static', atMs: 0, durationMs: 1200, gain: 0.25 },
  ],
  distorted_voice: [
    { kind: 'audio', sound: 'voice', atMs: 0, durationMs: 3000, gain: 0.5 },
    { kind: 'ambient', atMs: 0, level: 0.4 },
  ],
  red_warning: [
    // Two red pulses 0.8 s apart: 1.25 flashes per second, under the limit even back to back.
    { kind: 'visual', effect: 'red', atMs: 0, durationMs: 2000, flash: true },
    { kind: 'visual', effect: 'red', atMs: 800, durationMs: 1200, flash: true },
    { kind: 'audio', sound: 'alarm', atMs: 0, durationMs: 2000, gain: 0.3 },
  ],
  fake_error: [
    { kind: 'visual', effect: 'error', atMs: 0, durationMs: 3000 },
    { kind: 'audio', sound: 'error_beep', atMs: 0, durationMs: 400, gain: 0.4 },
    { kind: 'visual', effect: 'distort', atMs: 2200, durationMs: 800 },
  ],
  jumpscare: [
    { kind: 'ambient', atMs: 0, level: 0 },
    { kind: 'visual', effect: 'scare', atMs: 300, durationMs: 1200, flash: true },
    { kind: 'audio', sound: 'stinger', atMs: 300, durationMs: 1200, gain: 0.9 },
  ],
};

/** Sound played by the agent when a run ends in a blink (not part of any Director event). */
export const ELIMINATION_SOUND: AudioCue = { kind: 'audio', sound: 'flatline', atMs: 0, durationMs: 1600, gain: 0.35 };

export const cueEnd = (c: Cue): number => (c.kind === 'ambient' ? c.atMs : c.atMs + c.durationMs);
