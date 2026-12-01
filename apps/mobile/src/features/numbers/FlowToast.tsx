// What a change says as she lands back on the app (board `.toast`): one line in the one toast look (ui/Toast.tsx
// ToastPill, 12 corners) over the bar, for 2.2 s, or 4 s when it offers Undo. While a row's preview card is open over
// the page, the card's holder draws it above the card's dim, over the dock (the board's `.toast` sits over its
// `.overlay`), and the page's own steps aside, so a save in the card says it once.
import { useEffect } from "react";
import { AccessibilityInfo, StyleSheet } from "react-native";
import { create } from "zustand";

import { ToastPill } from "@/ui/Toast";

const TOAST_MS = 2200;
export const UNDO_MS = 4000;

export const useFlowToast = create<{
  message: string | null;
  undo: (() => void) | null;
  /** How many row previews are open over the page, each drawing the toast itself (`over`). */
  covered: number;
  /** Whether VoiceOver has heard this message: a toast taking it over (the card closing) doesn't read it again. */
  told: boolean;
  say: (message: string, undo?: () => void) => void;
  clear: () => void;
}>()((set) => ({
  message: null,
  undo: null,
  covered: 0,
  told: false,
  say: (message, undo) => set({ message, undo: undo ?? null, told: false }),
  clear: () => set({ message: null, undo: null }),
}));

/**
 * The toast. `announce: false` for a second one drawn over a sheet (a drawer's), so VoiceOver hears it once, from the
 * page's. `over` for a row preview card's: drawn above its dim and read out, while every other toast steps aside.
 */
export function FlowToast({ announce = true, over = false }: { announce?: boolean; over?: boolean } = {}) {
  const message = useFlowToast((s) => s.message);
  const undo = useFlowToast((s) => s.undo);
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
    const timer = setTimeout(clear, undo ? UNDO_MS : TOAST_MS);
    return () => clearTimeout(timer);
  }, [message, undo, clear, announce, shown]);
  if (!message || !shown) return null;
  return (
    <ToastPill
      message={message}
      onUndo={
        undo
          ? () => {
              undo();
              clear();
            }
          : undefined
      }
      style={styles.place}
      testID="flow-toast"
      undoTestID="flow-toast-undo"
    />
  );
}

// Over the dock, 112 from the bottom of its box (`.toast`).
const styles = StyleSheet.create({
  place: { position: "absolute", bottom: 112 },
});
