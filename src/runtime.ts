import { game } from './game';
import { VisionAgent } from './agents/vision/visionAgent';
import { KnowledgeAgent } from './agents/knowledge/knowledgeAgent';
import { DirectorAgent } from './agents/director/directorAgent';
import { HorrorAgent } from './agents/horror/horrorAgent';
import { createAudio } from './agents/horror/webAudioEngine';
import { Orchestrator } from './orchestrator/orchestrator';
import { PerformanceAgent } from './agents/performance/performanceAgent';
import { openResultStore } from './agents/performance/resultStore';
import { DEFAULT_SETTINGS } from './core/config';
import { systemClock } from './core/clock';
import { SettingsStore } from './admin/settingsStore';
import { PinGate } from './admin/pinGate';
import { browserKeyValueStore } from './admin/keyValueStore';
import { DemoController, isUnrecordedRun } from './demo/demoController';

/**
 * Wires the agents to the game once for the whole app.
 * Coordination (Phase 7): the Director PROPOSES, the Orchestrator's Coordinator approves or vetoes,
 * and only approved events reach the Horror Agent.
 * ORDER MATTERS: the Knowledge Agent is created before the Orchestrator so it observes a blink
 * before the Orchestrator ends the run. The Director reads the Knowledge Agent's inferred facts, so it
 * is created after it, and it only selects events; it cannot affect blink handling.
 */
// ---- Admin Mode (Phase 9) ----------------------------------------------------------------
// Saved settings are applied BEFORE any agent is built: a few agents copy a value when they start.
const adminStorage = browserKeyValueStore();
export const settings = new SettingsStore(DEFAULT_SETTINGS, adminStorage, {
  canChange: () => game.getSnapshot().phase !== 'ACTIVE', // a run never changes its rules half way
});
export const settingsLoad = settings.load();
game.setVolume(DEFAULT_SETTINGS.audio.masterVolume); // the game store was created before the saved volume was known
/** The PIN screen in front of Admin Mode. */
export const pinGate = new PinGate({ storage: adminStorage, clock: systemClock, defaultPin: () => DEFAULT_SETTINGS.admin.pin });
/**
 * Runs that are played but never stored: Admin testing mode (set by hand, never saved) and demo mode
 * (a simulated participant is never a visitor, so it must not reach the leaderboard).
 */
const testing = () => isUnrecordedRun(DEFAULT_SETTINGS.admin.testingMode, vision.getSnapshot().simulated);

export const vision = new VisionAgent(game.bus);
export const knowledge = new KnowledgeAgent(game.bus, () => game.elapsedMs(), game.getSnapshot().phase);
export const director = new DirectorAgent(game.bus, () => game.elapsedMs(), () => knowledge.directorInputs());
/** The sound engine: CC0 recorded clips + synthesis, in layers, placed in 3D. Silent if the browser has no Web Audio. */
export const audio = createAudio();
const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
/** Executes what the Director selects: visuals, sound, cooldowns, flash limiter. */
export const horror = new HorrorAgent(game.bus, {
  survivalMs: () => game.elapsedMs(),
  audio,
  effects: () => ({ reduced: game.getSnapshot().reducedEffects || prefersReducedMotion() }),
});
export const orchestrator = new Orchestrator(game, vision, undefined, undefined, true, { testing });
/** Stores results on this laptop (IndexedDB) and models how long subjects last. */
export const performanceAgent = new PerformanceAgent(game.bus, openResultStore(), undefined, () => !testing());
/** Demo mode: plays whole runs with a simulated participant, no webcam needed. Started from Admin Mode. */
export const demo = new DemoController({ game, vision, cancelRun: () => { orchestrator.adminReset(); } });
// Development only: the live instances, for the render and screenshot tools (never in a build).
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __runtime?: unknown }).__runtime = { game, audio, horror, orchestrator };

// Agent registry: read-only probes the Orchestrator uses for the live status shown on screen.
const running = () => game.getSnapshot().phase === 'ACTIVE';
const frozen = () => running() && game.getSnapshot().paused;
orchestrator.register({
  name: 'Vision', role: 'Perceives the face and eyes; reports blinks and tracking loss',
  status: () => {
    const v = vision.getSnapshot();
    if (v.camera === 'error' || v.model === 'error') return { state: 'fault', detail: v.error || 'camera or model error' };
    if (orchestrator.getSnapshot()?.feed.stalled) return { state: 'fault', detail: 'camera feed stalled' };
    if (v.camera !== 'on') return { state: 'offline', detail: `camera ${v.camera}` };
    const who = v.simulated ? 'simulated participant' : 'tracking';
    return v.tracked ? { state: 'online', detail: `${who} (${v.fps} fps)${v.armed ? ', armed' : ''}` } : { state: 'busy', detail: 'searching for a face' };
  },
});
orchestrator.register({
  name: 'Knowledge', role: 'Turns percepts into facts; forward-chains rules',
  status: () => {
    const k = knowledge.getSnapshot();
    if (!running()) return { state: 'idle', detail: 'waiting for a run' };
    if (frozen()) return { state: 'frozen', detail: 'tracking lost' };
    return { state: 'online', detail: `threat ${k.threat.toLowerCase()}, player ${k.playerState.toLowerCase()}, ${k.available.length} events allowed` };
  },
});
orchestrator.register({
  name: 'Director', role: 'Plans with Minimax + Alpha-Beta; proposes events',
  status: () => {
    const d = director.getSnapshot();
    if (!d.active) return { state: 'idle', detail: 'waiting for a run' };
    if (frozen()) return { state: 'frozen', detail: 'tracking lost' };
    return { state: 'online', detail: d.nextDecisionInMs === null ? 'searching' : `next decision in ${(d.nextDecisionInMs / 1000).toFixed(1)} s` };
  },
});
orchestrator.register({
  name: 'Horror', role: 'Executes approved events; flash limiter and cooldowns',
  status: () => {
    const h = horror.getSnapshot();
    if (h.current) return { state: 'busy', detail: h.current.preview ? `previewing ${h.current.name}` : 'executing' };
    if (frozen()) return { state: 'frozen', detail: 'effects frozen' };
    return running() ? { state: 'online', detail: 'standing by' } : { state: 'idle', detail: 'waiting for a run' };
  },
});
orchestrator.register({
  name: 'Performance', role: 'Stores results; leaderboard, personal bests, survival model',
  status: () => {
    const p = performanceAgent.getSnapshot();
    if (!p.ready) return { state: 'busy', detail: 'loading results' };
    if (p.error) return { state: 'fault', detail: p.error };
    if (p.saving) return { state: 'busy', detail: 'saving result' };
    return { state: 'online', detail: `${p.summary.runs} results (${p.storage === 'indexeddb' ? 'IndexedDB' : 'memory only'})` };
  },
});

window.setInterval(() => { knowledge.tick(); director.tick(); }, 250);

// Volume slider -> audio engine. Browsers only allow sound after a click or key press.
audio.setMaster(game.getSnapshot().volume);
game.subscribe(() => audio.setMaster(game.getSnapshot().volume));
const unlockAudio = () => audio.unlock();
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);

// Admin changes that agents cannot pick up by themselves.
let lastMasterVolume = DEFAULT_SETTINGS.audio.masterVolume;
settings.subscribe(() => {
  knowledge.reloadRules(); // difficulty boundaries are written into the rules when they are built
  const a = DEFAULT_SETTINGS.audio;
  if (a.masterVolume !== lastMasterVolume) { lastMasterVolume = a.masterVolume; game.setVolume(a.masterVolume); }
  else game.setVolume(game.getSnapshot().volume); // re-applies the ceiling if it was lowered
});
