/**
 * The notification-style pieces of the Logs page, shared by its two lists (entries and conversations): a day group
 * with its header, a row (tile, title, muted meta line, optional unread dot) and the tinted icon tile. No hooks, so
 * the server-rendered conversations list and the client entries list draw the same rows.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { cx } from "@/components/ui";

/** A day's entries under a small header ("Today", "Yesterday", "Fri, 2 Oct"). */
export function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label}>
      <h2 className="px-1 pb-2 text-xs font-medium text-ink-3">{label}</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-[var(--radius-lg)] border border-line bg-bg">{children}</ul>
    </section>
  );
}

/** A rounded square with an icon, tinted by `tone` (background and icon colour classes). */
export function Tile({ tone, icon, label, small }: { tone: string; icon: IconSvgElement; label?: string; small?: boolean }) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      title={label}
      className={cx("flex shrink-0 items-center justify-center", small ? "h-8 w-8 rounded-[10px]" : "h-10 w-10 rounded-[12px]", tone)}
    >
      <HugeiconsIcon icon={icon} size={small ? 16 : 19} strokeWidth={1.9} />
    </span>
  );
}

const rowClass =
  "flex w-full items-center gap-3.5 px-4 py-3.5 text-left outline-none transition-colors hover:bg-surface/70 focus-visible:bg-surface focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-strong";

type RowProps = {
  tile: ReactNode;
  title: ReactNode;
  meta: ReactNode;
  unread?: boolean;
  trailing?: ReactNode;
};

function RowBody({ tile, title, meta, unread, trailing }: RowProps) {
  return (
    <>
      {tile}
      <span className="min-w-0 flex-1">
        <span className={cx("line-clamp-2 text-sm leading-5 text-ink", unread && "font-medium")}>{title}</span>
        <span className="mt-0.5 block truncate text-xs text-ink-3">{meta}</span>
      </span>
      {unread && (
        <span className="h-2 w-2 shrink-0 rounded-full bg-data">
          <span className="sr-only">Unread</span>
        </span>
      )}
      {trailing}
    </>
  );
}

/** A row that opens in place (an entry) or leads somewhere (a conversation). */
export function Row(props: RowProps & ({ as: "button"; onClick: () => void; expanded: boolean } | { as: "link"; href: string; current?: boolean })) {
  if (props.as === "link") {
    return (
      <Link href={props.href} aria-current={props.current ? "page" : undefined} className={rowClass}>
        <RowBody {...props} />
      </Link>
    );
  }
  return (
    <button type="button" onClick={props.onClick} aria-expanded={props.expanded} className={rowClass}>
      <RowBody {...props} />
    </button>
  );
}
