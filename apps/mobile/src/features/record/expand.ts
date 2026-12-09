// A preview's Expand (round 93, founder: "expand ... opens that item where it lives, with its manual editor"; board
// `svExpand`): beside Close, the way to edit a row by hand. Round 96 (founder: "its a full width and full height page.
// like a full page. and when goes back it goes to the previous page. instead of the table"): on every screen (Home,
// Notifications, an app's page) it opens the row as its own page over that screen (RowDrawer's RowSheet `page`,
// DrawerShell `page`; "Open in To-do", the board's `aria-label`), and Back, Cancel, Done and the trash close it onto
// exactly where it was opened, never Data.
//
// Before round 96 an Expand away from the row's app left the row here for that app's Data to open in its form once the
// page had landed (useTakeExpanded, AFTER_LAND_MS after its push ended, the board's `pgSkLeft() + 120`); Data still
// takes a row left that way.
import { useEffect } from "react";
import { create } from "zustand";

/** A row left for its app's Data to open in its form. */
type Expanded = { slug: string; table: string; id: string };

const useExpanded = create<{ row: Expanded | null }>()(() => ({ row: null }));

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
