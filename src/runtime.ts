import { game } from './game';
import { VisionAgent } from './agents/vision/visionAgent';
import { KnowledgeAgent } from './agents/knowledge/knowledgeAgent';
import { DirectorAgent } from './agents/director/directorAgent';
import { HorrorAgent } from './agents/horror/horrorAgent';
import { createAudio } from './agents/horror/webAudioEngine';
import { Orchestrator } from './orchestrator/orchestrator';

/**
 * Wires the agents to the game once for the whole app.
 * ORDER MATTERS: the Knowledge Agent is created before the Orchestrator so it observes a blink
 * before the Orchestrator ends the run. The Director reads the Knowledge Agent's inferred facts, so it
 * is created after it, and it only selects events; it cannot affect blink handling.
 */
export const vision = new VisionAgent(game.bus);
export const knowledge = new KnowledgeAgent(game.bus, () => game.elapsedMs(), game.getSnapshot().phase);
export const director = new DirectorAgent(game.bus, () => game.elapsedMs(), () => knowledge.directorInputs());
/** Synthesized sound (no audio files). Falls back to silence if the browser has no Web Audio. */
export const audio = createAudio();
const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
/** Executes what the Director selects: visuals, sound, cooldowns, flash limiter. */
export const horror = new HorrorAgent(game.bus, {
  survivalMs: () => game.elapsedMs(),
  audio,
  effects: () => ({ reduced: game.getSnapshot().reducedEffects || prefersReducedMotion() }),
});
export const orchestrator = new Orchestrator(game, vision);

window.setInterval(() => { knowledge.tick(); director.tick(); }, 250);

// Volume slider -> audio engine. Browsers only allow sound after a click or key press.
audio.setMaster(game.getSnapshot().volume);
game.subscribe(() => audio.setMaster(game.getSnapshot().volume));
const unlockAudio = () => audio.unlock();
window.addEventListener('pointerdown', unlockAudio);
window.addEventListener('keydown', unlockAudio);
