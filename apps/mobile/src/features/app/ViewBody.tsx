// The views of the app page under its bar: the Overview (the renderer, over the batch data query, then "Add
// Component" for a writable session), Data (every table's entries, with add, delete and undo: DataTables) and Settings
// (the app's description and colour, AppAbout, then the structure editor: name, columns, components, publish, delete).

import { isLayoutFixed } from "@storelah/shared/templates/spec";

import { AddComponentButton } from "@/features/design/DesignViewBox";
import { StructureView } from "@/features/structure/StructureView";
import { TemplateSettings } from "@/features/structure/TemplateSettings";
import type { AppBundle } from "@/lib/api/queries/apps";
import { Renderer } from "@/renderer/Renderer";

import { AppAbout } from "./AppHeader";
import type { PageView } from "./AppPage";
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
  view: PageView;
  bundle: AppBundle;
  /** The page filters from the route (`?f=`), for the Overview. */
  f?: readonly string[];
  /** Replaces the route's page filters (the filter chips). */
  onFilters?: (f: string[]) => void;
  /** The table Data opens on, from the route (`?table=`). */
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
          {canEdit && !isLayoutFixed(bundle.app.config) ? <AddComponentButton slug={bundle.app.slug} /> : null}
        </>
      );
    case "data":
      return <DataTables bundle={bundle} table={table} />;
    case "structure":
      if (isLayoutFixed(bundle.app.config)) return <TemplateSettings bundle={bundle} canEdit={canEdit} />;
      return (
        <>
          <AppAbout app={bundle.app} canEdit={canEdit} />
          <StructureView bundle={bundle} canEdit={canEdit} />
        </>
      );
  }
}
