# Secret Santa, Sorted: Animated Winter Landing Page — Implementation Plan

Status: **draft, waiting for Luna's approval**. Nothing is built yet.
Style reference: the Winter Hacks site (pixel-art snow, light-blue sky, heavy navy pixel type, mono labels, snow-capped headline).

## 1. Decisions (from Luna)

| Question | Choice |
|---|---|
| Purpose | **Both, demo-first**: weather scene is the hero, the Secret Santa story sits below it |
| Stack | **Vite + React + TypeScript + Tailwind** (drops into the planned Amplify React app) |
| Weather behavior | **Auto cycle + manual switcher** |
| Visual scope | **Pixel-art + richer effects** (aurora, lightning, frost, parallax skyline) |

## 2. Concept (the one memorable thing)

**The headline wears the weather.** "Secret Santa, Sorted." is set in heavy navy type. Pixel snow settles on top of the letters like the Winter Hacks logo, and it *accumulates* with the weather: bare in clear, a thin cap in snowfall, buried in a blizzard, melting when the sun comes back. Everything else on the page stays quiet and disciplined so this one effect lands.

Story arc of the page (peak-end rule): arrive in calm snow → the weather turns (peak: blizzard / aurora) → learn what the app does → end on a clear, warm sunrise with the sign-up call to action.

## 3. Design direction (tokens preview, finalized in Phase 0)

**Color (day / clear)**
- `sky-top #A9D8F5`, `sky-bottom #E3F3FC` (gradient, as in the reference)
- `ink-navy #0F1B3D` (headline, body text)
- `snow #FFFFFF`
- `accent-blue #1D4ED8` (mono labels, live data)
- `go-green #0A7D33` (status banner / primary confirm)
- Night weathers (aurora, thundersnow) swap to `night-top #0B1330`, `night-bottom #1B2B5E`, aurora greens `#3DF5A0` and violets `#8B6CFF`. Text tokens flip to snow-white with a navy pixel outline so contrast holds.

**Type**
- Display: **Archivo**, weight 900, wide axis (`wdth 125`), tight tracking. Pixel snow is drawn on top, not by the font.
- Body: **Figtree** 400/600, line length under 70 characters.
- Labels: **IBM Plex Mono**, used only for real data (dates, counts, state names), sentence case where possible. No all-caps eyebrow above every heading.
- All three self-hosted with `@fontsource` (no external font requests).

**Layout:** left-aligned hero, headline left, a live "weather card" on the right (mirrors the Winter Hacks status card, shows current weather, time to next change, switcher). Below: single-column story sections with generous spacing. Cards only where content is a real set of items.

**Pixel rule:** everything on the canvas renders at 1/4 resolution and is scaled with `image-rendering: pixelated`. Particle sizes snap to 4px grid.

## 4. Weather states

| State | Mood | Effects |
|---|---|---|
| `clear` | Calm morning | Sun disc, few slow clouds, sparkle glints, snow caps melt |
| `flurry` | Light snow | ~120 tiny flakes, gentle drift |
| `snowfall` | Default | ~350 flakes, 3 depth layers, pixel snowflake sprites, cap grows |
| `blizzard` | Peak | ~1200 flakes, strong wind, horizontal streaks, reduced visibility, headline buried |
| `thundersnow` | Drama | Dark sky, heavy snow, rare soft lightning flash (photosensitivity-safe) |
| `aurora` | Night magic | Starfield, pixel aurora ribbons, slow sparse snow |
| `sunrise` | Ending | Pink-gold gradient, sun rising, snow thinning, used as the finale |

**Auto cycle:** a director picks the next state from weighted transitions (clear → flurry → snowfall → blizzard → thundersnow/aurora → sunrise → clear). Each holds 25–40 s with a 4 s blend (colors, particle counts and wind all interpolate, never snap). **Manual switcher:** picking a state pauses auto mode for 60 s, then resumes unless the user pressed "Hold weather".

## 5. Architecture and shared contracts

Stack: Vite, React 18, TypeScript (strict), Tailwind v3 with CSS variables, Vitest + Testing Library, Playwright for visual and a11y checks. One `requestAnimationFrame` loop for all canvas layers.

```
src/
  main.tsx, App.tsx                 [P0]
  styles/tokens.css, index.css      [P0]
  contracts/weather.ts              [P0] types only, frozen after P0
  weather/                          [P1] state, director, presets, theme vars
  canvas/                           [P2] renderers and layers
  ui/                               [P3] primitives
  sections/hero/                    [P4] nav + hero + weather card shell
  sections/story/                   [P5] content sections
  controls/                         [P6] switcher, pause, HUD
  fx/                               [P7] headline snow caps, frost, parallax
  a11y/                             [P8]
tests/                              [P8]
```

**Frozen contract (`src/contracts/weather.ts`, created in P0):**

```ts
export type WeatherId =
  'clear' | 'flurry' | 'snowfall' | 'blizzard' | 'thundersnow' | 'aurora' | 'sunrise';

export interface WeatherParams {          // blended continuously
  id: WeatherId;
  snowDensity: number;   // 0..1
  wind: number;          // -1..1
  visibility: number;    // 0..1
  skyTop: string; skyBottom: string;
  night: number;         // 0 day .. 1 night
  aurora: number;        // 0..1
  lightning: number;     // 0..1 chance scale
  sun: number;           // 0..1
  capHeight: number;     // 0..1 headline snow accumulation
}
export interface WeatherApi {
  current: WeatherParams;
  target: WeatherId;
  auto: boolean;
  paused: boolean;          // user pause (animation off)
  secondsToNext: number;
  setWeather(id: WeatherId): void;
  setAuto(on: boolean): void;
  setPaused(p: boolean): void;
}
// Exposed by P1 as: <WeatherProvider>, useWeather(): WeatherApi
// Consumed by P2 renderers as: getParams(): WeatherParams (read inside rAF, no React re-render)
```

P0 also adds **stub implementations** of every exported symbol (a provider returning static `snowfall`, empty renderers, placeholder sections), so every later phase compiles and runs alone from day one.

## 6. Phases and file ownership

Rule: a phase only edits files in its own folder. Anything outside needs a message to Luna/coordinator first. Shared contract files are frozen after P0.

### Phase 0: Foundation (me, right after approval)
Owns: repo scaffold, `src/styles/**`, `src/contracts/**`, `src/App.tsx`, `src/main.tsx`, config files, stubs for all folders.
- Vite + React + TS + Tailwind, fonts, design tokens as CSS variables mirrored in `tailwind.config`
- Page skeleton: skip link, header, hero region, six section placeholders, footer, landmarks
- Static sky gradient and a static pixel-snow background so the base page already looks right
- Frozen weather contract and stubs
- Done when: `npm run dev` and `npm run build` pass, page matches the reference style at rest, ESLint clean
- **Then I stop and wait for your GitHub link.**

### Phase 1: Weather state and director
Owns: `src/weather/**`
- `WeatherProvider`, `useWeather`, presets for 7 states, blending (lerp numbers and colors), weighted auto cycle, 60 s manual override, `getParams()` for canvas
- Writes CSS variables on `:root` (`--sky-top`, `--sky-bottom`, `--ink`, `--night`) so the DOM re-themes with the weather
- Respects `prefers-reduced-motion` (auto cycle off, single static state)
- Tests: transition table, blend math, override timer (fake timers)

### Phase 2: Canvas renderers
Owns: `src/canvas/**`
- `CanvasStage` (one low-res canvas, DPR capped, resize observer, pause when tab hidden or offscreen)
- Layers: sky, sun and clouds, stars, aurora ribbons, 3-depth snow with pixel snowflake sprites, blizzard streaks, lightning, ground and parallax pixel skyline
- Particle pools (no allocation per frame), hard particle cap, auto quality step-down if frame time exceeds 20 ms
- Reduced motion: renders one still frame per state
- Tests: pool logic and quality governor; visual check by screenshot per state

### Phase 3: UI primitives
Owns: `src/ui/**`
- Button (primary, secondary), Chip (mono data pill), StatusBanner, Card, Disclosure, SectionHeading, VisuallyHidden, focus ring
- Every state designed: default, hover, focus-visible (2 px, 3:1), active, disabled, loading
- Tokens only, no raw hex. Touch targets at least 44 px

### Phase 4: Hero and navigation
Owns: `src/sections/hero/**`
- Nav with anchors, mono chips ("Draw on 20 Dec", "Groups of 4 to 30"), headline element with a slot for the P7 snow-cap effect, subcopy, primary and secondary calls to action, the right-hand live weather card shell (P6 fills the controls)
- Copy follows the app's real promise: private draw, quiet dropout repair

### Phase 5: Story sections
Owns: `src/sections/story/**`
- How it works (a real 4-step sequence, so numbering is justified), Privacy ("what we can and cannot promise", honest limits from the design doc), Draw rules and quiet dropout repair (small interactive demo with fake data), AWS services and what each does, FAQ, closing sunrise call to action and footer
- Content from `Secret-Santa-Sorted-Design.md` and the product spec in the project files

### Phase 6: Weather controls (after P1 and P3)
Owns: `src/controls/**`
- Switcher (radio group with arrow-key support), Auto/Hold toggle, next-change countdown, pause animation button, polite live-region announcement of weather changes

### Phase 7: Visual effects (after P1, P2)
Owns: `src/fx/**`
- Headline snow caps drawn on canvas over the headline's letter edges, growing with `capHeight`; frost that creeps in at the hero edges in blizzard and clears on mouse wipe; subtle parallax on pointer or gyro; section-scroll hooks

### Phase 8: Accessibility, performance and QA (after all merge)
Owns: `src/a11y/**`, `tests/**`
- Full audit: axe, keyboard walk, screen reader pass, contrast in **every** weather state, 200% zoom and 320 px reflow, reduced motion, lightning safety (no more than 3 flashes a second, low-luminance change), pause control (WCAG 2.2.2), target sizes
- Performance budget: 60 fps desktop, 30 fps mid phone, Lighthouse performance at least 90, JS under 180 KB gzip
- Fixes go through the owning phase's files only via small PRs

### Phase 9: Deploy
Owns: `amplify.yml`, `.github/workflows/**`
- Amplify Hosting build config, preview deploys per PR, social image

### Run order
- **Wave A (parallel):** P1, P2, P3, P4, P5. Disjoint folders, compile against P0 stubs.
- **Wave B (parallel):** P6, P7.
- **Wave C:** P8, then P9.

## 7. Accessibility and interaction rules (apply to every phase)
- Motion is decorative: all content readable with canvas off. A visible **Pause animation** control and `prefers-reduced-motion` support are mandatory.
- Auto weather changes never move focus and are announced politely, only when the user hasn't paused.
- Text contrast at least 4.5:1 in every weather state (tokens flip at night, plus a soft scrim behind the hero text).
- Keyboard: logical order, skip link, switcher is one tab stop with arrow keys.
- Feedback under 100 ms for direct actions, animations under 300 ms for UI, weather blends 4 s.
- Entrances: one orchestrated hero reveal on load. No fade-up on every section.

## 8. Risks and mitigations
- **Canvas cost on phones** → low-res buffer, particle caps, quality governor, offscreen pause.
- **Merge conflicts between agents** → folder ownership, frozen contract, stubs in P0.
- **Headline snow caps drifting out of sync with font loading** → measure after `document.fonts.ready`, re-measure on resize.
- **Photosensitivity** → lightning is a soft, low-contrast flash, capped rate, off in reduced motion.
- **Fonts and 21st.dev** → 21st.dev component search is not reachable from this session, so I use its patterns as inspiration only and build primitives by hand in P3.

## 9. What I will do after you approve
Build **Phase 0 only**, show you a screenshot of the base page, then wait for your GitHub link before any Wave A work.
