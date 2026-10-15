// Routes the shell links to. Settings (T35) and Build (T29) have no screens yet and typed routes only know built
// screens, so those two are cast to Href until their screens land; built routes stay type-checked.
import type { Href } from "expo-router";

const unbuilt = (p: string) => p as Href;

export const LINKS = {
  settings: unbuilt("/settings"),
  build: unbuilt("/build"),
  onboarding: "/onboarding" satisfies Href,
} as const;
