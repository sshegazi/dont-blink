# Testing report

> **History.** The first version of this report was written at `c3de273` (377 tests in 22 files, 120 modules). The audio overhaul and then the blink-detector and exhibition-pacing changes landed after it. This version was re-run at `8493f72`, and every number in sections 1 and 2 is from that run. The sound mix is measured separately with offline renders; see [`audio-design.md`](audio-design.md).

What was tested, how, with what result, and what was **not** tested. Numbers in the first two sections come from commands run on **22 November 2026** at commit `8493f72`, on Node v22.23.5 in a Linux container (not on the exhibition laptop). Section 5 lists, in one place, everything that has not been checked.

## 1. Results of the commands

| Command | Result |
|---|---|
| `npm run typecheck` (`tsc --noEmit`, strict) | exit 0, no errors |
| `npm test` (`vitest run`) | exit 0: **23 test files passed (23), 394 tests passed (394)**, 0 failed, 0 skipped. Run three times, all 394 of 394: twice at `d85842f` (the first took 24.69 s) and once at `8493f72`, which changed horror visuals and stinger audio but added no tests |
| `npm run build` (`tsc --noEmit && vite build`) | exit 0, 123 modules; warning that two chunks are over 500 kB (see [`architecture.md`](architecture.md#11-routes-and-the-build)) |

Notes on the output:

- jsdom prints `Not implemented: HTMLCanvasElement's getContext()` during some tests, because jsdom has no canvas. It is noise, not a failure.
- The face model could not be downloaded during that build because the container had no internet. The build still passed (the model is a runtime file, not part of compilation). The model has to be present on the exhibition laptop; see [`troubleshooting.md`](troubleshooting.md).
- No coverage figure is reported. No coverage tool is installed, and a percentage was not measured.

To reproduce: `npm install`, then `npm run typecheck`, `npm test`, `npm run build`.

## 2. What the 394 tests cover

| Area | Files (tests) | What is checked |
|---|---|---|
| Vision | `blinkDetector` (20), `calibrator` (6), `simulatedParticipant` (22) | Blink rule: either eye (a wink counts, and can be switched off), one frame when the closure is unmistakable, the fast-jump and eyelid-gap signals, which eye and which rule caught it, each eye with its own threshold, frames and milliseconds together, same result at 15 fps, once per run, a noisy frame, a partial squint and a slow drift ignored, head turned, face dropout, tracking-loss timing; calibration gives each eye its own threshold and eyelid gap, restarts after a blink or a lost face, caps the threshold, and does not finish on too few samples; the simulated participant against the real detector at 4 to 63 frames per second. **Settle frames after a face appears are not covered** (see section 4) |
| Knowledge | `kb` (11), `knowledgeAgent` (33) | Forward chaining to a fixpoint, negation as failure, truth maintenance, `why()` explanations; threat tiers, cooldown, no overlap, settling, the Watcher and climax rules, and the pacing rule (past CALM, with no jumpscare for 11 s the teasers step aside, and a jumpscare resets the clock) |
| Director and AI | `minimax` (9), `directorModel` (26), `directorAgent` (18), `strainBelief` (7) | Alpha-Beta equals plain Minimax on 600 random trees and on the real model at four threat levels; near-optimal sampling; the HMM belief; the Director proposes and never selects |
| Horror | `horrorAgent` (37), `horrorFeed` (1) | Event scripts as data, cooldowns, scene state, the approach, the jumpscare order (whisper, silence, then the stinger on the same frame as the visual), recorded clips never asked to play longer than they are, reduced effects, flash limiter (sliding one-second window, global across events, limit 0); the feed shows NO SIGNAL without WebGL |
| Sound | `ambience` (9) | Random environmental sound between encounters: a varied stream, never the same clip twice in a row, placed in 3D, sparser when calm and denser at CRITICAL, thunder every 35 to 75 s, nothing during an encounter, stops at tracking loss and at the end of a run, the same sequence for the same seed; the tension that drives the heartbeat rises with the threat tier and the Watcher coming closer, jumps on a near-blink, and is 0 outside a run. What it sounds like is not tested by `npm test` |
| Orchestrator | `orchestrator` (13), `orchestratorPhase7` (20) | Blink fast path, tracking loss never a blink, loss budget and void, the five coordination policies in order, watchdog, lifecycle and run report, milestones, registry |
| Performance | `performanceAgent` (20) | Only four fields stored, a voided run never stored, leaderboard (best per participant, case-insensitive names), personal best, percentile, survival curve, results survive a reload, a failed save still shows a result. The switch to memory when IndexedDB is missing is **not** covered by a test |
| Core | `core` (9), `gameStore` (12) | Event bus (including a throwing handler), clock, state machine, run control |
| Admin | `adminPin` (15), `adminExport` (20), `adminSettings` (18), `adminPlumbing` (23) | SHA-256 against NIST vectors and Node's own, PIN lockout and auto-lock, CSV formula defusing, import validation, settings ranges and the hard flash cap, live application of settings, operator cancel in every phase |
| Demo | `demoMode` (26) | A whole simulated run through the real chain on a fake clock, never saved, stop and cancel, keep-going, repeatable by seed |
| Architecture | `architecture` (19) | Import directions, who may publish which event, no network or recording APIs, where storage is used (see [`architecture.md`](architecture.md#9-dependency-rules-and-how-they-are-enforced)) |

How the tests are built: Vitest with jsdom and fake-indexeddb; time from `FakeClock` and a manual timer (never real waiting); randomness from seeded generators; the camera is replaced by synthetic eye scores or by the simulated participant. No test needs a camera, a GPU, sound or a network.

## 3. Hard rules and the evidence for each

| CLAUDE.md rule | Evidence (test file: test) |
|---|---|
| 1. The kill-switch lives in the Orchestrator and nothing can delay it | `orchestratorPhase7`: "the fast path is still synchronous: the run has ended before emit() returns"; `orchestrator`: "ends the run immediately on a confirmed blink and freezes the exact time"; `architecture`: only `orchestrator.ts` ends a run in production code |
| 2. Agents never import each other | `architecture`: "agents never import each other: only core, ai and their own folder" |
| 3. Tracking loss is never a blink | `orchestrator`: "is never a blink: the run keeps going and the timer freezes"; `blinkDetector`: "a missing face beyond the grace period emits TRACKING_LOST once, and no blink"; `simulatedParticipant`: looking away is never a blink |
| 4. No cloud, no stored images; only four fields in IndexedDB | `performanceAgent`: "stores ONLY the four allowed fields, even if given more"; `adminExport`: exports carry only those fields; `architecture`: no network or recording APIs, one pixel-sample, storage in one place each |
| 5. Never claim a test passed unless it was run | A working rule, not a test. This report quotes only runs made for it, and marks everything else as recorded earlier or not done |
| 6. At most 3 flashes per second | `horrorAgent`: "no script flashes more than 3 times in any second", "allows 3 flashes in a second and denies the 4th", "the flash limit is global across events"; `adminSettings`: "the flash rate can never be set above the hard cap of 3"; `adminPlumbing`: hard cap, `setMax` capped |
| 7. The Director only proposes; only the Coordinator selects | `directorAgent`: "PROPOSES events (it never selects directly)"; `orchestratorPhase7`: approve and veto policies; `architecture`: only `coordinator.ts` publishes `HORROR_EVENT_SELECTED` |

Rule 6 is checked on the **scripts and the limiter in code**. It has not been measured on a real display (see section 5).

## 4. Checks that are not part of `npm test`

These were done in earlier phases and are recorded in the phase documents. They were **not** re-run for this report, except where stated.

**Mutation checks** (a deliberate bug is put in the source by hand and the tests must fail):

- Vision guards, run by hand at `d85842f` for this version (the later commit `8493f72` changed no vision file): switching off the head-turn guard fails 3 tests (caught). Switching off the settle-frames guard (the first frames after a face appears are ignored) fails **none** of the vision tests, so that guard is currently untested: the test for it was removed when the blink rule was rewritten. Both source files were restored and checked identical.
- Architecture test, run at `c3de273` when this report was first written and not repeated since (the 19 tests still pass at `8493f72`): 17 changes (a cross-agent import, an agent importing the Orchestrator, React inside an agent, core importing an agent, `window` inside `ai`, admin logic importing the UI, the Director publishing `HORROR_EVENT_SELECTED`, the demo controller publishing `BLINK_CONFIRMED`, a second place ending the run, `fetch`, `WebSocket`, `toDataURL`, `MediaRecorder`, a whole-frame pixel read, `localStorage` and `indexedDB` outside their modules, a cookie). All 17 were caught and the files restored.
- Earlier phases, as recorded: loosening the Alpha-Beta cut-off fails 5 tests; disabling the watchdog fails 3; disabling the RECOVERY policy fails 2; the Admin list (ignored lockout, CSV formulas not defused, duplicate ids accepted, flash cap removed, cancel reported as a tracking void, settings changed mid-run, test runs saved, PIN stored in clear text and others) and the demo-mode list (twitch as long as a blink, no gap between actions, scares ignored, simulation saved to results, Stop leaving the run going and others) are in [`admin-mode.md`](admin-mode.md) and [`demo-mode.md`](demo-mode.md). One change survived and is explained there as equivalent in demo mode.

**Headless-browser scripts** (headless Chromium driving the real pages on a dev server), as recorded:

- Admin Mode and the second-screen window: 53 checks, all passed (`admin-mode.md`).
- Demo mode: the full script passed 24 of 25 checks; the one failure was a real gap, fixed; a shorter script for that case passed 7 of 7; the full script was not re-run end to end after the fix (`demo-mode.md`).
- Horror overhaul: every scare checked as a frozen frame in headless Chrome with software WebGL (SwiftShader) and in the live agent flow (`horror-design.md`).
- **These scripts are not in the repository**, so they cannot be re-run from a clone. Their results are only as good as the notes written at the time.

**Checks on the author's laptop**, recorded by Sarah in `PROJECT_CONTEXT.md`: a real-face test in Phase 3 ("camera works okay"), and 88 tests passing at Phase 4. These predate the 3D horror feed and the current blink-related changes.

## 5. Not tested

1. **The current build with a real camera and a real face.** The last real-face check was Phase 3. Since then the Director, the Horror Agent, the corridor feed, Admin Mode and demo mode were added. Run the dress rehearsal in [`exhibition-guide.md`](exhibition-guide.md) before the exhibition.
2. **Blink-detection accuracy on real people.** The rule is unit-tested on synthetic eye scores. No labelled recordings exist, so the miss rate and the false-trigger rate on real faces, glasses, lighting and different cameras are unknown.
3. **The exhibition hardware:** the display (16:9 is recommended, not checked), the speakers and the loudness at the chair, a real second monitor for the operator window, and whether pop-ups are allowed in the browser used there.
4. **Frame rate and smoothness of the 3D corridor on the exhibition laptop.** WebGL was only exercised through software rendering in a headless browser; real GPU performance is unmeasured. One jsdom test covers the no-WebGL fallback; the creatures and scenes themselves are not unit-tested.
5. **Flash and loudness safety on a real screen.** The three-per-second limit is enforced and tested in code. Luminance change on an actual display was not measured, and no photosensitivity review by a person was done.
6. **People.** No study with participants was run. The Director's numbers (pressure model, targets, belief matrices) and the simulated participant's rates are design assumptions, not fitted to data, and demo runs are not evidence about real behaviour.
7. **A hidden or covered browser tab during a run.** The camera loop runs on `requestAnimationFrame`, which browsers pause for hidden tabs. By design the watchdog treats the silence as tracking loss; this was not exercised in a real browser.
8. **Browsers.** Only Chromium-based engines were used for browser checks. Safari and Firefox were not tried.
9. **Long unattended use.** Keep-going demo mode was run for two simulated runs in a browser, not for hours. Memory growth over a whole exhibition day is unmeasured.
