import type { GameStore } from '../core/gameStore';
import { DEFAULT_SETTINGS, type Settings } from '../core/config';
import { systemClock, type Clock } from '../core/clock';
import type { EventName, ThreatLevel } from '../core/events';
import { Coordinator, POLICIES, type Arbitration } from './coordinator';

/** The slice of the Vision Agent the Orchestrator controls. A fake can stand in during tests. */
export interface VisionControl {
  arm(): void;
  disarm(): void;
  stop(): void;
}

export type AgentState = 'online' | 'busy' | 'frozen' | 'idle' | 'offline' | 'fault';
/** Registry entry: how the Orchestrator asks an agent how it is doing (read-only, no coupling). */
export interface AgentProbe {
  name: string;
  /** One-line PEAS summary for the Control Center. */
  role: string;
  status(): { state: AgentState; detail: string };
}
export interface AgentStatus { name: string; role: string; state: AgentState; detail: string }

export type TerminationCause = 'blink' | 'tracking_void' | 'admin_reset';

/** End-of-run summary. Phase 8 (Performance Agent) stores and ranks these. */
export interface RunReport {
  sessionId: string;
  participant: string;
  cause: TerminationCause;
  survivalMs: number;
  /** Scored runs only: a voided run does not count for the leaderboard. */
  counts: boolean;
  decisions: number;
  eventsPlayed: number;
  eventsCancelled: number;
  vetoes: number;
  trackingLosses: number;
  trackingLostMs: number;
  feedStalls: number;
  peakThreat: ThreatLevel;
  milestones: { level: ThreatLevel; label: string; atMs: number }[];
}

export interface OrchestratorSnapshot {
  session: { id: string; participant: string } | null;
  agents: AgentStatus[];
  hold: boolean;
  arbitrations: readonly Arbitration[];
  tally: Record<string, number>;
  feed: { stalled: boolean; silentMs: number | null; stalls: number };
  milestone: { level: ThreatLevel; label: string; atMs: number } | null;
  lastReport: RunReport | null;
}

export interface OrchestratorOptions {
  settings?: Settings['orchestrator'];
  newSessionId?: () => string;
  /** Admin testing mode: a run still ends normally, but its report says it does not count. */
  testing?: () => boolean;
}

const RANK: Record<ThreatLevel, number> = { CALM: 0, UNEASY: 1, DANGER: 2, CRITICAL: 3 };
const ROMAN = ['I', 'II', 'III', 'IV'];
/** Vision percepts: any of these proves the camera feed is alive. */
const FEED: EventName[] = ['EYES_OPEN', 'EYES_CLOSED_CANDIDATE', 'FACE_DETECTED', 'BLINK_CONFIRMED'];

function defaultSessionId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Orchestrator: owns the run and the rules that must never be negotiated.
 *  - FAST PATH: a confirmed blink during a run ends it immediately, in the same call stack.
 *    Nothing added in Phase 7 sits between BLINK_CONFIRMED and game.eliminate().
 *  - Tracking loss freezes the timer. It is never a blink. Too much loss voids the run.
 *  - WATCHDOG: a camera feed that goes silent (frozen camera, stalled detector) is treated as
 *    tracking loss. Otherwise a frozen feed could never produce a blink and the run would never end.
 *  - COORDINATION: Director proposals pass through the Coordinator's policies (coordinator.ts).
 *  - LIFECYCLE: one session id per run, EXPERIMENT_STARTED / EXPERIMENT_TERMINATED, a RunReport.
 *  - REGISTRY: agents register a probe; the Control Center and game screen show their live state.
 *  - The camera is switched off as soon as the run is over.
 */
export class Orchestrator {
  private lostAt: number | null = null;
  private lossTotal = 0;
  private lastPercept = 0;
  private stalled = false;
  private stalls = 0;
  private emittingOwn = false;
  private voidSurvival = 0;
  private session: { id: string; participant: string } | null = null;
  private run = this.freshRun();
  private milestone: OrchestratorSnapshot['milestone'] = null;
  private lastReport: RunReport | null = null;
  private probes: AgentProbe[] = [];
  private listeners = new Set<() => void>();
  private snap!: OrchestratorSnapshot;
  private cfg: Settings['orchestrator'];
  private newSessionId: () => string;
  private testing: () => boolean;
  /** Why the next exit from ACTIVE happens, when it is not a blink or a tracking void. */
  private pendingCause: TerminationCause | null = null;
  readonly coordinator: Coordinator;

  constructor(
    private game: GameStore,
    private vision: VisionControl,
    private clock: Clock = systemClock,
    /** Fixed loss budget (tests). Left out, the live value from settings is used, so Admin Mode can change it. */
    private lossBudgetOverrideMs?: number,
    autoTick = true,
    opts: OrchestratorOptions = {},
  ) {
    this.cfg = opts.settings ?? DEFAULT_SETTINGS.orchestrator;
    this.newSessionId = opts.newSessionId ?? defaultSessionId;
    this.testing = opts.testing ?? (() => false);
    const bus = game.bus;

    // ---- FAST PATH (unchanged since Phase 3) ----
    bus.on('BLINK_CONFIRMED', () => {
      if (game.getSnapshot().phase !== 'ACTIVE') return;
      this.vision.disarm();
      game.eliminate();
    });

    this.coordinator = new Coordinator(bus, () => game.elapsedMs(), this.cfg, () => this.publish());

    bus.on('PHASE_CHANGED', ({ from, to }) => {
      if (to === 'ACTIVE') this.beginRun();
      if (from === 'ACTIVE') {
        this.vision.disarm();
        this.endRun(to === 'ELIMINATED' ? 'blink' : (this.pendingCause ?? 'tracking_void'));
        this.pendingCause = null;
      }
      if (to === 'ELIMINATED' || to === 'RESULT' || to === 'REGISTRATION' || to === 'WELCOME') this.vision.stop();
      this.publish();
    });

    bus.on('TRACKING_LOST', () => {
      if (game.getSnapshot().phase !== 'ACTIVE' || game.getSnapshot().paused) return;
      this.lostAt = this.clock.now();
      this.run.trackingLosses++;
      game.setPaused(true);
      this.publish();
    });

    bus.on('FACE_DETECTED', () => {
      if (game.getSnapshot().phase !== 'ACTIVE' || !game.getSnapshot().paused) return;
      this.endLoss();
      this.stalled = false;
      game.setPaused(false);
      this.publish();
    });

    for (const name of FEED) bus.on(name, () => this.percept());

    bus.on('DIRECTOR_DECISION', () => { if (this.session) this.run.decisions++; });
    bus.on('HORROR_EVENT_VETOED', () => { if (this.session) this.run.vetoes++; });
    bus.on('HORROR_EVENT_COMPLETED', ({ cancelled }) => {
      if (!this.session) return;
      if (cancelled) this.run.eventsCancelled++; else this.run.eventsPlayed++;
    });
    bus.on('THREAT_LEVEL_CHANGED', ({ from, to, survivalMs }) => {
      if (!this.session || RANK[to] <= RANK[from]) return;
      if (RANK[to] > RANK[this.run.peakThreat]) this.run.peakThreat = to;
      this.milestone = { level: to, label: `Experiment phase ${ROMAN[RANK[to]]}`, atMs: Math.round(survivalMs) };
      this.run.milestones.push(this.milestone);
      this.publish();
    });

    this.publish();
    if (autoTick && typeof window !== 'undefined') window.setInterval(() => this.tick(), 250);
  }

  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = (): OrchestratorSnapshot => this.snap;

  register(probe: AgentProbe): void {
    this.probes = [...this.probes.filter((p) => p.name !== probe.name), probe];
    this.publish();
  }

  /** Operator control (AI Control Center and Admin Mode). */
  setHold(on: boolean): void { this.coordinator.setOperatorHold(on); }

  /**
   * Operator cancel. During a run: ends it with no score (cause admin_reset). On the sign-up, calibration,
   * countdown and result screens: back to the start screen with a clean slate. Returns false when there is nothing to cancel. Never touches the blink path.
   */
  adminReset(): boolean {
    const phase = this.game.getSnapshot().phase;
    if (phase === 'ACTIVE') {
      this.pendingCause = 'admin_reset';
      this.voidSurvival = this.game.elapsedMs();
      this.vision.disarm();
      const ok = this.game.voidRun('The operator cancelled that run. Please try again.');
      if (!ok) this.pendingCause = null;
      return ok;
    }
    if (phase === 'ELIMINATED' || phase === 'WELCOME') return false; // the run is over: let it finish
    this.vision.stop();
    return this.game.returnToWelcome();
  }

  /** Loss budget per run: a fixed value in tests, the live setting in the app. */
  private lossBudgetMs(): number { return this.lossBudgetOverrideMs ?? DEFAULT_SETTINGS.blink.lossBudgetMs; }

  /** Enforces the loss budget and runs the feed watchdog. Called by a timer in the browser, by hand in tests. */
  tick(): void {
    const snap = this.game.getSnapshot();
    if (snap.phase === 'ACTIVE') {
      const now = this.clock.now();
      if (!snap.paused && now - this.lastPercept >= this.cfg.stallMs) {
        this.stalled = true;
        this.stalls++;
        this.run.feedStalls++;
        this.emitOwn(() => this.game.bus.emit('TRACKING_LOST', { reason: 'stalled' }));
      } else if (snap.paused && this.lostAt !== null && this.lossTotal + (now - this.lostAt) >= this.lossBudgetMs()) {
        this.voidSurvival = this.game.elapsedMs();
        this.vision.disarm();
        this.game.voidRun('Tracking was lost for too long, so that run did not count. Please try again.');
        return;
      }
    }
    this.publish();
  }

  // ---- internals ------------------------------------------------------------------
  private percept(): void {
    if (this.emittingOwn) return;
    this.lastPercept = this.clock.now();
    // The feed came back after a stall, but the detector never lost the face, so it will not send
    // FACE_DETECTED by itself. The Orchestrator does, so every agent unfreezes the same way.
    if (this.stalled && this.game.getSnapshot().paused) {
      this.emitOwn(() => this.game.bus.emit('FACE_DETECTED', { confidence: 0 }));
    }
  }

  private emitOwn(fn: () => void): void {
    this.emittingOwn = true;
    try { fn(); } finally { this.emittingOwn = false; }
  }

  private freshRun() {
    return {
      decisions: 0, eventsPlayed: 0, eventsCancelled: 0, vetoes: 0, trackingLosses: 0, feedStalls: 0,
      peakThreat: 'CALM' as ThreatLevel, milestones: [] as RunReport['milestones'],
    };
  }

  private beginRun(): void {
    this.lostAt = null;
    this.lossTotal = 0;
    this.stalled = false;
    this.lastPercept = this.clock.now();
    this.run = this.freshRun();
    this.milestone = null;
    this.session = { id: this.newSessionId(), participant: this.game.getSnapshot().participant };
    this.vision.arm();
    this.game.bus.emit('EXPERIMENT_STARTED', { sessionId: this.session.id, participant: this.session.participant, startedAtMs: this.clock.now() });
  }

  private endRun(cause: TerminationCause): void {
    if (!this.session) return;
    this.endLoss();
    const survivalMs = cause === 'blink' ? this.game.getSnapshot().survivalMs : this.voidSurvival;
    this.lastReport = {
      sessionId: this.session.id, participant: this.session.participant, cause,
      survivalMs: Math.round(survivalMs), counts: cause === 'blink' && !this.testing(),
      ...this.run, milestones: [...this.run.milestones], trackingLostMs: Math.round(this.lossTotal),
    };
    this.game.bus.emit('EXPERIMENT_TERMINATED', { sessionId: this.session.id, survivalMs: Math.round(survivalMs), cause });
    this.session = null;
    this.stalled = false;
  }

  private endLoss(): void {
    if (this.lostAt !== null) this.lossTotal += this.clock.now() - this.lostAt;
    this.lostAt = null;
  }

  private publish(): void {
    // The coordinator calls back during construction, before the fields below exist.
    if (!this.listeners || !this.coordinator) return;
    const active = this.game.getSnapshot().phase === 'ACTIVE';
    this.snap = {
      session: this.session,
      agents: this.probes.map((p) => ({ name: p.name, role: p.role, ...p.status() })),
      hold: this.coordinator.hold,
      arbitrations: this.coordinator.arbitrations,
      tally: Object.fromEntries(this.coordinator.tally),
      feed: { stalled: this.stalled, silentMs: active ? Math.round(this.clock.now() - this.lastPercept) : null, stalls: this.stalls },
      milestone: this.milestone,
      lastReport: this.lastReport,
    };
    this.listeners.forEach((l) => l());
  }
}

export { POLICIES };
