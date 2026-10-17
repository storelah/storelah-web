"use client";

import { useRouter } from "next/navigation";
import { HugeiconsIcon } from "@hugeicons/react";
import { ArrowLeft01Icon } from "@hugeicons/core-free-icons";

/**
 * The phone's back chevron beside the page title. Goes back when there is somewhere in this tab to go back to,
 * else to the apps (Notifications opened directly, from a link or a bookmark).
 */
export function BackButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label="Back"
      onClick={() => (window.history.length > 1 ? router.back() : router.push("/apps"))}
      className="-ml-2 flex h-10 w-10 items-center justify-center rounded-full text-ink outline-none transition hover:bg-surface focus-visible:ring-4 focus-visible:ring-surface-2"
    >
      <HugeiconsIcon icon={ArrowLeft01Icon} size={22} strokeWidth={1.8} />
    </button>
  );
}
