import type { AdminViewServerProps } from "payload";
import { CallPage } from "@/admin-panel/usage/call/CallPage";
import { asPromise, segment, Shell } from "./Shell";

/** /admin/usage/:id: one model call, its request's other calls, and the payload sent and returned. */
export async function CallView(props: AdminViewServerProps) {
  return (
    <Shell props={props} title="Model call">
      <CallPage params={asPromise({ id: segment(props, 1) })} />
    </Shell>
  );
}
