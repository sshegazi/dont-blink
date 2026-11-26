import type { EventBus } from '../../core/eventBus';
import { systemClock, type Clock } from '../../core/clock';
import { DEFAULT_SETTINGS, type Settings } from '../../core/config';
import type { ThreatLevel } from '../../core/events';
import { EVENT_FRAMES } from '../../ai/kb/eventFrames';
import { HORROR_SCRIPTS, ELIMINATION_SOUND, type Cue, type VisualEffect, type WatcherDistance } from './horrorLibrary';
import { FlashLimiter } from './flashLimiter';
import { realScheduler, type Scheduler } from './scheduler';
import type { AudioOutput, Where } from './audio';
import { AmbienceDirector, type AmbientPlay } from './ambienceDirector';
import { placeOf } from './space';

/** One visual cue on screen right now. The UI (HorrorLayer) draws these. */
export interface ActiveVisual {
  key: number;
  effect: VisualEffect;
  /** 'soft' = reduced-effects or flash-limited version: slow fades, no brightness jumps, no shaking. */
  variant: 'full' | 'soft';
  flash: boolean;
  durationMs: number;
  /** Which take of the event is playing (0 for events with one version): the 3D feed stages each take differently. */
  take: number;
  /** For the other cameras: where that room's figure is (VisualCue.pose). */
  pose?: number;
}

export type HorrorOutcome = 'played' | 'cancelled' | 'rejected' | 'preview';
export interface HorrorLogEntry {
  id: number;
  eventId: string;
  name: string;
  survivalMs: number;
  outcome: HorrorOutcome;
  detail: string;
}

/** The persistent scene: how close the Watcher stands, and the darkness. Reset when a run ends. */
export interface SceneState { watcher: WatcherDistance; dark: number }
export const EMPTY_SCENE: SceneState = { watcher: 0, dark: 0 };

/** Outside the climax the Watcher never comes closer than this (3 = a few metres away). */
const MAX_WATCHER_OUTSIDE_CLIMAX = 3;
/** The Watcher creeps one step on a near-blink at most this often (survival time). */
const CREEP_GAP_MS = 6000;

export interface HorrorSnapshot {
  scene: SceneState;
  active: boolean;
  paused: boolean;
  current: { eventId: string; name: string; durationMs: number; preview: boolean } | null;
  visuals: ActiveVisual[];
  log: HorrorLogEntry[];
  flashes: { shown: number; softened: number };
  ambient: number;
  /** 0..1: drives the heartbeat and the tension layers. */
  tension: number;
  /** The last incidental sounds from the ambience layer. */
  ambience: readonly AmbientPlay[];
}

export interface HorrorDeps {
  survivalMs: () => number;
  audio: AudioOutput;
  scheduler?: Scheduler;
  /** Monotonic clock for the flash limiter. */
  clock?: Clock;
  /** Live player options (the reduce-effects checkbox). */
  effects?: () => { reduced: boolean };
  settings?: Settings['horror'];
  /** Randomness for the incidental ambience (seedable in tests). */
  random?: () => number;
  /** The incidental ambience layer (default on; tests of single events switch it off). */
  ambience?: boolean;
}

const RANK: Record<ThreatLevel, 0 | 1 | 2 | 3> = { CALM: 0, UNEASY: 1, DANGER: 2, CRITICAL: 3 };
/** A near-blink makes the heart jump; the jump fades over about 6 s. */
const SPIKE = 0.18;

/** Background drone level per threat tier: the room gets louder as the run goes on. */
const AMBIENT_BY_THREAT: Record<ThreatLevel, number> = { CALM: 0.85, UNEASY: 0.95, DANGER: 1.05, CRITICAL: 1.15 };

/**
 * Horror Agent: the EXECUTOR. The Director chooses an event; this agent plays it.
 *
 * Percepts: HORROR_EVENT_SELECTED, PHASE_CHANGED, THREAT_LEVEL_CHANGED, TRACKING_LOST, FACE_DETECTED.
 * Actions:  the persistent scene (the Watcher's distance, the darkness) and SCENE_CHANGED,
 *           transient visual cues, sounds, room-tone level, HORROR_EVENT_STARTED / _COMPLETED.
 *
 * Its own safety rules (it never trusts the selector blindly):
 *  - one event at a time; an event still cooling down is rejected (the Knowledge Base already
 *    forbids both, this is defense in depth);
 *  - every flash goes through the FlashLimiter (max N per second), reduced effects never flash;
 *  - tracking loss cancels the running event and silences the room (effects freeze with the timer);
 *  - leaving the run (blink, voided run) cancels everything at once, stops sounds and clears the room;
 *  - reduced effects play the event's gentler script when it has one (no flashes, softer screams).
 *
 * The gameplay hook: while the Watcher stands in the corridor, each time the player's eyes START
 * to close (EYES_CLOSED_CANDIDATE, a near-blink), it is one step closer when they open them.
 * The monster is tied to the one rule of the game: do not close your eyes.
 * It never touches blink handling: that is the Orchestrator's fast path.
 */
export class HorrorAgent {
  private active = false;
  private paused = false;
  private scene: SceneState = EMPTY_SCENE;
  private sceneBeforePreview: SceneState | null = null;
  private threat: ThreatLevel = 'CALM';
  private ambientOverride: number | null = null;
  private current: { eventId: string; name: string; durationMs: number; preview: boolean; startedAt: number } | null = null;
  private cancels: (() => void)[] = [];
  private stops: (() => void)[] = [];
  private visuals: ActiveVisual[] = [];
  private lastStart = new Map<string, number>();
  private lastTake = new Map<string, number>();
  private take = 0;
  private pick: () => number;
  private lastCreep = -Infinity;
  private log: HorrorLogEntry[] = [];
  private flashes = { shown: 0, softened: 0 };
  private seq = 0;
  private logSeq = 0;
  private limiter: FlashLimiter;
  private scheduler: Scheduler;
  private clock: Clock;
  private effects: () => { reduced: boolean };
  private settings: Settings['horror'];
  private listeners = new Set<() => void>();
  private snap!: HorrorSnapshot;
  private ambience: AmbienceDirector;
  private spike = 0;
  private tensionTick: (() => void) | null = null;

  constructor(private bus: EventBus, private deps: HorrorDeps) {
    this.scheduler = deps.scheduler ?? realScheduler;
    this.clock = deps.clock ?? systemClock;
    this.effects = deps.effects ?? (() => ({ reduced: false }));
    this.pick = deps.random ?? Math.random;
    this.settings = deps.settings ?? DEFAULT_SETTINGS.horror;
    this.limiter = new FlashLimiter(this.settings.maxFlashesPerSecond);
    this.ambience = new AmbienceDirector({
      scheduler: this.scheduler,
      random: deps.random ?? Math.random,
      survivalMs: deps.survivalMs,
      state: () => ({ active: this.active, paused: this.paused, busy: this.current !== null, threatRank: RANK[this.threat], watcher: this.scene.watcher }),
      play: (sound, gain, ms, where) => this.deps.audio.play(sound, gain * this.settings.intensityScale, ms, where),
    });

    bus.on('PHASE_CHANGED', ({ from, to }) => {
      if (to === 'ACTIVE') this.begin();
      else if (from === 'ACTIVE') this.end(to === 'ELIMINATED');
    });
    bus.on('THREAT_LEVEL_CHANGED', ({ to }) => { this.threat = to; this.applyAmbient(); this.publish(); });
    bus.on('TRACKING_LOST', () => {
      if (!this.active || this.paused) return;
      this.paused = true;
      this.ambience.hush();
      this.finish('cancelled', 'tracking lost: effects frozen');
      this.applyAmbient();
      this.publish();
    });
    bus.on('FACE_DETECTED', () => {
      if (!this.active || !this.paused) return;
      this.paused = false;
      this.applyAmbient();
      this.publish();
    });
    bus.on('HORROR_EVENT_SELECTED', ({ eventId }) => this.play(eventId, false));
    bus.on('EYES_CLOSED_CANDIDATE', () => this.creep());
    this.publish();
  }

  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = (): HorrorSnapshot => this.snap;

  /**
   * Operator preview from the AI Control Center: plays an event outside a run so it can be checked
   * by eye and ear. It sends nothing on the bus, so the Knowledge Base and Director never see it.
   */
  preview(eventId: string): boolean {
    return this.play(eventId, true);
  }

  // ---- internals ------------------------------------------------------------------
  private begin(): void {
    this.cancelAll();
    this.setScene(EMPTY_SCENE, true);
    this.active = true;
    this.paused = false;
    this.threat = 'CALM';
    this.lastStart.clear();
    this.lastCreep = -Infinity;
    this.log = [];
    this.flashes = { shown: 0, softened: 0 };
    this.spike = 0;
    if (this.deps.ambience !== false) this.ambience.start();
    this.tensionTick?.();
    const tick = () => { this.spike *= 0.82; this.applyAmbient(); this.publish(); this.tensionTick = this.scheduler.after(1000, tick); };
    this.tensionTick = this.scheduler.after(1000, tick);
    this.applyAmbient();
    this.publish();
  }

  private end(eliminated: boolean): void {
    this.finish('cancelled', 'run ended');
    this.ambience.stop();
    this.tensionTick?.();
    this.tensionTick = null;
    this.spike = 0;
    this.active = false;
    this.paused = false;
    this.setScene(EMPTY_SCENE, true);
    this.applyAmbient();
    if (eliminated) {
      const s = ELIMINATION_SOUND;
      this.deps.audio.play(s.sound, s.gain * this.settings.intensityScale, s.durationMs);
    }
    this.publish();
  }

  private play(eventId: string, preview: boolean): boolean {
    const frame = EVENT_FRAMES.find((f) => f.id === eventId);
    const script = HORROR_SCRIPTS[eventId];
    const name = frame?.name ?? eventId;
    const reject = (why: string) => { this.record(eventId, name, 'rejected', why); this.publish(); return false; };

    if (!frame || !script) return reject('unknown event');
    if (preview && this.active) return reject('preview is disabled during a run');
    if (!preview && !this.active) return reject('no run in progress');
    if (!preview && this.paused) return reject('tracking lost');
    if (this.current) return reject(`busy: ${this.current.name} is still playing`);
    const now = this.deps.survivalMs();
    const last = this.lastStart.get(eventId);
    if (!preview && last !== undefined && now - last < frame.cooldownMs) {
      return reject(`cooling down (${Math.ceil((frame.cooldownMs - (now - last)) / 1000)} s left)`);
    }

    if (!preview) this.lastStart.set(eventId, now);
    else this.sceneBeforePreview = this.scene;
    // Several takes: pick one at random, never the one this event played last time (a scare seen twice is not a scare).
    let take = 0;
    if (script.takes && script.takes.length > 1) {
      const last = this.lastTake.get(eventId);
      const options = script.takes.map((_, i) => i).filter((i) => i !== last);
      take = options[Math.floor(this.pick() * options.length)] ?? options[0]!;
      this.lastTake.set(eventId, take);
    }
    this.take = take;
    const version = script.takes?.[take] ?? script;
    const cues = this.effects().reduced && version.reduced ? version.reduced : version.cues;
    this.current = { eventId, name, durationMs: frame.durationMs, preview, startedAt: now };
    if (!preview) this.bus.emit('HORROR_EVENT_STARTED', { eventId, durationMs: frame.durationMs });
    this.ambience.hush(); // incidental sounds never talk over an encounter
    this.cancels.push(this.scheduler.after(frame.durationMs, () => this.finish(preview ? 'preview' : 'played', '')));
    // Cues at 0 ms run now, in the same instant the event starts; later cues are scheduled.
    for (const cue of cues) {
      if (cue.atMs <= 0) this.runCue(cue);
      else this.cancels.push(this.scheduler.after(cue.atMs, () => this.runCue(cue)));
    }
    this.publish();
    return true;
  }

  private runCue(cue: Cue): void {
    if (!this.current) return;
    const reduced = this.effects().reduced;
    if (cue.kind === 'visual') {
      let flash = false;
      let variant: ActiveVisual['variant'] = reduced ? 'soft' : 'full';
      if (cue.flash) {
        this.limiter.setMax(this.settings.maxFlashesPerSecond); // Admin Mode may have lowered it
        if (!reduced && this.limiter.tryFlash(this.clock.now())) { flash = true; this.flashes.shown++; }
        else { variant = 'soft'; this.flashes.softened++; }
      }
      const v: ActiveVisual = { key: ++this.seq, effect: cue.effect, variant, flash, durationMs: cue.durationMs, take: this.take, ...(cue.pose !== undefined ? { pose: cue.pose } : {}) };
      this.visuals = [...this.visuals, v];
      this.cancels.push(this.scheduler.after(cue.durationMs, () => {
        this.visuals = this.visuals.filter((x) => x.key !== v.key);
        this.publish();
      }));
    } else if (cue.kind === 'audio') {
      // Reduced effects are handled by the event's gentler script (see play()).
      const where: Where | undefined = cue.pos
        ? { from: placeOf(cue.pos, this.scene.watcher), to: cue.to ? placeOf(cue.to, this.scene.watcher) : undefined }
        : undefined;
      this.stops.push(this.deps.audio.play(cue.sound, cue.gain * this.settings.intensityScale, cue.durationMs, where));
    } else if (cue.kind === 'silence') {
      this.deps.audio.silence(cue.durationMs);
    } else if (cue.kind === 'scene') {
      const next = { ...this.scene };
      if (cue.watcher === 'closer') {
        next.watcher = (next.watcher === 0 ? 1 : Math.min(MAX_WATCHER_OUTSIDE_CLIMAX, next.watcher + 1)) as WatcherDistance;
      } else if (cue.watcher !== undefined) next.watcher = cue.watcher;
      if (cue.dark !== undefined) next.dark = Math.max(0, Math.min(1, cue.dark));
      this.setScene(next, !this.current.preview);
    } else {
      this.ambientOverride = cue.level;
      this.applyAmbient();
    }
    this.publish();
  }

  /** Changes the persistent room. Announced on the bus during runs (previews stay local). */
  private setScene(next: SceneState, announce: boolean): void {
    const same = next.watcher === this.scene.watcher && next.dark === this.scene.dark;
    this.scene = next;
    if (!same && announce) this.bus.emit('SCENE_CHANGED', { ...next });
    if (!same) this.deps.audio.setTension(this.tension());
  }

  /** A near-blink while the Watcher is in the corridor: it is one step closer (never during an event). */
  private creep(): void {
    if (!this.active || this.paused || this.current) return;
    const w = this.scene.watcher;
    if (w < 1 || w >= MAX_WATCHER_OUTSIDE_CLIMAX) return;
    const now = this.deps.survivalMs();
    if (now - this.lastCreep < CREEP_GAP_MS) return;
    this.lastCreep = now;
    this.setScene({ ...this.scene, watcher: (w + 1) as WatcherDistance }, true);
    const g: ActiveVisual = { key: ++this.seq, effect: 'glitch', variant: this.effects().reduced ? 'soft' : 'full', flash: false, durationMs: 300, take: 0 };
    this.visuals = [...this.visuals, g];
    this.cancels.push(this.scheduler.after(300, () => { this.visuals = this.visuals.filter((x) => x.key !== g.key); this.publish(); }));
    this.stops.push(this.deps.audio.play('static', 0.25 * this.settings.intensityScale, 250));
    this.spike = Math.min(0.3, this.spike + SPIKE); // the heart jumps
    this.applyAmbient();
    this.record('near_blink', 'It moved while your eyes were closing', 'played', `watcher ${w} -> ${w + 1}`);
    this.publish();
  }

  /** Ends the current event (if any). Cancelled events stop their sounds immediately. */
  private finish(outcome: HorrorOutcome, detail: string): void {
    if (!this.current) return;
    const c = this.current;
    this.current = null;
    this.cancelAll(outcome === 'cancelled');
    this.record(c.eventId, c.name, outcome, detail);
    if (c.preview && this.sceneBeforePreview) {
      // Let the operator see the result for a moment, then restore the room.
      const restore = this.sceneBeforePreview;
      this.sceneBeforePreview = null;
      this.cancels.push(this.scheduler.after(2500, () => { if (!this.current && !this.active) { this.setScene(restore, false); this.publish(); } }));
    }
    if (!c.preview) this.bus.emit('HORROR_EVENT_COMPLETED', { eventId: c.eventId, cancelled: outcome === 'cancelled' });
    this.publish();
  }

  private cancelAll(stopSounds = true): void {
    this.cancels.forEach((c) => c());
    this.cancels = [];
    if (stopSounds) this.stops.forEach((s) => s());
    this.stops = [];
    this.visuals = [];
    this.ambientOverride = null;
    this.applyAmbient();
  }

  private ambientLevel(): number {
    if (this.paused) return 0;
    if (this.ambientOverride !== null) return this.ambientOverride;
    return this.active ? AMBIENT_BY_THREAT[this.threat] : 0;
  }

  /**
   * How dangerous it is right now, 0..1: the threat tier, how close the Watcher stands, the dark,
   * a jump after a near-blink, and a lift during the climax. Heard as the heartbeat and the layers.
   */
  private tension(): number {
    if (!this.active || this.paused) return 0;
    const climax = this.current && EVENT_FRAMES.find((f) => f.id === this.current!.eventId)?.family === 'climax' ? 0.2 : 0;
    const k = 0.15 + 0.2 * RANK[this.threat] + 0.05 * this.scene.watcher + 0.08 * this.scene.dark + this.spike + climax;
    return Math.round(Math.min(1, k) * 100) / 100;
  }

  private applyAmbient(): void {
    this.deps.audio.setAmbient(this.ambientLevel());
    this.deps.audio.setTension(this.tension());
  }

  private record(eventId: string, name: string, outcome: HorrorOutcome, detail: string): void {
    const entry = { id: ++this.logSeq, eventId, name, survivalMs: Math.round(this.deps.survivalMs()), outcome, detail };
    this.log = [...this.log, entry].slice(-40);
  }

  private publish(): void {
    const c = this.current;
    this.snap = {
      scene: this.scene,
      active: this.active,
      paused: this.paused,
      current: c ? { eventId: c.eventId, name: c.name, durationMs: c.durationMs, preview: c.preview } : null,
      visuals: this.visuals,
      log: this.log,
      flashes: { ...this.flashes },
      ambient: this.ambientLevel(),
      tension: this.tension(),
      ambience: this.ambience?.recent() ?? [],
    };
    this.listeners.forEach((l) => l());
  }
}
