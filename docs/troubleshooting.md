# Troubleshooting

Find the symptom, read the likely cause, try the fix. Quoted messages are the exact text the game shows. The causes are the likely ones judging from how the code behaves, and they have not been field-tested; suggestions marked *try* are common-sense steps that were not verified on the exhibition laptop. For the setup and the rehearsal checklist see [`exhibition-guide.md`](exhibition-guide.md).

## First, a quick diagnostic

The camera picture shows outlines around the eyes. **Green** means that eye's closure score is below the blink threshold, **red** means it has reached it. With a visitor's eyes wide open the outlines should stay green; during a real blink one or both should go red. The outline shows only the score rule. The detector can also count a blink from a fast jump in the score or from the eyelid gap (see *Fast-blink jump* and *Eyelid gap closed* in Admin Mode), and any one eye is enough, so a run can end without an outline turning red. Which colour you see, and when, tells you which of the blink problems below you have.

The "AI system" list on the game screen (and the Control Center's agent table) shows each agent's state. **Vision** shows "camera feed stalled" when the camera has stopped delivering frames.

## Camera and face model

| What you see | Likely cause | What to do |
|---|---|---|
| "Camera permission was denied. Allow camera access for this page in your browser, then try again." | The browser blocked or the visitor refused the camera | Click the camera or padlock icon in the address bar, set the camera to **Allow**, press **Try again**. Permission is remembered per address, so use the same address every time |
| "No camera was found. Connect a webcam and try again." | No webcam, wrong one selected, or it is disabled | Plug in or enable the webcam, check the operating system's camera privacy switch, press **Try again** |
| "The camera is busy. Close other apps that use it (Zoom, Teams, the Camera app) and try again." | Another program holds the camera | Close it, press **Try again** |
| "The camera could not be started. Check the connection and try again." | Any other camera failure | Reconnect the camera, reload the page, *try* another USB port |
| "The face-tracking model could not be loaded. Run "npm run setup" once with internet access, then reload." | `public/mediapipe/face_landmarker.task` or the `wasm` folder is missing | Run `npm run setup` with internet. If the built game is served (`npm run preview`), run `npm run build` **again** afterwards, because the build copies the files at that moment. If the download fails, open the link the script prints and save the file under that exact name in `public/mediapipe/`. A missing model does not give a "not found" page; the server answers with the game's own page, which is why you see the message above |

## Calibration

The calibration screen lists six checks (camera access, face detected, both eyes visible, distance and position, lighting, open-eye baseline). A check marked **fix** is the one to deal with. The hint under the list says what:

| Hint | Meaning | Fix |
|---|---|---|
| "No face detected. Look at the camera." | The face is not found | Sit in front of the camera, light the face, remove anything covering it |
| "Face the camera directly." | Head turned past the limit | Look straight at the screen |
| "Move closer to the camera." / "Move back from the camera." | The face is under 20% or over 65% of the picture's width | Adjust the distance or the camera angle |
| "Too dark. Turn on a light." / "Too bright. Reduce the glare behind you." | Brightness outside 45 to 215 (0 to 255 scale) | Light the face from the front, remove a window or lamp behind the visitor |
| "Hold still, eyes open." | Measuring the visitor's open-eye level | Look at the camera with relaxed open eyes for about 2.5 seconds. A blink or looking away restarts it |
| "Low frame rate, still measuring..." | The camera or computer is slow, so it is waiting for enough frames | Wait; close other programs; keep the window visible and plugged in |

If calibration will not finish for one particular visitor, *try* removing glasses or reducing reflections, and a lamp slightly above the screen. Settings that affect it (Admin Mode → Settings, "next calibration"): *Calibration margin*, *Highest calibrated threshold*, *Open-eye ceiling*.

## During a run

| What you see | Likely cause | What to do |
|---|---|---|
| The run ends when the visitor has not really blinked | The threshold is too low for this face, glare or glasses reflections on one eye, the camera looks up from below, heavy eyelids, or one of the sensitive rules (a one-frame closure, the fast-blink jump, the eyelid gap) reading a quick movement or squint as a blink. Any one eye is enough | Outlines turn red with eyes open? Calibrate again with eyes wide open, facing the camera. In Admin Mode → Settings raise *Calibration margin* (next calibration), or raise *Frames closed* or *Fast-blink jump*, or lower *Eyelid gap closed* (next run). Each makes real blinks harder to catch, so test with a real blink afterwards |
| A real blink does not end the run | Threshold too high, a blink too brief and shallow for all the rules, glasses glare hiding the eyelids, lighting | Does the outline stay green on a blink? Lower *Eye-closed score* (next calibration), *Fast-blink jump* or *Frames closed*, or raise *Eyelid gap closed*; improve the light; recalibrate. A wink counts, so one eye closing is enough |
| "Tracking lost. Look at the camera." and "Timer paused until your face is found again" | The face is missing, turned too far, or the camera stopped delivering frames. This is **not** a blink | The visitor looks at the camera again and the timer resumes. If it keeps happening, check the position and light |
| The run is cancelled: "Tracking was lost for too long, so that run did not count. Please try again." | Total time without a tracked face passed 5 seconds in the run | Ask the visitor to stay in front of the camera. The limit is Admin Mode → Settings → *Tracking-loss budget* (1 to 20 s) |
| Tracking is lost for no obvious reason | The page is hidden or fully covered (the camera loop pauses), the computer is overloaded, the camera is slow | Keep the game window visible and in front; close other programs; check Vision in the AI system list for "camera feed stalled" |
| The picture is choppy | The 3D picture is heavy for this laptop or it is on battery saving | *Try* plugging in, closing other programs, ticking *reduce effects*. Check the browser's hardware acceleration setting |
| The window is dark with "NO SIGNAL" | WebGL is not available in this browser | Turn on hardware acceleration in the browser, update the graphics driver, *try* another browser. The game still runs without the picture |
| "Some room files could not be loaded (...). The experiment still runs." on the countdown | The head scan or sound files did not load | Check that the folder `public/assets/dont-blink/` is complete and rebuild. The scares that use the head scan fall back to the Watcher's head |

## Sound

| What you see | Likely cause | What to do |
|---|---|---|
| No sound at all | Browsers block sound until the page gets a click or key press; volume at 0; the tab or the computer is muted; *Effect loudness* at 0 | Click on the page, check the on-screen volume slider, the operating system's volume and the tab's mute, and Admin Mode → *Volume* and *Effect loudness* |
| The volume slider will not go high enough | The *Volume ceiling* (default 0.8) | Raise it in Admin Mode → Settings |
| Too loud or too frightening | By design the game is loud | Lower *Volume*, *Volume ceiling*, *Effect loudness*; tick **Hold all scares (operator)** for the current run; visitors can tick *reduce effects* |

## Admin Mode, results and settings

| What you see | Likely cause | What to do |
|---|---|---|
| Forgot the PIN | The PIN is hashed and cannot be read back | On the same address, open the browser's developer console (F12, Console) and run `localStorage.removeItem('dont-blink.admin.pin'); localStorage.removeItem('dont-blink.admin.lockout')`. The PIN is the factory **1234** again; change it straight away |
| Locked out after wrong PINs | Three wrong tries lock for 30 s, doubling to a 5-minute maximum; the lockout survives a reload | Wait for the countdown |
| Admin Mode locked by itself | It locks after 5 idle minutes and on reload | Enter the PIN |
| Results are missing or the leaderboard is empty | A different address or port (for example 5173 instead of 4173), a different browser or profile, a private window, or cleared site data. In some private windows storage is refused and the game falls back to memory (the Performance line in the Control Center's agent table then says "memory only") | Go back to the address you used before. If the data is gone, **Import JSON...** the last export |
| New results are not appearing | **Testing mode** is on (orange "TEST MODE" badge) or a demo is running (badge "SIMULATED PARTICIPANT") | Untick *Testing mode* in Run control, or press **Stop the demo** |
| Two visitors share one leaderboard row | Names are matched ignoring case and extra spaces, so they count as one participant | Ask visitors to use distinct names |
| Settings are greyed out | A run is in progress | Wait for it to end, or cancel it |
| A setting will not save | The value is outside its allowed range or breaks a pair rule (for example DANGER must be later than UNEASY) | Read the message under the field; **Discard edits** to start over; **Reset all to factory...** as a last resort |
| The second-screen window does not open: "The browser blocked the new window. Allow pop-ups for this page, then try again." | Pop-up blocker | Allow pop-ups for this address and press **Ctrl + Alt + Shift + O** again |
| The second-screen window looks wrong or is slow | It copies the page's styles when it opens; the browser slows it if the main window is fully covered | Close and reopen it; keep the main window visible |
| Demo mode will not start: "Finish or cancel the current run first." | A run is in progress | Demo mode starts only from the start, name-entry or result screens |
| A visitor left the result or sign-up screen open | There is no idle timeout | Admin Mode → Run control → **Return to the start screen** |

## Installing and building (for the person with the code)

| What you see | Likely cause | What to do |
|---|---|---|
| `Cannot find module 'three'` (from `npm run typecheck` or `npm run build`) | A new dependency was added after you last installed | Run `npm install` after every `git pull` |
| `npm run setup` prints "Could not download the face model automatically (...)" | No internet, or a proxy or firewall in the way | Download the file from the link it prints and save it as `public/mediapipe/face_landmarker.task` |
| `MediaPipe is not installed yet. Run: npm install` | `node_modules` is missing | Run `npm install` |
| The game opens at a different address than last time, and results look gone | The usual port was busy, so Vite picked the next free one, which is a different address with its own stored data | Close the other program using the port, or run `npm run preview -- --port 4173 --strictPort`, which refuses to move to another port |
| A blank page | The app was opened as a file, or from a sub-folder | Serve it with `npm run dev` or `npm run preview` and open the address it prints (the model and runtime are requested from `/mediapipe/`) |
| Node version errors | Node older than 20 | Install Node.js 20 or newer |

When none of this helps, note the exact message, what the AI system list says for Vision, and the browser's console output (F12, Console), and start from the rehearsal checklist again.
