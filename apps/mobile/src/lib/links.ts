// Routes the shell links to. Settings (T35), Build (T29), an app (T29) and Templates have no screens yet and typed
// routes only know built screens, so those are cast to Href until their screens land; built routes stay type-checked.
import type { Href } from "expo-router";

const unbuilt = (p: string) => p as Href;

export const LINKS = {
  settings: unbuilt("/settings"),
  build: unbuilt("/build"),
  templates: unbuilt("/templates"),
  onboarding: "/onboarding" satisfies Href,
  /** An app's own screen. */
  app: (slug: string) => unbuilt(`/apps/${encodeURIComponent(slug)}`),
  /** The Build screen with a starter picked. */
  buildFrom: (template: string) => unbuilt(`/build?template=${encodeURIComponent(template)}`),
  /** The Build screen reopening a conversation. */
  chat: (id: string) => unbuilt(`/build?c=${encodeURIComponent(id)}`),
} as const;
