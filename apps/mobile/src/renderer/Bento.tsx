// The Overview's bento grid (web SortableBento's layout; the dragging is SortableBento.tsx, which draws through this). Packs by the
// shared rules (@storelah/shared/layout/bento): the columns pair into lanes, two small tiles in a row share a lane
// side by side, a medium or lone small tile fills its lane, a large one spans every lane.
//
// A phone has one lane of two columns, so the plan is a column of rows: a pair sits side by side and both stretch to
// the taller (flex `stretch`), every other tile fills the row. Wider screens (two lanes) place each run of lane items
// with `bentoPlace` from the tiles' measured heights, so a short tile tucks under a tall one beside it.
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent } from "react-native";

import { bentoPlace, bentoPlan, type BentoPlan, type TileSize } from "@storelah/shared/layout/bento";

import { SPACE } from "@/ui/tokens";

import { useTileRef } from "./tile-registry";

export type BentoTile = { id: string; size: TileSize; node: ReactNode };

/** The gap between tiles, both ways. */
export const BENTO_GAP = SPACE.md;
/** From this width the grid has four columns (two lanes), as the web's wide layout. */
export const WIDE_MIN = 700;

/** The grid's columns for a width: two on a phone (one lane), four from WIDE_MIN. */
export function bentoColumns(width: number): 2 | 4 {
  return width >= WIDE_MIN ? 4 : 2;
}

export function Bento({
  tiles,
  columns = 2,
  raised = null,
}: {
  tiles: BentoTile[];
  columns?: 2 | 4;
  /** A tile drawn over the rest (one being dragged): every box around it is lifted above its siblings. */
  raised?: string | null;
}) {
  // The plan depends only on the order and sizes, so it is keyed by them, not by the tiles' nodes.
  const sizes = tiles.map((t) => t.size).join("");
  const plan = useMemo(() => bentoPlan(sizes.split("") as TileSize[], columns), [sizes, columns]);
  const lift = (indexes: number[]) => (raised && indexes.some((t) => tiles[t].id === raised) ? styles.raised : null);
  return (
    <View testID="bento" style={styles.grid}>
      {plan.lanes === 1 ? (
        <Rows plan={plan} tiles={tiles} lift={lift} />
      ) : (
        <Lanes plan={plan} tiles={tiles} lift={lift} />
      )}
    </View>
  );
}

type Lift = (indexes: number[]) => typeof styles.raised | null;

/** One tile's box: its share of the row by column span. */
function Tile({
  tile,
  span,
  lifted = false,
  onLayout,
}: {
  tile: BentoTile;
  span: number;
  lifted?: boolean;
  onLayout?: (e: LayoutChangeEvent) => void;
}) {
  const ref = useTileRef(tile.id);
  return (
    <View
      ref={ref}
      collapsable={false}
      testID={`bento-tile-${tile.id}`}
      onLayout={onLayout}
      style={[styles.tile, { flex: span }, lifted && styles.raised]}
    >
      {tile.node}
    </View>
  );
}

function Rows({ plan, tiles, lift }: { plan: BentoPlan; tiles: BentoTile[]; lift: Lift }) {
  return plan.items.map((item, i) => (
    <View
      key={item.tiles.map((t) => tiles[t].id).join()}
      testID={`bento-row-${i}`}
      style={[styles.row, lift(item.tiles)]}
    >
      {item.tiles.map((t) => (
        <Tile key={tiles[t].id} tile={tiles[t]} span={plan.spans[t]} lifted={lift([t]) !== null} />
      ))}
    </View>
  ));
}

/**
 * Two lanes: each run of lane items (up to a full-width one) is a row of lane columns, each item in the lane
 * `bentoPlace` gives it from the measured heights (1 until measured: left to right). Full-width items stand alone.
 */
function Lanes({ plan, tiles, lift }: { plan: BentoPlan; tiles: BentoTile[]; lift: Lift }) {
  const [heights, setHeights] = useState<Record<string, number>>({});
  const measure = useCallback((id: string, h: number) => {
    setHeights((prev) => (Math.abs((prev[id] ?? 0) - h) < 1 ? prev : { ...prev, [id]: h }));
  }, []);
  const places = bentoPlace(
    plan,
    tiles.map((t) => Math.round((heights[t.id] ?? 0) + BENTO_GAP)),
  );

  const segments: { full: boolean; items: number[] }[] = [];
  plan.items.forEach((item, k) => {
    const full = item.lanes === plan.lanes;
    const last = segments.at(-1);
    if (!full && last && !last.full) last.items.push(k);
    else segments.push({ full, items: [k] });
  });

  const row = (k: number) => {
    const item = plan.items[k];
    return (
      <View key={item.tiles.map((t) => tiles[t].id).join()} style={[styles.row, lift(item.tiles)]}>
        {item.tiles.map((t) => (
          <Tile
            key={tiles[t].id}
            tile={tiles[t]}
            span={plan.spans[t]}
            lifted={lift([t]) !== null}
            onLayout={(e) => measure(tiles[t].id, e.nativeEvent.layout.height)}
          />
        ))}
      </View>
    );
  };

  return segments.map((seg) => {
    if (seg.full) return row(seg.items[0]);
    const lanes = Array.from({ length: plan.lanes }, (_, l) =>
      seg.items
        .filter((k) => Math.floor(places[plan.items[k].tiles[0]].col / plan.width) === l)
        .sort((a, b) => places[plan.items[a].tiles[0]].row - places[plan.items[b].tiles[0]].row),
    );
    const tilesOf = (items: number[]) => items.flatMap((k) => plan.items[k].tiles);
    return (
      <View key={seg.items.join()} style={[styles.row, lift(tilesOf(seg.items))]}>
        {lanes.map((items, l) => (
          <View key={l} style={[styles.lane, lift(tilesOf(items))]}>
            {items.map(row)}
          </View>
        ))}
      </View>
    );
  });
}

const styles = StyleSheet.create({
  grid: { gap: BENTO_GAP },
  row: { flexDirection: "row", gap: BENTO_GAP, alignItems: "stretch" },
  lane: { flex: 1, gap: BENTO_GAP, minWidth: 0 },
  tile: { minWidth: 0, flexBasis: 0 },
  raised: { zIndex: 10 },
});
