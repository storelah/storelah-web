/**
 * The views of an app page. Shared by the server page (reads `?view=`) and the client view switcher.
 * Names are written for the person using the app, not for the builder:
 *   overview    what the app shows (cards, charts, calendar)
 *   data        the entries themselves: one plain table per collection, every field, with Add entry
 *   recordings  what was said or typed into this app
 *   structure   how the app is put together (tables, columns, components)
 */
export const APP_VIEWS = ["overview", "data", "recordings", "structure"] as const;
export type AppViewName = (typeof APP_VIEWS)[number];

export const APP_VIEW_LABELS: Record<AppViewName, string> = {
  overview: "Overview",
  data: "My data",
  recordings: "Recordings",
  structure: "Structure",
};
