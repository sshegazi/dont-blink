# DON'T BLINK: An Adaptive Multi-Agent Horror Experiment

A webcam staring-challenge game built for an undergraduate AI course and a live university exhibition.
The player stares at the screen while an adaptive "director" throws horror events at them. **The first confirmed blink ends the run.**

Everything runs locally on one laptop: no cloud backend, no external AI API, and no webcam frames are ever stored.

> **Status:** Phase 5 of 10 (Game Director) delivered. Next up: Phase 6, Horror Agent. See [Roadmap](#roadmap).

## AI course topics implemented

| Topic | Where |
|---|---|
| Intelligent agents / multi-agent system | `src/agents/*`, coordinated by `src/orchestrator/` over a typed event bus |
| Knowledge-based agent, knowledge representation (facts, frames, rules) | `src/ai/kb/`, `src/agents/knowledge/` |
| Inference (forward chaining with explanations) | `src/ai/kb/kb.ts` |
| Adversarial search: Minimax, Alpha-Beta pruning | `src/ai/search/minimax.ts`, `src/ai/search/directorModel.ts` |
| Reasoning under uncertainty (HMM belief over player strain) | `src/ai/belief/strainBelief.ts` |
| Planning | `src/ai/search/plan.ts` |

Design write-ups: [`docs/knowledge-base.md`](docs/knowledge-base.md) and [`docs/search-and-planning.md`](docs/search-and-planning.md).

## Architecture

```
            ┌──────────────── Orchestrator ────────────────┐
            │  typed EventBus · state machine · blink      │
            │  kill-switch (fast path, nothing can veto)   │
            └──┬──────────┬──────────┬──────────┬──────────┘
               │          │          │          │
           Vision    Knowledge   Director    Horror      Performance
         (MediaPipe) (facts +   (Minimax +  (events,    (IndexedDB
          blink +     rules +    Alpha-Beta, cooldowns,  leaderboard,
          tracking)   HMM)       ε-sampling) flash cap)  export)
```

- Agents never import each other; they talk only through `src/core/events.ts`.
- Tracking loss is **never** a blink: it pauses the run and asks the player to reposition.
- The AI Control Center shows the knowledge base, fired rules, and the Director's search tree with pruned branches.

## Tech stack

TypeScript · React · Vite · MediaPipe Face Landmarker · IndexedDB · Vitest

## Getting started

Requires Node.js 20+.

```bash
npm install
npm run setup     # downloads the MediaPipe runtime + model into public/mediapipe (gitignored)
npm run dev       # start the game (opens on localhost)
npm test          # run the test suite
npm run typecheck
npm run build
```

Allow camera access in the browser when prompted. Best on a 16:9 landscape display.

## Project layout

```
src/
  core/          events, event bus, clock, state machine, config, game store
  orchestrator/  central coordinator and blink fast path
  agents/        vision, knowledge, director, horror
  ai/            kb (facts/rules/inference), search (minimax, model, plan), belief (HMM)
  ui/            screens, control-center panels, components, hooks
  styles/        neon-sign / ruined-city look
tests/           Vitest suites
docs/            design write-ups
scripts/         MediaPipe setup
```

## Roadmap

| Phase | Scope | Status |
|---|---|---|
| 0 | Academic and architecture plan | ✅ Approved |
| 1 | Vite + React foundation, core layer | ✅ Done |
| 2 | All screens (welcome, registration, calibration, countdown, game, elimination, result) | ✅ Done |
| 3 | Vision Agent (MediaPipe, calibration, blink detector, tracking-loss pause) | ✅ Done, real-face test passed |
| 4 | Knowledge-Based Agent | ✅ Done (88 tests passing) |
| 5 | Game Director (Minimax + Alpha-Beta, HMM belief, Control Center panel) | 🟡 Delivered, awaiting confirmation |
| 6 | Horror Agent | ⏳ Next |
| 7 | Performance Agent (leaderboard, stats, export) | ⏳ |
| 8 | Admin Mode | ⏳ |
| 9 | Exhibition polish and safety options | ⏳ |
| 10 | Final docs, testing report, exhibition guides | ⏳ |

## Privacy and safety

- Only name, survival time, timestamp and session id are stored (locally, in IndexedDB).
- No video, images or recordings are saved.
- Flash limiter: at most 3 luminance flashes per second, plus an option to reduce intense effects.

## Course project

Undergraduate AI course project. Conventions for contributors (and AI assistants) are in [`CLAUDE.md`](CLAUDE.md); running context is in [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md).
