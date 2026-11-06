"use client";

/**
 * What the reader can do with a template: "Use template" (a new app of their own exactly like it, in one click, then
 * straight to it). A template only setup can start says to set it up in the app instead, and one they already have an
 * app from opens it (`yours`), as the phone's does; so does "Use template" when the server finds one meanwhile (409).
 */
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SetupNotice } from "@/components/templates/SetupNotice";
import { Button, ButtonLink } from "@/components/ui";

export function TemplateActions({ slug, setup, yours }: { slug: string; setup: boolean; yours: { slug: string; name: string } | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function adopt() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/templates/${encodeURIComponent(slug)}/adopt`, { method: "POST" });
    const json = (await res.json().catch(() => ({}))) as { error?: string; slug?: string };
    if (!res.ok && !(res.status === 409 && json.slug)) {
      setError(json.error ?? "Something went wrong. Try again.");
      setBusy(false);
      return;
    }
    router.push(`/apps/${json.slug}`);
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {yours ? (
          <ButtonLink size="lg" href={`/apps/${yours.slug}`}>
            {`Open ${yours.name}`}
          </ButtonLink>
        ) : setup ? (
          <SetupNotice />
        ) : (
          <Button size="lg" onClick={() => void adopt()} disabled={busy}>
            {busy ? "Making your app…" : "Use template"}
          </Button>
        )}
      </div>
      {error && <p className="text-sm text-bad">{error}</p>}
    </div>
  );
}
