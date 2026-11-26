import type { EventBus } from '../../core/eventBus';
import type { Clock } from '../../core/clock';
import { systemClock } from '../../core/clock';
import { DEFAULT_SETTINGS } from '../../core/config';
import type { GamePhase, ThreatLevel } from '../../core/events';
import { KnowledgeBase, describeRule, pat, type InferenceResult, type StoredFact, type Rule } from '../../ai/kb/kb';
import { EVENT_FRAMES, type EventFrame } from '../../ai/kb/eventFrames';
import { buildDefaultRules } from '../../ai/kb/rules';

export type PlayerState = 'steady' | 'strained' | 'fraying' | 'unknown';
export interface LogEntry { id: number; atMs: number; survivalMs: number; kind: 'percept' | 'derived' | 'retracted'; text: string }
export interface KnowledgeSnapshot {
  phase: GamePhase;
  survivalMs: number;
  threat: ThreatLevel;
  playerState: PlayerState;
  strainSigns: number;
  available: string[];
  unavailable: { event: string; reason: string }[];
  actions: string[];
  needs: string[];
  facts: StoredFact[];
  rules: { id: string; stratum: number; text: string; description: string }[];
  log: LogEntry[];
  inferences: number;
}

const SIGN_WINDOW_MS = 10_000;
const NEAR_BLINK_FRACTION = 0.6;

/**
 * Knowledge-Based Agent. It turns what the other agents report (events on the bus) into facts,
 * runs the rule base to a fixpoint, and publishes the conclusions: threat level, player state,
 * which horror actions are available and why the others are not.
 *
 * It does NOT execute anything. Its conclusions are inputs to the Director (Phase 5). The blink and
 * tracking-loss rules are derived here so they can be inspected, but the Orchestrator's fast path
 * is what actually ends or pauses a run, so those rules never sit in the critical path.
 *
 * ORDER NOTE: construct this agent BEFORE the Orchestrator. The Orchestrator ends the run
 * synchronously inside the BLINK_CONFIRMED handler, so this agent must see the blink first
 * to record that the BLINK rule fired while the phase was still ACTIVE.
 */
export class KnowledgeAgent {
  private kb: KnowledgeBase;
  private phase: GamePhase;
  private tracking: 'ok' | 'lost' | 'unknown' = 'unknown';
  private blink = false;
  private threshold = DEFAULT_SETTINGS.blink.threshold;
  private signs: number[] = [];
  private executed = new Map<string, number>();
  private busy = false;
  private prevRank = 0;
  // How close the Watcher stands (0 = not there)
  private watcher = 0;
  private climaxSpent = false;
  private lastEndAt: number | null = null;
  /** Survival time of the last jumpscare (scare or climax) this run; null = none yet. */
  private lastScareAt: number | null = null;
  /** The last two jumpscares, newest first. */
  private recentScares: string[] = [];
  private settleNeeded = 0;
  private stableSince = 0;
  private frames: readonly EventFrame[];
  private logId = 0;
  private inferences = 0;
  private log: LogEntry[] = [];
  private listeners = new Set<() => void>();
  private snap!: KnowledgeSnapshot;
  private rules: Rule[];

  constructor(
    private bus: EventBus,
    private survivalMs: () => number,
    initialPhase: GamePhase = 'WELCOME',
    private clock: Clock = systemClock,
    frames: readonly EventFrame[] = EVENT_FRAMES,
    rules: Rule[] = buildDefaultRules(),
  ) {
    this.phase = initialPhase;
    this.rules = rules;
    this.frames = frames;
    this.kb = this.freshBase(rules);

    bus.on('PHASE_CHANGED', ({ to }) => {
      this.phase = to;
      if (to === 'ACTIVE') this.resetRun();
      if (to === 'REGISTRATION' || to === 'WELCOME') this.resetRun();
      this.note('percept', `phase is now ${to}`);
      this.update();
    });
    bus.on('FACE_DETECTED', () => {
      if (this.tracking === 'lost') this.stableSince = this.clock.now(); // stability restarts after a loss
      this.tracking = 'ok';
    });
    bus.on('TRACKING_LOST', ({ reason }) => { this.tracking = 'lost'; this.note('percept', `tracking lost (${reason})`); this.update(); });
    bus.on('CALIBRATION_COMPLETE', ({ threshold }) => { this.threshold = threshold; });
    bus.on('EYES_OPEN', ({ left, right }) => {
      if (Math.max(left, right) >= NEAR_BLINK_FRACTION * this.threshold) this.signs.push(this.clock.now());
    });
    bus.on('EYES_CLOSED_CANDIDATE', () => { this.signs.push(this.clock.now()); });
    bus.on('BLINK_CONFIRMED', () => { this.blink = true; this.note('percept', 'blink confirmed'); this.update(); });
    bus.on('HORROR_EVENT_STARTED', ({ eventId }) => {
      this.busy = true; this.executed.set(eventId, this.clock.now());
      const family = this.frames.find((f) => f.id === eventId)?.family;
      if (family === 'climax') this.climaxSpent = true;
      if (family === 'scare' || family === 'climax') { this.lastScareAt = this.survivalMs(); this.recentScares = [eventId, ...this.recentScares.filter((x) => x !== eventId)].slice(0, 2); }
      this.note('percept', `event ${eventId} started`); this.update();
    });
    bus.on('HORROR_EVENT_COMPLETED', ({ eventId }) => {
      this.busy = false;
      this.lastEndAt = this.clock.now();
      this.settleNeeded = this.frames.find((f) => f.id === eventId)?.settleMs ?? 0;
      this.note('percept', `event ${eventId} completed`); this.update();
    });
    bus.on('SCENE_CHANGED', ({ watcher }) => {
      if (watcher !== this.watcher) {
        this.watcher = watcher;
        this.note('percept', watcher === 0 ? 'the corridor is empty' : `the Watcher is at distance ${watcher}`);
        this.update();
      }
    });

    this.update();
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  };
  getSnapshot = (): KnowledgeSnapshot => this.snap;

  private freshBase(rules: Rule[]): KnowledgeBase {
    const kb = new KnowledgeBase(rules);
    for (const f of this.frames) {
      kb.assert('event', f.id);
      kb.assert('cooldownMs', f.id, f.cooldownMs);
      kb.assert('minThreat', f.id, f.minThreat);
      kb.assert('family', f.id, f.family);
    }
    return kb;
  }

  /**
   * Rebuilds the rule base, e.g. after Admin Mode changed the difficulty tiers (the tier boundaries are
   * written into the THREAT rules when they are built). Refused during a run, so a run never changes
   * its rules half way: returns false and the caller tries again after the run.
   */
  reloadRules(rules: Rule[] = buildDefaultRules()): boolean {
    if (this.phase === 'ACTIVE') return false;
    this.rules = rules;
    this.kb = this.freshBase(rules);
    this.prevRank = 0;
    this.update();
    return true;
  }

  /** Read-only access for the Director (Phase 5) and for tests. */
  get base(): KnowledgeBase { return this.kb; }

  /** What the Director needs, read from the inferred facts (never computed here a second time). */
  directorInputs(): { threatRank: number; available: string[]; executedAgoMs: Record<string, number>; watcher: number; climaxSpent: boolean } {
    const ago: Record<string, number> = {};
    for (const b of this.kb.ask(pat('sinceExecuted', '?e', '?ms'))) ago[String(b['?e'])] = Number(b['?ms']);
    return {
      threatRank: this.readNumber('threatRank'),
      available: this.kb.ask(pat('available', '?e')).map((b) => String(b['?e'])),
      executedAgoMs: ago,
      watcher: this.watcher,
      climaxSpent: this.climaxSpent,
    };
  }

  /** Call regularly (about 4 times a second): time moves on even when nothing is reported. */
  tick(): void { this.update(); }

  update(): InferenceResult {
    const now = this.clock.now();
    const kb = this.kb;
    kb.retractAll('justEscalated');
    this.signs = this.signs.filter((t) => now - t <= SIGN_WINDOW_MS);

    kb.set('phase', this.phase);
    kb.set('survival', Math.round(this.survivalMs()));
    if (this.tracking === 'unknown') kb.retractAll('tracking'); else kb.set('tracking', this.tracking);
    if (this.blink) kb.set('blink', 'confirmed'); else kb.retractAll('blink');
    if (this.phase === 'ACTIVE') kb.set('strainSigns', this.signs.length); else kb.retractAll('strainSigns');
    if (this.busy) kb.set('horrorBusy', true); else kb.retractAll('horrorBusy');
    kb.retractAll('sinceExecuted');
    for (const [id, t] of this.executed) kb.assert('sinceExecuted', id, Math.round(now - t));
    // Scene facts
    kb.set('watcher', this.watcher);
    if (this.phase === 'ACTIVE') kb.set('sinceScare', Math.round(this.survivalMs() - (this.lastScareAt ?? 0))); else kb.retractAll('sinceScare');
    if (this.climaxSpent) kb.set('climaxSpent', true); else kb.retractAll('climaxSpent');
    kb.retractAll('recentScare');
    if (this.phase === 'ACTIVE') for (const id of this.recentScares) kb.assert('recentScare', id);
    if (this.lastEndAt !== null && this.phase === 'ACTIVE') { kb.set('sinceLastEnd', Math.round(now - this.lastEndAt)); kb.set('settleNeeded', this.settleNeeded); }
    else { kb.retractAll('sinceLastEnd'); kb.retractAll('settleNeeded'); }
    if (this.phase === 'ACTIVE') kb.set('trackingStable', this.tracking === 'lost' ? 0 : Math.round(now - this.stableSince)); else kb.retractAll('trackingStable');

    let result = kb.infer();
    this.logResult(result);
    this.inferences++;

    const rank = this.readNumber('threatRank');
    if (rank > this.prevRank && this.phase === 'ACTIVE') {
      const from = this.nameOfRank(this.prevRank);
      kb.set('justEscalated', true);
      result = kb.infer(); // the rule "threat increased -> re-evaluate actions" now fires
      this.logResult(result);
      this.bus.emit('THREAT_LEVEL_CHANGED', { from, to: this.readThreat(), survivalMs: Math.round(this.survivalMs()) });
    }
    this.prevRank = this.phase === 'ACTIVE' ? rank : 0;

    this.publish();
    return result;
  }

  // ---- internals ------------------------------------------------------------
  private resetRun(): void {
    this.signs = []; this.executed.clear(); this.busy = false;
    this.tracking = 'unknown'; this.blink = false; this.prevRank = 0;
    this.watcher = 0; this.climaxSpent = false;
    this.lastEndAt = null; this.settleNeeded = 0; this.stableSince = this.clock.now(); this.lastScareAt = null; this.recentScares = [];
  }

  private readThreat(): ThreatLevel {
    return (this.kb.ask(pat('threat', '?l'))[0]?.['?l'] as ThreatLevel | undefined) ?? 'CALM';
  }
  private readNumber(pred: string): number {
    const v = this.kb.ask(pat(pred, '?v'))[0]?.['?v'];
    return typeof v === 'number' ? v : 0;
  }
  private nameOfRank(rank: number): ThreatLevel {
    const tiers = DEFAULT_SETTINGS.difficulty.tiers;
    return tiers[Math.max(0, Math.min(tiers.length - 1, rank))]!.level;
  }

  private note(kind: LogEntry['kind'], text: string): void {
    this.log.push({ id: ++this.logId, atMs: Math.round(this.clock.now()), survivalMs: Math.round(this.survivalMs()), kind, text });
    if (this.log.length > 200) this.log.shift();
  }

  private logResult(r: InferenceResult): void {
    const added = new Set(r.added);
    for (const f of r.firings) {
      const fresh = f.derived.filter((k) => added.has(k));
      if (fresh.length) this.note('derived', `rule ${f.ruleId}: ${fresh.join(', ')}`);
    }
    if (r.removed.length) {
      // One line per update, so releasing 11 "busy" facts at once does not bury the log.
      const shown = r.removed.slice(0, 3).join(', ');
      const more = r.removed.length > 3 ? ` and ${r.removed.length - 3} more` : '';
      this.note('retracted', `${shown}${more} no longer ${r.removed.length === 1 ? 'holds' : 'hold'}`);
    }
  }

  private publish(): void {
    const kb = this.kb;
    const facts = kb.facts();
    const available = kb.ask(pat('available', '?e')).map((b) => String(b['?e']));
    const unavailable = kb.ask(pat('unavailable', '?e', '?r')).map((b) => ({ event: String(b['?e']), reason: String(b['?r']) }));
    const state = kb.ask(pat('playerState', '?s'))[0]?.['?s'];
    this.snap = {
      phase: this.phase,
      survivalMs: Math.round(this.survivalMs()),
      threat: this.readThreat(),
      playerState: (state as PlayerState | undefined) ?? 'unknown',
      strainSigns: this.readNumber('strainSigns'),
      available, unavailable,
      actions: kb.ask(pat('action', '?a')).map((b) => String(b['?a'])),
      needs: kb.ask(pat('needs', '?n')).map((b) => String(b['?n'])),
      facts,
      rules: this.rules.map((r) => ({ id: r.id, stratum: r.stratum, text: describeRule(r), description: r.description })),
      log: [...this.log],
      inferences: this.inferences,
    };
    this.listeners.forEach((l) => l());
  }
}
