# AURELIA — Open World Racing

AURELIA is a browser racing game with an open coastal island, a sunset sprint race, and touch controls for phones. It uses a custom WebGL2 renderer and has no 3D engine.

## Play

```bash
npm install
npm run dev
```

Open `http://localhost:3001` in a browser.

To make a production build:

```bash
npm run build
```

The output goes to `dist/`.

## Controls

- **Keyboard:** `W A S D` or arrow keys drive. `Space` drifts. `Shift` uses nitro. `R` resets the car. `C` changes the camera. `Esc` pauses. `M` mutes sound.
- **Touch:** the virtual joystick steers. Buttons control gas, brake, drift, and nitro.
- **Quality:** the title screen and the pause menu have a quality selector (Auto, Performance, Quality) and an optional FPS counter. The game saves these settings on the device.

## Modes

- **Sprint race:** a 3-second countdown, 3 AI rivals, 8 gates, and a results screen. The best time is saved in the browser.
- **Free roam:** explore the island and coast road with no timer.

## Graphics

The WebGL2 pipeline uses: procedural noise, normal mapping, roughness map, ambient occlusion, soft directional shadows, surface scattering, planar reflection, water caustics, Fresnel rim light, volumetric fog, emissive bloom, and ACES filmic tone mapping.

## Tech

- Vanilla JavaScript
- Vite
- WebGL2
- Web Audio
- Fonts: Saira Condensed and Manrope from Fontsource

## Browser support

The game needs WebGL2. Use a current browser with a hardware GPU for the best frame rate. Phones can lower the quality in the settings.
