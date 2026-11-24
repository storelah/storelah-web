// Settings' "Add" tiles, per template (`poc.html` settingsView, tdSettingsView): which of the app's tables each tile adds
// to, its words, its sticker and the template's tones. A new template plugs in with an entry here; an app of a template
// not listed gets a tile for each table with an add form, under the table's own name.
import { STICKER_TONES, type StickerId, type StickerTones } from "@storelah/shared/brand/stickers";
import { tableDataOf } from "@storelah/shared/templates/data-view";

import type { Collection } from "@/renderer/views";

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

type TemplateTiles = { tiles: readonly AddTile[]; tones?: { light: StickerTones; dark: StickerTones } };

/** By template slug (the app's `templateSlug`). */
export const SETTINGS_ADD_TILES: Readonly<Record<string, TemplateTiles>> = {
  "personal-finance": {
    tiles: [
      { id: "spend", table: "expenses", title: "Spending", sub: "Food and transport", art: "bags" },
      { id: "once", table: "income", title: "Additional income", sub: "A bonus or side job", art: "gift" },
    ],
  },
  todo: {
    tiles: [
      { id: "work", table: "work", sub: "Meetings and tasks", art: "laptop" },
      { id: "personal", table: "personal", sub: "Errands and plans", art: "plant" },
    ],
    // To-do's tiles take To-do's own ramp (`poc.html` .chg.todo); in the dark its lightest and darkest swap.
    tones: STICKER_TONES.todo,
  },
};

/** An app's Add tiles, each with its table: its template's, or one per table with an add form. */
export function addTilesOf(
  templateSlug: string | null | undefined,
  config: unknown,
  collections: readonly Collection[],
): { tiles: (AddTile & { col: Collection })[]; tones?: TemplateTiles["tones"] } {
  const own = templateSlug ? SETTINGS_ADD_TILES[templateSlug] : undefined;
  if (own) {
    const tiles = own.tiles.flatMap((t) => {
      const col = collections.find((c) => c.key === t.table);
      return col ? [{ ...t, col }] : [];
    });
    return { tiles, tones: own.tones };
  }
  const data = tableDataOf(config);
  const tiles = collections.flatMap((col) => {
    const add = data[col.key]?.add;
    if (!add || col.writePolicy === "locked") return [];
    return [{ id: col.key, table: col.key, sub: add.title, art: "puzzle" as const, col }];
  });
  return { tiles };
}
