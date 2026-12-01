// Settings' "Add" tiles, per template (`poc.html` settingsView, tdSettingsView): which of the app's tables each tile adds
// to, its words and its sticker. A new template plugs in with an entry here; an app of a template not listed gets a tile
// for each table with an add form, under the table's own name.
import { tableDataOf } from "@storelah/shared/templates/data-view";

import type { Collection } from "@/renderer/views";
import type { StickerId } from "@/ui/Sticker";

export type AddTile = {
  /** Its testID's end: `settings-add-<id>`. */
  id: string;
  /** The table it adds to, by key. */
  table: string;
  /** Its name; else the table's. */
  title?: string;
  sub: string;
  art: StickerId;
};

/** By template slug (the app's `templateSlug`). */
export const SETTINGS_ADD_TILES: Readonly<Record<string, readonly AddTile[]>> = {
  "personal-finance": [
    { id: "spend", table: "expenses", title: "Spending", sub: "Food and transport", art: "bags" },
    { id: "once", table: "income", title: "Additional income", sub: "A bonus or side job", art: "gift" },
  ],
  todo: [
    { id: "work", table: "work", sub: "Meetings and tasks", art: "laptop" },
    { id: "personal", table: "personal", sub: "Errands and plans", art: "plant" },
  ],
};

/** An app's Add tiles, each with its table: its template's, or one per table with an add form. */
export function addTilesOf(
  templateSlug: string | null | undefined,
  config: unknown,
  collections: readonly Collection[],
): (AddTile & { col: Collection })[] {
  const own = templateSlug ? SETTINGS_ADD_TILES[templateSlug] : undefined;
  if (own) {
    return own.flatMap((t) => {
      const col = collections.find((c) => c.key === t.table);
      return col ? [{ ...t, col }] : [];
    });
  }
  const data = tableDataOf(config);
  return collections.flatMap((col) => {
    const add = data[col.key]?.add;
    if (!add || col.writePolicy === "locked") return [];
    return [{ id: col.key, table: col.key, sub: add.title, art: "puzzle" as const, col }];
  });
}
