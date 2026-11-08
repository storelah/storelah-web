"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";

/** The connection link with a Copy button, for the apps that take a pasted link. */
export function CopyLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-[var(--radius-md)] bg-surface px-3 py-2 text-sm text-ink">{url}</code>
      <Button
        variant="secondary"
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

/** Disconnect: asks once, then cuts the app off (POST /api/connections/disconnect) and redraws the list. */
export function DisconnectButton({ clientId, name }: { clientId: string; name: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "error">("idle");
  if (state === "confirm" || state === "busy" || state === "error") {
    return (
      <span className="flex shrink-0 items-center gap-2">
        {state === "error" ? <span className="text-xs text-bad">Didn&apos;t work</span> : null}
        <Button variant="ghost" size="sm" disabled={state === "busy"} onClick={() => setState("idle")}>
          Keep
        </Button>
        <Button
          variant="danger"
          size="sm"
          disabled={state === "busy"}
          aria-label={`Disconnect ${name}`}
          onClick={async () => {
            setState("busy");
            const res = await fetch("/api/connections/disconnect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId }) }).catch(() => null);
            if (res?.ok) router.refresh();
            else setState("error");
          }}
        >
          {state === "busy" ? "Disconnecting…" : "Disconnect"}
        </Button>
      </span>
    );
  }
  // Quiet until pointed at: plain words, turning red on hover. The red button comes with the question.
  return (
    <button
      type="button"
      className="-mr-3 inline-flex h-9 shrink-0 items-center rounded-[var(--radius-pill)] px-3 text-sm font-medium text-ink-2 transition hover:bg-bad/10 hover:text-bad focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-surface-2 active:scale-[0.98]"
      aria-label={`Disconnect ${name}`}
      onClick={() => setState("confirm")}
    >
      Disconnect
    </button>
  );
}

/** "Clear activity": asks once, then deletes every recorded tool call of this person (DELETE /api/connections/activity). */
export function ClearActivityButton() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "confirm" | "busy" | "error">("idle");
  if (state === "idle")
    return (
      <Button variant="ghost" size="sm" onClick={() => setState("confirm")}>
        Clear activity
      </Button>
    );
  return (
    <span className="flex items-center gap-2">
      {state === "error" ? <span className="text-xs text-bad">Didn&apos;t work</span> : null}
      <Button variant="ghost" size="sm" disabled={state === "busy"} onClick={() => setState("idle")}>
        Keep
      </Button>
      <Button
        variant="danger"
        size="sm"
        disabled={state === "busy"}
        onClick={async () => {
          setState("busy");
          const res = await fetch("/api/connections/activity", { method: "DELETE" }).catch(() => null);
          if (res?.ok) {
            setState("idle");
            router.refresh();
          } else setState("error");
        }}
      >
        {state === "busy" ? "Clearing…" : "Clear"}
      </Button>
    </span>
  );
}
