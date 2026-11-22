# Architecture

DON'T BLINK is a single-page web app that runs entirely in the browser of one laptop. There is no server code, no database server and no cloud service. This page shows how the parts fit together and which rules keep them apart. Every statement here was checked against the code at commit `c3de273` plus the architecture test added in Phase 11 (see [Dependency rules](#9-dependency-rules-and-how-they-are-enforced)). After the later audio and blink-rule changes, the event table, the start-up order, the main timer, the build figures and the dependency tests were checked again at `d85842f` (the one later commit, `8493f72`, touched only horror visuals, stinger audio and the horror library, and the dependency tests were re-run on it); the internals of the sound engine and of the blink rule are described in their own pages, not here.

## 1. The picture

![Architecture overview: agents around a typed event bus, with the Orchestrator and the game store in the core](diagrams/architecture.svg)

The source of every diagram is a Mermaid file in [`docs/diagrams/`](diagrams/) (`.mmd`), rendered to SVG and PNG with `mmdc`. Edit the `.mmd` file and render it again to change a picture.

The idea in one paragraph: five **agents** each perceive, decide or act on their own, and they talk only by publishing and listening to **typed events** on one shared bus. An **Orchestrator** sits on that bus and owns the run: it ends the run on the first confirmed blink, mediates which horror events may be played, watches for a frozen camera, and keeps the session lifecycle. The **game store** holds the screen state and the survival stopwatch.

## 2. The pieces

| Piece | Folder | Job | Course topic |
|---|---|---|---|
| Vision Agent | `src/agents/vision` | Takes frames from the webcam (MediaPipe Face Landmarker) or from the simulated participant, calibrates a baseline per visitor, applies the blink rule and reports tracking loss | Intelligent agent: perception |
| Knowledge Agent | `src/agents/knowledge`, `src/ai/kb` | Turns percepts into facts and forward-chains rules: threat level, player state, which horror events are allowed right now | Knowledge representation, inference |
| Game Director | `src/agents/director`, `src/ai/search`, `src/ai/belief` | Keeps an HMM belief about the player's strain, plans with Minimax and Alpha-Beta (near-optimal moves sampled with a seedable RNG) and **proposes** one event per round | Adversarial search, reasoning under uncertainty, utility-based agent |
| Horror Agent | `src/agents/horror` | Plays approved events from a data library, enforces cooldowns, keeps the persistent scene (how close the Watcher is, how dark), drives sound and the flash limiter | Agent design: deciding versus acting |
| Performance Agent | `src/agents/performance` | Stores results, builds the leaderboard, personal best and percentile, fits the empirical survival curve | Modelling from data |
| Orchestrator | `src/orchestrator` | Blink fast path, Coordinator (mediation), feed watchdog, run lifecycle and report, agent registry | Multi-agent coordination |
| Core | `src/core` | Event contract, event bus, monotonic clock, state machine, game store, settings, seedable random numbers | |
| Admin logic | `src/admin` | PIN gate, validated settings, results search, CSV and JSON export, JSON import | |
| Demo | `src/demo` | Plays whole runs as a visitor would (the simulated participant itself lives in `src/agents/vision`) | |
| UI | `src/ui` | Screens, AI Control Center, Admin Mode, the second-screen window, the three.js corridor feed | |

## 3. The event contract

`src/core/events.ts` is the only thing the agents share. It declares 20 events. The last two columns were generated from the code (every `emit('NAME'` and `.on('NAME'` call in `src/`):

| Event | Published by | Heard by |
|---|---|---|
| `EXPERIMENT_STARTED` | Orchestrator | Director, Performance |
| `FACE_DETECTED` | Vision, Orchestrator (watchdog) | Knowledge, Coordinator, Orchestrator, Horror |
| `TRACKING_LOST` | Vision, Orchestrator (watchdog) | Knowledge, Coordinator, Orchestrator, Horror |
| `EYES_OPEN` | Vision | Knowledge, Director, Orchestrator |
| `EYES_CLOSED_CANDIDATE` | Vision | Knowledge, Director, Orchestrator, Horror |
| `BLINK_CONFIRMED` | Vision | Knowledge, Orchestrator |
| `CALIBRATION_COMPLETE` | Vision | Knowledge, Director |
| `CAMERA_ERROR` | Vision | nobody on the bus (the UI reads the Vision Agent's status) |
| `THREAT_LEVEL_CHANGED` | Knowledge | Orchestrator, Horror |
| `DIRECTOR_DECISION` | Director | Orchestrator |
| `HORROR_EVENT_PROPOSED` | Director | Coordinator |
| `HORROR_EVENT_VETOED` | Coordinator | Director, Orchestrator |
| `HORROR_EVENT_SELECTED` | Coordinator | Horror |
| `HORROR_EVENT_STARTED` | Horror | Vision (the simulated participant is startled), Knowledge, Director |
| `HORROR_EVENT_COMPLETED` | Horror | Knowledge, Orchestrator |
| `SCENE_CHANGED` | Horror | Knowledge |
| `EXPERIMENT_TERMINATED` | Orchestrator | Performance, demo controller |
| `RESULT_SAVED` | Performance | nobody on the bus (the UI reads the Performance Agent's status) |
| `PHASE_CHANGED` | Game store | Knowledge, Director, Coordinator, Orchestrator, Horror |
| `SETTINGS_CHANGED` | nobody | nobody |

Two honest notes. `SETTINGS_CHANGED` is declared but never published or heard: Admin Mode changes reach the agents through `SettingsStore.subscribe` and by editing the live settings object in place, not through the bus. It is a dead entry in the contract that could be removed. Likewise `CAMERA_ERROR` and `RESULT_SAVED` have no listener on the bus: the UI reads the agents' status objects instead.

How the bus behaves (`src/core/eventBus.ts`): delivery is **synchronous**, in subscription order; a handler that throws is caught so it cannot stop the handlers after it (tested in `tests/core.test.ts`); the last 500 events are kept for the Control Center; `onAny` lets a tool listen to everything.

## 4. Wiring and start-up order

`src/runtime.ts` builds everything once. The order matters and is commented in the file:

1. Saved Admin settings are loaded **before** any agent exists, because a few agents copy a value when they start.
2. Vision, then Knowledge, then Director (it reads the Knowledge Agent's facts through a function passed to its constructor, not through an import).
3. Horror, with its sound engine and the "reduced effects" switch.
4. The **Orchestrator after the Knowledge Agent**, so the Knowledge Agent hears a blink before the Orchestrator ends the run.
5. Performance, then the demo controller, then the agent registry (read-only status probes for the on-screen "AI system" list).
6. One 250 ms timer ticks the Knowledge Agent and the Director; the Orchestrator has its own 250 ms tick for the watchdog and loss budget.

The camera loop is separate: it runs on `requestAnimationFrame` and processes only new video frames (640 × 480 requested, one face, GPU delegate with a CPU fallback). The game clock and the camera loop live outside React state; React only renders snapshots.

## 5. The blink path

![Sequence of one confirmed blink, from the camera frame to the saved result](diagrams/blink-path.svg)

What this guarantees, and what checks it:

- **Nothing sits between the blink and the end of the run.** The Orchestrator handler checks the phase, disarms Vision and calls `game.eliminate()` in the same call stack. The Director, the Horror Agent and the Coordinator are not on this path. `tests/orchestratorPhase7.test.ts` checks that the run has ended before `emit()` returns, and `tests/orchestrator.test.ts` blinks at 7000 ms, moves the clock on 5 s and checks the survival time on the elimination screen is still 7000.
- **Only the Vision Agent can publish `BLINK_CONFIRMED`**, and only the Orchestrator ends a run in production code. Both are checked on the source text by `tests/architecture.test.ts`. The one other `eliminate()` call is the "Simulate blink (dev only)" button, which is behind `import.meta.env.DEV`; the test checks that gate, and the string is absent from the production bundle built for this report.
- **A lost face is not a blink.** The detector reports tracking loss, the Orchestrator pauses the stopwatch, and the run is only voided (no score) when the total time lost passes the 5 s budget.
- **A frozen camera cannot hide a blink forever.** The watchdog raises `TRACKING_LOST` with reason `stalled` when no camera percept arrives for 1.5 s during a run.

## 6. Mediation: how a horror event gets played

![The Director proposes, the Coordinator approves or vetoes, the Horror Agent plays](diagrams/mediation.svg)

The Director never starts anything. It proposes an event; the Coordinator checks five policies in order and the first match vetoes. A veto goes back to the Director, which then records **no** pressure for that round, so its belief about the player stays honest. The rule that only the Coordinator publishes `HORROR_EVENT_SELECTED` is checked on the source text. Details and the policies' reasons are in [`orchestrator.md`](orchestrator.md).

## 7. The run's state machine

![Game phases and the legal transitions between them](diagrams/game-states.svg)

`TRANSITIONS` in `src/core/stateMachine.ts` is the single table of legal moves; anything else is refused, never silently allowed. A run that ends by tracking void or by the operator's cancel goes back to the name-entry screen with no score. The operator can also return to the start screen from any screen except a live run and the elimination screen.

## 8. Time and randomness

Time always comes from an injected `Clock` (`performance.now` in the app, `FakeClock` in tests), and randomness from an injected seedable generator (`src/core/random.ts`). That is why the Director's choices, the demo participant and a whole simulated run can be repeated exactly from a seed.

## 9. Dependency rules and how they are enforced

CLAUDE.md states the rules; `tests/architecture.test.ts` (19 tests) reads every file under `src/`, removes comments and checks them:

| Rule | Checked as |
|---|---|
| Agents never import each other | An agent folder may import only itself, `core` and `ai` |
| No UI or 3D inside agents | Agents import no `react`, `react-dom` or `three` |
| `core` stands alone | `core` imports only `core` |
| `ai` is pure algorithms | `ai` imports only `ai` and `core` and touches no `window`, `document`, `navigator`, `globalThis` or storage |
| Admin logic has no UI | `src/admin` imports no `ui` and no React |
| The Director only proposes | Only `coordinator.ts` publishes `HORROR_EVENT_SELECTED` |
| One source of blinks | Only the Vision Agent publishes `BLINK_CONFIRMED`; the demo controller publishes nothing |
| No network, no recording | No XHR, WebSocket, beacon, EventSource, service worker, `toDataURL`, `toBlob`, `MediaRecorder`, `ImageCapture`, `createImageBitmap`, `captureStream` or `getDisplayMedia` anywhere in `src/`; the single `fetch` is the Horror Agent's load of its own sound files from the same origin |
| Almost no pixels read | The only `getImageData` is the lighting check in the Vision Agent: the frame is shrunk to a 16 × 12 scratch canvas (192 pixels, at most 256 allowed by the test) and averaged into one brightness number |
| Storage in one place each | `indexedDB` only in `resultStore.ts`, `localStorage` only in `keyValueStore.ts`, no cookies |

Each rule was broken on purpose in the source, one at a time, to check the test notices (17 changes, all caught, files restored afterwards; this was done at `c3de273` and has not been repeated since, though the 19 tests still pass at `8493f72`). Limits of this kind of check: it reads text, so it cannot see a call built from a string, and it checks only the rules listed.

## 10. Where data lives

| What | Where | Written by |
|---|---|---|
| Name, survival time, timestamp, session id | IndexedDB database `dont-blink`, store `results`, on this browser only | Performance Agent, after `sanitize()` keeps exactly those four fields |
| Settings changed in Admin Mode (only the differences from the factory values) and the salted PIN hash | `localStorage` keys `dont-blink.admin.settings`, `dont-blink.admin.pin`, `dont-blink.admin.lockout` | Admin logic |
| Camera frames | Not stored. Frames go to MediaPipe in memory and are dropped; the only pixel read is the lighting check, which shrinks the frame to 16 × 12 pixels, averages them into one brightness number and discards them | |
| Everything else (scores, rank, curve, Director belief) | Recomputed or in memory, lost on reload | |

If IndexedDB or `localStorage` is not available (some private windows), the app falls back to memory and results or settings last only until the page reloads; the Control Center shows "memory only".

Both stores belong to the **origin** (address and port). The dev server (`localhost:5173`) and the preview server (`localhost:4173`) each have their own, so results saved at one address are not visible at the other.

What does touch the network: one time, `npm run setup` downloads the face model from Google's storage into `public/mediapipe/` (the WASM runtime is copied from `node_modules`). After that, the page loads the model, the WASM files, the head scan and the sounds from its own origin. Nothing is sent anywhere while the game runs.

## 11. Routes and the build

| Address | Shows |
|---|---|
| `#/` | The visitor's game |
| `#/control` | AI Control Center (knowledge base, Director's search tree, Horror log, Orchestrator, Performance) |
| `#/admin` | Admin Mode behind the PIN |
| Ctrl + Alt + Shift + O | Opens the Control Center and Admin Mode in a second window for the operator's screen |

Stack as pinned in `package.json`: Vite 8.3.8, React 19.3.1, TypeScript 7.0.2 (strict, plus `noUncheckedIndexedAccess`), `@mediapipe/tasks-vision` 1.2.3, three 0.169, Vitest 5.1.1 with jsdom 31 and fake-indexeddb 6.2.8.

Production build at `8493f72` on 22 November 2026 (`npm run build`, exit 0, 123 modules): the app script is 578.30 kB (175.04 kB gzipped), three.js 674.85 kB (171.62 kB gzipped), the head-scan loader 46.02 kB, the render engine 25.45 kB, styles 30.08 kB. Vite warns that two chunks are over 500 kB; the game is served from the same machine, so this was left as it is. Total `dist/` is 35 MB (`du -sh`), of which 29 MB is the MediaPipe WASM runtime and 4.4 MB is the head scan and sound files in `assets/dont-blink`.

Related write-ups: [`orchestrator.md`](orchestrator.md), [`knowledge-base.md`](knowledge-base.md), [`search-and-planning.md`](search-and-planning.md), [`horror-agent.md`](horror-agent.md), [`horror-design.md`](horror-design.md), [`performance-agent.md`](performance-agent.md), [`admin-mode.md`](admin-mode.md), [`demo-mode.md`](demo-mode.md).
