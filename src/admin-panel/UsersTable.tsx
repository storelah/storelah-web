"use client";

/**
 * The admin users list: search by name or email and sort, all in the browser (the list is every user, already
 * loaded with its figures in one query). A row opens that user's page, where "Simulate account" lives.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { Chip, Empty, cx } from "@/components/ui";
import { DEFAULT_MISS_WINDOW, MISS_WINDOWS, missRate, totalMisses, type MissCounts, type MissWindow } from "@/lib/admin/misses-shape";
import type { AdminUserRow } from "@/lib/admin/users";
import { ago, count, initial, money, percent } from "./admin-format";

/** `misses`: their captures' misses per window; null before their workspace exists. */
export type UserListItem = Omit<AdminUserRow, "joinedAt" | "lastActiveAt"> & { joinedAt: string; lastActiveAt: string | null; misses: MissCounts | null };

const SORTS = {
  active: { label: "Last active", by: (u: UserListItem) => (u.lastActiveAt ? Date.parse(u.lastActiveAt) : 0) },
  joined: { label: "Newest", by: (u: UserListItem) => Date.parse(u.joinedAt) },
  spend: { label: "Spend", by: (u: UserListItem) => u.cost },
  entries: { label: "Entries", by: (u: UserListItem) => u.entries },
  misses: { label: "Misses", by: (u: UserListItem, w: MissWindow) => u.misses?.misses[w] ?? 0 },
  apps: { label: "Apps", by: (u: UserListItem) => u.apps },
  name: { label: "Name", by: (u: UserListItem) => u.name.toLowerCase() },
} as const;
type SortKey = keyof typeof SORTS;

export function Avatar({ name, email, image, size = "md" }: { name: string; email: string; image: string | null; size?: "md" | "lg" }) {
  const box = size === "lg" ? "h-16 w-16 text-xl" : "h-10 w-10 text-sm";
  return image ? (
    // eslint-disable-next-line @next/next/no-img-element -- a remote Google avatar; not worth an image loader config
    <img src={image} alt="" referrerPolicy="no-referrer" className={cx(box, "shrink-0 rounded-full bg-surface object-cover")} />
  ) : (
    <span aria-hidden className={cx(box, "flex shrink-0 items-center justify-center rounded-full bg-surface text-ink-2")}>
      {initial(name, email)}
    </span>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-sm tabular-nums text-ink">{value}</p>
      <p className="text-xs text-ink-3">{label}</p>
    </div>
  );
}

/** `now` comes from the server render, so relative times ("5 min ago") match on hydration. */
/** `waitlisted` counts the waitlist addresses still subscribed. */
export function UsersTable({ users, waitlisted, meId, now }: { users: UserListItem[]; waitlisted: number; meId: string; now: number }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortKey>("active");
  const [missWindow, setMissWindow] = useState<MissWindow>(DEFAULT_MISS_WINDOW);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const by: (u: UserListItem, w: MissWindow) => string | number = SORTS[sort].by;
    return users
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
      .sort((a, b) => {
        const x = by(a, missWindow);
        const y = by(b, missWindow);
        // Names read A to Z; every figure reads biggest or latest first.
        return typeof x === "string" ? x.localeCompare(y as string) : (y as number) - x;
      });
  }, [users, query, sort, missWindow]);

  const admitted = users.filter((u) => u.admitted).length;
  const total = useMemo(() => totalMisses(users.flatMap((u) => (u.tenantId && u.misses ? [[u.tenantId, u.misses] as const] : []))), [users]);
  const rate = missRate(total.misses[missWindow], total.captured);

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="surface p-5">
          <p className="text-xs text-ink-3">Users</p>
          <p className="mt-1 text-2xl tracking-tight text-ink tabular-nums">{users.length}</p>
        </div>
        <div className="surface p-5">
          <p className="text-xs text-ink-3">Pre-release users</p>
          <p className="mt-1 text-2xl tracking-tight text-ink tabular-nums">{admitted}</p>
        </div>
        <div className="surface p-5">
          <p className="text-xs text-ink-3">Waitlist users</p>
          <p className="mt-1 text-2xl tracking-tight text-ink tabular-nums">{waitlisted}</p>
        </div>
        <div className="surface p-5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-ink-3">Misses</p>
            <select
              value={missWindow}
              onChange={(e) => setMissWindow(e.target.value as MissWindow)}
              aria-label="Miss window: how soon after the capture a change counts"
              className="rounded-[var(--radius-pill)] bg-surface px-2 py-0.5 text-xs text-ink-2 outline-none focus:ring-4 focus:ring-surface-2"
            >
              {MISS_WINDOWS.map((w) => (
                <option key={w.key} value={w.key}>
                  within {w.label}
                </option>
              ))}
            </select>
          </div>
          <p className="mt-1 text-2xl tracking-tight text-ink tabular-nums">{count(total.misses[missWindow])}</p>
          <p className="text-xs text-ink-3">{rate == null ? "Nothing captured yet" : `${percent(rate)} of ${count(total.captured)} captured`}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by name or email"
          aria-label="Search users"
          className="h-11 min-w-0 flex-1 rounded-[var(--radius-pill)] bg-surface px-5 text-sm text-ink outline-none placeholder:text-ink-3 focus:ring-4 focus:ring-surface-2"
        />
        <label className="flex items-center gap-2 text-sm text-ink-2">
          Sort
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="h-11 rounded-[var(--radius-pill)] bg-surface px-4 text-sm text-ink outline-none focus:ring-4 focus:ring-surface-2"
          >
            {(Object.keys(SORTS) as SortKey[]).map((k) => (
              <option key={k} value={k}>
                {SORTS[k].label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {shown.length === 0 ? (
        <Empty>{users.length === 0 ? "Nobody has signed in yet." : `No user matches “${query}”.`}</Empty>
      ) : (
        <ul className="space-y-2">
          {shown.map((u) => (
            <li key={u.id}>
              <Link
                href={`/admin/users/${encodeURIComponent(u.id)}`}
                className="surface flex flex-col gap-4 p-4 transition hover:bg-surface sm:flex-row sm:items-center sm:gap-6 sm:p-5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar name={u.name} email={u.email} image={u.image} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-sm text-ink">
                      <span className="truncate">{u.name || u.email}</span>
                      {u.id === meId && <span className="text-xs text-ink-3">(you)</span>}
                      <Chip tone={u.role === "admin" ? "ink" : "neutral"}>{u.role === "admin" ? "Admin" : "User"}</Chip>
                      {!u.admitted && <Chip tone="warn">Not let in</Chip>}
                    </p>
                    <p className="truncate text-xs text-ink-2">{u.email}</p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      Joined {ago(u.joinedAt, now)} · active {ago(u.lastActiveAt, now).toLowerCase()}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-5 gap-4 sm:w-[28rem] sm:shrink-0">
                  <Figure label="Apps" value={count(u.apps)} />
                  <Figure label="Entries" value={count(u.entries)} />
                  <Figure label="Misses" value={count(u.misses?.misses[missWindow] ?? 0)} />
                  <Figure label="Chats" value={count(u.conversations)} />
                  <Figure label={`${count(u.tokens)} tok`} value={money(u.cost)} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
