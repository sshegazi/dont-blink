# Feature checklist

What exists, how far it has been checked, and what does not exist. Status as of 26 November 2026 (404 tests in 23 files passing, typecheck and build clean, all run that day on the commit that adds this update; see [`testing-report.md`](testing-report.md)).

**Status key**

| Mark | Meaning |
|---|---|
| ✅ Tested | Automated tests cover it (file names given) |
| 🖥️ Browser only | Checked by scripts in a headless browser and recorded in the phase documents; no automated test in `npm test`, and not on real hardware |
| 🟡 Not verified on hardware | Built and working in the checks above, but needs the dress rehearsal on the exhibition laptop (real camera, screen, speakers) |
| 🔶 Partly | Some of it exists; the missing part is stated |
| ❌ Not built | Does not exist |

A row can carry two marks, for example ✅ and 🟡: the logic is tested, and the physical side is not.

## 1. The game

| Feature | Status | Evidence and notes |
|---|---|---|
| Screens: welcome, name entry, camera calibration, countdown, run, elimination, result | 🖥️ 🟡 | State machine and store: `core`, `gameStore` ✅. Screens were confirmed by the author in Phase 2 and checked in a headless browser in later phases |
| Legal phase transitions only | ✅ | `core`: "rejects illegal jumps", "cannot leave ELIMINATED except to RESULT" |
| Name entry (trimmed, up to 24 characters) | 🔶 | The store trims names (`gameStore` ✅). The 24-character limit is in the screen code and has no test |
| Survival stopwatch on a monotonic clock, frozen at the blink | ✅ | `core`, `gameStore`, `orchestrator` |
| Pause while the face is lost, resume when it returns | ✅ | `orchestrator`: tracking-loss tests |
| Result screen: rank, personal best, percentile, "next to beat", leaderboard | ✅ 🖥️ | `performanceAgent` for the numbers; the screen itself by eye |
| Options on screen: reduce effects, volume, full screen | 🖥️ 🟡 | Volume clamping tested in `gameStore` ✅; full screen not tried on the exhibition display |

## 2. Vision and the kill-switch

| Feature | Status | Evidence and notes |
|---|---|---|
| Webcam through MediaPipe Face Landmarker (one face, eye blendshapes) | ✅ 🟡 | Real-face playtests by the author on her laptop on the current build (22-26 Nov 2026, several recorded runs, dark room and lit with a lamp on the face); the exhibition laptop itself is the remaining check |
| Per-visitor calibration of the open-eye level | ✅ 🟡 | `calibrator` ✅ (restart on blink or lost face, threshold cap, low frame rate) |
| Position and lighting checks, with hints ("Move closer", "Too dark"...) | 🔶 | In the code and visible on the screen; no automated test for the hint logic |
| Blink rule: either eye (winks count), per-eye calibration, deep one-frame closures, fast partial blinks, eyelid gap; once per run | ✅ | `blinkDetector`, `calibrator`; false alarms (one noisy frame, slow squint, drift, lost or turned face) tested. The author confirmed on 26 Nov 2026 that ordinary blinks end the run |
| Slow camera: under 20 fps one closed frame confirms a blink (a whole blink fits between two frames) | ✅ | `blinkDetector`: "a busy laptop (11 fps)...". Found from a playtest recording where the camera ran at 10-18 fps |
| Head-turn guard: eye scores are not trusted while the head is turned | ✅ | `blinkDetector`, `simulatedParticipant` (removing the guard by hand fails 3 tests) |
| Settle frames after a face appears | 🔶 | In the code (`settleFrames`). The test that covered it was removed when the blink rule was rewritten; switching it off by hand fails no vision test (checked 22 Nov 2026) |
| **First confirmed blink ends the run immediately; nothing can delay it** | ✅ | `orchestratorPhase7` (runs ended before `emit()` returns), `orchestrator`, `architecture` (only the Orchestrator ends a run) |
| Tracking loss is never a blink; total loss over 5 s voids the run with no score | ✅ | `orchestrator`, `blinkDetector` |
| Frozen-camera watchdog (1.5 s) | ✅ | `orchestratorPhase7` |
| Friendly camera error messages (denied, missing, busy, other) | ✅ | `orchestrator`: "Camera failure handling" |
| Face-model missing message | 🔶 | The message exists in the code; it was reproduced only by reasoning and a server check, not by a test |
| Blink-detection accuracy on real people | 🔶 | Works for the author in real playtests; not measured on a group of people (see the limitations) |

## 3. The AI agents and course topics

| Topic | Status | Where and evidence |
|---|---|---|
| Multi-agent system over a typed event bus; agents never import each other | ✅ | `src/agents/*`, `src/core`; `architecture` (19), `core` |
| Coordination by mediation: the Director proposes, the Coordinator approves or vetoes (5 policies, fixed order) | ✅ | `src/orchestrator/coordinator.ts`; `orchestratorPhase7`, `directorAgent` |
| Knowledge base: facts, frames, 24 rules, forward chaining to a fixpoint, negation as failure, truth maintenance, `why()` explanations | ✅ | `src/ai/kb`; `kb` (11), `knowledgeAgent` (33). The rule count is what `buildDefaultRules()` returns (run 22 Nov 2026) |
| Adversarial search: Minimax, Alpha-Beta with move ordering, near-optimal (ε) sampling, recorded search tree | ✅ | `src/ai/search/minimax.ts`, `directorModel.ts`; `minimax`, `directorModel` |
| Alpha-Beta gives the same answers as Minimax | ✅ | 600 random trees and the real model at 4 threat levels |
| Reasoning under uncertainty: HMM belief about the player's strain | ✅ | `src/ai/belief/strainBelief.ts`; `strainBelief` (7), `directorModel` |
| Utility-based Director (pacing score, variety, repetition and overload terms) | ✅ | `directorModel` |
| Empirical survival curve S(t) (equals the Kaplan-Meier estimate when nothing is censored) | ✅ | `src/agents/performance/stats.ts`; `performanceAgent` |
| Planning | 🔶 | `src/ai/search/plan.ts` is the Director's look-ahead decision pipeline (belief, search, choice, explanation). There is **no** symbolic planner (no STRIPS or PDDL) |
| Agent design (deciding versus acting) | ✅ | The Director decides, the Horror Agent executes; `architecture`, `directorAgent` |
| AI Control Center: facts and fired rules, search tree with pruned branches, sandbox, Horror log, Orchestrator, Performance | 🖥️ | `src/ui/controlCenter/*`; the logic under it is tested, the screens were checked in a browser |
| Uninformed search (breadth-first, depth-first, uniform-cost) | ❌ | Not implemented |
| Informed search (A*, greedy best-first) | ❌ | Not implemented. The only heuristic is the move-ordering heuristic inside Alpha-Beta |
| Constraint satisfaction, machine learning, learning across visitors | ❌ | Not implemented. The Director's only memory across runs is a set of names that had the final scare last time |
| "Planner Lab" (optional extra) | ❌ | Not built |

## 4. Horror

| Feature | Status | Evidence and notes |
|---|---|---|
| 21 events held as data in a library, with cooldowns, minimum threat and settle times; the jumpscares have several takes (versions), never the same take twice in a row | ✅ | `eventFrames.ts`, `horrorLibrary.ts`; `horrorAgent` (41), `knowledgeAgent` (38) |
| Rules: cooldown, no overlap, settling, threat gate, the Watcher's presence and limit, climax needs the Watcher, climax once per run, climax needs steady tracking, exhibition pacing (past CALM a jumpscare is due at least every 11 s; in overtime, past 60 s, every 6 s), scare rotation (neither of the last two scares next), climax first (only while it can happen, at most 20 s), overtime-only events | ✅ | `knowledgeAgent` |
| Persistent scene: the Watcher's distance (0 to 4) and darkness | ✅ | `horrorAgent`, `knowledgeAgent` |
| Near-blink creep: when the eyes start to close the Watcher steps closer | ✅ | `horrorAgent`: "a near-blink brings the Watcher one step closer" |
| The final approach, once per run | ✅ | `horrorAgent`: "the approach runs in order..." |
| Effects freeze while tracking is lost | ✅ | `horrorAgent`, `orchestrator` |
| Live 3D night-vision corridor feed with three creatures (the Watcher, the crawler, the Face), each with its own face | 🖥️ ✅ | Every scare and take rendered and checked frame by frame with software WebGL (`scripts/render-preview.py` renders a video of every take with its real sound); one jsdom test for the no-WebGL fallback ("NO SIGNAL"). Playtested by the author on her laptop (recordings reviewed frame by frame) |
| Jumpscares: a rush to the lens, one red frame on the hit, the mouth cutting open and widening, the hold, a hard cut; no-warning ambushes; camera-switch scares; the standoff; the light surges with a whole-screen radiant pulse | ✅ 🖥️ | Timing, silence and flash rules for every take: `horrorAgent`; the look: preview renders |
| More cameras: CAM 03 stairwell, CAM 04 intake room, CAM 05 west-wing hallway, and the camera tour (the Watcher moves while you look away) | ✅ 🖥️ | `horrorAgent` (camera tour); rooms checked in renders |
| Sound: layered (bed, random ambience, psychological, creature, heartbeat by tension, final-moments layer, silences, stingers), 3D HRTF placement, 26 CC0 recordings + synthesis; ten short stingers shaped like the picture (rush, hit on the frame, about 1 s of screaming, hard cut) | 🟡 ✅ | Logic tested (`ambience`, `horrorAgent`); the mix is measured from offline renders of the real engine (`scripts/render-audio.py`: 0 clipped samples, stingers +15..+23 dB over the bed out of digital silence); heard by the author on her laptop; **not yet on the exhibition speakers** (see `docs/audio-design.md`) |
| Flash limiter: at most 3 luminance flashes per second, global across events | ✅ 🟡 | `horrorAgent`, `adminSettings`, `adminPlumbing` test the limiter and the scripts; **not measured on a display** |
| "Reduce effects": softer versions with no flashes, red frames, radiant pulses or impact hits; the registration screen tells visitors sensitive to flashing light to tick it | ✅ | `horrorAgent` ("reduced scripts never flash", every take) |
| Volume ceiling and effect loudness | 🔶 | Volume is clamped to the ceiling (`gameStore` ✅). The *Effect loudness* multiplier is range-checked like every setting (`adminSettings`), but no test checks that it changes the sound level |
| Head scan credited (CC BY 3.0) | ✅ | README Credits and `LICENSE.txt` next to the file |

## 5. Data, privacy and the Performance Agent

| Feature | Status | Evidence and notes |
|---|---|---|
| Results in IndexedDB: only name, survival time, timestamp, session id | ✅ | `performanceAgent`: "stores ONLY the four allowed fields" |
| Voided, cancelled, testing and simulated runs are never stored | ✅ | `performanceAgent`, `adminPlumbing`, `demoMode` |
| Leaderboard: best attempt per participant, ties to who set it first | ✅ | `performanceAgent` |
| Results survive a page reload | ✅ | `performanceAgent` (with fake-indexeddb) |
| Memory fallback when IndexedDB is unavailable | 🔶 | In the code and shown in the status line; **no test** covers the fallback path |
| No cloud, no external API, no recording of camera frames | ✅ | `architecture`: no network or recording APIs; the only network call fetches the game's own sounds from the same origin |
| Face model downloaded once at set-up, nothing sent at play time | 🟡 | `scripts/setup-mediapipe.mjs`; download not possible in the test container, so only the failure path was seen |

## 6. Admin Mode and the operator

| Feature | Status | Evidence and notes |
|---|---|---|
| PIN gate: salted SHA-256, lockout (30 s doubling to 5 min), auto-lock after 5 idle minutes | ✅ | `adminPin` (15) |
| Results table: search, sort, delete one or all, CSV and JSON export (spreadsheet formulas defused), JSON import with preview and validation | ✅ | `adminExport` (20), `adminPlumbing` |
| Validated settings with allowed ranges, applied live, locked during a run | ✅ | `adminSettings` (18), `adminPlumbing` |
| Testing mode (never persisted, never saved) | ✅ | `adminPlumbing` |
| Operator cancel of a run in any phase | ✅ | `adminPlumbing`, `demoMode` |
| Operator "Hold all scares" | ✅ | `orchestratorPhase7` ("OPERATOR-HOLD") |
| Second-screen console (pop-up window, Ctrl + Alt + Shift + O) | 🖥️ 🟡 | 53 browser checks passed; **never tried on a real second monitor** |
| Factory PIN changed before the exhibition | 🟡 | A manual step: see the exhibition guide |

## 7. Demo mode

| Feature | Status | Evidence and notes |
|---|---|---|
| Simulated participant (3 types, seedable) replaces only the camera; its frames go through the real detector, bus and kill-switch | ✅ | `simulatedParticipant` (22), `demoMode` (26) |
| Twitches that must not end a run; looking away that is never a blink | ✅ | `simulatedParticipant` |
| A whole run (name, calibration, countdown, run, result), keep-going, stop, cancel | ✅ 🖥️ | `demoMode`; browser script 24 of 25, the failure fixed, a shorter script 7 of 7 (the full script not re-run after the fix) |
| Clearly labelled; never saved | ✅ | `demoMode`, `architecture` |

## 8. Engineering

| Item | Status | Evidence |
|---|---|---|
| TypeScript strict, no `any` outside the bus | ✅ | `npm run typecheck`, exit 0 on 22 Nov 2026 (the "no `any` outside the bus" convention is not checked by a tool) |
| Injected clock and seedable randomness | ✅ | Used throughout; every time-based test runs on a fake clock |
| Hard rules checked on the source text | ✅ | `architecture` (19 tests, passing on 26 Nov 2026; 17 mutation checks caught, run at `c3de273` and not repeated since) |
| Production build | ✅ | `npm run build`, exit 0; two chunks over 500 kB (warning only) |
| Test suite | ✅ | 404 tests in 23 files, all passing on 26 Nov 2026 |
| Performance: the 3D feed is capped at 30 fps and a 1280 px buffer so the face tracker keeps its share of the main thread | 🖥️ 🟡 | Added after a playtest showed the tracker at 10-18 fps; the camera's own frame rate also drops in the dark |
| Headless-browser scripts kept in the repository | 🔶 | `scripts/render-preview.py` (preview video of every scare) and `scripts/render-audio.py` are committed; the frozen-frame screenshot scripts were run from a scratch folder |

## 9. Not code, and not done yet

| Item | Status |
|---|---|
| Dress rehearsal on the exhibition laptop (real camera, display, speakers, second monitor) | ❌ Not done. Checklist in [`exhibition-guide.md`](exhibition-guide.md) |
| Playtest of the 3D horror overhaul by the author | ✅ Done (22-26 Nov 2026, several recorded runs; each fed back into the design) |
| Project Bible, proposal and A1 poster | ❌ Not started |
| Study with real participants | ❌ Not done; the Director's numbers are assumptions, not data |
