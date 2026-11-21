import type { EventBus } from '../core/eventBus';
import { DEFAULT_SETTINGS, type Settings } from '../core/config';
import { EVENT_FRAMES } from '../ai/kb/eventFrames';

/**
 * Coordinator: the Orchestrator's mediator between the agent that DECIDES (Director) and the agent
 * that ACTS (Horror). Multi-agent coordination by mediation: agents never address each other; the
 * Director publishes a proposal, the coordinator checks it against shared policies, and only an
 * approved proposal reaches the executor.
 *
 *   Director --HORROR_EVENT_PROPOSED--> Coordinator --HORROR_EVENT_SELECTED--> Horror Agent
 *                                           \--HORROR_EVENT_VETOED--> Director (belief stays honest)
 *
 * Why here and not in the Knowledge Base? The KB reasons about the GAME (threat, cooldowns, what is
 * available). These policies are about the RUN as a whole and the player's fair treatment, which
 * spans several agents (tracking state from Vision, timing from the game clock, the operator's hold).
 *
 * Policies are data, checked in order; the first that matches vetoes. Each decision is logged with
 * the policy that made it, so the AI Control Center can show why.
 */
export interface CoordinationState {
  running: boolean;
  frozen: boolean;
  survivalMs: number;
  /** Survival time when tracking last came back (null if it never dropped this run). */
  resumedAtMs: number | null;
  operatorHold: boolean;
}

export interface Policy {
  id: string;
  description: string;
  /** Returns a reason string when the proposal must be refused, otherwise null. */
  veto(s: CoordinationState, cfg: Settings['orchestrator']): string | null;
}

export const POLICIES: readonly Policy[] = [
  {
    id: 'NOT-RUNNING',
    description: 'No events outside an active run.',
    veto: (s) => (s.running ? null : 'no run in progress'),
  },
  {
    id: 'FROZEN',
    description: 'No events while tracking is lost: the whole game is frozen.',
    veto: (s) => (s.frozen ? 'tracking lost, run frozen' : null),
  },
  {
    id: 'SETTLE-IN',
    description: 'No events in the first seconds of a run.',
    veto: (s, c) => (s.survivalMs < c.settleMs ? `run started ${(s.survivalMs / 1000).toFixed(1)} s ago` : null),
  },
  {
    id: 'RECOVERY',
    description: 'No events right after tracking returns, while the player repositions.',
    veto: (s, c) => {
      if (s.resumedAtMs === null) return null;
      const since = s.survivalMs - s.resumedAtMs;
      return since < c.recoveryMs ? `tracking returned ${(since / 1000).toFixed(1)} s ago` : null;
    },
  },
  {
    id: 'OPERATOR-HOLD',
    description: 'The operator has paused scares from the AI Control Center.',
    veto: (s) => (s.operatorHold ? 'scares on hold by the operator' : null),
  },
];

export interface Arbitration {
  id: number;
  decisionId: number;
  eventId: string;
  name: string;
  survivalMs: number;
  approved: boolean;
  /** The policy that vetoed, or 'APPROVE'. */
  policy: string;
  detail: string;
}

export class Coordinator {
  private running = false;
  private frozen = false;
  private resumedAtMs: number | null = null;
  private operatorHold = false;
  private seq = 0;
  private log: Arbitration[] = [];
  private counts = new Map<string, number>();

  constructor(
    private bus: EventBus,
    private survivalMs: () => number,
    private cfg: Settings['orchestrator'] = DEFAULT_SETTINGS.orchestrator,
    private onChange: () => void = () => {},
  ) {
    bus.on('PHASE_CHANGED', ({ to }) => {
      this.running = to === 'ACTIVE';
      this.frozen = false;
      if (this.running) { this.resumedAtMs = null; this.log = []; this.counts.clear(); }
      this.onChange();
    });
    bus.on('TRACKING_LOST', () => { if (this.running) { this.frozen = true; this.onChange(); } });
    bus.on('FACE_DETECTED', () => {
      if (this.running && this.frozen) { this.frozen = false; this.resumedAtMs = this.survivalMs(); this.onChange(); }
    });
    bus.on('HORROR_EVENT_PROPOSED', (p) => this.arbitrate(p.decisionId, p.eventId, p.reason));
  }

  setOperatorHold(on: boolean): void { this.operatorHold = on; this.onChange(); }
  get hold(): boolean { return this.operatorHold; }
  get arbitrations(): readonly Arbitration[] { return this.log; }
  /** How many times each policy decided (vetoes per policy id, approvals under 'APPROVE'). */
  get tally(): ReadonlyMap<string, number> { return this.counts; }

  state(): CoordinationState {
    return {
      running: this.running, frozen: this.frozen, survivalMs: this.survivalMs(),
      resumedAtMs: this.resumedAtMs, operatorHold: this.operatorHold,
    };
  }

  private arbitrate(decisionId: number, eventId: string, reason: string): void {
    const s = this.state();
    let policy = 'APPROVE';
    let detail = '';
    for (const p of POLICIES) {
      const why = p.veto(s, this.cfg);
      if (why !== null) { policy = p.id; detail = why; break; }
    }
    const approved = policy === 'APPROVE';
    const name = EVENT_FRAMES.find((f) => f.id === eventId)?.name ?? eventId;
    this.counts.set(policy, (this.counts.get(policy) ?? 0) + 1);
    this.log = [...this.log, { id: ++this.seq, decisionId, eventId, name, survivalMs: Math.round(s.survivalMs), approved, policy, detail }].slice(-40);
    if (approved) this.bus.emit('HORROR_EVENT_SELECTED', { eventId, reason });
    else this.bus.emit('HORROR_EVENT_VETOED', { decisionId, eventId, policy, detail });
    this.onChange();
  }
}
