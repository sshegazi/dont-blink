# DON'T BLINK: project context (paste this at the start of every new Claude chat)

Local webcam game for a university AI course. First confirmed blink ends the game.
Stack: TypeScript, Vite, React, MediaPipe Face Landmarker, IndexedDB, Vitest. No cloud, no paid API.
Repo: github.com/sshegazi/dont-blink (private). Workflow: Claude gives complete files with exact paths; I copy them into VS Code.

## Agents (coordinated by an Orchestrator over a typed event bus in src/core)
1. Vision (MediaPipe, blink confirmation, tracking loss is never a blink)
2. Knowledge-Based (facts, forward-chaining rules, HMM belief about player strain)
3. Game Director (Minimax + Alpha-Beta over modeled player responses; samples near-optimal actions)
4. Horror (executes events, cooldowns, flash limiter)
5. Performance (IndexedDB leaderboard, statistics, export)

## Hard rules
- Blink kill-switch is a fast path in the Orchestrator; nothing can veto it.
- Tracking loss freezes timer, Director and effects; about 5 s total loss voids the session (no score).
- src/ai/ has no React or DOM imports (testable algorithms).
- Webcam loop and game clock live outside React state.
- Time and randomness are injected so tests are deterministic.
- Never claim a test passed unless it was run.

## Phase status
- Phase 0 architecture: approved
- Phase 1 foundation: done (restyled: failing neon sign in a ruined rainy city)
- Phase 2 screens: done and confirmed working
- Phase 3 Vision Agent: delivered (MediaPipe, calibration, blink detector, tracking-loss pause, orchestrator fast path); real-face test passed (camera works okay)
- MediaPipe files live in public/mediapipe (gitignored); regenerate with: npm run setup
- Phase 3 real-face test: camera works okay (confirmed by me)
- Phase 4 Knowledge-Based Agent: done and confirmed (88 tests passed on my laptop)
- Phase 5 Director: done and confirmed (Minimax + Alpha-Beta with ordering and epsilon-window sampling, HMM belief, Control Center panel). See docs/search-and-planning.md
- Welcome screen fits short windows (sign size limited by viewport height)
- Phase 6 Horror Agent: delivered (event scripts as data, synthesized Web Audio, flash limiter, reduced-effects variants, tracking-loss freeze, Control Center panel with previews); 160 tests pass; confirmed. See docs/horror-agent.md
- Phase 7 Orchestrator: delivered (Director proposes / Coordinator approves or vetoes with 5 policies, camera-feed watchdog, session lifecycle and run report, milestones, agent registry, Control Center panel); 182 tests pass. See docs/orchestrator.md
- Phase 8 Performance Agent: delivered (IndexedDB results with only name/time/timestamp/session id, best-per-participant leaderboard, rank, personal best, percentile, live 'ahead of X%' and 'next to beat', survival curve S(t) as the player-performance model, Control Center panel); 202 tests pass. See docs/performance-agent.md
- Phase 8.5 Glass encounter: tried and rejected by me (I prefer the original neon look). Kept: persistent scene state, quiet after loud moments, scene-aware Minimax, hidden camera fix.
- Phase 8.6 The gate: delivered (original look restored; rusted gate replaces the eye; events wind/whisper/silence/darken/voice, shadow/breathing/eyes, gate rattle/creak, flicker, face flash, the crawl climax once per run; photoreal faces and crawler from the kit, drawn silhouettes behind the bars; loud synthesized scream and screech; rules SETTLING, GATE-AJAR, GATE-ALREADY-OPEN, CLIMAX-SPENT, CLIMAX-NEEDS-TRACKING); 224 tests pass; waiting for my playtest. See docs/horror-design.md
- Phase 9 Admin Mode: done. PIN gate (lockout, auto-lock, hashed PIN), results table (search, sort, CSV/JSON export, JSON import, delete, delete-all), validated settings with live in-place application, testing mode (never saved), operator cancel (`Orchestrator.adminReset`, cause `admin_reset`), second-screen console (React portal into a popup, Ctrl+Alt+Shift+O). 298 tests pass; checked in a headless browser. Not tried on a real second monitor. See docs/admin-mode.md
- Phase 10 Demo mode: done. A simulated participant (3 types, seedable; blinks grow with eye strain and scares, one-frame twitches, look-aways) replaces only the camera: its eye scores go through the real blink detector, event bus and Orchestrator kill-switch. A demo controller does the sign-up, calibration and countdown, can repeat runs, and stops on operator cancel; simulated runs are never saved. Started from Admin Mode; badge on every screen. 344 tests pass; checked in a headless browser. Not tried with a real camera, display or speakers. See docs/demo-mode.md
- Horror overhaul (after Phase 9): the gate was replaced by a live three.js night-vision camera feed of a corridor in the SAME horror window (layout, screens, controls unchanged). Creatures: the Watcher (pale gowned figure, chalk human face; moves closer on flashes, blackouts and near-blinks), the crawler (six limbs, upside-down human face; ceiling, drop, floor rush, fills the screen), the Face (textured head scan revealed by LOW LIGHT exposure creep, then a scream). 15 events, scene {watcher 0-4, dark}, rules WATCHER-ALREADY-HERE / WATCHER-ABSENT / WATCHER-AT-LIMIT / CLIMAX-NEEDS-WATCHER, lasting dread in the Director model. 358 tests pass (with Phase 10); every scare checked as a frozen frame in headless Chrome (SwiftShader WebGL) and in the live agent flow. See docs/horror-design.md
- Phase 11 final technical docs: done. docs/architecture.md (diagrams in docs/diagrams/: .mmd source, .svg, .png), testing-report.md, known-limitations.md, feature-checklist.md, exhibition-guide.md, troubleshooting.md. New tests/architecture.test.ts (19 tests) checks hard rules 2, 4 and 7 on the source text (import directions, who emits BLINK_CONFIRMED and HORROR_EVENT_SELECTED, no network or recording APIs, storage in one place); 17 deliberate violations were all caught. 377 tests pass in 22 files at that point (394 in 23 files after the changes below), typecheck and build clean (22 Nov 2026). Found while documenting: SETTINGS_CHANGED is declared but unused; uninformed/informed search (BFS, A*) is NOT implemented, only Minimax + Alpha-Beta; the Director's only memory across runs is the climax repeat set; the blink detector's settle-frames guard has had no test since the rule rewrite (switching it off by hand fails nothing, checked 22 Nov), while the head-turn guard is covered
- Blink detector + exhibition pacing: either eye counts (winks), per-eye calibration, one-frame deep closures, fast partial blinks (quick jump above the eye's own open level), eyelid gap (EAR from landmarks); simulated twitches are now partial lid flickers. Tiers 6/16/35 s, Director every 3 s, SCARE-DUE rule (a jumpscare at least every 11 s past CALM): first scare 17-26 s, climax 16/16 runs. Audio: roughness on stingers (Arnal 2015), psychoacoustic bass for laptop speakers. 394 tests.
- Next: dress rehearsal on the exhibition laptop (real camera, display, speakers, second monitor), my playtest of the horror overhaul, then Project Bible + proposal + poster (not started); optional Planner Lab
- Audio overhaul (after the horror overhaul): layered sound (bed, random ambience, psychological, creature, heartbeat by tension, final-moments layer, silence cues, stingers) with HRTF 3D placement; 26 CC0 Freesound recordings processed by scripts/build-sfx.py; AmbienceDirector in the Horror Agent (seeded, never during encounters); jumpscares = whisper, silence, stinger + colour-break frame on the same ms, held ~2 s. Measured by offline renders (scripts/render-audio.py): stingers +15..+23 dB over the bed out of true silence, 0 clipped samples. See docs/audio-design.md
- Next: optional Planner Lab, final docs (architecture diagram, testing report, known limitations, exhibition/troubleshooting guides, honest feature checklist)
- Playtest round (22-26 Nov 2026, my recorded runs reviewed frame by frame): jumpscares redone as a rush to the lens, one red frame, the mouth cutting open and widening, ~1 s of screaming, a hard cut (the posterized held frame was dropped); takes per scare, never the same twice in a row; new scares ON TOP of the original structure (I asked: keep everything, add): no-warning ambushes, camera-switch scares, the standoff (the Watcher watches, the crawler takes it), light surges with a whole-screen radiant pulse, overtime from 60 s, the Watcher's return; three faces (the Watcher's chalk face, an eyeless stretched crawler, the human face with big staring eyes); more cameras: CAM 03 stairwell, CAM 04 intake room, CAM 05 west-wing hallway and the camera tour. Blink rule fix for slow cameras (one closed frame under 20 fps; my camera ran 10-18 fps in the dark); 3D feed capped at 30 fps. Dead-zone fix (climax-first at most 20 s). Blinks confirmed working by me. Photosensitivity line on the registration screen. 404 tests. Previews: scripts/render-preview.py
- Next: dress rehearsal in the bright exhibition room (real speakers), then Project Bible + proposal + poster
- Construct KnowledgeAgent BEFORE Orchestrator in src/runtime.ts (it must see the blink first); Director is created after the Knowledge Agent
- Director decides on survival time, so it freezes when tracking is lost; it only selects events, never touches blink handling
