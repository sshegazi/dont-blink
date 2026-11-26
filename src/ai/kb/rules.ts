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
    // ---- The corridor and the Watcher (Phase 10) ----
    {
      id: 'ROOM-SETTLING', stratum: 0,
      description: 'After an event, nothing else may start until its settle time of quiet has passed.',
      conditions: [when('sinceLastEnd', '?a'), when('settleNeeded', '?n'), cmp('?a', '<', '?n'), when('event', '?e')],
      effects: [pat('unavailable', '?e', 'settling')],
    },
    // ---- Exhibition pacing: a payoff every so often, so a visitor at the booth never gets bored ----
    ...(['ambient', 'feed'] as const).map((fam): Rule => ({
      id: `SCARE-DUE-${fam.toUpperCase()}`, stratum: 0,
      description: `Past CALM, with no jumpscare for ${settings.pacing.scareDueMs / 1000}s, ${fam} teasers step aside: it is time for a scare (or the Watcher).`,
      conditions: [when('threatRank', '?r'), cmp('?r', '>=', 1), when('sinceScare', '?s'), cmp('?s', '>=', settings.pacing.scareDueMs), when('family', '?e', fam)],
      effects: [pat('unavailable', '?e', 'scare_due')],
    })),
    {
      id: 'SCARE-DUE-UNFOLD', stratum: 0,
      description: 'The unfolding thing is a teaser too: it waits while a scare is due.',
      conditions: [when('threatRank', '?r'), cmp('?r', '>=', 1), when('sinceScare', '?s'), cmp('?s', '>=', settings.pacing.scareDueMs), when('event', 'unfold')],
      effects: [pat('unavailable', 'unfold', 'scare_due')],
    },
    // ---- Overtime: a visitor who still has not blinked gets the light surges, the Watcher back, and less rest ----
    ...(['surge', 'the_return'] as const).map((id): Rule => ({
      id: `OVERTIME-ONLY-${id.toUpperCase()}`, stratum: 0,
      description: `${id === 'surge' ? 'The light surges' : 'The Watcher\u2019s return'} only happen in overtime (past ${settings.pacing.overtimeMs / 1000}s).`,
      conditions: [when('survival', '?s'), cmp('?s', '<', settings.pacing.overtimeMs), when('event', id)],
      effects: [pat('unavailable', id, 'not_overtime')],
    })),
    ...(['ambient'] as const).map((fam): Rule => ({
      id: `OVERTIME-PRESSURE-${fam.toUpperCase()}`, stratum: 0,
      description: `In overtime a scare is due after only ${settings.pacing.overtimeScareDueMs / 1000}s: ${fam} teasers step aside (the Watcher keeps coming).`,
      conditions: [when('survival', '?v'), cmp('?v', '>=', settings.pacing.overtimeMs), when('sinceScare', '?s'), cmp('?s', '>=', settings.pacing.overtimeScareDueMs), when('family', '?e', fam)],
      effects: [pat('unavailable', '?e', 'scare_due')],
    })),
    {
      id: 'SCARE-ROTATION', stratum: 0,
      description: 'Neither of the last two jumpscares can be the next one: the creatures take turns, and a scare seen twice in a row stops being a scare.',
      conditions: [when('recentScare', '?e'), when('event', '?e')],
      effects: [pat('unavailable', '?e', 'just_seen')],
    },
    {
      id: 'WATCHER-ALREADY-HERE', stratum: 0,
      description: 'The Watcher cannot appear while it is already standing in the corridor.',
      conditions: [when('watcher', '?w'), cmp('?w', '>=', 1)],
      effects: [pat('unavailable', 'watcher_appears', 'watcher_present')],
    },
    {
      id: 'WATCHER-ABSENT', stratum: 0,
      description: 'The Watcher cannot step closer before it has appeared.',
      conditions: [when('watcher', 0)],
      effects: [pat('unavailable', 'watcher_step', 'watcher_absent')],
    },
    {
      id: 'WATCHER-AT-LIMIT', stratum: 0,
      description: 'Outside the climax the Watcher comes no closer than a few metres.',
      conditions: [when('watcher', '?w'), cmp('?w', '>=', 3)],
      effects: [pat('unavailable', 'watcher_step', 'watcher_close')],
    },
    {
      id: 'CLIMAX-NEEDS-WATCHER', stratum: 0,
      description: 'The approach is the payoff: it needs the Watcher to have come at least halfway first.',
      conditions: [when('family', '?e', 'climax'), when('watcher', '?w'), cmp('?w', '<', 2)],
      effects: [pat('unavailable', '?e', 'watcher_not_close')],
    },
    {
      id: 'CLIMAX-FIRST', stratum: 0,
      description: `Once the threat is CRITICAL, the approach comes before any other jumpscare, but only while it can actually happen (the Watcher halfway or closer, tracking steady for ${settings.climax.stableTrackingMs / 1000}s) and never for longer than ${settings.pacing.climaxWaitMs / 1000}s without a scare.`,
      conditions: [when('threatRank', '?r'), cmp('?r', '>=', 3), not('climaxSpent', true),
        when('watcher', '?w'), cmp('?w', '>=', 2), when('trackingStable', '?t'), cmp('?t', '>=', settings.climax.stableTrackingMs),
        when('sinceScare', '?s'), cmp('?s', '<', settings.pacing.climaxWaitMs), when('family', '?e', 'scare')],
      effects: [pat('unavailable', '?e', 'climax_first')],
    },
    {
      id: 'CLIMAX-SPENT', stratum: 0,
      description: 'The approach happens at most once per run.',
      conditions: [when('family', '?e', 'climax'), when('climaxSpent', true)],
      effects: [pat('unavailable', '?e', 'already_spent')],
    },
    {
      id: 'CLIMAX-NEEDS-TRACKING', stratum: 0,
      description: `The approach needs tracking to have been stable for ${settings.climax.stableTrackingMs / 1000}s.`,
      conditions: [when('family', '?e', 'climax'), when('trackingStable', '?t'), cmp('?t', '<', settings.climax.stableTrackingMs)],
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
