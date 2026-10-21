// The app page's views (web AppView.tsx): Overview, My data, Recordings, Settings. The view lives in the route
// (`?view=`), so a deep link opens on it; the page switches between them from its bar's menu (AppHeader.tsx AppMenu).
import { APP_VIEWS, type AppViewName } from "@storelah/shared/app/views";

/** `?view=` as one of the views; anything else (missing, unknown, repeated) is the overview, as on the web. */
export function parseView(raw: string | string[] | undefined): AppViewName {
  return APP_VIEWS.find((v) => v === raw) ?? "overview";
}
