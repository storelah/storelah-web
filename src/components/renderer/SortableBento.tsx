"use client";

/**
 * The Overview's bento grid, rearranged by dragging (dnd-kit). The tiles are drawn on the server (Renderer) and handed
 * in as nodes; this only moves them and saves the new order to components.position.
 *
 * A mouse drags as soon as it moves a few pixels. A finger holds first (the same 0.5 s as the component's menu, so a
 * page still scrolls under a swipe): the menu opens, and moving the finger then closes it and drags the tile instead,
 * as on the apps grid.
 *
 * While dragging, the tile itself follows the pointer (DragOverlay) and its place in the grid becomes a dashed outline
 * of the same size: where it will land when dropped. The order changes live as the pointer enters another tile and
 * the grid lays itself out again, rather than sliding the tiles by transforms: tiles of different spans in a dense
 * grid do not simply trade places, so only the grid's own layout puts the outline (and the others) where they end up.
 *
 * Masonry without holes: each tile keeps its own height instead of stretching to the tallest in its row, and the
 * tiles pack into lanes (bento.ts, bentoPlan / bentoPlace: a phone has one lane of two columns, a wide screen two), so
 * a short tile tucks under another beside a tall one and no column is left with a gap. The grid's rows are ROW_PX
 * tall; once the tiles have measured themselves, each is placed at its row and column (useBentoPack), and a tile that
 * closes a lane above a full-width one, or at the end, stretches down to meet the others. Plain CSS grid, so every
 * browser lays it out the same (CSS masonry itself is not shipped yet). Until then (the server's HTML) the grid lays
 * out as an ordinary one, with the same column spans.
 */
import { useRouter } from "next/navigation";
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  MeasuringStrategy,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragOverEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cx } from "@/components/ui";
import { bentoPlace, bentoPlan, type TileSize } from "./bento";

/** A tile: its size (bento.ts tileOf) sets its column span; `className` styles its box. */
export type BentoTile = { id: string; size: TileSize; className: string; node: ReactNode };

/** The tile under the pointer; the keyboard (no pointer) falls back to the nearest one. */
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : closestCenter(args);
};

/** No transforms: the grid itself moves the tiles, since the order is changed live while dragging. */
const reflow = () => null;

/** The masonry row unit: a tile's height is rounded up to this, so its slack at the bottom is under 2px. */
const ROW_PX = 2;

/** Tells every open ComponentMenu to close: the hold that opened it has turned into a drag. */
export const DRAG_EVENT = "component-drag";

export function SortableBento({ slug, tiles }: { slug: string; tiles: BentoTile[] }) {
  const router = useRouter();
  // The order as last dragged; a refresh from the server (new or removed tiles) starts over from its order.
  const [moved, setMoved] = useState<{ base: BentoTile[]; ids: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The drag under way: the order it started from and the order so far.
  const [drag, setDrag] = useState<{ active: string; start: string[]; ids: string[] } | null>(null);
  const lastOver = useRef<string | null>(null);
  const dndId = useId();
  const byId = new Map(tiles.map((t) => [t.id, t]));
  const saved = moved?.base === tiles ? moved.ids : tiles.map((t) => t.id);
  const ids = drag?.ids ?? saved;
  const shown = ids.flatMap((id) => byId.get(id) ?? []);
  // Packed again whenever the order changes (live while dragging) or a tile comes or goes.
  const grid = useBentoPack(shown.map((t) => `${t.id}:${t.size}`).join());
  const spans = fallbackSpans(shown);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 500, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function onDragOver({ active, over }: DragOverEvent) {
    const target = over ? String(over.id) : null;
    // Only on entering a new tile: after the grid reflows the pointer may sit on the swapped tile, which must not swap back.
    if (!target || target === lastOver.current || target === active.id) return;
    lastOver.current = target;
    setDrag((d) => d && { ...d, ids: arrayMove(d.ids, d.ids.indexOf(String(active.id)), d.ids.indexOf(target)) });
  }

  async function onDragEnd() {
    const done = drag;
    setDrag(null);
    lastOver.current = null;
    if (!done || done.ids.join() === done.start.join()) return;
    const before = moved;
    setMoved({ base: tiles, ids: done.ids });
    setError(null);
    const res = await fetch(`/api/apps/${encodeURIComponent(slug)}/components/order`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: done.ids }),
    });
    if (!res.ok) {
      setMoved(before);
      setError("The new order could not be saved.");
      return;
    }
    router.refresh();
  }

  const active = drag?.active ?? null;

  return (
    <>
      <DndContext
        // A fixed id, so the accessibility ids dnd-kit renders match between the server and the browser.
        id={dndId}
        sensors={sensors}
        collisionDetection={underPointer}
        // Tiles move as the grid reflows mid-drag: measure them again every time.
        measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        onDragStart={({ active }) => {
          lastOver.current = null;
          setDrag({ active: String(active.id), start: saved, ids: saved });
        }}
        onDragOver={onDragOver}
        onDragCancel={() => {
          setDrag(null);
          lastOver.current = null;
        }}
        onDragMove={({ delta }) => Math.hypot(delta.x, delta.y) > 10 && window.dispatchEvent(new Event(DRAG_EVENT))}
        onDragEnd={() => void onDragEnd()}
      >
        <SortableContext items={ids} strategy={reflow}>
          {/* A bento grid: 2 columns on a phone, 4 on a wide screen, packed by useBentoPack.
              grid-cols-N is minmax(0, 1fr): a wide table scrolls inside its own tile instead of stretching the page. */}
          <div ref={grid} className={bentoGridClass()}>
            {shown.map((tile, i) => (
              <Tile key={tile.id} tile={tile} spans={spans[i]} />
            ))}
          </div>
        </SortableContext>
        {/* Sized by dnd-kit to the tile's own box; the card inside stretches to fill it as it does in the grid. */}
        <DragOverlay>
          {active && byId.get(active) ? (
            <div className="flex h-full cursor-grabbing flex-col rounded-[var(--radius-lg)] shadow-[0_18px_40px_-16px_rgb(0_0_0/0.3)] [&>*>*]:grow">
              {byId.get(active)!.node}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
      {error && <p className="mt-3 text-center text-xs text-bad">{error}</p>}
    </>
  );
}

/**
 * The bento grid's classes: 2 columns on a phone, 4 on a wide screen (or `columns` at every width, for a scaled-down
 * picture of the page). Dense, so the ordinary grid before packing has few gaps; packing places every tile itself.
 */
export function bentoGridClass(columns?: 4) {
  return cx("grid grid-flow-row-dense gap-3 sm:gap-4", columns === 4 ? "grid-cols-4" : "grid-cols-2 lg:grid-cols-4");
}

/**
 * The column spans before packing (the server's HTML), as CSS variables: `--span` on a phone, `--span-lg` on a wide
 * screen. The same spans packing gives, so only the rows move when it runs.
 */
function fallbackSpans(tiles: BentoTile[]): CSSProperties[] {
  const sizes = tiles.map((t) => t.size);
  const [phone, wide] = [bentoPlan(sizes, 2).spans, bentoPlan(sizes, 4).spans];
  return tiles.map((_, i) => ({ "--span": phone[i], "--span-lg": wide[i] }) as CSSProperties);
}
const SPAN_CLASS = "col-span-(--span) lg:col-span-(--span-lg)";
const SPAN_CLASS_OF_4 = "col-span-(--span-lg)";

/**
 * Packs the tiles of the grid it returns a ref for (its children with `data-size`) as hole-free masonry (bento.ts): spans first, since a tile's
 * height depends on its width; then each tile's own height (its box at `align-self: start`, without the stretch of
 * the last pack); then every tile's row, column and, where it closes a lane, the height it stretches to. Set on the
 * elements directly, before paint. Again when a tile or the grid resizes (a card's data streams in, the window
 * narrows), a frame later so the observer never loops on its own change. `layout`: measure the layout box
 * (offsetHeight) rather than the drawn one, for a grid inside a CSS transform (scaled).
 */
function useBentoPack(key: string, layout = false): RefObject<HTMLDivElement | null> {
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    const pack = () => {
      const tiles = [...el.children].filter((c): c is HTMLElement => c instanceof HTMLElement && !!c.dataset.size);
      const style = getComputedStyle(el);
      const columns = style.gridTemplateColumns.split(" ").filter(Boolean).length;
      const gap = parseFloat(style.columnGap) || 0;
      const plan = bentoPlan(tiles.map((t) => t.dataset.size as TileSize), columns);
      el.style.gridAutoRows = `${ROW_PX}px`;
      el.style.rowGap = "0px";
      tiles.forEach((t, i) => {
        t.style.gridColumn = `span ${plan.spans[i]}`;
        t.style.gridRow = "";
        t.style.minHeight = "";
      });
      const rows = tiles.map((t) => Math.ceil(((layout ? t.offsetHeight : t.getBoundingClientRect().height) + gap) / ROW_PX));
      bentoPlace(plan, rows).forEach((p, i) => {
        const t = tiles[i];
        t.style.gridColumn = `${p.col + 1} / span ${p.span}`;
        t.style.gridRow = `${p.row + 1} / span ${p.rows}`;
        t.style.minHeight = `${p.rows * ROW_PX - gap}px`;
      });
    };
    pack();
    let frame = 0;
    const sizes = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(pack);
    });
    sizes.observe(el);
    for (const c of el.children) sizes.observe(c);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
    };
  }, [key, layout]);
  return grid;
}

/**
 * The same bento, still: the tiles in the order given, packed the same way, nothing to drag or save. For pictures of a
 * page (a template's preview). `columns`: 4 at every width (a scaled-down page); default the page's own 2 / 4.
 */
export function StaticBento({ tiles, columns, scaled }: { tiles: BentoTile[]; columns?: 4; scaled?: boolean }) {
  const grid = useBentoPack(tiles.map((t) => `${t.id}:${t.size}`).join(), scaled);
  const spans = fallbackSpans(tiles);
  return (
    <div ref={grid} className={bentoGridClass(columns)}>
      {tiles.map((tile, i) => (
        <div key={tile.id} data-size={tile.size} style={spans[i]} className={cx(tile.className, columns === 4 ? SPAN_CLASS_OF_4 : SPAN_CLASS, "self-start")}>
          {tile.node}
        </div>
      ))}
    </div>
  );
}

function Tile({ tile, spans }: { tile: BentoTile; spans: CSSProperties }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tile.id });

  return (
    <div
      ref={setNodeRef}
      data-size={tile.size}
      {...attributes}
      {...listeners}
      // Translate only: scaling a tile into a neighbour's differently sized slot would squash it mid-drag. Its row,
      // column and stretch are set by useBentoPack, outside React.
      style={{ ...spans, transform: CSS.Translate.toString(transform), transition }}
      className={cx(
        tile.className,
        SPAN_CLASS,
        // Its own height, not its row's: packing measures it, then stretches it (min-height) where it closes a lane.
        "self-start",
        "touch-manipulation outline-none focus-visible:rounded-[var(--radius-lg)] focus-visible:ring-4 focus-visible:ring-surface-2",
        // The dragged tile keeps its footprint here, hidden (the card is two levels down, under ComponentMenu's display:
        // contents), under a dashed outline: the spot it is dropped into.
        "relative",
        isDragging && "[&>*>*]:invisible",
      )}
    >
      {tile.node}
      {isDragging && <div aria-hidden className="absolute inset-0 rounded-[var(--radius-lg)] border-2 border-dashed border-line-strong bg-surface/50" />}
    </div>
  );
}
