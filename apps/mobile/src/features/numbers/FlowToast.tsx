// What a change says as she lands back on the app (board `.toast`): one line in the one toast look (ui/Toast.tsx
// ToastPill, 12 corners) over the bar, for 2.2 s; where the change can be taken back, the undo ring at the bottom left
// instead (features/shell/UndoRing.tsx, round 88). While a row's preview card is open over the page, the card's holder
// draws them above the card's dim, over the dock (the board's `.toast` sits over its `.overlay`), and the page's own
// step aside, so a save in the card says it once.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import { create } from "zustand";

import { UndoRing } from "@/features/shell/UndoRing";
import { ToastPill } from "@/ui/Toast";

const TOAST_MS = 2200;

export const useFlowToast = create<{
  message: string | null;
  /** How many row previews are open over the page, each drawing the toast itself (`over`). */
  covered: number;
  /** Whether VoiceOver has heard this message: a toast taking it over (the card closing) doesn't read it again. */
  told: boolean;
  say: (message: string) => void;
  clear: () => void;
}>()((set) => ({
  message: null,
  covered: 0,
  told: false,
  say: (message) => set({ message, told: false }),
  clear: () => set({ message: null }),
}));

/**
 * The toast. `announce: false` for a second one drawn over a sheet (a drawer's), so VoiceOver hears it once, from the
 * page's. `over` for a row preview card's: drawn above its dim and read out, while every other toast steps aside.
 * `ring` where it is drawn in a layer over the dock's own (a sheet's, a preview card's): the undo ring too, `above`
 * where no dock stands at the foot (a sheet: 0). A page's ring is the dock's layer's (app/(tabs)/_layout.tsx).
 */
export function FlowToast({
  announce = true,
  over = false,
  ring,
}: { announce?: boolean; over?: boolean; ring?: { above?: number } } = {}) {
  const message = useFlowToast((s) => s.message);
  const clear = useFlowToast((s) => s.clear);
  const shown = useFlowToast((s) => over || s.covered === 0);
  useEffect(() => {
    if (!over) return;
    useFlowToast.setState((s) => ({ covered: s.covered + 1 }));
    return () => useFlowToast.setState((s) => ({ covered: s.covered - 1 }));
  }, [over]);
  useEffect(() => {
    if (!message || !shown) return;
    if (announce && !useFlowToast.getState().told) {
      useFlowToast.setState({ told: true });
      AccessibilityInfo.announceForAccessibility(message);
    }
    const timer = setTimeout(clear, TOAST_MS);
    return () => clearTimeout(timer);
  }, [message, clear, announce, shown]);
  if (!shown) return null;
  return (
    <>
      {message ? <ToastPill message={message} style={styles.place} testID="flow-toast" /> : null}
      {ring ? <UndoRing above={ring.above} announce={announce} /> : null}
    </>
  );
}

// Over the dock, 112 from the bottom of its box (`.toast`).
const styles = StyleSheet.create({
  place: { position: "absolute", bottom: 112 },
});
