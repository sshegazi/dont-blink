import type { SoundId } from './horrorLibrary';

/**
 * What the Horror Agent needs from a sound system. The real one (webAudioEngine.ts) synthesizes
 * everything with the Web Audio API, so the game ships no audio files. Tests use a recorder.
 */
export interface AudioOutput {
  /** Starts a sound. Returns a function that stops it early (with a short fade, no click). */
  play(sound: SoundId, gain: number, durationMs: number): () => void;
  /** Background drone: 0 silent, 1 normal. Ramps smoothly. */
  setAmbient(level: number): void;
  /** Master volume 0..1 (already clamped to the safe maximum by the game store). */
  setMaster(volume: number): void;
  /** Browsers block sound until the user interacts with the page; call from a click or key press. */
  unlock(): void;
  /** Loads the recorded samples and the room tone. Resolves when done (or when loading failed). */
  preload(): Promise<void>;
  /** 'ready' once samples are decoded; 'fallback' if they could not be loaded (synthesized only). */
  readonly status: 'loading' | 'ready' | 'fallback';
}

/** Silent stand-in: used when the browser has no Web Audio (and in jsdom). */
export class NullAudio implements AudioOutput {
  play(): () => void { return () => {}; }
  setAmbient(): void {}
  setMaster(): void {}
  unlock(): void {}
  readonly status = 'fallback' as const;
  preload(): Promise<void> { return Promise.resolve(); }
}
