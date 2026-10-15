# Design system

Minimal, modern, rounded and soft. Three colours: white background, light grey surfaces, black ink. Inspiration: React Bits micro components (vendored under `src/components/reactbits/`).

## Tokens (`src/app/globals.css`, `@theme`)

| Token | Value | Use |
| --- | --- | --- |
| `--color-bg` | #ffffff | page and card background |
| `--color-surface` / `--color-surface-2` | #f6f6f7 / #ededef | grouped areas, secondary buttons, filter chips, hover |
| `--color-line` / `--color-line-strong` | #e5e5e8 / #d4d4d8 | borders, dividers, focus border |
| `--color-ink` / `-2` / `-3` | #0a0a0a / #52525b / #8b8b94 | text: primary, secondary, tertiary |
| `--color-ok` / `--color-warn` / `--color-bad` | green / amber / red | status only; on a badge (`Chip`) as coloured text on an outline (page background, 1px `line` border), never a tinted fill |
| `--radius-sm/md/lg/xl/pill` | 10 / 14 / 20 / 28 / 999 px | inputs md, cards lg, app cards xl, buttons and chips pill |

Tailwind classes map directly: `bg-bg`, `bg-surface`, `text-ink-2`, `border-line`, `rounded-[var(--radius-lg)]`.

## Primitives (`src/components/ui/index.tsx`)

`Button` (primary black pill, secondary grey, ghost, danger; sizes sm/md/lg), `ButtonLink`, `Card` (`muted` for grey), `CardTitle` (with a right-aligned hint), `Chip` (neutral/ok/warn/bad/ink; sizes xs/sm/md; outlined on the page background with coloured text, no tinted fill), `Eyebrow` (small uppercase label), `PageTitle`, `Empty`, `Stat`, `Disclosure` (a grey label with a chevron that folds content out below it, closed by default: "What will be saved", "View stored data"). Utilities in CSS: `surface`, `surface-muted`, `input`, `label`, `scrollbar-none`.

Rules: one accent (black, or the app's colour inside a coloured app; always through the `accent` tokens, never `bg-ink`); the page itself is never coloured; colour carries status only; every interactive element is a pill or rounded-md; no shadows: separate with a 1px `line` border or a `surface` fill; text sizes 11 / 12 / 14 / 16 / 24-30 px; motion is spring-based and short (motion/react).

## React Bits components used

| Component | Where | Props we set |
| --- | --- | --- |
| `PromptBar` | Frame 1 | white background, black ink, grey menu, radius 24, width measured from its container, `busy` while building, `onSend` |
| `JellyRadio` | Frame 1 example picker, Frame 3 view switcher | chipColor #f6f6f7, activeColor #0a0a0a, size sm |
| `ThoughtLine` | Frame 1 while building | `working`, `steps`, `label`, `doneLabel`, sparkle glyph |
| `LatticeLoader` | The status row of a capture card | `status` (working / done / error), `label` = current step, `doneLabel`, `errorLabel`, orbit pattern, 4 px cells, done and error colours from the `ok` and `bad` tokens |

Dependencies: `motion`, `@hugeicons/react`, `@hugeicons/core-free-icons`, `vaul` (the Logs drawer). To add another React Bits component: download `https://reactbits.dev/r/<Name>-TS-TW.json`, write `files[0].content` to `src/components/reactbits/<Name>.tsx`, install its `dependencies`.

## The frames

1. **Build** (`/build`): templates come first. The particle headline "What's your new app like?", the prompt bar and, at the page's full width, "Pick a template" with "Browse all templates ›": Storelah's own templates (the 12 starters, then the specific ones) as the very same `TemplateCard`s as `/templates` (a preview drawn from each template's own spec, then avatar, name, author and stats), in the same grid. Until a card is picked the bar is inactive (grey fill, "Pick a template to start", nothing can be typed, send greyed). Pressing a card opens its preview (`TemplatePreviewSheet`, at `/build?preview=<slug>`, so back closes it): the same overview as `/templates/[slug]` (`TemplateOverview`) in a Vaul bottom sheet on a phone (at most 92dvh, the middle scrolls) and a right-hand panel as wide as the page from `sm` up, with **Use this template** (primary) and **Customise** (secondary) pinned at its foot. A picked card has a quiet blue `data` ring. A template page's "Customise template" opens `/build?template=<slug>` with it picked; "Use template" still makes the app in one click. Past conversations live on `/chats`, not on the Build page. With a template picked and before choosing how to go on, the prompt bar is gone (no text box, no model picker, no helper copy): in its place, aligned left, the template (its app tile, "Template", its name, a ghost **Preview** and ✕ to un-pick, back to the inactive bar and the cards) and two buttons, **Create app** (primary) and **Customise** (secondary). **Create app** uses it as it is (the adopt request): the page shows "Building your app", then goes straight into the new app. **Customise** brings the prompt bar back with the template as a chip (glyph, name, ✕), the text box focused, the model picker and the blue (`data`) send arrow; **sending words** starts a conversation based on the template (`BuildPrompt.tsx`, `BuildChat.tsx`, AI SDK `useChat`): the headline re-forms as "Creating your new app" (then "Your new app is ready"), the conversation fills the page and the prompt bar (chip kept, no ✕) sticks to the bottom of the screen. A "Thinking" line appears the instant the message is sent and stays until the builder's first visible part (one line in a fixed place, so it is never redrawn). The person's messages are grey bubbles on the right; the builder's replies are plain text with no bubble or avatar: its words, the proposed tables as plain read-only tables ("Proposed tables": per table its name, then each column with its hint in the template pages' wording, `StructurePreview`), one question at a time as a card (pick one, pick several, or type your own, then Continue), and only at the end the build's real stages and `AppReady`: the new app drawn like a template card (`NewAppCard`, a thumb of its Overview from sample entries) with "Open app". Nothing in the conversation links into the app before that. The page follows the newest reply unless the person has scrolled up. Each conversation is saved after every reply, with its template, and lives at `/build?c=<id>`; "New chat" starts another. `/templates` shows the same cards: Storelah's starters first, then its specific templates, then the community's, with category chips, "Starters" and "Yours".
2. **Apps** (`/apps`): a grid of app cards, each a small browser window previewing its first table. The capture dock floats here too; with no app selected, the decision model picks the app.
   On a phone the grid is a home screen (`AppsGrid` → `HomeIcon`): four app icons to a row, each a white Hugeicons glyph on a coloured rounded square (`AppIcon`: 60px, corners at 22.5% of the size, a flat fill close to Apple's system colours, a hairline edge; no gradient, no shadow), with the app's name under it in the platform UI font at 12/14px, one line, ellipsis, as on an iOS home screen; a new app gets iOS's blue dot. Icons and colours come from `src/lib/app-icons.ts` (46 icons by meaning, 12 colours); the builder picks both when it creates an app and names it in one or two words. Holding an app shakes the grid and opens a menu beside it (Edit name & icon, Delete app); moving the finger instead drags it towards the trash. The editor (`AppIdentityEditor`) is a bottom sheet with the preview and Save fixed and the colours and icons scrolling between; it also opens from a tap on an app while the grid shakes, and from the icon beside an app's title. From `sm` up each app stays a window card.
3. **Data** (`/apps/[slug]`): pill tabs switch four views, named for the person using the app: **Overview** (stats, charts, calendar, designed views, and at the end an "Add component" box that previews a view before it is added), **My data** (tables and forms), **Recordings** (what was said or typed into this app, with playback) and **Settings** (`?view=structure`: how the app is put together; columns can be added or removed, but the intro line says there is usually nothing to change). The view is in the URL as `?view=overview|data|recordings|structure`.
4. **Logs** (`/logs`): a tab in the bottom bar, read like a phone's notifications: no "Mark all read" or "All caught up", and no row has to be opened to clear it. A blue dot marks entries that arrived since the previous visit; the visit is recorded as seen as soon as the page is shown (and again on leaving), so the next visit or a refresh has no dots for them (`logs:seen-at` in localStorage). Every entry said or typed across all apps, newest first; a saved entry leads with its app's icon, a not-saved one with a grey struck-through save icon, and a held one with an amber question-mark circle (a question waiting on the person, not a warning triangle: nothing went wrong). A held row's line says what it waits on: "Pick an app" (we were not sure which app, however many places were offered) or "Missing details" (the voice agent's question about a detail) (`heldReason`, `src/lib/held-reason.ts`). A saved row's line is just the time (its app's icon already says where it went; "Saved" is added only when that app or table has since been deleted). An opened entry shows only what can be acted on: a held entry's picker (`HeldConfirm`, the same as the held-entry sheet without "You said"), a saved entry's "View stored data" (folded by default; unfolded: the app, the table and the row(s) saved, as `EntryFields`) and a "Play audio" button. The "i" beside the header's gear opens a sheet, "What these icons mean", drawn with the rows' own marks.
5. **Profile** (`/profile`, the bottom bar's last tab): the Google account, Log out, links to Chats (`/chats`) and Templates, and the person's own templates.

**Navigation**: one floating bar at the bottom on every screen size (`TabBar`) On a phone it holds three places only, spread evenly: Apps, the record button in the middle, Logs; Build is the Apps page's "+" button and Settings (`/profile`: the account, Chats, Templates, Admin for an admin, Log out) opens from the gear at the top right of Logs. From sm up it holds Apps, Build, the record button, Logs, Profile, with a separate round Admin button beside it for an admin. The Logs gear shows on every size. The header is just the wordmark, a link home to the landing page (`/`). Every app page is members only: anyone else is sent to `/` (where holding the wordmark opens the code box; it is a real button with no iOS callout, selection or drag, `touch-action: manipulation`, and Enter or Space held works too) and comes back after. On `/`, the top right shows "Open app" for a member, "Log out" for someone signed in without the code, and for a visitor nothing while the pre-release gate is on (a returning member signs back in through the code box, with the current code) or "Log in" once `PRERELEASE_GATE=off`. There is no sidebar; Voice is off the navigation for now.

## The capture dock (`src/components/CaptureDock.tsx`)

One reusable component, used on the apps grid and inside every app. `appId` limits routing to that app; without it the entry is routed across all apps. 

| Moment | What the user sees |
| --- | --- |
| Idle | A luminous blue glass orb (GlassOrb; 60 px in the middle of the phone tab bar, 88 px from sm up): bright blue body lighter toward the bottom left, cyan light bands drifting slowly through it, a glow inside a bright cyan rim with a soft outer glow, and four glowing white voice bars. An "Aa" button for typing on its shoulder. Recording speeds the light up and the bars follow the voice |
| Tap | Recording starts on touch-down: the page blurs and fades back at once and the button springs up to 1.25x (`ARMED_SCALE`). The microphone opens on this tap and never before (not on hover or focus) |
| Recording | A waveform of the voice above the button, with "Tap to send". The button swells slightly with the voice. A second tap within 0.3 s (`DOUBLE_TAP_MS`) is ignored; Escape throws the recording away; after 2 minutes (`MAX_RECORDING_MS`), or when the page is hidden, it is sent on its own |
| Tapped again | The recording is sent and the microphone closes. The page returns at once. A card above the button shows what was heard and one status row (`LatticeLoader`) naming the current step, with a stopwatch |
| Filed | The lattice resolves into a tick and the row reads "Saved to Money" as soon as the server has routed the entry to a confident table (stage `routed`), before its values are filled in and written. After 350 ms (`FILED_REST_MS`) the card flies into the app in 450 ms (`FLY_S`) and shrinks into it; the target pulses. The app's table shows the entry as a muted "Filling in… “what was said”" row (`ink-3`, the table's own row style) until the save lands; then the page data refreshes and the real row replaces it. If the details could not be filled in after all, a quiet card comes back: "Not saved" and "Couldn't fill in the details — check Logs" (`?dock-demo=routed`, `unfilled`) |
| Needs a check | The page dims and a sheet opens above the button (`HeldCaptureDrawer` → `HeldConfirm`, at most 85dvh). A held entry is almost always unsure of the app, never of the values, so it asks only that: "Which app is this for?" (16px, ink), under it "You said “…”" (or "You typed") at 14px `ink-3`, and a small round microphone button (Tap to talk) on the heading's line. Below, each place offered (most likely first, no percentages) is a 56px `surface` row on `radius-md`: the app's icon (32px), its name at 16px, the table in `ink-3` under it only when named differently; then "Another app…", which opens every other app (an app with several tables lists them under its name). **One tap saves** there (the row shows "Saving…"), then the tick and the flight; there is no Save button. "What will be saved" (14px `ink-3`, folded) opens the entry as a details list (`EntryFields`: names in `ink-3` on a `surface` key column, values in ink, "Empty" in `ink-3` italics, a tap edits it) for the first place, with a pill per place when two can be previewed; edits go with that place when it is tapped. "Discard" is a quiet `ink-3` text button at the foot. The voice agent's other hold, a known table missing a detail, asks its question instead ("How much was it?") with only that input (a routed entry the pipeline could not fill in asks "What should be saved?" over its empty fields; one value is enough), "Saving to" with the app's icon at 12px, the same fold, Save and Discard. The middle scrolls; the heading and the foot stay pinned above the home indicator. `?dock-demo=held` (one place), `held-long` (two places, many columns) and `held-missing` show it in development |
| Not saved | The lattice resolves into a cross with the reason below; the card clears itself after a few seconds |

The flight target is any element with `data-bin-target="<app slug>"`: the app's card on the grid, the header inside an app. With no target on the page the card lifts away. Several captures can be in flight at once; each has its own card. `prefers-reduced-motion` turns the flight into a fade and skips the growth.

There is no browser-side transcription: the only transcript shown is the one the speech-to-text model returns, streamed into the status card.

## Colour palettes (`src/lib/themes.ts`)

An app can be given one of five colours (red, orange, green, blue, purple; stored as `apps.color`, where orange is the value `yellow`). **A palette changes components only. The page never changes:** background, cards, borders and body text stay white, grey and black in every app, so all apps share one canvas and only the components tell them apart.

| What takes the colour | Tokens | In a coloured app |
| --- | --- | --- |
| Primary buttons, switches | `accent`, `accent-hover`, `accent-ink` | the colour's strong tone |
| Data fills in app components: progress bars and rings, ranked bars, calendar chips, heatmap shades, today's date | `data`, `data-ink` | the colour's strong tone (default blue `#2563eb`) |
| The track of the app's view tabs and the labels resting on it | `track`, `track-ink`, `track-ink-hover` | the same strong tone; the active pill stays white with black text |
| Chart series | passed to the chart as `colors` (default: the blue scale `DEFAULT_DATA_THEME`) | the palette's six steps, leading with the accent |
| The app's window on the grid | inline `card.bar`, `card.border` | a light title bar and border; the preview inside is untinted |

Text on a coloured component is chosen by contrast, not by hand: `readableOn(fill)` returns white when white reaches 4.5:1 on the fill, otherwise the default dark ink. All five current tones are dark enough for white (5.4:1 to 7.1:1); a lighter tone added later would automatically get dark text.

In the default palette these tokens are simply black and grey (`accent` = ink, `track` = surface), so uncoloured apps look as they always did, except data fills: `data` is blue by default, so charts, progress and calendars read as data rather than as more black ink. Today's date in a calendar is a filled `data` circle around the number, not a border on the cell. `themeCss()` re-declares the solid tokens (and `data`) on `<main>` from a `<style>` rendered by `src/app/apps/[slug]/page.tsx`; it is server-rendered, so there is no flash, and it goes away when the page is left. Because it is scoped to `<main>`, the header, the bottom tab bar (Apps / Build / Logs / Profile) and anything portalled to `<body>`, such as an entry's drawer, always keep the default look: they belong to the product, not to the app being viewed.

### Charts

Charts are deterministic components, so they follow one set of rules wherever they are drawn (`ChartComponent.tsx`, the `bars` and `chart` blocks of a block view, and every ECharts component, all built from the pieces in `src/components/renderer/echarts-base.ts`):

- Guides, not a ruled grid: four faint dashed horizontal lines, no axis lines, no ticks, and behind each bar a soft full-height track so its height reads against the whole scale. Lines get a faint fill underneath. Quiet axis labels (`ink-3`), every category labelled and truncated when long. Bars have rounded tops; pies are rings with gaps between rounded segments and a legend underneath (no labels around the ring, which a narrow card cuts off).
- Series take the data palette: the app's colour steps, or the blue `DEFAULT_DATA_THEME`.
- A colour card (`card: "color"` on a display component, `src/components/renderer/color-card.tsx`) follows the same rules as a hero view: the page tokens re-declared for the fill, charts on a glass well, white heat shades (`ON_COLOR_SHADE_ALPHA`: white text on the two soft ones, the fill's colour on the two bright ones), status colours as near-white tints (`ON_COLOR_STATUS`). At most one or two per app, for the headline number or goal.
- On a coloured view (a block view with the hero look), graphs with more than one value (chart, ranked bars) sit on a glass well: `radius-md`, a 12% white tint with a 20% white hairline, a light backdrop blur and 16px padding. It is a tint of whatever fill the view has, so it works on every colour without a per-colour rule; never a white panel (too loud) and never bare on the fill (no separation). Inside it, labels, guides and series are white at falling strengths (`ON_COLOR_SERIES`). Single values (hero number, stats, progress) sit directly on the colour.

`apps.themed` (default true) is the per-app switch, shown in the app's settings (palette button beside the title) as **Colour this app: Yes / No**. No makes the app look uncoloured; its colour then shows only on its card.

## App header (`src/components/AppHeader.tsx`)

Back link, the app's name, a chevron that folds the description out below the title (lighter grey, `text-ink-3`, with padding; closed by default), and the palette button for the app's settings.

## Small screens

- A table inside an app drops its card frame below the `sm` breakpoint: the table spans the width and scrolls sideways by itself. Cells never wrap. The empty message sits outside the scrolling area so it stays centred.
- Grids that hold cards use `grid-cols-1` (which is `minmax(0, 1fr)`) and `*:min-w-0`, so a wide child scrolls inside its own box and can never widen the page.
- The view tabs span the width and share it equally (`Segmented stretch`).
- The tables on an app's Settings tab (`?view=structure`) hide the Key and Options columns; the Logs table hides App and When (both are in the opened row).
- The bottom bar holds only Apps, the record button and Logs. Build is the Apps page's "+" button, and Settings is the gear at the top right of Logs (from `sm` up both are tabs, Build and Profile).
- The apps grid is two across on a phone (three felt crowded), two from `sm`, three from `lg`. The card's window is drawn in a unit (`--u`) that is 1px at the 304px design width and shrinks with the card, so it is the same drawing at any size. The colour dots are not a tap target on a phone; the colour is set from inside the app.


### Overview layout: a bento grid

An app's Overview is one grid (`Renderer.tsx`, `SortableBento.tsx`): 2 columns on a phone, 4 on a wide screen, packed as masonry without holes (`bentoPlan` / `bentoPlace` in `bento.ts`). The columns pair up into lanes (one on a phone, two on a wide screen); two small tiles in a row share a lane, a medium tile fills one, a small tile with no small partner after it widens to its lane, and a large tile spans all. Each lane item goes to the lane that ends highest (the last few of a run go where the lanes end most evenly), and where a lane still ends short of the others (above a large tile, or at the page's end) its last tile stretches down to meet them. The template preview packs the same way. Each component gets a tile size from what it is and how much it holds (`tileOf`):

| Size | Phone | Wide screen | Components |
| --- | --- | --- | --- |
| s | half | a quarter | summary cards; block views of at most 4 simple blocks (no hero, chart, bars or repeat) |
| m | whole | half | charts, calendars, forms, other block views |
| l | whole | whole | tables; block views marked `wide` |

Tiles keep their own height (a pair of small tiles shares the taller one's), except where a tile stretches to close its lane, so a summary card anchors its number at the bottom (`Stat`). Tiles with a design width (`Fit`: summary cards 220px, small block views 240px, roomier block views without charts 360px) shrink as a whole with CSS `zoom` when their column is narrower, keeping their proportions instead of wrapping; they never enlarge. Charts are left to size themselves. Inside block views, repeat grids follow the card's own width (container queries): two cards a row in a narrow card or on a phone, the full count only where there is room.

### Numbers in components

Components show numbers shortened from 1,000 up (RM 1.2K, 12.5K, RM 3.4M, 1.3B), so a long figure never overflows its tile; the exact figure is a hover away with a mouse (tooltip) and a tap away on a touch screen (tap again to shorten). One rule everywhere: `shortNumber` / `shortValue` in `src/lib/format.ts`, drawn by `Short` (`src/components/ui/Short.tsx`) in summary cards and block views, used for chart axes (tooltips show the exact value) and the heatmap legend. Tables and forms keep exact values: they are for reading and editing entries.
