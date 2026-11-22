/**
 * Event frames: what each horror event IS, as structured knowledge (a frame per event). The
 * Knowledge Base turns these into facts; the Director and the Horror Agent use the same table
 * (scripts in src/agents/horror/horrorLibrary.ts).
 *
 * The gate (Phase 8.6, see docs/horror-design.md): the player stares at a rusted iron gate over
 * darkness. Atmosphere builds (wind, whispers, breathing, shadows and eyes behind the bars, the
 * screen darkening), the gate rattles and creaks, lights flicker, a face flashes at the bars, and
 * once per run the climax: the gate bursts open, something tall crawls out fast and leaps.
 * The gate's state and the darkness PERSIST between events.
 */
export type EventCategory = 'audio' | 'visual' | 'hybrid' | 'silence';

/**
 * Family: what kind of event, for rules that span several events.
 *  - ambient: wind, whispers, silence, darkness, voice. Nothing visible at the gate.
 *  - shadow:  something moves, breathes or watches behind the bars.
 *  - gate:    the gate itself rattles or creaks open.
 *  - lights:  the lights fail and flash.
 *  - scare:   a face flashes at the bars with a scream.
 *  - climax:  the crawl. Once per run.
 */
export type EventFamily = 'ambient' | 'shadow' | 'gate' | 'lights' | 'scare' | 'climax';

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
  { id: 'wind',            name: 'Wind through the gate',    category: 'audio',   family: 'ambient', intensity: 1, baseStrain: 0.04, durationMs: 5000, cooldownMs: 16_000, minThreat: 0, settleMs: 0 },
  { id: 'whisper',         name: 'Whispers',                 category: 'audio',   family: 'ambient', intensity: 1, baseStrain: 0.06, durationMs: 3500, cooldownMs: 14_000, minThreat: 0, settleMs: 500 },
  { id: 'silence',         name: 'Everything goes silent',   category: 'silence', family: 'ambient', intensity: 1, baseStrain: 0.03, durationMs: 4000, cooldownMs: 14_000, minThreat: 0, settleMs: 0 },
  { id: 'darken',          name: 'The screen darkens',       category: 'visual',  family: 'ambient', intensity: 1, baseStrain: 0.05, durationMs: 4000, cooldownMs: 24_000, minThreat: 0, settleMs: 0 },
  { id: 'shadow_pass',     name: 'A shadow behind the bars', category: 'hybrid',  family: 'shadow',  intensity: 1, baseStrain: 0.08, durationMs: 4000, cooldownMs: 12_000, minThreat: 0, settleMs: 1000 },
  { id: 'breathing',       name: 'Breathing in the dark',    category: 'audio',   family: 'shadow',  intensity: 1, baseStrain: 0.07, durationMs: 3200, cooldownMs: 18_000, minThreat: 0, settleMs: 1000 },
  { id: 'eyes',            name: 'Eyes in the dark',         category: 'hybrid',  family: 'shadow',  intensity: 2, baseStrain: 0.10, durationMs: 3200, cooldownMs: 16_000, minThreat: 0, settleMs: 1500 },
  { id: 'distorted_voice', name: 'Distorted voice',          category: 'audio',   family: 'ambient', intensity: 2, baseStrain: 0.11, durationMs: 3000, cooldownMs: 20_000, minThreat: 1, settleMs: 1500 },
  { id: 'gate_rattle',     name: 'The gate rattles',         category: 'hybrid',  family: 'gate',    intensity: 2, baseStrain: 0.13, durationMs: 1800, cooldownMs: 16_000, minThreat: 1, settleMs: 2500 },
  { id: 'gate_creak',      name: 'The gate creaks open',     category: 'hybrid',  family: 'gate',    intensity: 2, baseStrain: 0.14, durationMs: 4000, cooldownMs: 30_000, minThreat: 1, settleMs: 2000 },
  { id: 'flicker',         name: 'Lights fail and flash',    category: 'visual',  family: 'lights',  intensity: 2, baseStrain: 0.15, durationMs: 3000, cooldownMs: 32_000, minThreat: 1, settleMs: 2500 },
  { id: 'face_flash',      name: 'A face at the bars',       category: 'hybrid',  family: 'scare',   intensity: 3, baseStrain: 0.24, durationMs: 2200, cooldownMs: 40_000, minThreat: 1, settleMs: 5000 },
  { id: 'the_crawl',       name: 'The crawl (climax)',       category: 'hybrid',  family: 'climax',  intensity: 3, baseStrain: 0.27, durationMs: 5500, cooldownMs: ONCE_PER_RUN, minThreat: 2, settleMs: 4000 },
];

export const frameOf = (id: string): EventFrame | undefined => EVENT_FRAMES.find((f) => f.id === id);
