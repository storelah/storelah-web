"use client";

/**
 * The Overview's bento grid, rearranged by dragging (dnd-kit). The tiles are drawn on the server (Renderer) and handed
 * in as nodes; this only moves them and saves the new order to components.position.
 *
 * A mouse drags as soon as it moves a few pixels. A finger holds first (the same 0.5 s as the component's menu, so a
 * page still scrolls under a swipe): the menu opens, and moving the finger then closes it and drags the tile instead,
 * as on the apps grid. A coded view is an iframe, which keeps its pointer events: it is dragged by its title.
 *
 * While dragging, the tile itself follows the pointer (DragOverlay) and its place in the grid becomes a dashed outline
 * of the same size: where it will land when dropped. The order changes live as the pointer enters another tile and
 * the grid lays itself out again, rather than sliding the tiles by transforms: tiles of different spans in a dense
 * grid do not simply trade places, so only the grid's own layout puts the outline (and the others) where they end up.
 */
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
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

export type BentoTile = { id: string; className: string; node: ReactNode };

/** The tile under the pointer; the keyboard (no pointer) falls back to the nearest one. */
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : closestCenter(args);
};

/** No transforms: the grid itself moves the tiles, since the order is changed live while dragging. */
const reflow = () => null;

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
          {/* A bento grid: 2 columns on a phone, 4 on a wide screen; dense, so small tiles fill the gaps left by larger ones.
              grid-cols-N is minmax(0, 1fr): a wide table scrolls inside its own tile instead of stretching the page. */}
          <div className="grid grid-flow-row-dense grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {ids.map((id) => {
              const tile = byId.get(id);
              return tile ? <Tile key={id} tile={tile} /> : null;
            })}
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

function Tile({ tile }: { tile: BentoTile }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: tile.id });
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      // Translate only: scaling a tile into a neighbour's differently sized slot would squash it mid-drag.
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx(
        tile.className,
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
