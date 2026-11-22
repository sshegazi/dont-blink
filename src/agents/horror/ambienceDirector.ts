import type { SoundId, WatcherDistance } from './horrorLibrary';
import type { Vec3, Where } from './audio';
import { placeOf, randomAround } from './space';
import type { Scheduler } from './scheduler';

/**
 * The incidental layer: random sounds between encounters so that silence never feels safe.
 * Distant metal and doors, pipes, buzzing tubes, almost inaudible whispers and breathing behind
 * you, a radio, children laughing far away; and, while the Watcher stands in the corridor, its
 * clicking and wet breathing from where it is. Thunder rolls in now and then on its own timer.
 *
 * These are texture, not horror events: the Director does not choose them, they cause no strain
 * in the model, they never flash the screen, and they never play during an encounter, while
 * tracking is lost, or after the run. Randomness is injected (seedable), so tests can replay it.
 */
type Spot =
  | { kind: 'far' } | { kind: 'near' } | { kind: 'behind' } | { kind: 'beside' } | { kind: 'above' } | { kind: 'watcher' };

export interface AmbientSound {
  id: string;
  sound: SoundId;
  /** env: the building; psych: dread; creature: the Watcher (needs it present); presence: right beside you. */
  layer: 'env' | 'psych' | 'creature' | 'presence';
  gain: [number, number];
  spot: Spot;
  durationMs: number;
  cooldownMs: number;
  minThreat: 0 | 1 | 2 | 3;
  weight: number;
}

const far = { kind: 'far' } as const, near = { kind: 'near' } as const, behind = { kind: 'behind' } as const;
const beside = { kind: 'beside' } as const, above = { kind: 'above' } as const, watcher = { kind: 'watcher' } as const;

export const AMBIENT_POOL: readonly AmbientSound[] = [
  // the building
  { id: 'metal_far', sound: 'metal_far', layer: 'env', gain: [0.6, 0.9], spot: far, durationMs: 3900, cooldownMs: 14_000, minThreat: 0, weight: 3 },
  { id: 'door_far', sound: 'door_far', layer: 'env', gain: [0.6, 0.9], spot: far, durationMs: 4700, cooldownMs: 16_000, minThreat: 0, weight: 3 },
  { id: 'pipe_groan', sound: 'pipe_groan', layer: 'env', gain: [0.6, 0.8], spot: far, durationMs: 9000, cooldownMs: 26_000, minThreat: 0, weight: 2 },
  { id: 'door_creak', sound: 'door_creak', layer: 'env', gain: [0.4, 0.6], spot: near, durationMs: 1200, cooldownMs: 18_000, minThreat: 0, weight: 2 },
  { id: 'tube_buzz', sound: 'buzz', layer: 'env', gain: [0.25, 0.4], spot: above, durationMs: 1800, cooldownMs: 15_000, minThreat: 0, weight: 2 },
  { id: 'door_slam', sound: 'door_slam', layer: 'env', gain: [0.7, 1.0], spot: far, durationMs: 1900, cooldownMs: 30_000, minThreat: 1, weight: 2 },
  { id: 'metal_bang', sound: 'metal_bang', layer: 'env', gain: [0.5, 0.8], spot: far, durationMs: 2300, cooldownMs: 35_000, minThreat: 1, weight: 1 },
  // dread
  { id: 'whisper_behind', sound: 'whisper_echo', layer: 'psych', gain: [0.2, 0.3], spot: behind, durationMs: 7000, cooldownMs: 25_000, minThreat: 0, weight: 2 },
  { id: 'breath_behind', sound: 'breath_close', layer: 'psych', gain: [0.18, 0.28], spot: behind, durationMs: 6000, cooldownMs: 30_000, minThreat: 0, weight: 2 },
  { id: 'reversed_voices', sound: 'whisper_rev', layer: 'psych', gain: [0.2, 0.3], spot: near, durationMs: 6000, cooldownMs: 30_000, minThreat: 1, weight: 1 },
  { id: 'children', sound: 'laugh_far', layer: 'psych', gain: [0.35, 0.5], spot: far, durationMs: 6000, cooldownMs: 55_000, minThreat: 1, weight: 1 },
  { id: 'radio', sound: 'radio', layer: 'psych', gain: [0.3, 0.45], spot: near, durationMs: 3000, cooldownMs: 35_000, minThreat: 1, weight: 1 },
  // the Watcher, from where it stands
  { id: 'clicking', sound: 'click', layer: 'creature', gain: [0.4, 0.55], spot: watcher, durationMs: 2600, cooldownMs: 12_000, minThreat: 0, weight: 3 },
  { id: 'wet_breathing', sound: 'breath_wet', layer: 'creature', gain: [0.45, 0.65], spot: watcher, durationMs: 5000, cooldownMs: 14_000, minThreat: 0, weight: 3 },
  { id: 'bones', sound: 'bone_crunch', layer: 'creature', gain: [0.5, 0.7], spot: watcher, durationMs: 1100, cooldownMs: 25_000, minThreat: 1, weight: 1 },
  { id: 'snap', sound: 'bone_snap', layer: 'creature', gain: [0.5, 0.7], spot: watcher, durationMs: 760, cooldownMs: 30_000, minThreat: 2, weight: 1 },
  { id: 'growl', sound: 'growl_deep', layer: 'creature', gain: [0.4, 0.6], spot: watcher, durationMs: 4700, cooldownMs: 30_000, minThreat: 2, weight: 1 },
  // right beside you
  { id: 'inhale_beside', sound: 'inhale', layer: 'presence', gain: [0.5, 0.7], spot: beside, durationMs: 1070, cooldownMs: 45_000, minThreat: 2, weight: 1 },
];

export const THUNDER: readonly AmbientSound[] = [
  { id: 'thunder', sound: 'thunder', layer: 'env', gain: [0.7, 1.0], spot: above, durationMs: 13_000, cooldownMs: 0, minThreat: 0, weight: 1 },
  { id: 'thunder_far', sound: 'thunder_far', layer: 'env', gain: [0.6, 0.9], spot: far, durationMs: 15_600, cooldownMs: 0, minThreat: 0, weight: 1 },
];

/** Gap between incidental sounds by threat rank (ms): calmer = sparser. */
const GAP: readonly [number, number][] = [[5000, 11_000], [4000, 9000], [3200, 7500], [2500, 6000]];
/** Thunder: every 35-75 s. */
const THUNDER_GAP: [number, number] = [35_000, 75_000];

export interface AmbienceState { active: boolean; paused: boolean; busy: boolean; threatRank: 0 | 1 | 2 | 3; watcher: WatcherDistance }
export interface AmbienceDeps {
  scheduler: Scheduler;
  random: () => number;
  survivalMs: () => number;
  state: () => AmbienceState;
  play: (sound: SoundId, gain: number, durationMs: number, where: Where) => () => void;
}

export interface AmbientPlay { id: string; atMs: number; at: Vec3 }

export class AmbienceDirector {
  private timers: (() => void)[] = [];
  private stops: (() => void)[] = [];
  private last = new Map<string, number>();
  private lastId = '';
  private history: AmbientPlay[] = [];

  constructor(private deps: AmbienceDeps) {}

  /** The last few incidental sounds (for the Control Center and tests). */
  recent(): readonly AmbientPlay[] { return this.history; }

  start(): void {
    this.stop();
    this.last.clear();
    this.lastId = '';
    this.history = [];
    this.timers.push(this.deps.scheduler.after(this.between(GAP[0]!), () => this.tick()));
    this.timers.push(this.deps.scheduler.after(this.between(THUNDER_GAP) * 0.6, () => this.thunder()));
  }

  /** Stops the timers and silences anything still playing (run over). */
  stop(): void {
    this.timers.forEach((c) => c());
    this.timers = [];
    this.hush();
  }

  /** Silences what is playing now, keeping the timers (tracking lost, an encounter starts). */
  hush(): void {
    this.stops.forEach((s) => s());
    this.stops = [];
  }

  private between([a, b]: readonly [number, number]): number { return a + this.deps.random() * (b - a); }

  private quiet(): boolean {
    const s = this.deps.state();
    return !s.active || s.paused || s.busy;
  }

  private tick(): void {
    const s = this.deps.state();
    if (!s.active) return;
    if (!this.quiet()) {
      const now = this.deps.survivalMs();
      const ok = AMBIENT_POOL.filter((a) =>
        a.minThreat <= s.threatRank && a.id !== this.lastId &&
        (a.layer !== 'creature' || s.watcher > 0) &&
        now - (this.last.get(a.id) ?? -Infinity) >= a.cooldownMs);
      const pick = this.weighted(ok);
      if (pick) this.fire(pick, s.watcher);
    }
    // Busy or paused: try again soon. Otherwise wait a random gap for this threat level.
    const gap = this.quiet() ? 1500 : this.between(GAP[s.threatRank]!);
    this.timers.push(this.deps.scheduler.after(gap, () => this.tick()));
  }

  private thunder(): void {
    const s = this.deps.state();
    if (!s.active) return;
    if (!this.quiet()) this.fire(THUNDER[this.deps.random() < 0.55 ? 0 : 1]!, s.watcher);
    this.timers.push(this.deps.scheduler.after(this.quiet() ? 4000 : this.between(THUNDER_GAP), () => this.thunder()));
  }

  private weighted(list: readonly AmbientSound[]): AmbientSound | undefined {
    const total = list.reduce((t, a) => t + a.weight, 0);
    let r = this.deps.random() * total;
    for (const a of list) { r -= a.weight; if (r < 0) return a; }
    return list.at(-1);
  }

  private where(spot: Spot, watcherAt: WatcherDistance): Vec3 {
    const r = this.deps.random;
    switch (spot.kind) {
      case 'far': return randomAround(r, 6, 11, 0.4);
      case 'near': return randomAround(r, 2, 4, 0.4);
      case 'behind': return { x: (r() - 0.5) * 1.6, y: 0.2, z: 1.4 + r() * 1.2 };
      case 'beside': return placeOf(r() < 0.5 ? 'beside_left' : 'beside_right');
      case 'above': return { x: (r() - 0.5) * 6, y: 3 + r() * 2, z: -2 - r() * 6 };
      case 'watcher': return placeOf('watcher', watcherAt);
    }
  }

  private fire(a: AmbientSound, watcherAt: WatcherDistance): void {
    const now = this.deps.survivalMs();
    const at = this.where(a.spot, watcherAt);
    const gain = this.between(a.gain);
    const stop = this.deps.play(a.sound, gain, a.durationMs, { from: at });
    this.stops.push(stop);
    this.timers.push(this.deps.scheduler.after(a.durationMs + 50, () => { this.stops = this.stops.filter((x) => x !== stop); }));
    this.last.set(a.id, now);
    if (!a.id.startsWith('thunder')) this.lastId = a.id;
    this.history = [...this.history, { id: a.id, atMs: Math.round(now), at }].slice(-12);
  }
}
