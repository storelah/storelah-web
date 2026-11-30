import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useMemo } from "react";

import type { AppViewName } from "@storelah/shared/app/views";

import { AppPage, parseView } from "@/features/app/AppPage";
import { enterFrom, type PageDir } from "@/features/app/pages";
import { OPENED_FROM_NOTIFICATIONS } from "@/lib/links";

// storelah://apps/<slug>?view=<overview|data|structure>&f=<filter>&table=<key>&add=1 lands here on that view (an old
// `recordings` link opens the Overview). The
// view and the Overview's page filters (`f`, repeatable) stay in the route, so the overview keeps a clean URL as on the
// web; `table` is the table Data opens on, dropped on a change of view so it applies once, and `add` opens its add drawer.
// A swipe or a dot to another app (board round 50) changes `slug` in place, on the same view: the same screen, so back
// still goes Home, with a fresh page for the app (keyed by its slug) that slides in from the side it came from. `from`
// says where it was opened: from Notifications (`from=notifications`) its back goes back there, else Home.
export default function AppScreen() {
  const router = useRouter();
  const { slug, view, f, table, add, from } = useLocalSearchParams<{
    slug: string;
    view?: string;
    f?: string | string[];
    table?: string;
    add?: string;
    from?: string;
  }>();
  const filters = useMemo(() => (f == null ? [] : typeof f === "string" ? [f] : f), [f]);
  const onView = useCallback(
    (next: AppViewName) =>
      router.setParams({ view: next === "overview" ? undefined : next, table: undefined, add: undefined }),
    [router],
  );
  const onAdded = useCallback(() => router.setParams({ add: undefined }), [router]);
  const onPage = useCallback(
    (to: string, dir: PageDir | null) => {
      if (dir) enterFrom(to, dir);
      router.setParams({ slug: to, f: undefined, table: undefined, add: undefined });
    },
    [router],
  );
  // The filter chips rewrite `f` in place (no new screen), as the web's chips replace the URL.
  const onFilters = useCallback(
    (next: string[]) => router.setParams({ f: next.length > 0 ? next : undefined }),
    [router],
  );
  return (
    <AppPage
      key={typeof slug === "string" ? slug : ""}
      slug={typeof slug === "string" ? slug : ""}
      view={parseView(view)}
      onView={onView}
      f={filters}
      onFilters={onFilters}
      table={typeof table === "string" ? table : undefined}
      add={add === "1"}
      onAdded={onAdded}
      onPage={onPage}
      openedFrom={from === OPENED_FROM_NOTIFICATIONS ? "notifications" : "home"}
    />
  );
}
