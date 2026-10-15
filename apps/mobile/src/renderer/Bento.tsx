// The Overview's bento grid (web SortableBento's layout, without the dragging: that is edit mode, T36). Packs by the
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

export type BentoTile = { id: string; size: TileSize; node: ReactNode };

/** The gap between tiles, both ways. */
export const BENTO_GAP = SPACE.md;
/** From this width the grid has four columns (two lanes), as the web's wide layout. */
export const WIDE_MIN = 700;

/** The grid's columns for a width: two on a phone (one lane), four from WIDE_MIN. */
export function bentoColumns(width: number): 2 | 4 {
  return width >= WIDE_MIN ? 4 : 2;
}

export function Bento({ tiles, columns = 2 }: { tiles: BentoTile[]; columns?: 2 | 4 }) {
  // The plan depends only on the order and sizes, so it is keyed by them, not by the tiles' nodes.
  const sizes = tiles.map((t) => t.size).join("");
  const plan = useMemo(() => bentoPlan(sizes.split("") as TileSize[], columns), [sizes, columns]);
  return (
    <View testID="bento" style={styles.grid}>
      {plan.lanes === 1 ? <Rows plan={plan} tiles={tiles} /> : <Lanes plan={plan} tiles={tiles} />}
    </View>
  );
}

/** One tile's box: its share of the row by column span. */
function Tile({ tile, span, onLayout }: { tile: BentoTile; span: number; onLayout?: (e: LayoutChangeEvent) => void }) {
  return (
    <View testID={`bento-tile-${tile.id}`} onLayout={onLayout} style={[styles.tile, { flex: span }]}>
      {tile.node}
    </View>
  );
}

function Rows({ plan, tiles }: { plan: BentoPlan; tiles: BentoTile[] }) {
  return plan.items.map((item, i) => (
    <View key={item.tiles.map((t) => tiles[t].id).join()} testID={`bento-row-${i}`} style={styles.row}>
      {item.tiles.map((t) => (
        <Tile key={tiles[t].id} tile={tiles[t]} span={plan.spans[t]} />
      ))}
    </View>
  ));
}

/**
 * Two lanes: each run of lane items (up to a full-width one) is a row of lane columns, each item in the lane
 * `bentoPlace` gives it from the measured heights (1 until measured: left to right). Full-width items stand alone.
 */
function Lanes({ plan, tiles }: { plan: BentoPlan; tiles: BentoTile[] }) {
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
      <View key={item.tiles.map((t) => tiles[t].id).join()} style={styles.row}>
        {item.tiles.map((t) => (
          <Tile
            key={tiles[t].id}
            tile={tiles[t]}
            span={plan.spans[t]}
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
    return (
      <View key={seg.items.join()} style={styles.row}>
        {lanes.map((items, l) => (
          <View key={l} style={styles.lane}>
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
});
