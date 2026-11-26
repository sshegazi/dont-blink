import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/eventBus';
import { FakeClock } from '../src/core/clock';
import { GameStore } from '../src/core/gameStore';
import { Orchestrator } from '../src/orchestrator/orchestrator';
import { KnowledgeAgent } from '../src/agents/knowledge/knowledgeAgent';
import { EVENT_FRAMES } from '../src/ai/kb/eventFrames';

/** A KnowledgeAgent on a bus with a controllable clock and survival time. */
function setup(phase: 'WELCOME' | 'ACTIVE' = 'ACTIVE') {
  const clock = new FakeClock();
  const bus = new EventBus(() => 0);
  let survival = 0;
  const agent = new KnowledgeAgent(bus, () => survival, phase, clock);
  const at = (ms: number) => { survival = ms; clock.advance(0); agent.tick(); return agent.getSnapshot(); };
  return { clock, bus, agent, at, setSurvival: (ms: number) => { survival = ms; } };
}

describe('KnowledgeAgent: rule "survival exceeds a threshold -> raise the difficulty state"', () => {
  it('maps survival time onto the configured threat tiers', () => {
    const { at } = setup();
    expect(at(0).threat).toBe('CALM');
    expect(at(5_999).threat).toBe('CALM');
    expect(at(6_000).threat).toBe('UNEASY');
    expect(at(16_000).threat).toBe('DANGER');
    expect(at(40_000).threat).toBe('CRITICAL');
  });
  it('emits THREAT_LEVEL_CHANGED once per escalation, with the right levels', () => {
    const { bus, at } = setup();
    const seen: string[] = [];
    bus.on('THREAT_LEVEL_CHANGED', (p) => seen.push(`${p.from}->${p.to}`));
    at(0); at(7_000); at(8_000); at(17_000);
    expect(seen).toEqual(['CALM->UNEASY', 'UNEASY->DANGER']);
  });
});

describe('KnowledgeAgent: rule "threat increased -> re-evaluate the actions"', () => {
  it('flags re-evaluation on the update where the threat rose, and clears it on the next', () => {
    const { at } = setup();
    at(0);
    expect(at(15_500).needs).toEqual(['reevaluate_actions']);
    expect(at(15_800).needs).toEqual([]);
  });
});

describe('KnowledgeAgent: availability of horror events', () => {
  it('gates events by threat level', () => {
    const { clock, bus, at } = setup();
    bus.emit('SCENE_CHANGED', { watcher: 2, dark: 0 }); // the approach also needs the Watcher halfway
    const calm = at(1000);
    expect(calm.available).toContain('footsteps');
    expect(calm.available).not.toContain('the_approach');
    expect(calm.unavailable).toContainEqual({ event: 'the_approach', reason: 'threat_too_low' });
    clock.advance(11_000); // the approach also needs 10 s of stable tracking
    expect(at(45_000).available).toContain('the_approach');
  });
  it('rule "recently executed -> temporarily unavailable": cooldown starts, then expires', () => {
    const { bus, clock, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'footsteps', durationMs: 4000 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'footsteps', cancelled: false });
    clock.advance(2000);
    expect(at(5000).unavailable).toContainEqual({ event: 'footsteps', reason: 'cooldown' });
    clock.advance(16_001); // footsteps cooldown is 18 s
    const later = at(5_500); // still CALM, so no scare is due yet
    expect(later.unavailable).not.toContainEqual({ event: 'footsteps', reason: 'cooldown' });
    expect(later.available).toContain('footsteps');
  });
  it('no overlapping events: everything is unavailable while one is running', () => {
    const { bus, clock, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'footsteps', durationMs: 4000 });
    const s = at(1500);
    expect(s.available).toEqual([]);
    expect(s.unavailable.filter((u) => u.reason === 'busy').length).toBe(EVENT_FRAMES.length);
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'footsteps', cancelled: false });
    clock.advance(2000); // past the shadow's settle time
    expect(at(1600).available.length).toBeGreaterThan(0);
  });
  it('a cooldown is per event: other events stay available', () => {
    const { bus, clock, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'footsteps', durationMs: 4000 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'footsteps', cancelled: false });
    clock.advance(2000);
    const s = at(5000);
    expect(s.available).toContain('whisper');
    expect(s.available).not.toContain('footsteps');
  });
});

describe('KnowledgeAgent: exhibition pacing (SCARE-DUE)', () => {
  it('past CALM with no jumpscare for 11 s, teasers step aside; scares, the Watcher and waiting stay', () => {
    const { at } = setup();
    expect(at(10_000).unavailable.filter((u) => u.reason === 'scare_due')).toEqual([]); // not yet due
    const s = at(12_000);
    const due = s.unavailable.filter((u) => u.reason === 'scare_due').map((u) => u.event);
    expect(due).toEqual(expect.arrayContaining(['footsteps', 'flicker', 'cam_cut', 'unfold']));
    expect(due).not.toContain('face_reveal');
    expect(due).not.toContain('watcher_appears');
    expect(s.available).toContain('face_reveal');
  });
  it('a jumpscare resets the clock: teasers come back until the next one is due', () => {
    const { bus, clock, at } = setup();
    at(12_000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'face_reveal', durationMs: 6600 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'face_reveal', cancelled: false });
    clock.advance(5000);
    expect(at(17_000).unavailable.filter((u) => u.reason === 'scare_due')).toEqual([]);
    clock.advance(7000);
    expect(at(24_000).unavailable.some((u) => u.reason === 'scare_due')).toBe(true);
  });
});

describe('KnowledgeAgent: overtime (for the visitor who will not blink)', () => {
  it('the light surges and the Watcher\'s return only exist past 60 s', () => {
    const { bus, clock, at } = setup();
    const spend = () => { bus.emit('HORROR_EVENT_STARTED', { eventId: 'the_approach', durationMs: 4600 }); bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'the_approach', cancelled: false }); };
    at(40_000); spend(); clock.advance(10_000); // the climax has happened (CLIMAX-FIRST holds scares back until it has)
    const early = at(50_000);
    expect(early.unavailable).toContainEqual({ event: 'surge', reason: 'not_overtime' });
    expect(early.unavailable).toContainEqual({ event: 'the_return', reason: 'not_overtime' });
    const late = at(65_000);
    expect(late.unavailable.filter((u) => u.reason === 'not_overtime')).toEqual([]);
    expect(late.available).toEqual(expect.arrayContaining(['the_return']));
  });
  it('in overtime a scare is due after 6 s instead of 11 s; the teasers step aside but the Watcher keeps coming', () => {
    const { bus, clock, at } = setup();
    at(45_000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'the_approach', durationMs: 4600 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'the_approach', cancelled: false });
    clock.advance(17_000);
    at(62_000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'the_return', durationMs: 3800 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'the_return', cancelled: false });
    clock.advance(5000);
    expect(at(67_000).unavailable.filter((u) => u.reason === 'scare_due')).toEqual([]);
    clock.advance(2000);
    const due = at(69_000).unavailable.filter((u) => u.reason === 'scare_due').map((u) => u.event);
    expect(due).toEqual(expect.arrayContaining(['footsteps', 'whisper']));
    expect(due).not.toContain('watcher_step');
    expect(due).not.toContain('face_reveal');
  });
});

describe('KnowledgeAgent: the climax comes first', () => {
  it('a live camera can keep the approach impossible: then nothing waits for it (the run never goes quiet)', () => {
    const { at } = setup();
    // no Watcher in the corridor (the approach needs it halfway): the other scares are not held back
    expect(at(40_000).unavailable.filter((u) => u.reason === 'climax_first')).toEqual([]);
  });
  it('at CRITICAL, with the approach possible, the other jumpscares wait for it, but at most 20 s without a scare', () => {
    const { bus, clock, at } = setup();
    clock.advance(12_000); // tracking steady for longer than the approach needs
    bus.emit('SCENE_CHANGED', { watcher: 2, dark: 0.3 });
    at(30_000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'face_reveal', durationMs: 5700 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'face_reveal', cancelled: false });
    clock.advance(10_000);
    expect(at(40_000).unavailable).toContainEqual({ event: 'crawler_rush', reason: 'climax_first' });
    // 20 s with no scare and the approach still has not come: the hold lifts, something else may scare
    clock.advance(11_000);
    expect(at(51_000).unavailable.filter((u) => u.reason === 'climax_first')).toEqual([]);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'the_approach', durationMs: 4600 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'the_approach', cancelled: false });
    clock.advance(25_000);
    expect(at(65_000).unavailable.filter((u) => u.reason === 'climax_first')).toEqual([]);
  });
});

describe('KnowledgeAgent: scare rotation', () => {
  it('neither of the last two jumpscares can come next', () => {
    const { bus, clock, at } = setup();
    for (const id of ['the_approach', 'crawler_rush', 'face_reveal']) {
      at(40_000);
      bus.emit('HORROR_EVENT_STARTED', { eventId: id, durationMs: 3000 });
      bus.emit('HORROR_EVENT_COMPLETED', { eventId: id, cancelled: false });
      clock.advance(25_000);
    }
    const s = at(95_000);
    expect(s.unavailable).toContainEqual({ event: 'crawler_rush', reason: 'just_seen' });
    expect(s.unavailable).toContainEqual({ event: 'face_reveal', reason: 'just_seen' });
    expect(s.available).toContain('the_return');
  });
});

describe('KnowledgeAgent: corridor rules', () => {
  /** DANGER, tracking long stable, and the Watcher already halfway down the corridor. */
  const danger = () => { const k = setup(); k.clock.advance(11_000); k.bus.emit('SCENE_CHANGED', { watcher: 2, dark: 0 }); k.at(45_000); return k; };
  it('SETTLING: after an event, nothing starts until its settle time has passed', () => {
    const { bus, clock, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'flicker', durationMs: 3000 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'flicker', cancelled: false }); // settle 2.5 s
    clock.advance(1000);
    const settling = at(4000);
    expect(settling.available).toEqual([]);
    expect(settling.unavailable.filter((u) => u.reason === 'settling')).toHaveLength(EVENT_FRAMES.length);
    clock.advance(1600);
    expect(at(5600).unavailable.some((u) => u.reason === 'settling')).toBe(false);
  });
  it('WATCHER-ABSENT: it cannot step closer before it has appeared', () => {
    const { bus, at } = danger();
    bus.emit('SCENE_CHANGED', { watcher: 0, dark: 0 });
    const s = at(46_000);
    expect(s.unavailable).toContainEqual({ event: 'watcher_step', reason: 'watcher_absent' });
    expect(s.available).toContain('watcher_appears');
  });
  it('WATCHER-ALREADY-HERE: once in the corridor it cannot appear again, but it can step closer', () => {
    const { bus, at } = danger();
    bus.emit('SCENE_CHANGED', { watcher: 1, dark: 0 });
    const s = at(46_000);
    expect(s.unavailable).toContainEqual({ event: 'watcher_appears', reason: 'watcher_present' });
    expect(s.available).toContain('watcher_step');
  });
  it('WATCHER-AT-LIMIT: at distance 3 it comes no closer outside the climax', () => {
    const { bus, at } = danger();
    bus.emit('SCENE_CHANGED', { watcher: 3, dark: 0.4 });
    const s = at(46_000);
    expect(s.unavailable).toContainEqual({ event: 'watcher_step', reason: 'watcher_close' });
    expect(s.available).toContain('the_approach');
  });
  it('CLIMAX-NEEDS-WATCHER: the approach is the payoff, only after the Watcher came at least halfway', () => {
    const { bus, at } = danger();
    bus.emit('SCENE_CHANGED', { watcher: 1, dark: 0 });
    expect(at(46_000).unavailable).toContainEqual({ event: 'the_approach', reason: 'watcher_not_close' });
    bus.emit('SCENE_CHANGED', { watcher: 2, dark: 0 });
    expect(at(46_500).available).toContain('the_approach');
  });
  it('CLIMAX-SPENT: the approach happens at most once per run, and is available again next run', () => {
    const { bus, clock, at } = danger();
    expect(at(45_500).available).toContain('the_approach');
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'the_approach', durationMs: 5500 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'the_approach', cancelled: false });
    clock.advance(30_000);
    expect(at(80_000).unavailable).toContainEqual({ event: 'the_approach', reason: 'already_spent' });
    bus.emit('PHASE_CHANGED', { from: 'RESULT', to: 'REGISTRATION' });
    bus.emit('PHASE_CHANGED', { from: 'COUNTDOWN', to: 'ACTIVE' });
    expect(at(0).unavailable).not.toContainEqual({ event: 'the_approach', reason: 'already_spent' });
  });
  it('CLIMAX-NEEDS-TRACKING: after a tracking loss, the approach waits for 10 s of stable tracking', () => {
    const { bus, clock, at } = danger();
    expect(at(45_500).available).toContain('the_approach');
    bus.emit('TRACKING_LOST', { reason: 'no_face' });
    bus.emit('FACE_DETECTED', { confidence: 1 });
    clock.advance(4000);
    expect(at(49_000).unavailable).toContainEqual({ event: 'the_approach', reason: 'tracking_unstable' });
    clock.advance(6001);
    expect(at(55_000).available).toContain('the_approach');
  });
  it('explains why: the Watcher rule can be traced to its facts', () => {
    const { bus, agent, at } = danger();
    bus.emit('SCENE_CHANGED', { watcher: 3, dark: 0.4 });
    at(46_000);
    const w = agent.base.why('unavailable(watcher_step,watcher_close)')!;
    expect(w.rule).toBe('WATCHER-AT-LIMIT');
    expect(w.because.map((b) => b.fact)).toEqual(expect.arrayContaining(['watcher(3)']));
  });
  it('tells the Director the scene: the Watcher and whether the climax is spent', () => {
    const { bus, at, agent } = danger();
    bus.emit('SCENE_CHANGED', { watcher: 2, dark: 0 });
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'the_approach', durationMs: 5500 });
    at(46_000);
    expect(agent.directorInputs()).toMatchObject({ watcher: 2, climaxSpent: true });
  });
});

describe('KnowledgeAgent: rule "tracking lost -> pause, never a blink"', () => {
  it('derives pause_run while tracking is lost and drops it when the face returns', () => {
    const { bus, at } = setup();
    at(1000);
    bus.emit('TRACKING_LOST', { reason: 'no_face' });
    expect(at(1100).actions).toEqual(['pause_run']);
    bus.emit('FACE_DETECTED', { confidence: 1 });
    expect(at(1200).actions).toEqual([]);
  });
  it('never derives terminate_run from tracking loss', () => {
    const { bus, at } = setup();
    bus.emit('TRACKING_LOST', { reason: 'no_face' });
    expect(at(2000).actions).not.toContain('terminate_run');
  });
});

describe('KnowledgeAgent: rule "confirmed blink -> terminate immediately"', () => {
  it('derives terminate_run when a blink arrives during a run', () => {
    const { bus, agent } = setup();
    bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(agent.getSnapshot().actions).toEqual(['terminate_run']);
    expect(agent.getSnapshot().log.some((l) => /BLINK.*terminate_run/.test(l.text))).toBe(true);
  });
  it('is recorded even though the Orchestrator ends the run in the same call (construction order)', () => {
    const clock = new FakeClock();
    const game = new GameStore(new EventBus(() => 0), clock);
    (['REGISTRATION', 'CALIBRATION', 'COUNTDOWN'] as const).forEach((p) => game.go(p));
    const agent = new KnowledgeAgent(game.bus, () => game.elapsedMs(), 'COUNTDOWN', clock); // first
    new Orchestrator(game, { arm() {}, disarm() {}, stop() {} }, clock, 5000, false);       // second
    game.startRun();
    game.bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(game.getSnapshot().phase).toBe('ELIMINATED');
    expect(agent.getSnapshot().log.some((l) => /BLINK.*terminate_run/.test(l.text))).toBe(true);
  });
  it('ignores a blink outside a run', () => {
    const { bus, agent } = setup('WELCOME');
    bus.emit('BLINK_CONFIRMED', { atMs: 0, left: 0.9, right: 0.9 });
    expect(agent.getSnapshot().actions).toEqual([]);
  });
});

describe('KnowledgeAgent: reasoning about the player (strain signs)', () => {
  const open = (bus: EventBus, v: number) => bus.emit('EYES_OPEN', { left: v, right: v, confidence: 1 });
  it('is steady with no signs', () => {
    expect(setup().at(1000).playerState).toBe('steady');
  });
  it('counts near-blink readings and classifies the player as strained, then fraying', () => {
    const { bus, at } = setup();
    for (let i = 0; i < 3; i++) open(bus, 0.4); // 0.4 >= 0.6 x 0.5 threshold
    expect(at(1000)).toMatchObject({ playerState: 'strained', strainSigns: 3 });
    for (let i = 0; i < 3; i++) open(bus, 0.4);
    expect(at(1100).playerState).toBe('fraying');
  });
  it('relaxed eyes are not a sign', () => {
    const { bus, at } = setup();
    for (let i = 0; i < 10; i++) open(bus, 0.1);
    expect(at(1000)).toMatchObject({ playerState: 'steady', strainSigns: 0 });
  });
  it('signs expire after the 10 s window', () => {
    const { bus, clock, at } = setup();
    for (let i = 0; i < 4; i++) open(bus, 0.4);
    expect(at(1000).playerState).toBe('strained');
    clock.advance(10_500);
    expect(at(12_000).playerState).toBe('steady');
  });
  it('uses the calibrated threshold when one is reported', () => {
    const { bus, at } = setup();
    bus.emit('CALIBRATION_COMPLETE', { baselineLeft: 0.3, baselineRight: 0.3, threshold: 0.8 });
    for (let i = 0; i < 5; i++) open(bus, 0.4); // 0.4 < 0.6 x 0.8 = 0.48: not a sign any more
    expect(at(1000).strainSigns).toBe(0);
  });
});

describe('KnowledgeAgent: inspectability and reset', () => {
  it('logs derived facts and retractions as they change', () => {
    const { at } = setup();
    at(0); const s = at(7_000);
    expect(s.log.some((l) => l.kind === 'derived' && /THREAT-UNEASY/.test(l.text))).toBe(true);
    expect(s.log.some((l) => l.kind === 'retracted' && /threat\(CALM\)/.test(l.text))).toBe(true);
  });
  it('publishes the full rule base with documentation', () => {
    const s = setup().at(0);
    expect(s.rules.length).toBeGreaterThanOrEqual(10);
    expect(s.rules.every((r) => r.description.length > 10 && r.text.startsWith('IF '))).toBe(true);
  });
  it('can explain a derived fact down to the percepts', () => {
    const { agent, at } = setup();
    at(10_000);
    const w = agent.base.why('threat(UNEASY)')!;
    expect(w.rule).toBe('THREAT-UNEASY');
    expect(w.because.some((b) => b.fact === 'survival(10000)')).toBe(true);
  });
  it('forgets the previous participant when the session resets', () => {
    const { bus, clock, at } = setup();
    for (let i = 0; i < 4; i++) bus.emit('EYES_OPEN', { left: 0.4, right: 0.4, confidence: 1 });
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'footsteps', durationMs: 4000 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'footsteps', cancelled: false });
    clock.advance(100);
    bus.emit('PHASE_CHANGED', { from: 'RESULT', to: 'REGISTRATION' });
    bus.emit('PHASE_CHANGED', { from: 'COUNTDOWN', to: 'ACTIVE' });
    const s = at(0);
    expect(s.strainSigns).toBe(0);
    expect(s.unavailable).not.toContainEqual({ event: 'footsteps', reason: 'cooldown' });
  });
});

describe('KnowledgeAgent: log readability', () => {
  it('summarises many simultaneous retractions in a single log line', () => {
    const { bus, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'footsteps', durationMs: 4000 }); // one "busy" fact per event appears
    const before = at(1100).log.length;
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'footsteps', cancelled: false }); // ...and all vanish
    const added = at(1200).log.slice(before).filter((l) => l.kind === 'retracted');
    expect(added).toHaveLength(1);
    expect(added[0]!.text).toMatch(/and \d+ more no longer hold/);
  });
});
