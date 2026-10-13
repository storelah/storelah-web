"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MAX_PROMPT_CHARS } from "@/lib/ai/prompt-limits";

const EXAMPLES = [
  "Track my daily spending: what I bought, how much, category and whether I paid cash or card. Show this month's total and a chart by category.",
  "A gym log: exercise, weight in kg, sets, reps and the muscle group. Weekly volume chart and a calendar of workout days.",
  "Meal prep planner: meal name, meal type (breakfast, lunch, dinner, snack), calories and the day I plan to eat it.",
];

export function PromptForm() {
  const router = useRouter();
  const [prompt, setPrompt] = useState(EXAMPLES[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setStatus("Designing tables, fields and components…");
    try {
      const res = await fetch("/api/apps/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "failed");
      setStatus(`Built in ${(json.ms / 1000).toFixed(1)} s (${json.attempts} model call${json.attempts > 1 ? "s" : ""}). Opening…`);
      router.push(`/apps/${json.slug}`);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <textarea className="input min-h-28" value={prompt} onChange={(e) => setPrompt(e.target.value)} maxLength={MAX_PROMPT_CHARS} disabled={busy} />
      <div className="flex flex-wrap gap-2">
        {EXAMPLES.map((ex, i) => (
          <button key={i} type="button" className="btn-secondary text-xs" onClick={() => setPrompt(ex)} disabled={busy}>
            Example {i + 1}
          </button>
        ))}
        <button type="submit" className="btn-primary ml-auto" disabled={busy}>
          {busy ? "Building…" : "Build app"}
        </button>
      </div>
      {status && <p className="text-sm text-zinc-600">{status}</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}
    </form>
  );
}
