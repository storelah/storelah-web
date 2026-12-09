// A commitment's preview, opened from Notifications' Coming up (board v111 `SHEETS["n-commit"]`): the shared preview
// card (RowPreview in DrawerShell's floating card, as a row's) with its app's badge and Close on top, its name and
// amount on one line, then its one badge, its day each month (round 97), and View info at the foot's trailing end,
// folding its start and end (preview.ts commitmentView). It changes through Settings, so it has no voice. It reads its
// app's money facts, which Coming up has already read; meanwhile it waits in the preview's shape, and a read that
// fails with nothing kept says so with Try Again, as a row's preview does (RowDrawer's NotLoaded, in a drawer headed by
// its name). Its Expand (round
// 93, board `svExpand` "commit") opens where it lives: its app's Commitments change, as Settings' tile does
// (features/numbers/open-change.ts), on its own sheet.
import { useEffect, useState } from "react";

import { useOpenChange } from "@/features/numbers/open-change";
import { Drawer, DrawerShell } from "@/features/setup/Drawer";
import { useMoneyFacts } from "@/lib/api/queries/money";

import { commitmentView } from "./preview";
import { NotLoaded } from "./RowDrawer";
import { PreviewSkeleton, RowPreview } from "./RowPreview";

/** What Settings' Commitments change opens from: the app's own config (its setup and change rows). */
type ChangeConfig = Parameters<ReturnType<typeof useOpenChange>>[1];

/**
 * The app a commitment belongs to: its slug, its name for the badge, its template for the badge's colour, and its config
 * as the apps list has it, for Expand (none: no Expand).
 */
export type CommitmentApp = { slug: string; name: string; templateSlug: string | null; config?: ChangeConfig };

/** With no folded lines there is nothing for View info to open (a status card's preview). */
export const NOTHING_FOLDED = () => {};

export function CommitmentPreview({
  app,
  id,
  name,
  onClose,
}: {
  app: CommitmentApp;
  id: string;
  /** Its name, as its card says it: the head of what it says when it can't be read. */
  name: string;
  onClose: () => void;
}) {
  const read = useMoneyFacts(app.slug);
  const facts = read.data;
  const row = facts?.commitments.find((c) => c.id === id);
  const openChange = useOpenChange(app.slug);
  const [more, setMore] = useState(false);
  // Gone since Coming up was read (removed in Settings meanwhile): nothing to show.
  useEffect(() => {
    if (facts && !row) onClose();
  }, [facts, row, onClose]);
  if (!facts && read.isError)
    return (
      <DrawerShell onClose={onClose} testID="commitment-sheet">
        <Drawer title={name} onClose={onClose} testID="commitment-drawer">
          <NotLoaded onRetry={() => void read.refetch()} />
        </Drawer>
      </DrawerShell>
    );
  return (
    <DrawerShell onClose={onClose} card testID="commitment-sheet">
      {facts && row ? (
        <RowPreview
          model={commitmentView(row, facts.commitments, facts.state.currency)}
          app={app.name}
          templateSlug={app.templateSlug}
          more={more}
          onMore={() => setMore(!more)}
          onClose={onClose}
          expand={
            app.config
              ? {
                  label: `Open in ${app.name}`,
                  onPress: () => {
                    onClose();
                    openChange("commits", app.config, facts, row.what);
                  },
                }
              : undefined
          }
          testID="commitment-preview"
        />
      ) : (
        <PreviewSkeleton
          app={app.name}
          templateSlug={app.templateSlug}
          onClose={onClose}
          testID="commitment-preview-loading"
        />
      )}
    </DrawerShell>
  );
}
