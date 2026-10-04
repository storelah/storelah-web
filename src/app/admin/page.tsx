import { requireAdminPage } from "@/lib/access";
import { listAdminUsers } from "@/lib/admin/users";
import { renderTime } from "./admin-format";
import { UsersTable, type UserListItem } from "./UsersTable";

export const dynamic = "force-dynamic";

/** Admin > Users: everyone who has signed in, what is in their workspace and what their model calls cost. */
export default async function AdminUsersPage() {
  const me = await requireAdminPage();
  const [rows, now] = [await listAdminUsers(), renderTime()];
  // Dates cross to the client component as ISO strings.
  const users: UserListItem[] = rows.map((r) => ({ ...r, joinedAt: r.joinedAt.toISOString(), lastActiveAt: r.lastActiveAt?.toISOString() ?? null }));
  return <UsersTable users={users} meId={me.userId} now={now} />;
}
