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
    expect(at(14_999).threat).toBe('CALM');
    expect(at(15_000).threat).toBe('UNEASY');
    expect(at(40_000).threat).toBe('DANGER');
    expect(at(80_000).threat).toBe('CRITICAL');
  });
  it('emits THREAT_LEVEL_CHANGED once per escalation, with the right levels', () => {
    const { bus, at } = setup();
    const seen: string[] = [];
    bus.on('THREAT_LEVEL_CHANGED', (p) => seen.push(`${p.from}->${p.to}`));
    at(0); at(16_000); at(17_000); at(41_000);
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
    const { clock, at } = setup();
    const calm = at(1000);
    expect(calm.available).toContain('caster');
    expect(calm.available).not.toContain('close_contact');
    expect(calm.unavailable).toContainEqual({ event: 'close_contact', reason: 'threat_too_low' });
    clock.advance(11_000); // close contact also needs 10 s of stable tracking
    expect(at(80_000).available).toContain('close_contact');
  });
  it('rule "recently executed -> temporarily unavailable": cooldown starts, then expires', () => {
    const { bus, clock, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'caster', durationMs: 3000 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'caster', cancelled: false });
    clock.advance(2000);
    expect(at(5000).unavailable).toContainEqual({ event: 'caster', reason: 'cooldown' });
    clock.advance(12_001); // caster cooldown is 14 s
    const later = at(15_000);
    expect(later.unavailable).not.toContainEqual({ event: 'caster', reason: 'cooldown' });
    expect(later.available).toContain('caster');
  });
  it('no overlapping events: everything is unavailable while one is running', () => {
    const { bus, clock, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'caster', durationMs: 3000 });
    const s = at(1500);
    expect(s.available).toEqual([]);
    expect(s.unavailable.filter((u) => u.reason === 'busy').length).toBe(EVENT_FRAMES.length);
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'caster', cancelled: false });
    clock.advance(2000); // past the caster's settle time
    expect(at(1600).available.length).toBeGreaterThan(0);
  });
  it('a cooldown is per event: other events stay available', () => {
    const { bus, clock, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'caster', durationMs: 3000 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'caster', cancelled: false });
    clock.advance(2000);
    const s = at(5000);
    expect(s.available).toContain('whisper');
    expect(s.available).not.toContain('caster');
  });
});

describe('KnowledgeAgent: glass-room rules', () => {
  const critical = () => { const k = setup(); k.clock.advance(11_000); k.at(80_000); return k; };
  it('ROOM-SETTLING: after an event, nothing starts until its settle time has passed', () => {
    const { bus, clock, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'latch', durationMs: 2000 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'latch', cancelled: false }); // settle 2.5 s
    clock.advance(1000);
    const settling = at(4000);
    expect(settling.available).toEqual([]);
    expect(settling.unavailable.filter((u) => u.reason === 'room_settling')).toHaveLength(EVENT_FRAMES.length);
    clock.advance(1600);
    expect(at(5600).unavailable.some((u) => u.reason === 'room_settling')).toBe(false);
  });
  it('PANE-OCCUPIED: no sighting while the Hollow is already in the pane', () => {
    const { bus, at } = critical();
    bus.emit('SCENE_CHANGED', { pane: 'listening', lamp: 'normal', mist: 0 });
    const s = at(81_000);
    expect(s.unavailable).toContainEqual({ event: 'sighting_silent', reason: 'pane_occupied' });
    expect(s.unavailable).toContainEqual({ event: 'sighting_breath', reason: 'pane_occupied' });
  });
  it('CLOSE-SPENT: close contact happens at most once per run, and is available again next run', () => {
    const { bus, clock, at } = critical();
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'close_contact', durationMs: 4000 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'close_contact', cancelled: false });
    clock.advance(30_000);
    expect(at(110_000).unavailable).toContainEqual({ event: 'close_contact', reason: 'already_spent' });
    bus.emit('PHASE_CHANGED', { from: 'RESULT', to: 'REGISTRATION' });
    bus.emit('PHASE_CHANGED', { from: 'COUNTDOWN', to: 'ACTIVE' });
    expect(at(0).unavailable).not.toContainEqual({ event: 'close_contact', reason: 'already_spent' });
  });
  it('NO-SNAP: contact cannot follow a sighting within 8 s', () => {
    const { bus, clock, at } = critical();
    bus.emit('SCENE_CHANGED', { pane: 'listening', lamp: 'normal', mist: 0 });
    clock.advance(3000);
    expect(at(83_000).unavailable).toContainEqual({ event: 'close_contact', reason: 'too_soon_after_sighting' });
    clock.advance(5001);
    expect(at(88_000).unavailable).not.toContainEqual({ event: 'close_contact', reason: 'too_soon_after_sighting' });
  });
  it('CLOSE-NEEDS-TRACKING: after a tracking loss, close contact waits for 10 s of stable tracking', () => {
    const { bus, clock, at } = critical();
    expect(at(80_500).available).toContain('close_contact');
    bus.emit('TRACKING_LOST', { reason: 'no_face' });
    bus.emit('FACE_DETECTED', { confidence: 1 });
    clock.advance(4000);
    expect(at(84_000).unavailable).toContainEqual({ event: 'close_contact', reason: 'tracking_unstable' });
    clock.advance(6001);
    expect(at(90_000).available).toContain('close_contact');
  });
  it('explains why: the pane rule can be traced to its facts', () => {
    const { bus, agent, at } = critical();
    bus.emit('SCENE_CHANGED', { pane: 'contact', lamp: 'dipped', mist: 1 });
    at(81_000);
    const w = agent.base.why('unavailable(sighting_silent,pane_occupied)')!;
    expect(w.rule).toBe('PANE-OCCUPIED');
    expect(w.because.map((b) => b.fact)).toEqual(expect.arrayContaining(['family(sighting_silent,sighting)', 'paneOccupied(true)']));
  });
  it('tells the Director the scene: pane and whether the close contact is spent', () => {
    const { bus, at, agent } = critical();
    bus.emit('SCENE_CHANGED', { pane: 'listening', lamp: 'normal', mist: 0 });
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'close_contact', durationMs: 4000 });
    at(81_000);
    expect(agent.directorInputs()).toMatchObject({ pane: 'listening', closeSpent: true });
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
    at(0); const s = at(16_000);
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
    at(20_000);
    const w = agent.base.why('threat(UNEASY)')!;
    expect(w.rule).toBe('THREAT-UNEASY');
    expect(w.because.some((b) => b.fact === 'survival(20000)')).toBe(true);
  });
  it('forgets the previous participant when the session resets', () => {
    const { bus, clock, at } = setup();
    for (let i = 0; i < 4; i++) bus.emit('EYES_OPEN', { left: 0.4, right: 0.4, confidence: 1 });
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'caster', durationMs: 3000 });
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'caster', cancelled: false });
    clock.advance(100);
    bus.emit('PHASE_CHANGED', { from: 'RESULT', to: 'REGISTRATION' });
    bus.emit('PHASE_CHANGED', { from: 'COUNTDOWN', to: 'ACTIVE' });
    const s = at(0);
    expect(s.strainSigns).toBe(0);
    expect(s.unavailable).not.toContainEqual({ event: 'caster', reason: 'cooldown' });
  });
});

describe('KnowledgeAgent: log readability', () => {
  it('summarises many simultaneous retractions in a single log line', () => {
    const { bus, at } = setup();
    at(1000);
    bus.emit('HORROR_EVENT_STARTED', { eventId: 'caster', durationMs: 3000 }); // one "busy" fact per event appears
    const before = at(1100).log.length;
    bus.emit('HORROR_EVENT_COMPLETED', { eventId: 'caster', cancelled: false }); // ...and all vanish
    const added = at(1200).log.slice(before).filter((l) => l.kind === 'retracted');
    expect(added).toHaveLength(1);
    expect(added[0]!.text).toMatch(/and \d+ more no longer hold/);
  });
});
