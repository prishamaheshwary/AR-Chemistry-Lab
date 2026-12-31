# AR Chemistry Lab

Place a virtual lab on a real tabletop, pick up two beakers, and tilt them to pour. When both reactants reach the same beaker, the lab animates the reaction and displays its equation. You can also play the animation in a desktop browser.

## Demo · Meta Quest 3

https://github.com/user-attachments/assets/64875f3a-ee62-4f43-8f43-712453bd57b9

In this 37-second demo, watch how tilting a beaker changes the pour. The final example shows iron displacing copper from copper(II) sulfate.

**Fe(s) + CuSO₄(aq) → FeSO₄(aq) + Cu(s)**

## Try it on desktop

With Node.js 22.12 or later installed, run these commands from the project folder.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Select **Blue precipitate** and click **Play reaction** to see a blue solid form. Try **Fizzing reaction** to compare the formation of a solid with the release of gas. The presets work without an API key.

## Try it on Meta Quest 3

Follow the [headset setup guide](QUEST_SETUP.md) to connect over USB and run `npm run quest`. Open the forwarded address in Meta Quest Browser, select **Enter lab**, then **Place lab here**. Pinch or hold a controller grip to pick up a beaker. Tilt it over another beaker and watch for the green ring around the receiving rim.

## How it works

- **Interaction** · WebXR tracks hands and controllers. The lab uses the tilt of each beaker and the position of its rim to decide where the liquid lands.
- **Rendering** · XR Blocks and Three.js draw the beakers, liquid, bubbles, and suspended particles.
- **Custom reactions** · The app checks for a built-in example first. For other prompts, a local server sends the request to Gemini and checks the response against the [reaction format](REACTION_SPEC.md) before rendering it.

To enable Gemini, copy `.env.example` to `.env.local`, set `GEMINI_API_KEY`, and restart the server. Keep the key private. Generated chemistry can be inaccurate. The animations illustrate qualitative changes and do not predict quantities or reaction rates.

## Development

Run `npm test` for the automated tests and `npm run build` for a production build.
