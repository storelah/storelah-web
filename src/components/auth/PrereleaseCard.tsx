"use client";

import { useState } from "react";
import CodeSlots, { type CodeSlotsStatus } from "@/components/reactbits/CodeSlots";
import { PRERELEASE_CODE_LENGTH } from "@/lib/prerelease";

const LENGTH = PRERELEASE_CODE_LENGTH;

/** The pre-release code step after Google sign-in. Calls onAdmitted once the server accepts the code. */
export function PrereleaseCard({ onAdmitted }: { onAdmitted: () => void }) {
  const [code, setCode] = useState("");
  const [status, setStatus] = useState<CodeSlotsStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(value: string) {
    if (value.length !== LENGTH || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/prerelease", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: value }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? "That code isn't right.");
      setStatus("success");
      setTimeout(onAdmitted, 500);
    } catch (e) {
      setStatus("error");
      setError((e as Error).message);
      setCode("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6 text-center">
      <div className="space-y-2">
        <h2 className="text-2xl tracking-tight text-ink">Pre-release app login</h2>
        <p className="text-sm text-ink-2">Enter your access code.</p>
      </div>
      <div className="flex justify-center">
        <CodeSlots
          length={LENGTH}
          value={code}
          onChange={(v) => {
            setCode(v);
            if (status !== "idle") setStatus("idle");
          }}
          onComplete={submit}
          status={status}
          autoFocus
          accentColor="#0a0a0a"
          inkColor="#0a0a0a"
          slotColor="#f6f6f7"
          digitColor="#0a0a0a"
          slotSize={40}
          gap={6}
          radius={12}
          ariaLabel="Pre-release code"
        />
      </div>
      <p className="min-h-5 text-sm text-bad">{error}</p>
    </div>
  );
}
