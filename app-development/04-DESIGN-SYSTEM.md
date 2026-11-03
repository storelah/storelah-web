# 04 · Design system and premium-quality rulebook

Sources: `src/app/tokens.css:5-68`, `src/app/(app)/globals.css`, `src/lib/themes.ts`, `docs/design/design-system.md` (wins over `docs/design/ui-libraries.md`, Q12). Skills: `vercel-react-native-skills`, `animate-expo`, `react-native-best-practices` (build); `apple-design`, `ios-design-agent-skill` (review).

## Tokens

| Group | Values |
|---|---|
| Colour | bg `#fff`, surface `#f6f6f7`, surface-2 `#ededef`, line `#e5e5e8`, line-strong `#d4d4d8`, ink `#0a0a0a`, ink-2 `#52525b`, ink-3 `#8b8b94`, accent `#0a0a0a` / accent-ink white, data `#2563eb`, ok `#16a34a`, warn `#d97706`, bad `#dc2626` |
| Radii | 10 / 14 / 20 / 28 / pill, always `borderCurve:"continuous"` |
| Spacing | 4 / 8 / 16 / 24 / 32; `gap` between, `padding` within |
| Elevation | none, except cards `boxShadow:"0 1px 2px rgba(0,0,0,.08)"` |
| Palettes | 5 (`themes.ts:30-71`); tint components only; text on colour via `readableOn()` (4.5:1); colour for status only |
| Chart | `DEFAULT_SERIES`, `ON_COLOR_SERIES`, `CHART_SCHEME`, `seriesColors()` (`renderer/echarts-base.ts:16-37`) |
| Motion values | 900 ms `cubic-bezier(0.23,1,0.32,1)` track/ring grow; web orb drift 7 s/11 s idle, 2.2 s/3.4 s live (`globals.css:38-96`) |
| Dock | `ARMED_SCALE` 1.25, `DOUBLE_TAP_MS` 300, `FILED_REST_MS` 350, `FLY_S` 450 ms, `MAX_RECORDING_MS` 120 000 (`design-system.md:46-62`) |

Native binds in `apps/mobile/src/ui/tokens.ts`; lint forbids hex literals elsewhere.

## Typography

- Geist for content (config plugin + runtime `useFonts`, system fallback), system type for controls; `ui-monospace` where web uses mono.
- Hierarchy by weight and colour, not many sizes (11/12/14/16/24-30). No light or thin weights.
- `fontVariant:["tabular-nums"]` on changing numbers.
- Dynamic Type on (`allowFontScaling`); layouts survive XXL; measure with `onLayout`, never animate to fixed heights.

## Navigation and platform

- Native `Stack` per tab, native headers, `headerLargeTitleEnabled` on lists. Never a custom `header`.
- `presentation:"formSheet"` with detents + grabber on iOS (≤3 detents, no grabber on Android). One sheet at a time. `animationMatchesGesture:true` with any custom `animation`.
- Tab switches never animate.
- Floating pill with centre orb is the one documented deviation from NativeTabs. `expo-blur` on iOS; opaque on Android and under Reduce Transparency. Hidden while chatting. Its look follows the ground under it (`tone`): the light chrome material on the light pages; on Notifications' black, whose list scrolls under it, the dark chrome material edged with the dark ground's faint hairline (the dark raised surface when opaque) over a bottom scroll edge (`TabBarEdge`: rows fade into the black as they reach the bar); on Home's band, which holds still, no pill at all.
- Context menus: `Link.Menu` on iOS, ActionSheet on Android. No zeego unless needed.
- Android hardware back: cancel recording, exit edit mode, close sheets.
- Press feedback: same scale on both platforms (custom design, no ripple).
- Copy: iOS title case, Android sentence case; labels keep their name through a flow; errors say how to fix, never apologise.

## Signature: GlassOrb

Skia: the logo's sphere under the prototype's lens (`poc.html` `#liquid`: one displacement per colour, in screen mode, from its map), a soft line round the rim, a soft blue glow beneath; four bars from recorder metering `clamp((dB+60)/60)`, the only thing that moves; ×1.25 armed; veil behind while recording. Everything else stays quiet and system-native.

## Motion gate (`animate-expo`)

1. Name the purpose in one word (feedback, spatial, state, continuity, explanation, delight) or do not animate. 100+/day interactions: no animation.
2. Tool order: Reanimated CSS transition → keyframes → layout animation → shared value + gesture.
3. Only `transform` and `opacity`; translate before scale; never `scale(0)` (start 0.95 + opacity 0); never animate blur or elevation.
4. Springs `{duration, dampingRatio}`: settle 400/1; drag snap-back 400/0.8 + velocity; sheet 300/0.8.
5. Curves: `EASE_OUT bezier(0.23,1,0.32,1)`, `EASE_IN_OUT bezier(0.77,0,0.175,1)`, `EASE_SHEET bezier(0.32,0.72,0,1)`. Never ease-in.
6. Press scale 0.97 over 100–150 ms via `Gesture.Tap`; fly 450 ms ease-out; nothing on tab switch or recycled rows (no `entering` on FlashList rows).
7. `.get()/.set()` (never `.value`), `scheduleOnRN` from `react-native-worklets`, no `setState` in gesture/scroll handlers, `useReducedMotion()`.
8. `CADisableMinimumFrameDurationOnPhone:true` for 120 fps.
9. Every animation listed in `apps/mobile/MOTION.md` with purpose, ingredients and device feel-check. Feel judged only on a release build on device.

## Haptics

| Event | Call |
|---|---|
| Pickers, detents | `selectionAsync` |
| Record start/stop, lift, sheet detent | `impactAsync(Light)` |
| Trash drop | `impactAsync(Medium)` |
| Capture outcome | `notificationAsync(Success|Error)` |

Same frame as the visual, once per action, never on scroll, never alone, never during a LiveKit session.

## Gestures, lists, state

- `Gesture.*` only; `GestureHandlerRootView` at root; `Pressable` (never `TouchableOpacity`); 44×44 pt with `hitSlop`; rubber-banding; dismiss on velocity or distance; visible alternative for every gesture.
- FlashList v2 for data (`getItemType`, memoised items, primitive props, one root callback); ScrollView with `contentInsetAdjustmentBehavior="automatic"` for forms and settings.
- Scroll position never in state. Uncontrolled inputs (`defaultValue` + ref). `useDeferredValue` for filtering. Zustand selectors.
- `{count && …}` banned; strings only inside `<Text>`. Intl hoisted to module scope with Hermes fallbacks. No barrel imports from `@storelah/shared`.
- Clean up every subscription (recorder, Room, listeners, AppState).

## Accessibility

- `accessibilityLabel` on icon-only controls; roles on every pressable; 4.5:1 text contrast; meaning never by colour alone (status tiles carry icon + label).
- Reduced motion and Reduce Transparency respected (`AccessibilityInfo`).
- No timed UI carrying actions (Undo stays until dismissed); job-card failure 8 s is informational only.
- Charts get a text summary. Skeletons immediately. Alerts only for irreversible loss (delete app, delete account).
- AI disclosure on designed views and build output. Mic permission asked on first tap with an honest purpose string.

## Lint rules (`apps/mobile/eslint.config.js`, on top of `eslint-config-expo`)

No hex outside `src/ui/tokens.ts`; no `TouchableOpacity`; no core `Animated`; no `.value` on shared values; no `estimatedItemSize`; no barrel import from `@storelah/shared`.

## Review lens

UI verifiers load `apple-design` (always-load set + `references/cross-platform.md`, ≤12 files) and `react-native-best-practices`. Polish pass (T48) also applies `ios-design-agent-skill` pillars translated to RN.
