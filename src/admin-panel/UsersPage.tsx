import { requireAdminPage } from "@/lib/access";
import { missesByTenant } from "@/lib/admin/misses";
import { listAdminUsers, waitlistCount } from "@/lib/admin/users";
import { renderTime } from "./admin-format";
import { UsersTable, type UserListItem } from "./UsersTable";

/** Admin > Users: everyone who has signed in, what is in their workspace and what their model calls cost. */
export async function UsersPage() {
  const me = await requireAdminPage();
  const [rows, waitlisted, misses] = await Promise.all([listAdminUsers(), waitlistCount(), missesByTenant()]);
  const now = renderTime();
  // Dates cross to the client component as ISO strings.
  const users: UserListItem[] = rows.map((r) => ({
    ...r,
    joinedAt: r.joinedAt.toISOString(),
    lastActiveAt: r.lastActiveAt?.toISOString() ?? null,
    misses: (r.tenantId && misses.get(r.tenantId)) || null,
  }));
  return <UsersTable users={users} waitlisted={waitlisted} meId={me.userId} now={now} />;
}
