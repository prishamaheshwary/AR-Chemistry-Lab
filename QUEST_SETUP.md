# Interactive chemistry on Meta Quest

This project runs in **Meta Quest Browser**. Open the page, then select **Enter lab** to enter passthrough mixed reality. Opening a browser window in
the headset alone does not enter immersive mode.

## Run the project

On the Windows PC, open PowerShell in the extracted project directory:

```powershell
cd "$HOME\Downloads\ar-chem-lab"
npm.cmd install
npm.cmd run quest
```

On macOS use `npm install` and `npm run quest` in the
project directory. Leave this terminal running. Presets require no Gemini key.
This command serves a fixed build over USB. Editing source files during a test
will leave the immersive session running. After editing, stop the server, rerun
the command and reload in Quest Browser. For a live desktop development server
use `npm run dev` instead. Its automatic refresh can end a WebXR session.

Custom text requests retain the existing `.env.local` Gemini configuration.

## Connect the headset securely

**Recommended for development: USB forwarding.** Install the Android SDK Platform
Tools from Google's official download or use Meta Quest Developer Hub's port
forwarding. Enable developer mode for your headset and authorize USB debugging
when you connect it to the PC. With `adb` available in your terminal:

```text
adb devices
adb reverse tcp:5173 tcp:5173
```

The device should say `device`, not `unauthorized`. Open
`http://localhost:5173` **in the headset's Meta Quest Browser** after forwarding.
Do not change this URL to HTTPS; Vite is serving HTTP. The browser treats its own
localhost as a secure development origin. With multiple connected headsets, use
`adb -s DEVICE_SERIAL reverse tcp:5173 tcp:5173` for each one. Repeat forwarding
after reconnecting/rebooting if needed. `adb reverse --remove tcp:5173` removes it.

Alternatively, serve the app over HTTPS with a certificate trusted by the headset.
A PC's plain `http://192.168...:5173` address can show the page but does not provide
the secure origin required for immersive WebXR. Same Wi-Fi alone is insufficient.
Do not disable browser security checks to work around this.

References:
- [Meta browser debugging and port forwarding](https://developers.meta.com/vr/documentation/web/browser-remote-debugging/)
- [Meta localhost development support](https://developers.meta.com/vr/documentation/web/port-vr-xr/)
- [Android platform tools](https://developer.android.com/tools/releases/platform-tools)

## Use the lab

1. Optionally choose a preset or generate a custom reaction on the opening page.
2. Select **Enter lab**, and allow the immersive-session request.
3. Look at the tabletop briefly. The bench starts 58 cm ahead and moves to a
   stable horizontal surface if detected. Look back up to use the stationary panel.
4. Select **Place lab here** to keep the preview, or aim the green dot at a new
   center and press the trigger or pinch. If there is no dot, raise your hand
   above the preview and aim down. The bench faces you automatically.
   Adjust height in 5 cm steps to override detection or turn the tray in 15°
   steps to align with a desk. **Move lab** starts again from your current view.
5. Point at the glass or bring your hand close until a green ring appears.
   When the panel says **In range**, hold a pinch, side grip or trigger. A blue
   ring and **Holding** indicate the beaker is attached. Lift your hand, then
   rotate your wrist. Each hand can hold one beaker.
6. For hand tracking, put both controllers down. Keep your thumb and index
   fingertip together until you want to release. If you see **No tracking**,
   bring your hands back into view or wake a controller. Brief occlusions freeze
   the glass. Longer losses release it. Open the hand before grabbing again.
7. Tilt toward another upright beaker. A green ring around the receiving rim
   shows alignment. The panel names the first ingredient received and confirms
   when both ingredients have arrived. Pours near the edge or slightly inside
   the opening are accepted. Missed pours and overflow lose contents;
   **Refill & reset** restores the experiment.
8. The reaction begins when both ingredients are present in a beaker. You can
   mix into any of the three vessels, including one held in your other hand.
9. Release to set down: beakers fall and settle upright on the tray. Drops away
   from the tray return to an available resting slot. This is forgiving tabletop
   behavior, not a general rigid-body physics engine.
10. Select **Custom reaction** to open the in-world keyboard. Point and
    trigger (or point and pinch) at the keys, then select **Prepare reaction**.
    This uses the same Gemini key as the desktop text box. Errors appear on the
    keyboard, and **Back to lab** cancels a pending request.
11. Use the panel to choose another preset, reset, move the lab, or exit. The
    normal Quest system exit also cleans up the interaction state.

If entry is denied, the opening page shows the error and lets you retry. If
hands are unavailable, use controllers: hand tracking and hit testing are
optional session features. If tracking is lost or the system menu opens, held
objects are released. The next tracked frame can resume normal interaction.

## What is implemented

- Three.js / XR Blocks rendering with a native WebXR session and passthrough.
- Independent six-degree-of-freedom grabbing with controllers or hand pinch, both close up and at a distance.
- Simple joint-dot hand visualization, generic controller visuals, selection
  rays, and optional controller vibration on grab/release.
- Grip offsets preserved under the lab's scale and rotation.
- Manual placement plus optional horizontal hit-test placement.
- Gravity-aligned clipped liquid, tilt-dependent flow, opening hit tests,
  ingredient transfer, overflow and spill feedback.
- In-world panel with three offline reactions and lab controls.
- Optional desktop camera preview. **Play reaction** on desktop and **Play animation**
  in Quest show the same two pours. Playback temporarily pauses grabbing.
  Select **Refill & reset** to stop the sequence and resume manual mixing.

## Scope and validation

Liquid levels, ingredient amounts, pouring and reaction timing are **qualitative
educational visuals**. They are not a fluid solver or a concentration-dependent
chemistry simulation. The liquid surface is approximate at large tilt. There is
no persistent spatial anchoring, room-mesh collision, or real-table occlusion.
The label `Refill & reset` restores illustrative amounts, not measured moles.
The presets include solutions and dry powder. For the appearance and motion
fields, examples and limitations, see [Reaction rendering](REACTION_SPEC.md).

Run `npm test` for grab, tracking loss, transfer, targeting, lifecycle and preset
validation, and `npm run build` for the production build. With the development server running,
open `/tests/quest-preview.html` for a desktop rendering fixture that runs both
pours through the same immersive pouring code; it is not a headset emulator. Hardware validation
still requires a Quest: confirm comfortable placement, left/right controllers,
two simultaneous grabs, hand pinch, missed pours, reset while holding, entering
and exiting twice, session denial, and loss/recovery of hand tracking.

Gemini runs through the local PC server. Set `GEMINI_API_KEY` in the outer
project's ignored `.env.local` file, then restart with `npm.cmd run quest`.
Use a single line without leading comment markers. The optional `GEMINI_MODEL`
setting overrides the model. The server accepts custom requests over localhost,
including USB forwarding. A static copy of dist alone supports offline features only.
Preset pairs (including typed names and formulas) and the fictional explosion
demo run locally. Other custom requests send the entered text to Google.
For a rejected request, the PC server logs the timestamp, status and reason code.
FREE_TIER_UNAVAILABLE means the Google project requires billing or a different
eligible project. Changing the key in the same project may leave this restriction in place.


## Quick hardware check

Start with **Blue precipitate**. Pour from the left beaker into the middle,
release it, then repeat with the right beaker. Check that the first pour
changes the level and the second produces a blue cloud that settles.
Try **Fizzing reaction** to check bubbles and **Play animation** for hands-free
playback. In **Custom reaction**, enter “explosion” for the offline fictional demo.

If immersive mode ends unexpectedly, record the preset, which hand or controller
was in use, and whether the flat page returned or the browser closed.
