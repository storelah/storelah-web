// What "the window has focus" and "back online" mean on a phone, for TanStack Query. Its defaults listen for the
// browser's visibilitychange and online events, which React Native never fires, so refetchOnWindowFocus and
// refetchOnReconnect did nothing: a screen kept mounted (the Apps grid, an app page left open in its stack, the session
// gate's me query) went on drawing what it fetched first. The web renders its pages afresh on each navigation and
// refreshes captures when the tab comes back; these two listeners are the app's counterpart.
import { focusManager, onlineManager } from "@tanstack/react-query";
import * as Network from "expo-network";
import { AppState } from "react-native";

/**
 * Coming back to the app counts as focus, so every mounted query that is stale refetches (a day-old `today`, an app
 * built or deleted on the web). Only a real departure counts, the rule LogsFeed uses: iOS goes "inactive" without
 * leaving the foreground (Control Center, a call banner, Face ID, a half swipe into the switcher), and returning from
 * that refetches nothing. Leaving the app always passes through "background", which also pauses retries meanwhile.
 */
export function listenForFocus(): void {
  focusManager.setEventListener((setFocused) => {
    let away = AppState.currentState === "background";
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        away = true;
        setFocused(false);
      } else if (state === "active" && away) {
        away = false;
        setFocused(true);
      }
    });
    return () => sub.remove();
  });
}

/** Online means a connection that is not known to be cut off (iOS reports reachability late, as null, at first). */
export function isOnline(state: Network.NetworkState): boolean {
  return state.isConnected === true && state.isInternetReachable !== false;
}

/**
 * What the query client runs with for these listeners to work as meant (app/_layout.tsx). networkMode "always": being
 * offline does not hold a request paused, waiting for a connection; it goes out and fails as before, so screens show
 * their own offline banners and retry prompts. That mode turns refetchOnReconnect off by default, so it is turned back
 * on: a query that failed offline is read again when the connection comes back.
 */
export const LIFECYCLE_QUERY_DEFAULTS = { networkMode: "always", refetchOnReconnect: true } as const;
export const LIFECYCLE_MUTATION_DEFAULTS = { networkMode: "always" } as const;

/** A connection coming back refetches what is mounted and stale, a query that failed offline among them. */
export function listenForNetwork(): void {
  onlineManager.setEventListener((setOnline) => {
    // The listener only hears changes, so a launch without a connection is read once: otherwise the manager would
    // still think it online, and the connection arriving would not count as coming back. A change heard first wins.
    let heard = false;
    const sub = Network.addNetworkStateListener((state) => {
      heard = true;
      setOnline(isOnline(state));
    });
    Network.getNetworkStateAsync()
      .then((state) => {
        if (!heard) setOnline(isOnline(state));
      })
      .catch(() => {});
    return () => sub.remove();
  });
}

/** Wires both; called once, before the query client mounts. */
export function listenForAppLifecycle(): void {
  listenForFocus();
  listenForNetwork();
}
