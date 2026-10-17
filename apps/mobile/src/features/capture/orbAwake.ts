// Whether the capture orb can be seen: false while a root screen or sheet (Settings, Build, a capture's detail) covers
// the tabs, so its light holds still until they are back (GlassOrb `awake`).
//
// Read by the orb itself (DockOrb, drawn in the tab bar, where the navigation context is the tabs' own route in the
// root stack), never by the tabs layout: a focus change that re-rendered app/(tabs)/_layout.tsx, and with it the Tabs
// navigator, landed in the same frame as a dismissTo("/apps/<slug>") from Build and dropped the app screen it was
// opening, leaving the Apps grid. Here only the orb re-renders.
import { useIsFocused } from "expo-router";

export function useOrbAwake(): boolean {
  return useIsFocused();
}
