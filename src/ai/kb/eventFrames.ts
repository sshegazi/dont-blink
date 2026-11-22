/**
 * Event frames: what each horror event IS, as structured knowledge (a frame per event). The
 * Knowledge Base turns these into facts; the Director and the Horror Agent use the same table
 * (scripts in src/agents/horror/horrorLibrary.ts).
 *
 * Glass encounter set (Phase 8.5, see docs/glass-encounter.md): a sealed corridor seen through an
 * observation window. Sounds come from far away or from the glass; the Hollow can appear in the pane
 * and STAYS there (persistent scene state). Three synthesized sound events from Phase 6 remain.
 */
export type EventCategory = 'audio' | 'visual' | 'hybrid' | 'silence';

/**
 * Family: what kind of encounter, for rules that span events.
 *  - distant:  something down the corridor (caster, latch). The window stays empty.
 *  - sighting: the Hollow appears in the pane, listening. Occupies the pane.
 *  - contact:  the Hollow presses against the glass. Once per run; occupies the pane.
 *  - voice / silence: synthesized sound events kept from Phase 6.
 */
export type EventFamily = 'distant' | 'sighting' | 'contact' | 'voice' | 'silence';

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
  /** Quiet needed after this event ends before anything else may start: the room settles. */
  settleMs: number;
}

/** Once-per-run events use an effectively infinite cooldown. */
export const ONCE_PER_RUN = 24 * 3600 * 1000;

export const EVENT_FRAMES: readonly EventFrame[] = [
  { id: 'caster',          name: 'Caster settles (far left)',   category: 'audio',   family: 'distant',  intensity: 1, baseStrain: 0.05, durationMs: 3000, cooldownMs: 14_000, minThreat: 0, settleMs: 1500 },
  { id: 'latch',           name: 'Far latch (lamp dips)',       category: 'hybrid',  family: 'distant',  intensity: 1, baseStrain: 0.07, durationMs: 2000, cooldownMs: 14_000, minThreat: 0, settleMs: 2500 },
  { id: 'whisper',         name: 'Unexpected whisper',          category: 'audio',   family: 'voice',    intensity: 1, baseStrain: 0.06, durationMs: 3500, cooldownMs: 16_000, minThreat: 0, settleMs: 1000 },
  { id: 'silence',         name: 'The room goes silent',        category: 'silence', family: 'silence',  intensity: 1, baseStrain: 0.03, durationMs: 4000, cooldownMs: 12_000, minThreat: 0, settleMs: 0 },
  { id: 'sighting_silent', name: 'Quiet sighting (silent)',     category: 'visual',  family: 'sighting', intensity: 2, baseStrain: 0.13, durationMs: 3000, cooldownMs: 30_000, minThreat: 1, settleMs: 2000 },
  { id: 'sighting_breath', name: 'Quiet sighting (one breath)', category: 'hybrid',  family: 'sighting', intensity: 2, baseStrain: 0.16, durationMs: 4500, cooldownMs: 30_000, minThreat: 1, settleMs: 2500 },
  { id: 'distorted_voice', name: 'Distorted voice',             category: 'audio',   family: 'voice',    intensity: 2, baseStrain: 0.12, durationMs: 3000, cooldownMs: 18_000, minThreat: 1, settleMs: 2000 },
  { id: 'close_contact',   name: 'Close contact at the glass',  category: 'hybrid',  family: 'contact',  intensity: 3, baseStrain: 0.32, durationMs: 4000, cooldownMs: ONCE_PER_RUN, minThreat: 3, settleMs: 6000 },
];

export const frameOf = (id: string): EventFrame | undefined => EVENT_FRAMES.find((f) => f.id === id);
