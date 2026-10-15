// Routes the shell links to. Build and Templates (T43) have no screens yet and typed routes only know built screens, so
// those are cast to Href until their screens land; built routes stay type-checked. Settings (T27) and the app page
// (T29, a dynamic segment with a query) keep their casts until the generated route types include them.
import type { Href } from "expo-router";

const unbuilt = (p: string) => p as Href;

export const LINKS = {
  settings: unbuilt("/settings"),
  build: unbuilt("/build"),
  templates: unbuilt("/templates"),
  chats: "/chats" satisfies Href,
  onboarding: "/onboarding" satisfies Href,
  /** An app's own screen, on its overview or on `view`. */
  app: (slug: string, view?: string) =>
    unbuilt(
      `/apps/${encodeURIComponent(slug)}${view && view !== "overview" ? `?view=${encodeURIComponent(view)}` : ""}`,
    ),
  /** One Logs entry in its detail sheet (app/capture/[id].tsx). */
  capture: (id: string) => unbuilt(`/capture/${encodeURIComponent(id)}`),
  /** The key to the icons a Logs row can lead with (app/capture/legend.tsx). */
  logsLegend: unbuilt("/capture/legend"),
  /** The Build screen with a starter picked. */
  buildFrom: (template: string) => unbuilt(`/build?template=${encodeURIComponent(template)}`),
  /** The Build screen reopening a conversation. */
  chat: (id: string) => unbuilt(`/build?c=${encodeURIComponent(id)}`),
} as const;
