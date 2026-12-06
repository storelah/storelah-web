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

`Button` (primary black pill, secondary grey, ghost, danger, quiet-danger: grey words that turn red on hover, for a destructive action that asks before it acts; sizes sm/md/lg), `ButtonLink`, `Card` (`muted` for grey), `CardTitle` (with a right-aligned hint), `Chip` (neutral/ok/warn/bad/ink; sizes xs/sm/md; outlined on the page background with coloured text, no tinted fill), `Eyebrow` (small uppercase label), `PageTitle`, `Empty`, `Stat`, `Disclosure` (a grey label with a chevron that folds content out below it, closed by default: "What will be saved", "View saved data"). Utilities in CSS: `surface`, `surface-muted`, `input`, `label`, `scrollbar-none`.

Rules: one accent (black, or the app's colour inside a coloured app; always through the `accent` tokens, never `bg-ink`); the page itself is never coloured; colour carries status only; every interactive element is a pill or rounded-md; no shadows: separate with a 1px `line` border or a `surface` fill; text sizes 11 / 12 / 14 / 16 / 24-30 px; motion is spring-based and short (motion/react).

## React Bits components used

| Component | Where | Props we set |
| --- | --- | --- |
| `PromptBar` | Frame 1 | white background, black ink, grey menu, radius 24, width measured from its container, `busy` while building, `onSend` |
| `ThoughtLine` | Frame 1 while building | `working`, `steps`, `label`, `doneLabel`, sparkle glyph |
| `LatticeLoader` | The status row of the web's capture card (the Expo app's card draws the wave bar instead, below) | `status` (working / done / error), `label` = current step, `doneLabel`, `errorLabel`, orbit pattern, 4 px cells, done and error colours from the `ok` and `bad` tokens |

Dependencies: `motion`, `@hugeicons/react`, `@hugeicons/core-free-icons`, `vaul` (the Notifications drawer). To add another React Bits component: download `https://reactbits.dev/r/<Name>-TS-TW.json`, write `files[0].content` to `src/components/reactbits/<Name>.tsx`, install its `dependencies`.

## The frames

1. **Build** (`/build`): templates come first. The particle headline "What's your new app like?", the prompt bar and, at the page's full width, "Pick a template" with "Browse all templates ›": Storelah's three featured templates (Expenses, To-do, Gym; `FEATURED_TEMPLATE_SLUGS`) as the very same `TemplateCard`s as `/templates` (the name in large type, one small muted line, a preview drawn from the template's own spec in a frame with a 1px `line-strong` border and `radius-sm` corners, then [Storelah avatar] Storelah [verified badge] on the left (someone's initial and name, no badge, for a community template) and "N uses" on the right), in the same grid. Until a card is picked the bar is inactive (grey fill, "Pick a template to start", nothing can be typed, send greyed). Pressing a card opens its preview (`TemplatePreviewSheet`, at `/build?preview=<slug>`, so back closes it): the same overview as `/templates/[slug]` (`TemplateOverview`) in a Vaul bottom sheet on a phone (at most 92dvh, the middle scrolls) and a right-hand panel as wide as the page from `sm` up, with **Use this template** (primary) and **Customise** (secondary) pinned at its foot. A picked card has a quiet blue `data` ring. A template page's "Customise template" opens `/build?template=<slug>` with it picked; "Use template" still makes the app in one click. Past conversations live on `/chats`, not on the Build page. With a template picked and before choosing how to go on, the prompt bar is gone (no text box, no model picker, no helper copy): in its place, aligned left, the template (its app tile, "Template", its name, a ghost **Preview** and ✕ to un-pick, back to the inactive bar and the cards) and two buttons, **Create app** (primary) and **Customise** (secondary). **Create app** uses it as it is (the adopt request): the page shows "Building your app", then goes straight into the new app. **Customise** brings the prompt bar back with the template as a chip (glyph, name, ✕), the text box focused, the model picker and the blue (`data`) send arrow; **sending words** starts a conversation based on the template (`BuildPrompt.tsx`, `BuildChat.tsx`, AI SDK `useChat`): the headline re-forms as "Creating your new app" (then "Your new app is ready"), the conversation fills the page and the prompt bar (chip kept, no ✕) sticks to the bottom of the screen. A "Thinking" line appears the instant the message is sent and stays until the builder's first visible part (one line in a fixed place, so it is never redrawn). The person's messages are grey bubbles on the right; the builder's replies are plain text with no bubble or avatar: its words, the proposed tables as plain read-only tables ("Proposed tables": per table its name, then each column with its hint in the template pages' wording, `StructurePreview`), one question at a time as a card (pick one, pick several, or type your own, then Continue), and only at the end the build's real stages and `AppReady`: the new app drawn like a template card (`NewAppCard`, a thumb of its Overview from sample entries) with "Open app". Nothing in the conversation links into the app before that. The page follows the newest reply unless the person has scrolled up. Each conversation is saved after every reply, with its template, and lives at `/build?c=<id>`; "New chat" starts another. `/templates` shows the same three cards under a line that says what a template is ("Ready-made apps. Pick one and start adding. Each comes with its tables and charts."), with "All" and "Yours" chips only when the reader has templates of their own. Every other default stays seeded and published (apps made from it and links to it keep working); it is only left out of the lists.
2. **Apps** (`/apps`): "Your apps", then one wide card per app, two a row from `lg` and one below (`src/components/AppCards.tsx`): on the left, the larger share, the app's screen as it opens, cropped from the top and fading out where the card cuts it (an app with no picture shows its own tile on a soft tint of its colour); on the right, behind a soft line, its name over a round arrow. The whole card opens the app, and it is where a capture filed into that app flies to. The capture dock floats here too; with no app selected, the decision model picks the app.
3. **Data** (`/apps/[slug]`): the app is its data. A header in the app's colour (`AppDataHeader`; Expenses' cyan, To-do's orange, else the app's own, `headerPaper`): a round glass back button and Connect Claude (`ClaudeButton`), the big name in white, and the app's tables as the white switch, one tab per table, a lock on the ones only the app writes; the tab is the URL's `?t=<table key>`. Under it the shown table, read only (`DataCard`): how many entries it shows, its search, filters and period, then the rows, newest added first until a column's label is picked to order them. The search, filters, period and order are in the URL (`?q=`, `?f=`, `?period=`, `?sort=`, `src/lib/data-query.ts`), so a reload keeps them and Load more reads on in the same order. No adding, deleting or Settings on the web: those are the phone's. An old `?view=` link draws the first table.
4. **Notifications** (`/notifications`; the page was called Logs, and `/logs` with its query still redirects here from `next.config.ts`): a tab in the bottom bar, read like a phone's notifications: no "Mark all read" or "All caught up", and no row has to be opened to clear it. A blue dot marks entries that arrived since the previous visit; the visit is recorded as seen as soon as the page is shown (and again on leaving), so the next visit or a refresh has no dots for them (`logs:seen-at` in localStorage, kept under its old name so nobody's dots come back). Every entry said or typed across all apps, newest first, as a text-only row with no lead icon (`src/app/(app)/notifications/rows.tsx`): on top, the app the entry was saved into, or "Unsaved" when there is none, with the time at the right; under it what was said, in quotes; and, only when there is something to say, one quiet status mark with its word (`StatusMark`). A saved entry has no mark: its app's name already says where it went. The rest: "Saving…" (a small spinner), "Choose where to save" (a small amber dot, the word in ink: we were not sure which app) or "Add details" (the same dot, under the app's name: the app is known and a detail is missing; "Check this" when it only asks a yes or no), "Couldn't save" (a hollow ring, under "Unsaved" even when the entry was headed for a table before it failed: it never went there), "Discarded" (a dash) and "Saved" under "Unsaved" (a tick, for an entry whose app or table has since been deleted). The marks are `ink-3` except the amber dot, and the word carries the meaning, so the mark is hidden from screen readers. Wording and classification live in one shared module, `notificationOf` in `packages/shared/src/logs/notification.ts`, which the Expo app reads too. An opened entry shows only what can be acted on: a held entry's picker (`HeldConfirm`, the same as the held-entry sheet without "You said"), a saved entry's "View saved data" (folded by default; unfolded: the app, the table and the row(s) saved, as `EntryFields`) and a "Play audio" button. There is no icon legend: one mark per row needs none. A read that fails says so in the Expo app's words, all as "Couldn't load …", then why (the server's reason, else "Check your connection, then try again."): "Couldn't load this entry" for an opened entry and "Couldn't load more" under the list (`NOTIFICATION_LOAD_FAILED`, shared; the Expo app's list itself says "Couldn't load notifications", or "Couldn't load recordings" in an app's Recordings). The web has no dark theme, so the page stays light; the Expo app draws Notifications on black, under the floating bar in the dark glass (Home's bare band look is for its band alone, which holds still), with the rows fading into the black as they come down to the bar.
5. **Profile** (`/profile`, the bottom bar's last tab): the Google account, Log out, this week's quotas, **Connected AIs** (a "Connect Claude" primary button, the server link with Copy for ChatGPT and other apps, the connected apps as `surface` rows with outlined `Chip`s for what each may do and a secondary Disconnect that asks once with a danger button, and the last 20 things they did), links to Chats (`/chats`) and Templates, and the person's own templates.

**Navigation**: one floating bar at the bottom on every screen size (`TabBar`) On a phone it holds three places only, spread evenly: Apps, the record button in the middle, Notifications; Build is the Apps page's "+" button and Settings (`/profile`: the account, Chats, Templates, Admin for an admin, Log out) opens from the gear at the top right of Notifications. From sm up it holds Apps, Build, the record button, Notifications, Profile, with a separate round Admin button beside it for an admin. The Notifications gear shows on every size. The header is just the wordmark, a link home to the landing page (`/`). Every app page is members only: anyone else is sent to `/` (where holding the wordmark opens the code box; it is a real button with no iOS callout, selection or drag, `touch-action: manipulation`, and Enter or Space held works too) and comes back after. On `/`, the top right shows "Open app" for a member, "Log out" for someone signed in without the code, and for a visitor nothing while the pre-release gate is on (a returning member signs back in through the code box, with the current code) or "Log in" once `PRERELEASE_GATE=off`. There is no sidebar; Voice is off the navigation for now.

## The capture dock (`src/components/CaptureDock.tsx`; the Expo app's `features/capture/Dock.tsx`)

One reusable component, used on the apps list and inside every app. `appId` limits routing to that app; without it the entry is routed across all apps. 

| Moment | What the user sees |
| --- | --- |
| Idle | The Expo app (`poc.html` v92 .dbar, rounds 68 and 71, `features/shell/FloatingTabBar.tsx`, `features/shell/DockGlass.tsx`, `features/capture/Dock.tsx`): two fully round pieces in one row, 216 wide: a capsule 140 × 64 holding Apps and the bell (64 × 52 round buttons, 6 in), and 12 to its right a 64 pt round mic button with Phosphor's Microphone (Regular, 24, 1.5) in the dock's ink, as the bell in front (board v110, round 81). Each reads as a white round button with a glass rim (React Bits' Glass Surface with a white frost of .6): Liquid Glass tinted white .6 where the phone has it, else the blur under the white frost, solid white under Reduce Transparency and on Android, with Glass Surface's inner edge and three soft shadows (`rgba(17,17,26,.05)` at 0 4 16, 0 8 24, 0 16 56). The tabs sit on the capsule with no tile: 24 pt glyphs with a 1.5 pt line, the one in front filled in ink, the other a grey outline. No "Aa" on its shoulder any more (the founder's call): typing opens from the mic only where there is no recorder. The web still draws the luminous blue glass orb (GlassOrb, 60 px in the phone tab bar, 88 px from sm up) with its "Aa" |
| Tap | The microphone opens as the finger lands (so nothing said with the press is lost) and never before (not on hover or focus); what the press is shows as the finger lifts. Lifted within 0.5 s, it was a tap, and it records on the page where it was tapped, never moving first: on Home's app pages the band turns into "Listening" (a light passing through the word, the time, "Start talking" where the words will be, the voice); anywhere else, Home's apps page included, the page blurs behind the veil and "Start talking", the waveform and "Tap to send" float above the mic. The mic's circle fills brand blue with a white stop square, breathing (a ring of ink widening 0 → 7 pt and back, 1.6 s; not under Reduce Motion, where the square alone says it). The web starts on touch-down with the veil and a 1.25× swell (`ARMED_SCALE`) |
| Held | Touch and hold 0.5 s (`MIC_HOLD_MS`, UIKit's long press): a drawer rises out of the mic over a page dimmed to 20 % black (`ListenDrawer.tsx`): its handle, "Listening" with the light passing through it and the time, the words as they are said in Title 1 (28/34; "Start talking" until the phone has live speech-to-text, a backend still to come), the voice, "Release to send". The mic's circle fills brand blue, grows to 1.08× and keeps the microphone, in white; the drawer grows from under the mic. The press stays with the mic: the drawer takes no touches, so it can't end the hold. Letting go folds the drawer back down into the mic (260 ms) and sends. Under Reduce Motion the drawer only fades |
| Recording | A second tap within 0.3 s (`DOUBLE_TAP_MS`) is ignored; Escape (web) or Android back throws the recording away; after 2 minutes (`MAX_RECORDING_MS`), or when the page is hidden, it is sent on its own |
| Tapped again | The recording is sent and the microphone closes; the page returns at once. The Expo app's capture card (`JobCardStack.tsx`, `CaptureProgress.tsx`, `poc.html` .mic-job) floats above the mic on every page (board v92, rounds 68 and 69): white (#1f1f22 in the dark), padded 16 16 12, radius 24, a soft shadow; what was said leads (400 17/22, one line; "Recording" in grey until it is heard) with a blue percentage counting up on its right (600 17/22, tabular, at least 48 wide), on one baseline; under them a 10 pt bar riding a gentle wave (two swells, about 6 pt) over a light track, a checkpoint per stage that fills blue and pops (0.6 → 1.35 → 1) when reached, showing its stage's own mark in white (Phosphor Regular at a 12 pt box, 1.25: an arrow up for Sending, three dots for Understanding, a tick on the last), a white head with a soft pulsing halo at the bar's end, and under each checkpoint its word, 13/18: 600 brand blue while it works ("Sending", "Understanding", "Saving"), 500 ink once done ("Sent", "Understood", "Saved"), the later ones `--ink-3`. No sticker leads it. The stages come from the capture's real steps (`cardStage`, `capture-stage.ts`); each rushes, creeps to 86 % of its share and snaps to its checkpoint as the next begins, and the bar never stands still (`progress.ts`). It stays in one place until saved. Reduce Motion: no halo pulse, no pops; the bar still advances. A card waiting to be sent, or that ended without a save, says so in place of the bar, as below. The web's card keeps one status row (`LatticeLoader`) with a stopwatch |
| Filed | The Expo app (board v92, round 69): once the app is decided ("Saving to To-do"), Home comes to the Shelf under the card, from an app's page or Notifications too, scrolled to its top, and the shelf glides to the app's poster (never the app's Data). Only once the entry is saved does the bar run to the end and turn green; after 700 ms (`FILED_REST_MS`) a chip with the entry's title lifts off the card (120 ms, to 1.04) and is tossed on an arc into the poster's figure (540 ms, `features/capture/DropChip.tsx`, `fly.ts` `arcOf`), shrinking as it goes in, while the card fades where it is; the poster bounces (1.04 at 40% of 420 ms, a slight overshoot), its figure moves on, and the new row leads Recently added with the new-row wash (the look's colour at 18%, held, then faded over 2.1 s). No toast. Under Reduce Motion there is no toss or bounce: the card fades and the row is washed. With no poster in sight it flies into the app's card or icon, or lifts away. No list shows a loading row any more. The web: the lattice resolves into a tick and the row reads "Saved to Expenses" (the table) only once the entry is really saved. Routed to a confident table (stage `routed`), it is not saved yet: the card keeps its progress words ("Saving to Money", "Filling in the details", "Saving to Expenses") and its lattice until the save lands, so a read that fails or an entry held to ask never shows "Saved". After 350 ms (`FILED_REST_MS`) the card flies into the app in 450 ms (`FLY_S`) and shrinks into it; the target pulses. The app's table shows the entry as a muted "Saving… “what was said”" row (`ink-3`, the table's own row style; the word its Notifications row and Home's Today card use too) until the save lands; then the page data refreshes and the real row replaces it. If the details could not be filled in after all, the same card ends quietly, in amber since nothing failed: "Add details" and "It's waiting for you in Notifications." (`?dock-demo=routed`, `unfilled`) |
| Needs a check | The page dims and a sheet opens above the button (`HeldCaptureDrawer` → `HeldConfirm`, at most 85dvh). A held entry is almost always unsure of the app, never of the values, so it asks only that: "Which app is this for?" (16px, ink), under it "You said “…”" (or "You typed") at 14px `ink-3`, and a small round microphone button (Tap to talk) on the heading's line. Below, each place offered (most likely first, no percentages) is a 56px `surface` row on `radius-md` in words only, with no app icon: its name at 16px, the table in `ink-3` under it only when named differently; then "Another app…", which opens every other app (an app with several tables lists them under its name, in `ink-3`). **One tap saves** there (the row shows "Saving…"), then the tick and the flight; there is no Save button. "What will be saved" (14px `ink-3`, folded) opens the entry as a details list (`EntryFields`: names in `ink-3` on a `surface` key column, values in ink, "Empty" in `ink-3` italics, a tap edits it) for the first place, with a pill per place when two can be previewed; edits go with that place when it is tapped. "Discard" is a quiet `ink-3` text button at the foot. The voice agent's other hold, a known table missing a detail, asks its question instead ("How much was it?") with only that input (a routed entry the pipeline could not fill in asks "What should be saved?" over its empty fields; one value is enough), a small "Saving to" line naming the app and its table in words (`ink-3`, the name in `ink-2`), the same fold, Save and Discard. A save or a discard that gets no answer says so at the foot, as the Expo app does: "Couldn't save. Check your connection, then try again." (or "Couldn't discard. …"; `HELD_FAILED`, shared); a reason the server gave is shown as it is. The middle scrolls; the heading and the foot stay pinned above the home indicator. `?dock-demo=held` (one place), `held-long` (two places, many columns) and `held-missing` show it in development |
| Couldn't save | The lattice resolves into a red cross with the reason below; the card clears itself after a few seconds. A held entry the person discards in the sheet resolves the same way in grey, "Discarded", with nothing below: it did not fail (`unsavedOf`, the words its Notifications row uses) |

The flight target is any element with `data-bin-target="<app slug>"`: the app's card on the apps list, the header inside an app. With no target on the page the card lifts away. Several captures can be in flight at once; each has its own card. `prefers-reduced-motion` turns the flight into a fade and skips the growth.

There is no browser-side transcription: the only transcript shown is the one the speech-to-text model returns, streamed into the status card.

## Colour palettes (`src/lib/themes.ts`)

An app can be given one of five colours (red, orange, green, blue, purple; stored as `apps.color`, where orange is the value `yellow`). **A palette changes components only. The page never changes:** background, cards, borders and body text stay white, grey and black in every app, so all apps share one canvas and only the components tell them apart.

| What takes the colour | Tokens | In a coloured app |
| --- | --- | --- |
| Primary buttons, switches | `accent`, `accent-hover`, `accent-ink` | the colour's strong tone |
| Data fills in app components: progress bars and rings, ranked bars, calendar chips, heatmap shades, today's date | `data`, `data-ink` | the colour's strong tone (default blue `#2563eb`) |
| The track of the app's view tabs and the labels resting on it | `track`, `track-ink`, `track-ink-hover` | the same strong tone; the active pill stays white with black text |
| Chart series | passed to the chart as `colors` (default: the blue scale `DEFAULT_DATA_THEME`) | the palette's six steps, leading with the accent |
| An app's card on the apps list, when it has no picture | inline `card.bar` | a soft tint behind the app's tile |

Text on a coloured component is chosen by contrast, not by hand: `readableOn(fill)` returns white when white reaches 4.5:1 on the fill, otherwise the default dark ink. All five current tones are dark enough for white (5.4:1 to 7.1:1); a lighter tone added later would automatically get dark text.

In the default palette these tokens are simply black and grey (`accent` = ink, `track` = surface), so uncoloured apps look as they always did, except data fills: `data` is blue by default, so charts, progress and calendars read as data rather than as more black ink. Today's date in a calendar is a filled `data` circle around the number, not a border on the cell. On the web an app's page takes its colour only in its header (`headerPaper` in `src/components/app-data/colour.ts`); the table under it, the bottom tab bar and anything portalled to `<body>` keep the default look. The Expo app re-declares the tokens from the bundle's `theme.tokens` (`resolveThemeTokens`).

### Charts

Charts are deterministic components, so they follow one set of rules wherever they are drawn (`ChartComponent.tsx`, the `bars` and `chart` blocks of a block view, and every ECharts component, all built from the pieces in `src/components/renderer/echarts-base.ts`):

- Guides, not a ruled grid: four faint dashed horizontal lines, no axis lines, no ticks, and behind each bar a soft full-height track so its height reads against the whole scale. Lines get a faint fill underneath. Quiet axis labels (`ink-3`), every category labelled and truncated when long. Bars have rounded tops; pies are rings with gaps between rounded segments and a legend underneath (no labels around the ring, which a narrow card cuts off).
- Series take the data palette: the app's colour steps, or the blue `DEFAULT_DATA_THEME`.
- A colour card (`card: "color"` on a display component, `src/components/renderer/color-card.tsx`) follows the same rules as a hero view: the page tokens re-declared for the fill, charts on a glass well, white heat shades (`ON_COLOR_SHADE_ALPHA`: white text on the two soft ones, the fill's colour on the two bright ones), status colours as near-white tints (`ON_COLOR_STATUS`). At most one or two per app, for the headline number or goal.
- On a coloured view (a block view with the hero look), graphs with more than one value (chart, ranked bars) sit on a glass well: `radius-md`, a 12% white tint with a 20% white hairline, a light backdrop blur and 16px padding. It is a tint of whatever fill the view has, so it works on every colour without a per-colour rule; never a white panel (too loud) and never bare on the fill (no separation). Inside it, labels, guides and series are white at falling strengths (`ON_COLOR_SERIES`). Single values (hero number, stats, progress) sit directly on the colour.

`apps.themed` (default true) is the per-app switch, shown in the app's settings (palette button beside the title) as **Colour this app: Yes / No**. No makes the app look uncoloured; its colour then shows only on its card.

## App header (`src/components/app-data/AppDataHeader.tsx`)

In the app's colour, the full width of the window: a round glass back button and Connect Claude, the big name in white, and the table tabs (`?t=`) on a track white labels read on (`headerTrack`). `data-bin-target` is where a saved capture flies to.

## Templates on the phone (board rounds 36 to 44)

Rules the Templates board settled for every template in the Expo app. The approved design is `docs/design/expenses-template/poc.html`; each template's README says how it uses them.

- **One screen title.** Every page's title (Notifications, an app's page, Templates, Settings) is 700 28/34 at -0.56, drawn in the page, left, scrolling with it, with the page's round buttons level with its middle (round 93, board v120 `.n-top .t-display` = `.aname`); no native large title that collapses to a centred one. Pushed pages lead with the round Back, 12 before the title. Home's title is the wordmark.
- **Section titles** inside a screen are 26/32, weight 500, in the second ink (`ink-2`): quieter than the screen's title, never another bold heading. Home's Shelf has none: its messages pill and "Recently added · 72 ›" are buttons that say what they are.
- **Home is the Shelf** (round 46). One white page: the wordmark, the messages pill ("6 new messages", 32 pt, the whole pill the button), one poster per app in a sideways row with a dot each, then Recently added across the apps. A poster carries the app's one figure, its one-tap add and "Open", which pushes the app's own Home page with a back button; there is no pager between apps. A figure the poster says is not said again on the page it opens, nor, since revision 9, on the app's own page: Expenses' Overview has no Today card, as the poster says "RM 9.50 spent today" (round 84).
- **An app's badge** is its name on a 24 pt badge with 4 pt corners (Radix Themes' Badge, size 2: 4 by 8, Medium 12/16; round 81) in its template's poster colours (`ui/AppBadge`), wherever a row or a group has to say whose it is: Recently added's rows, the Messages sheet's groups. One component; never a second badge style, and never the app's name again beside it.
- **A moment is said day first, from one helper** (`packages/shared/src/day-first.ts`) on Home, in Messages and in Recently added: "Added today, 12:40 pm", "Added last Friday, 8:15 am", "Due tomorrow, 8 pm", "Due 20th Nov, 5 pm", "Overdue, 13th Nov". Elsewhere read-only times stay relative ("5 min ago").
- **A row's preview floats; its form is a drawer.** Reading a row opens a card that grows out of the row and rests at reading height (`ui/FloatCard`: 16 pt side margins, radius 20, centred 43 pt above the middle and risen above the keyboard while it's up, long content scrolling under its top row of the app's badge and Close; 260 ms ease-out, a 160 ms fade under Reduce Motion; closed by ✕, the dimmed page or a swipe down). Edit turns the same card into its form, its foot's Edit by voice and Edit reading Cancel and Done, and nothing else moves; adding something new comes up from the bottom as a drawer.
- **Settings is the hub.** Each template app's Settings is the one place where things are added and the app's own numbers changed: Add tiles, then its locked numbers as tiles ("Your numbers"), then About (Template version, Author, Created, Storage used) and Delete app, which asks with an alert and offers Undo. Data's "+" and a locked table's pencil lead there, every sticker tile opens its own screen or drawer, and a save returns to where it began (to Data with the new row highlighted, or to the tile it changed). No second way in, such as a "What's changed?" list. There is no Connections group since round 48: connecting an AI is the account's Settings (Connected AIs), which Home's profile button opens (Ask AI is gone since 30 Nov).
- **A template adds itself in one place.** Its spec (`packages/shared/src/templates/<template>.ts`; in the prototype, its entry in `TEMPLATES`) declares what it brings: its items for Messages (each with its words, its status and time, an optional to-do to tick, where a tap opens), its Notifications rows, its Home poster (its figure, its add and its poster palette, which its badge shares), what it lists in Home's Recently added, and its Settings' sticker tiles. Home's Messages feed, Notifications, Home's shelf and Recently added, and the Templates page read every template the same way, so adding a template never touches them. The feed is one list, the most urgent first, with true counts; "Show items from" can hide an app's items.
- **Stickers are Phosphor Regular lines on a soft disc** (MIT; board round 60, `.ph-stk`): the line 24 pt at 1.5 pt in the brand's ink on a 44 pt disc of the brand's tint (`#185aff` on `#e8efff`, dark `#6b97ff` on `#16234a`), the same for every template; still, and `aria-hidden`. Settings' tiles carry them (`apps/mobile/src/ui/Sticker.tsx`, the board's `PH` art word for word); the Fluent Emoji stickers in each app's tones are gone, and the capture card has none since board v92 (round 68: its checkpoints carry Phosphor marks). Phosphor's notice is in Settings › Licences.
- **A choice is a dropdown row.** In an add or edit drawer, a field with set options (Category, List, Type) is one 44 tall row in the field's style: its label left, the chosen value and an up-down chevron right. A tap opens an iOS pull-down menu anchored to the row, the chosen option ticked. A field that takes several values ticks each and reads "Food, Transport" (or "3 chosen"). No chip groups in forms.
- **Times nobody can edit read relative to now** (Added, Last edited, Saved, a notification's time): "Just now", "5 min ago", "2 hours ago", "Yesterday, 8:17 pm", the weekday within 6 days ("Fri, 8:17 pm"), then "13 Nov, 8:17 pm", with the year only when it isn't this year (`relativeTime` in `packages/shared/src/format.ts`). A date the person can edit keeps its plain form.
- **A date with an optional time is one When row**, as Apple Reminders does it: "When" on the left and the value on the right ("No date", "Tue, 24 Nov", "Tue, 24 Nov, 8:00 pm"). A tap opens a small panel: a Date switch (off is no date) with the date, and "Today" and "Tomorrow" as small pills at most; then a Time switch (off is date only) with the time; Clear and Done.
- **Saved is Apple's system green**, `#34C759` (`#30D158` in the dark), with its words in `#248A3D` on white (4.5:1). It marks a save that landed, such as the capture card's Saved tick (a plain 22 px tick, stroke 2.5, no box), and nothing else.

## Templates on the phone (board rounds 47 to 72)

One calm system, settled in rounds 60 to 72 (29 and 30 Nov) from open references (Primer, Mantine, Radix, shadcn,
Lucide, Phosphor, M3, Bluesky, HIG, React Bits). The approved design is board v111, `docs/design/expenses-template/poc.html`;
its CSS comments under "Round 60" to "Round 72" cite each source and give the contrast figures. Where this section
and the one above disagree, this one holds: Home is the Shelf alone, the messages pill became the reminders line, a
poster opens its app, and the Messages sheet is gone.

- **Nine type sizes**, and no others:

  | Size | Use |
  |---|---|
  | 12 | Badge |
  | 13 | Label |
  | 14 | Meta: times, notes, "To-do · 10 minutes ago" |
  | 16 | Body and row titles |
  | 17 | Heading; an app page's summary sentence, To-do's and Expenses' pay month (round 89) |
  | 22 | Title: Home's reminders line, "Recently added" |
  | 28 | An app page's header (its name) |
  | 34 | Large title and summary numbers |
  | 51 | Home's poster figure |

- **Four weights:** 400 for words, 500 for badges and labels, 600 for headings and values, and 700 only for page
  titles and an app page's header (the phone embeds Geist Bold for them, `FONTS.bold`).
- **Icon strokes:** 1.25 px for icons of 20 px and under, 1.5 px at 24 px (Phosphor Regular). Never under 1.
- **Greys:** every grey fill is `--surface`, `#f6f6f7` (dark `#1f1f22`). `--surface-2`, `#ededef` (dark `#2c2c30`), is only for
  pressed states, the Templates tile's chevron disc and today's grey disc while another day is picked. (The in-place
  edit's washed values are `--surface`: round 58.)
- **Shapes:**
  - Small buttons radius 10, buttons 12.
  - Posters 20, timeline cards 16, day-sheet cards 12.
  - Sheets 28 at the top.
  - Badges are 24 px tall, padding 4/8, 500 12/16 (board v110: Radix Themes' Badge at size 2). The app badge has 4 px
    corners (round 81).
- **One app badge**, in the app's colour from the template registry (`TEMPLATES[].badge`, else the poster's fill and
  ink): Expenses `#0077b6` with `#fff` (4.87:1), To-do `#ffb627` with `#3d1a00` (8.89:1), the same in the dark. It
  appears where a row has to say whose it is: Notifications' cards (8 px over the title), Recently added's rows (its
  second line, 8 px before the time; round 83) and a row's preview (round 81).
- **The poster's name pill is Dark** (round 67): the poster's own `chip` with `chipInk` words (Expenses `#03045e` /
  `#fff`, To-do `#3d1a00` / `#fff`). Round 63's comments give the reason: a grey pill reads 1.43:1 on To-do's amber.
- **Date marks**, the same in every calendar, the week strip and Pick a day (founder, 1 Dec; round 93): today is its
  number in 600 over a 2 px underline 4 under its baseline, in the number's colour; the day picked sits on a grey disc
  with its number in ink (a month's grid and Pick a day the soft grey `--surface`, 30 px in a calendar cell, 28 in Pick
  a day; the week strip `--surface-2`). No blue or accent on a date, never borders or rings. Notifications' date rail
  keeps its tiles: today white with its red weekday, a picked later day on `--surface` with a small grey × under it.
- **Pick a day** is one control: the month in a centred popup in the alert's frame (345 wide, radius 28, the scrim, the
  alert's 220 ms entrance), its month the title 600 17/22 beside ‹ › and ×; a tap picks and closes, a tap outside
  closes. Every date opens it (Notifications, To-do's Another day, a spend's date, From, Until). Wheels only for a
  time; a day of the month stays a number.
- **The calendar spec** (Expenses' calendar and To-do's month): cells 48 tall, 4 px gaps, radius 8; weekdays 500 12/16
  in `--ink-3` with no fill; dates 500 13/16; days still to come in `--ink-3`. The head is a plain title (500 14/20:
  "25 Oct – 24 Nov", "November", "This week") with 32 px ‹ ›; no big date.
- **The timeline spec** (Notifications, board v110 rounds 81 and 83): a 44 px date rail, 14 px to the cards. Per date,
  its weekday in title case ("Mon", 500 13/16, `--ink-3`) over its number (700 20/24, -0.3 tracking, `--ink`), left
  aligned in itself and centred in the rail, 6/8 px in; today in focus on a white tile with radius 10 and round 70's
  soft shadow (0 1 2 and 0 2 8 of rgba(17,17,26,.08/.10)), white in dark mode too, its number `#0a0a0a`, its weekday
  `#dc2626` 600 (round 87); a picked later day on Coming up on the `--surface` tile, no shadow, a 24 px grey round ×
  8 px under it that clears the pick, and with nothing on it one line "No reminders" (400 16/22 `--ink-3`) level with
  the tile (round 93). No circle, no blue. A 1 px line (`--line`; dark
  `--line-strong`) down the rail's middle from 8 px under a date to 8 px over the next date; where it stops (the last
  date, or before a month row) it ends on a 5 px `--line-strong` dot. A date with nothing on it draws neither. Cards
  `--surface`, radius 16, padding 16, 8 px apart, 24 px between dates.
- **Totals:** a total row starts with its 6 px coloured dot, 8 px before the words ("● Total spent").
- **Charts and heatmaps use the app's own colours** (Expenses' Heatmap, rounds 85 and 87: `#caf0f8` / `#90e0ef` /
  Spending breakdown's navy `#03045e` / over plan `#dc2626`, dark `#90e0ef` / `#00b4d8` / `#0077b6` / `#dc2626`; each
  step's date 4.5:1 or more; Salary breakdown's Already spent the same navy, dark `#90e0ef`), never Storelah blue.
- **One empty state** (`EmptyState`, board v112 rounds 87 and 88): Phosphor's Tray at its Thin weight in a 72 × 64 box
  on its bottom edge, in Apple's systemGray3 (`#c7c7cc`, dark `#48484a`), the same on every screen; its title 12 under
  it, 600 17/22 in ink. 24 above and below in a card, a list or a sheet; 4 above and below, left, in Notifications'
  card column; on a page of its own (Notifications with nothing to show, an empty table on Data) in the middle of the
  room between what is above it and the dock or the search bar. No button to fill anything in (the mic adds); a search
  with no matches keeps Clear search, the default grey button.
- **Every amount shows its currency** (round 64), the one picked in setup ("RM" by default). No conversion.
- **Swipe rows** (board v113, round 88): a Today reminder card (and a coming to-do) swipes left to one Done, 76 px
  wide, radius 16, `--ink` with `--bg` words, resting open at 84 px; past 40% of the card's width (or Done tapped) the
  card slides out (220 ms), the list closes up (180 ms) and it is done. No Later.
- **Undo is the undo ring** (board v113, round 88): every Undo in the app, never a toast's button. A 44 px round button
  16 px from the left, its middle level with the dock's (16 px above the safe area where there is no dock: a sheet,
  Data's bar), on the dock's glass, Lucide's undo-2 (20 px, 1.75) in `--ink`, a 2.5 px `--ink` ring filling clockwise
  from 12 over the undo window (4 s), then fading out (200 ms). Named "Undo <what>"; a screen reader hears "<what>. Undo
  available."; a newer Undo replaces it. Under Reduce Motion the ring is drawn whole and nothing fades. A toast carries
  no action.
- **Recently added's search** (board v92, rounds 69 and 70): a 36 px round button ends the heading row (`--surface`, a
  20 px magnifier at 1.25 in ink; an ink disc with a page-colour icon while open, 44 px target). It drops a search
  field under the heading (200 ms height and fade; at once under Reduce Motion): 44 tall, 12 corners, `--surface`,
  17/22, "Search", a clear button while it has text. It filters every row by title, value and app as typed, with no
  paging, else "No results for “…”"; tapped again it folds up and clears.
- **The Templates page** (board v92, round 68): the back button and "Templates" (28/34, -0.56) on one 44 px row as an
  app page's header, the line under it in 14/20 `--ink-3` from the title's left edge; the templates are posters in
  Home's poster type (white name chip 500 12/16, example figure 600 51, label 600 16/22, line 500 14/20, "Added").

## Small screens

- A table inside an app drops its card frame below the `sm` breakpoint: the table spans the width and scrolls sideways by itself. Cells never wrap. The empty message sits outside the scrolling area so it stays centred.
- Grids that hold cards use `grid-cols-1` (which is `minmax(0, 1fr)`) and `*:min-w-0`, so a wide child scrolls inside its own box and can never widen the page.
- An app's table tabs scroll sideways when they run past the edge, and the picked one scrolls into view.
- The bottom bar holds only Apps, the record button and Notifications. Build is the Apps page's "+" button, and Settings is the gear at the top right of Notifications (from `sm` up both are tabs, Build and Profile).
- The apps list is one card a row, two from `lg` (`AppCards`), 220px tall (264px from `sm`), the app's screen cropped to fit.


### Overview layout: a bento grid

An app's Overview is one grid (`Renderer.tsx`, `SortableBento.tsx`): 2 columns on a phone, 4 on a wide screen, packed as masonry without holes (`bentoPlan` / `bentoPlace` in `bento.ts`). The columns pair up into lanes (one on a phone, two on a wide screen); two small tiles in a row share a lane, a medium tile fills one, a small tile with no small partner after it widens to its lane, and a large tile spans all. Each lane item goes to the lane that ends highest (the last few of a run go where the lanes end most evenly), and where a lane still ends short of the others (above a large tile, or at the page's end) its last tile stretches down to meet them. The template preview packs the same way. Each component gets a tile size from what it is and how much it holds (`tileOf`):

| Size | Phone | Wide screen | Components |
| --- | --- | --- | --- |
| s | half | a quarter | summary cards; block views of at most 4 simple blocks (no hero, chart, bars or repeat) |
| m | whole | half | charts, calendars, forms, other block views |
| l | whole | whole | tables; block views marked `wide` |

Tiles keep their own height (a pair of small tiles shares the taller one's), except where a tile stretches to close its lane, so a summary card anchors its number at the bottom (`Stat`). Tiles with a design width (`Fit`: summary cards 220px, small block views 240px, roomier block views without charts 360px) shrink as a whole with CSS `zoom` when their column is narrower, keeping their proportions instead of wrapping; they never enlarge. Charts are left to size themselves. Inside block views, repeat grids follow the card's own width (container queries): two cards a row in a narrow card or on a phone, the full count only where there is room.

### One fact, once

Before designing or reviewing any component or screen, list every value and label it shows. Each fact appears once:

- A value never repeats. If the same value appears in a card and again in its subline, or on two cards of one screen, drop one copy. Don't put a summary card on a screen whose chart already shows the same thing, and don't repeat on an app page what Home already showed.
- Each value gets one encoding. A bar doesn't also carry a % of the same share, and a count in a selected tab doesn't also appear as "N rows" text.
- Nothing labels the obvious. Drop a suffix that restates the title (e.g. "spent" after the value under "Spent this month"), and drop a subline that explains what a progress bar or chart already draws.
- Prefer the chart to a text summary.

### Numbers in components

Components show numbers shortened from 1,000 up (RM 1.2K, 12.5K, RM 3.4M, 1.3B), so a long figure never overflows its tile; the exact figure is a hover away with a mouse (tooltip) and a tap away on a touch screen (tap again to shorten). One rule everywhere: `shortNumber` / `shortValue` in `src/lib/format.ts`, drawn by `Short` (`src/components/ui/Short.tsx`) in summary cards and block views, used for chart axes (tooltips show the exact value) and the heatmap legend. Tables and forms keep exact values: they are for reading and editing entries.
