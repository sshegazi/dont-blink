# Demo mode: the simulated participant

Demo mode plays a whole experiment with no webcam and no volunteer: name, calibration, countdown, the run, the blink, the result. It is for showing the game at a booth with nobody in the chair, for rehearsing, and for testing the AI agents repeatably.

Start it in **Admin Mode → Demo mode** (PIN required). Pick a participant type, optionally a seed, and press **Start a simulated participant**. From the main window this also switches to the visitors' view.

## What is simulated, and what is real

Only the **camera** is replaced. The simulated participant produces the same two numbers per frame that MediaPipe would (is a face there, how closed are the eyes), and those go through the **same blink detector, the same event bus and the same Orchestrator kill-switch** as a real face. So:

| Part | In demo mode |
|---|---|
| Camera and MediaPipe | replaced by the simulation (`src/agents/vision/simulatedParticipant.ts`) |
| Blink rule (frames, milliseconds, threshold, tracking grace) | real (`BlinkDetector`) |
| Calibration | real (`Calibrator`), on the simulated eye scores |
| Orchestrator, kill-switch, loss budget, watchdog | real |
| Knowledge, Director, Horror, sound, scene | real |
| Saving the result | **never**: a simulated run is not stored, ranked or shown on the leaderboard |

The demo controller (`src/demo/demoController.ts`) only does what a visitor would click: it enters the name, waits for calibration, moves to the countdown, and later moves on from the result screen. It never emits a blink or any other game event and has no way to delay or veto the kill-switch (CLAUDE.md rule 1).

## The simulated participant

A small model of a person staring (`SimulatedParticipant`, pure logic, seedable):

- **Blinks.** Chance per second = `baseRate + strainRate × seconds staring + scareGain × recent scares`. Eye strain grows with time, and every horror event on the bus (`HORROR_EVENT_STARTED`) adds a scare that fades over a few seconds. The Vision Agent listens to the bus; it does not import the Horror Agent.
- **Twitches.** One-frame lid flickers that are below the blink rule. They must never end a run; they exist to show the detector ignoring them.
- **Looking away.** Now and then the face leaves the frame or turns off-axis for 0.8 to 1.6 s. That is tracking loss: the timer freezes and the run continues. Total time away is capped at 60% of the loss budget so a demo is not voided by accident.
- **Before the run** (calibration, countdown) it holds still with its eyes open.

Three types, same model, different numbers. Typical survival with a scare every 6 s (median over 150 seeds in the tests): **Steady stare** about 65 s, **Average** about 30 s, **Nervous** about 18 s. A given run varies a lot: that is the point.

The same seed gives the same participant, so a good demo can be repeated. Blank seed means random.

## Keep going

The checkbox **Keep going** starts another simulated run after each result (the result screen stays up for 12 s). Use it for an unattended screen. Three voided runs in a row stop the demo.

## Stopping

- **Stop the demo** (Admin Mode, or the second-screen window). A run in progress is cancelled with no score and the game returns to the start screen.
- The Admin **Cancel run** / **Return to start screen** buttons also stop the demo, instead of starting the next run.
- If you start a demo from the main window you land on the visitors' view; open `#/admin` again (it stays unlocked for 5 minutes) or use the second screen to stop it.

Stopping on the elimination screen lets that screen finish and then shows the result (the controller moves on by itself if the operator is on another page). A single demo run also ends if someone taps "Next participant" on its result screen.

The demo can only start from the start, name-entry or result screens, never over a live run.

## What shows on screen

- A badge on every screen: **SIMULATED PARTICIPANT: demo, results are not saved**.
- The participant is named `SIMULATED PARTICIPANT`.
- The monitor shows a labelled line drawing of a face, never a real picture. Its eyes narrow as the eye score rises and turn red past the blink threshold.
- The result screen says "Simulated run: this result was not saved."
- The Control Center shows the Vision Agent as "simulated participant".

## Limits

- It runs in **real time**. There is no fast-forward: the survival clock is the real clock. The participant follows real elapsed time, so a slow laptop with few frames per second does not make it last longer.
- It is a model, not a person. It does not look at the screen, so it cannot be startled by a specific image, and the numbers behind it are tuned by hand, not measured from people. Do not use demo runs as evidence about how real participants behave.
- The simulated face is a drawing; MediaPipe is not exercised in demo mode. A real-camera check is still needed before the exhibition.
- Like the second-screen window, the browser slows timers if the main window is fully covered. Keep it visible.

## Tests

`tests/simulatedParticipant.test.ts` (22 tests) checks the model against the real blink detector at 4 to 63 frames per second: every deliberate blink is confirmed, no twitch ever is, looking away is never a blink, the away time stays under budget, and the three types last in the right order. `tests/demoMode.test.ts` (26 tests) runs the whole chain (game, Orchestrator, Vision Agent, Performance Agent, demo controller) on a fake clock: a complete run, nothing saved, stop and operator cancel, keep-going, voided-run give-up, repeatability by seed.

A headless-browser script (not part of `npm test`) drove the real pages on a fresh dev server: a full simulated run through every screen in order, the badge and result text, nothing stored (the stored count stayed at the one real result), the Control Center showing the simulated source, Stop in the middle of a run, Stop on the elimination screen, and keep-going over two runs. The full script passed 24 of 25 checks; the one failure was a real gap (Stop on the elimination screen left the game on that screen until the visitors' view was shown again). It was fixed and a second, shorter script for that case passed 7 of 7. The full script was not re-run end to end after the fix. No console errors in either.

Mutation checks (each change made by hand, the tests must fail): a twitch as long as a blink, no gap between actions, blinks too short for slow frame rates, no look-away cap, scares ignored, no eye strain, simulation saved to results, controller acting inside other agents' calls, Stop leaving the run going, operator cancel ignored, void streak ignored, participant not started on arm, scare wiring removed, demo allowed over a live run, calibration milestone throttled, brightness check not faked. All were caught. One change survived and is equivalent in demo mode: removing the `armed` check in front of `BLINK_CONFIRMED`, because the simulation never blinks while disarmed (the check still protects the real camera path).
