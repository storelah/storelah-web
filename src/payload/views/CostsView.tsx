import type { AdminViewServerProps } from "payload";
import { CostsPage } from "@/admin-panel/costs/CostsPage";
import { asPromise, Shell } from "./Shell";

/** /admin/costs: USD per user and per conversation over a period, the averages behind them, and the export. */
export async function CostsView(props: AdminViewServerProps) {
  return (
    <Shell props={props} title="Costs">
      <CostsPage searchParams={asPromise((props.searchParams ?? {}) as Record<string, string | string[] | undefined>)} />
    </Shell>
  );
}
