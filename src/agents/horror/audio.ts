import type { SoundId } from './horrorLibrary';

/** A position around the listener, in metres. The player faces -z (the screen); +z is behind them. */
export interface Vec3 { x: number; y: number; z: number }
/** Where a one-shot comes from, and optionally where it travels to over its duration. */
export interface Where { from: Vec3; to?: Vec3 }

/**
 * What the Horror Agent needs from a sound system. The real one is webAudioEngine.ts (recorded CC0
 * clips plus synthesis, mixed in layers, placed in 3D). Tests use a recorder.
 */
export interface AudioOutput {
  /** Starts a sound, optionally placed in 3D. Returns a function that stops it early (short fade, no click). */
  play(sound: SoundId, gain: number, durationMs: number, where?: Where): () => void;
  /** Background bed: 0 silent, 1 normal. Ramps smoothly. */
  setAmbient(level: number): void;
  /**
   * How dangerous it is right now, 0..1. Drives the heartbeat (faster and louder), the electrical
   * layer and, near the top, the final-moments layer (distorted voices, industrial noise).
   */
  setTension(level: number): void;
  /** Sudden complete silence for durationMs: everything except jumpscare stingers cuts out at once. */
  silence(durationMs: number): void;
  /** Master volume 0..1 (already clamped to the safe maximum by the game store). */
  setMaster(volume: number): void;
  /** Browsers block sound until the user interacts with the page; call from a click or key press. */
  unlock(): void;
  /** Loads the recorded clips. Resolves when done (or when loading failed). */
  preload(): Promise<void>;
  /** 'ready' once samples are decoded; 'fallback' if they could not be loaded (synthesized only). */
  readonly status: 'loading' | 'ready' | 'fallback';
}

/** Silent stand-in: used when the browser has no Web Audio (and in jsdom). */
export class NullAudio implements AudioOutput {
  play(): () => void { return () => {}; }
  setAmbient(): void {}
  setTension(): void {}
  silence(): void {}
  setMaster(): void {}
  unlock(): void {}
  readonly status = 'fallback' as const;
  preload(): Promise<void> { return Promise.resolve(); }
}
