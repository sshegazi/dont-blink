/**
 * Frame-based representation of the horror actions. One frame = one kind of event, with named slots.
 * The Knowledge Base turns these into facts; the Director and the Horror Agent use the same table
 * (scripts in src/agents/horror/horrorLibrary.ts), so there is exactly one definition of what an event is.
 *
 * baseStrain is a design assumption: how much "blink pressure" the event adds (0..1 scale). It is
 * not a measured value.
 */
export type EventCategory = 'audio' | 'visual' | 'hybrid' | 'silence';
export interface EventFrame {
  id: string;
  name: string;
  category: EventCategory;
  intensity: 1 | 2 | 3;
  baseStrain: number;
  durationMs: number;
  cooldownMs: number;
  /** Lowest threat rank (0 CALM .. 3 CRITICAL) at which this event may be used. */
  minThreat: 0 | 1 | 2 | 3;
}

export const EVENT_FRAMES: readonly EventFrame[] = [
  { id: 'shadow',            name: 'Shadow in the background', category: 'visual',  intensity: 1, baseStrain: 0.06, durationMs: 3000, cooldownMs: 10_000, minThreat: 0 },
  { id: 'tv_static',         name: 'Analog television static', category: 'visual',  intensity: 1, baseStrain: 0.07, durationMs: 2000, cooldownMs: 9_000,  minThreat: 0 },
  { id: 'whisper',           name: 'Unexpected whisper',       category: 'audio',   intensity: 1, baseStrain: 0.06, durationMs: 3500, cooldownMs: 9_000,  minThreat: 0 },
  { id: 'silence',           name: 'Unexpected silence',       category: 'silence', intensity: 1, baseStrain: 0.02, durationMs: 4000, cooldownMs: 8_000,  minThreat: 0 },
  { id: 'eye_corner',        name: 'Eye in the corner',        category: 'visual',  intensity: 1, baseStrain: 0.08, durationMs: 2500, cooldownMs: 11_000, minThreat: 0 },
  { id: 'atmosphere_shift',  name: 'Atmosphere change',        category: 'hybrid',  intensity: 1, baseStrain: 0.05, durationMs: 5000, cooldownMs: 20_000, minThreat: 0 },
  { id: 'creepy_face',       name: 'Creepy face',              category: 'visual',  intensity: 2, baseStrain: 0.14, durationMs: 1200, cooldownMs: 15_000, minThreat: 1 },
  { id: 'screen_distortion', name: 'Screen distortion',        category: 'visual',  intensity: 2, baseStrain: 0.10, durationMs: 2500, cooldownMs: 12_000, minThreat: 1 },
  { id: 'distorted_voice',   name: 'Distorted voice',          category: 'audio',   intensity: 2, baseStrain: 0.12, durationMs: 3000, cooldownMs: 14_000, minThreat: 1 },
  { id: 'red_warning',       name: 'Red visual warning',       category: 'visual',  intensity: 2, baseStrain: 0.10, durationMs: 2000, cooldownMs: 14_000, minThreat: 1 },
  { id: 'fake_error',        name: 'Fake system error',        category: 'visual',  intensity: 2, baseStrain: 0.13, durationMs: 3000, cooldownMs: 16_000, minThreat: 2 },
  { id: 'jumpscare',         name: 'Jumpscare',                category: 'hybrid',  intensity: 3, baseStrain: 0.30, durationMs: 1500, cooldownMs: 25_000, minThreat: 2 },
];
