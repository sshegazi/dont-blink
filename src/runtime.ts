import { game } from './game';
import { VisionAgent } from './agents/vision/visionAgent';
import { KnowledgeAgent } from './agents/knowledge/knowledgeAgent';
import { DirectorAgent } from './agents/director/directorAgent';
import { PlaceholderExecutor } from './agents/horror/placeholderExecutor';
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
/** Stand-in for the Horror Agent (Phase 6): announces start/completion only. */
export const executor = new PlaceholderExecutor(game.bus);
export const orchestrator = new Orchestrator(game, vision);

window.setInterval(() => { knowledge.tick(); director.tick(); }, 250);
