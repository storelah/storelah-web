# Design system

Minimal, modern, rounded and soft. Three colours: white background, light grey surfaces, black ink. Inspiration: React Bits micro components (vendored under `src/components/reactbits/`).

## Tokens (`src/app/globals.css`, `@theme`)

| Token | Value | Use |
| --- | --- | --- |
| `--color-bg` | #ffffff | page and card background |
| `--color-surface` / `--color-surface-2` | #f6f6f7 / #ededef | grouped areas, secondary buttons, chips, hover |
| `--color-line` / `--color-line-strong` | #e5e5e8 / #d4d4d8 | borders, dividers, focus border |
| `--color-ink` / `-2` / `-3` | #0a0a0a / #52525b / #8b8b94 | text: primary, secondary, tertiary |
| `--color-ok` / `--color-warn` / `--color-bad` | green / amber / red | status only, always at 10% tint behind text |
| `--radius-sm/md/lg/xl/pill` | 10 / 14 / 20 / 28 / 999 px | inputs md, cards lg, app cards xl, buttons and chips pill |

Tailwind classes map directly: `bg-bg`, `bg-surface`, `text-ink-2`, `border-line`, `rounded-[var(--radius-lg)]`.

## Primitives (`src/components/ui/index.tsx`)

`Button` (primary black pill, secondary grey, ghost, danger; sizes sm/md/lg), `ButtonLink`, `Card` (`muted` for grey), `CardTitle` (with a right-aligned hint), `Chip` (neutral/ok/warn/bad/ink), `Eyebrow` (small uppercase label), `PageTitle`, `Empty`, `Stat`. Utilities in CSS: `surface`, `surface-muted`, `input`, `label`, `scrollbar-none`.

Rules: one accent (black, or the app's colour inside a coloured app; always through the `accent` tokens, never `bg-ink`); the page itself is never coloured; colour carries status only; every interactive element is a pill or rounded-md; no shadows: separate with a 1px `line` border or a `surface` fill; text sizes 11 / 12 / 14 / 16 / 24-30 px; motion is spring-based and short (motion/react).

## React Bits components used

| Component | Where | Props we set |
| --- | --- | --- |
| `PromptBar` | Frame 1 | white background, black ink, grey menu, radius 24, width measured from its container, `busy` while building, `onSend` |
| `JellyRadio` | Frame 1 example picker, Frame 3 view switcher | chipColor #f6f6f7, activeColor #0a0a0a, size sm |
| `ThoughtLine` | Frame 1 while building | `working`, `steps`, `label`, `doneLabel`, sparkle glyph |
| `LatticeLoader` | The status row of a capture card | `status` (working / done / error), `label` = current step, `doneLabel`, `errorLabel`, orbit pattern, 4 px cells, done and error colours from the `ok` and `bad` tokens |

Dependencies: `motion`, `@hugeicons/react`, `@hugeicons/core-free-icons`, `@paper-design/shaders-react` (mesh gradient), `vaul` (the Logs drawer). To add another React Bits component: download `https://reactbits.dev/r/<Name>-TS-TW.json`, write `files[0].content` to `src/components/reactbits/<Name>.tsx`, install its `dependencies`.

## The frames

1. **Build** (`/`): centred headline, example chips (JellyRadio), the white PromptBar, a ThoughtLine that walks through "Reading your request → Designing tables → Choosing components → Validating → Saving". On success it navigates to the apps grid with the new card highlighted.
2. **Apps** (`/apps`): a grid of app cards, each a small browser window previewing its first table. The capture dock floats here too; with no app selected, the decision model picks the app.
3. **Data** (`/apps/[slug]`): pill tabs switch four views, named for the person using the app: **Overview** (stats, charts, calendar), **My data** (tables and forms), **Recordings** (what was said or typed into this app, with playback) and **Structure** (how the app is put together; columns can be added or removed, but the intro line says there is usually nothing to change). The view is in the URL as `?view=overview|data|recordings|structure`.
4. **Logs**: a third tab in the header beside Build and Apps. It does not navigate; it raises a Vaul drawer (`src/components/LogsDrawer.tsx`) over the current page with everything said or typed across all apps, fetched on open with a skeleton while it loads. Each row shows its outcome as a small coloured mark (green tick saved, red cross not saved, amber alert needs confirming, grey dash discarded); the words are kept as the tooltip, for screen readers, and in the opened row. Rows open to an audio player. `/logs` remains as a full page.
5. **Settings** (header button): a menu with Profile (`/profile`) and Log out.

## The capture dock (`src/components/CaptureDock.tsx`)

One reusable component, used on the apps grid and inside every app. `appId` limits routing to that app; without it the entry is routed across all apps. 

| Moment | What the user sees |
| --- | --- |
| Idle | A large round microphone (88 px) with a slowly rotating multicolour ring, and an "Aa" button for typing |
| Tap | Nothing is recorded and the microphone is never opened. The button springs back and a "Hold to talk" hint appears |
| Pressed | The button grows steadily for 0.5 s (`ARM_MS`) to 1.45x. Reaching full size and starting to record are the same moment, so the growth itself teaches that it must be held |
| Recording | The page blurs under a WebGL mesh gradient (`MeshGradient` from `@paper-design/shaders-react`, loaded on its own chunk) that swells with the voice. The words appear large above the button, with "Release to save" |
| Released | The page returns at once. A card above the button shows what was heard and one status row (`LatticeLoader`) naming the current step, with a stopwatch |
| Filed | The lattice resolves into a tick and the row reads "Filed in App › Table". After about a second the card flies into the app and shrinks into it; the target pulses and the page data refreshes |
| Needs a check | The page dims and the editable fields open in a sheet above the button (Save / Discard). Saving continues to the tick and the flight |
| Not saved | The lattice resolves into a cross with the reason below; the card clears itself after a few seconds |

The flight target is any element with `data-bin-target="<app slug>"`: the app's card on the grid, the header inside an app. With no target on the page the card lifts away. Several captures can be in flight at once; each has its own card. `prefers-reduced-motion` turns the flight into a fade, stops the gradient moving and skips the growth (the 0.5 s hold still applies).

The live words come from the browser's Web Speech API (`src/lib/audio/live-transcript.ts`) and are a preview only; the saved entry is transcribed by Qwen3-ASR from the recorded audio. Where the browser has no speech API the overlay shows "Listening…".

## Colour palettes (`src/lib/themes.ts`)

An app can be given one of five colours (red, orange, green, blue, purple; stored as `apps.color`, where orange is the value `yellow`). **A palette changes components only. The page never changes:** background, cards, borders and body text stay white, grey and black in every app, so all apps share one canvas and only the components tell them apart.

| What takes the colour | Tokens | In a coloured app |
| --- | --- | --- |
| Primary buttons, switches, calendar chips, the ink chip | `accent`, `accent-hover`, `accent-ink` | the colour's strong tone |
| The track of the app's view tabs and the labels resting on it | `track`, `track-ink`, `track-ink-hover` | the same strong tone; the active pill stays white with black text |
| Chart series | passed to the chart as `colors` | the palette's six steps, leading with the accent |
| The app's window on the grid | inline `card.bar`, `card.border` | a light title bar and border; the preview inside is untinted |

Text on a coloured component is chosen by contrast, not by hand: `readableOn(fill)` returns white when white reaches 4.5:1 on the fill, otherwise the default dark ink. All five current tones are dark enough for white (5.4:1 to 7.1:1); a lighter tone added later would automatically get dark text.

In the default palette these tokens are simply black and grey (`accent` = ink, `track` = surface), so uncoloured apps look as they always did. `themeCss()` re-declares the six tokens on `<main>` from a `<style>` rendered by `src/app/apps/[slug]/page.tsx`; it is server-rendered, so there is no flash, and it goes away when the page is left. Because it is scoped to `<main>`, the header (Build / Apps / Logs, Settings) and anything portalled to `<body>`, such as the Logs drawer, always keep the default look: they belong to the product, not to the app being viewed.

`apps.themed` (default true) is the per-app switch, shown in the app's settings (palette button beside the title) as **Colour this app: Yes / No**. No makes the app look uncoloured; its colour then shows only on its card.

The recording backdrop keeps its own colours in every app.

## App header (`src/components/AppHeader.tsx`)

Back link, the app's name, a chevron that folds the description out below the title (lighter grey, `text-ink-3`, with padding; closed by default), and the palette button for the app's settings.

## Small screens

- A table inside an app drops its card frame below the `sm` breakpoint: the table spans the width and scrolls sideways by itself. Cells never wrap. The empty message sits outside the scrolling area so it stays centred.
- Grids that hold cards use `grid-cols-1` (which is `minmax(0, 1fr)`) and `*:min-w-0`, so a wide child scrolls inside its own box and can never widen the page.
- The view tabs span the width and share it equally (`Segmented stretch`).
- The Structure tables hide the Key and Options columns; the Logs table hides App and When (both are in the opened row).
- The Settings button shows only its icon.
- The header drops the Build tab and shows only Apps and Logs; the logo already leads to Build.
- The apps grid stays three across. The card's window is drawn in a unit (`--u`) that is 1px at the 304px design width and shrinks with the card, so it is the same drawing at any size. The colour dots are not a tap target on a phone; the colour is set from inside the app.
