// cost_per_use: what each use of a fixed cost came to this period ("RM 12.50" a visit out of a RM 200 month), with
// the days used in grey under it ("16 visits"); before the first use the figure is the cost itself and the line says
// "No visits yet". The cost is in the config's own currency: no field holds it.
import { costPerUse, usesText } from "@storelah/shared/widgets/derive";

import { StatCard } from "../../blocks";
import { fmtFor } from "../format";
import type { KindProps } from "./types";

export function CostPerUseKind({ cfg, data, ctx, look, title }: KindProps<"cost_per_use">) {
  const fmt = fmtFor({ type: "currency", options: { currency: cfg.currency } });
  const cost = cfg.cost ?? 0;
  const value = costPerUse(cost, data.used) ?? cost;
  return (
    <StatCard
      title={title}
      value={fmt.full(value)}
      unit={look.unit}
      subtitle={usesText(data.used, cfg.dayLabel)}
      bare={look.bare}
      testID={`widget-${ctx.componentId}`}
    />
  );
}
