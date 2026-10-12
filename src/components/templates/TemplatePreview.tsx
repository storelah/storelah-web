/**
 * A template's Overview drawn from its spec and made-up entries (sampleRecords), with no database: the template
 * pages and the "publish your app as a template" preview. A template never carries anyone's entries, so this always
 * draws the samples, never the publisher's data.
 *
 * The same components as the real app, with the props the real loaders would give them (src/lib/templates/
 * preview-data.ts), laid out by the same rules (src/components/renderer/bento.ts: the Overview's component types, page
 * order, filter chips above their cards, tile sizes) in the same masonry bento, without dragging (StaticBento), in the
 * app's palette (activeTheme: the chart colours and colour cards, and the accent tokens on the box).
 *
 * - "full": the Overview an app made from the template opens on. Like the app, it leaves out forms and tables (they
 *   live in its My data view). Filter chips are drawn inert.
 * - "thumb": a small picture of the first six cards for a gallery card: laid out at a wide page's width, scaled down,
 *   inert and hidden from assistive tech (the card around it names the template). Charts are drawn as light static
 *   SVG instead of mounting ECharts, so a gallery of thumbs stays cheap.
 *
 * A Server Component; the interactive pieces inside (charts, the bento's packing) are client components.
 */
import type { CSSProperties, ReactNode } from "react";
import { collectionOf, OVERVIEW_TYPES } from "@/lib/registry/components";
import { activeTheme, themeVars } from "@/lib/themes";
import { previewTables, type PreviewTable } from "@/lib/templates/preview-data";
import { sampleRecords } from "@/lib/templates/sample";
import type { TemplateComponent, TemplateSpec } from "@/lib/templates/spec";
import { arrangeOverview, tileOf } from "@/components/renderer/bento";
import { Fit } from "@/components/renderer/Fit";
import { StaticBento, type BentoTile } from "@/components/renderer/SortableBento";
import { viewFor } from "@/components/renderer/views";
import { ScaledBox } from "./ScaledBox";

/** Cards in a thumb, and the width its page is laid out at before it is scaled down. */
const THUMB_CARDS = 6;
const THUMB_WIDTH = 1040;
/** Left out of a thumb: filter chips say little at a thumb's size. */
const THUMB_SKIPS = new Set(["filter_chips"]);

type Comp = TemplateComponent & { id: string };

export function TemplatePreview({ spec, today, variant = "full" }: { spec: TemplateSpec; today: string; variant?: "full" | "thumb" }) {
  const thumb = variant === "thumb";
  const tables = previewTables(spec, sampleRecords(spec, today), today);
  const theme = activeTheme({ color: spec.app.color ?? null, themed: spec.app.themed ?? true });
  const colors = theme?.chart;
  const style = theme ? (Object.fromEntries(themeVars(theme)) as CSSProperties) : undefined;

  // The Overview's components, as the app page shows them (OVERVIEW_TYPES: no forms or tables).
  const overview = spec.components.map((c, i): Comp => ({ ...c, id: `${i}-${c.type}` })).filter((c) => (OVERVIEW_TYPES as string[]).includes(c.type));
  const { shown } = arrangeOverview(overview);
  // A thumb is the top of the page: its first cards, leaving out the chips that only narrow them.
  const comps = thumb ? shown.filter((c) => !THUMB_SKIPS.has(c.type)).slice(0, THUMB_CARDS) : shown;

  const tiles = comps.map((comp): BentoTile => {
    const { size, fit } = tileOf(comp);
    const key = collectionOf(comp.config);
    const table = key ? tables.get(key) : undefined;
    const drawn = table ? draw(comp, table) : <Problem>Unknown table in {comp.title}</Problem>;
    return {
      id: comp.id,
      size,
      className: "flex min-w-0 flex-col [&>*]:grow",
      node: fit ? <Fit width={fit}>{drawn}</Fit> : drawn,
    };
  });

  /** The component through its type's view, with the data its preview computes from the sample entries. */
  function draw(comp: Comp, t: PreviewTable): ReactNode {
    const { col } = t;
    const view = viewFor(comp.type);
    if (!view?.preview) return <Problem>No preview for {comp.type}</Problem>;
    const data = view.preview({ table: t, config: comp.config, today });
    return view.render(data, {
      mode: thumb ? "thumb" : "preview",
      title: comp.title,
      config: comp.config,
      col,
      today,
      colors,
      field: (key) => (key ? col.fields.find((f) => f.key === key) : undefined),
    });
  }

  if (thumb) {
    return (
      <div inert aria-hidden style={style}>
        <ScaledBox width={THUMB_WIDTH} className="aspect-[16/10] w-full">
          <div className="p-4">
            <StaticBento tiles={tiles} columns={4} scaled />
          </div>
        </ScaledBox>
      </div>
    );
  }
  return (
    <div style={style}>
      <StaticBento tiles={tiles} />
    </div>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return <div className="surface p-5 text-sm text-bad">{children}</div>;
}
