# Motion

Every animation in the app (04-DESIGN-SYSTEM.md, "Motion gate"): its purpose in one word, what it is made of, and what to
feel for on a device. Feel is judged only on a release build on a real phone. Values come from `src/ui/motion.ts`.

## Apps grid edit mode (`src/features/apps/EditMode*`)

| Animation             | Purpose  | Ingredients                                                                                                                                     | Feel-check on device                                                                                      |
| --------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Shake while editing   | state    | `rotate` ±1.3°, 140–180 ms per swing (`EASE_IN_OUT`), `withRepeat`, staggered 0–120 ms by index; UI thread. Off under Reduce Motion             | The grid reads as "editable" without looking nervous; cards out of step with each other, never in unison  |
| Lift under the finger | feedback | `scale` 1 → 1.06 with `SPRING_SETTLE`; the card follows `translationX/Y` from `Gesture.Pan().activateAfterLongPress(450)` (150 ms in edit mode) | The lift lands with the light haptic at the hold, not after it; the card stays under the finger at 120 Hz |
| Over the trash        | feedback | card `scale` → 0.55 (`SPRING_SETTLE`), trash `scale` → 1.25 and red; selection haptic on entering, medium haptic on the drop                    | Crossing the trash's edge (padded 28 pt) is felt once, not repeatedly while hovering                      |
| Spring home           | spatial  | `withSpring(0, SPRING_SNAP + velocity)` on release away from the trash, or after the alert is cancelled                                         | A flick carries its momentum into the return; interrupting with a new hold catches the card mid-flight    |
| × badge, menu         | state    | `FadeIn` 150 ms / `FadeOut` 120 ms (opacity only, never from scale 0)                                                                           | Appear with the shake, gone at Done                                                                       |
| Trash bar             | spatial  | `FadeInDown` 250 ms / `FadeOutDown` 200 ms; the tab bar is hidden meanwhile. No entrance under Reduce Motion                                    | Rises from where the tab bar was; the trash is measured once it has settled                               |

## Overview reorder (`src/renderer/SortableBento.tsx`, `ComponentMenu.tsx`)

| Animation   | Purpose  | Ingredients                                                                                                                                                                        | Feel-check on device                                                                                                           |
| ----------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Lift        | feedback | `scale` 1 → 1.03 (`SPRING_SETTLE`) + `LIFT_SHADOW`, translate with the finger after a 500 ms hold; the slot shows a dashed outline. No scale under Reduce Motion                   | The page does not scroll under a held tile (scroll is off while dragging); charts inside the tile do not redraw while it moves |
| Drop ring   | feedback | a 2 pt ring in the app's accent on the tile under the finger, only where a drop would move it (not on a card's own filter chips); selection haptic on entering a new tile          | The ring moves exactly when the finger crosses into another tile, no flicker at the gaps                                       |
| Spring home | spatial  | `withSpring(0, SPRING_SNAP + velocity)` when let go over no ringed tile; dropped on one it is drawn in its new place on the next render, or springs home if the page draws it back | No jump back to the old slot before the new order draws                                                                        |
| Menu        | state    | `FadeIn` 150 ms / `FadeOut` 120 ms                                                                                                                                                 | Opens under the finger at the hold; moving on more than 10 pt closes it                                                        |
