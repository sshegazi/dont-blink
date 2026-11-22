# Exhibition guide

For whoever runs the stand: setting the laptop up, what a visitor goes through, what the operator can do, and how to close the day. Button names are the ones on screen. Things that have not yet been tried on the real laptop are marked **not yet checked**; do the dress rehearsal in section 3 to close those gaps. If something goes wrong, see [`troubleshooting.md`](troubleshooting.md).

## 1. What you need

- One laptop with a **webcam**, a **16:9 landscape** screen (best layout; others were not designed for) and **speakers** (the experience relies on sound).
- Node.js 20 or newer, and this project's folder with `npm install` already run.
- **Internet once**, before the day, so the face-tracking model can be downloaded. After that the game needs no internet.
- A browser with camera access. Only Chromium (the engine behind Chrome and Edge) was used for the browser checks (**not yet checked** on the exhibition's browser).
- A second monitor or screen for the operator is optional but useful (**not yet checked** on a real second screen).

## 2. Set-up, once, with internet

Open PowerShell in the project folder:

```powershell
npm install
npm run setup
```

`npm run setup` copies the MediaPipe runtime and downloads the face model into `public/mediapipe/`. Check that `public/mediapipe/face_landmarker.task` exists and is larger than 1 MB (the setup script treats anything smaller as missing). If the download fails, the script prints a link: open it in a browser and save the file under exactly that name and folder.

Then build the game:

```powershell
npm run build
```

Use the **built** game at the exhibition, not `npm run dev`. The development version shows two extra buttons ("Skip camera" on the calibration screen and "Simulate blink" during a run) that must not be in front of visitors. The built version does not contain them (the production bundle was searched for both texts).

## 3. Dress rehearsal (do this before the day)

The last check with a real camera was in an early phase, so go through this whole list on the exhibition laptop, in the room if you can.

- [ ] `npm run preview` starts and prints an address (normally `http://localhost:4173/`). Open it in the browser.
- [ ] The browser asks for the camera and, after **Allow**, the calibration screen shows your face.
- [ ] Calibration finishes ("Camera ready.") with you sitting where visitors will sit, in the room's light.
- [ ] A real **blink** ends a run straight away, and the elimination screen shows your time. A **wink** ends it too, because either eye counts.
- [ ] Staying still with your eyes open, glancing down and back up, and a slow squint do **not** end a run. The blink rule was made more sensitive after the last real-face test, so this is the check most likely to show a problem. If a run ends wrongly, see "The run ends when the visitor has not really blinked" in [`troubleshooting.md`](troubleshooting.md).
- [ ] Turning your head away or leaving the frame **pauses** the timer ("Tracking lost. Look at the camera.") and does not end the run. Coming back resumes it.
- [ ] Sound plays from the speakers at a level you are happy with at the chair. Click once on the page first so the browser allows sound.
- [ ] The corridor picture is smooth on this laptop. If the window stays dark with "NO SIGNAL", WebGL is not available in this browser.
- [ ] The **full screen** button (bottom options bar) fills the display.
- [ ] The second-screen window opens with **Ctrl + Alt + Shift + O**, can be moved to the operator's screen, and shows the AI Control Center and Admin Mode. If the browser blocks it, allow pop-ups for the page.
- [ ] You can export results (section 6) and delete the rehearsal results.
- [ ] You know where **Hold all scares** and **Cancel the run in progress** are (section 5).
- [ ] The **PIN has been changed** from the factory 1234 (Admin Mode shows a red warning until you do).

During the rehearsal use **Testing mode** (Admin Mode, Run control): runs are played but not saved, not ranked and not on the leaderboard, and an orange "TEST MODE" badge shows on every screen. It switches itself off when the page reloads. Before the doors open, make sure the badge is gone.

## 4. Opening the stand

1. Plug the laptop in and turn off sleep and screen saver in the operating system.
2. Close every other program that uses the camera (Zoom, Teams, the Camera app). The game says "The camera is busy" if one is still open.
3. In PowerShell, in the project folder, run `npm run preview` and leave that window open.
4. Open the address it prints in the browser. **Always use the same address**: results and settings are stored per address (the same port, too). `localhost:4173` and `localhost:5173` do not share results.
5. Click once on the page so sound is allowed, check the volume, press **full screen**.
6. Open `#/admin` (or the second-screen window), enter the PIN, and check: *Testing mode* is off, and the settings you want (volume ceiling, flashes per second) are right. Press **Lock now** when finished.
7. Put a notice in front of the chair (suggested wording below).
8. Position the chair: the visitor's face lit from the front, no bright window or lamp behind them, and at a distance where the face is between 20% and 65% of the picture's width (calibration says "Move closer to the camera" or "Move back from the camera" otherwise).

Suggested notice for the stand (adjust to the exhibition's rules):

> **DON'T BLINK** contains sudden loud sounds, darkness, flashing lights and frightening images. Please do not play if you are sensitive to flashing light or easily startled. A webcam watches your eyes on this laptop only: no video or pictures are saved or sent anywhere. Only your name, time and date are kept on this laptop. You can end the game at any time by blinking.

## 5. What a visitor goes through, and what you can do

**The visitor's path:** *Start* → type a name (up to 24 characters) → *Enable camera* and allow it → calibration (a checklist: camera, face, both eyes, distance, lighting, then "hold still, eyes open" for about 2.5 seconds; it restarts if they blink or look away, and it says what to fix) → *Start countdown* → 3, 2, 1, BEGIN EXPERIMENT → the run ("Keep your eyes open.") → "YOU BLINKED." for about 4 seconds → the result (rank, personal best, leaderboard) → *Next participant*.

**How the visitor can stop:** the first confirmed blink ends the run, so blinking is also the way out. Looking away or leaving the frame pauses the run, and it is cancelled with no score after 5 seconds of total loss.

**Operator controls** (second-screen window, or `#/control` and `#/admin` in the main window):

| Need | Do this |
|---|---|
| Calm a run down for a nervous visitor | In the AI Control Center's Orchestrator panel tick **Hold all scares (operator)**. The run, the timer and blink detection carry on; no new horror event starts. Untick to release |
| Stop a run now | Admin Mode → Run control → **Cancel the run in progress** → **Yes, cancel it**. The visitor gets no score |
| Visitor walked away from a screen | Admin Mode → Run control → **Return to the start screen** (there is no automatic timeout) |
| Lower the volume or the effects | Admin Mode → Settings: *Volume*, *Volume ceiling*, *Effect loudness*, *Flashes per second* (can be lowered to 0, never raised above 3). Press **Save and apply**. Visitors also have a *reduce effects* box and a volume slider on screen |
| Settings are greyed out | A run is in progress; settings are locked until it ends |
| Try things without recording | Turn on **Testing mode** (and turn it off after) |

**Empty chair?** Admin Mode → **Demo mode** → choose a participant type → **Start a simulated participant**. The game plays whole runs by itself through the real blink detector with no camera. A badge reads "SIMULATED PARTICIPANT: demo, results are not saved", and nothing is stored. Tick **Keep going** for an unattended screen; press **Stop the demo** to hand the screen back. Demo mode does not test the camera or MediaPipe, so it does not replace the rehearsal. Details in [`demo-mode.md`](demo-mode.md).

## 6. Closing the day

1. Admin Mode → results: press **Export CSV** and **Export JSON**. The files are named `dont-blink-results-<date>.csv` and `.json`. Copy them somewhere safe.
2. The files contain visitors' **names**: keep them private. The repository ignores these file names so they are not committed by accident.
3. Do not press **Delete all results...** until the export is safely copied. Deleting asks for confirmation and cannot be undone.
4. Click **Lock now**, close the browser, and stop the server with Ctrl + C in the PowerShell window.

If a day's results ever need to come back, **Import JSON...** reads an exported file and shows a preview first. It validates every row and does not overwrite existing results.

## 7. Settings worth knowing

Factory values; Admin Mode shows each allowed range and when a change applies.

| Setting | Factory | Note |
|---|---|---|
| Blink rule | Either eye (winks count): 2 closed frames, or 1 when unmistakable; fast partial blinks and the eyelid gap also count | Applies from the next run |
| Tracking-loss budget | 5 s in total per run | Beyond it the run is voided with no score |
| Face-missing grace | 0.4 s | Shorter gaps are treated as a glitch |
| Frozen-camera limit | 1.5 s | A silent camera counts as tracking lost |
| Threat levels start at | UNEASY 6 s, DANGER 16 s, CRITICAL 35 s | Of survival time (exhibition pacing) |
| A jumpscare at least every | 11 s once past CALM | *Pacing* in Admin Mode |
| One Director decision every | 3 s | First after 2 s; no horror event in the first 2 s of a run (*Quiet start*) |
| Volume | 0.5, ceiling 0.8 | |
| Flashes per second | 3 (maximum) | Lower only |
| PIN | 1234 | Change it |
