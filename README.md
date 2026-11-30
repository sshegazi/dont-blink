# DON'T BLINK: An Adaptive Multi-Agent Horror Experiment

| | |
|---|---|
| **Student** | Sarah Mohammed Osman Ali · ID 445052828 (individual project) |
| **Course** | CS3501 Introduction to Artificial Intelligence · Section 793 · Track B (Rule-Based Knowledge Engineering) |
| **Instructor** | Dr. Huda Aldosari |
| **Institution** | Department of Computer Science · Prince Sattam bin Abdulaziz University |

A webcam staring game built for the course and a live university exhibition. You are a security guard on the night shift, watching the camera feeds of a strange, empty factory. A pale figure stands at the end of the corridor and is closer every time you look; the feed cuts to other cameras, something waits on the wall, and the screen glitches before it strikes. **The first confirmed blink ends the run**, and the time you survived is your score. Behind it, an adaptive multi-agent AI decides, every three seconds, how to break your stare.

Everything runs locally on one laptop: no cloud backend, no external AI API, and no webcam frames are ever stored.

> **Status:** complete. 404 automated tests in 23 files pass, and the type check and production build are clean (26 November 2026). The game was playtested by the author and by six other players, in a dark room, a bright room, sunlight and with a flashlight on the face; after a fix for glare on glasses, every blink was caught. The exhibition itself is still to come (see the [exhibition guide](docs/exhibition-guide.md)).

## Quick start

```bash
npm install
npm run dev        # downloads the face model once, then serves the game
npm test           # 404 tests
npm run build      # type check + production build
```

Open the address Vite prints in Chrome or Edge, allow the webcam, and keep your eyes open. The AI Control Center is at `#/control` and Admin Mode at `#/admin`.

## AI course topics implemented

| Topic | Where |
|---|---|
| Intelligent agents / multi-agent system | `src/agents/*`, coordinated by `src/orchestrator/` over a typed event bus |
| Multi-agent coordination by mediation (proposals, policies, vetoes) | `src/orchestrator/coordinator.ts` |
| Modeling from data: empirical survival curve (Kaplan-Meier) | `src/agents/performance/stats.ts` |
| Knowledge-based agent, knowledge representation (facts, frames, rules) | `src/ai/kb/`, `src/agents/knowledge/` |
| Inference (forward chaining with explanations) | `src/ai/kb/kb.ts` |
| Adversarial search: Minimax, Alpha-Beta pruning | `src/ai/search/minimax.ts`, `src/ai/search/directorModel.ts` |
| Reasoning under uncertainty (HMM belief over player strain) | `src/ai/belief/strainBelief.ts` |
| Planning | `src/ai/search/plan.ts` |
| Agent design (PEAS), deciding vs acting | `src/agents/horror/` (executes what the Director selects; owns the persistent room state) |

Technical documents: [`docs/architecture.md`](docs/architecture.md) (with diagrams), [`docs/testing-report.md`](docs/testing-report.md), [`docs/known-limitations.md`](docs/known-limitations.md), [`docs/feature-checklist.md`](docs/feature-checklist.md), [`docs/exhibition-guide.md`](docs/exhibition-guide.md) and [`docs/troubleshooting.md`](docs/troubleshooting.md).

Design write-ups: [`docs/knowledge-base.md`](docs/knowledge-base.md), [`docs/search-and-planning.md`](docs/search-and-planning.md), [`docs/horror-agent.md`](docs/horror-agent.md), [`docs/orchestrator.md`](docs/orchestrator.md), [`docs/performance-agent.md`](docs/performance-agent.md), [`docs/horror-design.md`](docs/horror-design.md), [`docs/admin-mode.md`](docs/admin-mode.md) and [`docs/demo-mode.md`](docs/demo-mode.md).

## Architecture

```
            ┌──────────────── Orchestrator ────────────────┐
            │  typed EventBus · state machine · blink      │
            │  kill-switch (fast path, nothing can veto)   │
            │  coordinator · feed watchdog · run lifecycle │
            └──┬──────────┬──────────┬──────────┬──────────┘
               │          │          │          │
           Vision    Knowledge   Director    Horror      Performance
         (MediaPipe) (facts +   (Minimax +  (events,    (IndexedDB
          blink +     rules +    Alpha-Beta, cooldowns,  leaderboard,
          tracking)   HMM)       ε-sampling) flash cap)  export)
```

- Agents never import each other; they talk only through `src/core/events.ts`.
- The Director only *proposes* events; the Orchestrator approves or vetoes each one (settle-in, frozen, recovery after tracking loss, operator hold) before the Horror Agent plays it.
- Tracking loss is **never** a blink: it pauses the run and asks the player to reposition.
- The AI Control Center (`#/control`) shows the knowledge base, fired rules, the Director's search tree with pruned branches, and the Horror Agent's execution log, with a preview button for every event.
- The corridor and the creatures are rendered live with three.js and drawn from code; the only model file is a CC BY 3.0 head scan (see Credits). Recorded sounds were made for this project (`public/assets/dont-blink/audio/`); the scream, footsteps, wind, static and other sounds are synthesized in the browser. Use the Control Center in the same tab as the game.

## Tech stack

TypeScript · React · Vite · MediaPipe Face Landmarker · IndexedDB · Vitest

## Getting started

Requires Node.js 20+. Click once on the page so the browser allows sound.

```bash
npm install
npm run setup     # downloads the MediaPipe runtime + model into public/mediapipe (gitignored)
npm run dev       # start the game (opens on localhost)
npm test          # run the test suite
npm run typecheck
npm run build
```

Allow camera access in the browser when prompted. Best on a 16:9 landscape display. At the exhibition use the built game (`npm run build`, then `npm run preview`), not `npm run dev`: the development version shows two extra buttons for developers. See [`docs/exhibition-guide.md`](docs/exhibition-guide.md).

**No webcam or no volunteer?** Open Admin Mode (`#/admin`, factory PIN 1234) and start a simulated participant under *Demo mode*. It plays a whole run through the real blink detector and is never saved to the leaderboard. See [`docs/demo-mode.md`](docs/demo-mode.md).

## Project layout

```
src/
  core/          events, event bus, clock, state machine, config, game store
  orchestrator/  central coordinator and blink fast path
  agents/        vision (camera or simulated participant), knowledge, director, horror, performance
  admin/         Admin Mode logic: PIN gate, settings, export/import, search
  demo/          demo mode controller
  ai/            kb (facts/rules/inference), search (minimax, model, plan), belief (HMM)
  ui/            screens, control-center panels, components, hooks
  styles/        neon-sign / ruined-city look
tests/           Vitest suites
docs/            architecture, testing report, limitations, guides, design write-ups, diagrams/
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
| 5 | Game Director (Minimax + Alpha-Beta, HMM belief, Control Center panel) | ✅ Done |
| 6 | Horror Agent (event scripts, synthesized audio, flash limiter, reduced effects) | ✅ Done |
| 7 | Orchestrator (coordination policies, feed watchdog, session lifecycle, run report, milestones, agent registry) | ✅ Done |
| 8 | Performance Agent (IndexedDB results, leaderboard, personal best, live standing, survival model) | ✅ Done |
| 8.5 | Glass encounter (photoreal room) | ↩️ Tried and replaced; engine improvements kept |
| 8.6 | The gate: scarier monsters, louder screams, darkness, flashes, the crawl (original look) | ↩️ Replaced by the horror overhaul |
| 9 | Admin Mode (PIN, results search/export/import/delete, settings, testing mode, operator cancel) and the second-screen console | ✅ Done (see `docs/admin-mode.md`) |
| — | Horror overhaul: live 3D night-vision camera feed, the Watcher, the crawler, the face, near-blink creep (see `docs/horror-design.md`) | ✅ Done, playtested by the author |
| — | Audio overhaul: layered ambience, 3D sound, heartbeat, silences, CC0 recordings (see `docs/audio-design.md`) | ✅ Done, playtested by the author |
| — | Playtest round: jumpscares redone (rush, red hit frame, the mouth cutting open, about 1 s of screaming, hard cut), several takes per scare, no-warning ambushes, camera-switch scares, the standoff, light surges with a radiant pulse, overtime, three distinct faces, more cameras (stairwell, intake room, west-wing hallway) and the camera tour; slow-camera blink fix (see `docs/horror-design.md`) | ✅ Done (404 tests) |
| 10 | Demo mode: a simulated participant plays a whole run without a webcam (see `docs/demo-mode.md`) | ✅ Done |
| 11 | Final technical docs: architecture diagrams, testing report, known limitations, feature checklist, exhibition and troubleshooting guides, and an architecture test that checks the hard rules on the source text | ✅ Done |

## Privacy and safety

- Only name, survival time, timestamp and session id are stored (locally, in IndexedDB). Voided runs are not stored.
- No video, images or recordings are saved.
- Flash limiter: at most 3 luminance flashes per second (the red hit frames and the radiant pulse only ever ride on a limited flash), plus "reduce effects", which removes every flash; the registration screen tells visitors who are sensitive to flashing light to tick it.

## Course project

Course project for CS3501 Introduction to Artificial Intelligence, Prince Sattam bin Abdulaziz University (individual project, Sarah Mohammed Osman). Conventions for contributors (and AI assistants) are in [`CLAUDE.md`](CLAUDE.md); running context is in [`PROJECT_CONTEXT.md`](PROJECT_CONTEXT.md).

## Credits

- **Head scan:** "Infinite, 3D Head Scan" by Lee Perry-Smith, licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Based on a work at www.triplegangers.com. Files from the three.js examples (`examples/models/gltf/LeePerrySmith`). Changed in this project: deformed and re-lit at runtime by a shader into three different faces (black eyes, a stretched eyeless crawler face, big staring eyes, a jaw that opens too far, a painted grin). Full notice: `public/assets/dont-blink/models/head/LICENSE.txt`.
- **Sound effects:** 26 recordings from [Freesound](https://freesound.org), all CC0 (public domain), listed with authors in `scripts/sfx-sources/CREDITS.md`; processed and layered into the game's clips by `scripts/build-sfx.py`. See `docs/audio-design.md`.
- **three.js** (MIT) for rendering.
- Everything else visual (corridor, stairwell, intake room and hallway, textures, the Watcher's body, the crawler, the grin and eye paint, the camera look) is generated in code for this project.

