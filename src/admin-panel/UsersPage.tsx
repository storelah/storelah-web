import { requireAdminPage } from "@/lib/access";
import { listAdminUsers } from "@/lib/admin/users";
import { waitlistCount } from "@/lib/waitlist";
import { renderTime } from "./admin-format";
import { UsersTable, type UserListItem } from "./UsersTable";

/** Admin > Users: everyone who has signed in, what is in their workspace and what their model calls cost. */
export async function UsersPage() {
  const me = await requireAdminPage();
  const [rows, waitlisted] = await Promise.all([listAdminUsers(), waitlistCount()]);
  const now = renderTime();
  // Dates cross to the client component as ISO strings.
  const users: UserListItem[] = rows.map((r) => ({ ...r, joinedAt: r.joinedAt.toISOString(), lastActiveAt: r.lastActiveAt?.toISOString() ?? null }));
  return <UsersTable users={users} waitlisted={waitlisted} meId={me.userId} now={now} />;
}
