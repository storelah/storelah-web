// The views of the app page under its bar: the Overview (the renderer, over the batch data query), Data (every table's entries, with add, delete and undo: DataTables) and Settings
// (the app's description and colour, AppAbout, then the structure editor: name, columns, components, delete).

import { isLayoutFixed } from "@storelah/shared/templates/spec";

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
  onClaude,
  onData,
}: {
  view: PageView;
  bundle: AppBundle;
  /** The page filters from the route (`?f=`), for the Overview. */
  f?: readonly string[];
  /** Replaces the route's page filters (the filter chips). */
  onFilters?: (f: string[]) => void;
  /** The table Data opens on, from the route (`?table=`). */
  table?: string;
  /** A writable session: the Overview's cards can be moved and deleted; Settings can change the app. */
  canEdit?: boolean;
  /** An Overview tile is in the hand: the page holds still under it. */
  onDragging?: (dragging: boolean) => void;
  /** A template's Settings: Connections' Claude opens the Connect sheet. */
  onClaude?: () => void;
  /** A template's Settings: back to Data on a table, after a save Data's "+" or pencil began. */
  onData?: (table: string) => void;
}) {
  switch (view) {
    case "overview":
      return <Renderer bundle={bundle} f={f} onFilters={onFilters} canEdit={canEdit} onDragging={onDragging} />;
    case "data":
      return <DataTables bundle={bundle} table={table} />;
    case "structure":
      if (isLayoutFixed(bundle.app.config))
        return <TemplateSettings bundle={bundle} canEdit={canEdit} onClaude={onClaude} onData={onData} />;
      return (
        <>
          <AppAbout app={bundle.app} canEdit={canEdit} />
          <StructureView bundle={bundle} canEdit={canEdit} />
        </>
      );
  }
}
