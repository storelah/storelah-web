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

Rules: one accent (black); colour carries status only; every interactive element is a pill or rounded-md; no shadows: separate with a 1px `line` border or a `surface` fill; text sizes 11 / 12 / 14 / 16 / 24-30 px; motion is spring-based and short (motion/react).

## React Bits components used

| Component | Where | Props we set |
| --- | --- | --- |
| `PromptBar` | Frame 1 | white background, black ink, grey menu, radius 24, width measured from its container, `busy` while building, `onSend` |
| `JellyRadio` | Frame 1 example picker, Frame 3 view switcher | chipColor #f6f6f7, activeColor #0a0a0a, size sm |
| `ThoughtLine` | Frame 1 while building, capture dock while capturing | `working`, `steps`, `label`, `doneLabel`, sparkle glyph |
| `VoicePill` | Frame 3 floating dock | `mode="toggle"`, `reactive="mic"` (waveform from the mic), black pill; `onStart` starts our WAV recorder, `onStop` sends unless cancelled |

Dependencies: `motion`, `@hugeicons/react`, `@hugeicons/core-free-icons`. To add another React Bits component: download `https://reactbits.dev/r/<Name>-TS-TW.json`, write `files[0].content` to `src/components/reactbits/<Name>.tsx`, install its `dependencies`.

## The three frames

1. **Build** (`/`): centred headline, example chips (JellyRadio), the white PromptBar, a ThoughtLine that walks through "Reading your request → Designing tables → Choosing components → Validating → Saving". On success it navigates to the apps grid with the new card highlighted.
2. **Apps** (`/apps`): a grid of app cards (name, description, table chips, counts). Cards spring in; the newest has a black border and a "New" chip. Clicking enters the app.
3. **Data** (`/apps/[slug]`): a JellyRadio switches Overview (stats, charts, calendar), Entries (form, table), Captures (log) and Schema (how it is stored). The capture dock floats centred at the bottom: a black VoicePill record button plus an "Aa" toggle for typing. It slides away when scrolling down and returns on scrolling up. Results appear at the top of the page as a card with the decision probabilities and, when confidence is low, editable fields with Save / Discard.
