# Known limitations

An honest list of what this project does not do, does not guarantee, or has not been checked for. Each item says what it means in practice. Limits that only matter during the exhibition have a workaround in [`exhibition-guide.md`](exhibition-guide.md) or [`troubleshooting.md`](troubleshooting.md). What was and was not tested is in [`testing-report.md`](testing-report.md).

## 1. Not checked on the real setup

- **The current build has been played only on the author's own laptop.** She playtested it with her real camera and face (22-26 Nov 2026), in a dark room and lit with a lamp; blinks end the run. The exhibition laptop, its camera and the bright hall have not been tried.
- **The exhibition display, speakers and second monitor have not been tried.** Loudness at the chair, the look of the 3D feed on that screen, and the operator window on a real second monitor are all unchecked.
- **Frame rate depends on the laptop and the light.** On the author's laptop the face tracker read 10-18 fps during a run, partly because the 3D feed shared the thread and partly because webcams slow down in the dark. The feed is now capped at 30 fps and a slow camera has its own blink rule, but the exhibition laptop is unmeasured. If WebGL is not available the window stays dark with "NO SIGNAL" and the game still runs.
- **The browser used for the exhibition is not decided.** Only Chromium-based engines were used for browser checks.

## 2. Blink detection

- **Accuracy on real people has not been measured** beyond the author's own playtests. The rule (EITHER eye, so winks count: 2 closed frames, or one frame when unmistakable, or a quick jump above that eye's own open level, or the eyelid gap from the landmarks; factory values) is unit-tested on synthetic eye scores. Nobody has measured how often it misses a real blink or fires on a squint, and the values were chosen by hand.
- **The rule is sensitive, and neither error rate is measured.** Every kind of blink counts (either eye, one unmistakable frame, a fast partial blink, the eyelid gap), so a quick squint, a sudden glance or glare on one eye could be taken for a blink and end a run unfairly. Synthetic cases of that kind (one noisy frame, a partial squint, a slow drift, a one-frame face dropout, a lost or turned face) are tested; real ones are not. A blink too brief and shallow for every signal could still be missed, so "the first blink" means "the first blink the rule can see".
- **The settle-frames guard has no test.** The detector ignores the first few frames after a face (re)appears, because they are unreliable. The test that covered this was removed when the blink rule was rewritten, and a hand check on 22 November 2026 found that switching the guard off fails none of the vision tests. The head-turn guard is covered: removing it fails three tests.
- **Glasses, glare, heavy eyelids and low light** can change the eye scores. Calibration measures each eye's own open level and raises that eye's threshold (capped at 0.6 at factory settings; Admin Mode can move the cap between 0.45 and 0.95), and the lighting check accepts brightness between 45 and 215 on a 0 to 255 scale. How well that works across many faces and cameras is untested.
- **One face is tracked.** MediaPipe is asked for one face. If two people are in the frame, which one is followed is not controlled and was not tested.
- **The window must stay visible.** The camera loop runs on `requestAnimationFrame`, which browsers pause for a hidden tab or a fully covered window. By design the watchdog then counts the silence as tracking loss (the run pauses, and is voided after 5 s in total), but this was not tried in a real browser.
- **A lost face is not a blink**, so a visitor who turns away is not punished, only paused. A visitor who leaves the frame for more than 5 s in total gets no score for that run.

## 3. The AI

- **Every number in the Director is a design assumption**: the pressure model, the target levels, the HMM matrices, the response dampening, the reward weights. None was fitted to data from people.
- **The Director's opponent is a worst-case model, not a person.** Minimax needs a zero-sum game, so the "player" in the search is a modelled coping response (focus, brace, distract). It says nothing about how humans behave.
- **The look-ahead is short**: 3 rounds (6 plies) with the threat level held constant. Plain Minimax is run only in the Control Center sandbox, to show it agrees with Alpha-Beta, not during play.
- **Little learning.** The Director's only memory across runs is a set of names that had the final scare last time, kept in memory and lost on reload; it lowers the chance of the same finale for a returning visitor. It does not read stored results or the survival curve (agents cannot import each other, and the Director does not listen for `RESULT_SAVED`). The survival curve is a model shown to people, not an input to the Director.
- **Two counts of near-blinks disagree.** The Knowledge Agent's player-state rule counts near-blink *frames* and the Director's belief counts *episodes*. The Director uses the belief. Not changed, to avoid retuning late.
- **A refusal by the Horror Agent itself** (busy or cooling down) is not reported back to the Director. In the integration test this never happens, because the Knowledge Base enforces the same rules.
- **Search topics not implemented.** The only search is adversarial (Minimax, Alpha-Beta with move ordering). There is no breadth-first, depth-first, uniform-cost or A* search, no constraint solver and no machine learning. `src/ai/search/plan.ts` is the Director's decision pipeline (belief, look-ahead, choice, explanation), not a symbolic planner, and the optional "Planner Lab" was not built.
- **The simulated participant is a model.** It does not look at the screen, its rates were tuned by hand, and demo runs are not evidence about real behaviour.

## 4. Safety and content

- **The game is meant to be frightening**: sudden loud sounds, darkness, a face and a scream. There is no age check in the software, and no review by a person with photosensitivity or a hearing or anxiety specialist was done. The operator decides who plays.
- **The flash limit is enforced in code, not measured on a screen.** The game never schedules more than 3 luminance flashes in any second (a hard cap that Admin Mode can lower to 0 but not raise); the red hit frames and the whole-screen radiant pulse only show while such a limited flash is lit. "Reduce effects" plays softer versions of the events with no flashes, red frames, pulses or impact hits, and the registration screen tells visitors sensitive to flashing light to tick it. How bright a flash is on a given display, or what the operating system or browser does to it, was not measured.
- **Volume is limited by a ceiling** (default maximum 0.8, adjustable in Admin Mode), but real loudness depends on the speakers and the system volume.
- **No captions or text alternatives** exist for the sounds, and the game cannot be played without sight by design. The screens were not tested with assistive technology.

## 5. Data and Admin Mode

- **Results and settings live in one browser at one address.** IndexedDB and `localStorage` belong to the origin: the dev server (`localhost:5173`) and the preview server (`localhost:4173`) do not see each other's data, and clearing the browser's site data erases both results and settings. There is no automatic backup. Export from Admin Mode at the end of each day.
- **In some private windows the browser refuses storage**, and the app falls back to memory: results then last only until the page reloads. The Control Center shows "memory only". This fallback is in the code but is not covered by a test.
- **A reload during a run loses the run** and returns to the start screen. Game state is not saved.
- **Names are not identities.** "Ada", " ada " and "ADA" are the same participant, so two different visitors with the same name share one leaderboard row (their best attempt). Names are limited to 24 characters.
- **The PIN is a door, not a vault.** The factory PIN is 1234 until changed (a red warning shows). The PIN is salted and hashed, locks out after wrong tries, and the screen locks itself after 5 idle minutes, but anyone with developer tools on that browser can reset it by clearing the site data. Do not put anything more sensitive behind it.
- **One run at a time, one camera, one laptop.** There is no sync between machines and no multi-user mode.

## 6. Operation

- **No idle timeout.** An abandoned sign-up, calibration or result screen stays up until someone acts. The operator can use *Return to the start screen* in Admin Mode or the *Next participant* button.
- **Pop-ups.** The second-screen console is a pop-up window. If the browser blocks it, Admin Mode says so and the pop-up must be allowed for the page. The window slows down if the main window is fully covered. It copies the style sheets when it opens, so close and reopen it after a style change.
- **Sound needs a click.** Browsers block audio until the page gets a click or key press, so click once on the page after loading it.
- **Best on a 16:9 landscape display.** Phones and portrait screens were not designed for.

## 7. Build and deployment

- **The face model needs one internet-connected setup.** `npm run setup` copies the MediaPipe runtime from `node_modules` and downloads the model (`face_landmarker.task`) from Google's storage into `public/mediapipe/`, which is not committed. If that download fails the game shows "The face-tracking model could not be loaded". After setup, no internet is needed. The model's address is Google's and could change.
- **Serve the app from the root of an address.** The model and runtime are requested from `/mediapipe/...`, so the app cannot live in a sub-folder, and opening `dist/index.html` by double-click is not supported or tried. Use `npm run dev`, or `npm run build` then `npm run preview`.
- **Two bundle chunks are over 500 kB** (the app, 578 kB, and three.js, 675 kB). Vite warns. It does not matter on one local machine.
- **A dead entry in the event contract:** `SETTINGS_CHANGED` is declared but never used.
- **The headless-browser scripts used for earlier checks are not in the repository**, so those results cannot be reproduced from a clone.
- **Third-party material:** the head scan used for the final scare is CC BY 3.0 (credit and notice are in the README and next to the file). three.js is MIT.
