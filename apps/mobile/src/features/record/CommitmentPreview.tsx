// A commitment's preview, opened from Notifications' Coming up (board v111 `SHEETS["n-commit"]`): the shared preview
// card (RowPreview in DrawerShell's floating card, as a row's) with its app's badge and Close on top, its name and
// amount on one line, then its day, start and end as badges (preview.ts commitmentView). It changes through Settings,
// so it has no Edit, no voice and no foot, and nothing folds under View info. It reads its app's money facts, which
// Coming up has already read; meanwhile it waits in the preview's shape.
import { useEffect } from "react";

import { DrawerShell } from "@/features/setup/Drawer";
import { useMoneyFacts } from "@/lib/api/queries/money";

import { commitmentView } from "./preview";
import { PreviewSkeleton, RowPreview } from "./RowPreview";

/** The app a commitment belongs to: its slug, its name for the badge, its template for the badge's colour. */
export type CommitmentApp = { slug: string; name: string; templateSlug: string | null };

/** With no folded lines there is nothing for View info to open. */
const NOTHING_FOLDED = () => {};

export function CommitmentPreview({ app, id, onClose }: { app: CommitmentApp; id: string; onClose: () => void }) {
  const facts = useMoneyFacts(app.slug).data;
  const row = facts?.commitments.find((c) => c.id === id);
  // Gone since Coming up was read (removed in Settings meanwhile): nothing to show.
  useEffect(() => {
    if (facts && !row) onClose();
  }, [facts, row, onClose]);
  return (
    <DrawerShell onClose={onClose} card testID="commitment-sheet">
      {facts && row ? (
        <RowPreview
          model={commitmentView(row, facts.commitments, facts.state.currency)}
          app={app.name}
          templateSlug={app.templateSlug}
          more={false}
          onMore={NOTHING_FOLDED}
          onClose={onClose}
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
