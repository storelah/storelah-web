// Routes the shell links to. Build has no screen yet and typed routes only know built screens, so it is cast to Href
// until its screen lands; built routes stay type-checked. Settings (T27), the app page (T29, a dynamic segment with a
// query) and Templates (T43) keep their casts until the generated route types include them.
import type { Href } from "expo-router";

const unbuilt = (p: string) => p as Href;

export const LINKS = {
  settings: unbuilt("/settings"),
  build: unbuilt("/build"),
  templates: unbuilt("/templates"),
  /** One template's page: its preview and what the reader can do with it. */
  template: (slug: string) => unbuilt(`/templates/${encodeURIComponent(slug)}`),
  chats: "/chats" satisfies Href,
  onboarding: "/onboarding" satisfies Href,
  /** An app's own screen, on its overview or on `view`. */
  app: (slug: string, view?: string) =>
    unbuilt(
      `/apps/${encodeURIComponent(slug)}${view && view !== "overview" ? `?view=${encodeURIComponent(view)}` : ""}`,
    ),
  /** The Build screen with a starter picked. */
  buildFrom: (template: string) => unbuilt(`/build?template=${encodeURIComponent(template)}`),
  /** The Build screen reopening a conversation. */
  chat: (id: string) => unbuilt(`/build?c=${encodeURIComponent(id)}`),
} as const;
