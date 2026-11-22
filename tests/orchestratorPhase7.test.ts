import { describe, it, expect } from 'vitest';
import { GameStore } from '../src/core/gameStore';
import { EventBus, type BusRecord } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { Orchestrator } from '../src/orchestrator/orchestrator';
import { POLICIES } from '../src/orchestrator/coordinator';

const CFG = { settleMs: 3000, recoveryMs: 3000, stallMs: 1500 };

function setup() {
  const clock = new FakeClock();
  const game = new GameStore(new EventBus(() => clock.now()), clock);
  const vision = { arm() {}, disarm() {}, stop() {} };
  let n = 0;
  const orch = new Orchestrator(game, vision, clock, 5000, false, { settings: CFG, newSessionId: () => `S${++n}` });
  const events: BusRecord[] = [];
  game.bus.onAny((r) => events.push(r));
  const bus = game.bus;
  const toActive = (name = 'Ada') => {
    game.go('REGISTRATION'); game.setParticipant(name); game.go('CALIBRATION'); game.go('COUNTDOWN');
    game.startRun();
  };
  /** Time passes with a live camera feed (10 percepts per second), checking the orchestrator each 250 ms. */
  const live = (ms: number) => {
    for (let t = 0; t < ms; t += 100) {
      clock.advance(100);
      bus.emit('EYES_OPEN', { left: 0.1, right: 0.1, confidence: 1 });
      if ((t + 100) % 200 === 0) orch.tick();
    }
  };
  /** Time passes with NO camera percepts. */
  const silent = (ms: number) => { for (let t = 0; t < ms; t += 250) { clock.advance(250); orch.tick(); } };
  const propose = (eventId = 'shadow_pass', decisionId = 1) => bus.emit('HORROR_EVENT_PROPOSED', { decisionId, eventId, reason: 'test' });
  const last = (name: string) => [...events].reverse().find((e) => e.name === name);
  const names = () => events.map((e) => e.name);
  return { clock, game, orch, bus, events, toActive, live, silent, propose, last, names };
}

describe('Coordination: Director proposes, Orchestrator decides', () => {
  it('approves a proposal in normal play and forwards it to the Horror Agent', () => {
    const s = setup(); s.toActive(); s.live(5000);
    s.propose('whisper', 7);
    expect(s.last('HORROR_EVENT_SELECTED')?.payload).toEqual({ eventId: 'whisper', reason: 'test' });
    expect(s.orch.getSnapshot().arbitrations.at(-1)).toMatchObject({ decisionId: 7, approved: true, policy: 'APPROVE' });
  });
  it('SETTLE-IN: vetoes events in the first seconds of a run', () => {
    const s = setup(); s.toActive(); s.live(1000);
    s.propose('whisper', 3);
    expect(s.names()).not.toContain('HORROR_EVENT_SELECTED');
    expect(s.last('HORROR_EVENT_VETOED')?.payload).toMatchObject({ decisionId: 3, policy: 'SETTLE-IN' });
  });
  it('FROZEN: vetoes while tracking is lost', () => {
    const s = setup(); s.toActive(); s.live(5000);
    s.bus.emit('TRACKING_LOST', { reason: 'no_face' });
    s.propose();
    expect(s.last('HORROR_EVENT_VETOED')?.payload).toMatchObject({ policy: 'FROZEN' });
  });
  it('RECOVERY: vetoes right after tracking returns, approves again once the player has resettled', () => {
    const s = setup(); s.toActive(); s.live(5000);
    s.bus.emit('TRACKING_LOST', { reason: 'no_face' });
    s.silent(1000);
    s.bus.emit('FACE_DETECTED', { confidence: 1 });
    s.live(1000);
    s.propose('shadow_pass', 1);
    expect(s.last('HORROR_EVENT_VETOED')?.payload).toMatchObject({ decisionId: 1, policy: 'RECOVERY' });
    s.live(2100);
    s.propose('shadow_pass', 2);
    expect(s.last('HORROR_EVENT_SELECTED')).toBeDefined();
  });
  it('OPERATOR-HOLD: the operator can hold all scares and release them', () => {
    const s = setup(); s.toActive(); s.live(5000);
    s.orch.setHold(true);
    s.propose('shadow_pass', 1);
    expect(s.last('HORROR_EVENT_VETOED')?.payload).toMatchObject({ policy: 'OPERATOR-HOLD' });
    s.orch.setHold(false);
    s.propose('shadow_pass', 2);
    expect(s.last('HORROR_EVENT_SELECTED')).toBeDefined();
  });
  it('NOT-RUNNING: proposals outside a run are refused', () => {
    const s = setup();
    s.propose();
    expect(s.last('HORROR_EVENT_VETOED')?.payload).toMatchObject({ policy: 'NOT-RUNNING' });
  });
  it('policies are checked in a fixed order and the first match decides (FROZEN beats OPERATOR-HOLD)', () => {
    expect(POLICIES.map((p) => p.id)).toEqual(['NOT-RUNNING', 'FROZEN', 'SETTLE-IN', 'RECOVERY', 'OPERATOR-HOLD']);
    const s = setup(); s.toActive(); s.live(5000);
    s.orch.setHold(true);
    s.bus.emit('TRACKING_LOST', { reason: 'no_face' });
    s.propose();
    expect(s.last('HORROR_EVENT_VETOED')?.payload).toMatchObject({ policy: 'FROZEN' });
    expect(s.orch.getSnapshot().tally).toMatchObject({ FROZEN: 1 });
  });
});

describe('Watchdog: a frozen camera feed is tracking loss, never a free pass', () => {
  it('pauses the run when the feed goes silent, with reason "stalled"', () => {
    const s = setup(); s.toActive(); s.live(2000);
    expect(s.game.getSnapshot().paused).toBe(false);
    s.silent(1500);
    expect(s.game.getSnapshot().paused).toBe(true);
    expect(s.last('TRACKING_LOST')?.payload).toEqual({ reason: 'stalled' });
    expect(s.orch.getSnapshot().feed).toMatchObject({ stalled: true, stalls: 1 });
  });
  it('does not stall while percepts keep arriving', () => {
    const s = setup(); s.toActive(); s.live(20_000);
    expect(s.game.getSnapshot().paused).toBe(false);
    expect(s.orch.getSnapshot().feed.stalls).toBe(0);
  });
  it('resumes everyone (one FACE_DETECTED) as soon as the feed comes back', () => {
    const s = setup(); s.toActive(); s.live(2000); s.silent(1750);
    const frozenAt = s.game.elapsedMs();
    s.silent(2000);
    expect(s.game.elapsedMs()).toBe(frozenAt);   // the timer really was frozen
    s.live(200);
    expect(s.game.getSnapshot().paused).toBe(false);
    expect(s.events.filter((e) => e.name === 'FACE_DETECTED')).toHaveLength(1);
    expect(s.orch.getSnapshot().feed.stalled).toBe(false);
  });
  it('a long stall uses up the loss budget and voids the run, like any tracking loss', () => {
    const s = setup(); s.toActive(); s.live(2000);
    s.silent(1500 + 5250);
    expect(s.game.getSnapshot().phase).toBe('REGISTRATION');
    expect(s.last('EXPERIMENT_TERMINATED')?.payload).toMatchObject({ cause: 'tracking_void' });
  });
  it('does nothing outside a run (no camera needed on the welcome screen)', () => {
    const s = setup(); s.silent(10_000);
    expect(s.names()).not.toContain('TRACKING_LOST');
  });
});

describe('Lifecycle: session id, start and termination messages', () => {
  it('starts a session with a fresh id and the participant name', () => {
    const s = setup(); s.toActive('Grace');
    expect(s.last('EXPERIMENT_STARTED')?.payload).toMatchObject({ sessionId: 'S1', participant: 'Grace' });
    expect(s.orch.getSnapshot().session).toEqual({ id: 'S1', participant: 'Grace' });
  });
  it('a blink terminates with cause "blink" and the exact frozen survival time', () => {
    const s = setup(); s.toActive(); s.live(12_300);
    s.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(s.last('EXPERIMENT_TERMINATED')?.payload).toEqual({ sessionId: 'S1', survivalMs: 12_300, cause: 'blink' });
    expect(s.orch.getSnapshot().session).toBeNull();
  });
  it('the fast path is still synchronous: the run has ended before emit() returns', () => {
    const s = setup(); s.toActive(); s.live(4000);
    s.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(s.game.getSnapshot().phase).toBe('ELIMINATED');
  });
  it('each run gets its own session id', () => {
    const s = setup(); s.toActive(); s.live(4000);
    s.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    s.game.go('RESULT'); s.game.nextParticipant();
    s.game.setParticipant('Bo'); s.game.go('CALIBRATION'); s.game.go('COUNTDOWN'); s.game.startRun();
    expect(s.orch.getSnapshot().session?.id).toBe('S2');
  });
});

describe('Run report and milestones', () => {
  it('summarizes the run for the Performance Agent', () => {
    const s = setup(); s.toActive('Ada'); s.live(5000);
    s.bus.emit('DIRECTOR_DECISION', { id: 1, choice: 'shadow_pass' });
    s.propose('shadow_pass', 1);
    s.bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'shadow_pass', cancelled: false });
    s.bus.emit('TRACKING_LOST', { reason: 'no_face' }); s.silent(1000); s.bus.emit('FACE_DETECTED', { confidence: 1 });
    s.propose('whisper', 2); // RECOVERY veto
    s.bus.emit('THREAT_LEVEL_CHANGED', { from: 'CALM', to: 'UNEASY', survivalMs: 15_000 });
    s.live(500);
    s.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(s.orch.getSnapshot().lastReport).toEqual({
      sessionId: 'S1', participant: 'Ada', cause: 'blink', survivalMs: 5500, counts: true,
      decisions: 1, eventsPlayed: 1, eventsCancelled: 0, vetoes: 1, trackingLosses: 1, trackingLostMs: 1000,
      feedStalls: 0, peakThreat: 'UNEASY',
      milestones: [{ level: 'UNEASY', label: 'Experiment phase II', atMs: 15_000 }],
    });
  });
  it('a voided run is reported but does not count for the leaderboard', () => {
    const s = setup(); s.toActive(); s.live(3000);
    s.bus.emit('TRACKING_LOST', { reason: 'no_face' }); s.silent(5250);
    expect(s.orch.getSnapshot().lastReport).toMatchObject({ cause: 'tracking_void', counts: false, survivalMs: 3000 });
  });
  it('announces escalation tiers as experiment phase milestones (up only)', () => {
    const s = setup(); s.toActive(); s.live(3000);
    s.bus.emit('THREAT_LEVEL_CHANGED', { from: 'UNEASY', to: 'DANGER', survivalMs: 40_000 });
    expect(s.orch.getSnapshot().milestone).toEqual({ level: 'DANGER', label: 'Experiment phase III', atMs: 40_000 });
    s.bus.emit('THREAT_LEVEL_CHANGED', { from: 'DANGER', to: 'UNEASY', survivalMs: 41_000 });
    expect(s.orch.getSnapshot().milestone?.level).toBe('DANGER');
  });
});

describe('Agent registry', () => {
  it('reports each registered agent through its probe; re-registering replaces the entry', () => {
    const s = setup();
    s.orch.register({ name: 'Vision', role: 'sees', status: () => ({ state: 'online', detail: 'ok' }) });
    s.orch.register({ name: 'Horror', role: 'acts', status: () => ({ state: 'idle', detail: '' }) });
    s.orch.register({ name: 'Vision', role: 'sees', status: () => ({ state: 'fault', detail: 'unplugged' }) });
    expect(s.orch.getSnapshot().agents.map((a) => [a.name, a.state])).toEqual([['Horror', 'idle'], ['Vision', 'fault']]);
  });
});
