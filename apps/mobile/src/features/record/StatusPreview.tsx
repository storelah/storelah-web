// A status reminder's preview (round 93, board `SHEETS["n-stat"]`): a Notifications card about an app's figure ("RM 108
// over plan so far", over or near today's limit) opens in place, as every card does, never leaving the page on a tap.
// The shared preview card (RowPreview in DrawerShell's floating card): its app's badge, Expand and Close on top, its
// words as the title, and its figure under them when the words don't already say it. It can't be changed, so it has no
// foot; Expand goes where Home's message goes, its app's page.
import { DrawerShell } from "@/features/setup/Drawer";

import { NOTHING_FOLDED } from "./CommitmentPreview";
import type { RowViewModel } from "./preview";
import { RowPreview } from "./RowPreview";

/** The card's words, with its figure as a line only when the words don't hold it. */
export function statusView(title: string, figure: string): RowViewModel {
  const said = !figure || title.includes(figure);
  return {
    title,
    amount: "",
    done: null,
    rows: said ? [] : [{ label: "Figure", text: figure, late: false }],
    badges: [],
    more: [],
  };
}

export function StatusPreview({
  app,
  templateSlug,
  title,
  figure,
  onExpand,
  onClose,
}: {
  /** Its app's name, on the badge and in Expand's label ("Open in Expenses"). */
  app: string;
  templateSlug: string | null;
  title: string;
  /** The card's right end ("RM 108"); "" for none. */
  figure: string;
  onExpand: () => void;
  onClose: () => void;
}) {
  return (
    <DrawerShell onClose={onClose} card testID="status-sheet">
      <RowPreview
        model={statusView(title, figure)}
        app={app}
        templateSlug={templateSlug}
        more={false}
        onMore={NOTHING_FOLDED}
        onClose={onClose}
        expand={{ label: `Open in ${app}`, onPress: onExpand }}
        testID="status-preview"
      />
    </DrawerShell>
  );
}
