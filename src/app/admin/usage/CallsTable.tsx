/**
 * A table of logged model calls, shared by the usage page (recent calls) and the payload view (the request's calls).
 * Each row opens that call's payload view. It scrolls sideways inside its card on a phone instead of squeezing.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { Chip, cx } from "@/components/ui";
import { formatDateTime } from "@/lib/format";
import type { CallRow } from "@/lib/usage/report";
import { cost, duration, FLOW_LABEL, tokens } from "./usage-format";

export const th = "px-3 py-2 text-left text-xs font-medium whitespace-nowrap text-ink-3";
export const td = "px-3 py-2.5 align-top whitespace-nowrap";

/** Bleeds to the card's edges so the scroll reaches them; the table keeps a minimum width. */
export function TableScroll({ children, minWidth = 720 }: { children: ReactNode; minWidth?: number }) {
  return (
    <div className="-mx-6 overflow-x-auto px-6">
      <table className="w-full text-sm tabular-nums" style={{ minWidth }}>
        {children}
      </table>
    </div>
  );
}

export function userLabel(row: { userId: string | null; userName: string | null; userEmail: string | null }) {
  if (!row.userId) return <span className="text-ink-3">No user</span>;
  return (
    <span title={row.userEmail ?? row.userId}>
      {row.userName || row.userEmail || row.userId}
      {row.userName && row.userEmail && <span className="block text-xs text-ink-3">{row.userEmail}</span>}
    </span>
  );
}

export function CallsTable({ rows, current, showUser = true }: { rows: CallRow[]; current?: number; showUser?: boolean }) {
  return (
    <TableScroll minWidth={showUser ? 900 : 760}>
      <thead>
        <tr className="border-b border-line">
          <th className={th}>Time</th>
          {showUser && <th className={th}>User</th>}
          <th className={th}>Flow</th>
          <th className={th}>Step</th>
          <th className={th}>Model</th>
          <th className={cx(th, "text-right")}>Tokens in / out</th>
          <th className={cx(th, "text-right")}>Cost</th>
          <th className={cx(th, "text-right")}>Time taken</th>
          <th className={th}>Status</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          // The time cell's link is stretched over the whole row, so anywhere on it opens the call.
          <tr key={r.id} className={cx("relative border-b border-line last:border-0 hover:bg-surface", r.id === current && "bg-surface")}>
            <td className={td}>
              <Link href={`/admin/usage/${r.id}`} className="after:absolute after:inset-0 hover:underline" aria-current={r.id === current ? "page" : undefined}>
                {formatDateTime(r.at, false)}
              </Link>
            </td>
            {showUser && <td className={cx(td, "max-w-56 truncate")}>{userLabel(r)}</td>}
            <td className={td}>{FLOW_LABEL[r.flow]}</td>
            <td className={cx(td, "font-mono text-xs text-ink-2")}>{r.step}</td>
            <td className={cx(td, "font-mono text-xs")}>{r.model}</td>
            <td className={cx(td, "text-right")}>
              {tokens(r.inputTokens)} <span className="text-ink-3">/</span> {tokens(r.outputTokens)}
            </td>
            <td className={cx(td, "text-right")}>{cost(r.inputCost + r.outputCost, r.currency)}</td>
            <td className={cx(td, "text-right text-ink-2")}>{duration(r.durationMs)}</td>
            <td className={td}>
              {r.status === "ok" ? (
                <Chip tone="ok">ok</Chip>
              ) : (
                <Chip tone="bad" title={r.error ?? undefined}>
                  error
                </Chip>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </TableScroll>
  );
}
