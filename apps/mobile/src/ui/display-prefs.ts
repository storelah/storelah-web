// The system display settings the app answers to (HIG accessibility.md: increased contrast, bold text and reduced
// transparency "have an answer"): Increase Contrast (iOS) / High Contrast Text (Android), Bold Text (iOS) and Reduce
// Transparency (iOS). One native subscription per setting for the whole app, shared by every reader through
// useSyncExternalStore, started by the first reader and stopped by the last.
import { useSyncExternalStore } from "react";
import { AccessibilityInfo, Platform, type AccessibilityChangeEventName } from "react-native";

export type DisplayPrefs = {
  /** iOS Increase Contrast (darker system colours), Android High Contrast Text. */
  increaseContrast: boolean;
  /** iOS Bold Text. The system face follows it on its own; Geist needs the next weight up (see Text). */
  boldText: boolean;
  /** iOS Reduce Transparency: blurs and glass give way to solid fills. Android has no such setting. */
  reduceTransparency: boolean;
};

const OFF: DisplayPrefs = { increaseContrast: false, boldText: false, reduceTransparency: false };

let prefs: DisplayPrefs = OFF;
const listeners = new Set<() => void>();
let stop: (() => void) | null = null;

function update(key: keyof DisplayPrefs, on: boolean) {
  if (prefs[key] === on) return;
  prefs = { ...prefs, [key]: on };
  for (const l of listeners) l();
}

function start(): () => void {
  let live = true;
  const watch = (key: keyof DisplayPrefs, read: () => Promise<boolean>, event: AccessibilityChangeEventName) => {
    read()
      .then((on) => {
        if (live) update(key, on);
      })
      .catch(() => {});
    return AccessibilityInfo.addEventListener(event, (on: boolean) => update(key, on));
  };
  const subs =
    Platform.OS === "ios"
      ? [
          watch("increaseContrast", () => AccessibilityInfo.isDarkerSystemColorsEnabled(), "darkerSystemColorsChanged"),
          watch("boldText", () => AccessibilityInfo.isBoldTextEnabled(), "boldTextChanged"),
          watch(
            "reduceTransparency",
            () => AccessibilityInfo.isReduceTransparencyEnabled(),
            "reduceTransparencyChanged",
          ),
        ]
      : Platform.OS === "android"
        ? [watch("increaseContrast", () => AccessibilityInfo.isHighTextContrastEnabled(), "highTextContrastChanged")]
        : [];
  return () => {
    live = false;
    for (const s of subs) s.remove();
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  stop ??= start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && stop) {
      stop();
      stop = null;
      // The next first reader reads the settings again; keep the last answer until then so nothing flashes.
    }
  };
}

const snapshot = () => prefs;

/** The live display settings. Every reader shares one native subscription. */
export function useDisplayPrefs(): DisplayPrefs {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Tests only: back to the defaults, with no subscription running. */
export function resetDisplayPrefsForTests() {
  stop?.();
  stop = null;
  listeners.clear();
  prefs = OFF;
}
