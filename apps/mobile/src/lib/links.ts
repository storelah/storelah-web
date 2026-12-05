// Routes the shell links to. Typed routes only know the screens the generated route types include, so Settings,
// the app page (a dynamic segment with a query) and Templates keep their casts until they are listed there; the rest
// stay type-checked.
import type { Href } from "expo-router";

const unbuilt = (p: string) => p as Href;

/** The `from` param of an app page opened from Home's sheet (app/(tabs)/apps/_layout.tsx fades it in). */
export const OPENED_FROM_SHEET = "sheet";
/**
 * The `from` param of an app page opened from Notifications (a reminder's card): its back goes back to Notifications,
 * on the tab and at the place it was left, not to Home's poster (AppPage `openedFrom`).
 */
export const OPENED_FROM_NOTIFICATIONS = "notifications";

export const LINKS = {
  /** Home, in the Apps tab. */
  home: unbuilt("/apps"),
  settings: unbuilt("/settings"),
  /** Settings → Connected AIs: connect Claude and other AI apps, see and end their access. */
  connectedAis: unbuilt("/settings/connected-ais"),
  templates: unbuilt("/templates"),
  /** One template's page: its preview and what the reader can do with it. */
  template: (slug: string) => unbuilt(`/templates/${encodeURIComponent(slug)}`),
  /** One screen of a template's setup, by its step's id. */
  setup: (slug: string, step: string) => unbuilt(`/setup/${encodeURIComponent(slug)}/${encodeURIComponent(step)}`),
  /**
   * One screen of a change to an app's numbers, opened from a tile on its Settings. Without a screen, an old link to
   * What's changed? (retired), which opens Settings.
   */
  numbers: (slug: string, screen?: string) =>
    unbuilt(`/numbers/${encodeURIComponent(slug)}${screen ? `/${encodeURIComponent(screen)}` : ""}`),
  /**
   * An app's own screen, on its overview or on `view`; `table` is the table My data opens on (by key), and `add` opens
   * its add drawer.
   */
  app: (slug: string, view?: string, table?: string, add = false) => {
    const q = [
      ...(view && view !== "overview" ? [`view=${encodeURIComponent(view)}`] : []),
      ...(table ? [`table=${encodeURIComponent(table)}`] : []),
      ...(add ? ["add=1"] : []),
    ];
    return unbuilt(`/apps/${encodeURIComponent(slug)}${q.length > 0 ? `?${q.join("&")}` : ""}`);
  },
  /**
   * An app's Data on one table, opened by a preview's Expand (round 93, features/record/expand.ts) with the row's form
   * open; from Notifications, its back goes back there.
   */
  rowIn: (slug: string, table: string, fromNotifications = false) =>
    unbuilt(
      `/apps/${encodeURIComponent(slug)}?view=data&table=${encodeURIComponent(table)}${fromNotifications ? `&from=${OPENED_FROM_NOTIFICATIONS}` : ""}`,
    ),
  /** An app's overview opened from Home's sheet ("Open <app>"): it fades in over Home. */
  appFromSheet: (slug: string) => unbuilt(`/apps/${encodeURIComponent(slug)}?from=${OPENED_FROM_SHEET}`),
  /** An app's overview opened from a Notifications card: back returns to Notifications. */
  appFromNotifications: (slug: string) =>
    unbuilt(`/apps/${encodeURIComponent(slug)}?from=${OPENED_FROM_NOTIFICATIONS}`),
  /** The Notifications tab (app/(tabs)/notifications); storelah://logs still lands there (app/logs.tsx). */
  notifications: unbuilt("/notifications"),
  /** Notifications with one entry scrolled to, highlighted and opened. */
  notificationsEntry: (id: string) => unbuilt(`/notifications?entry=${encodeURIComponent(id)}`),
  /** One Notifications entry in its detail sheet (app/capture/[id].tsx). */
  capture: (id: string) => unbuilt(`/capture/${encodeURIComponent(id)}`),
  /**
   * One entry in its sheet (app/record/[id].tsx): the app, the table (by key) and the entry's id. `dark` draws it on
   * the band's dark ground (opened from Home's band).
   */
  record: (slug: string, table: string, id: string, dark = false) =>
    unbuilt(
      `/record/${encodeURIComponent(id)}?app=${encodeURIComponent(slug)}&table=${encodeURIComponent(table)}${dark ? "&dark=1" : ""}`,
    ),
} as const;
