import { DEFAULT_SETTINGS, type Settings } from '../../core/config';
import { cmp, not, pat, when, type Rule } from './kb';

const RANK_NAMES = ['CALM', 'UNEASY', 'DANGER', 'CRITICAL'] as const;

/**
 * The rule base. Plain data, so it can be read, documented and changed without touching the engine.
 * Threat thresholds come from config, so there is one source of truth.
 */
export function buildDefaultRules(settings: Settings = DEFAULT_SETTINGS): Rule[] {
  const tiers = settings.difficulty.tiers;
  const rules: Rule[] = [];

  // R-THREAT-*: survival time decides the difficulty state ("increase difficulty as survival grows").
  tiers.forEach((tier, i) => {
    const next = tiers[i + 1];
    rules.push({
      id: `THREAT-${tier.level}`, stratum: 0,
      description: next
        ? `Survival between ${tier.fromMs / 1000}s and ${next.fromMs / 1000}s puts the experiment in the ${tier.level} state.`
        : `Survival beyond ${tier.fromMs / 1000}s puts the experiment in the ${tier.level} state.`,
      conditions: [when('survival', '?s'), cmp('?s', '>=', tier.fromMs), ...(next ? [cmp('?s', '<', next.fromMs)] : [])],
      effects: [pat('threat', tier.level), pat('threatRank', i)],
    });
  });

  rules.push(
    {
      id: 'COOLDOWN', stratum: 0,
      description: 'An event executed more recently than its cooldown is temporarily unavailable.',
      conditions: [when('sinceExecuted', '?e', '?ms'), when('cooldownMs', '?e', '?c'), cmp('?ms', '<', '?c')],
      effects: [pat('unavailable', '?e', 'cooldown')],
    },
    {
      id: 'BUSY', stratum: 0,
      description: 'While an event is running, no other event may start (no overlapping events).',
      conditions: [when('horrorBusy', true), when('event', '?e')],
      effects: [pat('unavailable', '?e', 'busy')],
    },
    {
      id: 'THREAT-GATE', stratum: 0,
      description: 'An event is unavailable while the threat rank is below the event’s minimum.',
      conditions: [when('event', '?e'), when('minThreat', '?e', '?r'), when('threatRank', '?tr'), cmp('?tr', '<', '?r')],
      effects: [pat('unavailable', '?e', 'threat_too_low')],
    },
    // ---- Glass room (Phase 8.5) ----
    {
      id: 'ROOM-SETTLING', stratum: 0,
      description: 'After an event, the room needs its settle time of quiet before anything else may start.',
      conditions: [when('sinceLastEnd', '?a'), when('settleNeeded', '?n'), cmp('?a', '<', '?n'), when('event', '?e')],
      effects: [pat('unavailable', '?e', 'room_settling')],
    },
    {
      id: 'PANE-OCCUPIED', stratum: 0,
      description: 'A sighting cannot start while the Hollow is already in the pane.',
      conditions: [when('family', '?e', 'sighting'), when('paneOccupied', true)],
      effects: [pat('unavailable', '?e', 'pane_occupied')],
    },
    {
      id: 'CLOSE-SPENT', stratum: 0,
      description: 'The close contact happens at most once per run.',
      conditions: [when('family', '?e', 'contact'), when('closeSpent', true)],
      effects: [pat('unavailable', '?e', 'already_spent')],
    },
    {
      id: 'NO-SNAP', stratum: 0,
      description: `Contact may not follow a sighting within ${settings.glass.noSnapMs / 1000}s (no snapping between poses).`,
      conditions: [when('family', '?e', 'contact'), when('pane', 'listening'), when('sincePaneChange', '?ms'), cmp('?ms', '<', settings.glass.noSnapMs)],
      effects: [pat('unavailable', '?e', 'too_soon_after_sighting')],
    },
    {
      id: 'CLOSE-NEEDS-TRACKING', stratum: 0,
      description: `Close contact needs tracking to have been stable for ${settings.glass.stableTrackingMs / 1000}s.`,
      conditions: [when('family', '?e', 'contact'), when('trackingStable', '?t'), cmp('?t', '<', settings.glass.stableTrackingMs)],
      effects: [pat('unavailable', '?e', 'tracking_unstable')],
    },
    {
      id: 'AVAILABLE', stratum: 1,
      description: 'An event with no reason to be unavailable is available to the Director.',
      conditions: [when('event', '?e'), not('unavailable', '?e', '?_')],
      effects: [pat('available', '?e')],
    },
    {
      id: 'TRACKING-LOST', stratum: 0,
      description: 'If tracking is lost during a run, pause the experiment. It is never counted as a blink.',
      conditions: [when('phase', 'ACTIVE'), when('tracking', 'lost')],
      effects: [pat('action', 'pause_run')],
    },
    {
      id: 'BLINK', stratum: 0,
      description: 'A confirmed blink during a run terminates the experiment immediately.',
      conditions: [when('phase', 'ACTIVE'), when('blink', 'confirmed')],
      effects: [pat('action', 'terminate_run')],
    },
    {
      id: 'ESCALATION', stratum: 0,
      description: 'When the threat level has just increased, the action evaluation must be refreshed.',
      conditions: [when('justEscalated', true)],
      effects: [pat('needs', 'reevaluate_actions')],
    },
    {
      id: 'PLAYER-FRAYING', stratum: 0,
      description: 'Six or more near-blink signs in the last 10 seconds: the participant is fraying.',
      conditions: [when('strainSigns', '?n'), cmp('?n', '>=', 6)],
      effects: [pat('playerState', 'fraying')],
    },
    {
      id: 'PLAYER-STRAINED', stratum: 0,
      description: 'Three to five near-blink signs in the last 10 seconds: the participant is strained.',
      conditions: [when('strainSigns', '?n'), cmp('?n', '>=', 3), cmp('?n', '<', 6)],
      effects: [pat('playerState', 'strained')],
    },
    {
      id: 'PLAYER-STEADY', stratum: 1,
      description: 'During a run, with no sign of strain, the participant is steady.',
      conditions: [when('phase', 'ACTIVE'), not('playerState', '?_')],
      effects: [pat('playerState', 'steady')],
    },
  );
  return rules;
}

export const threatNameOfRank = (rank: number) => RANK_NAMES[Math.max(0, Math.min(3, rank))]!;
