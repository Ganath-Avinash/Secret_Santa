# Secret Santa, Sorted (first version)

> **This is the first version.** The finished app, with the draw, sign-in and live site, is [The_Secret_Santa](https://github.com/Ganath-Avinash/The_Secret_Santa).

Landing page for Secret Santa, Sorted, an app for private gift draws with quiet dropout repair. The hero is a pixel-art winter scene whose weather changes over time, and the headline collects snow as the weather turns. The story sections below it explain how the draw works, what privacy can and cannot be promised, and which AWS services are involved.

Stack: Vite, React 19, TypeScript, Tailwind 3, Vitest. The full plan and design decisions are in [docs/WINTER_LANDING_PLAN.md](docs/WINTER_LANDING_PLAN.md).

## Quick start

```sh
npm i
npm run dev      # local dev server
npm run build    # type-check and production build into dist/
npm test         # vitest run
```

Node 20.19 or newer is required; `.nvmrc` pins 22.

## Folder map

| Folder | Owns |
|---|---|
| `src/contracts/weather.ts` | Frozen types and the shared performance budget |
| `src/weather` | Provider, `useWeather`, presets, blending, auto-cycle director |
| `src/canvas` | Low-res canvas stage, layers, renderer, quality governor |
| `src/ui` | Primitives: Button, Chip, Card, StatusBanner, Disclosure and others |
| `src/sections/hero` | Navigation, headline, weather card shell |
| `src/sections/story` | How it works, privacy, rules, AWS stack, FAQ, closing |
| `src/controls` | Weather switcher, auto/hold toggle, pause button, announcements |
| `src/fx` | Headline snow caps, frost, parallax |
| `src/styles` | Design tokens and global CSS |
| `tests` | Vitest suites per area |

## Weather states

`clear`, `flurry`, `snowfall`, `blizzard`, `thundersnow`, `aurora`, `sunrise`.

The type `WeatherId`, the interfaces `WeatherParams` and `WeatherApi`, and the `PERF` constants live in `src/contracts/weather.ts`. That file is frozen: every area compiles against it, so change it only with approval. The director blends parameters continuously over about 4 seconds. Canvas code reads the current values with `getParams()` inside the animation loop, without React re-renders.

## Performance rules

- The canvas renders at low resolution (a 4 px pixel scale) and is scaled up with `image-rendering: pixelated`. Device pixel ratio is capped at 1.5.
- One `requestAnimationFrame` loop drives all layers.
- A governor lowers quality when frame time passes the thresholds in `PERF`, and it must never let the page drop below the floor of 25 fps.
- Drawing pauses when the tab is hidden or the canvas is offscreen. Particle pools are preallocated with a hard cap.

## Accessibility rules

- A visible pause control stops all animation, and `prefers-reduced-motion` is honored with a still frame and no auto cycle.
- All content stays readable with the canvas off.
- Text contrast is at least 4.5:1 in every weather state. Colour tokens flip at night and a scrim sits behind hero text.
- Weather changes never move focus and are announced politely.
- Lightning is a soft, low-contrast flash with a capped rate.

## Deploy

### Vercel

1. Import the repository in the Vercel dashboard.
2. Keep the detected Vite settings. `vercel.json` sets the build command, the `dist` output and the headers.
3. Deploy. Every pull request gets a preview URL.

### AWS Amplify Hosting

1. In the Amplify console, create a new app from this repository and branch.
2. Amplify picks up `amplify.yml`: `npm ci`, `npm run build`, artifacts from `dist`.
3. Set the Node version to 22 in the build image or build settings if the default is older.
4. Save and deploy. Enable pull request previews in the app settings if wanted.

Both hosts serve hashed files under `/assets/` with a one-year immutable cache and `index.html` without long caching.

## CI

`.github/workflows/ci.yml` runs on pull requests and pushes to `main`: install, `tsc -b`, `vitest run`, build.
