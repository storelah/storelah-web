// Settings › Appearance: System (the default), Light or Dark (founder, 1 Dec). The choice is kept per device in kv
// ("storelah:appearance", never cleared on sign-out) and read synchronously when this module loads, so app/_layout.tsx
// applies it before the first frame. It is applied to the whole app with React Native's Appearance.setColorScheme, which
// sets every window's interface style on iOS (UIKit then draws alerts, menus, pickers, the keyboard and the native
// headers' materials in it) and the night mode on Android. "System" clears the override, so the app follows the phone
// live, Auto switching at sunset included (HIG dark-mode.md: an app-specific setting is the exception, System the rule).
// app.config.ts must say `userInterfaceStyle: "automatic"`, or iOS pins the app light and System can't follow.
import { useSyncExternalStore } from "react";
import { Appearance, useColorScheme } from "react-native";

import { kv } from "@/lib/kv";

export type AppearanceChoice = "system" | "light" | "dark";
export type Scheme = "light" | "dark";

/** The choices in the order Settings lists them, with their words. */
export const APPEARANCE_CHOICES: readonly { value: AppearanceChoice; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const isChoice = (v: unknown): v is AppearanceChoice => v === "system" || v === "light" || v === "dark";

function readStored(): AppearanceChoice {
  const stored = kv.get("storelah:appearance");
  return isChoice(stored) ? stored : "system";
}

let choice: AppearanceChoice = readStored();
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** The person's choice, as stored. */
export function getAppearance(): AppearanceChoice {
  return choice;
}

/** Hands `next` (the stored choice by default) to the system. Called once at start-up and on every change. */
export function applyAppearance(next: AppearanceChoice = choice): void {
  Appearance.setColorScheme(next === "system" ? "unspecified" : next);
}

/** Stores a new choice, applies it and tells every screen that reads it. */
export function setAppearance(next: AppearanceChoice): void {
  if (next === choice) return;
  choice = next;
  kv.set("storelah:appearance", next);
  applyAppearance(next);
  listeners.forEach((l) => l());
}

/** The stored choice, live (Settings' row shows it). */
export function useAppearance(): AppearanceChoice {
  return useSyncExternalStore(subscribe, getAppearance, getAppearance);
}

/**
 * The scheme the app is drawn in: the choice, or the phone's own with System. It reads the choice as well as the system's
 * scheme, so a screen redraws on a change in the same frame even before the system's appearance event arrives.
 */
export function useScheme(): Scheme {
  const system = useColorScheme();
  const chosen = useAppearance();
  if (chosen !== "system") return chosen;
  return system === "dark" ? "dark" : "light";
}
