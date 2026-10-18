// Where each Overview tile is drawn, for a page that scrolls to one (the app page opens on the card Home's sheet was
// showing: features/app/scroll-anchor.ts). Bento's tiles register their views here when a registry is provided;
// without one (Home's glance, the design preview) nothing is kept.
import { createContext, useCallback, useContext } from "react";
import type { View } from "react-native";

/** Tile views by component id. */
export type TileRegistry = Map<string, View>;

export const TileRegistryContext = createContext<TileRegistry | null>(null);

/** A ref for the tile of component `id`: kept in the nearest registry while it is drawn. */
export function useTileRef(id: string): (view: View | null) => void {
  const registry = useContext(TileRegistryContext);
  return useCallback(
    (view: View | null) => {
      if (!registry) return;
      if (view) registry.set(id, view);
      else registry.delete(id);
    },
    [registry, id],
  );
}
