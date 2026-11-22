# Admin Mode and the second-screen console (Phase 9)

Admin Mode is the operator's toolbox: results, settings, PIN, testing mode, and a way to cancel a run. The second-screen console puts the AI Control Center and Admin Mode in their own window, so the visitors' screen is never taken over.

## How to open them

| What | How |
|---|---|
| Admin Mode | `#/admin` in the address bar, the "Admin Mode" link in the AI Control Center, or the "admin" button in the dev bar (development only) |
| AI Control Center | `#/control` |
| Second-screen console | **Ctrl + Alt + Shift + O** from any screen (no button is visible to visitors), or "Open on a second screen" in Admin Mode or the Control Center |

The factory PIN is **1234**. Admin Mode shows a red warning until it is changed. Change it before the exhibition.

## What Admin Mode does

**Run control.** Shows what the game is doing. *Testing mode* plays runs normally but does not save them, rank them or show them on the leaderboard; the result screen says "Test run: this result was not saved" and an orange "TEST MODE" badge shows on every screen. Testing mode is never remembered: reloading the page turns it off, so a forgotten switch cannot drop a day of results for long. *Demo mode* (its own panel, see `docs/demo-mode.md`) plays a whole run with a simulated participant, also never saved. A cancel button ends the run in progress with no score (it asks first); if a demo is running, cancelling also stops the demo. On the sign-up, calibration, countdown and result screens it returns to the start screen with a clean slate.

**Results.** A table of every stored attempt with search, sorting, export, import and deletion.
- Search words are combined with AND. A word matches the name, the date (`2026-11-21`), or part of the session id. `>30` and `<10` keep attempts that lasted more than 30 s or less than 10 s.
- *Export CSV* opens in Excel (UTF-8 with a byte-order mark, so names with accents survive). Text that starts with `=`, `+`, `-` or `@` gets a leading apostrophe so a spreadsheet never runs it as a formula. *Export JSON* is the backup format.
- *Import JSON* reads a backup, shows how many rows are usable and how many are not (and why), and only adds them after you confirm. A result whose session id is already stored is left alone, so importing the same file twice changes nothing. Unknown fields are dropped.
- *delete* removes one attempt (for example an offensive name) after a confirmation. *Delete all results* needs the word DELETE typed. Export a backup first.
- Only the four stored fields ever appear in any file: session id, name, survival time, timestamp. There are no images (CLAUDE.md rule 4).

**Settings.** Every adjustable value with its allowed range, the factory value, and when it starts to matter ("applies now", "from the next run", "from the next calibration"): blink detection and calibration, tracking, sound and effects, difficulty levels, Game Director timing, orchestration and climax timing. Values are checked before they are applied (range, whole numbers, and pairs such as "DANGER must be later than UNEASY"); nothing is applied unless everything is valid. Only values that differ from the factory are saved, in this browser. *Reset all to factory* restores everything.
- **Settings are locked while a run is in progress**, so a run never changes its rules half way.
- **The flash rate can be lowered, never raised above 3 per second** (CLAUDE.md rule 6). The cap is enforced in three places: the settings form, the settings store, and the flash limiter itself, so even a hand-edited saved file cannot exceed it.
- Volume has its own ceiling; the visitors' slider cannot go above it.

**PIN.** 4 to 8 digits, stored salted and hashed in this browser.

## The PIN gate: what it is and what it is not

It is a door for visitors at a stand. Three wrong tries lock it for 30 s, doubling with each further wrong try up to 5 minutes. The lockout survives a page reload. The screen locks itself after 5 idle minutes, and reloading the page locks it.

It is **not** security against someone who controls this browser: anyone with developer tools can clear the browser's site data (which also resets the PIN to the factory PIN). If you forget the PIN, open the browser console on the page and run `localStorage.removeItem('dont-blink.admin.pin'); localStorage.removeItem('dont-blink.admin.lockout')`. The app is local-only and stores names and times only, so this is a deliberate trade-off; do not put anything more sensitive behind it.

## How the settings reach the agents

The agents read one shared settings object while they run. Admin Mode changes it **in place**, so every agent that holds a reference sees the new value at once. Three cases needed extra work, all covered by tests:

- The Orchestrator copied the tracking-loss budget when it was built. It now reads the live value.
- The Horror Agent's flash limiter copied the flash rate. The agent now re-reads it before every flash.
- The difficulty boundaries are written into the Knowledge Agent's rules when they are built. Admin Mode calls `reloadRules()` after a change; the agent refuses while a run is in progress (which the settings lock already prevents).

Saved settings are applied at start-up **before any agent is built**, so values an agent copies at construction also take effect after a reload.

## The second-screen console

The console is drawn into a separate browser window by the **same page** (a React portal). There is still exactly one copy of the game; the window shows the live run, it does not run another. Consequences:

- Keep the main window open and visible. If you close or reload it, the second screen closes.
- The main window must not be completely covered by the console window: browsers throttle a window that is fully hidden, which would slow the timer display and the Director's ticks. Put the console on the other monitor.
- The browser must allow pop-ups for the page. If it blocks the window, Admin Mode says so.
- The window has two tabs: AI Control Center and Admin Mode (behind the same PIN).
- The Live run preview in the console shows the camera feed and the scene state. The full-screen effects (darkness, flashes, the scares that fill the screen) are drawn only over the player's own window, so they do not cover the console.
- **The camera stays with the player's screen.** The camera element lives in the main window, and the console deliberately does not claim it. A check in a real browser opens the console in the middle of a run and verifies the camera element is still in the player's page afterwards (and, after the Phase 8.6 merge, that the camera panel still holds it).

## Operator cancel and the run record

`Orchestrator.adminReset()` ends a run in progress with the termination cause `admin_reset` (previously reserved, now used). It never touches the blink path: a blink still ends a run in the same call stack, and the Performance Agent still saves only runs that ended with cause `blink`. In testing mode the run report says `counts: false`.

## Tests

`tests/adminPin.test.ts` (15), `tests/adminExport.test.ts` (20), `tests/adminSettings.test.ts` (18), `tests/adminPlumbing.test.ts` (23): 76 tests in all. They cover the hand-written SHA-256 (against the NIST vectors and Node's own implementation), the lockout schedule and reload persistence, auto-lock, PIN change, CSV formula defusing, import validation row by row, search and sort, settings validation and in-place application, saved-settings loading with damaged and out-of-range files, the hard flash cap, the Horror Agent following a lowered limit, operator cancel in every phase, the live loss budget, difficulty reload, testing mode, result delete and import, and IndexedDB deletion.

Mutation checks done by hand (each makes at least one test fail): ignoring the lockout, not defusing CSV formulas, accepting duplicate ids in an import, removing the flash cap, reporting a cancel as a tracking void, allowing settings changes during a run, saving test runs, allowing a rules reload during a run, a loss budget that is not live, replacing settings objects instead of editing them in place, import overwriting stored results, and storing the PIN in clear text.

A headless-browser script (not part of `npm test`) drove the real pages: PIN lockout, seeding results, search, sorting, CSV and JSON export contents, delete, import (bad file, duplicates), delete-all confirmation, settings save/reload/validation, PIN change, testing mode with a real run, operator cancel, and the second-screen window (styles, live run, PIN entry inside the window, cancelling from it, closing, the keyboard shortcut, camera element placement): 53 checks, all passed, no console errors.

## Honest limits

- **Not tried on a real second monitor.** The headless browser opens the window and proves it renders and works; it cannot show how Windows places it. Drag the window to the second monitor yourself; Chrome usually remembers the position.
- The exhibition display, the real camera and the real speakers were not part of these checks.
- The console copies the page's style sheets when it opens. If you change CSS while developing, close and reopen the console.
- The console window's timer display follows the main window's animation frames. If the main window is fully hidden it will lag (see above).
- Hand-edited settings files are validated, but the validation only knows the ranges listed in `src/admin/settingsSpec.ts`; adding a new setting means adding it there.
- Importing a backup is JSON only. There is no CSV import.
- The PIN gate is a door, not a vault (see above).
