import type { EventBus } from '../../core/eventBus';
import type { Clock } from '../../core/clock';
import { systemClock } from '../../core/clock';
import { DEFAULT_SETTINGS, type Settings } from '../../core/config';
import type { GamePhase, ThreatLevel } from '../../core/events';
import { EVENT_FRAMES } from '../../ai/kb/eventFrames';
import { DEFAULT_PARAMS, WAIT } from '../../ai/search/directorModel';
import { planDecision, type PlanResult } from '../../ai/search/plan';
import {
  NEAR_BLINK_FRACTION, PRIOR, observationFromCount, predict, update,
  type Belief, type Observation,
} from '../../ai/belief/strainBelief';

const climaxCfg = DEFAULT_SETTINGS.climax;

/** What the Director reads from the Knowledge-Based Agent. It never imports that agent. */
export interface KnowledgeInputs {
  threatRank: number;
  available: string[];
  executedAgoMs: Record<string, number>;
  /** How close the Watcher stands, as the Knowledge Base believes it. */
  watcher?: number;
  climaxSpent?: boolean;
}
export type KnowledgeSource = () => KnowledgeInputs;

export interface DecisionRecord {
  id: number;
  survivalMs: number;
  threat: ThreatLevel | null;
  observation: Observation | null;
  belief: Belief;
  plan: PlanResult;
  /** Set when the Orchestrator refused this choice (Phase 7 coordination). */
  vetoed?: boolean;
}
export interface DirectorSnapshot {
  active: boolean;
  belief: Belief;
  decisions: DecisionRecord[];
  latest: DecisionRecord | null;
  nextDecisionInMs: number | null;
  /** Utility penalty on the climax this run (participant had it on their previous attempt). */
  climaxPenalty: number;
}

const EPISODE_GAP_MS = 200;
const RANKS: ThreatLevel[] = ['CALM', 'UNEASY', 'DANGER', 'CRITICAL'];

/**
 * Game Director. Once per round of survival time it:
 *   1. updates its belief about the player's hidden strain (HMM: predict, then observe),
 *   2. reads the available actions and threat level that the Knowledge-Based Agent inferred,
 *   3. searches ahead with Alpha-Beta over the modeled player (src/ai/search),
 *   4. samples one near-optimal action and announces it on the bus.
 *
 * It SELECTS; the Horror Agent EXECUTES. It never touches blink detection, and because
 * it runs on survival time (which the Orchestrator pauses when tracking is lost) it freezes
 * automatically when the face is lost.
 */
export class DirectorAgent {
  private active = false;
  private belief: Belief = [...PRIOR] as Belief;
  private lastPressure: number | null = null;
  private episodes = 0;
  private lastNearAt = -Infinity;
  private threshold = DEFAULT_SETTINGS.blink.threshold;
  private nextAt = 0;
  private decisionId = 0;
  private recent: string[] = [];
  private lastCategory = 'none';
  private decisions: DecisionRecord[] = [];
  /**
   * Participants who got the climax on their last attempt. MEMORY ONLY, never stored:
   * rule 4 allows nothing beyond name, time, timestamp and session id in IndexedDB.
   */
  private hadClimax = new Set<string>();
  private participant = '';
  private climaxPenalty = 0;
  private climaxThisRun = false;
  private listeners = new Set<() => void>();
  private snap!: DirectorSnapshot;

  constructor(
    private bus: EventBus,
    private survivalMs: () => number,
    private knowledge: KnowledgeSource,
    private rng: () => number = Math.random,
    private clock: Clock = systemClock,
    private cfg: Settings['director'] = DEFAULT_SETTINGS.director,
    private verify = false,
  ) {
    bus.on('PHASE_CHANGED', ({ to }) => {
      if (to === 'ACTIVE') this.begin(); else this.end();
    });
    bus.on('EXPERIMENT_STARTED', ({ participant }) => {
      this.participant = participant.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
      this.climaxPenalty = this.hadClimax.has(this.participant) ? climaxCfg.repeatPenalty : 0;
      this.publish();
    });
    bus.on('HORROR_EVENT_STARTED', ({ eventId }) => {
      if (EVENT_FRAMES.find((f) => f.id === eventId)?.family === 'climax') this.climaxThisRun = true;
    });
    bus.on('CALIBRATION_COMPLETE', ({ threshold }) => { this.threshold = threshold; });
    bus.on('EYES_OPEN', ({ left, right }) => {
      if (this.active && Math.max(left, right) >= NEAR_BLINK_FRACTION * this.threshold) this.sign();
    });
    bus.on('EYES_CLOSED_CANDIDATE', () => { if (this.active) this.sign(); });
    // A vetoed proposal applied no pressure, so the belief update must not assume it did.
    bus.on('HORROR_EVENT_VETOED', ({ decisionId }) => {
      if (decisionId === this.decisionId) this.lastPressure = 0;
      this.decisions = this.decisions.map((d) => (d.id === decisionId ? { ...d, vetoed: true } : d));
      this.publish();
    });
    this.publish();
  }

  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = (): DirectorSnapshot => this.snap;

  /** Call regularly (about 4 times a second). Decides when a round of survival time has passed. */
  tick(): void {
    if (!this.active) return;
    const now = this.survivalMs();
    if (now >= this.nextAt) this.decide(now);
    else this.publish();
  }

  // ---- internals ------------------------------------------------------------
  private begin(): void {
    this.active = true;
    this.belief = [...PRIOR] as Belief;
    this.lastPressure = null; this.episodes = 0; this.lastNearAt = -Infinity;
    this.recent = []; this.lastCategory = 'none'; this.decisions = [];
    this.nextAt = this.cfg.firstDecisionMs;
    this.publish();
  }
  private end(): void {
    if (this.active && this.participant) {
      if (this.climaxThisRun) this.hadClimax.add(this.participant); else this.hadClimax.delete(this.participant);
    }
    this.active = false; this.climaxThisRun = false; this.publish();
  }

  /** Consecutive near-blink frames are ONE episode, so frame rate does not change the count. */
  private sign(): void {
    const t = this.clock.now();
    if (t - this.lastNearAt > EPISODE_GAP_MS) this.episodes++;
    this.lastNearAt = t;
  }

  private decide(now: number): void {
    // 1. Belief: predict from the last action, then observe what happened during the round.
    let obs: Observation | null = null;
    if (this.lastPressure !== null) {
      obs = observationFromCount(this.episodes);
      this.belief = update(predict(this.belief, this.lastPressure), obs);
    }
    this.episodes = 0;

    // 2. Knowledge: what the rule base says is allowed right now.
    const k = this.knowledge();

    // 3 + 4. Search, then sample.
    const plan = planDecision({
      belief: this.belief, threatRank: k.threatRank, availableNow: k.available, executedAgoMs: k.executedAgoMs,
      recent: this.recent, lastCategory: this.lastCategory, rng: this.rng,
      watcher: k.watcher, climaxSpent: k.climaxSpent, climaxPenalty: this.climaxPenalty,
      epsilon: this.cfg.epsilon, verify: this.verify,
      params: { ...DEFAULT_PARAMS, roundMs: this.cfg.roundMs, depthRounds: this.cfg.depthRounds },
    });

    const frame = EVENT_FRAMES.find((f) => f.id === plan.choice);
    this.lastPressure = frame ? frame.baseStrain : 0;
    this.recent = [...this.recent, plan.choice].slice(-DEFAULT_PARAMS.memoryRounds);
    if (frame) this.lastCategory = frame.category;

    const id = ++this.decisionId;
    const record: DecisionRecord = { id, survivalMs: Math.round(now), threat: RANKS[k.threatRank] ?? null, observation: obs, belief: [...this.belief] as Belief, plan };
    this.decisions = [...this.decisions, record].slice(-30);
    this.nextAt = now + this.cfg.roundMs;

    this.bus.emit('DIRECTOR_DECISION', { id, choice: plan.choice });
    // A proposal, not an order: the Orchestrator applies the coordination policies and may veto.
    if (plan.choice !== WAIT) this.bus.emit('HORROR_EVENT_PROPOSED', { decisionId: id, eventId: plan.choice, reason: plan.explanation });
    this.publish();
  }

  private publish(): void {
    const now = this.active ? this.survivalMs() : 0;
    this.snap = {
      active: this.active,
      belief: [...this.belief] as Belief,
      decisions: this.decisions,
      latest: this.decisions[this.decisions.length - 1] ?? null,
      nextDecisionInMs: this.active ? Math.max(0, Math.round(this.nextAt - now)) : null,
      climaxPenalty: this.climaxPenalty,
    };
    this.listeners.forEach((l) => l());
  }
}

export type { GamePhase };
