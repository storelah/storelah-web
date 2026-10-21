// The views of the app page under its header: the Overview (the renderer, over the batch data query, then "Add
// Component" for a writable session), My data (every table's entries, with add, delete and undo: DataTables) and
// Settings (the structure editor: name, columns, components, publish, delete); Recordings has its own feed.
import type { AppViewName } from "@storelah/shared/app/views";

import { AddComponentButton } from "@/features/design/DesignViewBox";
import { StructureView } from "@/features/structure/StructureView";
import type { AppBundle } from "@/lib/api/queries/apps";
import { Renderer } from "@/renderer/Renderer";

import { DataTables } from "./DataTables";

export function ViewBody({
  view,
  bundle,
  f,
  onFilters,
  table,
  canEdit = false,
  onDragging,
}: {
  view: Exclude<AppViewName, "recordings">;
  bundle: AppBundle;
  /** The page filters from the route (`?f=`), for the Overview. */
  f?: readonly string[];
  /** Replaces the route's page filters (the filter chips). */
  onFilters?: (f: string[]) => void;
  /** The table My data opens on, from the route (`?table=`). */
  table?: string;
  /** A writable session: the Overview ends with "Add Component" (the design sheet); Settings can change the app. */
  canEdit?: boolean;
  /** An Overview tile is in the hand: the page holds still under it. */
  onDragging?: (dragging: boolean) => void;
}) {
  switch (view) {
    case "overview":
      return (
        <>
          <Renderer bundle={bundle} f={f} onFilters={onFilters} canEdit={canEdit} onDragging={onDragging} />
          {canEdit ? <AddComponentButton slug={bundle.app.slug} /> : null}
        </>
      );
    case "data":
      return <DataTables bundle={bundle} table={table} />;
    case "structure":
      return <StructureView bundle={bundle} canEdit={canEdit} />;
  }
}
