import { Gutter } from "@payloadcms/ui";
import { UsersPage } from "@/admin-panel/UsersPage";

/**
 * The admin's home (/admin): every user, their workspace and spend; each opens to its page with Simulate account.
 * It replaces Payload's dashboard, which Payload already frames with its nav and header, so no Shell here.
 */
export async function UsersView() {
  return (
    <Gutter>
      <div className="app-view space-y-8 py-8">
        <h1 className="text-3xl font-normal tracking-tight text-ink">Users</h1>
        <UsersPage />
      </div>
    </Gutter>
  );
}
