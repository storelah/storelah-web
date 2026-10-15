// Ending a session on this device (03-ARCHITECTURE.md "Offline capture outbox": sign-out warns and wipes; account
// delete wipes outbox, files, kv, query cache). The signed-in user's capture outbox (features/capture/queue.ts)
// plugs in through registerOutbox: its rows and recordings are counted for the warning and wiped here.
import type { QueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { Alert } from "react-native";

import { withdrawConsent } from "../consent";
import { kv } from "../kv";
import { useBuildModelStore } from "../../store/build-model";
import { useLogsVisit } from "../../store/logs-visit";
import { usePendingStore } from "../../store/pending";
import { signOutAndReset } from "./session";

export type OutboxSeam = {
  /** Captures on this device that have not reached the server yet. */
  pendingCount: () => number | Promise<number>;
  /** Deletes the queued captures and their files. */
  wipe: () => void | Promise<void>;
};

const NO_OUTBOX: OutboxSeam = { pendingCount: () => 0, wipe: () => {} };
let outbox: OutboxSeam = NO_OUTBOX;

/** Lets the outbox report and wipe its rows on sign-out. Returns the unregister. */
export function registerOutbox(seam: OutboxSeam): () => void {
  outbox = seam;
  return () => {
    if (outbox === seam) outbox = NO_OUTBOX;
  };
}

/** A two-button Alert as a promise: true when the destructive action is chosen. */
export function confirmDestructive(title: string, message: string, action: string): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: action, style: "destructive", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** A one-button informational Alert as a promise: resolves when it is dismissed. */
export function inform(title: string, message: string): Promise<void> {
  return new Promise((resolve) => {
    Alert.alert(title, message, [{ text: "OK", onPress: () => resolve() }], {
      cancelable: true,
      onDismiss: () => resolve(),
    });
  });
}

/** Wipes the outbox, retrying once. A failure is logged and returned, never swallowed. */
async function wipeOutbox(): Promise<boolean> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      await outbox.wipe();
      return true;
    } catch (e) {
      if (attempt === 2) console.error("Capture outbox wipe failed", e);
    }
  }
  return false;
}

/**
 * Wipes what the last user left on this device, in this order: the outbox, the session cookie and the query cache
 * (signOutAndReset keeps the me observer attached so the next sign-in reaches it), then consent and the per-user kv
 * keys. The onboarding flag is about the device, not the user, so it stays. When the outbox could not be wiped the
 * session still ends, and the user is told their captures are still on this phone.
 */
export async function endSession(queryClient: QueryClient): Promise<void> {
  const wiped = await wipeOutbox();
  // The session and the me cache go first. Withdrawing consent while me still holds the departing user would flip the
  // session to needsConsent and show the consent screen for the whole sign-out round trip, where Agree would write the
  // old user's consent back.
  await signOutAndReset(queryClient);
  withdrawConsent();
  // The Logs and build-model stores read their kv keys once at load; reset them too, or the next account starts from
  // this one's last visit and model pick.
  kv.remove("storelah:logsVisit");
  useLogsVisit.setState({ lastVisit: null });
  useBuildModelStore.getState().forget();
  usePendingStore.getState().clear();
  if (!wiped) {
    await inform(
      "Captures Not Removed",
      "Some captures couldn't be deleted from this phone. Delete and reinstall Storelah to remove them.",
    );
  }
}

/** The warning text, or null when nothing is waiting. A count that cannot be read still warns. */
async function pendingWarning(): Promise<string | null> {
  let pending: number;
  try {
    pending = await outbox.pendingCount();
  } catch (e) {
    console.error("Capture outbox count failed", e);
    return "Some captures may not have uploaded yet. Signing out deletes them from this phone.";
  }
  if (pending <= 0) return null;
  const what = pending === 1 ? "1 capture hasn't" : `${pending} captures haven't`;
  return `${what} uploaded yet. Signing out deletes ${pending === 1 ? "it" : "them"} from this phone.`;
}

/**
 * Sign out. Captures still waiting to upload would be lost, so they are the one case that asks first.
 * Resolves false when the user kept their session.
 */
export async function signOut(queryClient: QueryClient): Promise<boolean> {
  const warning = await pendingWarning();
  if (warning && !(await confirmDestructive("Sign Out?", warning, "Sign Out"))) return false;
  await endSession(queryClient);
  router.replace("/sign-in");
  return true;
}
