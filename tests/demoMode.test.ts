import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EventBus, type BusRecord } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { GameStore } from '../src/core/gameStore';
import type { GamePhase } from '../src/core/events';
import { Orchestrator } from '../src/orchestrator/orchestrator';
import { VisionAgent, type SimulationOptions } from '../src/agents/vision/visionAgent';
import { PerformanceAgent } from '../src/agents/performance/performanceAgent';
import { MemoryResultStore } from '../src/agents/performance/resultStore';
import { DemoController, DEMO_NAME, isUnrecordedRun, type DemoOptions, type Timers } from '../src/demo/demoController';
import { SIM_PROFILES } from '../src/agents/vision/simulatedParticipant';
import { DEFAULT_SETTINGS, factorySettings } from '../src/core/config';

/** Timers the test moves by hand. */
class ManualTimers implements Timers {
  private now = 0; private nextId = 1;
  private items = new Map<number, { at: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number) { const id = this.nextId++; this.items.set(id, { at: this.now + ms, fn }); return id; }
  clearTimeout(h: unknown) { this.items.delete(h as number); }
  advance(ms: number) {
    const end = this.now + ms;
    for (;;) {
      const due = [...this.items.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.items.delete(due[0]); this.now = due[1].at; due[1].fn();
    }
    this.now = end;
  }
  get pending() { return this.items.size; }
}

/** The whole chain with a fake clock: game, Orchestrator, Vision (simulated), Performance, and the demo controller. */
function world(demoDelays?: Partial<{ calibratedMs: number; countdownMs: number; eliminationMs: number; resultMs: number }>) {
  const clock = new FakeClock();
  const bus = new EventBus(() => clock.now());
  const game = new GameStore(bus, clock);
  const vision = new VisionAgent(bus);
  let n = 0;
  const unrecorded = () => isUnrecordedRun(DEFAULT_SETTINGS.admin.testingMode, vision.getSnapshot().simulated); // the same rule the app uses
  const orch = new Orchestrator(game, vision, clock, 5000, false, { newSessionId: () => `S${++n}`, testing: unrecorded });
  const store = new MemoryResultStore();
  const perf = new PerformanceAgent(bus, store, () => 1_000, () => !unrecorded());
  const timers = new ManualTimers();
  const demo = new DemoController({ game, vision, cancelRun: () => { orch.adminReset(); }, timers, delays: demoDelays });
  const phases: GamePhase[] = [];
  bus.on('PHASE_CHANGED', ({ to }) => phases.push(to));
  let frames = 0;
  /** Moves everything forward `ms`, the way the browser's timers would: 33 ms frames, a tick every 250 ms. */
  const run = (ms: number, until?: () => boolean) => {
    for (let t = 0; t < ms; t += 33) {
      clock.advance(33); timers.advance(33);
      vision.stepSimulation(clock.now());
      if (++frames % 8 === 0) orch.tick();
      if (until?.()) return true;
    }
    return until ? until() : false;
  };
  // The bus keeps only its last 500 records and the camera sends 10 per second, so keep everything here.
  const all: BusRecord[] = [];
  bus.onAny((r) => all.push(r));
  const history = (name: string): BusRecord[] => all.filter((r) => r.name === name);
  return { clock, bus, game, vision, orch, perf, store, timers, demo, phases, run, history };
}
const START: DemoOptions = { profile: 'nervous', seed: 7, loop: false };

beforeEach(() => { vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); vi.spyOn(window, 'setInterval').mockReturnValue(1 as unknown as number); vi.spyOn(window, 'clearInterval').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); Object.assign(DEFAULT_SETTINGS.blink, factorySettings().blink); });

describe('Vision Agent with a simulated participant', () => {
  async function toActive(w: ReturnType<typeof world>, opts: SimulationOptions) {
    w.game.go('REGISTRATION'); w.game.setParticipant('P'); w.game.go('CALIBRATION');
    expect(w.vision.useSimulation(opts)).toBe(true);
    await w.vision.start();
    w.vision.startCalibration();
    expect(w.run(10_000, () => w.vision.getSnapshot().calibrated)).toBe(true);
    w.game.go('COUNTDOWN');
    expect(w.game.startRun()).toBe(true);
  }
  it('reports itself as simulated and starts and stops without a camera', async () => {
    const w = world();
    expect(w.vision.getSnapshot()).toMatchObject({ simulated: false, camera: 'off' });
    w.vision.useSimulation({ profile: 'steady', seed: 1 });
    await w.vision.start();
    expect(w.vision.getSnapshot()).toMatchObject({ simulated: true, simProfile: 'steady', camera: 'on' });
    w.vision.stop();
    expect(w.vision.getSnapshot()).toMatchObject({ simulated: true, camera: 'off' });
    expect(w.vision.useSimulation(null)).toBe(true);
    expect(w.vision.getSnapshot()).toMatchObject({ simulated: false, simProfile: '' });
  });
  it('refuses to change the source while it is running', async () => {
    const w = world();
    w.vision.useSimulation({ seed: 1 });
    await w.vision.start();
    expect(w.vision.useSimulation(null)).toBe(false);
    expect(w.vision.getSnapshot().simulated).toBe(true);
  });
  it('calibrates by itself and the calibrated threshold is a normal one', async () => {
    const w = world();
    w.game.go('REGISTRATION'); w.game.go('CALIBRATION');
    w.vision.useSimulation({ seed: 3 });
    await w.vision.start();
    w.vision.startCalibration();
    expect(w.run(8000, () => w.vision.getSnapshot().calibrated)).toBe(true);
    const cal = w.history('CALIBRATION_COMPLETE')[0]!.payload as { threshold: number };
    expect(cal.threshold).toBeGreaterThanOrEqual(DEFAULT_SETTINGS.blink.threshold);
    expect(cal.threshold).toBeLessThanOrEqual(DEFAULT_SETTINGS.blink.maxThreshold);
  });
  it('never blinks before the run is armed', async () => {
    const w = world();
    w.game.go('REGISTRATION'); w.game.go('CALIBRATION');
    w.vision.useSimulation({ seed: 3, override: { baseRate: 50, twitchRate: 50, lookAwayPerMin: 600 } });
    await w.vision.start();
    w.vision.startCalibration();
    w.run(20_000);
    expect(w.history('EYES_CLOSED_CANDIDATE')).toHaveLength(0);
    expect(w.history('TRACKING_LOST')).toHaveLength(0);
    expect(w.history('BLINK_CONFIRMED')).toHaveLength(0);
  });
  it('a simulated blink ends the run through the real kill-switch, within a fraction of a second of the eyes closing', async () => {
    const w = world();
    await toActive(w, { profile: 'nervous', seed: 5, override: { twitchRate: 0, lookAwayPerMin: 0 } });
    const startedAt = w.clock.now();
    expect(w.run(300_000, () => w.game.getSnapshot().phase === 'ELIMINATED')).toBe(true);
    const term = w.history('EXPERIMENT_TERMINATED')[0]!.payload as { cause: string; survivalMs: number };
    expect(term.cause).toBe('blink');
    const firstClosed = w.history('EYES_CLOSED_CANDIDATE').find((r) => r.t >= startedAt)!;
    expect(term.survivalMs).toBeGreaterThanOrEqual(firstClosed.t - startedAt);
    expect(term.survivalMs).toBeLessThanOrEqual(firstClosed.t - startedAt + 400);
    expect(w.vision.getSnapshot()).toMatchObject({ armed: false, camera: 'off' });
  });
  it('twitches and look-aways alone never end a run in ten simulated minutes', async () => {
    const w = world();
    await toActive(w, { seed: 9, override: { baseRate: 0, strainRate: 0, scareGain: 0, twitchRate: 1.5, lookAwayPerMin: 4 } });
    w.run(600_000);
    expect(w.game.getSnapshot().phase).toBe('ACTIVE');
    expect(w.history('BLINK_CONFIRMED')).toHaveLength(0);
    // there were plenty of flickers: partial lid dips, seen as raised scores on open-eye frames, never as closures
    const raised = w.history('EYES_OPEN').filter((e) => (e.payload as { left: number }).left > 0.12);
    expect(raised.length).toBeGreaterThan(20);
    expect(w.history('TRACKING_LOST').length).toBeGreaterThanOrEqual(2); // the total time away is capped so the loss budget is not used up
    expect(w.orch.getSnapshot().feed.stalls).toBe(0); // looking away is not a frozen feed
  });
  it('looking away pauses the survival timer and it resumes when the face is back', async () => {
    const w = world();
    await toActive(w, { seed: 10, override: { baseRate: 0, strainRate: 0, scareGain: 0, twitchRate: 0, lookAwayPerMin: 30 } });
    let sawPause = false; let sawResume = false; let frozenAt = -1;
    w.run(120_000, () => {
      const s = w.game.getSnapshot();
      if (s.paused && !sawPause) { sawPause = true; frozenAt = w.game.elapsedMs(); }
      else if (s.paused) expect(w.game.elapsedMs()).toBe(frozenAt);
      else if (sawPause && !s.paused) sawResume = true;
      return sawResume;
    });
    expect(sawPause && sawResume).toBe(true);
    expect(w.game.getSnapshot().phase).toBe('ACTIVE');
  });
  it('a scare event on the bus makes a calm participant blink soon after', async () => {
    const w = world();
    await toActive(w, { seed: 12, override: { baseRate: 0, strainRate: 0, twitchRate: 0, lookAwayPerMin: 0, scareGain: 40, scareFadeMs: 1000 } });
    w.run(60_000);
    expect(w.game.getSnapshot().phase).toBe('ACTIVE'); // nothing frightening happened, nothing happens
    w.bus.emit('HORROR_EVENT_STARTED', { eventId: 'x', durationMs: 4000 });
    expect(w.run(5000, () => w.game.getSnapshot().phase === 'ELIMINATED')).toBe(true);
  });
  it('is repeatable: the same seed ends the run at the same moment', async () => {
    const times: number[] = [];
    for (let i = 0; i < 2; i++) {
      const w = world();
      await toActive(w, { profile: 'average', seed: 99 });
      w.run(600_000, () => w.game.getSnapshot().phase === 'ELIMINATED');
      times.push(w.game.getSnapshot().survivalMs);
    }
    expect(times[0]).toBe(times[1]);
    expect(times[0]).toBeGreaterThan(0);
  });
});

describe('DemoController', () => {
  it('plays a whole run by itself: name, calibration, countdown, blink, result, then back to the start screen', async () => {
    const w = world();
    expect(w.demo.start(START)).toBe(true);
    w.run(200); // the controller reacts on the next timer, never inside another agent's call
    expect(w.game.getSnapshot()).toMatchObject({ phase: 'CALIBRATION', participant: DEMO_NAME });
    expect(w.run(900_000, () => w.game.getSnapshot().phase === 'RESULT')).toBe(true);
    expect(w.phases).toEqual(['REGISTRATION', 'CALIBRATION', 'COUNTDOWN', 'ACTIVE', 'ELIMINATED', 'RESULT']);
    expect(w.demo.getSnapshot()).toMatchObject({ active: true, runs: 1 });
    expect(w.game.getSnapshot().survivalMs).toBeGreaterThan(0);
    w.run(13_000); // the result stays up, then the demo ends
    expect(w.demo.getSnapshot()).toMatchObject({ active: false, message: 'The demo run is over.' });
    expect(w.game.getSnapshot()).toMatchObject({ phase: 'WELCOME', participant: '' });
    expect(w.vision.getSnapshot().simulated).toBe(false);
  });
  it('the run ends because of a blink that the detector confirmed, never by the controller', () => {
    const w = world();
    w.demo.start(START);
    w.run(900_000, () => w.game.getSnapshot().phase === 'RESULT');
    expect(w.history('BLINK_CONFIRMED')).toHaveLength(1);
    expect((w.history('EXPERIMENT_TERMINATED')[0]!.payload as { cause: string }).cause).toBe('blink');
    expect(w.orch.getSnapshot().lastReport).toMatchObject({ cause: 'blink', counts: false, participant: DEMO_NAME });
  });
  it('a single demo run ends the demo if someone taps "Next participant" on the result screen', () => {
    const w = world();
    w.demo.start(START);
    expect(w.run(900_000, () => w.game.getSnapshot().phase === 'RESULT')).toBe(true);
    w.game.nextParticipant();
    w.run(300);
    expect(w.demo.getSnapshot()).toMatchObject({ active: false, message: 'The demo run is over.' });
    expect(w.game.getSnapshot()).toMatchObject({ phase: 'WELCOME', participant: '' });
    expect(w.vision.getSnapshot().simulated).toBe(false);
  });
  it('a simulated run is never saved, ranked or put on the leaderboard', async () => {
    const w = world();
    w.demo.start(START);
    w.run(900_000, () => w.game.getSnapshot().phase === 'RESULT');
    await w.perf.settled();
    expect(await w.store.all()).toHaveLength(0);
    expect(w.perf.getSnapshot()).toMatchObject({ testRun: true, last: null });
    expect(w.perf.getSnapshot().board).toHaveLength(0);
  });
  it('a real participant right after the demo IS saved', async () => {
    const w = world();
    w.demo.start(START);
    w.run(900_000, () => w.game.getSnapshot().phase === 'RESULT');
    w.run(13_000);
    expect(w.demo.active).toBe(false);
    // a real person now: the source is back to the camera, so a blink is recorded
    w.game.go('REGISTRATION'); w.game.setParticipant('Real Visitor'); w.game.go('CALIBRATION'); w.game.go('COUNTDOWN'); w.game.startRun();
    w.bus.emit('BLINK_CONFIRMED', { atMs: 1, left: 1, right: 1 });
    await w.perf.settled();
    expect((await w.store.all()).map((r) => r.name)).toEqual(['Real Visitor']);
  });
  it('keep-going mode plays several runs with different participants and keeps them out of the store', async () => {
    const w = world();
    w.demo.start({ profile: 'nervous', seed: 20, loop: true });
    expect(w.run(3_000_000, () => w.demo.getSnapshot().runs >= 3)).toBe(true);
    expect(w.demo.active).toBe(true);
    const survivals = w.history('EXPERIMENT_TERMINATED').map((r) => (r.payload as { survivalMs: number }).survivalMs);
    expect(survivals.length).toBeGreaterThanOrEqual(3);
    expect(new Set(survivals).size).toBeGreaterThan(1); // each run uses a different seed
    await w.perf.settled();
    expect(await w.store.all()).toHaveLength(0);
  });
  it('Stop cancels a run in progress with no score and returns to the start screen', () => {
    const w = world();
    w.demo.start(START);
    expect(w.run(900_000, () => w.game.getSnapshot().phase === 'ACTIVE')).toBe(true);
    w.run(2000);
    w.demo.stop('Stopped by the operator.');
    expect(w.game.getSnapshot()).toMatchObject({ phase: 'WELCOME', participant: '' });
    expect((w.history('EXPERIMENT_TERMINATED')[0]!.payload as { cause: string }).cause).toBe('admin_reset');
    expect(w.demo.getSnapshot()).toMatchObject({ active: false, message: 'Stopped by the operator.' });
    expect(w.vision.getSnapshot()).toMatchObject({ simulated: false, camera: 'off', armed: false });
    w.run(60_000); // nothing carries on by itself
    expect(w.game.getSnapshot().phase).toBe('WELCOME');
    expect(w.timers.pending).toBe(0);
  });
  it('Stop during sign-up, calibration or countdown also returns to the start screen', () => {
    for (const target of ['CALIBRATION', 'COUNTDOWN'] as GamePhase[]) {
      const w = world();
      w.demo.start(START);
      expect(w.run(60_000, () => w.game.getSnapshot().phase === target)).toBe(true);
      w.demo.stop();
      expect(w.game.getSnapshot().phase).toBe('WELCOME');
      expect(w.vision.getSnapshot()).toMatchObject({ camera: 'off', simulated: false });
      expect(w.timers.pending).toBe(0);
    }
  });
  it('Stop on the elimination screen lets the run finish, moves on to the result even if no screen is showing, and starts nothing', () => {
    const w = world();
    w.demo.start({ ...START, loop: true });
    expect(w.run(900_000, () => w.game.getSnapshot().phase === 'ELIMINATED')).toBe(true);
    w.demo.stop('Stopped by the operator.');
    expect(w.game.getSnapshot().phase).toBe('ELIMINATED'); // not cut short
    expect(w.demo.active).toBe(false);
    w.run(6000);
    expect(w.game.getSnapshot().phase).toBe('RESULT');
    w.run(60_000);
    expect(w.game.getSnapshot().phase).toBe('RESULT'); // nothing restarts
    expect(w.vision.getSnapshot().simulated).toBe(false);
    expect(w.timers.pending).toBe(0);
  });
  it("an operator's cancel from Admin Mode stops the demo too, instead of starting the next run", () => {
    const w = world();
    w.demo.start({ ...START, loop: true });
    w.run(900_000, () => w.game.getSnapshot().phase === 'ACTIVE');
    w.orch.adminReset(); // the Cancel button in Run control
    w.run(200);
    expect(w.demo.active).toBe(false);
    expect(w.demo.getSnapshot().message).toContain('operator cancelled');
    expect(w.game.getSnapshot().phase).toBe('WELCOME');
  });
  it('returning to the start screen by hand stops the demo', () => {
    const w = world();
    w.demo.start({ ...START, loop: true });
    w.run(60_000, () => w.game.getSnapshot().phase === 'COUNTDOWN');
    w.orch.adminReset();
    w.run(200);
    expect(w.demo.active).toBe(false);
    expect(w.game.getSnapshot().phase).toBe('WELCOME');
  });
  it('does not start while a run, calibration or the elimination screen is in the way, and says why', () => {
    for (const phase of ['CALIBRATION', 'COUNTDOWN', 'ACTIVE', 'ELIMINATED'] as GamePhase[]) {
      const w = world();
      w.game.go('REGISTRATION'); w.game.go('CALIBRATION');
      if (phase !== 'CALIBRATION') w.game.go('COUNTDOWN');
      if (phase === 'ACTIVE' || phase === 'ELIMINATED') w.game.startRun();
      if (phase === 'ELIMINATED') w.game.eliminate();
      expect(w.demo.start(START)).toBe(false);
      expect(w.demo.active).toBe(false);
      expect(w.demo.getSnapshot().message).toContain('Finish or cancel');
      expect(w.game.getSnapshot().phase).toBe(phase);
    }
  });
  it('cannot be started twice', () => {
    const w = world();
    expect(w.demo.start(START)).toBe(true);
    expect(w.demo.start(START)).toBe(false);
  });
  it('if the player screens are not showing, it still starts the run and moves past the elimination screen', () => {
    const w = world({ countdownMs: 1000, eliminationMs: 1000, resultMs: 500 });
    w.demo.start(START);
    expect(w.run(900_000, () => w.game.getSnapshot().phase === 'ACTIVE')).toBe(true);
    expect(w.run(900_000, () => w.game.getSnapshot().phase === 'RESULT')).toBe(true);
  });
  it('gives up after three voided runs in a row instead of looping forever', () => {
    const w = world();
    // a participant that turns away for good: the loss budget is always exceeded
    DEFAULT_SETTINGS.blink.lossBudgetMs = 5000;
    const original = w.vision.useSimulation.bind(w.vision);
    vi.spyOn(w.vision, 'useSimulation').mockImplementation((o) => original(o && { ...o, awayBudgetMs: 1e9, override: { baseRate: 0, strainRate: 0, scareGain: 0, twitchRate: 0, lookAwayPerMin: 600 } }));
    w.demo.start({ ...START, loop: true });
    w.run(3_000_000, () => !w.demo.active);
    expect(w.demo.active).toBe(false);
    expect(w.demo.getSnapshot().message).toContain('voided');
    expect(w.history('EXPERIMENT_TERMINATED').filter((r) => (r.payload as { cause: string }).cause === 'tracking_void')).toHaveLength(3);
    expect(w.game.getSnapshot().phase).toBe('WELCOME');
  });
  it('the recording rule: testing mode and simulation are both kept out of the results, a real run is not', () => {
    expect(isUnrecordedRun(false, false)).toBe(false);
    expect(isUnrecordedRun(true, false)).toBe(true);
    expect(isUnrecordedRun(false, true)).toBe(true);
    expect(isUnrecordedRun(true, true)).toBe(true);
  });
  it('the three profiles are offered with different lasting power', () => {
    expect(SIM_PROFILES.steady.baseRate).toBeLessThan(SIM_PROFILES.average.baseRate);
    expect(SIM_PROFILES.average.baseRate).toBeLessThan(SIM_PROFILES.nervous.baseRate);
  });
});
