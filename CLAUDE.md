# CLAUDE.md: DON'T BLINK project conventions

## What this is
A local-only webcam staring game for a university exhibition. First confirmed blink ends the game.
Four agents (Vision, Game Director, Horror, Performance) coordinated by an Orchestrator over a typed event bus.

## Hard rules
1. The blink kill-switch lives in the Orchestrator. No agent (especially the Director) may delay or veto it.
2. Agents never import each other. They communicate only via `src/core/events.ts` through the `EventBus`.
3. Tracking loss is never a blink. It requests repositioning.
4. No cloud, no external API, no webcam frames or images stored. IndexedDB stores name, time, timestamp, session id only.
5. Never claim a test passed unless it was run. Report real output.
6. Flash limiter: at most 3 luminance flashes per second. No strobing.
7. The Director only PROPOSES events. Only the Orchestrator's Coordinator emits HORROR_EVENT_SELECTED.

## Layout
- `src/core/`: events, eventBus, clock (monotonic), stateMachine, config
- `src/agents/<agent>/`: one folder per agent
- `src/admin/`: Admin Mode logic with no UI (PIN gate, settings spec and store, export/import, results search)
- `src/demo/`: demo mode controller (plays whole runs with a simulated participant; not an agent, never emits game events)
- `src/ui/`: screens, controlCenter, admin, operator (second-screen window), components
- `tests/`: Vitest (jsdom + fake-indexeddb)

## Conventions
- TypeScript strict, no `any` outside the bus internals.
- Time always comes from an injected `Clock` (performance.now in production, FakeClock in tests).
- Randomness is injected (seedable) so Director decisions are testable.
- Horror events are data entries in the event library, not hard-coded branches.
- `tests/architecture.test.ts` checks hard rules 2, 4 and 7 against the source text (import directions, who may emit which event, no network or recording APIs, where storage is used). If you move files or add a folder, update it; never weaken it to make a change pass.
- Commands: `npm run dev`, `npm test`, `npm run typecheck`, `npm run build`.
