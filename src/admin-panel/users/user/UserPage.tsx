import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, Empty } from "@/components/ui";
import { requireAdminPage } from "@/lib/access";
import { auditAbout } from "@/lib/admin/audit";
import { missesByTenant } from "@/lib/admin/misses";
import { MISS_WINDOWS, missRate } from "@/lib/admin/misses-shape";
import { getAdminUser, spendByModel } from "@/lib/admin/users";
import { formatDateTime } from "@/lib/format";
import { ago, count, money, percent } from "../../admin-format";
import { Avatar } from "../../UsersTable";
import { SimulateBox } from "./SimulateBox";

const ACTIONS: Record<string, string> = { simulate_start: "Started simulating", simulate_end: "Ended simulation" };

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5 text-sm">
      <dt className="text-ink-3">{label}</dt>
      <dd className="min-w-0 truncate text-right text-ink tabular-nums">{children}</dd>
    </div>
  );
}

/** One user: their details, spend per model, the audit trail about them, and "Simulate account" at the side. */
export async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireAdminPage();
  const { id } = await params;
  const user = await getAdminUser(decodeURIComponent(id));
  if (!user) notFound();
  const [models, audit] = [await spendByModel(user.id), await auditAbout(user.id)];
  const misses = user.tenantId ? (await missesByTenant(user.tenantId)).get(user.tenantId) : undefined;

  return (
    <div className="space-y-6">
      <Link href="/admin" className="text-sm text-ink-2 hover:text-ink">
        ← All users
      </Link>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <div className="surface flex flex-wrap items-center gap-5 p-6">
            <Avatar name={user.name} email={user.email} image={user.image} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-lg tracking-tight text-ink">
                <span className="truncate">{user.name || user.email}</span>
                <Chip tone={user.role === "admin" ? "ink" : "neutral"}>{user.role === "admin" ? "Admin" : "User"}</Chip>
                <Chip tone={user.admitted ? "ok" : "warn"}>{user.admitted ? "Let in" : "Not let in"}</Chip>
              </p>
              <p className="truncate text-sm text-ink-2">{user.email}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ["Apps", count(user.apps)],
              ["Entries", count(user.entries)],
              ["Chats", count(user.conversations)],
              ["Model spend", money(user.cost)],
            ].map(([label, value]) => (
              <div key={label} className="surface p-5">
                <p className="text-xs text-ink-3">{label}</p>
                <p className="mt-1 text-2xl tracking-tight text-ink tabular-nums">{value}</p>
              </div>
            ))}
          </div>

          <section className="surface p-6">
            <h2 className="mb-2 text-base tracking-tight text-ink">Details</h2>
            <dl className="divide-y divide-line">
              <Row label="Joined">{formatDateTime(user.joinedAt)}</Row>
              <Row label="Last active">{user.lastActiveAt ? `${formatDateTime(user.lastActiveAt)} (${ago(user.lastActiveAt.toISOString()).toLowerCase()})` : "Never"}</Row>
              <Row label="Model calls">
                {count(user.calls)} calls · {count(user.tokens)} tokens
              </Row>
              <Row label="Capture misses">
                {misses && misses.captured > 0
                  ? MISS_WINDOWS.map((w) => {
                      const rate = missRate(misses.misses[w.key], misses.captured);
                      return `${count(misses.misses[w.key])} in ${w.label}${rate == null ? "" : ` (${percent(rate)})`}`;
                    }).join(" · ") + ` of ${count(misses.captured)} captured`
                  : "Nothing captured yet"}
              </Row>
              <Row label="Workspace">{user.tenantId ? <code className="font-mono text-xs">{user.tenantId}</code> : "Not created yet (first visit)"}</Row>
              <Row label="User id">
                <code className="font-mono text-xs">{user.id}</code>
              </Row>
            </dl>
          </section>

          <section className="surface p-6">
            <h2 className="mb-3 text-base tracking-tight text-ink">Spend by model</h2>
            {models.length === 0 ? (
              <p className="text-sm text-ink-3">No model calls logged yet.</p>
            ) : (
              <dl className="divide-y divide-line">
                {models.map((m) => (
                  <Row key={m.model} label={m.model}>
                    {money(m.cost, m.currency)} · {count(m.tokens)} tok · {count(m.calls)} calls
                  </Row>
                ))}
              </dl>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="text-base tracking-tight text-ink">Admin activity</h2>
            {audit.length === 0 ? (
              <Empty>No admin has acted on this account.</Empty>
            ) : (
              <ul className="surface divide-y divide-line px-6">
                {audit.map((a) => {
                  const reason = typeof a.detail?.reason === "string" ? a.detail.reason : null;
                  const by = a.adminId === me.userId ? "You" : (a.adminName ?? "A removed admin");
                  const about = a.targetUserId === user.id ? "this account" : "another account";
                  return (
                    <li key={a.id} className="py-3 text-sm">
                      <p className="text-ink">
                        {by} · {ACTIONS[a.action] ?? a.action} ({about})
                      </p>
                      {reason && <p className="text-ink-2">“{reason}”</p>}
                      <p className="text-xs text-ink-3">
                        {formatDateTime(a.at)}
                        {a.ip ? ` · ${a.ip}` : ""}
                        {a.userAgent ? ` · ${a.userAgent.slice(0, 60)}` : ""}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <aside className="lg:sticky lg:top-24 lg:self-start">
          <SimulateBox
            userId={user.id}
            name={user.name || user.email}
            disabledReason={user.id === me.userId ? "This is your own account; there is nothing to simulate." : undefined}
          />
        </aside>
      </div>
    </div>
  );
}
