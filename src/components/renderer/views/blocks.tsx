/**
 * blocks: a card drawn from catalogue blocks on the phone. The web draws its `summary` as one plain card, in the
 * WidgetFallback style: no pagers, no calendar, no second renderer (docs/architecture/template-foundation.md section 3,
 * "Web"). Its data is the same the phone gets from the data route.
 */
import { bindSummary } from "@storelah/shared/blocks/bind";
import type { BlocksData } from "@storelah/shared/records/component-data";
import { Stat } from "@/components/ui";
import { loadBlocks } from "@/lib/blocks-data";
import { defineView } from "./view";

export const blocksView = defineView<"blocks", BlocksData>("blocks", {
  skeleton: () => ({ lines: 2 }),
  load: (ctx) => loadBlocks(ctx),
  render: (data, { title, config }) => {
    const { figure, caption, over } = bindSummary(config.summary, { now: data?.now, read: data?.reads });
    return <Stat label={title} value={<span className={over ? "text-bad" : undefined}>{figure || "–"}</span>} sub={caption} />;
  },
});
