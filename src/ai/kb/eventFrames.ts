/**
 * Event frames: what each horror event IS, as structured knowledge (a frame per event). The
 * Knowledge Base turns these into facts; the Director and the Horror Agent use the same table
 * (scripts in src/agents/horror/horrorLibrary.ts).
 *
 * Phase 10 (see docs/horror-design.md): the horror window is a live 3D camera feed of a corridor
 * in the facility. Three different creatures live there:
 *  - the WATCHER: a pale, mannequin-thin figure that stands at the end of the corridor and only
 *    ever comes closer, in jumps, when the lights fail or the player's eyes start to close;
 *  - the CRAWLER: a long, many-limbed thing that moves on the ceiling and rushes the camera;
 *  - the FACE: a human face that is wrong (black eyes, a jaw that keeps opening), revealed in the
 *    dark right in front of the camera.
 * The Watcher's distance and the darkness PERSIST between events.
 */
export type EventCategory = 'audio' | 'visual' | 'hybrid' | 'silence';

/**
 * Family: what kind of event, for rules that span several events.
 *  - ambient: sound and darkness only; nothing is seen.
 *  - watcher: the Watcher appears, steps closer, or something unfolds at the end of the corridor.
 *  - feed:    the camera itself: cuts to another camera, lights fail and flash.
 *  - scare:   a jumpscare (the crawler rush, the face in the dark).
 *  - climax:  the approach. Once per run.
 * Overtime (survival past pacing.overtimeMs) adds the light surges and the Watcher's return.
 */
export type EventFamily = 'ambient' | 'watcher' | 'feed' | 'scare' | 'climax';

export interface EventFrame {
  id: string;
  name: string;
  category: EventCategory;
  family: EventFamily;
  intensity: 1 | 2 | 3;
  baseStrain: number;
  durationMs: number;
  cooldownMs: number;
  /** Lowest threat rank (0 CALM .. 3 CRITICAL) at which this event may be used. */
  minThreat: 0 | 1 | 2 | 3;
  /** Quiet needed after this event ends before anything else may start. */
  settleMs: number;
}

/** Once-per-run events use an effectively infinite cooldown. */
export const ONCE_PER_RUN = 24 * 3600 * 1000;

export const EVENT_FRAMES: readonly EventFrame[] = [
  { id: 'silence',         name: 'Everything goes silent',         category: 'silence', family: 'ambient', intensity: 1, baseStrain: 0.03, durationMs: 4000, cooldownMs: 14_000, minThreat: 0, settleMs: 0 },
  { id: 'whisper',         name: 'Whispers',                       category: 'audio',   family: 'ambient', intensity: 1, baseStrain: 0.06, durationMs: 3500, cooldownMs: 16_000, minThreat: 0, settleMs: 500 },
  { id: 'footsteps',       name: 'Footsteps in the dark',          category: 'audio',   family: 'ambient', intensity: 1, baseStrain: 0.07, durationMs: 4500, cooldownMs: 18_000, minThreat: 0, settleMs: 1000 },
  { id: 'breathing',       name: 'Breathing, too close',           category: 'audio',   family: 'ambient', intensity: 1, baseStrain: 0.07, durationMs: 3200, cooldownMs: 18_000, minThreat: 0, settleMs: 1000 },
  { id: 'darken',          name: 'The lights dim',                 category: 'visual',  family: 'ambient', intensity: 1, baseStrain: 0.05, durationMs: 4000, cooldownMs: 26_000, minThreat: 0, settleMs: 0 },
  { id: 'false_alarm',     name: 'Rising dread, then nothing',     category: 'audio',   family: 'ambient', intensity: 1, baseStrain: 0.06, durationMs: 4500, cooldownMs: 30_000, minThreat: 1, settleMs: 1500 },
  { id: 'distorted_voice', name: 'A distorted voice',              category: 'audio',   family: 'ambient', intensity: 2, baseStrain: 0.16, durationMs: 3000, cooldownMs: 22_000, minThreat: 1, settleMs: 1500 },
  { id: 'watcher_appears', name: 'Someone at the end of the hall', category: 'visual',  family: 'watcher', intensity: 1, baseStrain: 0.12, durationMs: 3500, cooldownMs: 20_000, minThreat: 0, settleMs: 1500 },
  { id: 'watcher_step',    name: 'It is closer',                   category: 'hybrid',  family: 'watcher', intensity: 2, baseStrain: 0.15, durationMs: 2500, cooldownMs: 9_000, minThreat: 1, settleMs: 1500 },
  { id: 'unfold',          name: 'Something unfolds',              category: 'hybrid',  family: 'watcher', intensity: 2, baseStrain: 0.14, durationMs: 5000, cooldownMs: 30_000, minThreat: 1, settleMs: 2000 },
  { id: 'cam_cut',         name: 'Camera 2',                       category: 'hybrid',  family: 'feed',    intensity: 2, baseStrain: 0.13, durationMs: 3500, cooldownMs: 26_000, minThreat: 1, settleMs: 2000 },
  { id: 'cam_tour',        name: 'The other cameras',              category: 'visual',  family: 'feed',    intensity: 2, baseStrain: 0.16, durationMs: 4200, cooldownMs: 40_000, minThreat: 1, settleMs: 1000 },
  { id: 'flicker',         name: 'The lights fail',                category: 'visual',  family: 'feed',    intensity: 2, baseStrain: 0.15, durationMs: 3000, cooldownMs: 30_000, minThreat: 1, settleMs: 2500 },
  { id: 'crawler_rush',    name: 'The crawler',                    category: 'hybrid',  family: 'scare',   intensity: 3, baseStrain: 0.2, durationMs: 3800, cooldownMs: 20_000, minThreat: 2, settleMs: 1500 },
  { id: 'face_reveal',     name: 'Low light',                      category: 'hybrid',  family: 'scare',   intensity: 3, baseStrain: 0.3, durationMs: 5700, cooldownMs: 20_000, minThreat: 1, settleMs: 800 },
  { id: 'the_approach',    name: 'The approach (climax)',          category: 'hybrid',  family: 'climax',  intensity: 3, baseStrain: 0.27, durationMs: 4900, cooldownMs: ONCE_PER_RUN, minThreat: 2, settleMs: 1700 },
  // No-warning scares: no whisper, no silence first (so silence stops being a tell), and the camera-switch scares.
  { id: 'ambush',          name: 'It is just there',               category: 'hybrid',  family: 'scare',   intensity: 3, baseStrain: 0.13, durationMs: 2800, cooldownMs: 55_000, minThreat: 2, settleMs: 1200 },
  { id: 'cam_ambush',      name: 'Camera 2: it is already there',  category: 'hybrid',  family: 'scare',   intensity: 3, baseStrain: 0.13, durationMs: 3400, cooldownMs: 55_000, minThreat: 2, settleMs: 1200 },
  { id: 'standoff',        name: 'It watches. Something takes it.', category: 'hybrid', family: 'scare',   intensity: 3, baseStrain: 0.14, durationMs: 4800, cooldownMs: 60_000, minThreat: 2, settleMs: 1200 },
  // Overtime only (rule OVERTIME-ONLY): for the visitor who will not blink.
  { id: 'surge',           name: 'The lights surge',               category: 'visual',  family: 'feed',    intensity: 2, baseStrain: 0.16, durationMs: 2600, cooldownMs: 12_000, minThreat: 3, settleMs: 800 },
  { id: 'the_return',      name: 'It came back',                   category: 'hybrid',  family: 'scare',   intensity: 3, baseStrain: 0.17, durationMs: 4100, cooldownMs: 24_000, minThreat: 3, settleMs: 1200 },
];

export const frameOf = (id: string): EventFrame | undefined => EVENT_FRAMES.find((f) => f.id === id);
