import type { AdminViewServerProps } from "payload";
import { UserPage } from "@/admin-panel/users/user/UserPage";
import { asPromise, segment, Shell } from "./Shell";

/** /admin/users/:id: one user's details, spend per model, audit trail and Simulate account. */
export async function UserView(props: AdminViewServerProps) {
  return (
    <Shell props={props} title="User">
      <UserPage params={asPromise({ id: segment(props, 1) })} />
    </Shell>
  );
}
