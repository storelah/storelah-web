import type { AdminViewServerProps } from "payload";
import { UsagePage } from "@/admin-panel/usage/UsagePage";
import { asPromise, Shell } from "./Shell";

/** /admin/usage: tokens and cost by period, flow (app building vs data ingestion), model and user (daily rollup), and the recent errors & samples of the debug log. */
export async function UsageView(props: AdminViewServerProps) {
  return (
    <Shell props={props} title="Usage">
      <UsagePage searchParams={asPromise((props.searchParams ?? {}) as Record<string, string | string[] | undefined>)} />
    </Shell>
  );
}
