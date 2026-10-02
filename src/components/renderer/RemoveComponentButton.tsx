"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import { Delete02Icon } from "@hugeicons/core-free-icons";

/** Removes a designed view from the app after a confirm. The entries it showed are not touched. */
export function RemoveComponentButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!window.confirm(`Remove “${title}” from this app? Your entries are kept.`)) return;
    setBusy(true);
    const res = await fetch(`/api/components/${id}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) router.refresh();
    else window.alert(((await res.json().catch(() => ({}))) as { error?: string }).error ?? "Could not remove it.");
  }

  return (
    <button
      type="button"
      onClick={remove}
      disabled={busy}
      aria-label={`Remove ${title}`}
      title="Remove this view"
      className="-mr-2 -mt-3 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-ink-3 transition hover:bg-surface hover:text-ink disabled:opacity-40"
    >
      <HugeiconsIcon icon={Delete02Icon} size={16} strokeWidth={1.8} />
    </button>
  );
}
