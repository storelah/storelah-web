/**
 * The notification-style pieces of the Notifications page, shared with Chats: a day group with its header, a row and
 * the tinted icon tile (a Chats row's lead). A Notifications row is text only (the Expo app's features/logs/LogRow.tsx):
 * the app the entry went into and the time on top, what was said under it, and, when there is one, its status as one
 * quiet mark and a word (StatusMark, from the shared notificationOf). No hooks, so the server-rendered Chats list and
 * the client entries list draw the same rows.
 */
import Link from "next/link";
import type { ReactNode } from "react";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";
import { Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons";
import type { NotificationState } from "@storelah/shared/logs/notification";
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

/**
 * A status's one mark, drawn beside its word (which carries the meaning, so the mark is hidden from screen readers): a
 * spinner while it is worked on, an amber dot when it waits on the person, a hollow ring for not saved, a dash for
 * discarded, a tick for a saved entry whose app is gone.
 */
export function StatusMark({ state }: { state: NotificationState }) {
  return (
    <span aria-hidden className="flex size-3 shrink-0 items-center justify-center text-ink-3">
      {state === "working" ? (
        <HugeiconsIcon icon={Loading03Icon} size={12} strokeWidth={2} className="animate-spin" />
      ) : state === "needs" ? (
        <span className="size-[7px] rounded-full bg-warn" />
      ) : state === "failed" ? (
        <span className="size-2 rounded-full border-[1.5px] border-current" />
      ) : state === "discarded" ? (
        <span className="h-[1.5px] w-2 rounded-full bg-current" />
      ) : (
        <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={2.2} />
      )}
    </span>
  );
}

/** A status mark and its word ("Choose where to save"), the word in ink when it waits on the person. */
export function Status({ state, text }: { state: NotificationState; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <StatusMark state={state} />
      <span className={cx("text-xs", state === "needs" ? "text-ink" : "text-ink-3")}>{text}</span>
    </span>
  );
}

const rowClass =
  "relative flex w-full items-center gap-3.5 py-3.5 pl-5 pr-4 text-left outline-none transition-colors hover:bg-surface/70 focus-visible:bg-surface focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-strong";

type RowProps = {
  /** A Chats row's tile. Notifications rows lead with nothing. */
  tile?: ReactNode;
  /** The row's name on top, beside the time: the app the entry went into. Without it the time goes under the title. */
  label?: string;
  title: ReactNode;
  /** The time ("4:41 pm", "Updated 4:41 pm"). */
  meta: ReactNode;
  status?: { state: NotificationState; text: string };
  unread?: boolean;
};

function RowBody({ tile, label, title, meta, status, unread }: RowProps) {
  const named = label != null;
  return (
    <>
      {/* The unread dot sits in the gutter, as Mail draws it. */}
      {unread && (
        <span className="absolute left-1.5 top-[1.3rem] size-2 rounded-full bg-data">
          <span className="sr-only">Unread</span>
        </span>
      )}
      {tile}
      <span className="min-w-0 flex-1">
        {named && (
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{label}</span>
            <span className="shrink-0 text-xs tabular-nums text-ink-3">{meta}</span>
          </span>
        )}
        <span className={cx("line-clamp-2 text-sm leading-5", named && !unread ? "text-ink-2" : "text-ink", !named && unread && "font-medium", named && "mt-0.5")}>{title}</span>
        {(!named || status) && (
          <span className="mt-1 flex items-center gap-1.5">
            {!named && <span className="truncate text-xs text-ink-3">{status ? <>{meta} ·</> : meta}</span>}
            {status && <Status {...status} />}
          </span>
        )}
      </span>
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
