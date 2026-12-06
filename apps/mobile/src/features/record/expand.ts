// A preview's Expand (round 93, founder: "expand ... opens that item where it lives, with its manual editor"; board
// `svExpand`): beside Close, the way to edit a row by hand. On the row's own app page it turns the card into its form
// in place. Anywhere else (Home, Notifications) the card closes and the app opens on the row's table in Data, where the
// row's form opens over it once the page has landed, AFTER_LAND_MS after its push ends or its skeleton goes (the
// board's svExpand: `pgSkLeft() + 120`; round 93's simulator check saw the form open over Home still sliding out): the
// row to open is left here (as Home leaves the states an app page opens with, renderer/tree/store.ts handOff), and Data
// takes it (useTakeExpanded). Opened from Notifications, the app page's back goes back there (AppPage `openedFrom`).
import { usePathname, useRouter } from "expo-router";
import { useEffect } from "react";
import { create } from "zustand";

import { LINKS } from "@/lib/links";

/** A row left for its app's Data to open in its form. */
type Expanded = { slug: string; table: string; id: string };

const useExpanded = create<{ row: Expanded | null }>()(() => ({ row: null }));

/** What Expand does for a row of `slug`'s table `table`: its label, and whether it opens the form in place. */
export type ExpandPlan = { label: string; here: boolean; go: () => void };

/**
 * Expand for row `id` of `slug`'s table `table` (its app called `app`): on that app's own page ("/apps/<slug>"), "Edit"
 * in place (`edit`); elsewhere "Open in <app>", leaving the row for Data and opening the app there.
 */
export function useExpand({
  slug,
  table,
  id,
  app,
  edit,
  close,
}: {
  slug: string;
  table: string;
  id: string;
  app: string;
  edit: () => void;
  close: () => void;
}): ExpandPlan {
  const router = useRouter();
  const path = usePathname();
  const here = path === `/apps/${slug}` || path === `/apps/${encodeURIComponent(slug)}`;
  if (here) return { label: "Edit", here, go: edit };
  return {
    label: `Open in ${app}`,
    here,
    go: () => {
      close();
      useExpanded.setState({ row: { slug, table, id } });
      router.push(LINKS.rowIn(slug, table, path.startsWith("/notifications")));
    },
  };
}

/** How long after the app page lands an Expand's row form opens (the board's svExpand: 120). */
export const AFTER_LAND_MS = 120;

/**
 * Data on `slug`'s `table`: opens the row an Expand left for it in its form (`open`), once, AFTER_LAND_MS after the
 * page has `landed` (AppPage: its push ended).
 */
export function useTakeExpanded(slug: string, table: string, open: (id: string) => void, landed = true) {
  const row = useExpanded((s) => s.row);
  useEffect(() => {
    if (!row || row.slug !== slug || row.table !== table || !landed) return;
    const t = setTimeout(() => {
      useExpanded.setState({ row: null });
      open(row.id);
    }, AFTER_LAND_MS);
    return () => clearTimeout(t);
  }, [row, slug, table, open, landed]);
}
