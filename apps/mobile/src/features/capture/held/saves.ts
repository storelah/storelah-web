// Held entries saving in the background after a choice in the "Which app?" drawer (save.ts), by capture: what their
// dock card and Notifications row say meanwhile. Kept apart from the saver so the rows read it without the network layer.
import { create } from "zustand";

import { NOTIFICATION_STATUS, type NotificationState } from "@storelah/shared/logs/notification";

export type HeldSave = {
  state: "saving" | "saved" | "failed";
  /** The app it is going to ("Saved to Money"). */
  appName: string;
  /** Sends the same save again (a failed one's "Try again"). */
  retry: () => void;
};

type HeldSaves = { saves: Record<string, HeldSave> };

export const useHeldSaves = create<HeldSaves>()(() => ({ saves: {} }));

/** How long "Saved to Money" stays on the row before it reads as the app's name alone. */
export const SAVED_STAY_MS = 4000;

export function putHeldSave(captureId: string, save: HeldSave | null) {
  useHeldSaves.setState((s) => {
    const saves = { ...s.saves };
    if (save) saves[captureId] = save;
    else delete saves[captureId];
    return { saves };
  });
}

/** How a row reads while its save runs and just after: its mark's state and its words, as a Notifications row has them. */
export function heldSaveLine(save: HeldSave): { state: NotificationState; text: string } {
  switch (save.state) {
    case "saving":
      return { state: "working", text: NOTIFICATION_STATUS.working };
    case "saved":
      return { state: "filed", text: `Saved to ${save.appName}` };
    default:
      return { state: "failed", text: NOTIFICATION_STATUS.failed };
  }
}
