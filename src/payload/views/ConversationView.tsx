import type { AdminViewServerProps } from "payload";
import { ConversationPage } from "@/admin-panel/costs/ConversationPage";
import { asPromise, segment, Shell } from "./Shell";

/** /admin/costs/conversations/:id: one voice conversation's cost by component and by step, and its sampled calls. */
export async function ConversationView(props: AdminViewServerProps) {
  return (
    <Shell props={props} title="Conversation">
      <ConversationPage params={asPromise({ id: segment(props, 2) })} />
    </Shell>
  );
}
