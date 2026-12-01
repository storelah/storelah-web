// Home following a capture (`poc.html` v70 micGlide): once a capture's app is decided (its card's last stage, "Saving
// to To-do"), Home glides to that app under the floating card, which stays where it is; only once the entry is saved is
// the card set down in the app's list (JobCardStack, TodayCard). This is the pure half: which app, and whether Home may
// come forward for it. HomeScreen does the gliding.
import { cardStage } from "@storelah/shared/capture/capture-stage";
import type { CaptureCard } from "@storelah/shared/capture/queue-core";

import { cardAppSlug } from "@/features/capture/JobCardStack";

/** A capture made longer ago than this is not followed: one sent late from the outbox takes Home nowhere. */
export const FOLLOW_WITHIN_MS = 3 * 60_000;

/**
 * The app Home glides to for `card`, or null: only for a capture made here and now (since `since`, not reported late,
 * within FOLLOW_WITHIN_MS), once its app is decided or it is saved, and never for one that ended without a save.
 */
export function followSlug(card: CaptureCard, since: number, now: number): string | null {
  if (card.late || card.createdAt < since || now - card.createdAt > FOLLOW_WITHIN_MS) return null;
  if (card.state === "failed" || cardStage(card) < 2) return null;
  return cardAppSlug(card);
}

/** What Home needs of its navigation to come forward: its stack, the tabs above it, and the shell above those. */
type Nav = {
  getState?: () => { index?: number; routes?: readonly { name: string }[] } | undefined;
  dispatch: (action: { type: string }) => void;
  getParent?: () => Nav | undefined;
  navigate?: (name: string) => void;
  isFocused?: () => boolean;
};

/** Whether the tabs have Notifications in front. */
export function onNotifications(tabs: Nav | undefined): boolean {
  const state = tabs?.getState?.();
  return state?.routes?.[state.index ?? 0]?.name === "notifications";
}

/**
 * Brings Home to the front for a capture it follows: from a page pushed over it (an app's page) the stack pops back to
 * it. Never from Notifications (round 75: a capture spoken there stays there, its scroll kept; the card goes and a toast
 * says where it was saved, JobCardStack) nor from a screen over the tabs (Settings, a sheet): there it stays where it
 * is and says so (false). `focused`: Home is already in front.
 */
export function bringHomeForward(navigation: Nav, focused: boolean): boolean {
  if (focused) return true;
  const tabs = navigation.getParent?.();
  const shell = tabs?.getParent?.();
  if (shell?.isFocused && !shell.isFocused()) return false;
  if (onNotifications(tabs)) return false;
  if ((navigation.getState?.()?.index ?? 0) > 0) navigation.dispatch({ type: "POP_TO_TOP" });
  tabs?.navigate?.("apps");
  return true;
}
