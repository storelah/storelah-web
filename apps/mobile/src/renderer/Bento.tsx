// The Overview's bento grid (web SortableBento's layout; the dragging is SortableBento.tsx, which draws through this). Packs by the
// shared rules (@storelah/shared/layout/bento): the columns pair into lanes, two small tiles in a row share a lane
// side by side, a medium or lone small tile fills its lane, a large one spans every lane.
//
// A phone has one lane of two columns, so the plan is a column of rows: a pair sits side by side and both stretch to
// the taller (flex `stretch`), every other tile fills the row. Wider screens (two lanes) place each run of lane items
// with `bentoPlace` from the tiles' measured heights, so a short tile tucks under a tall one beside it, each item
// positioned in its run's box so that changing lanes never remounts it (Lanes).
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { StyleSheet, View, type LayoutChangeEvent, type ViewStyle } from "react-native";

import { bentoPlace, bentoPlan, type BentoPlace, type BentoPlan, type TileSize } from "@storelah/shared/layout/bento";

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

/**
 * A page of template widgets (Renderer stacksCards): one column, every card full width, `gap` apart. Each card is a
 * tile of the page's registry, so the page can open on it (scroll-anchor.ts); `raised` draws one over the rest (held).
 */
export function Stack({
  tiles,
  gap,
  raised = null,
}: {
  tiles: readonly Pick<BentoTile, "id" | "node">[];
  gap: number;
  raised?: string | null;
}) {
  return (
    <View testID="widget-stack" style={{ gap }}>
      {tiles.map((tile) => (
        <StackItem key={tile.id} id={tile.id} raised={raised === tile.id}>
          {tile.node}
        </StackItem>
      ))}
    </View>
  );
}

function StackItem({ id, raised, children }: { id: string; raised: boolean; children: ReactNode }) {
  const ref = useTileRef(id);
  return (
    <View ref={ref} collapsable={false} testID={`stack-item-${id}`} style={raised ? styles.raised : null}>
      {children}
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
 * Two lanes: each run of lane items (up to a full-width one) is one box, each item placed in it absolutely at the lane
 * and row `bentoPlace` gives it from the measured heights. Full-width items stand alone.
 *
 * Every item of a run stays a child of the same box under the same key, so moving it to the other lane is a change of
 * style, never a remount (as the web's grid, which only restyles its tiles). A remount would measure the tile afresh:
 * its first frame is drawn before its own measurements (a Fit's scale, a custom grid's columns), at another height,
 * and that height would place it back, so the run would swap lanes on every frame. A run shows once its tiles are
 * measured, so its first frame, with every item at the top, is never seen.
 */
function Lanes({ plan, tiles, lift }: { plan: BentoPlan; tiles: BentoTile[]; lift: Lift }) {
  const [heights, setHeights] = useState<Record<string, number>>({});
  const measure = useCallback((id: string, h: number) => {
    setHeights((prev) => (prev[id] !== undefined && Math.abs(prev[id] - h) < 1 ? prev : { ...prev, [id]: h }));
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

  const row = (k: number, style?: ViewStyle) => {
    const item = plan.items[k];
    return (
      <View
        key={item.tiles.map((t) => tiles[t].id).join()}
        testID={style ? `bento-item-${k}` : undefined}
        style={[styles.row, style, lift(item.tiles)]}
      >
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
    const placeOf = (k: number) => places[plan.items[k].tiles[0]];
    const top = Math.min(...seg.items.map((k) => placeOf(k).row));
    const bottom = Math.max(...seg.items.map((k) => placeOf(k).row + placeOf(k).rows));
    const tilesOf = seg.items.flatMap((k) => plan.items[k].tiles);
    const measured = tilesOf.every((t) => heights[tiles[t].id] !== undefined);
    return (
      <View
        key={seg.items.join()}
        testID={`bento-run-${seg.items[0]}`}
        style={[{ height: Math.max(0, bottom - top - BENTO_GAP) }, !measured && styles.unmeasured, lift(tilesOf)]}
      >
        {seg.items.map((k) => row(k, laneBox(placeOf(k), plan.items[k].lanes, plan, top)))}
      </View>
    );
  });
}

/**
 * An item's box in its run: `lanes` lanes wide from its place's lane, `top` the run's first row. Fractions of the
 * run's width less a share of the gaps, so no width has to be measured first.
 */
function laneBox(place: BentoPlace, lanes: number, plan: BentoPlan, top: number): ViewStyle {
  const lane = Math.floor(place.col / plan.width);
  return {
    position: "absolute",
    top: place.row - top,
    left: `${(lane / plan.lanes) * 100}%`,
    width: `${(lanes / plan.lanes) * 100}%`,
    paddingLeft: (BENTO_GAP * lane) / plan.lanes,
    paddingRight: (BENTO_GAP * (plan.lanes - lane - lanes)) / plan.lanes,
  };
}

const styles = StyleSheet.create({
  grid: { gap: BENTO_GAP },
  row: { flexDirection: "row", gap: BENTO_GAP, alignItems: "stretch" },
  unmeasured: { opacity: 0 },
  tile: { minWidth: 0, flexBasis: 0 },
  raised: { zIndex: 10 },
});
